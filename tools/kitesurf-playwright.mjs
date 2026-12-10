import { spawn, spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

// Local test transport: no server, WebSocket, Chrome process, or debugger port.
const [packageDir,option,...unexpected] = process.argv.slice(2);
assert(packageDir && (!option || option==='--images' || option==='--scaled-images' || option==='--inline-images' || option==='--aligned' || option==='--scroll' || option==='--key-scroll' || option==='--visibility' || option==='--focus-scroll') && unexpected.length===0,
  'usage: node tools/kitesurf-playwright.mjs PLAYWRIGHT_CORE_DIR [--images|--scaled-images|--inline-images|--aligned|--scroll|--key-scroll|--visibility|--focus-scroll]');
const focusScroll = option==='--focus-scroll';
const visibility = option==='--visibility';
const aligned = option==='--aligned';
const keyScroll = option==='--key-scroll';
const scrolled = option==='--scroll' || keyScroll;
const withImages = option!==undefined && !aligned && !scrolled && !visibility && !focusScroll;
const scrollStep=640;
const inlineImages = option==='--inline-images';
const tileWidth = option==='--images' ? 2 : 4;
const tileHeight = inlineImages ? 20 : tileWidth;
const pkg = resolve(packageDir);
assert.equal(JSON.parse(await readFile(join(pkg,'package.json'),'utf8')).version,'1.65.1');
const {chromium} = await import(pathToFileURL(join(pkg,'index.mjs')));
const root = new URL('../',import.meta.url);
const fixture = new URL('fixtures/upstream-todo/',root);
const pinnedHtml = await readFile(new URL('index.html',fixture));
const tileStyle = inlineImages ? ' style="display:inline;width:4px;height:20px"' :
  option==='--scaled-images' ? ' style="width:4px"' : '';
const imageTag='<img id="fixture-tile" src="images/tile.ppm"'+tileStyle+'>';
const html = focusScroll ? await readFile(new URL('fixtures/focus-scroll.html',root)) : visibility ? await readFile(new URL('fixtures/visibility.html',root)) : scrolled ? Buffer.from(pinnedHtml.toString()
  .replace('<h1>','<div id="spacer" style="height:720px"></div><h1>')
  .replace('</body>','<div style="height:720px"></div></body>')) :
  aligned ? Buffer.from(pinnedHtml.toString().replace('<form id="new-todo">','<form id="new-todo" style="display:block;width:700px;text-align:right">')) :
  !withImages ? pinnedHtml : Buffer.from(inlineImages ?
  pinnedHtml.toString().replace('<button type="submit">',' '+imageTag+' <button type="submit">') :
  pinnedHtml.toString().replace('<form id="new-todo">',imageTag+'<form id="new-todo">'));
const rgbTile = Buffer.from([255,0,0,0,255,0,0,0,255,12,10,128]);
const tile = Buffer.concat([Buffer.from('P6\n2 2\n255\n'),rgbTile]);
const imageFrame = withImages ? Buffer.concat([
  Buffer.from(`image /images/tile.ppm ${tile.length}\n`),tile,Buffer.from('\n'),
]) : Buffer.alloc(0);
const script = await readFile(new URL('app.js',fixture));
const bundle = Buffer.concat([
  Buffer.from(`KITESURF/1\npage / ${html.length}\n`),html,
  Buffer.from(`\nscript /app.js ${script.length}\n`),script,Buffer.from('\n'),imageFrame,Buffer.from('run\n'),
]);
const child = spawn(fileURLToPath(new URL('out/kitesurf',root)),['--cdp-tabs-fixture'],{
  stdio:['pipe','pipe','pipe'], cwd:fileURLToPath(root), env:{LANG:'C.UTF-8'},
});
const sent = new Map(), errors = [];
const relayReplies = new Map(), controlSessions = new Map();
let relayId = 9000000, createdTargetId;
function relayCommand(method, params = {}, raw = '') {
  const sessionId = controlSessions.get(createdTargetId);
  assert(sessionId, 'native control session was not attached');
  const id = relayId++;
  const envelope = JSON.stringify({id,sessionId,method,params});
  const line = raw ? envelope.slice(0,-2) + ',"body":' + raw + '}}' : envelope;
  assert(Buffer.byteLength(line) <= 4096);
  return new Promise((ok,bad)=>{
    relayReplies.set(id,{ok,bad,sessionId});
    child.stdin.write(line+'\n');
  });
}
function startBroker() {
  const api = spawn(fileURLToPath(new URL('out/kitesurf',root)),['--todo-api'],{
    stdio:['pipe','pipe','inherit'],cwd:fileURLToPath(root),env:{LANG:'C.UTF-8'},
  });
  const result = new Promise((ok,bad)=>{
    api.once('error',bad);
    api.once('close',(code,signal)=>ok({code,signal}));
  });
  // Cleanup always observes this promise even if the process fails to launch.
  result.catch(()=>{});
  api.stdin.on('error',fail);
  const stdout = api.stdout[Symbol.asyncIterator]();
  let unread = Buffer.alloc(0);
  async function more() {
    const {value,done}=await stdout.next();
    assert(!done,'unexpected end of native broker output');
    unread = Buffer.concat([unread,value]);
    assert(unread.length <= 8192,'native broker output overflow');
  }
  async function line() {
    while (unread.indexOf(10)<0) await more();
    const end=unread.indexOf(10);
    const head=unread.subarray(0,end).toString('ascii');
    unread=unread.subarray(end+1);
    return head;
  }
  return {
    api,result,line,
    async request(wire) {
      api.stdin.write(wire,'utf8');
      const header=/^json (200|201) ([1-9][0-9]{0,3})$/.exec(await line());
      assert(header,'unexpected native broker response');
      const size=Number(header[2]);
      assert(size<=4096);
      while (unread.length<size) await more();
      const raw=unread.subarray(0,size);
      unread=unread.subarray(size);
      return {status:Number(header[1]),raw:new TextDecoder('utf-8',{fatal:true}).decode(raw)};
    },
  };
}
let buffer = '', stderr = '', closing = false, fault;
const outputCap = 2_100_000; // one 800x600 RGBA PNG fits base64 framing
const protocol = {
  send(message) {
    if (closing) return;
    const line = JSON.stringify(message)+'\n';
    assert(Buffer.byteLength(line) <= 4096);
    sent.set(message.id,message.method);
    child.stdin.write(line);
  },
  close() {
    if (closing) return;
    closing = true;
    child.stdin.end();
  },
};
function renderLocal(html, png, offset=0) {
  let page = Buffer.from(html);
  if(offset) {
    assert(scrolled && offset===scrollStep);
    page=Buffer.from(page.toString().replace('id="spacer" style="height:720px"', 'id="spacer" style="height:80px"'));
  }
  const input = withImages ? Buffer.concat([
    Buffer.from(`KITESURF/1\npage /index.html ${page.length}\n`),page,Buffer.from('\n'),
    imageFrame,Buffer.from('run\nopen /index.html\n'),
  ]) : page;
  const mode = withImages ? (png ? '--browse-png' : '--browse') : (png ? '--png' : '--ppm');
  return spawnSync(fileURLToPath(new URL('out/kitesurf',root)),[mode],{
    input,maxBuffer:outputCap,timeout:5000,env:{LANG:'C.UTF-8'},
  });
}
function fail(error) {
  fault ??= error;
  protocol.close();
  child.kill();
  broker?.api.kill();
}
const exited = new Promise(done=>child.once('close',(code,signal)=>{
  closing = true;
  for (const {bad} of relayReplies.values()) bad(new Error('Native fixture pipe closed'));
  relayReplies.clear();
  protocol.onclose?.(fault?.message);
  done({code,signal});
}));
child.on('error',fail);
child.stdin.on('error',fail);
child.stderr.setEncoding('utf8');
child.stderr.on('data',part=>{stderr=(stderr+part).slice(-4096);});
child.stdout.setEncoding('utf8');
child.stdout.on('data',part=>{
  buffer += part;
  try {
    let end;
    while ((end=buffer.indexOf('\n')) >= 0) {
      assert(end <= outputCap,'Native CDP response exceeds test transport budget');
      const msg=JSON.parse(buffer.slice(0,end));
      buffer=buffer.slice(end+1);
      const relay=relayReplies.get(msg.id);
      if (relay) {
        assert.equal(msg.sessionId,relay.sessionId);
        relayReplies.delete(msg.id);
        if (msg.error) relay.bad(new Error(msg.error.message));
        else relay.ok(msg.result);
        continue;
      }
      if (msg.method==='Target.attachedToTarget' && msg.sessionId===undefined)
        controlSessions.set(msg.params.targetInfo.targetId,msg.params.sessionId);
      const method=sent.get(msg.id);
      if (method==='Target.createTarget') createdTargetId=msg.result?.targetId;
      if (msg.id !== undefined) sent.delete(msg.id);
      if (msg.error) errors.push({method,code:msg.error.code});
      protocol.onmessage?.(msg);
    }
    assert(buffer.length <= outputCap,'Unterminated native CDP response');
  } catch(error) {fail(error);}
});
child.stdin.write(Buffer.concat([Buffer.from(`bundle ${bundle.length}\n`),bundle]));
const watchdog = setTimeout(()=>fail(new Error('Native Playwright smoke timed out')),12_000);
let browser, broker;
try {
  browser = await chromium.connectOverCDP(protocol,{timeout:5000,noDefaults:true});
  assert.equal(browser.contexts().length,1);
  const context = browser.contexts()[0];
  const [initial] = context.pages();
  assert(initial,'Playwright did not initialize the existing blank page');
  assert.equal(initial.url(),'about:blank');
  const second=await context.newPage();
  assert.equal(context.pages().length,2);
  assert.equal(second.url(),'about:blank');
  assert.equal(await second.goto('http://fixture.test/',{timeout:5000}),null);
  assert.equal(second.url(),'http://fixture.test/');
  assert.equal(initial.url(),'about:blank');
  const observer=await context.newCDPSession(second);
  if (focusScroll) await verifyFocusScroll(context, initial, second, observer);
  else if (visibility) await verifyVisibility(second,observer);
  else if (keyScroll) await verifyKeyboardScroll(second,observer);
  else await verifyBrowserFlow(context, initial, second, observer);
} catch (error) {
  console.error(JSON.stringify({unsupported:errors,stderr,fault:fault?.message}));
  throw error;
} finally {
  if (broker && broker.api.exitCode===null && broker.api.signalCode===null) broker.api.kill();
  if(browser) await browser.close().catch(()=>{});
  protocol.close();
  const status=await exited;
  clearTimeout(watchdog);
  if (fault) throw fault;
  if (status.code!==0) throw new Error(`native child exited: ${JSON.stringify(status)} ${stderr}`);
}

async function verifyKeyboardScroll(second, observer) {
  const metrics=()=>observer.send('Page.getLayoutMetrics');
  const before=await metrics();
  const maximum=before.cssContentSize.height-600;
  assert(maximum>=scrollStep);
  assert.equal(before.cssLayoutViewport.pageY,0);
  await second.keyboard.down('PageDown');
  assert.equal((await metrics()).cssLayoutViewport.pageY,525);
  await second.keyboard.up('PageDown');
  assert.equal((await metrics()).cssLayoutViewport.pageY,525,'keyUp scrolled again');
  await second.keyboard.press('PageDown');
  assert.equal((await metrics()).cssLayoutViewport.pageY,Math.min(1050,maximum));
  await second.keyboard.press('PageUp');
  assert.equal((await metrics()).cssLayoutViewport.pageY,Math.min(1050,maximum)-525);
  await second.keyboard.press('End');
  assert.equal((await metrics()).cssVisualViewport.pageY,maximum);
  await second.keyboard.press('Home');
  assert.equal((await metrics()).cssLayoutViewport.pageY,0);
  await second.keyboard.press('PageUp');
  assert.equal((await metrics()).cssLayoutViewport.pageY,0);
  await second.keyboard.press('PageDown');
  await second.mouse.move(100,84);
  await second.mouse.wheel(0,scrollStep-525);
  await second.mouse.click(100,164);
  await second.keyboard.insertText('Focused field');
  const pos = async()=> (await observer.send('Page.getLayoutMetrics')).cssLayoutViewport.pageY;
  for (const key of ['Home','End']) {
    await assert.rejects(second.keyboard.down(key),/Fixture text caret movement is not supported/);
    await second.keyboard.up(key);
    assert.equal(await pos(),scrollStep);
  }
  await second.keyboard.press('PageUp');
  assert.equal(await pos(),scrollStep-525);
  await second.keyboard.press('PageDown');
  assert.equal(await pos(),scrollStep);
  await second.keyboard.insertText(' remains focused');
  const {result}=await observer.send('Runtime.evaluate',{expression:"document.querySelector('#title').value",returnByValue:true});
  assert.equal(result.value,'Focused field remains focused');
  await second.goto('http://fixture.test/',{timeout:5000});
  assert.equal(await pos(),0);
  assert(errors.every(({method,code})=>code===-32601 &&
    ['Page.createIsolatedWorld','Input.dispatchKeyEvent'].includes(method)));
  await second.close();
  console.log('Playwright verified Page Up/Down, Home/End clamps, keyUp, focused-field handling, and navigation reset.');
}

async function verifyBrowserFlow(context, initial, second, observer) {
  const {root:document}=await observer.send('DOM.getDocument',{depth:0});
  assert.equal(document.nodeName,'#document');
  const {nodeId:title}=await observer.send('DOM.querySelector',{nodeId:document.nodeId,selector:'form#new-todo > input[name=title]'});
  assert(title>0);
  const {node}=await observer.send('DOM.describeNode',{nodeId:title});
  assert.equal(node.nodeName,'INPUT');
  assert.deepEqual(await observer.send('DOM.getAttributes',{nodeId:title}),
    {attributes:['id','title','name','title','autocomplete','off']});
  const {data}=await observer.send('Page.captureScreenshot',{format:'png'});
  const expected=renderLocal(html,true);
  assert.equal(expected.status,0,expected.stderr?.toString());
  assert.deepEqual(Buffer.from(data,'base64'),expected.stdout,'inspected tab screenshot differs from independent static render');
  await assert.rejects(second.keyboard.insertText('Unfocused'),/No focused editable fixture input/);
  const {result:handle}=await observer.send('Runtime.evaluate',{expression:"document.querySelector('input[name=title]')"});
  assert.equal(handle.subtype,'node');
  const {model:initialBox}=await observer.send('DOM.getBoxModel',{objectId:handle.objectId});
  let box=initialBox;
  if (scrolled) {
    assert(initialBox.border[1]>=600);
    const metrics=async()=>await observer.send('Page.getLayoutMetrics');
    const before=await metrics();
    const maximum=before.cssContentSize.height-600;
    assert(maximum>=scrollStep);
    assert.equal(before.cssLayoutViewport.pageY,0);
    await second.mouse.move(100,84);
    await second.mouse.wheel(0,-1000000);
    assert.equal((await metrics()).cssLayoutViewport.pageY,0);
    await second.mouse.wheel(0,1000000);
    assert.equal((await metrics()).cssVisualViewport.pageY,maximum);
    await second.mouse.wheel(0,scrollStep-maximum);
    assert.equal((await metrics()).cssLayoutViewport.pageY,scrollStep);
    box=(await observer.send('DOM.getBoxModel',{objectId:handle.objectId})).model;
    assert.equal(initialBox.border[1]-box.border[1],scrollStep);
  }
  assert.deepEqual(await observer.send('DOM.requestNode',{objectId:handle.objectId}),{nodeId:title});
  await observer.send('Runtime.releaseObject',{objectId:handle.objectId});
  const inputY=78+(inlineImages ? 4 : withImages ? tileHeight : scrolled ? 80 : 0);
  const x = aligned ? 516 : 96;
  assert.deepEqual(box.border,[x,inputY,x+176,inputY,x+176,inputY+24,x,inputY+24]);
  if (aligned) {
    // The old left-aligned coordinates no longer hit the control.
    await second.mouse.click(100,inputY+6);
    await assert.rejects(second.keyboard.insertText('Old target'),/No focused editable fixture input/);
  }
  let tileBox;
  if (withImages) {
    const {nodeId}=await observer.send('DOM.querySelector',{nodeId:document.nodeId,selector:'#fixture-tile'});
    assert(nodeId>0);
    const {model}=await observer.send('DOM.getBoxModel',{nodeId});
    tileBox=model;
    assert.equal(model.width,tileWidth);
    assert.equal(model.height,tileHeight);
    assert.equal(model.content[0],inlineImages ? 280 : 24);
    if (inlineImages) assert.equal(model.content[1],78);
    assert.deepEqual(model.content,model.border);
  }
  assert.deepEqual([box.width,box.height],[176,24]);
  await second.mouse.click(box.border[0]+4,box.border[1]+6);
  await second.keyboard.insertText('A keyboard ');
  await second.keyboard.insertText('draft');
  const read = async expression => (await observer.send('Runtime.evaluate',{expression,returnByValue:true})).result;
  assert.deepEqual(await read("document.querySelector('input[name=title]').value"),
    {type:'string',value:'A keyboard draft'});
  assert.deepEqual(await read('document.querySelector("body h1").textContent'),{type:'string',value:'Todos'});
  assert.deepEqual(await read("document.querySelectorAll('#todos > li').length"),{type:'number',value:0});
  assert.deepEqual(await read("document.querySelector('#missing')?.textContent"),{type:'undefined'});
  await assert.rejects(read("document.querySelector('#title').value = 'bad'"),/Unsupported read-only fixture expression/);
  const draft=(await observer.send('Page.captureScreenshot',{format:'png'})).data;
  const draftPage=html.toString().replace('id="title"', 'id="title" value="A keyboard draft"');
  const renderedDraft=renderLocal(draftPage,true,scrolled ? scrollStep : 0);
  assert.equal(renderedDraft.status,0,renderedDraft.stderr?.toString());
  assert.deepEqual(Buffer.from(draft,'base64'),renderedDraft.stdout,'keyboard draft was not rendered exactly');
  await assert.rejects(observer.send('Input.insertText',{text:'Observer cannot type'}),/Unsupported read-only fixture method/);
  await second.keyboard.press('Tab');
  await assert.rejects(second.keyboard.insertText('Button cannot type'),/No focused editable fixture input/);
  // Private API relay only. Playwright drove the UI; the broker never writes DOM.
  broker=startBroker();
  assert.equal(await broker.line(),'api-ready');
  await assert.rejects(observer.send('Fixture.takeRequest'),/Unsupported read-only fixture method/);
  const seed=await relayCommand('Fixture.takeRequest');
  assert.equal(seed.wire,'get /api/todos\n');
  assert.deepEqual(await relayCommand('Fixture.takeRequest'),{});
  const seedReply=await broker.request(seed.wire);
  assert.equal(seedReply.status,200);
  const count=async()=> (await read("document.querySelectorAll('#todos > li').length")).value;
  const displayed=async()=> (await read("document.querySelector('#count').textContent")).value;
  const value=async()=> (await read("document.querySelector('input[name=title]').value")).value;
  assert.equal(await count(),0,'page changed before the seed reply');
  await relayCommand('Fixture.resolve',{ticket:seed.ticket,status:seedReply.status},seedReply.raw);
  // Resolving the GET intentionally invalidates DOM IDs. Refresh this one for
  // later observer detach and cross-tab checks.
  const seededRoot=(await observer.send('DOM.getDocument',{depth:0})).root.nodeId;
  assert.notEqual(seededRoot,document.nodeId);
  assert.equal(await count(),2);
  assert.equal(await displayed(),'2 todos');
  assert.equal(await value(),'A keyboard draft');
  if (scrolled) {
    // The paint, CDP box and actual hit test must all agree after scrolling.
    // The renderer's button text follows the 176px input at x=96.
    await second.mouse.click(292,inputY+12);
  } else { await second.keyboard.press('Enter'); }
  const submission=await relayCommand('Fixture.takeRequest');
  assert.equal(submission.wire,'postjson 10 28\n/api/todos{"title":"A keyboard draft"}');
  assert.deepEqual(await relayCommand('Fixture.takeRequest'),{});
  const created=await broker.request(submission.wire);
  assert.equal(created.status,201);
  assert.equal(await count(),2,'submission became visible before the broker reply');
  assert.equal(await value(),'A keyboard draft','input cleared before success');
  await relayCommand('Fixture.resolve',{ticket:submission.ticket,status:created.status},created.raw);
  assert.deepEqual(await relayCommand('Fixture.takeRequest'),{});
  assert.equal(await count(),3);
  assert.equal(await displayed(),'3 todos');
  assert.equal(await value(),'');
  const finalDocument=(await observer.send('DOM.getDocument',{depth:0})).root.nodeId;
  const finalRows=(await observer.send('DOM.querySelectorAll',{nodeId:finalDocument,selector:'#todos li'})).nodeIds;
  const titles=['Buy milk','Walk the dog','A keyboard draft'];
  assert.equal(finalRows.length,titles.length);
  for (const [i,nodeId] of finalRows.entries()) {
    const {node:row}=await observer.send('DOM.describeNode',{nodeId,depth:1});
    assert.equal(row.children.map(child=>child.nodeValue).join(''),titles[i]);
  }
  const exactPage=html.toString()
    .replace('aria-label="Todos"></ul>', 'aria-label="Todos">'+titles.map(title=>'<li>'+title+'</li>').join('')+'</ul>')
    .replace('<p id="count"></p>','<p id="count">3 todos</p>');
  const renderedFinal=renderLocal(exactPage,true,scrolled ? scrollStep : 0);
  assert.equal(renderedFinal.status,0,renderedFinal.stderr?.toString());
  const finalScreenshot=(await observer.send('Page.captureScreenshot',{format:'png'})).data;
  assert.deepEqual(Buffer.from(finalScreenshot,'base64'),renderedFinal.stdout);
  // Raw inline CDP, not Playwright's higher-level streaming PDF API.
  const finalPDF=(await observer.send('Page.printToPDF',{transferMode:'ReturnAsBase64'})).data;
  const bytes=Buffer.from(finalPDF,'base64');
  const ppm=renderLocal(exactPage,false,scrolled ? scrollStep : 0);
  assert.equal(ppm.status,0,ppm.stderr?.toString());
  if (withImages) {
    const pixels=ppm.stdout.subarray(Buffer.byteLength('P6\n800 600\n255\n'));
    const [x,y]=tileBox.content;
    for(let dy=0;dy<tileHeight;dy++) for(let dx=0;dx<tileWidth;dx++) {
      const at=((y+dy)*800+x+dx)*3;
      const src=(Math.floor(dy*2/tileHeight)*2+Math.floor(dx*2/tileWidth))*3;
      assert.deepEqual(pixels.subarray(at,at+3),rgbTile.subarray(src,src+3));
    }
  }
  assert.equal(bytes.subarray(0,8).toString(),'%PDF-1.4');
  const image=bytes.indexOf('\nstream\n');
  assert(image>0);
  assert.deepEqual(bytes.subarray(image+8,image+8+1_440_000),
    ppm.stdout.subarray(Buffer.byteLength('P6\n800 600\n255\n')),
    'PDF did not print the post-submit page');
  await assert.rejects(observer.send('Page.printToPDF',{transferMode:'ReturnAsStream'}),/Unsupported fixture PDF options or observer stream/);
  const letterPDF=await second.pdf({format:'Letter',printBackground:true});
  assert(letterPDF.includes('/MediaBox [0 0 612 792]'));
  assert(letterPDF.includes('600 0 0 450 0 342 cm'));
  assert(letterPDF.subarray(-6).equals(Buffer.from('%%EOF\n')));
  const letterImage=letterPDF.indexOf('\nstream\n');
  assert(letterImage>0);
  assert.deepEqual(letterPDF.subarray(letterImage+8,letterImage+8+1_440_000),
    ppm.stdout.subarray(Buffer.byteLength('P6\n800 600\n255\n')));
  await assert.rejects(second.pdf({format:'A4',printBackground:true}),/Unsupported fixture PDF options/);
  broker.api.stdin.end('quit\n');
  assert.equal(await broker.line(),'bye');
  assert.deepEqual(await broker.result,{code:0,signal:null});
  await assert.rejects(observer.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:100,y:84,button:'none',buttons:0}),/Unsupported read-only fixture method/);
  await assert.rejects(observer.send('Runtime.evaluate',{expression:'1'}),/Unsupported read-only fixture expression/);
  await assert.rejects(observer.send('Page.navigate',{url:'http://fixture.test/'}),/Unsupported read-only fixture method/);
  await assert.rejects(observer.send('Target.closeTarget',{targetId:'page-2'}),/Unsupported read-only fixture method/);
  await assert.rejects(context.newCDPSession(second),/Fixture observer already attached/);
  await observer.detach();
  await assert.rejects(observer.send('DOM.getDocument'),/closed|detached/i);
  assert.equal(second.url(),'http://fixture.test/');
  const replacement=await context.newCDPSession(second);
  assert.equal((await replacement.send('DOM.getDocument',{depth:0})).root.nodeId,finalDocument);
  assert.equal(await initial.goto('http://fixture.test/',{timeout:5000}),null);
  const sibling=await context.newCDPSession(initial);
  const siblingRoot=(await sibling.send('DOM.getDocument',{depth:0})).root.nodeId;
  assert.notEqual(siblingRoot,finalDocument);
  if (scrolled) {
    assert.equal((await sibling.send('Page.getLayoutMetrics')).cssLayoutViewport.pageY,0);
    assert.equal((await replacement.send('Page.getLayoutMetrics')).cssLayoutViewport.pageY,scrollStep);
    const {data:untouched}=await sibling.send('Page.captureScreenshot',{format:'png'});
    assert.deepEqual(Buffer.from(untouched,'base64'),expected.stdout);
  }
  await assert.rejects(sibling.send('DOM.describeNode',{nodeId:title}),/Unknown fixture node/);
  await assert.rejects(sibling.send('DOM.getBoxModel',{nodeId:title}),/Unknown fixture node/);
  assert.equal(await second.goto('http://fixture.test/',{timeout:5000}),null);
  if (scrolled) assert.equal((await replacement.send('Page.getLayoutMetrics')).cssLayoutViewport.pageY,0);
  await assert.rejects(replacement.send('DOM.describeNode',{nodeId:title}),/Unknown fixture node/);
  await assert.rejects(replacement.send('DOM.getBoxModel',{nodeId:title}),/Unknown fixture node/);
  assert.notEqual((await replacement.send('DOM.getDocument',{depth:0})).root.nodeId,document.nodeId);
  await assert.rejects(second.evaluate(()=>1),/Unsupported page fixture|Execution context was destroyed/);
  await assert.rejects(second.goto('https://outside.invalid/',{timeout:1500}),/Unsupported page fixture/);
  assert.equal(second.url(),'http://fixture.test/');
  assert(errors.some(e=>e.method==='Page.navigate' && e.code===-32601));
  const expectedErrors=new Map([
    ['Page.createIsolatedWorld',-32601],['Page.navigate',-32601],['Runtime.callFunctionOn',-32601],
    ['Runtime.evaluate',-32601],['Target.closeTarget',-32601],['Target.attachToTarget',-32000],
    ['DOM.describeNode',-32000],['DOM.getBoxModel',-32000],['Input.dispatchMouseEvent',-32601],['Fixture.takeRequest',-32601],
    ['Page.printToPDF',-32602],
  ]);
  assert(errors.every(e=>e.method==='Input.insertText' ? [-32000,-32601].includes(e.code) : expectedErrors.get(e.method)===e.code));
  await second.close();
  assert.deepEqual(context.pages(),[initial]);
  await assert.rejects(replacement.send('DOM.getDocument'),/closed|detached/i);
  assert.equal((await sibling.send('DOM.getDocument',{depth:0})).root.nodeId,siblingRoot);
  await sibling.detach();
  console.log('Playwright 1.65.1 verified offline navigation, pointer focus, typing and submission, one native broker POST, two to three rows, cleared input, exact PNG and inline/streamed PDF images, and observer isolation.' +
    (withImages ? ' Bundled RGB pixels and image geometry verified.' : '') +
    (aligned ? ' Right-aligned control geometry and pointer input verified.' : '') +
    (scrolled ? ' Wheel scrolling to click and submit, screenshot/PDF offset, clamps, tab independence, and navigation reset verified.' : ''));
}


async function verifyVisibility(page, observer) {
  const {root}=await observer.send('DOM.getDocument',{depth:0});
  async function box(selector) {
    const {nodeId}=await observer.send('DOM.querySelector',{nodeId:root.nodeId,selector});
    assert(nodeId>0);
    return (await observer.send('DOM.getBoxModel',{nodeId})).model;
  }
  async function value(selector) {
    const {result}=await observer.send('Runtime.evaluate',{expression:`document.querySelector('${selector}').value`,returnByValue:true});
    return result.value;
  }
  const hidden=await box('#hidden-field');
  const shown=await box('#shown-field');
  assert.equal(hidden.width, shown.width);
  assert.equal(hidden.height, shown.height);
  assert(shown.border[1] > hidden.border[1], 'hidden input retains width and forces wrapping');
  await page.mouse.click(hidden.border[0]+5,hidden.border[1]+5);
  await assert.rejects(page.keyboard.insertText('X'),/No focused editable fixture input/);
  await page.keyboard.press('Tab');
  await page.keyboard.insertText('!');
  assert.equal(await value('#hidden-field'),'HiddenValue');
  assert.equal(await value('#shown-field'),'ShownValue!');
  await page.mouse.click(shown.border[0]+5,shown.border[1]+5);
  await page.keyboard.insertText('?');
  assert.equal(await value('#shown-field'),'ShownValue!?');
  await page.keyboard.press('Tab');
  await page.keyboard.insertText('Tail');
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.insertText(' Reverse');
  assert.equal(await value('#shown-field'),'ShownValue!? Reverse');
  assert.equal(await value('#tail'),'Tail');
  await page.keyboard.press('Shift+Tab');
  await assert.rejects(page.keyboard.insertText('No input'),/No focused editable fixture input/);
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.insertText(' last');
  assert.equal(await value('#tail'),'Tail last');
  await page.close();
  console.log('Playwright verified hidden input geometry, forward/reverse Tab order, hidden and disabled skips, and pointer focus.');
}


async function verifyFocusScroll(context, sibling, page, observer) {
  await sibling.goto('http://fixture.test/',{timeout:5000});
  const other=await context.newCDPSession(sibling);
  const {root}=await observer.send('DOM.getDocument',{depth:0});
  const {nodeId}=await observer.send('DOM.querySelector',{nodeId:root.nodeId,selector:'#middle'});
  const metrics=(session=observer)=>session.send('Page.getLayoutMetrics');
  const pos=async(session=observer)=>(await metrics(session)).cssLayoutViewport.pageY;
  const box=async()=>(await observer.send('DOM.getBoxModel',{nodeId})).model;
  const {data:before}=await observer.send('Page.captureScreenshot',{format:'png'});
  const middle=await box();
  const top=middle.border[1];
  assert(top>=600);
  await page.keyboard.press('Tab');
  assert.equal(await pos(),0);
  await page.keyboard.press('Tab');
  const centered=await pos();
  assert.equal(centered,top+middle.height/2-300);
  assert.equal((await box()).border[1]+middle.height/2,300);
  assert.equal(await pos(other),0,'focus scrolling stays inside the active tab');
  const {data:after}=await observer.send('Page.captureScreenshot',{format:'png'});
  assert.notEqual(after,before);
  await page.keyboard.insertText('!');
  const {result}=await observer.send('Runtime.evaluate',{expression:"document.querySelector('#middle').value",returnByValue:true});
  assert.equal(result.value,'middle!');
  await page.keyboard.press('Tab');
  assert.equal(await pos(),(await metrics()).cssContentSize.height-600);
  await page.keyboard.press('Shift+Tab');
  assert.equal(await pos(),centered);
  await page.keyboard.press('Shift+Tab');
  assert.equal(await pos(),0);
  await page.mouse.move(90,50);
  await page.mouse.wheel(0,top-590);
  assert.equal((await box()).border[1],590);
  await page.keyboard.press('Tab');
  assert.equal((await box()).border[5],600);
  assert.equal(await pos(), top+middle.height-600);
  await page.goto('http://fixture.test/',{timeout:5000});
  assert.equal(await pos(),0);
  await page.close();
  console.log('Playwright verified focus scroll on Tab and Shift+Tab, partial visibility, native PNG change, independent tabs, and reset.');
}
