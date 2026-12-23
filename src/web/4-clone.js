// ---------------------------------------------------- structured clones
// What tells built-in objects apart: the class of an object in the engine.
const CLS = { array: 1, error: 5, boolean: 6, number: 7, string: 8, map: 10, set: 11, regexp: 12, date: 13, arguments: 15, view: 18, buffer: 22 };
let cloning = ''; // what asked for the clone, for messages
const notCloned = msg => fail('DataCloneError', cloning ? `Failed to execute ${cloning}: ${msg}` : msg);
const uncloneable = v => {
  let name;
  try { name = typeof v === 'symbol' ? v.toString() : typeof v === 'function' ? Function.prototype.toString.call(v) : isPlatform(v) ? `${Object.prototype.toString.call(v).slice(8, -1)} object` : `#<${(v.constructor && v.constructor.name) || 'Object'}>`; } catch { name = '#<Object>'; }
  notCloned(`${name} could not be cloned.`);
};
// Numbers JSON would lose, as text.
const wireNumber = n => (Number.isFinite(n) && !Object.is(n, -0) ? n : Object.is(n, -0) ? '-0' : String(n));
const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
// Objects of these interfaces are copied: [to a list of plain values, and back].
const CLONES = {
  QuotaExceededError: [v => [v.message, v.quota, v.requested, str(v.stack)], ([message, quota, requested, stack]) => { const e = new QuotaExceededError(message, { quota, requested }); hide(e, 'stack', stack); return e; }],
  DOMException: [v => [v.message, v.name, str(v.stack)], ([message, name, stack]) => { const e = new DOMException(message, name); hide(e, 'stack', stack); return e; }],
  File: [v => [v[BLOB_BYTES], v.name, v.type, v.lastModified], ([d, name, type, at]) => makeFile(d, name, type, at)],
  Blob: [v => [v[BLOB_BYTES], v.type], ([d, type]) => makeBlob(d, type)],
};
for (const [name, cls] of CLONED) CLONES[name] = [v => { const s = v[SHAPE]; return s.m ? [s.m.map(wireNumber), s.is2D] : s.p1 ? [s.p1, s.p2, s.p3, s.p4].map(p => ['x', 'y', 'z', 'w'].map(k => wireNumber(p[k]))) : Object.keys(s).map(k => wireNumber(s[k])); },
  l => {
    if (Array.isArray(l[0]) && l[0].length === 16) return newMatrix(cls, { m: l[0].map(Number), is2D: l[1] });
    if (name === 'DOMQuad') return new cls(...l.map(p => { const [x, y, z, w] = p.map(Number); return { x, y, z, w }; }));
    return new cls(...l.map(Number));
  }];
const ERR_CTORS = { Error, EvalError, RangeError, ReferenceError, SyntaxError, TypeError, URIError };
const MEDIA_DATA = $.symbol('media data');
const mediaTypes = new Set(['AudioData', 'EncodedAudioChunk', 'EncodedVideoChunk', 'VideoFrame']);
const clonesAs = v => (
  v[QUOTA_ERR] ? 'QuotaExceededError' : v[DOMEX] ? 'DOMException' :
  hasOwn(v, BLOB_BYTES) ? (hasOwn(v, FILE_META) ? 'File' : 'Blob') :
  v[SHAPE] ? v[GEOMETRY] : v[PIXELS] ? 'ImageData' : v[BITMAP] ? 'ImageBitmap' :
  v[KEY] ? 'CryptoKey' : v[MEDIA_DATA] ? v[MEDIA_DATA].name :
  wasmIs(v, 'Module') ? 'WasmModule' : null
);
// Whether an interface of the platform made an object.
const isPlatform = v => { if (v === G) return true; for (let p = Object.getPrototypeOf(v); p; p = Object.getPrototypeOf(p)) if (PLATFORM.has(p)) return true; return false; };
const cloneBuffer = source => {
  const n = $.bufferLength(source), max = $.bufferInfo(source, 2), copy = $.buffer(n, ArrayBuffer.prototype);
  $.bytesCopy(source, 0, copy, 0, n);
  if (max >= 0) $.bufferMark(copy, max, 0);
  return copy;
};

// A record of a value that deserialize() makes copies of: every object is an
// entry of one list, so that cycles and shared references survive. `transfer`
// are the objects that move along instead of being copied.
const serialize = (value, transfer = [], what = '', forStorage = false) => {
  cloning = what;
  const list = [], seen = new Map(), moving = [];
  for (const t of transfer) {
    const kind = $.classOf(t) === CLS.buffer && !$.bufferInfo(t, 1) ? 'Y' :
      t[PORT] ? 'P' : t[BITMAP] ? 'B' : t[OFFSCREEN] ? 'C' :
      t[MEDIA_DATA]?.name === 'AudioData' ? 'AD' : t[MEDIA_DATA]?.name === 'VideoFrame' ? 'VF' :
      isA(t, 'readable') || isA(t, 'writable') || isA(t, 'transform') ? 'Z' : null;
    if (!kind) notCloned('Value at index 0 does not have a transferable type.');
    if (seen.has(t)) {
      const type = { Y:'ArrayBuffer', P:'Message port', B:'ImageBitmap', C:'OffscreenCanvas', AD:'AudioData', VF:'VideoFrame', Z:'Stream' }[kind];
      const earlier = kind === 'P' ? 'port' : kind === 'Z' ? 'stream' : type;
      notCloned(`${type} at index ${list.length} is a duplicate of an earlier ${earlier}.`);
    }
    if (kind === 'Y' && $.bufferInfo(t, 3)) throw new TypeError('An ArrayBuffer could not be transferred.');
    if ((kind === 'AD' || kind === 'VF') && !t[MEDIA_DATA].bytes) notCloned(t[MEDIA_DATA].name + ' is closed.');
    seen.set(t, list.length);
    moving.push([t, kind]);
    list.push(null);
  }
  const ref = v => {
    if (v === undefined) return ['u'];
    switch (typeof v) {
      case 'number': return Number.isFinite(v) && !Object.is(v, -0) ? v : ['n', Object.is(v, -0) ? '-0' : String(v)];
      case 'bigint': return ['b', String(v)];
      case 'symbol': case 'function': return uncloneable(v);
      case 'object': break;
      default: return v;
    }
    if (v === null) return v;
    if (seen.has(v)) return ['o', seen.get(v)];
    const at = list.length;
    seen.set(v, at);
    list.push(null);
    body(v, e => { list[at] = e; return e; });
    return ['o', at];
  };
  // put(entry) first, then its parts, which may lead back to it
  const fields = (v, out) => { for (const k of Object.keys(v)) if (hasOwn(v, k)) out.push([k, ref(v[k])]); };
  const body = (v, put) => {
    const as = clonesAs(v);
    if (as) {
      if (forStorage && (as === 'WasmModule' || mediaTypes.has(as))) uncloneable(v);
      put(['X', as, CLONES[as][0](v)]);
      return;
    }
    if (fileLists.has(v)) {
      const e = put(['FL', []]);
      for (let i = 0; i < v.length; i++) e[1].push(ref(v[i]));
      return;
    }
    const cls = $.classOf(v);
    switch (cls) {
      case 0: case CLS.arguments: break;
      case CLS.array: { const e = put(['A', v.length, []]); fields(v, e[2]); return; }
      case CLS.date: put(['D', Date.prototype.getTime.call(v)]); return;
      case CLS.regexp: put(['R', v.source, v.flags]); return;
      case CLS.boolean: put(['V', Boolean.prototype.valueOf.call(v)]); return;
      case CLS.string: put(['V', String.prototype.valueOf.call(v)]); return;
      case CLS.number: { let n; try { n = BigInt.prototype.valueOf.call(v); } catch { n = Number.prototype.valueOf.call(v); } put(['V', ref(n)]); return; }
      case CLS.map: { const copy = [...mapEntries.call(v)], e = put(['M', []]); for (const [a, b] of copy) e[1].push([ref(a), ref(b)]); return; }
      case CLS.set: { const copy = [...setValues.call(v)], e = put(['S', []]); for (const a of copy) e[1].push(ref(a)); return; }
      case CLS.error: {
        let name = v.name;
        name = name === undefined ? 'Error' : str(name);
        const d = Object.getOwnPropertyDescriptor(v, 'message'), message = d && 'value' in d ? str(d.value) : undefined;
        const e = put(['E', /^(Eval|Range|Reference|Syntax|Type|URI)Error$/.test(name) ? name : 'Error', message === undefined ? null : message, str(v.stack), false, null]);
        const cause = Object.getOwnPropertyDescriptor(v, 'cause');
        if (cause && 'value' in cause) { e[4] = true; e[5] = ref(cause.value); }
        return;
      }
      case CLS.buffer: {
        if ($.bufferInfo(v, 1)) { if (!G.crossOriginIsolated) notCloned('A SharedArrayBuffer could not be cloned.'); put(['H', v]); return; }
        if ($.bufferInfo(v, 0)) notCloned('An ArrayBuffer is detached and could not be cloned.');
        put(['Y', cloneBuffer(v)]);
        return;
      }
      case CLS.view: {
        const e = put(['T', Object.prototype.toString.call(v).slice(8, -1), null, v.byteOffset, $.typedInfo(v, 6) ? null : v.length]);
        if ($.typedInfo(v, 5)) notCloned('An ArrayBuffer is detached and could not be cloned.');
        e[2] = ref(v.buffer);
        return;
      }
      default: uncloneable(v);
    }
    if (isDataView(v)) {
      const n = viewLength(v[VIEW]);
      if (n < 0) notCloned('An ArrayBuffer is detached and could not be cloned.');
      const e = put(['T', 'DataView', null, v[VIEW][1], v[VIEW][2] < 0 ? null : n]);
      e[2] = ref(v[VIEW][0]);
      return;
    }
    // A stream from another realm has a different platform prototype.
    // Transfers were already recorded by ref() before reaching this point.
    if (v[ST] || (Object.getPrototypeOf(v) !== Object.prototype && isPlatform(v))) uncloneable(v);
    const e = put(['O', []]);
    fields(v, e[1]);
  };
  const root = ref(value), ports = [];
  moving.forEach(([t, kind], i) => {
    if (kind === 'Y') {
      if ($.bufferInfo(t, 0)) notCloned('An ArrayBuffer is detached and could not be cloned.');
      const max = $.bufferInfo(t, 2), b = $.transfer(t);
      if (max >= 0 && $.bufferInfo(b, 2) < 0) $.bufferMark(b, max, 0);
      list[i] = ['Y', b];
    } else if (kind === 'P') { ports.push(i); list[i] = ['P', undock(t)]; }
    else if (kind === 'AD' || kind === 'VF') {
      const state = t[MEDIA_DATA];
      list[i] = ['X', state.name, CLONES[state.name][0](t)];
      if (kind === 'AD') closeAudioData(state);
      else videoFrames.close(state);
    } else if (kind === 'B') {
      const data = CLONES.ImageBitmap[0](t, true);
      t.close();
      list[i] = ['B', ...data];
    } else if (kind === 'C') {
      const c = t[CV];
      if (c.detached) notCloned('An OffscreenCanvas is detached and could not be transferred.');
      if (c.context) notCloned('An OffscreenCanvas with a rendering context could not be transferred.');
      const w = c.w, h = c.h, port = K.unlinkOffscreen(t);
      c.detached = true; c.w = 0; c.h = 0;
      list[i] = ['C', w, h, port && undock(port)];
    } else list[i] = moveStream(t);
  });
  return { root, list, ports };
};
const mapEntries = Map.prototype.entries, setValues = Set.prototype.values;
// A record's value, with the ports that came with it.
const deserialize = ({ root, list, ports }, copyBuffers = false) => {
  const made = [];
  const val = r => {
    if (!Array.isArray(r)) return r;
    switch (r[0]) { case 'u': return undefined; case 'n': return r[1] === '-0' ? -0 : Number(r[1]); case 'b': return BigInt(r[1]); }
    return entry(r[1]);
  };
  const entry = at => {
    if (made[at] !== undefined) return made[at];
    const e = list[at];
    let o;
    switch (e[0]) {
      case 'A': o = made[at] = []; o.length = e[1]; for (const [k, v] of e[2]) Object.defineProperty(o, k, { value: val(v), writable: true, enumerable: true, configurable: true }); return o;
      case 'O': o = made[at] = {}; for (const [k, v] of e[1]) Object.defineProperty(o, k, { value: val(v), writable: true, enumerable: true, configurable: true }); return o;
      case 'D': return made[at] = new Date(e[1] === null ? NaN : e[1]);
      case 'R': return made[at] = new RegExp(e[1], e[2]);
      case 'V': return made[at] = Object(val(e[1]));
      case 'M': o = made[at] = new Map(); for (const [a, b] of e[1]) o.set(val(a), val(b)); return o;
      case 'S': o = made[at] = new Set(); for (const a of e[1]) o.add(val(a)); return o;
      case 'E': {
        const C = ERR_CTORS[e[1]] || Error;
        o = made[at] = e[2] === null ? new C() : new C(e[2]);
        hide(o, 'stack', e[3]);
        if (e[4]) Object.defineProperty(o, 'cause', { value: val(e[5]), writable: true, enumerable: false, configurable: true });
        return o;
      }
      case 'FL': { const arr = []; o = made[at] = fileList(arr); for (const f of e[1]) arr.push(val(f)); return o; }
      case 'B': return made[at] = CLONES.ImageBitmap[1]([e[1], e[2], e[3]]);
      case 'C': o = made[at] = new OffscreenCanvas(e[1], e[2]); if (e[3]) K.linkOffscreen(o, dock(e[3])); return o;
      case 'X':
        if (!CLONES[e[1]]) notCloned('Interface unavailable in this realm.');
        return made[at] = CLONES[e[1]][1](e[2]);
      case 'Y': return made[at] = copyBuffers ? cloneBuffer(e[1]) : e[1];
      case 'H': return made[at] = e[1];
      case 'T': { const b = val(e[2]), C = e[1] === 'DataView' ? DataView : G[e[1]]; return made[at] = e[4] === null ? new C(b, e[3]) : new C(b, e[3], e[4]); }
      case 'P': return made[at] = dock(e[1]);
      case 'Z': return made[at] = landStream(e);
    }
  };
  const there = ports.map(entry);
  return { value: val(root), ports: there };
};
const structuredClone = (value, o) => deserialize(serialize(value, transferList(o && asObject(o, "Failed to execute 'structuredClone' on 'Window'").transfer), "'structuredClone' on 'Window'")).value;
expose('structuredClone', function (value, options) {
  need(1, arguments, "'structuredClone' on 'Window'");
  return structuredClone(value, options === null ? undefined : options);
});
// A sequence<object>.
const transferList = l => {
  if (l === undefined) return [];
  const bad = () => { throw new TypeError('The provided value cannot be converted to a sequence.'); };
  if (l === null || (typeof l !== 'object' && typeof l !== 'function')) bad();
  const it = l[Symbol.iterator];
  if (it === undefined || it === null) bad();
  const out = [];
  for (const t of { [Symbol.iterator]: () => it.call(l) }) { if (t === null || (typeof t !== 'object' && typeof t !== 'function')) throw new TypeError("Failed to convert value to 'object'."); out.push(t); }
  return out;
};
// The second argument of postMessage: a list, or a dictionary with one.
const transferOf = (o, metadata) => {
  if (o === undefined || o === null) return [];
  if (typeof o !== 'object' && typeof o !== 'function') throw new TypeError("The provided value is not of type 'StructuredSerializeOptions'.");
  const it = o[Symbol.iterator];
  if (it !== undefined && it !== null) return transferList(o);
  if (metadata && o.includeUserActivation) metadata.activation = activationSnapshot();
  return transferList(o.transfer);
};
const workerRecord = (message, options) => {
  const metadata = {};
  const record = serialize(message, transferOf(options, metadata), "'postMessage' on 'Worker'");
  record.activation = metadata.activation;
  return wire(record);
};

// A record as text for another process, and back.
const wire = ({ root, list, ports, activation }) => {
  const payload = [root, list.map(wireEntry), ports];
  if (activation) payload.push(activation);
  return JSON.stringify(payload);
};
// Encode just the binary field. Preserve all metadata in both directions.
const wirePlatform = (e, convert) => {
  const [, type, fields] = e;
  const index = type === 'Blob' || type === 'File' || mediaTypes.has(type) ? 0
    : type === 'ImageBitmap' || type === 'ImageData' ? 2 : -1;
  if (index < 0) return e;
  const copy = fields.slice();
  copy[index] = convert(fields[index]);
  return ['X', type, copy];
};
const wireEntry = e => {
  switch (e[0]) {
    case 'Y': return ['Y', btoa(pack(e[1])), $.bufferInfo(e[1], 2)];
    case 'H': return fail('DataCloneError', 'A SharedArrayBuffer could not be cloned.');
    case 'X': return wirePlatform(e, btoa);
    case 'B': return ['B', e[1], e[2], btoa(e[3])];
    case 'P': return ['P', ship(e[1])];
    case 'C': return ['C', e[1], e[2], e[3] && ship(e[3])];
    case 'Z': return ['Z', ...e.slice(1).map(x => (typeof x === 'object' ? ship(x) : x))];
    case 'D': return ['D', Number.isNaN(e[1]) ? null : e[1]];
    default: return e;
  }
};
const unwire = text => {
  const [root, list, ports, activation] = JSON.parse(text);
  return { root, ports, activation, list: list.map(e => {
    switch (e[0]) {
      case 'Y': { const s = atob(e[1]), b = $.buffer(s.length, ArrayBuffer.prototype); $.unlatin1(s, b); if (e[2] >= 0) $.bufferMark(b, e[2], 0); return ['Y', b]; }
      case 'X': return wirePlatform(e, atob);
      case 'B': return ['B', e[1], e[2], atob(e[3])];
      case 'P': return ['P', land(e[1])];
      case 'C': return ['C', e[1], e[2], e[3] && land(e[3])];
      case 'Z': return ['Z', ...e.slice(1).map(x => (typeof x === 'object' ? land(x) : x))];
      default: return e;
    }
  }) };
};
// A message's event, at `target`; `messageerror` when its data cannot be read.
const deliver = (target, record, init = {}, copyBuffers = false) => {
  if (record.activation) init = { ...init, userActivation: navMade(UserActivation, record.activation) };
  let m;
  try { m = deserialize(record, copyBuffers); } catch { fire(target, new MessageEvent('messageerror', init)); return; }
  const ev = new MessageEvent('message', { ...init, ports: m.ports });
  ev[DATA].data = m.value;
  fire(target, ev);
};

// ------------------------------------------------------------- channels
const PORT = $.symbol('port');
// A port's state outlives its object, which stays behind when the port moves:
// {id, other, queue, on, obj}. Ports in other processes are known by their id;
// the host carries messages to them.
// Sibling frames can each receive one end without involving the host.
// Share routing within this engine, but create events in the receiving realm.
const sharedPorts = () => treeState.ports ??= new Map();
const newId = () => { let s = ''; while (s.length < 32) s += Math.floor(Math.random() * 0x100000000).toString(16); return s.slice(0, 32); };
const dock = state => {
  const p = Object.create(MessagePort.prototype);
  hide(p, PORT, state);
  state.obj = p;
  state.pump = pumpPort;
  state.notifyClosed = otherClosed;
  return p;
};
const undock = p => {
  const state = p[PORT];
  if (state.obj !== p || state.closed) fail('DataCloneError', 'Port is already neutered and could not be transferred.');
  hide(p, PORT, { id: null, other: null, queue: [], on: false, obj: null, inner: null });
  Object.assign(state, { obj: null, on: false });
  return state;
};
const ship = state => {
  const ports = sharedPorts();
  ports.delete(state.id);
  if (state.id) $.post('port', JSON.stringify({ out: state.id, other: state.other && ports.has(state.other) ? state.other : null, queue: state.queue.map(wire) }));
  return { id: state.id, other: state.other };
};
const land = ({ id, other }) => {
  const state = { id, other, queue: [], on: false, obj: null, inner: null };
  if (id) { sharedPorts().set(id, state); $.post('port', JSON.stringify({ in: id })); }
  return state;
};
const newPorts = () => {
  const a = newId(), b = newId();
  const one = { id: a, other: b, queue: [], on: false, obj: null, inner: null }, two = { id: b, other: a, queue: [], on: false, obj: null, inner: null };
  const ports = sharedPorts();
  ports.set(a, one);
  ports.set(b, two);
  return [dock(one), dock(two)];
};
const pumpPort = (state, recipient = state.obj) => queueTask(() => {
  if (!state.on || state.obj !== recipient || !state.queue.length) return;
  const record = state.queue.shift();
  if (state.inner) state.inner(record);
  else deliver(state.obj, record);
});
const toPort = (state, record) => { state.queue.push(record); if (state.on) state.pump(state); };
const startPort = state => { if (state.on) return; state.on = true; state.queue.forEach(() => state.pump(state)); };
const sendTo = (port, message, transfer, activation) => {
  const state = port[PORT];
  if (transfer.includes(port)) fail('DataCloneError', "Failed to execute 'postMessage' on 'MessagePort': Port at index 0 contains the source port.");
  const target = state.other ? sharedPorts().get(state.other) : null;
  // a port sent through itself is lost, and its channel with it
  const doomed = target && transfer.some(t => t[PORT] === target);
  const record = serialize(message, transfer, "'postMessage' on 'MessagePort'");
  if (doomed || !state.other) return;
  if (activation) record.activation = activation;
  if (target) toPort(target, record);
  else $.post('port', JSON.stringify({ to: state.other, data: wire(record) }));
};
const closePort = state => {
  const { id, other } = state;
  if (!id) return;
  const ports = sharedPorts();
  ports.delete(id);
  state.id = state.other = null;
  state.closed = true;
  // Discard pending deliveries to this endpoint only.
  state.queue.length = 0;
  if (!other) return;
  const target = ports.get(other);
  if (target) (target.notifyClosed || otherClosed)(target); else $.post('port', JSON.stringify({ closed: other }));
};
const otherClosed = state => queueTask(() => {
  state.other = null;
  if (state.obj) fire(state.obj, new Event('close'));
});
// The host brought something for a port.
K.portEvent = ({ id, data, closed }) => {
  const state = sharedPorts().get(id);
  if (!state) return;
  if (closed) (state.notifyClosed || otherClosed)(state); else toPort(state, unwire(data));
};
const portOf = p => { if (!p || !p[PORT]) throw new TypeError('Illegal invocation'); return p[PORT]; };
class MessagePort extends EventTarget {
  constructor() { illegal(); }
  postMessage(message, options) {
    portOf(this);
    need(1, arguments, "'postMessage' on 'MessagePort'");
    const metadata = {};
    sendTo(this, message, transferOf(options, metadata), metadata.activation);
  }
  start() { startPort(portOf(this)); }
  close() { closePort(portOf(this)); }
}
onHandlers(MessagePort.prototype, ['message', 'messageerror', 'close']);
{
  const d = Object.getOwnPropertyDescriptor(MessagePort.prototype, 'onmessage');
  Object.defineProperty(MessagePort.prototype, 'onmessage', { get: d.get, set(f) { d.set.call(this, f); startPort(portOf(this)); }, enumerable: true, configurable: true });
}
tag(MessagePort, 'MessagePort');
class MessageChannel {
  constructor() { channels.set(this, newPorts()); }
  get port1() { return channels.get(this)[0]; }
  get port2() { return channels.get(this)[1]; }
}
const channels = new WeakMap();
tag(MessageChannel, 'MessageChannel');

// Broadcast channels: those of this process hear each other directly in
// creation order, others of the same origin through the host.
const sharedCasts = () => treeState.casts ??= [];
class BroadcastChannel extends EventTarget {
  constructor(name) {
    need(1, arguments, "construct 'BroadcastChannel'");
    super();
    hide(this, '_name', usv(str(name)));
    hide(this, '_owner', K);
    hide(this, '_deliver', (record, origin, copyBuffers) => { if (!K.left) deliver(this, record, { origin }, copyBuffers); });
    if (!K.left) sharedCasts().push(this);
  }
  get name() { return this._name; }
  postMessage(message) {
    need(1, arguments, "'postMessage' on 'BroadcastChannel'");
    if (this._owner?.left || this._owner?.workerClosing) return;
    const list = sharedCasts();
    if (!list.includes(this)) fail('InvalidStateError', "Failed to execute 'postMessage' on 'BroadcastChannel': Channel is closed");
    const record = serialize(message, [], "'postMessage' on 'BroadcastChannel'");
    hearCast(this._name, record, this);
    let data = null;
    try { data = wire(record); } catch { return; }
    $.post('broadcast', JSON.stringify({ name: this._name, data }));
  }
  close() { const list = sharedCasts(), i = list.indexOf(this); if (i >= 0) list.splice(i, 1); }
}
const hearCast = (name, record, from) => {
  const list = sharedCasts(), origin = K.originHere();
  const targets = list.filter(c => c !== from && c._name === name);
  // Each recipient gets its own ArrayBuffers. Within a single graph,
  // deserialize still reuses the buffer for every view and alias.
  const copyBuffers = targets.length > 1;
  for (const c of targets) queueTask(() => { if (list.includes(c)) c._deliver(record, origin, copyBuffers); });
};
K.dropCasts = () => {
  if (!treeState.casts) return;
  const list = treeState.casts;
  for (let i = list.length - 1; i >= 0; i--) if (list[i]._owner === K) list.splice(i, 1);
};
K.broadcast = ({ name, data }) => hearCast(name, unwire(data), null);
// The documents that share a process are of one origin.
K.originHere = () => (embedder ? embedder.originHere() : K.may('same-origin') ? G.location.origin : 'null');
onHandlers(BroadcastChannel.prototype, ['message', 'messageerror']);
tag(BroadcastChannel, 'BroadcastChannel');

// Streams move by way of a channel: ['Z', which, port(s)].
const tellStream = (port, type, value) => { port[PORT].other && sendTo(port, { type, value }, []); };
const packed = (port, type, value) => { try { tellStream(port, type, value); } catch (e) { try { tellStream(port, 'error', e); } catch { tellStream(port, 'error', undefined); } throw e; } };
const listenStream = (port, hear) => {
  const state = port[PORT];
  state.inner = record => { let m; try { m = deserialize(record).value; } catch { m = { type: 'error', value: new DOMException('The chunk could not be read', 'DataCloneError') }; } hear(m.type, m.value); };
  startPort(state);
};
const readableFromPort = port => {
  const r = makeReadable(() => {}, () => { tellStream(port, 'pull', undefined); return resolvedWith(undefined); }, why => {
    try { packed(port, 'error', why); } catch (e) { closePort(port[PORT]); return rejectedWith(e); }
    closePort(port[PORT]);
    return resolvedWith(undefined);
  }, 0);
  const { ctl } = r[ST];
  listenStream(port, (type, value) => {
    if (type === 'chunk') enqueueDefault(ctl, value);
    else if (type === 'close') { closeDefault(ctl); closePort(port[PORT]); }
    else if (type === 'error') { errorDefault(ctl, value); closePort(port[PORT]); }
  });
  return r;
};
const writableFromPort = port => {
  const w = newWritable();
  let pressure = pledge();
  listenStream(port, (type, value) => {
    if (type === 'pull') { if (pressure) { pressure.resolve(undefined); pressure = null; } }
    else if (type === 'error') { const c = w[ST].ctl; if (w[ST].state === 'writable') { clearWritable(c[ST]); startErroring(w, value); } if (pressure) { pressure.resolve(undefined); pressure = null; } }
  });
  setupWritable(w, () => {}, chunk => {
    if (!pressure) { pressure = pledge(); pressure.resolve(undefined); }
    return then(pressure.promise, () => {
      pressure = pledge();
      try { packed(port, 'chunk', chunk); } catch (e) { closePort(port[PORT]); throw e; }
    });
  }, () => { tellStream(port, 'close', undefined); closePort(port[PORT]); return resolvedWith(undefined); }, why => {
    try { packed(port, 'error', why); } catch (e) { closePort(port[PORT]); return rejectedWith(e); }
    closePort(port[PORT]);
    return resolvedWith(undefined);
  }, 1, () => 1);
  return w;
};
const moveReadable = r => { if (readableLocked(r)) fail('DataCloneError', 'Cannot transfer a locked stream'); const [a, b] = newPorts(); quietly(pipe(r, writableFromPort(a), {})); return undock(b); };
const moveWritable = w => { if (writableLocked(w)) fail('DataCloneError', 'Cannot transfer a locked stream'); const [a, b] = newPorts(); quietly(pipe(readableFromPort(a), w, {})); return undock(b); };
const moveStream = t => {
  if (isA(t, 'readable')) return ['Z', 'r', moveReadable(t)];
  if (isA(t, 'writable')) return ['Z', 'w', moveWritable(t)];
  const { readable, writable } = t;
  if (readableLocked(readable) || writableLocked(writable)) fail('DataCloneError', 'Cannot transfer a locked stream');
  return ['Z', 't', moveReadable(readable), moveWritable(writable)];
};
const landStream = ([, which, a, b]) => {
  if (which === 'r') return readableFromPort(dock(a));
  if (which === 'w') return writableFromPort(dock(a));
  const t = Object.create(TransformStream.prototype);
  hide(t, ST, { kind: 'transform', readable: readableFromPort(dock(a)), writable: writableFromPort(dock(b)) });
  return t;
};
