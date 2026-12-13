// The intrinsic prototype is itself an array. A result still needs
// Array.prototype even when the receiver inherits from Object.prototype.
T(() => Array.prototype.concat(null, 'item').filter(Boolean));
T(() => {
  class Derived extends Array {}
  const d = new Derived(3);
  d[1] = 'middle';
  return [d.map(x => x).constructor === Derived, d.slice(), d.flatMap(x => [x, x])];
});
T(() => {
  const log = [];
  function Result(n) {
    log.push('new ' + n);
    return new Proxy({}, {
      defineProperty(o, key, d) {
        log.push('define ' + key);
        return Reflect.defineProperty(o, key, d);
      },
      set(o, key, value) { log.push('set ' + key); o[key] = value; return true; }
    });
  }
  const a = [, 1, , 3];
  a.constructor = { get [Symbol.species]() { log.push('species'); return Result; } };
  const mapped = a.map(x => x * 2);
  const sliced = a.slice(1);
  const removed = a.splice(0, 2);
  return [mapped, sliced, removed, a, log];
});
T(() => {
  const proto = Object.create(Array.prototype);
  proto[1] = undefined;
  const a = Object.setPrototypeOf([1, , , 4], proto);
  const seen = [];
  const out = a.filter((v, i) => { seen.push(i); if (!i) a[2] = 3; return true; });
  return [seen, out, Object.getPrototypeOf(out) === Array.prototype];
});
T(() => {
  const a = [];
  Object.defineProperty(a, 'constructor', { get() { throw new RangeError(); } });
  return a.concat(1);
});
T(() => {
  const log = [];
  const handler = {
    get getOwnPropertyDescriptor() { log.push('own'); },
    get defineProperty() { log.push('define'); }
  };
  const p = new Proxy({}, handler);
  p.key = 1;
  return [p.key, log];
});
T(() => {
  const {proxy, revoke} = Proxy.revocable([], {});
  revoke();
  return Array.isArray(proxy);
});
T(() => {
  const calls = [];
  function List(n) { calls.push([arguments.length, n]); }
  const a = Array.from.call(List, new Set([2, 4]), x => x * 2);
  const b = Array.from.call(List, {length: 1, 0: 'first'});
  const c = Array.of.call(List, 7);
  return [calls, a instanceof List, a.length, a[1], b[0], c.length, c[0]];
});
T(() => {
  const log = [];
  function* items() {
    try { yield 1; yield 2; yield 3; }
    finally { log.push('closed'); }
  }
  try {
    Array.from(items(), x => { log.push(x); if (x === 2) throw Error('stop'); return x; });
  } catch (e) { log.push(e.message); }
  return log;
});
