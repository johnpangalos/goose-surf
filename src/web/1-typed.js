// ------------------------------------------- array buffers and typed arrays
const toIndex = (v, what) => { const n = v === undefined ? 0 : Math.trunc(Number(v)) || 0; if (n < 0 || n > 2147483647) throw new RangeError(`Invalid ${what}`); return n; };
const relative = (v, len, dflt) => { if (v === undefined) return dflt; v = Math.trunc(Number(v)) || 0; return v < 0 ? Math.max(len + v, 0) : Math.min(v, len); };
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
  n = toIndex(n, 'array buffer length');
  let max = o !== null && typeof o === 'object' ? o.maxByteLength : undefined;
  if (max !== undefined) { max = toIndex(max, 'array buffer max length'); if (n > max) throw new RangeError('Invalid array buffer max length'); }
  if (target) proto = intrinsicPrototype(target, shared ? -101 : -100);
  const b = $.buffer(max === undefined ? n : max, proto);
  if (max !== undefined || shared) $.bufferMark(b, max === undefined ? -1 : max, shared ? 2 : 0);
  if (max !== undefined && max !== n) $.bufferResize(b, n);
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
  transfer(n) { bufferOf(this, false, 'transfer'); return moveBuffer(this, n === undefined ? undefined : toIndex(n, 'length'), false, 'ArrayBuffer.prototype.transfer'); }
  transferToFixedLength(n) { bufferOf(this, false, 'transferToFixedLength'); return moveBuffer(this, n === undefined ? undefined : toIndex(n, 'length'), true, 'ArrayBuffer.prototype.transferToFixedLength'); }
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
class TypedArray {
  constructor() { throw new TypeError('Abstract class TypedArray not directly constructable'); }
  get buffer() { return $.typedInfo(info(this), 1); }
  get byteOffset() { return $.typedInfo(info(this), 2); }
  get byteLength() { return $.typedInfo(info(this), 3) * this.BYTES_PER_ELEMENT; }
  get length() { return $.typedInfo(info(this), 3); }
  get [Symbol.toStringTag]() { const k = $.typedInfo(this, 0); return k < 0 ? undefined : KINDS[k][0]; }
  set(src, at = 0) {
    info(this);
    at = Math.trunc(Number(at)) || 0;
    if (at < 0) throw new RangeError('offset is out of bounds');
    usable(this);
    const s = Object(src), n = s.length >>> 0;
    if (at + n > this.length) throw new RangeError('offset is out of bounds');
    if ($.typedInfo(s, 0) === $.typedInfo(this, 0)) { const z = this.BYTES_PER_ELEMENT; $.bytesCopy(s.buffer, s.byteOffset, this.buffer, this.byteOffset + at * z, n * z); return; }
    const from = $.typedInfo(s, 0) >= 0 && s.buffer === this.buffer ? Array.from(s) : s;
    for (let i = 0; i < n; i++) this[at + i] = from[i];
  }
  subarray(a, b) { const len = this.length, from = relative(a, len, 0), n = Math.max(relative(b, len, len) - from, 0); return new (speciesOf(this, G[KINDS[$.typedInfo(this, 0)][0]]))(this.buffer, this.byteOffset + from * this.BYTES_PER_ELEMENT, b === undefined && $.typedInfo(this, 4) ? undefined : n); }
  slice(a, b) {
    usable(this);
    const kind = $.typedInfo(this, 0), own = MAKERS[kind], c = this.constructor, len = $.typedInfo(this, 3), from = relative(a, len, 0), n = Math.max(relative(b, len, len) - from, 0);
    if (c === own && c[Symbol.species] === c) {
      if ($.typedInfo(this, 3) !== len) { usable(this); }
      const z = KINDS[kind][1], m = $.typedInfo(this, 3), buffer = $.buffer(n * z, ArrayBuffer.prototype);
      $.bytesCopy($.typedInfo(this, 1), $.typedInfo(this, 2) + from * z, buffer, 0, Math.max(0, Math.min(n, m - from)) * z);
      return $.typed(kind, buffer, 0, n, own.prototype);
    }
    const out = new (speciesOf(this, own))(n);
    if (n) out.set(this.subarray(from, from + n));
    return out;
  }
  fill(v, a, b) {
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
  map(f, t) { const n = this.length, out = new this.constructor(n); for (let i = 0; i < n; i++) out[i] = f.call(t, this[i], i, this); return out; }
  filter(f, t) { const out = []; for (let i = 0; i < this.length; i++) { const v = this[i]; if (f.call(t, v, i, this)) out.push(v); } return new this.constructor(out); }
  sort(f) {
    if (f !== undefined && typeof f !== 'function') throw new TypeError('The comparison function must be either a function or undefined');
    const l = Array.from(this).sort(f || ((a, b) => (a < b ? -1 : a > b ? 1 : a === 0 && b === 0 ? (Object.is(a, b) ? 0 : Object.is(a, -0) ? -1 : 1) : a !== a ? (b !== b ? 0 : 1) : b !== b ? -1 : 0)));
    for (let i = 0; i < l.length; i++) this[i] = l[i];
    return this;
  }
  toSorted(f) { return new this.constructor(this).sort(f); }
  toReversed() { return new this.constructor(this).reverse(); }
  with(i, v) { const n = this.length; i = Math.trunc(i) || 0; if (i < 0) i += n; if (i < 0 || i >= n) throw new RangeError('Invalid typed array index'); const out = new this.constructor(this); out[i] = v; return out; }
  static from(src, f, t) { const l = Array.from(src, f, t); return new this(l); }
  static of(...l) { return new this(l); }
  static get [Symbol.species]() { return this; }
}
for (const n of ['at', 'copyWithin', 'entries', 'every', 'find', 'findIndex', 'findLast', 'findLastIndex', 'forEach', 'includes', 'indexOf', 'join', 'keys', 'lastIndexOf', 'reduce', 'reduceRight', 'reverse', 'some', 'toLocaleString', 'toString', 'values']) hide(TypedArray.prototype, n, Array.prototype[n]);
hide(TypedArray.prototype, Symbol.iterator, Array.prototype.values);
for (const k of Object.getOwnPropertyNames(TypedArray.prototype)) { const d = Object.getOwnPropertyDescriptor(TypedArray.prototype, k); if (d.enumerable) Object.defineProperty(TypedArray.prototype, k, { ...d, enumerable: false }); }

const KINDS = [['Uint8Array', 1], ['Int8Array', 1], ['Uint16Array', 2], ['Int16Array', 2], ['Uint32Array', 4], ['Int32Array', 4], ['Float32Array', 4], ['Float64Array', 8], ['Uint8ClampedArray', 1], ['BigInt64Array', 8], ['BigUint64Array', 8], ['Float16Array', 2]];
const MAKERS = [];
KINDS.forEach(([name, size], kind) => {
  const C = class extends TypedArray {
    constructor(a, off, len) {
      const proto = intrinsicPrototype(new.target, -103 - kind);
      if (typeof a !== 'object' || a === null) { const n = toIndex(a, 'typed array length'); return $.typed(kind, $.buffer(n * size, ArrayBuffer.prototype), 0, n, proto); }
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
      if ($.typedInfo(a, 0) >= 0) usable(a);
      const l = $.typedInfo(a, 0) < 0 && typeof a[Symbol.iterator] === 'function' && !Array.isArray(a) ? [...a] : a;
      const n = l.length >>> 0, out = $.typed(kind, $.buffer(n * size, ArrayBuffer.prototype), 0, n, proto);
      if (n) TypedArray.prototype.set.call(out, l);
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
  hide(DataView.prototype, 'set' + n, { ['set' + n](byteOffset, value) { const v = viewOf(this), i = toIndex(byteOffset, 'DataView offset'), x = big ? value : Number(value), little = !!arguments[2]; $.bytesSet(v[0], at(v, i), kind, x, little); } }['set' + n]);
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
