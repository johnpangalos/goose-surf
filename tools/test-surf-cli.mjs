// Offline command contracts. Run --live separately with a protected native build.
import assert from 'node:assert/strict';
import {spawn, spawnSync} from 'node:child_process';
import {once} from 'node:events';
import {createServer} from 'node:http';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {createInterface} from 'node:readline';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {options, parse, session, shutdown} from './surf.mjs';

const cli = fileURLToPath(new URL('./surf.mjs', import.meta.url));
const origin = 'http://127.0.0.1:8123';
const config = options(['--viewport', '640x360', '--timeout', '1200', origin]);

test('parse only supported local actions and preserve spaces in text', () => {
  assert.equal(config.interactive, false);
  assert.equal(options(['--interactive', origin]).interactive, true);
  assert.deepEqual(config.viewport, {width:640, height:360});
  assert.equal(config.timeout, 1200);
  assert.deepEqual(parse('fill @12 Hello world'), ['fill','@12','Hello world']);
  for (const command of ['open', 'open two words', 'click', 'press @1', 'snapshot extra',
                          'screenshot shot.jpg', 'fill #x', 'typo']) {
    assert.throws(() => parse(command), {code:'usage'});
  }
});

test('invalid input produces a versioned error before host startup', () => {
  for (const args of [[], [origin + '/path'], ['--viewport','0x20',origin], ['--timeout','0',origin]]) {
    const run = spawnSync(process.execPath, [cli, '--json', ...args], {encoding:'utf8'});
    assert.equal(run.status, 2);
    const row = JSON.parse(run.stdout);
    assert.equal(row.version, 1);
    assert.equal(row.ok, false);
    assert.equal(row.error.code, 'usage');
  }
});

function fake(settings = config) {
  const calls = [];
  const control = id => ({
    node: {id, localName:'input', type:'text', isConnected:true},
    evaluate(fn, arg) { return fn(this.node, Array.isArray(arg) ? arg.map(h => h.node) : arg); },
    async dispose() {}, async fill(value) { calls.push([id, value]); },
    async click() { calls.push(['click', id]); },
  });
  const page = {
    controls: [control('name')], url: () => origin + '/',
    async goto(url) { calls.push(url); }, async reload() {}, async close() {},
    on(name, fn) { if (name === 'framenavigated') this.navigated = fn; },
    mainFrame() { return this; }, isClosed() { return false; },
    locator(selector) {
      return {
        ariaSnapshot: async () => '- textbox "Name"',
        elementHandles: async () => page.controls.filter(h => !selector.startsWith('#') || selector === '#' + h.node.id),
      };
    },
  };
  return {page, control, calls, execute:session({newPage:async () => page}, settings)};
}

test('stable page IDs, stable handles and stale reference errors after replacement or reload', async () => {
  const {execute, page, control, calls} = fake();
  assert.equal((await execute('open /')).page, 'p1');
  const first = (await execute('snapshot')).elements[0].ref;
  assert.equal((await execute('snapshot')).elements[0].ref, first);
  await execute('fill ' + first + ' Ada Lovelace');
  assert.deepEqual(calls, [origin + '/', ['name','Ada Lovelace']]);
  page.controls[0].node.isConnected = false;
  page.controls[0] = control('name');
  await assert.rejects(execute('fill ' + first + ' Ada'), {code:'stale'});
  const second = (await execute('snapshot')).elements[0].ref;
  assert.notEqual(second, first);
  await execute('reload');
  await assert.rejects(execute('fill ' + second + ' Ada'), {code:'stale'});
  await execute('close');
  await assert.rejects(execute('snapshot'), {code:'no_page'});
  assert.equal((await execute('open /')).page, 'p2');
});

async function interactivePage() {
  const client = fake(options(['--interactive', origin]));
  await client.execute('open /');
  const {ref} = (await client.execute('snapshot')).elements[0];
  return {...client, ref, original:client.page.controls[0]};
}

test('interactive detached ref dispatches nothing until a new snapshot and explicit action', async () => {
  const {execute, page, control, calls, original, ref} = await interactivePage();
  original.node.isConnected = false;
  page.controls[0] = control('name');
  const stale = await execute('click ' + ref);
  assert.equal(stale.error.code, 'stale');
  assert.equal(stale.recoverable, true);
  assert.equal(stale.dispatched, false);
  assert.equal(stale.target, ref);
  const fresh = await execute('snapshot');
  assert.equal(fresh.page, stale.page);
  const next = fresh.elements[0].ref;
  assert.notEqual(next, ref);
  assert.deepEqual(calls, [origin + '/']);
  await execute('click ' + next);
  assert.deepEqual(calls, [origin + '/', ['click','name']]);
});

test('interactive mode rejects a queued action without a fresh snapshot', async () => {
  const {execute, calls, original, ref} = await interactivePage();
  original.node.isConnected = false;
  assert.equal((await execute('click ' + ref)).recoverable, true);
  await assert.rejects(execute('click #name'), {code:'stale'});
  assert.deepEqual(calls, [origin + '/']);
});

test('interactive recovery requires a retained ref and explicit same-page detachment', async () => {
  const {execute, page, original, ref, calls} = await interactivePage();
  original.node.isConnected = false;
  await assert.rejects(execute('click @999'), {code:'stale'});
  await assert.rejects(execute('click #name'), {code:'stale'});
  original.node.isConnected = undefined;
  await assert.rejects(execute('click ' + ref), {code:'stale'});
  original.evaluate = () => {
    page.url = () => 'http://127.0.0.1:8124/';
    return {connected:false};
  };
  await assert.rejects(execute('click ' + ref), {code:'origin'});
  assert.deepEqual(calls, [origin + '/']);
  for (const state of ['closed','navigated']) {
    const {execute, page, original, ref} = await interactivePage();
    original.evaluate = () => {
      if (state === 'closed') page.isClosed = () => true;
      else page.navigated(page.mainFrame());
      return {connected:false};
    };
    await assert.rejects(execute('click ' + ref), {code:'stale'});
  }
});

test('interactive mode never recovers from a thrown check, timeout or action error', async () => {
  for (const [method, command] of [
    ['evaluate','click'], ['fill','fill'], ['press','press'], ['scrollIntoViewIfNeeded','scroll'], ['click','click'],
  ]) {
    const {execute, original, ref} = await interactivePage();
    const failure = Object.assign(new Error('failed'), {code:'stale'});
    if (method === 'fill') failure.name = 'TimeoutError';
    let attempts = 0;
    original[method] = async () => { attempts++; throw failure; };
    const text = method === 'fill' || method === 'press' ? ' Enter' : '';
    await assert.rejects(execute(command + ' ' + ref + text), e => e === failure);
    assert.equal(attempts, 1);
  }
});

test('ambiguous or missing controls do not select a fallback', async () => {
  const {execute, page, control} = fake();
  await execute('open /');
  page.controls.push(control('name'));
  await assert.rejects(execute('fill #name Ada'), {code:'ambiguous'});
  await assert.rejects(execute('click #go'), {code:'missing'});
});

test('origin checks precede every page operation and follow click navigation', async () => {
  const {execute, page, calls} = fake();
  await execute('open /');
  const {ref} = (await execute('snapshot')).elements[0];
  page.controls[0].click = async () => {
    page.url = () => 'http://127.0.0.1:8124/';
    page.navigated(page.mainFrame());
  };
  await assert.rejects(execute('click ' + ref), {code:'origin'});
  for (const cmd of ['pages', 'use p1', 'wait #name', 'snapshot', 'fill #name Ada', 'click ' + ref,
                      'press #name Enter', 'scroll #name', 'screenshot other.png', 'reload', 'goto /']) {
    await assert.rejects(execute(cmd), {code:'origin'});
  }
  assert.deepEqual(calls, [origin + '/']);
  page.url = () => origin + '/next';
  await assert.rejects(execute('click ' + ref), {code:'stale'});
});

test('pending browser close cannot keep the owned host running', {timeout:1000}, async () => {
  const calls = [];
  const browser = {close: () => new Promise(() => {})};
  const host = {exitCode:null, kill(signal = 'SIGTERM') { calls.push(signal); }};
  await assert.rejects(shutdown(browser, host, Promise.resolve(), 10), {code:'cleanup'});
  assert.deepEqual(calls, ['SIGTERM']);
});

// The client chooses targets from completed JSON responses.
async function feedback(read, write, interactive = false) {
  async function next(command = 'start', detachedRef) {
    const row = JSON.parse(await read());
    assert.equal(row.version, 1);
    assert.equal(row.command, command);
    if (detachedRef) {
      assert.equal(row.ok, false);
      assert.equal(row.error.code, 'stale');
      assert.equal(row.target, detachedRef);
      assert.equal(row.recoverable, true);
      assert.equal(row.dispatched, false);
      return row;
    }
    if (row.ok !== true) throw new Error(row.error?.code ?? 'missing status');
    return row;
  }
  async function send(line) {
    write(line + '\n');
    return next(line.split(' ')[0]);
  }
  function ref(snapshot, id) {
    const matches = snapshot.elements.filter(e => e.id === id);
    assert.equal(matches.length, 1);
    assert.match(matches[0].ref, /^@[1-9]\d*$/);
    return matches[0].ref;
  }
  const start = await next();
  const {page} = await send('open /replace');
  await send('wait #result Ready');
  const before = await send('snapshot');
  assert.equal(before.page, page);
  const original = ref(before, 'save');
  await send('fill ' + ref(before, 'name') + ' Ada Lovelace');
  await send('wait #result Replaced');
  if (interactive) {
    write('click ' + original + '\n');
    assert.equal((await next('click', original)).page, page);
  }
  const after = await send('snapshot');
  assert.equal(after.page, page);
  if (interactive) assert.match(after.tree, /Replaced/);
  const replacement = ref(after, 'save');
  assert.notEqual(replacement, original);
  assert.equal((await send('click ' + replacement)).target, replacement);
  await send('wait #result Saved Ada Lovelace');
  await send(interactive ? 'screenshot interactive.png' : 'screenshot feedback.png');
  await send('quit');
  return start;
}

test('feedback uses the returned replacement ref exactly once and stops on error', async () => {
  for (const failure of [null, 'stale', 'origin', 'host', 'action']) {
    const sent = [];
    let pending = 'start', snapshot = 0;
    const run = feedback(async () => {
      await Promise.resolve();
      const command = pending;
      pending = null;
      const row = {version:1, ok:true, command, page:'p4'};
      if (command === 'snapshot') row.elements = [
        {id:'save', ref:++snapshot === 1 ? '@31' : '@96'}, {id:'name', ref:'@22'},
      ];
      if (command === 'click') {
        row.target = '@96';
        if (failure) Object.assign(row, {ok:false, error:{code:failure}});
      }
      return JSON.stringify(row);
    }, line => {
      assert.equal(pending, null);
      pending = line.split(/[ \n]/)[0];
      sent.push(line.trim());
    });
    if (failure) await assert.rejects(run, {message:failure});
    else await run;
    assert.deepEqual(sent.filter(s => /^(fill|click) /.test(s)), ['fill @22 Ada Lovelace', 'click @96']);
    assert.equal(sent.at(-1), failure ? 'click @96' : 'quit');
  }
});

const live = process.argv.includes('--live');
const lifecycle = process.argv.includes('--lifecycle');
if (live || lifecycle) test(live ? 'native CLI from form to matching PNG and clean exit' : 'native CLI startup and clean exit', {timeout:60000}, async t => {
  const dir = await mkdtemp(join(tmpdir(), 'surf-cli-'));
  t.after(() => rm(dir, {recursive:true, force:true}));
  const style = '<!doctype html><style>body{font:24px sans-serif;background:#e1efff;color:#152244;margin:30px}</style>';
  let submissions = 0;
  const server = createServer((request, response) => {
    if (request.method === 'POST' && request.url === '/submit') {
      response.end(String(++submissions));
      return;
    }
    response.writeHead(200, {'Content-Type':'text/html; charset=utf-8'});
    if (request.url === '/replace') {
      response.end(style + `<form id="entry"><label>Name <input id="name"></label><button id="save">Save</button></form>
        <main id="result">Ready</main><script>
        const nameField = document.getElementById('name');
        const result = document.getElementById('result');
        nameField.oninput = function () {
          const old = document.getElementById('save');
          const replacement = old.cloneNode(true);
          old.onclick = function () { result.textContent = 'Unexpected click'; };
          old.replaceWith(replacement);
          result.textContent = 'Replaced';
        };
        document.getElementById('entry').onsubmit = async function (event) {
          event.preventDefault();
          const reply = await fetch('/submit', {method:'POST'});
          result.textContent = (await reply.text()) === '1' ? 'Saved ' + nameField.value : 'Duplicate';
          this.remove();
        };
        </script>`);
      return;
    }
    response.end(style + (request.url === '/expected' ? '<main id="result">Saved Ada Lovelace</main>' :
      `<form id="entry"><label>Name <input id="name"></label><button id="save">Save</button></form>
      <main id="result">Ready</main><script>
      document.getElementById("entry").onsubmit = function (event) {
        event.preventDefault();
        document.getElementById("result").textContent = "Saved " + document.getElementById("name").value;
        this.remove();
      };
      </script>`));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const fixture = 'http://127.0.0.1:' + server.address().port;
  function launch(timeout = 5000, interactive = false) {
    const flags = interactive ? ['--interactive'] : [];
    return spawn(process.execPath, [cli, '--json', ...flags, '--viewport', '640x360', '--timeout', String(timeout), fixture],
      {cwd:dir, stdio:['pipe','pipe','inherit'], timeout:20000});
  }
  async function drive(commands, code = 0, timeout = 5000, trailing = []) {
    const child = launch(timeout);
    let stdout = '';
    child.stdout.setEncoding('utf8').on('data', s => stdout += s);
    const closed = once(child, 'close');
    // A terminal agent can keep stdin open. Quit and errors must still terminate.
    child.stdin.write(commands.concat(trailing).join('\n') + '\n');
    const [actual] = await closed;
    const rows = stdout.trim().split('\n').map(s => JSON.parse(s));
    assert.equal(actual, code, JSON.stringify(rows.at(-1)));
    assert.equal(rows[0].command, 'start');
    assert.equal(rows[0].ok, true);
    assert.ok(rows[0].browserVersion);
    assert.equal(Object.hasOwn(rows[0], 'endpoint'), false);
    assert.doesNotMatch(stdout, /ws:\/\/|devtools\/browser/);
    assert.equal(rows.length, commands.length + 1);
    assert.ok(rows.every(r => r.version === 1));
    assert.ok(rows.slice(0,-1).every(r => r.ok));
    assert.ok(Number.isInteger(rows[0].pid) && rows[0].pid > 0);
    assert.throws(() => process.kill(rows[0].pid, 0), {code:'ESRCH'});
    return rows;
  }
  const empty = await drive(['pages', 'quit']);
  assert.deepEqual(empty[1].pages, []);
  if (!live) return;
  const rows = await drive(['open /', 'wait #result Ready', 'snapshot', 'snapshot',
    'screenshot form.png', 'fill @1 Ada Lovelace', 'click @2', 'wait #result Saved Ada Lovelace',
    'snapshot', 'screenshot saved.png', 'goto /expected', 'wait #result Saved Ada Lovelace',
    'screenshot expected.png', 'pages', 'close', 'pages', 'quit']);
  assert.equal(rows[1].page, 'p1');
  assert.match(rows[3].tree, /textbox "Name"/);
  assert.deepEqual(rows[3].elements.map(x => [x.ref,x.id]), [['@1','name'],['@2','save']]);
  assert.deepEqual(rows[3].elements, rows[4].elements);
  assert.match(rows[9].tree, /Saved Ada Lovelace/);
  assert.deepEqual(rows[14].pages, [{id:'p1',url:fixture+'/expected'}]);
  assert.deepEqual(rows[16].pages, []);
  assert.equal(rows.at(-1).ok, true);
  const png = await readFile(join(dir,'saved.png'));
  assert.equal(png.subarray(0,8).toString('hex'), '89504e470d0a1a0a');
  assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20)], [640,360]);
  assert.notDeepEqual(png, await readFile(join(dir,'form.png')));
  assert.deepEqual(png, await readFile(join(dir,'expected.png')));
  const existing = await drive(['open /', 'screenshot saved.png'], 1);
  assert.equal(existing.at(-1).error.code, 'output');
  assert.deepEqual(await readFile(join(dir,'saved.png')), png);
  const stale = await drive(['open /', 'snapshot', 'reload', 'click @2'], 1, 5000, ['screenshot unexpected.png']);
  assert.equal(stale.at(-1).error.code, 'stale');
  await assert.rejects(readFile(join(dir, 'unexpected.png')), {code:'ENOENT'});
  const timeout = await drive(['open /', 'wait #later'], 3, 2000);
  assert.equal(timeout.at(-1).error.code, 'timeout');

  for (const interactive of [false, true]) {
    submissions = 0;
    const child = launch(5000, interactive);
    const closed = once(child, 'close');
    const lines = createInterface({input:child.stdout})[Symbol.asyncIterator]();
    try {
      const start = await feedback(async () => {
        const {value, done} = await lines.next();
        assert.equal(done, false, 'CLI exited before its reply');
        assert.equal(/ws:\/\/|devtools\/browser/.test(value), false);
        if (JSON.parse(value).recoverable) assert.equal(submissions, 0);
        return value;
      }, line => child.stdin.write(line), interactive);
      assert.equal((await lines.next()).done, true);
      assert.equal((await closed)[0], 0);
      assert.ok(Number.isInteger(start.pid) && start.pid > 0);
      assert.throws(() => process.kill(start.pid, 0), {code:'ESRCH'});
    } finally {
      child.stdin.end();
      await closed;
    }
    assert.equal(submissions, 1);
    assert.deepEqual(await readFile(join(dir, interactive ? 'interactive.png' : 'feedback.png')), png);
  }
});
