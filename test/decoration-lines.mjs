import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {createInterface} from 'node:readline';
import {spawn} from 'node:child_process';
import {colors} from '../tools/reference-png.mjs';
import {createHash} from 'node:crypto';

const mode=process.argv[2], width=320,height=112;
const {chromium}=createRequire(resolve('examples/package.json'))('playwright-core');
const font=readFileSync(join(process.env.WPT_SRC,'fonts/Ahem.ttf'),'base64');
const def='text-decoration:underline blue 4px;text-decoration-skip-ink:none;text-underline-offset:8px;';
const cases=[];
for(const [name,css] of [
 ['default',''],['thick','text-decoration-thickness:2.7px'],['percent','text-decoration-thickness:20%'],
 ['under','text-underline-position:under'],['underauto','text-underline-position:under;text-underline-offset:auto'],
 ['overline','text-decoration-line:overline'],['strike','text-decoration-line:line-through'],
 ['inset','text-decoration-inset:10px 20px'],['negative','text-decoration-inset:-9px -12px'],
 ['wave','text-decoration-style:wavy'],['dot','text-decoration-style:dotted'],['dash','text-decoration-style:dashed'],
 ['double','text-decoration-style:double']
]) for(const [kind,txt] of [['flat','XXXXXX'],['split','XX<span>XX</span>XX'],['svg','<tspan>XX</tspan><tspan>XXXX</tspan>']]){
 const body=kind==='svg'?'<svg width="280" height="100"><text id="ink" x="0" y="40" fill="blue">'+txt+'</text></svg>':'<span id="ink">'+txt+'</span>';
 cases.push([name+'-'+kind,css,body]);
}
for(const [name,html] of [['block','<div id="ink"><div style="font-size:40px">XX</div></div>'],['inline','<span id="ink">X<span style="font-size:40px">XX</span>X</span>'],['sub','<span id="ink">X<span style="vertical-align:-8px">XX</span>X</span>'],['raise','<span id="ink">X<span style="vertical-align:8px">XX</span>X</span>'],['blocked','<span id="ink">XX<span style="display:inline-block">XX</span>XX</span>']])
 for(const css of ['text-decoration-thickness:20%;text-underline-offset:40%','text-underline-position:under;text-underline-offset:auto','text-underline-offset:auto'])cases.push([name+'-'+css,css,html]);
for(const css of ['text-decoration-skip-ink:auto','text-decoration-skip-ink:none','text-decoration-skip-ink:all'])for(const offset of [0,3,4,5])cases.push([css+'-'+offset,css+';text-underline-offset:'+offset+'px','<span id="ink"> X X X </span>']);
for(const fs of [20,40]) for(const [name,css] of [
 ['default',''],['ink','text-decoration-skip-ink:auto'],['under','text-underline-position:under'],
 ['inset','text-decoration-inset:12px 20px'],['neg','text-decoration-inset:-10px'],
 ['percent','text-decoration-inset:10%'],['auto','text-underline-offset:auto'],['override','text-decoration-thickness:8px'],
]) for (const [mark,txt] of [['split','<tspan>XX</tspan><tspan>XX</tspan>'],['flat','XXXX']]){
 cases.push(['svg-'+fs+'-'+name+'-'+mark,'font-size:'+fs+'px;'+css,'<svg width="280" height="100"><text fill="blue" id="ink" x="20" y="50">'+txt+'</text></svg>']);
}
const host=mode==='chromium'?null:spawn(mode==='node'?process.execPath:'out/ks-serve',[...(mode==='node'?['host/ks-serve.mjs']:[]),'--port','0'],{stdio:['ignore','pipe','inherit']});
try{
 const endpoint=host?(await createInterface({input:host.stdout})[Symbol.asyncIterator]().next()).value.match(/ws:\/\/\S+/)[0]:null;
 const browser=host?await chromium.connectOverCDP(endpoint):await chromium.launch({executablePath:process.env.CHROMIUM,chromiumSandbox:true});
 try{
 const page=await browser.newPage({viewport:{width,height}});
 for(const [key,extra,body] of cases){
 const html='<!DOCTYPE html><style>@font-face{font-family:Ahem;src:url(data:font/ttf;base64,'+font+')}body{background:white;margin:8px 20px;font:20px/60px Ahem;color:transparent}#ink{'+def+extra+'}tspan{fill:inherit}</style>'+body;
 await page.setContent(html);
 await page.evaluate(()=>document.fonts.ready.then(()=>true));
 const rect=await page.evaluate(()=>Array.from(document.querySelectorAll('#ink,#ink *'),el=>{const b=el.getBoundingClientRect();return [b.x,b.y,b.width,b.height]}));
 const rgb=colors(await page.screenshot(),width,height);
 const rows=[];
 for(let y=0;y<height;y++){
   const edges=[];let last=false;
   for(let x=0;x<=width;x++){
     const i=(y*width+x)*3;
     const on=x<width&&rgb[i]<128&&rgb[i+1]<128&&rgb[i+2]>200;
     if(on!==last)edges.push(x);
     last=on;
   }
   if(edges.length)rows.push([y,edges]);
 }
 console.log(JSON.stringify({key,rect,hash:createHash('sha256').update(rgb).digest('hex').slice(0,10),rows}));
 }
 }finally{await browser.close();}
}finally{host?.kill()}
