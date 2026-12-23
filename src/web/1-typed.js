// ------------------------------------------- array buffers and typed arrays
const toIndex = (v, what, cap = 2147483647) => { const n = v === undefined ? 0 : Math.trunc(+v) || 0; if (n < 0 || n > cap) throw new RangeError(`Invalid ${what}`); return n; };
const relative = (v, len, dflt) => { if (v === undefined) return dflt; v = Math.trunc(+v) || 0; return v < 0 ? Math.max(len + v, 0) : Math.min(v, len); };
// A buffer of one kind or the other.
const isBuffer = (v, shared) => $.bufferLength(v) >= 0 && (shared === undefined || $.bufferInfo(v, 1) === shared);
const bufferOf = (v, shared, what) => { if (v === null || typeof v !== 'object' || !isBuffer(v, shared)) throw new TypeError(`Method ${shared ? 'SharedArrayBuffer' : 'ArrayBuffer'}.prototype.${what} called on incompatible receiver`); return v; };
const living = (v, what) => { if ($.bufferInfo(v, 0)) throw new TypeError(`Cannot perform ${what} on a detached ArrayBuffer`); return v; };
// Derived constructors allocate their own result so a proxy new.target sees
// only the required prototype read. The default belongs to new.target's realm.
const intrinsicPrototype = (target, key) => {
  const p = target.prototype;
  return (typeof p === 'object' && p !== null) || typeof p === 'function' ? p : $.intrinsicPrototype(target, key);
};
const makeBuffer = (n, o, shared, proto, target) => {
  n = toIndex(n, 'array buffer length', 9007199254740991);
  let max = o !== null && typeof o === 'object' ? o.maxByteLength : undefined;
  if (max !== undefined) { max = toIndex(max, 'array buffer max length', 9007199254740991); if (n > max) throw new RangeError('Invalid array buffer max length'); }
  if (target) proto = intrinsicPrototype(target, shared ? -101 : -100);
  if (n > 2147483647 || max > 2147483647) throw new RangeError('Invalid array buffer length');
  const b = $.buffer(n, proto);
  if (max !== undefined || shared) $.bufferMark(b, max === undefined ? -1 : max, shared ? 2 : 0);
  return b;
};
// The buffer's bytes in a new one; the old one is left without.
const moveBuffer = (b, n, fixed, what) => {
  living(b, what);
  if ($.bufferInfo(b, 3)) throw new TypeError(`Cannot perform ${what}: the buffer cannot be detached`);
  const len = $.bufferLength(b), max = $.bufferInfo(b, 2);
  if (n === undefined || n === len) { const out = $.move(b, ArrayBuffer.prototype); if (fixed && max >= 0) $.bufferMark(out, -1, 0); return out; }
  const out = fixed || max < 0 ? $.buffer(n, ArrayBuffer.prototype) : makeBuffer(n, { maxByteLength: max }, false, ArrayBuffer.prototype);
  $.bytesCopy(b, 0, out, 0, Math.min(n, len));
  $.detach(b);
  return out;
};
$.transfer = b => moveBuffer(b, undefined, false, 'transfer');
$.detached = b => $.bufferInfo(b, 0);
class ArrayBuffer extends null {
  constructor(length, options) { return makeBuffer(length, options, false, undefined, new.target); }
  get byteLength() { return $.bufferLength(bufferOf(this, false, 'byteLength')); }
  get maxByteLength() { const m = $.bufferInfo(bufferOf(this, false, 'maxByteLength'), 2); return $.bufferInfo(this, 0) ? 0 : m < 0 ? $.bufferLength(this) : m; }
  get resizable() { return $.bufferInfo(bufferOf(this, false, 'resizable'), 2) >= 0; }
  get detached() { return $.bufferInfo(bufferOf(this, false, 'detached'), 0); }
  resize(n) {
    const max = $.bufferInfo(bufferOf(this, false, 'resize'), 2);
    if (max < 0) throw new TypeError('Method ArrayBuffer.prototype.resize called on incompatible receiver');
    n = toIndex(n, 'length');
    living(this, 'resize');
    if (n > max) throw new RangeError("ArrayBuffer.prototype.resize: Invalid length parameter");
    if ($.bufferInfo(this, 3)) return $.resizeMemory(this, n);
    $.bufferResize(this, n);
  }
  transfer(n = undefined) { bufferOf(this, false, 'transfer'); return moveBuffer(this, n === undefined ? undefined : toIndex(n, 'length'), false, 'ArrayBuffer.prototype.transfer'); }
  transferToFixedLength(n = undefined) { bufferOf(this, false, 'transferToFixedLength'); return moveBuffer(this, n === undefined ? undefined : toIndex(n, 'length'), true, 'ArrayBuffer.prototype.transferToFixedLength'); }
  slice(a, b) {
    living(bufferOf(this, false, 'slice'), 'ArrayBuffer.prototype.slice');
    const len = $.bufferLength(this), from = relative(a, len, 0), n = Math.max(relative(b, len, len) - from, 0), C = speciesOf(this, ArrayBuffer);
    const out = new C(n);
    bufferOf(out, false, 'slice');
    if (out === this) throw new TypeError('ArrayBuffer subclass returned this from species constructor');
    if ($.bufferLength(out) < n) throw new TypeError('Species constructor returned a too small ArrayBuffer');
    living(this, 'ArrayBuffer.prototype.slice');
    const now = $.bufferLength(this);
    if (from < now) $.bytesCopy(this, from, out, 0, Math.min(n, now - from));
    return out;
  }
  static isView(v) { return $.typedInfo(v, 0) >= 0 || isDataView(v); }
  static get [Symbol.species]() { return this; }
}
const speciesOf = (o, C) => { const c = o.constructor; if (c === undefined) return C; if (c === null || (typeof c !== 'object' && typeof c !== 'function')) throw new TypeError('object.constructor is not an object'); const s = c[Symbol.species]; return s === undefined || s === null ? C : s; };
const builtin = (C, name) => {
  for (const o of [C, C.prototype]) for (const k of Object.getOwnPropertyNames(o)) { const d = Object.getOwnPropertyDescriptor(o, k); if (d.enumerable && d.configurable) { d.enumerable = false; Object.defineProperty(o, k, d); } }
  Object.defineProperty(C.prototype, Symbol.toStringTag, { value: name, configurable: true });
  expose(name, C);
};
builtin(ArrayBuffer, 'ArrayBuffer');
Object.setPrototypeOf(ArrayBuffer.prototype, Object.prototype);
$.proto(-100, ArrayBuffer.prototype);
Object.defineProperty(ArrayBuffer, 'length', { value: 1, configurable: true });
class SharedArrayBuffer extends null {
  constructor(length, options) { return makeBuffer(length, options, true, undefined, new.target); }
  get byteLength() { return $.bufferLength(bufferOf(this, true, 'byteLength')); }
  get maxByteLength() { const m = $.bufferInfo(bufferOf(this, true, 'maxByteLength'), 2); return m < 0 ? $.bufferLength(this) : m; }
  get growable() { return $.bufferInfo(bufferOf(this, true, 'growable'), 2) >= 0; }
  grow(n) {
    const max = $.bufferInfo(bufferOf(this, true, 'grow'), 2);
    if (max < 0) throw new TypeError('Method SharedArrayBuffer.prototype.grow called on incompatible receiver');
    n = toIndex(n, 'length');
    if (n > max || n < $.bufferLength(this)) throw new RangeError('SharedArrayBuffer.prototype.grow: Invalid length parameter');
    if ($.bufferInfo(this, 3)) return $.resizeMemory(this, n);
    $.bufferResize(this, n);
  }
  slice(a, b) {
    bufferOf(this, true, 'slice');
    const len = $.bufferLength(this), from = relative(a, len, 0), n = Math.max(relative(b, len, len) - from, 0), C = speciesOf(this, SharedArrayBuffer), out = new C(n);
    bufferOf(out, true, 'slice');
    if (out === this) throw new TypeError('SharedArrayBuffer subclass returned this from species constructor');
    if ($.bufferLength(out) < n) throw new TypeError('Species constructor returned a too small SharedArrayBuffer');
    $.bytesCopy(this, from, out, 0, n);
    return out;
  }
  static get [Symbol.species]() { return this; }
}
builtin(SharedArrayBuffer, 'SharedArrayBuffer');
Object.setPrototypeOf(SharedArrayBuffer.prototype, Object.prototype);
$.proto(-101, SharedArrayBuffer.prototype);
Object.defineProperty(SharedArrayBuffer, 'length', { value: 1, configurable: true });

const info = t => { if ($.typedInfo(t, 0) < 0) throw new TypeError('this is not a typed array.'); return t; };
const usable = t => { if ($.typedInfo(info(t), 5)) throw new TypeError('Cannot perform the operation on a detached ArrayBuffer'); return t; };
const bigView = kind => kind === 9 || kind === 10;
const checkView = (out, kind, n) => {
  if ($.typedInfo(usable(out), 3) < n) throw new TypeError('Species constructor returned a too small typed array');
  if (bigView(kind) !== bigView($.typedInfo(out, 0))) throw new TypeError('Cannot mix BigInt and other types');
  return out;
};
const viewResult = (view, n) => {
  const kind = $.typedInfo(view, 0), own = MAKERS[kind], C = speciesOf(view, own);
  if (C === own) {
    const size = KINDS[kind][1];
    if (n * size > 2147483647) throw new RangeError('Invalid typed array length');
    return $.typed(kind, $.buffer(n * size, ArrayBuffer.prototype), 0, n, own.prototype);
  }
  return checkView(new C(n), kind, n);
};
const viewFromLength = (C, n) => {
  const out = new C(n);
  if ($.typedInfo(usable(out), 3) < n) throw new TypeError('Typed array result is too short');
  return out;
};
const listFrom = Array.from;
const viewInput = src => {
  const iter = src[Symbol.iterator];
  if (iter == null) return src;
  if (typeof iter !== 'function') throw new TypeError('Expected an iterator method');
  // Consume the iterable before converting any values to elements.
  return listFrom({[Symbol.iterator]() { return applyViewCallback(iter, src, []); }});
};
const intrinsicView = view => MAKERS[$.typedInfo(view, 0)];
const applyViewCallback = Reflect.apply;
const arraySort = Array.prototype.sort;
const numberOrder = (a, b) => {
  if (a < b) return -1;
  if (a > b) return 1;
  if (a === 0 && b === 0) return Object.is(a, b) ? 0 : Object.is(a, -0) ? -1 : 1;
  if (a !== a) return b !== b ? 0 : 1;
  return b !== b ? -1 : 0;
};
const sortView = (source, compare, copy) => {
  if (compare !== undefined && typeof compare !== 'function') throw new TypeError('The comparison function must be a function or undefined');
  const n = $.typedInfo(usable(source), 3);
  const out = copy ? new (intrinsicView(source))(n) : source;
  const items = [];
  for (let i = 0; i < n; i++) items[i] = source[i];
  arraySort.call(items, compare === undefined ? numberOrder : (a, b) => +compare(a, b));
  for (let i = 0; i < n; i++) out[i] = items[i];
  return out;
};
class TypedArray {
  constructor() { throw new TypeError('Abstract class TypedArray not directly constructable'); }
  get buffer() { return $.typedInfo(info(this), 1); }
  get byteOffset() { return $.typedInfo(info(this), 2); }
  get byteLength() { return $.typedInfo(info(this), 3) * KINDS[$.typedInfo(this, 0)][1]; }
  get length() { return $.typedInfo(info(this), 3); }
  get [Symbol.toStringTag]() { const k = $.typedInfo(this, 0); return k < 0 ? undefined : KINDS[k][0]; }
  at(index) {
    const n = $.typedInfo(usable(this), 3);
    const i = Math.trunc(+index) || 0;
    const k = i < 0 ? n + i : i;
    return k >= 0 && k < n ? this[k] : undefined;
  }
  set(src, at = 0) {
    info(this);
    at = Math.trunc(+at) || 0;
    if (at < 0) throw new RangeError('offset is out of bounds');
    const len = $.typedInfo(usable(this), 3), from = $.typedInfo(src, 0);
    if (from < 0) {
      if (src == null) throw new TypeError('Cannot convert undefined or null to object');
      const s = Object(src), n = Math.max(0, Math.trunc(+s.length) || 0);
      if (at + n > len) throw new RangeError('offset is out of bounds');
      if (!$.typedCopyFrom(this, s, at, n)) for (let i = 0; i < n; i++) this[at + i] = s[i];
      return;
    }
    // A view's public properties and iterator can be overridden. Read
    // both spans from their internal slots after converting the offset.
    const n = $.typedInfo(usable(src), 3), to = $.typedInfo(this, 0);
    if (at + n > len) throw new RangeError('offset is out of bounds');
    if (bigView(from) !== bigView(to)) throw new TypeError('Cannot mix BigInt and other types');
    const a = $.typedInfo(src, 1), b = $.typedInfo(this, 1), size = KINDS[from][1];
    const start = $.typedInfo(src, 2), dest = $.typedInfo(this, 2) + at * KINDS[to][1];
    if (from === to) {
      $.bytesCopy(a, start, b, dest, n * size);
      return;
    }
    if (a === b && start < dest + n * KINDS[to][1] && dest < start + n * size) {
      const copy = $.buffer(n * size, ArrayBuffer.prototype);
      $.bytesCopy(a, start, copy, 0, n * size);
      src = $.typed(from, copy, 0, n, MAKERS[from].prototype);
    }
    for (let i = 0; i < n; i++) this[at + i] = src[i];
  }
  copyWithin(target, start, end = undefined) {
    if ($.typedCopyWithin(this, target, start, end)) return this;
    const len = $.typedInfo(usable(this), 3);
    const to = relative(target, len, 0), from = relative(start, len, 0);
    const count = Math.min(relative(end, len, len) - from, len - to);
    // Index conversion can resize or detach the buffer. A zero-length
    // copy is already complete. Otherwise check both spans again.
    if (count > 0) {
      const now = $.typedInfo(usable(this), 3);
      const n = Math.min(count, now - to, now - from);
      if (n > 0) {
        const buf = $.typedInfo(this, 1), base = $.typedInfo(this, 2), size = KINDS[$.typedInfo(this, 0)][1];
        $.bytesCopy(buf, base + from * size, buf, base + to * size, n * size);
      }
    }
    return this;
  }
  subarray(a, b) {
    const kind = $.typedInfo(info(this), 0), len = $.typedInfo(this, 3);
    const buf = $.typedInfo(this, 1), base = $.typedInfo(this, 7);
    const from = relative(a, len, 0), offset = base + from * KINDS[kind][1];
    const tracking = b === undefined && $.typedInfo(this, 4);
    const n = Math.max(relative(b, len, len) - from, 0);
    const C = speciesOf(this, MAKERS[kind]);
    return checkView(tracking ? new C(buf, offset) : new C(buf, offset, n), kind, 0);
  }
  slice(a, b) {
    const len = $.typedInfo(usable(this), 3), kind = $.typedInfo(this, 0);
    const from = relative(a, len, 0), n = Math.max(relative(b, len, len) - from, 0);
    const own = MAKERS[kind], C = speciesOf(this, own), size = KINDS[kind][1];
    const out = C === own
      ? $.typed(kind, $.buffer(n * size, ArrayBuffer.prototype), 0, n, own.prototype)
      : checkView(new C(n), kind, n);
    if (!n) return out;
    // The species constructor may shrink the source or return a view
    // of the very same buffer. Slice reads and writes in forward order.
    const count = Math.min(n, $.typedInfo(usable(this), 3) - from);
    if (count <= 0) return out;
    if ($.typedInfo(out, 0) !== kind) {
      for (let i = 0; i < count; i++) out[i] = this[from + i];
    } else {
      const src = $.typedInfo(this, 1), start = $.typedInfo(this, 2) + from * size;
      const dest = $.typedInfo(out, 1), at = $.typedInfo(out, 2);
      $.bytesCopy(src, start, dest, at, count * size, true);
    }
    return out;
  }
  fill(v, a = undefined, b) {
    const len = $.typedInfo(usable(this),3), kind = $.typedInfo(this,0);
    if (kind === 9 || kind === 10) {
      if (typeof v === 'number') throw new TypeError('Expected a BigInt');
      v = G.BigInt(v);
    } else v = +v;
    const from = relative(a,len,0), end = relative(b,len,len);
    // Argument conversion can detach or resize the backing buffer.
    const count = Math.min(end,$.typedInfo(usable(this),3)) - from;
    if (count < 1) return this;
    this[from] = v;
    const size = KINDS[kind][1], buf = $.typedInfo(this,1), at = $.typedInfo(this,2) + from*size;
    // Convert once, then double the initialized byte range on each copy.
    for (let n = size; n < count*size; n *= 2) $.bytesCopy(buf,at,buf,at+n,Math.min(n,count*size-n));
    return this;
  }
  map(f, t = undefined) {
    const n = $.typedInfo(usable(this), 3);
    if (typeof f !== 'function') throw new TypeError('Callback is not a function');
    const out = viewResult(this, n);
    return applyViewCallback($.viewMap, this, [f, t, out, n]);
  }
  filter(f, t = undefined) {
    // Filter chooses the species only once the kept values are known.
    const kind = $.typedInfo(usable(this), 0), own = MAKERS[kind];
    const kept = applyViewCallback($.viewFilter, this, [f, t, own.prototype, ArrayBuffer.prototype]);
    const isView = $.typedInfo(kept, 0) >= 0;
    const n = isView ? $.typedInfo(kept, 3) : kept.length;
    const C = speciesOf(this, own);
    if (isView && C === own) return kept;
    const out = checkView(new C(n), kind, n);
    if (isView) {
      if ($.typedInfo(out, 0) === kind) $.bytesCopy($.typedInfo(kept, 1), 0, $.typedInfo(out, 1), $.typedInfo(out, 2), n * KINDS[kind][1]);
      else for (let i = 0; i < n; i++) out[i] = kept[i];
    } else if (!$.typedCopyFrom(out, kept, 0, n)) {
      for (let i = 0; i < n; i++) out[i] = kept[i];
    }
    return out;
  }
  sort(compare) { return sortView(this, compare, false); }
  toSorted(compare) { return sortView(this, compare, true); }
  toReversed() {
    const n = $.typedInfo(usable(this), 3), out = new (intrinsicView(this))(n);
    for (let i = 0; i < n; i++) out[i] = this[n - i - 1];
    return out;
  }
  with(i, v) {
    const n = $.typedInfo(usable(this), 3), kind = $.typedInfo(this, 0);
    i = Math.trunc(+i) || 0;
    if (i < 0) i += n;
    if (bigView(kind)) {
      const cell = new MAKERS[kind](1);
      cell[0] = v;
      v = cell[0];
    } else v = +v;
    if (i < 0 || i >= $.typedInfo(this, 3)) throw new RangeError('Invalid typed array index');
    const out = new MAKERS[kind](n);
    for (let k = 0; k < n; k++) out[k] = k === i ? v : this[k];
    return out;
  }
  toLocaleString(locales = undefined, options = undefined) {
    const n = $.typedInfo(usable(this), 3);
    let s = '';
    for (let i = 0; i < n; i++) {
      const v = this[i];
      if (i) s += ',';
      if (v !== undefined) s += str(v.toLocaleString(locales, options));
    }
    return s;
  }
  static from(src, f = undefined, t = undefined) {
    if (f !== undefined && typeof f !== 'function') throw new TypeError('Mapper is not a function');
    if (f === undefined) {
      // Resolve the intrinsic constructor without calling a mutable
      // Array method. A subclass must still run its own constructor.
      for (let k = 0; k < MAKERS.length; k++) {
        if (this !== MAKERS[k]) continue;
        const fast = $.typedNumbers(src, k, this.prototype, ArrayBuffer.prototype);
        if (fast) return fast;
        break;
      }
    }
    const input = viewInput(src);
    const n = Math.min(9007199254740991, Math.max(0, Math.trunc(+input.length) || 0));
    const out = viewFromLength(this, n);
    if (f !== undefined || !$.typedCopyFrom(out, input, 0, n))
      for (let i = 0; i < n; i++) out[i] = f === undefined ? input[i] : applyViewCallback(f, t, [input[i], i]);
    return out;
  }
  static of(...items) {
    const out = viewFromLength(this, items.length);
    for (let i = 0; i < items.length; i++) out[i] = items[i];
    return out;
  }
  static get [Symbol.species]() { return this; }
}
for (const n of Object.getOwnPropertyNames($.viewMethods)) hide(TypedArray.prototype, n, $.viewMethods[n]);
hide(TypedArray.prototype, 'toString', Array.prototype.toString);
hide(TypedArray.prototype, Symbol.iterator, TypedArray.prototype.values);
for (const k of Object.getOwnPropertyNames(TypedArray.prototype)) { const d = Object.getOwnPropertyDescriptor(TypedArray.prototype, k); if (d.enumerable) Object.defineProperty(TypedArray.prototype, k, { ...d, enumerable: false }); }

const KINDS = [['Uint8Array', 1], ['Int8Array', 1], ['Uint16Array', 2], ['Int16Array', 2], ['Uint32Array', 4], ['Int32Array', 4], ['Float32Array', 4], ['Float64Array', 8], ['Uint8ClampedArray', 1], ['BigInt64Array', 8], ['BigUint64Array', 8], ['Float16Array', 2]];
const setView = TypedArray.prototype.set;
const MAKERS = [];
KINDS.forEach(([name, size], kind) => {
  const C = class extends TypedArray {
    constructor(a, off, len) {
      const primitive = a === null || typeof a !== 'object' && typeof a !== 'function';
      const count = primitive ? toIndex(a, 'typed array length', 9007199254740991) : 0;
      const proto = intrinsicPrototype(new.target, -103 - kind);
      if (primitive) {
        if (count * size > 2147483647) throw new RangeError('Invalid typed array length');
        return $.typed(kind, $.buffer(count * size, ArrayBuffer.prototype), 0, count, proto);
      }
      if ($.bufferLength(a) >= 0) {
        off = toIndex(off, 'offset');
        if (off % size) throw new RangeError(`start offset of ${name} should be a multiple of ${size}`);
        if (len !== undefined) len = toIndex(len, 'typed array length');
        living(a, 'Construct');
        const total = $.bufferLength(a);
        if (len === undefined) {
          if (off > total) throw new RangeError(`Start offset ${off} is outside the bounds of the buffer`);
          if ($.bufferInfo(a, 2) >= 0) return $.typed(kind, a, off, -1, proto);
          if (total % size) throw new RangeError(`byte length of ${name} should be a multiple of ${size}`);
          len = (total - off) / size;
        } else if (off + len * size > total) throw new RangeError(`Invalid typed array length: ${len}`);
        return $.typed(kind, a, off, len, proto);
      }
      const packed = $.typedNumbers(a, kind, proto, ArrayBuffer.prototype);
      if (packed) return packed;
      const sourceKind = $.typedInfo(a, 0);
      const input = sourceKind >= 0 ? usable(a) : viewInput(a);
      const n = sourceKind >= 0 ? $.typedInfo(input, 3) : Math.max(0, Math.trunc(+input.length) || 0);
      if (n * size > 2147483647) throw new RangeError('Invalid typed array length');
      const out = $.typed(kind, $.buffer(n * size, ArrayBuffer.prototype), 0, n, proto);
      if (sourceKind >= 0) applyViewCallback(setView, out, [input]);
      else for (let i = 0; i < n; i++) out[i] = input[i];
      return out;
    }
  };
  Object.defineProperty(C, 'name', { value: name, configurable: true });
  for (const o of [C, C.prototype]) Object.defineProperty(o, 'BYTES_PER_ELEMENT', { value: size });
  expose(name, C);
  $.proto(-103 - kind, C.prototype);
  MAKERS[kind] = C;
});

const VIEW = $.symbol('view');
const isDataView = v => v !== null && typeof v === 'object' && v[VIEW] !== undefined;
const viewOf = v => { if (!isDataView(v)) throw new TypeError('Receiver is not a DataView'); return v[VIEW]; };
// How long a view is now; -1 when its place in the buffer is gone.
const viewLength = ([buffer, off, len]) => { if ($.bufferInfo(buffer, 0)) return -1; const total = $.bufferLength(buffer); return len < 0 ? (off > total ? -1 : total - off) : off + len > total ? -1 : len; };
class DataView extends null {
  constructor(buffer, byteOffset, byteLength) {
    let off = byteOffset, len = byteLength;
    if (buffer === null || typeof buffer !== 'object' || $.bufferLength(buffer) < 0) throw new TypeError('First argument to DataView constructor must be an ArrayBuffer');
    off = toIndex(off, 'DataView offset');
    living(buffer, 'DataView');
    let total = $.bufferLength(buffer);
    if (off > total) throw new RangeError(`Start offset ${off} is outside the bounds of the buffer`);
    const follows = len === undefined && $.bufferInfo(buffer, 2) >= 0;
    len = follows ? -1 : len === undefined ? total - off : toIndex(len, 'DataView length');
    if (off + len > total) throw new RangeError(`Invalid DataView length ${len}`);
    const proto = intrinsicPrototype(new.target, -102);
    living(buffer, 'DataView');
    if (off + Math.max(0, len) > $.bufferLength(buffer)) throw new RangeError('DataView exceeds its buffer');
    const out = Object.create(proto);
    hide(out, VIEW, [buffer, off, len]);
    return out;
  }
  get buffer() { return viewOf(this)[0]; }
  get byteOffset() { const v = viewOf(this); if (viewLength(v) < 0) throw new TypeError('Cannot perform DataView.prototype.byteOffset on a detached ArrayBuffer'); return v[1]; }
  get byteLength() { const n = viewLength(viewOf(this)); if (n < 0) throw new TypeError('Cannot perform DataView.prototype.byteLength on a detached ArrayBuffer'); return n; }
}
[['Uint8', 0, 1], ['Int8', 1, 1], ['Uint16', 2, 2], ['Int16', 3, 2], ['Uint32', 4, 4], ['Int32', 5, 4], ['Float32', 6, 4], ['Float64', 7, 8], ['BigInt64', 9, 8], ['BigUint64', 10, 8], ['Float16', 11, 2]].forEach(([n, kind, size]) => {
  const at = (v, i, n) => { const len = viewLength(v); if (len < 0) throw new TypeError('Cannot perform the operation on a detached ArrayBuffer'); if (i + size > len) throw new RangeError('Offset is outside the bounds of the DataView'); return v[1] + i; };
  const big = kind === 9 || kind === 10;
  hide(DataView.prototype, 'get' + n, { ['get' + n](byteOffset) { const v = viewOf(this), i = toIndex(byteOffset, 'DataView offset'), little = !!arguments[1]; return $.bytesGet(v[0], at(v, i), kind, little); } }['get' + n]);
  hide(DataView.prototype, 'set' + n, { ['set' + n](byteOffset, value) { const v = viewOf(this), i = toIndex(byteOffset, 'DataView offset'), x = big ? BigInt.asUintN(64, value) : +value, little = !!arguments[2]; $.bytesSet(v[0], at(v, i), kind, x, little); } }['set' + n]);
});
builtin(DataView, 'DataView');
Object.setPrototypeOf(DataView.prototype, Object.prototype);
$.proto(-102, DataView.prototype);
Object.defineProperty(DataView, 'length', { value: 1, configurable: true });

if (!embedder) {
  const half = new Float16Array(1);
  hide(G.Math, 'f16round', { f16round(x) { half[0] = x; return half[0]; } }.f16round);
}

// Bytes as strings of one unit per byte, and back.
const pack = b => (ArrayBuffer.isView(b) ? $.latin1(b.buffer, b.byteOffset, b.byteLength) : $.latin1(b, 0, $.bufferLength(b)));
const unpack = s => { const a = new Uint8Array(s.length); $.unlatin1(s, a.buffer); return a; };
if (K._prejit) K._prejit.push(toIndex, info,
  Object.getOwnPropertyDescriptor(TypedArray.prototype, 'buffer').get,
  Object.getOwnPropertyDescriptor(TypedArray.prototype, 'byteOffset').get,
  Object.getOwnPropertyDescriptor(TypedArray.prototype, 'byteLength').get);
