import assert from 'node:assert/strict';
import { capturePairs, pixelDiff } from './tools/compare-layout.mjs';

// The same text can occupy different inner columns at each outer break.
// Check the rectangles exposed to script, including empty continuations.
const sweep = process.argv.includes('--sweep');
const labels = [
  ['short balanced group', 5],
  ['partially filled second group', 17],
  ['three full groups', 30],
  ['sequential inner columns', 17, '', 'column-fill:auto'],
  ['cloned bottom border', 17, 'height:125px', 'border-bottom:25px solid;box-decoration-break:clone'],
  ['balanced outer columns', 30, 'height:200px;column-count:3;column-fill:balance'],
  ['sliced bottom border', 17, '', 'height:auto;border-bottom:20px solid'],
  ['two lines left', 12],
  ['three lines left', 13],
  ['reversed column progression', 17, 'direction:rtl', 'text-align:left'],
];
const regular = sweep ? 0 : labels.length;
if (sweep) labels.length = 0;
{
  // Probe either side of the final outer break. Compare the next sibling
  // as well, so extra cloned padding cannot silently shift later content.
  for (const n of [3, 13, 23, 31, 32, 33, 34, 35, 36, 37, 38]) {
    labels.push([`plain ${n}`, n, '', 'height:380px']);
    labels.push([`cloned padding ${n}`, n, 'height:120px',
      'height:380px;padding:10px 0;box-decoration-break:clone']);
  }
}
// Vary the repeated edges with the same five lines of usable height.
// The content may exhaust its specified height before the last slice.
if (!sweep) {
  for (const pad of [5,10,15]) for (let height = 160; height <= 400; height += 20) {
    labels.push([`padding ${pad} height ${height}`, 2 * height / 20, `height:${100 + pad * 2}px`,
      `height:${height}px;padding:${pad}px 0;box-decoration-break:clone`]);
  }
}
const cases = labels.map(([label, lines, outer = '', inner = ''], index) => [label, `<!doctype html>
  <style>
    main {width:800px;height:100px;column-count:4;column-gap:16px;column-fill:auto;${outer}}
    section {height:300px;column-count:2;column-gap:16px;font:16px/20px Arial;${inner}}
  </style>
  <main><section>${Array(lines).fill('ABC').join('<br>')}</section>${index >= regular ? '<aside style="height:5px"></aside>' : ''}</main>`]);

const geometry = `(() => {
  const box = document.querySelector('section');
  const range = document.createRange();
  const lines = [];
  for (const node of box.childNodes) {
    if (node.nodeType !== Node.TEXT_NODE) continue;
    range.selectNodeContents(node);
    for (const r of range.getClientRects()) lines.push([r.left, r.top]);
  }
  const after = document.querySelector('aside')?.getBoundingClientRect();
  return { after: after ? [after.x, after.y] : null, fragments: Array.from(box.getClientRects(), r => [r.x, r.y, r.width, r.height]), lines };
})()`;
const failures = [];
let matched = 0, count = 0;
for await (const { label, got, want } of capturePairs(cases, { width: 840, height: 400 }, geometry, process.env.RUNTIME)) {
  count += want.lines.length;
  matched += want.lines.filter(([x, y], i) => got.lines[i]?.[0] === x && got.lines[i]?.[1] === y).length;
  try { assert.deepEqual(got, want, label); }
  catch (error) { failures.push(error); }
}
assert.equal(count, labels.reduce((sum, [, n]) => sum + n, 0));
console.log(`${cases.length - failures.length}/${cases.length} nested column layouts and ${matched}/${count} line positions match Chromium`);
if (failures.length) throw new AggregateError(failures, 'Nested columns differ from Chromium');

// A block can span inner columns in several outer fragments. Include
// partially occupied rows, overflow columns and both progression directions.
const blocks = [];
for (const dir of ['ltr', 'rtl']) for (const fill of ['balance', 'auto']) {
  for (const columns of [1, 2]) for (const lead of [0, 50]) {
    for (const avoid of [false, true]) {
      for (const height of avoid ? [90, 140, 400] : [100, 220, 400, 480, 640]) {
        const name = [dir, fill, columns, lead, height, avoid ? 'avoid' : 'auto'].join(' ');
        blocks.push([name, `<!doctype html><style>
          main {width:464px;columns:3;column-gap:16px;height:100px;column-fill:auto;direction:${dir}}
          section {height:240px;column-count:${columns};column-rule:2px solid;column-gap:16px;column-fill:${fill}}
          aside {height:${height}px;background:lightblue;break-inside:${avoid ? 'avoid' : 'auto'}}
          </style><main><div style="height:${lead}px"></div><section><aside></aside></section></main>`]);
      }
    }
  }
}
const rects = `Array.from(document.querySelectorAll('section,aside'), e =>
  Array.from(e.getClientRects(), r => [r.x, r.y, r.width, r.height]))`;
const different = [];
for await (const {label, got, want, actual, expected} of capturePairs(blocks, {width:800, height:360}, rects, process.env.RUNTIME)) {
  if (JSON.stringify(got) !== JSON.stringify(want)) different.push({label, got, want});
  else if (!actual.equals(expected)) different.push({label, ...pixelDiff(actual, expected, 800)});
}
console.log(`${blocks.length - different.length}/${blocks.length} nested block layouts match Chromium in fragments and pixels`);
assert.deepEqual(different, []);
