import assert from 'node:assert/strict';
import { capturePairs, pixelDiff } from './tools/compare-layout.mjs';

// A kept block taller than a fresh column fragments there. Check both
// 50 x 100 rectangles in addition to the upstream green-square reftest.
const cases = [['oversized avoid at column start', `<!doctype html><style>
  body {margin:0} main {width:100px;columns:2;column-fill:auto;column-gap:0;height:100px;background:red}
  section {height:200px;break-inside:avoid;background:green}
</style><main><div></div><section></section></main>`]];
for (const h of [25,40]) {
  const block = (i, style = '') => `<div style="background:${['#fac','#04c','#180','#9ae'][i]};height:${h}px;break-inside:avoid;${style}"></div>`;
  const lead = block(0) + block(1);
  const a = block(2), b = block(3);
  const before = block(3, 'break-before:avoid');
  const after = block(2, 'break-after:avoid-column');
  for (const [label, items] of [
    ['before', lead + a + before],
    ['after', lead + after + b],
    ['nested before', lead + a + `<section><section>${before}</section></section>`],
    ['nested after', lead + `<section><section>${after}</section></section>` + b],
    ['forced after', lead + block(2, 'break-after:column') + before],
    ['forced before', lead + after + block(3, 'break-before:column')],
    ['chain', block(0) + block(1, 'break-after:avoid') + a + before],
    ['descendant', lead + a + `<section style="break-inside:avoid"><section>${before}</section></section>`],
  ]) cases.push([`${label} ${h}`, `<!doctype html><style>
      body {margin:0} main {width:160px;columns:2;column-fill:auto;column-gap:0;height:${3*h+5}px}
    </style><main>${items}</main>`]);

  // The image, break and client rectangles must agree even when an
  // avoid group is represented by a single unit in the outer flow.
  for (const side of ['before','after']) for (const gap of [0,12]) for (const positioned of [false,true]) {
    const forced = block(side==='before' ? 3 : 2, 'break-'+side+':column');
    const edge = positioned ? '<aside style="position:absolute"></aside>' : '';
    const item = '<section>'+forced+'</section>';
    const kept = '<section style="break-inside:avoid">'+(side==='before' ? edge+item : item+edge)+'</section>';
    cases.push([`kept group ${side} ${h} gap=${gap} positioned=${positioned}`, `<!doctype html><style>
        body {margin:0} main {width:${160+gap}px;columns:2;column-fill:auto;column-gap:${gap}px;height:${3*h}px}
      </style><main>${side==='before' ? a+kept : kept+b}</main>`]);
  }

  for (const gap of [0,12]) for (const dir of ['ltr','rtl']) {
    cases.push([`spanner ${dir} ${h} gap=${gap}`, `<!doctype html><style>
        body {margin:0} main {width:${160+gap}px;columns:2;column-gap:${gap}px;direction:${dir}}
        section {column-span:all;height:10px;background:#fab}
      </style><main>${a+b}<section></section>${lead}</main>`]);
  }

  // The first child of a nested fragmentation context must not
  // start a new column in its parent.
  for (const barrier of ['columns:1', 'overflow:hidden', 'contain:layout']) {
    cases.push([`inner boundary ${h} ${barrier}`, `<!doctype html><style>
      body {margin:0} main {width:160px;columns:2;column-fill:auto;column-gap:0;height:${3*h}px}
    </style><main>${a}<section style="break-inside:avoid;${barrier}">${block(3,'break-before:column')}</section></main>`]);
  }

  // A break inside a cell fills the first fragment of the row and
  // its group. A break between rows can leave space below the group.
  for (const extra of [false,true]) {
    const row = extra ? '<tr><td style="height:5px"></td></tr>' : '';
    cases.push([`cell continuation ${h} ${extra}`, `<!doctype html><style>
      body {margin:0} main {width:160px;columns:2;column-fill:auto;column-gap:0;height:${2*h}px}
      table {border-spacing:0;width:100%;background:#ddd}
      td {padding:0} div {break-inside:avoid}
    </style><main><table>${row}<tr><td>
      <div style="height:${h}px;background:#04c"></div>
      <div style="height:${2*h}px;background:#180"></div>
    </td></tr></table></main>`]);
  }

  for (const span of [1,2,3]) for (const side of ['before','after']) for (const fill of ['balance','auto']) {
    const rows = [0,1,2].map(i => {
      const rule = i === (side === 'after' ? 1 : 2) ? `break-${side}:avoid` : '';
      return `<tr><td style="height:${h}px;background:${['#fac','#04c','#180'][i]};${rule}"></td></tr>`;
    });
    let groups = '';
    for (let i=0;i<rows.length;i+=span) groups += `<tbody>${rows.slice(i,i+span).join('')}</tbody>`;
    cases.push([`table ${h} ${span} ${side} ${fill}`, `<!doctype html><style>
      body {margin:0} main {width:160px;columns:2;column-fill:${fill};column-gap:0;height:${2*h}px}
      table {border-spacing:0;width:100%;background:#ddd}
      td {padding:0;break-inside:avoid}
    </style><main><table>${groups}</table></main>`]);
  }
}
const geometry = `Array.from(document.querySelectorAll('main,section,div,table,tbody,tr,td'), el =>
  Array.from(el.getClientRects(), r => [r.x,r.y,r.width,r.height]))`;
const failures = [];
let pixels = 0;
for await (const {label, got, want, actual, expected} of
    capturePairs(cases, {width:400,height:160}, geometry, process.env.RUNTIME)) {
  const diff = pixelDiff(actual,expected,400);
  pixels += diff.differentPixels;
  try {
    assert.deepEqual(got,want,label);
    assert.equal(diff.differentPixels,0,label + ' ' + JSON.stringify(diff));
  } catch (error) { console.log(JSON.stringify({label,got,want,diff})); failures.push(error); }
}
console.log(`${cases.length - failures.length}/${cases.length} column break layouts match Chromium, ${pixels} pixels differ`);
if (failures.length) throw new AggregateError(failures,'Avoided column breaks differ from Chromium');
