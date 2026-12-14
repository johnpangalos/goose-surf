// Exercise the same call sites before and after a type or layout change.
T(() => {
  function mix(a, b, c) { return a * b + c; }
  let x = 0;
  for (let i = 0; i < 80; i++) x = mix(i, 2, x);
  let reads = 0;
  const n = { valueOf() { reads++; return 7; } };
  return [x, mix(1, 2, 'x'), mix(n, 2, 1), reads, mix(1, 2), mix(2n, 3n, 4n)];
});
T(() => {
  function score(a, b) { return a.x * b.x + a.y * b.y; }
  const a = { x: 2, y: 3 }, b = { y: 1, x: 4 };
  let s = 0;
  for (let i = 0; i < 80; ++i) s += score(a, b);
  const hits = [];
  delete a.x;
  Object.setPrototypeOf(a, { get x() { hits.push('x'); b.y++; return 5; } });
  const first = score(a, b);
  const second = score(new Proxy(b, { get(t, k) { hits.push(k); return t[k]; } }), b);
  Object.defineProperty(a, 'x', { value: 9, configurable: true });
  return [s, first, second, score(a, b), hits];
});
T(() => {
  const box = { value: 0, bump(n) { 'use strict'; this.value += n; return this.value; } };
  for (let i = 0; i < 80; i++) box.bump(i);
  const steps = [];
  let current = box.value;
  Object.defineProperty(box, 'value', {
    configurable: true,
    get() { steps.push('get'); return current; },
    set(v) { steps.push('set'); current = v; }
  });
  const changed = box.bump(3);
  Object.defineProperty(box, 'value', { value: 10, writable: false });
  try { box.bump(1); } catch (e) { steps.push(e.name); }
  return [changed, box.value, steps];
});
T(() => {
  function sum(a) { let t = 0; for (let i = 0; i < a.length; i++) t += a[i]; return t; }
  const a = Array.from({length: 160}, (_, i) => i);
  const before = sum(a);
  let count = 0;
  Object.defineProperty(a, 102, { get() { count++; a.length = 111; return 1000; } });
  const after = sum(a);
  delete a[75];
  return [before, after, count, sum(a), sum(['a', 'b'])];
});
T(() => {
  function total(rows) {
    let n = 0;
    for (let i = 0; i < rows.length; ++i) n += rows[i].price * rows[i].qty;
    return n;
  }
  const rows = Array.from({length: 100}, (_, i) => ({price: i, qty: 3}));
  const whole = total(rows);
  let hits = 0;
  rows[61] = { price: 99, get qty() { hits++; return 2; } };
  const lazy = total(rows);
  rows[74] = { get price() { throw Error('stop'); }, qty: 1 };
  try { total(rows); } catch (e) { return [whole, lazy, hits, e.message]; }
});
T(() => {
  function run(n) {
    let i, s = 0;
    for (i = 1; i < n; i++) s += i * i;
    return [s, i];
  }
  function alias() { let s = 50; for (let i = 0; i < s; i++) s += -1; return s; }
  const saved = [];
  for (let i = 0; i < 4; (saved.push(() => i), i++)) {}
  let t = 0n;
  for (let i = 40n; i > 0n; --i) t += i;
  return [run(33.25), run(-1), alias(), saved.map(f => f()), t];
});
T(() => {
  function duplicate(x, x) { return x; }
  function initial(a = 7, ...rest) { return [a, rest]; }
  function take(a, b) { return [a, b, arguments.length]; }
  const read = o => o.value;
  const a = { value: 1, unused: 2 }, b = { before: 2, value: 3 };
  for (let i = 0; i < 80; i++) read(i % 2 ? a : b);
  delete a.value;
  a.value = 6;
  return [read(a), read(b), duplicate(1, 2), initial(undefined, 2, 3), take(8), take(8, 9, 10)];
});
T(() => {
  function scale(a, k) {
    let n = 0;
    for (let i = 0; i < a.length; i++) n -= a[i] * k;
    return n;
  }
  function alias(a) {
    let n = 1;
    for (let i = 0; i < a.length; i++) n += a[i] * n;
    return n;
  }
  const a = Array(25).fill(1);
  let hits = 0;
  Object.defineProperty(a, 21, {get() { hits++; return 2; }});
  const below = (v, limit) => v.price <= limit;
  for (let i = 0; i < 50; i++) below({price:i}, 35);
  return [scale(a, 1.25), scale(a, {valueOf(){ hits++; return 4; }}), alias(a), hits,
          below({price:NaN}, 3), below({get price(){return '20'}}, '3')];
});
T(() => {
  function pick(a, b) { return a.x < b.x ? a.label : b.label; }
  function cap(x, max) { if (x > max) return max; return x; }
  const a = {x: 2, label: 'a'}, b = {x: 4, label: 'b'};
  for (let i = 0; i < 80; ++i) { pick(a, b); cap(i, 30); }
  const seen = [];
  Object.defineProperty(b, 'label', {get() { seen.push('label'); return 9; }});
  const first = pick(a, b);
  a.x = NaN;
  const second = pick(a, b);
  const proxy = new Proxy(a, {get(t, k) { seen.push(k); return t[k]; }});
  return [first, second, pick(proxy, b), cap(-0, 0), cap(4), cap('30', '4'),
          cap({valueOf() { seen.push('coerce'); return 9; }}, 3), seen];
});
T(() => {
  function matches(list, value, visit) {
    for (let i=0; i<list.length; i++) if (list[i] === value) visit(i);
  }
  const found = [], values = Array(80).fill(0);
  values[23] = values[70] = 2;
  for (let k=0; k<25; k++) matches(values, -1, () => { throw Error('unexpected'); });
  const proto = Object.create(Array.prototype, {
    46: { get() { found.push('get'); values[48] = 2; return 2; } }
  });
  Object.setPrototypeOf(values, proto);
  matches(values, 2, i => {
    found.push(i);
    if (i === 23) delete values[46];
    if (i === 48) values.length = 52;
  });
  return found;
});
T(() => {
  function first(values, key) {
    for (var i=0; i<values.length; i++) if (key === values[i]) break;
    return i;
  }
  const original = Array(25).fill('a');
  original.push('needle');
  const obj = {length: 10, get 5() { this.length = 3; return 'b'; }};
  const calls = [];
  const proxy = new Proxy(['x','y','z'], {
    get(target,key) { calls.push(key); return target[key]; }
  });
  return [first(original,'needle'), first(original,NaN), first([0,5,-0],-0),
    first([false,,true],undefined), first(obj,'a'), first(proxy,'z'), calls];
});
// The same callback runs on dense records, then encounters a getter
// that changes the rest of the input while map is still iterating.
T(() => {
  function pick(item) { return item.enabled && (item.score || item.fallback); }
  const input = [{enabled:true, score:3}, {enabled:true, score:0, fallback:9}, {enabled:false}];
  for (let i=0; i<80; i++) input.map(pick);
  let reads = 0;
  Object.defineProperty(input[0], 'score', {get() {
    reads++;
    delete input[1];
    input[2] = {enabled:true, score:'now'};
    return 7;
  }});
  return [input.map(pick), reads];
});
// The iterator must see changes to both the length and the prototype.
T(() => {
  function walk(items, update) {
    const seen = [];
    for (const item of items) {
      seen.push(item);
      if (item === 1) update(items);
    }
    return seen;
  }
  for (let i=0; i<80; i++) walk([4,5,6], null);
  const a = walk([1,2], items => {
    items.push(3);
    delete items[1];
    Object.setPrototypeOf(items, Object.create(Array.prototype, {1:{get() { return 7; }}}));
  });
  return [a, walk([1,2,3], items => { items.length = 1; })];
});
// Captured variables, bitwise/mod ops, right-associated expressions, and
// Array.from array-like fast paths must match JS semantics on every bailout.
T(() => {
  function makeAdder(bias) { return (_, i) => (i + bias) & 65535; }
  const f1 = makeAdder(3), f2 = makeAdder(7);
  const a1 = Array.from({length: 40}, f1);
  const a2 = Array.from({length: 40}, f2);
  let dyn = 10;
  const mulAdd = (x, i) => x + i * 3;
  const isEven = x => (x & 1) === 0;
  const revEq = x => 0 === (x & 1);
  const shiftMask = x => (x >> 2) & 7;
  const modCheck = x => x % 3 === 0;
  const withCap = x => (x ^ dyn) | 1;
  const mapped = a1.map(mulAdd);
  const evens = mapped.filter(isEven);
  const revEvens = mapped.filter(revEq);
  const shifted = a1.map(shiftMask);
  const mods = a1.filter(modCheck);
  const capped1 = a1.map(withCap);
  dyn = '2';
  const cappedStr = withCap(5);
  const extremes = [0, -0, 0.5, -0.5, -1.9, 2147483648, -2147483648, 4294967296, 1e20, -1e20, 1e300, NaN, Infinity, -Infinity];
  const bitOut = extremes.map(x => [x & 0xffffffff, (x | 0), (x << 1), (x >> 1), (x >>> 1)]);
  // Closures capturing per-iteration let bindings share one template.
  const fns = [];
  for (let k = 0; k < 4; k++) fns.push(x => x + k * 2);
  let sharedSum = 0;
  for (let i = 0; i < 40; i++) sharedSum += fns[i & 3](i);
  // Captured var changing from number -> undefined -> object -> number across warmup.
  function mutCapTest() {
    let v = 5;
    const read = x => x + v;
    let s = 0;
    for (let i = 0; i < 30; i++) s += read(i);
    v = undefined;
    const u = Number.isNaN(read(1));
    v = {valueOf() { return 10; }};
    const o = read(2);
    v = 3;
    return [s, u, o, read(4)];
  }
  // Array.from array-like snapshot invalidation when callback mutates source or prototype.
  const srcObj = {length: 40};
  const mutated = Array.from(srcObj, (v, i) => { if (i === 20) srcObj[25] = 999; return v ?? i; });
  const protoObj = {length: 40};
  let protoRes;
  try {
    protoRes = Array.from(protoObj, (v, i) => {
      if (i === 20) Object.prototype[26] = 888;
      return v ?? i;
    });
  } finally { delete Object.prototype[26]; }
  const nonNumSeed = '4';
  const strMapped = Array.from({length: 24}, (_, i) => (i + nonNumSeed) & 255);
  return [
    a1[0], a1[39], a2[0], a2[39],
    mapped[0], mapped[39], evens.length, revEvens.length, shifted[15], mods.length,
    capped1[5], cappedStr, bitOut, sharedSum, mutCapTest(),
    mutated[24], mutated[25], protoRes[25], protoRes[26],
    strMapped[0], strMapped[10],
    mulAdd('a', 2), isEven({valueOf() { return 4; }}),
  ];
});
// A hot branch can return a closed-over value from either arm. Reuse
// the same code across closures, then change one of the bindings.
T(() => {
  function pair(left, right) {
    return [n => n < 0.5 ? left : right, v => { left = v; }];
  }
  const [first, change] = pair('stretch', 'auto');
  const [other] = pair({name: 'low'}, {name: 'high'});
  const both = [];
  for (let i = 0; i < 80; ++i) {
    if (i === 40) change('fit-content');
    const t = i % 2;
    both.push([first(t), other(t)?.name]);
  }
  return both;
});
