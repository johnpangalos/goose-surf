// Playwright resumes new pages automatically. Drive the flattened CDP
// connection directly so two independent clients can delay the same script.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp, rm} from 'node:fs/promises';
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
  if (!reference || tabsOnly) await checkTabs(send, until);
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
  await auto(other,false,false);

  for (const wait of [false,true]) {
    await auto(client,wait);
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
    await evaluate('w.terminate()');
  }
  await send('Target.closeTarget',{targetId});
  console.log('Two page sessions and both worker startup modes passed');
  await auto(undefined, false, false);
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
  await a.evaluate(`document.body.innerHTML='<input><button>ok</button>';
    document.querySelector('input').focus();${listen}`);
  const b = await create();
  assert.equal(a.windowId,b.windowId);
  assert.deepEqual(await a.evaluate(state),['hidden',false,'INPUT']);
  assert.deepEqual(await a.evaluate('events.splice(0)'),[
    ['blur','INPUT','visible',false],['focusout','INPUT','visible',false],
    ['blur','window','visible',false],['visibilitychange','#document','hidden',false]
  ]);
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
