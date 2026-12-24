// -------------------------------------------------------------- scrolling
// Coordinates in a client-side image map are relative to the image's
// content box. A shared map can be rendered by more than one image.
const mappedArea = (img, ref, x, y) => {
  if (!ref || ref[0] !== '#' || ref.length < 2) return;
  const name = ref.slice(1);
  const map = $.query($.root(img), 'map', true).find(n => $.attr(n,'name') === name || $.attr(n,'id') === name);
  if (!map) return;
  const point = $.framePoints(img, [x,y], true);
  if (!point) return;
  const [u,v] = point;
  for (const area of $.query(map, 'area', true)) {
    const shape = lc($.attr(area,'shape') || 'rect');
    if (shape === 'default') return area;
    const c = ($.attr(area,'coords') || '').trim().split(/[,\s]+/).map(Number);
    if (!c.every(Number.isFinite)) continue;
    if (shape === 'circle' || shape === 'circ') {
      if (c.length >= 3 && c[2] > 0 && (u-c[0])**2 + (v-c[1])**2 <= c[2]**2) return area;
    } else if (shape === 'poly' || shape === 'polygon') {
      let inside = false;
      for (let i=0, j=c.length-(c.length%2)-2; i+1<c.length; j=i,i+=2) {
        if ((c[i+1]>v) !== (c[j+1]>v) && u < (c[j]-c[i])*(v-c[i+1])/(c[j+1]-c[i+1])+c[i]) inside = !inside;
      }
      if (inside) return area;
    } else if (c.length >= 4 && u >= Math.min(c[0],c[2]) && u <= Math.max(c[0],c[2]) &&
               v >= Math.min(c[1],c[3]) && v <= Math.max(c[1],c[3])) return area;
  }
};
K.hitTest = (x, y, pseudo = false) => {
  const size = $.viewport(true);
  if (x < 0 || y < 0 || x >= size[0] || y >= size[1]) return null;
  const hit = $.hit(+x,+y,pseudo);
  if (hit && !Array.isArray(hit) && $.name(hit) === 'img') return mappedArea(hit,$.attr(hit,'usemap'),x,y) || hit;
  return hit;
};
const scrollPending = new Set();
// One outstanding motion per scrolling box. The root element and window
// share a viewport, including when a later scroll interrupts the first.
const scrollMotions = new Map();
const applyScroll = (t,x,y,gesture) => {
  if (!$.scrollTo(t,x,y)) return false;
  if (t === document) K.navigationScroll?.();
  if (gesture) gesture.scrolled.add(t);
  scrollNotice(t);
  K.anchoring = true;
  return true;
};
const finishScroll = (t,interrupted) => {
  const job = scrollMotions.get(t);
  if (!job) return;
  scrollMotions.delete(t);
  job.resolve({interrupted});
};
K.cancelScrolls = () => {
  for (const t of scrollMotions.keys()) finishScroll(t,true);
};
let scrollCurve;
K.advanceScrolls = time => {
  if (!scrollMotions.size) return;
  scrollCurve ||= bezier(0.4,0,0,1);
  for (const [t,job] of scrollMotions) {
    if (t !== document && (!$.connected(t) || docOf(t) !== document)) {
      finishScroll(t,true);
      continue;
    }
    const progress = (time - (job.start ??= time)) / job.duration;
    if (progress <= 0) continue;
    const k = scrollCurve(progress);
    const x = progress >= 1 ? job.x : Math.round(job.left + job.dx * k);
    const y = progress >= 1 ? job.y : Math.round(job.top + job.dy * k);
    const moved = applyScroll(t,x,y);
    if (progress >= 1 || (x === job.x && y === job.y)) {
      finishScroll(t,false);
      // Rounding can put the last change a frame before the deadline.
      if (!moved && job.moved && !scrollPending.has(t)) fireSimple(t,'scrollend',t === document);
    } else if (moved) job.moved = true;
  }
  if (scrollMotions.size) scheduleFrame();
};
K.scroll = (n, x, y, gesture, behavior = 'instant') => {
  const isDoc = $.kind(n) === 9 || n === document.scrollingElement;
  const t = isDoc ? document : n;
  const el = isDoc ? document.documentElement : n;
  const active = scrollMotions.get(t);
  x = +x || 0;
  y = +y || 0;
  if (!gesture && el && $.connected(el)) {
    const css = getComputedStyle(el);
    [x,y] = snapPosition(el,isDoc,x,y,css);
    if (behavior === 'smooth' || (behavior === 'auto' && css.scrollBehavior === 'smooth')) {
      // Resolve snapping and clamp the destination once. Snapping each
      // intermediate offset would jump between snap points.
      const m = $.metrics(el,'scrollport');
      const left = m[7], top = m[6];
      const minX = m[10] || 0, minY = m[11] || 0;
      x = Math.max(minX,Math.min(x,minX + m[4]-m[0]));
      y = Math.max(minY,Math.min(y,minY + m[5]-m[1]));
      const dx = x-left, dy = y-top;
      const distance = Math.max(Math.abs(dx),Math.abs(dy));
      if (active) finishScroll(t,true);
      if (!distance) return;
      // Repeating the destination replaces the promise but keeps the
      // animation clock running, even if requests arrive every frame.
      // Measured at 60 Hz, a 1000px move takes about 32 frames.
      const job = active && active.x === x && active.y === y ? active :
        {left,top,x,y,dx,dy,duration:Math.min(1500,Math.sqrt(distance)*1000/60)};
      job.promise = new Promise(resolve => { job.resolve = resolve; });
      scrollMotions.set(t,job);
      scheduleFrame();
      return job;
    }
  }
  if (active) finishScroll(t,true);
  applyScroll(t,x,y,gesture);
};
// Explicit scrolling and anchor adjustments share a single pending event.
const scrollNotice = ev => {
  K.scrollTimelineChanged?.();
  if (ev === document) scrollDirty = true;
  if (scrollPending.has(ev)) return;
  scrollPending.add(ev);
  setTimeout(() => {
    scrollPending.delete(ev);
    const isDoc = ev === document;
    fireSimple(ev,'scroll',isDoc);
    // A scroll listener can move the same box again. That movement
    // has its own pending scroll event and must finish before scrollend.
    if (!scrollPending.has(ev) && !scrollMotions.has(ev) && !K.touching?.scrolled.has(ev))
      fireSimple(ev,'scrollend',isDoc);
    K.frame();
  },0);
};
const alignTo = (mode, lo, hi, vlo, vhi) => {
  const size = hi - lo, view = vhi - vlo;
  if (mode === 'start') return lo - vlo;
  if (mode === 'end') return hi - vhi;
  if (mode === 'center') return lo + size / 2 - (vlo + view / 2);
  if (lo >= vlo && hi <= vhi) return 0;
  if (lo < vlo && hi > vhi) return 0;
  return (lo < vlo) === (size <= view) ? lo - vlo : hi - vhi;
};
// Scroll-padding percentages resolve against the scrollport, not the content.
const usedScrollPadding = (style, side, size) => {
  const v = style.getPropertyValue('scroll-padding-' + side);
  const c = /^calc\((-?[\d.]+)% ([-+]) ([\d.]+)px\)$/.exec(v);
  if (c) return Math.max(0, +c[1] * size / 100 + (c[2] === '-' ? -c[3] : +c[3]));
  return Math.max(0, (parseFloat(v) || 0) * (v.endsWith('%') ? size / 100 : 1));
};
// Layout changes keep the previously snapped box on each mandatory axis.
// Reuse it only if it is still eligible in the current snap search.
const snapTargets = new WeakMap();
// Resolve physical snap positions in the scrollport's coordinate space.
// Nested scrollers own their descendants. Oversized snap areas allow free
// movement while the entire snapport remains inside the area.
const snapPosition = (el, root, x, y, css, resnap = false) => {
  const [axis,strictness] = (css.scrollSnapType || 'none').split(' ');
  if (strictness !== 'mandatory') snapTargets.delete(el);
  if (!axis || axis === 'none') return [x,y];
  const m = $.metrics(el, 'scrollport'), bounds = root ? [m[3],m[2]] : $.rect(el);
  const size = [m[0],m[1]];
  const current = root ? [G.scrollX,G.scrollY] : [m[7],m[6]];
  const vertical = css.writingMode.startsWith('vertical');
  const requested = [x,y], result = [x,y], best = [Infinity,Infinity];
  const previous = resnap && snapTargets.get(el), targets = [];
  const start = ['left','top'], end = ['right','bottom'];
  const lo = start.map((s,i) => usedScrollPadding(css,s,size[i]));
  const hi = end.map((s,i) => size[i]-usedScrollPadding(css,s,size[i]));
  const stack = $.kids(el,false).reverse();
  while (stack.length) {
    const child = stack.pop();
    if ($.kind(child) !== 1) continue;
    const style = getComputedStyle(child);
    if (style.display === 'none') continue;
    if (!/auto|scroll|hidden/.test(style.overflowX + style.overflowY))
      for (const n of $.kids(child,false).reverse()) stack.push(n);
    const align = (style.scrollSnapAlign || 'none').split(' ');
    if (align[0] === 'none' && align.length === 1 || !$.rects(child).length) continue;
    const rect = $.rect(child);
    for (let i=0; i<2; ++i) {
      const block = vertical ? !i : !!i;
      if (axis !== 'both' && axis !== (i ? 'y' : 'x') && axis !== (block ? 'block' : 'inline')) continue;
      const mode = align[block ? 0 : 1] || align[0];
      if (!mode || mode === 'none') continue;
      const offset = current[i]+rect[i]-bounds[i]-(root ? 0 : m[3-i]);
      const a = offset-(parseFloat(style.getPropertyValue('scroll-margin-'+start[i])) || 0)-lo[i];
      const b = offset+rect[i+2]+(parseFloat(style.getPropertyValue('scroll-margin-'+end[i])) || 0)-hi[i];
      const reverse = block ? css.writingMode === 'vertical-rl' : css.direction === 'rtl';
      const target = b > a ? Math.min(b,Math.max(a,requested[i])) :
        mode === 'center' ? (a+b)/2 : (mode === 'end') !== reverse ? b : a;
      const distance = previous && previous[i] === child ? -1 : Math.abs(target-requested[i]);
      if (distance < best[i] && (strictness === 'mandatory' || distance <= size[i]/3)) {
        best[i] = distance;
        targets[i] = child;
        result[i] = Math.round(target);
      }
    }
  }
  if (strictness === 'mandatory') {
    snapTargets.set(el,targets);
    K.hasSnap = true;
  }
  return result;
};
let snapCheckedVersion = -1;
K.snapCheck = () => {
  if (!G.document || !document.documentElement) return;
  const v = $.renderVersion();
  if (v === snapCheckedVersion) return;
  snapCheckedVersion = v;
  const hadSnap = K.hasSnap;
  if (!hadSnap && !$.hasScrollSnap()) return;
  K.hasSnap = false;
  const walk = root => {
    const all = [root, ...$.query(root, '*', true)];
    for (const el of all) {
      const isRoot = el === document.documentElement;
      if (!$.rects(el).length || (!isRoot && !/auto|scroll|hidden/.test($.style(el, 'overflow-y') + $.style(el, 'overflow-x')))) {
        if (hadSnap) snapTargets.delete(el);
        continue;
      }
      const t = isRoot ? document : el;
      const css = getComputedStyle(el);
      if (!css.scrollSnapType?.includes('mandatory')) {
        if (hadSnap) snapTargets.delete(el);
        continue;
      }
      K.hasSnap = true;
      if (scrollMotions.has(t) || K.touching?.scrolled.has(t)) continue;
      const m = $.metrics(el, 'scrollport');
      const cx = isRoot ? G.scrollX : m[7], cy = isRoot ? G.scrollY : m[6];
      const [sx, sy] = snapPosition(el, isRoot, cx, cy, css, true);
      if (Math.abs(sx - cx) >= 1 || Math.abs(sy - cy) >= 1) applyScroll(t,sx,sy);
    }
  };
  walk(document.documentElement);
};
K.reveal = (n, o, area) => {
  if (o === false) o = { block: 'end' };
  o = typeof o === 'object' && o ? o : {};
  $.revealContents(n);
  // A real zero-size box can scroll into view; an element without a box cannot.
  if (!o.ifNeeded && (!$.connected(n) || !$.rects(n).length)) return;
  const block = o.block || (o.ifNeeded ? 'nearest' : 'start'), inline = o.inline || 'nearest';
  // The target's scroll margin expands its alignment bounds, not its layout.
  // Leave the engine's focus/scrollIntoViewIfNeeded visibility heuristic alone.
  const margin = side => o.ifNeeded ? 0 : parseFloat($.style(n, 'scroll-margin-' + side)) || 0;
  const mt = margin('top'), mr = margin('right'), mb = margin('bottom'), ml = margin('left');
  const behavior = o.behavior ?? (o.ifNeeded ? 'instant' : 'auto');
  let shiftX = 0, shiftY = 0;
  const pending = [];
  let p = area || n === document.scrollingElement ? n : $.parent(n);
  for (; p; p = $.kind(p) === 11 ? $.hostOf(p) : $.parent(p)) {
    const isRoot = p === document.documentElement;
    if ($.kind(p) !== 1) continue;
    if (!isRoot && !(area && p === n && isEditable(p)) && (p === document.body || !/auto|scroll|hidden/.test($.style(p, 'overflow-y') + $.style(p, 'overflow-x')))) continue;
    const m = $.metrics(p, 'scrollport'), r = area ? area() : $.rect(n), stuck = $.offset(n, isRoot ? null : p, true);
    if (!r) return;
    r[0] -= stuck[0] + shiftX; r[1] -= stuck[1] + shiftY;
    if (o.focus && !area && n.isContentEditable) {
      // Focusing an editor reveals the insertion line, even when the
      // editable block spans many viewports.
      const css = getComputedStyle(n);
      const h = parseFloat(css.lineHeight) || parseFloat(css.fontSize)*1.2;
      if (h > 0) r[3] = Math.min(r[3],h);
    }
    let vx, vy;
    if (isRoot) { vx = m[3]; vy = m[2]; } else { const b = $.rect(p); vx = b[0] + m[3]; vy = b[1] + m[2]; }
    const w = m[0], h = m[1];
    if (o.ifNeeded && r[0] >= vx && r[1] >= vy && r[0] + r[2] <= vx + w && r[1] + r[3] <= vy + h) {
      if (o.container === 'nearest') break;
      continue;
    }
    const css = o.ifNeeded && !area ? null : getComputedStyle(p);
    const pad = (side, size) => {
      if (!css) return 0;
      if ((side === 'top' || side === 'bottom') && stuck[3] !== 0) return 0;
      if ((side === 'left' || side === 'right') && stuck[2] !== 0) return 0;
      return usedScrollPadding(css, side, size);
    };
    const dx = alignTo(inline, r[0] - ml, r[0] + r[2] + mr, vx + pad('left', w), vx + w - pad('right', w));
    const center = o.focus && (r[1] >= vy+h || r[1]+r[3] <= vy);
    let dy = alignTo(center ? 'center' : block, r[1] - mt, r[1] + r[3] + mb, vy + pad('top', h), vy + h - pad('bottom', h));
    if (area) {
      const scale = G.devicePixelRatio || 1;
      dy = Math.round(dy * scale) / scale;
    }
    if (dx || dy) {
      const job = K.scroll(isRoot ? document : p,m[7]+dx,m[6]+dy,null,behavior);
      if (job) {
        // Outer scrollports must see the final inner position, even
        // though the inner box hasn't moved on screen yet.
        shiftX += job.x - m[7];
        shiftY += job.y - m[6];
        pending.push(job.promise);
      }
    }
    // Nearest stops at the first scrollport even if alignment is already satisfied.
    if (o.container === 'nearest') break;
  }
  if (K.svgObject && K.contentType === 'image/svg+xml' && K.frameParent && !K.left &&
      o.container !== 'nearest' && !o.ifNeeded) {
    const r = $.rect(n);
    const job = K.frameParent.revealChild(K.framePlace, r, {block, inline, behavior});
    if (job) pending.push(job);
  }
  if (pending.length === 1) return pending[0];
  if (pending.length) return new Promise(resolve => {
    let remaining = pending.length;
    for (const promise of pending) promise.then(result => {
      if (result.interrupted || !--remaining) resolve(result);
    });
  });
};
// Scroll the embedder to the selected part of a same-origin SVG. Project
// all four corners because the frame itself can be rotated or reflected.
K.revealChild = (place, [x,y,w,h], options) => {
  const el = K.elementAt(place);
  if (!el) return;
  return K.reveal(el, options, () => {
    const p = $.framePoints(el, [x,y, x+w,y, x+w,y+h, x,y+h], false);
    if (!p) return;
    const l = Math.min(p[0],p[2],p[4],p[6]), t = Math.min(p[1],p[3],p[5],p[7]);
    return [l,t,Math.max(p[0],p[2],p[4],p[6])-l,Math.max(p[1],p[3],p[5],p[7])-t];
  });
};

// ------------------------------------------------------------------ focus
const isFirstSummary = n => {
  if ($.ns(n) !== 0 || $.name(n) !== 'summary') return false;
  const p = $.parent(n);
  if (!p || $.kind(p) !== 1 || $.ns(p) !== 0 || $.name(p) !== 'details') return false;
  for (let c = $.first(p); c; c = $.next(c)) if ($.kind(c) === 1 && $.ns(c) === 0 && $.name(c) === 'summary') return c === n;
  return false;
};
// Whether n is in the content a details element does not show.
K.shutContent = n => {
  const p = $.parent(n);
  if (!p || $.kind(p) !== 1 || $.ns(p) !== 0 || $.name(p) !== 'details' || isFirstSummary(n)) return false;
  return $.style(p, 'content-visibility', '::details-content') === 'hidden' || $.style(p, 'display', '::details-content') === 'none';
};
K.defaultTabIndex = n => {
  const ns = $.ns(n), t = $.name(n);
  if (ns === 1 || ns === 2) return t === 'a' ? 0 : -1;
  if (ns !== 0) return -1;
  if (['a', 'area', 'button', 'frame', 'iframe', 'input', 'object', 'select', 'textarea'].includes(t) || isFirstSummary(n) || isPermissionTag(t)) return 0;
  return -1;
};
K.naturallyFocusable = n => {
  const ns = $.ns(n), t = $.name(n);
  if (ns === 1 || ns === 2) return t === 'a' && ($.attr(n, 'href') !== null || (ns === 1 && $.attr(n, 'xlink:href') !== null));
  if (ns !== 0) return false;
  if (t === 'input') return lc($.attr(n, 'type') || '') !== 'hidden';
  if (t === 'a' || t === 'area') return $.attr(n, 'href') !== null;
  if (t === 'summary') return isFirstSummary(n);
  return isPermissionTag(t) || ['button', 'select', 'textarea', 'iframe'].includes(t) || ($.attr(n, 'contenteditable') !== null && $.attr(n, 'contenteditable') !== 'false');
};
// Does it have a box, or, if its display is contents, does what it's in?
const focusShown = n => {
  // Image map areas use the box of their associated rendered image.
  if ($.name(n)==='area') {
    const map=$.closest(n,'map'), name=map && ($.attr(map,'name') || $.attr(map,'id'));
    return !!name && $.query(docOf(n),'img[usemap],object[usemap]',true).some(img =>
      $.attr(img,'usemap')==='#'+name && $.rects(img).length>0 && $.style(img,'visibility')==='visible');
  }
  // Nothing inside skipped contents can take the focus.
  for (let p = flatUp(n); p; p = flatUp(p)) if ($.kind(p) === 1 && $.style(p, 'content-visibility') === 'hidden') return false;
  while ($.style(n, 'display') === 'contents') { const p = $.parent(n); if (!p) return true; n = $.kind(p) === 11 ? $.hostOf(p) : p; if (!n || $.kind(n) !== 1) return true; } return $.rects(n).length > 0; };
const scrollFocusable = n => n !== document.documentElement && n !== document.body &&
  ((/auto|scroll/.test($.style(n, 'overflow-y')) && $.metrics(n)[5] > $.metrics(n)[1]) ||
   (/auto|scroll/.test($.style(n, 'overflow-x')) && $.metrics(n)[4] > $.metrics(n)[0]));
const focusable = (n, allowScroll = false) => $.kind(n) === 1 && $.connected(n) && !$.disabled(n) && !blocked(n) && (K.naturallyFocusable(n) || (isDialog(n) && opened(n)) || !Number.isNaN(parseInt($.attr(n, 'tabindex'))) || (allowScroll && scrollFocusable(n))) && focusShown(n) && $.style(n, 'visibility') === 'visible';
// HTML's focus fixup: what stops being focusable (disabled, hidden, not
// rendered) loses the focus at the next rendering update.
K.focusFixup = () => { const n = $.focus(); if (n && !focusable(n, true)) K.focus(null); };
const isSearch = n => $.ns(n) === 0 && $.name(n) === 'input' && n.type === 'search';
const isEditable = n => ($.name(n) === 'input' && TYPED.includes(n.type)) || $.name(n) === 'textarea';
const commitChange = n => { if (isEditable(n) && n[EDITED]) { syncControl(n, true); hide(n, EDITED, false); if (n.value !== n[FOCUSV]) { hide(n, FOCUSV, n.value); fireSimple(n, 'change', true); } } };
const EDITED = $.symbol('edited by the user');
const isRadio = n => $.name(n) === 'input' && n.type === 'radio';
// Autofocus is decided at a rendering opportunity, in insertion order.
// A later insertion of the same element moves it to the end of the queue.
let autofocusQueue, autofocusDone = false;
K.offerAutofocus = (element, owner = K) => {
  if (autofocusDone || !K.may('scripts') || !K.may('same-origin') || K.left) return;
  if (K.frameParent) { K.frameParent.offerAutofocus(element,owner); return; }
  if (!autofocusQueue) {
    autofocusQueue = new Map();
    G.requestAnimationFrame(() => {});
  }
  autofocusQueue.delete(element);
  autofocusQueue.set(element,owner);
};
K.tryAutofocus = element => {
  if (K.left || !$.connected(element) || docOf(element)!==document) return false;
  if (K.sheets) return null;
  if (K.fragmentTarget) return false;
  if ($.closest(element, 'dialog,[popover]')) return false;
  const target=delegates(element) ? focusDelegate(element,false) : element;
  if (!target || !focusable(target)) return false;
  K.focus(target);
  return true;
};
K.flushAutofocus = () => {
  if (!autofocusQueue) return;
  if ($.focus() || K.focusOwner.current !== K || K.fragmentTarget) autofocusDone=true;
  if (!autofocusDone) for (const [el,owner] of autofocusQueue) {
    const focused=owner.tryAutofocus(el);
    if (focused===null) { G.requestAnimationFrame(() => {}); return; }
    autofocusQueue.delete(el);
    if (focused) { autofocusDone=true; break; }
  }
  autofocusQueue=null;
};
const radioFocusHistory = new WeakMap();
let radioFocusSerial = 0;
K.focus = (n, o) => {
  let old = $.focus();
  if (n && delegates(n)) { if (old && flatHas(n, old)) return; n = blocked(n) ? null : focusDelegate(n, false); if (!n) return; }
  const switchWindow = (n || o?.mouse) && K.realms && K.focusOwner.current !== K;
  // Repeating focus on the active element needs no geometry read.
  if (n && old === n && !switchWindow && !K.frameKey(n)) return;
  if (n && !focusable(n, true)) return;
  if (n && old === n && K.frameKey(n)) { K.focusFrame(n); return; }
  if (switchWindow) {
    K.focusWindow();
    if (K.focusOwner.current !== K) return;
    old = $.focus();
  }
  if (old === n) return;
  if (K.navigationFocus) K.navigationFocus();
  // shown to have it, unless it was a mouse that gave it to what isn't typed in
  const seen = !!n && (o && o.focusVisible !== undefined ? !!o.focusVisible : isEditable(n) || n.isContentEditable || !!K.keyed || (!(o && o.mouse) && (!K.moused || (!!old && $.matches(old, ':focus-visible')))));
  if (old) {
    if (composing?.n === old) endComposition();
    const history = undoStacks.get(old);
    if (history) history.group = null;
    commitChange(old);
    $.focus(null);
    if ($.name(old) === 'input' && isEditable(old) && $.connected(old) && (old.scrollLeft || old.scrollTop)) K.scroll(old,0,0);
    if (!K.tabBlurred) {
      fire(old, new FocusEvent('blur', { composed: true, relatedTarget: n }));
      fire(old, new FocusEvent('focusout', { bubbles: true, composed: true, relatedTarget: n }));
    }
    if ($.focus() !== null && $.focus() !== n) return;
  }
  if (!n) return;
  $.focus(n, seen);
  K.caretSince = K.now();
  if (isRadio(n)) radioFocusHistory.set(n, ++radioFocusSerial);
  if (K.frameKey(n)) K.focusFrame(n);
  else if (!switchWindow && (K.inFrame || K.frameCount())) $.post('focus', '{}');
  if (isEditable(n)) {
    hide(n, FOCUSV, n.value);
    if (n[FIELDS]) { n[FIELDS].i = 0; n[FIELDS].text = ''; }
    if (selecting) {
      selecting = null;
      const p = $.parent(n);
      if (p && $.root(p) === document) {
        const idx = $.kids(p, false).indexOf(n);
        if (idx >= 0) selectFrom(theSelection, p, idx, p, idx);
      }
    }
  }
  else if (!o?.mouse && richHost(n)) {
    const cur = selRange0();
    if (!cur || !$.contains(n, cur.startContainer)) placeCaretStart(n);
  }
  if (!(o && o.preventScroll)) {
    if (isEditable(n)) {
      const r = editRange(n);
      revealCaret(n, r.dir === 'backward' ? r.start : r.end, true);
    }
    K.reveal(n, { ifNeeded: true, focus: true });
  }
  if (K.tabBlurred) return;
  fire(n, new FocusEvent('focus', { composed: true, relatedTarget: old }));
  if ($.focus() === n) fire(n, new FocusEvent('focusin', { bubbles: true, composed: true, relatedTarget: old }));
};
hide(Document.prototype, K.FOCUS_IN, (n, o) => K.focus(n, o));
hide(Document.prototype, K.BLUR_IN, n => {
  let f = $.focus();
  // A delegating host passes blur() on to the focus in its shadow tree.
  if (f !== n && delegates(n)) while (f && $.kind($.root(f)) === 11) { f = $.hostOf($.root(f)); if (f === n) break; }
  if (f === n) K.focus(null);
});
const isTabStop = n => focusable(n) && !(isDialog(n) && $.attr(n, 'tabindex') === null) && !(parseInt($.attr(n, 'tabindex')) < 0);
const orderedTabStops = stops => {
  const key = n => { const t = parseInt($.attr(n, 'tabindex')); return t > 0 ? t : Infinity; };
  return stops.map((n, i) => [n, key(n), i]).sort((a, b) => (a[1] === b[1] ? a[2] - b[2] : a[1] - b[1])).map(x => x[0]);
};

// The popovers that show and have an invoker are navigated right after it,
// wherever they are in the tree.
const invokedPopovers = () => {
  const sources = new Map();
  for (const p of [...popAuto, ...popHint, ...popManual]) {
    const s = p[POP].source;
    if (s && $.connected(p) && $.connected(s) && docOf(p) === document && docOf(s) === document) sources.set(p, s);
  }
  // A popover that holds its own invoker, directly or through other
  // popovers, keeps its place.
  const loops = [...sources.keys()].filter(p => {
    const seen = new Set();
    for (let n = sources.get(p); n && !seen.has(n); n = sources.get(n) || flatUp(n)) {
      if (n === p) return true;
      seen.add(n);
    }
    return false;
  });
  for (const p of loops) sources.delete(p);
  const after = new Map();
  for (const [p, s] of sources) after.set(s, [...after.get(s) || [], p]);
  return { popovers: sources, after };
};

// A shadow host, slot or invoked popover owns a separate focus navigation
// scope. Order positive tabindex values within that scope, then splice it
// at the owner's (or invoker's) position. Only walk distributed children,
// or fallback if empty.
const scopedTabStops = (nodes, tree, invoked, entered = null) => {
  const pending = nodes.slice().reverse(), entries = [], scopes = new Map();
  while (pending.length) {
    const n = pending.pop();
    if ($.kind(n) !== 1 || (n !== entered && invoked.popovers.has(n))) continue;
    tree.push(n);
    const popovers = invoked.after.get(n);
    const sr = $.shadow(n, false), slot = !sr && isSlot(n) && isRoot($.root(n));
    let stops = null;
    if (sr || slot || n === entered) {
      if (n !== entered && parseInt($.attr(n, 'tabindex')) < 0) continue;
      const assigned = slot ? slotted(n) : [];
      const children = assigned.length ? assigned : $.kids(sr || n, true);
      stops = scopedTabStops(children, tree, invoked);
      if (!delegates(n) && isTabStop(n)) stops.unshift(n);
    } else {
      if (popovers) stops = isTabStop(n) ? [n] : [];
      else if (isTabStop(n)) entries.push(n);
    }
    if (popovers) for (const p of popovers) stops.push(...scopedTabStops([p], tree, invoked, p));
    if (stops?.length) {
      scopes.set(n, stops);
      entries.push(n);
    }
    if (!sr && !slot && n !== entered) for (let c = $.last(n); c; c = $.prev(c)) pending.push(c);
  }
  return orderedTabStops(entries).flatMap(n => scopes.get(n) || [n]);
};

// Filter candidates while scanning the original order, so other controls
// interleaved with a radio group keep their ordinary Tab positions.
const nextTabFocus = (current, backward) => {
  const invoked = invokedPopovers(), scoped = K.shadows || invoked.popovers.size > 0;
  const tree = scoped ? [] : $.query(document, '*', true);
  let order = scoped ? scopedTabStops($.kids(document, true), tree, invoked) : orderedTabStops(tree.filter(isTabStop));
  const available = new Set(order), groupTarget = new Map();
  if (backward) order.reverse();
  let start = order.indexOf(current);
  // A programmatically or pointer-focused negative tabindex is not in the
  // sequential order. Resume from its DOM position in the requested direction.
  if (start < 0 && current && parseInt($.attr(current, 'tabindex')) < 0) {
    const at = tree.indexOf(current);
    if (at >= 0) {
      const near = (backward ? tree.slice(0, at).reverse() : tree.slice(at + 1)).filter(n => available.has(n));
      order = near;
    }
  }
  for (let i = start + 1; i < order.length; ++i) {
    const candidate = order[i];
    if (!isRadio(candidate) || !$.attr(candidate, 'name')) return candidate;
    if (!groupTarget.has(candidate)) {
      const group = radioGroup(candidate).filter(r => available.has(r));
      let target = group.find(r => r.checked), last = 0;
      if (!target) for (const r of group) {
        const serial = radioFocusHistory.get(r) || 0;
        if (serial > last) { last = serial; target = r; }
      }
      for (const r of group) groupTarget.set(r, target || null);
    }
    const target = groupTarget.get(candidate);
    if (!target || target === candidate) return candidate;
  }
  return null;
};

// A local frame occupies one place in its parent's tab order, but
// keyboard focus goes straight to the first or last control inside it.
// At the outer boundary the headless shell clears focus for one step.
K.advanceTab = (current, backward, entering = false) => {
  const next = nextTabFocus(current, backward);
  if (next) {
    const child = K.frameInner(next);
    if (child) return child.advanceTab(null, backward, true);
    K.focus(next);
    if (isEditable(next)) caret(next, 0, next.value.length);
    return;
  }
  if (!entering && K.frameParent) {
    const frame = K.frameParent.elementAt(K.framePlace);
    if (frame) return K.frameParent.advanceTab(frame, backward);
  }
  if (K.focusOwner.current !== K) K.focusWindow();
  else K.focus(null);
};

// ------------------------------------------------------- click activation
const hasActivation = n => {
  const t = $.name(n);
  if ($.ns(n) === 1) return t === 'a' && ($.attr(n,'href') !== null || $.attr(n,'xlink:href') !== null);
  if ($.ns(n) !== 0) return false;
  if (t === 'input') return n.type === 'checkbox' || n.type === 'radio' || n.type === 'submit' || n.type === 'image' || n.type === 'reset' || n.type === 'file' || $.attr(n, 'popovertarget') !== null;
  if (t === 'button') return n.type === 'submit' || n.type === 'reset' || $.attr(n, 'popovertarget') !== null || $.attr(n, 'commandfor') !== null;
  if (t === 'a' || t === 'area') return $.attr(n, 'href') !== null;
  if (t === 'label' || isPermissionTag(t)) return true;
  if (t === 'summary') { const d = $.parent(n); return !!d && $.name(d) === 'details' && $.ns(d) === 0 && $.kids(d, true).find(c => $.name(c) === 'summary' && $.ns(c) === 0) === n; }
  return false;
};
const activationTarget = (n, bubbles) => {
  if (!bubbles) return $.kind(n) === 1 && hasActivation(n) ? n : null;
  for (n = $.kind(n) === 1 ? n : $.parent(n); n && $.kind(n) === 1; n = $.parent(n)) {
    if (hasActivation(n)) return n;
  }
  return null;
};
const FORWARDED = ['pointerId', 'pointerType', 'isPrimary', 'clientX', 'clientY', 'screenX', 'screenY', 'button', 'buttons', 'altKey', 'ctrlKey', 'metaKey', 'shiftKey'];
const isInteractive = n => { const t = $.name(n); return ['button', 'details', 'embed', 'iframe', 'label', 'select', 'textarea'].includes(t) || (t === 'input' && n.type !== 'hidden') || (t === 'a' && $.attr(n, 'href') !== null) || ((t === 'audio' || t === 'video') && $.attr(n, 'controls') !== null) || ((t === 'img' || t === 'object') && $.attr(n, 'usemap') !== null); };
const toggleInput = (n, trusted = true) => { syncControl(n, trusted); fire(n, new Event('input', { bubbles: true, composed: true })); fireSimple(n, 'change', true); };
// CDP can commit a value without synthesizing keystrokes or a click.
// Validate the whole selection before changing any option.
const changeControl = (n, value) => {
  const tag = $.name(n), input = tag === 'input', type = input ? n.type : '';
  if ($.ns(n) !== 0 || (!input && tag !== 'textarea' && tag !== 'select') ||
      ['hidden','file','button','image','reset','submit'].includes(type)) return 'not a form control a user can set';
  if ($.disabled(n)) return 'control is disabled';
  if (type === 'checkbox' || type === 'radio') {
    const checked = type === 'checkbox' ? value === true : n.value === str(value);
    if (n.checked === checked) return false;
    n.checked = checked;
  } else if (tag === 'select') {
    const many = n.multiple && Array.isArray(value);
    const requested = many ? value.map(str) : [value == null ? '' : str(value)];
    const options = optionsOf(n);
    const offered = options.filter(o => !$.disabled(o));
    if (requested.some(v => !offered.some(o => o.value === v))) return 'no such option';
    if (many) {
      const changes = options.filter(o => o.selected !== (offered.includes(o) && requested.includes(o.value)));
      if (!changes.length) return false;
      for (const o of changes) o.selected = !o.selected;
    } else {
      const chosen = offered.find(o => o.value === requested[0]);
      if (chosen.selected && selectedOptions(n).length === 1) return false;
      pickOption(n, chosen);
    }
  } else {
    if (n.readOnly) return 'control is read-only';
    const want = value == null ? '' : str(value);
    if (n.value === want) return false;
    n.value = want;
  }
  fire(n, new InputEvent('input', { bubbles:true, composed:true }));
  fireSimple(n, 'change', true);
  return true;
};
K.setControlValue = (n, value) => {
  if (!n) return {changed:false, error:'no such node'};
  const change = changeControl(n, value);
  let current = '';
  try { current = str(n.value ?? ''); } catch {}
  return {changed:change === true, value:current, error:typeof change === 'string' ? change : undefined};
};
K.click = (target, ev, trusted) => {
  const send = () => (trusted ? fire(target, ev) : dispatch(target, ev));
  const a = activationTarget(target, ev.bubbles);
  if (!a) return send();
  if (trusted && ['input', 'button', 'select', 'textarea'].includes($.name(a)) && $.disabled(a) && a === target) return true;
  let t = $.name(a) === 'input' || $.name(a) === 'button' ? a.type : '';
  let undo = null;
  if ($.name(a) === 'input' && (t === 'checkbox' || t === 'radio')) {
    if (trusted && $.disabled(a)) return send();
    const before = a.checked, ind = a.indeterminate, prev = t === 'radio' ? radioGroup(a).find(r => r.checked) : null;
    if (t === 'checkbox') { a.checked = !before; a.indeterminate = false; } else a.checked = true;
    undo = () => { a.checked = before; a.indeterminate = ind; if (prev) prev.checked = true; };
    if (!send()) { undo(); return false; }
    if (a.checked !== before && $.connected(a)) toggleInput(a, trusted);
    return true;
  }
  if (!send()) return false;
  t = $.name(a) === 'input' || $.name(a) === 'button' ? a.type : '';
  switch ($.name(a)) {
    case 'geolocation': case 'usermedia':
      if (trusted) K.requestFeature(a);
      break;
    case 'a': case 'area': {
      if (richHost(a)) return true;
      const href = resolved($.attr(a, 'href') ?? $.attr(a, 'xlink:href'));
      if (href === null) return true;
      const to = $.attr(a, 'target') || '';
      const name = $.attr(a, 'download');
      if (name !== null) {
        const download = {url:href,name};
        if (K.navigate) K.navigate({url:href,type:'push',source:a,user:trusted,download});
        else $.post('download',JSON.stringify(download));
        return true;
      }
      if (to === '_top' || to === '_parent') G.open(href, to);
      else if (to && to !== '_self' && K.frameNamed(to, href, null, a, trusted)) return true;
      else if (to && to !== '_self') $.post('open', JSON.stringify({ url: href, link: true, noopener: !/\bopener\b/.test($.attr(a, 'rel') || '') }));
      else goTo(href, false, a, trusted);
      return true;
    }
    case 'input': case 'button':
      if ($.disabled(a)) return true;
      if ($.name(a) === 'button' && $.attr(a, 'commandfor') !== null && !(formOf(a) && lc($.attr(a, 'type') || '') !== 'button')) { K.buttonWorks(a, target); return true; }
      if (t === 'submit' || t === 'image') {
        const f = formOf(a);
        if (f) {
          if ($.connected(f)) {
            // Only a direct pointing-device activation chooses a coordinate.
            if (t === 'image' && trusted && a === target && ev.pointerId >= 0 && ev.detail > 0) {
              hide(a, CLICKED, [Math.max(0, Math.trunc(ev.offsetX)), Math.max(0, Math.trunc(ev.offsetY))]);
            }
            K.requestSubmit(f, a, trusted);
          }
          return true;
        }
      }
      if (t === 'reset') {
        const form = formOf(a);
        if (form) { resetForm(form, true); return true; }
      }
      if (t === 'file' && $.name(a) === 'input') $.fileChooser(a, $.attr(a, 'multiple') !== null);
      if ($.attr(a, 'popovertarget') !== null) K.buttonWorks(a, target);
      return true;
    case 'label': {
      const c = a.control;
      if (!c || c === target || $.contains(c, target)) return true;
      for (let n = target; n && n !== a; n = $.parent(n)) if (isInteractive(n)) return true;
      if ($.disabled(c)) return true;
      if (trusted) K.focus(c);
      K.click(c, new PointerEvent('click', { bubbles: true, cancelable: true, composed: true, view: G, detail: ev.detail, ...FORWARDED.reduce((o, k) => ({ ...o, [k]: ev[k] }), {}) }), trusted);
      return true;
    }
    case 'summary': { const d = $.parent(a); if (d && $.name(d) === 'details' && $.kids(d, true).find(c => $.name(c) === 'summary') === a) { d.open = !d.open; } return true; }
  }
  return true;
};

// ------------------------------------------------------------------ forms
const isSubmitButton = n => {
  if ($.ns(n) !== 0) return false;
  const tag = $.name(n);
  if (tag === 'button') return n.type === 'submit';
  if (tag === 'input') { const type = n.type; return type === 'submit' || type === 'image'; }
  return false;
};
const BUILDING = $.symbol('building'), CLICKED = $.symbol('clicked');
// The names and values a form sends; null while it is already at it.
K.formEntries = (form, submitter, encoding = 'UTF-8') => {
  if (form[BUILDING]) return null;
  hide(form, BUILDING, true);
  try {
    const list = [], add = (n, v) => list.push([n.toWellFormed(), typeof v === 'string' ? v.toWellFormed() : v]);
    for (const c of formControls(form)) {
      const t = $.name(c), type = t === 'input' || t === 'button' ? c.type : '';
      if ($.disabled(c) || $.closest(c, 'datalist') || ((t === 'button' || (t === 'input' && /^(submit|image|reset|button)$/.test(type))) && c !== submitter)) continue;
      if (t === 'input' && (type === 'checkbox' || type === 'radio') && !c.checked) continue;
      const name = $.attr(c, 'name') || '';
      if (t === 'input' && type === 'image') { const at = c[CLICKED] || [0, 0], p = name ? name + '.' : ''; add(p + 'x', String(at[0])); add(p + 'y', String(at[1])); continue; }
      const state = c[FORMVALUE];
      if (state !== undefined) { if (state instanceof FormData) for (const [k, v] of state._l) add(k, v); else if (state !== null && name) add(name, state); continue; }
      if (!name || t === 'fieldset' || t === 'output' || t === 'object' || t === 'img' || customs.has(t)) continue;
      if (t === 'select') { for (const o of selectedOptions(c)) if (!$.disabled(o)) add(name, o.value); }
      else if (type === 'checkbox' || type === 'radio') add(name, $.attr(c, 'value') ?? 'on');
      else if (type === 'file') { const fs = c[FILES] || []; if (!fs.length) add(name, makeFile('', '', 'application/octet-stream')); for (const f of fs) add(name, f); }
      else if (type === 'hidden' && lc(name) === '_charset_') add(name, encoding);
      else add(name, c.value);
      const dir = $.attr(c, 'dirname');
      if (dir && (t === 'textarea' || /^(hidden|text|search|tel|url|email|password|submit|reset|button)$/.test(type))) add(dir, $.matches(c, ':dir(rtl)') ? 'rtl' : 'ltr');
    }
    const data = new FormData();
    data._l = list;
    fire(form, new G.FormDataEvent('formdata', { bubbles: true, formData: data }));
    return data._l.slice();
  } finally { hide(form, BUILDING, false); }
};
const FORMVALUE = $.symbol('form value');
// Names and values as application/x-www-form-urlencoded, in an encoding.
const urlencoded = (list, encoding) => {
  const one = s => (encoding === 'UTF-8' || !/[^\0-\x7f]/.test(s) ? encodeForm(s) : encodedText(s, encoding).replace(/[^*\-.0-9A-Z_a-z ]/g, c => hexByte(c.charCodeAt(0))).replace(/ /g, '+'));
  return list.map(([k, v]) => one(crlf(k)) + '=' + one(crlf(isWebBlob(v) ? v.name : v))).join('&');
};
// Only the latest planned submission to a given browsing context runs.
const plannedForms = new Map();
K.submitForm = (form, btn, user = false) => {
  if (!$.connected(form) || !K.may('forms')) return;
  K.formSent(form);
  const at = (n, d) => (btn && $.attr(btn, 'form' + n) !== null ? $.attr(btn, 'form' + n) : $.attr(form, n)) ?? d;
  let encoding = outEncoding();
  const accept = $.attr(form, 'accept-charset');
  if (accept !== null) { encoding = 'UTF-8'; for (const l of accept.split(/[\t\n\f\r ]+/)) { const e = l && encodingNamed(l); if (e) { encoding = e.startsWith('UTF-16') || e === 'replacement' ? 'UTF-8' : e; break; } } }
  const list = K.formEntries(form, btn, encoding);
  if (list === null || !$.connected(form)) return;
  // The HTML submission algorithm reads these after firing formdata.
  const method = lc(at('method', 'get'));
  if (method === 'dialog') { const d = $.closest(form, 'dialog'); if (d && $.attr(d, 'open') !== null) closeDialog(d, btn ? (btn[CLICKED] && btn.type === 'image' ? btn[CLICKED].join() : $.attr(btn, 'value')) : null, null); return; }
  let u = resolveURL(at('action', '') || K.url);
  if (!u) return;
  const target = at('target', '') || '', go = o => {
    const to = lc(target), url = hrefOf(u), source = btn || form;
    const self = !to || to === '_self' || !K.inFrame && (to === '_top' || to === '_parent');
    const key = self ? G : to === '_blank' ? o : target;
    if (self && !user && !K.loadComplete && !plannedForms.has(key)) o.replace = true;
    plannedForms.set(key,o);
    // The request bytes are fixed. The target's navigate event, in
    // contrast, observes a fresh entry list when its task runs.
    const entries = method === 'post' ? () => K.formEntries(form,btn,encoding) : null;
    queueTask(() => {
      if (plannedForms.get(key) !== o) return;
      plannedForms.delete(key);
      if (!K.left) formTo(target,url,o,form,source,user,entries);
    });
  };
  if (u.scheme === 'javascript') { goTo(hrefOf(u)); return; }
  if (method !== 'post') {
    if (u.scheme !== 'mailto' && u.scheme !== 'data') {
      // The action may be shared or already have a serialized href.
      u = cloneURL(u);
      u.query = urlencoded(list, encoding);
    }
    go({});
    return;
  }
  const enc = lc(at('enctype', ''));
  if (enc === 'multipart/form-data') { const [b, type] = multipart(list, encoding); go({ method: 'POST', body: b, contentType: type }); }
  else if (enc === 'text/plain') go({ method: 'POST', body: encodedText(list.map(([k, v]) => `${crlf(k)}=${crlf(isWebBlob(v) ? v.name : v)}\r\n`).join(''), encoding), contentType: 'text/plain' });
  else go({ method: 'POST', body: urlencoded(list, encoding), contentType: 'application/x-www-form-urlencoded' });
};
// Navigates the window a form or link names.
K.navigateTarget = (url,o,source,user,entries) => {
  if (!entries) return goTo(url,!!o?.replace,source,user,true);
  let data = null;
  if (K.navigate) { data = new FormData(); data._l = entries() || []; }
  navigate(url,o,source,user,data,true);
};
const formTo = (target, url, o, n, source, user, entries) => {
  const to = lc(target);
  if (to === '' || to === '_self') { K.navigateTarget(url,o,source,user,entries); return; }
  if (to === '_top' || to === '_parent') { if (!K.inFrame) K.navigateTarget(url,o,source,user,entries); else G.open(url, to); return; }
  if (to !== '_blank' && K.frameNamed(target, url, o, source, user, entries)) return;
  $.post('open', JSON.stringify({ url, link: true, ...o, noopener: /\b(noopener|noreferrer)\b/.test($.attr(n, 'rel') || '') || (to === '_blank' && !/\bopener\b/.test($.attr(n, 'rel') || '')) }));
};
K.requestSubmit = (form, btn, user = false) => {
  if (!$.connected(form) || form[SUBMITTING]) return;
  hide(form, SUBMITTING, true);
  try {
    const controls = formControls(form);
    for (const c of controls) {
      const tag = $.name(c);
      if (tag === 'input' || tag === 'textarea' || tag === 'select') syncControl(c, true);
    }
    if ($.attr(form, 'novalidate') === null && !(btn && $.attr(btn, 'formnovalidate') !== null) &&
        !validateControls(controls, true)) return;
    const run = K.formRuns(form);
    if (fire(form, new SubmitEvent('submit', { bubbles: true, cancelable: true, submitter: btn, agentInvoked: !!run })) && $.connected(form)) K.submitForm(form, btn, user);
    if (run && K.formRuns(form) === run) run.settle();
  } finally { hide(form, SUBMITTING, false); }
};
const SUBMITTING = $.symbol('submitting');
const implicitSubmit = n => {
  const f = formOf(n);
  if (!f) return;
  const all = formControls(f);
  const b = all.find(isSubmitButton);
  if (b) { if (!$.disabled(b)) K.click(b, new PointerEvent('click', { bubbles: true, cancelable: true, composed: true, view: G, pointerId: -1 }), true); return; }
  if (all.filter(c => $.name(c) === 'input' && TYPED.includes(c.type)).length <= 1) K.requestSubmit(f, null);
};

// ----------------------------------------------------------- text editing
const editRange = n => { const len = rawValue(n).length; let r = n[SELR]; if (!r) r = hide(n, SELR, { start: 0, end: 0, dir: 'none' }); r.start = Math.min(r.start, len); r.end = Math.min(r.end, len); return r; };
// In design mode the whole document is editable, and the body (or else the
// root element) hosts whatever no contenteditable="false" keeps out of it.
const richHost = n => {
  let h = null, body = null, top = null;
  for (; n && $.kind(n) === 1; n = $.parent(n)) {
    const v = lc($.attr(n, 'contenteditable') ?? 'inherit');
    if (v === 'false') return h;
    if (v === '' || v === 'true' || v === 'plaintext-only') h = n;
    if ($.name(n) === 'body') body = n;
    top = n;
  }
  // A plain text editor inside the document stays one.
  return n && $.kind(n) === 9 && n.designMode === 'on' && !(h && plainHost(h)) ? body || top : h;
};
// Keys reach a design mode document even while no element has focus.
// They go where the selection is: with neither, there is nothing to type into.
const typingFocus = () => {
  const on = $.focus();
  if (on || document.designMode !== 'on') return on;
  const r = selRange0();
  return r && (K.richHost(r.startContainer) || document.body || document.documentElement);
};
K.richHost = n => richHost($.kind(n) === 1 ? n : $.parent(n));
const caret = (n, s, e = s) => { hide(n, SELR, { start: s, end: e, dir: 'none' }); $.touch(); };
// Follow the moving end of a keyboard selection. Re-read the caret
// after each inner scroll before deciding whether its parent must move.
const revealCaret = (host, at, inside = false) => {
  if (!host || !$.connected(host)) return;
  if (at !== undefined) {
    if (inside) {
      // Focus scrolls the field itself separately from its ancestors.
      const m = $.metrics(host);
      if (m[0] >= m[4] && m[1] >= m[5]) return;
      if (at === 0 || at === host.value.length) {
        const end = at !== 0;
        const rtl = $.style(host,'direction') === 'rtl';
        const mode = $.style(host,'writing-mode');
        if ($.name(host) === 'input' && mode !== 'horizontal-tb') {
          const reverse = rtl !== (mode === 'sideways-lr');
          K.scroll(host, 0, end ? (reverse ? -1 : 1) * Math.round(m[5]-m[1]) : 0);
        } else {
          K.scroll(host, end ? (rtl ? -1 : 1) * Math.round(m[4]-m[0]) : 0, end ? m[5]-m[1] : 0);
        }
        return;
      }
    }
    K.reveal(host, { ifNeeded: true, container: inside ? 'nearest' : 'all' }, () => $.rangeRect(host,at,at)[0]);
    return;
  }
  const n = theSelection.focusNode, o = theSelection.focusOffset;
  if (!n || !$.contains(host,n)) return;
  K.reveal($.kind(n) === 3 ? $.parent(n) : n, { ifNeeded: true }, () => caretPlace(n,o));
};
const placeCaretStart = host => {
  // Find the first rendered insertion point in tree order. Inline
  // wrappers and collapsed whitespace need not occupy a caret position.
  let node = host, off = 0;
  for (let c = $.first(host); c;) {
    if ($.kind(c) === 3 && $.style($.parent(c), 'visibility') === 'visible') {
      const text = $.data(c);
      const ws = $.style($.parent(c), 'white-space');
      const i = ws === 'normal' || ws === 'nowrap' ? text.search(/[^\t\n\f\r ]/) : 0;
      if (i >= 0 && text.length) { node = c; off = i; break; }
    } else if ($.kind(c) === 1 && $.style(c, 'display') !== 'none') {
      if (lc($.attr(c, 'contenteditable') || '') === 'false') {
        node = $.parent(c);
        while (node !== host && $.style(node, 'display') === 'inline') node = $.parent(node);
        break;
      }
      if (['br', 'hr', 'img', 'input', 'textarea', 'select'].includes($.name(c))) {
        node = $.parent(c);
        off = indexOf(c);
        break;
      }
      if ($.first(c)) { c = $.first(c); continue; }
    }
    while (c !== host && !$.next(c)) c = $.parent(c);
    if (c === host) break;
    c = $.next(c);
  }
  const r = new Range();
  r.setStart(node, off);
  r.setEnd(node, off);
  selected(theSelection, r);
  return r;
};
const undoStacks = new WeakMap();
const historyOf = el => {
  let h = undoStacks.get(el);
  if (!h) { h = { undo: [], redo: [], group: null }; undoStacks.set(el, h); }
  return h;
};
K.clearControlUndo = el => {
  const h = undoStacks.get(el);
  if (h) { h.undo.length = 0; h.redo.length = 0; h.group = null; }
};
// History holds the nodes and changed spans of an edit. Serializing the
// host would lose listeners and overwrite later mutations by the page.
const editSelection = host => {
  const r = selRange0();
  if (!r || !$.contains(host, r.startContainer) || !$.contains(host, r.endContainer)) return null;
  return { sc: r.startContainer, so: r.startOffset, ec: r.endContainer, eo: r.endOffset, back: theSelection[SEL].back };
};
const restoreEditSelection = (host, point) => {
  if (!point || !$.contains(host, point.sc) || !$.contains(host, point.ec)) return;
  const {sc, ec, back} = point, so = Math.min(point.so, nodeLen(sc)), eo = Math.min(point.eo, nodeLen(ec));
  if (cmpPoint(sc, so, ec, eo) <= 0) selected(theSelection, newRange(sc, so, ec, eo), back);
};
// A deletion can be a supported command even when there is nothing to
// remove. Keep that distinct from failure and from an actual edit.
const unchangedDeletion = {};
const recordEdit = (host, inputType, act, compositionGroup = null) => {
  if (!host || treeState.editLog) return act();
  const h = historyOf(host), start = editSelection(host);
  const changes = [];
  treeState.editLog = { host, changes, removed: new Set() };
  let result;
  try { result = act(); } finally { treeState.editLog = null; }
  if (!changes.length) {
    // Committing the last provisional value can move only the selection.
    // Redo must restore the committed caret.
    if (compositionGroup && h.group === compositionGroup && h.undo.length)
      h.undo[h.undo.length - 1].end = editSelection(host);
    if (result === false || !inputType.startsWith('delete')) return result;
    // At the host boundary a backwards search may finish at an ancestor
    // of the original text. Keep the caret in its original formatting.
    // A newly selected object (e.g. a table) is an intentional selection.
    const r = selRange0();
    if (r?.collapsed && start && start.sc === start.ec && start.so === start.eo &&
        (r.startContainer !== start.sc || r.startOffset !== start.so)) restoreEditSelection(host, start);
    return unchangedDeletion;
  }
  const end = editSelection(host), prev = h.undo[h.undo.length - 1];
  const typing = inputType === 'insertText';
  // Provisional IME replacements share one undo entry even when the
  // IME selects a subrange between updates. Never combine two sessions.
  const continuation = typing && h.group === inputType && prev?.end && start &&
    start.sc === start.ec && start.so === start.eo && start.sc === prev.end.sc && start.so === prev.end.so;
  if (continuation || (compositionGroup && h.group === compositionGroup && prev)) {
    // Bound the cost of joining a long typing run. Undo rewrites a
    // span at a time instead of copying the entire text node per key.
    for (const change of changes) {
      const last = prev.changes[prev.changes.length - 1];
      if (compositionGroup && change.offset !== undefined && last.target === change.target &&
          last.offset === change.offset && !last.split && !change.split && last.value === change.old)
        last.value = change.value;
      else if (last.offset !== undefined && change.offset !== undefined && last.target === change.target &&
          last.old === '' && change.old === '' && last.offset + last.value.length === change.offset &&
          last.value.length + change.value.length <= 256) last.value += change.value;
      else prev.changes.push(change);
    }
    prev.end = end;
  } else {
    h.undo.push({ start, end, changes });
    if (h.undo.length > 100) h.undo.shift();
  }
  h.redo.length = 0;
  h.group = typing ? inputType : compositionGroup;
  return result;
};
const replayEdit = (host, entry, redo) => {
  const {changes} = entry;
  // Wrapping and splitting can move content into temporarily detached
  // nodes. Only follow those subtrees within the transaction.
  const detached = new Set();
  for (const change of changes) {
    if (change.child && change.add === redo && !$.parent(change.child)) detached.add(change.child);
  }
  for (let i = redo ? 0 : changes.length - 1; i >= 0 && i < changes.length; i += redo ? 1 : -1) {
    const change = changes[i], {target, child} = change;
    if (!$.contains(host, target) && !detached.has($.root(target))) continue;
    if (child) {
      if (change.add === redo) {
        if ($.parent(child) || $.contains(child, target)) continue;
        const next = change.next;
        insertNode(target, child, next && $.parent(next) === target ? next : null);
      } else if ($.parent(child) === target) {
        removeNode(child);
        detached.add(child);
      }
      continue;
    }
    const from = redo ? change.old : change.value, to = redo ? change.value : change.old;
    if (change.name) {
      if ($.attr(target, change.name) !== from) continue;
      if (to === null) dropAttr(target, findAttr(target, change.name));
      else setStringAttribute(target, change.name, to);
    } else {
      const offset = change.offset, data = $.data(target);
      if (offset > data.length || data.slice(offset, offset + from.length) !== from) continue;
      // Re-split the live suffix, including text added after undo.
      const suffix = change.split;
      if (suffix && $.parent(suffix) === $.parent(target) && $.next(target) === suffix) {
        if (redo) {
          if ($.data(suffix) !== data.slice(offset)) replaceData(suffix, 0, $.data(suffix).length, data.slice(offset));
          replaceData(target, offset, data.length - offset, '');
        } else {
          replaceData(target, offset, 0, $.data(suffix));
        }
      } else replaceData(target, offset, from.length, to);
    }
  }
  restoreEditSelection(host, redo ? entry.end : entry.start);
};
const recordControlUndo = (n, inputType) => {
  const h = historyOf(n);
  const r = editRange(n);
  if (inputType === 'insertText' && h.group === 'insertText' && h.undo.length &&
      r.start === r.end && r.start === h.caret) return;
  h.undo.push({ value: rawValue(n), start: r.start, end: r.end });
  if (h.undo.length > 100) h.undo.shift();
  h.redo.length = 0;
  h.group = inputType === 'insertText' ? 'insertText' : null;
};
const editTargets = r => r ? [new G.StaticRange({
  startContainer: r.startContainer, startOffset: r.startOffset,
  endContainer: r.endContainer, endOffset: r.endOffset
})] : [];
const runHistory = (n, redo, fromExec = false) => {
  const inputType = redo ? 'historyRedo' : 'historyUndo';
  if (isEditable(n)) {
    if ($.attr(n, 'readonly') !== null || $.disabled(n)) return false;
    const h = historyOf(n);
    const from = redo ? h.redo : h.undo, to = redo ? h.undo : h.redo;
    if (!from.length) return false;
    if (!fromExec && !fire(n, new InputEvent('beforeinput', { bubbles: true, cancelable: true, composed: true, data: null, inputType }))) return false;
    h.group = null;
    const r = editRange(n);
    to.push({ value: rawValue(n), start: r.start, end: r.end });
    const snap = from.pop();
    $.setValue(n, snap.value);
    hide(n, DIRTY, true); hide(n, EDITED, true); syncControl(n);
    caret(n, snap.start, snap.end);
    revealCaret(n, snap.end);
    fire(n, new InputEvent('input', { bubbles: true, composed: true, data: null, inputType }));
    return true;
  }
  const host = richHost(n);
  if (!host) return false;
  const h = historyOf(host);
  const from = redo ? h.redo : h.undo, to = redo ? h.undo : h.redo;
  if (fromExec && !from.length) return false;
  // History operations restore a selection but have no target ranges.
  if (!fromExec && !fire(host, new InputEvent('beforeinput', { bubbles: true, cancelable: true, composed: true, data: null, inputType }))) return false;
  h.group = null;
  if (from.length) {
    const entry = from.pop();
    replayEdit(host, entry, redo);
    to.push(entry);
    revealCaret(host);
  }
  fire(host, new InputEvent('input', { bubbles: true, composed: true, data: null, inputType }));
  return true;
};
// Several spaces, tabs and source line breaks can render as one unit.
// beforeinput targets its visible character. The edit removes the
// collapsed characters alongside it, staying within the text node.
const collapsibleBlank = ch => ch === ' ' || ch === '\t' || ch === '\n';
const richDeleteRange = (node, offset, forward, target = false, text = $.data(node)) => {
  const edge = characterEdge(text, offset, forward, true);
  const step = forward ? 1 : -1;
  let i = forward ? offset : offset - 1;
  if (edge === offset + step && collapsibleBlank(text[i])) {
    const ws = $.style(node.parentNode, 'white-space');
    if (ws === 'normal' || ws === 'nowrap' || ws === 'pre-line') {
      // pre-line preserves each hard break and collapses adjacent blanks.
      let newline = -1;
      for (; i >= 0 && i < text.length && collapsibleBlank(text[i]); i += step) {
        if (ws === 'pre-line' && text[i] === '\n') {
          if (newline >= 0) break;
          newline = i;
        }
      }
      const start = forward ? offset : i + 1;
      if (!target) return [start, forward ? i : offset];
      const visible = newline < 0 ? start : newline;
      return [visible, visible + 1];
    }
  }
  return forward ? [offset, edge] : [edge, offset];
};
// Element offsets around selected blocks describe the same visible text as
// the innermost editable endpoints. Keep the enclosing paragraph or list
// item so deleting its contents leaves somewhere to type.
const deletionEdge = (node, offset, end) => {
  while ($.kind(node) === 1) {
    const child = !end && !offset ? $.first(node)
      : end && offset === nodeLen(node) ? $.last(node) : $.kids(node, false)[end ? offset - 1 : offset];
    if (!child || isAtomicEditChild(child)) break;
    // A following block puts its paragraph separator inside the selection.
    if (end && $.next(child) && $.kind(child) === 1 && /^(block|list-item)$/.test($.style(child, 'display'))) break;
    if ($.kind(child) === 3) {
      const text = $.data(child);
      let i = end ? text.length : 0;
      if ((end ? !$.next(child) : !$.prev(child)) && /^(normal|nowrap)$/.test($.style(node, 'white-space'))) {
        while (collapsibleBlank(text[end ? i - 1 : i])) i += end ? -1 : 1;
      }
      if (end ? !i : i === text.length) break;
      return [child, i];
    }
    if ($.kind(child) !== 1 || !$.first(child) || /^(none|table)/.test($.style(child, 'display'))) break;
    node = child;
    offset = end ? nodeLen(node) : 0;
  }
  return [node, offset];
};
// A placeholder break gives an empty item a caret position before the
// break. A selection across such items still spans paragraph boundaries.
const emptyListItem = n => !!n && $.kind(n) === 1 && $.name(n) === 'li' && nodeLen(n) === 1 && $.name($.first(n)) === 'br';
const listElement = n => !!n && ($.name(n) === 'ol' || $.name(n) === 'ul');
// A definition term is flush with the containing block, whereas
// descriptions and ordered or unordered lists add an indentation level.
const listIndent = (host, node) => {
  let level = 0;
  for (; node && node !== host; node = $.parent(node))
    if (/^(ol|ul|dd)$/.test($.name(node))) level++;
  return level;
};
const deletionSelection = r => {
  if ($.kind(r.startContainer) === 3 && $.kind(r.endContainer) === 3) return r;
  const [sc, so] = deletionEdge(r.startContainer, r.startOffset, false);
  const [ec, eo] = deletionEdge(r.endContainer, r.endOffset, true);
  // The caret cannot enter a non-editable item. For a selected list,
  // keep that endpoint on the list itself and delete the item as a unit.
  if (r.startContainer === r.endContainer && r.endOffset === r.startOffset + 1 &&
      $.kind(r.startContainer) === 1) {
    const list = $.kids(r.startContainer, false)[r.startOffset];
    if ((sc === list || ec === list) && listElement(list) && !isAtomicEditChild(list) &&
        $.first(list) && $.name($.first(list)) === 'li' && $.name($.last(list)) === 'li' &&
        (isAtomicEditChild($.first(list)) || isAtomicEditChild($.last(list)))) {
      return { startContainer: emptyListItem(sc) ? $.first(sc) : sc, startOffset: so,
        endContainer: ec, endOffset: eo, selectedList: list };
    }
  }
  // Across separate lists, deleting the contents of a deeper item
  // brings in the first line from the shallower list. Inside one list
  // the endpoint stays between items.
  if (!so && !eo && $.kind(sc) === 3 && !$.prev(sc) && $.name(ec) === 'li' &&
      $.first(ec) && $.kind($.first(ec)) === 3) {
    const left = $.parent(sc), host = richHost(left);
    if (host && $.name(left) === 'li' && richHost(ec) === host && !$.contains($.parent(ec), left) &&
        listIndent(host, left) > listIndent(host, ec)) {
      return { startContainer: sc, startOffset: so, endContainer: $.first(ec), endOffset: 0 };
    }
  }
  const startEmpty = emptyListItem(sc), endEmpty = emptyListItem(ec);
  if (startEmpty || endEmpty) {
    const a = startEmpty ? sc : $.parent(sc), b = endEmpty ? ec : $.parent(ec);
    if (a && b && a !== b && $.name(a) === 'li' && $.name(b) === 'li' && $.parent(a) === $.parent(b) &&
        richHost(a) && richHost(a) === richHost(b)) {
      return { startContainer: sc, startOffset: so, endContainer: ec, endOffset: endEmpty ? 0 : eo };
    }
    return r;
  }
  if ($.kind(sc) !== 3 || $.kind(ec) !== 3 || cmpPoint(sc, so, ec, eo) >= 0) return r;
  return { startContainer: sc, startOffset: so, endContainer: ec, endOffset: eo };
};
// Joining a list item consumes the first line of the next item. Do not
// pull subsequent lines or a nested list out of their own list container.
const deleteListSpan = (host, sc, so, right, eo) => {
  if (eo || $.kind(sc) !== 3 || $.kind(right) !== 1) return false;
  const left = $.parent(sc);
  const item = n => /^(li|dt|dd)$/.test($.name(n));
  if (!item(left) || !item(right) || $.contains(left, right) || $.contains(right, left) ||
      richHost(left) !== host || richHost(right) !== host) return false;
  const a = $.parent(left), b = $.parent(right);
  if (!/^(ul|ol|dl)$/.test($.name(a)) || !/^(ul|ol|dl)$/.test($.name(b))) return false;
  if (!so && !$.prev(sc) && a !== b && listIndent(host, right) > listIndent(host, left)) {
    // All the text of the first item is selected. Keep the unselected
    // item at its original nesting depth and prune any emptied lists.
    const cut = newRange(a, indexOf(left), b, indexOf(right));
    cut.deleteContents();
    for (let n = a; n && n !== host && !$.first(n) && /^(li|ol|ul|dl)$/.test($.name(n));) {
      const parent = $.parent(n);
      removeNode(n);
      n = parent;
    }
    theSelection.collapse(right, 0);
    return true;
  }
  if (so !== nodeLen(sc) || $.next(sc)) return false;
  let br = $.first(right);
  while (br && $.kind(br) === 3) br = $.next(br);
  if (!br || $.name(br) !== 'br' || !$.next(br) || !$.prev(br)) return false;
  // Only a separator lies between the items.
  let n = left;
  while (n && n !== host && !$.next(n)) n = $.parent(n);
  if (!n || n === host) return false;
  n = $.next(n);
  while (n && n !== right && /^(ul|ol|li|dl)$/.test($.name(n))) n = $.first(n);
  if (n !== right) return false;
  while ($.first(right) !== br) insertNode(left, $.first(right), null);
  removeNode(br);
  theSelection.collapse(sc, so);
  return true;
};
// A single empty list marker represents a paragraph. Deleting its
// list outdents that paragraph instead of joining it to the next item.
// Resolve it again after beforeinput in case a listener changed the DOM.
const markerList = (host, r, allowSplit = false) => {
  const c = r.startContainer;
  let list;
  if (r.collapsed) {
    if (r.startOffset || !emptyListItem(c)) return null;
    list = $.parent(c);
  } else {
    if (r.endContainer !== c || r.endOffset !== r.startOffset + 1 || !listElement(c)) return null;
    list = $.kids(c, false)[r.startOffset];
  }
  if (list === host || !listElement(list)) return null;
  const item = $.first(list);
  if (r.collapsed ? item !== c : !emptyListItem(item)) return null;
  if (richHost(item) !== host || isAtomicEditChild($.first(item))) return null;
  if ($.next(item)) {
    // Backspace can split off the first empty item of a longer sublist
    // when the parent item contains only that sublist.
    const owner = $.parent(list);
    if (!allowSplit || !r.collapsed || owner === host || $.name(owner) !== 'li' || nodeLen(owner) !== 1) return null;
  }
  return list;
};
const outdentMarker = (host, r, back) => {
  const list = markerList(host, r, back);
  if (!list) return false;
  const owner = $.parent(list), item = $.first(list);
  if (listElement(owner)) {
    // A sublist directly under a list has no parent item to reuse.
    insertNode(owner, item, list);
    removeNode(list);
    theSelection.collapse(item, 0);
  } else {
    if (nodeLen(owner) !== 1 || (owner !== host && !/^(li|div)$/.test($.name(owner)))) return false;
    insertNode(owner, $.first(item), list);
    if ($.next(item)) {
      removeNode(item);
      insertNode($.parent(owner), list, $.next(owner));
    } else removeNode(list);
    theSelection.collapse(owner, 0);
  }
  return true;
};
// The last br in an editor holds a caret position. Only a following
// paragraph or inline run can be joined to it. Look through enclosing
// inline elements so a caret at the end of bold text sees the same break.
const forwardBreak = (host, r) => {
  let n = r.startContainer;
  const i = r.startOffset;
  if ($.kind(n) === 3 && i < nodeLen(n)) return null;
  let br = $.kind(n) === 1 && (i ? $.kids(n, false)[i] : $.first(n));
  while (!br && n !== host) {
    if ($.kind(n) === 1 && $.style(n, 'display') !== 'inline') return null;
    br = $.next(n);
    n = $.parent(n);
  }
  if (!br || $.name(br) !== 'br' || isAtomicEditChild(br) || $.style(br, 'display') === 'none') return null;
  const next = $.next(br);
  let after = next;
  if (next && $.kind(next) === 3 && /^(normal|nowrap)$/.test($.style(n, 'white-space')) &&
      /^[ \t\r\n]*$/.test($.data(next))) after = $.next(next);
  for (let ancestor = n; !after && ancestor !== host; ancestor = $.parent(ancestor)) {
    if (/^(td|th|caption)$/.test($.name(ancestor))) break;
    after = $.next(ancestor);
  }
  return { br, after };
};
// A caret in an empty formatting element before the only break is at
// the edge of its paragraph. Joining it removes the empty wrapper too.
const emptyInlineJoin = (host, empty, back) => {
  if (empty === host || $.kind(empty) !== 1 || $.first(empty) || $.prev(empty) || isAtomicEditChild(empty)) return null;
  const br = $.next(empty), block = $.parent(empty);
  if (!br || $.name(br) !== 'br' || $.next(br) || block === host || $.style(empty, 'display') !== 'inline') return null;
  const other = back ? $.prev(block) : $.next(block);
  if (!other || $.kind(other) !== 1 || richHost(other) !== host ||
      $.style(block, 'display') !== 'block' || $.style(other, 'display') !== 'block') return null;
  return { block, other };
};
// Walk through formatting alone. A block, line break, or replaced element
// has its own deletion rules and must not be crossed to reach another run.
const inlineTextBeside = (host, text, back) => {
  const inline = n => $.kind(n) === 1 && !isAtomicEditChild(n) && $.style(n, 'display') === 'inline';
  let node = text, other;
  while (!(other = back ? $.prev(node) : $.next(node))) {
    node = $.parent(node);
    if (!node || node === host || !inline(node)) return null;
  }
  while (other && inline(other)) other = back ? $.last(other) : $.first(other);
  return other && $.kind(other) === 3 && nodeLen(other) && richHost($.parent(other)) === host ? other : null;
};
const deleteRich = (host, cur, back, word) => {
  // A beforeinput listener can replace the selection or mutate its nodes.
  const join = !word && cur.collapsed && emptyInlineJoin(host, cur.startContainer, back);
  if (join) {
    removeNode(cur.startContainer);
    theSelection.collapse(join.block, 0);
    cur = selRange0();
  }
  if (!word && outdentMarker(host, cur, back)) return;
  if (!back && !word && cur.collapsed) {
    const boundary = forwardBreak(host, cur);
    if (boundary) {
      const {br, after} = boundary;
      if (!after) return false;
      // Blanks at the start of the second line did not occupy a space.
      // Remove them before the join can turn them into visible content.
      const parent = $.parent(br), left = $.prev(br);
      if (after === $.next(br) && $.kind(after) === 3 && left && $.kind(left) === 3 &&
          richHost(parent) === host && $.data(after).length) {
        const ws = $.style(parent, 'white-space');
        if (ws === 'normal' || ws === 'nowrap') {
          const start = $.data(after).search(/[^ \t\r\n]/);
          if (start > 0) after.deleteData(0, start);
        }
        removeNode(br);
        theSelection.collapse(left, nodeLen(left));
        return;
      }
    }
  }
  const edges = cur.collapsed ? !word && commands().blockDeleteRange(cur, back, true) : deletionSelection(cur);
  let wrapper;
  if (edges) {
    const {startContainer: sc, startOffset: so, endContainer: ec, endOffset: eo} = edges;
    if (edges.selectedList && richHost(edges.selectedList) === host) {
      // Preserve list attributes and a writable marker without ever
      // turning a protected item into editable text.
      const list = edges.selectedList;
      const item = makeElement(docOf(list), 'li');
      insertNode(item, makeElement(docOf(list), 'br'), null);
      newRange(list, 0, list, nodeLen(list)).deleteContents();
      insertNode(list, item, null);
      theSelection.collapse(item, 0);
      return;
    }
    if (deleteListSpan(host, sc, so, ec, eo)) return;
    if (sc !== ec && emptyListItem(sc) && emptyListItem(ec) && $.parent(sc) === $.parent(ec) &&
        !so && !eo && richHost(sc) === host && richHost(ec) === host) {
      const list = $.parent(sc);
      newRange(list, indexOf(sc) + 1, list, indexOf(ec) + 1).deleteContents();
      theSelection.collapse(sc, 0);
      return;
    }
    if (sc !== cur.startContainer || so !== cur.startOffset || ec !== cur.endContainer || eo !== cur.endOffset) {
      if (cur.startContainer === cur.endContainer && !cur.startOffset &&
          cur.endOffset === 1 && nodeLen(cur.startContainer) === 1) wrapper = cur.startContainer;
      selected(theSelection, newRange(sc, so, ec, eo), theSelection[SEL].back);
    }
  }
  const text = cur.startContainer;
  const adjacent = !word && cur.collapsed && $.kind(text) === 3 &&
    cur.startOffset === (back ? 0 : nodeLen(text)) && inlineTextBeside(host, text, back);
  if (!editCommand(back ? 'delete' : 'forwarddelete', '')) return;
  // When the entire adjacent run disappeared, keep typing in the
  // surviving text rather than at an offset outside its formatting.
  if (adjacent && !$.parent(adjacent) && $.contains(host, text)) {
    const caret = selRange0();
    if (caret?.collapsed && $.kind(caret.startContainer) === 1) {
      const prev = back && inlineTextBeside(host, text, true);
      if (prev) theSelection.collapse(prev, nodeLen(prev));
      else theSelection.collapse(text, back ? 0 : nodeLen(text));
    }
  }
  // Remove a redundant, anonymous wrapper around the remaining paragraph.
  if (wrapper && wrapper !== host && $.name(wrapper) === 'div' && $.parent(wrapper) === host &&
      !$.attrNames(wrapper).length && nodeLen(wrapper) === 1 && /^(ol|ul|p)$/.test($.name($.first(wrapper)))) {
    const point = editSelection(host);
    insertNode(host, $.first(wrapper), wrapper);
    removeNode(wrapper);
    restoreEditSelection(host, point);
  }
};
// In collapsed whitespace, every caret position between the last
// rendered character and its paragraph edge describes the same join.
// Report both original text offsets before the edit trims those spaces.
const paragraphTextJoin = (host, text, offset, back) => {
  const block = n => $.kind(n) === 1 && $.style(n, 'display') === 'block';
  const neighbor = back ? $.prev(text) : $.next(text);
  let other = neighbor;
  if (other) {
    if (!block(other)) return null;
  } else {
    const parent = $.parent(text);
    if (parent === host || !block(parent)) return null;
    other = back ? $.prev(parent) : $.next(parent);
    if (!other) return null;
  }
  if (block(other)) other = back ? $.last(other) : $.first(other);
  if (!other || $.kind(other) !== 3 || richHost($.parent(other)) !== host) return null;
  const left = back ? other : text, right = back ? text : other;
  const a = $.data(left), b = $.data(right);
  let start = a.length, end = 0;
  // A backward join from preserved text starts at the preceding
  // text node's original end, before the editor rewrites its spaces.
  const collapseRight = /^(normal|nowrap)$/.test($.style($.parent(right), 'white-space'));
  if ((!back || collapseRight) && /^(normal|nowrap)$/.test($.style($.parent(left), 'white-space')))
    while (start && collapsibleBlank(a[start - 1])) start--;
  if (collapseRight) while (end < b.length && collapsibleBlank(b[end])) end++;
  if (!start || end === b.length || (!end && start === a.length) || (back ? offset > end : offset < start)) return null;
  return new G.StaticRange({startContainer: left, startOffset: start, endContainer: right, endOffset: end});
};
const computeDeleteTargetRange = (host, r, back, word) => {
  if (!r.collapsed) return new G.StaticRange(deletionSelection(r));
  const c = r.startContainer, o = r.startOffset;
  if (!word) {
    const join = emptyInlineJoin(host, c, back);
    if (join) {
      const {block, other} = join, text = back ? $.last(other) : $.first(other);
      if (text && $.kind(text) === 3) return new G.StaticRange(back
        ? {startContainer: text, startOffset: nodeLen(text), endContainer: block, endOffset: nodeLen(block)}
        : {startContainer: block, startOffset: 0, endContainer: text, endOffset: 0});
    }
    const list = markerList(host, r);
    if (list) {
      const owner = $.parent(list), index = indexOf(list);
      return new G.StaticRange({ startContainer: owner, startOffset: index, endContainer: owner, endOffset: index + 1 });
    }
    const boundary = !back && forwardBreak(host, r);
    if (boundary) {
      const {br, after} = boundary;
      if (!after) return new G.StaticRange(r);
      if (after !== $.next(br) && $.kind(after) === 3) {
        return new G.StaticRange({ startContainer: $.parent(br), startOffset: indexOf(br),
          endContainer: after, endOffset: 0 });
      }
    }
  }
  if (!word && $.kind(c) === 3) {
    const s = $.data(c);
    if (o === (back ? 0 : s.length) || collapsibleBlank(s[back ? o - 1 : o])) {
      const join = paragraphTextJoin(host, c, o, back);
      if (join) return join;
    }
    if (back ? o > 0 : o < s.length) {
      const [startOffset, endOffset] = richDeleteRange(c, o, !back, true, s);
      return new G.StaticRange({ startContainer: c, startOffset, endContainer: c, endOffset });
    }
    const other = inlineTextBeside(host, c, back);
    if (other) {
      const [startOffset, endOffset] = richDeleteRange(other, back ? nodeLen(other) : 0, !back, true);
      return new G.StaticRange({ startContainer: other, startOffset, endContainer: other, endOffset });
    }
  }
  if (!word) {
    // Deleting an inline object or a visible line break targets that
    // child slot. Extending the selection by a character can instead
    // reach across the object to text in the next run.
    const text = $.kind(c) === 3;
    const parent = text ? $.parent(c) : c;
    const child = text ? (back ? $.prev(c) : $.next(c)) : $.kids(c, false)[back ? o - 1 : o];
    if (child && $.kind(child) === 1 && $.style(child, 'display').startsWith('inline')) {
      // A trailing br before another block is a placeholder for the join.
      const next = $.name(child) === 'br' && $.next(child);
      if (isAtomicEditChild(child) || (next && ($.kind(next) === 3 ||
          ($.kind(next) === 1 && $.style(next, 'display').startsWith('inline'))))) {
        const i = indexOf(child);
        return new G.StaticRange({ startContainer: parent, startOffset: i, endContainer: parent, endOffset: i + 1 });
      }
    }
    const join = commands().blockDeleteRange(r, back);
    if (join) return new G.StaticRange(join);
  }
  const saved = r.cloneRange();
  try {
    theSelection.modify('extend', back ? 'backward' : 'forward', word ? 'word' : 'character');
    const ext = selRange0();
    if (ext && $.contains(host, ext.startContainer) && $.contains(host, ext.endContainer)) {
      return new G.StaticRange({ startContainer: ext.startContainer, startOffset: ext.startOffset, endContainer: ext.endContainer, endOffset: ext.endOffset });
    }
  } catch {} finally {
    selected(theSelection, saved);
  }
  return new G.StaticRange({ startContainer: c, startOffset: o, endContainer: c, endOffset: o });
};
// Replace [s, e) of a control with text, with beforeinput and input events.
const editControl = (n, s, e, text, inputType, data, fromExec = false) => {
  // Text is not typed into a date or time control's value.
  if ($.attr(n, 'readonly') !== null || $.disabled(n) || dated(n)) return false;
  if (!fromExec && !fire(n, new InputEvent('beforeinput', { bubbles: true, cancelable: true, composed: true, data, inputType }))) return false;
  if (!fromExec && (inputType === 'insertText' || inputType === 'insertLineBreak') && !fire(n, K.newTextEvent('textInput', { bubbles: true, cancelable: true, composed: true, view: G, data: data ?? '\n' }))) return false;
  // A number field takes only what a floating-point number is made of. Text
  // with none of it changes nothing, though the command still succeeds.
  if (text && $.name(n) === 'input' && n.type === 'number') {
    text = text.replace(/[^0-9+\-.eE]/g, '');
    if (!text) return fromExec;
    if (data !== null) data = text;
  }
  recordControlUndo(n, inputType);
  const v = rawValue(n);
  const mx = $.name(n) === 'textarea' || TEXTY.includes(n.type) || n.type === 'email' ? n.maxLength : -1;
  if (text && mx >= 0) text = text.slice(0, Math.max(0, mx - (v.length - (e - s))));
  if ($.name(n) === 'input') text = text.replace(/[\r\n]+/g, '');
  $.setValue(n, v.slice(0, s) + text + v.slice(e));
  editValueRanges(n, s, e, text.length);
  hide(n, DIRTY, true); hide(n, EDITED, true); syncControl(n);
  caret(n, s + text.length);
  historyOf(n).caret = s + text.length;
  revealCaret(n, s + text.length);
  const inLight = $.root(n) === document;
  queueTask(() => { fire(inLight ? n : document, new Event('selectionchange', { bubbles: inLight })); });
  fire(n, new InputEvent('input', { bubbles: true, composed: true, data, inputType }));
  return true;
};
const plainHost = h => lc($.attr(h, 'contenteditable')) === 'plaintext-only';
const editRich = (host, act, inputType, data, targetRanges = null, fromExec = false) => {
  let r = selRange0();
  if (!r || !$.contains(host, r.startContainer)) r = placeCaretStart(host);
  // Nothing is typed into a part of the host that is not editable.
  if (!K.richHost(r.startContainer)) return;
  const ranges = targetRanges ?? editTargets(r);
  if (!fire(host, new InputEvent('beforeinput', { bubbles: true, cancelable: true, composed: true, data, inputType, targetRanges: ranges }))) return;
  const typed = inputType === 'insertText' ? data : inputType === 'insertParagraph' || inputType === 'insertLineBreak' ? '\n' : null;
  if (!fromExec && typed !== null && !fire(host, K.newTextEvent('textInput', { bubbles: true, cancelable: true, composed: true, view: G, data: typed }))) return;
  // beforeinput describes the original range. A listener can move the
  // selection to another editor before the edit, history entry and input.
  r = selRange0();
  if (!r) return;
  const target = K.richHost(r.startContainer);
  if (!target || target !== K.richHost(r.endContainer) || !$.connected(target) || docOf(target) !== document) return;
  if (target !== host && (target !== richHost(typingFocus()) || $.root(target) !== $.root(host) ||
      plainHost(target) !== plainHost(host))) return;
  host = target;
  const result = recordEdit(host, inputType, () => act(r, host));
  if (result === false) return;
  // Keep the typing notification for a completely empty rich editor.
  // A caret at the edge of existing content only receives beforeinput.
  if (result === unchangedDeletion && ($.first(host) || plainHost(host))) return;
  revealCaret(host);
  fire(host, new InputEvent('input', { bubbles: true, composed: true, data, inputType }));
};
// Take one sample for the whole capture, including transparent backgrounds.
// The client can hide the caret through the ordinary CSS cascade.
K.captureCaret = () => {
  const host = typingFocus(), r = selRange0();
  if (!host || !r || !r.collapsed || !richHost(host) || !$.contains(host, r.startContainer)) return;
  const css = getComputedStyle(host);
  if (css.visibility !== 'visible' || +css.opacity === 0) return;
  if (css.caretAnimation !== 'manual' && (K.now() - K.caretSince) % 1000 >= 500) return;
  const color = parseColor(css.caretColor, parseColor(css.color));
  if (!color || !color[3]) return;
  const rect = caretPlace(r.startContainer, r.startOffset);
  if (!rect || !(rect[3] > 0)) return;
  const [red, green, blue, alpha] = color;
  return [host, rect[0], rect[1], rect[3], ((red << 24) | (green << 16) | (blue << 8) | Math.round(255 * alpha)) >>> 0];
};
const insertRich = (r, text) => {
  r.deleteContents();
  let c = r.startContainer, o = r.startOffset;
  if ($.kind(c) !== 3) { const k = $.kids(c, false), prev = k[o - 1]; if (prev && $.kind(prev) === 3) { c = prev; o = $.data(prev).length; } else { const t = document.createTextNode(''); insertNode(c, t, k[o] || null); c = t; o = 0; } }
  c.insertData(o, text);
  dropPlaceholderNewline(c, o, o + text.length);
  const nr = new Range(); nr.setStart(c, o + text.length); nr.setEnd(c, o + text.length);
  selected(theSelection, nr);
};
// The newline that holds open a plain editor's final empty line goes once
// text is typed there.
const dropPlaceholderNewline = (c, start, end) => {
  const rest = c.data.slice(end);
  if ((rest && rest !== '\n') || c.data[end - 1] === '\n') return;
  const host = richHost($.parent(c));
  if (!host || !plainHost(host)) return;
  const before = new Range(); before.setStart(host, 0); before.setEnd(c, start);
  const after = new Range(); after.setStart(c, end); after.setEnd(host, $.kids(host, false).length);
  if (!before.toString().endsWith('\n') || after.toString() !== '\n') return;
  // The newline may be left in a text node of its own.
  let t = c, at = end;
  while ($.kind(t) !== 3 || at >= $.data(t).length) {
    if ($.first(t) && t !== c) t = $.first(t);
    else {
      while (t !== host && !$.next(t)) t = $.parent(t);
      if (t === host) return;
      t = $.next(t);
    }
    at = 0;
  }
  t.deleteData(at, 1);
};
// A composition replaces the previous provisional range even if the IME
// has selected only part of it. Selection offsets are relative to the text.
let composing = null;
const compositionEvent = (n,type,data) => fire(n,new CompositionEvent(type,{
  bubbles:true, composed:true, cancelable:true, view:G, data
}));
const endComposition = () => {
  const c = composing;
  composing = null;
  if (c) compositionEvent(c.host || c.n,'compositionend',c.text);
};
// The replacement extent is a live DOM range. It is independent of the
// selection shown inside the provisional text and stays in this editor.
const composeRich = (n, host, p, commit) => {
  const previous = composing, text = p.text;
  if (!previous && !text) return true;
  let r = previous?.range || selRange0();
  if (p.replacementStart >= 0 && p.replacementEnd >= p.replacementStart) {
    const run = textRun(host, true, true);
    const start = runPoint(run, p.replacementStart, false);
    const end = p.replacementStart === p.replacementEnd ? start : runPoint(run, p.replacementEnd, true);
    if (start && end) r = newRange(start[0],start[1],end[0],end[1]);
    else if (run.text.length) return false;
  }
  const valid = () => {
    if (r && typingFocus() === n && $.connected(host) && docOf(host) === document &&
        K.richHost(r.startContainer) === host && K.richHost(r.endContainer) === host) return true;
    if (composing?.n === n) endComposition();
    return false;
  };
  if (!valid()) return false;
  if (r !== selRange0()) selected(theSelection, r);
  if (!previous) compositionEvent(host,'compositionstart',r.toString());
  if (!valid()) return false;
  const c = composing = { n, host, text, group: previous?.group || {} };
  compositionEvent(host,'compositionupdate',text);
  if (composing !== c || !valid()) return false;
  const init = {bubbles:true, composed:true, inputType:'insertCompositionText', isComposing:true};
  fire(host,new InputEvent('beforeinput',{...init,data:text,targetRanges:editTargets(r)}));
  if (composing !== c || !valid()) return false;
  const applied = recordEdit(host, init.inputType, () => {
    const node = r.startContainer, start = r.startOffset;
    if (node === r.endContainer && $.kind(node) === 3 && (text || start || r.endOffset < node.length)) {
      replaceData(node,start,r.endOffset-start,text);
      c.range = newRange(node,start,node,start+text.length);
    } else {
      // Let the editing commands retain formatting and line placeholders
      // when a replacement crosses wrappers or clears the last character.
      selected(theSelection,r);
      if (plainHost(host)) insertRich(r,text);
      else if (!editCommand('inserttext',text)) return false;
      if (!text) return;
      const end = selRange0();
      if (!end) return false;
      const run = textRun(host,true,true);
      const at = runPlace(run,end.endContainer,end.endOffset);
      const point = at >= text.length && runPoint(run,at-text.length,false);
      if (!point) return false;
      c.range = newRange(point[0],point[1],end.endContainer,end.endOffset);
    }
    const position = k => Math.min(text.length, Math.max(0, k ?? text.length));
    const a = position(p.selectionStart), b = Math.max(a,position(p.selectionEnd));
    const first = c.range.startContainer, offset = c.range.startOffset;
    if (first === c.range.endContainer && $.kind(first) === 3)
      selected(theSelection,newRange(first,offset+a,first,offset+b));
  },c.group);
  if (applied === false) {
    if (composing === c) endComposition();
    return false;
  }
  revealCaret(host);
  fire(host,new InputEvent('input',{...init,data:text || previous?.text || null}));
  if (composing === c && (commit || !text)) endComposition();
  return true;
};
K.composition = (p,commit = false) => {
  const n = typingFocus();
  if (!n) return false;
  if (composing && composing.n !== n) endComposition();
  if (!isEditable(n)) {
    const host = richHost(n);
    return !!host && composeRich(n,host,p,commit);
  }
  if ($.attr(n,'readonly') !== null || $.disabled(n)) return false;
  let {start,end} = composing || editRange(n);
  if (p.replacementStart >= 0 && p.replacementEnd >= p.replacementStart) {
    start = Math.min(rawValue(n).length,p.replacementStart);
    end = Math.min(rawValue(n).length,p.replacementEnd);
  }
  const text = $.name(n) === 'input' ? p.text.replace(/[\r\n]+/g,'') : p.text;
  const initial = !composing;
  if (!text && initial) return true;
  caret(n,start,end);
  if (initial) {
    compositionEvent(n,'compositionstart',rawValue(n).slice(start,end));
    if (typingFocus() !== n) return false;
  }
  const c = composing = {n,start,end:start+text.length,text};
  compositionEvent(n,'compositionupdate',text);
  if (composing !== c) return false;
  const init = {bubbles:true, composed:true, inputType:'insertCompositionText', isComposing:true};
  fire(n,new InputEvent('beforeinput',{...init,data:text}));
  if (composing !== c) return false;
  if (initial) recordControlUndo(n,init.inputType);
  $.setValue(n,rawValue(n).slice(0,start)+text+rawValue(n).slice(end));
  editValueRanges(n, start, end, text.length);
  hide(n,DIRTY,true); hide(n,EDITED,true);
  const position = k => start + Math.min(text.length,Math.max(0,k ?? text.length));
  caret(n,position(p.selectionStart),position(p.selectionEnd));
  fire(n,new InputEvent('input',{...init,data:text || null}));
  if (composing === c && (commit || !text)) endComposition();
  return true;
};
K.insertText = text => {
  if (composing && composing.n === typingFocus()) { K.composition({text},true); return; }
  const n = typingFocus();
  if (!n) return;
  if (isEditable(n)) { const r = editRange(n); editControl(n, r.start, r.end, text, 'insertText', text); return; }
  const h = richHost(n);
  if (h) editRich(h, (r, host) => {
    if (plainHost(host) || (!editCommands && r.collapsed && $.kind(r.startContainer) === 3 && !/\s/.test(text))) insertRich(r, text); else editCommand('inserttext', text);
  }, 'insertText', text);
};
const deleteText = (n, back, word, fromExec = false) => {
  if (isEditable(n)) {
    if ($.attr(n, 'readonly') !== null || $.disabled(n)) return false;
    const r = editRange(n), v = rawValue(n);
    let s = r.start, e = r.end;
    if (s === e) {
      if (back) { if (s === 0) return true; s = characterEdge(v, s, false, true); if (word) while (s > 0 && !(/\s/.test(v[s - 1]) && !/\s/.test(v[s]))) s--; }
      else { if (e >= v.length) return true; e = characterEdge(v, e, true, true); if (word) while (e < v.length && !/\s/.test(v[e])) e++; }
    }
    return editControl(n, s, e, '', back ? 'deleteContentBackward' : 'deleteContentForward', null, fromExec);
  }
  const h = richHost(n);
  if (!h) return;
  let r0 = selRange0();
  if (!r0 || !$.contains(h, r0.startContainer)) r0 = placeCaretStart(h);
  const targetRange = plainHost(h) ? null : computeDeleteTargetRange(h, r0, back, word);
  const inputType = word ? (back ? 'deleteWordBackward' : 'deleteWordForward') : (back ? 'deleteContentBackward' : 'deleteContentForward');
  editRich(h, (r, host) => {
    if (word && r.collapsed) theSelection.modify('extend', back ? 'backward' : 'forward', 'word');
    const cur = selRange0() || r;
    if (!plainHost(host)) return deleteRich(host, cur, back, word);
    if (!cur.collapsed) { cur.deleteContents(); return; }
    let c = cur.startContainer, o = cur.startOffset;
    if ($.kind(c) !== 3) { const k = $.kids(c, false)[back ? o - 1 : o]; if (!k) return; if ($.kind(k) !== 3) { removeNode(k); return; } c = k; o = back ? $.data(k).length : 0; }
    // At the edge of its text node, the character is in a neighbour.
    while (back ? !o : o === $.data(c).length) {
      let k = c;
      while (k !== host && !(back ? $.prev(k) : $.next(k))) k = $.parent(k);
      if (k === host) return;
      k = back ? $.prev(k) : $.next(k);
      while ($.first(k)) k = back ? $.last(k) : $.first(k);
      if ($.kind(k) !== 3) { removeNode(k); return; }
      c = k; o = back ? $.data(k).length : 0;
    }
    const edge = characterEdge($.data(c), o, !back, true);
    if (edge !== o) {
      const start = Math.min(o, edge);
      c.deleteData(start, Math.abs(edge - o));
      theSelection.collapse(c, start);
    }
  }, inputType, null, targetRange ? [targetRange] : []);
};
const selectAll = n => { if (n && isEditable(n)) { caret(n, 0, rawValue(n).length); fireSimple(n, 'select', true); return; } const h = n && richHost(n); if ((!selRange0() || selRange0().collapsed) && !fire(h || document.body || document, new Event('selectstart', { bubbles: true, cancelable: true, composed: true }))) return; const r = new Range(); r.selectNodeContents(h || document.body || document); selected(theSelection, r); };
// The editing commands, which are loaded once a page first asks for one.
let editCommands = null;
class EditStyle {
  constructor(element) { this.element = element; }
  get display() { return $.style(this.element, 'display'); }
  get whiteSpace() { return $.style(this.element, 'white-space'); }
  get fontSize() { return $.style(this.element, 'font-size'); }
  get fontWeight() { return $.style(this.element, 'font-weight'); }
  get fontStyle() { return $.style(this.element, 'font-style'); }
  get color() { return $.style(this.element, 'color'); }
  get backgroundColor() { return $.style(this.element, 'background-color'); }
  get textAlign() { return $.style(this.element, 'text-align'); }
  get verticalAlign() { return $.style(this.element, 'vertical-align'); }
  get fontFamily() { return COMPUTED.get(this.element, 'font-family', ''); }
  get textDecoration() { return COMPUTED.get(this.element, 'text-decoration', ''); }
  get textDecorationLine() { return $.style(this.element, 'text-decoration-line'); }
  getPropertyValue(p) { return COMPUTED.get(this.element, p, ''); }
}
const fastEditStyle = e => {
  if (!e || $.kind(e) !== 1) return {};
  return new EditStyle(e);
};
const commands = () => editCommands ??= ownCompile(() => new Function('document', 'getSelection', 'getComputedStyle', 'Node',
  'isAtomicEditChild', 'richDeleteRange', 'contextFragment', 'fragmentContext', K.ask('editing', {}).text)(
    document, () => theSelection, fastEditStyle, Node, isAtomicEditChild, richDeleteRange, contextFragment, fragmentContext));
const CONTROL_EXTRA = new Set(['cut', 'copy', 'paste', 'undo', 'redo', 'selectall']);
// A question about a command: an unknown one, or one that fails, answers `or`.
K.editing = (ask, c, or) => {
  if (ask === 'Supported' && CONTROL_EXTRA.has(c)) return true;
  const n = typingFocus();
  if (ask === 'Enabled' && n && isEditable(n)) {
    const writable = $.attr(n, 'readonly') === null && !$.disabled(n);
    const r = editRange(n);
    switch (c) {
      case 'selectall': return true;
      case 'copy': return r.start !== r.end;
      case 'cut': return writable && r.start !== r.end;
      case 'paste': case 'delete': case 'forwarddelete': case 'inserttext': case 'inserthtml': return writable;
      case 'insertparagraph': case 'insertlinebreak': return writable && $.name(n) === 'textarea';
      case 'undo': return writable && historyOf(n).undo.length > 0;
      case 'redo': return writable && historyOf(n).redo.length > 0;
      case 'stylewithcss': case 'defaultparagraphseparator': return !!richHost(n);
      default: return false;
    }
  }
  if (ask === 'Enabled' && (c === 'undo' || c === 'redo')) {
    const host = n && richHost(n);
    return !!host && !!undoStacks.get(host)?.[c].length;
  }
  try { return commands()['queryCommand' + ask](c); } catch { return or; }
};
const COMMAND_INPUT = { inserttext: 'insertText', insertparagraph: 'insertParagraph', insertlinebreak: 'insertLineBreak', delete: 'deleteContentBackward', forwarddelete: 'deleteContentForward', bold: 'formatBold', italic: 'formatItalic', underline: 'formatUnderline', strikethrough: 'formatStrikeThrough', superscript: 'formatSuperscript', subscript: 'formatSubscript', insertorderedlist: 'insertOrderedList', insertunorderedlist: 'insertUnorderedList', inserthorizontalrule: 'insertHorizontalRule', indent: 'formatIndent', outdent: 'formatOutdent', justifyfull: 'formatJustifyFull', justifycenter: 'formatJustifyCenter', justifyleft: 'formatJustifyLeft', justifyright: 'formatJustifyRight', createlink: 'insertLink', unlink: 'formatRemove', removeformat: 'formatRemove', backcolor: 'formatBackColor', hilitecolor: 'formatBackColor', forecolor: 'formatFontColor', fontname: 'formatFontName', fontsize: 'formatFontSize', formatblock: 'formatBlock', inserthtml: 'insertText', insertimage: '' };
const editCommand = (c, v) => { try { return commands().execCommand(c, false, v); } catch { return false; } };
let executing = false;
K.execCommand = (c, v) => {
  const n = typingFocus();
  if (c === 'copy' || c === 'cut' || c === 'paste') return !executing && (c === 'paste' ? pasteClipboard(true) : copySelection(c, true));
  if (n && isEditable(n)) {
    if (c === 'selectall') { selectAll(n); return true; }
    if (c === 'undo') return runHistory(n, false, true);
    if (c === 'redo') return runHistory(n, true, true);
    if (executing) return false;
    executing = true;
    try {
      const writable = $.attr(n, 'readonly') === null && !$.disabled(n);
      const r = editRange(n);
      switch (c) {
        case 'inserttext': return editControl(n, r.start, r.end, v, 'insertText', v, true);
        case 'inserthtml': { const frag = fragmentFrom(document.body || document.documentElement, v); const txt = $.text(frag); return editControl(n, r.start, r.end, txt, 'insertText', txt, true); }
        case 'insertparagraph': return $.name(n) === 'textarea' ? editControl(n, r.start, r.end, '\n', 'insertParagraph', null, true) : false;
        case 'insertlinebreak': return $.name(n) === 'textarea' ? editControl(n, r.start, r.end, '\n', 'insertLineBreak', null, true) : false;
        case 'delete': case 'forwarddelete': return deleteText(n, c === 'delete', false, true);
        case 'stylewithcss': case 'defaultparagraphseparator': return richHost(n) ? editCommand(c, v) : false;
        default: return false;
      }
    } finally { executing = false; }
  }
  switch (c) {
    case 'selectall': selectAll(n); return true;
    case 'undo': return !!n && runHistory(n, false, true);
    case 'redo': return !!n && runHistory(n, true, true);
  }
  if (executing) return false;
  executing = true;
  try {
    const was = theSelection.rangeCount ? theSelection.getRangeAt(0).startContainer : null;
    const host = was && $.kind(was) !== 1 ? richHost($.parent(was)) : was && richHost(was);
    const result = recordEdit(host, COMMAND_INPUT[c] || c, () => editCommand(c, v));
    if (!result) return false;
    if (result === unchangedDeletion) return true;
    if (host && COMMAND_INPUT[c] !== undefined) fire(host, new InputEvent('input', { bubbles: true, composed: true, inputType: COMMAND_INPUT[c], data: c === 'inserttext' ? v : null }));
    return true;
  } finally { executing = false; }
};

// -------------------------------------------------------------- clipboard
// One clipboard for a page and its frames: the strings by type, and what
// clipboard.write() was last given.
K.clipboard = () => (K.focusOwner.board ??= { data: [], items: [] });
Object.defineProperty(K, 'clip', {
  configurable: true,
  get() { return K.clipboard().data.find(d => d[0] === 'text/plain')?.[1] || ''; },
  set(v) { const board = K.clipboard(); board.data = [['text/plain', v]]; board.items = []; },
});
// Clipboard events go to the edited control, else where the selection starts.
const clipTarget = () => {
  const n = $.focus();
  if (n && isEditable(n)) return n;
  let t = selRange0()?.startContainer;
  if (t && $.kind(t) !== 1) t = $.kind(t) === 11 ? $.hostOf(t) : $.parent(t);
  if (t && $.kind(t) === 11) t = $.hostOf(t);
  return (t && $.kind(t) === 1 ? t : n) || document.body || document.documentElement;
};
// The event, and whether the page left the default to happen. The data can
// be reached only while the event is dispatched.
const clipEvent = (type, dt) => {
  const ok = fire(clipTarget(), new ClipboardEvent(type, { bubbles: true, cancelable: true, composed: true, clipboardData: dt }));
  const data = dt.items._l.filter(i => i.kind === 'string').map(i => [i.type, i._v]);
  hide(dt, '_external', true);
  dt.items._reset([]);
  return [ok, data];
};
const selectedHtml = () => {
  try { const d = document.createElement('div'); d.append(theSelection.getRangeAt(0).cloneContents()); return d.innerHTML; } catch { return ''; }
};
let clipping = false;
const copySelection = (type, fromExec) => {
  if (clipping) return false;
  clipping = true;
  try {
    const dt = new DataTransfer(), [ok, data] = clipEvent(type, dt);
    if (!ok) {
      if (data.length || dt._cleared) { const board = K.clipboard(); board.data = data; board.items = []; }
      return true;
    }
    const n = typingFocus();
    if (n && isEditable(n)) {
      const r = editRange(n), text = n.type === 'password' ? '' : rawValue(n).slice(r.start, r.end);
      if (!text) return true;
      K.clip = text;
      if (type === 'cut') editControl(n, r.start, r.end, '', 'deleteByCut', null, fromExec);
      return true;
    }
    const text = theSelection.toString();
    if (!text) return true;
    K.clip = text;
    const html = selectedHtml();
    if (html) K.clipboard().data.push(['text/html', html]);
    const host = type === 'cut' && n && richHost(n);
    if (host) editRich(host, () => { editCommand('delete', ''); }, 'deleteByCut', null, null, fromExec);
    return true;
  } finally { clipping = false; }
};
const pasteClipboard = fromExec => {
  if (clipping) return false;
  clipping = true;
  try {
    const dt = new DataTransfer();
    for (const [type, v] of K.clipboard().data) dt.setData(type, v);
    hide(dt, '_external', true);
    if (!clipEvent('paste', dt)[0]) return true;
    const n = typingFocus();
    let text = K.clip;
    if (n && isEditable(n)) {
      if ($.attr(n, 'readonly') !== null || $.disabled(n)) return false;
      // A one-line field takes a line break as a space.
      if ($.name(n) === 'input') text = text.replace(/[\r\n]+$/, '').replace(/\r\n|[\r\n]/g, ' ');
      const r = editRange(n);
      if (text) editControl(n, r.start, r.end, text, 'insertFromPaste', text, fromExec);
      return true;
    }
    const h = n && richHost(n);
    if (h && text) editRich(h, (r, host) => {
      if (plainHost(host) || (!editCommands && r.collapsed && $.kind(r.startContainer) === 3 && !/\s/.test(text))) insertRich(r, text); else editCommand('inserttext', text);
    }, 'insertFromPaste', null, null, fromExec);
    return true;
  } finally { clipping = false; }
};

// ------------------------------------------------------- select type-ahead
const typed = { list: null, text: '', at: 0 };
const typeAhead = (n, ch) => {
  if ($.disabled(n)) return;
  const now = K.now();
  if (typed.list !== n || now - typed.at > 1000) typed.text = '';
  if (ch === ' ' && !typed.text) return;
  typed.list = n; typed.at = now;
  typed.text += ch.toLowerCase();
  // One letter typed again and again walks through the options it starts.
  const repeating = [...typed.text].every(c => c === typed.text[0]);
  const want = repeating ? typed.text[0] : typed.text;
  const all = optionsOf(n), cur = all.indexOf(selectedOptions(n)[0]);
  const from = cur < 0 ? 0 : cur + (repeating ? 1 : 0);
  for (let i = 0; i < all.length; i++) {
    const o = all[(from + i) % all.length];
    if ($.disabled(o) || !($.attr(o, 'label') || o.text).replace(/^\s+/, '').toLowerCase().startsWith(want)) continue;
    const was = chosen(n);
    if (isList(n)) { pickOption(n, o); K.reveal(o, { block: 'nearest', inline: 'nearest', container: 'nearest' }); }
    else if (o !== all[cur]) o.selected = true;
    if (chosen(n) !== was) toggleInput(n);
    return;
  }
};

// ------------------------------------------------ date and time field keys
// A date or time control is a row of fields, in the order en-US shows them.
const dated = n => $.name(n) === 'input' && DATED.includes(n.type);
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const LIMITS = { mo: [1, 12], d: [1, 31], w: [1, 53], y: [1, 275760], h: [1, 12], mi: [0, 59], s: [0, 59], ms: [0, 999], ap: [0, 1] };
const fieldsOf = n => {
  const t = n.type, value = n.value;
  let st = n[FIELDS];
  if (st && st.type === t && st.value === value) return st;
  const day = /^(\d+)-(\d\d)-(\d\d)/.exec(value), month = /^(\d+)-(\d\d)$/.exec(value), week = /^(\d+)-W(\d\d)$/.exec(value), clock = /(?:^|T)(\d\d):(\d\d)(?::(\d\d)(?:\.(\d+))?)?$/.exec(value);
  const f = {};
  if (day) { f.y = +day[1]; f.mo = +day[2]; f.d = +day[3]; }
  if (month) { f.y = +month[1]; f.mo = +month[2]; }
  if (week) { f.y = +week[1]; f.w = +week[2]; }
  const step = t === 'time' || t === 'datetime-local' ? stepOf(n) : null;
  const ms = !!clock?.[4] || (step !== null && step % 1000 !== 0);
  const s = ms || !!clock?.[3] || (step !== null && step % 60000 !== 0);
  if (clock) {
    f.h = +clock[1] % 12 || 12; f.mi = +clock[2]; f.ap = +clock[1] < 12 ? 0 : 1;
    if (s) f.s = +(clock[3] || 0);
    if (ms) f.ms = +(clock[4] || '').padEnd(3, '0');
  }
  const date = ['mo', 'd', 'y'], time = ['h', 'mi', ...(s ? ['s'] : []), ...(ms ? ['ms'] : []), 'ap'];
  const order = t === 'date' ? date : t === 'month' ? ['mo', 'y'] : t === 'week' ? ['w', 'y'] : t === 'time' ? time : [...date, ...time];
  st = { type: t, value, f, order, i: st && st.type === t ? Math.min(st.i, order.length - 1) : 0, text: '', at: 0 };
  return hide(n, FIELDS, st);
};
const fieldsValue = ({ type, f, order }) => {
  if (order.some(k => f[k] === undefined)) return '';
  const clock = () => clockText(((f.h % 12 + 12 * f.ap) * 3600 + f.mi * 60 + (f.s || 0)) * 1000 + (f.ms || 0));
  if (type === 'time') return clock();
  const v = type === 'month' ? `${four(f.y)}-${two(f.mo)}` : type === 'week' ? `${four(f.y)}-W${two(f.w)}` : `${four(f.y)}-${two(f.mo)}-${two(f.d)}`;
  if (Number.isNaN(READ[type === 'datetime-local' ? 'date' : type](v))) return '';
  return type === 'datetime-local' ? v + 'T' + clock() : v;
};
const mutable = n => $.attr(n, 'readonly') === null && !$.disabled(n);
const commitFields = (n, st) => {
  const v = fieldsValue(st), was = n.value;
  st.value = v;
  $.setValue(n, v);
  hide(n, DIRTY, true);
  hide(n, FOCUSV, v);
  if (v !== was) toggleInput(n); else syncControl(n, true);
};
const moveField = (st, by) => {
  const i = st.i + by;
  if (i < 0 || i >= st.order.length) return false;
  st.i = i; st.text = '';
  return true;
};
const fieldChar = (n, ch) => {
  const st = fieldsOf(n), k = st.order[st.i];
  if (ch === '/' || ch === ':') { if (st.text) moveField(st, 1); return; }
  if (!mutable(n)) return;
  if (K.now() - st.at > 1000) st.text = '';
  st.at = K.now();
  const c = ch.toLowerCase();
  if (k === 'ap') { if (c !== 'a' && c !== 'p') return; st.f.ap = c === 'a' ? 0 : 1; }
  else if (ch >= '0' && ch <= '9') {
    const [lo, hi] = LIMITS[k];
    st.text = /^\d*$/.test(st.text) ? st.text + ch : ch;
    const x = +st.text, full = st.text.length >= String(hi).length || x * 10 > hi;
    st.f[k] = x >= lo ? Math.min(x, hi) : full ? lo : undefined;
    if (full) { st.text = ''; moveField(st, 1); }
  } else if (st.type === 'month' && k === 'mo' && /^[a-z]$/.test(c)) {
    st.text = /^[a-z]*$/.test(st.text) ? st.text + c : c;
    const m = MONTHS.findIndex(name => name.startsWith(st.text));
    if (m < 0) return;
    st.f.mo = m + 1;
  } else return;
  commitFields(n, st);
};
// Whether a key was the control's own.
const fieldKey = (n, k, p) => {
  const st = fieldsOf(n);
  if (k === 'Tab') return !(p.modifiers & 7) && moveField(st, p.modifiers & 8 ? -1 : 1);
  if (p.modifiers & 7) return false;
  if (k === 'ArrowLeft' || k === 'ArrowRight') { moveField(st, k === 'ArrowLeft' ? -1 : 1); return true; }
  const up = k === 'ArrowUp', clear = k === 'Backspace' || k === 'Delete';
  if (!up && k !== 'ArrowDown' && !clear) return k === 'Home' || k === 'End';
  if (!mutable(n)) return true;
  const name = st.order[st.i], [lo, hi] = LIMITS[name], x = st.f[name];
  st.text = '';
  if (clear) st.f[name] = undefined;
  else if (x === undefined) st.f[name] = name === 'y' ? new Date().getFullYear() : name === 'ap' ? 0 : up ? lo : hi;
  else st.f[name] = lo + (x - lo + (up ? 1 : hi - lo)) % (hi - lo + 1);
  commitFields(n, st);
  return true;
};

// --------------------------------------------------------------- keyboard
const MOVE = { ArrowLeft: 1, ArrowRight: 1, ArrowUp: 1, ArrowDown: 1, Home: 1, End: 1 };
const keyInit = p => ({ bubbles: true, cancelable: true, composed: true, view: G, key: p.key || '', code: p.code || '', location: p.location || 0, repeat: !!p.autoRepeat, altKey: !!(p.modifiers & 1), ctrlKey: !!(p.modifiers & 2), metaKey: !!(p.modifiers & 4), shiftKey: !!(p.modifiers & 8), keyCode: p.windowsVirtualKeyCode || 0, which: p.windowsVirtualKeyCode || 0 });
const keyTarget = () => $.focus() || document.body || document.documentElement;
const charKey = (p, text) => {
  const t = keyTarget();
  const code = text.charCodeAt(0);
  if (!fire(t, new KeyboardEvent('keypress', { ...keyInit(p), keyCode: code, charCode: code, which: code }))) return;
  const n = typingFocus();
  if (!n) { if (text === ' ') defaultKey(p); return; }
  if (text === '\r' || text === '\n') {
    if ($.name(n) === 'textarea') { const r = editRange(n); editControl(n, r.start, r.end, '\n', 'insertLineBreak', null); }
    else if (isEditable(n)) {
      const search = isSearch(n);
      commitChange(n); implicitSubmit(n);
      // As a task of its own, after any submission.
      if (search) setTimeout(() => fireSimple(n, 'search', true), 0);
    }
    else if (['input', 'button', 'a', 'summary'].includes($.name(n))) {
      if ($.name(n) === 'input' && (n.type === 'checkbox' || n.type === 'radio')) implicitSubmit(n);
      else K.click(n, new PointerEvent('click', { bubbles: true, cancelable: true, composed: true, view: G, pointerId: -1 }), true);
    } else { const h = richHost(n); if (h) { const line = plainHost(h) || !!(p.modifiers & 8); editRich(h, () => { editCommand(line ? 'insertlinebreak' : 'insertparagraph', ''); }, line ? 'insertLineBreak' : 'insertParagraph', null); } }
    return;
  }
  if (p.modifiers & 6) return;
  if ($.name(n) === 'select') { if (!(p.modifiers & 1)) typeAhead(n, text); return; }
  if (dated(n)) { fieldChar(n, text); return; }
  if (text === ' ' && !isEditable(n) && !richHost(n)) { if (!['button', 'summary', 'select', 'input'].includes($.name(n))) defaultKey(p); return; }
  K.insertText(text);
};
const defaultKey = p => {
  const n = typingFocus(), k = p.key, mod = p.modifiers & 6;
  if (mod && lc(k) === 'a') { selectAll(n); return; }
  if (mod && lc(k) === 'z' && n) { runHistory(n, !!(p.modifiers & 8)); return; }
  if (mod && lc(k) === 'y' && n) { runHistory(n, true); return; }
  if (mod && (lc(k) === 'b' || lc(k) === 'i' || lc(k) === 'u') && n && richHost(n)) {
    const map = { b: ['bold', 'formatBold'], i: ['italic', 'formatItalic'], u: ['underline', 'formatUnderline'] };
    const [cmd, it] = map[lc(k)];
    editRich(richHost(n), () => { editCommand(cmd, ''); }, it, null, null, true);
    return;
  }
  if (mod && (lc(k) === 'c' || lc(k) === 'x')) { copySelection(lc(k) === 'c' ? 'copy' : 'cut', false); return; }
  if (mod && lc(k) === 'v') { pasteClipboard(false); return; }
  if (n && dated(n) && fieldKey(n, k, p)) return;
  if (k === 'Tab') {
    K.advanceTab($.focus(), !!(p.modifiers & 8));
    // Going backwards arrives at a date or time control's last field.
    const to = $.focus();
    if (p.modifiers & 8 && to && to !== n && dated(to)) { const st = fieldsOf(to); st.i = st.order.length - 1; }
    return;
  }
  if (n && (k === 'Backspace' || k === 'Delete')) {
    // Chromium on Linux dispatches the key events without deleting
    // text when Alt or Meta is held.
    if (!(p.modifiers & 5)) deleteText(n, k === 'Backspace', !!(p.modifiers & 2));
    return;
  }
  if (k === 'Escape') {
    // Clearing a search field is all the key does; the change event is
    // left to the blur or Enter that commits it.
    if (n && isSearch(n) && mutable(n) && n.value !== '') {
      n.value = '';
      syncControl(n, true);
      hide(n, EDITED, true);
      fire(n, new Event('input', { bubbles: true, composed: true }));
      fireSimple(n, 'search', true);
    } else K.escape();
    return;
  }
  if (n && $.name(n) === 'select' && MOVE[k]) {
    const list = isList(n);
    const mode = list ? $.style(n, 'writing-mode') : 'horizontal-tb';
    const vertical = mode !== 'horizontal-tb';
    // Only the arrows along the block axis advance a list selection.
    if (list && k.startsWith('Arrow') && vertical !== (k === 'ArrowLeft' || k === 'ArrowRight')) return;
    const os = optionsOf(n).filter(o => !$.disabled(o)), cur = os.indexOf(selectedOptions(n)[0]);
    const forward = k === 'ArrowDown' || k === (mode.endsWith('-rl') ? 'ArrowLeft' : 'ArrowRight');
    const to = k === 'Home' ? 0 : k === 'End' ? os.length - 1 :
      forward ? Math.min(os.length - 1, cur + 1) : Math.max(0, cur - 1);
    if (to !== cur && os[to]) {
      if (list && !p.modifiers) pickOption(n, os[to]);
      else os[to].selected = true;
      if (list) K.reveal(os[to], {block:'nearest', inline:'nearest', container:'nearest'});
      toggleInput(n);
    }
    return;
  }
  if (n && $.name(n) === 'input' && n.type === 'radio' && MOVE[k]) { const g = radioGroup(n).filter(r => !$.disabled(r)), i = g.indexOf(n), to = g[(i + (k === 'ArrowDown' || k === 'ArrowRight' ? 1 : g.length - 1)) % g.length]; if (to && to !== n) { K.focus(to); to.click(); } return; }
  if (n && $.name(n) === 'input' && n.type === 'range' && (MOVE[k] || k === 'PageUp' || k === 'PageDown')) {
    const old = n.value, lo = minOf(n), hi = Math.max(lo, maxOf(n)), any = lc($.attr(n, 'step') || '') === 'any';
    if (k === 'Home' || k === 'End') n.value = String(k === 'Home' ? lo : hi);
    else {
      const { vertical, reverse, sideways } = sliderAxis(n);
      const left = vertical ? sideways : reverse;
      const up = k === 'PageUp' || k === (vertical && !reverse ? 'ArrowDown' : 'ArrowUp') ||
                 k === (left ? 'ArrowLeft' : 'ArrowRight');
      let by = any ? (hi - lo) / 100 : parseFloat($.attr(n, 'step')) || 1;
      if (k === 'PageUp' || k === 'PageDown') by = Math.max(by, (hi - lo) / 10);
      n.value = String(Math.max(lo, Math.min(hi, Number(n.value) + (up ? by : -by))));
    }
    if (n.value !== old) toggleInput(n);
    return;
  }
  if (n && $.name(n) === 'input' && n.type === 'number' && (k === 'ArrowUp' || k === 'ArrowDown')) { const step = parseFloat($.attr(n, 'step')) || 1, old = n.value; let v = (+old || 0) + (k === 'ArrowUp' ? step : -step); const lo = parseFloat($.attr(n, 'min')), hi = parseFloat($.attr(n, 'max')); if (v < lo) v = lo; if (v > hi) v = hi; n.value = String(v); if (n.value !== old) toggleInput(n); return; }
  const rich = n && !isEditable(n) && MOVE[k] && (richHost(n) || (theSelection.anchorNode && K.richHost(theSelection.anchorNode)));
  if (rich) {
    if (!selRange0()) return;
    const by = k === 'Home' || k === 'End' ? (mod ? 'documentboundary' : 'lineboundary') : k === 'ArrowUp' || k === 'ArrowDown' ? 'line' : mod ? 'word' : 'character';
    theSelection[MOVE_SELECTION](p.modifiers & 8 ? 'extend' : 'move', k === 'ArrowLeft' ? 'left' : k === 'ArrowRight' ? 'right' : k === 'ArrowUp' || k === 'Home' ? 'backward' : 'forward', by, true);
    revealCaret(rich);
    return;
  }
  if (n && isEditable(n) && MOVE[k]) {
    const r = editRange(n), v = rawValue(n), fwd = k === 'ArrowRight' || k === 'ArrowDown' || k === 'End';
    const back = r.dir === 'backward', anchor = back ? r.end : r.start, head = back ? r.start : r.end;
    let to;
    if (k === 'Home') { to = !mod && $.name(n) === 'textarea' ? v.lastIndexOf('\n', head - 1) + 1 : 0; }
    else if (k === 'End') { const e = !mod && $.name(n) === 'textarea' ? v.indexOf('\n', head) : -1; to = e < 0 ? v.length : e; }
    else if (k === 'ArrowUp' || k === 'ArrowDown') { const ls = v.lastIndexOf('\n', head - 1) + 1; if (k === 'ArrowUp') { if (ls === 0) to = 0; else { const ps = v.lastIndexOf('\n', ls - 2) + 1; to = Math.min(ps + head - ls, ls - 1); } } else { const le = v.indexOf('\n', head); if (le < 0) to = v.length; else { const ne = v.indexOf('\n', le + 1); to = Math.min(le + 1 + head - ls, ne < 0 ? v.length : ne); } } }
    else if (!(p.modifiers & 8) && r.start !== r.end) to = fwd ? r.end : r.start;
    else if (p.modifiers & 2) { to = K.wordStep ? K.wordStep(v, head, fwd) : head; }
    else to = characterEdge(v, head, fwd);
    if (p.modifiers & 8) hide(n, SELR, { start: Math.min(anchor, to), end: Math.max(anchor, to), dir: to < anchor ? 'backward' : 'forward' }); else caret(n, to);
    $.touch();
    revealCaret(n, to);
    return;
  }
  if ($.focus() && (isEditable(n) || richHost(n))) return;
  const on = $.focus() || document.documentElement, box = chain(on).find(e => e !== document.body && e !== document.documentElement && /auto|scroll/.test($.style(e, 'overflow-y')));
  const page = (box ? $.metrics(box)[1] : G.innerHeight) * 0.875;
  const dy = { PageDown: page, PageUp: -page, ' ': p.modifiers & 8 ? -page : page, ArrowDown: 40, ArrowUp: -40, End: 1e9, Home: -1e9 }[k], dx = { ArrowLeft: -40, ArrowRight: 40 }[k];
  if (dx || dy) scrollFrom(on, dx || 0, dy || 0);
};
// The element a space went down on.
let spaced = null;
// Whether the page kept the last key that went down from being typed.
let keyHeld = false;
const findAccessKey = (root, want) => {
  const walk = n => {
    for (let c = $.first(n); c; c = $.next(c)) {
      if ($.kind(c) === 1) {
        const ak = $.attr(c, 'accesskey');
        if (ak !== null && !$.disabled(c) && !blocked(c)) {
          for (const tok of ak.trim().split(/\s+/)) {
            if ([...tok].length === 1 && lc(tok) === want) return c;
          }
        }
        const sr = $.shadow(c, false);
        if (sr) { const hit = walk(sr); if (hit) return hit; }
        const hit = walk(c);
        if (hit) return hit;
      }
    }
    return null;
  };
  return walk(root);
};
const activateAccessKey = p => {
  const m = p.modifiers || 0;
  if (!(m & 1) || (m & 4) || !((m & 8) || (m & 2))) return false;
  let ak = p.key && [...p.key].length === 1 ? p.key : '';
  if (!ak && p.code) {
    const km = /^Key([A-Z])$/.exec(p.code) || /^Digit(\d)$/.exec(p.code);
    if (km) ak = km[1];
  }
  if (!ak) return false;
  const el = findAccessKey(document, lc(ak));
  if (!el) return false;
  if (focusable(el, true)) K.focus(el);
  K.click(el, new PointerEvent('click', { bubbles: true, cancelable: true, composed: true, view: G, detail: 0, pointerId: -1 }), true);
  return true;
};
K.key = p => {
  if (dragging && p.key === 'Escape' && (p.type === 'keyDown' || p.type === 'rawKeyDown')) {
    K.externalDrag({type:'dragCancel'});
    K.endDrag({...K.lastMouse, effect:'none'});
    return;
  }
  if (K.lastMouse) K.lastMouse.modifiers = p.modifiers || 0;
  if ((p.type === 'rawKeyDown' || p.type === 'keyDown') &&
      !(p.modifiers & 7) && !/^(Shift|Control|Alt|Meta)$/.test(p.key)) {
    if (p.key !== 'Escape') K.recordActivation();
    K.keyed = true;
    // A keyboard action can reveal the existing focus without moving it.
    const focused = $.focus();
    if (focused && !$.matches(focused, ':focus-visible')) $.focus(focused, true);
  }
  const init = keyInit(p);
  if (p.type === 'char') { if (p.text && !keyHeld) charKey(p, p.text); return; }
  if (p.type === 'keyUp') {
    const t = keyTarget();
    const ok = fire(t, new KeyboardEvent('keyup', init));
    const n = $.focus();
    if (ok && p.key === ' ' && n && spaced === n && ($.name(n) === 'button' || $.name(n) === 'summary' || ($.name(n) === 'input' && !TYPED.includes(n.type) && n.type !== 'range'))) K.click(n, new PointerEvent('click', { bubbles: true, cancelable: true, composed: true, view: G, pointerId: -1 }), true);
    return;
  }
  const on = $.focus();
  if (p.key === ' ') spaced = null;
  keyHeld = !fire(keyTarget(), new KeyboardEvent('keydown', init));
  if (keyHeld) return;
  if (p.key === ' ' && $.focus() === on) spaced = on;
  if (activateAccessKey(p)) { keyHeld = true; return; }
  if (p.text && !(p.modifiers & 6 && p.text !== '\r')) charKey(p, p.text);
  else defaultKey(p);
  for (const c of p.commands || []) if (lc(c).replace(':', '') === 'selectall') selectAll($.focus());
};

// ------------------------------------------------------------------ mouse
let over = null, overChain = [], downAt = null, dragging = null;
K.mx = 0; K.my = 0;
const chain = n => { const out = []; while (n) { if ($.kind(n) === 1) out.push(n); n = $.kind(n) === 11 ? $.hostOf(n) : $.parent(n); } return out; };
const mouseInit = (p, o) => ({ [HIT_PSEUDO]:p[HIT_PSEUDO], bubbles: true, cancelable: true, composed: true, view: G, clientX: Math.floor(p.x), clientY: Math.floor(p.y), screenX: Math.floor(p.x), screenY: Math.floor(p.y), button: { none: 0, left: 0, middle: 1, right: 2, back: 3, forward: 4 }[p.button] || 0, buttons: p.buttons || 0, altKey: !!(p.modifiers & 1), ctrlKey: !!(p.modifiers & 2), metaKey: !!(p.modifiers & 4), shiftKey: !!(p.modifiers & 8), movementX: p.x - K.mx, movementY: p.y - K.my, ...o });
const pointer = (type, p, o) => {
  const init = mouseInit(p);
  // Mouse compatibility events and clicks use integral CSS pixels.
  if (type !== 'click' && type !== 'auxclick' && type !== 'contextmenu') {
    init.clientX = init.screenX = p.x;
    init.clientY = init.screenY = p.y;
  }
  return new PointerEvent(type, { ...init, pointerId:1, pointerType:'mouse', isPrimary:true, pressure:p.buttons ? 0.5 : 0, ...o });
};
// A change of capture takes effect just before the next pointer event.
// hasPointerCapture observes the pending target immediately.
const pointers = new Map();
K.capturePointer = (element,id,action) => {
  if (!$.isNode(element) || $.kind(element) !== 1) throw new TypeError('Illegal invocation');
  const state = pointers.get(id);
  if (action === 'has') return state?.next === element && $.connected(element);
  if (!state && id !== 1) fail('NotFoundError','Unknown pointer');
  if (action === 'set') {
    if (!$.connected(element)) fail('InvalidStateError','Element is disconnected');
    if (state) state.next = element;
  } else if (state?.next === element) state.next = null;
};
const applyCapture = (id,p,end = false) => {
  const state = pointers.get(id);
  if (!state) return null;
  if (end || (state.next && !$.connected(state.next))) state.next = null;
  const {current,next,info} = state;
  if (end) pointers.delete(id);
  if (current !== next) {
    state.current = next;
    if (current) fire($.connected(current) ? current : document, pointer('lostpointercapture',p,info));
    if (next) fire(next,pointer('gotpointercapture',p,info));
  }
  return next;
};
const hover = (t, p) => {
  // A removed target can be reinserted before the next layout. Keep the
  // old entry only if it still belongs to the last surviving ancestor.
  if (over === t && (!over || $.parent(over) === overChain[1])) return;
  const parent = overChain.find((n,i) => i > 0 && $.connected(n));
  const old = over && $.connected(over) && (!parent || $.contains(parent,over)) ? over : null;
  if (old === t && over === t) return;
  p = {...p, button:'none'};
  const a = overChain.filter(n => (old || n !== over) && $.connected(n)), b = chain(t);
  over = t; overChain = b.slice();
  $.hover(t);
  if (old) { fire(old, pointer('pointerout', p, { relatedTarget: t })); fire(old, new MouseEvent('mouseout', mouseInit(p, { relatedTarget: t }))); }
  for (const n of a) if (!b.includes(n)) { fire(n, pointer('pointerleave', p, { bubbles: false, cancelable: false, composed: false, relatedTarget: t })); fire(n, new MouseEvent('mouseleave', mouseInit(p, { bubbles: false, cancelable: false, composed: false, relatedTarget: t }))); }
  if (t) { fire(t, pointer('pointerover', p, { relatedTarget: old })); fire(t, new MouseEvent('mouseover', mouseInit(p, { relatedTarget: old }))); }
  for (const n of b.reverse()) if (!a.includes(n)) { fire(n, pointer('pointerenter', p, { bubbles: false, cancelable: false, composed: false, relatedTarget: old })); fire(n, new MouseEvent('mouseenter', mouseInit(p, { bubbles: false, cancelable: false, composed: false, relatedTarget: old }))); }
};
class DataTransferItem { constructor(kind, type, v) { hide(this, 'kind', kind); hide(this, 'type', type); hide(this, '_v', v); } getAsString(f) { if (this.kind === 'string') setTimeout(() => f(this._v), 0); } getAsFile() { return this.kind === 'file' ? this._v : null; } webkitGetAsEntry() { return null; } }
tag(DataTransferItem, 'DataTransferItem');
class DataTransferItemList {
  constructor(d) { hide(this, '_t', d); hide(this, '_l', []); }
  get length() { return this._l.length; }
  add(v, type) {
    if (this._t._external) return null;
    const file = isWebFile(v);
    if (!file && this._l.some(i => i.kind === 'string' && i.type === lc(type))) fail('NotSupportedError', `Failed to execute 'add' on 'DataTransferItemList': An item already exists for type '${lc(type)}'.`);
    const i = file ? new DataTransferItem('file', v.type, v) : new DataTransferItem('string', lc(type), str(v));
    this[this._l.push(i) - 1] = i;
    hide(this._t, '_files', null);
    return i;
  }
  remove(n) {
    if (this._t._external) fail('InvalidStateError', 'The data store is read-only.');
    this._reset(this._l.filter((_, i) => i !== n));
  }
  clear() { if (!this._t._external) this._reset([]); }
  _reset(l) { for (let i = 0; i < this._l.length; i++) delete this[i]; hide(this, '_l', l); hide(this._t, '_files', null); l.forEach((x, i) => { this[i] = x; }); }
  [Symbol.iterator]() { return this._l[Symbol.iterator](); }
}
tag(DataTransferItemList, 'DataTransferItemList');
const dataType = t => ((t = lc(str(t))) === 'text' ? 'text/plain' : t === 'url' ? 'text/uri-list' : t);
class DataTransfer {
  constructor() { hide(this, 'items', new DataTransferItemList(this)); this.dropEffect = 'none'; this.effectAllowed = 'none'; }
  get types() { const l = this.items._l; return [...l.filter(i => i.kind === 'string').map(i => i.type), ...(l.some(i => i.kind === 'file') ? ['Files'] : [])]; }
  get files() { if (!this._files) hide(this, '_files', fileList(this.items._l.filter(i => i.kind === 'file').map(i => i._v))); return this._files; }
  getData(t) { const i = this.items._l.find(x => x.kind === 'string' && x.type === dataType(t)); return i ? i._v : ''; }
  setData(t, v) { if (this._external) return; t = dataType(t); this.items._reset(this.items._l.filter(i => i.kind !== 'string' || i.type !== t)); this.items.add(v, t); }
  clearData(t) { if (this._external) return; if (t === undefined) hide(this, '_cleared', true); this.items._reset(this.items._l.filter(i => i.kind !== 'string' || (t !== undefined && i.type !== dataType(t)))); }
  setDragImage() {}
}
tag(DataTransfer, 'DataTransfer');
// CDP can bring a drag from outside the page. A different DataTransfer
// goes with each event. Only drop exposes the source text to the page.
let dragTarget = null;
const dragAllowed = {
  0:'none', 1:'copy', 2:'link', 3:'copyLink', 16:'move', 17:'copyMove', 18:'linkMove', 19:'all'
};
K.externalDrag = p => {
  const {type, data} = p;
  if (type === 'dragCancel') { dragTarget = null; return; }
  const ops = data.dragOperationsMask & 19;
  const preferred = ops & 1 ? 'copy' : ops & 2 ? 'link' : ops & 16 ? 'move' : 'none';
  const send = (target, name, related = null, effect = preferred) => {
    const dt = new DataTransfer();
    dt.effectAllowed = dragAllowed[ops];
    dt.dropEffect = effect;
    for (const item of data.items) dt.setData(item.mimeType, name === 'drop' ? item.data : '');
    hide(dt, '_external', true);
    // An unaccepted drop exits the drag with no keyboard state.
    const init = name === 'dragleave' && !related ? { ...p, modifiers:0 } : p;
    const ev = new DragEvent(name, mouseInit(init, {dataTransfer:dt, relatedTarget:related, cancelable:name !== 'dragleave'}));
    const accepted = !fire(target,ev);
    dt.items._reset([]);
    return accepted ? dt.dropEffect : 'none';
  };
  const target = type === 'leaveFrame' ? null : K.hitTest(p.x,p.y);
  if (target !== dragTarget) {
    const replaced = !!dragTarget;
    if (target) send(target,'dragenter',dragTarget);
    if (dragTarget) send(dragTarget,'dragleave',target,'none');
    dragTarget = target;
    if (type !== 'drop') return;
    // A replacement under the pointer never accepted the previous drag.
    if (replaced) {
      dragTarget = null;
      if (target) send(target,'dragleave',null,'none');
      return 'none';
    }
  }
  if (!target) return;
  const effect = send(target,'dragover');
  if (type !== 'drop') return;
  dragTarget = null;
  if (({copy:1,link:2,move:16}[effect] || 0) & ops) {
    send(target,'drop',null,effect);
    return effect;
  }
  if ($.connected(target)) send(target,'dragleave',null,'none');
  return 'none';
};
// Keep the writable store local to dragstart. The host can route its text
// snapshot across frame boundaries using the same path as an external drag.
const startDrag = (el, at, p) => {
  const dt = new DataTransfer();
  dt.effectAllowed = 'uninitialized';
  if ($.name(el) === 'a' && el.href) {
    dt.setData('text/uri-list',el.href);
    dt.setData('text/plain',el.href);
  }
  if (!fire(el,new DragEvent('dragstart',mouseInit({...p,x:at.x,y:at.y},{dataTransfer:dt})))) return;
  const mask = Object.keys(dragAllowed).find(k => dragAllowed[k] === dt.effectAllowed);
  const items = dt.items._l.filter(i => i.kind === 'string').map(i => ({mimeType:i.type,data:i._v}));
  const data = {items, dragOperationsMask:mask === undefined ? 19 : +mask};
  dragging = {el, data, allowed:mask === undefined ? 'uninitialized' : dt.effectAllowed};
  dt.items._reset([]);
  hide(dt,'_external',true);
  downAt = selecting = null;
  letGo();
  fire(over || el, pointer('pointercancel',{x:0,y:0},{cancelable:false}));
  applyCapture(1,p,true);
  quiet = false;
  return data;
};
const dragSource = (d, type, p) => {
  const dt = new DataTransfer();
  dt.effectAllowed = d.allowed;
  dt.dropEffect = p.effect || 'none';
  for (const item of d.data.items) dt.setData(item.mimeType,'');
  hide(dt,'_external',true);
  fire(d.el, new DragEvent(type,mouseInit(p,{dataTransfer:dt,cancelable:type !== 'dragend'})));
  dt.items._reset([]);
};
K.endDrag = p => {
  const d = dragging;
  dragging = null;
  if (d) dragSource(d,'dragend',p);
};
// Selecting with the mouse: from where, in a control or text.
let selecting = null;
// Whether the page prevented the mouse's events, of the pointer that's down.
let quiet = false;
// Whether the last press was dragged from.
let dragged = false;
// Whether user-select keeps an element's text from being selected.
const unselectable = e => { for (; e; e = $.kind(e) === 11 ? $.hostOf(e) : $.parent(e)) { if ($.kind(e) !== 1) continue; const v = $.style(e, 'user-select'); if (richHost(e) === e) return false; if (v === 'none') return true; if (v !== 'auto' && v !== '') return false; } return false; };
// The text nearest to a point in the box an element is in, or one around that.
const textAt = (t, x, y, out) => {
  for (let e = t; e; e = $.kind(e) === 11 ? $.hostOf(e) : $.parent(e)) {
    if ($.kind(e) !== 1) continue;
    if (/^(inline|contents)$/.test($.style(e, 'display'))) continue;
    const c = $.caretAt(x, y, e);
    if (c) return c;
    if (e === out) return null;
  }
  return null;
};
// The word, or the whole block's text, around a place in a text node.
const wordAt = (n, o) => {
  const s = $.data(n), kind = c => (/[\p{L}\p{N}_]/u.test(c) ? 1 : /\s/.test(c) ? 2 : 3);
  if (!s) return [0, 0];
  const i = Math.min(o, s.length - 1), k = kind(s[i]);
  let a = i, z = i + 1;
  while (a > 0 && kind(s[a - 1]) === k) a--;
  while (z < s.length && kind(s[z]) === k) z++;
  return [a, z];
};
// A list of options or a slider being worked with the mouse.
let working = null;
const isList = n => $.name(n) === 'select' && $.ns(n) === 0 && (n.multiple || n.size > 1);
const chosen = n => optionsOf(n).map(o => (selectedOptions(n).includes(o) ? 1 : 0)).join('');
const grabList = (n, t, p) => {
  const o = $.closest($.kind(t) === 1 ? t : $.parent(t), 'option');
  if (!o || $.disabled(o)) return;
  const l = optionsOf(n), i = l.indexOf(o), from = n[LAST] === undefined ? i : n[LAST];
  working = { list: n, was: chosen(n), at: i, keep: l.map(x => x.selected), only: !(n.multiple && p.modifiers & 6) };
  if (n.multiple && p.modifiers & 8) { working.at = from; }
  else {
    hide(n, LAST, i);
    if (n.multiple && p.modifiers & 6) { o.selected = !o.selected; working.keep[i] = o.selected; working.put = o.selected; return; }
  }
  dragList(t);
};
const dragList = t => {
  const n = working.list, o = $.closest($.kind(t) === 1 ? t : $.parent(t), 'option');
  if (!o || selectOf(o) !== n || $.disabled(o)) return;
  const l = optionsOf(n), i = l.indexOf(o);
  if (!n.multiple) { if (!o.selected) o.selected = true; return; }
  const a = Math.min(i, working.at), z = Math.max(i, working.at);
  l.forEach((x, k) => { const on = $.disabled(x) ? x.selected : k >= a && k <= z ? working.only || working.put : working.only ? false : working.keep[k]; if (x.selected !== on) x.selected = on; });
};
const LAST = $.symbol('the option last pressed');
// Slider values start at inline-start. Sideways-lr runs bottom to top in LTR.
const sliderAxis = n => {
  const mode = $.style(n, 'writing-mode'), sideways = mode === 'sideways-lr';
  return { vertical: mode !== 'horizontal-tb', reverse: ($.style(n, 'direction') === 'rtl') !== sideways, sideways };
};
const sliderPoint = (n, p) => {
  const r = n.getBoundingClientRect(), { vertical, reverse } = sliderAxis(n);
  const pos = vertical ? p.y - r.y : p.x - r.x;
  const length = vertical ? r.height : r.width;
  return { at: (reverse ? length - pos : pos) - 8, travel: Math.max(0, length - 16) };
};
const slide = p => {
  const n = working.slider, { at, travel } = sliderPoint(n, p);
  const f = travel ? at / travel : 0;
  const lo = minOf(n), hi = Math.max(lo, maxOf(n)), old = n.value;
  n.value = String(lo + Math.max(0, Math.min(1, f)) * (hi - lo));
  if (n.value !== old) fire(n, new Event('input', { bubbles: true, composed: true }));
};
const grabSlider = (n, p) => {
  const { at, travel } = sliderPoint(n, p), lo = minOf(n), hi = Math.max(lo, maxOf(n));
  const f = hi > lo ? (Number(n.value) - lo) / (hi - lo) : 0;
  const off = at - f * travel;
  working = { slider: n, was: n.value };
  // Pressing inside the thumb keeps its value until the pointer moves.
  if (Math.abs(off) > 8) slide(p);
};
const letGo = () => {
  const w = working;
  working = null;
  if (!w) return;
  if (w.slider) { if (w.slider.value !== w.was) fireSimple(w.slider, 'change', true); }
  else if (chosen(w.list) !== w.was) toggleInput(w.list);
};
const press = (t, f, p, n) => {
  if (f && !$.disabled(f) && isList(f)) { grabList(f, t, p); return; }
  if (f && !$.disabled(f) && $.name(f) === 'input' && f.type === 'range') { grabSlider(f, p); return; }
  selecting = null;
  if (n > 1 && dragged) n = 1;
  dragged = false;
  if (f && isEditable(f)) {
    const at = $.caretAt(p.x, p.y, f), v = f.value, o = at ? Math.min(at[1], v.length) : v.length;
    if ((p.modifiers & 8) && f[SELR]) { const r = f[SELR], from = r.dir === 'backward' ? r.end : r.start; setSelRange(f, Math.min(from, o), Math.max(from, o), o < from ? 'backward' : 'forward'); selecting = { control: f, at: from }; }
    else if (n === 2 && v) {
      let a = o, z = o;
      const k = /\w/.test(v[o] || v[o - 1] || '') ? /\w/ : /\S/;
      while (a > 0 && k.test(v[a - 1])) a--;
      while (z < v.length && k.test(v[z])) z++;
      caret(f, a, z); selectLater(f);
    } else if (n >= 3) {
      const area = $.name(f) === 'textarea', nl = area ? v.indexOf('\n', o) : -1;
      caret(f, area ? v.lastIndexOf('\n', o - 1) + 1 : 0, nl < 0 ? v.length : nl + 1); selectLater(f);
    } else { caret(f, o); selecting = { control: f, at: o }; }
    selectionMoved();
    return;
  }
  const e = $.kind(t) === 1 ? t : $.parent(t);
  if (!e || $.closest(e, 'button, select, input, textarea')) return;
  if (unselectable(e)) { if (selRange0() && !richHost(e)) selected(theSelection, null); return; }
  if (!richHost(e) && $.closest(e, 'a[href]')) return;
  K.lastSelControl = null;
  const host = f && richHost(f);
  if (!host && /^(img|canvas|video|audio|iframe|object|embed|svg)$/.test($.name(e))) { if (selRange0()) selected(theSelection, null); return; }
  const at = textAt(e, p.x, p.y, host), more = (p.modifiers & 8) && !$.closest(e, 'a[href]');
  if (!at) {
    if (host) { const r = new Range(); r.selectNodeContents(host); r.collapse(false); selected(theSelection, r); }
    else if (selRange0()) selected(theSelection, null);
    return;
  }
  if (!fire(at[0], new Event('selectstart', { bubbles: true, cancelable: true, composed: true }))) return;
  if (more && selRange0()) theSelection.extend(at[0], at[1]);
  else if (n === 2) { const [a, z] = wordAt(at[0], at[1]); selectFrom(theSelection, at[0], a, at[0], z); theSelection[SEL].dir = 'none'; }
  else if (n >= 3) {
    let b = $.parent(at[0]);
    while ($.parent(b) && $.kind($.parent(b)) === 1 && /^(inline|contents)$/.test($.style(b, 'display'))) b = $.parent(b);
    selectFrom(theSelection, b, 0, b, $.kids(b, false).length);
    theSelection[SEL].dir = 'none';
  } else selectFrom(theSelection, at[0], at[1], at[0], at[1]);
  selecting = { host };
};
const dragSelect = (t, p) => {
  dragged = true;
  if (selecting.control) {
    const f = selecting.control, at = $.caretAt(p.x, p.y, f);
    if (at) setSelRange(f, Math.min(at[1], selecting.at), Math.max(at[1], selecting.at), at[1] < selecting.at ? 'backward' : 'forward');
    return;
  }
  const e = $.kind(t) === 1 ? t : $.parent(t);
  if (!e || !selRange0() || (!selecting.host && unselectable(e))) return;
  const at = selecting.host && !$.contains(selecting.host, e) ? $.caretAt(p.x, p.y, selecting.host) : textAt(e, p.x, p.y, selecting.host);
  if (at && (at[0] !== theSelection.focusNode || at[1] !== theSelection.focusOffset)) theSelection.extend(at[0], at[1]);
};
// Scrolls what is around an element that can still go that way: a box, the
// document, or what is around the frame it is in.
const scrollFrom = (t, dx, dy, gesture) => {
  for (const n of chain(t)) {
    const root = n === document.documentElement, m = $.metrics(n);
    if (!root && (n === document.body || !/auto|scroll/.test($.style(n, 'overflow-y') + $.style(n, 'overflow-x')))) continue;
    if (root && visual.scale > 1) {
      const [vw, vh] = $.viewport(true);
      const maxX = Math.max(0, vw - vw / visual.scale), maxY = Math.max(0, vh - vh / visual.scale);
      const nx = Math.max(0, Math.min(maxX, visual.x + dx));
      const ny = Math.max(0, Math.min(maxY, visual.y + dy));
      const usedX = nx - visual.x, usedY = ny - visual.y;
      if (usedX || usedY) {
        visual.x = nx; visual.y = ny;
        dx -= usedX; dy -= usedY;
        if (gesture) gesture.vvScrolled = true;
        fireSimple(G.visualViewport, 'scroll');
        if (!gesture) setTimeout(() => fireSimple(G.visualViewport, 'scrollend'), 0);
      }
      if (!dx && !dy) return;
    }
    const down = root ? vp()[3] : m[6], right = root ? vp()[2] : m[7], tall = root ? vp()[1] : m[1], wide = root ? vp()[0] : m[0];
    const x0 = m[10] || 0, y0 = m[11] || 0;
    const y = dy > 0 ? down - y0 + tall < m[5] - 1 : dy < 0 && down > y0, x = dx > 0 ? right - x0 + wide < m[4] - 1 : dx < 0 && right > x0;
    if (!x && !y && !(root && !K.inFrame)) {
      const css = getComputedStyle(n);
      if (/^(none|contain)$/.test(css.overscrollBehaviorX)) dx = 0;
      if (/^(none|contain)$/.test(css.overscrollBehaviorY)) dy = 0;
      if (!dx && !dy) return;
      continue;
    }
    if (root) K.scroll(document, vp()[2] + dx, vp()[3] + dy,gesture);
    else K.scroll(n, m[7] + dx, m[6] + dy,gesture);
    return;
  }
  if (K.inFrame) $.post('scrollOn', JSON.stringify({ dx, dy }));
};
let wheelTxn = null;
K.wheelActive = false;
const clearWheelTxn = () => { if (wheelTxn) { clearTimeout(wheelTxn.timer); wheelTxn = null; K.wheelActive = false; } };
K.frameHover = (target,p) => {
  K.lastMouse = target ? p : null;
  hover(target,p);
};
K.rehit = () => {
  const p = K.lastMouse;
  if (p && !pointers.get(1)?.next && !dragging && !working && !selecting) hover(K.hitTest(p.x,p.y), p);
};
K.mouse = (p, hosted = false) => {
  if (p.type !== 'mouseWheel') K.lastMouse = p;
  const captured = p.type !== 'mouseWheel' && applyCapture(1,p);
  const hit = captured || (working && working.slider && p.type !== 'mousePressed' && $.connected(working.slider) && working.slider) || K.hitTest(p.x, p.y, true) || document.documentElement;
  const t = Array.isArray(hit) ? hit[0] : hit;
  if (hit !== t) p[HIT_PSEUDO] = getPseudo(t,['','::before','::after','::marker'][hit[1]]);
  if (p.type === 'mouseMoved') {
    if (wheelTxn && (p.x !== wheelTxn.x || p.y !== wheelTxn.y)) clearWheelTxn();
    if (dragging) {
      dragSource(dragging,'drag',p);
      if (!hosted) K.externalDrag({...p,type:'dragOver',data:dragging.data});
      K.mx = p.x; K.my = p.y;
      return;
    }
    const up = chain(t);
    hover(t, p);
    const at = up.find(n => $.connected(n)) || document.documentElement;
    fire(at, pointer('pointermove', p)); if (!quiet) fire(at, new MouseEvent('mousemove', mouseInit(p)));
    if (downAt && (p.buttons & 1) && !downAt.tried && Math.abs(p.x-downAt.x) + Math.abs(p.y-downAt.y) > 3) {
      downAt.tried = true;
      const el = chain(downAt.t).find(K.draggable);
      const data = el && $.connected(el) && startDrag(el,downAt,p);
      if (data) {
        dragSource(dragging,'drag',p);
        K.mx = p.x; K.my = p.y;
        if (hosted) return data;
        K.externalDrag({...p,type:'dragEnter',data});
        return;
      }
    }
    if (working && (p.buttons & 1)) { if (working.slider) slide(p); else dragList(t); }
    else if (selecting && (p.buttons & 1)) dragSelect(t, p);
  } else if (p.type === 'mousePressed') {
    K.recordActivation();
    hover(t, p);
    const n = p.clickCount || 1;
    downAt = { t, x: p.x, y: p.y };
    K.keyed = false; K.moused = true;
    pointers.set(1,{current:null,next:null,info:{cancelable:false}});
    quiet = !fire(t, pointer('pointerdown', p));
    lightDown(t, p);
    const ok = !quiet && fire(t, new MouseEvent('mousedown', mouseInit(p, { detail: n })));
    if (!ok) downAt.tried = true;
    if (ok) {
      let f = t;
      while (f && !($.kind(f) === 1 && focusable(f))) f = $.kind(f) === 11 ? $.hostOf(f) : $.parent(f);
      const lab = !f && $.closest(t, 'label');
      if (!lab) K.focus(f || null, { mouse: true });
      const { button } = mouseInit(p);
      if (button === 0) press(t, f, p, n);
      else if (button < 3 && f && !isEditable(f) && richHost(f) && (!selRange0() || selRange0().collapsed || p.modifiers & 8)) press(t, f, p, 1);
    }
    if (p.button === 'right') fire(t, pointer('contextmenu', p));
  } else if (p.type === 'mouseReleased') {
    K.recordActivation();
    if (dragging) {
      const effect = K.externalDrag({...p,type:'drop',data:dragging.data});
      K.endDrag({...p,effect});
      K.mx = p.x; K.my = p.y;
      return;
    }
    const n = p.clickCount === undefined ? 1 : p.clickCount;
    selecting = null;
    hover(t, p);
    fire(t, pointer('pointerup', p)); lightUp(t, p); if (!quiet) fire(t, new MouseEvent('mouseup', mouseInit(p, { detail: n })));
    applyCapture(1,p,true);
    letGo();
    quiet = false;
    const d = downAt;
    downAt = null;
    if (d && n > 0 && $.connected(t)) {
      const ds = chain(d.t), c = chain(t).find(x => ds.includes(x));
      if (c) {
        if (p.button === 'left' || p.button === undefined) {
          K.click(c, pointer('click', p, { detail: n, pressure: 0 }), true);
          if (n === 2 && $.connected(c)) fire(c, new MouseEvent('dblclick', mouseInit(p, { detail: n })));
        } else fire(c, pointer('auxclick', p, { detail: n }));
      }
    }
  } else if (p.type === 'mouseWheel') {
    let wt = t;
    if (wheelTxn && wheelTxn.x === p.x && wheelTxn.y === p.y && $.connected(wheelTxn.target) &&
        $.rects(wheelTxn.target).length > 0 && !/^(none|contents)$/.test($.style(wheelTxn.target, 'display'))) {
      wt = wheelTxn.target;
    } else {
      clearWheelTxn();
      wheelTxn = { target: wt, x: p.x, y: p.y, timer: 0 };
      K.wheelActive = true;
    }
    clearTimeout(wheelTxn.timer);
    wheelTxn.timer = setTimeout(() => { wheelTxn = null; K.wheelActive = false; }, 500);
    // The transaction target remains fixed while the hit can change as
    // the content scrolls underneath the pointer.
    if (!fire(wt, new WheelEvent('wheel', mouseInit(p, { relatedTarget: t, deltaX: p.deltaX || 0, deltaY: p.deltaY || 0 })))) return;
    let dx = p.deltaX || 0, dy = p.deltaY || 0;
    scrollFrom(wt, dx, dy);
  }
  K.mx = p.x; K.my = p.y;
};
K.wheelNodeRemoved = node => { if (wheelTxn && $.contains(node, wheelTxn.target)) clearWheelTxn(); };
// CDP can send just one changed contact or a complete set. Keep the hit
// target from touchstart even if the contact moves over another element.
const touchEvent = (g, type, t, changed) => {
  const all = Array.from(g.points.values(),q => q.contact);
  return fire(t,new TouchEvent(type,{
    bubbles:true,cancelable:type !== 'touchcancel',composed:true,
    touches:all,targetTouches:Array.from(g.points.values()).filter(q => q.t === t).map(q => q.contact),
    changedTouches:changed
  }));
};
const contact = (id, t, pt) => new Touch({
  identifier:id, target:t, clientX:pt.x, clientY:pt.y, pageX:pt.x+G.scrollX, pageY:pt.y+G.scrollY,
  screenX:pt.x, screenY:pt.y, radiusX:pt.radiusX ?? 1, radiusY:pt.radiusY ?? 1,
  rotationAngle:pt.rotationAngle ?? 0, force:pt.force ?? 1
});
const touchPointer = (q,type) => {
  const id = q.pointerId;
  const p = {x:q.x,y:q.y,buttons:type === 'pointerdown' || type === 'pointermove' ? 1 : 0};
  const info = {pointerType:'touch',pointerId:id,isPrimary:q.primary};
  let target = q.t;
  if (type === 'pointerdown') {
    pointers.set(id,{current:null,next:target,info:{...info,cancelable:false}});
  } else target = applyCapture(id,p) || target;
  fire(target, pointer(type,p,info));
  if (!p.buttons) applyCapture(id,p,true);
};
const finishPan = g => {
  K.touching = null;
  if (g.vvScrolled) fireSimple(G.visualViewport, 'scrollend');
  for (const n of g.scrolled) {
    const root = n === document, metrics = root ? null : $.metrics(n);
    K.scroll(n,root ? G.scrollX : metrics[7],root ? G.scrollY : metrics[6]);
    if (!scrollPending.has(n)) setTimeout(() => fireSimple(n,'scrollend',root), g.vvScrolled ? 1 : 0);
  }
};
K.touch = p => {
  const pts = p.touchPoints || [];
  if (!K.touching && p.type === 'touchStart' && pts.length)
    K.touching = {points:new Map(),scrolled:new Set(),multi:false,next:2,pinchDist:0,pinching:false,vvScrolled:false};
  const g = K.touching;
  if (!g) return;
  if (p.type === 'touchStart') {
    for (let i=0;i<pts.length;i++) {
      const pt = pts[i], id = pt.id ?? i;
      if (g.points.has(id)) continue;
      const t = K.hitTest(pt.x,pt.y) || document.documentElement;
      if (g.points.size) g.multi = true;
      const q = {t,x:pt.x,y:pt.y,moved:false,panX:true,panY:true,
        contact:contact(id,t,pt),primary:!g.multi,pointerId:g.next++};
      g.points.set(id,q);
      for (const n of chain(t)) {
        const action = getComputedStyle(n).touchAction;
        if (action === 'none' || action === 'pan-y') q.panX = false;
        if (action === 'none' || action === 'pan-x') q.panY = false;
        if (/auto|scroll/.test($.style(n,'overflow-y') + $.style(n,'overflow-x'))) break;
      }
      touchPointer(q,'pointerdown');
      if (q.primary) lightDown(t,pt);
      q.allowed = touchEvent(g,'touchstart',t,[q.contact]);
    }
    if (g.points.size === 2) {
      const [a, b] = [...g.points.values()];
      g.pinchDist = Math.hypot(a.x - b.x, a.y - b.y);
    }
  } else if (p.type === 'touchMove') {
    const changed = [], targets = new Set();
    const beforeX = visual.x, beforeY = visual.y;
    let dx = 0, dy = 0, single;
    for (let i=0;i<pts.length;i++) {
      const pt = pts[i], id = pt.id ?? i, q = g.points.get(id);
      if (!q || (q.x === pt.x && q.y === pt.y)) continue;
      dx = q.x-pt.x; dy = q.y-pt.y;
      // Subtract the drag threshold once, only for a single-finger pan.
      if (!g.multi && !q.moved && (q.panX || q.panY)) {
        const distance = Math.sqrt(dx*dx+dy*dy);
        if (distance <= 15) continue;
        dx *= 1-15/distance;
        dy *= 1-15/distance;
      }
      if (!q.panX) dx = 0;
      if (!q.panY) dy = 0;
      q.moved = true; q.x = pt.x; q.y = pt.y;
      q.contact = contact(id,q.t,pt);
      if (!q.canceled) touchPointer(q,'pointermove');
      targets.add(q.t);
      changed.push(q.contact);
      if (!g.multi) single = q;
    }
    let allAllowed = true;
    for (const t of targets) if (!touchEvent(g,'touchmove',t,changed)) { allAllowed = false; if (single) single.allowed = false; }
    if (g.points.size === 2 && allAllowed && !p.noPinch) {
      const [a, b] = [...g.points.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      if (g.pinchDist > 0 && dist > 0 && a.allowed && b.allowed) {
        let base = g.pinchDist;
        if (!g.pinching) {
          const diff = dist - base;
          if (Math.abs(diff) <= 30) base = 0;
          else { g.pinching = true; base += diff > 0 ? 30 : -30; }
        }
        if (base > 0 && Math.abs(dist - base) >= 1) {
          const factor = dist / base;
          g.pinchDist = dist;
          const scale = Math.max(1, Math.min(4, visual.scale * factor));
          const [width, height] = vp();
          // Contacts are in layout coordinates. Apply the zoom around
          // their midpoint relative to the visible corner exactly once.
          const mx = (a.x + b.x) / 2 - visual.x, my = (a.y + b.y) / 2 - visual.y;
          const shift = 1 - visual.scale / scale;
          const clamp = (offset, anchor, size) => Math.max(0, Math.min(size - size / scale, offset + Math.round(anchor * shift)));
          const left = clamp(visual.x, mx, width), top = clamp(visual.y, my, height);
          const resized = scale !== visual.scale, moved = left !== visual.x || top !== visual.y;
          visual.scale = scale;
          K.zoomScale = scale; visual.x = left; visual.y = top;
          if (resized) fireSimple(G.visualViewport, 'resize');
          if (moved) { g.vvScrolled = true; fireSimple(G.visualViewport, 'scroll'); }
        }
      }
    }
    if (single?.allowed && (dx || dy)) {
      if (!single.canceled) touchPointer(single,'pointercancel');
      single.canceled = true;
      scrollFrom(single.t,dx,dy,g);
    }
    // The next CDP contact is relative to the new visible corner. Keep
    // the drag delta independent of the pan that this move just caused.
    if (visual.x !== beforeX || visual.y !== beforeY) for (const q of g.points.values()) {
      q.x += visual.x - beforeX;
      q.y += visual.y - beforeY;
    }
  } else if (p.type === 'touchCancel') {
    const changed = [], targets = new Set();
    for (const q of g.points.values()) {
      if (!q.canceled) touchPointer(q,'pointercancel');
      targets.add(q.t);
      changed.push(q.contact);
    }
    g.points.clear();
    for (const t of targets) touchEvent(g,'touchcancel',t,changed);
    finishPan(g);
  } else if (p.type === 'touchEnd') {
    const ids = pts.length ? pts.map((pt,i) => pt.id ?? i) : Array.from(g.points.keys());
    for (const id of ids) {
      const q = g.points.get(id);
      if (!q) continue;
      g.points.delete(id);
      if (!q.canceled) touchPointer(q,'pointerup');
      if (q.primary) lightUp(q.t,q);
      const ok = touchEvent(g,'touchend',q.t,[q.contact]);
      if (ok && q.allowed && !g.multi && !q.moved) {
        const b = { x:q.x, y:q.y, button:'left', clickCount:1 };
        K.mouse({...b,type:'mousePressed',buttons:1});
        K.mouse({...b,type:'mouseReleased',buttons:0});
      }
    }
    if (!g.points.size) finishPan(g);
  }
};
K.setFiles = (n, files) => { hide(n, FILES, files.map(f => makeFile(f.bytes, f.name, f.type || '', Date.now(), f.path))); toggleInput(n); };
// A desktop pinch is cancellable at the anchor. Deliver one wheel
// update and finish the gesture synchronously, without a momentum phase.
K.viewportZoom = ({x=0, y=0, factor, absolute, touch, read}) => {
  if (read) return visual;
  if (touch) {
    // Match the desktop touch path. The page handles two contacts,
    // without automatically turning their motion into desktop zoom.
    if (K.touching) return visual;
    const points = dist => [-1,1].map((sign,id) => ({id,x:visual.x+x,y:visual.y+y+sign*dist}));
    const start = 40 / Math.max(1,factor);
    K.touch({type:'touchStart',touchPoints:points(start)});
    K.touch({type:'touchMove',touchPoints:points(start*factor),noPinch:true});
    K.touch({type:'touchEnd',touchPoints:[]});
    return visual;
  }
  const scale = Math.max(1, Math.min(4, absolute ?? visual.scale * factor));
  const [width,height] = vp();
  if (factor !== undefined) {
    const at = { x:visual.x+x, y:visual.y+y, modifiers:2 };
    const t = K.hitTest(at.x,at.y) || document.documentElement;
    if (!fire(t,new WheelEvent('wheel',mouseInit(at,{deltaY:-100*Math.log(factor)})))) return visual;
  }
  const shift = 1 - visual.scale / scale;
  const clamp = (offset, anchor, size) => Math.max(0, Math.min(
    size - size/scale, offset + Math.round(anchor * shift)));
  const left = clamp(visual.x,x,width), top = clamp(visual.y,y,height);
  const resized = scale !== visual.scale, moved = left !== visual.x || top !== visual.y;
  visual.scale = scale;
  K.zoomScale = scale;
  visual.x = left;
  visual.y = top;
  if (resized) fireSimple(G.visualViewport,'resize');
  if (moved) fireSimple(G.visualViewport,'scroll');
  return visual;
};
K.resized = () => { fireSimple(G, 'resize'); K.frame(); };
// What comes through these is the user's doing: Event Timing measures it.
K.key = K.userInput(K.key, true);
for (const name of ['mouse', 'touch', 'insertText', 'composition', 'externalDrag', 'endDrag']) if (K[name]) K[name] = K.userInput(K[name]);
