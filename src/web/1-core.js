// The web platform prelude: DOM interfaces over native tree primitives.
const G = globalThis, $ = G.__ks;
delete G.__ks;
// The prelude keeps its own copies of what a page may replace.
const own = (f, o) => { for (const k of G.Object.getOwnPropertyNames(o)) if (typeof o[k] === 'function' || k === 'prototype') f[k] = o[k]; return f; };
const Object = own(v => G.Object(v), G.Object), JSON = own({}, G.JSON), Math = own({ PI: G.Math.PI }, G.Math);
const { Date, Map, Set, WeakMap, Promise, Proxy, Reflect, RegExp, String, Number, Array, Error, TypeError, Symbol, setTimeout, clearTimeout, structuredClone, queueMicrotask } = G;
const K = {}; // hooks called by the host, and shared internals
$.hooks(K);

const expose = (name, value) => Object.defineProperty(G, name, { value, writable: true, configurable: true, enumerable: false });
const tag = (cls, name) => {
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
const hide = (o, k, v) => { Object.defineProperty(o, k, { value: v, writable: true, configurable: true, enumerable: false }); return v; };
const str = v => (typeof v === 'string' ? v : String(v));
const lc = s => str(s).toLowerCase();

const CODES = { IndexSizeError: 1, HierarchyRequestError: 3, WrongDocumentError: 4, InvalidCharacterError: 5, NotFoundError: 8, NotSupportedError: 9, InvalidStateError: 11, SyntaxError: 12, InvalidAccessError: 15, SecurityError: 18, NetworkError: 19, AbortError: 20, QuotaExceededError: 22, TimeoutError: 23, DataCloneError: 25 };
class DOMException extends Error {
  constructor(message = '', name = 'Error') { super(message); hide(this, 'name', name); }
  get code() { return CODES[this.name] || 0; }
}
tag(DOMException, 'DOMException');
const fail = (name, msg) => { throw new DOMException(msg, name); };

// ---------------------------------------------------------------- events
const LIST = Symbol('listeners'), HAND = Symbol('handlers'), EV = Symbol('event');
class Event {
  constructor(type, init) {
    if (arguments.length === 0) throw new TypeError("Failed to construct 'Event': 1 argument required, but only 0 present.");
    init = init || {};
    hide(this, EV, { type: str(type), bubbles: !!init.bubbles, cancelable: !!init.cancelable, composed: !!init.composed, target: null, current: null, phase: 0, stop: false, now: false, prevented: false, passive: false, trusted: false, path: [], time: K.now ? K.now() : 0, related: null, dispatching: false });
  }
  get type() { return this[EV].type; }
  get bubbles() { return this[EV].bubbles; }
  get cancelable() { return this[EV].cancelable; }
  get composed() { return this[EV].composed; }
  get target() { return this[EV].target; }
  get srcElement() { return this[EV].target; }
  get currentTarget() { return this[EV].current; }
  get eventPhase() { return this[EV].phase; }
  get defaultPrevented() { return this[EV].prevented; }
  get isTrusted() { return this[EV].trusted; }
  get timeStamp() { return this[EV].time; }
  get returnValue() { return !this[EV].prevented; }
  set returnValue(v) { if (!v) this.preventDefault(); }
  get cancelBubble() { return this[EV].stop; }
  set cancelBubble(v) { if (v) this[EV].stop = true; }
  composedPath() { return this[EV].path.map(p => p[0]); }
  stopPropagation() { this[EV].stop = true; }
  stopImmediatePropagation() { this[EV].stop = true; this[EV].now = true; }
  preventDefault() { if (this[EV].cancelable && !this[EV].passive) this[EV].prevented = true; }
  initEvent(type, bubbles, cancelable) { const e = this[EV]; if (e.dispatching) return; e.type = str(type); e.bubbles = !!bubbles; e.cancelable = !!cancelable; }
}
tag(Event, 'Event');
for (const [k, v] of [['NONE', 0], ['CAPTURING_PHASE', 1], ['AT_TARGET', 2], ['BUBBLING_PHASE', 3]]) { Event[k] = v; Event.prototype[k] = v; }

// Event subclasses: each lists its init members and their defaults.
const DATA = Symbol('data');
const subEvent = (name, Base, fields, extra) => {
  const cls = ({ [name]: class extends Base {
    constructor(type, init) {
      super(type, init);
      const d = this[DATA] || hide(this, DATA, {});
      for (const k of Object.keys(fields)) d[k] = init && init[k] !== undefined ? init[k] : fields[k];
    }
  } })[name];
  for (const k of Object.keys(fields)) Object.defineProperty(cls.prototype, k, { get() { return this[DATA][k]; }, configurable: true, enumerable: true });
  if (extra) Object.defineProperties(cls.prototype, Object.getOwnPropertyDescriptors(extra));
  return tag(cls, name);
};
const CustomEvent = subEvent('CustomEvent', Event, { detail: null }, { initCustomEvent(t, b, c, d) { this.initEvent(t, b, c); this[DATA].detail = d; } });
const UIEvent = subEvent('UIEvent', Event, { view: null, detail: 0, sourceCapabilities: null });
const MODS = { ctrlKey: false, shiftKey: false, altKey: false, metaKey: false };
const modState = { getModifierState(k) { return !!({ Control: this.ctrlKey, Shift: this.shiftKey, Alt: this.altKey, Meta: this.metaKey })[k]; } };
const MouseEvent = subEvent('MouseEvent', UIEvent, { screenX: 0, screenY: 0, clientX: 0, clientY: 0, button: 0, buttons: 0, relatedTarget: null, movementX: 0, movementY: 0, ...MODS }, {
  ...modState,
  get x() { return this.clientX; }, get y() { return this.clientY; },
  get pageX() { return this.clientX + (G.scrollX || 0); }, get pageY() { return this.clientY + (G.scrollY || 0); },
  get offsetX() { const t = this.target; return t && t.getBoundingClientRect ? this.clientX - t.getBoundingClientRect().left - (t.clientLeft || 0) : this.clientX; },
  get offsetY() { const t = this.target; return t && t.getBoundingClientRect ? this.clientY - t.getBoundingClientRect().top - (t.clientTop || 0) : this.clientY; },
  get layerX() { return this.pageX; }, get layerY() { return this.pageY; },
  get which() { return this.button + 1; },
});
const PointerEvent = subEvent('PointerEvent', MouseEvent, { pointerId: 0, width: 1, height: 1, pressure: 0, tangentialPressure: 0, tiltX: 0, tiltY: 0, twist: 0, pointerType: '', isPrimary: false });
const WheelEvent = subEvent('WheelEvent', MouseEvent, { deltaX: 0, deltaY: 0, deltaZ: 0, deltaMode: 0 });
const DragEvent = subEvent('DragEvent', MouseEvent, { dataTransfer: null });
const KEY_PLACES = { DOM_KEY_LOCATION_STANDARD: 0, DOM_KEY_LOCATION_LEFT: 1, DOM_KEY_LOCATION_RIGHT: 2, DOM_KEY_LOCATION_NUMPAD: 3 };
const KeyboardEvent = subEvent('KeyboardEvent', UIEvent, { key: '', code: '', location: 0, repeat: false, isComposing: false, keyCode: 0, charCode: 0, which: 0, ...MODS }, modState);
const InputEvent = subEvent('InputEvent', UIEvent, { data: null, inputType: '', isComposing: false, dataTransfer: null }, { getTargetRanges() { return []; } });
for (const o of [KeyboardEvent, KeyboardEvent.prototype]) for (const k of Object.keys(KEY_PLACES)) Object.defineProperty(o, k, { value: KEY_PLACES[k], enumerable: true });
const FocusEvent = subEvent('FocusEvent', UIEvent, { relatedTarget: null });
const SubmitEvent = subEvent('SubmitEvent', Event, { submitter: null });
subEvent('CompositionEvent', UIEvent, { data: '' });
subEvent('TouchEvent', UIEvent, { touches: [], targetTouches: [], changedTouches: [], ...MODS });
subEvent('ClipboardEvent', Event, { clipboardData: null });
subEvent('AnimationEvent', Event, { animationName: '', elapsedTime: 0, pseudoElement: '' });
subEvent('TransitionEvent', Event, { propertyName: '', elapsedTime: 0, pseudoElement: '' });
const ErrorEvent = subEvent('ErrorEvent', Event, { message: '', filename: '', lineno: 0, colno: 0, error: null });
const PromiseRejectionEvent = subEvent('PromiseRejectionEvent', Event, { promise: null, reason: undefined });
const MessageEvent = subEvent('MessageEvent', Event, { data: null, origin: '', lastEventId: '', source: null, ports: [] });
const ProgressEvent = subEvent('ProgressEvent', Event, { lengthComputable: false, loaded: 0, total: 0 });
const PopStateEvent = subEvent('PopStateEvent', Event, { state: null });
const HashChangeEvent = subEvent('HashChangeEvent', Event, { oldURL: '', newURL: '' });
const StorageEvent = subEvent('StorageEvent', Event, { key: null, oldValue: null, newValue: null, url: '', storageArea: null });
subEvent('PageTransitionEvent', Event, { persisted: false });
subEvent('BeforeUnloadEvent', Event, {});
subEvent('CloseEvent', Event, { wasClean: false, code: 0, reason: '' });
subEvent('ToggleEvent', Event, { oldState: '', newState: '' });
subEvent('FormDataEvent', Event, { formData: null });
subEvent('MediaQueryListEvent', Event, { media: '', matches: false });
subEvent('DeviceOrientationEvent', Event, { alpha: null, beta: null, gamma: null, absolute: false });
subEvent('DeviceMotionEvent', Event, { acceleration: null, accelerationIncludingGravity: null, rotationRate: null, interval: 0 });
const TextEvent = subEvent('TextEvent', UIEvent, { data: '' });
subEvent('SecurityPolicyViolationEvent', Event, {});

const report = e => {
  if (K.reporting) return;
  K.reporting = true;
  try {
    const ev = new ErrorEvent('error', { cancelable: true, message: e && e.message !== undefined ? 'Uncaught ' + (e.name || 'Error') + ': ' + e.message : 'Uncaught ' + String(e), error: e });
    ev[EV].trusted = true;
    G.dispatchEvent(ev);
    if (!ev.defaultPrevented) $.report(e);
  } finally { K.reporting = false; }
};
K.report = report;
K.rejected = (promise, reason) => {
  const ev = new PromiseRejectionEvent('unhandledrejection', { cancelable: true, promise, reason });
  ev[EV].trusted = true;
  G.dispatchEvent(ev);
  if (!ev.defaultPrevented) $.report(reason);
};

// An inline on* attribute compiles on first use.
const inlineHandler = (node, type) => {
  if (!$.isNode(node) || $.kind(node) !== 1) return null;
  const src = $.attr(node, 'on' + type);
  if (src === null) return null;
  const cache = node[HAND] || hide(node, HAND, {});
  const key = '@' + type;
  if (!cache[key] || cache[key].src !== src) {
    let fn = null;
    try { fn = new Function('event', src); } catch (e) { report(e); }
    cache[key] = { src, fn };
  }
  return cache[key].fn;
};
const handlerOf = (t, type) => {
  const h = t[HAND];
  if (h && type in h) return h[type];
  if (t === G) { const b = G.document && G.document.body; if (b && ['load', 'resize', 'scroll', 'error', 'hashchange', 'popstate', 'unload', 'beforeunload', 'message'].includes(type)) return inlineHandler(b, type); return null; }
  return inlineHandler(t, type);
};
const invoke = (ev, t, capture, phase) => {
  const e = ev[EV];
  e.current = t;
  e.phase = phase;
  const map = t[LIST];
  const arr = map && map.get(e.type);
  if (arr) {
    for (const l of arr.slice()) {
      if (l.gone || l.capture !== capture) continue;
      if (l.once) removeListener(t, e.type, l);
      const prev = G.event;
      if (t !== G || true) K.currentEvent = ev;
      e.passive = !!l.passive;
      try {
        if (typeof l.cb === 'function') l.cb.call(t, ev);
        else if (l.cb && typeof l.cb.handleEvent === 'function') l.cb.handleEvent(ev);
      } catch (x) { report(x); }
      e.passive = false;
      K.currentEvent = prev;
      if (e.now) return;
    }
  }
  if (!capture) {
    const fn = handlerOf(t, e.type);
    if (typeof fn === 'function') {
      try {
        const r = t === G && e.type === 'error' ? fn.call(t, ev.message, ev.filename, ev.lineno, ev.colno, ev.error) : fn.call(t, ev);
        if (r === false && e.type !== 'error') ev.preventDefault();
        else if (r === true && e.type === 'error') ev.preventDefault();
      } catch (x) { report(x); }
    }
  }
};
const removeListener = (t, type, l) => {
  l.gone = true;
  const arr = t[LIST].get(type);
  const i = arr.indexOf(l);
  if (i >= 0) arr.splice(i, 1);
};
// Dispatch with capture, target and bubble phases. Returns !defaultPrevented.
const dispatch = (target, ev) => {
  const e = ev[EV];
  e.dispatching = true;
  const path = [];
  let t = target, shown = target;
  while (t) {
    path.push([t, shown]);
    if ($.isNode(t)) {
      const p = $.parent(t);
      if (p) { t = p; continue; }
      const k = $.kind(t);
      if (k === 11) {
        const host = $.hostOf(t);
        if (!host || !e.composed) break;
        shown = host;
        t = host;
        continue;
      }
      t = k === 9 && t === G.document && e.type !== 'load' ? G : null;
    } else t = t[K.PARENT] || null;
  }
  e.path = path;
  for (let i = path.length - 1; i > 0 && !e.stop; i--) {
    e.target = path[i][1];
    invoke(ev, path[i][0], true, path[i][0] === path[i][1] ? 2 : 1);
  }
  e.target = target;
  if (!e.stop) invoke(ev, target, true, 2);
  if (!e.stop) invoke(ev, target, false, 2);
  for (let i = 1; i < path.length && !e.stop; i++) {
    const atHost = path[i][0] === path[i][1];
    if (!e.bubbles && !atHost) continue;
    e.target = path[i][1];
    invoke(ev, path[i][0], false, atHost ? 2 : 3);
  }
  e.target = shown;
  if (path.length) e.target = path[path.length - 1][1] === shown && shown !== target ? shown : target;
  e.phase = 0;
  e.current = null;
  e.stop = e.now = false;
  e.dispatching = false;
  return !e.prevented;
};
K.PARENT = Symbol('event parent');
// Dispatch a browser-generated event.
const fire = (target, ev) => { ev[EV].trusted = true; return dispatch(target, ev); };
const fireSimple = (target, type, bubbles, cancelable) => fire(target, new Event(type, { bubbles: !!bubbles, cancelable: !!cancelable }));

class EventTarget {
  addEventListener(type, cb, opts) {
    if (cb === null || cb === undefined) return;
    const t = this || G;
    const o = typeof opts === 'object' && opts ? opts : { capture: !!opts };
    if (o.signal && o.signal.aborted) return;
    const map = t[LIST] || hide(t, LIST, new Map());
    const key = str(type);
    let arr = map.get(key);
    if (!arr) map.set(key, arr = []);
    const capture = !!o.capture;
    if (arr.some(l => l.cb === cb && l.capture === capture)) return;
    const l = { cb, capture, once: !!o.once, passive: !!o.passive, gone: false };
    arr.push(l);
    if (o.signal) o.signal.addEventListener('abort', () => { if (!l.gone) removeListener(t, key, l); });
  }
  removeEventListener(type, cb, opts) {
    const t = this || G;
    const map = t[LIST];
    const arr = map && map.get(str(type));
    if (!arr) return;
    const capture = typeof opts === 'object' && opts ? !!opts.capture : !!opts;
    const l = arr.find(x => x.cb === cb && x.capture === capture);
    if (l) removeListener(t, str(type), l);
  }
  dispatchEvent(ev) {
    if (!(ev instanceof Event)) throw new TypeError("Failed to execute 'dispatchEvent' on 'EventTarget': parameter 1 is not of type 'Event'.");
    if (ev[EV].dispatching) fail('InvalidStateError', 'The event is already being dispatched.');
    ev[EV].trusted = false;
    const t = this || G;
    // A synthetic click still activates controls.
    if (ev.type === 'click' && ev instanceof MouseEvent && $.isNode(t) && $.kind(t) === 1) return K.click(t, ev);
    return dispatch(t, ev);
  }
}
tag(EventTarget, 'EventTarget');
const ON = ['abort', 'animationend', 'animationiteration', 'animationstart', 'animationcancel', 'beforeinput', 'blur', 'cancel', 'change', 'click', 'close', 'contextmenu', 'copy', 'cut', 'dblclick', 'drag', 'dragend', 'dragenter', 'dragleave', 'dragover', 'dragstart', 'drop', 'error', 'focus', 'focusin', 'focusout', 'input', 'invalid', 'keydown', 'keypress', 'keyup', 'load', 'loadend', 'loadstart', 'mousedown', 'mouseenter', 'mouseleave', 'mousemove', 'mouseout', 'mouseover', 'mouseup', 'paste', 'pointercancel', 'pointerdown', 'pointerenter', 'pointerleave', 'pointermove', 'pointerout', 'pointerover', 'pointerup', 'progress', 'reset', 'resize', 'scroll', 'select', 'submit', 'toggle', 'touchcancel', 'touchend', 'touchmove', 'touchstart', 'transitionend', 'transitionrun', 'transitionstart', 'transitioncancel', 'wheel'];
const onHandlers = (proto, names) => {
  for (const n of names) Object.defineProperty(proto, 'on' + n, {
    get() { return handlerOf(this, n) || null; },
    set(v) { const h = this[HAND] || hide(this, HAND, {}); h[n] = typeof v === 'function' || (v && typeof v === 'object') ? v : null; },
    configurable: true, enumerable: true,
  });
};

// ------------------------------------------------------- mutation records
let observers = [];
const pendingObservers = new Set();
const notify = rec => {
  for (const o of observers) {
    for (const r of o._regs) {
      if (r.node !== rec.target && !(r.opts.subtree && $.contains(r.node, rec.target))) continue;
      const p = r.opts;
      if (rec.type === 'childList' && !p.childList) continue;
      if (rec.type === 'attributes') {
        if (!(p.attributes || (p.attributes === undefined && (p.attributeOldValue || p.attributeFilter)))) continue;
        if (p.attributeFilter && !p.attributeFilter.includes(rec.attributeName)) continue;
      }
      if (rec.type === 'characterData' && !(p.characterData || (p.characterData === undefined && p.characterDataOldValue))) continue;
      const keepOld = rec.type === 'attributes' ? p.attributeOldValue : p.characterDataOldValue;
      o._queue.push(keepOld ? rec : { ...rec, oldValue: null });
      pendingObservers.add(o);
      if (!K.moScheduled) {
        K.moScheduled = true;
        queueMicrotask(() => {
          K.moScheduled = false;
          const list = [...pendingObservers];
          pendingObservers.clear();
          for (const ob of list) {
            const q = ob.takeRecords();
            if (q.length) try { ob._cb.call(ob, q, ob); } catch (e) { report(e); }
          }
        });
      }
      break;
    }
  }
};
const record = (type, target, x) => {
  if (observers.length === 0) return;
  notify({ type, target, addedNodes: x.added || nodeList([]), removedNodes: x.removed || nodeList([]), previousSibling: x.prev || null, nextSibling: x.next || null, attributeName: x.name || null, attributeNamespace: null, oldValue: x.old === undefined ? null : x.old });
};
class MutationObserver {
  constructor(cb) { if (typeof cb !== 'function') throw new TypeError('MutationObserver callback is not a function'); hide(this, '_cb', cb); hide(this, '_regs', []); hide(this, '_queue', []); }
  observe(node, opts) {
    opts = opts || {};
    if (!opts.childList && !opts.attributes && !opts.characterData && !opts.attributeOldValue && !opts.attributeFilter && !opts.characterDataOldValue) throw new TypeError("The options object must set at least one of 'attributes', 'characterData', or 'childList' to true.");
    this._regs = this._regs.filter(r => r.node !== node);
    this._regs.push({ node, opts: { ...opts } });
    if (!observers.includes(this)) observers.push(this);
  }
  disconnect() { this._regs = []; this._queue = []; observers = observers.filter(o => o !== this); }
  takeRecords() { const q = this._queue; this._queue = []; return q; }
}
tag(MutationObserver, 'MutationObserver');
tag(class MutationRecord {}, 'MutationRecord');

// ------------------------------------------------------------- node lists
class NodeList { item(i) { return this[i] || null; } }
class HTMLCollection { item(i) { return this[i] || null; } namedItem(n) { for (const e of this) if (e.id === n || $.attr(e, 'name') === n) return e; return null; } }
for (const C of [NodeList, HTMLCollection]) {
  for (const m of ['entries', 'keys', 'values', 'forEach']) if (C === NodeList || m === 'values') hide(C.prototype, m, Array.prototype[m]);
  hide(C.prototype, Symbol.iterator, Array.prototype[Symbol.iterator]);
}
tag(NodeList, 'NodeList');
tag(HTMLCollection, 'HTMLCollection');
const nodeList = a => Object.setPrototypeOf(a, NodeList.prototype);
const collection = a => Object.setPrototypeOf(a, HTMLCollection.prototype);
const query = (root, sel, all) => {
  const r = $.query(root, str(sel), all);
  if (r === undefined) fail('SyntaxError', `Failed to execute 'querySelector${all ? 'All' : ''}' on '${root.constructor.name}': '${sel}' is not a valid selector.`);
  return r;
};
