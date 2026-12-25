import assert from 'node:assert/strict';
import { capturePairs, pixelDiff } from './tools/compare-layout.mjs';

// A taller-than-column child consumes one column in its own cell. Check
// the neighboring cell, any empty continuation, and the following block.
const cases = [];
const sweep = process.argv.includes('--sweep');
function fixture(label, width, height, style, body) {
  cases.push([label, `<!doctype html>
    <style>
      body {margin:0}
      main {width:${width}px;height:${height}px;columns:4;gap:0;column-fill:auto}
      #p {width:100%}
      ${style}
    </style>
    <main>${body}<div style="height:5px;background:#a00" id="end"></div></main>`]);
}
if (!sweep) {
  for (const display of ['grid', 'table']) {
    for (const [heights, height] of [
      [[150], 200], [[150, 150, 150], 400], [[150, 150, 150], 450], [[130, 100], 200],
      [[150, 150], 100], [[150, 150], 200], [[150, 150], 350], [[110, 110, 110], 150],
      [[150, 150, 150], 350],
    ]) {
      const blocks = heights.map(h => `<div style="contain:size;height:${h}px;background:#eca6dc"></div>`).join('');
      fixture(`${display} ${heights} next to ${height}`, 400, 100, `
        #p {display:${display};grid-template-columns:1fr 1fr;background:#abc}
        #p>div {${display === 'table' ? 'display:table-cell;width:50%;' : ''}background:#8ac}
        #p>div+div {background:#aaa}`,
        `<div id="p"><div>${blocks}</div><div><div style="height:${height}px;background:#cdf"></div></div></div>`);
    }
  }
  // Cells line up by their baselines, but not where columns can break them.
  for (const [where, open] of [
    ['column', '<div>'], ['float', '<div style="float:left">'], ['spanner', '<div style="column-span:all">'],
    ['line', '<div style="display:inline-block">'], ['scroller', '<div style="overflow:hidden">'],
    ['positioned', '<div style="position:absolute">'], ['nested table', '<div style="display:table">'],
  ]) fixture(`cell baselines in a ${where}`, 400, 100, `
    #p {display:table} #p>div {display:table-cell;width:40px;background:#8ac}
    #p>div>div {contain:size;background:#cdf}`,
    `${open}<div id="p"><div><div style="height:50px"></div></div><div><div style="height:80px"></div></div></div></div>`);
  // Vary the space left in the first column and the containing block.
  // The fragment list distinguishes an empty continuation from a missing one.
  for (const mode of ['static', 'absolute', 'fixed']) {
    for (const lead of [30, 60]) {
      for (const nested of [false, true]) {
        const height = 80 - lead;
        const anchor = mode === 'fixed' ? 'transform:translateX(0)' : 'position:relative';
        const content = [70, 90].map(h => `<div style="contain:size;height:${h}px;background:#8ac"></div>`).join('');
        fixture(`${mode} lead=${lead} nested=${nested}`, 240, 80,
          `#p {position:${mode};height:${height}px;background:#c52}`,
          `<div style="height:${lead}px"></div><div style="${anchor}"><div id="p">${nested ? '<div>' + content + '</div>' : content}</div></div>`);
      }
    }
  }
}
{
  // Also run these by default. --sweep selects just this group.
  // The sweep exercises sequential flow with constrained heights,
  // partial columns, margins and flex shrink. Report every disagreement.
  for (const display of ['block', 'flex', 'grid', 'table']) {
    for (const [heights, height, margin = 0, lead = 0] of [
      [[100, 100], 0], [[100, 100], 200], [[61, 60], 0], [[60, 60], 0], [[59, 59], 0],
      [[100, 100, 100], 0], [[100, 100, 100], 300], [[130, 100], 100], [[100, 100], 0, 30],
      [[100, 100], 0, 0, 20], [[30, 100, 30], 0], [[30, 100, 30], 160],
      [[100, 30, 30], 0], [[100, 30, 30], 160],
    ]) {
      const blocks = heights.map((h, i) =>
        `<div id="r${i}" style="contain:size;height:${h}px;margin-top:${i ? margin : 0}px;background:linear-gradient(to right,#4087a8 50%,transparent 50%)"></div>`).join('');
      fixture(`${display} ${heights} height=${height || 'auto'} margin=${margin} lead=${lead}`, 200, 60,
        `#p {display:${display};flex-flow:column;background:#8fac13;height:${height ? height + 'px' : 'auto'}}`,
        `${lead ? '<div style="height:' + lead + 'px"></div>' : ''}<div id="p">${blocks}</div>`);
    }
  }
}
const geometry = `Array.from(document.querySelectorAll('main div'), el =>
  Array.from(el.getClientRects(), r => [r.x, r.y, r.width, r.height]))`;
const failures = [];
let pixels = 0;
for await (const { label, got, want, actual, expected } of
    capturePairs(cases, { width: 440, height: 200 }, geometry, process.env.RUNTIME)) {
  const diff = pixelDiff(actual, expected, 440);
  pixels += diff.differentPixels;
  try {
    assert.deepEqual(got, want, label);
    assert.equal(diff.differentPixels, 0, label + ' ' + JSON.stringify(diff));
  } catch (error) { failures.push(error); }
}
console.log(`${cases.length - failures.length}/${cases.length} column layouts match Chromium, ${pixels} pixels differ`);
if (failures.length) throw new AggregateError(failures, 'Column overflow differs from Chromium');
