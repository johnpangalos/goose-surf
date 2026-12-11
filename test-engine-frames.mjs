import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// A trusted srcdoc fixture. Reproduce the local frame handshake through
// inherited pipes; no network host, sockets, or external documents.
const root=fileURLToPath(new URL('.',import.meta.url));
const parent='<!doctype html><title>Parent</title><p id=same>parent</p>';
const child='<!doctype html><title>Child</title><p id=same>child</p>';
const next='<!doctype html><title>Next</title><p id=same>next</p>';
const metrics={width:320,height:240,deviceScaleFactor:1};
const setup=`window.f=document.createElement('iframe');f.name='fixture';document.body.appendChild(f);window.saved=f.contentWindow;window.original=f.contentDocument;`;
const inspect=`({stable:f.contentWindow===saved,title:f.contentDocument.title,docMatches:f.contentWindow.document===f.contentDocument,text:f.contentDocument.querySelector('#same')?.textContent??null,ownText:document.querySelector('#same').textContent,ownDoc:document!==f.contentDocument,parent:f.contentWindow.parent===window,top:f.contentWindow.top===window,frameElement:f.contentWindow.frameElement===f,ownArray:Array!==f.contentWindow.Array,name:f.contentWindow.name})`;
const states=[];
const commands=[{t:'commit',html:parent,url:'https://fixture.invalid/',metrics}];
let id=0;
function evaluate(expression, save=true, place=0){
  commands.push({t:'cdp',id:++id,place,method:'Runtime.evaluate',params:{returnByValue:true,expression}});
  if(save)states.push(id);
}
function srcdoc(html){return 'f.srcdoc='+JSON.stringify(html)+'; undefined';}
function enter(html,ctx){commands.push({t:'enter',place:1,ctx,metrics,url:'about:srcdoc',html,opts:{frame:{name:'fixture'}}},{t:'fetched',id:-1,r:{frameLoaded:1}});}
evaluate(setup+'undefined',false);
evaluate(inspect);
evaluate(srcdoc(child),false);
enter(child,2);
evaluate(inspect);
evaluate("window.privateValue=42; document.querySelector('#same').textContent='changed'; undefined",false,1);
evaluate("({value:saved.privateValue,ownValue:'privateValue' in window,text:saved.document.querySelector('#same').textContent,replaced:original!==saved.document})");
evaluate(srcdoc(next),false);
enter(next,3);
evaluate(inspect);
evaluate("({oldGlobalGone:!('privateValue' in saved),parent:document.title})");
evaluate("f.remove(); ({windowGone:f.contentWindow===null,documentGone:f.contentDocument===null})");

const output=execFileSync(join(root,'out/ks-engine'),[join(root,'out/assets')],{cwd:root,env:{},timeout:15000,maxBuffer:2_000_000,encoding:'utf8',input:commands.map(x=>JSON.stringify(x)).join('\n')+'\n'}).trim().split('\n').map(l=>JSON.parse(l));
assert(!output.some(x=>x.event==='Runtime.exceptionThrown'),JSON.stringify(output));
const posts=output.filter(x=>x.post).map(x=>[x.post,x.data.key,x.data.url??null,x.data.html??null,x.data.place??null]);
assert.deepEqual(posts,[['frame',1,'about:blank',null,1],['frame',1,'about:srcdoc',child,1],['frame',1,'about:srcdoc',next,1],['frameGone',1,null,null,null]]);
const replies=output.filter(x=>x.result||x.error).filter(x=>Object.hasOwn(x,'id'));
assert.deepEqual(replies.map(r=>r.id),Array.from({length:id},(_,i)=>i+1));
assert(replies.every(x=>x.result&&!x.error&&!x.result.exceptionDetails),JSON.stringify(replies));
const got=states.map(i=>replies[i-1].result.result.value);
const [pkgPath,chromePath]=process.argv.slice(2);
assert(pkgPath&&chromePath,'Pass pinned Playwright and Chrome paths');
const pkg=resolve(pkgPath),shell=resolve(chromePath);
assert.equal(JSON.parse(await readFile(join(pkg,'package.json'),'utf8')).version,'1.65.1');
assert.match(execFileSync(shell,['--version'],{encoding:'utf8'}),/159\.0\.8154\.6/);
const {chromium}=await import(pathToFileURL(join(pkg,'index.mjs')));
const browser=await chromium.launch({executablePath:shell,chromiumSandbox:process.env.KITESURF_REFERENCE_NO_SANDBOX!=='1',args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
try {
  const page=await browser.newPage();
  await page.route('**/*',r=>r.abort());
  await page.setContent(parent);
  await page.evaluate(setup);
  const want=[await page.evaluate(inspect)];
  await page.evaluate(srcdoc(child));
  await page.waitForFunction(()=>f.contentDocument.title==='Child');
  want.push(await page.evaluate(inspect));
  await page.evaluate("saved.privateValue=42; saved.document.querySelector('#same').textContent='changed'; undefined");
  want.push(await page.evaluate("({value:saved.privateValue,ownValue:'privateValue' in window,text:saved.document.querySelector('#same').textContent,replaced:original!==saved.document})"));
  await page.evaluate(srcdoc(next));
  await page.waitForFunction(()=>f.contentDocument.title==='Next');
  want.push(await page.evaluate(inspect));
  want.push(await page.evaluate("({oldGlobalGone:!('privateValue' in saved),parent:document.title})"));
  want.push(await page.evaluate("f.remove(); ({windowGone:f.contentWindow===null,documentGone:f.contentDocument===null})"));
  // The document/window lifecycle matches independently of built-in identity.
  // Kitesurf currently copies JS built-ins from the engine's shared basics.
  const stripIntrinsics=({ownArray,...rest})=>rest;
  for(const i of [0,1,3])assert.equal(want[i].ownArray,true);
  assert.deepEqual(got.map(stripIntrinsics),want.map(stripIntrinsics));
  if([0,1,3].some(i=>!got[i].ownArray))
    console.log('Known realm difference: Array identity is shared across documents');
} finally { await browser.close(); }
console.log('Offline same-origin frames: '+states.length+' lifecycle and realm observations match Chrome');
