// Diagnostic only. Apply each declared class query to the fixture and
// its reference. Keep the unparameterized WPT score separate.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { gitRev, loadManifest } from '../test/manifest.mjs';
import { colors } from './reference-png.mjs';
import { pixelDiff } from './compare-layout.mjs';

const root = resolve(process.env.WPT_SRC ?? join(homedir(), '.cache/kitesurf-wpt/src'));
assert.equal(gitRev(root), loadManifest().revisions.wpt);
const deps = resolve(process.env.KITESURF_TEST_DEPS ?? join(homedir(), '.cache/kitesurf-goose-deps'));
const { chromium } = createRequire(join(deps, 'package.json'))('playwright-core');
assert(process.env.CHROMIUM, 'Set CHROMIUM to the pinned headless shell');
const dir = '/css/css-inline/text-box-trim/';
const fonts = '/fonts/baseline-diagnostic/';
const files = new Map();
const add = async path => {
  const data = await readFile(join(root, path));
  files.set(path, data);
  return data.toString('utf8');
};
await add(dir + 'support/variant-class.js');
await add(fonts + 'baseline-diagnostic-font.css');
for (const name of ['BaselineDiagnostic', 'BaselineDiagnosticAlphabeticZero']) {
  await add(fonts + name + '.ttf');
}
// Include bare paths on request so the unparameterized harness result
// can be traced to the missing class on each side of the comparison.
const includeBase = process.argv.includes('--include-base');
assert.equal(process.argv.length, includeBase ? 3 : 2, 'Expected [--include-base]');
const cases = [];
for (const side of ['start', 'end']) {
  const base = dir + 'text-box-trim-' + side + '-001';
  const source = await add(base + '.html');
  assert(source.includes('rel="match" href="text-box-trim-' + side + '-001-ref.html"'));
  await add(base + '-ref.html');
  const variants = [...source.matchAll(/<meta name="variant" content="(\?class=[a-z,-]+)">/g)];
  assert(variants.length);
  if (includeBase) cases.push({side, base, query: ''});
  for (const [, query] of variants) cases.push({side, base, query});
}

const types = {js:'application/javascript', css:'text/css', ttf:'font/ttf', html:'text/html;charset=utf-8'};
const server = createServer((req, res) => {
  const path = req.url.split('?')[0];
  if (!files.has(path)) return res.writeHead(404).end();
  res.writeHead(200, {'Content-Type':types[path.split('.').pop()]}).end(files.get(path));
});
const viewport = {width:800, height:600};
async function capture(page, path, query) {
  await page.goto('http://127.0.0.1:' + server.address().port + path + query);
  const [classes, width, height, failed] = await page.evaluate(async () => {
    await document.fonts.ready;
    const rect = document.querySelector('.target').getBoundingClientRect();
    return [document.documentElement.className, rect.width, rect.height,
      Array.from(document.fonts).some(face => face.status === 'error')];
  });
  assert.equal(classes, query.slice('?class='.length).replaceAll(',', ' '));
  assert.equal(failed, false, 'Font load failed on ' + path + query);
  return {size:width + 'x' + height, rgb:colors(await page.screenshot(), viewport.width, viewport.height)};
}

const host = spawn(process.env.KS_HOST || 'out/ks-serve', ['--port','0'], {stdio:['ignore','pipe','inherit']});
let goose, chrome;
try {
  const lines = createInterface({input:host.stdout});
  const first = await lines[Symbol.asyncIterator]().next();
  const endpoint = first.value?.match(/ws:\/\/\S+/)?.[0];
  assert(endpoint, 'No Goose browser endpoint');
  await new Promise((ok, fail) => server.once('error', fail).listen(0, '127.0.0.1', ok));
  goose = await chromium.connectOverCDP(endpoint);
  chrome = await chromium.launch({executablePath:process.env.CHROMIUM, chromiumSandbox:true});
  assert.match(chrome.version(), /^159\.0\.8154\.6$/);
  const pages = await Promise.all([goose,chrome].map(browser => browser.newPage({viewport})));
  console.log(['side','query','Goose size','Goose ref','Goose diff px','Chromium size','Chromium ref','Chromium diff px'].join('\t'));
  for (const {side, base, query} of cases) {
    const metrics = await Promise.all(pages.map(async page => {
      const test = await capture(page, base + '.html', query);
      const ref = await capture(page, base + '-ref.html', query);
      return [test.size, ref.size, pixelDiff(test.rgb, ref.rgb, viewport.width).differentPixels];
    }));
    console.log([side, query, ...metrics.flat()].join('\t'));
  }
} finally {
  await Promise.allSettled([chrome?.close(), goose?.close()]);
  host.kill();
  server.close();
}
