import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { colors } from './tools/reference-png.mjs';


// Deterministic local geometry and paint, not a network-host test.
const root = fileURLToPath(new URL('.', import.meta.url));
const viewport = {width: 320, height: 240};
const build=(css,content)=>'<!doctype html><meta charset="utf-8"><style>'+
  'body{margin:0}p{margin:0;font:24px/32px sans-serif}'+
  '.base{display:inline-block;width:28px;height:12px;background:#24805f}'+
  '.annotation{display:inline-block;width:16px;height:8px;background:#5166ab}'+
  css+'</style><p>'+content+'</p>';
const pair='<ruby><span class="base"></span><rt><span class="annotation"></span></rt></ruby>';
const cases=[
  ['annotation above its base',build('',pair)],
  ['only the inline-block inside ruby text transforms',
    build('rt{transform:translateX(50px)}.annotation{transform:translateX(3px)}',pair)],
  ['annotation below its base',build('ruby{ruby-position:under}',pair)],
  ['start aligned annotation',build('ruby{ruby-align:start}',pair)],
  ['two pairs in one line',build('',pair+pair)],
  ['larger annotation grows room below',build('ruby{ruby-position:under}.annotation{height:20px}',pair)],
  ['annotation honors vertical margins',build('.base{margin-top:2px}.annotation{margin-bottom:3px}',pair)],
  ['under annotation aligns to the bottom baseline',build('ruby{ruby-position:under}.base{margin-bottom:2px}.annotation{margin-top:3px}',pair)],
  ['under annotation bottom margin reserves room',build('ruby{ruby-position:under}.annotation{margin-bottom:7px}',pair)],
  ['two pairs wrap in a narrow block',build('p{width:36px}',pair+pair)],
  ['unannotated ruby leaves ordinary inline content',build('', '<ruby><span class="base"></span></ruby>')],
];
const expression = `[...document.querySelectorAll('p,.base,.annotation')].map(e=>{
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
console.log('Offline ruby: '+cases.length+' fixtures match Chromium geometry and all viewport RGB pixels');
