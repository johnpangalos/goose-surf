// After a standard build, run node test/svg-scale.mjs <playwright-dir> <chrome-path>.
// This file is a standalone review aid. It is not registered in a workflow.
import assert from 'node:assert/strict';
import { capturePairs } from '../tools/compare-layout.mjs';
const viewport = {width: 80, height: 80};
const wrap = content => '<!doctype html><style>body{margin:0;background:#234}svg,div{display:block;width:80px;height:80px;overflow:hidden;transform-origin:0 0}</style>'+content;
const svg = (attributes, paths, width) => wrap('<svg stroke="#ee8844" stroke-width="'+width+'" fill="none" '+attributes+'>'+paths.map(d=>'<path d="'+d+'"/>').join('')+'</svg>');
const matrix = 'transform="scale(.25)"';
const css = 'style="transform:scale(.25)"';
const defs = [
  ['integral',matrix,['M16 20 H64'],['M4 5 H16']],
  ['fractional',matrix,['M16 21 H64'],['M4 5.25 H16']],
  ['CSS',css,['M16 21 H64'],['M4 5.25 H16']],
  ['origin','style="transform-origin:16px 12px;transform:translate(.5px,.25px) scale(.25)"',['M16 20 H64'],['M16.5 14.25 H28.5'],[12.5,9.25,20,20]],
  ['clip',matrix,['M-16 20 H96'],['M0 5 H20']],
  ['opacity',matrix+' style="opacity:.5"',['M16 20 H64','M40 8 V48'],['M4 5 H16','M10 2 V12']],
];
const cases = [];
const boxes = new Map();
for (const [name,attrs,scaled,direct,bounds=[0,0,20,20]] of defs) {
  cases.push([name,svg(attrs,scaled,8)], [name+' direct',svg(name==='opacity'?'style="opacity:.5"':'',direct,2)]);
  boxes.set(name,bounds);
  boxes.set(name+' direct',[0,0,80,80]);
}
cases.push(['HTML',wrap('<div style="background:#ee8844;transform:scale(.25)"></div>')],
           ['HTML direct',wrap('<div style="background:#ee8844;width:20px;height:20px"></div>')]);
boxes.set('HTML',[0,0,20,20]);
boxes.set('HTML direct',[0,0,20,20]);
const expr = '(()=>{const r=document.querySelector("svg,div").getBoundingClientRect();return [r.x,r.y,r.width,r.height]})()';
const diff = (a,b) => {
  assert.equal(a.length, viewport.width * viewport.height * 3);
  assert.equal(b.length, a.length);
  let count=0, peak=0;
  for(let i=0;i<a.length;i+=3){
    const d=Math.max(...[0,1,2].map(c=>Math.abs(a[i+c]-b[i+c])));
    if(d) count++;
    peak=Math.max(peak,d);
  }
  return {count,peak};
};
const captures=new Map();
for await(const {label,got,want,actual,expected} of capturePairs(cases,viewport,expr)) {
  assert.deepEqual(got,boxes.get(label),label+' Surf box');
  assert.deepEqual(want,boxes.get(label),label+' Chromium box');
  captures.set(label,[actual,expected]);
}
assert.equal(captures.size,cases.length);
const failures=[];
for(const [label,images] of captures) {
  if(label.endsWith(' direct'))continue;
  const direct=captures.get(label+' direct');
  const results=images.map((im,i)=>diff(im,direct[i]));
  console.log(label,JSON.stringify({surf:results[0],chromium:results[1]}));
  if(results[0].count) failures.push(label);
}
const surf=name=>captures.get(name)[0];
assert(surf('fractional').equals(surf('CSS')));
assert(!surf('fractional').equals(surf('integral')),'the quarter-pixel displacement must be visible');
const rgb=(name,x,y)=>surf(name).readUIntBE(3*(y*viewport.width+x),3);
assert.equal(rgb('clip',19,4),0xee8844);
assert.equal(rgb('clip',20,4),0x223344);
assert.equal(rgb('opacity',9,4),rgb('opacity',7,4),'overlap is attenuated once');
assert.notEqual(rgb('opacity',7,4),0x223344);
assert.notEqual(rgb('opacity',7,4),0xee8844);
assert.deepEqual(failures,[]);
