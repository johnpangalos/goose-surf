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
} finally {
  ws?.close();
  host.kill();
  await exited;
  if (profile) await rm(profile,{recursive:true,force:true,maxRetries:3});
}
