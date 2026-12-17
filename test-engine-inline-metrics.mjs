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
// Moving an inline edge by one layout unit can change the next span's
// width without changing any painted pixels. Compare every adjacent pair
// with the same fonts in both engines, including unstyled boundaries.
for (const font of ['serif', 'Arial', '"Liberation Mono"']) {
  const page = rows => `<!doctype html><style>
    body {margin:0; font:16px/22px ${font}}
    div {width:max-content}
  </style>${rows.join('')}`;
  for (const style of ['font-weight:bold', 'font-style:italic', 'color:red', 'font-family:Arial', 'font-size:17px']) {
    const prefixes = ['Test passes if there is a filled green square and ', 'A ', 'A', 'To',
      'Then ', 'mg ', '...', 'W ', 'four ', 'test ', 'xx ', 'ff', 'ii'];
    cases.push([`text runs ${font} ${style}`, page(prefixes.map(text =>
      `<div data-run>${text}<span style="${style}">no red</span><span>!</span></div>`))]);
  }
  for (const style of ['', 'color:red', 'font-weight:bold', 'font-style:italic']) {
    const parts = ['I', 'A', 'T', 'lo', 'x', 'ii', 'xy', 'ri', 'fi', 'V', 'o', 'iii', 'ff'];
    cases.push([`adjacent runs ${font} ${style}`, page(parts.map(text =>
      `<div data-run>${text}<span style="${style}">${text}</span><span>${text}</span><span>!</span></div>`))]);
  }
}
const measure = `Array.from(document.querySelectorAll('input,div,span'), el => {
  const box = el.getBoundingClientRect();
  if (el.closest('[data-run]')) return [box.x,box.width,box.top,box.height];
  return [box.top,box.height];
})`;
const failures = [];
for await (const {label, got, want} of capturePairs(cases, {width:320,height:800}, measure)) {
  try { assert.deepEqual(got, want, label); }
  catch (error) { failures.push(error); }
}
if (failures.length) throw new AggregateError(failures, 'Inline geometry differs from Chromium');
console.log(`${cases.length} button and inline geometry comparisons match Chromium`);
