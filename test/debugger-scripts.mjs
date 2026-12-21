import assert from 'node:assert/strict';

export async function debuggerScriptIdentity({page, context, reference}, base) {
  await page.goto(base + '/app');
  await page.setContent('<iframe srcdoc="<p>local frame</p>"></iframe>');
  const c = await context.newCDPSession(page);
  const parsed = [], failed = [], contexts = [];
  c.on('Runtime.executionContextCreated', ({context}) => contexts.push(context));
  c.on('Debugger.scriptParsed', ev => parsed.push(ev));
  c.on('Debugger.scriptFailedToParse', ev => failed.push(ev));
  const evaluate = (contextId, expression) => c.send('Runtime.evaluate', {contextId, expression, returnByValue:true});
  const source = async ({scriptId}) => (await c.send('Debugger.getScriptSource', {scriptId})).scriptSource;
  const coords = e => [e.startLine,e.startColumn,e.endLine,e.endColumn,e.length];
  try {
    await c.send('Runtime.enable');
    await c.send('Debugger.enable');
    const {frameTree} = await c.send('Page.getFrameTree');
    const world = frame => contexts.find(w => w.auxData?.isDefault && w.auxData.frameId === frame.id).id;
    const main = world(frameTree.frame), child = world(frameTree.childFrames[0].frame);
    assert.notEqual(child, main);

    // The same URL and text in two execution contexts have distinct IDs.
    const label = 'local-calc.js';
    const code = 'function calc(n) {\r\n  return n + 1;\r\n}\r\ncalc(41);\r\n//# sourceURL=' + label;
    for (const id of [main,child]) assert.equal((await evaluate(id,code)).result.value,42);
    const entries = parsed.filter(e => e.url === label);
    assert.deepEqual(entries.map(e => e.executionContextId), [main,child]);
    assert.notEqual(entries[0].scriptId,entries[1].scriptId);
    for (const e of entries) {
      assert.equal(await source(e),code);
      assert.equal(e.hasSourceURL,true);
      assert.deepEqual(coords(e),[0,0,4,27,code.length]);
    }
    const invalid = 'const = 2;\n//# sourceURL=local-invalid.js';
    assert.ok((await evaluate(child,invalid)).exceptionDetails);
    const error = failed.find(e => e.url === 'local-invalid.js');
    assert.equal(error?.executionContextId,child);
    assert.deepEqual(coords(error),[0,0,1,30,invalid.length]);
    assert.ok(!parsed.some(e => e.url === error.url || e.scriptId === error.scriptId));

    const dynamic = '40+2;\n//# sourceURL=first-label.js\n//# sourceURL=final-label.js';
    assert.equal((await evaluate(main,dynamic)).result.value,42);
    const named = parsed.filter(e => e.url.endsWith('-label.js'));
    assert.deepEqual(named.map(e => e.url),['final-label.js']);
    assert.equal(await source(named[0]),dynamic);
    assert.deepEqual(coords(named[0]),[0,0,2,28,dynamic.length]);
    console.log('Debugger scripts', JSON.stringify([coords(entries[0]),coords(error),named[0].url]));

    // Keep the full chain on one local page and its srcdoc child.
    await c.send('Debugger.setAsyncCallStackDepth', {maxDepth:6});
    const trace = new Promise(resolve => c.on('Runtime.consoleAPICalled', e => {
      if (e.args[0]?.value === 'frame-hop') resolve(e.stackTrace);
    }));
    await evaluate(child, 'addEventListener("message", function receive(e) { if (e.data==="trace") console.trace("frame-hop") });\n//# sourceURL=receive.js');
    await evaluate(main, 'function startRequest() { fetch("/app").then(function forward() { frames[0].postMessage("trace","*"); }); }\nstartRequest();\n//# sourceURL=send.js');
    const chain = [];
    for (let st=await trace; st; st=st.parent) {
      const top = st.callFrames[0];
      const script = parsed.find(e => e.scriptId === top.scriptId);
      chain.push([st.description,top.functionName,script?.url]);
    }
    console.log('Debugger frame chain', JSON.stringify(chain));
    assert.deepEqual(chain, [
      [undefined,'receive','receive.js'],
      ['postMessage','forward','send.js'],
      ['Promise.then','startRequest','send.js'],
    ]);

    // Leave a hole before a live pair of sibling closures, then dispose
    // the frame and enough scripts to exercise both packing and ID reuse.
    assert.equal((await evaluate(main, 'window.discard = new Function("stale", "return stale"); 1')).result.value,1);
    const retained = `window.pair = (function make(value) {
      return [function kept(n) {
        let local = n + 1;
        debugger;
        return local + value;
      }, () => value];
    })(11); 1
    //# sourceURL=retained-scopes.js`;
    assert.equal((await evaluate(main,retained)).result.value,1);
    const original = parsed.find(s => s.url === 'retained-scopes.js');
    assert.equal(original.executionContextId,main);
    assert.equal((await evaluate(main,`
      document.querySelector('iframe').remove();
      window.discard = null;
      for (let i = 0; i < 140; i++) window.last = new Function('return ' + i);
      last()
    `)).result.value,139);
    for (const value of [11,12]) {
      await c.send('HeapProfiler.collectGarbage');
      assert.equal(await source(original),retained);
      const paused = new Promise(resolve => c.once('Debugger.paused',resolve));
      const result = page.evaluate(() => window.pair[0](4));
      const {callFrames:[frame]} = await paused;
      try {
        assert.equal(frame.location.scriptId,original.scriptId);
        for (const [type,name,expected] of [['local','local',5],['closure','value',value]]) {
          const scopeNumber = frame.scopeChain.findIndex(s => s.type === type);
          assert.ok(scopeNumber >= 0,type);
          const objectId = frame.scopeChain[scopeNumber].object.objectId;
          const {result:props} = await c.send('Runtime.getProperties',{objectId,ownProperties:true});
          assert.equal(props.find(p => p.name === name)?.value?.value,expected);
          await c.send('Debugger.setVariableValue',{callFrameId:frame.callFrameId,scopeNumber,
            variableName:name,newValue:{value:expected+1}});
        }
      } finally { await c.send('Debugger.resume'); }
      assert.equal(await result,6+value+1);
      assert.equal((await evaluate(main,'pair[1]()')).result.value,value+1);
      // Drop the tail and compile a new function at a reusable position.
      assert.equal((await evaluate(main,'window.last = null; 1')).result.value,1);
      await c.send('HeapProfiler.collectGarbage');
      assert.equal((await evaluate(main,'new Function("fresh", "return fresh + 1")(41)')).result.value,42);
    }

    // A persisted ID must remain usable across packing and later ID reuse.
    const pinned = await c.send('Runtime.compileScript', {
      expression:'40 + 2', sourceURL:'pinned.js', executionContextId:main, persistScript:true
    });
    assert.equal(typeof pinned.scriptId,'string');
    // After a second gap, keep a direct eval with an unscoped root and
    // a child without local bindings. The pinned script has yet to run.
    assert.equal((await evaluate(main,`
      for (let i = 0; i < 140; i++) window.last = new Function("return " + i);
      window.emptyScope = eval("() => 42");
      last()
    `)).result.value,139);
    await c.send('HeapProfiler.collectGarbage');
    assert.equal((await evaluate(main,'emptyScope()')).result.value,42);
    const ran = await c.send('Runtime.runScript', {scriptId:pinned.scriptId, executionContextId:main});
    assert.equal(ran.result.value,42);

    await page.goto(base + '/');
    const next = contexts.filter(w => w.auxData?.isDefault).at(-1).id;
    assert.notEqual(next,main);
    assert.equal((await evaluate(next,code)).result.value,42);
    const latest = parsed.filter(e => e.url === label).at(-1);
    assert.equal(latest.executionContextId,next);
    assert.ok(!entries.some(e => e.scriptId === latest.scriptId));
    assert.equal(await source(latest),code);
    if (!reference) await assert.rejects(source(entries[0]));
  } finally { await c.detach(); }
}
