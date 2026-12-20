import assert from 'node:assert/strict';
import {colors} from '../tools/reference-png.mjs';

const width = 240, height = 180;
const sheet = `<!doctype html><meta charset=utf-8><style>
 @font-face { font-family: Blocks; src:url(/fonts/Ahem.ttf) }
 @font-face { font-family: Letters; src:url(/LiberationSans-Regular.ttf) }
 @font-face { font-family: Pick; src:url(/fonts/Ahem.ttf); font-weight:400 }
 @font-face { font-family: Pick; src:url(/LiberationSans-Regular.ttf); font-weight:700 }
 @font-face { font-family: Lean; src:url(/fonts/Ahem.ttf) }
 @font-face { font-family: Lean; src:url(/LiberationSans-Regular.ttf); font-style:oblique }
 @font-face { font-family: Exact; src:url(/fonts/Ahem.ttf); font-style:italic }
 @font-face { font-family: Exact; src:url(/LiberationSans-Regular.ttf); font-style:oblique }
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

// One 20px Ahem base and 10px annotations. The default Chromium build
// inlines RTC, so the multi-row expectation follows CSS Ruby and WPT.
const expected = {
  // height, ruby boxes, rt boxes, blue ink, red ink
  over: [30, [[0,10,20,20]], [[0,0,20,10]], [0,10,20,20], [5,0,10,10]],
  under: [30, [[0,0,20,20]], [[0,20,20,10]], [0,0,20,20], [5,20,10,10]],
  start: [30, [[0,10,40,20]], [[0,0,40,10]], [0,10,20,20], [0,0,40,10]],
  center: [30, [[0,10,40,20]], [[0,0,40,10]], [10,10,20,20], [0,0,40,10]],
  hang: [30, [[20,10,30,20]], [[15,0,40,10]], [25,10,20,20], [15,0,40,10]],
  none: [30, [[20,10,40,20]], [[20,0,40,10]], [30,10,20,20], [20,0,40,10]],
  spaces: [30, [[20,10,20,20]], [[10,0,40,10]], [20,10,20,20], [10,0,40,10]],
  break: [60, [[0,10,20,20],[0,40,20,20]], [[0,0,20,10],[0,30,20,10]], [0,10,20,50], [5,0,10,40]],
  leading: [80, [[0,10,20,20],[0,50,20,20]], [[0,0,20,10],[0,40,20,10]], [0,10,20,60], [5,0,10,50]],
  nested: [40, [[0,20,40,20],[20,20,20,20]], [[20,10,20,10],[0,0,40,10]], [0,20,40,20], [15,0,20,20]],
  vertical: [40, [[0,0,20,40],[0,20,20,20]], [[20,20,10,20],[30,0,10,40]], [0,0,20,40], [20,15,20,20]],
  alternate: [40, [[0,10,20,20]], [[5,30,10,10],[5,0,10,10]], [0,10,20,20], [5,0,10,40]],
};

function checkCase(name, actual, reference) {
  const vertical = name === 'nested-rl' || name === 'nested-lr';
  if (reference && name === 'alternate' && actual.position === 'over') return;
  const [size, bases, rt, blue, red] = expected[vertical ? 'vertical' : name];
  assert.deepEqual(actual.line,vertical ? [0,0,size,160] : [0,0,200,size],name+' containing box');
  assert.deepEqual(actual.bases,bases,name+' base');
  assert.deepEqual(actual.rt,rt,name+' annotation');
  if (name==='alternate') assert.equal(actual.position,'alternate under');
  if (name==='under') assert.equal(actual.position,'under');
  if (name==='over') assert.equal(actual.position,reference ? 'over' : 'alternate');
  if (name==='spaces' || name==='none') assert.equal(actual.hang,'spaces');
  if (name==='start' || name==='center') assert.equal(actual.align,name);
  // Chromium antialiases the outer column. Only allow that one-pixel
  // edge difference for ink. Line boxes and annotations are exact.
  for (const [got,want] of [[actual.blue,blue],[actual.red,red]]) {
    assert(got[4]>0 && want.every((v,i)=>Math.abs(v-got[i])<=(reference?1:0)),name+' ink '+got);
  }
}

export async function rubyMetrics({page, reference}, base) {
  assert(process.env.WPT_SRC, 'Set WPT_SRC to the manifest checkout');
  await page.setViewportSize({width,height});
  await page.goto(base+'/local-worker/ruby');
  await page.setContent(sheet+'<p></p>');
  const status = await page.evaluate(async () => {
    const loads=await Promise.all(['20px Blocks','10px Blocks','20px Letters','20px Pick','700 20px Pick',
      '20px Lean','oblique 20px Lean','italic 20px Exact','oblique 20px Exact']
      .map(async font=>(await document.fonts.load(font,'X')).map(f=>f.status)));
    await document.fonts.ready;
    return loads;
  });
  assert.equal(status.length,9);
  for (const faces of status) assert(faces.length && faces.every(f=>f==='loaded'));
  if (!reference) assert.deepEqual(status,Array(9).fill(['loaded']));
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
    checkCase(name,actual,reference);
  }
  const advances=await page.evaluate(()=>{
    document.querySelector('p').innerHTML='<span></span><svg width="200" height="40"><text y="25"></text></svg>';
    const span=document.querySelector('span'),svg=document.querySelector('text');
    const ctx=document.createElement('canvas').getContext('2d');
    const read=(font,word,synthesis='auto')=>{
      ctx.font=span.style.font=svg.style.font=font;
      span.style.fontSynthesisStyle=svg.style.fontSynthesisStyle=synthesis;
      span.textContent=svg.textContent=word;
      return [span.getBoundingClientRect().width,svg.getComputedTextLength(),ctx.measureText(word).width];
    };
    return {italic:read('italic 20px Exact','WWii'),oblique:read('oblique 20px Exact','WWii'),
      slanted:read('italic 20px Lean','WWii','none'),
      strict:read('italic 20px Lean','WWii','oblique-only'),
      restored:read('italic 20px Lean','WWii','none'),
      normal:read('20px Pick','WWii'),heavy:read('700 20px Pick','WWii'),
      block:read('20px Blocks','WWii'),letters:read('20px Letters','WWii'),
      greek:read('20px Letters','Ωπ'),fallback:read('20px Missing, Letters','Ωπ'),
      cyrillic:read('20px Letters','Жд'),second:read('20px Missing, Letters','Жд')};
  });
  console.log('advances',JSON.stringify(advances));
  const units = {normal:80, heavy:46, block:80, letters:46, greek:29, fallback:29, cyrillic:30, second:30};
  for (const [name,advance] of Object.entries(units)) {
    assert.deepEqual(advances[name],[advance,advance,advance],name+' DOM, SVG and canvas advances');
  }
  if (!reference) {
    assert.deepEqual(advances.italic,advances.block);
    assert.deepEqual(advances.oblique,advances.letters);
    assert.deepEqual(advances.slanted,advances.letters);
    // The policy applies to the DOM and SVG run. The independent
    // canvas keeps its original shorthand throughout the toggle.
    assert.deepEqual(advances.strict,[80,80,46]);
    assert.deepEqual(advances.restored,advances.slanted);
  }

  await page.setContent(`<!doctype html><meta charset=utf-8><style>
    @font-face { font-family: CJK; src:url(/fonts/noto/cjk/NotoSansCJKjp-Regular-subset-halt.otf) }
    body { margin:0; font:20px/1 CJK; }
    main { writing-mode:vertical-lr; height:max-content; text-spacing-trim:space-all; }
    ruby { ruby-overhang:spaces; ruby-align:center }
  </style><main lang=ja>水<span>）</span><ruby>水<rt>水水水水水水水水</rt></ruby><span>（</span>水</main>`);
  // The pinned subset contains 水 and the two punctuation glyphs.
  // With vhal the bearings are already gone. Don't subtract them again
  // for ruby-overhang:spaces, and keep the drawn glyphs in place.
  await page.evaluate(async ()=>{
    const fonts=await document.fonts.load('20px CJK','水）');
    if (fonts.length!==1 || fonts[0].status!=='loaded') throw new Error('CJK face unavailable');
    await document.fonts.ready;
  });
  const cells=[], paints=[];
  for (const on of [0,1,0]) {
    cells.push(await page.evaluate(on=>{
      for (const el of document.querySelectorAll('span')) el.style.fontFeatureSettings='"vhal" '+on;
      return [...document.querySelectorAll('main,span,ruby,rt')].map(e=>{
        const r=e.getBoundingClientRect(); return [r.x,r.y,r.width,r.height];
      });
    },on));
    paints.push(colors(await page.screenshot(),width,height));
  }
  console.log('vertical punctuation',JSON.stringify(cells),'stable ink',paints[0].equals(paints[1]));
  assert.deepEqual(cells[0],cells[2]);
  assert(paints[0].equals(paints[1]),'half metrics must preserve punctuation ink at the ruby edges');
  assert(paints[0].equals(paints[2]));
  for (const [i,row] of cells.entries()) {
    assert.deepEqual([row[1][3],row[4][3]],i===1 ? [10,10] : [20,20]);
    assert.deepEqual(row[0],[0,0,reference ? 30.5 : 31,140]);
    assert.deepEqual(row[2],i===1 ? [-4,30,29,80] : [-4,40,29,60]);
    assert.deepEqual(row[3],[18,30,15,80]);
  }
}

// Native HTTPS WPT routing isn't available. Serve the unmodified IDL
// fixture and its dependencies on loopback and verify every assertion.
export async function fontLoadingIdl({page,reference},base) {
  assert(process.env.WPT_SRC, 'Set WPT_SRC to the manifest checkout');
  await page.addInitScript(()=>{
    window.fontReport=new Promise(resolve=>{
      document.addEventListener('DOMContentLoaded',()=>{
        add_completion_callback((tests,status)=>resolve({
          status:status.status, count:tests.length, failures:tests.filter(t=>t.status).map(t=>t.name)
        }));
      },{once:true});
    });
  });
  await page.goto(base+'/css/css-font-loading/idlharness.https.html');
  const result=await page.evaluate(()=>window.fontReport);
  console.log('font loading IDL',result.status,result.count,result.failures.length);
  assert.equal(result.status,0);
  assert.equal(result.count,147);
  if (!reference) assert.deepEqual(result.failures,[]);
}
