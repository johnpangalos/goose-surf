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

// Compare words and positions across engines, independent of WPT reference markup.
// Keep one element alive across changes to exercise line layout invalidation.
async function measure(browser) {
  const page = await browser.newPage({viewport:{width:800, height:600}});
  try {
    await page.setContent(`<!doctype html><style>
      @font-face { font-family:Ahem; src:url(data:font/ttf;base64,${font}) }
      section { text-wrap:balance }
      div { font:12px/1 Ahem; width:20em }
      .spaced::first-line { word-spacing:30px }
      .float { float:left; width:6em; height:2em }
    </style><section><div></div></section>`);
    return await page.evaluate(async () => {
      const box = document.querySelector('div');
      await document.fonts.load('12px Ahem');
      await document.fonts.ready;
      const text = '123 567 901 345 789 123';
      const results = {};
      function record(name) {
        const bounds = box.getBoundingClientRect();
        const words = [], r = document.createRange();
        const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          for (const match of node.data.matchAll(/\S+/g)) {
            const [word] = match, { index } = match;
            r.setStart(node, index);
            r.setEnd(node, index + word.length);
            const rect = r.getBoundingClientRect();
            words.push([word, Math.round(rect.left - bounds.left), Math.round(rect.top - bounds.top)]);
          }
        }
        const style = getComputedStyle(box);
        results[name] = [style.textWrap, style.textWrapStyle, box.offsetHeight, words];
      }
      box.textContent = text;
      record('inherited');
      box.style.textWrapStyle = 'auto';
      record('normal');
      box.style.textWrap = 'balance';
      record('shorthand');
      box.style.width = '13em';
      record('resize');
      box.firstChild.appendData(' 456 789 012');
      record('append');
      box.style.textWrap = 'nowrap balance';
      record('nowrap');
      box.style.cssText = 'text-wrap:balance';
      box.innerHTML = '123 <span>567 901 345</span> 789 123';
      record('inline');
      box.innerHTML = text + '<br>' + text;
      record('forced');
      box.innerHTML = '<span class="float"></span>abc de fg hij klm nop qrst uvw xyz!';
      record('float');
      box.textContent = text;
      box.style.textIndent = '2em';
      record('indent');
      box.className = 'spaced';
      box.style.cssText = 'width:500px';
      box.textContent = 'This passes if this div has the exact correct breaking points';
      record('first-line');
      return results;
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
  // text-wrap-balance-004 requires separate balancing after a forced
  // break. Check the two measured outcomes explicitly, including x and y.
  const { forced:chromeBreak, ...reference } = expected;
  const { forced:gooseBreak, ...observed } = actual;
  const firstGroup = reference.inherited;
  function withSecondGroup(second) {
    return [firstGroup[0], firstGroup[1], firstGroup[2] + second[2], [
      ...firstGroup[3], ...second[3].map(([word, x, y]) => [word, x, y + firstGroup[2]]),
    ]];
  }
  assert.deepEqual(chromeBreak, withSecondGroup(reference.normal));
  assert.deepEqual(gooseBreak, withSecondGroup(firstGroup));
  assert.deepEqual(observed, reference);
  console.log(`${Object.keys(reference).length}/11 match Chromium in style, height and word positions`);
  console.log('Forced break differs after <br>. Goose balances the second group per WPT, Chromium 159 wraps it normally.');
} finally {
  await Promise.allSettled([chrome?.close(), goose?.close()]);
  host.kill();
}
