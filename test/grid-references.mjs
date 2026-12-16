// Direct measurements for the outstanding Grid reftests. Keep the WPT
// results separate. Every test and reference loads unchanged over HTTP.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { extname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { colors } from '../tools/reference-png.mjs';
import { gitRev, loadManifest } from './manifest.mjs';

const deps = resolve(process.env.KITESURF_TEST_DEPS ?? join(homedir(), '.cache/kitesurf-goose-deps'));
const { chromium } = createRequire(deps + '/')('playwright-core');
const root = process.env.WPT_SRC ?? join(homedir(), '.cache/kitesurf-wpt/src');
assert.equal(gitRev(root), loadManifest().revisions.wpt, 'Use the pinned WPT checkout');
assert(process.env.CHROMIUM, 'Set CHROMIUM to the pinned headless shell');
const cases = (await readFile(new URL('../docs/rendering-comparison.tsv', import.meta.url), 'utf8'))
  .split('\n').map(line => line.split('\t'))
  .filter(([path, result]) => path.startsWith('/css/css-grid/') && result === 'FAIL (reference)');
assert.equal(cases.length, 8, 'Check the Grid reference selection');

const files = new Map();
async function include(path) {
  const data = await readFile(join(root, path));
  files.set(path, data);
  return data;
}
await include('/fonts/ahem.css');
await include('/fonts/Ahem.ttf');
const pairs = [];
for (const [path] of cases) {
  const html = await include(path);
  const [, href] = html.toString().match(/<link rel="match" href="([^"]+)"/);
  const ref = new URL(href, 'http://localhost' + path).pathname;
  await include(ref);
  pairs.push([path, ref]);
}
const types = {'.html':'text/html', '.xht':'application/xhtml+xml', '.css':'text/css', '.ttf':'font/ttf'};
const server = createServer((req, res) => {
  if (!files.has(req.url)) return res.writeHead(404).end();
  res.setHeader('content-type', types[extname(req.url)]);
  res.end(files.get(req.url));
});
const viewport = {width:800, height:600};
async function capture(browser, path) {
  const page = await browser.newPage({viewport});
  try {
    const response = await page.goto('http://127.0.0.1:' + server.address().port + path);
    assert.equal(response.status(), 200, path);
    const geometry = await page.evaluate(async () => {
      await document.fonts.ready;
      const rect = r => [r.x, r.y, r.width, r.height];
      const boxes = Array.from(document.querySelectorAll('body div,body span'), e => rect(e.getBoundingClientRect()));
      const words = [];
      for (const span of document.querySelectorAll('body span')) {
        for (const child of span.childNodes) {
          if (child.nodeType !== 3 || !child.data.trim()) continue;
          const range = document.createRange();
          range.selectNodeContents(child);
          words.push([child.data, ...rect(range.getBoundingClientRect())]);
        }
      }
      return {boxes, words};
    });
    const rgb = colors(await page.screenshot(), viewport.width, viewport.height);
    return {...geometry, rgb};
  } finally { await page.close(); }
}

// Same one-level channel tolerance as the pinned runner. The bounding
// rectangle uses inclusive endpoints so it can also describe a single pixel.
function pixels(a, b) {
  let left = viewport.width, top = viewport.height, right = -1, bottom = -1, count = 0;
  for (let i = 0; i < a.rgb.length; i += 3) {
    if (Math.abs(a.rgb[i] - b.rgb[i]) <= 1 && Math.abs(a.rgb[i+1] - b.rgb[i+1]) <= 1 &&
        Math.abs(a.rgb[i+2] - b.rgb[i+2]) <= 1) continue;
    const x = (i / 3) % viewport.width, y = Math.floor(i / 3 / viewport.width);
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, y);
    bottom = y;
    count++;
  }
  return {count, bounds: count ? [left, top, right, bottom].join(',') : '-'};
}
function matches(a, b) {
  if (!a.length || a.length !== b.length) return '-';
  const n = a.filter((v, i) => v.length === b[i].length && v.every((x,j) => x === b[i][j])).length;
  return n + '/' + a.length;
}

await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const host = spawn(process.env.KS_HOST || 'out/ks-serve', ['--port','0'], {stdio:['ignore','pipe','inherit']});
let goose, chrome;
try {
  const lines = createInterface({input:host.stdout});
  const first = await lines[Symbol.asyncIterator]().next();
  const endpoint = first.value?.match(/ws:\/\/\S+/)?.[0];
  assert(endpoint, 'No browser endpoint from host');
  goose = await chromium.connectOverCDP(endpoint);
  chrome = await chromium.launch({executablePath:process.env.CHROMIUM});
  assert.match(chrome.version(), /^159\.0\.8154\.6$/);
  const rows = [['path','gooseVsRefPx','gooseDiffBounds','chromiumVsRefPx','gooseVsChromiumPx',
    'gooseVsRefBoxes','gooseVsRefTextRanges','gooseVsChromiumBoxes']];
  for (const [test, ref] of pairs) {
    const a = await capture(goose, test), ar = await capture(goose, ref);
    const b = await capture(chrome, test), br = await capture(chrome, ref);
    const diff = pixels(a, ar);
    rows.push([test, diff.count, diff.bounds, pixels(b, br).count, pixels(a,b).count,
      matches(a.boxes,ar.boxes), matches(a.words,ar.words), matches(a.boxes,b.boxes)]);
  }
  console.log(rows.map(r => r.join('\t')).join('\n'));
} finally {
  await Promise.allSettled([chrome?.close(), goose?.close()]);
  host.kill();
  server.close();
}
