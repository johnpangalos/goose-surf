// Verify the HTTP/1 pool against the server's actual sockets. CDP counters
// alone cannot show whether two browser contexts used the same connection.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {join} from 'node:path';

const deps = process.env.KITESURF_TEST_DEPS ?? join(process.env.HOME, '.cache/kitesurf-goose-deps');
const {chromium} = createRequire(deps + '/')('playwright-core');
const sockets = new Map(), posts = [];
const server = createServer((req, res) => {
  const {socket, url} = req;
  sockets.set(url, socket);
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Content-Type','text/plain');
  if (url === '/chunk') {
    res.write('one');
    res.addTrailers({'X-Note':'done'});
    return res.end('two');
  }
  if (url === '/post') {
    const parts = [];
    req.on('data', data => parts.push(data));
    req.on('end', () => {
      posts.push(Buffer.concat(parts).toString());
      socket.destroy();
    });
    return;
  }
  if (url === '/short') {
    res.writeHead(200, {'Content-Length':8});
    return res.end('short', () => socket.end());
  }
  if (url === '/close') res.setHeader('Connection','close');
  if (url === '/extra' || url === '/duplicate') {
    const length = url === '/duplicate' ? '2, 2' : '2';
    const extra = url === '/extra' ? 'unclaimed' : '';
    return socket.write('HTTP/1.1 200 OK\r\nCache-Control: no-store\r\nContent-Length: ' +
      length + '\r\n\r\nok' + extra);
  }
  res.end('ok');
});
server.keepAliveTimeout = 15000;
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const root = 'http://127.0.0.1:' + server.address().port;
const host = spawn(process.env.KS_HOST ?? 'out/ks-serve', ['--port','0'], {
  env:{...process.env, KS_FIXTURE_ORIGINS:root}, stdio:['ignore','pipe','inherit'],
});
let browser;
try {
  const [line] = await once(host.stdout, 'data', {signal:AbortSignal.timeout(10000)});
  browser = await chromium.connectOverCDP(/ws:\S+/.exec(line)[0]);
  const page = await browser.newPage();
  const cdp = await page.context().newCDPSession(page);
  const responses = new Map();
  cdp.on('Network.responseReceived', ({response}) => responses.set(new URL(response.url).pathname, response));
  await cdp.send('Network.enable');
  await page.goto(root + '/first');
  const read = path => page.evaluate(async path => (await fetch(path)).text(), path);
  assert.equal(await read('/chunk'), 'onetwo');
  assert.equal(await read('/third'), 'ok');
  const first = sockets.get('/first');
  assert.ok(first);
  const id = responses.get('/first').connectionId;
  assert.ok(id);
  assert.equal(responses.get('/first').connectionReused, false);
  for (const path of ['/chunk','/third']) {
    assert.ok(sockets.get(path) === first, path);
    assert.equal(responses.get(path).connectionId, id);
    assert.equal(responses.get(path).connectionReused, true);
  }
  const other = await browser.newPage();
  await other.goto(root + '/other');
  assert.ok(sockets.get('/other') !== first);
  assert.equal(await read('/again'), 'ok');
  assert.ok(sockets.get('/again') === first);
  console.log('Server sockets and CDP agree on reuse after fixed and chunked responses and context isolation');

  // Observe a peer FIN while the connection is idle. Start the next
  // request only after the server sees its socket close.
  const closed = once(first, 'close', {signal:AbortSignal.timeout(5000)});
  first.end();
  await closed;
  assert.equal(await read('/fresh'), 'ok');
  assert.ok(sockets.get('/fresh') !== first);
  assert.equal(responses.get('/fresh').connectionReused, false);
  assert.notEqual(responses.get('/fresh').connectionId, id);

  for (const path of ['/close', '/extra', '/duplicate', '/short']) {
    if (path === '/short') await assert.rejects(read(path), /TypeError|NetworkError/);
    else assert.equal(await read(path), 'ok');
    assert.equal(await read('/after'), 'ok');
    assert.ok(sockets.get('/after') !== sockets.get(path), path);
  }
  console.log('Idle peer close, Connection close, surplus bytes, duplicate lengths and truncation discarded');

  const result = await page.evaluate(() => fetch('/post', {method:'POST', body:'deliver once'})
    .then(() => 'success', e => e.name));
  assert.equal(result, 'TypeError');
  assert.ok(sockets.get('/post') === sockets.get('/after'));
  assert.deepEqual(posts, ['deliver once']);
  assert.equal(await read('/last'), 'ok');
  await once(sockets.get('/last'), 'close', {signal:AbortSignal.timeout(5000)});
  console.log('Interrupted POST delivered once and the final idle connection expired');
} finally {
  await browser?.close();
  host.kill();
  server.close();
  server.closeAllConnections();
}
