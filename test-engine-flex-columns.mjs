import { compareLayout } from './tools/compare-layout.mjs';

const viewport = {width: 320, height: 240};
const build=(css,body,wrapper,before='',after='') => '<!doctype html><style>body{margin:0}'+
  'main{width:256px;height:80px;columns:3;column-gap:8px;column-fill:auto;background:#fab}'+
  'section{display:flex;background:#fbc;}div{flex:none;background:#347;width:80px}'+
  'div:nth-child(even){background:#6b6}aside{contain:size;background:#345}'+css+'</style><main>'+before+
  (wrapper ? '<article style="'+wrapper+'">' : '')+'<section>'+body+'</section>'+
  (wrapper ? '</article>' : '')+after+'</main>';
const blocks=(...sizes)=>sizes.map(h=>'<div style="height:'+h+'px"></div>').join('');
const inner='<div><aside style="height:40px"></aside><aside style="height:70px"></aside></div>';
const cases=[
  ['short wrapper around a flexbox',build('section{flex-wrap:wrap}',blocks(40,40,80),'height:10px')],
  ['clipped wrapper around a flexbox',build('section{flex-wrap:wrap}',blocks(40,40,80),'height:80px;overflow:clip')],
  ['short flex container',build('section{height:80px;flex-wrap:wrap}',blocks(40,40,80))],
  ['item starting at container end',build('section{height:80px;flex-wrap:wrap}div{contain:size}',blocks(80,40))],
  ['short item with two unbreakable children',build('section{flex-wrap:wrap}div:last-child{height:20px}',
    blocks(60)+'<div><aside style="height:40px"></aside><aside style="height:90px"></aside></div>')],
  ['short flexbox and overflowing children',build('section{height:20px;flex-wrap:wrap;margin-top:60px}div{contain:size}',blocks(40,90))],
  ['column with distributed space',build('section{height:240px;flex-direction:column;justify-content:space-between}div{contain:size}',blocks(40,40))],
  ['row with distributed space',build('section{height:240px;flex-wrap:wrap;align-content:space-between}div{contain:size}',blocks(40,40))],
  ['end alignment in a row',build('section{height:240px}div{contain:size;width:40px}div:last-child{align-self:end}',blocks(40,40))],
  ['end alignment in a column',build('section{height:240px;flex-direction:column;justify-content:end}div{contain:size}',blocks(40,40))],
  ['overflowing monolith',build('section{height:160px}div{contain:size}',blocks(160))],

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
// The max-height budget includes space left blank by each forced
// break. Check the following sibling as well as the overflowing items.
for (const flow of ['column nowrap', 'row wrap']) {
  for (const perLine of flow === 'row wrap' ? [1, 2] : [1]) {
    for (const lead of [0, 15]) for (const edge of [0, 5]) {
      for (const limit of [0, 80, 105, 160, 240]) {
        const label = [flow, perLine, 'lead', lead, 'padding', edge, 'max', limit].join(' ');
        const line = blocks(...Array(perLine).fill(20));
        const css = `section{flex-flow:${flow};align-content:start;align-items:start;
            max-height:${limit}px;padding-block:${edge}px}
          div{width:${80/perLine}px}
          div:nth-child(${perLine}n+1):not(:first-child){break-before:column}`;
        const html = build(css, line.repeat(3), null,
          `<article style="height:${lead}px"></article>`, '<aside style="height:5px"></aside>');
        cases.push([label, html]);
      }
    }
  }
}
const expression = `[...document.querySelectorAll('article,section,div,aside')].map(e=>[...e.getClientRects()].map(r=>[r.x,r.y,r.width,r.height]))`;
await compareLayout(cases, viewport, expression);
console.log('Offline flex columns: '+cases.length+' fixtures match Chromium for geometry and all viewport RGB pixels');
