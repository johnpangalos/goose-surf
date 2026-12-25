// Drives a broad set of Playwright features. Run with --chromium to
// compare results. Some assertions use independent expectations, e.g.
// mathematical digits must be intact even when ICU splits surrogate pairs.
//   node test/playwright-features.mjs [--chromium | --chromium-experimental] [name...]
import assert from 'node:assert/strict';
import { inlineImageLifetime } from './inline-image-lifetime.mjs';
import { frameMoves, frameReplacement } from './frame-lifecycle.mjs';
import { frameFragment, fragmentPages } from './frame-fragment.mjs';
import { debuggerScriptIdentity } from './debugger-scripts.mjs';
import { inspectorViewport } from './inspector-viewport.mjs';
import * as shadowMutations from './shadow-mutations.mjs';
import { domAcceptance } from './dom-acceptance.mjs';
import { richComposition, compositionHistory, editEvents, fillFocus, handledFill } from './editable-input.mjs';
import { caretLines, liveTextSelection, composedRemoval, selectionVisibility, inlineMovement, backwardDrag, selectionColors } from './live-selection.mjs';
import { formattingSteps } from './edit-style.mjs';
import { editingTreeSteps, editingListJoin, editingBlockJoins, editingSelectionChange } from './edit-tree.mjs';
import { variableRestyles } from './variable-restyles.mjs';
import { constants as zlib, brotliCompressSync, brotliDecompressSync, crc32, gzipSync, gunzipSync, deflateSync, inflateSync, deflateRawSync, inflateRawSync } from 'node:zlib';
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { WebSocketConnection } from '../host/websocket.mjs';
import { colors } from '../tools/reference-png.mjs';
import {
  browserCapabilities, contractModules, debuggerSessionBreakpoints, inspectorDetachedSubtree,
  liveNavigationTiming, mediaCapabilityReporting, moduleAttributeOrder, moduleGraphOrder, navigationPage, webglBufferTransfer,
} from './browser-contracts.mjs';
import { messageOwnership, channelDelivery, messageNavigation } from './messaging-contracts.mjs';
import { webCryptoGlobals, webCryptoProviders, cryptoWorker } from './webcrypto-contracts.mjs';
import { wasmJsApi, wasmWorker } from './wasm-contracts.mjs';
import { emphasisMarks } from './emphasis-marks.mjs';
import { rubyMetrics, fontLoadingIdl } from './ruby-metrics.mjs';
import { canvasMetricsPage, canvasMetrics } from './canvas-metrics.mjs';
import { decorationLines } from './decoration-lines.mjs';
import { cssomValues } from './cssom-acceptance.mjs';
import { numericStages } from './numeric-stages.mjs';
import { scrollResnap, scrollDispatch, scrollWheelRetarget, scrollViewport, scrollGestures, scrollPinch } from './scroll-events.mjs';
import { gridDeclarations, gridInterpolation, gridCapabilities } from './grid-contracts.mjs';
import { displayModes, displayReferences } from './display-modes.mjs';
import { sceneStream } from './scene-stream.mjs';
import { nestedActivation, nestedEventGlobals, eventTimeAndHandlers, shadowEventActivation } from './event-globals.mjs';
import { timingAcrossGlobals, timingWorker } from './timing-resources.mjs';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { mkdir, mkdtemp, readFile, truncate, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const deps = process.env.KITESURF_TEST_DEPS ?? join(process.env.HOME, '.cache/kitesurf-goose-deps');
const { chromium } = createRequire(deps + '/')('playwright-core');
const args = process.argv.slice(2);
const experimental = args.includes('--chromium-experimental');
if (experimental && args.includes('--chromium')) throw new Error('Choose a single Chromium configuration');
const real = experimental || args.includes('--chromium');
const only = args.filter(a => !a.startsWith('--'));
const temp = await mkdtemp(join(tmpdir(), 'ks-'));

// ------------------------------------------------------------- test site
const PAGES = {
  ...fragmentPages,
  '/canvas-metrics': canvasMetricsPage,
  '/navigation-entry': navigationPage,
  '/malformed-table-form': `<!doctype html><script>
    customElements.define('test-table-control', class extends HTMLElement {
      static formAssociated = true;
      constructor() { super(); this.internals = this.attachInternals(); }
    });
  </script>
  <table><form id="parser-owner"><tr><td id="cell">
    <input id="a"><select id="b"></select><test-table-control id="custom"></test-table-control>
  </td></tr></table>`,
  '/custom-form-parser': `<!doctype html><script>
    customElements.define('test-form-parser', class extends HTMLElement {
      static formAssociated = true;
      constructor() { super(); this.history = []; }
      connectedCallback() { this.history.push('connected'); }
      formAssociatedCallback(form) { this.history.push(form?.id ?? null); }
    });
  </script>
  <form id="inside"><test-form-parser id="a"></test-form-parser></form>
  <test-form-parser id="b" form="later"></test-form-parser><form id="later"></form>
  <test-form-parser id="c" form="renamed"></test-form-parser><form id="rename-me"></form>`,
  '/fixed-button': `<!doctype html><button style="position:fixed;top:15px;left:25px;width:50px;height:30px">Hit</button>
    <script>
      window.received = [];
      for (const type of ['mousedown','mouseup','click']) document.querySelector('button').addEventListener(type,
        e => received.push([type,e.clientX,e.clientY]));
    </script>`,
  '/fixture.html': `<!doctype html><title>Fixture</title><script>console.log(location.href)</script>`,
  '/fixture-frames.html': `<!doctype html><iframe src="fixture.html"></iframe><iframe src="two"></iframe>`,
  '/': `<!doctype html><title>Home</title><h1>Home</h1><a href=/two id=two>Second page</a> <a href=/two target=_blank id=blank>New tab</a> <a href=#frag id=frag>Fragment</a><p id=frag>Target</p>`,
  '/parsed': `<!doctype html><script>
    window.changes = [];
    new MutationObserver(records => {
      for (const r of records) {
        const name = r.addedNodes[0]?.nodeName;
        if (['B','I','U'].includes(name) || r.target.nodeName==='B')
          changes.push([r.target.nodeName,name,r.previousSibling?.nodeName??null,r.nextSibling?.nodeName??null]);
      }
    }).observe(document, {subtree:true,childList:true});
  </script><main><b>Text</b><i></i><script>
    window.early = changes.slice();
    document.write('<u>Later</u>');
    Promise.resolve().then(() => {window.beforeNext = document.getElementById('after') === null;});
  </script><span id=after></span></main><form toolname="lookup" tooldescription="Search for a term"><input name=term></form>`,
  '/two': `<!doctype html><title>Two</title><h1>Two</h1><a href=/>Back home</a>`,
  '/form': `<!doctype html><title>Form</title><form action=/echo method=post><label>Name <input name=name></label><label>Age <input type=number name=age value=3></label><input type=checkbox name=ok id=ok><label for=ok>Agree</label><input type=radio name=r value=a id=ra><input type=radio name=r value=b id=rb><select name=s id=s><option value=1>One</option><option value=2>Two</option><option value=3>Three</option></select><textarea name=t placeholder="Say something"></textarea><button>Send</button></form>`,
  '/app': `<!doctype html><title>App</title><style>.box{width:120px;height:80px;background:teal}.hid{display:none}#menu:hover + #tip{display:block}#tip{display:none}</style>
<nav aria-label=Main><a href=/two>Nav link</a></nav><button id=count onclick="this.textContent=++n">0</button><button id=dis disabled>Disabled</button><button id=late onclick="setTimeout(()=>{const p=document.createElement('p');p.id='arrived';p.textContent='Arrived';document.body.append(p)},200)">Later</button>
<div id=menu>Menu</div><div id=tip>Tooltip</div><div class=box data-testid=box></div><ul><li>Alpha</li><li>Beta</li><li>Gamma</li></ul><img alt="Logo" width=10 height=10><input placeholder="Search here" title="Search title"><p>Text with <b>bold</b> inside</p><div contenteditable id=ed>edit me</div><table><tr><th>K</th><th>V</th></tr><tr><td>a</td><td>1</td></tr></table>
<dialog id=dlg>Modal <button onclick="dlg.close()">Close</button></dialog><button id=open onclick="dlg.showModal()">Open dialog</button><details><summary>More</summary><p id=more>Hidden details</p></details><script>let n=0</script>`,
  '/wheel-frame-parent': '<!doctype html><body style="margin:0;height:1000px"><iframe src="/wheel-frame-child" style="border:0;width:300px;height:220px"></iframe>',
  '/wheel-frame-child': '<!doctype html><body style="margin:0;height:1000px"><div id="box" style="width:120px;height:100px;overflow:auto"><div style="background:lime;height:500px"></div></div>',
  '/tall': `<!doctype html><title>Tall</title><body style="margin:0"><div style="height:3000px">top</div><button id=b onclick="this.textContent='hit'">bottom</button><div id=s style="height:100px;overflow:auto"><div style="height:500px">in</div><span id=deep>deep</span></div>`,
  '/fetch': `<!doctype html><title>Fetch</title><pre id=o></pre><script>fetch('/api',{headers:{'x-a':'1'}}).then(r=>r.json()).then(j=>o.textContent=JSON.stringify(j)).catch(e=>o.textContent='ERR '+e.message)</script>`,
  '/module': `<!doctype html><title>Module</title><p id=o></p><script type=module>import { hi } from '/m.js'; o.textContent = hi('module');</script>`,
  '/modules': `<!doctype html><title>Modules</title><script type=importmap>{"imports":{"lib":"/mod/lib.js","pkg/":"/mod/pkg/"}}</script><script>window.log=[];log.push('classic '+(typeof document.currentScript))</script>
<script type=module>import d, { a as b, inc, n, default as d2 } from 'lib'; import * as ns from './mod/star.js'; import { even } from './mod/even.js'; import data from './mod/data.json' with { type: 'json' }; import { x } from 'pkg/x.js'; import './mod/late.js';
log.push([d, d2, b, n, Object.keys(ns).join(), even(10), data.v, x, this === undefined, document.currentScript].join('|')); inc(); log.push(n, window.late);
try { n = 5 } catch (e) { log.push(e.name + ': ' + e.message) }
const m = await import('./mod/lib.js'); log.push(m.n, m.default, m[Symbol.toStringTag], import.meta.url === location.href, import.meta.resolve('lib') === location.origin + '/mod/lib.js');
try { await import('./mod/bad.js') } catch (e) { log.push(e.name + ': ' + e.message) }
try { await import('nowhere') } catch (e) { log.push(e.name) }
for await (const v of (async function* () { yield 1; yield 2; })()) log.push(v);
export const { p, q: [r] } = { p: 1, q: [2] }; export default class {} 
log.push('end'); window.done = true</script>
<script type=module>import { missing } from './mod/lib.js'; log.push('never')</script><script>import('./mod/fn.js').then(m => log.push('dynamic ' + m.default.name + m.f.name))</script>`,
  '/frames': `<!doctype html><title>Frames</title><iframe name=f src=/two></iframe>`,
  '/stopped': `<!doctype html><body><p>before</p><script>
    window.states = [document.readyState];
    document.addEventListener('DOMContentLoaded', () => states.push('parsed'));
    addEventListener('load', () => states.push('loaded'));
    window.stop();
    states.push(document.readyState);
  </script><p>after</p><script>states.push('ran')</script>`,
  '/stop-and-go': `<!doctype html><link rel=stylesheet href="about:blank"
    onerror="window.stop();location.href='about:blank'">`,
  '/pending-frame': `<!doctype html><body><script>
    window.events = [];
    addEventListener('load', () => events.push('parent'));
  </script><iframe src="/slow?ms=1200" onload="events.push('child')"></iframe>`,
};
const withBody = 'globalThis.withCount++; with ({ n: 7 }) { globalThis.withCount += n; }';
const MODULES = {
  ...contractModules,
  '/mod/strict-with.js': withBody,
  '/webcrypto-contract-worker.js': cryptoWorker,
  '/wasm-contract-worker.js': wasmWorker,
  '/timing-worker.js': timingWorker,
  '/mod/lib.js': `export let n = 1; export const inc = () => { n++; }; export default 40 + 2; const a = 'A'; export { a };`,
  '/mod/star.js': `export * from './lib.js'; export * as lib from './lib.js'; export { a as again } from './lib.js'; export var own = 1;`,
  '/mod/even.js': `import { odd } from './odd.js'; export function even(n) { return n === 0 || odd(n - 1); }`,
  '/mod/odd.js': `import { even } from './even.js'; window.cycle = even(0); export function odd(n) { return n !== 0 && even(n - 1); }`,
  '/mod/data.json': `{"v":"json"}`,
  '/mod/pkg/x.js': `export { x } from '../../mod/y.js';`,
  '/mod/y.js': `export const x = 'x';`,
  '/mod/late.js': `await new Promise(f => setTimeout(f, 30)); window.late = 'waited'; export {};`,
  '/mod/bad.js': `throw new Error('bad module')`,
  '/mod/fn.js': `export default function () {} export async function f() {}`,
};
let streamResponse, onPicture, pictureRequests;
const server = createServer(async (q, r) => {
  const { pathname, searchParams } = new URL(q.url, 'http://x');
  const body = (await q.setEncoding('utf8').toArray()).join('');
  const send = (type, text, status = 200, h = {}) => { r.writeHead(status, { 'content-type': type, ...h }); r.end(text); };
  if (process.env.WPT_SRC && [
    '/css/css-font-loading/idlharness.https.html',
    '/shadow-dom/reference-target/tentative/property-reflection.html',
    '/shadow-dom/reference-target/tentative/property-reflection-imperative-setup.html',
    '/shadow-dom/reference-target/tentative/resources/property-reflection-helper.js',
    '/html/resources/common.js', '/wai-aria/scripts/aria-utils.js',
    '/resources/testdriver.js', '/resources/testdriver-actions.js', '/resources/testdriver-vendor.js',
    '/resources/testharness.js', '/resources/testharnessreport.js', '/resources/WebIDLParser.js', '/resources/idlharness.js',
    '/interfaces/css-font-loading.idl', '/interfaces/dom.idl', '/interfaces/html.idl', '/interfaces/cssom.idl',
    '/css/css-text-decor/text-emphasis-style-002.html',
    '/css/css-text-decor/text-emphasis-style-008.html',
    '/css/css-text-decor/reference/text-emphasis-style-002-ref.html',
    '/css/css-text-decor/reference/text-emphasis-style-008-ref.html',
    '/css/css-text-decor/invalidation/selection-pseudo-with-decoration-invalidation-001.html',
    '/css/css-text-decor/invalidation/reference/selection-pseudo-with-decoration-invalidation-001-ref.html',
    '/common/reftest-wait.js', '/common/rendering-utils.js',
  ].includes(pathname)) {
    // Match WPT's tools/serve/serve.py WebIDL parser alias.
    const file = pathname === '/resources/WebIDLParser.js' ? 'resources/webidl2/lib/webidl2.js' : pathname.slice(1);
    const type = pathname.endsWith('.js') ? 'text/javascript' : pathname.endsWith('.idl') ? 'text/plain' : 'text/html';
    return send(type, await readFile(join(process.env.WPT_SRC, file)));
  }
  if (process.env.WPT_SRC && pathname === '/fonts/mplus-1p-regular.woff')
    return send('font/woff', await readFile(join(process.env.WPT_SRC, pathname.slice(1))));
  if (process.env.WPT_SRC && (pathname === '/fonts/Lato-Medium.ttf' ||
      pathname === '/fonts/noto/cjk/NotoSansCJKjp-Regular-subset-halt.otf' ||
      pathname === '/fonts/Ahem.ttf' || pathname === '/fonts/CanvasTest.ttf' ||
      pathname === '/css/css-fonts/font-synthesis-style-first-line.html' ||
      pathname === '/css/css-fonts/font-synthesis-style-first-line-ref.html')) {
    return send(pathname.endsWith('.otf') ? 'font/otf' : pathname.endsWith('.ttf') ? 'font/ttf' : 'text/html',
      await readFile(join(process.env.WPT_SRC, pathname.slice(1))));
  }
  if (pathname === '/local-worker/nested-child.js') return send('text/javascript',
    'onmessage = () => {' + (searchParams.has('close') ? 'self.close();' : '') +
    'self.postMessage("ack"); }; self.postMessage("ready");');
  if (pathname === '/local-worker/nested-parent.js') {
    const suffix = searchParams.has('close') ? '?close' : '';
    const inner = 'onmessage = () => {' + (suffix ? 'self.close();' : '') +
      'self.postMessage("ack"); }; self.postMessage("ready");';
    const target = searchParams.has('blob')
      ? 'URL.createObjectURL(new Blob([' + JSON.stringify(inner) + '], {type:"text/javascript"}))'
      : JSON.stringify('/local-worker/nested-child.js' + suffix);
    return send('text/javascript',
      'self.postMessage("outer-ready"); const child = new Worker(' + target + ');' +
      'child.onmessage = ({data}) => { self.postMessage(data); if (data === "ready") child.postMessage("ping"); };' +
      'child.onerror = event => self.postMessage("child-error:" + (event.message || ""));');
  }
  if (pathname === '/local-worker/shared.js') return send('text/javascript',`
    let clients = 0;
    onconnect = e => {
      const port = e.ports[0], connected = ++clients;
      port.onmessage = m => port.postMessage([name,connected,clients,m.data]);
    };`);
  if (pathname === '/local-worker/sw.js') return send('text/javascript',`
    let cancelled;
    self.addEventListener('install', e => e.waitUntil(self.skipWaiting()));
    self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
    self.addEventListener('message', e => {
      e.source.postMessage({reply:e.data, origin:e.origin});
    });
    self.addEventListener('fetch', e => {
      const path = new URL(e.request.url).pathname;
      if (path === '/local-worker/echo') e.respondWith(e.request.text().then(text =>
        new Response('worker ' + text, {status:201, headers:{'X-Local':'yes'}})));
      if (path === '/local-worker/live') {
        cancelled = false;
        e.respondWith(new Response(new ReadableStream({
          start(c) { c.enqueue(new Uint8Array([0,127,255])); },
          cancel() { cancelled = true; }
        })));
      }
      if (path === '/local-worker/cancelled') e.respondWith(new Response(String(cancelled)));
      if (path === '/local-worker/pass') e.respondWith(fetch(e.request));
      if (path === '/local-worker/next') e.respondWith(
        new Response('<title>From worker</title>', {headers:{'Content-Type':'text/html'}}));
    });`);
  if (pathname === '/local-worker/echo' || pathname === '/local-worker/pass')
    return send('text/plain','server ' + body);
  if (pathname.startsWith('/local-worker/')) return send('text/html','<title>From server</title>');
  if (pathname === '/challenge') {
    const expected = 'Basic ' + Buffer.from('fixture:sample').toString('base64');
    if (q.headers.authorization === expected) return send('text/plain', q.method + ' ' + body);
    return send('text/plain','challenge',401,{'WWW-Authenticate':'Basic realm="example test", charset="UTF-8"'});
  }
  if (pathname === '/refresh') return send('text/html',
    '<!doctype html><meta http-equiv=refresh content="1;url=/ignored"><title>One</title>',
    200, { Refresh: "0.5, URL = 'two?source=header' trailing" });
  if (pathname === '/legacy') return send('text/html; charset=shift_jis',
    Buffer.from('<!doctype html><title>\x93\x8c\x8b\x9e</title><a href="?q=\x93\x8c">Search</a>' +
      '<form method=post action=/echo><input name=q value="\x93\x8c\x8b\x9e&#129311;"><button>Send</button></form>', 'latin1'));
  if (pathname === '/canvas-face') {
    if (searchParams.has('delayed')) await new Promise(resolve => setTimeout(resolve,250));
    const policy = searchParams.has('fresh') ? 'public, max-age=3600' : 'no-store';
    return send('font/ttf', await readFile(new URL('../fonts/LiberationMono-Regular.ttf', import.meta.url)),
      200, { 'cache-control': policy });
  }
  if (pathname === '/cache-control') return send('text/plain', q.headers['cache-control'] || '');
  if (pathname === '/cache-picture') {
    const width = 8 + ++pictureRequests;
    const finish = () => send('image/svg+xml', `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="8"/>`);
    const hold = onPicture;
    onPicture = null;
    return hold ? hold(finish) : finish();
  }
  if (pathname === '/transfer-redirect') {
    r.writeHead(302, { location: '/transfer-gzip', 'content-length': 0 });
    return r.end();
  }
  if (pathname === '/transfer-gzip') {
    const bytes = gzipSync('abc'.repeat(1700));
    r.writeHead(200, { 'content-type': 'text/plain', 'content-length': bytes.length, 'content-encoding': 'gzip' });
    return r.end(bytes);
  }
  if (pathname === '/brotli') return send('text/plain', brotliCompressSync('Brotli ✓'), 200, { 'content-encoding': 'br' });
  if (pathname === '/pieces') {
    streamResponse = r;
    r.writeHead(200, { 'content-type': 'application/octet-stream' });
    r.write(Buffer.from([0, 128, 255]));
    const timer = setTimeout(() => r.end('timeout'), 3500);
    r.on('close', () => { clearTimeout(timer); if (streamResponse === r) streamResponse = null; });
    return;
  }
  if (pathname === '/finish') {
    streamResponse?.end(Buffer.from([1, 2, 3]));
    return send('text/plain', 'ok');
  }
  if (pathname === '/api') return send('application/json', JSON.stringify({ a: q.headers['x-a'] ?? null, m: q.method, extra: q.headers['x-extra'] ?? null }));
  if (pathname === '/echo') return send('text/html', `<title>Echo</title><pre id=o>${q.method} ${q.headers['content-type'] ?? ''}\n${body}</pre>`);
  if (pathname === '/cookie') return send('text/html', `<title>Cookie</title><pre id=o>${q.headers.cookie ?? ''}</pre>`, 200, { 'set-cookie': ['sid=abc; HttpOnly; Path=/', 'theme=dark; Path=/'] });
  if (pathname === '/ua') return send('text/plain', q.headers['user-agent']);
  if (pathname === '/redirect') return send('text/plain', '', 302, { location: '/two' });
  if (pathname === '/slow') return setTimeout(() => send('text/html', '<title>Slow</title>slow'), Number(searchParams.get('ms') ?? 300));
  if (pathname === '/file') return send('text/plain', 'file body', 200, { 'content-disposition': 'attachment; filename="report.txt"' });
  if (pathname === '/m.js') return send('text/javascript', `import { x } from './n.js'; export const hi = s => 'hello ' + s + x;`);
  if (pathname === '/n.js') return send('text/javascript', `export const x = '!'; export default 5;`);
  if (MODULES[pathname] !== undefined) return send(pathname.endsWith('.json') ? 'application/json' : 'text/javascript', MODULES[pathname]);
  if (/^\/Liberation(Mono|Sans)-Regular\.ttf$/.test(pathname))
    return send('font/ttf', await readFile(new URL('../fonts' + pathname, import.meta.url)));
  if (pathname === '/timed-text.vtt') return send('text/vtt', [
    'WEBVTT',
    'first\n00:00.000 --> 00:01.250\nstart',
    'seconds\n00:60.000 --> 01:03.000\ninvalid seconds',
    'minutes\n60:00.000 --> 60:03.000\ninvalid minutes',
    'hours\n1:00:00.000 --> 1:00:03.000\nshort hours',
    'last\n01:00:00.000 --> 01:00:02.500\nend',
  ].join('\n\n') + '\n');
  if (pathname === '/timed.css') return send('text/css','body{color:navy}');
  if (pathname === '/404') return send('text/html', 'nope', 404);
  if (PAGES[pathname]) return send('text/html', PAGES[pathname]);
  send('text/plain', 'missing', 404);
}).listen(0, '127.0.0.1');
server.on('upgrade', (request, socket, head) => {
  const ws = new WebSocketConnection(request, socket, head);
  ws.onmessage = text => ws.send(text + '!');
});
await new Promise(f => server.once('listening', f));
const base = `http://127.0.0.1:${server.address().port}`;

// ----------------------------------------------------------------- tests
const T = {};
T.variableRestyles = variableRestyles;
T.mediaCapabilityReporting = fixture => mediaCapabilityReporting(fixture, base);
T.webglBufferTransfer = webglBufferTransfer;
T.moduleAttributeOrder = fixture => moduleAttributeOrder(fixture, base);
T.moduleGraphOrder = fixture => moduleGraphOrder(fixture, base);
T.browserCapabilities = fixture => browserCapabilities(fixture, base);
T.inspectorDetachedSubtree = inspectorDetachedSubtree;
T.inspectorViewport = inspectorViewport;
T.liveNavigationTiming = fixture => liveNavigationTiming(fixture, base);
T.debuggerScriptIdentity = fixture => debuggerScriptIdentity(fixture, base);
T.debuggerSessionBreakpoints = debuggerSessionBreakpoints;
T.scriptExecution = async ({page,context}) => {
  const session = await context.newCDPSession(page);
  const html = '<!doctype html><body><noscript><b>hello</b></noscript>' +
    '<button onclick="this.textContent=123">GO</button><script>window.ran=7</script>';
  for (const value of [true,false]) {
    await session.send('Emulation.setScriptExecutionDisabled', {value});
    await page.goto('data:text/html,' + encodeURIComponent(html));
    const result = await page.evaluate(() => {
      const button = document.querySelector('button');
      button.click();
      const script = document.createElement('script');
      script.textContent = 'window.added=true';
      document.body.append(script);
      return [window.ran || 0, !!window.added, button.textContent, document.body.innerText,
        document.querySelector('noscript').childElementCount, matchMedia('(scripting:none)').matches];
    });
    assert.deepEqual(result, value ? [0,false,'GO','helloGO',1,true] : [7,true,'123','123',0,false]);
  }
  await session.detach();
};

Object.assign(T, domAcceptance(base), shadowMutations);
T.shadowReflectionPages = options => shadowMutations.shadowReflectionPages(options,base);
Object.assign(T, { richComposition, compositionHistory, editEvents, fillFocus, handledFill });
Object.assign(T, { caretLines, liveTextSelection, composedRemoval, selectionVisibility, inlineMovement, backwardDrag, selectionColors });
Object.assign(T, { editingTreeSteps, editingListJoin, editingBlockJoins, editingSelectionChange, formattingSteps });

T.listBoxArrows = async ({page}) => {
  await page.setContent('<!doctype html><select multiple size=4>' +
    '<option>A</option><option>B</option><option>C</option><option>D</option><option>E</option></select>');
  const list = page.locator('select');
  await list.focus();
  for (const [mode,expected] of [
    ['horizontal-tb','ACBB'], ['vertical-lr','BBAC'], ['vertical-rl','BBCA'],
    ['sideways-lr','BBAC'], ['sideways-rl','BBCA']
  ]) {
    await list.evaluate((s,mode) => { s.style.writingMode = mode; }, mode);
    const arrows = ['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'];
    for (const [index,key] of arrows.entries()) {
      await list.evaluate(s => { s.selectedIndex = 1; });
      await page.keyboard.press(key);
      assert.equal(await list.inputValue(), expected[index], mode+' '+key);
    }
    await list.evaluate(s => { s.selectedIndex = 3; s.scrollTop = s.scrollLeft = 0; });
    await page.keyboard.press(arrows[expected.indexOf('C')]);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.deepEqual(await list.evaluate(s => Array.from(s.selectedOptions, o => o.value)), ['E'], mode);
    const [x,y] = await list.evaluate(s => [s.scrollLeft,s.scrollTop]);
    if (mode === 'horizontal-tb') assert(y>0 && x===0, mode);
    else assert(y===0 && (mode.endsWith('-rl') ? x<0 : x>0), mode);
  }
};
T.sliderWritingModes = async ({page}) => {
  // Left, right, up and down must move the same thumb the pointer grabs.
  await page.setContent('<!doctype html><input type=range>');
  const input = page.locator('input');
  for (const [mode, dir, arrows, clicks] of [
    ['horizontal-tb', 'ltr', [49,51,51,49], [27,77]],
    ['horizontal-tb', 'rtl', [51,49,51,49], [73,23]],
    ['vertical-rl', 'ltr', [49,51,49,51], [27,77]],
    ['vertical-lr', 'rtl', [49,51,51,49], [73,23]],
    ['sideways-rl', 'ltr', [49,51,49,51], [27,77]],
    ['sideways-lr', 'ltr', [51,49,51,49], [73,23]],
    ['sideways-lr', 'rtl', [51,49,49,51], [27,77]],
  ]) {
    await input.evaluate((n, [mode, dir]) => {
      n.style.writingMode = mode;
      n.style.direction = dir;
    }, [mode,dir]);
    await input.focus();
    const values = [];
    for (const key of ['ArrowLeft','ArrowRight','ArrowUp','ArrowDown']) {
      await input.evaluate(n => n.value = 50);
      await page.keyboard.press(key);
      values.push(Number(await input.inputValue()));
    }
    assert.deepEqual(values, arrows, mode + ' ' + dir);
    const {x,y,width,height} = await input.boundingBox();
    const horizontal = mode === 'horizontal-tb';
    assert.deepEqual([width,height], horizontal ? [129,16] : [16,129]);
    const point = at => horizontal ? [x + at, y + 8] : [x + 8, y + at];
    await page.mouse.click(...point(38));
    assert.equal(Number(await input.inputValue()), clicks[0], mode + ' ' + dir);
    await page.mouse.move(...point(42));
    await page.mouse.down();
    await page.mouse.move(...point(95), {steps:3});
    await page.mouse.up();
    assert.equal(Number(await input.inputValue()), clicks[1], mode + ' ' + dir);
  }
};
T.motionTransforms = async ({ page }) => {
  await page.setContent(`<style>
    div { width:80px; height:40px }
    @keyframes slide { from { transform:translateX(10px) } to { transform:translateY(60px) } }
    #slide { animation:slide 1s linear both paused }
    #turn { transform:scale(1); transition:transform 1s linear }
  </style><div id=slide></div><div id=turn></div><div id=target></div>`);
  const result = await page.evaluate(() => {
    const read = e => new DOMMatrix(getComputedStyle(e).transform);
    const sample = (e, t, ms = 500) => {
      t.pause();
      t.currentTime = ms;
      const m = read(e);
      return [m.a, m.b, m.c, m.d, m.e, m.f].map(x => Math.round(x * 10000) / 10000 || 0);
    };
    const slide = document.querySelector('#slide');
    const turn = document.querySelector('#turn');
    const target = document.querySelector('#target');
    const css = sample(slide, slide.getAnimations()[0]);
    read(turn);
    turn.style.transform = 'rotate(90deg)';
    const transition = sample(turn, turn.getAnimations()[0]);
    const between = (from, to, ms) => {
      const t = target.animate({transform:[from, to]}, {duration:1000, fill:'both'});
      const frame = sample(target, t, ms);
      t.cancel();
      return frame;
    };
    return [css, transition,
      between('rotate(0deg)', 'rotate(1turn)', 750),
      between('scaleX(1)', 'scaleY(2)'),
      between('translateX(10%)', 'translateX(90px) scale(2)'),
      between('matrix(1,0,0,1,0,0)', 'matrix(-1,0,0,-1,50,0)')];
  });
  assert.deepEqual(result, [[1,0,0,1,5,30], [.7071,.7071,-.7071,.7071,0,0],
    [0,-1,1,0,0,0], [1,0,0,1.5,0,0], [1.5,0,0,1.5,49,0], [0,1,-1,0,25,0]]);
};
T.styleSheetLifetime = async ({page,context}) => {
  await page.setContent(`<!doctype html><style>
    @layer defaults, theme;
    @layer theme { .tile { margin-left:7px } }
    @layer defaults { .tile { margin-left:2px } }
    .tile > span { display:block }
  </style><style id="rules"></style>
  <div class="tile" style="padding-left:3px"><span></span></div>
  <aside></aside><iframe></iframe>`);
  await page.evaluate(() => {
    const root = document.querySelector('aside').attachShadow({mode:'open'});
    root.innerHTML = '<style>p{margin-left:11px}</style><p>child</p>';
    const other = document.querySelector('iframe').contentDocument;
    other.body.innerHTML = '<style>b{font-size:21px}</style><b>frame</b>';
  });
  const adopted = await page.evaluate(() => {
    const shadow = document.querySelector('aside').shadowRoot;
    const sheets = shadow.adoptedStyleSheets, first = new CSSStyleSheet(), last = new CSSStyleSheet();
    first.replaceSync('p { margin-left: 12px }');
    last.replaceSync('p { margin-left: 13px }');
    let called = false;
    Object.defineProperty(Array.prototype, '1', {
      configurable:true, set() { called = true; }
    });
    try {
      shadow.adoptedStyleSheets = [first, last];
      sheets.pop();
      sheets.push(last);
    } finally { delete Array.prototype[1]; }
    const result = [called, sheets === shadow.adoptedStyleSheets, sheets[1] === last,
      getComputedStyle(shadow.querySelector('p')).marginLeft];
    shadow.adoptedStyleSheets = [];
    return result;
  });
  assert.deepEqual(adopted, [false,true,true,'13px']);
  const session = real ? null : await context.newCDPSession(page);
  const targetId = session && (await session.send('Target.getTargetInfo')).targetInfo.targetId;
  const samples = [];
  try {
    for(let i=0;i<5;i++){
      const values = await page.evaluate(start => {
        const rules=document.getElementById('rules');
        const el=document.querySelector('.tile'), span=el.firstChild;
        // Each replacement changes the rule and its source text. A stale
        // rule can keep the entire stylesheet alive after the node is gone.
        const padding = start < 300 ? '' : '/*' + 'x'.repeat(4096) + '*/';
        for(let i=start;i<start+150;i++){
          rules.textContent = padding + '.tile > span { width:' + i + 'px }';
          if(getComputedStyle(span).width !== i+'px') throw Error('Wrong width at '+i);
        }
        const child=document.querySelector('aside').shadowRoot.querySelector('p');
        const frame=document.querySelector('iframe').contentWindow;
        return [getComputedStyle(el).marginLeft,getComputedStyle(el).paddingLeft,
          getComputedStyle(child).marginLeft,frame.getComputedStyle(frame.document.querySelector('b')).fontSize,
          getComputedStyle(span).width,span.matches('.tile > span')];
      },i*150);
      assert.deepEqual(values,['7px','3px','11px','21px',(i*150+149)+'px',true]);
      if(session){
        await session.send('Kitesurf.boaForceCollect',{targetId});
        const stats=await session.send('Kitesurf.getMemoryStats',{targetId});
        samples.push([stats.declarations, stats.textBytes]);
      }
    }
    if(session) {
      // Retaining the discarded sheets would add 600 declarations and
      // over 3 MiB of UTF-16 data between the first and last samples.
      const [rules,bytes] = samples[0];
      assert(samples.every(([n,b]) => n-rules < 300 && b-bytes < 2*1024*1024), JSON.stringify(samples));
    }
  } finally { await session?.detach(); }
};
T.viewTimelineGeometry = async ({page}) => {
  const values = await page.evaluate(async () => {
    document.body.innerHTML = `<div style="width:100px;height:500px;overflow:auto">
      <div style="height:550px"></div>
      <div style="height:550.5px">
        <div style="height:150px"></div>
        <div style="position:sticky;height:200px">
          <div style="position:relative;top:50px;height:100px"></div>
        </div>
      </div>
      <div style="height:550px"></div>
    </div>`;
    const scroller = document.body.firstElementChild;
    const sticky = scroller.children[1].lastElementChild, subject = sticky.firstElementChild;
    const timeline = new ViewTimeline({subject});
    const edge = rangeStart => subject.animate({opacity:[.2,1]}, {timeline,rangeStart});
    const enter = edge('entry-crossing 100%'), leave = edge('exit-crossing 0%');
    await Promise.all([enter.ready, leave.ready]);
    const samples = [];
    for (const [top, bottom, scroll] of [[0,null,0],[0,null,850],[450,null,0],[null,-150,0],[null,450,0]]) {
      sticky.style.top = top === null ? 'auto' : top + 'px';
      sticky.style.bottom = bottom === null ? 'auto' : bottom + 'px';
      scroller.scrollTop = scroll;
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const a = timeline.startOffset.value, b = timeline.endOffset.value;
      const offset = anim => Math.round((a + (b-a)*anim.startTime.value/100)*100)/100;
      samples.push([a,offset(enter),offset(leave),b]);
    }
    return samples;
  });
  assert.deepEqual(values, [
    [250,350,950.5,1050.5], [250,350,950.5,1050.5], [250,550.5,950.5,1050.5],
    [100,350,750,850], [100,200,600,850],
  ]);
};

T.scrollTimelineOverflow = async ({page}) => {
  const values = await page.evaluate(async () => {
    document.body.innerHTML = `<div style="position:relative;width:120px;height:100px;overflow:auto">
      <div style="height:100px;overflow:auto">
        <div style="height:200px">
          <div style="position:absolute;top:300px;width:10px;height:100px"></div>
        </div>
      </div>
    </div>`;
    const outer = document.body.firstElementChild, inner = outer.firstElementChild;
    const timeline = new ScrollTimeline({source:inner});
    const samples = [];
    for (const position of ['static','relative','static']) {
      inner.style.position = position;
      inner.scrollTop = 60;
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      samples.push([outer.scrollHeight,inner.scrollHeight,timeline.currentTime.value]);
    }
    return samples;
  });
  assert.deepEqual(values, [[400,200,60],[100,400,20],[400,200,60]]);
};

T.scrollTimelineRates = async ({page}) => {
  const values = await page.evaluate(async () => {
    document.body.innerHTML = '<div style="width:100px;height:100px;overflow:auto"><div style="height:500px"></div></div><div></div>';
    const [el, box] = document.querySelectorAll('body > div');
    const next = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const timeline = new ScrollTimeline({source:el});
    el.scrollTop = 100;
    await next();
    const anim = box.animate([{opacity:.2}, {opacity:1}], {timeline, fill:'both'});
    const out = [];
    const read = () => out.push([String(timeline.currentTime), String(anim.currentTime),
      String(anim.startTime), anim.playbackRate, anim.pending, anim.playState]);
    await anim.ready;
    read();
    anim.playbackRate = 2;
    read();
    anim.updatePlaybackRate(1);
    read();
    await anim.ready;
    read();
    anim.reverse();
    read();
    await anim.ready;
    read();
    el.scrollTop = 300;
    await next();
    read();
    anim.finish();
    read();
    anim.cancel();
    read();
    return out;
  });
  assert.deepEqual(values, [
    ['25%', '25%', '0%', 1, false, 'running'],
    ['25%', '50%', '0%', 2, false, 'running'],
    ['25%', '50%', '0%', 2, true, 'running'],
    ['25%', '50%', '-25%', 1, false, 'running'],
    ['25%', '50%', 'null', 1, true, 'running'],
    ['25%', '75%', '100%', -1, false, 'running'],
    ['75%', '25%', '100%', -1, false, 'running'],
    ['75%', '0%', '75%', -1, false, 'finished'],
    ['75%', 'null', 'null', -1, false, 'idle'],
  ]);
};

T.scrollTimelines = async ({page}) => {
  const values = await page.evaluate(async () => {
    document.body.innerHTML = '<div style="width:100px;height:100px;overflow:auto"><div style="height:500px"></div></div><div></div>';
    const [el, box] = document.querySelectorAll('body > div');
    const next = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const timeline = new ScrollTimeline({source:el});
    const anim = box.animate([{opacity:.2}, {opacity:1}], {timeline, fill:'both'});
    await anim.ready;
    const out = [];
    async function read() {
      await next();
      out.push([el.scrollTop, String(timeline.currentTime), String(anim.currentTime),
        String(anim.effect.getComputedTiming().localTime), getComputedStyle(box).opacity, anim.playState]);
    }
    for (const n of [100, 400, 200, 0, 320]) {
      el.scrollTop = n;
      await read();
    }
    el.style.overflow = 'visible';
    await read();
    el.style.overflow = 'auto';
    await read();
    el.firstChild.style.height = '900px';
    await read();
    anim.pause();
    await anim.ready;
    el.scrollTop = 80;
    await read();
    anim.play();
    await anim.ready;
    await read();
    el.scrollTop = 160;
    await read();
    anim.cancel();
    return out;
  });
  assert.deepEqual(values, [
    [100, '25%', '25%', '25%', '0.4', 'running'],
    [400, '100%', '100%', '100%', '1', 'finished'],
    [200, '50%', '50%', '50%', '0.6', 'running'],
    [0, '0%', '0%', '0%', '0.2', 'running'],
    [320, '80%', '80%', '80%', '0.84', 'running'],
    [0, 'null', 'null', 'null', '1', 'running'],
    [320, '80%', '80%', '80%', '0.84', 'running'],
    [320, '40%', '40%', '40%', '0.52', 'running'],
    [80, '10%', '40%', '40%', '0.52', 'paused'],
    [80, '10%', '10%', '10%', '0.28', 'running'],
    [160, '20%', '20%', '20%', '0.36', 'running'],
  ]);
};

T.motionLayout = async ({page}) => {
  const samples = await page.evaluate(() => {
    const box = document.body.appendChild(document.createElement('main'));
    box.style.cssText = 'width:200px;height:120px';
    const animate = (style, from, to) => {
      const el = box.appendChild(document.createElement('div'));
      el.style.cssText = style;
      const animation = el.animate([from, to], {duration:1000, fill:'both'});
      animation.pause();
      return {el, animation};
    };
    const relative = animate('', {width:'10%', height:'25%'}, {width:'90%', height:'75%'});
    const intrinsic = animate('contain:size', {containIntrinsicSize:'20px 10px'}, {containIntrinsicSize:'100px 50px'});
    const ratio = animate('width:100px', {aspectRatio:'1 / 1'}, {aspectRatio:'4 / 1'});
    const pop = box.appendChild(document.createElement('div'));
    pop.popover = 'manual';
    pop.style.cssText = 'display:block;width:40px;height:40px';
    pop.showPopover();
    void pop.offsetWidth;
    pop.style.transition = 'overlay 1s linear allow-discrete';
    pop.hidePopover();
    const [exit] = pop.getAnimations();
    exit.pause();
    const sample = t => {
      for (const {animation} of [relative, intrinsic, ratio]) animation.currentTime = t;
      exit.currentTime = t;
      const a = relative.el.getBoundingClientRect();
      return [a.width, a.height, intrinsic.el.getBoundingClientRect().height,
        getComputedStyle(intrinsic.el).containIntrinsicSize,
        ratio.el.getBoundingClientRect().height, getComputedStyle(pop).overlay];
    };
    const before = [sample(0), sample(250), sample(500)];
    box.style.cssText = 'width:300px;height:200px';
    return [...before, sample(500), sample(750), sample(1000)];
  });
  assert.deepEqual(samples, [
    [20, 30, 10, '20px 10px', 100, 'auto'],
    [60, 45, 20, '40px 20px', 70.703125, 'auto'],
    [100, 60, 30, '60px 30px', 50, 'auto'],
    [150, 100, 30, '60px 30px', 50, 'auto'],
    [210, 125, 40, '80px 40px', 35.34375, 'auto'],
    [270, 150, 50, '100px 50px', 25, 'none'],
  ]);
};

T.gapRules = async ({page}) => {
  const values = await page.evaluate(() => {
    const target = document.body.appendChild(document.createElement('div'));
    target.style.cssText = 'columns:2;column-rule-style:solid;row-rule-style:solid';
    function sample(name, base, from, to, composite = 'replace') {
      target.style[name] = base;
      const animation = target.animate([{[name]: from}, {[name]: to}], {duration:100, fill:'both', composite});
      animation.pause();
      const result = [0,50,100].map(time => {
        animation.currentTime = time;
        return getComputedStyle(target)[name];
      });
      animation.cancel();
      return result;
    }
    return [
      sample('columnRuleWidth', '1px', 'repeat(2, 10px, 30px)', 'repeat(2, 11px)'),
      sample('rowRuleWidth', 'repeat(auto, 10px, 20px)', 'repeat(auto, 1px, 2px, 3px)', 'repeat(auto, 1px, 2px, 3px)', 'add')[1],
      sample('columnRuleColor', 'black', 'red', 'blue, yellow')[1],
      sample('rowRuleInsetJunctionStart', '0px', 'initial', '-40%'),
    ];
  });
  assert.deepEqual(values, [
    ['10px, 30px, 10px, 30px', '10px, 20px, 10px, 20px', '11px, 11px, 11px, 11px'],
    'repeat(auto, 11px, 22px, 13px, 21px, 12px, 23px)',
    'rgb(128, 0, 128), rgb(255, 128, 0)',
    ['0%', '-20%', '-40%'],
  ]);
};

// The pinned position helper has no examples for <position>. Exercise
// parsing, writes and both reads directly, retaining the specified value.
T.typedPositions = async ({page}) => {
  const values = ['initial','center','right','20%','left top','top 3px right 4px','30px 60%'];
  const result = await page.evaluate(inputs => {
    const el = document.body.appendChild(document.createElement('div'));
    const map = el.attributeStyleMap;
    return ['background-position','object-position'].map(property => {
      const pairs = inputs.map(text => {
        map.set(property,CSSStyleValue.parse(property,text));
        return [String(map.get(property)),String(el.computedStyleMap().get(property))];
      });
      const invalid = [];
      for (const text of ['top bottom','10px 20px 30px']) {
        try { map.set(property,text); } catch (e) { invalid.push([e.name,String(map.get(property))]); }
      }
      return {pairs,invalid};
    });
  },values);
  assert.deepEqual(result,['0% 0%','50% 50%'].map(initial => ({
    pairs:[['initial',initial],['center center','50% 50%'],['right center','100% 50%'],
      ['20% center','20% 50%'],['left top','0% 0%'],['right 4px top 3px','calc(100% - 4px) 3px'],
      ['30px 60%','30px 60%']],
    invalid:[['TypeError','30px 60%'],['TypeError','30px 60%']],
  })));
};

// The two ranges on either side of the missing comma in the pinned
// CSS syntax file must both work, without admitting the gap between.
T.identifierBoundaries = async ({page}) => {
  const result = await page.evaluate(() => {
    const style = document.createElement('div').style;
    style.animationName = 'f\ud800oo';
    const surrogate = style.animationName;
    const accepted = [0x203e,0x203f,0x2040,0x2041,0x206f,0x2070,0x218f,0x2190,0x10000,0x1ffff].map(cp => {
      style.animationName = 'before';
      const name = 'f'+String.fromCodePoint(cp)+'oo';
      style.animationName = name;
      return style.animationName === name;
    });
    return {accepted,surrogate};
  });
  assert.equal(result.surrogate,'f\ufffdoo');
  assert.deepEqual(result.accepted,[false,true,true,false,false,true,true,false,true,true]);
};

T.containerContrast = async ({page}) => {
  const component = 'calc(1 + (sign(20cqw - 10px) * 1))';
  await page.setViewportSize({width:120,height:40});
  await page.setContent(`<!doctype html><style>
    body{margin:0;background:red}
    section{container-type:inline-size}
    div{height:20px;background:contrast-color(color(srgb ${component} ${component} ${component}))}
    </style><section><div></div></section><section><div></div></section>`);
  for (const widths of [[10,100],[100,10],[10,100]]) {
    const computed = await page.evaluate(sizes => {
      const blocks = Array.from(document.querySelectorAll('section'));
      blocks.forEach((block,i) => block.style.width = sizes[i] + 'px');
      return blocks.map(block => getComputedStyle(block.firstChild).backgroundColor);
    },widths);
    assert.deepEqual(computed,widths.map(w => w === 10 ? 'rgb(255, 255, 255)' : 'rgb(0, 0, 0)'));
    const rgb = colors(await page.screenshot(),120,40);
    for (const [i,w] of widths.entries()) {
      assert.equal(rgb.readUIntBE(3*((10+i*20)*120+5),3),w === 10 ? 0xffffff : 0);
    }
  }
};

T.gradientInterpolation = async ({page}) => {
  // At x=100 in a 201px image the center of the pixel is exactly halfway.
  const cases = [
    ['in hsl longer hue, red, blue', 0x00ff00],
    ['in hsl longer hue, red, red', 0x00ffff],
    ['in hsl increasing hue, blue, red', 0xff00ff],
    ['in hsl decreasing hue, blue, red', 0x00ff00],
    ['in srgb, rgb(none 255 none), yellow', 0xffff00],
    ['in srgb-linear, black, white', 0xbcbcbc],
    // A 25% midpoint gives the second stop sqrt(0.5) weight at x=50%.
    // Chromium 159 agrees in color-mix(), but reverses this gradient's arc.
    ['in hsl longer hue, red, 25%, blue', 0x00ffd3],
  ];
  const height = 8*cases.length;
  await page.setViewportSize({width:201,height});
  await page.setContent('<!doctype html><style>body{margin:0}div{height:8px}</style>' +
    cases.map(([css]) => `<div style="background:linear-gradient(to right ${css})"></div>`).join(''));
  const rgb = colors(await page.screenshot(),201,height);
  for (const [row,[css,want]] of cases.entries()) {
    const got = rgb.readUIntBE(3*((row*8+4)*201+100),3);
    for (const shift of [0,8,16]) {
      assert.ok(Math.abs((got >> shift & 255) - (want >> shift & 255)) <= 1, css + ' gave #' + got.toString(16));
    }
  }
};

T.inlineEdgeBaselines = async ({page}) => {
  await page.setContent(`<!doctype html><style>
    body{font:16px/1 serif}
    main{display:inline-block;font:10px/1 serif}
    span{vertical-align:top}
    </style>a<main>b<span>c</span></main>`);
  const result=await page.evaluate(()=>{
    const box=document.querySelector('main'), child=box.querySelector('span');
    const capture=()=>[box.offsetTop,box.offsetHeight];
    const small=capture();
    child.style.fontSize='20px';
    const top=capture();
    child.style.display='inline-block';
    const atomicTop=capture();
    child.style.verticalAlign='bottom';
    const atomicBottom=capture();
    child.style.display='inline';
    const bottom=capture();
    return {small,top,atomicTop,bottom,atomicBottom};
  });
  assert.equal(result.top[0],result.small[0]);
  assert.equal(result.top[1],20);
  assert.deepEqual(result.top,result.atomicTop);
  assert.deepEqual(result.bottom,result.atomicBottom);
  assert.ok(result.bottom[0]<result.top[0]);
};

T.flexColumnBaselines = async ({page}) => {
  await page.setContent(`<!doctype html><style>
    main{display:flex;flex-direction:column;width:80px;height:60px;align-items:baseline}
    i{height:20px;line-height:1;font-family:monospace;font-style:normal;writing-mode:vertical-rl}
    </style><main><i style="width:30px;font-size:10px">a</i><i style="width:46px;font-size:16px">a</i><i style="width:22px;font-size:12px">a</i></main>`);
  const positions = await page.evaluate(() => {
    const box=document.querySelector('main');
    const offsets=()=>Array.from(box.children,el=>el.getBoundingClientRect().left-box.getBoundingClientRect().left);
    const first=offsets();
    box.style.alignItems='last baseline';
    const last=offsets();
    box.style.flexWrap='wrap-reverse';
    const reversed=offsets();
    box.style.alignItems='baseline';
    box.style.flexWrap='nowrap';
    box.children[1].style.writingMode='vertical-lr';
    box.children[2].style.writingMode='horizontal-tb';
    const mixed=offsets();
    box.dir='rtl';
    return [first,last,reversed,mixed,offsets()];
  });
  assert.deepEqual(positions,[[47,34,56],[13,0,22],[47,34,56],[50,0,8],[33,0,58]]);
};

T.gridTrackFontUnits = async ({page}) => {
  await page.setContent(`<!doctype html><style>
    main{font:15px monospace}
    section{display:inline-grid;grid-template-columns:repeat(4,calc(2ch + 1px))}
    article{display:grid;width:9ch;grid-template-columns:repeat(auto-fill,2ch)}
    article i{font:10px serif;height:5px}
    aside{width:2ch}
    </style><main><section></section><aside></aside>
    <article><i></i><i></i><i></i><i></i><i></i></article></main>`);
  const result=await page.evaluate(()=>{
    const grid=document.querySelector('section'), rows=document.querySelector('article');
    const capture=()=>{
      const unit=document.querySelector('aside').getBoundingClientRect().width;
      return [grid.getBoundingClientRect().width,4*(unit+1),rows.lastElementChild.offsetTop-rows.firstElementChild.offsetTop];
    };
    const mono=capture();
    document.querySelector('main').style.fontFamily='serif';
    rows.style.width='11ch';
    return [mono,capture()];
  });
  for (const [actual,expected] of result) assert.equal(actual,expected);
  assert.notEqual(result[0][0],result[1][0]);
  assert.deepEqual(result.map(r=>r[2]),[5,0]);
};

// Chromium 159 needs --chromium-experimental for Grid Lanes.
T.gridLaneReversal = async ({page}) => {
  await page.setContent(`<!doctype html><style>
    main{display:grid-lanes;width:100px;height:100px;gap:4px}
    i{display:block;width:20px;height:20px}
    </style><main><i></i><i></i><i></i><i></i></main>`);
  const positions = await page.evaluate(() => {
    const box=document.querySelector('main'), result=[];
    for (const axis of ['column','row']) {
      box.style.gridTemplateColumns=axis==='column'?'20px 20px':'none';
      box.style.gridTemplateRows=axis==='row'?'20px 20px':'none';
      for (const flags of ['', ' track-reverse', ' fill-reverse', ' fill-reverse track-reverse', '']) {
        box.style.gridLanesDirection=axis+flags;
        const origin=box.getBoundingClientRect();
        result.push(Array.from(box.children,el => {
          const r=el.getBoundingClientRect();
          return [r.x-origin.x,r.y-origin.y];
        }));
      }
    }
    return result;
  });
  const forward = [[0,0],[24,0],[0,24],[24,24]];
  const columns = [forward, [[24,0],[0,0],[24,24],[0,24]],
    [[0,80],[24,80],[0,56],[24,56]], [[24,80],[0,80],[24,56],[0,56]], forward];
  const rows = columns.map(items => items.map(([x,y])=>[y,x]));
  assert.deepEqual(positions,[...columns,...rows]);
};

T.gridLaneOpenings = async ({page}) => {
  await page.setContent(`<!doctype html><style>
    main{display:grid-lanes;grid-lanes-pack:dense;grid-template-columns:repeat(3,50px);fit-tolerance:0;gap:4px}
    i{display:block;height:20px}
    i:nth-child(2){height:60px}
    i:nth-child(4){grid-column:span 3;height:10px}
    i:nth-child(5){height:36px}
    </style><main><i></i><i></i><i></i><i></i><i></i><i></i></main>`);
  const positions=await page.evaluate(()=>{
    const box=document.querySelector('main');
    const capture=()=>{
      const origin=box.getBoundingClientRect();
      return Array.from(box.children,el=>{
        const r=el.getBoundingClientRect();
        return [r.left-origin.left,r.top-origin.top];
      }).slice(-3);
    };
    const exact=capture();
    box.children[4].style.height='37px';
    const overflow=capture();
    box.style.gridLanesDirection='column track-reverse';
    return [exact,overflow,capture()];
  });
  // Backfilling must reserve both gutters and leave the normal cursor alone.
  assert.deepEqual(positions,[
    [[0,64],[0,24],[108,24]],
    [[0,64],[0,78],[0,24]],
    [[0,64],[108,78],[108,24]],
  ]);
};

T.gridLaneDistances = async ({page}) => {
  await page.setContent(`<!doctype html><style>
    main{display:grid-lanes;grid-template-columns:40px 40px;gap:4px}
    i{display:block;height:20px;grid-column:2}
    i:first-child{grid-column:1;height:56px}
    i:nth-child(4){grid-column:span 2;height:10px}
    i:last-child{grid-column:1;height:10px}
    </style><main><i></i><i></i><i></i><i></i><i></i></main>`);
  const sizes = await page.evaluate(() => {
    const box=document.querySelector('main');
    const measure=() => {
      const r=box.getBoundingClientRect();
      return [r.height,...Array.from(box.children,el=>el.getBoundingClientRect().top-r.top)];
    };
    const forward=measure();
    box.style.gridLanesDirection='column fill-reverse';
    const reversed=measure();
    box.firstElementChild.style.height='30px';
    return [forward,reversed,measure()];
  });
  // The spanning child must follow the taller stack, even after it changes.
  assert.deepEqual(sizes,[[84,0,0,24,60,74],[84,28,64,40,14,0],[72,42,52,28,14,0]]);
};

T.gradientEdges = async ({page}) => {
  const missing = 'rgb(none 255 none)';
  const cases = [
    [`${missing} 75%, yellow`, 0xaaff00],
    [`${missing}, ${missing} 75%, yellow`, 0x00ff00],
    [`yellow, ${missing} 40%`, 0xffff00],
    [`yellow, ${missing} 40%, ${missing}`, 0x00ff00],
  ];
  await page.setViewportSize({width:201,height:32});
  await page.setContent('<!doctype html><style>body{margin:0}div{height:8px}</style>' +
    cases.map(([css]) => `<div style="background:linear-gradient(to right in srgb, ${css})"></div>`).join(''));
  const rgb = colors(await page.screenshot(),201,32);
  for (const [row,[css,want]] of cases.entries()) {
    const got = rgb.readUIntBE(3*((row*8+4)*201+100),3);
    assert.equal(got,want,css);
  }
};

T.systemColorPaint = async ({page}) => {
  await page.setViewportSize({width:80,height:40});
  await page.setContent(`<!doctype html><style>
    body{margin:0;background:white} section{height:20px;display:flex}
    div{width:20px} div:first-child{background:LinkText}
    div:nth-child(2){background:SelectedItem}
    div:nth-child(3){background:SelectedItemText}
    </style>` + ['light','dark'].map(scheme =>
      `<section style="color-scheme:${scheme}"><div></div><div></div><div></div><a href="/target">a</a></section>`).join(''));
  const links = await page.evaluate(() => Array.from(document.links, a => getComputedStyle(a).color));
  assert.deepEqual(links,['rgb(0, 0, 238)','rgb(158, 158, 255)']);
  const rgb = colors(await page.screenshot(),80,40);
  for (const [row,expected] of [[0x0000ee,0x1967d2,0xffffff],[0x9e9eff,0x99c8ff,0x3b3b3b]].entries()) {
    assert.deepEqual(expected.map((_,i) => rgb.readUIntBE(3*((10+row*20)*80+10+i*20),3)),expected);
  }
};

T.typedStyleValues = async ({ page }) => {
  await page.setContent(String.raw`<!doctype html><main style="--a\,b: 7px; padding-left: var(--a\,b);
    border-left: 5.65px none; font-size: 15px; transform: perspective(10em)"></main>`);
  const result = await page.evaluate(() => {
    const el = document.querySelector('main'), map = el.attributeStyleMap;
    const typed = el.computedStyleMap(), used = getComputedStyle(el);
    const count = new CSSMathSum(2, 3);
    map.set('column-count', count);
    count.values[0].value = 8;
    map.get('column-count').values[1].value = 9;
    const numbers = value => Array.from(value.values, term => term.value);
    const counts = [numbers(map.get('column-count')), numbers(new Map(map).get('column-count')[0]),
      typed.get('column-count').value];
    el.style.columnCount = '6';
    counts.push(map.get('column-count').value);
    const durations = [String(typed.get('animation-duration')), used.animationDuration];
    map.set('animation-duration', new CSSMathSum(CSS.s(1), CSS.ms(250)));
    durations.push(String(map.get('animation-duration')), used.animationDuration);
    const borders = [String(typed.get('border-left-width')), used.borderLeftWidth];
    el.style.borderLeftStyle = 'solid';
    borders.push(used.borderLeftWidth);
    let error;
    try { map.set('margin', CSS.px(3)); } catch (e) { error = e.name; }
    return { counts, durations, borders, error, padding:used.paddingLeft,
      transform:String(typed.get('transform')) };
  });
  assert.deepEqual(result, {
    counts:[[2, 3], [2, 3], 5, 6], durations:['auto', '0s', 'calc(1s + 0.25s)', '1.25s'],
    borders:['5px', '0px', '5px'], error:'TypeError', padding:'7px', transform:'perspective(150px)'
  });
};
T.styleChanges = async ({ page }) => {
  await page.setContent(`<!doctype html><style>
    main { width:240px }
    main > div:first-child { margin-left:3px }
    main > div:nth-child(even) { margin-left:6px }
  </style><main><div></div></main>`);
  const result = await page.evaluate(() => {
    const main=document.querySelector('main'), first=main.firstChild;
    const margins=()=>Array.from(main.children,el=>parseInt(getComputedStyle(el).marginLeft));
    const rows=[margins()];
    const second=main.appendChild(document.createElement('div'));
    rows.push(margins());
    main.prepend(second);
    rows.push(margins());
    document.querySelector('style').append('main > div:last-child { margin-left:9px }');
    rows.push(margins());
    const third=main.appendChild(document.createElement('div'));
    rows.push(margins());
    third.remove();
    rows.push(margins());
    // Consecutive changes leave obsolete computed values in the cascade.
    // A replacement sheet must transition from the last visible width.
    for (let i=0;i<100;i++) {
      first.style.width=(30+i)+'px';
      void first.offsetWidth;
    }
    first.style.width='';
    document.querySelector('style').textContent='main > div { width:229px; transition:width 1s linear }';
    const motion=first.getAnimations()[0];
    motion.pause();
    motion.currentTime=500;
    return [rows, first.offsetWidth];
  });
  assert.deepEqual(result, [[[3],[3,6],[3,6],[3,9],[3,6,9],[3,9]],179]);
  // Checking :has() during invalidation can read the previous class list.
  // Both selector matching and layout must see the new one immediately.
  await page.setContent(`<!doctype html><style>
    section:has(.marker) em { color:red }
    div:nth-child(even of .item) { height:31px }
  </style><main><div></div><div class=item></div><div class=item></div></main>`);
  assert.deepEqual(await page.evaluate(() => {
    const child = document.querySelector('main').lastElementChild;
    const state = () => [child.matches('.item'), child.offsetHeight];
    const seen = [state()];
    child.className = 'changed';
    seen.push(state());
    child.setAttributeNS(null, 'class', 'item');
    seen.push(state());
    child.removeAttribute('class');
    seen.push(state());
    return seen;
  }), [[true,31],[false,0],[true,31],[false,0]]);
};

// The variables WPT mixes real SVG attributes with defaults on elements
// built in the HTML namespace. Check inheritance and a live style object
// independently on SVG, including the fallback after a property is removed.
T.variablePresentationStroke = async ({page}) => {
  await page.setContent(`<!doctype html><svg width="120" height="60" style="--stroke:5px">
    <rect width="30" height="30" stroke="green" stroke-width="var(--stroke, 2px)"/>
    <rect x="40" width="30" height="30" stroke="green" stroke-width="var(--stroke, 2px)" style="--stroke:8px"/>
  </svg>`);
  const read = () => page.evaluate(() => {
    const root = document.querySelector('svg');
    const boxes = root.querySelectorAll('rect');
    const styles = Array.from(boxes, el => getComputedStyle(el));
    const widths = () => styles.map(s => s.getPropertyValue('stroke-width'));
    const changes = [widths()];
    root.style.setProperty('--stroke', '10px');
    changes.push(widths());
    boxes[1].style.removeProperty('--stroke');
    changes.push(widths());
    root.style.removeProperty('--stroke');
    changes.push(widths());
    return changes;
  });
  assert.deepEqual(await read(), [['5px','8px'],['10px','8px'],['10px','10px'],['2px','2px']]);
};

T.overflowAndListbox = async ({page}) => {
  await page.setContent(`<!doctype html>
    <style>div { overflow:var(--axes, hidden) }</style>
    <div></div><svg><rect style="overflow:var(--axes, hidden)"/></svg>
    <select multiple style="width:90px"><optgroup label="A">
      <option>1</option><option>much much longer text here</option>
    </optgroup></select>`);
  assert.deepEqual(await page.evaluate(() => {
    const styles = ['div','rect'].map(tag => getComputedStyle(document.querySelector(tag)));
    const axes = () => styles.map(s => [s.overflowX, s.overflowY]);
    const initial = axes();
    document.body.style.setProperty('--axes', 'scroll auto');
    return [initial, axes()];
  }), [[['hidden','hidden'],['hidden','hidden']],[['scroll','auto'],['scroll','auto']]]);
  // The text can overflow without widening the group or its other rows.
  assert.deepEqual(await page.evaluate(() => {
    const select = document.querySelector('select');
    const rows = [...select.querySelectorAll('optgroup,option')];
    return [rows.every(e => e.clientWidth === select.clientWidth),
      rows[1].scrollWidth === rows[1].clientWidth, rows[2].scrollWidth > rows[2].clientWidth];
  }), [true, true, true]);
  // An unrelated reflow can reuse the caption. A font change must
  // resize it, and an empty label still takes up a row.
  assert.deepEqual(await page.evaluate(() => {
    const group = document.querySelector('optgroup');
    const top = el => el.getBoundingClientRect().top;
    const caption = () => top(group.firstElementChild) - top(group);
    group.style.fontSize = '16px';
    const a = caption();
    document.querySelector('div').style.height = '9px';
    const b = caption();
    group.style.fontSize = '20px';
    const c = caption();
    group.removeAttribute('label');
    return [a, b, c, caption()];
  }), [20.1875, 20.1875, 25, 25]);
};

// Seek to distinct positions. The current declaration and values held by
// script must survive collection, while previous frame strings can go.
T.motionLifetime = async ({page,context}) => {
  await page.setContent('<style>body{margin:0}div{width:20px;height:20px}</style><div></div>');
  await page.evaluate(() => {
    const box=document.querySelector('div');
    const a=box.animate({transform:['translateX(0px)','translateX(256px)'],opacity:[0,1]},2048);
    a.pause();
    window.saved=[];
    window.seek=start=>{
      for (let i=start;i<start+64;i++) {
        a.currentTime=i;
        if (Math.abs(box.getBoundingClientRect().x-i/8)>.01) throw Error('Wrong position at '+i);
      }
      saved.push(String((start+63) / 2048));
    };
    window.position=()=>[box.getBoundingClientRect().x, +getComputedStyle(box).opacity, saved.slice()];
  });
  const c=await context.newCDPSession(page);
  const targetId=real ? null : (await c.send('Target.getTargetInfo')).targetInfo.targetId;
  const samples=[], expected=[];
  for (let start=0;start<1024;start+=64) {
    await page.evaluate(i=>seek(i),start);
    await c.send('HeapProfiler.collectGarbage');
    const [x,opacity,saved]=await page.evaluate(()=>position());
    const time=start+63;
    expected.push(String(time/2048));
    assert.deepEqual(saved,expected);
    assert.ok(Math.abs(x-time/8)<.01 && Math.abs(opacity-time/2048)<.00001);
    if (!real) samples.push((await c.send('Kitesurf.getMemoryStats',{targetId})).textBytes);
  }
  if (!real) assert.ok(samples.at(-1)-samples[4]<65536,JSON.stringify(samples));
  await c.detach();
};

// Results that a page no longer holds can go, and those it holds must
// keep their text while freed entries are written over.
T.resultLifetime = async ({page,context}) => {
  await page.evaluate(() => {
    window.kept=[];
    const text=i=>'A'.repeat(200)+i;
    const make={
      join:s=>[s,'x'].join('-'), replace:s=>s.replace('A','xy'),
      encode:s=>encodeURIComponent(s+'\u00e9'), base64:s=>atob(btoa(s)),
      escape:s=>escape(s+' '), wellFormed:s=>(s+'\ud800').toWellFormed(),
      codes:s=>String.fromCharCode(...s.slice(0,150).split('').map(c=>c.charCodeAt(0)),65+s.length%26),
    };
    window.go=start=>{
      for (const name in make) {
        for (let i=start;i<start+64;i++) make[name](text(i));
        kept.push([name,start,make[name](text(start))]);
      }
    };
    window.wrong=()=>kept.filter(([name,i,s])=>make[name](text(i))!==s).length;
  });
  const c=await context.newCDPSession(page);
  const targetId=real ? null : (await c.send('Target.getTargetInfo')).targetInfo.targetId;
  const samples=[];
  for (let start=0;start<1280;start+=64) {
    await page.evaluate(i=>go(i),start);
    await c.send('HeapProfiler.collectGarbage');
    if (!real) samples.push((await c.send('Kitesurf.getMemoryStats',{targetId})).textBytes);
  }
  assert.equal(await page.evaluate(()=>wrong()),0);
  if (!real) assert.ok(samples.at(-1)-samples[9]<100000,JSON.stringify(samples));
  await c.detach();
};

// Characters and pieces that hot code takes out of strings, in tasks of a
// page's own. The entries they used must serve the next task.
T.stringPieces = async ({page,context}) => {
  const c=await context.newCDPSession(page);
  const targetId=real ? null : (await c.send('Target.getTargetInfo')).targetInfo.targetId;
  const used=[];
  for (let round=0;round<6;round++) {
    const got=await page.evaluate(async () => {
      const text='abcdefghijkl\u00e9\u4e2d';
      const run=from=>{
        let n=0, last='';
        for (let i=from;i<from+20000;i++) {
          n+=text[i%14].length+text.charAt(i%5).length+text.slice(i%5,8).length+('x'+i).length;
          last=text[i%14]+text.slice(i%5,8).toUpperCase()+i.toString(36);
        }
        return [n,last];
      };
      const out=[];
      for (let i=0;i<4;i++) {
        await new Promise(resolve=>setTimeout(resolve));
        out.push(run(100000+i));
      }
      return out;
    });
    assert.deepEqual(got,[0,1,2,3].map(k=>{
      const i=119999+k, text='abcdefghijkl\u00e9\u4e2d';
      let n=0;
      for (let j=100000+k;j<=i;j++) n+=2+8-j%5+1+String(j).length;
      return [n,text[i%14]+text.slice(i%5,8).toUpperCase()+i.toString(36)];
    }));
    await c.send('HeapProfiler.collectGarbage');
    if (!real) used.push((await c.send('Kitesurf.getMemoryStats',{targetId})).usedSize);
  }
  if (!real) assert.ok(used.at(-1)-used[1]<4e6,JSON.stringify(used));
  await c.detach();
};

// Only selectors ignore case in a page without a doctype. What names one
// element by its id does not.
T.exactIds = async ({page}) => {
  for (const doctype of ['','<!doctype html>']) {
    await page.setContent(`${doctype}<p id=Abc></p><form id=Own></form><input id=one form=own><input id=two form=Own>
      <label for=ONE>Wrong</label><label for=one>Right</label><datalist id=List></datalist><input id=three list=list><input id=four list=List>`);
    assert.deepEqual(await page.evaluate(() => {
      const id=x=>document.getElementById(x)?.id??null, fragment=document.createDocumentFragment();
      fragment.append(document.createElement('i')); fragment.firstChild.id='Abc';
      return [id('abc'),id('Abc'),fragment.getElementById('abc'),fragment.getElementById('Abc')?.localName,
        one.form,two.form?.id,[...document.querySelectorAll('label')].map(l=>l.control?.id??null),three.list,four.list?.id,
        document.querySelector('#abc')!==null];
    }),[null,'Abc',null,'i',null,'Own',[null,'one'],null,'List',doctype==='']);
  }
  // An attribute of another namespace is no id.
  assert.deepEqual(await page.evaluate(() => {
    const p=document.querySelector('p'); p.setAttributeNS('urn:x','id','other');
    const q=document.createElement('p'); q.setAttributeNS('urn:x','id','lone'); document.body.append(q);
    return ['#Abc','#other','#lone'].map(s=>document.querySelector(s)===p).concat(document.getElementById('lone')===null,document.getElementById('Abc')===p);
  }),[true,false,false,true,true]);
};

// A rejection belongs to the document that made the promise. When that is
// gone, nobody is told.
T.removedFrameRejections = async ({page}) => {
  assert.deepEqual(await page.evaluate(async () => {
    const seen=window.seen=[], wait=()=>new Promise(resolve=>setTimeout(resolve,30));
    addEventListener('unhandledrejection',e=>{ seen.push('page '+e.reason); e.preventDefault(); });
    const frame=document.createElement('iframe');
    document.body.append(frame);
    const inner=frame.contentWindow;
    inner.eval("addEventListener('unhandledrejection',e=>{ parent.seen.push('frame '+e.reason); e.preventDefault(); })");
    inner.eval("Promise.reject('one')"); Promise.reject('two');
    await wait();
    inner.eval("Promise.reject('three')"); frame.remove(); Promise.reject('four');
    await wait();
    return seen.sort();
  }),['frame one','page four','page two']);
};

T.fixedDigits = async ({page}) => {
  const digits=()=>{
    const out=[];
    const values=[0,-0,0.5,1.5,2.5,1.005,1.45,8.345,9.995,99.999,0.000001,-0.001,-1.5,1e-7,5e-324,0.1,1/3,123.456,2**52+0.5,2**53,2**62,2**63,1e20,1e21,-1e22,2**-59,2**-60,2**-61,3*2**-70,2**-119,2**-120,1.7976931348623157e308,NaN,Infinity];
    for (const v of values) for (const d of [undefined,0,1,2,3,10,20,21,100]) out.push(v.toFixed(d));
    return out;
  };
  assert.deepEqual(await page.evaluate(digits),digits());
};

// A style read between starts must only work on what changed: with all earlier
// animations sampled again each time, this ran out of memory.
T.manyAnimations = async ({page}) => {
  const result=await page.evaluate(()=>{
    const kinds=[[{width:'10px'},{width:'2em'}],[{'--many':'1px'},{'--many':'3px'}],[{opacity:'1'},{opacity:'0'}],[{marginLeft:'4px'}],[{color:'red'},{color:'currentcolor'}]];
    const seen=new Set();
    for (let i=0;i<3000;i++) {
      const el=document.createElement('div'), frames=kinds[i%5];
      el.style.cssText='color:rgb(0, 0, 200);font-size:10px;margin-left:0;width:90px;--many:0px';
      document.body.append(el);
      for (let k=0;k<1+i%3;k++) { const a=el.animate(frames,1e7); if (i%2) { a.pause(); a.currentTime=5e6; } }
      const css=getComputedStyle(el);
      seen.add([i%5,i%2,css.width,css.getPropertyValue('--many'),css.opacity,css.marginLeft,css.color].join('|'));
      el.remove();
    }
    return [...seen].sort();
  });
  assert.deepEqual(result,[
    '0|0|10px|0px|1|0px|rgb(0, 0, 200)','0|1|15px|0px|1|0px|rgb(0, 0, 200)',
    '1|0|90px|1px|1|0px|rgb(0, 0, 200)','1|1|90px|3px|1|0px|rgb(0, 0, 200)',
    '2|0|90px|0px|1|0px|rgb(0, 0, 200)','2|1|90px|0px|0.5|0px|rgb(0, 0, 200)',
    '3|0|90px|0px|1|0px|rgb(0, 0, 200)','3|1|90px|0px|1|2px|rgb(0, 0, 200)',
    '3|1|90px|0px|1|3.5px|rgb(0, 0, 200)','3|1|90px|0px|1|3px|rgb(0, 0, 200)',
    '4|0|90px|0px|1|0px|rgb(255, 0, 0)','4|1|90px|0px|1|0px|rgb(128, 0, 0)']);
};

// Several effects on one element, changed one by one within one task.
T.animationSteps = async ({page}) => {
  const result=await page.evaluate(()=>{
    document.body.innerHTML='<p id=a style="width:20px;opacity:1"></p><p id=b style="width:30px;font-size:10px"></p>';
    const a=document.getElementById('a'), b=document.getElementById('b'), out=[];
    const read=()=>out.push([a,b].map(e=>{ const c=getComputedStyle(e); return [c.width,c.opacity,c.getPropertyValue('--step'),e.getAnimations().length].join(' '); }).join(', '));
    const hold=(e,frames)=>{ const x=e.animate(frames,1000); x.pause(); x.currentTime=500; return x; };
    const low=hold(a,{opacity:[0,0.4]}); read();
    const high=hold(a,{opacity:[0.8,1]}); read();
    const wide=hold(b,{width:['1em','3em']}); read();
    high.cancel(); read();                         // the lower one shows again
    high.play(); high.pause(); high.currentTime=0; read();
    low.effect.target=b; read();
    b.style.fontSize='20px'; read();
    b.remove(); read();
    b.style.fontSize='10px'; document.body.append(b); read();
    wide.effect=null; read();
    const custom=hold(b,[{'--step':'10px',composite:'add'},{'--step':'20px',composite:'add'}]); read();
    CSS.registerProperty({name:'--step',syntax:'<length>',inherits:false,initialValue:'5px'}); read();
    custom.currentTime=0; read();
    b.remove(); out.push(document.getAnimations().length);
    for (const x of [low,high,custom]) x.cancel();
    document.body.append(b); read();
    return out;
  });
  assert.deepEqual(result,[
    '20px 0.2  1, 30px 1  0','20px 0.9  2, 30px 1  0','20px 0.9  2, 20px 1  1','20px 0.2  1, 20px 1  1',
    '20px 0.8  2, 20px 1  1','20px 0.8  1, 20px 0.2  2','20px 0.8  1, 40px 0.2  2','20px 0.8  1,    0',
    '20px 0.8  1, 20px 0.2  2','20px 0.8  1, 30px 0.2  1','20px 0.8  1, 30px 0.2 20px 2',
    '20px 0.8 5px 1, 30px 0.2 20px 2','20px 0.8 5px 1, 30px 0.2 15px 2',1,'20px 1 5px 0, 30px 1 5px 0']);
};

// Compiled code takes a long loop over while it runs. The locals, operands
// and handlers of that moment must come along, in every kind of function.
T.runningLoops = async ({page,context}) => {
  const loops=()=>{
    const log=[], n=5000;
    const run=(name,f,...args)=>{ let r; try { r=f.apply({k:7},args); } catch (e) { r=`${e.name}: ${e.message}`; } log.push([name,r]); };
    run('locals',(a,b=3)=>{ let q=0; const o={x:1}; for (let i=0;i<n;i++) { q=(q+i*a+b)%9973; o.x^=q; } return [q,o.x]; },5);
    run('do',()=>{ let q=0, i=0; do { q+=i&7; i++; } while (i!==n); return q; });
    run('this and arguments',function() { let q=0; for (let i=0;i<n;i++) q+=this.k+arguments.length+arguments[4]; return q; },1,2,3,4,5);
    run('sloppy this',Function('n',`return [1].map(function() { let q=0; for (let i=0;i<n;i++) q+=typeof this==='object'?1:0; return q; },5)[0]`),n);
    run('closures',()=>{ const fs=[]; let q=0; for (let i=0;i<n;i++) { q+=i; if (i%1000===999) fs.push(()=>i+q); } return fs.map(f=>f()); });
    run('iterator closed',()=>{
      let closed=0, q=0;
      const it={[Symbol.iterator]:()=>({i:0,next() { return {value:this.i++,done:false}; },return() { closed++; return {}; }})};
      for (const x of it) { q+=x; if (x===n) break; }
      try { for (const x of it) { q-=x; if (x===n) throw new Error('out'); } } catch (e) { q+=e.message.length; }
      return [q,closed];
    });
    run('keys',()=>{ const o={}; for (let i=0;i<n;i++) o['k'+i]=i; let q=0; for (const k in o) q+=o[k]+k.length; return q; });
    run('finally',()=>{
      let q=0, last=0;
      const f=m=>{ try { for (let i=0;;i++) { try { q+=i; if (i===m) return i; } finally { last=i; } } } finally { q=-q; } };
      return [f(n),q,last];
    });
    run('caught each time',()=>{ let q=0; for (let i=0;i<n;i++) { try { if (i%5===0) null.x; q++; } catch (e) { q+=e.message.length; } } return q; });
    run('uncaught',()=>{ for (let i=0;;i++) if (i===n) throw new RangeError('at '+i); });
    run('nested',()=>{ let q=0; outer: for (let i=0;i<200;i++) { for (let j=0;;j++) { if (j>60) continue outer; if (i*j===9000) break outer; q+=i^j; } } return q; });
    run('constructor',()=>{ class A { constructor() { this.q=0; for (let i=0;i<n;i++) this.q+=i; } } return new A().q; });
    run('generator',()=>{ function* g() { for (let i=0;i<n;i++) if (i%1000===0) yield i; } return [...g()]; });
    return log;
  };
  assert.deepEqual(await page.evaluate(loops),loops());
  // Removed documents are collected while a script runs, for which its loop
  // has to go back to the interpreter.
  const c=await context.newCDPSession(page);
  const {result,exceptionDetails}=await c.send('Runtime.evaluate',{returnByValue:true,expression:`(function(a,...rest) {
    let q=0, frames=0, closed=0;
    const list={*[Symbol.iterator]() { try { for (let i=0;;i++) yield i; } finally { closed++; } }};
    try {
      for (const x of list) {
        q+=x+a+rest.length+arguments.length+this.k;
        if (x>=1000) {
          const frame=document.createElement('iframe');
          document.body.append(frame); frame.remove(); frames++;
        }
        if (x===4000) break;
      }
    } finally { q=-q; }
    return [q,frames,closed];
  }).call({k:7},5,6,7)`});
  assert.equal(exceptionDetails,undefined);
  assert.deepEqual(result.value,[-(4000*4001/2+4001*(5+2+3+7)),3001,1]);
  await c.detach();
};

// Each part makes 1 to 2 GB of values in one task, more than a page can have.
// Only what is still used may stay, wherever the script holds it.
T.garbageInTask = async ({page,context}) => {
  const parts=[
    ['arrays',() => { let q=0; for (let i=0;i<200000;i++) q+=new Array(1000).fill(i)[999]; return q; }],
    ['text',() => { let q=0; for (let i=0;i<500000;i++) q+=('v'.repeat(2000)+i).length; return q; }],
    ['bytes',() => { let q=0; for (let i=0;i<1500;i++) { const b=new Uint8Array(1e6); b[5]=i; q+=b[5]; } return q; }],
    ['kept',() => {
      const list=[], map=new Map, text=[]; let last=null;
      for (let i=0;i<150000;i++) {
        const o={i,b:new Array(1000).fill(i),up:last&&{i:last.i}};
        if (i%5000===0) { list.push(o); map.set('k'+i,{o}); text.push('t'+i+'x'.repeat(i%7)); }
        last=o;
      }
      return [list.map(o=>o.i+o.b[0]+o.b[999]+(o.up?.i??0)),[...map].map(([k,v])=>k+v.o.i),text.join()];
    }],
    ['closures',() => { const keep=[]; for (let i=0;i<150000;i++) { const a=new Array(1000).fill(i), f=()=>a[i%1000]; if (i%9999===0) keep.push(f); } return keep.map(f=>f()); }],
  ];
  const c=real?null:await context.newCDPSession(page);
  for (const [name,f] of parts) assert.deepEqual(await page.evaluate(f),f(),name);
  assert.deepEqual(await page.evaluate(async () => {
    const wait=async x=>{ await null; return x; };
    let q=0, o={n:0}; for (let i=0;i<20000;i++) { o={n:o.n+await wait(1),old:o.n}; q+=new Array(10000).fill(o.n)[i%7]; } return [q,o];
  }),[200010000,{n:20000,old:19999}]);
  if (!c) return;
  const {targetInfo:{targetId}}=await c.send('Target.getTargetInfo');
  await c.send('Kitesurf.boaForceCollect',{targetId});
  assert.ok((await c.send('Kitesurf.getMemoryStats',{targetId})).textBytes<8e6);
};

// Large arrays keep their room to grow when memory is freed inside the task.
// Otherwise nearly every new element doubles one and frees memory again.
T.arraysInTask = async ({page}) => {
  const got = await page.evaluate(() => {
    const t = performance.now(), a = [], b = [];
    let q = 0;
    for (let i = 0; i < 5e6; i++) { a.push(i); const o = {i}; q += o.i & 1; }
    for (let i = 0; i < 2e6; i++) { a.push(i); b.push(i / 2); }
    return [a.length, b.length, q, a[4999999], b[1999999], performance.now() - t < 12000];
  });
  assert.deepEqual(got, [7000000, 2000000, 2500000, 4999999, 999999.5, true]);
};

// The same for text that is built side by side, at either end, and for many
// small arrays that are filled in turn.
T.textInTask = async ({page}) => {
  const got = await page.evaluate(() => {
    const t = performance.now();
    let rows = '', list = '', front = '';
    for (let i = 0; i < 3e5; i++) { rows += '<td>' + i + '</td>'; list += i + ',name' + i + '\n'; }
    for (let i = 0; i < 2e5; i++) front = (i & 7) + 'ab' + front;
    let both = 'x', shaped = '';
    for (let i = 0; i < 1e5; i++) { both = '<' + both + '>'; shaped = `<b>${i}</b>${shaped}`; }
    const parts = Array(5000).fill('');
    for (let k = 0; k < 300; k++) for (let i = 0; i < 5000; i++) parts[i] += (i & 15) + ' ' + k + ';';
    const small = Array.from({length: 50000}, () => []);
    for (let k = 0; k < 40; k++) for (let i = 0; i < 50000; i++) small[i].push(k + i);
    let bad = 0;
    const cells = rows.split('</td>'), names = list.split('\n');
    for (let i = 0; i < 3e5; i++) if (cells[i] !== '<td>' + i || names[i] !== i + ',name' + i) bad++;
    for (let i = 0; i < 2e5; i += 7) if (front.startsWith((199999 - i & 7) + 'ab', i * 3) === false) bad++;
    if (both !== '<'.repeat(1e5) + 'x' + '>'.repeat(1e5)) bad++;
    if (shaped.slice(0, -4).split('</b>').some((v, i) => v !== '<b>' + (99999 - i))) bad++;
    for (let i = 0; i < 5000; i++) if (parts[i] !== Array.from({length: 300}, (_, k) => (i & 15) + ' ' + k + ';').join('')) bad++;
    for (let i = 0; i < 50000; i++) if (small[i].length !== 40 || small[i][39] !== 39 + i) bad++;
    return [rows.length, list.length, front.length, bad, performance.now() - t < 15000];
  });
  assert.deepEqual(got, [4388890, 5177780, 600000, 0, true]);
};

// Names that clash are syntax errors, also between two scripts of a page.
T.nameClashes = async ({page}) => {
  const got = await page.evaluate(() => {
    const parse = s => { try { Function(s); return 'ok'; } catch (e) { return e.name; } };
    const bad = ['let a;let a', 'let a;var a', 'var a;const a=1', 'let a;{var a}', 'try{}catch(z){let z}', 'try{}catch([z]){var z}',
      'switch(1){case 0:let a;case 1:let a}', 'for(let a;;){var a}', '(function(a){let a})', '(a,a)=>1', 'class a{}let a',
      'if(1)let a', 'L:L:;', '"use strict";{function a(){}function a(){}}'];
    const good = ['var a;var a', 'try{}catch(z){var z}', 'try{}catch(z){{let z}}', '{function a(){}function a(){}}', 'let a;{let a}',
      '(function(a,a){var a;function a(){}})', 'switch(1){case 0:let a;case 1:{let a}}', 'let a;(function(){var a})', 'var arguments'];
    const script = s => {
      let r = 'ok'; const h = e => { r = e.error?.name ?? e.message; e.preventDefault(); };
      addEventListener('error', h); const e = document.createElement('script'); e.textContent = s; document.body.append(e);
      removeEventListener('error', h); return r;
    };
    return [bad.filter(s => parse(s) !== 'SyntaxError'), good.filter(s => parse(s) !== 'ok'),
      ['let n1=1;const n2=2;var n3', 'let n1', 'var n2', 'let n3', 'n2=3', 'n1=4;var n4=1;let n4', 'globalThis.seen=[n1,n2,typeof n4]'].map(script), globalThis.seen];
  });
  assert.deepEqual(got, [[], [], ['ok', 'SyntaxError', 'SyntaxError', 'SyntaxError', 'TypeError', 'SyntaxError', 'ok'], [1, 2, 'undefined']]);
};

// Reading a let, const or class before its line throws, cold and in compiled code.
T.earlyReads = async ({page}) => {
  const got = await page.evaluate(() => {
    const programs = ['a;let a=1', 'typeof a;let a', 'a=1;let a', 'let a=a', 'const f=()=>a;f();let a=1', '{(()=>a)();const a=1}',
      'switch(1){case 0:let a;case 1:a}', 'for(const a of [a]);', 'class A extends A{}', 'eval("a");let a', '(function(x=y,y){})()',
      'let f;for(let i=0;i<3000;i++){if(i===2999)f=1;if(f)a;let a=i}', 'const f=()=>a;for(let i=0;i<3000;i++)try{f()}catch(e){if(i===2999)throw e}let a=1'];
    const fine = ['let a;return a', 'const f=()=>a;let a=2;return f()', 'let s=0;const f=()=>a;let a=1;for(let i=0;i<3000;i++)s+=f();return s',
      'return typeof nothing', 'class A{static b=A.name}return A.b', 'let r=[];for(let i=0;i<3;i++)r.push(()=>i);return r.map(f=>f()).join()'];
    const run = s => { try { return String(Function(s)()); } catch (e) { return e.name; } };
    return [programs.filter(s => run(s) !== 'ReferenceError'), fine.map(run)];
  });
  assert.deepEqual(got, [[], ['undefined', '2', '3000', 'undefined', 'A', '0,1,2']]);
};

// Sloppy functions share their simple parameters with `arguments`.
T.sharedArguments = async ({page}) => {
  const got = await page.evaluate(() => {
    const run = s => { try { return JSON.stringify(Function(s)()); } catch (e) { return e.name; } };
    return ['return (function(a,b){arguments[0]=5;b=6;return [a,arguments[1]]})(1,2)', 'return (function(a,b){b=6;return [arguments.length,arguments[1]??0]})(1)',
      'return (function(a){"use strict";arguments[0]=5;return a})(1)', 'return (function(a,b=1){arguments[0]=5;return a})(1)',
      'return (function(a){delete arguments[0];arguments[0]=5;return a})(1)', 'return (function(a){const f=()=>{a++;return arguments[0]};return [f(),f()]})(1)',
      'return (function(a){Object.defineProperty(arguments,"0",{value:7,writable:false});a=8;return [a,arguments[0]]})(1)',
      'return (function(a){const o=arguments;arguments=[9];o[0]=4;return [a,arguments[0]]})(1)', 'return (function(a){eval("arguments[0]=3");return a})(1)',
      'return (function(a){for(let i=0;i<3000;i++){arguments[0]+=1;a+=1}return [a,arguments[0]]})(0)', 'return (function(a,a){a=8;return [...arguments]})(1,2)',
      'return (function f(){f=1;return typeof f})()', '"use strict";return (function f(){f=1})()'].map(run);
  });
  assert.deepEqual(got, ['[5,6]', '[1,0]', '1', '1', '1', '[2,3]', '[8,7]', '[4,9]', '3', '[6000,6000]', '[1,8]', '"function"', 'TypeError']);
};

// Boxes beside an anchor go with it when it scrolls, and hide once it is out of sight.
T.anchorFollows = async ({page}) => {
  await page.setContent(`<!DOCTYPE html><style>body{margin:0}.s{position:relative;width:300px;height:200px;overflow:scroll}.i{height:900px;width:900px;padding:60px}
    .a{anchor-name:--a;width:50px;height:40px}.t{position:fixed;position-anchor:--a;width:20px;height:20px}</style>
    <div class=s id=s><div class=i><div class=a id=a></div></div></div>
    <div class=t id=t1 style="left:anchor(right);top:anchor(bottom)"></div>
    <div class=t id=t2 style="position-area:top center;position-visibility:anchors-visible"></div>
    <p style="font:20px/1 monospace">one <span style="anchor-name:--b">two</span> three</p>
    <div class=t id=t3 style="position-anchor:--b;left:anchor(left);width:anchor-size(width);top:anchor(top)"></div>
    <div style="position:relative;direction:rtl;width:200px;height:50px"><div class=a style="anchor-name:--c;margin:0 30px"></div>
    <div class=t id=t4 style="position:absolute;position-anchor:--c;left:anchor(start);right:auto;zoom:2;width:anchor-size(inline);top:anchor(25%)"></div></div>
    <div style="position:relative;left:anchor(--a left, 7px);width:anchor-size(--a width, 33px)" id=t5>x</div>`);
  const got = await page.evaluate(async () => {
    const at = e => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round).join(); };
    const b = document.querySelector('span').getBoundingClientRect(), c = t3.getBoundingClientRect();
    const first = [at(t1), at(t2), c.x === b.x && c.width === b.width && c.y === b.y, at(t4), at(t5), document.elementFromPoint(85, 50) === t2];
    const frames = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    s.scrollTop = 30; s.scrollLeft = 10; await frames();
    const second = [at(t1), at(t2)];
    s.scrollTop = 300; await frames();
    return [...first, ...second, at(t1), document.elementFromPoint(75, 5) !== t2];
  });
  assert.deepEqual(got, ["110,100,20,20", "75,40,20,20", true, "170,270,50,40", "7,310,33,18", true, "100,70,20,20", "65,10,20,20", "100,-200,20,20", true]);
};

// Styles that ask which position fallback their container took.
T.anchoredQueries = async ({page}) => {
  await page.setContent(`<!DOCTYPE html><style>body{margin:0}#a{anchor-name:--a;margin-top:100px;width:100px;height:100px}
    #t{position:absolute;position-anchor:--a;position-area:top;position-try-fallbacks:flip-block,--f;width:100px;height:100px;container-type:anchored}
    #i{color:red}@container anchored(fallback){#i{padding-left:3px}}@container anchored(fallback: flip-block){#i{color:green}}
    @container anchored(fallback: none){#i{color:blue}}@container anchored(fallback: --f){#i{color:black}}</style><div id=a></div><div id=t><div id=i></div></div>`);
  const got = await page.evaluate(() => {
    const now = () => getComputedStyle(i).color + ' ' + getComputedStyle(i).paddingLeft, out = [now()];
    a.style.marginTop = '50px'; out.push(now());
    a.style.marginTop = '100px'; out.push(now());
    t.style.height = '200px'; out.push(now());
    t.style.containerType = 'size anchored'; out.push(getComputedStyle(t).containerType);
    const e = document.createElement('style'); e.textContent = '@position-try --x{color:red;left:1px;inset-block:2px}@container anchored( FALLBACK:flip-INLINE ){}'; document.head.append(e);
    const [r, c] = e.sheet.cssRules; r.style.setProperty('color', 'red'); r.style.width = '5px';
    out.push(r.cssText, r.style.constructor.name, c.conditionText);
    return out;
  });
  assert.deepEqual(got, ["rgb(0, 0, 255) 0px", "rgb(0, 128, 0) 3px", "rgb(0, 0, 255) 0px", "rgb(0, 128, 0) 3px", "size anchored",
    "@position-try --x { left: 1px; inset-block: 2px; width: 5px; }", "CSSPositionTryDescriptors", "anchored(fallback: flip-inline)"]);
};

// Inline handlers and Function() do not bind their own name.
T.handlerScope = async ({page}) => {
  await page.setContent(`<body onresize="onresize(1)"><button onclick="window.got=typeof onclick+value+typeof event" value=v></button><script>window.calls=0;function onresize(n){window.calls+=n===1?1:0}</script>`);
  const got = await page.evaluate(() => {
    const was = window.calls; window.dispatchEvent(new Event("resize"));
    document.querySelector('button').click();
    return [window.calls - was, window.got, String(document.querySelector('button').onclick).split('\n')[0], typeof Function('return typeof anonymous')(), Function('return typeof anonymous')(), document.body.onresize.name];
  });
  assert.deepEqual(got, [1, "functionvobject", "function onclick(event) {", "string", "undefined", "onresize"]);
};

// Cells without text stand on the bottom of what they hold.
T.cellBaselines = async ({page}) => {
  await page.setContent(`<!DOCTYPE html><style>table{border-spacing:0;font:16px/20px monospace}td{padding:0;vertical-align:baseline}i{display:block;width:20px}</style>
    <table><tr><td><i style="height:30px"></i><td>x<td><i style="height:50px"></i><td><tr><td rowspan=2><i style="height:70px"></i><td>x<tr><td><i style="height:20px"></i></table>`);
  const got = await page.evaluate(() => [...document.querySelectorAll('tr,i')].map(e => { const r = e.getBoundingClientRect(), t = document.querySelector('table').getBoundingClientRect(); return [r.y - t.y, r.height].map(Math.round).join(); }));
  assert.deepEqual(got, ["0,55", "20,30", "0,50", "55,75", "55,70", "130,20", "130,20"]);
};

// Where scrolling comes to rest, by script, after changes and to begin with.
T.scrollSnaps = async ({page}) => {
  const list = (style, inner) => `<!DOCTYPE html><style>#s{width:200px;height:200px;overflow:auto;scrollbar-width:none;position:relative;${style}}#s>div{height:150px;scroll-snap-align:start}</style><div id=s>${inner || '<div></div>'.repeat(8)}</div>`;
  const run = f => page.evaluate(f);
  await page.setContent(list('scroll-snap-type:y mandatory'));
  assert.deepEqual(await run(() => {
    const s = document.getElementById('s'), out = [], note = () => out.push(s.scrollTop);
    s.scrollTo(0, 260); note(); s.scrollBy(0, 10); note(); s.scrollBy(0, -10); note(); s.scrollTop = 5000; note();
    s.scrollTo(0, 300); s.children[0].style.height = '400px'; note();
    s.style.scrollPaddingTop = '30px'; note(); s.style.scrollSnapType = 'none'; s.scrollTop = 333; note();
    s.style.scrollSnapType = 'y proximity'; note(); return out;
  }), [300, 450, 300, 1000, 550, 520, 333, 370], 'one axis');
  await page.setContent(list('scroll-snap-type:y mandatory', '<div></div><div style="scroll-snap-stop:always"></div><div style="height:600px"></div><div></div><div></div>'));
  assert.deepEqual(await run(() => { const s = document.getElementById('s'), out = []; for (const by of [700, 250, 100, 2000]) { s.scrollBy(0, by); out.push(s.scrollTop); } return out; }), [150, 400, 500, 1000], 'stops and tall areas');
  await page.setContent(list('scroll-snap-type:both mandatory', '<p style="position:absolute;margin:0;width:2000px;height:2000px"></p>' + [[300, 100], [900, 700], [400, 1300]].map(([x, y]) => `<div style="position:absolute;left:${x}px;top:${y}px;width:50px;height:50px"></div>`).join('')));
  assert.deepEqual(await run(() => { const s = document.getElementById('s'), out = [[s.scrollLeft, s.scrollTop]]; s.scrollTo(800, 800); out.push([s.scrollLeft, s.scrollTop]); s.scrollTo(400, 1200); out.push([s.scrollLeft, s.scrollTop]); return out; }), [[300, 100], [900, 700], [400, 1300]], 'both axes');
  // The property that says where a scroller begins, until it is scrolled.
  await page.setContent(list('', '<div></div><div></div><div></div><div style="scroll-initial-target:nearest"></div><div></div><div></div>'));
  assert.deepEqual(await run(() => { const s = document.getElementById('s'), out = [s.scrollTop]; s.children[0].style.height = '200px'; out.push(s.scrollTop); s.scrollTop = 20; s.children[0].style.height = '250px'; out.push(s.scrollTop); return out; }), [450, 500, 20], 'starting element');
  // Columns are areas of their own.
  await page.setContent(`<!DOCTYPE html><style>#s{width:200px;height:100px;columns:1;column-gap:20px;column-fill:auto;overflow:auto;scrollbar-width:none;scroll-snap-type:x mandatory}#s::column{scroll-snap-align:center}</style><div id=s><div style="height:500px"></div></div>`);
  assert.deepEqual(await run(() => { const s = document.getElementById('s'); return [250, 700, 90].map(x => { s.scrollTo(x, 0); return s.scrollLeft; }); }), [220, 660, 0], 'columns');
  // What is new to snap to is scrolled to as the element says.
  await page.setContent(list('scroll-behavior:smooth'));
  assert.deepEqual(await run(async () => {
    const s = document.getElementById('s'); let seen = 0;
    s.scrollTo({top: 200, behavior: 'instant'}); await new Promise(r => s.addEventListener('scrollend', r, {once: true}));
    s.addEventListener('scroll', () => { if (s.scrollTop > 150 && s.scrollTop < 200) seen++; });
    s.style.scrollSnapType = 'y mandatory'; const first = s.scrollTop;
    await new Promise(r => s.addEventListener('scrollend', r, {once: true})); return [first, seen > 0, s.scrollTop];
  }), [200, true, 150], 'smooth');
};

// The wheel and the keyboard come to rest where things snap, and say so.
T.snapGestures = async ({page}) => {
  await page.setContent(`<!DOCTYPE html><style>body{margin:0}#s{width:200px;height:200px;overflow:auto;scrollbar-width:none;scroll-snap-type:y mandatory}#s>div{height:150px;scroll-snap-align:start}</style>
    <div id=s tabindex=0>${[...'abcdefgh'].map(c => `<div id=${c}></div>`).join('')}</div>`);
  await page.waitForTimeout(200);
  await page.evaluate(() => { globalThis.log = []; const s = document.getElementById('s'); for (const t of ['scrollsnapchanging', 'scrollsnapchange']) s.addEventListener(t, e => log.push(t.slice(10) + ' ' + e.snapTargetBlock?.id + ' ' + e.snapTargetInline)); });
  const rest = async () => { await page.waitForTimeout(700); return page.evaluate(() => [document.getElementById('s').scrollTop, log.splice(0).join()]); };
  await page.mouse.move(100, 100);
  await page.mouse.wheel(0, 200);
  assert.deepEqual(await rest(), [150, 'changing b null,change b null'], 'wheel');
  await page.mouse.wheel(0, 40);
  assert.deepEqual(await rest(), [150, ''], 'a small turn goes back');
  await page.focus('#s');
  await page.keyboard.press('ArrowDown');
  assert.deepEqual(await rest(), [300, 'changing c null,change c null'], 'arrow key');
  await page.keyboard.press('PageDown');
  assert.deepEqual(await rest(), [450, 'changing d null,change d null'], 'page key');
  await page.keyboard.press('End');
  assert.deepEqual((await rest())[0], 1000, 'end key');
};

// What gets the focus, or is asked for, comes into view.
T.revealedPlaces = async ({page}) => {
  const box = (style, target) => `<!DOCTYPE html><style>#s{width:200px;height:200px;overflow:auto;scrollbar-width:none;position:relative}#s::after{content:"";display:block;height:2000px}#t{position:relative;height:40px;width:40px;${style}}</style><div id=s>${target}</div>`;
  const at = async (html, f) => { await page.setContent(html); return page.evaluate(f); };
  const top = () => { const s = document.getElementById('s'); document.getElementById('t').focus(); return s.scrollTop; };
  assert.equal(await at(box('', '<div id=t></div>'), () => { const s = document.getElementById('s'); s.scrollTop = 500; return s.scrollTop; }), 500, 'a scroller with a block ::after');
  assert.equal(await at(box('top:900px', '<div id=t tabindex=0></div>'), top), 820, 'out of sight: to the middle');
  assert.equal(await at(box('top:180px', '<div id=t tabindex=0></div>'), top), 20, 'in part: only the rest');
  assert.equal(await at(box('top:180px;scroll-margin:15px', '<div id=t tabindex=0></div>'), top), 35, 'with its margin');
  // The outer scroller goes by what the inner one shows.
  for (const [block, inner, outer] of [['start', 0, 960], ['center', 0, 910], ['end', 0, 860]])
    assert.deepEqual(await at(box(`top:-20px;scroll-margin:40px`, '<div id=i style="position:relative;top:1000px;height:150px;overflow:auto"><div id=t></div><div style="height:900px"></div></div>'),
      `document.getElementById('t').scrollIntoView({block:'${block}'}), [document.getElementById('i').scrollTop, document.getElementById('s').scrollTop]`), [inner, outer], block);
  // Three words are no place in a mask or image, and need an edge on each axis.
  assert.deepEqual(await at('<!DOCTYPE html><div id=t>', () => ['0 0 1em', 'left 0 1em', 'left 5px top', 'left right', 'top left'].map(v => {
    const t = document.getElementById('t'); t.setAttribute('style', `background:url(data:,) ${v}`);
    const a = getComputedStyle(t).backgroundPosition; t.setAttribute('style', `object-position:${v}`); return a + ' ' + getComputedStyle(t).objectPosition;
  })), ['0% 0% 50% 50%', '0% 0% 50% 50%', '5px 0% 50% 50%', '0% 0% 50% 50%', '0% 0% 0% 0%'], 'positions');
};

// The same for functions that are called again and again, or call themselves.
T.garbageInCalls = async ({page}) => {
  const parts=[
    ['calls',() => {
      const work=(n,s)=>{ let q=0; for (let i=0;i<n;i++) { const o={a:new Array(1000).fill(i),s}; q=(q+o.a[7]+o.s)%9973; } return q; };
      let q=0; for (let i=0;i<9;i++) q+=work(5,i); for (let i=0;i<4;i++) q+=work(50000,i); return q;
    }],
    ['recursion',() => {
      const walk=(d,p)=>{ let q=0; if (d) for (let k=0;k<3;k++) q+=walk(d-1,{p,d}); for (let i=0;i<150;i++) { const a=new Array(1000).fill(p.d); q+=a[i]; } return q%99991; };
      return walk(6,{d:7});
    }],
    ['callbacks',() => { let q=0; for (let k=0;k<30;k++) [1,2,3,4,5].forEach(x=>{ for (let i=0;i<1000;i++) q+=new Array(1000).fill(x)[i]; }); return q; }],
    ['generator',() => { function* g(n) { let old=[0]; for (let i=0;i<n;i++) { const a=new Array(1000).fill(i); yield a[1]+old[0]; old=a; } } let q=0; for (const x of g(150000)) q+=x; return q; }],
    ['thrown',() => { let q=0; for (let i=0;i<150000;i++) { try { throw {a:new Array(1000).fill(i)}; } catch (e) { q+=e.a[3]; } finally { q++; } } return q; }],
  ];
  for (const [name,f] of parts) assert.deepEqual(await page.evaluate(f),f(),name);
};

// A collected script gives its number to the next one. Hot code compiled
// while the first was there must run the body that is there now.
T.replacedCallback = async ({page,context}) => {
  const c=await context.newCDPSession(page);
  const run=async expression => {
    const {result,exceptionDetails}=await c.send('Runtime.evaluate',{expression,returnByValue:true});
    assert.equal(exceptionDetails,undefined);
    return result.value;
  };
  await run('var step=null; 0');
  for (let round=0;round<4;round++) {
    await run(`var total${round}=n=>{ let s=0; for (let i=0;i<n;i++) s+=step(i); return s; };
      var sum${round}=(o,n)=>{ let s=0; for (let i=0;i<n;i++) s+=o.step(i); return s; }; 0`);
    for (const [a,b] of [[2,1],[5,3],[7,0],[1,9]]) {
      assert.equal(await run(`(() => { step=x=>x*${a}+${b}; let s=0;
        for (let i=0;i<4;i++) s=total${round}(500); return s; })()`),a*124750+b*500);
      assert.equal(await run(`(() => { const o={step:x=>x*${b}-${a}}; let s=0;
        for (let i=0;i<4;i++) s=sum${round}(o,500); return s; })()`),b*124750-a*500);
      await run('step=x=>x; 0');
      await run('step=null; 0');
      await c.send('HeapProfiler.collectGarbage');
    }
  }
  await c.detach();
};

T.motionTiming = async ({ page }) => {
  const values = await page.evaluate(() => {
    const t = document.body.animate({opacity:[0, 1]}, {duration:100, delay:20, endDelay:30, iterations:2});
    t.pause();
    const progress = [-5, 50, 125, 350].map(ms => { t.currentTime = ms; return t.overallProgress; });
    t.persist();
    t.cancel();
    const clock = new DocumentTimeline({originTime: 50});
    const a = new Animation(new KeyframeEffect(null, [], 1000), clock);
    a.startTime = clock.currentTime - 100;
    const time = Math.round(a.currentTime);
    a.cancel();
    return [progress, t.replaceState, t.overallProgress, time];
  });
  assert.deepEqual(values, [[0, .2, .5, 1], 'persisted', null, 100]);
};
T.motionDepth = async ({ page }) => {
  await page.setContent('<div style="width:80px;height:40px"></div>');
  const frames = await page.evaluate(() => {
    const e = document.querySelector('div'), style = getComputedStyle(e);
    const t = e.animate({transform:['rotateX(90deg)', 'translateZ(30px)']}, 1000);
    t.pause();
    t.currentTime = 500;
    const m = new DOMMatrix(style.transform);
    const pose = [m.m22, m.m23, m.m32, m.m33, m.m43].map(v => Math.round(v * 10000) / 10000);
    t.cancel();
    const before = e.offsetWidth;
    e.style.transition = 'display 10s linear allow-discrete';
    e.style.display = 'none';
    const exit = e.getAnimations()[0];
    exit.pause();
    exit.currentTime = 9500;
    const during = e.offsetWidth;
    exit.finish();
    return [pose, before, during, e.offsetWidth];
  });
  assert.deepEqual(frames, [[.7071,.7071,-.7071,.7071,15], 80, 80, 0]);
};
T.nestedTopLayer = async ({page}) => {
  await page.setContent(`<!doctype html><button id="open">Open</button>
    <dialog><button autofocus id="outer">Outer</button><iframe></iframe></dialog>
    <button id="first" popovertarget="one"></button><div popover id="one"></div>
    <button id="second" popovertarget="two"></button><div popover id="two"></div>`);
  const states = await page.evaluate(() => {
    const frame = document.querySelector('iframe');
    const doc = frame.contentDocument;
    doc.body.innerHTML = '<button id="start"></button><dialog><button autofocus id="inner"></button></dialog>';
    const outer = document.querySelector('dialog'), inner = doc.querySelector('dialog');
    const read = () => [outer.matches(':modal'), inner.matches(':modal'),
      document.activeElement === frame ? doc.activeElement.id : document.activeElement.id];
    document.querySelector('#open').focus();
    outer.showModal();
    const seen = [read()];
    doc.querySelector('#start').focus();
    inner.showModal();
    seen.push(read());
    inner.close();
    seen.push(read());
    outer.close();
    seen.push(read());
    for (const id of ['first', 'second', 'second']) {
      const button = document.getElementById(id);
      button.click();
      seen.push([button.popoverTargetElement.id, ...Array.from(document.querySelectorAll(':popover-open'), el => el.id)]);
    }
    return seen;
  });
  assert.deepEqual(states, [[true,false,'outer'],[true,true,'inner'],[true,false,'start'],
    [false,false,'open'],['one','one'],['two','two'],['two']]);
};

T.popoverOverlay = async ({ page }) => {
  await page.setContent('<div popover="manual" style="display:block;transition:overlay 60s step-end allow-discrete"></div>');
  const states = await page.evaluate(() => {
    const box = document.querySelector('[popover]');
    const read = () => [box.matches(':popover-open'), getComputedStyle(box).overlay, box.getAnimations().length];
    const results = [read()];
    box.showPopover();
    results.push(read());
    box.getAnimations()[0].finish();
    results.push(read());
    box.hidePopover();
    results.push(read());
    box.getAnimations()[0].cancel();
    results.push(read());
    box.showPopover();
    results.push(read());
    box.remove();
    document.body.append(box);
    results.push(read());
    return results;
  });
  assert.deepEqual(states, [
    [false, 'none', 0], [true, 'none', 1], [true, 'auto', 0],
    [false, 'auto', 1], [false, 'none', 0], [true, 'none', 1], [false, 'none', 0],
  ]);
};
T.motionBeforeInsertion = async ({ page }) => {
  await page.setContent('<style>body{margin:0}span{display:block;width:40px;height:20px;opacity:.8}</style>');
  const states = await page.evaluate(() => {
    const box=document.createElement('div'), label=document.createElement('span');
    box.append(label);
    const a=label.animate({opacity:[.25,.75], transform:['translateX(0px)','translateX(80px)']},1000);
    a.pause();
    a.currentTime=250;
    const read=()=>[label.getBoundingClientRect().x, +getComputedStyle(label).opacity];
    document.body.append(box);
    const first=read();
    a.currentTime=750;
    const second=read();
    box.remove();
    a.currentTime=500;
    document.body.append(box);
    const third=read();
    a.cancel();
    return [first,second,third,read()];
  });
  assert.deepEqual(states,[[20,.375],[60,.625],[40,.5],[0,.8]]);
};
T.clipHitTesting = async ({ page }) => {
  await page.setContent(`<!doctype html><style>
    body{margin:0}
    section{position:absolute;left:20px;top:30px;width:120px;height:120px;
      transform:translate(40px,10px);clip-path:polygon(50% 0,100% 50%,50% 100%,0 50%)}
    button{width:100%;height:100%;transform:translateX(10px)}
  </style>
  <section><button>Choose</button></section>
  <svg width="0" height="0"><clipPath id="left" clipPathUnits="objectBoundingBox">
    <rect width=".5" height="1"/></clipPath></svg>`);
  const hits = await page.evaluate(() => {
    const target = document.querySelector('button');
    const sample = () => [[75,55],[115,100],[145,100]].map(
      ([x,y]) => document.elementFromPoint(x,y) === target);
    const diamond = sample();
    target.parentNode.style.clipPath = 'url(#left)';
    const left = sample();
    target.parentNode.style.clipPath = 'none';
    return [diamond,left,sample()];
  });
  assert.deepEqual(hits, [[false,true,true],[true,true,false],[true,true,true]]);
};
T.zoomedMotion = async ({ page }) => {
  await page.setContent('<!doctype html><style>body{margin:0}div{width:80px;height:60px;zoom:2}</style><div></div>');
  const states = await page.evaluate(() => {
    const box=document.querySelector('div');
    const shape=w=>'shape(from 0px 0px, hline by '+w+'px, vline by 60px, hline by -'+w+'px, close)';
    const a=box.animate({clipPath:[shape(20),shape(60)]},{duration:1000,fill:'both'});
    a.pause();
    const read=()=>[box.getBoundingClientRect().width, ...[30,60,100].map(
      x=>document.elementFromPoint(x,20)===box)];
    const states=[0,500,1000].map(t=>{a.currentTime=t;return read()});
    a.cancel();
    return [...states,read()];
  });
  assert.deepEqual(states, [[160,true,false,false],[160,true,true,false],[160,true,true,true],[160,true,true,true]]);
};
T.motionSeek = async ({ page }) => {
  await page.setContent('<style>div{width:80px;height:40px}</style><div></div><div></div>');
  const frames = await page.evaluate(() => {
    const [a, b] = document.querySelectorAll('div');
    const t = a.animate([{ opacity:0, width:'20px' }, { opacity:1, width:'100px' }],
      { duration:1000, fill:'both' });
    t.pause();
    const style = getComputedStyle(a);
    const sample = () => [style.opacity, a.offsetWidth, b.offsetWidth];
    const out = [sample()];
    t.currentTime = 250;
    out.push(sample());
    t.currentTime = 750;
    out.push(sample());
    t.effect.updateTiming({ duration:1500 });
    out.push(sample());
    t.effect.target = b;
    out.push(sample());
    t.effect.target = a;
    t.effect.setKeyframes([{ opacity:0, width:'0px' }, { opacity:1, width:'40px' }]);
    out.push(sample());
    t.cancel();
    out.push(sample());
    return out;
  });
  assert.deepEqual(frames, [['0',20,80], ['0.25',40,80], ['0.75',80,80], ['0.5',60,80],
    ['1',80,60], ['0.5',20,80], ['1',80,80]]);
  const overlapping = await page.evaluate(() => {
    const [a, b] = document.querySelectorAll('div');
    const animate = (target, props) => {
      const t = target.animate(props, {duration:1000,fill:'both'});
      t.pause();
      t.currentTime = 500;
      return t;
    };
    const first = animate(a, {opacity:[0,1],width:['20px','80px']});
    const second = animate(b, {opacity:[0,0.5]});
    const sample = () => [getComputedStyle(a).opacity, a.offsetWidth, getComputedStyle(b).opacity];
    const out = [sample()];
    second.effect.target = a;
    out.push(sample());
    first.currentTime = 750;
    out.push(sample());
    second.cancel();
    out.push(sample());
    second.currentTime = 250;
    out.push(sample());
    second.effect = new KeyframeEffect(b, {opacity:[1,0]}, 1000);
    out.push(sample());
    return out;
  });
  assert.deepEqual(overlapping, [['0.5',50,'0.25'], ['0.25',50,'1'], ['0.25',65,'1'],
    ['0.75',65,'1'], ['0.125',65,'1'], ['0.75',65,'0.75']]);
  const reverse = await page.evaluate(async () => {
    const a = document.body.animate({opacity:[0,1]}, 100000);
    await a.ready;
    a.currentTime = 25000;
    a.reverse();
    const at = a.currentTime;
    await a.ready;
    const state = [at, a.playbackRate, a.playState];
    a.cancel();
    return state;
  });
  assert.deepEqual(reverse, [25000, -1, 'running']);
};
T.domNativeFallback = async ({ page }) => {
  const values = await page.evaluate(() => {
    const parent = document.createElement('main');
    const attach = Node.prototype.appendChild.bind(parent);
    for (let i = 0; i < 40; i++) attach(document.createElement('span'));
    let calls = 0;
    const tag = {toString() { calls++; return 'DIV'; }};
    const a = document.createElement(tag);
    const b = document.createElement('b');
    a.textContent = {toString() { calls++; return 'hello'; }};
    parent.append(a, b, a);
    let error;
    try { a.appendChild(parent); } catch (e) { error = e.name; }
    const observer = new MutationObserver(() => {});
    observer.observe(parent, {childList:true, subtree:true});
    const c = attach(document.createElement('i'));
    c.textContent = 'test';
    const records = observer.takeRecords().map(r => r.target.localName);
    observer.disconnect();
    const shadow = document.createElement('div').attachShadow({mode:'open'});
    shadow.append(c);
    return [calls, error, parent.childNodes.length, parent.lastChild === a,
      a.previousSibling === b, a.textContent, records, shadow.textContent];
  });
  assert.deepEqual(values, [2, 'HierarchyRequestError', 42, true, true, 'hello', ['main', 'i'], 'test']);
};
T.domArguments = async ({ page }) => {
  const values = await page.evaluate(() => {
    const el = document.createElement('DiV');
    const errors = [];
    for (const f of [() => document.createElement(), () => el.setAttribute('id'),
                     () => el.appendChild(), () => el.appendChild(undefined),
                     () => el.setAttribute('a b', 'x')]) {
      try { f(); } catch (e) { errors.push(e.name); }
    }
    el.setAttribute('DATA-Ä', undefined);
    el.setAttribute('CLASS', 'old');
    const node = el.getAttributeNode('class');
    const observer = new MutationObserver(() => {});
    observer.observe(el, { attributes:true, attributeOldValue:true });
    let intercepted = 0;
    el.setAttribute = () => { intercepted++; };
    el.className = 'new';
    el.id = {toString() { return 'reflected'; }};
    el.slot = 'action';
    const records = observer.takeRecords().map(r => [r.attributeName, r.oldValue]);
    observer.disconnect();
    const calls = [];
    customElements.define('x-attrs', class extends HTMLElement {
      static get observedAttributes() { return ['id']; }
      attributeChangedCallback(name, old, value) { calls.push([name, old, value]); }
    });
    const custom = document.createElement('x-attrs');
    custom.setAttribute('ID', 'one');
    custom.id = 'two';
    return [errors, el.localName, document.createElement(undefined).localName,
            el.getAttribute('data-Ä'), el.getAttribute('data-ä'), node.value,
            el.getAttribute('id'), el.getAttribute('slot'), intercepted, records, calls];
  });
  assert.deepEqual(values, [
    ['TypeError', 'TypeError', 'TypeError', 'TypeError', 'InvalidCharacterError'],
    'div', 'undefined', 'undefined', null, 'new', 'reflected', 'action', 0,
    [['class', 'old'], ['id', null], ['slot', null]], [['id', null, 'one'], ['id', 'one', 'two']]
  ]);
};
T.webglPixelTransfer = async ({page,reference}) => {
  const rows = await page.evaluate(() => ['webgl','webgl2'].map(name => {
    const canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 2;
    const gl = canvas.getContext(name,{antialias:false,preserveDrawingBuffer:true});
    if (!gl) return null;
    const state = () => [gl.getParameter(gl.PACK_ALIGNMENT),gl.getParameter(gl.UNPACK_ALIGNMENT),
      gl.getParameter(gl.SAMPLES),gl.getParameter(gl.SAMPLE_BUFFERS),gl.getError()];
    const initial = state();
    gl.pixelStorei(gl.PACK_ALIGNMENT,8);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT,1);
    gl.clearColor(0,1,1,1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.flush();
    gl.finish();
    const read = () => {
      // An RGBA row is four bytes. Only the first row needs padding.
      const data = new Uint8Array(14);
      data[0] = data[13] = 77;
      gl.readPixels(0,0,1,2,gl.RGBA,gl.UNSIGNED_BYTE,data.subarray(1,13));
      return Array.from(data);
    };
    const clear = read(), changed = state();
    gl.pixelStorei(gl.PACK_ALIGNMENT,3);
    const invalid = gl.getError();
    const texture = gl.createTexture(), transfers = [];
    if (texture) {
      const fb = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER,fb);
      gl.bindTexture(gl.TEXTURE_2D,texture);
      for (const format of [gl.RGB,gl.RGBA]) {
        const rgb = format === gl.RGB;
        const pixels = new Uint8Array(rgb ? [5,6,7,8,9,10] : [5,6,7,255,8,9,10,255]);
        gl.texImage2D(gl.TEXTURE_2D,0,format,1,2,0,format,gl.UNSIGNED_BYTE,pixels);
        pixels.fill(0);
        gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,texture,0);
        transfers.push([gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE,read(),gl.getError()]);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER,null);
      gl.deleteFramebuffer(fb);
      gl.deleteTexture(texture);
    }
    canvas.width = 2;
    const resized = state();
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,true);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL,gl.NONE);
    const flags = [gl.getParameter(gl.UNPACK_FLIP_Y_WEBGL),gl.getParameter(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL),
      gl.getParameter(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL),gl.getError()];
    return {initial,changed,clear,invalid,transfers,resized,flags};
  }));
  console.log('WebGL pixel transfer',JSON.stringify(rows));
  const mode = process.env.KS_WEBGL2;
  const full = reference || (mode === '0' || mode === '1' ? mode === '1' : !!rows[1]);
  const upload = [true,[77,5,6,7,255,0,0,0,0,8,9,10,255,77],0];
  const expected = {
    initial:[4,4,0,0,0], changed:[8,1,0,0,0], resized:[8,1,0,0,0], flags:[true,true,0,0],
    clear:[77,0,255,255,255,0,0,0,0,0,255,255,255,77], invalid:0x501,
    transfers:full ? [upload,upload] : [],
  };
  assert.deepEqual(rows,[expected,full ? expected : null]);
};

async function webglPixels(page,width,height) {
  const url = await page.evaluate(() => document.querySelector('canvas').toDataURL());
  assert.ok(url.startsWith('data:image/png;base64,'));
  const exported = colors(Buffer.from(url.split(',')[1],'base64'),width,height);
  const visible = colors(await page.screenshot(),width,height);
  assert.ok(visible.equals(exported),'exported WebGL pixels must match the screenshot');
  return visible;
}
T.webgl = async ({page}) => {
  await page.setViewportSize({width:128,height:128});
  await page.setContent('<style>body{margin:0}</style><canvas width=128 height=128></canvas>');
  const actual = await page.evaluate(() => {
    const canvas = document.querySelector('canvas');
    const gl = canvas.getContext('webgl', {antialias:false,preserveDrawingBuffer:true});
    const program = gl.createProgram();
    const compile = (type,text) => {
      const shader = gl.createShader(type);
      gl.shaderSource(shader,text);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader,gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
      gl.attachShader(program,shader);
    };
    compile(gl.VERTEX_SHADER, 'attribute vec2 v; varying vec2 uv; uniform float scale; void main(){ uv=v*0.5+0.5; gl_Position=vec4(v*scale,0.0,1.0); }');
    compile(gl.FRAGMENT_SHADER,'precision mediump float; varying vec2 uv; void main(){gl_FragColor=vec4(uv,0.25,1.0);}');
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program,gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    const v = gl.getAttribLocation(program,'v');
    gl.uniform1f(gl.getUniformLocation(program,'scale'),0.75);
    gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());
    const coords = new Float32Array([-1,-1,1,-1,-1,1,1,1]);
    gl.bufferData(gl.ARRAY_BUFFER,coords,gl.STATIC_DRAW);
    coords.fill(0);
    gl.enableVertexAttribArray(v);
    gl.vertexAttribPointer(v,2,gl.FLOAT,false,0,0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,new Uint16Array([0,1,2,2,1,3]),gl.STATIC_DRAW);
    gl.clearColor(1,0,0,1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawElements(gl.TRIANGLES,6,gl.UNSIGNED_SHORT,0);
    const pixel = new Uint8Array(4);
    gl.readPixels(40,88,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);
    const bad = gl.createShader(gl.VERTEX_SHADER);
    gl.shaderSource(bad,'void main(){ gl_Position = unknown; }');
    gl.compileShader(bad);
    return [gl.getError(),canvas.getContext('2d')===null,gl.getShaderParameter(bad,gl.COMPILE_STATUS),Array.from(pixel)];
  });
  assert.deepEqual(actual,[0,true,false,[65,193,64,255]]);
  const pixels=await webglPixels(page,128,128);
  assert.deepEqual([...pixels.subarray((39*128+40)*3,(39*128+40)*3+3)],actual[3].slice(0,3));
  assert.equal(pixels.readUIntBE(0,3),0xff0000);
};
// The WebGL 2 module is optional. Its checks require a software EGL driver.
if (process.env.KS_WEBGL2 === '1' || only.some(n => n === 'webgl2' || n === 'webglLifetime' || n === 'webglPressure')) {
  T.webgl2 = async ({page}) => {
    await page.setViewportSize({width:96,height:64});
    await page.setContent('<style>body{margin:0}</style><canvas width=96 height=64></canvas>');
    const actual = await page.evaluate(() => {
      const canvas = document.querySelector('canvas');
      const gl = canvas.getContext('webgl2',{antialias:false,preserveDrawingBuffer:true});
      const program = gl.createProgram();
      const attach = (type,source) => {
        const shader = gl.createShader(type);
        gl.shaderSource(shader,source);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader,gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
        gl.attachShader(program,shader);
      };
      attach(gl.VERTEX_SHADER,`#version 300 es
        layout(location=1) in vec2 pos;
        uniform mat3 matrix;
        void main(){ gl_Position = vec4((matrix * vec3(pos,1)).xy,0,1); }`);
      attach(gl.FRAGMENT_SHADER,`#version 300 es
        precision highp float;
        uniform highp sampler2DArray colors;
        out vec4 result;
        void main(){ result = texelFetch(colors,ivec3(0,0,1),0); }`);
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program,gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
      gl.useProgram(program);
      gl.uniformMatrix3fv(gl.getUniformLocation(program,'matrix'),false,[1,0,0,0,1,0,0,0,1]);
      gl.uniform1i(gl.getUniformLocation(program,'colors'),0);
      const texture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D_ARRAY,texture);
      gl.texStorage3D(gl.TEXTURE_2D_ARRAY,1,gl.RGBA8,1,1,2);
      const input = new Uint8Array([5,6,7,8,255,255,0,255,19,110,230,255,9]);
      gl.texSubImage3D(gl.TEXTURE_2D_ARRAY,0,0,0,0,1,1,2,gl.RGBA,gl.UNSIGNED_BYTE,input.subarray(4,12));
      gl.bindVertexArray(gl.createVertexArray());
      const buffer = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
      gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([10,-1,-1,1,-1,1,1,-1,1,10]),gl.STATIC_DRAW,1,8);
      gl.vertexAttribPointer(1,2,gl.FLOAT,false,0,0);
      gl.enableVertexAttribArray(1);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,gl.createBuffer());
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,new Uint16Array([0,1,2,2,3,0]),gl.STATIC_DRAW);
      gl.clearColor(1,0,0,1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(0,32,96,32);
      gl.drawElements(gl.TRIANGLES,6,gl.UNSIGNED_SHORT,0);
      gl.flush();
      gl.finish();
      const vertices = new Float32Array(6).fill(99);
      gl.getBufferSubData(gl.ARRAY_BUFFER,8,vertices,1,4);
      const pixels = new Uint8Array(10).fill(7);
      gl.readPixels(20,40,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixels,1);
      gl.readPixels(20,8,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixels.subarray(5,9));
      const status = gl.getError();
      const other = new OffscreenCanvas(2,2).getContext('webgl2');
      other.bindBuffer(other.ARRAY_BUFFER,buffer);
      const bad = other.getError();
      return [gl instanceof WebGL2RenderingContext,gl===canvas.getContext('webgl2'),canvas.getContext('webgl')===null,
        gl.getParameter(gl.ARRAY_BUFFER_BINDING)===buffer,gl.getProgramParameter(program,gl.ACTIVE_UNIFORMS),
        gl.getActiveAttrib(program,0).name,status,bad===gl.INVALID_OPERATION,Array.from(pixels),Array.from(vertices)];
    });
    assert.deepEqual(actual,[true,true,true,true,2,'pos',0,true,
      [7,19,110,230,255,255,0,0,255,7],[99,1,-1,1,1,99]]);
    const pixels = await webglPixels(page,96,64);
    assert.equal(pixels.readUIntBE(3*(20+96*10),3),0x136ee6);
    assert.equal(pixels.readUIntBE(3*(20+96*40),3),0xff0000);
    assert.deepEqual(await page.evaluate(() => {
      const canvas = document.querySelector('canvas'), gl = canvas.getContext('webgl2');
      canvas.width = 48;
      const pixels = new Uint8Array(4).fill(15);
      gl.readPixels(20,40,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
      return [gl.drawingBufferWidth, ...gl.getParameter(gl.VIEWPORT),...pixels];
    }),[48,0,0,96,64,0,0,0,0]);
  };
  T.webglPressure = async ({page}) => {
    const result = await page.evaluate(async () => {
      const first = new OffscreenCanvas(2,2).getContext('webgl');
      const lost = new Promise(resolve => first.canvas.addEventListener('webglcontextlost',() => resolve(true)));
      const others = Array.from({length:16}, () => new OffscreenCanvas(2,2).getContext('webgl'));
      const last = others.at(-1), bytes = new Uint8Array(4);
      last.clearColor(0,1,0,1);
      last.clear(last.COLOR_BUFFER_BIT);
      // A stale context cannot paint into the replacement's drawing buffer.
      first.clearColor(1,0,0,1);
      first.clear(first.COLOR_BUFFER_BIT);
      last.readPixels(0,0,1,1,last.RGBA,last.UNSIGNED_BYTE,bytes);
      return [await lost,first.isContextLost(),others.every(gl => !gl.isContextLost()),...bytes];
    });
    assert.deepEqual(result,[true,true,true,0,255,0,255]);
  };
  T.webglLifetime = async ({page,context}) => {
    const c = await context.newCDPSession(page);
    await page.setContent('<canvas width=4 height=4></canvas>');
    await page.evaluate(() => {
      const gl = document.querySelector('canvas').getContext('webgl2',{preserveDrawingBuffer:true});
      gl.clearColor(0,1,1,1);
      gl.clear(gl.COLOR_BUFFER_BIT);
    });
    for (let i=0;i<5;i++) {
      assert.equal(await page.evaluate(() => {
        for (let j=0;j<5;j++) {
          const gl = new OffscreenCanvas(48,48).getContext('webgl2',{antialias:false});
          if (!gl) return false;
          gl.clearColor(1,0,0,1); gl.clear(gl.COLOR_BUFFER_BIT);
        }
        return true;
      }),true);
      await c.send('HeapProfiler.collectGarbage');
    }
    assert.deepEqual(await page.evaluate(() => {
      const gl = document.querySelector('canvas').getContext('webgl2'), p = new Uint8Array(4);
      gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,p);
      return Array.from(p);
    }),[0,255,255,255]);
  };
}
T.canvasSize = async ({page}) => {
  await page.setContent('<!doctype html><canvas width=1000 height=640></canvas>');
  const sizes = await page.evaluate(() => {
    const c = document.querySelector('canvas');
    const read = () => {
      const {width,height} = c.getBoundingClientRect();
      return [c.width,c.height,width,height];
    };
    const out = [read()];
    c.style.position = 'absolute';
    c.getContext('2d').fillRect(0,0,10,10);
    out.push(read());
    c.width = 1500;
    c.height = 1200;
    out.push(read());
    c.style.width = '125px';
    out.push(read());
    c.style.width = 'auto';
    c.setAttribute('width', ' +1234px');
    c.setAttribute('height', '0');
    out.push(read());
    c.setAttribute('height', '-1');
    c.setAttribute('width', '2147483648');
    out.push(read());
    return out;
  });
  assert.deepEqual(sizes, [[1000,640,1000,640],[1000,640,1000,640],
    [1500,1200,1500,1200],[1500,1200,125,100],[1234,0,1234,0],[300,150,300,150]]);
};

T.canvasCodec = async ({page}) => {
  const values = await page.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 37;
    canvas.height = 21;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#13579b';
    ctx.fillRect(0,0,37,21);
    const results = [];
    for (const type of ['image/png','image/jpeg','image/webp']) {
      const url = canvas.toDataURL(type,0.9);
      const blob = await new Promise(resolve => canvas.toBlob(resolve,type,0.9));
      const data = atob(url.split(',')[1]);
      const bytes = new Uint8Array(await blob.arrayBuffer());
      const read = src => new Promise(resolve => {
        const img = new Image();
        img.onerror = () => resolve('failed');
        img.onload = () => resolve([img.naturalWidth,img.naturalHeight]);
        img.src = src;
      });
      results.push([url.startsWith('data:'+type+';base64,'),blob.type,
        bytes.length === data.length && bytes.every((b,i) => data.charCodeAt(i) === b),
        await read(url+'#example'),await read(url.replace('base64,','base64,%20')),
        await read(url.slice(0,30)+'!'+url.slice(31))]);
    }
    return results;
  });
  assert.deepEqual(values, ['image/png','image/jpeg','image/webp'].map(t => [true,t,true,[37,21],[37,21],'failed']));
};
T.gridLines = async ({page}) => {
  // Subgrids borrow track sizes. Only their own names belong in the
  // resolved value, including any unfilled lines and empty repeats.
  await page.setContent(`<main style="display:grid;grid-template-columns:repeat(7, [parent] 24px)">
    <section style="display:grid;direction:rtl;grid-column:2/span 5;grid-template-columns:subgrid [first] repeat(auto-fill,[a] [b]) [last]">
      <b style="grid-column:a 2"></b>
    </section>
  </main>`);
  const values = await page.evaluate(() => {
    const grid = document.querySelector('section');
    const read = () => [
      getComputedStyle(grid).gridTemplateColumns,
      grid.firstElementChild.getBoundingClientRect().left - grid.getBoundingClientRect().left
    ];
    const initial = read();
    grid.style.gridColumn = '2 / span 4';
    const shorter = read();
    grid.style.gridTemplateColumns = 'subgrid [] repeat(2, [a b])';
    return [initial, shorter, read()];
  });
  assert.deepEqual(values, [
    ['subgrid [first] [a] [b] [a] [b] [last]', 24],
    ['subgrid [first] [a] [b] [last] []', 0],
    ['subgrid [] [a b] [a b] [] []', 24],
  ]);
};
T.positionPrecision = async ({page}) => {
  await page.setContent('<!doctype html><div style="width:328.375px;height:176.25px"></div>');
  const values = await page.evaluate(() => {
    const box = document.querySelector('div'), computed = getComputedStyle(box);
    const read = (property, value) => {
      box.style[property] = value;
      return [box.style[property], computed[property]];
    };
    return [
      read('backgroundPosition', 'right 11% bottom'),
      read('backgroundPosition', 'calc(35% - 0px) bottom'),
      read('perspectiveOrigin', '19% 19%'),
      read('transformOrigin', '19% 19% 0px'),
      read('left', '104.5625px'), read('left', '-104.5625px'),
      read('shapeMargin', '10.12345px'), read('left', '1.012345px'),
      read('marginLeft', '1e-7px'),
      read('transform', 'rotate(90deg)'),
      read('transform', 'rotate(179.999999deg)'),
      read('fontSize', '15000px')
    ];
  });
  assert.deepEqual(values, [
    ['right 11% bottom', '89% 100%'], ['calc(35% - 0px) bottom', '35% 100%'],
    ['19% 19%', '62.3906px 33.4844px'], ['19% 19% 0px', '62.3913px 33.4875px'],
    ['104.562px', '104.562px'], ['-104.562px', '-104.562px'],
    ['10.1235px', '10.1235px'], ['1.01235px', '1.01234px'], ['1e-07px', '1e-07px'],
    ['rotate(90deg)', 'matrix(0, 1, -1, 0, 0, 0)'],
    ['rotate(180deg)', 'matrix(-1, 1.74533e-08, -1.74533e-08, -1, 0, 0)'],
    ['15000px', '10000px']
  ]);
};
T.zoomedMatrices = async ({page}) => {
  await page.setContent(`<!doctype html><style>body{margin:0}
    div{width:152.5px;height:91.375px;font-size:19.125px;zoom:2;transform-origin:10px 20px}</style>
    <div></div>`);
  const result = await page.evaluate(() => {
    const box = document.querySelector('div');
    return [
      'matrix3d(1,0,0,0,0,1,0,0,0,0,1,0,10,20,30,1)',
      'translate3d(calc(25% + 13.6px),calc(12% - 3em),2.2em)',
      'rotate(calc(min(30deg) + max(60deg)))',
      'rotate(calc(100grad)', // Open functions close at the end of the CSSOM input.
      'rotate(45deg) rotate(-45deg)'
    ].map(t => {
      box.style.transform = t;
      const {x, y} = box.getBoundingClientRect();
      // A subpixel residual can round to negative zero.
      return [getComputedStyle(box).transform, Math.round(x * 100) + 0, Math.round(y * 100) + 0];
    });
  });
  assert.deepEqual(result, [
    ['matrix3d(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 10, 20, 30, 1)', 2000, 4000],
    ['matrix3d(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 51.725, -46.41, 42.075, 1)', 10345, -9282],
    ['matrix(0, 1, -1, 0, 0, 0)', -12275, 2000],
    ['matrix(0, 1, -1, 0, 0, 0)', -12275, 2000],
    ['matrix(1, 0, 0, 1, 0, 0)', 0, 0]
  ]);
};
T.svgImageLifecycle = async ({page}) => {
  await page.setViewportSize({width:32,height:32});
  const requests = [];
  await page.route(base+'/svg-images/**', route => {
    const file = route.request().url().split('/').pop();
    requests.push(file);
    if (file === 'index') return route.fulfill({ contentType:'text/html', body:`<!doctype html>
      <style>body{margin:0}</style><script>window.events=[]</script>
      <svg width="32" height="32"><image width="32" height="32" xlink:href="missing.png"
        onerror="events.push('error')" onload="events.push('load')"/></svg>` });
    if (file === 'red.png') return route.fulfill({contentType:'image/png',
      body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==','base64')});
    return route.fulfill({status:404,body:'missing'});
  });
  await page.goto(base+'/svg-images/index');
  assert.deepEqual(await page.evaluate(() => {
    const image = document.querySelector('image');
    let error;
    try { document.createElement('canvas').getContext('2d').createPattern(image,'repeat'); }
    catch (e) { error = e.name; }
    return [events,error];
  }), [['error'],'InvalidStateError']);
  await page.evaluate(() => document.querySelector('image').setAttributeNS(
    'http://www.w3.org/1999/xlink','xlink:href','red.png'));
  await page.waitForFunction(() => events.includes('load'), null, {timeout:3000});
  const rgb = colors(await page.screenshot(),32,32);
  assert.equal(rgb.readUIntBE(3*(16*32+16),3),0xff0000);
  assert.deepEqual(requests,['index','missing.png','red.png']);
};
T.svgAnimatedGeometry = async ({page}) => {
  await page.setViewportSize({width:160,height:80});
  await page.setContent(`<!doctype html><style>body{margin:0}</style>
    <svg width="160" height="80">
      <rect x="4" y="4" width="20" height="20" fill="red">
        <animate attributeName="x" from="0" to="50%" dur="2s" repeatCount="2" fill="freeze"/>
      </rect>
      <text x="5 25" y="60">AB<animate attributeName="x" from="5 25" to="25 65" dur="2s"/></text>
    </svg>`);
  const result = await page.evaluate(() => {
    const svg = document.querySelector('svg'), rect = svg.querySelector('rect'), label = svg.querySelector('text');
    svg.pauseAnimations();
    const length = rect.x.animVal, list = label.x.animVal;
    const take = time => {
      svg.setCurrentTime(time);
      return [length.value, rect.getBBox().x, getComputedStyle(rect).x,
        list[1].value, label.getStartPositionOfChar(1).x];
    };
    const samples = [1, 2, 4, 0, 1].map(take);
    let error;
    try { length.value = 200; } catch (e) { error = e.name; }
    return [samples, error, rect.x.baseVal.value, rect.getAttribute('x'), rect.style.cssText,
      label.getAttribute('x'), document.elementFromPoint(45,10) === rect, document.elementFromPoint(6,10) === rect];
  });
  assert.deepEqual(result, [[
    [40,40,'25%',45,45], [0,0,'0px',25,25], [80,80,'50%',25,25],
    [0,0,'0px',25,25], [40,40,'25%',45,45]
  ], 'NoModificationAllowedError', 4, '4', '', '5 25', true, false]);
  const pixels = colors(await page.screenshot(),160,80);
  assert.equal(pixels.readUIntBE(3*(10*160+45),3),0xff0000);
  assert.equal(pixels.readUIntBE(3*(10*160+6),3),0xffffff);
  assert.deepEqual(await page.evaluate(() => {
    const rect = document.querySelector('rect'), label = document.querySelector('text');
    for (const anim of document.querySelectorAll('animate')) anim.remove();
    return [rect.x.animVal.value, rect.getBBox().x, label.x.animVal[1].value, label.getStartPositionOfChar(1).x];
  }),[4,4,25,25]);
};

T.svgMotionPath = async ({page}) => {
  await page.setViewportSize({width:200,height:100});
  await page.setContent(`<!doctype html><style>body{margin:0}</style>
    <svg width="200" height="100">
      <defs><path id="route" d="M0 0 H80 V80"/></defs>
      <rect width="10" height="10" transform="scale(2)" fill="red">
        <animateMotion dur="4s" fill="freeze"><mpath href="#route"/></animateMotion>
      </rect>
    </svg>`);
  const result = await page.evaluate(() => {
    const svg = document.querySelector('svg'), rect = svg.querySelector('rect');
    svg.pauseAnimations();
    return [0,1,2,3,4,2].map(t => {
      svg.setCurrentTime(t);
      const m = rect.getCTM(), client = rect.getBoundingClientRect(), box = svg.getBBox();
      return [m.a,m.e,m.f,client.x,client.y,box.x,box.y,rect.getBBox().x,
        document.elementFromPoint(90,10) === rect, getComputedStyle(rect).transform];
    });
  });
  const expected = (x,y) => [2,x,y,x,y,x,y,0,x===80 && y===0,'matrix(2, 0, 0, 2, 0, 0)'];
  assert.deepEqual(result,[expected(0,0),expected(40,0),expected(80,0),expected(80,40),expected(80,80),expected(80,0)]);
  const pixels = colors(await page.screenshot(),200,100);
  assert.equal(pixels.readUIntBE(3*(10*200+90),3),0xff0000);
  assert.equal(pixels.readUIntBE(3*(10*200+10),3),0xffffff);
  assert.deepEqual(await page.evaluate(() => {
    const svg = document.querySelector('svg'), rect = svg.querySelector('rect');
    document.querySelector('#route').setAttribute('d','M0 0 H60');
    svg.setCurrentTime(2);
    const changed = rect.getCTM().e;
    rect.querySelector('animateMotion').remove();
    return [changed,rect.getCTM().e,rect.getBoundingClientRect().x,document.elementFromPoint(10,10) === rect];
  }),[30,0,0,true]);
};

T.svgAnimatedLists = async ({page}) => {
  await page.setViewportSize({width:200,height:100});
  await page.setContent(`<!doctype html><style>body{margin:0}</style>
    <svg width="200" height="100">
      <linearGradient id="g" gradientUnits="userSpaceOnUse" x2="20">
        <stop offset="0" stop-color="red"/><stop offset="1" stop-color="blue"/>
        <animateTransform attributeName="gradientTransform" type="translate" from="0" to="40" dur="4s"/>
      </linearGradient>
      <polygon points="0,0 20,0 20,20 0,20" transform="translate(10)" fill="url(#g)">
        <animate attributeName="points" by="0,0 80,0 80,0 0,0" dur="4s"/>
        <animateTransform attributeName="transform" type="translate" from="0" to="80" additive="sum" dur="4s"/>
      </polygon>
    </svg>`);
  assert.deepEqual(await page.evaluate(() => {
    const svg = document.querySelector('svg'), poly = svg.querySelector('polygon');
    const points = poly.animatedPoints, transforms = poly.transform.animVal;
    svg.pauseAnimations();
    svg.setCurrentTime(2);
    const errors = [];
    try { points[1].x = 30; } catch (e) { errors.push(e.name); }
    try { transforms.getItem(1).setTranslate(15,0); } catch (e) { errors.push(e.name); }
    return [poly.points[1].x,points[1].x,poly.transform.baseVal.numberOfItems,transforms.numberOfItems,
      poly.getBBox().width,poly.getCTM().e,poly.getBoundingClientRect().x,
      document.elementFromPoint(105,10) === poly,errors];
  }),[20,60,1,2,60,50,50,true,['NoModificationAllowedError','NoModificationAllowedError']]);
  const pixels = colors(await page.screenshot(),200,100);
  assert.deepEqual([15,55,105].map(x => pixels.readUIntBE(3*(10*200+x),3)),[0xffffff,0xff0000,0x0000ff]);
  assert.deepEqual(await page.evaluate(() => {
    const poly = document.querySelector('polygon');
    document.querySelector('svg').setCurrentTime(5);
    return [poly.animatedPoints[1].x,poly.getBBox().width,poly.getCTM().e];
  }),[20,20,10]);
};

T.svgEmbeddedDrawing = async ({page}) => {
  await page.setViewportSize({width:120,height:60});
  const source = 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40">
    <rect width="20" height="40" fill="red"/><rect x="20" width="40" height="40" fill="blue"/>
    <path d="M20 0V40" vector-effect="non-scaling-stroke" stroke="black" stroke-width="4"/>
  </svg>`);
  await page.setContent(`<!doctype html><style>body{margin:0}</style>
    <svg width="120" height="60"><image x="10" y="10" width="100" height="40" href="${source}"/></svg>`);
  const sample = async () => {
    const pixels = colors(await page.screenshot(),120,60);
    return [5,15,45,57,59,61,63,75,105,115].map(x => pixels.readUIntBE(3*(120*30+x),3));
  };
  const white = 0xffffff, red = 0xff0000, blue = 0x0000ff;
  assert.deepEqual(await sample(),[white,white,red,red,0,0,blue,blue,white,white]);
  await page.evaluate(() => document.querySelector('image').setAttribute('preserveAspectRatio','none'));
  assert.deepEqual(await sample(),[white,red,red,red,0,0,blue,blue,blue,white]);
  await page.evaluate(() => document.querySelector('image').removeAttribute('href'));
  assert.deepEqual(await sample(), Array(10).fill(white));
};

T.svgImageSize = async ({page}) => {
  await page.setViewportSize({width:100,height:30});
  const raster = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 20;
    canvas.height = 10;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = 'lime';
    ctx.fillRect(0,0,20,10);
    return canvas.toDataURL();
  });
  const drawing = 'data:image/svg+xml,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="10"><rect width="20" height="10" fill="lime"/></svg>');
  await page.setContent(`<!doctype html><style>body{margin:0}</style>
    <svg width="100" height="30">
      <image x="2" y="2" height="20" href="${raster}"/>
      <image x="52" y="2" height="20" href="${drawing}"/>
    </svg>`);
  for (const width of [null,0,-10,'auto','css-auto',null]) {
    const boxes = await page.evaluate(value => Array.from(document.querySelectorAll('image'), img => {
      if (value === null) img.removeAttribute('width');
      else img.setAttribute('width',value === 'css-auto' ? 'auto' : value);
      img.style.width = value === 'css-auto' ? 'auto' : '';
      const x = img.x.baseVal.value;
      return [getComputedStyle(img).width, img.getBBox().width, img.getBoundingClientRect().width,
        document.elementFromPoint(x+10,10) === img];
    }),width);
    const visible = width !== 0 && width !== 'auto';
    const expected = visible ? ['40px',40,40,true] : ['0px',0,0,false];
    assert.deepEqual(boxes,[expected,expected]);
    const pixels = colors(await page.screenshot(),100,30);
    for (const x of [12,62]) assert.equal(pixels.readUIntBE(3*(100*10+x),3),visible ? 0x00ff00 : 0xffffff);
  }
};

T.svgImageSubresources = async ({page}) => {
  await page.setViewportSize({width:40,height:20});
  const requests = [];
  const nested = 'data:image/svg+xml,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><rect width="20" height="20" fill="green"/></svg>');
  await page.route(base+'/drawing/**', route => {
    const file = route.request().url().split('/').pop();
    requests.push(file);
    if (file === 'index') return route.fulfill({contentType:'text/html',body:`<!doctype html><style>body{margin:0}</style>
      <svg width="40" height="20"><image width="40" height="20" href="picture.svg"/></svg>`});
    if (file === 'picture.svg') return route.fulfill({contentType:'image/svg+xml',body:`
      <svg xmlns="http://www.w3.org/2000/svg" width="40" height="20">
        <image width="20" height="20" href="${nested}"/>
        <image x="20" width="20" height="20" href="${base}/drawing/external.png"/>
        <script href="${base}/drawing/external.js"/>
      </svg>`});
    return route.fulfill({status:404,body:'unexpected request'});
  });
  await page.goto(base+'/drawing/index');
  const pixels = colors(await page.screenshot(),40,20);
  // The blocked image may show a broken-image icon. Check the inline
  // drawing's pixels and use the request log to verify isolation.
  assert.equal(pixels.readUIntBE(3*(40*10+10),3),0x008000);
  assert.deepEqual(requests,['index','picture.svg']);
};

T.rootEffects = async ({page}) => {
  await page.setViewportSize({width:160,height:100});
  await page.setContent(`<!doctype html><style>
    body{margin:0;background:#123456}
    div{width:24px;height:24px;background:#ff0000}
  </style><div></div>`);
  // Sample a child and the propagated canvas well below the root box.
  const sample = async style => {
    await page.evaluate(style => document.documentElement.style.cssText = style,style);
    const pixels = colors(await page.screenshot(),160,100);
    return [[5,5],[150,90]].map(([x,y])=>pixels.readUIntBE(3*(160*y+x),3));
  };
  assert.deepEqual(await sample(''),[0xff0000,0x123456]);
  assert.deepEqual(await sample('filter:invert(1)'),[0x00ffff,0xedcba9]);
  assert.deepEqual(await sample('background:black;filter:invert(1)'),[0x00ffff,0xffffff]);
  assert.deepEqual(await sample('opacity:0'),[0xffffff,0xffffff]);
  assert.deepEqual(await sample(''),[0xff0000,0x123456]);
};

T.svgViewportPan = async ({page}) => {
  await page.setViewportSize({width:200,height:200});
  await page.setContent(`<!doctype html><style>body{margin:0}</style>
    <svg width="200" height="200">
      <rect width="0.3" height="15"/>
      <rect id="target" x="30" y="12" width="17" height="24" fill="green"/>
    </svg>`);
  const inspect = () => page.evaluate(() => {
    const target = document.querySelector('#target');
    const box = target.getBoundingClientRect();
    const m = target.getScreenCTM();
    return [getComputedStyle(document.querySelector('rect')).width,box.x,box.y,box.width,m.a,m.e,
      document.elementFromPoint(35,32).id,document.elementFromPoint(59,32).id];
  });
  const pixel = async () => colors(await page.screenshot(),200,200).readUIntBE(3*(200*32+59),3);
  assert.deepEqual(await inspect(),['0.3px',30,12,17,1,0,'target','']);
  assert.equal(await pixel(),0xffffff);
  await page.evaluate(() => {
    const svg = document.querySelector('svg');
    const point = svg.currentTranslate;
    point.x = -20;
    svg.currentScale = 2;
  });
  assert.deepEqual(await inspect(),['0.3px',40,24,34,2,-20,'','target']);
  assert.equal(await pixel(),0x008000);
};

T.svgForeignObject = async ({page}) => {
  await page.setViewportSize({width:200,height:120});
  await page.setContent(`<!doctype html><style>body{margin:0}</style>
    <svg width="200" height="120" viewBox="0 0 100 60">
      <g transform="translate(5 4)">
        <foreignObject id="fo" x="10" y="6" width="40" height="30">
          <div id="tile" style="position:absolute;left:5px;top:3px;width:100%;height:100%;background:lime"></div>
        </foreignObject>
        <rect id="cover" x="20" y="11" width="5" height="10" fill="blue"/>
      </g>
    </svg>`);
  const inspect = () => page.evaluate(() => {
    const rect = document.querySelector('#tile').getBoundingClientRect();
    return [document.querySelector('#tile').offsetParent?.id,rect.x,rect.y,rect.width,rect.height,...[44,54,104,115].map(x => document.elementFromPoint(x,36).id)];
  });
  const samples = async () => {
    const pixels = colors(await page.screenshot(),200,120);
    return [44,54,104,115].map(x => pixels.readUIntBE(3*(200*36+x),3));
  };
  assert.deepEqual(await inspect(),['fo',40,26,80,60,'tile','cover','tile','']);
  assert.deepEqual(await samples(),[0x00ff00,0x0000ff,0x00ff00,0xffffff]);
  await page.evaluate(() => {
    const tile = document.querySelector('#tile');
    tile.addEventListener('click', () => tile.style.background = 'red');
    const fo = document.querySelector('#fo');
    fo.setAttribute('x', '15');
    fo.setAttribute('width', '30');
    fo.style.overflow = 'visible';
  });
  await page.mouse.click(104,36);
  assert.deepEqual(await inspect(),['fo',50,26,60,60,'fo','cover','tile','']);
  assert.deepEqual(await samples(),[0xffffff,0x0000ff,0xff0000,0xffffff]);
};

T.svgMarkerPaint = async ({page}) => {
  await page.setViewportSize({width:120,height:60});
  await page.setContent(`<!doctype html><style>body{margin:0}</style>
    <svg width="120" height="60">
      <marker id="tip" markerWidth="12" markerHeight="10" refY="5" orient="auto" markerUnits="userSpaceOnUse">
        <rect width="12" height="10" fill="context-stroke"/>
        <rect width="12" height="10" fill="red" requiredExtensions=""/>
      </marker>
      <svg id="inner" style="transform:scale(.5);transform-origin:center">
        <path d="M10 10H100V40" marker-end="url(#tip)" stroke="blue" fill="none"/>
      </svg>
    </svg>`);
  assert.equal(await page.evaluate(() => getComputedStyle(inner).transformOrigin),'60px 30px');
  for (const [stroke, expected] of [['blue',0x0000ff],['green',0x008000]]) {
    await page.evaluate(color => document.querySelector('path').setAttribute('stroke',color),stroke);
    const pixels = colors(await page.screenshot(),120,60);
    const rgb = (x,y) => pixels.readUIntBE(3*(120*y+x),3);
    assert.deepEqual([rgb(80,38),rgb(84,36),rgb(80,44)],[expected,0xffffff,0xffffff]);
  }
};

T.svgPatternPaint = async ({page}) => {
  await page.setViewportSize({width:100,height:60});
  await page.setContent(`<!doctype html><style>body{margin:0}</style>
    <svg width="100" height="60">
      <defs>
        <pattern id="stripes" patternUnits="userSpaceOnUse" width="20" height="20">
          <rect width="10" height="20" fill="red"/>
          <animateTransform attributeName="patternTransform" type="translate" from="0" to="20" dur="2s"/>
        </pattern>
        <pattern id="moving" href="#stripes"/>
        <linearGradient id="border"><stop stop-color="lime" offset=".25"/><stop stop-color="blue" offset=".75"/></linearGradient>
      </defs>
      <rect x="5" y="5" width="90" height="50" fill="url(#moving)" stroke="url(#border)" stroke-width="4"/>
    </svg>`);
  for (const t of [0,1,0]) {
    const dx = await page.evaluate(t => {
      const svg = document.querySelector('svg');
      svg.pauseAnimations();
      svg.setCurrentTime(t);
      return document.querySelector('#stripes').patternTransform.animVal.getItem(0).matrix.e;
    },t);
    assert.equal(dx,10*t);
    const pixels = colors(await page.screenshot(),100,60);
    const rgb = (x,y) => pixels.readUIntBE(3*(100*y+x),3);
    assert.deepEqual([15,25,35,45].map(x => rgb(x,15)), t ?
      [0xff0000,0xffffff,0xff0000,0xffffff] : [0xffffff,0xff0000,0xffffff,0xff0000]);
    assert.deepEqual([rgb(15,5),rgb(85,5),rgb(0,0)],[0x00ff00,0x0000ff,0xffffff]);
  }
};

T.svgPathAnimation = async ({page}) => {
  await page.setViewportSize({width:120,height:60});
  await page.setContent(`<!doctype html><style>body{margin:0}</style>
    <svg width="120" height="60">
      <path d="M0 0 H20 V40 H0 Z" fill="blue">
        <animate attributeName="d" to="M0 0 h100 v40 H0 Z" dur="2s" fill="freeze"/>
      </path>
    </svg>`);
  for (const [time,width] of [[0,20],[1,60],[2,100],[0,20]]) {
    assert.deepEqual(await page.evaluate(t => {
      const svg = document.querySelector('svg'), path = svg.querySelector('path');
      svg.pauseAnimations();
      svg.setCurrentTime(t);
      return [path.getTotalLength(),path.getBBox().width,path.getAttribute('d')];
    },time),[2*(width+40),width,'M0 0 H20 V40 H0 Z']);
    const pixels = colors(await page.screenshot(),120,60);
    for (const x of [10,40,80,110])
      assert.equal(pixels.readUIntBE(3*(20*120+x),3),x < width ? 0x0000ff : 0xffffff);
  }
};

T.svgPaintCascade = async ({page}) => {
  await page.setViewportSize({width:200,height:120});
  await page.setContent(`<!doctype html><style>body{margin:0}</style>
    <svg width="200" height="120"><defs>
      <linearGradient id="lg" gradientTransform="translate(0.5 0)">
        <stop stop-color="red"/><stop offset=".5" stop-color="red"/><stop offset=".5" stop-color="blue"/>
      </linearGradient>
      <mask id="cut"><rect width="25" height="100" fill="white"/></mask>
    </defs>
    <rect width="100" height="45" fill="url(#lg)"/>
    <rect id="mixed" y="52" width="100" height="40" fill="lime" style="
      mask-image:url(#cut),linear-gradient(black,black);mask-repeat:no-repeat;mask-size:100%,50% 100%"/>
    <path d="M105,0 H200 V50 H105 z" fill="purple"/></svg>`);
  const sample = async () => {
    const pixels = colors(await page.screenshot(),200,120);
    const data = await page.evaluate(() => {
      const path = document.querySelector('path');
      return [getComputedStyle(path).d,path.getTotalLength()];
    });
    return [...data,...[[80,15],[15,64],[40,64],[70,64],[110,25]].map(([x,y]) =>
      pixels.readUIntBE(3*(200*y+x),3))];
  };
  assert.deepEqual(await sample(),['path("M 105 0 H 200 V 50 H 105 Z")',290,0xff0000,0x00ff00,0x00ff00,0xffffff,0x800080]);
  await page.evaluate(() => {
    document.querySelector('#lg').style.transform = 'scale(1)';
    document.querySelector('path').style.d = 'none';
    document.querySelector('#mixed').style.maskComposite = 'exclude';
  });
  assert.deepEqual(await sample(),['none',0,0x0000ff,0xffffff,0x00ff00,0xffffff,0xffffff]);
};

T.svgAnimatedViewBox = async ({page}) => {
  await page.setViewportSize({width:200,height:100});
  await page.setContent(`<!doctype html><style>body{margin:0}</style>
    <svg width="200" height="100" viewBox="0 0 200 100">
      <animate attributeName="viewBox" dur="3s" by="0 0 -150 -75" fill="freeze"/>
      <filter id="f" color-interpolation-filters="sRGB">
        <feConvolveMatrix order="1" kernelMatrix="1" divisor="1" preserveAlpha="true">
          <animate attributeName="divisor" dur="2s" from="1" to="2" fill="freeze"/>
        </feConvolveMatrix>
      </filter>
      <rect x="20" y="5" width="20" height="20" fill="red" filter="url(#f)"/>
    </svg>`);
  assert.deepEqual(await page.evaluate(() => {
    const svg = document.querySelector('svg'), rect = svg.querySelector('rect');
    const box = svg.viewBox, filter = svg.querySelector('feConvolveMatrix');
    svg.pauseAnimations();
    return [0,2].map(t => {
      svg.setCurrentTime(t);
      return [box.baseVal.width,box.animVal.width,rect.getCTM().a,rect.getBoundingClientRect().x,
        filter.divisor.baseVal,filter.divisor.animVal,document.elementFromPoint(60,20) === rect];
    });
  }),[[200,200,1,20,1,1,false],[200,100,2,40,1,2,true]]);
  const pixels = colors(await page.screenshot(),200,100);
  assert.equal(pixels.readUIntBE(3*(20*200+30),3),0xffffff);
  assert.ok(Math.abs(pixels[3*(20*200+60)]-128) <= 1);
};

T.svgAnimatedSeek = async ({page}) => {
  await page.setContent(`<!doctype html><svg>
    <rect x="2" width="10" height="10" style="opacity:.2">
      <animate attributeName="x" to="10" dur="4s"/>
      <animate attributeName="opacity" to="1" dur="4s"/>
    </rect></svg>`);
  const result = await page.evaluate(() => {
    const svg = document.querySelector('svg'), r = svg.querySelector('rect');
    svg.pauseAnimations();
    const length = r.x.animVal;
    let reads = 0;
    Object.defineProperty(r, 'x', {get() { reads++; return null; }});
    const states = [2,3,2,0].map(t => {
      svg.setCurrentTime(t);
      return [length.value, getComputedStyle(r).opacity];
    });
    return [states,reads];
  });
  assert.deepEqual(result, [[[6,'0.6'],[8,'0.8'],[6,'0.6'],[2,'0.2']],0]);
};

T.svgAnimatedClass = async ({page}) => {
  await page.setContent(`<!doctype html><style>
    .on rect { fill: red } [class=on] { opacity: .5 }
  </style><svg><g class="off"><animate attributeName="class" values="off;on;" dur="4s" fill="freeze"/>
    <rect width="20" height="20"/></g></svg>`);
  const result = await page.evaluate(() => {
    const svg = document.querySelector('svg'), g = svg.querySelector('g'), rect = svg.querySelector('rect');
    svg.pauseAnimations();
    const changes = new MutationObserver(() => {});
    changes.observe(g, {attributes:true});
    const states = [0,2,4,0].map(t => {
      svg.setCurrentTime(t);
      return [g.className.animVal, g.matches('.on'), g.matches('[class=on]'), getComputedStyle(rect).fill];
    });
    return [states, g.className.baseVal, g.classList.value, g.getAttribute('class'), changes.takeRecords().length];
  });
  const off = ['off',false,false,'rgb(0, 0, 0)'], on = ['on',true,false,'rgb(255, 0, 0)'];
  assert.deepEqual(result, [[off,on,on,off],'off','off','off',0]);
};

T.svgInterfaces = async ({page}) => {
  await page.setContent(`<!doctype html><svg width="200" height="120">
  <rect id="square" x="4" y="4" width="12" height="12"/><g systemLanguage="en, de">
    <animate attributeName="opacity" begin="indefinite" dur="1500ms" from="0" to="1"/>
  </g><text y="60">ABCDE</text>
</svg>`);
  const result = await page.evaluate(async () => {
    const svg = document.querySelector('svg'), g = svg.querySelector('g');
    const list = g.systemLanguage, initial = [...list];
    list.appendItem('fr');
    const attr = g.getAttribute('systemLanguage');
    g.setAttribute('systemLanguage','sv,en');
    const reread = list[0];
    list.clear();
    const rect = svg.createSVGRect();
    rect.x = 0; rect.y = 0; rect.width = 40; rect.height = 40;
    const matches = Array.from(svg.getEnclosureList(rect, null), e => e.id);
    const text = svg.querySelector('text');
    text.selectSubString(1, 3);
    const selected = getSelection().toString();
    svg.deselectAll();
    const result = [initial, attr, reread, list === g.systemLanguage, g.hasAttribute('systemLanguage'), matches, selected, getSelection().rangeCount];
    svg.pauseAnimations();
    svg.setCurrentTime(3);
    const anim = svg.querySelector('animate');
    result.push(svg.animationsPaused(), anim.getCurrentTime(), anim.getSimpleDuration());
    const events = [];
    const began = new Promise(resolve => { anim.onbegin = e => { events.push(e.type); resolve(); }; });
    const ended = new Promise(resolve => anim.addEventListener('endEvent', e => { events.push(e.type); resolve(); }));
    anim.beginElementAt(1);
    svg.setCurrentTime(4);
    await began;
    svg.setCurrentTime(4.75);
    result.push(events.length, getComputedStyle(g).opacity);
    anim.endElementAt(0.25);
    svg.setCurrentTime(5.1);
    await ended;
    return [...result, events, getComputedStyle(g).opacity];
  });
  assert.deepEqual(result, [
    ['en','de'], 'en,de,fr', 'sv', true, false, ['square'], 'BCD', 0,
    true, 3, 1.5, 1, '0.5', ['beginEvent', 'endEvent'], '1'
  ]);
};

T.svgTransforms = async ({page}) => {
  await page.setContent(`<!doctype html><style>body{margin:0}svg{display:block}</style>
    <svg width="200" height="100" transform="rotate(45,10,20)">
      <g transform="translate(10 20)"><rect width="20" height="10" x="4" y="3" fill="green"></rect></g>
    </svg><span style="transform:translate(50%,50%)">text</span>`);
  const result = await page.evaluate(() => {
    const svg = document.querySelector('svg'), g = svg.querySelector('g'), rect = g.firstElementChild;
    const position = () => {
      const {x,y} = rect.getBoundingClientRect();
      return [x, y, document.elementFromPoint(x+1,y+1) === rect];
    };
    const width = Math.round(svg.getBoundingClientRect().width * 1000);
    const matrix = getComputedStyle(svg).transform;
    svg.style.transform = 'none';
    const translated = position();
    g.style.transform = 'none';
    const reset = position();
    g.style.removeProperty('transform');
    const restored = position();
    g.setAttribute('transform','translate(10px,20px)');
    return [width, matrix, translated, reset, restored, getComputedStyle(g).transform,
            getComputedStyle(document.querySelector('span')).transform];
  });
  assert.deepEqual(result, [
    212132, 'matrix(0.707107, 0.707107, -0.707107, 0.707107, 17.0711, -1.2132)',
    [14,23,true], [4,3,true], [14,23,true], 'none', 'matrix(1, 0, 0, 1, 0, 0)'
  ]);
};
T.svgDimensions = async ({page}) => {
  // Even a zero-size drawing decodes. Compare the DOM dimensions with
  // layout on both sides of a change to the grid item's alignment.
  await page.setContent('<style>main{display:grid;grid-template-columns:120px;place-items:start}</style><main></main>');
  const sizes = await page.evaluate(async () => {
    const results = [];
    for (const attrs of ['width="0px" height="20px"', 'width="24px" height="0"',
                         'width="0" height="0"', 'width="20" viewBox="0 0 36 0"',
                         'width="0" height="20" viewBox="0 0 50 100"',
                         'style="font-size:10px" width="2em" height="4rem"',
                         'width="2.51" height="20"']) {
      const img = new Image();
      const svg = '<svg xmlns="http://www.w3.org/2000/svg" '+attrs+'></svg>';
      img.src = 'data:image/svg+xml,' + encodeURIComponent(svg);
      document.querySelector('main').append(img);
      await img.decode();
      const rect = img.getBoundingClientRect();
      img.style.justifySelf = 'stretch';
      results.push([img.naturalWidth, img.naturalHeight, rect.width, rect.height, img.offsetWidth]);
    }
    return results;
  });
  assert.deepEqual(sizes, [
    [0,20,0,20,120], [24,0,24,0,120], [0,0,0,0,120], [20,150,20,150,120],
    [0,20,0,0,120], [20,40,20,40,120], [3,20,2.5,20.03125,120],
  ]);
};
if (process.env.KS_BROTLI === '1' || only.includes('woff2')) {
  T.woff2 = async ({page}) => {
    // Package a bundled font with null table transforms so we can exercise the
    // Brotli stream from both URL and binary sources without a network font.
    const font = await readFile(new URL('../fonts/LiberationMono-Regular.ttf', import.meta.url));
    const head = Buffer.alloc(48), directory = [], data = [];
    head.write('wOF2');
    font.copy(head, 4, 0, 4);
    const count = font.readUInt16BE(4);
    head.writeUInt16BE(count, 12);
    head.writeUInt32BE(font.length, 16);
    for (let i = 0; i < count; i++) {
      const pos = 12 + i * 16;
      const tag = font.toString('ascii', pos, pos + 4);
      const offset = font.readUInt32BE(pos + 8), length = font.readUInt32BE(pos + 12);
      const size = [length & 127];
      for (let n = length >>> 7; n; n >>>= 7) size.unshift((n & 127) | 128);
      directory.push(tag === 'glyf' || tag === 'loca' ? 255 : 63, ...Buffer.from(tag), ...size);
      data.push(font.subarray(offset, offset + length));
    }
    const stream = brotliCompressSync(Buffer.concat(data), {params: {[zlib.BROTLI_PARAM_QUALITY]: 4}});
    const pad = Buffer.alloc(-(head.length + directory.length + stream.length) & 3);
    head.writeUInt32BE(head.length + directory.length + stream.length + pad.length, 8);
    head.writeUInt32BE(stream.length, 20);
    const woff2 = Buffer.concat([head, Buffer.from(directory), stream, pad]);
    await page.setContent('<!doctype html><span style="display:inline-block"></span>');
    const results = await page.evaluate(async base64 => {
      const bytes = Uint8Array.from(atob(base64), c => c.charCodeAt(0));
      const a = new FontFace('Binary', bytes);
      const b = new FontFace('FromURL', 'url(data:font/woff2;base64,' + base64 + ') format("woff2")');
      const widths = [];
      for (const face of [a, b]) {
        document.fonts.add(face);
        await face.load();
        const span = document.querySelector('span');
        span.style.font = '20px ' + face.family;
        for (const text of ['iiiiii', 'WWWWWW']) {
          span.textContent = text;
          widths.push(span.getBoundingClientRect().width);
        }
      }
      const invalid = new FontFace('Truncated', bytes.slice(0, -32));
      try { await invalid.load(); } catch (e) { widths.push(e.name, invalid.status); }
      return widths;
    }, woff2.toString('base64'));
    assert.deepEqual(results, [72, 72, 72, 72, 'SyntaxError', 'error']);
  };
}

// A first canvas draw can use an available face without waiting for a task.
// A cold draw must start the load but use fallback metrics for that draw.
T.canvasMetrics = options => canvasMetrics(options,base,experimental);
T.canvasTextDirection = async ({page}) => {
  await page.setContent(`<!doctype html><style>span{font:32px Arial;white-space:pre}</style>
    <span></span><canvas width="320" height="60"></canvas>`);
  const { widths, sameInk, joined } = await page.evaluate(() => {
    const span = document.querySelector('span'), canvas = document.querySelector('canvas');
    const ctx = canvas.getContext('2d');
    ctx.font = '32px Arial';
    ctx.textAlign = 'left';
    const widths = [];
    for (const dir of ['ltr', 'rtl']) {
      ctx.direction = span.dir = dir;
      for (const text of ['مرحبا', 'سلام', 'لا', 'abc مرحبا 123', 'ABC אבג 12', 'AV אבג AV']) {
        span.textContent = text;
        widths.push([dir, text, span.getBoundingClientRect().width, ctx.measureText(text).width]);
      }
    }
    // The logical runs swap places when the base direction flips.
    // Their visual order, including the letters inside each run, is identical.
    const draw = (dir, text) => {
      canvas.dir = dir;
      ctx.direction = 'inherit';
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.fillText(text, 2, 40);
      return ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    };
    const a = draw('ltr', 'ABC אבג'), b = draw('rtl', 'אבג ABC');
    const joined = [];
    for (const dir of ['ltr', 'rtl']) {
      span.dir = dir;
      for (const [plain, marked] of [['سلام', 'سَلَام'], ['لا', 'لَا'], ['بلا', 'بلَّا'], ['لأ', 'لَأ'], ['لإ', 'لِإ'], ['لآ', 'لُآ']]) {
        span.textContent = marked;
        const unmarked = draw(dir, plain);
        const ink = draw(dir, marked);
        const metrics = ctx.measureText(marked);
        const clusters = metrics.getTextClusters?.().sort((a,b) => a.start - b.start);
        joined.push({dir, marked, plain:ctx.measureText(plain).width, canvas:metrics.width,
          dom:span.getBoundingClientRect().width, markPainted:ink.some((v,i) => v !== unmarked[i]),
          clusters:clusters?.map(c => [c.start,c.end,c.text])});
      }
    }
    return { widths, joined, sameInk: a.some(v => v) && a.every((v, i) => v === b[i]) };
  });
  for (const [dir, text, dom, canvas] of widths)
    assert.ok(Math.abs(dom - canvas) <= 1 / 64, `${dir} ${text}: DOM ${dom}, canvas ${canvas}`);
  assert.ok(sameInk);
  console.log('Arabic vowel marks', JSON.stringify(joined));
  for (const {dir, marked, plain, canvas, dom, markPainted, clusters} of joined) {
    const label = dir + ' ' + marked;
    assert.ok(Math.abs(dom - canvas) <= 1 / 64, label);
    assert.ok(Math.abs(plain - canvas) <= 1 / 64, label);
    assert.ok(markPainted, label);
    if (!real) {
      const runs = [...new Intl.Segmenter('ar').segment(marked)];
      assert.deepEqual(clusters, runs.map(({index,segment}) => [index, index+segment.length, segment]), label);
    }
  }
};

T.fontFamilyOverrides = async ({page,context}) => {
  const c = await context.newCDPSession(page);
  const html = `<!doctype html><style>
    main,aside{width:max-content;font:20px/1 monospace}
    aside{font-family:"Courier New"}
    div{width:max-content;font-size:20px}
    </style><main>iiiiiiii</main><aside>iiiiiiii</aside>
    <div>iiiiiiii</div><div style="font-family:serif">iiiiiiii</div>`;
  const measure = frame => frame.evaluate(() => {
    const canvas = document.createElement('canvas').getContext('2d');
    canvas.font='20px monospace';
    return [document.querySelector('main').offsetWidth,document.querySelector('aside').offsetWidth,
      Math.round(canvas.measureText('iiiiiiii').width), ...Array.from(document.querySelectorAll('div'), d=>d.offsetWidth)];
  });
  const url = 'data:text/html,' + encodeURIComponent(html);
  await page.goto(url);
  const initial = await measure(page);
  await c.send('Page.setFontFamilies',{fontFamilies:{fixed:'Arial',standard:'Courier New',serif:'Arial'}});
  const overridden = await measure(page);
  assert.ok(overridden[0] < initial[0]*0.75, JSON.stringify([initial,overridden]));
  assert.equal(overridden[0],overridden[2]);
  assert.equal(overridden[1],initial[1]);
  assert.equal(overridden[3],initial[1]);
  assert.equal(overridden[4],overridden[0]);
  await assert.rejects(c.send('Page.setFontFamilies',{fontFamilies:{fixed:'Courier New'}}),/only be set once/);
  await page.goto(url+'%20');
  assert.deepEqual(await measure(page),overridden);
  await page.evaluate(html=>{
    const f=document.createElement('iframe');
    f.srcdoc=html;
    const ready=new Promise(resolve=>f.onload=()=>resolve(true));
    document.body.appendChild(f);
    return ready;
  },html);
  assert.deepEqual(await measure(page.frames()[1]),overridden);
  await c.detach();
  assert.deepEqual(await measure(page),initial);
};

T.canvasFontCache = async ({page}) => {
  const sample = async (policy, visit) => {
    await page.goto(base + '/fixture.html?' + policy + visit);
    return page.evaluate(async policy => {
      const style = document.head.appendChild(document.createElement('style'));
      style.textContent = '@font-face{font-family:CanvasFixture;src:url(/canvas-face?' + policy + ')}';
      const ctx = document.createElement('canvas').getContext('2d');
      const set = document.fonts;
      await set.ready;
      const events = [];
      for (const type of ['loading','loadingdone','loadingerror'])
        set.addEventListener(type, e => events.push([type,e.fontfaces.length,set.status]));
      ctx.font = '32px CanvasFixture, serif';
      const first = ctx.measureText('iiii').width;
      const state = [[...set][0].status,set.status];
      await set.ready;
      const final = ctx.measureText('iiii').width;
      return {first,final,state,events};
    },policy);
  };
  for (const policy of ['fresh','uncached']) {
    for (let visit=0;visit<2;visit++) {
      const hit = policy === 'fresh' && visit === 1;
      const {first,final,state,events} = await sample(policy,visit);
      assert.deepEqual(state,[hit ? 'loaded' : 'loading','loading']);
      assert.deepEqual(events,[['loading',0,'loading'],['loadingdone',1,'loaded']]);
      assert.ok(final > 70 && final < 80);
      assert.equal(first === final, hit);
    }
  }
};
T.canvasFontDrawAfterLoad = async ({page}) => {
  await page.goto(base + '/fixture.html?canvas-font-draw');
  const result = await page.evaluate(async () => {
    const style = document.head.appendChild(document.createElement('style'));
    style.textContent = '@font-face{font-family:CanvasDelayed;src:url(/canvas-face?delayed)}';
    const canvas = document.body.appendChild(document.createElement('canvas'));
    const ctx = canvas.getContext('2d');
    const ink = () => ctx.getImageData(0,0,120,40).data;
    const draw = font => {
      ctx.clearRect(0,0,120,40);
      ctx.font = font;
      ctx.fillText('iiii', 2, 32);
      return ink();
    };
    const equals = (a,b) => a.every((byte,i) => byte === b[i]);
    const fallback = draw('32px serif');
    const first = draw('32px CanvasDelayed, serif');
    const loaded = await document.fonts.load('32px CanvasDelayed', 'iiii');
    await document.fonts.ready;
    const beforeRedraw = ink();
    const final = draw('32px CanvasDelayed, serif');
    return [equals(fallback, first), equals(first,beforeRedraw), !equals(beforeRedraw,final),
      final.some(Boolean), loaded.length, loaded[0]?.status, ctx.measureText('iiii').width];
  });
  assert.deepEqual(result.slice(0,6), [true,true,true,true,1,'loaded']);
  assert(result[6] > 70 && result[6] < 80, 'downloaded monospace text width');
};
T.fontRanges = async ({page}) => {
  await page.goto(base);
  await page.setContent(`<!doctype html><style>
    @font-face { font-family: Fixture; src: url(/LiberationSans-Regular.ttf); unicode-range: U+0020-005F }
    @font-face { font-family: Fixture; src: url(/LiberationMono-Regular.ttf); unicode-range: U+1F6??, U+1F9AA }
    @font-face { font-family: Fixture; src: url(/missing-font.woff2); unicode-range: U+0400-049F }
  </style>`);
  const values = await page.evaluate(async () => {
    const font = '16px Fixture', set = document.fonts;
    const checks = () => [set.check(font), set.check(font, ''), set.check(font, 'z'), set.check(font, '🚏')];
    const before = checks(), empty = await set.load(font, ''), afterEmpty = [...set].map(f => f.status);
    const emoji = await set.load(font, '🦪'), afterEmoji = checks();
    const space = await set.load(font);
    let failure;
    try { await set.load(font, 'Б'); } catch (e) { failure = e.name; }
    return [before, empty.length, afterEmpty, emoji.length, afterEmoji, space.length, checks(), failure];
  });
  assert.deepEqual(values, [
    [false, true, true, false], 0, ['unloaded', 'unloaded', 'unloaded'],
    1, [false, true, true, true], 1, [true, true, true, true], 'NetworkError'
  ]);
};
// Reorder already loaded faces without changing either @font-face rule.
T.fontLayerOrder = async ({page}) => {
  await page.goto(base);
  await page.setContent(`<!doctype html><style id="order"></style>
    <style>
      /* Include a non-BMP character 🌊 before the rules. */
      @layer mono { @font-face { font-family: Fixture; src: url(/LiberationMono-Regular.ttf) } }
      @layer sans { @font-face { font-family: Fixture; src: url(/LiberationSans-Regular.ttf) } }
      @media print { @font-face { font-family: Fixture; src: url(/LiberationMono-Regular.ttf) } }
      #sample { font: 32px Fixture; width: max-content }
    </style><div id="sample">iiiiiiiiii</div>`);
  const widths = await page.evaluate(async () => {
    const sheet = document.querySelector('#order').sheet;
    const measure = async () => {
      await document.fonts.load('32px Fixture');
      return document.querySelector('#sample').offsetWidth;
    };
    const first = await measure();
    sheet.insertRule('@layer sans {}', 0);
    const second = await measure();
    sheet.deleteRule(0);
    return [first, second, await measure()];
  });
  assert.ok(widths[1] > 2 * widths[0], JSON.stringify(widths));
  assert.equal(widths[2], widths[0]);
};

T.inlineStyleLifetime = async ({page,context}) => {
  await page.setContent('<div id="moving"></div><div style="width:37px" id="fixed"></div>');
  await page.evaluate(() => {
    window.saved = document.getElementById('fixed');
    void saved.offsetWidth;
    saved.remove();
    const moving = document.getElementById('moving');
    for (let i=1; i<=600; ++i) {
      if (i===301) {
        const rule = document.head.appendChild(document.createElement('style'));
        rule.textContent = '.new,.alt{height:23px}.new::before{content:"ok"}';
      }
      moving.style.width = i+'px';
      if (moving.offsetWidth!==i) throw Error('width mismatch at '+i);
    }
  });
  if (!real) {
    const c = await context.newCDPSession(page);
    const {targetId} = (await c.send('Target.getTargetInfo')).targetInfo;
    await c.send('Kitesurf.boaForceCollect',{targetId});
    const {inlineStyles} = await c.send('Kitesurf.getMemoryStats',{targetId});
    await c.detach();
    assert.ok(inlineStyles < 260, 'retained inline blocks '+inlineStyles);
  }
  assert.deepEqual(await page.evaluate(() => {
    document.body.appendChild(saved);
    const moving = document.getElementById('moving');
    moving.className = 'new';
    saved.className = 'alt';
    return [moving.offsetWidth, moving.offsetHeight, saved.offsetWidth, saved.offsetHeight,
      getComputedStyle(moving,'::before').content];
  }),[600,23,37,23,'"ok"']);
};

// Keep several independent owners of large strings while cycling enough
// declarations to compact the cache and reuse the image and text slots.
T.inlineImageLifetime = inlineImageLifetime;
T.imageTextLifetime = async ({page,context}) => {
  await page.setViewportSize({width:64,height:32});
  await page.setContent('<style>body{margin:0}div{float:left;width:32px;height:32px}</style><div></div><div></div>');
  const saved = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 192;
    const brush = canvas.getContext('2d');
    brush.fillStyle = '#2060a0';
    brush.fillRect(0,0,192,192);
    const original = canvas.toDataURL();
    const [fixed, tile] = document.querySelectorAll('div');
    fixed.style.backgroundImage = 'url("' + original + '")';
    const part = original.slice(40,-33);
    window.bookmarks = new Map([[original,part]]);
    window.change = i => {
      brush.fillStyle = 'rgb('+(i%256)+',31,77)';
      brush.fillRect(0,0,192,192);
      tile.style.backgroundImage = 'url("' + canvas.toDataURL() + '")';
      void tile.offsetWidth;
    };
    return [original,part];
  });
  assert.ok(saved[1].length > 512);
  const c = real ? null : await context.newCDPSession(page);
  const targetId = c && (await c.send('Target.getTargetInfo')).targetInfo.targetId;
  const samples = [];
  for (let batch=0;batch<10;batch++) {
    await page.evaluate(b => { for(let i=0;i<32;i++) change(32*b+i); },batch);
    const rgb = colors(await page.screenshot(),64,32);
    assert.deepEqual([16,48].map(x => rgb.readUIntBE(3*x,3)),
      [0x2060a0,((32*batch+31)%256)*65536+0x1f4d]);
    if (c) {
      await c.send('Kitesurf.boaForceCollect',{targetId});
      samples.push((await c.send('Kitesurf.getMemoryStats',{targetId})).textBytes);
    }
  }
  // Allow the image caches to warm up, then guard against keeping all
  // 224 more exports. The reference build grew by over 1 MiB here.
  if (c) assert.ok(samples.at(-1) < samples[2]+256*1024, JSON.stringify(samples));
  assert.deepEqual(await page.evaluate(() => [...bookmarks][0]),saved);
  await page.evaluate(() => {
    const tile = document.querySelectorAll('div')[1];
    tile.style.backgroundImage = 'url("' + bookmarks.keys().next().value + '")';
  });
  const rgb = colors(await page.screenshot(),64,32);
  assert.equal(rgb.readUIntBE(3*48,3),0x2060a0);
  if (c) await c.detach();
};

T.imageCredentials = async ({page}) => {
  const seen = [];
  const other = createServer((req, res) => {
    seen.push([req.headers.origin, (req.headers.cookie || '').includes('imgtest=yes')]);
    res.writeHead(200, {
      'Content-Type':'image/svg+xml', 'Cache-Control':'no-store',
      'Access-Control-Allow-Origin':base, 'Access-Control-Allow-Credentials':'true',
    });
    res.end('<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"/>');
  });
  await new Promise(resolve => other.listen(0, '127.0.0.1', resolve));
  try {
    await page.goto(base + '/');
    const result = await page.evaluate(async url => {
      document.cookie = 'imgtest=yes; Path=/';
      const load = mode => new Promise(resolve => {
        const img = new Image();
        img.crossOrigin = mode;
        img.onload = () => resolve(img.naturalWidth);
        img.onerror = () => resolve(-1);
        img.src = url;
      });
      return [await load('anonymous'), await load('use-credentials')];
    }, 'http://127.0.0.1:' + other.address().port + '/same.svg');
    assert.deepEqual(result, [4, 4]);
    assert.deepEqual(seen, [[base, false], [base, true]]);
  } finally { other.close(); }
};

T.externalFilterDocuments = async ({page}) => {
  const seen = [];
  let site, other;
  const serve = (req, res) => {
    if (req.url === '/') {
      const refs = ['"/local.svg#x"', '/local.svg#y', '"'+other+'/blocked.svg#x"',
        '"'+other+'/shared.svg#x" cross-origin(anonymous)', '"'+other+'/shared.svg#y" cross-origin(anonymous)',
        '"'+other+'/private.svg#x" cross-origin(use-credentials)',
        '"'+other+'/quiet.svg#x" cross-origin(anonymous) referrer-policy(no-referrer)'];
      res.writeHead(200, {'Content-Type':'text/html','Set-Cookie':'filtertest=yes; Path=/'});
      return res.end(`<!doctype html><link rel="stylesheet" href="/css/sheet.css">
        <style>body{margin:0;display:flex}div{width:20px;height:20px;background-color:red}</style>
        ${refs.map(u=>`<div style='filter:url(${u})'></div>`).join('')}<div class="tile"></div>`);
    }
    if (req.url === '/css/sheet.css') return res.writeHead(200,{'Content-Type':'text/css'}).end(
      '.tile{background-image:url("tile.svg" referrer-policy(unsafe-url))}');
    if (!req.url.endsWith('.svg')) return res.writeHead(404).end();
    seen.push([req.url,req.headers]);
    res.writeHead(200,{'Content-Type':'image/svg+xml','Cache-Control':'no-store',
      'Access-Control-Allow-Origin':site,'Access-Control-Allow-Credentials':'true'});
    res.end('<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20">' +
      '<filter id="x"><feFlood flood-color="lime"/></filter><filter id="y"><feFlood flood-color="blue"/></filter>' +
      '<rect width="20" height="20" fill="gold"/></svg>');
  };
  const servers = [createServer(serve),createServer(serve)];
  try {
    [site,other] = await Promise.all(servers.map(async server => {
      await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
      return 'http://127.0.0.1:' + server.address().port;
    }));
    await page.setViewportSize({width:160,height:20});
    await page.goto(site + '/');
    const rgb = colors(await page.screenshot(),160,20);
    assert.deepEqual(Array.from({length:8},(_,i)=>rgb.readUIntBE(3*(1600+20*i+10),3)),
      [0x00ff00,0x0000ff,0xff0000,0x00ff00,0x0000ff,0x00ff00,0x00ff00,0xffd700]);
    assert.deepEqual(seen.map(([url])=>url).sort(), ['/css/tile.svg','/local.svg','/private.svg','/quiet.svg','/shared.svg']);
    const headers = Object.fromEntries(seen);
    assert.equal(headers['/css/tile.svg'].referer,site + '/css/sheet.css');
    assert.equal(headers['/quiet.svg'].referer,undefined);
    assert.equal(headers['/shared.svg'].origin,site);
    assert.equal(headers['/shared.svg'].cookie,undefined);
    assert.match(headers['/private.svg'].cookie,/filtertest=yes/);
  } finally { for (const server of servers) server.close(); }
};

T.importedImageURLs = async ({page,context}) => {
  const sheets = {
    '/assets/outer.css': '@import "nested/inner.css" supports(display: block); @import "next/inner.css"; :root{--logo:url("external.svg")}#outer{background-image:var(--tile)}',
    '/assets/nested/inner.css': '#logo{background-image:var(--logo)}#direct{background-image:url("one.svg")}#indirect{background-image:var(--tile)}',
    '/assets/next/inner.css': '#next{background-image:var(--tile)}',
  };
  const seen = [];
  await page.route('**/*.css', route => route.fulfill({contentType:'text/css',
    body:sheets[new URL(route.request().url()).pathname]}));
  await page.route('**/*.svg', route => {
    seen.push(new URL(route.request().url()).pathname);
    return route.fulfill({contentType:'image/svg+xml', body:
      '<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"><rect width="4" height="4" fill="green"/></svg>'});
  });
  await page.goto(base + '/');
  await page.setContent(`<link rel="stylesheet" href="/assets/outer.css">
    <style>:root{--tile:url("two.svg")}div{width:24px;height:24px}</style>
    <div id="logo"></div><div id="direct"></div><div id="indirect"></div><div id="next"></div><div id="outer"></div>`);
  const paths = ['/assets/nested/external.svg','/assets/nested/one.svg','/assets/nested/two.svg','/assets/next/two.svg','/assets/two.svg'];
  const read = () => page.evaluate(() => Array.from(document.querySelectorAll('div'),
    el => getComputedStyle(el).backgroundImage));
  assert.deepEqual(await read(), paths.map(path => `url("${base}${path}")`));
  assert.deepEqual(seen.sort(), paths);
  if (!real) {
    const client = await context.newCDPSession(page);
    try {
      const {targetInfo} = await client.send('Target.getTargetInfo');
      await client.send('Kitesurf.boaForceCollect',{targetId:targetInfo.targetId});
    } finally { await client.detach(); }
  }
  await page.evaluate(() => document.documentElement.style.setProperty('--tile','url("updated.svg")'));
  assert.deepEqual(await read(), paths.map(path => `url("${base}${path.replace('two.svg','updated.svg')}")`));
};
T.generatedImageRelayout = async ({page}) => {
  // Force layout while the replacement still has no intrinsic size.
  // After load, both the item and its auto-sized track must shrink to fit.
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAACAAAAAQCAIAAAD4YuoOAAAAHUlEQVR4nGNQaYinKWIYtWDUglELRi0YtWAoWAAAHA4GH079a+UAAAAASUVORK5CYII=', 'base64');
  let hold;
  const pending = new Promise(resolve => { hold = resolve; });
  await page.route('**/replacement.png', route => hold(route));
  await page.route(base+'/replacement', route => route.fulfill({ contentType:'text/html', body:`<!doctype html>
    <style>main {display:grid; grid-template-columns:max-content 1fr}
    i {content:url(/replacement.png)}</style>
    <main><i></i><b></b></main>
    <script>
      window.measure = () => {
        const grid = document.querySelector('main');
        return [grid.firstChild.offsetWidth, grid.offsetHeight, grid.lastChild.offsetLeft - grid.offsetLeft];
      };
      window.beforeLoad = measure();
    </script>` }));
  const loaded = page.goto(base+'/replacement');
  const route = await pending;
  await page.waitForFunction(() => !!window.beforeLoad);
  await route.fulfill({ contentType:'image/png', body:png });
  await loaded;
  const [before, after] = await page.evaluate(() => [window.beforeLoad, window.measure()]);
  assert.notDeepEqual(before, [32,16,32]);
  assert.deepEqual(after, [32,16,32]);
};
T.imageSourceReplacement = async ({page}) => {
  await page.goto(base + '/');
  let hold;
  const first = new Promise(resolve => { hold = resolve; });
  const image = width => ({contentType:'image/svg+xml', body:
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${width}"/>`});
  await page.route('**/first.svg', route => hold(route));
  await page.route('**/second.svg', route => route.fulfill(image(80)));
  await page.evaluate(() => {
    window.loadedWidths = [];
    const img = document.body.appendChild(new Image());
    img.onload = () => window.loadedWidths.push(img.naturalWidth);
    img.src = '/first.svg';
  });
  const pending = await first;
  await page.evaluate(() => {
    const img = document.images[0];
    img.sizes = '40px';
    img.srcset = '/second.svg 80w';
  });
  await page.waitForFunction(() => window.loadedWidths.length > 0);
  await pending.fulfill(image(20));
  const result = await page.evaluate(async () => {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const img = document.images[0];
    return [new URL(img.currentSrc).pathname, img.naturalWidth, window.loadedWidths];
  });
  assert.deepEqual(result, ['/second.svg',40,[40]]);
};
T.imageSetCandidates = async ({page,context}) => {
  const requests = [];
  await page.route('**/choice-*.svg', route => {
    const name = new URL(route.request().url()).pathname.split('choice-')[1];
    requests.push(name);
    const color = name === '1.svg' ? '#00ff00' : name === '2.svg' ? '#0000ff' : '#ff0000';
    return route.fulfill({ contentType:'image/svg+xml', body:
      `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="32" height="32" fill="${color}"/></svg>` });
  });
  await page.setViewportSize({width:64,height:64});
  const c = await context.newCDPSession(page);
  const check = async (size,expected) => {
    await page.goto(base + '/');
    await page.setContent(`<style>body{margin:0}div{width:32px;height:32px;background-image:image-set(
      url('/choice-disabled.svg') type('image/unsupported') 1x,
      url('/choice-1.svg') 96dpi, url('/choice-2.svg') 2x, url('/choice-duplicate.svg') 2x)}</style><div></div>`);
    const {data} = await c.send('Page.captureScreenshot',{format:'png'});
    const rgb = colors(Buffer.from(data,'base64'),size,size);
    assert.equal(rgb.readUIntBE(3*(8*size+8),3), expected);
  };
  try {
    await check(64,0x00ff00);
    assert.deepEqual(requests,['1.svg']);
    await page.goto('about:blank');
    await c.send('Emulation.setDeviceMetricsOverride',{width:64,height:64,deviceScaleFactor:2,mobile:false});
    await check(128,0x0000ff);
    assert.deepEqual(requests,['1.svg','2.svg']);
  } finally { await c.detach(); }
};
T.cssImageLifetime = async ({page,context}) => {
  await page.setViewportSize({width:96,height:32});
  await page.setContent('<style>body{margin:0}div,div::before{float:left;width:32px;height:32px}</style><div></div><div></div><div></div>');
  await page.evaluate(() => {
    const [fixed,cycling] = document.querySelectorAll('div');
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 512;
    const ctx = canvas.getContext('2d');
    const paint = color => {
      ctx.fillStyle = color;
      ctx.fillRect(0,0,512,512);
      return canvas.toDataURL();
    };
    fixed.style.backgroundImage = 'url(' + paint('#13579b') + ')';
    const style = document.head.appendChild(document.createElement('style'));
    style.textContent = 'div:last-child::before{content:"";background:url("' + paint('#fbbf24') + '")}';
    window.red = paint('red');
    window.green = paint('lime');
    cycling.style.backgroundImage = 'url("' + red + '")';
  });
  const check = async expected => {
    const rgb = colors(await page.screenshot(),96,32);
    assert.deepEqual([16,48,80].map(x => rgb.readUIntBE(x*3,3)), [0x13579b,expected,0xfbbf24]);
  };
  await check(0xff0000);
  const c = real ? null : await context.newCDPSession(page);
  const targetId = c && (await c.send('Target.getTargetInfo')).targetInfo.targetId;
  for (let i=0; i<10; i++) {
    await page.evaluate(i => {
      document.querySelectorAll('div')[1].style.backgroundImage = 'url("' + green + '#' + i + '")';
    },i);
    await check(0x00ff00);
    if (c) await c.send('Kitesurf.boaForceCollect',{targetId});
  }
  await page.evaluate(() => { document.querySelectorAll('div')[1].style.backgroundImage = 'url("' + red + '")'; });
  await check(0xff0000);
  if (c) {
    const {activeCSSImages,cssImageSlots,activeImages,imageSlots} = await c.send('Kitesurf.getMemoryStats',{targetId});
    assert.ok(activeImages >= 3 && activeImages <= imageSlots && imageSlots < 10,
      JSON.stringify({activeImages,imageSlots}));
    await c.detach();
    assert.ok(activeCSSImages >= 3 && activeCSSImages <= cssImageSlots && cssImageSlots < 10,
      JSON.stringify({activeCSSImages,cssImageSlots}));
  }
};
T.boxShadows = async ({page}) => {
  await page.setViewportSize({width:200,height:200});
  // Chromium 159 coverage near both edges, the corner and the clipped interior.
  const points = [[119,119],[120,120],[118,118],[119,95],[124,95],[131,95],[110,95],[95,95]];
  for (const [radius, expected] of [
    [2,  [119,26,222,174,0,0,255,0]],
    [10, [75,55,95,138,50,2,248,0]],
    [24, [68,59,77,129,89,41,196,0]],
    [48, [63,59,67,91,77,58,114,0]]
  ]) {
    await page.setContent(`<div style="position:absolute;left:60px;top:60px;width:50px;height:50px;
      box-shadow:red 10px 10px ${radius}px"></div>`);
    const rgb = colors(await page.screenshot(), 200, 200);
    points.forEach(([x,y], i) => {
      const coverage = 255 - rgb[3 * (200 * y + x) + 1];
      assert(Math.abs(coverage - expected[i]) <= 5, `blur ${radius} at ${x},${y} gave ${coverage}, expected ${expected[i]} ±5`);
    });
  }
};
T.fractionalBoxes = async ({page}) => {
  await page.setViewportSize({width:320,height:200});
  await page.setContent('<style>body{margin:0}div{position:absolute;border:1px solid black}</style>');
  const rects = await page.evaluate(() => {
    const rect = style => {
      const el = document.createElement('div');
      el.style.cssText = style;
      document.body.append(el);
      const {x,y,width,height} = el.getBoundingClientRect();
      return [x,y,width,height];
    };
    return [rect('top:10.3px;left:20.4px;width:50.3px;height:20.2px'),
      rect('top:-10.3px;left:10.2px;width:3.3%;height:calc(2% + 1.3px);margin:0.1px;padding:0.1px')];
  });
  assert.deepEqual(rects, [[20.390625,10.296875,52.296875,22.1875],
    [10.28125,-10.203125,12.734375,7.484375]]);
};
T.flowGeometry = async ({ page }) => {
  await page.setContent(`<!doctype html><style>
    body { margin: 0 } main { width: 200px; padding: 1px }
    section { height: 20px; margin: 3px 0; background: green }
    section.big { height: 40px } main.narrow { width: 100px }
  </style><main><section>first</section><section>second</section><section>last</section></main>`);
  const result = await page.evaluate(() => {
    const list = document.querySelector('main');
    const [a, b, c] = list.children;
    const sizes = [list.offsetHeight];
    for (let i = 0; i < 7; ++i) {
      a.className = i % 2 ? '' : 'big';
      sizes.push(list.offsetHeight);
    }
    const hit = document.elementFromPoint(10, 78) === c;
    const y = c.getBoundingClientRect().top;
    a.style.height = '24.5px';
    const fractional = [list.offsetHeight, b.getBoundingClientRect().top];
    list.className = 'narrow';
    const width = c.offsetWidth;
    a.style.height = '25px';
    list.style.cssText = 'height:30px;overflow:auto';
    list.scrollTop = 90;
    const before = list.scrollTop;
    a.style.height = '10px';
    const height = a.offsetHeight;
    return [sizes, hit, y, fractional, width, before, height, list.scrollTop, list.scrollHeight];
  });
  assert.deepEqual(result, [[74,94,74,94,74,94,74,94], true, 70, [79,31.5],
                            100, 47, 10, 32, 64]);
};
T.domHighlight = async ({page,context}) => {
  const c = await context.newCDPSession(page);
  await page.setViewportSize({width:320,height:240});
  await page.setContent('<style>body{margin:0}div{width:80px;height:60px;margin:8px;border:10px solid #444;padding:6px;background:#ffeedd}</style><div></div>');
  await c.send('DOM.enable');
  const {root} = await c.send('DOM.getDocument',{depth:-1});
  const {nodeId} = await c.send('DOM.querySelector',{nodeId:root.nodeId,selector:'div'});
  const highlightConfig = {
    contentColor:{r:255,g:0,b:0,a:.5},paddingColor:{r:0,g:200,b:10,a:.6},
    borderColor:{r:0,g:128,b:255,a:.7},marginColor:{r:255,g:200,b:100,a:.4}
  };
  const capture = async (client,mark) => {
    const {data} = await client.send('Page.captureScreenshot',{format:'png',includeOverlay:mark});
    return colors(Buffer.from(data,'base64'),320,240);
  };
  const original = await capture(c,false);
  await assert.rejects(c.send('DOM.highlightNode',{nodeId,highlightConfig}));
  await c.send('Overlay.enable');
  await c.send('DOM.highlightNode',{nodeId,highlightConfig});
  const {highlight} = await c.send('Overlay.getHighlightObjectForTest',{nodeId});
  assert.deepEqual(highlight.paths.map(({name,path})=>[name,path[1],path[2],path[7],path[8]]),
    [['content',24,24,104,84],['padding',18,18,110,90],['border',8,8,120,100],['margin',0,0,128,108]]);
  assert.ok(original.equals(await capture(c,false)));
  if (!real) {
    const other = await context.newCDPSession(page);
    assert.ok(original.equals(await capture(other,true)));
    await other.detach();
    const marked = await capture(c,true);
    const pixel = (x,y) => marked.readUIntBE(3*(y*320+x),3);
    assert.deepEqual([pixel(4,5),pixel(12,12),pixel(21,21),pixel(60,50)],[0xffe9c1,0x146ec7,0x66d75e,0xff776e]);
  }
  await c.send('DOM.hideHighlight');
  assert.ok(original.equals(await capture(c,true)));
  if (!real) {
    await c.send('Overlay.highlightNode',{nodeId,highlightConfig});
    await page.evaluate(()=>document.querySelector('div').style.marginLeft='100px');
    const changed = await capture(c,true);
    assert.equal(changed.readUIntBE(3*(50*320+145),3),0xff776e);
    await c.send('Overlay.disable');
    assert.ok((await capture(c,true)).equals(await capture(c,false)));
  }
};
T.domSearch = async ({page,context}) => {
  const c = await context.newCDPSession(page), other = await context.newCDPSession(page);
  await page.setContent('<main><p title="Pear" class="fruit">Lime</p><p class="fruit">Pear</p></main>');
  for (const client of [c,other]) {
    await client.send('DOM.enable');
    await client.send('DOM.getDocument',{depth:-1});
  }
  const query = query => c.send('DOM.performSearch',{query});
  const hits = (searchId,fromIndex,toIndex,client=c) => client.send('DOM.getSearchResults',{searchId,fromIndex,toIndex});
  const drop = searchId => c.send('DOM.discardSearchResults',{searchId});
  for (const q of ['.fruit','<p>','//main/p','pear']) {
    const {searchId,resultCount} = await query(q);
    assert.equal(resultCount,2,q);
    const {nodeIds} = await hits(searchId,0,2);
    const names = await Promise.all(nodeIds.map(async nodeId=>(await c.send('DOM.describeNode',{nodeId})).node.nodeName));
    assert.deepEqual(names,['P',q === 'pear' ? '#text' : 'P'],q);
    await drop(searchId);
  }
  const {searchId} = await query('.fruit');
  await assert.rejects(hits(searchId,0,1,other));
  await assert.rejects(hits(searchId,0,3));
  const first = await hits(searchId,0,1);
  await page.evaluate(()=>document.querySelectorAll('p')[1].className='changed');
  await c.send('HeapProfiler.collectGarbage');
  const second = await hits(searchId,1,2);
  assert.notDeepEqual(first,second);
  const {attributes} = await c.send('DOM.getAttributes',{nodeId:second.nodeIds[0]});
  assert.deepEqual(attributes,['class','changed']);
  const now = await query('.fruit');
  assert.equal(now.resultCount,1);
  await drop(now.searchId);
  await drop(searchId);
  await assert.rejects(hits(searchId,0,1));
  await page.setContent('<button class="match"></button><iframe srcdoc="<aside class=match></aside>"></iframe>');
  await c.send('DOM.getDocument',{depth:-1,pierce:true});
  const both = await query('.match');
  assert.equal(both.resultCount,2);
  const frames = await hits(both.searchId,0,2);
  const found = await Promise.all(frames.nodeIds.map(async nodeId=>(await c.send('DOM.describeNode',{nodeId})).node.nodeName));
  assert.deepEqual(found.sort(),['ASIDE','BUTTON']);
  await page.goto('data:text/html,fresh');
  await assert.rejects(hits(both.searchId,0,2));
  await other.detach();
};
T.domUndo = async ({page,context}) => {
  const c = await context.newCDPSession(page);
  await page.setContent('<main><button class="x">alpha</button><span>beta</span></main>');
  await page.evaluate(()=>{
    window.btn = document.querySelector('button');
    window.clicks = 0;
    btn.addEventListener('click',()=>clicks++);
  });
  const dom = (name,p={}) => c.send('DOM.'+name,p);
  await dom('enable');
  const {root} = await dom('getDocument',{depth:-1});
  const id = async selector => (await dom('querySelector',{nodeId:root.nodeId,selector})).nodeId;
  const btn = await id('button'), span = await id('span');
  const before = await page.innerHTML('main');
  const text = (await dom('describeNode',{nodeId:btn,depth:1})).node.children[0].nodeId;
  await dom('markUndoableState');
  await dom('setAttributeValue',{nodeId:btn,name:'title',value:'press'});
  await dom('removeAttribute',{nodeId:btn,name:'class'});
  await dom('setNodeValue',{nodeId:text,value:'next'});
  const changed = '<button title="press">next</button><span>beta</span>';
  assert.equal(await page.innerHTML('main'),changed);
  await dom('undo');
  assert.equal(await page.innerHTML('main'),before);
  await dom('redo');
  assert.equal(await page.innerHTML('main'),changed);
  await dom('markUndoableState');
  await dom('removeNode',{nodeId:await id('button')});
  assert.equal(await page.innerHTML('main'),'<span>beta</span>');
  await c.send('HeapProfiler.collectGarbage');
  await dom('undo');
  assert.deepEqual(await page.evaluate(()=>{btn.click();return [btn===document.querySelector('button'),clicks]}),[true,1]);
  await dom('markUndoableState');
  await dom('moveTo',{nodeId:await id('button'),targetNodeId:span});
  await dom('redo');
  assert.equal(await page.innerHTML('main'),'<span>beta<button title="press">next</button></span>');
  await dom('undo');
  assert.equal(await page.innerHTML('main'),changed);
};
T.nodeTraces = async ({page,context}) => {
  const c = await context.newCDPSession(page);
  await c.send('DOM.enable');
  await page.setContent('<main id="pre"></main>');
  const {root} = await c.send('DOM.getDocument',{depth:-1});
  const trace = async selector => {
    const {nodeId} = await c.send('DOM.querySelector',{nodeId:root.nodeId,selector});
    return (await c.send('DOM.getNodeStackTraces',{nodeId})).creation;
  };
  await c.send('DOM.setNodeStackTracesEnabled',{enable:true});
  await page.evaluate(function makePanel() {
    const p = document.createElement('p');
    p.id='after';
    document.body.appendChild(p);
  });
  await c.send('DOM.setNodeStackTracesEnabled',{enable:false});
  await page.evaluate(() => {
    const p = document.createElement('p');
    p.id='later';
    document.body.appendChild(p);
  });
  await c.send('HeapProfiler.collectGarbage');
  assert.equal(await trace('#pre'),undefined);
  assert.equal(await trace('#later'),undefined);
  const [top] = (await trace('#after')).callFrames;
  assert.equal(top.functionName,'makePanel');
  assert.equal(top.lineNumber,1);
  assert.ok(top.columnNumber > 10);
  const b = await context.newCDPSession(page);
  await b.send('DOM.enable');
  await b.send('DOM.setNodeStackTracesEnabled',{enable:true});
  await page.goto('data:text/html,' + encodeURIComponent(
    '<body><script>function addSpan(){document.body.appendChild(document.createElement("span"))}addSpan()</script>'));
  const spanTrace = async client => {
    const {root} = await client.send('DOM.getDocument',{depth:-1});
    const {nodeId} = await client.send('DOM.querySelector',{nodeId:root.nodeId,selector:'span'});
    return (await client.send('DOM.getNodeStackTraces',{nodeId})).creation;
  };
  assert.equal((await spanTrace(b)).callFrames[0].functionName,'addSpan');
  assert.equal(await spanTrace(c),undefined);
  await b.detach();
};
T.domRetention = async ({page,context}) => {
  await page.setContent('<main><span id="keep">saved</span></main>');
  const client = await context.newCDPSession(page);
  const {root} = await client.send('DOM.getDocument');
  const {nodeId} = await client.send('DOM.querySelector',{nodeId:root.nodeId,selector:'#keep'});
  const {node} = await client.send('DOM.describeNode',{nodeId});
  const targetId = real ? null : (await client.send('Target.getTargetInfo')).targetInfo.targetId;
  const liveNodes = async () => {
    await client.send('HeapProfiler.collectGarbage');
    return (await client.send('Kitesurf.getMemoryStats', {targetId})).domNodes;
  };
  const counts = [];
  for (let i=0; i<24; i++) {
    const row = await page.evaluate(i => {
      const root = document.querySelector('main');
      root.replaceChildren();
      for (let j=0; j<240; j++) {
        const e = document.createElement('span');
        e.className = 'row';
        e.textContent = i + '/' + j;
        root.appendChild(e);
      }
      return root.querySelectorAll('.row')[239].textContent;
    },i);
    assert.equal(row,i+'/239');
    if (!real && (i === 1 || i === 23)) {
      // The last layout can still own one batch of 240 spans and their
      // text nodes. Compare equivalent layout states across collections.
      const before = await liveNodes();
      await page.evaluate(() => document.querySelector('main').offsetWidth);
      const after = await liveNodes();
      assert.ok(before <= after + 480, JSON.stringify({before,after}));
      counts.push(after);
    }
  }
  // One 240-row batch has 480 nodes. A retained CDP handle to the
  // original span must not retain all subsequent batches.
  if (!real) assert.ok(counts[1] <= counts[0] + 24, JSON.stringify(counts));
  const {object} = await client.send('DOM.resolveNode',{backendNodeId:node.backendNodeId});
  const {result} = await client.send('Runtime.callFunctionOn',{
    objectId:object.objectId, functionDeclaration:'function(){return [this.id,this.textContent,this.isConnected]}',
    returnByValue:true
  });
  assert.deepEqual(result.value,['keep','saved',false]);
  await client.detach();
};
T.domConstruction = async ({ page }) => {
  const result = await page.evaluate(() => {
    const parent = document.createElement('section');
    const a = document.createElement('h2'), b = document.createElement('span');
    a.textContent = 'A';
    b.textContent = 'B';
    parent.append(a, b);
    const text = a.firstChild;
    const initial = [parent.innerHTML, text instanceof Text, text.parentNode === a,
                     a instanceof HTMLHeadingElement, b instanceof HTMLSpanElement];
    const c = document.createElement('B'), d = document.createElement('i');
    parent.append(c, d, c);
    const order = Array.from(parent.children, el => el.localName);
    const e = document.createElement('em');
    let during;
    parent.append(e, {toString() { during = e.parentNode === null; return '!'; }});
    a.textContent = 'changed';
    const observer = new MutationObserver(() => {});
    observer.observe(parent, { childList: true });
    parent.append(document.createElement('small'), document.createElement('sup'));
    const records = observer.takeRecords();
    return [initial, order, during, text.parentNode === null, parent.textContent,
            records.length, records[0].addedNodes.length];
  });
  assert.deepEqual(result, [['<h2>A</h2><span>B</span>', true, true, true, true],
    ['h2', 'span', 'i', 'b'], true, true, 'changedB!', 1, 2]);
  // A zero-length Text node still exists but no longer prevents :empty.
  await page.setContent(`<!doctype html><style>
    b,i,main { display:block; width:10px }
    b:empty { width:20px } b:empty + i { width:30px }
  </style><main><b>A</b><i></i></main>`);
  const widths = await page.evaluate(() => {
    const main = document.querySelector('main'), b = main.firstChild, i = b.nextSibling;
    const sizes = () => [main.offsetWidth, b.offsetWidth, i.offsetWidth];
    const rows = [sizes()];
    b.firstChild.data = '';
    rows.push(sizes());
    b.firstChild.data = 'B';
    rows.push(sizes());
    document.querySelector('style').append('main:has(b:empty) { width:40px }');
    rows.push(sizes());
    b.textContent = '';
    rows.push(sizes());
    b.textContent = 'C';
    rows.push(sizes());
    return rows;
  });
  assert.deepEqual(widths, [[10,10,10], [10,20,30], [10,10,10], [10,10,10], [40,20,30], [10,10,10]]);
};
T.decoderLifetime = async ({page}) => {
  await page.goto(base + '/two');
  await page.evaluate(() => {
    window.abandoned = new TextDecoder('shift_jis');
    abandoned.decode(Uint8Array.of(0x93), {stream:true});
  });
  await page.goto(base + '/app');
  assert.equal(await page.evaluate(() =>
    new TextDecoder('iso-2022-jp').decode(Uint8Array.of(27,36))), '\ufffd$');
  const results = await page.evaluate(() => {
    const read = (label, bytes) => {
      const d = new TextDecoder(label, {fatal:true});
      const parts = bytes.map(x => d.decode(Uint8Array.of(x), {stream:true}));
      return [d.encoding, parts.join('') + d.decode()];
    };
    const texts = [
      read('  ms_kanji ', [0x93,0x8c,0x8b,0x9e]),
      read('iso-2022-jp', [27,36,66,69,108,27,40,66,65]),
      read('euc-jp', [0xb3,0xa4]),
      read('big5', [0xae,0xfc,0xac,0x76]),
      read('euc-kr', [0xc7,0xd1]),
      read('gbk', [0x95,0x30,0xf8,0x31]),
      read('latin1', [128,0xa3,0xe9]),
      read('utf-16', [255,254,0x3e,0xd8,0xbf,0xde]),
    ];
    const fatal = new TextDecoder('gb18030', {fatal:true});
    fatal.decode(Uint8Array.of(0x81,0x30), {stream:true});
    let error = '';
    try { fatal.decode(); } catch (e) { error = e.name; }
    return [texts, error, fatal.decode(Uint8Array.of(0x41))];
  });
  assert.deepEqual(results, [[
    ['shift_jis','東京'], ['iso-2022-jp','東A'], ['euc-jp','海'],
    ['big5','海洋'], ['euc-kr','한'], ['gbk','🪿'],
    ['windows-1252','€£é'], ['utf-16le','🪿'],
  ], 'TypeError', 'A']);
};
T.typedViews = async ({page}) => {
  const values = await page.evaluate(() => {
    const bytes = new Uint32Array([0x7f800123, 1, 2, 3]);
    const v = new Float32Array(bytes.buffer);
    for (const key of ['length', 'byteOffset', 'buffer', 'BYTES_PER_ELEMENT']) {
      Object.defineProperty(v, key, {get() { throw Error('read ' + key); }});
    }
    v.copyWithin(1, 0, 3);
    const clone = new Float32Array(4);
    clone.set(v);

    const data = new Uint8Array([10, 20, 30, 40, 50, 60]);
    let calls = 0;
    data.constructor = { get [Symbol.species]() {
      calls++;
      return function() { return new Uint8Array(data.buffer, 2); };
    }};
    const slice = data.slice(1, 4);

    const buffer = new ArrayBuffer(4, {maxByteLength: 8});
    const live = new Uint8Array(buffer);
    live.set([1, 2, 3, 4]);
    const fixed = new Uint8Array(buffer, 1, 3);
    const iterator = fixed.values();
    const seen = [];
    const mapped = live.map((value, i) => {
      if (i === 0) buffer.resize(2);
      seen.push(value ?? -1);
      return value ?? 42;
    });
    let lost = false;
    try { iterator.next(); } catch (e) { lost = e instanceof TypeError; }
    const kept = live.filter((value, i) => {
      if (!i) buffer.resize(6);
      return true;
    });
    return [[...new Uint32Array(clone.buffer)], [...slice], calls, seen,
      [...mapped], lost, [...kept], iterator.next().value];
  });
  assert.deepEqual(values, [[0x7f800123, 0x7f800123, 1, 2], [20, 20, 20, 60], 1,
    [1, 2, -1, -1], [1, 2, 42, 42], true, [1, 2], 2]);
};

T.typedInputs = async ({page}) => {
  // Keep the five benchmark copies alive together. A checksum alone
  // cannot distinguish an independent buffer from a shared one.
  const copies = await page.evaluate(() => {
    const source = Array.from({length: 65536}, (_, i) => (i + 17) & 65535);
    const views = Array.from({length: 5}, () => new Uint16Array(source));
    const checksum = views.reduce((sum, view) => sum + view[0] + view[65535], 0);
    views.forEach((view, i) => { view[123] = i; });
    const sparse = [, 1, , 3];
    Object.defineProperty(sparse, 1, {get() { sparse[2] = 7; return 5; }});
    return [checksum, new Set(views.map(view => view.buffer)).size,
      source[123], views.map(view => view[123]), [...new Uint16Array(sparse)]];
  });
  assert.deepEqual(copies, [165, 5, 140, [0, 1, 2, 3, 4], [0, 5, 7, 3]]);
  const actual = await page.evaluate(() => {
    // Read the iterator to completion before converting the first item.
    const source = [{valueOf() { source[1] = 0; return 279; }}, 41];
    const values = new Uint8Array(source);
    const custom = [1, 2, 3];
    custom[Symbol.iterator] = function* () { yield 37; yield 42; };
    const order = new Uint16Array(custom);
    const changed = [1, 2, 3];
    Object.defineProperty(changed, '1', {get() { changed[2] = 0; return 23; }});
    const fromGetter = new Uint8Array(changed);
    const view = new Uint8Array([5]);
    Object.setPrototypeOf(view, {1: 'inherited', '-0': 'inherited', '01': 'ordinary'});
    const receiver = Object.create(view);
    let converted = 0;
    const value = {valueOf() { converted++; return 6; }};
    const inherited = Reflect.set(view, '0', value, receiver);
    const missing = Reflect.set(view, '1', value, receiver);
    return [[...values], [...order], [...fromGetter], inherited, receiver[0] === value,
      missing, Object.hasOwn(receiver, '1'), converted, '1' in view, '-0' in view, view['01'],
      Reflect.deleteProperty(view, '0'), Reflect.defineProperty(view, '0', {enumerable: false}),
      Reflect.defineProperty(view, '0', {value: 260}), view[0]];
  });
  assert.deepEqual(actual, [[23, 41], [37, 42], [1, 23, 0], true, true,
    true, false, 0, false, false, 'ordinary', false, false, true, 4]);
};

T.typedFastPaths = async ({page}) => {
  const actual = await page.evaluate(() => {
    'use strict';
    // Edge numeric conversions across all non-BigInt TypedArray kinds.
    const edgeNums = [0, -0, 0.5, -0.5, 1.5, 2.5, -1, -1.9, 255, 256, -256, 32768, 65535, 65536,
      2147483647, 2147483648, -2147483648, 4294967296, 1e20, -1e20, 1e300, NaN, Infinity, -Infinity];
    const kindResults = [
      Uint8Array, Int8Array, Uint8ClampedArray, Uint16Array, Int16Array,
      Uint32Array, Int32Array, Float32Array, Float64Array, Float16Array,
    ].map(C => {
      const a = new C(edgeNums);
      const b = C.from(edgeNums);
      const c = new C(edgeNums.length);
      c.set(edgeNums);
      const eq = Array.from(a).every((v, i) => Object.is(v, b[i]) && Object.is(v, c[i]));
      return [C.name, eq, Array.from(a, v => Number.isNaN(v) ? 'NaN' : Object.is(v, -0) ? '-0' : v === Infinity ? 'Inf' : v === -Infinity ? '-Inf' : v)];
    });

    // Pure numeric callbacks past warmup (HOT_CALLS = 16) and filter growth (> 1024).
    const big = new Uint16Array(2048);
    big.fill(7);
    const seed = 13;
    const mapped = big.map((x, i) => x + i * 3);
    const filtered = mapped.filter(x => (x & 1) === 0);
    const emptyFilter = mapped.filter(x => x < 0);
    const allFilter = mapped.filter(x => x >= 0);
    const sum = filtered.reduce((acc, x) => acc + x, 0);
    const rsum = filtered.reduceRight((acc, x) => acc + x, 0);
    const boolMap = mapped.subarray(0, 40).map(x => x > 50);
    const someHit = mapped.some(x => x === 100);
    const everyPos = mapped.every(x => x >= 0);

    // Custom species in filter: non-zero byteOffset, different element kind, and too-small error.
    const backing = new ArrayBuffer(200);
    const spSrc = new Uint16Array(Array.from({length: 40}, (_, i) => i + 1));
    spSrc.constructor = { [Symbol.species]: function(n) { return new Uint16Array(backing, 8, n); } };
    const spOffset = spSrc.filter(x => (x & 1) === 0);
    spSrc.constructor = { [Symbol.species]: function(n) { return new Float32Array(n); } };
    const spDiffKind = spSrc.filter(x => (x & 1) === 0);
    spSrc.constructor = { [Symbol.species]: function() { return new Uint16Array(2); } };
    let spTooSmall = false;
    try { spSrc.filter(x => (x & 1) === 0); } catch (e) { spTooSmall = e instanceof TypeError; }
    // Callback mutates constructor before species selection.
    const mutSp = new Uint16Array(Array.from({length: 30}, (_, i) => i));
    let spUsed = 0;
    const mutOut = mutSp.filter((x, i) => {
      if (i === 25) mutSp.constructor = { get [Symbol.species]() { spUsed++; return Float64Array; } };
      return (x & 1) === 0;
    });

    // Cross-realm filter must construct in the receiver's realm via species.
    const frame = document.createElement('iframe');
    document.body.append(frame);
    const otherView = new frame.contentWindow.Uint16Array(Array.from({length: 40}, (_, i) => i));
    const crossFiltered = Uint16Array.prototype.filter.call(otherView, x => (x & 1) === 0);
    const crossRealmOk = crossFiltered instanceof frame.contentWindow.Uint16Array && !(crossFiltered instanceof Uint16Array);
    frame.remove();

    // Resizable buffer shrunk mid-map past warmup, plus aliasing map target.
    const rab = new ArrayBuffer(64, {maxByteLength: 128});
    const rview = new Uint16Array(rab);
    for (let i = 0; i < rview.length; i++) rview[i] = i + 1;
    const shrunk = rview.map((x, i) => { if (i === 20) rab.resize(20); return (x ?? 99) + 1; });
    const aliasView = new Uint16Array([1, 2, 3, 4, 5, 6]);
    aliasView.constructor = { [Symbol.species]: function() { return new Uint16Array(aliasView.buffer, 0, 6); } };
    const aliasMapped = aliasView.map(x => x * 2);

    // TypedArray.prototype.set bailout on hole, getter, valueOf detaching buffer, BigInt.
    const setDst = new Uint16Array(4);
    let setValCalls = 0;
    const sparse = [10, , 30];
    let holeRes;
    try {
      Array.prototype[1] = 22;
      setDst.set(sparse, 1);
      holeRes = Array.from(setDst);
    } finally { delete Array.prototype[1]; }
    const detachDst = new Uint16Array(4);
    detachDst.set([1, {valueOf() { setValCalls++; detachDst.buffer.transfer(); return 7; }}, 3]);
    const bigSrc = new BigInt64Array(40);
    for (let i = 0; i < 40; i++) bigSrc[i] = BigInt(i - 20);
    const bigFilt = bigSrc.filter(x => x > 0n);
    const bigSet = new BigInt64Array(3);
    bigSet.set([1n, -2n, 3n]);

    // NaN-boxing safety: negative quiet NaN payload (0xFFF8000000000000) in Float64Array.
    const nanBuf = new ArrayBuffer(8 * 24);
    const nanU32 = new Uint32Array(nanBuf);
    for (let i = 0; i < 24; i++) { nanU32[i * 2] = 0; nanU32[i * 2 + 1] = 0xfff80000; }
    const nanF64 = new Float64Array(nanBuf);
    const nanMapped = nanF64.map(x => x + 1);
    const nanFiltered = nanF64.filter(x => x !== x);
    const nanArray = Array.from(nanF64);
    const nanOk = typeof nanF64[0] === 'number' && Number.isNaN(nanF64[0]) &&
      Number.isNaN(nanMapped[23]) && nanFiltered.length === 24 && nanArray.every(v => typeof v === 'number' && Number.isNaN(v));

    // VM loop indexing, strict out-of-bounds write, custom length override, indexOf/includes.
    const loopArr = new Uint16Array(40);
    for (let i = 0; i < loopArr.length; i++) loopArr[i] = i * 2;
    loopArr[100] = 5; // strict mode: must not throw
    function sumLoop(a) { let s = 0; for (let i = 0; i < a.length; i++) s += a[i]; return s; }
    const loopBefore = sumLoop(loopArr);
    Object.defineProperty(loopArr, 'length', {value: 5, configurable: true});
    const loopOverridden = sumLoop(loopArr);
    delete loopArr.length;
    const loopAfter = sumLoop(loopArr);
    // Strided remainder stores across a batch boundary, including the
    // last write outside the view. Ordinary objects must still call setters.
    function pattern(a, n, step) {
      var i;
      for (i = 1; i < n; i += step) a[i] = i % 307;
      return i;
    }
    const bytes = new Uint8Array(131080);
    const end = pattern(bytes.subarray(2, 131077), 131077, 2);
    const writes = [];
    pattern({set 3(v) { writes.push(v); }}, 6, 2);
    const fractions = new Float64Array(6);
    for (var j = 0; j < fractions.length; j++) fractions[j] = j % 2.5;
    const fArr = new Float64Array([1, NaN, -0, 4]);
    const searchRes = [fArr.indexOf(NaN), fArr.includes(NaN), fArr.indexOf(0), fArr.lastIndexOf(0), fArr.includes(-0)];

    // Array.from(typedArray) pristine + overridden iterator + detached error.
    const fromTyped = Array.from(new Uint16Array([10, 20, 30]));
    const detView = new Uint16Array([1, 2]);
    detView.buffer.transfer();
    let detFromErr = false;
    try { Array.from(detView); } catch (e) { detFromErr = e instanceof TypeError; }
    const fromWithSeed = Array.from({length: 40}, (_, i) => (i + seed) & 65535);

    return {
      kindResults,
      bigChecks: [filtered.length, emptyFilter.length, allFilter.length, sum, rsum, boolMap[0], boolMap[39], someHit, everyPos],
      species: [spOffset.byteOffset, spOffset.length, spOffset[0], spOffset[19],
        spDiffKind instanceof Float32Array, spDiffKind.length, spDiffKind[19],
        spTooSmall, spUsed, mutOut instanceof Float64Array, mutOut.length, crossRealmOk],
      resizable: [shrunk[0], shrunk[20], shrunk[21], shrunk[31], Array.from(aliasMapped)],
      setChecks: [holeRes, setValCalls, detachDst.buffer.detached, bigFilt.length, Number(bigFilt[0]), Number(bigFilt[18]), Array.from(bigSet, Number)],
      nanOk,
      loopChecks: [loopBefore, loopOverridden, loopAfter, loopArr[100] === undefined, searchRes],
      pattern: [end, bytes[3], bytes[259], bytes[131075], bytes[131076], bytes[131077], writes, [...fractions]],
      fromChecks: [fromTyped, detFromErr, fromWithSeed[0], fromWithSeed[39]],
    };
  });
  assert.equal(actual.kindResults.every(r => r[1]), true);
  assert.deepEqual(actual.bigChecks, [1024, 0, 2048, 3152896, 3152896, 0, 1, true, true]);
  assert.deepEqual(actual.species, [8, 20, 2, 40, true, 20, 40, true, 1, true, 15, true]);
  assert.deepEqual(actual.resizable, [2, 22, 100, 100, [2, 4, 6, 8, 10, 12]]);
  assert.deepEqual(actual.setChecks, [[0, 10, 22, 30], 1, true, 19, 1, 19, [1, -2, 3]]);
  assert.equal(actual.nanOk, true);
  assert.deepEqual(actual.loopChecks, [1560, 20, 1560, true, [-1, true, 2, 2, true]]);
  assert.deepEqual(actual.pattern, [131077, 1, 1, (131073 % 307) & 255, 0, 0, [3], [0, 1, 2, 0.5, 1.5, 0]]);
  assert.deepEqual(actual.fromChecks, [[10, 20, 30], true, 13, 52]);
  // Verify every single edge conversion across all 10 numeric TypedArray kinds.
  assert.deepEqual(actual.kindResults.find(r => r[0] === 'Uint8ClampedArray')[2],
    [0, 0, 0, 0, 2, 2, 0, 0, 255, 255, 0, 255, 255, 255, 255, 255, 0, 255, 255, 0, 255, 0, 255, 0]);
  assert.deepEqual(actual.kindResults.find(r => r[0] === 'Int16Array')[2],
    [0, 0, 0, 0, 1, 2, -1, -1, 255, 256, -256, -32768, -1, 0, -1, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual(actual.kindResults.find(r => r[0] === 'Int32Array')[2],
    [0, 0, 0, 0, 1, 2, -1, -1, 255, 256, -256, 32768, 65535, 65536,
      2147483647, -2147483648, -2147483648, 0, 1661992960, -1661992960, 0, 0, 0, 0]);
};

T.typedCallbackInputs = async ({page}) => {
  const values = await page.evaluate(() => {
    const source = new Uint16Array(192).fill(2);
    // Warm up the same callbacks before adding an observable conversion.
    const add = (value, index, input) => value + input;
    const keep = (value, index, input) => input > value;
    const numeric = (value, index, input) => input === 0;
    source.map(add);
    source.filter(keep);
    source.some(numeric);
    source.every(numeric);
    let calls = 0;
    source.valueOf = () => ++calls;
    const mapped = source.map(add);
    const out = [mapped[0], mapped[180], calls];
    calls = 0;
    out.push(source.filter(keep).length, calls, source.some(numeric), source.every(numeric));
    calls = 0;
    source.valueOf = () => { if (++calls === 43) throw new RangeError(); return 4; };
    try { source.map(add); } catch (e) { out.push(e.name, calls); }
    const indexOf = Array.prototype.indexOf;
    let copy;
    try {
      Array.prototype.indexOf = () => 1;
      copy = Uint16Array.from([500, 1000]);
    } finally { Array.prototype.indexOf = indexOf; }
    out.push(copy[1], copy.byteLength);
    return out;
  });
  assert.deepEqual(values, [3,183,192,190,192,false,false,'RangeError',43,1000,4]);
};

T.arrayResults = async ({page}) => {
  const values = await page.evaluate(() => {
    const handlers = Array.prototype.concat(null, 'ready').filter(Boolean);
    const a = new Uint8Array([5]);
    const other = new Uint8Array(4);
    const inherited = Reflect.get(a, 'length', other);
    const original = a.length;
    Object.defineProperty(a, 'length', {value: 3, configurable: true});
    a[Symbol.isConcatSpreadable] = true;
    const result = [].concat(a);
    const own = a.length;
    delete a.length;
    const replacement = Object.create(Object.getPrototypeOf(a), {length: {get: () => 6}});
    Object.setPrototypeOf(a, replacement);
    const custom = a.length;
    delete a[Symbol.isConcatSpreadable];
    Object.setPrototypeOf(a, Uint8Array.prototype);
    return [handlers, original, inherited, own, result.length, Object.keys(result), result[0], custom, a.length];
  });
  assert.deepEqual(values, [['ready'], 1, 4, 3, 3, ['0'], 5, 6, 1]);
};
T.textBuffers = async ({page}) => {
  const values = await page.evaluate(() => {
    const e = new TextEncoder(), d = new TextDecoder();
    const out = new Uint8Array(12).fill(37);
    const s = 'ß🪿A\ud800';
    const a = e.encodeInto(s, out.subarray(1,6));
    const first = Array.from(out);
    const b = e.encodeInto(s, out.subarray(1,11));
    const decoded = d.decode(new DataView(out.buffer,1,10));
    const detached = [new Uint8Array(10000).fill(0x41), new DataView(new Uint8Array([0x42]).buffer)].map(view =>
      d.decode(view, {get stream() { view.buffer.transfer(); return false; }}));
    const tail = e.encodeInto('abc', new Uint8Array(out.buffer,10,2));
    return [a, first, b, decoded, d.decode(e.encode(s)), detached, tail, out[0], out[11]];
  });
  assert.deepEqual(values, [
    {read:1,written:2}, [37,195,159,...Array(9).fill(37)],
    {read:5,written:10}, 'ß🪿A�', 'ß🪿A�', ['', ''], {read:2,written:2}, 37, 98,
  ]);
};
T.documentStream = async ({page}) => {
  // The server waits for a request from each inline script. A browser
  // that buffers the entire response cannot release the next chunk.
  const cat = Buffer.from('🐈');
  let i = 0, pending;
  const server = createServer((q, r) => {
    if (q.url === '/') {
      pending = r;
      r.writeHead(200, {'Content-Type':'text/html;charset=utf-8'});
      r.write('\uFEFF<!doctype html><script>window.steps=[];function next(){steps.push(document.readyState);fetch("/more")}next()</script><pre id=a>A\r');
    } else {
      r.end();
      if (q.url !== '/more') return;
      if (++i === 1) {
        pending.write('\nB</pre><script>next()</script><p id=b>');
        pending.write(cat.subarray(0, 2));
      } else if (i === 2) {
        pending.write(cat.subarray(2));
        pending.write('</p><script>next()</script><p id=c>&am');
      } else {
        pending.end('p;\uFEFF<i title="a>b"></i></p><script>document.write("<em>last</em>")</script>');
      }
    }
  });
  await new Promise(f => server.listen(0, '127.0.0.1', f));
  try {
    await page.goto('http://127.0.0.1:' + server.address().port);
    assert.deepEqual(await page.evaluate(() => [steps, document.readyState, document.querySelector('#a').textContent,
      document.querySelector('#b').textContent, document.querySelector('#c').innerHTML,
      document.querySelector('em').textContent]), [['loading','loading','loading'], 'complete', 'A\nB', '🐈', '&amp;\uFEFF<i title="a&gt;b"></i>', 'last']);
  } finally { server.close(); server.closeAllConnections(); }
};
T.replaceStream = async ({page}) => {
  let pending;
  const server = createServer((q, r) => {
    if (q.url === '/') {
      pending = r;
      r.writeHead(200, {'Content-Type':'text/html;charset=UTF-16LE'});
      // Leave half a surrogate pair in the decoder. The inline script
      // releases the other half without waiting for the page to load.
      r.write(Buffer.from('<!doctype html><script>fetch("/tail")</script><p>\ud83d', 'utf16le'));
    } else if (q.url === '/replace') {
      pending = r;
      r.writeHead(200, {'Content-Type':'text/html'});
      r.write(`<!doctype html><body>old<script>
        setTimeout(() => {
          document.open();
          document.write('<!doctype html><body>new');
          document.close();
          fetch('/release').then(() => window.done = true);
        }, 0)
      </script>`);
    } else {
      if (q.url === '/tail') pending.end(Buffer.from('\udc08</p>', 'utf16le'));
      if (q.url === '/release') pending.end('<script>window.stale = true</script>late');
      r.end();
    }
  });
  await new Promise(f => server.listen(0, '127.0.0.1', f));
  const url = 'http://127.0.0.1:' + server.address().port;
  try {
    await page.goto(url);
    assert.deepEqual(await page.evaluate(() => [document.characterSet, document.querySelector('p').textContent]), ['UTF-16LE','🐈']);
    await page.goto(url + '/replace', {waitUntil:'commit'});
    await page.waitForFunction(() => window.done);
    assert.deepEqual(await page.evaluate(() => [document.body.textContent, document.readyState, !!window.stale]), ['new','complete',false]);
  } finally { server.close(); server.closeAllConnections(); }
};
T.adoptedScript = async ({page}) => {
  let pending;
  const server = createServer((q, r) => {
    r.setHeader('Content-Type','text/html;charset=UTF-8');
    if (q.url === '/frame') {
      pending = r;
      r.write('<!doctype html><div id=holder><script>parent.postMessage("ready","*")</script>');
    } else {
      if (q.url === '/next') pending.end('<script id=late>parent.ran++</script></div>');
      r.end('<!doctype html><body>');
    }
  });
  await new Promise(f => server.listen(0, '127.0.0.1', f));
  try {
    await page.goto('http://127.0.0.1:' + server.address().port);
    const result = await page.evaluate(async () => {
      const frame = document.createElement('iframe'), other = document.implementation.createHTMLDocument();
      window.ran = 0;
      const records = [];
      const observer = new MutationObserver(list => {
        for (const r of list) records.push([r.addedNodes[0].id, r instanceof MutationRecord, r.addedNodes instanceof NodeList]);
      });
      const done = new Promise(resolve => {
        addEventListener('message', e => {
          if (e.data !== 'ready') return;
          const source = frame.contentDocument, target = source.getElementById('holder');
          other.body.append(target);
          observer.observe(target,{childList:true});
          frame.onload = () => {
            source.body.append(target);
            resolve();
          };
          fetch('/next');
        }, {once:true});
      });
      frame.src = '/frame';
      document.body.append(frame);
      await done;
      observer.disconnect();
      return [records, frame.contentDocument.getElementById('late').ownerDocument === frame.contentDocument, window.ran];
    });
    assert.deepEqual(result, [[['late',true,true]], true, 0]);
  } finally { server.close(); server.closeAllConnections(); }
};
T.resizeLoop = async ({page}) => {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const result = await page.evaluate(async () => {
    const target = document.body.appendChild(document.createElement('div'));
    target.style.cssText = 'height:10px;width:50px';
    const events = [];
    addEventListener('error', e => events.push([e.message, e.error, e.filename === location.href,
      e.isTrusted, e.cancelable]), {once:true});
    const observer = new ResizeObserver(([entry]) => {
      events.push(entry.contentRect.width);
      if (entry.contentRect.width === 50) target.style.width = '60px';
      else throw new Error('resize callback failed');
    });
    observer.observe(target);
    for (let i=0; i<5; ++i) await new Promise(resolve => requestAnimationFrame(resolve));
    observer.disconnect();
    target.remove();
    return events;
  });
  assert.deepEqual(result, [50,['ResizeObserver loop completed with undelivered notifications.',null,true,true,true],60]);
  assert.deepEqual(errors,['resize callback failed']);
};

T.resizeBoxes = async ({page}) => {
  const values = await page.evaluate(async () => {
    document.body.innerHTML = '<span>inline</span><div style="width:60px;height:40px"></div>' +
      '<section style="position:absolute;left:0;top:0;width:100px;display:flex">' +
      '<div style="flex:1"></div>'.repeat(3) + '</section>' +
      '<svg viewBox="0 0 100 100"><foreignObject width="20" height="10">' +
      '<svg width="100%" height="100%"><circle r="2"/></svg></foreignObject></svg>';
    const [span, box, section, svg] = document.body.children;
    const foreign = svg.firstElementChild, inner = foreign.firstElementChild;
    const log = [];
    const ro = new ResizeObserver(entries => {
      log.push(entries.map(e => {
        const c = e.contentBoxSize[0], d = e.devicePixelContentBoxSize[0];
        return [c.inlineSize, c.blockSize, d.inlineSize];
      }));
    });
    const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
    ro.observe(span);
    ro.observe(box);
    ro.observe(section.children[1], {box:'device-pixel-content-box'});
    ro.observe(inner);
    await frame();
    await frame();
    ro.observe(box);
    await frame();
    box.style.writingMode = 'vertical-rl';
    foreign.setAttribute('width', '30');
    await frame();
    await frame();
    ro.disconnect();
    return log;
  });
  assert.equal(values.length, 2);
  assert.deepEqual(values[0].slice(0, 2), [[0,0,0],[60,40,60]]);
  assert.equal(values[0][2][2], 34);
  assert.deepEqual(values[0][3], [20,10,20]);
  assert.deepEqual(values[1], [[40,60,40],[30,10,30]]);
};

// Use a second loopback port so the native host can exercise cross-origin
// clipping without the *.web-platform.test DNS aliases used by WPT.
T.crossOriginIntersection = async ({page}) => {
  const child = createServer((req, res) => {
    res.setHeader('content-type', 'text/html');
    res.end(`<!doctype html><style>body{margin:0}div{width:80px;height:80px}</style>
      <div></div><script>
        new IntersectionObserver(([e]) => {
          parent.postMessage([e.rootBounds === null, e.isIntersecting,
            e.boundingClientRect.height, e.intersectionRect.height,
            e.intersectionRatio, e.time], '${base}');
        }, {threshold:[0, .25, .75, 1]}).observe(document.querySelector('div'));
      </script>`);
  });
  await new Promise(resolve => child.listen(0, '127.0.0.1', resolve));
  try {
    const origin = 'http://127.0.0.1:' + child.address().port;
    await page.goto(base);
    await page.setContent(`<!doctype html>
      <style>body{margin:0;height:200vh}iframe{display:block;width:100px;height:100px;border:0}</style>
      <script>window.samples = []; onmessage = e => { if (e.origin === '${origin}') samples.push(e.data); };</script>
      <iframe src="${origin}/"></iframe>`);
    const offsets = [0, 40, 120, 0];
    let previous = -1;
    for (const [i, offset] of offsets.entries()) {
      await page.evaluate(y => scrollTo(0, y), offset);
      await page.waitForFunction(i => samples.length > i, i);
      const sample = await page.evaluate(i => samples[i], i);
      const time = sample.pop();
      assert.ok(time > previous);
      previous = time;
      const visible = [80, 40, 0, 80][i];
      assert.deepEqual(sample, [true, visible > 0, 80, visible, visible / 80]);
    }
  } finally { child.close(); }
};

// Three loopback origins exercise visibility propagation across two frame
// boundaries without a test DNS server or a private certificate authority.
T.nestedIntersectionVisibility = async ({page}) => {
  const servers = [];
  const serve = async html => {
    const server = createServer((req, res) => {
      res.setHeader('content-type', 'text/html');
      res.end('<!doctype html><style>body{margin:0}iframe{display:block;border:0}</style>' + html);
    });
    await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
    servers.push(server);
    return 'http://127.0.0.1:' + server.address().port;
  };
  try {
    const leaf = await serve(`<div style="width:60px;height:60px;background:green"></div>
      <script>
        new IntersectionObserver(entries => {
          for (const e of entries) top.postMessage([e.rootBounds === null,
            e.isIntersecting, e.isVisible, e.intersectionRect.height], '${base}');
        }, {trackVisibility:true, delay:100}).observe(document.querySelector('div'));
      </script>`);
    const middle = await serve(`<iframe src="${leaf}/"></iframe>`);
    await page.goto(base);
    await page.setContent(`<!doctype html>
      <style>body{margin:0;height:200vh}iframe{display:block;border:0}
      aside{position:absolute;inset:0 auto auto 0;width:80px;height:80px;background:black}</style>
      <script>window.samples = []; onmessage = e => { if (e.origin === '${leaf}') samples.push(e.data); };</script>
      <iframe src="${middle}/"></iframe><aside hidden></aside>`);
    for (const [i, state] of ['clear', 'opacity', 'clear', 'skew', 'clear', 'covered', 'clear', 'offscreen', 'clear'].entries()) {
      await page.evaluate(state => {
        const frame = document.querySelector('iframe');
        frame.style.opacity = state === 'opacity' ? '0.9' : '';
        frame.style.transform = state === 'skew' ? 'skewX(20deg)' : '';
        document.querySelector('aside').hidden = state !== 'covered';
        scrollTo(0, state === 'offscreen' ? 200 : 0);
      }, state);
      await page.waitForFunction(i => samples.length > i, i);
      const onScreen = state !== 'offscreen';
      assert.deepEqual(await page.evaluate(i => samples[i], i),
        [true, onScreen, state === 'clear', onScreen ? 60 : 0], state);
    }
    // Let a full visibility delay elapse both at rest and after detach.
    // Neither interval should produce a duplicate or a stale notification.
    const counts = await page.evaluate(async () => {
      const wait = () => new Promise(resolve => setTimeout(resolve, 150));
      await wait();
      const atRest = samples.length;
      document.querySelector('iframe').remove();
      scrollTo(0, 200);
      await wait();
      return [atRest, samples.length];
    });
    assert.deepEqual(counts, [9, 9]);
  } finally { for (const server of servers) server.close(); }
};

T.observerRealms = async ({page}) => {
  const events = await page.evaluate(async () => {
    const frame = document.body.appendChild(document.createElement('iframe'));
    const w = frame.contentWindow;
    const node = document.createElement('i');
    const events = [];
    const child = new w.MutationObserver(records => events.push(['child', records instanceof Array,
      records[0] instanceof MutationRecord, records[0].addedNodes instanceof NodeList]));
    child.observe(node, {childList:true});
    node.append('a');
    await Promise.resolve();
    node.append('b');
    const records = child.takeRecords();
    events.push(['taken', records instanceof w.Array, records[0] instanceof w.MutationRecord, records[0].addedNodes instanceof w.NodeList]);
    const parent = new MutationObserver(records => events.push(['parent',records.length]));
    const moved = w.document.createElement('span');
    document.body.append(moved);
    parent.observe(moved,{attributes:true});
    frame.remove();
    moved.id = 'updated';
    node.append('c');
    await Promise.resolve();
    parent.disconnect();
    return events;
  });
  assert.deepEqual(events,[['child',true,true,true],['taken',true,true,true],['parent',1]]);
};
T.documentEncoding = async ({page}) => {
  await page.goto(base + '/legacy');
  assert.deepEqual(await page.evaluate(() => [document.characterSet, document.title,
    document.querySelector('a').search]), ['Shift_JIS', '東京', '?q=%93%8C']);
  assert.deepEqual(await page.evaluate(async () => {
    const frame = document.createElement('iframe');
    frame.src = '/?q=東';
    await new Promise(resolve => { frame.onload = resolve; document.body.append(frame); });
    return [new URL(frame.src).search,frame.contentWindow.location.search];
  }), ['?q=%93%8C','?q=%93%8C']);
  await Promise.all([page.waitForURL(base + '/echo'), page.click('button')]);
  assert.match(await page.textContent('#o'), /q=%93%8C%8B%9E%26%23129311%3B$/);
};
T.compression = async ({ page }) => {
  const raw = Buffer.from(Array.from({length: 4096}, (_, i) => (i * 13 + (i >> 5)) & 255));
  // Long opaque white scanlines maximize the running sums in Adler-32.
  raw.fill(255, 0, 512);
  for (const [format, pack, unpack] of [
    ['gzip', gzipSync, gunzipSync], ['deflate', deflateSync, inflateSync],
    ['deflate-raw', deflateRawSync, inflateRawSync],
  ]) {
    const input = pack(raw);
    const bad = Buffer.from(input);
    if (format === 'deflate-raw') bad[0] |= 6;
    else bad[bad.length - 1] ^= 1;
    const result = await page.evaluate(async ({ format, bytes, stored, bad, data }) => {
      const transform = async (Ctor, a) => {
        const stream = new Ctor(format);
        const chunks = new ReadableStream({start(controller) {
          for (const part of [a.slice(0, 1), a.slice(1, -2), a.slice(-2)])
            controller.enqueue(new Uint8Array(part));
          controller.close();
        }});
        const buffer = await new Response(chunks.pipeThrough(stream)).arrayBuffer();
        return Array.from(new Uint8Array(buffer));
      };
      const rejected = async a => {
        try { await transform(DecompressionStream, a); return false; }
        catch (e) { return e instanceof TypeError; }
      };
      return {
        packed: await transform(CompressionStream, data),
        empty: await transform(CompressionStream, []),
        decoded: await transform(DecompressionStream, bytes),
        stored: await transform(DecompressionStream, stored),
        invalid: await rejected(bad), truncated: await rejected(bytes.slice(0, -1)),
        extra: await rejected([...bytes, 1]),
      };
    }, {format, bytes:[...input], stored:[...pack(raw, {level:0})], bad:[...bad], data:[...raw]});
    assert.deepEqual(unpack(Buffer.from(result.packed)), raw, format);
    assert.equal(unpack(Buffer.from(result.empty)).length, 0, format);
    assert.deepEqual(Buffer.from(result.decoded), raw, format);
    assert.deepEqual(Buffer.from(result.stored), raw, format);
    assert.ok(result.invalid && result.truncated && result.extra, format);
  }
};
if (!real && (process.env.KS_BROTLI === '1' || only.includes('brotliStreams'))) {
  T.brotliStreams = async ({page}) => {
    // Bridge only base64 strings. Exercise output larger than the native
    // drain buffer and compare both directions with independent streams.
    const input = Buffer.alloc(262181);
    let seed = 63;
    for (let i = 0; i < input.length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      input[i] = seed >>> 24;
    }
    const packed = brotliCompressSync(input, {params: {[zlib.BROTLI_PARAM_QUALITY]: 3}});
    const result = await page.evaluate(async ({plain, compressed}) => {
      const decode = text => {
        const s = atob(text), bytes = new Uint8Array(s.length);
        for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i);
        return bytes;
      };
      const transform = async (Ctor, bytes, step) => {
        const stream = new Ctor('brotli');
        const writer = stream.writable.getWriter();
        const result = new Response(stream.readable).arrayBuffer();
        const send = async () => {
          for (let i = 0; i < bytes.length; i += step) await writer.write(bytes.subarray(i, i + step));
          await writer.close();
        };
        const [out] = await Promise.all([result, send()]);
        const data = new Uint8Array(out);
        let s = '';
        for (let i = 0; i < data.length; i += 4096) s += String.fromCharCode(...data.subarray(i, i + 4096));
        return btoa(s);
      };
      const a = decode(plain), b = decode(compressed);
      // Also cancel a live codec after its first write has been consumed.
      for (const [Ctor, data] of [[CompressionStream, a], [DecompressionStream, b]]) {
        const stream = new Ctor('brotli');
        const reader = stream.readable.getReader(), writer = stream.writable.getWriter();
        const reason = new Error('Cancel active codec');
        const closed = writer.closed.then(() => false, e => e === reason);
        const first = reader.read();
        await writer.write(data.subarray(0, 1000));
        await reader.cancel(reason);
        await first;
        if (!await closed) throw new Error('Active writer lost cancellation reason');
      }
      const rejected = async bytes => {
        try { await transform(DecompressionStream, bytes, 4093); return false; }
        catch (e) { return e instanceof TypeError; }
      };
      const extra = new Uint8Array(b.length + 1);
      extra.set(b);
      return Promise.all([
        transform(CompressionStream, a, 4093), transform(CompressionStream, a.subarray(0, 0), 1),
        transform(DecompressionStream, b, 131071), rejected(b.subarray(0, -1)), rejected(extra)
      ]);
    }, {plain:input.toString('base64'), compressed:packed.toString('base64')});
    assert.deepEqual(brotliDecompressSync(Buffer.from(result[0], 'base64')), input);
    assert.equal(brotliDecompressSync(Buffer.from(result[1], 'base64')).length, 0);
    assert.deepEqual(Buffer.from(result[2], 'base64'), input);
    assert.deepEqual(result.slice(3), [true, true]);
  };
}
T.compressionCancellation = async ({page}) => {
  const formats = ['gzip', 'deflate', 'deflate-raw'];
  if (!real && process.env.KS_BROTLI === '1') formats.push('brotli');
  const result = await page.evaluate(async formats => {
    const seen = [];
    for (const format of formats) {
      for (const Ctor of [CompressionStream, DecompressionStream]) {
        const stream = new Ctor(format);
        const writer = stream.writable.getWriter();
        const reason = new Error('Stopped reading');
        let settled = false;
        const write = writer.write(new Uint8Array([0])).then(() => false, e => e === reason)
          .finally(() => { settled = true; });
        const closed = writer.closed.then(() => false, e => e === reason);
        await new Promise(resolve => setTimeout(resolve, 0));
        const blocked = !settled;
        await stream.readable.cancel(reason);
        seen.push([blocked, await write, await closed]);
      }
    }
    return seen;
  }, formats);
  assert.deepEqual(result, Array(formats.length * 2).fill([true, true, true]));
};
T.compressionHistory = async ({page}) => {
  // Repeat a non-power-of-two dictionary so matches cross both the history
  // window and write boundaries, including overlaps with newly decoded bytes.
  const inputs = [17011, 30701].map(length => {
    const pattern = Buffer.alloc(length);
    let seed = length;
    for (let i = 0; i < length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      pattern[i] = seed >>> 24;
    }
    pattern.fill(65, length - 800);
    return Buffer.concat(Array(6).fill(pattern));
  });
  const result = await page.evaluate(async data => Promise.all(data.map(async text => {
    const bin = atob(text), bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const ds = new DecompressionStream('gzip');
    const writer = ds.writable.getWriter();
    const out = new Response(ds.readable).arrayBuffer();
    for (let i = 0; i < bytes.length; i += 97) await writer.write(bytes.subarray(i, i + 97));
    await writer.close();
    const decoded = new Uint8Array(await out);
    let s = '';
    for (let i = 0; i < decoded.length; i += 4096) s += String.fromCharCode(...decoded.subarray(i, i + 4096));
    return btoa(s);
  })), inputs.map(raw => gzipSync(raw).toString('base64')));
  assert.deepEqual(result.map(text => Buffer.from(text, 'base64')), inputs);
};
T.compressionStreaming = async ({ page }) => {
  // Mix repeating and high-entropy spans so compressed output exceeds zlib's
  // internal block buffer before close() in both Goose and Chromium.
  const raw = Buffer.alloc(131072);
  let seed = 1;
  for (let i = 0; i < raw.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    raw[i] = (i & 128) ? (i & 31) : (seed >>> 24);
  }
  for (const [format, pack, unpack] of [
    ['gzip', gzipSync, gunzipSync], ['deflate', deflateSync, inflateSync],
    ['deflate-raw', deflateRawSync, inflateRawSync],
  ]) {
    const packed = pack(raw);
    const res = await page.evaluate(async ({ format, rawArr, packedArr }) => {
      const feedAndMeasure = async (Ctor, src, step) => {
        const s = new Ctor(format);
        const w = s.writable.getWriter(), r = s.readable.getReader();
        const chunks = [];
        let emittedBeforeClose = 0, closed = false;
        const reading = (async () => {
          for (;;) {
            const { value, done } = await r.read();
            if (done) break;
            chunks.push(value);
            if (!closed) emittedBeforeClose += value.byteLength;
          }
        })();
        const t0 = performance.now();
        for (let i = 0; i < src.length; i += step) {
          await w.write(new Uint8Array(src.slice(i, i + step)));
        }
        closed = true;
        await w.close();
        await reading;
        const ms = performance.now() - t0;
        const total = chunks.reduce((a, c) => a + c.byteLength, 0);
        const out = new Uint8Array(total);
        let off = 0;
        for (const c of chunks) { out.set(c, off); off += c.byteLength; }
        return { out: Array.from(out), emittedBeforeClose, ms };
      };
      const enc = await feedAndMeasure(CompressionStream, rawArr, 1024);
      const dec = await feedAndMeasure(DecompressionStream, packedArr, 256);
      // Cancel many streams mid-flight to verify handle reuse without leaking slots.
      for (let i = 0; i < 64; i++) {
        const cs = new CompressionStream(format), ds = new DecompressionStream(format);
        const cw = cs.writable.getWriter(), dw = ds.writable.getWriter();
        cw.write(new Uint8Array(rawArr.slice(0, 128))).catch(() => {});
        dw.write(new Uint8Array(packedArr.slice(0, 16))).catch(() => {});
        await cs.readable.cancel();
        await ds.readable.cancel();
      }
      return { enc, dec };
    }, { format, rawArr: [...raw], packedArr: [...packed] });
    assert.deepEqual(unpack(Buffer.from(res.enc.out)), raw, format + ' enc roundtrip');
    assert.ok(res.enc.emittedBeforeClose > 0, format + ' enc emitted before close');
    assert.deepEqual(Buffer.from(res.dec.out), raw, format + ' dec roundtrip');
    assert.ok(res.dec.emittedBeforeClose > 0, format + ' dec emitted before close');
  }
};
T.rowMutationOrder = async ({page}) => {
  await page.setContent('<main><i>A</i><i>B</i><i>C</i><i>D</i></main>');
  const states = await page.evaluate(async () => {
    const root = document.querySelector('main');
    const live = root.childNodes;
    const saved = live[0];
    const records = [];
    const text = nodes => Array.from(nodes, n => n.textContent).join('');
    const observer = new MutationObserver(batch => {
      for (const r of batch) records.push([text(r.removedNodes),text(r.addedNodes)]);
    });
    observer.observe(root, {childList:true});
    const rows = Array.from(live, (node,i) => ({node,score:[2,1,2,3][i]}));
    const reads = [];
    let moved = false;
    const sorted = rows.filter(({score},i) => {
      if (i === 0) root.append('E');
      reads.push(live.length);
      return score >= 2;
    }).sort((a,b) => {
      if (!moved) {
        moved = true;
        saved.remove();
        reads.push(live.length, live[0].textContent);
      }
      return b.score - a.score;
    });
    const detached = [saved.isConnected, saved.textContent, records.length];
    root.textContent = '';
    for (const row of sorted) root.appendChild(row.node);
    await Promise.resolve();
    observer.disconnect();
    return [reads,detached,records,text(live),live[1] === saved];
  });
  assert.deepEqual(states, [[5,5,5,5,4,'B'],[false,'A',0],
    [['','E'],['A',''],['BCDE',''],['','D'],['','A'],['','C']],'DAC',true]);
};

T.collectionChanges = async ({page}) => {
  await page.setContent('<main>' + '<b></b>'.repeat(80) + '</main>');
  const result = await page.evaluate(() => {
    function find(nodes, target) {
      for (let i=0; i<nodes.length; i++) if (nodes[i] === target) return i;
      return -1;
    }
    const root = document.querySelector('main');
    const fixed = root.querySelectorAll('b'), live = root.childNodes, kids = root.children;
    const last = fixed[79];
    for (let i=0; i<40; i++) for (const list of [fixed,live,kids]) find(list,last);
    const positions = () => [fixed,live,kids].map(list => find(list,last));
    const checks = [positions()];
    root.firstChild.remove();
    root.prepend('prefix');
    checks.push(positions());
    const original = Object.getOwnPropertyDescriptor(NodeList.prototype,'length');
    let reads = 0;
    try {
      Object.defineProperty(NodeList.prototype,'length',{get() { reads++; return 3; }});
      checks.push(positions(),reads);
    } finally { Object.defineProperty(NodeList.prototype,'length',original); }
    Object.defineProperty(live,'length',{value:4, configurable:true});
    checks.push(positions());
    delete live.length;
    const proxy = new Proxy(fixed,{get(target,key) {
      if (key === '11') return last;
      return target[key];
    }});
    checks.push(find(proxy,last));
    last.remove();
    checks.push(positions(),live[79] === undefined);
    return checks;
  });
  assert.deepEqual(result,[[79,79,79],[79,79,78],[-1,-1,78],8,[79,-1,78],11,[79,-1,-1],true]);
};

T.parseObservers = async ({page}) => {
  await page.goto(base+'/parsed');
  assert.equal(await page.evaluate(() => window.beforeNext),true);
  const log = await page.evaluate(() => [window.early,window.changes]);
  assert.deepEqual(log,[
    [['MAIN','B',null,null],['B','#text',null,null],['MAIN','I','B',null]],
    [['MAIN','B',null,null],['B','#text',null,null],['MAIN','I','B',null],['MAIN','U','SCRIPT',null]],
  ]);
  await page.setContent(`<!doctype html><section></section><script>
    const host = document.querySelector('section');
    window.rows = [];
    new MutationObserver(list => rows.push(...list.map(r=>r.addedNodes[0].nodeName)))
      .observe(host,{childList:true});
    host.innerHTML = '<header><div>one</div></header>';
  </script>`);
  assert.deepEqual(await page.evaluate(() => window.rows),['HEADER']);
};

T.parsedElements = async ({page}) => {
  await page.setContent(`<!doctype html><body><script>
    const calls = window.calls = [];
    class Readout extends HTMLElement {
      static get observedAttributes() { return ['title']; }
      constructor(other) {
        super();
        if (!other) return window.chosen = new Readout(true);
        calls.push(['new',this.attributes.length,this.isConnected,
                    !!document.querySelector('x-readout')]);
        this.attachShadow({mode:'open'}).innerHTML = '<slot></slot>';
        this.shadowRoot.addEventListener('slotchange',e => {
          window.slotted = e.target.assignedNodes().map(node => node.textContent);
        });
      }
      attributeChangedCallback(name,old,value) {
        calls.push([name,value,this.id,this.isConnected]);
      }
      connectedCallback() { calls.push(['connected',this.childNodes.length]); }
    }
    customElements.define('x-readout', Readout);
  </script><x-readout title="a&amp;b" id="now"><b>ready</b></x-readout>
  <template><x-readout></x-readout></template>`);
  assert.deepEqual(await page.evaluate(() => [
    calls, document.getElementById('now') === chosen, chosen.textContent,
    chosen.shadowRoot.firstChild.localName,window.slotted,
    document.querySelector('template').content.firstChild instanceof customElements.get('x-readout')
  ]),[[['new',0,false,false],['title','a&b','now',false],['connected',0]],
    true,'ready','slot',['ready'],false]);
};

T.customUpgrades = async ({page}) => {
  await page.setContent('<x-late title="before"></x-late><x-broken id="old"></x-broken>');
  const result = await page.evaluate(async () => {
    const calls = [];
    const late = document.querySelector('x-late');
    class Late extends HTMLElement {
      static get observedAttributes() { return ['title']; }
      constructor() {
        super();
        this.title = 'during';
        calls.push('construct');
      }
      attributeChangedCallback(name,old,value) { calls.push([name,old,value]); }
      connectedCallback() { calls.push('connect ' + this.title); }
    }
    const waiting = customElements.whenDefined('x-late');
    customElements.define('x-late', Late);
    Late.prototype.attributeChangedCallback = () => calls.push('changed prototype');
    late.title = 'after';
    const errors = [];
    window.addEventListener('error', event => { errors.push(event.error.name); event.preventDefault(); });
    class Broken extends HTMLElement {
      static get observedAttributes() { return ['id']; }
      constructor() { super(); new Broken(); }
      attributeChangedCallback() { calls.push('broken attribute'); }
      connectedCallback() { calls.push('broken connection'); }
    }
    customElements.define('x-broken', Broken);
    document.querySelector('x-broken').id = 'new';
    return [calls,errors,(await waiting) === Late,
      await customElements.whenDefined('font-face').then(() => false,e => e.name)];
  });
  assert.deepEqual(result,[['construct',['title',null,'before'],'connect during',
    ['title','during','after']],['TypeError'],true,'SyntaxError']);
};

T.registryMoves = async ({page}) => {
  await page.setContent('<iframe></iframe><main></main>');
  const result = await page.evaluate(() => {
    const calls = [];
    const other = document.querySelector('iframe').contentDocument;
    class Item extends HTMLElement {
      connectedCallback() { calls.push(this.ownerDocument === other ? 'frame' : 'page'); }
      disconnectedCallback() { calls.push('out'); }
      adoptedCallback(from,to) { calls.push([from === document,to === other]); }
      connectedMoveCallback() { calls.push('move'); }
    }
    customElements.define('x-item', Item);
    const host = document.createElement('div');
    const root = host.attachShadow({mode:'closed'});
    root.innerHTML = '<x-item></x-item>';
    document.body.appendChild(host);
    document.querySelector('main').moveBefore(host, null);
    other.body.appendChild(host);
    const registry = new CustomElementRegistry();
    const local = document.createElement('div');
    const shadow = local.attachShadow({mode:'open', customElementRegistry:null});
    shadow.innerHTML = '<x-item></x-item>';
    document.body.appendChild(local);
    const child = shadow.firstChild;
    const waiting = child.customElementRegistry === null && !(child instanceof Item);
    class Local extends HTMLElement { connectedCallback() { calls.push('local'); } }
    registry.define('x-item', Local);
    registry.initialize(shadow);
    return [calls,waiting,child instanceof Local,child.customElementRegistry === registry];
  });
  assert.deepEqual(result,[['page','move','out',[true,true],'frame','local'],true,true,true]);
};

T.parsedForms = async ({page,context}) => {
  const c = await context.newCDPSession(page);
  try {
    await c.send('WebMCP.enable');
    await page.goto(base+'/parsed');
    await page.waitForFunction(async () => (await document.modelContext.getTools()).some(t=>t.name==='lookup'),
      null,{timeout:2500});
    assert.deepEqual(await page.evaluate(async () => {
      const tools = await document.modelContext.getTools();
      return tools.map(t=>[t.name,Object.keys(t.inputSchema.properties)]);
    }),[['lookup',['term']]]);
  } finally { await c.detach(); }
};

T.webmcp = async ({page,context}) => {
  await page.goto(base + '/two');
  const c = await context.newCDPSession(page);
  const added = [], removed = [], invoked = [], results = [];
  c.on('WebMCP.toolsAdded', v => added.push(...v.tools));
  c.on('WebMCP.toolsRemoved', v => removed.push(...v.tools));
  c.on('WebMCP.toolInvoked', v => invoked.push(v));
  c.on('WebMCP.toolResponded', v => results.push(v));
  const until = async check => {
    for (let i=0; i<100 && !check(); i++) await new Promise(f => setTimeout(f,20));
    assert.ok(check(), JSON.stringify({added,removed,invoked,results}));
  };
  await page.evaluate(async () => {
    window.registration = new AbortController();
    await document.modelContext.registerTool({name:'double',description:'Double a number',
      inputSchema:{type:'object',properties:{x:{type:'number'}}},execute:({x}) => ({answer:x*2})},
      {signal:registration.signal});
  });
  await c.send('WebMCP.enable');
  await until(() => added.length === 1);
  const {frameId} = added[0];
  assert.equal(added[0].name,'double');
  assert.equal(added[0].inputSchema.properties.x.type,'number');
  const run = (toolName,input = {}) => c.send('WebMCP.invokeTool',{frameId,toolName,input});
  const first = await run('double',{x:21});
  await until(() => results.length === 1);
  assert.equal(invoked[0].invocationId,first.invocationId);
  assert.equal(results[0].invocationId,first.invocationId);
  assert.equal(results[0].status,'Completed');
  assert.deepEqual(results[0].output,{answer:42});
  await page.evaluate(async () => {
    registration.abort();
    await document.modelContext.registerTool({name:'pause',description:'Wait for abort',
      execute:(_, {signal}) => new Promise(resolve => {
        window.started = true;
        signal.addEventListener('abort', () => { window.stopped = true; resolve('late'); });
      })});
  });
  await until(() => added.length === 2 && removed.length === 1);
  assert.equal(removed[0].name,'double');
  await assert.rejects(run('double'),/Tool not found/);
  const second = await run('pause');
  await page.waitForFunction(() => window.started, null, {timeout:3000});
  await c.send('WebMCP.cancelInvocation',second);
  await page.waitForFunction(() => window.stopped, null, {timeout:3000});
  await until(() => results.length === 2);
  assert.equal(results[1].status,'Canceled');
  await page.goto(base + '/two');
  await page.evaluate(() => document.modelContext.registerTool({
    name:'pause',description:'New document',execute:() => ({ok:true})
  }));
  await until(() => added.some(r => r.description === 'New document'));
  assert.equal(results.length,2);
  await c.send('WebMCP.disable');
  await c.detach();
};

T.navigationReply = async ({ page }) => {
  await page.goto(base + '/');
  const stale = page.evaluate(() => new Promise(resolve => { window.finish = resolve; }))
    .then(() => 'unexpected success', error => error.message);
  const loaded = page.waitForEvent('framenavigated', f => f === page.mainFrame());
  assert.equal(await page.evaluate(() => location.href = 'about:blank'), 'about:blank');
  await loaded;
  assert.match(await stale, /context was destroyed|navigated or closed/i);
  assert.equal(page.url(), 'about:blank');

  const reloaded = page.waitForEvent('framenavigated', f => f === page.mainFrame());
  assert.deepEqual(await page.evaluate(() => {
    location.reload();
    return { answer: 42 };
  }), { answer: 42 });
  await reloaded;
  await page.evaluate(() => { window.answer = 42; location.hash = 'part'; });
  assert.deepEqual(await page.evaluate(() => [location.href, window.answer]), ['about:blank#part', 42]);
};

T.navigation = async ({ page }) => {
  const r = await page.goto(base + '/');
  assert.equal(r.status(), 200);
  assert.equal(await page.title(), 'Home');
  await page.getByRole('link', { name: 'Second page' }).click();
  await page.waitForURL('**/two');
  assert.equal(await page.locator('h1').innerText(), 'Two');
  await page.goBack();
  assert.equal(page.url(), base + '/');
  await page.goForward();
  assert.equal(await page.title(), 'Two');
  await page.reload();
  assert.equal(await page.title(), 'Two');
  await page.goto(base + '/redirect');
  assert.equal(page.url(), base + '/two');
  assert.equal((await page.goto(base + '/404')).status(), 404);
};
T.refresh = async ({ page }) => {
  await page.goto(base + '/refresh', {waitUntil:'commit'});
  await page.waitForURL(base + '/two?source=header');
  assert.equal(await page.evaluate(() => document.referrer), base + '/refresh');
  await page.goto(base + '/');
  const rows = await page.evaluate(async () => {
    const f = document.createElement('iframe');
    f.loading = 'lazy';
    f.hidden = true;
    f.src = '/two?source=lazy';
    document.body.append(f);
    const doc = f.contentDocument;
    const meta = doc.createElement('meta');
    meta.httpEquiv = 'refresh';
    meta.content = '-1;url=/ignored';
    doc.head.append(meta);
    const events = [];
    f.contentWindow.onbeforeunload = () => { events.push('leave'); };
    const ready = new Promise(resolve => {
      f.onload = () => { events.push(f.contentWindow.location.search); resolve(); };
    });
    meta.content = '0;url=two?source=meta';
    // Let refresh start before exposing the frame to intersection
    // observations. Otherwise both navigations race on the next paint.
    await ready;
    f.hidden = false;
    await new Promise(resolve => setTimeout(resolve, 100));
    f.remove();
    return events;
  });
  assert.deepEqual(rows, ['leave','?source=meta']);
};
T.lazyFrame = async ({ page }) => {
  await page.goto(base + '/');
  const loads = await page.evaluate(async () => {
    const base = document.head.appendChild(document.createElement('base'));
    base.href = '/';
    const f = document.createElement('iframe');
    f.hidden = true;
    f.loading = 'lazy';
    f.src = 'two?first';
    document.body.append(f);
    base.href = '/more/';
    const first = new Promise(resolve => { f.onload = () => resolve(f.contentWindow.location.pathname); });
    f.hidden = false;
    const events = [await first];
    f.hidden = true;
    f.src = '/two?later';
    const last = new Promise(resolve => { f.onload = () => resolve(f.contentWindow.location.search); });
    f.contentWindow.location.replace('/two?explicit');
    f.hidden = false;
    events.push(await last);
    await new Promise(resolve => setTimeout(resolve, 100));
    events.push(f.contentWindow.location.search);
    return events;
  });
  assert.deepEqual(loads, ['/two', '?explicit', '?explicit']);
};
T.stopLoading = async ({ page, context }) => {
  await page.goto(base + '/stopped', { waitUntil: 'commit' });
  await page.waitForFunction(() => window.states?.length >= 2);
  assert.deepEqual(await page.evaluate(() => {
    document.open();
    document.write('<p>replacement</p>');
    document.close();
    return [window.states, ...Array.from(document.querySelectorAll('p'), p => p.textContent)];
  }), [['loading', 'complete'], 'before']);

  const session = await context.newCDPSession(page);
  await page.goto(base + '/');
  for (const command of [false, true]) {
    const requests = ['xhr', 'fetch'].map(type => page.waitForRequest(r => r.url().endsWith('&' + type)));
    await page.evaluate(() => {
      const xhr = new XMLHttpRequest();
      window.outcomes = Promise.all([
        new Promise(resolve => {
          xhr.onload = xhr.onabort = xhr.onerror = e => resolve(e.type);
          xhr.open('GET', '/slow?ms=1200&xhr');
          xhr.send();
        }),
        fetch('/slow?ms=1200&fetch').then(() => 'loaded', e => e.name),
      ]);
    });
    await Promise.all(requests);
    if (command) await session.send('Page.stopLoading');
    else await page.evaluate(() => window.stop());
    assert.deepEqual(await page.evaluate(() => window.outcomes), ['abort', 'TypeError']);
    assert.equal(await page.evaluate(async () => (await fetch('/two')).status), 200);
  }
  const url = base + '/slow?ms=1200&nav';
  const pending = page.waitForRequest(url);
  const navigation = session.send('Page.navigate', {url});
  await pending;
  await session.send('Page.stopLoading');
  assert.equal((await navigation).errorText, 'net::ERR_ABORTED');
  assert.equal(await page.title(), 'Home');
  await session.detach();
  await page.goto(base + '/pending-frame', {waitUntil:'domcontentloaded'});
  assert.deepEqual(await page.evaluate(() => {
    window.stop();
    return [document.readyState, window.events];
  }), ['complete', ['parent']]);
  // A stylesheet failure can stop a document and immediately replace it.
  const loads = [];
  page.on('load', () => loads.push(page.url()));
  await page.goto(base + '/stop-and-go', {waitUntil:'commit'});
  await page.waitForURL('about:blank');
  assert.deepEqual(loads, ['about:blank']);
};
T.documentOpen = async ({page}) => {
  await page.goto(base + '/');
  assert.deepEqual(await page.evaluate(() => {
    const events = [];
    const f = document.body.appendChild(document.createElement('iframe'));
    const w = f.contentWindow, d = f.contentDocument, b = d.body;
    for (const t of [w, d, b]) t.addEventListener('old', () => events.push('old'));
    b.setAttribute('onclick', 'parent.clicked = true');
    d.addEventListener('replace', () => {
      events.push('replace');
      d.open();
      d.write('<p>new</p>');
      d.close();
    });
    d.addEventListener('replace', () => events.push('stale'));
    d.dispatchEvent(new Event('replace'));
    b.click();
    for (const t of [w, d, b]) t.dispatchEvent(new Event('old'));
    return [events, !!window.clicked, b.onclick === null, d.body.textContent];
  }), [['replace'], false, true, 'new']);
};
T.frameDisposal = async ({ page, context }) => {
  await page.goto(base + '/');
  const session = await context.newCDPSession(page);
  try {
    await page.evaluate(() => {
      for (let i=0; i<8; i++) {
        const f = document.body.appendChild(document.createElement('iframe'));
        f.contentDocument.body.textContent = String(i);
        f.remove();
      }
    });
    const pending = session.send('Runtime.evaluate', {
      expression: 'new Promise(() => {})', awaitPromise: true,
    }).then(() => 'resolved', error => error.message);
    // A round trip ensures the unresolved call belongs to the old page.
    await session.send('Runtime.evaluate', {expression:'1'});
    await page.goto(base + '/two');
    let timer;
    try {
      const result = await Promise.race([pending, new Promise(resolve => {
        timer = setTimeout(() => resolve('still pending'), 2000);
      })]);
      assert.match(result, /navigated|context.*destroyed|cannot find context/i);
    } finally { clearTimeout(timer); }
    assert.equal(page.frames().length, 1);
  } finally { await session.detach(); }
};
T.navigationDuringFrameCreation = async ({ page, context }) => {
  await page.goto(base + '/');
  const session = await context.newCDPSession(page);
  // Allow the host to receive Page.navigate while a command in the old
  // document is still running. Its iframe belongs to that document alone.
  const old = session.send('Runtime.evaluate', {expression: `(() => {
    const end = performance.now() + 100;
    while (performance.now() < end) {}
    const child = document.createElement('iframe');
    child.src = '/';
    document.body.appendChild(child);
  })()`}).catch(error => ({error}));
  await page.goto(base + '/two');
  const result = await old;
  if (result.error) assert.match(result.error.message, /navigated|context.*destroyed|cannot find context/i);
  else assert.equal(result.exceptionDetails, undefined);
  assert.equal(await page.title(), 'Two');
  assert.equal((await session.send('Page.getFrameTree')).frameTree.childFrames?.length ?? 0, 0);
  assert.equal(page.frames().length, 1);
  await session.detach();
};

T.textFragments = async ({page}) => {
  const url = base + '/passage';
  await page.route('**/passage*', r => r.fulfill({ contentType:'text/html; charset=utf-8', body:`<!doctype html>
    <style>body{font:20px/32px Arial}article{margin:200vh 0}::target-text{background-color:lime}</style>
    <header id="top">Top</header>
    <p hidden>Start the Green Train here.</p>
    <p>Start the Green Train there.</p>
    <article>Start the <em>Green</em>   Train here. See Ångström.</article>
    <script>window.seen = [location.href,document.URL,document.baseURI,navigation.currentEntry.url];</script>` }));
  const fragment = '#top:~:text=the-,Green%20Train,-here';
  await page.goto(url + fragment);
  await page.waitForFunction(() => document.querySelector('article:target') && scrollY > innerHeight);
  assert.deepEqual(await page.evaluate(() => {
    const d = document.fragmentDirective;
    const rect = document.querySelector('article').getBoundingClientRect();
    return [seen, d === document.fragmentDirective, String(d), Object.keys(d).length,
      CSS.highlights.size, getSelection().rangeCount, Math.abs(rect.top - innerHeight/2) < 40];
  }), [[url+'#top',url+'#top',url+'#top',url+fragment],true,'[object FragmentDirective]',0,0,0,true]);

  const result = await page.evaluate(async () => {
    const setHash = hash => new Promise(resolve => {
      addEventListener('hashchange', e => resolve([e.newURL,location.hash]), {once:true});
      location.hash = hash;
    });
    const text = await setHash(':~:text=missing&text=angstrom');
    const target = document.querySelector(':target')?.localName;
    const fallback = await setHash('top:~:text=,,,');
    return [text, target, fallback, document.querySelector(':target')?.id];
  });
  assert.deepEqual(result, [[url+'#:~:text=missing&text=angstrom',''],'article',
    [url+'#top:~:text=,,,','#top'],'top']);
};
T.fragments = async ({ page }) => {
  await page.goto(base + '/');
  await page.click('#frag');
  assert.equal(page.url(), base + '/#frag');
  await page.goBack();
  assert.equal(page.url(), base + '/');
  await page.evaluate(() => history.pushState({ a: 1 }, '', '/pushed'));
  assert.equal(page.url(), base + '/pushed');
  await page.goBack();
  assert.equal(page.url(), base + '/');
};
T.contextBinding = async ({page,context}) => {
  const client = await context.newCDPSession(page);
  const calls = [];
  client.on('Runtime.bindingCalled',e => calls.push([e.name,e.payload,e.executionContextId]));
  await client.send('Runtime.enable');
  const worldName = 'reader';
  const world = async () => {
    const {frameTree} = await client.send('Page.getFrameTree');
    return (await client.send('Page.createIsolatedWorld',{frameId:frameTree.frame.id,worldName})).executionContextId;
  };
  const evaluate = async (contextId,expression) => {
    const {result,exceptionDetails} = await client.send('Runtime.evaluate',{contextId,expression});
    assert.equal(exceptionDetails,undefined);
    return result.value;
  };
  const before = await world();
  await client.send('Runtime.addBinding',{name:'reportLabel',executionContextName:worldName});
  await client.send('Runtime.addBinding',{name:'onceOnly',executionContextId:before});
  assert.equal(await page.evaluate(() => typeof window.reportLabel),'undefined');
  await evaluate(before,'reportLabel("start"); onceOnly("once")');
  await page.goto(base + '/two');
  const after = await world();
  assert.notEqual(after,before);
  assert.equal(await page.evaluate(() => typeof window.reportLabel),'undefined');
  assert.equal(await evaluate(after,'reportLabel(document.title); typeof onceOnly'),'undefined');
  await client.send('Runtime.removeBinding',{name:'reportLabel'});
  await evaluate(after,'reportLabel("ignored")');
  assert.deepEqual(calls,[['reportLabel','start',before],['onceOnly','once',before],['reportLabel','Two',after]]);
  await client.detach();
};
T.asyncStacks = async ({page,context}) => {
  const c = await context.newCDPSession(page);
  const seen = [];
  c.on('Runtime.consoleAPICalled', ({args,stackTrace}) => {
    if (args[0]?.value === 'async-probe') seen.push(stackTrace);
  });
  const sample = async (depth) => {
    seen.length = 0;
    await page.evaluate(() => new Promise(resolve => {
      function register() {
        setTimeout(function first() {
          let finish;
          const ready = new Promise(settle => { finish = settle; });
          ready.then(function fulfilled() {
            setTimeout(function last() {
              console.log('async-probe');
              console.warn('async-probe');
              resolve();
            }, 0);
          });
          setTimeout(function unrelated() { finish(); }, 0);
        }, 0);
      }
      register();
    }));
    assert.equal(seen.length, 2);
    assert.equal(seen[0].parent, undefined);
    assert.equal(seen[1].callFrames[0].functionName, 'last');
    const chain = [];
    for (let p = seen[1].parent; p; p = p.parent)
      chain.push([p.description,p.callFrames[0].functionName]);
    assert.deepEqual(chain, [
      ['setTimeout','fulfilled'], ['Promise.then','first'], ['setTimeout','register']
    ].slice(0,depth));
  };
  try {
    await assert.rejects(c.send('Runtime.setAsyncCallStackDepth',{maxDepth:2}), /Debugger agent is not enabled/);
    await c.send('Runtime.enable');
    await c.send('Runtime.setAsyncCallStackDepth',{maxDepth:1});
    await sample(1);
    await c.send('Debugger.enable');
    await c.send('Debugger.setAsyncCallStackDepth',{maxDepth:3});
    await page.goto(base+'/');
    await sample(3);
    await c.send('Runtime.setAsyncCallStackDepth',{maxDepth:0});
    await sample(0);
    await c.send('Debugger.setAsyncCallStackDepth',{maxDepth:2});
    await c.send('Debugger.disable');
    await sample(0);
  } finally { await c.detach(); }
};

T.debuggerPauses = async ({page,context}) => {
  const debuggerClient = await context.newCDPSession(page);
  const runner = await context.newCDPSession(page);
  const send = (method,params) => debuggerClient.send('Debugger.'+method,params);
  const hits = [], resumed = [], seen = [];
  debuggerClient.on('Debugger.scriptParsed', e => seen.push(e));
  debuggerClient.on('Debugger.paused', e => hits.push(e));
  debuggerClient.on('Debugger.resumed', () => resumed.push(true));
  let detached = false;
  const source = 'function probe() {\n  debugger;\n  return 17;\n}\nprobe();\n//# sourceURL=fixture.js';
  const step = async (expression, action) => {
    let listener;
    const stop = new Promise(resolve => { listener = resolve; debuggerClient.once('Debugger.paused',listener); });
    const evalResult = runner.send('Runtime.evaluate',{expression});
    const event = await Promise.race([stop,evalResult.then(() => null)]);
    debuggerClient.off('Debugger.paused',listener);
    if (!action) { assert.equal(!!event,false); return evalResult; }
    assert(event,'execution reached the end without stopping');
    const top = event.callFrames[0];
    const parsed = await send('getScriptSource',{scriptId:top.location.scriptId});
    if (!real) await assert.rejects(runner.send('Runtime.evaluate',{expression:'2'}),/Resume the debugger/);
    if (action === 'exception') {
      assert.equal(event.reason,'exception');
      assert.match(event.data.description,/from probe/);
      assert.equal(event.data.uncaught,false);
    } else {
      assert.equal(event.reason,'other');
      assert.equal(top.functionName,'probe');
      assert.equal(top.location.lineNumber,1);
      assert.equal(top.location.columnNumber,2);
      assert.equal(parsed.scriptSource,source);
    }
    if (action === 'detach') {
      await debuggerClient.detach();
      detached = true;
    } else await send('resume');
    return evalResult;
  };
  try {
    await assert.rejects(send('setPauseOnExceptions',{state:'all'}),/not enabled/);
    await send('enable');
    await assert.rejects(send('resume'),/while paused/);
    const invalid = 'function (\n//# sourceURL=broken.js';
    assert((await runner.send('Runtime.evaluate',{expression:invalid})).exceptionDetails);
    assert(!seen.some(e=>e.url.endsWith('broken.js')));
    assert.equal((await step(source,'stop')).result.value,17);
    const scriptId = hits[0].callFrames[0].location.scriptId;
    await send('setBreakpointsActive',{active:false});
    await step('probe()');
    await send('setBreakpointsActive',{active:true});
    await send('setSkipAllPauses',{skip:true});
    await step('probe()');
    await send('setSkipAllPauses',{skip:false});
    await send('setBlackboxPatterns',{patterns:['fixture\\.js$']});
    await step('probe()');
    await send('setBlackboxPatterns',{patterns:[]});
    const point = columnNumber => ({lineNumber:1,columnNumber});
    await assert.rejects(send('setBlackboxedRanges',{scriptId,positions:[point(4),point(1)]}),/not sorted/);
    // A range inside the body leaves the enclosing function visible.
    await send('setBlackboxedRanges',{scriptId,positions:[point(0),point(4)]});
    await step('probe()','stop');
    await send('setBlackboxedRanges',{scriptId,positions:[{lineNumber:0,columnNumber:14},{lineNumber:3,columnNumber:1}]});
    await step('probe()');
    await send('setBlackboxedRanges',{scriptId,positions:[]});
    await step('probe()','stop');
    const caught = 'try { throw new Error("from probe") } catch { 42 }';
    await send('setPauseOnExceptions',{state:'uncaught'});
    await step(caught);
    await send('setPauseOnExceptions',{state:'all'});
    assert.equal((await step(caught,'exception')).result.value,42);
    const nested = 'try { [1].map(() => { try { throw new Error("from probe") } finally { 8 } }) } catch { 43 }';
    assert.equal((await step(nested,'exception')).result.value,43);
    await send('setPauseOnExceptions',{state:'uncaught'});
    for (const [expression,reason] of [
      ['setTimeout(() => { throw new Error("timer probe") }, 0)', 'exception'],
      ['Promise.resolve().then(() => { throw new Error("promise probe") }); 0','promiseRejection']
    ]) {
      const stop = new Promise(resolve => debuggerClient.once('Debugger.paused',resolve));
      const evaluating = runner.send('Runtime.evaluate',{expression});
      const event = await stop;
      assert.equal(event.data.uncaught,true);
      assert.equal(event.reason,reason);
      await send('resume');
      await evaluating;
    }
    await send('setPauseOnExceptions',{state:'none'});
    assert.equal(resumed.length,7);
    assert.equal((await step('probe()','detach')).result.value,17);
    assert.equal((await runner.send('Runtime.evaluate',{expression:'probe()'})).result.value,17);
  } finally {
    if (!detached) await debuggerClient.detach();
    await runner.detach();
  }
};

T.debuggerSources = async ({page, context}) => {
  const classic = 'window.greeting="Hi 🌻";\nwindow.lengthSeen=greeting.length;';
  const module = 'window.loadedModule=true;export const value=3;';
  await page.setContent('<script>'+classic+'</script><script type=module>'+module+'</script>');
  const client = await context.newCDPSession(page), other = await context.newCDPSession(page);
  const a = [], b = [];
  client.on('Debugger.scriptParsed', event => a.push(event));
  other.on('Debugger.scriptParsed', event => b.push(event));
  const read = async (session,id) => (await session.send('Debugger.getScriptSource',{scriptId:id})).scriptSource;
  const check = async (session,events,source) => {
    const hash = createHash('sha256').update(source).digest('hex');
    const script = events.find(x => x.hash === hash);
    assert(script, 'missing source '+source+' in '+events.map(x=>x.url+' '+x.hash).join(',').slice(-260));
    assert.equal(await read(session,script.scriptId),source);
    assert.equal(script.length,source.length);
    return script;
  };
  assert((await client.send('Debugger.enable')).debuggerId);
  assert.equal((await check(client,a,classic)).isModule,false);
  assert.equal((await check(client,a,module)).isModule,true);
  assert.equal(b.length,0);
  await other.send('Debugger.enable');
  await check(other,b,classic);
  await client.send('Debugger.disable');
  const count = a.length;
  await other.send('Runtime.enable');
  const expression = 'window.square=6*6;';
  const {scriptId} = await other.send('Runtime.compileScript',{expression,sourceURL:'math.js',persistScript:true});
  await other.send('Runtime.runScript',{scriptId});
  assert.equal((await check(other,b,expression)).url,'math.js');
  const dynamic = 'window.more=7;';
  await page.evaluate(text => { const script = document.createElement('script'); script.text = text; document.head.append(script); },dynamic);
  assert.equal((await other.send('Runtime.evaluate',{expression:'window.more'})).result.value,7);
  await check(other,b,'window.more');
  await check(other,b,dynamic);
  assert.equal(a.length,count);
  await assert.rejects(read(other,'99999999'));
  await page.goto(base + '/app');
  await other.send('Runtime.evaluate',{expression:'document.title'});
  await check(other,b,'let n=0');
  await other.detach();
  await client.detach();
};
T.scrollAnchors = async ({page}) => {
  await page.setContent(`<!doctype html>
    <style>body{margin:0}#reader{width:260px;height:120px;overflow:auto}
      #before{height:100px}#entry{height:600px}</style>
    <div id=reader><div id=before></div><div id=entry>Current article</div></div>
    <div id=header style="height:100vh"></div><article style="height:300vh">Text</article>`);
  const result = await page.evaluate(async () => {
    const flush = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const reader = document.getElementById('reader'), before = reader.firstChild;
    const entry = reader.lastChild, header = document.querySelector('#header');
    const article = document.querySelector('article');
    const top = el => el.getBoundingClientRect().top;
    const log = [];
    reader.scrollTop = 140;
    scrollTo(0,top(article)+24);
    const y = top(article);
    await flush();
    let count = 0;
    reader.onscroll = () => count++;
    before.style.height = '180px';
    header.style.height = '50vh';
    log.push(reader.scrollTop,top(article)-y);
    await flush();
    log.push(count);
    // Two forced layouts, no net movement and no second event.
    before.style.height = '200px';
    log.push(reader.scrollTop);
    before.style.height = '180px';
    await flush();
    log.push(reader.scrollTop,count);
    entry.style.overflowAnchor = 'none';
    before.style.height = '160px';
    log.push(reader.scrollTop);
    reader.scrollTop = 0;
    entry.style.overflowAnchor = 'auto';
    before.style.height = '200px';
    log.push(reader.scrollTop);
    return log;
  });
  assert.deepEqual(result,[220,0,1,240,220,1,220,0]);
};
T.scrollRestoration = async ({page}) => {
  const path = base + '/reading';
  await page.route(path+'**', r => r.fulfill({ contentType:'text/html', body:`<!doctype html>
    <style>body{margin:0;height:5000px;width:2200px}header{height:700px}</style>
    <header></header><article id=chapter style="height:3000px">Chapter</article>` }));
  const pos = () => page.evaluate(() => [scrollX,scrollY,history.scrollRestoration]);
  await page.goto(path+'#chapter');
  assert.deepEqual(await pos(),[0,700,'auto']);
  await page.evaluate(() => {
    scrollTo(0,1040);
    history.pushState({chapter:2},'', '?second');
    scrollTo(42,1600);
  });
  await page.reload();
  assert.deepEqual(await pos(),[42,1600,'auto']);
  // Reload should also restore the reader's anchor for later layout changes.
  assert.equal(await page.evaluate(() => {
    document.querySelector('header').style.height='800px';
    return scrollY;
  }),1700);
  await page.goto(path+'?away');
  await page.goBack();
  // The new document has its original header, so the chapter moves back.
  assert.deepEqual(await pos(),[42,1600,'auto']);
  await page.goBack();
  assert.deepEqual(await pos(),[0,1040,'auto']);
  await page.evaluate(() => { history.scrollRestoration='manual'; });
  await page.reload();
  assert.deepEqual(await pos(),[0,0,'manual']);
};
T.editorScroll = async ({page}) => {
  await page.setContent(`<!doctype html><style>
    textarea{width:192px;height:80px;font:16px/24px monospace;padding:4px;border:1px solid}
    article{height:300vh}body{margin:8px}</style>
    <article contenteditable>Draft</article><textarea></textarea>`);
  assert.deepEqual(await page.evaluate(() => {
    const editor=document.querySelector('article'), area=document.querySelector('textarea');
    editor.focus();
    const initial=scrollY;
    area.value='one\ntwo\nthree\nfour\nfive\n';
    area.scrollTop=500;
    const before=[area.clientHeight,area.scrollHeight,area.scrollTop];
    area.wrap='off';
    area.value='long line '.repeat(24);
    area.scrollLeft=56;
    const after=[area.scrollLeft,area.scrollTop,area.scrollWidth>area.clientWidth];
    area.value='short';
    return [initial,before,after,area.scrollLeft];
  }),[0,[88,152,64],[56,0,true],0]);
};
T.editorCaret = async ({page}) => {
  await page.setContent(`<!doctype html><style>
    #view,textarea{width:200px;height:80px;overflow:auto;line-height:20px;border:0;padding:0}
    p{margin:0}input{width:100px;padding:5px;font:16px monospace}
  </style><div id="view"><div contenteditable>
    <p>first</p><p style="height:600px">middle</p><p>last</p>
  </div></div><textarea></textarea><input>`);
  await page.evaluate(() => {
    const editor=document.querySelector('[contenteditable]');
    editor.focus();
    getSelection().collapse(editor.lastElementChild,1);
    document.querySelector('#view').scrollTop=10000;
  });
  await page.keyboard.press('Control+Home');
  assert.deepEqual(await page.evaluate(() => [
    getSelection().focusNode.data, getSelection().focusOffset, document.querySelector('#view').scrollTop <= 2
  ]),['first',0,true]);
  await page.keyboard.press('Control+Shift+End');
  assert.deepEqual(await page.evaluate(() => [
    getSelection().focusNode.data, getSelection().focusOffset, document.querySelector('#view').scrollTop >= 555
  ]),['last',4,true]);
  for (const tag of ['textarea','input']) {
    await page.evaluate(tag => {
      const field=document.querySelector(tag);
      field.value=('long row'+(tag==='textarea'?'\n':' ')).repeat(30)+'tail';
      field.focus();
      field.setSelectionRange(0,0);
    },tag);
    await page.keyboard.press('Control+End');
    assert.deepEqual(await page.evaluate(tag => {
      const f=document.querySelector(tag);
      return [f.selectionStart === f.value.length, tag==='textarea' ? f.scrollTop > 500 : f.scrollLeft > 500];
    },tag),[true,true]);
    await page.keyboard.press('Control+Home');
    assert.deepEqual(await page.evaluate(tag => {
      const f=document.querySelector(tag);
      return [f.selectionStart, f.scrollTop <= 2, f.scrollLeft <= 2];
    },tag),[0,true,true]);
  }
};
T.quirkLengths = async ({page}) => {
  await page.goto(base+'/');
  const results = await page.evaluate(async () => {
    // Identical inline declarations and stylesheets in the shared engine
    // must parse in the owning document's mode, regardless of load order.
    const html = '<style>div{height:33;padding:2 4;border:red solid 5;position:relative}</style><div style="width:77;margin:3"></div>';
    const rows = [];
    for (const mode of ['quirks','standard','quirks','srcdoc']) {
      const frame = document.createElement('iframe');
      if (mode === 'srcdoc') {
        frame.srcdoc = html;
        await new Promise(resolve => { frame.onload = resolve; document.body.append(frame); });
      } else {
        document.body.append(frame);
        const d = frame.contentDocument;
        d.open(); d.write((mode === 'standard' ? '<!doctype html>' : '') + html); d.close();
      }
      const w = frame.contentWindow, el = w.document.querySelector('div');
      const cs = w.getComputedStyle(el);
      const initial=[w.document.compatMode,cs.width==='77px',cs.marginLeft,cs.height,cs.paddingLeft,cs.borderLeftWidth];
      el.style.width=120;
      el.style.left='-2.5';
      el.style.margin='1px 3';
      el.style.minWidth='calc(4)';
      rows.push([...initial,el.style.width,el.style.left,el.style.marginRight,el.style.minWidth]);
      frame.remove();
    }
    return rows;
  });
  const quirky=['BackCompat',true,'3px','33px','4px','0px','120px','-2.5px','3px',''];
  const standard=['CSS1Compat',false,'0px','0px','0px','0px','','','',''];
  assert.deepEqual(results,[quirky,standard,quirky,standard]);
};
T.scrollGutters = async ({page}) => {
  await page.setContent(`<!doctype html><style>
    body { margin: 0 }
    aside { position: fixed; inset: 0 }
    main { direction: rtl; overflow: hidden; scrollbar-gutter: stable; width: 200px; height: 80px; border: 2px solid; }
    section { width: 300px; height: 200px }
  </style><main><section></section></main><aside></aside>`);
  const result = await page.evaluate(() => {
    const root = document.documentElement, fixed = document.querySelector('aside');
    const scroller = document.querySelector('main');
    const port = () => {
      const r = fixed.getBoundingClientRect();
      return [r.left, r.top, innerWidth - r.right, innerHeight - r.bottom,
        innerWidth - root.clientWidth, innerHeight - root.clientHeight];
    };
    const box = () => [scroller.clientLeft, scroller.clientWidth, scroller.scrollWidth, scroller.offsetWidth];
    root.style.cssText = 'scrollbar-gutter:stable both-edges; overflow:hidden';
    const a = [port(), box()];
    root.style.writingMode = 'vertical-rl';
    scroller.style.cssText = 'writing-mode:horizontal-tb; scrollbar-gutter:stable both-edges; scrollbar-width:thin';
    const b = [port(), box()];
    root.style.scrollbarWidth = scroller.style.scrollbarWidth = 'none';
    return [...a, ...b, port(), box()];
  });
  assert.deepEqual(result, [
    [15, 0, 15, 0, 0, 0], [17, 185, 300, 204],
    [0, 15, 0, 15, 0, 0], [12, 180, 300, 204],
    [0, 0, 0, 0, 0, 0], [2, 200, 300, 204]
  ]);
  await page.setContent(`<!doctype html><style>
    section {width:200px;overflow:hidden;scrollbar-gutter:stable;scrollbar-gutter:unstable}
    article {writing-mode:vertical-rl}
    article div {writing-mode:horizontal-tb}
    aside {float:left;width:100px;height:100px}
    span {writing-mode:vertical-rl;font:20px/1 Arial;height:3em;border-right:10px solid}
  </style><section></section><article><div><aside></aside></div></article><span>HHH</span>`);
  assert.deepEqual(await page.evaluate(() => {
    const article = document.querySelector('article'), span = document.querySelector('span');
    return [document.querySelector('section').clientWidth, article.offsetWidth, article.offsetHeight,
      getComputedStyle(span).display, span.offsetWidth, span.offsetHeight];
  }), [185, 100, 100, 'inline-block', 30, 60]);
  await page.setContent(`<!doctype html><style>
    section { width:200px; height:180px; padding:3px; border:1px solid; overflow:hidden;
      container-type:size; scrollbar-gutter:stable both-edges }
    main { width:100cqw; height:100cqh }
    @container (width: 170px) { main { color: green } }
    @container (height: 160px) { main { color: blue } }
  </style><section><main></main></section>`);
  assert.deepEqual(await page.evaluate(() => {
    const box = document.querySelector('section'), content = document.querySelector('main');
    const sample = () => [content.offsetWidth, content.offsetHeight, getComputedStyle(content).color];
    const horizontal = sample();
    box.style.cssText = 'writing-mode:vertical-rl; direction:rtl; scrollbar-width:thin';
    const vertical = sample();
    box.style.scrollbarWidth = 'none';
    return [horizontal, vertical, sample()];
  }), [[170, 180, 'rgb(0, 128, 0)'], [200, 160, 'rgb(0, 0, 255)'], [200, 180, 'rgb(0, 0, 0)']]);
};

T.verticalFlow = async ({page}) => {
  await page.setContent(`<!doctype html><style>
    body { margin: 0 }
    .line { display: inline-block; vertical-align: top; font: 20px/32px Arial; white-space: nowrap }
    .column { writing-mode: vertical-rl; text-orientation: upright }
    #floatBox { width: 200px; position: relative; text-align: center }
    #floatBox i { float: left; width: 60px; height: 40px }
    #floatBox b { display: inline; position: absolute; width: 5px; height: 5px }
    #pop { border: 0; padding: 0; margin: 0; inset: auto; width: 50px; height: 30px }
    table { border-spacing: 0; writing-mode: sideways-lr }
    td { padding: 0; width: 28px; height: 16px }
  </style>
  <div id="floatBox"><div style="height:20px"></div><i></i><b></b></div>
  <div style="clear:both"></div>
  <div class="line" style="writing-mode:sideways-lr">Wi</div>
  <div class="line" style="writing-mode:sideways-rl">Wi</div>
  <div class="line column">Wi</div>
  <div class="column" id="units" style="height:5ch;width:5ch;font-size:20px">00000</div>
  <table><tr><td></td><td></td></tr><tr><td></td><td></td></tr></table>
  <div style="position:relative; margin:40px; writing-mode:sideways-lr"><div id="pop" popover></div></div>`);
  const result = await page.evaluate(() => {
    const rect = el => el.getBoundingClientRect();
    const lines = [...document.querySelectorAll('.line')].map(el => {
      const row = [0,1].map(i => {
        const range = document.createRange();
        range.setStart(el.firstChild,i);
        range.setEnd(el.firstChild,i+1);
        return rect(range);
      });
      return [row[0].top > row[1].top, row[0].height === row[1].height];
    });
    const [a,b,c] = [...document.querySelectorAll('td')].map(rect);
    const units = document.querySelector('#units');
    const zeros = document.createRange();
    zeros.selectNodeContents(units);
    const ch = rect(units).width === rect(zeros).height && rect(units).height === rect(zeros).height;
    units.style.textOrientation = 'sideways';
    const shorter = rect(units).height < 100;
    const abs = rect(document.querySelector('#floatBox b'));
    const pop = document.querySelector('#pop');
    pop.showPopover();
    const first = rect(pop);
    document.documentElement.style.writingMode = 'sideways-lr';
    const box = rect(pop);
    return {lines, ch, shorter, table:[b.left-a.left,b.top-a.top,c.left-a.left,c.top-a.top],
      abs:[abs.left,abs.top],popover:[first.left,first.top,box.left,innerHeight-box.bottom]};
  });
  assert.deepEqual(result, {lines:[[true,false],[false,false],[false,true]],ch:true,shorter:true,table:[0,-16,28,0],
    abs:[130,20],popover:[0,0,0,0]});
};

T.wasmJsApi = fixture => wasmJsApi(fixture, base);
T.wasmModules = async ({page}) => {
  const values = await page.evaluate(async () => {
    const W = WebAssembly;
    // One exported function, one mutable global and one custom section.
    const build = (body, mark) => {
      const section = (id, data) => [id, data.length, ...data];
      const code = [0, ...body, 0x0b];
      return new Uint8Array([0,97,115,109,1,0,0,0,
        ...section(1, [1,0x60,0,1,0x7f]), ...section(3, [1,0]),
        ...section(6, [1,0x7f,1,0x41,0,0x0b]), ...section(7, [1,1,102,0,0]),
        ...section(10, [1,code.length,...code]), ...section(0, [1,120,mark])]);
    };
    const source = build([0x23,0,0x41,1,0x6a,0x24,0,0x23,0], 7);
    const valid = [W.validate(source)];
    const original = new W.Module(source);
    const a = new W.Instance(original).exports;
    const runs = [a.f()];
    for (let i=0; i<10; i++) {
      const copy = source.slice();
      copy[copy.length - 4] = 9;
      if (W.validate(copy)) throw new Error('incomplete custom section');
      try { new W.Module(copy); throw new Error('invalid module accepted'); }
      catch (e) { if (!(e instanceof W.CompileError)) throw e; }
      copy[copy.length - 4] = 3;
      copy[copy.length - 1] = i;
      if (!W.validate(copy)) throw new Error('input mutation ignored');
    }
    const duplicate = await W.compile(source);
    source[source.length-1] = 8;
    const changed = new W.Module(source);
    const b = new W.Instance(duplicate).exports;
    runs.push(a.f(), b.f(), a.f(), b.f());
    const marks = [original, duplicate, changed].map(m => new Uint8Array(W.Module.customSections(m, 'x')[0])[0]);
    // Validation and compilation can take different paths. Both must
    // restart with a concrete stack on entry to a nested block, and
    // br_if leaves its target's result on the fall-through stack.
    for (const body of [
      [0,2,0x40,0x45,0x1a,0x0b],
      [2,0x40,0,0x41,0,0x0d,1,0x0b,0x41,0],
      [2,0x40,0,0x41,0,0x0d,1,0x1a,0x0b,0x41,0]
    ]) {
      const bytes = build(body, 0);
      valid.push(W.validate(bytes));
      try { new W.Module(bytes); valid.push(true); }
      catch (e) { if (!(e instanceof W.CompileError)) throw e; valid.push(false); }
    }
    return [original !== duplicate, runs, marks, valid];
  });
  assert.deepEqual(values, [true,[1,2,1,3,2],[7,7,8],[true,false,false,false,false,true,true]]);
};
T.wasmValidation = async ({page}) => {
  const values = await page.evaluate(() => {
    const section = (id, bytes) => [id, bytes.length, ...bytes];
    // Data sections follow the code, while the declared count precedes it.
    const build = (type, op, count, data) => new Uint8Array([
      0,97,115,109,1,0,0,0, ...section(1, [1,0x60,0,1,type]),
      ...section(3, [1,0]), ...section(12, [count]),
      ...section(10, [1,4,0,op,11,0x0b]), ...section(11, data),
    ]);
    const results = [];
    for (const [type,op,count,data] of [
      [0x7f,0x41,1,[1,1,1,7]], [0x7f,0x41,1,[0]],
      [0x7f,0x41,1,[1,1,1,8]], [0x7e,0x41,1,[1,1,1,8]],
      [0x7e,0x42,1,[1,1,1,8]], [0x7e,0x42,0,[1,1,1,8]],
      [0x7e,0x42,0,[0]], [0x7e,0x41,0,[0]],
    ]) {
      const bytes = build(type, op, count, data);
      results.push(WebAssembly.validate(bytes));
    }
    // Equal bodies can share instructions. Their references and function
    // names remain distinct, and the second signature still matters.
    const buildPair = t => new Uint8Array([
      0,97,115,109,1,0,0,0, ...section(1, [2,0x60,0,1,0x7f,0x60,0,1,0x7e]),
      ...section(3, [2,0,t]), ...section(7, [2,1,97,0,0,1,98,0,1]),
      ...section(10, [2,4,0,0x41,7,0x0b,4,0,0x41,7,0x0b]),
    ]);
    const {a,b} = new WebAssembly.Instance(new WebAssembly.Module(buildPair(0))).exports;
    results.push(a !== b, a.name !== b.name, a(), b(), WebAssembly.validate(buildPair(1)));
    try { new WebAssembly.Module(buildPair(1)); results.push(false); }
    catch (e) { results.push(e instanceof WebAssembly.CompileError); }
    return results;
  });
  assert.deepEqual(values, [true,false,true,false,true,false,true,false, true,true,7,7,false,true]);
};

T.wasmCalls = async ({page}) => {
  const values = await page.evaluate(() => {
    const section = (id, data) => [id, data.length, ...data];
    const fn = body => [body.length + 1, ...body, 0x0b];
    // f(x) saves x, overwrites it with x+5 and carries -5*(x+5) across
    // calls. A large frame calls JS to grow memory, then a small function.
    const source = new Uint8Array([0,97,115,109,1,0,0,0,
      ...section(1, [1,0x60,1,0x7f,1,0x7f]),
      ...section(2, [1,1,101,1,103,0,0]), // import e.g
      ...section(3, [3,0,0,0]), ...section(5, [1,0,1]),
      ...section(7, [2,1,102,0,1,1,109,2,0]), // export f and memory m
      ...section(10, [3,
        ...fn([0,0x20,0,0x20,0,0x41,5,0x6a,0x22,0,0x6b,0x20,0,0x6c,
          0x41,1,0x10,2,0x6a,0x41,0x80,0x80,4,0x28,2,0,0x6a]),
        ...fn([1,0xf1,1,0x7f,0x20,0,0x10,0,0x10,3]), // 241 i32 locals
        ...fn([0,0x20,0,0x41,3,0x6c])])]);
    const module = new WebAssembly.Module(source);
    function instantiate(factor) {
      const { f, m } = new WebAssembly.Instance(module, {
        e: { g(n) {
          const old = m.grow(n);
          new DataView(m.buffer).setInt32(65536, factor * old, true);
          return old;
        }}
      }).exports;
      return { f, m };
    }
    // Sharing compiled code must preserve each instance's imports and memory.
    const { f, m } = instantiate(11);
    const other = instantiate(17);
    return [f(2), f(8), m.buffer.byteLength, other.f(2), other.m.buffer.byteLength,
      new DataView(m.buffer).getInt32(65536, true)];
  });
  assert.deepEqual(values, [-21, -37, 3 * 65536, -15, 2 * 65536, 22]);
};
T.wasmExceptions = async ({page}) => {
  const rows = await page.evaluate(async () => {
    const W = WebAssembly;
    const t = new W.Tag({parameters:['i32']}), u = new W.Tag({parameters:['i32']});
    const values = [null, new W.Exception(t, [42]), new W.Exception(u, [13]), {}];
    let value;
    const c = () => { if (!value) return 7; throw value; };
    // Import c: () -> i32 and two distinct tags carrying i32. Export f.
    const section = (id, bytes) => [id, bytes.length, ...bytes];
    const moduleBytes = body => {
      const code = [0, ...body, 0x0b];
      return new Uint8Array([0,97,115,109,1,0,0,0,
        ...section(1, [2,0x60,0,1,0x7f,0x60,1,0x7f,0]),
        ...section(2, [3,1,109,1,99,0,0,1,109,1,116,4,0,1,1,109,1,117,4,0,1]),
        ...section(3, [1,0]), ...section(7, [1,1,102,0,1]), ...section(10, [1,code.length,...code])]);
    };
    const start = [6,0x7f], call = [0x10,0], end = 0x0b;
    const catchT = [7,0], catchU = [7,1], catchAll = 0x19, rethrow = 9, drop = 0x1a;
    const results = [];
    for (const body of [
      [...start,...call,...catchU,0x41,4,0x6a,...catchT,0x41,3,0x6a,catchAll,0x41,17,end],
      [...start,...call,...catchT,drop,rethrow,0,end],
      [...start,...call,catchAll,rethrow,0,end],
      // The inner catch rethrows the outer exception after dropping its payload.
      [...start,...call,...catchT,drop,...start,0x41,2,8,1,...catchU,rethrow,1,end,end],
      // Delegate past one handler. Only the outer add should run.
      [...start,...start,...start,...call,0x18,1,...catchT,0x41,3,0x6a,end,...catchT,0x41,2,0x6a,end],
      [...start,0x12,0,...catchT,end], // tail call
      [2,0x7f,0x1f,0x7f,1,0,0,0,...call,end,end], // try_table
    ]) {
      const {instance} = await W.instantiate(moduleBytes(body), {m:{c,t,u}});
      const row = [];
      for (value of values) {
        try { row.push(instance.exports.f()); }
        catch (e) { if (e !== value) throw e; row.push('same'); }
      }
      results.push(row);
    }
    results.push([[rethrow,0], [...start,...call,catchAll,rethrow,1,end],
      [...start,...call,catchAll,0x41,1,...catchU,end],
      [...start,0x1f,0x7f,0,...call,end,...catchT,end]].map(body => W.validate(moduleBytes(body))));
    return results;
  });
  const unchanged = [7, 'same', 'same', 'same'];
  assert.deepEqual(rows, [[7,45,17,17], unchanged, unchanged, unchanged, [7,44,'same','same'],
    unchanged, [7,42,'same','same'], [false,false,false,false]]);
};
T.protocolValues = async ({page,context}) => {
  await page.goto(base + '/');
  const c = await context.newCDPSession(page);
  try {
    const evaluate = async expression => {
      const {result,exceptionDetails} = await c.send('Runtime.evaluate', {expression, returnByValue:true});
      assert.equal(exceptionDetails, undefined);
      return result.value;
    };
    const nested = n => `(() => { let o = 1; for (let i=0; i<${n}; i++) o = [o]; return o; })()`;
    const value = await evaluate(nested(297));
    assert.deepEqual(value.flat(Infinity), [1]);
    await assert.rejects(evaluate(nested(298)), /stack limit exceeded|reference chain is too long/i);
    assert.equal(await evaluate(`JSON.stringify(${nested(298)}).length`), 597);

    // Keep a resolver live while collecting a separate pending evaluation.
    const live = c.send('Runtime.evaluate', {
      expression:'new Promise(resolve => window.finishProbe = resolve)', awaitPromise:true, returnByValue:true,
    });
    // Chromium 159 can retain an unreachable promise after explicit GC.
    // Goose reports its collection as soon as both reactions disappear.
    const lost = real ? null : assert.rejects(c.send('Runtime.evaluate', {
      expression:'new Promise(() => {})', awaitPromise:true, returnByValue:true,
    }), /Promise was collected/);
    await c.send('HeapProfiler.collectGarbage');
    await evaluate('finishProbe(42); delete window.finishProbe');
    assert.equal((await live).result.value, 42);
    if (lost) await lost;

    const data = '({items:[1,2], label:"ok"})';
    const before = await evaluate(data);
    await evaluate('Array.prototype.toJSON = () => "page"; Array.prototype.map = Array.prototype.push = null');
    assert.equal(await evaluate('JSON.stringify([1,2])'), '"page"');
    assert.deepEqual(await evaluate(data), before);
    assert.deepEqual(await evaluate('[Array.prototype.map,Array.prototype.push]'), [null,null]);
  } finally { await c.detach(); }
};
T.customPreviews = async ({page,context}) => {
  const first = await context.newCDPSession(page), second = await context.newCDPSession(page);
  for (const client of [first,second]) await client.send('Runtime.enable');
  const enable = enabled => first.send('Runtime.setCustomObjectFormatterEnabled',{enabled});
  const evaluate = async (expression, options={}, client=first) => {
    const {result,exceptionDetails} = await client.send('Runtime.evaluate',{expression,objectGroup:'inspector',...options});
    assert.equal(exceptionDetails,undefined);
    return result;
  };
  const preview = {generatePreview:true};
  const subject = 'globalThis.fixture';
  const inspect = objectId => first.send('Runtime.callFunctionOn',{
    objectId,functionDeclaration:'function(){return this()}',returnByValue:true
  });
  const definition = `
    globalThis.calls = [];
    globalThis.devtoolsFormatters = [{
      header(value,config) {
        if (!value?.tag) return null;
        calls.push(value.tag);
        if (value.tag === 'err') throw new Error('bad header');
        return value.child ? ['span', {}, 'show', ['object', {object:value.child, config:{suffix:'!'}}]]
          : ['div', {}, value.tag+(config?.suffix || '')];
      },
      hasBody(value) { return !!value.child; },
      body(value) { calls.push('expand'); return ['div', {}, 'body', ['object',{object:value.child}]]; }
    }];
    globalThis.fixture = {tag:'parent',child:{tag:'nested'}};`;
  assert.equal((await evaluate(definition,preview)).customPreview,undefined);
  await enable(true);
  assert.equal((await evaluate(subject)).customPreview,undefined);
  assert.equal((await evaluate(subject,preview,second)).customPreview,undefined);
  assert.equal((await evaluate(subject,{...preview,returnByValue:true})).customPreview,undefined);
  const object = await evaluate(subject,preview);
  assert.equal(object.preview.properties[0].name,'tag');
  const header = JSON.parse(object.customPreview.header);
  assert.deepEqual(header.slice(0,3),['span',{},'show']);
  assert.deepEqual(JSON.parse(header[3][1].customPreview.header),['div',{},'nested!']);
  assert.deepEqual((await evaluate('calls',{returnByValue:true})).value,['parent','nested']);
  const getter = object.customPreview.bodyGetterId;
  const body = (await inspect(getter)).result.value;
  assert.deepEqual(body.slice(0,3),['div',{},'body']);
  assert.deepEqual(JSON.parse(body[3][1].customPreview.header),['div',{},'nested']);
  const props = await first.send('Runtime.getProperties',{objectId:object.objectId,ownProperties:true,...preview});
  assert.deepEqual(JSON.parse(props.result.find(p=>p.name==='child').value.customPreview.header),['div',{},'nested']);
  const promise = await evaluate('Promise.resolve(fixture.child)');
  const awaited = await first.send('Runtime.awaitPromise',{promiseObjectId:promise.objectId,...preview});
  assert.deepEqual(JSON.parse(awaited.result.customPreview.header),['div',{},'nested']);
  const asyncResult = await evaluate('Promise.resolve(fixture.child)',{awaitPromise:true,...preview});
  assert.deepEqual(JSON.parse(asyncResult.customPreview.header),['div',{},'nested']);
  const log = client => new Promise(resolve=>client.once('Runtime.consoleAPICalled',e=>resolve(e.args[0])));
  const a=log(first), b=log(second);
  await evaluate('console.log(fixture)');
  assert.ok((await a).customPreview.bodyGetterId);
  assert.equal((await b).customPreview,undefined);
  assert.equal((await evaluate('({tag:"err"})',preview)).customPreview,undefined);
  await first.send('Runtime.releaseObjectGroup',{objectGroup:'inspector'});
  await assert.rejects(inspect(getter));
  await enable(false);
  assert.equal((await evaluate(subject,preview)).customPreview,undefined);
};
T.strictWith = async ({page, context}) => {
  await page.goto(base + '/two');
  const client = await context.newCDPSession(page);
  try {
    await client.send('Runtime.enable');
    const expression = '"use strict"; ' + withBody;
    await page.evaluate(() => { globalThis.withCount = 0; });
    const count = () => page.evaluate(() => globalThis.withCount);
    const compiled = await client.send('Runtime.compileScript', {
      expression, sourceURL: 'strict-with.js', persistScript: true
    });
    const evaluated = await client.send('Runtime.evaluate', {expression});
    const strictCount = await count();
    // The very same body is strict as a module, with no directive.
    const moduleError = await page.evaluate(() =>
      import('/mod/strict-with.js').then(() => null, error => error.name));
    const moduleCount = await count();
    const sloppy = await client.send('Runtime.evaluate', {expression: withBody});
    const observed = {
      compileError: compiled.exceptionDetails?.exception?.className,
      scriptCreated: compiled.scriptId !== undefined,
      strictError: evaluated.exceptionDetails?.exception?.className,
      strictCount, moduleError, moduleCount,
      sloppyError: sloppy.exceptionDetails?.text ?? null, sloppyCount: await count(),
    };
    console.log('strictWith', JSON.stringify(observed));
    assert.deepEqual(observed, {
      compileError: 'SyntaxError', scriptCreated: false, strictError: 'SyntaxError',
      strictCount: 0, moduleError: 'SyntaxError', moduleCount: 0,
      sloppyError: null, sloppyCount: 8,
    });
  } finally {
    await client.detach();
  }
};
T.compiledScripts = async ({page, context}) => {
  const client = await context.newCDPSession(page);
  const other = await context.newCDPSession(page);
  const compile = (expression, persistScript = true) => client.send('Runtime.compileScript', {
    expression, sourceURL: 'fixture.js', persistScript
  });
  const run = script => client.send('Runtime.runScript', {...script, returnByValue: true, awaitPromise: true});
  const missing = /No script with given id/;
  await assert.rejects(compile('0'), /Runtime agent is not enabled/);
  await client.send('Runtime.enable');
  await other.send('Runtime.enable');
  assert.deepEqual(await compile('globalThis.saved = 1', false), {});
  const bad = await compile('const = ;');
  assert.equal(bad.exceptionDetails.exception.className, 'SyntaxError');
  assert.equal(bad.scriptId, undefined);
  const script = await compile('globalThis.saved = 42; Promise.resolve({n: saved})');
  assert.equal(typeof script.scriptId, 'string');
  assert.equal(await page.evaluate(() => typeof globalThis.saved), 'undefined');
  await assert.rejects(other.send('Runtime.runScript', script), missing);
  assert.deepEqual((await run(script)).result.value, {n: 42});
  await assert.rejects(run(script), missing);
  const throws = await compile('throw new Error("failed on purpose")');
  assert.match((await run(throws)).exceptionDetails.exception.description, /failed on purpose/);
  await assert.rejects(run(throws), missing);
  const {frameTree} = await client.send('Page.getFrameTree');
  const {executionContextId} = await client.send('Page.createIsolatedWorld', {
    frameId: frameTree.frame.id, worldName: 'compiled-test'
  });
  await assert.rejects(client.send('Runtime.compileScript', {
    expression: '1', sourceURL: 'missing.js', persistScript: true, executionContextId: executionContextId + 500
  }), /Cannot find context/);
  const isolated = await client.send('Runtime.compileScript', {
    expression: 'globalThis.isolatedValue = 15; isolatedValue + 2',
    sourceURL: 'world.js', persistScript: true, executionContextId
  });
  assert.equal((await run({...isolated, executionContextId})).result.value, 17);
  const {result} = await client.send('Runtime.evaluate', {
    contextId: executionContextId, expression: 'this === window && self === globalThis && window.isolatedValue === 15'
  });
  assert.equal(result.value, true);
  assert.equal(await page.evaluate(() => typeof globalThis.isolatedValue), 'undefined');
  // The same source can run in two worlds. Each closure must still see
  // its own global object, even when called after another compilation.
  const source = '(() => globalThis.isolatedValue ?? 42)()';
  const read = async (expression,contextId) => (await client.send('Runtime.evaluate',
    {expression,contextId,returnByValue:true})).result.value;
  assert.equal(await read(source,executionContextId),15);
  assert.equal(await read(source),42);
  // The same tagged literal must return its original array on another
  // call. A different program using that bytecode position must get a new one.
  const site = '(() => { const tag = a => a, f = () => tag`red`; const a = f(); const ok = a === f() && a !== window.lastSite; window.lastSite = a; return ok && a[0]; })()';
  assert.equal(await read(site),'red');
  await client.send('HeapProfiler.collectGarbage');
  assert.equal(await read(site.replace('red','tan')),'tan');
  const disabled = await compile('1');
  await client.send('Runtime.disable');
  await client.send('Runtime.enable');
  await assert.rejects(run(disabled), missing);
  const stale = await compile('1');
  await page.goto(base + '/two');
  await assert.rejects(run(stale), missing);
};
T.transferSize = async ({page, context}) => {
  await page.goto(base + '/two');
  const c = await context.newCDPSession(page);
  await c.send('Network.enable');
  let id, redirect, headers, decoded = 0;
  c.on('Network.requestWillBeSent', e => {
    if (e.request.url === base + '/transfer-redirect') id = e.requestId;
    if (e.requestId === id && e.redirectResponse) redirect = e.redirectResponse.encodedDataLength;
  });
  c.on('Network.responseReceived', e => {
    if (e.requestId === id) headers = e.response.encodedDataLength;
  });
  c.on('Network.dataReceived', e => {
    if (e.requestId === id) decoded += e.dataLength;
  });
  const finished = new Promise(resolve => c.on('Network.loadingFinished', e => {
    if (e.requestId === id) resolve(e.encodedDataLength);
  }));
  const response = page.waitForResponse(base + '/transfer-gzip');
  assert.equal(await page.evaluate(async () => (await fetch('/transfer-redirect')).text()), 'abc'.repeat(1700));
  const sizes = await (await response).request().sizes();
  const encoded = gzipSync('abc'.repeat(1700)).length;
  assert(redirect > 0);
  assert.equal(decoded, 5100);
  assert.equal(headers, sizes.responseHeadersSize);
  assert.equal(sizes.responseBodySize, encoded);
  assert.equal(await finished, headers + encoded);
  await c.detach();
};

T.responseBuffers = async ({page, context}) => {
  await page.goto(base + '/two');
  const get = path => page.evaluate(async path => (await fetch(path)).text(), path);
  const limited = await context.newCDPSession(page), other = await context.newCDPSession(page);
  await limited.send('Network.enable', {maxTotalBufferSize:100, maxResourceBufferSize:100});
  await other.send('Network.enable');
  const ids = [];
  limited.on('Network.responseReceived', e => { if (e.type === 'Fetch') ids.push(e.requestId); });
  const read = (client, i) => client.send('Network.getResponseBody', {requestId:ids[i]}).then(r => r.body);
  await get('/two?page=1');
  assert.equal(await read(limited, 0), PAGES['/two']);
  await get('/two?page=2');
  await assert.rejects(read(limited, 0), /evicted|No resource|No data/);
  assert.equal(await read(limited, 1), PAGES['/two']);
  assert.equal(await read(other, 0), PAGES['/two']);
  await get('/app');
  await assert.rejects(read(limited, 2), /evicted|No resource|No data/);
  assert.equal(await read(other, 2), PAGES['/app']);
  await limited.send('Network.disable');
  await limited.send('Network.enable');
  await assert.rejects(read(limited, 1), /evicted|No resource|No data/);
  await page.goto(base + '/two');
  await assert.rejects(read(other, 2), /evicted|No resource|No data/);
};
T.historyLimit = async ({ page, context }) => {
  const client = await context.newCDPSession(page);
  const check = async (count, first, last) => {
    const {entries, currentIndex} = await client.send('Page.getNavigationHistory');
    assert.equal(entries.length, count);
    assert.equal(currentIndex, count - 1);
    assert.equal(entries[0].url, first);
    assert.equal(entries.at(-1).url, last);
    assert.equal(await page.evaluate(() => history.length), count);
  };
  const doc = i => base + '/two?page=' + i;
  for (let i = 0; i < 53; ++i) await page.goto(doc(i));
  await check(50, doc(3), doc(52));
  await page.evaluate(() => {
    for (let i = 0; i < 53; ++i) history.pushState(i, '', '#' + i);
  });
  await check(50, doc(52) + '#3', doc(52) + '#52');
  await page.goBack();
  await page.goBack();
  assert.equal(await page.evaluate(() => history.state), 50);
  await page.goForward();
  assert.equal(await page.evaluate(() => history.state), 51);
  await page.goBack();
  await page.evaluate(() => history.pushState(99, '', '#branch'));
  await check(49, doc(52) + '#3', doc(52) + '#branch');
};
// The release deliberately has no file: loader. Exercise the same
// Playwright operations over fixture HTTP and check refusals separately.
T.localDocumentNavigation = async ({page}) => {
  const first = base + '/fixture.html';
  const frames = base + '/fixture-frames.html';
  await page.goto(first);
  assert.equal(page.url(), first);
  assert.equal(page.frames().length, 1);
  const response = await page.goto(frames);
  assert.equal(response.url(), frames);
  assert.equal(response.status(), 200);
  assert.equal(response.ok(), true);
  assert.equal(await response.text(), PAGES['/fixture-frames.html']);
  assert.deepEqual(page.frames().map(f => f.url()).sort(), [frames, first, base + '/two'].sort());

  const other = createServer((req, res) => {
    res.writeHead(200, {'Content-Type':'text/html'});
    res.end(PAGES['/fixture.html']);
  }).listen(0, '127.0.0.1');
  await new Promise(resolve => other.once('listening', resolve));
  try {
    const second = 'http://127.0.0.1:' + other.address().port + '/fixture.html';
    const arrival = url => page.waitForEvent('console', m => m.text() === url);
    await Promise.all([arrival(first), page.goto(first)]);
    await page.setContent(`<a href="${second}">Next</a>`);
    await Promise.all([arrival(second), page.click('a')]);
    assert.equal(page.url(), second);
    await Promise.all([arrival(first), page.goBack()]);
    assert.equal(await page.evaluate(() => location.href), first);
  } finally { other.close(); other.closeAllConnections(); }

  if (real) return;
  const before = await page.evaluate(() => history.length);
  const file = 'file:///goose-surf-fixture/fixture.html';
  const failed = page.waitForEvent('requestfailed', req => req.url() === file);
  await assert.rejects(page.goto(file), /net::ERR_UNKNOWN_URL_SCHEME/);
  assert.equal((await failed).failure().errorText, 'net::ERR_UNKNOWN_URL_SCHEME');
  assert.deepEqual(await page.evaluate(() => [location.href, history.length]), [first, before]);
  await page.setContent(`<iframe src="${file}"></iframe>`);
  assert.equal(page.mainFrame().childFrames()[0].url(), 'chrome-error://chromewebdata/');
  assert.equal((await page.goto(first)).status(), 200);
};
// Follow the bytes actually delivered on each hop. A CDP interception
// only on the first URL keeps Playwright from reapplying overrides later.
T.routedRedirects = async ({page,context}) => {
  const visits = [];
  let mode, origin, other;
  const serve = async (req,res) => {
    res.setHeader('Cache-Control','no-store');
    if (req.url === '/doc')
      return res.writeHead(200,{'Content-Type':'text/html','Set-Cookie':'step=one; Path=/'}).end('ok');
    if (!['/start','/middle','/end'].includes(req.url)) return res.writeHead(404).end();
    const parts = [];
    for await (const part of req) parts.push(part);
    const h = req.headers;
    visits.push([req.url,h.host,req.method,Buffer.concat(parts).toString('hex'),h['content-length'],
      h['content-type'],h.cookie,h.referer,h['x-route']]);
    if (req.url === '/start') return res.writeHead(mode === 'put302' ? 302 : 307, {
      Location:'/middle','Set-Cookie':'step=two; Path=/',
      ...(mode === 'policy' ? {'Referrer-Policy':'no-referrer'} : {}),
    }).end();
    if (req.url === '/middle')
      return res.writeHead(303,{Location:other+'/end','Set-Cookie':'step=three; Path=/'}).end();
    res.writeHead(200,{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Credentials':'true'}).end('done');
  };
  const servers = [createServer(serve),createServer(serve)];
  try {
    [origin,other] = await Promise.all(servers.map(s => new Promise(resolve =>
      s.listen(0,'127.0.0.1',() => resolve('http://127.0.0.1:'+s.address().port)))));
    const client = await context.newCDPSession(page);
    const a = new URL(origin).host, b = new URL(other).host;
    const doc = origin+'/doc', explicit = origin+'/chosen';
    const bytes = Buffer.from([0,127,128,255]);
    client.on('Fetch.requestPaused', ({requestId}) => {
      const headers = [{name:'X-Route',value:'once'},{name:'Content-Type',value:'text/plain'}];
      if (mode === 'policy' || mode === 'referrer') headers.push({name:'Referer',value:explicit});
      const replacement = mode.startsWith('put') ? {method:'PUT',postData:bytes.toString('base64')} : {};
      return client.send('Fetch.continueRequest', {requestId,...replacement,...(mode === 'pass' ? {} : {headers})});
    });
    for (mode of ['direct','pass','put307','put302','referrer','policy']) {
      if (mode === 'pass') await client.send('Fetch.enable',{patterns:[{urlPattern:origin+'/start'}]});
      await page.goto(doc);
      visits.length = 0;
      assert.equal(await page.evaluate(async () =>
        (await fetch('/start',{credentials:'include',method:'POST',body:'abc'})).text()), 'done');
      const put = mode.startsWith('put'), changed = !['direct','pass'].includes(mode);
      const upload = put ? ['PUT','007f80ff','4'] : ['POST','616263','3'];
      const type = 'text/plain;charset=UTF-8';
      const first = mode === 'referrer' || mode === 'policy' ? explicit : doc;
      assert.deepEqual(visits, [
        ['/start',a,...upload,changed?'text/plain':type,'step=one',first,changed?'once':undefined],
        ['/middle',a,...upload,type,'step=two',mode === 'policy'?undefined:first,undefined],
        ['/end',b,'GET','',undefined,undefined,'step=three',
          mode === 'policy'?undefined:mode === 'referrer'?explicit:origin+'/',undefined],
      ], mode);
    }
    await client.detach();
  } finally {
    for (const s of servers) s.close();
  }
};

T.uploadBytes = async ({page}) => {
  const payload = Buffer.from([0,13,10,128,255,1]);
  const wire = [], intercepted = [], events = [];
  const server = createServer(async (req,res) => {
    if (req.url === '/') return res.writeHead(200,{'Content-Type':'text/html'}).end('ok');
    if (!req.url.startsWith('/upload/')) return res.writeHead(404).end();
    const parts = [];
    for await (const part of req) parts.push(part);
    const bytes = Buffer.concat(parts);
    wire.push({url:req.url,type:req.headers['content-type'],bytes});
    res.writeHead(200,{'Content-Type':'application/octet-stream','X-Length':String(bytes.length)}).end(bytes);
  });
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  const root = 'http://127.0.0.1:'+server.address().port;
  try {
    await page.goto(root+'/');
    for (const event of ['request','response','requestfinished','requestfailed'])
      page.on(event, r => { if (r.url().startsWith(root+'/upload/')) events.push(event); });
    for (const kind of ['direct','routed','xhr','multipart']) {
      if (kind === 'routed') await page.route('**/upload/*', route => {
        intercepted.push(route.request().postDataBuffer());
        return route.continue();
      });
      const path = '/upload/'+kind;
      const finished = page.waitForEvent('requestfinished', r => r.url() === root+path);
      const result = await page.evaluate(async ({path,kind,data}) => {
        const bytes = new Uint8Array(data);
        if (kind === 'xhr') return new Promise((resolve,reject) => {
          const x = new XMLHttpRequest();
          x.open('POST',path);
          x.responseType = 'arraybuffer';
          x.onerror = () => reject(new Error('XHR failed'));
          x.onload = () => resolve([x.status,x.getResponseHeader('X-Length'),...new Uint8Array(x.response)]);
          x.send(bytes);
        });
        let body = bytes;
        if (kind === 'multipart') {
          body = new FormData();
          body.append('part',new Blob([bytes],{type:'application/octet-stream'}),'upload.bin');
        }
        const res = await fetch(path,{method:'POST',body});
        return [res.status,res.headers.get('X-Length'),...new Uint8Array(await res.arrayBuffer())];
      }, {path,kind,data:[...payload]});
      await finished;
      assert.deepEqual(events.splice(0),['request','response','requestfinished'],kind);
      assert.equal(wire.length,1);
      const {url,type,bytes} = wire.pop();
      assert.equal(url,path);
      if (kind === 'multipart') {
        const boundary = /^multipart\/form-data; boundary=(.+)$/.exec(type)[1];
        const prefix = '--'+boundary+'\r\nContent-Disposition: form-data; name="part"; filename="upload.bin"\r\nContent-Type: application/octet-stream\r\n\r\n';
        assert.deepEqual(bytes,Buffer.concat([Buffer.from(prefix),payload,Buffer.from('\r\n--'+boundary+'--\r\n')]));
      } else assert.deepEqual(bytes,payload);
      assert.deepEqual(result,[200,String(bytes.length),...bytes]);
      if (kind !== 'direct') assert.deepEqual(intercepted.shift(),bytes,kind);
    }
  } finally { server.close(); }
};

// Wait for the page to receive headers before aborting. The server
// holds the response open, so a connection closed early is observable.
T.abortTransfers = async ({page,context}) => {
  const transfers = [];
  const server = createServer((req,res) => {
    res.writeHead(200,{'Content-Type':'text/plain','Cache-Control':'max-age=3600',
      'X-Example':'private','Access-Control-Allow-Origin':'*'});
    const closed = new Promise(resolve => res.once('close',resolve));
    transfers.push({res,closed});
    res.write('Streaming text.\n'.repeat(128));
  });
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  const other = 'http://127.0.0.1:'+server.address().port;
  try {
    await page.goto(base+'/two');
    const client = await context.newCDPSession(page);
    await client.send('Network.enable');
    const ids = [];
    client.on('Network.responseReceived', e => {
      if (e.response.url.startsWith(other+'/')) ids.push(e.requestId);
    });
    const read = url => page.evaluate(async url => {
      window.transfer = new AbortController();
      const r = await fetch(url,{mode:'no-cors',signal:transfer.signal});
      return [r.type,r.status,r.url,[...r.headers],r.body === null,await r.text()];
    },url);
    const empty = ['opaque',0,'',[],true,''];
    const failed = page.waitForEvent('requestfailed', r => r.url() === other+'/fetch');
    assert.deepEqual(await read(other+'/fetch'),empty);
    assert.equal(transfers.length,1);
    assert.equal(transfers[0].res.destroyed,false);
    await page.evaluate(() => transfer.abort());
    await Promise.all([failed,transfers[0].closed]);
    const xhrFailed = page.waitForEvent('requestfailed', r => r.url() === other+'/xhr');
    await page.evaluate(url => new Promise(resolve => {
      const x = window.xhr = new XMLHttpRequest();
      window.events = [];
      x.open('GET',url);
      x.onreadystatechange = () => { if (x.readyState === 2) resolve(); };
      for (const name of ['abort','load','error','loadend'])
        x.addEventListener(name,() => events.push([name,x.readyState,x.status]));
      x.send();
    }),other+'/xhr');
    assert.equal(transfers.length,2);
    assert.equal(transfers[1].res.destroyed,false);
    assert.deepEqual(await page.evaluate(() => {
      xhr.abort();
      return [events,xhr.readyState];
    }),[[['abort',4,0],['loadend',4,0]],0]);
    await Promise.all([xhrFailed,transfers[1].closed]);

    // A completed opaque stream must not leave a partial or empty
    // representation for the next fetch or a CDP body reader.
    for (let n=0; n<2; n++) {
      const done = page.waitForEvent('requestfinished', r => r.url() === other+'/complete');
      assert.deepEqual(await read(other+'/complete'),empty);
      // Chromium caches a full response. Goose discards the body of
      // this unclassified text stream, so the repeat must hit the wire.
      assert.equal(transfers.length,real ? 3 : 3+n);
      if (transfers[2+n]) transfers[2+n].res.end('last chunk');
      await done;
      if (transfers[2+n]) await transfers[2+n].closed;
      if (!real) await assert.rejects(client.send('Network.getResponseBody',{requestId:ids.at(-1)}),/No resource/);
    }
    assert.equal(ids.length,4);
    await client.detach();
  } finally {
    server.close();
    server.closeAllConnections();
  }
};

// The Chromium fixture skips the 204 and interrupted-fetch cases. Check
// the status, body and exactly one terminal event per request directly.
T.requestCompletion = async ({page}) => {
  let started;
  const waiting = new Promise(resolve => { started = resolve; });
  const server = createServer((req,res) => {
    res.setHeader('Cache-Control','no-store');
    if (req.url === '/empty') return res.writeHead(204,'No Content').end();
    if (req.url === '/redirect') return res.writeHead(302,{Location:'/final'}).end();
    if (req.url === '/pending') return started(res);
    res.writeHead(200,'Complete',{'Content-Type':'text/plain'}).end('ok');
  });
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  const root = 'http://127.0.0.1:' + server.address().port;
  const events = new Map();
  for (const event of ['requestfailed','requestfinished']) page.on(event, req => {
    const list = events.get(req.url()) ?? [];
    list.push(event);
    events.set(req.url(),list);
  });
  try {
    await page.goto(root + '/start');
    const read = path => page.evaluate(async path => {
      const r = await fetch(path);
      return [r.status,r.statusText,await r.text()];
    },path);
    assert.deepEqual(await read('/empty'), [204,'No Content','']);
    assert.deepEqual(await read('/redirect'), [200,'Complete','ok']);

    const request = page.waitForRequest(root + '/pending');
    await page.evaluate(() => { fetch('/pending').catch(() => {}); });
    const res = await waiting;
    const response = (await request).response();
    await page.goto(root + '/replacement');
    res.end('too late');
    assert.equal(await response,null);

    await new Promise(resolve => {
      server.close(resolve);
      server.closeAllConnections();
    });
    await assert.rejects(page.goto(root + '/refused'), /ERR_CONNECTION_REFUSED/);
    if (!real) {
      const url = 'file:///goose-surf-fixture/unsupported';
      await assert.rejects(page.goto(url), /ERR_UNKNOWN_URL_SCHEME/);
      assert.deepEqual(events.get(url),['requestfailed']);
    }
    for (const path of ['/empty','/redirect','/final'])
      assert.deepEqual(events.get(root + path),['requestfinished'],path);
    for (const path of ['/pending','/refused'])
      assert.deepEqual(events.get(root + path),['requestfailed'],path);
  } finally { server.close(); server.closeAllConnections(); }
};
T.badNavigation = async ({ page }) => {
  await assert.rejects(page.goto('http://127.0.0.1:1/'), /ERR_(CONNECTION_REFUSED|UNSAFE_PORT|FAILED)/);
  if (real) await page.waitForURL('chrome-error://**');
  await page.goto(base + '/two');
  assert.equal(await page.title(), 'Two');
};
T.locators = async ({ page }) => {
  await page.goto(base + '/app');
  assert.equal(await page.getByRole('listitem').count(), 3);
  assert.deepEqual(await page.getByRole('listitem').allTextContents(), ['Alpha', 'Beta', 'Gamma']);
  assert.equal(await page.getByText('Beta').count(), 1);
  assert.ok(await page.getByAltText('Logo').isVisible());
  assert.ok(await page.getByTitle('Search title').isVisible());
  assert.ok(await page.getByPlaceholder('Search').isEditable());
  assert.ok(await page.getByTestId('box').isVisible());
  assert.ok(await page.getByRole('button', { name: 'Disabled' }).isDisabled());
  assert.equal(await page.locator('li', { hasText: 'amm' }).innerText(), 'Gamma');
  assert.equal(await page.locator('li').nth(1).textContent(), 'Beta');
  assert.equal(await page.locator('xpath=//td[2]').innerText(), '1');
  assert.equal(await page.locator('p:has(b)').innerText(), 'Text with bold inside');
  assert.equal(await page.getByRole('navigation', { name: 'Main' }).getByRole('link').getAttribute('href'), '/two');
  assert.equal(await page.getByRole('row').filter({ has: page.getByRole('cell', { name: 'a' }) }).count(), 1);
  assert.equal(await page.locator('text=/^Al/').textContent(), 'Alpha');
  assert.ok(await page.locator('#more').isHidden());
  await page.getByText('More').click();
  assert.ok(await page.locator('#more').isVisible());
};
T.isolatedNodeProperties = async ({ page, context }) => {
  await page.setContent('<button>Run</button>');
  await page.evaluate(() => {
    document.pageOnly = 1;
    document.querySelector('button').label = 'page';
  });
  const c = await context.newCDPSession(page);
  const {frameTree} = await c.send('Page.getFrameTree');
  const {executionContextId: contextId} = await c.send('Page.createIsolatedWorld', {
    frameId: frameTree.frame.id, worldName: 'node-properties'
  });
  const run = async expression => {
    const {result, exceptionDetails} = await c.send('Runtime.evaluate', {contextId, expression, returnByValue:true});
    assert.equal(exceptionDetails, undefined, exceptionDetails?.exception?.description);
    return result.value;
  };
  assert.deepEqual(await run(`(() => {
    const b = document.querySelector('button');
    b.id = 'shared';
    Object.defineProperty(b, 'label', {get() { return this.id; }, configurable:true});
    document.close = () => 'isolated';
    return ['pageOnly' in document, Object.keys(document).includes('pageOnly'), b.label,
            Object.hasOwn(document, 'close'), Object.keys(document).includes('close')];
  })()`), [false, false, 'shared', true, true]);
  assert.deepEqual(await page.evaluate(() => [
    document.pageOnly, document.getElementById('shared').label, Object.hasOwn(document, 'close')
  ]), [1, 'page', false]);
  await c.send('HeapProfiler.collectGarbage');
  assert.deepEqual(await run(`(() => {
    const b = document.getElementById('shared');
    const closed = document.close();
    delete b.label;
    delete document.close;
    return [closed, 'label' in b, document.close === Document.prototype.close];
  })()`), ['isolated', false, true]);
  assert.equal(await page.evaluate(() => document.getElementById('shared').label), 'page');
  await c.detach();
};
T.trialActions = async ({ page }) => {
  // Keep the first window listener in the client's isolated world. A page
  // listener on window used to mask a lost capture listener in that world.
  await page.setContent(`<button>Run</button><input type=checkbox><script>
    window.events = [];
    for (const type of ['click', 'dblclick', 'input', 'change'])
      document.addEventListener(type, e => events.push(e.type));
  </script>`);
  const button = page.locator('button'), box = page.locator('input');
  const events = () => page.evaluate(() => window.events);
  await button.click({ trial: true });
  await button.dblclick({ trial: true });
  await box.check({ trial: true });
  assert.equal(await box.isChecked(), false);
  assert.deepEqual(await events(), []);

  await box.check();
  await box.uncheck({ trial: true });
  assert.equal(await box.isChecked(), true);
  assert.deepEqual(await events(), ['click', 'input', 'change']);
  await box.uncheck();
  await button.click();
  assert.deepEqual(await events(), ['click', 'input', 'change', 'click', 'input', 'change', 'click']);

  // A same-origin child builds its isolated global from a saved window.
  await page.setContent('<iframe srcdoc="<input type=checkbox>"></iframe>');
  const child = page.frameLocator('iframe').locator('input');
  await child.check({ trial: true });
  assert.equal(await child.isChecked(), false);
  await child.check();
  assert.equal(await child.isChecked(), true);
};
T.clicks = async ({ page }) => {
  await page.goto(base + '/app');
  await page.click('#count');
  await page.dblclick('#count');
  assert.equal(await page.textContent('#count'), '3');
  await page.click('#late');
  await page.waitForSelector('#arrived');
  await page.hover('#menu');
  assert.ok(await page.isVisible('#tip'));
  await page.mouse.move(700, 500);
  assert.ok(!(await page.isVisible('#tip')));
  const b = await page.locator('.box').boundingBox();
  assert.equal(b.width, 120);
  assert.equal(b.height, 80);
  await page.click('#open');
  assert.ok(await page.locator('#dlg').isVisible());
  await page.getByRole('button', { name: 'Close' }).click();
  assert.ok(await page.locator('#dlg').isHidden());
};
T.userValidity = async ({page}) => {
  await page.setContent(`<style>form:has(:user-invalid) #error{display:block}
    #error{display:none}</style><form onsubmit="return false">
    <input required id=mail type=email>
    <input required id=file type=file>
    <input required id=box type=checkbox>
    <input required name=group type=radio><input id=peer name=group type=radio>
    <button>submit</button><span id=error>Error</span></form>`);
  const states=()=>page.evaluate(()=>Array.from(document.querySelectorAll('input'),n=>
    [':invalid',':user-valid',':user-invalid'].map((s,i)=>n.matches(s)?'iVI'[i]:'').join('') || '-'));
  assert.deepEqual(await states(),['i','i','i','i','i']);
  await page.evaluate(()=>{ document.forms[0].reportValidity(); box.click(); });
  assert.deepEqual(await states(),['i','i','-','i','i']);
  await page.locator('#mail').press('a');
  assert.equal(await page.locator('#error').isVisible(),false);
  await page.locator('#mail').blur();
  assert.equal(await page.locator('#error').isVisible(),true);
  await page.evaluate(()=>{ mail.value='a@b.c'; });
  await page.locator('#peer').click();
  assert.deepEqual(await states(),['V','i','-','-','V']);
  assert.equal(await page.locator('#error').isVisible(),false);
  await page.locator('button').click();
  assert.deepEqual(await states(),['V','iI','V','V','V']);
  assert.equal(await page.locator('#error').isVisible(),true);
  await page.evaluate(()=>document.forms[0].reset());
  assert.deepEqual(await states(),['i','i','i','i','i']);
  assert.equal(await page.locator('#error').isVisible(),false);
};

T.forms = async ({ page }) => {
  await page.goto(base + '/form');
  await page.getByLabel('Name').fill('Ada L & co');
  await page.getByLabel('Name').press('End');
  await page.keyboard.type('!');
  await page.getByLabel('Age').fill('42');
  await page.getByLabel('Agree').check();
  assert.ok(await page.locator('#ok').isChecked());
  await page.locator('#rb').check();
  assert.ok(!(await page.locator('#ra').isChecked()));
  assert.deepEqual(await page.selectOption('#s', { label: 'Three' }), ['3']);
  await page.getByPlaceholder('Say something').fill('line one\nline two');
  assert.equal(await page.inputValue('textarea'), 'line one\nline two');
  await page.getByRole('button', { name: 'Send' }).click();
  await page.waitForURL('**/echo');
  assert.equal(await page.textContent('#o'), 'POST application/x-www-form-urlencoded\nname=Ada+L+%26+co%21&age=42&ok=on&r=b&s=3&t=line+one%0D%0Aline+two');
};
T.keyboard = async ({ page }) => {
  await page.setContent('<input id=i value="hello world"><textarea id=t></textarea><script>window.k=[];addEventListener("keydown",e=>k.push(e.key+(e.ctrlKey?"^":"")))</script>');
  await page.focus('#i');
  await page.keyboard.press('End');
  await page.keyboard.press('Control+Backspace');
  assert.equal(await page.inputValue('#i'), 'hello ');
  await page.keyboard.press('Shift+Home');
  await page.keyboard.type('Bye');
  assert.equal(await page.inputValue('#i'), 'Bye');
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Delete');
  assert.equal(await page.inputValue('#i'), '');
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement.id), 't');
  await page.keyboard.insertText('né');
  await page.keyboard.press('Enter');
  await page.keyboard.type('x');
  assert.equal(await page.inputValue('#t'), 'né\nx');
  assert.ok((await page.evaluate(() => k)).includes('a^'));
};
T.dialogs = async ({ page }) => {
  await page.goto(base + '/');
  const seen = [];
  page.on('dialog', d => { seen.push(d.type() + ':' + d.message()); return d.type() === 'prompt' ? d.accept('typed') : d.type() === 'confirm' ? d.dismiss() : d.accept(); });
  assert.deepEqual(await page.evaluate(() => [alert('a'), confirm('b'), prompt('c', 'd')]), [undefined, false, 'typed']);
  assert.deepEqual(seen, ['alert:a', 'confirm:b', 'prompt:c']);
};
T.evaluate = async ({ page }) => {
  await page.goto(base + '/app');
  assert.equal(await page.evaluate(([a, b]) => a + b, [2, 3]), 5);
  assert.deepEqual(await page.evaluate(() => ({ d: new Date(0), n: null, u: undefined, a: [1, NaN, -0, Infinity], r: /x/gi })), { d: new Date(0), n: null, u: undefined, a: [1, NaN, -0, Infinity], r: /x/gi });
  assert.equal(await page.evaluate(async () => { await new Promise(f => setTimeout(f, 20)); return 'later'; }), 'later');
  await assert.rejects(page.evaluate(() => { throw new TypeError('boom'); }), /TypeError: boom/);
  const h = await page.evaluateHandle(() => document.querySelector('ul'));
  assert.equal(await h.evaluate(e => e.children.length), 3);
  assert.equal(await (await h.$('li')).textContent(), 'Alpha');
  assert.deepEqual(await page.$$eval('li', l => l.map(e => e.textContent)), ['Alpha', 'Beta', 'Gamma']);
  await page.exposeFunction('twice', x => x * 2);
  assert.equal(await page.evaluate(() => twice(21)), 42);
  await page.waitForFunction(() => new Promise(f => setTimeout(() => f(true), 50)));
};
T.observables = async ({page}) => {
  await page.setContent('<!doctype html><button>next</button>');
  const result = await page.evaluate(async () => {
    const button = document.querySelector('button'), events = [];
    let runs = 0;
    const clicks = new Observable(s => {
      const id = ++runs;
      s.addTeardown(() => events.push('close' + id));
      button.when('click').subscribe(() => s.next(id), {signal:s.signal});
    });
    const ac = new AbortController();
    clicks.subscribe(x => events.push('a' + x), {signal:ac.signal});
    const pair = clicks.take(2).map((x, i) => x + i).toArray();
    button.click();
    ac.abort();
    button.click();
    const next = clicks.first();
    button.click();
    button.click();
    const seen = await pair, third = await next;

    // Error reporting dispatches an event inside a promise reaction. Its
    // remaining listeners run before the next reaction in the same queue.
    const order = [];
    addEventListener('error', e => { e.preventDefault(); order.push(e.error); }, {once:true});
    addEventListener('error', () => order.push('second'), {once:true});
    const rejection = Promise.reject('source');
    Observable.from(rejection).subscribe();
    await rejection.catch(() => order.push('catch'));
    return {runs, events, seen, third, order};
  });
  assert.deepEqual(result, {runs:2, events:['a1','close1','close2'], seen:[1,2], third:2,
    order:['source','second','catch']});
};
T.nestedActivation = nestedActivation;
T.nestedEventGlobals = nestedEventGlobals;
T.eventTimeAndHandlers = eventTimeAndHandlers;
T.shadowEventActivation = fixture => shadowEventActivation(fixture,real);
T.events = async ({ page }) => {
  const logs = [], errors = [];
  page.on('console', m => logs.push(m.type() + ':' + m.text()));
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(base + '/');
  await page.evaluate(() => { console.log('hi', 1, { a: 2 }); console.error('bad'); setTimeout(() => { throw new Error('oops'); }, 0); Promise.reject(new Error('rejected')); });
  await page.waitForTimeout(100);
  assert.deepEqual(logs, ['log:hi 1 {a: 2}', 'error:bad']);
  assert.deepEqual(errors.sort(), ['oops', 'rejected']);
};
T.websocket = async ({ page }) => {
  await page.goto(base + '/');
  const reply = await page.evaluate(() => new Promise((resolve, reject) => {
    const ws = new WebSocket(location.href.replace(/^http/, 'ws'));
    ws.onopen = () => ws.send('hello 世界');
    ws.onerror = () => reject(new Error('WebSocket failed'));
    ws.onmessage = e => { resolve(e.data); ws.close(); };
  }));
  assert.equal(reply, 'hello 世界!');
};
// The WPT port controls require a PAC proxy. Exercise a real local echo
// and a prohibited destination in both globals with no proxy installed.
T.socketPorts = async ({page}) => {
  await page.goto(base);
  const check = async ({origin, blockedPort}) => {
    const target = new URL('https://bücher.example/?a=1&b=%C2x&a=+');
    const text = await (await fetch(origin + '/timed.css')).text();
    const ws = origin.replace(/^http/, 'ws');
    const echo = await new Promise((resolve, reject) => {
      const sock = new WebSocket(ws);
      sock.onopen = () => sock.send('世界');
      sock.onmessage = e => { resolve(e.data); sock.close(); };
      sock.onerror = () => reject(new Error('echo failed'));
    });
    const port = new URL(ws);
    port.port = blockedPort;
    const blocked = await new Promise(resolve => {
      const events = [];
      const sock = new WebSocket(port);
      sock.onopen = () => { events.push('open'); sock.close(); };
      sock.onerror = () => events.push('error');
      sock.onclose = e => resolve([...events, e.code, e.wasClean]);
    });
    const http = new URL(origin);
    http.port = blockedPort;
    const error = await fetch(http).then(() => 'success', e => e.name);
    return [target.href, [...target.searchParams], text, echo, blocked, error];
  };
  const expected = ['https://xn--bcher-kva.example/?a=1&b=%C2x&a=+',
    [['a','1'],['b','\uFFFDx'],['a',' ']], 'body{color:navy}', '世界!', ['error',1006,false], 'TypeError'];
  // A refused connection could give the same JS error. Listen on an
  // unsafe port and count TCP connections as an independent check.
  let connections = 0;
  const sink = createServer();
  sink.on('connection', socket => { ++connections; socket.destroy(); });
  try {
    for (const port of [6667, 6668, 6669, 10080]) {
      try {
        await new Promise((resolve, reject) => {
          sink.once('error', reject);
          sink.listen(port, '127.0.0.1', resolve);
        });
        break;
      } catch (e) { if (e.code !== 'EADDRINUSE') throw e; }
    }
    assert.ok(sink.listening, 'Need one free loopback port for the blocked-port check');
    for (const blockedPort of ['0', String(sink.address().port)]) {
      const options = {origin:base, blockedPort};
      assert.deepEqual(await page.evaluate(check, options), expected);
      const source = `(${check})(${JSON.stringify(options)}).then(postMessage, e => postMessage(String(e)))`;
      assert.deepEqual(await page.evaluate(source => new Promise((resolve, reject) => {
        const url = URL.createObjectURL(new Blob([source], {type:'text/javascript'}));
        const worker = new Worker(url);
        worker.onerror = e => reject(new Error(e.message));
        worker.onmessage = e => { worker.terminate(); URL.revokeObjectURL(url); resolve(e.data); };
      }), source), expected);
    }
    assert.equal(connections, 0);
  } finally { sink.close(); }
};
T.uploadStream = async ({ page }) => {
  await page.goto(base);
  const state = await page.evaluate(async () => {
    const url = 'data:text/plain,ready';
    const options = () => ({ method: 'POST', duplex: 'half', body: new ReadableStream() });
    const direct = options();
    const text = await (await fetch(url, direct)).text();
    const request = new Request(url, options());
    const fromRequest = await (await fetch(request)).text();
    const ac = new AbortController();
    const reason = { stop: true };
    let cancelled;
    const body = new ReadableStream({ cancel(r) { cancelled = r; } });
    const pending = fetch('/upload', { method: 'POST', duplex: 'half', body, signal: ac.signal });
    ac.abort(reason);
    const rejected = await pending.catch(e => e);
    return [text, direct.body.locked, fromRequest, request.bodyUsed, rejected === reason, cancelled === reason];
  });
  assert.deepEqual(state, ['ready', false, 'ready', true, true, true]);
};
T.httpStream = async ({ page }) => {
  await page.goto(base);
  // The server can finish only once the page has received the first bytes.
  const bytes = await page.evaluate(async () => {
    const reader = (await fetch('/pieces')).body.getReader();
    const out = [];
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return out;
      out.push(...value);
      if (out.length === 3) await fetch('/finish');
    }
  });
  assert.deepEqual(bytes, [0, 128, 255, 1, 2, 3]);
  // Cancel while the server is waiting for the second request.
  await page.evaluate(async () => {
    const reader = (await fetch('/pieces')).body.getReader();
    await reader.read();
    await reader.cancel();
  });
  const deadline = Date.now() + 2000;
  while (streamResponse && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 10));
  assert.ok(!streamResponse, 'cancel should close the unfinished HTTP response');
};
T.brotli = async ({ page }) => {
  await page.goto(base);
  assert.equal(await page.evaluate(async () => (await fetch('/brotli')).text()), 'Brotli ✓');
};
T.intlRanges = async ({page}) => {
  const values = () => {
    const nf = new Intl.NumberFormat('en-US', {style:'currency',currency:'USD'});
    const de = new Intl.NumberFormat('de-DE', {style:'percent',maximumFractionDigits:1});
    const dates = new Intl.DateTimeFormat('en-US', {year:'numeric', month:'short', day:'numeric', timeZone:'UTC'});
    const a = Date.UTC(2025,0,1), b = Date.UTC(2025,0,3);
    const rel = new Intl.RelativeTimeFormat('en-US', {numeric:'auto'});
    const err = fn => { try { fn(); } catch (e) { return e.name; } };
    return [nf.formatRange(2,8), nf.formatRangeToParts(1234.5, 6543), nf.formatRangeToParts(3,3),
      de.formatRange(0.125,0.667), dates.formatRange(a,b), dates.formatRangeToParts(a,b),
      dates.formatRangeToParts(a,a), new Intl.PluralRules('en').selectRange(1,2),
      rel.format(-1,'day'), rel.formatToParts(-2.5,'hours'), rel.formatToParts(1,'week'),
      new Intl.RelativeTimeFormat('de').format(2,'month'),
      err(() => rel.format(1,'decade')), err(() => rel.format(Infinity,'day')),
      err(() => nf.formatRange(NaN,1))];
  };
  // Some ICU versions use thin spaces around the date interval separator.
  const normalize = v => JSON.stringify(v).replace(/\u2009/g, ' ');
  assert.deepEqual(JSON.parse(normalize(await page.evaluate(values))), JSON.parse(normalize(values())));
};
T.dateFormats = async ({page}) => {
  const values = () => {
    const t = Date.UTC(2024, 0, 1, 2, 35, 6, 789);
    const old = Date.UTC(1388, 1, 29, 22);
    const output = (locale, options, start, end) => {
      const dt = new Intl.DateTimeFormat(locale, options);
      return [dt.resolvedOptions(), dt.format(start), dt.formatToParts(start),
        dt.formatRange(start, end), dt.formatRangeToParts(start, end)];
    };
    const seen = [];
    const settings = Object.create({timeZone:'UTC', year:'numeric'});
    Object.defineProperties(settings, {
      fractionalSecondDigits:{get(){ seen.push('fraction'); return 3; }},
      second:{get(){ seen.push('second'); return 'numeric'; }},
      dayPeriod:{get(){ seen.push('period'); }},
      month:{get(){ seen.push('month'); return 'long'; }}
    });
    const error = fn => { try { fn(); } catch (e) { return e.name; } };
    const order = [];
    const when = {get year(){order.push('year');}, get timeZone(){order.push('zone'); return 'Invalid/Area';}};
    return [error(() => new Intl.DateTimeFormat('bad_locale', when)),
      error(() => new Intl.DateTimeFormat('en', when)), order,
      output('en-US', settings, t, t + 2000), seen,
      output('en-GB', {timeZone:'+0530', hour:'numeric',minute:'2-digit',
        second:'2-digit',fractionalSecondDigits:2,timeZoneName:'longOffset'}, t, t + 40000),
      output('en-US', {timeZone:'UTC',dateStyle:'full'}, old, old + 54321000),
      output('ja', {timeZone:'UTC',weekday:'long',year:'numeric',month:'long',day:'numeric'}, t, t + 5400000),
      output('de-DE', {timeZone:'America/New_York',timeStyle:'short',hourCycle:'h24'}, t, t + 9000000),
      error(() => new Intl.DateTimeFormat('en', {dateStyle:'full',day:'2-digit'})),
      error(() => new Intl.DateTimeFormat('en', {timeZone:'+25:00'})),
      error(() => new Intl.DateTimeFormat('en').format(8640000000000001)),
      error(() => new Date(t).toLocaleDateString('en', {timeStyle:'medium'}))];
  };
  const normalize = data => JSON.parse(JSON.stringify(data).replace(/[\u2009\u202f]/g, ' '));
  assert.deepEqual(normalize(await page.evaluate(values)), normalize(values()));
};
T.durationFields = async ({page}) => {
  const values = () => {
    const digital = new Intl.DurationFormat('en', {style:'digital', fractionalDigits:9});
    const fi = new Intl.DurationFormat('fi', {style:'digital'});
    const text = new Intl.DurationFormat('es', {style:'long'});
    const narrow = new Intl.DurationFormat('en', {hours:'numeric', hoursDisplay:'auto', minutesDisplay:'auto'});
    const negative = {days:-2, hours:-1, seconds:-2, milliseconds:-3, microseconds:-4, nanoseconds:-5};
    const order = [];
    const bag = Object.create({get seconds(){order.push('second'); return 3;}});
    Object.defineProperty(bag, 'minutes', {get(){order.push('minute'); return 2;}});
    const err = fn => { try { fn(); } catch (e) { return e.name; } };
    return [digital.resolvedOptions(), digital.format(negative), digital.formatToParts(negative),
      digital.format(bag), order, fi.formatToParts({hours:1, minutes:2, nanoseconds:3}),
      text.formatToParts({years:2, months:4, weeks:3}), narrow.format({hours:1, seconds:2}),
      err(() => digital.format({minutes:-1,seconds:1})), err(() => digital.format({hours:1.5})),
      err(() => digital.format({})), err(() => new Intl.DurationFormat('en', {hours:'numeric',seconds:'long'}))];
  };
  assert.deepEqual(await page.evaluate(values), values());
  assert.deepEqual(await page.evaluate(() => {
    const f = new Intl.DurationFormat('en', {style:'digital'});
    const compact = new Intl.DurationFormat('en', {style:'digital', hoursDisplay:'auto'});
    return [f.format('PT1.25H'), f.format('-PT1.000000001S'),
      compact.format({days:1, minutes:1, seconds:2}),
      f.format({seconds:10000000,nanoseconds:1})];
  }), ['1:15:00','-0:00:01.000000001','1 day, 01:02','0:00:10000000.000000001']);
};
T.localeCases = async ({page}) => {
  const values = () => {
    const seen = [];
    const options = Object.create({get type(){seen.push('type'); return 'region';}});
    Object.defineProperty(options, 'style', {get(){seen.push('style'); return 'short';}});
    const names = new Intl.DisplayNames('en', options);
    const times = new Intl.RelativeTimeFormat('pl');
    const words = new Intl.Segmenter('en', {granularity:'word'}).segment('abc def');
    const err = fn => { try { fn(); } catch (e) { return e.name; } };
    return [names.resolvedOptions(), seen, times.formatToParts(1000, 'second'),
      words.containing(5), err(() => words.containing(1n)),
      'i I İ ı'.toLocaleUpperCase('tr'), 'I\u0301'.toLocaleLowerCase('lt'),
      'ΟΣ'.toLocaleLowerCase('el'), 'a\0ß'.toLocaleUpperCase('de'),
      ('Straße'.repeat(165)).toLocaleUpperCase('de'),
      err(() => 'a'.toLocaleUpperCase(['bad_locale', 'en']))];
  };
  assert.deepEqual(await page.evaluate(values), values());
};
T.intlParts = async ({page}) => {
  const values = await page.evaluate(() => {
    const parts = list => list.map(p => [p.type, p.value]);
    const date = new Intl.DateTimeFormat('en-GB', {year:'numeric', month:'2-digit', day:'2-digit', timeZone:'UTC'});
    const money = new Intl.NumberFormat('en-US', {style:'currency',currency:'USD'});
    const list = new Intl.ListFormat('en-US', {type:'disjunction'});
    return [parts(money.formatToParts(-12345.6)), parts(date.formatToParts(Date.UTC(2026, 11, 5))),
      list.format(['red', 'green', 'blue']), parts(list.formatToParts(['日', '🌙'])), list.format([])];
  });
  assert.deepEqual(values, [
    [['minusSign','-'],['currency','$'],['integer','12'],['group',','],['integer','345'],['decimal','.'],['fraction','60']],
    [['day','05'],['literal','/'],['month','12'],['literal','/'],['year','2026']],
    'red, green, or blue', [['element','日'],['literal',' or '],['element','🌙']], ''
  ]);
};
T.intl = async ({ page }) => {
  await page.goto(base);
  const result = await page.evaluate(() => ({
    canonical: Intl.getCanonicalLocales(['en-us', 'DE-de', 'en-US']),
    number: new Intl.NumberFormat('de-DE', {minimumFractionDigits:2}).format(12345.6),
    currency: new Intl.NumberFormat('en-US', {style:'currency', currency:'USD'}).format(98.5),
    percent: new Intl.NumberFormat('en-US', {style:'percent'}).format(0.125),
    date: new Intl.DateTimeFormat('en-GB', {
      year:'numeric', month:'2-digit', day:'2-digit', timeZone:'UTC',
    }).format(Date.UTC(2026, 11, 5)),
    numeric: new Intl.Collator('en', {numeric:true}).compare('a2', 'a11') < 0,
    plurals: [1,2,5].map(x => new Intl.PluralRules('pl').select(x)),
    graphemes: [...new Intl.Segmenter('en').segment('a\u0301🎉b')].map(s => s.index),
  }));
  assert.deepEqual(result, {
    canonical:['en-US','de-DE'], number:'12.345,60', currency:'$98.50', percent:'13%',
    date:'05/12/2026', numeric:true, plurals:['one','few','many'], graphemes:[0,2,4],
  });
};
T.intlLocale = async ({page}) => {
  const values = () => {
    const tag = new Intl.Locale('fr-ca-u-ca-buddhist-nu-latn', {
      calendar: 'gregory', hourCycle: 'h23', numeric: true
    });
    const copied = new Intl.Locale(tag, { region: 'fr' });
    const week = copied.getWeekInfo();
    week.weekend.pop();
    const calendars = tag.getCalendars();
    calendars.push('other');
    const invalid = fn => { try { fn(); } catch (e) { return e.name; } };
    const tz = new Intl.Locale('ja-JP').getTimeZones();
    return [String(tag), tag.baseName, tag.language, tag.region, tag.numeric,
      tag.getHourCycles(), tag.getCalendars(), tag.getNumberingSystems(),
      copied.getWeekInfo(), copied.baseName, tz.includes('Asia/Tokyo'),
      new Intl.Locale('ar').getTextInfo(), new Intl.Locale('zh-TW').maximize().script,
      new Intl.Locale('en-Latn-US').minimize().toString(),
      Intl.getCanonicalLocales({length: 4, 0: tag, 2: 'FR-ca', 3: 'fr-CA'}),
      Intl.NumberFormat.supportedLocalesOf(['fr-ca', 'zz-ZZ', 'ja-JP']),
      ['calendar', 'collation', 'currency', 'numberingSystem', 'timeZone', 'unit'].map(key => {
        const a = Intl.supportedValuesOf(key);
        return a.length > 0 && a.every((v,i) => !i || a[i-1] < v);
      }),
      invalid(() => new Intl.Locale('en-GB-u-ca-gregory-u-co-emoji')),
      invalid(() => Intl.Locale.prototype.toString.call(Object.create(tag))),
      invalid(() => Intl.supportedValuesOf('unknown'))];
  };
  assert.deepEqual(await page.evaluate(values), values());
};
T.collation = async ({page}) => {
  const values = () => {
    const { compare } = new Intl.Collator('de-u-co-phonebk', {numeric:true, sensitivity:'base'});
    const words = ['A11','ä','a2','ae','A1','a02','Ö','oE','o','Z','12','2','ä'];
    const copy = words.toSorted(compare);
    const before = words[0];
    words.sort(compare);
    const upper = new Intl.Collator('en-u-kn', {caseFirst:'upper', numeric:false});
    const options = upper.resolvedOptions();
    const search = new Intl.Collator('en', {ignorePunctuation:true});
    const inherited = Object.create(Object.defineProperty({}, 'numeric', {value:true}));
    const object = {toString() { return 'a10'; }};
    const mixed = ['a2','a20','a100','a22','a7','a9',object,'a6'].sort(compare);
    const failure = fn => { try { fn(); } catch (e) { return e.name; } };
    return [copy, before, words, mixed.indexOf(object), compare.name, compare.length,
      new Intl.Collator('da').resolvedOptions().caseFirst,
      new Intl.Collator('de', {collation:'phonebk'}).resolvedOptions().collation,
      options.caseFirst, options.numeric, Math.sign(upper.compare('A', 'a')),
      new Intl.Collator('en', inherited).compare('a2','a10') < 0,
      search.compare('a.b','ab'), search.compare('ä\u0323','a\u0323\u0308'),
      Intl.Collator.supportedLocalesOf(['zxx','en-GB','de-DE','en-gb']),
      failure(() => new Intl.Collator('en', {caseFirst:'yes'})),
      failure(() => 'x'.localeCompare('x', 'en', {usage:'bad'})),
      failure(() => 'a'.localeCompare('b', undefined, null))];
  };
  assert.deepEqual(await page.evaluate(values),values());
};
T.cssomValues = options => cssomValues({...options,base});
T.numericStages = numericStages;
T.decorationLines = options => decorationLines(options,base);
T.gridDeclarations = gridDeclarations;
T.gridInterpolation = gridInterpolation;
T.gridCapabilities = fixture => gridCapabilities(fixture, experimental);
T.displayModes = displayModes;
T.displayReferences = displayReferences;
T.scrollResnap = scrollResnap;
T.scrollDispatch = scrollDispatch;
T.scrollWheelRetarget = scrollWheelRetarget;
T.scrollViewport = scrollViewport;
T.scrollGestures = scrollGestures;
T.scrollPinch = scrollPinch;
T.numericFormats = async ({page}) => {
  const values = () => {
    const format = new Intl.NumberFormat('en-US', {signDisplay:'always', roundingMode:'halfEven',
      roundingIncrement:5, minimumFractionDigits:2, maximumFractionDigits:2});
    const numbers = [0,-0,NaN,Infinity,-Infinity,2.025,2.075,-58.125,9876543.21,1e-14];
    const labels = numbers.map(format.format);
    const single = numbers.map(v => format.format(v));
    const steps = [];
    const sparse = numbers.slice();
    delete sparse[7];
    Object.defineProperty(sparse, 3, {get(){ steps.push('index'); sparse[9] = 3.25; return 42; }});
    sparse[5] = {[Symbol.toPrimitive](hint){ steps.push(hint); sparse[8] = 4.25; return '1.075'; }};
    const result = sparse.map(format.format);
    class Custom extends Array {
      static get [Symbol.species]() { steps.push('species'); return class {
        constructor(n) { this.size = n; }
      }; }
    }
    const custom = new Custom(...numbers).map(format.format);
    const opts = Object.create(Object.defineProperty({}, 'notation', {get(){steps.push('notation');return 'engineering';}}));
    Object.defineProperty(opts, 'other', {enumerable:true,get(){throw new Error('Unrelated option read');}});
    const scientific = new Intl.NumberFormat('de', opts);
    const exact = new Intl.NumberFormat('en', {style:'currency',currency:'USD',currencySign:'accounting'});
    const plural = new Intl.PluralRules('en', {minimumFractionDigits:1});
    const big = 12344501000000000000000000000000000n;
    return [labels, single, steps, result.join('|'), 7 in result, custom.size, custom[1], custom[6],
      scientific.formatToParts(0.00042), exact.formatToParts(-big),
      exact.formatRangeToParts('9007199254740993.05','9007199254741094.85'),
      format.format('9007199254740993.075'), plural.select(1), plural.selectRange(1,2)];
  };
  assert.deepEqual(await page.evaluate(values), values());
};
T.displayNames = async ({page}) => {
  const values = () => {
    const label = (l,type,code,options) => new Intl.DisplayNames(l,{type,...options}).of(code);
    const throws = fn => { try { fn(); } catch (e) { return e.name; } };
    return [label('fr','region','de'),label('fr','region','DE'),label('en','language','pt-BR'),
      label('en','language','pt-BR',{languageDisplay:'standard'}),
      label('en','script','latn'),label('en','script','Latn'),label('en','calendar','gregory'),
      label('de','currency','usd'),label('fr','dateTimeField','month'),
      label('en','region','xx'),label('en','region','xx',{fallback:'none'}) === undefined,
      throws(() => label('de','region','deu')),throws(() => label('de','dateTimeField','minuteS')),
      throws(() => new Intl.DisplayNames('en',{}))];
  };
  assert.deepEqual(await page.evaluate(values),values());
};
T.symmetricJwk = async ({page}) => {
  await page.goto(base);
  const vectors = async () => {
    const c = crypto.subtle, out = [];
    const error = async task => { try { await task(); } catch (e) { return e.name; } };
    for (const name of ['AES-GCM','AES-CTR','AES-CBC','HMAC']) {
      const alg = name === 'HMAC' ? {name,hash:'SHA-256'} : {name};
      const use = name === 'HMAC' ? ['sign'] : ['encrypt'];
      const key = await c.importKey('raw',new Uint8Array(16).fill(251),alg,true,use);
      const j = await c.exportKey('jwk',key);
      const read = obj => c.importKey('jwk',obj,alg,true,use);
      const back = await read(j);
      out.push(j,Array.from(new Uint8Array(await c.exportKey('raw',back))),
        await error(() => read({...j,alg:'HS512'})),
        await error(() => read({...j,ext:false})),
        await error(() => read({...j,key_ops:[]})));
    }
    return out;
  };
  assert.deepEqual(await page.evaluate(vectors),await vectors());
};
T.aesModes = async ({page}) => {
  await page.goto(base);
  const vectors = async () => {
    const c = crypto.subtle;
    const hex = b => Array.from(new Uint8Array(b), v => v.toString(16).padStart(2,'0')).join('');
    const error = async task => { try { await task(); } catch (e) { return e.name; } };
    const out = [];
    for (const name of ['AES-CBC','AES-CTR']) {
      const key = await c.importKey('raw', new Uint8Array(16), name, false, ['encrypt','decrypt']);
      const iv = new Uint8Array(16).fill(255);
      iv[14] = 0x55;
      const alg = name === 'AES-CBC' ? {name,iv} : {name,counter:iv,length:9};
      for (const n of [0,16,33]) {
        const input = new Uint8Array(n).fill(42);
        const encrypted = await c.encrypt(alg, key, input);
        out.push(hex(encrypted), hex(await c.decrypt(alg,key,encrypted)));
      }
      const k = await c.generateKey({name,length:256}, true, ['encrypt']);
      out.push((await c.exportKey('raw', k)).byteLength);
      out.push(await error(() => c.decrypt(alg,k,new Uint8Array(16))));
      if (name === 'AES-CBC') {
        out.push(await error(() => c.decrypt(alg,key,new Uint8Array(15))));
        out.push(await error(() => c.encrypt({name,iv:new Uint8Array(8)},key,new Uint8Array(1))));
      } else {
        out.push(await error(() => c.encrypt({...alg,length:1},key,new Uint8Array(33))));
        out.push(await error(() => c.encrypt({...alg,length:0},key,new Uint8Array(16))));
      }
    }
    return out;
  };
  const expected = await vectors();
  // Chromium rejects a counter cycle with DataError. Node uses OperationError.
  if (real || process.env.KS_HOST) expected[expected.length - 2] = 'DataError';
  assert.deepEqual(await page.evaluate(vectors), expected);
};
T.intlDecimalDigits = async ({page}) => {
  const result = await page.evaluate(() => {
    const nf = new Intl.NumberFormat('en-u-nu-mathbold', {notation:'scientific'});
    const parts = nf.formatToParts(1e-123);
    const compact = new Intl.NumberFormat('en-IN', {notation:'compact'});
    return [
      [1e12, 1e-123].map(nf.format),
      parts.find(p => p.type === 'exponentInteger').value,
      parts.map(p => p.value).join(''),
      compact.formatToParts(1000).find(p => p.type === 'compact').value,
      Intl.getCanonicalLocales(['en-u-tz-est', 'en-u-tz-utcw05', 'en-x-u-tz-est'])
    ];
  });
  assert.deepEqual(result, [
    ['𝟏E𝟏𝟐', '𝟏E-𝟏𝟐𝟑'], '𝟏𝟐𝟑', '𝟏E-𝟏𝟐𝟑', 'K',
    ['en-u-tz-papty', 'en-u-tz-utcw05', 'en-x-u-tz-est']
  ]);
};
T.intlUnits = async ({page}) => {
  await page.goto(base);
  const values = await page.evaluate(() => {
    const make = (unit,unitDisplay='long',locale='en-US') =>
      new Intl.NumberFormat(locale,{style:'unit',unit,unitDisplay});
    const rate = make('kilometer-per-hour');
    const parts = rate.formatToParts(1.25);
    const range = rate.formatRangeToParts(1,2);
    let invalid;
    try { make('meter-per-second-per-hour'); } catch(e) { invalid = e.name; }
    return [rate.format(1.25),parts.map(p=>p.type),parts.map(p=>p.value).join(''),
      make('minute').format(1),make('kilogram','short','de-DE').format(3.5),
      range.some(p=>p.type==='unit'),range.map(p=>p.value).join('')===rate.formatRange(1,2),
      invalid,rate.resolvedOptions().unitDisplay,make('percent','short').formatToParts(12.5).at(-1).type];
  });
  assert.deepEqual(values,['1.25 kilometers per hour',['integer','decimal','fraction','literal','unit'],
    '1.25 kilometers per hour','1 minute','3,5 kg',true,true,'RangeError','long','unit']);
};
T.temporalIntl = async ({page}) => {
  await page.goto(base);
  const values = await page.evaluate(() => {
    const err = fn => { try { fn(); return null; } catch (e) { return e.name; } };
    const pd = new Temporal.PlainDate(2024, 2, 29);
    const pt = new Temporal.PlainTime(14, 30, 5, 123, 456, 789);
    const pdt = new Temporal.PlainDateTime(2024, 2, 29, 14, 30, 5, 123, 456, 789);
    const pym = new Temporal.PlainYearMonth(2024, 2);
    const pmd = new Temporal.PlainMonthDay(2, 29);
    const inst = Temporal.Instant.from('2024-02-29T14:30:05.123456789Z');
    const copy = Temporal.Instant.from(inst);
    const dur = new Temporal.Duration(0, 0, 0, 0, 1, 2, 3);
    const zdt = new Temporal.ZonedDateTime(inst.epochNanoseconds, 'UTC');
    const dtf = new Intl.DateTimeFormat('en-US', { calendar: 'iso8601' });
    const dtfLong = new Intl.DateTimeFormat('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', calendar: 'iso8601' });
    const minDate = new Temporal.PlainDate(-271821, 4, 19);
    const maxDate = new Temporal.PlainDate(275760, 9, 13);
    const df = new Intl.DurationFormat('en', { style: 'digital' });
    const cals = Intl.supportedValuesOf('calendar');
    return {
      iso: [pd.toString(), pt.toString(), pdt.toString(), pym.toString(), pmd.toString(), inst.toString(), dur.toString()],
      instantCopy: [copy !== inst, copy instanceof Temporal.Instant,
        copy.epochNanoseconds === inst.epochNanoseconds, Number(copy.epochNanoseconds % 1000000000n)],
      valueOfErr: [err(() => +pd), err(() => +pt), err(() => +inst), err(() => +dur)],
      invalidDate: err(() => new Temporal.PlainDate(2023, 2, 29)),
      zdtErr: err(() => dtf.format(zdt)),
      calMismatch: err(() => new Intl.DateTimeFormat('en', { calendar: 'hebrew' }).format(new Temporal.PlainDate(2024, 1, 1, 'gregory'))),
      dissimilarErr: err(() => dtf.formatRange(pd, pym)),
      pdFmt: dtf.format(pd),
      rangeFmt: dtf.formatRange(pd, new Temporal.PlainDate(2024, 3, 2)).includes('2024'),
      minOk: dtfLong.format(minDate).includes('19') && (dtfLong.format(minDate).includes('271821') || dtfLong.format(minDate).includes('271822')),
      maxOk: dtfLong.format(maxDate).includes('13') && dtfLong.format(maxDate).includes('275760'),
      durFmt: df.format(dur),
      recFmt: df.format({ hours: 1, minutes: 2, seconds: 3 }),
      noDeprecatedIslamic: !cals.includes('islamic') && !cals.includes('islamic-rgsa'),
      islamicFallback: new Intl.DateTimeFormat('en', { calendar: 'islamic' }).resolvedOptions().calendar,
      islamicLocaleFallback: new Intl.DateTimeFormat('ar-SA', { calendar: 'islamic' }).resolvedOptions().calendar,
      dateStillWorks: new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', year: 'numeric', month: 'numeric', day: 'numeric' }).format(Date.UTC(2024, 1, 29)),
    };
  });
  assert.deepEqual(values.iso, ['2024-02-29', '14:30:05.123456789', '2024-02-29T14:30:05.123456789', '2024-02', '02-29', '2024-02-29T14:30:05.123456789Z', 'PT1H2M3S']);
  assert.deepEqual(values.valueOfErr, ['TypeError', 'TypeError', 'TypeError', 'TypeError']);
  assert.deepEqual(values.instantCopy, [true, true, true, 123456789]);
  assert.equal(values.invalidDate, 'RangeError');
  assert.equal(values.zdtErr, 'TypeError');
  assert.equal(values.calMismatch, 'RangeError');
  assert.equal(values.dissimilarErr, 'TypeError');
  assert.equal(values.rangeFmt, true);
  assert.equal(values.minOk, true);
  assert.equal(values.maxOk, true);
  assert.equal(values.durFmt, values.recFmt);
  if (!real) {
    assert.equal(values.noDeprecatedIslamic, true);
    assert.notEqual(values.islamicFallback, 'islamic');
    assert.notEqual(values.islamicLocaleFallback, 'islamic');
  }
  assert.equal(values.dateStillWorks, '2/29/2024');
};

T.hkdf = async ({page}) => {
  await page.goto(base);
  const values = await page.evaluate(async () => {
    // Public test vector from RFC 5869, appendix A.1.
    const c = crypto.subtle;
    const hex = b => Array.from(new Uint8Array(b), v => v.toString(16).padStart(2,'0')).join('');
    const error = async task => { try { await task(); } catch (e) { return e.name; } };
    const ikm = new Uint8Array(22).fill(11);
    const key = await c.importKey('raw',ikm,'HKDF',false,['deriveKey','deriveBits']);
    const params = {name:'HKDF',hash:'SHA-256',salt:Uint8Array.from({length:13},(_,i)=>i),
      info:Uint8Array.from({length:10},(_,i)=>240+i)};
    const bits = await c.deriveBits(params,key,336);
    const aes = await c.deriveKey(params,key,{name:'AES-GCM',length:128},true,['encrypt']);
    const restricted = await c.importKey('raw',ikm,'HKDF',false,['deriveKey']);
    return [hex(bits),hex(await c.exportKey('raw',aes)),aes.algorithm.name,
      await error(()=>c.deriveBits(params,restricted,128)),
      await error(()=>c.deriveBits(params,key,17)),
      await error(()=>c.importKey('raw',ikm,'HKDF',true,['deriveKey']))];
  });
  const expected = '3cb25f25faacd57a90434f64d0362f2a2d2d0a90cf1a5a4c5db02d56ecc4c5bf34007208d5b887185865';
  assert.deepEqual(values,[expected,expected.slice(0,32),'AES-GCM','InvalidAccessError','OperationError','SyntaxError']);
};

T.webCryptoProviders = fixture => webCryptoProviders(fixture, base);
T.webCryptoGlobals = fixture => webCryptoGlobals(fixture, base);
T.cryptoCapabilities = async ({page}) => {
  await page.goto(base);
  if (real && !await page.evaluate(() => typeof SubtleCrypto.supports === 'function')) return;
  const rows = await page.evaluate(async () => {
    const rows = [];
    const probe = async (op, alg, ...args) => {
      const reported = SubtleCrypto.supports(op, alg);
      try {
        await crypto.subtle[op](alg, ...args);
        rows.push([alg.name || alg, reported, true]);
      } catch (e) {
        if (e.name !== 'NotSupportedError') throw e;
        rows.push([alg.name || alg, reported, false]);
      }
    };
    for (const name of ['SHA-256', 'SHA3-256']) await probe('digest', name, new Uint8Array());
    await probe('generateKey', {name:'AES-GCM', length:128}, false, ['encrypt']);
    await probe('generateKey', {name:'AES-KW', length:128}, false, ['wrapKey']);
    await probe('generateKey', 'MLKEM768-X25519', false, ['encapsulateBits', 'decapsulateBits']);
    return rows;
  });
  for (const [name, reported, actual] of rows) assert.equal(reported, actual, name);
};
T.symmetricCrypto = async ({page}) => {
  await page.goto(base);
  const values = await page.evaluate(async () => {
    const c = crypto.subtle, bytes = s => new TextEncoder().encode(s);
    const hex = b => Array.from(new Uint8Array(b), v => v.toString(16).padStart(2,'0')).join('');
    const error = async task => { try { await task(); } catch (e) { return e.name; } };
    const h = await c.importKey('raw', new Uint8Array(20).fill(11),
      {name:'HMAC', hash:'SHA-256'}, false, ['sign','verify']);
    const sig = await c.sign('HMAC', h, bytes('Hi There'));
    const a = await c.importKey('raw', new Uint8Array(16), 'AES-GCM', true, ['encrypt','decrypt']);
    const alg = {name:'AES-GCM', iv:new Uint8Array(12)};
    const empty = await c.encrypt(alg, a, new Uint8Array(0));
    const key = await c.generateKey({name:'AES-GCM', length:256}, true, ['encrypt','decrypt']);
    const opts = {...alg, tagLength:96, additionalData:bytes('header')};
    const encrypted = new Uint8Array(await c.encrypt(opts, key, bytes('hello')));
    const text = new TextDecoder().decode(await c.decrypt(opts, key, encrypted));
    encrypted[0] ^= 1;
    return [hex(sig), await c.verify('HMAC', h, sig, bytes('Hi There')), await c.verify('HMAC', h, sig, bytes('changed')),
      await error(() => c.exportKey('raw', h)), hex(empty), (await c.decrypt(alg, a, empty)).byteLength,
      text, await error(() => c.decrypt(opts, key, encrypted)), (await c.exportKey('raw', key)).byteLength,
      await error(() => c.sign('HMAC', a, bytes('no')))];
  });
  assert.deepEqual(values, ['b0344c61d8db38535ca8afceaf0bf12b881dc200c9833da726e9376c2e32cff7',
    true, false, 'InvalidAccessError', '58e2fccefa7e3061367f1d57a4e7455a', 0, 'hello', 'OperationError', 32, 'InvalidAccessError']);
};
T.digests = async ({ page }) => {
  await page.goto(base);
  for (const algorithm of ['SHA-1', 'SHA-256', 'SHA-384', 'SHA-512']) {
    const hashes = await page.evaluate(async alg => {
      const data = new Uint8Array([0, 1, 128, 255, 0]);
      return [
        Array.from(new Uint8Array(await crypto.subtle.digest(alg, new Uint8Array(0)))),
        Array.from(new Uint8Array(await crypto.subtle.digest({name:alg.toLowerCase()}, data.subarray(1, 4)))),
      ];
    }, algorithm);
    const expected = [[], [1, 128, 255]].map(bytes =>
      Array.from(createHash(algorithm.replace('-', '')).update(Buffer.from(bytes)).digest()));
    assert.deepEqual(hashes, expected);
  }
  assert.equal(await page.evaluate(async () => {
    try { await crypto.subtle.digest('unknown', new Uint8Array()); }
    catch (e) { return e.name; }
  }), 'NotSupportedError');
};
T.cacheControls = async ({page,context}) => {
  await page.goto(base);
  const a = await context.newCDPSession(page), b = await context.newCDPSession(page);
  const load = () => page.evaluate(async () => {
    const img = new Image();
    img.src = '/cache-picture';
    await img.decode();
    return img.naturalWidth;
  });
  const control = () => page.evaluate(() => fetch('/cache-control').then(r=>r.text()));
  await a.send('Network.setCacheDisabled',{cacheDisabled:true});
  await b.send('Network.setCacheDisabled',{cacheDisabled:true});
  assert.equal(await control(),'');
  await a.send('Network.enable');
  await b.send('Network.enable');
  await a.detach();
  assert.equal(await control(),'no-cache');
  await b.send('Network.disable');
  await b.send('Network.enable');
  assert.equal(await control(),'');
  await b.send('Network.setCacheDisabled',{cacheDisabled:true});
  assert.equal(await control(),'no-cache');
  await b.send('Network.setCacheDisabled',{cacheDisabled:false});
  assert.equal(await control(),'');
  if (real) return;
  const {targetInfo:{targetId}} = await b.send('Target.getTargetInfo');
  const pending = async () => (await b.send('Kitesurf.hasPendingCriticalResources',{targetId})).pending;
  const connection = await b.send('Kitesurf.getConnectionInfo');
  assert.ok(connection.connectionId);
  assert.deepEqual(await b.send('Kitesurf.getConnectionInfo'), connection);
  pictureRequests = 0;
  let release;
  const started = new Promise(resolve => { onPicture = send => { release = send; resolve(); }; });
  const first = load();
  await started;
  try {
    assert.equal(await pending(),true);
    await b.send('Network.clearBrowserCache');
    assert.equal(await load(),10);
  } finally { release(); }
  assert.equal(await first,9);
  assert.equal(await load(),10);
  assert.equal(await pending(),false);
  await b.send('Network.clearBrowserCache');
  assert.equal(await load(),11);
  await b.send('Network.setCacheDisabled',{cacheDisabled:true});
  assert.equal(await load(),12);
  assert.equal(await load(),13);
  await b.detach();
  assert.equal(await load(),14);
  assert.equal(await load(),14);
};

T.network = async ({ page }) => {
  const reqs = [];
  page.on('request', r => reqs.push(r.method() + ' ' + r.resourceType() + ' ' + new URL(r.url()).pathname));
  const [res] = await Promise.all([page.waitForResponse('**/api'), page.goto(base + '/fetch')]);
  assert.deepEqual(await res.json(), { a: '1', m: 'GET', extra: null });
  await page.waitForFunction(() => document.querySelector('#o').textContent.includes('GET'));
  assert.deepEqual(reqs, ['GET document /fetch', 'GET fetch /api']);
  await page.setExtraHTTPHeaders({ 'x-extra': 'E' });
  await page.reload();
  await page.waitForFunction(() => document.querySelector('#o').textContent.includes('"extra":"E"'));
  await page.goto(base + '/slow', { waitUntil: 'networkidle' });
};
T.sharedWorkers = async ({page,context}) => {
  const url = base + '/local-worker/';
  const tab = await context.newPage();
  const connect = (p,name) => p.evaluate(name => new Promise(resolve => {
    const w = window.shared = new SharedWorker('shared.js',{name});
    w.port.onmessage = e => resolve(e.data);
    w.port.postMessage(7);
  }),name);
  try {
    await page.goto(url);
    await tab.goto(url);
    assert.deepEqual(await connect(page,'team'),['team',1,1,7]);
    assert.deepEqual(await connect(tab,'team'),['team',2,2,7]);
    assert.deepEqual(await connect(page,'second'),['second',1,1,7]);
    await page.goto('about:blank');
    assert.deepEqual(await tab.evaluate(() => new Promise(resolve => {
      shared.port.onmessage = e => resolve(e.data);
      shared.port.postMessage(8);
    })),['team',2,2,8]);
  } finally { await tab.close(); }
};
T.messageOwnership = fixture => messageOwnership(fixture, base);
T.channelDelivery = fixture => channelDelivery(fixture, base);
T.messageNavigation = fixture => messageNavigation(fixture, base);
T.workerBurst = async ({page}) => {
  await page.goto(base + '/local-worker/');
  const seen = await page.evaluate(async () => {
    const url = URL.createObjectURL(new Blob([`
      const text = 'x'.repeat(1024);
      for (let i = 0; i < 64; i++) postMessage({i, text});
      postMessage('done');
      close();
    `], {type:'text/javascript'}));
    const worker = new Worker(url);
    try {
      return await new Promise((resolve, reject) => {
        const messages = [];
        worker.onmessage = ({data}) => {
          if (data === 'done') resolve(messages);
          else if (data.text === 'x'.repeat(1024)) messages.push(data.i);
        };
        worker.onerror = event => reject(new Error(event.message));
      });
    } finally { worker.terminate(); URL.revokeObjectURL(url); }
  });
  assert.deepEqual(seen, Array.from({length:64}, (_, i) => i));
};

T.workerAtomics = async ({page}) => {
  await page.goto(base + '/local-worker/');
  const result = await page.evaluate(async () => {
    const buffer = new WebAssembly.Memory({shared:true, initial:1, maximum:1}).buffer;
    let main;
    try { Atomics.wait(new Int32Array(buffer), 0, 0, 0); } catch (e) { main = e.name; }
    const src = URL.createObjectURL(new Blob([`
      const memory = new WebAssembly.Memory({shared:true, initial:1, maximum:1});
      const a = new Int32Array(memory.buffer, 4, 2);
      let ran = false;
      setTimeout(() => { ran = true; }, 0);
      const mismatch = Atomics.wait(a, 0, 1, 1000);
      const immediate = Atomics.wait(a, 0, 0, -1);
      const start = performance.now();
      const waited = Atomics.wait(a, 1, 2 ** 32, 30);
      const elapsed = performance.now() - start;
      const sync = !ran;
      Object.defineProperty(a, 'byteOffset', {value:0});
      const pending = Atomics.waitAsync(a, 1, 0, 500);
      const sent = Atomics.notify(new Int32Array(memory.buffer), 2);
      pending.value.then(async reply => {
        const expires = Atomics.waitAsync(a, 1, 0, 10);
        const settled = await expires.value;
        const after = Atomics.notify(a, 1);
        postMessage({mismatch, immediate, waited, elapsed, sync, sent, reply, async:expires.async, settled, after});
      });
    `], {type:'text/javascript'}));
    const worker = new Worker(src);
    try {
      return await new Promise((resolve,reject) => {
        worker.onmessage = e => resolve({main, ...e.data});
        worker.onerror = e => reject(new Error(e.message));
      });
    } finally { worker.terminate(); URL.revokeObjectURL(src); }
  });
  const {elapsed, ...values} = result;
  assert.deepEqual(values, {main:'TypeError', mismatch:'not-equal', immediate:'timed-out',
    waited:'timed-out', sync:true, sent:1, reply:'ok', async:true, settled:'timed-out', after:0});
  assert.ok(elapsed >= 25, '30 ms worker wait ended after ' + elapsed + ' ms');
};
T.mediaData = async ({page}) => {
  await page.goto(base + '/local-worker/');
  const result = await page.evaluate(async () => {
    const error = fn => { try { fn(); } catch (e) { return e.name; } return 'none'; };
    const storage = new Uint8Array([99, 0, 128, 255, 255, 128, 0, 99]);
    const init = {data:new DataView(storage.buffer, 1, 6), format:'u8-planar',
      numberOfChannels:2, numberOfFrames:3, timestamp:-100, sampleRate:48000};
    const duplicate = error(() => new AudioData({...init, transfer:[storage.buffer, storage.buffer]}));
    const data = new AudioData({...init, transfer:[storage.buffer]});
    const copy = data.clone();
    const chunk = new EncodedVideoChunk({type:'key', timestamp:7, duration:12,
      data:new Uint8Array([0, 128, 255, 19]).subarray(1, 3)});
    const historyError = error(() => history.replaceState({chunk}, ''));
    const src = URL.createObjectURL(new Blob([`
      onmessage = ({data:{frame, chunk}}) => {
        const bytes = new Uint8Array(10).fill(17);
        frame.copyTo(new DataView(bytes.buffer, 1, 8), {planeIndex:0, frameOffset:1, format:'s16'});
        postMessage({frame, bytes, chunk, size:frame.allocationSize({planeIndex:0, format:'s16'})}, [frame]);
      };
    `], {type:'text/javascript'}));
    const worker = new Worker(src);
    try {
      const {frame, bytes, chunk:received, size} = await new Promise((resolve, reject) => {
        worker.onmessage = e => resolve(e.data);
        worker.onerror = e => reject(new Error(e.message));
        worker.onmessageerror = () => reject(new Error('media message could not be cloned'));
        worker.postMessage({frame:data, chunk}, [data]);
      });
      const packed = new Uint8Array(4).fill(23);
      received.copyTo(packed.subarray(1));
      const samples = new Uint8Array(3);
      copy.copyTo(samples, {planeIndex:1});
      return {duplicate, historyError, detached:storage.byteLength, closed:data.format,
        cloneError:error(() => structuredClone(data)), samples:[...samples], size,
        frame:[frame instanceof AudioData, frame.timestamp, frame.duration, frame.format],
        bytes:[...bytes], chunk:[received instanceof EncodedVideoChunk, received.duration, ...packed]};
    } finally { worker.terminate(); URL.revokeObjectURL(src); }
  });
  assert.deepEqual(result, {duplicate:'DataCloneError', historyError:'DataCloneError', detached:0,
    closed:null, cloneError:'DataCloneError', samples:[255, 128, 0], size:12,
    frame:[true, -100, 62, 'u8-planar'], bytes:[17, 0, 0, 0, 0, 255, 127, 0, 128, 17],
    chunk:[true, 12, 23, 128, 255, 23]});
};
T.videoFrame = async ({page}) => {
  await page.goto(base + '/local-worker/');
  const result = await page.evaluate(async () => {
    const data = new Uint8Array([99,255,0,0,255,0,255,0,255,99]);
    const f = new VideoFrame(data.subarray(1,9),{format:'RGBA',codedWidth:2,codedHeight:1,
      timestamp:-12, rotation:90, transfer:[data.buffer]});
    const clone = f.clone();
    const src = URL.createObjectURL(new Blob([`
      onmessage = async ({data:f}) => {
        const c = new OffscreenCanvas(f.displayWidth,f.displayHeight).getContext('2d');
        c.drawImage(f,0,0);
        const dst = new Uint8Array(12).fill(17);
        await f.copyTo(new DataView(dst.buffer,2,8));
        postMessage({size:[f.displayWidth,f.displayHeight],time:f.timestamp,
          bottom:[...c.getImageData(0,1,1,1).data],dst:[...dst]});
        f.close();
      };`],{type:'text/javascript'}));
    const worker = new Worker(src);
    try {
      const received = new Promise((resolve,reject) => {
        worker.onmessage = e => resolve(e.data);
        worker.onerror = worker.onmessageerror = reject;
      });
      worker.postMessage(f,[f]);
      const size = clone.allocationSize();
      clone.close();
      return [data.byteLength,f.format,size,await received];
    } finally { worker.terminate(); URL.revokeObjectURL(src); }
  });
  assert.deepEqual(result,[0,null,8,{size:[1,2],time:-12,bottom:[0,255,0,255],
    dst:[17,17,255,0,0,255,0,255,0,255,17,17]}]);
};
T.blobAcrossTabs = async ({page,context}) => {
  const owner = await context.newPage();
  const create = () => owner.evaluate(() => URL.createObjectURL(
    new Blob([new Uint8Array([0,5,131,255])], {type:'APPLICATION/OCTET-STREAM'})));
  const read = url => page.evaluate(async url => {
    try {
      const r = await fetch(url, {headers:{Range:'bytes=1-2'}});
      return [r.status, r.headers.get('Content-Range'), r.headers.get('Content-Type'),
        Array.from(new Uint8Array(await r.arrayBuffer()))];
    } catch (e) { return e.name; }
  }, url);
  try {
    await Promise.all([page.goto(base + '/'), owner.goto(base + '/')]);
    const partial = [206,'bytes 1-2/4','application/octet-stream',[5,131]];
    const first = await create();
    assert.deepEqual(await read(first), partial);
    await page.evaluate(url => URL.revokeObjectURL(url), first);
    assert.equal(await read(first), 'TypeError');
    const second = await create();
    assert.deepEqual(await read(second), partial);
    await owner.close();
    assert.equal(await read(second), 'TypeError');
  } finally { if (!owner.isClosed()) await owner.close(); }
};
T.workerObjectURLs = async ({page}) => {
  await page.goto(base + '/local-worker/');
  const bytes = await page.evaluate(async () => {
    const iframe = document.createElement('iframe');
    const loaded = new Promise(resolve=>iframe.onload=resolve);
    iframe.src = 'blob-owner';
    document.body.appendChild(iframe);
    await loaded;
    const file = new iframe.contentWindow.File([new Uint8Array([0,127,254,255])],'raw');
    const copy = structuredClone(file);
    const src = URL.createObjectURL(new Blob([
      'onmessage = e => postMessage(URL.createObjectURL(e.data));'
    ],{type:'text/javascript'}));
    const worker = new Worker(src);
    const sent = new Promise(resolve=>worker.onmessage=e=>resolve(e.data));
    worker.postMessage(copy);
    const url = await sent;
    URL.revokeObjectURL(src);
    const read = fetch(url);
    worker.terminate();
    const data = await (await read).arrayBuffer();
    const req = new Request(URL.createObjectURL(copy));
    URL.revokeObjectURL(req.url);
    const clone = await (await fetch(req.clone())).arrayBuffer();
    iframe.remove();
    return [copy instanceof File,copy.name,Array.from(new Uint8Array(data)),Array.from(new Uint8Array(clone))];
  });
  assert.deepEqual(bytes,[true,'raw',[0,127,254,255],[0,127,254,255]]);
};
T.serviceWorkers = async ({page,context}) => {
  const url = base + '/local-worker/';
  await page.goto(url);
  const c = await context.newCDPSession(page);
  await c.send('Network.enable');
  let tab;
  try {
    assert.deepEqual(await page.evaluate(async () => {
      const sw = navigator.serviceWorker;
      const controlled = new Promise(resolve => sw.oncontrollerchange = resolve);
      const reg = await sw.register('sw.js');
      await controlled;
      const ready = await sw.ready;
      return [reg.scope,reg === ready,reg.active === sw.controller,sw.controller.scriptURL,
        reg === await sw.getRegistration(),(await sw.getRegistrations()).includes(reg),
        (await sw.getRegistration('/unrelated')) === undefined];
    }),[url,true,true,url+'sw.js',true,true,true]);
    assert.deepEqual(await page.evaluate(() => new Promise(resolve => {
      const sw = navigator.serviceWorker;
      sw.onmessage = e => resolve([e.source === sw.controller, e.data]);
      sw.controller.postMessage(['hello',7]);
    })),[true,{reply:['hello',7],origin:base}]);
    const echo = code => page.evaluate(async body => {
      const res = await fetch('echo',{method:'POST',body,cache:'no-store'});
      return [res.status,res.headers.get('x-local'),await res.text()];
    },code);
    assert.deepEqual(await echo('one'),[201,'yes','worker one']);
    assert.equal(await page.evaluate(() => fetch('pass').then(r=>r.text())),'server ');
    assert.deepEqual(await page.evaluate(async () => {
      const reader = (await fetch('live')).body.getReader();
      const {value} = await reader.read();
      await reader.cancel();
      return Array.from(value);
    }),[0,127,255]);
    await page.waitForFunction(async () => (await (await fetch('cancelled')).text()) === 'true');
    await c.send('Network.setBypassServiceWorker',{bypass:true});
    assert.deepEqual(await echo('two'),[200,null,'server two']);
    await c.send('Network.setBypassServiceWorker',{bypass:false});
    assert.deepEqual(await echo('three'),[201,'yes','worker three']);
    tab = await context.newPage();
    await tab.goto(url+'next');
    assert.equal(await tab.title(),'From worker');
    assert.equal(await tab.evaluate(() => navigator.serviceWorker.controller.scriptURL),url+'sw.js');
    assert.equal(await tab.evaluate(async () => (await navigator.serviceWorker.getRegistration()).unregister()),true);
    await tab.reload();
    assert.equal(await tab.title(),'From server');
    assert.equal(await tab.evaluate(() => navigator.serviceWorker.controller),null);
  } finally {
    await tab?.close();
    await page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.unregister()).catch(()=>{});
    await c.detach();
  }
};
T.fetchChallenge = async ({page,context}) => {
  await page.goto(base + '/app');
  for (const response of ['CancelAuth','Default','detach','ProvideCredentials']) {
    const c = await context.newCDPSession(page);
    const event = name => new Promise(resolve => c.once('Fetch.'+name,resolve));
    await c.send('Fetch.enable',{handleAuthRequests:true,patterns:[{urlPattern:'*/challenge'}]});
    const paused = event('requestPaused');
    const result = page.evaluate(async () => {
      const r = await fetch('/challenge',{method:'POST',body:'body from page'});
      return [r.status,await r.text()];
    });
    const first = await paused;
    const challenged = event('authRequired');
    await c.send('Fetch.continueRequest',{requestId:first.requestId});
    const {authChallenge,requestId,request,frameId,resourceType} = await challenged;
    assert.deepEqual(authChallenge,{source:'Server',origin:base,scheme:'basic',realm:'example test'});
    assert.equal(requestId,first.requestId);
    assert.equal(frameId,first.frameId);
    assert.equal(resourceType,first.resourceType);
    assert.equal(request.url,base+'/challenge');
    assert.equal(request.method,'POST');
    if (response === 'detach') await c.detach();
    else {
      const answer = {response};
      if (response === 'ProvideCredentials') Object.assign(answer,{username:'fixture',password:'sample'});
      await c.send('Fetch.continueWithAuth',{requestId,authChallengeResponse:answer});
      await c.send('Fetch.disable');
      await c.detach();
    }
    assert.deepEqual(await result,response === 'ProvideCredentials' ? [200,'POST body from page'] : [401,'challenge']);
  }
};
T.routes = async ({ page }) => {
  await page.route('**/api', r => r.fulfill({ json: { mocked: true } }));
  await page.goto(base + '/fetch');
  await page.waitForFunction(() => document.querySelector('#o').textContent === '{"mocked":true}');
  await page.unroute('**/api');
  await page.route('**/api', r => r.abort());
  await page.reload();
  await page.waitForFunction(() => document.querySelector('#o').textContent.startsWith('ERR Failed to fetch'));
  await page.unroute('**/api');
  await page.route('**/api', async r => { const x = await r.fetch(); await r.fulfill({ response: x, json: { ...(await x.json()), patched: 1 } }); });
  await page.reload();
  await page.waitForFunction(() => document.querySelector('#o').textContent.includes('patched'));
  await page.route('**/two', r => r.continue({ url: base + '/app' }));
  await page.goto(base + '/two');
  assert.equal(await page.title(), 'App');
};
T.cookieHeaderViews = async ({ page }) => {
  const first = await page.goto(base + '/cookie');
  const cookies = ['sid=abc; HttpOnly; Path=/', 'theme=dark; Path=/'];
  assert.equal(first.headers()['set-cookie'], undefined);
  assert.deepEqual(await first.headerValues('set-cookie'), cookies);
  for (const worker of [false, true]) {
    const url = base + '/cookie?' + (worker ? 'worker' : 'document');
    const [request, response, visible] = await Promise.all([
      page.waitForRequest(url), page.waitForResponse(url),
      page.evaluate(async ({ url, worker }) => {
        const read = async url => {
          const r = await fetch(url);
          return [r.headers.get('set-cookie'), await r.text()];
        };
        if (!worker) return read(url);
        const src = '(' + read + ')(' + JSON.stringify(url) + ').then(v => postMessage(v))';
        const script = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
        const w = new Worker(script);
        try {
          return await new Promise((ok, fail) => { w.onmessage = e => ok(e.data); w.onerror = fail; });
        } finally { w.terminate(); URL.revokeObjectURL(script); }
      }, { url, worker }),
    ]);
    assert.equal(request.headers().cookie, undefined);
    const sent = (await request.allHeaders()).cookie;
    assert.deepEqual(sent.split('; ').sort(), ['sid=abc', 'theme=dark']);
    assert.equal(visible[0], null);
    assert.ok(visible[1].includes('>' + sent + '</pre>'));
    assert.equal(response.headers()['set-cookie'], undefined);
    assert.equal((await response.allHeaders())['set-cookie'], cookies.join('\n'));
    const raw = await response.headersArray();
    assert.deepEqual(raw.filter(h => h.name.toLowerCase() === 'set-cookie').map(h => h.value), cookies);
  }
};

T.cookies = async ({ page, context }) => {
  await page.goto(base + '/cookie');
  assert.equal(await page.evaluate(() => document.cookie), 'theme=dark');
  const list = await context.cookies();
  assert.deepEqual(list.map(c => c.name + c.httpOnly).sort(), ['sidtrue', 'themefalse']);
  await context.addCookies([{ name: 'mine', value: '1', url: base }]);
  await page.evaluate(() => { document.cookie = 'js=2'; });
  await page.reload();
  assert.equal((await page.textContent('#o')).split('; ').sort().join('; '), 'js=2; mine=1; sid=abc; theme=dark');
  await context.clearCookies();
  await page.reload();
  assert.equal(await page.textContent('#o'), '');
};
T.userControl = async ({page,context}) => {
  if (real) return;
  await page.setContent(`<input id=t><input id=a type=checkbox value="ok">
    <input id=one type=radio name=g value=1 checked><input id=two type=radio name=g value=2>
    <textarea readonly>keep</textarea><fieldset disabled><input id=off></fieldset>
    <select multiple><option value=a selected>A<option value=b>B<option disabled value=c>C</select>
    <script>
      window.seen = [];
      for (const type of ['input','change']) document.addEventListener(type, e => {
        seen.push([e.target.id, e.type, e.isTrusted]);
        if (e.target.id === 't' && e.type === 'change') e.target.value = e.target.value.trim();
      });
    </script>`);
  const c = await context.newCDPSession(page);
  const {targetInfo:{targetId}} = await c.send('Target.getTargetInfo');
  const {root} = await c.send('DOM.getDocument', {depth:0});
  const set = async (selector, value) => {
    const {nodeId} = await c.send('DOM.querySelector', {nodeId:root.nodeId,selector});
    return c.send('Kitesurf.setControlValue', {targetId,nodeId,value});
  };
  assert.deepEqual(await set('#t',' hello '), {changed:true,value:'hello'});
  assert.deepEqual(await set('#t','hello'), {changed:false,value:'hello'});
  assert.deepEqual(await set('textarea','x'), {changed:false,value:'keep',error:'control is read-only'});
  assert.equal((await set('#off','x')).error, 'control is disabled');
  assert.equal((await set('select',['b','c'])).error, 'no such option');
  assert.deepEqual(await page.evaluate(() => seen), [['t','input',true],['t','change',true]]);
  assert.equal(await page.locator('select').inputValue(), 'a');
  assert.deepEqual(await set('select',['b']), {changed:true,value:'b'});
  assert.deepEqual(await set('#a',true), {changed:true,value:'ok'});
  assert.deepEqual(await set('#two','2'), {changed:true,value:'2'});
  assert.deepEqual(await page.evaluate(() => [a.checked,one.checked,two.checked]), [true,false,true]);
  assert.deepEqual(await c.send('Kitesurf.setControlValue',{targetId,nodeId:-1}), {changed:false,error:'bad nodeId'});
  assert.deepEqual(await c.send('Kitesurf.setControlValue',{targetId,nodeId:900000000}), {changed:false,error:'no such node'});
  await page.setContent('<iframe srcdoc="<input value=child>"></iframe>');
  const {frameTree} = await c.send('Page.getFrameTree');
  const {executionContextId} = await c.send('Page.createIsolatedWorld',
    {frameId:frameTree.childFrames[0].frame.id,worldName:'input-test'});
  const {result:{objectId}} = await c.send('Runtime.evaluate',
    {contextId:executionContextId, expression:"document.querySelector('input')"});
  const {nodeId} = await c.send('DOM.requestNode', {objectId});
  assert.deepEqual(await c.send('Kitesurf.setControlValue',{targetId,nodeId,value:'nested'}),
    {changed:true,value:'nested'});
  assert.equal(await page.frames()[1].locator('input').inputValue(), 'nested');
};

T.renderer = async ({page,context}) => {
  if (real) return;
  await page.setViewportSize({width:640,height:480});
  await page.setContent(`<!doctype html><style>
    body{margin:0;background:#f8e}div{position:absolute;background:teal;border-radius:20%;
    width:120px;height:76px;font:18px Arial;color:white}#a{top:22px}#b{top:300px}
    </style><div id=a>North</div><div id=b>South</div>
    <script>
      window.moves=Array.from(document.querySelectorAll('div'),el=>{
        const anim=el.animate({transform:['translateX(10px) rotate(0deg)','translateX(220px) rotate(120deg)'],opacity:[.5,1]},2000);
        anim.pause();anim.currentTime=340;return anim;
      });
    </script>`);
  const c = await context.newCDPSession(page);
  const info = () => c.send('Kitesurf.getRendererInfo');
  const capture = () => c.send('Page.captureScreenshot',{format:'png'});
  // Tiled and full rasters may use different Deflate matches. Compare
  // every decoded channel, including after dropping all retained data.
  const rgb = ({data}) => colors(Buffer.from(data,'base64'),640,480);
  const toggle = enabled => c.send('Kitesurf.setPartialRaster',{enabled});
  const drop = () => c.send('Kitesurf.disposeRenderer');
  try {
    await drop();
    const before = await info();
    assert.equal(before.active,false);
    assert.equal(before.partialRaster,true);
    const first = await capture();
    assert.deepEqual(Object.keys(first), ['data']);
    await page.evaluate(() => {moves[0].currentTime=680;moves[1].currentTime=1260;});
    const second = await capture();
    const expected = rgb(second);
    assert.ok(!rgb(first).equals(expected));
    const partial = await info();
    assert.ok(partial.active && partial.enabled);
    assert.equal(partial.initialRes,'640x480');
    assert.equal(partial.framesRendered,before.framesRendered+2);
    assert.equal(partial.partialFramesRendered,before.partialFramesRendered+1);
    assert.deepEqual(await toggle(false),{enabled:false});
    assert.equal((await info()).partialRaster,false);
    assert.ok(rgb(await capture()).equals(expected));
    assert.equal((await info()).partialFramesRendered,partial.partialFramesRendered);
    assert.deepEqual(await toggle(true),{enabled:true});
    assert.deepEqual(await drop(),{disposed:true});
    assert.equal((await info()).active,false);
    assert.ok(rgb(await capture()).equals(expected));
    const again = await info();
    assert.equal(again.relaunchCount,partial.relaunchCount+1);
    assert.equal(again.framesRendered,partial.framesRendered+2);
    assert.equal(again.rendererWasmBytes,null);
    await page.evaluate(() => {document.querySelector('#b').style.filter='blur(2px)'});
    const complex = await capture();
    assert.ok(!rgb(complex).equals(expected));
    const filtered = await info();
    await page.evaluate(() => {moves[0].currentTime=1280;});
    const moved = rgb(await capture());
    assert.ok(!moved.equals(rgb(complex)));
    assert.equal((await info()).partialFramesRendered,filtered.partialFramesRendered+1);
    await toggle(false);
    assert.ok(moved.equals(rgb(await capture())));
  } finally {
    await toggle(true);
    await c.detach();
  }
};

T.paintDamage = async ({page,context}) => {
  if (real) return;
  await page.setContent(`<!doctype html><style>.on { background:red }div {width:140px;height:24px}</style>
    <div id=first class=on>before</div><div id=second><span>inside</span></div><div id=still>still</div>
    <canvas width=8 height=8></canvas>`);
  const c = await context.newCDPSession(page);
  const {targetInfo:{targetId}} = await c.send('Target.getTargetInfo');
  const {root} = await c.send('DOM.getDocument', {depth:0});
  const id = async selector => (await c.send('DOM.querySelector', {nodeId:root.nodeId,selector})).nodeId;
  const [first,second,still,canvas] = await Promise.all(['#first','#second','#still','canvas'].map(id));
  const mark = () => c.send('Kitesurf.markPaintDamage',{targetId});
  const read = excludeNodeId => c.send('Kitesurf.getPaintDamageSince',{targetId,excludeNodeId});
  const capture = () => c.send('Page.captureScreenshot');
  await capture();
  assert.deepEqual(await mark(),{});
  await page.evaluate(() => {
    document.querySelector('#first').classList.remove('on');
    document.querySelector('#second').classList.add('on');
  });
  const image = await capture();
  const report = await read();
  assert.equal(report.overflow,false);
  assert.ok(report.nodeIds.includes(first) && report.nodeIds.includes(second) && !report.nodeIds.includes(still),JSON.stringify(report));
  assert.deepEqual(await read(),{nodeIds:[],overflow:false});
  assert.equal((await capture()).data,image.data);
  await mark();
  await page.evaluate(() => {
    document.querySelector('#first').classList.add('on');
    document.querySelector('#second span').style.color='green';
    document.querySelector('#second').classList.remove('on');
  });
  assert.equal((await read(0)).error,'bad nodeId');
  assert.deepEqual(await read(second),{nodeIds:[first],overflow:false});
  await page.evaluate(() => {document.querySelector('#first').textContent='after';});
  await capture();
  await page.evaluate(() => {document.querySelector('#first').textContent='before';});
  assert.ok((await read()).nodeIds.includes(first));
  await page.evaluate(() => {document.querySelector('canvas').getContext('2d').fillRect(1,1,3,3);});
  assert.ok((await read()).nodeIds.includes(canvas));
  await page.setContent('<iframe srcdoc="<div>child</div>"></iframe>');
  const {frameTree} = await c.send('Page.getFrameTree');
  const {executionContextId} = await c.send('Page.createIsolatedWorld',
    {frameId:frameTree.childFrames[0].frame.id,worldName:'paint-test'});
  const {result:{objectId}} = await c.send('Runtime.evaluate',
    {contextId:executionContextId, expression:"document.querySelector('div')"});
  const {nodeId} = await c.send('DOM.requestNode', {objectId});
  await mark();
  await page.frames()[1].evaluate(() => {document.querySelector('div').style.color='teal';});
  assert.ok((await read()).nodeIds.includes(nodeId));
  await page.setContent('<main></main>');
  await mark();
  await page.evaluate(() => {document.querySelector('main').innerHTML='<div>x</div>'.repeat(270);});
  const many = await read();
  assert.equal(many.nodeIds.length,256);
  assert.equal(many.overflow,true);
  assert.deepEqual(await read(),{nodeIds:[],overflow:false});
  await c.detach();
};

T.discretionaryHyphens = async ({page}) => {
  await page.setContent(`<!doctype html><style>
    main { font:20px/30px monospace; width:6.5ch; hyphenate-character:"++" }
    span { display:inline-block; font:20px monospace; width:1ch }
  </style><main>abcd&shy;efgh</main><span></span>`);
  const result = await page.evaluate(() => {
    const m = document.querySelector('main'), r = document.createRange();
    const ch = document.querySelector('span').getBoundingClientRect().width;
    r.setStart(m.firstChild, 4);
    r.setEnd(m.firstChild, 5);
    const measure = () => [m.offsetHeight, Math.round(r.getBoundingClientRect().width / ch)];
    const wrapped = measure();
    m.style.width = 'min-content';
    const min = Math.round(m.getBoundingClientRect().width / ch);
    m.style.width = '10ch';
    const wide = measure();
    m.style.width = '6.5ch';
    m.style.hyphens = 'none';
    const disabled = measure();
    m.style.hyphens = 'manual';
    m.style.hyphenateCharacter = '""';
    return {wrapped, min, wide, disabled, empty:measure(), text:r.toString()};
  });
  assert.deepEqual(result, {wrapped:[60,2], min:6, wide:[30,0], disabled:[30,0], empty:[60,0], text:'\u00ad'});
};

T.inlineFragmentBounds = async ({page}) => {
  await page.setContent(`<!doctype html><style>
    body { margin:0; font:16px/24px serif }
    main { width:96px } div { width:80px; height:32px }
  </style><main><span><div></div></span>tail</main>
    <main>lead<span><br></span></main>`);
  const result = await page.evaluate(() => Array.from(document.querySelectorAll('span'), el => {
    const rect = r => [r.x, r.y, r.width, r.height];
    return {parts:Array.from(el.getClientRects(), rect), bounds:rect(el.getBoundingClientRect())};
  }));
  const [split, empty] = result;
  assert.equal(split.parts.length, 3);
  assert.equal(split.parts[0][2], 0);
  assert.equal(split.parts[2][2], 0);
  assert.deepEqual(split.bounds, [0, 0, 96, 32]);
  assert.ok(empty.parts.length > 0 && empty.parts.every(r => !r[2] || !r[3]));
  assert.deepEqual(empty.bounds, empty.parts[0]);
};

T.listMarkerLayout = async ({page}) => {
  await page.setViewportSize({width:200, height:180});
  await page.setContent(`<!doctype html><style>
    body { margin:0; font:16px/18px serif }
    div { margin-left:40px; display:list-item; list-style:disc inside }
    .outside { list-style-position:outside }
  </style><div><span>x</span></div><div>   <span>x</span></div><div>&nbsp;<span>x</span></div>
    <div id="inside"><span>x</span></div><div id="outside" class="outside"><span>x</span></div>`);
  const offsets = await page.evaluate(() => {
    const items = [...document.querySelectorAll('div')];
    const x = e => e.firstElementChild.getBoundingClientRect().x;
    const positions = items.slice(0, 3).map(x);
    const canvas = document.createElement('canvas');
    canvas.width = 16;
    canvas.height = 24;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = 'lime';
    ctx.fillRect(0, 0, 16, 24);
    for (const e of items.slice(3)) {
      e.style.listStyleType = 'none';
      e.style.listStyleImage = 'url(' + canvas.toDataURL() + ')';
      void e.offsetHeight;
    }
    return positions;
  });
  assert.equal(offsets[0], offsets[1]);
  assert.ok(offsets[2] > offsets[0]);
  await page.waitForFunction(() => document.getElementById('inside').offsetHeight > 18);
  const rows = await page.evaluate(() => Array.from(document.querySelectorAll('div[id]'), el => {
    const r = el.getBoundingClientRect();
    return [el.firstElementChild.getBoundingClientRect().x - r.x, r.y, r.height];
  }));
  assert.deepEqual(rows, [[23, 54, 28], [0, 82, 28]]);
  const rgb = colors(await page.screenshot(), 200, 180);
  for (const [x, y] of [[40, 54], [17, 82]]) {
    for (let j = y; j < y + 24; j++) for (let i = x; i < x + 16; i++) {
      const start = (j * 200 + i) * 3;
      assert.deepEqual([...rgb.subarray(start, start + 3)], [0, 255, 0]);
    }
  }
};

T.columnFragments = async ({page}) => {
  // Both positioned children use the outer span, even when the last
  // line is in another column and hasn't been placed yet.
  await page.setContent(`<!doctype html><style>
    body { margin:0 }
    main { columns:2; column-gap:16px; column-fill:auto; width:176px; height:60px; font:0/20px sans-serif }
    span { position:relative }
    b { display:inline-block; width:48px; height:20px; vertical-align:top }
    div { height:20px }
    i { position:absolute; inset:0 }
  </style><main><b style="width:12px"></b><span><i></i><b></b><br><div></div><b></b><br><b></b><br><b></b><br><b></b><i></i></span></main>`);
  const pieces = await page.evaluate(() => Array.from(document.querySelectorAll('i'),
    el => Array.from(el.getClientRects(), r => [r.x, r.y, r.width, r.height])));
  // Zero font size puts the inline edges halfway down the outer lines.
  const expected = [[12, 10, 36, 50], [108, 0, 36, 50]];
  assert.deepEqual(pieces, [expected, expected]);
  // The gutter stays outside the hit area, including after reflow.
  const actual = await page.evaluate(() => {
    const main = document.querySelector('main');
    const target = document.querySelector('i:last-child');
    function probe() {
      const hit = x => document.elementFromPoint(x, 25) === target;
      return [20, 85, 110, 150, 180].map(hit);
    }
    const before = probe();
    main.style.width = '216px';
    main.style.columnGap = '56px';
    const wider = probe();
    main.style.direction = 'rtl';
    return [before, wider, probe()];
  });
  assert.deepEqual(actual, [
    [true, false, true, false, false],
    [true, false, false, true, true],
    [false, false, false, false, true],
  ]);
};

T.layoutMode = async ({page,context}) => {
  if (real) return;
  const c = await context.newCDPSession(page);
  const {targetInfo:{targetId}} = await c.send('Target.getTargetInfo');
  const get = (targetId) => c.send('Kitesurf.getLayoutMode', {targetId});
  const set = (mode,targetId) => c.send('Kitesurf.setLayoutMode', {mode,targetId});
  const html = '<!doctype html><style>h1{height:72px}p{margin:0}.skip{display:none}</style>' +
    '<h1>Heading</h1><p>First <span id=s>word</span></p><div class=skip>hidden</div><div id=d>next</div>';
  assert.deepEqual(await get(), {mode:'full'});
  await page.setContent(html);
  const exact = await page.evaluate(() => document.querySelector('h1').offsetHeight);
  assert.equal(exact, 72);
  let other;
  try {
    const changed = await set('OFF');
    assert.equal(changed.scope,'browser');
    assert.ok(changed.targets.includes(targetId));
    assert.deepEqual(await get(targetId), {mode:'off'});
    const values = await page.evaluate(() => {
      const [h,p,s,d] = ['h1','p','#s','#d'].map(name => document.querySelector(name).getBoundingClientRect());
      const hit = document.elementFromPoint(s.x+2,s.y+2);
      const hidden = document.querySelector('.skip');
      const h0 = hidden.getBoundingClientRect().height;
      hidden.className = '';
      return [h.height > 0 && h.height < 72,p.top >= h.bottom,d.top >= p.bottom,
        s.top === p.top && s.x > p.x,hit?.id,h0,hidden.clientHeight>0,
        document.querySelector('#d').getBoundingClientRect().y > d.y];
    });
    assert.deepEqual(values,[true,true,true,true,'s',0,true,true]);
    assert.equal(JSON.parse((await c.send('Kitesurf.getSceneStats',{targetId})).statsJson).opCount,0);
    await assert.rejects(c.send('Page.captureScreenshot'),/requires full layout/);
    await assert.rejects(c.send('Page.printToPDF'),/requires full layout/);
    other = await context.newPage();
    await other.goto('data:text/html,'+encodeURIComponent(html));
    const height = p => p.evaluate(() => document.querySelector('h1').offsetHeight);
    assert.ok(await height(other) < 72);
    await page.setContent(html+'<iframe srcdoc="<h1 style=height:72px>child</h1>"></iframe>');
    const child = page.frames()[1];
    assert.ok(await height(child) < 72);
    assert.deepEqual(await set('full',targetId), {mode:'full',scope:'target',targetId});
    assert.equal(await height(page),exact);
    assert.equal(await height(child),exact);
    assert.ok((await c.send('Page.captureScreenshot')).data.length > 100);
    assert.deepEqual(await get(), {mode:'off'});
    assert.ok(await height(other) < 72);
    assert.deepEqual(await get('missing'),{mode:'off',error:'target not found'});
    assert.equal((await set('full','missing')).error,'target not found');
    await set('0',targetId);
    await page.goto('data:text/html,'+encodeURIComponent(html));
    assert.ok(await height(page) < 72);
    await set('full');
    assert.deepEqual([await height(page), await height(other)], [72,72]);
  } finally {
    await set('full');
    await other?.close();
    await c.detach();
  }
};

T.pageDiagnostics = async ({page,context}) => {
  if (real) return;
  await page.goto(base+'/');
  const c = await context.newCDPSession(page);
  const {targetInfo:{targetId}} = await c.send('Target.getTargetInfo');
  const get = method => c.send('Kitesurf.'+method, {targetId});
  assert.equal((await get('getSessionInfo')).sessionId, (await get('getConnectionInfo')).connectionId);
  const {phases} = await get('getNavigatePhases');
  assert.ok(phases.responseMs >= 0 && phases.commitMs >= 0 && phases.domContentLoadedMs <= phases.loadMs, JSON.stringify(phases));
  const before = await get('getPageState');
  assert.equal(before.href, base+'/');
  await page.evaluate(() => {
    document.title = 'Diagnostics';
    document.body.style.height = '2400px';
    document.body.append('abc');
    scrollTo(0,100);
  });
  const state = await get('getPageState');
  assert.equal(state.title, 'Diagnostics');
  assert.ok(state.seq > before.seq && state.scrollY === 100, JSON.stringify(state));
  const scene = await get('getSceneStats');
  const stats = JSON.parse(scene.statsJson);
  assert.equal(scene.scrollY,state.scrollY);
  assert.ok(stats.opCount > 0 && stats.opsByKind.fragment > 0);
  assert.equal(Object.values(stats.opsByKind).reduce((a,b) => a+b),stats.opCount);
  await page.evaluate(async () => {
    const face = new FontFace('Panel','url(/LiberationSans-Regular.ttf)');
    document.fonts.add(face);
    await face.load();
  });
  const families = JSON.parse((await get('getFontFaces')).json);
  assert.equal(families.find(f => f.family === 'Panel').faces[0].weight,400);
  assert.equal(families.find(f => f.family === 'Liberation Sans').faceCount,4);
  assert.deepEqual(await get('resetMemprof'),{ok:true});
  await c.send('HeapProfiler.collectGarbage');
  const memory = JSON.parse((await get('getMemprofDump')).json);
  assert.ok(memory.deltaCollections > 0 && memory.domNodes > 0);
  const second = await context.newPage();
  try {
    await second.setContent('<title>Other</title>');
    const client = await context.newCDPSession(second);
    const id = (await client.send('Target.getTargetInfo')).targetInfo.targetId;
    assert.equal((await c.send('Kitesurf.getPageState', {targetId:id})).title, 'Other');
    const all = (await c.send('Kitesurf.getNavigatePhases')).byTarget;
    assert.deepEqual(all[targetId],phases);
    assert.equal(all[id],null);
    assert.deepEqual((await c.send('Kitesurf.getSceneStats',{targetId:'missing'})), {error:'target not found'});
  } finally { await second.close(); }
};

T.resizableStorage = async ({page, context}) => {
  const c = await context.newCDPSession(page);
  const storage = async () => {
    await c.send('HeapProfiler.collectGarbage');
    return (await c.send('Runtime.getHeapUsage')).backingStorageSize;
  };
  const start = await storage();
  await page.evaluate(() => {
    const b = new ArrayBuffer(4096, {maxByteLength: 64 * 1024 * 1024});
    const live = new Uint8Array(b);
    live[0] = 23;
    live[4095] = 42;
    globalThis.buffers = {b, live, fixed: new DataView(b, 4094, 2), copy: structuredClone(b)};
  });
  assert.ok(await storage() - start < 1024 * 1024, 'allocated the capacity of both buffers');
  await page.evaluate(() => {
    buffers.b.resize(8 * 1024 * 1024);
    buffers.live[1000000] = 72;
  });
  assert.ok(await storage() - start >= 8 * 1024 * 1024);
  assert.deepEqual(await page.evaluate(() => {
    const {b, live, fixed, copy} = buffers;
    const before = [live.length, fixed.getUint8(1), live[1000000], live[1000001]];
    b.resize(21);
    copy.resize(70000);
    new Uint8Array(copy)[69999] = 97;
    return before;
  }), [8388608, 42, 72, 0]);
  assert.ok(await storage() - start < 1024 * 1024, 'retained a large truncated suffix');
  assert.deepEqual(await page.evaluate(() => {
    const {b, live, fixed, copy} = buffers;
    b.resize(4096);
    const revived = fixed.getUint8(1);
    const moved = b.transfer();
    moved.resize(1000001);
    const dest = new Uint8Array(moved);
    return [revived, live.length, dest[0], dest[1000000], moved.maxByteLength,
      new Uint8Array(copy)[4095], new Uint8Array(copy)[69999]];
  }), [0, 0, 23, 0, 67108864, 42, 97]);
};

T.heapUsage = async ({page,context}) => {
  await page.setContent('<main>memory</main><iframe srcdoc="<p>child</p>"></iframe>');
  const c = await context.newCDPSession(page);
  const usage = () => c.send('Runtime.getHeapUsage');
  await c.send('HeapProfiler.collectGarbage');
  const start = await usage();
  const handle = await page.evaluateHandle(() => {
    const bytes = new Uint8Array(4 * 1024 * 1024);
    bytes[bytes.length-1] = 71;
    return bytes;
  });
  const state = await page.evaluateHandle(() => {
    const word = /[a-z]+/gi;
    word.exec('One TWO');
    return {word, iter: 'abcd'.matchAll(/[a-z]/g)};
  });
  // Both replies must survive compaction of earlier, already settled calls.
  const wait = name => c.send('Runtime.evaluate', {
    expression: `new Promise((resolve, reject) => window.${name} = {resolve, reject})`,
    awaitPromise: true, returnByValue: true
  });
  const a = wait('pendingA'), b = wait('pendingB');
  await c.send('HeapProfiler.collectGarbage');
  await page.evaluate(() => pendingB.reject('second'));
  assert.ok((await b).exceptionDetails);
  await c.send('HeapProfiler.collectGarbage');
  await page.evaluate(() => pendingA.resolve(42));
  assert.equal((await a).result.value,42);
  const held = await usage();
  assert.ok(held.usedSize > 0 && held.totalSize >= held.usedSize);
  assert.ok(held.backingStorageSize >= start.backingStorageSize + 4000000);
  await c.send('HeapProfiler.collectGarbage');
  assert.equal(await handle.evaluate(a => a[a.length-1]),71);
  assert.deepEqual(await state.evaluate(({word, iter}) =>
    [word.exec('One TWO')[0], ...Array.from(iter, m => m[0])]), ['TWO','a','b','c','d']);
  await state.dispose();
  await handle.dispose();
  await c.send('HeapProfiler.collectGarbage');
  const end = await usage();
  assert.ok(end.backingStorageSize < held.backingStorageSize - 4000000);
  if (!real) {
    const {targetInfo:{targetId}} = await c.send('Target.getTargetInfo');
    const stats = () => c.send('Kitesurf.getMemoryStats', {targetId,resetPeak:true});
    const before = await stats();
    assert.ok(before.peakSize >= held.totalSize && before.domNodes > 4);
    assert.ok(!before.frames,'shared engine was counted twice');
    const collection = await c.send('Kitesurf.boaForceCollect', {targetId});
    assert.ok(collection.beforeBytes >= collection.afterBytes && collection.afterBytes > 0);
    const after = await stats();
    assert.ok(after.collections > before.collections && after.peakSize < before.peakSize);
    const all = await c.send('Kitesurf.getMemoryStats');
    assert.ok(all.total.bytes >= all.byTarget[targetId].totalSize);
    assert.equal((await c.send('Kitesurf.getMemoryStats',{targetId:'missing'})).error,'target not found');
  }
  await c.detach();
};

T.allDeclaration = async ({page}) => {
  await page.setContent('<style>div {color:red;width:71px}</style><div></div>');
  const states = await page.evaluate(() => {
    const el = document.querySelector('div'), s = el.style, result = [];
    const read = () => result.push([s.length,s.item(0),s.all,s.width,s.color,s.getPropertyPriority('all'),
      getComputedStyle(el).color,getComputedStyle(el).width]);
    s.cssText='all:initial'; read();
    s.width='11px'; read();
    s.removeProperty('width'); read();
    s.cssText='all:initial!important;color:green'; read();
    s.color='blue'; read();
    s.cssText='width:32px!important;all:initial'; read();
    s.cssText='all:initial;direction:rtl;--x:1'; read();
    return result;
  });
  const initial = [1,'all','initial','initial','initial','','rgb(0, 0, 0)','auto'];
  assert.deepEqual(states,[
    initial, [2,'all','','11px','initial','','rgb(0, 0, 0)','11px'], initial,
    [1,'all','initial','initial','initial','important','rgb(0, 0, 0)','auto'],
    [2,'all','','initial','blue','important','rgb(0, 0, 0)','auto'],
    [2,'all','','32px','initial','','rgb(0, 0, 0)','32px'],
    [3,...initial.slice(1)]
  ]);
};
T.logicalScrollMargins = async ({page}) => {
  await page.setContent('<button></button><div></div><svg><path/></svg>');
  const actual = await page.evaluate(() => {
    const box = document.querySelector('div'), path = document.querySelector('path');
    const margins = text => {
      box.style.cssText = text;
      const s = getComputedStyle(box);
      return [s.scrollMarginTop,s.scrollMarginRight,s.scrollMarginBottom,s.scrollMarginLeft];
    };
    path.style.paintOrder = 'stroke markers fill';
    path.style.paintOrder = 'fill fill';
    return [getComputedStyle(box).appearance, getComputedStyle(document.querySelector('button')).appearance,
      getComputedStyle(path).paintOrder,
      margins('scroll-margin:1px 2px 3px 4px'),
      margins('direction:rtl;scroll-margin-inline:11px 22px'),
      margins('writing-mode:vertical-rl;scroll-margin-block:17px 33px'),
      margins('scroll-margin:3px;scroll-margin-inline-start:5px;scroll-margin-block:initial')];
  });
  assert.deepEqual(actual, ['none','auto','stroke markers',
    ['1px','2px','3px','4px'], ['0px','11px','0px','22px'],
    ['0px','17px','0px','33px'], ['0px','3px','0px','5px']]);
};

T.positionedInsets = async ({page}) => {
  await page.setContent(`<style>body{margin:0}
    section{width:200px;height:120px;padding:8px;position:relative}
    article{width:40px;height:35px;margin:2px 6px}
    aside{width:10px;height:8px;position:absolute;margin:4px}</style>
    <section><article></article><aside></aside><article></article></section>`);
  const actual = await page.evaluate(() => {
    const parent = document.querySelector('section'), box = document.querySelector('aside');
    const read = () => {
      const s = getComputedStyle(box);
      return [s.top,s.right,s.bottom,s.left];
    };
    const position = (mode,dir) => {
      parent.style.cssText = 'writing-mode:'+mode+';direction:'+dir;
      return [...Array.from(parent.children, el => [el.offsetLeft,el.offsetTop]), ...read()];
    };
    const samples = [position('vertical-rl','rtl'),position('vertical-lr','ltr'),position('horizontal-tb','ltr')];
    box.style.cssText = 'left:25%;bottom:calc(50% - 1px);transform:translateX(10px)';
    samples.push(read());
    box.style.top = '20.7px';
    samples.push(read());
    return samples;
  });
  assert.deepEqual(actual, [
    [[162,91],[142,116],[116,91],'112px','60px','8px','138px'],
    [[14,10],[64,12],[60,10],'8px','138px','112px','60px'],
    [[14,10],[12,51],[14,47],'47px','190px','73px','8px'],
    ['53px','144px','67px','54px'], ['20.7px','144px','67px','54px']
  ]);
};

T.randomAnimation = async ({page}) => {
  await page.setContent(`<!doctype html><style>
    div {
      position: relative; --base: 10px;
      margin-left: random(--shared, 10px, 30px);
      margin-top: random(--shared, var(--base), calc(var(--base) + 20px));
      animation: slide 2000ms linear both paused;
    }
    @keyframes slide {
      from { left: random(10px, 20px) }
      to { left: random(90px, 100px) }
    }
  </style><div></div><div></div>`);
  const result = await page.evaluate(async () => {
    const [el, sibling] = document.querySelectorAll('div');
    const style = getComputedStyle(el);
    const read = () => [style.marginLeft, style.marginTop, getComputedStyle(sibling).marginLeft].map(parseFloat);
    const before = read();
    el.style.setProperty('--base','60px');
    const after = read();
    const animation = el.getAnimations()[0];
    const sample = t => { animation.currentTime = t; return parseFloat(style.left); };
    const start = sample(0), end = sample(2000), mid = sample(1000), repeat = sample(0);
    animation.play();
    await animation.ready;
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    return {before,after,start,end,mid,repeat,time:animation.currentTime,running:parseFloat(style.left)};
  });
  const {before,after,start,end,mid,repeat,time,running} = result;
  assert.ok(before[0] >= 10 && before[0] <= 30);
  assert.deepEqual(before, [before[0],before[0],before[0]]);
  assert.ok(Math.abs(after[1] - before[1] - 50) < .02);
  assert.equal(after[0],before[0]);
  assert.equal(after[2],before[2]);
  assert.ok(start >= 10 && start <= 20 && end >= 90 && end <= 100);
  assert.equal(start,repeat);
  assert.ok(Math.abs(end - start - 80) < .02);
  assert.ok(Math.abs(mid - (start + end)/2) < .02);
  assert.ok(time > 0 && Math.abs(running - (start + (end - start) * time / 2000)) < .1);
};

T.anchorInvoker = async ({page}) => {
  await page.setContent(`<!doctype html><style>
    body { margin: 0 }
    section { position: relative; left: 30px; top: 20px }
    button { position: absolute; width: 80px; height: 40px; left: 50px; top: 20px }
    #second { left: 210px; top: 90px }
    [popover] { position: absolute; inset: auto; margin: 0; padding: 0; border: 0;
      width: 60px; height: 30px; position-area: bottom center }
  </style><section><button></button><button id="second"></button><aside popover></aside></section>`);
  const states = await page.evaluate(() => {
    const [first, second] = document.querySelectorAll('button');
    const panel = document.querySelector('aside');
    const read = () => [panel.offsetParent === null, panel.offsetLeft, panel.offsetTop,
                        panel.getBoundingClientRect().left];
    panel.showPopover({source:first});
    const seen = [read()];
    first.style.left = '75px';
    seen.push(read());
    panel.hidePopover();
    panel.showPopover({source:second});
    seen.push(read());
    return seen;
  });
  assert.deepEqual(states, [[true,90,80,90],[true,115,80,115],[true,250,150,250]]);
};

T.anchorConstraints = async ({page}) => {
  await page.setContent(`<!doctype html><style>
    section { position: relative; width: 140px; height: 100px }
    i { position: absolute; left: 100px; height: 10px; width: 120px; position-try-fallbacks: --fit }
    @position-try --fit { left: var(--start); max-width: 40px; min-height: 20px }
  </style><section><i style="--start: 30px"></i><i style="--start: 60px"></i></section>`);
  const states = await page.evaluate(async () => {
    const [a, b] = document.querySelectorAll('i');
    const map = a.computedStyleMap();
    const read = () => [map.get('left').value, map.get('width').value, a.offsetWidth,
      getComputedStyle(a).minHeight, a.offsetHeight, b.offsetLeft];
    const seen = [read()];
    a.style.setProperty('--start', '45px');
    seen.push(read());
    const frame = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    await frame();
    // Both positions fit now. Only the redisplayed box loses its previous choice.
    a.hidden = true;
    document.querySelector('section').style.width = '300px';
    await frame();
    a.hidden = false;
    await frame();
    seen.push(read());
    return seen;
  });
  assert.deepEqual(states, [[30,120,40,'20px',20,60],[45,120,40,'20px',20,60],[100,120,120,'0px',10,60]]);
};

T.anchorFallback = async ({page}) => {
  await page.setContent(`<!doctype html><style>
    section { position: relative; width: 320px; height: 300px }
    button { position: absolute; top: 60px; left: 80px; width: 80px; height: 60px; anchor-name: --button }
    aside { position: absolute; position-anchor: --button; width: 60px; height: 160px;
            position-area: top center; position-try-fallbacks: flip-block }
  </style><section><button></button><aside></aside></section>`);
  const states = await page.evaluate(async () => {
    const button = document.querySelector('button'), panel = document.querySelector('aside');
    const frame = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const read = () => [panel.offsetLeft, panel.offsetTop, panel.offsetWidth, panel.offsetHeight];
    await frame();
    const seen = [read()];
    // A synchronous read in the middle of a frame mustn't replace the
    // last displayed fallback when neither side has enough space.
    button.style.top = '175px';
    seen.push(read());
    button.style.top = '115px';
    await frame();
    seen.push(read());
    button.style.top = '175px';
    await frame();
    seen.push(read());
    // An oversized panel is still centered on the anchor if it fits
    // within the outer container.
    panel.style.width = '120px';
    seen.push(read());
    return seen;
  });
  assert.deepEqual(states, [[90,120,60,160],[90,15,60,160],[90,140,60,160],[90,15,60,160],[60,15,120,160]]);
};

// A new global makes compiled code take the slower way out of an append.
// The page must still count as changed, or the element is never styled.
T.compiledAppendGeometry = async ({page}) => {
  await page.setContent('<!doctype html><body></body>');
  const wrong = await page.evaluate(() => {
    const wrong = [];
    const add = (i) => {
      const el = document.createElement('div');
      el.style.width = '50px';
      if (i % 3 === 2) window[`added${i}`] = i;
      document.body.append(el);
      if (el.offsetWidth !== 50) wrong.push([i, el.offsetWidth]);
    };
    for (let i = 0; i < 40; i++) add(i);
    return wrong;
  });
  assert.deepEqual(wrong, []);
};
T.anchorMutationGeometry = async ({page}) => {
  await page.setContent(`<!doctype html><style>
    section { position: relative; width: 300px; height: 150px; }
    #source { position: absolute; anchor-name: --source; left: 40px; top: 20px; width: 30px; height: 20px; }
    #probe { position: absolute; left: anchor(--source right, 13px); top: 0; width: 12px; height: 12px; }
  </style><section><div id="source"></div><div id="probe"></div></section>`);
  const states = await page.evaluate(() => {
    const source = document.querySelector('#source'), probe = document.querySelector('#probe');
    const read = () => [probe.offsetLeft, getComputedStyle(probe).left];
    const seen = [read()];
    source.style.left = '60px';
    seen.push(read());
    source.style.display = 'none';
    seen.push(read());
    source.style.left = '80px';
    seen.push(read());
    source.style.display = '';
    seen.push(read());
    source.style.anchorName = '--other';
    seen.push(read());
    source.style.anchorName = '';
    seen.push(read());
    source.remove();
    seen.push(read());
    probe.before(source);
    seen.push(read());
    return seen;
  });
  const expected = [70,90,13,13,110,13,110,13,110].map(x => [x, x+'px']);
  console.log('anchor mutation geometry', JSON.stringify(states));
  if (!real) assert.deepEqual(states, expected);
};

T.anchorInvalidation = async ({page}) => {
  // A shadow stylesheet positions both its host and the light DOM child.
  // Compare CSSOM edits to the same rules in a newly parsed document.
  const rule = left => `@position-try --fit { left: ${left}px }`;
  const markup = (left, inner) => `<!doctype html><style>
    body { margin: 0 }
    #host { width: 200px; height: 100px }
    #probe { position: absolute; left: anchor(--target right, 37px) }
  </style><div id="host"><template shadowrootmode="open"><style>
    :host, ::slotted(div) { position: absolute; left: 99999px; position-try-fallbacks: --fit }
    i { display: block; width: 30px; anchor-name: --target }
    ${left ? rule(left) : ''}
  </style><slot></slot>${inner ? '<i></i>' : ''}</template><div></div></div><div id="probe"></div>`;
  const read = () => page.evaluate(() => {
    const host = document.querySelector('#host');
    return [host.offsetLeft, host.firstElementChild.offsetLeft, document.querySelector('#probe').offsetLeft];
  });
  const states = [[0,false], [50,true], [90,false], [0,true]];
  await page.setContent(markup(...states[0]));
  const incremental = [await read()];
  for (const [left, inner] of states.slice(1)) {
    await page.evaluate(({css,inner}) => {
      const root = document.querySelector('#host').shadowRoot;
      const sheet = root.styleSheets[0];
      if (sheet.cssRules.length > 2) sheet.deleteRule(2);
      if (css) sheet.insertRule(css,2);
      if (inner) root.append(document.createElement('i'));
      else root.querySelector('i').remove();
    }, {css:left ? rule(left) : '',inner});
    incremental.push(await read());
  }
  for (const [index,[left,inner]] of states.entries()) {
    await page.setContent(markup(left,inner));
    const fresh = await read();
    assert.deepEqual(fresh, [left || 99999, left || 99999, 37]);
    assert.deepEqual(incremental[index], fresh);
  }
  // Sampling a paused effect must drop an unresolved anchor to auto
  // even when an underlying rule sets a nonzero inset.
  const scene = anchor => `<!doctype html><style>
    body { margin: 0 }
    #target { position: absolute; top: 60px; height: 20px; anchor-name:${anchor} }
    #probe { position: absolute; top: 42px; animation: sample 1s linear paused both }
    @keyframes sample { from {top: anchor(--target top)} to {top: anchor(--target bottom)} }
  </style><div id="target"></div><div id="probe"></div>`;
  const sample = time => page.evaluate(ms => {
    const probe = document.querySelector('#probe');
    probe.getAnimations()[0].currentTime = ms;
    return probe.offsetTop;
  }, time);
  await page.setContent(scene('none'));
  for (const name of ['none','--target','none']) {
    await page.evaluate(n => { document.querySelector('#target').style.anchorName = n; }, name);
    const positions = [await sample(0), await sample(500), await sample(1000)];
    assert.deepEqual(positions, name === 'none' ? [0,0,0] : [60,70,80]);
  }
};

// Use the three expected-pass #43 WPT documents as data. The full WPT
// runner separately runs the original harness assertions and scripts.
if (only.includes('anchorWptInvalidation')) T.anchorWptInvalidation = async ({page,context}) => {
  assert(process.env.WPT_SRC, 'Set WPT_SRC to the manifest checkout');
  const fixture = async name => {
    const text = await readFile(join(process.env.WPT_SRC, 'css/css-anchor-position', name+'.html'), 'utf8');
    const html = text.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
    assert(!/<script\b/i.test(html));
    return html;
  };
  const check = async (name, html, read, expected) => {
    const incremental = await page.evaluate(read);
    const fresh = await context.newPage();
    try {
      await fresh.setContent(html);
      const parsed = await fresh.evaluate(read);
      console.log(name, JSON.stringify({incremental,parsed}));
      assert.deepEqual(incremental, parsed, name+' differs from a fresh page');
      assert.deepEqual(parsed, expected, name+' wrong geometry');
    } finally { await fresh.close(); }
  };

  const lower = await fixture('anchor-name-shadow-lower-tree');
  const left = () => {
    const e = document.querySelector('#anchored');
    return [e.offsetLeft, getComputedStyle(e).left];
  };
  await page.setContent(lower);
  await check('lower tree', lower, left, [37,'37px']);
  const outer = '<div id="outer" style="anchor-name:--lower-anchor;width:70px"></div>';
  await page.evaluate(text => document.querySelector('#host').insertAdjacentHTML('beforebegin', text), outer);
  const both = lower.replace('<div id="host">', outer+'<div id="host">');
  await check('outer wins', both, left, [78,'78px']);
  await page.evaluate(() => document.querySelector('#outer').remove());
  await check('outer removed', lower, left, [37,'37px']);

  const rule = await fixture('at-position-try-invalidation-shadow-dom');
  // Start a new document for each WPT. Reopening an existing document
  // with document.write can disable declarative shadow root parsing.
  await page.goto('about:blank');
  await page.setContent(rule);
  const offsets = () => ['host','slotted'].map(id => document.getElementById(id).offsetLeft);
  await check('before insert', rule, offsets, [999999,999999]);
  const css = '@position-try --pf { left: 100px; }';
  await page.evaluate(text => document.querySelector('#host').shadowRoot.styleSheets[0].insertRule(text,0), css);
  await check('rule inserted', rule.replace('::slotted', css+' ::slotted'), offsets, [100,100]);
  await page.evaluate(() => document.querySelector('#host').shadowRoot.styleSheets[0].deleteRule(0));
  await check('rule deleted', rule, offsets, [999999,999999]);

  const anim = await fixture('anchor-animation-iacvt');
  const source = '<div id="source" style="position:absolute;top:60px;height:20px;anchor-name:--unknown"></div>';
  const sampled = () => {
    const e = document.querySelector('#anchored');
    const motion = e.getAnimations()[0];
    motion.pause();
    return [0,4999500,9998999].map(ms => {
      motion.currentTime = ms;
      return [e.offsetTop, getComputedStyle(e).top];
    });
  };
  await page.goto('about:blank');
  await page.setContent(anim);
  const auto = [[0,'0px'],[0,'0px'],[0,'0px']];
  await check('invalid keyframes', anim, sampled, auto);
  await page.evaluate(text => document.querySelector('#cb').insertAdjacentHTML('afterbegin', text), source);
  await check('valid keyframes', anim.replace('<div id=cb>', '$&'+source), sampled, [[60,'60px'],[70,'70px'],[80,'80px']]);
  await page.evaluate(() => document.querySelector('#source').remove());
  await check('invalidated keyframes', anim, sampled, auto);
};

T.anchorSlottedScope = async ({page}) => {
  // One rule positions a shadow child and a slotted light DOM child.
  // Only the former can see the shadow tree's named candidates.
  const rule = '@position-try --fit { left: anchor(--a right, 37px); width: anchor-size(--a width, 11px) }';
  const markup = (css, widths) => `<!doctype html><style>body {margin:0}</style>
    <div id="host"><template shadowrootmode="open"><style>
      i { display:block; height:8px; anchor-name:--a }
      #embedded, ::slotted(div) { position:absolute; left:99999px; width:9px; position-try-fallbacks:--fit }
      ${css}
    </style>${widths.map(w => `<i style="width:${w}px"></i>`).join('')}<slot></slot><div id="embedded"></div></template>
    <div id="probe"></div></div>`;
  const read = () => page.evaluate(() => {
    const e = document.querySelector('#probe');
    const inner = document.querySelector('#host').shadowRoot.querySelector('#embedded');
    return [e.offsetLeft,e.offsetWidth,inner.offsetLeft,inner.offsetWidth];
  });
  await page.setContent(markup('', [60,85]));
  const warm = [await read()];
  await page.evaluate(css => document.querySelector('#host').shadowRoot.styleSheets[0].insertRule(css,2), rule);
  warm.push(await read());
  for (let i=0; i<2; ++i) {
    await page.evaluate(() => {
      const candidates = document.querySelector('#host').shadowRoot.querySelectorAll('i');
      candidates[candidates.length-1].remove();
    });
    warm.push(await read());
  }
  await page.evaluate(() => document.querySelector('#host').shadowRoot.styleSheets[0].deleteRule(2));
  warm.push(await read());
  const fresh=[];
  for (const [css,widths] of [['',[60,85]],[rule,[60,85]],[rule,[60]],[rule,[]],['',[]]]) {
    await page.goto('about:blank');
    await page.setContent(markup(css,widths));
    fresh.push(await read());
  }
  console.log('slotted scope', JSON.stringify({warm,fresh}));
  assert.deepEqual(warm,fresh);
  assert.deepEqual(fresh,[[99999,9,99999,9],[37,11,85,85],[37,11,60,60],[37,11,37,11],[99999,9,99999,9]]);
};

T.anchorRuleOrder = async ({page}) => {
  // All of these placements fit. Inserting the larger option should
  // move the box even though the base position still fits.
  const css = '@position-try --fit { left: 30px; top: 60px }';
  const markup = (rule,order) => `<!doctype html><style>
    section { position:relative; width:200px; height:150px }
    div { position:absolute; width:20px; height:10px; left:90px; top:20px; position-try:${order} --fit }
    ${rule}
  </style><section><div></div></section>`;
  const read = () => {
    const e = document.querySelector('div');
    return [e.offsetLeft,e.offsetTop];
  };
  await page.setContent(markup('','most-width'));
  // Keep edits in one task. Crossing a rendering opportunity between
  // reads can record a last successful option in the reference browser.
  const warm = await page.evaluate(text => {
    const e = document.querySelector('div');
    const snapshot = () => [e.offsetLeft,e.offsetTop];
    const seen = [snapshot()];
    document.styleSheets[0].insertRule(text,2);
    seen.push(snapshot());
    e.style.positionTryOrder='most-height';
    seen.push(snapshot());
    e.style.positionTryOrder='most-width';
    seen.push(snapshot());
    document.styleSheets[0].deleteRule(2);
    seen.push(snapshot());
    return seen;
  },css);
  const fresh=[];
  for (const [rule,order] of [['','most-width'],[css,'most-width'],[css,'most-height'],[css,'most-width'],['','most-width']]) {
    await page.setContent(markup(rule,order));
    fresh.push(await page.evaluate(read));
  }
  console.log('position-try order', JSON.stringify({warm,fresh}));
  assert.deepEqual(warm, fresh);
  assert.deepEqual(fresh, [[90,20],[30,60],[90,20],[30,60],[90,20]]);
};

T.anchorRulePriority = async ({page}) => {
  const css = '@position-try --fit { left:50px; top:50px; width:40px }';
  const markup = rule => `<!doctype html><style>
    section { position: relative; width:100px; height:100px }
    div { position:absolute; left:10px !important; top:0; width:150px; height:10px;
          position-try-fallbacks:--fit; animation:move 1s linear paused both }
    @keyframes move { from { top:20px } to { top:40px } }
    ${rule}
  </style><section><div></div></section>`;
  const sample = () => page.evaluate(() => {
    const e = document.querySelector('div');
    const motion = e.getAnimations()[0];
    return [0,500,1000].map(ms => {
      motion.currentTime = ms;
      return [e.offsetLeft,e.offsetTop,e.offsetWidth];
    });
  });
  await page.setContent(markup(''));
  const warm = [await sample()];
  await page.evaluate(text => document.styleSheets[0].insertRule(text,3), css);
  warm.push(await sample());
  await page.evaluate(() => document.styleSheets[0].deleteRule(3));
  warm.push(await sample());
  const fresh = [];
  for (const rule of ['',css,'']) {
    await page.setContent(markup(rule));
    fresh.push(await sample());
  }
  console.log('position-try priority', JSON.stringify({warm,fresh}));
  assert.deepEqual(warm, fresh);
  assert.deepEqual(fresh, [150,40,150].map(w => [20,30,40].map(top => [10,top,w])));
};

T.cssConditions = async ({page}) => {
  await page.setContent(`<!doctype html><style>
    section { --size: 2em; font-size: 15px }
    @container style(25px < --size <= 30px) { span { --mode: large } }
    span {
      --choice: if(style(--mode: large) and supports(display: grid): attr(data-width type(<length>), 13px);
                   else: if(media(width > 1px): 8px; else: var(--choice)));
      display: block;
      width: var(--choice);
      --time: if(style(1000ms = 1s): same; else: different);
    }
  </style><section><span data-width="36px"></span></section>`);
  assert.deepEqual(await page.evaluate(() => {
    const el = document.querySelector('span'), style = getComputedStyle(el);
    const values = () => [style.width, style.getPropertyValue('--time')];
    const snapshots = [values()];
    el.setAttribute('data-width', 'attr(data-width type(<length>), 9px)');
    snapshots.push(values());
    el.parentElement.style.setProperty('--size', '31px');
    snapshots.push(values());
    return snapshots;
  }), [['36px','same'], ['13px','same'], ['8px','same']]);
};
T.pausedEffects = async ({page}) => {
  await page.setContent('<div></div><div></div><div></div>');
  const samples = await page.evaluate(() => {
    const [first, second, clock] = document.querySelectorAll('div');
    const seek = (el, frames, t) => {
      const animation = el.animate(frames, {duration:100, fill:'both'});
      animation.pause();
      animation.currentTime = t;
      return animation;
    };
    const original = seek(first, {opacity:[0,1]}, 25);
    const other = seek(clock, {color:['rgb(20,30,40)', 'rgb(170,180,190)']}, 57);
    const read = () => [first, second].map(el => [getComputedStyle(el).opacity, el.getAnimations().length]);
    const results = [read(), getComputedStyle(clock).color];
    other.effect.setKeyframes({color:['rgba(124,171,14,0.1)', 'rgba(112,15,34,0.2)']});
    other.currentTime = 52;
    results.push(getComputedStyle(clock).color);
    const top = seek(first, {opacity:[1,0]}, 40);
    results.push(read());
    original.currentTime = 75;
    top.effect.target = second;
    results.push(read());
    other.cancel();
    top.cancel();
    results.push(read());
    original.effect.setKeyframes({opacity:[1,0]});
    results.push(read());
    original.cancel();
    results.push(read());
    return results;
  });
  assert.deepEqual(samples, [
    [['0.25',1], ['1',0]], 'rgb(106, 116, 126)', 'rgba(116, 65, 28, 0.153)',
    [['0.6',2], ['1',0]], [['0.75',1], ['0.6',1]],
    [['0.75',1], ['1',0]], [['0.25',1], ['1',0]], [['1',0], ['1',0]]
  ]);
};

T.shapeAnimation = async ({page}) => {
  await page.setContent(`<!doctype html><main style="position:absolute;inset:0 auto auto 0;
    width:200px;aspect-ratio:1 / sin(60deg);background:green;
    clip-path:polygon(round 50px, 0 0,100% 0,100% 100%,0 100%)"></main>`);
  const result = await page.evaluate(() => {
    const el = document.querySelector('main');
    const sample = (from, to) => {
      const animation = el.animate({clipPath:[from, to]}, {duration:100, fill:'both'});
      animation.pause();
      animation.currentTime = 25;
      const value = getComputedStyle(el).clipPath;
      animation.cancel();
      return value;
    };
    return [
      Math.round(el.getBoundingClientRect().height),
      document.elementFromPoint(2, 2) === el, document.elementFromPoint(20, 20) === el,
      sample('inset(20px)', 'inset(40%)'),
      sample('circle(10px at 25px 75%)', 'circle(50px at 50px center)'),
      sample('inset(20% 40% 50% 60% round 8% 2px)', 'inset(40% 50% 60% 70%)'),
      sample('polygon(10px 20px,50px 70%)', 'polygon(20% 30px,40% 50px)'),
      sample('inset(20px)', 'inset(40px) padding-box'),
      sample('path("m10 20 h50 v5 z l5 -10")', 'path("M20 40 H30 V10 Z L40 0")'),
      sample('path("m10 20 a5 10 0 1 0 50 30")', 'path("M10 40 A10 40 30 0 1 20 0")'),
      sample('shape(from 5% 5px, line to 10% 10px)', 'path("m15 15 L20 0")'),
      sample('shape(from 5% 5px, line by 10% 10px)', 'path("m15 15 L20 0")')
    ];
  });
  assert.deepEqual(result, [
    173, false, true,
    'inset(calc(10% + 15px))',
    'circle(20px at 31.25px 68.75%)',
    'inset(25% 42.5% 52.5% 62.5% round 6% 1.5px)',
    'polygon(calc(5% + 7.5px) 22.5px, calc(10% + 37.5px) calc(52.5% + 12.5px))',
    'inset(20px)',
    'path("M 12.5 25 H 52.5 V 21.25 Z L 21.25 7.5")',
    'path("M 10 25 A 6.25 17.5 7.5 1 0 50 37.5")',
    'shape(from calc(3.75% + 3.75px) 7.5px, line to calc(7.5% + 5px) 7.5px)',
    'shape(from 5% 5px, line by 10% 10px)'
  ]);
};

T.animationLifecycle = async ({page}) => {
  await page.setContent('<!doctype html><main></main>');
  const result = await page.evaluate(async () => {
    const target = document.querySelector('main');
    const animate = () => target.animate({opacity:[0,1]}, {duration:100000, fill:'both'});
    const a = animate(), ready = a.ready;
    const out = [a.pending, a.startTime];
    a.currentTime = 50000;
    await ready;
    out.push(a.pending, a.currentTime);
    let ended = false;
    const first = a.finished.then(() => { ended = true; });
    a.currentTime = 100000;
    a.currentTime = 50000;
    await Promise.resolve();
    await Promise.resolve();
    out.push(ended);
    a.effect.updateTiming({duration:25000});
    await first;
    out.push(a.playState, a.currentTime);
    const previous = a.finished;
    a.effect.updateTiming({duration:100000});
    out.push(a.finished !== previous);
    a.pause();
    a.currentTime = 25000;
    const above = animate();
    above.pause();
    above.currentTime = 75000;
    a.commitStyles();
    out.push(target.style.opacity, getComputedStyle(target).opacity);
    above.cancel();
    a.cancel();
    out.push(getComputedStyle(target).opacity);
    const b = animate();
    b.currentTime = 125000;
    await b.ready;
    out.push(b.playState, b.currentTime);
    b.cancel();
    return out;
  });
  assert.deepEqual(result, [true,null,false,50000,false,'finished',50000,true,'0.25','0.75','0.25','finished',125000]);
};

T.cssKeyframes = async ({page}) => {
  await page.setContent(`<!doctype html><style>
    @keyframes slide {
      from { margin: 0 }
      50% { margin-left: 10px }
      50% { margin-right: 20px }
      to { margin-left: 40px }
    }
    div { margin-right: 8px; animation: slide 10s ease paused }
  </style><main><div></div></main>`);
  const result = await page.evaluate(() => {
    const n = document.querySelector('div'), a = n.getAnimations()[0];
    const frames = a.effect.getKeyframes();
    const out = frames.map(f => [f.computedOffset, f.marginLeft, f.marginRight]);
    n.parentNode.style.display = 'none';
    out.push(a.playState, n.getAnimations().length);
    return out;
  });
  assert.deepEqual(result, [[0,'0px','0px'],[.5,'10px','20px'],[1,'40px','8px'],'idle',0]);
};

T.frameAnimations = async ({page}) => {
  await page.setContent('<!doctype html><main></main><iframe></iframe>');
  const result = await page.evaluate(async () => {
    const parent = document.querySelector('iframe').contentDocument;
    const frame = document.createElement('iframe');
    parent.body.append(frame);
    const win = frame.contentWindow;
    const div = frame.contentDocument.createElement('div');
    win.document.body.append(div);
    const animation = Element.prototype.animate.call(div, {opacity:[0,1]}, 100000);
    const out = [animation instanceof win.Animation, animation.effect instanceof win.KeyframeEffect,
      animation.timeline === win.document.timeline, win.document.getAnimations().includes(animation)];
    const main = document.querySelector('main');
    let transition = false;
    main.addEventListener('transitionrun', () => { transition = true; });
    main.style.transition = 'opacity 100s';
    getComputedStyle(main).opacity;
    main.style.opacity = '.5';
    const cover = main.animate({opacity:[0,1]}, 100000);
    await Promise.all([animation.ready, cover.ready]);
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    out.push(transition, main.getAnimations().length, win.document.getAnimations().length);
    return out;
  });
  assert.deepEqual(result, [true,true,true,true,false,1,1]);
};

T.pseudoAnimations = async ({page}) => {
  await page.setContent(`<!doctype html><style>
    div { position:relative; left:1px }
    div::before, div::after { content:"x"; position:relative; left:10px }
    div::after { left:30px }
    @keyframes shift { from { left:20px } to { left:100px } }
    .run::before { animation: shift 1s linear -.5s both paused }
    .run::after { animation: shift 1s linear -.25s both paused }
    .gone::before { content:none }
  </style><div></div><div></div>`);
  const result = await page.evaluate(() => {
    const [a,b] = document.querySelectorAll('div');
    const read = n => [getComputedStyle(n).left, getComputedStyle(n,'::before').left,
      getComputedStyle(n,'::after').left, n.getAnimations().length, n.getAnimations({subtree:true}).length];
    const seek = (pseudoElement,end) => {
      const x = a.animate({left:['0px',end+'px']},{duration:1000,fill:'both',pseudoElement});
      x.pause();
      x.currentTime = 500;
      return x;
    };
    const parent = seek(null,30), before = seek(':before',50), after = seek('::after',70);
    const out = [read(a)];
    before.effect.target = b;
    out.push(read(a),read(b));
    before.effect.pseudoElement = '::after';
    out.push(read(b));
    for (const x of [parent,before,after]) x.cancel();
    a.className = 'run';
    out.push(read(a),a.getAnimations({subtree:true}).map(x => [x.effect.target === a,x.effect.pseudoElement]));
    a.className = 'run gone';
    out.push(read(a));
    return out;
  });
  assert.deepEqual(result, [
    ['15px','25px','35px',1,3], ['15px','10px','35px',1,2], ['1px','25px','30px',0,1],
    ['1px','10px','25px',0,1], ['1px','60px','40px',0,2], [[true,'::before'],[true,'::after']],
    ['1px','10px','40px',0,1],
  ]);
};

T.pseudoTransitions = async ({page}) => {
  // A full restyle must retain the previous values of both generated boxes
  // even when a large set of style rows is compacted.
  await page.setContent(`<!doctype html><style>
    i::before, i::after { content:""; display:inline-block; width:10px; height:4px }
    i::after { width:20px }
    .wide i::before, .wide i::after { transition:width 40s linear; width:50px }
  </style><main>${'<i></i>'.repeat(96)}</main>`);
  const result = await page.evaluate(() => {
    const main = document.querySelector('main'), sheet = document.createElement('style');
    document.head.append(sheet);
    const widths = () => [getComputedStyle(main.lastChild,'::before').width,
      getComputedStyle(main.firstChild,'::after').width];
    const list = () => main.getAnimations({subtree:true});
    const out = [widths()];
    main.className = 'wide';
    sheet.textContent = 'main{margin:0}';
    const effects = list();
    for (const a of effects) { a.pause(); a.currentTime = 20000; }
    out.push(effects.length, widths());
    sheet.textContent = 'i::before{content:none}';
    out.push(list().length, widths());
    return out;
  });
  assert.deepEqual(result, [['10px','20px'],192,['30px','35px'],96,['50px','35px']]);
};

T.startingStyle = async ({page}) => {
  await page.setContent(`<!doctype html><style>
    section { transition:background-color 100s steps(2,start); background:white }
    @starting-style { section { background:black } }
  </style><section hidden></section>`);
  const result = await page.evaluate(async () => {
    const n = document.querySelector('section');
    const changed = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const read = () => [getComputedStyle(n).backgroundColor, n.getAnimations().length];
    const out = [read()];
    n.hidden = false;
    await changed();
    out.push(read());
    n.hidden = true;
    out.push(read());
    n.hidden = false;
    await changed();
    out.push(read());
    n.remove();
    await changed();
    out.push(n.getAnimations().length);
    document.body.appendChild(n);
    await changed();
    out.push(read());
    return out;
  });
  const start = ['rgb(128, 128, 128)', 1], hidden = ['rgb(255, 255, 255)', 0];
  assert.deepEqual(result, [hidden, start, hidden, start, 0, start]);
};

T.inheritedTransitions = async ({page}) => {
  await page.setContent(`<!doctype html><style>
    section { background-color:red; margin-left:10px; height:100px; color:rgb(20,0,0) }
    div { background-color:inherit; margin-left:inherit; height:inherit }
    section, div { transition:margin-left 10s linear, height 10s linear, color 10s linear }
    .end { background-color:blue; margin-left:60px; height:200px; color:rgb(120,0,0) }
  </style><section><div></div></section>`);
  const result = await page.evaluate(() => {
    const parent = document.querySelector('section'), child = parent.firstElementChild;
    const read = node => {
      const s = getComputedStyle(node);
      return [s.marginLeft, s.height, s.color, s.backgroundColor];
    };
    read(child);
    parent.className = 'end';
    const list = document.getAnimations();
    for (const a of list) a.pause();
    const out = [list.length];
    for (const t of [2000,6000,4000]) {
      for (const a of list) a.currentTime = t;
      out.push(read(parent), read(child), child.getAnimations().every(a => list.includes(a)), child.getAnimations().length);
    }
    return out;
  });
  const a = ['20px','120px','rgb(40, 0, 0)','rgb(0, 0, 255)'], b = ['40px','160px','rgb(80, 0, 0)','rgb(0, 0, 255)'], c = ['30px','140px','rgb(60, 0, 0)','rgb(0, 0, 255)'];
  assert.deepEqual(result, [6, a,a,true,3, b,b,true,3, c,c,true,3]);
};

T.paintInterpolation = async ({page}) => {
  await page.setContent(`<!doctype html><style>
    @keyframes shade {
      from { background:oklch(0% 0 0deg) }
      to { background:oklch(from oklch(0% 0 0deg) calc(l + 0.5) c h) }
    }
    span { font-size:10px; animation:shade 1s linear -.5s both paused }
  </style><span>Text</span>`);
  const result = await page.evaluate(() => {
    const n = document.querySelector('span'), s = getComputedStyle(n);
    const a = n.animate({
      textShadow:['orange 10px 30px 10px','green 20px 20px 20px'],
      boxShadow:['none','green 10px 10px 10px 2px'],
      textDecorationInset:['auto','10px'],
      verticalAlign:['25%','10px'],
    }, {duration:100,fill:'both'});
    a.pause();
    a.currentTime = 50;
    const out = [s.backgroundColor,s.textShadow,s.boxShadow,s.textDecorationInset,s.verticalAlign];
    n.style.fontSize = '40px';
    a.currentTime = 50;
    return [...out,s.textDecorationInset];
  });
  assert.deepEqual(result, ['oklab(0.25 0 0)','rgb(128, 147, 0) 15px 25px 15px',
    'rgba(0, 128, 0, 0.5) 5px 5px 5px 1px','5.5px','calc(12.5% + 5px)','6px']);
};

T.animatedTransforms = async ({page}) => {
  await page.setContent(`<!doctype html><style>
    body { margin:0 }
    main { width:160px; height:80px; font-size:20px; transform-origin:0 0 }
    p { transform:translateX(19px); transform:30px; transform:rotate(1px); transform:matrix(1,2) }
  </style><main></main><p></p>`);
  const result = await page.evaluate(() => {
    const n = document.querySelector('main');
    const sample = (key, from, to, base) => {
      if (base) n.style[key] = base;
      const a = n.animate({[key]:[from,to]}, {duration:1000, composite:base ? 'accumulate' : 'replace'});
      a.pause();
      a.currentTime = 500;
      const r = n.getBoundingClientRect();
      const value = key.endsWith('Origin') ? getComputedStyle(n)[key]
        : [r.x, r.y, r.width, r.height].map(v => Math.round(v * 100) / 100 || 0);
      a.cancel();
      n.style[key] = '';
      return value;
    };
    return [
      document.querySelector('p').getBoundingClientRect().x,
      sample('translate','5px 25%','50% 2em'),
      sample('scale','100% 150%','300% 250% 2'),
      sample('rotate','x 90deg','y 90deg'),
      sample('transformOrigin','left 10px','right 50% 10px'),
      sample('perspectiveOrigin','left 10px','right 50%'),
      sample('transform','translateZ(0px) rotate(0deg)','translateX(80px) rotate(360deg)'),
      sample('transform','matrix(1,0,0,1,0,0) rotate(0deg)','matrix(2,0,0,2,0,0) rotate(360deg)'),
      sample('transform','translateX(2em)','translateX(50%)','translateX(10px)'),
      sample('transform','skewX(20deg)','skewX(60deg)','skewX(10deg)'),
    ];
  });
  assert.deepEqual(result, [19, [42.5,30,160,80], [0,0,320,160], [0,0,133.33,106.67],
    '80px 25px 5px', '80px 25px', [-120,-80,160,80], [-240,-120,240,120],
    [70,0,160,80], [0,0,255.34,80]]);
};

T.lineIndentation = async ({page}) => {
  await page.setContent(`<!doctype html><style>
    body { margin:0 }
    section { width:80px; font:10px/10px monospace }
    i { display:inline-block; width:36px; height:10px }
    aside { position:relative; width:80px; height:10px; text-indent:20px }
    b { position:absolute; width:10px; height:10px }
  </style><section><main><i></i><i></i><i></i><br><i></i><i></i><i></i></main></section>
  <aside><b></b></aside><aside><b style="display:block"></b>text</aside>`);
  const result = await page.evaluate(() => {
    const parent = document.querySelector('section'), n = parent.firstChild;
    const offsets = (value, dir = 'ltr') => {
      parent.dir = dir;
      parent.style.textIndent = value;
      return [getComputedStyle(n).textIndent, ...Array.from(n.querySelectorAll('i'), i => i.offsetLeft)];
    };
    return [offsets('20px each-line'), offsets('hanging 20px'), offsets('each-line hanging 2em'),
      offsets('calc(2em + 10%) hanging','rtl'), Array.from(document.querySelectorAll('b'), b => b.offsetLeft)];
  });
  assert.deepEqual(result, [
    ['20px each-line',20,0,36,20,0,36],
    ['20px hanging',0,36,20,20,20,20],
    ['20px hanging each-line',0,36,20,0,36,20],
    ['calc(10% + 20px) hanging',44,8,16,16,16,16],
    [20,0],
  ]);
};

T.composedTransform = async ({page}) => {
  await page.setContent('<!doctype html><main style="transform:matrix(0,1,-1,0,100,0)"></main>');
  const samples = await page.evaluate(() => {
    const n = document.querySelector('main');
    const frames = {transform:['matrix(1,0,0,1,100,0)', 'matrix(1,0,0,1,200,0)']};
    const out = [];
    // The cubic maps half the elapsed time to exactly a quarter of the distance.
    const control = 1 / 6;
    for (const composite of ['add', 'accumulate']) {
      const a = n.animate(frames, {duration:1000, composite,
        easing:`cubic-bezier(0, ${control}, 1, ${control})`});
      a.pause();
      a.currentTime = 500;
      const m = new DOMMatrix(getComputedStyle(n).transform);
      out.push([a.effect.getComputedTiming().progress, m.e, m.f]);
      a.cancel();
    }
    return out;
  });
  assert.deepEqual(samples, [[.25,100,125],[.25,225,0]]);
};

T.animationContext = async ({page}) => {
  await page.setContent(`<!doctype html><style>
    @keyframes slide { from { margin-left: 1em } to { margin-left: 20px } }
    @keyframes fade { from { opacity: 0 } to { opacity: 1 } }
  </style><main><i></i><div></div></main>`);
  const result = await page.evaluate(() => {
    const n = document.querySelector('div'), sheet = document.querySelector('style');
    const style = getComputedStyle(n), result = [];
    n.style.animation = 'fade 1s linear -.5s both paused, fade 2s linear -.5s both paused';
    const [first, second] = n.getAnimations();
    result.push([n.getAnimations().length, first !== second, style.opacity]);
    n.style.animationName = 'fade';
    result.push([n.getAnimations()[0] === first, n.getAnimations().length, style.opacity]);
    n.style.animation = 'slide 1s linear -.5s both paused';
    n.style.fontSize = '10px';
    const a = n.getAnimations()[0];
    result.push(style.marginLeft);
    n.style.fontSize = '30px';
    result.push(style.marginLeft);
    sheet.textContent = '@keyframes slide {from{margin-left:20px} to{margin-left:40px}}';
    result.push([style.marginLeft, n.getAnimations()[0] === a]);
    a.effect.setKeyframes({marginLeft:['4px','12px']});
    sheet.textContent = '@keyframes slide {from{margin-left:10px} to{margin-left:40px}}';
    result.push(a.effect.getKeyframes().map(f => f.marginLeft));
    sheet.textContent = '';
    result.push([style.marginLeft, n.getAnimations().length]);
    n.style.setProperty('--shift', '10px');
    const effect = n.animate({left:['var(--shift)', '20px'],
      transform:['translateX(0)', 'translateX(calc(10px * sibling-index()))']}, {duration:100, fill:'both'});
    effect.pause();
    effect.currentTime = 50;
    result.push([style.left, style.transform]);
    n.style.setProperty('--shift', '60px');
    n.parentNode.prepend(n);
    result.push([style.left, style.transform]);
    effect.cancel();
    n.style.setProperty('--shift', '30px');
    effect.play();
    effect.pause();
    effect.currentTime = 50;
    result.push(style.left);
    const owner = new Animation(effect.effect, document.timeline);
    owner.pause();
    owner.currentTime = 50;
    n.style.setProperty('--shift', '70px');
    result.push(style.left);
    return result;
  });
  assert.deepEqual(result, [[2,true,'0.25'],[true,1,'0.5'],'15px','25px',['30px',true],['4px','12px'],['0px',0],
    ['15px','matrix(1, 0, 0, 1, 10, 0)'], ['40px','matrix(1, 0, 0, 1, 5, 0)'],'25px','45px']);
};
T.underlyingEffects = async ({page}) => {
  await page.setContent('<!doctype html><div style="opacity:.8;margin-left:8px"></div>');
  const samples = await page.evaluate(() => {
    const n = document.querySelector('div'), style = getComputedStyle(n);
    const start = (opacity, marginLeft) => {
      const a = n.animate({opacity:[opacity], marginLeft:[marginLeft]}, {duration:100, fill:'both'});
      a.pause();
      a.currentTime = 50;
      return a;
    };
    const read = () => [style.opacity,style.marginLeft];
    const a = start(.5, '18px'), out = [read()];
    n.style.opacity = '.3';
    n.style.marginLeft = '30px';
    out.push(read());
    const b = start(.8, '8px');
    out.push(read());
    a.currentTime = 75;
    out.push(read());
    a.cancel();
    out.push(read());
    b.cancel();
    out.push(read());
    return out;
  });
  assert.deepEqual(samples, [['0.65','13px'],['0.4','24px'],['0.6','16px'],
    ['0.625','14.5px'],['0.55','19px'],['0.3','30px']]);
};
T.siblingAnimations = async ({page}) => {
  await page.setContent(`<!doctype html><style>
    @property --delay { syntax: "<time>"; inherits: false; initial-value: 0s }
    @keyframes step {
      from { top: calc(10px * sibling-index()); --delay: calc(2s * sibling-count()) }
      to { top: 0px; --delay: 0s }
    }
    b { position:absolute; animation:step 1s step-end paused both }
  </style><main><i></i><b></b><u></u></main>`);
  const rows = await page.evaluate(() => {
    const t = document.querySelector('b'), parent = t.parentNode;
    const anim = t.getAnimations()[0], style = getComputedStyle(t);
    anim.currentTime = 500;
    const read = () => [style.top, style.getPropertyValue('--delay'), anim.currentTime,
      t.getAnimations()[0] === anim];
    const rows = [read()];
    parent.append(parent.firstChild);
    rows.push(read());
    parent.lastChild.remove();
    rows.push(read());
    parent.prepend(document.createTextNode('a'), document.createElement('span'));
    rows.push(read());
    return rows;
  });
  assert.deepEqual(rows, [['20px','6s',500,true], ['10px','6s',500,true],
    ['10px','4s',500,true], ['20px','6s',500,true]]);
};
T.frameClock = async ({page}) => {
  const values = await page.evaluate(() => new Promise(resolve => {
    const start = performance.now(), origin = performance.timeOrigin, wall = Date.now;
    Date.now = () => 0;
    const event = new Event('tick');
    // The first callback can use a frame that began before this task.
    requestAnimationFrame(previous => requestAnimationFrame(stamp => {
      const timeline = document.timeline.currentTime;
      const end = performance.now();
      Date.now = wall;
      resolve([event.timeStamp >= start, stamp > previous, end >= stamp,
        timeline === stamp, end > start, performance.timeOrigin === origin]);
    }));
  }));
  assert.deepEqual(values, [true,true,true,true,true,true]);
};

T.timingAcrossGlobals = fixture => timingAcrossGlobals(fixture, base, real);
T.resourceTiming = async ({page}) => {
  await page.goto(base+'/two');
  const actual = await page.evaluate(async () => {
    performance.clearResourceTimings();
    const seen = [];
    const capture = entries => seen.push(...entries.filter(e => e.name.includes('timed.css')));
    const observer = new PerformanceObserver(list => capture(list.getEntries()));
    observer.observe({type:'resource'});
    const before = performance.now();
    const sheet = document.createElement('link');
    sheet.rel = 'stylesheet';
    sheet.href = '/timed.css?link';
    await new Promise((resolve,reject) => {
      sheet.onload = resolve; sheet.onerror = reject; document.head.append(sheet);
    });
    await (await fetch('/timed.css?fetch')).text();
    capture(observer.takeRecords());
    observer.disconnect();
    const result = performance.getEntriesByType('resource').filter(e => e.name.includes('timed.css')).map(e =>
      [e.initiatorType, e instanceof PerformanceResourceTiming, e.responseStatus, e.decodedBodySize,
       e.startTime >= before && e.responseEnd >= e.startTime && e.duration >= 0,
       performance.getEntriesByName(e.name)[0] === e, seen.includes(e)]);
    performance.clearResourceTimings();
    return [result,performance.getEntriesByName(sheet.href).length];
  });
  const length = 'body{color:navy}'.length;
  assert.deepEqual(actual,[[['link',true,200,length,true,true,true],['fetch',true,200,length,true,true,true]],0]);
};
T.arrayPreview = async ({page,context}) => {
  const c = await context.newCDPSession(page);
  try {
    await c.send('Runtime.enable');
    const previews = [];
    c.on('Runtime.consoleAPICalled',({args})=>{
      if (args[0]?.value === 'items') previews.push(args[1].preview);
    });
    await page.evaluate(() => {
      window.items = new Array(500000).fill({label:'same'});
      window.gaps = new Array(24000);
      console.log('items',items);
    });
    assert.equal(previews.length,1);
    assert.ok(previews[0].overflow);
    assert.equal(previews[0].properties.length,100);
    assert.equal(previews[0].properties[99].name,'99');
    await c.send('HeapProfiler.collectGarbage');
    assert.deepEqual(await page.evaluate(() => {
      items[0].label += '!';
      const saved = [items.at(-1).label,items[0] === items.at(-1),0 in gaps];
      items[123456] = false;
      delete items[200];
      gaps[23001] = items[0];
      return saved;
    }),['same!',true,false]);
    await c.send('HeapProfiler.collectGarbage');
    assert.deepEqual(await page.evaluate(() => [items.length, items[123456], 200 in items,
      items[123455] === items[123457], items[1] === gaps[23001], Object.keys(gaps)]),
      [500000,false,false,true,true,['23001']]);
  } finally { await c.detach(); }
};

T.styleTracking = async ({page,context}) => {
  await page.setContent('<!doctype html><main><b>Text</b></main><aside>Notes</aside>');
  const c = await context.newCDPSession(page);
  const other = await context.newCDPSession(page);
  const track = (client,propertiesToTrack) => client.send('CSS.trackComputedStyleUpdates',{propertiesToTrack});
  const take = client => client.send('CSS.takeComputedStyleUpdates');
  const change = (selector,prop,value) => page.evaluate(([selector,prop,value]) => {
    document.querySelector(selector).style.setProperty(prop,value);
    return document.body.offsetWidth;
  },[selector,prop,value]);
  try {
    for (const client of [c,other]) {
      await client.send('DOM.enable');
      await client.send('CSS.enable');
    }
    const {root} = await c.send('DOM.getDocument',{depth:-1});
    const find = async selector => (await c.send('DOM.querySelector',{nodeId:root.nodeId,selector})).nodeId;
    const main = await find('main'), b = await find('b'), aside = await find('aside');
    await assert.rejects(take(c),/No computed styles/);
    const blue = {name:'color',value:'rgb(0, 0, 255)'};
    await track(c,[blue,{name:'display',value:'flex'}]);
    await track(other,[blue]);
    const invisible = take(other);
    const entering = take(c);
    await assert.rejects(take(c),/previous request/);
    const update = new Promise(resolve => c.once('CSS.computedStyleUpdated',resolve));
    await c.send('CSS.trackComputedStyleUpdatesForNode',{nodeId:main});
    await change('aside','color','red');
    await change('main','color','blue');
    assert.deepEqual(new Set((await entering).nodeIds),new Set([main,b]));
    assert.equal((await update).nodeId,main);
    await c.send('CSS.trackComputedStyleUpdatesForNode',{});
    await change('main','color','red');
    assert.deepEqual(new Set((await take(c)).nodeIds),new Set([main,b]));
    await change('aside','display','flex');
    assert.deepEqual((await take(c)).nodeIds,[aside]);
    const pending = take(c);
    await track(c,[]);
    await track(other,[]);
    assert.deepEqual(await pending,{nodeIds:[]});
    assert.deepEqual(await invisible,{nodeIds:[]});
    await assert.rejects(take(c),/No computed styles/);
  } finally { await other.detach(); await c.detach(); }
};

T.inspectedNodes = async ({page,context}) => {
  await page.setContent('<!doctype html><main><b>1</b><b>2</b><b>3</b><b>4</b><b>5</b></main>');
  const c = await context.newCDPSession(page);
  const other = await context.newCDPSession(page);
  const read = async (expression,session=c) => {
    const {result,exceptionDetails} = await session.send('Runtime.evaluate',
      {expression,includeCommandLineAPI:true,returnByValue:true});
    assert.ok(!exceptionDetails, exceptionDetails?.exception?.description);
    return result.value;
  };
  try {
    await c.send('DOM.enable');
    const {root} = await c.send('DOM.getDocument',{depth:-1});
    const {nodeIds} = await c.send('DOM.querySelectorAll',{nodeId:root.nodeId,selector:'b'});
    assert.equal(nodeIds.length,5);
    assert.deepEqual(await read('[$0,$4]'),[null,null]);
    for (const nodeId of [...nodeIds,nodeIds[4]]) await c.send('DOM.setInspectedNode',{nodeId});
    assert.deepEqual(await read('[$0,$1,$2,$3,$4].map(n=>n.textContent)'),['5','5','4','3','2']);
    assert.deepEqual(await read('[window.$0 === $1,typeof $3,typeof $5,Object.keys(window).includes("$0")]'),
      [true,'object','undefined',false]);
    assert.equal(await read('typeof $0',other),'undefined');
    await c.send('Runtime.evaluate',{expression:'throw new Error("test")',includeCommandLineAPI:true});
    assert.equal(await page.evaluate(() => '$0' in window),false);
    await page.evaluate(() => {window.$0 = 12;document.querySelector('b:last-child').remove();});
    assert.equal(await read('$0'),12);
    await page.evaluate(() => {delete window.$0;});
    assert.deepEqual(await read('[$0.textContent,$0.isConnected]'),['5',false]);
    await page.goto(base+'/');
    assert.equal(await read('typeof $0'),'undefined');
  } finally { await other.detach(); await c.detach(); }
};

T.inspectFonts = async ({page,context}) => {
  await page.goto(base+'/');
  await page.setContent('<!doctype html><style>'+
    '@font-face{font-family:Fixture;src:url(/LiberationMono-Regular.ttf)}'+
    'body{font:16px Arial}span{font:16px Fixture}'+
    'main{padding-top:env(safe-area-max-inset-right,5px);padding-left:env(keyboard-inset-width,7px);'+
    'margin-left:env(unknown-name,9px);opacity:env(preferred-text-scale,.5)}'+
    '</style><main>A b <span>XY<i>nested</i></span>z</main><div style="display:none">hidden</div>');
  await page.evaluate(async () => {await document.fonts.load('16px Fixture')});
  const c = await context.newCDPSession(page);
  try {
    await c.send('DOM.enable');
    await c.send('CSS.enable');
    const {root} = await c.send('DOM.getDocument',{depth:-1});
    const find = async selector => (await c.send('DOM.querySelector',{nodeId:root.nodeId,selector})).nodeId;
    const fonts = async nodeId => (await c.send('CSS.getPlatformFontsForNode',{nodeId})).fonts;
    const main = await find('main');
    const first = (await c.send('DOM.describeNode',{nodeId:main,depth:1})).node.children[0].nodeId;
    assert.deepEqual(await fonts(await find('div')),[]);
    const rows = await fonts(main);
    assert.deepEqual(rows.find(r => r.isCustomFont), {
      familyName:'Liberation Mono',postScriptName:'LiberationMono',isCustomFont:true,glyphCount:2,
    });
    const text = await fonts(first);
    assert.equal(text.length,1);
    assert.equal(text[0].glyphCount,4);
    assert.ok(text[0].familyName && text[0].postScriptName);
    assert.deepEqual(rows.find(r => !r.isCustomFont),{...text[0],glyphCount:5});
    await page.evaluate(() => {document.querySelector('span').style.display='none';return document.body.offsetWidth;});
    assert.deepEqual(await fonts(main),[{...text[0],glyphCount:5}]);
    const env = (await c.send('CSS.getEnvironmentVariables')).environmentVariables;
    assert.equal(env['keyboard-inset-width'],'0px');
    assert.equal(env['safe-area-max-inset-right'],'0px');
    assert.equal(env['preferred-text-scale'],'1');
    assert.deepEqual(await page.evaluate(() => {
      const s=getComputedStyle(document.querySelector('main'));
      return [s.paddingTop,s.paddingLeft,s.marginLeft,s.opacity];
    }),['0px','0px','9px','1']);
  } finally { await c.detach(); }
};

T.violationReports = async ({page,context}) => {
  const first = await context.newCDPSession(page);
  const other = await context.newCDPSession(page);
  const entries = session => {
    const seen = [];
    session.on('Log.entryAdded', ({entry}) => {
      if (entry.source === 'violation' && /'(?:probe|setTimeout|setInterval)' handler/.test(entry.text)) seen.push(entry);
    });
    return seen;
  };
  const received = entries(first), quiet = entries(other);
  const watch = (session, threshold) => session.send('Log.startViolationsReport', {
    config: ['handler', 'recurringHandler'].map(name => ({name,threshold}))
  });
  const exercise = async () => {
    await page.evaluate(async () => {
      function slow() {
        const until = performance.now() + 38;
        while (performance.now() < until) {}
      }
      addEventListener('probe', slow, {once:true});
      dispatchEvent(new Event('probe'));
      await new Promise(resolve => setTimeout(() => { slow(); resolve(); }, 0));
      await new Promise(resolve => {
        const id = setInterval(() => { clearInterval(id); slow(); resolve(); }, 1);
      });
    });
    await first.send('Runtime.evaluate', {expression:'0'});
  };
  try {
    await assert.rejects(watch(first, 15), /Log is not enabled/);
    await first.send('Log.enable');
    await other.send('Log.enable');
    await watch(first, 15);
    await watch(other, 60000);
    await exercise();
    assert(received.some(e => e.text.startsWith("'probe' handler")), JSON.stringify(received));
    assert.equal(quiet.length, 0);
    received.length = 0;
    await page.goto(base+'/');
    await exercise();
    for (const method of ['probe', 'setTimeout', 'setInterval']) {
      const match = received.find(e => e.text.startsWith("'" + method + "' handler took "));
      assert(match && match.level === 'verbose' && match.timestamp > 0, JSON.stringify(received));
    }
    assert.equal(quiet.length, 0);
    await first.send('Log.stopViolationsReport');
    received.length = 0;
    await exercise();
    assert.equal(received.length, 0);
    assert.equal(quiet.length, 0);
    await watch(first, 15);
    await first.send('Log.disable');
    await first.send('Log.enable');
    received.length = 0;
    await exercise();
    assert.equal(received.length, 0);
  } finally { await first.detach(); await other.detach(); }
};
T.platformExceptionDiagnostics = async ({page,context}) => {
  const c = await context.newCDPSession(page);
  try {
    await c.send('Runtime.enable');
    for (const [body, expected] of [
      ['throw new DOMException({toString() { return "read " + ++window.reads; }})', 'DOMException: read 1'],
      ['return Promise.reject(new DOMException("cancelled", "AbortError"))', 'AbortError: cancelled'],
      ['const e = new DOMException("old", "Custom"); Object.defineProperty(e, "message", {value:"new"}); throw e', 'Custom: new'],
      [`class Child extends DOMException { get message() { window.inheritedRead = true; } }
        throw new Child("hidden", "Custom")`, 'Custom'],
      [`const e = new DOMException("hidden", "Custom");
        Object.defineProperty(e, "message", {get() { window.observed = true; }}); throw e`, 'Custom'],
    ]) {
      const {exceptionDetails} = await c.send('Runtime.evaluate', {
        expression: `(() => { window.reads = 0; ${body} })()`, awaitPromise: true,
      });
      assert.equal(exceptionDetails.exception.subtype, 'error');
      assert.equal(exceptionDetails.exception.description.split('\n')[0], expected);
    }
    assert.deepEqual(await page.evaluate(() => [!!window.observed, Object.hasOwn(new DOMException(), 'message')]), [false, false]);
    // Chromium 159 evaluates the subclass getter. Goose inspection must
    // leave inherited page accessors alone as well as own accessors.
    if (!real) assert.equal(await page.evaluate(() => !!window.inheritedRead), false);
  } finally { await c.detach(); }
};
T.consoleDiagnostics = async ({page,context}) => {
  const c = await context.newCDPSession(page);
  const logs = [], exceptions = [];
  c.on('Runtime.consoleAPICalled', event => logs.push(event));
  c.on('Runtime.exceptionThrown', ({exceptionDetails}) => exceptions.push(exceptionDetails));
  try {
    await c.send('Runtime.enable');
    await page.evaluate(() => {
      const trap = () => { window.observed = true; };
      console.log(new Proxy({x:1}, {ownKeys:trap, get:trap}));
      console.log('%s %i', Symbol('example'), Symbol('example'));
      for (const name of ['Custom', '']) {
        const error = new Error('test');
        error.name = name;
        reportError(error);
      }
    });
    assert.equal(await page.evaluate(() => !!window.observed), false);
    const proxy = logs[0].args[0];
    assert.equal(proxy.subtype, 'proxy');
    assert.equal(proxy.description, 'Proxy(Object)');
    assert.equal(proxy.preview.properties.find(p => p.name === 'x').value, '1');
    assert.equal(logs[1].args[1].value, 'Symbol(example)');
    assert.equal(logs[1].args[2].unserializableValue, 'NaN');
    assert.deepEqual(exceptions.map(({exception}) =>
      exception.preview.properties.find(p => p.name === 'name').value), ['Custom', '']);
    for (const {exception, stackTrace} of exceptions) {
      assert.equal(exception.subtype, 'error');
      assert.match(exception.description, /: test\n/);
      assert.ok(stackTrace.callFrames[0].columnNumber > 0);
    }
    // A stackless description must not discard the debugger's trace.
    // User-provided frame text belongs only in the description.
    for (const [change, suffix] of [
      ['delete error.stack', ''],
      ['error.stack = "temporary"; delete error.stack', ''],
      ['Object.defineProperty(error, "stack", { get() { window.observed = true; } })', ''],
      ['error.stack = "different\\n    at custom (custom.js:3:4)"', '\n    at custom (custom.js:3:4)'],
    ]) {
      const { exceptionDetails } = await c.send('Runtime.evaluate', {
        expression: `(() => { const error = new Error("test"); ${change}; throw error; })()`,
      });
      assert.equal(exceptionDetails.exception.description, 'Error: test' + suffix);
      assert.ok(exceptionDetails.stackTrace.callFrames.length > 0);
      assert.ok(exceptionDetails.stackTrace.callFrames.every(frame => frame.url !== 'custom.js'));
    }
    assert.equal(await page.evaluate(() => !!window.observed), false);
  } finally { await c.detach(); }
};
T.diagnosticReplay = async ({page,context}) => {
  await page.goto(base+'/');
  const log = async label => page.evaluate(async label => {
    console.log('replay-'+label);
    await new Promise(resolve => {
      const img = new Image();
      img.onerror = img.onload = resolve;
      img.src = '/404?replay-'+label;
    });
  },label);
  const c = await context.newCDPSession(page);
  const messages = [], errors = [];
  const typed = [];
  c.on('Runtime.consoleAPICalled',m => {
    if (typeof m.args[0]?.value === 'string' && m.args[0].value.startsWith('replay-')) messages.push(m.args[0].value);
    if (m.args[1]?.value === 'console-types') typed.push(m.args[0].type);
  });
  c.on('Log.entryAdded',({entry}) => {
    if (entry.url?.includes('/404?replay-')) errors.push(entry);
  });
  try {
    await log('early');
    await page.evaluate(() => {
      console.log();
      for (const v of [undefined, null, 47, Symbol('sample'), {x: 1}]) console.log(v, 'console-types');
    });
    await c.send('Runtime.enable');
    assert.deepEqual(typed,['undefined','object','number','symbol','object']);
    await c.send('Log.enable');
    await log('live');
    await c.send('Runtime.disable');
    await c.send('Log.disable');
    assert.deepEqual(messages,['replay-early','replay-live']);
    assert.deepEqual(errors.map(e => e.url),['early','live'].map(x => base+'/404?replay-'+x));
    for (const e of errors) {
      assert.equal(e.source,'network');
      assert.equal(e.level,'error');
      assert.match(e.text,/404/);
      assert.ok(e.timestamp > 0 && e.networkRequestId);
    }
    await c.send('Runtime.discardConsoleEntries');
    await c.send('Log.clear');
    await log('late');
    if (!real) await page.evaluate(() => console.log('replay-large', 'x'.repeat(70000)));
    await c.send('Runtime.enable');
    await c.send('Log.enable');
    assert.deepEqual(messages,['replay-early','replay-live','replay-late']);
    assert.deepEqual(errors.map(e => e.url),['early','live','late'].map(x => base+'/404?replay-'+x));
  } finally { await c.detach(); }
};
T.matchedStyles = async ({page,context}) => {
  await page.setContent(`<style>
    main {font-size: 15px}
    .missing, :is(.x,.y), #item { color: red !important }
    @media print { .x {display: none} }
    @media screen { @supports (display: block) { #item {opacity:0.5} } }
  </style><style media="print">#item {color:green}</style>
  <main><b id="item" class="x" style="width: 23px">item</b></main>`);
  const c = await context.newCDPSession(page);
  try {
    await c.send('DOM.enable');
    await c.send('CSS.enable');
    const {root} = await c.send('DOM.getDocument');
    const {nodeId} = await c.send('DOM.querySelector',{nodeId:root.nodeId,selector:'#item'});
    const read = () => c.send('CSS.getMatchedStylesForNode',{nodeId});
    const authored = entry => entry.matchedCSSRules.filter(m => m.rule.origin === 'regular');
    const result = await read();
    const matches = authored(result);
    assert.deepEqual(matches.map(m => m.matchingSelectors), [[1,2],[0]]);
    const {rule} = matches[0];
    assert.equal(rule.selectorList.selectors[2].text,'#item');
    assert.ok(rule.style.cssProperties.some(p => p.name === 'color' && p.important));
    assert.equal(rule.style.styleSheetId,rule.styleSheetId);
    assert.match((await c.send('CSS.getStyleSheetText',{styleSheetId:rule.styleSheetId})).text,/\.missing/);
    assert.ok(result.inlineStyle.cssProperties.some(p => p.name === 'width' && p.value === '23px'));
    assert.equal(authored(result.inherited[0])[0].rule.selectorList.text,'main');
    await page.evaluate(() => document.getElementById('item').removeAttribute('class'));
    assert.deepEqual(authored(await read())[0].matchingSelectors,[2]);
    await page.evaluate(() => document.styleSheets[0].disabled = true);
    assert.equal(authored(await read()).length,0);
  } finally { await c.detach(); }
};
T.styleSources = async ({page,context}) => {
  const text = '/* 🟡 theme */ h1 { color: red; }';
  await page.setContent('<style>'+text+'</style><h1>Hi</h1>');
  const client = await context.newCDPSession(page);
  const added = [], removed = [], changed = [];
  client.on('CSS.styleSheetAdded',({header}) => added.push(header));
  client.on('CSS.styleSheetRemoved',({styleSheetId}) => removed.push(styleSheetId));
  client.on('CSS.styleSheetChanged',({styleSheetId}) => changed.push(styleSheetId));
  const read = styleSheetId => client.send('CSS.getStyleSheetText',{styleSheetId}).then(r => r.text);
  const until = async predicate => {
    for(let i=0; i<80 && !predicate(); i++) await new Promise(resolve=>setTimeout(resolve,10));
    assert(predicate(), JSON.stringify({added,removed,changed}));
  };
  try {
    await client.send('DOM.enable');
    await client.send('CSS.enable');
    await until(()=>added.length===1);
    const sheet = added[0];
    assert.equal(sheet.length,text.length);
    assert.equal(await read(sheet.styleSheetId),text);
    await page.evaluate(()=>document.styleSheets[0].insertRule('body { margin: 20px; }',0));
    await until(()=>changed.includes(sheet.styleSheetId));
    assert.equal(await read(sheet.styleSheetId),text);
    const replacement = 'h1 {color: blue}';
    await page.evaluate(t=>{document.querySelector('style').textContent=t;},replacement);
    await until(()=>removed.includes(sheet.styleSheetId) && added.length===2);
    assert.equal(await read(added[1].styleSheetId),replacement);
    await assert.rejects(read(sheet.styleSheetId));
    await page.evaluate(()=>document.querySelector('style').remove());
    await until(()=>removed.includes(added[1].styleSheetId));
    await client.send('CSS.disable');
    await page.addStyleTag({content:'p {color:green}'});
    assert.equal(added.length,2);
  } finally { await client.detach(); }
};
T.inspect = async ({page, context}) => {
  await page.setContent('<!doctype html><section><div style="width:60px;height:40px;color:red!important">Hi</div></section>');
  const client = await context.newCDPSession(page);
  const dom = (name, args) => client.send('DOM.'+name, args);
  try {
    await dom('enable');
    await client.send('CSS.enable');
    const {root} = await dom('getDocument',{depth:1});
    const html = root.children.find(n => n.nodeName === 'HTML');
    const children = [];
    client.on('DOM.setChildNodes', e => children.push(e));
    await dom('requestChildNodes',{nodeId:html.nodeId});
    assert.deepEqual(children.find(e=>e.parentId === html.nodeId).nodes.map(n=>n.nodeName), ['HEAD','BODY']);
    const {nodeId} = await dom('querySelector', {nodeId:root.nodeId,selector:'div'});
    assert.equal((await dom('pushNodeByPathToFrontend',{path:'1,HTML,1,BODY,0,SECTION,0,DIV'})).nodeId, nodeId);
    const hit = await dom('getNodeForLocation', {x:13,y:14});
    assert.equal(hit.nodeId, nodeId);
    assert.equal(hit.frameId, (await client.send('Page.getFrameTree')).frameTree.frame.id);
    assert.deepEqual((await dom('pushNodesByBackendIdsToFrontend',{backendNodeIds:[hit.backendNodeId,999999]})).nodeIds,[nodeId,0]);
    const {inlineStyle} = await client.send('CSS.getInlineStylesForNode', {nodeId});
    assert(inlineStyle.cssProperties.some(p => p.name === 'color' && p.important));
    const computed = async () => Object.fromEntries((await client.send('CSS.getComputedStyleForNode',{nodeId})).computedStyle.map(p=>[p.name,p.value]));
    const values = await computed();
    assert.equal(values.width,'60px');
    assert.equal(values.color,'rgb(255, 0, 0)');
    await page.evaluate(() => {document.querySelector('div').style.width='75px';});
    assert.equal((await computed()).width, '75px');
    const edges = await page.evaluate(() => {
      const div = document.querySelector('div');
      div.parentElement.style.width = '201px';
      div.style.cssText = 'margin:20.7px;padding:1.1em 10.3%';
      const style = getComputedStyle(div);
      return [style.marginLeft,style.paddingTop,style.paddingRight,
        div.getBoundingClientRect().left - div.parentElement.getBoundingClientRect().left];
    });
    assert.deepEqual(edges,['20.7px','17.6px','20.6875px',20.6875]);
    const {nodes} = await dom('getFlattenedDocument',{depth:-1});
    assert.deepEqual(nodes.map(n=>n.nodeName),['html','HEAD','#text','DIV','SECTION','BODY','HTML','#document']);
  } finally { await client.detach(); }
};
T.clearIndexedStorage = async ({page,context,browser}) => {
  const isolated = await browser.newContext();
  const tab = await context.newPage(), other = await context.newPage();
  const client = await context.newCDPSession(page);
  try {
    const separate = await isolated.newPage();
    await Promise.all([page.goto(base+'/'),tab.goto(base+'/two'),
      other.goto(base.replace('127.0.0.1','localhost')+'/'),separate.goto(base+'/')]);
    const seed = p => p.evaluate(() => new Promise((resolve,reject) => {
      sessionStorage.marker = 'keep';
      const r = indexedDB.open('drafts', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('records').put('draft', 1);
      r.onsuccess = () => { r.result.close(); resolve(); };
      r.onerror = () => reject(r.error);
    }));
    const list = p => p.evaluate(async () => (await indexedDB.databases()).map(x => x.name));
    await Promise.all([seed(page),seed(other),seed(separate)]);
    await page.reload();
    assert.deepEqual(await list(tab),['drafts']);
    for (const [command,key] of [['clearDataForOrigin',{origin:base}], ['clearDataForStorageKey',{storageKey:base+'/'}]]) {
      if (key.storageKey) await seed(tab);
      assert.deepEqual(await list(page),['drafts']);
      await client.send('Storage.'+command,{...key,storageTypes:'indexeddb'});
      assert.deepEqual(await Promise.all([page,tab,other,separate].map(list)),[[],[],['drafts'],['drafts']]);
      assert.equal(await page.evaluate(() => sessionStorage.marker),'keep');
    }
  } finally { await client.detach(); await tab.close(); await other.close(); await isolated.close(); }
};

T.indexedStorage = async ({page,context,browser}) => {
  const name = 'notes';
  const open = p => p.evaluate(name => new Promise((resolve,reject) => {
    const req = indexedDB.open(name,1);
    req.onupgradeneeded = () => {
      const store=req.result.createObjectStore('drafts',{autoIncrement:true});
      store.createIndex('byName','name',{unique:true});
      const draft={name:'moon',revision:1,bytes:new Uint8Array([0,5,255]),date:new Date(1860)};
      draft.self=draft;
      store.add(draft);
      req.result.createObjectStore('other').put('ok',[new Date(5),new Uint8Array([3,5])]);
    };
    req.onerror = () => reject(req.error);
    req.onsuccess = () => { window.notes=req.result; resolve(); };
  }),name);
  const edit = (p,abort=false) => p.evaluate(abort => new Promise((resolve,reject) => {
    const tx=notes.transaction('drafts','readwrite'), store=tx.objectStore('drafts');
    const req=store.index('byName').get('moon');
    req.onsuccess = () => {
      const draft=req.result;
      draft.revision++;
      store.put(draft,1).onsuccess = () => { if (abort) tx.abort(); };
    };
    tx.onabort = () => abort ? resolve('abort') : reject(tx.error);
    tx.oncomplete = () => resolve('commit');
  }),abort);
  const read = p => p.evaluate(() => new Promise((resolve,reject) => {
    const tx=notes.transaction(['drafts','other']);
    const first=tx.objectStore('drafts').get(1);
    const other=tx.objectStore('other').get([new Date(5),new Uint8Array([3,5])]);
    tx.oncomplete = () => {
      const d=first.result;
      resolve([d.revision,d.self===d,d.date.getTime(),[...d.bytes],other.result]);
    };
    tx.onabort = () => reject(tx.error);
  }));
  const other=await context.newPage(), isolated=await browser.newContext();
  try {
    await page.goto(base+'/');
    await open(page);
    assert.equal(await edit(page),'commit');
    assert.equal(await edit(page,true),'abort');
    await page.reload();
    await open(page);
    assert.deepEqual(await read(page),[2,true,1860,[0,5,255],'ok']);
    await other.goto(base+'/two');
    await open(other);
    assert.deepEqual(await Promise.all([edit(page),edit(other)]),['commit','commit']);
    assert.deepEqual(await read(page),[4,true,1860,[0,5,255],'ok']);
    assert.deepEqual(await read(other),[4,true,1860,[0,5,255],'ok']);
    const privatePage=await isolated.newPage();
    await privatePage.goto(base+'/');
    assert.deepEqual(await privatePage.evaluate(() => indexedDB.databases()),[]);
    await other.close();
    await page.evaluate(() => notes.close());
    await page.evaluate(name => new Promise((resolve,reject) => {
      const r=indexedDB.deleteDatabase(name);
      r.onsuccess=()=>resolve();
      r.onerror=()=>reject(r.error);
    }),name);
    assert.deepEqual(await page.evaluate(() => indexedDB.databases()),[]);
  } finally { await isolated.close(); if (!other.isClosed()) await other.close(); }
};

T.navigationHistory = async ({page}) => {
  await page.goto(base+'/');
  const ids = await page.evaluate(() => {
    const n = navigation;
    const saved = {values:new Uint16Array([12,513])};
    saved.self = saved;
    n.updateCurrentEntry({state:saved});
    saved.values[0] = 100;
    for (const i of [1,2,3]) {
      history.pushState({i},'','#same');
      n.updateCurrentEntry({state:{i:i*2}});
    }
    return n.entries().map(e => [e.key,e.id]);
  });
  assert.equal(ids.length,4);
  assert.equal(new Set(ids.flat()).size,8);
  await page.goto(base+'/two');
  assert.deepEqual(await page.evaluate(() => {
    const n = navigation, a = n.activation, saved = n.entries()[0].getState();
    return [a.navigationType, a.entry === n.currentEntry, a.from === n.entries()[3],
      a.from.sameDocument, a.from.getState(), saved === saved.self, [...saved.values]];
  }), ['push',true,true,false,{i:6},true,[12,513]]);
  await page.goBack();
  const read = () => page.evaluate(() => {
    const n = navigation, e = n.currentEntry;
    return [n.activation.navigationType, n.entries().map(e => e.sameDocument),
      e.index, [e.key,e.id], history.state.i, e.getState().i];
  });
  const group = [true,true,true,true,false];
  assert.deepEqual(await read(),['traverse',group,3,ids[3],3,6]);
  await page.evaluate(() => new Promise(resolve => {
    addEventListener('popstate', () => resolve(), {once:true});
    history.go(-2);
  }));
  assert.deepEqual(await read(),['traverse',group,1,ids[1],1,2]);
  await page.reload();
  assert.deepEqual(await read(),['reload',group,1,ids[1],1,2]);
  await page.evaluate(() => { history.state.i = 42; });
  await page.goForward();
  assert.deepEqual(await read(),['reload',group,2,ids[2],2,4]);
  assert.deepEqual(await page.evaluate(() => new Promise(resolve => {
    addEventListener('popstate', e => resolve([e.state.i,e.state === history.state]), {once:true});
    history.back();
  })), [1,true]);
  await page.goForward();
  assert.deepEqual(await page.evaluate(() => {
    const errors = [];
    for (const fn of [
      () => navigation.updateCurrentEntry({state:new WritableStream()}),
      () => history.pushState(document,'','#invalid')
    ]) try { fn(); } catch (e) { errors.push(e.name); }
    location.hash = 'link';
    return [errors, navigation.currentEntry.getState().i, history.state,
      navigation.currentEntry.index, navigation.canGoForward];
  }), [['DataCloneError','DataCloneError'],4,null,3,false]);
};
T.frameHistory = async ({page,context}) => {
  const client = await context.newCDPSession(page);
  await page.goto(base+'/frames');
  const first = await page.evaluate(() => history.length);
  const observed = await page.evaluate(async () => {
    const w = document.querySelector('iframe').contentWindow;
    const result = [];
    const read = () => result.push([location.hash, w.location.hash, history.length, w.history.length,
      navigation.currentEntry.index, w.navigation.currentEntry.index]);
    history.pushState({},'','#top');
    w.history.pushState({},'','#child');
    history.pushState({},'','#next');
    read();
    const previous = navigation.currentEntry;
    const disposed = new Promise(resolve => previous.ondispose = () => resolve(previous.index));
    const a = w.navigation.back(), b = w.navigation.back();
    await a.finished;
    read();
    w.history.pushState({},'','#other');
    result.push([await disposed,a !== b,a.committed === b.committed,a.finished === b.finished]);
    read();
    return result;
  });
  assert.deepEqual(observed,[
    ['#next','#child',first+3,first+3,2,1],
    ['#top','',first+3,first+3,1,0],
    [-1,true,true,true],
    ['#top','#other',first+2,first+2,1,1]
  ]);
  const {entries,currentIndex} = await client.send('Page.getNavigationHistory');
  assert.equal(currentIndex,first+1);
  assert.equal(entries.length,first+2);
  assert.deepEqual(entries.slice(-2).map(e => e.url), [base+'/frames#top',base+'/frames#top']);
  assert.notEqual(entries.at(-1).id,entries.at(-2).id);
};
T.frameHistoryEvents = async ({page}) => {
  await page.goto(base+'/frames');
  const log = await page.evaluate(async () => {
    const frame = document.querySelector('iframe');
    const events = [];
    const go = () => new Promise(resolve => {
      const w = frame.contentWindow;
      frame.onload = () => { events.push('load'); resolve(); };
      w.navigation.updateCurrentEntry({state:{reading:7}});
      const origin = w.performance.timeOrigin, before = w.performance.now();
      const stable = () => origin === w.performance.timeOrigin && before <= w.performance.now();
      w.onbeforeunload = () => { events.push(['before',stable()]); };
      w.onpageswap = e => {
        const a = e.activation;
        events.push([e.constructor.name, a.navigationType,
          a.from === w.navigation.currentEntry, a.from.getState().reading,
          a.entry.index, a.entry.sameDocument, new URL(a.entry.url).search]);
      };
      w.onpagehide = e => events.push([e.constructor.name,e.persisted,stable()]);
      w.location.href = '/two?next';
    });
    await go();
    return events;
  });
  assert.deepEqual(log,[
    ['before',true],['PageSwapEvent','push',true,7,-1,false,'?next'],
    ['PageTransitionEvent',false,true],'load'
  ]);
};
T.navigationTargets = async ({page}) => {
  await page.goto(base+'/');
  const actual = await page.evaluate(async () => {
    const frame = document.createElement('iframe'), log = [];
    frame.name = 'results';
    frame.src = '/two';
    const loaded = new Promise(resolve => frame.onload = resolve);
    document.body.append(frame);
    // An app can install handlers in the initial window before the
    // response arrives. That window gets a new document.
    const w = frame.contentWindow, prior = w.document, n = w.navigation;
    n.onnavigate = e => {
      e.preventDefault();
      const url = new URL(e.destination.url);
      log.push([url.pathname+url.search+url.hash,e.navigationType,e.hashChange,e.canIntercept,
        e.sourceElement?.id || '',e.formData?.get('q') ?? null]);
    };
    await loaded;
    await new Promise(resolve => setTimeout(resolve,0));
    log.push([w.document !== prior,n === w.navigation,n.activation.navigationType]);
    const link = document.createElement('a');
    link.id = 'anchor';
    link.target = frame.name;
    link.href = '/two#part';
    document.body.append(link);
    link.click();
    frame.srcdoc = '<p>new document</p>';
    const form = document.createElement('form');
    form.method = 'post';
    form.action = '/two?posted';
    form.target = frame.name;
    form.innerHTML = '<input name=q value=first><button id=send>Go</button>';
    document.body.append(form);
    const sent = new Promise(resolve => n.onnavigateerror = resolve);
    form.submit();
    form.requestSubmit(form.querySelector('button'));
    form.querySelector('input').value = 'latest';
    log.push('submitted');
    await sent;
    log.push(w.location.pathname);
    return log;
  });
  assert.deepEqual(actual,[
    [true,true,'replace'],['/two#part','push',true,true,'anchor',null],
    ['srcdoc','push',false,false,'',null],'submitted',
    ['/two?posted','push',false,true,'send','latest'],'/two'
  ]);
};
T.navigationEntries = async ({page}) => {
  await page.goto(base+'/');
  const actual = await page.evaluate(async () => {
    const n=navigation, start=n.currentEntry, log=[];
    const button=document.createElement('button');
    document.body.append(button);
    button.focus();
    let pending, before, finished;
    const info={source:'gallery'};
    const details={index:1};
    let signal;
    n.addEventListener('navigate', e=>{
      signal=e.signal;
      log.push([e.navigationType,e.hashChange,e.info===info,e.destination.getState().index]);
      e.intercept({
        async precommitHandler(ctrl) {
          before=location.hash;
          await Promise.resolve();
          ctrl.redirect('#photo2',{state:{index:2}});
          ctrl.addHandler(()=>log.push('added'));
        },
        handler() {
          log.push([location.hash,n.transition.to===e.destination,document.activeElement===button]);
          return new Promise(r=>pending=r);
        }
      });
    },{once:true});
    const result=n.navigate('#photo1',{info,state:details});
    result.finished.then(()=>finished=true);
    details.index=3;
    const a=await result.committed;
    const state=a.getState();
    state.index=9;
    log.push([before,a.url.endsWith('#photo2'),a.getState().index,!!finished]);
    pending();
    log.push([await result.finished===a,document.activeElement===document.body,signal.aborted]);
    const old=a.key;
    a.ondispose=()=>log.push('disposed');
    const b=await n.navigate('#photo3',{history:'replace'}).finished;
    log.push([old===b.key,a.id!==b.id,a.index,n.canGoBack]);
    n.updateCurrentEntry({state:{index:3}});
    await n.traverseTo(start.key).finished;
    log.push([n.currentEntry===start,n.canGoForward]);
    const next=await n.forward().finished;
    log.push([next===b,next.getState().index]);
    n.onnavigate=e=>{signal=e.signal;e.preventDefault()};
    const cancelled=n.navigate('#cancel');
    const errors=await Promise.allSettled([cancelled.committed,cancelled.finished]);
    log.push([signal.aborted,...errors.map(x=>x.reason.name),location.hash]);
    let count=0;
    n.onnavigate=e=>{count++;e.preventDefault()};
    for (const url of ['javascript:void 0','file://']) {
      const job=n.navigate(url);
      const results=await Promise.allSettled([job.committed,job.finished]);
      log.push([count,...results.map(x=>x.reason.name)]);
    }
    return log;
  });
  assert.deepEqual(actual,[['push',true,true,1],['#photo2',true,true],'added',['',true,2,false],
    [true,true,false],'disposed',[true,true,-1,true],[true,true],[true,3],
    [true,'AbortError','AbortError','#photo3'],
    [0,'NotSupportedError','NotSupportedError'],[0,'AbortError','AbortError']]);
};

T.autofocusQueue = async ({page}) => {
  await page.goto(base+'/');
  const focused=await page.evaluate(async () => {
    const first=document.createElement('input'), second=document.createElement('button');
    first.autofocus=second.autofocus=true;
    document.body.appendChild(first);
    document.body.appendChild(second);
    first.remove();
    document.body.prepend(first);
    const early=document.activeElement===document.body;
    const flush=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    await flush();
    const winner=document.activeElement===second;
    second.blur();
    const last=document.createElement('textarea');
    last.autofocus=true;
    document.body.appendChild(last);
    await flush();
    return [early,winner,document.activeElement===document.body];
  });
  assert.deepEqual(focused,[true,true,true]);
};

T.adoptedWorld = async ({page}) => {
  await page.goto(base+'/panel#top');
  const before = await page.evaluate(async () => {
    const frame=document.createElement('iframe');
    const loaded=new Promise(r=>frame.onload=r);
    frame.hidden=true;
    frame.srcdoc='<!doctype html>';
    document.body.append(frame);
    await loaded;
    const w=frame.contentWindow;
    w.document.open();
    w.document.write('<!doctype html><body>');
    w.document.close();
    const url=w.document.URL;
    w.history.replaceState(null,'','/gallery/');
    const panel=document.createElement('main');
    panel.style.paddingTop='1400px';
    document.body.append(panel);
    const root=panel.attachShadow({mode:'open'});
    const b=w.document.createElement('button');
    b.textContent='Next photo';
    root.append(b);
    // Virtual document components can present a different parent chain
    // to their scripts while rendering in a shadow tree in the host.
    const real=Object.getOwnPropertyDescriptor(w.Node.prototype,'parentNode');
    Object.defineProperty(w.Node.prototype,'parentNode',{...real,get(){
      return this===b ? w.document : real.get.call(this);
    }});
    Object.defineProperty(b,'getRootNode',{value:()=>w.document});
    window.clips=[];
    const c=new w.AbortController();
    document.addEventListener('clip',()=>clips.push('clip'),{signal:c.signal});
    const dep=AbortSignal.any([c.signal]);
    document.dispatchEvent(new Event('clip'));
    c.abort('cancelled');
    document.dispatchEvent(new Event('clip'));
    b.onclick=()=>clips.push(b.parentNode===w.document && b.getRootNode()===w.document ? 'guest' : 'host');
    let rejected=false;
    try { AbortSignal.any([c]); } catch(e) { rejected=e instanceof TypeError; }
    const focus=new FocusEvent('focusout',{relatedTarget:b});
    return [url,w.document.URL,dep.reason,rejected,focus.relatedTarget===b];
  });
  assert.deepEqual(before,[base+'/panel',base+'/gallery/','cancelled',true,true]);
  await page.evaluate(() => {
    Object.defineProperty(document, 'URL', {value:'page override'});
    Object.defineProperty(document, 'custom', {get: () => 'page only'});
  });
  const c=await page.context().newCDPSession(page);
  try {
    const frameId=(await c.send('Page.getFrameTree')).frameTree.frame.id;
    const {executionContextId}=await c.send('Page.createIsolatedWorld',{frameId,worldName:'gallery'});
    const {result}=await c.send('Runtime.evaluate',{contextId:executionContextId,returnByValue:true,
      expression:`(() => { const root=document.querySelector('main').shadowRoot;
        const b=root.querySelector('button');
        return [b.parentNode===root, b.getRootNode()===root, document.URL,
          document.custom === undefined, document.location === window.location,
          document.location.href, document.implementation.createHTMLDocument().location === null];
      })()`});
    assert.deepEqual(result.value,[true,true,base+'/panel#top',true,true,base+'/panel#top',true]);
  } finally { await c.detach(); }
  await page.locator('button').first().click({timeout:5000});
  assert.deepEqual(await page.evaluate(()=>clips),['clip','guest']);
};

T.storage = async ({ page, context }) => {
  await page.goto(base + '/');
  await page.evaluate(() => { localStorage.setItem('k', 'v'); localStorage.other = 'x'; sessionStorage.s = '1'; });
  await page.goto(base + '/two');
  assert.deepEqual(await page.evaluate(() => [localStorage.k, localStorage.getItem('other'), sessionStorage.s, localStorage.length]), ['v', 'x', '1', 2]);
  const state = await context.storageState();
  assert.equal(state.origins[0]?.localStorage.find(e => e.name === 'k')?.value, 'v');
  await page.evaluate(() => localStorage.clear());
};
T.storageProtocol = async ({ page, context }) => {
  await page.goto(base + '/');
  const other = await context.newPage();
  const client = await context.newCDPSession(page);
  try {
    await other.goto(base + '/two');
    await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
    await other.evaluate(() => { window.changes = []; addEventListener('storage', e => changes.push([e.key, e.oldValue, e.newValue])); });
    const events = [];
    for (const suffix of ['Added', 'Updated', 'Removed', 'sCleared']) {
      client.on('DOMStorage.domStorageItem' + suffix, e => {
        if (e.storageId.isLocalStorage) events.push([suffix, e.key, e.oldValue, e.newValue]);
      });
    }
    await client.send('DOMStorage.enable');
    const storageId = {securityOrigin: base, isLocalStorage: true};
    const send = (method, args = {}) => client.send('DOMStorage.' + method, { storageId, ...args });
    await page.evaluate(() => { localStorage.name = 'old'; sessionStorage.name = 'tab'; });
    assert.deepEqual((await send('getDOMStorageItems')).entries, [['name', 'old']]);
    await other.waitForFunction(() => changes.length === 1);
    assert.deepEqual(await other.evaluate(() => [localStorage.name, sessionStorage.getItem('name'), changes[0]]), ['old', null, ['name', null, 'old']]);
    await send('setDOMStorageItem', {key:'name', value:'new'});
    await send('setDOMStorageItem', {key:'name', value:'new'});
    assert.equal(await page.evaluate(() => localStorage.name), 'new');
    await send('removeDOMStorageItem', {key:'name'});
    await send('setDOMStorageItem', {key:'', value:'ü'});
    await send('clear');
    assert.equal(await page.evaluate(() => localStorage.length), 0);
    assert.deepEqual(events, [
      ['Added', 'name', undefined, 'old'], ['Updated', 'name', 'old', 'new'],
      ['Removed', 'name', undefined, undefined], ['Added', '', undefined, 'ü'],
      ['sCleared', undefined, undefined, undefined],
    ]);
    await client.send('DOMStorage.disable');
    await page.evaluate(() => { localStorage.gone = 'remove'; delete localStorage.gone; });
    await send('setDOMStorageItem', {storageId: {storageKey: base+'/', isLocalStorage:false}, key:'name', value:'only'});
    await page.reload();
    assert.deepEqual(await page.evaluate(() => [localStorage.length, sessionStorage.name]), [0, 'only']);
    assert.equal(events.length, 5);
  } finally { await other.close(); await client.detach(); }
};
T.storageFrames = async ({ page }) => {
  await page.goto(base + '/');
  await page.evaluate(async () => {
    const child = document.createElement('iframe');
    const loaded = new Promise(done => { child.onload = done; });
    child.src = '/two';
    document.body.appendChild(child);
    await loaded;
    window.changes = [];
    addEventListener('storage', e => changes.push([e.key, e.newValue, e.storageArea === sessionStorage, sessionStorage.frame]));
    child.contentWindow.sessionStorage.frame = 'one';
    child.contentWindow.sessionStorage.frame = 'two';
  });
  await page.waitForFunction(() => changes.length === 2);
  assert.deepEqual(await page.evaluate(() => changes), [['frame', 'one', true, 'two'], ['frame', 'two', true, 'two']]);
};
T.requestFilters = async ({page,context}) => {
  if (real) return;
  await page.goto(base+'/');
  const c = await context.newCDPSession(page);
  const filters = options => c.send('Kitesurf.setOutboundFilters',options);
  const read = path => page.evaluate(async path=>{
    try { return (await fetch(path)).ok; } catch { return false; }
  },path);
  try {
    assert.equal(await read('/redirect'),true);
    assert.deepEqual(await filters({
      allowResourceTypes:['document','FETCH'],
      allowRequestPattern:['^http://127[.]0[.]0[.]1:[0-9]{2,5}/(?:api|redirect|two)\\b'],
      rejectRequestPattern:['/two$','[?]skip=(yes|true)$']
    }),{ok:true});
    assert.equal(await read('/api?skip=no'),true);
    assert.equal(await read('/api?skip=yes'),false);
    assert.equal(await read('/redirect'),false);
    assert.equal(await read('/'),false);
    await page.route('**/api?again=1',r=>r.continue({url:base+'/two'}));
    assert.equal(await read('/api?again=1'),false);
    const socket = await page.evaluate(()=>new Promise(resolve=>{
      const ws = new WebSocket(location.href.replace(/^http/,'ws'));
      ws.onopen = () => { ws.close(); resolve(true); };
      ws.onerror = () => resolve(false);
    }));
    assert.equal(socket,false);
    for (const source of ['[','x{1001}','(?=test)','(foo)\\1','(abc{100}){100}']) {
      const bad = await filters({allowRequestPattern:[source]});
      assert.equal(bad.ok,false,source);
      assert.ok(bad.error);
    }
    assert.equal(await read('/api?skip=true'),false);
    assert.deepEqual(await filters({rejectResourceTypes:['FeTcH']}),{ok:true});
    assert.equal(await read('/api'),false);
    await page.goto(base+'/two');
    assert.deepEqual(await filters({}),{ok:true});
    assert.equal(await read('/api'),true);
  } finally { await filters({}); await c.detach(); }
};
T.fixtureStorage = async ({browser,page,context}) => {
  if (real) return;
  const c = await context.newCDPSession(page);
  const load = (storageState,browserContextId) => c.send('Kitesurf.setStorageState',{storageState,browserContextId});
  const isolated = await browser.newContext();
  try {
    const second = await isolated.newPage(), tab = await context.newPage();
    await Promise.all([page.goto(base+'/'),second.goto(base+'/'),tab.goto(base+'/')]);
    await page.evaluate(()=>{
      window.oldStore = localStorage;
      oldStore.old='old'; sessionStorage.sessionValue='keep';
      document.cookie='old=pref; path=/';
    });
    await second.evaluate(()=>{localStorage.theme='other'});
    const fixture = {
      cookies:[{name:'contrast',value:'high',url:base+'/test'}],
      origins:[
        {origin:base,localStorage:[{name:'theme',value:'blue'}]},
        {origin:base+'/',localStorage:[{name:'theme',value:'green'},{name:'count',value:'2'}]}
      ]
    };
    await load(fixture);
    const read = () => page.evaluate(()=>[oldStore===localStorage,oldStore.length,oldStore.old ?? null,
      localStorage.theme,sessionStorage.sessionValue,document.cookie]);
    const good = [true,2,null,'green','keep','contrast=high'];
    assert.deepEqual(await read(),good);
    assert.deepEqual(await tab.evaluate(()=>[localStorage.theme,document.cookie]),['green','contrast=high']);
    assert.equal(await second.evaluate(()=>localStorage.theme),'other');
    await assert.rejects(load({cookies:[],origins:[{origin:base,localStorage:[{name:'key',value:1}]}]}));
    await assert.rejects(load({cookies:[{name:'x',value:'t',domain:'localhost',url:base}]}));
    assert.deepEqual(await read(),good);
    const other = await isolated.newCDPSession(second);
    const {targetInfo:{browserContextId}} = await other.send('Target.getTargetInfo');
    assert.ok(browserContextId);
    await load({origins:[{origin:base,localStorage:[{name:'theme',value:'grey'}]}]},browserContextId);
    assert.equal(await second.evaluate(()=>localStorage.theme),'grey');
    await tab.reload();
    assert.deepEqual(await tab.evaluate(()=>[localStorage.theme,document.cookie]),['green','contrast=high']);
    await load({});
    assert.deepEqual(await read(),[true,0,null,undefined,'keep','']);
    assert.equal(await second.evaluate(()=>localStorage.theme),'grey');
    await tab.close();
  } finally { await isolated.close(); await c.detach(); }
};
T.storageContexts = async ({ browser, page, context }) => {
  const isolated = await browser.newContext();
  try {
    const second = await isolated.newPage();
    await page.goto(base + '/');
    await second.goto(base + '/');
    await page.evaluate(() => { localStorage.token = 'first'; });
    await second.evaluate(() => { localStorage.token = 'second'; });
    const client = await context.newCDPSession(page);
    await client.send('Storage.clearDataForStorageKey', {storageKey:base+'/', storageTypes:'local_storage'});
    await page.waitForFunction(() => localStorage.getItem('token') === null);
    await Promise.all([page.reload(), second.reload()]);
    assert.equal(await page.evaluate(() => localStorage.getItem('token')), null);
    assert.equal(await second.evaluate(() => localStorage.token), 'second');
    await client.detach();
  } finally { await isolated.close(); }
};
T.initScripts = async ({ page }) => {
  await page.addInitScript(() => { window.early = document.readyState; });
  await page.addInitScript(v => { window.arg = v; }, { x: 1 });
  await page.goto(base + '/');
  assert.deepEqual(await page.evaluate(() => [early, arg.x]), ['loading', 1]);
};
T.popupOrigin = async ({page}) => {
  for (const flags of [
    'allow-scripts allow-popups',
    'allow-scripts allow-popups allow-popups-to-escape-sandbox',
    'allow-scripts allow-popups allow-same-origin',
  ]) {
    await page.goto(base + '/');
    const [popup] = await Promise.all([page.waitForEvent('popup'), page.evaluate(flags => {
      window.received = [];
      const frame = document.createElement('iframe');
      frame.id = 'sender';
      frame.sandbox = flags;
      window.onmessage = e => received.push([e.source === frame.contentWindow, e.data]);
      frame.srcdoc = `<script>
        window.onmessage = e => parent.postMessage([e.data, e.source === child], '*');
        const child = open('/two');
      </script>`;
      document.body.appendChild(frame);
    }, flags)]);
    try {
      await popup.waitForURL('**/two');
      const sent = await popup.evaluate(() => {
        opener.postMessage('reply','*');
        return [!!opener, window.origin];
      });
      await page.waitForFunction(() => received.length);
      assert.deepEqual(sent, [true, flags === 'allow-scripts allow-popups' ? 'null' : base]);
      assert.deepEqual(await page.evaluate(() => received), [[true,['reply',true]]]);
      await page.evaluate(() => document.getElementById('sender').remove());
      await popup.waitForFunction(() => window.opener === null);
    } finally {await popup.close()}
  }
};

T.popupAdoption = async ({page}) => {
  await page.goto(base);
  const [popup, initial] = await Promise.all([page.waitForEvent('popup'), page.evaluate(() => {
    sessionStorage.setItem('test','parent');
    window.aux = open('/two');
    return [!!aux.document.body,aux.opener===window,aux.parent===aux,aux.top===aux];
  })]);
  try {
    assert.deepEqual(initial,[true,true,true,true]);
    await popup.waitForURL('**/two');
    const before = await page.evaluate(() => {
      const button = document.createElement('button');
      button.textContent = 'before';
      button.onclick = () => {button.textContent = 'after';};
      document.body.append(button);
      window.moved = button;
      aux.document.body.append(button);
      return [button.ownerDocument===aux.document,aux.document.querySelector('button')===button,
        document.querySelector('button')===null,aux.document.title];
    });
    assert.deepEqual(before,[true,true,true,'Two']);
    assert.deepEqual(await popup.evaluate(() => {
      const button = document.querySelector('button');
      button.click();
      const original = sessionStorage.getItem('test');
      sessionStorage.setItem('test','popup');
      return [button===opener.moved,button.textContent,original,opener.sessionStorage.getItem('test')];
    }),[true,'after','parent','parent']);
    assert.equal(await page.evaluate(()=>moved.textContent),'after');
    await popup.reload();
    assert.equal(await popup.evaluate(()=>sessionStorage.getItem('test')),'popup');
    await page.goto(base+'/two');
    assert.equal(await popup.evaluate(()=>document.title),'Two');
    await page.evaluate(() => {
      window.onmessage = e => e.source.postMessage('reply to ' + e.data, e.origin);
    });
    await popup.evaluate(() => {
      window.onmessage = e => { if (e.source === opener) window.reply = e.data; };
      opener.postMessage('popup', '*');
    });
    await popup.waitForFunction(() => window.reply === 'reply to popup');
    await page.close();
    await popup.waitForFunction(() => window.opener === null);
    assert.equal(await popup.evaluate(()=>sessionStorage.getItem('test')),'popup');
    await popup.goto(base+'/');
    assert.equal(await popup.title(),'Home');
  } finally { await popup.close(); }
};
T.popups = async ({ page }) => {
  await page.goto(base + '/');
  // Let the initial empty document finish while the response is pending.
  await page.context().route(base + '/two', async route => {
    await new Promise(resolve => setTimeout(resolve, 85));
    await route.continue();
  });
  const [popup] = await Promise.all([page.waitForEvent('popup'), page.click('#blank')]);
  assert.equal(popup.url(), base + '/two');
  await popup.waitForLoadState();
  assert.equal(await popup.title(), 'Two');
  await popup.close();
  const [w] = await Promise.all([page.waitForEvent('popup'), page.evaluate(() => { window.open('/two'); })]);
  assert.equal(w.url(), base + '/two');
  await w.close();
  const [blank] = await Promise.all([page.waitForEvent('popup'), page.evaluate(() => {
    const aux = open('');
    aux.document.write('<title>First</title>');
    aux.document.close();
  })]);
  assert.equal(await blank.title(), 'First');
  await blank.close();
};
T.fileInputPaths = async ({page,context}) => {
  const dir = await mkdtemp(join(temp, 'files-'));
  const child = join(dir, 'nested');
  await mkdir(child);
  const a = join(dir, 'empty.txt'), b = join(child, 'image.PNG');
  await writeFile(a, '');
  await writeFile(b, Buffer.from([137,80,78,71,0,255]));
  await page.setContent('<input type=file multiple><input type=file webkitdirectory>');
  const c = await context.newCDPSession(page);
  try {
    const {root} = await c.send('DOM.getDocument');
    const select = async (selector,files) => {
      const {nodeId} = await c.send('DOM.querySelector', {nodeId:root.nodeId,selector});
      await c.send('DOM.setFileInputFiles', {nodeId,files});
      await page.waitForFunction(s => document.querySelector(s).files.length === 2, selector, {timeout:3000});
      return page.locator(selector).evaluate(el => Array.from(el.files, f =>
        [f.name, f.webkitRelativePath, f.type, f.size]).sort());
    };
    const plain = [['empty.txt','','text/plain',0],['image.PNG','','image/png',6]];
    assert.deepEqual(await select('input[multiple]', [a,b]), plain);
    const input = page.locator('input[multiple]');
    await input.setInputFiles([]);
    assert.equal(await input.evaluate(el => el.files.length), 0);
    const folder = dir.split('/').pop();
    assert.deepEqual(await select('input[webkitdirectory]', [dir]), [
      ['empty.txt',folder + '/empty.txt','text/plain',0],
      ['image.PNG',folder + '/nested/image.PNG','image/png',6],
    ]);
    if (!real) {
      // The pinned Playwright client rejects remote paths at the limit,
      // before DOM.setFileInputFiles. A failed transfer must be recoverable.
      const large = join(temp, 'limit.bin');
      await writeFile(large, '');
      await truncate(large, 50 * 1024 * 1024);
      await assert.rejects(input.setInputFiles(large), /Cannot transfer files larger than 50Mb/);
      await input.setInputFiles(b);
      assert.deepEqual(await input.evaluate(async el => [...new Uint8Array(await el.files[0].arrayBuffer())]), [137,80,78,71,0,255]);
    }
  } finally { await c.detach(); }
};
T.files = async ({ page }) => {
  await page.setContent('<input type=file id=f multiple><pre id=o></pre><script>f.onchange=async()=>{o.textContent=(await Promise.all([...f.files].map(async x=>x.name+":"+await x.text()))).join()}</script>');
  const path = join(temp, 'up.txt');
  await writeFile(path, 'upload me');
  await page.setInputFiles('#f', path);
  await page.waitForFunction(() => document.querySelector('#o').textContent === 'up.txt:upload me');
  await page.setInputFiles('#f', [{ name: 'a.txt', mimeType: 'text/plain', buffer: Buffer.from('A') }]);
  await page.waitForFunction(() => document.querySelector('#o').textContent === 'a.txt:A');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#f')]);
  assert.ok(chooser.isMultiple());
  await chooser.setFiles(path);
};
T.downloads = async ({ page }) => {
  await page.goto(base + '/');
  await page.setContent(`<a href="${base}/file">get</a>`);
  const [d] = await Promise.all([page.waitForEvent('download'), page.click('a')]);
  assert.equal(d.suggestedFilename(), 'report.txt');
  assert.equal(await readFile(await d.path(), 'utf8'), 'file body');
};
T.pseudoTargets = async ({page}) => {
  await page.setContent(`<style>body{margin:0}div,div::after{display:block;width:60px;height:60px}
    div::after{content:"";background:green}div.hide::after{content:none}</style><div></div>`);
  await page.evaluate(() => {
    const target = document.querySelector('div');
    const after = target.pseudo('::after');
    window.clickLog = [];
    target.addEventListener('mousedown',e => {
      clickLog.push(e.target === target,e.pseudoTarget === after,after.parent === target,
        after.element === target,after.type);
      target.className = 'hide';
    });
    target.addEventListener('click',e => clickLog.push(e.target === target,e.pseudoTarget === null));
  });
  await page.mouse.click(15,15);
  assert.deepEqual(await page.evaluate(() => clickLog),[true,true,true,true,'::after',true,true]);
};
T.composition = async ({page,context}) => {
  await page.setContent('<input value="abcd"><div style="width:200px;height:60px;overflow:auto"><section style="height:600px"></section></div>');
  const client = await context.newCDPSession(page);
  await page.evaluate(() => {
    const field = document.querySelector('input');
    field.focus();
    field.setSelectionRange(1,3);
    window.changes = [];
    for (const k of ['compositionstart','compositionend','compositionupdate','beforeinput','input','keydown','mousedown'])
      window.addEventListener(k,e => changes.push([e.type,e.data ?? '',e.isComposing ?? false]));
  });
  const state = () => page.evaluate(() => {
    const i = document.querySelector('input');
    return [i.value,i.selectionStart,i.selectionEnd,changes.splice(0)];
  });
  const send = (method,p) => client.send('Input.'+method,p);
  const compose = (text,more) => send('imeSetComposition',{text,selectionStart:0,selectionEnd:1,...more});
  const update = text => [['compositionupdate',text,false],['beforeinput',text,true],['input',text,true]];
  await compose('aa');
  assert.deepEqual(await state(),['aaad',1,2,[['compositionstart','bc',false],...update('aa')]]);
  await compose('bb');
  assert.deepEqual(await state(),['abbd',1,2,update('bb')]);
  await send('insertText',{text:'q'});
  assert.deepEqual(await state(),['aqd',2,2,[...update('q'),['compositionend','q',false]]]);
  await compose('x',{replacementStart:1,replacementEnd:2});
  await compose('',{selectionEnd:0});
  assert.deepEqual(await state(),['ad',1,1,[['compositionstart','q',false],...update('x'),...update(''),['compositionend','',false]]]);
  await send('setIgnoreInputEvents',{ignore:true});
  await send('insertText',{text:'X'});
  await send('dispatchKeyEvent',{type:'keyDown',key:'a'});
  await send('dispatchMouseEvent',{type:'mousePressed',x:10,y:15,button:'left'});
  assert.deepEqual(await state(),['aXd',2,2,[['beforeinput','X',false],['input','X',false]]]);
  await send('setIgnoreInputEvents',{ignore:false});
  await send('synthesizeScrollGesture',{x:40,y:48,yDistance:-70,speed:1600,gestureSourceType:'mouse'});
  await page.waitForFunction(() => document.querySelector('div').scrollTop === 70);
  await client.detach();
};
T.pinch = async ({page,context}) => {
  const c = await context.newCDPSession(page);
  await page.setViewportSize({width:640,height:480});
  await page.setContent(`<!doctype html><style>
    body{width:1280px;height:1200px;margin:0;background:#f4f4f4}
    #chip{position:absolute;left:120px;top:80px;background:orange;width:80px;height:80px}
  </style><div id="chip"></div>`);
  await page.evaluate(() => {
    window.changes = [];
    for (const type of ['resize','scroll']) visualViewport.addEventListener(type, () => changes.push(type));
    document.addEventListener('click', e => window.clicked = [e.target.id,e.clientX,e.clientY]);
    document.addEventListener('wheel', e => {
      if (e.ctrlKey && window.blockZoom) { e.preventDefault(); window.canceled = true; }
    }, {passive:false});
  });
  const pinch = scaleFactor => c.send('Input.synthesizePinchGesture',{x:160,y:120,scaleFactor,relativeSpeed:1500});
  const metrics = async () => {
    const {cssLayoutViewport:l,cssVisualViewport:v} = await c.send('Page.getLayoutMetrics');
    return [l.clientWidth,l.clientHeight,v.clientWidth,v.clientHeight,v.pageX,v.pageY,v.scale].map(n=>Math.round(n));
  };
  await pinch(2);
  assert.deepEqual(await metrics(),[640,480,320,240,80,60,2]);
  const {data} = await c.send('Page.captureScreenshot',{format:'png'});
  const rgb = colors(Buffer.from(data,'base64'),640,480);
  const pixel = (x,y) => rgb.readUIntBE(3*(y*640+x),3);
  assert.deepEqual([pixel(60,55),pixel(90,55),pixel(230,190),pixel(250,190)],
    [0xf4f4f4,0xffa500,0xffa500,0xf4f4f4]);
  for (const type of ['mousePressed','mouseReleased'])
    await c.send('Input.dispatchMouseEvent',{type,x:70,y:40,button:'left',clickCount:1});
  assert.deepEqual(await page.evaluate(()=>clicked),['chip',150,100]);
  assert.deepEqual(await page.evaluate(()=>{
    const v=visualViewport;
    return [innerWidth,innerHeight,v.width,v.height,v.offsetLeft,v.offsetTop,v.scale].map(n=>Math.round(n))
      .concat(changes.includes('resize'),changes.includes('scroll'));
  }),[640,480,320,240,80,60,2,true,true]);
  await page.evaluate(()=>{ scrollTo(0,100); window.blockZoom = true; });
  await pinch(1.5);
  assert.equal(await page.evaluate(()=>window.canceled),true);
  assert.deepEqual(await metrics(),[640,480,320,240,80,160,2]);
  assert.equal(await page.evaluate(()=>Math.round(visualViewport.pageTop)),160);
  await page.evaluate(()=>window.blockZoom = false);
  await pinch(0.25);
  assert.deepEqual(await metrics(),[640,480,640,480,0,100,1]);
  await c.send('Emulation.setPageScaleFactor',{pageScaleFactor:2});
  assert.deepEqual(await metrics(),[640,480,320,240,0,100,2]);
  await c.send('Emulation.setPageScaleFactor',{pageScaleFactor:1});
  assert.deepEqual(await metrics(),[640,480,640,480,0,100,1]);
  await page.evaluate(() => {
    window.counts = [];
    document.body.style.touchAction = 'none';
    for (const t of ['touchstart','touchend'])
      document.addEventListener(t,e=>counts.push(e.touches.length),{passive:false});
    // Let the compositor receive the listener and touch-action update.
    return new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())));
  });
  await c.send('Input.synthesizePinchGesture',{x:320,y:240,scaleFactor:2,gestureSourceType:'touch'});
  assert.deepEqual(await page.evaluate(()=>counts),[1,2,1,0]);
};
T.framePointerOrder = async ({page}) => {
  await page.goto(base+'/fixture.html');
  await page.setContent(`<iframe src="${base.replace('127.0.0.1','localhost')}/fixed-button"></iframe>`);
  const button = page.frameLocator('iframe').locator('button');
  const box = await button.boundingBox();
  // Playwright pipelines move, press and release for a click. Entering
  // a different frame must not let release arrive ahead of the press.
  await page.mouse.click(box.x + 25, box.y + 15);
  assert.deepEqual(await button.evaluate(b => b.ownerDocument.defaultView.received),
    [['mousedown',50,30], ['mouseup',50,30], ['click',50,30]]);
};
T.pointerRouting = async ({page,context}) => {
  await page.setViewportSize({width:500,height:400});
  await page.setContent(`<style>body{margin:0}#pad{width:100px;height:80px}</style>
    <div id="pad"></div><div style="height:1000px"></div>
    <iframe style="margin-left:70px;transform:scale(1.2) rotate(12deg)" srcdoc="
      <button style='position:fixed;left:25px;top:15px;width:50px;height:30px'
        onclick='window.hit=[event.clientX,event.clientY]'>Hit</button>"></iframe>`);
  const c = await context.newCDPSession(page);
  try {
    const {frameTree} = await c.send('Page.getFrameTree');
    const {executionContextId:contextId} = await c.send('Page.createIsolatedWorld',
      {frameId:frameTree.frame.id,worldName:'input'});
    await page.evaluate(() => {
      Object.defineProperty(window,'innerWidth',{value:0});
      window.log = [];
      const pad = document.getElementById('pad');
      pad.onpointerdown = e => {
        pad.setPointerCapture(e.pointerId);
        log.push(pad.hasPointerCapture(e.pointerId));
      };
      for (const type of ['gotpointercapture','pointerup','lostpointercapture'])
        pad.addEventListener(type, e => log.push(e.type));
      pad.onmousedown = e => log.push([e.clientX,e.clientY]);
    });
    const read = async () => (await c.send('Runtime.evaluate',
      {contextId,expression:'[innerWidth,window.innerWidth,typeof innerWidth]',returnByValue:true})).result.value;
    assert.deepEqual(await read(),[500,500,'number']);
    await page.setViewportSize({width:600,height:400});
    assert.deepEqual(await read(),[600,600,'number']);
    await page.mouse.move(20.1,30.9);
    await page.mouse.down();
    await page.mouse.move(250,110);
    await page.mouse.up();
    assert.deepEqual(await page.evaluate(() => window.log),
      [true,[20,30],'gotpointercapture','pointerup','lostpointercapture']);
    await page.locator('iframe').scrollIntoViewIfNeeded();
    await page.frameLocator('iframe').locator('button').click();
    const [x,y] = await page.frames()[1].evaluate(() => window.hit);
    assert.ok(Math.abs(x-50)<=2 && Math.abs(y-30)<=2, JSON.stringify({x,y}));
  } finally { await c.detach(); }
};
T.touchScroll = async ({page,context}) => {
  const client = await context.newCDPSession(page);
  const touch = (type,y) => client.send('Input.dispatchTouchEvent',{type,touchPoints:y ? [{x:80,y}] : []});
  await client.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
  try {
    for (const mode of ['auto','prevent','none']) {
      await page.setContent('<style>body{margin:0}div{width:180px;height:180px;overflow:auto}section{height:1500px}</style><div><section></section></div>');
      await page.evaluate(mode => {
        const el = document.querySelector('div');
        if (mode === 'none') el.style.touchAction = 'none';
        window.events = [];
        for (const name of ['scroll','scrollend','touchstart','touchend','touchmove','pointercancel','click'])
          el.addEventListener(name,e => {
            events.push(name);
            if (mode === 'prevent' && name === 'touchmove') e.preventDefault();
          },{passive:false});
      },mode);
      for (const [type,y] of [['touchStart',155],['touchMove',120],['touchMove',60],['touchEnd']]) {
        await touch(type,y);
        await page.waitForTimeout(70);
      }
      if (mode === 'auto') await page.waitForFunction(() => events.includes('scrollend'));
      const [top,events] = await page.evaluate(() => [document.querySelector('div').scrollTop,window.events]);
      if (mode === 'auto') {
        assert.ok(Math.abs(top-80) <= 2, 'drag scrolled '+top);
        assert.deepEqual(events.filter(e => e !== 'scroll' && e !== 'touchmove'),
          ['touchstart','pointercancel','touchend','scrollend']);
      } else {
        assert.equal(top,0);
        assert.deepEqual(events,['touchstart','touchmove','touchmove','touchend']);
      }
    }
    await touch('touchStart',80);
    await touch('touchEnd');
    await page.waitForFunction(() => events.includes('click'));
    assert.equal(await page.evaluate(() => events.filter(e => e === 'click').length),1);
  } finally {
    await client.send('Emulation.setTouchEmulationEnabled',{enabled:false});
    await client.detach();
  }
};
T.multiTouch = async ({page,context}) => {
  const client = await context.newCDPSession(page);
  await client.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:3});
  try {
    await page.setContent('<style>body{margin:0}div{width:180px;height:80px;touch-action:none}</style><div id=a></div><div id=b></div>');
    await page.evaluate(() => {
      window.contacts = [];
      const ids = list => Array.from(list,t => t.identifier);
      for (const name of ['touchstart','touchend','touchmove','touchcancel']) {
        document.body.addEventListener(name,e => {
          contacts.push([name,e.target.id,ids(e.touches),ids(e.targetTouches),ids(e.changedTouches)]);
        },{passive:false});
      }
      document.body.addEventListener('click',() => contacts.push('click'));
    });
    const send = (type,...touchPoints) => client.send('Input.dispatchTouchEvent',{type,touchPoints});
    const a = {id:3,x:100,y:45}, b = {id:6,x:90,y:120}, moved = {...b,x:20,y:33};
    await send('touchStart',a);
    await send('touchStart',b);
    await send('touchMove',moved);
    await send('touchEnd',moved);
    await send('touchEnd');
    const starts = [['touchstart','a',[3],[3],[3]],['touchstart','b',[3,6],[6],[6]]];
    await page.waitForFunction(() => contacts.length >= 5);
    assert.deepEqual(await page.evaluate(() => contacts.splice(0)),[
      ...starts,['touchmove','b',[3,6],[6],[6]],['touchend','b',[3],[],[6]],['touchend','a',[],[],[3]]
    ]);
    await send('touchStart',a,b);
    await send('touchCancel');
    await page.waitForFunction(() => contacts.length >= 4);
    const events = await page.evaluate(() => contacts);
    assert.deepEqual(events.slice(0,2),starts);
    assert.deepEqual(events.slice(2).sort(),[
      ['touchcancel','a',[],[],[3,6]],['touchcancel','b',[],[],[3,6]]
    ]);
  } finally {
    await client.send('Emulation.setTouchEmulationEnabled',{enabled:false});
    await client.detach();
  }
};
T.listBoxSizing = async ({page}) => {
  await page.setContent(`<!doctype html><style>
    select {font:16px/2 Arial;border:2px solid;padding:4px;}
  </style><select multiple><div><option>First</option></div><option>Second</option></select>`);
  assert.deepEqual(await page.evaluate(() => {
    const list = document.querySelector('select');
    const height = () => list.getBoundingClientRect().height;
    const sizes = [height()];
    list.lastElementChild.style.height = '25px';
    sizes.push(height());
    list.size = 3;
    sizes.push(height());
    list.lastElementChild.hidden = true;
    sizes.push(height());
    list.style.contain = 'size';
    sizes.push(height());
    list.style.containIntrinsicHeight = '100px';
    sizes.push(height());
    return sizes;
  }),[92.75,116,90,72.5625,66,112]);
};

// A skipped box can retain its last width. Check whether its child is
// actually visible too, including a selection containing no text.
T.offscreenRelevance = async ({page}) => {
  await page.setContent(`<!doctype html><style>
    section {display:inline-block;content-visibility:auto}
    i {display:block;width:60px;height:40px}
  </style><button>Top</button><div style="height:500vh"></div>
  <section><i tabindex=0></i></section><section><i>B</i></section>
  <section><i></i></section><section><i>D</i></section>`);
  const states = await page.evaluate(async () => {
    const boxes = Array.from(document.querySelectorAll('section'));
    const [a,b,c,d] = boxes.map(box => box.firstChild);
    const topButton = document.querySelector('button');
    const sel = getSelection(), states = [];
    const sample = async () => {
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      states.push([scrollY,...boxes.map(box => [
        box.offsetWidth, box.firstChild.checkVisibility({contentVisibilityAuto:true})
      ])]);
    };
    await sample();
    a.focus({preventScroll:true});
    await sample();
    a.style.width = '82px';
    await sample();
    topButton.focus({preventScroll:true});
    a.style.width = '95px';
    await sample();
    sel.selectAllChildren(boxes[2]);
    await sample();
    c.style.width = '74px';
    await sample();
    sel.empty();
    c.style.width = '102px';
    await sample();
    sel.setBaseAndExtent(d.firstChild,1,b.firstChild,0);
    await sample();
    sel.empty();
    await sample();
    // A scroll and focus that change nothing should not make this
    // transient hidden style discard the remembered width.
    boxes[0].style.contentVisibility = 'hidden';
    scrollTo({left:0,top:0});
    topButton.focus({preventScroll:true});
    boxes[0].style.contentVisibility = 'auto';
    await sample();
    return states;
  });
  const hidden = width => [width,false], shown = width => [width,true], zero = hidden(0);
  assert.deepEqual(states,[
    [0,zero,zero,zero,zero],
    [0,shown(60),zero,zero,zero],
    [0,shown(82),zero,zero,zero],
    [0,hidden(82),zero,zero,zero],
    [0,hidden(82),zero,shown(60),zero],
    [0,hidden(82),zero,shown(74),zero],
    [0,hidden(82),zero,hidden(74),zero],
    [0,hidden(82),shown(60),shown(102),shown(60)],
    [0,hidden(82),hidden(60),hidden(102),hidden(60)],
    [0,hidden(82),hidden(60),hidden(102),hidden(60)],
  ]);
};

T.scrollSnap = async ({page}) => {
  await page.setContent(`<style>
    #s{width:160px;height:60px;overflow:auto;scroll-snap-type:x mandatory;position:relative;scroll-padding-left:12px}
    i{position:absolute;width:60px;height:15px;scroll-margin-left:5px;scroll-snap-align:start}
    #b{left:300px}#c{left:600px}</style><div id=s><i></i><i id=b></i><i id=c></i></div>`);
  assert.deepEqual(await page.evaluate(() => [260,510,200,0].map(x => {
    const scroller = document.querySelector('#s');
    scroller.scrollLeft = x;
    return scroller.scrollLeft;
  })),[283,500,283,0]);
};
T.smoothScrolling = async ({page}) => {
  await page.setContent(`<style>
    section {width:160px;height:80px;overflow:auto;scroll-behavior:smooth}
    div {height:1400px}
  </style><section><div></div></section><section><div></div></section>`);
  assert.deepEqual(await page.evaluate(async () => {
    const [a,b] = document.querySelectorAll('section');
    const events = [];
    const ended = new Promise(resolve => a.addEventListener('scrollend', () => {
      events.push(a.scrollTop);
      resolve();
    }, {once:true}));
    const first = a.scrollTo({top:900});
    const other = b.scrollBy({top:1100, behavior:'smooth'});
    const initial = a.scrollTop;
    while (!a.scrollTop || !b.scrollTop) await new Promise(requestAnimationFrame);
    const intermediate = a.scrollTop < 900 && b.scrollTop < 1100;
    const repeated = a.scrollTo({top:900});
    const instant = b.scrollTo({top:40, behavior:'instant'});
    const results = await Promise.all([first,other,repeated,instant]);
    await ended;
    return [initial,intermediate,results.map(r => r.interrupted),events,a.scrollTop,b.scrollTop];
  }),[0,true,[true,true,false,false],[900],900,40]);
};
T.stickyOffsets = async ({page}) => {
  await page.setContent(`<!doctype html><style>
    body { margin: 0 }
    #scroller { width:220px; height:180px; overflow:auto; scroll-padding: 7px 0 0 11px }
    #stage { position:relative; width:900px; height:850px; padding: 41px 0 0 59px }
    #bar { position:sticky; left:15px; top:12px; width:60px; height:35px }
    #target { position:absolute; left:420px; top:490px; height:40px; width:60px }
  </style><div id="scroller"><div id="stage">
    <div id="bar"><button>Focus</button></div><div id="target"></div>
  </div></div>`);
  const result = await page.evaluate(() => {
    const s = document.querySelector('#scroller');
    const bar = document.querySelector('#bar');
    const target = document.querySelector('#target');
    const sample = () => {
      const r = bar.getBoundingClientRect();
      return [s.scrollLeft,s.scrollTop,r.left,r.top];
    };
    const seen = [sample()];
    s.scrollTo(79,20);
    seen.push(sample());
    s.scrollTo(30,60);
    seen.push(sample());
    target.scrollIntoView({block:'start',inline:'start'});
    seen.push(sample());
    bar.querySelector('button').focus();
    seen.push(sample());
    target.scrollIntoView({block:'nearest',inline:'nearest'});
    seen.push(sample());
    s.scrollTo(0,0);
    seen.push(sample());
    return seen;
  });
  // The target starts at (420,490). Apply the padding once. Neither
  // focusing the stuck button nor revealing the visible target moves it.
  const aligned = [409,483,15,12];
  assert.deepEqual(result, [
    [0,0,59,41], [79,20,15,21], [30,60,29,12],
    aligned, aligned, aligned, [0,0,59,41]
  ]);
};

T.scrolling = async ({ page }) => {
  await page.goto(base + '/tall');
  await page.click('#b');
  assert.equal(await page.textContent('#b'), 'hit');
  assert.ok((await page.evaluate(() => scrollY)) > 0);
  await page.locator('#deep').scrollIntoViewIfNeeded();
  assert.ok((await page.evaluate(() => s.scrollTop)) > 0);
  await page.evaluate(() => scrollTo(0, 0));
  await page.mouse.move(100, 100);
  await page.mouse.wheel(0, 250);
  await page.waitForFunction(() => scrollY === 250);
};
if (!real) T.sceneStream = async ({page}) => sceneStream(page,base);

T.screencast = async ({ page, context }) => {
  await page.setViewportSize({ width: 320, height: 200 });
  await page.setContent('<div style="width:60px;height:60px;background:red"></div>');
  await page.evaluate(() => {
    window.motion = document.querySelector('div').animate(
      { transform: ['translateX(0px)', 'translateX(200px)'] }, { duration: 1000, fill: 'both' });
    motion.pause();
    motion.currentTime = 0;
  });
  const cdp = await context.newCDPSession(page);
  const frames = [];
  cdp.on('Page.screencastFrame', frame => frames.push(frame));
  const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
  const ack = sessionId => cdp.send('Page.screencastFrameAck', { sessionId });
  const waitForFrame = async predicate => {
    const deadline = Date.now() + 5000;
    while (!frames.some(predicate) && Date.now() < deadline) await pause(10);
    const frame = frames.find(predicate);
    assert.ok(frame, 'expected screencast frame');
    return colors(Buffer.from(frame.data, 'base64'), 160, 100);
  };
  await cdp.send('Page.startScreencast', { format: 'png', maxWidth: 160, maxHeight: 100 });
  const before = await waitForFrame(() => true);
  const first = frames[0];
  if (!real) {
    const status = await cdp.send('Kitesurf.getScreencastStatus');
    assert.equal(status.active,true);
    assert.equal(status.inFlight,1);
    assert.equal(status.targetUrl,page.url());
  }
  const pixel = (rgb, x) => rgb.readUIntBE(3 * (160 * 15 + x), 3);
  assert.equal(pixel(before, 15), 0xff0000);
  assert.equal(pixel(before, 105), 0xffffff);
  assert.equal(first.metadata.deviceWidth, 320);
  await page.evaluate(() => motion.currentTime = 900);
  if (!real) {
    // Goose limits this stream to one outstanding frame. A stale ACK
    // must not release the next one.
    await ack(first.sessionId + 1);
    await pause(100);
    assert.equal(frames.length, 1);
  }
  await ack(first.sessionId);
  const after = await waitForFrame(f => f.data !== first.data);
  assert.equal(pixel(after, 15), 0xffffff);
  assert.equal(pixel(after, 105), 0xff0000);
  await cdp.send('Page.stopScreencast');
  if (!real) assert.equal((await cdp.send('Kitesurf.getScreencastStatus')).active,false);
  const count = frames.length;
  await ack(frames.at(-1).sessionId);
  await page.evaluate(() => motion.currentTime = 500);
  await pause(100);
  assert.equal(frames.length, count);
  await cdp.detach();
};
if (!real) T.castLifecycle = async ({page, context, browser}) => {
  await page.setViewportSize({width:160,height:100});
  await page.goto(base + '/two');
  const paint = color => page.evaluate(c => { document.documentElement.style.background = c; }, color);
  await paint('red');
  const cdp = await context.newCDPSession(page), root = await browser.newBrowserCDPSession();
  const {targetInfo:{targetId}} = await cdp.send('Target.getTargetInfo');
  const frames = [];
  cdp.on('Page.screencastFrame', frame => frames.push(frame));
  const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
  const next = async index => {
    const end = Date.now() + 4000;
    while (!frames[index] && Date.now() < end) await delay(15);
    assert.ok(frames[index], 'expected frame ' + index);
    return frames[index];
  };
  const ack = frame => cdp.send('Page.screencastFrameAck', {sessionId:frame.sessionId});
  const pixel = frame => colors(Buffer.from(frame.data,'base64'),160,100).readUIntBE(3*(90*160+150),3);
  try {
    await cdp.send('Page.startScreencast', {format:'png',maxWidth:160,maxHeight:100});
    const first = await next(0);
    assert.equal(pixel(first), 0xff0000);
    await ack(first);
    await delay(300);
    assert.equal(frames.length, 1, 'a static page must not send duplicate pictures');

    await paint('lime');
    const beforeNav = await next(1);
    assert.equal(pixel(beforeNav), 0x00ff00);
    await page.goto(base + '/fixture.html');
    await paint('blue');
    await ack(first);
    await delay(100);
    assert.equal(frames.length, 2, 'a stale acknowledgment must not unlock capture after navigation');

    await ack(beforeNav);
    const afterNav = await next(2);
    assert.equal(pixel(afterNav), 0x0000ff);
    assert(afterNav.sessionId > beforeNav.sessionId);
    assert.equal((await root.send('Kitesurf.getScreencastStatus', {targetId})).active, true);
    await page.close();
    const {targetInfos} = await root.send('Target.getTargets');
    assert(!targetInfos.some(info => info.targetId === targetId), 'closed page must leave the target list');
    assert.equal((await root.send('Kitesurf.getScreencastStatus', {targetId})).active, undefined);
  } finally { await root.detach(); }
};
T.castViewport = async ({page, context}) => {
  await page.setViewportSize({width:320,height:200});
  await page.setContent(`<!doctype html><style>
    body{margin:0;height:800px}div{position:absolute;left:40px;top:230px;width:40px;height:30px;background:red}
    i{position:fixed;left:0;top:0;width:10px;height:10px;background:blue}
  </style><div></div><i></i>`);
  const cdp = await context.newCDPSession(page);
  const frames = [];
  cdp.on('Page.screencastFrame', frame => frames.push(frame));
  const next = async predicate => {
    const deadline = Date.now()+5000;
    for (;;) {
      if (frames.length) {
        const frame = frames.shift();
        if (predicate(frame.metadata)) return frame;
        await cdp.send('Page.screencastFrameAck',{sessionId:frame.sessionId});
      }
      assert(Date.now()<deadline, 'expected screencast metadata and pixels from the same viewport');
      await new Promise(resolve => setTimeout(resolve,10));
    }
  };
  try {
    await page.evaluate(() => {
      const marker = document.querySelector('i');
      window.frameCount = 0;
      requestAnimationFrame(function tick() {
        marker.style.width = 8 + (++frameCount % 8) + 'px';
        window.moving = requestAnimationFrame(tick);
      });
    });
    await cdp.send('Page.startScreencast',{format:'png',maxWidth:160,maxHeight:100});
    const first = await next(m => m.scrollOffsetY === 0);
    await page.evaluate(() => scrollTo(0,200));
    await cdp.send('Emulation.setPageScaleFactor',{pageScaleFactor:2});
    await cdp.send('Page.screencastFrameAck',{sessionId:first.sessionId});
    const zoomed = await next(m => m.scrollOffsetY === 200 && m.pageScaleFactor === 2);
    const rgb = colors(Buffer.from(zoomed.data, 'base64'),160,100);
    assert.equal(rgb.readUIntBE(3*(40*160+50),3),0xff0000);
    assert.equal(rgb.readUIntBE(3*(20*160+25),3),0xffffff);
    assert.equal(zoomed.metadata.deviceWidth,320);
    await cdp.send('Page.screencastFrameAck',{sessionId:zoomed.sessionId});
    await page.evaluate(() => {
      cancelAnimationFrame(moving);
      document.querySelector('div').style.background = 'lime';
      scrollTo(0,190);
    });
    const final = await next(m => m.scrollOffsetY === 190);
    assert.equal(colors(Buffer.from(final.data,'base64'),160,100).readUIntBE(3*(50*160+50),3),0x00ff00);
  } finally {
    await cdp.send('Page.stopScreencast');
    await cdp.detach();
  }
};
T.screens = async ({ page }) => {
  await page.setViewportSize({ width: 500, height: 400 });
  await page.goto(base + '/tall');
  assert.equal(await page.evaluate(() => innerWidth + 'x' + innerHeight), '500x400');
  const size = b => [b.readUInt32BE(16), b.readUInt32BE(20)];
  assert.deepEqual(size(await page.screenshot()), [500, 400]);
  const full = size(await page.screenshot({ fullPage: true }));
  assert.equal(full[0], 500);
  assert.ok(full[1] > 3000);
  await page.goto(base + '/app');
  assert.deepEqual(size(await page.locator('.box').screenshot()), [120, 80]);
  await page.emulateMedia({ colorScheme: 'dark', media: 'print' });
  assert.deepEqual(await page.evaluate(() => [matchMedia('(prefers-color-scheme: dark)').matches, matchMedia('print').matches]), [true, true]);
};
T.printLayers = async ({ page }) => {
  const width = 800, height = 600;
  await page.setViewportSize({ width, height });
  await page.emulateMedia({ media: 'print' });
  const pixels = async () => colors(await page.screenshot(), width, height);
  const sheets = async () => {
    const pdf = await page.pdf({ width: '800px', height: '600px' });
    return Number(pdf.toString('latin1').match(/\/Count\s+(\d+)/)?.[1]);
  };
  // Nested magnification must not multiply the size of the sampling margin.
  await page.setContent(`<style>* { position:absolute; border:3px solid black;
    border-right:none; transform:scale(50); mix-blend-mode:screen }</style>
    <div><div><div><div><div></div></div></div></div></div>`);
  assert((await pixels()).every(v => v === 255));
  assert.equal(await sheets(), 1);
  await page.setContent('<div style="position:absolute;top:1250px;transform:translateY(1200px)">end</div>');
  assert.equal(await sheets(), 3);

  // Both screenshots are blank, but the viewport-height frameset overflows
  // the first sheet. Check the actual printed output as well as geometry.
  await page.setContent('<body></body>');
  assert.equal(await sheets(), 1);
  await page.setContent('<style>*{overflow-y:auto}</style><table><th><span></span></th></table>');
  assert.deepEqual(await page.evaluate(() => {
    const f = document.querySelector('span').appendChild(document.createElement('frameset'));
    return [f.offsetWidth, f.offsetHeight];
  }), [width, height]);
  assert((await pixels()).every(v => v === 255));
  assert.equal(await sheets(), 2);

  await page.emulateMedia({ media: 'screen' });
  await page.setContent(`<body style="background:blue"><div style="width:40px;height:40px;
    background:red;transform:scale(2);mix-blend-mode:screen"></div></body>`);
  const rgb = await pixels();
  assert.equal(rgb.readUIntBE(3 * (20 * width + 20), 3), 0xff00ff);
  assert.equal(rgb.readUIntBE(3 * (100 * width + 100), 3), 0x0000ff);
};
T.pdf = async ({ page }) => {
  await page.goto(base + '/app');
  assert.equal((await page.pdf()).subarray(0, 5).toString(), '%PDF-');
  // An item that fits on one sheet must move as a unit. The resulting
  // extra space must disappear on taller paper and on return to screen.
  await page.setContent(`<!doctype html><style>
    body { margin: 0 } section { display: flex } article { break-inside: avoid; height: 100px }
  </style><div style="height:150px"></div><section><article>Keep together</article></section>
  <footer style="height:130px"></footer>`);
  const top = () => page.locator('footer').evaluate(el => el.getBoundingClientRect().top);
  assert.equal(await top(), 250);
  for (const [height, count] of [[200, 3], [400, 1], [200, 3]]) {
    const pdf = await page.pdf({ width: '400px', height: height + 'px' });
    assert.equal(Number(pdf.toString('latin1').match(/\/Count\s+(\d+)/)?.[1]), count);
    assert.equal(await top(), 250);
  }
};
T.pageSelectors = async ({page}) => {
  const sheets = async () => {
    const pdf = (await page.pdf({preferCSSPageSize:true})).toString('latin1');
    return Array.from(pdf.matchAll(/\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)/g),
      box => [Math.round(Number(box[1])), Math.round(Number(box[2]))]);
  };
  await page.setContent(`<!doctype html><style>
    @page { size: 4in 5in; margin: 0 }
    @page :first { size: 3in 5in }
    @page :left { size: 6in 5in }
    @page chapter { size: 7in 5in }
    @page chapter:first { size: 8in 5in }
    body { margin: 0 }
    article { page: chapter }
  </style><main><article>One</article><article>Two</article></main>
  <div>Three</div><article>Four</article>`);
  const width = await page.evaluate(() => document.body.offsetWidth);
  // Same-named siblings stay together. The first descendant sets the
  // first sheet and the unnamed block starts on a left sheet.
  assert.deepEqual(await sheets(), [[576,360],[432,360],[504,360]]);
  assert.equal(await page.evaluate(() => document.body.offsetWidth),width);
  await page.evaluate(() => document.documentElement.dir = 'rtl');
  assert.deepEqual(await sheets(), [[576,360],[288,360],[504,360]]);
  await page.evaluate(() => {
    document.querySelectorAll('article').forEach(el => el.style.page = 'auto');
  });
  assert.deepEqual(await sheets(), [[216,360]]);
  // The positioned flow has its own writing mode and page breaks.
  await page.setContent(`<!doctype html><style>
    @page { size: 4in 5in; margin: 0 }
    html { writing-mode: vertical-rl }
    body { margin: 0 }
    main { position: absolute; top: 0; left: 0; writing-mode: horizontal-tb }
  </style><main><div style="page:a">One</div><div style="page:b">Two</div></main>`);
  assert.deepEqual(await sheets(), [[288,360],[288,360]]);
};
T.cssPaper = async ({ page, context }) => {
  const geometry = data => {
    const pdf = data.toString('latin1');
    const box = pdf.match(/\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)/);
    return [Number(box[1]), Number(box[2]), Number(pdf.match(/\/Count\s+(\d+)/)[1])];
  };
  const dimensions = async (preferCSSPageSize = true) => geometry(await page.pdf({preferCSSPageSize}));
  await page.setContent(`<!doctype html><style>
    body { margin: 0 }
    @media print {
      @page { size: 5in 3in; margin: 0.5in !important }
      @page { margin: 0; size: 4in portrait }
      @page appendix { size: 2in }
    }
    @media screen { @page { size: letter } }
    @media print and (min-width: 10000px) { @page { size: 6in } }
  </style><div style="height:380px;background:red"></div>`);
  assert.deepEqual(await dimensions(), [360,216,2]);
  // Fixed Letter paper should preserve the CSS breaks.
  assert.deepEqual(await dimensions(false), [792,612,2]);
  await page.evaluate(() => document.querySelector('style').textContent =
    ':root { --paper:400px; --gap:10% } @page { size:var(--paper); margin:0; margin-block-end:var(--gap) } body {margin:0}');
  assert.deepEqual(await dimensions(), [300,300,2]);
  // Direct CDP delivery and Playwright's streamed PDF must agree.
  const session = await context.newCDPSession(page);
  try {
    const {data} = await session.send('Page.printToPDF', {preferCSSPageSize:true});
    assert.deepEqual(geometry(Buffer.from(data, 'base64')), [300,300,2]);
  } finally { await session.detach(); }
  await page.evaluate(() => document.querySelector('style').textContent =
    '@page { size: landscape letter; margin: 0 } body { margin: 0 }');
  assert.deepEqual(await dimensions(), [792,612,1]);
  await page.evaluate(() => document.querySelector('style').textContent =
    '@page { size:5in 3in; margin:1.75in }');
  assert.deepEqual(await dimensions(), [612,792,1]);
  await page.evaluate(() => document.querySelector('style').remove());
  assert.deepEqual(await dimensions(), [612,792,1]);
};
T.contexts = async ({ browser }) => {
  const a = await browser.newContext({ userAgent: 'My UA', viewport: { width: 300, height: 200 } });
  const b = await browser.newContext();
  const p = await a.newPage(), q = await b.newPage();
  await p.goto(base + '/ua');
  assert.equal(await p.textContent('body'), 'My UA');
  assert.equal(await p.evaluate(() => navigator.userAgent + innerWidth), 'My UA300');
  await p.goto(base + '/cookie');
  await q.goto(base + '/cookie');
  assert.equal(await q.textContent('#o'), '');
  await a.close();
  await b.close();
};
T.modules = async ({ page }) => {
  await page.goto(base + '/module');
  await page.waitForFunction(() => document.querySelector('#o').textContent === 'hello module!', null, { timeout: 3000 });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(base + '/modules');
  await page.waitForFunction(() => window.done && log.some(x => String(x).startsWith('dynamic')));
  const log = await page.evaluate(() => [...log, cycle]);
  const at = log.findIndex(x => String(x).startsWith('dynamic'));
  assert.deepEqual(log.splice(at, 1), ['dynamic defaultf']);
  assert.deepEqual(log, ['classic object', '42|42|A|1|a,again,inc,lib,n,own|true|json|x|true|', 2, 'waited', 'TypeError: Assignment to constant variable.', 2, 42, 'Module', true, true, 'Error: bad module', 'TypeError', 1, 2, 'end', true]);
  assert.deepEqual(errors, ["The requested module './mod/lib.js' does not provide an export named 'missing'"]);
};
T.detachedDocuments = async ({page,context}) => {
  await page.goto(base + '/');
  const c = real ? null : await context.newCDPSession(page);
  const targetId = c && (await c.send('Target.getTargetInfo')).targetInfo.targetId;
  const counts = [];
  for (let batch = 0; batch < 8; batch++) {
    const n = await page.evaluate(batch => {
      const parser = new DOMParser();
      let n = 0;
      for (let i=0; i<30; i++) {
        const doc = document.implementation.createHTMLDocument('created');
        const parsed = parser.parseFromString('<title>parsed</title><p>hello</p>', 'text/html');
        if (batch === 0 && i === 0) window.savedNodes = [doc.body, parsed.querySelector('p').firstChild];
        if (doc.body && parsed.body.textContent === 'hello') n++;
      }
      return n;
    }, batch);
    assert.equal(n, 30);
    if (c && (batch === 1 || batch === 7)) {
      await c.send('Kitesurf.boaForceCollect', {targetId});
      counts.push((await c.send('Kitesurf.getMemoryStats', {targetId})).domNodes);
    }
  }
  if (c) {
    await c.detach();
    assert.ok(counts[1] <= counts[0] + 20, JSON.stringify(counts));
  }
  assert.deepEqual(await page.evaluate(() => savedNodes.map(n => [n.ownerDocument.title,
    n.ownerDocument.defaultView === null, n.textContent])), [['created',true,''],['parsed',true,'hello']]);
};
T.frameScriptURL = async ({page}) => {
  await page.goto(base + '/');
  const rows = await page.evaluate(async () => {
    const run = async code => {
      const f = document.createElement('iframe');
      f.src = 'javascript:' + code;
      let loads = 0;
      f.onload = () => loads++;
      document.body.appendChild(f);
      const w = f.contentWindow, old = w.document;
      w.marker = 42;
      let oldEvent = false;
      old.addEventListener('probe', () => oldEvent = true);
      const message = new Promise(resolve => {
        w.postMessage(10, '*');
        w.onmessage = e => resolve([e.data, e.origin === location.origin, w.document.body.textContent]);
      });
      const data = await message;
      old.dispatchEvent(new Event('probe'));
      const row = [w.marker, loads, old === w.document, old.defaultView === null, oldEvent, ...data];
      f.remove();
      return row;
    };
    return [await run("'<b>New</b>'"), await run("''"), await run('void 0')];
  });
  assert.deepEqual(rows, [
    [42,1,false,true,false,10,true,'New'],
    [42,1,false,true,false,10,true,''],
    [42,1,true,false,true,10,true,''],
  ]);
};
T.frameFocus = async ({page}) => {
  await page.goto(base + '/');
  const result = await page.evaluate(() => {
    const add = (doc, tag) => doc.body.appendChild(doc.createElement(tag));
    const a = add(document, 'iframe'), b = add(document, 'iframe');
    const first = a.contentDocument, second = b.contentDocument;
    const input = add(first, 'input');
    const events = [], snapshots = [];
    for (const [name, w] of [['root', window], ['a', a.contentWindow], ['b', b.contentWindow]]) {
      w.addEventListener('focus', () => events.push(name + '+'));
      w.addEventListener('blur', () => events.push(name + '-'));
    }
    const record = () => snapshots.push([
      ...[document, first, second].map(d => d.hasFocus()),
      document.activeElement === a ? 'a' : document.activeElement === b ? 'b' : 'body',
      first.activeElement === input,
    ]);
    record();
    input.focus();
    a.contentWindow.focus();
    record();
    b.contentWindow.focus();
    record();
    b.remove();
    record();
    window.focus();
    record();
    return [snapshots, events];
  });
  assert.deepEqual(result, [[
    [true, false, false, 'body', false],
    [true, true, false, 'a', true],
    [true, false, true, 'b', false],
    [false, false, false, 'body', false],
    [true, false, false, 'body', false],
  ], ['root-', 'a+', 'a-', 'b+', 'root+']]);
};
T.nestedDocuments = async ({page}) => {
  for (const tag of ['object','iframe']) {
    const endpoint = base+'/repeat-'+tag;
    let count = 0;
    await page.route(endpoint+'**',route => {
      // Bound the fixture even in a browser which follows every repetition.
      const level = ++count, attr = tag === 'object' ? 'data' : 'src';
      const child = `<${tag} ${attr}="#${level}" onload="this.title='loaded'" onerror="this.title='failed'"></${tag}>`;
      return route.fulfill({contentType:'text/html',body:'<!doctype html>'+(level <= 3 ? child : 'end')});
    });
    await page.goto(endpoint);
    assert.equal(count,2,tag);
    assert.deepEqual(await page.evaluate(tag => {
      const first = document.querySelector(tag);
      const next = first.contentDocument.querySelector(tag);
      return [first.title,first.contentWindow.location.hash,next.title,next.contentDocument.URL];
    },tag),['loaded','#1','','about:blank']);
  }
};
T.pngOrientationProfiles = async ({page}) => {
  const chunk = (type, data) => {
    const bytes = Buffer.alloc(data.length + 12);
    bytes.writeUInt32BE(data.length);
    bytes.write(type,4);
    data.copy(bytes,8);
    bytes.writeUInt32BE(crc32(bytes.subarray(4,-4)),bytes.length-4);
    return bytes;
  };
  const tiff = Buffer.from('4d4d002a00000008000101120003000000010006000000000000','hex');
  const exif = Buffer.concat([Buffer.from('Exif\0\0'),tiff]);
  const profile = Buffer.from(`\nexif\n    ${exif.length}\n${exif.toString('hex')}\n`);
  const text = data => chunk('zTXt',Buffer.concat([Buffer.from('Raw profile type exif\0\0'),data]));
  const early = text(deflateSync(profile));
  const bad = deflateSync(profile);
  bad[bad.length-1] ^= 1;
  const upright = Buffer.from(tiff);
  upright.writeUInt16BE(1,18);
  // Two pixels wide before rotation. The standard chunk has priority
  // over older text profiles in either order. Late metadata is ignored.
  const standard = chunk('eXIf',upright);
  const png = (before,after=[]) => 'data:image/png;base64,'+Buffer.concat([
    Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',Buffer.from('00000002000000010802000000','hex')),
    ...before,chunk('IDAT',deflateSync(Buffer.from([0,255,0,0,0,0,255]))),...after,chunk('IEND',Buffer.alloc(0))
  ]).toString('base64');
  const images = [png([early]),png([early,standard]),png([standard,early]),png([],[early]),
    png([text(bad)]),png([text(deflateSync(Buffer.concat([profile,Buffer.alloc(150000,32)])))])];
  assert.deepEqual(await page.evaluate(urls => Promise.all(urls.map(async url=>{
    const img = new Image();
    img.src=url;
    await img.decode();
    return [img.naturalWidth,img.naturalHeight];
  })),images),[[1,2],[2,1],[2,1],[2,1],[2,1],[2,1]]);
};
T.fittedSvgDocuments = async ({page}) => {
  await page.context().route(base + '/fitted/**', route => {
    const file = route.request().url().split('/').pop().replace(/\.svg$/, '');
    if (file === 'html') return route.fulfill({contentType:'text/html', body:'<!doctype html>plain'});
    const dimensions = {fixed:'width="16" height="8"', missing:'', zero:'width="100" height="0"'}[file];
    return route.fulfill({contentType:'image/svg+xml', body:
      `<svg xmlns="http://www.w3.org/2000/svg" ${dimensions} viewBox="0 0 16 8">
       <rect width="16" height="8" fill="green"/></svg>`});
  });
  await page.goto(base);
  await page.setContent(`<!doctype html><style>
    body{margin:0}object,embed{vertical-align:top;width:100px;height:100px;object-fit:contain}
  </style><object data="/fitted/fixed.svg"></object><embed src="/fitted/missing.svg"><object data="/fitted/zero.svg"></object>`);
  await page.waitForFunction(() => Array.from(document.querySelectorAll('object,embed')).every(e => e.getSVGDocument()), null, {timeout:3000});
  const sizes = () => page.evaluate(() => Array.from(document.querySelectorAll('object,embed'), e => {
    const doc = e.getSVGDocument(), r = doc.documentElement.getBoundingClientRect();
    return [doc.defaultView.innerWidth,doc.defaultView.innerHeight,r.width,r.height];
  }));
  const contained = [100,50,100,50];
  assert.deepEqual(await sizes(),[contained,contained,contained]);
  await page.evaluate(() => {
    const o = document.querySelector('object');
    window.hits = [];
    for (const t of [o, o.contentDocument]) t.addEventListener('pointerdown', e => {
      hits.push([e.target.localName,e.clientX,e.clientY]);
    });
  });
  await page.mouse.click(25,10);
  await page.mouse.click(25,60);
  assert.deepEqual(await page.evaluate(() => hits), [['object',25,10],['rect',25,35]]);
  await page.evaluate(() => {
    document.querySelector('object').style.objectFit = 'cover';
    document.querySelector('embed').style.objectFit = 'none';
  });
  assert.deepEqual(await sizes(),[[200,100,200,100],contained,contained]);
  await page.mouse.click(25,60);
  assert.deepEqual(await page.evaluate(() => hits.at(-1)), ['rect',75,60]);
  const change = file => page.evaluate(file => new Promise(resolve => {
    const o = document.querySelector('object');
    o.onload = () => resolve([o.contentWindow.innerWidth,o.contentWindow.innerHeight]);
    o.data = '/fitted/' + file;
  }), file);
  assert.deepEqual(await change('html'), [100,100]);
  assert.deepEqual(await change('fixed'), [200,100]);
};
T.embeddedContent = async ({page}) => {
  await page.setViewportSize({width:192,height:80});
  const loaded = [];
  await page.context().route(base+'/objects/**', r => {
    const file = r.request().url().split('/').pop();
    loaded.push(file);
    if (file === 'scene') return r.fulfill({ contentType:'image/svg+xml',
      body:'<svg xmlns="http://www.w3.org/2000/svg" width="72" height="38"><rect width="100%" height="100%" fill="green"/></svg>' });
    if (file === 'picture' || file === 'red.png') return r.fulfill({contentType:'image/png',
      body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==','base64')});
    return r.fulfill({status:404, contentType:'text/html', body:'missing'});
  });
  await page.goto(base);
  await page.setContent(`<!doctype html><style>
    body{margin:0}object{vertical-align:top}span{background:orange;display:inline-block;width:20px;height:20px}
  </style><object data="/objects/scene" name="scene"></object><object data="/objects/missing"><span></span></object><object data="/objects/red.png" width="16" height="16"></object><object data="/objects/picture" width="20" height="20"></object>`);
  assert.deepEqual(await page.evaluate(() => {
    const [svg, missing, image, doc] = document.querySelectorAll('object');
    return [svg.offsetWidth,svg.offsetHeight,svg.getSVGDocument() === svg.contentDocument,
      window.scene === svg.contentWindow, missing.contentWindow === null, missing.firstChild.offsetWidth,
      image.contentWindow === null, doc.contentDocument.contentType, window.length];
  }),[72,38,true,true,true,20,true,'image/png',2]);
  assert.deepEqual(loaded.sort(),['missing','picture','red.png','scene']);
  const rgb = colors(await page.screenshot(),192,80);
  const at = x => rgb.readUIntBE(3*(192*7+x),3);
  assert.deepEqual([at(15),at(80),at(100)],[0x008000,0xffa500,0xff0000]);
  await page.evaluate(() => {
    const o = document.querySelector('object');
    o.getSVGDocument().documentElement.setAttribute('width','95');
  });
  await page.waitForFunction(() => document.querySelector('object').offsetWidth === 95);
  await page.setContent(`<!doctype html><object data="/two" name="inside"><object data="/objects/unexpected"></object></object>`);
  assert.equal(await page.evaluate(() => window.inside.document.title),'Two');
  assert.equal(loaded.includes('unexpected'),false);
};

T.frames = async ({ page }) => {
  await page.goto(base + '/frames');
  assert.equal(await page.frameLocator('iframe').locator('h1').innerText({ timeout: 3000 }), 'Two');
  // An iframe can run its own HTML parser while the parent is between tokens.
  const html = `<!doctype html><body><iframe></iframe><p>First<script>
    document.querySelector('iframe').contentDocument.body.innerHTML = '<strong>Child</strong>';
  </script><div>Second</div>`;
  await page.goto('data:text/html,' + encodeURIComponent(html));
  assert.deepEqual(await page.evaluate(() => [document.querySelector('div').parentNode.localName,
    document.querySelector('iframe').contentDocument.body.textContent]), ['body','Child']);
};
T.syncFrameLayout = async ({page}) => {
  await page.setContent(`<!doctype html><iframe style="width:60px;height:80px" srcdoc="<!doctype html>
    <style>body{margin:0;--tier:if(media(height < 100px): short; else: tall)}</style>
    <iframe style='display:block;width:50vw;height:20px'></iframe>"></iframe>`);
  // All reads take place in the same task as the parent mutations.
  const rows = await page.evaluate(() => {
    const frame = document.querySelector('iframe'), w = frame.contentWindow;
    const child = w.document.querySelector('iframe').contentWindow;
    const style = getComputedStyle(w.document.body);
    return [[60,80],[180,100],[120,90]].map(([width,height]) => {
      frame.style.width = width + 'px';
      frame.style.height = height + 'px';
      return [child.innerWidth, w.innerHeight, style.getPropertyValue('--tier'), w.document.body.offsetWidth];
    });
  });
  assert.deepEqual(rows, [[30,80,'short',60],[90,100,'tall',180],[60,90,'short',120]]);
};
T.frameViewport = async ({page}) => {
  await page.setContent(`<!doctype html><iframe style="display:none" srcdoc="<!doctype html><style>body{margin:0}</style><div style=width:100vw;height:20px></div><iframe style=width:50px;height:20px;zoom:1.25></iframe>"></iframe>`);
  const size = async style => {
    await page.evaluate(css => { document.querySelector('iframe').style.cssText = css; }, style);
    // Let the new viewport reach both embedded documents.
    return page.evaluate(async () => {
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const w = document.querySelector('iframe').contentWindow;
      const child = w.document.querySelector('iframe').contentWindow;
      const el = w.document.body.firstChild;
      return [w.innerWidth, w.innerHeight, w.devicePixelRatio, w.document.documentElement.clientWidth,
        el.getClientRects().length, el.getBoundingClientRect().width, child.innerWidth, child.visualViewport.width,
        child.devicePixelRatio, child.document.documentElement.clientWidth];
    });
  };
  assert.deepEqual(await size('display:none'), [0,0,1,0,0,0,0,0,1,0]);
  assert.deepEqual(await size('box-sizing:border-box;width:212.6px;height:108.4px;padding:4px 5.2px;border:2px solid;transform:scale(1.8)'),
    [198,96,1,198,1,198,50,50,1.25,50]);
  assert.deepEqual(await size('width:160px;height:100px;zoom:1.75'), [160,100,1.75,160,1,160,50,50,2.1875,50]);
  // The window retains the last viewport, even while descendants have no boxes.
  assert.deepEqual(await size('display:none'), [160,100,1.75,160,0,0,50,50,2.1875,0]);
  assert.deepEqual(await size('width:0;height:0'), [0,0,1,0,1,0,50,50,1.25,50]);
};
T.frameGlobals = async ({page}) => {
  await page.goto(base + '/');
  const result = await page.evaluate(async () => {
    const children = await Promise.all(['A','B'].map(title => new Promise(resolve => {
      const frame = document.createElement('iframe');
      frame.onload = () => resolve(frame.contentWindow);
      frame.srcdoc = `<title>${title}</title><script>
        window.sample = async function sample() {
          await Promise.resolve();
          const item = document.createElement("p");
          return [document.title, window === globalThis, item.ownerDocument === document, parent.document.title];
        };
      </script>`;
      document.body.append(frame);
    })));
    // Read lazy function properties before calling with a foreign receiver.
    const [a,b] = children;
    const readA = a.sample, readB = b.sample;
    const names = [readA.name,readB.length,a.Document.prototype.createElement.name];
    b.document.title = 'Updated';
    return [names,await readB.call(a),await readA.call(b),document.title];
  });
  assert.deepEqual(result,[['sample',0,'createElement'],['Updated',true,true,'Home'],['A',true,true,'Home'],'Home']);
};
T.highlights = async ({page}) => {
  await page.setViewportSize({width:240,height:100});
  await page.setContent(`<!doctype html>
    <style>
      body {margin:0; font:16px/28px "Courier New"; --tone: red}
      span, input {font:20px/28px "Courier New"; white-space:pre; --tone: orange}
      input {display:block; padding:0; margin:0; border:none; width:240px}
      body::highlight(Accent) {background-color:var(--tone); font-size:42px}
      ::highlight(accent) {background-color:blue}
    </style>
    <div><span>           </span></div><input value="           ">`);
  const measured = await page.evaluate(() => {
    const span = document.querySelector('span'), text = span.firstChild;
    const input = document.querySelector('input');
    const live = new Range();
    live.setStart(text, 1); live.setEnd(text, 6);
    const fixed = new StaticRange({startContainer:text,startOffset:3,endContainer:text,endOffset:8});
    const control = input.createValueRange(2, 6);
    const first = new Highlight(live, control), last = new Highlight(fixed);
    CSS.highlights.set('Accent', first).set('accent', last);
    const style = getComputedStyle(span, '::highlight(Accent)');
    const mid = r => {
      const q = r.getBoundingClientRect();
      return [Math.floor(q.x + q.width / 2), Math.floor(q.y + q.height / 2)];
    };
    const p = live.cloneRange();
    p.setStart(text, 4); p.setEnd(text, 5);
    const point = mid(p);
    const hits = CSS.highlights.highlightsFromPoint(...point);
    window.regions = {live, first, text, control, input};
    return [point, mid(control), style.getPropertyValue('--tone').trim(), style.fontSize,
      style.backgroundColor, hits.map(hit => hit.highlight === first ? 1 : 2)];
  });
  assert.deepEqual(measured.slice(2), ['orange','20px','rgb(255, 0, 0)',[2,1]]);
  const sample = async () => {
    const rgb = colors(await page.screenshot(), 240, 100);
    return measured.slice(0, 2).map(([x,y]) => rgb.readUIntBE(3 * (240*y + x), 3));
  };
  assert.deepEqual(await sample(), [0x0000ff, 0xff0000]);
  await page.evaluate(() => { regions.first.priority = 1; });
  assert.deepEqual(await sample(), [0xff0000, 0xff0000]);
  assert.deepEqual(await page.evaluate(() => {
    const {live, text, input, control} = regions;
    text.insertData(0, '     ');
    input.setRangeText('', 2, 6);
    return [live.startOffset, live.endOffset, control.collapsed];
  }), [6, 11, true]);
  assert.deepEqual(await sample(), [0x0000ff, 0xffffff]);
  await page.evaluate(() => CSS.highlights.clear());
  assert.deepEqual(await sample(), [0xffffff, 0xffffff]);
};

T.sharedRanges = async ({page}) => {
  await page.setContent('<!doctype html><iframe></iframe>');
  const results = await page.evaluate(() => {
    const child = frames[0], d = child.document;
    const cases = [];
    for (const creator of [document,d]) for (const owner of [document,d]) for (const caller of [window,child]) {
      const box = creator.createElement('p'), content = creator.createTextNode('inside');
      box.append(content);
      d.body.append(box);
      const range = owner.createRange();
      range.selectNodeContents(box);
      const node = d.createElement('b');
      caller.Node.prototype.insertBefore.call(box,node,content);
      const inserted = range.endOffset;
      node.remove();
      const removed = range.endOffset;
      range.insertNode(node);
      const second = range.endOffset;
      box.remove();
      cases.push([inserted, removed, second, range.endContainer === d.body]);
    }
    const host = document.createElement('div');
    document.body.append(host);
    const shadow = host.attachShadow({mode:'closed'});
    shadow.innerHTML = 'a <b>wo</b>rd. Another sentence.';
    const r = document.createRange();
    r.setStart(shadow.querySelector('b').firstChild,1);
    r.collapse(true);
    r.expand('word');
    const word = r.toString();
    r.expand('sentence');
    return [cases,word,r.toString(),r.endContainer.getRootNode() === shadow];
  });
  assert.deepEqual(results, [Array(8).fill([2,1,2,true]),'word','a word. ',true]);
};

T.selectionTasks = async ({page}) => {
  await page.setContent('<input value="alpha"><textarea>bravo</textarea>');
  const counts = await page.evaluate(async () => {
    const fields = document.querySelectorAll('input, textarea');
    const seen = [0, 0];
    fields.forEach((field, i) => field.addEventListener('selectionchange', () => ++seen[i]));
    const tick = () => new Promise(resolve => setTimeout(resolve, 0));
    await tick();
    // Both changes are made from a timer's promise continuation. Each
    // field gets its own coalesced event before the next timer runs.
    for (const field of fields) {
      field.setSelectionRange(0, 1);
      field.setSelectionRange(1, 3);
    }
    const immediate = seen.slice();
    await tick();
    return [immediate, seen];
  });
  assert.deepEqual(counts, [[0, 0], [1, 1]]);
};
T.transferredPortRealms = async ({page}) => {
  await page.goto(base + '/');
  const log = await page.evaluate(async () => {
    const receiver = document.body.appendChild(document.createElement('iframe')).contentWindow;
    const { port1, port2 } = new MessageChannel();
    const seen = [];
    const result = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Transferred channel stalled')), 3000);
      receiver.onmessage = ({ ports: [port] }) => {
        port.onmessage = event => {
          seen.push([event.data.n, event instanceof receiver.MessageEvent,
            event.data instanceof receiver.Object, event.target === port]);
          port.postMessage({ n: event.data.n });
        };
        port1.postMessage({ n: 2 });
      };
      port1.onmessage = event => {
        if (event.data.n === 2) {
          clearTimeout(timer);
          port1.close();
          resolve(seen);
        }
      };
    });
    port1.postMessage({ n: 1 });
    receiver.postMessage('port', '*', [port2]);
    port2.postMessage({ n: 0 });
    return result;
  });
  assert.deepEqual(log, [[1, true, true, true], [2, true, true, true]]);
};
T.postedMessages = async ({page}) => {
  await page.goto(base + '/');
  const log = await page.evaluate(async () => {
    const {port1,port2} = new MessageChannel();
    const seen = [];
    let ticks = 0, count = 0;
    const pending = new Promise((resolve, reject) => {
      // Queue before the destination is listening. Each message gets
      // its own task, including a checkpoint for pending microtasks.
      for (let i=0; i<128; ++i) port1.postMessage({i});
      port2.onmessage = e => {
        if (e.data.i !== seen.length) return reject(new Error('Out of order'));
        Promise.resolve().then(() => {
          seen.push(e.data.i);
          if (seen.length === 128) resolve();
        });
      };
    });
    const relay = new Promise(resolve => {
      window.onmessage = e => {
        if (e.data !== 'relay') return;
        if (++count < 512) postMessage('relay', '*');
        else resolve();
      };
      // A chain of posted replies must leave time for other task sources.
      postMessage('relay', '*');
      setTimeout(() => { ++ticks; }, 0);
    });
    await Promise.all([pending, relay]);
    port1.close(); port2.close();
    return [seen.length, seen.at(-1), count, ticks];
  });
  assert.deepEqual(log, [128, 127, 512, 1]);
};
T.detachedMessages = async ({page}) => {
  await page.goto(base + '/');
  const log = await page.evaluate(async () => {
    const received = [];
    const f = document.createElement('iframe');
    document.body.append(f);
    const old = f.contentWindow;
    old.addEventListener('message', e => received.push(e.data));
    const sync = () => new Promise(resolve => {
      window.addEventListener('message', resolve, {once:true});
      window.postMessage('sync', '*');
    });
    old.postMessage('active', '*');
    await sync();
    old.postMessage('queued', '*');
    f.remove();
    old.postMessage('detached', '*');
    await sync();
    return received;
  });
  assert.deepEqual(log, ['active']);
};
T.frameMoves = options => frameMoves(options,base);
T.frameFragment = options => frameFragment(options,base);
T.frameReplacement = options => frameReplacement(options,base);
T.frameNodeAdoption = async ({page,context}) => {
  await page.goto(base + '/');
  const c = await context.newCDPSession(page);
  await page.evaluate(() => {
    for (const name of ['first', 'second']) {
      const frame = document.createElement('iframe');
      frame.name = name;
      document.body.prepend(frame);
      frame.contentDocument.body.textContent = name;
    }
  });
  const children = async () => (await c.send('Page.getFrameTree')).frameTree.childFrames.map(({frame}) => frame);
  const frames = await children();
  assert.deepEqual(frames.map(f => f.name), ['first', 'second']);
  assert.deepEqual(await page.evaluate(() => [length, window[0].name, window[1].name]), [2, 'first', 'second']);
  const first = page.frame({name:'first'}), second = page.frame({name:'second'});
  const body = await first.$('body');
  assert.equal(await page.evaluate(b => b === window[0].document.body, body), true);
  assert.equal(await second.evaluate(b => b === parent[0].document.body, body), true);
  const {executionContextId} = await c.send('Page.createIsolatedWorld', {frameId:frames[0].id, worldName:'frame-probe'});
  const {result} = await c.send('Runtime.evaluate', {contextId:executionContextId, expression:'document.body'});
  const {node} = await c.send('DOM.describeNode', {objectId:result.objectId});
  await first.goto(base + '/two');
  const next = await children();
  assert.equal(next[0].id, frames[0].id);
  assert.notEqual(next[0].loaderId, frames[0].loaderId);
  assert.equal(next[1].loaderId, frames[1].loaderId);
  await assert.rejects(c.send('DOM.describeNode', {objectId:result.objectId}),
    /Protocol error \(DOM.describeNode\): Cannot find context with specified id/);
  await assert.rejects(c.send('DOM.resolveNode', {backendNodeId:node.backendNodeId, executionContextId}));
  await page.evaluate(() => window[0].frameElement.remove());
  assert.deepEqual(await page.evaluate(() => [length, window[0].name]), [1, 'second']);
  assert.deepEqual((await children()).map(f => f.id), [frames[1].id]);
  await c.detach();
};
T.frameDocumentLifetime = async ({page,context}) => {
  await page.goto(base + '/');
  const c = await context.newCDPSession(page);
  const {targetInfo:{targetId}} = await c.send('Target.getTargetInfo');
  const collect = async () => {
    if (real) return;
    await c.send('Kitesurf.boaForceCollect',{targetId});
    return (await c.send('Kitesurf.getMemoryStats',{targetId})).liveRealms;
  };
  await page.evaluate(() => {
    window.iter = Iterator.prototype.constructor;
    const frame = document.createElement('iframe');
    document.body.append(frame);
    window.loadChild = i => new Promise(resolve => {
      frame.onload = () => { frame.onload = null; resolve(true); };
      frame.srcdoc = `<title>child${i}</title><body><button>page${i}</button>
        <iframe srcdoc="<p>nested</p>"></iframe>
        <script>
          var value = ${i};
          let local = ${i};
          window.read = function() { return [value,local,document.title,window.document.title,this===window]; };
          window.brands = [[][Symbol.iterator](), new Set().keys(), new Map().values(),
            'abc'[Symbol.iterator](), (function*(){})()].every(it => it instanceof Iterator);
          Iterator.prototype.stamp = value;
        </script>`;
    });
  });
  let first;
  for (let i=0;i<5;i++) {
    await page.evaluate(i => loadChild(i),i);
    const {frameTree} = await c.send('Page.getFrameTree');
    const frameId = frameTree.childFrames[0].frame.id;
    const {nodes} = await c.send('Accessibility.getFullAXTree',{frameId});
    const button = nodes.find(n => n.role.value === 'button');
    assert.equal(button.name.value, 'page'+i);
    if (!i) {
      first = button.backendDOMNodeId;
      await page.evaluate(() => {
        const f = document.querySelector('iframe');
        window.saved = [f.contentWindow,f.contentDocument,f.contentWindow.read];
      });
    } else assert.notEqual(button.backendDOMNodeId,first);
    await collect();
    assert.deepEqual(await page.evaluate(() => {
      const [w,d,read] = saved;
      return [w===document.querySelector('iframe').contentWindow,d.defaultView===null,read(),w.read(),
        Iterator.prototype.constructor===iter,w.Iterator!==Iterator,w.brands,Iterator.prototype.stamp===undefined];
    }), [true,i>0,[0,0,'child0','child'+i,true],[i,i,'child'+i,'child'+i,true],true,true,true,true]);
  }
  await page.evaluate(() => { delete window.saved; delete window.loadChild; });
  if (!real) assert.equal(await collect(),3);
  assert.equal(await page.evaluate(() => {
    const frame = document.querySelector('iframe');
    const nested = frame.contentDocument.querySelector('iframe').contentWindow;
    frame.remove();
    return nested.parent === null;
  }), true);
  if (!real) assert.equal(await collect(),1);
  await c.detach();
};
T.frameConstructors = async ({page}) => {
  await page.goto(base + '/');
  // The first and subsequent children use different startup paths. A
  // native trap must use the constructor in the module's own realm.
  assert.deepEqual(await page.evaluate(async () => {
    const load = () => new Promise(resolve => {
      const f = document.createElement('iframe');
      f.onload = () => resolve(f.contentWindow);
      f.srcdoc = '<title>trap</title>';
      document.body.append(f);
    });
    const children = [await load(),await load()];
    const trap = w => {
      const W = w.WebAssembly;
      // (module (func (export "f") unreachable))
      const mod = new W.Module(new Uint8Array([0,97,115,109,1,0,0,0,
        1,4,1,96,0,0,3,2,1,0,7,5,1,1,102,0,0,10,5,1,3,0,0,11]));
      const f = new W.Instance(mod).exports.f;
      try { f(); } catch (e) { return e instanceof W.RuntimeError; }
      return false;
    };
    return [window,...children].map(trap);
  }), [true,true,true]);
  const results = await page.evaluate(async () => {
    const frame = document.createElement('iframe');
    const loaded = new Promise(resolve => { frame.onload = resolve; });
    frame.srcdoc = '<title>Child</title>';
    document.body.append(frame);
    await loaded;
    const wasm = frame.contentWindow.WebAssembly;
    // A subclass, an ordinary call and a constructor call all need the
    // child's own prototype even when the frame has since been removed.
    frame.remove();
    return ['CompileError','LinkError','RuntimeError'].map(name => {
      const C = wasm[name];
      class Derived extends C {}
      const a = C('bad'), b = new C('wrong'), c = new Derived('child');
      return [C.name, C.length, C !== WebAssembly[name], C.prototype !== WebAssembly[name].prototype,
        a.name, a.message, Object.getPrototypeOf(a) === C.prototype,
        b instanceof C, b.message, c instanceof Derived, c instanceof C, c.message];
    });
  });
  assert.deepEqual(results, ['CompileError','LinkError','RuntimeError'].map(name =>
    [name,1,true,true,name,'bad',true,true,'wrong',true,true,'child']));
};
T.framePrototypeLifetime = async ({page,context}) => {
  await page.goto(base + '/');
  // Touch methods out of order before enumerating, then remove and
  // reinsert one. Descriptor identity and key order survive collection.
  assert.deepEqual(await page.evaluate(() => {
    const make = () => document.body.appendChild(document.createElement('iframe'));
    const f = make(), g = make();
    const a = f.contentWindow, b = g.contentWindow;
    const A = a.Document.prototype, B = b.Document.prototype;
    const create = A.createElement;
    const title = Object.getOwnPropertyDescriptor(A, 'title');
    const before = Reflect.ownKeys(B);
    A.fresh = 42;
    const keys = Reflect.ownKeys(A).filter(k => typeof k === 'string');
    const strings = before.filter(k => typeof k === 'string');
    const order = JSON.stringify(keys) === JSON.stringify([...strings,'fresh']);
    delete A.createElement;
    const missing = !('createElement' in a.document);
    Object.defineProperty(A, 'createElement', {value:create, configurable:true});
    const last = Object.getOwnPropertyNames(A).at(-1);
    const el = a.document.createElement('em');
    a.document.body.append(el);
    const seen = [];
    el.addEventListener('ping', function(e) { seen.push(this === el && e.detail); });
    const proto = a.HTMLInputElement.prototype;
    const desc = Object.getOwnPropertyDescriptor(proto, 'value');
    Object.freeze(proto);
    const factory = a.document.createElement.bind(a.document);
    window.testPrototypes = {f, g, a, b, el, seen, desc, create, title, factory};
    return [order,missing,last,el instanceof a.HTMLElement,el instanceof b.HTMLElement,
      A !== B, create !== B.createElement, title.get !== Object.getOwnPropertyDescriptor(B, 'title').get,
      Object.isFrozen(proto), Object.isFrozen(b.HTMLInputElement.prototype), b.document.fresh === undefined];
  }), [true,true,'createElement',true,false,true,true,true,true,false,true]);
  const c = await context.newCDPSession(page);
  try {
    await c.send('HeapProfiler.collectGarbage');
    assert.deepEqual(await page.evaluate(() => {
      const {f, a, b, el, seen, desc, create, title, factory} = testPrototypes;
      const field = factory('input');
      desc.set.call(field,'collected');
      title.set.call(a.document, 'first');
      el.dispatchEvent(new a.CustomEvent('ping', {detail:23}));
      const answer = [field instanceof a.HTMLInputElement, desc.get.call(field),
        Object.getOwnPropertyDescriptor(a.HTMLInputElement.prototype,'value').get === desc.get,
        title.get.call(a.document), b.document.title, a.document.createElement === create,
        a.document.fresh, seen.slice()];
      f.remove();
      return answer;
    }), [true,'collected',true,'first','',true,42,[23]]);
    await c.send('HeapProfiler.collectGarbage');
    assert.deepEqual(await page.evaluate(() => {
      const {b, el, seen, factory} = testPrototypes;
      const field = factory('input');
      const sent = el.dispatchEvent(new CustomEvent('ping', {detail:31}));
      const h = document.body.appendChild(document.createElement('iframe')).contentWindow;
      return [field.ownerDocument === el.ownerDocument, sent, seen.slice(),
        h.document.fresh === undefined, Object.isFrozen(h.HTMLInputElement.prototype),
        h.Document.prototype !== b.Document.prototype];
    }), [true,false,[23],true,false,true]);
  } finally { await c.detach(); }
};
T.frameListenerLifetime = async ({page}) => {
  await page.goto(base + '/');
  assert.deepEqual(await page.evaluate(() => {
    const frame = document.body.appendChild(document.createElement('iframe'));
    const d = frame.contentDocument, before = d.createElement('p'), after = d.createElement('b');
    const loose = d.createElement('span');
    const inert = document.implementation.createHTMLDocument('').body;
    const seen = [];
    d.body.append(before, after);
    for (const [i, node] of [before,after,loose,inert].entries()) {
      node.addEventListener('ping', () => seen.push(i));
    }
    document.body.append(before);
    frame.remove();
    const ping = el => el.dispatchEvent(new Event('ping'));
    const offline = [before,after,loose,inert].map(ping);
    loose.addEventListener('ping', () => seen.push(4));
    document.body.append(after, loose);
    after.addEventListener('ping', () => seen.push(5));
    return [offline, ping(after), ping(loose), seen];
  }), [[true,false,false,true],true,true,[0,3,5,2]]);
};
T.collectionCallbacks = async ({page}) => {
  const cdp = await page.context().newCDPSession(page);
  await page.setContent('<!doctype html><main></main>');
  assert.deepEqual(await page.evaluate(() => {
    const key = {}, values = new WeakMap(), numbers = new Map();
    const a = values.getOrInsertComputed(key, k => {
      values.set(k, 'other');
      return 42;
    });
    const b = values.getOrInsert(key, 0);
    const c = numbers.getOrInsertComputed(-0, k => 1 / k > 0);
    let returned = 0;
    const broken = {
      [Symbol.iterator]() { return this; },
      next() { return {value: {get 0() { throw 'key'; }}}; },
      return() { returned++; throw 'closed'; }
    };
    let error;
    try { new WeakMap(broken); } catch (e) { error = e; }
    window.cleaned = [];
    window.keep = {};
    window.fr = new FinalizationRegistry(data => cleaned.push(data.n));
    const token = {};
    fr.register({}, {n: 1}, token);
    fr.register({}, {n: 2}, token);
    fr.register({}, {n: 3});
    fr.register(keep, {n: 4});
    fr.register({}, {n: 5}, {});
    return [a, b, values.get(key), c, returned, error, fr.unregister(token), fr.unregister(token)];
  }), [42, 42, 42, true, 1, 'key', true, false]);
  await cdp.send('HeapProfiler.collectGarbage');
  await page.waitForFunction(() => cleaned.length >= 2);
  assert.deepEqual(await page.evaluate(() => { delete window.keep; return cleaned.sort(); }), [3, 5]);
  await cdp.send('HeapProfiler.collectGarbage');
  await page.waitForFunction(() => cleaned.length >= 3);
  assert.deepEqual(await page.evaluate(() => cleaned.sort()), [3, 4, 5]);
  await cdp.detach();
};

T.weakCollections = async ({page}) => {
  await page.setContent('<!doctype html><main><i>abc</i><b></b></main>');
  const cdp = await page.context().newCDPSession(page);
  await page.evaluate(() => {
    const root = document.querySelector('main');
    const it = document.createNodeIterator(root, NodeFilter.SHOW_ELEMENT);
    it.nextNode();
    it.nextNode();
    const range = document.createRange();
    range.setStart(root.firstChild.firstChild, 1);
    range.collapse(true);
    // Constructing more short-lived observers must not retire live ones.
    for (let i = 0; i < 700; i++) {
      document.createNodeIterator(root);
      document.createRange();
    }
    const a = {}, b = {}, d = { a }, e = {};
    window.graph = {
      it, range, hold: a, refs: [a, b, d, e].map(x => new WeakRef(x)),
      ab: new WeakMap([[a, b]]), bd: new WeakMap([[b, d]]),
      be: new WeakMap([[b, e]]), seen: new WeakSet([d, e])
    };
  });
  await cdp.send('HeapProfiler.collectGarbage');
  assert.deepEqual(await page.evaluate(() => {
    const {it, range, hold, refs, ab, bd, be, seen} = graph;
    const [a, b, d, e] = refs.map(x => x.deref());
    const root = document.querySelector('main');
    root.firstChild.remove();
    delete graph.hold;
    return [hold === a, ab.get(a) === b, bd.get(b) === d, be.get(b) === e,
      seen.has(d), seen.has(e), it.referenceNode === root, it.nextNode() === root.firstChild,
      range.startContainer === root, range.startOffset];
  }), [true, true, true, true, true, true, true, true, true, 0]);
  await cdp.send('HeapProfiler.collectGarbage');
  assert.deepEqual(await page.evaluate(() => {
    const {ab, seen, refs} = graph;
    const sym = Symbol();
    ab.set(sym, 123);
    const fresh = Array.from({length: 256}, () => ({}));
    let errors = 0;
    for (const fn of [() => new WeakRef(Symbol.for('x')), () => ab.set(Symbol.for('x'), 0),
      () => seen.add(Symbol.for('x')), () => WeakRef.prototype.deref.call({})]) {
      try { fn(); } catch (e) { if (e instanceof TypeError) errors++; }
    }
    return [refs.every(r => r.deref() === undefined), fresh.some(x => seen.has(x) || ab.has(x)),
      ab.get(sym), new WeakRef(sym).deref() === sym, errors];
  }), [true, false, 123, true, 4]);
  await cdp.detach();
};

T.frameCallbacks = async ({page}) => {
  await page.setContent('<!doctype html><iframe></iframe><main><p>one</p></main>');
  const result = await page.evaluate(async () => {
    const frame = document.querySelector('iframe');
    const w = frame.contentWindow;
    const root = document.querySelector('main');
    const walk = filter => document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT, filter);
    const wrongType = filter => {
      try { walk(filter).firstChild(); }
      catch (e) { return e instanceof w.TypeError && !(e instanceof TypeError); }
    };
    const proxy = w.Proxy.revocable(() => {}, {});
    proxy.revoke();
    const filter = new w.Object();
    Object.setPrototypeOf(filter, null);
    const missing = wrongType(filter), revoked = wrongType(proxy.proxy);
    const reader = new w.TextEncoderStream();
    const stream = reader.readable.getReader();
    const write = reader.writable.getWriter().write('A');
    const record = await ReadableStreamDefaultReader.prototype.read.call(stream);
    await write;
    let runs = 0;
    filter.acceptNode = () => { runs++; return NodeFilter.FILTER_ACCEPT; };
    const walker = walk(filter);
    const first = walker.firstChild().textContent;
    walker.currentNode = root;
    frame.remove();
    let detached = false;
    try { walker.firstChild(); } catch { detached = true; }
    return {missing, revoked, first, runs, detached, record:record.constructor === w.Object,
      bytes:record.value.constructor === w.Uint8Array, value:record.value[0],
      props:Reflect.ownKeys(Image).slice(0,3)};
  });
  assert.deepEqual(result, {missing:true, revoked:true, first:'one', runs:1, detached:true,
    record:true, bytes:true, value:65, props:['length','name','prototype']});
};

T.frameIntrinsics = async ({page,context}) => {
  await page.goto(base + '/');
  const results = await page.evaluate(() => {
    const make = d => d.body.appendChild(d.createElement('iframe')).contentWindow;
    const a = make(document);
    const marker = Symbol.for('frame-marker');
    a.Array.prototype[marker] = 'first';
    const b = make(document), c = make(b.document);
    const samples = [a,b,c].map(w => {
      const owned = ['Object','Array','Function','Map','Promise','Error','TypeError','Symbol','RegExp'];
      const F = new w.Function('return window');
      F.prototype = null;
      let reads = 0;
      const target = new Proxy(F, {get(f,k) { if (k === 'prototype') reads++; return f[k]; }});
      const made = [Array, Map, Error, ArrayBuffer, Uint16Array, DataView,
        RegExp, SuppressedError, DisposableStack, AsyncDisposableStack].map(C => {
        const args = C === DataView ? [new ArrayBuffer(8)] : [];
        return Object.getPrototypeOf(Reflect.construct(C,args,target)) === w[C.name].prototype;
      });
      const childError = (() => { try { w.Object.keys(null); } catch (e) { return e instanceof w.TypeError && !(e instanceof TypeError); } })();
      return [
        owned.every(k => w[k] !== window[k] && w[k].prototype !== window[k].prototype),
        w.Symbol.iterator === Symbol.iterator && w.Symbol.for('frame-marker') === marker,
        w.eval('[]')[marker] || '-', F() === w && F instanceof w.Function, made.every(Boolean), reads,
        w.Array.prototype.slice.call([1]) instanceof w.Array, w.eval('[1]').map(Number) instanceof w.Array,
        w.eval('(class C {})') instanceof w.Function, (new w.Function('return this')).call(2) instanceof w.Number,
        childError,
        w.RegExp.prototype[Symbol.split].call(/,/, 'a,b') instanceof w.Array,
        w.RegExp.prototype.exec.call(/a/, 'a') instanceof w.Array,
        new w.SuppressedError(1,2) instanceof w.Error,
      ];
    });
    // Retaining a single native method must keep its defining realm alive.
    window.savedFrom = a.Array.from;
    window.savedMarker = marker;
    a.frameElement.remove();
    return [samples, [][marker] || '-', b.Array !== c.Array];
  });
  const expected = name => [true,true,name,true,true,10,true,true,true,true,true,true,true,true];
  assert.deepEqual(results, [[expected('first'),expected('-'),expected('-')],'-',true]);
  const c = await context.newCDPSession(page);
  await c.send('HeapProfiler.collectGarbage');
  await c.detach();
  assert.deepEqual(await page.evaluate(() => {
    const a = savedFrom([2,4]);
    return [a[savedMarker], a.join(','), a instanceof Array];
  }), ['first','2,4',false]);
};
T.documentDomains = async ({page}) => {
  const local = createServer((req,res) => {
    res.setHeader('content-type','text/html');
    res.setHeader('Origin-Agent-Cluster', req.url === '/outer' ? '?0' : '?1');
    res.end(req.url === '/outer' ? '<iframe src="/inner"></iframe><iframe srcdoc="inline"></iframe>' : '');
  });
  await new Promise(resolve => local.listen(0,'127.0.0.1',resolve));
  try {
    await page.goto('http://127.0.0.1:' + local.address().port + '/outer');
    const result = await page.evaluate(async () => {
      const [frame, inline] = document.querySelectorAll('iframe');
      const child = frame.contentDocument;
      const before = [originAgentCluster, frame.contentWindow.originAgentCluster, new Document().domain];
      let invalid, detached, blocked;
      try { document.domain = 'invalid.test'; } catch (e) { invalid = e.name; }
      try { new Document().domain = document.domain; } catch (e) { detached = e.name; }
      document.domain = document.domain;
      const separate = [frame.contentDocument === null, inline.contentDocument.domain];
      try { frame.contentWindow.document; } catch (e) { blocked = e.name; }
      child.domain = child.domain;
      const xhr = new XMLHttpRequest();
      const response = new Promise(resolve => xhr.onload = () => resolve(xhr.response));
      xhr.open('GET','/empty');
      xhr.responseType = 'document';
      xhr.send();
      const doc = await response;
      return [before, invalid, detached, separate, blocked, frame.contentDocument === child,
        doc.domain, doc.body.childNodes.length];
    });
    assert.deepEqual(result, [[false,false,'127.0.0.1'],'SecurityError','SecurityError',
      [true,'127.0.0.1'],'SecurityError',true,'127.0.0.1',0]);
  } finally { local.close(); }
};
T.frameModuleMessages = async ({page}) => {
  await page.goto(base + '/two');
  const result = await page.evaluate(async () => {
    const module = new WebAssembly.Module(new Uint8Array([0,97,115,109,1,0,0,0]));
    const out = [];
    for (const opaque of [false, true]) {
      const frame = document.createElement('iframe');
      if (opaque) frame.sandbox = 'allow-scripts';
      frame.srcdoc = `<script>
        onmessage = e => parent.postMessage(e.data.module instanceof WebAssembly.Module ? 'module' : e.data, '*');
        onmessageerror = e => parent.postMessage(e.source === parent ? 'messageerror' : 'wrong source', '*');
      </script>`;
      const loaded = new Promise(resolve => frame.onload = () => resolve());
      document.body.append(frame);
      await loaded;
      const send = async data => new Promise(resolve => {
        window.addEventListener('message', e => resolve(e.data), {once:true});
        frame.contentWindow.postMessage(data, '*');
      });
      out.push(await send({module}), await send('ok'));
      frame.remove();
    }
    return out;
  });
  assert.deepEqual(result, ['module','ok','messageerror','ok']);
};
T.nestedFrameDocuments = async ({page}) => {
  // A -> B -> [B, A]. The second grandchild shares the top document's
  // origin even though the middle frame lives in a separate process.
  const middle = createServer((req,res) => {
    res.setHeader('content-type','text/html');
    res.end(req.url === '/middle'
      ? `<iframe src="/local"></iframe><iframe src="${base}/two"></iframe>
        <script>onmessage = e => e.source.postMessage(e.source === frames[1], '*')</script>`
      : '<title>Middle origin</title>');
  });
  await new Promise(resolve => middle.listen(0,'127.0.0.1',resolve));
  const other = 'http://127.0.0.1:' + middle.address().port;
  try {
    await page.goto(base + '/two');
    await page.setContent(`<iframe src="${other}/middle"></iframe>`);
    const first = await page.evaluate(() => {
      const bridge = frames[0], child = window.savedChild = bridge[1];
      const button = child.document.createElement('button');
      button.addEventListener('click', () => child.clicked = true);
      document.body.appendChild(button);
      button.click();
      child.localStorage.setItem('grandchild', 'written');
      let blocked;
      try { bridge[0].document; } catch (e) { blocked = e.name; }
      return [bridge.length, bridge[0].parent === bridge, bridge[0].top === window, blocked, child.document.title, child.top === window,
        child.frameElement, child.parent === bridge, button.ownerDocument === document,
        child.clicked, localStorage.getItem('grandchild')];
    });
    assert.deepEqual(first, [2,true,true,'SecurityError','Two',true,null,true,true,true,'written']);
    const parent = page.frames().find(f => f.url() === other + '/middle');
    assert.deepEqual(await parent.evaluate(() => [window.parent.length,window.parent[0] === window]),[1,true]);
    const nested = page.frames().find(f => f.parentFrame() === parent && f.url() === base + '/two');
    assert.deepEqual(await nested.evaluate(() => new Promise(resolve => {
      onmessage = e => resolve([e.source === parent, e.data]);
      parent.postMessage('source', '*');
    })),[true,true]);
    const go = url => parent.evaluate(src => new Promise(resolve => {
      const frame = document.querySelectorAll('iframe')[1];
      frame.onload = () => resolve(true);
      frame.src = src;
    }),url);
    await go(other + '/local');
    assert.deepEqual(await page.evaluate(() => {
      const child = frames[0][1];
      let blocked;
      try { child.document; } catch (e) { blocked = e.name; }
      return [child === savedChild,blocked];
    }),[true,'SecurityError']);
    await go(base + '/two');
    assert.deepEqual(await page.evaluate(() => {
      const child = frames[0][1];
      return [child === savedChild,child.document.title,child.clicked === undefined];
    }),[true,'Two',true]);
    await parent.evaluate(() => document.querySelector('iframe').remove());
    await page.waitForFunction(() => frames[0].length === 1);
    assert.equal(await page.evaluate(() => frames[0][0] === savedChild),true);
  } finally { middle.close(); }
};
T.frameIsolation = async ({page,context}) => {
  await page.goto(base + '/');
  const first = await page.evaluate(() => {
    const make = doc => {
      const frame = doc.createElement('iframe');
      doc.body.append(frame);
      return frame.contentWindow;
    };
    const a = make(document);
    const original = a.Document.prototype.createElement;
    a.Document.prototype.createElement = () => 'changed';
    a.HTMLElement.prototype.extra = 17;
    a.sessionStorage.setItem('stamp', 'visible');
    a.document.title = 'first';
    const b = make(document), c = make(b.document), d = make(document);
    window.testFrames = { a,b,c,d,original };
    const proto = b.Document.prototype;
    const desc = Object.getOwnPropertyDescriptor(proto, 'createElement');
    delete proto.createElement;
    const deleted = !('createElement' in proto);
    Object.defineProperty(proto, 'createElement', desc);
    Object.defineProperty(proto, 'extra', {value: 'second'});
    const child = c.document.createElement('i');
    c.document.body.append(child);
    d.onfocus = () => 1;
    return [deleted, b.document.extra, a.document.createElement('div'), b.document.createElement('div').tagName,
      Object.hasOwn(c.Document.prototype, 'extra'), child.extra === undefined,
      child instanceof c.HTMLElement, child instanceof d.HTMLElement,
      c.frameElement.parentNode === b.document.body, d.frameElement === document.querySelectorAll('iframe')[2],
      c.parent === b, c.top === window, d.onfocus !== null, b.onfocus === null, c.sessionStorage.getItem('stamp')];
  });
  assert.deepEqual(first, [true,'second','changed','DIV',false,true,true,false,true,true,true,true,true,true,'visible']);
  if (!real) {
    const c = await context.newCDPSession(page);
    await c.send('HeapProfiler.collectGarbage');
    await c.detach();
  }
  assert.deepEqual(await page.evaluate(() => {
    const {a,b,c,d,original} = testFrames;
    const frame = document.body.appendChild(document.createElement('iframe'));
    const e = frame.contentWindow;
    const get = w => Object.getOwnPropertyDescriptor(w.Document.prototype, 'title').get;
    const own = original.call(a.document,'p');
    return [own.ownerDocument === a.document, own.extra, get(a) !== get(b), get(c).call(d.document),
      b.document.extra, b.document.createElement('b').ownerDocument === b.document, e.document.extra === undefined,
      e.document.createElement('i').extra === undefined, e.sessionStorage.getItem('stamp'),
      e.frameElement === frame, e.onfocus === null, c.document.querySelector('i') instanceof c.HTMLElement];
  }), [true,17,true,'','second',true,true,true,'visible',true,true,true]);
};
T.detachedFrames = async ({page,context}) => {
  // Each frame receives this binding. An execution context ID can coincide
  // with an unrelated heap slot without keeping that object alive.
  await page.exposeFunction('frameCounter', x => x + 1);
  await page.goto(base + '/');
  await page.evaluate(async () => {
    const load = title => new Promise(resolve => {
      const frame = document.createElement('iframe');
      frame.onload = () => resolve(frame);
      frame.srcdoc = `<title>${title}</title><p>${title}</p><script>
        /*${title.repeat(100)}*/\r\n
        const original = document.title;
        window.sample = () => original;
      </script>`;
      document.body.append(frame);
    });
    const first = await load('node'), second = await load('closure'), third = await load('window');
    window.held = [first.contentDocument.querySelector('p'),second.contentWindow.sample,third.contentWindow];
    window.heldDate = new third.contentWindow.Date(42);
    window.heldDate.error = new second.contentWindow.DOMException('kept', 'DataError');
    window.heldDate.label = new first.contentWindow.String('label');
    window.countersDistinct = third.contentWindow.console !== window.console;
    const {proxy,revoke} = Proxy.revocable({ answer:42 },{});
    window.liveProxy = proxy;
    window.revoke = revoke;
    window.bound = second.contentWindow.sample.bind(window);
    for (const f of [first,second,third]) f.remove();
  });
  // Keep the first group alive while repeatedly collecting unrelated
  // child documents. Include the native methods and JS prelude in the cost.
  const c = real ? null : await context.newCDPSession(page);
  const targetId = c && (await c.send('Target.getTargetInfo')).targetInfo.targetId;
  const samples = [];
  for (let i=0;i<12;i++) {
    const labels = await page.evaluate(() => Promise.all(Array.from({length:3}, () => new Promise(resolve => {
      const frame = document.createElement('iframe');
      frame.onload = () => {
        const win = frame.contentWindow;
        const sample = win.sample?.();
        // An exception keeps its prototype and document alive only if
        // script still owns it. Exercise boxed values as indirect owners.
        const error = new win.DOMException('ignored', 'DataError');
        for (const value of [new Date(0), new String('x'), new Boolean(true), new Number(3), Object(Symbol())]) {
          value.cause = error;
        }
        frame.remove();
        resolve(sample);
      };
      frame.srcdoc = '<title>other</title><script>const original = document.title; window.sample = () => original;</script>';
      document.body.append(frame);
    }))));
    assert.deepEqual(labels, ['other','other','other']);
    if (c && (i === 1 || i === 11)) {
      await c.send('Kitesurf.boaForceCollect', {targetId});
      samples.push(await c.send('Kitesurf.getMemoryStats', {targetId}));
    }
  }
  if (c) {
    await c.detach();
    const [warm,end] = samples;
    assert(end.usedSize - warm.usedSize < 1024*1024, JSON.stringify(samples));
    // Six simultaneous documents would fit into this allowance twice.
    // The test creates another 30 between samples.
    assert(end.realmSlots <= warm.realmSlots + 12 && end.liveRealms <= warm.liveRealms + 3, JSON.stringify(samples));
    assert(end.domNodes <= warm.domNodes + 24, JSON.stringify(samples));
  }
  assert.equal(await page.evaluate(() => frameCounter(41)), 42);
  assert.deepEqual(await page.evaluate(() => {
    const [node,fn,win] = window.held;
    const result = [node.textContent,node.ownerDocument.title,fn(),win.document.title,
      window.bound(),window.countersDistinct,window.liveProxy.answer,
      heldDate.getTime(),heldDate.error.name,heldDate.error.message,heldDate.label.valueOf(),
      node.ownerDocument.querySelector('script').textContent.includes('/*' + 'node'.repeat(100) + '*/\n'),
      fn.toString().includes('original')];
    window.revoke();
    try { window.liveProxy.answer; } catch (e) { result.push(e.name); }
    return result;
  }),['node','node','closure','window','closure',true,42,42,'DataError','kept','label',true,true,'TypeError']);
};
T.remoteFrameFocus = async ({page}) => {
  await page.setContent('<input id="outer"><iframe id="embed" src="data:text/html,<input id=inner>"></iframe>');
  const child = page.frames()[1];
  const active = frame => frame.evaluate(() => [document.activeElement.id, document.hasFocus()]);
  for (let i = 0; i < 2; ++i) {
    await page.locator('input').focus();
    assert.deepEqual(await active(page), ['outer', true]);
    assert.deepEqual(await active(child), ['', false]);
    await child.locator('input').focus();
    assert.deepEqual(await active(page), ['embed', true]);
    assert.deepEqual(await active(child), ['inner', true]);
  }
  await page.locator('iframe').evaluate(el => el.remove());
  assert.equal(await page.evaluate(() => document.activeElement.localName), 'body');
};

T.framesetLayout = async ({page}) => {
  await page.setViewportSize({width:800, height:600});
  const html = `<!doctype html><frameset rows="50%,50%"><frameset cols="50%,50%">
    <frame src="data:text/html,One"><frame src="data:text/html,Two">
    </frameset><frame src="data:text/html,Three"></frameset>`;
  await page.goto('data:text/html,' + encodeURIComponent(html));
  assert.deepEqual(await page.locator('frame').evaluateAll(elements => elements.map(el => {
    const {x,y,width,height} = el.getBoundingClientRect();
    return [x,y,width,height];
  })), [[0,0,397,297], [403,0,397,297], [0,303,800,297]]);
  assert.deepEqual(await Promise.all(page.frames().slice(1).map(f => f.evaluate(() => [innerWidth, innerHeight]))),
    [[397,297], [397,297], [800,297]]);
};

T.permissionControls = async ({page,context}) => {
  await page.goto(base + '/two');
  await page.setContent(`<!doctype html>
    <style>geolocation,usermedia,install{font-size:16px}</style>
    <geolocation><button id=fallback>Fallback</button></geolocation>
    <usermedia type=camera></usermedia><install></install>`);
  const ax = await context.newCDPSession(page);
  try {
    await page.waitForFunction(() => document.querySelector('geolocation').isValid);
    const {nodes} = await ax.send('Accessibility.getFullAXTree');
    assert.deepEqual(nodes.filter(n => n.role.value === 'button').map(n => n.name.value),
      ['Use location','Use microphone and camera','Install']);
    const result = await page.evaluate(async () => {
      const geo = document.querySelector('geolocation'), media = document.querySelector('usermedia');
      const box = geo.getBoundingClientRect();
      const label = [geo.innerText, geo.textContent, geo.firstElementChild.getClientRects().length];
      geo.style.cssText = 'background-image:linear-gradient(red, red)!important;letter-spacing:1em;font-size:20px;';
      const css = getComputedStyle(geo);
      const styled = [css.backgroundImage, css.letterSpacing, geo.getBoundingClientRect().width > box.width];
      const invalid = new Promise(resolve => {
        geo.onvalidationstatuschange = () => { if (!geo.isValid) resolve(geo.invalidReason); };
      });
      geo.style.display = 'inline';
      let error;
      try { media.setConstraints({audio:true}); } catch (e) { error = e.name; }
      return {label,styled,invalid:await invalid,error,width:box.width,height:box.height};
    });
    assert.deepEqual(result.label, ['', 'Fallback', 0]);
    assert.deepEqual(result.styled, ['none', '4px', true]);
    assert.equal(result.invalid, 'style_invalid');
    assert.equal(result.error, 'TypeError');
    assert.ok(result.width > 100 && result.height > 30);
  } finally { await ax.detach(); }
};

T.accessibleRelationships = async ({page, context}) => {
  await page.setContent(`<style>button::before{content:"Save "}button::after{content:"!"}</style>
    <div style="display:flex"><button style="order:2">report</button><button>copy</button></div>
    <span hidden>First</span><span hidden>Second</span><input>`);
  const client = await context.newCDPSession(page);
  const names = async role => (await client.send('Accessibility.getFullAXTree')).nodes
    .filter(n => n.role.value === role).map(n => n.name.value);
  assert.deepEqual(await names('button'), ['Save report!', 'Save copy!']);
  await page.evaluate(() => {
    const [a,b] = document.querySelectorAll('span');
    document.querySelector('input').ariaLabelledByElements = [b,a];
  });
  assert.deepEqual(await names('textbox'), ['Second First']);
  await page.locator('span').first().evaluate(el => el.remove());
  assert.deepEqual(await names('textbox'), ['Second']);
  await client.detach();
};

T.accessibilityTree = async ({page, context}) => {
  await page.setContent(`<title>Cart</title><main>
    <h1>Checkout</h1><label for="q">Quantity</label><input id="q" value="4">
    <button aria-labelledby="name" aria-describedby="hint">Go</button>
    <span id="name">Buy now</span><p id="hint">Pay by card</p>
    <input type="checkbox" checked aria-label="Gift"><button hidden>Hidden</button>
  </main>`);
  const client = await context.newCDPSession(page);
  const ax = (m, args = {}) => client.send('Accessibility.' + m, args);
  await ax('enable');
  const {root} = await client.send('DOM.getDocument');
  const {nodeId} = await client.send('DOM.querySelector', {nodeId:root.nodeId, selector:'button'});
  const {node:doc} = await ax('getRootAXNode');
  assert.equal(doc.name.value, 'Cart');
  const children = await ax('getChildAXNodes', {id:doc.nodeId});
  assert(children.nodes.some(n => n.role.value === 'main'));
  const {nodes} = await ax('getFullAXTree');
  const role = name => nodes.find(n => n.role.value === name);
  assert.equal(role('textbox').name.value, 'Quantity');
  assert.equal(role('textbox').value.value, '4');
  assert.equal(role('checkbox').properties.find(p => p.name === 'checked').value.value, 'true');
  assert.equal(role('heading').properties.find(p => p.name === 'level').value.value, 1);
  const query = await ax('queryAXTree', {nodeId:root.nodeId, role:'button'});
  assert.deepEqual(query.nodes.map(n => n.name.value), ['Buy now']);
  assert.equal(query.nodes[0].description.value, 'Pay by card');
  const {nodes:path} = await ax('getAXNodeAndAncestors', {nodeId});
  assert.equal(path[0].nodeId, role('button').nodeId);
  assert.equal(path.at(-1).nodeId, doc.nodeId);
  const single = await ax('getPartialAXTree', {backendNodeId:path[0].backendDOMNodeId, fetchRelatives:false});
  assert.deepEqual(single.nodes.map(n => n.nodeId), [path[0].nodeId]);
  const changed = new Promise(resolve => client.on('Accessibility.nodesUpdated', ({nodes}) => {
    const button = nodes.find(n => n.nodeId === path[0].nodeId && n.name?.value === 'Confirm');
    if (button) resolve(button);
  }));
  await page.evaluate(() => document.getElementById('name').textContent = 'Confirm');
  assert.equal((await changed).role.value, 'button');
  const {object} = await client.send('DOM.resolveNode', {nodeId});
  const revised = await ax('queryAXTree', {objectId:object.objectId, accessibleName:'Confirm'});
  assert.equal(revised.nodes[0].nodeId, path[0].nodeId);
  const loaded = new Promise(resolve => client.once('Accessibility.loadComplete', ({root}) => resolve(root)));
  await page.goto('data:text/html,' + encodeURIComponent('<!doctype html><title>Payment</title><body>Pay'));
  const next = await loaded;
  assert.equal(next.name.value, 'Payment');
  assert.notEqual(next.nodeId, doc.nodeId);
  await ax('disable');
  const late = [];
  client.on('Accessibility.nodesUpdated', e => late.push(e));
  client.on('Accessibility.loadComplete', e => late.push(e));
  await page.evaluate(() => document.title = 'Paid');
  await page.goto(base + '/form');
  assert.deepEqual(late, []);
};
T.aria = async ({ page }) => {
  await page.goto(base + '/form');
  assert.match(await page.locator('form').ariaSnapshot(), /textbox "Name"/);
};
T.contenteditable = async ({ page }) => {
  await page.goto(base + '/app');
  await page.locator('#ed').fill('changed');
  assert.equal(await page.locator('#ed').innerText(), 'changed');
  await page.locator('#ed').press('End');
  await page.keyboard.type(' more');
  assert.equal(await page.locator('#ed').innerText(), 'changed more');
  await page.setContent('<div contenteditable=true></div>');
  await page.locator('div').pressSequentially('foo bar');
  assert.deepEqual(await page.evaluate(() => {
    const s = getSelection(), caret = s.getRangeAt(0).getBoundingClientRect();
    return [document.querySelector('div').textContent, s.isCollapsed, s.anchorOffset, caret.width, caret.height > 0];
  }), ['foo bar', true, 7, 0, true]);
};
T.externalDrag = async ({page,context}) => {
  const c = await context.newCDPSession(page);
  await page.setContent(`<style>body{margin:0}div{width:90px;display:inline-block;height:80px}</style>
    <div id="a"></div><div id="b"></div><iframe style="position:absolute;left:200px;top:0;border:0" srcdoc="<body style='margin:0'><div id='b' style='height:80px'></div>"></iframe>`);
  const observe = () => {
    window.log = [];
    for (const type of ['dragenter','dragover','drop','dragleave']) document.addEventListener(type, e => {
      const dt = e.dataTransfer;
      dt.setData('text/plain','overwritten');
      dt.items.clear();
      log.push([e.type,e.target.id,e.relatedTarget?.id || '',e.clientX,e.ctrlKey,e.cancelable,e.isTrusted,
        [...dt.types].join(),dt.getData('text/plain'),dt.effectAllowed,dt.dropEffect]);
      if (e.target.id === 'b' && type === 'dragover') { dt.dropEffect = 'copy'; e.preventDefault(); }
      if (type === 'drop') e.preventDefault();
    });
  };
  await page.evaluate(observe);
  const child = page.frames()[1];
  await child.evaluate(observe);
  const data = {items:[{mimeType:'text/plain',data:'Hello'},{mimeType:'text/html',data:'<b>Hello</b>'}],dragOperationsMask:3};
  const send = (type,x) => c.send('Input.dispatchDragEvent',{type,x,y:5,data,modifiers:2});
  const expect = (type,id,x,related='') => [type,id,related,x,type!=='dragleave'||!!related,type!=='dragleave',true,
    'text/plain,text/html',type==='drop'?'Hello':'','copyLink',type==='dragleave'?'none':'copy'];
  await send('dragEnter',12);
  await send('dragOver',26);
  await send('dragOver',132);
  await send('drop',143);
  assert.deepEqual(await page.evaluate(()=>log.splice(0)), [
    expect('dragenter','a',12),expect('dragover','a',26),
    expect('dragenter','b',132,'a'),expect('dragleave','a',132,'b'),
    expect('dragover','b',143),expect('drop','b',143)
  ]);
  await send('dragEnter',12);
  await send('drop',12);
  assert.deepEqual(await page.evaluate(()=>log.splice(0)), [
    expect('dragenter','a',12),expect('dragover','a',12),expect('dragleave','a',12)
  ]);
  await send('dragEnter',212);
  await send('drop',218);
  assert.deepEqual(await child.evaluate(()=>log.splice(0)),[
    expect('dragenter','b',12),expect('dragover','b',18),expect('drop','b',18)
  ]);
  await send('dragEnter',120);
  await send('dragCancel',120);
  assert.deepEqual(await page.evaluate(()=>log.map(e=>e[0])),['dragenter']);
};
T.dragAcrossFrames = async ({page}) => {
  await page.setContent(`<style>body{margin:0}iframe{position:absolute;left:200px;top:0;border:0}</style>
    <div draggable="true" style="width:100px;height:80px">outer</div>
    <iframe srcdoc="<body style='margin:0'><div draggable='true' style='height:80px'>inner</div>"></iframe>`);
  const child = page.frames()[1];
  for (const f of [page,child]) await f.evaluate(() => {
    window.log = [];
    const el = document.querySelector('div');
    el.ondragstart = e => {
      e.dataTransfer.effectAllowed = 'copy';
      e.dataTransfer.setData('text/plain',el.textContent);
    };
    el.ondragenter = () => { if (window.removeAt === 'enter') el.remove(); };
    el.ondragover = e => {
      e.preventDefault();
      if (window.removeAt === 'over') el.remove();
    };
    el.ondrop = e => {
      e.preventDefault();
      log.push(['drop',e.clientX,e.dataTransfer.getData('text/plain')]);
    };
    el.ondragend = e => log.push(['end',e.dataTransfer.dropEffect]);
  });
  const drag = async (x,y) => {
    await page.mouse.move(x,35);
    await page.mouse.down();
    await page.mouse.move(y,35);
    await page.mouse.up();
  };
  await drag(30,240);
  await drag(240,30);
  assert.deepEqual(await page.evaluate(()=>log),[['end','copy'],['drop',30,'inner']]);
  assert.deepEqual(await child.evaluate(()=>log),[['drop',40,'outer'],['end','copy']]);
  // At enter the destination can still change. Once the final over
  // accepts, Chromium delivers drop even if that listener detached it.
  await child.evaluate(()=>{window.removeAt='over'; log=[]; window.dest=document.querySelector('div');});
  await drag(30,240);
  assert.deepEqual(await child.evaluate(()=>log),[['drop',40,'outer']]);
  await child.evaluate(()=>{document.body.append(dest); window.removeAt='enter'; log=[];});
  await drag(30,240);
  assert.deepEqual(await child.evaluate(()=>log),[]);
  assert.deepEqual(await page.evaluate(()=>log.at(-1)),['end','none']);
};
T.nestedWorkersAndOffline = async ({ page, context }) => {
  const srv = createServer((req, res) => {
    if (req.url === '/page.html') {
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end('<iframe src="/frame.html"></iframe>');
    } else if (req.url === '/frame.html') {
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end('<script>window.w = new Worker("/outer.js");</script>');
    } else if (req.url === '/outer.js') {
      res.writeHead(200, { 'content-type': 'application/javascript' });
      res.end(`
        self.events = [];
        self.addEventListener('offline', () => self.events.push('offline'));
        self.addEventListener('online', () => self.events.push('online'));
        self.child = new Worker('/redir.js');
        self.child.onmessage = e => console.log('nested:' + e.data);
      `);
    } else if (req.url === '/redir.js') {
      res.writeHead(302, { location: '/sub/inner.js' });
      res.end();
    } else if (req.url === '/sub/inner.js') {
      res.writeHead(200, { 'content-type': 'application/javascript' });
      res.end(`fetch('data.txt').then(r => r.text()).then(t => postMessage(location.pathname + '|' + t));`);
    } else if (req.url === '/sub/data.txt') {
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.end('from-server');
    } else { res.writeHead(404); res.end(); }
  });
  await new Promise(f => srv.listen(0, '127.0.0.1', f));
  const base = `http://127.0.0.1:${srv.address().port}`;
  try {
    await page.route('**/sub/data.txt', r => r.fulfill({ status: 200, contentType: 'text/plain', body: 'from-route' }));
    const workers = [], logs = [], reqs = [];
    page.on('worker', w => workers.push(w));
    page.on('console', m => logs.push(m.text()));
    page.on('request', r => { if (r.url().endsWith('/sub/data.txt')) reqs.push(r); });
    await page.goto(base + '/page.html');
    const deadline = Date.now() + 5000;
    while ((workers.length < 2 || !logs.includes('nested:/sub/inner.js|from-route')) && Date.now() < deadline)
      await new Promise(f => setTimeout(f, 20));
    assert.equal(workers.length, 2);
    assert.ok(logs.includes('nested:/sub/inner.js|from-route'));
    assert.equal(reqs.length, 1);
    assert.equal(reqs[0].frame(), page.frames()[1]);

    // Offline/online transitions propagate to page and worker.
    const outer = workers.find(w => w.url().endsWith('/outer.js'));
    await page.evaluate(() => {
      window.ev = [];
      addEventListener('offline', () => ev.push('offline'));
      addEventListener('online', () => ev.push('online'));
    });
    const [mainW] = await Promise.all([
      page.waitForEvent('worker'),
      page.evaluate(() => { window.mw = new Worker(URL.createObjectURL(new Blob([`self.events=[];addEventListener('offline',()=>events.push('offline'));addEventListener('online',()=>events.push('online'));`], { type: 'application/javascript' }))); }),
    ]);
    await context.setOffline(true);
    assert.equal(await page.evaluate(() => navigator.onLine), false);
    assert.equal(await outer.evaluate(() => navigator.onLine), false);
    assert.equal(await mainW.evaluate(() => navigator.onLine), false);
    assert.equal(await mainW.evaluate(() => fetch('/other.txt').then(() => 'ok', () => 'err')), 'err');
    await context.setOffline(false);
    assert.equal(await page.evaluate(() => navigator.onLine), true);
    assert.equal(await outer.evaluate(() => navigator.onLine), true);
    assert.equal(await mainW.evaluate(() => navigator.onLine), true);
    assert.deepEqual(await page.evaluate(() => ev), ['offline', 'online']);
    if (!real) assert.deepEqual(await mainW.evaluate(() => self.events), ['offline', 'online']);

    // Navigation clears all workers including nested ones.
    await page.goto('about:blank');
    assert.equal(page.workers().length, 0);
  } finally {
    await context.setOffline(false).catch(() => {});
    srv.close();
  }
};

T.serviceWorkerRouting = async ({ page, context }) => {
  let version = 'v1', registerOnLoad = true;
  const srv = createServer((req, res) => {
    if (req.url === '/plain.html' || (req.url === '/sw.html' && !registerOnLoad)) {
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end('<!doctype html><p>plain</p>');
    } else if (req.url === '/sw.html') {
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end(`<script>
        window.reg = navigator.serviceWorker.register('/sw.js');
        window.ready = navigator.serviceWorker.controller ? Promise.resolve() : new Promise(r => navigator.serviceWorker.oncontrollerchange = r);
      </script>`);
    } else if (req.url === '/sw.js') {
      res.writeHead(200, { 'content-type': 'application/javascript' });
      res.end(`
        const VER = ${JSON.stringify(version)};
        self.addEventListener('install', () => self.skipWaiting());
        self.addEventListener('activate', e => e.waitUntil(clients.claim()));
        self.addEventListener('fetch', e => {
          const p = new URL(e.request.url).pathname;
          if (p === '/synthetic') return e.respondWith(new Response('sw:' + VER, { headers: { 'content-type': 'text/plain' } }));
          if (p === '/pass' || p === '/sw.html') return e.respondWith(fetch(e.request));
          if (p === '/stream') {
            let n = 0;
            return e.respondWith(new Response(new ReadableStream({
              pull(c) {
                if (n < 3) c.enqueue(new TextEncoder().encode('chunk' + (++n) + ':'));
                else c.close();
              }
            }), { headers: { 'content-type': 'text/plain' } }));
          }
          if (p === '/fail') return e.respondWith(Promise.reject(new Error('boom')));
          if (p === '/hang') return e.respondWith(new Promise(() => {}));
        });
      `);
    } else if (req.url === '/synthetic' || req.url === '/pass' || req.url === '/fallthrough') {
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.end('server:' + req.url);
    } else { res.writeHead(404); res.end('missing'); }
  });
  await new Promise(f => srv.listen(0, '127.0.0.1', f));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const cdp = await context.newCDPSession(page);
  try {
    // 1. No worker + page route: route handles request, fromServiceWorker=false.
    const seen = [];
    await page.route('**/*', route => {
      const path = new URL(route.request().url()).pathname;
      seen.push(path);
      if (path === '/synthetic' || path === '/fallthrough')
        return route.fulfill({ status: 200, contentType: 'text/plain', body: 'route:' + path });
      return route.continue();
    });
    const nav0 = await page.goto(base + '/plain.html');
    assert.equal(nav0.fromServiceWorker(), false);
    const [preRes, preBody] = await Promise.all([
      page.waitForResponse(r => r.url().endsWith('/synthetic')),
      page.evaluate(() => fetch('/synthetic').then(r => r.text())),
    ]);
    assert.equal(preBody, 'route:/synthetic');
    assert.equal(preRes.fromServiceWorker(), false);

    // 2. Active worker + page route: SW wins for respondWith, passthrough & stream;
    // unhandled fetch falls through to route; rejected respondWith fires requestfailed.
    const nav = await page.goto(base + '/sw.html');
    assert.equal(nav.fromServiceWorker(), false);
    await page.evaluate(() => window.ready);
    seen.length = 0;
    const [swRes, swBody] = await Promise.all([
      page.waitForResponse(r => r.url().endsWith('/synthetic')),
      page.evaluate(() => fetch('/synthetic').then(r => r.text())),
    ]);
    assert.equal(swBody, 'sw:v1');
    assert.equal(swRes.fromServiceWorker(), true);
    const [passRes, passBody] = await Promise.all([
      page.waitForResponse(r => r.url().endsWith('/pass')),
      page.evaluate(() => fetch('/pass').then(r => r.text())),
    ]);
    assert.equal(passBody, 'server:/pass');
    assert.equal(passRes.fromServiceWorker(), true);
    const [streamRes, streamBody] = await Promise.all([
      page.waitForResponse(r => r.url().endsWith('/stream')),
      page.evaluate(() => fetch('/stream').then(r => r.text())),
    ]);
    assert.equal(streamBody, 'chunk1:chunk2:chunk3:');
    assert.equal(streamRes.fromServiceWorker(), true);
    const [fallRes, fallBody] = await Promise.all([
      page.waitForResponse(r => r.url().endsWith('/fallthrough')),
      page.evaluate(() => fetch('/fallthrough').then(r => r.text())),
    ]);
    assert.equal(fallBody, 'route:/fallthrough');
    assert.equal(fallRes.fromServiceWorker(), false);
    const [failedReq] = await Promise.all([
      page.waitForEvent('requestfailed'),
      page.evaluate(() => fetch('/fail').catch(() => 'failed')),
    ]);
    assert.equal(failedReq.url(), base + '/fail');
    assert.deepEqual(seen, ['/fallthrough']);

    // 3. Bypass enabled: skips SW, route intercepts, fromServiceWorker=false.
    await cdp.send('Network.enable');
    await cdp.send('Network.setBypassServiceWorker', { bypass: true });
    seen.length = 0;
    const [bypRes, bypBody] = await Promise.all([
      page.waitForResponse(r => r.url().endsWith('/synthetic')),
      page.evaluate(() => fetch('/synthetic').then(r => r.text())),
    ]);
    assert.equal(bypBody, 'route:/synthetic');
    assert.equal(bypRes.fromServiceWorker(), false);
    assert.deepEqual(seen, ['/synthetic']);
    await cdp.send('Network.setBypassServiceWorker', { bypass: false });

    // 4. Idle restart across tab close + streamed document navigation + replacement + unregister.
    await page.close();
    const page2 = await context.newPage();
    try {
      const nav2 = await page2.goto(base + '/sw.html');
      assert.equal(nav2.fromServiceWorker(), true);
      assert.equal(await page2.evaluate(() => fetch('/synthetic').then(r => r.text())), 'sw:v1');
      version = 'v2';
      await page2.evaluate(async () => {
        const reg = await navigator.serviceWorker.getRegistration();
        const changed = new Promise(r => navigator.serviceWorker.addEventListener('controllerchange', r, { once: true }));
        await reg.update();
        await changed;
      });
      assert.equal(await page2.evaluate(() => fetch('/synthetic').then(r => r.text())), 'sw:v2');
      // Pending interception settles cleanly when a controlled document closes.
      const page3 = await context.newPage();
      await page3.goto(base + '/sw.html');
      const hanging = page3.evaluate(() => fetch('/hang')).catch(() => 'closed');
      await page3.close();
      assert.equal(await hanging, 'closed');
      // Clearing origin storage removes the registration and restores network fetches.
      const cdp2 = await context.newCDPSession(page2);
      await cdp2.send('Storage.clearDataForOrigin', { origin: base, storageTypes: 'service_workers' });
      await cdp2.detach();
      // A fresh worker calls clients.claim() and could take over before
      // the network assertion. Reload the same URL without registering.
      registerOnLoad = false;
      const cleared = await page2.reload();
      assert.equal(cleared.fromServiceWorker(), false);
      assert.equal(await page2.evaluate(async () =>
        !navigator.serviceWorker.controller && !await navigator.serviceWorker.getRegistration()), true);
      assert.equal(await page2.evaluate(() => fetch('/synthetic').then(r => r.text())), 'server:/synthetic');
      registerOnLoad = true;
      await page2.reload();
      await page2.evaluate(() => window.ready);
      assert.equal(await page2.evaluate(() => fetch('/synthetic').then(r => r.text())), 'sw:v2');
      assert.equal(await page2.evaluate(async () => (await navigator.serviceWorker.getRegistration()).unregister()), true);
    } finally {
      await page2.close().catch(() => {});
    }
  } finally {
    await cdp.detach().catch(() => {});
    srv.close();
  }
};

T.editableAndUndo = async ({ page }) => {
  await page.setContent(`
    <div id=ed contenteditable="true"></div>
    <div id=ed2 contenteditable="true"></div>
    <input id=inp>
    <div id=host></div>
    <iframe id=fr srcdoc="<input id=fi>"></iframe>
  `);
  await page.evaluate(() => {
    const sr = host.attachShadow({ mode: 'open' });
    sr.innerHTML = '<div id=se contenteditable="true"><p>world</p></div>';
  });
  await page.focus('iframe');
  await page.fill('#ed', 'hello\nworld');
  assert.equal(await page.locator('#ed').innerText(), 'hello\nworld');
  await page.locator('#ed2').type('123');
  assert.equal(await page.textContent('#ed2'), '123');
  await page.keyboard.press('Control+KeyZ');
  assert.equal(await page.textContent('#ed2'), '');
  await page.keyboard.press('Shift+Control+KeyZ');
  assert.equal(await page.textContent('#ed2'), '123');
  // Shadow DOM nested contenteditable starts at beginning
  await page.locator('#host >> #se').type('hi ');
  assert.equal(await page.locator('#host >> #se').textContent(), 'hi world');
  // InputEvent.getTargetRanges() and beforeinput prevention
  await page.evaluate(() => {
    window.seen = [];
    ed.innerHTML = '<p>abc</p>';
    ed.addEventListener('beforeinput', e => {
      const r = e.getTargetRanges();
      window.seen.push([e.inputType, r.length, r[0]?.startOffset, r[0]?.endOffset]);
      if (e.data === 'X') { e.preventDefault(); ed.textContent = 'handled'; }
    });
    ed.focus();
    const sel = getSelection();
    sel.collapse(ed.firstChild.firstChild, 2);
  });
  await page.keyboard.press('Backspace');
  assert.equal(await page.textContent('#ed'), 'ac');
  assert.deepEqual(await page.evaluate(() => seen[0]), ['deleteContentBackward', 1, 1, 2]);
  await page.locator('#ed').fill('X');
  assert.equal(await page.textContent('#ed'), 'handled');
  // TextEvent surface
  assert.deepEqual(await page.evaluate(() => {
    let threw = false;
    try { new TextEvent('textInput'); } catch (e) { threw = e instanceof TypeError; }
    const e = document.createEvent('TextEvent');
    e.initTextEvent('foo');
    return [threw, e.data];
  }), [true, 'undefined']);
};
T.ariaNotify = async ({ page, context }) => {
  await page.setContent('<div id=d>hello</div>');
  const surface = await page.evaluate(() => {
    const check = fn => { try { return ['ok', fn()]; } catch (e) { return ['err', e.name]; } };
    const dp = Object.getOwnPropertyDescriptor(Document.prototype, 'ariaNotify');
    const ep = Object.getOwnPropertyDescriptor(Element.prototype, 'ariaNotify');
    const det = document.createElement('div');
    return {
      docDesc: [dp.writable, dp.enumerable, dp.configurable, dp.value.length, dp.value.name],
      elDesc: [ep.writable, ep.enumerable, ep.configurable, ep.value.length, ep.value.name],
      noArgDoc: check(() => document.ariaNotify()),
      noArgEl: check(() => d.ariaNotify()),
      badThisDoc: check(() => Document.prototype.ariaNotify.call({}, 'hi')),
      badThisEl: check(() => Element.prototype.ariaNotify.call(document, 'hi')),
      badOpts: check(() => d.ariaNotify('hi', 123)),
      badPrio: check(() => d.ariaNotify('hi', { priority: 'urgent' })),
      badSym: check(() => d.ariaNotify(Symbol('x'))),
      okNull: check(() => d.ariaNotify('hi', null)),
      okDet: check(() => det.ariaNotify('off')),
    };
  });
  assert.deepEqual(surface, {
    docDesc: [true, true, true, 1, 'ariaNotify'],
    elDesc: [true, true, true, 1, 'ariaNotify'],
    noArgDoc: ['err', 'TypeError'],
    noArgEl: ['err', 'TypeError'],
    badThisDoc: ['err', 'TypeError'],
    badThisEl: ['err', 'TypeError'],
    badOpts: ['err', 'TypeError'],
    badPrio: ['err', 'TypeError'],
    badSym: ['err', 'TypeError'],
    okNull: ['ok', undefined],
    okDet: ['ok', undefined],
  });
  if (real) return;
  const c = await context.newCDPSession(page);
  try {
    const notes = [];
    const updates = [];
    c.on('Kitesurf.ariaNotification', e => notes.push(e));
    c.on('Accessibility.nodesUpdated', e => updates.push(e));
    await c.send('Accessibility.enable');
    const { node: root } = await c.send('Accessibility.getRootAXNode');
    assert.ok(root);
    await page.evaluate(() => {
      const det = document.createElement('div');
      det.ariaNotify('ignored');
      d.ariaNotify('saved');
      d.ariaNotify('saved');
      document.ariaNotify('alert', { priority: 'high' });
      document.title = 'updated';
    });
    await page.evaluate(() => new Promise(r => setTimeout(r, 30)));
    assert.deepEqual(notes.map(n => [n.announcement, n.priority]), [
      ['saved', 'normal'],
      ['saved', 'normal'],
      ['alert', 'high'],
    ]);
    assert.ok(notes[0].frameId && notes[0].backendDOMNodeId > 0);
    assert.notEqual(notes[0].backendDOMNodeId, notes[2].backendDOMNodeId);
    assert.ok(updates.length >= 1);
  } finally { await c.detach(); }
};
T.tabThroughFrame = async ({page}) => {
  await page.setContent(`<input id=a><button disabled id=d></button>
    <iframe id=f srcdoc="<input id=x><input id=y>"></iframe><input id=b>`);
  await page.evaluate(() => {
    window.events = [];
    for (const doc of [document, document.querySelector('iframe').contentDocument]) {
      for (const el of doc.querySelectorAll('input,button,iframe')) {
        for (const name of ['focus','blur']) el.addEventListener(name, () => events.push(name + ':' + el.id));
      }
    }
  });
  const sequence = ['a', 'f:x', 'f:y', 'b', 'BODY'];
  for (const reverse of [false, true]) {
    const order = reverse ? [...sequence.slice(0,-1).reverse(), 'BODY'] : sequence;
    const actual = [];
    for (const _ of order) {
      await page.keyboard.press(reverse ? 'Shift+Tab' : 'Tab');
      actual.push(await page.evaluate(() => {
        const el = document.activeElement;
        return el.tagName === 'IFRAME' ? el.id + ':' + el.contentDocument.activeElement.id : (el.id || el.tagName);
      }));
    }
    assert.deepEqual(actual, order);
    const expected = order.slice(0,-1).flatMap(name => {
      const id = name.split(':').pop();
      return ['focus:' + id, 'blur:' + id];
    });
    assert.deepEqual(await page.evaluate(() => events.splice(0)), expected);
  }
};

T.focusAndAccessKey = async ({ page }) => {
  await page.setContent(`
    <button id=b1 accesskey="g">one</button>
    <button id=bdis disabled>dis</button>
    <input id=i1>
    <button id=b2 tabindex="1">first</button>
    <div id=host></div>
    <iframe id=fr srcdoc="<button id=inner>in</button>"></iframe>
  `);
  await page.evaluate(() => {
    window.log = [];
    const sr = host.attachShadow({ mode: 'open' });
    sr.innerHTML = '<button id=sb accesskey="s">shadow</button>';
    const sb = sr.querySelector('#sb');
    for (const el of [b1, i1, b2, sb]) {
      for (const t of ['focus', 'blur', 'mousedown', 'pointerdown', 'click']) {
        el.addEventListener(t, e => {
          if (t === 'click') log.push([t, el.id, e.offsetX, e.offsetY]);
          else log.push([t, el.id]);
        });
      }
    }
  });
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'b2');
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'b1');
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'i1');
  await page.keyboard.press('Shift+Tab');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'b1');
  await page.evaluate(() => { window.log = []; });
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', modifiers: 9, key: 'g', code: 'KeyG', text: 'g', unmodifiedText: 'g', windowsVirtualKeyCode: 71 });
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', modifiers: 9, key: 'g', code: 'KeyG', windowsVirtualKeyCode: 71 });
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', modifiers: 9, key: 's', code: 'KeyS', text: 's', unmodifiedText: 's', windowsVirtualKeyCode: 83 });
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', modifiers: 9, key: 's', code: 'KeyS', windowsVirtualKeyCode: 83 });
  } finally { await cdp.detach(); }
  assert.deepEqual(await page.evaluate(() => log), [['click', 'b1', 0, 0], ['blur', 'b1'], ['focus', 'sb'], ['click', 'sb', 0, 0]]);
  // tabIndex defaults across HTML and SVG elements
  assert.deepEqual(await page.evaluate(() => {
    const h = document.createElement('input'); h.type = 'hidden';
    const a = document.createElement('a');
    const sa = document.createElementNS('http://www.w3.org/2000/svg', 'a');
    const obj = document.createElement('object');
    const det = document.createElement('details');
    det.innerHTML = '<summary>1</summary><summary>2</summary>';
    const ed = document.createElement('div'); ed.contentEditable = 'true';
    return [h.tabIndex, a.tabIndex, sa.tabIndex, obj.tabIndex, det.children[0].tabIndex, det.children[1].tabIndex, ed.tabIndex];
  }), [0, 0, 0, 0, 0, -1, -1]);
  // Cross-realm adopted element focus/blur
  assert.deepEqual(await page.evaluate(() => {
    const inp = document.createElement('input');
    inp.id = 'adopted';
    fr.contentDocument.body.append(inp);
    inp.focus();
    const afterFocus = [document.activeElement.id, fr.contentDocument.activeElement.id];
    inp.blur();
    return [afterFocus, fr.contentDocument.activeElement.tagName];
  }), [['fr', 'adopted'], 'BODY']);
};
T.textTrackListListeners = async ({page}) => {
  const calls = await page.evaluate(() => {
    const video = document.createElement('video'), list = video.textTracks;
    const other = document.createElement('video').textTracks;
    const seen = [];
    function record(e) {
      seen.push([e.type, this === list, e.target === list, e.currentTarget === list]);
    }
    list.addEventListener('change', record, {once:true});
    other.dispatchEvent(new Event('change'));
    video.textTracks.dispatchEvent(new Event('change'));
    list.dispatchEvent(new Event('change'));
    list.addEventListener('addtrack', record);
    list.removeEventListener('addtrack', record);
    list.dispatchEvent(new Event('addtrack'));
    list.onremovetrack = record;
    list.dispatchEvent(new Event('removetrack'));
    list.onremovetrack = null;
    list.dispatchEvent(new Event('removetrack'));
    return seen;
  });
  assert.deepEqual(calls, [['change',true,true,true],['removetrack',true,true,true]]);
};
T.timedTextEvents = async ({page}) => {
  await page.goto(base + '/two');
  const result = await page.evaluate(async () => {
    const video = document.createElement('video');
    const list = video.textTracks;
    const el = document.createElement('track');
    el.kind = 'metadata';
    el.id = 'chapters';
    el.src = '/timed-text.vtt';
    const events = [];
    const observed = type => new Promise(resolve => {
      list.addEventListener(type, function(e) {
        events.push([type, this === list, e.target === list, e.currentTarget === list,
          type === 'change' || e.track === el.track]);
        resolve();
      }, {once:true});
    });
    const added = observed('addtrack'), changed = observed('change');
    const loaded = new Promise((resolve, reject) => {
      el.onload = () => resolve();
      el.onerror = () => reject(Error('failed local VTT load'));
    });
    video.appendChild(el);
    el.track.mode = 'hidden';
    await Promise.all([added,changed,loaded]);
    const cues = Array.from(el.track.cues, cue => [cue.id,cue.startTime,cue.endTime,cue.text]);
    const stable = [list === video.textTracks, list.constructor === TextTrackList,
      list.getTrackById === list.getTrackById, list.getTrackById('chapters') === el.track];
    const removed = observed('removetrack');
    el.remove();
    await removed;
    return {events,cues,stable,length:list.length};
  });
  console.log('local timed text', JSON.stringify(result));
  assert.deepEqual(result, {
    events:['addtrack','change','removetrack'].map(type => [type,true,true,true,true]),
    cues:[['first',0,1.25,'start'],['hours',3600,3603,'short hours'],['last',3600,3602.5,'end']],
    stable:[true,true,true,true], length:0,
  });
};
T.mediaTrackLifecycle = async ({page}) => {
  const values = await page.evaluate(async () => {
    const video = document.createElement('video'), track = document.createElement('track');
    const tracks = video.textTracks, events = [];
    track.default = true;
    const record = e => events.push([e.type, track.track.mode]);
    tracks.addEventListener('addtrack',record);
    for (const type of ['play','waiting','pause']) video.addEventListener(type,record);
    const waiting = new Promise(resolve => video.addEventListener('waiting',resolve,{once:true}));
    video.appendChild(track);
    const initial = [tracks.length,tracks[0] === track.track,track.track.cues,video.paused];
    const pending = video.play().then(()=>'resolved',e=>e.name);
    await waiting;
    const playing = [video.paused,track.track.cues.length];
    video.pause();
    const result = await pending;
    const removed = new Promise(resolve => tracks.addEventListener('removetrack',e=>resolve(e.track === track.track),{once:true}));
    track.remove();
    return [initial,events,playing,result,video.paused,tracks.length,await removed];
  });
  assert.deepEqual(values,[[1,true,null,true],
    [['addtrack','disabled'],['play','showing'],['waiting','showing'],['pause','showing']],
    [false,0],'AbortError',true,0,true]);
};
T.receiverConversionOrder = async ({page}) => {
  const values = await page.evaluate(() => {
    const frame = document.body.appendChild(document.createElement('iframe'));
    const other = frame.contentWindow;
    const input = document.createElement('input');
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    const proto = Object.getPrototypeOf(input);
    const inherits = [proto === HTMLInputElement.prototype, Object.hasOwn(proto, 'value'),
      !Object.hasOwn(input, 'value'), Object.hasOwn(other.Element.prototype, 'setAttributeNS')];
    const plain = {get value() { return 7; }};
    const getter = Object.getOwnPropertyDescriptor(plain, 'value').get;
    Object.defineProperty(plain, 'value', {enumerable:false});
    const ordinary = [plain.value, getter === Object.getOwnPropertyDescriptor(plain, 'value').get,
      ...Reflect.ownKeys(plain), Object.keys(plain).length];
    const trace = [];
    const arg = name => ({ toString() { trace.push(name); return name; } });
    const check = (ctor, fn) => {
      try { fn(); } catch (e) { return e instanceof ctor; }
      return false;
    };
    const rejected = [
      check(TypeError, () => set.call(document.body, arg('wrong input'))),
      check(other.TypeError, () => other.Element.prototype.setAttribute.call({}, arg('wrong receiver'), '')),
      check(TypeError, () => Element.prototype.hasAttribute.call(document, arg('document'))),
    ];
    other.Element.prototype.setAttributeNS.call(input, arg('urn:test'), arg('name'), arg('value'));
    const invalid = check(DOMException, () => input.setAttribute('bad name', arg('before validation')));
    set.call(input, { toString() { input.type = 'number'; return 'invalid'; } });
    return { inherits, ordinary, rejected, trace, invalid, value:input.value, attr:input.getAttributeNS('urn:test', 'name') };
  });
  assert.deepEqual(values, { inherits:[true,true,true,true], ordinary:[7,true,'value',0],
    rejected:[true,true,true], trace:['urn:test','name','value','before validation'], invalid:true, value:'', attr:'value' });
};

T.adoptedAttributeCase = async ({page}) => {
  const values = await page.evaluate(() => {
    const doc = document.implementation.createDocument(null, 'root');
    const a = doc.createElementNS('http://www.w3.org/1999/xhtml','a');
    a.setAttribute('rel','NEXT');
    const test = el => el.matches('[rel=next]');
    const states = [test(a),test(a.cloneNode())];
    doc.documentElement.appendChild(a);
    states.push(test(a),test(document.importNode(a)));
    document.body.appendChild(a);
    states.push(test(a));
    a.remove();
    states.push(test(a),test(doc.adoptNode(a)));
    return states;
  });
  assert.deepEqual(values,[false,false,false,true,true,true,false]);
};
T.mediaEmulation = async ({ page, context }) => {
  await page.goto(base + '/');
  await page.setContent(`<style>
    #box { margin-left: 1px; margin-top: 1px; margin-right: 1px; margin-bottom: 1px; }
    @media (prefers-contrast: more) { #box { margin-left: 10px; } }
    @media (prefers-contrast: less) { #box { margin-left: 20px; } }
    @media (prefers-contrast: custom) { #box { margin-left: 30px; } }
    @media (forced-colors: active) { #box { margin-top: 15px; } }
    @media (prefers-reduced-motion: reduce) { #box { margin-right: 25px; } }
    @media print { #box { margin-bottom: 35px; } }
  </style><div id=box>x</div><iframe srcdoc="<div id=c>y</div>"></iframe>`);
  const second = await context.newPage();
  try {
    await second.setContent('<div id=s>z</div>');
    const c = await context.newCDPSession(page);
    await page.evaluate(() => {
      window.changes = [];
      for (const q of ['(prefers-contrast: more)', '(forced-colors: active)', '(prefers-reduced-motion: reduce)', 'print']) {
        matchMedia(q).addEventListener('change', e => window.changes.push([q, e.matches]));
      }
      frames[0].changes = [];
      frames[0].matchMedia('(forced-colors: active)').addEventListener('change', e => frames[0].changes.push(e.matches));
    });
    const waitFrame = () => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    const read = () => page.evaluate(() => {
      const s = getComputedStyle(box);
      return {
        margins: [s.marginLeft, s.marginTop, s.marginRight, s.marginBottom],
        contrast: [
          matchMedia('(prefers-contrast)').matches,
          matchMedia('(prefers-contrast: no-preference)').matches,
          matchMedia('(prefers-contrast: more)').matches,
          matchMedia('(prefers-contrast: less)').matches,
          matchMedia('(prefers-contrast: custom)').matches,
        ],
        forced: [matchMedia('(forced-colors)').matches, matchMedia('(forced-colors: active)').matches, matchMedia('(forced-colors: none)').matches],
        motion: [matchMedia('(prefers-reduced-motion)').matches, matchMedia('(prefers-reduced-motion: reduce)').matches, matchMedia('(prefers-reduced-motion: no-preference)').matches],
        childForced: frames[0].matchMedia('(forced-colors: active)').matches,
        childContrast: frames[0].matchMedia('(prefers-contrast: more)').matches,
      };
    });
    assert.deepEqual(await read(), {
      margins: ['1px', '1px', '1px', '1px'],
      contrast: [false, true, false, false, false],
      forced: [false, false, true],
      motion: [false, false, true],
      childForced: false,
      childContrast: false,
    });
    await c.send('Emulation.setEmulatedMedia', {
      media: 'print',
      features: [
        { name: 'prefers-contrast', value: 'more' },
        { name: 'forced-colors', value: 'active' },
        { name: 'prefers-reduced-motion', value: 'reduce' },
      ],
    });
    await waitFrame();
    assert.deepEqual(await read(), {
      margins: ['10px', '15px', '25px', '35px'],
      contrast: [true, false, true, false, false],
      forced: [true, true, false],
      motion: [true, true, false],
      childForced: true,
      childContrast: true,
    });
    assert.deepEqual(await page.evaluate(() => window.changes), [
      ['(prefers-contrast: more)', true],
      ['(forced-colors: active)', true],
      ['(prefers-reduced-motion: reduce)', true],
      ['print', true],
    ]);
    assert.deepEqual(await second.evaluate(() => [
      matchMedia('(prefers-contrast: no-preference)').matches,
      matchMedia('(forced-colors: none)').matches,
      matchMedia('(prefers-reduced-motion: no-preference)').matches,
    ]), [true, true, true]);
    await c.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-contrast', value: 'less' }] });
    assert.deepEqual((await read()).margins, ['20px', '1px', '1px', '1px']);
    await c.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-contrast', value: 'custom' }, { name: 'forced-colors', value: 'active' }] });
    assert.deepEqual((await read()).margins, ['30px', '15px', '1px', '1px']);
    await page.reload();
    assert.deepEqual(await page.evaluate(() => [
      matchMedia('(prefers-contrast: custom)').matches,
      matchMedia('(prefers-contrast: no-preference)').matches,
      matchMedia('(forced-colors: active)').matches,
    ]), [true, false, true]);
    await c.detach();
    assert.deepEqual(await page.evaluate(() => [
      matchMedia('(prefers-contrast: no-preference)').matches,
      matchMedia('(forced-colors: none)').matches,
      matchMedia('(prefers-reduced-motion: no-preference)').matches,
    ]), [true, true, true]);
  } finally { await second.close(); }
};
T.drag = async ({ page }) => {
  await page.setContent('<div id=a draggable=true style="width:50px;height:50px;background:red"></div><div id=b style="width:90px;height:90px;background:blue"></div><script>a.ondragstart=e=>e.dataTransfer.setData("text/plain","payload");b.ondragover=e=>e.preventDefault();b.ondrop=e=>{e.preventDefault();b.textContent=e.dataTransfer.getData("text/plain")}</script>');
  await page.dragAndDrop('#a', '#b');
  assert.equal(await page.textContent('#b'), 'payload');
};
T.content = async ({ page }) => {
  await page.setContent('<p class="x">one</p>');
  assert.equal(await page.content(), '<html><head></head><body><p class="x">one</p></body></html>');
  await page.addScriptTag({ content: 'window.added = 7' });
  await page.addStyleTag({ content: 'p{color:rgb(1,2,3)}' });
  assert.deepEqual(await page.evaluate(() => [added, getComputedStyle(document.querySelector('p')).color]), [7, 'rgb(1, 2, 3)']);
};
T.caretPosition = async ({page}) => {
  await page.setContent(`<!doctype html><style>
    input,textarea,div {display:block;font:16px/20px monospace;padding:0;border:0}
  </style><div></div><input value="abcde"><textarea>abcde
fghij</textarea>`);
  const result = await page.evaluate(() => {
    const host = document.querySelector('div');
    const shadow = host.attachShadow({mode:'open'});
    shadow.textContent = 'abcde';
    const at = (el, y, options) => {
      const r = el.getBoundingClientRect();
      return document.caretPositionFromPoint(r.left + 20, r.top + y, options);
    };
    const inner = at(host, 10, {shadowRoots:[shadow]});
    const outer = at(host, 10);
    const controls = ['input','textarea'].map((tag,i) => {
      const el = document.querySelector(tag);
      const pos = at(el, 10 + i * 20);
      const box = pos.getClientRect(), r = el.getBoundingClientRect();
      return [pos.offsetNode === el, pos.offset, box.height > 0 && box.width === 0,
              Math.abs(box.left - r.left - 20) < 3, Math.abs(box.top - r.top - i * 20) < 5];
    });
    return [document.caretPositionFromPoint(-10,10) === null,
            inner instanceof CaretPosition, inner.offsetNode === shadow.firstChild, inner.offset,
            outer.offsetNode === document.body, outer.offset, controls];
  });
  assert.deepEqual(result,[true,true,true,2,true,0,[[true,2,true,true,true],[true,8,true,true,true]]]);

  // A DOM range may split a surrogate pair, but its rectangle still
  // covers the glyph. Clicking either half must land outside the pair.
  await page.setContent('<!doctype html><p style="font:20px sans-serif;white-space:pre"></p>');
  const pairs = await page.evaluate(() => {
    const p = document.querySelector('p');
    return ['🎶', 'aaaaaaaaaaaa🎶bbbbbbbbbbbb'].map(text => {
      p.textContent = text;
      const start = text.indexOf('🎶'), r = new Range();
      r.setStart(p.firstChild, start);
      r.setEnd(p.firstChild, start + 2);
      const box = r.getBoundingClientRect();
      r.setEnd(p.firstChild, start + 1);
      const half = r.getBoundingClientRect();
      const hit = f => document.caretPositionFromPoint(
        box.x + f * box.width, box.y + box.height / 2).offset - start;
      return [box.width > 0, half.x === box.x, half.width === box.width, hit(.25), hit(.75)];
    });
  });
  assert.deepEqual(pairs, [[true,true,true,0,2],[true,true,true,0,2]]);
};

T.keyframeIndex = async ({page}) => {
  await page.setContent('<style>@keyframes slide {from {left:0} to {left:1px}}</style>');
  assert.deepEqual(await page.evaluate(() => {
    const rule = document.styleSheets[0].cssRules[0];
    const end = rule[1];
    rule.deleteRule('0%');
    const removed = rule[1] === undefined;
    rule.appendRule('50% {left: 3px}');
    return [end === rule[0], end.parentRule === rule, removed, rule[1].keyText, rule[1] === rule.cssRules[1]];
  }), [true,true,true,'50%',true]);
};

T.fixedContainingBlock = async ({ page }) => {
  await page.setContent(`<style>body {margin:0}</style>
    <div style="width:200px;height:120px;margin:12px 0 0 42px">
      <div style="position:fixed;left:2px;top:3px"></div>
    </div>`);
  const result = await page.evaluate(() => {
    const host = document.querySelector('div'), target = host.firstElementChild;
    return ['none','perspective:10px','will-change:perspective','transform:translateX(10px)','perspective:none'].map(declaration => {
      host.style.cssText = 'width:200px;height:120px;margin:12px 0 0 42px;' + declaration;
      return [target.offsetParent === host, target.offsetLeft, target.getBoundingClientRect().left];
    });
  });
  assert.deepEqual(result, [[false, 2, 2], [true, 2, 44], [true, 2, 44], [true, 2, 54], [false, 2, 2]]);
};
T.toggleFlatList = async ({page}) => {
  await page.goto(base);
  const items = await page.evaluate(() => {
    const results = [];
    for (const [type, command] of [['ul', 'insertUnorderedList'], ['ol', 'insertOrderedList']]) {
      const holder = document.body.appendChild(document.createElement('section'));
      const parent = type === 'ul' ? holder.attachShadow({mode:'open'}) : holder;
      const editor = parent.appendChild(document.createElement('div'));
      editor.contentEditable = 'true';
      editor.innerHTML = `<${type}><li>one</li><li><b>two</b></li><li>three</li></${type}>`;
      editor.focus();
      const list = editor.firstChild;
      const selection = getSelection();
      selection.setBaseAndExtent(list.firstChild.firstChild, 1, list.lastChild.firstChild, 2);
      document.execCommand(command);
      const [range] = selection.getComposedRanges({shadowRoots: parent === holder ? [] : [parent]});
      results.push([editor.innerHTML, range.startContainer.data, range.startOffset,
        range.endContainer.data, range.endOffset]);
      holder.remove();
    }
    return results;
  });
  for (const result of items) assert.deepEqual(result, ['one<br><b>two</b><br>three', 'one', 1, 'three', 2]);
};
T.shadowParts = async ({page}) => {
  await page.setContent(`<style>
    section > x-box::part(panel scroll) { height: 80px; overflow: auto; }
    section > x-box::part(panel) { width: 120px; padding-left: 5px !important; }
    section > x-box.wide::part(panel) { width: 180px; }
  </style><section></section>`);
  for (const mode of ['open', 'closed']) {
    const results = await page.evaluate(mode => {
      const host = document.querySelector('section').appendChild(document.createElement('x-box'));
      const root = host.attachShadow({mode});
      root.innerHTML = '<style>div {width:40px;height:30px}</style><div part="scroll panel"><slot></slot></div><x-nested></x-nested>';
      const panel = root.querySelector('div');
      host.innerHTML = '<article style="height:500px"></article>';
      const inner = root.querySelector('x-nested').attachShadow({mode});
      inner.innerHTML = '<style>div { width: 35px }</style><div part="panel"></div>';
      panel.style.cssText = 'width:70px;padding-left:0 !important';
      panel.scrollTop = 100;
      const before = [panel.offsetWidth, panel.clientHeight, panel.scrollTop];
      host.className = 'wide';
      const after = [panel.offsetWidth, panel.scrollTop, inner.querySelector('div').offsetWidth];
      panel.setAttribute('part', 'panel');
      const oneName = [panel.offsetWidth, panel.clientHeight];
      panel.removeAttribute('part');
      return [before, after, oneName, panel.offsetWidth, host.matches('x-box::part(panel)')];
    }, mode);
    assert.deepEqual(results, [[120, 80, 100], [180, 100, 35], [180, 30], 70, false]);
  }
};
T.shadow = async ({ page }) => {
  await page.setContent('<my-el></my-el><script>customElements.define("my-el",class extends HTMLElement{constructor(){super();this.attachShadow({mode:"open"}).innerHTML="<style>button{color:red}</style><button>In shadow</button>";this.shadowRoot.querySelector("button").onclick=()=>this.title="clicked"}})</script>');
  await page.getByRole('button', { name: 'In shadow' }).click();
  assert.equal(await page.getAttribute('my-el', 'title'), 'clicked');
};
T.wasmEsmAndJspi = async ({ page }) => {
  // Minimal Wasm module exporting add(i32, i32) -> i32 and importing env.get() -> i32 for JSPI.
  const addWasm = Buffer.from([
    0x00,0x61,0x73,0x6d,0x01,0x00,0x00,0x00,
    0x01,0x07,0x01,0x60,0x02,0x7f,0x7f,0x01,0x7f,
    0x03,0x02,0x01,0x00,
    0x07,0x07,0x01,0x03,0x61,0x64,0x64,0x00,0x00,
    0x0a,0x09,0x01,0x07,0x00,0x20,0x00,0x20,0x01,0x6a,0x0b,
  ]);
  const srv = createServer((req, res) => {
    if (req.url === '/add.wasm') { res.writeHead(200, { 'content-type': 'application/wasm' }); return res.end(addWasm); }
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end('<!doctype html><p>wasm</p>');
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const origin = `http://127.0.0.1:${srv.address().port}`;
  try {
    await page.goto(origin + '/');
    const out = await page.evaluate(async goose => {
      // JSPI suspend/resume + catch rejected promise + WebAssembly.Function + string builtins.
      const jspiBytes = new Uint8Array([
        0x00,0x61,0x73,0x6d,0x01,0x00,0x00,0x00,
        0x01,0x05,0x01,0x60,0x00,0x01,0x7f,
        0x02,0x09,0x01,0x01,0x6d,0x03,0x67,0x65,0x74,0x00,0x00,
        0x03,0x02,0x01,0x00,
        0x07,0x07,0x01,0x03,0x72,0x75,0x6e,0x00,0x01,
        0x0a,0x09,0x01,0x07,0x00,0x10,0x00,0x41,0x01,0x6a,0x0b,
      ]);
      const inst = new WebAssembly.Instance(new WebAssembly.Module(jspiBytes), {
        m: { get: new WebAssembly.Suspending(() => Promise.resolve(41)) },
      });
      const promised = await WebAssembly.promising(inst.exports.run)();
      const res = { promised };
      if (goose) {
        const mod = await import('/add.wasm');
        const src = await eval('import.source("/add.wasm")');
        const fn = new WebAssembly.Function({ parameters: ['i32', 'i32'], results: ['i32'] }, (a, b) => a + b);
        res.esmAdd = mod.add(19, 23);
        res.isModule = src instanceof WebAssembly.Module;
        res.nsInst = WebAssembly.namespaceInstance(mod) instanceof WebAssembly.Instance;
        res.fnCall = fn(3, 4);
        res.fnType = fn.type();
      }
      return res;
    }, !real);
    assert.equal(out.promised, 42);
    if (!real) {
      assert.equal(out.esmAdd, 42);
      assert.equal(out.isModule, true);
      assert.equal(out.nsInst, true);
      assert.equal(out.fnCall, 7);
      assert.deepEqual(out.fnType, { parameters: ['i32', 'i32'], results: ['i32'] });
    }
  } finally {
    srv.close();
  }
};
T.optionalPlatformApis = async ({ page }) => {
  await page.goto(base);
  const res = await page.evaluate(async simulateDenial => {
    // Only the local Goose provider is an inert denial fixture.
    const geoErr = simulateDenial ? await new Promise(resolve => {
      navigator.geolocation.getCurrentPosition(
        () => resolve({ ok: true }),
        err => resolve({ code: err.code, denied: err.code === err.PERMISSION_DENIED }),
      );
    }) : null;
    const perm = await navigator.permissions.query({ name: 'geolocation' });
    const workerUrl = URL.createObjectURL(new Blob([`postMessage({
      hasGeo: 'geolocation' in navigator,
      hasGeoEl: 'HTMLGeolocationElement' in self,
      hasUserMediaEl: 'HTMLUserMediaElement' in self,
      hasInstallEl: 'HTMLInstallElement' in self,
      hasVendor: 'vendor' in navigator,
      hasPerms: 'permissions' in navigator,
      hasML: 'ml' in navigator,
      hasPayment: 'PaymentRequest' in self,
      hasWebAuthn: 'PublicKeyCredential' in self,
    });`], { type: 'text/javascript' }));
    const w = new Worker(workerUrl);
    const worker = await new Promise(resolve => { w.onmessage = e => resolve(e.data); });
    w.terminate();
    URL.revokeObjectURL(workerUrl);
    return {
      geoErr,
      inactive:[document.createElement('geolocation').position, document.createElement('usermedia').stream,
        document.createElement('install').isValid],
      permState: perm.state,
      hasPayment: 'PaymentRequest' in window,
      hasWebAuthn: 'PublicKeyCredential' in window,
      hasML: 'ml' in navigator,
      hasGeoEl: 'HTMLGeolocationElement' in window,
      hasUserMediaEl: 'HTMLUserMediaElement' in window,
      hasInstallEl: 'HTMLInstallElement' in window,
      worker,
    };
  }, !real);
  assert.deepEqual(res.inactive, [null,null,false]);
  assert.equal(res.permState, 'prompt');
  assert.equal(res.worker.hasGeo, false);
  assert.equal(res.worker.hasVendor, false);
  assert.equal(res.worker.hasPerms, true);
  for (const key of ['hasGeoEl', 'hasUserMediaEl', 'hasInstallEl']) {
    assert.equal(res[key], true, key);
    assert.equal(res.worker[key], false, key + ' in worker');
  }
  if (!real) {
    assert.deepEqual(res.geoErr, { code: 1, denied: true });
    assert.equal(res.hasPayment, false);
    assert.equal(res.hasWebAuthn, false);
    assert.equal(res.hasML, false);
    assert.equal(res.worker.hasML, false);
    assert.equal(res.worker.hasPayment, false);
    assert.equal(res.worker.hasWebAuthn, false);
  }
};

T.fontLoadingIdl = options => fontLoadingIdl(options,base);
T.rubyMetrics = options => rubyMetrics(options,base);
T.rubyAnnotationGeometry = async ({page}) => {
  await page.setContent(`<!doctype html><style>
    body { margin: 0; font: 16px/normal "Liberation Serif", serif; }
    p { margin: 0 0 12px; }
    .note { display: inline-block; width: 42px; height: 20px; background: green; }
    .zero { font-size: 0; }
    .rtc { display: ruby-text-container; }
    .tall { line-height: 48px; }
    .baseline { display: inline-block; width: 1px; height: 0; }
  </style>
  <p id="base"><ruby>x</ruby><i class="baseline"></i></p>
  <p id="rtc"><ruby>x<rtc><span class="note"></span></rtc></ruby><i class="baseline"></i></p>
  <p id="explicit"><ruby>x<span class="rtc"><rt><span class="note"></span></rt></span></ruby><i class="baseline"></i></p>
  <p id="zero"><ruby>x<rt class="zero"><span class="note"></span></rt></ruby><i class="baseline"></i></p>
  <p id="rt"><ruby>x<rt><span class="note"></span></rt></ruby><i class="baseline"></i></p>
  <p id="tall" class="tall"><ruby>x<rt><span class="note"></span></rt></ruby><i class="baseline"></i>
    <br><ruby>x<rt><span class="note"></span></rt></ruby><i class="baseline"></i>
    <br><ruby>x<rt><span class="note"></span></rt></ruby><i class="baseline"></i></p>`);
  const result = await page.evaluate(() => {
    const row = id => {
      const p = document.getElementById(id);
      const full = p.getBoundingClientRect();
      const bounds = node => {
        const r = node.getBoundingClientRect();
        return [r.x - full.x, r.y - full.y, r.width, r.height];
      };
      const ann = p.querySelector('rtc,.rtc,rt');
      return {height:full.height, ruby:bounds(p.querySelector('ruby')),
        display:ann && getComputedStyle(ann).display,
        annotation:ann && bounds(ann),
        inner:id === 'explicit' ? bounds(p.querySelector('rt')) : null,
        children:[...p.querySelectorAll('.note')].map(bounds),
        baselines:[...p.querySelectorAll('.baseline')].map(b => bounds(b)[1])};
    };
    return Object.fromEntries(['base','rtc','explicit','zero','rt','tall'].map(id => [id,row(id)]));
  });
  console.log('ruby annotation geometry', JSON.stringify(result));
  for (const id of ['rtc','explicit','zero','rt','tall']) {
    assert(result[id].children.every(([, , width, height]) => width === 42 && height === 20),
      id + ' keeps the intrinsic inline-block box');
  }
  assert.equal(result.zero.annotation[2],42,'the zero-height annotation keeps its inline width');
  assert.equal(result.zero.annotation[3],0,'the child can overflow the zero-size annotation');
  assert(result.rt.annotation[3] > 0 && result.rt.annotation[3] < 20,
    'the regular annotation bounds use the font, not the child height');
  assert.deepEqual([result.rt.height,result.rt.baselines,result.rt.annotation,result.rt.children],
    [24,[20],[0,0,42,9],[[0,-13,42,20]]]);
  assert.deepEqual([result.zero.height,result.zero.baselines,result.zero.annotation,result.zero.children],
    [24,[20],[0,7,42,0],[[0,-13,42,20]]]);
  assert.deepEqual(result.tall.children,[[0,-4,42,20],[0,44,42,20],[0,92,42,20]]);
  assert.deepEqual(result.tall.baselines,[29,77,125],'explicit leading keeps repeated baselines 48px apart');
};

T.pinnedSelectionDecoration = async ({page}) => {
  const width = 800, height = 600;
  await page.setViewportSize({width,height});
  const capture = async (pathname, explicitColor = false) => {
    await page.goto(base + pathname);
    await page.waitForFunction(() => !document.documentElement.classList.contains('reftest-wait'));
    if (explicitColor) await page.addStyleTag({content:'::selection { color: black !important; }'});
    const state = await page.evaluate(() => {
      const selection = getSelection(), bottom = document.getElementById('bottom-decorated-div');
      const style = getComputedStyle(bottom, '::selection');
      const top = document.querySelector('div').getBoundingClientRect();
      const bounds = bottom.getBoundingClientRect();
      const selected = selection.getRangeAt(0).getBoundingClientRect();
      return {bounds:[bounds.x,bounds.y,bounds.width,bounds.height],
        selected:[selected.x,selected.y,selected.width,selected.height],
        selection:[style.textDecorationColor,style.textDecorationStyle,style.color],
        split:(top.bottom + bounds.top) / 2,
        selectionIsBottom:bottom.contains(selection.anchorNode) && bottom.contains(selection.focusNode)};
    });
    assert(state.selectionIsBottom, 'the pinned fixture finished with the bottom paragraph selected');
    const rgb = colors(await page.screenshot(),width,height);
    const bands = [{black:0,green:0,yellow:0},{black:0,green:0,yellow:0}];
    for (let i=0; i<rgb.length; i+=3) {
      const stats = bands[Math.floor(i/(3*width)) < state.split ? 0 : 1];
      const r=rgb[i], g=rgb[i+1], b=rgb[i+2];
      if (r<35 && g<35 && b<35) stats.black++;
      if (r<35 && g>80 && g<165 && b<35) stats.green++;
      if (r>230 && g>230 && b<35) stats.yellow++;
    }
    return {state,bands,rgb};
  };
  const actual = await capture('/css/css-text-decor/invalidation/selection-pseudo-with-decoration-invalidation-001.html');
  const reference = await capture('/css/css-text-decor/invalidation/reference/selection-pseudo-with-decoration-invalidation-001-ref.html');
  const differing = [0,0];
  for (let i=0; i<actual.rgb.length; i+=3) {
    if (actual.rgb[i] === reference.rgb[i] && actual.rgb[i+1] === reference.rgb[i+1] &&
        actual.rgb[i+2] === reference.rgb[i+2]) continue;
    differing[Math.floor(i/(3*width)) < actual.state.split ? 0 : 1]++;
  }
  const explicit = await capture('/css/css-text-decor/invalidation/reference/selection-pseudo-with-decoration-invalidation-001-ref.html', true);
  console.log('pinned selection decoration', JSON.stringify({
    actual:actual.state, reference:reference.state, actualBands:actual.bands, referenceBands:reference.bands, differing,
    explicitBands:explicit.bands, explicitMatches:explicit.rgb.equals(actual.rgb),
  }));
  assert.deepEqual(actual.state.bounds,reference.state.bounds,'moving the selection preserves the paragraph box');
  assert.equal(actual.bands[1].yellow,reference.bands[1].yellow,'equal highlight coverage');
  if (!real) {
    // currentColor falls back to the originating decoration. The test
    // instead introduces explicit black waves in the highlight itself.
    assert.equal(actual.bands[1].green,0);
    assert(reference.bands[1].green > 0);
    assert.equal(differing[1],reference.bands[1].green);
    assert.equal(actual.bands[1].black-reference.bands[1].black,differing[1]);
  }
  assert.equal(differing[0],0,'the moved selection leaves no stale decoration pixels in the first paragraph');
  assert.deepEqual(actual.state.selected,reference.state.selected,'the final selection has the same bounds');
  assert(explicit.rgb.equals(actual.rgb), 'explicit highlight color recolors the full originating wave, including the end');
  await page.evaluate(() => {
    const bottom = document.getElementById('bottom-decorated-div');
    const text = bottom.firstChild;
    const r = document.createRange(), selection = getSelection();
    r.setStart(text, 0); r.setEnd(text, Math.floor(text.length / 2));
    selection.removeAllRanges(); selection.addRange(r);
  });
  const partly = colors(await page.screenshot(),width,height);
  let green = 0;
  for (let i=0; i<partly.length; i+=3)
    if (partly[i]<35 && partly[i+1]>80 && partly[i+1]<165 && partly[i+2]<35) green++;
  assert(green > 100 && green < 3500, 'a partial selection retains the original wave color only outside its range');
};

T.decorationSkipSpacesModes = async ({page}) => {
  const width = 300, height = 120;
  await page.setViewportSize({width,height});
  const result = {};
  for (const mode of ['none','start','end','start end','all']) {
    await page.setContent(`<!doctype html><style>
      body {margin:20px; background:white;}
      #line {font:24px/2 monospace; white-space:pre-wrap;
        text-decoration:underline 3px blue; text-decoration-skip-ink:none;
        text-decoration-skip-spaces:${mode};}
    </style><div id="line">  AAA   BBB  </div>`);
    const data = await page.evaluate(() => {
      const line = document.querySelector('#line'), node = line.firstChild, r = document.createRange();
      const bounds = [1,3,6,9,11].map(i => {
        r.setStart(node,i); r.setEnd(node,i+1);
        const box = r.getBoundingClientRect();
        return Math.round(box.x + box.width/2);
      });
      return {bounds,computed:getComputedStyle(line).getPropertyValue('text-decoration-skip-spaces')};
    });
    const rgb = colors(await page.screenshot(),width,height);
    const ink = data.bounds.map(x => {
      let count=0;
      for (let y=0;y<height;y++) {
        const i=(y*width+x)*3;
        if (rgb[i]<60 && rgb[i+1]<60 && rgb[i+2]>190) count++;
      }
      return count;
    });
    assert(ink[1] > 0 && ink[3] > 0, 'both word centers are underlined');
    result[mode] = {computed:data.computed, ink};
  }
  console.log('decoration skip spaces modes', JSON.stringify(result));
  if (!real) {
    for (const [mode, expected] of [['none',[1,1,1]],['start',[0,1,1]],['end',[1,1,0]],['start end',[0,1,0]],['all',[0,0,0]]]) {
      assert.deepEqual([0,2,4].map(i => Number(result[mode].ink[i] > 0)), expected, mode);
    }
  }
};

T.editingListCommandValues = async ({page}) => {
  await page.setContent('<!doctype html><div contenteditable id="host"><table><tr><td id="first">alpha</td><td>keep</td></tr></table></div>');
  const data = await page.evaluate(() => {
    const host = document.querySelector('#host'), cell = document.querySelector('#first');
    host.focus();
    const range = document.createRange(), selection = getSelection();
    range.selectNodeContents(cell);
    selection.removeAllRanges(); selection.addRange(range);
    const commands = ['insertOrderedList','insertUnorderedList'];
    const read = () => ({
      values:commands.map(cmd => [document.queryCommandState(cmd),document.queryCommandValue(cmd)]),
      list:cell.firstElementChild?.localName ?? null,
      neighbor:cell.nextElementSibling.textContent,
      selected:selection.getRangeAt(0).cloneContents().textContent,
      renderedSelection:selection.toString()
    });
    const steps = [read()];
    for (const command of ['insertOrderedList','insertUnorderedList','insertUnorderedList']) {
      if (!document.execCommand(command)) throw new Error('Editing command refused ' + command);
      steps.push(read());
    }
    return steps;
  });
  console.log('editing list command values',JSON.stringify(data));
  assert.deepEqual(data.map(x => x.values),[
    [[false,'false'],[false,'false']], [[true,'true'],[false,'false']],
    [[false,'false'],[true,'true']], [[false,'false'],[false,'false']],
  ]);
  assert.deepEqual(data.map(x => x.list),[null,'ol','ul',null]);
  assert(data.every(x => x.neighbor === 'keep' && x.selected === 'alpha' && x.renderedSelection === 'alpha'),
    'the adjacent cell and selected text survive without stray table separators');
  const cellRanges = await page.evaluate(() => {
    const [first,second] = document.querySelectorAll('td');
    second.closest = () => { throw new Error('Selection consulted page-defined closest'); };
    const range = document.createRange(), selection = getSelection();
    const read = () => {
      selection.removeAllRanges(); selection.addRange(range);
      return selection.toString();
    };
    range.selectNodeContents(second);
    const single = read();
    range.setStart(first.lastChild,0);
    range.setEnd(second.firstChild,second.firstChild.length);
    return [single,read()];
  });
  assert.equal(cellRanges[0],'keep','a non-first cell does not gain a leading tab');
  assert.equal(cellRanges[1],'alpha\tkeep','a cross-cell selection still separates cell text');
};

T.editingCommandArgumentComparison = async ({page}) => {
  const cases = [
    ['fontSize','15px'], ['fontSize','7'], ['fontSize','invalid'],
    ['fontSize',' +2px'], ['fontSize','-1px'], ['fontSize','2em'],
    ['fontSize','2.75'], ['fontSize','1e2'], ['fontSize','.5'],
    ['fontSize','6px',true], ['fontSize','6',true],
    ['formatBlock','quasit'], ['formatBlock','<h2>'],
    ['insertImage',''], ['insertImage','data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7']
  ];
  for (const [command,value,css = false] of cases) {
    await page.setContent('<!doctype html><div contenteditable id="host"><p>sample</p></div>');
    const result = await page.evaluate(([cmd,arg,css]) => {
      const host = document.querySelector('#host');
      host.focus();
      const range = document.createRange(), selection = getSelection();
      range.selectNodeContents(host.firstElementChild);
      selection.removeAllRanges(); selection.addRange(range);
      if (css) document.execCommand('styleWithCSS',false,'true');
      const events = [];
      for (const name of ['beforeinput','input']) host.addEventListener(name, e => {
        events.push([name,e.inputType,e.data,e.isTrusted,e.cancelable,e.target === host]);
      });
      const before = host.innerHTML;
      const returned = document.execCommand(cmd,false,arg);
      return {returned,before,after:host.innerHTML,selected:selection.toString(),events};
    },[command,value,css]);
    console.log('editing command argument',JSON.stringify({command,value,css,...result}));
    if (command === 'fontSize' && value === 'invalid') {
      assert.equal(result.returned,false);
      assert.equal(result.after,result.before);
      assert.equal(result.selected,'sample');
      assert.deepEqual(result.events,[]);
    }
    const expected = ({
      'fontSize:7':'<p><font size="7">sample</font></p>',
      'formatBlock:<h2>':'<h2>sample</h2>',
    })[command + ':' + value];
    if (expected || command === 'insertImage' && value) {
      assert.equal(result.returned,true);
      assert.equal(result.after,expected ?? '<p><img src="' + value + '"></p>');
      assert.equal(result.selected,expected ? 'sample' : '');
      assert.equal(result.events.length,1);
      const [[type,,data,trusted,cancelable,targetIsHost]] = result.events;
      assert.deepEqual([type,data,trusted,cancelable,targetIsHost],['input',null,true,false,true]);
    }
  }
};

T.editingBlockFormatStateComparison = async ({page}) => {
  for (const [label,html] of [
    ['definition term and description','<dl><dt>foo<dd>bar</dl>'],
    ['same paragraphs','<p>foo<p>bar'],
    ['same paragraphs beside unselected paragraph','<p>foo<p>bar<p>baz'],
    ['different blocks','<p>foo<h1>bar</h1>'],
  ]) {
    await page.setContent('<!doctype html><div contenteditable id="host">' + html + '</div>');
    const result = await page.evaluate(() => {
      const host = document.querySelector('#host');
      host.focus();
      const walker = document.createTreeWalker(host,NodeFilter.SHOW_TEXT);
      const start = walker.nextNode(), end = walker.nextNode();
      const range = document.createRange(), selection = getSelection();
      range.setStart(start,0); range.setEnd(end,end.length);
      selection.removeAllRanges(); selection.addRange(range);
      const read = () => ({
        html:host.innerHTML,
        raw:selection.getRangeAt(0).cloneContents().textContent,
        value:document.queryCommandValue('formatBlock'),
        indeterminate:document.queryCommandIndeterm('formatBlock'),
      });
      const before = read();
      const returned = document.execCommand('formatBlock',false,'blockquote');
      return {before,returned,after:read()};
    });
    console.log('editing block format state',JSON.stringify({label,...result}));
    assert.equal(result.before.raw,'foobar');
  }
};

T.textControlCommandHistory = async ({page}) => {
  for (const [markup,nested] of [
    ['<input>',false], ['<input type="password">',true], ['<textarea></textarea>',true],
  ]) {
    await page.setContent('<!doctype html><div' + (nested ? ' contenteditable' : '') + '>' + markup + '</div>');
    const result = await page.evaluate(() => {
      const field = document.querySelector('input,textarea');
      field.focus();
      field.value = 'abc';
      field.setSelectionRange(1,2);
      const events = [];
      field.addEventListener('input',e => events.push(e.inputType));
      const read = () => [
        field.value,field.selectionStart,field.selectionEnd,
        document.queryCommandEnabled('undo'),document.queryCommandEnabled('redo'),
      ];
      const steps = [read()], returns = [];
      for (const name of ['delete','undo','redo']) {
        returns.push(document.execCommand(name));
        steps.push(read());
      }
      field.value = 'replacement';
      steps.push(read().slice(-2));
      return {steps,returns,events};
    });
    assert.deepEqual(result,{
      steps:[
        ['abc',1,2,false,false], ['ac',1,1,true,false],
        ['abc',1,2,false,true], ['ac',1,1,true,false], [false,false],
      ],
      returns:[true,true,true],
      events:['deleteContentBackward','historyUndo','historyRedo'],
    });
  }
};

T.editingMixedCommandsComparison = async ({page}) => {
  const cases = [
    ['delete all bold', '<div><b>abc</b></div>', ['b',0,0], ['b',0,3],
      [['delete'],['insertText','a']]],
    ['delete all bold then paragraph', '<div><b>abc</b></div>', ['b',0,0], ['b',0,3],
      [['delete'],['insertParagraph'],['insertText','a']]],
    ['switch bold and italic at an inline boundary', 'a<i>c</i>', ['#host',0,1], ['#host',0,1],
      [['bold'],['italic'],['insertText','b']]],
    ['type into an empty CSS-bold inline', '<span style="font-weight:bold"><br></span>',
      ['span',null,0], ['span',null,0], [['styleWithCSS','true'],['italic'],['insertText','a']]],
    ['replace text within a smaller subscript', 'foo<sub><font size=2>bar</font></sub>baz',
      ['font',0,0], ['font',0,3], [['delete'],['insertText','a']]],
    ['replace smaller subscript through plain suffix', 'foo<sub><font size=2>bar</font></sub>baz',
      ['font',0,0], ['#host',2,3], [['delete'],['insertText','a']]],
    ['forward delete on a trailing break', '<p>abc<br> </p> <p><br></p>',
      ['p',0,3], ['p',0,3], [['forwardDelete'],['insertText','d']]],
  ];
  for (const [label,html,start,end,commands] of cases) {
    await page.setContent('<!doctype html><div contenteditable id="host">' + html + '</div>');
    const result = await page.evaluate(([start,end,commands]) => {
      const host = document.querySelector('#host');
      host.focus();
      document.execCommand('styleWithCSS',false,'false');
      const point = ([selector,index,offset]) => {
        const node = document.querySelector(selector);
        return [index === null ? node : node.childNodes[index],offset];
      };
      const range = document.createRange(), selection = getSelection();
      range.setStart(...point(start)); range.setEnd(...point(end));
      selection.removeAllRanges(); selection.addRange(range);
      const read = () => ({
        html:host.innerHTML, text:host.textContent,
        anchor:[selection.anchorNode?.nodeName,selection.anchorNode?.parentNode?.nodeName,selection.anchorOffset],
        focus:[selection.focusNode?.nodeName,selection.focusNode?.parentNode?.nodeName,selection.focusOffset],
        styles:['bold','italic','subscript'].map(name => document.queryCommandState(name)),
        size:document.queryCommandValue('fontSize'),
      });
      const states = [read()], returns = [];
      for (const [command,value = ''] of commands) {
        returns.push(document.execCommand(command,false,value));
        states.push(read());
      }
      const walker = document.createTreeWalker(host,NodeFilter.SHOW_TEXT);
      const rendered = [];
      for (let text; (text = walker.nextNode());) {
        const font = getComputedStyle(text.parentElement);
        const box = document.createRange();
        box.selectNodeContents(text);
        const r = box.getBoundingClientRect();
        rendered.push({
          text:text.data, size:font.fontSize, weight:font.fontWeight, style:font.fontStyle,
          width:r.width, top:r.top, height:r.height,
        });
      }
      return {states,returns,rendered};
    },[start,end,commands]);
    console.log('editing mixed command steps',JSON.stringify({label,...result}));
    assert.equal(result.states.length,commands.length+1,label);
    if (label.startsWith('delete all bold')) {
      assert(result.returns.every(Boolean),label);
      assert.equal(result.states[1].html,'<br>',label);
      assert.deepEqual(result.states[1].styles,[true,false,false],label);
      assert.equal(result.states.at(-1).html,
        label === 'delete all bold' ? '<b>a</b>' : '<br><div><b>a</b></div>',label);
      assert.deepEqual(result.states.at(-1).anchor,['#text','B',1],label);
    }
    if (label === 'forward delete on a trailing break') {
      assert.deepEqual(result.returns,[true,true]);
      assert.deepEqual(result.states.slice(1).map(s => s.html),['<p>abc</p>','<p>abcd</p>']);
      assert.deepEqual(result.states.slice(1).map(s => s.anchor),[['#text','P',3],['#text','P',4]]);
    }
  }
};

T.emphasisMarks = options => emphasisMarks(options,base);

T.pinnedEmphasisRuby = async ({page}) => {
  const width = 800, height = 220;
  await page.setViewportSize({width,height});
  const capture = async path => {
    await page.goto(base + '/css/css-text-decor/' + path);
    const geometry = await page.evaluate(() => {
      const row = document.querySelector('div');
      const base = row.querySelector('span,ruby');
      const range = document.createRange();
      range.setStart(base.firstChild,0); range.setEnd(base.firstChild,1);
      const rect = r => [r.x,r.y,r.width,r.height];
      return {row:rect(row.getBoundingClientRect()),first:rect(range.getBoundingClientRect())};
    });
    const rgb = colors(await page.screenshot(),width,height);
    const bands = {};
    const [x0,y0,,h] = geometry.first;
    for (let y=Math.max(0,Math.floor(y0-16));y<Math.min(height,Math.ceil(y0+h+2));y++) {
      let count=0,xmin=width,xmax=-1;
      for (let x=Math.max(0,Math.floor(x0));x<Math.min(width,x0+220);x++) {
        const i=(y*width+x)*3;
        if (rgb[i]>245 || rgb[i+1]>245 || rgb[i+2]>245) continue;
        count++; xmin=Math.min(xmin,x); xmax=Math.max(xmax,x);
      }
      if (count) bands[y]=[count,xmin,xmax];
    }
    return {geometry,bands,rgb};
  };
  for (const id of ['002','008']) {
    const actual = await capture('text-emphasis-style-'+id+'.html');
    const reference = await capture('reference/text-emphasis-style-'+id+'-ref.html');
    const diff = {};
    for (let i=0;i<actual.rgb.length;i+=3) {
      if (actual.rgb[i] === reference.rgb[i] && actual.rgb[i+1] === reference.rgb[i+1] &&
          actual.rgb[i+2] === reference.rgb[i+2]) continue;
      const y=Math.floor(i/(3*width)); diff[y]=(diff[y] || 0)+1;
    }
    console.log('pinned emphasis ruby',JSON.stringify({id,actual:actual.geometry,reference:reference.geometry,
      actualBands:actual.bands,referenceBands:reference.bands,diff}));
    assert(Object.keys(actual.bands).length && Object.keys(reference.bands).length, 'both fixtures paint ink');
  }
};

T.pinnedLatoFirstLine = async ({page}) => {
  const width = 800, height = 600;
  await page.setViewportSize({width,height});
  const capture = async suffix => {
    await page.goto(base + '/css/css-fonts/font-synthesis-style-first-line' + suffix + '.html');
    const data = await page.evaluate(async () => {
      await document.fonts.ready;
      const section = document.querySelector('.test'), paragraph = section.querySelector('p');
      const first = getComputedStyle(paragraph, '::first-line');
      const rect = n => {
        const r = document.createRange();
        r.selectNodeContents(n);
        const b = r.getBoundingClientRect();
        return [b.x,b.y,b.width,b.height];
      };
      const chars = [];
      const node = paragraph.firstChild, range = document.createRange();
      for (let i=0; i<node.length; i++) {
        range.setStart(node,i);
        range.setEnd(node,i+1);
        const b = range.getBoundingClientRect();
        chars.push([b.x,b.width]);
      }
      return {color:getComputedStyle(section).color, text:node.data,
        first:[first.fontStyle,first.fontSynthesisStyle],
        faces:[...document.fonts].map(f => f.status),
        lines:[rect(paragraph.firstChild),rect(paragraph.lastChild)], chars};
    });
    assert.deepEqual(data.faces,['loaded']);
    return {data, pix:colors(await page.screenshot(),width,height)};
  };
  const pageA = await capture(''), pageB = await capture('-ref');
  let diff = 0, top = height, bottom = -1;
  for (let i=0; i<pageA.pix.length; i+=3) {
    if (pageA.pix[i] === pageB.pix[i] && pageA.pix[i+1] === pageB.pix[i+1] && pageA.pix[i+2] === pageB.pix[i+2]) continue;
    diff++;
    const y = Math.floor(i / (3*width));
    top = Math.min(top,y);
    bottom = y;
  }
  console.log('pinned Lato first line', JSON.stringify({
    test:pageA.data, ref:pageB.data, diff, rows:diff ? [top,bottom] : [],
  }));
  assert.deepEqual(pageA.data.chars,pageB.data.chars,'the first line keeps each reference character advance');
  assert.equal(diff,0,'suppressed italic synthesis matches the pinned Lato reference');
};

T.fontSynthesisRendering = async ({page}) => {
  const size = 320;
  await page.setViewportSize({width:size,height:size});
  await page.goto(base + '/local-worker/font-synthesis');
  await page.setContent(`<!doctype html><style>
    @font-face { font-family: ReviewFace; src: url(/canvas-face) format('truetype'); font-weight: 400; font-style: normal; }
    body { margin: 20px; background: white; }
    #probe { font: 28px/1.5 ReviewFace, monospace; }
  </style><div id="probe">Wavy bold text</div>`);
  const faces = await page.evaluate(async () => (await document.fonts.load('28px ReviewFace')).map(f => f.status));
  assert.deepEqual(faces,['loaded']);
  const measures = [];
  const draw = async (weight, style, synthesis) => {
    measures.push(await page.evaluate(({weight, style, synthesis}) => {
      const probe = document.getElementById('probe');
      Object.assign(probe.style, {fontWeight:weight, fontStyle:style, fontSynthesis:synthesis});
      const cs = getComputedStyle(probe), range = document.createRange();
      range.selectNodeContents(probe);
      return [cs.fontSynthesisWeight, cs.fontSynthesisStyle, range.getBoundingClientRect().width];
    }, {weight, style, synthesis}));
    return colors(await page.screenshot(), size, size);
  };
  const regular = await draw('400','normal','none');
  const boldOff = await draw('700','normal','none');
  const boldOn = await draw('700','normal','weight');
  const italicOff = await draw('400','italic','none');
  const italicOn = await draw('400','italic','style');
  console.log('font synthesis pixels', JSON.stringify({
    boldOffMatches:boldOff.equals(regular), boldOnMatches:boldOn.equals(regular),
    italicOffMatches:italicOff.equals(regular), italicOnMatches:italicOn.equals(regular),
    boldToggleIdentical:boldOn.equals(boldOff), italicToggleIdentical:italicOn.equals(italicOff), measures,
  }));
  assert(regular.equals(boldOff) && regular.equals(italicOff), 'suppression keeps the regular face ink');
  assert(!regular.equals(boldOn) && !regular.equals(italicOn), 'enabled synthesis paints distinct ink');
  assert(measures.every(m => m[2] === measures[0][2]), 'synthetic ink never widens the run advance');

  const firstLine = async css => {
    await page.setContent(`<!doctype html><style>
      @font-face { font-family: ReviewFace; src: url(/canvas-face) format('truetype'); }
      body { margin: 20px; font: 28px/1.5 ReviewFace, monospace; }
      ${css}
    </style><div id="probe">Wavy text<br>Wavy text</div>`);
    await page.evaluate(() => document.fonts.load('28px ReviewFace').then(() => undefined));
    const cs = await page.evaluate(() => {
      const first = getComputedStyle(document.getElementById('probe'), '::first-line');
      return [first.fontStyle, first.fontSynthesisStyle];
    });
    return {cs, pix:colors(await page.screenshot(), size, size)};
  };
  const unstyled = await firstLine('');
  const stopped = await firstLine('#probe::first-line { font-style: italic; font-synthesis-style: none; }');
  const enabled = await firstLine('#probe::first-line { font-style: italic; font-synthesis-style: auto; }');
  console.log('first line synthesis pixels', JSON.stringify({
    stoppedMatches:stopped.pix.equals(unstyled.pix), enabledMatches:enabled.pix.equals(unstyled.pix),
    stoppedStyle:stopped.cs, enabledStyle:enabled.cs,
  }));
  assert(stopped.pix.equals(unstyled.pix), 'first-line suppression preserves the upright face');
  assert(!enabled.pix.equals(unstyled.pix), 'enabled first-line synthesis changes the ink');

  await page.setContent(`<!doctype html><style>
    #probe { color: black; }
    @supports not (font-synthesis-style: none) { #probe { color: red; } }
  </style><div id="probe">Font synthesis support</div>`);
  const support = await page.evaluate(() => ({
    js:CSS.supports('font-synthesis-style', 'none'),
    css:getComputedStyle(document.getElementById('probe')).color,
  }));
  console.log('font synthesis supports condition', JSON.stringify(support));
};

T.firstLineAfterReflow = async ({page}) => {
  const size = 240;
  await page.setViewportSize({width:size,height:size});
  const html = (width, content, reference = false) => `<!doctype html><style>
    body { margin: 8px; background: white; }
    #line { width: ${width}ch; font: 24px/1.5 monospace; color: black; }
    ${reference ? 'span' : '#line::first-line'} { color: red; }
  </style><div id="line">${content}</div>`;
  const image = async () => colors(await page.screenshot(), size, size);
  await page.setContent(html(6, 'alpha beta gamma'));
  const narrow = await image();
  await page.evaluate(() => { document.getElementById('line').style.width = '11ch'; });
  const wide = await image();
  await page.evaluate(() => { document.getElementById('line').textContent = 'one two three'; });
  const replaced = await image();
  await page.setContent(html(6, '<span>alpha</span> beta gamma', true));
  const narrowRef = await image();
  await page.setContent(html(11, '<span>alpha beta</span> gamma', true));
  const wideRef = await image();
  await page.setContent(html(11, '<span>one two</span> three', true));
  const replacedRef = await image();
  const matched = [narrow.equals(narrowRef),wide.equals(wideRef),replaced.equals(replacedRef)];
  console.log('first line after reflow', JSON.stringify(matched));
  if (!real) assert.deepEqual(matched, [true,true,true]);

  // Compare rendered glyphs, not the DOM text or resolved color.
  const transformHTML = (first, transform) => `<!doctype html><style>
    body { margin: 8px; background: white; font: 24px/1.5 monospace; }
    ${transform ? 'div::first-line { text-transform: uppercase; }' : ''}
  </style><div>${first}<br>gamma delta</div>`;
  await page.setContent(transformHTML('alpha beta', true));
  const upper = await image();
  await page.setContent(transformHTML('ALPHA BETA', false));
  const upperRef = await image();
  await page.setContent(transformHTML('alpha beta', false));
  const lowerRef = await image();
  assert(!upperRef.equals(lowerRef), 'static uppercase and lowercase references differ');
  console.log('first line glyph transform', JSON.stringify({
    uppercase: upper.equals(upperRef), unchanged: upper.equals(lowerRef),
  }));
  assert(upper.equals(upperRef), 'only the first forced line paints uppercase');

  const widthScene = (content, extra = '') => `<!doctype html><style>
    body { margin: 8px; background: white; font: 28px/1.5 "Liberation Serif", serif; }
    ${extra}
  </style>${content}`;
  await page.setContent(widthScene('<span>iiii iiii</span><br><span>IIII IIII</span><br><span>IIII</span>'));
  const [normalWidth, uppercaseWidth, firstWordWidth] = await page.evaluate(() =>
    [...document.querySelectorAll('span')].map(e => e.getBoundingClientRect().width));
  const width = Math.ceil(Math.max(normalWidth, firstWordWidth) + 1);
  assert(width < uppercaseWidth, 'the chosen width fits lowercase text but not two uppercase words');
  const box = 'div { width: ' + width + 'px; }';
  await page.setContent(widthScene('<div>iiii iiii</div>', box + 'div::first-line { text-transform: uppercase; }'));
  const reflowed = await image();
  await page.setContent(widthScene('<div>IIII<br>iiii</div>', box));
  const brokenRef = await image();
  await page.setContent(widthScene('<div>iiii iiii</div>', box));
  const unbrokenRef = await image();
  assert(!brokenRef.equals(unbrokenRef), 'static wrap references differ');
  console.log('first line glyph reflow', JSON.stringify({
    width, normalWidth, uppercaseWidth, firstWordWidth,
    broke: reflowed.equals(brokenRef), unbroken: reflowed.equals(unbrokenRef),
  }));
  assert(reflowed.equals(brokenRef), 'uppercase advances determine the break without transforming the second line');

  const modes = [
    ['lowerOverride','div { text-transform: uppercase; } div::first-line { text-transform: lowercase; }',
      'ALPHA BETA<br>gamma delta','alpha beta<br>GAMMA DELTA'],
    ['nestedOverride','div::first-line { text-transform: uppercase; } span { text-transform: none; }',
      '<span>beta</span><br>gamma delta','<span>beta</span><br>gamma delta'],
    ['capitalize','div::first-line { text-transform: capitalize; }',
      'alpha beta<br>gamma delta','Alpha Beta<br>gamma delta'],
    ['firstLineJoined','div::first-line { text-transform: capitalize; }',
      'al<span>pha</span> beta<br>gamma','Al<span>pha</span> Beta<br>gamma'],
    ['firstLineSpace','div::first-line { text-transform: capitalize; }',
      'al <span>pha</span> beta<br>gamma','Al <span>Pha</span> Beta<br>gamma'],
    ['ordinaryJoined','div { text-transform: capitalize; }',
      'al<span>pha</span> beta<br>gamma','Al<span>pha</span> Beta<br>Gamma'],
  ];
  const compared = {};
  for (const [name,css,source,literal] of modes) {
    await page.setContent(widthScene('<div>' + source + '</div>', css));
    const actual = await image();
    const text = await page.evaluate(() => {
      const div = document.querySelector('div'), range = document.createRange();
      range.selectNodeContents(div);
      return [div.textContent, range.toString()];
    });
    const sourceText = source.replace(/<[^>]+>/g, '');
    assert.deepEqual(text, [sourceText,sourceText], 'painting leaves DOM and range text unchanged');
    await page.setContent(widthScene('<div>' + literal + '</div>'));
    const expected = await image();
    compared[name] = actual.equals(expected);
  }
  console.log('first line transform modes', JSON.stringify(compared));
  assert(compared.lowerOverride, 'a first-line lowercase rule overrides ordinary uppercase');
  assert(compared.capitalize, 'titlecase applies only to first-line word starts');
  assert(compared.firstLineJoined, 'a transparent inline edge does not split a first-line word');
  assert(compared.firstLineSpace, 'an actual space still begins a new first-line word');
  assert(compared.ordinaryJoined, 'ordinary titlecase also treats joined inline text as one word');
};

T.inspectorLiveCascadeComparison = async ({ page, context }) => {
  await page.setContent(`<!doctype html><style>.box { opacity: .8; } .box.hot { opacity: .4; }</style>
    <div id="probe" class="box">probe</div>`);
  const client = await context.newCDPSession(page);
  try {
    await client.send('DOM.enable');
    await client.send('CSS.enable');
    const {root} = await client.send('DOM.getDocument', {depth:-1});
    const {nodeId} = await client.send('DOM.querySelector', {nodeId:root.nodeId, selector:'#probe'});
    const values = [];
    const read = async () => {
      const {computedStyle} = await client.send('CSS.getComputedStyleForNode', {nodeId});
      values.push(computedStyle.find(prop => prop.name === 'opacity')?.value ?? null);
    };
    const seen = [];
    client.on('DOM.attributeModified', e => {
      if (e.nodeId === nodeId && e.name === 'class') seen.push(['set', e.value]);
    });
    client.on('DOM.attributeRemoved', e => {
      if (e.nodeId === nodeId && e.name === 'class') seen.push(['remove']);
    });
    await read();
    await page.evaluate(() => document.getElementById('probe').classList.add('hot'));
    await read();
    await page.evaluate(() => document.getElementById('probe').removeAttribute('class'));
    await read();
    console.log('inspector live cascade', JSON.stringify({values, seen}));
    assert.deepEqual(values, ['0.8','0.4','1']);
    assert.deepEqual(seen, [['set','box hot'],['remove']]);
  } finally { await client.detach(); }
};

T.inspectorSourceRanges = async ({page, context}) => {
  await page.setContent(`<!doctype html><style>
#probe {
  --payload: { a: 1; b: 2 };
  margin: 3px 4px;
  &:hover { opacity: .5; }
}
</style><div id="probe">probe</div>`);
  const client = await context.newCDPSession(page);
  try {
    await client.send('DOM.enable');
    await client.send('CSS.enable');
    const {root} = await client.send('DOM.getDocument', {depth:-1});
    const {nodeId} = await client.send('DOM.querySelector', {nodeId:root.nodeId, selector:'#probe'});
    const {matchedCSSRules} = await client.send('CSS.getMatchedStylesForNode', {nodeId});
    const rule = matchedCSSRules.map(m => m.rule).find(r => r.selectorList.text === '#probe');
    const {text} = await client.send('CSS.getStyleSheetText', {styleSheetId:rule.styleSheetId ?? rule.style.styleSheetId});
    const lineStarts = [0];
    for (let i=0; i<text.length; i++) if (text[i] === '\n') lineStarts.push(i+1);
    const authored = rule.style.cssProperties.filter(p => p.range).map(({name,range:r}) =>
      [name, text.slice(lineStarts[r.startLine]+r.startColumn,lineStarts[r.endLine]+r.endColumn).trim()]);
    const computed = await page.evaluate(() => {
      const s = getComputedStyle(document.getElementById('probe'));
      return [s.getPropertyValue('--payload').trim(), s.marginTop, s.marginRight];
    });
    const nested = await client.send('CSS.forcePseudoState', {nodeId, forcedPseudoClasses:['hover']})
      .then(() => client.send('CSS.getMatchedStylesForNode', {nodeId}))
      .then(r => r.matchedCSSRules.flatMap(m => m.rule.style.cssProperties
        .filter(p => p.name === 'opacity').map(p => [m.rule.selectorList.text,p.value])));
    console.log('inspector source ranges', JSON.stringify({authored,computed,nested}));
    assert.deepEqual(computed, ['{ a: 1; b: 2 }','3px','4px']);
    assert.deepEqual(authored, [['--payload','--payload: { a: 1; b: 2 };'],['margin','margin: 3px 4px;']]);
    assert.ok(nested.some(([selector,value]) => selector === '&:hover' && Number(value) === .5));
  } finally { await client.detach(); }
};

T.inspectorDomMutations = async ({ page, context }) => {
  await page.setContent(`<!doctype html>
    <div id="root"><p id="p1" data-a="1">hi</p></div>
    <div id="host"></div>
    <template id="tpl"><span class="in-tpl">tpl</span></template>
    <iframe id="ifr" srcdoc="<em id='inside'>frame</em>"></iframe>
    <style>#p1::before { content: "pre"; }</style>
    <script>
      const sr = host.attachShadow({ mode: 'closed' });
      sr.innerHTML = '<b id="secret-node">hidden</b>';
    </script>`);
  const c = await context.newCDPSession(page);
  const ev = { inserted: [], removed: [], count: [], attrMod: [], attrRem: [], charData: [], shadowPush: [] };
  c.on('DOM.childNodeInserted', e => ev.inserted.push(e));
  c.on('DOM.childNodeRemoved', e => ev.removed.push(e));
  c.on('DOM.childNodeCountUpdated', e => ev.count.push(e));
  c.on('DOM.attributeModified', e => ev.attrMod.push(e));
  c.on('DOM.attributeRemoved', e => ev.attrRem.push(e));
  c.on('DOM.characterDataModified', e => ev.charData.push(e));
  c.on('DOM.shadowRootPushed', e => ev.shadowPush.push(e));
  try {
    await c.send('DOM.enable');
    await c.send('Runtime.enable');
    const doc0 = await c.send('DOM.getDocument', { depth: 0, pierce: true });
    assert.equal(doc0.root.children, undefined);
    assert.ok(doc0.root.documentURL);
    const { root } = await c.send('DOM.getDocument', { depth: -1, pierce: true });
    const find = (n, id) => {
      if (!n) return null;
      if (n.attributes) for (let i = 0; i < n.attributes.length; i += 2) if (n.attributes[i] === 'id' && n.attributes[i + 1] === id) return n;
      for (const k of ['children', 'shadowRoots']) if (n[k]) for (const ch of n[k]) { const r = find(ch, id); if (r) return r; }
      for (const k of ['templateContent', 'contentDocument']) if (n[k]) { const r = find(n[k], id); if (r) return r; }
      return null;
    };
    const hostNode = find(root, 'host');
    const p1Node = find(root, 'p1');
    const tplNode = find(root, 'tpl');
    const ifrNode = find(root, 'ifr');
    assert.equal(hostNode.shadowRoots?.[0]?.shadowRootType, 'closed');
    assert.ok(find(hostNode.shadowRoots[0], 'secret-node'));
    assert.equal(tplNode.templateContent?.nodeName, '#document-fragment');
    assert.ok(ifrNode.contentDocument);
    const frameChild = find(ifrNode.contentDocument, 'inside');
    assert.ok(frameChild);
    const bound = [p1Node, frameChild, find(hostNode, 'secret-node')];
    const pushed = await c.send('DOM.pushNodesByBackendIdsToFrontend', {
      backendNodeIds:bound.map(n => n.backendNodeId),
    });
    assert.deepEqual(pushed.nodeIds, bound.map(n => n.nodeId));
    assert.ok(p1Node.pseudoElements?.some(x => x.pseudoType === 'before'));

    // describeNode with depth: 0 must not expand shadow root children.
    const desc0 = await c.send('DOM.describeNode', { nodeId: hostNode.nodeId, depth: 0, pierce: false });
    assert.equal(desc0.node.shadowRoots?.[0]?.children, undefined);

    // Flattened document with pierce includes closed shadow descendants.
    const flat = await c.send('DOM.getFlattenedDocument', { depth: -1, pierce: true });
    assert.ok(flat.nodes.some(n => n.attributes?.includes('secret-node')));

    // Search finds elements inside closed shadow roots.
    const srch = await c.send('DOM.performSearch', { query: '#secret-node' });
    assert.ok(srch.resultCount >= 1);
    const res = await c.send('DOM.getSearchResults', { searchId: srch.searchId, fromIndex: 0, toIndex: 1 });
    assert.equal(res.nodeIds.length, 1);
    await c.send('DOM.discardSearchResults', { searchId: srch.searchId });

    // Live mutation events for known nodes.
    await page.evaluate(() => {
      const r = document.getElementById('root');
      const p1 = document.getElementById('p1');
      p1.setAttribute('data-a', '2');
      p1.removeAttribute('data-a');
      p1.firstChild.data = 'bye';
      const s = document.createElement('span');
      s.id = 'added';
      r.appendChild(s);
      s.remove();
      const h2 = document.createElement('div');
      r.appendChild(h2);
      h2.attachShadow({ mode: 'open' });
    });
    const until = async fn => {
      for (let i = 0; i < 60 && !fn(); i++) await new Promise(r => setTimeout(r, 10));
      assert.ok(fn());
    };
    await until(() => ev.attrMod.some(e => e.name === 'data-a' && e.value === '2') &&
      ev.attrRem.some(e => e.name === 'data-a') &&
      ev.charData.some(e => e.characterData === 'bye') &&
      ev.inserted.some(e => e.node?.nodeName === 'SPAN') &&
      ev.removed.length >= 1 &&
      ev.shadowPush.some(e => e.root?.shadowRootType === 'open'));

    const insertion = ev.inserted.find(e => e.node.nodeName === 'SPAN');
    assert.ok(ev.removed.some(e => e.nodeId === insertion.node.nodeId && e.parentNodeId === insertion.parentNodeId));

    // Inspected node ($0) clears on navigation.
    const { root: r2 } = await c.send('DOM.getDocument', { depth: 1 });
    const { nodeId: p1Id } = await c.send('DOM.querySelector', { nodeId: r2.nodeId, selector: '#p1' });
    await c.send('DOM.setInspectedNode', { nodeId: p1Id });
    const beforeNav = await c.send('Runtime.evaluate', { expression: '$0?.id', includeCommandLineAPI: true, returnByValue: true });
    assert.equal(beforeNav.result.value, 'p1');
    await page.goto(base + '/');
    const afterNav = await c.send('Runtime.evaluate', { expression: '$0 === undefined', includeCommandLineAPI: true, returnByValue: true });
    assert.equal(afterNav.result.value, true);
  } finally { await c.detach(); }
};

T.inspectorCssFull = async ({ page, context }) => {
  const srv = createServer((req, res) => {
    if (req.url === '/imp.css') {
      res.writeHead(200, { 'content-type': 'text/css' });
      res.end('.box { letter-spacing: 2px; }');
    } else if (req.url === '/linked.css') {
      res.writeHead(200, { 'content-type': 'text/css' });
      res.end('@import "/imp.css";\n.box { opacity: 0.9; }');
    } else {
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end(`<!doctype html>
        <link rel="stylesheet" href="/linked.css">
        <style>
          @layer base, theme;
          @layer theme { .box { color: green; } }
          @layer base { #target.box { color: blue; } }
          .wrap { container-type: inline-size; width: 300px; }
          @container (min-width: 200px) { .box { font-size: 20px; } }
          @scope (.outer) to (.stop) { .box { padding: 4px; } }
          .parent { & .box { margin: 5px; } }
          .box::before { content: "x"; color: orange; }
          .box:hover { z-index: 9; }
        </style>
        <div class="outer parent wrap"><div id="target" class="box">text</div></div>
        <div id="shost"></div>
        <script>
          const cs = new CSSStyleSheet();
          cs.replaceSync('.box { border-width: 2px; }');
          document.adoptedStyleSheets = [cs];
          const sr = shost.attachShadow({ mode: 'open' });
          sr.innerHTML = '<style>:host { display: block; } .in { color: purple; }</style><span class="in">s</span>';
        </script>`);
    }
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${srv.address().port}/`;
  const c = await context.newCDPSession(page);
  const added = [], changed = [];
  c.on('CSS.styleSheetAdded', ({ header }) => added.push(header));
  c.on('CSS.styleSheetChanged', e => changed.push(e.styleSheetId));
  try {
    await c.send('DOM.enable');
    await c.send('CSS.enable');
    await page.goto(url);
    const { root } = await c.send('DOM.getDocument', { depth: -1, pierce: true });
    const find = (n, pred) => {
      if (!n) return null;
      if (pred(n)) return n;
      for (const k of ['children', 'shadowRoots']) if (n[k]) for (const ch of n[k]) { const r = find(ch, pred); if (r) return r; }
      return null;
    };
    const target = find(root, n => n.attributes?.includes('target'));
    const shadowSpan = find(root, n => n.nodeName === 'SPAN' && n.attributes?.includes('in'));
    const ms = await c.send('CSS.getMatchedStylesForNode', { nodeId: target.nodeId });

    // UA rules present before author rules.
    assert.ok(ms.matchedCSSRules.some(m => m.rule.origin === 'user-agent'));
    const firstAuth = ms.matchedCSSRules.findIndex(m => m.rule.origin === 'regular');
    assert.ok(firstAuth > 0);

    // Cascade order: @layer base (#target.box) comes BEFORE @layer theme (.box) despite higher specificity!
    const authored = ms.matchedCSSRules.filter(m => m.rule.origin === 'regular');
    const baseIdx = authored.findIndex(m => m.rule.selectorList.text === '#target.box');
    const themeIdx = authored.findIndex(m => m.rule.selectorList.text === '.box' && m.rule.style.cssProperties.some(p => p.name === 'color' && p.value === 'green'));
    assert.ok(baseIdx >= 0 && themeIdx >= 0 && baseIdx < themeIdx, `layer order: base=${baseIdx}, theme=${themeIdx}`);

    // Imported, linked, constructed, container, scope, nested, pseudo-element rules all matched.
    assert.ok(authored.some(m => m.rule.style.cssProperties.some(p => p.name === 'letter-spacing')));
    assert.ok(authored.some(m => m.rule.style.cssProperties.some(p => p.name === 'opacity')));
    assert.ok(authored.some(m => m.rule.style.cssProperties.some(p => p.name === 'border-width')));
    assert.ok(authored.some(m => m.rule.containerQueries?.length));
    assert.ok(authored.some(m => m.rule.scopes?.length));
    assert.ok(authored.some(m => m.rule.style.shorthandEntries?.some(s => s.name === 'padding')));
    assert.ok(authored.some(m => m.rule.style.shorthandEntries?.some(s => s.name === 'margin')));
    assert.ok(authored.every(m => m.rule.style.range && m.rule.selectorList.selectors[0].range));
    assert.ok(ms.pseudoElements?.some(p => p.pseudoType === 'before' && p.matches.length >= 1));

    // Shadow DOM styles matched on shadow descendant.
    const sms = await c.send('CSS.getMatchedStylesForNode', { nodeId: shadowSpan.nodeId });
    assert.ok(sms.matchedCSSRules.some(m => m.rule.origin === 'regular' && m.rule.selectorList.text === '.in'));

    const sources = [];
    for (const {rule} of authored) {
      const prop = rule.style.cssProperties.find(p => p.range && ['letter-spacing','opacity','border-width'].includes(p.name));
      if (!prop) continue;
      const {text} = await c.send('CSS.getStyleSheetText', {styleSheetId:rule.styleSheetId});
      const r = prop.range;
      const header = added.find(h => h.styleSheetId === rule.styleSheetId);
      sources.push([header?.isConstructed ? 'constructed' : header?.sourceURL ? new URL(header.sourceURL).pathname : null,
        r.startLine, r.startColumn, text.split('\n')[r.startLine].slice(r.startColumn,r.endColumn)]);
    }
    const shorthand = authored.find(m => m.rule.scopes?.length).rule.style;
    const sides = shorthand.cssProperties.filter(p => p.name.startsWith('padding-')).map(p => [p.name,p.value]);
    console.log('Inspector sheet order', JSON.stringify({sources,sides}));
    assert.deepEqual(sources, [
      ['/imp.css',0,7,'letter-spacing: 2px;'],
      ['/linked.css',1,7,'opacity: 0.9;'],
      ['constructed',0,7,'border-width: 2px;'],
    ]);
    assert.deepEqual(sides, ['top','right','bottom','left'].map(side => ['padding-' + side,'4px']));

    // Constructed sheet replaceSync updates getStyleSheetText.
    const constructedHeader = added.find(h => h.isConstructed);
    assert.ok(constructedHeader);
    await page.evaluate(() => document.adoptedStyleSheets[0].replaceSync('.box { border-width: 7px; }'));
    const updatedConstructed = await c.send('CSS.getStyleSheetText', { styleSheetId: constructedHeader.styleSheetId });
    assert.match(updatedConstructed.text, /7px/);

    const imported = authored.find(m => m.rule.style.cssProperties.some(p => p.name === 'letter-spacing')).rule;
    await c.send('CSS.setStyleTexts', { edits: [{styleSheetId:imported.styleSheetId,
      range:imported.style.range, text:' letter-spacing: 6px; '}] });
    const spacing = await page.evaluate(() => getComputedStyle(target).letterSpacing);
    const {text:edited} = await c.send('CSS.getStyleSheetText',{styleSheetId:imported.styleSheetId});
    assert.equal(spacing, '6px');
    assert.equal(edited, '.box { letter-spacing: 6px; }');

    // Live edits: setStyleTexts, addRule, createStyleSheet, forcePseudoState.
    const opacityRule = authored.find(m => m.rule.style.cssProperties.some(p => p.name === 'opacity')).rule;
    await c.send('CSS.setStyleTexts', { edits: [{ styleSheetId: opacityRule.styleSheetId, range: opacityRule.style.range, text: ' opacity: 0.25; ' }] });
    assert.equal(await page.evaluate(() => getComputedStyle(target).opacity), '0.25');

    const { frameTree } = await c.send('Page.getFrameTree');
    const { styleSheetId: inspId } = await c.send('CSS.createStyleSheet', { frameId: frameTree.frame.id });
    await c.send('CSS.addRule', { styleSheetId: inspId, ruleText: '#target { tab-size: 12; }', location: { startLine: 0, startColumn: 0, endLine: 0, endColumn: 0 } });
    assert.equal(await page.evaluate(() => getComputedStyle(target).tabSize), '12');

    await c.send('CSS.forcePseudoState', { nodeId: target.nodeId, forcedPseudoClasses: ['hover'] });
    assert.equal(await page.evaluate(() => getComputedStyle(target).zIndex), '9');
    await c.send('CSS.forcePseudoState', { nodeId: target.nodeId, forcedPseudoClasses: [] });
    assert.equal(await page.evaluate(() => getComputedStyle(target).zIndex), 'auto');

    await page.evaluate(() => {
      document.adoptedStyleSheets = [4,5].map(value => {
        const sheet = new CSSStyleSheet();
        sheet.replaceSync('.box { word-spacing: ' + value + 'px; }');
        return sheet;
      });
    });
    const order = async () => {
      const result = await c.send('CSS.getMatchedStylesForNode',{nodeId:target.nodeId});
      const rules = result.matchedCSSRules.flatMap(({rule}) => rule.style.cssProperties
        .filter(p => p.range && p.name === 'word-spacing').map(p => p.value));
      return [rules, await page.evaluate(() => getComputedStyle(target).wordSpacing)];
    };
    const before = await order();
    await page.evaluate(() => { document.adoptedStyleSheets = [...document.adoptedStyleSheets].reverse(); });
    const after = await order();
    console.log('Inspector adopted order', JSON.stringify({before,after}));
    assert.deepEqual(before, [['4px','5px'],'5px']);
    assert.deepEqual(after, [['5px','4px'],'4px']);
  } finally {
    await c.detach();
    srv.close();
  }
};

T.inspectorGeometryAndOverlay = async ({ page, context }) => {
  await page.setViewportSize({ width: 320, height: 240 });
  await page.setContent(`<!doctype html>
    <style>
      body { margin: 0; background: #ffffff; }
      #rot {
        position: absolute; left: 100px; top: 80px; width: 100px; height: 40px;
        transform: rotate(45deg); background: #eeeeee;
      }
      #rot.big { width: 120px; }
    </style>
    <div id="rot"></div>`);
  const c = await context.newCDPSession(page);
  try {
    await c.send('DOM.enable');
    await c.send('CSS.enable');
    await c.send('Overlay.enable');
    const { root } = await c.send('DOM.getDocument', { depth: -1 });
    const { nodeId } = await c.send('DOM.querySelector', { nodeId: root.nodeId, selector: '#rot' });
    const { model } = await c.send('DOM.getBoxModel', { nodeId });
    const { quads } = await c.send('DOM.getContentQuads', { nodeId });
    assert.equal(model.width, 100);
    assert.equal(model.height, 40);
    // Transformed quad is rotated: corner 0 and corner 1 must NOT share y!
    const q = model.border;
    assert.ok(Math.abs(q[1] - q[3]) > 20, `expected rotated border quad, got ${JSON.stringify(q)}`);
    assert.ok(Math.abs(quads[0][1] - quads[0][3]) > 20, `expected rotated content quad, got ${JSON.stringify(quads[0])}`);

    if (!real) {
      const capture = async mark => {
        const { data } = await c.send('Page.captureScreenshot', { format: 'png', includeOverlay: mark });
        return colors(Buffer.from(data, 'base64'), 320, 240);
      };
      const clean = await capture(false);
      await c.send('Overlay.highlightNode', { nodeId, highlightConfig: { contentColor: { r: 255, g: 0, b: 0, a: 0.5 } } });
      const withOverlay = await capture(true);
      const px = (buf, x, y) => buf.readUIntBE(3 * (y * 320 + x), 3);
      // Center of rotated element (150, 100) MUST be highlighted; top-left of AABB (105, 55) is outside rotated quad and stays white!
      assert.notEqual(px(withOverlay, 150, 100), px(clean, 150, 100));
      assert.equal(px(withOverlay, 105, 55), 0xffffff);
      // Subsequent ordinary screenshot must NOT leak overlay pixels!
      assert.ok(clean.equals(await capture(false)));
      await c.send('Overlay.hideHighlight');
    }

    // Track computed style updates across class change.
    const updates = [];
    c.on('CSS.computedStyleUpdated', e => updates.push(e.nodeId));
    await c.send('CSS.trackComputedStyleUpdatesForNode', { nodeId });
    await page.evaluate(() => document.getElementById('rot').classList.add('big'));
    for (let i = 0; i < 40 && !updates.length; i++) await new Promise(r => setTimeout(r, 15));
    assert.ok(updates.includes(nodeId));
  } finally { await c.detach(); }
};

T.isolatedWorlds = async ({ page, context }) => {
  await page.setContent('<div id="box">hi</div>');
  const c = await context.newCDPSession(page);
  try {
    await c.send('Page.enable');
    await c.send('Runtime.enable');
    const { frameTree } = await c.send('Page.getFrameTree');
    const frameId = frameTree.frame.id;
    const { executionContextId: alpha } = await c.send('Page.createIsolatedWorld', { frameId, worldName: 'alpha' });
    const { executionContextId: beta } = await c.send('Page.createIsolatedWorld', { frameId, worldName: 'beta' });
    assert.notEqual(alpha, beta);
    const ev = async (expression, contextId) => {
      const r = await c.send('Runtime.evaluate', { expression, ...(contextId ? { contextId } : {}), returnByValue: true });
      assert.ok(!r.exceptionDetails, r.exceptionDetails?.exception?.description);
      return r.result.value;
    };
    // Global lexical (let/const), global properties, and DOM expandos must stay isolated across main, alpha, and beta.
    await ev('let secret = "main"; const tag = "M"; window.shared = "main-w"; document.getElementById("box")._k = "main-exp";');
    await ev('let secret = "alpha"; const tag = "A"; window.shared = "alpha-w"; document.getElementById("box")._k = "alpha-exp";', alpha);
    await ev('let secret = "beta"; const tag = "B"; window.shared = "beta-w"; document.getElementById("box")._k = "beta-exp";', beta);
    assert.deepEqual(await ev('[secret, tag, window.shared, document.getElementById("box")._k]'), ['main', 'M', 'main-w', 'main-exp']);
    assert.deepEqual(await ev('[secret, tag, window.shared, document.getElementById("box")._k]', alpha), ['alpha', 'A', 'alpha-w', 'alpha-exp']);
    assert.deepEqual(await ev('[secret, tag, window.shared, document.getElementById("box")._k]', beta), ['beta', 'B', 'beta-w', 'beta-exp']);

    // Per-world bindings must not overwrite each other.
    const calls = [];
    c.on('Runtime.bindingCalled', e => calls.push([e.name, e.payload, e.executionContextId]));
    await c.send('Runtime.addBinding', { name: 'report', executionContextName: 'alpha' });
    await c.send('Runtime.addBinding', { name: 'report', executionContextName: 'beta' });
    await ev('report("from-alpha")', alpha);
    await ev('report("from-beta")', beta);
    assert.equal(await ev('typeof report'), 'undefined');
    assert.deepEqual(calls, [['report', 'from-alpha', alpha], ['report', 'from-beta', beta]]);

    // Per-world init scripts run only in their named world after navigation.
    await c.send('Page.addScriptToEvaluateOnNewDocument', { source: 'window.initTag = "A-init";', worldName: 'alpha' });
    await c.send('Page.addScriptToEvaluateOnNewDocument', { source: 'window.initTag = "B-init";', worldName: 'beta' });
    await page.goto(base + '/app');
    const { frameTree: ft2 } = await c.send('Page.getFrameTree');
    const { executionContextId: alpha2 } = await c.send('Page.createIsolatedWorld', { frameId: ft2.frame.id, worldName: 'alpha' });
    const { executionContextId: beta2 } = await c.send('Page.createIsolatedWorld', { frameId: ft2.frame.id, worldName: 'beta' });
    assert.equal(await ev('typeof window.initTag'), 'undefined');
    assert.equal(await ev('window.initTag', alpha2), 'A-init');
    assert.equal(await ev('window.initTag', beta2), 'B-init');
  } finally { await c.detach(); }
};

T.debuggerBreakpointsAndStepping = async ({ page, context }) => {
  const dbg = await context.newCDPSession(page);
  const runner = await context.newCDPSession(page);
  try {
    await dbg.send('Debugger.enable');
    const vendorSrc = 'function vendorWrap(fn) {\n  return fn();\n}\n//# sourceURL=vendor-lib.js';
    const appSrc = [
      'function helper(x) {',
      '  let y = x + 1;',
      '  return y * 2;',
      '}',
      'function runLoop() {',
      '  let sum = 0;',
      '  for (let i = 0; i < 5; i++) {',
      '    sum += i;',
      '  }',
      '  let v = vendorWrap(() => helper(sum));',
      '  return v;',
      '}',
      '//# sourceURL=step-test.js',
    ].join('\n');
    const parsed = new Map();
    const waitScript = url => new Promise(resolve => {
      if (parsed.has(url)) return resolve(parsed.get(url));
      const onP = e => { if (e.url) parsed.set(e.url, e); if (e.url === url) { dbg.off('Debugger.scriptParsed', onP); resolve(e); } };
      dbg.on('Debugger.scriptParsed', onP);
    });
    const vendorP = waitScript('vendor-lib.js');
    const appP = waitScript('step-test.js');
    await runner.send('Runtime.evaluate', { expression: vendorSrc });
    await runner.send('Runtime.evaluate', { expression: appSrc });
    const vendorScript = await vendorP;
    const appScript = await appP;
    assert.ok(appScript, 'step-test.js not reported via scriptParsed');

    // getPossibleBreakpoints returns executable locations.
    const possible = await dbg.send('Debugger.getPossibleBreakpoints', {
      start: { scriptId: appScript.scriptId, lineNumber: 0, columnNumber: 0 },
      end: { scriptId: appScript.scriptId, lineNumber: 12, columnNumber: 0 },
    });
    assert.ok(possible.locations.length >= 4);

    // Conditional breakpoint inside loop stops only when i === 3.
    const condBp = await dbg.send('Debugger.setBreakpointByUrl', {
      url: 'step-test.js', lineNumber: 7, condition: 'i === 3',
    });
    assert.ok(condBp.locations.length >= 1);
    const waitPause = () => new Promise(r => dbg.once('Debugger.paused', r));
    let pauseP = waitPause();
    let evalP = runner.send('Runtime.evaluate', { expression: 'runLoop()', returnByValue: true });
    let ev = await pauseP;
    assert.ok(ev.hitBreakpoints.includes(condBp.breakpointId));
    assert.equal(ev.callFrames[0].location.lineNumber, 7);
    const iVal = await dbg.send('Debugger.evaluateOnCallFrame', { callFrameId: ev.callFrames[0].callFrameId, expression: 'i', returnByValue: true });
    assert.equal(iVal.result.value, 3);

    // Remove conditional breakpoint and step over to line 9, then stepInto skipping blackboxed vendor-lib.js!
    await dbg.send('Debugger.removeBreakpoint', { breakpointId: condBp.breakpointId });
    await dbg.send('Debugger.setBlackboxPatterns', { patterns: ['vendor-lib\\.js$'], skipAnonymous: true });
    const line9Bp = await dbg.send('Debugger.setBreakpoint', { location: { scriptId: appScript.scriptId, lineNumber: 9, columnNumber: 0 } });
    pauseP = waitPause();
    await dbg.send('Debugger.resume');
    ev = await pauseP;
    assert.equal(ev.callFrames[0].location.lineNumber, 9);
    await dbg.send('Debugger.removeBreakpoint', { breakpointId: line9Bp.breakpointId });

    // stepInto on vendorWrap(() => helper(sum)) skips vendor-lib.js and enters helper or callback in step-test.js.
    for (let s = 0; s < 6; s++) {
      if (ev.callFrames[0].functionName === 'helper') break;
      pauseP = waitPause();
      await dbg.send('Debugger.stepInto');
      ev = await pauseP;
      assert.notEqual(ev.callFrames[0].url, 'vendor-lib.js');
      assert.notEqual(ev.callFrames[0].location.scriptId, vendorScript.scriptId);
    }
    assert.equal(ev.callFrames[0].functionName, 'helper');
    // stepOut leaves helper back to runLoop/arrow.
    pauseP = waitPause();
    await dbg.send('Debugger.stepOut');
    ev = await pauseP;
    assert.notEqual(ev.callFrames[0].functionName, 'helper');
    await dbg.send('Debugger.resume');
    assert.equal((await evalP).result.value, 22);

    // Debugger.pause stops at the next script statement (clear skipAnonymous first).
    await dbg.send('Debugger.setBlackboxPatterns', { patterns: [], skipAnonymous: false });
    await dbg.send('Debugger.pause');
    pauseP = waitPause();
    const p2 = runner.send('Runtime.evaluate', { expression: 'let q = 99; q + 1;', returnByValue: true });
    ev = await pauseP;
    assert.ok(ev.callFrames.length >= 1);
    await dbg.send('Debugger.resume');
    assert.equal((await p2).result.value, 100);
  } finally {
    await dbg.detach().catch(() => {});
    await runner.detach().catch(() => {});
  }
};

// Two sibling functions share binding names and slots. Each call to
// makePair must still get an independent environment in the debugger.
T.debuggerSiblingClosures = async ({page,context}) => {
  const dbg = await context.newCDPSession(page);
  try {
    await dbg.send('Debugger.enable');
    await page.evaluate(() => {
      function makePair(value) {
        return [function read() { debugger; return value; },
                function double() { debugger; return value*2; }];
      }
      window.pairs = [makePair(5),makePair(11)];
    });
    for (const [pair,fn,expected] of [[0,0,5],[1,1,11],[0,1,7],[1,0,11]]) {
      const pause = new Promise(resolve => dbg.once('Debugger.paused',resolve));
      const result = page.evaluate(([i,j])=>window.pairs[i][j](),[pair,fn]);
      const {callFrames:[frame]} = await pause;
      const scopeNumber = frame.scopeChain.findIndex(s=>s.type==='closure');
      try {
        assert.ok(scopeNumber >= 0);
        const {result:props} = await dbg.send('Runtime.getProperties',{
          objectId:frame.scopeChain[scopeNumber].object.objectId,ownProperties:true
        });
        assert.equal(props.find(p=>p.name==='value')?.value?.value,expected);
        if (!pair && !fn) await dbg.send('Debugger.setVariableValue',{
          callFrameId:frame.callFrameId,scopeNumber,variableName:'value',newValue:{value:7}
        });
      } finally { await dbg.send('Debugger.resume'); }
      assert.equal(await result,(pair ? 11 : 7)*(fn ? 2 : 1));
    }
  } finally { await dbg.detach(); }
};

T.debuggerScopesAndEval = async ({ page, context }) => {
  const dbg = await context.newCDPSession(page);
  const dbg2 = await context.newCDPSession(page);
  const runner = await context.newCDPSession(page);
  try {
    await dbg.send('Debugger.enable');
    const code = [
      'let topLet = 5;',
      'function outer(a) {',
      '  let captured = 10;',
      '  function inner(b) {',
      '    let localVar = a + b;',
      '    {',
      '      let blockVar = 3;',
      '      debugger;',
      '      return localVar + captured + blockVar + topLet + this.extra;',
      '    }',
      '  }',
      '  return inner.call({ extra: 1 }, 4);',
      '}',
      'outer(2);',
      '//# sourceURL=scopes.js',
    ].join('\n');
    const waitPause = c => new Promise(r => c.once('Debugger.paused', r));
    const p1 = waitPause(dbg);
    const evalP = runner.send('Runtime.evaluate', { expression: code, returnByValue: true });
    const ev = await p1;
    const top = ev.callFrames[0];
    assert.equal(top.functionName, 'inner');
    assert.ok(top.this.objectId, 'expected remote objectId for this');
    const scopes = top.scopeChain;
    const blockIdx = scopes.findIndex(s => s.type === 'block');
    const localIdx = scopes.findIndex(s => s.type === 'local');
    const closureIdx = scopes.findIndex(s => s.type === 'closure');
    assert.ok(blockIdx >= 0 && localIdx >= 0 && closureIdx >= 0, `unexpected scopes: ${scopes.map(s => s.type)}`);

    const propsOf = async objId => {
      const { result } = await dbg.send('Runtime.getProperties', { objectId: objId });
      return Object.fromEntries(result.map(p => [p.name, p.value?.value]));
    };
    assert.equal((await propsOf(scopes[blockIdx].object.objectId)).blockVar, 3);
    assert.equal((await propsOf(scopes[localIdx].object.objectId)).localVar, 6);
    assert.equal((await propsOf(scopes[closureIdx].object.objectId)).captured, 10);
    assert.equal((await propsOf(top.this.objectId)).extra, 1);

    // evaluateOnCallFrame on top frame and caller frame.
    const rTop = await dbg.send('Debugger.evaluateOnCallFrame', {
      callFrameId: top.callFrameId, expression: 'localVar + captured + blockVar + this.extra', returnByValue: true,
    });
    assert.equal(rTop.result.value, 20);
    const caller = ev.callFrames.find(f => f.functionName === 'outer');
    assert.ok(caller);
    const rCaller = await dbg.send('Debugger.evaluateOnCallFrame', {
      callFrameId: caller.callFrameId, expression: 'a + captured', returnByValue: true,
    });
    assert.equal(rCaller.result.value, 12);

    // setVariableValue mutates live local & closure variables!
    await dbg.send('Debugger.setVariableValue', {
      callFrameId: top.callFrameId, scopeNumber: localIdx, variableName: 'localVar', newValue: { value: 100 },
    });
    await dbg.send('Debugger.setVariableValue', {
      callFrameId: top.callFrameId, scopeNumber: closureIdx, variableName: 'captured', newValue: { value: 20 },
    });

    // Late second client enabling Debugger while paused joins and holds pause when first detaches.
    const latePause = waitPause(dbg2);
    await dbg2.send('Debugger.enable');
    if (!real) {
      const ev2 = await latePause;
      assert.equal(ev2.callFrames[0].functionName, 'inner');
      await dbg.detach();
      await dbg2.send('Debugger.resume');
    } else {
      await dbg.send('Debugger.resume');
      await dbg.detach();
    }
    // 100 (localVar) + 20 (captured) + 3 (blockVar) + 5 (topLet) + 1 (this.extra) = 129
    assert.equal((await evalP).result.value, 129);

    // Explicit Promise.reject pauses under uncaught exception pause mode.
    await dbg2.send('Debugger.setPauseOnExceptions', { state: 'uncaught' });
    const rejPause = waitPause(dbg2);
    const rejEval = runner.send('Runtime.evaluate', { expression: 'Promise.reject(new Error("explicit-rej")); 0' });
    const rejEv = await rejPause;
    assert.equal(rejEv.reason, 'promiseRejection');
    assert.match(rejEv.data.description, /explicit-rej/);
    await dbg2.send('Debugger.resume');
    await rejEval;
    await dbg2.send('Debugger.setPauseOnExceptions', { state: 'none' });
  } finally {
    await dbg.detach().catch(() => {});
    await dbg2.detach().catch(() => {});
    await runner.detach().catch(() => {});
  }
};

T.debuggerSourcesAndAsyncStacks = async ({ page, context }) => {
  await page.goto(base + '/app');
  const c = await context.newCDPSession(page);
  try {
    await c.send('Runtime.enable');
    await c.send('Debugger.enable');
    await c.send('Runtime.setAsyncCallStackDepth', { maxDepth: 8 });
    const parsed = [], failed = [], logs = [];
    c.on('Debugger.scriptParsed', e => parsed.push(e));
    c.on('Debugger.scriptFailedToParse', e => failed.push(e));
    c.on('Runtime.consoleAPICalled', e => logs.push(e));

    // scriptFailedToParse on syntax error.
    await c.send('Runtime.evaluate', { expression: 'const = ;\n//# sourceURL=bad-syntax.js' });
    assert.ok(failed.some(e => e.url === 'bad-syntax.js'), 'expected scriptFailedToParse for bad-syntax.js');
    assert.ok(!parsed.some(e => e.url === 'bad-syntax.js'));

    // Dynamic eval with sourceURL emits scriptParsed and populates real scriptId in console stackTrace.
    await c.send('Runtime.evaluate', { expression: 'eval("function dynTrace(){ console.trace(\'from-dyn\'); } dynTrace();\\n//# sourceURL=dyn-eval.js")' });
    const dynScript = parsed.find(e => e.url === 'dyn-eval.js');
    assert.ok(dynScript, 'expected scriptParsed for dynamic eval');
    assert.match((await c.send('Debugger.getScriptSource', { scriptId: dynScript.scriptId })).scriptSource, /dynTrace/);
    const dynLog = logs.find(e => e.type === 'trace' && e.args[0]?.value === 'from-dyn');
    assert.ok(dynLog);
    assert.equal(dynLog.stackTrace.callFrames[0].scriptId, dynScript.scriptId);

    // Async stack across async/await, queueMicrotask, fetch, and postMessage + Debugger.paused.asyncStackTrace.
    const asyncSrc = [
      'async function leafAsync() {',
      '  await Promise.resolve();',
      '  console.trace("await-chain");',
      '  debugger;',
      '}',
      'async function midAsync() {',
      '  await Promise.resolve();',
      '  await leafAsync();',
      '}',
      'function startFetchChain() {',
      '  fetch("/app").then(() => queueMicrotask(() => window.postMessage("go", "*")));',
      '}',
      'window.addEventListener("message", () => { midAsync(); });',
      'startFetchChain();',
      '//# sourceURL=async-chain.js',
    ].join('\n');
    const pauseP = new Promise(r => c.once('Debugger.paused', r));
    await c.send('Runtime.evaluate', { expression: asyncSrc });
    const pausedEv = await pauseP;
    const chainNames = [];
    for (let st = pausedEv.asyncStackTrace; st; st = st.parent) {
      chainNames.push(st.description);
      for (const f of st.callFrames) if (f.functionName) chainNames.push(f.functionName);
    }
    assert.ok(pausedEv.asyncStackTrace, 'expected asyncStackTrace on Debugger.paused');
    assert.ok(chainNames.includes('midAsync'), `missing midAsync in asyncStackTrace: ${JSON.stringify(chainNames)}`);
    await c.send('Debugger.resume');

    const traceLog = logs.find(e => e.type === 'trace' && e.args[0]?.value === 'await-chain');
    assert.ok(traceLog?.stackTrace?.parent, 'expected async parent stack on console.trace');
    const traceAll = [];
    for (let st = traceLog.stackTrace; st; st = st.parent) {
      if (st.description) traceAll.push(st.description);
      for (const f of st.callFrames) if (f.functionName) traceAll.push(f.functionName);
    }
    assert.ok(traceAll.includes('midAsync') && traceAll.includes('postMessage'),
      `expected async await+postMessage stack, got ${JSON.stringify(traceAll)}`);
    if (!real) assert.ok(traceAll.includes('startFetchChain'),
      `expected Goose fetch->microtask->postMessage->await stack, got ${JSON.stringify(traceAll)}`);
  } finally { await c.detach(); }
};

T.messageEventPorts = async ({page}) => {
  await page.goto(base + '/two');
  assert.deepEqual(await page.evaluate(async () => {
    const channel = new MessageChannel();
    const input = [channel.port1];
    const ev = new MessageEvent('before', {data: 7, origin: '\uD800', ports: input});
    input.length = 0;
    const valid = ev.ports.length === 1 && ev.ports[0] === channel.port1 &&
      ev.ports === ev.ports && Object.isFrozen(ev.ports) && ev.origin === '\uFFFD';
    const rejects = fn => { try { fn(); } catch (e) { return e instanceof TypeError; } return false; };
    const bad = [null, '', [{}], [Object.create(MessagePort.prototype)]]
      .every(ports => rejects(() => new MessageEvent('bad', {ports})));
    const atomic = rejects(() => ev.initMessageEvent('bad', true, true, 9, '', '', null, [{}])) &&
      ev.type === 'before' && !ev.bubbles && ev.data === 7 && ev.ports[0] === channel.port1;
    const old = ev.ports;
    ev.initMessageEvent('after', true, false, 8, '', '', null, old);
    const reinit = ev.type === 'after' && ev.bubbles && ev.data === 8 &&
      ev.ports !== old && ev.ports[0] === channel.port1;
    const payload = await new Promise(resolve => {
      channel.port1.onmessage = event => resolve(event.data);
      channel.port2.postMessage('ok');
    });
    channel.port1.close(); channel.port2.close();
    return [valid, bad, atomic, reinit, payload];
  }), [true, true, true, true, 'ok']);
};


T.xmlGeneratedPrefixes = async ({page}) => {
  await page.goto(base + '/two');
  assert.deepEqual(await page.evaluate(() => {
    const parser = new DOMParser(), serializer = new XMLSerializer();
    const xmlns = 'http://www.w3.org/2000/xmlns/';
    function check(markup, add) {
      const doc = parser.parseFromString(markup, 'application/xml');
      add(doc, doc.documentElement);
      const output = serializer.serializeToString(doc);
      const copy = parser.parseFromString(output, 'application/xml');
      const root = copy.documentElement;
      return [root.localName, root.lookupNamespaceURI('ns1'),
        (root.firstElementChild || root).getAttributeNS('urn:new', 'val')];
    }
    const local = check('<root xmlns:ns1="urn:old"/>', (doc, root) =>
      root.setAttributeNS('urn:new', 'ns1:val', 'local'));
    const inherited = check('<root xmlns:ns1="urn:old"><child/></root>', (doc, root) =>
      root.firstElementChild.setAttributeNS('urn:new', 'ns1:val', 'inherited'));
    const doc = parser.parseFromString('<root/>', 'application/xml');
    const child = doc.createElementNS('urn:new', 'p:item');
    child.setAttributeNS(xmlns, 'xmlns:p', 'urn:other');
    child.setAttributeNS(xmlns, 'xmlns:ns1', 'urn:old');
    doc.documentElement.append(child);
    const copy = parser.parseFromString(serializer.serializeToString(doc), 'application/xml');
    const item = copy.documentElement.firstElementChild;
    const scoped = parser.parseFromString('<root xmlns:q="urn:old"><child xmlns:q="urn:new"/><sibling/></root>', 'application/xml');
    scoped.documentElement.firstElementChild.setAttributeNS('urn:old', 'q:val', 'child');
    scoped.documentElement.lastElementChild.setAttributeNS('urn:old', 'q:val', 'sibling');
    const roundtrip = parser.parseFromString(serializer.serializeToString(scoped), 'application/xml').documentElement;
    const shadowed = [roundtrip.firstElementChild.getAttributeNS('urn:old', 'val'),
      roundtrip.firstElementChild.lookupNamespaceURI('q'), roundtrip.lastElementChild.getAttributeNS('urn:old', 'val'),
      roundtrip.lastElementChild.lookupNamespaceURI('q')];
    return [local, inherited, [item?.localName, item?.namespaceURI, item?.lookupNamespaceURI('ns1')], shadowed];
  }), [['root', 'urn:old', 'local'], ['root', 'urn:old', 'inherited'], ['item', 'urn:new', 'urn:old'],
    ['child', 'urn:new', 'sibling', 'urn:old']]);
};

T.scrollEndReentrant = async ({page}) => {
  await page.goto(base + '/tall');
  const actual = await page.evaluate(async () => {
    const box = document.querySelector('#s');
    const run = (scroller, target) => new Promise(resolve => {
      const events = [];
      let moved = false;
      const scroll = e => {
        events.push(['scroll', scroller.scrollTop, e.target === target, e.bubbles]);
        if (!moved) { moved = true; scroller.scrollTop = 40; }
      };
      const end = e => {
        events.push(['scrollend', scroller.scrollTop, e.target === target, e.bubbles]);
        if (events.filter(x => x[0] === 'scrollend').length !== 1) return;
        setTimeout(() => {
          target.removeEventListener('scroll', scroll);
          target.removeEventListener('scrollend', end);
          resolve(events);
        }, 60);
      };
      target.addEventListener('scroll', scroll);
      target.addEventListener('scrollend', end);
      scroller.scrollTop = 20;
    });
    return [await run(box, box), await run(document.scrollingElement, document)];
  });
  const expected = bubbles => [
    ['scroll', 20, true, bubbles], ['scroll', 40, true, bubbles], ['scrollend', 40, true, bubbles],
  ];
  assert.deepEqual(actual, [expected(false), expected(true)]);
};

T.scrollEndInLocalFrame = async ({page}) => {
  await page.goto(base + '/two');
  const actual = await page.evaluate(async () => {
    const frame = document.createElement('iframe');
    frame.style.cssText = 'width:300px;height:220px';
    const loaded = new Promise((resolve, reject) => {
      frame.onload = resolve;
      frame.onerror = reject;
    });
    frame.srcdoc = '<!doctype html><body style="height:1000px"><div id="box" style="height:100px;overflow:auto"><div style="height:400px"></div></div>';
    document.body.append(frame);
    await loaded;
    const doc = frame.contentDocument, box = doc.querySelector('#box');
    const events = [];
    document.addEventListener('scrollend', () => events.push(['outer']));
    doc.addEventListener('scrollend', e => events.push(['document', e.target === doc, doc.scrollingElement.scrollTop]));
    box.addEventListener('scrollend', e => events.push(['element', e.target === box, box.scrollTop]));
    const move = (scroller, target, offset) => new Promise(resolve => {
      const timer = setTimeout(() => resolve(false), 2000);
      target.addEventListener('scrollend', () => { clearTimeout(timer); resolve(true); }, {once: true});
      scroller.scrollTop = offset;
    });
    const movedBox = await move(box, box, 24);
    const movedViewport = await move(doc.scrollingElement, doc, 48);
    return { events, movedBox, movedViewport };
  });
  assert.deepEqual(actual, {
    events: [['element', true, 24], ['document', true, 48]], movedBox: true, movedViewport: true,
  });
};

T.scrollEndWheelInExternalFrame = async ({page}) => {
  await page.goto(base + '/wheel-frame-parent');
  await page.frameLocator('iframe').locator('#box').waitFor();
  await page.evaluate(() => {
    const doc = document.querySelector('iframe').contentDocument;
    const box = doc.querySelector('#box');
    window.scrollLog = [];
    box.addEventListener('scrollend', e => scrollLog.push(['element', e.target === box, box.scrollTop]));
    doc.addEventListener('scrollend', e => scrollLog.push(['frame', e.target === doc, doc.scrollingElement.scrollTop]));
    document.addEventListener('scrollend', () => scrollLog.push(['outer']));
  });
  await page.mouse.move(30, 30);
  await page.mouse.wheel(0, 40);
  await page.waitForFunction(() => window.scrollLog.length > 0, null, {timeout: 3000});
  await page.mouse.move(220, 30);
  await page.mouse.wheel(0, 60);
  await page.waitForFunction(() => window.scrollLog.length > 1, null, {timeout: 3000});
  assert.deepEqual(await page.evaluate(() => [window.scrollLog, window.scrollY]),
    [[['element', true, 40], ['frame', true, 60]], 0]);
};

T.textareaReplacementNewlines = async ({page}) => {
  await page.goto(base + '/two');
  assert.deepEqual(await page.evaluate(() => {
    const field = document.createElement('textarea');
    document.body.append(field);
    field.value = 'abc';
    field.setRangeText('X\r\nY\rZ', 1, 2, 'select');
    const before = [field.value, field.selectionStart, field.selectionEnd,
      field.value.slice(field.selectionStart, field.selectionEnd)];
    field.setRangeText('q\rz');
    return [before, field.value];
  }), [['aX\nY\nZc', 1, 6, 'X\nY\nZ'], 'aq\nzc']);
};

T.selectionDecorationMoves = async ({page}) => {
  const size = 240;
  await page.setViewportSize({width: size, height: size});
  await page.goto(base + '/two');
  await page.evaluate(() => {
    document.body.style.cssText = 'background:white;color:black;margin:0';
    document.body.innerHTML = '<style>div{height:60px;font:24px/2 serif;will-change:transform}' +
      'div + div{margin-top:30px}' +
      '::selection{background:yellow;text-decoration:underline overline wavy red;text-decoration-thickness:4px}</style>' +
      '<div id="top">Select this text</div><div id="bottom">Select this text</div>';
    window.selectLine = id => {
      const selection = getSelection(), range = document.createRange();
      range.selectNodeContents(document.getElementById(id));
      selection.removeAllRanges();
      selection.addRange(range);
    };
    selectLine('top');
  });
  const ink = async () => {
    const png = colors(await page.screenshot(), size, size);
    const red = [0,0], yellow = [0,0];
    for (let i = 0; i < png.length; i += 3) {
      const [r,g,b] = [png[i],png[i+1],png[i+2]];
      // Split the space between the boxes: their overlines can extend
      // beyond the top edge of the box they belong to.
      const band = Math.floor(i / 3 / size) < 75 ? 0 : 1;
      if (r > 200 && g < 95 && b < 95) red[band]++;
      if (r > 200 && g > 200 && b < 30) yellow[band]++;
    }
    return {red, yellow};
  };
  const top = await ink();
  await page.evaluate(() => selectLine('bottom'));
  const bottom = await ink();
  const moved = colors(await page.screenshot(), size, size);
  console.log('selection decoration bands', JSON.stringify({top, bottom}));
  assert(top.red[0] > 30 && top.red[1] === 0 && top.yellow[0] > 50 && top.yellow[1] === 0);
  assert(bottom.red[1] > 30 && bottom.red[0] === 0 && bottom.yellow[1] > 50 && bottom.yellow[0] === 0);
  await page.evaluate(() => getSelection().removeAllRanges());
  assert.deepEqual(await ink(), {red:[0,0], yellow:[0,0]});
  await page.evaluate(() => selectLine('bottom'));
  assert(moved.equals(colors(await page.screenshot(), size, size)),
    'the same bottom selection paints identically without a preceding selection');

};

T.decorationInsetBoxEdges = async ({page}) => {
  const size = 240;
  await page.setViewportSize({width: size, height: size});
  await page.setContent(`<!doctype html><style>
    body { margin: 20px; background: white; }
    #line { font: 24px/2 monospace; color: transparent; }
    #decor { margin-inline: 5px 13px; padding-inline: 11px 17px;
      border-inline: solid transparent; border-inline-width: 3px 7px;
      text-decoration: underline blue 4px; text-decoration-skip-ink: none;
      text-decoration-inset: 20% 10%; }
  </style><div id="line"><span id="decor">AA<b>BB</b>CC</span></div>`);
  for (const mode of ['horizontal-tb', 'vertical-rl', 'sideways-lr']) {
    const inlineSize = await page.evaluate(mode => {
      document.querySelector('#line').style.writingMode = mode;
      const inline = document.querySelector('#decor');
      inline.style.textDecorationInset = '20% 10%';
      const box = inline.getBoundingClientRect();
      return mode === 'horizontal-tb' ? box.width : box.height;
    }, mode);
    assert(inlineSize > 80, mode + ' has a nonempty inline border box');
    const ink = async () => {
      const px = colors(await page.screenshot(), size, size);
      const positions = [];
      for (let i = 0; i < px.length; i += 3)
        if (px[i] < 95 && px[i+1] < 95 && px[i+2] > 170) positions.push(i / 3);
      return positions;
    };
    const relative = await ink();
    await page.evaluate(n => { document.querySelector('#decor').style.textDecorationInset = n; },
      (inlineSize / 5) + 'px ' + (inlineSize / 10) + 'px');
    const absolute = await ink();
    await page.evaluate(() => { document.querySelector('#decor').style.textDecorationInset = '0px'; });
    const full = await ink();
    assert(relative.length > 30 && full.length > relative.length, mode + ' paints a trimmed underline');
    assert.deepEqual(relative, absolute, mode + ' uses the inline border-box size, excluding margins');
  }
};

T.nestedDecorationOrder = async ({page}) => {
  const size = 200;
  await page.setViewportSize({width: size, height: size});
  await page.goto(base + '/two');
  await page.evaluate(() => {
    document.body.style.cssText = 'background:white;color:transparent;margin:20px';
    document.body.innerHTML = '<div style="font:30px/2 monospace;text-decoration:underline blue;' +
      'text-decoration-thickness:4px;text-decoration-skip-ink:none">AA' +
      '<span style="text-decoration:underline green;text-decoration-thickness:4px">BB</span>CC</div>';
  });
  const image = colors(await page.screenshot(), size, size);
  const green = [], blue = [];
  for (let i = 0; i < image.length; i += 3) {
    const [r,g,b] = [image[i],image[i+1],image[i+2]];
    const target = g > 95 && b < 50 && r < 50 ? green : b > 200 && g < 95 && r < 95 ? blue : null;
    if (target) target.push(i / 3 % size);
  }
  assert(green.length > 30 && blue.length > 60, 'both underlines are visible');
  assert(Math.min(...blue) < Math.min(...green) && Math.max(...blue) > Math.max(...green),
    'the inner green line is on top only beneath its own text');
};

T.blurredDecorationShadow = async ({page}) => {
  const size = 180;
  await page.setViewportSize({width: size, height: size});
  await page.goto(base + '/two');
  await page.evaluate(() => {
    document.body.style.cssText = 'background:white;color:transparent;margin:20px';
    document.body.innerHTML = '<div id="shadow" style="font:30px/2 serif;text-shadow:0 20px 6px red;' +
      'text-decoration:underline green;text-decoration-skip-ink:none;text-decoration-thickness:4px">TEST</div>';
  });
  const ink = async () => {
    const png = colors(await page.screenshot(), size, size);
    let red = 0, green = 0;
    for (let i = 0; i < png.length; i += 3) {
      const [r,g,b] = [png[i],png[i+1],png[i+2]];
      if (r > g + 25 && r > b + 25) red++;
      if (g > r + 25 && g > b + 25) green++;
    }
    return {red, green};
  };
  const lined = await ink();
  await page.evaluate(() => { document.querySelector('#shadow').style.textDecoration = 'none'; });
  const bare = await ink();
  console.log('blurred decoration shadow ink', JSON.stringify({lined, bare}));
  assert(lined.green > 40 && bare.green === 0, 'only the first rendering paints the green underline');
  assert(lined.red > bare.red + 60 && bare.red > 40, 'the underline contributes to the blurred red shadow');
};

T.rubyBaseDecoration = async ({page}) => {
  const size = 160;
  await page.setViewportSize({width: size, height: size});
  await page.goto(base + '/two');
  await page.evaluate(() => {
    document.body.style.cssText = 'background:white;color:transparent;margin:20px';
    document.body.innerHTML = '<div id="decor" style="font:30px/2 serif;text-decoration:underline red;' +
      'text-decoration-skip-ink:none"><ruby>A<rt style="text-decoration:underline green;' +
      'text-decoration-skip-ink:none">a</rt></ruby></div>';
  });
  const ink = async () => {
    const png = colors(await page.screenshot(), size, size);
    const red = [], green = [];
    for (let i = 0; i < png.length; i += 3) {
      const [r,g,b] = [png[i],png[i+1],png[i+2]];
      const target = r > 210 && g < 95 && b < 95 ? red : g > 95 && r < 50 && b < 50 ? green : null;
      if (target) target.push(Math.floor(i / 3 / size));
    }
    return [red, green];
  };
  const [red, green] = await ink();
  assert(red.length > 10 && green.length > 2, 'both distinct decorations paint');
  assert(Math.min(...red) > Math.max(...green), 'the inherited line stays under the ruby base');
  await page.evaluate(() => { document.querySelector('#decor').style.textDecoration = 'none'; });
  const [removed, unchanged] = await ink();
  assert.equal(removed.length, 0);
  assert.deepEqual(unchanged, green, 'the annotation keeps its own decoration');
};

T.combinedUprightEmphasisPixels = async ({page}) => {
  const size = 200;
  await page.setViewportSize({width: size, height: size});
  await page.goto(base + '/two');
  await page.evaluate(() => {
    document.body.innerHTML = '<div id="mark">X</div>';
    document.body.style.cssText = 'margin:0;background:white';
    document.querySelector('#mark').style.cssText =
      'position:absolute;left:40px;top:20px;writing-mode:vertical-lr;' +
      'text-combine-upright:all;font:64px/1.5 serif;color:blue;' +
      'text-emphasis-style:filled;text-emphasis-color:red';
  });
  const boxes = async () => {
    const png = colors(await page.screenshot(), size, size);
    const red = [], blue = [];
    for (let i = 0; i < png.length; i += 3) {
      const [r, g, b] = [png[i], png[i + 1], png[i + 2]];
      const target = r > 210 && g < 95 && b < 95 ? red : b > 210 && g < 95 && r < 95 ? blue : null;
      if (target) target.push([i / 3 % size, Math.floor(i / 3 / size)]);
    }
    return [red, blue];
  };
  const [red, blue] = await boxes();
  assert(red.length > 10 && blue.length > 10, 'the emphasis and the base each visibly paint');
  const redMinX = Math.min(...red.map(([x]) => x)), blueMaxX = Math.max(...blue.map(([x]) => x));
  const belowTop = Math.max(...red.map(([,y]) => y)) >= Math.min(...blue.map(([,y]) => y));
  const aboveBottom = Math.min(...red.map(([,y]) => y)) <= Math.max(...blue.map(([,y]) => y));
  assert(redMinX > blueMaxX && belowTop && aboveBottom, 'the mark is to the right of, and aligned with, the base');
  await page.evaluate(() => { document.querySelector('#mark').style.textEmphasisStyle = 'none'; });
  const [removed, unchanged] = await boxes();
  assert.equal(removed.length, 0);
  assert.deepEqual(unchanged, blue, 'turning off emphasis must not move or repaint the base glyph');
};

T.radioValidityBrowserComparison = async ({page}) => {
  await page.goto(base + '/two');
  const results = await page.evaluate(() => {
    const read = radio => [radio.validity.valueMissing, radio.matches(':invalid'), radio.checkValidity()];
    const out = {};
    for (const [label, name] of [['absent', null], ['empty', ''], ['named', 'solo']]) {
      const radio = document.createElement('input');
      radio.type = 'radio';
      radio.required = true;
      if (name !== null) radio.name = name;
      const detached = read(radio);
      document.body.append(radio);
      const connected = read(radio);
      const form = document.createElement('form');
      document.body.append(form);
      form.append(radio);
      const inForm = read(radio);
      const formValid = form.checkValidity();
      radio.checked = true;
      const checked = read(radio);
      out[label] = {detached, connected, inForm, formValid, checked};
      form.remove();
    }
    return out;
  });
  assert.deepEqual(Object.keys(results), ['absent', 'empty', 'named']);
  console.log('radio validity comparison', JSON.stringify(results));
  for (const [label, row] of Object.entries(results)) {
    const required = label === 'named';
    for (const state of ['detached', 'connected', 'inForm']) {
      assert.deepEqual(row[state], [required, required, !required], label + ' ' + state);
    }
    assert.equal(row.formValid, !required, label);
    assert.deepEqual(row.checked, [false,false,true], label);
  }
};

T.requiredRadioValidity = async ({page}) => {
  await page.goto(base + '/two');
  assert.deepEqual(await page.evaluate(() => {
    const form = document.createElement('form');
    form.innerHTML = '<input type="radio" required><input type="radio" required name=""><input type="radio" name="group" required><input type="radio" name="group">';
    document.body.append(form);
    const [unnamed, empty, first, second] = form.querySelectorAll('input');
    const read = () => [[...form.querySelectorAll('input')].map(r => r.validity.valueMissing), form.checkValidity()];
    const initial = read();
    unnamed.checked = true;
    const afterUnnamed = read();
    empty.checked = true;
    second.checked = true;
    const afterAll = read();
    form.reset();
    return [initial, afterUnnamed, afterAll, read()];
  }), [[[false,false,true,true],false], [[false,false,true,true],false],
       [[false,false,false,false],true], [[false,false,true,true],false]]);
};

// Give each scroll axis an independent size. An auto height grows to
// fit the content, even when the inline size allows horizontal scrolling.
T.fractionalScrollExtents = async ({page}) => {
  await page.setContent(`<!doctype html><div style="overflow:hidden">
    <div style="width:50px;height:50px"></div></div>`);
  const rows = await page.evaluate(() => {
    const box = document.querySelector('div');
    const results = [];
    for (const px of [5.1, 5.5, 5.9]) {
      box.style.width = px + 'px';
      for (const height of ['auto', px + 'px']) {
        box.style.height = height;
        box.scrollTo(box.scrollWidth, box.scrollHeight);
        const r = box.getBoundingClientRect();
        results.push([px, height, r.width, r.height, box.scrollLeft, box.scrollTop,
          box.scrollWidth - box.clientWidth, box.scrollHeight - box.clientHeight]);
      }
    }
    return results;
  });
  for (const [px, height, w, h, left, top, integerX, integerY] of rows) {
    assert(Math.abs(w-px) <= 1/64);
    assert.equal(h, height === 'auto' ? 50 : w);
    // Chromium's clamped offsets follow its integer client and scroll
    // metrics, which are rounded separately (including on half pixels).
    assert.equal(left, real ? integerX : 50 - w);
    assert.equal(top, real ? integerY : 50 - h);
    if (height === 'auto') assert.equal(top,0);
    else assert(left > 0 && top > 0);

  }
};

T.scrollNonFiniteOffsets = async ({page}) => {
  await page.goto(base + '/two');
  assert.deepEqual(await page.evaluate(() => {
    document.body.style.width = '2000px';
    document.body.style.height = '2000px';
    const box = document.createElement('div'), content = document.createElement('div');
    box.style.cssText = 'width:100px;height:100px;overflow:scroll';
    content.style.cssText = 'width:300px;height:300px';
    box.append(content);
    document.body.append(box);
    return [box, document.scrollingElement].map(e => {
      const pairs = [];
      e.scrollLeft = 18; e.scrollTop = 24;
      pairs.push([e.scrollLeft, e.scrollTop]);
      e.scrollTop = Infinity;
      pairs.push([e.scrollLeft, e.scrollTop]);
      e.scrollTop = 24; e.scrollLeft = -Infinity;
      pairs.push([e.scrollLeft, e.scrollTop]);
      e.scrollTop = NaN;
      pairs.push([e.scrollLeft, e.scrollTop]);
      return pairs;
    });
  }), [[[18,24],[18,0],[0,24],[0,0]], [[18,24],[18,0],[0,24],[0,0]]]);
};

T.autoButtonValiditySelectors = async ({page}) => {
  await page.setContent('<!doctype html><form><button id="a">Auto</button><button id="b">Other</button><select></select></form>');
  const results = await page.evaluate(() => {
    const form = document.querySelector('form'), a = document.querySelector('#a'), b = document.querySelector('#b');
    const select = form.querySelector('select');
    a.setCustomValidity('invalid when a submit button');
    const state = () => [a.type, a.willValidate, a.matches(':invalid'), a.matches(':default'),
                         b.matches(':default'), form.matches(':invalid')];
    const out = [state()];
    a.setAttribute('command','--custom');
    out.push(state());
    a.removeAttribute('command');
    a.setAttribute('commandfor','');
    out.push(state());
    a.type = 'SUBMIT';
    out.push(state());
    a.type = 'unknown';
    out.push(state());
    a.removeAttribute('commandfor');
    select.append(a);
    out.push(state());
    form.prepend(a);
    out.push(state());
    return out;
  });
  const submit = ['submit',true,true,true,false,true];
  const notSubmit = ['button',false,false,false,true,false];
  assert.deepEqual(results,[submit,notSubmit,notSubmit,submit,notSubmit,notSubmit,submit]);
};

T.defaultButtonFormOwner = async ({page}) => {
  await page.setContent(`<!doctype html>
    <button id="outside" form="one">Outside</button>
    <form id="one"><button id="inside">Inside</button></form>
    <form id="two"><button id="foreign" form="one">Foreign</button><button id="second">Second</button></form>
    <form><button id="anonymous">Anonymous</button></form>`);
  const result = await page.evaluate(() => {
    const byId = id => document.getElementById(id);
    const defaults = () => [...document.querySelectorAll('button:default')].map(button => button.id);
    const observed = [defaults()];
    byId('outside').disabled = true;
    observed.push(defaults());
    byId('outside').removeAttribute('form');
    observed.push(defaults());
    byId('inside').setAttribute('form','two');
    observed.push(defaults());
    byId('foreign').remove();
    observed.push(defaults());
    byId('inside').removeAttribute('form');
    observed.push(defaults());
    return observed;
  });
  assert.deepEqual(result, [
    ['outside','second','anonymous'], ['outside','second','anonymous'],
    ['inside','second','anonymous'], ['inside','foreign','anonymous'],
    ['inside','anonymous'], ['inside','second','anonymous'],
  ]);
};

T.implicitSubmitRealButton = async ({page}) => {
  await page.setContent(`<!doctype html>
    <button id="outside" form="owner">Outside</button>
    <form id="owner">
      <test-submit-like></test-submit-like>
      <input id="field" name="query">
      <button id="inside">Inside</button>
    </form>`);
  await page.evaluate(() => {
    customElements.define('test-submit-like', class extends HTMLElement {
      static formAssociated = true;
      constructor() { super(); this.attachInternals(); }
      get type() { return 'submit'; }
    });
    const trace = [], form = document.getElementById('owner');
    window.formTrace = trace;
    for (const id of ['outside','inside']) {
      document.getElementById(id).addEventListener('click', () => trace.push('click:' + id));
    }
    form.querySelector('test-submit-like').addEventListener('click', () => trace.push('click:custom'));
    form.addEventListener('submit', event => {
      event.preventDefault();
      trace.push('submit:' + (event.submitter?.id || 'none'));
    });
  });
  const pressEnter = async () => {
    await page.locator('#field').press('Enter');
    return await page.evaluate(() => window.formTrace.splice(0));
  };
  assert.deepEqual(await pressEnter(), ['click:outside','submit:outside']);
  await page.evaluate(() => { document.getElementById('outside').disabled = true; });
  assert.deepEqual(await pressEnter(), []);
  await page.evaluate(() => { document.getElementById('outside').removeAttribute('form'); });
  assert.deepEqual(await pressEnter(), ['click:inside','submit:inside']);
  await page.evaluate(() => { document.getElementById('inside').remove(); });
  assert.deepEqual(await pressEnter(), ['submit:none']);
};

T.imageSubmitCoordinates = async ({page}) => {
  await page.goto(base + '/two');
  await page.evaluate(() => {
    document.body.innerHTML = `<form action="/two" target="sink">
      <input type="image" id="image" name="where" alt="submit" width="80" height="60"
        style="display:block;border:0;padding:0;width:80px;height:60px">
      </form><iframe name="sink"></iframe>`;
    const form = document.querySelector('form'), image = document.querySelector('#image');
    image.src = 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="80" height="60"><rect width="80" height="60" fill="green"/></svg>';
    window.initialImageEntries = [...new FormData(form, image)];
    window.imageSubmissions = [];
    form.addEventListener('formdata', e => window.imageSubmissions.push([...e.formData]));
  });
  assert.deepEqual(await page.evaluate(() => window.initialImageEntries), [['where.x','0'],['where.y','0']]);
  await page.locator('#image').click({position:{x:13,y:17}});
  await page.waitForFunction(() => window.imageSubmissions.length === 1);
  await page.evaluate(() => { document.querySelector('#image').removeAttribute('name'); });
  await page.locator('#image').click({position:{x:29,y:31}});
  await page.waitForFunction(() => window.imageSubmissions.length === 2);
  assert.deepEqual(await page.evaluate(() => window.imageSubmissions), [
    [['where.x','13'],['where.y','17']], [['x','29'],['y','31']],
  ]);
};

T.customControlFormEntries = async ({page}) => {
  await page.setContent(`<!doctype html><form>
    <input name="ordinary" value="native">
    <test-custom-entry name="scalar"></test-custom-entry>
    <test-custom-entry></test-custom-entry>
    <test-custom-entry name="empty"></test-custom-entry>
    <test-custom-entry name="disabled" disabled></test-custom-entry>
  </form>`);
  const result = await page.evaluate(() => {
    customElements.define('test-custom-entry', class extends HTMLElement {
      static formAssociated = true;
      constructor() { super(); this.internals = this.attachInternals(); }
      get type() { throw new Error('ordinary JS property, not an input type'); }
    });
    const form = document.querySelector('form');
    const [scalar, entries, empty, disabled] = form.querySelectorAll('test-custom-entry');
    scalar.internals.setFormValue('first');
    const pair = new FormData();
    pair.append('multi','one');
    pair.append('multi','two');
    entries.internals.setFormValue(pair);
    pair.append('multi','not in the snapshot');
    empty.internals.setFormValue(null);
    disabled.internals.setFormValue('not submitted');
    const before = [...new FormData(form)];
    scalar.internals.setFormValue('updated');
    return [before, [...new FormData(form)]];
  });
  const expected = (s) => [['ordinary','native'],['scalar',s],['multi','one'],['multi','two']];
  assert.deepEqual(result, [expected('first'), expected('updated')]);
};

T.customControlParserAndId = async ({page}) => {
  await page.goto(base + '/custom-form-parser');
  const actual = await page.evaluate(() => {
    const byId = id => document.getElementById(id);
    const input = byId('c'), form = byId('rename-me');
    form.setAttribute('id', 'renamed');
    form.id = 'gone';
    form.id = 'renamed';
    form.removeAttribute('id');
    return [byId('a').history, byId('b').history, input.history];
  });
  assert.deepEqual(actual, [
    ['connected', 'inside'],
    ['connected', 'later'],
    ['connected', 'renamed', null, 'renamed', null],
  ]);
};

T.malformedTableFormOwner = async ({page}) => {
  await page.goto(base + '/malformed-table-form');
  const actual = await page.evaluate(() => {
    const byId = id => document.getElementById(id);
    const owner = byId('parser-owner'), a = byId('a'), b = byId('b'), custom = byId('custom');
    const before = [owner.contains(a), a.form?.id ?? null, b.form?.id ?? null,
      custom.internals.form?.id ?? null, [...owner.elements].map(el => el.id)];
    // The malformed parser can keep its form pointer open across the
    // table end, so create the destination form via the DOM.
    const other = document.createElement('form');
    other.id = 'other';
    document.body.append(other);
    other.append(a);
    const moved = [a.form?.id ?? null, [...owner.elements].map(el => el.id)];
    owner.remove();
    const afterRemoval = b.form?.id ?? null;
    document.body.append(owner);
    return {before,moved,afterRemoval,afterReinsert:b.form?.id ?? null};
  });
  assert.equal(actual.before[0], false, 'the parser form is not an ancestor');
  assert.deepEqual(actual, {
    before:[false,'parser-owner','parser-owner',null,['a','b']],
    moved:['other',['b']], afterRemoval:null, afterReinsert:null,
  });
  console.log('malformed table form owners', JSON.stringify(actual));
};

T.customControlResetOrder = async ({page}) => {
  await page.setContent('<!doctype html><form><test-form-reset></test-form-reset>' +
    '<input value="initial"><button type="reset">Reset</button></form>');
  const actual = await page.evaluate(async () => {
    const form = document.querySelector('form'), input = form.querySelector('input');
    const history = [];
    class CustomReset extends HTMLElement {
      static formAssociated = true;
      formResetCallback() { history.push(input.value); }
    }
    customElements.define('test-form-reset', CustomReset);
    CustomReset.prototype.formResetCallback = () => history.push('wrong callback');
    let canceled = true, events = 0;
    form.addEventListener('reset', e => {
      events++;
      if (events === 1) form.reset();
      if (canceled) e.preventDefault();
    });
    input.value = 'edited';
    form.reset();
    const before = [input.value, [...history]];
    canceled = false;
    form.reset();
    const direct = [input.value, [...history]];
    input.value = 'edited again';
    form.querySelector('button').click();
    const click = [input.value, [...history]];
    await Promise.resolve();
    return {before,direct,click,after:[...history],events};
  });
  assert.deepEqual(actual, {
    before:['edited',[]], direct:['initial',['initial']],
    click:['initial',['initial']], after:['initial','initial'], events:3,
  });
};

T.customControlValidity = async ({page}) => {
  await page.setContent('<!doctype html><form><test-required-value></test-required-value></form>');
  const states = await page.evaluate(() => {
    customElements.define('test-required-value', class extends HTMLElement {
      static formAssociated = true;
      constructor() { super(); this.internals = this.attachInternals(); }
      get type() { throw new Error('not a built-in input'); }
    });
    const form = document.querySelector('form'), control = form.firstElementChild, i = control.internals;
    const validity = i.validity;
    let invalidEvents = 0;
    control.addEventListener('invalid', () => { invalidEvents++; });
    const state = () => [
      i.willValidate, validity.valid, validity.valueMissing, i.validationMessage,
      i.checkValidity(), form.checkValidity(), control.matches(':invalid'), form.matches(':invalid')
    ];
    const initial = state();
    let missingMessage;
    try { i.setValidity({valueMissing:true}); } catch (e) { missingMessage = e.name; }
    i.setValidity({valueMissing:true}, 'A value is needed.');
    const invalid = state();
    control.setAttribute('disabled','');
    const disabled = state();
    control.removeAttribute('disabled');
    i.setValidity({});
    return [initial, missingMessage, invalid, disabled, state(), invalidEvents];
  });
  const clean = [true,true,false,'',true,true,false,false];
  assert.deepEqual(states, [clean, 'TypeError',
    [true,false,true,'A value is needed.',false,false,true,true],
    [false,false,true,'A value is needed.',true,true,false,false],
    clean, 2]);
};

T.transformCacheTargetGeometry = async ({page}) => {
  await page.setContent('<!doctype html><body></body>');
  const results = await page.evaluate(() => {
    const sample = reverse => {
      const row = document.createElement('div');
      row.innerHTML = '<div style="position:absolute;left:10px;width:80px;height:20px"></div>' +
        '<div style="position:absolute;left:10px;width:160px;height:20px"></div>';
      document.body.append(row);
      const targets = [...row.children];
      const starts = targets.map(target => target.getBoundingClientRect().x);
      const animations = (reverse ? [...targets].reverse() : targets).map(target => {
        const a = target.animate({transform:['translateX(100%)','rotate(0deg)']}, {duration:1000,fill:'both'});
        a.pause();
        a.currentTime = 0;
        // Bring each track into composition before both share a progress.
        target.getBoundingClientRect();
        return a;
      });
      const at = time => {
        animations.forEach(a => { a.currentTime = time; });
        return targets.map((target, i) => Math.round(target.getBoundingClientRect().x - starts[i]));
      };
      const measured = [at(500), at(750)];
      animations.forEach(a => a.cancel());
      row.remove();
      return measured;
    };
    return [sample(false), sample(true)];
  });
  const expected = [[40,80],[20,40]];
  assert.deepEqual(results, [expected, expected]);
};

T.staticSelectionDecoration = async ({page, browser}) => {
  const size = 240;
  await page.setViewportSize({width: size, height: size});
  const setup = async mode => {
    await page.setContent(`<!doctype html><style>
      body { margin: 20px; background: white; }
      #target { font: 20px/3 monospace; color: blue; white-space: pre;
        text-decoration-skip-ink: none; text-decoration-skip-spaces: none; }
      #target::selection { color: blue; background: transparent; }
      #target.pseudo::selection, #target.origin {
        text-decoration-line: underline overline;
        text-decoration-style: wavy;
        text-decoration-color: blue;
        text-decoration-thickness: 4px;
      }
    </style><div class="${mode}" id="target">AAAA BBBB</div>`);
    await page.evaluate(() => {
      const t = document.querySelector('#target'), sel = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(t);
      sel.removeAllRanges();
      sel.addRange(range);
    });
  };
  const capture = async () => {
    const pixels = colors(await page.screenshot(), size, size);
    const blue = new Set();
    for (let i = 0; i < pixels.length; i += 3)
      if (pixels[i] < 100 && pixels[i+1] < 100 && pixels[i+2] > 170) blue.add(i / 3);
    return blue;
  };
  const style = () => page.evaluate(() => {
    const s = getComputedStyle(document.querySelector('#target'), '::selection');
    return [s.textDecorationLine, s.textDecorationStyle, s.textDecorationThickness, s.textDecorationColor];
  });
  // Replay from a fresh page for each raster mode, so a normal screenshot
  // cannot consume the invalidation before the full-raster observation.
  const session = real ? null : await browser.newBrowserCDPSession();
  try {
    for (const partial of real ? [null] : [true, false]) {
      if (session) {
        const {enabled} = await session.send('Kitesurf.setPartialRaster', {enabled: partial});
        assert.equal(enabled, partial);
      }
      await setup('');
      const bare = await capture();
      await page.evaluate(() => { document.querySelector('#target').className = 'pseudo'; });
      const changed = await capture(), changedStyle = await style();
      await page.evaluate(() => new Promise(resolve =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
      const settled = await capture(), repeated = await capture();
      const rangeText = await page.evaluate(() => getSelection().toString());
      // Detect a stale paint path separately from a lost DOM range: make a
      // new selection with the same endpoints without rebuilding any nodes.
      await page.evaluate(() => {
        const sel = getSelection(), range = sel.getRangeAt(0).cloneRange();
        sel.removeAllRanges();
        sel.addRange(range);
      });
      const renewed = await capture();
      await setup('pseudo');
      const pseudo = await capture(), freshStyle = await style();
      await setup('origin');
      const origin = await capture();
      const added = set => new Set([...set].filter(pixel => !bare.has(pixel)));
      const p = added(pseudo), o = added(origin), c = added(changed);
      const delta = (a,b) => [...a].filter(pixel => !b.has(pixel)).length;
      assert(o.size > 100, 'ordinary styling paints both decoration lines');
      assert.equal(rangeText, 'AAAA BBBB');
      if (!real) {
        assert(p.size > 100, 'the selected pseudo paints both lines on a fresh page');
        assert.deepEqual(changed, pseudo, 'a class change repaints without changing the selection');
        assert.deepEqual(settled, pseudo, 'the changed decoration is stable across frames');
        assert.deepEqual(repeated, pseudo, 'a second screenshot preserves the updated decoration');
        assert.deepEqual(renewed, pseudo, 'reselecting the same text does not change the result');
      }
      console.log('static selection decoration', JSON.stringify({
        partial, changed: c.size, changedStyle, afterFrames: added(settled).size,
        repeatPixelDelta: delta(settled,repeated) + delta(repeated,settled), rangeText,
        renewed: added(renewed).size,
        pseudo: p.size, freshStyle, origin: o.size,
        pseudoOnly: delta(p,o), originOnly: delta(o,p),
      }));
    }
  } finally {
    if (session) {
      await session.send('Kitesurf.setPartialRaster', {enabled: true});
      await session.detach();
    }
  }
};

// Compare the moved selection with both a fresh selection using the same
// CSS and a fresh selection whose wave is from the originating element.
// Keep color and per-row coverage separate from the pinned WPT result.
T.selectionWaveOriginComparison = async ({page}) => {
  const width = 480, height = 190;
  await page.setViewportSize({width, height});
  const setup = async origin => {
    await page.setContent(`<!doctype html><style>
      body { margin: 0; background: white; }
      div { margin: 24px 12px; font: 20px/2 monospace; will-change: transform; }
      ::selection { background: yellow; color: currentColor; }
      ${origin ? '#bottom' : '::selection'} {
        text-decoration-line: underline overline;
        text-decoration-style: wavy;
        text-decoration-color: green;
        text-decoration-thickness: 5px;
      }
      #bottom { text-decoration-skip-spaces: none; }
    </style><div id="top">Another line here</div><div id="bottom">Select this text</div>`);
  };
  const select = id => page.evaluate(id => {
    const target = document.getElementById(id);
    const selection = getSelection(), range = document.createRange();
    range.selectNodeContents(target);
    selection.removeAllRanges();
    selection.addRange(range);
  }, id);
  const shot = async () => colors(await page.screenshot(), width, height);
  const bands = pixels => {
    const green = Array(height).fill(0);
    for (let i=0; i<pixels.length; i+=3)
      if (pixels[i] < 55 && pixels[i+1] > 65 && pixels[i+1] < 180 && pixels[i+2] < 55)
        green[Math.floor(i/3/width)]++;
    return green.flatMap((n,y) => n ? [[y,n]] : []);
  };
  await setup(false);
  await select('top');
  const top = await shot();
  await select('bottom');
  const moved = await shot();
  await setup(false);
  await select('bottom');
  const fresh = await shot();
  await setup(true);
  await select('bottom');
  const ordinary = await shot();
  assert(moved.equals(fresh), 'moving selection does not retain previous wave pixels');
  const originMatches = moved.equals(ordinary);
  // Chromium is a diagnostic here: its currentColor handling may paint
  // the originating wave in black, which the green-only mask excludes.
  if (!real) {
    assert(bands(ordinary).length > 2, 'the originating element paints both green waves');
    assert(originMatches, 'equal-color pseudo and ordinary waves match in this fixture');
  }
  console.log('selection wave origin bands', JSON.stringify({
    top: bands(top), moved: bands(moved), ordinary: bands(ordinary), originMatches,
  }));
};

T.structuredCloneErrorGraph = async ({page}) => {
  await page.setContent('<!doctype html><title>Error clone</title>');
  const states = await page.evaluate(async () => {
    const cause = { reason: 'inner' };
    const error = new TypeError('outer', {cause});
    const graph = {error, duplicate:error, cause};
    graph.self = graph;
    const inspect = ({error, duplicate, cause, self}) => ({
      type: Object.getPrototypeOf(error) === TypeError.prototype,
      message:error.message,
      cause:error.cause?.reason ?? null,
      causeAlias:error.cause === cause,
      errorAlias:duplicate === error,
      cycle:self.self === self && self.error === error,
      enumerable:Object.prototype.propertyIsEnumerable.call(error, 'cause'),
    });
    const once = (target, send) => new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('message timeout')), 2500);
      target.onmessage = event => { clearTimeout(timer); resolve(event.data); };
      target.onmessageerror = () => { clearTimeout(timer); reject(new Error('messageerror')); };
      try { send(); } catch (error) { clearTimeout(timer); reject(error); }
    });
    const record = async action => {
      try { return inspect(await action()); }
      catch (error) { return {error: error.name, message:error.message}; }
    };
    const local = await record(() => structuredClone(graph));
    const {port1, port2} = new MessageChannel();
    const port = await record(() => once(port1, () => port2.postMessage(graph)));
    port1.close();
    port2.close();
    const url = URL.createObjectURL(new Blob(['onmessage = event => postMessage(event.data)'], {type:'text/javascript'}));
    let worker;
    const echo = await record(() => {
      worker = new Worker(url);
      return once(worker, () => worker.postMessage(graph));
    });
    worker?.terminate();
    URL.revokeObjectURL(url);
    return { inputCause: error.cause?.reason ?? null, local, port, echo };
  });
  console.log('structured clone error graph', JSON.stringify(states));
  const expected = {type:true, message:'outer', cause:'inner', causeAlias:true,
    errorAlias:true, cycle:true, enumerable:false};
  assert.deepEqual(states, {inputCause:'inner', local:expected, port:expected, echo:expected});
};

T.nestedWorkerReply = async ({page}) => {
  await page.goto(base + '/local-worker/nested');
  const states = await page.evaluate(async () => {
    const run = (closeFirst, blob) => new Promise(resolve => {
      const query = [closeFirst && 'close', blob && 'blob'].filter(Boolean).join('&');
      const worker = new Worker('/local-worker/nested-parent.js?' + query), seen = [];
      const finish = () => { clearTimeout(timer); worker.terminate(); resolve(seen); };
      const timer = setTimeout(finish, 2500);
      worker.onmessage = ({data}) => {
        seen.push(data);
        if (data === 'ack' || data.startsWith('child-error:')) finish();
      };
      worker.onerror = event => { seen.push('outer-error:' + (event.message || '')); finish(); };
    });
    const [http, httpClose, blob, blobClose] = await Promise.all([
      run(false,false), run(true,false), run(false,true), run(true,true),
    ]);
    return {http, httpClose, blob, blobClose};
  });
  console.log('nested worker reply', JSON.stringify(states));
  const ack = ['outer-ready','ready','ack'];
  assert.deepEqual(states, {http:ack, httpClose:ack, blob:ack, blobClose:ack});
};

T.reversedCounterMath = async ({page}) => {
  const size = 160;
  await page.setViewportSize({width: size, height: size});
  const capture = async (reset, labels, extra = '') => {
    await page.setContent(`<!doctype html><style>
      body { margin: 12px; background: white; font: 28px/1.3 monospace; }
      ${extra}
      #list { counter-reset: ${reset}; }
      #list > div { counter-increment: step -1; }
      #list > div::before { content: counter(step); }
      ${labels ? '#list > div::before { content: attr(data-label); }' : ''}
    </style><section id="list"><div data-label="${labels?.[0] ?? ''}"></div><div data-label="${labels?.[1] ?? ''}"></div></section>`);
    const value = await page.evaluate(() => getComputedStyle(document.querySelector('#list')).counterReset);
    return {value, pix:colors(await page.screenshot(), size, size)};
  };
  const expected = await capture('none', ['6','5']);
  const implicitExpected = await capture('none', ['2','1']);
  const literal = await capture('reversed(step) 7');
  const math = await capture('reversed(step) calc(4 + 3)');
  const implicit = await capture('reversed(step)');
  const zeroExpected = await capture('none', ['-1','-2']);
  const zero = await capture('reversed(step) calc(1 - 1)');
  const pseudo = (side, display, increment = -9) => `#list::${side} {
    content: ''; position: absolute; display: ${display}; counter-increment: step ${increment};
  }`;
  const hiddenBefore = await capture('reversed(step)', null, pseudo('before', 'none'));
  const hiddenAfter = await capture('reversed(step)', null, pseudo('after', 'none'));
  const contentsAfter = await capture('reversed(step)', null,
    "#list::after { content: ''; display: contents; counter-increment: step -9; }");
  const visibleAfter = await capture('reversed(step)', null, pseudo('after', 'inline', -1));
  const visibleAfterExpected = await capture('none', ['3','2']);
  assert(!expected.pix.equals(implicitExpected.pix), 'the two static references differ');
  if (!real) {
    assert(literal.pix.equals(expected.pix), 'explicit literal paints 6 and 5');
    assert.equal(math.value, literal.value, 'calculated reset computes to the same explicit seed');
    assert(math.pix.equals(expected.pix), 'explicit calculation paints 6 and 5');
    assert(implicit.pix.equals(implicitExpected.pix), 'omitted reset paints 2 and 1');
    assert(zero.pix.equals(zeroExpected.pix), 'explicit calculated zero is not omitted');
    assert(hiddenBefore.pix.equals(implicitExpected.pix), 'display:none ::before does not affect the tally');
    assert(hiddenAfter.pix.equals(implicitExpected.pix), 'display:none ::after does not affect the tally');
    assert(contentsAfter.pix.equals(implicitExpected.pix), 'boxless display:contents ::after does not affect the tally');
    assert(visibleAfter.pix.equals(visibleAfterExpected.pix), 'a generated ::after box still contributes');
  }
  console.log('reversed counter math', JSON.stringify({
    literal:literal.value, math:math.value, implicit:implicit.value,
    literalMatches:literal.pix.equals(expected.pix),
    mathMatches:math.pix.equals(expected.pix),
    mathLooksImplicit:math.pix.equals(implicitExpected.pix),
    implicitMatches:implicit.pix.equals(implicitExpected.pix),
    zeroMatches:zero.pix.equals(zeroExpected.pix),
    hiddenBeforeMatches:hiddenBefore.pix.equals(implicitExpected.pix),
    hiddenAfterMatches:hiddenAfter.pix.equals(implicitExpected.pix),
    contentsAfterMatches:contentsAfter.pix.equals(implicitExpected.pix),
    visibleAfterMatches:visibleAfter.pix.equals(visibleAfterExpected.pix),
  }));
};

// ---------------------------------------------------------------- runner
let browser, host;
if (real) browser = await chromium.launch({ executablePath: process.env.CHROMIUM,
  args: [
    ...(!only.length || only.includes('webmcp') || only.includes('parsedForms') ? ['--enable-features=WebMCP'] : []),
    ...(experimental ? ['--enable-experimental-web-platform-features'] : []),
  ] });
else {
  const native = process.env.KS_HOST;
  host = spawn(native || process.execPath, [...(native ? [] : [fileURLToPath(new URL('../host/ks-serve.mjs', import.meta.url))]), '--port', '0'], { stdio: ['ignore', 'pipe', 'inherit'] });
  const line = await new Promise(f => host.stdout.once('data', d => f(String(d))));
  browser = await chromium.connectOverCDP(/ws:\S+/.exec(line)[0]);
}
let failed = 0;
for (const [name, run] of Object.entries(T)) {
  if (only.length && !only.includes(name)) continue;
  const context = real ? await browser.newContext() : browser.contexts()[0];
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  const at = performance.now();
  let timer;
  try {
    await Promise.race([run({ page, context, browser, reference: real }), new Promise((_, f) => { timer = setTimeout(() => f(new Error('test timed out')), 15000); })]);
    console.log(`ok   ${name} (${Math.round(performance.now() - at)} ms)`);
  } catch (e) {
    failed++;
    console.log(`FAIL ${name}: ${(e.stack ?? String(e)).split('\n').slice(0, only.length ? 40 : 9).join('\n     ')}`);
  }
  clearTimeout(timer);
  await Promise.race([real ? context.close() : page.close().then(() => context.clearCookies()), new Promise(f => setTimeout(f, 2000))]).catch(() => {});
}
console.log(failed ? `${failed} failed` : 'all passed');
await Promise.race([browser.close(), new Promise(f => setTimeout(f, 2000))]);
host?.kill();
process.exit(failed ? 1 : 0);
