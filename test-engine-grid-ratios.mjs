import { compareLayout } from './tools/compare-layout.mjs';

// The grid keeps its intrinsic height even if resolving a percentage
// against the new column width makes an automatic row overflow it.
const cases = new Map();
function add(item, width, height, ratio, row, constraint = '') {
  const name = [item, width, height, ratio, row, constraint].join('/');
  cases.set(name, `<!doctype html><style>
    body { margin:0 }
    main { display:grid; width:48px; grid-template-rows:${row}; background:orange; ${constraint} }
    main > * { width:${width}%; height:${height}%; background:green; ${item === 'div' ? 'aspect-ratio:' + ratio : ''} }
  </style><main><${item} width="200" height="${200 / ratio}"></${item}></main>`);
}

for (const ratio of [1, 2]) {
  for (const height of [50, 100, 150]) {
    for (const width of [50, 100, 150, 200]) {
      for (const row of ['auto', '60px']) {
        for (const item of ['canvas', 'div']) add(item, width, height, ratio, row);
      }
    }
    for (const width of [100, 200]) {
      for (const row of ['auto', '1fr', 'min-content', 'max-content']) {
        for (const constraint of ['', 'height:60px', 'height:180px', 'min-height:180px', 'max-height:30px']) {
          add('div', width, height, ratio, row, constraint);
        }
      }
    }
  }
}

await compareLayout([...cases], {width:320, height:320}, `[...document.body.querySelectorAll('*')].map(e => {
  const b = e.getBoundingClientRect(), s = getComputedStyle(e);
  return [b.x, b.y, b.width, b.height, s.gridTemplateColumns, s.gridTemplateRows];
})`);
console.log(`${cases.size} percentage Grid layouts match Chromium`);
