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
  #flag{position:fixed;left:8px;top:8px;width:32px;height:24px;width:41;color:123456}
</style><div id=half><div></div></div><div id=strut><i></i></div>
<div id=extent></div><div id=flag></div>`;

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
  #trim{display:flow-root;width:60px} #trim div{height:20px;margin:7px 0 9px}
</style><main><div>X</div><span>X</span><button>X</button></main><section id=trim><div></div></section>`;

function styles() {
  const cases = {display:['inline flow-root','block flex','none','inline block'],
    overflow:['clip','hidden','auto','bogus'],cursor:['crosshair','linear-gradient(red,blue), auto'],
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
  return {groups,edges,pair,tentative};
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
export async function displayModes({page,reference}) {
  for(const load of ['setContent','goto']) {
    const doc = '<html><style>.legacy{width:41;color:123456}div{display:block;width:32px}</style><body><div class=legacy>A</div><div style="width:41;color:123456">B</div><div>C</div>';
    if (load==='goto') await page.goto('data:text/html,'+encodeURIComponent(doc));
    else await page.setContent(doc);
    console.log('quirk',load,JSON.stringify(await page.evaluate(()=>{
      const [sheet,attr,el]=document.querySelectorAll('div');
      const read = e=>[e.offsetWidth,getComputedStyle(e).color,e.style.cssText];
      const a=read(attr);
      attr.style.opacity='0';
      const b=read(attr);
      el.style.setProperty('color','123456');
      el.style.width='41';
      const c=read(el);
      el.setAttribute('style','color:123456;width:41');
      const d=read(el);
      return [document.compatMode,read(sheet),a,b,c,d];
    })));
  }
  for (const [mode,doctype] of Object.entries(modes)) {
    await page.setViewportSize({width:320,height:240});
    await page.setContent(doctype+root);
    const before = await page.evaluate(viewport);
    await page.evaluate(() => window.scrollTo(2000,2000));
    const scrolled = await page.evaluate(viewport);
    await page.setViewportSize({width:420,height:280});
    const live = await page.evaluate(viewport);
    await page.setContent(doctype+root);
    await page.evaluate(() => window.scrollTo(2000,2000));
    const fresh = await page.evaluate(viewport);
    console.log('viewport',mode,JSON.stringify({before,scrolled,live,fresh}));
    await page.setViewportSize({width:320,height:240});
    await page.setContent(doctype+properties);
    console.log('styles',mode,JSON.stringify(await page.evaluate(styles)));
    await page.setContent(doctype+boxes(120));
    for (const width of [120,80,160]) {
      const edited = await measure(page,width,true);
      await page.setContent(doctype+boxes(width));
      const parsed = await measure(page,width,false);
      console.log('boxes',mode,JSON.stringify({edited,parsed}));
    }
  }
}

// These two URLs are reference documents with no testharness completion.
export async function displayReferences({page}) {
  await page.setViewportSize({width:320,height:240});
  for (const file of ['body-fills-html-quirk-ref2.html','reference/green-100px-square-no-red.html']) {
    const html=await readFile(join(process.env.WPT_SRC ?? '.wpt-ci','quirks',file),'utf8');
    await page.setContent(html);
    const rgb=colors(await page.screenshot(),320,240);
    let green=0,red=0;
    for(let i=0;i<rgb.length;i+=3) {
      const pixel=rgb.readUIntBE(i,3);
      if(pixel===0x008000) green++;
      if(pixel===0xff0000) red++;
    }
    console.log(file,{green,red});
    assert.deepEqual({green,red},{green:10000,red:0});
  }
}
