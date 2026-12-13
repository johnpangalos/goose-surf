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
const cases = [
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
    ['vertical grid runs '+mode,build('writing-mode:'+mode+';width:100px;height:150px;grid:30px 40px/40px 50px;gap:4px')],
    ['vertical document columns run '+mode,build('display:block;width:60px;height:160px;column-count:2;column-fill:auto;column-gap:0',
      '<i></i><i></i><i></i><i></i>','body{writing-mode:'+mode+'}i{width:30px;height:80px}')],
    ['static position and physical borders in '+mode,
      build('display:block;position:relative;writing-mode:'+mode+';width:100px;height:120px;border:6px solid;border-style:solid none',
        '<i style="width:20px;height:15px"></i><i style="position:absolute;width:30px;height:10px"></i>')],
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
