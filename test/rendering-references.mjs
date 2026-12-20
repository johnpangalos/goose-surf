// Direct measurements for the Grid, Lists, ruby and line-break reftests. Keep the WPT
// results separate. Every test and reference loads unchanged over HTTP.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { basename, extname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { colors } from '../tools/reference-png.mjs';
import { gitRev, loadManifest } from './manifest.mjs';

const deps = resolve(process.env.KITESURF_TEST_DEPS ?? join(homedir(), '.cache/kitesurf-goose-deps'));
const { chromium } = createRequire(deps + '/')('playwright-core');
const root = process.env.WPT_SRC ?? join(homedir(), '.cache/kitesurf-wpt/src');
assert.equal(gitRev(root), loadManifest().revisions.wpt, 'Use the pinned WPT checkout');
assert(process.env.CHROMIUM, 'Set CHROMIUM to the pinned headless shell');
const lists = process.argv.includes('--lists');
const lineBreak = process.argv.includes('--line-break');
const allRuby = process.argv.includes('--ruby-all');
const ruby = allRuby || process.argv.includes('--ruby');
const gridCheck = process.argv.includes('--check-grid');
assert([lists, lineBreak, ruby, gridCheck].filter(Boolean).length <= 1, 'Choose one test group');
const dir = '/css/css-text/line-break/';
const cases = ruby
  ? (await readFile(new URL('../docs/ruby-comparison.tsv', import.meta.url), 'utf8'))
    .split('\n').map(line => line.split('\t'))
    .filter(([path]) => path.startsWith(allRuby ? '/css/css-ruby/' : '/css/css-ruby/ruby-overhang-spaces-'))
  : lineBreak
  ? (await readdir(join(root, dir))).filter(n => /^line-break-anywhere.*\.html$/.test(n)).sort().map(n => [dir + n])
  : (await readFile(new URL('../docs/rendering-comparison.tsv', import.meta.url), 'utf8'))
  .split('\n').map(line => line.split('\t'))
  .filter(([path, result]) => lists ? path.startsWith('/css/css-lists/') :
    path.startsWith('/css/css-grid/') && result === 'FAIL (reference)');
assert.equal(cases.length, allRuby ? 164 : ruby ? 38 : lineBreak ? 42 : lists ? 184 : 8, 'Check the pinned selection');
const gridBaseline = '/css/css-grid/alignment/grid-baseline-001.html';
if (gridCheck) cases.unshift([gridBaseline]);

const files = new Map();
async function include(path) {
  const data = await readFile(join(root, path));
  files.set(path, data);
  return data;
}
await include('/fonts/ahem.css');
await include('/fonts/Ahem.ttf');
if (lists) {
  await include('/css/css-lists/resources/white.gif');
  await include('/images/green-16x16.png');
}
if (ruby) {
  await include('/fonts/mplus-1p-regular.woff');
  await include('/fonts/noto/cjk/NotoSansCJKjp-Regular-subset-halt.otf');
}
if (allRuby) {
  await include('/common/reftest-wait.js');
  for (const file of ['ruby-common.css', 'ruby-dynamic-insertion.js', 'ruby-dynamic-removal.js']) {
    await include('/css/css-ruby/support/' + file);
  }
}
const pairs = [];
for (const [path] of cases) {
  const html = await include(path);
  // The earlier reports measure positive references only. One Lists
  // fixture has both a positive and a negative reference.
  const links = [...html.toString().matchAll(/<link rel=("match"|match|"mismatch") href="([^"]+)"/g)]
    .filter(([, rel]) => allRuby || rel !== '"mismatch"');
  if ((lists || ruby) && !links.length) continue; // Assertion tests have no reference image.
  assert.equal(links.length, 1, path);
  const [, relation, href] = links[0];
  const mismatch = relation === '"mismatch"';
  assert(!mismatch || allRuby, path);
  const ref = new URL(href, 'http://localhost' + path).pathname;
  await include(ref);
  pairs.push([path, ref, mismatch ? 'mismatch' : 'match']);
}
assert.equal(pairs.length, allRuby ? 141 : ruby ? 37 : lineBreak ? 42 : lists ? 158 : gridCheck ? 9 : 8, 'Check reference selection');
// Save the four original screenshots of one pair without filtering the
// run or taking another frame. Keep the report on stdout reproducible.
const save = process.argv.find(arg => arg.startsWith('--save='))?.slice(7);
if (save !== undefined) {
  assert.equal(pairs.filter(([test]) => basename(test) === save).length, 1, 'Expected one test filename in this selection');
}
const types = {
  '.js':'text/javascript', '.woff':'font/woff', '.otf':'font/otf', '.png':'image/png', '.gif':'image/gif',
  '.html':'text/html', '.xht':'application/xhtml+xml', '.css':'text/css', '.ttf':'font/ttf'
};
const missing = new Set();
const server = createServer((req, res) => {
  if (!files.has(req.url)) {
    if (req.url !== '/favicon.ico') missing.add(req.url);
    return res.writeHead(404).end();
  }
  res.setHeader('content-type', types[extname(req.url)]);
  res.end(files.get(req.url));
});
const viewport = {width:800, height:600};
async function capture(browser, path) {
  const page = await browser.newPage({viewport});
  try {
    const response = await page.goto('http://127.0.0.1:' + server.address().port + path);
    assert.equal(response.status(), 200, path);
    if (allRuby) await page.waitForFunction(() => !document.documentElement.classList.contains('reftest-wait'));
    const geometry = await page.evaluate(async ({lists, lineBreak, ruby, allRuby}) => {
      await document.fonts.ready;
      const rect = r => [r.x, r.y, r.width, r.height];
      if (allRuby) {
        const boxes = Array.from(document.querySelectorAll('body, body *'), el =>
          [el.localName, ...rect(el.getBoundingClientRect())]);
        return {boxes};
      }
      if (ruby) {
        const boxes = [], inline = [];
        for (const el of document.querySelectorAll('.test')) {
          const vertical = getComputedStyle(el).writingMode !== 'horizontal-tb';
          const pos = vertical ? 'top' : 'left', size = vertical ? 'height' : 'width';
          const root = el.getBoundingClientRect();
          for (const node of [el, ...el.querySelectorAll('ruby, rt')]) {
            const box = node.getBoundingClientRect();
            boxes.push([node.localName, ...rect(box)]);
            inline.push([node.localName, box[pos] - root[pos], box[size]]);
          }
        }
        return {boxes, inline};
      }
      if (lineBreak) {
        // Each test labels the wrapping sample. Compare its text across
        // browsers even when the reference is just a solid rectangle.
        const boxes = [], chars = [];
        for (const el of document.querySelectorAll('#test, .test')) {
          boxes.push(rect(el.getBoundingClientRect()));
          const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
          const range = document.createRange();
          for (let n = walker.nextNode(); n; n = walker.nextNode()) {
            let at = 0;
            for (const c of n.data) {
              range.setStart(n, at);
              at += c.length;
              range.setEnd(n, at);
              chars.push([c, ...rect(range.getBoundingClientRect())]);
            }
          }
        }
        return {boxes, chars};
      }
      if (lists) {
        // Compare the same DOM across engines. Reference pages can use a
        // different tree, and list markers have no element of their own.
        const boxes = Array.from(document.querySelectorAll('body, body *'), e =>
          [e.localName, ...rect(e.getBoundingClientRect())]);
        return {boxes};
      }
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
    }, {lists, lineBreak, ruby, allRuby});
    const png = await page.screenshot();
    return {...geometry, png, rgb: colors(png, viewport.width, viewport.height)};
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
const node = process.argv.includes('--node');
const host = spawn(node ? process.execPath : process.env.KS_HOST || 'out/ks-serve',
  [...(node ? ['host/ks-serve.mjs'] : []), '--port','0'], {stdio:['ignore','pipe','inherit']});
let goose, chrome;
try {
  const lines = createInterface({input:host.stdout});
  const first = await lines[Symbol.asyncIterator]().next();
  const endpoint = first.value?.match(/ws:\/\/\S+/)?.[0];
  assert(endpoint, 'No browser endpoint from host');
  goose = await chromium.connectOverCDP(endpoint);
  chrome = await chromium.launch({executablePath:process.env.CHROMIUM});
  assert.match(chrome.version(), /^159\.0\.8154\.6$/);
  const rows = [allRuby
    ? ['path','relation','gooseVsRefPx','chromiumVsRefPx','gooseVsChromiumPx',
      'gooseRefVsChromiumRefPx','gooseVsChromiumBoxes',
      'exactGooseVsRef','exactChromiumVsRef','exactGooseVsChromium','exactGooseRefVsChromiumRef']
    : ruby
    ? ['path','gooseVsRefPx','chromiumVsRefPx','gooseVsChromiumPx',
      'gooseVsChromiumRects','gooseVsChromiumInlinePositionsAndSizes']
    : lineBreak
    ? ['path','gooseVsRefPx','chromiumVsRefPx','gooseVsChromiumPx',
      'gooseVsChromiumTestBoxes','gooseVsChromiumCharacterRects']
    : lists
    ? ['path', 'gooseVsRefPx', 'chromiumVsRefPx', 'gooseVsChromiumPx', 'gooseRefVsChromiumRefPx',
      'gooseVsChromiumBoxes', 'gooseRefVsChromiumRefBoxes']
    : ['path','gooseVsRefPx','gooseDiffBounds','chromiumVsRefPx','gooseVsChromiumPx',
      'gooseVsRefBoxes','gooseVsRefTextRanges','gooseVsChromiumBoxes']];
  for (const [test, ref, relation] of pairs) {
    const a = await capture(goose, test), ar = await capture(goose, ref);
    const b = await capture(chrome, test), br = await capture(chrome, ref);
    const diff = pixels(a, ar);
    const chromeDiff = pixels(b, br).count;
    const comparison = pixels(a, b);
    const direct = comparison.count;
    if (gridCheck && test === gridBaseline) {
      assert.ok(a.rgb.equals(ar.rgb) && b.rgb.equals(br.rgb), test);
    }
    if (gridCheck && test.endsWith('/grid-abspos-staticpos-align-self-safe-001.html')) {
      assert.equal(matches(a.boxes,b.boxes), '8/8', test);
      assert.ok(a.rgb.equals(b.rgb), test);
    }
    if (save === basename(test)) {
      const output = join('out', 'rendering-examples', basename(test, extname(test)));
      await mkdir(output, {recursive:true});
      for (const [file, image] of [['goose', a], ['goose-ref', ar], ['chromium', b], ['chromium-ref', br]]) {
        await writeFile(join(output, file + '.png'), image.png);
      }
      console.error(output, 'cross-browser difference bounds (left, top, right, bottom)', comparison.bounds);
    }
    if (allRuby) {
      // Keep the WPT tolerance counts above separate from byte equality
      // of the decoded RGB data. A one-level change matters for the latter.
      rows.push([test, relation, diff.count, chromeDiff, direct, pixels(ar, br).count, matches(a.boxes, b.boxes),
        a.rgb.equals(ar.rgb), b.rgb.equals(br.rgb), a.rgb.equals(b.rgb), ar.rgb.equals(br.rgb)]);
      continue;
    }
    if (ruby) {
      assert(a.boxes.length && b.boxes.length, test);
      rows.push([test, diff.count, chromeDiff, direct, matches(a.boxes, b.boxes), matches(a.inline, b.inline)]);
      continue;
    }
    if (lineBreak) {
      assert(a.chars.length && b.chars.length, test);
      rows.push([test, diff.count, chromeDiff, direct, matches(a.boxes, b.boxes), matches(a.chars, b.chars)]);
      continue;
    }
    if (lists) {
      rows.push([test, diff.count, chromeDiff, direct, pixels(ar, br).count,
        matches(a.boxes, b.boxes), matches(ar.boxes, br.boxes)]);
      continue;
    }
    rows.push([test, diff.count, diff.bounds, chromeDiff, direct,
      matches(a.boxes,ar.boxes), matches(a.words,ar.words), matches(a.boxes,b.boxes)]);
  }
  // Two pinned ruby tests request a helper absent from this WPT revision.
  // Serve the same 404 in both browsers and report it apart from scores.
  if (ruby && missing.size) console.error('Missing fixture resources', [...missing]);
  assert.deepEqual([...missing], ruby ? ['/css/css-ruby/support/variant-class.js'] : [], 'Unexpected fixture resources');
  console.log(rows.map(r => r.join('\t')).join('\n'));
} finally {
  await Promise.allSettled([chrome?.close(), goose?.close()]);
  host.kill();
  server.close();
}
