import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {createInterface} from 'node:readline';
import {spawn} from 'node:child_process';
import {colors} from '../tools/reference-png.mjs';
import {createHash} from 'node:crypto';

const mode=process.argv[2], width=410,height=170;
const {chromium}=createRequire(resolve('examples/package.json'))('playwright-core');
const font=readFileSync(join(process.env.WPT_SRC,'fonts/Ahem.ttf'),'base64');
const cases=[];
for(const tag of ['textarea','main'])for(const pos of ['over right','under left'])for(const line of [1,1.5,2])for(const body of ['X','X\nX','X\n\nX']){
 const css='font:20px/'+line+' Ahem;text-emphasis-position:'+pos+';width:120px;height:30px;color:blue;resize:none;display:block;white-space:pre';
 cases.push([tag+'-'+pos+'-'+line+'-'+body.length,css,body,tag]);
}
for(const [tag,key] of [['textarea','textarea'],['main','main']])for(const side of ['over','under']){
  cases.push([key+'-'+side,'font:20px/1 Ahem;text-emphasis-position:'+side+' right;width:240px;height:128px;color:blue;resize:none;display:block;white-space:pre','X\nX\nX',tag]);
}
for(const [shape,glyph] of [['dot','•'],['sesame','﹅'],['open sesame','﹆'],['triangle','▲'],['circle','●'],['double-circle','◉']])for(const mode of ['horizontal-tb','vertical-rl']){
  cases.push([mode+'-'+shape,'writing-mode:'+mode+';font:40px/3 serif;text-emphasis:'+shape+' red','XX']);
}
for(const [key,css,body] of [['legacy','font:16px/5 serif;text-emphasis:circle red','と<ruby>圏<rt>けん</rt>点<rt>てん</rt></ruby>を'],['east','font:16px/5 Ahem;text-emphasis:"X" red','X<ruby>X<rt>YY</rt>X<rt>YY</rt></ruby>X'],['down','writing-mode:vertical-lr;text-orientation:upright;font:16px/5 Ahem;text-emphasis:"X" red','X<ruby>X<rt>YY</rt>X<rt>YY</rt></ruby>X']])cases.push([key,css,body]);
const host=mode==='chromium'?null:spawn(mode==='node'?process.execPath:'out/ks-serve',[...(mode==='node'?['host/ks-serve.mjs']:[]),'--port','0'],{stdio:['ignore','pipe','inherit']});
try{
 const endpoint=host?(await createInterface({input:host.stdout})[Symbol.asyncIterator]().next()).value.match(/ws:\/\/\S+/)[0]:null;
 const browser=host?await chromium.connectOverCDP(endpoint):await chromium.launch({executablePath:process.env.CHROMIUM,chromiumSandbox:true});
 try{
 const page=await browser.newPage({viewport:{width,height}});
 for(const [key,extra,body,tag='main'] of cases){
 const html='<!DOCTYPE html><meta charset=utf-8><style>@font-face{font-family:Ahem;src:url(data:font/ttf;base64,'+font+')}body{background:white;margin:12px}textarea{all:inherit;width:360px;height:140px;box-sizing:border-box;border:0;margin:0;padding:0}#ink{font:40px/3 Ahem;color:transparent;text-emphasis:"X" red;'+extra+'}rt{color:blue}</style><'+tag+' lang="ja" id="ink">'+body+'</'+tag+'>';
 await page.setContent(html);
 await page.evaluate(async()=>{await document.fonts.load("20px Ahem","X"); await document.fonts.ready;});
 const rect=await page.evaluate(()=>Array.from(document.querySelectorAll('#ink,#ink *'),el=>{const b=el.getBoundingClientRect();return [b.x,b.y,b.width,b.height,el.scrollHeight]}));
 const rgb=colors(await page.screenshot(),width,height);
 const rows=[];
 for(const cond of [(r,g,b)=>r>160&&g<180&&b===g,(r,g,b)=>r<180&&b>160&&r===g,(r,g,b)=>r<180&&g>80&&r===b&&r<g]){
   const xx=new Set(),yy=new Set();let n=0;
   for(let y=0;y<height;y++)for(let x=0;x<width;x++){
     const i=(y*width+x)*3;
     if(cond(...rgb.slice(i,i+3))){xx.add(x);yy.add(y);n++;}
   }
   const runs=set=>[...set].sort((a,b)=>a-b).reduce((spans,v)=>{if(v===spans.at(-1))spans[spans.length-1]++;else spans.push(v,v+1);return spans},[]);
   rows.push([n,runs(xx),runs(yy)]);
 }
 console.log(JSON.stringify({key,rect,hash:createHash('sha256').update(rgb).digest('hex').slice(0,10),rows}));
 }
 }finally{await browser.close();}
}finally{host?.kill()}
