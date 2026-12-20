import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { capturePairs } from '../tools/compare-layout.mjs';

// A reference can pass if both pages omit the decoration. Compare the
// red stripe directly, with white glyphs painting over it.
const root = process.env.WPT_SRC ?? join(homedir(), '.cache/kitesurf-wpt/src');
const font = (await readFile(join(root, 'fonts/Ahem.ttf'))).toString('base64');
const modes = ['horizontal-tb', 'vertical-rl', 'vertical-lr', 'sideways-rl', 'sideways-lr'];
const cases = [];
for (const mode of modes) for (const family of ['Square', 'serif']) {
  for (const offset of ['auto','0px','3px']) for (const thickness of [2,8,30]) {
    const label = [mode, family, offset, thickness].join('/');
    cases.push([label, `<!doctype html><style>
      @font-face { font-family: Square; src: url(data:font/ttf;base64,${font}) }
      body { margin: 40px }
      main { width:80px; height:80px; color:white; font:20px/2 ${family};
             writing-mode:${mode}; text-decoration:underline red;
             text-decoration-thickness:${thickness}px; text-decoration-skip-ink:none;
             text-underline-offset:${offset} }
    </style><main>XX X</main>`]);
  }
}
const viewport = {width:170, height:170};
function stripe(image, horizontal) {
  const mask = [];
  let start = Infinity, end = -Infinity;
  for (let i=0; i<image.length; i+=3) {
    if (image[i+1] >= 128) continue;
    const cross = horizontal ? Math.floor(i/3 / viewport.width) : i/3 % viewport.width;
    start = Math.min(start, cross);
    end = Math.max(end, cross);
    mask.push(i/3);
  }
  return {bounds:[start,end], mask};
}
let square = 0, serif = 0, sameMask = 0;
for await (const {label, actual, expected} of capturePairs(cases, viewport, '0', process.env.RUNTIME)) {
  const horizontal = label.startsWith('horizontal');
  const a = stripe(actual, horizontal), b = stripe(expected, horizontal);
  assert(b.mask.length, label);
  assert.deepEqual(a.bounds, b.bounds, label);
  if (label.includes('/Square/')) {
    assert.deepEqual(a.mask,b.mask,label);
    square++;
  } else {
    // The advance of the generic serif face can differ. Keep the full
    // mask result visible separately from position and thickness.
    if (a.mask.length===b.mask.length && a.mask.every((v,i)=>v===b.mask[i])) sameMask++;
    serif++;
  }
}
console.log(`${square} Ahem ink masks, ${serif} serif stripe positions and thicknesses matched Chromium`);
console.log(`${sameMask}/${serif} serif masks matched including text advance`);
