// Behavioural checks of web platform features that are Baseline (web-features 3.51.0) and that
// Goose Surf lacked when this file was written. Each check runs in a page served from a local
// server and must return true; anything else is the reason it fails.
//   node test/baseline.mjs                 print every check and fail on a regression from
//                                          test/fixtures/baseline/expected.json
//   node test/baseline.mjs --record        write the current results as expected.json
//   node test/baseline.mjs --pass <name>   also require that check to pass (repeatable)
// The browser is KS_HOST (default out/ks-serve), with ks-engine and assets beside it.
import {spawn} from 'node:child_process';
import {readFileSync, writeFileSync} from 'node:fs';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {once} from 'node:events';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const expectedFile = join(here, 'fixtures/baseline/expected.json');
const args = process.argv.slice(2);
const wants = (flag) => args.flatMap((a, i) => a === flag ? [args[i + 1]] : []);
const deps = process.env.KITESURF_TEST_DEPS ?? join(process.env.HOME, '.cache/kitesurf-goose-deps');
const {chromium} = createRequire(deps + '/')('playwright-core');

// name: [web-features id, async function body returning true or a reason]
const checks = {
  'iterator-includes': ['iterator-includes', `
    const it = () => [1, 2, NaN, 3].values();
    if (typeof Iterator.prototype.includes !== 'function') return 'no Iterator.prototype.includes';
    return it().includes(2) && it().includes(NaN) && !it().includes(4) || 'wrong results';`],
  'iterator-join': ['iterator-join', `
    if (typeof Iterator.prototype.join !== 'function') return 'no Iterator.prototype.join';
    return [1, 2, 3].values().join() === '1,2,3' && [1, 2].values().join('-') === '1-2' && [].values().join('x') === '' || 'wrong results';`],
  'iterator-zip': ['iterator-zip-zipkeyed', `
    if (typeof Iterator.zip !== 'function' || typeof Iterator.zipKeyed !== 'function') return 'missing';
    const a = JSON.stringify(Array.from(Iterator.zip([[1, 2, 3], ['a', 'b']])));
    const b = JSON.stringify(Array.from(Iterator.zip([[1], [2, 3]], {mode: 'longest', padding: [0, 9]})));
    const c = JSON.stringify(Array.from(Iterator.zipKeyed({x: [1, 2], y: [3, 4]})));
    if (a !== '[[1,"a"],[2,"b"]]') return 'zip ' + a;
    if (b !== '[[1,2],[0,3]]') return 'zip longest ' + b;
    if (c !== '[{"x":1,"y":3},{"x":2,"y":4}]') return 'zipKeyed ' + c;
    let threw = false; try { Array.from(Iterator.zip([[1], [2, 3]], {mode: 'strict'})); } catch (e) { threw = e instanceof TypeError; }
    return threw || 'strict mode did not throw TypeError';`],
  'close-watcher': ['closewatcher', `
    if (typeof CloseWatcher !== 'function') return 'no CloseWatcher';
    const w = new CloseWatcher(); let closed = 0; w.onclose = () => closed++;
    w.addEventListener('close', () => closed++);
    w.close(); w.close();
    const w2 = new CloseWatcher(); let c2 = 0; w2.onclose = () => c2++; w2.destroy(); w2.close();
    return closed === 2 && c2 === 0 && typeof w.requestClose === 'function' || 'close events ' + closed + ' ' + c2;`],
  'reporting-observer': ['reporting', `
    if (typeof ReportingObserver !== 'function') return 'no ReportingObserver';
    const o = new ReportingObserver(() => {}, {buffered: true});
    o.observe(); const r = o.takeRecords(); o.disconnect();
    return Array.isArray(r) || 'takeRecords is not an array';`],
  'global-privacy-control': ['gpc', `
    return typeof navigator.globalPrivacyControl === 'boolean' && 'globalPrivacyControl' in Navigator.prototype || 'missing';`],
  'autocorrect': ['autocorrect', `
    const i = document.createElement('input');
    if (!('autocorrect' in HTMLElement.prototype)) return 'missing';
    if (i.autocorrect !== true) return 'default ' + i.autocorrect;
    i.autocorrect = false;
    if (i.getAttribute('autocorrect') !== 'off') return 'set false gives ' + i.getAttribute('autocorrect');
    i.setAttribute('autocorrect', 'on');
    return i.autocorrect === true || 'attribute on not reflected';`],
  'spellcheck': ['spellcheck', `
    const d = document.createElement('div');
    if (!('spellcheck' in HTMLElement.prototype)) return 'missing';
    d.spellcheck = false;
    if (d.getAttribute('spellcheck') !== 'false') return 'set false gives ' + d.getAttribute('spellcheck');
    d.setAttribute('spellcheck', 'true');
    return d.spellcheck === true || 'attribute true not reflected';`],
  'parse-html-unsafe': ['parse-html-unsafe', `
    if (typeof Document.parseHTMLUnsafe !== 'function') return 'missing';
    const d = Document.parseHTMLUnsafe('<p id=a>x</p><div><template shadowrootmode=open><b>s</b></template></div>');
    if (!(d instanceof Document) || d === document) return 'not a new Document';
    if (d.getElementById('a')?.textContent !== 'x') return 'content not parsed';
    return d.querySelector('div').shadowRoot?.querySelector('b')?.textContent === 's' || 'declarative shadow root not attached';`],
  'custom-state-set': ['state', `
    if (typeof CustomStateSet !== 'function') return 'no CustomStateSet';
    const name = 'x-state-' + Math.random().toString(36).slice(2);
    let internals; customElements.define(name, class extends HTMLElement { constructor() { super(); internals = this.attachInternals(); } });
    const e = document.createElement(name); document.body.append(e);
    if (!(internals.states instanceof CustomStateSet)) return 'states is not a CustomStateSet';
    internals.states.add('open');
    if (!internals.states.has('open') || !e.matches(':state(open)')) return ':state(open) does not match';
    internals.states.delete('open');
    return !e.matches(':state(open)') || ':state(open) still matches after delete';`],
  'element-internals-aria': ['aria-attribute-reflection', `
    const name = 'x-aria-' + Math.random().toString(36).slice(2);
    let internals; customElements.define(name, class extends HTMLElement { constructor() { super(); internals = this.attachInternals(); } });
    const e = document.createElement(name);
    if (!('ariaLabel' in ElementInternals.prototype) || !('role' in ElementInternals.prototype)) return 'missing';
    internals.role = 'button'; internals.ariaLabel = 'Go'; internals.ariaPressed = 'true';
    if (e.getAttribute('aria-label') !== null) return 'must not set attributes on the host';
    return internals.role === 'button' && internals.ariaLabel === 'Go' && internals.ariaPressed === 'true' || 'values not kept';`],
  'mutation-record-idl': ['mutationobserver', `
    const names = ['type', 'target', 'addedNodes', 'removedNodes', 'previousSibling', 'nextSibling', 'attributeName', 'attributeNamespace', 'oldValue'];
    const missing = names.filter((n) => !(n in MutationRecord.prototype));
    if (missing.length) return 'not on MutationRecord.prototype: ' + missing.join(' ');
    const d = document.createElement('div'); const o = new MutationObserver(() => {}); o.observe(d, {attributes: true, childList: true});
    d.setAttribute('a', '1'); d.append('t'); const r = o.takeRecords();
    return r.length === 2 && r[0].attributeName === 'a' && r[1].addedNodes.length === 1 && !Object.hasOwn(r[0], 'type') || 'records wrong';`],
  'link-image-srcset': ['preloading-responsive-images', `
    const l = document.createElement('link');
    l.imageSrcset = 'a.png 1x, b.png 2x'; l.imageSizes = '50vw';
    return l.getAttribute('imagesrcset') === 'a.png 1x, b.png 2x' && l.getAttribute('imagesizes') === '50vw' && 'imageSrcset' in HTMLLinkElement.prototype || 'not reflected';`],
  'preserves-pitch': ['preserves-pitch', `
    const a = document.createElement('audio');
    if (!('preservesPitch' in HTMLMediaElement.prototype)) return 'missing';
    if (a.preservesPitch !== true) return 'default ' + a.preservesPitch;
    a.preservesPitch = false; return a.preservesPitch === false || 'not settable';`],
  'paint-timing': ['paint-timing', `
    if (typeof PerformancePaintTiming !== 'function') return 'no PerformancePaintTiming';
    document.body.append(Object.assign(document.createElement('p'), {textContent: 'painted'}));
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    await new Promise((r) => setTimeout(r, 100));
    const e = performance.getEntriesByType('paint');
    const names = e.map((x) => x.name).sort().join(',');
    if (names !== 'first-contentful-paint,first-paint') return 'paint entries: ' + names;
    if (!(e[0] instanceof PerformancePaintTiming) || e[0].entryType !== 'paint' || !(e[0].startTime > 0)) return 'entry fields';
    const seen = await new Promise((r) => { new PerformanceObserver((l) => r(l.getEntries().length)).observe({type: 'paint', buffered: true}); setTimeout(() => r(0), 500); });
    return seen === 2 || 'buffered observer saw ' + seen;`],
  'server-timing': ['server-timing', `
    if (typeof PerformanceServerTiming !== 'function') return 'no PerformanceServerTiming';
    const nav = performance.getEntriesByType('navigation')[0];
    const st = nav && nav.serverTiming;
    if (!Array.isArray(st) || st.length !== 2) return 'navigation serverTiming ' + JSON.stringify(st);
    return st[0] instanceof PerformanceServerTiming && st[0].name === 'db' && st[0].duration === 53 && st[0].description === 'query' && st[1].name === 'cache' && st[1].duration === 0 || 'values ' + JSON.stringify(st.map((x) => [x.name, x.duration, x.description]));`],
  'view-transition-interface': ['view-transitions', `
    if (typeof ViewTransition !== 'function') return 'no ViewTransition';
    const t = document.startViewTransition(() => {});
    if (!(t instanceof ViewTransition)) return 'startViewTransition result is not a ViewTransition';
    if (!(t.finished instanceof Promise) || !(t.ready instanceof Promise) || !(t.updateCallbackDone instanceof Promise) || typeof t.skipTransition !== 'function') return 'members';
    await t.updateCallbackDone; return true;`],
  'content-visibility-event': ['content-visibility', `
    if (typeof ContentVisibilityAutoStateChangeEvent !== 'function') return 'missing';
    const e = new ContentVisibilityAutoStateChangeEvent('contentvisibilityautostatechange', {skipped: true});
    return e.skipped === true && e instanceof Event && new ContentVisibilityAutoStateChangeEvent('x').skipped === false || 'skipped wrong';`],
  'video-playback-quality': ['media-playback-quality', `
    const v = document.createElement('video');
    if (typeof v.getVideoPlaybackQuality !== 'function' || typeof VideoPlaybackQuality !== 'function') return 'missing';
    const q = v.getVideoPlaybackQuality();
    return q instanceof VideoPlaybackQuality && q.droppedVideoFrames === 0 && q.totalVideoFrames === 0 && typeof q.creationTime === 'number' || 'fields wrong';`],
  'bitmap-renderer': ['imagebitmaprenderingcontext', `
    if (typeof ImageBitmapRenderingContext !== 'function') return 'no ImageBitmapRenderingContext';
    const src = document.createElement('canvas'); src.width = src.height = 4;
    const sx = src.getContext('2d'); sx.fillStyle = 'rgb(255, 0, 0)'; sx.fillRect(0, 0, 4, 4);
    const bm = await createImageBitmap(src);
    const c = document.createElement('canvas'); c.width = c.height = 4;
    const ctx = c.getContext('bitmaprenderer');
    if (!(ctx instanceof ImageBitmapRenderingContext) || ctx.canvas !== c) return 'getContext("bitmaprenderer") wrong';
    ctx.transferFromImageBitmap(bm);
    if (bm.width !== 0) return 'the ImageBitmap was not detached';
    const out = document.createElement('canvas'); out.width = out.height = 4;
    const ox = out.getContext('2d'); ox.drawImage(c, 0, 0);
    const px = ox.getImageData(1, 1, 1, 1).data;
    if (px[0] !== 255 || px[1] !== 0 || px[3] !== 255) return 'canvas shows ' + Array.from(px);
    ctx.transferFromImageBitmap(null);
    ox.clearRect(0, 0, 4, 4); ox.drawImage(c, 0, 0);
    return ox.getImageData(1, 1, 1, 1).data[3] === 0 || 'transferFromImageBitmap(null) did not clear';`],
  'offscreen-transfer': ['offscreen-canvas', `
    const c = document.createElement('canvas'); c.width = 8; c.height = 6; document.body.append(c);
    if (typeof c.transferControlToOffscreen !== 'function') return 'no transferControlToOffscreen';
    const off = c.transferControlToOffscreen();
    if (!(off instanceof OffscreenCanvas) || off.width !== 8 || off.height !== 6) return 'wrong OffscreenCanvas';
    let again = ''; try { c.transferControlToOffscreen(); } catch (e) { again = e.name; }
    if (again !== 'InvalidStateError') return 'second transfer: ' + (again || 'no error');
    let ctxErr = ''; try { c.getContext('2d'); } catch (e) { ctxErr = e.name; }
    if (ctxErr !== 'InvalidStateError') return 'getContext after transfer: ' + (ctxErr || 'no error');
    const ox = off.getContext('2d'); ox.fillStyle = 'rgb(0, 0, 255)'; ox.fillRect(0, 0, 8, 6);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const out = document.createElement('canvas'); out.width = 8; out.height = 6;
    const px = out.getContext('2d'); px.drawImage(c, 0, 0);
    const d = px.getImageData(2, 2, 1, 1).data;
    return d[2] === 255 && d[3] === 255 || 'placeholder canvas shows ' + Array.from(d);`],
  'storage-access': ['storage-access', `
    if (typeof document.hasStorageAccess !== 'function' || typeof document.requestStorageAccess !== 'function') return 'missing';
    const p = document.hasStorageAccess();
    if (!(p instanceof Promise)) return 'hasStorageAccess is not a promise';
    if (await p !== true) return 'top-level document has no storage access';
    await document.requestStorageAccess();
    const d = new DOMParser().parseFromString('<p>', 'text/html');
    let name = ''; try { await d.hasStorageAccess(); } catch (e) { name = e.name; }
    return name === 'InvalidStateError' || 'a document that is not fully active: ' + (name || 'resolved');`],
  'html-element-idl': ['source', `
    const s = document.createElement('source');
    if (!('width' in s) || !('height' in s)) return 'no HTMLSourceElement width/height';
    s.setAttribute('width', '40'); s.height = 30;
    if (s.width !== 40 || s.getAttribute('height') !== '30') return 'source width/height do not reflect';
    const m = document.createElement('map'); m.innerHTML = '<area><div><area></div><a></a>';
    const areas = m.areas;
    if (!(areas instanceof HTMLCollection) || areas.length !== 2) return 'map.areas ' + (areas && areas.length);
    m.append(document.createElement('area'));
    if (areas.length !== 3) return 'map.areas is not live';
    if (typeof HTMLScriptElement.supports !== 'function') return 'no HTMLScriptElement.supports';
    if (!HTMLScriptElement.supports('classic') || !HTMLScriptElement.supports('module') || HTMLScriptElement.supports('text/javascript') || HTMLScriptElement.supports('nonsense')) return 'HTMLScriptElement.supports wrong';
    const i = document.createElement('input'); i.type = 'file';
    return Array.isArray(i.webkitEntries) && i.webkitEntries.length === 0 || 'no webkitEntries';`],
  'svg-mathml-idl': ['autofocus', `
    const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    const mi = document.createElementNS('http://www.w3.org/1998/Math/MathML', 'mi');
    for (const [n, e] of [['SVGElement', g], ['MathMLElement', mi]]) {
      if (!('autofocus' in e) || !('nonce' in e)) return n + ' lacks autofocus or nonce';
      if (e.autofocus !== false) return n + ' autofocus default';
      e.autofocus = true; if (!e.hasAttribute('autofocus')) return n + ' autofocus does not reflect';
      e.setAttribute('nonce', 'abc'); if (e.nonce !== 'abc') return n + ' nonce ' + e.nonce;
    }
    const im = document.createElementNS('http://www.w3.org/2000/svg', 'image');
    if (!('decoding' in im)) return 'no SVGImageElement.decoding';
    im.setAttribute('decoding', 'ASYNC'); if (im.decoding !== 'async') return 'decoding ' + im.decoding;
    im.setAttribute('decoding', 'bogus'); return im.decoding === 'auto' || 'decoding invalid value ' + im.decoding;`],
  'date-to-temporal-instant': ['temporal', `
    if (typeof Date.prototype.toTemporalInstant !== 'function') return 'missing';
    const i = new Date(1700000000123).toTemporalInstant();
    if (!(i instanceof Temporal.Instant) || i.epochMilliseconds !== 1700000000123) return 'wrong instant';
    let e = ''; try { new Date(NaN).toTemporalInstant(); } catch (x) { e = x.name; }
    return e === 'RangeError' || 'invalid date: ' + (e || 'no error');`],
  'wake-lock-sentinel': ['screen-wake-lock', `
    if (typeof WakeLockSentinel !== 'function' || typeof WakeLock !== 'function') return 'missing';
    const s = await navigator.wakeLock.request('screen');
    if (!(s instanceof WakeLockSentinel) || s.type !== 'screen' || s.released !== false) return 'wrong sentinel';
    let fired = 0; s.onrelease = () => fired++;
    await s.release(); await s.release();
    if (s.released !== true || fired !== 1) return 'release: released ' + s.released + ', events ' + fired;
    let e = ''; try { await navigator.wakeLock.request('bogus'); } catch (x) { e = x.name; }
    return e === 'TypeError' || 'bad type: ' + (e || 'no error');`],
  'gamepad-interfaces': ['gamepad', `
    for (const n of ['Gamepad', 'GamepadButton', 'GamepadEvent']) if (typeof window[n] !== 'function') return 'no ' + n;
    let e = ''; try { new Gamepad(); } catch (x) { e = x.name; }
    if (e !== 'TypeError') return 'Gamepad is constructible';
    if (Object.getPrototypeOf(GamepadEvent.prototype) !== Event.prototype || !('gamepad' in GamepadEvent.prototype)) return 'GamepadEvent is not an Event with a gamepad attribute';
    for (const k of ['id', 'index', 'connected', 'timestamp', 'mapping', 'axes', 'buttons']) if (!(k in Gamepad.prototype)) return 'Gamepad lacks ' + k;
    for (const k of ['pressed', 'touched', 'value']) if (!(k in GamepadButton.prototype)) return 'GamepadButton lacks ' + k;
    if (!('ongamepadconnected' in window) || !('ongamepaddisconnected' in window)) return 'no gamepad event handlers';
    const pads = navigator.getGamepads();
    return Array.isArray(pads) && pads.every((p) => p === null) || 'getGamepads wrong';`],
  'media-timeranges': ['video', `
    const v = document.createElement('video');
    for (const k of ['buffered', 'played', 'seekable']) {
      const r = v[k];
      if (!(r instanceof TimeRanges) || r.length !== 0) return k + ' is not an empty TimeRanges';
      let e = ''; try { r.start(0); } catch (x) { e = x.name; }
      if (e !== 'IndexSizeError') return k + '.start(0) on empty ranges: ' + (e || 'no error');
    }
    if (v.defaultPlaybackRate !== 1) return 'defaultPlaybackRate ' + v.defaultPlaybackRate;
    let rc = 0; v.onratechange = () => rc++;
    v.defaultPlaybackRate = 2;
    await new Promise((r) => setTimeout(r, 50));
    if (v.defaultPlaybackRate !== 2 || rc !== 1) return 'defaultPlaybackRate set: ' + v.defaultPlaybackRate + ', ratechange ' + rc;
    return true;`],
};

const page = `<!doctype html><title>baseline</title><body>`;
const server = createServer((req, res) => {
  res.writeHead(200, {'Content-Type': 'text/html', 'Server-Timing': 'db;dur=53;desc="query", cache', 'Cache-Control': 'no-store'});
  res.end(page);
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const url = 'http://127.0.0.1:' + server.address().port + '/';

const hostPath = resolve(process.env.KS_HOST ?? 'out/ks-serve'), dir = dirname(hostPath);
const host = spawn(hostPath, ['--engine', join(dir, 'ks-engine'), '--assets', join(dir, 'assets'), '--port', '0'],
  {cwd: dir, stdio: ['ignore', 'pipe', 'inherit']});
let browser;
const result = {};
try {
  const [out] = await once(host.stdout, 'data', {signal: AbortSignal.timeout(10000)});
  browser = await chromium.connectOverCDP(/ws:\S+/.exec(out)[0]);
  for (const [name, [, body]] of Object.entries(checks)) {
    const p = await browser.newPage();
    try {
      await p.goto(url, {timeout: 30000});
      const r = await p.evaluate(`(async () => { ${body} })()`);
      result[name] = r === true ? 'pass' : String(r);
    } catch (e) {
      result[name] = 'error: ' + String(e.message).split('\n')[0];
    }
    await p.close().catch(() => {});
  }
} finally {
  await browser?.close().catch(() => {});
  host.kill();
  server.close();
}

const passing = Object.values(result).filter((r) => r === 'pass').length;
for (const [name, r] of Object.entries(result)) console.log(`${r === 'pass' ? 'ok  ' : 'no  '}${name} (${checks[name][0]})${r === 'pass' ? '' : ': ' + r}`);
console.log(`baseline: ${passing}/${Object.keys(checks).length} checks pass`);
if (args.includes('--record')) {
  writeFileSync(expectedFile, JSON.stringify(result, null, 1) + '\n');
  console.log('recorded', expectedFile);
  process.exit(0);
}
const problems = [];
const expected = JSON.parse(readFileSync(expectedFile, 'utf8'));
for (const [name, r] of Object.entries(expected)) if (r === 'pass' && result[name] !== 'pass') problems.push(`${name} passed in expected.json and now fails: ${result[name]}`);
for (const name of wants('--pass')) {
  if (!(name in checks)) problems.push(`no check named ${name}`);
  else if (result[name] !== 'pass') problems.push(`${name} must pass: ${result[name]}`);
}
for (const p of problems) console.log('FAIL ' + p);
console.log(problems.length ? 'FAIL baseline' : 'PASS baseline');
process.exit(problems.length ? 1 : 0);
