import assert from 'node:assert/strict';
import { capturePairs, pixelDiff } from './tools/compare-layout.mjs';

// Solid inline blocks expose the first and last line baselines without
// relying on a particular system font or on glyph rasterization.
const cases = [];
for (const mode of ['horizontal-tb','vertical-rl','vertical-lr']) {
  for (const direction of ['ltr','rtl']) {
    const other = mode === 'horizontal-tb' ? 'vertical-rl' : 'horizontal-tb';
    const grid = (rule, body) => `<!doctype html><style>
      body {margin:0}
      main {display:grid; position:relative; writing-mode:${mode}; direction:${direction};
        grid:64px/48px 48px 48px; gap:4px; background:#ccc; padding:6px; width:152px; height:152px;
        font-size:0; line-height:0; ${rule}}
      i {background:#175; border:2px solid #031; padding:2px}
      b {display:inline-block; inline-size:14px; block-size:10px; background:#fc3}
      b+b {block-size:16px}
      i:nth-child(2) b {block-size:20px}
      i:nth-child(3) {writing-mode:${other}}
    </style><main>${body}</main>`;
    const label = mode + ' ' + direction + ' ';
    for (const edge of ['first','last']) {
      cases.push([label + edge, grid('align-items:'+edge+' baseline',
        '<i><b></b><br><b></b><b></b></i><i><b></b></i><i><b></b></i>')]);
    }
    for (const align of ['start','end','stretch']) {
      cases.push([label + align, grid('place-items:'+align,
        '<i><b></b></i><i style="inline-size:max-content"><b></b></i><i><b></b></i>')]);
    }
    for (const align of ['start','end','safe center']) {
      const items = [1,2,3].map((col,i) => `<i style="grid-area:1/${col}/2/${col+1};
        position:absolute;place-self:${align};width:${i===1?56:18}px;height:22px"></i>`);
      cases.push([label + 'absolute ' + align, grid('',items.join(''))]);
    }
  }
}
const viewport = {width:180,height:180};
const measure = `Array.from(document.querySelectorAll('main,i,b'), el => {
  const r = el.getBoundingClientRect();
  return [r.x,r.y,r.width,r.height,el.offsetLeft,el.offsetTop];
})`;
let count = 0, boxes = 0;
const misses = [];
for await (const {label,got,want,actual,expected} of capturePairs(cases,viewport,measure)) {
  const diff = pixelDiff(actual,expected,viewport.width);
  const first = want.findIndex((r,i) => JSON.stringify(r) !== JSON.stringify(got[i]));
  if (diff.differentPixels || first >= 0 || got.length !== want.length)
    misses.push({label,first,got:got[first],want:want[first],pixels:diff.differentPixels});
  assert.ok(want.length >= 4);
  boxes += want.length;
  count++;
}
console.log('#37',count,'Grid layouts,',boxes,'rectangles and offsets,',count*viewport.width*viewport.height,'pixels');
assert.equal(count,48);
assert.equal(boxes,306);
assert.deepEqual(misses,[],JSON.stringify(misses));
