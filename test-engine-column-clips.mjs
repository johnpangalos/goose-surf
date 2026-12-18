import assert from 'node:assert/strict';
import { capturePairs, pixelDiff } from './tools/compare-layout.mjs';

// Compare painting and scroll extents on either side of a one-axis clip.
// An absolute child can keep generating columns after its parent ends.
const fixtures = [];
for (const axis of ['x', 'y']) {
  for (const kind of ['flow', 'absolute', 'contained']) {
    for (const nested of [false, true]) {
      for (const columns of [false, true]) {
        const label = [axis, kind, nested ? 'nested' : 'direct', columns ? 'columns' : 'plain'].join(' ');
        const style = kind === 'absolute' ? 'position:absolute' : kind === 'contained' ? 'contain:size' : '';
        fixtures.push([label, `<!doctype html>
          <style>
            body {margin:0}
            article {width:128px;height:128px;overflow:auto}
            main {width:128px;height:80px;${columns ? 'columns:2;column-fill:auto' : ''}}
            section {position:relative;width:60px;height:60px;background:orange;overflow-${axis}:clip}
            div {width:220px;height:240px;background:green;${style}}
          </style>
          <article><main><section>${nested ? '<aside><div></div></aside>' : '<div></div>'}</section></main></article>`]);
      }
    }
  }
}

const geometry = `[...document.querySelectorAll('article,main,section,div')].map(e => [
  e.scrollWidth, e.scrollHeight, ...[...e.getClientRects()].map(r => [r.x,r.y,r.width,r.height])
])`;
async function compare(cases, viewport, expression) {
  let matches = 0;
  for await (const { label, got, want, actual, expected } of
      capturePairs(cases, viewport, expression, process.env.RUNTIME, { wptClient: true })) {
    const diff = pixelDiff(actual, expected, viewport.width);
    assert.deepEqual(got, want, label);
    assert.equal(diff.differentPixels, 0, label + ' ' + JSON.stringify(diff));
    matches++;
  }
  assert.equal(matches, cases.length);
  return matches;
}
const axes = await compare(fixtures, { width: 240, height: 240 }, geometry);

// Vary how many columns contain the parent and how much of each
// gutter it covers. Probe the entire row, including narrow gaps.
const continuations = [];
for (const width of [30, 60, 90]) {
  for (const left of [0, 5]) {
    for (const height of [0, 60, 120, 240]) {
      continuations.push([`${width}x${height} at ${left}`, `<!doctype html>
        <style>
          body {margin:0}
          main {width:128px;height:80px;columns:2;column-fill:auto}
          section {position:relative;width:${width}px;height:${height}px;margin-left:${left}px;overflow-x:clip}
          div {width:220px;height:240px;background:green;position:absolute}
        </style>
        <main><section><div></div></section></main>`]);
    }
  }
}
const hits = `Array.from({ length: 250 }, (_, x) => document.elementFromPoint(x,15)?.localName === 'div' ? 'x' : '-').join('')`;
const pieces = await compare(continuations, { width: 400, height: 280 }, `[${geometry},${hits}]`);
console.log(`${axes + pieces}/${fixtures.length + continuations.length} one-axis clip layouts match Chromium, including ${250 * pieces} hit tests`);
