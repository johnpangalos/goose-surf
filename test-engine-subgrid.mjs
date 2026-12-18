import assert from 'node:assert/strict';
import { capturePairs, pixelDiff } from './tools/compare-layout.mjs';

const cases = [];
// An inherited track may vanish when the subgrid's gap grows. A box
// spanning it still has to end on the line supplied by the parent.
for (const axis of ['column', 'row']) {
  for (const gap of [30, 60, 90, 120, 160]) {
    for (const dir of ['ltr', 'rtl']) {
      for (const pos of ['1/3', '1/4', '1/5', '2/4', '2/5', '3/5']) {
        for (const outer of [0, 10]) {
          cases.push([[axis, gap, dir, pos, outer].join('/'), `<!doctype html><style>
            body {margin:0}
            main {
              display:grid; grid-template-${axis}s:repeat(4,30px); direction:${dir};
              width:150px; height:150px; gap:${outer}px
            }
            aside {
              display:grid; grid-${axis}:1/-1; grid-template-${axis}s:subgrid;
              ${axis}-gap:${gap}px; background:#ddd
            }
            i {background:green; grid-${axis}:${pos}; width:100%; height:100%}
          </style><main><aside><i></i></aside></main>`]);
        }
      }
    }
  }
}

// The empty boxes in the outer grid and the two-line boxes in the
// innermost subgrid share baselines through each intervening subgrid.
for (const mode of ['horizontal-tb', 'vertical-rl', 'vertical-lr']) {
  for (const dir of ['ltr', 'rtl']) {
    for (const depth of [1, 2, 3]) {
      for (const gap of [0, 6]) {
        for (const align of ['baseline', 'last baseline']) {
          const item = '<i><b></b><br><b></b></i>';
          cases.push([[mode, dir, depth, gap, align].join('/'), `<!doctype html><style>
            body {margin:0}
            main {writing-mode:${mode}; display:grid; grid-template:auto auto / 40px 40px}
            aside {
              display:grid; grid-template:subgrid/subgrid; grid-row:1/span 2; grid-column:1;
              row-gap:${gap}px; padding-block:2px 6px; direction:${dir}
            }
            i {display:block; box-sizing:border-box; border:1px solid; line-height:0; align-self:${align}}
            b {display:inline-block; width:10px; height:10px; background:orange}
            main > i {block-size:40px; background:green}
          </style><main>${'<aside>'.repeat(depth)}${item.repeat(2)}${'</aside>'.repeat(depth)}<i></i><i></i></main>`]);
        }
      }
    }
  }
}

const geometry = `Array.from(document.querySelectorAll('main,aside,i,b'), el => {
  const r = el.getBoundingClientRect();
  return [r.x, r.y, r.width, r.height];
})`;
const failures = [];
let pixels = 0;
for await (const {label, got, want, actual, expected} of
    capturePairs(cases, {width:180, height:180}, geometry, process.env.RUNTIME)) {
  const diff = pixelDiff(actual, expected, 180);
  pixels += diff.differentPixels;
  try {
    assert.deepEqual(got, want, label);
    assert.equal(diff.differentPixels, 0, label + ' ' + JSON.stringify(diff));
  } catch (error) { failures.push(error); }
}
console.log(`${cases.length - failures.length}/${cases.length} subgrid layouts match Chromium, ${pixels} pixels differ`);
if (failures.length) throw new AggregateError(failures, 'Subgrid layouts differ from Chromium');
