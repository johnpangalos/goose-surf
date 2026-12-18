import assert from 'node:assert/strict';
import { capturePairs, pixelDiff } from '../tools/compare-layout.mjs';

// A text run ends at the next atomic inline. Measure both the
// unwrapped width and the new origin after a line break. The WPT
// client leaves the default monospace face unchanged on both sides.
const runs = [];
const spaces = new Set();
for (const font of ['monospace', '"Liberation Mono"', 'Arial', 'serif']) {
  for (const size of [10, 13, 16, 21]) {
    for (const text of [' ', ' A ', 'a', 'ABC', ' W W ']) {
      const row = Array(7).fill('<i></i>').join(text);
      const label = `${font} at ${size}px with ${JSON.stringify(text)}`;
      if (text === ' ') spaces.add(label);
      runs.push([label, `<!doctype html><style>
        body {margin:0; font:${size}px/1 ${font}}
        main {width:max-content}
        div {width:180px}
        i {display:inline-block; width:7px; height:8px; background:green}
      </style><main>${row}</main><div>${row}</div>`]);
    }
  }
}
const rects = `Array.from(document.querySelectorAll('main,div,i'), el => {
  const box = el.getBoundingClientRect();
  return [box.x, box.y, box.width, box.height];
})`;
const failures = [];
let matched = 0, identical = 0;
const viewport = {width:480, height:240};
for await (const {label, got, want, actual, expected} of
    capturePairs(runs, viewport, rects, process.env.RUNTIME, {wptClient:true})) {
  // Report glyph rasterization separately. Runs with only spaces
  // have no text ink, so their screenshots should match exactly.
  const diff = pixelDiff(actual, expected, viewport.width);
  if (!diff.differentPixels) identical++;
  try {
    assert.equal(want.length, 16, label);
    assert.deepEqual(got, want, label);
    matched++;
    if (spaces.has(label)) assert.equal(diff.differentPixels, 0, label);
  } catch (error) { failures.push(error); }
}
console.log(`${matched}/${runs.length} layouts and ${identical}/${runs.length} images match Chromium`);
if (failures.length) throw new AggregateError(failures, 'Atomic inline comparisons failed');
assert.equal(matched, runs.length);
