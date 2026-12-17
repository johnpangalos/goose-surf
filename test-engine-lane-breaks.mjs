import assert from 'node:assert/strict';
import { capturePairs, pixelDiff } from './tools/compare-layout.mjs';

// Compare Grid Lanes with the implementation enabled in the pinned shell.
const cases = [];
for (const height of [80, 120]) {
  const block = (column, h, style = '') =>
    `<div style="grid-column:${column};height:${h}px;${style}"></div>`;
  const lead = block(1, height / 4);
  const first = height / 2;
  for (const [label, items] of [
    ['before', lead + block(1, first) + block(1, first, 'break-before:avoid') + block(2, height + 10)],
    ['after', lead + block(1, first, 'break-after:avoid-column') + block(1, first) + block(2, height + 10)],
    ['independent', lead + block(1, first) + block(1, first, 'break-before:avoid') +
      block(2, 10) + block(2, height-20) + block(2, 20, 'break-before:avoid')],
    ['spanning', lead + block('span 2', first) + block(2, first, 'break-before:avoid')],
    ['resumed', block(1, height+10) + block(1, first) + block(1, first, 'break-before:avoid')],
    ['forced', lead + block(1, 25, 'break-before:column') + block(1, 20)],
    ['siblings', lead + block(1, first) + block(1, first, 'break-before:avoid') + block('span 2', 10)],
    ['forced after', block(1, 25, 'break-after:column') + block(1, first) + block(2, height)],
    ['split', lead + block(1, height, 'break-inside:auto') + block(2, first)],
    ['chain', lead + block(1, first) + block(1, first/2, 'break-before:avoid') + block(1, first/2, 'break-before:avoid')],
  ]) {
    cases.push([`${label} h=${height}`, `<!doctype html><style>
      body {margin:0}
      main {width:352px; height:${height}px; columns:4; gap:0; column-fill:auto}
      section {display:grid-lanes; grid-template-columns:repeat(2,40px);width:80px;background:#edd}
      section div {break-inside:avoid;background:#57b}
      section div:nth-child(even) {background:#d85}
      aside {height:6px;background:#165}
    </style><main><section>${items}</section><aside></aside></main>`]);
  }
}
const geometry = `Array.from(document.querySelectorAll('section,div,aside'), el =>
  Array.from(el.getClientRects(), r => [r.x,r.y,r.width,r.height]))`;
const failures = [];
let pixels = 0;
for await (const {label, got, want, actual, expected} of
    capturePairs(cases, {width:400,height:160}, geometry, process.env.RUNTIME, {experimental:true})) {
  const diff = pixelDiff(actual,expected,400);
  pixels += diff.differentPixels;
  try {
    assert.deepEqual(got,want,label);
    assert.equal(diff.differentPixels,0,label + ' ' + JSON.stringify(diff));
  } catch (error) { failures.push(error); }
}
console.log(`${cases.length - failures.length}/${cases.length} Grid Lanes layouts match Chromium, ${pixels} pixels differ`);
if (failures.length) throw new AggregateError(failures,'Grid Lanes column breaks differ from Chromium');
