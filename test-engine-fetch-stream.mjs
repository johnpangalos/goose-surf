import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join,resolve } from 'node:path';
import { fileURLToPath,pathToFileURL } from 'node:url';

// Trusted fixed byte frames only, directly over the engine's inherited pipes.
// The optional Chromium fixture builds a response from a local byte stream.
const root=fileURLToPath(new URL('.',import.meta.url));
const assets=join(root,'out/assets');
const origin='https://fixture.invalid';
const html='<!doctype html><title>Fetch streams</title><p id=status>waiting</p>';
const payload='Goose żółć 🪿';
const bytes=Buffer.from(payload,'utf8');
const parts=[bytes.subarray(0,7),bytes.subarray(7,14),bytes.subarray(14)];
const start=String.raw`
window.result={};
window.ctrl=new AbortController();
function readClones(r) {
  const b=r.clone();
  result.headers=[r.status,r.headers.get('x-fixture'),r.bodyUsed,b.bodyUsed];
  r.text().then(s=>{result.a=s;document.querySelector('#status').textContent=s},e=>result.a=e.name);
  b.text().then(s=>{result.b=s},e=>result.b=e.name);
}
function readAbort(r) {
  result.abortHeaders=r.status;
  r.text().then(s=>result.aborted=s,e=>result.aborted=e.name);
}
`;
const cases=[];
let id=0;
const send=(t,fields)=>cases.push({t,...fields});
function evaluate(expression){
  send('cdp',{id:++id,method:'Runtime.evaluate',params:{returnByValue:true,expression}});
  return id;
}
const headers=[['content-type','text/plain; charset=utf-8'],['x-fixture','stream']];
const inspect='({result,text:document.querySelector("#status").textContent})';
const begin=(id,path)=>send('fetched',{id,r:{more:true,status:200,statusText:'OK',headers,url:origin+path}});
const chunk=(id,chunk)=>send('fetched',{id,r:{more:true,chunk:chunk.toString('latin1')}});
const end=id=>send('fetched',{id,r:{end:true}});
send('commit',{html,url:origin+'/',metrics:{width:160,height:90,deviceScaleFactor:1}});
evaluate(start);
evaluate("fetch('/stream').then(readClones,e=>result.a=e.name); undefined");
begin(1,'/stream');
const early=evaluate(inspect);
chunk(1,parts[0]);chunk(1,parts[1]);
const incomplete=evaluate(inspect);
chunk(1,parts[2]);end(1);
const done=evaluate(inspect);
evaluate("fetch('/abort',{signal:ctrl.signal}).then(readAbort,e=>result.aborted=e.name); undefined");
begin(2,'/abort');
chunk(2,parts[0]);
evaluate('ctrl.abort()');
chunk(2,parts[1]);end(2);
const aborted=evaluate(inspect);
evaluate("fetch('/failure').then(r=>r.text()).then(s=>result.failed=s,e=>result.failed=e.name); undefined");
begin(3,'/failure');
chunk(3,parts[0]);
send('fetched',{id:3,r:{error:'fixture transport failure after headers'}});
const failed=evaluate(inspect);
const out=execFileSync(join(root,'out/ks-engine'),[assets],{cwd:root,env:{},maxBuffer:2_000_000,timeout:15000,encoding:'utf8',
  input:cases.map(x=>JSON.stringify(x)).join('\n')+'\n'}).trim().split('\n').map(l=>JSON.parse(l));
assert(!out.some(x=>x.event==='Runtime.exceptionThrown'),JSON.stringify(out));
const messages=out.filter(x=>x.post).map(x=>[x.post,x.data.id,x.data.url??null,x.data.stream??null]);
assert.deepEqual(messages,[['fetch',1,origin+'/stream',true],['fetch',2,origin+'/abort',true],['cancel',2,null,null],['fetch',3,origin+'/failure',true]]);
const replies=out.filter(x=>Object.hasOwn(x,'id'));
assert.deepEqual(replies.map(x=>x.id),Array.from({length:id},(_,i)=>i+1));
assert(replies.every(x=>x.result&&!x.error&&!x.result.exceptionDetails),JSON.stringify(replies));
const observed=[early,incomplete,done,aborted,failed].map(i=>replies[i-1].result.result.value);
const pending={result:{headers:[200,'stream',false,false]},text:'waiting'};
const complete={result:{...pending.result,a:payload,b:payload},text:payload};
const cancelled={result:{...complete.result,abortHeaders:200,aborted:'AbortError'},text:payload};
const transportFailed={result:{...cancelled.result,failed:'TypeError'},text:payload};
assert.deepEqual(observed,[pending,pending,complete,cancelled,transportFailed]);

const [packageDir,chromePath]=process.argv.slice(2);
if(packageDir||chromePath){
  assert(packageDir&&chromePath,'Pass pinned Playwright and Chrome paths');
  const pkg=resolve(packageDir),shell=resolve(chromePath);
  assert.equal(JSON.parse(await readFile(join(pkg,'package.json'),'utf8')).version,'1.65.1');
  assert.match(execFileSync(shell,['--version'],{encoding:'utf8'}),/159\.0\.8154\.6/);
  const {chromium}=await import(pathToFileURL(join(pkg,'index.mjs')));
  const browser=await chromium.launch({executablePath:shell,
    chromiumSandbox:process.env.KITESURF_REFERENCE_NO_SANDBOX!=='1',
    args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
  try {
    const page=await browser.newPage();
    await page.route('**/*',r=>r.abort());
    await page.setContent(html);
    await page.evaluate(start);
    await page.evaluate(headers=>{
      const stream=new ReadableStream({type:'bytes',start(c){window.source=c;}});
      readClones(new Response(stream,{headers}));
    },Object.fromEntries(headers));
    const states=[await page.evaluate(inspect)];
    for(const part of parts.slice(0,2))await page.evaluate(a=>source.enqueue(new Uint8Array(a)),[...part]);
    states.push(await page.evaluate(inspect));
    await page.evaluate(a=>{source.enqueue(new Uint8Array(a));source.close()},[...parts[2]]);
    await page.waitForFunction(()=>Object.hasOwn(result,'a')&&Object.hasOwn(result,'b'));
    states.push(await page.evaluate(inspect));
    await page.evaluate(()=>{
      const body=new ReadableStream({type:'bytes',start(c){window.source=c;}});
      readAbort(new Response(body));
      source.error(new DOMException('Aborted','AbortError'));
    });
    await page.waitForFunction(()=>Object.hasOwn(result,'aborted'));
    states.push(await page.evaluate(inspect));
    // Chromium maps a synthetic Response stream error to TypeError. That is
    // not a real Fetch AbortSignal, so compare rejection/DOM behavior here.
    // The native test still requires AbortError and a single cancel frame.
    assert.equal(states[3].result.aborted,'TypeError');
    const rejectState=x=>({...x,result:{...x.result,aborted:'rejected'}});
    assert.deepEqual(states.slice(0,3),observed.slice(0,3));
    assert.deepEqual(rejectState(states[3]),rejectState(observed[3]));
  } finally { await browser.close(); }
}
console.log('Offline streaming Fetch: headers before bytes, split UTF-8 and clones, abort and failure after headers'+(packageDir?' (Chromium local streams matched)':''));
