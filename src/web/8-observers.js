// --------------------------------------------------- layout observers
// Looked at when a frame is shown: what watches the size of elements, then
// what watches how much of them shows.
const WATCH = $.symbol('watch');
const sizeWatchers = new Set(), sightWatchers = new Set();
let frameSeen = -1, frameTimer = false;
K.frameSoon = () => {
  if (frameTimer || K.rafOn) return;
  frameTimer = true;
  setTimeout(() => { frameTimer = false; if (!K.rafOn) K.frame(); }, 0);
};
// A command can change layout after wake, with no further host input.
const settledFrames = K.settled;
// Whether asking again tells nothing new until the page runs or changes:
// this document for 1, any of its tree for 2.
// What makes this false outside the document's own tasks calls $.stir().
const calm = () => !watchingDom && !inspectingStyles && !K.updateAX && !K.syncGL && !K.renderHeld && !scrollDirty &&
  !clockDriven && !live.size && !painted.size && !fireSoon.length && !waitingPlayback.size && !!G.document;
K.settled = () => {
  // The host settles every realm after draining its due timers. Release
  // the timeline here so sampling it never schedules another wake-up.
  try { settledFrames(); } finally { resetTimeline(); }
  if (scrollDirty) flushHistoryScroll();
  K.fixFocusSoon();
  if (K.syncGL) K.syncGL();
  if ((!K.lastMouse && !K.anchoring && !permissionControls.size && !sizeWatchers.size && !sightWatchers.size && !(K.hasSightFrames && K.hasSightFrames()) && !$.skips() && !$.partInfo() && !$.hasScrollSnap()) || !G.document) return calm() && 1;
  // Observations can cross frames, but parsing a detached tree cannot
  // change any target's geometry.
  const version = $.renderVersion(2);
  if (version !== frameSeen) { frameSeen = version; K.frameSoon(); }
  return calm() && 2;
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
const emptyBox = [0,0,0,0,0,0,0,0,false];
const sizeTold = (s, i) => {
  const size = Object.create(ResizeObserverSize.prototype);
  hide(size, WATCH, s[8] ? [s[i+1], s[i]] : [s[i], s[i+1]]);
  return Object.freeze([size]);
};
class ResizeObserver {
  constructor(callback) { need(1, arguments, "'ResizeObserver'"); hide(this, WATCH, { call: callFunction(callback, 'ResizeObserver'), on: new Map() }); }
  observe(target, options = {}) {
    need(1, arguments, "'observe' on 'ResizeObserver'");
    elementArg(target, "'observe' on 'ResizeObserver'");
    const box = options && options.box !== undefined ? str(options.box) : 'content-box';
    if (!['content-box', 'border-box', 'device-pixel-content-box'].includes(box)) throw new TypeError(`Failed to execute 'observe' on 'ResizeObserver': Failed to read the 'box' property from 'ResizeObserverOptions': The provided value '${box}' is not a valid enum value of type ResizeObserverBoxOptions.`);
    if (this[WATCH].on.get(target)?.box === box) return;
    this[WATCH].on.delete(target);
    this[WATCH].on.set(target, { box, offset: box === 'content-box' ? 2 : box === 'border-box' ? 4 : 6,
      inline: -1, block: -1 });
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
        if ($.skips() && $.locked(n, true)) continue;
        const s = $.metrics(n, 1) || emptyBox;
        const inline = s[at.offset + (s[8] ? 1 : 0)], block = s[at.offset + (s[8] ? 0 : 1)];
        if (inline === at.inline && block === at.block) continue;
        const d = depthIn(n);
        if (d <= depth) { held = true; continue; }
        next = Math.min(next, d);
        at.inline = inline;
        at.block = block;
        const e = Object.create(ResizeObserverEntry.prototype);
        hide(e, WATCH, { target: n, contentRect: new DOMRectReadOnly(s[0], s[1], s[2], s[3]),
          border: sizeTold(s, 4), content: sizeTold(s, 2), device: sizeTold(s, 6) });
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
        scheduleFrame();
      }
      return;
    }
    depth = next;
    for (const [o, list] of turns) { try { o[WATCH].call.call(o, list, o); } catch (e) { (K.realms && $.callbackHook(o[WATCH].call) || report)(e); } $.checkpoint(); }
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
    syncSightDemand();
    K.frameSoon();
  }
  unobserve(target) { need(1, arguments, "'unobserve' on 'IntersectionObserver'"); elementArg(target, "'unobserve' on 'IntersectionObserver'"); this[WATCH].on.delete(target); if (!this[WATCH].on.size) { sightWatchers.delete(this); syncSightDemand(); } }
  disconnect() { this[WATCH].on.clear(); sightWatchers.delete(this); syncSightDemand(); }
  takeRecords() { const w = this[WATCH], q = w.queue; w.queue = []; return q; }
}
tag(IntersectionObserver, 'IntersectionObserver');
const holderOf = n => {
  const p = $.parent(n);
  if (!p) return null;
  const k = $.kind(p);
  if (k === 1) {
    if ($.shadow(p, false)) { const sl = slotOf(n); if (sl) return sl; }
    return p;
  }
  return k === 11 ? p.host || null : null;
};
// Whether an element is what holds the absolute, or only the fixed, ones in it.
const hasContain = (c, layout) => c !== 'none' && c !== '' && (c.includes('paint') || c.includes('strict') || c.includes('content') || (layout && c.includes('layout')));
const holdsFixed = n => {
  if ($.style(n, 'transform') !== 'none' || $.style(n, 'filter') !== 'none') return true;
  const persp = $.style(n, 'perspective');
  if (persp !== 'none' && persp !== '') return true;
  const wc = $.style(n, 'will-change');
  if (wc !== 'auto' && wc !== '' && (wc.includes('transform') || wc.includes('filter') || wc.includes('perspective'))) return true;
  return hasContain($.style(n, 'contain'), true);
};
const holdsAbsolute = n => $.style(n, 'position') !== 'static' || holdsFixed(n);
// The box about what a clip-path leaves of a box.
const clipPathBox = (n, [l, t, r, b]) => {
  const p = $.style(n, 'clip-path') || ($.ns(n) === 1 ? $.attr(n, 'clip-path') : '') || '';
  if (!p || p === 'none') return null;
  const u = /url\(\s*["']?#([^"')]+)["']?\s*\)/i.exec(p);
  if (u && $.ns(n) === 1 && n.ownerDocument) {
    const cp = n.ownerDocument.getElementById(u[1]);
    if (cp && cp.children && cp.children.length) {
      const ctm = n.getScreenCTM && n.getScreenCTM();
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const ch of cp.children) {
        let bx = null;
        if (ch.getBBox) { const bb = ch.getBBox(); if (bb.width > 0 || bb.height > 0) bx = [bb.x, bb.y, bb.x + bb.width, bb.y + bb.height]; }
        if (!bx) {
          const tn = lc($.name(ch));
          if (tn === 'circle') { const cx = parseFloat($.attr(ch, 'cx')) || 0, cy = parseFloat($.attr(ch, 'cy')) || 0, rad = parseFloat($.attr(ch, 'r')) || 0; bx = [cx - rad, cy - rad, cx + rad, cy + rad]; }
          else if (tn === 'rect') { const rx = parseFloat($.attr(ch, 'x')) || 0, ry = parseFloat($.attr(ch, 'y')) || 0, rw = parseFloat($.attr(ch, 'width')) || 0, rh = parseFloat($.attr(ch, 'height')) || 0; bx = [rx, ry, rx + rw, ry + rh]; }
        }
        if (!bx) continue;
        const pts = [[bx[0], bx[1]], [bx[2], bx[1]], [bx[2], bx[3]], [bx[0], bx[3]]];
        for (const [px, py] of pts) {
          const sx = ctm ? ctm.a * px + ctm.c * py + ctm.e : px;
          const sy = ctm ? ctm.b * px + ctm.d * py + ctm.f : py;
          if (sx < x0) x0 = sx; if (sy < y0) y0 = sy; if (sx > x1) x1 = sx; if (sy > y1) y1 = sy;
        }
      }
      if (x0 < x1 && y0 < y1) return [x0, y0, x1, y1];
    }
  }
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
const insideOf = (n, [l, t]) => { const m = $.metrics(n, undefined, 1); return [l + m[3], t + m[2], l + m[3] + m[0], t + m[2] + m[1]]; };
const NOWHERE = { rect: [0, 0, 0, 0], part: [0, 0, 0, 0], root: [0, 0, 0, 0], on: false, ratio: 0 };

// 4x4 matrix helpers for transforming rects through CSS 2D/3D transforms and iframes.
const matFromArr = a => new DOMMatrix(a);
const matToArr = m => [m.m11, m.m12, m.m13, m.m14, m.m21, m.m22, m.m23, m.m24, m.m31, m.m32, m.m33, m.m34, m.m41, m.m42, m.m43, m.m44];
const parseOrigin = (el, w, h) => {
  const s = (G.getComputedStyle ? G.getComputedStyle(el).transformOrigin : $.style(el, 'transform-origin')) || '50% 50%';
  const p = s.split(/\s+/);
  const val = (t, sz) => {
    if (!t || t === 'center') return sz / 2;
    if (t === 'left' || t === 'top') return 0;
    if (t === 'right' || t === 'bottom') return sz;
    return t.endsWith('%') ? (parseFloat(t) * sz) / 100 : parseFloat(t) || 0;
  };
  return [val(p[0], w), val(p[1], h), parseFloat(p[2]) || 0];
};
const parseTransformMatrix = s => {
  if (!s || s === 'none') return new DOMMatrix();
  try { return new DOMMatrix(s); } catch { return new DOMMatrix(); }
};
const mulVec4 = (m, x, y, z, w) => [
  m[0]*x + m[4]*y + m[8]*z + m[12]*w,
  m[1]*x + m[5]*y + m[9]*z + m[13]*w,
  m[2]*x + m[6]*y + m[10]*z + m[14]*w,
  m[3]*x + m[7]*y + m[11]*z + m[15]*w,
];
const clipPolyNear = pts => {
  const eps = 1e-4, out = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const ia = a[3] >= eps, ib = b[3] >= eps;
    if (ia) out.push(a);
    if (ia !== ib) {
      const t = (eps - a[3]) / (b[3] - a[3]);
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, eps]);
    }
  }
  return out;
};
const clipPolyRect = (poly, [l, t, r, b]) => {
  const planes = [
    p => p[0] - l, p => r - p[0],
    p => p[1] - t, p => b - p[1],
  ];
  let cur = poly;
  for (const fn of planes) {
    if (!cur.length) return [];
    const next = [];
    for (let i = 0; i < cur.length; i++) {
      const a = cur[i], c = cur[(i + 1) % cur.length];
      const da = fn(a), dc = fn(c);
      if (da >= 0) next.push(a);
      if ((da >= 0) !== (dc >= 0)) {
        const k = da / (da - dc);
        next.push([a[0] + (c[0] - a[0]) * k, a[1] + (c[1] - a[1]) * k]);
      }
    }
    cur = next;
  }
  return cur;
};
const polyArea = poly => {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return Math.abs(a) / 2;
};
// Check if a 4x4 matrix maps the z=0 plane to a degenerate 2D line/point (e.g. rotateX(90deg)).
const isDegeneratePlane = m => {
  const a = m[0], b = m[4], c = m[12], d = m[1], e = m[5], f = m[13], g = m[3], h = m[7], i = m[15];
  return Math.abs(a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g)) < 1e-6;
};
const projectQuad = (m, [l, t, r, b]) => {
  if (isDegeneratePlane(m)) return null;
  const c0 = mulVec4(m, l, t, 0, 1), c1 = mulVec4(m, r, t, 0, 1), c2 = mulVec4(m, r, b, 0, 1), c3 = mulVec4(m, l, b, 0, 1);
  const clipped = clipPolyNear([c0, c1, c2, c3]);
  if (!clipped.length) return null;
  const p2 = clipped.map(v => [v[0] / v[3], v[1] / v[3]]);
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of p2) { if (x < minX) minX = x; if (y < minY) minY = y; if (x > maxX) maxX = x; if (y > maxY) maxY = y; }
  return { box: [minX, minY, maxX, maxY], poly: p2 };
};
const isPureTranslation = m => Math.abs(m[0] - 1) < 1e-6 && Math.abs(m[1]) < 1e-6 && Math.abs(m[4]) < 1e-6 && Math.abs(m[5] - 1) < 1e-6 && Math.abs(m[3]) < 1e-6 && Math.abs(m[7]) < 1e-6 && Math.abs(m[15] - 1) < 1e-6;
// 2D inverse of the z=0 plane homography for mapping parent clips back to child coords.
const invProject2D = (m, poly2d) => {
  // Forward for z=0: [X, Y, W]^T = H * [x, y, 1]^T where H = [[m0,m4,m12],[m1,m5,m13],[m3,m7,m15]]
  const a = m[0], b = m[4], c = m[12], d = m[1], e = m[5], f = m[13], g = m[3], h = m[7], i = m[15];
  const det = a*(e*i - f*h) - b*(d*i - f*g) + c*(d*h - e*g);
  if (Math.abs(det) < 1e-9) return null;
  const inv = [
    (e*i - f*h)/det, (c*h - b*i)/det, (b*f - c*e)/det,
    (f*g - d*i)/det, (a*i - c*g)/det, (c*d - a*f)/det,
    (d*h - e*g)/det, (b*g - a*h)/det, (a*e - b*d)/det,
  ];
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [px, py] of poly2d) {
    const w = inv[6]*px + inv[7]*py + inv[8];
    if (Math.abs(w) < 1e-9) return null;
    const x = (inv[0]*px + inv[1]*py + inv[2]) / w;
    const y = (inv[3]*px + inv[4]*py + inv[5]) / w;
    if (x < minX) minX = x; if (y < minY) minY = y; if (x > maxX) maxX = x; if (y > maxY) maxY = y;
  }
  return [minX, minY, maxX, maxY];
};
// Build the 4x4 matrix from an iframe element's content box (0,0) into its ownerDocument viewport.
const fittedFrame = frame => ($.name(frame) === 'object' || $.name(frame) === 'embed') && $.metrics(frame, 2);
const iframeContentMatrix = (frame, fitted = fittedFrame(frame)) => {
  const met = $.metrics(frame);
  const padL = pxOf(frame, 'padding-left'), padT = pxOf(frame, 'padding-top');
  const cxOff = (met[3] || 0) + padL + (fitted ? fitted[0] : 0);
  const cyOff = (met[2] || 0) + padT + (fitted ? fitted[1] : 0);
  const chain = [];
  let hasTf = false;
  for (let p = frame; p; p = holderOf(p)) {
    chain.push(p);
    if ($.style(p, 'transform') !== 'none' || !/^(?:none|)$/.test($.style(p, 'perspective'))) hasTf = true;
  }
  if (!hasTf) {
    const e = edgesOf(frame);
    const tx = e[0] + cxOff, ty = e[1] + cyOff;
    return [1,0,0,0, 0,1,0,0, 0,0,1,0, tx,ty,0,1];
  }
  // Compute untransformed border-box position of frame relative to viewport by walking offset chain,
  // applying each element's CSS transform around its transform-origin.
  const doc = frame.ownerDocument, of = doc.compatMode === 'BackCompat' && doc.body || doc.documentElement;
  let M = new DOMMatrix().translate(cxOff, cyOff);
  for (let i = 0; i < chain.length; i++) {
    const el = chain[i];
    const tf = $.style(el, 'transform');
    const em = $.metrics(el);
    const bw = em[0] + em[3] + (parseFloat($.style(el, 'border-right-width')) || 0);
    const bh = em[1] + em[2] + (parseFloat($.style(el, 'border-bottom-width')) || 0);
    if (tf && tf !== 'none') {
      const [ox, oy, oz] = parseOrigin(el, bw, bh);
      const T = new DOMMatrix().translate(ox, oy, oz).multiply(parseTransformMatrix(tf)).translate(-ox, -oy, -oz);
      M = T.multiply(M);
    }
    const par = i + 1 < chain.length ? chain[i + 1] : null;
    if (par) {
      // Relative offset of el's border-box inside par's border-box using offsetLeft/offsetTop when un-transformed,
      // or fallback to edgesOf difference when par has no transform.
      const pm = $.metrics(par);
      const dx = (el.offsetParent === par ? el.offsetLeft + (pm[3] || 0) : (edgesOf(el)[0] - edgesOf(par)[0])) - (par.scrollLeft || 0);
      const dy = (el.offsetParent === par ? el.offsetTop + (pm[2] || 0) : (edgesOf(el)[1] - edgesOf(par)[1])) - (par.scrollTop || 0);
      M = new DOMMatrix().translate(dx, dy).multiply(M);
    } else {
      const r = edgesOf(el);
      // Root element (html) offset in viewport is -scrollX, -scrollY (already reflected in edgesOf(html))
      M = new DOMMatrix().translate(r[0], r[1]).multiply(M);
    }
  }
  return matToArr(M);
};
const matMulArr = (a, b) => matToArr(matFromArr(a).multiply(matFromArr(b)));

// Collect occluding rects overlying element `target` in its document, plus effect status.
const effectsClean = el => {
  for (let p = el; p; p = holderOf(p)) {
    if (+$.style(p, 'opacity') < 1 || $.style(p, 'filter') !== 'none' || $.style(p, 'mix-blend-mode') !== 'normal' || !plainShift($.style(p, 'transform'))) return false;
  }
  return $.style(el, 'visibility') === 'visible';
};
const shadowRects = (text, box, out) => {
  for (const s of CSSP.splitList(text)) {
    if (/\binset\b/.test(s)) continue;
    const cleaned = s.replace(/rgba?\([^)]*\)|color\([^)]*\)|hsla?\([^)]*\)|oklch\([^)]*\)|oklab\([^)]*\)|lch\([^)]*\)|lab\([^)]*\)/gi, '').replace(/\b[a-z]+\b/gi, ' ');
    const nums = (cleaned.match(/-?(?:\d+\.?\d*|\.\d+)(?:px)?/g) || []).map(parseFloat);
    if (nums.length < 2) continue;
    const x = nums[0], y = nums[1], blur = nums[2] || 0, grow = nums[3] || 0, g = blur + grow;
    out.push([box[0] + x - g, box[1] + y - g, box[2] + x + g, box[3] + y + g]);
  }
};
const filterInflatedRects = (n, e, out) => {
  const flt = $.style(n, 'filter');
  if (!flt || flt === 'none') return;
  for (const m of flt.matchAll(/drop-shadow\(((?:[^()]|\([^()]*\))*)\)/gi)) shadowRects(m[1], e, out);
  for (const m of flt.matchAll(/blur\(\s*(-?[\d.]+)px\s*\)/gi)) {
    const r = Math.max(0, parseFloat(m[1]) || 0) * 3;
    if (r > 0) out.push([e[0] - r, e[1] - r, e[2] + r, e[3] + r]);
  }
  for (const m of flt.matchAll(/url\(\s*["']?#([^"')]+)["']?\s*\)/gi)) {
    const fel = n.ownerDocument && n.ownerDocument.getElementById(m[1]);
    if (!fel) continue;
    let pad = 0;
    for (const fe of fel.querySelectorAll ? fel.querySelectorAll('*') : []) {
      const tn = lc($.name(fe));
      if (tn === 'fegaussianblur') {
        const sd = ($.attr(fe, 'stdDeviation') || '0').trim().split(/[\s,]+/).map(Number);
        pad = Math.max(pad, Math.max(sd[0] || 0, sd[1] || sd[0] || 0) * 3);
      } else if (tn === 'fedropshadow') {
        const dx = parseFloat($.attr(fe, 'dx') || '2') || 0, dy = parseFloat($.attr(fe, 'dy') || '2') || 0;
        const sd = parseFloat($.attr(fe, 'stdDeviation') || '2') || 0;
        out.push([e[0] + dx - sd * 3, e[1] + dy - sd * 3, e[2] + dx + sd * 3, e[3] + dy + sd * 3]);
      } else if (tn === 'feoffset') {
        const dx = parseFloat($.attr(fe, 'dx') || '0') || 0, dy = parseFloat($.attr(fe, 'dy') || '0') || 0;
        out.push([e[0] + dx, e[1] + dy, e[2] + dx, e[3] + dy]);
      }
    }
    if (pad > 0) out.push([e[0] - pad, e[1] - pad, e[2] + pad, e[3] + pad]);
    else {
      // Generic SVG filter region default (-10% to 110%)
      const w = e[2] - e[0], h = e[3] - e[1];
      out.push([e[0] - w * 0.1, e[1] - h * 0.1, e[2] + w * 0.1, e[3] + h * 0.1]);
    }
  }
};
const reflectRects = (n, e, out) => {
  const ref = getComputedStyle(n).getPropertyValue('-webkit-box-reflect');
  if (!ref || ref === 'none') return;
  const m = /^(below|above|left|right)(?:\s+(-?[\d.]+)px)?/i.exec(ref.trim());
  if (!m) return;
  const dir = lc(m[1]), off = parseFloat(m[2]) || 0, w = e[2] - e[0], h = e[3] - e[1];
  if (dir === 'below') out.push([e[0], e[3] + off, e[2], e[3] + off + h]);
  else if (dir === 'above') out.push([e[0], e[1] - off - h, e[2], e[1] - off]);
  else if (dir === 'right') out.push([e[2] + off, e[1], e[2] + off + w, e[3]]);
  else if (dir === 'left') out.push([e[0] - off - w, e[1], e[0] - off, e[3]]);
};
const zExtent3D = el => {
  const tf = getComputedStyle(el).transform;
  if (!tf || tf === 'none') return [0, 0];
  const em = $.metrics(el);
  const bw = em[0] + em[3] + (parseFloat($.style(el, 'border-right-width')) || 0);
  const bh = em[1] + em[2] + (parseFloat($.style(el, 'border-bottom-width')) || 0);
  const [ox, oy, oz] = parseOrigin(el, bw, bh);
  const T = new DOMMatrix().translate(ox, oy, oz).multiply(parseTransformMatrix(tf)).translate(-ox, -oy, -oz);
  const m = matToArr(T);
  let minZ = Infinity, maxZ = -Infinity;
  for (const [x, y] of [[0, 0], [bw, 0], [bw, bh], [0, bh]]) {
    const v = mulVec4(m, x, y, 0, 1);
    const z = Math.abs(v[3]) > 1e-6 ? v[2] / v[3] : v[2];
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  return [minZ, maxZ];
};
const occluderRectsFor = (target, boxOnly = false) => {
  const up = [];
  for (let p = target; p; p = holderOf(p)) up.push(p);
  const [l, t, r, b] = edgesOf(target), chain = new Set(up), mine = layersOf(target);
  const par3d = holderOf(target) && getComputedStyle(holderOf(target)).transformStyle === 'preserve-3d';
  const myZ = par3d ? zExtent3D(target) : [0, 0];
  const hits = [];
  for (const n of $.query(target.ownerDocument, '*', true)) {
    if (chain.has(n) || target.contains(n) || $.style(n, 'visibility') !== 'visible') continue;
    const isSvgEl = $.ns(n) === 1;
    const hasR = $.rects(n).length > 0 || isSvgEl;
    if (!hasR) continue;
    let e = edgesOf(n);
    if (e[2] <= e[0] || e[3] <= e[1]) {
      if (isSvgEl && lc($.name(n)) === 'foreignobject' && n.ownerSVGElement) {
        const sr = edgesOf(n.ownerSVGElement);
        const fx = parseFloat($.attr(n, 'x')) || 0, fy = parseFloat($.attr(n, 'y')) || 0;
        const fw = parseFloat($.attr(n, 'width')) || 0, fh = parseFloat($.attr(n, 'height')) || 0;
        if (fw > 0 && fh > 0) e = [sr[0] + fx, sr[1] + fy, sr[0] + fx + fw, sr[1] + fy + fh];
        else continue;
      } else if (!$.rects(n).length) continue;
    }
    const rects = [e];
    const bs = getComputedStyle(n).boxShadow;
    if (bs && bs !== 'none') shadowRects(bs, e, rects);
    const ts = getComputedStyle(n).textShadow;
    if (ts && ts !== 'none') shadowRects(ts, e, rects);
    filterInflatedRects(n, e, rects);
    reflectRects(n, e, rects);
    const overlapping = rects.filter(q => q[0] < r && q[2] > l && q[1] < b && q[3] > t && q[2] > q[0] && q[3] > q[1]);
    if (!overlapping.length) continue;
    let faint = false;
    for (let p = n; p && !faint; p = holderOf(p)) faint = +$.style(p, 'opacity') === 0;
    if (faint) continue;
    let over = overlies(layersOf(n), mine);
    if (par3d && holderOf(n) === holderOf(target)) {
      const [nMinZ, nMaxZ] = zExtent3D(n);
      if (nMaxZ > myZ[0] + 1e-3) over = true;
      else if (nMaxZ < myZ[0] - 1e-3) over = false;
    }
    if (over) {
      if (!boxOnly) return [overlapping[0]];
      hits.push(...overlapping);
    }
  }
  return hits;
};

let parentSight = null, sightDemand = false;
const syncSightDemand = () => {
  const want = sightWatchers.size > 0 || !!(K.hasSightFrames && K.hasSightFrames());
  if (want === sightDemand) return;
  sightDemand = want;
  if (K.isSubframe) $.post('watchSight', JSON.stringify({ on: want }));
};
K.syncSightDemand = syncSightDemand;
const PARENT_SIGHT = $.symbol('parentSight');
hide(G, PARENT_SIGHT, () => parentSight);
// Do not publish an intermediate frame's viewport as the top-level
// viewport while the first projection is travelling down the frame tree.
K.awaitingParentSight = () => K.isSubframe && !parentSight && !G.frameElement;
K.setFrameSight = data => {
  parentSight = data;
  if (sightWatchers.size || (K.hasSightFrames && K.hasSightFrames())) K.frameSoon();
};
K.frameSightFor = el => {
  const doc = el.ownerDocument, of = doc.compatMode === 'BackCompat' && doc.body || doc.documentElement;
  const page = [0, 0, of.clientWidth, of.clientHeight];
  if (!$.connected(el) || !$.rects(el).length) return { m: null, v: null, topBounds: parentSight ? parentSight.topBounds : page, v2Effect: true, occluders: [], scrollClips: [] };
  let vl = page[0], vt = page[1], vr = page[2], vb = page[3], on = true;
  const scrollClips = [];
  const clipV = e => { vl = Math.max(vl, e[0]); vt = Math.max(vt, e[1]); vr = Math.min(vr, e[2]); vb = Math.min(vb, e[3]); if (vr < vl || vb < vt) on = false; };
  let mode = $.style(el, 'position');
  for (let p = holderOf(el); p; p = holderOf(p)) {
    const holder = mode === 'fixed' ? holdsFixed(p) : mode === 'absolute' ? holdsAbsolute(p) : true;
    const disp = $.style(p, 'display');
    const flow = $.style(p, 'overflow-x'), boxed = (($.ns(p) === 1 && $.name(p) === 'svg') || !/^(?:inline|contents|none|table|inline-table)$/.test(disp)) && p !== doc.documentElement && !(p === doc.body && $.style(doc.documentElement, 'overflow-x') === 'visible');
    const clips = boxed && (flow !== 'visible' || /paint|strict|content/.test($.style(p, 'contain'))), scrolls = clips && /auto|scroll|hidden/.test(flow);
    const edges = edgesOf(p);
    const cut = clipPathBox(p, edges);
    if (cut) clipV(cut);
    if (!holder) continue;
    if (clips) {
      const ins = insideOf(p, edges);
      clipV(ins);
      if (scrolls) scrollClips.push(ins);
    }
    mode = $.style(p, 'position');
  }
  const localM = iframeContentMatrix(el);
  let m = localM;
  let v = on ? [vl, vt, vr, vb] : null;
  let hardV = null;
  let topBounds = page;
  let v2Effect = !effectsClean(el);
  let occluders = occluderRectsFor(el, true);
  let outScrolls = [...scrollClips, page];
  if (parentSight) {
    topBounds = parentSight.topBounds;
    v2Effect = v2Effect || !!parentSight.v2Effect;
    if (!parentSight.m) {
      m = null; v = null; hardV = false; outScrolls = [];
    } else {
      m = matMulArr(parentSight.m, localM);
      if (!parentSight.v || !v) {
        v = null;
      } else {
        const projV = projectQuad(parentSight.m, v);
        if (!projV) { v = null; }
        else {
          const pv = parentSight.v, b2 = projV.box;
          const nl = Math.max(b2[0], pv[0]), nt = Math.max(b2[1], pv[1]), nr = Math.min(b2[2], pv[2]), nb = Math.min(b2[3], pv[3]);
          v = nr >= nl && nb >= nt ? [nl, nt, nr, nb] : null;
        }
      }
      const mappedOcc = [];
      for (const o of occluders) { const pr = projectQuad(parentSight.m, o); if (pr) mappedOcc.push(pr.box); }
      occluders = mappedOcc.concat(parentSight.occluders || []);
      const mappedScrolls = [];
      for (const sc of [...scrollClips, page]) { const pr = projectQuad(parentSight.m, sc); if (pr) mappedScrolls.push(pr.box); }
      if (parentSight.sameOrigin) {
        mappedScrolls.push(...(parentSight.scrollClips || []));
        hardV = parentSight.hardV ?? null;
      } else {
        hardV = parentSight.v || false;
      }
      outScrolls = mappedScrolls;
    }
  }
  return { m, v, hardV, topBounds, v2Effect, occluders, scrollClips: outScrolls };
};

const docInfoOf = (doc, docCache) => {
  let d = docCache && docCache.get(doc);
  if (d) return d;
  const view = viewAbout(doc);
  const docEl = doc.documentElement, docBody = doc.body;
  const of = doc.compatMode === 'BackCompat' && docBody || docEl;
  d = {
    view, docEl, docBody, of, docOv: -1, page: null,
    frame: view ? view.frameElement : null,
    isTop: view ? view === view.top : false,
  };
  if (docCache) docCache.set(doc, d);
  return d;
};

const sightOf = (w, target, ancCache, docCache, targetDoc, targetDi, root, rootIsElement, rootDoc) => {
  let doc = targetDoc || docOf(target);
  const isSvg = $.ns(target) === 1;
  if (!$.connected(target) || target === root || (rootDoc && doc !== rootDoc)) return NOWHERE;
  if ($.skips() && $.locked(target, true)) return NOWHERE;
  let rect;
  if (isSvg) {
    const sr = $.rect(target, true);
    if (sr[2] === 0 && sr[3] === 0 && $.name(target) !== 'g' && !$.rects(target).length) return NOWHERE;
    rect = [sr[0], sr[1], sr[0] + sr[2], sr[1] + sr[3]];
  } else {
    const sr = $.rect(target);
    if (sr[2] === 0 && sr[3] === 0 && !$.rects(target).length) return NOWHERE;
    rect = [sr[0], sr[1], sr[0] + sr[2], sr[1] + sr[3]];
  }
  let l = rect[0], t = rect[1], r = rect[2], b = rect[3], on = true, dx = 0, dy = 0, n = target, bounds = null;
  let nm = $.style(target, 1);
  if (nm < 0 || (nm & 64)) {
    const selfCut = clipPathBox(target, rect);
    if (selfCut) { if (selfCut[0] > l) l = selfCut[0]; if (selfCut[1] > t) t = selfCut[1]; if (selfCut[2] < r) r = selfCut[2]; if (selfCut[3] < b) b = selfCut[3]; if (r < l || b < t) on = false; }
  }
  let di = targetDi || docInfoOf(doc, docCache);
  let docEl = di.docEl, docBody = di.docBody, docOv = di.docOv;
  for (;;) {
    let mode;
    if (nm >= 0) mode = nm & 3;
    else { const ps = $.style(n, 'position'); mode = ps === 'fixed' ? 3 : ps === 'absolute' ? 2 : ps === 'static' ? 0 : 1; }
    for (let p = holderOf(n); p && !bounds; p = holderOf(p)) {
      let info = ancCache && ancCache.get(p);
      if (!info) {
        const pm = $.style(p, 1);
        if (pm >= 0) {
          const pos = pm & 3;
          const nonBox = (pm & 4) !== 0;
          const isDocBody = p === docBody;
          if (isDocBody && docOv < 0) {
            const dm = docEl ? $.style(docEl, 1) : -1;
            docOv = dm >= 0 ? ((dm & 8) ? 1 : 0) : (docEl && $.style(docEl, 'overflow-x') === 'visible' ? 0 : 1);
            di.docOv = docOv;
          }
          const boxed = (($.ns(p) === 1 && $.name(p) === 'svg') || !nonBox) && p !== docEl && !(isDocBody && docOv === 0);
          const clips = boxed && ((pm & 8) !== 0 || (pm & 32) !== 0);
          const scrolls = clips && (pm & 16) !== 0;
          const hasCp = (pm & 64) !== 0;
          info = { pos, clips, scrolls, hasCp, fixed: (pm & 128) !== 0, edges: null, inside: null, cut: undefined };
        } else {
          const ps = $.style(p, 'position');
          const pos = ps === 'fixed' ? 3 : ps === 'absolute' ? 2 : ps === 'static' ? 0 : 1;
          const disp = $.style(p, 'display');
          const flow = $.style(p, 'overflow-x');
          const nonBox = disp === 'inline' || disp === 'contents' || disp === 'none' || disp === 'table' || disp === 'inline-table';
          const isDocBody = p === docBody;
          if (isDocBody && docOv < 0) { docOv = docEl && $.style(docEl, 'overflow-x') === 'visible' ? 0 : 1; di.docOv = docOv; }
          const boxed = (($.ns(p) === 1 && $.name(p) === 'svg') || !nonBox) && p !== docEl && !(isDocBody && docOv === 0);
          const clips = boxed && (flow !== 'visible' || hasContain($.style(p, 'contain'), false));
          const scrolls = clips && (flow === 'auto' || flow === 'scroll' || flow === 'hidden');
          const cp = $.style(p, 'clip-path') || ($.ns(p) === 1 ? $.attr(p, 'clip-path') : '') || '';
          const hasCp = !!cp && cp !== 'none';
          info = { pos, clips, scrolls, hasCp, fixed: null, edges: null, inside: null, cut: undefined };
        }
        if (ancCache) ancCache.set(p, info);
      }
      let holder = true;
      if (mode === 3) {
        if (info.fixed === null) info.fixed = holdsFixed(p);
        holder = info.fixed;
      } else if (mode === 2) {
        if (info.pos !== 0) holder = true;
        else { if (info.fixed === null) info.fixed = holdsFixed(p); holder = info.fixed; }
      }
      const needEdges = p === root || info.clips || info.hasCp;
      if (needEdges && info.edges === null) info.edges = edgesOf(p);
      if (p === root) {
        if (!holder) return NOWHERE;
        const rootBox = info.clips ? (info.inside || (info.inside = insideOf(p, info.edges))) : info.edges;
        bounds = widened(rootBox, w.rootMargin);
        const ce = info.scrolls ? widened(bounds, w.scrollMargin) : bounds;
        if (ce[0] > l) l = ce[0]; if (ce[1] > t) t = ce[1]; if (ce[2] < r) r = ce[2]; if (ce[3] < b) b = ce[3]; if (r < l || b < t) on = false;
        break;
      }
      if (info.hasCp) {
        if (info.cut === undefined) info.cut = clipPathBox(p, info.edges);
        if (info.cut) {
          const ce = info.scrolls ? widened(info.cut, w.scrollMargin) : info.cut;
          if (ce[0] > l) l = ce[0]; if (ce[1] > t) t = ce[1]; if (ce[2] < r) r = ce[2]; if (ce[3] < b) b = ce[3]; if (r < l || b < t) on = false;
        }
      }
      if (!holder) continue;
      if (info.clips) {
        const ins = info.inside || (info.inside = insideOf(p, info.edges));
        const ce = info.scrolls ? widened(ins, w.scrollMargin) : ins;
        if (ce[0] > l) l = ce[0]; if (ce[1] > t) t = ce[1]; if (ce[2] < r) r = ce[2]; if (ce[3] < b) b = ce[3]; if (r < l || b < t) on = false;
      }
      mode = info.pos;
    }
    if (bounds) break;
    if (rootIsElement) return NOWHERE;
    const view = di.view;
    let page = di.page;
    if (!page) {
      const of = di.of;
      page = [0, 0, of.clientWidth, of.clientHeight];
      if (docCache) di.page = page;
    }
    const frame = root ? null : di.frame;
    if (!frame) {
      const ps = view === G ? parentSight : view?.[PARENT_SIGHT]?.();
      if (!root && ps) {
        // Remote (cross-origin or separate-process) iframe: project through ps.m!
        const useMargin = ps.sameOrigin;
        const ce = useMargin ? widened(page, w.scrollMargin) : page;
        if (ce[0] > l) l = ce[0]; if (ce[1] > t) t = ce[1]; if (ce[2] < r) r = ce[2]; if (ce[3] < b) b = ce[3]; if (r < l || b < t) on = false;
        if (ps.topSameOrigin) bounds = widened(ps.topBounds, w.rootMargin);
        if (!on || !ps.m || (!ps.v && !(useMargin && ps.scrollClips?.length))) {
          on = false;
        } else {
          const proj = projectQuad(ps.m, [l, t, r, b]);
          if (!proj) {
            on = false;
          } else {
            let clipV = ps.v;
            if (useMargin && ps.scrollClips?.length) {
              if (ps.hardV === false) {
                clipV = null;
              } else {
                let sl = -1e9, st = -1e9, sr = 1e9, sb = 1e9;
                if (ps.hardV) {
                  [sl, st, sr, sb] = ps.hardV;
                }
                for (const sc of ps.scrollClips) {
                  const ws = widened(sc, w.scrollMargin);
                  sl = Math.max(sl, ws[0]); st = Math.max(st, ws[1]); sr = Math.min(sr, ws[2]); sb = Math.min(sb, ws[3]);
                }
                if (ps.topSameOrigin) {
                  const tb = widened(widened(ps.topBounds, w.scrollMargin), w.rootMargin);
                  sl = Math.max(sl, tb[0]); st = Math.max(st, tb[1]); sr = Math.min(sr, tb[2]); sb = Math.min(sb, tb[3]);
                }
                clipV = [sl, st, sr, sb];
              }
            } else if (ps.topSameOrigin && clipV) {
              const tb = widened(ps.topBounds, w.rootMargin);
              clipV = [Math.max(clipV[0], tb[0]), Math.max(clipV[1], tb[1]), Math.min(clipV[2], tb[2]), Math.min(clipV[3], tb[3])];
            }
            if (!clipV || clipV[2] < clipV[0] || clipV[3] < clipV[1]) {
              on = false;
            } else if (isPureTranslation(ps.m)) {
              const tx = ps.m[12], ty = ps.m[13];
              l = Math.max(l, clipV[0] - tx); t = Math.max(t, clipV[1] - ty);
              r = Math.min(r, clipV[2] - tx); b = Math.min(b, clipV[3] - ty);
              if (r < l || b < t) on = false;
            } else {
              const clippedPoly = clipPolyRect(proj.poly, clipV);
              if (!clippedPoly.length) {
                on = false;
              } else {
                const back = invProject2D(ps.m, clippedPoly);
                if (back) { l = Math.max(l, back[0]); t = Math.max(t, back[1]); r = Math.min(r, back[2]); b = Math.min(b, back[3]); if (r < l || b < t) on = false; }
                else on = false;
              }
            }
          }
        }
        break;
      }
      if (root || di.isTop) {
        bounds = widened(page, w.rootMargin);
        const ce = widened(bounds, w.scrollMargin);
        if (ce[0] > l) l = ce[0]; if (ce[1] > t) t = ce[1]; if (ce[2] < r) r = ce[2]; if (ce[3] < b) b = ce[3]; if (r < l || b < t) on = false;
      } else {
        if (page[0] > l) l = page[0]; if (page[1] > t) t = page[1]; if (page[2] < r) r = page[2]; if (page[3] < b) b = page[3]; if (r < l || b < t) on = false;
      }
      break;
    }
    {
      const ce = widened(page, w.scrollMargin);
      if (ce[0] > l) l = ce[0]; if (ce[1] > t) t = ce[1]; if (ce[2] < r) r = ce[2]; if (ce[3] < b) b = ce[3]; if (r < l || b < t) on = false;
    }
    // Clip a covered or offset SVG to the parent's content box while
    // the intersection is still expressed in the child's coordinates.
    const fit = fittedFrame(frame);
    if (fit) {
      const fl = -fit[0], ft = -fit[1], fr = fit[2] - fit[0], fb = fit[3] - fit[1];
      if (fl > l) l = fl; if (ft > t) t = ft; if (fr < r) r = fr; if (fb < b) b = fb; if (r < l || b < t) on = false;
    }
    const fm = iframeContentMatrix(frame, fit);
    if (!isPureTranslation(fm)) {
      const pView = viewAbout(docOf(frame));
      const ps = { ...K.frameSightFor(frame), sameOrigin: true, topSameOrigin: pView === pView?.top };
      if (ps.topSameOrigin) bounds = widened(ps.topBounds, w.rootMargin);
      if (!on || !ps.m || (!ps.v && !ps.scrollClips?.length)) {
        on = false;
      } else {
        const proj = projectQuad(ps.m, [l, t, r, b]);
        if (!proj) {
          on = false;
        } else {
          let clipV = ps.v;
          if (ps.scrollClips?.length) {
            if (ps.hardV === false) clipV = null;
            else {
              let sl = -1e9, st = -1e9, sr = 1e9, sb = 1e9;
              if (ps.hardV) [sl, st, sr, sb] = ps.hardV;
              for (const sc of ps.scrollClips) {
                const ws = widened(sc, w.scrollMargin);
                sl = Math.max(sl, ws[0]); st = Math.max(st, ws[1]); sr = Math.min(sr, ws[2]); sb = Math.min(sb, ws[3]);
              }
              if (ps.topSameOrigin) {
                const tb = widened(widened(ps.topBounds, w.scrollMargin), w.rootMargin);
                sl = Math.max(sl, tb[0]); st = Math.max(st, tb[1]); sr = Math.min(sr, tb[2]); sb = Math.min(sb, tb[3]);
              }
              clipV = [sl, st, sr, sb];
            }
          }
          if (!clipV || clipV[2] < clipV[0] || clipV[3] < clipV[1]) {
            on = false;
          } else {
            const clippedPoly = clipPolyRect(proj.poly, clipV);
            if (!clippedPoly.length) {
              on = false;
            } else {
              const back = invProject2D(ps.m, clippedPoly);
              if (back) { l = Math.max(l, back[0]); t = Math.max(t, back[1]); r = Math.min(r, back[2]); b = Math.min(b, back[3]); if (r < l || b < t) on = false; }
              else on = false;
            }
          }
        }
      }
      break;
    } else {
      const x = fm[12], y = fm[13];
      l += x; r += x; t += y; b += y; dx += x; dy += y;
    }
    n = frame; doc = docOf(frame);
    di = docInfoOf(doc, docCache);
    docEl = di.docEl; docBody = di.docBody; docOv = di.docOv; nm = $.style(n, 1);
  }
  const area = (rect[2] - rect[0]) * (rect[3] - rect[1]);
  return { rect, part: on ? [l - dx, t - dy, r - dx, b - dy] : [0, 0, 0, 0], root: bounds, on, ratio: on ? (area > 0 ? Math.min(1, ((r - l) * (b - t)) / area) : 1) : 0 };
};
// Is it all to be seen, with nothing over it and as it was drawn?
const plainShift = t => t === 'none' || /^matrix\(([\d.e-]+), 0, 0, \1, /.test(t) && parseFloat(t.slice(7)) > 0 || /^matrix3d\(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, /.test(t);
const shownWhole = target => {
  if (!effectsClean(target)) return false;
  if (occluderRectsFor(target, false).length) return false;
  // Walk up same-origin frameElement chain for parent effects & occluders
  for (let view = viewAbout(target.ownerDocument), cur = target; view && view.frameElement;) {
    const f = view.frameElement;
    if (!effectsClean(f)) return false;
    const occs = occluderRectsFor(f, true);
    if (occs.length) {
      const fm = iframeContentMatrix(f);
      const pr = projectQuad(fm, edgesOf(cur));
      if (!pr) return false;
      const [pl, pt, pr2, pb] = pr.box;
      if (occs.some(q => q[0] < pr2 && q[2] > pl && q[1] < pb && q[3] > pt)) return false;
    }
    cur = f;
    view = viewAbout(f.ownerDocument);
  }
  if (parentSight) {
    if (parentSight.v2Effect) return false;
    if (parentSight.occluders?.length && parentSight.m) {
      const pr = projectQuad(parentSight.m, edgesOf(target));
      if (!pr) return false;
      const [pl, pt, pr2, pb] = pr.box;
      if (parentSight.occluders.some(q => q[0] < pr2 && q[2] > pl && q[1] < pb && q[3] > pt)) return false;
    }
  }
  return true;
};
// The places in the order of painting of an element and what it is in: of each
// its level, and its place in the document.
const layersOf = n => {
  const out = [];
  for (let p = n, kid = null; p; kid = p, p = holderOf(p)) {
    const pos = $.style(p, 'position'), z = $.style(p, 'z-index'), placed = pos !== 'static', upper = holderOf(p), item = upper && /flex|grid/.test($.style(upper, 'display'));
    const own = (placed || item) && z !== 'auto' || pos === 'fixed' || pos === 'sticky' || +$.style(p, 'opacity') < 1 || $.style(p, 'transform') !== 'none' || $.style(p, 'filter') !== 'none' || $.style(p, 'isolation') === 'isolate' || getComputedStyle(p).getPropertyValue('-webkit-box-reflect') !== 'none' || !upper;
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
let lastSightVer = -1, lastSightParent = undefined;
const lookAtSight = () => {
  K.motionCheck();
  const curVer = $.renderVersion(2);
  const unchanged = curVer === lastSightVer && parentSight === lastSightParent;
  const now = K.now();
  let told = false, wait = Infinity, ancCache = null, docCache = null;
  for (const o of sightWatchers) {
    const w = o[WATCH];
    const root = w.root, rootIsElement = root && $.kind(root) === 1;
    const rootDoc = root && (rootIsElement ? docOf(root) : root);
    const rootBad = rootIsElement && !$.connected(root);
    for (const [n, at] of w.on) {
      if (unchanged && at.step >= 0 && !w.visible && w.delay === 0) continue;
      if (!docCache) docCache = new Map();
      const doc = docOf(n);
      const di = docInfoOf(doc, docCache);
      const vw = di.view;
      if (!root && !vw) continue;
      if (!root && K.isSubframe && !parentSight && !di.frame) continue;
      if (w.delay > 0) {
        if (now - at.at < w.delay) { wait = Math.min(wait, w.delay - (now - at.at)); continue; }
        at.at = now;
        if (w.visible) wait = Math.min(wait, w.delay);
      }
      if (!ancCache) ancCache = new Map();
      const s = rootBad ? NOWHERE : sightOf(w, n, ancCache, docCache, doc, di, root, rootIsElement, rootDoc);
      let step = 0;
      if (s.on) {
        const marks = w.marks, ratio = s.ratio;
        for (let i = 0; i < marks.length; i++) if (ratio >= marks[i]) step++;
      }
      const seen = w.visible && step > 0 && shownWhole(n);
      if (step === at.step && seen === at.seen) continue;
      at.step = step; at.seen = seen;
      const box = e => e && new DOMRectReadOnly(e[0], e[1], e[2] - e[0], e[3] - e[1]), entry = Object.create(IntersectionObserverEntry.prototype);
      hide(entry, WATCH, { time: now, rootBounds: box(s.root), boundingClientRect: box(s.rect), intersectionRect: box(s.part), isIntersecting: step > 0, isVisible: seen, intersectionRatio: s.ratio, target: n });
      w.queue.push(entry);
      told = true;
    }
  }
  lastSightVer = $.renderVersion(2);
  lastSightParent = parentSight;
  if (wait < Infinity && !sightTimer) { sightTimer = true; setTimeout(() => { sightTimer = false; K.frame(); }, Math.ceil(wait)); }
  if (told) setTimeout(() => {
    for (const o of sightWatchers) { const w = o[WATCH], q = w.queue; if (!q.length) continue; w.queue = []; try { w.call.call(o, q, o); } catch (e) { (K.realms && $.callbackHook(w.call) || report)(e); } $.checkpoint(); }
  }, 0);
};
K.lookAtSight = () => { if (sightWatchers.size) lookAtSight(); K.syncFrameSights?.(); };
let sightTimer = false;
K.frame = () => {
  if (!G.document) return;
  // Geometry reads during callbacks are provisional until this frame.
  const deliverSizes = sizeWatchers.size && (inFrame || !K.rafOn);
  if (inFrame || deliverSizes || (!K.rafOn && $.skips())) {
    const skips = $.commitFrameLayout(inFrame);
    if (skips) queueTask(() => {
      const heard = hearing('contentvisibilityautostatechange');
      for (let i = 0; i < skips.length; i += 2) {
        if (!$.connected(skips[i]) || !heard(skips[i])) continue;
        fire(skips[i], new SkipEvent('contentvisibilityautostatechange', { bubbles: true, skipped: skips[i + 1] }));
        heard.reset();
      }
    });
    if (selectionBoxVersion !== null && selectionBoxVersion !== $.version()) updateSelectionBoxes(true);
  }
  // Resize observations come after outstanding animation callbacks. A
  // skipped target waits for the next frame, even if an error handler
  // changes layout again.
  if (deliverSizes) tellSizes();
  if (sightWatchers.size) lookAtSight();
  K.syncFrameSights?.();
  if (permissionControls.size) K.checkPermissionControls();
  K.tellSnaps?.();
  K.updateParts();
  if (K.lastMouse) K.rehit();
  if (K.anchoring) {
    const updates = $.scrollUpdates();
    if (!updates) K.anchoring = false;
    else if (updates !== true) for (const n of updates) scrollNotice(n);
  }
  K.fixFocus();
};
if (K._prejit) K._prejit.push(holderOf, widened, hasContain, docInfoOf, sightOf);
