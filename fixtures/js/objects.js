T(() => Object.keys({ b: 1, 2: 1, a: 1, 1: 1 }));
T(() => Object.entries({ a: 1, b: [2] }));
T(() => Object.fromEntries([['a', 1], ['b', 2]]));
T(() => Object.assign({}, { a: 1 }, null, { b: 2 }));
T(() => ({ ...{ a: 1 }, ...'hi', ...null }));
T(() => { const { a, ...r } = { a: 1, b: 2, c: 3 }; return [a, r]; });
T(() => { const [a, , b = 5, ...c] = [1, 2, undefined, 4, 5]; return [a, b, c]; });
T(() => { const { a: { b: [x] }, z = x + 1 } = { a: { b: [7] } }; return [x, z]; });
T(() => { let a = 1, b = 2; [a, b] = [b, a]; return [a, b]; });
T(() => { const o = {}; ({ x: o.p, y: o['q'] = 3 } = { x: 1 }); return o; });
T(() => { const { x } = null; });
T(() => { 'use strict'; const o = Object.freeze({ a: 1 }); o.a = 2; return o.a; });
T(() => { const o = Object.freeze([1]); try { o.push(2); } catch (e) { return [e.name, o.length, Object.isFrozen(o)]; } });
T(() => { const o = {}; Object.defineProperty(o, 'x', { value: 1 }); return [Object.keys(o), o.x, Object.getOwnPropertyDescriptor(o, 'x')]; });
T(() => { const o = { get x() { return this.y; }, set x(v) { this.y = v * 2; } }; o.x = 4; return [o.x, o.y]; });
T(() => { class A { constructor(x) { this.x = x; } m() { return 'A' + this.x; } static s() { return 's'; } } class B extends A { constructor() { super(5); } m() { return super.m() + 'B'; } static s() { return super.s() + 't'; } } return [new B().m(), B.s(), new B() instanceof A, B.name, B.length]; });
T(() => { class A { #p = 1; q = this.#p + 1; static #c = 0; static n = 3; inc() { return ++this.#p; } get p() { return this.#p; } static has(o) { return #p in o; } #m() { return 'pm'; } cm() { return this.#m(); } } const a = new A(); a.inc(); return [a.p, a.q, A.n, A.has(a), A.has({}), a.cm()]; });
T(() => { class A { static x = 1; static { this.y = this.x + 1; } } return A.y; });
T(() => { class A { }; A(); });
T(() => { class A { constructor() { this.x; } } class B extends A { constructor() { this.x = 1; super(); } } new B(); });
T(() => { class A { ['x' + 1]() { return 1; } get [`y`]() { return 2; } *g() { yield 1; yield 2; } async a() { } } const a = new A(); return [a.x1(), a.y, [...a.g()]]; });
T(() => { class MyErr extends Error { constructor(m) { super(m); this.name = 'MyErr'; } } const e = new MyErr('hi'); return [e instanceof Error, e instanceof MyErr, e.message, String(e)]; });
T(() => { class L extends Array { sum() { return this.reduce((a, b) => a + b, 0); } } const l = new L(); l.push(1, 2, 3); return [l.length, l.sum(), l.map(x => x * 2) instanceof L]; });
T(() => { function F() { return new.target === F; } return [new F() instanceof F, F()]; });
T(() => { function F(a) { this.a = a; } F.prototype.m = function () { return this.a; }; return [new F(3).m(), F.prototype.constructor === F, Object.getPrototypeOf(new F()) === F.prototype]; });
T(() => { const o = { __proto__: { x: 1 }, y: 2 }; const k = []; for (const i in o) k.push(i); return [k, o.hasOwnProperty('x'), 'x' in o, Object.hasOwn(o, 'y')]; });
T(() => { const s = Symbol('d'); const o = { [s]: 1 }; return [o[s], s.description, Object.getOwnPropertySymbols(o).length, Symbol.for('a') === Symbol.for('a'), Object.keys(o)]; });
T(() => { const o = { [Symbol.toPrimitive](h) { return h === 'number' ? 42 : h; } }; return [+o, `${o}`, o + '']; });
T(() => { const o = { toString() { return 's'; }, valueOf() { return 1; } }; return [o + 1, `${o}`, o * 2, [o] + '']; });
T(() => { const o = { *[Symbol.iterator]() { yield 1; yield 2; } }; return [...o, Math.max(...o)]; });
T(() => Object.prototype.toString.call([]) + Object.prototype.toString.call(null) + Object.prototype.toString.call(/x/) + Object.prototype.toString.call({ [Symbol.toStringTag]: 'Z' }));
T(() => [1, 10, 2, 'a', undefined, 3].sort());
T(() => [3, 1, 2].sort((a, b) => b - a));
T(() => { const a = [1, 2, 3, 4, 5]; const r = a.splice(1, 2, 'x', 'y', 'z'); return [a, r]; });
T(() => [[1, [2, [3]]].flat(), [1, [2, [3]]].flat(Infinity), [1, 2].flatMap(x => [x, x])]);
T(() => [[1, 2, 3].indexOf(2), [NaN].includes(NaN), [NaN].indexOf(NaN), [1, 2, 3].find(x => x > 1), [1, 2].findLast(x => x < 5), [1, 2].findIndex(x => x == 9)]);
T(() => { const a = [1, 2, 3]; a.length = 1; a[3] = 4; return [a, a.length, a.join('-'), Object.keys(a)]; });
T(() => [[1, 2, 3].reverse(), [1, 2, 3].fill(0, 1), Array.from({ length: 3 }, (_, i) => i * 2), Array.of(7), new Array(3).length, [1, 2, 3, 4].copyWithin(0, 2)]);
T(() => [[1, 2, 3].reduceRight((a, b) => a + '-' + b), [1, 2].every(x => x), [].some(x => x), [1, 2, 3].at(-1), [...[1, 2].entries()], [...'ab'].keys().next()]);
T(() => [].reduce((a, b) => a));
T(() => [Array.isArray([]), [1, , 3].map(x => x), [, 1].length, [1, [2, 3]].toString(), [null, undefined, 1].join()]);
T(() => [[3, 1].toSorted(), [1, 2].toReversed(), [1, 2].with(0, 9)]);
T(() => { const m = new Map([[1, 'a'], [NaN, 'b']]); m.set('x', 1).delete(1); const k = []; m.forEach((v, key) => k.push(key)); return [m, m.size, m.get(NaN), k, m.has(1)]; });
T(() => { const s = new Set([1, 2, 2, -0]); s.add(0); return [s, s.size, [...s].map(x => x + 1)]; });
T(() => { const m = new Map([[1, 1]]); const r = []; for (const [k] of m) { r.push(k); if (k < 5) m.set(k + 1, 1); if (k == 2) m.delete(3); } return r; });
T(() => { const w = new WeakMap(), k = {}; w.set(k, 1); return [w.get(k), w.has({}), w.delete(k), w.has(k)]; });
T(() => JSON.stringify({ a: [1, 'x', null, undefined, () => 1], b: undefined, c: new Date(0), d: NaN, e: { toJSON() { return 'J'; } }, f: String.fromCharCode(0x2028, 0xd800) + '"\n' }));
T(() => JSON.stringify({ a: 1, b: [1, {}], c: {} }, null, 2));
T(() => JSON.stringify([-0, 0, -1, 255, 0.125, NaN, Infinity, -Infinity,
  Number.MAX_SAFE_INTEGER, 2 ** 53, 1e21, Number.MIN_VALUE]));
T(() => {
  const a = [0, , 2, 3];
  Object.setPrototypeOf(a, { get 1() {
    a[2] = { toJSON(key) { return 'item ' + key; } };
    return 17;
  } });
  return JSON.stringify(a, null, 1);
});
T(() => {
  const a = Array(12).fill(5);
  return JSON.stringify(a, function (k, v) {
    if (k === '1') this[10] = -0;
    return this === a ? k + ':' + (Object.is(v, -0) ? '-0' : v) : v;
  });
});
T(() => {
  const same = Object.is;
  const obj = { valueOf() { throw new Error('coerced'); } };
  return [same(obj, obj), same(obj, 1), same(NaN, NaN), same(-0, 0),
    same(-0, -0), same(0n, 0), same(undefined), same(1, 1, obj)];
});
T(() => [JSON.stringify({ a: 1, b: 2 }, ['b']), JSON.stringify([1, 2], (k, v) => typeof v === 'number' ? v * 2 : v), JSON.stringify(undefined), JSON.stringify('x')]);
T(() => JSON.parse('{"a":[1,2.5e3,-0,true,null,"\\u0041\\n"],"__proto__":1}'));
T(() => JSON.parse('[1,2,{"a":3}]', (k, v) => typeof v === 'number' ? v + 1 : v));
T(() => JSON.parse('{a:1}'));
T(() => { const a = {}; a.a = a; JSON.stringify(a); });
T(() => { const log = []; const p = new Proxy({ a: 1 }, { get(t, k, r) { log.push('get ' + String(k)); return Reflect.get(t, k, r); }, has(t, k) { log.push('has ' + k); return k in t; }, set(t, k, v) { log.push('set ' + k); t[k] = v; return true; }, deleteProperty(t, k) { log.push('del ' + k); return delete t[k]; }, ownKeys(t) { log.push('keys'); return Reflect.ownKeys(t); } }); p.a; 'b' in p; p.c = 1; delete p.a; Object.keys(p); return log; });
T(() => { const f = new Proxy(function (a) { return a; }, { apply(t, th, args) { return args[0] * 2; }, construct(t, a) { return { made: a[0] }; } }); return [f(4), new f(5)]; });
T(() => [Reflect.has({ a: 1 }, 'a'), Reflect.ownKeys({ a: 1, [Symbol.iterator]: 2 }).length, Reflect.apply(Math.max, null, [1, 2]), Reflect.construct(Date, [0]).getTime(), Reflect.getPrototypeOf([]) === Array.prototype]);
T(() => { const d = new Date(Date.UTC(2024, 1, 29, 12, 30, 45, 678)); return [d.toISOString(), d.getTime(), d.getUTCDay(), JSON.stringify(d), new Date('2020-01-02').getTime(), new Date('x').getTime(), new Date(2020, 0, 1) < new Date(2020, 0, 2)]; });
T(() => { const o = { a: { b: null } }; return [o?.a?.b?.c, o.x?.y.z, o.f?.(), o.a?.['b'], o.x ?? 'd', 0 ?? 1, 0 || 1]; });
T(() => { let a = null, b = 1, c = 0; a ??= 5; b &&= 6; c ||= 7; return [a, b, c]; });
T(() => [typeof null, typeof undefined, typeof (() => 1), typeof Symbol(), typeof notDefined, void 0]);
T(() => notDefined);
T(() => { null.x; });
T(() => { const c = 1; c = 2; });
T(() => delete Object.freeze({ a: 1 }).a);
T(() => [(function (a, b = 1, ...c) { }).length, (() => 1).name, (function foo() { }).name, ({ m() { } }).m.name, (class Q { }).name]);
T(() => { function f() { return [this === undefined, arguments.length]; } 'use strict'; return f.call(null, 1, 2)[1]; });
T(() => { const f = function (a, b) { return [this.x, a, b]; }.bind({ x: 1 }, 2); return [f(3), f.name, f.length]; });
T(() => {
  const token = Symbol('token');
  const o = { a: 1, [token]: 9, get doubled() { return this.a * 2; } };
  delete o.a;
  o.a = 4;
  const before = [o[token], o.doubled, Object.keys(o)];
  for (let i = 0; i < 12; i++) o['field' + i] = i;
  const during = [o[token], o.doubled, o.field11];
  for (let i = 0; i < 12; i++) delete o['field' + i];
  delete o[token];
  o.field0 = 5;
  o.a = 10;
  return [before, during, Object.keys(o), token in o, o.doubled, o.field0];
});
T(() => {
  const events = [];
  const a = new Proxy(['a', 'b', 'c'], {
    set(t, k, v) { events.push([k,v]); t[k] = v; return true; },
    deleteProperty(t, k) { events.push(['delete',k]); return delete t[k]; }
  });
  const first = a.splice(1,1,'x','y');
  const second = a.splice(0,2);
  return [a,first,second,events];
});
T(() => {
  const obj = {length:5, 0:'a', 2:'c', 4:'e'};
  const removed = Array.prototype.splice.call(obj,1,3,'b');
  return [removed,obj];
});
// Descriptor conversion runs before the trap. Each field is read at most once.
T(() => {
  const events = [];
  const input = new Proxy({writable: 1, value: 7}, {
    has(t,k) { events.push('has '+k); return k in t; },
    get(t,k) { events.push('get '+k); return t[k]; },
  });
  const receiver = new Proxy({}, {
    defineProperty(t,k,d) {
      events.push(d === input, Object.keys(d), d.writable, d.value);
      return false;
    },
  });
  return [Reflect.defineProperty(receiver, 'x', input), events];
});
T(() => {
  const results = [];
  const proxy = new Proxy({}, {defineProperty() { throw new RangeError(); }});
  for (const [o,d] of [[proxy, {}], [{}, {get: {}}], [{}, {value: 1, set: undefined}],
                       [{}, {get value() { throw new SyntaxError(); }}]]) {
    try { results.push(Reflect.defineProperty(o, 'x', d)); }
    catch (e) { results.push(e.name); }
  }
  return results;
});
T(() => {
  const obj = {}, get = () => 1;
  Object.defineProperty(obj, 'x', {get});
  return [Reflect.defineProperty(obj, 'x', {get}),
          Reflect.defineProperty(obj, 'x', {get: undefined}),
          Reflect.defineProperty(obj, 'x', {configurable: true}), obj.x];
});
T(() => {
  const name = ['user', 'name'].join('-'), symbol = Symbol('token');
  const obj = {
    get [name]() { return 1; }, set [name](value) {},
    get [symbol]() { return 2; }, set [symbol](value) {},
  };
  const pair = Object.getOwnPropertyDescriptor(obj, name);
  const sym = Object.getOwnPropertyDescriptor(obj, symbol);
  delete obj[name];
  const r = [pair.get.name, pair.set.name, sym.get.name, sym.set.name, pair.get.length, pair.set.length];
  Object.defineProperty(pair.get, 'name', {value:'custom'});
  Object.defineProperty(obj, 'another', pair);
  return [r, Object.getOwnPropertyDescriptor(obj, 'another').get.name, obj.another];
});
T(() => {
  const data = JSON.parse('{"__proto__":1,"id":2,"__proto__":3,"\\u0069d":4}');
  return [Object.keys(data), data.__proto__, data.id, Object.getPrototypeOf(data) === Object.prototype];
});
