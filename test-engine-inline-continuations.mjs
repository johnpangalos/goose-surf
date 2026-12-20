// Issue #40. Use the pinned WPT font and the same hosted clients as WPT.
// Pass the Playwright package directory and pinned headless shell as argv.
import assert from 'node:assert/strict';
import {isDeepStrictEqual as equal} from 'node:util';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {capturePairs, pixelDiff} from './tools/compare-layout.mjs';
import {gitRev, loadManifest} from './test/manifest.mjs';

const root = process.env.WPT_SRC;
assert.equal(gitRev(root), loadManifest().revisions.wpt);
const ahem = (await readFile(join(root, 'fonts/Ahem.ttf'))).toString('base64');
const font = `@font-face{font-family:Ahem;src:url(data:font/ttf;base64,${ahem})}`;
const pairs = (cases, viewport, inspect) =>
  capturePairs(cases, viewport, inspect, process.env.RUNTIME, {wptClient:true});
const mismatches = [];

async function sceneFor(path) {
  const html = await readFile(join(root,path),'utf8');
  assert(!/<script\b/i.test(html));
  const scene = html.replace(/<link[^>]*href="\/fonts\/ahem.css"[^>]*>/i, '<style>'+font+'</style>');
  assert.notEqual(scene,html);
  return scene;
}

// These are the original 16 files. Each page has either six or twelve
// absolute descendants. Count individual boxes, separately from pixels.
const vertical = [];
const table = await readFile(new URL('./docs/rendering-comparison.tsv',import.meta.url),'utf8');
for (const row of table.split('\n')) {
  const path = row.split('\t')[0];
  if (!/^\/css\/css-position\/(multicol\/)?static-position\/v(lr|rl)-/.test(path)) continue;
  vertical.push([path,await sceneFor(path)]);
}
assert.equal(vertical.length,16);
const geometry = `(() => {
  const rect = r => [r.x,r.y,r.width,r.height];
  return Array.from(document.querySelectorAll('.abs,.cb-rect'), e => {
    const parent = e.offsetParent;
    return {box:rect(e.getBoundingClientRect()), offset:[e.offsetLeft,e.offsetTop],
      containing:parent && parent.className, parts:parent && Array.from(parent.getClientRects(),rect)};
  });
})()`;
let count = 0;
for await (const {label,got,want,actual,expected} of pairs(vertical, {width:800,height:600}, geometry)) {
  assert.equal(want.length,label.includes('/multicol/') ? 6 : 12);
  const exact = got.filter((r,i) => equal(r.box,want[i]?.box)).length;
  count += exact;
  const index = want.findIndex((r,i) => !equal(r,got[i]));
  console.log('vertical',label,exact,want.length,pixelDiff(actual,expected,800).differentPixels,
    index < 0 ? '' : JSON.stringify([got[index],want[index]]));
  if (index >= 0 || got.length !== want.length) mismatches.push(label);
}
console.log(count,'of 144 historical absolute boxes match');

// The original #40 pages also contain Chromium reftest failures. Compare
// the test pages directly, recording a fragment/offset mismatch separately
// from a pixel mismatch. WPT still judges each page against its own reference.
const issue = await readFile(new URL('./docs/issue-wpt-6b154a0.tsv',import.meta.url),'utf8');
const others = [];
for (const row of issue.trim().split('\n')) {
  const [id,path,,,chromium] = row.split('\t');
  if (id !== '#40' || chromium !== 'FAIL' || !path.startsWith('/css/css-position/')) continue;
  others.push([path,await sceneFor(path)]);
}
assert.equal(others.length,18);
for await (const {label,got,want,actual,expected} of pairs(others,{width:800,height:600},geometry)) {
  assert(want.length > 0 && got.length === want.length,label);
  const differing = key => got.filter((r,i) => !equal(r[key],want[i][key])).length;
  console.log('raw',label,JSON.stringify({got,want}));
  console.log('reference',label,JSON.stringify({boxes:got.length,rect:differing('box'),
    parent:differing('containing'),fragments:differing('parts'),offset:differing('offset'),
    pixels:pixelDiff(actual,expected,800).differentPixels}));
}

// The one shared tentative miss gives the scroller a width but no height.
// Check its actual size against a deliberately constrained second axis.
const overflow = `<!doctype html><style>body{margin:0}main{overflow:hidden}
  div{width:50px;height:50px}</style><main><div></div></main>`;
const scroll = `(() => {
  const scroller = document.querySelector('main');
  const read = (width,height) => {
    scroller.style.width = width + 'px';
    scroller.style.height = height;
    scroller.scrollTo(scroller.scrollWidth,scroller.scrollHeight);
    const r = scroller.getBoundingClientRect();
    return [r.width,r.height,scroller.scrollLeft,scroller.scrollTop];
  };
  return [5.1,5.5,5.9].map(size => [read(size,'auto'),read(size,size+'px')]);
})()`;
for await (const {got,want} of pairs([['subpixel',overflow]],{width:100,height:100},scroll)) {
  for (const [[w,h,x,y],[sw,sh,sx,sy]] of [...got,...want]) {
    assert.equal(h,50);
    assert.equal(y,0);
    assert.equal(w,sw);
    assert.equal(sw,sh);
    assert.equal(x,sx);
    assert.equal(sx,sy);
    assert(sy>40);
  }
  console.log('subpixel overflow',JSON.stringify({got,want}));
}

// Explicit paragraph boundaries let the two directional isolates be
// measured independently of the inline interrupted by a block.
const control = [];
for (const mode of ['horizontal-tb','vertical-lr','vertical-rl']) {
  for (const dir of ['ltr','rtl']) {
    const opposite = dir === 'ltr' ? 'rtl' : 'ltr';
    for (const variant of ['span','bdi']) {
      const inner = '<'+variant+' dir="'+opposite+'">';
      const end = '</'+variant+'>';
      control.push([mode+' '+dir+' '+variant,`<!doctype html><style>
        ${font}body {margin:0; color:transparent; font:16px/16px Ahem}
        main {margin:32px; width:160px; height:160px; writing-mode:${mode}; background:#eee}
        span,bdi {position:relative; background:green;left:12px;top:8px}
        #middle {position:relative;left:12px;top:8px;inline-size:80px;block-size:32px;background:orange}
        i {position:absolute;display:inline; inline-size:8px;block-size:8px; background:blue}
      </style><main dir="${dir}"><section>X${inner}XX${end}</section><div id="middle" dir="${opposite}"></div><section>${inner}XXXXX<i></i>${end}X</section></main>`]);
    }
  }
}
const spans = `Array.from(document.querySelectorAll('span,bdi,#middle,i'),el=>{
    const r=el.getBoundingClientRect();
    return [el.localName,r.x,r.y,r.width,r.height,getComputedStyle(el).unicodeBidi];
  })`;
for await (const {label,got,want} of pairs(control,{width:240,height:240},spans)) {
  console.log('manual',label,JSON.stringify({got,want}));
}

const cases = [];
for (const mode of ['horizontal-tb','vertical-lr','vertical-rl']) {
  for (const dir of ['ltr','rtl']) {
    for (const variant of ['auto','shifted','nested','both','inside','reveal']) {
      const shift=variant!=='auto';
      const opposite = dir === 'ltr' ? 'rtl' : 'ltr';
      const inner = variant === 'nested' || variant === 'both' ? ' dir="'+opposite+'"' : '';
      const child = variant === 'inside' ? ' dir="'+opposite+'"' : '';
      const label = [mode,dir,variant].join(' ');
      for (const edit of [true,false]) {
        cases.push([label,`<!doctype html><style>
          ${font}
          body {margin:0; color:transparent; font:16px/16px Ahem}
          main {margin:32px; width:160px; height:160px; writing-mode:${mode}; background:#eee}
          main.start {inline-size:104px}
          #split {position:relative; background:green}
          .move #split {left:12px;top:8px}
          #middle {inline-size:80px; block-size:32px; background:orange}
          i {position:absolute;display:inline; inline-size:8px;block-size:8px; background:blue}
          #pin {inset-inline-start:2px;inset-block-end:2px; background:red}
          .reveal #pin {inline-size:25%}
          .start.reveal #pin {display:none}
        </style><main data-variant="${variant}" id="root" class="${(edit ? 'start' : shift ? 'move' : '') + (variant==='reveal'?' reveal':'')}"
          dir="${edit ? (dir==='ltr'?'rtl':'ltr') : dir}" data-dir="${dir}" data-class="${shift?'move':''}${variant==='reveal'?' reveal':''}">X<span id="split"${edit && variant==='both' ? ' dir="'+dir+'"' : inner}>XX<div id="middle"${child}><i id="pin"></i></div>XXXXX<i id="auto"></i></span>X</main>`]);
      }
    }
  }
}
const read = `(() => {
  const m = document.querySelector('main');
  const inspect = () => ['split','middle','pin','auto'].map(id => {
    const el = document.getElementById(id);
    const rect = r => [r.x,r.y,r.width,r.height];
    const parts = Array.from(el.getClientRects(), r => [...rect(r),
      document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.id]);
    return {id,parts,box:rect(el.getBoundingClientRect()),
      offset:[el.offsetParent?.id,el.offsetLeft,el.offsetTop]};
  });
  const before = inspect();
  if (m.classList.contains('start')) {
    if (m.getAttribute('data-variant')==='both') document.getElementById('split').dir=m.dir;
    m.dir = m.getAttribute('data-dir');
    m.className = m.getAttribute('data-class');
  }
  return [before,inspect()];
})()`;
let changed;
for await (const fresh of pairs(cases,{width:240,height:240},read)) {
  if (!changed) { changed=fresh; continue; }
  const {label,got,want,actual,expected} = changed;
  const live = equal(got[1],fresh.got[1]) && actual.equals(fresh.actual);
  const ref = equal(want[1],fresh.want[1]) && expected.equals(fresh.expected);
  const pixels = pixelDiff(actual,expected,240);
  const diff = pixels.differentPixels;
  const ok = live && ref && equal(got[1],want[1]) && !diff;
  console.log('split',label,JSON.stringify({ok,live,ref,diff,first:pixels.first,got:got[1],want:want[1],fresh:fresh.want[1],freshRef:equal(got[1],fresh.want[1]),freshPixels:pixelDiff(actual,fresh.expected,240).differentPixels,firstMatch:equal(got[0],want[0])}));
  if (!ok) mismatches.push(label);
  changed=undefined;
}
console.log('baseline',mismatches);
