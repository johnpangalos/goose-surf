import { spawn, spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

// Local test transport: no server, WebSocket, Chrome process, or debugger port.
const [packageDir] = process.argv.slice(2);
assert(packageDir, 'usage: node tools/kitesurf-playwright.mjs PLAYWRIGHT_CORE_DIR');
const pkg = resolve(packageDir);
assert.equal(JSON.parse(await readFile(join(pkg,'package.json'),'utf8')).version,'1.65.1');
const {chromium} = await import(pathToFileURL(join(pkg,'index.mjs')));
const root = new URL('../',import.meta.url);
const fixture = new URL('fixtures/upstream-todo/',root);
const html = await readFile(new URL('index.html',fixture));
const script = await readFile(new URL('app.js',fixture));
const bundle = Buffer.concat([
  Buffer.from(`KITESURF/1\npage / ${html.length}\n`),html,
  Buffer.from(`\nscript /app.js ${script.length}\n`),script,Buffer.from('\nrun\n'),
]);
const child = spawn(fileURLToPath(new URL('out/kitesurf',root)),['--cdp-tabs-fixture'],{
  stdio:['pipe','pipe','pipe'], cwd:fileURLToPath(root), env:{LANG:'C.UTF-8'},
});
const sent = new Map(), errors = [];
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
function fail(error) {
  fault ??= error;
  protocol.close();
  child.kill();
}
const exited = new Promise(done=>child.once('close',(code,signal)=>{
  closing = true;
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
      const method=sent.get(msg.id);
      if (msg.id !== undefined) sent.delete(msg.id);
      if (msg.error) errors.push({method,code:msg.error.code});
      protocol.onmessage?.(msg);
    }
    assert(buffer.length <= outputCap,'Unterminated native CDP response');
  } catch(error) {fail(error);}
});
child.stdin.write(Buffer.concat([Buffer.from(`bundle ${bundle.length}\n`),bundle]));
const watchdog = setTimeout(()=>fail(new Error('Native Playwright smoke timed out')),12_000);
let browser;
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
  const {root:document}=await observer.send('DOM.getDocument',{depth:0});
  assert.equal(document.nodeName,'#document');
  const {nodeId:title}=await observer.send('DOM.querySelector',{nodeId:document.nodeId,selector:'#title'});
  assert(title>0);
  const {node}=await observer.send('DOM.describeNode',{nodeId:title});
  assert.equal(node.nodeName,'INPUT');
  const {data}=await observer.send('Page.captureScreenshot',{format:'png'});
  const expected=spawnSync(fileURLToPath(new URL('out/kitesurf',root)),['--png'],{
    input:html,maxBuffer:outputCap,timeout:5000,env:{LANG:'C.UTF-8'},
  });
  assert.equal(expected.status,0,expected.stderr?.toString());
  assert.deepEqual(Buffer.from(data,'base64'),expected.stdout,'inspected tab screenshot differs from independent static render');
  await assert.rejects(second.keyboard.insertText('Unfocused'),/No focused editable fixture input/);
  // The trusted upstream fixture paints its input at [96,272) × [78,102).
  await second.mouse.click(100,84);
  await second.keyboard.insertText('A keyboard ');
  await second.keyboard.insertText('draft');
  const read = async expression => (await observer.send('Runtime.evaluate',{expression,returnByValue:true})).result;
  assert.deepEqual(await read("document.querySelector('#title').value"),
    {type:'string',value:'A keyboard draft'});
  assert.deepEqual(await read('document.querySelector("body h1").textContent'),{type:'string',value:'Todos'});
  assert.deepEqual(await read("document.querySelectorAll('#todos li').length"),{type:'number',value:0});
  assert.deepEqual(await read("document.querySelector('#missing')?.textContent"),{type:'undefined'});
  await assert.rejects(read("document.querySelector('#title').value = 'bad'"),/Unsupported read-only fixture expression/);
  const draft=(await observer.send('Page.captureScreenshot',{format:'png'})).data;
  const draftPage=html.toString().replace('id="title"', 'id="title" value="A keyboard draft"');
  const renderedDraft=spawnSync(fileURLToPath(new URL('out/kitesurf',root)),['--png'],{
    input:draftPage,maxBuffer:outputCap,timeout:5000,env:{LANG:'C.UTF-8'},
  });
  assert.equal(renderedDraft.status,0,renderedDraft.stderr?.toString());
  assert.deepEqual(Buffer.from(draft,'base64'),renderedDraft.stdout,'keyboard draft was not rendered exactly');
  await assert.rejects(observer.send('Input.insertText',{text:'Observer cannot type'}),/Unsupported read-only fixture method/);
  await second.keyboard.press('Tab');
  await assert.rejects(second.keyboard.insertText('Button cannot type'),/No focused editable fixture input/);
  await assert.rejects(observer.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:100,y:84,button:'none',buttons:0}),/Unsupported read-only fixture method/);
  await assert.rejects(observer.send('Runtime.evaluate',{expression:'1'}),/Unsupported read-only fixture expression/);
  await assert.rejects(observer.send('Page.navigate',{url:'http://fixture.test/'}),/Unsupported read-only fixture method/);
  await assert.rejects(observer.send('Target.closeTarget',{targetId:'page-2'}),/Unsupported read-only fixture method/);
  await assert.rejects(context.newCDPSession(second),/Fixture observer already attached/);
  await observer.detach();
  await assert.rejects(observer.send('DOM.getDocument'),/closed|detached/i);
  assert.equal(second.url(),'http://fixture.test/');
  const replacement=await context.newCDPSession(second);
  assert.equal((await replacement.send('DOM.getDocument',{depth:0})).root.nodeId,document.nodeId);
  assert.equal(await initial.goto('http://fixture.test/',{timeout:5000}),null);
  const sibling=await context.newCDPSession(initial);
  const siblingRoot=(await sibling.send('DOM.getDocument',{depth:0})).root.nodeId;
  assert.notEqual(siblingRoot,document.nodeId);
  await assert.rejects(sibling.send('DOM.describeNode',{nodeId:title}),/Unknown fixture node/);
  assert.equal(await second.goto('http://fixture.test/',{timeout:5000}),null);
  await assert.rejects(replacement.send('DOM.describeNode',{nodeId:title}),/Unknown fixture node/);
  assert.notEqual((await replacement.send('DOM.getDocument',{depth:0})).root.nodeId,document.nodeId);
  await assert.rejects(second.evaluate(()=>1),/Unsupported page fixture|Execution context was destroyed/);
  await assert.rejects(second.goto('https://outside.invalid/',{timeout:1500}),/Unsupported page fixture/);
  assert.equal(second.url(),'http://fixture.test/');
  assert(errors.some(e=>e.method==='Page.navigate' && e.code===-32601));
  const expectedErrors=new Map([
    ['Page.createIsolatedWorld',-32601],['Page.navigate',-32601],['Runtime.callFunctionOn',-32601],
    ['Runtime.evaluate',-32601],['Target.closeTarget',-32601],['Target.attachToTarget',-32000],
    ['DOM.describeNode',-32000],['Input.dispatchMouseEvent',-32601],
  ]);
  assert(errors.every(e=>e.method==='Input.insertText' ? [-32000,-32601].includes(e.code) : expectedErrors.get(e.method)===e.code));
  await second.close();
  assert.deepEqual(context.pages(),[initial]);
  await assert.rejects(replacement.send('DOM.getDocument'),/closed|detached/i);
  assert.equal((await sibling.send('DOM.getDocument',{depth:0})).root.nodeId,siblingRoot);
  await sibling.detach();
  console.log('Playwright 1.65.1 verified two offline tabs, real read-only CDP DOM and scalar reads, exact PNG, pointer focus, keyboard entry, and observer lifetime isolation.');
} catch (error) {
  console.error(JSON.stringify({unsupported:errors,stderr,fault:fault?.message}));
  throw error;
} finally {
  if(browser) await browser.close().catch(()=>{});
  protocol.close();
  const status=await exited;
  clearTimeout(watchdog);
  if (fault) throw fault;
  if (status.code!==0) throw new Error(`native child exited: ${JSON.stringify(status)} ${stderr}`);
}
