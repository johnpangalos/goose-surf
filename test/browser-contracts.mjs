// Independent loopback fixtures used by test/playwright-features.mjs.
// Share expectations across the native host, Node host and pinned Chromium.
import assert from 'node:assert/strict';

export const navigationPage = `<!doctype html><script>
  const first = performance.getEntriesByType('navigation')[0];
  const initialEnd = first.loadEventEnd;
  let inLoad;
  addEventListener('load', () => { inLoad = first.loadEventEnd; });
  window.navigationResult = new Promise(resolve => {
    const observer = new PerformanceObserver(list => {
      const entries = list.getEntries();
      observer.disconnect();
      const original = location.href;
      history.pushState(null, '', '/other');
      const current = performance.getEntriesByType('navigation')[0];
      resolve([initialEnd, inLoad, entries.length, entries[0] === first, current === first,
        current.name === original, first.duration === first.loadEventEnd,
        first.domInteractive <= first.loadEventStart && first.loadEventStart <= first.loadEventEnd]);
    });
    observer.observe({type: 'navigation'});
  });
</script>`;

export async function liveNavigationTiming({page}, base) {
  await page.goto(base + '/navigation-entry');
  assert.deepEqual(await page.evaluate(() => window.navigationResult), [0,0,1,true,true,true,true,true]);
}

export async function debuggerSessionBreakpoints({page, context}) {
  const a = await context.newCDPSession(page);
  const b = await context.newCDPSession(page);
  const runner = await context.newCDPSession(page);
  const set = (client, params) => client.send('Debugger.setBreakpointByUrl', params);
  const pause = client => new Promise(resolve => client.once('Debugger.paused', resolve));
  try {
    await Promise.all([a.send('Debugger.enable'), b.send('Debugger.enable')]);
    const url = 'session-check.js';
    await runner.send('Runtime.evaluate', {expression:
      'function plus(n) {\n  return n + 1;\n}\n//# sourceURL=' + url});
    const target = {url, lineNumber:1};
    await assert.rejects(set(a, {lineNumber:1}));
    await assert.rejects(set(a, {...target, urlRegex:'check'}));
    await assert.rejects(set(a, {...target, columnNumber:-1}));
    const first = await set(a, target);
    assert.equal(first.locations.length, 1);
    await assert.rejects(set(a, {...target, columnNumber:0, condition:'true'}));
    const second = await set(b, {...target, condition:'n === 7'});
    assert.deepEqual(second.locations, first.locations);
    for (const n of [3,7]) {
      const stopped = Promise.all([pause(a), pause(b)]);
      const result = runner.send('Runtime.evaluate', {expression:'plus(' + n + ')'});
      const [left, right] = await stopped;
      await a.send('Debugger.resume');
      assert.equal((await result).result.value, n + 1);
      assert.deepEqual(left.hitBreakpoints, [first.breakpointId]);
      assert.deepEqual(right.hitBreakpoints, n === 7 ? [second.breakpointId] : []);
    }
    await a.send('Debugger.removeBreakpoint', {breakpointId:first.breakpointId});
    const stopped = Promise.all([pause(a), pause(b)]);
    const result = runner.send('Runtime.evaluate', {expression:'plus(7)'});
    const [left, right] = await stopped;
    await b.send('Debugger.resume');
    assert.equal((await result).result.value, 8);
    assert.deepEqual(left.hitBreakpoints, []);
    assert.deepEqual(right.hitBreakpoints, [second.breakpointId]);
    await b.send('Debugger.removeBreakpoint', {breakpointId:second.breakpointId});
  } finally {
    await Promise.all([a.detach(), b.detach(), runner.detach()]);
  }
}

// Exercise the same script in Window and DedicatedWorkerGlobalScope. No
// accounts, permissions, devices or real transactions are requested.
async function capabilities() {
  const describe = (receiver, name) => {
    let owner = receiver;
    while (owner && !Object.hasOwn(owner, name)) owner = Object.getPrototypeOf(owner);
    if (!owner) return null;
    const d = Object.getOwnPropertyDescriptor(owner, name);
    const value = receiver[name];
    return [typeof value, typeof value === 'function' ? value.length : null,
      !!d.get, !!d.set, !!d.writable, d.enumerable, d.configurable];
  };
  const interfaces = {};
  for (const name of ['Geolocation','HTMLGeolocationElement','HTMLInstallElement','HTMLUserMediaElement',
    'PaymentRequest','PublicKeyCredential','AuthenticatorResponse','ML','MLGraphBuilder','WorkerNavigator',
    'WebGLRenderingContext','WebGL2RenderingContext','VTTCue','AudioContext','VideoDecoder','AudioDecoder',
    'Crypto','SubtleCrypto','CryptoKey']) interfaces[name] = describe(self, name);
  for (const name of ['geolocation','credentials','ml','permissions','mediaCapabilities','webdriver'])
    interfaces['navigator.' + name] = describe(navigator, name);
  for (const [name, key] of [['Geolocation','getCurrentPosition'],['HTMLUserMediaElement','setConstraints'],
    ['PaymentRequest','show'],['ML','createContext'],['Crypto','getRandomValues']])
    interfaces[name + '.' + key] = self[name] ? describe(self[name].prototype, key) : null;
  const thrown = f => { try { f(); return null; } catch (e) { return e.name; } };
  const origin = performance.timeOrigin, before = performance.now();
  const observed = new Promise(resolve => {
    const observer = new PerformanceObserver((entries, self, options) => {
      self.disconnect();
      resolve([entries.getEntriesByName('sample').length, entries.getEntriesByType('Mark').length,
        options.droppedEntriesCount]);
    });
    observer.observe({type:'mark'});
    performance.mark('sample');
  });
  const bytes = new Uint8Array(65536);
  const random = [crypto.getRandomValues(bytes) === bytes,
    thrown(() => crypto.getRandomValues(new Uint8Array(65537))),
    thrown(() => Crypto.prototype.getRandomValues.call({}, bytes))];
  const memory = new WebAssembly.Memory({initial:1, maximum:2});
  const table = new WebAssembly.Table({element:'externref', initial:1, maximum:2});
  const growth = [memory.grow(1), thrown(() => memory.grow(1)), memory.buffer.byteLength, memory.grow(0),
    table.grow(1), thrown(() => table.grow(1)), table.length, table.grow(0)];
  const marks = await observed;
  performance.clearMarks('sample');
  return {interfaces, secure:isSecureContext, random, growth, marks,
    clock:[Number.isFinite(origin), origin === performance.timeOrigin, before <= performance.now()],
    navigation:performance.getEntriesByType('navigation').length};
}

export const contractModules = {
  '/contract-helper.js': 'self.importedLocally = 41;',
  '/contract-worker.js': `importScripts('/contract-helper.js');
    (${capabilities})().then(result => postMessage({...result, answer: importedLocally + 1}),
      error => postMessage({error: String(error)}));`,
};

export async function browserCapabilities({page}, base) {
  await page.goto(base + '/two');
  const windowResult = await page.evaluate(capabilities);
  const workerResult = await page.evaluate(() => new Promise((resolve, reject) => {
    const worker = new Worker('/contract-worker.js');
    worker.onmessage = e => { worker.terminate(); resolve(e.data); };
    worker.onerror = e => { worker.terminate(); reject(new Error(e.message)); };
  }));
  for (const [scope, result] of [['window',windowResult], ['worker',workerResult]]) {
    console.log(scope, JSON.stringify(result));
    assert.equal(result.error, undefined);
    assert.equal(result.secure, true);
    assert.deepEqual(result.clock, [true,true,true]);
    assert.deepEqual(result.marks, [1,0,0]);
    assert.deepEqual(result.random, [true,'QuotaExceededError','TypeError']);
    assert.deepEqual(result.growth, [1,'RangeError',131072,2,1,'RangeError',2,2]);
    assert.equal(result.navigation, scope === 'window' ? 1 : 0);
    assert.equal(result.interfaces['Crypto.getRandomValues'][0], 'function');
    if (scope === 'worker') {
      assert.equal(result.answer, 42);
      for (const key of ['navigator.geolocation','navigator.webdriver','HTMLInstallElement','PaymentRequest','PublicKeyCredential'])
        assert.equal(result.interfaces[key], null, key);
    }
  }
}

export async function inspectorDetachedSubtree({page,context}) {
  await page.setContent('<section><span>child</span></section><div>kept</div>');
  const c = await context.newCDPSession(page);
  try {
    await c.send('DOM.enable');
    const {root} = await c.send('DOM.getDocument', {depth:-1});
    const {nodeId} = await c.send('DOM.querySelector', {nodeId:root.nodeId, selector:'section'});
    const changes = [];
    c.on('DOM.childNodeRemoved', e => changes.push(['remove',e.nodeId]));
    c.on('DOM.attributeModified', e => changes.push(['attr',e.value]));
    c.on('DOM.characterDataModified', e => changes.push(['text',e.characterData]));
    await page.evaluate(() => {
      const child = document.querySelector('span');
      child.setAttribute('data-v','one');
      child.setAttribute('data-v','two');
      child.parentNode.remove();
      child.setAttribute('data-v','detached');
      child.firstChild.data = 'detached';
      document.querySelector('div').firstChild.data = 'still attached';
    });
    await c.send('DOM.getAttributes', {nodeId:(await c.send('DOM.querySelector',
      {nodeId:root.nodeId, selector:'div'})).nodeId});
    assert.deepEqual(changes, [['attr','one'],['attr','two'],['remove',nodeId],['text','still attached']]);
  } finally { await c.detach(); }
}

async function moduleTrace() {
  const log = [];
  const options = {get with() {
    log.push('with');
    return {get type() { log.push('type'); return 'json'; }};
  }};
  const spec = {toString() { log.push('specifier'); return '/mod/data.json'; }};
  const pending = import(spec, options);
  log.push('returned');
  queueMicrotask(() => log.push('microtask'));
  const json = await pending;
  log.push('resolved');
  const repeat = await import('/mod/data.json', {with:{type:'json'}});
  const first = await import('/contract-entry.js', {with:Object.create({type:'json'})});
  const second = await import('/contract-entry.js', {with:Object.defineProperty({}, 'type', {value:'json'})});
  let count = 0, rejected;
  await import('/contract-entry.js', {with:{type:'json'}}).then(
    () => { count++; }, e => { count++; rejected = e.name; });
  return [log, json.default.v, json === repeat, first === second, first.value, first.resolved,
    count, rejected, ['%import','%import_source','%meta'].filter(k => Object.hasOwn(self, k))];
}

contractModules['/contract-entry.js'] = `
  import {n} from './mod/lib.js';
  export const value = n;
  export const resolved = import.meta.resolve('./mod/lib.js') === new URL('./mod/lib.js', import.meta.url).href;`;
contractModules['/contract-module-worker.js'] = `
  (${moduleTrace})().then(result => postMessage(result), e => postMessage(String(e)));`;

export async function moduleAttributeOrder({page}, base) {
  await page.goto(base + '/two');
  const windowResult = await page.evaluate(moduleTrace);
  const workerResult = await page.evaluate(() => new Promise((resolve, reject) => {
    const worker = new Worker('/contract-module-worker.js');
    worker.onmessage = e => { worker.terminate(); resolve(e.data); };
    worker.onerror = e => { worker.terminate(); reject(new Error(e.message)); };
  }));
  const expected = [['specifier','with','type','returned','microtask','resolved'],
    'json',true,true,1,true,1,'TypeError',[]];
  assert.deepEqual(windowResult, expected);
  assert.deepEqual(workerResult, expected);
}
