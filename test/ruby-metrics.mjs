import assert from 'node:assert/strict';
import {colors} from '../tools/reference-png.mjs';

const width = 240, height = 180;
const sheet = `<!doctype html><meta charset=utf-8><style>
 @font-face { font-family: Blocks; src:url(/fonts/Ahem.ttf) }
 @font-face { font-family: Letters; src:url(/LiberationSans-Regular.ttf) }
 @font-face { font-family: Pick; src:url(/fonts/Ahem.ttf); font-weight:400 }
 @font-face { font-family: Pick; src:url(/LiberationSans-Regular.ttf); font-weight:700 }
 body { margin:0; background:white }
 p { margin:0; font:20px/1 Blocks; width:200px; color:black }
 rt { font:10px/1 Blocks; color:red }
 ruby { color:blue }
</style>`;

// Read the base and annotation ink independently of the CSS rectangles.
function ink(data, channel) {
  let left=width, right=0, top=height, bottom=0, count=0;
  for (let i=0; i<data.length; i+=3) {
    if (data[i+channel] < 200 || data[i+1] > 40 || data[i+2-channel] > 40) continue;
    const x=i/3%width, y=Math.floor(i/3/width);
    left=Math.min(left,x); top=Math.min(top,y);
    right=Math.max(right,x+1); bottom=Math.max(bottom,y+1);
    count++;
  }
  return [left,top,right-left,bottom-top,count];
}

export async function rubyMetrics({page, reference}, base) {
  await page.setViewportSize({width,height});
  await page.goto(base+'/local-worker/ruby');
  await page.setContent(sheet+'<p></p>');
  const status = await page.evaluate(async () => {
    const loads=await Promise.all(['20px Blocks','10px Blocks','20px Letters','20px Pick','700 20px Pick']
      .map(async font=>(await document.fonts.load(font,'X')).map(f=>f.status)));
    await document.fonts.ready;
    return loads;
  });
  assert.deepEqual(status,Array(5).fill(['loaded']));
  const simple='<ruby>X<rt>a</rt></ruby>';
  const paired='<ruby>X<ruby>Y<rt>b</rt></ruby><rt>a</rt></ruby>';
  const wide='<ruby>X<rt>abcd</rt></ruby>';
  for (const [name,html,css] of [
    ['over',simple,''],['under',simple,'ruby-position:under'],
    ['start',wide,'ruby-align:start'],['center',wide,'ruby-align:center'],
    ['hang','Y'+wide+'Z','ruby-overhang:auto'],['none','Y'+wide+'Z','ruby-overhang:none'],
    ['spaces','　'+wide+'　','ruby-overhang:spaces'],
    ['break',simple+'<br>'+simple,''],['leading',simple+'<br>'+simple,'line-height:40px'],
    ['nested',paired,''],['nested-rl',paired,'writing-mode:vertical-rl;width:auto;height:160px'],
    ['nested-lr',paired,'writing-mode:vertical-lr;width:auto;height:160px'],
    ['alternate','<ruby>X<rtc><rt>a</rt></rtc><rtc><rt>b</rt></rtc></ruby>','ruby-position:alternate under'],
  ]) {
    const result=await page.evaluate(([html,css])=>{
      const p=document.querySelector('p');
      p.style.cssText=css; p.innerHTML=html;
      const box = x => { const r=x.getBoundingClientRect(); return [r.x,r.y,r.width,r.height]; };
      const cs=getComputedStyle(p.querySelector('ruby'));
      return {position:cs.rubyPosition,hang:cs.rubyOverhang,align:cs.rubyAlign,
        line:box(p),bases:[...p.querySelectorAll('ruby')].map(box),rt:[...p.querySelectorAll('rt')].map(box)};
    },[html,css]);
    const rgb=colors(await page.screenshot(),width,height);
    const actual={...result,blue:ink(rgb,2),red:ink(rgb,0)};
    console.log('rubyCase',name,JSON.stringify(actual));
  }
  const advances=await page.evaluate(()=>{
    document.querySelector('p').innerHTML='<span></span><svg width="200" height="40"><text y="25"></text></svg>';
    const span=document.querySelector('span'),svg=document.querySelector('text');
    const ctx=document.createElement('canvas').getContext('2d');
    const read=(font,word)=>{
      ctx.font=span.style.font=svg.style.font=font;
      span.textContent=svg.textContent=word;
      return [span.getBoundingClientRect().width,svg.getComputedTextLength(),ctx.measureText(word).width];
    };
    return {normal:read('20px Pick','WWii'),heavy:read('700 20px Pick','WWii'),
      block:read('20px Blocks','WWii'),letters:read('20px Letters','WWii'),
      greek:read('20px Letters','Ωπ'),fallback:read('20px Missing, Letters','Ωπ'),
      cyrillic:read('20px Letters','Жд'),second:read('20px Missing, Letters','Жд')};
  });
  console.log('advances',JSON.stringify(advances));
  const samples=await page.evaluate(()=>{
    let rows=[];
    document.body.innerHTML='<div style="height:1px"></div><p><ruby>x<rt><span style="display:inline-block;width:42px;background:red"></span></rt></ruby><i style="display:inline-block;width:1px;height:0px"></i></p>';
    const p=document.querySelector('p'),r=p.querySelector('ruby'),rt=p.querySelector('rt'),child=p.querySelector('span'),i=p.querySelector('i');
    for(const family of ['"Liberation Serif"','Blocks']) for(const side of ['over','under']) for(const [gap,lh,h,fs] of [[0,'normal',20,0],[0,'normal',20,8],[12,'normal',20,8],[12,'normal',20,0],[0,'normal',8,8],[0,'normal',12,8],[0,'normal',32,8],[0,48,20,8],[12,48,20,8],[0,16,16,6]]) {
      p.style.cssText='font:16px/'+(lh==='normal'?lh:lh+'px')+' '+family+';margin-top:'+gap+'px;ruby-position:'+side;
      rt.style.fontSize=fs+'px';
      child.style.height=h+'px';
      const box=p.getBoundingClientRect();
      rows.push([family,side,gap,lh,h,fs,box.height,...[r,rt,child,i].map(e=>e.getBoundingClientRect().y-box.y)]);
    }
    return rows;
  });
  console.log('calibrate',JSON.stringify(samples));
}
