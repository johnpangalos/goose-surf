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
  res.end('<!doctype html><title>Frame exchange</title>');
});
await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
const url = 'http://127.0.0.1:' + server.address().port;
const bin = process.env.KS_HOST || 'out/ks-serve';
const host = spawn(bin,['--port','0','--engine',resolve(bin,'../ks-engine'),'--assets',resolve(bin,'../assets')],{stdio:['ignore','pipe','inherit']});
const formats = [{codec:'vp8'},{codec:'vp09.00.10.08'},{codec:'av01.0.04M.08'},...['avc','annexb'].map(format => ({codec:'avc1.42001e',avc:{format}}))];

async function exchange(source,destination,format) {
  const packets = await source.evaluate(async format => {
    const packets = [];
    let error;
    const encoder = new VideoEncoder({error:e => { error = e; },output(chunk,meta) {
      const bytes = new Uint8Array(chunk.byteLength);
      chunk.copyTo(bytes);
      const desc = meta.decoderConfig?.description;
      packets.push({timestamp:chunk.timestamp,type:chunk.type,data:[...bytes],
        description:desc ? [...new Uint8Array(desc)] : null});
    }});
    encoder.configure({...format,width:64,height:48,bitrate:600000,framerate:25,latencyMode:'realtime'});
    for (let i=0;i<3;i++) {
      const bytes = new Uint8Array(64*48*4);
      for (let j=0;j<64*48;j++) {
        const channel = j%64 < 32 ? i : (i+1)%3;
        bytes[4*j+channel] = 255;
        bytes[4*j+3] = 255;
      }
      const frame = new VideoFrame(bytes,{format:'RGBA',codedWidth:64,codedHeight:48,timestamp:i*40000});
      encoder.encode(frame,{keyFrame:!i});
      frame.close();
    }
    await encoder.flush();
    if (error) throw error;
    encoder.close();
    return packets;
  },format);
  assert.equal(packets.length,3);
  assert.equal(packets[0].type,'key');
  assert.equal(!!packets[0].description,format.avc?.format === 'avc');
  const results = await destination.evaluate(async ({packets,codec}) => {
    const frames = [];
    let error;
    const decoder = new VideoDecoder({error:e => { error = e; },output:frame => frames.push(frame)});
    decoder.configure({codec,description:packets[0].description ? new Uint8Array(packets[0].description) : undefined});
    for (const p of packets) decoder.decode(new EncodedVideoChunk({...p,data:new Uint8Array(p.data)}));
    await decoder.flush();
    if (error) throw error;
    decoder.close();
    const results = [];
    for (const frame of frames) {
      const data = new Uint8Array(frame.allocationSize({format:'RGBA'}));
      const [plane] = await frame.copyTo(data,{format:'RGBA'});
      const pixel = x => [...data.slice(plane.offset+plane.stride*20+4*x,plane.offset+plane.stride*20+4*x+4)];
      results.push([frame.timestamp,frame.visibleRect.width,frame.visibleRect.height,pixel(16),pixel(48)]);
      frame.close();
    }
    return results;
  },{packets,codec:format.codec});
  assert.equal(results.length,3);
  for (const [i,row] of results.entries()) {
    assert.deepEqual(row.slice(0,3),[i*40000,64,48]);
    for (const [j,rgba] of row.slice(3).entries()) {
      assert.equal(rgba[3],255);
      for (let c=0;c<3;c++) assert.ok(c===(i+j)%3 ? rgba[c]>210 : rgba[c]<45,JSON.stringify(row));
    }
  }
}

// The two ports are cross-origin but same-site. A frame crosses the
// boundary only if both documents ask for site-keyed agent clusters.
async function checkCluster(browser,siteKeyed) {
  const serve = (req,res) => {
    res.setHeader('content-type','text/html');
    if (siteKeyed) res.setHeader('Origin-Agent-Cluster','?0');
    res.end(`<!doctype html><script>
    onmessageerror = e => parent.postMessage(['messageerror',originAgentCluster], '*');
    onmessage = e => parent.postMessage(['message',originAgentCluster,e.data.timestamp], '*');
    </script>`);
  };
  const servers = [createServer(serve),createServer(serve)];
  const page = await browser.newPage();
  try {
    for (const s of servers) await new Promise(resolve => s.listen(0,'127.0.0.1',resolve));
    const [main,remote] = servers.map(s => 'http://127.0.0.1:'+s.address().port);
    await page.goto(main);
    const result = await page.evaluate(async remote => {
      const iframe = document.createElement('iframe');
      const loaded = new Promise(resolve => iframe.onload = resolve);
      iframe.src = remote;
      document.body.appendChild(iframe);
      await loaded;
      const frame = new VideoFrame(new Uint8Array(16),{format:'RGBA',codedWidth:2,codedHeight:2,timestamp:123});
      const answer = new Promise((resolve,reject) => {
        onmessage = e => { if (e.origin === remote) resolve(e.data); };
        setTimeout(() => reject(new Error('Missing reply')),3000);
      });
      iframe.contentWindow.postMessage(frame,remote);
      frame.close();
      return [originAgentCluster,...await answer];
    },remote);
    assert.deepEqual(result,siteKeyed ? [false,'message',false,123] : [true,'messageerror',true]);
  } finally {
    await page.close();
    for (const s of servers) s.close();
  }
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
  if (process.argv.includes('--no-video')) {
    for (const f of formats) assert.equal(await a.evaluate(async f =>
      (await VideoEncoder.isConfigSupported({...f,width:64,height:48})).supported ||
      (await VideoDecoder.isConfigSupported(f)).supported,f),false);
    console.log('Missing video module reported unsupported');
  } else {
    chrome = await chromium.launch({executablePath:process.env.CHROMIUM});
    const b = await chrome.newPage();
    await b.goto(url);
    for (const br of [goose,chrome]) {
      await checkCluster(br,false);
      await checkCluster(br,true);
    }
    console.log('Both browsers agree on origin-keyed and site-keyed frame delivery');
    for (const f of formats) {
      for (const [source,dest] of [[a,b],[b,a]]) {
        const label = (source===a?'Goose to Chromium':'Chromium to Goose')+' '+f.codec+' '+(f.avc?.format ?? '');
        await exchange(source,dest,f);
        console.log('ok',label);
      }
    }
  }
} finally {
  await chrome?.close();
  await goose?.close();
  host.kill();
  server.close();
}
