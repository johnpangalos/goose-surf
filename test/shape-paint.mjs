// Change one property at a time on the same clipping parent. Compare
// targeting and pixels independently so a stale clip cannot pass unnoticed.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { gitRev, loadManifest } from './manifest.mjs';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { colors } from '../tools/reference-png.mjs';

const deps = resolve(process.env.KITESURF_TEST_DEPS ?? join(homedir(), '.cache/kitesurf-goose-deps'));
const { chromium } = createRequire(deps + '/')('playwright-core');
const size = 180;
const changes = [
  ['borderShape', 'circle(50px)'],
  ['boxShadow', '4px 5px 12px black'],
  ['boxShadow', '4px 5px 24px black'],
  ['borderShape', 'inset(0 round 40px 2px 32px 4px)'],
  ['borderShape', 'none'],
];

async function observe(browser, scale) {
  const page = await browser.newPage({viewport:{width:size,height:size}, deviceScaleFactor:scale});
  await page.setContent(`<!doctype html><style>
    div { position:absolute; inset:40px; overflow:hidden; border-radius:8px; box-shadow:4px 5px 2px black }
    span { display:block; height:100%; background:#06c }
  </style><div><span></span></div>`);
  const frames = [];
  for (const change of changes) {
    const hits = await page.evaluate(([key, value]) => {
      const box = document.querySelector('div');
      box.style[key] = value;
      const child = box.firstElementChild;
      return [[10,10],[90,10],[50,50],[90,90],[10,90]].map(([x,y]) =>
        document.elementFromPoint(x + 40, y + 40) === child);
    }, change);
    frames.push({hits, image:colors(await page.screenshot(), size*scale, size*scale)});
  }
  await page.close();
  return frames;
}

// The WPT takes its first screenshot after two animation frames.
// Also capture the previous frame and compare against a fresh document.
async function backdrop(browser, markup, reference) {
  const snapshot = async page => colors(await page.screenshot(), 800, 600);
  const page = await browser.newPage({viewport:{width:800,height:600}});
  await page.setContent(markup.slice(0, markup.indexOf('<script>')));
  const first = await snapshot(page);
  await page.evaluate(() => {
    for (const n of document.querySelectorAll('.target, .target-inline')) n.style.cornerShape = 'scoop';
  });
  const changed = await snapshot(page);
  await page.close();
  const fresh = await browser.newPage({viewport:{width:800,height:600}});
  await fresh.setContent(reference);
  const independent = await snapshot(fresh);
  await fresh.close();
  assert(changed.equals(independent), 'Changed backdrop differs from a fresh paint');
  assert(!first.equals(changed), 'Corner change did not repaint');
  return {first, changed};
}

function differences(a, b) {
  let count = 0;
  for (let j = 0; j < a.length; j += 3) {
    if (a[j] !== b[j] || a[j+1] !== b[j+1] || a[j+2] !== b[j+2]) ++count;
  }
  return count;
}

const root = process.env.WPT_SRC ?? join(homedir(), '.cache/kitesurf-wpt/src');
assert.equal(gitRev(root), loadManifest().revisions.wpt, 'Use the pinned WPT checkout');
const fixture = join(root, 'css/filter-effects/backdrop-filter-corner-shape-change');
const markup = await readFile(fixture + '.html', 'utf8');
const reference = await readFile(fixture + '-ref.html', 'utf8');
const host = spawn(process.env.KS_HOST || 'out/ks-serve', ['--port','0'], {stdio:['ignore','pipe','inherit']});
let goose, chrome;
try {
  const lines = createInterface({input:host.stdout});
  const first = await lines[Symbol.asyncIterator]().next();
  const endpoint = first.value?.match(/ws:\/\/\S+/)?.[0];
  assert(endpoint, 'No browser endpoint from host');
  goose = await chromium.connectOverCDP(endpoint);
  chrome = await chromium.launch({executablePath:process.env.CHROMIUM});
  assert.equal(chrome.version(), '159.0.8154.6');
  for (const scale of [1,2]) {
    const expected = await observe(chrome, scale), actual = await observe(goose, scale);
    assert.deepEqual(expected[0].hits, [false,false,true,false,false]);
    assert.deepEqual(expected[3].hits, [false,true,true,true,true]);
    assert(expected[4].hits.every(Boolean));
    for (const [i, {hits,image}] of actual.entries()) {
      const ref = expected[i].image;
      let large = 0, peak = 0, total = 0;
      for (let j = 0; j < ref.length; j += 3) {
        const d = Math.max(...[0,1,2].map(k => Math.abs(image[j+k]-ref[j+k])));
        total += d;
        peak = Math.max(peak,d);
        if (d > 100) ++large;
      }
      const mean = total / (ref.length / 3);
      console.log(scale, changes[i][1], hits, large, peak, mean.toFixed(3));
      assert.deepEqual(hits, expected[i].hits);
      assert.equal(large, 0, 'Contour differs by more than 100 levels in a channel');
      assert(mean < 4, 'Mean maximum channel difference exceeds the shadow tolerance');
    }
  }
  for (const [name, browser] of [['Goose', goose], ['Chromium', chrome]]) {
    const {first, changed} = await backdrop(browser, markup, reference);
    console.log(name, differences(first, changed), 'pixels changed, identical to fresh paint');
  }
} finally {
  await Promise.allSettled([chrome?.close(), goose?.close()]);
  host.kill();
}
