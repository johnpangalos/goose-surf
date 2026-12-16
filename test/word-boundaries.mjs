import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { gitRev, loadManifest } from './manifest.mjs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';

const deps = resolve(process.env.KITESURF_TEST_DEPS ?? join(homedir(), '.cache/kitesurf-goose-deps'));
const { chromium } = createRequire(deps + '/')('playwright-core');
assert(process.env.CHROMIUM, 'Set CHROMIUM to the pinned headless shell');
async function measure(browser) {
  const page = await browser.newPage();
  try {
    await page.setContent('<!doctype html><style>body{margin:0}div{font:24px/40px sans-serif}</style><div lang="de"></div>');
    return await page.evaluate(() => {
      const box = document.querySelector('div'), range = document.createRange();
      const lines = () => {
        const node = box.firstChild, result = [];
        for (let i = 0; i < node.length; i++) {
          range.setStart(node, i);
          range.setEnd(node, i + 1);
          const line = Math.round(range.getBoundingClientRect().top / 40);
          result[line] = (result[line] || '') + node.data[i];
        }
        return result;
      };
      const samples = {};
      // Reuse a single box and deliberately leave the language mismatched.
      // Neither a resize nor a same-length edit can reuse stale line ends.
      for (const text of ['ภาษาไทยภาษาไทย', 'ไทยภาษาไทยภาษา', 'ភាសាខ្មែរភាសាខ្មែរ',
                          'ພາສາລາວພາສາລາວ', 'မြန်မာစာမြန်မာစာ']) {
        box.textContent = text;
        box.style.width = 'min-content';
        const intrinsic = box.offsetWidth;
        box.style.width = '0px';
        const narrow = lines();
        box.style.width = '2000px';
        const wide = lines();
        box.style.width = '0px';
        const again = lines();
        box.style.whiteSpace = 'nowrap';
        const nowrap = lines();
        box.style.whiteSpace = 'normal';
        box.style.width = 'max-content';
        const words = narrow.map(word => {
          box.textContent = word;
          return box.offsetWidth;
        });
        samples[text] = {narrow, wide, again, nowrap, intrinsic, words};
      }
      box.style.width = '0px';
      box.style.wordBreak = 'break-all';
      const clusters = {};
      for (const text of ['हिन्दी', '애기판다', 'a\u0301b']) {
        box.textContent = text;
        clusters[text] = lines();
      }
      return {samples, clusters};
    });
  } finally { await page.close(); }
}

// Look at the actual line boundaries on pages with a WPT pixel mismatch.
// The selected fixtures are self-contained and use local reference pages.
async function compareFixtures(goose, chrome) {
  const root = process.env.WPT_SRC ?? join(homedir(), '.cache/kitesurf-wpt/src');
  assert.equal(gitRev(root), loadManifest().revisions.wpt, 'Use the pinned WPT checkout');
  const pages = await Promise.all([goose, chrome].map(b => b.newPage({viewport:{width:800, height:600}})));
  const fixtures = [
    ['overflow-wrap/overflow-wrap-normal-keep-all-001.html', 'div', 'div'],
    ['word-break/word-break-break-all-inline-007.tentative.html', '.testdiv', '.testdiv'],
    ...['001', '002'].map(id => [`word-break/word-break-keep-all-${id}.html`, '.test div', '.ref div']),
    ...['km', 'lo', 'tdd'].map(lang => [`word-break/word-break-normal-${lang}-000.html`, '.test span', '.ref span']),
  ];
  try {
    console.log(['path', 'Goose', 'Chromium 159', 'Goose reference', 'Chromium 159 reference'].join('\t'));
    for (const [file, selector, refSelector] of fixtures) {
      const path = '/css/css-text/' + file;
      const filename = join(root, path);
      const html = await readFile(filename, 'utf8');
      const href = html.match(/<link rel=['"]match['"] href=['"]([^'"]+)/i)?.[1];
      assert(href?.startsWith('reference/'), file);
      const reference = await readFile(resolve(dirname(filename), href), 'utf8');
      const row = [path];
      for (const [source, target] of [[html, selector], [reference, refSelector]]) {
        for (const page of pages) {
          await page.setContent(source);
          row.push(await page.evaluate(async sel => {
            await document.fonts.ready;
            const walker = document.createTreeWalker(document.querySelector(sel), NodeFilter.SHOW_TEXT);
            const range = new Range(), lines = new Map();
            for (let node = walker.nextNode(); node; node = walker.nextNode()) {
              for (let i = 0; i < node.length; i++) {
                range.setStart(node, i);
                range.setEnd(node, i + 1);
                const y = Math.round(range.getBoundingClientRect().top);
                lines.set(y, (lines.get(y) || '') + node.data[i]);
              }
            }
            return Array.from(lines.values(), line => line.trim()).filter(Boolean).join('|');
          }, target));
        }
      }
      assert(row.slice(1).every(Boolean), file);
      console.log(row.join('\t'));
    }
  } finally { await Promise.all(pages.map(page => page.close())); }
}

async function checkBoundaries(goose, chrome) {
  const expected = await measure(chrome), actual = await measure(goose);
  assert.equal(Object.keys(expected.samples).length, 5);
  for (const [text, ref] of Object.entries(expected.samples)) {
    const row = actual.samples[text];
    assert(ref.narrow.length > 1, 'Expected multiple words in ' + text);
    assert.deepEqual(row.narrow, ref.narrow, 'Dictionary breaks for ' + text);
    assert.deepEqual(row.again, ref.narrow, 'Breaks after resizing ' + text);
    assert.deepEqual(row.wide, [text]);
    assert.deepEqual(row.nowrap, [text]);
    // The width can differ between shapers. Check sizing against the
    // widest independently laid out word and report the two measurements.
    assert.equal(row.intrinsic, Math.max(...row.words), 'Min-content width for ' + text);
    console.log(text, 'min-content px, Goose', row.intrinsic, 'Chromium', ref.intrinsic);
  }
  const segmenter = new Intl.Segmenter('und');
  for (const [text, lines] of Object.entries(actual.clusters)) {
    const units = Array.from(segmenter.segment(text), item => item.segment);
    assert.deepEqual(lines, units, 'Grapheme clusters for ' + text);
    // Chromium 159 separates the Hindi conjunct here. Check that
    // disagreement explicitly alongside the two matching cases.
    const reference = text === 'हिन्दी' ? ['हि', 'न्', 'दी'] : units;
    assert.deepEqual(expected.clusters[text], reference, 'Chromium clusters for ' + text);
    console.log(text, 'Goose', lines.join('|'), 'Chromium', expected.clusters[text].join('|'));
  }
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
  if (process.argv.includes('--fixtures')) await compareFixtures(goose, chrome);
  else await checkBoundaries(goose, chrome);
} finally {
  await Promise.allSettled([chrome?.close(), goose?.close()]);
  host.kill();
}
