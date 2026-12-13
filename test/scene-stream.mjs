// Exercise the client side of the Kitesurf protocol, including the case
// where a client loses its retained surface with a frame in flight.
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { colors } from '../tools/reference-png.mjs';

const bytes = s => Buffer.from(s,'base64');
const missingImage = key => Buffer.concat([Buffer.from([1,0,0,0,2]), key]).toString('base64');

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
  const first = await record();
  const scene = bytes(first.sceneB64);
  const missingB64 = missingImage(scene.subarray(45,53));
  const result = await send('getRbiResources',{missingB64});
  assert.equal(result.batchB64,first.resourceBatchB64);
  const pixels = decodeBatch(bytes(result.batchB64),scene);
  const since = {allowPartial:true,sinceSeq:first.seq,baseSeq:first.seq};
  const same = await record(since);
  assert(same.unchanged && !same.sceneB64 && !same.resourceBatchB64);
  await page.evaluate(()=>document.querySelector('aside').style.background='lime');
  const next = await record(since);
  assert(next.partial && next.clip.h<height && next.baseSeq===first.seq);
  decodeBatch(bytes(next.resourceBatchB64),bytes(next.sceneB64)).copy(pixels,next.clip.y*width*3);
  assert.deepEqual(pixels,await screenshot());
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
  const start = () => send('startSceneStream',{width,height,allowPartial:true,fps:20});
  const {heartbeatMs} = await start();
  assert(heartbeatMs>0);
  const f = await wait(1);
  const still = decodeBatch(f.batch,f.b.subarray(11));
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
  await start();
  await wait(5);
  await c.detach();
  const other = await page.context().newCDPSession(page);
  await assert.rejects(other.send('Kitesurf.getSceneResources',{missingB64:needed}),/not running/);
  await other.detach();
}
