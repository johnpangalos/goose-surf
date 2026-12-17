import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { gitRev, loadManifest } from './manifest.mjs';

const root = process.env.WPT_SRC ?? join(homedir(), '.cache/kitesurf-wpt/src');
assert.equal(gitRev(root), loadManifest().revisions.wpt);
const font = (await readFile(join(root, 'fonts/Ahem.ttf'))).toString('base64');
const deps = resolve(process.env.KITESURF_TEST_DEPS ?? join(homedir(), '.cache/kitesurf-goose-deps'));
const { chromium } = createRequire(deps + '/package.json')('playwright-core');
assert(process.env.CHROMIUM, 'Set CHROMIUM to the pinned headless shell');
const host = spawn(process.env.KS_HOST || 'out/ks-serve', ['--port','0'], {stdio:['ignore','pipe','inherit']});
let goose, chrome;
try {
  const lines = createInterface({input:host.stdout});
  const first = await lines[Symbol.asyncIterator]().next();
  const endpoint = first.value?.match(/ws:\/\/\S+/)?.[0];
  assert(endpoint, 'No browser endpoint from host');
  goose = await chromium.connectOverCDP(endpoint);
  chrome = await chromium.launch({
    executablePath: process.env.CHROMIUM,
  });
  assert.match(chrome.version(), /^159\.0\.8154\.6$/);

  // Keep the text node and the ruby elements alive across edits. Varying
  // the available width can move the same tab onto a different line.
  async function measure(browser) {
    const page = await browser.newPage({viewport:{width:800, height:600}});
    try {
      await page.setContent(`<!doctype html><style>
        @font-face { font-family:Ahem; src:url(data:font/ttf;base64,${font}) }
        div { font:25px/1 Ahem; width:max-content; white-space:pre; tab-size:100px }
      </style><div></div>`);
      return await page.evaluate(async () => {
        await document.fonts.load('25px Ahem');
        await document.fonts.ready;
        const box = document.querySelector('div');
        const range = document.createRange();
        const results = [];
        for (const nested of [false, true]) {
          const base = '<ruby>\tX<rt>y</rt></ruby>';
          box.innerHTML = '<span></span>' + (nested ? '<ruby>B' + base + '\tD<rt>z</rt></ruby>' : base);
          const prefix = box.querySelector('span');
          const ruby = box.querySelector('ruby');
          const text = (nested ? ruby.querySelector('ruby') : ruby).firstChild;
          range.setStart(text, 1);
          range.setEnd(text, 2);
          for (const [label, before, style] of [
            ['single letter', 'A', ''],
            ['indent', 'A', 'text-indent:20px'],
            ['two letters', 'AB', ''],
            ['hard break', 'A\nB', ''],
            ['wrap 140', 'AAAA ', 'width:140px;white-space:pre-wrap'],
            ['wrap 230', 'AAAA ', 'width:230px;white-space:pre-wrap'],
            ['earlier tab', 'A\tB', ''],
            ['three letters', 'AAA', ''],
            ['line start', 'AAA\n', '']
          ]) {
            prefix.textContent = before;
            box.style.cssText = style;
            const line = box.getBoundingClientRect();
            const r = ruby.getBoundingClientRect();
            const x = range.getBoundingClientRect();
            results.push([nested ? 'nested' : 'single', label, line.width, r.x - line.x, r.width, x.x - line.x, x.width]);
          }
        }
        return results;
      });
    } finally { await page.close(); }
  }
  const gooseRows = await measure(goose);
  const chromeRows = await measure(chrome);
  assert.equal(gooseRows.length, 18);
  assert.equal(chromeRows.length, 18);
  const columns = ['containerWidth', 'rubyX', 'rubyWidth', 'letterX', 'letterWidth'];
  const header = ['base', 'case', ...['goose', 'chromium'].flatMap(name => columns.map(c => name + '.' + c))];
  console.log(header.join('\t'));
  let matched = 0;
  for (const [i, row] of gooseRows.entries()) {
    const ref = chromeRows[i];
    assert.deepEqual(row.slice(0,2), ref.slice(0,2));
    assert([...row.slice(2), ...ref.slice(2)].every(Number.isFinite));
    if (row.every((value, j) => value === ref[j])) matched++;
    console.log([...row, ...ref.slice(2)].join('\t'));
  }
  console.error(`${matched}/${gooseRows.length} inline measurements matched Chromium`);
  if (matched !== gooseRows.length) process.exitCode = 1;
} finally {
  await Promise.allSettled([chrome?.close(), goose?.close()]);
  host.kill();
}
