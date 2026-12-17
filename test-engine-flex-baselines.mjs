import assert from 'node:assert/strict';
import { capturePairs, pixelDiff } from './tools/compare-layout.mjs';

// Empty items force synthesis. Unequal block sizes distinguish a central
// baseline from an edge, and asymmetric margins expose a margin-box origin.
const cases = [];
for (const mode of ['horizontal-tb', 'vertical-rl', 'vertical-lr']) {
  const orientations = mode === 'horizontal-tb' ? ['mixed'] : ['mixed', 'sideways'];
  for (const orientation of orientations) {
    for (const align of ['baseline', 'last baseline']) {
      for (const wrap of ['nowrap', 'wrap-reverse']) {
        for (const sizing of ['natural', 'fixed', 'margins']) {
          const fixed = sizing === 'natural' ? '' : 'block-size:90px';
          const margins = sizing === 'margins' ? 'margin-block:2px 6px' : '';
          const label = [mode, orientation, align, wrap, sizing].join('/');
          cases.push([label, `<!doctype html><style>
            body {margin:0}
            section {
              display:flex; writing-mode:${mode}; text-orientation:${orientation};
              align-items:${align}; flex-wrap:${wrap}; inline-size:60px;
              background:#eef; ${fixed}
            }
            div {inline-size:30px; block-size:30px; background:green}
            div+div {block-size:60px; background:blue; ${margins}}
          </style><section><div></div><div></div></section>`]);
        }
      }
    }
  }
}

const geometry = `Array.from(document.querySelectorAll('section,div'), el => {
  const r = el.getBoundingClientRect();
  return [r.x, r.y, r.width, r.height];
})`;
const failures = [];
let pixels = 0;
for await (const {label, got, want, actual, expected} of
    capturePairs(cases, {width:120, height:120}, geometry, process.env.RUNTIME)) {
  const diff = pixelDiff(actual, expected, 120);
  pixels += diff.differentPixels;
  try {
    assert.deepEqual(got, want, label);
    assert.equal(diff.differentPixels, 0, label + ' ' + JSON.stringify(diff));
  } catch (error) { failures.push(error); }
}
console.log(`${cases.length - failures.length}/${cases.length} flex baseline layouts match Chromium, ${pixels} pixels differ`);
if (failures.length) throw new AggregateError(failures, 'Synthesized baselines differ from Chromium');
