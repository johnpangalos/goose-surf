import assert from 'node:assert/strict';
import { capturePairs, pixelDiff } from './tools/compare-layout.mjs';

// A positioned box may start before the column containing its parent.
// Distinguish the start of the box from fragmentation of its descendants.
const cases = [];
for (const direction of ['ltr', 'rtl']) {
  for (const contain of ['none', 'size']) {
    for (const [lead, top] of [[20, -50], [120, -20], [120, -50], [220, -150], [220, -250]]) {
      cases.push([`${direction} ${contain} lead=${lead} top=${top}`, `<!doctype html>
        <style>
          body { margin: 0 }
          main { margin: 40px; columns: 3; column-gap: 12px; column-fill: auto;
                 width: 174px; height: 100px; direction: ${direction} }
          header { height: ${lead}px }
          section { position: relative; height: 45px; background: orange }
          div { position: absolute; top: ${top}px; width: 100%; height: 24px;
                background: green; contain: ${contain} }
        </style>
        <main><header></header><section><div></div></section></main>`]);
    }
  }
}
const viewport = {width: 260, height: 200};
const measure = `[...document.querySelectorAll('section,div')].map(e => {
  const {x,y,width,height} = e.getBoundingClientRect();
  return [x,y,width,height,document.elementFromPoint(x+5,y+5)?.localName];
})`;
let seen = 0;
const failures = [];
for await (const {label, got, want, actual, expected} of capturePairs(cases, viewport, measure, process.env.RUNTIME)) {
  seen++;
  const diff = pixelDiff(actual, expected, viewport.width);
  if (JSON.stringify(got) !== JSON.stringify(want) || diff.differentPixels) {
    failures.push({label, got, want, pixels: diff.differentPixels});
  }
}
assert.equal(seen, cases.length);
assert.equal(failures.length, 0, JSON.stringify(failures, null, 2));
console.log(`${seen} positioned column origins, hit targets and images match Chromium`);
