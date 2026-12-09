import { spawn } from 'node:child_process';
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
  await assert.rejects(second.evaluate(()=>1),/Unsupported page fixture|Execution context was destroyed/);
  await assert.rejects(second.goto('https://outside.invalid/',{timeout:1500}),/Unsupported page fixture/);
  assert.equal(second.url(),'http://fixture.test/');
  assert(errors.some(e=>e.method==='Page.navigate' && e.code===-32601));
  assert(errors.every(e=>e.code===-32601 && ['Page.createIsolatedWorld','Page.navigate','Runtime.callFunctionOn'].includes(e.method)));
  await second.close();
  assert.deepEqual(context.pages(),[initial]);
  console.log('Playwright 1.65.1 connected over private pipes, opened and navigated an offline tab, and closed it.');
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
