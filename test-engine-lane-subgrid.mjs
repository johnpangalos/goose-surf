import assert from 'node:assert/strict';
import { capturePairs, pixelDiff } from './tools/compare-layout.mjs';

// Each lane has its own stack. Inherited tracks constrain the other axis,
// even when the subgrid's width depends on a grandchild's aspect ratio.
const cases = [];
for (const axis of ['column', 'row']) {
  const fill = axis === 'column' ? 'height' : 'width';
  const cross = axis === 'column' ? 'width' : 'height';
  for (const gap of [0, 4]) {
    for (const dir of ['ltr', 'rtl']) {
      for (const type of ['stack', 'ratio', 'inherit', 'auto']) {
        const stack = type === 'stack';
        const span = type === 'inherit' || stack;
        const pos = 'grid-' + axis;
        const label = [axis, gap, dir, type].join('/');
        cases.push([label, `<!doctype html><style>
          body {margin:0}
          main {
            display:inline-grid-lanes; grid-template-${axis}s:40px 60px;
            direction:${dir}; gap:${gap}px; fit-tolerance:0; background:#ccc
          }
          div {background:blue; ${pos}:1; ${fill}:40px; ${cross}:40px}
          aside {background:orange; ${pos}:2; ${fill}:12px; ${cross}:60px}
          section {
            display:grid; grid-template-${axis}s:subgrid;
            ${pos}:${span ? '1 / span 2' : 'auto'}; background:yellow
          }
          i {background:green; ${cross}:100%; ${type === 'ratio' ? 'aspect-ratio:1' : fill + ':20px'}}
          i+i {background:purple; ${fill}:32px}
        </style><main><div></div>${stack ? '<aside></aside>' : ''}
          <section><i></i>${span ? '<i></i>' : ''}</section>
        </main>`]);
      }
    }
  }
}

const geometry = `Array.from(document.querySelectorAll('main,div,aside,section,i'), el => {
  const r = el.getBoundingClientRect();
  return [r.x, r.y, r.width, r.height];
})`;
const failures = [];
let pixels = 0;
for await (const {label, got, want, actual, expected} of
    capturePairs(cases, {width:180, height:180}, geometry, process.env.RUNTIME, {experimental:true})) {
  const diff = pixelDiff(actual, expected, 180);
  pixels += diff.differentPixels;
  try {
    assert.deepEqual(got, want, label);
    assert.equal(diff.differentPixels, 0, label + ' ' + JSON.stringify(diff));
  } catch (error) { failures.push(error); }
}
console.log(`${cases.length - failures.length}/${cases.length} subgrid layouts match experimental Chromium, ${pixels} pixels differ`);
if (failures.length) throw new AggregateError(failures, 'Grid Lanes subgrids differ from Chromium');
