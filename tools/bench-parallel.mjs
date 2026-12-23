// Pages loaded and captured per second with many tabs open at once.
// Both browsers get the same raw CDP calls, so client overhead is equal.
// node tools/bench-parallel.mjs goose|chromium [article|rows|script] [tabs...]
// CHROMIUM=/path/to/chrome-headless-shell KS_HOST=out/ks-serve SECONDS=4
import { spawn, fork } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const words = 'The browser parses markup resolves styles builds boxes shapes text and paints pixels before encoding an image for the client'.split(' ');
const prose = (seed, n) => Array.from({length: n}, (_, i) => words[(seed * 7 + i * 5) % words.length]).join(' ') + '.';
const css = `body{margin:0;font:16px/1.5 Arial;color:#223;background:#fafafa}
header{display:flex;gap:16px;padding:12px 24px;background:#134;color:#fff}
main{display:grid;grid-template-columns:3fr 1fr;gap:24px;max-width:1100px;margin:24px auto}
article{background:#fff;padding:24px;border:1px solid #ddd;border-radius:8px}
aside .card{padding:12px;margin-bottom:12px;background:#eef;border-radius:6px;box-shadow:0 1px 3px #0003}
h1{font-size:32px;margin:0 0 12px}h2{font-size:22px}a{color:#06c}
tr:nth-child(odd){background:#eee}td{padding:4px 12px}`;
export const pages = {
  article: id => `<!doctype html><title>${id}</title><link rel="stylesheet" href="/site.css">
<header><b>Site</b>${['Home', 'News', 'About'].map(s => `<span>${s}</span>`).join('')}</header>
<main><article><h1>Article ${id}</h1>${Array.from({length: 24}, (_, i) =>
  (i % 6 ? '' : `<h2>Section ${i}</h2>`) + `<p>${prose(+id + i, 60)} <a href="#${i}">more</a></p>`).join('')}</article>
<aside>${Array.from({length: 8}, (_, i) => `<div class="card"><b>Card ${i}</b><br>${prose(i, 12)}</div>`).join('')}</aside></main>`,
  rows: id => `<!doctype html><title>${id}</title><link rel="stylesheet" href="/site.css"><table>${
    Array.from({length: 500}, (_, i) => `<tr><td>${id}</td><td>Item ${i}</td><td>Details</td></tr>`).join('')}</table>`,
  script: id => `<!doctype html><title>${id}</title><link rel="stylesheet" href="/site.css"><table></table><script>
const t = document.querySelector('table');
for (let i = 0; i < 500; i++) { const r = document.createElement('tr');
  for (const s of ['${id}', 'Item ' + i, 'Details']) { const d = document.createElement('td'); d.textContent = s; r.append(d); }
  t.append(r); }
document.body.dataset.height = t.offsetHeight;
</script>`,
};

function treeStats(pid, seen = new Set()) {
  if (seen.has(pid)) return {pss: 0, processes: 0};
  seen.add(pid);
  let pss = 0, processes = 0;
  try {
    pss = Number(/^Pss:\s+(\d+)/m.exec(readFileSync(`/proc/${pid}/smaps_rollup`, 'utf8'))[1]) / 1024;
    processes = 1;
    for (const tid of readdirSync(`/proc/${pid}/task`)) {
      for (const child of readFileSync(`/proc/${pid}/task/${tid}/children`, 'utf8').trim().split(/\s+/)) {
        if (!child) continue;
        const sub = treeStats(Number(child), seen);
        pss += sub.pss; processes += sub.processes;
      }
    }
  } catch (e) { if (!['ENOENT', 'ESRCH'].includes(e.code)) throw e; }
  return {pss, processes};
}

class Client {
  static async open(url) {
    const c = new Client();
    c.ws = new WebSocket(url);
    c.next = 1; c.calls = new Map(); c.waits = new Map();
    c.ws.onmessage = ({data}) => {
      const m = JSON.parse(data);
      if (m.id) {
        const [resolve, reject] = c.calls.get(m.id);
        c.calls.delete(m.id);
        m.error ? reject(new Error(JSON.stringify(m.error))) : resolve(m.result);
      } else {
        const key = m.sessionId + m.method;
        c.waits.get(key)?.(m.params);
        c.waits.delete(key);
      }
    };
    await new Promise((resolve, reject) => { c.ws.onopen = resolve; c.ws.onerror = reject; });
    return c;
  }
  send(method, params = {}, sessionId) {
    const id = this.next++;
    return new Promise((resolve, reject) => {
      this.calls.set(id, [resolve, reject]);
      this.ws.send(JSON.stringify({id, method, params, sessionId}));
    });
  }
  event(sessionId, method) { return new Promise(resolve => this.waits.set(sessionId + method, resolve)); }
}

async function launch(kind) {
  const profile = await mkdtemp(join(tmpdir(), 'surf-parallel-'));
  const child = kind === 'goose'
    ? spawn(process.env.KS_HOST ?? 'out/ks-serve', ['--port', '0'], {stdio: ['ignore', 'pipe', 'pipe']})
    : spawn(process.env.CHROMIUM, ['--headless', '--no-sandbox', '--remote-debugging-port=0', '--hide-scrollbars',
        '--user-data-dir=' + profile, '--disable-background-networking', '--no-first-run', 'about:blank'], {stdio: ['ignore', 'pipe', 'pipe']});
  let text = '';
  const url = await new Promise((resolve, reject) => {
    const read = d => { text += d; const m = /ws:\/\/\S+(?=\s)/.exec(text); if (m) resolve(m[0]); };
    child.stdout.on('data', read); child.stderr.on('data', read);
    child.once('exit', () => reject(new Error('Browser exited: ' + text)));
  });
  return {child, url, stop: async () => {
    const gone = once(child, 'exit'); child.kill(); await gone;
    await rm(profile, {recursive: true, force: true, maxRetries: 5});
  }};
}

async function visit(c, url) {
  const {targetId} = await c.send('Target.createTarget', {url: 'about:blank', width: 1280, height: 800});
  const {sessionId} = await c.send('Target.attachToTarget', {targetId, flatten: true});
  await c.send('Page.enable', {}, sessionId);
  await c.send('Emulation.setDeviceMetricsOverride', {width: 1280, height: 800, deviceScaleFactor: 1, mobile: false}, sessionId);
  const loaded = c.event(sessionId, 'Page.loadEventFired');
  await c.send('Page.navigate', {url}, sessionId);
  await loaded;
  const {data} = await c.send('Page.captureScreenshot', {format: 'png'}, sessionId);
  await c.send('Target.closeTarget', {targetId});
  return data;
}

if (process.argv[2] === '--serve') {
  const server = createServer((req, res) => {
    const [, name, id] = req.url.split('/');
    if (name === 'site.css') { res.setHeader('content-type', 'text/css'); res.end(css); return; }
    res.statusCode = pages[name] ? 200 : 404;
    res.setHeader('content-type', 'text/html');
    res.end(pages[name]?.(id));
  }).listen(0, '127.0.0.1', () => process.send(server.address().port));
} else {
  const [kind, name = 'article', ...tabs] = process.argv.slice(2);
  assert(['goose', 'chromium'].includes(kind) && pages[name]);
  const seconds = Number(process.env.SECONDS ?? 4);
  const server = fork(new URL(import.meta.url).pathname, ['--serve']);
  const [port] = await once(server, 'message');
  const browser = await launch(kind);
  try {
    const c = await Client.open(browser.url);
    const url = id => `http://127.0.0.1:${port}/${name}/${id}`;
    let id = 0, last;
    for (let i = 0; i < 5; i++) await visit(c, url(id++));
    for (const count of tabs.length ? tabs.map(Number) : [1, 4, 16]) {
      const times = [], began = performance.now(), end = began + seconds * 1000;
      let peak = 0;
      const timer = setInterval(() => { peak = Math.max(peak, treeStats(browser.child.pid).pss); }, 250);
      await Promise.all(Array.from({length: count}, async () => {
        while (performance.now() < end) {
          const t = performance.now();
          last = await visit(c, url(id++));
          times.push(performance.now() - t);
        }
      }));
      clearInterval(timer);
      const wall = performance.now() - began;
      times.sort((a, b) => a - b);
      console.log(JSON.stringify({kind, page: name, tabs: count, pages: times.length,
        pagesPerSecond: +(times.length / wall * 1000).toFixed(1), medianMs: +times[times.length >> 1].toFixed(2),
        p95Ms: +times[Math.floor(times.length * .95)].toFixed(2), peakPssMiB: +peak.toFixed(1)}));
    }
    if (process.env.PNG) await writeFile(process.env.PNG, Buffer.from(last, 'base64'));
    c.ws.close();
  } finally { await browser.stop(); server.kill(); }
}
