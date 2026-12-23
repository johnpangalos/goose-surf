// -------------------------------------------------------------- language
// What the engine's own library lacks of JavaScript's.
(() => {
const adds = (o, methods) => {
  for (const k of Reflect.ownKeys(methods)) {
    if (Object.prototype.hasOwnProperty.call(o, k)) continue;
    const d = Object.getOwnPropertyDescriptor(methods, k);
    d.enumerable = false;
    Object.defineProperty(o, k, d);
  }
};
const named = (o, name) => Object.defineProperty(o, Symbol.toStringTag, { value: name, configurable: true });
const callable = (f, what) => { if (typeof f !== 'function') throw new TypeError(`${what || String(f)} is not a function`); return f; };

// -- iterators
(() => {
  const proto = Object.getPrototypeOf(Object.getPrototypeOf([][Symbol.iterator]()));
  const { RangeError } = G;
  const Iterator = G.Iterator;
  for (const [k, v] of [['constructor', Iterator], [Symbol.toStringTag, 'Iterator']]) Object.defineProperty(proto, k, { get() { return v; }, set(x) { if (this === proto) throw new TypeError(`Cannot assign to read only property '${String(k)}'`); Object.defineProperty(this, k, { value: x, writable: true, enumerable: true, configurable: true }); }, configurable: true, enumerable: false });
  const direct = o => { if (o === null || (typeof o !== 'object' && typeof o !== 'function')) throw new TypeError('Iterator.prototype method called on incompatible receiver'); return { it: o, next: o.next }; };
  const step = r => { const s = r.next.call(r.it); if (s === null || typeof s !== 'object') throw new TypeError(`Iterator result ${String(s)} is not an object`); return s; };
  const shut = it => { const f = it.return; if (f !== undefined && f !== null) f.call(it); };
  // closes the iterator when what it is for fails
  const sure = (it, f) => { try { return f(); } catch (e) { try { shut(it); } catch { /* the first error counts */ } throw e; } };
  const STATE = $.symbol('iterator helper');
  const helper = Object.create(proto);
  adds(helper, {
    next() { const s = this[STATE]; if (!s) throw new TypeError('Iterator Helper method called on incompatible receiver'); s.begun = true; return s.gen.next(); },
    return() {
      const s = this[STATE];
      if (!s) throw new TypeError('Iterator Helper method called on incompatible receiver');
      if (!s.begun) { s.begun = true; s.gen.return(); shut(s.it); return { value: undefined, done: true }; }
      return s.gen.return();
    },
  });
  named(helper, 'Iterator Helper');
  const lazy = (it, gen) => { const o = Object.create(helper); hide(o, STATE, { it, gen, begun: false }); return o; };
  // runs `work` for each value; leaving early closes the iterator
  const walk = function* (r, work) {
    let i = 0, done = false;
    try {
      for (;;) {
        let s;
        try { s = step(r); if (s.done) { done = true; return; } } catch (e) { done = true; throw e; }
        if ((yield* work(s.value, i++)) === walk) return;
      }
    } finally { if (!done) shut(r.it); }
  };
  const count = (it, n, what) => sure(it, () => { const x = Number(n); if (x !== x) throw new RangeError(`${String(n)} must be positive`); const i = Math.trunc(x); if (i < 0) throw new RangeError(`${String(n)} must be positive`); return i; });
  const isObject = v => v !== null && (typeof v === 'object' || typeof v === 'function');
  const flat = v => {
    if (!isObject(v)) throw new TypeError(`${String(v)} is not an object`);
    const f = v[Symbol.iterator];
    if (f === undefined || f === null) return { it: v, next: v.next };
    const it = f.call(v);
    if (!isObject(it)) throw new TypeError('Result of the Symbol.iterator method is not an object');
    return { it, next: it.next };
  };
  const object = o => { if (o === null || (typeof o !== 'object' && typeof o !== 'function')) throw new TypeError('Iterator.prototype method called on incompatible receiver'); };
  adds(proto, {
    map(fn) { object(this); sure(this, () => callable(fn)); const r = direct(this); return lazy(this, walk(r, function* (v, i) { yield fn(v, i); })); },
    filter(fn) { object(this); sure(this, () => callable(fn)); const r = direct(this); return lazy(this, walk(r, function* (v, i) { if (fn(v, i)) yield v; })); },
    take(limit) {
      object(this);
      const n = count(this, limit), r = direct(this), it = this;
      return lazy(this, (function* () { let left = n, done = false; try { for (;;) { if (left <= 0) return; left--; let s; try { s = step(r); if (s.done) { done = true; return; } } catch (e) { done = true; throw e; } yield s.value; } } finally { if (!done) shut(it); } })());
    },
    drop(limit) { object(this); let n = count(this, limit); const r = direct(this); return lazy(this, walk(r, function* (v) { if (n > 0) { n--; return; } yield v; })); },
    flatMap(fn) {
      object(this);
      sure(this, () => callable(fn));
      const r = direct(this);
      return lazy(this, walk(r, function* (v, i) {
        const inner = flat(fn(v, i));
        let done = false;
        try { for (;;) { let s; try { s = step(inner); if (s.done) { done = true; return; } } catch (e) { done = true; throw e; } yield s.value; } } finally { if (!done) shut(inner.it); }
      }));
    },
    reduce(fn, ...init) {
      object(this);
      sure(this, () => callable(fn));
      const r = direct(this);
      let i = 0, acc;
      if (init.length) acc = init[0]; else { const s = step(r); if (s.done) throw new TypeError('Reduce of a done iterator with no initial value'); acc = s.value; i = 1; }
      for (;;) { const s = step(r); if (s.done) return acc; const v = s.value; acc = sure(this, () => fn(acc, v, i++)); }
    },
    toArray() { object(this); const r = direct(this), out = []; for (;;) { const s = step(r); if (s.done) return out; out.push(s.value); } },
    forEach(fn) { object(this); sure(this, () => callable(fn)); const r = direct(this); for (let i = 0; ; i++) { const s = step(r); if (s.done) return; const v = s.value; sure(this, () => fn(v, i)); } },
    some(fn) { object(this); sure(this, () => callable(fn)); const r = direct(this); for (let i = 0; ; i++) { const s = step(r); if (s.done) return false; const v = s.value; if (sure(this, () => fn(v, i))) { shut(this); return true; } } },
    every(fn) { object(this); sure(this, () => callable(fn)); const r = direct(this); for (let i = 0; ; i++) { const s = step(r); if (s.done) return true; const v = s.value; if (!sure(this, () => fn(v, i))) { shut(this); return false; } } },
    find(fn) { object(this); sure(this, () => callable(fn)); const r = direct(this); for (let i = 0; ; i++) { const s = step(r); if (s.done) return undefined; const v = s.value; if (sure(this, () => fn(v, i))) { shut(this); return v; } } },
  });
  const wrapped = Object.create(proto);
  adds(wrapped, {
    next() { const r = this[STATE]; return r.next.call(r.it); },
    return() { const it = this[STATE].it, f = it.return; return f === undefined || f === null ? { value: undefined, done: true } : f.call(it); },
  });
  // joint iteration: closes every record, last first; the first error wins
  const closeAll = (open, failed, error) => {
    for (const r of open.splice(0).reverse()) {
      try {
        const f = r.it.return;
        if (f !== undefined && f !== null && !isObject(f.call(r.it)) && !failed) throw new TypeError('Iterator return() result is not an object');
      } catch (e) { if (!failed) { failed = true; error = e; } }
    }
    if (failed) throw error;
  };
  // runs `f`; a failure closes what is open
  const guard = (open, f) => { try { return f(); } catch (e) { return closeAll(open, true, e); } };
  const zipOptions = options => {
    if (options !== undefined && !isObject(options)) throw new TypeError(`${String(options)} is not an object`);
    let mode = options === undefined ? undefined : options.mode;
    if (mode === undefined) mode = 'shortest';
    if (mode !== 'shortest' && mode !== 'longest' && mode !== 'strict') throw new TypeError(`Invalid mode ${String(mode)}`);
    const padding = mode === 'longest' && options !== undefined ? options.padding : undefined;
    if (padding !== undefined && !isObject(padding)) throw new TypeError('padding is not an object');
    return { mode, padding };
  };
  const zipped = (iters, padding, mode, finish) => {
    const open = iters.slice();
    const drop = r => open.splice(open.indexOf(r), 1);
    // one step of `r`; a record that ends or throws is no longer open
    const advance = (r, wanted) => {
      let done, value;
      try { const s = step(r); done = !!s.done; if (!done && wanted) value = s.value; } catch (e) { drop(r); closeAll(open, true, e); }
      if (done) drop(r);
      return { done, value };
    };
    const uneven = () => closeAll(open, true, new TypeError('Iterators end at different times'));
    return lazy({ return() { closeAll(open); } }, (function* () {
      if (!iters.length) return;
      for (;;) {
        const results = [];
        for (let i = 0; i < iters.length; i++) {
          const r = iters[i];
          if (r === null) { results.push(padding[i]); continue; }
          const s = advance(r, true);
          if (!s.done) { results.push(s.value); continue; }
          if (mode === 'shortest') { closeAll(open); return; }
          if (mode === 'strict') {
            if (i !== 0) uneven();
            for (let k = 1; k < iters.length; k++) if (!advance(iters[k], false).done) uneven();
            return;
          }
          if (!open.length) return;
          iters[i] = null;
          results.push(padding[i]);
        }
        let resumed = false;
        try { yield finish(results); resumed = true; } finally { if (!resumed) closeAll(open); }
      }
    })());
  };
  adds(Iterator, {
    zip(iterables, options = undefined) {
      if (!isObject(iterables)) throw new TypeError(`${String(iterables)} is not an object`);
      const { mode, padding: given } = zipOptions(options);
      const method = callable(iterables[Symbol.iterator], 'Symbol.iterator'), source = method.call(iterables);
      if (!isObject(source)) throw new TypeError('Result of the Symbol.iterator method is not an object');
      const input = { it: source, next: source.next }, iters = [];
      for (;;) {
        let done, value;
        guard(iters, () => { const s = step(input); done = !!s.done; if (!done) value = s.value; });
        if (done) break;
        try { iters.push(flat(value)); } catch (e) { closeAll([input, ...iters], true, e); }
      }
      const padding = [];
      if (mode === 'longest') {
        const open = iters.slice();
        guard(open, () => {
          let pad = null;
          if (given !== undefined) {
            const it = callable(given[Symbol.iterator], 'Symbol.iterator').call(given);
            if (!isObject(it)) throw new TypeError('Result of the Symbol.iterator method is not an object');
            pad = { it, next: it.next };
          }
          for (let i = 0; i < iters.length; i++) {
            let value;
            if (pad) { const s = step(pad); if (s.done) pad = null; else value = s.value; }
            padding.push(value);
          }
          if (pad) closeAll([pad]);
        });
      }
      return zipped(iters, padding, mode, results => results);
    },
    zipKeyed(iterables, options = undefined) {
      if (!isObject(iterables)) throw new TypeError(`${String(iterables)} is not an object`);
      const { mode, padding: given } = zipOptions(options);
      const keys = [], iters = [];
      guard(iters, () => {
        for (const key of Reflect.ownKeys(iterables)) {
          const d = Reflect.getOwnPropertyDescriptor(iterables, key);
          if (d === undefined || !d.enumerable) continue;
          const value = iterables[key];
          if (value === undefined) continue;
          keys.push(key);
          iters.push(flat(value));
        }
      });
      const open = iters.slice();
      const padding = guard(open, () => keys.map(k => mode === 'longest' && given !== undefined ? given[k] : undefined));
      return zipped(iters, padding, mode, results => { const o = Object.create(null); for (let i = 0; i < keys.length; i++) o[keys[i]] = results[i]; return o; });
    },
    from(o) {
      if (typeof o !== 'string' && (o === null || (typeof o !== 'object' && typeof o !== 'function'))) throw new TypeError(`${String(o)} is not an object`);
      const f = o[Symbol.iterator], it = f === undefined || f === null ? o : f.call(o);
      if (it === null || typeof it !== 'object') throw new TypeError(`${String(it)} is not an object`);
      const r = { it, next: it.next };
      if (proto.isPrototypeOf(it)) return it;
      const w = Object.create(wrapped);
      hide(w, STATE, r);
      return w;
    },
    concat(...items) {
      const open = items.map(x => { if (x === null || typeof x !== 'object') throw new TypeError(`${String(x)} is not an object`); return [x, callable(x[Symbol.iterator], 'Symbol.iterator')]; });
      return lazy({}, (function* () { for (const [x, f] of open) { const it = f.call(x); yield* walk({ it, next: it.next }, function* (v) { yield v; }); } })());
    },
  });
})();

// -- promises, arrays, numbers and errors
adds(Promise, {
  try(fn, ...args) { const C = this; return new C(resolve => resolve(fn(...args))); },
});
adds(Array, {
  fromAsync(items, fn, self) {
    const C = this;
    return (async () => {
      if (fn !== undefined) callable(fn);
      const a = items[Symbol.asyncIterator], s = a === undefined || a === null ? items[Symbol.iterator] : a;
      const make = typeof C === 'function' && C.prototype ? n => (n === undefined ? new C() : new C(n)) : () => [];
      let i = 0;
      const put = (o, k, v) => Object.defineProperty(o, k, { value: v, writable: true, enumerable: true, configurable: true });
      if (s !== undefined && s !== null) {
        const out = make();
        for await (const v of { [Symbol.asyncIterator]: a === undefined || a === null ? undefined : () => a.call(items), [Symbol.iterator]: () => s.call(items) }) { put(out, i, fn ? await fn.call(self, v, i) : v); i++; }
        out.length = i;
        return out;
      }
      const list = Object(items), n = Math.min(Math.max(Math.trunc(Number(list.length)) || 0, 0), Number.MAX_SAFE_INTEGER), out = make(n);
      for (; i < n; i++) { let v = await list[i]; if (fn) v = await fn.call(self, v, i); put(out, i, v); }
      out.length = n;
      return out;
    })();
  },
});
adds(G.Math, {
  // exact: partial sums that do not overlap
  sumPrecise(items) {
    let parts = [], special = 0, any = false, zero = true;
    for (const x of items) {
      if (typeof x !== 'number') throw new TypeError(`${String(x)} is not a number`);
      if (!Object.is(x, -0)) zero = false;
      any = true;
      if (!Number.isFinite(x)) { special = special === 0 || Object.is(special, x) ? x : NaN; if (x !== x) special = NaN; continue; }
      let v = x, n = 0;
      for (let y of parts) { if (Math.abs(v) < Math.abs(y)) { const t = v; v = y; y = t; } const hi = v + y, lo = y - (hi - v); if (lo) parts[n++] = lo; v = hi; }
      parts.length = n;
      parts.push(v);
    }
    if (special !== 0) return special;
    if (!any || zero) return -0;
    let sum = 0;
    for (let i = parts.length - 1; i >= 0; i--) sum += parts[i];
    return sum;
  },
});

// -- bytes as text
(() => {
  const { Uint8Array, SyntaxError } = G;
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  const bytes = v => { if (!(v instanceof Uint8Array)) throw new TypeError('not a Uint8Array'); return v; };
  const text = v => { if (typeof v !== 'string') throw new TypeError('input argument must be a string'); return v; };
  const alphabetOf = o => { if (o !== undefined && (o === null || typeof o !== 'object')) throw new TypeError('not an object'); const a = o && o.alphabet !== undefined ? o.alphabet : 'base64'; if (a !== 'base64' && a !== 'base64url') throw new TypeError('expected alphabet to be either "base64" or "base64url"'); return a; };
  const read64 = (s, opts, max) => {
    text(s);
    const url = alphabetOf(opts) === 'base64url', last = opts && opts.lastChunkHandling !== undefined ? opts.lastChunkHandling : 'loose', out = [];
    if (!['loose', 'strict', 'stop-before-partial'].includes(last)) throw new TypeError('expected lastChunkHandling to be "loose", "strict" or "stop-before-partial"');
    const bad = () => new SyntaxError('The string to be decoded is not correctly encoded.');
    let read = 0, chunk = [], error = null;
    const room = () => max - out.length;
    let i = 0;
    const blank = () => { while (i < s.length && ' \t\n\f\r'.includes(s[i])) i++; };
    if (max === 0) return { read: 0, out };
    for (;;) {
      blank();
      if (i >= s.length) {
        if (chunk.length) {
          if (last === 'stop-before-partial') return { read, out };
          if (last === 'strict' || chunk.length === 1) { error = bad(); break; }
          const v = (chunk[0] << 18) | (chunk[1] << 12) | ((chunk[2] || 0) << 6);
          out.push(v >> 16); if (chunk.length === 3) out.push((v >> 8) & 255);
        }
        return { read: s.length, out };
      }
      let c = s[i++];
      if (c === '=') {
        if (chunk.length < 2) { error = bad(); break; }
        blank();
        if (chunk.length === 2) { if (i >= s.length) { if (last === 'stop-before-partial') return { read, out }; error = bad(); break; } if (s[i] === '=') { i++; blank(); } else { error = bad(); break; } }
        if (i < s.length) { error = bad(); break; }
        const v = (chunk[0] << 18) | (chunk[1] << 12) | ((chunk[2] || 0) << 6);
        if (last === 'strict' && (v & (chunk.length === 2 ? 0xffff : 0xff))) { error = bad(); break; }
        out.push(v >> 16); if (chunk.length === 3) out.push((v >> 8) & 255);
        return { read: s.length, out };
      }
      if (url) { if (c === '+' || c === '/') { error = bad(); break; } if (c === '-') c = '+'; else if (c === '_') c = '/'; }
      const k = c === '+' ? 62 : c === '/' ? 63 : A.indexOf(c);
      if (k < 0) { error = bad(); break; }
      if ((room() === 1 && chunk.length === 2) || (room() === 2 && chunk.length === 3)) return { read, out };
      chunk.push(k);
      if (chunk.length === 4) {
        out.push((chunk[0] << 2) | (chunk[1] >> 4), ((chunk[1] & 15) << 4) | (chunk[2] >> 2), ((chunk[2] & 3) << 6) | chunk[3]);
        chunk = [];
        read = i;
        if (out.length === max) return { read, out };
      }
    }
    return { read, out, error };
  };
  const readHex = (s, max) => {
    const out = [];
    if (text(s).length % 2) return { read: 0, out, error: new SyntaxError('string should be an even number of characters') };
    let i = 0;
    for (; i < s.length && out.length < max; i += 2) { const h = s.slice(i, i + 2); if (!/^[0-9a-fA-F]{2}$/.test(h)) return { read: i, out, error: new SyntaxError("'" + h + "' is not a valid hex value") }; out.push(parseInt(h, 16)); }
    return { read: i, out };
  };
  const { parseInt } = G;
  const fill = (to, r) => { for (let i = 0; i < r.out.length; i++) to[i] = r.out[i]; if (r.error) throw r.error; return { read: r.read, written: r.out.length }; };
  const whole = r => { if (r.error) throw r.error; return new Uint8Array(r.out); };
  adds(Uint8Array, {
    fromBase64(s, opts) { return whole(read64(s, opts, Infinity)); },
    fromHex(s) { return whole(readHex(s, Infinity)); },
  });
  adds(Uint8Array.prototype, {
    toBase64(opts) {
      bytes(this);
      const url = alphabetOf(opts) === 'base64url', bare = !!(opts && opts.omitPadding), abc = A + (url ? '-_' : '+/');
      let o = '';
      for (let i = 0; i < this.length; i += 3) {
        const n = Math.min(3, this.length - i), v = (this[i] << 16) | ((this[i + 1] || 0) << 8) | (this[i + 2] || 0);
        o += abc[v >> 18] + abc[(v >> 12) & 63] + (n > 1 ? abc[(v >> 6) & 63] : bare ? '' : '=') + (n > 2 ? abc[v & 63] : bare ? '' : '=');
      }
      return o;
    },
    toHex() { bytes(this); let o = ''; for (let i = 0; i < this.length; i++) o += (this[i] < 16 ? '0' : '') + this[i].toString(16); return o; },
    setFromBase64(s, opts) { bytes(this); return fill(this, read64(s, opts, this.length)); },
    setFromHex(s) { bytes(this); return fill(this, readHex(s, this.length)); },
  });
})();

// -- what the engine's own do a little differently
(() => {
  const { queueMicrotask: soon, atob, btoa, setTimeout: st, setInterval: si, clearTimeout: ct, clearInterval: ci } = G;
  const replace = (k, f) => Object.defineProperty(G, k, { value: f, writable: true, enumerable: true, configurable: true });
  replace('queueMicrotask', function queueMicrotask(f) { checkGlobal(this); need(1, arguments, "'queueMicrotask' on 'Window'"); if (typeof f !== 'function') throw new TypeError("Failed to execute 'queueMicrotask' on 'Window': parameter 1 is not of type 'Function'."); soon(() => { f(); }); });
  replace('btoa', function (s) { checkGlobal(this); need(1, arguments, "'btoa' on 'Window'"); s = str(s); try { return btoa(s); } catch { fail('InvalidCharacterError', "Failed to execute 'btoa' on 'Window': The string to be encoded contains characters outside of the Latin1 range."); } });
  replace('atob', function (s) { checkGlobal(this); need(1, arguments, "'atob' on 'Window'"); s = str(s).replace(/[\t\n\f\r ]+/g, ''); if (s.length % 4 === 0) s = s.replace(/==?$/, ''); if (s.length % 4 === 1 || /[^A-Za-z0-9+\/]/.test(s)) fail('InvalidCharacterError', "Failed to execute 'atob' on 'Window': The string to be decoded is not correctly encoded."); try { return atob(s); } catch { fail('InvalidCharacterError', "Failed to execute 'atob' on 'Window': The string to be decoded is not correctly encoded."); } });
  // Check the original receiver before converting a handler to a string.
  for (const [name, raw] of [['setTimeout',st],['setInterval',si]]) {
    replace(name, { [name](handler, timeout = 0, ...args) {
      checkGlobal(this);
      need(1, arguments, "'" + name + "'");
      if (typeof handler === 'function') return raw(handler, timeout, ...args);
      const code = str(handler);
      return raw(() => { if (!K.scriptsDisabled && (!K.evalAllowed || K.evalAllowed())) (0, G.eval)(code); }, timeout);
    } }[name]);
  }
  replace('clearTimeout', function clearTimeout(id) { checkGlobal(this); return ct(id); });
  replace('clearInterval', function clearInterval(id) { checkGlobal(this); return ci(id); });
  for (const k of ['atob', 'btoa']) Object.defineProperty(G[k], 'name', { value: k, configurable: true });
  Object.defineProperty(G.setTimeout, 'length', { value: 1, configurable: true });
  Object.defineProperty(G.setInterval, 'length', { value: 1, configurable: true });
  Object.defineProperty(G.clearTimeout, 'length', { value: 0, configurable: true });
  Object.defineProperty(G.clearInterval, 'length', { value: 0, configurable: true });
})();

// -- Atomics, over memory that no one else has
(() => {
  const { BigInt64Array, RangeError } = G, Atomics = {};
  const KINDS = ['Int8Array', 'Uint8Array', 'Int16Array', 'Uint16Array', 'Int32Array', 'Uint32Array', 'BigInt64Array', 'BigUint64Array'].map(k => G[k]).filter(Boolean);
  const at = (a, i) => { if (!KINDS.some(K => a instanceof K)) throw new TypeError('[object Array] is not an integer typed array.'); const n = Number(i), k = n !== n ? 0 : Math.trunc(n); if (k < 0 || k >= a.length) throw new RangeError('Invalid atomic access index'); return k; };
  const big = a => /^Big/.test(a[Symbol.toStringTag]);
  const value = (a, v) => (big(a) ? G.BigInt(v) : Math.trunc(Number(v)) || 0);
  const change = f => (a, i, v) => { const k = at(a, i), x = value(a, v), was = a[k]; a[k] = f(was, x); return was; };
  for (const [k, f] of [['add', (x, y) => x + y], ['sub', (x, y) => x - y], ['and', (x, y) => x & y], ['or', (x, y) => x | y], ['xor', (x, y) => x ^ y], ['exchange', (x, y) => y]]) { const g = change(f); hide(Atomics, k, { [k](a, i, v) { return g(a, i, v); } }[k]); }
  const waiters = new WeakMap();
  // Key waits by the actual byte location, even when two views have
  // different offsets or a subclass overrides the public accessors.
  const waitLocation = (a, i, notify = false) => {
    const kind = $.typedInfo(a, 0);
    if ((kind !== 5 && kind !== 9) || $.typedInfo(a, 5)) throw new TypeError('Expected an Int32Array or BigInt64Array');
    const buffer = $.typedInfo(a, 1);
    if (!notify && !$.bufferInfo(buffer, 1)) throw new TypeError('Atomics.wait requires a SharedArrayBuffer');
    const length = $.typedInfo(a, 3), k = Math.trunc(+i) || 0;
    if (k < 0 || k >= length) throw new RangeError('Invalid atomic access index');
    const size = kind === 5 ? 4 : 8;
    return {buffer, k, size, byteOff: $.typedInfo(a, 2) + k * size};
  };
  const waitTimeout = t => { const n = +t; return n !== n ? Infinity : Math.max(0, n); };
  const waitValue = (size, v) => {
    if (size === 4) return v | 0;
    const word = new BigInt64Array(1);
    word[0] = v;
    return word[0];
  };
  adds(Atomics, {
    compareExchange(a, i, was, v) { const k = at(a, i), t = new a.constructor(1); t[0] = value(a, was); const x = value(a, v), old = a[k]; if (old === t[0]) a[k] = x; return old; },
    isLockFree(n) { return [1, 2, 4, 8].includes(Math.trunc(Number(n))); },
    load(a, i) { return a[at(a, i)]; },
    store(a, i, v) { const k = at(a, i), x = value(a, v); a[k] = x; return x; },
    notify(a, i, count = Infinity) {
      const {buffer, byteOff} = waitLocation(a, i, true);
      const c = Math.max(0, Math.trunc(+count) || 0);
      if (!$.bufferInfo(buffer, 1) || c <= 0) return 0;
      const byByte = waiters.get(buffer);
      const q = byByte?.get(byteOff);
      if (!q || !q.length) return 0;
      let woken = 0;
      while (woken < c && q.length) {
        const w = q.shift();
        if (w.timer !== null) G.clearTimeout(w.timer);
        w.resolve('ok');
        woken++;
      }
      if (!q.length) byByte.delete(byteOff);
      return woken;
    },
    wait(a, i, expected, timeout) {
      const {k, size} = waitLocation(a, i);
      const exp = waitValue(size, expected);
      const t = waitTimeout(timeout);
      if (!K.WorkerGlobalScope || K.inServiceWorker) throw new TypeError('Atomics.wait cannot be called in this context');
      if (a[k] !== exp) return 'not-equal';
      if (t === 0) return 'timed-out';
      return K.ask('atomicsWait', {timeout: t === Infinity ? null : t});
    },
    waitAsync(a, i, expected, timeout) {
      const {buffer, byteOff, k, size} = waitLocation(a, i);
      const exp = waitValue(size, expected);
      const t = waitTimeout(timeout);
      if (a[k] !== exp) return { async: false, value: 'not-equal' };
      if (t === 0) return { async: false, value: 'timed-out' };
      let byByte = waiters.get(buffer);
      if (!byByte) { byByte = new Map(); waiters.set(buffer, byByte); }
      let q = byByte.get(byteOff);
      if (!q) { q = []; byByte.set(byteOff, q); }
      let entry;
      const valuePromise = new Promise(resolve => {
        entry = { resolve, timer: null };
        if (Number.isFinite(t)) {
          entry.timer = G.setTimeout(() => {
            const idx = q.indexOf(entry);
            if (idx >= 0) {
              q.splice(idx, 1);
              if (!q.length) byByte.delete(byteOff);
              resolve('timed-out');
            }
          }, t);
        }
        q.push(entry);
      });
      return { async: true, value: valuePromise };
    },
    pause() {},
  });
  named(Atomics, 'Atomics');
  expose('Atomics', Atomics);
})();

// -- disposal
(() => {
  const { dispose, asyncDispose } = G.Symbol, { ReferenceError } = G;
  const { SuppressedError } = G;
  const STACK = $.symbol('disposable stack');
  const open = (o, later) => { const s = o[STACK]; if (!s || s.later !== later) throw new TypeError('incompatible receiver'); if (s.done) throw new ReferenceError('Cannot use a disposed stack'); return s; };
  const method = (v, later) => { let f = later ? v[asyncDispose] : undefined; if (f === undefined || f === null) f = v[dispose]; return callable(f, 'The disposer'); };
  const shared = later => ({
    get disposed() { const s = this[STACK]; if (!s || s.later !== later) throw new TypeError('incompatible receiver'); return s.done; },
    use(v) { const s = open(this, later); if (v === null || v === undefined) { if (later) s.list.push(() => undefined); return v; } if (typeof v !== 'object' && typeof v !== 'function') throw new TypeError('not an object'); const f = method(v, later); s.list.push(() => f.call(v)); return v; },
    adopt(v, f) { const s = open(this, later); callable(f); s.list.push(() => f.call(undefined, v)); return v; },
    defer(f) { const s = open(this, later); callable(f); s.list.push(() => f.call(undefined)); },
    move() { const s = open(this, later), o = Object.create((later ? AsyncDisposableStack : DisposableStack).prototype); hide(o, STACK, { later, done: false, list: s.list }); s.list = []; s.done = true; return o; },
  });
  class DisposableStack extends null {
    constructor() {
      const result = Object.create(intrinsicPrototype(new.target, -115));
      hide(result, STACK, { later: false, done: false, list: [] });
      return result;
    }
    dispose() {
      const s = this[STACK];
      if (!s || s.later) throw new TypeError('incompatible receiver');
      if (s.done) return;
      s.done = true;
      let failed = false, error;
      for (const f of s.list.splice(0).reverse()) try { f(); } catch (e) { error = failed ? new SuppressedError(e, error) : e; failed = true; }
      if (failed) throw error;
    }
  }
  class AsyncDisposableStack extends null {
    constructor() {
      const result = Object.create(intrinsicPrototype(new.target, -116));
      hide(result, STACK, { later: true, done: false, list: [] });
      return result;
    }
    async disposeAsync() {
      const s = this[STACK];
      if (!s || !s.later) throw new TypeError('incompatible receiver');
      if (s.done) return;
      s.done = true;
      let failed = false, error;
      for (const f of s.list.splice(0).reverse()) try { await f(); } catch (e) { error = failed ? new SuppressedError(e, error) : e; failed = true; }
      if (failed) throw error;
    }
  }
  for (const [C, later, main, key] of [[DisposableStack, false, 'dispose', dispose], [AsyncDisposableStack, true, 'disposeAsync', asyncDispose]]) {
    Object.setPrototypeOf(C.prototype, Object.prototype);
    $.proto(later ? -116 : -115, C.prototype);
    adds(C.prototype, shared(later));
    hide(C.prototype, key, C.prototype[main]);
    named(C.prototype, C.name);
    expose(C.name, C);
  }
  const iterator = Object.getPrototypeOf(Object.getPrototypeOf([][Symbol.iterator]()));
  adds(iterator, { [dispose]() { const f = this.return; if (f !== undefined && f !== null) f.call(this); } });
  const later = Object.getPrototypeOf(Object.getPrototypeOf((async function* () {}).prototype));
  if (later) adds(later, { async [asyncDispose]() { const f = this.return; if (f !== undefined && f !== null) await f.call(this); } });
})();

// -- Intl
// The host makes the formats: it has the world's locale data.
(() => {
  const Intl = {}, STATE = $.symbol('intl'), { RangeError, BigInt, isNaN } = G;
  const speak = () => (G.navigator && G.navigator.language) || 'en-US';
  const ask = o => {
    const r = K.ask('intl', o);
    if (!r || r.error !== undefined) throw new (r && r.name === 'RangeError' ? RangeError : TypeError)(r ? r.error : 'Intl is not available');
    return r.value;
  };
  // Invalid language tags must throw before we read the next locale
  // or touch the options bag. Cache only the resulting strings.
  const languageTags = new Map(), zones = new Set(['UTC']);
  const languageTag = tag => {
    let name = languageTags.get(tag);
    if (!name) {
      name = ask({ cls: 'Intl', method: 'getCanonicalLocales', locales: [tag] })[0];
      if (languageTags.size >= 128) languageTags.clear();
      languageTags.set(tag, name);
    }
    return name;
  };
  const locales = l => {
    if (l === undefined) return [];
    if (typeof l === 'string') return [languageTag(l)];
    if (l === null) throw new TypeError('Cannot convert undefined or null to object');
    if (l[STATE] && l[STATE].cls === 'Locale') return [l[STATE].tag];
    const list = [], seen = new Set(), source = Object(l);
    const length = Math.min(9007199254740991, Math.max(0, Math.trunc(+source.length) || 0));
    for (let i = 0; i < length; i++) {
      if (!(i in source)) continue;
      const x = source[i];
      if (typeof x !== 'string' && typeof x !== 'function' && (x === null || typeof x !== 'object')) throw new TypeError('Incorrect locale information provided');
      const name = x[STATE]?.cls === 'Locale' ? x[STATE].tag : languageTag(str(x));
      if (!seen.has(name)) {
        seen.add(name);
        Object.defineProperty(list, list.length, { value: name, writable: true, enumerable: true, configurable: true });
      }
    }
    return list;
  };
  const otherOptions = (cls, options) => {
    if (options === null || (cls === 'ListFormat' || cls === 'Segmenter') && options !== undefined &&
        typeof options !== 'object' && typeof options !== 'function') throw new TypeError('Invalid options');
    const o = options === undefined ? Object.create(null) : Object(options);
    const out = Object.create(null);
    const read = (k, allowed) => {
      const v = o[k];
      if (v !== undefined) {
        const text = str(v);
        if (!allowed.includes(text)) throw new RangeError('Invalid option ' + k);
        out[k] = text;
      }
    };
    read('localeMatcher', ['lookup','best fit']);
    const styles = ['long','short','narrow'];
    if (cls === 'DisplayNames') {
      read('style', styles);
      read('type', ['language','region','script','currency','calendar','dateTimeField']);
      if (out.type === undefined) throw new TypeError('Missing type');
      read('fallback', ['code','none']);
      read('languageDisplay', ['dialect','standard']);
    } else if (cls === 'ListFormat') {
      read('type', ['conjunction','disjunction','unit']);
      read('style', styles);
    } else if (cls === 'Segmenter') {
      read('granularity', ['grapheme','word','sentence']);
    } else if (cls === 'RelativeTimeFormat') {
      const v = o.numberingSystem;
      if (v !== undefined) {
        const text = str(v);
        if (!/^[a-z0-9]{3,8}(?:-[a-z0-9]{3,8})*$/i.test(text)) throw new RangeError('Invalid numberingSystem');
        out.numberingSystem = text;
      }
      read('style', styles);
      read('numeric', ['always','auto']);
    }
    return out;
  };
  // Get the collator options in order, even when inherited or non-enumerable.
  const collatorOptions = o => {
    if (o === null) throw new TypeError('Cannot convert undefined or null to object');
    const out = Object.create(null);
    if (o === undefined) return out;
    const choice = (k, choices) => {
      const v = o[k];
      if (v === undefined) return;
      const text = str(v);
      if (!choices.includes(text)) throw new RangeError('Invalid option ' + k);
      out[k] = text;
    };
    choice('usage', ['sort', 'search']);
    choice('localeMatcher', ['lookup', 'best fit']);
    const co = o.collation;
    if (co !== undefined) {
      const text = str(co);
      if (!/^[a-z0-9]{3,8}(?:-[a-z0-9]{3,8})*$/i.test(text)) throw new RangeError('Invalid collation');
      out.collation = text;
    }
    const num = o.numeric;
    if (num !== undefined) out.numeric = !!num;
    choice('caseFirst', ['upper', 'lower', 'false']);
    choice('sensitivity', ['base', 'accent', 'case', 'variant']);
    const punct = o.ignorePunctuation;
    if (punct !== undefined) out.ignorePunctuation = !!punct;
    return out;
  };
  // Option access and coercion can run page code. Read only the specified
  // properties and defer the four precision conversions until the rounding
  // priority is known. In particular an ignored value must not be coerced.
  let sanctionedUnits;
  const numberOptions = (o, plural) => {
    const out = Object.create(null);
    if (o === undefined) return out;
    if (o === null) throw new TypeError('Invalid options');
    const invalid = k => { throw new RangeError('Invalid option ' + k); };
    const choice = (k, choices) => {
      const v = o[k];
      if (v === undefined) return;
      const text = str(v);
      if (!choices.includes(text)) invalid(k);
      out[k] = text;
    };
    const digits = (k, v, lo, hi) => {
      if (v === undefined) return;
      const n = +v;
      if (!(lo <= n && n <= hi)) invalid(k);
      out[k] = Math.floor(n);
    };
    choice('localeMatcher', ['lookup', 'best fit']);
    if (plural) {
      choice('type', ['cardinal', 'ordinal']);
    } else {
      const nu = o.numberingSystem;
      if (nu !== undefined) {
        const text = str(nu);
        if (!/^[a-z0-9]{3,8}(?:-[a-z0-9]{3,8})*$/i.test(text)) invalid('numberingSystem');
        out.numberingSystem = text;
      }
      choice('style', ['decimal', 'percent', 'currency', 'unit']);
      const currency = o.currency;
      if (currency === undefined) {
        if (out.style === 'currency') throw new TypeError('Currency is required');
      } else {
        const text = str(currency);
        if (!/^[a-zA-Z]{3}$/.test(text)) invalid('currency');
        out.currency = text.toUpperCase();
      }
      choice('currencyDisplay', ['code', 'symbol', 'narrowSymbol', 'name']);
      choice('currencySign', ['standard', 'accounting']);
      const unit = o.unit;
      if (unit === undefined) {
        if (out.style === 'unit') throw new TypeError('Unit is required');
      } else {
        const text = str(unit), units = text.split('-per-');
        if (!sanctionedUnits) sanctionedUnits = new Set(ask({ cls:'Intl', method:'supportedValuesOf', args:['unit'] }));
        if (units.length > 2 || units.some(u => !sanctionedUnits.has(u))) invalid('unit');
        out.unit = text;
      }
      choice('unitDisplay', ['short', 'narrow', 'long']);
    }
    choice('notation', ['standard', 'scientific', 'engineering', 'compact']);
    if (plural) choice('compactDisplay', ['short', 'long']);
    digits('minimumIntegerDigits', o.minimumIntegerDigits, 1, 21);
    const minF = o.minimumFractionDigits, maxF = o.maximumFractionDigits;
    const minS = o.minimumSignificantDigits, maxS = o.maximumSignificantDigits;
    digits('roundingIncrement', o.roundingIncrement, 1, 5000);
    if (out.roundingIncrement !== undefined && ![1,2,5,10,20,25,50,100,200,250,500,1000,2000,2500,5000].includes(out.roundingIncrement)) invalid('roundingIncrement');
    choice('roundingMode', ['ceil','floor','expand','trunc','halfCeil','halfFloor','halfExpand','halfTrunc','halfEven']);
    choice('roundingPriority', ['auto','morePrecision','lessPrecision']);
    choice('trailingZeroDisplay', ['auto','stripIfInteger']);
    const significant = minS !== undefined || maxS !== undefined;
    const both = out.roundingPriority && out.roundingPriority !== 'auto';
    if (significant || both) {
      digits('minimumSignificantDigits', minS, 1, 21);
      digits('maximumSignificantDigits', maxS, out.minimumSignificantDigits || 1, 21);
    }
    if (!significant || both) {
      digits('minimumFractionDigits', minF, 0, 100);
      digits('maximumFractionDigits', maxF, 0, 100);
      if (out.minimumFractionDigits > out.maximumFractionDigits) invalid('maximumFractionDigits');
    }
    if (out.roundingIncrement > 1) {
      if (significant || both || (out.notation === 'compact' && minF === undefined && maxF === undefined))
        throw new TypeError('An increment requires fraction digits');
      if (out.minimumFractionDigits !== undefined && out.maximumFractionDigits !== undefined &&
          out.minimumFractionDigits !== out.maximumFractionDigits) invalid('roundingIncrement');
    }
    if (!plural) {
      choice('compactDisplay', ['short', 'long']);
      const group = o.useGrouping;
      if (group !== undefined) {
        if (!group || group === true) out.useGrouping = group === true ? 'always' : false;
        else {
          const value = str(group);
          if (!['min2','auto','always','true','false'].includes(value)) invalid('useGrouping');
          if (value !== 'true' && value !== 'false') out.useGrouping = value;
        }
      }
      choice('signDisplay', ['auto','never','always','exceptZero','negative']);
    }
    return out;
  };
  // Read the specified option names once, in observable order. Dates
  // also use this path for the three Date.prototype locale methods.
  const durationFields = ['years','months','weeks','days','hours','minutes','seconds','milliseconds','microseconds','nanoseconds'];
  const durationOptions = options => {
    if (options === null) throw new TypeError('Invalid duration options');
    const o = options === undefined ? Object.create(null) : Object(options);
    const out = Object.create(null);
    const invalid = k => { throw new RangeError('Invalid duration option ' + k); };
    const get = (k, allowed, fallback) => {
      const v = o[k];
      if (v === undefined) return fallback;
      const text = str(v);
      if (!allowed.includes(text)) invalid(k);
      return text;
    };
    out.localeMatcher = get('localeMatcher', ['lookup','best fit'], 'best fit');
    const nu = o.numberingSystem;
    if (nu !== undefined) {
      const text = str(nu);
      if (!/^[a-z0-9]{3,8}(?:-[a-z0-9]{3,8})*$/i.test(text)) invalid('numberingSystem');
      out.numberingSystem = text;
    }
    const names = ['long','short','narrow'];
    out.style = get('style', [...names, 'digital'], 'short');
    let numeric = false;
    for (let i = 0; i < durationFields.length; i++) {
      const k = durationFields[i];
      let style = get(k, i < 4 ? names : i < 7 ? [...names,'numeric','2-digit'] : [...names,'numeric']);
      let display = 'always';
      if (style === undefined) {
        if (out.style === 'digital' && i >= 4 || numeric) style = 'numeric';
        else {
          style = out.style === 'digital' ? 'short' : out.style;
          display = 'auto';
        }
      }
      const digits = style === 'numeric' || style === '2-digit';
      const fraction = i >= 7 && digits;
      display = get(k + 'Display', ['always','auto'], fraction ? 'auto' : display);
      if (fraction && display === 'always' || numeric && !digits) invalid(k);
      // A numeric minute or second following a numeric unit has two digits.
      out[k] = numeric && i < 7 ? '2-digit' : style;
      out[k + 'Display'] = display;
      numeric = digits;
    }
    const v = o.fractionalDigits;
    if (v !== undefined) {
      const n = +v;
      if (!(n >= 0 && n <= 9)) invalid('fractionalDigits');
      out.fractionalDigits = Math.floor(n);
    }
    return out;
  };
  const dateOptions = (options, method) => {
    if (options === null) throw new TypeError('Invalid date options');
    const o = options === undefined ? Object.create(null) : Object(options);
    const out = Object.create(null);
    const invalid = k => { throw new RangeError('Invalid option ' + k); };
    const choice = (k, allowed) => {
      const value = o[k];
      if (value === undefined) return;
      const text = str(value);
      if (!allowed.includes(text)) invalid(k);
      out[k] = text;
    };
    choice('localeMatcher', ['lookup','best fit']);
    for (const k of ['calendar', 'numberingSystem']) {
      const value = o[k];
      if (value === undefined) continue;
      const text = str(value);
      if (!/^[a-z0-9]{3,8}(?:-[a-z0-9]{3,8})*$/i.test(text)) invalid(k);
      out[k] = text.toLowerCase();
    }
    const half = o.hour12;
    if (half !== undefined) out.hour12 = !!half;
    choice('hourCycle', ['h11','h12','h23','h24']);
    const zone = o.timeZone;
    const tz = zone === undefined ? 'UTC' : str(zone);
    if (/^[+-]/.test(tz)) {
      const m = /^([+-])([01]\d|2[0-3])(?::?([0-5]\d))?$/.exec(tz);
      if (!m) invalid('timeZone');
      const sign = m[2] === '00' && !(+m[3]) ? '+' : m[1];
      out.timeZone = sign + m[2] + ':' + (m[3] || '00');
    } else {
      if (!/^[a-zA-Z0-9._+\/-]+$/.test(tz)) invalid('timeZone');
      if (!zones.has(tz)) {
        ask({cls:'Intl', method:'validateTimeZone',args:[tz]});
        if (zones.size >= 128) zones.clear();
        zones.add(tz);
      }
      out.timeZone = tz;
    }
    const names = ['narrow','short','long'], digits = ['numeric','2-digit'];
    choice('weekday', names);
    choice('era', names);
    choice('year', digits);
    choice('month', [...digits,...names]);
    choice('day', digits);
    choice('dayPeriod', names);
    choice('hour', digits);
    choice('minute', digits);
    choice('second', digits);
    const fraction = o.fractionalSecondDigits;
    if (fraction !== undefined) {
      const n = +fraction;
      if (!(n >= 1 && n <= 3)) invalid('fractionalSecondDigits');
      out.fractionalSecondDigits = Math.floor(n);
    }
    choice('timeZoneName', ['short','long','shortOffset','longOffset','shortGeneric','longGeneric']);
    choice('formatMatcher', ['basic','best fit']);
    const styles = ['full','long','medium','short'];
    choice('dateStyle', styles);
    choice('timeStyle', styles);
    const raw = Object.assign(Object.create(null), out);
    const fields = list => list.some(k => out[k] !== undefined);
    const date = fields(['weekday','year','month','day']);
    const time = fields(['hour','minute','second','dayPeriod','fractionalSecondDigits']);
    const justTime = method === 'toLocaleTimeString', justDate = method === 'toLocaleDateString';
    if (out.dateStyle || out.timeStyle) {
      if (date || time || out.era || out.timeZoneName || justTime && out.dateStyle || justDate && out.timeStyle)
        throw new TypeError('Cannot combine date or time style with these options');
    } else if (!(date && !justTime || time && !justDate)) {
      if (!justTime) out.year = out.month = out.day = 'numeric';
      if (method && !justDate) out.hour = out.minute = out.second = 'numeric';
    }
    hide(out, RAW_OPTS, raw);
    return out;
  };
  const RAW_OPTS = $.symbol('date raw options');
  // Formats alike share what they worked out.
  const shared = new Map();
  const setUp = (self, cls, l, o) => {
    const list = locales(l);
    if (cls === 'DisplayNames' && o === undefined) throw new TypeError('Cannot convert undefined or null to object');
    const options = cls === 'Collator' ? collatorOptions(o)
      : cls === 'NumberFormat' || cls === 'PluralRules' ? numberOptions(o, cls === 'PluralRules')
      : cls === 'DateTimeFormat' ? dateOptions(o)
      : cls === 'DurationFormat' ? durationOptions(o)
      : otherOptions(cls, o);
    const s = { cls, locales: list.length ? list : [speak()], options, raw: options?.[RAW_OPTS] || null, memo: null, resolved: null };
    const key = JSON.stringify([cls, s.locales, options]);
    let m = shared.get(key);
    if (!m) { m = { resolved: ask({ ...head(s), method: 'resolvedOptions' }), memo: new Map() }; if (shared.size > 200) shared.clear(); shared.set(key, m); }
    s.memo = m.memo;
    s.resolved = m.resolved;
    hide(self, STATE, s);
  };
  const head = s => ({ cls: s.cls, locales: s.locales, options: s.options });
  const wire = v => (typeof v === 'number' ? { n: Object.is(v, -0) ? '-0' : String(v) } : typeof v === 'bigint' ? { b: String(v) } : v);
  const run = (s, method, args) => {
    args = args.map(wire);
    const key = method + JSON.stringify(args);
    if (s.memo.has(key)) return s.memo.get(key);
    const r = ask({ ...head(s), method, args });
    if (s.memo.size > 5000) s.memo.clear();
    s.memo.set(key, r);
    return r;
  };
  const stateOf = (o, cls) => { const s = o !== null && o !== undefined && Object.prototype.hasOwnProperty.call(o, STATE) && o[STATE]; if (!s || s.cls !== cls) throw new TypeError(`Method Intl.${cls} called on incompatible receiver`); return s; };
  const copy = v => (v !== null && typeof v === 'object' ? JSON.parse(JSON.stringify(v)) : v);
  const isPrototypeOf = Object.prototype.isPrototypeOf;
  const legacy = Symbol('IntlLegacyConstructedSymbol');
  const unwrap = (self, cls) => {
    if ((cls === 'NumberFormat' || cls === 'DateTimeFormat') && !formats.has(self) && isPrototypeOf.call(Intl[cls].prototype, self))
      return self[legacy];
    return self;
  };
  const formats = new WeakMap();
  let intlProto = -117;
  const define = (cls, plainCall, methods) => {
    const C = { [cls]: function (l, o) {
      if (!new.target) {
        if (!plainCall) throw new TypeError('Constructor Intl.' + cls + " requires 'new'");
        const instance = new C(l, o);
        if ((cls === 'NumberFormat' || cls === 'DateTimeFormat') && isPrototypeOf.call(C.prototype, this)) {
          Object.defineProperty(this, legacy, {value:instance});
          return this;
        }
        return instance;
      }
      setUp(this, cls, l, o);
      if (cls === 'NumberFormat' || cls === 'DateTimeFormat') formats.set(this, true);
    } }[cls];
    Object.defineProperty(C, 'length', { value: cls === 'DisplayNames' ? 2 : 0, configurable: true });
    Object.defineProperty(C, 'prototype', { writable: false, enumerable: false });
    $.proto(intlProto--, C.prototype, C);
    adds(C, { supportedLocalesOf(l, o = undefined) {
      const list = locales(l);
      if (o === null) throw new TypeError('Invalid locale options');
      const matcher = o?.localeMatcher;
      const options = matcher === undefined ? {} : { localeMatcher: str(matcher) };
      return ask({ cls, locales: list, options, method: 'supportedLocalesOf' });
    } });
    adds(C.prototype, { resolvedOptions() { return copy(stateOf(unwrap(this, cls), cls).resolved); } });
    adds(C.prototype, methods);
    named(C.prototype, `Intl.${cls}`);
    hide(Intl, cls, C);
    return C;
  };
  // Preserve mathematical strings and BigInts for decimal formatting.
  const primitive = v => (typeof v !== 'object' || v === null) && typeof v !== 'function';
  const number = v => {
    if (primitive(v)) return typeof v === 'string' || typeof v === 'bigint' ? v : +v;
    const convert = v[Symbol.toPrimitive];
    if (convert != null) {
      const p = Reflect.apply(convert, v, ['number']);
      if (primitive(p)) return number(p);
    } else {
      for (const key of ['valueOf', 'toString']) {
        const f = v[key];
        if (typeof f !== 'function') continue;
        const p = Reflect.apply(f, v, []);
        if (primitive(p)) return number(p);
      }
    }
    throw new TypeError('Cannot convert object to primitive value');
  };
  const parts = (cls, get) => ({
    formatToParts(v) { return copy(run(stateOf(this, cls), 'formatToParts', [get(v)])); },
    formatRange(a, b) { if (a === undefined || b === undefined) throw new TypeError('startDate or endDate cannot be undefined'); return run(stateOf(this, cls), 'formatRange', [get(a), get(b)]); },
    formatRangeToParts(a, b) { if (a === undefined || b === undefined) throw new TypeError('startDate or endDate cannot be undefined'); return copy(run(stateOf(this, cls), 'formatRangeToParts', [get(a), get(b)])); },
  });
  const bound = (cls, name, f) => ({ get [name]() { const s = stateOf(unwrap(this, cls), cls);
    if (!s.bound) {
      s.bound = f(s);
      Object.defineProperty(s.bound, 'name', { value: '', configurable: true });
    }
    return s.bound; } });
  const withGetter = (o, g, name) => { Object.defineProperty(o, name, Object.getOwnPropertyDescriptor(g, name)); return o; };
  const grouped = n => String(n).replace(/\B(?=(\d{3})+$)/g, ',');
  const quick = (s, v) => s.quick && typeof v === 'number' && Number.isInteger(v) && Math.abs(v) < 1e15 && !Object.is(v, -0);
  const NumberFormat = define('NumberFormat', true, withGetter(parts('NumberFormat', number), bound('NumberFormat', 'format', s => {
    s.quick = /^en(-US)?$/.test(s.resolved.locale) && Object.keys(s.options).length === 0;
    const format = v => { v = number(v); return quick(s, v) ? (v < 0 ? '-' : '') + grouped(Math.abs(v)) : run(s, 'format', [v]); };
    $.numberMap(format, items => ask({ ...head(s), method:'formatMany', args:[items] }));
    return format;
  }), 'format'));
  const date = v => {
    const t = v === undefined ? Date.now() : +v;
    if (!(Math.abs(t) <= 8.64e15)) throw new RangeError('Invalid time value');
    return Math.trunc(t);
  };
  const runTemporal = (s, method, kind, opts, vals) => {
    const args = vals.map(wire);
    const key = method + ':' + kind + JSON.stringify(opts) + JSON.stringify(args);
    if (s.memo.has(key)) return s.memo.get(key);
    const r = ask({ cls: s.cls, locales: s.locales, options: opts, method, args });
    if (s.memo.size > 5000) s.memo.clear();
    s.memo.set(key, r);
    return r;
  };
  const dateFormatOne = (s, method, v) => {
    if (v !== undefined && K.isTemporalDateTime?.(v)) {
      const { kind, opts, ms } = K.handleTemporalDateTime(s, v);
      const r = runTemporal(s, method, kind, opts, [ms]);
      return method === 'formatToParts' ? copy(r) : r;
    }
    const r = run(s, method, [date(v)]);
    return method === 'formatToParts' ? copy(r) : r;
  };
  const dateFormatRange = (s, method, a, b) => {
    if (a === undefined || b === undefined) throw new TypeError('startDate or endDate cannot be undefined');
    const ta = K.isTemporalDateTime?.(a), tb = K.isTemporalDateTime?.(b);
    const x = ta ? a : +a;
    const y = tb ? b : +b;
    if (ta || tb) {
      if (!ta || !tb || K.temporalKind(x) !== K.temporalKind(y))
        throw new TypeError('DateTimeFormat.prototype.' + method + ' requires matching Temporal types');
      const h1 = K.handleTemporalDateTime(s, x);
      const h2 = K.handleTemporalDateTime(s, y);
      const r = runTemporal(s, method, h1.kind, h1.opts, [h1.ms, h2.ms]);
      return method === 'formatRangeToParts' ? copy(r) : r;
    }
    if (!(Math.abs(x) <= 8.64e15) || !(Math.abs(y) <= 8.64e15)) throw new RangeError('Invalid time value');
    const r = run(s, method, [Math.trunc(x), Math.trunc(y)]);
    return method === 'formatRangeToParts' ? copy(r) : r;
  };
  const DateTimeFormat = define('DateTimeFormat', true, withGetter({
    formatToParts(v) { return dateFormatOne(stateOf(this, 'DateTimeFormat'), 'formatToParts', v); },
    formatRange(a, b) { return dateFormatRange(stateOf(this, 'DateTimeFormat'), 'formatRange', a, b); },
    formatRangeToParts(a, b) { return dateFormatRange(stateOf(this, 'DateTimeFormat'), 'formatRangeToParts', a, b); },
  }, bound('DateTimeFormat', 'format', s => v => dateFormatOne(s, 'format', v)), 'format'));
  const Collator = define('Collator', true, withGetter({}, bound('Collator', 'compare', s => {
    const compare = (a, b) => run(s, 'compare', [str(a), str(b)]);
    Object.defineProperty(compare, 'name', { value: '', configurable: true });
    $.collatorSort(compare, items => ask({ ...head(s), method: 'order', args: [items] }));
    return compare;
  }), 'compare'));
  define('PluralRules', false, {
    select(v) { return run(stateOf(this, 'PluralRules'), 'select', [+v]); },
    selectRange(a, b) {
      const s = stateOf(this, 'PluralRules');
      if (a === undefined || b === undefined) throw new TypeError('A range needs two values');
      return run(s, 'selectRange', [+a, +b]);
    }
  });
  define('RelativeTimeFormat', false, { format(v, unit) { return run(stateOf(this, 'RelativeTimeFormat'), 'format', [+v, str(unit)]); }, formatToParts(v, unit) { return copy(run(stateOf(this, 'RelativeTimeFormat'), 'formatToParts', [+v, str(unit)])); } });
  const strings = l => Array.from(l === undefined ? [] : l, x => { if (typeof x !== 'string') throw new TypeError('Iterable yielded a non-String value'); return x; });
  define('ListFormat', false, { format(l) { return run(stateOf(this, 'ListFormat'), 'format', [strings(l)]); }, formatToParts(l) { return copy(run(stateOf(this, 'ListFormat'), 'formatToParts', [strings(l)])); } });
  define('DisplayNames', false, { of(code) { const r = run(stateOf(this, 'DisplayNames'), 'of', [str(code)]); return r === null ? undefined : r; } });
  const durationString = text => {
    const m = /^([+-]?)P(?:(\d+)Y)?(?:(\d+)M)?(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)(?:[.,](\d{1,9}))?H)?(?:(\d+)(?:[.,](\d{1,9}))?M)?(?:(\d+)(?:[.,](\d{1,9}))?S)?)?$/i.exec(text);
    if (!m || /[PT]$/i.test(text) || m[7] && (m[8] || m[10]) || m[9] && m[10])
      throw new RangeError('Invalid ISO duration');
    const sign = m[1] === '-' ? -1 : 1;
    const d = Object.create(null);
    for (let i = 0; i < 7; i++) d[durationFields[i]] = sign * +(m[i < 4 ? i + 2 : 2 * i - 2] || 0);
    // Expand a final fractional hour, minute or second into exact smaller units.
    let fraction = +(m[7] || m[9] || m[11] || '0').padEnd(9, '0') * (m[7] ? 3600 : m[9] ? 60 : 1);
    for (const [k, scale] of [['minutes',6e10],['seconds',1e9],['milliseconds',1e6],['microseconds',1e3],['nanoseconds',1]]) {
      d[k] = (d[k] || 0) + sign * Math.floor(fraction / scale);
      fraction %= scale;
    }
    return d;
  };
  const duration = input => {
    const td = K.temporalDuration?.(input);
    if (td) return td;
    const d = typeof input === 'string' ? durationString(input) : input;
    if (!d || typeof d !== 'object' && typeof d !== 'function') throw new TypeError('Invalid duration');
    const record = Object.create(null);
    let supplied = false, sign = 0;
    // The property read order is observable and differs from display order.
    for (const k of ['days','hours','microseconds','milliseconds','minutes','months','nanoseconds','seconds','weeks','years']) {
      const v = d[k];
      if (v === undefined) continue;
      const n = +v;
      if (!Number.isInteger(n)) throw new RangeError('Duration fields must be integers');
      record[k] = n || 0;
      supplied = true;
    }
    if (!supplied) throw new TypeError('No duration fields');
    for (const k of durationFields) {
      const n = record[k];
      if (!n) continue;
      if (sign && sign !== Math.sign(n)) throw new RangeError('Mixed duration signs');
      sign = Math.sign(n);
    }
    return record;
  };
  define('DurationFormat', false, { format(d) { return run(stateOf(this, 'DurationFormat'), 'format', [duration(d)]); }, formatToParts(d) { return copy(run(stateOf(this, 'DurationFormat'), 'formatToParts', [duration(d)])); } });
  const Segments = { containing(i) { const s = this[STATE], n = Math.trunc(+i) || 0; if (n < 0 || n >= s.text.length) return undefined; let k = s.list.length - 1; while (s.list[k][0] > n) k--; return s.at(k); }, *[Symbol.iterator]() { const s = this[STATE]; for (let k = 0; k < s.list.length; k++) yield s.at(k); } };
  const segmentsProto = {};
  adds(segmentsProto, Segments);
  define('Segmenter', false, {
    segment(text) {
      const st = stateOf(this, 'Segmenter');
      text = str(text);
      const list = run(st, 'segment', [text]), o = Object.create(segmentsProto);
      hide(o, STATE, { text, list, at: k => { const i = list[k][0], r = { segment: text.slice(i, k + 1 < list.length ? list[k + 1][0] : text.length), index: i, input: text }; if (list[k][1] !== undefined && list[k][1] !== null) r.isWordLike = list[k][1]; return r; } });
      return o;
    },
  });
  // Convert in property order. Later getters must not run after an error.
  const localeOptions = options => {
    if (options === undefined) return {};
    if (options === null) throw new TypeError('Invalid locale options');
    const out = Object.create(null);
    const text = (name, pattern) => {
      const v = options[name];
      if (v === undefined) return;
      const s = str(v);
      if (!pattern.test(s)) throw new RangeError('Invalid option ' + name);
      out[name] = s;
    };
    text('language', /^(?:[a-z]{2,3}|[a-z]{5,8})$/i);
    text('script', /^[a-z]{4}$/i);
    text('region', /^(?:[a-z]{2}|[0-9]{3})$/i);
    text('variants', /^(?:[a-z0-9]{5,8}|[0-9][a-z0-9]{3})(?:-(?:[a-z0-9]{5,8}|[0-9][a-z0-9]{3}))*$/i);
    if (out.variants) {
      const parts = out.variants.toLowerCase().split('-');
      if (new Set(parts).size !== parts.length) throw new RangeError('Duplicate variant');
    }
    const type = /^[a-z0-9]{3,8}(?:-[a-z0-9]{3,8})*$/i;
    text('calendar', type);
    text('collation', type);
    text('firstDayOfWeek', /^(?:[0-7]|[a-z0-9]{3,8}(?:-[a-z0-9]{3,8})*)$/i);
    if (out.firstDayOfWeek?.length === 1)
      out.firstDayOfWeek = ['sun','mon','tue','wed','thu','fri','sat','sun'][out.firstDayOfWeek];
    text('hourCycle', /^h(?:11|12|23|24)$/);
    text('caseFirst', /^(?:upper|lower|false)$/);
    const numeric = options.numeric;
    if (numeric !== undefined) out.numeric = !!numeric;
    text('numberingSystem', type);
    return out;
  };
  class Locale {
    constructor(tag, options = undefined) {
      if (typeof tag !== 'string' && typeof tag !== 'function' && (tag === null || typeof tag !== 'object')) throw new TypeError('Invalid locale');
      const t = tag && tag[STATE]?.cls === 'Locale' ? tag[STATE].tag : str(tag);
      const opts = localeOptions(options);
      hide(this, STATE, { cls: 'Locale', ...ask({ cls: 'Locale', locales: [t], options: opts }) });
    }
    toString() { return stateOf(this, 'Locale').tag; }
    maximize() { return new Locale(stateOf(this, 'Locale').max); }
    minimize() { return new Locale(stateOf(this, 'Locale').min); }
  }
  $.proto(intlProto--, Locale.prototype, Locale);
  for (const k of ['baseName', 'calendar', 'caseFirst', 'collation', 'firstDayOfWeek', 'hourCycle', 'language', 'numberingSystem', 'numeric', 'region', 'script', 'variants']) {
    adds(Locale.prototype, { get [k]() {
      const v = stateOf(this, 'Locale')[k];
      return v === null ? undefined : v;
    } });
  }
  for (const k of ['getCalendars', 'getCollations', 'getHourCycles', 'getNumberingSystems', 'getTimeZones', 'getTextInfo', 'getWeekInfo']) {
    adds(Locale.prototype, { [k]() {
      const s = stateOf(this, 'Locale');
      if (s.lists[k] === undefined) s.lists[k] = ask({ cls: 'Locale', method: k, locales: [s.tag] });
      if (k === 'getTextInfo') return {direction:s.lists[k].direction};
      return s.lists[k] === null ? undefined : copy(s.lists[k]);
    } });
  }
  named(Locale.prototype, 'Intl.Locale');
  hide(Intl, 'Locale', Locale);
  adds(Intl, {
    getCanonicalLocales(l) { return locales(l); },
    supportedValuesOf(key) { return ask({ cls: 'Intl', method: 'supportedValuesOf', args: [str(key)] }); },
  });
  named(Intl, 'Intl');
  K.intlAsk = ask;
  K.intlZones = zones;
  K.intlSpeak = speak;
  expose('Intl', Intl);

  // Intrinsic prototypes are shared. Replacing localeCompare twice
  // would capture the previous frame's wrapper as the fast path.
  if (embedder) return;
  const replace = (o, methods) => { for (const k of Object.keys(methods)) hide(o, k, methods[k]); };
  const made = new Map();
  const same = (C, l, o) => {
    if (o !== undefined || (l !== undefined && typeof l !== 'string')) return new C(l, o);
    const key = JSON.stringify([C.name, l, speak()]);
    let f = made.get(key);
    if (!f) { f = new C(l); if (made.size > 100) made.clear(); made.set(key, f); }
    return f;
  };
  const numberOf = Number.prototype.valueOf, bigOf = BigInt.prototype.valueOf, timeOf = Date.prototype.getTime;
  replace(Number.prototype, { toLocaleString(l = undefined, o = undefined) { const n = numberOf.call(this); return same(NumberFormat, l, o).format(n); } });
  replace(BigInt.prototype, { toLocaleString(l = undefined, o = undefined) { const n = bigOf.call(this); return same(NumberFormat, l, o).format(n); } });
  const times = new Map();
  const local = (t, method, l, o) => {
    if (t !== t) return 'Invalid Date';
    const list = locales(l), options = dateOptions(o, method);
    const q = { cls: 'Date', method, locales: list.length ? list : [speak()], options, args: [t] }, key = JSON.stringify(q);
    let r = times.get(key);
    if (r === undefined) { r = ask(q); if (times.size > 2000) times.clear(); times.set(key, r); }
    return r;
  };
  replace(Date.prototype, {
    toLocaleString(l = undefined, o = undefined) { return local(timeOf.call(this), 'toLocaleString', l, o); },
    toLocaleDateString(l = undefined, o = undefined) { return local(timeOf.call(this), 'toLocaleDateString', l, o); },
    toLocaleTimeString(l = undefined, o = undefined) { return local(timeOf.call(this), 'toLocaleTimeString', l, o); },
  });
  const ascii = /^[\x00-\x7f]*$/;
  const {toUpperCase, toLowerCase, isWellFormed} = String.prototype;
  const mapCase = (self, requested, upper) => {
    if (self === null || self === undefined) throw new TypeError('Expected a string');
    const text = str(self), locale = locales(requested)[0] || speak();
    if (ascii.test(text) && !/^(?:az|tr)(?:-|$)/i.test(locale))
      return (upper ? toUpperCase : toLowerCase).call(text);
    const convert = s => ask({ cls:'Intl', method:upper ? 'upper' : 'lower', locales:[locale], args:[s] });
    if (isWellFormed.call(text)) return convert(text);
    // Keep unpaired UTF-16 code units out of the UTF-8 transport.
    let result = '', start = 0;
    for (let i = 0; i < text.length; i++) {
      const n = text.codePointAt(i);
      if (n > 0xffff) { i++; continue; }
      if (n < 0xd800 || n > 0xdfff) continue;
      if (start < i) result += convert(text.slice(start,i));
      result += text[i];
      start = i + 1;
    }
    return start < text.length ? result + convert(text.slice(start)) : result;
  };
  replace(String.prototype, {
    toLocaleLowerCase(l = undefined) { return mapCase(this,l,false); },
    toLocaleUpperCase(l = undefined) { return mapCase(this,l,true); },
  });
  const simple = String.prototype.localeCompare, PLAIN = /^[A-Za-z0-9 ]*$/;
  replace(String.prototype, { localeCompare(that, l = undefined, o = undefined) {
    if (this === null || this === undefined) throw new TypeError('String.prototype.localeCompare called on null or undefined');
    const a = str(this), b = str(that);
    if (l === undefined && o === undefined && PLAIN.test(a) && PLAIN.test(b)) return simple.call(a, b);
    return (o === undefined ? same(Collator, l, o) : new Collator(l, o)).compare(a, b);
  } });
})();
})();
