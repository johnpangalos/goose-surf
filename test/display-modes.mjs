import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { colors } from '../tools/reference-png.mjs';

const modes = {
  standards:'<!doctype html>',
  limited:'<!doctype html PUBLIC "-//W3C//DTD XHTML 1.0 Transitional//EN" "http://www.w3.org/TR/xhtml1/DTD/xhtml1-transitional.dtd">',
  quirks:'',
};
const root = `<style>
  body{margin:0}
  #half{height:50%} #half div{height:12px}
  #strut{font:12px/32px sans-serif} #strut i{display:inline-block;vertical-align:top;width:15px;height:9px}
  #extent{position:absolute;top:350px;left:0;width:600px;height:10px}
  #flag{position:fixed;left:8px;top:8px;width:32px;height:24px}
</style><div id=half><div></div></div><div id=strut><i></i></div>
<div id=extent></div><div id=flag style="width:41;color:123456"></div>`;

function viewport() {
  const el = id => document.getElementById(id);
  const html = document.documentElement, body = document.body, scroll = document.scrollingElement;
  const read = e => [e.clientWidth,e.clientHeight,e.scrollWidth,e.scrollHeight,e.scrollLeft,e.scrollTop];
  const flag = el('flag');
  const legacy = [flag.offsetWidth,getComputedStyle(flag).color];
  const visibility = [];
  for (const style of ['', 'visibility:hidden','opacity:0','display:none']) {
    const [name,value] = style.split(':');
    if (style) flag.style.setProperty(name,value);
    visibility.push([flag.checkVisibility(),flag.checkVisibility({visibilityProperty:true,opacityProperty:true}),
      document.elementFromPoint(10,10)===flag]);
    if (style) flag.style.removeProperty(name);
  }
  return {mode:document.compatMode,scroll:scroll.tagName,offset:[scrollX,scrollY],
    half:el('half').offsetHeight,strut:el('strut').offsetHeight,
    legacy,visibility,html:read(html),body:read(body)};
}

const properties = `<style>
  body{margin:0;color:rgb(1,2,3);font:12px/20px sans-serif}
  main{width:200px;overflow:hidden;cursor:pointer;caret-color:rgb(10,20,30);accent-color:rgb(30,40,50)}
  main>*{appearance:none;padding:0;border:0;margin:0;box-sizing:border-box;width:64px;height:26px}
  #owner{width:116px;height:32px} #owner div{position:absolute;left:0;top:0;width:180px;height:64px}
  #trim{display:flow-root;width:60px} #trim div{height:20px;margin:7px 0 9px}
</style><main><div>X</div><span>X</span><button>X</button></main><section id=trim><div></div></section>
<section id=owner><section><div></div></section></section>`;

function styles() {
  const cases = {display:['inline flow-root','block flex','none','inline block'],
    overflow:['clip','hidden','auto','bogus','inherit','initial'],
    cursor:['crosshair','linear-gradient(red,blue), auto','inherit','initial'],
    'caret-color':['red','bad'],'accent-color':['lime','bad'],
    outline:['2px solid red','2px solid invert'],'outline-offset':['3px','inset'],
    'margin-trim':['block','invalid'],'line-clamp':['2','0'],'overflow-clip-margin':['4px','content-box 3px']};
  const groups = {};
  for (const el of document.querySelectorAll('main>*')) {
    const test = {};
    for (const [prop,values] of Object.entries(cases)) {
      const read = () => [el.style.getPropertyValue(prop),getComputedStyle(el).getPropertyValue(prop),el.offsetWidth,el.offsetHeight];
      const before = read();
      const trials = values.map(value => {
        el.style.setProperty(prop,value);
        return [CSS.supports(prop,value),...read()];
      });
      el.style.cssText = '';
      test[prop] = [before,...trials];
    }
    groups[el.tagName] = test;
  }
  const trim = document.querySelector('#trim');
  const edges = ['none','block-start','block-end','block','block-end block-start','none'].map(v => {
    trim.style.setProperty('margin-trim',v);
    return [getComputedStyle(trim).getPropertyValue('margin-trim'),trim.offsetHeight,trim.scrollHeight,
      trim.firstChild.getBoundingClientRect().top-trim.getBoundingClientRect().top];
  });
  trim.insertAdjacentHTML('beforeend','<div></div><div style="position:absolute"></div>');
  const pair = ['block','block-start','block-end','none'].map(value=>{
    trim.style.setProperty('margin-trim',value);
    return [trim.offsetHeight,trim.scrollHeight,...Array.from(trim.children).slice(0,2).map(el=>el.offsetTop-trim.offsetTop)];
  });
  const tentative = ['display:grid-lanes','display:inline grid-lanes','scroll-marker-group:before tabs',
    'scroll-marker-group:after links','continue:discard','max-lines:2','block-ellipsis:auto'].map(pair=>{
    const [prop,value]=pair.split(':');
    trim.style.setProperty(prop,value);
    return [pair,CSS.supports(prop,value),trim.style.getPropertyValue(prop),getComputedStyle(trim).getPropertyValue(prop)];
  });
  const owner = document.querySelector('#owner');
  const el = document.createElement('div');
  el.style.color = '123456';
  el.style.backgroundColor = 'abc';
  el.style.borderColor = '12 1a red 123';
  el.style.outlineColor = 'abc';
  const colors = [el.style.color,el.style.backgroundColor,el.style.borderTopColor,el.style.borderRightColor,
    el.style.borderBottomColor,el.style.borderLeftColor,el.style.outlineColor,CSS.supports('color','123456')];
  const extent = ['static','relative','static'].map(position=>{
    owner.style.position = position;
    return [owner.scrollWidth,owner.scrollHeight,owner.firstChild.scrollWidth,owner.firstChild.scrollHeight];
  });
  return {groups,edges,pair,tentative,extent,colors};
}
const boxes = width => `<style>
  body{margin:0;background:white}
  main{width:${width}px}
  #clip{overflow:clip;overflow-clip-margin:6px;height:20px}
  #clip div{width:210px;height:32px;background:#00f}
  #clamp{margin-top:20px;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;font:10px/20px monospace}
  i{display:inline-block;vertical-align:top;width:40px;height:20px;background:green}
  i:last-child{background:red}
  footer{height:8px;background:black}
  #pane{height:30px;overflow:hidden} #pane div{width:220px;height:60px}
</style><main><div id=clip><div></div></div><div id=clamp>${'<i></i>'.repeat(6)}</div><footer></footer><div id=pane><div></div></div></main>`;

async function measure(page,width,edit) {
  const data = await page.evaluate(([w,edit]) => {
    const main = document.querySelector('main');
    if (edit) main.style.width = w+'px';
    const clip = document.querySelector('#clip'), box = document.querySelector('#clamp');
    const pane = document.querySelector('#pane'), last = box.lastChild;
    const offsets = el => [el.clientWidth,el.clientHeight,el.scrollWidth,el.scrollHeight,el.scrollLeft,el.scrollTop];
    const limit = el => { el.scrollLeft=1000; el.scrollTop=1000; return offsets(el); };
    return {width:main.offsetWidth,clip:limit(clip),pane:limit(pane),
      hit:[document.elementFromPoint(w+4,10)===clip.firstChild,document.elementFromPoint(w+8,10)===clip.firstChild],
      clamp:[box.offsetHeight,box.scrollHeight,box.nextSibling.offsetTop,last.offsetTop,last.offsetLeft,
        document.elementFromPoint(last.offsetLeft+4,last.offsetTop+4)===last]};
  },[width,edit]);
  const rgb = colors(await page.screenshot(),320,240);
  const pixel = (x,y) => rgb.readUIntBE((320*y+x)*3,3);
  data.ink = [pixel(width+4,10),pixel(width+8,10),pixel(8,24),pixel(8,28),pixel(8,81),
    pixel(data.clamp[4]+4,data.clamp[3]+4)];
  return data;
}
function verifyStyles({groups,edges,pair,tentative,extent},reference) {
  for (const tag of ['DIV','SPAN','BUTTON']) {
    const widget = tag === 'BUTTON', inline = tag === 'SPAN';
    const normal = inline ? [8,14] : [64,26];
    const color = widget ? 'rgb(0, 0, 0)' : 'rgb(1, 2, 3)';
    const check = (property,initial,...expected) => {
      const states = [['',initial,...normal]];
      for (const entry of expected) {
        // Rejected declarations must preserve the last successful value and geometry.
        if (!entry) states.push([false,...states.at(-1).slice(-4)]);
        else {
          const [specified,computed=specified,size=normal] = entry;
          states.push([true,specified,computed,...size]);
        }
      }
      assert.deepEqual(groups[tag][property],states,tag+' '+property);
    };
    check('display',widget?'inline-block':inline?'inline':'block',
      ['inline-block','inline-block',[64,26]],['flex','flex',[64,26]],['none','none',[0,0]],null);
    check('overflow','visible',['clip'],['hidden'],['auto'],null,['inherit','hidden'],['initial','visible']);
    check('cursor',widget?'default':'pointer',['crosshair'],null,['inherit','pointer'],['initial','auto']);
    check('caret-color','rgb(10, 20, 30)',['red','rgb(255, 0, 0)'],null);
    check('accent-color','rgb(30, 40, 50)',['lime','rgb(0, 255, 0)'],null);
    check('outline','3px none '+color,['2px solid red','2px solid rgb(255, 0, 0)'],null);
    check('outline-offset','0px',['3px'],reference?null:['inset']);
    check('margin-trim','none',['block'],null);
    check('line-clamp',reference?'':'none',reference?null:['2'],null);
    check('overflow-clip-margin','0px',['4px'],['content-box 3px']);
  }
  assert.deepEqual(extent,[[116,32,116,0],[180,64,116,0],[116,32,116,0]]);
  assert.deepEqual(edges,[['none',36,36,7],['block-start',29,29,0],['block-end',27,27,7],
    ['block',20,20,0],['block',20,20,0],['none',36,36,7]]);
  assert.deepEqual(pair,[[49,49,0,29],[58,58,0,29],[56,56,7,36],[65,65,7,36]]);
  // This is a syntax inventory. Acceptance does not imply a layout implementation.
  for (const [pair,supported,specified,computed] of tentative) {
    const [prop,value] = pair.split(':');
    const ok = prop === 'scroll-marker-group' || (!reference && prop !== 'block-ellipsis');
    const initial = prop === 'display' ? 'flow-root' : prop === 'block-ellipsis' && !reference ? 'no-ellipsis' : '';
    assert.deepEqual([supported,specified,computed],[ok,ok?value:'',ok?value:initial],pair);
  }
}

function expectedViewport(mode,width,height,offset) {
  const quirks = mode === 'quirks';
  const half = quirks ? height/2 : 12;
  const strut = mode === 'standards' ? 32 : 9;
  const scrolling = [width,height,600,360,...offset];
  return {mode:quirks?'BackCompat':'CSS1Compat',scroll:quirks?'BODY':'HTML',offset,half,strut,
    legacy:quirks?[41,'rgb(18, 52, 86)']:[32,'rgb(0, 0, 0)'],
    visibility:[[true,true,true],[true,false,false],[true,false,true],[false,false,false]],
    html:quirks?[width,height,width,height,0,0]:scrolling,
    body:quirks?scrolling:[width,half+strut,width,half+strut,0,0]};
}

function expectedBoxes(width) {
  const suppressed = width === 80;
  return {width,clip:[width,20,210,32,0,0],pane:[width,30,220,60,220-width,30],
    hit:[true,false],clamp:[40,suppressed?60:40,80,suppressed?80:60,width===120?80:40,!suppressed],
    ink:[0x0000ff,0xffffff,0x0000ff,0xffffff,0,suppressed?0:0xff0000]};
}

export async function displayModes({page,reference}) {
  for (const [mode,doctype] of Object.entries(modes)) {
    await page.setViewportSize({width:320,height:240});
    await page.goto('data:text/html,'+encodeURIComponent(doctype+root));
    const before = await page.evaluate(viewport);
    await page.evaluate(() => window.scrollTo(2000,2000));
    const scrolled = await page.evaluate(viewport);
    await page.setViewportSize({width:420,height:280});
    const live = await page.evaluate(viewport);
    await page.goto('data:text/html,'+encodeURIComponent(doctype+root));
    await page.evaluate(() => window.scrollTo(2000,2000));
    const fresh = await page.evaluate(viewport);
    assert.deepEqual(before,expectedViewport(mode,320,240,[0,0]),mode+' initial');
    assert.deepEqual(scrolled,expectedViewport(mode,320,240,[280,120]),mode+' scrolled');
    assert.deepEqual(live,expectedViewport(mode,420,280,[180,80]),mode+' resized');
    assert.deepEqual(live,fresh,mode+' fresh viewport');
    await page.setViewportSize({width:320,height:240});
    await page.setContent(doctype+properties);
    const sheet = await page.evaluate(styles);
    assert.deepEqual(sheet.colors,mode === 'quirks'
      ? ['rgb(18, 52, 86)','rgb(170, 187, 204)','rgb(0, 0, 18)','rgb(0, 0, 26)','red','rgb(0, 1, 35)','',false]
      : ['','','','','','','',false],mode+' CSSOM colors');
    verifyStyles(sheet,reference);
    await page.setContent(doctype+boxes(120));
    for (const width of [120,80,160]) {
      const edited = await measure(page,width,true);
      await page.setContent(doctype+boxes(width));
      const parsed = await measure(page,width,false);
      assert.deepEqual(edited,parsed,mode+' fresh layout at '+width);
      assert.deepEqual(edited,expectedBoxes(width),mode+' clipping and clamp at '+width);
    }
    console.log(mode,JSON.stringify({scroll:live.scroll,offset:live.offset,edges:sheet.edges,tentative:sheet.tentative}));
  }
}

function assertGreenSquare(rgb,file) {
  let green=0,red=0;
  for(let i=0;i<rgb.length;i+=3) {
    const pixel=rgb.readUIntBE(i,3);
    if(pixel===0x008000) green++;
    if(pixel===0xff0000) red++;
  }
  console.log(file,{green,red});
  assert.deepEqual({green,red},{green:10000,red:0},file);
}

// These two URLs are reference documents with no testharness completion.
export async function displayReferences({page,browser,reference}) {
  await page.setViewportSize({width:320,height:240});
  for (const file of ['body-fills-html-quirk-ref2.html','reference/green-100px-square-no-red.html']) {
    const html=await readFile(join(process.env.WPT_SRC ?? '.wpt-ci','quirks',file),'utf8');
    await page.setContent(html);
    const rgb=colors(await page.screenshot(),320,240);
    assertGreenSquare(rgb,file);
  }
  await flexGapReferences(page);
  await absoluteSizingReferences(page);
  await transformedTableReferences(page);
  await exhaustedColumns(page,reference ? browser.version() : null);
}

// With 8px body margins the 304px inline axis fits three 88px items
// and two 20px gaps. The references use logical margins instead of gap.
async function flexGapReferences(page) {
  const root = join(process.env.WPT_SRC ?? '.wpt-ci','css/css-flexbox');
  await page.setViewportSize({width:320,height:320});
  for (const mode of ['ltr','rtl','lr','rl']) {
    const name = 'gap-001-' + mode, ref = name + '-ref.html';
    const vertical = mode === 'lr' || mode === 'rl';
    const starts = mode === 'rtl' ? [216,108,0] : [0,108,216];
    const boxes = starts.map(n => vertical ? [0,n,100,88] : [n,0,88,100]);
    async function capture(file) {
      await page.setContent(await readFile(join(root,file),'utf8'));
      const layout = await page.evaluate(() => {
        const section = document.querySelector('section');
        const {left,top} = section.getBoundingClientRect();
        const items = Array.from(section.children, item => {
          const r = item.getBoundingClientRect();
          return [r.left-left,r.top-top,r.width,r.height];
        });
        return {left,top,items,match:document.querySelector('link[rel=match]')?.getAttribute('href')};
      });
      if (file !== ref) assert.equal(layout.match,ref,file);
      assert.deepEqual(layout.items,boxes,file);
      const rgb = colors(await page.screenshot(),320,320);
      // Equality alone could accept two identically blank screenshots.
      for (const n of [44,98,152,206,260]) {
        const x = Math.floor(layout.left) + (vertical ? 50 : n);
        const y = Math.floor(layout.top) + (vertical ? n : 50);
        assert.equal(rgb.readUIntBE((y*320+x)*3,3), n === 98 || n === 206 ? 0x008000 : 0x808080, file);
      }
      return rgb;
    }
    const actual = await capture(name + '.html');
    assert(actual.equals(await capture(ref)),name + ' differs from ' + ref);
    console.log(name,ref,'exact RGB match');
  }
}

// Percentage edges resolve after intrinsic width selection (001, 003).
// An intrinsic height does not make a 100% child resolve against the
// 50px containing block (005–008). The reference uses a fixed square.
async function absoluteSizingReferences(page) {
  const root = join(process.env.WPT_SRC ?? '.wpt-ci','css/css-sizing');
  const ref = '../reference/ref-filled-green-100px-square-only.html';
  await page.setViewportSize({width:480,height:288});
  await page.setContent(await readFile(join(root,ref),'utf8'));
  const expected = colors(await page.screenshot(),480,288);
  assertGreenSquare(expected,ref);
  const square = [0,0,100,100];
  for (const [id,height,child] of [
    ['001',100,[-50,0,100,100]], // margin-left: -50%
    ['003',100,[0,0,150,100]],  // padding-left: 50%
    ['005',50,square], // fit-content block
    ['006',50,square], // fit-content flex container
    ['007',50,square], // min-content
    ['008',50,square], // max-content
  ]) {
    const file = 'abspos-auto-sizing-fit-content-percentage-' + id + '.html';
    await page.setContent(await readFile(join(root,file),'utf8'));
    const layout = await page.evaluate(() => {
      const container = document.querySelector('.container').getBoundingClientRect();
      const box = selector => {
        const r = document.querySelector(selector).getBoundingClientRect();
        return [r.left-container.left,r.top-container.top,r.width,r.height];
      };
      return {match:document.querySelector('link[rel=match]').getAttribute('href'),
        height:container.height, absolute:box('.abs'), child:box('.child')};
    });
    assert.deepEqual(layout,{match:ref,height,absolute:square,child},file);
    const actual = colors(await page.screenshot(),480,288);
    assert(actual.equals(expected),file+' differs from '+ref);
    console.log(file,layout,'exact RGB match');
  }
}

// Each table part must contain its fixed child just like the transformed
// block in its own reference. Compare within each host, including the bold th.
async function transformedTableReferences(page) {
  const root = join(process.env.WPT_SRC ?? '.wpt-ci','css/css-transforms');
  await page.setViewportSize({width:800,height:600});
  for (const part of ['tbody','td','tfoot','th','thead','tr']) {
    const name = 'transform-transformed-' + part + '-contains-fixed-position';
    const ref = name + '-ref.html';
    await page.setContent(await readFile(join(root,name+'.html'),'utf8'));
    assert.equal(await page.getAttribute('link[rel=match]','href'),ref,name);
    const actual = colors(await page.screenshot(),800,600);
    await page.setContent(await readFile(join(root,ref),'utf8'));
    assert(actual.equals(colors(await page.screenshot(),800,600)),name+' differs from '+ref);

    // The 50px spacer and 45° rotation carry the lightblue label down
    // past y=100. A blank pair or a viewport-fixed label at top:15px fails.
    let blue = 0;
    for (let y=100; y<140; y++) for (let x=0; x<96; x++) {
      if (actual.readUIntBE((800*y+x)*3,3) === 0xadd8e6) blue++;
    }
    assert(blue > 0,name+' missing transformed fixed label');
    console.log(name,ref,'exact RGB match',{blue});
  }
}

function columnPixels(rgb,standard,target) {
  let vsStandardPixels = 0;
  for (let i=0; i<standard.length; i+=3) {
    if (rgb.readUIntBE(i,3)!==standard.readUIntBE(i,3)) vsStandardPixels++;
  }
  return {vsStandardPixels,exactRGB:rgb.equals(target)};
}

async function exhaustedColumns(page,referenceVersion) {
  const root = join(process.env.WPT_SRC ?? '.wpt-ci','css/css-multicol');
  await page.setViewportSize({width:480,height:480});
  for (const id of ['001','002','003','008']) {
    const name = 'multicol-span-all-children-height-' + id;
    const ref = name + '-ref.html';
    await page.setContent(await readFile(join(root,name+'.html'),'utf8'));
    assert.equal(await page.getAttribute('link[rel=match]','href'),ref,name);
    const actual = colors(await page.screenshot(),480,480);
    await page.setContent(await readFile(join(root,ref),'utf8'));
    assert(actual.equals(colors(await page.screenshot(),480,480)),name+' differs from '+ref);
    console.log(name,ref,'exact RGB match');
  }

  // CSS Break §4 requires progress. Use the 003 model of a 1px column
  // after exhaustion for both Surf hosts, independent of prior content.
  // Chromium 159 has a separate measured result for balanced -1px only
  // (Contracts 157548201341). Report the full difference from the Surf
  // target and require an exact image of the pinned result as well.
  const diagnostic = referenceVersion !== null;
  if (diagnostic) assert.equal(referenceVersion,'159.0.8154.6');
  await page.setViewportSize({width:400,height:120});
  const observations = [], targets = [], diagnosticFlows = [];
  for (const [fill,flow,offsets] of [
    // Prior content height (%), then [footer top, fragment height] in px.
    ['balance',0,[[96,2],[99,1],[100,1],[101,1]]],
    ['auto',0,[[96,4],[99,1],[100,1],[101,1]]],
    ['balance',100,[[99,1],[100,1],[101,1]]],
    ['balance',300,[[101,1]]],
  ]) for (const [top,height] of offsets) {
    const label = 'column-fill '+fill+', prior '+flow+'%, remaining '+(100-top);
    const priorHeight = Math.min(flow/2,100);
    const priorWidth = flow===300 ? 300 : 200;
    const prior = flow ? '<div style="height:'+flow+'%;background:purple"></div>' : '';
    const width = 400/height;
    await page.setContent(`<!doctype html><style>
      body{margin:0} article{width:200px;height:100px;columns:2;column-gap:0;column-fill:${fill}}
      header{column-span:all;height:${top-priorHeight}px;background:navy}
      footer{height:4px;background:green}
    </style><article>${prior}<header></header><footer></footer></article>`);
    const boxes = await page.evaluate(() => Array.from(document.querySelector('article').children, el => {
      const r = el.getBoundingClientRect();
      return [r.left,r.top,r.width,r.height];
    }));
    const expectedBoxes = [[0,priorHeight,200,top-priorHeight],[0,top,width,height]];
    if (flow) expectedBoxes.unshift([0,0,priorWidth,priorHeight]);
    const stride = 400*3;
    const expected = Buffer.alloc(stride*120,255);
    const purple = Buffer.from([128,0,128]), navy = Buffer.from([0,0,128]), green = Buffer.from([0,128,0]);
    for (let y=0; y<priorHeight; y++) expected.fill(purple,y*stride,y*stride+priorWidth*3);
    for (let y=priorHeight; y<top; y++) expected.fill(navy,y*stride,y*stride+200*3);
    for (let y=top; y<top+height; y++) expected.fill(green,y*stride,y*stride+width*3);
    const rgb = colors(await page.screenshot(),400,120);
    if (diagnostic && fill==='balance' && top===101) {
      // A 100×4 bar and four 100×1 strips share just the first 100 pixels.
      diagnosticFlows.push(flow);
      const pinned = Buffer.from(expected);
      pinned.fill(255,top*stride);
      for (let y=top; y<top+4; y++) pinned.fill(green,y*stride,y*stride+100*3);
      const pinnedBoxes = [...expectedBoxes.slice(0,-1),[0,101,100,4]];
      if (flow===0) {
        // Recolor a pixel already outside the standard bar. The difference
        // count is unchanged, but the exact pinned image must be rejected.
        const wrong = Buffer.from(pinned);
        wrong[(top+1)*stride] = 255;
        assert.deepEqual(columnPixels(wrong,expected,pinned),{vsStandardPixels:600,exactRGB:false});
      }
      const pixels = columnPixels(rgb,expected,pinned);
      observations.push({label,boxes,...pixels});
      targets.push({label,boxes:pinnedBoxes,vsStandardPixels:600,exactRGB:true});
      console.log('Chromium interop diagnostic',referenceVersion,label,boxes,pixels);
    } else {
      const pixels = columnPixels(rgb,expected,expected);
      observations.push({label,boxes,...pixels});
      targets.push({label,boxes:expectedBoxes,vsStandardPixels:0,exactRGB:true});
      console.log('Standards control',label,boxes,pixels);
    }
  }
  assert.equal(observations.length,12);
  assert.deepEqual(diagnosticFlows,diagnostic ? [0,100,300] : []);
  assert.deepEqual(observations,targets,'post-spanner geometry and exact RGB');
  console.log('Post-spanner controls',{standards:observations.length-diagnosticFlows.length,
    chromiumInterop:diagnosticFlows.length});
}
