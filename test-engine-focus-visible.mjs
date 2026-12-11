import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { colors } from './tools/reference-png.mjs';

const root = fileURLToPath(new URL('.', import.meta.url));
const viewport = {width: 240, height: 100};
const html = '<!doctype html><meta charset=utf-8><style>' +
  'body{margin:0;background:white}.item{position:absolute;top:24px;width:42px;height:24px;' +
  'background:#485768;box-sizing:border-box;appearance:none;padding:0;border:0;border-radius:0;outline:none;caret-color:transparent}' +
  '.item:focus-visible{outline:2px solid #e62f42;outline-offset:3px}' +
  '#one{left:24px}#two{left:88px}#entry{left:152px}</style>' +
  '<div class=item id=one tabindex=0></div><div class=item id=two tabindex=0></div>' +
  '<input class=item id=entry aria-label=Entry>';
const inspect = '({active:document.activeElement.id,visible:[...document.querySelectorAll(".item:focus-visible")].map(e=>e.id)})';
const steps = [];
const checks = [];
const call = (method, params) => steps.push({t:'cdp', id:steps.length+1, method, params});
const evaluate = expression => call('Runtime.evaluate',{expression,returnByValue:true});
const shot = () => call('Page.captureScreenshot',{format:'png'});
const read = (label, active, visible=[]) => {
  const id = steps.length + 1;
  evaluate(inspect);
  shot();
  checks.push({label,id,expected:{active,visible}});
};
const key = (key, windowsVirtualKeyCode) => {
  for (const type of ['rawKeyDown','keyUp']) call('Input.dispatchKeyEvent',{type,key,code:key,windowsVirtualKeyCode});
};
const click = x => {
  for (const type of ['mousePressed','mouseReleased']) call('Input.dispatchMouseEvent',
    {type,x,y:35,button:'left',clickCount:1,buttons:type==='mousePressed'?1:0});
};
read('before focus','');
key('Tab',9);
read('Tab to the first box','one',['one']);
click(107);
read('mouse transfers focus without ring','two');
evaluate("document.getElementById('one').focus()");
read('programmatic transfer from hidden focus','one');
key('ArrowRight',39);
read('keyboard lights existing focus without moving it','one',['one']);
evaluate("document.getElementById('two').focus()");
read('programmatic transfer from visible focus','two',['two']);
click(173);
read('mouse focus shows ring for text entry','entry',['entry']);
click(45);
read('mouse focus on box removes the entry ring','one');
key('Tab',9);
read('Tab shows ring after mouse focus','two',['two']);

const [pkgPath,chromePath]=process.argv.slice(2);
assert(pkgPath&&chromePath,'Pass pinned Playwright and Chrome paths');
const pkg=resolve(pkgPath),shell=resolve(chromePath);
assert.equal(JSON.parse(await readFile(join(pkg,'package.json'),'utf8')).version,'1.65.1');
assert.match(execFileSync(shell,['--version'],{encoding:'utf8'}),/159\.0\.8154\.6/);
const {chromium}=await import(pathToFileURL(join(pkg,'index.mjs')));
const assets=join(root,'out/assets');
const commands=[{t:'commit',url:'https://fixture.invalid/',html,metrics:{...viewport,deviceScaleFactor:1}},...steps];
const output=execFileSync(join(root,'out/ks-engine'),[assets],{cwd:root,env:{},
  input:commands.map(x=>JSON.stringify(x)).join('\n')+'\n',timeout:15000,maxBuffer:2_000_000,encoding:'utf8'})
  .trim().split('\n').map(l=>JSON.parse(l));
assert(!output.some(x=>x.dialog||x.event==='Runtime.exceptionThrown'),JSON.stringify(output));
const replies=output.filter(x=>Object.hasOwn(x,'id'));
assert.deepEqual(replies.map(x=>x.id),steps.map(x=>x.id));
for (const x of replies) assert(x.result&&!x.error&&!x.result.exceptionDetails,JSON.stringify(x));

const browser=await chromium.launch({executablePath:shell,chromiumSandbox:process.env.KITESURF_REFERENCE_NO_SANDBOX!=='1',
  args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
const failures=[];
try {
  const page=await browser.newPage({viewport});
  await page.route('**/*',r=>r.abort());
  await page.setContent(html);
  const cdp=await page.context().newCDPSession(page);
  const pixels=png=>colors(png,viewport.width,viewport.height);
  for (const step of steps) {
    const want=await cdp.send(step.method,step.params);
    assert(!want.exceptionDetails,JSON.stringify(want));
    const read=checks.find(x=>x.id===step.id), image=checks.find(x=>x.id+1===step.id);
    const got=replies[step.id-1].result;
    if (read) {
      assert.deepEqual(want.result.value,read.expected,read.label+' (reference fixture)');
      if (JSON.stringify(got.result.value)!==JSON.stringify(want.result.value))
        failures.push({label:read.label,got:got.result.value,want:want.result.value});
    }
    if (image && !pixels(Buffer.from(got.data,'base64')).equals(pixels(Buffer.from(want.data,'base64'))))
      failures.push({label:image.label,screenshotMismatch:true});
  }
} finally { await browser.close(); }
assert.equal(failures.length,0,JSON.stringify(failures,null,2));
console.log('Offline focus-visible: nine modality, focus transfer and text-entry states match Chromium, including every RGB pixel');
