// Alternate between two compact runtime directories on one loopback server.
// Run e.g. node test/loopback-http.mjs out/before out/after
import {spawn} from 'node:child_process';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {once} from 'node:events';
import {join, resolve} from 'node:path';
import assert from 'node:assert/strict';

const deps = process.env.KITESURF_TEST_DEPS ?? join(process.env.HOME, '.cache/kitesurf-goose-deps');
const {chromium} = createRequire(deps + '/')('playwright-core');
const dirs = process.argv.slice(2);
assert.equal(dirs.length, 2, 'Pass two compact runtime directories');
let connections = 0, requests = 0;
const server = createServer((req,res) => {
  ++requests;
  res.writeHead(200, {'Content-Type':'text/plain', 'Cache-Control':'no-store', 'Content-Length':11});
  res.end('my response');
});
server.on('connection', () => ++connections);
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const clients = [];
try {
  for (const dir of dirs) {
    const host = spawn(resolve(dir,'ks-serve'), ['--engine',resolve(dir,'ks-engine'),'--assets',resolve(dir,'assets'),'--port','0'], {
      cwd:dir, stdio:['ignore','pipe','inherit'],
    });
    const client = {dir, host, opens:0, times:[]};
    clients.push(client);
    const [out] = await once(host.stdout, 'data', {signal:AbortSignal.timeout(10000)});
    client.browser = await chromium.connectOverCDP(/ws:\S+/.exec(out)[0]);
    client.page = await client.browser.newPage();
    await client.page.goto('http://127.0.0.1:' + server.address().port + '/');
  }
  for (let trial = 0; trial < 16; trial++) {
    for (const client of clients.reverse()) {
      requests = connections = 0;
      const start = performance.now();
      await client.page.evaluate(async () => {
        for (let i = 0; i < 60; i++) {
          const r = await fetch('/' + i);
          if (r.status !== 200 || await r.text() !== 'my response') throw Error('Incorrect response');
        }
      });
      const ms = performance.now() - start;
      assert.equal(requests, 60);
      if (trial < 2) continue;
      client.times.push(ms);
      client.opens += connections;
    }
  }
  for (const {dir, times, opens} of clients) {
    const sorted = times.toSorted((a,b) => a - b);
    console.log(JSON.stringify({dir, newConnections:opens, requests:times.length * 60,
      medianBatchMs:(sorted[6] + sorted[7]) / 2, times}));
  }
} finally {
  for (const {browser, host} of clients) {
    await browser?.close().catch(() => {});
    host.kill();
  }
  server.close();
}
