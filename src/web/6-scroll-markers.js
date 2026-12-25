// --------------------------------------------- scroll markers and buttons
// A scroll container can show buttons, and a group with a marker for each
// thing in it. The engine has nodes for them that pages never see: events go
// to the element they belong to. Links can act as markers too.
const PART_GROUP = 11, PART_BUTTON = 12, PART_COLUMN = 14;
const MARK_NONE = 0, MARK_BEFORE = 1, MARK_CURRENT = 2, MARK_AFTER = 3, MARK_DISABLED = 4;
const WAY_UP = 0, WAY_DOWN = 1, WAY_LEFT = 2, WAY_RIGHT = 3;
const HIT_PART = $.symbol('hit part');
const isScroller = n => $.kind(n) === 1 && $.scrollParts(n, true);
// Where a scroll container is, or soon will be, and how far it can go.
const scrollPlace = el => {
  const root = el === document.documentElement, t = root ? document : el;
  const m = $.metrics(el, 'scrollport');
  const now = root ? [G.scrollX, G.scrollY] : [m[7], m[6]];
  const job = scrollMotions.get(t), min = [m[10] || 0, m[11] || 0];
  const origin = root ? [m[3], m[2]] : (r => [r[0] + m[3], r[1] + m[2]])($.rect(el));
  return {
    now, at: job ? [job.x, job.y] : now, min, max: [min[0] + m[4] - m[0], min[1] + m[5] - m[1]],
    port: [m[0], m[1]], origin
  };
};
// Where the columns of an element are on the page, by their number.
const columnRects = n => {
  const css = getComputedStyle(n), px = v => parseFloat(v) || 0;
  const r = $.rect(n), m = $.metrics(n, 'scrollport'), down = css.writingMode.startsWith('vertical');
  const side = down ? ['paddingTop', 'paddingBottom'] : ['paddingLeft', 'paddingRight'];
  const room = m[down ? 1 : 0] - px(css[side[0]]) - px(css[side[1]]);
  const gap = css.columnGap === 'normal' ? px(css.fontSize) : css.columnGap.endsWith('%') ? room * px(css.columnGap) / 100 : px(css.columnGap);
  let many = parseInt(css.columnCount) || 0;
  const wide = px(css.columnWidth);
  if (wide) { const fits = Math.max(1, Math.floor((room + gap) / (wide + gap) + 1e-4)); many = many ? Math.min(many, fits) : fits; }
  many ||= 1;
  const size = Math.max(0, (room + gap) / many - gap);
  const back = css.direction === 'rtl', at = down ? 1 : 0;
  const box = [r[0] + m[3] - (isScroller(n) ? m[7] : 0), r[1] + m[2] - (isScroller(n) ? m[6] : 0), m[0], m[1]];
  const first = box[at] + px(css[side[0]]) + (back ? room - size : 0);
  box[at + 2] = size;
  return i => { const r = box.slice(); r[at] = first + (back ? -i : i) * (size + gap); return r; };
};
// What a marker or link scrolls to: an element, and maybe a column of it.
const markerTarget = part => {
  const info = $.partInfo(part), el = $.parent(part);
  return info[0] === PART_COLUMN ? { el, column: info[1], area: () => columnRects(el)(info[1]) } : { el };
};
const linkTarget = (a, plain) => {
  const href = $.attr(a, 'href');
  if (href === null) return null;
  let raw = href.slice(1);
  if (href[0] !== '#' || !plain || /[^\w-]/.test(raw)) {
    let u, here;
    try { u = new URL(href, document.baseURI); here = new URL(K.url); } catch { return null; }
    raw = u.hash.slice(1);
    u.hash = here.hash = '';
    if (u.href !== here.href) return null;
  }
  if (!raw) return null;
  let id = raw;
  try { id = decodeURIComponent(raw); } catch {}
  const el = indicated(raw) || (id !== raw && indicated(id));
  return el ? { el } : null;
};
// How a target asks to be placed: across the lines, and along them.
const placeWanted = said => {
  const [block, inline = block] = (said || '').split(' ').map(w => (w === 'none' ? '' : w));
  return [block || 'start', inline || 'start'];
};
const snapAlign = (el, column) => getComputedStyle(el, column ? '::column' : null).scrollSnapAlign;
const AT_START = ['start', 'start'];
// Where the scroll container has to be, by direction, to show a target there.
const placeAll = (items, scroller, css, s) => {
  const vertical = css.writingMode.startsWith('vertical'), rtl = css.direction === 'rtl', spots = $.targetPlaces(items.map(t => t.node));
  const pads = [0, 1].map(i => (i ? ['top', 'bottom'] : ['left', 'right']).map(side => usedScrollPadding(css, side, s.port[i])));
  const base = [0, 1].map(i => s.now[i] - s.origin[i]);
  const columns = new Map();
  const columnsOf = n => { let c = columns.get(n); if (!c) columns.set(n, c = { rect: columnRects(n), wanted: placeWanted(snapAlign(n, true)) }); return c; };
  for (const [k, item] of items.entries()) {
    const at = k * 9, many = item.column === undefined ? null : columnsOf(item.node), r = many && many.rect(item.column);
    const wanted = many ? many.wanted : spots[at + 8] ? placeWanted(spots[at + 8]) : AT_START;
    item.place = [0, 0];
    for (let i = 0; i < 2; i++) {
      const block = vertical === !i, back = block ? css.writingMode === 'vertical-rl' : rtl;
      const lo = r ? r[i] : spots[at + i], size = r ? r[i + 2] : spots[at + i + 2];
      const first = base[i] + lo - spots[at + (i ? 4 : 7)] - pads[i][0];
      const last = base[i] + lo + size + spots[at + (i ? 6 : 5)] - s.port[i] + pads[i][1];
      const mode = wanted[block ? 0 : 1];
      item.place[i] = mode === 'center' ? (first + last) / 2 : (mode === 'end') !== back ? last : first;
    }
  }
};
// Of the targets those at the place that the scroll position has come to, in
// direction `i`. Targets near an end that can't be scrolled to share the last
// bit of the way between them. One that is not reached yet counts when it is
// nearer than the one before it, and less than half of the scrollport away.
const reached = (items, s, i, back) => {
  const range = s.max[i] - s.min[i], port = s.port[i];
  const place = x => (back ? s.max[i] - x : x - s.min[i]);
  const at = place(s.at[i]);
  const far = Math.min(port / 8, range / 2);
  const spots = items.map(t => place(t.place[i]));
  let low = Infinity, high = -Infinity;
  for (const p of spots) { low = Math.min(low, p); high = Math.max(high, p); }
  const moved = spots.map(p => {
    if (p < far && far > low) return (p - low) / (far - low) * far;
    if (p > range - far && high > range - far) return (p - (range - far)) / (high - (range - far)) * far + range - far;
    return p;
  });
  const steps = [...new Set(moved)].sort((a, b) => a - b);
  let best = steps[0];
  for (const [k, p] of steps.entries())
    if (p <= at + 0.5 || (k && p - at < at - steps[k - 1] && p < at + port / 2)) best = p;
  return items.filter((t, k) => moved[k] === best);
};
// What each scroll container was last asked to show, until it scrolls again.
const scrollAims = new WeakMap();
const nodeBefore = (a, b) => a === b || !!(a.compareDocumentPosition(b) & 4);
// The scroll containers around something, from the outermost to `p`. Kept while
// the markers of a page are gone through.
let scrollLines = new Map(), scrollersUp = new Map();
const scrollerOf = n => {
  const up = [], from = flatUp(n);
  let p = from, found;
  while (p && !(found = scrollersUp.get(p)) && !($.kind(p) === 1 && isScroller(p))) { up.push(p); p = flatUp(p); }
  found ||= p || document.documentElement;
  for (const u of up) scrollersUp.set(u, found);
  return found;
};
const lineTo = p => {
  let line = scrollLines.get(p);
  if (!line) scrollLines.set(p, line = p === document.documentElement ? [p] : [...lineTo(scrollerOf(p)), p]);
  return line;
};
// The marker that is current among [marker, target] pairs, as the standard
// says: down through the scroll containers around the targets.
const currentMarker = pairs => {
  if (!pairs.length) return null;
  const lines = pairs.map(([marker, target]) => ({
    marker, target, line: lineTo(target.column === undefined || !isScroller(target.el) ? scrollerOf(target.el) : target.el)
  }));
  let deep = 0;
  while (lines.every(l => l.line.length > deep + 1 && l.line[deep + 1] === lines[0].line[deep + 1])) deep++;
  let left = lines;
  for (;;) {
    const scroller = left[0].line[deep];
    const items = [], known = new Map();
    for (const l of left) {
      const around = l.line[deep + 1], node = around || l.target.el, column = around ? undefined : l.target.column;
      let ones = known.get(node);
      if (!ones) known.set(node, ones = new Map());
      const same = ones.get(column);
      if (same) { same.lines.push(l); same.around ||= around; if (!around) same.own ||= l; }
      else { const item = { node, around, own: around ? null : l, column, lines: [l] }; ones.set(column, item); items.push(item); }
    }
    let found;
    const aim = scrollAims.get(scroller);
    if (aim && $.connected(aim.node)) found = aim.column === undefined ? items.filter(t => t.column === undefined && nodeBefore(t.node, aim.node)).pop()
      : items.find(t => t.node === aim.node && t.column === aim.column);
    if (!found) {
      const css = getComputedStyle(scroller), s = scrollPlace(scroller), vertical = css.writingMode.startsWith('vertical');
      placeAll(items, scroller, css, s);
      found = items;
      for (const i of vertical ? [0, 1] : [1, 0]) {
        if (found.length < 2 || s.max[i] - s.min[i] < 1) continue;
        found = reached(found, s, i, vertical === !i ? css.writingMode === 'vertical-rl' : css.direction === 'rtl');
      }
      found = found[found.length - 1];
    }
    if (!found.around) return found.lines[0].marker;
    // A scroll container can be a target itself besides having some in it.
    if (found.own) return found.own.marker;
    left = found.lines;
    deep++;
  }
};
let marked = new Set();
const markAt = (i, at) => (at < 0 ? MARK_NONE : i < at ? MARK_BEFORE : i > at ? MARK_AFTER : MARK_CURRENT);
const canScroll = (el, way) => {
  if (!isScroller(el)) return false;
  const s = scrollPlace(el), i = way === WAY_UP || way === WAY_DOWN ? 1 : 0, back = way === WAY_UP || way === WAY_LEFT;
  const end = (back ? s.min : s.max).slice(), left = to => (back ? s.at[i] - to : to - s.at[i]) > 0.5;
  if (!left(end[i])) return false;
  const css = getComputedStyle(el);
  if (!css.scrollSnapType.includes('mandatory')) return true;
  // The end may be out of reach, for what snaps to something before it.
  end[1 - i] = s.at[1 - i];
  return left(snapPosition(el, el === document.documentElement, end[0], end[1], css, false, true)[i]);
};
// Work out which markers are current and which buttons do something.
let partsSeen = -1;
K.updateParts = () => {
  if (!$.partInfo() || !G.document || !document.documentElement) return;
  for (let round = 0; round < 3; round++) {
    const v = $.renderVersion();
    if (v === partsSeen) return;
    partsSeen = v;
    scrollLines = new Map(); scrollersUp = new Map();
    const now = new Set(), found = [], news = [];
    const mark = (n, how) => { if (how) now.add(n); return $.partMark(n, how); };
    const parts = $.scrollParts(), targetGroups = parts.filter(p => !$.partInfo(p));
    for (const part of parts) {
      const info = $.partInfo(part);
      if (info && info[0] === PART_BUTTON) { found.push([part, null, canScroll($.parent(part), info[1]) ? MARK_NONE : MARK_DISABLED]); continue; }
      let list, current;
      if (info) {
        list = $.scrollParts(part);
        current = currentMarker(list.map(m => [m, markerTarget(m)]));
      } else {
        list = $.query(part, 'a', true);
        // Links in a group inside this one are that group's.
        if (targetGroups.some(g => g !== part && $.contains(part, g))) list = list.filter(a => {
          for (let p = $.parent(a); p; p = $.parent(p)) if (targetGroups.includes(p)) return p === part;
        });
        const plain = document.baseURI.split('#')[0] === K.url.split('#')[0];
        const pairs = list.map(a => [a, linkTarget(a, plain)]).filter(p => p[1]);
        list = pairs.map(p => p[0]);
        current = currentMarker(pairs);
      }
      found.push([part, list, current, info && info[2]]);
    }
    // Marks change styles, so all that is measured comes before the first.
    for (const [part, list, current, tabs] of found) {
      if (!list) { mark(part, current); continue; }
      const at = list.indexOf(current);
      let changed = false;
      for (const [i, m] of list.entries()) if (mark(m, markAt(i, at))) changed = true;
      if (changed) news.push([part, current]);
      const focused = tabs && $.partAt(3);
      if (focused && focused !== current && list.includes(focused)) $.partAt(3, current);
    }
    for (const n of marked) if (!now.has(n)) $.partMark(n, MARK_NONE);
    marked = now;
    // A group that scrolls keeps the current one in view.
    for (const [part, current] of news) if (current && $.partInfo(part)) K.revealPart(part, current);
  }
};
K.revealPart = (group, part) => {
  if (!/auto|scroll|hidden/.test($.style(group, 'overflow-y') + $.style(group, 'overflow-x'))) return;
  const s = scrollPlace(group), r = $.rect(part);
  for (const i of [0, 1]) r[i] += s.now[i] - s.at[i];
  // It goes where the group snaps to it, if it does.
  const css = getComputedStyle(group), at = getComputedStyle(part).scrollSnapAlign.split(' '), vertical = css.writingMode.startsWith('vertical');
  const modes = [0, 1].map(i => (css.scrollSnapType === 'none' ? '' : at[vertical === !i ? 0 : 1] || at[0]).replace('none', '') || 'nearest');
  const to = [0, 1].map(i => s.at[i] + alignTo(modes[i], r[i], r[i] + r[i + 2], s.origin[i], s.origin[i] + s.port[i]));
  if (to[0] !== s.at[0] || to[1] !== s.at[1]) K.scroll(group, to[0], to[1], null, 'auto');
};
// A pointer went down on a part, or a key moved to one.
const focusPart = (part, seen) => {
  const info = $.partInfo(part);
  const el = $.parent(info[0] === PART_BUTTON ? part : info[3] || part);
  if ($.focus() !== el) {
    K.focus(null);
    if ($.focus()) return;
    $.focus(el, seen);
    tabStartsAt(el);
  } else $.focus(el, seen);
  $.partAt(3, part);
};
const activatePart = (part, byKey) => {
  const info = $.partInfo(part);
  if (!info) return;
  if (info[0] === PART_BUTTON) {
    const el = $.parent(part), way = info[1];
    if (!canScroll(el, way)) return;
    const s = scrollPlace(el), i = way === WAY_UP || way === WAY_DOWN ? 1 : 0;
    const to = s.at.slice();
    to[i] += (way === WAY_UP || way === WAY_LEFT ? -1 : 1) * Math.max(1, Math.floor(s.port[i] * 0.875));
    K.scroll(el === document.documentElement ? document : el, to[0], to[1], null, 'auto');
  } else if (info[0] !== PART_GROUP) {
    const target = markerTarget(part), group = info[3];
    if (!group) return;
    // Where it goes is what the target asks for.
    const [block, inline] = placeWanted(snapAlign(target.el, !!target.area));
    K.reveal(target.el, { block, inline, until: $.parent(group), column: target.column }, target.area);
    if (!info[2] && !byKey) tabStartsAt(target.el);
  }
  K.updateParts();
};
// Does a click on a part do something other than what a click on its element does?
const partActs = part => {
  const info = $.partInfo(part);
  return !!info && info[0] !== PART_GROUP && (info[0] !== PART_BUTTON || isScroller($.parent(part)));
};
const partPressed = part => {
  const info = $.partInfo(part);
  if (!info || info[0] === PART_GROUP) return false;
  const live = info[0] === PART_BUTTON ? canScroll($.parent(part), info[1]) : info[2];
  if (live) focusPart(part, false);
  else if (info[0] !== PART_BUTTON) K.focus(null, { mouse: true });
  return true;
};
// The keys of a part that has the focus. True if it was for that.
const partKey = p => {
  const part = $.partAt(3);
  if (!part || p.modifiers & 7) return false;
  if (p.key === 'Enter' || p.key === ' ') { activatePart(part, true); return true; }
  const info = $.partInfo(part);
  if (!info[2] || !/^Arrow/.test(p.key)) return false;
  const list = $.scrollParts(info[3]), css = getComputedStyle($.parent(info[3]));
  const vertical = css.writingMode.startsWith('vertical'), rtl = css.direction === 'rtl';
  const across = p.key === 'ArrowLeft' || p.key === 'ArrowRight';
  let on = p.key === 'ArrowRight' || p.key === 'ArrowDown';
  if (across === vertical ? css.writingMode === 'vertical-rl' : rtl) on = !on;
  const i = (list.indexOf(part) + (on ? 1 : list.length - 1)) % list.length;
  if (!list[i]) return true;
  focusPart(list[i], true);
  activatePart(list[i], true);
  return true;
};
