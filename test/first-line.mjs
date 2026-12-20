import { firstLineEdits } from './first-line-edits.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { gitRev, loadManifest } from './manifest.mjs';
import { colors } from '../tools/reference-png.mjs';

const controlled = process.argv.includes('--ahem');
let face = '';
if (controlled) {
  const root = process.env.WPT_SRC ?? join(homedir(), '.cache/kitesurf-wpt/src');
  assert.equal(gitRev(root), loadManifest().revisions.wpt);
  const font = (await readFile(join(root, 'fonts/Ahem.ttf'))).toString('base64');
  face = `@font-face{font-family:Ahem;src:url(data:font/ttf;base64,${font})}`;
}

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
    args: process.argv.includes('--disable-lcd-text') ? ['--disable-lcd-text'] : [],
  });
  assert.match(chrome.version(), /^159\.0\.8154\.6$/);

  // Compare to an explicit equivalent in each browser so font rasterization
  // differences between browsers do not obscure a cascade or paint-order bug.
  const chromiumImages = new Map();
  const differences = [];
  const failures = [];
  for (const [name, browser] of [['Chromium', chrome], ['Goose', goose]]) {
    const before = failures.length;
    const page = await browser.newPage({viewport:{width:240,height:100}});
    const image = async () => {
      if (controlled) await page.evaluate(async () => {
        await document.fonts.ready;
        if (!(await document.fonts.load('16px Ahem')).length) throw Error('Ahem failed to load');
      });
      return colors(await page.screenshot(), 240, 100);
    };
    const compare = (label, ink, ref) => {
      assert(ref.some(channel => channel !== 255), label + ' has no ink');
      if (!ink.equals(ref)) failures.push(name + ' ' + label);
      if (browser === chrome) {
        chromiumImages.set(label, ink);
        return;
      }
      const other = chromiumImages.get(label);
      assert.equal(other.length, ink.length);
      let count = 0;
      for (let i = 0; i < ink.length; i += 3) {
        if (ink[i] !== other[i] || ink[i+1] !== other[i+1] || ink[i+2] !== other[i+2]) count++;
      }
      differences.push(count);
      console.log(label + ' — ' + count + ' pixels differ from Chromium');
    };
    const check = async (label, actual, reference) => {
      const prefix = `<!doctype html><style>${face}body{margin:0;color:blue;font:24px/32px ${controlled ? 'Ahem' : 'serif'}}</style>`;
      await page.setContent(prefix + actual);
      const ink = await image();
      await page.setContent(prefix + reference);
      compare(label, ink, await image());
    };
    for (const position of ['float:right', 'position:absolute']) {
      const start = '<div><div style="' + position + '"><br></div><div>';
      const words = 'a<span style="color:blue">b</span>c';
      await check(position, '<style>body>div::first-line{color:green}</style>' +
          start + words + '<br>def</div></div>',
          start + '<span style="color:green">' + words + '</span><br>def</div></div>');
    }
    const sizes = process.argv.includes('--sizes') ? Array.from({length:25}, (_,i) => i + 8) : [12, 18, 30];
    for (const size of sizes) {
      const actual = '<style>p{margin:0}p::first-line{font-size:' + size + 'px}</style>' +
          '<p>A<span style="border-left:1em solid green">B<br>C</span></p>';
      await check('relative border at ' + size, actual,
          actual.replace('1em', size + 'px'));
    }
    for (const gap of [0, -6, -12]) {
      const start = '<style>div::before{content:"green";color:green;display:inline-block;margin-right:' +
          gap + 'px}</style>';
      await check('overlap at ' + gap, start + '<div>red</div>',
          '<span style="color:green;margin-right:' + gap + 'px">green</span>red');
    }
    // Keep the same paragraph alive while both the measure and the text
    // change. The reference paints a known prefix in an ordinary span.
    const css = `<!doctype html><style>
      ${face}body {margin:0;color:blue;font:16px/20px ${controlled ? 'Ahem' : 'monospace'}}
      div::first-line, span {color:green}
    </style>`;
    const cases = [
      [4, 'A B C D E', 'A B'], [6, 'A B C D E', 'A B C'],
      [6, 'AB CD E F', 'AB CD'], [3, 'AB CD E F', 'AB'],
    ];
    const refs = [];
    for (const [width, text, prefix] of cases) {
      await page.setContent(css + `<section style="width:${width}ch"><span>${prefix}</span>${text.slice(prefix.length)}</section>`);
      refs.push(await image());
    }
    await page.setContent(css + '<div></div>');
    for (const [i, [width, text]] of cases.entries()) {
      await page.evaluate(([width, text]) => {
        const div = document.querySelector('div');
        div.style.width = width + 'ch';
        if (div.textContent !== text) div.textContent = text;
      }, [width, text]);
      compare('reflow at ' + width + 'ch for ' + text, await image(), refs[i]);
    }
    if (process.argv.includes('--edits')) {
      assert(controlled, '--edits requires --ahem');
      await firstLineEdits({page, face, image, compare, name, failures});
    }
    const count = chromiumImages.size;
    console.log(name + ' passed ' + (count - (failures.length - before)) + '/' + count + ' first-line and inline paint references');
    await page.close();
  }
  console.log(differences.filter(n => n === 0).length + '/' + differences.length + ' direct screenshot pairs matched exactly');
  assert.deepEqual(failures, [], 'Failed first-line references');
} finally {
  await Promise.allSettled([chrome?.close(), goose?.close()]);
  host.kill();
}
