import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// Fixed fixture only. Native host proposals never go to an HTTP client.
const root=fileURLToPath(new URL('.',import.meta.url));
const assets=join(root,'out/assets');
const origin='https://fixture.invalid';
const url=origin+'/app/';
const routes=['/payload','/missing','/offline','/slow','/empty'];
const html='<!doctype html><title>Fetch fixture</title><p id="result">waiting</p>';
const init=String.raw`
window.results={};
window.ctrl=new AbortController();
function run(key, path, init, inspect) {
  fetch(path,init).then(inspect).then(value=>{results[key]=value},error=>{results[key]=error.name});
}
function startPayload(){
  run('payload','../payload',{method:'POST',headers:{'X-Fixture':'yes'},body:'żółć'},async r=>{
    const twin=r.clone();
    const before=r.bodyUsed;
    const value=(await r.json()).value;
    let consumed, cloned;
    try { await r.text() } catch(e) { consumed=e.name }
    try { r.clone() } catch(e) { cloned=e.name }
    const result=[r.status,r.ok,r.type,r.url,r.redirected,r.headers.get('x-fixture'),
      before,r.bodyUsed,value,(await twin.json()).value,twin.type,consumed,cloned||null];
    document.getElementById('result').textContent=value;
    return result;
  });
}
function startErrors(){
  run('missing','../missing',{},async r=>[r.status,r.ok,await r.text()]);
  run('offline','../offline',{},r=>r.status);
  run('slow','../slow',{signal:ctrl.signal},r=>r.status);
  run('before','../never',{signal:AbortSignal.abort()},r=>r.status);
  run('empty','../empty',{},async r=>[r.status,r.ok,r.body===null,await r.text(),r.bodyUsed]);
}
`;
const wanted={
  payload:[201,true,'basic',origin+'/payload',false,'yes',false,true,'żółć','żółć','basic','TypeError','TypeError'],
  missing:[404,false,'not found'],
  offline:'TypeError',
  slow:'AbortError',
  before:'AbortError',
  empty:[204,true,true,'',false],
};

const steps=[];
let seq=0;
function send(t,data={}){steps.push({t,...data});}
function evaluate(expression){
  send('cdp',{id:++seq,method:'Runtime.evaluate',params:{expression,returnByValue:true}});
  return seq;
}
const bytes=s=>Buffer.from(s,'utf8').toString('latin1');
const headers=[['content-type','application/json'],['x-fixture','yes']];
function reply(id,status,statusText,body,path,hs=headers){
  send('fetched',{id,r:{status,statusText,headers:hs,body:bytes(body),url:origin+path}});
}
send('commit',{url,html,metrics:{width:160,height:90,deviceScaleFactor:1}});
evaluate(init);
evaluate('startPayload()');
const pending=evaluate('document.getElementById("result").textContent');
reply(1,201,'Created','{"value":"żółć"}','/payload');
evaluate('startErrors()');
evaluate('ctrl.abort()');
reply(2,404,'Not Found','not found','/missing');
send('fetched',{id:3,r:{error:'fixture transport failed'}});
reply(4,200,'OK','late but canceled','/slow');
reply(5,204,'No Content','','/empty',[]);
const settled=evaluate('({results,text:document.getElementById("result").textContent})');
const out=execFileSync(join(root,'out/ks-engine'),[assets],{cwd:root,env:{},maxBuffer:2_000_000,timeout:15000,encoding:'utf8',
  input:steps.map(s=>JSON.stringify(s)).join('\n')+'\n'}).trim().split('\n').map(l=>JSON.parse(l));
assert(!out.some(x=>x.event==='Runtime.exceptionThrown'),JSON.stringify(out));
const posts=out.filter(x=>x.post==='fetch');
assert.deepEqual(out.filter(x=>x.post&&x.post!=='fetch').map(x=>[x.post,x.data.id]),[['cancel',4]]);
assert.deepEqual(posts.map(x=>[x.post,x.data.kind,x.data.id,x.data.url,x.data.method]),
  routes.map((path,i)=>['fetch','fetch',i+1,origin+path,i?'GET':'POST']));
assert.equal(posts[0].data.body,bytes('żółć'));
assert(posts[0].data.headers.some(([k,v])=>k.toLowerCase()==='x-fixture'&&v==='yes'));
const replies=out.filter(x=>Object.hasOwn(x,'id'));
assert.deepEqual(replies.map(x=>x.id),Array.from({length:seq},(_,i)=>i+1));
assert(replies.every(x=>x.result&&!x.error&&!x.result.exceptionDetails),JSON.stringify(replies));
assert.equal(replies[pending-1].result.result.value,'waiting');
assert.deepEqual(replies[settled-1].result.result.value,{results:wanted,text:'żółć'});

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
  let releaseSlow;
  try {
    const page=await browser.newPage();
    const slowGate=new Promise(resolve=>{releaseSlow=resolve});
    const seen=[];
    await page.route('**/*',async r=>{
      const req=r.request();
      if(req.url()===url&&req.method()==='GET') return r.fulfill({contentType:'text/html',body:html});
      const path=routes.find(p=>req.url()===origin+p);
      seen.push(path||req.url());
      if(!path) return r.abort();
      if(path==='/payload'){
        assert.equal(req.method(),'POST');
        assert.equal(req.postData(),'żółć');
        assert.equal(req.headers()['x-fixture'],'yes');
        return r.fulfill({status:201,headers:Object.fromEntries(headers),body:'{"value":"żółć"}'});
      }
      if(req.method()!=='GET')return r.abort();
      if(path==='/missing')return r.fulfill({status:404,body:'not found'});
      if(path==='/empty')return r.fulfill({status:204});
      if(path==='/slow') await slowGate;
      return r.abort();
    });
    await page.goto(url);
    await page.evaluate(init);
    await page.evaluate('startPayload()');
    await page.waitForFunction(()=>Object.hasOwn(results,'payload'));
    const slowSeen=page.waitForRequest(origin+'/slow',{timeout:5000});
    await page.evaluate('startErrors()');
    await Promise.all([slowSeen,page.waitForFunction(()=>Object.hasOwn(results,'before'))]);
    await page.evaluate('ctrl.abort()');
    releaseSlow();
    await page.waitForFunction(n=>Object.keys(results).length===n,Object.keys(wanted).length);
    const observed=await page.evaluate('({results,text:document.getElementById("result").textContent})');
    // DevTools interception can attach a zero-length stream to a synthetic
    // 204. Compare HTTP status/text here; the native assertion above still
    // requires an actual null body and unchanged bodyUsed.
    const emptyResult=({empty,...rest})=>({...rest,empty:[empty[0],empty[1],empty[3]]});
    assert.deepEqual({...observed,results:emptyResult(observed.results)},
      {results:emptyResult(wanted),text:'żółć'});
    assert.deepEqual(seen.sort(),[...routes].sort());
  } finally { releaseSlow?.(); await browser.close(); }
}
console.log('Offline Fetch: UTF-8 POST/DOM update, response clone and consumption, HTTP 404, transport failure, abort, and 204'+(packageDir?' (Chrome behavior matched)':''));
