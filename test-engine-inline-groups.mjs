import assert from 'node:assert/strict';
import { capturePairs, pixelDiff } from './tools/compare-layout.mjs';

const cases = [];
for (const align of ['top', 'bottom']) {
  const opposite = align === 'top' ? 'bottom' : 'top';
  const page = (body, sibling = '') => `<!doctype html><style>
    body { margin:0 } div { font:16px/normal Arial } .root { vertical-align:${align} }
    .tall { font-size:80px } .other { vertical-align:${opposite}; font-size:40px }
  </style><div><span class="root">${body}</span>${sibling}</div>`;
  for (const size of [32, 80]) {
    for (const neighbor of [16, 30, 90]) {
      cases.push([`${align} ${size} next to ${neighbor}`, page(
        `<span style="font-size:${size}px">A</span> x`, `<span style="font-size:${neighbor}px">X</span>`)]);
    }
  }
  for (const [label, body] of [
    ['nested', '<span class="tall">A</span><span class="other">B</span> x'],
    ['shifted', '<span style="vertical-align:12px"><span class="tall">A</span></span> x'],
    ['continued', '<span class="tall">A</span> x<br>y<br><span class="tall">B</span>'],
    ['atomic', '<span style="display:inline-block;width:10px;height:60px"></span> x'],
    ['bidirectional', '<span class="tall" dir="rtl">A</span> x'],
  ]) cases.push([align + ' ' + label, page(body)]);
}
for (const side of ['left', 'right']) {
  for (const margin of [0, 30, 40]) {
    cases.push([`trimmed float ${side} ${margin}`, `<!doctype html><style>
      body {margin:0} div {position:absolute;width:100px;text-box-trim:trim-both;font:20px/80px Arial}
      section {width:20px;height:20px;background:green}
    </style><div><section style="float:${side};margin-top:${margin}px"></section>xxxx<br>
      xxxx<br><section style="float:right;margin-top:-20px"></section></div>`]);
  }
}
for (const style of ['', 'position:relative', 'float:left', 'opacity:0.8', 'position:absolute', 'transform:translateX(1px)']) {
  cases.push(['outline ' + (style || 'static'), `<!doctype html><style>
    body {margin:20px} div {width:80px;outline:2px solid orange}
    section {margin:-10px;height:40px;border:10px solid white;width:80px;${style}}
  </style><div><section></section></div>`]);
}
const geometry = `Array.from(document.querySelectorAll('div,section,span'), el =>
  Array.from(el.getClientRects(), r => [r.y, r.height]))`;
// Require exact line and fragment geometry. Compare all pixels for
// outline stacking, and report text raster differences separately.
const failures = [];
let textPixels = 0;
for await (const {label, got, want, actual, expected} of
    capturePairs(cases, {width:320,height:260}, geometry, process.env.RUNTIME)) {
  const diff = pixelDiff(actual, expected, 320);
  const outline = label.startsWith('outline');
  if (!outline) textPixels += diff.differentPixels;
  try {
    assert.deepEqual(got, want, label);
    if (outline) assert.equal(diff.differentPixels, 0, label + ' ' + JSON.stringify(diff));
  } catch (error) { failures.push(error); }
}
console.log(`${cases.length - failures.length}/${cases.length} inline and outline checks match Chromium, ${textPixels} differing pixels on text pages`);
if (failures.length) throw new AggregateError(failures, 'Inline layout or outline stacking differs');
