import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { colors } from './tools/reference-png.mjs';

// Deterministic local geometry and paint, not a network-host test.
const root = fileURLToPath(new URL('.', import.meta.url));
const viewport = {width: 320, height: 240};
const fixture=inner=>`<!doctype html><style>
  body{margin:0}button,input,span{appearance:none;display:inline-block;margin:7px;
  padding:0;width:24px;height:24px;border:0;border-radius:0;background:#485768;vertical-align:top}
  :focus{outline:none}:focus-visible{outline:2px solid #e62f42;outline-offset:2px}
  :checked{background:#24805f}</style><button id=before></button>${inner}<button id=after></button>`;
const button=(id,attrs='')=>`<button id="${id}" ${attrs}></button>`;
const anchor=button('anchor','tabindex="-1"');
const cases=[
  ['move forward from negative tabindex',fixture(button('near')+anchor+button('target')),'anchor',['Tab'],['target']],
  ['move backward from negative tabindex',fixture(button('target')+anchor+button('near')),'anchor',['Shift+Tab'],['target']],
  ['keep positive tabindex in tree search',fixture(button('begin','tabindex="1"')+anchor+button('target','tabindex="7"')),'anchor',['Tab'],['target']],
  ['backward tree search can pick a positive tabindex',fixture(button('target','tabindex="7"')+anchor+button('end','tabindex="1"')),'anchor',['Shift+Tab'],['target']],
  ['skip other negative controls forward',fixture(anchor+button('skip','tabindex="-2"')+button('target')),'anchor',['Tab'],['target']],
  ['skip disabled and hidden controls backward',fixture(button('target')+button('skip','disabled')+button('hidden','style="display:none"')+anchor),'anchor',['Shift+Tab'],['target']],
  ['resume from nested negative element',fixture('<section>'+anchor+button('target')+'</section>'),'anchor',['Tab'],['target']],
  ['resume after click focuses a negative element',fixture(button('near')+anchor+button('target')),'anchor',['Tab'],['target'],true],
  ['skips unchecked radio when group has a checked tab stop',
    fixture(anchor+'<input id=a name=g type=radio><input id=b name=g type=radio checked>'),'anchor',['Tab'],['b']],
  ['subsequent Tab follows established sequential order',
    fixture(button('one','tabindex="1"')+anchor+button('two','tabindex="2"')+button('natural')),'anchor',['Tab','Tab','Shift+Tab'],['two','before','two']],
  ['ordinary positive tabindex ordering is unchanged',
    fixture(button('two','tabindex="2"')+anchor+button('one','tabindex="1"')),'one',['Tab','Tab'],['two','before']],
  ['negative tabindex container searches descendants first',
    fixture('<span id=anchor tabindex="-1">'+button('target')+'</span>'),'anchor',['Tab'],['target']],
];
const expression = 'document.activeElement.id';
const [packageDir, chromePath] = process.argv.slice(2);
assert(packageDir && chromePath, 'Pass pinned Playwright and Chrome paths');
const pkg=resolve(packageDir), shell=resolve(chromePath);
assert.equal(JSON.parse(await readFile(join(pkg,'package.json'),'utf8')).version,'1.65.1');
assert.match(execFileSync(shell,['--version'],{encoding:'utf8'}),/159\.0\.8154\.6/);
const { chromium } = await import(pathToFileURL(join(pkg,'index.mjs')));
const browser = await chromium.launch({executablePath:shell,
  chromiumSandbox:process.env.KITESURF_REFERENCE_NO_SANDBOX!=='1',
  args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
const failures=[];
try {
  const page=await browser.newPage({viewport});
  await page.route('**/*',r=>r.abort());
  for (const [label,html,start,keys,expected,click] of cases) {
    await page.setContent(html);
    const focus=`document.getElementById('${start}').focus()`;
    if (click) await page.locator('#anchor').click(); else await page.evaluate(focus);
    const input=[{t:'commit',url:'https://fixture.invalid/',html,metrics:{...viewport,deviceScaleFactor:1}}];
    let id=0;
    const cdp=(method,params)=>input.push({t:'cdp',id:++id,method,params});
    if (click) {
      const rect=await page.locator('#anchor').boundingBox();
      for(const type of ['mousePressed','mouseReleased']) cdp('Input.dispatchMouseEvent',{type, x:rect.x+rect.width/2,y:rect.y+rect.height/2,button:'left',clickCount:1});
    } else cdp('Runtime.evaluate',{expression:focus});
    const states=[];
    for(const k of keys){
      const key=k.endsWith('Tab')?'Tab':k, modifiers=k.startsWith('Shift+')?8:0;
      for(const type of ['rawKeyDown','keyUp']) cdp('Input.dispatchKeyEvent',{type,key,code:key,modifiers,windowsVirtualKeyCode:key==='Tab'?9:39});
      cdp('Runtime.evaluate',{returnByValue:true,expression});
      await page.keyboard.press(k);
      states.push([id,await page.evaluate(expression)]);
    }
    cdp('Page.captureScreenshot',{format:'png'});
    const output=execFileSync(join(root,'out/ks-engine'),[join(root,'out/assets')],{cwd:root,env:{},
      input:input.map(x=>JSON.stringify(x)).join('\n')+'\n',timeout:15000,maxBuffer:2_000_000,encoding:'utf8'})
      .trim().split('\n').map(l=>JSON.parse(l));
    const got=states.map(([i])=>output.find(x=>x.id===i)?.result?.result?.value);
    const want=states.map(([,v])=>v);
    assert.deepEqual(want,expected,label+' (Chromium control)');
    if(JSON.stringify(got)!==JSON.stringify(want)) failures.push({label,got,want});
    const capture=output.find(x=>x.id===id);
    assert(capture?.result?.data,JSON.stringify(capture));
    const pixels=png=>colors(png,viewport.width,viewport.height);
    if(!pixels(Buffer.from(capture.result.data,'base64')).equals(pixels(await page.screenshot())))
      failures.push({label,screenshotMismatch:true});
  }
} finally { await browser.close(); }
assert.equal(failures.length,0,JSON.stringify(failures,null,2));
console.log('Offline negative tabindex focus: '+cases.length+' fixtures match Chromium for focus continuation and final screenshot pixels');
