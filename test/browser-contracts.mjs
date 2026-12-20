// Independent loopback fixtures used by test/playwright-features.mjs.
// Share expectations across the native host, Node host and pinned Chromium.
import assert from 'node:assert/strict';

// Time-origin and module-microtask controls deliberately share the same branch CI,
// but neither expected trace depends on the other fixture's queued jobs.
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
    observer.observe({type: 'navigation', buffered:true});
    const early = observer.takeRecords();
    if (early.length !== 1 || early[0] !== first) resolve(['unexpected buffered navigation']);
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
    await assert.rejects(set(a, {lineNumber:1, location:{lineNumber:1, scriptId:'123'}}));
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

    // The first departure preserves the live scope for the remaining
    // debugger. The last departure lets the independent caller finish.
    const both = Promise.all([pause(a), pause(b)]);
    const pending = runner.send('Runtime.evaluate', {
      expression:'(function holding(n) { debugger; return n + 1; })(41)'});
    const [,held] = await both;
    await a.detach();
    const live = await b.send('Debugger.evaluateOnCallFrame', {
      callFrameId:held.callFrames[0].callFrameId, expression:'n', returnByValue:true});
    assert.equal(live.result.value,41);
    await b.detach();
    assert.equal((await pending).result.value,42);
  } finally {
    await Promise.all([a.detach().catch(() => {}), b.detach().catch(() => {}), runner.detach()]);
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
  for (const name of ['Navigator','Permissions','PermissionStatus','Geolocation','GeolocationPosition',
    'GeolocationPositionError','GeolocationCoordinates','HTMLGeolocationElement','HTMLInstallElement','HTMLUserMediaElement',
    'PaymentRequest','PaymentResponse','PublicKeyCredential','AuthenticatorResponse','ML','MLContext','MLGraphBuilder','WorkerNavigator',
    'WebGLRenderingContext','WebGL2RenderingContext','VTTCue','AudioContext','VideoDecoder','AudioDecoder',
    'Crypto','SubtleCrypto','CryptoKey']) interfaces[name] = describe(self, name);
  for (const name of ['geolocation','credentials','ml','permissions','mediaCapabilities','webdriver','vendor','languages'])
    interfaces['navigator.' + name] = describe(navigator, name);
  for (const [name, key] of [['Geolocation','getCurrentPosition'],['Geolocation','watchPosition'],
    ['Geolocation','clearWatch'],['HTMLUserMediaElement','setConstraints'],['Permissions','query'],
    ['PaymentRequest','show'],['ML','createContext'],['Crypto','getRandomValues']])
    interfaces[name + '.' + key] = self[name] ? describe(self[name].prototype, key) : null;
  const thrown = f => { try { f(); return null; } catch (e) { return e.name; } };
  // No permission request. query() can be observed without changing state.
  const outcome = async fn => {
    let pending;
    try { pending = fn(); } catch (e) { return 'threw ' + e.name; }
    return pending.then(() => 'resolved', e => 'rejected ' + e.name);
  };
  const proto = Object.getPrototypeOf(navigator);
  const receiver = {};
  for (const key of ['permissions','languages','geolocation','vendor','webdriver']) {
    const d = Object.getOwnPropertyDescriptor(proto, key);
    receiver[key] = d ? thrown(() => d.get.call({})) : 'absent';
  }
  const status = await navigator.permissions.query({name:'geolocation'});
  const optional = {
    receiver, construct:thrown(() => new proto.constructor()),
    languages:[navigator.languages === navigator.languages, Object.isFrozen(navigator.languages)],
    permission:[status.name,status.state,navigator.permissions === navigator.permissions],
    query:[
      await outcome(() => Permissions.prototype.query.call({}, {name:'geolocation'})),
      await outcome(() => navigator.permissions.query({get name() { throw new RangeError(); }})),
      await outcome(() => navigator.permissions.query({name:'unknown-feature'})),
    ],
  };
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
  const memory64 = new WebAssembly.Memory({address:'i64',initial:1n,maximum:2n});
  const table64 = new WebAssembly.Table({address:'i64',element:'externref',initial:1n,maximum:2n});
  const growth64 = [thrown(() => memory64.grow(2n)), memory64.grow(1n) === 1n, memory64.buffer.byteLength,
    thrown(() => table64.grow(2n)), table64.grow(1n,'retained') === 1n, table64.get(1n)];
  const marks = await observed;
  performance.clearMarks('sample');
  return {interfaces, optional, secure:isSecureContext, random, growth, growth64, marks,
    clock:[Number.isFinite(origin), origin === performance.timeOrigin, before <= performance.now()],
    navigation:performance.getEntriesByType('navigation').length};
}

export const contractModules = {
  '/contract-helper.js': 'self.importedLocally = 41;',
  '/contract-bom.json': '\uFEFF{"value":42}',
  '/contract-bom.js': '\uFEFFalpha\uFEFFbeta',
  '/contract-worker.js': `importScripts('/contract-helper.js');
    (${capabilities})().then(result => postMessage({...result, answer: importedLocally + 1}),
      error => postMessage({error: String(error)}));`,
};

function runWorker(url) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(url);
    worker.onmessage = e => { worker.terminate(); resolve(e.data); };
    worker.onerror = e => { worker.terminate(); reject(new Error(e.message)); };
  });
}

function checkOptional(result, worker, reference) {
  const {interfaces} = result;
  // describe() returns [type, arity, getter, setter, writable, enumerable, configurable].
  const constructor = (arity = 0) => ['function',arity,false,false,true,false,true];
  const method = arity => ['function',arity,false,false,true,true,true];
  const getter = (type = 'object') => [type,null,true,false,false,true,true];
  const check = (keys, expected) => {
    for (const key of keys) assert.deepEqual(interfaces[key], expected, key);
  };
  check(['Permissions','PermissionStatus',worker ? 'WorkerNavigator' : 'Navigator'], constructor());
  check(['Permissions.query'], method(1));
  check(['navigator.permissions','navigator.languages'], getter());
  check([worker ? 'Navigator' : 'WorkerNavigator','ML','MLContext','MLGraphBuilder','navigator.ml','ML.createContext'], null);
  check(['Geolocation','GeolocationPosition','GeolocationCoordinates','GeolocationPositionError',
    'HTMLGeolocationElement','HTMLInstallElement','HTMLUserMediaElement'], worker ? null : constructor());
  check(['Geolocation.getCurrentPosition','Geolocation.watchPosition','Geolocation.clearWatch'], worker ? null : method(1));
  check(['HTMLUserMediaElement.setConstraints'], worker ? null : method(0));
  check(['navigator.geolocation','navigator.credentials'], worker ? null : getter());
  check(['navigator.webdriver'], worker ? null : getter('boolean'));
  check(['navigator.vendor'], worker ? null : getter('string'));
  // Inspect exposure only. No request, account or transaction is created.
  const platform = reference && !worker;
  check(['PaymentRequest'], platform ? constructor(1) : null);
  check(['PaymentRequest.show'], platform ? method(0) : null);
  check(['PaymentResponse','PublicKeyCredential','AuthenticatorResponse'], platform ? constructor() : null);

  const windowGetter = worker ? 'absent' : 'TypeError';
  assert.deepEqual(result.optional, {
    receiver:{permissions:'TypeError', languages:'TypeError', geolocation:windowGetter,
      vendor:windowGetter, webdriver:windowGetter},
    construct:'TypeError', languages:[true,true],
    permission:['geolocation','prompt',true],
    query:['rejected TypeError','rejected RangeError','rejected TypeError'],
  });
}

// Check descriptors and denied capabilities without invoking real platform services.
export async function browserCapabilities({page, reference}, base) {
  await page.goto(base + '/two');
  const windowResult = await page.evaluate(capabilities);
  const workerResult = await page.evaluate(runWorker, '/contract-worker.js');
  for (const [scope, result] of [['window',windowResult], ['worker',workerResult]]) {
    console.log(scope, JSON.stringify(result));
    assert.equal(result.error, undefined);
    assert.equal(result.secure, true);
    assert.deepEqual(result.clock, [true,true,true]);
    assert.deepEqual(result.marks, [1,0,0]);
    assert.deepEqual(result.random, [true,'QuotaExceededError','TypeError']);
    assert.deepEqual(result.growth, [1,'RangeError',131072,2,1,'RangeError',2,2]);
    assert.deepEqual(result.growth64, ['RangeError',true,131072,'RangeError',true,'retained']);
    assert.equal(result.navigation, scope === 'window' ? 1 : 0);
    assert.equal(result.interfaces['Crypto.getRandomValues'][0], 'function');
    checkOptional(result, scope === 'worker', reference);
    if (scope === 'worker') assert.equal(result.answer, 42);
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
  const bom = await import('/contract-bom.json', {with:{type:'json'}});
  const text = await import('/contract-bom.js', {with:{type:'text'}});
  const first = await import('/contract-entry.js', {with:Object.create({type:'json'})});
  const second = await import('/contract-entry.js', {with:Object.defineProperty({}, 'type', {value:'json'})});
  let count = 0, rejected;
  await import('/contract-entry.js', {with:{type:'json'}}).then(
    () => { count++; }, e => { count++; rejected = e.name; });
  return [log, json.default.v, json === repeat, bom.default.value, text.default, first === second, first.value, first.resolved,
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
  const workerResult = await page.evaluate(runWorker, '/contract-module-worker.js');
  const expected = [['specifier','with','type','returned','microtask','resolved'],
    'json',true,42,'alpha\uFEFFbeta',true,1,true,1,'TypeError',[]];
  assert.deepEqual(windowResult, expected);
  assert.deepEqual(workerResult, expected);
}

async function traceGraph() {
  const log = self.order = [];
  const outcomes = [];
  const observe = promise => promise.then(() => outcomes.push('resolved'),
    reason => outcomes.push(reason === 0 ? 'zero' : reason === null ? 'null' : reason?.name ?? 'other'));
  // Exceptions in specifier conversion and attribute collection reject the
  // returned promise. They run before a module can be selected.
  await observe(import({toString() { log.push('specifier'); throw new RangeError(); }},
    {get with() { log.push('unexpected'); }}));
  await observe(import('/mod/data.json', {with:{get type() { log.push('type'); return 0; },
    get extra() { log.push('extra'); throw new RangeError(); }}}));
  await observe(import('/mod/data.json', {with:{type:0}}));
  const first = import('/graph/entry.js');
  log.push('returned');
  queueMicrotask(() => log.push('caller job'));
  const entry = await first;
  log.push('resolved');
  const same = entry === await import('/graph/entry.js');
  const json = await import('/mod/data.json', {with:{type:'json'}});
  const text = await import('/mod/data.json', {with:{type:'text'}});
  const typed = [entry.data === json, entry.raw === text, json !== text, json.default.v, text.default];
  await observe(import('/mod/data.json'));
  for (const name of ['zero','null']) {
    const url = '/graph/' + name + '.js';
    await observe(import(url));
    await observe(import(url));
  }
  return {log, outcomes, same, typed, meta:entry.meta};
}

Object.assign(contractModules, {
  '/graph/leaf.js': `
    self.order.push('leaf');
    queueMicrotask(() => self.order.push('leaf job'));`,
  '/graph/entry.js': `
    import './leaf.js';
    import * as data from '../mod/data.json' with {type:'json'};
    import * as raw from '../mod/data.json' with {type:'text'};
    export {data,raw};
    self.order.push('entry');
    queueMicrotask(() => self.order.push('entry job'));
    export const meta = import.meta.resolve('../mod/data.json') === new URL('/mod/data.json', location.href).href;`,
  '/graph/zero.js': `self.order.push('zero'); throw 0;`,
  '/graph/null.js': `self.order.push('null'); await 0; throw null;`,
  '/graph/worker.js': `(${traceGraph})().then(x => postMessage(x), e => postMessage(String(e)));`,
  '/graph-sw.js': `
    const log = ['start'];
    queueMicrotask(() => log.push('before'));
    import({toString() { log.push('specifier'); return './mod/lib.js'; }},
      {get with() { log.push('with'); return {}; }}).then(
        () => log.push('loaded'), e => log.push(e.name));
    queueMicrotask(() => log.push('after'));
    log.push('end');
    addEventListener('install', () => log.push('install'));
    addEventListener('message', e => e.source.postMessage(log));`,
});

export async function moduleGraphOrder({page}, base) {
  await page.goto(base + '/two');
  const windowResult = await page.evaluate(traceGraph);
  const workerResult = await page.evaluate(runWorker, '/graph/worker.js');
  const serviceResult = await page.evaluate(async () => {
    const sw = navigator.serviceWorker;
    const reg = await sw.register('/graph-sw.js', {scope:'/two'});
    try {
      const active = (await sw.ready).active;
      return await new Promise(resolve => {
        sw.onmessage = e => resolve(e.data);
        active.postMessage('trace');
      });
    } finally { await reg.unregister(); }
  });
  console.log('module trace', JSON.stringify({windowResult,workerResult,serviceResult}));
  const expected = {
    log:['specifier','type','extra','returned','caller job','leaf','entry','leaf job','entry job','resolved','zero','null'],
    outcomes:['RangeError','RangeError','TypeError','TypeError','zero','zero','null','null'],
    same:true, typed:[true,true,true,'json','{"v":"json"}'], meta:true,
  };
  assert.deepEqual(windowResult, expected);
  assert.deepEqual(workerResult, expected);
  assert.deepEqual(serviceResult, ['start','specifier','with','end','before','TypeError','after','install']);
}

export async function mediaCapabilityReporting({page}, base) {
  await page.goto(base + '/two');
  const result = await page.evaluate(async () => {
    const video = document.createElement('video');
    const caps = navigator.mediaCapabilities;
    const bogus = 'video/unknown; codecs="imaginary"';
    const data = {width:320, height:240, bitrate:800000, framerate:30, contentType:bogus};
    const probe = async config => {
      try {
        const info = await caps.decodingInfo(config);
        return [info.supported, info.smooth, info.powerEfficient, info.keySystemAccess === null];
      } catch (error) { return error.name; }
    };
    const mp4 = 'video/mp4; codecs="avc1.42C01E"';
    const file = await caps.decodingInfo({type:'file', video:{...data, contentType:mp4}});
    return [video.canPlayType(bogus), await probe({type:'file', video:data}),
      await probe({type:'file', audio:{contentType:'audio/unknown'}}),
      await probe({type:'file'}), await probe({type:'file', video:{...data,framerate:0}}),
      await probe({type:'file', video:{...data,contentType:'text/plain'}}),
      await probe({type:'file', video:{...data,bitrate:1n}}),
      await probe({type:'file', video:{...data,contentType:'video/mp4; metadata=foo'}}),
      (await caps.encodingInfo({type:'webrtc', video:{...data, contentType:'video/unknown'}})).supported,
      file.supported === (video.canPlayType(mp4) === 'probably')];
  });
  assert.deepEqual(result, ['', [false,false,false,true], [false,false,false,true],
    'TypeError','TypeError','TypeError','TypeError','TypeError',false,true]);
}

export async function webglBufferTransfer({page}) {
  const result = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 8;
    const gl = canvas.getContext('webgl', {antialias:false, preserveDrawingBuffer:true});
    const t = gl.ARRAY_BUFFER, b = gl.createBuffer();
    let wrongObject;
    try { gl.isBuffer({}); } catch (e) { wrongObject = e.name; }
    const values = [wrongObject, gl.getBufferParameter(123, gl.BUFFER_SIZE),
      gl.getError() === gl.INVALID_ENUM, gl.isBuffer(b)];
    gl.bindBuffer(t,b);
    values.push(gl.isBuffer(b), gl.getParameter(gl.ARRAY_BUFFER_BINDING) === b,
      gl.getBufferParameter(t, gl.BUFFER_SIZE), gl.getBufferParameter(t, gl.BUFFER_USAGE) === gl.STATIC_DRAW);
    gl.bufferData(t,16,gl.DYNAMIC_DRAW);
    const source = new Uint16Array([100,10,20,30,200]);
    gl.bufferSubData(t,10,source.subarray(1,4));
    values.push(gl.getError(), gl.getBufferParameter(t,gl.BUFFER_SIZE),
      gl.getBufferParameter(t,gl.BUFFER_USAGE) === gl.DYNAMIC_DRAW);
    gl.bufferSubData(t,12,source.subarray(1,4));
    values.push(gl.getError() === gl.INVALID_VALUE);
    // Only the final two vertices come from the subrange. Mutating the
    // source afterwards must not affect the uploaded bytes.
    const program = gl.createProgram();
    for (const [type, text] of [
      [gl.VERTEX_SHADER, 'attribute vec2 v; void main(){gl_Position=vec4(v,0.0,1.0);}'],
      [gl.FRAGMENT_SHADER, 'precision mediump float; void main(){gl_FragColor=vec4(1.0,0.0,0.0,1.0);}'],
    ]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader,text);
      gl.compileShader(shader);
      gl.attachShader(program,shader);
    }
    gl.linkProgram(program);
    gl.useProgram(program);
    gl.bufferData(t,new Float32Array([-1,-1,-1,-1,-1,-1]),gl.STATIC_DRAW);
    const vertices = new Float32Array([42,1,-1,-1,1,42]);
    gl.bufferSubData(t,8,vertices.subarray(1,5));
    vertices.fill(0);
    const index = gl.getAttribLocation(program,'v');
    gl.enableVertexAttribArray(index);
    gl.vertexAttribPointer(index,2,gl.FLOAT,false,0,0);
    gl.drawArrays(gl.TRIANGLES,0,3);
    const pixel = new Uint8Array(4);
    gl.readPixels(1,1,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);
    values.push(...pixel,canvas.toDataURL().startsWith('data:image/png;base64,'));
    gl.deleteBuffer(b); gl.deleteBuffer(b);
    values.push(gl.isBuffer(b), gl.getParameter(gl.ARRAY_BUFFER_BINDING) === null, gl.getError());
    return values;
  });
  assert.deepEqual(result, ['TypeError',null,true,false,true,true,0,true,0,16,true,true,
    255,0,0,255,true,false,true,0]);
}
