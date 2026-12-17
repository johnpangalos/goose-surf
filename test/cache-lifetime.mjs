// Linux. Run with KS_HOST=out/ks-serve, the Node host (default), or --chromium.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {readFileSync, readdirSync} from 'node:fs';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {join} from 'node:path';

const deps = process.env.KITESURF_TEST_DEPS ?? join(process.env.HOME, '.cache/kitesurf-goose-deps');
const {chromium} = createRequire(deps + '/')('playwright-core');
const requests = new Map();
const server = createServer((req, res) => {
  const path = req.url;
  const seen = requests.get(path) ?? [];
  requests.set(path, seen);
  seen.push(req.headers['if-none-match'] ?? null);
  res.setHeader('X-Visit', seen.length);
  if (path === '/doc') {
    res.setHeader('Content-Type', 'text/html');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('ETag', '"v1"');
    if (req.headers['if-none-match'] === '"v1"') return res.writeHead(304).end();
    res.setHeader('X-Original', 'kept');
    return res.end('<title>cached document</title>');
  }
  res.setHeader('Cache-Control', 'max-age=3600');
  res.setHeader('Content-Type', 'text/plain');
  if (path === '/bytes') {
    const bytes = Buffer.from([1, 0, 128, 255, 2]);
    if (req.headers.range === 'bytes=1-3') {
      res.setHeader('Content-Range', 'bytes 1-3/5');
      return res.writeHead(206).end(bytes.subarray(1, 4));
    }
    return res.end(bytes);
  }
  if (path === '/part') {
    if (req.headers.range === 'bytes=0-4') {
      res.setHeader('Content-Range', 'bytes 0-4/10');
      return res.writeHead(206).end('01234');
    }
    // The full representation changed. There was no strong validator
    // which would let the browser combine the two representations.
    return res.end('abcdefghij');
  }
  if (req.method === 'POST' || req.method === 'PATCH') {
    res.setHeader('Content-Location', path);
    return res.end('abc');
  }
  res.end('wire-' + seen.length);
});

function treePssKiB(pid) {
  const tree = new Set([pid]);
  let sum = 0;
  for (const id of tree) {
    const dir = '/proc/' + id;
    try {
      for (const tid of readdirSync(dir + '/task')) {
        const ids = readFileSync(dir + '/task/' + tid + '/children', 'utf8');
        for (const child of ids.match(/\d+/g) ?? []) tree.add(Number(child));
      }
      sum += Number(/^Pss:\s+(\d+)/m.exec(readFileSync(dir + '/smaps_rollup', 'utf8'))[1]);
    } catch (e) {
      if (id === pid || !['ENOENT', 'ESRCH'].includes(e.code)) throw e;
    }
  }
  return sum;
}

server.listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = 'http://127.0.0.1:' + server.address().port;
const fresh = page => page.evaluate(async () => {
  const response = await fetch('/fresh');
  return [response.status, response.headers.get('x-visit'), await response.text()];
});
let browser, host;
try {
  if (process.argv.includes('--chromium')) {
    browser = await chromium.launch({executablePath:process.env.CHROMIUM});
  } else {
    const cmd = process.env.KS_HOST;
    host = spawn(cmd || process.execPath, [...(cmd ? [] : ['host/ks-serve.mjs']), '--port', '0'],
      {stdio:['ignore', 'pipe', 'inherit']});
    const [data] = await once(host.stdout, 'data', {signal:AbortSignal.timeout(10000)});
    browser = await chromium.connectOverCDP(/ws:\S+/.exec(String(data))[0]);
  }
  const context = await browser.newContext();
  const page = await context.newPage();
  const first = await page.goto(origin + '/doc');
  assert.equal(first.status(), 200);
  assert.deepEqual(await fresh(page), [200,'1','wire-1']);
  assert.deepEqual(await fresh(page), [200,'1','wire-1']);
  assert.equal(requests.get('/fresh').length, 1);
  const samples = {};
  for (let i = 1; i <= 100; ++i) {
    const response = await page.reload();
    assert.equal(response.status(), 200);
    assert.equal(response.headers()['x-visit'], String(i + 1));
    assert.equal(response.headers()['x-original'], 'kept');
    assert.equal(await page.title(), 'cached document');
    assert.deepEqual(await fresh(page), [200,'1','wire-1']);
    if (host && i % 20 === 0) samples[i] = treePssKiB(host.pid);
  }
  assert.deepEqual(requests.get('/doc'), [null, ...Array(100).fill('"v1"')]);
  assert.equal(requests.get('/fresh').length, 1);
  console.log('100 conditional reloads passed');
  if (host) console.log('Browser tree PSS in KiB', samples);

  const parts = await page.evaluate(async () => {
    const partial = await fetch('/part', {headers:{Range:'bytes=0-4'}});
    const prefix = await partial.text();
    const full = await fetch('/part');
    return [partial.status, prefix, full.status, await full.text()];
  });
  assert.deepEqual(parts, [206,'01234',200,'abcdefghij']);
  assert.equal(requests.get('/part').length, 2);
  const slice = await page.evaluate(async () => {
    await (await fetch('/bytes')).arrayBuffer();
    const r = await fetch('/bytes', {headers:{Range:'bytes=1-3'}});
    return [r.status, r.headers.get('content-range'), ...new Uint8Array(await r.arrayBuffer())];
  });
  assert.deepEqual(slice, [206, 'bytes 1-3/5', 0, 128, 255]);
  if (host) {
    assert.equal(requests.get('/bytes').length, 1);
    const miss = await page.evaluate(async () => {
      const r = await fetch('/unseen', {headers:{'Cache-Control':'only-if-cached'}});
      return [r.status, await r.text()];
    });
    assert.deepEqual(miss, [504, '']);
    assert.equal(requests.has('/unseen'), false);
  }
  for (const method of ['POST','PATCH']) {
    const bodies = await page.evaluate(async method => {
      const path = '/' + method;
      const first = await fetch(path, {method, body:'abc'});
      const body = await first.text();
      const second = await fetch(path);
      return [body, await second.text()];
    }, method);
    const visits = requests.get('/' + method).length;
    console.log(method, 'followed by GET', visits, 'server visits', bodies);
    if (host) assert.equal(visits, 1);
    assert.deepEqual(bodies, ['abc', visits === 1 ? 'abc' : 'wire-2']);
  }

  // The Cache API must keep its own body and drop the caller's abort state.
  await page.evaluate(async () => {
    const cache = await caches.open('local');
    const controller = new AbortController();
    await cache.put(new Request('/fresh', {signal:controller.signal}), new Response('local'));
    controller.abort();
  });
  const session = await context.newCDPSession(page);
  await session.send('Network.enable');
  await session.send('Network.clearBrowserCache');
  assert.deepEqual(await page.evaluate(async () => {
    const cache = await caches.open('local');
    const [key] = await cache.keys();
    return [key.signal.aborted, await (await cache.match(key)).text()];
  }), [false,'local']);
  assert.deepEqual(await fresh(page), [200,'2','wire-2']);
  await session.send('Network.setCacheDisabled', {cacheDisabled:true});
  assert.deepEqual(await fresh(page), [200,'3','wire-3']);
  assert.deepEqual(await fresh(page), [200,'4','wire-4']);
  await context.close();

  const other = await browser.newContext();
  const next = await other.newPage();
  await next.goto(origin + '/doc');
  assert.equal(requests.get('/doc').at(-1), null);
  assert.deepEqual(await fresh(next), [200,'5','wire-5']);
  assert.equal(await next.evaluate(() => caches.has('local')), false);
  await other.close();
  console.log('Cache API, HTTP clearing, bypass and context teardown passed');
} finally {
  await browser?.close();
  host?.kill();
  server.close();
}
