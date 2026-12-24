import assert from 'node:assert/strict';
import { capturePairs, pixelDiff } from './tools/compare-layout.mjs';

// Boxes whose lines run along another axis than their container's, and the
// sizes, baselines and edges that have to follow them there. Text is
// transparent, so pictures compare boxes and positions compare the lines.
const modes = ['horizontal-tb', 'vertical-rl', 'vertical-lr', 'sideways-rl', 'sideways-lr'];
const vertical = modes.slice(1);
const cases = [];
const add = (label, css, body) => cases.push([label, `<!doctype html><meta charset=utf-8><style>
  body{margin:0;font:20px/24px "Liberation Sans",sans-serif;color:transparent}${css}</style>${body}`]);

// Fonts of unequal sizes line up on their middles in vertical text, and on
// their alphabetic baselines in sideways text.
for (const mode of vertical) for (const orientation of ['mixed', 'sideways']) {
  for (const align of ['baseline', 'middle', 'text-top', 'text-bottom', 'super', 'sub', 'top', 'bottom', '6px']) {
    add(`line ${mode} ${orientation} ${align}`, `main{writing-mode:${mode};text-orientation:${orientation};height:260px;width:120px}
      b,i{font-size:40px;background:#cde}i{font-size:12px;vertical-align:${align}}
      u{display:inline-block;width:30px;height:18px;background:#edc;vertical-align:${align}}
      s{display:inline-block;background:#dec;vertical-align:${align}}`,
      '<main>a<b>b</b><i>c</i><u></u><s>d<br>e</s></main>');
  }
}
// Cells take the size of their own lines, and align what they hold along
// their own block axis. Shared borders keep to the axes of the table.
for (const table of modes) for (const cell of ['horizontal-tb', 'vertical-rl', 'vertical-lr']) {
  for (const align of ['top', 'middle', 'bottom']) for (const borders of ['separate', 'collapse']) {
    add(`table ${table} ${cell} ${align} ${borders}`, `table{writing-mode:${table};border-collapse:${borders};border-spacing:6px 2px;caption-side:bottom}
      td{padding:1px 2px 3px 4px;border:2px solid #333;border-width:2px 6px 4px 8px;background:#cde}
      .c{writing-mode:${cell};vertical-align:${align};padding:3px;border-width:4px} p{margin:0;width:20px;height:14px;background:#edc}
      .l{width:50px;height:40px}caption div{width:16px;height:10px;background:#dec}`,
      '<table><caption><div></div></caption><tr><td class=c><p></p><td><p class=l></p><tr><td><p></p><td class=c rowspan=1><p></p></table>');
  }
}
// Percentages, limits and offsets are of the container's own axes.
for (const outer of modes) for (const inner of modes) {
  add(`sizes ${outer} ${inner}`, `main{writing-mode:${outer};width:180px;height:150px;position:relative;background:#eee}
    div{writing-mode:${inner};padding:5% 10% 3% 7%;margin:2% 4% 6% 8%;background:#cde}p{margin:0;width:20px;height:14px;background:#edc}
    p+p{position:relative;left:4px;right:9px;top:5px;bottom:8px}`, '<main><div><p></p><p></p></div></main>');
  add(`limit ${outer} ${inner}`, `main{writing-mode:${outer};max-width:140px;max-height:110px;background:#eee}
    div{writing-mode:${inner};background:#cde}u{display:inline-block;width:30px;height:30px;background:#edc}`,
    '<main><div>' + '<u></u> '.repeat(9) + '</div></main>');
  if (outer !== inner) add(`share ${outer} ${inner}`, `main{writing-mode:${outer};background:#eee}
    div{writing-mode:${inner};inline-size:50%;background:#cde}u{display:inline-block;width:30px;height:30px;background:#edc}`,
    '<main><div>' + '<u></u> '.repeat(9) + '</div></main>');
}
// A float fits beside a line that only its last space makes too long.
for (const mode of modes) for (const side of ['left', 'right']) {
  add(`float ${mode} ${side}`, `main{writing-mode:${mode};inline-size:100px;block-size:90px;background:#eee}
    u{display:inline-block;width:50px;height:50px;background:#cde}s{float:${side};width:50px;height:50px;background:#edc}`,
    '<main><u></u> <s></s></main>');
}
// The clip property takes away what is outside its rectangle.
for (const [i, value] of ['rect(5px,60px,40px,10px)', 'rect(5px 60px 40px 10px)', 'rect(auto,60px,auto,auto)', 'rect(-8px,95px,200px,-9px)',
  'rect(40px,60px,5px,10px)', 'rect(1em,3em,2em,.5em)', 'rect(5px,60px 40px,10px)', 'auto'].entries()) {
  for (const position of ['absolute', 'fixed', 'relative']) {
    add(`clip ${i} ${position}`, `main{position:${position};left:20px;top:20px;width:80px;height:50px;border:3px solid #333;background:#cde;clip:${value}}
      p{position:absolute;margin:0;left:-15px;top:-15px;width:60px;height:60px;background:#edc}`, '<main><p></p></main>');
  }
}
// Blocks that clear their floats keep their height and margins, and items
// that would shrink past what their content needs do not.
for (const margin of [0, 10, 40]) for (const clear of ['none', 'left']) {
  add(`clearance ${margin} ${clear}`, `main{width:200px;background:#eee}s{float:left;width:40px;height:30px;background:#edc}
    p{clear:${clear};margin:${margin}px 0 7px}u{display:block;height:12px;margin:3px 0;background:#cde}`,
    '<main><s></s><p><u></u></p></main><main><s></s><p></p></main><main><s></s></main><main><p></p></main><main><s></s><div><p></p></div></main>');
}
for (const direction of ['row', 'column']) for (const basis of ['auto', '0px', '30%', 'content', '60px']) {
  for (const limit of ['', 'min-width:min-content;max-width:20px', 'max-height:min-content', 'min-height:20%']) {
    add(`flex ${direction} ${basis} ${limit}`, `main{display:flex;flex-direction:${direction};width:150px;background:#eee}
      div{flex:1 1 ${basis};${limit};background:#cde}p{margin:0;width:50px;height:20px;background:#edc}table{border-spacing:0}
      input{appearance:none;border:0;padding:0;margin:0;width:100%;height:10px;background:#dec}`,
      '<main><div><p></p></div><input><table><caption><p></p></caption><tr><td></table></main>');
  }
}
// What spans all columns counts once, and values that mean nothing do not
// replace the ones before them.
for (const columns of ['columns:3', 'column-width:40px', 'columns:2 40px', 'column-width:0;columns:2;columns:-3px', 'column-count:2;column-count:3.0']) {
  for (const width of ['min-content', 'max-content', 'fit-content']) {
    add(`columns ${columns} ${width}`, `body{column-rule-color:green}main{width:${width};${columns};column-gap:10px;background:#eee;
      column-rule:4px solid red;column-rule:normal blue 2px;column-rule-color:inherit}
      p{margin:0;width:30px;height:20px;background:#cde}h1{column-span:all;margin:0;width:110px;height:10px;background:#edc}`,
      '<main><p></p><p></p><p></p><h1></h1><p></p><p></p></main>');
  }
}
// The work must not double with every level that turns the lines.
const nest = (n, open, close) => Array.from({length: n}, (_, i) => open(i)).join('') + '<u></u>' + close.repeat(n);
const turning = ['vertical-rl', 'horizontal-tb', 'sideways-lr', 'horizontal-tb', 'vertical-lr'];
add('nested blocks', 'div{padding:1px}u{display:block;width:9px;height:7px;background:#edc}', nest(40, i => `<div style="writing-mode:${turning[i % 5]}">`, '</div>'));
add('nested cells', 'table{border-spacing:0}td{padding:1px}u{display:block;width:9px;height:7px;background:#edc}',
  nest(20, i => `<table style="writing-mode:${turning[i % 5]}"><tr><td style="writing-mode:${turning[(i + 1) % 5]}">`, '</table>'));
add('nested grids', 'div{display:grid;grid-template-columns:auto 1fr;padding:1px}u{display:block;width:9px;height:7px;background:#edc}',
  nest(20, i => `<div style="writing-mode:${turning[i % 5]}">`, '</div>'));
// Nor with every flexbox or grid that tries its items at more than one size.
const boxes = 'main{width:200px;height:200px}div{min-width:0;padding:1px}u{display:block;width:9px;height:7px;background:#edc}';
for (const [name, style] of [
  ['column flexboxes', () => 'display:flex;flex-direction:column;flex:1 1 0%'],
  ['tall column flexboxes', () => 'display:flex;flex-direction:column;height:100%;box-sizing:border-box'],
  ['alternating flexboxes', i => `display:flex;flex:1;flex-direction:${i % 2 ? 'column' : 'row'};height:100%;box-sizing:border-box`],
  ['wrapping flexboxes', () => 'display:flex;flex-wrap:wrap;flex:1 1 auto'],
  ['tall grids', () => 'display:grid;height:100%;box-sizing:border-box'],
  ['grids in flexboxes', i => i % 2 ? 'display:grid;grid-template-rows:auto 1fr' : 'display:flex;flex-direction:column;flex:1'],
]) add(`nested ${name}`, boxes, `<main>${nest(30, i => `<div style="${style(i)}">`, '</div>')}</main>`);
add('nested flexboxes in vertical text', 'body{writing-mode:vertical-rl}' + boxes, `<main>${nest(30, i =>
  `<div style="display:flex;flex-direction:column;writing-mode:${['vertical-rl', 'vertical-lr', 'sideways-lr'][i % 3]}">`, '</div>')}</main>`);
// A container that asks how wide a table is leaves the borders its cells share where they are.
for (const [outer, inner] of [['vertical-rl', 'horizontal-tb'], ['vertical-lr', 'horizontal-tb'], ['horizontal-tb', 'vertical-rl'], ['horizontal-tb', 'vertical-lr']]) {
  for (const [name, open, close] of [['cell', '<table><tr><td>', '</table>'], ['grid', '<main style="display:grid;place-items:start">', '</main>'],
    ['flex', '<main style="display:inline-flex">', '</main>'], ['block', '<main>', '</main>']]) {
    add(`shared borders ${name} ${inner} in ${outer}`, `body{writing-mode:${outer}}table table,main table{writing-mode:${inner};border-collapse:collapse}
      table{border-spacing:0}td{padding:0}u{display:block;width:30px;height:12px;background:#cde}`,
      `${open}<table><tr><td style="border:2px solid"><u></u><td style="border:6px solid #a33"><u></u><tr><td style="border-left:10px solid #3a3"><u></u></table>${close}`);
  }
}
// Tables, flexboxes and grids stack along their own block axis too.
for (const [outer, inner] of [['vertical-rl', 'vertical-lr'], ['vertical-lr', 'vertical-rl'], ['sideways-lr', 'vertical-rl'], ['vertical-rl', 'sideways-lr'],
  ['vertical-lr', 'sideways-lr'], ['sideways-lr', 'vertical-lr'], ['sideways-rl', 'vertical-lr']]) {
  for (const [name, style, body] of [
    ['table', 'border-spacing:3px 5px', '<tr><td><u></u><td><s></s><tr><td><s></s><td><u></u>'],
    ['shared table', 'border-collapse:collapse', '<tr><td style="border:2px solid"><u></u><td style="border:6px solid #a33"><u></u><tr><td style="border-left:10px solid #3a3"><u></u>'],
    ['captioned table', 'border-spacing:2px', '<caption><s></s></caption><thead><tr><td><u></u></thead><tr><td style="vertical-align:bottom"><u></u><td><s></s>'],
    ['row flexbox', 'display:flex;flex-wrap:wrap;height:70px', '<u></u><s></s><u></u>'],
    ['column flexbox', 'display:flex;flex-direction:column', '<u></u><s></s><u></u>'],
    ['grid', 'display:grid;grid-template-columns:auto auto;gap:3px 5px', '<u></u><s></s><u></u>'],
  ]) add(`own stack ${name} ${inner} in ${outer}`, `body{writing-mode:${outer}}main{border:solid;border-width:1px 2px 3px 4px;padding:4px 3px 2px 1px;margin:5px 6px 7px 8px;writing-mode:${inner};${style}}
    td{padding:0}u,s{display:block;flex:none;width:30px;height:12px;background:#cde}s{width:20px;height:25px;background:#edc}`,
    name.includes('table') ? `<table style="border:solid;border-width:1px 2px 3px 4px;writing-mode:${inner};${style}">${body}</table><s></s>` : `<main>${body}</main><s></s>`);
}
// An absolute box keeps no grid area when only its insets were tried.
add('absolute box in a vertical table', 'main{display:grid;min-width:min-content;position:absolute}div{writing-mode:vertical-rl}p{margin:0;position:sticky}u{position:absolute;width:9px;height:7px;background:#edc}',
  '<main><div><table><tr><td><p> </p></td></tr><tr><td><u></u></td></tr></table></div></main>');

const geometry = `Array.from(document.querySelectorAll('body *'), el => {
  const r = el.getBoundingClientRect();
  return [el.localName, ...[r.x, r.y, r.width, r.height].map(v => Math.round(v * 64) / 64)];
})`;
const viewport = {width: 320, height: 280};
const only = process.env.CASES;
const chosen = only ? cases.filter(([label]) => label.includes(only)) : cases;
const failures = [];
let pixels = 0;
for await (const {label, got, want, actual, expected} of capturePairs(chosen, viewport, geometry, process.env.RUNTIME)) {
  const diff = pixelDiff(actual, expected, viewport.width);
  pixels += diff.differentPixels;
  try {
    assert.deepEqual(got, want, label);
    assert.equal(diff.differentPixels, 0, label + ' ' + JSON.stringify(diff));
  } catch (error) { failures.push(error); if (process.env.VERBOSE) console.log(label, diff.differentPixels, JSON.stringify(got), '\n  ', JSON.stringify(want)); }
}
console.log(`${chosen.length - failures.length}/${chosen.length} layouts along other axes match Chromium, ${pixels} pixels differ`);
if (failures.length) throw new AggregateError(failures, 'Layouts along other axes differ from Chromium');
