import { compareLayout } from './tools/compare-layout.mjs';

// A definite block size may come from the style or from opposing
// insets. Try both with and without an automatic content minimum.
const cases = [];
for (const inset of ['inset:0', 'top:0;left:0']) {
  for (const justify of ['normal', 'stretch', 'center']) {
    for (const size of [
      'height:60px', 'height:50%', 'max-height:60px', 'min-height:120px',
      'height:32px;min-width:0', 'height:32px;overflow:hidden', 'height:32px;overflow:clip',
    ]) {
      for (const ratio of [1, 2]) {
        cases.push([[inset, justify, size, ratio].join('/'), `<!doctype html><style>
          body { margin:0 }
          main { position:relative; width:160px; height:120px; background:#ddd }
          section {
            position:absolute; ${inset}; ${size}; aspect-ratio:${ratio};
            justify-self:${justify}; background:green
          }
          i { display:block; width:86px; height:4px; background:orange }
        </style><main><section><i></i></section></main>`]);
      }
    }
  }
}

await compareLayout(cases, {width:256, height:220}, `[...document.body.querySelectorAll('*')].map(e => {
  const box = e.getBoundingClientRect();
  return [box.x, box.y, box.width, box.height];
})`);
console.log(`${cases.length} positioned layouts match Chromium`);
