import assert from 'node:assert/strict';

export async function debuggerScriptIdentity({page, context, reference}, base) {
  await page.goto(base + '/app');
  await page.setContent('<iframe srcdoc="<p>local frame</p>"></iframe>');
  const c = await context.newCDPSession(page);
  const parsed = [], failed = [], contexts = [], logs = [];
  c.on('Runtime.executionContextCreated', ({context}) => contexts.push(context));
  c.on('Debugger.scriptParsed', ev => parsed.push(ev));
  c.on('Debugger.scriptFailedToParse', ev => failed.push(ev));
  c.on('Runtime.consoleAPICalled', ev => logs.push(ev));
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
    const label = 'local-calc.js';
    const code = 'function calc(n) {\r\n  return n + 1;\r\n}\r\ncalc(41);\r\n//# sourceURL=' + label;
    for (const id of [main,child]) assert.equal((await evaluate(id,code)).result.value,42);
    const entries = parsed.filter(e => e.url === label);
    console.log('Debugger contexts', JSON.stringify(entries.map(e => [e.executionContextId===main,e.executionContextId===child,coords(e),e.hasSourceURL])));
    for (const e of entries) assert.equal(await source(e),code);
    const invalid = 'const = 2;\n//# sourceURL=local-invalid.js';
    assert.ok((await evaluate(child,invalid)).exceptionDetails);
    const error = failed.find(e => e.url === 'local-invalid.js');
    console.log('Debugger syntax', JSON.stringify([error?.executionContextId===child,error && coords(error)]));
    const dynamic = '40+2;\n//# sourceURL=first-label.js\n//# sourceURL=final-label.js';
    assert.equal((await evaluate(main,dynamic)).result.value,42);
    console.log('Debugger label', JSON.stringify(parsed.filter(e => /-label.js$/.test(e.url)).map(e=>[e.url,coords(e)])));

    await c.send('Debugger.setAsyncCallStackDepth', {maxDepth:6});
    await evaluate(child, 'addEventListener("message", function receive(e) { if (e.data==="trace") console.trace("frame-hop") });\n//# sourceURL=receive.js');
    await evaluate(main, 'function startRequest() { fetch("/app").then(function forward() { frames[0].postMessage("trace","*"); }); }\nstartRequest();\n//# sourceURL=send.js');
    const trace = () => logs.find(e => e.args[0]?.value === 'frame-hop')?.stackTrace;
    for (let i=0; i<100 && !trace(); i++) await new Promise(resolve => setTimeout(resolve,10));
    const chain = [];
    for (let st=trace(); st; st=st.parent)
      chain.push([st.description,st.callFrames.map(f => [f.functionName,f.url?.split('/').pop(),parsed.find(e=>e.scriptId===f.scriptId)?.url?.split('/').pop()])]);
    console.log('Debugger frame chain', JSON.stringify(chain));
    await page.goto(base + '/');
    const next = contexts.filter(w => w.auxData?.isDefault).at(-1).id;
    await evaluate(next, code);
    const latest = parsed.filter(e => e.url === label).at(-1);
    console.log('Debugger navigation',JSON.stringify([next!==main,latest?.executionContextId===next,!entries.some(e=>e.scriptId===latest?.scriptId)]));
    if (!reference && entries.length) await assert.rejects(source(entries[0]));
  } finally { await c.detach(); }
}
