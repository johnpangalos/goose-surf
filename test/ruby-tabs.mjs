import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { gitRev, loadManifest } from './manifest.mjs';

// Sweep both sides of the wrap thresholds, including the 140 px case.
// The ordinary check still uses the original 18 live edits.
const spaces = process.argv.includes('--spaces');
const levels = process.argv.includes('--levels');
const following = process.argv.includes('--following');
const widths = following || process.argv.includes('--fragments')
  ? Array.from({length:71}, (_,i) => 50 + 5*i) : null;
assert([levels, spaces, widths].filter(Boolean).length <= 1, 'Run the ruby checks separately');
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
      return await page.evaluate(async ({widths, levels, following, spaces}) => {
        await document.fonts.load('25px Ahem');
        await document.fonts.ready;
        const box = document.querySelector('div');
        const range = document.createRange();
        const results = [];
        if (spaces) {
          // Compare the last character of each base as well as both boxes.
          // A trimmed space still has a caret position at the wrap.
          const rects = el => Array.from(el.getClientRects(), r => [r.x, r.y, r.width, r.height]);
          box.style.cssText = 'font:20px/1 Ahem;white-space:normal';
          for (const [name, html] of [
            ['identical', 'nihongo | <ruby>n <rt>n</ruby><ruby>hon<rt>hon</ruby><ruby>go <rt>go</ruby>|'],
            ['different', 'nihongo | <ruby>n <rt>ab</ruby><ruby>hon<rt>q</ruby><ruby>go <rt>ghi</ruby>|'],
            ['ordinary', '<ruby>hello <rt>a</ruby>there'],
            ['between', '<ruby>hello <rt>a</ruby> there'],
            ['end', '<ruby>hello <rt>a</ruby>'],
          ]) {
            box.innerHTML = html;
            for (const width of [210, 220, 230, 240, 260, 320, 380, 500]) {
              box.style.width = width + 'px';
              const parts = [];
              for (const ruby of box.querySelectorAll('ruby')) {
                const text = ruby.firstChild;
                range.setStart(text, text.length - 1);
                range.setEnd(text, text.length);
                parts.push([rects(ruby), rects(ruby.lastChild), rects(range)]);
              }
              results.push([name, width, box.offsetHeight, parts]);
            }
          }
          return results;
        }
        if (levels) {
          // Keep the same elements while changing line clearance and
          // annotation sides. Compare both levels, even on opposite sides.
          document.body.style.margin = '0';
          box.innerHTML = '<span>A</span><ruby>B<ruby>X<rt>y</rt></ruby>D<rt>z</rt></ruby>';
          const [outer, inner] = box.querySelectorAll('ruby');
          const [near, far] = box.querySelectorAll('rt');
          const before = box.firstChild;
          for (const a of ['over', 'under']) for (const b of ['over', 'under']) {
            outer.style.rubyPosition = a;
            inner.style.rubyPosition = b;
            for (const style of ['', 'margin-top:8px', 'margin-top:30px', 'padding-top:8px',
              'border-top:3px solid', 'margin-top:30px;display:flow-root',
              'margin-top:30px;overflow:hidden;padding-top:8px', 'second line']) {
              box.style.cssText = style === 'second line' ? '' : style;
              before.textContent = style === 'second line' ? 'A\nA' : 'A';
              const line = box.getBoundingClientRect();
              const row = [a + '/' + b, style || 'initial', line.y, line.height];
              for (const el of [outer, inner, near, far]) {
                const r = el.getBoundingClientRect();
                row.push(r.y - line.y, r.height);
              }
              results.push(row);
            }
          }
          return results;
        }
        for (const nested of (following ? [true] : [false, true])) {
          const base = '<ruby>\tX<rt>y</rt></ruby>';
          box.innerHTML = '<span></span>' + (nested ? '<ruby>B' + base + '\tD<rt>z</rt></ruby>' : base);
          // With no break between D and F, an edit can move both to
          // a continuation even when the annotated base alone fits.
          if (following) box.insertAdjacentHTML('beforeend', '<i>F</i>');
          const prefix = box.querySelector('span');
          const ruby = box.querySelector('ruby');
          const text = (nested ? ruby.querySelector('ruby') : ruby).firstChild;
          const last = document.createRange();
          if (following) {
            last.setStart(ruby.lastChild.previousSibling, 1);
            last.setEnd(ruby.lastChild.previousSibling, 2);
          }
          range.setStart(text, 1);
          range.setEnd(text, 2);
          const cases = widths ? widths.map(w =>
            ['wrap ' + w, 'AAAA ', 'width:' + w + 'px;white-space:pre-wrap']) : [
            ['single letter', 'A', ''],
            ['indent', 'A', 'text-indent:20px'],
            ['two letters', 'AB', ''],
            ['hard break', 'A\nB', ''],
            ['wrap 140', 'AAAA ', 'width:140px;white-space:pre-wrap'],
            ['wrap 230', 'AAAA ', 'width:230px;white-space:pre-wrap'],
            ['earlier tab', 'A\tB', ''],
            ['three letters', 'AAA', ''],
            ['line start', 'AAA\n', '']
          ];
          for (const [label, before, style] of cases) {
            prefix.textContent = before;
            box.style.cssText = style;
            const line = box.getBoundingClientRect();
            const r = ruby.getBoundingClientRect();
            const x = range.getBoundingClientRect();
            const row = [nested ? 'nested' : 'single', label, line.width, r.x - line.x, r.width, x.x - line.x, x.width];
            if (widths) {
              if (following) {
                row.push(line.height);
                for (const el of [last, box.lastChild]) {
                  const part = el.getBoundingClientRect();
                  row.push(part.x - line.x, part.y - line.y, part.width, part.height);
                }
              }
              const rects = Array.from(ruby.getClientRects(), part =>
                [part.x - line.x, part.y - line.y, part.width, part.height]);
              row.push(r.y - line.y, r.height, x.y - line.y, x.height, rects);
            }
            results.push(row);
          }
        }
        return results;
      }, {widths, levels, following, spaces});
    } finally { await page.close(); }
  }
  const gooseRows = await measure(goose);
  const chromeRows = await measure(chrome);
  assert.equal(gooseRows.length, spaces ? 40 : levels ? 32 : following ? widths.length : widths ? widths.length * 2 : 18);
  assert.equal(chromeRows.length, gooseRows.length);
  const columns = spaces ? ['blockHeight', 'rubyAnnotationRangeXYWH'] : levels
    ? ['blockY', 'blockHeight', 'outerY', 'outerHeight', 'innerY', 'innerHeight', 'innerTextY', 'innerTextHeight', 'outerTextY', 'outerTextHeight']
    : ['containerWidth', 'rubyX', 'rubyWidth', 'letterX', 'letterWidth'];
  if (following) columns.push('blockHeight', 'dX', 'dY', 'dWidth', 'dHeight', 'fX', 'fY', 'fWidth', 'fHeight');
  if (widths) columns.push('rubyY','rubyHeight','letterY','letterHeight','fragmentsXYWH');
  const header = ['base', 'case', ...['goose', 'chromium'].flatMap(name => columns.map(c => name + '.' + c))];
  console.log(header.join('\t'));
  let matched = 0;
  for (const [i, row] of gooseRows.entries()) {
    const ref = chromeRows[i];
    assert.deepEqual(row.slice(0,2), ref.slice(0,2));
    for (const result of [row, ref]) {
      if (spaces) {
        const parts = result.at(-1);
        assert.equal(parts.length, ['identical', 'different'].includes(result[0]) ? 3 : 1);
        assert(result.slice(2).flat(Infinity).every(Number.isFinite));
        result[result.length - 1] = JSON.stringify(parts);
      } else assert(result.slice(2).flat(2).every(Number.isFinite));
      if (widths) {
        const rects = result.at(-1);
        assert(rects.length && rects.every(r => r.length === 4));
        result[result.length - 1] = JSON.stringify(rects);
      }
    }
    if (row.every((value, j) => value === ref[j])) matched++;
    console.log([...row, ...ref.slice(2)].join('\t'));
  }
  console.error(`${matched}/${gooseRows.length} ${spaces ? "space" : levels ? "level" : widths ? "fragment" : "inline"} measurements matched Chromium`);
  if (matched !== gooseRows.length) process.exitCode = 1;
} finally {
  await Promise.allSettled([chrome?.close(), goose?.close()]);
  host.kill();
}
