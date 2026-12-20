import assert from 'node:assert/strict';
import { capturePairs, pixelDiff } from './tools/compare-layout.mjs';

// Change direction and inline size on the same containing block. Sample
// the in-flow boxes as well as the absolute child between them, then
// compare the result with an independently parsed final document.
const cases = [];
for (const mode of ['vertical-lr','vertical-rl']) {
  for (const direction of ['ltr','rtl']) {
    for (const size of [96,120,144]) {
      for (const padding of [0,8]) {
        for (const offset of [0,4]) {
          const label = [mode,direction,size,padding,offset].join(' ');
          for (const edit of [true,false]) {
            cases.push([label, `<!doctype html><style>
              body { margin:0 }
              main { width:200px; padding:${padding}px; position:relative;
                writing-mode:${mode}; background:orange }
              article { width:40px; height:35px; margin:2px 6px; background:navy }
              aside { width:10px; height:8px; position:absolute;
                margin:${offset}px; background:lime }
            </style>
            <main data-size="${size}" data-dir="${direction}"
              style="height:${edit ? 80 : size}px;direction:${edit ? (direction === 'rtl' ? 'ltr' : 'rtl') : direction}">
              <article></article><aside></aside><article></article>
            </main>`]);
          }
        }
      }
    }
  }
}
const inspect = `(() => {
  const main = document.querySelector('main');
  const read = () => [...main.children].map(e => {
    const r = e.getBoundingClientRect();
    return [r.x,r.y,r.width,r.height,document.elementFromPoint(r.x+r.width/2,r.y+r.height/2) === e];
  });
  const before = read();
  if (main.style.height === '80px') {
    main.style.height = main.getAttribute('data-size') + 'px';
    main.style.direction = main.getAttribute('data-dir');
  }
  return [before,read()];
})()`;
const viewport = {width:240,height:180};
let changed, count = 0;
for await (const current of capturePairs(cases, viewport, inspect, process.env.RUNTIME)) {
  if (!changed) {
    changed = current;
    continue;
  }
  const {label,got,want,actual,expected} = changed;
  assert.deepEqual(got, want, label);
  assert.notDeepEqual(got[0], got[1], label);
  assert.deepEqual(got[1], current.got[1], label);
  assert.deepEqual(want[1], current.want[1], label);
  assert(got[1].every(r => r[4]), label);
  assert.equal(pixelDiff(actual, expected, viewport.width).differentPixels, 0, label);
  assert(actual.equals(current.actual) && expected.equals(current.expected), label);
  count += got[1].length;
  changed = null;
}
assert.equal(count, 144);
console.log(`${count} vertical positions, hit targets and edited images match Chromium and fresh layout`);
