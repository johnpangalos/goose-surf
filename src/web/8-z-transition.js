// ------------------------------------------------------- view transitions
// The engine shows a tree of pseudo-elements over a page, and paints captured
// elements into pictures for them. When what is captured, how the tree looks
// and when it goes away again are decided here.
const TRANSITION = $.symbol('view transition');
const VT_NS = -7;             // the namespace of the pseudo-elements' nodes
const VT_UA = '-ua-view-transition-';
const vtRunning = new Map(); // by the element that each is in
const vtNodes = new WeakMap(); // pseudo-element -> [its originating element, part, name]
const publicEffect = s => {
  if (s.target && $.ns(s.target) === DETAILS_NS) return [$.parent(s.target), '::details-content' + (s.pseudo || '')];
  if (s.target && $.ns(s.target) === PICKER_NS) return [$.parent(s.target), '::picker(select)' + (s.pseudo || '')];
  const v = s.target && $.ns(s.target) === VT_NS && vtNodes.get(s.target);
  return v ? [v[0], vtText(v)] : [s.target, s.pseudo];
};
const vtText = v => '::view-transition' + (v[1] ? `-${v[1]}(${v[2]})` : '');
// ::view-transition-old(name) as [part, name], or null.
const VT_PE = /^:{0,2}view-transition(?:-(group|group-children|image-pair|old|new)\(\s*([^)]*?)\s*\)?)?$/i;
const vtParse = text => {
  const m = VT_PE.exec(text);
  if (!m) return null;
  if (!m[1]) return ['', ''];
  const T = CSSV.tokenize(m[2]);
  return T.length === 1 && T[0].t === 'i' ? [lc(m[1]), T[0].v] : null;
};
const vtMake = (el, part, name, parent, classes) => {
  const n = $.create(1, part ? 'view-transition-' + part : 'view-transition', VT_NS);
  vtNodes.set(n, [el, part, name]);
  if (part) $.setAttr(n, 'name', name);
  if (classes && classes.length) $.setAttr(n, 'class', classes.join(' '));
  if (parent) $.insert(parent, n, null);
  return n;
};
// The node that stands for a pseudo-element of el, when there is one.
const vtNode = (el, text) => {
  const v = vtParse(text), t = v && vtRunning.get(el);
  if (!t) return null;
  return t[TRANSITION].nodes?.get(v[0] + ' ' + v[1]) || null;
};
// Without a transition the pseudo-elements have styles still, in a tree that
// is never shown.
const vtGhosts = new WeakMap(), vtGhostly = []; // the engine keeps their trees, so only a few
const vtStyleNode = (el, text) => {
  const v = vtParse(text);
  if (!v) return null;
  const real = vtNode(el, text);
  if (real) return real;
  let g = vtGhosts.get(el);
  if (!g || g.size > 100) {
    if (g) $.vtTree(g.get(' '), null);
    else if (vtGhostly.push(el) > 8) {
      const last = vtGhostly.shift();
      $.vtTree(vtGhosts.get(last).get(' '), null);
      vtGhosts.delete(last);
    }
    vtGhosts.set(el, g = new Map());
    const root = vtMake(el, '', '');
    g.set(' ', root);
    $.vtTree(root, el, true);
  }
  let at = g.get(' ');
  for (const part of v[0] === '' ? [] : v[0] === 'group' || v[0] === 'group-children' || v[0] === 'image-pair' ? ['group', v[0]] : ['group', 'image-pair', v[0]]) {
    const key = part + ' ' + v[1];
    let n = g.get(key);
    if (!n) g.set(key, n = vtMake(el, part, v[1], at));
    at = n;
  }
  return at;
};
// The keyframes that the browser's own style sheet names.
const vtFrames = (n, name) => {
  if (!name.startsWith('-ua-')) return null;
  if (name === VT_UA + 'fade-out') return 'to{opacity:0}';
  if (name === VT_UA + 'fade-in') return 'from{opacity:0}';
  if (name === '-ua-mix-blend-mode-plus-lighter') return 'from{mix-blend-mode:plus-lighter}to{mix-blend-mode:plus-lighter}';
  const m = $.ns(n) === VT_NS && name.match(/^-ua-view-transition-group-(children-)?anim-(.*)$/s);
  if (m) {
    const v = vtNodes.get(n), t = v && vtRunning.get(v[0]), r = t && t[TRANSITION].items.get(m[2]);
    if (!r || !r.old) return null;
    return m[1] ? `from{${vtEdges(r.old)}}` : `from{width:${r.old.w}px;height:${r.old.h}px;transform:${r.oldTransform};backdrop-filter:${r.old.props['backdrop-filter']}}`;
  }
  return null;
};

class ViewTransitionTypeSet {
  constructor() {
    const [k, list, told] = arguments;
    if (k !== TRANSITION) illegal();
    hide(this, TRANSITION, { set: new Set(list), told });
  }
  get size() { return this[TRANSITION].set.size; }
  has(v) { need(1, arguments, "'has' on 'ViewTransitionTypeSet'"); return this[TRANSITION].set.has(str(v)); }
  add(v) { need(1, arguments, "'add' on 'ViewTransitionTypeSet'"); const s = this[TRANSITION]; s.set.add(str(v)); s.told(); return this; }
  delete(v) { need(1, arguments, "'delete' on 'ViewTransitionTypeSet'"); const s = this[TRANSITION], had = s.set.delete(str(v)); s.told(); return had; }
  clear() { const s = this[TRANSITION]; s.set.clear(); s.told(); }
  forEach(f) { const that = arguments[1]; need(1, arguments, "'forEach' on 'ViewTransitionTypeSet'"); this[TRANSITION].set.forEach(v => f.call(that, v, v, this)); }
  entries() { return this[TRANSITION].set.entries(); }
  keys() { return this[TRANSITION].set.values(); }
  values() { return this[TRANSITION].set.values(); }
}
tag(ViewTransitionTypeSet, 'ViewTransitionTypeSet');
for (const k of ['size', 'has', 'add', 'delete', 'clear', 'forEach', 'entries', 'keys', 'values'])
  Object.defineProperty(ViewTransitionTypeSet.prototype, k, { enumerable: true });
Object.defineProperty(ViewTransitionTypeSet.prototype, Symbol.iterator, { value: ViewTransitionTypeSet.prototype.values, writable: true, configurable: true, enumerable: false });

const vtPromise = () => {
  const p = {};
  p.promise = new Promise((yes, no) => { p.resolve = yes; p.reject = no; });
  return p;
};
const vtOf = t => { const s = t && t[TRANSITION]; if (!s || !(t instanceof ViewTransition)) throw new TypeError('Illegal invocation'); return s; };
// A getter of a promise rejects rather than throws.
const vtPromised = (t, k) => { try { return vtOf(t)[k].promise; } catch (e) { return Promise.reject(e); } };
class ViewTransition {
  constructor() { if (arguments[0] !== TRANSITION) illegal(); }
  get updateCallbackDone() { return vtPromised(this, 'updated'); }
  get ready() { return vtPromised(this, 'ready'); }
  get finished() { return vtPromised(this, 'finished'); }
  get types() { return vtOf(this).types; }
  get transitionRoot() { return vtOf(this).root; }
  skipTransition() { const s = vtOf(this); if (s.phase !== 'done') vtSkip(s, new DOMException('Transition was skipped', 'AbortError')); }
  waitUntil(promise) {
    const s = vtOf(this);
    need(1, arguments, "'waitUntil' on 'ViewTransition'");
    if (s.phase === 'done') return;
    s.waiting++;
    const over = () => { s.waiting--; if (s.phase === 'animating') scheduleFrame(); };
    Promise.resolve(promise).then(over, over);
  }
}
tag(ViewTransition, 'ViewTransition');
for (const k of ['updateCallbackDone', 'ready', 'finished', 'types', 'transitionRoot', 'skipTransition', 'waitUntil'])
  Object.defineProperty(ViewTransition.prototype, k, { enumerable: true });

// No selector finds these.
const vtTypes = l => [...l].filter(x => !/^(none$|-ua-)/i.test(x) && !/\s/.test(x)).join(' ');
const vtStart = (root, options) => {
  let update = null, types = [];
  if (typeof options === 'function') update = options;
  else if (options !== undefined && options !== null) {
    if (typeof options !== 'object') throw new TypeError("The provided value is not of type '(StartViewTransitionOptions or ViewTransitionUpdateCallback)'");
    if (options.types !== undefined && options.types !== null) {
      if (typeof options.types !== 'object' || typeof options.types[Symbol.iterator] !== 'function') throw new TypeError("Failed to read the 'types' property: The object must have a callable @@iterator property.");
      types = [...options.types].map(str);
    }
    if (options.update !== undefined && options.update !== null) {
      if (typeof options.update !== 'function') throw new TypeError("Failed to read the 'update' property: The provided value is not of type 'Function'.");
      update = options.update;
    }
  }
  const t = new ViewTransition(TRANSITION);
  const s = { t, root, update, phase: 'pending', updated: vtPromise(), ready: vtPromise(), finished: vtPromise(), items: new Map(), nodes: null, tree: null, held: new Set(), waiting: 0, called: false, whole: root === document.documentElement };
  s.types = new ViewTransitionTypeSet(TRANSITION, types, () => { if (vtRunning.get(root) === t) $.vtActive(root, vtTypes(s.types)); });
  hide(t, TRANSITION, s);
  if (K.left) {
    vtSkip(s, new DOMException('Transition was skipped', 'AbortError'));
    // Nobody is left to tell of it.
    s.ready.promise.catch(() => {});
    return t;
  }
  if (K.hidden || !root.isConnected) { vtSkip(s, new DOMException('Transition was aborted because of invalid state', 'InvalidStateError')); return t; }
  const before = vtRunning.get(root);
  if (before) vtSkip(before[TRANSITION], new DOMException('Transition was skipped', 'AbortError'));
  vtRunning.set(root, t);
  $.vtActive(root, vtTypes(types));
  scheduleFrame();
  return t;
};
// What of the page each captured element says about its pseudo-elements.
const VT_PROPS = ['mix-blend-mode', 'backdrop-filter', 'color-scheme', 'direction', 'text-orientation', 'writing-mode'];
// What the group-children take after the element that they are in.
const VT_EDGES = ['border-top-width', 'border-right-width', 'border-bottom-width', 'border-left-width', 'border-top-left-radius', 'border-top-right-radius', 'border-bottom-right-radius', 'border-bottom-left-radius', 'corner-top-left-shape', 'corner-top-right-shape', 'corner-bottom-right-shape', 'corner-bottom-left-shape'];
const vtEdges = m => VT_EDGES.map((p, i) => `${p}:${m.edges[i]}`).join(';');
const vtNumber = v => Math.abs(v) < 1e-9 ? 0 : +v.toFixed(6);
// A box's matrix, by its corner, as a transform about its middle.
const vtTransform = b => {
  let [w, h, a, b1, g, c, d, h1, e, f, k] = b;
  if (g === 0 && h1 === 0) {
    if (k !== 1) { a /= k; b1 /= k; c /= k; d /= k; e /= k; f /= k; }
    e += a * w / 2 + c * h / 2 - w / 2;
    f += b1 * w / 2 + d * h / 2 - h / 2;
    return `matrix(${[a, b1, c, d, e, f].map(vtNumber).join(', ')})`;
  }
  const m = new DOMMatrix([a, b1, 0, g, c, d, 0, h1, 0, 0, 1, 0, e, f, 0, k]);
  return new DOMMatrix().translate(-w / 2, -h / 2).multiply(m).translate(w / 2, h / 2).toString();
};
const vtMeasure = (s, el) => {
  const b = $.vtBox(el, s.root);
  if (!b) return null;
  const props = {};
  for (const p of VT_PROPS) props[p] = COMPUTED.get(el, p, '');
  return { w: vtNumber(b[0]), h: vtNumber(b[1]), box: b, props, edges: VT_EDGES.map(p => COMPUTED.get(el, p, '')) };
};
let vtSerial = 0;
const vtOwnNames = new WeakMap();
const vtOwnName = el => { let v = vtOwnNames.get(el); if (!v) vtOwnNames.set(el, v = '-ua-auto-' + ++vtSerial); return v; };
// The elements to capture, in the order they are painted: [element, name,
// classes, view-transition-group], or null if a name is there twice.
const vtNamed = s => {
  const list = $.vtNamed(s.root), out = [], seen = new Set();
  for (let i = 0; i < list.length; i += 5) {
    const el = list[i];
    let name = list[i + 1];
    if (name === null && el === s.root) name = 'root';
    if (name === null || name === 'none') continue;
    if (el !== s.root && (vtInner(el, s.root) || vtSkipped(el))) continue;
    if (name === 'auto') name = $.attr(el, 'id') && el.getRootNode() === document ? '-ua-id-' + $.attr(el, 'id') : vtOwnName(el);
    else if (name === 'match-element') name = vtOwnName(el);
    else { const T = CSSV.tokenize(name); if (T.length === 1 && T[0].t === 'i') name = T[0].v; }
    if (seen.has(name)) return null;
    seen.add(name);
    const c = list[i + 2], classes = c && c !== 'none' ? CSSV.tokenize(c).filter(x => x.t === 'i').map(x => x.v) : [];
    out.push({ el, name, classes, group: list[i + 3] || 'normal' });
  }
  return out;
};
// Is el in contents that aren't shown for now?
const vtSkipped = el => {
  for (let p = flatUp(el); p; p = flatUp(p)) if ($.kind(p) === 1 && $.style(p, 'content-visibility') === 'auto' && $.skipsContents(p)) return true;
  return false;
};
// Does something inside root keep el's name to itself?
const vtInner = (el, root) => {
  for (let p = el; p && p !== root; p = flatUp(p)) if ($.kind(p) === 1 && (vtRunning.has(p) || COMPUTED.get(p, 'view-transition-scope', '') === 'all')) return true;
  return false;
};
// Can an element have layout containment, and so a transition of its own?
const VT_ATOMS = new Set(['img', 'video', 'audio', 'canvas', 'iframe', 'embed', 'object', 'svg', 'math', 'input', 'textarea', 'select', 'button', 'meter', 'progress']);
const vtGood = s => {
  if (!s.root.isConnected || s.root.ownerDocument !== document || s.whole !== (s.root === document.documentElement)) return false;
  if (s.whole) return true;
  const d = $.style(s.root, 'display');
  return !/^(none|contents|table-(row|column|header|footer).*|ruby.*)$/.test(d) && (d !== 'inline' || VT_ATOMS.has($.name(s.root))) && $.vtBox(s.root, s.root) !== null;
};
const vtHold = (s, el) => { if (!s.held.has(el)) { s.held.add(el); $.vtHold(el, true); } };
const vtRelease = s => { for (const el of s.held) if (el !== s.root || !s.still) $.vtHold(el, false); s.held.clear(); };
const vtInvalid = why => new DOMException(why || 'Transition was aborted because of invalid state', 'InvalidStateError');
const vtView = () => { const v = $.viewport(); return v[0] + ' ' + v[1]; };
// Which group a group is in: none, or that of an element around it.
const vtParent = (s, found, x) => {
  const near = f => { for (let p = flatUp(x.el); p; p = flatUp(p)) { const y = found.get(p); if (y && f(y)) return y.name; if (p === s.root) break; } return null; };
  if (x.group === 'normal' || x.group === 'contain') return near(y => y.group === 'contain');
  if (x.group === 'nearest') return near(() => true);
  const T = CSSV.tokenize(x.group), name = T.length === 1 && T[0].t === 'i' ? T[0].v : x.group;
  return near(y => y.name === name);
};
const vtUa = (n, text) => { if ($.attr(n, 'ua') !== text) $.setAttr(n, 'ua', text); };
const vtBuild = (s, r) => {
  const put = (part, parent) => { const n = vtMake(s.root, part, r.name, parent, r.classes); s.nodes.set(part + ' ' + r.name, n); return n; };
  let at = s.tree;
  const up = r.parent !== null && s.items.get(r.parent);
  if (up) {
    if (!up.children) s.nodes.set('group-children ' + up.name, up.children = vtMake(s.root, 'group-children', up.name, up.node, up.classes));
    at = up.children;
  }
  r.node = put('group', at);
  r.pair = put('image-pair', r.node);
};
const vtCaptureOld = s => {
  if (!vtGood(s)) { vtSkip(s, vtInvalid()); return; }
  const list = vtNamed(s);
  if (!list) { vtSkip(s, vtInvalid('Transition was aborted because of duplicate view-transition-name values')); return; }
  for (const t of vtRunning.values()) if (t !== s.t && list.some(x => t[TRANSITION].held.has(x.el))) { vtSkip(s, vtInvalid()); return; }
  s.view = vtView();
  s.nodes = new Map();
  s.tree = vtMake(s.root, '', '');
  s.nodes.set(' ', s.tree);
  for (const x of list) vtHold(s, x.el);
  const found = new Map(list.map(x => [x.el, x]));
  for (const x of list) {
    const old = vtMeasure(s, x.el);
    if (!old) continue;
    s.items.set(x.name, { name: x.name, classes: x.classes, parent: vtParent(s, found, x), old, oldEl: x.el, now: null, el: null, children: null });
  }
  for (const r of vtSorted(s)) {
    vtBuild(s, r);
    r.oldNode = vtMake(s.root, 'old', r.name, r.pair, r.classes);
    s.nodes.set('old ' + r.name, r.oldNode);
    $.vtShot(r.oldNode, r.oldEl, false);
    r.oldEl = null;
  }
  s.phase = 'captured';
  if (s.whole) { motionNow(); K.renderHeld = s; $.vtFreeze(true); }
  else vtStill(s);
  if (s.leaving) { setTimeout(() => { if (s.phase === 'captured') vtPack(s); }, 0); return; }
  // The pictures are taken when this task ends.
  setTimeout(() => {
    if (s.phase !== 'captured') return;
    vtRelease(s);
    $.vtTree(s.tree, s.root, true);
    s.timer = setTimeout(() => { if (s.phase === 'captured' || s.phase === 'called') vtSkip(s, new DOMException('Transition was aborted because of timeout in DOM update', 'TimeoutError')); }, 4000);
    vtCall(s);
  }, 0);
};
// Until the new state is there, a picture stands in for the element that the
// transition is in, and that keeps its size.
const vtStill = s => {
  const [w, h] = $.vtBox(s.root, s.root), edge = p => $.style(s.root, `border-${p}-width`);
  $.vtActive(s.root, vtTypes(s.types), true);
  s.still = vtMake(s.root, 'still', '');
  vtUa(s.still, 'display:block;position:absolute;inset:0;visibility:visible');
  s.stillPicture = vtMake(s.root, 'still-picture', '', s.still);
  vtUa(s.stillPicture, `display:block;position:absolute;left:-${edge('left')};top:-${edge('top')};width:${w}px;height:${h}px`);
  $.vtShot(s.stillPicture, s.root, '');
  $.vtHold(s.root, true);
  $.vtTree(s.still, s.root);
};
const vtMove = s => {
  if (!s.still) return;
  $.vtShot(s.stillPicture, null);
  $.vtTree(s.still, null);
  if (!s.held.has(s.root)) $.vtHold(s.root, false);
  s.still = s.stillPicture = null;
  $.vtActive(s.root, vtTypes(s.types));
};
// A group comes after the one it is in.
const vtSorted = s => {
  const out = [], done = new Set();
  const add = r => {
    if (done.has(r)) return;
    done.add(r);
    const up = r.parent !== null && s.items.get(r.parent);
    if (up) add(up);
    out.push(r);
  };
  for (const r of s.items.values()) add(r);
  return out;
};
// Run the page's callback, at most once.
const vtCall = s => {
  if (s.called) return;
  s.called = true;
  if (s.phase !== 'done') s.phase = 'called';
  let p;
  if (s.update && K.realms && $.callbackHook(s.update, 1) === true) p = Promise.reject(new DOMException('The document of the callback is gone', 'AbortError'));
  else try { p = s.update ? Promise.resolve(s.update.call(undefined)) : Promise.resolve(); }
  catch (e) { p = Promise.reject(e); }
  p.then(() => {
    s.settled = [true];
    s.updated.resolve();
    if (s.phase === 'done') s.finished.resolve();
    else vtActivate(s);
  }, e => {
    s.settled = [false, e];
    s.updated.reject(e);
    // The page has been told of it with the promise before.
    if (s.phase === 'done') { s.finished.promise.catch(() => {}); s.finished.reject(e); }
    else vtSkip(s, e);
  });
};
const vtThaw = s => {
  if (K.renderHeld !== s) return;
  K.renderHeld = null;
  $.vtFreeze(false);
  K.rafOn = false;
  // Animations that began meanwhile start now.
  resetTimeline();
  if (waitingPlayback.size) { playbackQueued = true; setTimeout(completePlayback, 0); }
  scheduleFrame();
};
const vtActivate = s => {
  vtThaw(s);
  vtMove(s);
  if (s.view !== vtView()) { vtSkip(s, vtInvalid('Transition was aborted because the viewport size changed')); return; }
  if (!vtGood(s)) { vtSkip(s, vtInvalid()); return; }
  const list = vtNamed(s);
  if (!list) { vtSkip(s, vtInvalid('Transition was aborted because of duplicate view-transition-name values')); return; }
  for (const x of list) vtHold(s, x.el);
  const found = new Map(list.map(x => [x.el, x]));
  for (const x of list) {
    let r = s.items.get(x.name);
    if (!r) s.items.set(x.name, r = { name: x.name, old: null, node: null, children: null });
    r.el = x.el;
    r.classes = x.classes;
    r.parent = vtParent(s, found, x);
  }
  // The new state decides what is in what, so put the tree together afresh.
  for (const r of s.items.values()) {
    if (r.parent === r.name) r.parent = null;
    r.children = null;
  }
  // Ask for the pictures before the tree changes, so that one layout does.
  for (const r of s.items.values()) if (r.el) {
    r.newNode = vtMake(s.root, 'new', r.name, null, r.classes);
    $.vtShot(r.newNode, r.el, true);
  }
  for (const n of $.kids(s.tree, true)) $.remove(n);
  for (const r of vtSorted(s)) {
    vtBuild(s, r);
    if (r.old) {
      $.setAttr(r.oldNode, 'class', r.classes.join(' '));
      $.insert(r.pair, r.oldNode, null);
    }
    if (r.el) {
      $.insert(r.pair, r.newNode, null);
      s.nodes.set('new ' + r.name, r.newNode);
    }
    if (r.old && r.el) {
      vtUa(r.pair, 'isolation:isolate');
      vtUa(r.oldNode, `animation-name:${VT_UA}fade-out,-ua-mix-blend-mode-plus-lighter`);
      vtUa(r.newNode, `animation-name:${VT_UA}fade-in,-ua-mix-blend-mode-plus-lighter`);
    } else if (r.old) vtUa(r.oldNode, `animation-name:${VT_UA}fade-out`);
    else vtUa(r.newNode, `animation-name:${VT_UA}fade-in`);
  }
  $.vtTree(s.tree, s.root);
  if (!vtDress(s)) { vtSkip(s, vtInvalid()); return; }
  s.phase = 'animating';
  s.frames = 0;
  s.ready.resolve();
  scheduleFrame();
};
// Give the groups the size and place of what they show. False if something
// new has gone away.
const vtDress = s => {
  for (const r of s.items.values()) {
    if (r.el) {
      const now = r.el.isConnected ? vtMeasure(s, r.el) : null;
      if (!now) return false;
      if (r.newNode && r.now && (r.now.w !== now.w || r.now.h !== now.h)) $.vtShot(r.newNode, r.el, true);
      r.now = now;
    }
  }
  for (const r of s.items.values()) {
    const m = r.now || r.old, up = r.parent !== null && s.items.get(r.parent);
    if (r.old) r.oldTransform = vtTransform(vtWithin(r.old, up && (up.old || up.now)));
    let ua = `width:${m.w}px;height:${m.h}px;transform:${vtTransform(vtWithin(m, up && (r.now && up.now || up.old || up.now)))}`;
    for (const p of VT_PROPS) ua += `;${p}:${m.props[p]}`;
    if (r.old && r.now) ua += `;animation-name:${CSSV.idText(VT_UA + 'group-anim-' + r.name)}`;
    vtUa(r.node, ua);
    if (r.children) vtUa(r.children, `${vtEdges(m)};animation-name:${CSSV.idText(VT_UA + 'group-children-anim-' + r.name)}`);
  }
  return true;
};
// Where a box is within the borders of another.
const vtWithin = (m, up) => {
  if (!up) return m.box;
  const at = x => { const b = x.box; return new DOMMatrix([b[2], b[3], 0, b[4], b[5], b[6], 0, b[7], 0, 0, 1, 0, b[8], b[9], 0, b[10]]); };
  const r = at(up).translate(parseFloat(up.edges[3]) || 0, parseFloat(up.edges[0]) || 0).inverse().multiply(at(m));
  return [m.box[0], m.box[1], r.m11, r.m12, r.m14, r.m21, r.m22, r.m24, r.m41, r.m42, r.m44];
};
const vtMoving = s => {
  K.motion(true);
  for (const a of live) {
    const e = a[MOTION].effect, n = e && e[MOTION].target;
    if (!n || $.ns(n) !== VT_NS || vtNodes.get(n)?.[0] !== s.root) continue;
    const p = a.playState;
    if (p === 'running' || p === 'paused') return true;
  }
  return false;
};
const vtTick = s => {
  if (!vtGood(s) || s.view !== vtView() || !vtDress(s)) { vtSkip(s, vtInvalid()); return; }
  if (s.frames++ > 0 && !vtMoving(s) && !s.waiting) {
    vtClear(s);
    s.phase = 'done';
    s.finished.resolve();
    return;
  }
  scheduleFrame();
};
const vtClear = s => {
  if (vtRunning.get(s.root) !== s.t) return;
  if (s.leaving) vtTold('');
  vtRunning.delete(s.root);
  if (s.timer) clearTimeout(s.timer);
  vtThaw(s);
  vtRelease(s);
  vtMove(s);
  if (s.tree) $.vtTree(s.tree, null);
  if (s.nodes) for (const [k, n] of s.nodes) if (k.startsWith('old ') || k.startsWith('new ')) $.vtShot(n, null);
  s.nodes = null;
  $.vtActive(s.root, null);
  scheduleFrame();
};
const vtSkip = (s, reason) => {
  if (s.phase === 'done') return;
  // In a document that is gone nothing is called any more.
  if (!s.called) { if (K.left) { s.called = true; s.settled = [true]; s.updated.resolve(); } else setTimeout(() => vtCall(s), 0); }
  vtClear(s);
  s.phase = 'done';
  s.ready.reject(reason);
  if (s.settled) { if (s.settled[0]) s.finished.resolve(); else s.finished.reject(s.settled[1]); }
};
// A transition from one document to the next: the old one takes the pictures,
// and the host hands them on.
const vtTold = text => $.post('swapped', JSON.stringify({ text }));
const vtLeave = () => {
  const rule = K.hidden ? null : K.transitionRule();
  if (!rule || rule.navigation !== 'auto' || !document.documentElement) return null;
  // It is left before it had a frame of its own.
  if (!K.revealed) reveal();
  const t = vtStart(document.documentElement, { types: rule.types }), s = t[TRANSITION];
  s.leaving = true;
  return t;
};
// The page stays after all.
const vtDropped = () => {
  for (const t of [...vtRunning.values()]) if (t[TRANSITION].leaving) t.skipTransition();
};
const vtPack = s => {
  const items = [];
  // As many pixels as the engine keeps for one picture have to do for all.
  let room = 4e7 / devicePixelRatio ** 2;
  for (const r of s.items.values()) {
    let taken = $.vtTaken(r.oldNode);
    if (taken && (room -= taken[5] * taken[6]) < 0) taken = null;
    items.push({ name: r.name, classes: r.classes, parent: r.parent, old: r.old, taken, picture: taken && $.encodeImage(taken[0], 0, 100, true) });
  }
  vtTold(JSON.stringify({ view: s.view, items }));
};
const vtArrive = text => {
  const rule = K.hidden ? null : K.transitionRule();
  if (!rule || rule.navigation !== 'auto' || !document.documentElement) return null;
  const from = JSON.parse(text), t = vtStart(document.documentElement, { types: rule.types }), s = t[TRANSITION];
  if (s.phase === 'done') return t;
  s.view = from.view;
  s.nodes = new Map();
  s.tree = vtMake(s.root, '', '');
  s.nodes.set(' ', s.tree);
  for (const { name, classes, parent, old, taken, picture } of from.items) {
    const r = { name, classes, parent, old, now: null, el: null, children: null };
    s.items.set(name, r);
    r.oldNode = vtMake(s.root, 'old', name, null, classes);
    s.nodes.set('old ' + name, r.oldNode);
    const i = picture && $.decodeImage(picture, -1, true);
    if (i) $.vtGive(r.oldNode, i[0], taken);
  }
  s.phase = 'called';
  s.called = true;
  s.settled = [true];
  s.updated.resolve();
  return t;
};
const vtBegin = t => { const s = t[TRANSITION]; if (s.phase === 'called') vtActivate(s); };
// The pictures of frames come from the host, and only when it needs them.
const vtFramesReady = s => {
  if (!K.hasFrames()) return true;
  if (!s.asked) {
    s.asked = true;
    $.post('drawFrames', '{}');
  }
  return s.drawn;
};
K.framesDrawn = () => {
  for (const t of vtRunning.values()) if (t[TRANSITION].asked) t[TRANSITION].drawn = true;
  scheduleFrame();
};
K.transitionFrame = () => {
  for (const t of [...vtRunning.values()]) {
    const s = t[TRANSITION];
    if (s.phase === 'pending') { if (vtFramesReady(s)) vtCaptureOld(s); }
    else if (s.phase === 'animating') vtTick(s);
  }
};
K.transitionsNow = vtRunning;

const vtRootOf = d => d.documentElement;
for (const [C, rootOf] of [[Document, vtRootOf], [Element, el => el]]) Object.defineProperties(C.prototype, {
  startViewTransition: { value: function startViewTransition(callbackOptions = undefined) {
    if (!$.isNode(this) || $.kind(this) !== (C === Document ? 9 : 1)) throw new TypeError('Illegal invocation');
    const root = rootOf(this);
    if (!root || C === Document && this !== document) {
      const s = { t: new ViewTransition(TRANSITION), root, update: typeof callbackOptions === 'function' ? callbackOptions : callbackOptions?.update, phase: 'pending', updated: vtPromise(), ready: vtPromise(), finished: vtPromise(), items: new Map(), held: new Set(), waiting: 0 };
      s.types = new ViewTransitionTypeSet(TRANSITION, [], () => {});
      hide(s.t, TRANSITION, s);
      vtSkip(s, vtInvalid());
      return s.t;
    }
    return vtStart(root, callbackOptions);
  }, writable: true, configurable: true, enumerable: true },
  activeViewTransition: { get() {
    if (!$.isNode(this) || $.kind(this) !== (C === Document ? 9 : 1)) throw new TypeError('Illegal invocation');
    const root = rootOf(this);
    return root && vtRunning.get(root) || null;
  }, configurable: true, enumerable: true },
});
