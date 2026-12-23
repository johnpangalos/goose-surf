import assert from 'node:assert/strict';
import { capturePairs, pixelDiff } from './tools/compare-layout.mjs';

// Boxes and SVG elements moved along offset-path, and SVG elements
// transformed about their own boxes.
const cases = [];
const page = (style, body) => `<!doctype html><style>
  body { margin: 0 }
  main { position: relative; margin: 60px; width: 300px; height: 200px; padding: 10px 20px; border: 5px solid transparent; border-radius: 40px 0 }
  .m { position: relative; left: 40px; top: 30px; width: 40px; height: 20px; background: green; box-sizing: border-box; border-left: 10px solid blue }
  ${style}</style>${body}`;
const box = (name, style) => cases.push([name, page(`.m { ${style} }`, '<main><div class="m"></div></main>')]);

const angles = ['0deg', '90deg', '225deg'];
for (const angle of angles) {
  for (const size of ['closest-side', 'farthest-side', 'closest-corner', 'farthest-corner', 'sides', 'closest-side contain']) {
    box(`ray ${angle} ${size}`, `offset-path: ray(${angle} ${size} at 30% 40%); offset-distance: 60%; offset-rotate: 0deg`);
  }
}
for (const position of ['auto', 'normal', 'right 20px top 30%']) {
  box(`ray from ${position}`, `offset-path: ray(90deg); offset-distance: 50%; offset-position: ${position}`);
  box(`circle at ${position}`, `offset-path: circle(80px); offset-distance: 25%; offset-position: ${position}`);
}
for (const path of ["path('M10 20h100v80')", "path('M10 20h100v80z')", 'inset(10px 20px)', 'rect(10px 200px 90px 30px)',
  'polygon(0 0, 100% 0, 100% 100%, 0 100%)', 'xywh(10px 20px 50% 50%)', 'shape(from 10px 10px, hline to 100%, vline to 100%)']) {
  for (const distance of ['0px', '30px', '-60px', '100%']) box(`${path} ${distance}`, `offset-path: ${path}; offset-distance: ${distance}`);
}
for (const area of ['border-box', 'padding-box', 'content-box']) box(area, `offset-path: ${area}; offset-distance: 100px`);
for (const turn of ['auto', 'reverse', '90deg', 'auto 90deg', 'reverse 180deg']) {
  box(`turn ${turn}`, `offset-path: path('M10 20v100'); offset-distance: 40px; offset-rotate: ${turn}; offset-anchor: 0 100%`);
}
box('shorthand', "offset: path('M10 20h100') 50% 90deg / left top");
box('with a transform', "offset: path('M10 20v100') 50px; transform: translateX(30px); translate: 5px 8px; transform-origin: 0 0");
box('none after a path', "offset-path: path('M10 20h100'); offset-path: none; offset-distance: 50px");
box('absolute', "position: absolute; inset: auto 10px 20px auto; offset: border-box 100px 0deg");

const drawing = (name, style, attributes = '') => cases.push([name, page('', `<svg width="300" height="300">
  <path id="way" d="M50 50h100v100"/><rect class="s" style="${style}" ${attributes} x="60" y="80" width="80" height="40" fill="green"/></svg>`)]);
for (const area of ['view-box', 'fill-box', 'content-box']) {
  drawing(`svg ${area}`, `transform-box: ${area}`, 'transform="rotate(90)" transform-origin="75% 50%"');
  drawing(`svg parts ${area}`, `transform-box: ${area}; rotate: 90deg; transform-origin: center; translate: 10% 20%`);
  drawing(`svg motion ${area}`, `transform-box: ${area}; offset-path: path('M100 40v100'); offset-distance: 50%; offset-anchor: 25% 25%`);
}
drawing('svg along a shape', 'offset-path: url(#way); offset-distance: 150px; offset-rotate: 0deg');
drawing('svg invalid origin', '', 'transform="rotate(90 100 100)" transform-origin="top 50%"');
// Boxes that depend on boxes inside of them.
const turning = (area, body, id = '') => `<g ${id} style="transform-box: ${area}; transform-origin: center; transform: rotate(3deg)">${body}</g>`;
for (const area of ['fill-box', 'stroke-box']) {
  const rect = '<rect class="s" x="100" y="100" width="50" height="50" fill="green" stroke="blue" stroke-width="4"/>';
  let nested = rect;
  for (let i = 0; i < 38; i++) nested = turning(area, nested);
  cases.push([`nested ${area}`, page('', `<svg width="300" height="300">${nested}</svg>`)]);
  cases.push([`${area} used inside itself`, page('', `<svg width="300" height="300">${turning(area, rect + '<use href="#a"/>', 'id="a"')}</svg>`)]);
}
cases.push(['uses inside each other', page('', `<svg width="300" height="300">
  <g id="a"><rect class="s" width="20" height="20" fill="none"/><use href="#b" x="5"/><use href="#b" y="5"/></g>
  <g id="b" transform="translate(40)"><rect class="s" width="20" height="20" fill="none"/><use href="#a" x="5"/><use href="#a" y="5"/></g></svg>`)]);

const boxes = `[...document.querySelectorAll('.m, .s')].map(e => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; })`;
const close = (a, b) => Array.isArray(b) ? a.length === b.length && b.every((x, i) => close(a[i], x)) : Math.abs(a - b) <= 1 / 16;
const different = [];
let count = 0;
for await (const { label, got, want, actual, expected } of
  capturePairs(cases, { width: 800, height: 400 }, boxes, process.env.RUNTIME, { experimental: true })) {
  count++;
  if (!close(got, want)) different.push({ label, got, want });
  else if (!actual.equals(expected)) {
    // Edges that end between two pixels blend their colours differently.
    const pixels = pixelDiff(actual, expected, 800);
    if (pixels.maxDelta > 80) different.push({ label, ...pixels });
  }
}
console.log(`${count - different.length}/${cases.length} motion paths match Chromium`);
assert.equal(count, cases.length);
assert.deepEqual(different, []);
