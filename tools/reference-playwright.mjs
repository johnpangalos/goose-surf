import { execFileSync, spawn } from 'node:child_process';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
// Reference only: this never starts Kitesurf or touches a live browser profile.
const [packageDir, chromePath] = process.argv.slice(2);
assert(packageDir && chromePath, 'usage: node tools/reference-playwright.mjs PLAYWRIGHT_CORE_DIR CHROME_HEADLESS_SHELL');
const pkg = resolve(packageDir);
const shell = resolve(chromePath);
assert.equal(JSON.parse(await readFile(join(pkg,'package.json'),'utf8')).version,'1.65.1');
assert.match(execFileSync(shell,['--version'],{encoding:'utf8'}), /159\.0\.8154\.6/);
const { chromium } = await import(pathToFileURL(join(pkg,'index.mjs')));
const sandboxArgs = process.env.KITESURF_REFERENCE_NO_SANDBOX === '1' ? ['--no-sandbox'] : [];

const root = new URL('../fixtures/upstream-todo/',import.meta.url);
const html = await readFile(new URL('index.html',root));
const script = await readFile(new URL('app.js',root));
const server = createServer((req,res)=>{
  let mime, body;
  if (req.method==='GET' && req.url==='/') [mime,body]=['text/html; charset=utf-8',html];
  if (req.method==='GET' && req.url==='/app.js') [mime,body]=['text/javascript',script];
  if (req.method==='GET' && req.url==='/api/todos') [mime,body]=['application/json','[{"id":1,"title":"Buy milk"},{"id":2,"title":"Walk the dog"}]'];
  if (!mime) {res.writeHead(404);res.end();return;}
  res.writeHead(200,{'content-type':mime,'content-security-policy':"default-src 'self'; style-src 'unsafe-inline'; connect-src 'self'"});
  res.end(body);
});
server.listen(0,'127.0.0.1');
await once(server,'listening');
const profile=await mkdtemp(join(tmpdir(),'kitesurf-ref-'));
const child=spawn(shell,[
  ...sandboxArgs,'--disable-background-networking','--disable-component-update','--disable-sync',
  '--disable-breakpad','--disable-crash-reporter','--remote-debugging-address=127.0.0.1',
  '--remote-debugging-port=0','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
  '--user-data-dir='+profile,'about:blank'
],{stdio:['ignore','ignore','pipe'],env:{PATH:process.env.PATH,HOME:profile,LANG:'C.UTF-8'}});
const out=new Promise(done=>child.once('close',done));
let spawnError;
child.on('error', error => { spawnError = error; });
child.stderr.setEncoding('utf8');
let stderr='';
child.stderr.on('data',s=>{stderr=(stderr+s).slice(-20000);});
let browser;
try {
  let ws;
  for(let i=0;i<60&&!ws;i++){
    if(spawnError) throw spawnError;
    if(child.exitCode!==null)break;
    await sleep(100);
    ws=stderr.match(/DevTools listening on (ws:\/\/127\.0\.0\.1:[^\s]+)/)?.[1];
  }
  assert(ws,stderr);
  console.error('=== CONNECT');
  browser=await chromium.connectOverCDP(ws,{timeout:5000});
  assert.equal(browser.contexts().length,1);
  console.error('=== NEW PAGE');
  const page=await browser.contexts()[0].newPage();
  console.error('=== NAVIGATE');
  await page.goto('http://127.0.0.1:'+server.address().port+'/',{timeout:5000});
  console.error('=== LOCATOR');
  const item=page.getByRole('listitem').first();
  await item.waitFor({state:'visible',timeout:5000});
  assert.equal(await item.textContent({timeout:5000}),'Buy milk');
  console.error('=== CLOSE');
  await page.close();
  assert.equal(browser.contexts()[0].pages().length,1);
  console.log('Pinned Playwright connectOverCDP, default context, new page, navigation, locator, and close passed against Chrome Headless Shell.');
} finally {
  if(browser) await browser.close().catch(()=>{});
  if(child.pid && child.exitCode===null) child.kill();
  await out.catch(()=>{});
  await rm(profile,{recursive:true,force:true});
  server.close();
}
