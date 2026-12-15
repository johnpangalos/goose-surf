import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { colors } from './tools/reference-png.mjs';

// Deterministic local geometry and paint, not a network-host test.
const root = fileURLToPath(new URL('.', import.meta.url));
const viewport = {width: 320, height: 240};
const rect='<rect x="30" y="26" width="56" height="32" fill="#24805f"/>';
const filter=(primitive, shape=rect, attrs='') =>
  '<!doctype html><style>body{margin:0}svg{display:block}</style>'+
  '<svg width="200" height="120"><defs><filter id="f" filterUnits="userSpaceOnUse"'+
  ' x="0" y="0" width="180" height="100" color-interpolation-filters="sRGB" '+attrs+'>'+
  primitive+'</filter></defs><g filter="url(#f)">'+shape+'</g></svg>';
const css=(value) => '<!doctype html><style>body{margin:0}#sample{margin:26px 30px;'+
  'width:56px;height:32px;background:#24805f;filter:'+value+'}</style><div id=sample></div>';
const nested = child => `<!doctype html><style>
  body{margin:0;background:#f9eeee}
  section{transform:translate(24px,16px);width:100px;height:80px;background:#128f42}
  div{width:60px;height:40px;transform:translate(10px,20px);${child}}
  aside{width:20px;height:20px;background:#c00055;transform:translate(25px,-12px)}
</style><section><div></div></section><aside></aside>`;
// Two fragments in the same inline SVG. The data URL's fragment selects
// a filter without becoming part of its image bytes.
const definitions = '<svg xmlns="http://www.w3.org/2000/svg">'+
  '<filter id="x"><feOffset dx="4"/></filter>'+
  '<filter id="y"><feOffset dy="-2"/></filter></svg>';
const inline = 'data:image/svg+xml,'+encodeURIComponent(definitions);
const base64 = 'data:image/svg+xml;base64,'+Buffer.from(definitions).toString('base64');
const matrix = (display, space='') => css('url(#invert)') +
  `<svg style="display:${display}" width="0" height="0"><defs>
    <filter id="invert" ${space}><feColorMatrix type="matrix"
      values="-1 0 0 0 1  0 -1 0 0 1  0 0 -1 0 1  0 0 0 1 0"/></filter>
  </defs></svg>`;
const cases=[
  ['rendered SVG defaults to linear RGB', matrix('block'),1],
  ['hidden SVG uses source color space', matrix('none'),1],
  ['explicit interpolation in a hidden SVG', matrix('none','color-interpolation-filters="linearRGB"'),1],
  ['opacity applies to overlapping content once', nested('background:#0000ff;opacity:.5')
    .replace('<div></div>', '<div><b style="display:block;width:40px;height:20px;background:#ffe400"></b></div>'),2],
  ['opacity with filter retains independent effect',nested('background:#ff00ff;opacity:.5;filter:invert(1)'),1],
  ['nested transform and filter with sibling',nested('background:#0000ff;filter:invert(1)')],
  ['backdrop reads transformed parent',nested('backdrop-filter:invert(1)')],
  ['no backdrop above the document root',
    '<!doctype html><style>html{background:#129764;backdrop-filter:invert(1)}body{height:60px}</style>'],
  ['inline SVG filter fragments compose in order',css(`url("${inline}#x") url("${inline}#y")`)],
  ['base64 SVG fragment',css(`url(${base64}#y)`)],
  ['offset backdrop filter keeps the layer origin', nested(`backdrop-filter:url("${inline}#x")`)],
  ['feOffset moves SourceGraphic',filter('<feOffset dx="12" dy="8"/>')],
  ['filter region clips displaced paint',filter('<feOffset dx="112" dy="8"/>')],
  ['feFlood clipped to SourceAlpha',filter('<feFlood flood-color="#ea5827" result="paint"/>'+
    '<feComposite in="paint" in2="SourceAlpha" operator="in"/>')],
  ['named primitive results and feMerge order',filter(
    '<feOffset dx="12" dy="8" result="moved"/><feMerge><feMergeNode in="moved"/>'+
    '<feMergeNode in="SourceGraphic"/></feMerge>',rect+
    '<rect x="30" y="26" width="20" height="16" fill="#e85139"/>')],
  ['feColorMatrix swaps opaque channels',filter(
    '<feColorMatrix type="matrix" values="0 0 1 0 0  0 1 0 0 0  1 0 0 0 0  0 0 0 1 0"/>')],
  ['feMorphology dilates opaque shape',filter('<feMorphology operator="dilate" radius="4 2"/>')],
  ['feComponentTransfer changes only selected channels',filter(
    '<feComponentTransfer><feFuncR type="linear" slope="2"/>'+
    '<feFuncB type="linear" slope="0"/></feComponentTransfer>')],
  ['zero Gaussian deviation preserves source pixels',filter('<feGaussianBlur stdDeviation="0"/>')],
  ['CSS brightness clamps RGB',css('brightness(2)')],
  ['CSS invert',css('invert(1)')],
  ['CSS filters compose in order',css('invert(1) brightness(2)')],
  ['fractional RGB conversion',css('invert(1) brightness(0.5)'),1],
];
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
  for (const [label,html,tolerance=0] of cases) {
    const input=[{t:'commit',url:'https://fixture.invalid/',html,metrics:{...viewport,deviceScaleFactor:1}},
      {t:'cdp',id:1,method:'Page.captureScreenshot',params:{format:'png'}}];
    const output=execFileSync(join(root,'out/ks-engine'),[join(root,'out/assets')],{cwd:root,env:{},
      input:input.map(x=>JSON.stringify(x)).join('\n')+'\n',timeout:15000,maxBuffer:2_000_000,encoding:'utf8'})
      .trim().split('\n').map(l=>JSON.parse(l));
    await page.setContent(html);
    const capture=output.find(x=>x.id===1);
    assert(capture?.result?.data,JSON.stringify(capture));
    const pixels=png=>colors(png,viewport.width,viewport.height);
    const actual=pixels(Buffer.from(capture.result.data,'base64'));
    const expected=pixels(await page.screenshot());
    if (!actual.equals(expected)) {
      let different=0, maxDelta=0;
      for(let i=0;i<actual.length;i+=3) {
        const delta=Math.max(...[0,1,2].map(c=>Math.abs(actual[i+c]-expected[i+c])));
        if(delta>tolerance) different++;
        maxDelta=Math.max(maxDelta,delta);
      }
      if(different) failures.push({label,differentPixels:different,maxDelta});
    }
  }
} finally { await browser.close(); }
assert.equal(failures.length,0,JSON.stringify(failures,null,2));
console.log('Offline CSS/SVG filters: '+cases.length+' fixtures match Chromium (per-case RGB tolerances, at most two channel levels)');
