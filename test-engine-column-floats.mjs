import assert from 'node:assert/strict';
import { capturePairs, pixelDiff } from './tools/compare-layout.mjs';

const cases = [];
function add(label, content, css='height:100px;column-fill:auto') {
  cases.push([label,`<!doctype html><style>
    body{margin:0}main{width:240px;columns:4;gap:0;line-height:20px;orphans:1;widows:1;background:#ddd;${css}}
  </style><main>${content}</main>`]);
}
for (const side of ['left','right']) {
  add('cloned edge '+side,`<section style="display:flow-root;box-decoration-break:clone;border:10px solid #48f">
      <div style="float:${side};width:100%;height:100px;contain:size;background:#416"></div></section>`);
  for (const height of [70,100]) {
    add(`parallel ${side} ${height}`,`<div style="height:50px;background:#48f"></div>
      <section style="height:100px;background:#0b8">
        <div style="float:${side};break-inside:avoid;width:40px;height:${height}px;background:#416"></div>
      </section>`);
  }
  for (const height of [50,100,150,250]) for (const dir of ['ltr','rtl']) {
    add(`deferred ${side} ${height} ${dir}`,`
      <div style="background:#fcc;height:70px"></div>
      <div style="float:${side};width:100%;height:${height}px;background:#416;break-inside:avoid"></div>
      <section style="display:flow-root;width:100%;height:${320-height}px;background:#0b8"></section>
      <div style="height:10px;background:#48f"></div>`,`height:100px;column-fill:auto;direction:${dir}`);
  }
  for (const lead of ['', '&nbsp;', '<div style="margin-bottom:-30px"></div>', '<div style="margin-bottom:-50px"></div>']) {
    const float = `<div style="float:${side};width:100%;contain:size;height:20px;margin:40px 0 70px;background:#416"></div>`;
    add(`balance ${side} ${lead}`,lead + (lead ? float : '<span>'+float+'</span>'),'');
  }
}
for (const overflow of ['scroll','auto','hidden','clip','visible']) {
  add('overflow '+overflow,`<section style="overflow:${overflow};background:#416"><div style="height:140px"></div></section>`);
}
for (const mode of ['horizontal-tb','vertical-rl','vertical-lr']) {
  add(mode,`<div style="block-size:60px;background:#48f"></div>
      <section style="block-size:0;contain:size"><div style="block-size:40px;background:#416"></div></section>
      <div style="block-size:100px;contain:size;background:#0b8"></div>`,
      `writing-mode:${mode};inline-size:240px;block-size:60px;column-fill:auto`);
}
const geometry = `Array.from(document.querySelectorAll('main,section,div'), el =>
  Array.from(el.getClientRects(), r => [r.x,r.y,r.width,r.height]))`;
const failures = [];
let pixels = 0;
for await (const {label, got, want, actual, expected} of
    capturePairs(cases, {width:400,height:260}, geometry, process.env.RUNTIME)) {
  const diff = pixelDiff(actual,expected,400);
  pixels += diff.differentPixels;
  try {
    assert.deepEqual(got, want, label);
    assert.equal(diff.differentPixels, 0, label + ' ' + JSON.stringify(diff));
  } catch (error) { failures.push(error); }
}
console.log(`${cases.length - failures.length}/${cases.length} column layouts match Chromium, ${pixels} pixels differ`);
if (failures.length) throw new AggregateError(failures,'Column fragments differ from Chromium');
