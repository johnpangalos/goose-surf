import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { capturePairs } from '../tools/compare-layout.mjs';

// Compare with Chromium directly. Two pages can match in a ruby reftest
// even when both paint the mark on top of the pronunciation.
const root = process.env.WPT_SRC ?? join(homedir(), '.cache/kitesurf-wpt/src');
const font = (await readFile(join(root, 'fonts/Ahem.ttf'))).toString('base64');
// The ruby cells need a face containing both the bases and the readings.
// A generic serif fallback can leave all the kana in the blue row blank.
const japanese = (await readFile(join(root, 'fonts/mplus-1p-regular.woff'))).toString('base64');
const modes = ['horizontal-tb', 'vertical-rl', 'vertical-lr'];
const sides = ['over right', 'under left'];
const boxes = [], stacks = [];
const size = '[document.querySelector("main").offsetWidth,document.querySelector("main").offsetHeight]';
const viewport = {width:190, height:190};
for (const mode of modes) for (const pos of sides) {
  const name = mode + '/' + pos;
  const css = 'writing-mode:' + mode + ';text-emphasis-position:' + pos;
  for (const px of [16,20,30,40]) for (const line of [1,2,3]) {
    boxes.push([name + '/' + px + '/' + line, `<!doctype html>
      <style>@font-face{font-family:Square;src:url(data:font/ttf;base64,${font})}
      main{font:${px}px/${line} Square;${css};text-orientation:upright;color:white;text-emphasis:"X" red}</style>
      <main><span>XX</span> .X</main>`]);
  }
  for (const ruby of ['over','under']) {
    stacks.push([name + '/' + ruby, `<!doctype html><meta charset=utf-8>
      <style>@font-face{font-family:Readings;src:url(data:font/woff;base64,${japanese})}
      main{font:16px/5 Readings;${css};color:white;ruby-position:${ruby};text-emphasis:circle red}rt{color:blue}</style>
      <main lang="ja">と<ruby>圏<rt>けん</rt>点<rt>てん</rt></ruby>を</main>`]);
  }
}

// Ignore differences in antialiasing. At 20px both the glyphs and their
// half-size marks have integer edges. Check the entire solid ink mask.
function mask(image) {
  const points = [];
  for (let i=0; i<image.length; i+=3) if (image[i+1]<128) points.push(i/3);
  return points;
}
let masks = 0;
for await (const {label, got, want, actual, expected} of capturePairs(boxes, viewport, size, process.env.RUNTIME)) {
  assert.deepEqual(got, want, label);
  if (label.includes('/20/')) {
    const ink = mask(expected);
    assert.equal(ink.length, 300, label);
    assert.deepEqual(mask(actual), ink, label);
    masks++;
  }
}

// Read the four red marks and two blue annotations in inline order.
// Compare the direction and separation of the rows independently of
// the system font's bearings.
function rows(image, label, height) {
  const vertical = label.startsWith('vertical');
  // M+ has no vertical metrics table. Its vertical advance follows
  // font ascent and descent, rather than the horizontal 16px em.
  const pitch = vertical ? height / 4 : 16;
  const red = [[],[],[],[]], blue = [[],[],[],[]];
  for (let i=0; i<image.length; i+=3) {
    if (image[i+1]>200) continue;
    const x = i/3 % viewport.width, y = Math.floor(i/3 / viewport.width);
    const cell = Math.floor(((vertical ? y : x) - 8) / pitch);
    assert(cell >= 0 && cell < 4, label);
    if (!red[cell]){console.log('outside',cell,x,y);continue;}
    (image[i]>image[i+2] ? red : blue)[cell].push(vertical ? x : y);
  }
  console.log('ruby',label,JSON.stringify([red,blue].map(a=>a.map(c=>[c.length,Math.min(...c),Math.max(...c)]))));
  const first = Math.min(...red[0]);
  assert(Number.isFinite(first) && red[3].length, label);
  return [1,2].map(j=>{
    assert(red[j].length && blue[j].length, label);
    assert(Math.max(...red[j])<Math.min(...blue[j]) || Math.min(...red[j])>Math.max(...blue[j]), label);
    return Math.sign(Math.min(...red[j])-first);
  });
}
const loaded = `(async () => {
  const faces = await document.fonts.load('16px Readings', 'と圏けん点てを●');
  await document.fonts.ready;
  return [faces.map(f=>f.status), ...${size}];
})()`;
for await (const {label, got, want, actual, expected} of capturePairs(stacks, viewport, loaded, process.env.RUNTIME, {wptClient:true})) {
  console.log('geom',label,got,want);
  for(const img of [actual,expected]){
    const rows={};const vertical=label.startsWith('vertical');
    for(let i=0; i<img.length; i+=3)if(img[i+1]<=200){
      const x=i/3%viewport.width,y=Math.floor(i/3/viewport.width);
      const k=(img[i]>img[i+2]?'R':'B')+(vertical?x:y);
      (rows[k]??=[]).push(vertical?y:x);
    }
    console.log('shape',JSON.stringify(Object.fromEntries(Object.entries(rows).map(([k,a])=>[k,[Math.min(...a),Math.max(...a),a.length]]))));
  }
  try {
  assert.deepEqual(got, want, label);
  assert.deepEqual(got[0], ['loaded'], label);
  assert.deepEqual(rows(actual,label,got[2]), rows(expected,label,want[2]), label);
  } catch (e) { console.log('assertion failed',String(e).slice(0,140)); process.exitCode=1; }
}
console.log(`${boxes.length} emphasis line boxes, ${masks} ink masks and ${stacks.length} ruby stacks matched Chromium`);
