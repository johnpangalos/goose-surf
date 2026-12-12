// Run both pinned upstream examples unchanged, then verify the post-submit
// paint and the HTTP exchange. Node 24, Git and local client packages only.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const revision = '7c050cb21480ae52cc9a811806bcdf9bc76f69be';
const repo = process.env.KITESURF_SRC ?? '/tmp/ks-upstream/repo';
const modules = resolve(process.env.KITESURF_TEST_DEPS ?? join(homedir(), '.cache/kitesurf-goose-deps'), 'node_modules');
const require = createRequire(join(modules, '../package.json'));
for (const [name, version] of [['@playwright/test', '1.65.1'], ['puppeteer-core', '25.17.0']]) {
  assert.equal(JSON.parse(readFileSync(join(modules, name, 'package.json'))).version, version, name);
}
const { chromium } = require('playwright-core');
const read = file => execFileSync('git', ['-C', repo, 'show', revision + ':docker/examples/' + file]);
mkdirSync('out', {recursive:true});
const dir = mkdtempSync(resolve('out/todo-'));
console.log('Run directory', dir);
symlinkSync(modules, join(dir, 'node_modules'), 'dir');
for (const client of ['playwright', 'puppeteer']) {
  mkdirSync(join(dir, client, 'tests'), {recursive:true});
  const files = client === 'playwright'
    ? ['playwright.config.ts', 'tests/todos.spec.ts', 'tests/fixtures.ts'] : ['todos.test.ts'];
  for (const file of ['package.json', ...files]) writeFileSync(join(dir, client, file), read(client + '/' + file));
}

// Keep the upstream request handler. Replace only its startup so it
// listens on an ephemeral loopback port and exposes the server to the test.
const source = read('app/server.ts').toString();
const start = source.indexOf('createServer(('), end = source.lastIndexOf('.listen(PORT,');
assert(start > 0 && end > start);
const script = join(dir, 'app.mts');
writeFileSync(script, source.slice(0, start) + 'export default ' + source.slice(start, end) + ';\n');
const {default: app} = await import(pathToFileURL(script));
const posts = [];
app.prependListener('request', req => {
  if (req.method !== 'POST') return;
  let body = '';
  req.on('data', chunk => body += chunk);
  req.on('end', () => posts.push([req.url, JSON.parse(body)]));
});
app.listen(0, '127.0.0.1');
await once(app, 'listening');
const url = 'http://127.0.0.1:' + app.address().port + '/';
const host = spawn(process.env.KS_HOST ?? 'out/ks-serve', ['--port','0'], {stdio:['ignore','pipe','inherit']});
let browser;
try {
  const [line] = await once(host.stdout, 'data');
  const ws = /ws:\S+/.exec(String(line))[0];
  const env = {...process.env, KITESURF_WS:ws, APP_URL:url};
  for (const [client, args] of [
    ['playwright', [join(modules,'@playwright/test/cli.js'), 'test']],
    ['puppeteer', ['--test', 'todos.test.ts']],
  ]) {
    const child = spawn(process.execPath, args, {cwd:join(dir,client), env, stdio:'inherit', timeout:120000});
    const [code] = await once(child, 'exit');
    assert.equal(code, 0, client);
    assert.deepEqual(posts.splice(0), [['/api/todos', {title:'Write tests'}]]);
  }
  browser = await chromium.connectOverCDP(ws);
  const page = await browser.contexts()[0].newPage();
  await page.goto(url);
  await page.waitForFunction(() => document.querySelectorAll('#todos li').length === 2);
  const before = await page.screenshot({path:join(dir, 'before.png')});
  const input = page.getByLabel('New todo');
  await input.fill('Publish release notes');
  await page.getByRole('button', {name:'Add'}).click();
  await page.waitForFunction(() => document.querySelector('#count').textContent === '3 todos');
  assert.equal(await input.inputValue(), '');
  assert.deepEqual(await page.locator('#todos li').allTextContents(), ['Buy milk','Walk the dog','Publish release notes']);
  const after = await page.screenshot({path:join(dir, 'after.png')});
  assert.deepEqual(posts, [['/api/todos', {title:'Publish release notes'}]]);
  assert.notDeepEqual(before, after);
  const session = await page.context().newCDPSession(page);
  const {stream} = await session.send('Page.printToPDF', {transferMode:'ReturnAsStream'});
  const chunks = [];
  for (;;) {
    const {data, base64Encoded, eof} = await session.send('IO.read', {handle:stream, size:4096});
    chunks.push(Buffer.from(data, base64Encoded ? 'base64' : 'utf8'));
    if (eof) break;
  }
  await session.send('IO.close', {handle:stream});
  const pdf = Buffer.concat(chunks);
  assert.equal(pdf.subarray(0,5).toString(), '%PDF-');
  assert(pdf.includes('%%EOF'));
  writeFileSync(join(dir, 'after.pdf'), pdf);
  console.log('Verified both states, one POST per submission and streamed PDF');
} finally {
  await browser?.close();
  host.kill();
  app.close();
}
