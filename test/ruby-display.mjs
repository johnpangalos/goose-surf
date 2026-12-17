// Compare the computed outer and inner display types and all RGB pixels
// after each edit, keeping the same nodes alive in both browsers.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { colors } from '../tools/reference-png.mjs';

const deps = resolve(process.env.KITESURF_TEST_DEPS ?? join(homedir(), '.cache/kitesurf-goose-deps'));
const { chromium } = createRequire(deps + '/package.json')('playwright-core');
assert(process.env.CHROMIUM, 'Set CHROMIUM to the pinned headless shell');
const host = spawn(process.env.KS_HOST || 'out/ks-serve', ['--port','0'], {stdio:['ignore','pipe','inherit']});
const viewport = {width:320,height:240};
async function measure(browser) {
  const page = await browser.newPage({viewport});
  const rows = [];
  for (const painted of [false,true]) {
    await page.setContent('<!doctype html><style>body{margin:0}p{margin:0;font:24px/32px sans-serif}</style>' +
      (painted ? '<style>i{width:24px;height:12px;background:teal}</style>' : '') +
      '<p><ruby><b><span><i style="display:block"></i></span></b></ruby></p>');
    for (const [selector, displays] of [
      ['span', ['inline','block','flow-root','flex','grid','table','block ruby',
                'ruby','inline ruby','block flex','list-item','inline list-item']],
      ['p', ['block','grid','flex','block','contents']]
    ]) {
      for (const display of displays) {
        const styles = await page.evaluate(([selector, display]) => {
          document.querySelector(selector).style.display = display;
          return ['ruby','span','i'].map(tag => getComputedStyle(document.querySelector(tag)).display);
        }, [selector,display]);
        const rgb = colors(await page.screenshot(), viewport.width, viewport.height);
        if (painted) assert(rgb.includes(Buffer.from([0,128,128])), 'Missing teal box for ' + display);
        rows.push({painted,selector,display,styles:styles.join(' / '),rgb});
      }
    }
  }
  await page.close();
  return rows;
}

let goose, chrome;
try {
  const lines = createInterface({input:host.stdout});
  const first = await lines[Symbol.asyncIterator]().next();
  const endpoint = first.value?.match(/ws:\/\/\S+/)?.[0];
  assert(endpoint, 'No browser endpoint from host');
  goose = await chromium.connectOverCDP(endpoint);
  chrome = await chromium.launch({executablePath:process.env.CHROMIUM});
  assert.match(chrome.version(), /^159\.0\.8154\.6$/);
  const a = await measure(goose), b = await measure(chrome);
  assert.equal(a.length, 34);
  assert.equal(a.length, b.length);
  console.log(['step','painted','selector','display','gooseRubySpanI','chromiumRubySpanI','differentPixels','diffBounds'].join('\t'));
  let computed = 0, exact = 0;
  for (const [i,r] of a.entries()) {
    const ref = b[i];
    if (r.styles === ref.styles) computed++;
    let count = 0, left = viewport.width, top = viewport.height, right = -1, bottom = -1;
    for (let j = 0; j < r.rgb.length; j += 3) {
      if (r.rgb.readUIntBE(j,3) === ref.rgb.readUIntBE(j,3)) continue;
      const x = j / 3 % viewport.width, y = Math.floor(j / 3 / viewport.width);
      left = Math.min(left,x);
      top = Math.min(top,y);
      right = Math.max(right,x);
      bottom = y;
      count++;
    }
    if (!count) exact++;
    console.log([i+1,r.painted,r.selector,r.display,r.styles,ref.styles,count,count ? [left,top,right,bottom].join(',') : '-'].join('\t'));
  }
  console.error(`${computed}/${a.length} display triples and ${exact}/${a.length} screenshots matched Chromium`);
  if (computed !== a.length || exact !== a.length) process.exitCode = 1;
} finally {
  await Promise.allSettled([chrome?.close(),goose?.close()]);
  host.kill();
}
