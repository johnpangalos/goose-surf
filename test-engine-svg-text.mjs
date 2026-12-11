import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root=fileURLToPath(new URL('.',import.meta.url));
const viewport={width:320,height:240};
const build=(body,attrs='')=>'<!doctype html><meta charset="utf-8"><style>'+
  'body{margin:0}svg{display:block;font:20px "Liberation Mono",monospace}</style>'+
  '<svg width="320" height="240" '+attrs+'>'+body+'</svg>';
const cases=[
  ['fractional user-space positions',build('<text x="12.25" y="46.5">ABC</text>')],
  ['center anchor',build('<text x="120" y="64" text-anchor="middle">ABC</text>')],
  ['end anchor',build('<text x="120" y="64" text-anchor="end">ABC</text>')],
  ['position and rotation lists',build('<text x="20 52" y="46" dx="2 -1 3" dy="0 4" rotate="0 30 -15">ABC</text>')],
  ['independent tspan positions',build('<text x="18" y="40">A<tspan x="70" dy="12">BC</tspan></text>')],
  ['textLength scales glyphs',build('<text x="30" y="42" textLength="72" lengthAdjust="spacingAndGlyphs">ABC</text>')],
  ['scaled viewBox keeps user-space coordinates',build('<text x="20" y="40">ABC</text>','viewBox="0 0 160 120"')],
  ['straight text path with start offset',build('<defs><path id="track" d="M20 70H260"/></defs><text><textPath href="#track" startOffset="30">ABC</textPath></text>')],
  ['textLength changes only spacing by default',build('<text id="gap" x="30" y="42" textLength="72">ABC</text>')],
  ['compressed spacing uses unchanged glyph widths',build('<text x="30" y="42" textLength="30">ABC</text>')],
  ['center anchor includes the spacing in the span',build('<text x="120" y="42" text-anchor="middle" textLength="72">ABC</text>')],
  ['a single character has no gap to stretch',build('<text x="30" y="42"><tspan textLength="72">A</tspan>BC</text>')],
  ['a spaced tspan advances following text',build('<text x="30" y="42"><tspan textLength="48">AB</tspan>C</text>')],
  ['collapses interior and trailing spaces',build('<text x="22" y="42">  A   BC  </text>')],
  ['preserves explicit whitespace',build('<text x="22" y="42" xml:space="preserve">  A   BC  </text>')],
  ['Latin extended glyphs',build('<text x="22" y="42">żółć</text>')],
  ['vertical text path rotates characters',build('<defs><path id="track" d="M75 10V200"/></defs><text><textPath href="#track" startOffset="30">ABC</textPath></text>')],
];
const expression=`[...document.querySelectorAll('text,tspan,textPath')].map(e=>{
  const n=e.getNumberOfChars();
  const point=p=>[p.x,p.y];
  const positions=[];
  for(let i=0;i<n;i++) positions.push([point(e.getStartPositionOfChar(i)),point(e.getEndPositionOfChar(i)),e.getRotationOfChar(i)]);
  let invalid;
  try { e.getStartPositionOfChar(n); } catch(error) { invalid=error.name; }
  const hits=e.id==='gap'?[35,50,62,81,93].map(x=>e.getCharNumAtPosition({x,y:39})):null;
  return {n,length:e.getComputedTextLength(),sample:n>1?e.getSubStringLength(1,2):0,positions,hits,invalid};
})`;
const [packageDir,chromePath]=process.argv.slice(2);
assert(packageDir&&chromePath,'Pass pinned Playwright and Chrome paths');
const pkg=resolve(packageDir),shell=resolve(chromePath);
assert.equal(JSON.parse(await readFile(join(pkg,'package.json'),'utf8')).version,'1.65.1');
assert.match(execFileSync(shell,['--version'],{encoding:'utf8'}),/159\.0\.8154\.6/);
const font=(await readFile(join(root,'fonts/LiberationMono-Regular.ttf'))).toString('base64');
const {chromium}=await import(pathToFileURL(join(pkg,'index.mjs')));
const browser=await chromium.launch({executablePath:shell,
  chromiumSandbox:process.env.KITESURF_REFERENCE_NO_SANDBOX!=='1',
  args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
const failures=[];
const close=(a,b)=>typeof a==='number'&&typeof b==='number'?Math.abs(a-b)<=1/16:
  Array.isArray(a)&&Array.isArray(b)?a.length===b.length&&a.every((v,i)=>close(v,b[i])):
  a&&b&&typeof a==='object'&&typeof b==='object'?Object.keys(a).length===Object.keys(b).length&&Object.keys(a).every(k=>close(a[k],b[k])):a===b;
try {
  const page=await browser.newPage({viewport});
  await page.route('**/*',r=>r.abort());
  await page.evaluate(async data=>{
    const f=new FontFace('SVGFixtureMono','url(data:font/ttf;base64,'+data+')');
    document.fonts.add(await f.load());
  },font);
  for(const [label,html] of cases){
    const commands=[{t:'commit',url:'https://fixture.invalid/',html,metrics:{...viewport,deviceScaleFactor:1}},
      {t:'cdp',id:1,method:'Runtime.evaluate',params:{returnByValue:true,expression}}];
    const native=execFileSync(join(root,'out/ks-engine'),[join(root,'out/assets')],{cwd:root,env:{},
      input:commands.map(x=>JSON.stringify(x)).join('\n')+'\n',timeout:15000,maxBuffer:2_000_000,encoding:'utf8'})
      .trim().split('\n').map(l=>JSON.parse(l));
    const reply=native.find(x=>x.id===1);
    assert(reply?.result&&!reply.result.exceptionDetails,JSON.stringify(native));
    await page.setContent(html.replace('"Liberation Mono"','SVGFixtureMono'));
    await page.evaluate(()=>document.fonts.ready);
    const want=await page.evaluate(expression),got=reply.result.result.value;
    if(!close(got,want)) failures.push({label,got,want});
  }
} finally { await browser.close(); }
assert.equal(failures.length,0,JSON.stringify(failures,null,2));
console.log('Offline SVG text: '+cases.length+' fixtures match Chromium character geometry within 1/16 CSS px or degrees');
