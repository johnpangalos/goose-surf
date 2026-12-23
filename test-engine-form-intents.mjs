import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// One trusted fixture plus an intercepted destination. No request leaves either runner.
const root=fileURLToPath(new URL('.',import.meta.url));
const origin='https://fixture.invalid';
const url=origin+'/forms';
const html='<!doctype html><meta charset=utf-8><title>Form intent</title><main id="box"></main>';
const field='<input name="q" value="żółć + &amp;"><textarea name="note">a\nb</textarea>';
// HTML Standard: the formdata callback runs before reading method, action and enctype.
const specification=new Map([
  ['late action and field mutation',[
    {url:origin+'/result',method:'POST',contentType:'application/x-www-form-urlencoded',body:'q=changed&note=a%0D%0Ab&last=yes'},
    {url:origin+'/unused',method:'POST',contentType:'application/x-www-form-urlencoded',body:'q=changed&note=a%0D%0Ab&last=yes'},
  ]],
  ['late method and enctype mutation',[
    {url:origin+'/result?q=last&note=a%0D%0Ab',method:'GET',contentType:'',body:''},
    {url:origin+'/result',method:'POST',contentType:'text/plain',body:'q=last&note=a%0D%0Ab'},
  ]],
]);
const cases=[
  ['GET replaces the old query',`<form action="/result?old=1">${field}<button id="s" name="submit" value="save">Save</button></form>`,'s'],
  ['GET leaves the original action URL unchanged','<form action="/result?old=1"><input name="q" value="one"><input name="q" value="two"></form>',null,
    "const original=new URL(form.getAttribute('action'),document.baseURI);const before=original.href;",false,
    "if(original.search!=='?old=1'||original.href!==before)throw Error('GET mutated the original URL');"],
  ['GET replaces an uncached long query','<form action="/result?old='+'a'.repeat(513)+'"><input name="q" value="long"></form>'],
  ['submitter overrides action and method',`<form action="/unused">${field}<button id="s" formaction="/result" formmethod="POST" name="submit" value="save">Save</button></form>`,'s'],
  ['plain-text POST normalizes newlines',`<form method="post" action="/result" enctype="text/plain">${field}</form>`],
  ['multipart POST including an empty file',`<form method="post" action="/result" enctype="multipart/form-data">${field}<input type="file" name="upload"></form>`],
  ['submit event can change the method and action before serialization',`<form action="/unused">${field}</form>`,null,`form.addEventListener('submit',()=>{form.method='post';form.action='/result';});`],
  ['late action and field mutation',`<form action="/unused" method="post">${field}</form>`,null,`form.addEventListener('formdata',e=>{form.action='/result';e.formData.set('q','changed');e.formData.append('last','yes');});`],
  ['late method and enctype mutation',`<form action="/result" method="post" enctype="text/plain">${field}</form>`,null,`form.addEventListener('formdata',e=>{form.method='get';form.enctype='application/x-www-form-urlencoded';e.formData.set('q','last');});`],
  ['missing action uses document URL, not base URL',`<base href="/other/"><form>${field}</form>`],
  ['submit bypasses validation and lacks a submitter',`<form method="post" action="/result"><input name="required" required><button name="button" value="yes">Save</button></form>`,null,'',true],
];
const expression=([,body,button,hook,legacy,after])=>`(()=>{document.getElementById('box').innerHTML=${JSON.stringify(body)};
  const form=document.querySelector('form');${hook||''}
  ${legacy?'form.submit()':button?`form.requestSubmit(document.getElementById(${JSON.stringify(button)}))`:'form.requestSubmit()'};${after||''}})()`;
const steps=cases.flatMap((c,i)=>[{t:'commit',url,html,metrics:{width:240,height:120,deviceScaleFactor:1}},
  {t:'cdp',id:i+1,method:'Runtime.evaluate',params:{expression:expression(c),returnByValue:true}}]);
const msgs=execFileSync(join(root,'out/ks-engine'),[join(root,'out/assets')],{cwd:root,env:{},
  maxBuffer:2_000_000,timeout:15000,encoding:'utf8',input:steps.map(s=>JSON.stringify(s)).join('\n')+'\n'})
  .trim().split('\n').map(l=>JSON.parse(l));
assert(!msgs.some(x=>x.dialog||x.error||x.result?.exceptionDetails||x.event==='Runtime.exceptionThrown'),JSON.stringify(msgs));
const intents=msgs.filter(x=>x.post);
assert.deepEqual(intents.map(x=>x.post),cases.map(()=>'navigate'));
const normalize=(url,method,contentType,bytes)=>{
  let body=bytes?.toString('utf8')??'';
  if(bytes)assert(Buffer.from(body,'utf8').equals(bytes),'Invalid UTF-8 body');
  if(contentType.startsWith('multipart/form-data; boundary=')){
    const boundary=contentType.slice('multipart/form-data; boundary='.length);
    assert(body.startsWith('--'+boundary+'\r\n')&&body.endsWith('--'+boundary+'--\r\n'));
    body=body.replaceAll('--'+boundary,'--BOUNDARY');contentType='multipart/form-data';
  }
  return {url,method,contentType,body};
};
const [packageDir, chromePath]=process.argv.slice(2);
assert(packageDir&&chromePath,'Pass both pinned Playwright and Chrome paths');
const pkg=resolve(packageDir),shell=resolve(chromePath);
assert.equal(JSON.parse(await readFile(join(pkg,'package.json'),'utf8')).version,'1.65.1');
assert.match(execFileSync(shell,['--version'],{encoding:'utf8'}),/159\.0\.8154\.6/);
const {chromium}=await import(pathToFileURL(join(pkg,'index.mjs')));
const browser=await chromium.launch({executablePath:shell,chromiumSandbox:process.env.KITESURF_REFERENCE_NO_SANDBOX!=='1',
  args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
try {
  const page=await browser.newPage();
  let resolveIntent;
  await page.route('**/*',route=>{
    const req=route.request(), u=new URL(req.url());
    if(req.url()===url&&req.method()==='GET')return route.fulfill({contentType:'text/html',body:html});
    if(u.origin===origin&&['/result','/forms','/unused'].includes(u.pathname)&&resolveIntent){
      resolveIntent(normalize(req.url(),req.method(),req.headers()['content-type']||'',req.postDataBuffer()));
      resolveIntent=null;return route.fulfill({status:204});
    }
    return route.abort();
  });
  const errors=[];
  for(const [i,c] of cases.entries()){
    await page.goto(url);
    const intent=new Promise(resolve=>{resolveIntent=resolve;});
    await page.evaluate(expression(c));
    let timer;
    const expected=await Promise.race([intent,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error(c[0]+': no Chromium intent')),3000);})]).finally(()=>clearTimeout(timer));
    const a=intents[i].data;
    const actual=normalize(a.url,a.method||'GET',a.contentType||'',a.body==null?null:Buffer.from(a.body,'latin1'));
    const divergence=specification.get(c[0]);
    try {
      if(divergence){
        const [standard,pinnedChrome]=divergence;
        assert.deepEqual(expected,pinnedChrome,c[0]+' (known Chromium divergence)');
        assert.deepEqual(actual,standard,c[0]+' (HTML submission algorithm)');
      } else assert.deepEqual(actual,expected,c[0]);
    } catch(e){errors.push(e.message);}
  }
  assert.deepEqual(errors,[]);
  console.log(`Matched Chromium for ${cases.length-specification.size} offline form intents and verified ${specification.size} HTML Standard divergences`);
} finally { await browser.close(); }
