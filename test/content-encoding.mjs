// Exercise both response transports through page Fetch. Requires Node 24,
// Playwright and a Chromium reference binary. All HTTP traffic is loopback.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import zlib from 'node:zlib';

const deps = resolve(process.env.KITESURF_TEST_DEPS ?? join(homedir(), '.cache/kitesurf-goose-deps'));
const { chromium } = createRequire(deps + '/')('playwright-core');
const payload = Buffer.from('Hello world!'.repeat(185));
const fixtures = new Map();
function add(key, coding, data, split = 3) { fixtures.set(key, { coding, data, split }); }
for (const [coding, encode] of Object.entries({
  gzip: zlib.gzipSync, deflate: zlib.deflateSync, br: zlib.brotliCompressSync, zstd: zlib.zstdCompressSync,
})) {
  const full = encode(payload);
  add(coding, coding, full);
  add(coding + '-bad', coding, Buffer.from('not encoded'));
  add(coding + '-short', coding, full.subarray(0, -5));
  add(coding + '-empty', coding, Buffer.alloc(0));
  add(coding + '-concat', coding, Buffer.concat([full, full]));
  add(coding + '-large', coding, encode(Buffer.alloc(1024 * 1024, 97)));
}
const gzip = fixtures.get('gzip').data;
const zstd = fixtures.get('zstd').data;
add('gzip-byte', 'gzip', Buffer.from('n'));
add('gzip-name', 'gzip', Buffer.concat([Buffer.from([31, 139, 8, 8]), gzip.subarray(4, 10), Buffer.from('name\0'), gzip.subarray(10)]), 12);
add('gzip-extra', 'gzip', Buffer.concat([gzip, Buffer.from('extra')]));
add('raw', 'deflate', zlib.deflateRawSync(payload));
add('gzip-br', 'gzip, br', zlib.brotliCompressSync(gzip));
add('zstd-br', 'zstd, br', zlib.brotliCompressSync(zstd));
add('unknown', 'gzip, unknown', gzip);
for (const bits of [22, 23, 24, 25, 26]) {
  // Omit the content size to get an explicit window descriptor. Only the
  // requested history varies. The decoded payload always fits in 3 KiB.
  const frame = zlib.zstdCompressSync(payload, { params: { [zlib.constants.ZSTD_c_contentSizeFlag]: 0 } });
  assert.equal(frame[4] & 32, 0);
  frame[5] = (bits - 10) << 3;
  add('window-' + bits, 'zstd', frame, 5);
  add('second-' + bits, 'zstd', Buffer.concat([zstd, frame]));
  add('split-' + bits, 'zstd', Buffer.concat([zstd, frame]), zstd.length);
}

// Chromium can also abort unrelated in-flight loads after rejecting an
// overlong chain. Keep the depth boundary in its own final requests.
let nested = payload;
for (let depth = 1; depth <= 11; depth++) {
  nested = zlib.gzipSync(nested);
  if (depth >= 10) add('stack-' + depth, Array(depth).fill('gzip').join(', '), nested);
}

const server = createServer((req, res) => {
  const fixture = fixtures.get(req.url.slice(1));
  if (!fixture) { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end('Fixtures'); return; }
  const { coding, data, split } = fixture;
  res.writeHead(200, { 'Content-Encoding': coding, 'Cache-Control': 'no-store', 'Content-Length': data.length });
  res.write(data.subarray(0, split));
  setTimeout(() => res.end(data.subarray(split)), 5);
});
async function check(browser) {
  try {
    const page = await browser.newPage();
    await page.goto('http://127.0.0.1:' + server.address().port + '/');
    const failures = {};
    page.on('requestfailed', req => { failures[new URL(req.url()).pathname.slice(1)] = req.failure().errorText; });
    const results = await page.evaluate(async keys => {
      const results = {};
      for (const key of keys) {
        let response;
        try { response = await fetch('/' + key); }
        catch (e) { results[key] = ['fetch', e.name]; continue; }
        const coding = response.headers.get('content-encoding');
        try {
          const bytes = new Uint8Array(await response.arrayBuffer());
          let sum = 0;
          for (const byte of bytes) sum = (Math.imul(sum, 31) + byte) >>> 0;
          results[key] = [coding, bytes.length, sum];
        } catch (e) { results[key] = [coding, e.name]; }
      }
      return results;
    }, [...fixtures.keys()]);
    return { results, failures };
  } finally { await browser.close(); }
}

server.listen(0, '127.0.0.1');
await once(server, 'listening');
try {
  const reference = await check(await chromium.launch({ executablePath: process.env.CHROMIUM }));
  assert.deepEqual(reference.results['stack-11'], ['fetch', 'TypeError']);
  assert.equal(reference.results['stack-10'][1], payload.length);
  assert.deepEqual(reference.results['window-24'], ['zstd', 'TypeError']);
  assert.equal(reference.results['second-23'][1], payload.length * 2);
  assert.deepEqual(reference.results['gzip-bad'], ['gzip', 'TypeError']);
  assert.equal(reference.failures['window-24'], 'net::ERR_ZSTD_WINDOW_SIZE_TOO_BIG');
  assert.equal(reference.failures['gzip-bad'], 'net::ERR_CONTENT_DECODING_FAILED');
  for (const [command, args] of [[process.env.KS_HOST || 'out/ks-serve', []], [process.execPath, ['host/ks-serve.mjs']]]) {
    const host = spawn(command, [...args, '--port', '0'], { stdio: ['ignore', 'pipe', 'inherit'] });
    try {
      const lines = createInterface({ input: host.stdout });
      const first = await lines[Symbol.asyncIterator]().next();
      const endpoint = first.value?.match(/ws:\/\/\S+/)?.[0];
      if (!endpoint) throw Error('No browser endpoint from ' + command);
      const actual = await check(await chromium.connectOverCDP(endpoint));
      assert.deepEqual(actual, reference);
      console.log(command, fixtures.size, 'response bodies match Chromium');
    } finally { host.kill(); }
  }
} finally { server.close(); }
