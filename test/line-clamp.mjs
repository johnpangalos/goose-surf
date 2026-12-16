import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';

const deps = resolve(process.env.KITESURF_TEST_DEPS ?? join(homedir(), '.cache/kitesurf-goose-deps'));
const { chromium } = createRequire(deps + '/')('playwright-core');
assert(process.env.CHROMIUM, 'Set CHROMIUM to the pinned headless shell');
// Some pages use scrollHeight > clientHeight to decide whether to offer
// expansion. Measure a single live element after each change in both engines.
async function measure(browser) {
  const page = await browser.newPage({ viewport: {width: 480, height: 180} });
  try {
    await page.setContent(`<!doctype html><style>
      div { font:16px/20px monospace; white-space:pre; display:-webkit-box;
            -webkit-box-orient:vertical; overflow:hidden; -webkit-line-clamp:2 }
    </style><div>A\nB\nC\nD\nE</div><aside>After</aside>`);
    return await page.evaluate(() => {
      const box = document.querySelector('div'), after = document.querySelector('aside');
      const results = [];
      const lineTop = offset => {
        const r = document.createRange();
        r.setStart(box.firstChild, offset);
        r.setEnd(box.firstChild, offset + 1);
        return r.getBoundingClientRect().top;
      };
      const record = () => {
        const c = getComputedStyle(box);
        results.push([c.webkitLineClamp, c.display, box.clientHeight, box.scrollHeight, after.offsetTop, lineTop(8) - lineTop(0)]);
      };
      record();
      for (const [name, value] of [
        ['-webkit-line-clamp','3'], ['-webkit-box-orient','horizontal'], ['-webkit-box-orient','vertical'],
        ['display','block'], ['display','-webkit-box'], ['-webkit-line-clamp','none'],
        ['-webkit-line-clamp','1'], ['-webkit-line-clamp','2'], ['-webkit-line-clamp','var(--n)'], ['--n','4'],
      ]) {
        box.style.setProperty(name, value);
        record();
      }
      return results;
    });
  } finally { await page.close(); }
}

async function checkMarker(browser) {
  const page = await browser.newPage({ viewport: {width: 200, height: 80} });
  try {
    await page.setContent(`<!doctype html><style>
      div { font:28px/36px monospace; width:4.1ch; white-space:pre; line-clamp:1 }
    </style><div>ABm\u0301<span>DE</span>\nNext</div>`);
    const clamped = await page.screenshot();
    await page.evaluate(() => {
      const box = document.querySelector('div');
      box.style.lineClamp = 'none';
      box.textContent = 'ABm\u0301…';
    });
    const expected = await page.screenshot();
    assert(clamped.equals(expected), 'The last visible character should retain its accent');
    await page.evaluate(() => { document.querySelector('div').textContent = 'ABm…'; });
    assert(!expected.equals(await page.screenshot()), 'The selected font must render the accent');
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
  assert.equal(expected.length, 11);
  assert(expected[0][3] > expected[0][2], 'The reference must contain hidden lines');
  assert.equal(expected[0][5], 80, 'The hidden fifth line must keep its position');
  assert.deepEqual(actual, expected);
  console.log('All 11 legacy clamp states match Chromium in style, visible height, scroll height, sibling position and text ranges');
  await checkMarker(goose);
  console.log('The block ellipsis preserves a combining accent');
} finally {
  await Promise.allSettled([chrome?.close(), goose?.close()]);
  host.kill();
}
