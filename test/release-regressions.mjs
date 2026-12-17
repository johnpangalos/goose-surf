// Exercise the same page and local HTTP server through either shipping host
// (KS_HOST) or the development host. See also test/playwright-features.mjs.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { gzipSync } from 'node:zlib';
import { rawFetch } from '../host/raw-http.mjs';
import { HttpCache } from '../host/network.mjs';

const deps = process.env.KITESURF_TEST_DEPS ?? process.env.HOME + '/.cache/kitesurf-goose-deps';
const { chromium } = createRequire(deps + '/')('playwright-core');
const cache = new HttpCache();
const url = 'http://localhost/stale';
cache.store(url, 200, 'OK', [['Date', new Date(Date.now() - 3600000).toUTCString()],
  ['Cache-Control','max-age=60'],['Set-Cookie','a=1']], [], Buffer.from('ok'));
const entry = cache.lookup(url, []);
assert.equal(cache.isFresh(entry), false);
assert.equal(entry.headers.some(([k]) => k.toLowerCase() === 'set-cookie'), false);
cache.store(url, 304, 'Not Modified', [['Cache-Control','max-age=60']], [], Buffer.alloc(0));
assert.equal(cache.lookup(url, []), entry);

let submissions = 0, version = 0;
const beacons = [];
const mediaRequests = [];
const site = createServer((req, res) => {
  if (req.url === '/submit') {
    req.resume();
    req.on('end', () => {
      submissions++;
      res.writeHead(200, ['Content-Length','2','Content-Length','2']);
      res.end('ok');
    });
  } else if (req.url === '/data') {
    const current = version++ ? 'UVWXYZ' : 'abcdef';
    res.setHeader('Cache-Control', 'max-age=300');
    res.setHeader('ETag', '"' + current + '"');
    if (req.headers.range && (!req.headers['if-range'] || req.headers['if-range'] === res.getHeader('ETag'))) {
      const [,start,end] = /bytes=(\d+)-(\d*)/.exec(req.headers.range);
      res.writeHead(206, { 'Content-Range': 'bytes ' + start + '-' + (end || 5) + '/6' });
      res.end(current.slice(+start, +(end || 5) + 1));
    } else res.end(current);
  } else if (req.url === '/compressed') {
    res.writeHead(200, { 'Content-Encoding': 'gzip', 'Transfer-Encoding': 'chunked', Connection: 'close' });
    res.end(gzipSync('chunked response'));
  } else if (req.url === '/poster.png' || req.url === '/movie.mp4') {
    mediaRequests.push(req.url);
    res.writeHead(404);
    res.end();
  } else if (req.url === '/video') {
    res.setHeader('Content-Type', 'text/html');
    res.end('<!doctype html><video src="/movie.mp4" poster="/poster.png"></video>');
  } else if (req.url.startsWith('/beacon')) {
    beacons.push(req.url);
    res.end();
  } else {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end('<!doctype html><body><input><iframe></iframe></body>');
  }
});
site.listen(0, '127.0.0.1');
await once(site, 'listening');
const base = 'http://127.0.0.1:' + site.address().port;
const native = process.env.KS_HOST;
const host = spawn(native || process.execPath, [...(native ? [] : ['host/ks-serve.mjs']), '--port', '0'],
  { stdio: ['ignore','pipe','inherit'] });
let browser;
try {
  const [line] = await once(host.stdout, 'data');
  const raw = await rawFetch(base + '/compressed');
  const chunks = [];
  for await (const chunk of raw.body) chunks.push(chunk);
  assert.equal(Buffer.concat(chunks).toString(), 'chunked response');
  browser = await chromium.connectOverCDP(/ws:\S+/.exec(String(line))[0]);
  const page = await browser.newPage();
  await page.goto(base);
  const responses = await page.evaluate(async () => {
    await fetch('/submit', { method:'POST', body:'once' }).catch(() => {});
    const read = async headers => {
      const r = await fetch('/data', { headers });
      return [r.status, await r.text()];
    };
    return [await read({ Range:'bytes=0-2' }), await read(), await read()];
  });
  assert.equal(submissions, 1);
  assert.deepEqual(responses, [[206,'abc'],[200,'UVWXYZ'],[200,'UVWXYZ']]);
  assert.equal(version, 2);
  console.log('HTTP cache, range reads and POST delivery passed');
  const values = await page.evaluate(async () => {
    const results = [];
    const read = async f => { try { results.push(await f()); } catch (e) { results.push(e.name + ': ' + e.message); } };
    await read(() => new Temporal.ZonedDateTime(0n, '+02:00').toString());
    await read(() => new Temporal.ZonedDateTime(0n, 'America/New_York').toString());
    await read(() => String(new Temporal.PlainDate(2025,1,1).toZonedDateTime({timeZone:'+00:00',plainTime:'12:34:56.123456789'})));
    await read(() => { try { new Temporal.PlainDate(2025,2); } catch (e) { return e.name; } });
    await read(() => new Intl.DateTimeFormat('en-u-ca-islamic-civil').resolvedOptions().calendar);
    await read(() => { const a = new Uint8Array(4); return Crypto.prototype.getRandomValues.call(frames[0].crypto, a) === a; });
    await read(() => { let i = 0; try { new Blob({[Symbol.iterator]() { return {next() { return i++ ? {done:true} : 42; }}; }}); } catch (e) { return e.name; } });
    // Async sequence conversion requires an object, even for an iterable string.
    await read(() => { try { ReadableStream.from('abc'); } catch (e) { return e.name; } });
    await read(async () => { const out = []; for await (const x of ReadableStream.from(Object('abc'))) out.push(x); return out.join(''); });
    await read(async () => {
      const mod = text => URL.createObjectURL(new Blob([text], {type:'text/javascript'}));
      const a = mod('export const x = 1;');
      const b = mod('export * from "' + a + '"; export const x = 2;');
      return (await import(mod('export * from "' + b + '";'))).x;
    });
    await read(async () => (await import('data:text/javascript,' + encodeURIComponent('import x from "data:application/json,1"\nwith {type:"json"};export default x;'))).default);
    await read(() => new Promise((resolve,reject) => {
      const db = indexedDB.open('order');
      db.onupgradeneeded = () => {
        const store = db.result.createObjectStore('rows');
        store.createIndex('group','group');
        store.add({group:1}, 10);
        store.add({group:1}, 20);
        store.add({group:2}, 30);
      };
      db.onsuccess = () => {
        const index = db.result.transaction('rows').objectStore('rows').index('group');
        const req = index.getAllRecords({direction:'prevunique'});
        req.onsuccess = () => resolve(req.result.map(r => r.primaryKey));
        req.onerror = () => reject(req.error);
      };
      db.onerror = () => reject(db.error);
    }));
    return results;
  });
  assert.deepEqual(values, ['1970-01-01T02:00:00+02:00[+02:00]', '1969-12-31T19:00:00-05:00[America/New_York]',
    '2025-01-01T12:34:56.123456789+00:00[+00:00]', 'RangeError', 'islamic-civil', true, 'TypeError', 'TypeError', 'abc', 2, 1, [30,10]]);
  console.log('Temporal, cross-frame receivers, iterators, modules and IDB passed');
  const extra = await page.evaluate(async () => {
    const mod = text => URL.createObjectURL(new Blob([text], {type:'text/javascript'}));
    const a = mod('export const x = 1;');
    const b = mod('export * from "' + a + '";');
    const c = mod('export {x} from "' + b + '";');
    const diamond = mod('export * from "' + a + '"; export * from "' + c + '";');
    const reader = await import(mod('import {x} from "' + diamond + '"; export default x;'));
    const other = mod('export const x = 2;');
    const conflict = await import(mod('export * from "' + a + '"; export * from "' + other + '";'));
    const xml = src => new DOMParser().parseFromString(src, 'application/xml').documentElement;
    const root = xml('<!DOCTYPE root [<!ENTITY item "<b>one</b>"><!ENTITY pair "&item;&item;">]><root>&amp;&pair;&item;!</root>');
    const invalid = xml('<!DOCTYPE root [<!ENTITY item "<b>">]><root>&item;</b></root>');
    const image = new ImageData(2, 1, {pixelFormat:'rgba-float16',colorSpace:'display-p3'});
    image.data.set([0, 0.5, 1, 1, -0.5, 2, 0.25, 1]);
    const channel = new MessageChannel();
    const roundtrip = new Promise((resolve, reject) => {
      channel.port1.onmessage = e => resolve(e.data);
      channel.port1.onmessageerror = reject;
    });
    channel.port2.postMessage(image);
    const copy = structuredClone(image);
    image.data[1] = 0;
    const describe = x => [x.pixelFormat, x.colorSpace, x.data instanceof Float16Array, x.data.byteLength, ...x.data];
    return [reader.default, 'x' in conflict, root.textContent, root.children.length,
      invalid.localName, describe(copy), describe(await roundtrip), structuredClone(new ImageData(1,1)).data.byteLength];
  });
  const expectedPixels = ['rgba-float16','display-p3',true,16,0,0.5,1,1,-0.5,2,0.25,1];
  assert.deepEqual(extra, [1,false,'&oneoneone!',3,'parsererror',expectedPixels,expectedPixels,4]);
  // Unlike a local MessageChannel, dedicated workers use the wire format.
  const images = await page.evaluate(async () => {
    const url = URL.createObjectURL(new Blob([
      "onmessage = e => postMessage(e.data); onmessageerror = () => postMessage(null);"
    ], {type:'text/javascript'}));
    const worker = new Worker(url);
    try {
      const pixels = new ImageData(2, 1, {pixelFormat:'rgba-float16',colorSpace:'display-p3'});
      pixels.data.set([0, 0.5, 1, 1, -0.5, 2, 0.25, 1]);
      const received = await new Promise((resolve, reject) => {
        worker.onmessage = e => resolve(e.data);
        worker.onmessageerror = () => reject(new Error('Cannot deserialize worker image'));
        worker.onerror = e => reject(new Error(e.message));
        worker.postMessage([pixels, new ImageData(1, 1, {colorSpace:'display-p3'})]);
      });
      return received?.map(x => [x.pixelFormat, x.colorSpace, x.data instanceof Float16Array, x.data.byteLength, ...x.data]);
    } finally { worker.terminate(); URL.revokeObjectURL(url); }
  });
  assert.deepEqual(images, [expectedPixels, ['rgba-unorm8','display-p3',false,4,0,0,0,0]]);
  console.log('Re-export diamonds, XML replacement boundaries and ImageData clones passed');
  const rgba = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 4;
    canvas.height = 1;
    const c = canvas.getContext('2d', {colorType:'float16'});
    const format = {pixelFormat:'rgba-float16'};
    const image = new ImageData(1, 1, format);
    image.data.set([2, -0.5, 0, 1]);
    c.putImageData(image, 0, 0);
    c.fillStyle = 'rgba(255,0,0,0.5)';
    c.fillRect(1,0,3,1);
    const first = [...c.getImageData(1,0,1,1,format).data];
    c.fillStyle = 'rgba(0,0,255,0.5)';
    c.fillRect(1,0,1,1);
    c.translate(2,0);
    c.clearRect(0,0,1,1);
    c.fillStyle = 'lime';
    c.beginPath();
    c.rect(1,0,1,1);
    c.fill();
    const pixels = [...c.getImageData(0,0,4,1,format).data];
    c.resetTransform();
    c.drawImage(canvas,0,0,1,1,2,0,1,1);
    return [...first, ...pixels, ...c.getImageData(2,0,1,1,format).data];
  });
  const expected = [1,0,0,0.5, 2,-0.5,0,1, 1/3,0,2/3,0.75, 0,0,0,0, 0,1,0,1, 2,-0.5,0,1];
  assert.equal(rgba.length, expected.length);
  expected.forEach((v, i) => assert.ok(Math.abs(rgba[i] - v) < 0.001, 'float16 component ' + i + ' in ' + rgba));
  console.log('Float16 transparency, paths, transformed clears and self-copy passed');
  const styles = await page.evaluate(() => {
    const sheet = document.createElement('style');
    sheet.textContent = 'div { margin-left:7px }';
    document.head.append(sheet);
    const el = document.createElement('div');
    document.body.append(el);
    el.style.cssText = 'margin: var(--gap); --gap:20px';
    el.style.removeProperty('margin-left');
    const margins = () => [getComputedStyle(el).marginLeft, getComputedStyle(el).marginTop];
    const first = margins();
    el.style.setProperty('--gap','10px 20px 30px 40px');
    return [first,margins(),el.getAttribute('style').includes('revert-layer')];
  });
  assert.deepEqual(styles, [['7px','20px'],['7px','10px'],false]);
  const tracks = await page.evaluate(async () => {
    const el = document.createElement('track');
    const video = document.createElement('video');
    document.body.append(video);
    video.append(el);
    const load = text => new Promise((resolve, reject) => {
      el.onload = resolve;
      el.onerror = () => reject(new Error('Failed to load text track'));
      el.src = 'data:text/vtt,' + encodeURIComponent('WEBVTT\n\n00:00.000 --> 00:01.000\n' + text + '\n');
      el.track.mode = 'hidden';
    });
    await load('first');
    const old = el.track.cues[0];
    el.track.mode = 'disabled';
    await load('second');
    return [old.track === null, el.track.cues.length, el.track.cues[0].text];
  });
  assert.deepEqual(tracks, [true,1,'second']);
  const decoded = await page.evaluate(() => new Promise((resolve,reject) => {
    const code = 'postMessage(new FileReaderSync().readAsText(new Blob([new Uint8Array([255,254,65,0])])));';
    const worker = new Worker(URL.createObjectURL(new Blob([code], {type:'text/javascript'})));
    worker.onmessage = e => { worker.terminate(); resolve(e.data); };
    worker.onerror = e => reject(new Error(e.message));
  }));
  assert.equal(decoded,'A');
  console.log('CSS shorthand removal, timed text replacement and worker decoding passed');
  await page.focus('input');
  await page.keyboard.type('ab');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.type('cd');
  await page.keyboard.press('Control+z');
  assert.equal(await page.inputValue('input'), 'ab');
  await page.evaluate(() => {
    const c = new AbortController();
    fetchLater('/beacon-cancel', {signal:c.signal});
    c.abort();
    fetchLater('/beacon-once', {method:'POST',body:'once'});
  });
  await page.goto(base + '/next');
  for (let i=0; !beacons.length && i<50; i++) await new Promise(resolve => setTimeout(resolve, 20));
  assert.deepEqual(beacons, ['/beacon-once']);
  console.log('Undo and deferred delivery passed');
  await page.goto(base + '/video');
  for (let i=0; mediaRequests.length < 2 && i<50; i++) await new Promise(resolve => setTimeout(resolve, 20));
  assert.deepEqual(mediaRequests.sort(), ['/movie.mp4','/poster.png']);
  console.log('Parser requested both media and poster');
} finally {
  await browser?.close();
  host.kill();
  site.close();
  site.closeAllConnections();
}
