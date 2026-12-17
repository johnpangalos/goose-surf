import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { colors } from './tools/reference-png.mjs';

// Deterministic local geometry and paint, not a network-host test.
const root = fileURLToPath(new URL('.', import.meta.url));
const viewport = {width: 320, height: 240};
const legend='<legend></legend>';
const child='<div class="child"></div>';
const build=(css='',content=legend+child) => '<!doctype html><style>body{margin:0}'+
  'fieldset{margin:0;width:180px;padding:8px 12px;border:4px solid #aa371f}'+
  'legend{width:50px;height:20px;padding:0;background:#24805f}'+
  '.child{height:20px;background:#5166ab}'+css+'</style><fieldset>'+content+'</fieldset>';
const cases=[
  ['legend cuts a gap in the top border',build()],
  ['no legend leaves a continuous border',build('',child)],
  ['legend centers in the padding box',build('legend{margin-inline:auto}')],
  ['RTL aligns the legend to inline start',build('fieldset{direction:rtl}')],
  ['legend shorter than the border',build('fieldset{border-top-width:12px}legend{height:8px}')],
  ['only the first eligible legend goes on the border',build('',legend+legend+child)],
  ['explicit legend after a regular child still moves to the border',build('',child+legend)],
  ['percentage legend displaces the remaining content',build(
    'fieldset{height:100px}legend{height:60%}.child{height:100%}')],
  ['size containment keeps the legend out of the automatic height',build(
    'fieldset{contain:size}')],
  ['size containment preserves a specified intrinsic height',build(
    'fieldset{contain:size;contain-intrinsic-size:100px 80px}')],
];
const expression = `[...document.querySelectorAll('fieldset,legend,.child')].map(e=>{
  const r=e.getBoundingClientRect();return [r.x,r.y,r.width,r.height];
})`;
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
  for (const [label,html] of cases) {
    const input=[{t:'commit',url:'https://fixture.invalid/',html,metrics:{...viewport,deviceScaleFactor:1}},
      {t:'cdp',id:1,method:'Runtime.evaluate',params:{returnByValue:true,expression}},
      {t:'cdp',id:2,method:'Page.captureScreenshot',params:{format:'png'}}];
    const output=execFileSync(join(root,'out/ks-engine'),[join(root,'out/assets')],{cwd:root,env:{},
      input:input.map(x=>JSON.stringify(x)).join('\n')+'\n',timeout:15000,maxBuffer:2_000_000,encoding:'utf8'})
      .trim().split('\n').map(l=>JSON.parse(l));
    const reply=output.find(x=>x.id===1);
    assert(reply?.result&&!reply.result.exceptionDetails,JSON.stringify(output));
    await page.setContent(html);
    const want=await page.evaluate(expression), got=reply.result.result.value;
    if(JSON.stringify(got)!==JSON.stringify(want)) failures.push({label,got,want});
    const capture=output.find(x=>x.id===2);
    assert(capture?.result?.data,JSON.stringify(capture));
    const pixels=png=>colors(png,viewport.width,viewport.height);
    const actual=pixels(Buffer.from(capture.result.data,'base64'));
    const expected=pixels(await page.screenshot());
    if (!actual.equals(expected)) {
      let different=0;
      for(let i=0;i<actual.length;i+=3) {
        if(actual.readUIntBE(i,3)!==expected.readUIntBE(i,3)) different++;
      }
      failures.push({label,differentPixels:different});
    }
  }
} finally { await browser.close(); }
assert.equal(failures.length,0,JSON.stringify(failures,null,2));
console.log('Offline fieldsets: '+cases.length+' fixtures match Chromium for geometry and all viewport RGB pixels');
