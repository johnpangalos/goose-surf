// Runs the cases of a round's tasks: test/rounds/<folder>/visible.mjs, or a file like it.
//   node test/rounds/run.mjs <file> [<task id>...] [--chromium <path>] [--grade]
// It prints one line per task, `<id> 5/6 | <case>: <what was wrong>`, and exits 1 if a case failed;
// with --grade it always exits 0. The browser is KS_HOST (default out/ks-serve), playwright-core
// comes from KITESURF_TEST_DEPS.
//
// A file is only `export default { '<task id>': { '<what holds>': <case>, ... }, ... };`. A case is
// the code of an async function that runs in a page and throws when something is wrong, or
//   { body, path, press, then, serve }
// path: the page to open (default '/', an empty HTML page in standards mode); press: a key pressed
// after body; then: code that runs after it (globals of the page last, constants don't); serve: what
// the server gives, { '/a.js': ['text/javascript', 'code', { 'Some-Header': 'x' }], ... }; '/' can be
// given too. location.origin.replace('127.0.0.1', 'localhost') is the same server on another origin.
// The code can use HELPERS below.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const HELPERS = String.raw`
  const need = (ok, what) => { if (!ok) throw new Error('CHECK ' + what); };
  const same = (got, want, what = 'value') => need(JSON.stringify(got) === JSON.stringify(want), what + ': got ' + JSON.stringify(got) + ', want ' + JSON.stringify(want));
  const threw = f => { try { f(); } catch (e) { return e.name; } return 'nothing'; };
  const rejects = p => Promise.resolve(p).then(() => 'nothing', e => e.name);
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const frames = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  const until = async (f, ms = 3000) => { for (const end = performance.now() + ms; performance.now() < end; await wait(20)) { const v = await f(); if (v) return v; } throw new Error('CHECK it never came true: ' + f); };
  const css = text => { const s = document.createElement('style'); s.textContent = text; document.head.append(s); return s; };
  const html = text => { document.body.innerHTML = text; return document.body.firstElementChild; };
  const $ = s => document.querySelector(s);
  const cs = (e, p, pseudo) => getComputedStyle(typeof e === 'string' ? $(e) : e, pseudo)[p];
  const box = e => (typeof e === 'string' ? $(e) : e).getBoundingClientRect();
  const desc = (C, n) => Object.getOwnPropertyDescriptor(C.prototype, n) || {};
  const frame = async (src = '/') => { const f = document.createElement('iframe'); const loaded = new Promise(r => f.onload = r); f.src = src; document.body.append(f); await loaded; return f; };
  const pixel = (c, x = 1, y = 1) => { const o = document.createElement('canvas'); o.width = o.height = 300; const g = o.getContext('2d'); g.drawImage(c, 0, 0); return [...g.getImageData(x, y, 1, 1).data]; };`;

const args = process.argv.slice(2);
const grade = args.includes('--grade');
const at = args.indexOf('--chromium');
const chromiumPath = at < 0 ? '' : args.splice(at, 2)[1];
const [file, ...ids] = args.filter(a => a !== '--grade');
const all = (await import(pathToFileURL(resolve(file)).href)).default;
const names = ids.length ? ids.filter(n => !grade || Object.hasOwn(all, n)) : Object.keys(all);
const unknown = names.filter(n => !Object.hasOwn(all, n));
if (unknown.length) {
  console.log(`FAIL ${file} has no cases for ${unknown.join(', ')}`);
  process.exit(2);
}

let serve = {};
const server = createServer((req, res) => {
  const [type, body, headers] = serve[req.url] ?? serve[req.url.split('?')[0]] ?? ['text/html', '<!doctype html><title>round</title><body>'];
  res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store', ...headers });
  res.end(body);
}).listen(0);
await once(server, 'listening');
const { chromium } = createRequire(`${resolve(process.env.KITESURF_TEST_DEPS ?? 'examples')}/`)('playwright-core');

let host, browser;
const stop = async () => { await Promise.race([browser?.close().catch(() => {}), new Promise(r => setTimeout(r, 2000))]); host?.kill('SIGKILL'); };
const start = async () => {
  if (chromiumPath) return void (browser = await chromium.launch({ executablePath: chromiumPath }));
  const bin = resolve(process.env.KS_HOST ?? 'out/ks-serve'), dir = dirname(bin);
  host = spawn(bin, ['--engine', join(dir, 'ks-engine'), '--assets', join(dir, 'assets'), '--port', '0'], { cwd: dir, stdio: ['ignore', 'pipe', 'inherit'] });
  const [line] = await once(host.stdout, 'data', { signal: AbortSignal.timeout(10000) });
  browser = await chromium.connectOverCDP(/ws:\S+/.exec(line)[0]);
};
const limit = (p, ms) => { let timer; return Promise.race([p, new Promise((_, no) => { timer = setTimeout(() => no(new Error('timed out')), ms); })]).finally(() => clearTimeout(timer)); };
// A case may crash or hang the browser: the next one then gets a new one.
const newPage = async () => {
  try { return await limit(browser.newPage(), 5000); }
  catch { await stop(); await start(); return limit(browser.newPage(), 5000); }
};
let failed = false;
try {
  await start();
  for (const name of names) {
    const wrong = [], cases = Object.entries(all[name]);
    for (const [what, how] of cases) {
      const { path = '/', body = how, press, then } = how;
      serve = how.serve ?? {};
      try {
        const p = await newPage();
        try {
          await p.goto(`http://127.0.0.1:${server.address().port}${path}`, { timeout: 5000 });
          await limit(p.evaluate(`(async () => { ${HELPERS} ${body}\n })()`), 8000);
          if (press) await limit(p.keyboard.press(press), 5000);
          if (then) await limit(p.evaluate(`(async () => { ${HELPERS} ${then}\n })()`), 8000);
        } finally { await limit(p.close(), 2000).catch(() => {}); }
      } catch (e) {
        wrong.push(`${what}: ${e.message.split('\n')[0].replace(/^.*?CHECK /, '').slice(0, 160)}`);
      }
    }
    if (wrong.length) failed = true;
    console.log(`${name} ${cases.length - wrong.length}/${cases.length}${wrong.length ? ` | ${wrong.join(' | ')}` : ''}`);
  }
} finally {
  await stop();
  server.close();
}
process.exit(failed && !grade ? 1 : 0);
