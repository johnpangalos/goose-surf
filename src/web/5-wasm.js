// -------------------------------------------------------- WebAssembly
// Modules are read and run by the engine (es_wasm.goose, es_wasm_run.goose),
// which knows everything by number; here are the objects for it.
const WASM = $.symbol('wasm');
const WebAssembly = {};
Object.defineProperty(WebAssembly, Symbol.toStringTag, { value: 'WebAssembly', configurable: true });
expose('WebAssembly', WebAssembly);
const wasmError = name => {
  const C = class extends G.Error {
    constructor(message, options) { super(message, options); if (new.target === undefined) throw new TypeError(); }
  };
  Object.defineProperty(C, 'name', { value: name, configurable: true });
  Object.defineProperty(C, 'length', { value: 1, configurable: true });
  // Keep the callable constructor in the shared prelude. Each realm
  // still gets its own function, prototype and subclass constructor.
  const E = function(message) { return Reflect.construct(C, arguments, new.target || E); };
  Object.defineProperty(E, 'name', { value: name, configurable: true });
  E.prototype = C.prototype;
  Object.defineProperty(E, 'prototype', { writable: false });
  hide(C.prototype, 'constructor', E);
  hide(C.prototype, 'name', name);
  hide(C.prototype, 'message', '');
  Object.setPrototypeOf(E, G.Error);
  hide(WebAssembly, name, E);
  return E;
};
const CompileError = wasmError('CompileError'), LinkError = wasmError('LinkError'), RuntimeError = wasmError('RuntimeError');
const wasmClass = (C, name) => {
  members(C.prototype);
  Object.defineProperty(C.prototype, Symbol.toStringTag, { value: 'WebAssembly.' + name, configurable: true });
  Object.defineProperty(C, 'prototype', { writable: false });
  hide(WebAssembly, name, C);
};
const wasmIs = (v, kind) => v !== null && (typeof v === 'object' || typeof v === 'function') && hasOwn(v, WASM) && v[WASM].kind === kind;
const wasmOf = (v, kind) => { if (!wasmIs(v, kind)) throw new TypeError(`WebAssembly: Argument 0 must be a WebAssembly.${kind}`); return v[WASM]; };
const wasmThis = (v, kind, what) => { if (!wasmIs(v, kind)) throw new TypeError(`WebAssembly.${kind}.${what}: Receiver is not a WebAssembly.${kind}`); return v[WASM].id; };
// The objects there are for tables, memories, globals and tags, by number.
const THINGS = { Table: new Map(), Global: new Map(), Tag: new Map() };
const wasmMark = (o, kind, id) => { hide(o, WASM, { kind, id }); THINGS[kind].set(id, o); return o; };
const wasmThing = (kind, id) => {
  if (kind === 'Memory') {
    const memory = Object.create(wasmClasses.Memory.prototype);
    hide(memory, WASM, { kind, id });
    return $.wasmInfo(2, id, 4, memory);
  }
  return THINGS[kind].get(id) || wasmMark(Object.create(wasmClasses[kind].prototype), kind, id);
};

const bufferSource = (v, what) => {
  if (G.ArrayBuffer.isView(v)) return [v.buffer, v.byteOffset, v.byteLength];
  if (v !== null && typeof v === 'object' && isBuffer(v)) return [v, 0, $.bufferLength(v)];
  throw new TypeError(`${what}: Argument 0 must be a buffer source`);
};
const wasmModule = (l, what) => {
  const m = l[2] === 0 ? 'BufferSource argument is empty' : $.wasmModule(...l);
  if (typeof m === 'string') throw new CompileError(`${what}: ${m}`);
  return m;
};
const makeModule = id => { const o = Object.create(Module.prototype); hide(o, WASM, { kind: 'Module', id }); return o; };
// A module elsewhere is made again from its bytes.
CLONES.WasmModule = [v => pack($.wasmBytes($.wasmInfo(6, v[WASM].id, 0), $.wasmInfo(6, v[WASM].id, 1), G.ArrayBuffer.prototype)), s => { const a = unpack(s); return makeModule($.wasmModule(a.buffer, 0, a.length)); }];
const KIND_NAMES = ['function', 'table', 'memory', 'global', 'tag'];
const AbstractModuleSource = class AbstractModuleSource { constructor() { throw new TypeError('Illegal constructor'); } };
Object.defineProperty(AbstractModuleSource.prototype, Symbol.toStringTag, { get: { toStringTag() { return wasmIs(this, 'Module') ? 'WebAssembly.Module' : undefined; } }.toStringTag, configurable: true });
const Module = class Module extends AbstractModuleSource {
  constructor(bytes) {
    const l = bufferSource(bytes, 'WebAssembly.Module()');
    const o = Object.create(new.target.prototype);
    hide(o, WASM, { kind: 'Module', id: wasmModule(l, 'WebAssembly.Module()') });
    return o;
  }
  static exports(module) { const l = $.wasmNames(wasmOf(module, 'Module').id, 1), out = []; for (let i = 0; i < l.length; i += 3) out.push({ name: l[i], kind: KIND_NAMES[l[i + 1]] }); return out; }
  static imports(module) { const l = $.wasmNames(wasmOf(module, 'Module').id, 0), out = []; for (let i = 0; i < l.length; i += 4) out.push({ module: l[i], name: l[i + 1], kind: KIND_NAMES[l[i + 2]] }); return out; }
  static customSections(module, sectionName) {
    const id = wasmOf(module, 'Module').id;
    if (arguments.length < 2 || sectionName === undefined) throw new TypeError('WebAssembly.Module.customSections(): Argument 1 is required');
    const l = $.wasmNames(id, 2), name = str(sectionName), out = [];
    for (let i = 0; i < l.length; i += 3) if (l[i] === name) out.push($.wasmBytes(l[i + 1], l[i + 2], G.ArrayBuffer.prototype));
    return out;
  }
};
for (const k of ['exports', 'imports', 'customSections']) Object.defineProperty(Module, k, { enumerable: true });
members(Module.prototype);
hide(WebAssembly, 'Module', Module);
Object.defineProperty(Module.prototype, Symbol.toStringTag, { value: 'WebAssembly.Module', configurable: true });
Object.defineProperty(Module, 'prototype', { writable: false });

const wasmImports = (module, given) => {
  const l = $.wasmNames(module, 0), out = [];
  if (given !== undefined && (given === null || (typeof given !== 'object' && typeof given !== 'function'))) throw new TypeError('WebAssembly.Instance(): Argument 1 must be an object');
  if (l.length && given === undefined) throw new TypeError('WebAssembly.Instance(): Imports argument must be present and must be an object');
  for (let i = 0; i < l.length; i += 4) {
    const what = () => `WebAssembly.Instance(): Import #${i / 4} "${l[i]}" "${l[i + 1]}"`;
    const o = given[l[i]];
    if (o === null || (typeof o !== 'object' && typeof o !== 'function')) throw new TypeError(`WebAssembly.Instance(): Import #${i / 4} "${l[i]}": module is not an object or function`);
    const v = o[l[i + 1]], x = l[i + 3];
    const no = why => { throw new LinkError(`${what()}: ${why}`); };
    switch (l[i + 2]) {
      case 0: {
        if (typeof v !== 'function') no('function import requires a callable');
        const f = $.wasmFuncOf(v);
        out.push([f >= 0 ? f : $.wasmFunc(v, $.wasmInfo(5, x, 0)), what, v]);
        break;
      }
      case 3: {
        if (wasmIs(v, 'Global')) { out.push([v[WASM].id, what, v]); break; }
        const t = $.wasmInfo(5, x, 1);
        if ($.wasmInfo(5, x, 2)) no('imported mutable global must be a WebAssembly.Global object');
        if (t === 2 ? typeof v !== 'bigint' : t < 5 ? typeof v !== 'number' : t === 5) no(`global import must be a ${t === 2 ? 'BigInt' : 'number'}, valid Wasm reference, or WebAssembly.Global object`);
        let id;
        try { id = $.wasmGlobal(t, false, v); } catch (e) { no('imported global does not match the expected type'); }
        out.push([id, what]);
        break;
      }
      default: {
        const kind = ['', 'Table', 'Memory', '', 'Tag'][l[i + 2]];
        if (!wasmIs(v, kind)) no(`${lc(kind)} import must be a WebAssembly.${kind} object`);
        out.push([v[WASM].id, what, v]);
      }
    }
  }
  return out;
};
const wasmExports = (module, inst) => {
  const l = $.wasmNames(module, 1), out = Object.create(null);
  for (let i = 0; i < l.length; i += 3) {
    const id = $.wasmThing(inst, l[i + 1], l[i + 2]);
    out[l[i]] = l[i + 1] === 0 ? $.wasmFuncObject(id) : wasmThing(['', 'Table', 'Memory', 'Global', 'Tag'][l[i + 1]], id);
  }
  return Object.freeze(out);
};
const wasmLinkInstance = (module, l, o) => {
  const inst = $.wasmInstance(module, o);
  l.forEach(([id, what], i) => { if (!$.wasmLink(inst, i, id)) throw new LinkError(`${what()}: imported thing does not match the expected type`); });
  // what is exported is there before the start function runs
  $.wasmStart(inst);
  // A reachable export keeps its defining instance alive. Follow the
  // imported wrappers too, including a function from another instance.
  const imports = l.length ? [] : null;
  for (let i = 0; i < l.length; ++i) imports[i] = l[i][2];
  hide(o, WASM, { kind: 'Instance', id: inst, imports, exports: wasmExports(module, inst) });
  return o;
};
const wasmInstance = (module, given, o) => wasmLinkInstance(module, wasmImports(module, given), o);
const Instance = class Instance {
  constructor(module, importObject) { return wasmInstance(wasmOf(module, 'Module').id, importObject, Object.create(new.target.prototype)); }
  get exports() { wasmThis(this, 'Instance', 'exports'); return this[WASM].exports; }
};
Object.defineProperty(Instance, 'length', { value: 1, configurable: true });
wasmClass(Instance, 'Instance');

// ---- descriptors
const descriptor = (d, what) => { if (d === null || (typeof d !== 'object' && typeof d !== 'function')) throw new TypeError(`${what}: Argument 0 must be a descriptor`); return d; };
// A number of pages or elements, or where one is.
const toAddress = (v, big, what) => {
  if (big) {
    v = G.BigInt(typeof v === 'number' ? fail0(what) : v);
    if (v < 0n || v > 18446744073709551615n) throw new TypeError(`${what} must be in the unsigned 64-bit range`);
    return Number(v);
  }
  if (typeof v === 'bigint' || typeof v === 'symbol') throw new TypeError(`${what} must be convertible to a valid number`);
  v = Number(v);
  if (!Number.isFinite(v)) throw new TypeError(`${what} must be convertible to a valid number`);
  v = Math.trunc(v);
  if (v < 0 || v > 4294967295) throw new TypeError(`${what} must be in the unsigned long range`);
  return v;
};
const fail0 = what => { throw new TypeError(`${what} must be a BigInt`); };
const addressType = (v, what) => { if (v === undefined) return false; v = str(v); if (v !== 'i32' && v !== 'i64') throw new TypeError(`${what}: Address type must be "i32" or "i64"`); return v === 'i64'; };
const VALUE_TYPES = { i32: 1, i64: 2, f32: 3, f64: 4, v128: 5, anyfunc: 17, funcref: 17, externref: 21, anyref: 25, eqref: 27, i31ref: 29, structref: 31, arrayref: 33, nullref: 35, nullfuncref: 19, nullexternref: 23, exnref: 37, nullexnref: 39 };
const VALUE_TYPE_NAMES = { 1: 'i32', 2: 'i64', 3: 'f32', 4: 'f64', 5: 'v128', 17: 'funcref', 19: 'nullfuncref', 21: 'externref', 23: 'nullexternref', 25: 'anyref', 27: 'eqref', 29: 'i31ref', 31: 'structref', 33: 'arrayref', 35: 'nullref', 37: 'exnref', 39: 'nullexnref' };
const valueType = (v, what) => { v = str(v); if (!hasOwn(VALUE_TYPES, v)) throw new TypeError(`${what}: Invalid value type "${v}"`); return VALUE_TYPES[v]; };
const givenBack = (n, big) => (big ? G.BigInt(n) : n);

const Memory = class Memory {
  constructor(descriptor_) {
    const what = 'WebAssembly.Memory()', d = descriptor(descriptor_, what);
    const address = addressType(d.address, what);
    let initial = d.initial;
    const hasInit = initial !== undefined;
    if (hasInit) initial = toAddress(initial, address, `${what}: Property 'initial'`);
    const m = d.maximum, maximum = m === undefined ? -1 : toAddress(m, address, `${what}: Property 'maximum'`);
    const min = d.minimum;
    if (hasInit && min !== undefined) throw new TypeError(`${what}: Cannot specify both 'initial' and 'minimum'`);
    if (!hasInit) {
      if (min === undefined) throw new TypeError(`${what}: Property 'initial' is required`);
      initial = toAddress(min, address, `${what}: Property 'minimum'`);
    }
    const shared = !!d.shared;
    const most = address ? 281474976710656 : 65536;
    if (initial > most || maximum > most) throw new (address ? RangeError : TypeError)(`${what}: Property value is above the upper bound`);
    if (maximum >= 0 && maximum < initial) throw new RangeError(`${what}: Property 'maximum': value ${maximum} is below the lower bound ${initial}`);
    if (shared && maximum < 0) throw new TypeError(`${what}: If shared is true, maximum property should be specified.`);
    if (initial > 32768) throw new RangeError(`${what}: could not allocate memory`);
    const memory = Object.create(new.target.prototype);
    const id = $.wasmMemory(initial, maximum, address, shared, memory);
    hide(memory, WASM, {kind:'Memory',id});
    return memory;
  }
  get buffer() { return wasmBuffer(wasmThis(this, 'Memory', 'buffer')); }
  grow(delta) {
    const id = wasmThis(this, 'Memory', 'grow()'), big = $.wasmInfo(2, id, 2);
    const was = $.wasmMemoryGrow(id, toAddress(delta, big, 'WebAssembly.Memory.grow(): Argument 0'));
    if (was < 0) throw new RangeError('WebAssembly.Memory.grow(): Maximum memory size exceeded');
    if (!$.wasmInfo(2, id, 3)) wasmBuffer(id);
    return givenBack(was, big);
  }
  type() {
    const id = wasmThis(this, 'Memory', 'type()'), big = $.wasmInfo(2, id, 2), max = $.wasmInfo(2, id, 1);
    const out = { minimum: givenBack($.wasmInfo(2, id, 0) / 65536, big), shared: !!$.wasmInfo(2, id, 3) };
    if (max >= 0) out.maximum = givenBack(max, big);
    return out;
  }
  toFixedLengthBuffer() { return wasmBuffer(wasmThis(this, 'Memory', 'toFixedLengthBuffer()'), -1); }
  toResizableBuffer() {
    const id = wasmThis(this, 'Memory', 'toResizableBuffer()'), most = $.wasmInfo(2, id, 1);
    if (most < 0) throw new TypeError('WebAssembly.Memory.toResizableBuffer(): Memory must have a maximum');
    return wasmBuffer(id, Math.min(most, 65536) * 65536);
  }
};
const MEMORY_ID = $.symbol('memory id');
const wasmBuffer = (id, most) => {
  const shared = $.wasmInfo(2, id, 3), b = $.wasmBuffer(id, (shared ? G.SharedArrayBuffer : G.ArrayBuffer).prototype, most);
  if (!hasOwn(b,MEMORY_ID)) hide(b,MEMORY_ID,id);
  if (shared && !Object.isFrozen(b)) Object.freeze(b);
  return b;
};
// A buffer that follows a memory is resized by growing the memory.
$.resizeMemory = (b, n) => {
  const id = b[MEMORY_ID];
  if (id !== undefined && wasmBuffer(id) === b) {
    const now = $.bufferLength(b);
    if (n < now || n % 65536 || $.wasmMemoryGrow(id, (n - now) / 65536) < 0) throw new RangeError('ArrayBuffer.prototype.resize: Invalid length parameter');
  }
};
wasmClass(Memory, 'Memory');

const Table = class Table {
  constructor(descriptor_, value) {
    const what = 'WebAssembly.Table()', d = descriptor(descriptor_, what);
    const address = addressType(d.address, what);
    const el = d.element;
    if (el === undefined) throw new TypeError(`${what}: Property 'element' is required`);
    const type = valueType(el, `${what}: Descriptor property 'element'`);
    if (type < 16) throw new TypeError(`${what}: Descriptor property 'element' must be a WebAssembly reference type`);
    let initial = d.initial;
    const hasInit = initial !== undefined;
    if (hasInit) initial = toAddress(initial, address, `${what}: Property 'initial'`);
    const m = d.maximum, maximum = m === undefined ? -1 : toAddress(m, address, `${what}: Property 'maximum'`);
    const min = d.minimum;
    if (hasInit && min !== undefined) throw new TypeError(`${what}: Cannot specify both 'initial' and 'minimum'`);
    if (!hasInit) {
      if (min === undefined) throw new TypeError(`${what}: Property 'initial' is required`);
      initial = toAddress(min, address, `${what}: Property 'minimum'`);
    }
    if (maximum >= 0 && maximum < initial) throw new RangeError(`${what}: Property 'maximum': value ${maximum} is below the lower bound ${initial}`);
    if (initial > 10000000) throw new RangeError(`${what}: Property 'initial': value ${initial} is above the upper bound 10000000`);
    const v = arguments.length < 2 || (value === undefined && type !== 21) ? (type === 21 ? undefined : null) : value;
    return wasmMark(Object.create(new.target.prototype), 'Table', $.wasmTable(type, initial, maximum, address, v));
  }
  get length() { const id = wasmThis(this, 'Table', 'length'); return givenBack($.wasmInfo(1, id, 0), $.wasmInfo(1, id, 2)); }
  type() {
    const id = wasmThis(this, 'Table', 'type()'), big = $.wasmInfo(1, id, 2), max = $.wasmInfo(1, id, 1);
    const out = { element: VALUE_TYPE_NAMES[$.wasmInfo(1, id, 3)] || 'funcref', minimum: givenBack($.wasmInfo(1, id, 0), big) };
    if (max >= 0) out.maximum = givenBack(max, big);
    return out;
  }
  grow(delta, value) {
    const id = wasmThis(this, 'Table', 'grow()'), big = $.wasmInfo(1, id, 2), type = $.wasmInfo(1, id, 3);
    const n = toAddress(delta, big, 'WebAssembly.Table.grow(): Argument 0');
    const was = $.wasmTableDo(id, 2, n, arguments.length < 2 || (value === undefined && type !== 21) ? (type === 21 ? undefined : null) : value);
    if (was < 0) throw new RangeError('WebAssembly.Table.grow(): failed to grow table by ' + n);
    return givenBack(was, big);
  }
  get(index) {
    const id = wasmThis(this, 'Table', 'get()'), i = toAddress(index, $.wasmInfo(1, id, 2), 'WebAssembly.Table.get(): Argument 0');
    if (i >= $.wasmInfo(1, id, 0)) throw new RangeError(`WebAssembly.Table.get(): invalid address ${i} in table`);
    return $.wasmTableDo(id, 0, i);
  }
  set(index, value) {
    const id = wasmThis(this, 'Table', 'set()'), i = toAddress(index, $.wasmInfo(1, id, 2), 'WebAssembly.Table.set(): Argument 0'), type = $.wasmInfo(1, id, 3);
    if (i >= $.wasmInfo(1, id, 0)) throw new RangeError(`WebAssembly.Table.set(): invalid address ${i} in table`);
    $.wasmTableDo(id, 1, i, arguments.length < 2 ? (type === 21 ? undefined : null) : value);
  }
};
for (const k of ['grow', 'set']) Object.defineProperty(Table.prototype[k], 'length', { value: 1, configurable: true });
Object.defineProperty(Table, 'length', { value: 1, configurable: true });
wasmClass(Table, 'Table');

const Global = class Global {
  constructor(descriptor_, v) {
    const what = 'WebAssembly.Global()', d = descriptor(descriptor_, what);
    const mutable = !!d.mutable, value = d.value;
    if (value === undefined) throw new TypeError(`${what}: Property 'value' is required`);
    const type = valueType(value, `${what}: Descriptor property 'value'`);
    if (type === 5 || type === 37) throw new TypeError(`${what}: values of this type cannot be made by scripts`);
    if (v === undefined && type !== 21) v = type === 2 ? 0n : type < 16 ? 0 : null;
    return wasmMark(Object.create(new.target.prototype), 'Global', $.wasmGlobal(type, mutable, v));
  }
  get value() { return $.wasmGlobalGet(wasmThis(this, 'Global', 'value')); }
  set value(v) {
    const id = wasmThis(this, 'Global', 'value');
    if (!$.wasmInfo(3, id, 0)) throw new TypeError("set WebAssembly.Global.value: Can't set the value of an immutable global.");
    $.wasmGlobalSet(id, v);
  }
  valueOf() { return $.wasmGlobalGet(wasmThis(this, 'Global', 'valueOf()')); }
  type() {
    const id = wasmThis(this, 'Global', 'type()');
    return { mutable: !!$.wasmInfo(3, id, 0), value: VALUE_TYPE_NAMES[$.wasmInfo(3, id, 1)] };
  }
};
Object.defineProperty(Global, 'length', { value: 1, configurable: true });
wasmClass(Global, 'Global');

const TAG_PARAMS = new Map();
const Tag = class Tag {
  constructor(type) {
    const what = 'WebAssembly.Tag()', d = descriptor(type, what), p = d.parameters;
    if (p === null || typeof p !== 'object' || typeof p[Symbol.iterator] !== 'function') throw new TypeError(`${what}: Argument 0 must be a tag type with 'parameters'`);
    const codes = [...p].map(t => valueType(t, what));
    const id = $.wasmTag(codes);
    TAG_PARAMS.set(id, codes.map(c => VALUE_TYPE_NAMES[c]));
    return wasmMark(Object.create(new.target.prototype), 'Tag', id);
  }
  type() {
    const id = wasmThis(this, 'Tag', 'type()');
    const p = TAG_PARAMS.get(id) || ($.wasmInfo(4, id, 0) || []).map(c => VALUE_TYPE_NAMES[c]);
    return { parameters: p.slice() };
  }
};
wasmClass(Tag, 'Tag');
const wasmClasses = { Table, Memory, Global, Tag };

const Exception = class Exception {
  constructor(exceptionTag, payload, options) {
    const tag = wasmOf(exceptionTag, 'Tag').id;
    if (payload === null || typeof payload !== 'object' || typeof payload[Symbol.iterator] !== 'function') throw new TypeError("WebAssembly.Exception(): Argument 1 must be iterable");
    if (tag === 0) throw new TypeError('WebAssembly.Exception(): Argument 0 cannot be WebAssembly.JSTag');
    const o = Object.create(new.target.prototype);
    hide(o, WASM, { kind: 'Exception', id: $.wasmException(tag, [...payload], o), stack: options && options.traceStack ? new G.Error().stack : undefined });
    return o;
  }
  is(exceptionTag) { const id = wasmThis(this, 'Exception', 'is()'), tag = wasmOf(exceptionTag, 'Tag').id; return $.wasmExceptionGet(id, -1) === tag; }
  getArg(exceptionTag, index) {
    const id = wasmThis(this, 'Exception', 'getArg()'), tag = wasmOf(exceptionTag, 'Tag').id;
    if (arguments.length < 2) throw new TypeError('WebAssembly.Exception.getArg(): Argument 1 is required');
    const i = toULong(index);
    if ($.wasmExceptionGet(id, -1) !== tag) throw new TypeError('WebAssembly.Exception.getArg(): First argument does not match the exception tag');
    return $.wasmExceptionGet(id, i);
  }
  get stack() { wasmThis(this, 'Exception', 'stack'); return this[WASM].stack; }
};
Object.defineProperty(Exception, 'length', { value: 2, configurable: true });
wasmClass(Exception, 'Exception');
const JSTag = wasmMark(Object.create(Tag.prototype), 'Tag', 0);
Object.defineProperty(WebAssembly, 'JSTag', { get: { JSTag() { return JSTag; } }.JSTag, enumerable: true, configurable: true });

// What the engine makes with our help.
$.wasmHooks(
  message => new RuntimeError(message),
  (id, index, n) => { const f = { f(...l) { return $.wasmCall(id, l); } }.f; Object.defineProperty(f, 'name', { value: String(index), configurable: true }); Object.defineProperty(f, 'length', { value: n, configurable: true }); return f; },
  id => { const o = Object.create(Exception.prototype); hide(o, WASM, { kind: 'Exception', id, stack: undefined }); return o; },
  (v, n) => {
    if (v === null || (typeof v !== 'object' && typeof v !== 'function')) throw new TypeError('multi-return value must be iterable');
    const itFn = v[Symbol.iterator];
    if (typeof itFn !== 'function') throw new TypeError('multi-return value must be iterable');
    const iter = itFn.call(v), next = iter.next, l = [];
    for (;;) {
      const step = next.call(iter);
      if (step.done) break;
      l.push(step.value);
    }
    if (l.length !== n) throw new TypeError('multi-return length mismatch');
    return l;
  },
);

// ---- the namespace
const wasmCopy = (v, what) => { const [b, from, n] = bufferSource(v, what); const out = new G.ArrayBuffer(n); $.bytesCopy(b, from, out, 0, n); return [out, 0, n]; };
const later = f => new Promise((yes, no) => setTimeout(() => { try { yes(f()); } catch (e) { no(e); } }, 0));
const wasmBody = (source, what) => Promise.resolve(source).then(r => {
  if (!(r instanceof Response)) throw new TypeError(`${what}: Argument 0 must be a Response or a Promise for one`);
  if (lc((r.headers.get('content-type') || '').trim()) !== 'application/wasm') throw new TypeError(`${what}: Incorrect response MIME type. Expected 'application/wasm'.`);
  if (!r.ok) throw new TypeError(`${what}: HTTP status code is not ok`);
  return r.arrayBuffer();
});
const NAMESPACE = {
  validate(bytes) { const l = bufferSource(bytes, 'WebAssembly.validate()'); return l[2] > 0 && $.wasmModule(...l, true); },
  compile(bytes) {
    try { const l = wasmCopy(bytes, 'WebAssembly.compile()'); return later(() => makeModule(wasmModule(l, 'WebAssembly.compile()'))); } catch (e) { return Promise.reject(e); }
  },
  instantiate(bytes, importObject) {
    const what = 'WebAssembly.instantiate()';
    try {
      if (importObject !== undefined && (importObject === null || (typeof importObject !== 'object' && typeof importObject !== 'function'))) throw new TypeError(`${what}: Argument 1 must be an object`);
      if (wasmIs(bytes, 'Module')) { const id = bytes[WASM].id, l = wasmImports(id, importObject); return Promise.resolve().then(() => wasmLinkInstance(id, l, Object.create(Instance.prototype))); }
      const l = wasmCopy(bytes, what);
      return later(() => wasmModule(l, what)).then(id => ({ module: makeModule(id), instance: wasmInstance(id, importObject, Object.create(Instance.prototype)) }));
    } catch (e) { return Promise.reject(e); }
  },
  compileStreaming(source) { return wasmBody(source, 'WebAssembly.compileStreaming()').then(b => makeModule(wasmModule([b, 0, $.bufferLength(b)], 'WebAssembly.compileStreaming()'))); },
  instantiateStreaming(source, importObject) {
    const what = 'WebAssembly.instantiateStreaming()';
    return wasmBody(source, what).then(b => { const id = wasmModule([b, 0, $.bufferLength(b)], what); return { module: makeModule(id), instance: wasmInstance(id, importObject, Object.create(Instance.prototype)) }; });
  },
};
for (const k of Object.keys(NAMESPACE)) { Object.defineProperty(NAMESPACE[k], 'length', { value: 1, configurable: true }); WebAssembly[k] = NAMESPACE[k]; }
