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
const def='text-decoration:underline blue 4px;text-decoration-skip-ink:none;text-underline-offset:8px;text-decoration-line:overline;';
const cases=[];
for(const fs of [20,40]) for(const [name,css] of [
 ['default',''],['ink','text-decoration-skip-ink:auto'],['under','text-underline-position:under'],
 ['inset','text-decoration-inset:12px 20px'],['neg','text-decoration-inset:-10px'],
 ['percent','text-decoration-inset:10%'],['auto','text-underline-offset:auto'],['override','text-decoration-thickness:8px'],
]) for (const [mark,txt] of [['split','<tspan>XX</tspan><tspan>XX</tspan>'],['flat','<tspan>XXXX</tspan>']]){
 cases.push(['svg-'+fs+'-'+name+'-'+mark,'font-size:'+fs+'px;'+css,'<svg width="280" height="100"><text fill="blue" id="ink" x="20" y="50">'+txt+'</text></svg>']);
}
const host=mode==='chromium'?null:spawn(mode==='node'?process.execPath:'out/ks-serve',[...(mode==='node'?['host/ks-serve.mjs']:[]),'--port','0'],{stdio:['ignore','pipe','inherit']});
try{
 const endpoint=host?(await createInterface({input:host.stdout})[Symbol.asyncIterator]().next()).value.match(/ws:\/\/\S+/)[0]:null;
 const browser=host?await chromium.connectOverCDP(endpoint):await chromium.launch({executablePath:process.env.CHROMIUM,chromiumSandbox:true});
 try{
 const page=await browser.newPage({viewport:{width,height}});
 for(const [key,extra,body] of cases){
 const html='<!DOCTYPE html><style>@font-face{font-family:Ahem;src:url(data:font/ttf;base64,'+font+')}body{background:white;margin:8px 20px;font:20px/60px Ahem;color:transparent}#ink{'+def+extra+'}tspan{fill:transparent}</style>'+body;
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
