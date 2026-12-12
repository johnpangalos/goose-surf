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
  body{margin:0}button,input{appearance:none;display:inline-block;margin:7px;
  padding:0;width:24px;height:24px;border:0;border-radius:0;background:#485768;vertical-align:top}
  :focus{outline:none}:focus-visible{outline:2px solid #e62f42;outline-offset:2px}
  :checked{background:#24805f}</style><button id=before></button>${inner}<button id=after></button>`;
const radio=(id,name='choice',attrs='')=>`<input type=radio id="${id}" name="${name}" ${attrs}>`;
const pair=(a='',b='')=>radio('a','choice',a)+radio('b','choice',b);
const cases=[
  ['checked entry forward and exit',fixture(pair('','checked')),'before',['Tab','Tab']],
  ['checked entry backward and exit',fixture(pair('','checked')),'after',['Shift+Tab','Shift+Tab']],
  ['unchecked forward entry and exit',fixture(pair()),'before',['Tab','Tab']],
  ['unchecked backward entry and exit',fixture(pair()),'after',['Shift+Tab','Shift+Tab']],
  ['unchecked group remembers earlier focus',fixture(pair()),'a',['Tab','Shift+Tab','Shift+Tab','Tab']],
  ['disabled checked member does not block entry',fixture(pair('','checked disabled')),'after',['Shift+Tab']],
  ['hidden checked member does not block entry',fixture(pair('','checked style="display:none"')),'before',['Tab']],
  ['negative tabindex checked member',fixture(pair('','checked tabindex="-1"')),'before',['Tab']],
  ['focusable control between checked group members stays in order',fixture(radio('a')+'<button id=middle></button>'+radio('b','choice','checked')),'before',['Tab','Tab','Shift+Tab','Shift+Tab']],
  ['same name in different forms is separate',fixture('<form style="display:inline">'+radio('a','choice','checked')+'</form><form style="display:inline">'+radio('b','choice','checked')+'</form>'),'before',['Tab','Tab','Tab']],
  ['nameless radios stay independent',fixture(radio('a','','checked')+radio('b','','checked')),'before',['Tab','Tab']],
  ['arrow selection updates the next Tab entry',fixture(pair('checked')),'before',['Tab','ArrowRight','Tab','Shift+Tab']],
];
const expression = `[document.activeElement.id,[...document.querySelectorAll('input:checked')].map(e=>e.id)]`;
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
  for (const [label,html,start,keys] of cases) {
    await page.setContent(html);
    const focus=`document.getElementById('${start}').focus()`;
    await page.evaluate(focus);
    const input=[{t:'commit',url:'https://fixture.invalid/',html,metrics:{...viewport,deviceScaleFactor:1}}];
    let id=0;
    const cdp=(method,params)=>input.push({t:'cdp',id:++id,method,params});
    cdp('Runtime.evaluate',{expression:focus});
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
    if(JSON.stringify(got)!==JSON.stringify(want)) failures.push({label,got,want});
    const capture=output.find(x=>x.id===id);
    assert(capture?.result?.data,JSON.stringify(capture));
    const pixels=png=>colors(png,viewport.width,viewport.height);
    if(!pixels(Buffer.from(capture.result.data,'base64')).equals(pixels(await page.screenshot())))
      failures.push({label,screenshotMismatch:true});
  }
} finally { await browser.close(); }
assert.equal(failures.length,0,JSON.stringify(failures,null,2));
console.log('Offline native radio keyboard focus: '+cases.length+' fixtures match Chromium for focus, selection and final screenshot pixels');
