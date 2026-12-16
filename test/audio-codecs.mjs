// Exercise actual bitstreams in both directions. A private codec round trip
// alone cannot establish that the emitted packets work in other decoders.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';

const deps = resolve(process.env.KITESURF_TEST_DEPS ?? join(homedir(), '.cache/kitesurf-goose-deps'));
const { chromium } = createRequire(deps + '/')('playwright-core');
const server = createServer((req,res) => {
  res.setHeader('content-type','text/html');
  res.end('<!doctype html><title>Audio exchange</title>');
});
await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
const url = 'http://127.0.0.1:' + server.address().port;
const bin = process.env.KS_HOST || 'out/ks-serve';
const host = spawn(bin,['--port','0','--engine',resolve(bin,'../ks-engine'),'--assets',resolve(bin,'../assets')],{stdio:['ignore','pipe','inherit']});

// Pass actual encoded packets across processes. Check both channels by
// frequency, independent of codec delay, padding or oscillator phase.
async function exchange(source,dest,codec) {
  const packets = await source.evaluate(async codec => {
    const packets = [];
    const encoder = new AudioEncoder({error:e => {throw e;},output(chunk,meta) {
      const bytes = new Uint8Array(chunk.byteLength);
      chunk.copyTo(bytes);
      const desc = meta.decoderConfig?.description;
      packets.push({timestamp:chunk.timestamp,type:chunk.type,data:[...bytes],
        description:desc ? [...new Uint8Array(desc)] : null});
    }});
    encoder.configure({codec,sampleRate:48000,numberOfChannels:2,bitrate:128000});
    for (let k=0;k<8;k++) {
      const data = new Float32Array(2*960);
      for (let i=0;i<960;i++) {
        const angle = 2*Math.PI*i/48;
        data[i*2] = .5*Math.sin(angle);
        data[i*2+1] = .5*Math.sin(angle*2);
      }
      const frame = new AudioData({timestamp:k*20000,data,numberOfFrames:960,
        format:'f32',numberOfChannels:2,sampleRate:48000});
      encoder.encode(frame);
      frame.close();
    }
    await encoder.flush();
    encoder.close();
    return packets;
  },codec);
  assert.ok(packets.length >= 7);
  assert.ok(packets[0].description?.length);
  const levels = await dest.evaluate(async ({packets,codec}) => {
    const samples = [[],[]];
    const decoder = new AudioDecoder({error:e => {throw e;},output(frame) {
      for (let planeIndex=0;planeIndex<2;planeIndex++) {
        const a = new Float32Array(frame.numberOfFrames);
        frame.copyTo(a,{planeIndex,format:'f32-planar'});
        samples[planeIndex].push(...a);
      }
      frame.close();
    }});
    decoder.configure({codec,sampleRate:48000,numberOfChannels:2,description:new Uint8Array(packets[0].description)});
    for (const p of packets) decoder.decode(new EncodedAudioChunk({...p,data:new Uint8Array(p.data)}));
    await decoder.flush();
    decoder.close();
    return samples.map(channel => [1,2].map(n => {
      let x = 0, y = 0;
      for (let i=0;i<channel.length;i++) {
        const angle = n*2*Math.PI*i/48;
        x += channel[i]*Math.cos(angle);
        y += channel[i]*Math.sin(angle);
      }
      return 2*Math.hypot(x,y)/channel.length;
    }));
  },{packets,codec});
  for (let i=0;i<2;i++) {
    assert.ok(levels[i][i] > .2 && levels[i][1-i] < .05,JSON.stringify(levels));
  }
  console.log(codec,packets.length,'packets, distinct 1 and 2 kHz tones recovered');
}
let goose, chrome;
try {
  const lines = createInterface({input:host.stdout});
  const first = await lines[Symbol.asyncIterator]().next();
  const endpoint = first.value?.match(/ws:\/\/\S+/)?.[0];
  if (!endpoint) throw Error('No browser endpoint from host');
  goose = await chromium.connectOverCDP(endpoint);
  const a = await goose.newPage();
  await a.goto(url);
  if (process.argv.includes('--no-audio')) {
    assert.deepEqual(await a.evaluate(async () => {
      const supports = async codec => (await AudioDecoder.isConfigSupported({
        codec,sampleRate:48000,numberOfChannels:1})).supported;
      return Promise.all(['opus','mp3','flac','pcm-s24','alaw'].map(supports));
    }),[false,false,false,true,true]);
    console.log('Only built-in codecs available without the audio module');
  } else {
    chrome = await chromium.launch({executablePath:process.env.CHROMIUM});
    const b = await chrome.newPage();
    await b.goto(url);
    await exchange(a,b,'opus');
    await exchange(b,a,'opus');
    await exchange(a,b,'mp4a.40.2');
  }
} finally {
  await chrome?.close();
  await goose?.close();
  host.kill();
  server.close();
}
