// --------------------------------------------------- layout observers
// Looked at when a frame is shown: what watches the size of elements, then
// what watches how much of them shows.
const WATCH = $.symbol('watch');
const sizeWatchers = new Set(), sightWatchers = new Set();
let frameSeen = -1, frameTimer = false;
K.frameSoon = () => { if (!frameTimer) { frameTimer = true; setTimeout(() => { frameTimer = false; K.frame(); }, 0); } };
// A command can change layout after wake, with no further host input.
const settledFrames = K.settled;
K.settled = () => {
  // The host settles every realm after draining its due timers. Release
  // the timeline here so sampling it never schedules another wake-up.
  try { settledFrames(); } finally { resetTimeline(); }
  if (K.syncGL) K.syncGL();
  if ((!sizeWatchers.size && !sightWatchers.size) || !G.document) return;
  // Observations can cross frames, but parsing a detached tree cannot
  // change any target's geometry.
  const version = $.renderVersion(true);
  if (version !== frameSeen) { frameSeen = version; K.frameSoon(); }
};
const callFunction = (f, name) => { if (typeof f !== 'function') throw new TypeError(`Failed to construct '${name}': parameter 1 is not of type 'Function'.`); return f; };
const elementArg = (e, what) => { if (!$.isNode(e) || $.kind(e) !== 1) throw new TypeError(`Failed to execute ${what}: parameter 1 is not of type 'Element'.`); };
const viewAbout = doc => (doc === document ? G : doc.defaultView);

// -- sizes
class ResizeObserverSize { constructor() { illegal(); } get inlineSize() { return this[WATCH][0]; } get blockSize() { return this[WATCH][1]; } }
tag(ResizeObserverSize, 'ResizeObserverSize');
class ResizeObserverEntry {
  constructor() { illegal(); }
  get target() { return this[WATCH].target; } get contentRect() { return this[WATCH].contentRect; }
  get borderBoxSize() { return this[WATCH].border; } get contentBoxSize() { return this[WATCH].content; } get devicePixelContentBoxSize() { return this[WATCH].device; }
}
tag(ResizeObserverEntry, 'ResizeObserverEntry');
const pxOf = (n, p) => parseFloat($.style(n, p)) || 0;
const boxSizes = n => {
  const none = { x: 0, y: 0, w: 0, h: 0, bw: 0, bh: 0 };
  if ($.ns(n) === 1 && !('viewportElement' in n && n.viewportElement === null)) {
    if (!n.getBBox || !$.connected(n)) return none;
    try { const b = n.getBBox(); return { x: 0, y: 0, w: b.width, h: b.height, bw: b.width, bh: b.height }; } catch { return none; }
  }
  if (!$.connected(n) || !$.rects(n).length) return none;
  const d = $.style(n, 'display');
  if (d === 'inline' && !/^(?:img|iframe|video|canvas|input|textarea|select|embed|object|svg)$/.test($.name(n))) return none;
  const side = k => [pxOf(n, 'padding-' + k), pxOf(n, `border-${k}-width`)];
  const [pl, bl] = side('left'), [pr, br] = side('right'), [pt, bt] = side('top'), [pb, bb] = side('bottom');
  let w = pxOf(n, 'width'), h = pxOf(n, 'height');
  if ($.style(n, 'box-sizing') === 'border-box') { w = Math.max(0, w - pl - pr - bl - br); h = Math.max(0, h - pt - pb - bt - bb); }
  return { x: pl, y: pt, w, h, bw: w + pl + pr + bl + br, bh: h + pt + pb + bt + bb };
};
const sizeTold = (n, w, h) => { const s = Object.create(ResizeObserverSize.prototype), across = /^(?:vertical|sideways)/.test($.style(n, 'writing-mode')); hide(s, WATCH, across ? [h, w] : [w, h]); return s; };
const sizeIn = (box, s) => (box === 'border-box' ? [s.bw, s.bh] : box === 'content-box' ? [s.w, s.h] : [Math.round(s.w * G.devicePixelRatio), Math.round(s.h * G.devicePixelRatio)]);
class ResizeObserver {
  constructor(callback) { need(1, arguments, "'ResizeObserver'"); hide(this, WATCH, { call: callFunction(callback, 'ResizeObserver'), on: new Map() }); }
  observe(target, options = {}) {
    need(1, arguments, "'observe' on 'ResizeObserver'");
    elementArg(target, "'observe' on 'ResizeObserver'");
    const box = options && options.box !== undefined ? str(options.box) : 'content-box';
    if (!['content-box', 'border-box', 'device-pixel-content-box'].includes(box)) throw new TypeError(`Failed to execute 'observe' on 'ResizeObserver': Failed to read the 'box' property from 'ResizeObserverOptions': The provided value '${box}' is not a valid enum value of type ResizeObserverBoxOptions.`);
    this[WATCH].on.delete(target);
    this[WATCH].on.set(target, { box, size: [0, 0] });
    sizeWatchers.add(this);
    K.frameSoon();
  }
  unobserve(target) { need(1, arguments, "'unobserve' on 'ResizeObserver'"); elementArg(target, "'unobserve' on 'ResizeObserver'"); this[WATCH].on.delete(target); if (!this[WATCH].on.size) sizeWatchers.delete(this); }
  disconnect() { this[WATCH].on.clear(); sizeWatchers.delete(this); }
}
tag(ResizeObserver, 'ResizeObserver');
const depthIn = n => { let d = 0; for (let p = n; p; p = p.parentNode || p.host) d++; return d; };
const tellSizes = () => {
  let depth = 0;
  for (;;) {
    let next = Infinity, held = false;
    const turns = [];
    for (const o of sizeWatchers) {
      const w = o[WATCH], list = [];
      for (const [n, at] of w.on) {
        const s = boxSizes(n), size = sizeIn(at.box, s);
        if (size[0] === at.size[0] && size[1] === at.size[1]) continue;
        const d = depthIn(n);
        if (d <= depth) { held = true; continue; }
        next = Math.min(next, d);
        at.size = size;
        const e = Object.create(ResizeObserverEntry.prototype);
        hide(e, WATCH, { target: n, contentRect: new DOMRectReadOnly(s.x, s.y, s.w, s.h), border: Object.freeze([sizeTold(n, s.bw, s.bh)]), content: Object.freeze([sizeTold(n, s.w, s.h)]), device: Object.freeze([sizeTold(n, ...sizeIn('', s))]) });
        list.push(e);
      }
      if (list.length) turns.push([o, list]);
    }
    if (!turns.length) {
      if (held) {
        // A loop delivers an error event to the window. No exception
        // was thrown by the callback. Retry the skipped observations.
        fire(G, new ErrorEvent('error', {cancelable:true, filename:K.url, error:null,
          message:'ResizeObserver loop completed with undelivered notifications.'}));
        setTimeout(() => K.frameSoon(), 16);
      }
      return;
    }
    depth = next;
    for (const [o, list] of turns) { try { o[WATCH].call.call(o, list, o); } catch (e) { report(e); } $.checkpoint(); }
  }
};

// -- what shows
class IntersectionObserverEntry {
  constructor(init) {
    need(1, arguments, "'IntersectionObserverEntry'");
    hide(this, WATCH, { time: +init.time, rootBounds: init.rootBounds ? DOMRectReadOnly.fromRect(init.rootBounds) : null, boundingClientRect: DOMRectReadOnly.fromRect(init.boundingClientRect), intersectionRect: DOMRectReadOnly.fromRect(init.intersectionRect), isIntersecting: !!init.isIntersecting, isVisible: !!init.isVisible, intersectionRatio: +init.intersectionRatio, target: init.target });
  }
  get time() { return this[WATCH].time; } get rootBounds() { return this[WATCH].rootBounds; } get boundingClientRect() { return this[WATCH].boundingClientRect; } get intersectionRect() { return this[WATCH].intersectionRect; }
  get isIntersecting() { return this[WATCH].isIntersecting; } get isVisible() { return this[WATCH].isVisible; } get intersectionRatio() { return this[WATCH].intersectionRatio; } get target() { return this[WATCH].target; }
}
tag(IntersectionObserverEntry, 'IntersectionObserverEntry');
const MARGIN_PX = { px: 1, cm: 96 / 2.54, mm: 9.6 / 2.54, q: 2.4 / 2.54, in: 96, pt: 4 / 3, pc: 16 };
// [number, whether of the whole] of each side, as a margin of the root is written.
const marginsOf = (text, name) => {
  const l = str(text).trim().split(/[ \t\n\r\f]+/).filter(Boolean).map(t => {
    const m = /^([-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)(px|cm|mm|q|in|pt|pc|%)$/i.exec(t);
    if (!m) fail('SyntaxError', `Failed to construct 'IntersectionObserver': ${name} must be specified in pixels or percent.`);
    return m[2] === '%' ? [+m[1], true] : [Math.trunc(+m[1] * MARGIN_PX[lc(m[2])]), false];
  });
  if (l.length > 4) fail('SyntaxError', `Failed to construct 'IntersectionObserver': Extra text found at the end of ${name}.`);
  if (!l.length) l.push([0, false]);
  return [l[0], l[1] || l[0], l[2] || l[0], l[3] || l[1] || l[0]];
};
const marginText = l => l.map(([v, of]) => v + (of ? '%' : 'px')).join(' ');
const widened = ([l, t, r, b], m) => { const by = (i, size) => (m[i][1] ? (m[i][0] * size) / 100 : m[i][0]); return [l - by(3, r - l), t - by(0, b - t), r + by(1, r - l), b + by(2, b - t)].map(v => Math.round(v * 64) / 64); };
class IntersectionObserver {
  constructor(callback, options = {}) {
    need(1, arguments, "'IntersectionObserver'");
    callFunction(callback, 'IntersectionObserver');
    const o = options === null ? {} : options, bad = t => { throw new TypeError(`Failed to construct 'IntersectionObserver': ${t}`); };
    const delay = o.delay === undefined ? 0 : o.delay | 0, root = o.root === undefined ? null : o.root;
    if (root !== null && !($.isNode(root) && ($.kind(root) === 1 || $.kind(root) === 9))) bad("Failed to read the 'root' property from 'IntersectionObserverInit': The provided value is not of type '(Document or Element)'.");
    const rootMargin = marginsOf(o.rootMargin === undefined ? '0px' : o.rootMargin, 'rootMargin'), scrollMargin = marginsOf(o.scrollMargin === undefined ? '0px' : o.scrollMargin, 'scrollMargin');
    let marks = o.threshold === undefined ? [0] : o.threshold !== null && typeof o.threshold === 'object' && typeof o.threshold[Symbol.iterator] === 'function' ? [...o.threshold] : [o.threshold];
    marks = marks.map(v => { const n = +v; if (!Number.isFinite(n)) bad("Failed to read the 'threshold' property from 'IntersectionObserverInit': The provided double value is non-finite."); return n; });
    if (marks.some(v => v < 0 || v > 1)) throw new RangeError("Failed to construct 'IntersectionObserver': Threshold values must be numbers between 0 and 1");
    if (!marks.length) marks.push(0);
    const visible = !!o.trackVisibility;
    if (visible && delay < 100) fail('NotSupportedError', "Failed to construct 'IntersectionObserver': To enable the 'trackVisibility' option, you must also use a 'delay' option with a value of at least 100.");
    hide(this, WATCH, { call: callback, on: new Map(), queue: [], root, rootMargin, scrollMargin, marks: Object.freeze(marks.sort((a, b) => a - b)), delay, visible });
  }
  get root() { return this[WATCH].root; } get rootMargin() { return marginText(this[WATCH].rootMargin); } get scrollMargin() { return marginText(this[WATCH].scrollMargin); }
  get thresholds() { return this[WATCH].marks; } get delay() { return this[WATCH].delay; } get trackVisibility() { return this[WATCH].visible; }
  observe(target) {
    need(1, arguments, "'observe' on 'IntersectionObserver'");
    elementArg(target, "'observe' on 'IntersectionObserver'");
    if (this[WATCH].on.has(target)) return;
    this[WATCH].on.set(target, { step: -1, seen: false, at: -Infinity });
    sightWatchers.add(this);
    K.frameSoon();
  }
  unobserve(target) { need(1, arguments, "'unobserve' on 'IntersectionObserver'"); elementArg(target, "'unobserve' on 'IntersectionObserver'"); this[WATCH].on.delete(target); if (!this[WATCH].on.size) sightWatchers.delete(this); }
  disconnect() { this[WATCH].on.clear(); sightWatchers.delete(this); }
  takeRecords() { const w = this[WATCH], q = w.queue; w.queue = []; return q; }
}
tag(IntersectionObserver, 'IntersectionObserver');
const holderOf = n => slotOf(n) || (n.parentNode && $.kind(n.parentNode) === 11 ? n.parentNode.host || null : n.parentElement);
// Whether an element is what holds the absolute, or only the fixed, ones in it.
const holdsFixed = n => $.style(n, 'transform') !== 'none' || $.style(n, 'filter') !== 'none' || !/^(?:none|)$/.test($.style(n, 'perspective')) || /transform|filter|perspective/.test($.style(n, 'will-change')) || /paint|layout|strict|content/.test($.style(n, 'contain'));
const holdsAbsolute = n => $.style(n, 'position') !== 'static' || holdsFixed(n);
// The box about what a clip-path leaves of a box.
const clipPathBox = (n, [l, t, r, b]) => {
  const p = $.style(n, 'clip-path');
  if (!p || p === 'none') return null;
  const w = r - l, h = b - t, len = (s, size) => { s = s.trim(); const c = /^calc\((-?[\d.]+)% ([-+]) (-?[\d.]+)px\)$/.exec(s); if (c) return (c[1] * size) / 100 + (c[2] === '-' ? -c[3] : +c[3]); return s.endsWith('%') ? (parseFloat(s) * size) / 100 : parseFloat(s) || 0; };
  let m = /inset\(([^)]*?)(?: round [^)]*)?\)/.exec(p);
  if (m) { const v = CSSP.splitTop(m[1].trim()), e = [v[0], v[1] || v[0], v[2] || v[0], v[3] || v[1] || v[0]]; const x0 = l + len(e[3], w), y0 = t + len(e[0], h); return [x0, y0, Math.max(x0, r - len(e[1], w)), Math.max(y0, b - len(e[2], h))]; }
  m = /polygon\((?:(?:nonzero|evenodd),)?(.*)\)/.exec(p);
  if (m) { const pts = CSSP.splitList(m[1]).map(t2 => CSSP.splitTop(t2.trim())), xs = pts.map(q => l + len(q[0], w)), ys = pts.map(q => t + len(q[1], h)); return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]; }
  m = /circle\(([^)]*?)(?: at (\S+) (\S+))?\)/.exec(p);
  if (m) { const cx = l + len(m[2] || '50%', w), cy = t + len(m[3] || '50%', h), rad = /^closest|^$/.test(m[1].trim()) ? Math.min(cx - l, r - cx, cy - t, b - cy) : m[1].endsWith('%') ? (parseFloat(m[1]) * Math.hypot(w, h)) / Math.SQRT2 / 100 : parseFloat(m[1]); return [cx - rad, cy - rad, cx + rad, cy + rad]; }
  return null;
};
const edgesOf = n => { const r = n.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; };
const insideOf = (n, [l, t]) => { const m = $.metrics(n); return [l + m[3], t + m[2], l + m[3] + m[0], t + m[2] + m[1]]; };
const NOWHERE = { rect: [0, 0, 0, 0], part: [0, 0, 0, 0], root: [0, 0, 0, 0], on: false, ratio: 0 };
const sightOf = (w, target) => {
  const root = w.root, rootIsElement = root && $.kind(root) === 1, rootDoc = root && (rootIsElement ? root.ownerDocument : root);
  let doc = target.ownerDocument;
  if (!$.connected(target) || target === root || (rootDoc && doc !== rootDoc) || (rootIsElement && !$.connected(root)) || !$.rects(target).length) return NOWHERE;
  const rect = edgesOf(target);
  let [l, t, r, b] = rect, on = true, dx = 0, dy = 0, n = target, bounds = null;
  const clip = e => { l = Math.max(l, e[0]); t = Math.max(t, e[1]); r = Math.min(r, e[2]); b = Math.min(b, e[3]); if (r < l || b < t) on = false; };
  for (;;) {
    let mode = $.style(n, 'position');
    for (let p = holderOf(n); p && !bounds; p = holderOf(p)) {
      const holder = mode === 'fixed' ? holdsFixed(p) : mode === 'absolute' ? holdsAbsolute(p) : true;
      const flow = $.style(p, 'overflow-x'), boxed = !/^(?:inline|contents|none)$/.test($.style(p, 'display')) && p !== doc.documentElement && !(p === doc.body && $.style(doc.documentElement, 'overflow-x') === 'visible');
      const clips = boxed && (flow !== 'visible' || /paint|strict|content/.test($.style(p, 'contain'))), scrolls = clips && /auto|scroll|hidden/.test(flow);
      const edges = edgesOf(p);
      if (p === root) {
        if (!holder) return NOWHERE;
        bounds = widened(clips ? insideOf(p, edges) : edges, w.rootMargin);
        clip(bounds);
        break;
      }
      const cut = clipPathBox(p, edges);
      if (cut) clip(scrolls ? widened(cut, w.scrollMargin) : cut);
      if (!holder) continue;
      if (clips) clip(scrolls ? widened(insideOf(p, edges), w.scrollMargin) : insideOf(p, edges));
      mode = $.style(p, 'position');
    }
    if (bounds) break;
    if (rootIsElement) return NOWHERE;
    const view = viewAbout(doc), of = doc.compatMode === 'BackCompat' && doc.body || doc.documentElement, page = [0, 0, of.clientWidth, of.clientHeight];
    const frame = root || !view ? null : view.frameElement;
    if (!frame) {
      if (root || view === view.top) bounds = widened(page, w.rootMargin);
      clip(bounds || page);
      break;
    }
    clip(widened(page, w.scrollMargin));
    const e = insideOf(frame, edgesOf(frame)), x = e[0] + pxOf(frame, 'padding-left'), y = e[1] + pxOf(frame, 'padding-top');
    l += x; r += x; t += y; b += y; dx += x; dy += y;
    n = frame; doc = frame.ownerDocument;
  }
  const area = (rect[2] - rect[0]) * (rect[3] - rect[1]);
  return { rect, part: on ? [l - dx, t - dy, r - dx, b - dy] : [0, 0, 0, 0], root: bounds, on, ratio: on ? (area > 0 ? Math.min(1, ((r - l) * (b - t)) / area) : 1) : 0 };
};
// Is it all to be seen, with nothing over it and as it was drawn?
const plainShift = t => t === 'none' || /^matrix\(([\d.e-]+), 0, 0, \1, /.test(t) && parseFloat(t.slice(7)) > 0 || /^matrix3d\(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, /.test(t);
const shownWhole = target => {
  const up = [];
  for (let p = target; p; p = holderOf(p)) {
    up.push(p);
    if (+$.style(p, 'opacity') < 1 || $.style(p, 'filter') !== 'none' || $.style(p, 'mix-blend-mode') !== 'normal' || !plainShift($.style(p, 'transform'))) return false;
  }
  if ($.style(target, 'visibility') !== 'visible') return false;
  const [l, t, r, b] = edgesOf(target), chain = new Set(up), mine = layersOf(target);
  for (const n of $.query(target.ownerDocument, '*', true)) {
    if (chain.has(n) || target.contains(n) || $.style(n, 'visibility') !== 'visible' || !$.rects(n).length) continue;
    const e = edgesOf(n), rects = [e];
    const shadow = (text, box) => { for (const s of CSSP.splitList(text)) { if (/\binset\b/.test(s)) continue; const [x, y, blur, grow = 0] = (s.replace(/rgba?\([^)]*\)|color\([^)]*\)/g, '').match(/-?[\d.]+(?=px)/g) || []).map(Number), g = (blur || 0) + grow; rects.push([box[0] + x - g, box[1] + y - g, box[2] + x + g, box[3] + y + g]); } };
    const bs = getComputedStyle(n).boxShadow;
    if (bs && bs !== 'none') shadow(bs, e);
    for (const m of $.style(n, 'filter').matchAll(/drop-shadow\(((?:[^()]|\([^()]*\))*)\)/g)) shadow(m[1], e);
    if (!rects.some(q => q[0] < r && q[2] > l && q[1] < b && q[3] > t && q[2] > q[0] && q[3] > q[1])) continue;
    let faint = false;
    for (let p = n; p && !faint; p = holderOf(p)) faint = +$.style(p, 'opacity') === 0;
    if (!faint && overlies(layersOf(n), mine)) return false;
  }
  return true;
};
// The places in the order of painting of an element and what it is in: of each
// its level, and its place in the document.
const layersOf = n => {
  const out = [];
  for (let p = n, kid = null; p; kid = p, p = holderOf(p)) {
    const pos = $.style(p, 'position'), z = $.style(p, 'z-index'), placed = pos !== 'static', upper = holderOf(p), item = upper && /flex|grid/.test($.style(upper, 'display'));
    const own = (placed || item) && z !== 'auto' || pos === 'fixed' || pos === 'sticky' || +$.style(p, 'opacity') < 1 || $.style(p, 'transform') !== 'none' || $.style(p, 'filter') !== 'none' || $.style(p, 'isolation') === 'isolate' || !upper;
    if (own || placed || !kid) out.unshift({ n: p, own, level: own || placed ? ((placed || item) && z !== 'auto' ? parseInt(z, 10) : 0) : -0.5 });
  }
  return out;
};
const overlies = (a, b) => {
  let i = 0;
  while (i < a.length && i < b.length && a[i].n === b[i].n) i++;
  const x = a[i], y = b[i];
  if (!x || !y) return !!x;
  return x.level !== y.level ? x.level > y.level : !!(y.n.compareDocumentPosition(x.n) & 4);
};
const lookAtSight = () => {
  const now = K.now();
  let told = false, wait = Infinity;
  for (const o of sightWatchers) {
    const w = o[WATCH];
    for (const [n, at] of w.on) {
      if (!w.root && !viewAbout(n.ownerDocument)) continue;
      if (w.delay > 0) {
        if (now - at.at < w.delay) { wait = Math.min(wait, w.delay - (now - at.at)); continue; }
        at.at = now;
        if (w.visible) wait = Math.min(wait, w.delay);
      }
      const s = sightOf(w, n), step = s.on ? w.marks.filter(m => s.ratio >= m).length : 0, seen = w.visible && step > 0 && shownWhole(n);
      if (step === at.step && seen === at.seen) continue;
      at.step = step; at.seen = seen;
      const box = e => e && new DOMRectReadOnly(e[0], e[1], e[2] - e[0], e[3] - e[1]), entry = Object.create(IntersectionObserverEntry.prototype);
      hide(entry, WATCH, { time: now, rootBounds: box(s.root), boundingClientRect: box(s.rect), intersectionRect: box(s.part), isIntersecting: step > 0, isVisible: seen, intersectionRatio: s.ratio, target: n });
      w.queue.push(entry);
      told = true;
    }
  }
  if (wait < Infinity && !sightTimer) { sightTimer = true; setTimeout(() => { sightTimer = false; K.frame(); }, Math.ceil(wait)); }
  if (told) setTimeout(() => {
    for (const o of sightWatchers) { const w = o[WATCH], q = w.queue; if (!q.length) continue; w.queue = []; try { w.call.call(o, q, o); } catch (e) { report(e); } $.checkpoint(); }
  }, 0);
};
let sightTimer = false;
K.frame = () => {
  if (!G.document) return;
  if (sizeWatchers.size) tellSizes();
  if (sightWatchers.size) lookAtSight();
};
