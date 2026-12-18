import assert from 'node:assert/strict';
import { capturePairs, pixelDiff } from '../tools/compare-layout.mjs';

// Each document goes through the host, including the PNG relay from a
// child frame. No external resources are needed for either browser.
const cases = [];
const svg = 'data:image/svg+xml,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="16"><rect width="32" height="16" fill="green"/></svg>');
const add = (name, body) => cases.push([name, '<!doctype html><style>body{margin:0;background:#fbc}</style>' + body]);
for (const element of ['img', 'canvas']) {
  for (const size of ['width:84px', 'height:48px']) {
    for (const ratio of ['auto 1/1', '1/1', '2/1']) {
      for (const sizing of ['border-box', 'content-box']) {
        for (const mode of ['horizontal-tb', 'vertical-lr']) {
          const style = `display:block;${size};aspect-ratio:${ratio};box-sizing:${sizing};writing-mode:${mode};
            padding:2px 6px;border:2px solid #123;background:#fb3`;
          add([element, size, ratio, sizing, mode].join(' '), element === 'img' ?
            `<img style="${style}" src="${svg}">` :
            `<canvas style="${style}" width="32" height="16"></canvas>`);
        }
      }
    }
  }
}
for (const width of ['max-content', '120px']) {
  for (const limit of ['height:0;min-height:max-content', 'height:200px;max-height:min-content']) {
    add(width + ' ' + limit, `<canvas width="96" height="48"
      style="display:block;width:${width};${limit};aspect-ratio:1;background:green"></canvas>`);
  }
}
// A row whose height depends on a canvas must not feed that height back
// into the column minimum when both dimensions are percentages.
for (const width of ['50%', '100%', '150%', '200%']) {
  add('grid canvas ' + width, `<div style="display:grid;width:60px">
    <canvas width="200" height="200" style="background:green;width:${width};height:100%"></canvas></div>`);
}
for (const fill of ['transparent', '#0a7']) {
  for (const child of ['', '<style>body{margin:0}div{width:24px;height:24px;background:#357}</style><div></div>']) {
    add('iframe ' + fill + (child ? ' partial' : ' empty'),
      `<iframe style="display:block;width:120px;aspect-ratio:2;border:0;background:${fill}" srcdoc="${child}"></iframe>`);
  }
}
const measure = '[...document.querySelectorAll("body *")].map(e=>[e.offsetLeft,e.offsetTop,e.offsetWidth,e.offsetHeight])';
const errors = [];
for await (const {label, got, want, actual, expected} of
    capturePairs(cases, {width:160, height:140}, measure, process.env.RUNTIME, {wptClient:true})) {
  const diff = pixelDiff(actual, expected, 160);
  if (diff.differentPixels || JSON.stringify(got) !== JSON.stringify(want)) errors.push({label, got, want, diff});
}
assert.equal(errors.length, 0, JSON.stringify(errors));
console.log(cases.length + ' replaced-element layouts match Chromium in geometry and pixels');
