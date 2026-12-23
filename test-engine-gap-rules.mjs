import assert from 'node:assert/strict';
import { capturePairs, pixelDiff } from './tools/compare-layout.mjs';

// Rules drawn in the gaps of grids, flex containers and columns, columns that
// go on in further rows, and lines that follow the shape of a float.
const cases = [];
const page = (style, body) => `<!doctype html><style>
  body { margin: 0 }
  main { margin: 20px; width: 340px; background: #eee; font: 20px/20px monospace }
  main > * { background: silver }
  ${style}</style><main>${body}</main>`;
const items = (n, style = '') => `<div style="height:40px;${style}"></div>`.repeat(n);

const rules = 'column-rule: 4px solid blue; row-rule: 6px solid green;';
for (const direction of ['ltr', 'rtl']) {
  for (const extra of ['', 'column-rule-break: none; row-rule-break: none', 'rule-break: intersection',
    'rule-overlap: column-over-row; rule-break: none', 'column-rule-inset: 5px; row-rule-inset: -4px',
    'column-rule-color: red, blue; row-rule-width: 2px, 8px', 'row-rule-style: double']) {
    cases.push([`grid ${direction} ${extra}`, page(`main { display: grid; gap: 20px;
      grid-template-columns: repeat(3, 100px); direction: ${direction}; ${rules} ${extra} }
      main > :nth-child(2) { grid-column: span 2 }`, items(7))]);
    cases.push([`flex ${direction} ${extra}`, page(`main { display: flex; flex-wrap: wrap; gap: 20px;
      direction: ${direction}; ${rules} ${extra} } main > * { width: 90px }
      main > :nth-child(4) { width: 160px }`, items(7))]);
  }
}
for (const side of ['start', 'end']) {
  cases.push([`grid joined ${side}`, page(`main { display: grid; grid-template-columns: repeat(3, 90px); gap: 20px; ${rules}
    column-rule-width: 10px, 2px; row-rule-break: intersection; row-rule-inset-junction-${side}: overlap-join }`, items(9))]);
}
for (const flow of ['row-reverse', 'column', 'column-reverse']) {
  cases.push([`flex ${flow}`, page(`main { display: flex; flex-flow: ${flow} wrap; gap: 20px;
    height: 160px; ${rules} } main > * { width: 90px }`, items(7))]);
}
for (const wrap of ['wrap', 'nowrap']) {
  for (const fill of ['auto', 'balance']) {
    cases.push([`columns ${wrap} ${fill}`, page(`main { columns: 3; column-gap: 20px; row-gap: 20px;
      column-height: 80px; column-wrap: ${wrap}; column-fill: ${fill}; ${rules} }`, items(9))]);
  }
}
for (const show of ['', 'normal', 'all', 'around', 'between']) {
  cases.push([`few columns ${show}`, page(`main { columns: 3; column-gap: 20px; height: 80px; column-fill: auto;
    ${rules} ${show && `column-rule-visibility-items: ${show}`} }`, items(1))]);
}
for (const side of ['left', 'right']) {
  for (const shape of ['circle(50%)', 'ellipse(40% 30%)', 'inset(20px 10px)',
    'polygon(0 0, 100% 0, 50% 100%, 0 100%)', 'margin-box']) {
    cases.push([`shape ${side} ${shape}`, page(`main { background: none }
      main > i { float: ${side}; width: 120px; height: 120px; margin: 10px; shape-outside: ${shape} }
      main > b { display: inline-block; width: 60px; height: 20px; vertical-align: top }`,
      '<i></i>' + '<b></b> '.repeat(20))]);
  }
}

const boxes = `[...document.querySelectorAll('main, main > *')].map(e => [...e.getClientRects()].map(r => [r.x, r.y, r.width, r.height]))`;
// Text positions may differ by a few of the 64ths that layout counts in.
const close = (a, b) => Array.isArray(b) ? a.length === b.length && b.every((x, i) => close(a[i], x)) : Math.abs(a - b) <= 1 / 8;
const different = [];
let count = 0;
for await (const { label, got, want, actual, expected } of
  capturePairs(cases, { width: 800, height: 400 }, boxes, process.env.RUNTIME, { experimental: true })) {
  count++;
  if (!close(got, want)) different.push({ label, got, want });
  else if (!actual.equals(expected)) different.push({ label, ...pixelDiff(actual, expected, 800) });
}
console.log(`${count - different.length}/${cases.length} gap rule, wrapped column and float shape layouts match Chromium`);
assert.equal(count, cases.length);
assert.deepEqual(different, []);
