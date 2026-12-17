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
  if (req.url === '/start.js') return res.writeHead(302,{Location:'/final.js'}).end();
  if (req.url === '/final.js') return res.writeHead(200,{'Content-Type':'text/javascript','X-Worker':'final'}).end('postMessage(location.href)');
  if (req.url === '/probe') return res.end('online');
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
  // Playwright marks the Chromium redirect case fixme. Check the actual
  // worker script, request chain and final response independently here.
  const seen = [];
  owner.on('request', req => {
    if (req.url().endsWith('/start.js') || req.url().endsWith('/final.js')) seen.push(req);
  });
  const result = await owner.evaluate(() => new Promise((resolve,reject) => {
    const w = new Worker('/start.js');
    w.onmessage = e => { w.terminate(); resolve(e.data); };
    w.onerror = e => reject(new Error(e.message));
  }));
  assert.equal(result, origin + '/final.js');
  const redirect = seen[0]?.redirectedTo();
  console.log('Worker script requests', seen.map(r => r.url()), 'redirect to', redirect?.url());
  if (host || redirect) {
    assert.equal(seen[0].url(), origin + '/start.js');
    assert.equal(redirect?.url(), origin + '/final.js');
    assert.equal(redirect.redirectedFrom(),seen[0]);
    const response = await redirect.response();
    assert.equal(response.status(),200);
    assert.equal((await response.allHeaders())['x-worker'],'final');
    assert.equal(await response.text(),'postMessage(location.href)');
  }
  await checkpoint('redirected worker closed',baseline+1);
  // Create a second worker while offline. Both can still use a live
  // worker's object URL, but neither can contact the HTTP server.
  await owner.evaluate(() => {
    window.startWorker = () => {
      const url = URL.createObjectURL(new Blob([`
        onmessage = async ({data}) => {
          if (data === 'create') {
            postMessage(URL.createObjectURL(new Blob(['worker bytes'])));
            return;
          }
          try { postMessage([navigator.onLine, await (await fetch(data)).text()]); }
          catch (e) { postMessage([navigator.onLine, e.name]); }
        };
      `], {type:'text/javascript'}));
      const worker = new Worker(url);
      return (data) => new Promise((resolve,reject) => {
        worker.onmessage = e => { URL.revokeObjectURL(url); resolve(e.data); };
        worker.onerror = e => reject(new Error(e.message));
        worker.postMessage(data);
      });
    };
    window.producer = startWorker();
    return producer('create').then(url => { window.objectURL = url; });
  });
  await ctx.setOffline(true);
  try {
    assert.deepEqual(await owner.evaluate(() => {
      window.reader = startWorker();
      return reader(objectURL);
    }), [false,'worker bytes']);
    for (const w of ['producer','reader'])
      assert.deepEqual(await owner.evaluate(w => window[w](location.origin + '/probe'),w), [false,'TypeError']);
  } finally { await ctx.setOffline(false); }
  assert.deepEqual(await owner.evaluate(() => reader(objectURL)), [true,'worker bytes']);
  assert.deepEqual(await owner.evaluate(() => reader(location.origin + '/probe')), [true,'online']);
  await checkpoint('worker pair',baseline+3);
  await owner.reload();
  await checkpoint('worker pair closed',baseline+1);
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
