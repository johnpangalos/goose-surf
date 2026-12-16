// Compare decoded frame data and what the canvas displays, independent of
// the WPT harness. Use the same pinned media files on both loopback pages.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';

const deps = resolve(process.env.KITESURF_TEST_DEPS ?? join(homedir(), '.cache/kitesurf-goose-deps'));
const { chromium } = createRequire(deps + '/')('playwright-core');
const root = join(process.env.WPT_SRC ?? join(homedir(), '.cache/kitesurf-wpt/src'),'webcodecs');
const fixtures = [
  ['four-colors.png','png'],
  ['four-colors.jpg','jpeg'],
  ['four-colors-limited-range-420-8bpc.jpg','jpeg'],
  ['four-colors.jpg','jpeg',0,{desiredWidth:100,desiredHeight:80}],
  ['four-colors-limited-range-420-8bpc.jpg','jpeg',0,{desiredWidth:160,desiredHeight:120}],
  ['four-colors.webp','webp'],
  ['four-colors-limited-range-420-8bpc.webp','webp'],
  ['four-colors-flip.gif','gif',0],
  ['four-colors-flip.gif','gif',1],
  ['four-colors.avif','avif'],
  ['four-colors-flip.avif','avif',0,{preferAnimation:false}],
  ['four-colors-flip.avif','avif',1,{preferAnimation:true}],
  ['four-colors-flip.avif','avif',6,{preferAnimation:true}]
];
// For planar AVIF also check every decoded byte before canvas conversion.
const planar = [
  'full-range-bt2020-pq-444-10bpc',
  ...[420,422,444].flatMap(sub => [
    'limited-range-'+sub+'-8bpc',
    'full-range-hlg-'+sub+'-10bpc',
    'full-range-hlg-'+sub+'-12bpc'
  ])
];
for (const name of planar) fixtures.push(['four-colors-'+name+'.avif','avif',0,{},true]);
const files = new Map(fixtures.map(([file])=>['/'+file,readFileSync(join(root,file))]));
const server = createServer((req,res) => {
  if (files.has(req.url)) return res.end(files.get(req.url));
  res.setHeader('content-type','text/html');
  res.end('<!doctype html><title>Image decoding</title>');
});
await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
const url = 'http://127.0.0.1:' + server.address().port;
const bin = process.env.KS_HOST || 'out/ks-serve';
const host = spawn(bin,['--port','0','--engine',resolve(bin,'../ks-engine'),'--assets',resolve(bin,'../assets')],{stdio:['ignore','pipe','inherit']});

async function sample(page,fixture) {
  return page.evaluate(async ([file,codec,index=0,options,hash]) => {
    const data = await (await fetch('/'+file)).arrayBuffer();
    const d = new ImageDecoder({type:'image/'+codec,data,transfer:[data],...options});
    const {image:f} = await d.decode({frameIndex:index});
    const t = d.tracks.selectedTrack;
    const metadata = [data.byteLength,f.codedWidth,f.codedHeight,f.displayWidth,f.displayHeight,
      f.format,f.colorSpace.toJSON(),f.timestamp,f.duration,t.animated,t.frameCount,String(t.repetitionCount)];
    d.close();
    const ctx = new OffscreenCanvas(f.displayWidth,f.displayHeight).getContext('2d');
    if (ctx.globalHDRHeadroom !== undefined) ctx.globalHDRHeadroom = Infinity;
    ctx.drawImage(f,0,0);
    const pixels = [];
    for (const x of [.25,.75]) for (const y of [.25,.75])
      pixels.push(...ctx.getImageData(x*f.displayWidth,y*f.displayHeight,1,1).data);
    const bytes = new Uint8Array(f.allocationSize());
    const layout = await f.copyTo(bytes);
    const planes = layout.map(({offset})=>bytes[offset]);
    f.close();
    const digest = hash ? Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))) : null;
    return {metadata,pixels,planes,digest};
  },fixture);
}
let goose, chrome;
try {
  const lines = createInterface({input:host.stdout});
  const first = await lines[Symbol.asyncIterator]().next();
  const endpoint = first.value?.match(/ws:\/\/\S+/)?.[0];
  if (!endpoint) throw Error('No browser endpoint from host');
  goose = await chromium.connectOverCDP(endpoint);
  const a = await goose.newPage();
  await a.goto(url);
  chrome = await chromium.launch({executablePath:process.env.CHROMIUM});
  const b = await chrome.newPage();
  await b.goto(url);
  const differences = [];
  let hashes = 0;
  for (const fixture of fixtures) {
    const [actual,reference] = await Promise.all([sample(a,fixture),sample(b,fixture)]);
    const label = JSON.stringify(fixture);
    assert.deepEqual(actual.metadata,reference.metadata,label);
    assert.equal(actual.metadata[0],0);
    if (fixture[4]) {
      assert.deepEqual(actual.digest,reference.digest,label+' decoded bytes');
      hashes++;
    }
    assert.equal(actual.planes.length,reference.planes.length);
    assert.ok(actual.planes.every((v,i)=>Math.abs(v-reference.planes[i])<=3),
      label+' planes '+actual.planes+' vs '+reference.planes);
    assert.equal(actual.pixels.length,reference.pixels.length);
    const delta = Math.max(...actual.pixels.map((v,i)=>Math.abs(v-reference.pixels[i])));
    if (delta > 3) differences.push(label+' pixels '+actual.pixels+' vs '+reference.pixels);
  }
  console.log(fixtures.length+' metadata and plane samples matched, '+hashes+' identical decoded buffers');
  console.log((fixtures.length-differences.length)+'/'+fixtures.length+' canvas comparisons within 3 levels');
  for (const mismatch of differences) console.error('DIFF',mismatch);
  if (differences.length) process.exitCode = 1;
} finally {
  await chrome?.close();
  await goose?.close();
  host.kill();
  server.close();
}
