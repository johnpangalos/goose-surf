import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { colors } from './tools/reference-png.mjs';

// A closed fixture table fills the host's role. Navigation requests are only
// observed and compared to expected values; this test cannot load a URL.
const root = fileURLToPath(new URL('.', import.meta.url));
const assets = join(root, 'out/assets');
// Compare the actual rendered target position across alignment modes, including
// a signed margin, start clamping, and a zero-margin control.
const alignments = [
  ['start', '2em', 20], ['center', '2em', -5], ['end', '2em', -30],
  ['start', '-14px', -14], ['start', '900px', 172], ['start', '0px', 0]
];
const align = (block, margin) => `(() => {
  const target=document.getElementById('target');
  scrollTo(0,0);
  target.style.scrollMarginTop=${JSON.stringify(margin)};
  target.scrollIntoView({block:${JSON.stringify(block)}});
  return target.getBoundingClientRect().top;
})()`;

// A real overflow box with space before and after the target, so none
// of these requested alignments is limited by the scroll range.
const marginCase = (block, inline) => `(() => {
  const box=document.createElement('div');
  box.style.cssText='width:120px;height:80px;overflow:hidden';
  box.innerHTML='<div style="width:500px;height:500px;padding:140px"><div style="width:30px;height:20px;scroll-margin-top:12px;scroll-margin-right:18px;scroll-margin-bottom:16px;scroll-margin-left:10px">x</div></div>';
  document.body.appendChild(box);
  const target=box.firstElementChild.firstElementChild;
  target.scrollIntoView({block:${JSON.stringify(block)},inline:${JSON.stringify(inline)}});
  const a=target.getBoundingClientRect(), b=box.getBoundingClientRect();
  const pos=[a.left-b.left,a.top-b.top];
  box.remove();
  return pos;
})()`;
const marginCases = [['start','start',[10,12]], ['end','end',[72,44]], ['center','center',[41,28]]];

// Scroll-padding insets the scrollport; scroll-margin expands the target.
const paddingCase = (block, inline, padding) => `(() => {
  const box=document.createElement('div');
  box.style.cssText='width:120px;height:80px;overflow:hidden;border:3px solid black;'+${JSON.stringify(padding)};
  box.innerHTML='<div style="width:500px;height:500px;padding:140px"><div style="width:30px;height:20px;scroll-margin-top:12px;scroll-margin-right:18px;scroll-margin-bottom:16px;scroll-margin-left:10px"></div></div>';
  document.body.appendChild(box);
  const target=box.firstElementChild.firstElementChild;
  target.scrollIntoView({block:${JSON.stringify(block)},inline:${JSON.stringify(inline)}});
  const a=target.getBoundingClientRect(), b=box.getBoundingClientRect();
  const pos=[a.left-b.left-box.clientLeft,a.top-b.top-box.clientTop];
  box.remove();
  return pos;
})()`;
const paddingCases = [
  ['start','start','scroll-padding:8px 20px 16px 15px',[25,20]],
  ['end','end','scroll-padding:8px 20px 16px 15px',[52,28]],
  ['center','center','scroll-padding:8px 20px 16px 14px',[38,24]],
  ['start','start','scroll-padding:10% 20% 20% 25%',[40,20]],
  ['start','start','scroll-padding:calc(10% + 4px) 0 0 calc(25% - 3px)',[37,24]],
  ['start','start','scroll-padding:0;scroll-padding-block-start:5px;scroll-padding-inline-start:13px',[23,17]],
  ['start','start','scroll-padding:auto',[10,12]],
];
const viewportPadding = `(() => {
  const root=document.documentElement;
  root.style.scrollPaddingTop='20%';
  const t=document.getElementById('target');
  t.style.scrollMarginTop='2em';
  t.scrollIntoView();
  const top=t.getBoundingClientRect().top;
  root.style.scrollPaddingTop='';
  return top;
})()`;

// Two scrollports with ample room in both axes; pin the outside fixture
// to the viewport so the comparison isolates element scroll offsets.
const nestedScroll = (container, overflow, near) => `(() => {
  const box=document.createElement('div');
  box.style.cssText='position:fixed;left:0;top:0;width:90px;height:60px;overflow:hidden';
  box.innerHTML='<div style="width:430px;height:410px;padding:110px"><div style="width:110px;height:80px;overflow:${overflow}"><div style="width:220px;height:210px;padding:${near ? 0 : 90}px"><div style="width:15px;height:10px"></div></div></div></div>';
  document.body.appendChild(box);
  const inner=box.firstElementChild.firstElementChild, t=inner.firstElementChild.firstElementChild;
  const opts={block:'start',inline:'start'};
  if (${JSON.stringify(container)}!==null) opts.container=${JSON.stringify(container)};
  t.scrollIntoView(opts);
  const pos=[box.scrollLeft,box.scrollTop,inner.scrollLeft,inner.scrollTop];
  box.remove();
  return pos;
})()`;
const nestedCases = [
  ['nearest','hidden',false,[0,0,90,90]],
  ['all','hidden',false,[110,110,90,90]],
  [null,'hidden',false,[110,110,90,90]],
  ['nearest','hidden',true,[0,0,0,0]],
  ['nearest','clip',false,[200,200,0,0]],
];

const boxlessScroll = (display, detach) => `(() => {
  const box=document.createElement('div');
  box.style.cssText='position:fixed;left:25px;top:30px;width:90px;height:60px;overflow:hidden';
  box.innerHTML='<div style="width:430px;height:410px;padding:110px"><div style="display:${display};width:0;height:0"><span>child</span></div></div>';
  document.body.appendChild(box);
  const target=box.firstElementChild.firstElementChild;
  box.scrollTo(40,50);
  if (${detach}) target.remove();
  target.scrollIntoView({block:'start',inline:'start'});
  const pos=[box.scrollLeft,box.scrollTop];
  box.remove();
  return pos;
})()`;
const boxlessCases = [
  ['none',false,[40,50]],
  ['contents',false,[40,50]],
  ['block',true,[40,50]],
  ['block',false,[110,110]],
];

// Keep each case in the same trusted fixture document with enough space
// for the viewport to align to either candidate without clamping.
const fragmentCase = (hash, items) => `(() => {
  const box=document.createElement('div');
  box.style.cssText='position:absolute;left:0;top:0;width:90px;height:560px';
  const items=${JSON.stringify(items)};
  for(let i=0;i<items.length;i++){
    const [kind,value,y]=items[i], t=document.createElement(kind==='name'?'a':'div');
    t.setAttribute(kind,value);
    t.style.cssText='position:absolute;left:0;top:'+y+'px;width:20px;height:12px';
    box.appendChild(t);
  }
  document.body.appendChild(box);
  window.scrollTo(0,40);
  location.hash=${JSON.stringify(hash)};
  const pos=scrollY;
  box.remove();
  return pos;
})()`;
const fragmentCases = [
  ['%52aw',[['id','%52aw',110],['id','Raw',150]],110],
  ['%4eame',[['name','%4eame',112],['id','Name',155]],112],
  ['legacy',[['name','legacy',114],['id','legacy',157]],157],
  ['za%C5%BC%C3%B3%C5%82%C4%87',[['id','zażółć',173]],173],
  ['ToP',[],0],
  ['%74Op',[],0],
  ['TOP',[['id','TOP',181]],181],
  ['absent',[],40],
];

const historySetup = `(() => {
  window.historyEvents=[];
  addEventListener('popstate', e=>historyEvents.push(['pop',e.state.key,location.pathname,location.hash]));
  addEventListener('hashchange', e=>historyEvents.push(['hash',e.oldURL,e.newURL]));
  history.replaceState({key:'a'},'', '/demo/history#alpha');
  history.pushState({key:'b'},'', '/demo/history#beta');
  history.pushState({key:'c'},'', '/demo/other#beta');
  return historyEvents;
})()`;
const historyCases = [
  ['history.go(-1.9)','b','history','beta',null],
  ['history.go(4294967295)','a','history','alpha',['history#beta','history#alpha']],
  ['history.go("1")','b','history','beta',['history#alpha','history#beta']],
  ['history.forward()','c','other','beta',null],
];
const historyExpected = (key,path,hash,urls) => [
  ['pop',key,'/demo/'+path,'#'+hash],
  ...(urls ? [['hash',...urls.map(part=>origin+'/demo/'+part)]] : []),
];

const origin = 'https://fixture.invalid';
const first = origin + '/demo/index.html';
const second = origin + '/next.html?mode=demo';
const targetPage = origin + '/target-history';
const targetState = "[location.pathname,location.hash,document.querySelector(':target')?.id ?? null,scrollY]";
const targetCases = [
  ['location.hash="first"', '/target-history', '#first', 'first', 30],
  ['location.hash="second"', '/target-history', '#second', 'second', 55],
  ['history.back()', '/target-history', '#first', 'first', 30],
  ['history.back()', '/target-history', '', null, 0],
  ['history.forward()', '/target-history', '#first', 'first', 30],
  ['history.replaceState(null,"","#second")', '/target-history', '#second', 'first', 30],
  ['history.pushState(null,"","#first")', '/target-history', '#first', 'first', 30],
  ['history.back()', '/target-history', '#second', 'second', 30],
  ['history.forward()', '/target-history', '#first', 'first', 30],
  ['history.replaceState(null,"","/other-target#second")', '/other-target', '#second', 'first', 30],
  ['history.pushState(null,"","/target-history#second")', '/target-history', '#second', 'first', 30],
  ['history.back()', '/other-target', '#second', 'second', 30],
];
const targetShots = [];
const docs = new Map([
  [first, `<!doctype html><title>First</title><style>
    body{background:#e8c0a0;margin:0} a{display:block;width:120px;height:24px}
    </style><a id=stay href="../next.html?mode=demo">Stay</a>
    <a id=next href="../next.html?mode=demo">Next</a>
    <a id=jump href="#target">Jump</a><div id=target style="margin-top:100px;height:120px;font-size:10px;scroll-margin-top:2em">Target</div>
    <script>window.clicks=0;document.getElementById('stay').addEventListener('click',e=>{
      clicks++; e.preventDefault();
    });</script>`],
  [targetPage, '<!doctype html><style>body{margin:0;height:250px;background:#eee}div{position:absolute;left:8px;width:24px;height:20px;background:#53535f}#first{top:30px}#second{top:55px}div:target{background:#1b9a67}</style><div id=first></div><div id=second></div>'],
  [second, '<!doctype html><title>Second</title><style>body{background:#264866}</style><p>Second fixture</p>']
]);
let engine, exited, lines, stderr, deadline;
function startEngine(){
  const child=engine=spawn(join(root,'out/ks-engine'),[assets],{cwd:root,env:{},stdio:['pipe','pipe','pipe']});
  exited=new Promise((ok,reject)=>{child.once('error',reject);child.once('close',(code,signal)=>ok({code,signal}));});
  lines=createInterface({input:child.stdout})[Symbol.asyncIterator]();
  stderr='';
  child.stderr.setEncoding('utf8').on('data',s=>{stderr+=s;});
  deadline=setTimeout(()=>child.kill('SIGKILL'),15000);
}
async function stopEngine(){
  engine.stdin.end();
  assert.deepEqual(await exited,{code:0,signal:null});
  assert.equal(stderr,'');
  clearTimeout(deadline);
  engine=null;
}
let id=0;
function send(frame){engine.stdin.write(JSON.stringify(frame)+'\n');}
async function receiveUntil(done){
  const frames=[];
  for (let i=0;i<64;i++){
    const line=await lines.next();
    assert(!line.done,`Engine closed prematurely: ${stderr}`);
    const value=JSON.parse(line.value);
    assert.notEqual(value.event,'Runtime.exceptionThrown',JSON.stringify(value));
    frames.push(value);
    if(done(value))return frames;
  }
  throw Error('Expected frame was not received');
}
async function command(method,params={}){
  const number=++id;
  send({t:'cdp',id:number,method,params});
  const frames=await receiveUntil(f=>Object.hasOwn(f,'idle'));
  const reply=frames.filter(f=>Object.hasOwn(f,'id'));
  assert.equal(reply.length,1);
  assert.equal(reply[0].id,number);
  assert(reply[0].result&&!reply[0].error, JSON.stringify(reply));
  return {result:reply[0].result,posts:frames.filter(f=>Object.hasOwn(f,'post'))};
}
async function commit(url,ctx){
  assert(docs.has(url),'Only bundled fixture documents may be committed');
  if(engine) await stopEngine();
  startEngine();
  send({t:'commit',ctx,url,html:docs.get(url),metrics:{width:160,height:90,deviceScaleFactor:1}});
  const frames=[];
  let settled=false;
  for(let turn=0;turn<8;turn++){
    const batch=await receiveUntil(f=>Object.hasOwn(f,'idle'));
    frames.push(...batch.slice(0,-1));
    if(batch.at(-1).idle===-1){settled=true;break;}
    assert.equal(batch.at(-1).idle,0,'Expected immediate work for a local commit');
    send({t:'tick'});
  }
  assert(settled,'Local commit did not settle');
  assert.deepEqual(frames,[{committed:true},{lifecycle:'DOMContentLoaded'},{lifecycle:'load'}]);
}
async function state(){
  const {result,posts}=await command('Runtime.evaluate',{returnByValue:true,
    expression:'({url:location.href,title:document.title,clicks:window.clicks ?? null})'});
  assert.deepEqual(posts,[]);
  return result.result.value;
}
async function screenshot(){
  const {result,posts}=await command('Page.captureScreenshot',{format:'png'});
  assert.deepEqual(posts,[]);
  const png=Buffer.from(result.data,'base64');
  assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
  assert.equal(png.readUInt32BE(16),160);
  assert.equal(png.readUInt32BE(20),90);
  return png;
}
async function click(y){
  const x=45;
  for (const [type,buttons] of [['mouseMoved',0],['mousePressed',1]]){
    const {posts}=await command('Input.dispatchMouseEvent',{type,x,y,button:type==='mouseMoved'?'none':'left',buttons,clickCount:1});
    assert.deepEqual(posts,[]);
  }
  return (await command('Input.dispatchMouseEvent',{type:'mouseReleased',x,y,button:'left',buttons:0,clickCount:1})).posts;
}
try{
  await commit(first,1);
  const a={url:first,title:'First',clicks:0};
  assert.deepEqual(await state(),a);
  const firstPixels=await screenshot();
  assert.deepEqual(await click(12),[],'Canceled click must never propose a navigation');
  assert.deepEqual(await state(),{...a,clicks:1});
  assert.deepEqual(await click(36),[{post:'navigate',data:{url:second,replace:false}}]);
  assert.deepEqual(await state(),{...a,clicks:1},'A request is not a document commit');
  await commit(second,2);
  assert.deepEqual(await state(),{url:second,title:'Second',clicks:null});
  const secondPixels=await screenshot();
  assert.notDeepEqual(firstPixels,secondPixels);
  await commit(first,3);
  const eval_ = async expression => {
    const {result,posts}=await command('Runtime.evaluate',{returnByValue:true,expression});
    assert.deepEqual(posts,[]);
    return result.result.value;
  };
  await eval_("document.getElementById('jump').focus();scrollTo(0,8)");
  const preJump=await screenshot();
  assert.equal(await eval_('scrollY'),8);
  assert.deepEqual(await click(52),[],'A fragment stays in the same document');
  assert.deepEqual(await state(),{...a,url:first+'#target'});
  const hashPixels=await screenshot();
  assert.notDeepEqual(hashPixels,preJump,'Fragment scroll must change painted output');
  const hashScroll=await eval_('scrollY');
  assert(hashScroll>8);
  assert.equal(await eval_("document.getElementById('target').getBoundingClientRect().top"),20,
    'Fragment must honor the 2em top scroll margin');
  await eval_('history.back()');
  assert.deepEqual(await eval_('[location.href,scrollY]'),[first,8]);
  assert.deepEqual(await screenshot(),preJump,'Back restores the original scroll and paint');
  await eval_('history.forward()');
  assert.deepEqual(await eval_('[location.href,scrollY]'),[first+'#target',hashScroll]);
  assert.deepEqual(await screenshot(),hashPixels,'Forward restores the fragment scroll and paint');
  await eval_("history.back()");
  await eval_("history.scrollRestoration='manual'");
  await eval_('history.forward()');
  assert.equal(await eval_('history.scrollRestoration'),'auto');
  await eval_('history.back()');
  assert.deepEqual(await eval_('[location.href,scrollY,history.scrollRestoration]'),
    [first,hashScroll,'manual']);
  await commit(first,4);
  assert.deepEqual(await state(),a);
  assert.deepEqual(await screenshot(),firstPixels);
  for (const [block,margin,top] of alignments)
    assert.equal(await eval_(align(block,margin)),top,block+' '+margin);
  for (const [block,inline,position] of marginCases)
    assert.deepEqual(await eval_(marginCase(block,inline)),position,block+' '+inline);
  for (const [block,inline,padding,position] of paddingCases)
    assert.deepEqual(await eval_(paddingCase(block,inline,padding)),position,padding+' '+block);
  assert.equal(await eval_(viewportPadding),38,'Viewport scroll padding plus target margin');
  for (const [container,overflow,near,offsets] of nestedCases)
    assert.deepEqual(await eval_(nestedScroll(container,overflow,near)),offsets,`container=${container} overflow=${overflow} near=${near}`);
  for (const [display,detach,offsets] of boxlessCases)
    assert.deepEqual(await eval_(boxlessScroll(display,detach)),offsets,`display=${display} detach=${detach}`);
  for (const [hash,items,y] of fragmentCases)
    assert.equal(await eval_(fragmentCase(hash,items)),y,'Fragment '+hash);
  assert.deepEqual(await eval_(historySetup),[],'State writes do not fire traversal events');
  for (const [step,key,path,hash,urls] of historyCases) {
    await eval_('historyEvents.length=0; '+step);
    assert.deepEqual(await eval_('historyEvents'),historyExpected(key,path,hash,urls),step+' to '+key);
  }
  await commit(targetPage,5);
  for (const [step,...want] of targetCases) {
    await eval_(step);
    assert.deepEqual(await eval_(targetState),want,step+' target and scroll state');
    targetShots.push(await screenshot());
  }
  await stopEngine();
} finally {
  clearTimeout(deadline);
  engine?.kill();
}
const [packageDir, chromePath] = process.argv.slice(2);
if (packageDir || chromePath) {
  assert(packageDir && chromePath,'Pass both pinned Playwright and Chrome paths');
  const pkg=resolve(packageDir), shell=resolve(chromePath);
  assert.equal(JSON.parse(await readFile(join(pkg,'package.json'),'utf8')).version,'1.65.1');
  assert.match(execFileSync(shell,['--version'],{encoding:'utf8'}),/159\.0\.8154\.6/);
  const {chromium}=await import(pathToFileURL(join(pkg,'index.mjs')));
  const browser=await chromium.launch({executablePath:shell,
    chromiumSandbox:process.env.KITESURF_REFERENCE_NO_SANDBOX!=='1',
    args:['--disable-smooth-scrolling','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
  try {
    const page=await browser.newPage({viewport:{width:160,height:90}});
    await page.route('**/*',r=>docs.has(r.request().url())&&r.request().method()==='GET'?
      r.fulfill({contentType:'text/html',body:docs.get(r.request().url())}):r.abort());
    await page.goto(first);
    await page.locator('#stay').click();
    assert.equal(page.url(),first);
    await page.locator('#next').click();
    await page.waitForURL(second);
    assert.equal(await page.title(),'Second');
    await page.goto(first);
    await page.evaluate(()=>{ document.getElementById('jump').focus();scrollTo(0,8); });
    await page.locator('#jump').click();
    await page.waitForURL(first+'#target');
    const hashScroll=await page.evaluate(()=>scrollY);
    assert(hashScroll>8);
    assert.equal(await page.locator('#target').evaluate(e=>e.getBoundingClientRect().top),20);
    await page.goBack();
    await page.waitForFunction(()=>scrollY===8);
    await page.goForward();
    await page.waitForFunction(y=>scrollY===y,hashScroll);
    await page.goBack();
    await page.waitForFunction(()=>scrollY===8);
    await page.evaluate(()=>{ history.scrollRestoration='manual'; });
    await page.goForward();
    await page.waitForFunction(y=>scrollY===y,hashScroll);
    await page.goBack();
    assert.equal(await page.evaluate(()=>history.scrollRestoration),'manual');
    assert.equal(await page.evaluate(()=>scrollY),hashScroll);
    for (const [block,margin,top] of alignments)
      assert.equal(await page.evaluate(align(block,margin)),top,block+' '+margin);
    for (const [block,inline,position] of marginCases)
      assert.deepEqual(await page.evaluate(marginCase(block,inline)),position,block+' '+inline);
    for (const [block,inline,padding,position] of paddingCases)
      assert.deepEqual(await page.evaluate(paddingCase(block,inline,padding)),position,padding+' '+block);
    assert.equal(await page.evaluate(viewportPadding),38,'Viewport scroll padding plus target margin');
    for (const [container,overflow,near,offsets] of nestedCases)
      assert.deepEqual(await page.evaluate(nestedScroll(container,overflow,near)),offsets,`container=${container} overflow=${overflow} near=${near}`);
    for (const [display,detach,offsets] of boxlessCases)
      assert.deepEqual(await page.evaluate(boxlessScroll(display,detach)),offsets,`display=${display} detach=${detach}`);
    for (const [hash,items,y] of fragmentCases)
      assert.equal(await page.evaluate(fragmentCase(hash,items)),y,'Fragment '+hash);
    assert.deepEqual(await page.evaluate(historySetup),[],'State writes do not fire traversal events');
    for (const [step,key,path,hash,urls] of historyCases) {
      await page.evaluate('historyEvents.length=0; '+step);
      await page.waitForFunction(([path,hash])=>location.pathname===path&&location.hash===hash,['/demo/'+path,'#'+hash],{timeout:3000});
      if (urls) await page.waitForFunction(()=>historyEvents.length>=2,null,{timeout:3000});
      assert.deepEqual(await page.evaluate('historyEvents'),historyExpected(key,path,hash,urls),step+' to '+key);
    }
    await page.goto(targetPage);
    for (let i=0;i<targetCases.length;i++) {
      const [step,...want]=targetCases[i];
      await page.evaluate(step);
      await page.waitForFunction(([path,hash,target,y])=>
        location.pathname===path&&location.hash===hash&&
        (document.querySelector(':target')?.id ?? null)===target&&scrollY===y,want,{timeout:3000});
      assert.deepEqual(await page.evaluate(targetState),want,step+' (Chromium control)');
      assert.deepEqual(colors(targetShots[i],160,90),colors(await page.screenshot(),160,90),step+' viewport paint');
    }
  } finally { await browser.close(); }
}
console.log('Offline engine: canceled links, relative navigation, fragment precedence, history target styling, History.go coercion and traversal events, manual scroll, CSS scroll-margin/scroll-padding, nested nearest and boxless scroll, and exact restored screenshots'+(packageDir?' (Chrome behavior matched)':''));
