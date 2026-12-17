import assert from 'node:assert/strict';
import { crc32, deflateSync } from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { colors } from './tools/reference-png.mjs';

// Deterministic local geometry and paint, not a network-host test.
const root = fileURLToPath(new URL('.', import.meta.url));
const viewport = {width: 320, height: 240};
const svg='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="32" height="16" viewBox="0 0 32 16"><rect width="32" height="16" fill="#24805f"/></svg>');
const png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAQCAIAAAD4YuoOAAAAHUlEQVR4nGNQaYinKWIYtWDUglELRi0YtWAoWAAAHA4GH079a+UAAAAASUVORK5CYII=';
const fixture=(url,fit,position,box='')=>`<!doctype html><style>
  body{margin:0}img{display:block;margin:13px 17px;width:96px;height:64px;
  background:#e9bb78;object-fit:${fit};${position?'object-position:'+position+';':''}${box}}
  </style><img id=art src="${url}">`;
const cases=[];
for (const [format,url] of [['PNG',png],['SVG',svg]]) {
  for (const [label,fit,position,box] of [
    ['default center','contain',''],
    ['one vertical keyword','contain','top'],
    ['reordered keywords','none','bottom right'],
    ['two percentages','none','25% 75%'],
    ['two lengths with negative overflow','none','-8px 12px'],
    ['trailing edges','none','right 8px bottom 4px'],
    ['cover extends across content edges only','cover','right 12px top 0px','padding:8px;border:3px solid #123456;'],
    ['fill shifted out of content box','fill','8px 10px','padding:8px;border:3px solid #123456;'],
    ['scale-down does not upscale','scale-down','right bottom'],
    ['mixed calc offset','none','calc(50% + 6px) calc(25% - 2px)'],
  ]) cases.push([format+' '+label,fixture(url,fit,position,box)]);
}
// Distinct corners reveal a reflection, a wrong origin, or an accidental
// second rotation even when the element's outer dimensions match.
function quadrants(orientation) {
  function chunk(name, data) {
    const out = Buffer.alloc(data.length + 12);
    out.writeUInt32BE(data.length);
    out.write(name, 4);
    data.copy(out, 8);
    out.writeUInt32BE(crc32(out.subarray(4, -4)), out.length - 4);
    return out;
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(32, 0);
  header.writeUInt32BE(16, 4);
  header[8] = 8;
  header[9] = 2;
  const exif = Buffer.from('4d4d002a00000008000101120003000000010000000000000000', 'hex');
  exif.writeUInt16BE(orientation, 18);
  const rows = Buffer.alloc(16 * 97);
  const palette = [0x104080, 0xfc5430, 0x286a04, 0xffc248];
  for (let y=0;y<16;y++) for (let x=0;x<32;x++) {
    rows.writeUIntBE(palette[(y>=8 ? 2 : 0)+(x>=16 ? 1 : 0)], y*97+1+x*3, 3);
  }
  return 'data:image/png;base64,' + Buffer.concat([
    Buffer.from('89504e470d0a1a0a','hex'), chunk('IHDR',header), chunk('eXIf',exif),
    chunk('IDAT',deflateSync(rows)), chunk('IEND',Buffer.alloc(0)),
  ]).toString('base64');
}
for (const o of [2, 5, 6, 8]) {
  const box = 'width:auto;height:auto;object-view-box:inset(50% 0 0 0)';
  cases.push(['crop after orientation '+o,fixture(quadrants(o),'fill','',box)]);
}
cases.push(['invalid crop keeps preceding declaration',fixture(quadrants(1),'fill','',
  'width:auto;height:auto;object-view-box:xywh(16px 8px 16px 8px);object-view-box:circle(10px)')]);
cases.push(['empty rect uses entire image',fixture(quadrants(1),'none','',
  'width:auto;height:auto;object-view-box:rect(0 10px 0 auto)')]);
cases.push(['view box with fixed size containment',fixture(quadrants(6),'fill','',
  'width:auto;height:auto;contain:size;contain-intrinsic-size:16px 16px;object-view-box:inset(16px 0 0 0)')]);
const unsized = markup => 'data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" '+markup+'</svg>');
const ratioOnly = unsized('viewBox="0 0 16 8"><rect width="8" height="8" fill="green"/>');
cases.push(['SVG viewBox alone fits the content box', fixture(ratioOnly,'none','right bottom')]);
const noSize = unsized('><rect width="40" height="20" fill="green"/>');
cases.push(['unsized SVG siblings keep the first image margin',
  '<!doctype html><style>img{display:block;width:40px;height:20px;margin-bottom:10px}</style>'+
  '<img style="object-fit:none" src="'+noSize+'"><img id=art style="object-fit:scale-down" src="'+noSize+'">']);
const expression = `(()=>{const e=document.getElementById('art'),r=e.getBoundingClientRect();
  return [r.x,r.y,r.width,r.height,e.naturalWidth,e.naturalHeight]})()`;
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
    await page.locator("#art").evaluate(img=>img.decode());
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
console.log('Offline object-position: '+cases.length+' fixtures match Chromium for geometry and all viewport RGB pixels');
