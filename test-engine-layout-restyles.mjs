import assert from 'node:assert/strict';
import { capturePairs, pixelDiff } from './tools/compare-layout.mjs';

// Render an incremental edit and an independently parsed final document.
// Compare geometry across engines and pixels within each engine so a font
// raster difference cannot hide an invalidation failure.
const cases = [];
function edit(label, css, before, after) {
  const page = (action, html) => `<!doctype html><style>
    body { margin: 0; font: 16px/24px Arial }
    main { width: 200px; position: relative }
    ${css}
  </style><main data-action="${action}">${html}</main>`;
  cases.push([label+' initial', page('', before)], [label+' edited', page(label, before)],
    [label+' fresh', page('', after)]);
}
edit('anchor', `
  header { width: 24px; height: 20px; margin-left: 40px; anchor-name: --start }
  div { position: absolute; top: 28px; left: anchor(--start right, 8px);
        width: 32px; height: 18px; background: teal }`,
  '<header></header><div></div>', '<div></div>');
edit('columns', `
  main { height: 80px; columns: 2; column-gap: 8px; column-fill: auto; margin-top: 32px }
  header { height: 100px } header.short { height: 20px }
  section { height: 40px; position: relative; background: orange }
  div { position: absolute; top: -40px; width: 100%; height: 15px; background: green }`,
  '<header></header><section><div></div></section>', '<header class="short"></header><section><div></div></section>');
edit('units', `
  section { width: 180px; --edge: 1px; --offset: 8px }
  section.small { width: 100px; --edge: 3px; --offset: 2px }
  div { border: var(--edge) solid green; border-left-width: 5px;
        width: calc((50% + 1in - 24px) / 2); height: 14px;
        margin-left: calc(1em + var(--offset)); background: orange }`,
  '<section><div></div></section>', '<section class="small"><div></div></section>');
edit('overflow', `
  section { height: 60px; overflow-y: clip; width: 40px }
  section.small { height: 20px }
  div { width: 96px; height: 80px; background: green }`,
  '<section><div></div></section>', '<section class="small"><div></div></section>');
// Native list numbering and authored counter() content have separate
// inputs. Check each with its own edit in both writing directions.
for (const direction of ['ltr','rtl']) {
  const list = `
    ol { margin: 0; direction: ${direction}; padding: 0 40px }
    li { height: 24px }
    li::marker { color: green }`;
  const before = '<ol reversed><li>A</li><li>B</li><li>C</li></ol>';
  edit('counter-'+direction, list, before,
    '<ol reversed><li>A</li><li value="9">B</li><li>C</li></ol>');
  edit('marker-'+direction, list + `
    ol { counter-reset: step 4 }
    li { counter-increment: step -1 }
    li.high { counter-set: step 9 }
    li::marker { content: counter(step) "." }`, before,
    '<ol reversed><li>A</li><li class="high">B</li><li>C</li></ol>');
}

edit('marker-vertical', `
  ol { margin: 0; padding: 36px 0 0; writing-mode: vertical-rl; counter-reset: step 4 }
  li { inline-size: 70px; block-size: 24px; counter-increment: step -1 }
  li.high { counter-set: step 9 }
  li::marker { color: green; content: counter(step) "." }`,
  '<ol><li>A</li><li>B</li><li>C</li></ol>',
  '<ol><li>A</li><li class="high">B</li><li>C</li></ol>');

const inspect = `(() => {
  const main = document.querySelector('main');
  const read = () => [...main.querySelectorAll('*')].map(e => {
    const style = getComputedStyle(e);
    return [style.borderTopWidth,style.borderLeftWidth,...[...e.getClientRects()].map(r =>
      [r.x,r.y,r.width,r.height,document.elementFromPoint(r.x+3,r.y+3)?.localName])];
  });
  const before = read();
  switch (main.getAttribute('data-action')) {
    case 'anchor': main.querySelector('header').remove(); break;
    case 'columns': main.querySelector('header').className = 'short'; break;
    case 'units':
    case 'overflow': main.querySelector('section').className = 'small'; break;
    case 'marker-ltr':
    case 'marker-rtl':
    case 'marker-vertical': main.querySelectorAll('li')[1].className = 'high'; break;
    case 'counter-ltr':
    case 'counter-rtl': main.querySelectorAll('li')[1].setAttribute('value','9'); break;
  }
  return [before, read()];
})()`;
const failures = [];
const viewport = {width: 256, height: 156};
let initial, edited, seen = 0;
// A standalone engine cannot resolve the host's fonts for the marker.
for await (const row of capturePairs(cases, viewport, inspect, process.env.RUNTIME, {wptClient:true})) {
  const [label, state] = row.label.split(' ');
  seen++;
  if (state === 'initial') initial = row;
  else if (state === 'edited') edited = row;
  else {
    try {
      assert.deepEqual(edited.got[0], initial.got[1], label);
      assert.deepEqual(edited.want[0], initial.want[1], label);
      assert.deepEqual(edited.got, edited.want, label);
      assert.deepEqual(edited.got[1], row.got[1], label);
      assert.deepEqual(edited.want[1], row.want[1], label);
      for (const host of ['actual', 'expected']) {
        assert(!initial[host].equals(row[host]), label+' '+host+' must change the image');
        const diff = pixelDiff(edited[host], row[host], viewport.width, 'edited', 'fresh');
        assert.equal(diff.differentPixels, 0, label+' '+host+' '+JSON.stringify(diff));
      }
    } catch (error) { failures.push(error); }
  }
}
assert.equal(seen, cases.length);
if (failures.length) throw new AggregateError(failures, 'Incremental layout differs');
console.log(`${seen/3} edits match fresh layouts on both engines in geometry and pixels`);
