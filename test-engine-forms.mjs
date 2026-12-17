import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// A trusted document and offline reference. No navigation or submission leaves this fixture.
const root=fileURLToPath(new URL('.',import.meta.url));
const url='https://fixture.invalid/forms';
const html='<!doctype html><meta charset=utf-8><title>Offline forms</title><main id="box"></main>';
const read='Array.from(new FormData(document.querySelector("form")), ([k,v])=>[k,typeof v==="string"?v:[v.name,v.size,v.type]])';
const cases=[
  ['associated controls and disabled fieldsets',
    '<input form="f" name="n" value="outside"><form id="f"><fieldset disabled><legend><input name="ok" value="legend"></legend><input name="skip" value="bad"></fieldset><input name="n" value="inside"></form>',
    read],
  ['successful checkbox, radio, and select controls',
    '<form><input type="checkbox" name="opt" checked><input type="checkbox" name="ignored"><input type="radio" name="r" value="first"><input type="radio" name="r" value="second" checked><select name="s" multiple><option selected>A</option><optgroup disabled><option selected>B</option></optgroup><option value="c" selected>C</option></select></form>',
    read],
  ['a focused list box keeps selection colors over important author styles',
    '<style>option{color:blue!important;background:green!important}</style>'+
    '<select multiple><option selected>A</option><option selected disabled>B</option></select>',
    `(()=>{const s=document.querySelector('select');
      const colors=()=>Array.from(s.options,o=>[getComputedStyle(o).color,getComputedStyle(o).backgroundColor]);
      const before=colors();s.focus();return [before,colors()];})()`],
  ['option group text becomes visible outside a list box',
    '<select multiple><optgroup label="group">visible when detached</optgroup></select>',
    `(()=>{const g=document.querySelector('optgroup');document.getElementById('box').appendChild(g);
      g.style.width='max-content';return g.getBoundingClientRect().width>0;})()`],
  ['hidden charset and empty file',
    '<form><input type="hidden" name="_charset_" value="bad"><input type="file" name="attachment"></form>',read],
  ['direction of an auto-direction input',
    '<form dir="rtl"><input name="q" value="hello" dir="auto" dirname="q.dir"><input name="p" value="مرحبا" dir="auto" dirname="p.dir"><textarea name="notes" dirname="notes.dir" dir="auto">hello</textarea></form>',read],
  ['direction metadata depends on the control type',
    '<form dir="rtl"><input type="hidden" name="h" value="hidden" dirname="h.dir"><input type="number" name="num" value="5" dirname="num.dir"><input type="password" name="p" value="foo" dirname="p.dir"><input type="email" name="e" value="a@b" dirname="e.dir"></form>',read],
  ['selected submitter and implicit image coordinates',
    '<form id="f"><input name="q" value="x"><button id="s" name="go" value="save">Save</button><input id="im" type="image" name="pick"></form>',
    '["s","im"].map(id=>Array.from(new FormData(document.getElementById("f"),document.getElementById(id))))'],
  ['disconnected requestSubmit does not submit',
    '<form id="f"><input name="q" value="x"><button id="s">Save</button></form>',
    `(()=>{const f=document.getElementById('f'), seen=[];
      f.addEventListener('submit',e=>{seen.push(e.type);e.preventDefault();});
      f.remove();f.requestSubmit();return seen;})()`],
  ['detached validity is silent until the form is reconnected',
    '<form id="f"><input id="q" name="q" required><button id="s">Save</button></form>',
    `(()=>{const f=document.getElementById('f'), q=document.getElementById('q'), seen=[];
      q.addEventListener('invalid',()=>seen.push('invalid'));
      f.addEventListener('submit',e=>{seen.push(e.submitter.id);e.preventDefault();});
      f.remove();f.requestSubmit(q.form.querySelector('button'));const detached=seen.slice();
      document.getElementById('box').appendChild(f);f.requestSubmit(q.form.querySelector('button'));
      q.value='ok'; f.requestSubmit(q.form.querySelector('button'));return [detached,seen];})()`],
  ['removing a form during submit prevents entry construction',
    '<form id="f"><input name="q" value="x"><button id="s">Save</button></form>',
    `(()=>{const f=document.getElementById('f'), seen=[];
      f.addEventListener('submit',e=>{seen.push([e.type,e.submitter.id]);f.remove();});
      f.addEventListener('formdata',e=>seen.push(e.type));
      f.requestSubmit(document.getElementById('s'));return seen;})()`],
  ['removing a form during formdata prevents navigation',
    '<form id="f"><input name="q" value="x"></form>',
    `(()=>{const f=document.getElementById('f'), seen=[];
      f.addEventListener('submit',e=>seen.push([e.type,e.submitter]));
      f.addEventListener('formdata',e=>{seen.push([e.type,Array.from(e.formData)]);f.remove();});
      f.requestSubmit();return seen;})()`],
  ['requestSubmit rejects non-submit buttons and foreign submitters',
    '<form id="f"><button id="not" type="button">Skip</button></form><form id="other"><button id="foreign">Other</button></form>',
    `['not','foreign'].map(id=>{try {document.getElementById('f').requestSubmit(document.getElementById(id));return 'accepted';} catch(e){return e.name;}})`],
  ['validation, canceled submit, and submitter bypass',
    '<form id="f"><input id="q" name="q" required><button id="s">Save</button><button id="b" formnovalidate>Skip validation</button></form>',
    `(()=>{const f=document.getElementById('f'), q=document.getElementById('q'), seen=[];
      q.addEventListener('invalid',e=>seen.push([e.type,e.bubbles,e.cancelable]));
      f.addEventListener('submit',e=>{seen.push([e.type,e.bubbles,e.cancelable,e.submitter?.id??null]);e.preventDefault();});
      f.addEventListener('formdata',e=>seen.push(e.type));
      f.requestSubmit(document.getElementById('s'));
      f.requestSubmit(document.getElementById('b'));
      q.value='ok'; f.requestSubmit();
      return [seen,document.activeElement?.id];})()`],
  ['disconnected form still constructs entry list',
    '<form id="f"><input name="q" value="detached"></form>',
    `(()=>{const f=document.getElementById('f');f.remove();return Array.from(new FormData(f));})()`],
  ['formdata event mutation and nested construction guard',
    '<form id="f"><input name="q" value="x"><input name="drop" value="y"></form>',
    `(()=>{const f=document.getElementById('f'), seen=[]; let eventData;
      f.addEventListener('formdata', e=>{
        eventData=e.formData;
        try { new FormData(f); } catch(error) { seen.push(error.name); }
        seen.push(e.bubbles,e.cancelable);
        eventData.delete('drop');eventData.append('added','yes');
      },{once:true});
      const data=new FormData(f);eventData.append('after','event');
      return [seen,Array.from(data),Array.from(eventData)];})()`],
];
const expression = ([,body,expr])=>`(()=>{document.getElementById("box").innerHTML=${JSON.stringify(body)};return (${expr});})()`;
const steps=[{t:'commit',url,html,metrics:{width:240,height:120,deviceScaleFactor:1}},
  ...cases.map((c,i)=>({t:'cdp',id:i+1,method:'Runtime.evaluate',params:{expression:expression(c),returnByValue:true}}))];
const out=execFileSync(join(root,'out/ks-engine'),[join(root,'out/assets')],{cwd:root,env:{},
  maxBuffer:2_000_000,timeout:15000,encoding:'utf8',input:steps.map(s=>JSON.stringify(s)).join('\n')+'\n'})
  .trim().split('\n').map(l=>JSON.parse(l));
assert(!out.some(x=>x.post||x.dialog||x.event==='Runtime.exceptionThrown'),JSON.stringify(out));
const actual=out.filter(x=>Object.hasOwn(x,'id'));
assert.deepEqual(actual.map(x=>x.id),cases.map((_,i)=>i+1));
const [packageDir, chromePath]=process.argv.slice(2);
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
  await page.route('**/*',r=>r.request().method()==='GET'&&r.request().url()===url
    ?r.fulfill({contentType:'text/html',body:html}):r.abort());
  await page.goto(url);
  const mismatches=[];
  for(const [i,c] of cases.entries()){
    const expected=await page.evaluate(expression(c));
    const reply=actual[i];
    try {
      assert(!reply.error&&!reply.result?.exceptionDetails,JSON.stringify(reply));
      assert.deepEqual(reply.result.result.value,expected,c[0]);
    } catch (e) { mismatches.push(e.message); }
  }
  assert.deepEqual(mismatches,[]);
  assert.equal(page.url(),url,'Reference left the trusted fixture');
  console.log(`Matched Chromium for ${cases.length} offline form control and submission cases`);
} finally { await browser.close(); }
