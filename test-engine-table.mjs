import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { compareLayout } from './tools/compare-layout.mjs';
import { colors } from './tools/reference-png.mjs';

// Deterministic local geometry and paint, not a network-host test.
const root = fileURLToPath(new URL('.', import.meta.url));
const viewport = {width: 320, height: 240};
const build=(css, rows, cols='') => '<!doctype html><style>body{margin:0}'+
  'table{width:200px;table-layout:fixed;border-spacing:0;background:#ffe8b0}'+
  'td{height:20px;padding:0;background:#24805f}td:nth-child(even){background:#5166ab}'+
  css+'</style><table>'+cols+'<tbody>'+rows+'</tbody></table>';
const row='<tr><td></td><td></td><td></td></tr>';
const cases=[
  ['two equal columns',build('', '<tr><td></td><td></td></tr>')],
  ['column hint wins over cell width',build('td:first-child{width:90px}',
    '<tr><td></td><td></td></tr>', '<colgroup><col style="width:60px"><col></colgroup>')],
  ['fixed first-row colspan',build('',
    '<tr><td colspan=2 style="width:120px"></td><td></td></tr>'+row)],
  ['later width does not size fixed columns',build('table{width:180px}',
    row+'<tr><td style="width:140px"></td><td></td><td></td></tr>')],
  ['independent horizontal and vertical border spacing',build(
    'table{width:214px;border-spacing:4px 7px}',row+row)],
  ['fractional columns with border spacing',build(
    'table{width:212px;border-spacing:4px 7px}',row+row),1/64],
  ['first-row colspan over a sized column',build('',
    '<tr><td colspan=2 style="width:120px"></td><td></td></tr>'+row,
    '<colgroup><col style="width:40px"><col><col></colgroup>')],
  ['rowspan positions following cells',build('table{width:180px}',
    '<tr><td rowspan=2></td><td></td><td></td></tr><tr><td></td><td></td></tr>')],
  ['collapsed border picks the wider adjacent edge',build(
    'table{border-collapse:collapse;width:200px}td{border:4px solid #aa371f}'+
    'td:nth-child(2){border-left:8px solid #25253a}',
    '<tr><td></td><td></td></tr>')],
  ['RTL collapsed-border precedence',build(
    'table{border-collapse:collapse;direction:rtl}td{border:4px solid #aa371f}'+
    'td:nth-child(2){border-right:4px solid #25253a}',
    '<tr><td></td><td></td></tr>')],
  ['a spanning cell interrupts the internal row edge',build(
    'table{border-collapse:collapse;width:184px}td{border:4px solid #aa371f}',
    '<tr><td rowspan=2></td><td></td><td></td></tr><tr><td></td><td></td></tr>')],
  ['hidden collapsed border suppresses the neighbor',build(
    'table{border-collapse:collapse;width:200px}td{border:4px solid #aa371f}'+
    'td:nth-child(2){border-left-style:hidden}',
    '<tr><td></td><td></td></tr>')],
];
const expression = `[...document.querySelectorAll('table,tr,td')].map(e=>{
  const r=e.getBoundingClientRect();return [r.x,r.y,r.width,r.height];
})`;
const [packageDir, chromePath] = process.argv.slice(2);
assert(packageDir && chromePath, 'Pass pinned Playwright and Chrome paths');
const pkg=resolve(packageDir), shell=resolve(chromePath);
assert.equal(JSON.parse(await readFile(join(pkg,'package.json'),'utf8')).version,'1.65.1');
assert.match(execFileSync(shell,['--version'],{encoding:'utf8'}),/159\.0\.8154\.6/);
const { chromium } = await import(pathToFileURL(join(pkg,'index.mjs')));
const browser = await chromium.launch({executablePath:shell,
  chromiumSandbox:process.env.KITESURF_REFERENCE_NO_SANDBOX!=='1',
  args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
const failures=[];
try {
  const page=await browser.newPage({viewport});
  await page.route('**/*',r=>r.abort());
  for (const [label,html,tolerance=0] of cases) {
    const input=[{t:'commit',url:'https://fixture.invalid/',html,metrics:{...viewport,deviceScaleFactor:1}},
      {t:'cdp',id:1,method:'Runtime.evaluate',params:{returnByValue:true,expression}},
      {t:'cdp',id:2,method:'Page.captureScreenshot',params:{format:'png'}}];
    const output=execFileSync(join(root,'out/ks-engine'),[join(root,'out/assets')],{cwd:root,env:{},
      input:input.map(x=>JSON.stringify(x)).join('\n')+'\n',timeout:15000,maxBuffer:2_000_000,encoding:'utf8'})
      .trim().split('\n').map(l=>JSON.parse(l));
    const reply=output.find(x=>x.id===1);
    assert(reply?.result&&!reply.result.exceptionDetails,JSON.stringify(output));
    await page.setContent(html);
    const want=await page.evaluate(expression), got=reply.result.result.value;
    // With fractional columns, allow one CSS layout unit on each edge.
    const edges=([x,y,w,h])=>[x,y,x+w,y+h];
    if (!Array.isArray(got) || got.length!==want.length || !got.every((rect,i)=>
      rect.length===4 && edges(rect).every((v,k)=>
        Number.isFinite(v) && Math.abs(v-edges(want[i])[k])<=tolerance))) {
      failures.push({label,got,want});
    }
    const capture=output.find(x=>x.id===2);
    assert(capture?.result?.data,JSON.stringify(capture));
    const pixels=png=>colors(png,viewport.width,viewport.height);
    const actual=pixels(Buffer.from(capture.result.data,'base64'));
    const expected=pixels(await page.screenshot());
    if (!actual.equals(expected)) {
      let different=0;
      for(let i=0;i<actual.length;i+=3) {
        if(actual.readUIntBE(i,3)!==expected.readUIntBE(i,3)) different++;
      }
      failures.push({label,differentPixels:different});
    }
  }
} finally { await browser.close(); }
assert.equal(failures.length,0,JSON.stringify(failures,null,2));
console.log('Offline CSS tables: '+cases.length+' fixtures match Chromium for geometry and all viewport RGB pixels');

// Check column backgrounds across cell gaps and the table background
// where captions and the grid share a fragment.
const tables = [];
for (const mode of ['horizontal-tb', 'vertical-lr', 'vertical-rl']) {
  for (const [before, after] of [[0, 0], [30, 40], [100, 100], [40, 0], [0, 50]]) {
    for (const spacing of [0, 5]) for (const offset of [0, 10]) for (const height of [10, 240]) {
      tables.push([[mode, before, after, spacing, offset, height].join(' '), `<!doctype html><style>
        main {writing-mode:${mode};columns:6;gap:20px;inline-size:580px;block-size:100px;column-fill:auto;background:yellow}
        section {display:table;inline-size:100%;border-spacing:${spacing}px;border:2px solid;background:pink}
        header,footer {display:table-caption} header {block-size:${before}px} footer {caption-side:bottom;block-size:${after}px}
        aside {display:table-column-group;background:cyan}
        i {display:table-column} i:first-child {inline-size:30px;background:blue}
        div {display:table-row} span {display:table-cell}
        </style><main><article style="block-size:${offset}px"></article>
        <section><header></header><footer></footer><aside><i></i><i></i></aside>
        <div><span><article style="block-size:5px"></article></span></div>
        <div><span><article style="block-size:${height}px"></article></span><span></span></div>
        </section></main>`]);
    }
  }
}
const tableRects = `Array.from(document.querySelectorAll('section,header,footer,aside,i,div,span,article'), e =>
  Array.from(e.getClientRects(), r => [r.x, r.y, r.width, r.height]))`;
// Keep the full progression visible without capturing the unused
// three quarters of a square page in every direction.
for (const vertical of [false, true]) {
  const view = vertical ? {width:140, height:620} : {width:620, height:140};
  const group = tables.filter(([name]) => name.startsWith('vertical') === vertical);
  await compareLayout(group, view, tableRects);
}
console.log(`${tables.length} fragmented table layouts match Chromium in fragments and pixels`);

// Both explicit cells and anonymous wrappers must keep a negative
// margin in the same column as the cell, even past the table border.
const margins = [];
for (const explicit of [true, false]) for (const margin of [0, -10, -20, -30, -40]) {
  const block = `<article style="contain:size;height:70px"><div style="margin-top:${margin}px;height:100px;background:green"></div></article>`;
  margins.push([`cell ${explicit ? 'explicit' : 'anonymous'} ${margin}`, `<!doctype html>
    <main style="width:100px;columns:2;gap:0;column-fill:auto;height:150px">
      <section style="display:table;border-top:30px solid red;width:100%">
        <header style="display:table-caption;height:100px;background:green"></header>
        ${explicit ? `<div style="display:table-row"><span style="display:table-cell">${block}</span></div>` : block}
      </section>
    </main>`]);
}
await compareLayout(margins, {width:130, height:205}, tableRects);
console.log(`${margins.length} table cell margin layouts match Chromium in fragments and pixels`);
