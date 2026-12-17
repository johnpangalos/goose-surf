import assert from 'node:assert/strict';
import { capturePairs, pixelDiff } from './tools/compare-layout.mjs';

// Each repeated section belongs to one DOM subtree. Compare the section
// and child rectangles, the following block, painted pixels and click targets.
const scenarios = ['header', 'footer', 'both', 'rows', 'partial', 'rtl', 'spacing'].map(mode => [mode]);
// Probe both sides of the quarter-height limit, including break avoidance
// that applies only to pages. An oversized header must stay in the flow.
for (const rule of ['auto', 'avoid', 'avoid-column', 'avoid-page']) {
  for (const height of [5, 20, 25, 26, 40]) scenarios.push(['threshold', rule, height]);
}
const cases = scenarios.map(([mode, rule = 'avoid', height = 20]) => {
  const head = mode !== 'footer';
  const foot = mode === 'footer' || mode === 'both';
  return [[mode, rule, height].join(' '), `<!doctype html>
    <style>
      body {margin:0}
      main {column-count:4;column-fill:auto;column-gap:0;width:400px;height:100px;
            direction:${mode === 'rtl' ? 'rtl' : 'ltr'}}
      #table {display:table;width:100%;border-spacing:0 ${mode === 'spacing' ? 5 : 0}px}
      #header {display:table-header-group}
      #footer {display:table-footer-group}
      #header, #footer {break-inside:${rule}}
      #header div, #footer div {width:20px;height:${height}px;background:green}
      .row {display:table-row;break-inside:avoid}
      .row div {height:60px;background:blue}
    </style>
    <main>
      ${mode === 'partial' ? '<div style="height:25px"></div>' : ''}
      <div id="table">
        ${head ? '<div id="header"><div id="top"></div></div>' : ''}
        ${mode === 'rows' ? '<div class="row"><div></div></div>'.repeat(2)
          : `<div id="content" style="height:${mode === 'threshold' ? 180 : 220}px;background:blue"></div>`}
        ${foot ? '<div id="footer"><div id="bottom"></div></div>' : ''}
      </div>
      <div style="height:5px" id="after"></div>
    </main>`];
});
const geometry = `(() => {
  const rects = Array.from(document.querySelectorAll('[id]'), e =>
    [e.id, ...Array.from(e.getClientRects(), r => [r.x, r.y, r.width, r.height])]);
  const hits = [];
  for (let x = 10; x < 400; x += 20) {
    for (const y of [10, 35, 65, 90])
      hits.push(document.elementFromPoint(x, y)?.id || '');
  }
  return {rects, hits};
})()`;
const failures = [];
for await (const {label, got, want, actual, expected} of
    capturePairs(cases, {width:440, height:200}, geometry, process.env.RUNTIME)) {
  for (const key of ['rects', 'hits']) {
    try { assert.deepEqual(got[key], want[key], label + ' ' + key); }
    catch (error) { failures.push(error); }
  }
  const diff = pixelDiff(actual, expected, 440);
  if (diff.differentPixels) failures.push(new Error(label + ' ' + JSON.stringify(diff)));
}
if (failures.length) throw new AggregateError(failures, 'Repeated section comparisons failed');
console.log(`${cases.length} table section layouts, hit tests and screenshots match Chromium`);
