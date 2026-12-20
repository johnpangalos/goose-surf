// Acceptance: a performance change must not change what the browser produces.
// Renders a fixed set of pages in out/ks-engine (one page process, driven over its
// stdin protocol like test/retained.mjs) and compares, page by page, a digest of
//   - every PNG screenshot's decoded pixels (compressed bytes may differ),
//   - every element's layout box, and
//   - the result of the page's own script,
// with tests/acceptance/same-output.json, recorded from the baseline build.
//   node tests/acceptance/same-output.mjs            check
//   node tests/acceptance/same-output.mjs --record   rewrite the expectations (lead only)
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, inflateSync } from 'node:zlib';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '../..');
const engine = process.env.KS_ENGINE ?? join(root, 'out/ks-engine');
const assets = process.env.KS_ASSETS ?? join(root, 'out/assets');
const expectFile = join(here, 'same-output.json');
const record = process.argv.includes('--record');

// Decode a PNG (8-bit RGB or RGBA, any filters) to raw samples; check every chunk CRC.
function pixels(b64) {
  const png = Buffer.from(b64, 'base64');
  assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', 'PNG signature');
  const w = png.readUInt32BE(16), h = png.readUInt32BE(20), depth = png[24], type = png[25];
  const bpp = {2: 3, 6: 4}[type];
  assert(bpp && depth === 8 && png[28] === 0, `unsupported PNG ${depth}/${type}/${png[28]}`);
  const idat = [];
  let ended = false;
  for (let at = 8; at < png.length;) {
    const len = png.readUInt32BE(at), kind = png.toString('ascii', at + 4, at + 8), end = at + 8 + len;
    assert.equal(png.readUInt32BE(end), crc32(png.subarray(at + 4, end)), `PNG ${kind} checksum`);
    if (kind === 'IDAT') idat.push(png.subarray(at + 8, end));
    if (kind === 'IEND') ended = true;
    at = end + 4;
  }
  assert(ended, 'PNG has an IEND chunk');
  const stride = w * bpp, bytes = inflateSync(Buffer.concat(idat));
  assert.equal(bytes.length, (stride + 1) * h, 'PNG scanline bytes');
  const out = Buffer.alloc(stride * h);
  let prev = Buffer.alloc(stride);
  for (let y = 0; y < h; y++) {
    const start = y * (stride + 1), filter = bytes[start], row = out.subarray(y * stride, (y + 1) * stride);
    assert(filter <= 4, 'PNG filter type');
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? row[i - bpp] : 0, b = prev[i], c = i >= bpp ? prev[i - bpp] : 0;
      const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c);
      row[i] = (bytes[start + i + 1] + [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][filter]) & 255;
    }
    prev = row;
  }
  // RGB and opaque RGBA encodings of the same image digest the same.
  if (bpp === 4) {
    let opaque = true;
    for (let i = 3; i < out.length; i += 4) if (out[i] !== 255) { opaque = false; break; }
    if (opaque) {
      const rgb = Buffer.alloc(w * h * 3);
      for (let p = 0, q = 0; p < out.length; p += 4, q += 3) { rgb[q] = out[p]; rgb[q + 1] = out[p + 1]; rgb[q + 2] = out[p + 2]; }
      return {w, h, kind: 'rgb', data: rgb};
    }
  }
  return {w, h, kind: bpp === 3 ? 'rgb' : 'rgba', data: out};
}

const digest = (...parts) => {
  const hash = createHash('sha256');
  for (const p of parts) hash.update(typeof p === 'string' ? p : Buffer.from(p));
  return hash.digest('hex').slice(0, 24);
};

const geometry = `(()=>{const out=[];for(const el of document.querySelectorAll('body *')){
  const r=el.getBoundingClientRect();out.push(el.localName,r.x,r.y,r.width,r.height)}
  return JSON.stringify([document.documentElement.scrollWidth,document.documentElement.scrollHeight,out])})()`;

// One page: html, viewport, then steps (a JS expression, 'shot', or 'geometry').
function run(name, html, {width = 800, height = 600, scale = 1, steps = ['geometry', 'shot']} = {}) {
  const commands = [{t: 'commit', url: 'https://fixture.invalid/', html, metrics: {width, height, deviceScaleFactor: scale}}];
  steps.forEach((step, i) => {
    if (step === 'shot') commands.push({t: 'cdp', id: i + 1, method: 'Page.captureScreenshot', params: {format: 'png'}});
    else commands.push({t: 'cdp', id: i + 1, method: 'Runtime.evaluate',
      params: {expression: step === 'geometry' ? geometry : step, returnByValue: true, awaitPromise: true}});
  });
  const text = execFileSync(engine, [assets], {env: {}, input: commands.map(c => JSON.stringify(c)).join('\n') + '\n',
    timeout: 60000, maxBuffer: 256 << 20, encoding: 'utf8'});
  const replies = new Map();
  for (const line of text.trim().split('\n')) {
    const msg = JSON.parse(line);
    if (msg.id !== undefined) replies.set(msg.id, msg);
  }
  const results = [];
  steps.forEach((step, i) => {
    const reply = replies.get(i + 1);
    if (!reply || reply.error) throw new Error(`${name} step ${i + 1}: ${JSON.stringify(reply?.error ?? 'no reply')}`);
    if (reply.result?.exceptionDetails) throw new Error(`${name} step ${i + 1} threw: ${JSON.stringify(reply.result.exceptionDetails).slice(0, 300)}`);
    if (step === 'shot') {
      const img = pixels(reply.result.data);
      assert.equal(img.w, Math.round(width * scale), `${name} PNG width`);
      results.push(`png ${img.w}x${img.h} ${img.kind} ${digest(img.data)}`);
    } else {
      results.push(`js ${digest(JSON.stringify(reply.result.result?.value ?? null))}`);
    }
  });
  return results;
}

// ------------------------------------------------------------- pages
const pages = [];
const add = (name, html, opts) => pages.push([name, html, opts]);

for (const file of readdirSync(join(root, 'fixtures')).filter(f => f.endsWith('.html')).sort()) {
  add('fixture ' + file, readFileSync(join(root, 'fixtures', file), 'utf8'));
}

// The benchmark pages (tools/bench-browser.mjs), parsed and scripted.
const vars = Array.from({length: 250}, (_, i) => '--v' + i + ':' + (i + 1) + 'px;').join('');
const rowStyle = `<!doctype html><style>:root{${vars}}body{margin:0;font:14px Arial}
  main{width:720px}.row{height:var(--v23);background:#eee}.row:nth-child(odd){background:#ddd}
  .row span{display:inline-block;width:var(--v179)}.row b{color:#145}.row.selected{height:32px}</style>`;
const rows = rowStyle + '<main>' + Array.from({length: 500}, (_, i) => `<div class="row"><span>Item ${i}</span><b>Details</b></div>`).join('') + '</main>';
const update = `(()=>{const first=document.querySelector('.row');let s=0;for(let i=0;i<20;i++){
  first.classList.toggle('selected');s+=first.getBoundingClientRect().height+document.querySelector('main').offsetHeight}return s})()`;
const resize = `(()=>{const m=document.querySelector('main');let s=0;for(let i=0;i<20;i++){
  m.style.width=(i%2?720:744)+'px';s+=m.lastElementChild.getBoundingClientRect().width+m.offsetHeight}return s})()`;
add('rows parsed', rows, {width: 1280, height: 800, steps: ['geometry', update, 'geometry', 'shot']});
add('rows scripted', rowStyle + `<main></main><script>const list=document.querySelector('main');
  for(let i=0;i<500;i++){const r=document.createElement('div');r.className='row';const n=document.createElement('span');
  n.textContent='Item '+i;const d=document.createElement('b');d.textContent='Details';r.append(n,d);list.appendChild(r)}</script>`,
  {width: 1280, height: 800, steps: ['geometry', update, 'shot']});
add('rows resized', rows, {width: 1280, height: 800, steps: [resize, 'geometry', 'shot']});
add('rows scale 2', rows, {width: 640, height: 400, scale: 2, steps: ['shot']});
add('rows replaced', rows, {width: 1280, height: 800, steps: [`(()=>{const m=document.querySelector('main');for(let k=0;k<5;k++){
  m.replaceChildren(...Array.from({length:500},(_, i)=>{const r=document.createElement('div');r.className='row';r.textContent='Row '+(i*7+k);return r}))}
  return m.offsetHeight})()`, 'geometry', 'shot']});

// Animated boxes and cards at fixed times, the capture benchmarks' scenes.
const boxes = (extra, label) => `<!doctype html><style>body{margin:0;background:#f4f1ea}.b{position:absolute;width:40px;height:40px;
  background:#3a7;border-radius:6px}${extra}</style><script>for(let i=0;i<48;i++){const d=document.createElement('div');
  d.className='b';d.style.left=(i%8)*150+'px';d.style.top=Math.floor(i/8)*120+'px';d.style.width=(30+(i%6)*12)+'px';
  d.style.borderRadius=(i%6)*4+'px';${label ? "d.textContent='Card '+i;" : ''}document.body.append(d);
  d.animate({transform:['translate(0,0) rotate(0)','translate(90px,60px) rotate(180deg)'],opacity:[1,.4]},1000).pause()}</script>`;
const seek = t => `document.getAnimations().forEach((a,i)=>a.currentTime=${t}+i*7)`;
add('boxes', boxes(''), {width: 1280, height: 800, steps: [seek(0), 'shot', seek(330), 'shot', seek(700), 'shot']});
add('cards', boxes('.b{color:#fff;font:14px Arial;padding:4px}', true), {width: 1280, height: 800, steps: [seek(100), 'shot', seek(450), 'shot']});
add('effects', boxes(`.b{mix-blend-mode:multiply;box-shadow:0 4px 12px rgba(0,0,0,.4);filter:saturate(1.6)}
  .b:nth-child(3n){backdrop-filter:invert(1) blur(2px)}.b:nth-child(4n){mask-image:linear-gradient(#000,transparent)}`, true),
  {width: 1280, height: 800, steps: [seek(200), 'shot', seek(600), 'shot']});

// Canvas drawing, gradients, borders, text and SVG.
add('canvas', `<!doctype html><canvas width=600 height=300></canvas><script>const c=document.querySelector('canvas').getContext('2d');
  for(let i=0;i<12;i++){c.fillStyle='hsl('+i*30+' 60% 50%)';c.fillRect(i*48,300-i*20,40,i*20)}
  c.strokeStyle='#123';c.lineWidth=3;c.beginPath();for(let x=0;x<600;x+=10)c.lineTo(x,150+Math.sin(x/30)*60);c.stroke();
  c.font='20px Arial';c.fillStyle='#000';c.fillText('Canvas text ✓',20,30);
  const g=c.createRadialGradient(500,80,5,500,80,60);g.addColorStop(0,'gold');g.addColorStop(1,'transparent');c.fillStyle=g;c.fillRect(440,20,120,120)</script>`,
  {width: 640, height: 340});
add('styles', `<!doctype html><style>body{font:16px/1.4 Arial;margin:12px}div{margin:8px;padding:10px}
  .g{background:linear-gradient(135deg,#f06,#48f 60%,#0c9);border-radius:18px 4px;color:#fff}
  .r{background:repeating-linear-gradient(45deg,#eee 0 8px,#ccc 8px 16px);border:3px dashed #a33}
  .s{box-shadow:4px 6px 10px #0006,inset 0 0 0 2px #fc0;outline:2px solid #06c;outline-offset:3px}
  .t{transform:rotate(-4deg) skewX(8deg);opacity:.75;background:#def}.o{overflow:hidden;height:40px;border-radius:50%;background:#fed}
  table{border-collapse:collapse}td{border:1px solid #999;padding:4px 10px}.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:6px}
  .grid span{background:#cde;padding:6px}.flex{display:flex;justify-content:space-between;align-items:center}
  ul{columns:2}em{text-decoration:underline wavy red}code{font-family:monospace;background:#eee}</style>
  <div class=g>Gradient corners with <b>bold</b>, <i>italic</i> and <em>wavy</em> text</div>
  <div class=r>Repeating stripes and a dashed border</div><div class=s>Shadows and outline</div>
  <div class=t>Rotated, skewed, translucent</div><div class=o>Clipped ellipse with overflowing text that wraps over several lines and is cut off</div>
  <table><tr><td>A1</td><td>B1 longer cell</td></tr><tr><td colspan=2>Merged <code>code()</code></td></tr></table>
  <div class=grid><span>1</span><span>2</span><span>three</span><span>4</span></div>
  <div class=flex><button>Button</button><input value="Input text"><select><option>Choice</select><progress value=.4></progress></div>
  <ul><li>One</li><li>Two</li><li>Three</li><li>Four</li></ul>
  <p style="direction:rtl">مرحبا بالعالم and mixed text</p><p>日本語のテキストと漢字</p>
  <svg width=200 height=80><rect x=5 y=5 width=60 height=60 rx=10 fill=teal /><circle cx=110 cy=35 r=30 fill="none" stroke="purple" stroke-width=6 />
  <path d="M150 70 L180 10 L200 70 Z" fill="orange"/></svg>`, {width: 800, height: 900, steps: ['geometry', 'shot']});
add('styles scale 1.5', pages.at(-1)[1], {width: 600, height: 600, scale: 1.5, steps: ['shot']});

// Every CSS filter function, on solid boxes, text and gradients, inside and outside layers.
const filterList = ['opacity(.37)', 'grayscale(.6)', 'sepia(.8)', 'saturate(2.3)', 'saturate(.2)', 'hue-rotate(77deg)', 'invert(.7)',
  'brightness(1.4)', 'contrast(.6)', 'blur(2px)', 'drop-shadow(3px 4px 2px rgba(20,0,90,.6))', 'opacity(.8) saturate(1.7) hue-rotate(200deg)'];
add('filters', `<!doctype html><style>body{margin:8px;font:15px Arial}div{display:inline-block;width:140px;height:70px;margin:6px;padding:6px;
  background:linear-gradient(90deg,#e33,#3e3 50%,#33e);color:#fff;border-radius:10px;border:3px solid #fc0}
  div:nth-child(even){background:#3a7;color:#111;box-shadow:0 2px 6px #000a}</style>` +
  filterList.map((f, i) => `<div style="filter:${f}${i % 3 ? ';transform:rotate(' + (i * 7) + 'deg)' : ''}">Filter ${f}</div>`).join(''),
  {width: 760, height: 420, steps: ['shot']});
add('filters scale 2', pages.at(-1)[1], {width: 380, height: 210, scale: 2, steps: ['shot']});

// Script engine results (the compute benchmarks' kinds of work).
add('script results', '<!doctype html><title>s</title>', {width: 200, height: 100, steps: [
  `(()=>{const n=200000,s=new Uint8Array(n+1);let c=0;for(let i=2;i<=n;i++){if(!s[i]){c++;for(let j=i*i;j<=n;j+=i)s[j]=1}}return c})()`,
  `(()=>{const r=[];for(let i=0;i<3000;i++)r.push({id:i,name:'n'+((i*7919)%3001),score:(i*37)%101});
    return JSON.stringify(r.filter(x=>x.score>40).sort((a,b)=>b.score-a.score||a.name.localeCompare(b.name)).slice(0,30))})()`,
  `(()=>{const m=new Map(),s=new Set();for(let i=0;i<50000;i++){m.set('k'+(i%977),i);s.add(i*13%5003)}let t=0;for(const[k,v]of m)t+=v+k.length;return [t,s.size]})()`,
  `(()=>{const a=new Float64Array(65536);for(let i=0;i<a.length;i++)a[i]=Math.sin(i)*1000;
    return [...a].map(x=>x*2).filter(x=>x>0).reduce((p,x)=>p+x,0).toFixed(6)})()`,
  `(()=>{const w=['Äpfel','Zebra','Öl','Apfel','Mühle','Muehle','ähnlich','Ahorn'];return [w.slice().sort().join(),w.map(x=>x.normalize('NFD').length).join(),w.map(x=>x.toUpperCase()).join()]})()`,
  `(()=>{const a=[];a[9999999]=1;for(let i=0;i<10000;i++)a[(i*7919)%10000000]=i;let s=0;for(let i=0;i<10000;i++)s+=a[(i*7919)%10000000];return s})()`,
  `(()=>{let s='';for(let i=0;i<2000;i++)s+=String.fromCharCode(65+i%26);return [s.length,s.replace(/[AEIOU]/g,'').length,/(AB)+C/.exec(s)?.[0].length, (1.1).toFixed(20), 0.1+0.2, 2**53+1, (123.456).toExponential(3), BigInt(2)**100n+'' ]})()`,
  `(()=>{const o={a:'plain text run',b:'esc " \\\\ / '+String.fromCharCode(8,12,10,13,9)+' end',c:'\\u00e9\\u4e2d'+String.fromCodePoint(0x1F600)+' x',
    d:['long plain '.repeat(400),'mixed\\t'.repeat(50)]};const t=JSON.stringify(o);const back=JSON.parse(t);return [t.length,JSON.stringify(back)===t,back.c,back.b.length,back.d[1].length]})()`,
  `(()=>{const q=String.fromCharCode(34),s=String.fromCharCode(92);const bad=[q+s+'x'+q,q+'a'+s+'u12'+q,q+'unterminated',q+'ctl'+String.fromCharCode(1)+q];
    return bad.map(t=>{try{JSON.parse(t);return 'ok'}catch(e){return e.name}})})()`,
  `(()=>{const b=new Uint8Array([0,97,115,109,1,0,0,0,1,7,1,96,2,127,127,1,127,3,2,1,0,7,7,1,3,97,100,100,0,0,10,9,1,7,0,32,0,32,1,106,11]);
    return new WebAssembly.Instance(new WebAssembly.Module(b)).exports.add(20,22)})()`,
]});

// ------------------------------------------------------------- check
const got = {};
for (const [name, html, opts] of pages) got[name] = run(name, html, opts);
if (record) {
  writeFileSync(expectFile, JSON.stringify(got, null, 1) + '\n');
  console.log(`recorded ${Object.keys(got).length} pages to ${expectFile}`);
} else {
  const want = JSON.parse(readFileSync(expectFile, 'utf8'));
  const bad = [];
  for (const name of Object.keys(want)) {
    if (JSON.stringify(got[name]) !== JSON.stringify(want[name])) bad.push(`${name}:\n  want ${want[name].join(' | ')}\n  got  ${(got[name] ?? ['missing']).join(' | ')}`);
  }
  assert.deepEqual(Object.keys(got).sort(), Object.keys(want).sort(), 'page list');
  if (bad.length) { console.error(`FAIL ${bad.length} of ${Object.keys(want).length} pages differ from the baseline:\n` + bad.join('\n')); process.exit(1); }
  console.log(`PASS same output: ${Object.keys(want).length} pages match the baseline pixels, geometry and script results`);
}
