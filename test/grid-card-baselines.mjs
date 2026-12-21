// CSS Align §9.3, CSS Grid §12.5. One horizontal grid column with
// vertical-rl text. Use the WPT Ahem face for every layout and oracle.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {createInterface} from 'node:readline';
import {join,resolve} from 'node:path';
import {colors} from '../tools/reference-png.mjs';
import {gitRev,loadManifest} from './manifest.mjs';

const {chromium} = createRequire(resolve('examples/package.json'))('playwright-core');
const root = process.env.WPT_SRC, out = process.env.GRID_OUT || 'out/grid-card';
assert.ok(root && process.env.CHROMIUM, 'Set WPT_SRC and CHROMIUM');
assert.equal(gitRev(root),loadManifest().revisions.wpt);
await mkdir(out,{recursive:true});
const test = '/css/css-grid/alignment/grid-baseline-justify-001.html';
const ref = test.replace('grid-baseline','references/grid-baseline').replace('.html','-ref.html');
const fixtures = new Map();
for (const [path,mime] of [[test,'text/html'],[ref,'text/html'],['/fonts/ahem.css','text/css'],['/fonts/Ahem.ttf','font/ttf']])
  fixtures.set(path,[mime,await readFile(join(root,path))]);
const server=createServer((req,res)=>{
  const file=fixtures.get(req.url);
  if (!file) return res.writeHead(404).end();
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Content-Type',file[0]);
  res.end(file[1]);
});
const rects = () => Array.from(document.querySelectorAll('.grid,.grid>div,.grid i'),el=>{
  const r=el.getBoundingClientRect();
  return [r.x,r.y,r.width,r.height];
});
const variants=[];
for (const orientation of ['mixed','sideways']) for (const edge of ['first','last']) {
  for (const kind of ['self','content']) for (const asymmetric of [false,true])
    variants.push({orientation,edge,kind,asymmetric,id:[orientation,edge,kind,asymmetric?'margin':'plain'].join('-')});
}
const border=10, row=60;
// The horizontal alignment context chooses alphabetic. Ahem's alphabetic
// baseline is 80% of an em from the right or 20% from the left. First
// baselines share a distance from the right, last ones from the left.
function geometry({edge,kind,asymmetric,orientation},width) {
  const first=edge==='first';
  const items=[20,40,10].map((font,i)=>{
    const lines=i===0?3:1, left=asymmetric?[7,3,11][i]:0, right=asymmetric?[3,9,5][i]:0;
    const natural=2*border+lines*font;
    const distance=border+(first?right+font*.8:left+font*.2);
    return {font,lines,left,right,natural,distance};
  });
  const baseline=Math.max(...items.map(i=>i.distance));
  for (const i of items) i.shift=baseline-i.distance;
  const track=width||Math.max(...items.map(i=>i.left+i.natural+i.right+i.shift));
  const boxes=[[0,0,track,row*items.length]];
  for (const [n,i] of items.entries()) {
    const x=first?track-i.right-i.shift-i.natural:i.left+i.shift;
    i.x=kind==='self'?x:i.left;
    i.w=kind==='self'?i.natural:first?track-i.left-i.right:i.natural+i.shift;
    i.pad=i.x+i.w-x-i.natural;
    boxes.push([i.x,n*row,i.w,row]);
    // An empty inline block marks the internal line axis, which stays
    // central for mixed text and alphabetic for sideways text.
    const mark=x+i.natural-border-i.font*(orientation==='mixed'?.5:.8);
    for(let j=0;j<i.lines;j++) boxes.push([mark-j*i.font,n*row,0,4]);
  }
  return {track,items,boxes,baseline:first?track-baseline:baseline};
}
function markup(v,width,fixed) {
  const {track,items}=geometry(v,width);
  const align=v.edge+' baseline';
  // Stretch coordinates first content alignment only. Coordinate last
  // content alignment by explicitly lining up the item's end margin.
  const rule=v.kind==='self'?'justify-self:':v.edge==='first'?'align-content:':'justify-self:unsafe self-end;align-content:';
  const cards=items.map((i,n)=>{
    const pos=fixed?'position:absolute;top:'+n*row+'px;left:'+i.x+'px;width:'+i.w+'px;padding-right:'+i.pad+'px;':
      'margin:0 '+i.right+'px 0 '+i.left+'px;'+rule+align+';';
    return '<div style="'+pos+'font-size:'+i.font+'px">'+Array(i.lines).fill('<i></i>p').join('<br>')+'</div>';
  });
  return '<section class="grid" style="width:'+(fixed?track+'px':width?width+'px':'auto')+'">'+cards.join('')+'</section>';
}
function diff(a,b) {
  assert.equal(a.length,b.length);
  let count=0;
  for(let i=0;i<a.length;i+=3) if(a[i]!==b[i]||a[i+1]!==b[i+1]||a[i+2]!==b[i+2])count++;
  return count;
}
const result={},images=new Map();
async function measure(name,browser,base) {
  const page=await browser.newPage({viewport:{width:800,height:600}});
  const rows={};
  result[name]=rows;
  async function ready() {
    await page.evaluate(async()=>{
      await document.fonts.load('20px Ahem');
      await document.fonts.ready;
      if (!document.fonts.check('20px Ahem'))throw Error('Missing Ahem');
    });
  }
  async function shot(id,w,h) {
    const png=await page.screenshot({clip:{x:0,y:0,width:w,height:h}});
    await writeFile(join(out,name+'-'+id+'.png'),png);
    const rgb=colors(png,w,h);
    const other=images.get(id);
    if(!other) images.set(id,rgb);
    rows[id]={boxes:await page.evaluate(rects),vsChromium:other?diff(rgb,other):0};
    return rgb;
  }
  try {
    for(const [id,path] of [['wpt',test],['ref',ref]]) {
      await page.goto(base+path); await ready();
      const rgb=await shot(id,800,600);
      if(id==='wpt') rows.wpt.rgb=rgb;
      else {rows.wpt.diff=diff(rows.wpt.rgb,rgb);delete rows.wpt.rgb;}
    }
    // In a vertical grid the items share the grid's inline axis. A
    // horizontal flex column uses the orthogonal measurement too, but
    // independently of Grid. Keep each pair's mixed line markers central.
    for (const [id,style] of [
      ['vertical-grid','display:grid;writing-mode:vertical-rl;grid:100px / 60px 60px'],
      ['horizontal-flex','display:flex;flex-direction:column']
    ]) {
      fixtures.set('/'+id,['text/html',`<!doctype html><link rel="stylesheet" href="/fonts/ahem.css">
        <style>body{margin:0}.grid{width:100px;height:120px;align-items:first baseline;${style}}
        div{writing-mode:vertical-rl;height:60px;font:20px/1 Ahem;background:#ccc}
        div+div{font-size:40px}i{display:inline-block;width:0;height:4px}</style>
        <section class="grid"><div><i></i>p</div><div><i></i>p</div></section>`]);
      await page.goto(base+'/'+id); await ready();
      await shot(id,100,120);
    }
    // A multicolumn block uses its own line baselines to trim each
    // column. Changing its wrapper alone must not shift the second column.
    let standalone;
    for (const display of ['block','grid']) {
      const id='columns-'+display;
      fixtures.set('/'+id,['text/html',`<!doctype html><link rel="stylesheet" href="/fonts/ahem.css">
        <style>body{margin:0}.grid{display:${display};width:100px;height:120px}
        div{writing-mode:vertical-rl;width:100px;height:120px;font:20px/40px Ahem;
            columns:2;column-gap:0;column-fill:auto;orphans:1;widows:1;text-box-trim:trim-start}
        i{display:inline-block;width:0;height:4px}</style>
        <section class="grid"><div>${Array(4).fill('<i></i>p').join('<br>')}</div></section>`]);
      await page.goto(base+'/'+id); await ready();
      const rgb=await shot(id,100,120);
      if (standalone) rows[id].vsBlock=diff(rgb,standalone);
      else standalone=rgb;
    }
    for (const v of variants) {
      fixtures.set('/cards',['text/html','<!doctype html><link rel="stylesheet" href="/fonts/ahem.css"><style>'+
        'body{margin:0}.grid{display:inline-grid;position:relative;vertical-align:top;grid-template-rows:repeat(3,60px);background:#eee;font:20px/1 Ahem}'+
        '.grid>div{box-sizing:border-box;height:60px;border:solid #173353;border-width:0 10px;writing-mode:vertical-rl;color:#e98419;text-orientation:'+v.orientation+'}'+
        'i{display:inline-block;width:0;height:4px;vertical-align:baseline}#oracle .grid{display:block;height:180px}'+
        '</style><main>'+markup(v,0,false)+'</main><aside hidden id="oracle"></aside>']);
      await page.goto(base+'/cards'); await ready();
      const states=[['auto',0],['wide',160],['narrow',128],['back',0]];
      const live=new Map();
      // Preserve the same grid and its layout state through both resizes.
      for(const [step,width] of states) {
        const id=v.id+'-'+step;
        await page.evaluate(width=>{document.querySelector('main .grid').style.width=width?width+'px':'auto';},width);
        live.set(id,await shot(id,192,180));
      }
      await page.evaluate(()=>{document.querySelector('main').remove(); document.querySelector('aside').hidden=false;});
      for(const [step,width] of states) {
        const id=v.id+'-'+step;
        await page.evaluate(html=>{document.querySelector('aside').innerHTML=html;},markup(v,width,true));
        const expected=await shot(id+'-static',192,180);
        const {boxes,baseline}=geometry(v,width);
        rows[id].diff=diff(live.get(id),expected);
        rows[id].baseline=baseline;
        rows[id].expected=boxes;
      }
    }
  } finally {await page.close();}
}
await new Promise(f=>server.listen(0,'127.0.0.1',f));
try {
  const base='http://127.0.0.1:'+server.address().port;
  for(const name of ['chromium','node','native']) {
    let host,browser;
    try {
      if(name==='chromium') {
        browser=await chromium.launch({executablePath:process.env.CHROMIUM});
        assert.match(browser.version(),/^159\.0\.8154\.6$/);
      } else {
        host=spawn(name==='node'?process.execPath:'out/ks-serve',[...(name==='node'?['host/ks-serve.mjs']:[]),'--port','0'],{stdio:['ignore','pipe','inherit']});
        const line=await createInterface({input:host.stdout})[Symbol.asyncIterator]().next();
        browser=await chromium.connectOverCDP(line.value.match(/ws:\/\/\S+/)[0]);
      }
      await measure(name,browser,base);
      console.log(name,result[name].wpt.diff,'reference pixels',Object.values(result[name]).filter(x=>x.diff===0).length,'static matches');
    } finally {await browser?.close();host?.kill();}
  }
} finally {
  server.close();
  await writeFile(join(out,'geometry.json'),JSON.stringify(result));
}

for(const [name,rows] of Object.entries(result)) {
  // The 40px line sets a shared central axis 20px from the right.
  for (const id of ['vertical-grid','horizontal-flex'])
    assert.deepEqual(rows[id].boxes,[[0,0,100,120],[70,0,20,60],[80,0,0,4],
      [60,60,40,60],[80,60,0,4]],name+' '+id);
  // Compare wrappers on the same renderer. The exact trim distance
  // between columns is a separate question from Grid alignment.
  assert.deepEqual(rows['columns-block'].boxes.slice(2).map(box=>box[1]),[0,0,60,60]);
  assert.deepEqual(rows['columns-grid'].boxes,rows['columns-block'].boxes,name+' column markers');
  assert.equal(rows['columns-grid'].vsBlock,0,name+' column crop');
  for(const [id,sample] of Object.entries(rows)) {
    if(!sample.expected) continue;
    assert.deepEqual(rows[id+'-static'].boxes,sample.expected,name+' static '+id);
    if(name==='chromium') continue;
    assert.deepEqual(sample.boxes,sample.expected,name+' geometry '+id);
    assert.equal(sample.diff,0,name+' crop '+id);
  }
}
