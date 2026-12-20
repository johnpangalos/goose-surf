// Deterministic timeline and observer checks without a browser process.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';


function runTimelineTests(source, assert) {
  function realm(document) {
    const tasks = [];
    let onFull = () => {}, time = 0;
    let fullEvents = 0;
    const G = document ? {document: {}} : {};
    const K = {origin: document ? 10 : 20, now: () => ++time};
    const hide = (obj, key, value) => Object.defineProperty(obj, key, {value, writable: true});
    const need = (n, args) => { if (args.length < n) throw new TypeError('Too few arguments'); };
    const fail = (name, message) => { throw Object.assign(new Error(message), {name}); };
    const getters = (prototype, methods) => {
      for (const [name, get] of Object.entries(methods)) Object.defineProperty(prototype, name, {get});
    };
    const evaluate = new Function(
      'G', 'K', '$', 'EventTarget', 'hide', 'need', 'tag', 'illegal', 'str',
      'fail', 'setTimeout', 'fireSimple', 'pageOrigin', 'report', 'onHandlers', 'getters', 'toULong',
      source + '\nreturn {PerformanceObserver};',
    );
    const {PerformanceObserver} = evaluate(
      G, K, {symbol: Symbol}, class {}, hide, need, () => {},
      () => { throw new TypeError('Illegal constructor'); }, String, fail,
      f => tasks.push(f), (target, kind) => {
        assert(target === G.performance && kind === 'resourcetimingbufferfull', 'buffer event target');
        fullEvents++;
        onFull();
      }, () => 'http://localhost', error => { throw error; }, () => {}, getters, n => Number(n) >>> 0,
    );
    K.url = K.times.url = 'http://localhost/initial';
    return {
      K,
      Observer: PerformanceObserver,
      performance: G.performance,
      add(n) { K.recordResource('fetch', 'http://localhost/r' + n, K.now(), {status: 200}); },
      drain() {
        let turns = 0;
        while (tasks.length) {
          assert(++turns <= 32, 'overflow tasks stop');
          tasks.shift()();
        }
      },
      onFull(f) { onFull = f; },
      get fullEvents() { return fullEvents; },
    };
  }
  const names = entries => entries.map(e => Number(e.name.split('/r').at(-1))).join(',');
  const checkThrows = (f, name) => {
    try { f(); } catch (error) { assert(error.name === name, 'expected ' + name); return; }
    assert(false, 'expected throw ' + name);
  };
  for (const document of [true, false]) {
    const b = realm(document);
    const first = b.performance.getEntriesByType('navigation')[0];
    if (document) {
      const observed = [];
      const observer = new b.Observer(l => observed.push(...l.getEntries()));
      observer.observe({type: 'navigation'});
      assert(first === b.performance.getEntries()[0], 'navigation identity');
      assert(first.duration === 0, 'load initially incomplete');
      b.K.times.domInteractive = 3;
      b.K.times.loadEventEnd = 9;
      b.K.finishNavigationTiming();
      b.drain();
      assert(observed.length === 1 && observed[0] === first, 'live navigation observer at load');
      assert(first.duration === 9 && first.loadEventEnd === 9 && first.domInteractive === 3, 'live navigation timing');
      observer.disconnect();
      b.K.url = 'http://localhost/changed';
      assert(b.performance.getEntriesByName('http://localhost/initial')[0] === first, 'same-document URL change');
      b.K.times = {url: b.K.url};
      const next = b.performance.getEntriesByType('navigation')[0];
      assert(next !== first && first.duration === 9 && next.duration === 0, 'replacement document has its own entry');
    } else assert(!first, 'no worker navigation');
    b.performance.setResourceTimingBufferSize(1);
    const delivered = [];
    const live = new b.Observer((list, observer, options) => delivered.push([names(list.getEntries()), options.droppedEntriesCount]));
    live.observe({type: 'resource'});
    b.onFull(() => { b.performance.clearResourceTimings(); b.performance.setResourceTimingBufferSize(2); });
    b.add(1); b.add(2); b.add(3);
    assert(names(b.performance.getEntriesByType('resource')) === '1', 'overflow not visible synchronously');
    b.drain();
    assert(b.fullEvents === 1 && names(b.performance.getEntriesByType('resource')) === '2,3', 'recover complete FIFO after clearing');
    assert(JSON.stringify(delivered) === '[["1,2,3",2]]', 'count both primary-buffer overflows, including recovered entries');
    live.disconnect();
    checkThrows(() => live.observe({entryTypes: ['resource']}), 'InvalidModificationError');
    const invalid = new b.Observer(() => {});
    checkThrows(() => invalid.observe({entryTypes: ['resource'], buffered: false}), 'TypeError');
    invalid.observe({type:'Resource'});
    checkThrows(() => invalid.observe({entryTypes:['resource']}), 'InvalidModificationError');

    const c = realm(document);
    c.performance.setResourceTimingBufferSize(1);
    c.add(1); c.add(2); c.add(3); c.drain();
    assert(c.fullEvents === 1 && names(c.performance.getEntriesByType('resource')) === '1', 'no progress drops overflow');
    let after;
    const late = new c.Observer((l, o, opts) => { after = [names(l.getEntries()), opts.droppedEntriesCount]; });
    late.observe({type: 'resource', buffered: true}); c.drain();
    assert(JSON.stringify(after) === '["1",2]', 'buffered observer reports dropped entries');
    c.performance.clearResourceTimings();
    c.add(4); c.add(5); c.drain();
    assert(c.fullEvents === 2, 'overflow can schedule again after no-progress event');
    late.disconnect();
    c.performance.clearResourceTimings();
    after = undefined;
    late.observe({type:'resource', buffered:true}); c.drain();
    assert(after === undefined, 'a dropped count alone must not trigger an empty callback');
    c.add(6); c.drain();
    assert(JSON.stringify(after) === '["6",3]', 'clearing entries retains counts for the next delivery');

    const reentrant = realm(document);
    reentrant.performance.setResourceTimingBufferSize(1);
    reentrant.onFull(() => { reentrant.performance.clearResourceTimings(); reentrant.add(3); });
    reentrant.add(1); reentrant.add(2); reentrant.drain();
    assert(reentrant.fullEvents === 1 && names(reentrant.performance.getEntriesByType('resource')) === '2', 'reentrant handlers that do not reduce overflow cannot loop');

    const d = realm(document);
    d.performance.setResourceTimingBufferSize(0);
    d.onFull(() => d.performance.setResourceTimingBufferSize(300));
    for (let i = 0; i < 260; i++) d.add(i);
    d.drain();
    const saved = d.performance.getEntriesByType('resource');
    let count;
    new d.Observer((list, observer, options) => { count = options.droppedEntriesCount; })
      .observe({type:'resource', buffered:true});
    d.drain();
    assert(count === 260, 'count overflow beyond the transient limit exactly once');
    assert(saved.length === 250 && Number(saved.at(-1).name.split('/r').at(-1)) === 249, 'transient queue bound keeps the earliest entries');
    assert(b.performance.timeOrigin === (document ? 10 : 20) && c.performance.timeOrigin === b.performance.timeOrigin, 'time origin stays unchanged');
  }
}

const source = readFileSync(new URL('../src/web/5-performance.js', import.meta.url), 'utf8');
runTimelineTests(source, (condition, message) => assert.ok(condition, message));
console.log('PASS performance timeline');
