import assert from 'node:assert/strict';
import { capturePairs, compareLayout, pixelDiff } from './tools/compare-layout.mjs';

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

// A spanner interrupts all enclosing blocks in the same formatting
// context. Check empty fragments too, including the final continuation.
const spanning = [];
for (const direction of ['ltr', 'rtl']) for (const depth of [1, 2]) {
  for (const decoration of ['', 'padding-top:12px;padding-bottom:8px', 'border:4px solid blue']) {
    for (const [lead, before, after, end] of [[0,0,0,0], [20,0,0,20], [40,0,0,0], [0,20,20,0], [20,40,60,20], [20,0,40,20]]) {
      const block = size => size ? `<div style="height:${size}px"></div>` : '';
      const content = block(before) + '<aside></aside>' + block(after);
      const label = [direction,depth,decoration,lead,before,after,end].join(' ');
      spanning.push([label, `<!doctype html><style>
        main {columns:2;column-gap:12px;width:212px;direction:${direction};background:yellow}
        section {background:pink;${decoration}}
        div {background:green} aside {column-span:all;height:18px;background:orange}
        </style><main>${block(lead)}<section>${depth === 1 ? content : '<article>'+content+'</article>'}</section>${block(end)}</main>`]);
    }
  }
}

// A specified height is shared between the pieces. Try more and less
// in-flow content than fits before and after the interruption.
for (const height of [10, 30, 60, 120]) {
  for (const [before, after] of [[0, 0], [20, 20], [80, 40]]) {
    const part = n => n ? `<div style="height:${n}px;background:green"></div>` : '';
    spanning.push([`fixed ${height} ${before} ${after}`, `<!doctype html>
      <main style="width:212px;columns:2;column-gap:12px;background:yellow">
        <section style="height:${height}px;background:pink">${part(before)}<aside style="column-span:all;height:18px;background:orange"></aside>${part(after)}</section>${part(20)}
      </main>`]);
  }
}

// A fixed-position containing block or an independent formatting
// context keeps both spanners local. Relative positioning alone does not.
for (const style of ['', 'transform:scale(1)', 'filter:contrast(100%)', 'contain:layout', 'display:flow-root', 'overflow:hidden', 'position:relative']) {
  for (const count of [1, 2]) {
    const piece = '<div></div><aside></aside>';
    spanning.push([`boundary ${style} ${count}`, `<!doctype html><style>
      main {columns:2;column-gap:12px;width:212px;background:yellow}
      section {background:pink;${style}}
      div {height:20px;background:green} aside {column-span:all;height:18px;background:orange}
      </style><main><section><article>${piece.repeat(count)}<div></div></article></section></main>`]);
  }
}

// A leading margin must stay with the first line. A trailing margin
// alone cannot force an extra column.
for (const style of ['transform:scale(1)', 'filter:contrast(100%)', 'contain:layout', 'display:flow-root']) {
  for (const n of [2, 3]) for (const gap of [0, 8, 20]) {
    spanning.push([`margin ${style} ${n} ${gap}`, `<!doctype html><style>
      main {columns:${n};column-gap:12px;width:210px;background:yellow;column-rule:2px solid red}
      section {background:pink;${style}}
      aside {column-span:all;line-height:20px;margin-block:${gap}px;background:orange}
      </style><main><section><aside><br></aside></section></main>`]);
  }
}

const spanRects = `Array.from(document.querySelectorAll('body *'), e =>
  Array.from(e.getClientRects(), r => [r.x, r.y, r.width, r.height]))`;
await compareLayout(spanning, {width:256, height:196}, spanRects, process.env.RUNTIME);
console.log(`${spanning.length} nested spanner layouts match Chromium in fragments and pixels`);
