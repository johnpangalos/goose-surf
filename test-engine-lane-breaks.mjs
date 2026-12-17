import assert from 'node:assert/strict';
import { capturePairs, pixelDiff } from './tools/compare-layout.mjs';

// Compare Grid Lanes with the implementation enabled in the pinned shell.
const cases = [];
for (const height of [80, 120]) {
  const block = (column, h, style = '') =>
    `<div style="grid-column:${column};height:${h}px;${style}"></div>`;
  const lead = block(1, height / 4);
  const first = height / 2;
  const children = (column, a, b, style = '', prefix = '') =>
    `<div style="grid-column:${column};break-inside:auto;${style}">${prefix}` +
    block(1, a, 'contain:size') + block(1, b, 'contain:size') + '</div>';
  for (const [label, items, grid = ''] of [
    ['nested', lead + children(1, first/2, first/2) + block(1, first, 'break-before:avoid')],
    ['nested spanner', lead + children('span 2', first/2, first/2) + block(2, first, 'break-before:avoid')],
    ['reordered', children(1, first, first/2) + children(1, height-10, first/2, 'order:-1') +
      block(1, first) + block(2, first)],
    ['overlap', children(1, first, first/2) + children(2, height-10, first/2) + block('span 2', first)],
    ['dense', lead + block('span 2', first) + block(1, first, 'break-before:avoid') + block(2, first/2),
      'grid-lanes-pack:dense;grid-auto-flow:dense'],
    ['forced margin', lead + block(1, 15, 'margin-top:7px;break-before:column') + block(1, 14)],
    ['soft margin', block(1, height-8) + block(1, 15, 'margin-top:7px') + block(1, 14)],
    ['overflow', `<div style="grid-column:span 2;height:10px;break-inside:auto">
      <div style="width:7px;height:${2*height+10}px;background:purple;break-inside:auto"></div></div>` +
      block(1,height) + block(2,first) + block(1,20)],
    ['positioned', block(1, first) + children(1, first/2, first, 'position:relative',
      '<div style="position:absolute;top:-10px;height:10px;width:10px"></div>')],
    ['float', `<div style="grid-column:1;break-inside:auto">
      <div style="float:left;width:20px;break-inside:auto">
        ${block(1,height-10,'contain:size')}${block(1,first,'contain:size')}
      </div>
    </div>` + block(1,first)],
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
      section {display:grid-lanes; grid-template-columns:repeat(2,40px);width:80px;background:#edd;${grid}}
      section div {break-inside:avoid;background:#57b}
      section div:nth-child(even) {background:#d85}
      aside {height:6px;background:#165}
    </style><main><section>${items}</section><aside></aside></main>`]);
  }
}
for (const bottom of [0,10,95]) {
  cases.push([`editing host with ${bottom}px bottom padding`, `<!doctype html><style>
    body {margin:0}
    main {width:240px; columns:3; gap:0; height:50px; column-fill:auto}
    section {display:grid-lanes; line-height:70px; padding:15px 0 ${bottom}px; background:#cee}
    aside {height:6px; background:#165}
  </style><main><section contenteditable></section><aside></aside></main>`]);
}
for (const n of [2,3]) {
  for (const heights of [[15,25,30],[40,20,20],[10,10,40,30,30]]) {
    for (const rule of ['column','avoid','auto']) {
      const split = rule === 'avoid' ? heights.length - 1 : 1;
      const items = heights.map((h,i) =>
        `<div style="height:${h}px;break-before:${i===split ? rule : 'auto'}"></div>`).join('');
      cases.push([`balance ${n} ${heights} ${rule}`, `<!doctype html><style>
        body {margin:0}
        main {width:240px; columns:${n}; gap:0; background:#cee}
        section {display:grid-lanes; grid-template-columns:repeat(2,20px)}
        div {grid-column:1;break-inside:avoid;background:#57b}
        div:nth-child(even) {background:#d85}
      </style><main><section>${items}</section></main>`]);
    }
  }
}
const geometry = `Array.from(document.querySelectorAll('main,section,div,aside'), el =>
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
