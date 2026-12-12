// Exercise invalidation with the same page and the same transform group.
// A transparent child forces ordinary multi-item painting for the reference.
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

// A baseline engine must load the web bindings from its own revision.
const assetsFor = engine => engine === process.env.BASE_ENGINE && process.env.BASE_ASSETS || 'out/assets';

const changes = [
  '', "box.style.transform='rotate(63deg)'",
  "box.style.transform='rotate(90deg)'",
  "box.style.transform='scale(-1.3, .81) rotate(-17deg)'",
  "box.style.transform='skewX(-38deg) rotate(71deg)'",
  "box.style.transform='matrix(.7,.3,-1,1.3,-30,-57)'",
  "box.style.transform='rotate(63deg)';box.style.opacity='.72'", "box.style.background='rgba(12,82,233,.5)'",
  "box.style.borderRadius='0 42% 15% 30%'",
  "box.style.width='103px';box.style.height='59px'",
  "wrap.style.overflow='hidden'", "wrap.style.borderRadius='15px'",
  "wrap.style.overflow='visible';box.style.border='2px solid teal'",
  "box.style.border='none';box.textContent='Hello'",
  "box.textContent='';box.style.background='linear-gradient(red,blue)'",
  "box.style.background='gold';box.style.transform='scale(1.25)'",
  "box.style.background='darkcyan';box.style.transform='rotate(-28deg)'"
];
// Revisit several cached shapes in a different paint order, then exceed
// the cache capacity. All the layers overlap, behind a changing clip.
for (let frame=0; frame<25; ++frame) {
  changes.push(`
    wrap.style.overflow=${frame%2 ? "'hidden'" : "'visible'"};
    box.style.opacity=String(${frame+5}/32);
    for(let i=0;i<6;i++) {
      let layer=wrap.children[i+1];
      if(!layer){layer=document.createElement('div');wrap.append(layer)}
      const k=(i+${frame})%6;
      layer.style.cssText='position:relative;top:'+(-58-i*44)+'px;left:'+k*4+'px;width:'+
        (50+k*3+${frame>16?frame:0})+'px;height:44px;background:rgb('+k*45+',20,100);border-radius:'+
        (k*6)+'%;opacity:.6;transform:rotate('+(${frame}+k*17)+'deg)';
    }`);
}
function series(engine, reference) {
  const commands = [{t:'commit', url:'https://fixture.invalid/', metrics:{width:280,height:200,deviceScaleFactor:1},
    html:'<!doctype html><style>#wrap{margin:55px;width:75px;height:53px}#box{width:93px;height:67px;background:teal;border-radius:20%;transform:rotate(12deg);opacity:.6}</style><div id=wrap><div id=box></div></div>'}];
  for (const [i, change] of changes.entries()) {
    const child = reference ? "for(const layer of wrap.children)if(!layer.firstChild)layer.append(document.createElement('div'));" : '';
    commands.push({t:'cdp', id:2*i+1, method:'Runtime.evaluate', params:{expression:
      '(()=>{const box=document.querySelector("#box"),wrap=box.parentNode;'+change+';'+child+'})()'}});
    commands.push({t:'cdp', id:2*i+2, method:'Page.captureScreenshot', params:{format:'png'}});
  }
  const lines=execFileSync(engine, [assetsFor(engine)], {env:{}, input:commands.map(x=>JSON.stringify(x)).join('\n')+'\n',
    timeout:15000,maxBuffer:6000000,encoding:'utf8'}).trim().split('\n').map(x=>JSON.parse(x));
  const images=[];
  for (const line of lines) {
    assert(!line.error && !line.result?.exceptionDetails, JSON.stringify(line.error ?? line.result?.exceptionDetails));
    if (line.result?.data) images.push(createHash('sha256').update(line.result.data).digest('hex'));
  }
  assert.equal(new Set(images).size, changes.length);
  return images;
}
const current=series('out/ks-engine',false);
assert.deepEqual(current,series('out/ks-engine',true));
if (process.env.BASE_ENGINE) assert.deepEqual(current,series(process.env.BASE_ENGINE,false));
console.log(current.length,'transformed frames match through changes to content, style, clip and size');

// Force a clean paint by toggling an inert attribute. The other run
// can use cached text and image layers across opacity and transform seeks.
function cards(engine, repaint, stationary = false) {
  const commands = [{t:'commit', url:'https://fixture.invalid/', metrics:{width:280,height:200,deviceScaleFactor:1},
    html:`<!doctype html><style>body{margin:0}section{margin:30px;width:152px;height:93px}
    div{width:128px;height:72px;background:#ffe082;font:18px Arial;border-radius:20px}
    img{width:30px;height:24px}#other{position:absolute;top:82px;left:77px;background:#328}</style>
    <section><div id=card><span>First</span><img></div><div id=other>Overlap</div></section>
    <script>
    const canvas=document.createElement('canvas'), ctx=canvas.getContext('2d');
    function image(color){ctx.fillStyle=color;ctx.fillRect(0,0,300,150);document.querySelector('img').src=canvas.toDataURL()}
    image('red');
    const moving=Array.from(document.querySelectorAll('div'),el=>{
      const a=el.animate({transform:['translateX(-20px) rotate(0deg)','translateX(65px) rotate(260deg)'],opacity:[.4,1]},2000);
      a.pause();return a;
    });
    </script>`}];
  const edits = new Map([
    [4,"document.querySelector('span').textContent='New'"],[7,"image('lime')"],
    [10,"document.querySelector('section').style.overflow='hidden'"],
    [13,"document.querySelector('section').style.borderRadius='26px'"],
    [16,"document.querySelector('span').animate({color:['red','white']},2000).pause()"],
    [19,"document.querySelector('div').style.width='155px'"]
  ]);
  for (let i=0; i<24; i++) {
    commands.push({t:'cdp', id:2*i+1, method:'Runtime.evaluate', params:{expression:
      (edits.get(i) || '') + ';' + (repaint ? 'document.body.title="'+i+'";' : '') +
      'document.getAnimations().forEach((a,j)=>a.currentTime='+
      (stationary ? 'j===1 ? 340 : ' : '') +i*70+'+25*j)'}});
    commands.push({t:'cdp', id:2*i+2, method:'Page.captureScreenshot', params:{format:'png'}});
  }
  const lines=execFileSync(engine,[assetsFor(engine)],{env:{},input:commands.map(x=>JSON.stringify(x)).join('\n')+'\n',
    timeout:20000,maxBuffer:6000000,encoding:'utf8'}).trim().split('\n').map(x=>JSON.parse(x));
  const images=[];
  for(const line of lines){
    assert(!line.error && !line.result?.exceptionDetails && line.event!=='Runtime.exceptionThrown',JSON.stringify(line).slice(0,250));
    if(line.result?.data) images.push(createHash('sha256').update(line.result.data).digest('hex'));
  }
  assert.equal(new Set(images).size,24);
  return images;
}
const cached=cards('out/ks-engine',false);
assert.deepEqual(cached,cards('out/ks-engine',true));
if(process.env.BASE_ENGINE) assert.deepEqual(cached,cards(process.env.BASE_ENGINE,false));
console.log(cached.length,'overlapping text and image frames match a fresh paint');

// The upper translucent layer stops while the lower card moves underneath.
// A cache must recheck the full backdrop before copying any finished rows.
const sparse = cards('out/ks-engine',false,true);
assert.deepEqual(sparse,cards('out/ks-engine',true,true));
if(process.env.BASE_ENGINE) assert.deepEqual(sparse,cards(process.env.BASE_ENGINE,false,true));
console.log(sparse.length,'partially moving frames match through changing overlaps');

// Compare live resizes with a fresh cascade and box tree after each edit.
// Separate documents keep attribute selectors and explicit inheritance
// out of the ordinary case. Both can make a parent resize affect children.
function resize(engine, fresh, extra) {
  const commands = [{t:'commit', url:'https://fixture.invalid/', metrics:{width:420,height:410,deviceScaleFactor:1},
    html:`<!doctype html><style>
      body{margin:0;font:14px/18px Arial} main{width:300px}
      div{background:#e8f4ff;margin:2px 3px;padding:1px 5px}
      span{display:inline-block;width:90px} b{color:#175}
      .relative span{width:55%} .indent{text-indent:8%} .center{text-align:center}
      .pad{padding-left:12%} .auto span{width:auto} .rtl{direction:rtl}
      .long{overflow-wrap:anywhere} .stretch span{max-width:45%}
      ${extra}</style><main>
      ${['plain','relative','indent','center','pad','auto','rtl','stretch','long'].map(c=>
        '<div class="'+c+'"><span>Name</span><b>'+(c==='long'?'longdescription':'details')+'</b> text</div>').join('')}
      </main>`}];
  const widths = [300,340,380,212,168,112,74,164,258,340];
  for (const [i,width] of widths.entries()) {
    commands.push({t:'cdp', id:2*i+1, method:'Runtime.evaluate', params:{returnByValue:true, expression:`(()=>{
      const main=document.querySelector('main');
      main.style.width='${width}px';
      ${fresh ? "document.documentElement.toggleAttribute('data-force')" : ''};
      const h=main.offsetHeight;
      return [h,...Array.from(main.querySelectorAll('*'), el=>{
        const r=el.getBoundingClientRect();
        return [r.x,r.y,r.width,r.height];
      })];
    })()`}});
    commands.push({t:'cdp',id:2*i+2,method:'Page.captureScreenshot',params:{format:'png'}});
  }
  const lines=execFileSync(engine,[assetsFor(engine)],{env:{},input:commands.map(x=>JSON.stringify(x)).join('\n')+'\n',
    timeout:15000,maxBuffer:6000000,encoding:'utf8'}).trim().split('\n').map(x=>JSON.parse(x));
  const results=[];
  for(const line of lines) {
    assert(!line.error && !line.result?.exceptionDetails && line.event!=='Runtime.exceptionThrown',JSON.stringify(line).slice(0,250));
    if(line.result?.result) results.push(line.result.result.value);
    if(line.result?.data) results.push(createHash('sha256').update(line.result.data).digest('hex'));
  }
  assert.equal(results.length,widths.length*2);
  assert.ok(results[12][0]>results[0][0]);
  return results;
}
for(const css of ['', 'main[style*="380"] b{font-size:24px;color:blue}', '.plain{width:inherit}']) {
  const result=resize('out/ks-engine',false,css);
  assert.deepEqual(result,resize('out/ks-engine',true,css));
  if(process.env.BASE_ENGINE) assert.deepEqual(result,resize(process.env.BASE_ENGINE,false,css));
}
console.log('30 resized frames and element rectangles match fresh layout');
