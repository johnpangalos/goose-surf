// Fault-injection checks for dispatch bookkeeping, with a stubbed host.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';


function runDispatchTests(source, assert) {
  function extract(start, end) {
    const a = source.indexOf(start), b = source.indexOf(end, a + 1);
    assert(a >= 0 && b > a, 'find dispatch source');
    return source.slice(a, b);
  }
  const compile = new Function('$', 'K', 'EV', 'LIST', 'DATA', 'TOUCHES', 'TOUCH', 'TouchEvent',
    'handlerOf', 'report', 'callHandler', 'listenerLimit', 'slotFor',
    extract('const LEGACY = ', 'const callHandler = ') +
    extract('K.invokeListener = ', 'const removeListener = ') +
    extract('const removeListener = ', '// document.open() clears') +
    extract('const isShadow = ', 'K.PARENT = ') +
    '\nreturn {dispatch};');
  const K = {PARENT: Symbol(), currentEvent: 'outer'};
  const names = ['event', 'listeners', 'data', 'touches', 'touch'].map(x => Symbol(x));
  const [EV, LIST] = names;
  const checkpointFailure = new Error('test checkpoint failure');
  let failCheckpoint = true;
  const $ = {
    isNode: () => false,
    checkpoint() { if (failCheckpoint) throw checkpointFailure; },
    eventListenerHook: () => K.invokeListener,
  };
  const errors = [];
  const {dispatch} = compile($, K, ...names, class {}, () => null, e => errors.push(e),
    () => { throw Error('unexpected handler'); }, -1, () => null);
  const event = type => ({[EV]: {type, trusted: true, related: null, bubbles: true}});
  let after = 0;
  const ev = event('animationend');
  const target = {[LIST]: new Map([
    ['webkitAnimationEnd', [{cb() {}, capture: false, passive: true}]],
    ['animationend', []],
  ])};
  let thrown;
  try { dispatch(target, ev); } catch (e) { thrown = e; }
  assert(thrown === checkpointFailure, 'surface the original host failure');
  assert(K.currentEvent === 'outer', 'restore the previous current event');
  const e = ev[EV];
  assert(!e.dispatching && !e.passive && !e.stop && !e.now, 'clear dispatch flags');
  assert(e.current === null && e.phase === 0 && e.path.length === 0, 'clear dispatch phase and path');
  assert(e.type === 'animationend' && e.target === null, 'restore legacy type and clear a partial target');

  failCheckpoint = false;
  const ordinaryError = new Error('test page listener failure');
  target[LIST].get('animationend').push(
    {cb() { throw ordinaryError; }, once: true, capture: false, passive: false},
    {cb() { after++; }, capture: false, passive: false},
  );
  assert(dispatch(target, ev) && dispatch(target, ev), 'the same event can be dispatched again');
  assert(after === 2 && errors.length === 1 && errors[0] === ordinaryError, 'once listener is reported and later listeners still run');
  assert(e.target === target && e.current === null && K.currentEvent === 'outer', 'normal completion retains the target only');
}

const source = readFileSync(new URL('../src/web/1-core.js', import.meta.url), 'utf8');
runDispatchTests(source, (condition, message) => assert.ok(condition, message));
console.log('PASS event dispatch state');
