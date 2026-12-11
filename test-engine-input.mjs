import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { fileURLToPath, pathToFileURL } from 'node:url';

// The new engine is exercised directly over stdio, never through the network host.
const root = fileURLToPath(new URL('.', import.meta.url));
const assets = join(root, 'out/assets');
const viewport = {width: 240, height: 128};
const html = `<!doctype html><meta charset=utf-8><style>
body{margin:0} input{position:absolute;left:16px;top:16px;width:120px;height:24px}
button{position:absolute;left:16px;top:64px;width:100px;height:30px}
#marker{position:absolute;left:150px;top:16px;width:50px;height:50px;background:#a83010}
</style><input id=entry aria-label=Entry><button id=apply type=button>Apply</button><div id=marker></div>
<script>
window.applied = 0;
document.getElementById('apply').addEventListener('click', () => {
  applied++;
  document.getElementById('marker').style.background = '#208030';
});
</script>`;
const inspect = `({focus:document.activeElement.id,
  value:document.getElementById('entry').value,applied})`;
const steps = [];
const call = (method, params = {}) => steps.push({t:'cdp', id:steps.length+1, method, params});
const expected = [];
const state = (focus, value, applied) => {
  call('Runtime.evaluate', {expression:inspect, returnByValue:true});
  expected.push({focus, value, applied});
};
const capture=()=>call('Page.captureScreenshot',{format:'png'});
const press = (key, windowsVirtualKeyCode, modifiers=0) => {
  for (const type of ['rawKeyDown','keyUp'])
    call('Input.dispatchKeyEvent',{type,key,code:key,windowsVirtualKeyCode,modifiers});
};
state('', '', 0);
capture();
press('Tab',9);
state('entry','',0);
call('Input.insertText',{text:'żółć'});
state('entry','żółć',0);
press('Tab',9);
state('apply','żółć',0);
press('Tab',9,8);
state('entry','żółć',0);
for (const type of ['mousePressed','mouseReleased'])
  call('Input.dispatchMouseEvent',{type,x:48,y:76,button:'left',clickCount:1,
    buttons:type==='mousePressed'?1:0});
state('apply','żółć',1);
capture();
const commit={t:'commit',url:'https://fixture.invalid/',html,metrics:{...viewport,deviceScaleFactor:1}};
const first=[commit,...steps];
const fresh=[commit,
  {t:'cdp',id:steps.length+1,method:'Runtime.evaluate',params:{expression:inspect,returnByValue:true}},
  {t:'cdp',id:steps.length+2,method:'Page.captureScreenshot',params:{format:'png'}}];
const run=input=>execFileSync(join(root,'out/ks-engine'),[assets],{input:input.map(f=>JSON.stringify(f)).join('\n')+'\n',
  cwd:root,env:{},maxBuffer:2_000_000,timeout:20000,encoding:'utf8'}).trim().split('\n').map(l=>JSON.parse(l));
const input=[...first,...fresh];
const replies=[...run(first),...run(fresh)].filter(v=>'id' in v);
assert.deepEqual(replies.map(v=>v.id),input.filter(v=>'id' in v).map(v=>v.id));
assert(replies.every(v=>v.result&&!v.error),'Offline input commands must all succeed');
assert.deepEqual(replies.filter(v=>v.result.result).map(v=>v.result.result.value),[...expected,expected[0]]);
const pictures=replies.filter(v=>v.result.data).map(v=>Buffer.from(v.result.data,'base64'));
assert.equal(pictures.length,3);
for (const p of pictures) {
  assert.equal(p.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
  assert.equal(p.readUInt32BE(16),viewport.width);
  assert.equal(p.readUInt32BE(20),viewport.height);
}
function markerColor(png) {
  const bpp = {2:3, 6:4}[png[25]];
  assert(bpp && png[24] === 8 && png[28] === 0, 'Expected 8-bit noninterlaced RGB(A)');
  const data = [];
  for (let at=8; at<png.length;) {
    const length=png.readUInt32BE(at);
    if (png.toString('ascii',at+4,at+8)==='IDAT') data.push(png.subarray(at+8,at+8+length));
    at+=length+12;
  }
  const raw=inflateSync(Buffer.concat(data));
  const stride=viewport.width*bpp;
  assert.equal(raw.length,(stride+1)*viewport.height);
  let previous=Buffer.alloc(stride);
  for (let y=0;y<=30;y++) {
    const off=y*(stride+1), filter=raw[off];
    assert(filter<=4);
    const row=Buffer.alloc(stride);
    for (let x=0;x<stride;x++) {
      const a=x>=bpp?row[x-bpp]:0, b=previous[x], c=x>=bpp?previous[x-bpp]:0;
      const da=Math.abs(b-c), db=Math.abs(a-c), dc=Math.abs(a+b-2*c);
      const paeth=da<=db&&da<=dc?a:db<=dc?b:c;
      row[x]=raw[off+1+x]+[0,a,b,(a+b)>>1,paeth][filter];
    }
    previous=row;
  }
  return previous.subarray(170*bpp,170*bpp+3).toString('hex');
}
assert.deepEqual(pictures.map(markerColor),['a83010','208030','a83010'],
  'The actual marker pixel must change on click and reset in a fresh process');
assert.deepEqual(pictures[0],pictures[2],'New document must reset state and paint');

const [packageDir, chromePath] = process.argv.slice(2);
if (packageDir || chromePath) {
  assert(packageDir && chromePath,'Pass both pinned Playwright and Chrome paths');
  const pkg=resolve(packageDir), shell=resolve(chromePath);
  assert.equal(JSON.parse(await readFile(join(pkg,'package.json'),'utf8')).version,'1.65.1');
  assert.match(execFileSync(shell,['--version'],{encoding:'utf8'}),/159\.0\.8154\.6/);
  const {chromium}=await import(pathToFileURL(join(pkg,'index.mjs')));
  const browser=await chromium.launch({executablePath:shell,
    chromiumSandbox:process.env.KITESURF_REFERENCE_NO_SANDBOX!=='1',
    args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
  try {
    const page=await browser.newPage({viewport});
    await page.route('**/*',r=>r.abort());
    await page.setContent(html);
    const cdp=await page.context().newCDPSession(page);
    const states=[];
    for (const s of steps) {
      if (s.method==='Page.captureScreenshot') continue;
      const r=await cdp.send(s.method,s.params);
      if (s.method==='Runtime.evaluate') states.push(r.result.value);
    }
    assert.deepEqual(states,expected,'Focus, insertion and activation must match Chrome');
  } finally { await browser.close(); }
}
console.log('Offline engine: Tab/Shift+Tab, Unicode input, pointer activation, screenshot change and exact reset'+(packageDir?' (Chrome input parity)':''));
