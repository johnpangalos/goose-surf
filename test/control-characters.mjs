// The WPT mismatch tests use generated content. Check actual text nodes
// independently, including source offsets, whitespace and printed output.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { colors } from '../tools/reference-png.mjs';

const deps = resolve(process.env.KITESURF_TEST_DEPS ?? join(homedir(), '.cache/kitesurf-goose-deps'));
const { chromium } = createRequire(deps + '/')('playwright-core');
const codes = Array.from({length:65}, (_, i) => i < 32 ? i : i + 95);
const space = c => c === 9 || c === 10 || c === 13;
const width = 512, height = 576;

function ink(pixels, i) {
  const x = i % 8 * 64, y = Math.floor(i / 8) * 64;
  let count = 0;
  for (let row = y; row < y + 64; ++row) {
    for (let col = x; col < x + 64; ++col) {
      if (pixels[3 * (row * width + col)] < 240) count++;
    }
  }
  return count;
}

async function check(browser, engine) {
  const page = await browser.newPage({viewport:{width, height}});
  try {
    await page.setContent(`<!doctype html><style>
      @page {size:512px 576px; margin:0}
      body {margin:0; font:32px/64px serif}
      div {position:absolute; width:64px; height:64px; text-align:center}
      #words {position:absolute; top:512px; left:128px}
    </style><span id="words"></span>`);
    const widths = await page.evaluate(async codes => {
      const words = document.querySelector('#words');
      words.textContent = 'Left\u0001Right';
      const cells = codes.map((c, i) => {
        const d = document.createElement('div');
        d.style.left = (i % 8 * 64) + 'px';
        d.style.top = (Math.floor(i / 8) * 64) + 'px';
        d.textContent = String.fromCharCode(c);
        document.body.appendChild(d);
        return d;
      });
      await document.fonts.ready;
      return cells.map((d,i) => {
        const r = document.createRange();
        r.setStart(d.firstChild, 0);
        r.setEnd(d.firstChild, 1);
        if (r.toString() !== String.fromCharCode(codes[i])) throw Error('Changed source text at ' + i);
        return r.getBoundingClientRect().width;
      });
    }, codes);
    const screen = colors(await page.screenshot(),width,height);
    const input = await page.pdf({preferCSSPageSize:true, printBackground:true});
    const ppm = execFileSync('pdftoppm',['-singlefile','-r','96','-'],{input});
    const header = Buffer.from(`P6\n${width} ${height}\n255\n`);
    assert(ppm.subarray(0, header.length).equals(header));
    const paper = ppm.subarray(header.length);
    assert.equal(paper.length, width * height * 3);
    const words = execFileSync('pdftotext',['-','-'],{input,encoding:'utf8'});
    assert(words.includes('Left') && words.includes('Right'), 'Missing selectable text around control');
    const report = codes.map((c,i) => [c, widths[i], ink(screen,i), ink(paper,i)]);
    console.log(engine, 'visible on screen and paper', ...[2,3].map(n => report.filter(r => !space(r[0]) && r[n]).length));
    if (engine === 'goose') {
      for (const [c,w,s,p] of report) {
        const id = 'U+' + c.toString(16).padStart(4,'0');
        assert.equal(s > 0, !space(c), id + ' screen');
        assert.equal(p > 0, !space(c), id + ' print');
        if (!space(c)) assert(w > 0, id + ' range width');
      }
      // The soft wrap must use the advance of the glyph that was drawn.
      // Start with two identical words, then narrow the line by one pixel.
      const failures = await page.evaluate(codes => {
        const el = document.getElementById('words');
        const failed = [];
        for (const cp of codes) {
          const word = 'a' + String.fromCharCode(cp) + 'b';
          el.textContent = word + ' ' + word;
          el.style.width = 'max-content';
          const w = el.getBoundingClientRect().width;
          el.style.width = (w + 1) + 'px';
          const first = el.offsetHeight;
          el.style.width = (w - 1) + 'px';
          const range = document.createRange();
          range.selectNodeContents(el);
          if (el.offsetHeight !== 2 * first || range.toString() !== el.textContent) failed.push(cp);
        }
        return failed;
      }, codes.filter(c => !space(c)));
      assert.deepEqual(failures, [], 'Wrap threshold or source text changed');
    }
    return report;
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
  const a = await check(goose,'goose');
  if (process.env.CHROMIUM) {
    chrome = await chromium.launch({executablePath:process.env.CHROMIUM});
    const b = await check(chrome,chrome.version());
    const common = a.filter((r,i) => !space(r[0]) && r[2] && b[i][2]);
    console.log('Same width where both drew ink', common.filter(r => r[1] === b[codes.indexOf(r[0])][1]).length, 'of', common.length);
  }
} finally {
  await Promise.allSettled([chrome?.close(),goose?.close()]);
  host.kill();
}
