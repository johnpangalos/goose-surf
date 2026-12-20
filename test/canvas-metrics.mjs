import assert from 'node:assert/strict';
import {colors} from '../tools/reference-png.mjs';

export const canvasMetricsPage = `<!doctype html><html lang=en><style>
 @font-face{font-family:Blocks;src:url(/fonts/Ahem.ttf)}
 @font-face{font-family:Sample;src:url(/fonts/Lato-Medium.ttf)}
 @font-face{font-family:CanvasTest;src:url(/fonts/CanvasTest.ttf)}
 body{margin:0;background:white}
 main{position:absolute;left:8px;top:0;white-space:pre;line-height:64px}
 i{display:inline-block;width:0;height:0}
 canvas{position:absolute;left:0;top:80px}
</style><main><span></span><i></i></main><canvas width=320 height=80></canvas>`;

function readCase({font,text,lang,spacing,word,align,baseline,kerning}) {
  const span = document.querySelector('span'), canvas = document.querySelector('canvas');
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0,0,320,80);
  ctx.textAlign = align;
  ctx.textBaseline = baseline;
  ctx.font = span.style.font = font;
  ctx.lang = span.lang = lang;
  ctx.fontKerning = span.style.fontKerning = kerning;
  ctx.letterSpacing = span.style.letterSpacing = spacing;
  ctx.wordSpacing = span.style.wordSpacing = word;
  span.textContent = text;
  const dom = span.getBoundingClientRect();
  const marker = document.querySelector('i').getBoundingClientRect().top;
  const metric = ctx.measureText(text);
  const bounds = [-metric.actualBoundingBoxLeft,-metric.actualBoundingBoxAscent,
    metric.actualBoundingBoxRight,metric.actualBoundingBoxDescent];
  const base = [metric.alphabeticBaseline,metric.ideographicBaseline,
    metric.fontBoundingBoxAscent,metric.fontBoundingBoxDescent];
  const x = align === 'left' ? 8 : 160;
  ctx.fillText(text,x,48);
  const pixels = () => ctx.getImageData(0,0,320,80).data;
  const ink = pixels();
  const info = {width:metric.width,dom:dom.width,marker,x,bounds,base};
  if (text === '😀') {
    const other = document.createElement('canvas');
    other.width=160; other.height=80;
    const test=other.getContext('2d');
    test.font=font;
    test.beginPath(); test.rect(60,0,25,80); test.clip();
    test.translate(60,0);
    test.globalAlpha=0.5;
    test.fillText(text,0,48);
    const pixels=test.getImageData(0,0,160,80).data;
    let left=160,right=0,peak=0,colored=0;
    for(let i=0;i<pixels.length;i+=4) {
      if(!pixels[i+3]) continue;
      const x=(i/4)%160;
      left=Math.min(left,x); right=Math.max(right,x); peak=Math.max(peak,pixels[i+3]);
      if(pixels[i]>pixels[i+2]+20) colored++;
    }
    info.clip=[left,right,peak,colored];
  }
  const rect = r => [r.x,r.y,r.width,r.height];
  const methods = ['getTextClusters','getSelectionRects','getActualBoundingBox','getIndexFromOffset'];
  info.methods = methods.filter(k=>typeof metric[k] === 'function');
  if (info.methods.length === 4) {
    const clusters = metric.getTextClusters();
    const error = f => { try { f(); return ''; } catch(e) { return e.name; } };
    info.invalid = methods.slice(0,3).map(name=>[error(()=>metric[name](-1,0)),error(()=>metric[name](0,text.length+1))]);
    info.full = [rect(metric.getActualBoundingBox(0,text.length)),metric.getSelectionRects(0,text.length).map(rect)];
    if (text==='fi') info.inner = [metric.getIndexFromOffset(10),metric.getIndexFromOffset(13),
      metric.getSelectionRects(0,1).map(rect),metric.getSelectionRects(1,2).map(rect)];
    info.parts = clusters.map(c=>{
      const box = rect(metric.getActualBoundingBox(c.start,c.end));
      const [r] = metric.getSelectionRects(c.start,c.end);
      const offsets = [r.x, r.x+r.width*0.25, r.x+r.width*0.75,r.x+r.width].map(p=>metric.getIndexFromOffset(p));
      return [c.text,c.start,c.end,c.x,c.y,rect(r),box,offsets];
    });
    ctx.clearRect(0,0,320,80);
    for (const cluster of clusters) ctx.fillTextCluster(cluster,x,48);
    const other = pixels();
    info.diff = other.reduce((n,b,i)=>n+(b!==ink[i]),0);
    ctx.clearRect(0,0,320,80);
    ctx.fillText(text,x,48);
  }
  return info;
}

async function ready() {
  const phases = [];
  await document.fonts.ready;
  phases.push(document.fonts.check('67px CanvasTest','AA'));
  for (const [font,text] of [['67px CanvasTest','AA'],['25px Blocks','A B'],['40px Sample','AVfi']]) {
    const loaded = await document.fonts.load(font,text);
    await document.fonts.ready;
    phases.push([font,loaded.length,document.fonts.check(font,text)]);
  }
  const canvas = document.createElement('canvas');
  canvas.width = 100; canvas.height = 50;
  const ctx = canvas.getContext('2d');
  for (const [size,baseline,text,y] of [[67,'alphabetic','AA',50],[50,'ideographic','CC',31.25]]) {
    ctx.fillStyle = 'red'; ctx.fillRect(0,0,100,50);
    ctx.font = size+'px CanvasTest';
    ctx.textBaseline = baseline; ctx.fillStyle = 'lime'; ctx.fillText(text,0,y);
    const pts = [[5,5],[95,5],[25,25],[75,25]];
    if (baseline === 'ideographic') pts.push([5,45],[95,45]);
    phases.push(pts.map(([x,y])=>[...ctx.getImageData(x,y,1,1).data]));
  }
  return phases;
}

function ink(rgb,top) {
  let l=320,r=0,t=80,b=0,count=0;
  for(let y=0; y<80; ++y) for(let x=0; x<320; ++x) {
    if(rgb[3*((top+y)*320+x)]>245) continue;
    l=Math.min(l,x); r=Math.max(r,x+1); t=Math.min(t,y); b=Math.max(b,y+1); count++;
  }
  return [l,t,r,b,count];
}

export async function canvasMetrics({page,reference},base) {
  await page.setViewportSize({width:320,height:160});
  await page.goto(base+'/canvas-metrics');
  console.log('ready',JSON.stringify(await page.evaluate(ready)));
  const defaults = {font:'25px Blocks', text:'A B', lang:'en', spacing:'0px', word:'0px',
    align:'left', baseline:'alphabetic',kerning:'normal'};
  const sample = {font:'40px Sample'};
  const cases = {
    blocks:{}, ideo:{baseline:'ideographic'}, spaced:{spacing:'2px',word:'5px'},
    fallback:{font:'25px Absent, Blocks',spacing:'2px',word:'5px',align:'center',baseline:'ideographic'},
    pair:{...sample,text:'AV'}, separate:{...sample,text:'AV',kerning:'none'},
    en:{...sample,text:'fi'}, tr:{...sample,text:'fi',lang:'tr'},
    again:{...sample,text:'fi'}, glyph:{...sample,text:'😀'},
    mark:{...sample,text:'A\u0301B'}, markSpace:{...sample,text:'A\u0301B',spacing:'2px'},
    surrogate:{...sample,text:'A😀B'}, spaces:{...sample,text:'A V',spacing:'2px',word:'5px'},
  };
  for(const [name,opts] of Object.entries(cases)) {
    const result = await page.evaluate(readCase,{...defaults,...opts});
    const rgb = colors(await page.screenshot(),320,160);
    result.domInk = ink(rgb,0); result.canvasInk = ink(rgb,80);
    console.log('metric',name,JSON.stringify(result));
  }
}
