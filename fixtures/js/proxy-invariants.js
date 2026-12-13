// The trap getter may revoke its own proxy. The in-flight operation still
// has the original target and handler, and the next operation must fail.
T(() => {
  const handler = {
    get get() {
      pair.revoke();
      return function (target, key) { return [this === handler, target[key]]; };
    }
  };
  const pair = Proxy.revocable({ a: 12 }, handler);
  const first = pair.proxy.a;
  try { return pair.proxy.a; } catch (e) { return [first, e.name]; }
});
T(() => {
  const p = new Proxy(Object.freeze({ a: NaN, b: -0 }), { get: (_, k) => k === 'a' ? NaN : 0 });
  const a = p.a;
  try { return p.b; } catch (e) { return [a, e.name]; }
});
T(() => {
  const s = Symbol('s');
  const obj = Object.preventExtensions({ a: 0, [s]: 1 });
  const handler = { ownKeys() { return [s, 'a']; } };
  const p = new Proxy(obj, handler);
  const keys = Reflect.ownKeys(p);
  handler.ownKeys = () => [s, 'a', s];
  try { return Reflect.ownKeys(p); } catch (e) { return [keys, e.name]; }
});
T(() => {
  const log = [];
  const target = {};
  const p = new Proxy(target, {
    ownKeys() {
      return {
        length: 2,
        get 0() { log.push(0); return 'a'; },
        get 1() { log.push(1); Object.defineProperty(target, 'fixed', {}); return 'b'; }
      };
    }
  });
  try { return Reflect.ownKeys(p); } catch (e) { return [e.name, log]; }
});
T(() => Reflect.preventExtensions(new Proxy({}, { preventExtensions() { return true; } })));
T(() => Reflect.setPrototypeOf(new Proxy(Object.preventExtensions({}), {
  setPrototypeOf() { return true; }
}), null));
T(() => {
  const tracker = [];
  const p = new Proxy([1, 2], { get(t, k) { tracker.push(k); return t[k]; } });
  return [JSON.stringify(p), tracker];
});
