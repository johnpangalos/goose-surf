import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join,resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath,pathToFileURL } from 'node:url';
import { colors } from './tools/reference-png.mjs';

// Only a trusted local document. Emulate the host's PNG relay rather than
// starting the network host or loading URLs.
const root=fileURLToPath(new URL('.',import.meta.url));
const viewport={width:160,height:100};
const pageHTML='<!doctype html><style>body{margin:0;background:#f0d0a0}iframe{position:absolute;left:30px;top:20px;width:80px;height:50px;border:4px solid #221144;padding:6px}</style>';
const childHTML='<!doctype html><style>body{margin:0;background:#88aaff}#mark{width:24px;height:20px;background:#a83010}</style><div id=mark></div>';
const setup='window.f=document.createElement("iframe");f.srcdoc='+JSON.stringify(childHTML)+';document.body.appendChild(f);undefined';
const recolor=`document.querySelector('#mark').style.background='#208030';undefined`;
const points=[[0,0],[32,24],[37,28],[40,30],[63,49],[64,49],[119,79],[120,79],[131,81]];
const engine=spawn(join(root,'out/ks-engine'),[join(root,'out/assets')],{cwd:root,env:{},stdio:['pipe','pipe','inherit']});
const lines=createInterface({input:engine.stdout})[Symbol.asyncIterator]();
const stop=setTimeout(()=>engine.kill('SIGKILL'),15000);
const requests=[];
let id=0,outputBytes=0;
function send(x){engine.stdin.write(JSON.stringify(x)+'\n');}
async function call(method,params,place=0){
  const n=++id;
  send({t:'cdp',id:n,method,params,place});
  for(;;){
    const line=await lines.next();
    assert(!line.done,'Engine ended before responding to '+method);
    outputBytes+=line.value.length;
    assert(outputBytes<=2_000_000,'Fixture output budget exceeded');
    const m=JSON.parse(line.value);
    assert.notEqual(m.event,'Runtime.exceptionThrown',JSON.stringify(m));
    if(m.post)requests.push(m);
    if(!Object.hasOwn(m,'id'))continue;
    assert.equal(m.id,n);
    assert(m.result&&!m.error&&!m.result.exceptionDetails,JSON.stringify(m));
    return m.result;
  }
}
const evaluate=(expression,place)=>call('Runtime.evaluate',{expression,returnByValue:true},place);
const capture=place=>call('Page.captureScreenshot',{format:'png'},place);
const relay=data=>call('Host.call',{name:'frameImage',argument:{key:1,data}});
const samples=[];
try {
  send({t:'commit',url:'https://fixture.invalid/',html:pageHTML,metrics:{...viewport,deviceScaleFactor:1}});
  const clean=(await capture(0)).data;
  await evaluate(setup,0);
  const opening=requests.find(x=>x.post==='frame');
  assert.deepEqual([opening.data.key,opening.data.url,opening.data.place,opening.data.width,opening.data.height],[1,'about:srcdoc',1,80,50]);
  send({t:'enter',place:1,ctx:2,url:'about:srcdoc',html:childHTML,opts:{frame:{name:''}},metrics:{width:80,height:50,deviceScaleFactor:1}});
  send({t:'fetched',id:-1,r:{frameLoaded:1}});
  await relay((await capture(1)).data);
  samples.push((await capture(0)).data);
  await evaluate(recolor,1);
  await relay((await capture(1)).data);
  samples.push((await capture(0)).data);
  await evaluate('f.remove();undefined',0);
  samples.push((await capture(0)).data);
  assert.equal(samples[2],clean,'Removal restores the exact original PNG');
  assert(requests.some(m=>m.post==='frameGone'&&m.data.key===1));
} finally { clearTimeout(stop);engine.stdin.end();engine.kill(); }
const [pkgPath,chromePath]=process.argv.slice(2);
assert(pkgPath&&chromePath,'Pass pinned Playwright and Chrome paths');
const pkg=resolve(pkgPath),shell=resolve(chromePath);
assert.equal(JSON.parse(await readFile(join(pkg,'package.json'),'utf8')).version,'1.65.1');
assert.match(execFileSync(shell,['--version'],{encoding:'utf8'}),/159\.0\.8154\.6/);
const {chromium}=await import(pathToFileURL(join(pkg,'index.mjs')));
const browser=await chromium.launch({executablePath:shell,chromiumSandbox:process.env.KITESURF_REFERENCE_NO_SANDBOX!=='1',args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
try {
  const page=await browser.newPage({viewport});
  await page.route('**/*',r=>r.abort());
  await page.setContent(pageHTML);
  await page.evaluate(setup);
  const child=page.frameLocator('iframe').locator('#mark');
  await child.waitFor();
  const want=[await page.screenshot()];
  await child.evaluate(el=>el.style.background='#208030');
  want.push(await page.screenshot());
  await page.evaluate('f.remove()');
  want.push(await page.screenshot());
  const pixels=png=>colors(png,viewport.width,viewport.height);
  const got=samples.map(s=>pixels(Buffer.from(s,'base64')));
  const expected=want.map(pixels);
  const at=(rgb,x,y)=>rgb.subarray((y*viewport.width+x)*3,(y*viewport.width+x)*3+3).toString('hex');
  assert.deepEqual(got.map(rgb=>at(rgb,40,30)),['a83010','208030','f0d0a0']);
  for(let i=0;i<got.length;i++){
    assert.deepEqual(points.map(([x,y])=>at(got[i],x,y)),points.map(([x,y])=>at(expected[i],x,y)));
    assert(got[i].equals(expected[i]),'Full viewport differs in snapshot '+i);
  }
} finally { await browser.close(); }
console.log('Offline frame paint: three full RGB screenshots match Chromium on initial render, repaint, and removal');
