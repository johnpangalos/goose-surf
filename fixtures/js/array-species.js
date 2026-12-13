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
