import { compareLayout } from './tools/compare-layout.mjs';

const cases = [];
for (const axis of ['horizontal-tb', 'vertical-lr']) {
  for (const overflow of ['visible', 'hidden', 'clip']) {
    for (const size of ['height:60px', 'width:60px', 'height:60px;min-width:0', 'width:60px;min-height:0']) {
      for (const ratio of [1, 2]) {
        cases.push([[axis, overflow, size, ratio].join('/'), `<!doctype html><style>
          body { margin:0 }
          section {
            writing-mode:${axis}; ${size}; aspect-ratio:${ratio};
            overflow:${overflow}; background:green
          }
          i { display:block; width:94px; height:76px; background:orange }
        </style><section><i></i></section>`]);
      }
    }
  }
}

// A percentage limit on one axis constrains intrinsic sizes on the other.
// The padding belongs inside the transfer only for a border-box ratio.
for (const ratio of ['1', '2', '1/2']) {
  for (const width of ['auto', 'max-content', 'fit-content', 'min-content']) {
    for (const sizing of ['border-box', 'content-box']) {
      cases.push([[ratio, width, sizing].join('/'), `<!doctype html><style>
        body { margin:0 }
        main { height:100px }
        section {
          width:${width}; box-sizing:${sizing}; padding:8px;
          aspect-ratio:${ratio}; max-height:70%; background:green
        }
        i { display:block; width:160px; height:4px; background:orange }
      </style><main><section><i></i></section></main>`]);
    }
  }
}

await compareLayout(cases, {width:256, height:220}, `[...document.body.querySelectorAll('*')].map(e => {
  const box = e.getBoundingClientRect();
  return [box.x, box.y, box.width, box.height];
})`);
console.log(`${cases.length} block layouts match Chromium`);
