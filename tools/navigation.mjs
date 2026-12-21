// A real navigation and one viewport PNG per visit. The benchmark driver owns
// process lifetimes, including fresh Chromium profiles and Surf host selection.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, readFile, readdir, realpath, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { dirname, join, relative } from 'node:path';
import { gitRev, loadManifest, sha256File } from '../test/manifest.mjs';
import { checkCard, serveCard } from '../test/navigation-card.mjs';
import { colors } from './reference-png.mjs';

const viewport = {width:240, height:128};
const {width, height} = viewport;
// Match the canvasMetrics face, alphabetic baseline and probe point.
const canvas = {
  selector:'canvas', rect:[0,0,100,50],
  html:`<style>@font-face{font-family:CanvasTest;src:url(/fonts/CanvasTest.ttf)}
    canvas{display:block}</style><canvas width="100" height="50"></canvas>`,
};
const cases = {
  layout: {
    selector:'#margin-center', rect:[24,0,72,16], pixel:[30,8,0xddeeff],
    file:'fixtures/block-margins.html',
  },
  assets: {
    selector:'#tiles', rect:[12,12,80,20], pixel:[18,48,0x00ff00],
    html:`<style>
      @font-face { font-family:Blocks; src:url(/fonts/Ahem.ttf) }
      #tiles { position:absolute; left:12px; top:12px; font:20px/20px Blocks; color:#184568 }
      img { position:absolute; left:12px; top:44px }
    </style><span id="tiles">XX X</span><img src="/images/green-16x16.png">`,
  },
  canvasReady: {...canvas, pixel:[5,5,0x00ff00]},
  canvasFirst: {...canvas, diagnostic:true},
  state: {
    selector:'#selected', rect:[16,48,160,24], pixel:[160,60,0x137558],
    html:`<style>
      main { padding:16px }
      section { background:#dbe3e9; width:96px; height:24px; margin-bottom:8px }
      #selected { background:#137558; width:160px }
    </style><main><section></section><section></section><section></section></main>
    <script>
      addEventListener('load', () => {
        const chosen = document.querySelectorAll('section')[1];
        chosen.id = 'selected';
        chosen.setAttribute('aria-selected','true');
      });
    </script>`,
  },
  frame: {
    selector:'iframe', rect:[8,8,128,64], pixel:[20,20,0x703aae],
    html:`<iframe src="/child" style="display:block;border:none;margin:8px;width:128px;height:64px"></iframe>`,
  },
};

const sha256 = data => createHash('sha256').update(data).digest('hex');

// Hash relative names and bytes, independent of the location and enumeration order.
async function assetDigest(assets) {
  const names = [];
  for (const entry of await readdir(assets,{recursive:true,withFileTypes:true})) {
    if (entry.isDirectory()) continue;
    assert(entry.isFile(), 'Expected regular files in the Surf assets tree');
    names.push(relative(assets,join(entry.parentPath,entry.name)));
  }
  return sha256(JSON.stringify(names.sort().map(name => [name,sha256File(join(assets,name))])));
}

export async function navigationInputs(root, assets) {
  const sources = {
    'fonts/Ahem.ttf':'font/ttf',
    'fonts/CanvasTest.ttf':'font/ttf',
    'images/green-16x16.png':'image/png',
  };
  execFileSync('git',['-C',root,'diff','--exit-code','HEAD','--',...Object.keys(sources)]);
  const fixtureSha256 = {};
  const files = new Map();
  for (const [path, mime] of Object.entries(sources)) {
    const data = await readFile(join(root,path));
    fixtureSha256[path] = sha256(data);
    files.set('/'+path, [mime, data]);
  }
  const page = '<!doctype html><style>body{margin:0;background:white}</style>';
  files.set('/child', ['text/html', page+'<div id="badge" style="width:64px;height:32px;background:#703aae"></div>']);
  for (const [name, item] of Object.entries(cases)) {
    const body = item.file ? await readFile(item.file,'utf8') : page + item.html;
    for (const visit of ['cold','warm']) {
      const path = '/'+name+'?visit='+visit;
      // Uniquely identify each loaded document, including the second visit.
      const marker = '<script>addEventListener("load",()=>{document.documentElement.dataset.visit="'+visit+'"})</script>';
      files.set(path, ['text/html',body+marker]);
    }
  }
  const server = createServer((req,res) => {
    if (serveCard(req.url,res)) return;
    const file = files.get(req.url);
    if (!file) return res.writeHead(404).end();
    const [type,data] = file;
    res.writeHead(200, {'Content-Type':type, 'Cache-Control':type==='text/html' ? 'no-store' : 'max-age=3600'});
    res.end(data);
  });
  return {server, assetsSha256:await assetDigest(assets), fixtureSha256};
}

async function ready({name,selector}) {
  const box = document.querySelector(selector);
  if (name === 'assets') {
    const faces = await document.fonts.load('20px Blocks');
    const img = document.images[0];
    await Promise.all([document.fonts.ready, img.decode()]);
    if (!faces.length || !img.complete || img.naturalWidth !== 16 || img.naturalHeight !== 16)
      throw new Error('Asset readiness failed');
  }
  if (name === 'canvasReady' || name === 'canvasFirst') {
    const font='67px CanvasTest';
    if (name === 'canvasReady') {
      const faces=await document.fonts.load(font,'AA');
      await document.fonts.ready;
      if (faces.length!==1 || !document.fonts.check(font,'AA')) throw new Error('Canvas font unavailable');
    }
    const ctx=box.getContext('2d');
    ctx.fillStyle='red';
    ctx.fillRect(0,0,100,50);
    ctx.font=font;
    ctx.textBaseline='alphabetic';
    ctx.fillStyle='lime';
    ctx.fillText('AA',0,50);
  }
  if (name === 'frame' && !box.contentDocument.getElementById('badge'))
    throw new Error('Child document not ready');
  if (name === 'state' && box.getAttribute('aria-selected') !== 'true')
    throw new Error('Selection did not commit');
  const {x,y,width,height} = box.getBoundingClientRect();
  return [document.documentElement.dataset.visit, document.readyState,
    innerWidth, innerHeight, devicePixelRatio, x,y,width,height];
}

function difference(a, b) {
  assert.equal(a.length,b.length);
  let count=0, first=null;
  for (let i=0; i<a.length; i+=3) {
    if (a[i]===b[i] && a[i+1]===b[i+1] && a[i+2]===b[i+2]) continue;
    count++;
    first ??= [(i/3)%width, Math.floor(i/3/width)];
  }
  return {count, first};
}

// Only accept the exact square glyphs as an alternative to Chromium's
// LCD-filtered edges. No arbitrary color drift, area mask or shifted boxes.
function sharpAhem(reference) {
  const sharp=Buffer.from(reference);
  for (const x of [12,32,52,72,92]) for (const col of [x-1,x]) {
    const ink = col>=12 && col<52 || col>=72 && col<92;
    for (let y=12; y<32; y++) {
      const i=(y*width+col)*3;
      sharp.writeUIntBE(ink?0x184568:0xffffff,i,3);
      if (Math.abs(reference[i]-sharp[i])>80 || Math.abs(reference[i+1]-sharp[i+1])>24 ||
          Math.abs(reference[i+2]-sharp[i+2])>57) return null;
    }
  }
  return sharp;
}

function summary(samples) {
  const result={};
  for (const key of Object.keys(samples[0])) {
    const values=samples.map(row=>row[key]).filter(Number.isFinite).sort((a,b)=>a-b);
    const at = q => values[Math.ceil(values.length*q)-1];
    result[key] = values.length ? {n:values.length,p50:at(.5),p95:at(.95)} : null;
  }
  return result;
}

// Linux scheduler and PSS counters can be unavailable for some child processes.
function sample(treeSample,pid,cpu) {
  if (process.platform!=='linux' || !pid) return null;
  try { return treeSample(pid,cpu); }
  catch (err) {
    if (err.code==='EACCES' || err.code==='EPERM') return null;
    throw err;
  }
}

// Follow the linked package, independently of how the current shell was configured.
export async function navigationBuild({KS_ENGINE='out/ks-engine', KS_HOST} = process.env) {
  const binary = await realpath(KS_ENGINE);
  const dynamic = execFileSync('readelf', ['-Wd', binary], {
    encoding:'utf8', env:{...process.env, LC_ALL:'C'},
  });
  const linked = /\(NEEDED\).*\[engine\.so\]/.test(dynamic);
  if (linked) assert(/\((?:RUNPATH|RPATH)\).*\[\$ORIGIN\]/.test(dynamic), 'Expected engine.so beside ks-engine');
  const host = KS_HOST || 'host/ks-serve.mjs';
  const hostPath = host.includes('/') ? host : execFileSync('which', [host], {encoding:'utf8'}).trim();
  const tools = ['tools/bench-browser.mjs','tools/navigation.mjs','tools/reference-png.mjs','test/navigation-card.mjs'];
  return {
    engine:sha256File(binary), backend:linked ? 'aot' : 'clang',
    engineLibrarySha256:linked ? sha256File(join(dirname(binary),'engine.so')) : null,
    host:KS_HOST || 'node', hostSha256:sha256File(hostPath),
    benchmarkSha256:Object.fromEntries(tools.map(path=>[path,sha256File(path)])),
  };
}

export async function navigation({launch, stop, treeSample, runs, playwright, assets}) {
  const {CHROMIUM, WPT_SRC, FIREFOX='0'} = process.env;
  assert(CHROMIUM && WPT_SRC, 'Set CHROMIUM and WPT_SRC (docs/navigation.md)');
  assert.equal(playwright,'1.65.1');
  assert.match(execFileSync(CHROMIUM,['--version'],{encoding:'utf8'}),/\b159\.0\.8154\.6\b/);
  assert.equal(gitRev(WPT_SRC),loadManifest().revisions.wpt);
  assert(['0','1'].includes(FIREFOX));
  const kinds=['chromium','goose'];
  if (FIREFOX==='1') kinds.push('firefox');
  const output=process.env.NAV_OUTPUT || 'out/navigation';
  await mkdir(output,{recursive:true});
  const {server, assetsSha256, fixtureSha256}=await navigationInputs(WPT_SRC,assets);
  const report = {
    revision:gitRev('.'), ...await navigationBuild(), playwright,
    assets, assetsSha256, fixtureSha256,
    passed:false, reference:'Chromium 159.0.8154.6', wpt:gitRev(WPT_SRC), viewport, dpr:1,
    firefox:FIREFOX==='1'?'required 159.0':'not requested',
    kitesurf:'unavailable for fresh launches', runs, checks:[], cards:[], firstUse:[], timings:[],
  };
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const origin='http://127.0.0.1:'+server.address().port;
  try {
    let readyCanvas;
    for (const [name,item] of Object.entries(cases)) {
      let reference, sharp;
      const samples = Object.fromEntries(kinds.map(kind=>[kind,{cold:[],warm:[]}]));
      for (let i=0;i<runs;i++) {
        for (let j=0;j<kinds.length;j++) {
          const kind=kinds[(i+j)%kinds.length];
          try {
            const {context,pid}=await launch(kind).catch(err=>{
              report.launchFailure=kind;
              throw err;
            });
            const page=await context.newPage();
            page.setDefaultTimeout(15000);
            await page.setViewportSize(viewport);
            const errors=[];
            page.on('pageerror',err=>errors.push(err.message));
            for (const visit of ['cold','warm']) {
              const label=[name,kind,visit].join('-');
              const url=origin+'/'+name+'?visit='+visit;
              const cpu=new Map();
              const before=sample(treeSample,pid,cpu);
              const t0=performance.now();
              const response=await page.goto(url,{waitUntil:'load'});
              const loaded=performance.now();
              const state=await page.evaluate(ready,{name,selector:item.selector});
              const settled=performance.now();
              const png=await page.screenshot({type:'png'});
              const end=performance.now();
              const cpuMs=before===null?null:sample(treeSample,pid,cpu);
              const pssKiB=sample(treeSample,pid,null);
              samples[kind][visit].push({loadMs:loaded-t0, readyMs:settled-t0,
                captureMs:end-settled, totalMs:end-t0, cpuMs, pssKiB});

              const rgb=colors(png,width,height);
              if (!reference) {
                assert.equal(kind,'chromium');
                reference=rgb;
                if (name==='assets') sharp=sharpAhem(rgb);
                if (name==='canvasReady') readyCanvas=rgb;
              }
              const diff=difference(reference,rgb);
              const match = !diff.count ? 'exact'
                : sharp && rgb.equals(sharp) ? 'sharp Ahem' : 'different';
              if (!i || match==='different') {
                const suffix=i?'-'+(i+1):'';
                await writeFile(join(output,label+suffix+'.png'),png);
              }
              assert.equal(response?.status(),200,label);
              assert.equal(page.url(),url,label);
              assert.deepEqual(errors,[],label);
              assert.deepEqual(state,[visit,'complete',width,height,1,...item.rect],label);
              if (item.diagnostic) {
                report.firstUse.push({label,trial:i+1,...diff, pixel:rgb.readUIntBE((5*width+5)*3,3),
                  vsReady:difference(readyCanvas,rgb).count});
                continue;
              }
              const [x,y,color]=item.pixel;
              assert.equal(rgb.readUIntBE((y*width+x)*3,3),color,label);
              if (name==='assets') assert.equal(rgb.readUIntBE((18*width+18)*3,3),0x184568,label);
              report.checks.push({label,trial:i+1,match,...diff});
            }
            if (name==='state' && kind==='chromium' && !i) {
              // A real extra paint must fail the same full-frame comparison.
              await page.evaluate(() => {
                const dot=document.createElement('div');
                dot.style.cssText='position:absolute;left:1px;top:1px;width:1px;height:1px;background:red';
                document.body.appendChild(dot);
              });
              const png=await page.screenshot();
              await writeFile(join(output,'negative.png'),png);
              report.negative=difference(reference,colors(png,width,height));
              assert.deepEqual(report.negative,{count:1,first:[1,1]});
            }
          } finally { await stop(); }
        }
      }
      for (const kind of kinds) for (const visit of ['cold','warm']) {
        const rows=samples[kind][visit];
        report.timings.push({name,kind,visit,summary:summary(rows),samples:rows});
      }
      if (item.diagnostic) {
        console.log(name,'diagnostic frames differing from ready canvas',report.firstUse.filter(r=>r.vsReady).length);
      } else {
        const rows=report.checks.filter(r=>r.label.startsWith(name+'-'));
        console.log(name, kinds.join(', '), runs, 'pairs each, exact',rows.filter(r=>!r.count).length,
          'sharp Ahem',rows.filter(r=>r.match==='sharp Ahem').length, 'mismatched',rows.filter(r=>r.match==='different').length);
      }
    }
    assert.equal(report.firstUse.length,kinds.length*runs*2);
    assert.equal(report.checks.length,(Object.keys(cases).length-1)*kinds.length*runs*2);
    assert(report.negative);
    const failed=report.checks.filter(r=>r.match==='different');
    assert.equal(failed.length,0,JSON.stringify(failed.slice(0,4)));
    // Run final-state HTTP controls separately from the timed visits.
    for (const kind of kinds) {
      try {
        const {context}=await launch(kind);
        await checkCard({context,kind,origin,viewport,output,difference,records:report.cards});
      } finally { await stop(); }
    }
    assert.equal(report.cards.length,4*kinds.length);
    report.passed=true;
  } finally {
    server.close();
    await writeFile(join(output,'report.json'),JSON.stringify(report,null,2)+'\n');
  }
}
