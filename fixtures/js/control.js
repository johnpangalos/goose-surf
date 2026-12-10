T(() => { let r = []; for (let i = 0; i < 5; i++) { if (i === 1) continue; if (i === 4) break; r.push(i); } return r; });
T(() => { let fs = []; for (let i = 0; i < 3; i++) fs.push(() => i); return fs.map(f => f()); });
T(() => { var fs = []; for (var i = 0; i < 3; i++) fs.push(() => i); return fs.map(f => f()); });
T(() => { let fs = []; for (const x of [1, 2]) fs.push(() => x); return fs.map(f => f()); });
T(() => { let r = []; a: for (const x of [1, 2, 3]) { for (const y of [1, 2, 3]) { if (y == 2) continue a; if (x == 3) break a; r.push([x, y]); } } return r; });
T(() => { let i = 0; do { i++; } while (i < 3); while (i > 0) { i -= 2; } return i; });
T(() => { const f = x => { switch (x) { case 1: return 'a'; case 2: case 3: return 'b'; default: return 'd'; } }; return [1, 2, 3, 4].map(f); });
T(() => { let r = []; switch (3) { case 1: r.push(1); default: r.push('d'); case 2: r.push(2); break; case 4: r.push(4); } return r; });
T(() => { const f = () => { try { return 'a'; } finally { return 'b'; } }; return f(); });
T(() => { let r = []; for (const x of [1, 2]) { try { if (x == 1) continue; r.push(x); } finally { r.push('f' + x); } } return r; });
T(() => { try { throw { a: 1 }; } catch ({ a }) { return a; } });
T(() => { try { try { throw 1; } finally { throw 2; } } catch (e) { return e; } });
T(() => { const f = () => { for (; ;) { try { return 1; } finally { break; } } return 2; }; return f(); });
T(() => { let x = 1; { let x = 2; { let x = 3; } } return x; });
T(() => { return f(); function f() { return 'hoisted'; } });
T(() => { var x = 1; function f() { return x; var x = 2; } return f(); });
T(() => { const f = function g(n) { return n <= 1 ? 1 : n * g(n - 1); }; return f(10); });
T(() => { const f = (a, b = a + 1, { c = 3, ...d } = {}, ...e) => [a, b, c, d, e]; return [f(1), f(1, 2, { c: 4, z: 5 }, 6, 7)]; });
T(() => { function f() { arguments[0] = 9; return [...arguments]; } return f(1, 2); });
T(() => { function f() { return () => arguments[0]; } return f(5)(6); });
T(() => { const o = { v: 1, f() { return [1].map(() => this.v); } }; return o.f(); });
T(() => { const add = a => b => c => a + b + c; return add(1)(2)(3); });
T(() => Math.max(...[1, 5, 3], ...[9]));
T(() => { function* g() { const x = yield 1; try { yield x * 2; } finally { yield 'f'; } } const i = g(); return [i.next(), i.next(5), i.return(7), i.next(), i.next()]; });
T(() => { function* a() { const r = yield* b(); yield r; } function* b() { yield 1; return 2; } return [...a()]; });
T(() => { function* g() { try { yield 1; } catch (e) { yield 'c' + e; } } const i = g(); i.next(); return [i.throw('x'), i.next()]; });
T(() => { let closed = 0; const it = { [Symbol.iterator]() { return { next: () => ({ value: 1, done: false }), return() { closed++; return {}; } }; } }; for (const x of it) break; const [a] = it; return closed; });
T(() => { function* fib() { let [a, b] = [0, 1]; for (; ;) { yield a; [a, b] = [b, a + b]; } } const r = []; for (const x of fib()) { if (x > 50) break; r.push(x); } return r; });
T(() => { let s = ''; for (const k in 'ab') s += k; for (const k in [7, 8]) s += k; for (const k in null) s += 'x'; return s; });
T(() => { const o = { a: 1, b: 2, c: 3 }; const r = []; for (const k in o) { r.push(k); delete o.b; } return r; });
T(() => { let a = 1; a += 2; a **= 3; a <<= 1; a %= 50; a ^= 5; a >>>= 1; return a; });
T(() => { let i = 1; const r = [i++, ++i, i--, --i, -i, +i, !i, ~i]; const o = { x: 1 }; o.x++; o['x'] += 5; return [r, o.x]; });
T(() => { const o = { f() { return this === o; } }; return [(o.f)(), (0, o.f)(), o['f'](), o?.f()]; });
T(() => { const x = (1, 2, 3); return [x, void 0, typeof x, (() => { })()]; });
T(() => [1 ? 2 ? 'a' : 'b' : 'c', null ?? 'n', false || null || 0, 1 && 'y']);
T(() => { var a = []; for (var i = 0, j = 10; i < j; i += 3, j -= 2) a.push([i, j]); return a; });
T(() => { let f = function () { return typeof f; }; return f(); });
T(() => { function f(n) { return n === 0 ? 0 : 1 + f(n - 1); } return f(1000); });
T(() => { function f() { return f() + 1; } f(); });
T(() => { const m = new Map(); for (let i = 0; i < 1000; i++) m.set('k' + i, i); let s = 0; for (const [, v] of m) s += v; return s; });
T(() => { let s = 0; for (let i = 0; i < 100000; i++) s = (s + i * i) % 1000003; return s; });
T(() => new Function('a', 'b', 'return a + b')(2, 3));
T(() => (0, eval)('1 + 2'));
T(() => { eval('var ('); });
T(() => { const e = new Error('m', { cause: 'c' }); return [e.cause, typeof e.stack, Object.keys(e)]; });
T(() => { class A { static create() { return new this(); } who() { return this.constructor.name; } } class B extends A { } return B.create().who(); });
T(() => { const b = { hi() { return 'b'; } }; const o = { __proto__: b, hi() { return super.hi() + 'o'; } }; return o.hi(); });
T(() => { if (true) { function q() { return 1; } } return q(); });
T(() => { label: { break label; } return 'ok'; });
T(() => { var o = { if: 1, class: 2, get: 3, async: 4, of: 5 }; var { if: x, get, async } = o; return [x, get, async, o.class]; });
T(() => { let a = 1
let b = a
++b
return [a, b] });
T(() => { const a = [1, 2, 3], i = 1; return a
[i] });
var log = [];
const sleep = (ms, v) => new Promise(r => setTimeout(() => r(v), ms));
(async () => {
  log.push('start');
  log.push(await 1);
  try { await Promise.reject(new Error('rej')); } catch (e) { log.push(e.message); }
  log.push(await Promise.all([sleep(5, 'a'), 'b', sleep(1, 'c')]));
  log.push(await Promise.race([sleep(50, 'slow'), sleep(2, 'fast')]));
  log.push(await Promise.any([Promise.reject(1), sleep(1, 'any')]));
  log.push((await Promise.allSettled([Promise.reject('x'), 1])).map(x => x.status));
  try { await Promise.any([Promise.reject(1)]); } catch (e) { log.push(e.name + e.errors); }
  async function* ag() { yield 1; yield sleep(1, 2); try { yield 3; } finally { log.push('agfin'); } }
  for await (const x of ag()) { log.push(x); if (x === 3) break; }
  for await (const x of [sleep(1, 'p'), 'q']) log.push(x);
  log.push(await Promise.resolve(1).finally(() => 2));
  log.push(await { then(r) { r('thenable'); } });
  const f = async () => { try { return await sleep(1, 'r'); } finally { log.push('fin'); } };
  log.push(await f());
  class A { async m() { return this.x; } x = 'field'; static async *g() { yield* [1, 2]; } }
  log.push(await new A().m());
  for await (const x of A.g()) log.push('g' + x);
  await new Promise(r => { const id = setInterval(() => { log.push('i'); if (log.filter(x => x === 'i').length === 3) { clearInterval(id); r(); } }, 1); });
  return 'done';
})().then(v => { log.push(v); console.log(R(log)); }, e => console.log('FAILED ' + e));
var order = [];
setTimeout(() => order.push('t0'), 0);
queueMicrotask(() => order.push('m1'));
Promise.resolve().then(() => { order.push('p1'); queueMicrotask(() => order.push('m2')); }).then(() => order.push('p2'));
(async () => { order.push('a0'); await null; order.push('a1'); await (async () => { order.push('in'); })(); order.push('a2'); })();
order.push('sync');
setTimeout(() => console.log(R(order)), 1);
T(() => { let s = 0; for (let i = 0; i < 5; i++) { const f = () => i; s += f(); } return s; });
T(() => { const g = x => x * 2; let r = []; for (const a of [1, 2]) { let b = g(a); { let c = g(b); r.push([a, b, c]); } r.push(g(b)); } return r; });
T(() => { const g = () => { throw 1; }; let r = []; for (let i = 0; i < 2; i++) { let k = i * 10; try { let z = 5; g(); } catch (e) { r.push(k + e); } r.push(k); } return r; });
T(() => { class A { constructor(x) { const h = () => x; for (let i = 0; i < 2; i++) { let y = h(); this['p' + i] = y + i; if (i == 1) return; } } } return new A(7); });
T(() => { class A { constructor() { try { let q = 1; throw q; } catch (e) { let w = e; this.w = w; } } } return new A(); });
T(() => { function* g() { for (let i = 0; i < 3; i++) { const h = () => i; yield h(); } } return [...g()]; });
// finally, run by a jump out of a scope inside its try
T(() => { const l = []; const f = x => { try { let a = [x]; for (let e = x; e; e--) { const t = () => e; if (t() === 2) { a = [t()]; break; } } const s = a[0]; return [s, a.map(q => q + s)]; } finally { l.push('end', x); } }; return [f(3), l]; });
T(() => { const l = []; const f = x => { for (const q of [1, 2]) { let z = q; const c = () => z; try { const y = () => z; if (c()) return y(); } finally { l.push(z, x); } } }; return [f(9), l]; });
T(() => { const l = []; for (const q of [1, 2, 3]) { try { let y = () => q; if (y() === 1) continue; break; } finally { l.push(q); } } return l; });
