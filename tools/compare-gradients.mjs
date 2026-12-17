// Diagnostic only. Report every RGB difference, including single-byte
// rounding and dithering. Use the original reftests to decide conformance.
// node tools/compare-gradients.mjs PLAYWRIGHT_CORE CHROMIUM [RUNTIME] [ROWS.json]
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { capturePairs, pixelDiff } from './compare-layout.mjs';

const [, , , , runtime, file] = process.argv;
const rows = file ? JSON.parse(await readFile(file,'utf8')) : [
  'to right, red, blue',
  'to right in hsl longer hue, red, blue',
  'to right in hsl longer hue, red, red',
  'to right in hsl increasing hue, blue, red',
  'to right in hsl decreasing hue, blue, red',
  'to right in lch longer hue, red, blue',
  'to right in srgb, rgb(none 255 none), yellow',
  'to right in srgb, red, color(srgb none 0.5 0.5), blue',
  'to right in oklch, red, transparent, blue',
  'to right in srgb-linear, black, white',
  'to right, rgb(0% 0% 100%), rgb(0% 0% none)',
  'to right in hsl longer hue, red, 25%, blue',
  'to right in oklab, red, blue',
  'to right in display-p3, red, blue',
].map(s => 'linear-gradient(' + s + ')');
assert(Array.isArray(rows) && rows.length > 0 && rows.every(s => typeof s === 'string'));
// An odd width puts the middle sample at precisely 50%.
const width=201, height=8;
const html='<!doctype html><style>body{margin:0}div{height:'+height+'px}</style>' +
  rows.map(css => '<div style="background-image:' + css.replaceAll('&','&amp;').replaceAll('"','&quot;') + '"></div>').join('');
const expression='Array.from(document.querySelectorAll("div"), d=>getComputedStyle(d).backgroundImage)';
const viewport={width,height:height*rows.length};
for await (const {actual,expected,got,want} of capturePairs([['gradients',html]],viewport,expression,
    runtime && resolve(runtime))) {
  assert.equal(got.length, rows.length);
  assert.equal(want.length, rows.length);
  const bytes=width*height*3;
  const mid=(Math.floor(height/2)*width + Math.floor(width/2))*3;
  for (const [i,css] of rows.entries()) {
    const [a,b]=[actual,expected].map(pixels=>pixels.subarray(i*bytes,(i+1)*bytes));
    console.log(JSON.stringify({css,computed:{goose:got[i],chromium:want[i]},
      midpoint:{goose:a.toString('hex',mid,mid+3),chromium:b.toString('hex',mid,mid+3)},
      ...pixelDiff(a,b,width)}));
  }
}
