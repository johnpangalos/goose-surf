import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { capturePairs } from '../tools/compare-layout.mjs';

const root = process.env.WPT_SRC ?? join(homedir(), '.cache/kitesurf-wpt/src');
const font = (await readFile(join(root, 'fonts/Ahem.ttf'))).toString('base64');
const modes = ['horizontal-tb', 'vertical-rl', 'vertical-lr', 'sideways-lr', 'sideways-rl'];

// Two siblings occupy the same square. The later one should cover the
// interior, even when it paints only a background or shares a layer.
function mark(kind, color) {
  const content = kind === 'outer' ? '<span class="atom">X</span>' : kind === 'span' ? '&nbsp;' : 'X';
  return `<span class="${kind}" style="color:${color}">${content}</span>`;
}
const overlap = [];
for (const mode of modes.slice(0,3)) for (const layer of ['static','relative']) {
  for (const a of ['text','atom','span','outer']) for (const b of ['text','atom','span']) {
    overlap.push([[mode,layer,a,b].join('/'), `<!doctype html><style>
      @font-face { font-family:Square; src:url(data:font/ttf;base64,${font}) }
      body { margin:0 }
      div { writing-mode:${mode}; font:20px/1 Square; width:20px; height:20px; white-space:nowrap }
      i { position:${layer}; font-style:normal }
      i>span+span { margin-inline-start:-20px }
      .span,.atom,.outer { background:currentColor }
      .atom { display:inline-block; width:20px; height:20px }
    </style><div><i>${mark(a,'red')}${mark(b,'lime')}</i></div>`]);
  }
}
let differing = 0;
for await (const {label, actual, expected} of capturePairs(overlap, {width:40,height:40}, '0', process.env.RUNTIME, {wptClient:true})) {
  // Ahem can extend beyond its advance. Count all raster differences
  // separately from the question of which sibling is on top.
  if (!Buffer.from(actual).equals(Buffer.from(expected))) differing++;
  for (let y=2; y<18; y++) for (let x=2; x<18; x++) {
    const i = 3*(y*40+x);
    assert.deepEqual([...expected.slice(i,i+3)], [0,255,0], label+' reference');
    assert.deepEqual([...actual.slice(i,i+3)], [0,255,0], label);
  }
}
console.log(`${overlap.length} overlap interiors matched Chromium, ${differing} full images differed`);

// A fully covered checkbox can pass a reftest despite being misplaced.
// Compare all three boxes, including fractional baseline offsets.
const geometry = [];
for (const mode of modes) for (const orientation of ['mixed','sideways']) {
  for (const type of ['checkbox','radio']) {
    let html = `<!doctype html><style>
      body { margin:0 }
      div { position:absolute; writing-mode:${mode}; text-orientation:${orientation} }
    </style>`;
    for (const [i,text] of ['Test','あいう',''].entries()) {
      for (const [j,margin] of ['','margin:0','margin:4px 2px'].entries()) {
        html += `<div style="left:${i*150}px;top:${j*110}px"><input type="${type}" style="${margin}"><label>${text}</label></div>`;
      }
    }
    geometry.push([[mode,orientation,type].join('/'),html]);
  }
}
const rects = `Array.from(document.querySelectorAll('div'), d => [d,d.firstChild,d.lastChild].map(e=>{
  const b=e.getBoundingClientRect();
  return [b.x-d.offsetLeft,b.y-d.offsetTop,b.width,b.height];
}))`;
let count = 0;
for await (const {label,got,want} of capturePairs(geometry,{width:500,height:370},rects,process.env.RUNTIME,{wptClient:true})) {
  assert.deepEqual(got,want,label);
  count += got.length;
}
console.log(`${count} control, label and line box combinations matched Chromium`);

const fields = [];
for (const mode of modes) for (const dir of ['ltr','rtl']) {
  fields.push([mode+'/'+dir,`<!doctype html><style>
    input { position:absolute; left:0; top:0; writing-mode:${mode}; direction:${dir} }
    input[type=text] { font:13px monospace; inline-size:100px }
  </style><input type=text><input type=button value="label&#10;abc"><input type=file>`]);
}
const sizes = `(async()=>{
  const [e,b,f] = document.querySelectorAll('input');
  const frame = () => new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve,0)));
  e.value='m'.repeat(45);
  e.focus();
  e.setSelectionRange(45,45);
  await frame();
  const end = [e.scrollLeft,e.scrollTop];
  e.blur();
  await frame();
  return [e.clientWidth,e.clientHeight,e.scrollWidth,e.scrollHeight,b.offsetWidth,b.offsetHeight,f.offsetWidth,f.offsetHeight,end,[e.scrollLeft,e.scrollTop]];
})()`;
for await (const {label,got,want} of capturePairs(fields,{width:300,height:300},sizes,process.env.RUNTIME,{wptClient:true})) {
  assert.deepEqual(got,want,label);
}
console.log(`${fields.length} editor scroll areas, focus and blur offsets, and button and file input sizes matched Chromium`);

// Both button implementations should align neighboring text with the
// last label line, even with scrollable overflow or a fixed height.
const buttons = [];
for (const display of ['inline','inline-block','inline-table']) {
  for (const overflow of ['hidden','auto','visible']) for (const text of ['ABC','1<br>2']) {
    buttons.push([[display,overflow,text].join('/'),`<!doctype html><style>
      body { margin:0 }
      button,input { font:inherit; height:60px; display:${display}; overflow:${overflow} }
    </style>
    <p>a<button>${text}</button><span>b</span></p>
    <p>a<input type="button" value="${text.replace('<br>','&#10;')}"><span>b</span></p>`]);
  }
}
const baselines = `Array.from(document.querySelectorAll('button,input,span'), e => {
  const b = e.getBoundingClientRect();
  return [b.x,b.y,b.width,b.height];
})`;
for await (const {label,got,want} of capturePairs(buttons,{width:320,height:200},baselines,process.env.RUNTIME,{wptClient:true})) {
  assert.deepEqual(got,want,label);
}
console.log(`${buttons.length} button and adjacent text layouts matched Chromium`);
