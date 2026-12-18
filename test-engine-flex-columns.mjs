import { capturePairs, compareLayout, pixelDiff } from './tools/compare-layout.mjs';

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
// The two parallel flex lines need different breaks. Change the
// order independently of document order and check every fragment.
for (const flow of ['wrap', 'wrap-reverse']) for (const dir of ['ltr','rtl']) {
  for (const gap of [0, 12]) for (const order of [0, -1]) {
    const css = `main{width:${240+gap*3}px;columns:4;column-gap:${gap}px;column-fill:auto;height:80px;direction:${dir}}
      section{display:flex;flex-flow:column ${flow};height:320px;position:relative}
      div{width:30px;flex:none} div:nth-child(even){background:teal}
      aside{contain:size} article{position:absolute;background:orange;width:8px;height:20px}`;
    const box = (h, props='') => `<div style="height:${h}px;${props}"></div>`;
    const pack = (a,b,props='') => `<div style="${props}"><aside style="height:${a}px"></aside><aside style="height:${b}px"></aside></div>`;
    const inst = `order:${order};`;
    const avoid = 'break-inside:avoid;';
    const forced = 'break-before:column;';
    const bodies = [
      ['avoid',box(135,avoid)+box(120,avoid+inst)+box(105,avoid)+box(110,avoid)+box(70,avoid)],
      ['expand',pack(70,50)+pack(25,65,inst)+box(60)+pack(40,70)+pack(20,50)+box(75)],
      ['forced',box(105)+box(150,forced+'margin-top:-15px;')+box(125)+box(160,forced)],
      ['inset',pack(70,50)+box(110,avoid+inst)+box(140)+box(115,avoid)+'<article style="top:90px"></article>'],
      ['bottom',pack(70,50)+box(110,avoid+inst)+box(140)+box(115,avoid)+'<article style="bottom:20px;left:8px"></article>'],
      ['cross',pack(70,50)+box(110,avoid+inst)+box(140)+box(115,avoid)+'<article style="top:70px;left:30px"></article>']
    ];
    for (const [kind,body] of bodies) {
      if (kind === 'forced' && order) continue;
      cases.push([[kind,flow,dir,gap,order].join(' '),build(css,body)]);
    }
  }
}
// Each item has its own breaks, but the row has one shared height.
for (const flow of ['row', 'row-reverse']) for (const dir of ['ltr','rtl']) {
  for (const gap of [0, 8]) {
    const css = `main{width:${240+gap*4}px;columns:5;column-gap:${gap}px;direction:${dir}}
      section{flex-flow:${flow} wrap} div{width:24px} article{position:absolute;background:orange;width:8px;height:20px}`;
    const item = (sizes, props='', end='') => '<div style="'+props+'">'+
      sizes.map(h=>'<aside style="height:'+h+'px"></aside>').join('')+end+'</div>';
    const stack = item([64,24]);
    const peer = item([],'height:160px');
    const bodies = [
      ['peer',stack+peer],
      ['fixed-row',item([64,24],'position:relative;height:88px','<article style="top:88px"></article>')+peer],
      ['both',stack+item([56,32])],
      ['wrap-row',stack+item([56,32])+item([32,64])+stack+peer],
      ['anchor',item([64,24],'position:relative','<article></article>')+item([56,32])]
    ];
    for (const [kind,body] of bodies) cases.push([[kind,flow,dir,gap].join(' '),build(css,body)]);
  }
}
// An inset on a positioned grandchild may resolve against either box.
for (const flow of ['row', 'column']) for (const dir of ['ltr','rtl']) {
  for (const positioned of ['static','relative']) for (const top of [0,70,100]) for (const left of ['auto','3px']) {
    const css = `main{direction:${dir}}section{position:relative;flex-direction:${flow};height:240px}
      div{position:${positioned};height:240px}article{position:absolute;background:teal;top:${top}px;bottom:0;left:${left};width:20px}`;
    cases.push([['nested',flow,dir,positioned,top,left].join(' '),build(css,'<div><article></article></div>')]);
  }
}
// Static alignment comes from the flexbox even when the outer box is positioned.
for (const flow of ['row','column']) for (const dir of ['ltr','rtl']) {
  for (const align of ['center','flex-end']) {
    const css = `main{position:relative;direction:${dir}}section{flex-direction:${flow};height:240px;
      justify-content:${align};align-items:${align}} article{position:absolute;background:teal;width:16px;height:40px}`;
    cases.push([['outer',flow,dir,align].join(' '),build(css,'<article></article>')]);
  }
}
// An overflowing child starts a continuation but adds no empty column after it.
for (const flow of ['wrap','wrap-reverse']) for (const dir of ['ltr','rtl']) {
  const css = `main{direction:${dir}}section{flex-flow:column ${flow};height:80px}div{width:40px}`;
  const line = '<div style="height:48px"></div><div style="height:32px">'+
    '<aside style="height:48px"></aside><aside style="height:112px"></aside></div>';
  cases.push([['overflow',flow,dir].join(' '),build(css,line+line)]);
}
// Avoid the boundary while letting the taller neighbor fragment.
for (const flow of ['block','flex','wrap']) for (const dir of ['ltr','rtl']) {
  for (const edge of ['before','after']) for (const h of [25,40,60]) {
    const css = `main{direction:${dir};columns:4;width:264px}section{display:${flow==='block'?'block':'flex'};flex-flow:column ${flow==='wrap'?'wrap':'nowrap'};${flow==='wrap'?'height:280px':''}}
      div{width:30px}`;
    const box=(n,prop='')=>`<div style="height:${n}px;${prop}"></div>`;
    const body=box(h)+box(80-h,edge==='after'?'break-after:avoid':'')+
      box(200,edge==='before'?'break-before:avoid':'')+(flow==='wrap'?box(280):'');
    cases.push([['boundary',flow,dir,edge,h].join(' '),build(css,body)]);
  }
}
for (const flow of ['row','row-reverse']) for (const dir of ['ltr','rtl']) {
  for (const reverse of [false,true]) {
    const css = `main{direction:${dir}}section{flex-flow:${flow} ${reverse?'wrap-reverse':'wrap'};height:160px}div{width:40px}`;
    const box=(n,prop='')=>`<div style="height:${n}px;${prop}"></div>`;
    const rows=[box(40)+box(40,'break-before:column'),box(40)+box(40),box(80,'break-before:avoid')+box(80)];
    cases.push([['reverse',flow,dir,reverse].join(' '),build(css,(reverse?rows.reverse():rows).join(''),'','<aside style="height:40px"></aside>')]);
  }
}
// A positioned sibling consumes no room before the first in-flow flexbox.
for (const flow of ['wrap','wrap-reverse']) for (const dir of ['ltr','rtl']) {
  for (const edge of ['before','after']) {
    const css = `main{position:relative;width:232px;columns:5;direction:${dir}}
      section{flex-flow:column ${flow};height:400px}div{width:20px}`;
    const box=(n,prop='')=>`<div style="height:${n}px;${prop}"></div>`;
    const pair = box(40)+box(40,edge==='after'?'break-after:avoid':'')+
      box(260,edge==='before'?'break-before:avoid':'');
    const before = '<article style="position:absolute;background:orange;width:8px;height:40px"></article>';
    cases.push([['absolute',flow,dir,edge].join(' '),build(css,pair+box(400),'',before)]);
  }
}
// A gap crossing the column edge leaves no space at the next column's top.
for (const align of ['space-between','space-around','space-evenly']) {
  for (const flow of ['row','row-reverse','column']) for (const dir of ['ltr','rtl']) {
    const row=flow!=='column';
    const css = `main{direction:${dir};height:60px}
      section{flex-flow:${flow} wrap;height:${row?180:116}px;border:2px solid teal;
      ${row?'align':'justify'}-content:${align}}div{width:${row?38:76}px;height:${row?50:14}px}`;
    cases.push([['distributed',flow,dir,align].join(' '),build(css,'<div></div>'.repeat(row?6:4))]);
  }
  for (const dir of ['ltr','rtl']) {
    const css=`main{direction:${dir};height:60px}
      section{flex-flow:column wrap;height:112px;border:2px solid teal;
      justify-content:${align}}div{width:76px;height:25px}`;
    cases.push([['fractional column',dir,align].join(' '),build(css,'<div></div>'.repeat(4))]);
  }
}
// The first row grows at the forced break. An overflowing child by
// itself should leave the border at the bottom of its original box.
for (const dir of ['ltr','rtl']) for (const height of [20,30,40]) {
  const css = `main{direction:${dir}}section{flex-wrap:wrap}div{width:40px}`;
  const content = `<div><article style="height:${height}px"></article>
    <article style="height:30px;break-before:column"></article></div><div></div>`;
  cases.push([['expanded',dir,height].join(' '),build(css,content)]);
  cases.push([['overflow',dir,height].join(' '),build(css+'section{height:60px}div{border:3px solid teal}',
    `<div><article style="height:${100+height}px"></article></div>`)]);
}
// Positive margins can span more than one fragment. Check the positions
// of the other items and the sibling following the flex container.
for (const flow of ['row','row-reverse']) for (const dir of ['ltr','rtl']) {
  const css = `main{direction:${dir};width:240px;column-gap:0;columns:6}
    section{flex-direction:${flow};position:relative}div{width:20px}`;
  for (const mt of [40,80,120,160,210]) for (const lead of [0,30]) {
    const pair = `<div style="height:120px;margin-top:${mt}px"></div><div style="height:80px;margin-top:30px"></div>`;
    const before = lead?'<article style="height:30px"></article>':'';
    for (const forced of [false,true]) {
      const rule=forced?'div+div{break-before:column}':'';
      cases.push([[forced?'row-forced':'row-margin',flow,dir,mt,lead].join(' '),build(css+rule,pair,'',before)]);
    }
  }
}
for (const flow of ['wrap','wrap-reverse']) for (const dir of ['ltr','rtl']) {
  const css = `main{direction:${dir}}section{flex-flow:column ${flow};height:40px}div{width:40px}`;
  const item=(h,style='')=>`<div style="height:${h}px;${style}"></div>`;
  for (const pos of [0,1]) for (const edge of ['avoid','column']) {
    const a=pos?'':'break-after:'+edge;
    const b=pos?'break-after:'+edge:'';
    const body=item(20)+item(20,a)+item(40,b);
    const before=edge==='avoid'?'<article style="height:40px"></article>':'';
    cases.push([['end-'+edge,flow,dir,pos].join(' '),build(css,body,'',before,'<aside style="height:40px"></aside>')]);
  }
  for (const mt of [0,20,80,120]) {
    const pack=item(40)+item(40,'margin-top:80px;break-before:column')+item(160);
    const body=pack+item(80,`break-before:column;margin-top:${mt}px`)+item(80);
    cases.push([['parallel',flow,dir,mt].join(' '),build(css+'section{height:320px}',body)]);
  }
}
// Both block insets use the full size across the fragmented flexbox.
for (const mode of ['vertical-rl','vertical-lr']) for (const dir of ['ltr','rtl']) {
  for (const flow of ['row','column','column wrap']) {
    const css = `main{writing-mode:${mode};direction:${dir};width:80px;height:200px;columns:4;column-gap:0}
      section{position:relative;flex-flow:${flow};block-size:320px}
      div{width:auto;inline-size:25px;block-size:${flow==='row'?320:160}px}
      article{position:absolute;background:orange;inline-size:12px;block-size:125px}`;
    const content='<div></div>'.repeat(flow==='column wrap'?4:2);
    for (const edge of ['start','end']) for (const inset of [0,35,90]) {
      const mark=`<article style="inset-block-${edge}:${inset}px;inset-inline-start:8px"></article>`;
      cases.push([['vertical',mode,dir,flow,edge,inset].join(' '),build(css,content+mark)]);
    }
  }
}
// A single specified axis leaves the other one to static alignment.
for (const mode of ['vertical-rl','vertical-lr']) for (const dir of ['ltr','rtl']) {
  for (const flow of ['row','column']) for (const align of ['flex-start','center','flex-end']) {
    const css = `main{writing-mode:${mode};direction:${dir};width:80px;height:200px;columns:4;column-gap:0}
      section{position:relative;flex-flow:${flow};block-size:320px;justify-content:${align};align-items:${align}}
      div{width:auto;inline-size:25px;block-size:${flow==='row'?320:160}px}
      article{position:absolute;background:orange;inline-size:12px;block-size:120px}`;
    for (const edge of ['inline','block']) {
      const mark=`<article style="inset-${edge}-start:8px"></article>`;
      cases.push([['auto-'+edge,mode,dir,flow,align].join(' '),build(css,'<div></div>'.repeat(2)+mark)]);
    }
  }
}
for (const dir of ['ltr','rtl']) for (const top of [0,60,120]) for (const lead of [0,80]) {
  const css = `main{direction:${dir}}section{position:relative;flex-flow:column;height:320px}
    article{position:absolute;top:${top}px;width:25px;height:120px;background:orange}`;
  for (const prev of [0,80,100]) {
    const body=blocks(lead)+'<div>'+blocks(prev)+'<article></article>'+blocks(120)+'</div>';
    cases.push([['nested-offset',dir,top,lead,prev].join(' '),build(css,body)]);
  }
}
// A negative margin can pull the border above the next column.
// The break and any empty continuation remain in that column.
for (const flow of ['row wrap','column']) for (const dir of ['ltr','rtl']) {
  const box=(h,margin=0,rule='')=>`<div style="width:60px;height:${h}px;margin-top:${margin}px;${rule}"></div>`;
  const css=`main{margin-top:100px;direction:${dir};width:300px;columns:5;column-gap:0}section{flex-flow:${flow}}`;
  for (const first of [30,80,120]) for (const pull of [10,40,80,120]) for (const side of ['before','after']) {
    const body=box(first,0,side==='after'?'break-after:column':'')+box(60,-pull,side==='before'?'break-before:column':'');
    cases.push([['negative',flow,dir,first,pull,side].join(' '),build(css,body)]);
  }
  for (const h of [40,80]) for (const mt of [0,20,40]) {
    const body=box(h,-h+mt,'break-before:column').repeat(4);
    cases.push([['repeat',flow,dir,h,mt].join(' '),build(css,body)]);
  }
}
// A forced break moves the child of a fixed-height item. The next
// item can start beside that overflow, including at a margin edge.
for (const dir of ['ltr','rtl']) {
  const box=(h,rule='',kids='')=>`<div style="height:${h}px;${rule}">${kids}</div>`;
  const css=`main{direction:${dir};width:320px;columns:4;column-gap:0}section{flex-flow:column}`;
  for (const height of [60,80,110,160]) for (const part of [20,50]) {
    for (const before of [false,true]) for (const margin of [0,10]) for (const next of [false,true]) {
      const kids=box(part,before?'':'break-after:column')+box(10,before?'break-before:column':'');
      const body=box(height,'',kids)+box(40,'margin-top:'+margin+'px;'+(next?'break-before:column':''))+box(30);
      cases.push([['nested',dir,height,part,+before,margin,+next].join(' '),build(css,body)]);
    }
  }
  for (const height of [20,80,110]) for (const before of [false,true]) for (const margin of [10,70,80,90]) {
    const body=box(height,before?'':'break-after:column')+box(30,'margin-top:'+margin+'px;'+(before?'break-before:column':''));
    cases.push([['positive',dir,height,+before,margin].join(' '),build(css,body)]);
  }
  // With balanced columns the static position follows the flexbox's
  // own end, even when a descendant continues into the next column.
  for (const height of [40,60,80,120]) for (const flow of ['row wrap','column']) {
    for (const part of [5,15]) for (const over of [0,10,90,120]) {
      const body=box(part)+box(10,'break-before:column')+box(5,'',box(over));
      const style=`main{direction:${dir};width:160px;height:auto;column-fill:balance;columns:2;column-gap:0;position:relative}
        section{flex-flow:${flow};height:${height}px;align-content:space-between}`;
      const label=['balance',dir,height,flow,part,over].join(' ');
      cases.push([label,build(style,body,'','',box(20,'position:absolute'))]);
    }
  }
}
// Nested sequential columns use the space left by the preceding block.
// The first row of columns can be shorter than the ones that follow.
for (const dir of ['ltr','rtl']) for (const n of [2,4]) for (const lead of [0,20,40,60]) {
  const box=(h,rule='')=>`<div style="height:${h}px;${rule}"></div>`;
  const css=`main{direction:${dir};width:320px;columns:4;column-gap:0}article{columns:${n};column-fill:auto;column-gap:0;background:#def}section{flex-flow:row wrap;position:relative}section>div{width:100%}`;
  const start=80-lead, room=start*n;
  const half='width:50%;',avoid='break-inside:avoid;';
  for (const [kind,body] of [
    ['simple',box(start)+box(room)+box(80)],
    ['over',box(room-10)+box(100)+box(110)],
    ['avoid',box(room-start)+box(160,half)+box(120,half+avoid)+box(80)],
    ['together',box(room-start)+box(start,half)+box(start,half+'break-after:avoid')+box(100)],
    ['inset',box(2*start,half+'position:absolute;top:'+start+'px;')+box(room)+box(160)],
    ['stacks',box(start,half)+box(160,half+avoid)+box(start,half)+box(160,half+avoid)],
  ]) {
    const rules=kind==='stacks'?`section{flex-flow:column wrap;height:${start+160}px}`:'';
    cases.push([[kind,dir,n,lead].join(' '),build(css+rules,body,'column-fill:auto',box(lead))]);
  }
}
// Compare fractional offsets, column rules and the next sibling.
for (const dir of ['ltr','rtl']) for (const n of [2,3]) for (const lead of [0,30,70]) {
  const box=(h,rule='')=>`<div style="height:${h}px;${rule}"></div>`;
  const css=`main{direction:${dir};width:320px;columns:3;column-gap:4px}article{columns:${n};column-fill:auto;column-gap:6px;column-rule:2px solid #999;background:#def}section{flex-flow:row wrap;background:#bdf}section>div{width:100%}`;
  for (const size of [10,40,80,110,170,230]) {
    cases.push([['size',dir,n,lead,size].join(' '),build(css,box(6)+box(size-6),'column-fill:auto',box(lead),box(8))]);
  }
}
// A child can keep fragmenting after its shrinking flex item ends.
// With no height limit, check both the overflow and the position of
// the sibling following the flexbox in sequential columns.
for (const dir of ['ltr','rtl']) for (const h of [40,60,80]) for (const border of [0,5]) {
  const css=`main{direction:${dir}}section{flex-flow:column;height:${h-border*2}px;border:${border}px solid #212}section>div{flex:1;min-height:0;border:${border}px solid teal;width:auto}div div{border:${border}px solid orange;width:auto}`;
  for (const size of [80,120,190]) {
    const body=`<div><div style="height:${size-border*2}px"></div></div>`;
    cases.push([['shrink',dir,h,border,size].join(' '),build(css,body)]);
  }
}
for (const dir of ['ltr','rtl']) for(const flow of ['row','column']) for(const limit of [20,40,60]) {
  const css=`main{height:auto;direction:${dir}}section{flex-flow:${flow}}section>div{max-height:${limit}px}`;
  for (const tail of [0,20,60]) {
    const body='<div>'+blocks(limit,60)+'</div>';
    cases.push([['auto',dir,flow,limit,tail].join(' '),build(css,body,'','',blocks(tail))]);
  }
}
// A forced break on the last descendant of either item wins over
// avoidance on the two sides of the row boundary.
for (const dir of ['ltr','rtl']) for (const height of [20,60,80,100]) {
  const css=`main{direction:${dir}}section{flex-flow:row wrap}section>div{width:40px;break-after:avoid}`;
  for (const depth of [1,2]) for (const index of [0,1]) {
    const leaf='<article style="break-after:column"></article>';
    const child=depth===1?leaf:'<aside style="contain:none">'+leaf+'</aside>';
    const body=[0,1].map(i=>'<div style="height:'+height+'px">'+(i===index?child:'')+'</div>').join('')+
      '<div style="width:80px;height:80px;break-before:avoid"></div>';
    cases.push([['end',dir,height,depth,index].join(' '),build(css,body)]);
  }
}
// Inspect both sides of a column edge. A fragment can have a client
// rectangle even when its height rounds to zero device pixels.
for (const part of [0,1/64,4/64,5/64,.125,.25,.375,.5,.625,.75,1,1.125,1.5,2.5]) {
  for (const flow of ['block','row','column']) {
    const style=flow==='block'?'display:block':'flex-flow:'+flow+' wrap';
    const css=`main{height:60px}section{${style}}div{width:80px}`;
    cases.push([['thin',flow,part].join(' '),build(css,blocks(25),'',blocks(60-part))]);
    cases.push([['end',flow,part].join(' '),build(css,blocks(20+part),'',blocks(40))]);
  }
}
// The next static position follows the flex border, including when a
// forced break or break avoidance moves a centered row to another column.
function staticPositions(heights,alignments) {
  const rows=[];
  for (const dir of ['ltr','rtl']) for (const height of heights) for (const align of alignments) {
    const css=`main{direction:${dir};position:relative}section{flex-flow:row wrap;height:${height}px;align-content:${align}}article{position:absolute;height:13px;width:80px;background:orange}`;
    for (const [mode,h,tail] of [['break-before:column',20,40],['break-inside:avoid',40,20]]) {
      const body=blocks(h)+'<div style="width:40px;height:10px;align-self:center"></div><div style="width:40px;height:'+h+'px;'+mode+'"></div>'+blocks(tail);
      rows.push([['static',mode,dir,height,align].join(' '),build(css,body,'','','<article></article>')]);
    }
  }
  return rows;
}
// Internal breaks in a fixed-height column flexbox.
// Keep the full set, including overflow beyond the last visible column.
function flexOverflowCases() {
  const layouts=[];
  const child='<div><aside style="height:50px"></aside><aside style="height:100px"></aside></div>';
  for (const basis of ['auto','fit-content','min-content','max-content','content','150px']) {
    for (const height of ['10px','150px','auto']) for (const shrink of [0,1]) {
      const items=`div{width:40px;flex-shrink:${shrink}}div:nth-child(odd){flex-basis:${basis};height:${height}}`;
      for (const wrap of ['wrap','nowrap']) for (const count of [1,2]) {
        const css=`main{height:100px}section{flex-flow:column ${wrap};height:200px}${items}`;
        layouts.push([['stack',basis,height,shrink,wrap,count].join(' '),build(css,(child+blocks(50)).repeat(count))]);
      }
      for (const fill of ['balance','auto']) for (const count of [2,3]) {
        const css=`main{height:100px;column-fill:${fill};columns:${count};width:${80*count}px;column-gap:0}
          section{flex-flow:column wrap;height:200px}${items}`;
        layouts.push([['columns',basis,height,shrink,fill,count].join(' '),build(css,(child+blocks(50)).repeat(2))]);
      }
    }
  }
  return layouts;
}
// Two size-contained peers can advance to different columns. Check the
// following row as well, including when it forces another break.
function rowMarginCases() {
  const layouts=new Map();
  const css='main{height:100px}section{flex-flow:row wrap}section>div{width:40px}';
  const part=(margin,height)=>`<div style="margin-top:${margin}px;height:${height}px;contain:size"></div>`;
  function add(lead,height,left,right,forced,swap,tail) {
    const start=`<div style="width:80px;height:${lead}px"></div>`;
    const a=part(left,height), b=part(right,50);
    const after=`<div style="width:80px;height:${tail}px;${forced?'break-before:column':''}"></div>`;
    const label=['parallel margins',lead,height,left,right,forced,swap,tail].join(' ');
    layouts.set(label,build(css,start+(swap?b+a:a+b)+after));
  }
  for (const forced of [false,true]) for (const swap of [false,true]) {
    for (const lead of [30,50,70,90]) for (const left of [20,40,60]) {
      for (const right of [0,20,40,60,80,100,120]) add(lead,70,left,right,forced,swap,80);
    }
    // A neighbor flush with the row start can send the whole row on.
    for (const lead of [51,60,80,99]) for (const left of [11,21,29,30,31,40,61,100,121]) {
      add(lead,80,left,0,forced,swap,80);
    }
  }
  for (const lead of [70,90]) for (const left of [30,31,40,70,90,100,110]) {
    for (const tail of [10,30,31,80,120]) add(lead,70,left,0,false,false,tail);
  }
  return [...layouts];
}
// Test the same row with and without a following block. Its presence
// must not move an earlier positioned sibling into another column.
function columnEdgeCases() {
  const layouts=[];
  const add=(name,css,body,after='')=>layouts.push([name.join(' '),build(css,body,null,'',after)]);
  for (const dir of ['ltr','rtl']) {
    const main=`main{direction:${dir};height:100px;position:relative}`;
    for (const height of [20,50,100,120]) for (const margin of [0,20,50,70,100,150,240]) {
      const row=main+`section>div{margin-bottom:${margin}px}`;
      for (const child of [false,true]) for (const follow of [0,100]) {
        const part=child?'<div>'+blocks(height)+'</div>':blocks(height);
        add(['bottom',dir,height,margin,child,follow],row+`article{height:${follow}px;background:#555}`,
            part,follow?'<article></article>':'');
      }
    }
    for (const height of [50,100,120,190]) for (const margin of [0,20,50,100,150,240]) {
      const row=main+`section>div{margin-bottom:${margin}px}`;
      for (const mode of ['static','top']) for (const after of [0,100]) {
        const css=row+`article{position:absolute;background:orange;width:20px;height:30px;${mode==='top'?'top:50px':''}}`;
        add(['outer',dir,height,margin,mode,after],css,blocks(height),'<article></article>'+(after?blocks(after):''));
      }
    }
    // A positioned item establishes its own containing block. Its
    // descendant can continue farther than either in-flow peer.
    for (const parent of [40,80,100,170]) for (const depth of [75,100,200]) {
      const item=`<div style="position:relative;height:${parent}px">`+blocks(parent)+'<article></article></div>';
      for (const height of [30,90,120,250]) for (const mode of ['static','top']) {
        const css=`main{direction:${dir};height:100px}section>div{width:40px}`+
          `article{position:absolute;background:orange;width:20px;height:${height}px;${mode==='top'?'top:'+parent+'px':''}}`;
        add(['position',dir,parent,depth,height,mode],css,item+blocks(depth));
      }
    }
    // With a static flexbox the multicolumn ancestor is the containing
    // block. Check both empty and populated positioned children.
    for (const height of [50,100,120]) for (const size of [200,300,400]) {
      for (const align of ['start','center','end']) for (const has of [false,true]) {
        const css=main+`section{flex-direction:column;height:${size}px;justify-content:${align}}section>div{height:100px}`+
          `article{position:absolute;height:${height}px;width:80px;background:#ae5}article>div{background:orange}`;
        const marker='<article>'+(has?blocks(height/2,height/2):'')+'</article>';
        add(['center',dir,height,size,align,has],css,marker+blocks(...Array(size/100).fill(100)));
      }
    }
  }
  for (const height of [0,1,5,10,15,20,30]) for (const margin of [0,1,5,10,15,25]) {
    const css=`main{height:${height}px}section>div{width:40px;contain:size}`;
    for (const h of [10,30]) for (const swap of [false,true]) {
      const l=`<div style="height:${h}px;margin-top:${margin}px"></div>`, r=blocks(20);
      add(['tiny',height,margin,h,swap],css,swap?r+l:l+r);
    }
  }
  return layouts;
}
// Two parallel lines, including a partial first column. A forced break
// in one line leaves the other line free to continue in that column.
function wrappedColumnCases() {
  const layouts=[];
  const colored=(i,rule,inside='')=>
    `<div style="background:hsl(${i*40},70%,50%);${rule}">${inside}</div>`;
  for (const direction of ['column','column-reverse']) for (const wrap of ['wrap','wrap-reverse']) {
    const css=`main{height:100px}section{flex-flow:${direction} ${wrap};height:200px}section>div{width:40px;height:50px}`;
    for (const lead of [0,25,50]) for (const avoid of [false,true]) for (const br of [-1,0,1,2,4,7]) {
      const content=Array.from({length:8},(_,i)=>
        colored(i,i===br?'break-before:column':avoid&&i%4===1?'break-before:avoid':'')).join('');
      const label=['reverse',direction,wrap,lead,avoid,br].join(' ');
      layouts.push([label,build(css,content,null,lead?blocks(lead):'')]);
    }
  }
  for (const wrap of ['wrap','wrap-reverse']) for (const count of [2,3,4,5]) {
    for (const forced of [1,2,3]) for (const height of [0,50,100]) {
      const css=`main{height:auto;column-fill:balance;columns:${count};width:${count*88-8}px}`+
        `section{flex-flow:column ${wrap};height:100px}section>div{width:40px;height:25px}`+
        `aside{width:40px;height:${height}px;contain:none}`;
      const content=Array.from({length:8},(_,i)=>colored(i,
        i%4>0&&i%4<=forced?'break-before:column':'',height&&i%4?'<aside></aside>':'')).join('');
      layouts.push([['balance',wrap,count,forced,height].join(' '),build(css,content)]);
    }
  }
  // With border-box sizing the pitch is fractional. Check each
  // physical column offset in both directions, including overflow.
  for (const dir of ['ltr','rtl']) for (const limit of [60,80,100,150]) {
    for (const border of ['content-box','border-box']) for (const fill of ['auto','balance']) {
      const css=`main{direction:${dir};height:auto;max-height:${limit}px;box-sizing:${border};border:2px solid teal;column-fill:${fill}}`;
      for (const height of [90,200,400]) {
        layouts.push([['limit',dir,limit,border,fill,height].join(' '),build(css,blocks(height))]);
      }
    }
  }
  for (const limit of [80,110,130,160]) for (const height of [180,300,500]) for (const f of ['left','none']) {
    const css=`main{height:auto;max-height:${limit}px;column-fill:balance}section>div{width:72px;border:2px solid teal}`+
      `aside{width:70px;contain:none;float:left;background:orange;height:${height}px}article{width:70px;float:${f}}`+
      'article div{display:inline-block;width:30px;height:30px}';
    const html='<div><aside></aside><br><article><div></div></article></div>';
    layouts.push([['float',limit,height,f].join(' '),build(css,html)]);
  }
  return layouts;
}
// In a balanced column set the positioned box starts at the end of
// the preceding flow, even if its containing block has zero height.
function positionedColumnCases() {
  const layouts=[];
  for (const dir of ['ltr','rtl']) for (const count of [2,3,4]) for (const blocks of [1,2,3]) {
    for (const depth of [50,100,150,200]) for (const contain of [false,true]) for (const holder of [0,100]) {
      const css=`main{direction:${dir};width:${count*88-8}px;columns:${count};height:auto;column-fill:balance}`+
        `aside{height:100px}section{display:block;position:relative;height:${holder}px}`+
        `article{position:absolute;background:orange;width:20px;height:${depth}px;${contain?'contain:size':''}}`;
      const label=['positioned',dir,count,blocks,depth,contain,holder].join(' ');
      layouts.push([label,build(css,'<article></article>',null,'<aside></aside>'.repeat(blocks))]);
    }
  }
  return layouts;
}
// The inner group can have less room in its first row. Later rows
// get the full outer height, including when a block stays in one piece.
function nestedSiblingCases() {
  const layouts=[];
  for (const dir of ['ltr','rtl']) for (const count of [2,3]) for (const header of [0,30,50,70]) {
    for (const first of [30,50,100]) for (const second of [50,100,150]) for (const avoid of ['none','avoid','size']) {
      const css=`main{direction:${dir};width:240px;columns:2;height:100px;column-gap:0}aside{height:${header}px}`+
        `section{display:block;columns:${count};column-gap:0;column-fill:auto}div{width:100%;height:${first}px}`+
        `article{background:orange;height:${second}px;${avoid==='size'?'contain:size':avoid==='avoid'?'break-inside:avoid':''}}`;
      const label=['nested',dir,count,header,first,second,avoid].join(' ');
      layouts.push([label,build(css,'<div></div><article></article>',null,header?'<aside></aside>':'')]);
    }
  }
  return layouts;
}
// Fast diagnostic for these static, flat stylesheets only. Keep the
// normal comparison in fresh processes with full pixel checks.
async function probeColumnGeometry(layouts) {
  const batches=[];
  for (let first=0;first<layouts.length;first+=48) {
    const pages=layouts.slice(first,first+48);
    const html=pages.map(([,source],i)=>{
      const [,css,body]=source.match(/^<!doctype html><style>([^<]*)<\/style>(.*)$/);
      const scoped=css.split('}').filter(Boolean).map(rule=>{
        const [selector,style]=rule.split('{');
        if (selector==='body' && style==='margin:0') return '';
        if (!/^(main|section|div|aside|article)[a-z :>()-]*$/.test(selector)) throw Error('Cannot scope '+selector);
        return `#g${i} ${selector}{${style}}`;
      }).join('');
      return `<style>${scoped}</style><figure id=g${i} style="position:absolute;top:0;left:0;margin:0;`+
        `width:${viewport.width}px;height:${viewport.height}px">${body}</figure>`;
    }).join('');
    batches.push([first,'<!doctype html>'+html]);
  }
  const query=`[...document.querySelectorAll('figure')].map(e=>${expression.replace('document.querySelectorAll','e.querySelectorAll')})`;
  const failures=[];
  let checked=0;
  for await (const {label,got,want} of capturePairs(batches,viewport,query,process.env.RUNTIME)) {
    if (label!==checked || !got.length || got.length!==want.length) throw Error('Incomplete geometry batch');
    for (let i=0;i<got.length;i++) {
      if (!want[i].length) throw Error('No reference elements');
      if (JSON.stringify(got[i])!==JSON.stringify(want[i])) {
        failures.push({label:layouts[checked][0],goose:got[i],chromium:want[i]});
      }
      checked++;
    }
  }
  if (checked!==layouts.length) throw Error('Missing layout');
  console.log(JSON.stringify({total:checked,exact:checked-failures.length,failures}));
  if (failures.length) process.exitCode=1;
}
const expression = `[...document.querySelectorAll('main,article,section,div,aside')].map(e=>[...e.getClientRects()].map(r=>[r.x,r.y,r.width,r.height]))`;
const alignment=staticPositions([110,120,140,160,190],['space-between','space-around','stretch']);
const overflow=process.argv.includes('--probe-overflow');
const margins=process.argv.includes('--probe-margins');
const edges=process.argv.includes('--probe-edges');
const siblings=process.argv.includes('--probe-siblings');
const positioned=process.argv.includes('--probe-positioned');
const stacks=process.argv.includes('--probe-stacks');
if (process.argv.includes('--probe-sibling-geometry')) {
  await probeColumnGeometry(nestedSiblingCases());
} else if (process.argv.includes('--probe-positioned-geometry')) {
  await probeColumnGeometry(positionedColumnCases());
} else if (process.argv.includes('--probe-stack-geometry')) {
  await probeColumnGeometry(wrappedColumnCases());
} else if (siblings || positioned || stacks || edges || margins || overflow || process.argv.includes('--probe-alignment')) {
  // The final rectangle list belongs to the sibling after the item.
  const probes=siblings ? nestedSiblingCases() : positioned ? positionedColumnCases() : stacks ? wrappedColumnCases() : edges ? columnEdgeCases() : margins ? rowMarginCases() : overflow ? flexOverflowCases() : alignment;
  const failures=[];
  let misplaced=0, repainted=0;
  for await (const {label,got,want,actual,expected} of capturePairs(probes,viewport,expression,process.env.RUNTIME)) {
    const pixels=pixelDiff(actual,expected,viewport.width);
    if (pixels.differentPixels) repainted++;
    if (JSON.stringify(got.at(-1))!==JSON.stringify(want.at(-1))) misplaced++;
    if (pixels.differentPixels || JSON.stringify(got)!==JSON.stringify(want)) {
      failures.push({label,goose:got,chromium:want,pixels});
    }
  }
  console.log(JSON.stringify({total:probes.length,exact:probes.length-failures.length,misplaced,repainted,failures}));
  if (failures.length) process.exitCode=1;
} else {
  cases.push(...staticPositions([100,130,150],['space-between']),...alignment,...flexOverflowCases(),...rowMarginCases(),...columnEdgeCases(),...wrappedColumnCases(),...positionedColumnCases(),...nestedSiblingCases());
  await compareLayout(cases, viewport, expression, process.env.RUNTIME, {workers:2});
  console.log('Offline flex columns: '+cases.length+' fixtures match Chromium for geometry and all viewport RGB pixels');
}
