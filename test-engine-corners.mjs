import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { colors } from './tools/reference-png.mjs';

const root = fileURLToPath(new URL('.', import.meta.url));
const viewport = {width:960,height:1450};
const shapes = ['bevel','scoop','notch','superellipse(-1.5)','superellipse(-2)',
  'superellipse(-7)','superellipse(-0.5)','superellipse(0.5)','round','squircle'];
// Keep the outside box constant. The wide borders make opposite cutouts
// overlap on the inside, and the colored spread exposes the outer contour.
const sizes = [[0,14,'48px'],[14,0,'48px'],[12,14,'56px / 36px'],[24,15,'24px'],[4,14,'56px / 28px'],[0,10,'5px']];
const html = `<!doctype html><style>
  body{margin:0;display:grid;grid-template-columns:repeat(6,160px);grid-auto-rows:145px}
  section{padding:18px}
  div{width:118px;height:104px;box-sizing:border-box;border:solid red;background:blue}
  </style>` + shapes.map(shape => sizes.map(([border,spread,radius]) =>
    `<section><div style="border-width:${border}px;border-radius:${radius};corner-shape:${shape};box-shadow:0 0 0 ${spread}px lime"></div></section>`
  ).join('')).join('');
const [packageDir, chromePath] = process.argv.slice(2);
assert(packageDir && chromePath, 'Pass pinned Playwright and Chrome paths');
const pkg=resolve(packageDir), shell=resolve(chromePath);
assert.equal(JSON.parse(await readFile(join(pkg,'package.json'),'utf8')).version,'1.65.1');
assert.match(execFileSync(shell,['--version'],{encoding:'utf8'}),/159\.0\.8154\.6/);
const { chromium } = await import(pathToFileURL(join(pkg,'index.mjs')));
const browser = await chromium.launch({executablePath:shell,
  chromiumSandbox:process.env.KITESURF_REFERENCE_NO_SANDBOX!=='1',
  args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
let expected;
try {
  const page = await browser.newPage({viewport});
  await page.setContent(html);
  expected = colors(await page.screenshot(),viewport.width,viewport.height);
} finally { await browser.close(); }

const input = [{t:'commit',url:'https://fixture.invalid/',html,metrics:{...viewport,deviceScaleFactor:1}},
  {t:'cdp',id:1,method:'Page.captureScreenshot',params:{format:'png'}}];
const output = execFileSync(join(root,'out/ks-engine'),[join(root,'out/assets')],{cwd:root,env:{},
  input:input.map(x=>JSON.stringify(x)).join('\n')+'\n',timeout:15000,maxBuffer:4_000_000,encoding:'utf8'});
const capture = output.trim().split('\n').map(l=>JSON.parse(l)).find(x=>x.id===1);
const actual = colors(Buffer.from(capture.result.data,'base64'),viewport.width,viewport.height);
let total = 0;
for (const [row,shape] of shapes.entries()) for (const [col,size] of sizes.entries()) {
  let large = 0;
  for (let y=row*145; y<(row+1)*145; y++) for (let x=col*160; x<(col+1)*160; x++) {
    const i=3*(y*viewport.width+x);
    if (Math.abs(actual[i]-expected[i])>100 || Math.abs(actual[i+1]-expected[i+1])>100 ||
        Math.abs(actual[i+2]-expected[i+2])>100) large++;
  }
  // Rasterizers make different choices at partially covered edge pixels.
  assert.ok(large<=200,`${shape} with ${size} has ${large} large pixel differences`);
  total += large;
}
assert.ok(total<=1400,`Too many large differences across the 60 contours (${total})`);
console.log(`60 CSS corners compared with Chromium, ${total} pixels differ by more than 100 in any channel`);
