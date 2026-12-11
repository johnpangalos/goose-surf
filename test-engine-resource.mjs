import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// Only a fixed response is supplied over stdio. No network host is launched.
const root=fileURLToPath(new URL('.',import.meta.url));
const assets=join(root,'out/assets');
const origin='https://fixture.invalid';
const url=origin+'/app/';
const resource=origin+'/payload';
const html='<!doctype html><title>XHR fixture</title>';
const arm=`(() => {
  window.events=[];
  window.req=new XMLHttpRequest();
  for (const t of ['readystatechange','loadstart','progress','load','abort','loadend','error'])
    req.addEventListener(t,()=>events.push([t,req.readyState,req.status]));
  req.open('GET','../payload');
})()`;
const state='({events,state:req.readyState,status:req.status,text:req.responseText})';
const abortOnStart="req.addEventListener('loadstart',()=>req.abort(),{once:true});req.send();";
const steps=[];
let id=0;
function send(t,data={}){steps.push({t,...data});}
function evaluate(expression){send('cdp',{id:++id,method:'Runtime.evaluate',params:{expression,returnByValue:true}});}
const reply=(id,text)=>send('fetched',{id,r:{status:200,statusText:'OK',
  headers:[['content-type','text/plain; charset=utf-8']],body:text,url:resource}});
send('commit',{url,html,metrics:{width:160,height:90,deviceScaleFactor:1}});
evaluate(arm);
evaluate('req.abort()');
evaluate(state);
evaluate(arm);
evaluate('req.send()');
evaluate('req.abort()');
reply(1,'This response follows cancellation');
evaluate(state);
evaluate(arm);
evaluate('req.send()');
reply(2,'Offline payload');
evaluate(state);
evaluate('req.abort()');
evaluate(state);
evaluate("req.open('GET','../payload')");
evaluate(abortOnStart);
evaluate(state);

const out=execFileSync(join(root,'out/ks-engine'),['--allow-files',assets,
  '--output-limit','2000000','--',assets],{cwd:root,env:{},timeout:15000,encoding:'utf8',
  input:steps.map(s=>JSON.stringify(s)).join('\n')+'\n'}).trim().split('\n').map(l=>JSON.parse(l));
assert(!out.some(x=>x.event==='Runtime.exceptionThrown'),JSON.stringify(out));
assert.deepEqual(out.filter(x=>x.post).map(x=>[x.post,x.data.id,x.data.url,x.data.method]),
  [['fetch',1,resource,'GET'],['fetch',2,resource,'GET']]);
const replies=out.filter(x=>Object.hasOwn(x,'id'));
assert.deepEqual(replies.map(x=>x.id),Array.from({length:id},(_,i)=>i+1));
assert(replies.every(x=>x.result&&!x.error),JSON.stringify(replies));
const rx=replies.filter(x=>x.result.result?.value?.events).map(x=>x.result.result.value);
const rs=(state,status=0)=>['readystatechange',state,status];
const opened=rs(1);
const started=['loadstart',1,0];
const done=[opened,started,rs(2,200),rs(3,200),rs(4,200)];
const complete={events:[...done,['progress',4,200],['load',4,200],['loadend',4,200]],
  state:4,status:200,text:'Offline payload'};
const expectations=[
  {events:[opened],state:1,status:0,text:''},
  {events:[opened,started,rs(4),['abort',4,0],['loadend',4,0]],state:0,status:0,text:''},
  complete,
  {events:complete.events,state:0,status:0,text:''},
  {events:[...complete.events,opened,started,rs(4),['abort',4,0],['loadend',4,0]],
    state:0,status:0,text:''}
];
// Timing of the progress event relative to DONE is implementation-dependent;
// compare the stable event order and state without requiring a wire-timing match.
const stable = v => ({...v,events:v.events.filter(e=>e[0]!=='progress')});
assert.deepEqual(rx.map(stable),expectations.map(stable));

const [packageDir, chromePath]=process.argv.slice(2);
if(packageDir||chromePath){
  assert(packageDir&&chromePath,'Pass both pinned Playwright and Chrome paths');
  const pkg=resolve(packageDir),shell=resolve(chromePath);
  assert.equal(JSON.parse(await readFile(join(pkg,'package.json'),'utf8')).version,'1.65.1');
  assert.match(execFileSync(shell,['--version'],{encoding:'utf8'}),/159\.0\.8154\.6/);
  const {chromium}=await import(pathToFileURL(join(pkg,'index.mjs')));
  const browser=await chromium.launch({executablePath:shell,
    chromiumSandbox:process.env.KITESURF_REFERENCE_NO_SANDBOX!=='1',
    args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
  try {
    const page=await browser.newPage();
    await page.route('**/*',r=>{
      if(r.request().method()!=='GET')return r.abort();
      if(r.request().url()===url)return r.fulfill({contentType:'text/html',body:html});
      if(r.request().url()===resource)return r.fulfill({contentType:'text/plain',body:'Offline payload'});
      return r.abort();
    });
    await page.goto(url);
    const got=[];
    await page.evaluate(arm);
    await page.evaluate('req.abort()');
    got.push(await page.evaluate(state));
    await page.evaluate(arm);
    await page.evaluate('req.send(); req.abort();');
    got.push(await page.evaluate(state));
    await page.evaluate(arm);
    await page.evaluate('req.send()');
    await page.waitForFunction(()=>req.readyState===4);
    got.push(await page.evaluate(state));
    await page.evaluate('req.abort()');
    got.push(await page.evaluate(state));
    await page.evaluate("req.open('GET','../payload')");
    await page.evaluate(abortOnStart);
    got.push(await page.evaluate(state));
    assert.deepEqual(got.map(stable),expectations.map(stable));
  } finally { await browser.close(); }
}
console.log('Offline XHR: unsent, pending and completed aborts, canceled response ignored, subsequent response works'+(packageDir?' (Chrome behavior matched)':''));
