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
for(const [shape,a,b] of [['dot','•','◦'],['circle','●','○'],['double-circle','◉','◎'],['triangle','▲','△'],['sesame','﹅','﹆']]){
 for(const [f,c] of [['open',b],['filled',a]])for(const val of [f+' '+shape,'"'+c+'"']){
  cases.push([shape+'-'+f+'-'+val,'font:36px/3 monospace;text-emphasis:'+val+' red','Text sample']);
 }
}
for(const [key,style,content,tag] of [
 ['base','','XXXX'],['string','text-emphasis-style:"XX"','XXXX'],
 ['inherit','', 'X<span style="color:green">XX</span>X'],
 ['color','text-emphasis-color:currentColor;color:red','X<span style="color:green">XX</span>X'],
 ['none','','X<span style="text-emphasis:none">XX</span>X'],
 ['wide','letter-spacing:8px','XXXX'],['neg','letter-spacing:-6px','XXXX'],
 ['chars','','.#%&@!X'],['chars2','','[§¶‰‱]X'],
 ['short','line-height:1','XXXX'],['area','line-height:1','XXXX','textarea'],
 ['areaC','line-height:1;text-emphasis:circle red','試験テスト','textarea'],['areaD','line-height:1;text-emphasis:circle red','試験テスト'],
 ['tate','writing-mode:vertical-rl;text-orientation:upright;','XXX'],
 ['tateG','writing-mode:vertical-rl;text-orientation:upright;text-emphasis:filled red','XXX'],
 ['tateS','writing-mode:vertical-lr;text-emphasis:"X" red','XXX']
])cases.push([key,style,content,tag]);
for(const writing of ['horizontal-tb','vertical-rl','vertical-lr'])for(const side of ['over','under'])for(const pos of ['over right','under left'])for(const v of ['normal','alt','high']){
 const css='writing-mode:'+writing+';text-orientation:upright;ruby-position:'+side+';text-emphasis-position:'+pos;
 const rt=v==='normal'?'':v==='high'?'line-height:2':'font-size:16px';
 cases.push([writing+'/'+side+'/'+pos+'/'+v,css,'X<ruby>X<rt style="'+rt+'">X</rt></ruby>X']);
}
const host=mode==='chromium'?null:spawn(mode==='node'?process.execPath:'out/ks-serve',[...(mode==='node'?['host/ks-serve.mjs']:[]),'--port','0'],{stdio:['ignore','pipe','inherit']});
try{
 const endpoint=host?(await createInterface({input:host.stdout})[Symbol.asyncIterator]().next()).value.match(/ws:\/\/\S+/)[0]:null;
 const browser=host?await chromium.connectOverCDP(endpoint):await chromium.launch({executablePath:process.env.CHROMIUM,chromiumSandbox:true});
 try{
 const page=await browser.newPage({viewport:{width,height}});
 for(const [key,extra,body,tag='main'] of cases){
 const html='<!DOCTYPE html><meta charset=utf-8><style>@font-face{font-family:Ahem;src:url(data:font/ttf;base64,'+font+')}body{background:white;margin:12px}textarea{all:inherit;width:360px;height:140px;box-sizing:border-box;border:0;margin:0;padding:0}#ink{font:40px/3 Ahem;color:transparent;text-emphasis:"X" red;'+extra+'}rt{color:blue}</style><'+tag+' lang="ja" id="ink">'+body+'</'+tag+'>';
 await page.setContent(html);
 await page.evaluate(()=>document.fonts.ready.then(()=>true));
 const rect=await page.evaluate(()=>Array.from(document.querySelectorAll('#ink,#ink *'),el=>{const b=el.getBoundingClientRect();return [b.x,b.y,b.width,b.height]}));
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
