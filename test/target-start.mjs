// Playwright resumes new pages automatically. Drive the flattened CDP
// connection directly so two independent clients can delay the same script.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp, rm} from 'node:fs/promises';
import {createServer} from 'node:http';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';

const reference = process.argv.includes('--chromium');
const node = process.argv.includes('--node');
const profile = reference && await mkdtemp(join(tmpdir(),'ks-target-'));
const program = reference ? process.env.CHROMIUM : node ? process.execPath : process.env.KS_HOST || 'out/ks-serve';
const args = reference ? ['--headless','--no-first-run','--disable-background-networking',
  '--user-data-dir='+profile,'--remote-debugging-port=0','about:blank']
  : [...(node ? ['host/ks-serve.mjs'] : []),'--port','0'];
const host = spawn(program, args, {stdio:['ignore','pipe',reference ? 'pipe' : 'inherit']});
const exited = once(host,'exit');
const deadline = AbortSignal.timeout(15000);
let ws;
try {
  let text = '';
  const addr = await new Promise((resolve,reject) => {
    (reference ? host.stderr : host.stdout).on('data',data => {
      text += data;
      const match = /ws:\/\/\S+/.exec(text);
      if (match) resolve(match[0]);
    });
    exited.then(()=>reject(new Error(text)));
    deadline.addEventListener('abort',()=>reject(deadline.reason));
  });
  ws = new WebSocket(addr);
  await once(ws,'open',{signal:deadline});
  let id = 0;
  const pending = new Map(), events = [];
  ws.onmessage = ({data}) => {
    const m = JSON.parse(data);
    if (!m.id) return events.push(m);
    const {resolve,reject} = pending.get(m.id);
    pending.delete(m.id);
    if (m.error) reject(new Error(m.error.message));
    else resolve(m.result);
  };
  ws.onclose = () => {
    for (const {reject} of pending.values()) reject(new Error('CDP connection closed'));
  };
  deadline.addEventListener('abort',()=>ws.close());
  const send = (method,params={},sessionId) => new Promise((resolve,reject) => {
    pending.set(++id,{resolve,reject});
    ws.send(JSON.stringify({id,method,params,sessionId}));
  });
  async function until(read) {
    for (;;) {
      deadline.throwIfAborted();
      const value = await read();
      if (value) return value;
      await delay(5);
    }
  }
  // The headless shell has no tab strip. Use the full Chromium binary
  // with --chromium --tabs for the window tests. The startup comparison
  // uses the pinned headless shell, which waits for both debugger clients.
  const tabsOnly = process.argv.includes('--tabs');
  if (!tabsOnly) await checkStartup(send, events, until);
  if (!tabsOnly) await checkTargetFiltersAndWorkerDebug(send, events, until);
  if (!reference || tabsOnly) await checkTabs(send, until);
  if (!reference && !tabsOnly) await checkRemoteLocations(send, events, addr);
} finally {
  ws?.close();
  host.kill();
  await exited;
  if (profile) await rm(profile,{recursive:true,force:true,maxRetries:3});
}

async function checkStartup(send, events, until) {
  const auto = (id,wait=true,autoAttach=true) => send('Target.setAutoAttach',{
    autoAttach,waitForDebuggerOnStart:wait,flatten:true
  },id);
  const resume = id => send('Runtime.runIfWaitingForDebugger',{},id);
  const attached = (target,parent) => until(() => events.find(e => e.method==='Target.attachedToTarget' &&
      e.params.targetInfo.targetId===target && e.sessionId===parent)?.params);
  const {sessionId:other} = await send('Target.attachToBrowserTarget');
  await auto();
  await auto(other);
  const url = 'data:text/html,' + encodeURIComponent(
    '<script>window.value=globalThis.before || 0;document.title="loaded"</script>');
  const {targetId} = await send('Target.createTarget',{url});
  const first = await attached(targetId), second = await attached(targetId,other);
  assert.ok(first.waitingForDebugger && second.waitingForDebugger);
  const client = first.sessionId;
  const call = (name,p) => send(name,p,client);
  const evaluate = async expression => (await call('Runtime.evaluate',{expression,returnByValue:true})).result.value;
  const title = async () => (await send('Target.getTargetInfo',{targetId})).targetInfo.title;
  // Chromium may defer replies to initialization until all clients resume.
  const init = Promise.all([call('Page.enable'), call('Runtime.enable'),
    call('Page.addScriptToEvaluateOnNewDocument',{source:'globalThis.before=42'}),resume(client)]);
  await delay(50);
  assert.notEqual(await title(),'loaded');
  await resume(second.sessionId);
  await init;
  await until(async () => await title()==='loaded');
  assert.equal(await evaluate('value'),42);
  await send('Target.setAutoAttach', {autoAttach:true, waitForDebuggerOnStart:false,
    flatten:true, filter:[{type:'worker', exclude:true}]}, second.sessionId);

  for (const wait of [false,true]) {
    await send('Target.setAutoAttach', {autoAttach:true, waitForDebuggerOnStart:wait,
      flatten:true, filter:[{type:'worker'}]}, client);
    const start = events.length;
    await evaluate('window.result=0;window.w=new Worker("data:application/javascript,postMessage(42)");w.onmessage=e=>window.result=e.data;0');
    const worker = await until(() => events.slice(start).find(e => e.method==='Target.attachedToTarget' &&
      e.sessionId===client && e.params.targetInfo.type==='worker')?.params);
    assert.equal(worker.waitingForDebugger,wait);
    if (wait) {
      assert.equal(await evaluate('result'),0);
      await resume(worker.sessionId);
    }
    await until(async () => await evaluate('result')===42);
    assert.ok(!events.slice(start).some(e => e.method === 'Target.attachedToTarget' &&
      e.sessionId === second.sessionId && e.params.targetInfo.type === 'worker'));
    await evaluate('w.terminate()');
  }
  await send('Target.closeTarget',{targetId});
  await auto(other,false,false);
  console.log('Two page sessions and both worker startup modes passed');
  await auto(undefined, false, false);
}

async function checkTargetFiltersAndWorkerDebug(send, events, until) {
  // Give importScripts a same-origin base. The startup and manual
  // attachment checks also exercise standalone data: workers.
  const wCode = 'function calc(n) {\n  let bonus = 7;\n  debugger;\n  return n + bonus;\n}\npostMessage(calc(35));\n//# sourceURL=worker-calc.js';
  const helper = 'self.bonusOf = () => 7;\n//# sourceURL=worker-bonus.js';
  const server = createServer((req,res) => {
    const script = req.url === '/calc.js' ? wCode : req.url === '/bonus.js' ? helper : null;
    res.writeHead(200, {'content-type':script ? 'text/javascript' : 'text/html'});
    res.end(script ?? '<!doctype html><title>worker-ready</title>');
  });
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  try {
    const url = 'http://127.0.0.1:' + server.address().port + '/';
    const {targetId} = await send('Target.createTarget',{url});
    await until(async () => (await send('Target.getTargetInfo',{targetId})).targetInfo.title === 'worker-ready');
    await checkWorker(send,events,until,targetId,wCode,helper);
  } finally { server.close(); }
  await checkLateAttachment(send,events,until);
  console.log('Target filters, worker discovery/debugger and early detach checks passed');
}

async function checkWorker(send, events, until, pageId, wCode, helper) {
  // 1. TargetFilter on getTargets, setDiscoverTargets and setAutoAttach.
  const {sessionId: pageSession} = await send('Target.attachToTarget', {targetId: pageId, flatten: true});
  const call = (method, params = {}) => send(method, params, pageSession);
  const evalPage = async expr => (await call('Runtime.evaluate', {expression: expr, returnByValue: true})).result.value;

  assert.deepEqual((await send('Target.getTargets', {filter: []})).targetInfos, []);
  const noPages = (await send('Target.getTargets', {filter: [{type: 'page', exclude: true}, {}]})).targetInfos;
  assert.ok(!noPages.some(t => t.type === 'page'));
  const onlyPages = (await send('Target.getTargets', {filter: [{type: 'page'}]})).targetInfos;
  assert.ok(onlyPages.some(t => t.targetId === pageId));

  // Discover only worker targets on a separate browser session.
  const {sessionId: observer} = await send('Target.attachToBrowserTarget');
  const mark0 = events.length;
  await send('Target.setDiscoverTargets', {discover: true, filter: [{type: 'worker'}]}, observer);
  assert.ok(!events.slice(mark0).some(e => e.sessionId === observer && e.method === 'Target.targetCreated' && e.params.targetInfo.type === 'page'));

  assert.ok(!(await send('Target.getTargets', {}, observer)).targetInfos.some(t => t.type === 'page'));
  assert.ok((await send('Target.getTargets', {filter:[{type:'page'}]}, observer)).targetInfos.some(t => t.targetId === pageId));
  assert.ok((await send('Target.getTargets')).targetInfos.some(t => t.targetId === pageId));
  await assert.rejects(send('Target.setDiscoverTargets', {discover:false, filter:[{type:'page'}]}, observer));

  // Auto-attach excluding workers must NOT attach a new dedicated worker.
  await call('Target.setAutoAttach', {autoAttach: true, waitForDebuggerOnStart: false, flatten: true, filter: [{type: 'worker', exclude: true}]});
  const mark1 = events.length;
  await evalPage('window.w1 = new Worker("data:application/javascript,self.onmessage=e=>postMessage(e.data*2)"); 0');
  await delay(80);
  assert.ok(!events.slice(mark1).some(e => e.sessionId === pageSession && e.method === 'Target.attachedToTarget' && e.params.targetInfo.type === 'worker'));

  // Worker target must be visible in Target.getTargets / getTargetInfo and manually attachable.
  const workerTargets = (await send('Target.getTargets', {filter: [{type: 'worker'}]})).targetInfos;
  assert.ok(workerTargets.length >= 1, 'expected worker in Target.getTargets');
  const wInfo = (await send('Target.getTargetInfo', {targetId: workerTargets[0].targetId})).targetInfo;
  assert.equal(wInfo.type, 'worker');
  const {sessionId: manualW} = await send('Target.attachToTarget', {targetId: wInfo.targetId, flatten: true});
  const evalW = (await send('Runtime.evaluate', {expression: '21 + 21', returnByValue: true}, manualW)).result.value;
  assert.equal(evalW, 42);
  await send('Target.detachFromTarget', {sessionId: manualW});
  const workerEvents = method => events.slice(mark0).filter(e => e.sessionId === observer &&
    e.method === method && (e.params.targetInfo?.targetId ?? e.params.targetId) === wInfo.targetId);
  await send('Target.setDiscoverTargets', {discover:true, filter:[]}, observer);
  assert.deepEqual((await send('Target.getTargets', {}, observer)).targetInfos, []);
  await send('Target.setDiscoverTargets', {discover:true, filter:[{type:'worker'}]}, observer);
  assert.equal(workerEvents('Target.targetCreated').length, 1);
  await send('Target.setDiscoverTargets', {discover:true, filter:[]}, observer);
  await evalPage('w1.terminate(); 0');
  await until(() => workerEvents('Target.targetDestroyed').length === 1);
  await send('Target.setDiscoverTargets', {discover:true, filter:[{type:'worker'}]}, observer);

  // 2. Worker Debugger: pause on debugger; inspect local scope + evaluateOnCallFrame + resume.
  await call('Target.setAutoAttach', {autoAttach: true, waitForDebuggerOnStart: true, flatten: true, filter: [{type: 'worker'}]});
  const mark2 = events.length;
  await evalPage('window.wAns = 0; window.w2 = new Worker("/calc.js"); w2.onmessage = e => window.wAns = e.data; 0');
  const wAttached = await until(() => events.slice(mark2).find(e => e.sessionId === pageSession && e.method === 'Target.attachedToTarget' && e.params.targetInfo.type === 'worker')?.params);
  assert.equal(wAttached.waitingForDebugger, true);
  const wSid = wAttached.sessionId;
  await send('Debugger.enable', {}, wSid);
  await assert.rejects(send('Debugger.setBreakpointByUrl', {lineNumber: 1}, wSid));
  const pauseMark = events.length;
  await send('Runtime.runIfWaitingForDebugger', {}, wSid);
  const wPaused = await until(() => events.slice(pauseMark).find(e => e.sessionId === wSid && e.method === 'Debugger.paused')?.params);
  assert.equal(wPaused.callFrames[0].functionName, 'calc');
  const wSrc = await send('Debugger.getScriptSource', {scriptId: wPaused.callFrames[0].location.scriptId}, wSid);
  assert.equal(wSrc.scriptSource, wCode);
  const loc = wPaused.callFrames[0].location;
  assert.deepEqual([loc.lineNumber,loc.columnNumber],[2,2]);
  const wEval = await send('Debugger.evaluateOnCallFrame', {callFrameId: wPaused.callFrames[0].callFrameId, expression: 'n + bonus', returnByValue: true}, wSid);
  assert.equal(wEval.result.value, 42);
  await send('Debugger.resume', {}, wSid);
  await until(async () => await evalPage('window.wAns') === 42);

  // Load the second script after the first result. This separates worker
  // startup from importScripts and keeps the script IDs comparable.
  const runWorker = async expression => {
    const {result,exceptionDetails} = await send('Runtime.evaluate',{expression,returnByValue:true},wSid);
    assert.ok(!exceptionDetails,exceptionDetails?.exception?.description ?? exceptionDetails?.text);
    return result.value;
  };
  await runWorker('importScripts("/bonus.js")');
  assert.equal(await runWorker('self.bonusOf()'),7);
  const entries = events.slice(mark2).filter(e => e.sessionId === wSid && e.method === 'Debugger.scriptParsed').map(e => e.params);
  const workerScripts = entries.filter(e => ['worker-calc.js','worker-bonus.js'].includes(e.url));
  const positions = workerScripts.map(e => [e.url, e.scriptId===loc.scriptId, e.hasSourceURL,
    e.startLine, e.startColumn, e.endLine, e.endColumn]);
  console.log('Debugger worker',JSON.stringify([loc.lineNumber,loc.columnNumber,positions]));
  assert.deepEqual(positions, [
    ['worker-calc.js',true,true,0,0,6,28],
    ['worker-bonus.js',false,true,0,0,1,29],
  ]);
  const imported = await send('Debugger.getScriptSource',{scriptId:workerScripts[1].scriptId},wSid);
  assert.equal(imported.scriptSource,helper);
  await evalPage('w2.terminate(); 0');
  await call('Target.setAutoAttach', {autoAttach: false, waitForDebuggerOnStart: false});
  await send('Target.setDiscoverTargets', {discover: false}, observer);
  await send('Target.detachFromTarget', {sessionId: observer});
  await send('Target.closeTarget', {targetId: pageId});
}

async function checkLateAttachment(send, events, until) {
  // 3. Early detach during startup: detaching one waiting client keeps the other holding startup.
  const {sessionId: b1} = await send('Target.attachToBrowserTarget');
  const {sessionId: b2} = await send('Target.attachToBrowserTarget');
  await send('Target.setAutoAttach', {autoAttach: true, waitForDebuggerOnStart: true, flatten: true}, b1);
  await send('Target.setAutoAttach', {autoAttach: true, waitForDebuggerOnStart: true, flatten: true}, b2);
  const mark3 = events.length;
  const {targetId: heldId} = await send('Target.createTarget', {url: 'data:text/html,' + encodeURIComponent('<script>document.title="early-detach-ok"</script>')});
  const a1 = await until(() => events.slice(mark3).find(e => e.sessionId === b1 && e.method === 'Target.attachedToTarget' && e.params.targetInfo.targetId === heldId)?.params);
  const a2 = await until(() => events.slice(mark3).find(e => e.sessionId === b2 && e.method === 'Target.attachedToTarget' && e.params.targetInfo.targetId === heldId)?.params);
  assert.ok(a1.waitingForDebugger && a2.waitingForDebugger);
  // Detach b1 (dropping its auto-attached child session a1) without resuming; b2 must still hold navigation.
  await send('Target.detachFromTarget', {sessionId: b1});
  await delay(50);
  assert.notEqual((await send('Target.getTargetInfo', {targetId: heldId})).targetInfo.title, 'early-detach-ok');
  const {sessionId:late} = await send('Target.attachToBrowserTarget');
  const autoPage = id => send('Target.setAutoAttach', {autoAttach:true, waitForDebuggerOnStart:true,
    flatten:true, filter:[{type:'page'}]}, id);
  const attachment = id => until(() => events.slice(mark3).find(e => e.sessionId===id &&
    e.method==='Target.attachedToTarget' && e.params.targetInfo.targetId===heldId)?.params);
  await autoPage(late);
  const join = await attachment(late);
  console.log('Debugger late client waiting',join.waitingForDebugger);
  await send('Runtime.runIfWaitingForDebugger', {}, a2.sessionId);
  // The pinned shell reports an existing target as running even here.
  // Goose holds it for the additional client until it resumes or detaches.
  assert.equal(join.waitingForDebugger,!reference);
  if (join.waitingForDebugger) {
    await delay(50);
    assert.notEqual((await send('Target.getTargetInfo',{targetId:heldId})).targetInfo.title, 'early-detach-ok');
    await send('Runtime.runIfWaitingForDebugger', {}, join.sessionId);
  }
  await send('Target.detachFromTarget', {sessionId:late});
  await until(async () => (await send('Target.getTargetInfo', {targetId: heldId})).targetInfo.title === 'early-detach-ok');
  const {sessionId:running} = await send('Target.attachToBrowserTarget');
  await autoPage(running);
  const attached = await attachment(running);
  console.log('Debugger startup', JSON.stringify([a1.waitingForDebugger, a2.waitingForDebugger,
    join.waitingForDebugger, attached.waitingForDebugger]));
  assert.equal(attached.waitingForDebugger,false);
  await send('Target.detachFromTarget',{sessionId:running});
  await send('Target.setAutoAttach', {autoAttach: false, waitForDebuggerOnStart: false, flatten: true}, b2);
  await send('Target.detachFromTarget', {sessionId: b2});
  await send('Target.closeTarget', {targetId: heldId});
}

async function checkTabs(send, until) {
  async function create(options={}) {
    const {targetId} = await send('Target.createTarget',{url:'about:blank',...options});
    const {sessionId} = await send('Target.attachToTarget',{targetId,flatten:true});
    const call = (name,p) => send(name,p,sessionId);
    const evaluate = async expression => {
      const result = await call('Runtime.evaluate',{expression,returnByValue:true});
      assert.ok(!result.exceptionDetails, result.exceptionDetails?.exception?.description);
      return result.result.value;
    };
    const {windowId} = await send('Browser.getWindowForTarget',{targetId});
    return {targetId,call,evaluate,windowId};
  }
  const state = '[document.visibilityState,document.hasFocus(),document.activeElement?.tagName]';
  const listen = `window.events=[];
    for (const type of ['focus','blur','focusin','focusout','visibilitychange'])
      addEventListener(type,e=>events.push([type,e.target.tagName||e.target.nodeName||'window',
        document.visibilityState,document.hasFocus()]),true);`;
  const a = await create();
  // Full Chrome can attach before the first tab gains focus. Record only
  // the transition triggered by opening the second tab.
  if (reference) await until(() => a.evaluate('!document.hidden && document.hasFocus()'));
  await a.evaluate(`document.body.innerHTML='<input><button>ok</button>';
    document.querySelector('input').focus();${listen}`);
  const b = await create();
  assert.equal(a.windowId,b.windowId);
  assert.deepEqual(await a.evaluate(state),['hidden',false,'INPUT']);
  // Chrome tells a page about its focus and its visibility separately, and now
  // and then the visibility comes first. Either order is right for it.
  const left = await a.evaluate('events.splice(0)');
  const shown = reference && left[0]?.[0] === 'visibilitychange' ? 'hidden' : 'visible';
  const hidden = ['visibilitychange','#document','hidden',false];
  const blurred = [['blur','INPUT',shown,false],['focusout','INPUT',shown,false],['blur','window',shown,false]];
  assert.deepEqual(left,shown === 'hidden' ? [hidden,...blurred] : [...blurred,hidden]);
  assert.deepEqual(await a.evaluate("document.querySelector('button').focus();events.splice(0)"),[]);
  await a.call('Page.bringToFront');
  await until(() => a.evaluate('!document.hidden && document.hasFocus()'));
  const foreground = await a.evaluate('events.splice(0)');
  // Full Chromium updates visibility either side of the focus sequence,
  // depending on whether the first compositor frame is already available.
  const visible = foreground[0]?.[0] === 'visibilitychange';
  const when = visible ? 'visible' : 'hidden';
  const focusEvents = [
    ['focus','window',when,true],['focus','BUTTON',when,true],['focusin','BUTTON',when,true]
  ];
  const change = ['visibilitychange','#document','visible',!visible];
  assert.deepEqual(foreground,visible ? [change,...focusEvents] : [...focusEvents,change]);
  await a.evaluate(`document.body.innerHTML='<iframe></iframe>';
    window.child=document.querySelector('iframe').contentWindow;
    child.document.body.innerHTML='<input>';child.document.querySelector('input').focus()`);
  const frameState = '['+state+',child.eval('+JSON.stringify(state)+')]';
  await send('Target.activateTarget',{targetId:b.targetId});
  assert.deepEqual(await a.evaluate(frameState),[['hidden',false,'IFRAME'],['hidden',false,'INPUT']]);
  const focus = 'Emulation.setFocusEmulationEnabled';
  const {sessionId} = await send('Target.attachToTarget',{targetId:a.targetId,flatten:true});
  await send(focus,{enabled:true},sessionId);
  await a.call(focus,{enabled:true});
  assert.deepEqual(await a.evaluate(frameState),[['visible',true,'IFRAME'],['visible',true,'INPUT']]);
  await send('Target.detachFromTarget',{sessionId});
  assert.deepEqual(await a.evaluate(state),['visible',false,'IFRAME']);
  await a.call(focus,{enabled:false});
  assert.deepEqual(await a.evaluate(state),['hidden',false,'IFRAME']);
  const c = await create({background:true});
  assert.deepEqual(await c.evaluate(state),['hidden',false,'BODY']);
  await send('Target.closeTarget',{targetId:b.targetId});
  await until(() => c.evaluate('!document.hidden'));
  assert.deepEqual(await a.evaluate(state),['hidden',false,'IFRAME']);
  await send('Target.closeTarget',{targetId:c.targetId});
  await until(() => a.evaluate('!document.hidden && document.hasFocus()'));
  assert.deepEqual(await a.evaluate(frameState),[['visible',true,'IFRAME'],['visible',true,'INPUT']]);
  const d = await create({newWindow:true});
  assert.notEqual(a.windowId,d.windowId);
  assert.deepEqual(await a.evaluate(state),['visible',true,'IFRAME']);
  assert.deepEqual(await d.evaluate(state),['visible',true,'BODY']);
  for (const tab of [d,a]) await send('Target.closeTarget',{targetId:tab.targetId});
  console.log('Foreground, background, child frame and per-client focus checks passed');
}

async function checkRemoteLocations(send, events, addr) {
  let targetsA = [{ id: 'remote-a1', type: 'page', title: 'Alpha', url: 'http://127.0.0.1/a' }];
  let targetsB = [{ id: 'remote-b1', type: 'page', title: 'Beta', url: 'http://127.0.0.1/b' }];
  const mk = get => createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(req.url === '/json/list' ? get() : []));
  });
  const srvA = mk(() => targetsA), srvB = mk(() => targetsB);
  await Promise.all([new Promise(r => srvA.listen(0, '127.0.0.1', r)), new Promise(r => srvB.listen(0, '127.0.0.1', r))]);
  const portA = srvA.address().port, portB = srvB.address().port;
  try {
    // Reject invalid params and non-loopback hosts under the loading policy.
    await assert.rejects(send('Target.setRemoteLocations', { locations: 'bad' }), /array/i);
    await assert.rejects(send('Target.setRemoteLocations', { locations: [{ host: 'example.com', port: 9222 }] }), /loopback/i);

    await send('Target.setDiscoverTargets', { discover: true });
    const mark = events.length;
    await send('Target.setRemoteLocations', { locations: [{ host: '127.0.0.1', port: portA }] });
    assert.ok(events.slice(mark).some(e => e.method === 'Target.targetCreated' && e.params.targetInfo.targetId === 'remote-a1'));
    const listedA = (await send('Target.getTargets')).targetInfos;
    assert.ok(listedA.some(t => t.targetId === 'remote-a1' && t.title === 'Alpha'));
    assert.equal((await send('Target.getTargetInfo', { targetId: 'remote-a1' })).targetInfo.url, 'http://127.0.0.1/a');

    // A second independent CDP connection does not see the first connection's remote locations.
    const ws2 = new WebSocket(addr);
    await once(ws2, 'open');
    const targets2 = await new Promise((resolve, reject) => {
      ws2.onmessage = ({ data }) => { const m = JSON.parse(data); if (m.id === 1) resolve(m.result.targetInfos); };
      ws2.onerror = reject;
      ws2.send(JSON.stringify({ id: 1, method: 'Target.getTargets', params: {} }));
    });
    ws2.close();
    assert.ok(!targets2.some(t => t.targetId === 'remote-a1'));

    // Replace location A with B: A is destroyed, B is created.
    const mark2 = events.length;
    await send('Target.setRemoteLocations', { locations: [{ host: 'localhost', port: portB }] });
    assert.ok(events.slice(mark2).some(e => e.method === 'Target.targetDestroyed' && e.params.targetId === 'remote-a1'));
    assert.ok(events.slice(mark2).some(e => e.method === 'Target.targetCreated' && e.params.targetInfo.targetId === 'remote-b1'));

    // Empty list clears all remote targets.
    const mark3 = events.length;
    await send('Target.setRemoteLocations', { locations: [] });
    assert.ok(events.slice(mark3).some(e => e.method === 'Target.targetDestroyed' && e.params.targetId === 'remote-b1'));
    assert.ok(!(await send('Target.getTargets')).targetInfos.some(t => t.targetId === 'remote-b1'));
    await send('Target.setDiscoverTargets', { discover: false });
    console.log('Target.setRemoteLocations discovery, replacement, clearing and isolation passed');
  } finally {
    srvA.close();
    srvB.close();
  }
}
