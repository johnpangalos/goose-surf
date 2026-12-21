// Exercise the client side of the Kitesurf protocol, including the case
// where a client loses its retained surface with a frame in flight.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { startImageStream } from '../examples/scene-client.mjs';
import { colors } from '../tools/reference-png.mjs';

const bytes = s => Buffer.from(s,'base64');
export const missingImage = key => Buffer.concat([Buffer.from([1,0,0,0,2]), key]).toString('base64');

export const fields = (...words) => Buffer.from(new Uint32Array(words).buffer);

async function player(send) {
  const {sha256,bytes:total,abi,wireVersion,retainedFrames} = await send('getSceneHostManifest');
  assert.deepEqual([abi,wireVersion,retainedFrames],[4,18,true]);
  const read = p => send('readSceneHost',{sha256,offset:0,length:13019,...p});
  await assert.rejects(read({sha256:'f'.repeat(64)}),/hash changed/);
  await assert.rejects(read({offset:total}),/outside/);
  const chunks = [];
  for (let offset=0;offset<total;offset+=13019) {
    const part = await read({offset});
    assert.deepEqual([part.offset,part.totalBytes,part.sha256],[offset,total,sha256]);
    chunks.push(bytes(part.dataB64));
  }
  const wasm = Buffer.concat(chunks);
  assert.equal(wasm.length,total);
  assert.equal(createHash('sha256').update(wasm).digest('hex'),sha256);
  return scenePlayer(wasm);
}

export async function scenePlayer(wasm) {
  const {instance:{exports:e}} = await WebAssembly.instantiate(wasm);
  const play = (op,...parts) => {
    const data=Buffer.concat(parts), ptr=e.ks_alloc(data.length);
    assert(ptr || !data.length);
    new Uint8Array(e.memory.buffer,ptr,data.length).set(data);
    const result=e.ks_call(op,ptr,data.length);
    e.ks_free(ptr,data.length);
    const off=Number(result&0xffffffffn),n=Number(result>>32n);
    const out=Buffer.from(new Uint8Array(e.memory.buffer,off,n));
    e.ks_free(off,n);
    return out;
  };
  play.memory = e.memory;
  return play;
}

function rawRgb(data,w,h) {
  assert.deepEqual(data.subarray(0,8),fields(w,h));
  assert.equal(data.length,8+w*h*4);
  const rgb=Buffer.alloc(w*h*3);
  for (let i=0;i<w*h;i++) {
    for (let k=0;k<3;k++) rgb[i*3+k]=data[i*4+8+k];
  }
  return rgb;
}

function decodeBatch(batch,scene) {
  assert.equal(scene.subarray(0,4).toString(),'KSC0');
  assert.equal(scene.readUInt32LE(4),18);
  const w = scene.readUInt32LE(8), h = scene.readUInt32LE(12);
  const at = scene.readUInt32LE(28);
  assert.equal(batch.readUInt32LE(0),1);
  assert.equal(batch[4],2);
  assert.deepEqual(batch.subarray(5,13),scene.subarray(at+4,at+12));
  assert.equal(batch.readUInt32LE(13),batch.length-17);
  assert.equal(batch[25],2);
  return colors(batch.subarray(34),w,h);
}

export async function sceneStream(page,base) {
  const width=800, height=520;
  await page.setViewportSize({width,height});
  await page.setContent('<style>body{background:#dae0eb}aside{background:red;width:48px;height:26px;position:absolute;top:170px;left:55px}</style><aside></aside>');
  const c = await page.context().newCDPSession(page);
  const send = (method,p) => c.send('Kitesurf.'+method,p);
  const screenshot = async() => colors(bytes((await c.send('Page.captureScreenshot')).data),width,height);
  const record = p => send('recordScene',{inlineResources:true,...p});
  const play = await player(send);
  const first = await record();
  const scene = bytes(first.sceneB64);
  const missingB64 = play(2,scene).toString('base64');
  const result = await send('getRbiResources',{missingB64});
  assert.equal(result.batchB64,first.resourceBatchB64);
  const pixels = decodeBatch(bytes(result.batchB64),scene);
  assert.deepEqual(play(1,bytes(result.batchB64)),fields(1));
  assert.deepEqual(play(2,scene),fields(0));
  assert.deepEqual(colors(play(3,scene),width,height),pixels);
  const crop = colors(play(11,fields(24,60,650,220),scene),650,220);
  for (let y=0;y<220;y++) {
    const at = ((60+y)*width+24)*3;
    assert.deepEqual(crop.subarray(y*1950,(y+1)*1950),pixels.subarray(at,at+1950));
  }
  assert.deepEqual(rawRgb(play(15,fields(first.seq,1),scene),width,height),pixels);
  const since = {allowPartial:true,sinceSeq:first.seq,baseSeq:first.seq};
  const same = await record(since);
  assert(same.unchanged && !same.sceneB64 && !same.resourceBatchB64);
  await page.evaluate(()=>document.querySelector('aside').style.background='lime');
  const next = await record(since);
  assert(next.partial && next.clip.h<height && next.baseSeq===first.seq);
  decodeBatch(bytes(next.resourceBatchB64),bytes(next.sceneB64)).copy(pixels,next.clip.y*width*3);
  assert.deepEqual(pixels,await screenshot());
  play(1,bytes(next.resourceBatchB64));
  const patchBytes = bytes(next.sceneB64);
  assert(!play(16,fields(next.seq,999,0,next.clip.y,1),patchBytes).length);
  assert.deepEqual(colors(play(16,fields(next.seq,next.baseSeq,0,next.clip.y,0),patchBytes),width,height),pixels);
  assert(!play(16,fields(next.seq,next.baseSeq,0,next.clip.y,1),patchBytes).length);
  // An unrelated capture owns the saved bands now. The old ticket cannot
  // be used to construct a patch, even for an identical viewport.
  await page.evaluate(()=>document.querySelector('aside').style.top='42px');
  const full = await record({allowPartial:true,sinceSeq:next.seq,baseSeq:next.seq});
  assert(!full.partial);
  assert.deepEqual(decodeBatch(bytes(full.resourceBatchB64),bytes(full.sceneB64)),await screenshot());
  await assert.rejects(send('startSceneStream',{width,height,fps:0}),/invalid scene/);
  const frames=[],events=[];
  let batch;
  c.on('Kitesurf.sceneFrame',e=>{
    const b = bytes(e.data);
    if (b[0]===2) events.push(JSON.parse(b.subarray(11)).t);
    else if (b[0]===4) batch=b.subarray(11);
    else frames.push({seq:b.readUInt32LE(3),b,batch});
  });
  const wait = async n=>{
    for (let i=0;i<200 && frames.length<n;i++) await sleep(20);
    assert.equal(frames.length,n);
    return frames[n-1];
  };
  const ack = (seq,painted=true)=>send('sceneFrameAck',{seq,painted});
  // A full-image decoder can recover a lost ACK without any retained ops.
  {
    const {abi,wireVersion} = await send('getSceneHostManifest');
    const basic = {abi,wireVersion};
    const opts = {width,height,allowPartial:true,prefer:'glyph',fullFrameRecovery:1};
    for (const version of [undefined,2]) {
      const result = await startImageStream(async (method,params)=>{
        assert.equal(method,'Kitesurf.startSceneStream');
        assert.deepEqual(params,{width,height,fullFrameRecovery:1});
        return {heartbeatMs:1000,fullFrameRecovery:version};
      },basic,opts);
      assert.equal(result.fullFrameRecovery,false);
    }
    const players = [play];
    if (process.env.SCENE_REFERENCE) {
      const ref = readFileSync(process.env.SCENE_REFERENCE);
      assert.equal(createHash('sha256').update(ref).digest('hex'),
        'e161ff9282f88b15b2f510776557f054c67a3a094bb38389a5429f7c32225c02');
      players.push(await scenePlayer(ref));
    }
    const checkFull = async ({b,batch})=>{
      assert.equal(b[0],3);
      const scene = b.subarray(11), expected = await screenshot();
      assert.deepEqual(decodeBatch(batch,scene),expected);
      for (const replay of players) {
        replay(1,batch);
        assert.deepEqual(colors(replay(3,scene),width,height),expected);
      }
      return expected;
    };
    const agreed = await startImageStream(c.send.bind(c),basic,opts);
    assert.deepEqual(agreed,{representation:'image',fallback:true,heartbeatMs:1000,
      fullFrameRecovery:true,verticalScrollStrips:false});
    const lost = await wait(1);
    const before = await checkFull(lost);
    await page.evaluate(()=>document.querySelector('aside').style.background='navy');
    const retry = await wait(2);
    assert.notEqual(retry.seq,lost.seq);
    assert.equal(events.filter(t=>t==='sceneReset').length,1);
    const missingB64 = missingImage(retry.batch.subarray(5,13));
    assert.equal((await send('getSceneResources',{missingB64})).batchB64,retry.batch.toString('base64'));
    assert(!before.equals(await checkFull(retry)));
    await page.evaluate(()=>document.querySelector('aside').style.background='lime');
    await ack(lost.seq);
    await sleep(2*agreed.heartbeatMs+100);
    assert.equal(frames.length,2);
    assert.equal(events.filter(t=>t==='sceneReset').length,1);
    await ack(retry.seq);
    assert.deepEqual(await checkFull(await wait(3)),before);
    await send('stopSceneStream');
    frames.length = events.length = 0;
  }
  const start = () => send('startSceneStream',{width,height,allowPartial:true,fps:20});
  const {heartbeatMs} = await start();
  assert(heartbeatMs>0);
  const f = await wait(1);
  const still = decodeBatch(f.batch,f.b.subarray(11));
  play(1,f.batch);
  play(15,fields(f.seq,1),f.b.subarray(11));
  const needed = missingImage(f.batch.subarray(5,13));
  assert.equal((await send('getSceneResources',{missingB64:needed})).batchB64,f.batch.toString('base64'));
  await assert.rejects(send('getSceneResources',{missingB64:'AQAAAA=='}),/invalid resource/);
  await page.evaluate(()=>document.querySelector('aside').style.left='300px');
  await ack(f.seq + 9);
  await sleep(130);
  assert.equal(frames.length,1);
  await ack(f.seq);
  const patch = await wait(2);
  assert.equal(patch.b[0],5);
  assert.equal(patch.b.readUInt32LE(27),f.seq);
  const y = patch.b.readInt32LE(15);
  decodeBatch(patch.batch,patch.b.subarray(31)).copy(still,y*width*3);
  play(1,patch.batch);
  assert.deepEqual(rawRgb(play(16,fields(patch.seq,f.seq,0,y,1),patch.b.subarray(31)),width,height),still);
  assert.deepEqual(still,await screenshot());
  await ack(patch.seq,false);
  const restored = await wait(3);
  assert.equal(restored.b[0],3);
  assert.deepEqual(decodeBatch(restored.batch,restored.b.subarray(11)),still);
  // Navigation must release credit and clear the old resource generation.
  await page.goto(base+'/404');
  const fresh = await wait(4);
  assert(events.includes('sceneReset'));
  assert.equal(fresh.b[0],3);
  assert.deepEqual(decodeBatch(fresh.batch,fresh.b.subarray(11)),await screenshot());
  assert.equal((await send('getRbiResources',{missingB64})).batchB64,'AAAAAA==');
  await send('stopSceneStream');
  await assert.rejects(send('getSceneResources',{missingB64:needed}),/not running/);
  await page.setContent('<style>body{margin:0;font:14px/24px Arial}</style>' +
    Array.from({length:22},(_,i)=>'<div>Item '+i+' <b>Details</b></div>').join(''));
  let prev = await record();
  play(1,bytes(prev.resourceBatchB64));
  play(15,fields(prev.seq,1),bytes(prev.sceneB64));
  let raw;
  for (const label of ['Available today','New','','Details again']) {
    await page.evaluate(text=>document.querySelectorAll('b')[4].textContent=text,label);
    const change = await record({allowPartial:true,sinceSeq:prev.seq,baseSeq:prev.seq});
    assert(change.partial && change.clip.y+change.clip.h < height/2);
    play(1,bytes(change.resourceBatchB64));
    raw = play(16,fields(change.seq,prev.seq,0,change.clip.y,1),bytes(change.sceneB64));
    prev = change;
  }
  assert.deepEqual(rawRgb(raw,width,height),await screenshot());
  // Verify direct rect-fill (op 18) and scroll-shift (op 17) replay ops on retained surface.
  const rectSeq = prev.seq + 100;
  const filled = rawRgb(play(18, fields(rectSeq, prev.seq, 0, 0, width, 10, 0xff00ff00, 1)), width, height);
  assert.deepEqual([filled[0], filled[1], filled[2]], [0, 255, 0]);
  const scrolled = rawRgb(play(17, fields(rectSeq + 1, rectSeq, 0, -10, 0, 0, 1)), width, height);
  assert.deepEqual([scrolled[10 * width * 3], scrolled[10 * width * 3 + 1], scrolled[10 * width * 3 + 2]], [0, 255, 0]);
  await start();
  await wait(5);
  play(1,fresh.batch);
  play(12);
  const text = play(13,fields(80,26),Buffer.from(new Float32Array([10,20]).buffer),fresh.b.subarray(11)).toString();
  assert.equal(text.split('▀').length-1,80*26);
  await c.detach();
  const other = await page.context().newCDPSession(page);
  await assert.rejects(other.send('Kitesurf.getSceneResources',{missingB64:needed}),/not running/);
  await other.detach();
}
