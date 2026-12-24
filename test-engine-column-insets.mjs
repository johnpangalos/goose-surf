import assert from 'node:assert/strict';
import { capturePairs, pixelDiff } from './tools/compare-layout.mjs';

// A positioned box may start before the column containing its parent.
// Distinguish the start of the box from fragmentation of its descendants.
const cases = [];
for (const direction of ['ltr', 'rtl']) {
  for (const contain of ['none', 'size']) {
    for (const [lead, top] of [[20, -50], [120, -20], [120, -50], [220, -150], [220, -250]]) {
      cases.push([`${direction} ${contain} lead=${lead} top=${top}`, `<!doctype html>
        <style>
          body { margin: 0 }
          main { margin: 40px; columns: 3; column-gap: 12px; column-fill: auto;
                 width: 174px; height: 100px; direction: ${direction} }
          header { height: ${lead}px }
          section { position: relative; height: 45px; background: orange }
          div { position: absolute; top: ${top}px; width: 100%; height: 24px;
                background: green; contain: ${contain} }
        </style>
        <main><header></header><section><div></div></section></main>`]);
    }
  }
}
// A later sibling determines the hypothetical position. An explicit
// top or bottom should still resolve against the continuous padding box.
for (const direction of ['ltr', 'rtl']) {
  for (const lead of [0, 30]) {
    for (const inset of ['top:0', 'bottom:0']) {
      cases.push([`split ${direction} lead=${lead} ${inset}`, `<!doctype html>
        <style>
          body { margin: 0 }
          main { margin: 20px; columns: 3; column-gap: 12px; column-fill: auto;
                 width: 174px; height: 100px; direction: ${direction} }
          header { height: ${lead}px }
          section { position: relative; height: 165px; background: orange }
          aside { height: 115px }
          div { position: absolute; ${inset}; width: 100%; height: 120px; background: green }
        </style>
        <main><header></header><section><aside></aside><div></div></section></main>`]);
    }
  }
}
// The first piece has no clipping parent in its column. Its marker
// crosses the gutter while a later piece is still clipped by the parent.
for (const contain of ['size', 'none']) {
  for (const lead of [20, 120]) {
    cases.push([`clip ${contain} lead=${lead}`, `<!doctype html>
      <style>
        body { margin: 0 }
        main { margin: 40px; columns: 2; column-gap: 8px; column-fill: auto;
               width: 108px; height: 100px }
        header { height: ${lead}px }
        section { position: relative; overflow-y: clip; height: 45px; background: orange }
        div { position: absolute; top: -50px; width: 100%; height: 230px; contain: ${contain} }
        aside { margin-left: 58px; height: 24px; width: 40px; background: green }
      </style>
      <main><header></header><section><div><aside></aside></div></section></main>`]);
  }
}
// The parent can run alongside a deferred float. The positioned
// child's static origin follows the block after the reserved band.
for (const side of ['left', 'right']) {
  for (const band of [40, 55]) {
    cases.push([`float ${side} ${band}`, `<!doctype html>
      <style>
        body { margin: 0 }
        main { width: 114px; columns: 2; column-gap: 14px; height: 100px; column-fill: auto }
        header { height: 70px }
        footer { float: ${side}; width: 100%; height: ${band}px; break-inside: avoid; background: teal }
        section { display: flow-root; position: relative; overflow-y: clip;
                  width: 100%; height: ${130-band}px; background: orange }
        aside { height: 30px; background: lime }
        div { position: absolute; margin-top: -30px; width: 100%; height: 100px; background: green }
      </style>
      <main><header></header><footer></footer><section>
        <aside></aside><article style="height:10px"></article><div></div>
        <article style="height:400px"></article>
      </section></main>`]);
  }
}
for (const direction of ['ltr', 'rtl']) {
  for (const height of [225, 315]) {
    cases.push([`nested ${direction} ${height}`, `<!doctype html>
      <style>
        body { margin: 0 }
        main { direction: ${direction}; width: 128px; columns: 2; column-gap: 8px;
               height: 90px; column-fill: auto }
        section { position: relative; overflow-y: clip; height: 180px }
        div { position: absolute; width: 100%; columns: 2; column-gap: 6px;
              height: 180px; column-fill: auto }
        aside { height: ${height}px; background: green }
      </style>
      <main><section><div><aside></aside></div></section></main>`]);
  }
}
// Absolute boxes are broken into the columns their holder is broken into,
// wherever they are placed from, and left whole when the holder is.
const tall = 'width:100%;height:160px;background:green';
const strip = '<i></i>';
for (const [name, body] of Object.entries({
  'later column': `<section style="height:40px"><div style="top:130px;${tall}"></div></section>`,
  'earlier column': `<header></header><section style="height:40px"><div style="top:-90px;${tall}"></div></section>`,
  'both axes': `<header></header><section style="height:40px"><div style="top:-90px;left:4px;${tall}"></div></section>`,
  'absolute in absolute': `<section style="height:40px"><div style="top:60px;${tall}"><div style="top:70px;width:50%;height:60px;background:orange"></div></div></section>`,
  'nested before its holder': `<header></header><section style="height:40px"><div style="top:20px;${tall}"><div style="top:-60px;width:50%;height:90px;background:orange"></div></div></section>`,
  // Chromium misses clicks on the second piece here, so take none.
  'fixed in a transform': `<header></header><section style="height:40px;transform:translateX(0)"><div style="position:fixed;pointer-events:none;top:30px;${tall}"></div></section>`,
  'in an inline box': `<header></header><p><span>${strip}${strip}<div style="top:-30px;width:30px;height:160px;background:green"></div></span></p>`,
  'after lines in an inline box': `<p><span>${strip.repeat(9)}<div style="width:30px;height:160px;background:green"></div></span></p>`,
  'held outside the columns': `<header></header><div style="${tall}"><div style="top:120px;width:50%;height:60px;background:orange"></div></div>`,
  'held by the columns themselves': `<style>main{position:relative}</style><header></header><div style="${tall}"><div style="top:120px;width:50%;height:60px;background:orange"></div></div>`,
  'static in a box the columns hold': `<style>main{position:relative}</style><header></header><div style="width:50%">${strip}<div style="width:30px;height:60px;background:orange"></div></div>`,
  'under a box that spans the columns': `<header></header><section style="column-span:all;height:40px"><div style="top:20px;${tall}"></div></section>`,
  'in a box that hides overflow': `<div style="position:static;overflow:hidden;height:60px"><section style="height:30px"><div style="top:10px;${tall}"></div></section></div>`,
})) {
  for (const direction of ['ltr', 'rtl']) {
    cases.push([`${name} ${direction}`, `<!doctype html>
      <style>
        body { margin: 0 }
        main { margin: 20px; columns: 3; column-gap: 12px; column-fill: auto;
               width: 174px; height: 100px; direction: ${direction}; font-size: 0; line-height: 0 }
        header { height: 80px }
        section, span { position: relative }
        p { margin: 0 }
        div { position: absolute }
        i { display: inline-block; width: 40px; height: 30px; background: teal }
      </style>
      <main>${body}</main>`]);
  }
}
const viewport = {width: 260, height: 200};
const measure = `[...document.querySelectorAll('section,div,aside,footer,article')].map(e => {
  return [...e.getClientRects()].map(({x,y,width,height}) =>
    [x,y,width,height,document.elementFromPoint(x+5,y+5)?.localName]);
})`;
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
assert.equal(failures.length, 0, JSON.stringify(failures, null, 2));
console.log(`${seen} positioned column origins, hit targets and images match Chromium`);
