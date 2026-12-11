import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { colors } from './tools/reference-png.mjs';

// Deterministic local geometry and paint, not a network-host test.
const root = fileURLToPath(new URL('.', import.meta.url));
const viewport = {width: 320, height: 240};
const svg=(attrs='', shape='<rect width="100" height="50" fill="#24805f"/><rect x="25" y="10" width="50" height="30" fill="#f0ab38"/>') =>
  '<svg id="art" viewBox="0 0 100 50" '+attrs+'>'+shape+'</svg>';
const build=(css,art,grid='') => '<!doctype html><style>body{margin:0}'+
  '#grid{width:240px;'+grid+'}svg{display:block;'+css+'}</style><div id=grid>'+art+'</div>';
const cases=[
  ['width with intrinsic ratio',build('width:120px',svg())],
  ['height with intrinsic ratio',build('height:40px',svg())],
  ['SVG width attribute',build('',svg('width="160"'))],
  ['both dimensions explicit',build('width:120px;height:80px',svg())],
  ['stretch the viewBox',build('width:120px;height:80px',svg('preserveAspectRatio="none"'))],
  ['clip xMax slice at the viewport',build('width:120px;height:80px',svg('preserveAspectRatio="xMaxYMid slice"'))],
  ['translated viewBox origin',build('width:120px;height:60px',
    svg('', '<rect x="-20" y="10" width="100" height="50" fill="#24805f"/><rect x="5" y="20" width="50" height="30" fill="#f0ab38"/>')
      .replace('viewBox="0 0 100 50"','viewBox="-20 10 100 50"'))],
  ['grid column sizing',build('width:100%',svg(),'display:grid;grid-template-columns:120px 120px')],
  ['grid row sizing',build('height:100%;justify-self:start',svg(),'display:grid;grid-template-columns:120px 120px;grid-template-rows:40px')],
];
const expression = `[document.getElementById('grid'), document.getElementById('art')].map(e=>{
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
console.log('Offline SVG sizing: '+cases.length+' fixtures match Chromium for geometry and all viewport RGB pixels');
