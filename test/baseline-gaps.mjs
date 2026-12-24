// One behaviour check for each older Baseline feature that Goose Surf lacked when this was written.
// A check's code runs in a page and returns true, or what is wrong. Each passes in Chromium.
//   node test/baseline-gaps.mjs [<name>...]                     run these checks, or all
//   node test/baseline-gaps.mjs --chromium <path> [<name>...]   the same in this Chromium
// The browser is KS_HOST (default out/ks-serve), playwright-core comes from KITESURF_TEST_DEPS.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';

const checks = {
  'custom-state-set': `
    if (typeof CustomStateSet !== 'function') return 'no CustomStateSet';
    const name = 'x-state-' + Math.random().toString(36).slice(2);
    let internals; customElements.define(name, class extends HTMLElement { constructor() { super(); internals = this.attachInternals(); } });
    const e = document.createElement(name); document.body.append(e);
    if (!(internals.states instanceof CustomStateSet)) return 'states is not a CustomStateSet';
    internals.states.add('open');
    if (!internals.states.has('open') || !e.matches(':state(open)')) return ':state(open) does not match';
    internals.states.delete('open');
    return !e.matches(':state(open)') || ':state(open) still matches after delete';`,
  'parse-html-unsafe': `
    if (typeof Document.parseHTMLUnsafe !== 'function') return 'missing';
    const d = Document.parseHTMLUnsafe('<p id=a>x</p><div><template shadowrootmode=open><b>s</b></template></div>');
    if (!(d instanceof Document) || d === document) return 'not a new Document';
    if (d.getElementById('a')?.textContent !== 'x') return 'content not parsed';
    return d.querySelector('div').shadowRoot?.querySelector('b')?.textContent === 's' || 'declarative shadow root not attached';`,
  'element-internals-aria': `
    const name = 'x-aria-' + Math.random().toString(36).slice(2);
    let internals; customElements.define(name, class extends HTMLElement { constructor() { super(); internals = this.attachInternals(); } });
    const e = document.createElement(name);
    if (!('ariaLabel' in ElementInternals.prototype) || !('role' in ElementInternals.prototype)) return 'missing';
    internals.role = 'button'; internals.ariaLabel = 'Go'; internals.ariaPressed = 'true';
    if (e.getAttribute('aria-label') !== null) return 'must not set attributes on the host';
    return internals.role === 'button' && internals.ariaLabel === 'Go' && internals.ariaPressed === 'true' || 'values not kept';`,
  'mutation-record-idl': `
    const names = ['type', 'target', 'addedNodes', 'removedNodes', 'previousSibling', 'nextSibling', 'attributeName', 'attributeNamespace', 'oldValue'];
    const missing = names.filter((n) => !(n in MutationRecord.prototype));
    if (missing.length) return 'not on MutationRecord.prototype: ' + missing.join(' ');
    const d = document.createElement('div'); const o = new MutationObserver(() => {}); o.observe(d, {attributes: true, childList: true});
    d.setAttribute('a', '1'); d.append('t'); const r = o.takeRecords();
    return r.length === 2 && r[0].attributeName === 'a' && r[1].addedNodes.length === 1 && !Object.hasOwn(r[0], 'type') || 'records wrong';`,
  'spellcheck': `
    const d = document.createElement('div');
    if (!('spellcheck' in HTMLElement.prototype)) return 'missing';
    d.spellcheck = false;
    if (d.getAttribute('spellcheck') !== 'false') return 'set false gives ' + d.getAttribute('spellcheck');
    d.setAttribute('spellcheck', 'true');
    return d.spellcheck === true || 'attribute true not reflected';`,
  'paint-timing': `
    if (typeof PerformancePaintTiming !== 'function') return 'no PerformancePaintTiming';
    document.body.append(Object.assign(document.createElement('p'), {textContent: 'painted'}));
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    await new Promise((r) => setTimeout(r, 100));
    const e = performance.getEntriesByType('paint');
    const names = e.map((x) => x.name).sort().join(',');
    if (names !== 'first-contentful-paint,first-paint') return 'paint entries: ' + names;
    if (!(e[0] instanceof PerformancePaintTiming) || e[0].entryType !== 'paint' || !(e[0].startTime > 0)) return 'entry fields';
    const seen = await new Promise((r) => { new PerformanceObserver((l) => r(l.getEntries().length)).observe({type: 'paint', buffered: true}); setTimeout(() => r(0), 500); });
    return seen === 2 || 'buffered observer saw ' + seen;`,
  'server-timing': `
    if (typeof PerformanceServerTiming !== 'function') return 'no PerformanceServerTiming';
    const nav = performance.getEntriesByType('navigation')[0];
    const st = nav && nav.serverTiming;
    if (!Array.isArray(st) || st.length !== 2) return 'navigation serverTiming ' + JSON.stringify(st);
    return st[0] instanceof PerformanceServerTiming && st[0].name === 'db' && st[0].duration === 53 && st[0].description === 'query' && st[1].name === 'cache' && st[1].duration === 0 || 'values ' + JSON.stringify(st.map((x) => [x.name, x.duration, x.description]));`,
  'content-visibility-event': `
    if (typeof ContentVisibilityAutoStateChangeEvent !== 'function') return 'missing';
    const e = new ContentVisibilityAutoStateChangeEvent('contentvisibilityautostatechange', {skipped: true});
    return e.skipped === true && e instanceof Event && new ContentVisibilityAutoStateChangeEvent('x').skipped === false || 'skipped wrong';`,
  'bitmap-renderer': `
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
    return ox.getImageData(1, 1, 1, 1).data[3] === 0 || 'transferFromImageBitmap(null) did not clear';`,
  'offscreen-transfer': `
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
    return d[2] === 255 && d[3] === 255 || 'placeholder canvas shows ' + Array.from(d);`,
  'storage-access': `
    if (typeof document.hasStorageAccess !== 'function' || typeof document.requestStorageAccess !== 'function') return 'missing';
    const p = document.hasStorageAccess();
    if (!(p instanceof Promise)) return 'hasStorageAccess is not a promise';
    if (await p !== true) return 'top-level document has no storage access';
    await document.requestStorageAccess();
    const d = new DOMParser().parseFromString('<p>', 'text/html');
    let name = ''; try { await d.hasStorageAccess(); } catch (e) { name = e.name; }
    return name === 'InvalidStateError' || 'a document that is not fully active: ' + (name || 'resolved');`,
  'svg-mathml-idl': `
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
    im.setAttribute('decoding', 'bogus'); return im.decoding === 'auto' || 'decoding invalid value ' + im.decoding;`,
  'media-timeranges': `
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
    return true;`,
  'html-element-idl': `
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
    return Array.isArray(i.webkitEntries) && i.webkitEntries.length === 0 || 'no webkitEntries';`,
};

const args = process.argv.slice(2);
const at = args.indexOf('--chromium');
const chromiumPath = at < 0 ? '' : args.splice(at, 2)[1];
const names = args.length ? args : Object.keys(checks);
const unknown = names.filter(n => !Object.hasOwn(checks, n));
if (unknown.length) {
  console.log(`FAIL no check named ${unknown.join(', ')}`);
  process.exit(2);
}

const server = createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store', 'Server-Timing': 'db;dur=53;desc="query", cache' });
  res.end('<!doctype html><title>gaps</title><body>');
}).listen(0, '127.0.0.1');
await once(server, 'listening');

const { chromium } = createRequire(`${resolve(process.env.KITESURF_TEST_DEPS ?? 'examples')}/`)('playwright-core');
let host, browser;
const failed = [];
const stop = async () => {
  await Promise.race([browser?.close().catch(() => {}), new Promise(r => setTimeout(r, 2000))]);
  host?.kill('SIGKILL');
};
const start = async () => {
  if (chromiumPath) return void (browser = await chromium.launch({ executablePath: chromiumPath }));
  const bin = resolve(process.env.KS_HOST ?? 'out/ks-serve'), dir = dirname(bin);
  host = spawn(bin, ['--engine', join(dir, 'ks-engine'), '--assets', join(dir, 'assets'), '--port', '0'], { cwd: dir, stdio: ['ignore', 'pipe', 'inherit'] });
  const [line] = await once(host.stdout, 'data', { signal: AbortSignal.timeout(10000) });
  browser = await chromium.connectOverCDP(/ws:\S+/.exec(line)[0]);
};
// A feature may crash or hang the browser: the next check then gets a new one.
const newPage = async () => {
  const late = () => new Promise((_, no) => setTimeout(() => no(new Error('no page')), 10000).unref());
  try { return await Promise.race([browser.newPage(), late()]); }
  catch { await stop(); await start(); return await Promise.race([browser.newPage(), late()]); }
};
try {
  await start();
  for (const name of names) {
    const body = checks[name];
    const p = await newPage();
    let wrong = '';
    try {
      await p.goto(`http://127.0.0.1:${server.address().port}/`, { timeout: 10000 });
      let timer;
      const said = await Promise.race([
        p.evaluate(`(async () => { ${body} })()`),
        new Promise((_, no) => { timer = setTimeout(() => no(new Error('timed out after 10 s')), 10000); }),
      ]).finally(() => clearTimeout(timer));
      if (said !== true) throw new Error(`CHECK ${said}`);
    } catch (e) {
      wrong = e.message.split('\n')[0].replace(/^.*?CHECK /, '').slice(0, 200) || 'failed';
      failed.push(name);
    }
    console.log(wrong ? `FAIL ${name}: ${wrong}` : `ok   ${name}`);
    await Promise.race([p.close().catch(() => {}), new Promise(r => setTimeout(r, 2000))]);
  }
} finally {
  await stop();
  server.close();
}
console.log(`${names.length - failed.length} of ${names.length} work${failed.length ? `; not: ${failed.join(' ')}` : ''}`);
process.exit(failed.length ? 1 : 0);
