// -------------------------------------------------------------- window
K.readyState = 'loading';
K.url = 'about:blank';
K.siteURL = () => (/^about:/.test(K.url) && embedder ? embedder.siteURL() : K.url);
K.origin = Date.now();
// Durations and frame times share the timer clock. The wall clock and
// user replacements of Date.now affect neither the origin nor the rate.
let originTicks = $.clockTicks();
K.now = () => ($.clockTicks() - originTicks) / 10;
K.baseURL = () => { const own = K.base || K.url; const b = G.document && $.query(G.document, 'base[href]', false); if (b) try { return new URL($.attr(b, 'href'), own).href; } catch {} return own; };
class Window extends EventTarget {}
tag(Window, 'Window');
Object.setPrototypeOf(G, Window.prototype);
// Isolated globals inherit from this window. Create its listener map before
// the first registration so a capture listener cannot shadow it on an overlay.
hide(G, LIST, new Map());
const WINDOW_EVENTS = ['afterprint', 'beforeprint', 'hashchange', 'popstate', 'beforeunload', 'unload', 'pagehide', 'pagereveal', 'pageshow', 'pageswap', 'message', 'messageerror', 'storage', 'unhandledrejection', 'rejectionhandled', 'online', 'offline', 'languagechange'];
onHandlers(G, [...ON, ...WINDOW_EVENTS]);
// With a touch screen, what it does has handlers too.
const touchHandlers = () => { for (const p of [G, Document.prototype, HTMLElement.prototype, SVGElement.prototype, MathMLElement.prototype]) onHandlers(p, ON_TOUCH); onHandlers(G, ['orientationchange']); };
onHandlers(G.HTMLBodyElement.prototype, WINDOW_EVENTS);
// The VM checks these private live collections before entering a native
// DOM method. The collector compacts ranges and iterators in place
// after tracing their owning wrappers and any current selection.
// The last flag says an ID write may retarget a custom form control.
const domWatch = [observers, ranges, iterators, customs, false, false];
let document = $.document();
K.document = document;
const roGetter = (n, get) => {
  const fn = function () { checkGlobal(this); return get(this); };
  _defProp(fn, 'name', { value: 'get ' + n, configurable: true });
  return _defProp(G, n, { get: fn, configurable: true, enumerable: true });
};
const getter = (n, get, set) => {
  const gfn = function () { checkGlobal(this); return get(this); };
  _defProp(gfn, 'name', { value: 'get ' + n, configurable: true });
  const sfn = set ? function (v) { checkGlobal(this); set(v, this); } : function (v) { checkGlobal(this); _defProp(this == null ? G : this, n, { value: v, writable: true, enumerable: true, configurable: true }); };
  _defProp(sfn, 'name', { value: 'set ' + n, configurable: true });
  return _defProp(G, n, { get: gfn, set: sfn, configurable: true, enumerable: true });
};
const exposeEnum = (name, value) => _defProp(G, name, { value, writable: true, configurable: true, enumerable: true });
const selfOf = () => G;
roGetter('window', selfOf);
roGetter('document', () => document);
roGetter('top', selfOf);
$.lowerDOM(domWatch, Document.prototype.createElement, Node.prototype.appendChild,
  Element.prototype.append, Object.getOwnPropertyDescriptor(Node.prototype, 'textContent').set,
  Object.getOwnPropertyDescriptor(NodeList.prototype, 'length').get,
  Object.getOwnPropertyDescriptor(HTMLCollection.prototype, 'length').get,
  Element.prototype.setAttribute, Object.getOwnPropertyDescriptor(Element.prototype, 'className').set,
  Object.getOwnPropertyDescriptor(Element.prototype, 'id').set,
  Object.getOwnPropertyDescriptor(TypedArray.prototype, 'length').get,
  Object.getOwnPropertyDescriptor(G, 'document').get,
  Object.getOwnPropertyDescriptor(Node.prototype, 'firstChild').get,
  Object.getOwnPropertyDescriptor(Node.prototype, 'nodeType').get,
  Object.getOwnPropertyDescriptor(Node.prototype, 'nextSibling').get,
  Object.getOwnPropertyDescriptor(Node.prototype, 'parentNode').get,
  Object.getOwnPropertyDescriptor(Node.prototype, 'lastChild').get,
  Object.getOwnPropertyDescriptor(Node.prototype, 'previousSibling').get,
  Object.getOwnPropertyDescriptor(Element.prototype, 'shadowRoot').get,
  Object.getOwnPropertyDescriptor(Node.prototype, 'nodeName').get,
  Object.getOwnPropertyDescriptor(Element.prototype, 'tagName').get);
for (const n of ['self', 'frames', 'parent']) getter(n, selfOf);
// Elements are reachable from the global scope by id (and some by name).
const wpNamed = k => {
  if (typeof k !== 'string' || k === '' || !_hasOwn.call(G, 'document')) return null;
  const framed = K.frameCount() && K.frameElements().find(f => $.attr(f, 'name') === k);
  if (framed) return K.frameWindow(framed);
  if (!$.hasName(k)) return null;
  const esc = CSS.escape(k);
  return $.query(document, `#${esc}`, false) || $.query(document, `:is(form,img,embed,object)[name="${esc}"]`, false);
};
const wpTarget = Object.create(EventTarget.prototype);
Object.defineProperty(wpTarget, Symbol.toStringTag, { value: 'WindowProperties', writable: false, enumerable: false, configurable: true });
let wpProxy;
wpProxy = new Proxy(wpTarget, Object.assign(Object.create(null), {
  getPrototypeOf() { return EventTarget.prototype; },
  setPrototypeOf(t, p) { return p === EventTarget.prototype; },
  isExtensible() { return true; },
  preventExtensions() { return false; },
  defineProperty() { return false; },
  deleteProperty() { return false; },
  ownKeys() { return [Symbol.toStringTag]; },
  getOwnPropertyDescriptor(t, k) {
    if (k === Symbol.toStringTag) return Reflect.getOwnPropertyDescriptor(t, k);
    if (typeof k !== 'string' || k in EventTarget.prototype) return undefined;
    const v = wpNamed(k);
    return v ? { value: v, writable: true, enumerable: false, configurable: true } : undefined;
  },
  has(t, k) {
    if (k === Symbol.toStringTag || k in EventTarget.prototype) return true;
    return typeof k === 'string' && wpNamed(k) !== null;
  },
  get(t, k, r) {
    if (k === Symbol.toStringTag || k in EventTarget.prototype) return Reflect.get(t, k, r);
    return typeof k === 'string' ? (wpNamed(k) ?? undefined) : undefined;
  },
  set(t, k, v, r) {
    if (r === wpProxy) {
      if (k === '__proto__') {
        if (v !== EventTarget.prototype) throw new TypeError('Cannot set prototype of WindowProperties');
        return true;
      }
      return false;
    }
    if (k === Symbol.toStringTag || k in EventTarget.prototype) return Reflect.set(EventTarget.prototype, k, v, r);
    if (r === null || (typeof r !== 'object' && typeof r !== 'function')) return false;
    const d = Reflect.getOwnPropertyDescriptor(r, k);
    if (d) {
      if ('get' in d || 'set' in d) return d.set ? (d.set.call(r, v), true) : false;
      if (!d.writable) return false;
      return Reflect.defineProperty(r, k, { value: v });
    }
    return Reflect.defineProperty(r, k, { value: v, writable: true, enumerable: true, configurable: true });
  },
}));
Object.setPrototypeOf(Window.prototype, wpProxy);
const vp = () => $.viewport();
getter('innerWidth', () => $.viewport(true)[0]); getter('innerHeight', () => $.viewport(true)[1]); getter('outerWidth', () => vp()[0]); getter('outerHeight', () => vp()[1]);
getter('scrollX', () => vp()[2]); getter('scrollY', () => vp()[3]); getter('pageXOffset', () => vp()[2]); getter('pageYOffset', () => vp()[3]); getter('devicePixelRatio', () => vp()[4]);
getter('screenX', () => 0); getter('screenY', () => 0); getter('screenLeft', () => 0); getter('screenTop', () => 0); getter('length', () => K.frameCount()); roGetter('closed', () => !!(K.left || K.closing || (localPopup && embedder.popupClosed($.embedder()[1]))));
getter('event', () => K.currentEvent);
getter('origin', () => K.originHere()); roGetter('isSecureContext', () => /^(https|wss|file):|^http:\/\/(localhost|127\.|\[::1\]|[^/:]*\.localhost[:/])/.test(/^(about|blob|data):/.test(K.url) ? (embedder ? embedder.siteURL() : K.base || 'https:') : K.url));
roGetter('frameElement', () => (K.frameParent && !K.left && sameDomain(K.frameParent) ? K.frameParent.elementAt(K.framePlace) : null));
getter('opener', () => K.opener && !K.gone.has('opener') ?
  (localPopup && !embedder.left ? embedder.window() : windowFor('opener', K.opener)) : null);
let windowName = '', windowStatus = '';
// A popup's name belongs to its browsing context, not to one document.
// The opener keeps it for popups that share its engine.
const windowNameNow = () => (localPopup ? embedder.popupName($.embedder()[1]) : windowName);
getter('name', () => (K.closing ? '' : windowNameNow()), v => { windowName = str(v); if (localPopup) embedder.setPopupName($.embedder()[1], windowName); });
getter('status', () => windowStatus, v => { windowStatus = str(v); });
const screenSize = () => (K.frameParent ? K.frameParent.screenSize() : vp());
K.screenSize = screenSize;
const screenObj = { get width() { return screenSize()[0]; }, get height() { return screenSize()[1]; }, get availWidth() { return screenSize()[0]; }, get availHeight() { return screenSize()[1]; }, colorDepth: 24, pixelDepth: 24, orientation: { type: 'landscape-primary', angle: 0, addEventListener() {} } };
getter('screen', () => screenObj);
// Page scale clips a smaller window out of the layout viewport. Keep it
// separate from devicePixelRatio and CSS pixels used by layout.
const visual = { x:0, y:0, scale:1 };
const visualViewportObj = new EventTarget();
getter('visualViewport', () => visualViewportObj);
// The console: what counts and times is kept here.
{
  // Wrap the native methods once per window. Mutating the shared console
  // would capture the previous frame's counters and timer callbacks.
  const c = own({}, G.console), say = {}, counts = new Map(), timers = new Map();
  expose('console', c);
  for (const k of ['count', 'timeEnd', 'log', 'warn']) { const f = c[k]; say[k] = (...a) => f.apply(c, a); }
  const named = l => (l === undefined ? 'default' : str(l));
  const took = l => { const ms = performance.now() - timers.get(l); return `${l}: ${ms >= 1000 ? (ms / 1000).toFixed(3) + ' s' : ms.toFixed(3).replace(/\.?0+$/, '') + ' ms'}`; };
  const more = {
    count(label = undefined) { label = named(label); counts.set(label, (counts.get(label) || 0) + 1); say.count(`${label}: ${counts.get(label)}`); },
    countReset(label = undefined) { label = named(label); if (counts.has(label)) counts.set(label, 0); else say.warn(`Count for '${label}' does not exist`); },
    time(label = undefined) { label = named(label); if (timers.has(label)) say.warn(`Timer '${label}' already exists`); else timers.set(label, performance.now()); },
    timeLog(label = undefined, ...data) { label = named(label); if (timers.has(label)) say.log(took(label), ...data); else say.warn(`Timer '${label}' does not exist`); },
    timeEnd(label = undefined) { label = named(label); if (timers.has(label)) { say.timeEnd(took(label)); timers.delete(label); } else say.warn(`Timer '${label}' does not exist`); },
    timeStamp() {}, profile() {}, profileEnd() {},
    context() { return G.console; },
    createTask(name) { if (typeof name !== 'string' || !name) throw new TypeError('First argument must be a non-empty string.'); return { run(f) { return f(); } }; },
  };
  for (const k of Object.keys(more)) c[k] = more[k];
  c.memory = { jsHeapSizeLimit: 2248146944, totalJSHeapSize: 10000000, usedJSHeapSize: 10000000 };
  for (const k of Object.getOwnPropertyNames(c)) Object.defineProperty(c, k, { enumerable: true });
  Object.setPrototypeOf(c, Object.create(Object.prototype));
  Object.defineProperty(c, Symbol.toStringTag, { value: 'console', configurable: true });
}
roGetter('crossOriginIsolated', () => !!K.crossOriginIsolated);
const navigatorLanguages = Object.freeze(['en-US']);
class Navigator {
  constructor() { illegal(); }
  get userAgent() { return K.userAgent || 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/140.0.0.0 Safari/537.36'; }
  get appVersion() { return this.userAgent.slice(8); }
  get platform() { return 'Linux x86_64'; }
  get vendor() { if (!(this instanceof Navigator)) throw new TypeError('Illegal invocation'); return 'Google Inc.'; }
  get language() { return 'en-US'; }
  get languages() { if (!(this instanceof Navigator)) throw new TypeError('Illegal invocation'); return navigatorLanguages; }
  get onLine() { return !K.offline; }
  // No such setting, and no Sec-GPC header.
  get globalPrivacyControl() { if (!(this instanceof Navigator)) throw new TypeError('Illegal invocation'); return false; }
  get cookieEnabled() { return true; }
  get hardwareConcurrency() { return 4; }
  get maxTouchPoints() { if (!(this instanceof Navigator)) throw new TypeError('Illegal invocation'); return K.touchPoints || 0; }
  get webdriver() { if (!(this instanceof Navigator)) throw new TypeError('Illegal invocation'); return true; }
  get product() { return 'Gecko'; }
  get appName() { return 'Netscape'; }
  get appCodeName() { return 'Mozilla'; }
  get doNotTrack() { return null; }
  get plugins() { return []; }
  get mimeTypes() { return []; }
  get clipboard() { return { writeText(t) { K.clip = str(t); return Promise.resolve(); }, readText() { return Promise.resolve(K.clip || ''); } }; }
  get permissions() { return { query() { return Promise.resolve({ state: 'prompt', addEventListener() {} }); } }; }
  sendBeacon(u, b) { const url = resolveURL(usv(str(u))); if (!url || !/^https?$/.test(url.scheme)) throw new TypeError("Failed to execute 'sendBeacon' on 'Navigator': Beacons are only supported over HTTP(S)."); G.fetch(hrefOf(url), { method: 'POST', body: b }).catch(() => {}); return true; }
  vibrate() { return false; }
  javaEnabled() { return false; }
}
tag(Navigator, 'Navigator');
const navigatorObj = Object.create(Navigator.prototype);
roGetter('navigator', () => navigatorObj);
getter('clientInformation', () => navigatorObj);
Object.defineProperty(G, 'getSelection', { value: { getSelection() { if (this !== undefined && this !== null && this !== G && !(this instanceof Window)) throw new TypeError('Illegal invocation'); return theSelection; } }.getSelection, writable: true, configurable: true, enumerable: true });
expose('getComputedStyle', function getComputedStyle(el, pseudo = null) {
  if (!$.isNode(el) || $.kind(el) !== 1) throw new TypeError("Failed to execute 'getComputedStyle' on 'Window': parameter 1 is not of type 'Element'.");
  const name = pseudo ? str(pseudo).replace(/^:+/, '') : '';
  // Only the pseudo-element name is ASCII case-insensitive.
  const paren = /^(highlight|view-transition-[a-z-]+)\(/i.exec(name);
  const pe = paren ? lc(paren[1]) + name.slice(paren[1].length) : lc(name);
  return COMPUTED.style(el, pe);
});
Object.defineProperty(G, 'getComputedStyle', { enumerable: true });
const raf = new Map(), rafOff = new Set();
// The platform's own steps for a next frame, which no script can cancel.
let frameSteps = [];
let rafSeq = 0, presented = 1;
// A positive number identifies a completed frame with a successor due.
K.captureFrame = () => K.rafOn ? presented : 0;
// A rendering of the document; nothing is rendered while it is held back.
K.paintTiming = () => {
  if (!(K.paintPending() || K.lcpPending()) || document.visibilityState !== 'visible' || heldBack()) return;
  if (K.paintPending()) K.notePaint();
  K.noteLargestPaint();
};
// Does something in the head keep the page from being shown yet?
const heldBack = () => {
  if (K.readyState === 'complete' || !document.head) return false;
  for (const n of $.kids(document.head, true)) {
    if ($.ns(n) !== 0 || !lc($.attr(n, 'blocking') || '').split(WS).includes('render')) continue;
    const t = $.name(n);
    if (t === 'script') { if (lc($.attr(n, 'type') || '') === 'module') return true; continue; }
    if (t !== 'link' || K.readyState !== 'loading' || !lc($.attr(n, 'rel') || '').split(WS).includes('expect')) continue;
    const m = $.attr(n, 'media'), h = resolved($.attr(n, 'href') || '');
    if (m && !matchMedia(m).matches) continue;
    const at = h === null ? -1 : h.indexOf('#');
    if (at < 0 || h.slice(0, at) !== document.URL.split('#')[0]) continue;
    let id = h.slice(at + 1);
    try { id = decodeURIComponent(id); } catch { /* as it is */ }
    if (id && !document.getElementById(id)) return true;
  }
  return false;
};
// A callback that queues the next frame has already spent part of the
// interval sampling styles and running script. Count that time once.
let inFrame = false, rafDue = 0;
const showFrame = () => {
  if (heldBack()) { setTimeout(showFrame, 8); return; }
  K.rafOn = false;
  K.motionFrame();
  const l = [...raf], t = motionNow();
  raf.clear();
  rafOff.clear();
  inFrame = true;
  try {
    K.flushAutofocus();
    K.checkMedia();
    K.advanceScrolls(t);
    if (videoPresentations.size) presentVideos();
    for (const [id, f] of l) {
      if (rafOff.has(id)) continue;
      try { f(t); } catch (e) { report(e); }
      $.checkpoint();
    }
    const steps = frameSteps;
    frameSteps = [];
    for (const step of steps) step();
    K.frame();
    presented++;
  } finally { inFrame = false; }
};
const scheduleFrame = () => {
  if (!K.rafOn) {
    K.rafOn = true;
    const now = K.now(), step = 1000 / 60;
    rafDue = inFrame && rafDue > 0 ? Math.max(now + 1, rafDue + step) : now + step;
    setTimeout(showFrame, Math.max(1, Math.round(rafDue - now)));
  }
};
K.nextFrame = step => { frameSteps.push(step); scheduleFrame(); };
K.captureFlush = () => { for (let i = 0; i < 2 && K.rafOn; i++) showFrame(); };
expose('requestAnimationFrame', cb => {
  const id = ++rafSeq;
  raf.set(id, cb);
  scheduleFrame();
  return id;
});
expose('cancelAnimationFrame', id => { raf.delete(id); rafOff.add(id); });
expose('requestIdleCallback', cb => setTimeout(() => cb({ didTimeout: false, timeRemaining: () => 50 }), 1));
expose('cancelIdleCallback', id => clearTimeout(id));
expose('reportError', function reportError(e) {
  if (!arguments.length) throw new TypeError('reportError requires an argument');
  report(e, true);
});
// What postMessage of a window was asked: [origin, objects to move].
const postArgs = (args, what) => {
  need(1, args, "'postMessage' on 'Window'");
  let target = '/', transfer = [];
  const [, o, list] = args;
  if (args.length >= 3 || (o !== undefined && o !== null && typeof o !== 'object' && typeof o !== 'function')) { target = usv(str(o)); transfer = transferList(list); }
  else if (o !== undefined && o !== null) { if (o.targetOrigin !== undefined) target = usv(str(o.targetOrigin)); transfer = transferList(o.transfer); }
  if (target !== '*' && target !== '/') { try { target = new URL(target).origin; } catch { fail('SyntaxError', `Failed to execute 'postMessage' on 'Window': Invalid target origin '${target}' in a call to 'postMessage'.`); } }
  return [target === '/' ? K.originHere() : target, transfer];
};
expose('postMessage', function postMessage(message, options) {
  const [target, transfer] = postArgs(arguments), source = $.incumbent(K.invokeListener), record = serialize(message, transfer), origin = K.originHere();
  // A saved window can outlive its document. Transfer the payload at
  // send time, but only a fully active target can receive the event.
  if (K.left) return;
  queueTask(() => {
    if (!K.left && (target === '*' || target === K.originHere())) deliver(G, record, { origin, source });
  }, 'postMessage');
});
expose('alert', m => { if (K.may('modals')) $.dialog('alert', m === undefined ? '' : str(m), ''); });
expose('confirm', m => K.may('modals') && $.dialog('confirm', m === undefined ? '' : str(m), '') !== null);
expose('prompt', (m, d) => (K.may('modals') ? $.dialog('prompt', m === undefined ? '' : str(m), d === undefined ? '' : str(d)) : null));
expose('print', function print() { checkGlobal(this); });
expose('stop', function stop() { checkGlobal(this); K.stopLoading(); });
expose('focus', function focus() { checkGlobal(this); K.focusWindow(); });
expose('blur', function blur() { checkGlobal(this); });
K.closeTop = () => {
  if (K.frameParent) return K.frameParent.closeTop();
  // Only a window another one opened is sure to close.
  if (K.opener) {
    if (K.closing) return;
    K.closing = true;
    // The host may not have seated this popup yet: ask through its opener.
    if (localPopup && !embedder.left && embedder.closePopup($.embedder()[1])) return;
  }
  $.post('close', '{}');
};
expose('close', function () {
  // A child can call its own close method with the popup as receiver.
  if (K.frameParent && this === K.top()) return K.closeTop();
  if (K.frameParent) return $.post('close', '{}');
  K.closeTop();
});
// Another page's window, as far as a page in another process can see it.
const CROSS_SAFE = new Set(['window', 'self', 'frames', 'parent', 'top', 'location', 'closed', 'opener', 'close', 'focus', 'blur', 'postMessage', 'length', 'then', Symbol.toStringTag, Symbol.hasInstance]);
const otherWindow = (id, url, w) => {
  const existing = !!w;
  const inside = id.startsWith('frame:'), nested = id.startsWith('nested:'), sibling = id.startsWith('sibling:');
  if (!w) w = {};
  Object.setPrototypeOf(w, Window.prototype);
  const tell = (type, data) => $.post('window', JSON.stringify({ to: id, type, ...data }));
  const go = (u, replace = false) => {
    if (id.startsWith('popup:')) checkPopupNavigation(G);
    if (K.sandbox) {
      if (id === 'top' || (id === 'parent' && K.top() === windowFor('parent', ''))) {
        if (!K.may('top-navigation') && !(K.may('top-navigation-by-user-activation') && K.userActivation?.isActive)) {
          fail('SecurityError', 'The frame attempting navigation of the top-level window is sandboxed without allow-top-navigation.');
        }
      } else if (id === 'parent' || id === 'opener') {
        fail('SecurityError', 'The frame attempting navigation is sandboxed.');
      }
    }
    tell('navigate', { url: new URL(str(u), K.baseURL()).href, replace, userActivation: !!K.userActivation?.isActive });
  };
  const loc = new Proxy({
    get href() {
      if (inside || sibling || nested) fail('SecurityError', 'Cannot read the location of a cross-origin frame');
      return url;
    },
    set href(v) { go(v); }, assign(v) { go(v); }, replace(v) { go(v, true); },
    reload() { tell('reload'); }, toString() { return this.href; },
  }, {
    get(t, k, r) {
      if (k === 'href' || k === 'assign' || k === 'replace' || k === 'reload' || k === 'toString' || k === 'valueOf' || typeof k === 'symbol') return Reflect.get(t, k, r);
      fail('SecurityError', `Blocked a frame with origin "${K.originHere()}" from accessing a cross-origin frame.`);
    },
    set(t, k, v, r) {
      if (k === 'href') { go(v); return true; }
      fail('SecurityError', `Blocked a frame with origin "${K.originHere()}" from accessing a cross-origin frame.`);
    },
  });
  Object.defineProperties(w, {
    location: { get: () => loc, set: go, configurable: true }, closed: { get: () => K.gone.has(id), configurable: true }, opener: { value: id === 'top' && K.topHasOpener ? windowFor('top-opener', '') : inside || nested || sibling || /^(opener|parent|top|top-opener)$/.test(id) ? null : G, writable: true, configurable: true },
    close: { value() { K.gone.add(id); tell('close'); } }, focus: { value() {} }, blur: { value() {} },
    length: { get: () => K.remoteLength(id), configurable: true },
    postMessage: { value(message, options) {
      const [target, transfer] = postArgs(arguments);
      const payload = { data: wire(serialize(message, transfer, "'postMessage' on 'Window'")), origin: K.originHere(), targetOrigin: target };
      const sender = inside && K.nestedSender(id, $.incumbent());
      const send = () => sender ? sender.messageParent(payload) : tell('message', payload);
      if (K.leaving) send();
      else queueTask(send, 'postMessage');
    } },
  });
  const deny = () => fail('SecurityError', `Blocked a frame with origin "${K.originHere()}" from accessing a cross-origin frame.`);
  const proxy = existing ? w : new Proxy(w, {
    get(t, k) {
      if (typeof k === 'string' && /^\d+$/.test(k)) return K.remoteIndex(id, Number(k));
      if (CROSS_SAFE.has(k)) return Reflect.get(t, k, t);
      deny();
    },
    set(t, k, v) {
      if (k === 'location') { go(v); return true; }
      deny();
    },
    getOwnPropertyDescriptor(t, k) {
      if (CROSS_SAFE.has(k)) return Reflect.getOwnPropertyDescriptor(t, k);
      deny();
    },
    defineProperty: deny,
    deleteProperty: deny,
  });
  for (const n of ['window', 'self', 'frames', 'parent', 'top']) Object.defineProperty(w, n, {
    configurable: true,
    get() {
      if (n === 'top') return inside || nested || sibling ? K.top() : windowFor('top', '');
      if (n !== 'parent') return proxy;
      if (nested) return K.outerParent(id);
      if (sibling) return G.parent;
      return inside ? G : id === 'parent' ? windowFor('top', '') : proxy;
    },
  });
  if (existing) {
    Object.defineProperty(w, Symbol.toStringTag, { value: 'Window', configurable: true });
    Object.setPrototypeOf(w, new Proxy(Object.create(null), {
      get(t, k) {
        if (typeof k === 'string' && /^\d+$/.test(k)) return K.remoteIndex(id, Number(k));
        if (CROSS_SAFE.has(k)) return undefined;
        deny();
      },
      set: deny,
      has(t, k) { return CROSS_SAFE.has(k) || (typeof k === 'string' && /^\d+$/.test(k)); },
    }));
  }
  return proxy;
};
K.gone = new Set(); // windows that have closed
const windows = new Map();
const windowFor = (id, url, w) => { if (w || !windows.has(id)) windows.set(id, otherWindow(id, url, w)); return windows.get(id); };
const windowNamed = id => {
  if (id === 'parent' && K.inFrame) return G.parent;
  const f = id.startsWith('frame:') && K.frameElement(Number(id.slice(6)));
  return f ? K.frameWindow(f) : windowFor(id, '');
};
const popupPlaces = new Map();
K.popupPlace = slot => popupPlaces.has(slot);
const popups = new Map(); // id -> { name }
const popupAt = slot => popups.get(popupPlaces.get(slot));
K.popupName = slot => popupAt(slot)?.name ?? '';
K.setPopupName = (slot, name) => { const p = popupAt(slot); if (p) p.name = name; };
K.popupClosed = slot => K.gone.has(popupPlaces.get(slot));
K.closePopup = slot => {
  const id = popupPlaces.get(slot);
  if (!id) return false;
  K.gone.add(id);
  $.post('window', JSON.stringify({ to: id, type: 'close' }));
  return true;
};
const localPopup = !!embedder && embedder.popupPlace($.embedder()[1]);
K.windowEvent = m => {
  if (m.from && (m.type === 'remote' || m.type === 'closed')) {
    for (const [slot,id] of popupPlaces) if (id === m.from) {
      const w = windows.get(id);
      $.realmGone(slot);
      $.wipe(w);
      windowFor(id,m.url || '',w);
      // A closed window has no name, and reading it is no error.
      if (m.type === 'closed') Object.defineProperty(w, 'name', { get: () => '', set() {}, configurable: true });
      popupPlaces.delete(slot);
      break;
    }
  }
  if (m.type === 'closed') { if (m.from) { K.gone.add(m.from); windows.delete(m.from); } }
  else if (m.type === 'fragment' && m.url.split('#')[0] === K.url.split('#')[0]) hashTo(m.url,m.replace,null,false,true);
  else if (m.type === 'message' && (m.targetOrigin === '*' || m.targetOrigin === K.originHere())) {
    const ev = { origin: m.origin, source: m.from ? windowNamed(m.from) : null };
    queueTask(() => {
      const record = unwire(m.data);
      // A module is tied to its agent cluster, even inside another object.
      if (m.differentCluster && record.list.some(e => e[0] === 'X' && e[1] === 'WasmModule')) {
        fire(G, new MessageEvent('messageerror', ev));
      } else deliver(G, record, ev);
    }, 'postMessage');
  }
};
let windowSeq = 0;
// The open popup that answers to a name.
const popupNamed = name => {
  for (const [id, p] of popups) {
    if (p.name !== name || K.gone.has(id)) continue;
    const w = windows.get(id);
    if (w && !w.closed) return w;
  }
  return null;
};
expose('open', (u, t, f) => {
  let url;
  try { url = u === undefined || str(u) === '' ? 'about:blank' : new URL(str(u), K.baseURL()).href; } catch { fail('SyntaxError', `Failed to execute 'open' on 'Window': Unable to open a window with invalid URL '${u}'.`); }
  t = t === undefined ? '_blank' : str(t);
  const noopener = /\bno(opener|referrer)\b/.test(str(f === undefined ? '' : f));
  if (t === '_self' || (!K.inFrame && (t === '_top' || t === '_parent'))) { goTo(url,false,null,false,true); return G; }
  if (K.inFrame && (t === '_top' || t === '_parent') && !K.may('top-navigation')) return null;
  if (t === '_top' || t === '_parent') { G[t.slice(1)].location = url; return G[t.slice(1)]; }
  const name = /^_blank$/i.test(t) ? '' : t;
  const popup = name && popupNamed(name);
  if (popup) { if (url !== 'about:blank') popup.location = url; return noopener ? null : popup; }
  if (K.frameNamed(t, url)) return K.frameWindow(K.frameNamed(t));
  if (name && !K.inFrame && name === windowNameNow()) { if (url !== 'about:blank') goTo(url,false,null,false,true); return noopener ? null : G; }
  if (!K.may('popups')) return null;
  const id = `popup:${++windowSeq}`;
  popups.set(id, { name });
  // A same-origin auxiliary window shares JavaScript objects with the
  // opener. Reserve a place before returning so even the initial blank
  // document is synchronously accessible. The host checks the final URL.
  let slot = 0, win;
  const initialURL = /^about:blank(?:#|$)/.test(url) || url.startsWith('javascript:');
  const cspSandboxed = policies.some(d => d.has('sandbox'));
  const escapeSandbox = K.may('popups-to-escape-sandbox') && !cspSandboxed;
  if (!noopener && !embedder && (!K.sandbox || escapeSandbox) &&
      ((/^https?:/.test(K.url) && (initialURL || escapeSandbox || new URL(url).origin === K.originHere())) ||
       (/^about:(?:blank|srcdoc)(?:#|$)/.test(K.url) && (initialURL || escapeSandbox)))) {
    [slot,win] = $.place();
    windows.set(id,win);
    popupPlaces.set(slot,id);
    K.realms = K.docs = true;
  }
  $.post('open', JSON.stringify({ url: slot && initialURL ? 'about:blank' : url, id: noopener ? 0 : windowSeq, noopener, place:slot, name }));
  if (slot) {
    const inner = $.realm(slot, G.innerWidth, G.innerHeight);
    inner.start('about:blank','',{opener:K.url,tabHistory:K.tabHistory});
    inner.boot();
    inner.readyState = 'complete';
    if (initialURL && url !== 'about:blank') {
      if (!url.startsWith('javascript:')) win.location.replace(url);
      else inner.runURL(url, true);
    }
    return win;
  }
  return noopener ? null : windowFor(id, url);
});
expose('moveTo', () => {}); expose('resizeTo', () => {});
for (const [name, by] of [['scrollTo', false], ['scroll', false], ['scrollBy', true]]) exposeEnum(name, { [name](...a) { if (this != null && this !== G) return Promise.reject(new TypeError('Illegal invocation')); return K.scrolls(a, by); } }[name]);
const MQL_LAST = $.symbol('mql last');
const mediaLists = new Set();
K.checkMedia = () => {
  if (K.left) return;
  for (const mql of [...mediaLists]) {
    if (!listOf(mql, 'change').length) { mediaLists.delete(mql); continue; }
    const now = $.media(mql.media);
    if (now !== mql[MQL_LAST]) {
      mql[MQL_LAST] = now;
      fire(mql, new MediaQueryListEvent('change', { media: mql.media, matches: now }));
    }
  }
  K.checkChildMedia?.();
};
K.scheduleMediaCheck = () => { if (!K.left) scheduleFrame(); };
const MQL_MEDIA = $.symbol('mql media');
const mqlBrand = o => { if (!o || !(MQL_MEDIA in o)) throw new TypeError("Illegal invocation"); return o; };
class MediaQueryList extends EventTarget {
  constructor() { illegal(); }
  get media() { return mqlBrand(this)[MQL_MEDIA]; }
  get matches() { return $.media(mqlBrand(this)[MQL_MEDIA]); }
  addEventListener(type, cb, opts) {
    mqlBrand(this);
    super.addEventListener(type, cb, opts);
    if (str(type) === 'change' && listOf(this, 'change').length) mediaLists.add(this);
  }
  addListener(f) { mqlBrand(this); need(1, arguments, "'addListener' on 'MediaQueryList'"); if (typeof f === 'function') this.addEventListener('change', f); }
  removeListener(f) { mqlBrand(this); need(1, arguments, "'removeListener' on 'MediaQueryList'"); if (typeof f === 'function') this.removeEventListener('change', f); }
}
const makeMQL = q => {
  const o = Object.create(MediaQueryList.prototype);
  const text = K.mediaText ? K.mediaText(q) : q;
  hide(o, MQL_MEDIA, text);
  hide(o, MQL_LAST, $.media(text));
  return o;
};
onHandlers(MediaQueryList.prototype, ['change']);
{
  const desc = Object.getOwnPropertyDescriptor(MediaQueryList.prototype, 'onchange');
  Object.defineProperty(MediaQueryList.prototype, 'onchange', {
    configurable: true, enumerable: true,
    get: desc.get,
    set(v) { desc.set.call(this, v); if (listOf(this, 'change').length) mediaLists.add(this); },
  });
}
tag(MediaQueryList, 'MediaQueryList');
exposeEnum('matchMedia', function matchMedia(q) { checkGlobal(this); need(1, arguments, "'matchMedia' on 'Window'"); return makeMQL(str(q)); });
const CSS = { escape(s) { s = str(s); let o = ''; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); if (c === 0) o += '�'; else if ((c >= 1 && c <= 31) || c === 127 || (i === 0 && c >= 48 && c <= 57) || (i === 1 && c >= 48 && c <= 57 && s[0] === '-')) o += '\\' + c.toString(16) + ' '; else if (i === 0 && c === 45 && s.length === 1) o += '\\-'; else if (c >= 128 || c === 45 || c === 95 || (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122)) o += s[i]; else o += '\\' + s[i]; } return o; }, supports(p, v) { need(1, arguments, "'supports' on 'CSS'"); if (arguments.length < 2) return supportsText(str(p)); p = str(p); v = str(v); if (!p.startsWith('--')) p = lc(p); if (p === 'size' || p === 'page-orientation') return /^\s*(auto|upright|initial|inherit|unset|revert|revert-layer)\s*$/i.test(v); return CSSP.parse(p, v) !== null && !/!\s*important\s*$/i.test(v); } };
Object.assign(CSS, CSSFACTORIES);
const SYNTAXES = /^(?:<(?:length|number|percentage|length-percentage|color|image|url|integer|angle|time|resolution|transform-function|transform-list|custom-ident|string)>[+#]?|(?!(?:initial|inherit|unset|revert|revert-layer|default)$)-?(?:[a-z_]|\\.)(?:[-\w]|\\.)*[+#]?|--[-\w]+[+#]?)$/i;
CSS.registerProperty = function registerProperty(o) {
  need(1, arguments, "'registerProperty' on 'CSS'");
  const F = "Failed to execute 'registerProperty' on 'CSS': ";
  if (o === null || typeof o !== 'object') throw new TypeError(F + "The provided value is not of type 'PropertyDefinition'.");
  if (o.inherits === undefined) throw new TypeError(F + "Failed to read the 'inherits' property from 'PropertyDefinition': Required member is undefined.");
  if (o.name === undefined) throw new TypeError(F + "Failed to read the 'name' property from 'PropertyDefinition': Required member is undefined.");
  const name = str(o.name), syntax = o.syntax === undefined ? '*' : str(o.syntax).trim(), init = o.initialValue === undefined ? null : str(o.initialValue);
  if (!name.startsWith('--')) fail('SyntaxError', F + 'Custom property names must start with \'--\'.');
  if ($.registered(name) !== null && registeredHere.has(name)) fail('InvalidModificationError', F + 'The name provided has already been registered.');
  if (syntax !== '*') {
    if (!syntax || !syntax.split('|').every(p => SYNTAXES.test(p.trim()) && !/^<transform-list>[+#]/.test(p.trim()))) fail('SyntaxError', F + 'The syntax provided is not a valid custom property syntax.');
    if (init === null) fail('SyntaxError', F + 'An initial value must be provided if the syntax is not \'*\'');
    const T = CSSV.tokenize(init);
    if (/(?:^|[^-\w])(?:var|env|attr|random|random-item)\(/i.test(init) || CSSV.matchAll(CSSV.compile(syntax), T) === null) fail('SyntaxError', F + 'The initial value provided does not parse for the given syntax.');
    if (/\d(?:em|rem|ex|rex|ch|rch|lh|rlh|cap|rcap|ic|ric)\b/i.test(init)) fail('SyntaxError', F + 'The initial value provided is not computationally independent.');
  }
  registeredHere.add(name);
  $.registered(name, syntax, !!o.inherits, init === null ? null : init.trim());
};
const registeredHere = new Set();
Object.defineProperty(CSS, Symbol.toStringTag, { value: 'CSS', configurable: true });
expose('CSS', CSS);
const PARSER_URL = $.symbol('parser url');
class DOMParser {
  constructor() { hide(this, PARSER_URL, () => K.url); }
  parseFromString(s, t) {
    if (!this || !this[PARSER_URL]) throw new TypeError('Illegal invocation');
    need(2, arguments, "'parseFromString' on 'DOMParser'");
    s = usv(trustedString('TrustedHTML', s, 'DOMParser parseFromString')); t = str(t);
    const url = this[PARSER_URL]();
    if (t === 'text/html') return htmlDocument(s, url);
    if (!/^(text\/xml|application\/xml|application\/xhtml\+xml|image\/svg\+xml)$/.test(t)) throw new TypeError(`Failed to execute 'parseFromString' on 'DOMParser': The provided value '${t}' is not a valid enum value of type SupportedType.`);
    return xmlDocument(s, t, url);
  }
}
tag(DOMParser, 'DOMParser');
$.proto('DOMParser', DOMParser.prototype, DOMParser);
class XMLSerializer {
  serializeToString(n) {
    need(1, arguments, "'serializeToString' on 'XMLSerializer'");
    if (!$.isNode(n)) throw new TypeError("Failed to execute 'serializeToString' on 'XMLSerializer': parameter 1 is not of type 'Node'.");
    return xmlOf(n);
  }
}
tag(XMLSerializer, 'XMLSerializer');
expose('customElements', defaultRegistry);
const ctorFor = (name, as, make) => {
  const f = function (...a) {
    if (!new.target) throw new TypeError(`Failed to construct '${as}': Please use the 'new' operator, this DOM object constructor cannot be called as a function.`);
    const o = make(...a);
    const p = new.target.prototype;
    if (p !== null && (typeof p === 'object' || typeof p === 'function')) Object.setPrototypeOf(o, p);
    return o;
  };
  Object.defineProperty(f, 'prototype', { value: G[name].prototype, writable: false, enumerable: false, configurable: false });
  Object.defineProperty(f, 'name', { value: as, configurable: true });
  Object.defineProperty(f, 'length', { value: 0, configurable: true });
  return f;
};
expose('Image', ctorFor('HTMLImageElement', 'Image', (w, h) => { const i = document.createElement('img'); if (w !== undefined) i.width = w; if (h !== undefined) i.height = h; return i; }));
expose('Option', ctorFor('HTMLOptionElement', 'Option', (t, v, d, s) => { const o = document.createElement('option'); if (t !== undefined) o.textContent = t; if (v !== undefined) o.value = v; if (d) o.defaultSelected = true; const st = $.state(o); $.setState(o, s ? st | 4 : st & ~4); return o; }));
expose('Audio', ctorFor('HTMLAudioElement', 'Audio', s => { const a = document.createElement('audio'); $.setAttr(a, 'preload', 'auto'); if (s !== undefined) a.setAttribute('src', str(s)); return a; }));

// ------------------------------------------------- storage and cookies
const STORE_LOCAL = $.symbol('store local');
const makeStorage = kind => {
  const m = localPopup && kind === 'sessionStorage' ? new Map(embedder.stores[kind]) :
    embedder ? embedder.stores[kind] : new Map();
  K.stores[kind] = m;
  const api = Object.create(Storage.prototype);
  hide(api, '_m', m);
  if (embedder && !localPopup) hide(api, STORE_LOCAL, kind);
  return new Proxy(api, Object.assign(Object.create(null), {
    get: (t, k, r) => (typeof k === 'symbol' || k in t ? Reflect.get(t, k, r) : m.has(k) ? m.get(k) : undefined),
    set: (t, k, v, r) => { if (typeof k === 'symbol') return Reflect.set(t, k, v, r); t.setItem(k, v); return true; },
    has: (t, k) => k in t || (typeof k === 'string' && m.has(k)),
    deleteProperty: (t, k) => { if (typeof k === 'symbol') return Reflect.deleteProperty(t, k); t.removeItem(k); return true; },
    defineProperty: (t, k, d) => { if (typeof k === 'symbol') return Reflect.defineProperty(t, k, d); if ('get' in d || 'set' in d) return false; t.setItem(k, d.value); return true; },
    ownKeys: t => [...m.keys(), ...Reflect.ownKeys(t).filter(k => k !== '_m' && k !== STORE_LOCAL)],
    getOwnPropertyDescriptor: (t, k) => (typeof k === 'symbol' ? (k === STORE_LOCAL ? undefined : Reflect.getOwnPropertyDescriptor(t, k)) : m.has(k) ? { value: m.get(k), enumerable: true, configurable: true, writable: true } : undefined),
  }));
};
// Chromium's limit for one origin's area, at two bytes a UTF-16 code unit.
const STORAGE_QUOTA = 10 * 1024 * 1024 / 2; // code units
// The code units an area holds. The count stays on the map, which documents
// share; whatever else writes to the map drops it.
const storageUsed = m => {
  if (m.used === undefined) { let n = 0; for (const [k, v] of m) n += k.length + v.length; m.used = n; }
  return m.used;
};
class Storage {
  get length() { return this._m.size; }
  key(i) { return [...this._m.keys()][i] ?? null; }
  getItem(k) { k = str(k); return this._m.has(k) ? this._m.get(k) : null; }
  setItem(k, v) {
    k = str(k); v = str(v);
    const old = this._m.get(k);
    if (old === v) return;
    const more = old === undefined ? k.length + v.length : v.length - old.length;
    const used = storageUsed(this._m) + more;
    if (more > 0 && used > STORAGE_QUOTA) fail('QuotaExceededError', `Failed to execute 'setItem' on 'Storage': Setting the value of '${k}' exceeded the quota.`);
    this._m.set(k, v);
    this._m.used = used;
    this._save(k, v);
  }
  removeItem(k) { k = str(k); if (this._m.delete(k)) { this._m.used = undefined; this._save(k, null); } }
  clear() { if (this._m.size) { this._m.clear(); this._m.used = undefined; this._save(null, null); } }
  _save(key, value) { if (this[STORE_LOCAL]) $.post('storage', JSON.stringify({ kind: this[STORE_LOCAL], key, value })); }
}
K.storageNow = ({kind, key, oldValue, newValue, url, apply, entries}) => {
  if (apply) {
    const items = K.stores[kind];
    items.used = undefined;
    if (entries) {
      items.clear();
      for (const [k,v] of entries) items.set(k,v);
    } else if (key === null) items.clear();
    else if (newValue === null) items.delete(key);
    else items.set(key, newValue);
  }
  if (url) G.dispatchEvent(new StorageEvent('storage', {key, oldValue, newValue, url, storageArea:G[kind]}));
};
tag(Storage, 'Storage');
K.stores = {};
expose('localStorage', makeStorage('localStorage')); expose('sessionStorage', makeStorage('sessionStorage'));
hide(Storage.prototype, STORE_LOCAL, '');
let cookies = new Map();
K.cookieGet = () => [...cookies].map(([k, v]) => (k ? k + '=' + v : v)).join('; ');
// The host's list after a change made elsewhere: what differs is reported.
K.cookiesNow = list => {
  const before = cookies, changed = [], deleted = [];
  cookies = new Map(list);
  for (const [name, value] of cookies) if (before.get(name) !== value) changed.push({ name, value });
  for (const name of before.keys()) if (!cookies.has(name)) deleted.push({ name });
  K.cookiesDiffer(changed, deleted);
};
// Whether this document can see a cookie written with these attributes, as the jar decides it.
const cookieShows = (domain, path, secure) => {
  let url;
  try { url = new URL(K.siteURL()); } catch { return true; }
  if (!/^https?:$/.test(url.protocol)) return true;
  if (secure && url.protocol !== 'https:' && url.hostname !== 'localhost' && url.hostname !== '127.0.0.1') return false;
  const d = domain.replace(/^\./, '').toLowerCase();
  if (d && d !== url.hostname && !(d.includes('.') && url.hostname.endsWith('.' + d))) return false;
  return !path.startsWith('/') || url.pathname === path || (url.pathname.startsWith(path) && (path.endsWith('/') || url.pathname[path.length] === '/'));
};
K.cookies = () => cookies;
K.cookieSet = s => {
  if (/[\0-\x08\x0a-\x1f\x7f]/.test(s)) return;
  const [pair, ...attrs] = s.split(';');
  const i = pair.indexOf('='), k = (i < 0 ? '' : pair.slice(0, i)).trim(), v = (i < 0 ? pair : pair.slice(i + 1)).trim();
  let expires = null, maxAge = null, domain = '', path = '', secure = false;
  for (const a of attrs) {
    const j = a.indexOf('='), an = lc((j < 0 ? a : a.slice(0, j)).trim()), x = j < 0 ? '' : a.slice(j + 1).trim();
    if (an === 'httponly') return;
    if (an === 'max-age' && /^-?\d+$/.test(x)) maxAge = +x;
    else if (an === 'expires' && !Number.isNaN(Date.parse(x))) expires = Date.parse(x);
    else if (an === 'domain') domain = x;
    else if (an === 'path') path = x;
    else if (an === 'secure') secure = true;
  }
  const gone = maxAge !== null ? maxAge <= 0 : expires !== null && expires < Date.now();
  if (!k && !v && !gone) return;
  if (cookieShows(domain, path, secure)) {
    if (gone) { if (cookies.delete(k)) K.cookiesDiffer([], [{ name: k }]); }
    else if (cookies.get(k) !== v) { cookies.set(k, v); K.cookiesDiffer([{ name: k, value: v }], []); }
  }
  $.post('cookie', JSON.stringify({ url: K.url, cookie: s }));
};

// --------------------------------------------------- location, history
// Prefer the shorter refresh, replacing an equal delay with the newer
// directive. Resolve its URL now and count down once loading completes.
let refreshTask = null;
const cancelRefresh = () => {
  if (refreshTask?.timer != null) clearTimeout(refreshTask.timer);
  refreshTask = null;
};
const armRefresh = () => {
  const task = refreshTask;
  if (!task || task.timer != null || task.seconds > 2147483) return;
  task.timer = setTimeout(() => {
    if (task !== refreshTask || K.left) return;
    if (task.url === K.url && K.navigate) K.navigate({url:K.url,type:'reload'});
    else navigate(task.url, { replace:task.seconds <= 1, reason:task.reason });
  }, task.seconds * 1000);
};
const scheduleRefresh = (input, reason) => {
  if (!input || K.left || K.sandbox && !K.sandbox.includes('allow-scripts')) return;
  const time = /^[\t\n\f\r ]*([0-9]+|(?=\.[0-9]))[.0-9]*(?=$|[\t\n\f\r ,;])/.exec(input);
  if (!time) return;
  const seconds = Number(time[1]);
  if (refreshTask && seconds > refreshTask.seconds) return;
  let dest = input.slice(time[0].length).replace(/^[\t\n\f\r ]*[,;]?[\t\n\f\r ]*(?:url[\t\n\f\r ]*=[\t\n\f\r ]*)?/i, '');
  if (dest[0] === '"' || dest[0] === "'") dest = dest.slice(1).split(dest[0])[0];
  let url;
  try { url = dest ? new URL(dest, K.baseURL()).href : K.url; } catch { return; }
  if (url.startsWith('javascript:')) return;
  cancelRefresh();
  refreshTask = { seconds, url, reason, timer:null };
  if (K.readyState === 'complete') armRefresh();
};
K.meta = n => {
  if ($.ns(n) !== 0 || $.root(n) !== document) return;
  if (lc($.attr(n, 'name') || '') === 'referrer') {
    const policy = lc(($.attr(n,'content') || '').trim());
    if (policy && REFERRER_POLICIES.includes(policy)) $.post('referrerPolicy', JSON.stringify({policy}));
  }
  if (lc($.attr(n, 'http-equiv') || '') === 'refresh')
    scheduleRefresh($.attr(n, 'content'), 'metaTagRefresh');
};
let unloading = false;
K.beforeUnload = () => {
  if (unloading) return false;
  unloading = true;
  try {
    if (hasWinListener('beforeunload')) fire(G, new BeforeUnloadEvent('beforeunload', { cancelable:true }));
    cancelRefresh();
    flushHistoryScroll();
    if (K.readyState !== 'complete') stopParsing();
    return true;
  } finally { unloading = false; }
};
const navigate = (url, o, source = null, user = false, formData = null, explicit = false) => {
  if (K.navigate) {
    // During load, scripted redirects replace the current entry.
    // Links and explicit targets push. Forms choose at submission time.
    const replace = !!o?.replace || (!source && !user && !explicit && !K.loadComplete) ||
      (url === K.url && !formData);
    return K.navigate({url, type:replace ? 'replace' : 'push', source, user, formData, request:{...o,replace,user}});
  }
  loadDocument(url,o);
};
// The parent supplies srcdoc contents, sandbox flags and frame size.
// Only the child can dispatch navigate and decide whether to proceed.
K.prepareFrame = (url, replace) => {
  if (url.includes('#') && url.split('#')[0] === K.url.split('#')[0]) {
    hashTo(url,replace);
    return false;
  }
  return !K.navigate || K.navigate({url,type:replace ? 'replace' : 'push',frameRequest:true});
};
const loadDocument = (url, o) => {
  if (!K.beforeUnload()) return;
  // The host may not have assigned a context to an initial empty
  // document yet. Send its navigation through the embedding frame.
  if (K.url === 'about:blank' && K.frameParent?.navigateInitialFrame(K.framePlace, url, o)) return;
  if (K.frameParent) K.frameParent.frameNavigating(K.framePlace);
  $.post('navigate', JSON.stringify({ url, ...o }));
};
// Scroll offsets belong to individual entries. Coalesce movement until
// the end of the task, but finish the old entry before a history change.
let scrollDirty = false, initialPosition = null, initialHash = null;
// Retain a short path, never a DOM reference, in session history.
// An ID survives sibling insertion. For anonymous descendants, use the
// element name and position among peers with the same name.
const anchorEdge = (n,axis) => {
  const box = $.rect(n);
  if (!box[2] || !box[3]) return null;
  return axis === 0 ? box[1] : box[0] + (axis < 0 ? box[2] : 0);
};
const historyAnchor = () => {
  const pair = $.scrollAnchor();
  if (!pair) return;
  let [n,axis] = pair;
  const edge = anchorEdge(n,axis);
  if (edge === null) return;
  const path = [];
  let budget = 96;
  while (n && $.kind(n) === 1 && path.length < 24) {
    const id = $.attr(n,'id'), tag = $.name(n);
    if (tag.length > 64) return;
    if (id && id.length <= 128) return {axis,edge,id,tag,path};
    if (n === document.documentElement) return {axis,edge,tag,path};
    let index = 0;
    for (let p = $.prev(n); p; p = $.prev(p)) {
      if (!--budget) return;
      if ($.kind(p) === 1 && $.name(p) === tag) index++;
    }
    path.push(tag,index);
    n = $.parent(n);
  }
};
const findHistoryAnchor = anchor => {
  const {id,tag,path,axis} = anchor;
  let n = id ? document.getElementById(id) : document.documentElement;
  if (!n || $.name(n) !== tag) return null;
  let budget = 96;
  for (let i=path.length-2; i>=0; i-=2) {
    let count = path[i+1], p = $.first(n);
    for (; p; p = $.next(p)) {
      if (!--budget) return null;
      if ($.kind(p) === 1 && $.name(p) === path[i] && count-- === 0) break;
    }
    if (!p) return null;
    n = p;
  }
  return anchorEdge(n,axis);
};
const scrollState = h => ({
  x:h.x, y:h.y, restoration:h.restoration,
  anchor:h.restoration === 'auto' && (h.x || h.y) ? historyAnchor() : undefined
});
const saveHistoryScroll = h => {
  const view = vp();
  h.x = view[2]; h.y = view[3];
  if (scrollDirty && K.tabHistory) $.post('entryState',JSON.stringify({scroll:scrollState(h)}));
  scrollDirty = false;
};
const flushHistoryScroll = () => {
  if (scrollDirty && !K.left) saveHistoryScroll(hist[histAt]);
};
const historyEntry = (url, state, restoration = 'auto') => {
  const view = $.viewport(true, scrollDirty);
  return {url,state,restoration,x:view[2],y:view[3]};
};
const restoredEntry = e => ({
  url:e.url, state:e.state ?? null, x:0, y:0, restoration:'auto', ...e.scroll,
  key:e.key, id:e.id, other:e.other,
  navState:e.navState ?? undefined
});
const restoreHistory = (session, url) => {
  K.initialBlank = url === 'about:blank' && !session;
  histAt = session?.at ?? 0;
  if (session?.entries) {
    hist.length = 0;
    for (const e of session.entries) hist.push(restoredEntry(e));
  } else hist[0] = {url,state:null,x:0,y:0,restoration:'auto'};
  const from = session?.from;
  K.activationEntry = hist[histAt];
  K.activationFrom = from && typeof from === 'object' ? restoredEntry(from) : hist[from];
  K.activationType = session?.type || (K.inFrame ? 'replace' : 'push');
  const returning = session?.type === 'reload' || session?.type === 'traverse';
  const h = hist[histAt];
  scrollDirty = false;
  initialPosition = returning && h.restoration === 'auto' && (h.x || h.y)
    ? {entry:h,x:h.x,y:h.y,anchor:h.anchor,applied:false} : null;
  initialHash = !returning && K.url.includes('#') ? K.url : null;
};
// The target can become reachable while parsing. Finish restoration
// after pageshow if content or a load handler moved it in the meantime.
const restorePosition = last => {
  const pos = initialPosition;
  if (!pos || (!last && pos.applied)) return;
  if (last || pos.entry !== hist[histAt]) initialPosition = null;
  if (pos.entry !== hist[histAt]) return;
  let {x,y,anchor} = pos;
  if (anchor) {
    const edge = findHistoryAnchor(anchor);
    if (edge !== null) {
      const view = vp();
      if (anchor.axis === 0) y = view[3] + edge - anchor.edge;
      else x = view[2] + edge - anchor.edge;
    }
  }
  K.scroll(document,x,y);
  if (!last) {
    const view = vp();
    pos.applied = view[2] === x && view[3] === y;
  }
};
const sameDoc = (url, state, push) => {
  if (K.navigate) return K.navigate({url, type:push ? 'push' : 'replace', classic:true, state});
  writeHistory(url,state,push);
};
const writeHistory = (url, state, push, navState) => {
  const h = hist[histAt], entry = historyEntry(url, state, h.restoration);
  currentState = null;
  entry.navState = navState;
  if (push) {
    saveHistoryScroll(h);
    hist.length = histAt + 1;
    hist.push(entry);
    histAt++;
    // Earlier cross-origin entries count towards the same session cap.
    if (hist.length > 50) { hist.shift(); histAt--; historyHead++; }
    const group = K.historyGroup;
    group.length = Math.min(50,group.at+2);
    group.at = group.length-1;
  } else {
    entry.key = h.key;
    hist[histAt] = entry;
  }
  K.url = fragmentURL(url);
  $.sameDocument(url, push ? 1 : 0);
  scrollDirty = false;
  if (K.tabHistory) {
    const scroll = entry.x || entry.y || entry.restoration === 'manual' ? scrollState(entry) : undefined;
    if (scroll || state !== null || navState !== undefined)
      $.post('entryState', JSON.stringify({state,navState,scroll}));
  }
};
// A string completion replaces the document. An initial empty frame
// keeps its Window (and queued messages) across this first navigation.
let initialScript = false;
K.runURL = (url, initial = false) => {
  K.abortNavigation?.();
  if (initial) { initialScript = true; loadGeneration++; }
  // document.open() supersedes a queued javascript: navigation.
  const generation = loadGeneration;
  queueTask(() => {
    if (K.left || generation !== loadGeneration) return;
    let code = url.slice(11), v;
    if (K.may('scripts')) {
      // The default policy may rewrite the script, or stop the navigation.
      code = trustedOrNull('TrustedScript', code, 'Location href');
      if (code === null || !K.inlineAllowed(null, `javascript:${code}`)) return;
      try { code = decodeURIComponent(code); } catch {}
      try { v = $.run(code); } catch (e) { report(e); }
    }
    if (typeof v === 'string') {
      if (K.frameParent && !initial) {
        // Leave the listeners attached through pagehide and unload.
        K.frameParent.replaceFrame(K.framePlace,K.url,v);
        return;
      }
      if (initial) {
        clearDocumentListeners(document,true);
        hide(document, DOC, {url:K.url, type:K.contentType, charset:K.charset, quirks:$.quirks()});
        K.initialBlank = false;
        K.activationType = 'replace';
        $.post('replaceInitial', '{}');
        document = K.document = $.document(true);
        expose('document', document);
        K.located(document);
      }
      K.open(document, initial);
      K.write(document, v);
      K.close(document);
    } else if (initial) finishLoad();
  });
};
// A same-origin child may have a reference to another window's popup.
// Its own allow-popups flag only permits it to navigate popups it opened.
const checkPopupNavigation = opener => {
  if (!treeState.sandboxed) return;
  const caller = $.incumbent();
  if (caller === G || caller === opener) return;
  const frame = treeState.sandboxed.get(caller);
  if (!frame || (localPopup && frame.may('top-navigation') && frame.top() === G)) return;
  fail('SecurityError', 'This sandboxed document did not open the popup.');
};
const goTo = (u, replace, source = null, user = false, explicit = false) => {
  if (localPopup) checkPopupNavigation(embedder.window());
  let t;
  try { t = new URL(str(u), K.baseURL()); } catch { fail('SyntaxError', `'${u}' is not a valid URL.`); }
  if (t.protocol === 'javascript:') { K.runURL(t.href); return; }
  const cur = new URL(K.url);
  if (t.href.includes('#') && t.href.split('#')[0] === cur.href.split('#')[0]) { hashTo(t.href, replace, source, user, explicit); return; }
  navigate(t.href, { replace: !!replace }, source, user, null, explicit);
};
// HTML fragment matching tries IDs then legacy names for the raw value
// before repeating that lookup with its percent-decoded value.
const indicated = id => id && (document.getElementById(id) ||
  $.query(document, 'a[name]', true).find(a => $.attr(a, 'name') === id));
let pendingDirective = null;
const updateFragmentTarget = (href, restore = false) => {
  const visible = fragmentURL(href);
  const raw = new URL(visible).hash.slice(1);
  let id = raw;
  try { id = decodeURIComponent(raw); } catch {}
  const directive = !restore && visible !== href;
  const ranges = directive ? K.matchFragments(href) : [];
  pendingDirective = !restore && !K.loaded && directive && !ranges.length ? href : null;
  K.setTextTarget(ranges);
  const range = ranges[0];
  let n;
  if (range) {
    const {sc, ec} = range[R];
    n = $.parent(sc);
    while (n && !$.contains(n, ec)) n = $.parent(n);
  } else n = indicated(raw) || (id !== raw && indicated(id));
  K.fragmentTarget = !!n;
  $.target(n || null);
  return { n, id, range };
};
const hashTo = (href, replace, source = null, user = false, explicit = false) => {
  if (K.navigate && href !== K.url) return K.navigate({url:href, type:replace || (!source && !explicit && !K.loadComplete) ? 'replace' : 'push', fragment:true, source, user});
  const old = K.url;
  if (href !== old) writeHistory(href, null, !replace && !K.initialBlank, hist[histAt].navState);
  // popstate fires at once, even for the current fragment; hashchange is a task.
  fire(G, new PopStateEvent('popstate', { state: null }));
  if (href !== old) queueTask(() => fire(G, new HashChangeEvent('hashchange', { oldURL: old, newURL: href })));
  K.revealFragment(updateFragmentTarget(K.url));
};
class Location { get href() { return K.url; } set href(v) { goTo(v); } assign(u) { goTo(u); } replace(u) { goTo(u, true); } reload() { if (K.inFrame && K.url === 'about:blank') return; if (K.navigate) K.navigate({url:K.url,type:'reload'}); else $.post('reload', '{}'); } toString() { return K.url; } get ancestorOrigins() { return []; } }
let locUrl = null, locRec = null;
const locState = () => {
  const u = K.url;
  if (u !== locUrl) { locUrl = u; locRec = parseAbsRaw(u); }
  return locRec;
};
{
  const defLoc = (p, get) => {
    Object.defineProperty(Location.prototype, p, {
      get,
      set(v) { const u = new URL(K.url); u[p] = v; if (p !== 'hash') goTo(u.href); else if (u.href !== K.url) hashTo(u.href); },
      configurable: true,
      enumerable: true,
    });
    K._prejit.push(get);
  };
  defLoc('protocol', () => locState().scheme + ':');
  defLoc('host', () => { const u = locState(); return u.host === null ? '' : u.host + (u.port !== null ? ':' + u.port : ''); });
  defLoc('hostname', () => locState().host || '');
  defLoc('port', () => { const pt = locState().port; return pt === null ? '' : String(pt); });
  defLoc('pathname', () => { const u = locState(); return u._p !== undefined ? u._p : pathOf(u); });
  defLoc('search', () => { const q = locState().query; return q ? '?' + q : ''; });
  defLoc('hash', () => { const f = locState().fragment; return f ? '#' + f : ''; });
  defLoc('origin', () => { const u = locState(); return u._orig !== undefined ? u._orig : originOf(u); });
  K._prejit.push(locState, Object.getOwnPropertyDescriptor(Location.prototype, 'href').get);
}
tag(Location, 'Location');
const location = Object.create(Location.prototype);
for (const k of Object.getOwnPropertyNames(Location.prototype)) {
  if (k === 'constructor') continue;
  const d = Object.getOwnPropertyDescriptor(Location.prototype, k);
  delete Location.prototype[k];
  Object.defineProperty(location, k, 'value' in d ? { value: d.value, writable: false, enumerable: true, configurable: false } : { get: d.get, set: d.set, enumerable: true, configurable: false });
}
Object.defineProperty(location, 'valueOf', { value: G.Object.prototype.valueOf, writable: false, enumerable: false, configurable: false });
Object.defineProperty(location, Symbol.toPrimitive, { value: undefined, writable: false, enumerable: false, configurable: false });
Object.defineProperty(G, 'location', { get() { checkGlobal(this); return location; }, set(v) { checkGlobal(this); goTo(v); }, configurable: true, enumerable: true });
if (K._prejit) K._prejit.push(Object.getOwnPropertyDescriptor(G, 'location').get,
  Object.getOwnPropertyDescriptor(G, 'window').get, K.now);
const hist = [{ url: K.url, state: null, restoration: 'auto', x: 0, y: 0 }];
let histAt = 0, historyHead = 0;
K.historyGroup = {length:1, at:0};
// Only the tab position is shared between same-origin frames. Entries
// and their state stay local to the frame that owns them.
K.historyChanged = ({length,at,trim}) => {
  K.historyGroup.at = at;
  K.historyGroup.length = length;
  if (!trim) return;
  let removed = [];
  // A burst of local pushes can already have discarded these entries
  // before the host's updates for pushes in other frames arrive.
  if (typeof trim === 'number' && trim > historyHead) {
    removed = hist.splice(0, Math.min(trim-historyHead, histAt));
    histAt -= removed.length;
    historyHead = trim;
  }
  if (trim === 'future') removed = hist.splice(histAt + 1);
  if (trim === 'reset') {
    removed = hist.splice(histAt + 1);
    removed.push(...hist.splice(0,histAt));
    histAt = historyHead = 0;
  }
  for (const h of removed) if (h.object) fire(h.object,new Event('dispose'));
};
// The URL a history entry may take: only one this document could have had.
const historyURL = (u, what) => {
  if (u === undefined || u === null) return K.url;
  const no = url => fail('SecurityError', `Failed to execute '${what}' on 'History': A history state object with URL '${url}' cannot be created in a document with origin '${K.originHere()}' and URL '${K.url}'.`);
  let to;
  try { to = new URL(str(u), K.baseURL()); } catch { no(str(u)); }
  const at = new URL(K.url);
  if (['protocol', 'username', 'password', 'host'].some(k => to[k] !== at[k]) || (!/^https?:$/.test(to.protocol) && to.pathname !== at.pathname) || (!/^(?:https?|file):$/.test(to.protocol) && to.search !== at.search)) no(to.href);
  return to.href;
};
// A document's location cannot be taken from it.
const LOCATED = Object.getOwnPropertyDescriptor(Document.prototype, 'location');
delete Document.prototype.location;
K.located = d => { Object.defineProperty(d, 'location', { get: LOCATED.get, set: LOCATED.set, enumerable: true, configurable: false }); };
K.located(document);
// history.state and the popstate event share one deserialized value
// during a visit. Revisiting the entry reads its stored snapshot afresh.
let currentState;
const classicState = h => {
  if (h.state === null) return null;
  if (currentState?.entry === h) return currentState.value;
  const value = deserialize(unwire(h.state)).value;
  if (h === hist[histAt]) currentState = {entry:h,value};
  return value;
};
class History {
  get length() { return K.opener && K.initialBlank ? 0 : K.historyGroup.length; } get state() { return classicState(hist[histAt]); } get scrollRestoration() { return hist[histAt].restoration; }
  set scrollRestoration(v) {
    if (v === 'auto' || v === 'manual') {
      hist[histAt].restoration = v;
      scrollDirty = true;
    }
  }
  pushState(s, t, u) { const url = historyURL(u, 'pushState'); sameDoc(url, s === null ? null : wire(serialize(s, [], 'History', true)), true); }
  replaceState(s, t, u) { const url = historyURL(u, 'replaceState'); sameDoc(url, s === null ? null : wire(serialize(s, [], 'History', true)), false); }
  // History.go takes a Web IDL long, not an arbitrary JavaScript value.
  go(n = 0) {
    n |= 0;
    if (n === 0) { location.reload(); return; }
    if (!K.tabHistory && hist[histAt+n]) {
      // A standalone engine has no coordinator for the tab. It can
      // still traverse its own document's local stack.
      setTimeout(() => K.traverse(n,{position:histAt+n}),0);
    } else $.post('history', JSON.stringify({delta:n}));
  }
  back() { this.go(-1); }
  forward() { this.go(1); }
}
K.traverse = (n,{request,same=true,position,reason} = {}) => {
  if (K.left || K.leaving) return false;
  const to = hist[histAt+n];
  if (!same && !reason && !K.beforeUnload()) return false;
  if (request) return K.pendingTraversal(request,to,position,reason);
  // Traversals beyond the exposed run are committed by the host.
  if (!to) return !same;
  if (K.navigate) return K.navigate({url:to.url,type:'traverse',to,position}) !== false;
  return !same || traverseHistory(n,null,false,position);
};
const traverseHistory = (n, changed, intercepted = false, position) => {
  const h = hist[histAt + n];
  if (!h || h.other) return false;
  saveHistoryScroll(hist[histAt]);
  histAt += n;
  const old = K.url;
  K.url = fragmentURL(h.url);
  if (position !== undefined) K.historyGroup.at = position;
  currentState = null;
  $.sameDocument(h.url, 2, n, position);
  if (changed) changed();
  fire(G, new PopStateEvent('popstate', { state: classicState(h) }));
  // Restore target styling without jumping to the fragment's scroll position.
  // State writes alone leave the target untouched.
  updateFragmentTarget(h.url, true);
  if (!intercepted && h.restoration === 'auto') K.scroll(document, h.x, h.y);
  if (!intercepted && old.split('#')[0] === h.url.split('#')[0] && old !== h.url)
    fire(G, new HashChangeEvent('hashchange', { oldURL: old, newURL: h.url }));
  return true;
};
tag(History, 'History');
const historyObj = Object.create(History.prototype);
roGetter('history', () => historyObj);

// -------------------------------------------------------- stylesheets & resource hints
K.sheets = 0; // stylesheets scripts wait for
const PRELOAD_KIND = { style: 'stylesheet', script: 'script', image: 'image', font: 'font', fetch: 'fetch' };
const PRELOAD_CSP = { style: 'style', script: 'script', image: 'img', font: 'font', fetch: 'connect' };
const preloaded = new Map(); // kind\0url -> { result, waiters }
const PRELOADED = $.symbol('preloaded'), PREFETCHED = $.symbol('prefetched');
K.link = (n, parsed) => {
  const rels = lc($.attr(n, 'rel') || '').split(/\s+/).filter(Boolean);
  if (rels.includes('stylesheet')) {
    if ($.attr(n, 'disabled') !== null) {
      // what it had is dropped
      if (n[LINKED]) { hide(n, LINKED, null); K.detachLinkSheet(n); $.setValue(n, ''); readFonts(n, '', K.baseURL()); $.touch(); }
      return;
    }
    const h = $.attr(n, 'href');
    if (!h || !$.connected(n) || n[LINKED] === h) return;
    hide(n, LINKED, h);
    let url;
    try { url = new URL(h, K.baseURL()).href; } catch { return; }
    if (!allowed(n, 'style', url)) { setTimeout(() => fireSimple(n, 'error'), 0); return; }
    K.pending++;
    if (parsed && $.attr(n, 'media') && !$.media($.attr(n, 'media'))) parsed = false;
    if (parsed) K.sheets++;
    const inline = /^data:text\/css(?:;charset=[^;,]*)?(;base64)?,(.*)$/is.exec(url);
    const got = r => {
      const ok = !r.error && r.status >= 200 && r.status < 300;
      const end = () => { if ($.connected(n) && n[LINKED] === h) fireSimple(n, ok ? 'load' : 'error'); if (parsed) { K.sheets--; parse(); } K.settle(); };
      const isTainted = () => {
        if (inline) return false;
        if (!ok) return true;
        if ($.attr(n, 'crossorigin') !== null) return false;
        const pageOrigin = location.origin;
        try {
          if (new URL(url).origin !== pageOrigin) return true;
          if (r.url && new URL(r.url).origin !== pageOrigin) return true;
        } catch { return true; }
        return false;
      };
      hide(n, K.SHEET_TAINTED, isTainted());
      if (r.error) { hide(n, SHEETURL, url); if (n[LINKED] === h) giveText(n, ''); end(); return; }
      hide(n, SHEETURL, url);
      if (n[LINKED] !== h) { end(); return; }
      if (!ok) { giveText(n, ''); end(); return; }
      const kept = hide(n, IMPORTS, new Map());
      withImports(r.body || '', r.url || url, [url], (t, chunks) => { const loweredText = giveText(n, t, /@import/i.test(r.body || '') ? absoluteURLs(r.body, r.url || url) : t, r.url || url, chunks); readFonts(n, t, K.baseURL(), loweredText); if (/(^|\s)alternate(\s|$)/i.test($.attr(n, 'rel')) && $.attr(n, 'title') && !n[K.ENABLED]) sheetOf(n).disabled = true; if (inline) setTimeout(end, 0); else end(); }, kept);
    };
    const key = 'stylesheet\0' + url;
    const hit = preloaded.get(key);
    if (hit) {
      preloaded.delete(key);
      if (hit.result) Promise.resolve().then(() => got(hit.result));
      else hit.waiters.push(got);
      return;
    }
    // What the URL itself holds is there at once.
    if (inline) { let body = null; try { body = decodeURIComponent(inline[2]); if (inline[1]) body = G.atob(body); } catch {} if (body !== null) { got({ status: 200, body, url }); return; } }
    loadURL({ kind: 'stylesheet', url, method: 'GET', headers: [], body: null }, got);
    return;
  }
  if (rels.includes('preload')) {
    const h = $.attr(n, 'href'), as = lc($.attr(n, 'as') || ''), kind = PRELOAD_KIND[as];
    if (!h || !kind || !$.connected(n)) return;
    const sig = kind + '\0' + h;
    if (n[PRELOADED] === sig) return;
    hide(n, PRELOADED, sig);
    let url;
    try { url = new URL(h, K.baseURL()).href; } catch { return; }
    if (!allowed(n, PRELOAD_CSP[as], url)) { setTimeout(() => fireSimple(n, 'error'), 0); return; }
    const key = kind + '\0' + url;
    const entry = { result: null, waiters: [] };
    preloaded.set(key, entry);
    K.pending++;
    loadURL({ kind, url, method: 'GET', headers: [], body: null }, r => {
      entry.result = r;
      const waiters = entry.waiters.splice(0);
      for (const w of waiters) w(r);
      if ($.connected(n) && n[PRELOADED] === sig) fireSimple(n, !r.error && r.status < 400 ? 'load' : 'error');
      K.settle();
    });
    return;
  }
  if (rels.includes('modulepreload')) {
    const h = $.attr(n, 'href'), as = lc($.attr(n, 'as') || 'script');
    if (!h || !$.connected(n) || K.scriptsDisabled) return;
    const sig = 'modulepreload\0' + as + '\0' + h;
    if (n[PRELOADED] === sig) return;
    hide(n, PRELOADED, sig);
    let url;
    try { url = new URL(h, K.baseURL()).href; } catch { return; }
    // Only a script-like destination can be preloaded as a module.
    if (!/^(script|audioworklet|paintworklet|serviceworker|sharedworker|worker)$/.test(as) || !allowed(n, 'script', url)) { setTimeout(() => fireSimple(n, 'error'), 0); return; }
    const m = K.fetchModule(url, undefined, $.attr(n, 'integrity') ?? undefined);
    if (m.loaded) m.loaded.then(() => {
      if ($.connected(n) && n[PRELOADED] === sig) fireSimple(n, m.failure ? 'error' : 'load');
    });
    return;
  }
  if (rels.includes('prefetch')) {
    const h = $.attr(n, 'href');
    if (!h || !$.connected(n) || n[PREFETCHED] === h) return;
    hide(n, PREFETCHED, h);
    let url;
    try { url = new URL(h, K.baseURL()).href; } catch { return; }
    K.pending++;
    loadURL({ kind: 'prefetch', url, method: 'GET', headers: [], body: null }, r => {
      if ($.connected(n) && n[PREFETCHED] === h) fireSimple(n, !r.error && r.status < 400 ? 'load' : 'error');
      K.settle();
    });
  }
};
K.ENABLED = $.symbol('enabled');
const LINKED = $.symbol('linked'), SHEETURL = $.symbol('url of its sheet');
K.SHEET_TAINTED = $.symbol('sheet tainted');
// HTML standard "parse a srcset attribute" (ASCII whitespace only: \t \n \f \r space).
const isAsciiWS = c => c === ' ' || c === '\t' || c === '\n' || c === '\f' || c === '\r';
const parseSrcset = input => {
  const candidates = [];
  let pos = 0, len = input.length;
  while (pos < len) {
    while (pos < len && (isAsciiWS(input[pos]) || input[pos] === ',')) pos++;
    if (pos >= len) break;
    const uStart = pos;
    while (pos < len && !isAsciiWS(input[pos])) pos++;
    let url = input.slice(uStart, pos);
    const descs = [];
    if (url.endsWith(',')) {
      url = url.replace(/,+$/, '');
    } else {
      while (pos < len && isAsciiWS(input[pos])) pos++;
      let state = 0; // 0 = in descriptor, 1 = in parens, 2 = after descriptor
      let cur = '';
      while (pos < len) {
        const ch = input[pos];
        if (state === 0) {
          if (isAsciiWS(ch)) { if (cur) { descs.push(cur); cur = ''; state = 2; } }
          else if (ch === ',') { pos++; if (cur) { descs.push(cur); cur = ''; } break; }
          else if (ch === '(') { cur += ch; state = 1; }
          else cur += ch;
        } else if (state === 1) {
          if (ch === ')') { cur += ch; state = 0; }
          else cur += ch;
        } else {
          if (!isAsciiWS(ch)) { state = 0; pos--; }
        }
        pos++;
      }
      if (cur) descs.push(cur);
    }
    if (!url) continue;
    let err = false, w = null, d = null, h = null;
    for (const tok of descs) {
      const last = tok[tok.length - 1], val = tok.slice(0, -1);
      if (last === 'w') {
        if (w !== null || d !== null || !/^\d+$/.test(val) || +val <= 0) err = true;
        else w = +val;
      } else if (last === 'x') {
        if (w !== null || d !== null || h !== null || !/^-?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(val) || !(+val >= 0)) err = true;
        else d = +val;
      } else if (last === 'h') {
        if (h !== null || d !== null || !/^\d+$/.test(val) || +val <= 0) err = true;
        else h = +val;
      } else {
        err = true;
      }
    }
    if (!err && !(h !== null && w === null)) candidates.push({ url, w, d });
  }
  return candidates;
};
const evalSizeLen = (text, el) => {
  const s = text.trim();
  if (!s) return null;
  const c = COMPUTED.contextOf(document.documentElement, '');
  const m = /^([-+]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)(px|em|rem|vw|vh|vmin|vmax|vi|vb|cm|mm|q|in|pt|pc|ch|ex|lh|rlh|cap|ic)$/i.exec(s);
  if (m) {
    const v = +m[1], u = lc(m[2]);
    if (v < 0) return null;
    if (u === 'px') return v;
    if (u === 'vw') return (v * G.innerWidth) / 100;
    if (u === 'vh') return (v * G.innerHeight) / 100;
    if (u === 'vmin') return (v * Math.min(G.innerWidth, G.innerHeight)) / 100;
    if (u === 'vmax') return (v * Math.max(G.innerWidth, G.innerHeight)) / 100;
    const r = CSSV.computing(c, () => CSSP.parseLonghand('width', s));
    return r && r.endsWith('px') ? Math.max(0, parseFloat(r)) : null;
  }
  if (/^(?:calc|min|max|clamp)\(/i.test(s)) {
    const r = CSSV.computing(c, () => CSSP.parseLonghand('width', s));
    return r && r.endsWith('px') ? Math.max(0, parseFloat(r)) : null;
  }
  return null;
};
const parseSizesAttr = (sizesAttr, img) => {
  const vw = G.innerWidth || 800;
  const raw = (sizesAttr || '').trim();
  if (!raw) return vw;
  const parts = CSSP.splitList(raw);
  // Check sizes="auto" (first entry case-insensitive "auto" when img allows auto-sizes: loading="lazy").
  if (parts.length && lc(parts[0].trim()) === 'auto' && lc($.attr(img, 'loading') || '') === 'lazy') {
    if ($.connected(img) && $.rects(img).length) {
      const r = $.rect(img), m = $.metrics(img);
      const b1 = m[3] || 0, b2 = parseFloat($.style(img, 'border-right-width')) || 0;
      const p1 = parseFloat($.style(img, 'padding-left')) || 0, p2 = parseFloat($.style(img, 'padding-right')) || 0;
      const cw = r[2] - b1 - b2 - p1 - p2;
      if (cw > 0) return cw;
    }
    const wa = $.attr(img, 'width');
    if (wa !== null && /^\s*\d+/.test(wa)) return Math.max(0, parseInt(wa, 10));
    return 300;
  }
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i].trim();
    if (!p || lc(p) === 'auto') continue;
    // Split media condition (if any) from trailing <source-size-value>.
    const toks = CSSV.tokenize(p);
    if (!toks.length) continue;
    const last = toks[toks.length - 1];
    const lenStr = p.slice(last.s, last.e);
    const condStr = p.slice(0, last.s).trim();
    if (condStr) {
      if (i === parts.length - 1) continue; // last entry cannot have media condition without fallback? Actually it can; if it doesn't match, falls back to 100vw
      if (!$.media(condStr)) continue;
    }
    const px = evalSizeLen(lenStr, img);
    if (px !== null) return px;
  }
  return vw;
};
const pickCandidate = (candidates, img, sizesAttr, fallbackSrc) => {
  const hasWidth = candidates.some(c => c.w !== null);
  const sizePx = hasWidth ? parseSizesAttr(sizesAttr, img) : (G.innerWidth || 800);
  const list = [];
  const seenD = new Set();
  for (const c of candidates) {
    const d = c.w !== null ? c.w / Math.max(1e-6, sizePx) : (c.d === null ? 1 : c.d);
    if (seenD.has(d)) continue;
    seenD.add(d);
    list.push({ url: c.url, d });
  }
  if (!hasWidth && fallbackSrc && !seenD.has(1)) list.push({ url: fallbackSrc, d: 1 });
  if (!list.length) return null;
  const dpr = G.devicePixelRatio || 1;
  list.sort((a, b) => a.d - b.d);
  for (const c of list) if (c.d >= dpr) return c;
  return list[list.length - 1];
};
const SUPPORTED_IMG_MIME = /^image\/(png|jpeg|jpg|gif|webp|svg\+xml|bmp|x-icon|vnd\.microsoft\.icon|apng)(?:\s*;|$)/i;
const imageSourceInfo = n => {
  const tag = $.name(n);
  if ($.ns(n) === 1 && tag === 'image') {
    // setAttributeNS may install a namespaced href without a prefix.
    const url = findAttrNS(n, null, 'href')?.value ?? findAttrNS(n, NS[4], 'href')?.value ?? $.attr(n, 'xlink:href') ?? '';
    return {url,d:1};
  }
  if (tag === 'video') return { url: $.attr(n, 'poster') || '', d: 1 };
  if (tag === 'embed' || tag === 'input') return { url: $.attr(n, 'src') || '', d: 1 };
  const p = $.parent(n);
  if (p && $.kind(p) === 1 && $.name(p) === 'picture') {
    for (const s of $.kids(p, true)) {
      if (s === n) break;
      if ($.name(s) !== 'source') continue;
      const ss = $.attr(s, 'srcset');
      if (!ss) continue;
      const m = $.attr(s, 'media');
      if (m && !$.media(K.mediaText ? K.mediaText(m) : m)) continue;
      const t = ($.attr(s, 'type') || '').trim();
      if (t && !SUPPORTED_IMG_MIME.test(t)) continue;
      const cands = parseSrcset(ss);
      if (!cands.length) continue;
      const picked = pickCandidate(cands, n, $.attr(s, 'sizes') || $.attr(n, 'sizes'), null);
      if (picked) return picked;
    }
  }
  const ss = $.attr(n, 'srcset');
  const srcAttr = $.attr(n, 'src');
  if (ss !== null) {
    const cands = parseSrcset(ss);
    const picked = pickCandidate(cands, n, $.attr(n, 'sizes'), srcAttr || null);
    if (picked) return picked;
  }
  return { url: srcAttr || '', d: 1 };
};
const imageSource = n => imageSourceInfo(n).url;
// Coalesce in-flight requests. Bound only completed entries, without
// evicting pending callbacks or dropping pixels still in use by the page.
const imageLoads = new Map();
// Embedded images can be decoded again without a network round trip.
// Bound their completed entries separately so frequent canvas exports
// don't evict external images or keep a second large working set alive.
const imageCache = {queue:[], bytes:0, limit:4194304};
const inlineCache = {queue:[], bytes:0, limit:1048576};
K.clearImageCache = disabled => {
  K.cacheDisabled = disabled;
  imageLoads.clear();
  for (const cache of [imageCache, inlineCache]) cache.queue.length = cache.bytes = 0;
};
// Keep pending requests and completed images separate when their
// credentials, referrer policy or integrity checks differ.
const imageLoadKey = (url, opts) => opts
  ? JSON.stringify([url, opts.mode, opts.credentials, opts.policy, opts.integrity, opts.referrer])
  : 'no-cors\0' + url;
const imageOptions = n => {
  const co = $.attr(n, 'crossorigin'), policy = $.attr(n, 'referrerpolicy');
  if (co === null && !policy) return;
  return {mode: co === null ? 'no-cors' : 'cors',
    credentials: co === null || lc(co) === 'use-credentials' ? 'include' : 'same-origin',
    policy: policy ? lc(policy) : undefined};
};
// Both synchronous data URLs and completed requests own a cache entry.
// Eviction drops only that entry. Live elements keep their own descriptors.
const accountImage = (url, key, load) => {
  const {image, body} = load.result;
  const bytes = 2 * url.length + (image ? 4 * image[1] * image[2] : 2 * (body || '').length);
  const cache = url.startsWith('data:') ? inlineCache : imageCache;
  cache.queue.push({key, load, bytes});
  cache.bytes += bytes;
  while (cache.queue.length > 64 || cache.bytes > cache.limit) {
    const old = cache.queue.shift();
    if (imageLoads.get(old.key) === old.load) imageLoads.delete(old.key);
    cache.bytes -= old.bytes;
  }
};
const loadImage = (url, cb, options, object = false) => {
  const key = imageLoadKey(url, options);
  const l = imageLoads.get(key);
  if (l && l.result) { Promise.resolve().then(() => cb(l.result)); return; }
  if (l) { l.waiting.push(cb); return; }
  const blocked = { error: 'blocked by the Content Security Policy' };
  // An <object>'s image was checked against object-src.
  if (!object && !requestAllowed('img', url)) { Promise.resolve().then(() => cb(blocked)); return; }
  const load = { result: null, waiting: [cb] };
  imageLoads.set(key, load);
  loadURL({ kind: 'image', url, method: 'GET', headers: [], body: null, mode: 'no-cors', ...options }, r => {
    if (!object && !r.error && r.url && !requestAllowed('img', url, r.url)) r = blocked;
    const waiting = load.waiting;
    load.waiting = null;
    // Clearing the cache during a request must neither silence its
    // callbacks nor let its completion replace a newer entry.
    const current = imageLoads.get(key) === load;
    if (r.error || r.status >= 400) {
      if (current) imageLoads.delete(key);
    }
    else {
      const clean = u => u.startsWith('data:') || new URL(u).origin === K.originHere();
      const opaque = options?.mode !== 'cors' && (!clean(url) || !clean(r.url || url));
      const image = r.image || $.decodeImage(r.body || '', -1, false, opaque);
      r = load.result = { opaque, status: r.status, mime:r.mime || (!image && mimeOf({list:lowerHeaders(r.headers || [])})?.essence), width: r.width, height: r.height, image, body: image ? '' : r.body };
      if (current && K.cacheDisabled) imageLoads.delete(key);
      else if (current) accountImage(url, key, load);
    }
    for (const f of waiting) f(r);
  });
};
// Fragments select a view after decoding and are not part of the payload.
const inlineImage = url => {
  const m = /^data:([^,]*?)(;base64)?,([^]*)$/i.exec(url.split('#',1)[0]);
  if (!m) return null;
  let body;
  try { body = m[2] ? G.atob(decodeURIComponent(m[3]).replace(/\s+/g, '')) : decodeURIComponent(m[3]); } catch { return null; }
  const image = $.decodeImage(body, -1);
  return { status:200, mime:m[1] || '', width:image ? image[1] : 0, height:image ? image[2] : 0, image, body:image ? '' : body };
};
// The root of an SVG image.
const drawingOf = (r, depth = 0) => {
  if (r.drawing !== undefined) return r.drawing;
  let root = null;
  if (/<svg\b/.test(r.body || '')) {
    let text = r.body;
    try { text = new TextDecoder().decode(Uint8Array.from(text, c => c.charCodeAt(0) & 255)); } catch {}
    try { const d = xmlDocument(text, 'image/svg+xml', K.url); if ($.name(d.documentElement) === 'svg') root = d.documentElement; } catch {}
  }
  // An image document has no active page loader. Its subimages can
  // contain inline data, but must not start external requests or scripts.
  if (root && r.body.includes('<image')) {
    for (const n of root.querySelectorAll('image')) {
      if ($.ns(n) !== 1) continue;
      $.setState(n, $.state(n) | 16384);
      if (depth >= 8) continue;
      const src = $.attr(n, 'href') ?? $.attr(n, 'xlink:href');
      if (!src || !/^\s*data:/i.test(src)) continue;
      let url;
      try { url = new URL(src); } catch { continue; }
      const sub = inlineImage(url.href);
      if (!sub) continue;
      if (sub.image) $.showImage(n, sub.image[0]);
      else {
        const child = drawingOf(sub, depth + 1);
        let frag = '';
        try { frag = decodeURIComponent(url.hash.slice(1)); } catch {}
        if (child) $.showImage(n, child, frag);
      }
    }
  }
  // Likewise the HTML in a foreignObject and what its own styles name.
  if (root && r.body.includes('data:')) {
    for (const n of root.querySelectorAll('img')) {
      if ($.ns(n) !== 0 || depth >= 8) continue;
      const src = $.attr(n, 'src');
      let url;
      try { url = new URL(src.trim()); } catch { continue; }
      const sub = url.protocol === 'data:' ? inlineImage(url.href) : null;
      if (!sub) continue;
      if (sub.image) {
        $.showImage(n, sub.image[0]);
        $.natural(n, sub.width, sub.height);
      } else {
        const child = drawingOf(sub, depth + 1);
        if (!child) continue;
        const style = child.style;
        $.natural(n, child, style.width, style.height, style.fontSize);
        $.showImage(n, child);
      }
    }
    if (/url\(/i.test(r.body)) for (const [i, raw] of $.svgWants(root) || []) {
      const u = unquote(raw).replace(/\\(?:([0-9a-f]{1,6})\s?|(.))/gi, (_, x, c) => (x ? String.fromCodePoint(parseInt(x, 16)) : c));
      const sub = /^data:/i.test(u) ? inlineImage(u) : null;
      $.imageGot(i, sub?.image ? sub.image[0] : -1);
    }
  }
  r.drawing = root;
  return root;
};
// Fetches the images the styles ask for.
K.cssPending = 0;
K.cssImages = (now, print) => {
  K.fontsNow(now);
  for (const [i, raw, filter, source] of $.imageWants(print)) {
    let u, options;
    if (/["']\s*(?:cross-origin|integrity|referrer-policy)\(/i.test(raw)) {
      const parsed = CSSV.parseUrlFn(CSSV.tokenize('url(' + raw + ')')[0]);
      if (!parsed) { $.imageGot(i, -1); continue; }
      u = parsed.url;
      options = cssRequestOptions(parsed);
    } else {
      u = unquote(raw).replace(/\\(?:([0-9a-f]{1,6})\s?|(.))/gi, (_, x, c) => (x ? String.fromCodePoint(parseInt(x, 16)) : c));
    }
    let url, id;
    try {
      if (u && u[0] !== '#') {
        const target = new URL(u, source || K.baseURL());
        if (source && /^https?:/.test(source)) options = {...options, referrer:source};
        if (filter) {
          // Share one inert document per request, but select each filter
          // independently. Explicit cross-origin modifiers require CORS.
          id = decodeURIComponent(target.hash.slice(1));
          target.hash = '';
          if (options?.mode !== 'cors') options = {...options, mode:'same-origin', credentials:'same-origin'};
        }
        url = target.href;
      }
    } catch {}
    if (!url) { $.imageGot(i, -1); continue; }
    K.pending++;
    K.cssPending++;
    loadImage(url, r => {
      if (filter) {
        const root = !r.error && r.status < 400 && !r.opaque && r.mime === 'image/svg+xml' ? drawingOf(r) : null;
        const node = root?.ownerDocument.getElementById(id);
        $.imageGot(i, -1, node && $.ns(node) === 1 && $.name(node) === 'filter' ? node : null);
      } else {
        const image = !r.error && r.status < 400 ? r.image : null, drawing = image || r.error || r.status >= 400 ? null : drawingOf(r);
        $.imageGot(i, image ? image[0] : -1, drawing);
      }
      K.cssPending--;
      K.settle();
    }, options);
  }
};
const imgPending = new WeakSet();
const clearImage = (n, failed = false) => {
  $.showImage(n, -1);
  if ($.name(n) === 'img' && $.ns(n) === 0) $.natural(n, null, failed);
};
const runImageUpdate = (n, force) => {
  const { url: s, d: density } = imageSourceInfo(n);
  const options = imageOptions(n);
  const prev = n[imageInfo];
  if (!s) {
    if (prev) { hide(n, imageInfo, null); clearImage(n); }
    const rawSrc = $.attr(n, 'src');
    if (rawSrc === '' && force) setTimeout(() => { if (!imageSource(n)) fireSimple(n, 'error'); }, 0);
    return;
  }
  let url;
  try { url = new URL(s, K.baseURL()).href; } catch {
    if ($.ns(n) === 1 || $.name(n) === 'img') clearImage(n, true);
    hide(n, imageInfo, { done: true, ok: false, w: 0, h: 0, src: s, currentSrc: '', density });
    setTimeout(() => fireSimple(n, 'error'), 0);
    return;
  }
  const key = imageLoadKey(url, options);
  if (!force && prev && prev.key === key && prev.density === density) return;
  const info = hide(n, imageInfo, { done: false, ok: false, w: 0, h: 0, url, src: s, currentSrc: url, key, density });
  const here = imageLoads.get(key)?.result;
  let frag = '';
  try { frag = decodeURIComponent(new URL(url).hash.slice(1)); } catch {}
  const show = r => {
    if (n[imageInfo] !== info || ($.name(n) === 'video' && n[MOVIE]?.pixels)) return;
    info.done = true;
    info.ok = !r.error && r.status < 400;
    info.cors = options?.mode === 'cors';
    if (info.ok) {
      const image = r.image;
      const svg = image ? null : drawingOf(r);
      if (svg) {
        info.svg = true;
        // Which of its two lengths it has of its own, and its shape.
        info.own = ['width', 'height'].map(a => /^\s*[+]?(\d|\.\d)[^%]*$/.test($.attr(svg, a) || ''));
        const box = ($.attr(svg, 'viewBox') || '').trim().split(/[\s,]+/).map(Number);
        info.ratio = box.length === 4 && box[2] > 0 && box[3] > 0 ? box[2] / box[3] : 0;
        if (/<(?:animate|set)\b/.test(r.body)) {
          info.drawing = svg;
          svgImageTracks(svg,n);
        }
        const style = svg.style;
        [info.w, info.h] = $.natural(n, svg, style.width, style.height, style.fontSize, frag, density);
      } else {
        const raw = image ? image.slice(1) : [r.width || 0, r.height || 0];
        info.w = density !== 1 ? Math.floor(raw[0] / density) : raw[0];
        info.h = density !== 1 ? Math.floor(raw[1] / density) : raw[1];
        $.natural(n, info.w, info.h);
      }
      info.pixels = image;
      info.image = image ? image[0] : -1;
      if (image) $.showImage(n, image[0]); else if (svg) $.showImage(n, svg, frag);
      if (!info.w && !image && !svg) info.ok = false;
    }
    if (!info.ok && ($.ns(n) === 1 || $.name(n) === 'img')) clearImage(n, true);
  };
  const told = () => { for (const w of (info.waiting || []).splice(0)) w(); if (n[imageInfo] === info) fireSimple(n, info.ok ? 'load' : 'error'); };
  if (here && here.status < 400) { show(here); setTimeout(told, 0); return; }
  if (url.startsWith('data:')) {
    // Where a policy may refuse it, the loader checks and reports.
    const r = policies.length ? null : inlineImage(url);
    if (r) {
      // A pending CSS load with this key still owns its waiting callbacks.
      if (!K.cacheDisabled && !imageLoads.has(key)) {
        const load = { result: r, waiting: null };
        imageLoads.set(key, load);
        accountImage(url, key, load);
      }
      show(r);
      setTimeout(told, 0);
      return;
    }
  }
  K.pending++;
  loadImage(url, r => { K.settle(); show(r); told(); }, options);
};
K.image = (n, force = false) => {
  // SVG images have a DOM load lifecycle. Don't also fetch them as CSS URLs.
  if ($.ns(n) === 1) {
    const state = $.state(n);
    if (!(state & 16384)) $.setState(n, state | 16384); // NS_DOM_IMAGE
  }
  if (!force) { runImageUpdate(n, false); return; }
  const s = imageSource(n);
  const options = imageOptions(n);
  if (!s) {
    if (n[imageInfo]) { hide(n, imageInfo, null); clearImage(n); }
  } else {
    let url = '';
    try { url = new URL(s, K.baseURL()).href; } catch {}
    const p = $.parent(n);
    const simple = $.attr(n, 'srcset') === null && !(p && $.kind(p) === 1 && $.name(p) === 'picture');
    const here = simple && url ? imageLoads.get(imageLoadKey(url, options))?.result : null;
    if (here && here.status < 400) { runImageUpdate(n, true); return; }
    const prev = n[imageInfo];
    hide(n, imageInfo, { done: false, ok: false, w: 0, h: 0, url: '', src: '', currentSrc: prev?.currentSrc || '' });
  }
  if (imgPending.has(n)) return;
  imgPending.add(n);
  Promise.resolve().then(() => { imgPending.delete(n); runImageUpdate(n, true); });
};
// ------------------------------------------ Content-Security-Policy
// With a policy from a header, an element in the document keeps its nonce out of
// the attribute, where a style sheet's selectors could read it.
let hidesNonces = false;
K.hideNonce = el => {
  if (!hidesNonces || !(el instanceof HTMLElement || el instanceof SVGElement || el instanceof MathMLElement)) return;
  const nonce = el[NONCE] ?? $.attr(el, 'nonce');
  setStringAttribute(el, 'nonce', '');
  setNonce(el, nonce);
};
// May a URL whose scheme is `has` stand where the source says `want`?
const schemeAllows = (want, has) => has === want || (want === 'http:' && has === 'https:') ||
  (want === 'ws:' && /^(wss|https?):$/.test(has)) || (want === 'wss:' && has === 'https:');
const sourceAllows = (src, u, redirected = false) => {
  if (src === '*') return /^(https?|wss?):$/.test(u.protocol);
  if (src === "'self'") {
    const origin = pageOrigin();
    if (origin === 'null') return false;
    if (u.origin === origin && /^https?:$/.test(u.protocol)) return true;
    // The same host and port, by a WebSocket or a safer scheme.
    const own = new URL(origin);
    return u.hostname === own.hostname && u.port === own.port &&
      (own.protocol === 'http:' ? /^(https|wss?):$/.test(u.protocol) : own.protocol === 'https:' && u.protocol === 'wss:');
  }
  if (/^[a-z][a-z0-9+.-]*:$/i.test(src)) return schemeAllows(lc(src), u.protocol);
  const m = /^(?:([a-z][a-z0-9+.-]*):\/\/)?(\*|(?:\*\.)?[^/:']+)(?::(\d+|\*))?(\/.*)?$/i.exec(src);
  if (!m) return false;
  const [, scheme, host, port, path] = m;
  if (scheme ? !schemeAllows(lc(scheme) + ':', u.protocol) : !/^(https?|wss?):$/.test(u.protocol)) return false;
  if (host !== '*' && (host.startsWith('*.') ? !u.hostname.endsWith(lc(host.slice(1))) : u.hostname !== lc(host))) return false;
  if (port !== '*' && (port || '') !== u.port && !(port && !u.port && String(SPECIAL[u.protocol.slice(0, -1)]) === port)) return false;
  return redirected || !path || (path.endsWith('/') ? u.pathname.startsWith(path) : u.pathname === path);
};
// Report what a policy blocks: the URL, or inline text.
const reportBlocked = (p, name, directive, url, text, element) =>
  violation(p, directive, url === undefined ? 'inline' : reportURL(url), url === undefined && p.get(name).includes("'report-sample'") ? str(text).slice(0, 40) : '', element);
// May on… attributes and javascript: URLs run? Only a caller that gives the
// source it was going to run has the refusal reported.
K.inlineAllowed = (element, source, directive = 'script-src-attr') => {
  if (!K.may('scripts')) return false;
  let may = true;
  for (const p of policies) {
    const name = [directive, 'script-src', 'default-src'].find(x => p.has(x));
    if (!name || (p.get(name).includes("'unsafe-inline'") && !p.get(name).some(s => /^'(nonce|sha\d+)-/.test(s)))) continue;
    if (!p.report) may = false;
    if (source !== undefined) reportBlocked(p, name, directive, undefined, source, element);
  }
  return may;
};
// Does every policy let the element load the URL, or with no URL its own text?
// The element is null for what a module imports.
const allowed = (n, kind, url, own) => {
  if (kind === 'script' && !K.may('scripts')) return false;
  let may = true;
  for (const p of policies) {
    const name = [kind + '-src-elem', kind + '-src', 'default-src'].find(x => p.has(x));
    if (!name) continue;
    const list = p.get(name), nonce = n && (n[NONCE] ?? $.attr(n, 'nonce'));
    if (!n && list.some(s => /^'(nonce-.*|strict-dynamic)'$/.test(s))) continue;
    if (nonce && list.includes(`'nonce-${nonce}'`)) continue;
    const text = url === undefined ? own ?? $.text(n) : '';
    if (url === undefined && list.some(s => { const m = /^'sha(256|384|512)-(.+)'$/.exec(s); return m && K.ask('hash', { bits: m[1], text }).hash === m[2].replace(/-/g, '+').replace(/_/g, '/'); })) continue;
    const strict = list.some(s => /^'(nonce|sha\d+)-/.test(s));
    if (url === undefined ? list.includes("'unsafe-inline'") && !strict : list.some(s => sourceAllows(s, new URL(url)))) continue;
    const what = url === undefined ? (kind === 'script' ? 'execute inline script' : 'apply inline style') : `load the ${kind === 'script' ? 'script' : kind === 'style' ? 'stylesheet' : kind} '${url}'`;
    G.console.error(`${p.report ? '[Report Only] ' : ''}Refused to ${what} because it violates the following Content Security Policy directive: "${name} ${list.join(' ')}".`);
    reportBlocked(p, name, kind === 'script' || kind === 'style' ? `${kind}-src-elem` : `${kind}-src`, url, text, n);
    if (!p.report) may = false;
  }
  return may;
};
K.style = (n, parsed) => {
  if (policies.length && !allowed(n, 'style')) { $.setValue(n, ''); return; }
  if (n[IMPORTED] || $.value(n) !== null) { $.setValue(n, null); hide(n, IMPORTED, 0); }
  const type = $.attr(n, 'type');
  if (type && lc(type) !== 'text/css') return;
  const text = $.text(n);
  // Both parser-created and dynamically inserted sheets delay window load.
  K.pending++;
  // A stylesheet load is a resource task. Scheduling a timer here can
  // push discovery of its images past the first render on a clock tick.
  const loaded = () => queueTask(() => { fireSimple(n, 'load'); K.settle(); });
  const hasAt = text.includes('@');
  if (!hasAt || !/@import/i.test(text)) {
    let loweredText = null;
    if (hasAt && /@supports/i.test(text)) { hide(n, IMPORTED, ++importSeq); loweredText = giveText(n, text); }
    if (n[RULED] || (hasAt && /@(font-face|supports)/i.test(text))) readFonts(n, text, K.baseURL(), loweredText);
    loaded();
    return;
  }
  const turn = hide(n, IMPORTED, ++importSeq);
  if (parsed && $.attr(n, 'media') && !$.media($.attr(n, 'media'))) parsed = false;
  if (parsed) K.sheets++;
  withImports(text, K.baseURL(), [], (t, chunks) => {
    if (n[IMPORTED] === turn) { const loweredText = giveText(n, t, text, K.baseURL(), chunks); readFonts(n, t, K.baseURL(), loweredText); }
    if (parsed) { K.sheets--; parse(); }
    loaded();
  }, hide(n, IMPORTS, new Map()));
};
const IMPORTED = $.symbol('imported');
let importSeq = 0;

// ------------------------------------------------------------ scripts
K.pending = 0;
const LINE = $.symbol('line');
const isClassic = n => {
  const type = $.attr(n, 'type');
  if (type === null) {
    if ($.ns(n) === 1) return true;
    const lang = $.attr(n, 'language');
    if (lang === null || lang === '') return true;
    return isJsMime('text/' + lc(lang));
  }
  if (type === '') return true;
  return isJsMime(lc(type.replace(/^[\t\n\f\r ]+|[\t\n\f\r ]+$/g, '')));
};
const isModule = n => lc($.attr(n, 'type') || '') === 'module';
const isImportMap = n => lc($.attr(n, 'type') || '') === 'importmap';
const scriptSource = n => $.ns(n) === 1 ? $.attr(n, 'href') ?? $.attr(n, 'xlink:href') : $.attr(n, 'src');
const runScript = (n, text, quiet) => {
  if (K.scriptsDisabled) return;
  const src = scriptSource(n), line = src ? 1 : n[LINE] || 1;
  let url = K.url;
  if (src) try { url = new URL(src, K.baseURL()).href; } catch {}
  const prev = K.currentScript, q = K.quiet;
  K.currentScript = $.kind($.root(n)) === 11 ? null : n;
  K.quiet = quiet;
  try { $.run(text, url, line, rememberScript); }
  catch (e) { report(e); }
  finally { K.currentScript = prev; K.quiet = q; }
};
// A script is prepared for a particular document. Removing it from the
// tree alone does not cancel it, but adoption into a different document
// suppresses both evaluation and the load/error steps at execution time.
const scriptJob = (n, job) => {
  const owner = document;
  return () => { if (docOf(n) === owner) job(); };
};
// Loads a module script's graph; run() gets a function that evaluates it.
const moduleScript = (n, run, text = $.text(n)) => {
  const src = scriptSource(n);
  const owner = document;
  let url;
  // Ordered and deferred scripts wait for this one, so it still takes its turn.
  if (src !== null) try { url = new URL(src, K.baseURL()).href; } catch { setTimeout(() => run(scriptJob(n, () => fireSimple(n, 'error'))), 0); return; }
  if (!allowed(n, 'script', url)) { run(scriptJob(n, () => fireSimple(n, 'error'))); return; }
  K.pending++;
  const failed = f => { if (f.fetch) fireSimple(n, 'error'); else report(f.e || f); };
  (async () => {
    let go = () => {};
    try {
      const m = src === null ? inlineModule(text, n[LINE] || 1) : fetchModule(url, undefined, $.attr(n, 'integrity') ?? undefined);
      await loadGraph(m);
      go = () => {
        const done = () => { if (src !== null) fireSimple(n, 'load'); };
        try { const wait = runModule(m); if (wait) wait.then(done, e => { report(e); done(); }); else done(); } catch (e) { report(e); done(); }
      };
    } catch (f) { go = () => failed(f); }
    run(() => { if (docOf(n) === owner) go(); });
    K.settle();
  })();
};
const fetchScript = (n, cb) => { let url; try { url = new URL(scriptSource(n), K.baseURL()).href; } catch { setTimeout(() => cb(null), 0); return; } if (!allowed(n, 'script', url)) { setTimeout(() => cb(null), 0); return; } K.pending++; const done = r => { cb(!r.error && r.status < 400 ? r.body || '' : null); K.settle(); }, e = early.get(url); if (e) { early.delete(url); if (e.result) Promise.resolve().then(() => done(e.result)); else e.then = done; return; } const mode = $.attr(n, 'crossorigin') === null ? 'no-cors' : 'cors'; const integrity = $.attr(n, 'integrity') || ''; loadURL({ kind: 'script', url, method: 'GET', headers: [], body: null, mode, integrity }, done); };
// Scripts a page adds with async set to false run in the order it added them.
let scriptOrder = [];
const inOrder = () => {
  const job = { run: null };
  scriptOrder.push(job);
  return go => {
    job.run = go;
    // A script here can add others, or make the next one ready.
    while (scriptOrder[0]?.run) { const { run } = scriptOrder.shift(); run(); }
  };
};
// A script element became connected, or got its source, other than by the parser.
K.script = n => {
  if (K.scriptsDisabled) return;
  const st = $.state(n);
  if (st & 16 || !$.connected(n) || docOf(n) !== document) return;
  if (isImportMap(n)) { $.setState(n, st | 16); const map = scriptText(n); if (map !== null && allowed(n, 'script')) K.importMap(map); return; }
  if (!isClassic(n) && !isModule(n)) return;
  const src = scriptSource(n);
  if (src === null && !$.text(n)) return;
  hide(n, FORCE_ASYNC, forcedAsync(n));
  const ordered = $.name(n) === 'script' && !$.ns(n) && !n.async;
  $.setState(n, st | 16);
  const text = src === null ? scriptText(n) : '';
  if (text === null) return;
  if (src === '') { setTimeout(() => fireSimple(n, 'error'), 0); return; }
  if (isModule(n)) { moduleScript(n, ordered ? inOrder() : go => go(), text); return; }
  if ($.attr(n, 'nomodule') !== null) return;
  if (src === null) { if (allowed(n, 'script', undefined, text)) runScript(n, text); return; }
  const owner = document;
  const turn = ordered ? inOrder() : go => go();
  fetchScript(n, t => turn(() => {
    if (docOf(n) !== owner) return;
    if (t === null) { fireSimple(n, 'error'); return; }
    runScript(n, t, true);
    fireSimple(n, 'load');
  }));
};
const setReady = s => { K.readyState = s; fireSimple(document, 'readystatechange'); };
// Templates with a shadowrootmode become shadow roots.
const declareShadow = t => {
  const host = $.parent(t), mode = lc($.attr(t, 'shadowrootmode') || '');
  if (!host || $.kind(host) !== 1 || $.shadow(host, false) || !/^(open|closed)$/.test(mode) || !canHost(host) || (!host.ownerDocument.defaultView ? false : customs.get(customName(host))?.noShadow)) return;
  const has = a => $.attr(t, a) !== null;
  const adoptedAttr = has('shadowrootadoptedstylesheets') ? $.attr(t, 'shadowrootadoptedstylesheets') : null;
  const refTarget = has('shadowrootreferencetarget') ? $.attr(t, 'shadowrootreferencetarget') : null;
  const s = makeShadow(host, mode, { declared: true, registry: has('shadowrootcustomelementregistry') ? null : undefined, delegatesFocus: has('shadowrootdelegatesfocus'), clonable: has('shadowrootclonable'), serializable: has('shadowrootserializable'), slotAssignment: lc($.attr(t, 'shadowrootslotassignment') || '') === 'manual' ? 'manual' : 'named', referenceTarget: refTarget, adoptedStylesheetsAttr: adoptedAttr }), content = t.content;
  removeNode(t);
  declareShadows(content);
  insertNode(s, content, null);
  if (adoptedAttr) {
    const sheets = [];
    for (const token of adoptedAttr.trim().split(/\s+/).filter(Boolean)) {
      let url = null;
      try { url = K.resolveImport?.(token, K.baseURL()) || new URL(token, K.baseURL()).href; } catch {}
      if (url && /^data:text\/css/i.test(url)) {
        const comma = url.indexOf(',');
        if (comma >= 0) {
          const meta = url.slice(5, comma), raw = url.slice(comma + 1);
          const css = /;base64/i.test(meta) ? atob(raw) : decodeURIComponent(raw);
          const sh = new G.CSSStyleSheet();
          sh.replaceSync(css);
          sheets.push(sh);
        }
      }
    }
    if (sheets.length) s.adoptedStyleSheets = sheets;
  }
};
const declareShadows = root => { for (const x of $.query(root, 'template', true)) if ($.ns(x)) continue; else if ($.attr(x, 'shadowrootmode') !== null) { if ($.parent(x) !== root) declareShadow(x); } else declareShadows(x.content); };
// The document's parser. It stops at each script, which may write more source
// to come before the rest.
const parser = { on: false, constructing: false, lines: 0, busy: false, rest: '', written: '', closed: true, level: 0, wait: null, deferred: [], xml: null, seen: [] };
// A stopped parser keeps the nodes it already produced. The current
// script finishes, but pending scripts and the rest of the input do not.
let loadGeneration = 0;
const stopParsing = () => {
  loadGeneration++;
  if (parser.on) parser.aborted = true;
  parser.on = false;
  parser.closed = true;
  parser.network = null;
  parser.rest = parser.written = '';
  parser.wait = null;
  parser.deferred.length = 0;
  early.clear();
  K.parsed = K.loadedSoon = true;
  setReady('complete');
};
K.stopLoading = () => {
  if (K.abortNavigation) K.abortNavigation();
  cancelRefresh();
  const loading = K.readyState !== 'complete';
  // Stopping a subframe releases its parent's load delay. If only
  // children were outstanding, the parsed parent still fires load.
  const finish = loading && K.parsed && K.pending > 0 && K.stopFrameLoads() && !K.pending;
  // Release a same-process parent's load delay before stop() returns.
  // An asynchronous host reply could instead release a replacement frame.
  const local = loading && !finish && K.localLoad && !!K.frameParent;
  $.post('stop', JSON.stringify({ loading: loading && !finish, local }));
  if (finish) { K.loadedSoon = true; finishLoad(); }
  else if (loading) {
    stopParsing();
    if (local) K.frameParent.localFrameLoaded(K.framePlace, K, true);
  }
};
// What the parser's new elements need done.
const settleParsed = () => {
  for (const n of parser.xml ? parser.seen.splice(0) : $.seen()) {
    const name = $.name(n);
    if (name === 'track') K.hasTracks = true;
    if (!$.connected(n)) continue;
    if ($.attr(n,'autofocus')!==null) K.offerAutofocus(n);
    if ($.attr(n,'nonce')) K.hideNonce(n);
    if ((name === 'animate' || name === 'animateMotion' || name === 'animateTransform' || name === 'set') && $.ns(n) === 1) svgMount(n);
    else if (isPermissionTag(name)) K.permissionAttached(n);
    else if (name === 'link') K.link(n, true);
    else if (name === 'img' || (name === 'embed' && !K.isEmbedFrame(n)) || ($.ns(n) === 1 && name === 'image') || (name === 'input' && lc($.attr(n, 'type') || '') === 'image')) K.image(n);
    else if (name === 'audio' || name === 'video') {
      K.media(n);
      if (name === 'video' && $.attr(n, 'poster')) K.image(n);
      if ($.first(n)) K.syncTextTracks(n);
    }
    // A script inside a media element runs before the rest of its tracks.
    else if (name === 'track') { const media = $.parent(n); if (media instanceof HTMLMediaElement) K.syncTextTracks(media); }
    else if (name === 'iframe' || name === 'frame' || name === 'object' || (name === 'embed' && K.isEmbedFrame(n))) K.frameChanged(n);
    else if (name === 'style') K.style(n, true);
    else if (name === 'meta') {
      if (!K.bypassCSP && lc($.attr(n, 'http-equiv') || '') === 'content-security-policy') addPolicy(str($.attr(n, 'content')));
      K.meta(n);
    }
    else if (name === 'template') { if ($.attr(n, 'shadowrootmode') !== null) declareShadow(n); else declareShadows(n.content); }
    else if (customs.size && customs.has(customName(n))) upgrade(n, true);
  }
  // The parser links native nodes without going through insertInto.
  // Refresh only IDs with observers, before the next parser script,
  // without requesting mutation records for every ordinary element.
  const ids = faceReactions && document[CE_FORM_IDS];
  if (ids?.size) {
    const batch = [];
    for (const id of ids.keys()) ceRetarget(batch, document, id);
    ceFlush(batch);
  }
};
// A script element the parser came to: run it, or note what it waits for.
const parsedScript = n => {
  if (K.scriptsDisabled) return;
  if ($.state(n) & 16 || !$.connected(n)) return;
  // The parser's own text needs no policy.
  if ($.text(n)) hide(n, SCRIPT_TEXT, $.text(n));
  if (isImportMap(n)) { $.setState(n, $.state(n) | 16); if (docOf(n) === document && allowed(n, 'script')) K.importMap($.text(n)); return; }
  if (!isClassic(n) && !isModule(n)) return;
  const src = scriptSource(n), later = $.attr(n, 'async') !== null;
  if (src === null && !$.text(n)) return;
  $.setState(n, $.state(n) | 16);
  // A parser can still have an open element that another document
  // adopted before this script arrived.
  if (docOf(n) !== document) return;
  if (src === '') { setTimeout(() => fireSimple(n, 'error'), 0); return; }
  if (isModule(n)) {
    if (later) { moduleScript(n, go => go()); return; }
    const job = { run: null };
    parser.deferred.push(job);
    moduleScript(n, go => { job.run = go; parse(); });
    return;
  }
  if ($.attr(n, 'nomodule') !== null) return;
  if (src === null) {
    if (!allowed(n, 'script')) return;
    const run = scriptJob(n, () => runScript(n, $.text(n)));
    if (K.sheets > 0) parser.wait = { get run() { return K.sheets > 0 ? null : run; } };
    else run();
    return;
  }
  const job = { run: null };
  const owner = document;
  const ready = t => () => {
    if (docOf(n) !== owner) return;
    if (t === null) fireSimple(n, 'error');
    else { runScript(n, t, later); fireSimple(n, 'load'); }
  };
  if (later) { fetchScript(n, t => ready(t)()); return; }
  if ($.attr(n, 'defer') !== null) parser.deferred.push(job);
  else parser.wait = { get run() { return K.sheets > 0 ? null : job.run; } };
  fetchScript(n, t => { job.run = ready(t); parse(); });
};
const runParsed = f => {
  const outer = parser.written;
  parser.written = '';
  parser.level++;
  try { f(); }
  finally {
    parser.level--;
    parser.written += outer;
    // Finish this script's jobs before the parser inserts more nodes.
    // The VM defers a nested checkpoint while author script is running.
    $.checkpoint();
  }
};
// Parser edits bypass insertBefore. Queue them before the microtask
// checkpoint for the next script, preserving siblings as of each edit.
const parseHTML = (html, final, prepared) => {
  let records = null;
  if (observers.length) {
    // The form registry only needs a single wakeup per parser batch.
    // Avoid allocating wrappers for every parsed node in that case.
    if (observers.length !== 1 || !K.batchForms(observers[0])) records = [];
  }
  // A constructor can attach its shadow tree before the parser has
  // inserted any light children. Reassign only roots whose host changed.
  const slots = K.shadows ? [] : null;
  const script = html === null ? $.parseEnd(records, slots) : $.feed(html, final, records, customs.size, prepared, slots);
  if (slots?.length) for (const root of new Set(slots)) assignSlots(root);
  if (records) for (let i=0; i<records.length; i+=5) {
    const parent=records[i], n=records[i+1], prev=records[i+2], next=records[i+3];
    if (records[i+4]) record('childList', parent, {added:nodeList([n]), prev, next});
    else {
      watchRemoved(n, parent);
      record('childList', parent, {removed:nodeList([n]), prev, next});
    }
  }
  return script;
};
// An array from feed() is a pending custom start tag. Keep the token
// and the rest of the input in JS while the constructor runs. Nested
// fragment parsing is then free to use the native tokenizer buffers.
const constructParsed = (tag, written) => {
  const name = tag[0];
  let is = null;
  if (!name.includes('-')) for (let i=1; i<tag.length; i+=2) if (tag[i] === 'is') is = tag[i+1];
  parser.constructing = true;
  try {
    if (!written) $.checkpoint();
    const el = makeElement(document, name, is, !written);
    for (let i=1; i<tag.length; i+=2) $.setAttr(el, tag[i], tag[i+1]);
    for (let i=1; i<tag.length; i+=2) attrChanged(el, tag[i], null, tag[i+1]);
    return el;
  } finally { parser.constructing = false; }
};
// Source a script writes: it comes before what is left.
const parseWritten = h => {
  parser.written += h;
  let prepared = null;
  while (!parser.wait) {
    const n = parseHTML(parser.written, false, prepared);
    prepared = null;
    parser.written = $.rest();
    settleParsed();
    if (!n) return;
    if (n === true) continue; // inserted, before the first child
    if (Array.isArray(n)) { prepared = constructParsed(n, true); continue; }
    runParsed(() => parsedScript(n));
  }
};
// Parse on as far as the scripts allow.
const parse = () => {
  if (parser.busy) return;
  parser.busy = true;
  let prepared = null;
  try {
    for (;;) {
      if (parser.wait) {
        const run = parser.wait.run;
        if (!run) return;
        parser.wait = null;
        runParsed(run);
        parser.rest = parser.written + parser.rest;
        parser.written = '';
        continue;
      }
      if (parser.on) {
        let n = null;
        if (parser.xml) {
          try { n = parser.xml(); } catch (e) { if (!e.xml) throw e; parser.xml = () => null; xmlFailed(document, e.message); }
        } else {
          n = parseHTML(parser.rest, parser.closed, prepared);
          prepared = null;
          parser.lines += $.feedLines();
          if (n && n !== true && !Array.isArray(n) && $.attr(n, 'src') === null) hide(n, LINE, 1 + parser.lines - ($.text(n).match(/\n/g) || []).length);
          parser.rest = n || !parser.closed ? $.rest() : '';
        }
        settleParsed();
        if (initialPosition && document.body) restorePosition(false);
        if (n === true) continue;
        if (Array.isArray(n)) { prepared = constructParsed(n, false); continue; }
        if (n) {
          $.checkpoint();
          runParsed(() => parsedScript(n));
          parser.rest = parser.written + parser.rest;
          parser.written = '';
          continue;
        }
        if (!parser.closed) return;
        parser.on = false;
        if (!parser.xml) parseHTML(null, true);
        settleParsed();
        K.times.domInteractive = K.now();
        setReady('interactive');
      }
      while (parser.deferred.length) {
        if (!parser.deferred[0].run || K.sheets > 0) return;
        parser.deferred.shift().run();
      }
      if (K.parsed) return;
      const generation = loadGeneration;
      K.times.domContentLoadedEventStart = K.now(); $.lifecycle('DOMContentLoaded');
      if (document[LIST]?.get('DOMContentLoaded')?.length || G[LIST]?.get('DOMContentLoaded')?.length) fireSimple(document, 'DOMContentLoaded', true);
      K.times.domContentLoadedEventEnd = K.now();
      if (generation !== loadGeneration) return;
      K.parsed = true;
      K.startWorkerMessages();
      K.settle(true);
      return;
    }
  } finally { parser.busy = false; }
};
K.boot = () => { settleParsed(); fetchAhead(parser.rest); parse(); };
K.documentChunk = r => {
  if (r.navTiming) K.times.network = r.navTiming;
  if (!parser.on || r.documentStream !== parser.network) return;
  const first = !parser.lines && !parser.rest;
  parser.rest += r.text;
  if (first && r.text.length >= 32) fetchAhead(r.text);
  if (r.end) { parser.network = null; parser.closed = true; }
  parse();
};
// Scripts, stylesheets, and modulepreload links the page is sure to ask for are fetched side by side.
const early = new Map(); // URL -> {result} or {then}
const fetchAhead = html => {
  if (policies.length || html.length < 32) return;
  const headRaw = html.length > 32768 ? html.slice(0, 32768) : html;
  if (/<base\b|security-policy/i.test(headRaw)) return;
  if (html.length > 32768 && (html.includes('<base') || html.includes('<BASE') || html.includes('security-policy') || html.includes('SECURITY-POLICY'))) {
    if (/<base\b|<meta[^>]*security-policy/i.test(html)) return;
  }
  const headClean = headRaw.includes('<!--') ? headRaw.replace(/<!--[^]*?-->/g, '') : headRaw;
  const base = K.baseURL();
  // Preload stylesheets first, then ES modulepreload links from the head so CSS and JS overlap with HTML parsing.
  const hasImportMap = /<script\b[^>]*\btype\s*=\s*["']?importmap\b/i.test(headClean);
  if (/<link\b/i.test(headClean)) {
    const modUrls = [];
    for (const m of headClean.matchAll(/<link\b([^>]*)>/gi)) {
      const attrs = m[1];
      const relM = /\brel\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i.exec(attrs);
      if (!relM) continue;
      const rels = lc(relM[1] || relM[2] || relM[3]).split(/\s+/);
      const hrefM = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i.exec(attrs);
      if (!hrefM) continue;
      const href = hrefM[1] || hrefM[2] || hrefM[3];
      if (!href || href.startsWith('data:')) continue;
      let url;
      try { url = new URL(href, base).href; } catch { continue; }
      if (rels.includes('stylesheet') && !rels.includes('alternate') && !/\b(disabled|media)\b/i.test(attrs)) {
        const key = 'stylesheet\0' + url;
        if (!preloaded.has(key) && allowed(null, 'style', url)) {
          const entry = { result: null, waiters: [] };
          preloaded.set(key, entry);
          loadURL({ kind: 'stylesheet', url, method: 'GET', headers: [], body: null }, r => {
            entry.result = r;
            const waiters = entry.waiters.splice(0);
            for (const w of waiters) w(r);
          });
        }
      } else if (!K.scriptsDisabled && !hasImportMap && rels.includes('modulepreload')) {
        const asM = /\bas\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i.exec(attrs);
        const as = asM ? lc(asM[1] || asM[2] || asM[3]) : 'script';
        if (as === 'script' || as === '') modUrls.push(url);
      }
    }
    for (const url of modUrls) K.fetchModule(url);
  }
  if (K.scriptsDisabled) return;
  const scriptSrc = html.length <= 65536
    ? (html.includes('<!--') ? html.replace(/<!--[^]*?-->/g, '') : html)
    : headClean;
  if (!/<script\b[^>]*\ssrc\s*=/i.test(scriptSrc)) return;
  const urls = new Set();
  for (const m of scriptSrc.matchAll(/<script\b([^>]*)>|<(template|noscript|textarea|style|xmp)\b[^]*?<\/\2\s*>/gi)) {
    if (!m[1]) continue;
    const src = /\ssrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i.exec(m[1]);
    if (!src) continue;
    let url;
    try { url = new URL(src[1] || src[2] || src[3], base).href; } catch { continue; }
    if (/\btype\s*=\s*(?:"module"|'module'|module(?:\s|$))/i.test(m[1])) {
      if (!hasImportMap && !/\bintegrity\b/i.test(m[1])) K.fetchModule(url);
      continue;
    }
    if (/\s(type|nomodule|async|integrity)\b/i.test(m[1])) continue;
    urls.add(url);
  }
  if (urls.size < 2) return;
  for (const url of urls) { const e = { result: null, then: null }; early.set(url, e); loadURL({ kind: 'script', url, method: 'GET', headers: [], body: null }, r => { if (e.then) e.then(r); else e.result = r; }); }
};
// document.open, write and close.
const clearDocumentListeners = (d, keepWindow = false) => {
  if (d === document && !keepWindow) clearListeners(G);
  if (!anyNodeListeners && !$.walkNext(d, d, -4)) return;
  const roots = [d];
  while (roots.length) {
    const root = roots.pop();
    for (let n = root; n; n = $.walkNext(n, root, -2)) {
      clearListeners(n);
      if (K.shadows && $.kind(n) === 1) {
        const shadow = $.shadow(n, false);
        if (shadow) roots.push(shadow);
      }
    }
  }
};
K.open = (d, keepWindow = false) => {
  if (d === document && parser.constructing) fail('InvalidStateError', 'The parser is constructing a custom element');
  const replacing = d === document && parser.network && !parser.busy;
  if (d === document && (unloading || parser.aborted || (parser.on && !replacing) || parser.level)) return;
  if (replacing) {
    $.post('cancelDocument', JSON.stringify({loaderId:parser.network}));
    early.clear();
  }
  clearDocumentListeners(d, keepWindow);
  if (d !== document) { for (const c of $.kids(d, false)) removeNode(c); hide(d, WRITTEN, ''); return; }
  // document.open() from another same-origin window adopts the entry
  // document's URL without its fragment. The existing session-history
  // entry keeps its URL until a history operation replaces it.
  const owner = $.incumbent();
  if (owner && owner !== G && owner.document && owner.document !== d) {
    const url = owner.document.URL.split('#')[0];
    if (/^https?:/.test(url) && new URL(url).origin === K.originHere()) {
      K.url = url;
      K.base = null;
    }
  }
  cancelRefresh();
  for (const c of $.kids(d, false)) removeNode(c);
  $.focus(null);
  Object.assign(parser, { on: true, busy: false, cr: false, lines: 0, rest: '', written: '', closed: false, network: null, wait: null, deferred: [] });
  $.parseOpen(d, replacing, K.srcdoc);
  loadGeneration++;
  K.parsed = false; K.loadedSoon = false; K.loaded = K.loadComplete = false;
  K.readyState = 'loading';
  // The initial empty document reports no load of its own. The one that
  // replaces it does. The host reports the load of an <object>.
  if (K.frameParent && !K.svgObject) K.localLoad = true;
};
K.write = (d, h) => {
  if (d === document && parser.constructing) fail('InvalidStateError', 'The parser is constructing a custom element');
  if (d !== document) { if (d[WRITTEN] === undefined) K.open(d); hide(d, WRITTEN, d[WRITTEN] + h); for (const c of $.kids(d, false)) removeNode(c); $.parse(d, null, d[WRITTEN]); return; }
  if (parser.aborted || K.quiet) return; // scripts that load on their own write nothing
  if (parser.level) { parseWritten(h); return; }
  if (!parser.on || (parser.network && !parser.busy)) K.open(d);
  // A line end can be split between two calls.
  if (parser.cr && h[0] === '\n') h = h.slice(1);
  if (h) parser.cr = h.endsWith('\r');
  parser.rest += h;
  parse();
};
K.close = d => {
  if (d === document && parser.constructing) fail('InvalidStateError', 'The parser is constructing a custom element');
  if (d !== document) { hide(d, WRITTEN, undefined); return; }
  if (K.quiet || !parser.on || parser.network || parser.closed || parser.level) return;
  parser.closed = true;
  parse();
};
const WRITTEN = $.symbol('written');
const finishLoad = () => {
  const firstFrame = initialScript;
  initialScript = false;
  if (pendingDirective) {
    const target = updateFragmentTarget(pendingDirective);
    pendingDirective = null;
    if (target.n) K.revealFragment(target);
  } else if (K.url.includes('#')) {
    const target = updateFragmentTarget(K.url);
    if (target.n && initialHash === K.url) K.revealFragment(target);
  }
  initialHash = null;
  K.loaded = true;
  K.svgEpoch = K.now();
  if (svgTracks.size) svgSample();
  K.times.domComplete = K.now(); setReady('complete');
  K.times.loadEventStart = K.now(); if (hasWinListener('load')) fire(G, new Event('load')); K.times.loadEventEnd = K.now();
  K.finishNavigationTiming();
  if (K.svgObject && K.contentType === 'image/svg+xml') K.sendIntrinsic();
  $.lifecycle('load');
  if (firstFrame) embedder.initialFrameLoaded(K.framePlace);
  else if (K.frameParent && K.localLoad)
    K.frameParent.localFrameLoaded(K.framePlace, K);
  // Navigation from the embedding element's load listener still
  // replaces this entry, even after the child's window load ended.
  K.loadComplete = true;
  if (!K.left && hasWinListener('pageshow')) fire(G, new PageTransitionEvent('pageshow'));
  if (!K.left && initialPosition) restorePosition(true);
  if (!K.left && hasWinListener('pagereveal')) requestAnimationFrame(() => {
    if (!K.left) fire(G,new PageRevealEvent('pagereveal'));
  });
  if (K.loaded) armRefresh();
};
// One resource finished; fire load when nothing is outstanding.
K.settle = (first, immediate = false) => {
  if (!first) K.pending--;
  if (K.parsed && K.pending <= 0 && !K.loadedSoon) {
    K.loadedSoon = true;
    const generation = loadGeneration;
    const complete = () => {
      if (generation !== loadGeneration) return;
      if (!K.loaded) K.cssImages(true);
      if (K.pending > 0) { K.loadedSoon = false; return; }
      finishLoad();
    };
    if (initialScript || immediate) complete();
    else setTimeout(complete, 0);
  }
};
// A sandbox that makes an origin of its own for the document keeps it from
// what the real one has stored.
const seal = () => {
  for (const k of ['localStorage', 'sessionStorage']) getter(k, () => fail('SecurityError', `Failed to read the '${k}' property from 'Window': The document is sandboxed and lacks the 'allow-same-origin' flag.`));
  K.cookieGet = () => fail('SecurityError', "Failed to read the 'cookie' property from 'Document': The document is sandboxed and lacks the 'allow-same-origin' flag.");
  K.cookieSet = () => fail('SecurityError', "Failed to set the 'cookie' property on 'Document': The document is sandboxed and lacks the 'allow-same-origin' flag.");
};
// The host calls start(url, html, options) to commit a document.
K.start = (url, html, o) => {
  if (o.initialWindow && K.initialBlank) {
    // The document itself is replaced. Keep references to its old tree
    // valid and cancel any deferred load of the empty document.
    loadGeneration++;
    cancelRefresh();
    hide(document, DOC, {url:K.url, type:K.contentType, charset:K.charset, quirks:$.quirks()});
    document = K.document = $.document(true);
    expose('document',document);
    K.located(document);
    K.parsed = K.loadedSoon = K.loaded = K.loadComplete = false;
    K.readyState = 'loading';
    K.times = {};
    K.pending = 0;
    parser.aborted = false;
    parser.lines = 0;
    hist.length = 0;
    historyHead = 0;
    currentState = null;
  }
  if (o.debugMask !== undefined) {
    watchingScripts = true;
    $.debugMask(o.debugMask);
  }
  if (o.asyncDepth) $.asyncDepth(o.asyncDepth);
  if (o.violationLimits) K.watchViolations(o.violationLimits);
  K.disableScripts(!!o.scriptsDisabled);
  K.cacheDisabled = !!o.cacheDisabled;
  o = o || {};
  K.hostIDB = !!o.hostIDB;
  K.hostCache = o.hostIDB !== undefined || !!embedder?.hostCache;
  K.crossOriginIsolated = !!o.crossOriginIsolated;
  K.hidden = o.hidden === undefined && o.frame && embedder ? !!embedder.hidden : !!o.hidden;
  K.tabBlurred = o.tabBlurred === undefined && o.frame && embedder ? !!embedder.tabBlurred : !!o.tabBlurred;
  // A navigated document's time origin is the navigation's start.
  const sinceNavigation = o.navTiming?.elapsed ?? 0;
  originTicks = $.clockTicks() - Math.round(sinceNavigation * 10);
  K.url = fragmentURL(url); K.origin = Date.now() - Math.round(sinceNavigation); K.sandbox = o.sandbox || null;
  if (K.sandbox && embedder) (treeState.sandboxed ??= new WeakMap()).set(G, K);
  K.base = o.base || (o.worker && !/^https?:/.test(K.url) ? o.origin : undefined);
  // Blank and srcdoc documents inherit the creator's live origin.
  // Assigning document.domain must not change the network/storage origin.
  const inherited = embedder && /^about:/.test(K.url) && K.may('same-origin');
  K.mediaCluster = inherited ? embedder.mediaCluster : o.mediaCluster;
  K.domainRecord = inherited ? embedder.domainRecord : {domain:null};
  K.originAgentCluster = inherited ? embedder.originAgentCluster :
    !K.may('same-origin') || K.crossOriginIsolated || (o.originAgentCluster ?? G.isSecureContext);
  const secure = o.worker?.service ? true : G.isSecureContext;
  if (!secure) {
    K.insecure();
    navInsecure();
    delete G.AudioEncoder;
    delete G.AudioDecoder;
    delete G.VideoEncoder;
    delete G.VideoDecoder;
    delete G.ImageDecoder;
    delete G.ImageTrack;
    delete G.ImageTrackList;
  }
  K.offline = !!o.offline; K.referrer = o.referrer || ''; K.userAgent = o.userAgent; K.touchPoints = o.touch | 0; if (K.touchPoints) touchHandlers(); K.opener = o.opener; K.bypassCSP = !!o.bypassCSP; if (embedder) K.docs = true; if (embedder && /^about:/.test(url)) { if (!o.base) K.base = embedder.baseURL(); for (const [k, v] of embedder.cookies()) cookies.set(k, v); K.userAgent = embedder.userAgent; K.referrer = o.referrer || embedder.url; } if (o.frame) K.enterFrame(o.frame); if (o.worker) { K.enterWorker(o); return; } K.serviceClient(o.service); K.status = o.status; policies = []; if (!K.bypassCSP) for (const c of o.csp || []) addPolicy(c); if (!K.bypassCSP) for (const c of o.cspReport || []) addPolicy(c, true); if (embedder && /^(about|blob):/.test(url)) { for (const c of embedder.policyTexts()) addPolicy(c); for (const c of embedder.reportPolicyTexts?.() || []) addPolicy(c, true); } hidesNonces = policies.length > 0; K.times.domLoading = 0;
  K.times.url = K.url;
  K.times.serverTiming = o.serverTiming;
  K.times.network = o.navTiming;
  K.localLoad = o.frame?.localLoad;
  K.isSubframe = !!o.frame;
  if (o.frame?.sight) K.setFrameSight?.(o.frame.sight);
  K.tabHistory = o.tabHistory;
  if (!embedder && o.windowName) windowName = o.windowName;
  if (K.frameParent) K.historyGroup = K.frameParent.historyGroup;
  if (o.histLen) K.historyChanged({at:o.histIndex, length:o.histLen});
  restoreHistory(o.session, url);
  K.refreshActivation?.();
  K.lastModified = o.lastModified ?? null;
  if (o.refresh) scheduleRefresh(o.refresh, 'httpHeaderRefresh');
  // Only process initial text directives in a top-level browsing context.
  // Same-document navigations can subsequently indicate text in a frame.
  pendingDirective = url !== K.url && !embedder && !o.frame && !o.opener ? url : null;
  if (K.url.includes('#')) { let id = K.url.slice(K.url.indexOf('#') + 1); try { id = decodeURIComponent(id); } catch {} $.target(id || null); } else $.target(null);
  for (const [k, v] of o.cookies || []) cookies.set(k, v);
  if (!embedder || localPopup) for (const kind of ['localStorage', 'sessionStorage']) {
    const s = G[kind];
    const restore = localPopup && kind === 'sessionStorage' && o.sessionStorage;
    if (restore) s._m.clear();
    if (!embedder || restore) for (const [k, v] of (o[kind] || [])) s._m.set(k, v);
    s._m.used = undefined;
    hide(s, STORE_LOCAL, kind);
    Object.defineProperty(Object.getPrototypeOf(s), STORE_LOCAL, { value: '', writable: true, configurable: true });
  }
  K.fullscreenAllowed = o.fullscreenAllowed !== undefined ? !!o.fullscreenAllowed : (!embedder ? true : embedder.fullscreenAllowed !== false && (typeof o.allow === 'string' ? !/\bfullscreen\s+'none'/i.test(o.allow) : true));
  // Allowed for every origin by default. The host applies the policy to a loaded
  // document; an initial about:blank goes by its frame's allow attribute.
  K.storageAccessAllowed = o.storageAccessAllowed ?? (!embedder || (embedder.storageAccessAllowed !== false && !/(^|;)\s*storage-access\s+'none'\s*(;|$)/i.test(o.allow || '')));
  if (o.toolsMeta) K.setToolMeta?.(o.toolsMeta);
  else if (embedder && !localPopup) {
    let allowOk = embedder.toolsAllowed !== false;
    if (allowOk && typeof o.allow === 'string') {
      for (const dir of o.allow.split(';')) {
        const words = dir.trim().split(/\s+/).filter(Boolean);
        if (!words.length || lc(words[0]) !== 'tools') continue;
        const toks = words.slice(1).map(lc);
        if (toks.length && !toks.includes('*') && !toks.includes("'self'") && !toks.includes("'src'")) allowOk = false;
      }
    }
    K.setToolMeta?.({ frameId: K.frameId || '', docId: 0, pageId: embedder.pageId || '', toolsAllowed: allowOk, initialPending: !!o.initialPending });
  }
  if (!K.may('same-origin') && !embedder) seal();
  $.immutableProto(G);
  $.docLang(o.lang || '');
  parser.on = true;
  K.contentType = o.type || 'text/html';
  K.charset = o.charset || 'UTF-8';
  if (XML_TYPES.test(K.contentType)) {
    domWatch[4] = true; K.xmlDocs = K.mainXML = true;
    // An SVG in an object or embed gets its viewport from the fitted frame.
    const image = K.svgObject && K.contentType === 'image/svg+xml';
    $.setState(document, $.state(document) | XML_OWNER | (image ? 16384 : 0)); // NS_DOM_IMAGE
    Object.setPrototypeOf(document, XMLDocument.prototype);
    parser.rest = '';
    $.quirks(false);
    parser.xml = xmlReader(html, document, { seen: n => parser.seen.push(n) });
    return;
  }
  parser.network = o.documentStream;
  parser.closed = !parser.network;
  parser.rest = html;
  K.srcdoc = !!o.frame && url === 'about:srcdoc';
  $.parseOpen(document, false, K.srcdoc);
};
// Asks the host for something and waits for the answer.
K.ask = (what, o) => JSON.parse($.dialog('sync', JSON.stringify({ what, ...o }), '') || '{"error":"net::ERR_FAILED"}');
