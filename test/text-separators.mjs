// A reference image can match even when both pages use the wrong font
// metrics. Compare line assignments and advances directly with Chromium.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { gitRev, loadManifest } from './manifest.mjs';

const deps = resolve(process.env.KITESURF_TEST_DEPS ?? join(homedir(), '.cache/kitesurf-goose-deps'));
const { chromium } = createRequire(deps + '/')('playwright-core');
const root = process.env.WPT_SRC ?? join(homedir(), '.cache/kitesurf-wpt/src');
assert.equal(gitRev(root), loadManifest().revisions.wpt, 'Use the pinned WPT checkout');
assert(process.env.CHROMIUM, 'Set CHROMIUM to the pinned headless shell');
const font = await readFile(join(root, 'fonts/Ahem.ttf'), 'base64');

async function measure(browser) {
  const page = await browser.newPage({viewport:{width:800, height:600}});
  try {
    await page.setContent(`<!doctype html><style>
      @font-face { font-family:Ahem; src:url(data:font/ttf;base64,${font}) }
      div { font:10px/1 Ahem; width:2em; white-space:break-spaces }
    </style><div>xx</div>`);
    return await page.evaluate(async () => {
      const box = document.querySelector('div');
      await document.fonts.load('10px Ahem');
      await document.fonts.ready;
      const results = {};
      for (const cp of [0x20, 0xa0, 0x1680, ...Array.from({length:11}, (_, i) => 0x2000 + i), 0x202f, 0x205f, 0x3000]) {
        const space = String.fromCharCode(cp);
        for (const nested of [false, true]) {
          const text = ['xx', 'ああ', 'ああ', 'xx'];
          if (nested) box.innerHTML = text.join('<span>' + space + '</span>');
          else box.textContent = text.join(space);
          const range = document.createRange(), lines = [], widths = [];
          for (const child of box.childNodes) {
            const node = child.nodeType === 3 ? child : child.firstChild;
            for (let j = 0; j < node.length; j++) {
              range.setStart(node, j);
              range.setEnd(node, j + 1);
              const rect = range.getBoundingClientRect();
              lines.push(Math.round((rect.top - box.offsetTop) / 10));
              widths.push(rect.width);
            }
          }
          box.style.width = 'min-content';
          const min = box.offsetWidth;
          box.style.width = '';
          results[cp.toString(16) + (nested ? ' nested' : ' text')] = {lines, widths, min};
        }
      }
      // WPT permits relaxing keep-all if a word would overflow. Check
      // what the comparison browser actually does, including at zero.
      box.lang = 'ja';
      box.style.cssText = 'font:16px/20px serif;white-space:normal;word-break:keep-all';
      const keep = {};
      for (const text of ['文文文文文文文文', '文文 文文', '文文　文文', '字字、字字', '字字abc字字']) {
        box.textContent = text;
        keep[text] = [0, 4, 10, 16, 24, 32, 48, 60, 64, 80].map(width => {
          box.style.width = width + 'px';
          return box.offsetHeight / 20;
        });
      }
      return {results, keep};
    });
  } finally { await page.close(); }
}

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
  const expected = await measure(chrome), actual = await measure(goose);
  assert.equal(Object.keys(expected.results).length, 34);
  assert.equal(Object.values(expected.keep).flat().length, 50);
  for (const [cp, metrics] of Object.entries(expected.results)) {
    assert.deepEqual(actual.results[cp], metrics, 'Space U+' + cp);
  }
  for (const [text, counts] of Object.entries(expected.keep)) {
    assert.deepEqual(actual.keep[text], counts, 'keep-all ' + text);
  }
  console.log('34 space layout cases and 50 keep-all line counts match Chromium');
} finally {
  await Promise.allSettled([chrome?.close(), goose?.close()]);
  host.kill();
}
