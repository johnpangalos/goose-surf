import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { gitRev, loadManifest } from './manifest.mjs';
import { colors } from '../tools/reference-png.mjs';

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
    args: process.argv.includes('--disable-lcd-text') ? ['--disable-lcd-text'] : [],
  });
  assert.match(chrome.version(), /^159\.0\.8154\.6$/);

  // WPT scroll cases use multiple words. A single unbroken word also
  // checks that clipping does not shorten the measured DOM range.
  const viewport = {width: 120, height: 120};
  const image = async page => colors(await page.screenshot(), viewport.width, viewport.height);
  const runs = [];
  const chromeImages = [];
  const differences = [];
  for (const [name, browser] of [['Chromium', chrome], ['Goose', goose]]) {
    const page = await browser.newPage({viewport});
    const ref = await browser.newPage({viewport});
    const measurements = [];
    let matched = 0;
    for (const mode of ['horizontal-tb', 'vertical-lr', 'vertical-rl']) {
      const vertical = mode !== 'horizontal-tb';
      const style = `<style>@font-face{font-family:Ahem;src:url(data:font/ttf;base64,${font})}
        body{margin:0}div{font:30px/1 Ahem;writing-mode:${mode};inline-size:120px;
        block-size:30px;white-space:pre;overflow:hidden}</style>`;
      await page.setContent(style + '<div style="text-overflow:ellipsis">ppXpXppX</div>');
      await ref.setContent(style + '<div>p</div>');
      for (const p of [page, ref]) await p.evaluate(async () => {
        if (!(await document.fonts.load('30px Ahem')).length) throw Error('Ahem failed to load');
        await document.fonts.ready;
      });
      // In Ahem, p descends below the block drawn for an ellipsis.
      // Ensure both truncated positions would look different without it.
      for (const [offset, expected] of [[0,'ppX…'], [60,'XpX…'], [120,'XppX'], [0,'ppX…']]) {
        const metrics = await page.evaluate(({vertical, offset}) => {
          const el = document.querySelector('div');
          const r = document.createRange();
          r.selectNodeContents(el.firstChild);
          const scroll = vertical ? 'scrollTop' : 'scrollLeft';
          el[scroll] = offset;
          const rect = r.getBoundingClientRect();
          return [el[scroll], vertical ? el.scrollHeight : el.scrollWidth,
            vertical ? rect.height : rect.width, vertical ? rect.top : rect.left];
        }, {vertical, offset});
        assert.deepEqual(metrics, [offset, 240, 240, offset ? -offset : 0], name + ' ' + mode);
        measurements.push(metrics);
        await ref.evaluate(text => { document.querySelector('div').textContent = text; }, expected);
        const ink = await image(page), target = await image(ref);
        assert(target.some(channel => channel !== 255));
        if (expected.endsWith('…')) {
          await ref.evaluate(text => { document.querySelector('div').textContent = text; }, expected.slice(0, -1) + 'p');
          assert(!target.equals(await image(ref)), 'Missing marker would be invisible in ' + mode);
        }
        const same = ink.equals(target);
        if (!same) {
          const blank = ink.every(channel => channel === 255);
          console.log(name, mode, offset, blank ? 'blank' : 'different pixels', 'expected', expected);
        }
        if (same) matched++;
        if (browser === chrome) chromeImages.push(ink);
        else {
          assert(same, mode + ' at ' + offset + 'px');
          const other = chromeImages[measurements.length - 1];
          let pixels = 0;
          for (let i = 0; i < ink.length; i += 3) {
            if (ink[i] !== other[i] || ink[i+1] !== other[i+1] || ink[i+2] !== other[i+2]) pixels++;
          }
          differences.push(pixels);
        }
      }
    }
    console.log(name, matched + '/' + measurements.length, 'scroll states matched the explicit text');
    runs.push(measurements);
    await page.close();
    await ref.close();
  }
  assert.deepEqual(runs[1], runs[0]);
  console.log(differences.filter(n => n === 0).length + '/' + differences.length,
    'direct screenshot pairs matched exactly. Different pixels per pair', differences.join(', '));
  console.log('All scroll offsets, extents and range positions agree with Chromium');
} finally {
  await Promise.allSettled([chrome?.close(), goose?.close()]);
  host.kill();
}
