import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { colors } from './tools/reference-png.mjs';

// Deterministic local geometry and paint, not a network-host test.
const root = fileURLToPath(new URL('.', import.meta.url));
const viewport = {width: 320, height: 240};
const fixture=(css)=>`<!doctype html><style>
  body{margin:0}#scroll{margin:13px 17px;width:126px;height:90px;padding:8px;
  border:3px solid #123456;background:#e9bb78;${css}}
  #art{position:relative;width:275px;height:310px;background:#d1dee4}
  #art b{position:absolute;left:62px;top:51px;width:60px;height:45px;background:#24805f}
  </style><div id=scroll><div id=art><b></b></div></div>`;
const cases=[
  ['clip rejects programmatic scrolling','overflow:clip',[0,0,'clip','clip']],
  ['hidden remains programmatically scrollable','overflow:hidden',[72,70,'hidden','hidden']],
  ['auto remains programmatically scrollable','overflow:auto',[72,70,'auto','auto']],
  ['clip blocks only horizontal scrolling beside auto','overflow-x:clip;overflow-y:auto',[0,70,'clip','auto']],
  ['clip blocks only vertical scrolling beside hidden','overflow-x:hidden;overflow-y:clip',[72,0,'hidden','clip']],
  ['switching hidden to clip clears the scroll offset','overflow:hidden',[0,0,'clip','clip'],"s.style.overflow='clip';"],
  ['switching clip to hidden allows scrolling','overflow:clip',[72,70,'hidden','hidden'],"s.style.overflow='hidden';s.scrollBy(72,70);"],
  ['clip rejects the scrollTo method','overflow:clip',[0,0,'clip','clip'],"s.scrollTo(52,55);"],
  ['a right-to-left block axis accepts negative horizontal offsets',
    'writing-mode:vertical-rl;overflow:hidden',[-72,70,'hidden','hidden'],"s.scrollLeft=-72;"],
  ['a vertical inline axis scrolls independently of the block axis',
    'writing-mode:vertical-lr;overflow:auto',[72,70,'auto','auto']],
];
const expression = change => `(()=>{const s=document.getElementById('scroll'),e=document.getElementById('art');
  s.scrollLeft=72;s.scrollTop=70;
  ${change??''}
  const r=e.getBoundingClientRect(),c=getComputedStyle(s);
  return [r.x,r.y,s.scrollLeft,s.scrollTop,c.overflowX,c.overflowY]})()`;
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
  for (const [label,css,expectedState,change] of cases) {
    const html=fixture(css),observe=expression(change);
    const input=[{t:'commit',url:'https://fixture.invalid/',html,metrics:{...viewport,deviceScaleFactor:1}},
      {t:'cdp',id:1,method:'Runtime.evaluate',params:{returnByValue:true,expression:observe}},
      {t:'cdp',id:2,method:'Page.captureScreenshot',params:{format:'png'}}];
    const output=execFileSync(join(root,'out/ks-engine'),[join(root,'out/assets')],{cwd:root,env:{},
      input:input.map(x=>JSON.stringify(x)).join('\n')+'\n',timeout:15000,maxBuffer:2_000_000,encoding:'utf8'})
      .trim().split('\n').map(l=>JSON.parse(l));
    const reply=output.find(x=>x.id===1);
    assert(reply?.result&&!reply.result.exceptionDetails,JSON.stringify(output));
    await page.setContent(html);
    const want=await page.evaluate(observe), got=reply.result.result.value;
    assert.deepEqual(want.slice(2),expectedState,label);
    if (JSON.stringify(got)!==JSON.stringify(want)) failures.push({label,got,want});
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
console.log('Offline overflow scrolling: '+cases.length+' fixtures match Chromium for geometry and all viewport RGB pixels');
