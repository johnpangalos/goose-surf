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

// Space on either side of an internal grid line contributes to lane
// sizing, including when a subgrid has no children.
for (const axis of ['column', 'row']) {
  const size = axis === 'column' ? 'width' : 'height';
  const cross = axis === 'column' ? 'height' : 'width';
  for (const count of [2, 3, 4]) {
    for (const filled of [false, true]) {
      for (const gap of [0, 4]) {
        cases.push([[axis, count, filled ? 'filled' : 'empty', gap].join('/'), `<!doctype html><style>
          body {margin:0}
          main {
            display:inline-grid-lanes; vertical-align:top; gap:${gap}px;
            grid-template-${axis}s:repeat(${count}, auto); background:#ccc
          }
          section {
            display:grid; grid-template-${axis}s:subgrid; grid-${axis}:span ${count};
            background:orange; gap:20px; ${cross}:36px
          }
          i {grid-${axis}:2; ${size}:14px; background:green}
        </style><main><section>${filled ? '<i></i>' : ''}</section></main>`]);
      }
    }
  }
}

// When item widths differ, the two rows can independently reach
// their maxima at different positions in the stack.
for (const tracks of ['auto', 'min-content', 'max-content']) {
  for (const gap of [0, 4]) {
    cases.push([`rows/${tracks}/${gap}`, `<!doctype html><style>
      body {margin:0}
      main {
        display:inline-grid-lanes; vertical-align:top; grid-template-rows:repeat(2, ${tracks});
        gap:${gap}px; background:#ccc
      }
      i {grid-row:1; background:blue; width:48px; height:24px}
      aside {grid-row:2; background:orange; width:96px; height:24px}
    </style><main><i></i><i></i><aside></aside></main>`]);
  }
}

// Orthogonal subgrids inherit physical columns as logical rows.
// Author size constraints on that shared axis do not change its tracks.
for (const mode of ['vertical-rl', 'vertical-lr']) {
  for (const width of ['width:40px', 'width:120px', 'max-width:40px', 'min-width:120px']) {
    for (const align of ['baseline', 'start', 'normal']) {
      cases.push([[mode, width, align].join('/'), `<!doctype html><style>
        body {margin:0}
        main {display:inline-grid-lanes; grid-template-columns:80px}
        section {display:grid; writing-mode:${mode}; grid-template-rows:subgrid;
                 grid-template-columns:64px; height:64px; background:green;
                 justify-self:${align}; ${width}}
      </style><main><section></section></main>`]);
    }
  }
  for (const height of ['auto', '120px']) {
    for (const track of ['32px', 'auto']) {
      for (const ratio of ['1', '2']) {
        cases.push([[mode, height, track, ratio].join('/'), `<!doctype html><style>
          body {margin:0}
          main {display:grid-lanes; grid-template-columns:40px 80px; fit-tolerance:0;
                width:120px; height:${height}; background:orange}
          div {grid-column:1; height:20px; background:blue}
          section {display:grid; writing-mode:${mode}; grid-template-rows:subgrid;
                   grid-template-columns:${track}; overflow:hidden; background:yellow}
          i {height:100%; aspect-ratio:${ratio}; background:green}
        </style><main><div></div><section><i></i></section></main>`]);
      }
    }
  }
}

// A row stack's intrinsic width includes unwrapped items. Test the
// two grid types on both sides of an inherited row boundary.
for (const outer of ['grid-lanes', 'grid']) {
  for (const inner of ['grid-lanes', 'grid']) {
    for (const rows of ['60px', '60px 40px']) {
      for (const inherit of ['subgrid', '40px']) {
        for (const size of ['min-content', 'max-content']) {
          for (const width of ['auto', '110px']) {
            cases.push([[outer, inner, rows, inherit, size, width].join('/'), `<!doctype html><style>
              body {margin:0}
              main {display:${outer}; width:${size}; grid-template-rows:${rows}}
              div {display:${inner}; grid-template-rows:${inherit}; grid-row:1;
                   width:${width}; background:orange}
              i {display:inline-block; width:40px; height:20px; background:green}
              section {font-size:0}
            </style><main><div><section><i></i><wbr><i></i></section></div></main>`]);
          }
        }
      }
    }
  }
}

// An inherited row can give a ratio item a preferred width larger
// than the available column. Compare both constrained and free stacks.
for (const display of ['grid', 'grid-lanes']) {
  for (const width of ['auto', '60px', '120px']) {
    for (const min of ['auto', '0px', '30px']) {
      for (const ratio of ['1', '1/2']) {
        cases.push([[display, width, min, ratio].join('/'), `<!doctype html><style>
          body {margin:0}
          main {display:grid-lanes; grid-template-rows:80px; width:max-content}
          div {display:${display}; grid-template-rows:subgrid; width:${width}; min-width:0}
          section {display:grid; grid-template-rows:subgrid; grid-template-columns:auto 10px;
                   border:2px solid orange}
          i {aspect-ratio:${ratio}; min-width:${min}; min-height:0; background:green}
          aside {background:blue}
        </style><main><div><section><i></i><aside></aside></section></div></main>`]);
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
