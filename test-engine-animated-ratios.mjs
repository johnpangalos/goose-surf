import assert from 'node:assert/strict';
import { capturePairs, pixelDiff } from './tools/compare-layout.mjs';

// Seek a paused animation to isolate used sizes from frame scheduling.
// Include a range of widths so small errors in a ratio can cross a layout unit.
const widths = [36, 75, 100, 254, 777, 1023, 1457, 2000];
const cases = widths.map(width => [width, `<!doctype html>
  <style>body{margin:0}div{width:${width}px;background:green}</style><div></div>`]);
const sample = `(() => {
  const box = document.querySelector('div');
  const animation = box.animate([{aspectRatio:'1 / 1'}, {aspectRatio:'4 / 1'}],
    {duration:1000, fill:'both'});
  animation.pause();
  const values = [];
  for (let time = 0; time <= 1000; time++) {
    animation.currentTime = time;
    values.push([box.getBoundingClientRect().height, getComputedStyle(box).aspectRatio]);
  }
  animation.currentTime = 750;
  return values;
})()`;
let count = 0;
const viewport = {width:300, height:280};
for await (const {label, got, want, actual, expected} of capturePairs(cases, viewport, sample)) {
  assert.equal(got.length, 1001);
  assert.equal(want.length, got.length);
  for (let t = 0; t < got.length; t++) {
    assert.deepEqual(got[t], want[t], `width ${label}px at ${t}ms, Goose ${got[t]}, Chromium ${want[t]}`);
    count++;
  }
  if (!actual.equals(expected)) assert.fail(JSON.stringify({width:label, ...pixelDiff(actual, expected, viewport.width)}));
}
assert.equal(count, widths.length * 1001);
console.log(`${count} animated heights and computed ratios match Chromium, with ${cases.length} exact captures`);
