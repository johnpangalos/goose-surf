// Exercise two loopback origins and count requests at the disallowed server.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {join} from 'node:path';

const deps = process.env.KITESURF_TEST_DEPS ?? join(process.env.HOME, '.cache/kitesurf-goose-deps');
const {chromium} = createRequire(deps + '/')('playwright-core');
const listen = async server => {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return 'http://127.0.0.1:' + server.address().port;
};
const hits = [];
const other = createServer((req, res) => {
  hits.push(req.url);
  res.writeHead(200, {'access-control-allow-origin':'*'});
  res.end('unexpected');
});
other.on('upgrade', (req, socket) => { hits.push(req.url); socket.destroy(); });
const blocked = await listen(other);
const app = createServer((req, res) => {
  if (req.url === '/app') {
    res.writeHead(200, {'content-type':'text/html'});
    return res.end('<title>local</title>');
  }
  if (req.url.startsWith('/echo')) return res.end(req.url);
  if (req.url === '/ok') return res.end('ok');
  if (req.url === '/worker.js') {
    res.writeHead(200, {'content-type':'text/javascript'});
    return res.end("fetch('" + blocked + "/worker').then(()=>postMessage('bad'),()=>postMessage('blocked'))");
  }
  res.writeHead(302, {location:blocked + req.url});
  res.end();
});
const allowed = await listen(app);
const host = spawn(process.env.KS_HOST ?? 'out/ks-serve', ['--port','0'], {
  env:{...process.env, KS_FIXTURE_ORIGINS:allowed}, stdio:['ignore','pipe','inherit'],
});
let browser;
try {
  const [line] = await once(host.stdout, 'data');
  browser = await chromium.connectOverCDP(/ws:\S+/.exec(String(line))[0]);
  const page = await browser.contexts()[0].newPage();
  await page.goto(allowed + '/app');
  assert.equal(await page.title(), 'local');
  // Browser URLs preserve bare percentages alongside valid percent escapes.
  for (const path of ['/echo?width=50%&radius=10%%2090%&unit=%25', '/echo%/a%2Fb?count=3']) {
    assert.equal(await page.evaluate(url => fetch(url).then(r => r.text()), path), path);
  }
  assert.deepEqual(await page.evaluate(async blocked => {
    const load = url => fetch(url).then(r => r.text(), () => 'blocked');
    const worker = new Worker('/worker.js');
    const fromWorker = new Promise(done => { worker.onmessage = e => done(e.data); });
    const ws = new WebSocket(blocked.replace('http:', 'ws:') + '/socket');
    const fromSocket = new Promise(done => {
      ws.onopen = () => done('bad');
      ws.onerror = ws.onclose = () => done('blocked');
    });
    const result = await Promise.all([load('/ok'), load('/redirect'), load(blocked + '/direct'), fromWorker, fromSocket]);
    worker.terminate();
    return result;
  }, blocked), ['ok','blocked','blocked','blocked','blocked']);
  await assert.rejects(page.goto(allowed + '/navigate', {timeout:5000}), e => e.name !== 'TimeoutError');
  assert.deepEqual(hits, []);
  console.log('Allowed origin loaded. No disallowed requests reached the second fixture.');
} finally {
  await browser?.close();
  host.kill();
  app.closeAllConnections();
  other.closeAllConnections();
  app.close();
  other.close();
}
