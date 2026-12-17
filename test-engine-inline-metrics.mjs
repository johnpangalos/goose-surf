import assert from 'node:assert/strict';
import { capturePairs } from './tools/compare-layout.mjs';

// Compare CSS geometry independently of platform control painting and
// glyph rasterization. A short line can have negative half-leading.
const cases = [];
for (const height of ['normal', '0', '10px', '30px', '1.75']) {
  let inputs = '';
  for (const type of ['button', 'submit', 'reset']) {
    for (const value of ['', 'Text']) {
      for (const style of ['', 'border:0;padding:0', 'background:white', 'appearance:none']) {
        inputs += `<input type="${type}" value="${value}" style="${style}">`;
      }
    }
  }
  cases.push([`button line-height ${height}`, `<!doctype html>
    <style>input {display:block; line-height:${height}}</style>${inputs}`]);
}
for (const height of [10, 30, 60]) {
  for (const size of [15, 30]) {
    const lines = ['top','bottom','middle','text-top','text-bottom','baseline'].map(align =>
      `<div><span style="font-size:${size}px;vertical-align:${align}">X</span><span>X</span></div>`);
    cases.push([`inline ${size}px on ${height}px lines`, `<!doctype html>
      <style>div {font:30px/${height}px Arial}</style>${lines.join('')}`]);
  }
}
// Font sizes that round in opposite directions at 1/64 CSS pixel.
// A styled button and a block of text use the same strut.
for (const size of [13.33333, 13.51, 16.7]) {
  const rows = [1, 1.2, 1.5, 1.75, 2, 3].map(height =>
    `<input type="button" style="line-height:${height}"><div style="line-height:${height}">X</div>`);
  cases.push([`fractional font size ${size}px`, `<!doctype html>
    <style>input, div {display:block; font-size:${size}px; border:0; padding:0}</style>${rows.join('')}`]);
}
const measure = `Array.from(document.querySelectorAll('input,div,span'), el => {
  const box = el.getBoundingClientRect();
  return [box.top,box.height];
})`;
const failures = [];
for await (const {label, got, want} of capturePairs(cases, {width:320,height:800}, measure)) {
  try { assert.deepEqual(got, want, label); }
  catch (error) { failures.push(error); }
}
if (failures.length) throw new AggregateError(failures, 'Inline geometry differs from Chromium');
console.log(`${cases.length} button and inline geometry comparisons match Chromium`);
