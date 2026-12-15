import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join,resolve } from 'node:path';
import { fileURLToPath,pathToFileURL } from 'node:url';

// Fixed same-origin fixture; emulate the local host's offset translation,
// then feed physical input through the selected child realm's pipe.
const root=fileURLToPath(new URL('.',import.meta.url));
const viewport={width:240,height:160},metrics={...viewport,deviceScaleFactor:1};
const html='<!doctype html><style>body{margin:0}iframe{position:absolute;left:30px;top:20px;width:120px;height:80px;border:4px solid black;padding:6px}</style>';
const child='<!doctype html><style>body{margin:0}button{position:absolute;left:14px;top:11px;width:58px;height:23px}</style><button id=press>Press</button><script>window.clicks=0;document.querySelector("button").onclick=()=>clicks++</script>';
const setup='window.f=document.createElement("iframe");f.srcdoc='+JSON.stringify(child)+';document.body.appendChild(f);undefined';
const inspect='({clicks, focus:document.activeElement.id})';
const point={x:65,y:51};
const outside={x:210,y:130};
const frames=[{t:'commit',html,url:'https://fixture.invalid/',metrics}];
let id=0;
function send(method,params,place=0){
  frames.push({t:'cdp',id:++id,place,method,params});
  return id;
}
const evalIn=(expression,place)=>send('Runtime.evaluate',{expression,returnByValue:true},place);
const hook=(name,argument)=>send('Host.call',{name,argument});
evalIn(setup,0);
frames.push({t:'enter',place:1,ctx:2,html:child,url:'about:srcdoc',opts:{frame:{name:''}},metrics:{width:120,height:80,deviceScaleFactor:1}},
  {t:'fetched',id:-1,r:{frameLoaded:1}});
const frameBox=hook('framePoints',{key:1,points:[0,0],inverse:false});
const hit=hook('frameAt',point);
const miss=hook('frameAt',outside);
const before=evalIn(inspect,1);
// The host normally subtracts the looked-up offset. Check that offset
// independently below so this fixture also catches geometry changes.
for(const type of ['mousePressed','mouseReleased']){
  send('Input.dispatchMouseEvent',{type,x:point.x-40,y:point.y-30,button:'left',clickCount:1,
    buttons:type==='mousePressed'?1:0},1);
}
const after=evalIn(inspect,1);
const parentClean=evalIn("!('clicks' in window)",0);
evalIn('f.remove();undefined',0);
const gone=hook('frameAt',point);
const out=execFileSync(join(root,'out/ks-engine'),[join(root,'out/assets')],{cwd:root,env:{},timeout:15000,maxBuffer:2_000_000,encoding:'utf8',input:frames.map(x=>JSON.stringify(x)).join('\n')+'\n'}).trim().split('\n').map(l=>JSON.parse(l));
assert(!out.some(x=>x.event==='Runtime.exceptionThrown'),JSON.stringify(out));
const requests=out.filter(x=>x.post==='frame'||x.post==='frameGone').map(x=>[x.post,x.data.key,x.data.place??null]);
assert.deepEqual(requests,[['frame',1,1],['frameGone',1,null]]);
let activePlace=0;
const focusPosts=[];
for(const m of out){
  if(Object.hasOwn(m,'realm'))activePlace=m.realm;
  if(m.post==='focus')focusPosts.push(activePlace);
}
assert.deepEqual(focusPosts,[1], 'Only the child reports focus to the host');
const replies=out.filter(x=>(x.result||x.error)&&Object.hasOwn(x,'id'));
assert.deepEqual(replies.map(r=>r.id),Array.from({length:id},(_,i)=>i+1));
assert(replies.every(x=>x.result&&!x.error&&!x.result.exceptionDetails),JSON.stringify(replies));
const json=i=>JSON.parse(replies[i-1].result.json);
const value=i=>replies[i-1].result.result.value;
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
  await page.setContent(html);
  await page.evaluate(setup);
  const el=page.frameLocator('iframe').locator('button');
  await el.waitFor();
  const box=await page.evaluate(()=>{const r=f.getBoundingClientRect(),s=getComputedStyle(f);return {x:r.x+parseFloat(s.borderLeftWidth)+parseFloat(s.paddingLeft),y:r.y+parseFloat(s.borderTopWidth)+parseFloat(s.paddingTop)};});
  assert.deepEqual(box,{x:40,y:30});
  assert.deepEqual(json(frameBox),[box.x,box.y]);
  assert.equal(await page.evaluate(p=>document.elementFromPoint(p.x,p.y)===f,point),true);
  assert.deepEqual(json(hit),{key:1,x:point.x-box.x,y:point.y-box.y});
  assert.equal(await page.evaluate(p=>document.elementFromPoint(p.x,p.y)===f,outside),false);
  assert.equal(json(miss),null);
  const read=()=>page.evaluate('({clicks:f.contentWindow.clicks,focus:f.contentDocument.activeElement.id})');
  assert.deepEqual(value(before),await read());
  await page.mouse.click(point.x,point.y);
  assert.deepEqual(value(after),{clicks:1,focus:'press'});
  assert.deepEqual(value(after),await read());
  assert.equal(value(parentClean),await page.evaluate("!('clicks' in window)"));
  assert.equal(value(parentClean),true);
  await page.evaluate('f.remove()');
  assert.equal(await page.evaluate(p=>document.elementFromPoint(p.x,p.y)===f,point),false);
  assert.equal(json(gone),null);
} finally { await browser.close(); }
console.log('Offline frame input: bordered and padded hit geometry, one child click and focus, and removal match Chromium');
