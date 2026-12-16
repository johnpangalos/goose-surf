// Keep the registrations, close every client, then revisit the scopes in
// reverse order. A running engine per registration would exhaust KS_MAX_ENGINES.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {readFileSync,readdirSync} from 'node:fs';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';

const deps = process.env.KITESURF_TEST_DEPS ?? join(process.env.HOME,'.cache/kitesurf-goose-deps');
const {chromium} = createRequire(deps + '/')('playwright-core');
const node = process.argv.includes('--node');
const rounds = Number(process.env.ROUNDS ?? 40);
assert(Number.isSafeInteger(rounds) && rounds > 0);
const script = `
  self.oninstall = e => e.waitUntil(self.skipWaiting());
  self.onactivate = e => e.waitUntil(clients.claim());
  self.onfetch = e => {
    if (e.request.url.endsWith('/ping')) e.respondWith(new Response(registration.scope));
  };`;
const server = createServer((req,res)=>{
  res.setHeader('Cache-Control','no-store');
  if (req.url.endsWith('.js')) {
    res.setHeader('Content-Type','text/javascript');
    res.end(req.url.endsWith('shared.js') ? "onconnect=e=>e.ports[0].postMessage('up')" : script);
  } else {
    res.setHeader('Content-Type','text/html');
    res.end('<title>local</title>');
  }
});
server.listen(0,'127.0.0.1');
await once(server,'listening');
const origin = 'http://127.0.0.1:' + server.address().port;
let browser,host,baseline;
function sample() {
  const processes = new Set([host.pid]);
  let pss = 0;
  for (const pid of processes) {
    const path = '/proc/' + pid;
    try {
      for (const tid of readdirSync(path+'/task')) {
        const ids = readFileSync(path+'/task/'+tid+'/children','utf8').trim();
        if (ids) for (const id of ids.split(/ +/)) processes.add(Number(id));
      }
      pss += Number(/^Pss:\s+(\d+)/m.exec(readFileSync(path+'/smaps_rollup','utf8'))[1]);
    } catch (e) {
      if (pid === host.pid || !['ENOENT','ESRCH'].includes(e.code)) throw e;
    }
  }
  return {children:processes.size-1,pssKiB:pss};
}
async function checkpoint(name,expected) {
  if (!host) return;
  for (let i=0;i<100;i++) {
    await delay(30);
    const stats = sample();
    if (expected == null ? stats.children >= 1 : stats.children === expected) {
      console.log(name,stats);
      return stats.children;
    }
  }
  assert.fail(name + ' expected ' + (expected ?? 'at least one') + ' child processes, saw ' + sample().children);
}
try {
  if (process.argv.includes('--chromium')) {
    browser = await chromium.launch({executablePath:process.env.CHROMIUM});
  } else {
    const args = [...(node ? ['host/ks-serve.mjs'] : []),'--port','0'];
    host = spawn(node ? process.execPath : process.env.KS_HOST || 'out/ks-serve',args,{stdio:['ignore','pipe','inherit']});
    const [data] = await once(host.stdout,'data',{signal:AbortSignal.timeout(10000)});
    browser = await chromium.connectOverCDP(/ws:\S+/.exec(String(data))[0]);
  }
  const ctx = await browser.newContext();
  // Node starts the persistent engine parent lazily on the first page.
  if (node) await checkpoint('empty',0);
  baseline = node ? 1 : await checkpoint('empty');
  const owner = await ctx.newPage();
  await owner.goto(origin);
  await checkpoint('owner',baseline+1);
  for (const timeout of ['Infinity','100000']) {
    await owner.evaluate(timeout => new Promise((resolve,reject) => {
      const source = `
        const memory = new WebAssembly.Memory({shared:true, initial:1, maximum:1});
        postMessage('ready');
        postMessage(Atomics.wait(new Int32Array(memory.buffer),0,0,${timeout}));`;
      const url = URL.createObjectURL(new Blob([source],{type:'text/javascript'}));
      const worker = window.waiting = new Worker(url);
      worker.onmessage = e => { window.lastReply = e.data; URL.revokeObjectURL(url); resolve(); };
      worker.onerror = e => reject(new Error(e.message));
    }),timeout);
    await checkpoint('waiting '+timeout,baseline+2);
    assert.equal(await owner.evaluate(() => { waiting.terminate(); return lastReply; }),'ready');
    await checkpoint('terminated '+timeout,baseline+1);
  }
  await owner.close();
  await checkpoint('owner closed',baseline);
  for (let i=0;i<rounds;i++) {
    const url = origin + '/page' + i + '/';
    const page = await ctx.newPage();
    await page.goto(url);
    const result = await page.evaluate(async () => {
      const shared = new SharedWorker('shared.js');
      const reply = new Promise(resolve=>shared.port.onmessage=e=>resolve(e.data));
      const sw = navigator.serviceWorker;
      await sw.register('script.js');
      await sw.ready;
      if (!sw.controller) await new Promise(resolve=>sw.addEventListener('controllerchange',resolve,{once:true}));
      return [await (await fetch('/ping')).text(),await reply];
    });
    assert.deepEqual(result,[url,'up']);
    const check = i === 0 || i === rounds-1;
    if (check) await checkpoint('open '+(i+1),baseline+3);
    await page.close();
    if (check) await checkpoint('retained '+(i+1),baseline);
  }
  for (let i=rounds-1;i>=0;i--) {
    const url = origin + '/page' + i + '/';
    const page = await ctx.newPage();
    await page.goto(url);
    const result = await page.evaluate(async () => {
      const sw = navigator.serviceWorker;
      const body = await (await fetch('/ping')).text();
      return [body,sw.controller?.state,await (await sw.getRegistration()).unregister()];
    });
    assert.deepEqual(result,[url,'activated',true]);
    await page.close();
  }
  await checkpoint('unregistered',baseline);
  await ctx.close();
  await checkpoint('closed',baseline);
  console.log('Revisited and removed',rounds,'registrations');
} finally {
  await browser?.close();
  host?.kill();
  server.close();
}
