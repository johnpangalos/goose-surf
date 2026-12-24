import assert from 'node:assert/strict';
import { capturePairs, pixelDiff } from './tools/compare-layout.mjs';

// box-decoration-break: clone repeats borders, padding, shadows and outlines
// in each column, and the contents get what room is left.
const clone = 'box-decoration-break:clone;';
const block = (height, more = '') => `<i style="height:${height}px;${more}"></i>`;
const bodies = {
  'borders': `<section style="${clone}border:6px solid">${block(230)}</section>`,
  'different borders': `<section style="${clone}border:solid;border-width:14px 2px 5px;padding:3px 0 7px">${block(170)}</section>`,
  'no contents': `<section style="${clone}border:6px solid;height:200px"></section>`,
  'border box': `<section style="${clone}border:6px solid;height:200px;box-sizing:border-box"></section><section>${block(20)}</section>`,
  'one in another': `<section style="${clone}border:6px solid"><div style="${clone}padding:5px 5px 9px">${block(170)}</div></section>`,
  'inside a plain box': `<section style="border:4px solid teal"><div style="${clone}border:6px solid;margin:7px 0">${block(150)}</div>${block(20)}</section>`,
  'whole contents': `<section style="${clone}border:6px solid">${block(50, 'contain:size;')}${block(50, 'contain:size;')}${block(50, 'contain:size;')}</section>`,
  'no room for the first border': `${block(94)}<section style="${clone}border:8px solid">${block(20)}</section>`,
  'forced break': `<section style="${clone}border:6px solid">${block(30)}${block(40, 'break-before:column;')}</section>`,
  'float past the end': `<section style="${clone}border:solid;border-width:12px 0;height:100px"><i style="float:left;width:30px;height:230px"></i></section>`,
  'flex column': `<section style="${clone}border:6px solid;display:flex;flex-flow:column">${block(60)}${block(120)}</section>`,
  'flex of a set height': `<section style="${clone}border:6px solid;display:flex;height:230px">${block(230, 'width:9px;')}</section>`,
  'empty grid': `<section style="${clone}border:6px solid;display:grid;height:200px"></section>`,
  'grid rows': `<section style="${clone}border:6px solid;display:grid">${block(150)}${block(90)}</section>`,
  'shadow and outline': `<section style="${clone}height:180px;box-shadow:0 0 0 3px teal;outline:2px solid navy"></section>`,
  'plain grid rows': `<section style="display:grid">${block(150)}${block(120)}</section>`,
  'plain grid rows with a break inside': `<section style="display:grid"><div>${block(20)}${block(20, 'break-after:column;')}</div>${block(40)}</section>`,
  'border boxes in a row': `<section style="${clone}border:3px solid;padding:2px;box-sizing:border-box;height:150px"></section>`.repeat(4),
  'border boxes in a row, in another': `<section style="${clone}border:3px solid">${`<div style="${clone}border:3px solid;box-sizing:border-box;height:130px"></div>`.repeat(3)}</section>`,
  'short border boxes in a row': `<section style="${clone}border:3px solid;padding:2px;box-sizing:border-box;height:60px"><b></b></section>`.repeat(5),
  'room after the contents': `<section style="border:3px solid;box-sizing:border-box;height:60px"><b></b></section>`.repeat(5),
  'no room for a line': `<section style="${clone}border:20px solid"><div style="${clone}border:solid;border-width:25px 0"><b></b> <b></b> <b></b></div></section>`,
  'relative percentage in a split box': `<section><i style="position:relative;left:50%;width:20px;height:150px"></i></section>`,
};
const cases = [];
for (const [name, body] of Object.entries(bodies)) {
  for (const direction of ['ltr', 'rtl']) {
    cases.push([`${name} ${direction}`, `<!doctype html>
      <style>
        body { margin: 0 }
        main { margin: 10px; columns: 4; column-gap: 12px; column-fill: auto;
               width: 236px; height: 100px; direction: ${direction} }
        section { background: orange }
        div { background: khaki }
        i { display: block; background: green }
        b { display: inline-block; vertical-align: top; width: 9px; height: 12px; background: navy }
        section:has(b) { font: 0/0 serif }
      </style>
      <main>${body}</main>`]);
  }
}
for (const mode of ['vertical-rl', 'vertical-lr']) {
  for (const name of ['borders', 'different borders', 'one in another', 'shadow and outline']) {
    const body = bodies[name].replaceAll('height:', 'block-size:');
    cases.push([`${name} ${mode}`, `<!doctype html>
      <style>
        body { margin: 0 }
        main { writing-mode: ${mode}; margin: 10px; columns: 3; column-gap: 12px; column-fill: auto;
               width: 100px; height: 140px }
        section { background: orange }
        div { background: khaki }
        i { display: block; background: green }
      </style>
      <main>${body}</main>`]);
  }
}
const viewport = {width: 280, height: 160};
const measure = `[...document.querySelectorAll('section,div,i')].map(e =>
  [...e.getClientRects()].map(({x,y,width,height}) => [x,y,width,height]))`;
let seen = 0;
const failures = [];
for await (const {label, got, want, actual, expected} of capturePairs(cases, viewport, measure, process.env.RUNTIME)) {
  seen++;
  const diff = pixelDiff(actual, expected, viewport.width);
  if (JSON.stringify(got) !== JSON.stringify(want) || diff.differentPixels) {
    failures.push({label, got, want, pixels: diff.differentPixels});
  }
}
assert.equal(seen, cases.length);
assert.equal(failures.length, 0, JSON.stringify(failures));
console.log(`${seen} boxes with cloned decorations match Chromium`);
