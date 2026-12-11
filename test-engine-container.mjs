import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { colors } from './tools/reference-png.mjs';

// Deterministic local geometry and paint, not a network-host test.
const root = fileURLToPath(new URL('.', import.meta.url));
const viewport = {width: 320, height: 240};
const html = `<!doctype html><style>
  body { margin: 0; background: #fff }
  #outer { width: 180px; container: outer / inline-size }
  #inner { width: 90px; container: inner / inline-size }
  .sample { display: block; width: 20px; height: 20px; background: #254c75 }
  #units { width: 50cqw; height: 10px; background: #d89026 }
  @container outer (min-width: 160px) {
    .sample { background: #257849; width: 40px }
  }
  @container inner (width >= 100px) {
    #nested { height: 32px }
  }
  @container (min-width: 100px) {
    #nested { background: #b83520 }
  }
</style><div id="outer"><i class="sample" id="direct"></i><div id="inner">
<i class="sample" id="nested"></i><div id="units"></div></div></div><i class="sample" id="outside"></i>`;
const observe = `['direct','nested','units','outside'].map(id=>{
  const e=document.getElementById(id);
  const r=e.getBoundingClientRect();return [r.x,r.y,r.width,r.height,getComputedStyle(e).backgroundColor];
})`;
const resize=(outer,inner)=>
  "document.getElementById('outer').style.width='"+outer+"px';"+
  "document.getElementById('inner').style.width='"+inner+"px';";
const steps = [
  ['initial', ''],
  ['inner becomes wide', resize(180,120)],
  ['outer becomes narrow', resize(140,120)],
  ['both become narrow', resize(140,90)],
  ['return to original sizes', resize(180,90)],
];
// Ensure the reference itself crosses both thresholds, in both directions.
const states = [
  [40,40,20,45,20],
  [40,40,32,60,20],
  [20,20,32,60,20],
  [20,20,20,45,20],
  [40,40,20,45,20],
];
const [packageDir, chromePath] = process.argv.slice(2);
assert(packageDir && chromePath, 'Pass pinned Playwright and Chrome paths');
const pkg=resolve(packageDir), shell=resolve(chromePath);
assert.equal(JSON.parse(await readFile(join(pkg,'package.json'),'utf8')).version,'1.65.1');
assert.match(execFileSync(shell,['--version'],{encoding:'utf8'}),/159\.0\.8154\.6/);
const { chromium } = await import(pathToFileURL(join(pkg,'index.mjs')));
const input=[{t:'commit',url:'https://fixture.invalid/',html,metrics:{...viewport,deviceScaleFactor:1}}];
for (const [i,[,mutation]] of steps.entries()) {
  input.push({t:'cdp',id:2*i+1,method:'Runtime.evaluate',params:{returnByValue:true,
    expression:mutation+observe}});
  input.push({t:'cdp',id:2*i+2,method:'Page.captureScreenshot',params:{format:'png'}});
}
const output=execFileSync(join(root,'out/ks-engine'),[join(root,'out/assets')],{cwd:root,env:{},
  input:input.map(x=>JSON.stringify(x)).join('\n')+'\n',timeout:15000,maxBuffer:4_000_000,encoding:'utf8'})
  .trim().split('\n').map(l=>JSON.parse(l));
const browser = await chromium.launch({executablePath:shell,
  chromiumSandbox:process.env.KITESURF_REFERENCE_NO_SANDBOX!=='1',
  args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
const failures=[];
try {
  const page=await browser.newPage({viewport});
  await page.route('**/*',r=>r.abort());
  await page.setContent(html);
  let first;
  for (const [i,[label,mutation]] of steps.entries()) {
    const reply=output.find(x=>x.id===2*i+1);
    const capture=output.find(x=>x.id===2*i+2);
    assert(reply?.result&&!reply.result.exceptionDetails,JSON.stringify(reply));
    assert(capture?.result?.data,JSON.stringify(capture));
    if (mutation) await page.evaluate(mutation);
    const want=await page.evaluate(observe), got=reply.result.result.value;
    assert.deepEqual([want[0][2],want[1][2],want[1][3],want[2][2],want[3][2]],states[i],label);
    if (JSON.stringify(got)!==JSON.stringify(want)) failures.push({label,got,want});
    const pixels=png=>colors(png,viewport.width,viewport.height);
    const actual=pixels(Buffer.from(capture.result.data,'base64'));
    const expected=pixels(await page.screenshot());
    if (!actual.equals(expected)) failures.push({label,screenshotMismatch:true});
    if (i===0) first=actual;
    if (i===steps.length-1) assert(first.equals(actual),'Resize back should restore original screenshot');
  }
} finally { await browser.close(); }
assert.equal(failures.length,0,JSON.stringify(failures,null,2));
console.log('Offline CSS container queries: five scope/resize states match Chromium, including all screenshot pixels');
