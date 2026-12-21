// Hold the middle wheel action while the runner tries to reuse the page.
// No browser scheduling or wall-clock delay is needed to force the race.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setImmediate } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { checkReferences } from './wpt-reference-checks.mjs';
import { ROOT, verifySuiteManifest } from './manifest.mjs';

function wheel(x, y, deltas) {
  const actions = deltas.map(deltaY => ({type:'scroll', x, y, deltaX:0, deltaY}));
  return {id:1, action:'actions', args:{sources:[{type:'wheel', actions}]}};
}

export async function checkNavigation({createTestdriverBridge, attachTestdriverBinding, TESTDRIVER_BINDING}) {
  const held = Promise.withResolvers(), release = Promise.withResolvers();
  const events = [], settled = [];
  let document = 'original', queue = [wheel(410,68,[5,10,5])];
  const session = new EventEmitter();
  session.send = async (method, data) => {
    if (method !== 'Input.dispatchMouseEvent') return;
    if (data.deltaY === 10) {
      held.resolve();
      await release.promise;
    }
    events.push([document, data.x, data.y, data.deltaY]);
  };
  const page = {
    async evaluate(source) {
      if (source.includes('queue.splice')) return queue.length ? JSON.stringify(queue.splice(0)) : null;
      if (source.includes('p.resolve(')) settled.push(document);
    }
  };
  const bridge = createTestdriverBridge({page, session});
  assert(await attachTestdriverBinding(session, bridge));
  session.emit('Runtime.bindingCalled', {name:TESTDRIVER_BINDING});
  await held.promise;
  // The independent scrape poll sees a result while the binding still
  // owns a batch. Its wake must neither replay nor lose that batch.
  const poll = bridge.drain();
  const navigate = (async () => {
    await bridge.reset();
    document = 'replacement';
    queue = [wheel(12,12,[30,30])]; // request IDs restart on navigation
  })();
  await setImmediate();
  const beforeRelease = document;
  release.resolve();
  await Promise.all([poll, navigate]);
  await bridge.drain();
  assert.equal(beforeRelease,'original','navigation overtook an active input batch');
  assert.deepEqual(events, [
    ['original',410,68,5], ['original',410,68,10], ['original',410,68,5],
    ['replacement',12,12,30], ['replacement',12,12,30],
  ]);
  assert.deepEqual(settled,['original','replacement']);
  console.log('WPT navigation kept all three queued wheel actions and both new actions on their own documents');
}

if (import.meta.main) {
  const upstream = process.env.KITESURF_SRC;
  assert(upstream && process.env.WPT_SRC, 'set KITESURF_SRC and WPT_SRC to the pinned checkouts');
  verifySuiteManifest('wpt', {upstream, checkout:process.env.WPT_SRC, strict:true});
  const dir = mkdtempSync(join(tmpdir(),'wpt-driver-check-'));
  try {
    const file = join(dir,'wpt-testdriver.mjs');
    copyFileSync(join(upstream,'scripts','wpt-testdriver.mjs'),file);
    execFileSync('git',['apply','--no-index',join(ROOT,'test/wpt-testdriver.patch')],{cwd:dir});
    await checkNavigation(await import(pathToFileURL(file)));
    await checkReferences(dir, upstream);
  } finally {
    rmSync(dir,{recursive:true,force:true});
  }
}
