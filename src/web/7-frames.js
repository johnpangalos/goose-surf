// -------------------------------------------------------------- frames
// A frame's document lives in this process while it is of the same origin as
// this one, and has the frame's place here; others are in processes of their
// own.
const FRAME = $.symbol('frame');
const frames = new Map(); // key -> {el, place, win, inner, remote, loading, size}
let frameSeq = 0;
K.frameCount = () => K.left ? 0 : frames.size;
// Window indices follow browsing context creation order, including
// when a new element is inserted before an existing sibling.
K.frameElements = () => K.left ? [] : Array.from(frames.values(), f => f.el);
K.frameElement = key => { const f = frames.get(key); return f ? f.el : null; };
K.frameKey = n => (n && n[FRAME] && frames.has(n[FRAME]) && frames.get(n[FRAME]).el === n ? n[FRAME] : 0);
const frameOf = n => frames.get(K.frameKey(n)) || null;
// An iframe adopted by another local document keeps its original
// prototype. Its browsing context belongs to the new document's frame map.
const FRAME_VIEW = $.symbol('frame view');
const FRAMES_GONE = $.symbol('frames gone');
const frameView = (n, win) => {
  const f = frameOf(n);
  if (!f || K.left) return null;
  if (!f.place || f.remote) return win ? windowFor(`frame:${K.frameKey(n)}`, n.src) : null;
  fillFrame(f);
  if (f.inner && !sameDomain(f.inner)) return win ? windowFor(`frame:${K.frameKey(n)}`, n.src) : null;
  return win ? f.win : f.inner ? f.inner.document : null;
};
hide(Document.prototype, FRAME_VIEW, frameView);
const frameAccess = (n, win) => {
  const view = docOf(n)[FRAME_VIEW];
  return view ? view(n, win) : null;
};
K.frameWindow = n => frameAccess(n, true);
K.frameDocument = n => frameAccess(n, false);
// Makes the empty document that a frame has until it loads another.
const fillFrame = f => {
  if (!f || !f.place || f.inner || f.remote) return;
  f.inner = $.realm(f.place, f.size);
  const srcAttr = $.attr(f.el, 'src');
  const initialPending = srcAttr !== null && srcAttr.trim() !== '' && !/^about:blank(?:#|$)/i.test(srcAttr.trim());
  f.inner.start('about:blank', '', { tabHistory:K.tabHistory, frame: { name: frameName(f.el) }, sandbox: sandboxed(f.el), allow: $.attr(f.el, 'allow'), allowfullscreen: $.attr(f.el, 'allowfullscreen') !== null, initialPending });
  f.inner.boot();
  f.inner.readyState = 'complete';
};
const frameName = n => $.attr(n, 'name') || $.attr(n, 'id') || '';
// What documents in the frames ask.
K.elementAt = place => { for (const f of frames.values()) if (f.place === place) return f.el; return null; };
K.window = () => G;
K.checkChildMedia = () => { for (const f of frames.values()) f.inner?.checkMedia?.(); };
K.top = () => (K.remoteParent ? embedder.top() : K.frameParent ? K.frameParent.top() : K.inFrame ? windowFor('top', '') : G);
// Child windows below a remote frame, in browsing context creation order.
// Only the host can commit a document to a reserved same-origin place.
const outerPlaces = new Map(), nestedWindows = new Map();
const remoteParentId = id => K.inFrame && !embedder && (id === 'parent' || (id === 'top' && K.frameParentIsTop));
K.outerParent = id => {
  const number = Number(id.slice(7));
  for (const [parent, children] of nestedWindows) if (children.has(number)) return windowNamed(parent);
  return null;
};
K.remoteLength = id => remoteParentId(id) ? K.ask('parentFrameIndex', {}) : nestedWindows.get(id)?.size || 0;
K.remoteIndex = (id, index) => {
  if (remoteParentId(id)) {
    const name = K.ask('parentFrameIndex', {index});
    return name === 'self' ? G : name ? windowFor(name, '') : undefined;
  }
  const children = nestedWindows.get(id);
  if (!children || index >= children.size) return undefined;
  const entry = Array.from(children.values())[index];
  return entry.inner && sameDomain(entry.inner) ? entry.win : windowFor(entry.id, '');
};
// A grandchild sees the same parent window as the outer document. Send
// the message from the calling realm so the parent can reply to its source.
K.nestedSender = (id, caller) => {
  const children = nestedWindows.get(id);
  if (children) for (const entry of children.values()) {
    if (entry.win === caller && entry.inner && !entry.inner.left) return entry.inner;
  }
};
K.messageParent = payload => $.post('window', JSON.stringify({to:'parent', type:'message', ...payload}));
const outerWindow = ({action,key,number}) => {
  const id = 'frame:' + key;
  let children = nestedWindows.get(id);
  if (action === 'reserve') {
    if (!frames.has(key) || K.left) return 0;
    if (!children) nestedWindows.set(id, children = new Map());
    const [place, win] = $.place(true);
    const entry = { place, win, id:'nested:' + number, inner:null };
    windowFor(entry.id, '', win);
    outerPlaces.set(place, entry);
    children.set(number, entry);
    return place;
  }
  const entry = children?.get(number);
  if (!entry) return;
  const remove = action === 'remove';
  entry.inner?.leave(true);
  $.realmGone(entry.place, remove);
  if (remove) {
    outerPlaces.delete(entry.place);
    children.delete(number);
    if (!children.size) nestedWindows.delete(id);
    K.gone.add(entry.id);
    windows.delete(entry.id);
  } else {
    entry.inner = null;
    $.wipe(entry.win);
    windowFor(entry.id, '', entry.win);
  }
};
K.frameRealm = (place, hooks) => {
  const nested = outerPlaces.get(place);
  if (nested) {
    nested.inner = hooks;
    windows.delete(nested.id);
    return;
  }
  for (const f of frames.values()) if (f.place === place) {
    if (!focusOwner.current && f.inner?.leftFocused) focusOwner.current = hooks;
    if (f.remote) windows.delete('frame:' + K.frameKey(f.el));
    f.inner = hooks;
    f.remote = false;
  }
};
// A same-process frame tree has one focused window. Its ancestors report
// focus too, with each document exposing its own immediate child as the
// active element. Focusing a child window does not give its frame :focus.
let focusOwner = K.focusOwner = { current: K };
K.focusedFrame = () => {
  for (let child = focusOwner.current || focusOwner.entering; child && child !== K; child = child.frameParent) {
    if (child.frameParent === K) return child.remoteKey ? K.frameElement(child.remoteKey) : K.elementAt(child.framePlace);
  }
  return null;
};
K.hasWindowFocus = () => !K.left && !K.tabBlurred && (focusOwner.current === K || focusOwner.leaving === K || !!K.focusedFrame());
// Losing the tab focus leaves the active control in place. Its events
// surround those on the window, while visibility changes independently.
const tabFocus = blurred => {
  K.tabBlurred = blurred;
  if (focusOwner.current !== K) return;
  if (!blurred) fire(G, new FocusEvent('focus', { view: G, composed: true }));
  const active = $.focus();
  if (active) {
    fire(active, new FocusEvent(blurred ? 'blur' : 'focus', { view: G, composed:true }));
    if ($.focus() === active)
      fire(active, new FocusEvent(blurred ? 'focusout' : 'focusin', { view: G, bubbles:true, composed:true }));
  }
  if (blurred) fire(G, new FocusEvent('blur', { view: G, composed: true }));
};
K.visibility = state => {
  const {hidden, blurred, emulation} = state;
  if (K.left || (K.hidden === hidden && K.tabBlurred === blurred)) return;
  if (blurred && !emulation && !K.tabBlurred) tabFocus(true);
  if (hidden !== K.hidden) {
    K.hidden = hidden;
    fireSimple(document, 'visibilitychange', true);
  }
  if (K.tabBlurred !== blurred) tabFocus(blurred);
  // Synchronous about:blank children may have no host frame yet.
  for (const f of frames.values()) f.inner?.visibility(state);
};
K.focusFrame = n => {
  const f = frameOf(n);
  fillFrame(f);
  f?.inner?.focusWindow();
};
K.blurWindow = next => {
  const active = $.focus();
  if (active && frameOf(active)?.inner !== next) {
    // The control blurs before its window loses focus.
    focusOwner.leaving = K;
    K.focus(null);
    focusOwner.leaving = null;
  }
  if (!K.tabBlurred && !K.left && !focusOwner.current) {
    focusOwner.entering = next;
    fire(G, new FocusEvent('blur', { view: G, composed: true }));
    focusOwner.entering = null;
  }
};
K.focusWindow = () => {
  if (K.left || focusOwner.current === K) return;
  const old = focusOwner.current;
  focusOwner.current = null;
  old?.blurWindow(K);
  // A blur handler may remove the frame or focus another document.
  if (K.left || focusOwner.current) return;
  focusOwner.current = K;
  $.post('focus', '{}');
  if (!K.tabBlurred) fire(G, new FocusEvent('focus', { view: G, composed: true }));
};
K.frameRemote = key => {
  const f = frames.get(key);
  if (!f || !f.place || f.remote) return;
  if (f.inner) f.inner.leave();
  f.remote = true; f.inner = null;
  $.realmGone(f.place);
  $.wipe(f.win);
  f.win = windowFor(`frame:${key}`, f.el.src, f.win);
};
// This document goes away.
K.leave = (destroy = false) => {
  if (K.left || K.leaving) return;
  K.leaving = true;
  K.cancelTraversals?.();
  if (ownedURLs) for (const url of ownedURLs) blobs.delete(url);
  cancelRefresh();
  // The host discards child frames with their parent. Their elements
  // can still be connected to the old document, so framesGone won't run.
  for (const f of frames.values()) {
    if (f.inner) f.inner.leave(destroy);
    if (f.place) $.realmGone(f.place, true);
  }
  if (!destroy) {
    if (hasWinListener('pagehide')) fire(G, new PageTransitionEvent('pagehide'));
    if (hasWinListener('unload')) fire(G, new Event('unload'));
  }
  // Only the nodes still in the outgoing tree lose their listeners.
  clearDocumentListeners(document);
  // Release the outgoing document's observers without removing a parent
  // window's registrations on nodes adopted from this frame.
  for (const observer of ownObservers) stopObserving(observer);
  K.cancelScrolls();
  K.dropCasts();
  K.left = true;
  if (focusOwner.current === K) {
    K.leftFocused = true;
    focusOwner.current = null;
    $.focus(null);
  }
};
const frameSize = (n, previous) => {
  const size = $.metrics(n, 0);
  // Losing the embedding box suspends child layout. The window keeps
  // its last viewport until the embedding box is laid out again.
  if (size) return size[3] && previous ? [previous[0], previous[1], previous[2], true] : size;
  // Approximate layout has no full box tree.
  if (!$.rects(n).length) return [0, 0, 1, true];
  const m = $.metrics(n), pad = s => parseFloat($.style(n, 'padding-' + s)) || 0;
  return [m[0] - pad('left') - pad('right'), m[1] - pad('top') - pad('bottom'), 1, false];
};
const ownSandbox = n => { const t = $.name(n) === 'iframe' ? $.attr(n, 'sandbox') : null; return t === null ? null : lc(t).split(/[ \t\n\f\r]+/).filter(w => w.startsWith('allow-')); };
const sandboxed = n => { const own = ownSandbox(n); return own && K.sandbox ? own.filter(w => K.sandbox.includes(w)) : own || K.sandbox; };
K.sandboxChanged = n => { const key = K.frameKey(n); if (key) $.post('frameSandbox', JSON.stringify({ key, sandbox: ownSandbox(n) })); };
K.allowChanged = n => { const key = K.frameKey(n); if (key) $.post('frameAllow', JSON.stringify({ key, allow: $.attr(n, 'allow') })); };
K.findFrameWindow = id => {
  if (!id) return null;
  let root = K;
  while (root.frameParent) root = root.frameParent;
  const walk = k => {
    if (!k || k.left) return null;
    if (k.frameId === id) return k.window();
    for (const el of k.frameElements()) {
      const f = k.frameWindow(el);
      const inner = f && k.frameInner?.(el);
      const hit = inner && walk(inner);
      if (hit) return hit;
    }
    return null;
  };
  return walk(root);
};
K.frameInner = el => frameOf(el)?.inner || null;
let frameIndexCount = 0;
const syncFrameIndices = () => {
  const n = frames.size;
  for (let i = frameIndexCount; i < n; i++) {
    Object.defineProperty(G, String(i), {
      get() { checkGlobal(this); const f = K.frameElements()[i]; return f ? K.frameWindow(f) : undefined; },
      enumerable: true, configurable: true,
    });
  }
  for (let i = n; i < frameIndexCount; i++) delete G[String(i)];
  frameIndexCount = n;
};
const loadFrame = (n, url, html, o, quiet) => {
  // A targeted link or form submission supersedes any deferred src.
  if (lazyFrames.delete(n)) lazyWatch.unobserve(n);
  let key = K.frameKey(n), first = !key;
  if (first) {
    key = hide(n, FRAME, ++frameSeq);
    frames.set(key, { el: n, place: 0, win: null, inner: null, remote: false, loading: false, size: null });
    syncFrameIndices();
    const own = ownSandbox(n);
    if (own === null || own.includes('allow-same-origin')) { const f = frames.get(key); [f.place, f.win] = $.place(true, n); K.realms = K.docs = true; }
  }
  const f = frames.get(key), size = frameSize(n, f.size), [width, height, zoom, hidden] = size;
  if (!o && f.inner && !f.inner.initialBlank && !f.inner.left) {
    const replace = url === f.inner.url || !f.inner.loadComplete;
    if (!f.inner.prepareFrame(url,replace) || frameOf(n) !== f) return;
    if (replace) o = {replace:true};
  }
  // The initial document invokes beforeunload itself before delegating
  // a navigation to the parent while it has no host context.
  if (!o?.fromInitial && f.inner && (!f.inner.beforeUnload() || frameOf(n) !== f)) return;
  f.size = size;
  if (url.startsWith('blob:') && blobs.has(url.split('#')[0])) { const b = blobs.get(url.split('#')[0]); html = unutf8(b[BLOB_BYTES]); o = { ...o, mime: b.type }; }
  // the empty document a frame starts with is there at once
  const blank = first && !o?.object && f.place && html === null && url === 'about:blank';
  if (!blank && !f.loading && !quiet) { f.loading = true; K.pending++; }
  $.post('frame', JSON.stringify({ sandbox: ownSandbox(n), allow: $.attr(n, 'allow'), allowfullscreen: $.attr(n, 'allowfullscreen') !== null, key, url, html, place: f.place, first, ...o, name: frameName(n), width, height, zoom, hidden }));
  if (blank && !quiet) fireSimple(n, 'load');
};
// Frames with loading=lazy, which load once they are near what is shown.
const lazyFrames = new Map();
let lazyWatch = null;
K.lazyFrame = place => lazyFrames.has(K.elementAt(place));
K.navigateInitialFrame = (place, url, options) => {
  const n = K.elementAt(place);
  if (!n) return false;
  loadFrame(n, url, null, {...options, fromInitial:true});
  return true;
};
K.frameNavigating = place => {
  const n = K.elementAt(place);
  if (n && lazyFrames.delete(n)) lazyWatch.unobserve(n);
};
K.frameDue = n => {
  if (!lazyFrames.has(n) || lc($.attr(n, 'loading') || '') === 'lazy') return;
  frameNow(n);
};
const runJSFrame = (n, code, forceLoad = false) => {
  const initial = !K.frameKey(n);
  const blocked = !K.inlineAllowed();
  if (initial) loadFrame(n, 'about:blank', null, {uncommitted:blocked}, true);
  if (blocked) return;
  const f = frameOf(n);
  if (f && f.place && !f.remote) {
    fillFrame(f);
    const fireLoad = initial || forceLoad;
    if (fireLoad) { f.loading = true; K.pending++; }
    f.inner.runURL(code, fireLoad);
  }
};
const frameNow = n => {
  const pending = lazyFrames.get(n);
  if (!pending) return;
  if (pending.html === null && pending.url.startsWith('javascript:')) {
    lazyFrames.delete(n);
    lazyWatch?.unobserve(n);
    runJSFrame(n, pending.url, true);
    return;
  }
  loadFrame(n, pending.url, pending.html, null, true);
};
const frameLater = (n, url, html) => {
  // Resolve the source when it is assigned. A later change of the
  // document's base URL cannot change a queued navigation.
  lazyFrames.set(n, {url, html});
  lazyWatch ??= new IntersectionObserver(l => { for (const e of l) if (e.isIntersecting && lazyFrames.has(e.target)) frameNow(e.target); }, { rootMargin: '1250px', scrollMargin: '1250px' });
  lazyWatch.observe(n);
};
// Active object content replaces the subtree in layout. An image has
// no browsing context. A document uses the ordinary frame machinery.
const OBJECT_DOCUMENT = 8192, OBJECT_IMAGE = 16384, OBJECT_ACTIVE = OBJECT_DOCUMENT | OBJECT_IMAGE;
const hiddenObjects = new Set(), pendingObjects = new WeakMap(), objectImages = new WeakMap();
const objectState = (n, kind) => {
  const old = $.state(n);
  if ((old & OBJECT_ACTIVE) !== kind) $.setState(n, (old & ~OBJECT_ACTIVE) | kind);
};
const underObject = n => {
  for (let p = $.parent(n); p; p = $.parent(p)) {
    if ($.name(p) === 'object' && ($.state(p) & OBJECT_ACTIVE)) return true;
  }
  return false;
};
const clearObject = n => {
  const f = frameOf(n);
  if (f) discardFrame(f);
  if (objectImages.delete(n) || f?.image !== undefined) $.showImage(n, -1);
  objectState(n, 0);
};
// Fall back to the children only while there is no replacement. An
// embedded document in that subtree must stop when it becomes inactive.
const hideFallback = n => {
  if (($.state(n) & OBJECT_ACTIVE) || !$.first(n)) return;
  for (const child of $.query(n, 'object,iframe,frame', true)) {
    if ($.name(child) === 'object') {
      hiddenObjects.delete(child);
      pendingObjects.delete(child);
      clearObject(child);
    } else {
      const f = frameOf(child);
      if (f) discardFrame(f);
    }
  }
};
const objectFallback = (n, error) => {
  const active = $.state(n) & OBJECT_ACTIVE;
  clearObject(n);
  if (active) {
    for (const child of $.query(n, 'object,iframe,frame', true)) K.frameChanged(child);
  }
  if (error) fireSimple(n, 'error');
};
const objectImage = (n, url) => {
  clearObject(n);
  objectState(n, OBJECT_IMAGE);
  const job = {};
  objectImages.set(n, job);
  K.pending++;
  loadImage(url, r => {
    try {
      if (objectImages.get(n) !== job || !$.connected(n)) return;
      if (!r.error && r.status < 400 && !r.image && /^(text\/|application\/(xml|xhtml\+xml|json)$|image\/svg\+xml$)/.test(r.mime)) {
        // The image hint disagreed with the server. Navigate using the
        // document loader, which checks the response's frame policies.
        clearObject(n);
        objectState(n, OBJECT_DOCUMENT);
        loadFrame(n, url, null, {object:true});
        return;
      }
      if (!r.image || r.error || r.status >= 400) { objectFallback(n, true); return; }
      $.natural(n, r.image[1], r.image[2]);
      $.showImage(n, r.image[0]);
      fireSimple(n, 'load');
    } finally { K.settle(); }
  });
};
// Coalesce changes to type and data. A document being replaced stays
// live until the task runs, including when display changes in between.
K.objectChanged = n => {
  if ($.connected(n)) queueObject(n, objectResource);
};
const queueObject = (n, callback) => {
  const last = pendingObjects.get(n);
  if (last && last.callback === callback) return;
  const request = {callback};
  pendingObjects.set(n, request);
  K.pending++;
  setTimeout(() => {
    try {
      if (pendingObjects.get(n) !== request) return;
      pendingObjects.delete(n);
      if ($.connected(n) && docOf(n) === document) callback(n);
    } finally { K.settle(); }
  }, 0);
};
K.isEmbedFrame = n => {
  const src = $.attr(n, 'src');
  if (!src) return false;
  const type = lc(($.attr(n, 'type') || '').split(';')[0].trim());
  if (type) return /^(?:text\/|image\/svg\+xml$|application\/(?:xml|xhtml\+xml)$)/.test(type);
  let u;
  try { u = new URL(resolved(src, n)); } catch { return false; }
  return /\.(?:html?|xhtml|svg|xml)$/i.test(u.pathname);
};
const embedResource = n => {
  if (underObject(n) || $.closest(n, 'audio,video')) return;
  const src = $.attr(n, 'src');
  if (!src) { const f = frameOf(n); if (f) discardFrame(f); return; }
  let u;
  try { u = new URL(resolved(src, n)); } catch { return; }
  if (!/^(?:https?|about|blob|data):$/.test(u.protocol) || !allowed(n, 'object', u.href)) return;
  loadFrame(n, u.href, null, { object: true });
};
const objectResource = n => {
  K.hasObjects = true;
  pendingObjects.delete(n);
  hiddenObjects.delete(n);
  if (underObject(n) || $.closest(n, 'audio,video')) return;
  const src = $.attr(n, 'data');
  if (!src) { objectFallback(n, false); return; }
  let u;
  try { u = new URL(resolved(src, n)); } catch {}
  const type = lc(($.attr(n, 'type') || '').split(';')[0].trim());
  const hint = type || (u?.protocol === 'data:' ? lc(u.pathname.split(/[,;]/,1)[0]) : '');
  const image = hint ? /^image\/(png|apng|jpeg|gif|webp|bmp|x-icon|avif)$/.test(hint) : /\.(png|jpe?g|gif|webp|bmp|ico|avif)$/i.test(u?.pathname);
  if (image && !$.rects(n).length) { hiddenObjects.add(n); return; }
  hideFallback(n);
  if (!u || !/^(?:https?|about|blob|data):$/.test(u.protocol) || (u.protocol === 'about:' && u.pathname !== 'blank') ||
      (!image && hint && !/^(?:text\/|image\/svg\+xml$|application\/(?:xml|xhtml\+xml|json|javascript)$)/.test(hint)) ||
      !allowed(n, 'object', u.href)) {
    objectState(n, OBJECT_DOCUMENT);
    queueObject(n, el => objectFallback(el, true));
    return;
  }
  if (image) { objectImage(n, u.href); return; }
  if (objectImages.has(n)) clearObject(n);
  objectState(n, OBJECT_DOCUMENT);
  loadFrame(n, u.href, null, {object:true});
};

// A frame element became connected, or its source changed.
K.frameChanged = n => {
  if (K.left || K.leaving || !$.connected(n) || $.root(n) !== document && $.kind($.root(n)) !== 11) return;
  if ($.name(n) === 'object') { objectResource(n); return; }
  if ($.name(n) === 'embed') { embedResource(n); return; }
  if (K.hasObjects && underObject(n)) return;
  const html = $.attr(n, 'srcdoc'), src = $.attr(n, 'src');
  // Use the owning document’s query encoding, just as the src getter does.
  let url = (src && resolved(src, n)) || 'about:blank';
  if (html !== null) url = 'about:srcdoc';
  if (lc($.attr(n, 'loading') || '') === 'lazy' && K.may('scripts')) {
    if (!K.frameKey(n)) loadFrame(n, 'about:blank', null, null, true);
    frameLater(n, url, html);
    return;
  }
  const code = html === null && url.startsWith('javascript:') ? url : null;
  if (code) {
    runJSFrame(n, code, false);
    return;
  }
  loadFrame(n, url, html, null);
};
const discardFrame = f => {
  const key = K.frameKey(f.el);
  if (!key) return;
  if (f.svgSize || f.natural) $.natural(f.el, null);
  if (focusOwner.current?.frameParent === K && focusOwner.current.remoteKey === key) focusOwner.current = K;
  if (lazyFrames.delete(f.el)) lazyWatch.unobserve(f.el);
  frames.delete(key);
  syncFrameIndices();
  // No script runs while a frame is removed, except for an update from the parser.
  if (f.inner) f.inner.leave(!parser.updating);
  if (f.place) $.realmGone(f.place, true);
  $.post('frameGone', JSON.stringify({ key }));
  if (f.loading) K.settle();
};
K.framesGone = movingRoot => {
  if (!hiddenObjects.size && !frames.size) return;
  for (const n of hiddenObjects) if (!$.connected(n)) hiddenObjects.delete(n);
  for (const f of frames.values()) {
    if (docOf(f.el) === document) {
      if ($.connected(f.el)) continue;
      // moveBefore temporarily unlinks a subtree in the same document.
      // Keep the existing entry (including its window index) only for a
      // settled local iframe with an already accessible document.
      if (movingRoot && $.name(f.el) === 'iframe' && encloses(movingRoot, f.el) &&
          f.inner && !f.inner.left && !f.loading && !lazyFrames.has(f.el) &&
          !sandboxed(f.el) && !f.inner.sandbox && frameView(f.el, false)) continue;
    }
    discardFrame(f);
  }
};
hide(Document.prototype, FRAMES_GONE, K.framesGone);
K.stopFrameLoads = () => {
  let stopped = false;
  for (const f of frames.values()) if (f.loading) {
    f.loading = false;
    K.pending--;
    stopped = true;
  }
  return stopped;
};
const finishFrame = (f, stopped) => {
  const was = f.loading;
  f.loading = false;
  if (!stopped) fireSimple(f.el, 'load');
  if (was) K.settle(false, stopped);
};
K.frameLoaded = (key, stopped, failed) => {
  const f = frames.get(key);
  if (!f) return;
  if (failed) { objectFallback(f.el, true); return; }
  finishFrame(f, stopped);
};
// Shared realms finish the iframe element's load in the same turn,
// after the child's window load and before its pageshow.
K.localFrameLoaded = (place, child, stopped = false) => {
  const f = frameOf(K.elementAt(place));
  if (f?.inner === child) finishFrame(f, stopped);
};
K.initialFrameLoaded = place => {
  const f = frameOf(K.elementAt(place));
  if (f?.loading) finishFrame(f, false);
};
K.replaceFrame = (place, url, html) => {
  const el = K.elementAt(place);
  if (el) loadFrame(el, url, html, {replace:true});
};
// The frame a link or form targets by name; with a URL, also loads it there.
K.frameNamed = (name, url, o, source = null, user = false, entries = null) => {
  const n = K.frameElements().find(x => $.attr(x, 'name') === name);
  if (n && url !== undefined) {
    // The target window owns the navigate event. A remote frame has
    // no accessible inner window in this realm.
    const inner = frameOf(n)?.inner;
    if (inner && !inner.initialBlank && !inner.left) inner.navigateTarget(url,o,source,user,entries);
    else loadFrame(n,url,null,o);
  }
  return n || null;
};
// Each DevTools session sees just the DOM nodes pushed to its client.
// Keep the previous computed values so entering and leaving a requested
// value both produce an update, including changes due to inheritance.
const styleObservers = new Map();
const observedValues = (element, filters) => filters.map(p => COMPUTED.get(element, p.name, ''));
function observeStyles({session, selected, properties, ids}) {
  styleObservers.delete(session);
  if (!selected && !ids.length) return;
  const target = selected && $.inspectedNode(selected);
  const snapshot = target && K.inspectStyle(target, false);
  const rows = new Map();
  if (properties.length) for (const id of ids) {
    const element = $.inspectedNode(id);
    if (element) rows.set(id, {element, values:observedValues(element, properties)});
  }
  styleObservers.set(session, {selected, target, snapshot, properties, rows});
}
function styleChanges() {
  for (const [session, observer] of styleObservers) {
    const {target, properties, rows} = observer;
    let selected = 0;
    const ids = [];
    if (target) {
      const current = K.inspectStyle(target, false);
      if (current !== observer.snapshot) selected = observer.selected;
      observer.snapshot = current;
    }
    for (const [id, row] of rows) {
      const next = observedValues(row.element, properties);
      for (let i=0; i<properties.length; i++) {
        const wanted = properties[i].value;
        if (next[i] !== row.values[i] && (next[i] === wanted || row.values[i] === wanted)) {
          ids.push(id);
          break;
        }
      }
      row.values = next;
    }
    if (selected || ids.length) $.post('styleUpdate', JSON.stringify({session,selected,ids}));
  }
}
// Nothing more to run for now: tell the host of frames that changed size.
let settledVersion = -1, inspectingStyles = false, inspectedVersion = -1, inspectedView = '', watchingDom = false;
K.settled = () => {
  // Every document gets this hook after every reply. Measuring an idle
  // frame would evict the other document's style and layout.
  const version = $.renderVersion();
  if (watchingDom) {
    const muts = $.takeDomMuts();
    if (muts) $.post('domMuts', muts);
  }
  if (K.updateAX) K.updateAX(version);
  if (K.svgObject && K.loaded && K.contentType === 'image/svg+xml' && version !== settledVersion) K.sendIntrinsic();
  if (hiddenObjects.size && version !== settledVersion) {
    for (const n of hiddenObjects) if ($.rects(n).length) {
      hiddenObjects.delete(n);
      K.objectChanged(n);
    }
  }
  const vNow = inspectingStyles && styleObservers.size ? vp() : null;
  const viewKey = vNow ? `${vNow[0]},${vNow[1]},${vNow[2]},${vNow[3]},${K.zoomScale || 1}` : '';
  if (inspectingStyles && (version !== inspectedVersion || (styleObservers.size && viewKey !== inspectedView))) {
    inspectedVersion = version;
    inspectedView = viewKey;
    inspectSheets.refresh();
    if (styleObservers.size) styleChanges();
  }
  if (!live.size && !painted.size && !fireSoon.length) {
    if (version === settledVersion || (K.sheets && !frames.size)) return;
  }
  settledVersion = version;
  K.motion(true);
  if (K.loaded) K.cssImages();
  K.syncFrameSights();
  for (const [key, f] of frames) {
    const size = frameSize(f.el, f.size), [width, height, zoom, hidden] = size;
    if (!f.size || f.untold || width !== f.size[0] || height !== f.size[1] || zoom !== f.size[2] || hidden !== f.size[3]) {
      f.size = size;
      f.untold = false;
      $.post('frameSize', JSON.stringify({ key, width, height, zoom, hidden }));
    }
  }
};
const sightWanted = new Set();
K.syncFrameSights = () => {
  if (!K.frameSightFor || !sightWanted.size || K.awaitingParentSight?.()) return;
  for (const key of sightWanted) {
    const f = frames.get(key);
    if (!f) { sightWanted.delete(key); continue; }
    const s = K.frameSightFor(f.el);
    const sig = JSON.stringify(s);
    if (sig !== f.sightSig) {
      f.sightSig = sig;
      if (f.inner) { f.inner.setFrameSight?.(s); f.inner.lookAtSight?.(); }
      else $.post('frameSight', JSON.stringify({ key, ...s }));
    }
  }
};
K.hasFrames = () => frames.size > 0;
K.hasSightFrames = () => sightWanted.size > 0;
const forHost = {
  pageSwap: data => K.swap(data),
  moveHistory: ({delta,...options}) => K.traverse(delta,options),
  historyChanged: update => K.historyChanged(update),
  blob: ({url,method,range}) => blobResponse(url,method,range),
  asyncDepth: $.asyncDepth,
  debugMask: $.debugMask,
  watchViolations: K.watchViolations,
  stopLoading: K.stopLoading,
  visibility: K.visibility,
  pageState() {
    const v = vp();
    return {seq:$.version(), scrollX:v[2], scrollY:v[3], href:G.location.href, title:document.title};
  },
  fontFamilies() { return registeredFonts(); },
  inspectDom,
  docUrls() { return [K.url || 'about:blank', K.baseURL ? K.baseURL() : (K.url || 'about:blank')]; },
  watchDom(enabled) { watchingDom = !!enabled; $.domInspect(watchingDom); },
  inspectCss(p) { return inspectSheets.edit(p); },
  customPreviews,
  observeStyles,
  watchStyles(enabled) {
    inspectingStyles = enabled;
    inspectSheets.watch(enabled);
    if (!enabled) styleObservers.clear();
  },
  styleText(id) { return inspectSheets.text(id); },
  watchScripts(enabled) { watchingScripts = enabled; return enabled ? recentScripts : []; },
  composition: K.composition,
  externalDrag: K.externalDrag,
  heldMove(p) { return K.mouse(p,true); },
  endDrag: K.endDrag,
  viewportZoom: K.viewportZoom,
  mediaChanged() { K.scheduleMediaCheck?.(); },
  clearImageCache: K.clearImageCache,
  images(print) { K.cssImages(true, print); return K.cssPending; },
  frameImage({ key, data }) { const f = frames.get(key); if (!f) return; const i = $.decodeImage(atob(data), f.image === undefined ? -1 : f.image); if (i) { f.image = i[0]; $.showImage(f.el, i[0]); } },
  framesDrawn() { K.framesDrawn?.(); },
  framePoints({key,points,inverse}) {
    const n = K.frameElement(key);
    return n && $.framePoints(n, points, inverse);
  },
  frameSight(data) { K.setFrameSight?.(data); },
  watchFrameSight({ key, on }) {
    const had = sightWanted.size > 0;
    $.stir();
    if (on) sightWanted.add(key); else sightWanted.delete(key);
    if ((sightWanted.size > 0) !== had) K.syncSightDemand?.();
    if (on && K.frameSightFor && !K.awaitingParentSight?.()) {
      const f = frames.get(key);
      if (f) {
        const s = K.frameSightFor(f.el);
        f.sightSig = JSON.stringify(s);
        if (f.inner) { f.inner.setFrameSight?.(s); f.inner.lookAtSight?.(); }
        else $.post('frameSight', JSON.stringify({ key, ...s }));
      }
    }
  },
  frameHover({key,leave,p}) { K.frameHover(leave ? null : K.frameElement(key), p); },
  frameBlur() {
    const old = focusOwner.current;
    focusOwner.current = null;
    old?.blurWindow(null);
  },
  frameFocus({ key }) {
    const f = frames.get(key);
    if (!f || f.inner || K.left) return;
    const old = focusOwner.current;
    if (old?.frameParent === K && old.remoteKey === key) return;
    // Keep activeElement on the embedding frame without applying :focus
    // to it. A local focus change will replace this owner as usual.
    const remote = {frameParent: K, remoteKey: key, blurWindow() {}};
    K.realms = true;
    focusOwner.current = null;
    old?.blurWindow(remote);
    if (!focusOwner.current && frames.get(key) === f) focusOwner.current = remote;
  },
  outerWindow,
  frameAt({ x, y }) {
    const n = K.hitTest(x, y), key = K.frameKey(n);
    const point = key && $.framePoints(n, [x,y], 'hit');
    return point ? {key, x:point[0], y:point[1]} : null;
  },
  frameReveal({ key }) { const n = K.frameElement(key); if (n) K.reveal(n, { ifNeeded: true, block: 'center', inline: 'center' }); },
  frameScroll({ key, dx, dy }) { const n = K.frameElement(key); if (n) scrollFrom(n, dx, dy); },
  leave(destroy) { K.leave(destroy); },
};
K.docUrls = () => [K.url || 'about:blank', K.baseURL ? K.baseURL() : (K.url || 'about:blank')];
K.captureImages = forHost.images;
K.hostCall = ({ name, argument }) => JSON.stringify(forHost[name](argument) ?? null);
// A standalone SVG document provides its own intrinsic dimensions.
// Only the dimensions travel between the two documents.
let lastIntrinsic;
K.sendIntrinsic = () => {
  const root = document.documentElement;
  if (!root || $.name(root) !== 'svg') return;
  const s = root.style;
  const size = $.natural(null, root, s.width, s.height, s.fontSize);
  if (!size || (lastIntrinsic && size.every((v,i) => v === lastIntrinsic[i]))) return;
  lastIntrinsic = size;
  $.post('frameIntrinsic', JSON.stringify({size}));
};
// A document can let some origins size the frame it is in by its contents.
// What says so has to be there before the body.
const SIZING = 'responsive-embedded-sizing';
let sizedFor = null, sizedFrame = false;
K.sizingMeta = (n, parsed) => {
  if ($.attr(n, 'name') !== SIZING || !document.documentElement) return;
  const body = document.body;
  if (body && (!parsed || $.contains(body, n))) return;
  const m = /^allow-origins=(.*)$/s.exec(($.attr(n, 'content') || '').trim());
  sizedFor = m ? m[1].split(/[ \t\n\f\r]+/).filter(Boolean) : [];
};
const maySize = () => {
  if (!sizedFor || !K.inFrame) return false;
  if (sizedFor.includes('*')) return true;
  if (!/^https?:/.test(K.embedderOrigin || '')) return false;
  const u = new URL(K.embedderOrigin);
  return sizedFor.some(s => s !== "'none'" && K.sourceAllows(s, u));
};
// A frame's document tells its size when it is parsed, when it has loaded
// and when a script asks for it. One that may not clears that of the last.
K.sizeFrame = ended => {
  if (!K.inFrame || K.svgObject) return;
  const size = maySize() ? $.framedSize() : null;
  if (!size && !(ended && sizedFrame)) return;
  sizedFrame = !!size;
  const direct = !!K.frameParent && !K.frameParent.left;
  $.post('frameIntrinsic', JSON.stringify({ size, direct }));
  if (direct) K.frameParent.frameIntrinsic(K.frameParent.frameKey(K.frameParent.elementAt(K.framePlace)), size);
};
expose('requestResize', function requestResize() {
  checkGlobal(this);
  if (!K.inFrame || !sizedFor) fail('NotAllowedError', "Failed to execute 'requestResize' on 'Window': The document is not in a frame that it sizes.");
  K.sizeFrame();
});
K.frameIntrinsic = (key, size) => {
  const f = frames.get(key), n = f?.el;
  if (n && $.name(n) === 'iframe') {
    if (size ? f.natural && size[0] === f.natural[0] && size[1] === f.natural[1] : !f.natural) return;
    f.natural = size;
    if (size) $.natural(n, size[0], size[1]);
    else { $.natural(n, null); f.untold = true; }
    // Nothing else may be about to happen that looks at sizes.
    K.frameSoon();
    return;
  }
  if (n && ($.name(n) === 'object' || $.name(n) === 'embed')) {
    f.svgSize = !!size;
    if (size) $.natural(n, size[0], size[1], size[2], size[3]);
    else $.natural(n, null);
    if ($.name(n) === 'object') objectState(n, size ? OBJECT_IMAGE : OBJECT_DOCUMENT);
  }
};
// This document is in a frame.
K.enterFrame = f => {
  K.inFrame = true;
  K.remoteParent = !!f.remoteParent;
  K.svgObject = f.object;
  K.embedderOrigin = f.parentOrigin;
  sizedFrame = !!f.sized;
  K.frameParentIsTop = !!f.parentIsTop;
  K.topHasOpener = !!f.topHasOpener;
  if (embedder && !K.remoteParent) {
    // Bind the live focus state after restoring the reusable realm.
    // Capturing the parent's object during setup would tie the image
    // to the first tree that created a frame.
    K.shareCrypto(embedder.cryptoReceivers, embedder.subtleReceivers);
    focusOwner = K.focusOwner = embedder.focusOwner;
    K.frameParent = embedder;
    K.framePlace = $.embedder()[1];
  } else {
    // A remote frame becomes focused only when focus enters its process.
    focusOwner.current = null;
    K.realms = true;
  }
  G.name = f.name;
  // A replaced document can still refer to the current outer window.
  // Removing an ancestor detaches every descendant, even while the old
  // document still contains the frame element.
  const detached = () => K.left && (embedder.left || !embedder.elementAt(K.framePlace));
  getter('parent', () => {
    if (K.remoteParent) {
      const owner = embedder.frameElement(f.remoteParent);
      return owner ? embedder.frameWindow(owner) : null;
    }
    if (embedder && detached()) return null;
    if (embedder && sameDomain(embedder)) return embedder.window();
    return windowFor(f.parentIsTop ? 'top' : 'parent', '');
  });
  getter('top', () => {
    if (!embedder) return windowFor('top', '');
    if (detached()) return null;
    if (!embedder.inFrame && !sameDomain(embedder)) return windowFor('top', '');
    return embedder.top();
  });
};

// ------------------------------------------------------------- workers
const workers = new Map();
let workerSeq = 0;
class Worker extends EventTarget {
  constructor(u, o = {}) {
    super();
    const url = new URL(str(u), K.baseURL()), id = ++workerSeq;
    if (url.protocol === 'blob:' && !blobs.has(url.href)) fail('SecurityError', `Script at '${url.href}' cannot be accessed.`);
    if (!/^(blob|data):$/.test(url.protocol) && url.origin !== G.location.origin) fail('SecurityError', `Failed to construct 'Worker': Script at '${url.href}' cannot be accessed from origin '${G.location.origin}'.`);
    hide(this, '_id', id);
    workers.set(id, this);
    const data = url.protocol === 'data:' ? dataURL(url.href) : null;
    $.post('worker', JSON.stringify({ id, url: url.href, text: data ? unutf8(data.body) : url.protocol === 'blob:' ? unutf8(blobs.get(url.href)[BLOB_BYTES]) : null, name: str(o.name || ''), module: o.type === 'module' }));
  }
  postMessage(message, options) { need(1, arguments, "'postMessage' on 'Worker'"); const data = workerRecord(message, options); if (workers.has(this._id)) $.post('workerMessage', JSON.stringify({ id: this._id, data })); }
  terminate() { if (workers.delete(this._id)) $.post('workerGone', JSON.stringify({ id: this._id })); }
}
onHandlers(Worker.prototype, ['message', 'messageerror', 'error']);
tag(Worker, 'Worker');
class SharedWorker extends EventTarget {
  constructor(input, options = {}) {
    super();
    need(1,arguments,"'SharedWorker'");
    const url = new URL(str(input),K.baseURL());
    if (url.protocol === 'blob:' && !blobs.has(url.href)) fail('SecurityError','Shared worker script is unavailable');
    if (!/^(blob|data):$/.test(url.protocol) && url.origin !== G.location.origin)
      fail('SecurityError','Shared worker script must be same-origin');
    const name = typeof options === 'string' ? options : str(options?.name ?? '');
    const type = options?.type ?? 'classic';
    if (!['classic','module'].includes(type)) throw new TypeError('Invalid shared worker type');
    const channel = new MessageChannel(), id = ++workerSeq;
    const port = wire(serialize(null,[channel.port2],"'SharedWorker'"));
    hide(this,'_port',channel.port1);
    workers.set(id,this);
    const data = url.protocol === 'data:' ? dataURL(url.href) : null;
    const text = data ? unutf8(data.body) : url.protocol === 'blob:' ? unutf8(blobs.get(url.href)[BLOB_BYTES]) : null;
    $.post('sharedWorker',JSON.stringify({id,url:url.href,text,name,module:type === 'module',port}));
  }
  get port() { return this._port; }
}
onHandlers(SharedWorker.prototype,['error']);
tag(SharedWorker,'SharedWorker');
K.workerEvent = m => {
  const w = workers.get(m.id);
  if (!w) return;
  if (m.type === 'message') deliver(w, unwire(m.data));
  else if (m.plain) fire(w, new Event('error', { cancelable: true }));
  else if (fire(w, new ErrorEvent('error', { message: m.message, filename: m.filename, lineno: m.lineno, colno: m.colno, error: null, cancelable: true }))) fire(G, new ErrorEvent('error', { message: m.message, filename: m.filename, lineno: m.lineno, colno: m.colno, error: null, cancelable: true }));
};
// This global is a worker's.
K.enterWorker = o => {
  const name = o.worker.name;
  delete G.SharedWorker;
  // Workers share the window prelude. Remove window-only interfaces
  // before worker code can observe the global, keeping CSS Typed OM values.
  for (const k of [
    'document', 'window', 'parent', 'top', 'frames', 'alert', 'confirm', 'prompt', 'open', 'localStorage',
    'sessionStorage', 'history', 'Window', 'Image', 'Option', 'Audio', 'opener', 'frameElement',
    'getComputedStyle', 'matchMedia', 'scrollTo', 'scrollBy', 'visualViewport', 'screen', 'webkitURL',
    'WebKitMutationObserver', 'webkitRequestAnimationFrame', 'webkitCancelAnimationFrame',
    'PerformanceNavigationTiming', 'PerformanceTiming', 'PerformanceNavigation',
    'PerformanceTimingConfidence', 'Navigator', 'clientInformation', 'Geolocation', 'GeolocationPosition',
    'GeolocationCoordinates', 'GeolocationPositionError', 'Clipboard', 'ClipboardItem', 'MediaDevices',
    'UserActivation', 'WakeLock', 'MediaSession', 'CredentialsContainer', 'BarProp', 'External', 'Screen',
    'ScreenOrientation', 'VisualViewport', 'SpeechSynthesis', 'SpeechSynthesisUtterance', 'speechSynthesis',
    'MutationRecord', 'XMLDocument', 'CharacterData', 'DOMImplementation', 'RadioNodeList',
    'ProcessingInstruction', 'CDATASection', 'DocumentType', 'NamedNodeMap', 'DOMTokenList', 'DOMStringMap',
    'TreeWalker', 'NodeIterator', 'NodeFilter', 'StaticRange', 'AbstractRange', 'CustomElementRegistry',
    'ElementInternals', 'VTTCue', 'VTTRegion', 'TrackEvent', 'XPathResult', 'XPathEvaluator',
    'XPathExpression', 'XSLTProcessor', 'MediaList', 'StyleSheet', 'StyleSheetList', 'ResizeObserver',
    'IntersectionObserver', 'IntersectionObserverEntry', 'ResizeObserverEntry', 'ResizeObserverSize',
    'InputEvent', 'KeyboardEvent', 'MouseEvent', 'PointerEvent', 'WheelEvent', 'TouchEvent', 'FocusEvent',
    'DragEvent', 'DataTransfer', 'UIEvent', 'CompositionEvent', 'ClipboardEvent', 'AnimationEvent',
    'TransitionEvent', 'HashChangeEvent', 'PageTransitionEvent', 'PopStateEvent', 'StorageEvent',
    'BeforeUnloadEvent', 'InstallResultEvent', 'oninstallresult', 'SubmitEvent', 'FormDataEvent', 'ToggleEvent', 'InterestEvent', 'CommandEvent',
    'ContentVisibilityAutoStateChangeEvent', 'DataTransferItem', 'DataTransferItemList', 'ValidityState',
    'CanvasRenderingContext2D', 'Location', 'History', 'Storage', 'Navigation', 'NavigationTransition',
    'NavigationHistoryEntry', 'NavigationActivation', 'NavigateEvent', 'NavigationPrecommitController',
    'NavigationDestination', 'NavigationCurrentEntryChangeEvent', 'PageSwapEvent', 'PageRevealEvent',
  ]) delete G[k];
  if (G.Performance) { delete G.Performance.prototype.timing; delete G.Performance.prototype.navigation; }
  if (G.XMLHttpRequest) delete G.XMLHttpRequest.prototype.responseXML;
  // Typed OM constructors and conversions are available in workers. Both
  // the numeric parser and the static parsers it inherits belong to Window.
  delete G.CSSNumericValue.parse;
  delete G.CSSStyleValue.parse;
  delete G.CSSStyleValue.parseAll;
  delete G.FetchLaterResult; delete G.fetchLater;
  delete G.DOMRectList; delete G.WebKitCSSMatrix; if (G.DOMMatrix) delete G.DOMMatrix.prototype.setMatrixValue;
  for (const k of Object.getOwnPropertyNames(G)) {
    if (k === 'CSSStyleValue') continue;
    if (/^(HTML|SVG|MathML|CSSStyle|CSS[A-Z].*Rule$|TextTrack)|^(Element|Document|DocumentFragment|Node|Text|Comment|Attr|ShadowRoot|NodeList|MutationObserver|DOMParser|XMLSerializer|Range|Selection)$/.test(k)) delete G[k];
  }
  if (o.worker.service || o.worker.shared) {
    delete G.VideoColorSpace;
    for (const type of mediaTypes) {
      delete G[type];
      delete CLONES[type];
    }
  }
  if (o.worker.service) delete G.Worker;
  else {
    for (const k of ['CookieStore', 'cookieStore', 'CookieStoreManager', 'CookieChangeEvent']) delete G[k];
    if (G.ServiceWorkerRegistration) delete G.ServiceWorkerRegistration.prototype.cookies;
    Object.defineProperty(G, 'FileReaderSync', { value: K.FileReaderSync, writable: true, configurable: true });
  }
  const workerNav = K.setupWorkerNavigator(o.worker.service ? true : G.isSecureContext);
  delete G.navigator;
  class WorkerGlobalScope extends EventTarget {}
  class DedicatedWorkerGlobalScope extends WorkerGlobalScope {}
  K.WorkerGlobalScope = WorkerGlobalScope;
  tag(WorkerGlobalScope, 'WorkerGlobalScope'); tag(DedicatedWorkerGlobalScope, 'DedicatedWorkerGlobalScope');
  Object.defineProperty(WorkerGlobalScope.prototype, 'navigator', Object.getOwnPropertyDescriptor({ get navigator() { checkGlobal(this); return workerNav; } }, 'navigator'));
  delete G.indexedDB;
  Object.defineProperty(WorkerGlobalScope.prototype, 'indexedDB', Object.getOwnPropertyDescriptor({ get indexedDB() { checkGlobal(this); return K.indexedDB; } }, 'indexedDB'));
  delete G.crypto;
  Object.defineProperty(WorkerGlobalScope.prototype, 'crypto', Object.getOwnPropertyDescriptor({ get crypto() { checkGlobal(this); return K.crypto; } }, 'crypto'));
  delete G.performance;
  Object.defineProperty(WorkerGlobalScope.prototype, 'performance', Object.getOwnPropertyDescriptor({
    get performance() { checkGlobal(this); return K.performance; },
    set performance(v) { checkGlobal(this); Object.defineProperty(this, 'performance', { value: v, writable: true, enumerable: true, configurable: true }); },
  }, 'performance'));
  const fetchFn = G.fetch;
  delete G.fetch;
  Object.defineProperty(WorkerGlobalScope.prototype, 'fetch', { value: fetchFn, writable: true, configurable: true, enumerable: true });
  onHandlers(WorkerGlobalScope.prototype, ['error', 'unhandledrejection', 'rejectionhandled', 'online', 'offline']);
  onHandlers(DedicatedWorkerGlobalScope.prototype, ['message', 'messageerror']);
  Object.setPrototypeOf(G, DedicatedWorkerGlobalScope.prototype);
  let workerLocation;
  const setWorkerLocation = url => {
    const here = {}, parsed = new URL(url);
    for (const k of ['href', 'origin', 'protocol', 'host', 'hostname', 'port', 'pathname', 'search', 'hash']) here[k] = k === 'origin' ? o.origin : parsed[k];
    workerLocation = Object.freeze(Object.assign(here, { toString() { return url; } }));
    if (!/^https?:/.test(url)) K.base = o.origin;
  };
  Object.defineProperty(WorkerGlobalScope.prototype, 'location', Object.getOwnPropertyDescriptor({ get location() { checkGlobal(this); return workerLocation; } }, 'location'));
  delete G.location;
  K.setWorkerLocation = setWorkerLocation;
  setWorkerLocation(K.url);
  Object.defineProperty(G, 'origin', {
    get() { checkGlobal(this); return o.origin; },
    set(v) { checkGlobal(this); Object.defineProperty(G, 'origin', { value: v, writable: true, enumerable: true, configurable: true }); },
    enumerable: true, configurable: true,
  });
  if (o.worker.shared) {
    class SharedWorkerGlobalScope extends WorkerGlobalScope {}
    tag(SharedWorkerGlobalScope,'SharedWorkerGlobalScope');
    onHandlers(SharedWorkerGlobalScope.prototype,['connect']);
    Object.setPrototypeOf(G,SharedWorkerGlobalScope.prototype);
    delete G.DedicatedWorkerGlobalScope;
    K.inSharedWorker = true;
    expose('name',name);
    expose('close',()=>{ K.workerClosing = true; $.dropTimers(); $.post('close','{}'); });
  } else if (o.worker.service) K.serviceGlobal(o.worker.service,WorkerGlobalScope);
  else {
    expose('name', name);
    expose('postMessage', function postMessage(message, options) { need(1, arguments, "'postMessage' on 'DedicatedWorkerGlobalScope'"); $.post('workerSays', JSON.stringify({ data: workerRecord(message, options) })); });
    expose('close', () => { K.workerClosing = true; $.dropTimers(); $.post('close', '{}'); });
  }
  expose('importScripts', (...list) => {
    const urls = list.map(u => { try { return new URL(str(u), K.baseURL()).href; } catch { fail('SyntaxError', `Failed to execute 'importScripts' on 'WorkerGlobalScope': The URL '${u}' is invalid.`); } });
    for (const url of urls) {
      const bad = () => fail('NetworkError', `Failed to execute 'importScripts' on 'WorkerGlobalScope': The script at '${url}' failed to load.`);
      const startTime = K.now();
      let r;
      if (url.startsWith('data:')) r = dataURL(url); else if (url.startsWith('blob:')) r = blobResponse(url, 'GET'); else r = K.ask('load', { kind: 'worker', url });
      if (!r || r.error || r.status >= 300) bad();
      if (/^https?:/i.test(url)) K.recordResource('other', url, startTime, r);
      $.run(/^(data|blob):/.test(url) ? unbom(r.body) : r.body, url, 1, rememberScript, scriptHost(r.redirected && r.url || url, PLAIN));
    }
  });
  $.immutableProto(G);
};
// What arrives before the script has run waits for it.
let unheard = [];
K.workerMessage = data => {
  if (unheard) unheard.push(data);
  else if (!K.workerClosing) {
    if (K.inSharedWorker) {
      const {ports} = deserialize(unwire(data));
      fire(G,new MessageEvent('connect',{ports,source:ports[0],origin:G.origin,data:''}));
    } else deliver(G,unwire(data));
  }
};
const listening = () => { const l = unheard; unheard = null; l.forEach(data => setTimeout(() => K.workerMessage(data), 0)); };
K.workerRun = async ({ text, module, url }) => {
  if (url && url !== K.url) { K.url = url; K.setWorkerLocation?.(url); }
  let ran = false;
  try {
    if (module) {
      const m = inlineModule(text);
      if (K.inServiceWorker && m.async) throw new TypeError('Top-level await is not available in a service worker');
      await loadGraph(m);
      ran = true;
      await runModule(m);
    } else $.run(text, K.url, 1, rememberScript);
  } catch (f) {
    if (K.inServiceWorker) { $.post('service', '{"type":"failed"}'); return; }
    const e = f && f.e ? f.e : f;
    // a script that can't be parsed or loaded fails the worker itself
    if (f && f.fetch || (!ran && e instanceof SyntaxError && !/:\d+:\d+\)?$/m.test(e.stack))) $.post('workerFailed', '{}'); else report(e);
  }
  if (K.inServiceWorker) $.post('service', '{"type":"loaded"}');
  listening();
};
