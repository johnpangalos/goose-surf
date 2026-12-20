// Exercise event construction, dispatch and listener callbacks in different
// same-origin windows. Run through playwright-features on either host or Chromium.
import assert from 'node:assert/strict';

export async function nestedActivation({page}) {
  await page.setContent('<!doctype html><iframe></iframe><form><button id=outer type=submit></button></form>');
  const rows = await page.evaluate(() => {
    const outer = document.querySelector('button'), form = outer.form;
    const box = outer.appendChild(document.createElement('input'));
    box.type = 'checkbox';
    const rows = [];
    for (const w of [window, frames[0]]) {
      for (const [kind, cancel] of [['MouseEvent',false],['MouseEvent',true],['PointerEvent',false],['Event',false]]) {
        box.checked = false;
        box.indeterminate = true;
        const ev = new w[kind]('click', {bubbles:true, cancelable:true});
        const trace = [];
        const record = e => trace.push([e.currentTarget === box ? 'box' : 'outer',
          e.target === box, e.eventPhase, box.checked, e.defaultPrevented]);
        outer.addEventListener('click', record, {capture:true, once:true});
        box.onclick = e => { record(e); return !cancel; };
        outer.onclick = record;
        box.oninput = () => trace.push('input');
        box.onchange = () => trace.push('change');
        form.onsubmit = () => { trace.push('submit'); return false; };
        const accepted = box.dispatchEvent(ev);
        rows.push([w === window ? 'local' : 'frame',kind,cancel,trace,accepted,
          box.checked,box.indeterminate,ev.target === box,ev.currentTarget,ev.eventPhase,ev.composedPath().length]);
      }
    }
    return rows;
  });
  console.log('nested activation',JSON.stringify(rows));
  assert.equal(rows.length,8);
  for (const [realm,kind,cancel,trace,...after] of rows) {
    const activates = kind !== 'Event', checked = activates && !cancel;
    const expected = [['outer',true,1,activates,false],['box',true,2,activates,false],
                      ['outer',true,3,activates,cancel]];
    if (checked) expected.push('input','change');
    assert.deepEqual(trace,expected,realm+' '+kind+' propagation and activation');
    assert.deepEqual(after,[!cancel,checked,!checked,true,null,0,0],realm+' '+kind+' cleanup');
  }
}

export async function nestedEventGlobals({page}) {
  await page.setContent('<!doctype html><iframe></iframe>');
  const result = await page.evaluate(() => {
    const w = frames[0], target = new w.EventTarget();
    const outer = new Event('outer'), inner = new w.CustomEvent('inner', {detail:12});
    const log = [];
    w.record = (stage,e,ok) => log.push([stage,ok,window.event === outer,w.event === e]);
    w.addEventListener('error',w.Function('e', `
      e.preventDefault();
      record('error',e,e.target === window && e.error instanceof TypeError && e.error.message === 'test listener');
    `));
    const listener = w.eval(`({
      handleEvent(e) {
        record('object',e,this === window.listener && e instanceof CustomEvent && e.detail === 12);
        throw new TypeError('test listener');
      }
    })`);
    w.listener = listener;
    target.addEventListener('inner',listener,{once:true});
    target.addEventListener('inner',w.Function('e', "record('next',e,e.currentTarget === this)"));
    target.addEventListener('outer',function(e) {
      w.record('outer',undefined,e === outer && this === target);
      const accepted = target.dispatchEvent(inner);
      w.record('restored',undefined,accepted && inner.currentTarget === null && inner.eventPhase === 0);
    });
    const accepted = target.dispatchEvent(outer);
    return [log,accepted,window.event === undefined,w.event === undefined,
            inner instanceof CustomEvent,inner instanceof w.CustomEvent,outer.target === target];
  });
  console.log('nested event globals',JSON.stringify(result));
  assert.deepEqual(result,[['outer','object','error','next','restored'].map(stage => [stage,true,true,true]),
                           true,true,true,false,true,true]);
}

export async function eventTimeAndHandlers({page}) {
  await page.setContent('<!doctype html><iframe></iframe>');
  const rows = await page.evaluate(() => [window,frames[0]].map(w => {
    const start = w.performance.now(), ev = new w.GamepadEvent('test'), end = w.performance.now();
    const target = w.document.body, log = [];
    target.onclick = () => log.push('old');
    target.addEventListener('click',e => log.push(['listener',e.defaultPrevented]));
    const replacement = function(e) {
      log.push(['replacement',this === target,window.event === e]);
      return false;
    };
    target.onclick = replacement;
    const set = target.onclick === replacement;
    target.click();
    target.onclick = null;
    target.click();
    return [start <= ev.timeStamp && ev.timeStamp <= end,set,target.onclick === null,log];
  }));
  console.log('event time and handlers',JSON.stringify(rows));
  const expected = [true,true,true,[['replacement',true,true],['listener',true],['listener',false]]];
  assert.deepEqual(rows,[expected,expected]);
}
