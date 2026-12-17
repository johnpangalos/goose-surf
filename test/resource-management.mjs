// Test262 explicit resource management. The standalone driver accepts
// scripts. Use a fresh browser document for each module and its imports.
import {spawn, spawnSync} from 'node:child_process';
import {readFileSync, readdirSync} from 'node:fs';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {homedir} from 'node:os';
import {join, resolve} from 'node:path';
import {createInterface} from 'node:readline';
import {once} from 'node:events';

const root = process.argv[2];
if (!root) throw new Error('Pass the Test262 directory containing harness and test');
const statements = join(root, 'test/language/statements');
const sources = new Map(), tests = [];
for (const group of ['using', 'await-using', 'for-of', 'for-await-of']) {
  for (const name of readdirSync(join(statements, group), {recursive:true}).sort()) {
    if (!name.endsWith('.js')) continue;
    const path = group + '/' + name;
    const source = readFileSync(join(statements, path), 'utf8');
    const meta = source.match(/\/\*---([\s\S]*?)---\*\//)?.[1] || '';
    if (path.endsWith('_FIXTURE.js')) {
      sources.set('/' + path, source);
      continue;
    }
    if (!meta.includes('explicit-resource-management')) continue;
    const flags = meta.match(/flags:\s*\[([^\]]*)\]/)?.[1] || '';
    const libs = meta.match(/includes:\s*\[([^\]]*)\]/)?.[1].split(',').map(s => s.trim()) || [];
    const negative = meta.match(/negative:\s+phase: (\w+)\s+type: (\w+)/);
    const harness = ['sta.js','assert.js',...libs].map(file => readFileSync(join(root, 'harness', file), 'utf8')).join('\n');
    sources.set('/' + path, source);
    tests.push({path, source, harness, module:flags.includes('module'), async:flags.includes('async'),
                noStrict:flags.includes('noStrict'), onlyStrict:flags.includes('onlyStrict'), error:negative?.[2]});
  }
}
const scripts = tests.filter(t => !t.module), modules = tests.filter(t => t.module);
if (scripts.length !== 178 || modules.length !== 12)
  throw new Error('Expected the pinned Test262 selection of 178 scripts and 12 modules');
let passed = 0, variants = 0;
for (const {path, source, harness, async, error, noStrict, onlyStrict} of scripts) {
  for (const strict of noStrict ? [false] : onlyStrict ? [true] : [false, true]) {
    variants++;
    const done = 'function $DONE(e) { if (e) console.log("ERROR", e); else console.log("DONE"); }';
    const input = [strict ? '"use strict";' : '', harness, done, source, async ? '' : 'console.log("DONE");'].join('\n');
    const r = spawnSync(process.env.ES || 'out/es', [], {input, encoding:'utf8', timeout:5000});
    const result = (r.stdout + r.stderr).trim();
    if (r.status === 0 && (error ? result.startsWith('Uncaught ' + error + ':') : result === 'DONE')) passed++;
    else console.error(path, strict ? 'strict' : 'sloppy', r.error || r.signal || result || 'missing completion');
  }
}
console.log(passed + '/' + variants + ' standalone runs across ' + scripts.length + ' scripts passed');

const deps = resolve(process.env.KITESURF_TEST_DEPS || join(homedir(), '.cache/kitesurf-goose-deps'));
const {chromium} = createRequire(deps + '/')('playwright-core');
const server = createServer((req,res) => {
  if (req.url === '/') return res.writeHead(200, {'Content-Type':'text/html'}).end('<!doctype html>');
  const text = sources.get(req.url);
  if (!text) return res.writeHead(404).end();
  res.writeHead(200, {'Content-Type':'text/javascript'}).end(text);
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const native = process.env.KS_HOST;
const host = spawn(native || process.execPath, [...(native ? [] : ['host/ks-serve.mjs']), '--port', '0'],
                   {stdio:['ignore','pipe','inherit']});
let browser, modulePass = 0;
try {
  const line = await createInterface({input:host.stdout})[Symbol.asyncIterator]().next();
  browser = await chromium.connectOverCDP(line.value.match(/ws:\/\/\S+/)[0]);
  const page = await browser.newPage();
  for (const {path, harness, async, error} of modules) {
    await page.goto('http://127.0.0.1:' + server.address().port + '/');
    await page.addScriptTag({content:harness});
    const result = await page.evaluate(async ({path, async}) => {
      let done;
      const completion = new Promise(resolve => { done = resolve; });
      window.$DONE = e => done(e ? String(e) : 'DONE');
      const execution = import('/' + path).then(() => async ? completion : 'DONE',
                                                 e => e.name + ': ' + e.message);
      return Promise.race([execution, new Promise(r => setTimeout(() => r('TIMEOUT'), 5000))]);
    }, {path, async});
    if (error ? result.startsWith(error + ':') : result === 'DONE') modulePass++;
    else console.error(path, result);
  }
  console.log(modulePass + '/' + modules.length + ' browser modules passed');
} finally {
  await browser?.close();
  host.kill();
  server.close();
}
if (passed !== variants || modulePass !== modules.length) process.exitCode = 1;
