import assert from 'node:assert/strict';

// Use the same small modules on both sides of a dedicated worker message.
async function wasmTrace(received) {
  const W = WebAssembly, header = [0,97,115,109,1,0,0,0];
  const growth = [false,true].map((big,index) => {
    const section = (id,body) => [id,body.length,...body];
    const limits = big ? 5 : 1, type = big ? 0x7e : 0x7f;
    // One page and one externref, each with declared maximum two.
    // f(delta) = memory.grow(delta), g(delta) = table.grow(null,delta).
    const module = received ? received[index] : new W.Module(new Uint8Array([...header,
      ...section(1,[1,0x60,1,type,1,type]), ...section(3,[2,0,0]),
      ...section(4,[1,0x6f,limits,1,2]), ...section(5,[1,limits,1,2]),
      ...section(7,[4,1,109,2,0,1,116,1,0,1,102,0,0,1,103,0,1]),
      ...section(10,[2,6,0,0x20,0,0x40,0,0x0b,9,0,0xd0,0x6f,0x20,0,0xfc,15,0,0x0b]),
    ]));
    const {m,t,f,g} = new W.Instance(module).exports;
    const [zero,one,two,failed] = big ? [0n,1n,2n,-1n] : [0,1,2,-1];
    const rejected = target => {
      try { target.grow(two); return 'grew'; } catch (e) { return e.name; }
    };
    new Uint8Array(m.buffer)[0] = 7;
    t.set(zero,'kept');
    const checks = [f(two) === failed,g(two) === failed,rejected(m),rejected(t),
      f(one) === one,g(one) === one,f(zero) === two,g(zero) === two,
      m.buffer.byteLength,t.length === two,new Uint8Array(m.buffer)[0],new Uint8Array(m.buffer)[65536],
      t.get(zero),t.get(one)];
    return {module,checks};
  });

  const traces = {};
  // A valid module with a single custom section named x. Its marker is
  // ordinary metadata and changing it does not affect validation.
  const bytes = new Uint8Array([...header,0,3,1,120,7]);
  const compiled = new W.Module(bytes);
  const response = () => new Response(bytes,{headers:{'Content-Type':'application/wasm'}});
  for (const [name,call] of Object.entries({
    module:o => new W.Module(bytes,o), validate:o => W.validate(bytes,o),
    compile:o => W.compile(bytes,o), instantiate:o => W.instantiate(bytes,{},o),
    existing:o => W.instantiate(compiled,{},o),
    compileStreaming:o => W.compileStreaming(response(),o),
    instantiateStreaming:o => W.instantiateStreaming(response(),{},o),
  })) {
    bytes[12] = 7;
    const log = traces[name] = [];
    const result = call({
      get builtins() { log.push('builtins'); bytes[12] = 9; return ['js-string']; },
      get importedStringConstants() { log.push('constants'); return 'strings'; },
    });
    log.push('return');
    const value = await result;
    const module = value instanceof W.Module ? value : value.module;
    log.push(module ? new Uint8Array(W.Module.customSections(module,'x')[0])[0] :
      value === true ? 'valid' : value instanceof W.Instance ? 'instance' : 'unexpected');
    if (name === 'existing') continue;
    const marker = new Error('options');
    let phase = 'throw';
    try {
      const pending = call({get builtins() { throw marker; }});
      phase = 'reject';
      if (pending === false) log.push(false);
      else { await pending; log.push('resolved'); }
    } catch (error) { log.push(error === marker ? phase : error.name); }
  }
  try { W.validate({}); } catch (error) { traces.badSource = error.name; }
  const local = {growth:growth.map(item => item.checks),traces};
  if (received) return local;
  const worker = new Worker('/wasm-contract-worker.js');
  try {
    const remote = await new Promise((resolve,reject) => {
      worker.onmessage = e => resolve(e.data);
      worker.onerror = e => reject(new Error(e.message));
      worker.postMessage(growth.map(item => item.module));
    });
    return [local,remote];
  } finally { worker.terminate(); }
}

export const wasmWorker = `onmessage = e => (${wasmTrace})(e.data).then(
  result => postMessage(result), error => postMessage({error:String(error)}));`;

export async function wasmJsApi({page},base) {
  await page.goto(base + '/two');
  const [local,worker] = await page.evaluate(wasmTrace);
  console.log('Wasm JS API',JSON.stringify({local,worker}));
  const checks = [true,true,'RangeError','RangeError',true,true,true,true,131072,true,7,0,'kept',null];
  assert.deepEqual(local.growth,[checks,checks]);
  const trace = ['builtins','constants','return',7,'reject'];
  assert.deepEqual(local.traces,{
    module:['builtins','constants','return',7,'throw'],
    validate:['builtins','constants','return','valid',false], compile:trace,
    instantiate:trace, existing:['return','instance'], compileStreaming:trace, instantiateStreaming:trace,
    badSource:'TypeError',
  });
  assert.deepEqual(worker,local);
}
