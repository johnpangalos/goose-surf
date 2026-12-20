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
