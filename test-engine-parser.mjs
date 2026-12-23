import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// Only hand-written, passive markup. The native engine uses inherited pipes
// and the reference Chromium aborts every resource request.
const root=fileURLToPath(new URL('.',import.meta.url));
const assets=join(root,'out/assets');
const html='<!doctype html><title>DOM parser fixtures</title>';
const cases=[
  ['table fragment','table','<tr><td>one<td>two<tr><td>three'],
  ['foster parenting','div','<table>text<tr><td>cell</table>tail'],
  ['implied endings','div','<p>A<p>B<ul><li>X<li>Y</ul>'],
  ['formatting reconstruction','div','<b><i>both</b>italic</i>plain'],
  ['nesting past the depth limit','flat','<div>'.repeat(700)+'<p>deep<b>bold'],
  ['tables past the depth limit','flat','<div>'.repeat(520)+'<table>text<tr><td>cell</table>tail'],
  ['template contents','template','<p>Inert <strong>markup</strong>'],
  ['raw textarea text','textarea','&amp;<b>text</b>'],
  ['SVG HTML integration','div','<svg><foreignObject><p>HTML</p></foreignObject><linearGradient id="a"/></svg>'],
  ['XML namespace and CDATA','xml','<x xmlns="urn:base" xmlns:p="urn:part" p:id="3"><p:y><![CDATA[A<&B]]>żółć</p:y></x>'],
  ['unprefixed XML attributes','xml','<x xmlns="urn:base" id="1"><y xmlns="" id="2" /></x>'],
  ['XML processing instruction before root','xml','<?xml-example inert?><x>ok</x>'],
  ['XML prolog and line endings','xml','<?xml version="1.0"?><!--note--><?demo data?><x>a\r\nb\rc</x>'],
  ['XML qualified attributes and prefixed subtree','xml','<p:Root xmlns:p="urn:one" p:Key="VALUE"><p:Child xmlns:p="urn:two" p:Key="new"/></p:Root>'],
  ['mismatched XML tags','xml-error','<x><y></x>'],
  ['malformed XML declaration','xml-error','<?xml encoding="UTF-8"?><x/>'],
];
const inspect=(context,markup)=>{
  const dump=n=>{
    if(n.nodeType===1) {
      const children=n.content?.childNodes??n.childNodes;
      return [n.nodeName,n.localName,n.namespaceURI,
        [...n.attributes].map(a=>[a.name,a.namespaceURI,a.value]),
        [...children].map(dump)];
    }
    return [n.nodeType,n.nodeValue];
  };
  if(context==='xml'||context==='xml-error') {
    const d=new DOMParser().parseFromString(markup,'application/xml');
    // Chromium and Goose wrap error diagnostics differently. Assert that
    // both report the error, not the shape or wording of the diagnostic.
    if(context==='xml-error')return !!d.querySelector('parsererror');
    const root=d.documentElement;
    const ancestry=[...root.childNodes].map(n=>n.ownerDocument===d);
    return {root:dump(root),type:d.contentType,top:[...d.childNodes].map(n=>[n.nodeName,n.nodeType]),
      text:root.textContent,ancestry};
  }
  const element=document.createElement(context==='flat'?'div':context);
  element.innerHTML=markup;
  if(context==='flat')return element.innerHTML;
  return [...(element.content?.childNodes??element.childNodes)].map(dump);
};
const expressions=cases.map(([,context,source])=>'('+inspect.toString()+')('+JSON.stringify(context)+','+JSON.stringify(source)+')');
const frames=[{t:'commit',url:'https://fixture.invalid/',html,metrics:{width:160,height:90,deviceScaleFactor:1}},...expressions.map((expression,i)=>({
  t:'cdp',id:i+1,method:'Runtime.evaluate',params:{returnByValue:true,expression}
}))];
const results=execFileSync(join(root,'out/ks-engine'),[assets],{
  input:frames.map(f=>JSON.stringify(f)).join('\n')+'\n',cwd:root,env:{},
  timeout:15000,maxBuffer:2_000_000,encoding:'utf8'
}).trim().split('\n').map(l=>JSON.parse(l));
assert(!results.some(x=>x.post||x.event==='Runtime.exceptionThrown'),JSON.stringify(results));
const replies=results.filter(x=>Object.hasOwn(x,'id'));
assert.deepEqual(replies.map(r=>r.id),expressions.map((_,i)=>i+1));
const got=replies.map(r=>{
  assert(r.result&&!r.error&&!r.result.exceptionDetails,JSON.stringify(r));
  return r.result.result.value;
});
const [packageDir, chromePath]=process.argv.slice(2);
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
  const failures=[];
  for(const [i,[name]] of cases.entries()){
    const want=await page.evaluate(expressions[i]);
    try {assert.deepEqual(got[i],want,name);}
    catch(e){ failures.push(e.message); }
  }
  assert.equal(failures.length,0,failures.join('\n\n'));
} finally {
  await browser.close();
}
console.log('Offline DOM parsing: '+cases.length+' HTML and XML fixture trees match Chrome');
