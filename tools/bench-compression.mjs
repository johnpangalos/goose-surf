// Fixed input, fresh Linux page engine per row. Keep Playwright's large-array
// serializer out of the timed interval. Run with --node or --chromium for parity.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {readFileSync, readdirSync} from 'node:fs';
import {createRequire} from 'node:module';
import {join} from 'node:path';
import * as zlib from 'node:zlib';

const deps = process.env.KITESURF_TEST_DEPS ?? join(process.env.HOME, '.cache/kitesurf-goose-deps');
const {chromium} = createRequire(deps + '/')('playwright-core');
const node = process.argv.includes('--node');
const real = process.argv.includes('--chromium');
const rounds = Number(process.env.ROUNDS ?? 3);
assert(Number.isSafeInteger(rounds) && rounds > 0);
const raw = Buffer.alloc(256 * 1024 + 37);
let seed = 1;
for (let i = 0; i < raw.length; i++) {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  raw[i] = (i & 128) ? i & 31 : seed >>> 24;
}

function processes(root) {
  const tree = new Set([root]);
  for (const pid of tree) {
    const dir = '/proc/' + pid + '/task';
    try {
      for (const tid of readdirSync(dir)) {
        const ids = readFileSync(join(dir, tid, 'children'), 'utf8').trim();
        if (ids) for (const child of ids.split(/ +/)) tree.add(Number(child));
      }
    } catch (e) {
      if (!['ENOENT', 'ESRCH'].includes(e.code)) throw e;
    }
  }
  return tree;
}
function sample(pid) {
  const dir = '/proc/' + pid;
  return {
    cpu: Number(readFileSync(dir + '/schedstat', 'utf8').split(' ')[0]) / 1e6,
    peak: Number(/^VmHWM:\s+(\d+)/m.exec(readFileSync(dir + '/status', 'utf8'))[1])
  };
}

async function transform({format, decode, chunk}) {
  const input = globalThis.input;
  const start = performance.now();
  const stream = decode ? new DecompressionStream(format) : new CompressionStream(format);
  const writer = stream.writable.getWriter();
  const reader = stream.readable.getReader();
  let firstMs = null, beforeClose = 0, bytes = 0;
  const chunks = [];
  const drain = (async () => {
    for (;;) {
      const {done, value} = await reader.read();
      if (done) return;
      if (value.length && firstMs === null) firstMs = performance.now() - start;
      chunks.push(value);
      bytes += value.length;
    }
  })();
  let writes = 0;
  for (let i = 0; i < input.length; i += chunk) {
    await writer.write(input.subarray(i, i + chunk));
    writes++;
  }
  beforeClose = bytes;
  await writer.close();
  await drain;
  globalThis.output = chunks;
  return {writes, bytes, beforeClose, firstMs, totalMs: performance.now() - start};
}

let browser, host;
try {
  if (real) browser = await chromium.launch({executablePath: process.env.CHROMIUM});
  else {
    host = spawn(node ? process.execPath : process.env.KS_HOST || 'out/ks-serve',
      [...(node ? ['host/ks-serve.mjs'] : []), '--port', '0'], {stdio:['ignore','pipe','inherit']});
    const [data] = await once(host.stdout, 'data', {signal:AbortSignal.timeout(10000)});
    browser = await chromium.connectOverCDP(/ws:\S+/.exec(String(data))[0]);
  }
  const context = await browser.newContext();
  await (await context.newPage()).close();
  for (const [format, pack, unpack] of [
    ['gzip', zlib.gzipSync, zlib.gunzipSync],
    ['deflate', zlib.deflateSync, zlib.inflateSync],
    ['deflate-raw', zlib.deflateRawSync, zlib.inflateRawSync]
  ]) for (const decode of [false, true]) {
    const input = decode ? pack(raw) : raw;
    const sizes = [input.length, 8192, 1024, 128];
    for (let run = 0; run < rounds; run++) for (const chunk of sizes) {
      const before = real ? null : processes(host.pid);
      const page = await context.newPage();
      await page.evaluate(b64 => {
        const s = atob(b64);
        const data = new Uint8Array(s.length);
        for (let i = 0; i < data.length; i++) data[i] = s.charCodeAt(i);
        globalThis.input = data;
      }, input.toString('base64'));
      const pids = real ? [] : [...processes(host.pid)].filter(id => !before.has(id));
      if (!real) assert.equal(pids.length, 1, 'Expected one new page engine, saw ' + pids);
      const start = real ? null : sample(pids[0]);
      const row = await page.evaluate(transform, {format, decode, chunk});
      if (!real) {
        const end = sample(pids[0]);
        row.cpuMs = end.cpu - start.cpu;
        row.peakKiB = end.peak;
      }
      const result = await page.evaluate(() => {
        let s = '';
        for (const bytes of globalThis.output) {
          for (let i = 0; i < bytes.length; i += 4096)
            s += String.fromCharCode(...bytes.subarray(i, i + 4096));
        }
        return btoa(s);
      });
      const out = Buffer.from(result, 'base64');
      assert.equal(out.length, row.bytes);
      assert.deepEqual(decode ? out : unpack(out), raw);
      assert(row.beforeClose > 0 && row.firstMs !== null);
      console.log(JSON.stringify({format, decode, run, input: input.length, chunk, ...row}));
      await page.close();
    }
    sizes.push(sizes.shift());
  }
} finally {
  await browser?.close();
  host?.kill();
}
