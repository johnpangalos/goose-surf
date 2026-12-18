import { compareLayout } from './tools/compare-layout.mjs';

// The last child spans two flexible rows with different minima and
// one intrinsic row. Its contribution competes with the minima even
// when the grid is too short to fit all three rows.
const cases = [];
for (const first of [10, 30, 45]) {
  for (const second of [15, 30]) {
    for (const span of [45, 90, 120, 150, 180, 210]) {
      for (const height of ['auto', 'min-content', 'max-content', '60px', '200px']) {
        const fixed = height.endsWith('px');
        for (const axis of fixed ? ['horizontal-tb'] : ['horizontal-tb', 'vertical-rl']) {
          const label = [first, second, span, height, axis].join('/');
          cases.push([label, `<!doctype html><style>
            body { margin:0 }
            main { display:inline-grid; grid-template-rows:1fr 2fr min-content max-content;
                   grid-auto-flow:column; gap:1px; height:${height}; background:green }
            div { writing-mode:${axis}; width:18px; background:orange }
          </style><main>
            <div style="height:${first}px"></div><div style="height:${second}px"></div>
            <div style="height:15px"></div><div style="height:45px"></div>
            <div style="grid-row:span 3; height:${span}px"></div>
          </main>`]);
        }
      }
    }
  }
}

await compareLayout(cases, {width:64, height:400}, `[...document.body.querySelectorAll('*')].map(e => {
  const b = e.getBoundingClientRect();
  return [b.x, b.y, b.width, b.height, getComputedStyle(e).gridTemplateRows];
})`);
console.log(`${cases.length} fractional Grid layouts match Chromium`);
