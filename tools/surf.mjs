// One foreground session. Only connect to the native child this process starts.
import {spawn} from 'node:child_process';
import {writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {createInterface} from 'node:readline';
import {fileURLToPath} from 'node:url';
import {inspect, parseArgs} from 'node:util';

const usage = 'node tools/surf.mjs [--json] [--interactive] [--viewport 720x360] [--timeout 5000] http://127.0.0.1:PORT';
const commands = {
  open: '/path', goto: '/path', reload: '', pages: '', use: 'pN', close: '',
  wait: '#id [exact text]', snapshot: '', fill: 'target text', click: 'target',
  press: 'target key', scroll: 'target', screenshot: 'name.png', quit: '',
};
const help = Object.entries(commands).map(([key, args]) => (key + ' ' + args).trim()).join(', ');
class Failure extends Error {
  constructor(code, message) { super(message); this.code = code; }
}
function check(ok, code, message) { if (!ok) throw new Failure(code, message); }

export function options(args) {
  let parsed;
  try {
    parsed = parseArgs({args, allowPositionals:true, options:{
      json:{type:'boolean'}, interactive:{type:'boolean', default:false},
      viewport:{type:'string', default:'720x360'}, timeout:{type:'string', default:'5000'},
    }});
  } catch { throw new Failure('usage', usage); }
  const {values, positionals:[origin]} = parsed;
  const match = /^http:\/\/127\.0\.0\.1:([1-9]\d{0,4})$/.exec(origin);
  check(parsed.positionals.length === 1 && match && +match[1] <= 65535 && +match[1] !== 80, 'usage', usage);
  const [width, height] = values.viewport.split('x').map(Number);
  check(/^[1-9]\d{0,3}x[1-9]\d{0,3}$/.test(values.viewport) && width <= 1920 && height <= 1080, 'usage', usage);
  check(/^[1-9]\d{0,4}$/.test(values.timeout) && +values.timeout <= 30000, 'usage', usage);
  return {origin, viewport:{width,height}, timeout:+values.timeout, interactive:values.interactive};
}

export function parse(line) {
  const [cmd, arg, ...rest] = line.trim().split(' ');
  const text = rest.join(' ');
  const syntax = Object.hasOwn(commands, cmd) ? commands[cmd] : null;
  const valid = syntax !== null && (syntax ? !!arg : !arg) &&
    (cmd === 'wait' || (cmd === 'fill' || cmd === 'press' ? !!text : !text));
  check(valid, 'usage', help);
  if (cmd === 'open' || cmd === 'goto') check(/^\/(?!\/)[^\s\\]*$/.test(arg), 'usage', 'Expected a local /path');
  if (cmd === 'use') check(/^p[1-9]\d*$/.test(arg), 'usage', 'Expected a page ID');
  if (cmd === 'wait' || syntax.startsWith('target')) {
    check(/^#[A-Za-z][\w-]*$/.test(arg) || (cmd !== 'wait' && /^@[1-9]\d*$/.test(arg)), 'usage', 'Expected #id or a snapshot reference');
  }
  if (cmd === 'press') check(/^(Enter|Tab|Escape|Space|Backspace|Arrow(Up|Down|Left|Right))$/.test(text), 'usage', 'Unsupported key');
  if (cmd === 'screenshot') check(/^[a-zA-Z0-9][\w-]*\.png$/.test(arg), 'usage', 'Expected a new PNG basename');
  return [cmd, arg, text];
}

const controls = 'button,textarea,input:not([type]),input[type=text],input[type=submit],input[type=button]';
function describe(node) {
  return {tag:node.localName, id:node.id, type:node.type, connected:node.isConnected};
}

export function session(context, {origin, interactive}) {
  function fixtureURL(page) {
    const url = page.url();
    const current = URL.parse(url);
    check(current?.protocol === 'http:' && current.origin === origin, 'origin', 'Page left the fixture origin');
    return url;
  }

  const tabs = new Map();
  let active, nextPage = 0, nextRef = 0;
  let needsSnapshot = false;
  return async line => {
    const [command, arg, text] = parse(line);
    check(!needsSnapshot || command === 'snapshot', 'stale', 'Expected snapshot or quit');
    if (command === 'pages') return {page:active, pages:[...tabs].map(([id,t]) => ({id, url:fixtureURL(t.page)}))};
    if (command === 'use') {
      check(tabs.has(arg), 'no_page', 'Unknown page ID');
      fixtureURL(tabs.get(arg).page);
      active = arg;
      return {page:arg};
    }
    if (command === 'open') {
      const page = await context.newPage();
      const tab = {page, refs:new Map()};
      const id = 'p' + ++nextPage;
      active = id;
      tabs.set(id, tab);
      page.on('framenavigated', frame => { if (frame === page.mainFrame()) tab.refs.clear(); });
      page.on('close', () => {
        tabs.delete(id);
        if (active === id) active = undefined;
      });
    }
    const tab = tabs.get(active);
    check(tab, 'no_page', 'Open or select a page first');
    const {page, refs} = tab;
    const result = {page:active};
    // Only a newly created page may start on about:blank. Always allow cleanup.
    if (command !== 'open' && command !== 'close') fixtureURL(page);
    if (command === 'close') {
      tabs.delete(active);
      active = undefined;
      await page.close();
    } else if (command === 'open' || command === 'goto' || command === 'reload') {
      refs.clear();
      if (command === 'reload') await page.reload();
      else await page.goto(origin + arg);
      result.url = fixtureURL(page);
    } else if (command === 'wait') {
      const target = page.locator(arg);
      await target.waitFor({state:'visible'});
      fixtureURL(page);
      if (text) await page.waitForFunction(([selector, value]) => {
        const nodes = document.querySelectorAll(selector);
        return nodes.length === 1 && nodes[0].textContent === value;
      }, [arg, text]);
      result.ready = arg;
    } else if (command === 'snapshot') {
      result.tree = await page.locator('body').ariaSnapshot();
      fixtureURL(page);
      result.elements = [];
      const previous = [...refs];
      const current = new Map();
      for (const handle of await page.locator(controls).elementHandles()) {
        const index = await handle.evaluate((node, old) => old.indexOf(node), previous.map(([,h]) => h));
        const ref = previous[index]?.[0] ?? '@' + ++nextRef;
        const {tag, id, type} = await handle.evaluate(describe);
        current.set(ref, handle);
        result.elements.push({ref, tag, id, type});
      }
      for (const handle of refs.values()) await handle.dispose();
      tab.refs = current;
      needsSnapshot = false;
    } else if (command === 'screenshot') {
      const png = await page.screenshot({type:'png'});
      fixtureURL(page);
      try { await writeFile(arg, png, {flag:'wx', mode:0o600}); }
      catch (e) { throw new Failure('output', e.code === 'EEXIST' ? 'PNG already exists' : 'Cannot write PNG'); }
      result.png = arg;
    } else {
      const byId = arg.startsWith('#');
      let handle = refs.get(arg);
      if (byId) {
        const matches = await page.locator(arg).elementHandles();
        check(matches.length, 'missing', 'No such element');
        check(matches.length === 1, 'ambiguous', 'Expected a unique ID');
        handle = matches[0];
      }
      fixtureURL(page);
      check(handle, 'stale', 'Take a new snapshot');
      try {
        const {tag, type, connected} = await handle.evaluate(describe);
        fixtureURL(page);
        // The retained node must report detachment before we call an action.
        // Missing refs and thrown errors never enter this path.
        if (interactive && !byId && connected === false && tabs.get(active) === tab &&
            refs.get(arg) === handle && !page.isClosed()) {
          needsSnapshot = true;
          return {page:active, target:arg, recoverable:true, dispatched:false,
            error:{code:'stale', message:'Node detached before action. Take a new snapshot or quit.'}};
        }
        check(connected, 'stale', 'Take a new snapshot');
        const editable = tag === 'textarea' || (tag === 'input' && type === 'text');
        check(editable || tag === 'button' || (tag === 'input' && ['submit','button'].includes(type)), 'unsupported', 'Expected a text field or button');
        if (command === 'fill') {
          check(editable, 'unsupported', 'Expected a text field');
          await handle.fill(text);
        } else if (command === 'click') await handle.click();
        else if (command === 'press') await handle.press(text);
        else await handle.scrollIntoViewIfNeeded();
      } finally { if (byId) await handle.dispose(); }
      result.target = arg;
    }
    // An action such as a click may itself have navigated.
    if (command !== 'close') fixtureURL(page);
    return result;
  };
}

// Keep the owner's exit independent of a pending CDP disconnect.
export async function shutdown(browser, host, closed, grace = 2000) {
  if (!host) return;
  const error = new Failure('cleanup', 'Timed out closing session');
  async function bounded(promise) {
    let timer;
    try {
      await Promise.race([promise, new Promise((_, reject) => {
        timer = setTimeout(() => reject(error), grace);
      })]);
    } finally { clearTimeout(timer); }
  }
  try {
    if (browser) await bounded(browser.close());
  } finally {
    if (host.exitCode === null && !host.signalCode) host.kill();
    try { await bounded(closed); }
    catch (e) {
      if (host.exitCode === null && !host.signalCode) host.kill('SIGKILL');
      throw e;
    }
  }
}

async function main(args) {
  const json = args.includes('--json');
  let host, closed, browser, lines, command = 'start';
  function output(fields) {
    const row = {version:1, command, ...fields};
    console.log(json ? JSON.stringify(row) : inspect(row, {compact:true, breakLength:100}));
  }
  function stop() {
    lines?.close();
    if (host && host.exitCode === null && !host.signalCode) host.kill();
  }
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);
  try {
    if (args.includes('--help')) {
      if (json) output({ok:true, usage, commands});
      else console.log(usage + '\n' + help);
      return;
    }
    const config = options(args);
    const {origin, viewport, timeout} = config;
    check(!process.env.KS_FIXTURE_ORIGINS || process.env.KS_FIXTURE_ORIGINS === origin,
          'usage', 'Existing fixture origins must match this session');
    const {chromium} = createRequire(new URL('../examples/package.json', import.meta.url))('playwright-core');
    host = spawn('./out/ks-serve', ['--port', '0'], {
      cwd:fileURLToPath(new URL('../', import.meta.url)), stdio:['ignore','pipe','inherit'],
      env:{...process.env, KS_FIXTURE_ORIGINS:origin},
    });
    closed = new Promise(resolve => host.once('close', resolve));
    const startup = createInterface({input:host.stdout});
    host.once('error', () => startup.close());
    const timer = setTimeout(() => startup.close(), timeout);
    const {value} = await startup[Symbol.asyncIterator]().next();
    clearTimeout(timer);
    startup.close();
    const endpoint = /^kitesurf-goose listening on (ws:\/\/127\.0\.0\.1:\d+\/devtools\/browser)$/.exec(value)?.[1];
    check(endpoint, 'startup', 'Could not start out/ks-serve');
    browser = await chromium.connectOverCDP(endpoint, {timeout});
    const context = await browser.newContext({viewport});
    context.setDefaultTimeout(timeout);
    context.setDefaultNavigationTimeout(timeout);
    const execute = session(context, config);
    output({ok:true, pid:host.pid, browserVersion:browser.version(), viewport});
    lines = createInterface({input:process.stdin, terminal:false, crlfDelay:Infinity});
    let exited = false;
    function disconnected() { exited = true; lines.close(); }
    function checkHost() {
      check(!exited && browser.isConnected(), 'host', 'Host closed during the session');
    }
    host.once('exit', disconnected);
    if (config.interactive) browser.once('disconnected', disconnected);
    for await (const line of lines) {
      if (!line.trim()) continue;
      const name = line.trim().split(' ', 1)[0];
      command = Object.hasOwn(commands, name) ? name : 'input';
      if (line.trim() === 'quit') break;
      if (config.interactive) checkHost();
      const result = await execute(line);
      if (config.interactive) checkHost();
      output({ok:!result.error, ...result});
    }
    check(!exited, 'host', 'Host closed during the session');
  } catch (e) {
    const code = e instanceof Failure ? e.code : e.name === 'TimeoutError' ? 'timeout' :
      command === 'start' ? 'startup' : 'action';
    process.exitCode = code === 'usage' ? 2 : code === 'timeout' ? 3 : 1;
    output({ok:false, error:{code, message:e instanceof Failure ? e.message :
      code === 'timeout' ? 'Condition timed out' : 'Surf operation failed'}});
  } finally {
    lines?.close();
    try { await shutdown(browser, host, closed); } catch {
      if (!process.exitCode) {
        process.exitCode = 1;
        output({ok:false, error:{code:'cleanup', message:'Could not close session'}});
      }
    }
    if (command === 'quit' && !process.exitCode) output({ok:true});
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main(process.argv.slice(2));
