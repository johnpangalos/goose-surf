import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// Deterministic local geometry, not an external page or network-host test.
const root = fileURLToPath(new URL('.', import.meta.url));
const viewport = {width: 320, height: 240};
const build = (grid, children = '<i></i><i></i><i></i><i></i>', more = '') =>
  '<!doctype html><style>body{margin:0}#grid{display:grid;width:220px;'+grid+
  '}i{display:block;background:#5185af}'+more+'</style><div id=grid>'+children+'</div>';
// Orthogonal items use their own inline direction along the grid's
// block axis. Parallel items may face opposite ways in sideways-lr.
function gridSelfAlignment() {
  const modes = ['horizontal-tb', 'vertical-lr', 'vertical-rl', 'sideways-lr', 'sideways-rl'];
  const styles = modes.flatMap(mode => ['ltr', 'rtl'].map(dir => 'writing-mode:'+mode+';direction:'+dir));
  const rows = [];
  for (const grid of styles) for (const item of styles) for (const align of ['self-start', 'self-end']) {
    rows.push('<div style="'+grid+'"><i style="'+item+';place-self:'+align+'"></i></div>');
  }
  return build('display:block', rows.join(''),
    '#grid>div{display:grid;grid:100%/100%;width:80px;height:70px}i{width:12px;height:22px}');
}
// Compare the boxes directly. The safe-alignment WPT reference moves
// oversized items out of their assigned area, unlike Chromium.
function positionedGridItems() {
  const rows = [];
  for (const mode of ['horizontal-tb', 'vertical-rl', 'vertical-lr']) {
    for (const direction of ['ltr', 'rtl']) {
      const items = ['safe', 'unsafe'].flatMap(overflow => ['width:21px;height:21px', 'width:33px;height:35px'].map(size =>
        '<i style="'+size+';justify-self:'+overflow+' end;align-self:'+overflow+' center"></i>'));
      rows.push('<div style="writing-mode:'+mode+';direction:'+direction+'">'+items.join('')+'</div>');
    }
  }
  return build('display:block', rows.join(''),
    '#grid>div{display:grid;position:relative;grid:3px 14px 3px/2px 20px 2px;width:30px;height:25px;padding:2px 1px;border:1px solid}'+
    'i{position:absolute;grid-area:2/2/3/3}');
}
// These pairs have unequal baselines, but at least one item cannot
// share the required margin edge. Neither item should grow to align them.
function gridContentFallback() {
  const rows = [];
  for (const mode of ['horizontal-tb', 'vertical-lr', 'vertical-rl']) {
    const horizontal = mode === 'horizontal-tb';
    const tracks = horizontal ? '100px / 50px 50px' : '50px 50px / 100px';
    const self = horizontal ? 'align-self:' : 'justify-self:';
    for (const last of [false, true]) {
      const base = 'writing-mode:'+mode+';align-content:'+(last ? 'last baseline' : 'baseline')+';';
      const peer = self+(last ? 'self-end' : 'self-start');
      const fallback = [
        self+'center', self+(last ? 'self-start' : 'self-end'),
        self+'safe self-end',
        self+((mode === 'vertical-rl') !== last ? 'start' : 'end'),
        'margin-block:auto', 'margin-block-'+(last ? 'end' : 'start')+':auto',
      ];
      for (const rule of [...fallback, peer]) {
        rows.push('<div style="grid:'+tracks+'"><i style="'+base+rule+'">A</i>'+
          '<i style="'+base+(rule === peer ? self+'center' : rule)+'">A</i></div>');
      }
    }
  }
  return build('display:block', rows.join(''),
    '#grid>div{display:grid;width:100px;height:100px}i{font:20px/1 Arial}i+i{font-size:40px}');
}
// The marker's vertical position exposes the baseline that the nested
// formatting context contributes to its parent, including after breaks.
function nestedBaselines() {
  const rows = [];
  for (const edge of ['first', 'last']) {
    const row = content => rows.push('<div style="align-items:'+edge+' baseline"><i><span></span></i>'+content+'</div>');
    for (const sizes of [[10,30,20], [30,10,20], [10,20,30]]) {
      row('<div style="columns:3;column-fill:auto;height:160px">'+sizes.map(h =>
        '<div style="break-before:column;break-after:column;break-inside:avoid">'+
        ('<span style="height:'+h+'px"></span><br>').repeat(3)+'</div>').join('')+'</div>');
    }
    for (const span of ['', '<td rowspan="2" style="border:4px solid;padding:4px;height:80px"></td>']) {
      for (const align of ['top', 'baseline']) for (const visibility of ['visible', 'collapse']) {
        row('<table style="border-spacing:0"><tr style="visibility:'+visibility+'">'+span+'<td style="vertical-align:'+align+
          ';padding:2px;height:30px"><span style="height:15px"></span></td></tr><tr><td style="vertical-align:'+
          align+';padding:3px;height:40px"><span style="height:17px"></span></td></tr></table>');
      }
    }
  }
  return build('display:block', rows.join(''),
    '#grid>div{display:grid;grid-template-columns:20px 180px;line-height:0}span{display:inline-block;width:2px;height:10px}');
}
// Orthogonal intrinsic measurements must survive a cold layout. A later
// layout after resize used to fix the split between the two tracks.
function orthogonalTracks() {
  const rows = [];
  for (const mode of ['vertical-lr', 'vertical-rl']) {
    for (const width of [250, 100]) {
      rows.push('<div style="width:'+width+'px;writing-mode:'+mode+'">'+
        '<i><span></span><span></span></i>'.repeat(4)+'</div>');
    }
  }
  return build('display:block', rows.join(''),
    '#grid>div{display:inline-grid;height:250px;line-height:0}'+
    'i{writing-mode:horizontal-tb}span{display:inline-block;width:40px;height:20px}'+
    'i:nth-child(odd){align-self:start}i:nth-child(even){grid-column:2}'+
    'i:nth-child(n+3){grid-row:2}i:nth-child(2),i:nth-child(3){justify-self:start}');
}
const cases = [
  ['auto tracks with orthogonal items on first layout', orthogonalTracks()],
  ['multicolumn and table baselines after placement', nestedBaselines()],
  ['content baseline fallback with different self alignment and auto margins', gridContentFallback()],
  ['safe and unsafe alignment in a positioned grid area', positionedGridItems()],
  ['self-start and self-end across 200 writing mode and direction combinations', gridSelfAlignment()],
  ['track boundaries in a multi-column grid', `<!doctype html>
    <style>body{margin:0;columns:3;column-gap:10px;column-fill:auto;height:80px}
      #grid{display:grid;grid:repeat(3,60px)/repeat(2,1fr);border:2px solid}
      i:nth-child(odd){align-self:end;height:20px}</style>
    <div id=grid><i></i><i></i><i></i><i></i><i></i><i></i></div>`],
  ['columns, rows and both gaps', build('grid-template-columns:60px 1fr;grid-template-rows:24px 36px;gap:4px 10px')],
  ['fractional tracks with a fixed minimum', build('grid-template-columns:minmax(30px,1fr) 2fr;grid-auto-rows:22px;gap:10px')],
  ['percentage tracks in a definite box', build('height:100px;grid-template-columns:25% 1fr;grid-template-rows:30% 1fr;gap:10px')],
  ['named column lines and a spanning item', build('grid-template-columns:[left] 50px [middle] 80px [right] 90px [end];grid-template-rows:20px 30px',
    '<i style="grid-column:left/right"></i><i style="grid-column:right/end"></i><i style="grid-column:middle/end"></i>')],
  ['repeated columns and implicit rows', build('grid-template-columns:repeat(3,60px);grid-template-rows:12px;grid-auto-rows:28px;gap:5px')],
  ['auto-fit collapses empty tracks', build('grid-template-columns:repeat(auto-fit,minmax(60px,1fr));grid-auto-rows:20px;gap:10px','<i></i><i></i>')],
  ['auto-fill preserves empty tracks', build('width:224px;grid-template-columns:repeat(auto-fill,minmax(60px,1fr));grid-auto-rows:20px;gap:10px','<i></i><i></i>')],
  ['fractional auto-fill track edges', build('grid-template-columns:repeat(auto-fill,minmax(60px,1fr));grid-auto-rows:20px;gap:10px','<i></i><i></i><i></i>'), 1/64],
  ['explicit areas and empty cells', build('grid-template-columns:90px 130px;grid-template-rows:20px 30px;grid-template-areas:"head head" ". aside"',
    '<i style="grid-area:head"></i><i style="grid-area:aside"></i>')],
  ['center and end item alignment', build('grid-template-columns:100px 120px;grid-template-rows:60px;justify-items:center;align-items:end',
    '<i></i><i></i>','i{width:32px;height:20px}')],
  ['automatic rows use the aspect ratio before resolving percentages',
    build('width:24px;height:32px','<i></i>','i{height:50%;aspect-ratio:1/2}')],
  ['minimum height determines how many columns fit',
    build('display:inline-grid;width:auto;aspect-ratio:1;min-height:60%;grid-template-columns:repeat(auto-fill,50px)',
      '', 'body{height:100px}')],
  ['a replaced item takes its width from the completed row',
    build('display:inline-grid;width:auto;height:100%',
      '<canvas width=60 height=60 style="height:100%;min-width:0"></canvas>', 'body{height:100px}')],
  ['a calculated repetition count can include commas',
    build('grid-template-columns:repeat(max(2, 1 + 2), 60px);grid-auto-rows:20px')],
  ['a float after a cleared item starts in the same row',
    build('display:block;width:160px','<i></i><i></i><i></i><i></i>',
      'i{float:left;width:40px;height:18px}i:nth-child(3){clear:left}')],
  // The two glyphs before the marker are separate text runs. Allow
  // one layout unit of advance rounding per run.
  ...['horizontal-tb','vertical-lr','vertical-rl'].flatMap(mode=>
    ['ltr','rtl'].map(dir=>[
      'static position inside a Latin run in '+mode+' '+dir,
      build('display:block;position:relative;width:180px;height:180px;direction:'+dir+';font:20px/1 "Courier New"',
        'A<span style="direction:'+(dir==='rtl'?'ltr':'rtl')+'">B<i style="display:inline;position:absolute;width:18px;height:18px"></i>CD</span>',
        'body{writing-mode:'+mode+'}'), 2/64,
    ])),
  ...['vertical-lr','vertical-rl'].flatMap(mode=>[
    ['vertical item stacks lines against the '+mode+' grid direction',
      build('width:100px;writing-mode:'+mode+';grid:100px / 50px',
        '<i><i></i><br><i></i></i>',
        '#grid>i{writing-mode:'+(mode==='vertical-lr'?'vertical-rl':'vertical-lr')+
        ';padding-block:5px 3px;font:0/1 monospace}i>i{display:inline-block;width:12px;height:20px;vertical-align:top}')],
    ['vertical grid runs '+mode,build('writing-mode:'+mode+';width:100px;height:150px;grid:30px 40px/40px 50px;gap:4px')],
    ['vertical document columns run '+mode,build('display:block;width:60px;height:160px;column-count:2;column-fill:auto;column-gap:0',
      '<i></i><i></i><i></i><i></i>','body{writing-mode:'+mode+'}i{width:30px;height:80px}')],
    ['static position and physical borders in '+mode,
      build('display:block;position:relative;writing-mode:'+mode+';width:100px;height:120px;border:6px solid;border-style:solid none',
        '<i style="width:20px;height:15px"></i><i style="position:absolute;width:30px;height:10px"></i>')],
  ]),
  ['text indentation contributes to the first unbreakable segment',
    build('display:block;width:min-content;font:20px/1 Arial;text-indent:14px',
      'A<br>BB<i style="display:inline-block;width:25px;height:20px"></i>'), 2/64],
  ['clearing at a forced break follows a logical float',
    build('display:block;direction:rtl;font:16px/1 Arial',
      '<i style="float:inline-start;width:87px;height:46px"></i>abc<br clear=all><i style="display:inline-block;width:45px;height:10px"></i>')],
  ['right to left subgrid with asymmetric padding and a reversed grandchild',
    build('grid-template-columns:30px 60px 110px;direction:rtl',
      '<i><i><i></i><i></i><i></i></i></i>',
      '#grid>i,i>i:has(i){display:grid;grid-template-columns:subgrid;grid-column:1/-1}#grid>i{padding:1px 5px 2px 3px}#grid>i>i{direction:ltr}i:empty{height:20px}')],
  ...['vertical-lr','vertical-rl'].flatMap(mode=>[
    ['baseline sharing through a '+mode+' subgrid',
      build('grid-template-columns:60px 60px;place-items:baseline start;font:16px/1 Arial',
        '<i style="font-size:48px;grid-row:2">A</i><i><i>A</i></i>',
        'i{font-style:normal}#grid>i+i{display:grid;grid-template-columns:subgrid;grid-row:1/3;grid-column:2;padding-bottom:20px;writing-mode:'+mode+';place-items:start baseline}i>i{font-size:32px;grid-column:2;writing-mode:horizontal-tb}'), 2/64],
    ['percentage gap and automatic stretch in a '+mode+' subgrid',
      build('grid:40px 80px/100px 100px',
        '<i><i></i></i>',
        '#grid>i{display:grid;grid:50px/subgrid;grid-area:1/1/3/3;max-height:48px;writing-mode:'+mode+';column-gap:10%;direction:rtl}i>i{writing-mode:horizontal-tb}')],
    ['intrinsic size of a horizontal item inside a '+mode+' grid',
      build('width:max-content;writing-mode:'+mode+';font:20px/1 Arial;padding:5px',
        '<i><i>1234</i></i>',
        'i{font-style:normal;writing-mode:horizontal-tb}#grid>i{display:grid;grid-template:subgrid/subgrid;padding:5px}'), 2/64],
    ['first and last baselines in '+mode,
      build('grid:70px 70px / auto auto;font:18px/1.1 Arial;align-items:baseline',
        '<i>One</i><i>Two</i><i>Three</i><i>Four</i>',
        'i{font-style:normal}i:nth-child(even){writing-mode:'+mode+';font-size:21px}i:nth-child(n+3){align-self:last baseline}'), 2/64],
  ]),
];
const expression = `[document.getElementById('grid'), ...document.querySelectorAll('i')].map(e=>{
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
      {t:'cdp',id:1,method:'Runtime.evaluate',params:{returnByValue:true,expression}}];
    const output=execFileSync(join(root,'out/ks-engine'),[join(root,'out/assets')],{cwd:root,env:{},
      input:input.map(x=>JSON.stringify(x)).join('\n')+'\n',timeout:15000,maxBuffer:2_000_000,encoding:'utf8'})
      .trim().split('\n').map(l=>JSON.parse(l));
    const reply=output.find(x=>x.id===1);
    assert(reply?.result&&!reply.result.exceptionDetails,JSON.stringify(output));
    await page.setContent(html);
    const want=await page.evaluate(expression), got=reply.result.result.value;
    // Tolerances are per edge and only apply to the marked cases.
    const edges=([x,y,w,h])=>[x,y,x+w,y+h];
    const equal=got?.length===want.length && got.every((rect,i)=>
      rect.length===4 && edges(rect).every((v,k)=>
        Number.isFinite(v) && Math.abs(v-edges(want[i])[k])<=tolerance));
    if (!equal) failures.push({label,got,want});
  }
} finally { await browser.close(); }
assert.equal(failures.length,0,JSON.stringify(failures,null,2));
console.log('Offline CSS Grid: '+cases.length+' geometry fixtures match Chromium within their stated tolerances');
