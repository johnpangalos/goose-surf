import { compareLayout } from './tools/compare-layout.mjs';

const viewport = {width: 320, height: 240};
const build=(css,body) => '<!doctype html><style>body{margin:0}'+
  'main{width:256px;height:80px;columns:3;column-gap:8px;column-fill:auto;background:#fab}'+
  'section{display:flex;background:#fbc;}div{flex:none;background:#347;width:80px}'+
  'div:nth-child(even){background:#6b6}aside{contain:size;background:#345}'+css+'</style><main><section>'+body+'</section></main>';
const blocks=(...sizes)=>sizes.map(h=>'<div style="height:'+h+'px"></div>').join('');
const inner='<div><aside style="height:40px"></aside><aside style="height:70px"></aside></div>';
const cases=[
  ['tall row',build('',blocks(160))],
  ['tall column',build('section{flex-direction:column}',blocks(40,120))],
  ['two lines',build('section{flex-wrap:wrap}',blocks(40,120))],
  ['reversed column',build('section{flex-direction:column-reverse}',blocks(40,120))],
  ['two rows reordered',build('section{flex-wrap:wrap}div:first-child{order:1}',blocks(40,120))],
  ['three rows',build('section{flex-wrap:wrap}',blocks(60,40,60))],
  ['tall adjacent items',build('div{width:40px}',blocks(120,160))],
  ['avoid inside item',build('section{flex-wrap:wrap}div:last-child{break-inside:avoid}',blocks(40,70))],
  ['contain size item',build('section{flex-wrap:wrap}div:last-child{contain:size}',blocks(40,70))],
  ['forced between rows',build('section{flex-wrap:wrap}div:last-child{break-before:column}',blocks(40,70))],
  ['forced break in a column flexbox',build('section{flex-direction:column}div:last-child{break-before:column}',blocks(40,70))],
  ['contained child',build('',inner)],
  ['contained child then row',build('section{flex-wrap:wrap}',inner+blocks(40))],
  ['unbreakable overflow',build('section{contain:size;height:180px}',blocks(180))],
  ['avoid row',build('section{flex-wrap:wrap;break-inside:avoid}',blocks(40,120))],
  ['scrollable flex container',build('section{overflow:auto}',blocks(160))],
  ['scrollable flex item',build('section{flex-wrap:wrap}div:last-child{overflow:auto}',blocks(40,70))]
];
const expression = `[...document.querySelectorAll('section,div,aside')].map(e=>[...e.getClientRects()].map(r=>[r.x,r.y,r.width,r.height]))`;
await compareLayout(cases, viewport, expression);
console.log('Offline flex columns: '+cases.length+' fixtures match Chromium for geometry and all viewport RGB pixels');
