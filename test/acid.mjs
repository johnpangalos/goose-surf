// The Acid tests (test/fixtures/acid), served from a local server with no network.
//   node test/acid.mjs                  print the results and fail on any regression from
//                                       test/fixtures/acid/baseline.json
//   node test/acid.mjs --record         write the current results as the baseline
//   node test/acid.mjs --pass acid3:17  also require Acid3 subtest 17 to pass (repeatable)
//   node test/acid.mjs --zero acid2:row5  also require no pixel difference in that Acid2 region
// Acid1: pixels differing from the reference GIF (rendered by the same browser, so the same
// image decoder) in the block of boxes; text and radio buttons always differ (other fonts). Acid2: pixels differing between test.html#top
// and reference.html, in total and per region (the face's 14 rows of 12 px, plus "text").
// Acid3: the score and each failing subtest with its message.
// ACID_SHOTS=<dir> saves every screenshot there. The browser is KS_HOST (default out/ks-serve), with ks-engine and assets beside it.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {existsSync, readFileSync, writeFileSync} from 'node:fs';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {once} from 'node:events';
import {dirname, extname, join, normalize, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {crc32, inflateSync} from 'node:zlib';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, 'fixtures/acid');
const baselineFile = join(root, 'baseline.json');
const args = process.argv.slice(2);
const record = args.includes('--record');
const wants = (flag) => args.flatMap((a, i) => a === flag ? [args[i + 1]] : []);
const deps = process.env.KITESURF_TEST_DEPS ?? join(process.env.HOME, '.cache/kitesurf-goose-deps');
const {chromium} = createRequire(deps + '/')('playwright-core');

function pixels(png) {
  assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', 'PNG signature');
  const w = png.readUInt32BE(16), h = png.readUInt32BE(20), bpp = {2: 3, 6: 4}[png[25]];
  assert(bpp && png[24] === 8 && png[28] === 0, 'unsupported PNG');
  const idat = [];
  for (let at = 8; at < png.length;) {
    const len = png.readUInt32BE(at), kind = png.toString('ascii', at + 4, at + 8), end = at + 8 + len;
    assert.equal(png.readUInt32BE(end), crc32(png.subarray(at + 4, end)), `PNG ${kind} checksum`);
    if (kind === 'IDAT') idat.push(png.subarray(at + 8, end));
    at = end + 4;
  }
  const stride = w * bpp, bytes = inflateSync(Buffer.concat(idat)), rgb = Buffer.alloc(w * h * 3);
  let prev = Buffer.alloc(stride);
  for (let y = 0; y < h; y++) {
    const start = y * (stride + 1), filter = bytes[start], row = Buffer.alloc(stride);
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? row[i - bpp] : 0, b = prev[i], c = i >= bpp ? prev[i - bpp] : 0;
      const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c);
      row[i] = (bytes[start + i + 1] + [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][filter]) & 255;
    }
    for (let x = 0; x < w; x++) for (let k = 0; k < 3; k++) rgb[(y * w + x) * 3 + k] = row[x * bpp + k];
    prev = row;
  }
  return {w, h, rgb};
}

// Pixels that differ in [x0, x1) x [y0, y1) of two screenshots of the same size.
function differing(a, b, x0, y0, x1, y1) {
  let n = 0;
  for (let y = y0; y < Math.min(y1, a.h); y++) for (let x = x0; x < Math.min(x1, a.w); x++) {
    const p = (y * a.w + x) * 3;
    if (a.rgb[p] !== b.rgb[p] || a.rgb[p + 1] !== b.rgb[p + 1] || a.rgb[p + 2] !== b.rgb[p + 2]) n++;
  }
  return n;
}

// Static files from test/fixtures/acid. A file's WPT `<name>.headers` sidecar sets its headers;
// `?pipe=status(404)` answers 404, as wptserve does for Acid2's object fallback.
const types = {'.html': 'text/html', '.htm': 'text/html', '.png': 'image/png', '.gif': 'image/gif',
  '.css': 'text/css', '.txt': 'text/plain', '.xml': 'application/xml'};
const server = createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  const file = normalize(join(root, decodeURIComponent(url.pathname)));
  if (!file.startsWith(root + '/') || !existsSync(file) || file.endsWith('.headers')) {
    res.writeHead(404, {'Content-Type': 'text/plain'}); res.end('not found'); return;
  }
  const headers = {'Content-Type': types[extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-store'};
  if (existsSync(file + '.headers')) for (const line of readFileSync(file + '.headers', 'utf8').split('\n')) {
    const at = line.indexOf(':');
    if (at > 0) headers[line.slice(0, at).trim()] = line.slice(at + 1).trim();
  }
  res.writeHead(/status\(404\)/.test(url.search) ? 404 : 200, headers);
  res.end(readFileSync(file));
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = 'http://127.0.0.1:' + server.address().port;

const hostPath = resolve(process.env.KS_HOST ?? 'out/ks-serve'), dir = dirname(hostPath);
const host = spawn(hostPath, ['--engine', join(dir, 'ks-engine'), '--assets', join(dir, 'assets'), '--port', '0'],
  {cwd: dir, stdio: ['ignore', 'pipe', 'inherit']});
let browser;
const result = {};
try {
  const [out] = await once(host.stdout, 'data', {signal: AbortSignal.timeout(10000)});
  browser = await chromium.connectOverCDP(/ws:\S+/.exec(out)[0]);
  const shot = async (url, width, height) => {
    const page = await browser.newPage({viewport: {width, height}});
    await page.goto(origin + url, {timeout: 30000});
    await page.waitForTimeout(500);
    const raw = await page.screenshot({type: 'png'});
    if (process.env.ACID_SHOTS) writeFileSync(join(process.env.ACID_SHOTS, url.replace(/[^a-z0-9]+/gi, '-').replace(/^-/, '') + '.png'), raw);
    const png = pixels(raw);
    await page.close();
    return png;
  };

  // Acid1: the reference GIF is a screenshot with 72 px of browser chrome above the page and
  // 6 px of frame to its left. Compare the 490x330 block of boxes above the closing paragraph.
  // Every differing pixel at baseline was text or a radio button, which the test exempts
  // (font rasterization and form widgets); the box layout matched exactly.
  {
    const test = await shot('/acid1/test.html', 800, 600);
    const ref = await shot('/acid1/ref-frame.html', 800, 600);
    let n = 0;
    for (let y = 0; y < 330; y++) for (let x = 0; x < 490; x++) {
      const p = (y * test.w + x) * 3, q = ((y + 72) * ref.w + x + 6) * 3;
      if (test.rgb[p] !== ref.rgb[q] || test.rgb[p + 1] !== ref.rgb[q + 1] || test.rgb[p + 2] !== ref.rgb[q + 2]) n++;
    }
    result.acid1 = {differingPixels: n, of: 490 * 330};
  }

  // Acid2: the face is 14 rows of 12 px; reference.html places it at (72, 108) below the text.
  {
    const test = await shot('/acid2/test.html#top', 800, 600);
    const ref = await shot('/acid2/reference.html', 800, 600);
    const regions = {text: differing(test, ref, 0, 0, 800, 108)};
    for (let r = 0; r < 14; r++) regions['row' + r] = differing(test, ref, 0, 108 + 12 * r, 800, 120 + 12 * r);
    regions.below = differing(test, ref, 0, 276, 800, 600);
    result.acid2 = {differingPixels: differing(test, ref, 0, 0, 800, 600), regions};
  }

  // Acid3: the page posts every subtest's result to its parent, which at the top level is itself.
  {
    const page = await browser.newPage({viewport: {width: 800, height: 600}});
    await page.addInitScript(() => {
      window.__acid = {total: null, results: {}};
      addEventListener('message', (e) => {
        if (e.data && 'num_tests' in e.data) window.__acid.total = e.data.num_tests;
        else if (e.data && 'result' in e.data) window.__acid.results[e.data.test] = e.data.result === 'pass' ? 'pass' : String(e.data.message);
      });
    });
    await page.goto(origin + '/acid3/test.html', {timeout: 30000});
    await page.waitForFunction(() => !document.documentElement.classList.contains('reftest-wait'), null, {timeout: 120000})
      .catch(() => console.log('acid3: the run did not finish within 120 s'));
    const {total, results} = await page.evaluate(() => window.__acid);
    const failing = {};
    for (let i = 0; i < (total ?? 100); i++) if (results[i] !== 'pass') failing[i] = results[i] ?? 'no result';
    result.acid3 = {score: Object.values(results).filter((r) => r === 'pass').length, of: total, failing};
    await page.close();
  }
} finally {
  await browser?.close().catch(() => {});
  host.kill();
  server.close();
}

console.log(`acid1: ${result.acid1.differingPixels} of ${result.acid1.of} pixels differ from the reference`);
console.log(`acid2: ${result.acid2.differingPixels} pixels differ from the reference; by region ` +
  Object.entries(result.acid2.regions).filter(([, n]) => n).map(([k, n]) => `${k}=${n}`).join(' '));
console.log(`acid3: ${result.acid3.score}/${result.acid3.of}`);
for (const [i, m] of Object.entries(result.acid3.failing)) console.log(`  acid3 subtest ${i} fails: ${m}`);

if (record) {
  writeFileSync(baselineFile, JSON.stringify(result, null, 1) + '\n');
  console.log('recorded', baselineFile);
  process.exit(0);
}
const problems = [];
const base = JSON.parse(readFileSync(baselineFile, 'utf8'));
if (result.acid1.differingPixels > base.acid1.differingPixels) problems.push(`acid1 differs in ${result.acid1.differingPixels} pixels, baseline ${base.acid1.differingPixels}`);
for (const [k, n] of Object.entries(result.acid2.regions)) if (n > base.acid2.regions[k]) problems.push(`acid2 ${k} differs in ${n} pixels, baseline ${base.acid2.regions[k]}`);
for (let i = 0; i < base.acid3.of; i++) if (!(i in base.acid3.failing) && i in result.acid3.failing) problems.push(`acid3 subtest ${i} passed in the baseline and now fails: ${result.acid3.failing[i]}`);
for (const w of wants('--pass')) { const i = Number(w.replace('acid3:', '')); if (i in result.acid3.failing) problems.push(`acid3 subtest ${i} must pass: ${result.acid3.failing[i]}`); }
for (const w of wants('--zero')) { const k = w.replace('acid2:', ''); if (result.acid2.regions[k] !== 0) problems.push(`acid2 ${k} must match the reference: ${result.acid2.regions[k]} pixels differ`); }
for (const p of problems) console.log('FAIL ' + p);
console.log(problems.length ? 'FAIL acid' : 'PASS acid');
process.exit(problems.length ? 1 : 0);
