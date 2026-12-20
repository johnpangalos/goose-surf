// Exercise a real pinned movie over HTTP, including a failed first source,
// live frame changes and the relationship between the media clock and cues.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { colors } from '../tools/reference-png.mjs';

const deps = resolve(process.env.KITESURF_TEST_DEPS ?? join(homedir(), '.cache/kitesurf-goose-deps'));
const { chromium } = createRequire(deps + '/')('playwright-core');
const root = process.env.WPT_SRC ?? join(homedir(), '.cache/kitesurf-wpt/src');
const mp4 = await readFile(join(root,'media/green-at-15.mp4'));
const disabled = process.argv.includes('--no-video');
const webm = process.argv.includes('--webm');
const clips = new Map();
if (webm) {
  const vp8 = await readFile(join(root,'css/css-contain/support/white.webm'));
  clips.set('/vp8',vp8);
  clips.set('/broken-webm',vp8.subarray(0,100));
  clips.set('/vp9',await readFile(join(root,'media/green-at-15.webm')));
}
const server = createServer((req,res) => {
  if (req.url === '/') {
    res.setHeader('content-type','text/html');
    res.end('<!doctype html><body style="margin:0"><video muted><source src="/bad" type="video/mp4"><source src="/movie" type="video/mp4"></video>');
  } else if (req.url === '/worker-player') {
    res.setHeader('content-type','text/html');
    res.end('<!doctype html><video muted></video>');
  } else if (req.url === '/worker.js') {
    res.setHeader('content-type','text/javascript');
    res.end("importScripts('/tracks.js'); postMessage({track:trackURL, movie:movieURL});");
  } else if (req.url === '/tracks.js') {
    res.setHeader('content-type','text/javascript');
    res.end("self.trackURL = '/cues.vtt'; self.movieURL = '/vp9';");
  } else if (req.url === '/cues.vtt') {
    res.setHeader('content-type','text/vtt');
    res.end('WEBVTT\n\n00:00.000 --> 00:15.000\nfirst\n\n00:15.000 --> 00:30.000\nsecond\n');
  } else if (clips.has(req.url) || req.url === '/movie' || req.url === '/bad') {
    const data = clips.get(req.url) ?? (req.url === '/movie' ? mp4 : mp4.subarray(0,100));
    res.setHeader('content-type',clips.has(req.url) ? 'video/webm' : 'video/mp4');
    res.setHeader('accept-ranges','bytes');
    const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || '');
    if (range) {
      const first = Number(range[1]), last = Math.min(Number(range[2] || data.length-1),data.length-1);
      res.writeHead(206,{'Content-Range':`bytes ${first}-${last}/${data.length}`,'Content-Length':last-first+1});
      res.end(data.subarray(first,last+1));
    } else res.end(data);
  } else { res.writeHead(404); res.end(); }
});
await new Promise(r => server.listen(0,'127.0.0.1',r));

// A successful no-CORS load can display the movie, but does not permit
// reading its pixels. Anonymous loads require permission from the server.
async function checkMediaOrigin(page) {
  const other = createServer((req,res) => {
    res.setHeader('content-type','video/mp4');
    if (req.url.startsWith('/allow')) res.setHeader('Access-Control-Allow-Origin','*');
    res.end(mp4);
  });
  await new Promise(resolve => other.listen(0,'127.0.0.1',resolve));
  try {
    const actual = await page.evaluate(async base => {
      const probe = (path,cross) => new Promise(resolve => {
        const video = document.createElement('video');
        if (cross) video.crossOrigin = cross;
        video.onerror = () => resolve('load error');
        video.onloadeddata = () => {
          try {
            const frame = new VideoFrame(video);
            frame.close();
            resolve('read');
          } catch (e) { resolve(e.name); }
        };
        video.src = base + path;
      });
      return [await probe('/allow-display',null),await probe('/deny','anonymous'),
        await probe('/allow-read','anonymous'),await probe('/allow-anonymous-only','use-credentials')];
    },'http://127.0.0.1:'+other.address().port);
    assert.deepEqual(actual,['SecurityError','load error','read','load error']);
  } finally { other.close(); }
}

function workerResources() {
  return new Promise((resolve,reject) => {
    const worker = new Worker('/worker.js');
    worker.onmessage = e => { worker.terminate(); resolve(e.data); };
    worker.onerror = e => { worker.terminate(); reject(new Error(e.message)); };
  });
}

async function check(browser, name, noVideo) {
  try {
    const page = await browser.newPage({viewport:{width:320,height:240}});
    page.setDefaultTimeout(8000);
    page.on('pageerror', e => console.error(e.message));
    await page.goto('http://127.0.0.1:' + server.address().port);
    const video = await page.$('video');
    const support = await video.evaluate(v => [v.canPlayType('video/mp4'),v.canPlayType('video/mp4; codecs="avc1.42C01E"'),v.canPlayType('video/mp4; codecs="bogus"')]);
    assert.deepEqual(support,noVideo ? ['','',''] : ['maybe','probably','']);
    if (webm) {
      const types = await video.evaluate(v => ['video/webm','video/webm; codecs="vp8"','video/webm; codecs="vp9"','video/webm; codecs="bogus"'].map(t => v.canPlayType(t)));
      assert.deepEqual(types,noVideo ? ['','','',''] : ['maybe','probably','probably','']);
    }
    if (noVideo) {
      const unavailable = await video.evaluate(async v => {
        v.src = '/movie';
        try { await v.play(); return 'played'; }
        catch (error) { return [error.name,v.error?.code,v.readyState]; }
      });
      assert.deepEqual(unavailable,['NotSupportedError',4,0]);
    } else {
      await checkMediaOrigin(page);
      await page.waitForFunction(() => document.querySelector('video').readyState >= 2);
      assert.deepEqual(await video.evaluate(v => [v.currentSrc.endsWith('/movie'),v.videoWidth,v.videoHeight,Math.round(v.duration)]),[true,320,240,30]);
      const frame = async () => colors(await page.screenshot(),320,240);
      const initial = await frame();
      await video.evaluate(async (v,src) => {
        const el = document.createElement('track');
        el.kind = 'metadata';
        el.src = src;
        const loaded = new Promise((resolve,reject) => {
          el.onload = () => resolve();
          el.onerror = () => reject(new Error('WebVTT did not load'));
        });
        v.appendChild(el);
        const track = el.track;
        track.mode = 'hidden';
        await loaded;
        const changes = [], active = track.activeCues;
        for (const cue of track.cues) {
          for (const event of ['enter','exit']) cue.addEventListener(event,() => changes.push(cue.text+' '+event));
        }
        // Chromium refreshes the existing list when activeCues is read.
        const texts = () => Array.from(track.activeCues,c => c.text);
        track.oncuechange = () => changes.push('active ' + texts().join());
        v.snapshot = () => [v.paused,texts(),changes.slice(),track.activeCues === active];
        await v.play();
      },(await page.evaluate(workerResources)).track);
      await page.waitForFunction(() => document.querySelector('video').currentTime >= 0.12);
      const first = await video.evaluate(v => { v.pause(); return v.snapshot(); });
      assert.deepEqual(first.slice(0,2),[true,['first']]);
      assert.ok(first[3], 'active cue list identity during playback');
      const seek = t => video.evaluate((v,t) => new Promise(resolve => {
        v.addEventListener('seeked',() => resolve(),{once:true});
        v.currentTime = t;
      }),t);
      await video.evaluate(v => {
        let cancelled = false;
        const id = v.requestVideoFrameCallback(() => cancelled = true);
        v.cancelVideoFrameCallback(id);
        v.requestVideoFrameCallback(async (now,m) => {
          try {
            const frame = new VideoFrame(v);
            const bytes = new Uint8Array(4);
            await frame.copyTo(bytes,{rect:{x:0,y:0,width:1,height:1},format:'RGBA'});
            const canvas = new OffscreenCanvas(1,1).getContext('2d');
            canvas.drawImage(frame,0,0);
            frame.close();
            const rgba = canvas.getImageData(0,0,1,1).data;
            v.presented = [cancelled, m.width, m.height, m.presentedFrames > 0, m.mediaTime,
              now >= 0, bytes[1] > bytes[2], rgba[1] > rgba[2]];
          } catch (error) { v.presented = String(error); }
        });
      });
      await seek(15.01);
      await page.waitForFunction(() => document.querySelector('video').presented);
      assert.deepEqual(await video.evaluate(v => v.presented), [false,320,240,true,15,true,true,true]);
      await page.waitForFunction(() => document.querySelector('video').snapshot()[2].includes('active second'));
      const second = await video.evaluate(v => v.snapshot());
      assert.deepEqual(second.slice(0,2),[true,['second']]);
      assert.ok(second[2].includes('first exit'));
      assert.ok(second[2].includes('second enter'));
      assert.ok(second[3], 'active cue list identity after forward seek');
      const later = await frame();
      // The fixture flashes green for one frame at 15s. Check the
      // dominant channel so an arbitrary change in pixels cannot pass.
      const dominant = (rgb,channel) => {
        let count = 0;
        for (let i=0; i<rgb.length; i+=3)
          if (rgb[i+channel] > 100 && rgb[i+(channel+1)%3] < 30 && rgb[i+(channel+2)%3] < 30) count++;
        return count > 320*240/2;
      };
      assert.ok(dominant(initial,2),'first frame should be blue');
      assert.ok(dominant(later,1),'frame at 15 seconds should be green');
      await seek(0);
      await page.waitForFunction(offset => document.querySelector('video').snapshot()[2].slice(offset).includes('active first'),second[2].length);
      const back = await video.evaluate(v => v.snapshot());
      assert.deepEqual(back.slice(0,2),[true,['first']]);
      assert.ok(back[3] && back[2].includes('second exit'));
      assert.ok(initial.equals(await frame()),'backward seek should reproduce the first frame');
      await seek(29.85);
      await video.evaluate(v => new Promise((resolve,reject) => {
        v.addEventListener('ended',() => resolve(),{once:true});
        v.play().catch(reject);
      }));
      assert.deepEqual(await video.evaluate(v => [v.ended,v.paused,v.currentTime === v.duration]),[true,true,true]);
      if (webm) {
        const load = path => video.evaluate((v,src) => new Promise(resolve => {
          v.onloadeddata = () => resolve([v.videoWidth,v.videoHeight,Math.round(v.duration)]);
          v.onerror = () => resolve('error');
          v.src = src;
        }),path);
        assert.equal(await load('/broken-webm'),'error');
        assert.deepEqual(await load('/vp8'),[320,240,10]);
        const white = await frame();
        assert.ok(white.every(c => c >= 245),'VP8 should show a white frame');
        assert.deepEqual(await load('/vp9'),[320,240,30]);
        const blue = await frame();
        assert.ok(dominant(blue,2),'VP9 should start blue');
        await seek(15.01);
        assert.ok(dominant(await frame(),1),'VP9 should turn green at 15 seconds');
        await seek(0);
        assert.ok(blue.equals(await frame()),'backward seek should restore blue');
        console.log(name,'WebM fallback after truncation, VP8 and VP9 pixels and seeks passed');
      }
    }
    const error = await video.evaluate(async v => {
      v.src = '/movie';
      v.src = '/bad';
      try { await v.play(); return 'played'; } catch (e) { return e.name; }
    });
    assert.equal(error,'NotSupportedError');
    console.log(name,noVideo ? 'decoder disabled, unsupported resource rejected' : 'source fallback, worker import, WebVTT cue transitions, seeking, frame pixels, end and replacement passed');
    if (webm && !noVideo) {
      // A fresh page gets the movie itself through a worker dependency.
      await page.goto('http://127.0.0.1:' + server.address().port + '/worker-player');
      const {movie} = await page.evaluate(workerResources);
      await page.evaluate(src => {
        const v = document.querySelector('video');
        v.src = src;
        return v.play();
      },movie);
      await page.waitForFunction(() => document.querySelector('video').currentTime >= 0.12);
      assert.deepEqual(await page.evaluate(() => {
        const v = document.querySelector('video');
        v.pause();
        return [v.currentSrc.endsWith('/vp9'),v.videoWidth,v.videoHeight,v.error];
      }),[true,320,240,null]);
      console.log(name,'worker-selected VP9 playback passed');
    }
  } finally { await browser.close(); }
}

const bin = process.env.KS_HOST || 'out/ks-serve';
const node = process.argv.includes('--node');
const host = spawn(node ? process.execPath : bin,[...(node ? ['host/ks-serve.mjs'] : []),
  '--port','0','--engine',resolve(bin,'../ks-engine'),'--assets',resolve(bin,'../assets')],{stdio:['ignore','pipe','inherit']});
try {
  const lines = createInterface({input:host.stdout});
  const first = await lines[Symbol.asyncIterator]().next();
  const endpoint = first.value?.match(/ws:\/\/\S+/)?.[0];
  if (!endpoint) throw Error('No browser endpoint from host');
  await check(await chromium.connectOverCDP(endpoint),node ? 'node' : 'native',disabled);
  if (process.env.CHROMIUM) await check(await chromium.launch({executablePath:process.env.CHROMIUM}),'chromium',false);
} finally { host.kill(); server.close(); }
