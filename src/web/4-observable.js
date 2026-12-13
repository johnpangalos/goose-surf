// Observable subscriptions share a producer until its last observer leaves.
(() => {
const SOURCE = $.symbol('observable source'), SUB = $.symbol('subscriber');
const object = v => v !== null && (typeof v === 'object' || typeof v === 'function');
const callable = fn => {
  if (typeof fn !== 'function') throw new TypeError('Expected a function');
  return fn;
};
const source = o => {
  if (!o || !o[SOURCE]) throw new TypeError('Illegal invocation');
  return o[SOURCE];
};
const state = s => {
  if (!s || !s[SUB]) throw new TypeError('Illegal invocation');
  return s[SUB];
};
const getSignal = options => {
  if (options == null) return;
  if (!object(options)) throw new TypeError('Expected a dictionary');
  const signal = options.signal;
  if (signal !== undefined) signalOf(signal);
  return signal;
};
const observer = (v, inspector) => {
  if (typeof v === 'function') return {next:v};
  const o = {};
  if (v == null) return o;
  if (!object(v)) throw new TypeError('Expected an observer');
  for (const k of inspector ? ['abort','complete','error','next','subscribe'] : ['complete','error','next']) {
    const f = v[k];
    if (f !== undefined) o[k] = callable(f);
  }
  return o;
};
const invoke = (fn, ...args) => {
  if (!fn || K.left) return;
  try { fn(...args); } catch (e) { report(e); }
};
const close = (d, reason) => {
  // Clear the producer before any user code runs. A teardown can start a
  // new subscription, including to this same Observable.
  d.active = false;
  d.source.live = null;
  const list = d.list;
  d.list = [];
  for (const o of list) if (o.signal) o.signal[ALGOS].delete(o.cancel);
  try { abortSignal(d.signal, reason); }
  finally { while (d.teardowns.length) invoke(d.teardowns.pop()); }
  return list;
};
const push = (s, v) => {
  const d = state(s);
  if (!d.active || K.left) return;
  for (const o of d.list.slice()) invoke(o.next, v);
};
const failSubscription = (s, e) => {
  const d = state(s);
  if (K.left) return;
  if (!d.active) { report(e); return; }
  for (const o of close(d, e)) {
    if (o.error) invoke(o.error, e);
    else report(e);
  }
};
const finish = s => {
  const d = state(s);
  if (!d.active || K.left) return;
  for (const o of close(d)) invoke(o.complete);
};
class Subscriber {
  constructor() { illegal(); }
  get active() { return state(this).active; }
  get signal() { return state(this).signal; }
  next(value) { need(1, arguments, "'next' on 'Subscriber'"); push(this, value); }
  error(error) { need(1, arguments, "'error' on 'Subscriber'"); failSubscription(this, error); }
  complete() { finish(this); }
  addTeardown(teardown) {
    const d = state(this);
    callable(teardown);
    if (d.active) d.teardowns.push(teardown);
    else invoke(teardown);
  }
}
tag(Subscriber, 'Subscriber');
const listen = (obs, handlers, signal) => {
  const src = source(obs), previous = src.live;
  if (K.left) return;
  const s = previous || Object.create(Subscriber.prototype);
  const d = previous ? state(s) : hide(s, SUB, {
    source:src, active:true, signal:newSignal(), list:[], teardowns:[]
  });
  src.live = s;
  if (signal && signal[AB].aborted) {
    if (!previous) close(d, signal[AB].reason);
  } else {
    d.list.push(handlers);
    if (signal) {
      handlers.signal = signal;
      handlers.cancel = () => {
        const i = d.list.indexOf(handlers);
        if (i < 0) return;
        d.list.splice(i, 1);
        if (!d.list.length) close(d, signal[AB].reason);
      };
      onAbort(signal, handlers.cancel);
    }
  }
  if (!previous) {
    const start = src.start;
    try { start(s); } catch (e) { failSubscription(s, e); }
  }
};
const method = (v, key) => {
  const f = v[key];
  return f == null ? null : callable(f);
};
const resultObject = v => {
  if (!object(v)) throw new TypeError('Iterator result must be an object');
  return v;
};
const iterate = (value, asyncHint, s) => {
  // Lookup occurs both at conversion and on each new subscription. The
  // iterator itself, and its next method, belong to one producer.
  const d = state(s);
  if (!d.active) return;
  const asyncMethod = asyncHint && method(value, Symbol.asyncIterator);
  const iterator = resultObject((asyncMethod || callable(value[Symbol.iterator])).call(value));
  let next;
  try { next = iterator.next; }
  catch (e) {
    if (!asyncHint) throw e;
    Promise.resolve().then(() => failSubscription(s, e));
    return;
  }
  if (!d.active) return;
  const returned = value => {
    if (!object(value)) throw new TypeError('Expected return() to return an Object');
  };
  const end = () => {
    const ret = method(iterator, 'return');
    if (!ret) return;
    if (asyncHint) {
      try { Promise.resolve(ret.call(iterator, d.signal[AB].reason)).then(returned); }
      catch (e) { Promise.reject(e); }
    } else returned(ret.call(iterator, d.signal[AB].reason));
  };
  onAbort(d.signal, end);
  const done = () => { d.signal[ALGOS].delete(end); finish(s); };
  const error = e => { d.signal[ALGOS].delete(end); failSubscription(s, e); };
  if (!asyncHint) {
    try {
      while (d.active) {
        const step = resultObject(next.call(iterator));
        if (step.done) { done(); break; }
        push(s, step.value);
      }
    } catch (e) { error(e); }
    return;
  }
  const advance = () => {
    let promise;
    try {
      const step = next.call(iterator);
      if (asyncMethod) promise = Promise.resolve(step);
      else {
        const complete = !!resultObject(step).done;
        promise = Promise.resolve(step.value).then(value => ({done:complete, value}));
      }
    } catch (e) { promise = Promise.reject(e); }
    promise.then(step => {
      // A pending next() must still process its result after abort.
      // Only starting another iteration depends on activity.
      try {
        if (resultObject(step).done) { done(); return; }
        push(s, step.value);
        if (d.active) advance();
      } catch (e) { error(e); }
    }, error);
  };
  advance();
};
const fromValue = v => {
  if (object(v)) {
    if (v[SOURCE]) return v;
    const asyncHint = !!method(v, Symbol.asyncIterator);
    if (asyncHint || method(v, Symbol.iterator)) return new Observable(s => iterate(v, asyncHint, s));
    if (v instanceof Promise) return new Observable(s => {
      Promise.prototype.then.call(v, x => { push(s, x); finish(s); }, e => failSubscription(s, e));
    });
  }
  throw new TypeError('Value cannot be converted to an Observable');
};
// Operators subscribe with the downstream signal. Closing the destination
// also releases the upstream subscription during synchronous iteration.
const direct = (s, next) => ({
  next:next || (v => push(s, v)), error:e => failSubscription(s, e), complete:() => finish(s)
});
const transform = (src, op, fn, amount) => {
  source(src);
  return new Observable(s => {
    const d = state(s);
    if (op === 'take' && !amount) { finish(s); return; }
    let i = 0;
    listen(src, direct(s, value => {
      if (!d.active) return;
      const n = i++;
      try {
        if (op === 'map') push(s, fn(value, n));
        else if (op === 'filter') { if (fn(value, n)) push(s, value); }
        else if (op === 'drop') { if (n >= amount) push(s, value); }
        else if (n < amount) {
          push(s, value);
          if (i === amount) finish(s);
        }
      } catch (e) { failSubscription(s, e); }
    }), d.signal);
  });
};
const flatten = (src, fn, replace) => {
  source(src);
  callable(fn);
  return new Observable(s => {
    const d = state(s), waiting = [];
    let outerDone = false, i = 0, current = null, draining = false;
    const stop = () => { if (current) abortSignal(current, d.signal[AB].reason); };
    let linked = false;
    // Drain queued values iteratively. A synchronous inner Observable can
    // finish before listen returns or emit new values into the outer one.
    const drain = () => {
      if (draining) return;
      draining = true;
      while (d.active && !current && waiting.length) {
        // The source is linked first, so cancellation tears it down
        // before closing the current inner subscription.
        if (!linked) { onAbort(d.signal, stop); linked = true; }
        const signal = current = newSignal();
        try {
          const inner = fromValue(fn(waiting.shift(), i++));
          if (current !== signal || !d.active) continue;
          listen(inner, {
            next:v => push(s, v),
            error:e => failSubscription(s, e),
            complete:() => {
              if (current === signal) { current = null; drain(); }
            }
          }, signal);
        } catch (e) { failSubscription(s, e); }
      }
      draining = false;
      if (outerDone && !current && d.active) finish(s);
    };
    listen(src, {
      next:value => {
        if (!d.active) return;
        if (replace && current) {
          const prior = current;
          current = null;
          abortSignal(prior);
        }
        waiting.push(value);
        drain();
      },
      error:e => failSubscription(s, e),
      complete:() => { outerDone = true; drain(); }
    }, d.signal);
  });
};
const inspect = (src, hooks) => {
  source(src);
  return new Observable(s => {
    const d = state(s);
    const start = hooks.subscribe;
    if (start) start();
    const aborted = () => invoke(hooks.abort, d.signal[AB].reason);
    if (hooks.abort) onAbort(d.signal, aborted);
    const tap = (k, ...args) => {
      if (k !== 'next') d.signal[ALGOS].delete(aborted);
      const fn = hooks[k];
      try { if (fn) fn(...args); }
      catch (e) { failSubscription(s, e); return; }
      if (k === 'next') push(s, args[0]);
      else if (k === 'error') failSubscription(s, args[0]);
      else finish(s);
    };
    listen(src, {next:v => tap('next', v), error:e => tap('error', e), complete:() => tap('complete')}, d.signal);
  });
};
// Promise-returning consumers share cancellation and early termination.
// Detach from the caller signal once settled, even for an empty source.
const consume = (src, op, options, fn, initial, seeded) => new Promise((resolve, reject) => {
  source(src);
  if (['every','find','forEach','some','reduce'].includes(op)) callable(fn);
  const external = getSignal(options);
  if (external && external[AB].aborted) { reject(external[AB].reason); return; }
  // A consumer that can finish early needs its own dependent signal.
  // toArray and last always wait for completion and may listen directly.
  const early = op !== 'last' && op !== 'toArray';
  const signal = early ? (external ? anySignal([external]) : newSignal()) : external;
  let i = 0, value = op === 'toArray' ? [] : initial, settled = false;
  const settle = (bad, result) => {
    if (settled) return;
    settled = true;
    if (external) {
      signal[ALGOS].delete(cancel);
      if (early) for (const src of signal[AB].sources) {
        const a = src[AB].dependents, index = a.indexOf(signal);
        if (index >= 0) a.splice(index, 1);
      }
    }
    (bad ? reject : resolve)(result);
    if (early) abortSignal(signal, bad ? result : undefined);
  };
  const cancel = () => settle(true, external[AB].reason);
  if (external) onAbort(signal, cancel);
  listen(src, {
    next:x => {
      if (settled) return;
      const n = i++;
      try {
        switch (op) {
          case 'toArray': value.push(x); break;
          case 'forEach': fn(x, n); break;
          case 'first': settle(false, x); break;
          case 'last': value = x; break;
          case 'reduce': value = n || seeded ? fn(value, x, n) : x; break;
          case 'find': if (fn(x, n)) settle(false, x); break;
          case 'some': if (fn(x, n)) settle(false, true); break;
          case 'every': if (!fn(x, n)) settle(false, false); break;
        }
      } catch (e) { settle(true, e); }
    },
    error:e => settle(true, e),
    complete:() => {
      if (!i && op === 'reduce' && !seeded) {
        settle(true, new TypeError('An empty reduction needs an initial value'));
      } else if (!i && (op === 'first' || op === 'last')) {
        settle(true, new RangeError('The Observable completed without a value'));
      } else settle(false, op === 'every' ? true : op === 'some' ? false : value);
    }
  }, signal);
});
const amountOf = v => {
  const n = Math.trunc(+v);
  if (!Number.isFinite(n)) return 0;
  const r = n % 2 ** 64;
  return r < 0 ? r + 2 ** 64 : r;
};
class Observable {
  constructor(callback) { hide(this, SOURCE, {start:callable(callback), live:null}); }
  static from(value) { return fromValue(value); }
  subscribe(value = {}, options = {}) { listen(this, observer(value), getSignal(options)); }
  takeUntil(value) {
    source(this);
    const notifier = fromValue(value);
    return new Observable(s => {
      const d = state(s);
      listen(notifier, {next:() => finish(s), error:() => finish(s)}, d.signal);
      if (d.active) listen(this, direct(s), d.signal);
    });
  }
  map(fn) { return transform(this, 'map', callable(fn)); }
  filter(fn) { return transform(this, 'filter', callable(fn)); }
  take(amount) {
    need(1, arguments, "'take' on 'Observable'");
    return transform(this, 'take', undefined, amountOf(amount));
  }
  drop(amount) {
    need(1, arguments, "'drop' on 'Observable'");
    return transform(this, 'drop', undefined, amountOf(amount));
  }
  flatMap(fn) { return flatten(this, fn, false); }
  switchMap(fn) { return flatten(this, fn, true); }
  inspect(value = {}) { return inspect(this, observer(value, true)); }
  catch(fn) {
    source(this);
    callable(fn);
    return new Observable(s => {
      const handlers = direct(s), d = state(s);
      handlers.error = e => {
        try { listen(fromValue(fn(e)), direct(s), d.signal); }
        catch (err) { failSubscription(s, err); }
      };
      listen(this, handlers, d.signal);
    });
  }
  finally(fn) {
    source(this);
    callable(fn);
    return new Observable(s => {
      s.addTeardown(fn);
      listen(this, direct(s), state(s).signal);
    });
  }
  toArray(options = {}) { return consume(this, 'toArray', options); }
  forEach(fn, options = {}) { return consume(this, 'forEach', options, fn); }
  every(fn, options = {}) { return consume(this, 'every', options, fn); }
  first(options = {}) { return consume(this, 'first', options); }
  last(options = {}) { return consume(this, 'last', options); }
  find(fn, options = {}) { return consume(this, 'find', options, fn); }
  some(fn, options = {}) { return consume(this, 'some', options, fn); }
  reduce(fn, initial = undefined, options = {}) {
    return consume(this, 'reduce', options, fn, initial, arguments.length >= 2);
  }
}
tag(Observable, 'Observable');
const add = EventTarget.prototype.addEventListener;
Object.defineProperty(EventTarget.prototype, 'when', {
  configurable:true, writable:true, enumerable:true,
  value:function when(type, options = {}) {
    need(1, arguments, "'when' on 'EventTarget'");
    const target = this == null ? G : this;
    if (!(target instanceof EventTarget)) throw new TypeError('Illegal invocation');
    const name = str(type);
    if (options != null && !object(options)) throw new TypeError('Expected a dictionary');
    const capture = !!options?.capture, passive = options?.passive;
    return new Observable(s => {
      add.call(target, name, event => push(s, event), {capture, passive, signal:state(s).signal});
    });
  }
});
})();
