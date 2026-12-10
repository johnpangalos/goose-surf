// ------------------------------------------- array buffers and typed arrays
const toIndex = (v, what) => { const n = v === undefined ? 0 : Math.trunc(Number(v)) || 0; if (n < 0 || n > 2147483647) throw new RangeError(`Invalid ${what}`); return n; };
const relative = (v, len, dflt) => { if (v === undefined) return dflt; v = Math.trunc(Number(v)) || 0; return v < 0 ? Math.max(len + v, 0) : Math.min(v, len); };
class ArrayBuffer {
  constructor(n) { return $.buffer(toIndex(n, 'array buffer length'), new.target.prototype); }
  get byteLength() { return $.bufferLength(this); }
  get maxByteLength() { return this.byteLength; }
  get resizable() { return false; }
  get detached() { return false; }
  slice(a, b) {
    const len = this.byteLength, from = relative(a, len, 0), n = Math.max(relative(b, len, len) - from, 0);
    const out = new ArrayBuffer(n);
    $.bytesCopy(this, from, out, 0, n);
    return out;
  }
  static isView(v) { return $.typedInfo(v, 0) >= 0 || v instanceof DataView; }
  static get [Symbol.species]() { return this; }
}
tag(ArrayBuffer, 'ArrayBuffer');
class SharedArrayBuffer extends ArrayBuffer {}
tag(SharedArrayBuffer, 'SharedArrayBuffer');

const info = t => { if ($.typedInfo(t, 0) < 0) throw new TypeError('this is not a typed array.'); return t; };
class TypedArray {
  constructor() { throw new TypeError('Abstract class TypedArray not directly constructable'); }
  get buffer() { return $.typedInfo(info(this), 1); }
  get byteOffset() { return $.typedInfo(info(this), 2); }
  get byteLength() { return $.typedInfo(info(this), 3) * this.BYTES_PER_ELEMENT; }
  get length() { return $.typedInfo(info(this), 3); }
  get [Symbol.toStringTag]() { const k = $.typedInfo(this, 0); return k < 0 ? undefined : KINDS[k][0]; }
  set(src, at = 0) {
    info(this);
    at = toIndex(at, 'offset');
    const s = Object(src), n = s.length >>> 0;
    if (at + n > this.length) throw new RangeError('offset is out of bounds');
    if ($.typedInfo(s, 0) === $.typedInfo(this, 0)) { const z = this.BYTES_PER_ELEMENT; $.bytesCopy(s.buffer, s.byteOffset, this.buffer, this.byteOffset + at * z, n * z); return; }
    const from = $.typedInfo(s, 0) >= 0 && s.buffer === this.buffer ? Array.from(s) : s;
    for (let i = 0; i < n; i++) this[at + i] = from[i];
  }
  subarray(a, b) { const len = this.length, from = relative(a, len, 0), n = Math.max(relative(b, len, len) - from, 0); return new this.constructor(this.buffer, this.byteOffset + from * this.BYTES_PER_ELEMENT, n); }
  slice(a, b) {
    const len = this.length, from = relative(a, len, 0), n = Math.max(relative(b, len, len) - from, 0), out = new this.constructor(n);
    out.set(this.subarray(from, from + n));
    return out;
  }
  fill(v, a, b) { const len = this.length, from = relative(a, len, 0), to = relative(b, len, len); v = Number(v); for (let i = from; i < to; i++) this[i] = v; return this; }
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

const KINDS = [['Uint8Array', 1], ['Int8Array', 1], ['Uint16Array', 2], ['Int16Array', 2], ['Uint32Array', 4], ['Int32Array', 4], ['Float32Array', 4], ['Float64Array', 8], ['Uint8ClampedArray', 1], ['BigInt64Array', 8], ['BigUint64Array', 8]];
KINDS.forEach(([name, size], kind) => {
  const C = class extends TypedArray {
    constructor(a, off, len) {
      const proto = new.target.prototype;
      if (typeof a !== 'object' || a === null) { const n = toIndex(a, 'typed array length'); return $.typed(kind, $.buffer(n * size, ArrayBuffer.prototype), 0, n, proto); }
      const total = $.bufferLength(a);
      if (total >= 0) {
        off = toIndex(off, 'offset');
        if (off % size) throw new RangeError(`start offset of ${name} should be a multiple of ${size}`);
        if (len === undefined) { if (total % size) throw new RangeError(`byte length of ${name} should be a multiple of ${size}`); if (off > total) throw new RangeError(`Start offset ${off} is outside the bounds of the buffer`); len = (total - off) / size; }
        else { len = toIndex(len, 'typed array length'); if (off + len * size > total) throw new RangeError(`Invalid typed array length: ${len}`); }
        return $.typed(kind, a, off, len, proto);
      }
      const l = $.typedInfo(a, 0) < 0 && typeof a[Symbol.iterator] === 'function' && !Array.isArray(a) ? [...a] : a;
      const n = l.length >>> 0, out = $.typed(kind, $.buffer(n * size, ArrayBuffer.prototype), 0, n, proto);
      if (n) TypedArray.prototype.set.call(out, l);
      return out;
    }
  };
  Object.defineProperty(C, 'name', { value: name, configurable: true });
  for (const o of [C, C.prototype]) Object.defineProperty(o, 'BYTES_PER_ELEMENT', { value: size });
  expose(name, C);
});

class DataView {
  constructor(buffer, off, len) {
    const total = $.bufferLength(buffer);
    if (total < 0) throw new TypeError('First argument to DataView constructor must be an ArrayBuffer');
    off = toIndex(off, 'DataView offset');
    if (off > total) throw new RangeError(`Start offset ${off} is outside the bounds of the buffer`);
    len = len === undefined ? total - off : toIndex(len, 'DataView length');
    if (off + len > total) throw new RangeError(`Invalid DataView length ${len}`);
    hide(this, '_v', [buffer, off, len]);
  }
  get buffer() { return this._v[0]; }
  get byteOffset() { return this._v[1]; }
  get byteLength() { return this._v[2]; }
}
[['Uint8', 0, 1], ['Int8', 1, 1], ['Uint16', 2, 2], ['Int16', 3, 2], ['Uint32', 4, 4], ['Int32', 5, 4], ['Float32', 6, 4], ['Float64', 7, 8], ['BigInt64', 9, 8], ['BigUint64', 10, 8]].forEach(([n, kind, size]) => {
  const at = (v, i) => { i = toIndex(i, 'DataView offset'); if (i + size > v._v[2]) throw new RangeError('Offset is outside the bounds of the DataView'); return v._v[1] + i; };
  hide(DataView.prototype, 'get' + n, function (i, little) { return $.bytesGet(this._v[0], at(this, i), kind, !!little); });
  hide(DataView.prototype, 'set' + n, function (i, x, little) { $.bytesSet(this._v[0], at(this, i), kind, x, !!little); });
});
tag(DataView, 'DataView');

// Bytes as strings of one unit per byte, and back.
const pack = b => (ArrayBuffer.isView(b) ? $.latin1(b.buffer, b.byteOffset, b.byteLength) : $.latin1(b, 0, b.byteLength));
const unpack = s => { const a = new Uint8Array(s.length); $.unlatin1(s, a.buffer); return a; };
