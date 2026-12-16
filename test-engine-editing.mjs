import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// A trusted local editor; no system clipboard, external page, or network host.
const root=fileURLToPath(new URL('.',import.meta.url));
const viewport={width:240,height:128};
const html=`<!doctype html><meta charset=utf-8><div id="editor" contenteditable><b>ab</b>cd</div>
<button id="next">Next</button><script>
window.log=[];
var editor=document.getElementById('editor');
for(var type of ['beforeinput','input']) editor.addEventListener(type,e=>{
  log.push([e.type,e.inputType,e.data]);
  if(e.type==='beforeinput' && e.data==='!') e.preventDefault();
});
</script>`;
const inspect=`(()=>{const s=getSelection(), a=s.anchorNode, f=s.focusNode;
  return {focus:document.activeElement.id, html:editor.innerHTML,
    anchor:a?[a.nodeName,a.textContent,s.anchorOffset]:null,
    head:f?[f.nodeName,f.textContent,s.focusOffset]:null,log};
})()`;
const setup=`editor.focus();getSelection().collapse(editor.firstChild.firstChild,1);undefined`;
const steps=[];
const call=(method,params)=>steps.push({t:'cdp',id:steps.length+1,method,params});
const read=()=>call('Runtime.evaluate',{expression:inspect,returnByValue:true});
const evalJS=expression=>call('Runtime.evaluate',{expression,returnByValue:true});
const insert=text=>call('Input.insertText',{text});
const press=(key,code,windowsVirtualKeyCode,modifiers=0)=>{
  for (const type of ['rawKeyDown','keyUp']) call('Input.dispatchKeyEvent',{type,key,code,windowsVirtualKeyCode,modifiers});
};
evalJS(setup);read();
insert('ż');read();
insert('!');read();
press('Backspace','Backspace',8);read();
press('Delete','Delete',46);read();
insert('b');read();
press('Tab','Tab',9);read();

// Rich editors leave adjacent text nodes and empty formatting spans behind.
// Check every split of the same word, including cases where each half fits.
function wrappedHeights() {
  const rows=[];
  for (const style of ['overflow-wrap:normal','overflow-wrap:anywhere','overflow-wrap:break-word','word-break:break-all']) {
    for (const width of [3.5,5.5,8.5,10.5]) {
      const word='0123456789';
      for (let split=1;split<word.length;split++) {
        for (const kind of ['empty','span','adjacent']) {
          const d=document.createElement('div');
          d.style.cssText='font:16px/20px serif;width:'+width+'ch;'+style;
          d.textContent=word.slice(0,split);
          if (kind!=='adjacent') d.appendChild(document.createElement('span'));
          (kind==='span'?d.lastChild:d).appendChild(document.createTextNode(word.slice(split)));
          document.body.appendChild(d);
          rows.push(d);
        }
      }
    }
  }
  return rows.map(d=>d.offsetHeight);
}
evalJS('('+wrappedHeights+')()');
const heightsId=steps.length;

const input=[{t:'commit',url:'https://fixture.invalid/',html,metrics:{...viewport,deviceScaleFactor:1}},...steps];
const assets=join(root,'out/assets');
const engine=spawn(join(root,'out/ks-engine'),[assets],{cwd:root,env:{},stdio:['pipe','pipe','inherit']});
const lines=createInterface({input:engine.stdout});
const deadline=setTimeout(()=>engine.kill('SIGKILL'),15000);
const output=[];
let asked=0,bytes=0;
try {
  engine.stdin.write(input.map(x=>JSON.stringify(x)).join('\n')+'\n');
  for await (const line of lines) {
    bytes+=line.length;
    assert(bytes<=2_000_000,'Fixture output budget exceeded');
    const m=JSON.parse(line);
    if(m.dialog) {
      assert.equal(m.dialog,'sync');
      assert.deepEqual(JSON.parse(m.message),{what:'editing'});
      assert.equal(++asked,1,'Expected one lazy load of the bundled editing asset');
      const text=await readFile(join(assets,'editing.js'),'utf8');
      engine.stdin.write(JSON.stringify({t:'dialog',accept:true,text:JSON.stringify({text})})+'\n');
    } else output.push(m);
    if(m.id===steps.at(-1).id) break;
  }
} finally { clearTimeout(deadline);engine.stdin.end();engine.kill(); }
assert.equal(asked,1);
const replies=output.filter(x=>Object.hasOwn(x,'id'));
assert.deepEqual(replies.map(x=>x.id),steps.map(x=>x.id));
for (const x of replies) assert(x.result&&!x.error&&!x.result.exceptionDetails,JSON.stringify(x));
assert(!output.some(x=>x.event==='Runtime.exceptionThrown'),JSON.stringify(output));
const checks=steps.filter(s=>s.params.expression===inspect).map(s=>s.id);
const got=checks.map(id=>replies.find(x=>x.id===id).result.result.value);
const [pkgPath,chromePath]=process.argv.slice(2);
assert(pkgPath&&chromePath,'Pass pinned Playwright and Chrome paths');
const pkg=resolve(pkgPath),shell=resolve(chromePath);
assert.equal(JSON.parse(await readFile(join(pkg,'package.json'),'utf8')).version,'1.65.1');
assert.match(execFileSync(shell,['--version'],{encoding:'utf8'}),/159\.0\.8154\.6/);
const {chromium}=await import(pathToFileURL(join(pkg,'index.mjs')));
const browser=await chromium.launch({executablePath:shell,chromiumSandbox:process.env.KITESURF_REFERENCE_NO_SANDBOX!=='1',
  args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
try {
  const page=await browser.newPage({viewport});
  await page.route('**/*',r=>r.abort());
  await page.setContent(html);
  const cdp=await page.context().newCDPSession(page);
  const want=[];
  for(const s of steps) {
    const reply=await cdp.send(s.method,s.params);
    assert(!reply.exceptionDetails,JSON.stringify(reply));
    if(checks.includes(s.id)) want.push(reply.result.value);
    if(s.id===heightsId) {
      assert.equal(reply.result.value.length,432);
      assert.deepEqual(replies.find(x=>x.id===heightsId).result.result.value,reply.result.value);
    }
  }
  assert.deepEqual(want.map(x=>x.html),['<b>ab</b>cd','<b>ażb</b>cd','<b>ażb</b>cd','<b>ab</b>cd','<b>a</b>cd','<b>ab</b>cd','<b>ab</b>cd']);
  assert.deepEqual(got,want);
} finally { await browser.close(); }
console.log('Unicode editing, canceled insertion, Backspace, Delete, Tab and 432 line heights match Chromium');
