// The web platform prelude: DOM interfaces over native tree primitives.
const G = globalThis, $ = G.__ks;
delete G.__ks;
// The prelude keeps its own copies of what a page may replace.
const own = (f, o) => { for (const k of G.Object.getOwnPropertyNames(o)) if (typeof o[k] === 'function' || k === 'prototype') f[k] = o[k]; return f; };
const Object = own(v => G.Object(v), G.Object), JSON = own({}, G.JSON), Math = own({ PI: G.Math.PI, E: G.Math.E }, G.Math);
const queueTask = $.queueTask;
const { Date, Map, Set, WeakMap, Promise, Proxy, Reflect, RegExp, String, Number, Array, Error, TypeError, Symbol, setTimeout, clearTimeout, queueMicrotask } = G;
// The VM shares intrinsic prototypes between same-origin realms.
if (!$.embedder()) for (const [k, f] of [['__defineSetter__', { __defineSetter__(key, set) { const o = Object(this); if (typeof set !== 'function') throw new TypeError('Object.prototype.__defineSetter__: Expecting function'); Object.defineProperty(o, key, { set, enumerable: true, configurable: true }); } }], ['__lookupSetter__', { __lookupSetter__(key) { for (let o = Object(this); o !== null; o = Object.getPrototypeOf(o)) { const d = Object.getOwnPropertyDescriptor(o, key); if (d) return d.set; } } }]]) Object.defineProperty(Object.prototype, k, { value: f[k], writable: true, configurable: true, enumerable: false });
const K = { _prejit: [] }; // hooks called by the host, and shared internals
let listenerLimit = -1;
K.watchViolations = config => {
  listenerLimit = config.handler ?? -1;
  $.violationLimits(config);
};
$.hooks(K);
K.sandbox = null; // what the sandbox the document is in allows
K.disableScripts = value => { K.scriptsDisabled = value; };
K.may = what => !(what === 'scripts' && K.scriptsDisabled) && (!K.sandbox || K.sandbox.includes('allow-' + what));
// The embedding document supplies its hooks. Look up the frame's slot
// when needed so siblings can start from the same API definitions.
const embedder = $.embedder()?.[0] || null;
K.realms = !!embedder; // is there another document here?

const _hasOwn = Object.prototype.hasOwnProperty, _getProto = Object.getPrototypeOf, _defProp = Object.defineProperty;
const expose = (name, value) => _defProp(G, name, { value, writable: true, configurable: true, enumerable: false });
const GLOBAL_BRAND = $.symbol('global');
_defProp(G, GLOBAL_BRAND, { value: G, configurable: true });
const isGlobal = t => t === G || (typeof t === 'object' && t !== null && $.classOf(t) !== 21 && (
  (_hasOwn.call(t, GLOBAL_BRAND) && t[GLOBAL_BRAND] === G) ||
  (_getProto(t) === G && _hasOwn.call(t, 'globalThis') && t.globalThis === t)
));
const checkGlobal = t => { if (t === G || t === undefined || t === null || isGlobal(t)) return G; throw new TypeError('Illegal invocation'); };
const checkET = t => {
  if (t === undefined || t === null || isGlobal(t)) return G;
  if (typeof t !== 'object') throw new TypeError('Illegal invocation');
  if ($.isNode(t)) return t;
  if ($.classOf(t) !== 21 && _hasOwn.call(t, GLOBAL_BRAND)) return t;
  if (!(t instanceof EventTarget)) throw new TypeError('Illegal invocation');
  if ((G.Window && t instanceof G.Window) || (K.WorkerGlobalScope && t instanceof K.WorkerGlobalScope)) throw new TypeError('Illegal invocation');
  if (G.Node && t instanceof G.Node) throw new TypeError('Illegal invocation');
  return t;
};
// Publish an interface: its members are enumerable, unlike a class's own.
const members = $.publishMembers;
const PLATFORM = new Set(); // the prototypes of the platform's interfaces
const tag = (cls, name) => {
  PLATFORM.add(cls.prototype);
  members(cls.prototype);
  Object.defineProperty(cls.prototype, Symbol.toStringTag, { value: name, configurable: true });
  expose(name, cls);
  return cls;
};
const getters = (proto, map) => {
  for (const k of Object.keys(map)) {
    const d = map[k];
    Object.defineProperty(proto, k, { get: d.get || d, set: d.set, configurable: true, enumerable: true });
  }
};
const hide = $.hide ?? ((o, k, v) => { Object.defineProperty(o, k, { value: v, writable: true, configurable: true, enumerable: false }); return v; });
const str = v => (typeof v === 'string' ? v : typeof v === 'symbol' ? `${v}` : String(v));
const lc = s => $.asciiLower(str(s));
const UC_CACHE = new Map();
const uc = s => {
  let r = UC_CACHE.get(s);
  if (r !== undefined) return r;
  r = s.replace(/[a-z]+/g, x => x.toUpperCase());
  if (s.length <= 64 && UC_CACHE.size < 256) UC_CACHE.set(s, r);
  return r;
};
const illegal = () => { throw new TypeError('Illegal constructor'); };
// Checks for arguments a caller left out.
const needCount = (n, count, what) => { if (count < n) throw new TypeError(`Failed to execute ${what}: ${n} argument${n > 1 ? 's' : ''} required, but only ${count} present.`); };
const need = (n, args, what) => { if (args.length < n) needCount(n, args.length, what); };
const toLong = v => { v = Number(v); return Number.isFinite(v) ? v | 0 : 0; };
const toULong = v => { v = Number(v); return Number.isFinite(v) ? v >>> 0 : 0; };

const CODES = { IndexSizeError: 1, HierarchyRequestError: 3, WrongDocumentError: 4, InvalidCharacterError: 5, NoModificationAllowedError: 7, NotFoundError: 8, NotSupportedError: 9, InUseAttributeError: 10, InvalidStateError: 11, SyntaxError: 12, InvalidModificationError: 13, NamespaceError: 14, InvalidAccessError: 15, TypeMismatchError: 17, SecurityError: 18, NetworkError: 19, AbortError: 20, URLMismatchError: 21, QuotaExceededError: 22, TimeoutError: 23, InvalidNodeTypeError: 24, DataCloneError: 25 };
const DOMEX = $.symbol('exception');
const DOMException = (() => {
  const D = function DOMException(message = '', name = 'Error') {
    if (!new.target) throw new TypeError("Failed to construct 'DOMException': Please use the 'new' operator");
    message = str(message);
    const e = new Error(message);
    delete e.message;
    Object.setPrototypeOf(e, new.target.prototype);
    hide(e, DOMEX, { message, name: str(name) });
    return e;
  };
  D.prototype = Object.create(Error.prototype, { constructor: { value: D, writable: true, configurable: true } });
  Object.defineProperty(D, 'prototype', { writable: false });
  Object.defineProperty(D, 'length', { value: 0, configurable: true });
  const of = t => { if (!t || !t[DOMEX]) throw new TypeError('Illegal invocation'); return t[DOMEX]; };
  const fields = { name() { return of(this).name; }, message() { return of(this).message; }, code() { return CODES[of(this).name] || 0; } };
  // The inspector can read these two slots without calling a getter.
  for (const k of ['name', 'message']) hide(fields[k], $.symbol('exception field'), k);
  getters(D.prototype, fields);
  return D;
})();
tag(DOMException, 'DOMException');
for (const [c, n] of 'INDEX_SIZE_ERR DOMSTRING_SIZE_ERR HIERARCHY_REQUEST_ERR WRONG_DOCUMENT_ERR INVALID_CHARACTER_ERR NO_DATA_ALLOWED_ERR NO_MODIFICATION_ALLOWED_ERR NOT_FOUND_ERR NOT_SUPPORTED_ERR INUSE_ATTRIBUTE_ERR INVALID_STATE_ERR SYNTAX_ERR INVALID_MODIFICATION_ERR NAMESPACE_ERR INVALID_ACCESS_ERR VALIDATION_ERR TYPE_MISMATCH_ERR SECURITY_ERR NETWORK_ERR ABORT_ERR URL_MISMATCH_ERR QUOTA_EXCEEDED_ERR TIMEOUT_ERR INVALID_NODE_TYPE_ERR DATA_CLONE_ERR'.split(' ').entries()) for (const o of [DOMException, DOMException.prototype]) Object.defineProperty(o, n, { value: c + 1, enumerable: true });
const QUOTA_ERR = $.symbol('quota error');
const QuotaExceededError = (() => {
  const Q = function QuotaExceededError(message = '', options = {}) {
    if (!new.target) throw new TypeError("Failed to construct 'QuotaExceededError': Please use the 'new' operator");
    if (options !== undefined && options !== null && typeof options !== 'object') throw new TypeError("Failed to construct 'QuotaExceededError': The provided value is not of type 'QuotaExceededErrorOptions'.");
    const o = options || {};
    const readOpt = k => {
      const v = o[k];
      if (v === undefined || v === null) return null;
      const n = Number(v);
      if (!Number.isFinite(n)) throw new TypeError(`Failed to construct 'QuotaExceededError': The ${k} value is not finite.`);
      if (n < 0) throw new RangeError(`Failed to construct 'QuotaExceededError': The ${k} value cannot be negative.`);
      return n;
    };
    const quota = readOpt('quota'), requested = readOpt('requested');
    if (quota !== null && requested !== null && requested < quota) throw new RangeError("Failed to construct 'QuotaExceededError': requested must not be less than quota.");
    const e = new DOMException(str(message), 'QuotaExceededError');
    Object.setPrototypeOf(e, new.target.prototype);
    hide(e, QUOTA_ERR, { quota, requested });
    return e;
  };
  Q.prototype = Object.create(DOMException.prototype, { constructor: { value: Q, writable: true, configurable: true } });
  Object.setPrototypeOf(Q, DOMException);
  Object.defineProperty(Q, 'prototype', { writable: false });
  Object.defineProperty(Q, 'length', { value: 0, configurable: true });
  const of = t => { if (!t || !t[QUOTA_ERR]) throw new TypeError('Illegal invocation'); return t[QUOTA_ERR]; };
  for (const k of ['quota', 'requested']) {
    const desc = Object.getOwnPropertyDescriptor({ get [k]() { return of(this)[k]; } }, k);
    Object.defineProperty(Q.prototype, k, { get: desc.get, enumerable: true, configurable: true });
  }
  return Q;
})();
tag(QuotaExceededError, 'QuotaExceededError');
const fail = (name, msg) => { throw name === 'QuotaExceededError' ? new QuotaExceededError(msg) : new DOMException(msg, name); };

// ---------------------------------------------------------------- events
const LIST = $.symbol('listeners'), HAND = $.symbol('handlers'), EV = $.symbol('event');
const trustGetter = { get isTrusted() { return this[EV].trusted; } };
const isTrusted = { get: Object.getOwnPropertyDescriptor(trustGetter, 'isTrusted').get, enumerable: true, configurable: false };
const HIT_PSEUDO = $.symbol('hit pseudo');
class Event {
  constructor(type, init = undefined) {
    if (arguments.length === 0) throw new TypeError("Failed to construct 'Event': 1 argument required, but only 0 present.");
    if (init !== undefined && init !== null && typeof init !== 'object' && typeof init !== 'function') throw new TypeError(`Failed to construct 'Event': The provided value is not of type 'EventInit'.`);
    init = init || {};
    type = str(type);
    const bubbles = !!init.bubbles, cancelable = !!init.cancelable, composed = !!init.composed;
    hide(this, EV, { type, bubbles, cancelable, composed, mouse: false, target: null, current: null, phase: 0, stop: false, now: false, prevented: false, passive: false, trusted: false, path: [], time: K.now ? K.now() : 0, related: null, dispatching: false, ready: true });
    Object.defineProperty(this, 'isTrusted', isTrusted);
  }
  get type() { return this[EV].type; }
  get target() { return this[EV].target; }
  get srcElement() { return this[EV].target; }
  get currentTarget() { return this[EV].current; }
  composedPath() {
    const e = this[EV], { path, current } = e, out = [];
    if (!path.length) return out;
    let hidden = 0, at = 0, level = 0;
    for (let i = path.length - 1; i >= 0; i--) {
      if (path[i].closed) level++;
      if (path[i].at === current) { at = i; break; }
      if (path[i].slotClosed) level--;
    }
    hidden = level;
    out[out.length] = current;
    let now = level, max = level;
    for (let i = at - 1; i >= 0; i--) {
      if (path[i].closed) now++;
      if (now <= max) out.unshift(path[i].at);
      if (path[i].slotClosed) { now--; if (now < max) max = now; }
    }
    now = max = hidden;
    for (let i = at + 1; i < path.length; i++) {
      if (path[i].slotClosed) now++;
      if (now <= max) out[out.length] = path[i].at;
      if (path[i].closed) { now--; if (now < max) max = now; }
    }
    return out;
  }
  get eventPhase() { return this[EV].phase; }
  stopPropagation() { this[EV].stop = true; }
  get cancelBubble() { return this[EV].stop; }
  set cancelBubble(v) { const e = this[EV]; if (!e) throw new TypeError('Illegal invocation'); if (v) e.stop = true; }
  stopImmediatePropagation() { this[EV].stop = true; this[EV].now = true; }
  get bubbles() { return this[EV].bubbles; }
  get cancelable() { return this[EV].cancelable; }
  get returnValue() { return !this[EV].prevented; }
  set returnValue(v) { if (!v) this.preventDefault(); }
  preventDefault() { if (this[EV].cancelable && !this[EV].passive) this[EV].prevented = true; }
  get defaultPrevented() { return this[EV].prevented; }
  get composed() { return this[EV].composed; }
  get timeStamp() { return this[EV].time; }
  initEvent(type, bubbles = false, cancelable = false) {
    need(1, arguments, "'initEvent' on 'Event'");
    initEvent(this, type, bubbles, cancelable);
  }
}
const initEvent = (ev, type, bubbles, cancelable) => {
  const e = ev[EV];
  type = str(type);
  if (e.dispatching) return false;
  Object.assign(e, { type, bubbles: !!bubbles, cancelable: !!cancelable, ready: true, stop: false, now: false, prevented: false, trusted: false, target: null });
  return true;
};
tag(Event, 'Event');
for (const [k, v] of [['NONE', 0], ['CAPTURING_PHASE', 1], ['AT_TARGET', 2], ['BUBBLING_PHASE', 3]]) for (const o of [Event, Event.prototype]) Object.defineProperty(o, k, { value: v, enumerable: true });

// Event subclasses: each lists its init members and their defaults.
const DATA = $.symbol('data');
const eventTarget = (v, what) => { if (v !== null && !$.isNode(v) && !(v instanceof EventTarget)) throw new TypeError(`Failed to read '${what}': Failed to convert value to 'EventTarget'.`); return v; };
const messagePorts = v => {
  if (v === null || (typeof v !== 'object' && typeof v !== 'function')) throw new TypeError('ports must be a sequence of MessagePorts');
  const ports = [];
  for (const p of v) {
    portOf(p);
    ports.push(p);
  }
  return Object.freeze(ports);
};
const MEMBERS = { ports: messagePorts, origin: v => usv(v), view: v => { if (v !== null && v !== G && !(G.Window && v instanceof G.Window)) throw new TypeError("Failed to construct 'UIEvent': member view is not of type Window."); return v; }, relatedTarget: v => eventTarget(v, 'relatedTarget'), source: v => v, code: v => v };
const INTS = new Set(['persistentDeviceId','detail', 'button', 'buttons', 'lineno', 'colno', 'location', 'keyCode', 'charCode', 'which', 'deltaMode', 'loaded', 'total', 'pointerId', 'tiltX', 'tiltY', 'twist']);
const member = (k, v, was) => (v === undefined ? was : MEMBERS[k] && typeof was !== 'number' ? (k === 'code' ? str(v) : MEMBERS[k](v)) : typeof was === 'boolean' ? !!v : typeof was === 'string' ? str(v) : typeof was === 'number' ? (INTS.has(k) ? (k === 'button' ? (toLong(v) << 16) >> 16 : k === 'buttons' ? toULong(v) & 0xffff : k === 'loaded' || k === 'total' ? Math.trunc(Number(v)) || 0 : toLong(v)) : Number(v)) : v);
const subEvent = (name, Base, fields, extra) => {
  const keys = Object.keys(fields).sort(), aimed = name === 'ToggleEvent' || name === 'CommandEvent' || name === 'InterestEvent';
  const cls = ({ [name]: class extends Base {
    constructor(type, init) {
      if (arguments.length === 0) throw new TypeError(`Failed to construct '${name}': 1 argument required, but only 0 present.`);
      super(type, init);
      if (name === 'PromiseRejectionEvent' && (!init || init.promise === undefined)) throw new TypeError("Failed to construct 'PromiseRejectionEvent': Failed to read the 'promise' property from 'PromiseRejectionEventInit': Required member is undefined.");
      const d = this[DATA] || hide(this, DATA, {});
      for (const k of keys) d[k] = member(k, init ? init[k] : undefined, fields[k]);
      if (name === 'TouchEvent') {
        for (const k of ['touches', 'targetTouches', 'changedTouches']) d[k] = makeTouches(d[k]);
      }
      if (fields.elapsedTime !== undefined && !Number.isFinite(d.elapsedTime)) throw new TypeError('elapsedTime must be finite');
      if (aimed && d.source !== null && !($.isNode(d.source) && $.kind(d.source) === 1)) throw new TypeError(`Failed to construct '${name}': Failed to read the 'source' property from '${name}Init': Failed to convert value to 'Element'.`);
      if (name === 'InstallResultEvent' && !['success','aborted','invalid-data'].includes(d.result))
        throw new TypeError('Invalid installation result');
      if (name === 'StorageEvent') d.url = d.url.toWellFormed();
      if ('relatedTarget' in d) this[EV].related = d.relatedTarget;
      if (name === 'MouseEvent') {
        // The target may belong to a different same-origin window. Keep
        // the event's interface through subclass construction and initEvent.
        this[EV].mouse = true;
        if (init && init[HIT_PSEUDO]) this[EV].pseudo = init[HIT_PSEUDO];
      }
      if (name === 'InputEvent') {
        const tr = [];
        if (init && init.targetRanges !== undefined) {
          for (const r of init.targetRanges) {
            if (!r || !(r instanceof G.StaticRange)) throw new TypeError("Failed to construct 'InputEvent': Failed to read the 'targetRanges' property from 'InputEventInit': Failed to convert value to 'StaticRange'.");
            tr.push(r);
          }
        }
        hide(this, TARGET_RANGES, tr);
      }
      if (init && keys.includes('ctrlKey')) { const on = MODIFIERS.filter(m => init['modifier' + m]); if (on.length) hide(this, MODIFIER, on); }
    }
  } })[name];
  Object.defineProperty(cls, 'length', { value: 1, configurable: true });
  for (const k of Object.keys(fields)) Object.defineProperty(cls.prototype, k, { ...Object.getOwnPropertyDescriptor(k === 'relatedTarget' ? { get [k]() { return this[EV].related; } } : { get [k]() { return this[DATA][k]; } }, k), configurable: true, enumerable: true });
  if (extra) Object.defineProperties(cls.prototype, Object.getOwnPropertyDescriptors(extra));
  return tag(cls, name);
};
// An init*Event method over the fields its arguments set.
const initMethod = (name, fields) => ({ [name](type, bubbles = false, cancelable = false, ...rest) {
  if (arguments.length < 1) throw new TypeError(`Failed to execute '${name}': 1 argument required, but only 0 present.`);
  if (!initEvent(this, type, bubbles, cancelable)) return;
  fields.forEach((k, i) => { if (k === 'relatedTarget') this[EV].related = rest[i] === undefined ? null : rest[i]; else this[DATA][k] = member(k, rest[i], k === 'ports' ? Object.freeze([]) : typeof this[DATA][k] === 'number' ? 0 : typeof this[DATA][k] === 'boolean' ? false : typeof this[DATA][k] === 'string' ? '' : null); });
} })[name];
const CustomEvent = subEvent('CustomEvent', Event, { detail: null }, { initCustomEvent(type, b = false, c = false, d = null) { need(1, arguments, "'initCustomEvent' on 'CustomEvent'"); if (initEvent(this, type, b, c)) this[DATA].detail = d; } });
const UIEvent = subEvent('UIEvent', Event, { view: null, detail: 0, sourceCapabilities: null }, { initUIEvent: initMethod('initUIEvent', ['view', 'detail']), get which() { if (!this?.[DATA]) throw new TypeError('Illegal invocation'); return 0; }, get pseudoTarget() { if (!this?.[DATA]) throw new TypeError('Illegal invocation'); return this[EV].pseudo || null; } });
const MODS = { ctrlKey: false, shiftKey: false, altKey: false, metaKey: false };
const MODIFIER = $.symbol('modifiers'), MODIFIERS = ['AltGraph', 'CapsLock', 'Fn', 'FnLock', 'Hyper', 'NumLock', 'ScrollLock', 'Super', 'Symbol', 'SymbolLock'];
const modState = { getModifierState(k) { if (!this?.[DATA]) throw new TypeError('Illegal invocation'); need(1, arguments, "'getModifierState'"); k = str(k); return !!({ Control: this.ctrlKey, Shift: this.shiftKey, Alt: this.altKey, Meta: this.metaKey, Accel: this.ctrlKey })[k] || !!this[MODIFIER]?.includes(k); } };
const layerCoord = (e,axis) => {
  if (!e?.[DATA]) throw new TypeError('Illegal invocation');
  for (let n=e.target; n && $.isNode(n) && $.kind(n) === 1; n=$.parent(n)) {
    if ($.style(n,'transform') !== 'none' || $.style(n,'position') !== 'static') {
      return Math.floor((axis ? e.clientY : e.clientX) - $.rect(n)[axis]);
    }
  }
  return axis ? e.pageY : e.pageX;
};
const offsetBox = t => {
  let n = t;
  while (n && $.isNode(n) && $.kind(n) === 1 && $.style(n, 'display') === 'inline') {
    const p = (K.shadows && slotFor(n, true)) || $.parent(n);
    if (!p) break;
    n = $.kind(p) === 11 ? $.hostOf(p) : p;
  }
  return n && n.getBoundingClientRect ? n : t;
};
const MouseEvent = subEvent('MouseEvent', UIEvent, { screenX: 0, screenY: 0, clientX: 0, clientY: 0, button: 0, buttons: 0, relatedTarget: null, movementX: 0, movementY: 0, ...MODS }, {
  ...modState,
  get x() { if (!this?.[DATA] || !(this instanceof MouseEvent)) illegal(); return this.clientX; },
  get y() { if (!this?.[DATA] || !(this instanceof MouseEvent)) illegal(); return this.clientY; },
  get pageX() { if (!this?.[DATA] || !(this instanceof MouseEvent)) illegal(); return this.clientX + (G.scrollX || 0); },
  get pageY() { if (!this?.[DATA] || !(this instanceof MouseEvent)) illegal(); return this.clientY + (G.scrollY || 0); },
  get offsetX() { if (!this?.[DATA] || !(this instanceof MouseEvent)) illegal(); if (this[DATA]?.pointerId === -1 && !this.clientX && !this.clientY) return 0; const t = this.target, b = t && t.getBoundingClientRect ? offsetBox(t) : null; return b ? this.clientX - b.getBoundingClientRect().left - (b.clientLeft || 0) : this.clientX; },
  get offsetY() { if (!this?.[DATA] || !(this instanceof MouseEvent)) illegal(); if (this[DATA]?.pointerId === -1 && !this.clientX && !this.clientY) return 0; const t = this.target, b = t && t.getBoundingClientRect ? offsetBox(t) : null; return b ? this.clientY - b.getBoundingClientRect().top - (b.clientTop || 0) : this.clientY; },
  get layerX() { return layerCoord(this,0); }, get layerY() { return layerCoord(this,1); },
  get which() { return this.button + 1; },
  get fromElement() { const t = /out|leave/.test(this.type) ? this.target : this.relatedTarget; return t; }, get toElement() { return /out|leave/.test(this.type) ? this.relatedTarget : this.target; },
  initMouseEvent: initMethod('initMouseEvent', ['view', 'detail', 'screenX', 'screenY', 'clientX', 'clientY', 'ctrlKey', 'altKey', 'shiftKey', 'metaKey', 'button', 'relatedTarget']),
});
const PointerEvent = subEvent('PointerEvent', MouseEvent, { pointerId: 0, width: 1, height: 1, pressure: 0, tangentialPressure: 0, tiltX: 0, tiltY: 0, twist: 0, altitudeAngle: Math.PI / 2, azimuthAngle: 0, persistentDeviceId: 0, pointerType: '', isPrimary: false }, {
  getCoalescedEvents() { if (!this?.[DATA]) throw new TypeError('Illegal invocation'); return []; },
  getPredictedEvents() { if (!this?.[DATA]) throw new TypeError('Illegal invocation'); return []; }
});
const WheelEvent = subEvent('WheelEvent', MouseEvent, { deltaX: 0, deltaY: 0, deltaZ: 0, deltaMode: 0, momentum:false });
for (const [k, v] of [['DOM_DELTA_PIXEL', 0], ['DOM_DELTA_LINE', 1], ['DOM_DELTA_PAGE', 2]]) for (const o of [WheelEvent, WheelEvent.prototype]) Object.defineProperty(o, k, { value: v, enumerable: true });
const DragEvent = subEvent('DragEvent', MouseEvent, { dataTransfer: null });
const KEY_PLACES = { DOM_KEY_LOCATION_STANDARD: 0, DOM_KEY_LOCATION_LEFT: 1, DOM_KEY_LOCATION_RIGHT: 2, DOM_KEY_LOCATION_NUMPAD: 3 };
const KeyboardEvent = subEvent('KeyboardEvent', UIEvent, { key: '', code: '', location: 0, repeat: false, isComposing: false, keyCode: 0, charCode: 0, which: 0, ...MODS }, { ...modState, initKeyboardEvent: initMethod('initKeyboardEvent', ['view', 'key', 'location', 'ctrlKey', 'altKey', 'shiftKey', 'metaKey']) });
const TARGET_RANGES = $.symbol('target ranges');
const shadowVisible = (node, listenerTarget) => {
  if (!listenerTarget || !$.isNode(listenerTarget)) return true;
  let r = $.root(node);
  while ($.kind(r) === 11) {
    const lr = $.root(listenerTarget);
    if (r === lr) return true;
    const host = $.hostOf(r);
    if (!host) return false;
    r = $.root(host);
  }
  return true;
};
const InputEvent = subEvent('InputEvent', UIEvent, { data: null, inputType: '', isComposing: false, dataTransfer: null }, {
  getTargetRanges() {
    if (!this || !this[TARGET_RANGES]) throw new TypeError('Illegal invocation');
    const ev = this[EV];
    if (ev.trusted && !ev.dispatching) return [];
    const list = this[TARGET_RANGES];
    if (!list.length) return [];
    if (ev.dispatching && ev.current) {
      const cur = ev.current;
      for (const r of list) {
        const sr = $.root(r.startContainer);
        if ($.kind(sr) === 11) {
          let ok = false;
          for (let c = cur; c && $.isNode(c); ) {
            const cr = $.root(c);
            if (cr === sr) { ok = true; break; }
            c = $.kind(cr) === 11 ? $.hostOf(cr) : null;
          }
          if (!ok) return [];
        }
      }
    }
    return list.slice();
  },
});
for (const o of [KeyboardEvent, KeyboardEvent.prototype]) for (const k of Object.keys(KEY_PLACES)) Object.defineProperty(o, k, { value: KEY_PLACES[k], enumerable: true });
const FocusEvent = subEvent('FocusEvent', UIEvent, { relatedTarget: null });
const SubmitEvent = subEvent('SubmitEvent', Event, { submitter: null, agentInvoked: false }, { respondWith(p) { need(1, arguments, "'respondWith' on 'SubmitEvent'"); K.formAnswered(this.target, Promise.resolve(p)); } });
const CompositionEvent = subEvent('CompositionEvent', UIEvent, { data: '' }, { initCompositionEvent: initMethod('initCompositionEvent', ['view', 'data']) });
const TOUCH = $.symbol('touch'), TOUCHES = $.symbol('touches');
const contactFields = ['clientX','clientY','screenX','screenY','pageX','pageY','radiusX','radiusY','rotationAngle','force','altitudeAngle','azimuthAngle'];
class Touch {
  constructor(init) {
    const id = init?.identifier, target = init?.target;
    if (id === undefined || target == null) throw new TypeError('Touch requires identifier and target');
    const tgt = eventTarget(target,'target');
    const data = {identifier:toLong(id), target:tgt, origin:tgt};
    for (const key of contactFields) {
      const value = Number(init[key] ?? 0);
      if (!Number.isFinite(value)) throw new TypeError('Invalid touch coordinate');
      data[key] = value;
    }
    const kind = init.touchType;
    data.touchType = kind === undefined ? 'direct' : str(kind);
    if (!['direct','stylus'].includes(data.touchType)) throw new TypeError('Invalid touchType');
    hide(this,TOUCH,data);
  }
}
for (const k of [...contactFields,'identifier','target','touchType']) {
  Object.defineProperty(Touch.prototype,k,{...Object.getOwnPropertyDescriptor({get [k]() { return this[TOUCH][k]; }},k),enumerable:true});
}
tag(Touch,'Touch');
class TouchList {
  constructor() { illegal(); }
  get length() { return this[TOUCHES].length; }
  item(index) { need(1,arguments,'item'); return this[TOUCHES][toULong(index)] ?? null; }
  [Symbol.iterator]() { return this[TOUCHES][Symbol.iterator](); }
}
tag(TouchList,'TouchList');
const makeTouches = items => {
  const list = Object.create(TouchList.prototype);
  const values = hide(list, TOUCHES, []);
  for (const item of items) {
    if (!item?.[TOUCH]) throw new TypeError('Expected a Touch');
    Object.defineProperty(list, values.length, {value:item, enumerable:true});
    values.push(item);
  }
  return list;
};
const TouchEvent = subEvent('TouchEvent', UIEvent, { touches: [], targetTouches: [], changedTouches: [], ...MODS }, modState);
subEvent('ClipboardEvent', Event, { clipboardData: null });
subEvent('AnimationEvent', Event, { animationName: '', elapsedTime: 0, pseudoElement: '', animation: null });
subEvent('TransitionEvent', Event, { propertyName: '', elapsedTime: 0, pseudoElement: '', animation: null });
const ErrorEvent = subEvent('ErrorEvent', Event, { message: '', filename: '', lineno: 0, colno: 0, error: undefined });
const PromiseRejectionEvent = subEvent('PromiseRejectionEvent', Event, { promise: null, reason: undefined });
const MessageEvent = subEvent('MessageEvent', Event, { data: null, origin: '', lastEventId: '', source: null, ports: Object.freeze([]), userActivation: null }, {
  initMessageEvent(type, bubbles = false, cancelable = false, data = null, origin = '', lastEventId = '', source = null, ports = []) {
    if (!(this instanceof MessageEvent) || !this[DATA]) throw new TypeError('Illegal invocation');
    need(1, arguments, "'initMessageEvent' on 'MessageEvent'");
    type = str(type); origin = usv(origin); lastEventId = str(lastEventId);
    // Convert before changing the old event. A bad port makes the entire call fail.
    const copy = messagePorts(ports);
    if (initEvent(this, type, bubbles, cancelable))
      Object.assign(this[DATA], { data, origin, lastEventId, source, ports: copy });
  }
});
const ProgressEvent = subEvent('ProgressEvent', Event, { lengthComputable: false, loaded: 0, total: 0 });
const PopStateEvent = subEvent('PopStateEvent', Event, { state: null, hasUAVisualTransition: false });
const HashChangeEvent = subEvent('HashChangeEvent', Event, { oldURL: '', newURL: '' });
const StorageEvent = subEvent('StorageEvent', Event, { key: null, oldValue: null, newValue: null, url: '', storageArea: null }, { initStorageEvent: initMethod('initStorageEvent', ['key', 'oldValue', 'newValue', 'url', 'storageArea']) });
const PageTransitionEvent = subEvent('PageTransitionEvent', Event, { persisted:false });
const PageRevealEvent = subEvent('PageRevealEvent', Event, { viewTransition:null });
const PageSwapEvent = subEvent('PageSwapEvent', Event, { activation:null, viewTransition:null });
const BeforeUnloadEvent = subEvent('BeforeUnloadEvent', Event, {}, { get returnValue() { return this[EV].returns || ''; }, set returnValue(v) { this[EV].returns = str(v); } });
subEvent('CloseEvent', Event, { wasClean: false, code: 0, reason: '' });
// The button an event came from, as far in as what hears of it may know.
const fromButton = () => ({ get source() { const s = this[DATA].source; return s && retarget(s, this.currentTarget); } });
const SnapEvent = subEvent('SnapEvent', Event, { snapTargetBlock: null, snapTargetInline: null });
const SkipEvent = subEvent('ContentVisibilityAutoStateChangeEvent', Event, { skipped: false });
subEvent('ToggleEvent', Event, { oldState: '', newState: '', source: null }, fromButton());
subEvent('CommandEvent', Event, { command: '', source: null }, fromButton());
subEvent('InterestEvent', Event, { source: null }, fromButton());
subEvent('GamepadEvent', Event, { gamepad: null });
subEvent('FormDataEvent', Event, { formData: null });
subEvent('MediaQueryListEvent', Event, { media: '', matches: false });
const DeviceOrientationEvent = subEvent('DeviceOrientationEvent', Event, { alpha: null, beta: null, gamma: null, absolute: false });
const DeviceMotionEvent = subEvent('DeviceMotionEvent', Event, { acceleration: null, accelerationIncludingGravity: null, rotationRate: null, interval: 0 });
const TEXT_EVENT_KEY = $.symbol('text event');
class TextEvent extends UIEvent {
  constructor(k, type, init) {
    if (k !== TEXT_EVENT_KEY) throw new TypeError('Illegal constructor');
    super(type, init);
    const d = this[DATA] || hide(this, DATA, {});
    d.data = member('data', init ? init.data : undefined, '');
  }
  get data() { if (!this?.[DATA]) throw new TypeError('Illegal invocation'); return this[DATA].data; }
  initTextEvent(type, bubbles = false, cancelable = false, view = null, data = 'undefined') {
    if (arguments.length < 1) throw new TypeError("Failed to execute 'initTextEvent': 1 argument required, but only 0 present.");
    if (!initEvent(this, type, bubbles, cancelable)) return;
    this[DATA].view = member('view', view, null);
    this[DATA].data = str(data);
  }
}
Object.defineProperty(TextEvent, 'length', { value: 0, configurable: true });
tag(TextEvent, 'TextEvent');
K.newTextEvent = (type, init) => new TextEvent(TEXT_EVENT_KEY, type, init);
subEvent('SecurityPolicyViolationEvent', Event, {});
// document.createEvent's names for them.
const CREATABLE = { beforeunloadevent: BeforeUnloadEvent, compositionevent: CompositionEvent, customevent: CustomEvent, devicemotionevent: DeviceMotionEvent, deviceorientationevent: DeviceOrientationEvent, dragevent: DragEvent, event: Event, events: Event, focusevent: FocusEvent, hashchangeevent: HashChangeEvent, htmlevents: Event, keyboardevent: KeyboardEvent, messageevent: MessageEvent, mouseevent: MouseEvent, mouseevents: MouseEvent, storageevent: StorageEvent, svgevents: Event, textevent: TextEvent, touchevent: TouchEvent, uievent: UIEvent, uievents: UIEvent };

// Where an error is from: a URL, line and column.
const errorPlace = e => {
  let m = null;
  const at = e && typeof e === 'object' && $.thrownAt(e);
  if (at) return at;
  try { m = e && typeof e === 'object' && typeof e.stack === 'string' && /^\s+at (?:[^\n]* \()?([^\n(]*):(\d+):(\d+)\)?$/m.exec(e.stack); } catch {}
  return m ? [m[1] === '<anonymous>' ? '' : m[1], +m[2], +m[3]] : $.thrownAt() || ['', 0, 0];
};
// Scripts of other sites that ran without their leave to read them.
const mutedURLs = new Set();
const report = (e, explicit = false, place = null) => {
  if (K.reporting) return;
  K.reporting = true;
  try {
    // What went wrong in another site's script is not for the page to know.
    const from = place || (explicit ? $.thrownAt(e, true) : errorPlace(e));
    const muted = !explicit && !place && ($.scriptHost(true) & 1 || mutedURLs.has(from[0]));
    const at = muted ? ['', 0, 0] : from;
    const message = explicit ? (at[3] ?? String(e)) :
      e && e.message !== undefined ? (e.name || 'Error') + ': ' + e.message : String(e);
    const ev = new ErrorEvent('error', { cancelable: true, message: muted ? 'Script error.' : 'Uncaught ' + message, filename: muted ? '' : at[0] || K.url || '', lineno: at[1], colno: at[2], error: muted ? null : e });
    ev[EV].trusted = true;
    ev[EV].deferCheckpoint = true;
    dispatch(G, ev);
    if (!ev.defaultPrevented) $.report(e);
  } finally { K.reporting = false; }
};
K.report = report;
K.rejected = (promise, reason) => {
  const ev = new PromiseRejectionEvent('unhandledrejection', { cancelable: true, promise, reason });
  ev[EV].trusted = true;
  dispatch(G, ev);
  if (!ev.defaultPrevented) $.report(reason);
};

// An inline on* attribute compiles on first use.
const BODY_EVENTS = new Set(['blur', 'error', 'focus', 'load', 'resize', 'scroll', 'afterprint', 'beforeprint', 'beforeunload', 'hashchange', 'languagechange', 'message', 'messageerror', 'offline', 'online', 'pagehide', 'pagereveal', 'pageshow', 'pageswap', 'popstate', 'rejectionhandled', 'storage', 'unhandledrejection', 'unload']);
const inlineHandler = (node, type) => {
  if (!$.isNode(node) || $.kind(node) !== 1) return null;
  const timing = (type === 'beginEvent' || type === 'repeatEvent' || type === 'endEvent') && $.ns(node) === 1;
  const src = $.attr(node, 'on' + (timing ? type.slice(0,-5) : lc(type)));
  if (src === null || docInfo(node.ownerDocument) || !K.inlineAllowed()) return null;
  const cache = node[HAND] || hide(node, HAND, {});
  const key = '@' + type;
  if (!cache[key] || cache[key].src !== src) {
    let fn = null;
    try { fn = inlineFunction(node, type, src); } catch (e) { report(e); }
    cache[key] = { src, fn };
  }
  return cache[key].fn;
};
const inlineFunction = (node, type, src) => {
  const body = type === 'error' && (node === G || /^(body|frameset)$/.test($.name(node)));
  // A handler of the window has nothing of the element in scope.
  const own = !(BODY_EVENTS.has(type) && /^(body|frameset)$/.test($.name(node)) && $.ns(node) === 0) && node !== G;
  $.scriptHost(-2); // it belongs to the document, and can't see its own name
  const f = (0, G.eval)(`(function ($d, $f, $e) { with ($d) { with ($f) { with ($e) { return function on${type}(${body ? 'event, source, lineno, colno, error' : 'event'}) {\n${src}\n}; } } } })`);
  return f(own ? document : {}, own && formOf(node) || {}, own ? node : {});
};
const handlerOf = (t, type) => {
  const h = t[HAND];
  if (h && type in h) return h[type];
  if (t === G) { if (!BODY_EVENTS.has(type)) return null; const b = G.document && G.document.body; return b ? inlineHandler(b, type) : null; }
  if (t === G.document) return null;
  if (BODY_EVENTS.has(type) && $.isNode(t) && t === (G.document && G.document.body)) return null;
  return inlineHandler(t, type);
};
const hasWinListener = type => !!(G[LIST]?.get(type)?.length || handlerOf(G, type));
const LEGACY = { animationend: 'webkitAnimationEnd', animationiteration: 'webkitAnimationIteration', animationstart: 'webkitAnimationStart', transitionend: 'webkitTransitionEnd' };
const callHandler = (t, ev, fn) => {
  const e = ev[EV];
  try {
    if (e.type === 'error' && Object.prototype.toString.call(ev) === '[object ErrorEvent]' && (t === G || t.window === t || (G.WorkerGlobalScope && t instanceof G.WorkerGlobalScope))) { if (fn.call(t, ev.message, ev.filename, ev.lineno, ev.colno, ev.error) === true) e.prevented = true; return; }
    const r = fn.call(t, ev);
    if (e.type === 'beforeunload' && ev instanceof BeforeUnloadEvent) { if (r !== undefined && r !== null) { e.prevented = true; if (!e.returns) e.returns = str(r); } }
    else if (r === false) ev.preventDefault();
  } catch (x) { report(x); }
};
// The first argument gives incumbent() a fallback at this callback
// boundary. It is independent of the realm used for exception reporting.
K.invokeListener = (registrant, t, ev, cb, isHandler, inShadow) => {
  const before = K.currentEvent;
  if (!inShadow) K.currentEvent = ev;
  try {
    if (isHandler) callHandler(t, ev, cb);
    else {
      try {
        if (typeof cb === 'function') cb.call(t, ev);
        else {
          const f = cb.handleEvent;
          if (typeof f !== 'function') throw new TypeError("Failed to execute 'handleEvent' on 'EventListener': The object is not callable.");
          f.call(cb, ev);
        }
      } catch (x) { report(x); }
    }
  } finally {
    // Finish a standalone listener's queued jobs while its event is
    // still current. Nested dispatch defers jobs to the calling script.
    try {
      if (!ev[EV].deferCheckpoint) $.checkpoint();
    } finally { K.currentEvent = before; }
  }
};
const runListeners = (ev, t, capture, type, inShadow) => {
  const e = ev[EV], map = t[LIST], arr = map && map.get(type);
  let found = false;
  // an inline handler nothing has looked at yet comes before any listener
  const late = !capture && !(arr && arr.some(l => l.handler)) ? handlerOf(t, type) : null;
  if ((!arr || !arr.length) && !late) return false;
  const list = arr ? arr.slice() : [];
  if (late) list.unshift({ handler: true, capture: false });
  for (const l of list) {
    if (l.gone || l.capture !== capture) continue;
    found = true;
    if (l.once) removeListener(t, type, l);
    if (l.passive) e.passive = true;
    try {
      const timed = listenerLimit >= 0;
      const begin = timed ? K.now() : 0;
      const cb = l.handler ? handlerOf(t, type) : l.cb;
      if (!l.handler || typeof cb === 'function') {
        const invoke = $.eventListenerHook(cb);
        if (invoke) invoke(l.handler ? null : l.registrant, t, ev, cb, !!l.handler, inShadow);
      }
      if (timed) {
        const duration = K.now() - begin;
        if (duration >= listenerLimit) $.post('violation', JSON.stringify({name:'handler',label:type,duration}));
      }
    } finally { e.passive = false; }
    if (e.now) break;
  }
  return found;
};
const removeListener = (t, type, l) => {
  if (l.gone) return;
  l.gone = true;
  const arr = t[LIST].get(type);
  const i = arr.indexOf(l);
  if (i >= 0) arr.splice(i, 1);
};
// document.open() clears the old tree's registrations. An event in
// progress may still hold a snapshot of the listener array.
let anyNodeListeners = false;
const clearListeners = t => {
  const map = t[LIST];
  if (map) {
    for (const list of map.values()) for (const l of list) l.gone = true;
    map.clear();
  }
  if (t[HAND]) t[HAND] = null;
  // Inline handlers can be compiled lazily. Leave the content attribute
  // intact while disabling its handler until the next attribute write.
  if (t !== G && $.kind(t) === 1 && $.walkNext(t, t, -3)) {
    for (const name of $.attrNames(t)) if (name.startsWith('on'))
      (t[HAND] || hide(t, HAND, {}))[name.slice(2)] = null;
  }
};
const isShadow = n => $.kind(n) === 11 && $.hostOf(n) !== null;
// A shadow-including root-ward walk: is a an inclusive ancestor of b?
const encloses = (a, b) => { while (b) { if ($.contains(a, b)) return true; const r = $.root(b); b = isShadow(r) ? $.hostOf(r) : null; } return false; };
const retarget = (a, b) => {
  if (!K.shadows) return a;
  while (a && $.isNode(a)) {
    const r = $.root(a);
    if (!isShadow(r) || (b && $.isNode(b) && encloses(r, b))) return a;
    a = $.hostOf(r);
  }
  return a;
};
const hasEventPath = (target, origin, related) => target !== related || target === origin;
const pathParent = (t, e, origin) => {
  if (!$.isNode(t)) return t[K.PARENT] || null;
  const p = $.parent(t);
  if (p) { if (K.shadows) { const s = slotFor(t, true); if (s) return s; } return p; }
  const k = $.kind(t);
  if (k === 11) { const host = $.hostOf(t); return !host || (!e.composed && $.isNode(origin) && $.root(origin) === t) ? null : host; }
  return k === 9 && t === G.document && e.type !== 'load' ? G : null;
};
// Dispatch with capture, target and bubble phases. Returns !defaultPrevented.
const PRESSES = new Set(['mousedown', 'mouseup', 'click', 'dblclick']);
const inShadowRoot = n => $.isNode(n) && isShadow($.root(n));
const retargetTouches = (touches, at) => {
  if (!touches) return;
  for (const t of touches) t[TOUCH].target = retarget(t[TOUCH].origin, at);
};
const dispatchStep = (ev, e, path, i, phase, capture, touches) => {
  let j = i;
  while (!path[j].target) j--;
  e.target = path[j].target;
  e.related = path[i].related;
  const s = path[i];
  retargetTouches(touches, s.at);
  if (e.stop) return;
  e.current = s.at;
  e.phase = phase;
  if (!runListeners(ev, s.at, capture, e.type, s.shadow) && e.trusted && LEGACY[e.type]) {
    const type = e.type;
    e.type = LEGACY[type];
    try { runListeners(ev, s.at, capture, e.type, s.shadow); }
    finally { e.type = type; }
  }
};
const dispatch = (target, ev, shown) => {
  const e = ev[EV], path = [];
  let clear = false, touches = null, completed = false;
  e.dispatching = true;
  try {
    // For trusted wheels, relatedTarget describes the current hit. Unlike
    // a mouse transition, it must not trim the transaction's event path
    // when both nodes retarget to the same shadow host.
    const wheelHit = e.trusted && e.type === 'wheel' ? e.related : null;
    const origin = wheelHit ? null : e.related;
    const related = retarget(origin, target);
    if (ev instanceof TouchEvent && ev[DATA]) {
      const seen = new Set();
      for (const k of ['touches', 'targetTouches', 'changedTouches']) {
        const list = ev[DATA][k]?.[TOUCHES];
        if (list) for (const item of list) seen.add(item);
      }
      if (seen.size) touches = [...seen];
    }
    if (hasEventPath(target, origin, related)) {
      let t = target, from = target, tgt = shown || target;
      path[path.length] = { at: t, target: tgt, related, shadow: isRootShadow(t), closed: isClosed(t), slotClosed: false };
      for (;;) {
        const p = pathParent(t, e, target);
        if (!p) break;
        const slotted = K.shadows && $.isNode(p) && $.isNode(t) && $.parent(t) !== p && $.kind(t) !== 11;
        const slotClosed = slotted && isClosedRoot($.root(p));
        const rel = origin ? retarget(origin, p) : null;
        const inNode = $.isNode(p);
        if (!inNode || (K.shadows ? $.isNode(from) && encloses($.root(from), p) : true)) path[path.length] = { at: p, target: null, related: rel, shadow: isRootShadow(p), closed: isClosed(p), slotClosed };
        else if (p === rel) break;
        else { from = p; path[path.length] = { at: p, target: p, related: rel, shadow: isRootShadow(p), closed: isClosed(p), slotClosed }; }
        t = p;
      }
      if (wheelHit) for (const step of path) step.related = retarget(wheelHit, step.at);
      // what is disabled hears no presses, nor does what's around it
      const deaf = e.trusted && PRESSES.has(e.type) ? path.findIndex(s => $.isNode(s.at) && $.kind(s.at) === 1 && $.disabled(s.at) && $.name(s.at) !== 'fieldset') : -1;
      if (deaf >= 0) path.length = deaf;
      e.path = path;
      let last = path.length - 1;
      while (last > 0 && !path[last].target) last--;
      if (last < 0) {
        e.target = target;
        completed = true;
        return !e.prevented;
      }
      clear = K.shadows && (inShadowRoot(path[last].target) || inShadowRoot(path[last].related));
      for (let i = path.length - 1; i >= 0; i--) dispatchStep(ev, e, path, i, path[i].target ? 2 : 1, true, touches);
      const formBubble = (e.type === 'submit' || e.type === 'reset') && $.isNode(target) && $.kind(target) === 1 && $.ns(target) === 0 && $.name(target) === 'form';
      for (let i = 0; i < path.length; i++) {
        if (formBubble && i > 0 && $.isNode(path[i].at) && $.kind(path[i].at) === 1 && $.ns(path[i].at) === 0 && $.name(path[i].at) === 'form') break;
        if (path[i].target) dispatchStep(ev, e, path, i, 2, false, touches);
        else if (e.bubbles) dispatchStep(ev, e, path, i, 3, false, touches);
      }
      let j = path.length - 1;
      while (j > 0 && !path[j].target) j--;
      e.target = path[j].target;
    } else {
      clear = true;
    }
    completed = true;
    return !e.prevented;
  } finally {
    // Restore dispatch state even when a host hook cannot finish.
    e.phase = 0;
    e.current = null;
    e.path = [];
    e.dispatching = e.stop = e.now = e.passive = false;
    if (clear || !completed) { e.target = null; e.related = null; }
    if (touches) retargetTouches(touches, clear || !completed || !path.length ? null : path[path.length - 1].at);
  }
};
const isRootShadow = n => !!K.shadows && $.isNode(n) && isShadow($.root(n));
const isClosedRoot = n => $.isNode(n) && isShadow(n) && n.mode === 'closed';
const isClosed = n => !!K.shadows && isClosedRoot(n);
K.PARENT = $.symbol('event parent');
// Dispatch a browser-generated event.
const fire = (target, ev) => { ev[EV].trusted = true; return dispatch(target, ev); };
// Asks for many targets in turn whether anyone would hear an event that is not
// composed. What was found deaf stays so until a listener runs: call reset().
const hearing = type => {
  const deaf = new Set(), as = { type, composed: false }, on = 'on' + type;
  const heard = target => {
    if (K.shadows) return true;
    for (let t = target; t && !deaf.has(t); t = pathParent(t, as, target)) {
      if (t[LIST]?.get(type)?.length || t[HAND]?.[type] || $.isNode(t) && $.kind(t) === 1 && $.attr(t, on) !== null) return true;
      deaf.add(t);
    }
    return false;
  };
  heard.reset = () => deaf.clear();
  return heard;
};
const fireSimple = (target, type, bubbles, cancelable) => fire(target, new Event(type, { bubbles: !!bubbles, cancelable: !!cancelable }));

const listOf = (t, key) => {
  if (key === 'pageswap' && t === G && !K.watchSwap) {
    K.watchSwap = true;
    $.post('watchSwap','{}');
  }
  if (t !== G) anyNodeListeners = true;
  const map = t[LIST] || hide(t, LIST, new Map());
  let arr = map.get(key);
  if (!arr) map.set(key, arr = []);
  return arr;
};
const SCROLLS = new Set(['touchstart', 'touchmove', 'wheel', 'mousewheel']);
const addListener = (t, type, l) => {
  const arr = listOf(t, type);
  if (arr.some(x => !x.handler && x.cb === l.cb && x.capture === l.capture)) return;
  // an inline handler was there first
  if (!arr.some(x => x.handler) && handlerOf(t, type)) arr[arr.length] = { handler: true, capture: false };
  arr[arr.length] = l;
};
if (K._prejit) K._prejit.push(checkGlobal, listOf, addListener, isRootShadow, isClosed, isClosedRoot, handlerOf);
// Nodes consult their current document, including after adoption. An
// inert HTML document is usable even though it also has no defaultView.
const LEFT_DOC = $.symbol('document left');
const inactiveTarget = t => K.realms && ($.isNode(t) ? docOf(t)[LEFT_DOC] : K.left);
class EventTarget {
  addEventListener(type, cb, opts = undefined) {
    const t = checkET(this);
    need(2, arguments, "'addEventListener' on 'EventTarget'");
    const key = str(type);
    if (cb !== null && cb !== undefined && typeof cb !== 'function' && typeof cb !== 'object') throw new TypeError("Failed to execute 'addEventListener' on 'EventTarget': parameter 2 is not of type 'Object'.");
    let capture = false, once = false, passive = null, signal;
    if (typeof opts === 'object' && opts !== null || typeof opts === 'function') {
      capture = !!opts.capture; once = !!opts.once; if (opts.passive !== undefined) passive = !!opts.passive; signal = opts.signal;
      if (signal !== undefined && !isAbortSignal(signal)) throw new TypeError("Failed to execute 'addEventListener' on 'EventTarget': member signal is not of type 'AbortSignal'.");
    } else capture = !!opts;
    if (cb === null || cb === undefined || (signal && signal.aborted) || inactiveTarget(t) || (K.left && t === G)) return;
    if (passive === null) passive = SCROLLS.has(key) && (t === G || (!!G.document && (t === G.document || t === G.document.body || t === G.document.documentElement)));
    const l = { cb, capture, once, passive, gone: false, registrant: K.realms ? $.incumbent() : G };
    addListener(t, key, l);
    if (signal) onAbort(signal, () => { if (!l.gone) removeListener(t, key, l); });
  }
  removeEventListener(type, cb, opts = undefined) {
    const t = checkET(this);
    need(2, arguments, "'removeEventListener' on 'EventTarget'");
    const key = str(type);
    if (cb !== null && cb !== undefined && typeof cb !== 'function' && typeof cb !== 'object') throw new TypeError("Failed to execute 'removeEventListener' on 'EventTarget': parameter 2 is not of type 'Object'.");
    const capture = typeof opts === 'object' && opts ? !!opts.capture : !!opts;
    const arr = t[LIST] && t[LIST].get(key);
    if (!arr) return;
    const l = arr.find(x => !x.handler && x.cb === cb && x.capture === capture);
    if (l) removeListener(t, key, l);
  }
  dispatchEvent(ev) {
    const t = checkET(this);
    need(1, arguments, "'dispatchEvent' on 'EventTarget'");
    if (ev === null || typeof ev !== 'object' || !ev[EV]) throw new TypeError("Failed to execute 'dispatchEvent' on 'EventTarget': parameter 1 is not of type 'Event'.");
    const e = ev[EV];
    if (e.dispatching || !e.ready) fail('InvalidStateError', "Failed to execute 'dispatchEvent' on 'EventTarget': The event is already being dispatched.");
    e.trusted = false;
    if (inactiveTarget(t)) return false;
    // A synthetic click still activates controls.
    if (e.type === 'click' && e.mouse && $.isNode(t)) {
      // Retargeting can suppress the entire path, including any ancestor
      // activation. Still dispatch for cleanup and the cancellation result.
      const origin = e.related;
      if (!origin || hasEventPath(t, origin, retarget(origin, t))) return K.click(t, ev);
    }
    return dispatch(t, ev);
  }
}
const onAbort = (signal, f) => { signal[ALGOS].add(f); };
tag(EventTarget, 'EventTarget');
Object.setPrototypeOf(Event.prototype, Object.prototype);
const ON_TOUCH = ['touchcancel', 'touchend', 'touchmove', 'touchstart'];
const ON = ['abort', 'installresult', 'animationend', 'animationiteration', 'animationstart', 'animationcancel', 'auxclick', 'beforeinput', 'beforematch', 'beforetoggle', 'beforexrselect', 'blur', 'cancel', 'canplay', 'canplaythrough', 'change', 'click', 'close', 'command', 'contentvisibilityautostatechange', 'contextlost', 'contextmenu', 'contextrestored', 'copy', 'cuechange', 'cut', 'dblclick', 'drag', 'dragend', 'dragenter', 'dragleave', 'dragover', 'dragstart', 'drop', 'durationchange', 'emptied', 'ended', 'error', 'focus', 'formdata', 'gotpointercapture', 'input', 'invalid', 'keydown', 'keypress', 'keyup', 'load', 'loadeddata', 'loadedmetadata', 'loadstart', 'lostpointercapture', 'mousedown', 'mouseenter', 'mouseleave', 'mousemove', 'mouseout', 'mouseover', 'mouseup', 'mousewheel', 'paste', 'pause', 'play', 'playing', 'pointercancel', 'pointerdown', 'pointerenter', 'pointerleave', 'pointermove', 'pointerout', 'pointerover', 'pointerrawupdate', 'pointerup', 'progress', 'ratechange', 'reset', 'resize', 'scroll', 'scrollend', 'scrollsnapchange', 'scrollsnapchanging', 'securitypolicyviolation', 'seeked', 'seeking', 'select', 'selectionchange', 'selectstart', 'slotchange', 'stalled', 'submit', 'suspend', 'timeupdate', 'toggle', 'transitionend', 'transitionrun', 'transitionstart', 'transitioncancel', 'volumechange', 'waiting', 'webkitanimationend', 'webkitanimationiteration', 'webkitanimationstart', 'webkittransitionend', 'wheel'];
const handlerTypes = { webkitanimationend: 'webkitAnimationEnd', webkitanimationiteration: 'webkitAnimationIteration', webkitanimationstart: 'webkitAnimationStart', webkittransitionend: 'webkitTransitionEnd' };
// Some of body's handlers are really the window's.
const handlerTarget = (t, n) => (BODY_EVENTS.has(n) && t !== G && $.isNode(t) && $.kind(t) === 1 && /^(body|frameset)$/.test($.name(t)) ? G : t);
const onHandlers = (proto, names, types = handlerTypes) => {
  const isGlobalProto = proto === G || (K.WorkerGlobalScope && proto === K.WorkerGlobalScope.prototype);
  const isNodeProto = !isGlobalProto && !!G.Node && G.Node.prototype.isPrototypeOf(proto);
  const owns = isGlobalProto ? null : Object.prototype.isPrototypeOf;
  for (const n of names) {
    const type = types[n] || n;
    const lenient = n === 'mouseenter' || n === 'mouseleave';
    $.publishHandlers(proto, {
      get ['on' + n]() {
        if (isGlobalProto) {
          if (this !== undefined && this !== null && !isGlobal(this)) { if (lenient) return null; throw new TypeError('Illegal invocation'); }
          return handlerOf(G, type) || null;
        }
        if ((owns && !owns.call(proto, this)) || (isNodeProto && !$.isNode(this))) { if (lenient) return null; throw new TypeError('Illegal invocation'); }
        return handlerOf(handlerTarget(this, n), type) || null;
      },
      set ['on' + n](v) {
        let target;
        if (isGlobalProto) {
          if (this !== undefined && this !== null && !isGlobal(this)) { if (lenient) return; throw new TypeError('Illegal invocation'); }
          target = G;
        } else {
          if ((owns && !owns.call(proto, this)) || (isNodeProto && !$.isNode(this))) { if (lenient) return; throw new TypeError('Illegal invocation'); }
          target = handlerTarget(this, n);
        }
        if (target !== G) anyNodeListeners = true;
        const h = target[HAND] || hide(target, HAND, {});
        h[type] = typeof v === 'function' || (v && typeof v === 'object') ? v : null;
        const arr = listOf(target, type), i = arr.findIndex(l => l.handler);
        if (h[type] === null) { if (i >= 0) arr[i].gone = true, arr.splice(i, 1); } else if (i < 0) arr[arr.length] = { handler: true, capture: false };
      },
    });
  }
};

// ------------------------------------------------------- mutation records
// A same-process frame tree shares the delivery queue. A method from any
// of its realms can edit a watched node, including during HTML parsing.
const watches = K.watches = embedder?.watches || {
  observers: [], state: new WeakMap(), pending: new Set(), slots: new Set(), scheduled: false
};
const {observers, pending:pendingObservers, slots:slotsSignalled} = watches;
const ownObservers = new Set();
// Records are exposed in the callback realm, or in the method's realm
// when the caller takes them before the microtask checkpoint.
const mutationList = queue => {
  const list = [];
  for (const r of queue) {
    if (Object.getPrototypeOf(r.addedNodes) !== NodeList.prototype) r.addedNodes = nodeList([...r.addedNodes]);
    if (Object.getPrototypeOf(r.removedNodes) !== NodeList.prototype) r.removedNodes = nodeList([...r.removedNodes]);
    list.push(Object.setPrototypeOf(r, MutationRecord.prototype));
  }
  return list;
};
const deliverMutations = K.deliverMutations = (cb, observer, queue) => {
  if (K.left) return;
  try { Reflect.apply(cb, observer, [mutationList(queue), observer]); } catch (e) { report(e); }
};
const queueObservers = () => {
  if (watches.scheduled) return;
  watches.scheduled = true;
  queueMicrotask(() => {
    watches.scheduled = false;
    const list = [...pendingObservers], slots = [...slotsSignalled];
    pendingObservers.clear();
    slotsSignalled.clear();
    for (const o of list) {
      const state = watches.state.get(o);
      for (const r of state.regs) r.removed = null;
      const q = state.queue;
      state.queue = [];
      if (q.length) state.deliver(state.cb, o, q);
    }
    for (const s of slots) fire(s, new Event('slotchange', { bubbles: true }));
  });
};
const stopObserving = o => {
  const state = watches.state.get(o);
  state.regs = [];
  state.queue = [];
  state.owner.delete(o);
  const i = observers.indexOf(o);
  if (i >= 0) observers.splice(i, 1);
};
// Until delivery, a subtree observer also covers the roots removed from
// its tree. Walk the target's ancestors once, even after many removals.
const watchesSubtree = (r, node) => {
  if (!r.opts.subtree) return false;
  if ($.contains(r.node, node)) return true;
  if (r.removed) {
    for (let n = node; n; n = $.parent(n)) if (r.removed.has(n)) return true;
  }
  return false;
};
const notify = rec => {
  for (const o of observers) {
    let wanted = false, old = false;
    const state = watches.state.get(o);
    for (const r of state.regs) {
      const p = r.opts;
      if (r.node !== rec.target && !watchesSubtree(r, rec.target)) continue;
      if (rec.type === 'childList' && !p.childList) continue;
      if (rec.type === 'attributes' && (!p.attributes || (p.attributeFilter && (rec.attributeNamespace !== null || !p.attributeFilter.includes(rec.attributeName))))) continue;
      if (rec.type === 'characterData' && !p.characterData) continue;
      wanted = true;
      if (rec.type === 'attributes' ? p.attributeOldValue : p.characterDataOldValue) old = true;
    }
    if (!wanted) continue;
    state.queue.push(old || rec.oldValue === null ? { ...rec } : { ...rec, oldValue: null });
    pendingObservers.add(o);
    queueObservers();
  }
};
const record = (type, target, x) => {
  if (observers.length === 0) return;
  notify({ type, target, addedNodes: x.added || nodeList([]), removedNodes: x.removed || nodeList([]), previousSibling: x.prev || null, nextSibling: x.next || null, attributeName: x.name || null, attributeNamespace: x.ns === undefined ? null : x.ns, oldValue: x.old === undefined ? null : x.old });
};
if (K._prejit) K._prejit.push(record);
// A removed subtree is still watched until the observers have been told.
const watchRemoved = (node, parent) => {
  for (const o of observers) {
    for (const r of watches.state.get(o).regs) {
      if (!watchesSubtree(r, parent)) continue;
      if (!r.removed) r.removed = new Set();
      r.removed.add(node);
      pendingObservers.add(o);
      queueObservers();
    }
  }
};
class MutationObserver {
  constructor(cb) {
    if (typeof cb !== 'function') throw new TypeError("Failed to construct 'MutationObserver': parameter 1 is not of type 'Function'.");
    const deliver = K.realms && $.callbackHook(cb, true) || deliverMutations;
    watches.state.set(this, {cb, deliver, regs:[], queue:[], owner:ownObservers});
  }
  observe(node, opts) {
    need(1, arguments, "'observe' on 'MutationObserver'");
    if (!$.isNode(node)) throw new TypeError("Failed to execute 'observe' on 'MutationObserver': parameter 1 is not of type 'Node'.");
    const o = { ...(opts || {}) };
    for (const k of ['childList', 'attributes', 'characterData', 'subtree', 'attributeOldValue', 'characterDataOldValue']) if (o[k] !== undefined) o[k] = !!o[k];
    if ((o.attributeOldValue !== undefined || o.attributeFilter !== undefined) && o.attributes === undefined) o.attributes = true;
    if (o.characterDataOldValue !== undefined && o.characterData === undefined) o.characterData = true;
    if (!o.childList && !o.attributes && !o.characterData) throw new TypeError("Failed to execute 'observe' on 'MutationObserver': The options object must set at least one of 'attributes', 'characterData', or 'childList' to true.");
    if ((o.attributeOldValue || o.attributeFilter) && !o.attributes) throw new TypeError("Failed to execute 'observe' on 'MutationObserver': The options object may only set 'attributeOldValue' to true when 'attributes' is true or not present.");
    if (o.characterDataOldValue && !o.characterData) throw new TypeError("Failed to execute 'observe' on 'MutationObserver': The options object may only set 'characterDataOldValue' to true when 'characterData' is true or not present.");
    if (o.attributeFilter) o.attributeFilter = [...o.attributeFilter].map(str);
    const state = watches.state.get(this);
    const old = state.regs.find(r => r.node === node);
    if (old) { old.removed = null; old.opts = o; }
    else state.regs.push({ node, opts: o });
    if (!state.owner.has(this)) {
      state.owner.add(this);
      observers.push(this);
    }
  }
  disconnect() { stopObserving(this); }
  takeRecords() {
    const state = watches.state.get(this), q = state.queue;
    state.queue = [];
    return mutationList(q);
  }
}
tag(MutationObserver, 'MutationObserver');
class MutationRecord { constructor() { illegal(); } }
tag(MutationRecord, 'MutationRecord');

// ------------------------------------------------------------- node lists
// A live list is a proxy over a function that computes its items; they hold
// until the tree changes. names(), if any, finds items by name.
const SELF_LIST = $.symbol('list'), ITEMS = $.symbol('items'), NAMES = $.symbol('names');
const LIST_HIDDEN = new Set([ITEMS, NAMES, SELF_LIST]);
const indexKey = k => { if (typeof k !== 'string' || k === '' || k.length > 10) return -1; const c = k.charCodeAt(0); if (c < 48 || c > 57) return -1; const n = Number(k); return n < 4294967295 && String(n) === k ? n : -1; };
const liveHandler = Object.assign(Object.create(null), {
  get(t, k, r) {
    if (k === ITEMS) return r === t[SELF_LIST] ? t[ITEMS] : undefined;
    const i = indexKey(k);
    if (i >= 0) return t[ITEMS]()[i];
    if (typeof k === 'string' && t[NAMES] && !(k in t)) return t[NAMES].get(k) || undefined;
    return Reflect.get(t, k, r);
  },
  has(t, k) { const i = indexKey(k); if (i >= 0) return i < t[ITEMS]().length; return k in t || (typeof k === 'string' && !!t[NAMES] && !!t[NAMES].get(k)); },
  set(t, k, v, r) {
    // A derived object can shadow a collection's virtual entries.
    if (r !== t[SELF_LIST]) return Reflect.set(t, k, v, r);
    if (indexKey(k) >= 0 || (typeof k === 'string' && t[NAMES] && !(k in t) && t[NAMES].get(k)))
      return t[NAMES]?.set ? t[NAMES].set(k, v) : false;
    return Reflect.set(t, k, v);
  },
  deleteProperty(t, k) { const i = indexKey(k); if (i >= 0) return i >= t[ITEMS]().length; if (typeof k === 'string' && t[NAMES] && !Object.hasOwn(t, k) && !(k in t) && t[NAMES].get(k)) return false; return Reflect.deleteProperty(t, k); },
  defineProperty(t, k, d) { if (indexKey(k) >= 0 || (typeof k === 'string' && t[NAMES] && !Object.hasOwn(t, k) && !(k in t) && t[NAMES].get(k))) return false; return Reflect.defineProperty(t, k, d); },
  ownKeys(t) { const out = t[ITEMS]().map((_, i) => String(i)); if (t[NAMES]) for (const n of t[NAMES].all()) if (!out.includes(n)) out.push(n); for (const k of Reflect.ownKeys(t)) if (!LIST_HIDDEN.has(k) && !out.includes(k)) out.push(k); return out; },
  getOwnPropertyDescriptor(t, k) {
    const i = indexKey(k);
    if (i >= 0) { const l = t[ITEMS](); return i < l.length ? { value: l[i], writable: !!(t[NAMES] && t[NAMES].set), enumerable: true, configurable: true } : undefined; }
    if (typeof k === 'string' && t[NAMES] && !Object.hasOwn(t, k) && !(k in t)) { const v = t[NAMES].get(k); if (v) return { value: v, writable: false, enumerable: !!t[NAMES].shown, configurable: true }; }
    if (LIST_HIDDEN.has(k)) return undefined;
    return Reflect.getOwnPropertyDescriptor(t, k);
  },
  preventExtensions() { return false; },
});
// Same-origin frames can borrow one another's methods. A proxy or an
// object inheriting from a real collection must not inherit its brand.
const liveList = (proto, compute, names, owner) => {
  let seen = -1, items = null;
  const t = Object.create(proto);
  hide(t, ITEMS, () => {
    const v = owner ? $.childVersion(owner) : $.version();
    if (v !== seen) {
      items = compute();
      seen = v;
      if (proto === NodeList.prototype || proto === HTMLCollection.prototype || proto === HTMLAllCollection.prototype)
        $.listSnapshot(t[SELF_LIST], items, t, liveHandler, v, owner || null);
    }
    return items;
  });
  hide(t, NAMES, names || null);
  const list = hide(t, SELF_LIST, new Proxy(t, liveHandler));
  if (proto === NodeList.prototype || proto === RadioNodeList.prototype) treeState.liveBrands.set(list, 'NodeList');
  if (proto === HTMLCollection.prototype || proto === HTMLFormControlsCollection.prototype ||
      proto === HTMLOptionsCollection.prototype) treeState.liveBrands.set(list, 'HTMLCollection');
  return list;
};
const itemsOf = t => { const f = t[ITEMS]; return f ? f() : null; };
class NodeList {
  constructor() { illegal(); }
  get length() { return treeState.liveBrands.get(this) === 'NodeList' ? itemsOf(this).length : $.count(this, true); }
  item(i) {
    const live = treeState.liveBrands.get(this) === 'NodeList';
    if (!live) $.count(this, true);
    need(1, arguments, "'item' on 'NodeList'");
    i = toULong(i);
    return (live ? itemsOf(this)[i] : this[i]) || null;
  }
}
const checkCollection = t => {
  if (treeState.liveBrands.get(t) !== 'HTMLCollection') throw new TypeError('Illegal invocation');
};
class HTMLCollection {
  constructor() { illegal(); }
  get length() { checkCollection(this); return itemsOf(this).length; }
  item(i) {
    checkCollection(this);
    need(1, arguments, "'item' on 'HTMLCollection'");
    i = toULong(i);
    return itemsOf(this)[i] || null;
  }
  namedItem(n) {
    checkCollection(this);
    need(1, arguments, "'namedItem' on 'HTMLCollection'");
    n = str(n);
    return byName(itemsOf(this), n);
  }
}
class HTMLAllCollection {
  constructor() { illegal(); }
  get length() { return itemsOf(this).length; }
  item(n = undefined) {
    if (n === undefined) return null;
    n = str(n);
    const i = indexKey(n);
    if (i >= 0) return itemsOf(this)[i] || null;
    return this[NAMES] ? this[NAMES].get(n) : null;
  }
  namedItem(n) { need(1, arguments, "'namedItem' on 'HTMLAllCollection'"); return this[NAMES] ? this[NAMES].get(str(n)) : null; }
}
const ARRAY = own({}, Array.prototype);
for (const m of ['entries', 'keys', 'values', 'forEach']) Object.defineProperty(NodeList.prototype, m, { value: ARRAY[m] || Array.prototype[m], writable: true, configurable: true, enumerable: true });
for (const C of [NodeList, HTMLCollection, HTMLAllCollection]) hide(C.prototype, Symbol.iterator, Array.prototype[Symbol.iterator]);
tag(NodeList, 'NodeList');
tag(HTMLCollection, 'HTMLCollection');
tag(HTMLAllCollection, 'HTMLAllCollection');
// A list that stays as it is.
const nodeList = a => $.list(a, NodeList.prototype, true);
const liveNodes = (compute, owner) => liveList(NodeList.prototype, compute, null, owner);
const byName = (items, k) => { if (k === '') return null; for (const e of items) if ($.attr(e, 'id') === k || ($.ns(e) === 0 && $.attr(e, 'name') === k)) return e; return null; };
const namesIn = items => { const out = []; for (const e of items) for (const n of [$.attr(e, 'id'), $.ns(e) === 0 ? $.attr(e, 'name') : null]) if (n && !out.includes(n)) out.push(n); return out; };
const collection = (compute, proto, owner) => {
  let self;
  const items = () => itemsOf(self);
  self = liveList(proto || HTMLCollection.prototype, compute, { get: k => byName(items(), k), all: () => namesIn(items()) }, owner);
  return self;
};
const query = (root, sel, all) => {
  const r = $.query(root, str(sel), all, docOf(root).compatMode === 'BackCompat');
  if (r === undefined) fail('SyntaxError', `Failed to execute 'querySelector${all ? 'All' : ''}' on '${root.constructor.name}': '${sel}' is not a valid selector.`);
  return r;
};
