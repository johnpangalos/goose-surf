import { capturePairs, pixelDiff } from './tools/compare-layout.mjs';

// A replacement uses its intrinsic ratio. A pseudo-element instead
// creates an inline image inside its own line box.
const svg='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="32" height="16" viewBox="0 0 32 16"><rect width="32" height="16" fill="#24805f"/></svg>');
const png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAQCAIAAAD4YuoOAAAAHUlEQVR4nGNQaYinKWIYtWDUglELRi0YtWAoWAAAHA4GH079a+UAAAAASUVORK5CYII=';
const cases = [];
for (const [type, image] of [['PNG', png], ['SVG', svg]]) {
  for (const display of ['grid', 'flex', 'block']) {
    for (const selector of ['i', 'main::before', 'main::after']) {
      for (const size of ['', 'width:80px', 'height:48px', 'width:16px']) {
        const label = [type, display, selector, size].join(' ');
        cases.push([label, `<!doctype html><style>
          body {margin:0}
          main {display:${display}; background:#def; width:140px}
          ${selector} {display:block; content:url("${image}"); background:#f00; ${size}}
        </style><main>${selector === 'i' ? '<i></i>' : ''}</main>`]);
      }
    }
  }
}

const geometry = `[...document.querySelectorAll('main,i')].map(n => [n.offsetWidth,n.offsetHeight])
  .concat(['::before','::after'].map(p => {
    const c = getComputedStyle(document.querySelector('main'), p);
    return [c.width,c.height];
  }))`;
let count = 0, pixels = 0;
for await (const {label, got, want, actual, expected} of
    capturePairs(cases, {width:160, height:160}, geometry, process.env.RUNTIME)) {
  const diff = pixelDiff(actual, expected, 160);
  pixels += diff.differentPixels;
  if (JSON.stringify(got) !== JSON.stringify(want) || diff.differentPixels) {
    console.log(label, JSON.stringify(got), JSON.stringify(want), diff.differentPixels);
    count++;
  }
}
console.log(`${cases.length - count}/${cases.length} image layouts match Chromium, ${pixels} pixels differ`);
if (count) throw new Error(count + ' image layouts differ from Chromium');
