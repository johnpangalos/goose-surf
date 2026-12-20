// Issue #40. Use the pinned WPT font and the same hosted clients as WPT.
// Pass the Playwright package directory and pinned headless shell as argv.
import assert from 'node:assert/strict';
import {isDeepStrictEqual as equal} from 'node:util';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {capturePairs, pixelDiff} from './tools/compare-layout.mjs';
import {gitRev, loadManifest} from './test/manifest.mjs';

const paths = async file => (await readFile(new URL('./docs/'+file,import.meta.url),'utf8'))
  .trim().split('\n').slice(1).map(line => line.split('\t'));
const original = (await paths('issue-wpt-6b154a0.tsv')).filter(([id]) => id === '#40');
const historical = (await paths('rendering-comparison.tsv')).map(([path]) => path);
const isVertical = path => /^\/css\/css-position\/(multicol\/)?static-position\/v(lr|rl)-/.test(path);
assert.equal(original.length,32);
if (process.argv[2] === '--list') {
  const tests = new Set(original.map(([,path]) => path));
  for (const path of historical) {
    if (path.startsWith('/css/CSS2/normal-flow/block-in-inline-') || isVertical(path) ||
        /^\/css\/css-position\/(static-position\/)?[^/]*(inline|dynamic-relayout-)/.test(path)) {
      tests.add(path);
    }
  }
  assert.equal(tests.size,76);
  console.log(JSON.stringify([...tests]));
  process.exit(0);
}

const root = process.env.WPT_SRC;
assert.equal(gitRev(root), loadManifest().revisions.wpt);
const ahem = (await readFile(join(root, 'fonts/Ahem.ttf'))).toString('base64');
const font = `@font-face{font-family:Ahem;src:url(data:font/ttf;base64,${ahem})}`;
const pairs = (cases, viewport, inspect) =>
  capturePairs(cases, viewport, inspect, process.env.RUNTIME, {wptClient:true});
const mismatches = [];
const modes = ['horizontal-tb','vertical-lr','vertical-rl'];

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
for (const path of historical.filter(isVertical)) {
  vertical.push([path,await sceneFor(path)]);
}
assert.equal(vertical.length,16);
const geometry = `(() => {
  const rect = r => [r.x,r.y,r.width,r.height];
  return Array.from(document.querySelectorAll('.abs,.cb-rect'), e => {
    const parent = e.offsetParent;
    return {box:rect(e.getBoundingClientRect()), slices:Array.from(e.getClientRects(),rect),
      offset:[e.offsetLeft,e.offsetTop],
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
assert.equal(count,144);

// The original #40 pages also contain Chromium reftest failures. Compare
// the test pages directly, recording a fragment/offset mismatch separately
// from a pixel mismatch. WPT still judges each page against its own reference.
const others = [];
for (const [,path,,,chromium] of original) {
  if (chromium !== 'FAIL' || !path.startsWith('/css/css-position/')) continue;
  others.push([path,await sceneFor(path)]);
}
assert.equal(others.length,18);
let covered = 0;
for await (const {label,got,want,actual,expected} of pairs(others,{width:800,height:600},geometry)) {
  assert(want.length > 0 && got.length === want.length,label);
  covered += want.length;
  if (!equal(got,want)) {
    console.log('mismatch',label,JSON.stringify({got,want}));
    mismatches.push(label);
  }
  const differing = key => got.filter((r,i) => !equal(r[key],want[i][key])).length;
  console.log('reference',label,JSON.stringify({boxes:got.length,rect:differing('box'),slices:differing('slices'),
    parent:differing('containing'),fragments:differing('parts'),offset:differing('offset'),
    pixels:pixelDiff(actual,expected,800).differentPixels}));
}

assert.equal(covered,116);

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
const viewport = {width:240,height:240};
const base = mode => `
  ${font}
  body {margin:0; color:transparent; font:16px/16px Ahem}
  main {margin:32px; width:160px; height:160px; writing-mode:${mode}; background:#eee}
  span {position:relative; background:green}
  .move span {left:12px;top:8px}
  #middle {inline-size:80px; block-size:32px; background:orange}
  i {position:absolute;display:inline; inline-size:8px;block-size:8px; background:blue}`;
for (const mode of modes) {
  for (const dir of ['ltr','rtl']) {
    const opposite = dir === 'ltr' ? 'rtl' : 'ltr';
    control.push([mode+' '+dir,`<!doctype html><style>
      ${base(mode)}
      #middle {position:relative; left:12px; top:8px}
    </style><main class="move" dir="${dir}"><section>X<span dir="${opposite}">XX</span></section>
      <div id="middle" dir="${opposite}"></div>
      <section><span dir="${opposite}">XXXXX<i></i></span>X</section></main>`]);
  }
}
const spans = `Array.from(document.querySelectorAll('span,#middle,i'),el=>{
    const r=el.getBoundingClientRect();
    return [r.x,r.y,r.width,r.height];
  })`;
const paragraphs = new Map();
for await (const {label,got,want,actual,expected} of pairs(control,viewport,spans)) {
  assert.deepEqual(got,want,label);
  assert(actual.equals(expected),label);
  paragraphs.set(label,want);
}

// For an inline with the opposite direction the pinned shell can disagree
// with its fresh rendering. Use explicit 16px cell positions for both
// fragments, plus the offsetParent origin and both descendant hit targets.
// UAX #9 isolates give P|XX and XXXXX|S in a left-to-right paragraph,
// XX|P and S|XXXXX in a right-to-left one. P and S are the outer letters.
function checkOpposite(label, boxes, pixels) {
  const [mode,dir] = label.split(' ');
  const rtl = dir === 'rtl';
  const physical = (u,v,w,h) => {
    if (mode === 'horizontal-tb') return [44+u,40+v,w,h];
    return [44+(mode === 'vertical-rl' ? 160-v-h : v),40+u,h,w];
  };
  const first = rtl ? 160-3*16 : 16;
  const last = rtl ? 160-5*16 : 0;
  const lead = physical(first,0,32,16);
  const tail = physical(last,48,80,16);
  const middle = physical(rtl ? 80 : 0,16,80,32);
  // Inline-start is the inner direction's start edge on the first
  // fragment. Block-end comes from the last, two pixels in on both axes.
  const pin = physical(first+(rtl ? 2 : 32-8-2),64-8-2,8,8);
  const auto = physical(rtl ? last+80 : last-8,48,8,8);
  assert.deepEqual(boxes[0].parts.map(r=>r.slice(0,4)),[lead,physical(0,16,160,32),tail],label);
  assert.deepEqual(boxes.slice(1).map(r=>r.box),[middle,pin,auto],label);
  for (const item of boxes.slice(1)) {
    assert.deepEqual(item.offset,['split',item.box[0]-lead[0],item.box[1]-lead[1]],label);
    assert.equal(item.parts[0][4],item.id,label+' hit '+item.id);
  }
  assert.deepEqual([lead,middle,tail,auto],paragraphs.get(mode+' '+dir),label);
  const ref = Buffer.alloc(pixels.length,255);
  const fill = ([x,y,w,h],color) => {
    for (let row=y;row<y+h;row++) for (let col=x;col<x+w;col++) {
      ref.writeUIntBE(color,(row*240+col)*3,3);
    }
  };
  fill([32,32,160,160],0xeeeeee);
  fill(lead,0x008000);
  fill(tail,0x008000);
  fill(middle,0xffa500);
  fill(pin,0xff0000);
  fill(auto,0x0000ff);
  assert.equal(pixelDiff(pixels,ref,240).differentPixels,0,label);
}

const cases = [];
for (const mode of modes) {
  for (const dir of ['ltr','rtl']) {
    for (const variant of ['auto','shifted','nested','both','inside','reveal']) {
      const opposite = dir === 'ltr' ? 'rtl' : 'ltr';
      const reverse = variant === 'nested' || variant === 'both';
      const child = variant === 'inside' ? ' dir="'+opposite+'"' : '';
      const label = [mode,dir,variant].join(' ');
      const reveal = variant === 'reveal' ? ' reveal' : '';
      const finalClass = (variant === 'auto' ? '' : 'move') + reveal;
      for (const edit of [true,false]) {
        const inner = edit && variant === 'both' ? dir : opposite;
        const attr = reverse ? ' dir="'+inner+'"' : '';
        cases.push([label,`<!doctype html><style>
          ${base(mode)}
          main.start {inline-size:104px}
          #pin {inset-inline-start:2px;inset-block-end:2px; background:red}
          .reveal #pin {inline-size:25%}
          .start.reveal #pin {display:none}
        </style><main data-variant="${variant}" class="${edit ? 'start'+reveal : finalClass}"
          dir="${edit ? opposite : dir}" data-dir="${dir}" data-class="${finalClass}">X<span id="split"${attr}>XX<div
          id="middle"${child}><i id="pin"></i></div>XXXXX<i id="auto"></i></span>X</main>`]);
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
let direct = 0, independent = 0;
for await (const fresh of pairs(cases,viewport,read)) {
  if (!changed) { changed=fresh; continue; }
  const {label,got,want,actual,expected} = changed;
  assert.equal(label,fresh.label);
  assert.notDeepEqual(got[0],got[1],label+' edits must change layout');
  assert.deepEqual(got[1],fresh.got[1],label+' relayout');
  assert(actual.equals(fresh.actual),label+' relayout pixels');
  const stable = equal(want[1],fresh.want[1]) && expected.equals(fresh.expected);
  const diff = pixelDiff(actual,expected,240).differentPixels;
  const freshDiff = pixelDiff(actual,fresh.expected,240).differentPixels;
  console.log('split',label,JSON.stringify({chromiumStable:stable,diff,freshDiff}));
  if (/ (nested|both)$/.test(label)) {
    assert.deepEqual(got[1][1].box,fresh.want[1][1].box,label+' intervening sibling');
    checkOpposite(label,got[1],actual);
    independent++;
  } else {
    assert(stable,label);
    assert.deepEqual(got[1],want[1],label);
    assert.equal(diff,0,label);
    direct++;
  }
  changed=undefined;
}
assert.equal(direct,24);
assert.equal(independent,12);
assert.deepEqual(mismatches,[]);
console.log('Matched 24 Chromium pairs and 12 explicit paragraph and positioning controls');
