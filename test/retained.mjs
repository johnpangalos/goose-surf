// Exercise invalidation with the same page and the same transform group.
// A transparent child forces ordinary multi-item painting for the reference.
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { crc32, inflateSync } from 'node:zlib';
import { colors } from '../tools/reference-png.mjs';
import { Engine } from '../host/engine.mjs';

// A baseline engine must load the web bindings from its own revision.
const assetsFor = engine => engine === process.env.BASE_ENGINE && process.env.BASE_ASSETS || 'out/assets';

// A tile boundary can change compression without changing any samples.
// Hash the header and the full set of losslessly decoded scanlines.
function frameDigest(data) {
  const png=Buffer.from(data,'base64');
  // Reused and freshly encoded bands must compose a valid PNG, including
  // the IDAT checksum. Inflating just the payload cannot catch a stale CRC.
  for (let at=8; at<png.length;) {
    const end=at+8+png.readUInt32BE(at);
    assert.equal(png.readUInt32BE(end),crc32(png.subarray(at+4,end)), 'PNG chunk checksum');
    at=end+4;
  }
  assert.equal(png.toString('ascii',37,41),'IDAT');
  const rgb=inflateSync(png.subarray(41,41+png.readUInt32BE(33)));
  assert.equal(rgb.length,(png.readUInt32BE(16)*3+1)*png.readUInt32BE(20));
  return createHash('sha256').update(png.subarray(16,29)).update(rgb).digest('hex');
}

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
    if (line.result?.data) images.push(frameDigest(line.result.data));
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
    if(line.result?.data) images.push(frameDigest(line.result.data));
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

// Compare live edits with a fresh cascade and box tree after each edit.
// Separate documents keep attribute selectors and explicit inheritance
// out of the ordinary case. Both can make a parent resize affect children.
function layoutChanges(engine, fresh, extra, edits) {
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
  for (const [i,edit] of edits.entries()) {
    commands.push({t:'cdp', id:2*i+1, method:'Runtime.evaluate', params:{returnByValue:true, expression:`(()=>{
      const main=document.querySelector('main');
      ${edit};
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
    if(line.result?.data) results.push(frameDigest(line.result.data));
  }
  assert.equal(results.length,edits.length*2);
  return results;
}
const widths = [300,340,380,212,168,112,74,164,258,340].map(w => `main.style.width='${w}px'`);
for(const css of ['', 'main[style*="380"] b{font-size:24px;color:blue}', '.plain{width:inherit}']) {
  const result=layoutChanges('out/ks-engine',false,css,widths);
  assert.ok(result[12][0]>result[0][0]);
  assert.deepEqual(result,layoutChanges('out/ks-engine',true,css,widths));
  if(process.env.BASE_ENGINE) assert.deepEqual(result,layoutChanges(process.env.BASE_ENGINE,false,css,widths));
}
console.log('30 resized frames and element rectangles match fresh layout');

const textEdits = [
  '',
  "main.querySelector('b').textContent='Wrap these words across two or more lines'",
  "main.querySelector('.auto span').firstChild.data='A wider name than the original'",
  "main.querySelector('.center b').textContent='a much longer centered label'",
  "main.querySelector('.rtl b').firstChild.data='مرحبا بالعالم'",
  "main.querySelector('b').firstChild.data='x'",
  "main.querySelector('.auto span').textContent=' '",
  "main.querySelector('.relative b').textContent=''",
  "main.querySelector('.relative b').textContent='restored'",
  "main.querySelector('.long b').textContent='X'.repeat(75)",
];
const edited=layoutChanges('out/ks-engine',false,'',textEdits);
assert.ok(edited[2][0]>edited[0][0]);
assert.deepEqual(edited,layoutChanges('out/ks-engine',true,'',textEdits));
console.log('10 text edits and element rectangles match fresh layout');

function captureFrames(engine, commands, inspect) {
  const lines=execFileSync(engine,[assetsFor(engine)],{env:{},input:commands.map(x=>JSON.stringify(x)).join('\n')+'\n',
    timeout:30000,maxBuffer:16000000,encoding:'utf8'}).trim().split('\n').map(x=>JSON.parse(x));
  const images=[], modes=[], rasters=[];
  for(const line of lines){
    assert(!line.error && !line.result?.exceptionDetails && line.event!=='Runtime.exceptionThrown',JSON.stringify(line).slice(0,200));
    if(line.raster) {
      modes.push(line.partial);
      rasters.push(line);
    }
    if(!line.result?.data)continue;
    inspect?.(line.result.data,images.length);
    images.push(frameDigest(line.result.data));
  }
  return {images, modes, rasters};
}

// Some transformed layers stand still while others move across them.
// The forced variant invalidates the whole scene without changing it.
function partial(engine, fresh, scale) {
  const commands = [{t:'commit',url:'https://fixture.invalid/',metrics:{width:536,height:418,deviceScaleFactor:scale},
    html:`<!doctype html><style>
      body{margin:0;height:850px;background:#ffe}
      div{position:absolute;background:teal;border-radius:20%;width:112px;height:68px}
      div:nth-child(even){background:orange}span{font:18px Arial;color:white}
    </style><body><script>
      window.moves=Array.from({length:12},(_,i)=>{
        const el=document.body.appendChild(document.createElement('div'));
        el.style.top=12+98*Math.floor(i/3)+'px';
        el.style.left=65+106*(i%3)+'px';
        if(i!==5) el.innerHTML='<span>frame '+i+'</span>';
        const a=el.animate({transform:['translate(0px,0px) rotate(0deg)','translate(30px,40px) rotate(180deg)'],
          opacity:[.3,1]},2000);
        a.pause();a.currentTime=i*81;return a;
      });
    </script>`}];
  const steps=[
    '', 'moves[0].currentTime=420', 'moves[0].currentTime=1320', '',
    'moves[4].currentTime=1410', 'moves[5].currentTime=800', 'moves[11].currentTime=1530',
    'moves[1].effect.target.textContent="replacement"', 'moves[0].currentTime=810',
    'scrollTo(0,81)', 'moves[4].currentTime=615', 'scrollTo(0,0)',
    'moves[2].effect.target.style.clipPath="inset(5px)"', 'moves[2].currentTime=1700',
    'moves[2].effect.target.style.clipPath=""', 'moves[2].currentTime=1200',
    'const canvas=document.createElement("canvas");canvas.toDataURL()', 'moves[0].currentTime=400',
    'moves[0].currentTime=20', 'moves[0].currentTime=420',
    'moves[0].currentTime=870;moves[11].currentTime=1910',
    'moves[1].currentTime=1480;moves[2].currentTime=760;moves[0].currentTime=660',
    'moves[2].currentTime=1210;moves[4].currentTime=1210;moves[6].currentTime=1210',
    'moves.forEach((v,i)=>v.currentTime=1480-i*112)'
  ];
  for (const [i,change] of steps.entries()) {
    commands.push({t:'cdp',id:i*2+1,method:'Runtime.evaluate',params:{expression:
      '(()=>{'+change+';'+(fresh?'document.documentElement.toggleAttribute("data-force");':'')+'})()'}});
    const clip=i===17 || i===18 ? {x:9,y:11,width:488,height:390,scale:.9}:undefined;
    commands.push({t:'cdp',id:i*2+2,method:'Page.captureScreenshot',params:{format:'png',clip}});
  }
  const {images}=captureFrames(engine, commands);
  assert.equal(images.length,steps.length);
  assert.equal(images[2],images[3]);
  assert.ok(new Set(images).size>=15);
  return images;
}
for(const scale of [1,1.25,2]){
  const live=partial('out/ks-engine',false,scale);
  assert.deepEqual(live,partial('out/ks-engine',true,scale));
  if(process.env.BASE_ENGINE) assert.deepEqual(live,partial(process.env.BASE_ENGINE,false,scale));
}
console.log('72 frames match full redraws through overlaps, scrolling, clips and device scales');

// The glyphs start on a band boundary. Move, recolor and replace them,
// then switch between direct PNG output and ordinary full-frame effects.
function textBands(engine, scale, fresh) {
  const commands = [{t:'commit', url:'https://fixture.invalid/',
    metrics:{width:640,height:480,deviceScaleFactor:scale},
    html:`<!doctype html><style>
      body {margin:0;background:#eef0f6;height:890px;font:18px/23px Arial}
      main {margin:36.5px 0 0 -3px;width:430.5px;background:#d9dadb}
      div {height:29px} div:nth-child(even){background:teal;color:white}
      #clip {width:87px;height:13px;overflow:hidden}
    </style><main>${Array.from({length:18},(_,i)=>'<div>Row '+i+' – To <b>move</b> Agj</div>').join('')}</main>
    <script>const rows=document.querySelector('main').children, row=rows[5];</script>`}];
  const steps = [
    '', '', 'row.style.color="red"', 'row.firstChild.data="bbb"',
    'row.style.backgroundColor="plum"', 'row.id="clip"',
    'row.removeAttribute("id")', 'row.style.borderRadius="20px"', 'row.style.borderRadius=""',
    'row.style.textShadow="2px 3px 4px blue"', 'row.style.textShadow=""',
    'row.style.opacity=".4"', 'row.style.opacity=""',
    'row.style.border="1px solid red"', 'row.style.border=""',
    'row.style.backgroundImage="linear-gradient(red,green)"','row.style.backgroundImage=""',
    'scrollTo(0,39)', 'document.body.style.background="white"',
    'document.createElement("canvas").toDataURL()', 'row.textContent="Last"',
    'rows[0].remove()', 'row.style.transform="translate(21px)"', 'row.style.transform=""'
  ];
  for (const [i,change] of steps.entries()) {
    commands.push({t:'cdp', id:2*i+1, method:'Runtime.evaluate', params:{expression:'void 0;'+change}});
    const clip = i===20 || i===21 ? {x:9.25,y:13.5,width:588,height:390,scale:.9} : undefined;
    commands.push({t:'cdp', id:2*i+2,method:'Page.captureScreenshot',
      params:{format:'png',clip,skipPartial:fresh,reportRaster:true}});
  }
  const {images,modes}=captureFrames(engine, commands);
  assert.equal(images.length,steps.length);
  assert.equal(images[0],images[1]);
  assert.ok(new Set(images).size>=12);
  if (!fresh) {
    assert.equal(modes[1],true);
    assert.equal(modes[2],true);
    // Replacing a label with fewer glyphs keeps later text bands intact.
    assert.equal(modes[3],true);
    assert.equal(modes[7],false);
  }
  return images;
}
for(const scale of [1,1.25,2]){
  const live=textBands('out/ks-engine',scale,false);
  assert.deepEqual(live,textBands('out/ks-engine',scale,true));
  if(process.env.BASE_ENGINE) assert.deepEqual(live,textBands(process.env.BASE_ENGINE,scale,true));
}
console.log('72 PNG frames match full redraws across text, clipping, effects and scaling');

// Track writes to the same bitmap between captures, including sources
// which are clipped, scaled, moved and replaced while other pixels stay put.
function canvasBands(engine, scale, fresh) {
  const commands = [{t:'commit', url:'https://fixture.invalid/',
    metrics:{width:640,height:480,deviceScaleFactor:scale},
    html:`<!doctype html><style>
      body{margin:0;background:#33475a;color:white;font:16px Arial}
      canvas{position:absolute;left:2px;top:17px}
      #box{overflow:hidden;position:absolute;left:78px;top:60px;width:387px;height:316px}
    </style>
    <div>Before the canvas</div><div id=box><canvas width=425 height=350></canvas></div>
    <script>
      const surface=document.querySelector('canvas'), ctx=surface.getContext('2d');
      ctx.fillStyle='#ffbe56'; ctx.fillRect(0,0,410,330);
      const put=(x,y)=>{const a=ctx.createImageData(7,11);
        for(let i=0;i<a.data.length;i+=4){a.data[i]=250;a.data[i+1]=60;a.data[i+3]=160}
        ctx.putImageData(a,x,y);};
    </script>`}];
  const steps = [
    '', '', 'ctx.clearRect(8,19,251,8)', 'put(13,17)', 'put(225,45)',
    'ctx.fillStyle="rgba(23,109,245,.62)";ctx.fillRect(9,115,157,41)',
    'surface.style.width="270px"', 'put(105,100)', 'surface.style.height="435px"',
    'ctx.clearRect(0,57,410,1)', 'surface.style.left="-40px"', 'surface.style.top="-20px"',
    'surface.style.objectFit="contain"', 'put(107,305)', 'surface.toDataURL()',
    'surface.width=surface.width', 'ctx.fillRect(0,0,100,100)',
    'surface.width=203; surface.height=109; ctx.fillRect(29,32,25,61)',
    'surface.style.borderRadius="20px"', 'put(130,20)', 'surface.style.borderRadius=""',
    'surface.width=555;ctx.fillStyle="pink";ctx.fillRect(92,0,30,87)',
    'ctx.globalCompositeOperation="copy";ctx.fillRect(25,11,45,56)', 'surface.remove()'
  ];
  for (const [i,change] of steps.entries()) {
    commands.push({t:'cdp', id:2*i+1, method:'Runtime.evaluate', params:{expression:'void 0;'+change+';void 0'}});
    commands.push({t:'cdp', id:2*i+2,method:'Page.captureScreenshot',
      params:{format:'png',skipPartial:fresh,reportRaster:true}});
  }
  const {images,modes}=captureFrames(engine, commands);
  assert.equal(images.length,steps.length);
  assert.equal(images[0],images[1]);
  assert.ok(new Set(images).size>=14);
  if (!fresh) {
    assert.equal(modes[1],true);
    assert.equal(modes[2],true);
    assert.equal(modes[18],false);
  }
  return images;
}
for(const scale of [1,1.25,2]){
  const live=canvasBands('out/ks-engine',scale,false);
  assert.deepEqual(live,canvasBands('out/ks-engine',scale,true));
  if(process.env.BASE_ENGINE) assert.deepEqual(live,canvasBands(process.env.BASE_ENGINE,scale,true));
}
console.log('72 canvas frames match full redraws after partial updates, scaling and resizing');

// A static transform and opacity group sits inside an animated card.
// Both canvases can change without altering any CSS or layout. Compare
// with rebuilding every layer, even when partial presentation is disabled.
function nestedCards(engine, fresh, scale, filter='contrast(.9) saturate(.8)', effect='') {
  const commands=[{t:'commit',url:'https://fixture.invalid/',
    metrics:{width:520,height:398,deviceScaleFactor:scale},
    html:`<!doctype html><style>
      body{margin:0;background:#112139}
      article{position:absolute;left:62px;top:80px;width:144px;height:96px;background:teal;border-radius:22%}
      article+article{left:184px;top:128px;background:#a12}
      strong{position:absolute;left:14px;top:3px;transform:rotate(-7deg);color:white;opacity:.73;
        font:16px Arial;filter:${filter};${effect}}
      canvas{position:absolute;top:30px;left:15px}canvas+canvas{top:57px;left:42px}
    </style>
    <article><strong>Chart</strong><canvas width=70 height=23></canvas><canvas width=65 height=21></canvas></article>
    <article><strong>Overlap</strong></article>
    <script>
      const layers=Array.from(document.querySelectorAll('article'),(card,i)=>{
        const a=card.animate({transform:['translateX(-22px) rotate(0deg)','translateX(40px) rotate(245deg)'],
          opacity:[.5,1]},2000);
        a.pause();a.currentTime=184+640*i;return a;
      });
      const [a,b]=Array.from(document.querySelectorAll('canvas'),c=>c.getContext('2d'));
      function fill(ctx,color){ctx.fillStyle=color;ctx.fillRect(0,0,70,23)}
      fill(a,'orange');fill(b,'pink');
    </script>`}];
  const steps=[
    '', '', 'fill(a,"red")', 'fill(b,"lime")', 'a.clearRect(12,1,29,18)',
    'layers[1].currentTime=1460', 'layers[0].currentTime=610', 'fill(b,"purple")',
    'a.putImageData(b.getImageData(0,0,30,17),30,4)', 'b.canvas.width=23', 'fill(b,"white")',
    'layers[1].currentTime=170', 'a.clearRect(0,0,70,23)', 'layers[0].currentTime=480',
    'const child=document.querySelector("strong").animate({transform:["rotate(0)","rotate(48deg)"]},1000);child.pause();child.currentTime=100',
    'child.currentTime=820'
  ];
  for (const [i,change] of steps.entries()) {
    commands.push({t:'cdp',id:2*i+1,method:'Runtime.evaluate',params:{expression:
      change+';'+(fresh?'document.documentElement.toggleAttribute("data-force");':'')+'void 0'}});
    commands.push({t:'cdp',id:2*i+2,method:'Page.captureScreenshot',
      params:{format:'png',skipPartial:fresh,reportRaster:true}});
  }
  const {images,modes}=captureFrames(engine,commands);
  assert.equal(images.length,steps.length);
  assert.equal(images[0],images[1]);
  assert.notEqual(images[1],images[2]);
  assert.notEqual(images[2],images[3]);
  assert.notEqual(images.at(-2),images.at(-1));
  if(!fresh && engine==='out/ks-engine') {
    assert.equal(modes[2],true);
    assert.equal(modes[3],true);
    assert.equal(modes.at(-1),true);
  }
  return images;
}
for(const scale of [1,1.25,2]){
  const live=nestedCards('out/ks-engine',false,scale);
  assert.deepEqual(live,nestedCards('out/ks-engine',true,scale));
  // The old filter padding moved samples at fractional device scales.
  if(Number.isInteger(scale) && process.env.BASE_ENGINE)
    assert.deepEqual(live,nestedCards(process.env.BASE_ENGINE,false,scale));
}
console.log('48 nested frames match full redraws across canvas writes and independent animations');
for (const scale of [1.25,1.5]) {
  const plain=nestedCards('out/ks-engine',true,scale,'none');
  assert.deepEqual(nestedCards('out/ks-engine',false,scale,'saturate(1)'),plain);
}
console.log('32 fractional-scale frames keep their pixels under a neutral filter');

// Compare bilinear sampling around one-pixel details, near-flat transforms
// and reflected edges. The reference paints a fresh layer, including a
// transparent child on the solid element, without animation caches.
function projectedEdges(engine, reference, scale) {
  const transforms = [
    'rotate(0deg)', 'rotate(45deg)', 'rotate(90deg)', 'rotate(89.999deg)',
    'scale(-1,1)', 'scale(.02,1.3)', 'scale(1.7,-.04)', 'scale(1.6,.65)',
    'matrix(1,.125,.5,1,1,2)', 'matrix(1,-.5,-.4,1,-1,3)', 'scale(.35,.25)',
    'translate(-11.25px,1.5px)', 'rotate(181deg)', 'rotate(270deg)',
    'rotate(-.001deg)', 'rotate(0deg)'
  ];
  const cmds = [{t:'commit',url:'https://fixture.invalid/',
    metrics:{width:260,height:175,deviceScaleFactor:scale},
    html:`<!doctype html><style>
      body{margin:0;background:#f0ecdd}
      div{position:absolute;left:46.5px;top:31.5px;width:144px;height:85px;
          opacity:.53;background:teal;border-radius:20%}
      div+div{left:100px;top:55px;width:95px;height:68px;background:orange}
      i{display:block;width:1px;height:42px;background:#584894;margin:3px 0 0 22px}
      b{display:block;background:transparent;height:7px}
    </style>
    <div>${reference?'<b></b>':''}</div><div><i></i></div>
    <script>
      const nodes=Array.from(document.querySelectorAll('div'));
      const maps=${JSON.stringify(transforms)};
      function set(i){
        for (const n of nodes) {
          if (${reference}) n.style.transform=maps[i];
          else {
            if(n.a) n.a.cancel();
            n.a=n.animate([{transform:maps[i]},{transform:maps[i]}],1000);
            n.a.pause();
            n.a.currentTime=125;
          }
        }
      }
    </script>`}];
  for (let i=0;i<transforms.length;i++) {
    cmds.push({t:'cdp',id:i*2+1,method:'Runtime.evaluate',params:{expression:'set('+i+')'}});
    cmds.push({t:'cdp',id:i*2+2,method:'Page.captureScreenshot',
      params:{format:'png',skipPartial:reference}});
  }
  const {images}=captureFrames(engine,cmds);
  assert.equal(images.length,transforms.length);
  assert.ok(new Set(images).size>=12);
  assert.equal(images[0],images.at(-1));
  return images;
}
for (const scale of [1,1.25,2]) {
  const images=projectedEdges('out/ks-engine',false,scale);
  assert.deepEqual(images,projectedEdges('out/ks-engine',true,scale));
  if (process.env.BASE_ENGINE)
    assert.deepEqual(images,projectedEdges(process.env.BASE_ENGINE,false,scale));
}
console.log('48 projections match static redraws with reflected, thin and rotated edges');

// A change below the opacity group must refresh the affected layer.
// Each effect must visibly alter the first frame and remain correct
// when the chart updates and the caption animates independently.
for (const scale of [1,1.25,2]) {
  const effects = [
    ['','mask-image:linear-gradient(to right,#0003,black 70%)'],
    ['transform:none;','backdrop-filter:invert(.8) blur(1px)'],
  ];
  for (const [prefix,effect] of effects) {
    const plain=nestedCards('out/ks-engine',true,scale,'none',prefix);
    const live=nestedCards('out/ks-engine',false,scale,'none',prefix+effect);
    assert.notEqual(live[0],plain[0]);
    assert.deepEqual(live,nestedCards('out/ks-engine',true,scale,'none',prefix+effect));
  }
}
console.log('96 frames match full redraws under gradient masks and isolated backdrop filters');


// A transformed canvas can have an opaque interior and translucent edges.
// The backdrop must still show through those edges. Separately, moving
// pixels behind a stationary blurred backdrop can change adjacent tiles.
function compositedFrames(engine, scale, fresh, profile = false, effect = 'combined', canvas = 'transform') {
  assert(['transform','axis','unchanged','tiny','twice','moved','resized','letterboxed'].includes(canvas));
  const styles = {
    combined:'backdrop-filter:blur(3px) contrast(160%);mix-blend-mode:screen;',
    backdrop:'backdrop-filter:blur(3px) contrast(160%);',
    blend:'mix-blend-mode:screen;',
    flat:'',
  };
  assert(Object.hasOwn(styles,effect));
  const commands = [{t:'commit', url:'https://fixture.invalid/',
    metrics:{width:519,height:307,deviceScaleFactor:scale},
    html:`<!doctype html><style>
      body{margin:0;background:#f6eeef}
      div,aside,b,canvas{position:absolute}
      div{left:10px;top:15px;width:255px;height:230px;background:linear-gradient(32deg,#639,#eb5)}
      canvas{left:18px;top:16px;${canvas === 'axis' ? '' : 'transform:translate(.25px,0) scale(.99)'};${canvas === 'letterboxed' ? 'width:242px;height:220px;object-fit:contain;object-position:bottom right' : ''}}
      b{top:43px;left:2px;width:62px;height:53px;border-radius:33%;background:#c72799}
      aside{left:104px;top:45px;width:110px;height:84px;border-radius:26px;
            ${styles[effect]}background:#0876}
    </style>
    <div></div><canvas width="242" height="180"></canvas><b></b><aside></aside>
    <script>
      const canvas=document.querySelector('canvas'), ctx=canvas.getContext('2d');
      ctx.fillStyle='#336688';
      ctx.fillRect(0,0,180,156);
      ctx.clearRect(120,9,20,60);
      ctx.fillStyle='#88ee';
      ctx.fillRect(112,38,120,56);
      const moving=document.querySelector('b').animate({
        transform:['translate(0px,0px) rotate(7deg)','translate(420px,40px) rotate(7deg)']},1000);
      moving.pause();
    </script>`}];
  const positions = [0,70,130,177,240,240,390,410,820,830,830,850,14,66,1000,0];
  const edits = {
    5:canvas === 'unchanged' ? '' : canvas === 'tiny' ? 'ctx.clearRect(145,25,1,1);'
      : canvas === 'letterboxed' ? 'ctx.fillStyle="#ff2060";ctx.fillRect(28,85,18,14);'
      : canvas === 'twice' ? 'ctx.clearRect(145,25,1,1);ctx.clearRect(154,133,1,1);'
      : canvas === 'moved' ? 'ctx.clearRect(145,25,1,1);canvas.style.transform="translate(22px,6px) scale(.99)";'
      : canvas === 'resized' ? 'canvas.width=239;ctx.fillStyle="#336688";ctx.fillRect(0,0,180,156);'
      : 'ctx.clearRect(130,20,36,49);',
  };
  if (effect === 'combined') {
    edits[10] = 'document.querySelector("aside").style.backdropFilter="blur(1.5px)";';
  }
  if (profile && effect === 'combined') {
    positions.push(610, 160, 0);
    edits[16] = 'document.querySelector("aside").style.backdropFilter="none";';
    edits[18] = 'document.querySelector("aside").style.backdropFilter="blur(3px) contrast(160%)";';
  }
  for (const [i,t] of positions.entries()) {
    commands.push({t:'cdp', id:2*i+1, method:'Runtime.evaluate', params:{expression:
      'moving.currentTime='+t+';'+(edits[i]||'')+
      (fresh?'document.documentElement.toggleAttribute("data-force");':'')}});
    commands.push({t:'cdp', id:2*i+2, method:'Page.captureScreenshot',
      params:{format:'png',skipPartial:fresh,reportRaster:true,
        ...(profile ? {profileCast:true,profileRepaint:true,castViewport:{}} : {})}});
  }
  const {images,modes,rasters}=captureFrames(engine,commands);
  assert.equal(images.length,positions.length);
  assert.ok(new Set(images).size >= (effect === 'combined' ? 14 : 8), effect + ' must animate');
  if (!fresh && effect === 'combined') assert(modes.filter(Boolean).length>=8, 'expected partial redraws under group effects');
  if (profile) {
    assert.equal(rasters.length,positions.length);
    assert(rasters.every(r => Number.isInteger(r.paintTicks) && r.paintTicks >= 0
      && Number.isInteger(r.encodeTicks) && r.encodeTicks >= 0));
    const data = rasters.map((r,i) => ({
      index:i, time:positions[i], partial:r.partial, paintPartial:r.paintPartial,
      paintMs:r.paintTicks/10, encodeMs:r.encodeTicks/10,
      damageBoundsPixels:r.damageBoundsPixels, viewportPixels:r.viewportPixels,
      rasterPayloadBytes:r.rasterPayloadBytes, pngSavedBytes:r.pngSavedBytes,
      // Older opt-in A/B baselines do not publish canvas stage counters.
      ...(r.canvasParts ? {canvasScratchMs:r.canvasParts[0]/10, canvasScratchPixels:r.canvasParts[1],
        canvasStoreMs:r.canvasParts[2]/10, canvasStorePixels:r.canvasParts[3],
        canvasProjectMs:r.canvasParts[4]/10, canvasProjectBoundsPixels:r.canvasParts[5]} : {}),
    }));
    assert(data.some(row => row.paintMs > 0) && data.some(row => row.encodeMs > 0));
    assert(data.every(r => typeof r.paintPartial === 'boolean' &&
      ['damageBoundsPixels','viewportPixels','rasterPayloadBytes','pngSavedBytes'].every(k => Number.isInteger(r[k]) && r[k] >= 0)
      && r.viewportPixels > 0 && r.damageBoundsPixels <= r.viewportPixels));
    if (engine === 'out/ks-engine') {
      assert(rasters.every(r => r.canvasParts?.length === 6 &&
        r.canvasParts.every(v => Number.isInteger(v) && v >= 0)));
    }
    if (fresh) assert(data.every(r => !r.paintPartial && r.damageBoundsPixels === r.viewportPixels));
    else if (effect === 'combined') assert(data.some(r => r.paintPartial && r.damageBoundsPixels < r.viewportPixels));
    if (!fresh && effect === 'flat' && engine === 'out/ks-engine') {
      const edit = data[5];
      if (canvas === 'tiny') {
        assert(edit.paintPartial && edit.damageBoundsPixels < edit.viewportPixels / 8,
          'a single pixel edit should not invalidate the entire transformed canvas');
      }
      if (['twice','moved','resized','letterboxed'].includes(canvas)) assert(edit.damageBoundsPixels >= edit.viewportPixels / 8,
        canvas + ': changes outside a single localized write must keep conservative repaint bounds');
    }
    const lane = engine === process.env.BASE_ENGINE ? 'baseline' : 'goose';
    console.log(JSON.stringify({profile:'composited-repaint',lane,effect,canvas,scale,fresh,data}));
  }
  return images;
}
for (const scale of [1,1.25,1.5]) {
  const full=compositedFrames('out/ks-engine',scale,true);
  assert.deepEqual(compositedFrames('out/ks-engine',scale,false),full);
}
console.log('48 moving frames match full redraws across translucent canvases and overlapping effects');

// Pair the ordinary and transformed image paths with the exact predecessor.
function scaledImageReplay(engine, dpr) {
  const layouts = [
    [9,7,'auto','0','none'], [23,17,'auto','0','none'],
    [23,7,'auto','0','none'], [9,17,'auto','0','none'],
    [23,5,'auto','0','none'], [23,17,'pixelated','0','none'],
    [23,17,'auto','5px','rotate(13deg)'], [23,17,'auto','0','scale(.91)'],
    [23,17,'auto','0','translate(.25px,.5px)']
  ];
  const cmds = [{t:'commit',url:'https://fixture.invalid/',
    metrics:{width:54,height:39,deviceScaleFactor:dpr},
    html:`<!doctype html><style>
      html{background:linear-gradient(37deg,#173861,#efbf21)}body{margin:0}
      canvas{position:absolute;left:8px;top:7px;opacity:.81}
    </style><canvas width=9 height=7></canvas><script>
      const c=document.querySelector('canvas'),x=c.getContext('2d'),im=x.createImageData(9,7);
      const alpha=[0,12,127,254,255];
      for(let i=0;i<63;i++) im.data.set([(i*79)%256,(i*131)%256,(i*5)%256,alpha[(i*3)%5]],i*4);
      x.putImageData(im,0,0);
      function layout(w,h,rendering,radius,transform){
        c.style.cssText='width:'+w+'px;height:'+h+'px;image-rendering:'+rendering+
          ';border-radius:'+radius+';transform:'+transform;
      }
    </script>`}];
  for (const [i,args] of layouts.entries()) {
    cmds.push({t:'cdp',id:i*2+1,method:'Runtime.evaluate',params:{expression:'layout(...'+JSON.stringify(args)+')'}});
    cmds.push({t:'cdp',id:i*2+2,method:'Page.captureScreenshot',params:{format:'png',skipPartial:true}});
  }
  const {images}=captureFrames(engine,cmds);
  assert.equal(images.length,layouts.length);
  assert(new Set(images).size>=6,'scaling and sampling controls must produce visibly distinct frames');
  return images;
}

for (const dpr of [1,1.25,1.5]) {
  const frames = scaledImageReplay('out/ks-engine',dpr);
  if (process.env.BASE_ENGINE) {
    assert.deepEqual(frames,scaledImageReplay(process.env.BASE_ENGINE,dpr),'scaled image pixel change at device scale '+dpr);
  }
}
if (process.env.BASE_ENGINE) console.log('27 scaled-image captures match the exact pre-sampler build');

// Revisit the same scene after changing what a panel samples. Always
// compare with a separate forced pass. Track actual paint, since the PNG
// encoder can still choose to replace every compressed band.
function checkPanels(name, metrics, html, sequence, inspect) {
  function capture(engine, full) {
    const commands = [{t:'commit',url:'https://fixture.invalid/',html,metrics}];
    const cdp = (method,params) => commands.push({t:'cdp',id:commands.length,method,params});
    for (const step of sequence) {
      if (typeof step !== 'string') {
        cdp(step.method,step.params);
        continue;
      }
      cdp('Runtime.evaluate',{expression:step+(full?';document.documentElement.toggleAttribute("data-force")':'')});
      cdp('Page.captureScreenshot',{format:'png',skipPartial:full,reportRaster:true,
        profileCast:true,profileRepaint:true,castViewport:{}});
    }
    const result = captureFrames(engine,commands,full ? inspect : undefined);
    assert.equal(result.images.length,sequence.filter(s=>typeof s==='string').length,name);
    assert.equal(result.rasters.length,result.images.length,name);
    if (full) assert(result.rasters.every(r=>!r.paintPartial && r.damageBoundsPixels===r.viewportPixels),name);
    return result;
  }
  const reference = capture('out/ks-engine',true);
  const live = capture('out/ks-engine',false);
  assert.deepEqual(live.images,reference.images,name);
  if (process.env.BASE_ENGINE) assert.deepEqual(capture(process.env.BASE_ENGINE,false).images,reference.images,name);
  return live;
}

// A top-level navigation replaces the process through the host's commit
// queue. A second raw commit on the old process cannot test that transition.
async function checkPanelNavigation(program,metrics,html,expected) {
  const page = new Engine(program,assetsFor(program));
  const replacement = {url:'https://fixture.invalid/replaced',metrics,
    html:'<!doctype html><body id=replaced style="background:teal">'};
  const shot = () => page.call('Page.captureScreenshot',{format:'png'});
  try {
    page.commit({url:'https://fixture.invalid/',metrics,html});
    for (const [i,ms] of [0,300,600].entries()) {
      const evaluation = await page.call('Runtime.evaluate',{expression:'window.action.currentTime='+ms});
      assert(!evaluation.exceptionDetails);
      assert.equal(frameDigest((await shot()).data),expected[i]);
    }
    page.commit(replacement);
    const id = await page.call('Runtime.evaluate',{expression:'document.body.id'});
    assert.equal(id.result.value,'replaced');
    const next = await shot();
    const rgb = colors(Buffer.from(next.data,'base64'),metrics.width,metrics.height);
    assert.equal(rgb.readUIntBE(3*(112*metrics.width+256),3),0x008080);
    const fresh = captureFrames(program,[{t:'commit',...replacement},
      {t:'cdp',id:1,method:'Page.captureScreenshot',params:{format:'png',skipPartial:true}}]);
    assert.equal(frameDigest(next.data),fresh.images[0]);
  } finally { page.kill(); }
}

async function checkBackdropDependencies() {
  const html = `<!doctype html><style>body{margin:0;background:#124365}
    div,aside{position:absolute;width:138px;height:98px;border-radius:15px;top:42px}
    #low{left:32px;background:linear-gradient(70deg,#f36,#3c3);opacity:.72}
    #upper{left:70px;background:#83e;opacity:.68;mix-blend-mode:multiply;transform:rotate(6deg)}
    aside{left:108px;top:62px;width:96px;height:64px;background:#0876;backdrop-filter:blur(3px) contrast(160%)}
    </style><body><div id=low></div><div id=upper></div><aside></aside>
    <script>const topLayer=document.querySelector('#upper'),panel=document.querySelector('aside');
    const motion=document.querySelector('#low').animate({transform:['translateX(0px)','translateX(112px)']},
      {duration:1000,fill:'both'});motion.pause();</script>`;
  const edits = [
    'motion.currentTime=0','motion.currentTime=400','motion.currentTime=0',
    'document.body.style.background="#f6d582"','document.body.style.background="#124365"',
    'topLayer.style.mixBlendMode="normal"','topLayer.style.mixBlendMode="multiply"',
    'panel.style.backdropFilter="none"','panel.style.backdropFilter="blur(3px) contrast(160%)"',
    'motion.currentTime=700','motion.currentTime=0'
  ];
  for (const dpr of [1,1.25,1.5]) {
    const metrics = {width:320,height:192,deviceScaleFactor:dpr};
    const width = 320*dpr;
    let initial;
    const {images,rasters} = checkPanels('overlap '+dpr,metrics,html,edits,(data,i)=>{
      // Each edit must be visible specifically inside the overlap.
      const rgb = colors(Buffer.from(data,'base64'),width,192*dpr);
      if (!i) initial=rgb;
      if (i%2===0) return;
      for (let y=68*dpr;y<120*dpr;y++) {
        const left = 3*(y*width+112*dpr), right = 3*(y*width+160*dpr);
        if (!rgb.subarray(left,right).equals(initial.subarray(left,right))) return;
      }
      assert.fail('Invisible change under the panel: '+edits[i]);
    });
    assert(rasters[1].paintPartial && rasters[2].paintPartial);
    for (let i=2;i<images.length;i+=2) assert.equal(images[i],images[0],edits[i]);
  }

  // Move a narrow translucent strip behind the panel. Exercise two
  // 8192-pixel panels plus a third, one extra column, intersecting blur
  // bounds, non-opaque input, clipping and changes in both scale directions.
  const metrics = {width:512,height:224,deviceScaleFactor:1};
  const seek = ms => 'window.action.currentTime='+ms;
  for (const [name,left,w,h] of [
    ['three',[20,180,340],128,64],['wide',[20],129,64],['overlap',[20,76],128,64],
    ['alpha',[20],128,64],['clipped',[-8],128,64],['scale',[20],64,40]
  ]) {
    const scene = `<!doctype html><style>body{margin:0;background:#851}
      div,aside{position:absolute}div{left:0;top:48px;width:428px;height:10px;
      background:linear-gradient(90deg,#e43,#185,#679);opacity:.7}
      aside{top:32px;width:${w}px;height:${h}px;
      backdrop-filter:${name==='alpha'?'opacity(.5) blur(3px)':'blur(3px) contrast(160%)'};background:#0855}
    </style><body><div></div>${left.map(x=>'<aside style="left:'+x+'px"></aside>').join('')}
    <script>window.action=document.querySelector('div').animate(
      {transform:['translateX(1px)','translateX(45px)']},{duration:1000,fill:'both'});
      window.action.pause();</script>`;
    const sequence = [], scales = name==='scale'?[1,1.5,.75,1]:[1];
    for (const dpr of scales) {
      if (sequence.length) sequence.push({method:'Emulation.setDeviceMetricsOverride',params:{...metrics,deviceScaleFactor:dpr,mobile:false}});
      sequence.push(...[0,300,600,300].map(seek));
    }
    if (name==='three') {
      sequence.push({method:'Kitesurf.disposeRenderer',params:{}},...[0,300,600].map(seek));
    }
    const {images,rasters} = checkPanels(name,metrics,scene,sequence);
    for (const [i,dpr] of scales.entries()) {
      const k = i*4;
      assert.equal(rasters[k].viewportPixels,512*224*dpr*dpr);
      assert.notEqual(images[k+1],images[k+2]);
      assert.equal(images[k+1],images[k+3]);
      if (name==='three'||name==='scale') assert(rasters[k+2].paintPartial,name);
    }
    if (name==='three') {
      assert.deepEqual(images.slice(4,7),images.slice(0,3));
      await checkPanelNavigation('out/ks-engine',metrics,scene,images);
      if (process.env.BASE_ENGINE) await checkPanelNavigation(process.env.BASE_ENGINE,metrics,scene,images);
    }
  }
  console.log('Backdrop checks passed for 33 overlap frames and 40 strip, scale and reset frames');
}

if (process.env.PROFILE_COMPOSITED_REPAINT === '1') {
  await checkBackdropDependencies();
  const scale = 1.25;
  const engine = 'out/ks-engine';
  const original = compositedFrames(engine,scale,true);
  const full = compositedFrames(engine,scale,true,true);
  const partial = compositedFrames(engine,scale,false,true);
  assert.deepEqual(full.slice(0,original.length),original,'profiling must preserve reference pixels');
  assert.deepEqual(partial,full,'effect removal, reversal and restoration must match full redraw');
  console.log('19 profiled captures match full redraws including effect removal and reversal');
  if (process.env.BASE_ENGINE) {
    for (let trial = 0; trial < 5; trial++) {
      const first = trial % 2 ? engine : process.env.BASE_ENGINE;
      const second = trial % 2 ? process.env.BASE_ENGINE : engine;
      assert.deepEqual(compositedFrames(first,scale,false,true),full);
      assert.deepEqual(compositedFrames(second,scale,false,true),full);
    }
    console.log('Five paired retained runs match the same 19 full-redraw frames');
    for (const canvas of ['tiny','transform','twice']) {
      const expected = compositedFrames(engine,scale,true,true,'flat',canvas);
      for (let trial = 0; trial < 5; trial++) {
        const first = trial % 2 ? engine : process.env.BASE_ENGINE;
        const second = trial % 2 ? process.env.BASE_ENGINE : engine;
        assert.deepEqual(compositedFrames(first,scale,false,true,'flat',canvas),expected);
        assert.deepEqual(compositedFrames(second,scale,false,true,'flat',canvas),expected);
      }
      console.log('Five paired canvas trials match full redraw:',canvas);
    }
  }
  // Keep the sequence and geometry fixed while isolating the two
  // backdrop-dependent effects. Compare each lane to its own pixels,
  // not to a visually different fixture from another lane.
  for (const effect of ['blend','backdrop','flat']) {
    const before = compositedFrames(engine,scale,false,true,effect);
    const fresh = compositedFrames(engine,scale,true,true,effect);
    assert.deepEqual(before,fresh,effect + ': partial pixels differ from full redraw');
    console.log(fresh.length,'profiled',effect,'captures match full redraws');
  }
  // With the effect off, frame 5 keeps the same animation time as
  // frame 4. Change only the canvas mutation or projection to isolate
  // the spike from the animated sibling's movement.
  for (const canvas of ['axis','unchanged','tiny','twice','moved','resized','letterboxed']) {
    const retained = compositedFrames(engine,scale,false,true,'flat',canvas);
    const fresh = compositedFrames(engine,scale,true,true,'flat',canvas);
    assert.deepEqual(retained,fresh,canvas + ': partial pixels differ from full redraw');
    if (canvas === 'unchanged') assert.equal(fresh[5],fresh[4]);
    else assert.notEqual(fresh[5],fresh[4],canvas + ': canvas edit must change pixels');
  }
  for (const dpr of [1,1.5]) for (const canvas of ['tiny','twice','moved','resized','letterboxed']) {
    assert.deepEqual(compositedFrames(engine,dpr,false,true,'flat',canvas),
      compositedFrames(engine,dpr,true,true,'flat',canvas),canvas + ' at scale ' + dpr);
  }
}
