// Run the same loopback request sequence in a window and a dedicated worker.
import assert from 'node:assert/strict';

async function exerciseTimeline() {
  const p = performance;
  const origin = p.timeOrigin, start = p.now();
  const nav = p.getEntriesByType('navigation');
  const counts = [], changes = [], live = [];
  const names = entries => entries.map(e => new URL(e.name).search);
  const saved = () => names(p.getEntriesByType('resource'));
  const buffered = () => new Promise(resolve => {
    const observer = new PerformanceObserver((list, self, options) => {
      self.disconnect();
      resolve([names(list.getEntries()), options.droppedEntriesCount]);
    });
    observer.observe({type:'resource', buffered:true});
  });
  p.clearResourceTimings();
  p.setResourceTimingBufferSize(0);
  let delivered;
  const observer = new PerformanceObserver((list, self, options) => {
    live.push(...list.getEntries());
    counts.push(options.droppedEntriesCount ?? 'unset');
    changes.push('live');
    delivered();
  });
  observer.observe({type:'resource'});
  const request = async n => {
    const seen = new Promise(resolve => { delivered = resolve; });
    await (await fetch('/timed.css?Sample' + n)).text();
    await seen;
  };
  // Recover one overflow and let the next go. Wait for real events
  // instead of guessing how many milliseconds a network task needs.
  const snapshots = [];
  for (const n of [1,2]) {
    const full = new Promise(resolve => {
      p.addEventListener('resourcetimingbufferfull', () => {
        changes.push('full');
        if (n === 1) p.setResourceTimingBufferSize(1);
        setTimeout(resolve, 0); // Recovery runs after the full event handler.
      }, {once:true});
    });
    await Promise.all([request(n), full]);
    snapshots.push(await buffered());
  }
  const first = live[0];
  const exactName = p.getEntriesByName(first.name)[0] === first &&
    p.getEntriesByName(first.name.toLowerCase()).length === 0;
  p.clearResourceTimings();
  const cleared = saved();
  const next = buffered();
  // Flushing a mark must not produce an empty resource callback.
  const mark = new Promise(resolve => {
    const marks = new PerformanceObserver((list, self, options) => {
      self.disconnect();
      resolve(options.droppedEntriesCount);
    });
    marks.observe({type:'mark'});
  });
  p.mark('checkpoint');
  const markDrops = await mark;
  p.clearMarks('checkpoint');
  await request(3);
  snapshots.push(await next);
  observer.disconnect();
  const end = p.now();
  const ordered = live.every(e => start <= e.startTime && e.startTime <= e.fetchStart &&
    e.fetchStart <= e.responseStart && e.responseStart <= e.responseEnd && e.responseEnd <= end &&
    e.duration >= 0 && e.responseStatus === 200 && e.decodedBodySize === 'body{color:navy}'.length);
  // Loopback HTTP: real phases in order, no TLS, and sizes from an uncompressed
  // body. A header counts as 300 bytes, and a cached response transfers nothing.
  const phases = ['fetchStart','domainLookupStart','domainLookupEnd','connectStart','connectEnd',
    'requestStart','responseStart'];
  const transport = [...nav,...live].every(e => {
    const json = e.toJSON();
    return e.requestStart > 0 && e.secureConnectionStart === 0 &&
      phases.every((key, i) => json[key] === e[key] && (!i || e[phases[i - 1]] <= e[key])) &&
      e.encodedBodySize > 0 && e.encodedBodySize === e.decodedBodySize &&
      e.transferSize === (e.deliveryType === 'cache' ? 0 : e.encodedBodySize + 300);
  });
  return {changes,counts,snapshots,cleared,markDrops,exactName,ordered,transport,
    live:names(live), saved:saved(), navigation:nav.length, legacy:'timing' in p,
    clock:Number.isFinite(origin) && origin > 0 && origin === p.timeOrigin &&
      origin === p.toJSON().timeOrigin && start >= 0 && start <= end};
}

export const timingWorker = `(${exerciseTimeline})().then(
  result => postMessage(result), error => postMessage({error:String(error)}));`;

export async function timingAcrossGlobals({page}, base) {
  await page.goto(base + '/two');
  const windowResult = await page.evaluate(exerciseTimeline);
  const workerResult = await page.evaluate(() => new Promise((resolve,reject) => {
    const worker = new Worker('/timing-worker.js');
    worker.onmessage = e => { worker.terminate(); resolve(e.data); };
    worker.onerror = e => { worker.terminate(); reject(new Error(e.message)); };
  }));
  for (const [scope, result] of [['window',windowResult],['worker',workerResult]]) {
    console.log(scope, JSON.stringify(result));
    assert.deepEqual(result, {
      changes:['live','full','live','full','live'], counts:[1,'unset','unset'],
      snapshots:[[['?Sample1'],1],[['?Sample1'],2],[['?Sample3'],2]],
      cleared:[], markDrops:0, exactName:true, ordered:true, transport:true,
      live:['?Sample1','?Sample2','?Sample3'], saved:['?Sample3'],
      navigation:scope === 'window' ? 1 : 0, legacy:scope === 'window', clock:true,
    }, scope);
  }
}
