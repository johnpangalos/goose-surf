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
 const page = await browser.newPage({viewport:{width:800,height:600}});
 async function pin(name){
    const html=readFileSync(join(process.env.WPT_SRC,'css/css-text-decor',name),'utf8');
    await page.setContent(html);
    const rects=await page.evaluate(()=>Array.from(document.querySelectorAll('div'),el=>{const r=el.getBoundingClientRect();return [r.y,r.bottom]}));
    return {rects,pixels:colors(await page.screenshot(),800,600)};
 }
 const test=await pin('text-decoration-color.html');
 const ref=await pin('reference/text-decoration-color-ref.html');
 function diff(a,b){
   const rows={};
   for(let j=0;j<a.length;j+=3){
      if(a[j]==b[j]&&a[j+1]==b[j+1]&&a[j+2]==b[j+2])continue;
      const y=Math.floor(j/(800*3)),key=y+' '+a.readUIntBE(j,3).toString(16)+' / '+b.readUIntBE(j,3).toString(16);
      rows[key]=(rows[key]||0)+1;
   }
   return Object.entries(rows).sort((a,b)=>b[1]-a[1]).slice(0,12);
 }
 console.log('ink',JSON.stringify([test.rects,ref.rects,diff(test.pixels,ref.pixels)]));
 await page.addStyleTag({content:'div:last-of-type { text-decoration-color:black !important }'});
 console.log('black control', JSON.stringify(diff(test.pixels,colors(await page.screenshot(),800,600))));
 }finally{await browser.close();}
}finally{host?.kill()}
