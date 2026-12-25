// Where the Tab key goes next, and the groups the arrow keys move in.

// --------------------------------------------------------------- focusgroup
// What each behavior gives a group: the role of the group and of its items,
// the axes its arrow keys work on, and whether they go round at the ends.
const INLINE = 1, BLOCK = 2;
const GROUP_KINDS = {
  toolbar: ['toolbar', null, INLINE, false],
  tablist: ['tablist', 'tab', INLINE, true],
  radiogroup: ['radiogroup', 'radio', INLINE | BLOCK, true],
  listbox: ['listbox', 'option', BLOCK, false],
  menu: ['menu', 'menuitem', BLOCK, true],
  menubar: ['menubar', 'menuitem', INLINE, true],
};
const GROUP_TOKENS = [...Object.keys(GROUP_KINDS), 'inline', 'block', 'wrap', 'nowrap', 'nomemory', 'none'];
for (const C of [HTMLElement, SVGElement, MathMLElement]) {
  tokens(C, 'focusGroup', 'focusgroup', GROUP_TOKENS);
  reflect(C, 'focusGroupStart:b');
}
// The group an element makes of what is inside it, NO_GROUP if it takes that
// out of the groups around it, or null.
const NO_GROUP = {};
const groupMade = n => {
  const v = $.attr(n, 'focusgroup');
  if (v === null) return null;
  const words = tokensOf(lc(v));
  if (words.includes('none')) return NO_GROUP;
  const kind = words.find(w => Object.hasOwn(GROUP_KINDS, w));
  if (!kind) return null;
  const [role, itemRole, axes, round] = GROUP_KINDS[kind];
  const has = w => words.includes(w);
  return {
    role, itemRole,
    axes: (has('inline') ? INLINE : 0) | (has('block') ? BLOCK : 0) || axes,
    wrap: has('nowrap') ? false : round || has('wrap'),
    memory: !has('nomemory'),
  };
};
const inTopLayer = n => popShows(n) || isModal(n);
// The element whose group another is an item of. An element that makes a
// group is an item of the one around it. The top layer is outside of both.
const groupOf = item => {
  for (let n = item; n; n = flatUp(n)) {
    if ($.kind(n) !== 1) continue;
    const made = groupMade(n);
    if (n !== item && made) return made === NO_GROUP ? null : n;
    if (made === NO_GROUP || inTopLayer(n)) return null;
  }
  return null;
};
// The item of each group that last had the focus.
const groupMemory = new WeakMap();
const rememberItem = n => { const g = groupOf(n); if (g) groupMemory.set(g, n); };

const isVertical = n => $.style(n, 'writing-mode') !== 'horizontal-tb';
const hasControls = n => $.ns(n) === 0 && ($.name(n) === 'video' || $.name(n) === 'audio') && $.attr(n, 'controls') !== null;
const scrollsAlong = (n, side) => {
  if (!/auto|scroll/.test($.style(n, side === 'x' ? 'overflow-x' : 'overflow-y'))) return false;
  const m = $.metrics(n);
  return side === 'x' ? m[4] > m[0] : m[5] > m[1];
};
// The axes on which an element has its own use for the arrow keys.
const ownArrows = n => {
  const t = $.ns(n) === 0 ? $.name(n) : '';
  if (isEditable(n) || t === 'select' || t === 'iframe' || t === 'object' || hasControls(n) || richHost(n) ||
      (t === 'input' && (n.type === 'radio' || n.type === 'range'))) return INLINE | BLOCK;
  const across = isVertical(n) ? BLOCK : INLINE;
  return (scrollsAlong(n, 'x') ? across : 0) | (scrollsAlong(n, 'y') ? INLINE + BLOCK - across : 0);
};
const groupArrow = (n, p) => {
  const k = p.key;
  if (!n || !MOVE[k] || p.modifiers & 15) return false;
  const g = groupOf(n);
  if (!g) return false;
  const { axes, wrap } = groupMade(g), own = ownArrows(n);
  let forward = k === 'End';
  const far = forward || k === 'Home';
  if (far) { if (own) return false; } else {
    const mode = $.style(n, 'writing-mode'), sideways = k === 'ArrowLeft' || k === 'ArrowRight';
    const axis = sideways === (mode === 'horizontal-tb') ? INLINE : BLOCK;
    if (!(axes & axis) || own & axis) return false;
    forward = k === 'ArrowRight' || k === 'ArrowDown';
    // Against the direction of the text, or of the lines in vertical text.
    if (axis === INLINE ? ($.style(n, 'direction') === 'rtl') !== (mode === 'sideways-lr') : mode.endsWith('-rl')) forward = !forward;
  }
  listStops.clear();
  const { tree, stops } = tabOrder([g]);
  const can = i => stops.has(tree[i]) && groupOf(tree[i]) === g;
  const last = tree.length - 1, step = forward ? 1 : -1, at = tree.indexOf(n);
  let to = -1;
  if (far) { for (let i = forward ? last : 0; i >= 0 && i <= last; i -= step) if (can(i)) { to = i; break; } } else {
    if (at < 0) return false;
    for (let i = at + step, turns = 0; turns < tree.length; i += step, ++turns) {
      if (i < 0 || i > last) { if (!wrap) break; i = forward ? 0 : last; }
      if (i === at) break;
      if (can(i)) { to = i; break; }
    }
  }
  if (to < 0 || to === at) return false;
  focusStop(tree[to]);
  return true;
};

// -------------------------------------------------------------- tab stops
const isNegative = n => parseInt($.attr(n, 'tabindex')) < 0;
const isTabStop = n => {
  const at = parseInt($.attr(n, 'tabindex'));
  if (at < 0) return false;
  if (Number.isNaN(at) && !K.naturallyFocusable(n) && !labelStop(n)) return false;
  return ($.name(n) !== 'option' || listStop(n)) && !(isSlot(n) && $.style(n, 'display') === 'contents') && focusable(n);
};
const orderedTabStops = stops => {
  const key = n => { const t = parseInt($.attr(n, 'tabindex')); return t > 0 ? t : Infinity; };
  return stops.map((n, i) => [n, key(n), i]).sort((a, b) => (a[1] === b[1] ? a[2] - b[2] : a[1] - b[1])).map(x => x[0]);
};

// ------------------------------------------------------------ reading order
// How a container puts what is in it in order, or null for the page's order.
const readingFlow = n => {
  if (!$.cascaded(n, 'reading-flow', false, '', 1)) return null;
  const flow = COMPUTED.get(n, 'reading-flow', '');
  if (flow === 'normal') return null;
  const display = $.style(n, 'display');
  const fits = flow.startsWith('flex-') ? /flex$/ : flow.startsWith('grid-') ? /grid$/ : /^(block|flow-root|inline-block|list-item|table-cell|(inline-)?(flex|grid|grid-lanes))$/;
  return fits.test(display) ? flow : null;
};
// Turn items in the order a flex container places them into the order in
// which they are seen: a line starts where the next item doesn't come after.
const seenOrder = (n, items) => {
  const [direction, wrap] = [$.style(n, 'flex-direction'), $.style(n, 'flex-wrap')];
  const back = direction.endsWith('-reverse');
  let lines = [items];
  if (wrap !== 'nowrap') {
    const upright = direction.startsWith('column') !== isVertical(n);
    const start = upright ? 1 : 0, size = start + 2;
    const boxes = items.map(x => $.rect(x.node));
    // Which way along that side of the page the items of a line go.
    const mode = $.style(n, 'writing-mode'), rtl = $.style(n, 'direction') === 'rtl';
    let down = direction.startsWith('column') ? !mode.endsWith('-rl') : rtl === (mode === 'sideways-lr');
    if (back) down = !down;
    lines = [];
    items.forEach((x, i) => {
      const a = boxes[i - 1], b = boxes[i];
      const after = i > 0 && (down ? b[start] >= a[start] + a[size] - 0.5 : b[start] + b[size] <= a[start] + 0.5);
      if (after) lines[lines.length - 1].push(x); else lines.push([x]);
    });
  }
  if (back) for (const line of lines) line.reverse();
  if (wrap === 'wrap-reverse') lines.reverse();
  return lines.flat();
};
const inReadingOrder = (n, flow, items) => {
  const num = (x, p) => parseInt(COMPUTED.get(x.node, p, '')) || 0;
  let order = items;
  if (flow !== 'source-order') {
    // What isn't laid out with the others comes after them.
    const loose = x => /^(absolute|fixed)$/.test($.style(x.node, 'position'));
    order = items.filter(x => !loose(x)).map(x => [x, num(x, 'order')]).sort((a, b) => a[1] - b[1]).map(x => x[0]);
    if (flow === 'flex-visual') order = seenOrder(n, order);
    else if (flow === 'grid-rows' || flow === 'grid-columns') {
      const cells = $.cells(n), at = new Map(), major = flow === 'grid-rows' ? 1 : 2;
      for (let i = 0; cells && i < cells.length; i += 3) at.set(cells[i], [cells[i + major], cells[i + 3 - major]]);
      const none = [0, 0];
      order = order.map(x => [x, at.get(x.node) || none]).sort((a, b) => a[1][0] - b[1][0] || a[1][1] - b[1][1]).map(x => x[0]);
    }
    order = order.concat(items.filter(loose));
  }
  return order.map(x => [x, num(x, 'reading-order')]).sort((a, b) => a[1] - b[1]).map(x => x[0]);
};

// --------------------------------------------------------------- the order
// An open popover comes after the element it was opened from.
const movedPopovers = () => {
  const from = new Map();
  for (const p of [...popAuto, ...popHint, ...popManual]) {
    const by = p[POP].source;
    if (by && !isPicker(p) && $.connected(by) && docOf(by) === docOf(p) && focusable(by, true) && !flatHas(p, by)) from.set(p, by);
  }
  // Two that were opened from inside each other would hide both.
  for (const p of [...from.keys()]) {
    const seen = new Set();
    for (let n = from.get(p); n; n = flatUp(n)) if (from.has(n)) {
      if (n === p) { from.delete(p); break; }
      if (seen.has(n)) break;
      seen.add(n);
      n = from.get(n);
    }
  }
  return from;
};
// What an element holds where it is shown: its shadow tree, what a slot was
// given, or its children.
const flatKids = n => {
  const root = K.shadows && $.shadow(n, false);
  if (root) return $.kids(root, true);
  const given = isSlot(n) && isRoot($.root(n)) ? slotted(n) : [];
  return given.length ? given : $.kids(n, true);
};
const ownsOrder = n => K.shadows && (!!$.shadow(n, false) || (isSlot(n) && isRoot($.root(n))));
// Tab passes by what a host or slot with a negative tabindex holds, but the
// items of a group can be inside one.
const isShut = n => {
  if (!isNegative(n) || !ownsOrder(n) || groupOf(n)) return false;
  const made = groupMade(n);
  return !made || made === NO_GROUP;
};
// The tab stops inside some elements, in order. A shadow host, a slot, an open
// popover and a container with a reading flow each order what they hold by
// itself, at the place that they have themselves. Also every element there,
// in the order it is read, and the moved popover that each stop is in.
const tabOrder = roots => {
  const from = movedPopovers(), opened = new Map(), within = new Map(), tree = [], scrollers = [];
  for (const [p, by] of from) opened.set(by, [...(opened.get(by) || []), p]);
  let popover = null, grouped = false;
  // The others only count for where the focus is.
  const telling = new Set(), looked = new Set();
  let all = false;
  const lookIn = root => {
    if (all || looked.has(root)) return;
    looked.add(root);
    const listed = $.tabStops(root, true);
    if (listed) for (const n of listed) telling.add(n); else all = true;
  };
  for (const n of roots) lookIn($.root(n));
  for (const p of from.keys()) lookIn($.root(p));
  const plain = n => !all && !telling.has(n) && !opened.has(n);
  const enter = n => {
    tree.push(n);
    if (popover) within.set(n, popover);
    if (!grouped && $.attr(n, 'focusgroup') !== null) grouped = true;
  };
  const whole = n => {
    const { stops, open } = visit(n);
    return open ? stops.concat(scope(flatKids(n))) : stops;
  };
  const visit = n => {
    const stops = [];
    if (plain(n)) { enter(n); return { stops, open: true }; }
    const owner = ownsOrder(n), inner = owner && $.shadow(n, false);
    if (inner) lookIn(inner);
    enter(n);
    if (owner && isShut(n)) return { stops, open: false };
    if (!(owner && delegates(n))) {
      if (isTabStop(n)) stops.push(n);
      else if (scrollStop(n)) { stops.push(n); scrollers.push(n); }
    }
    for (const p of opened.get(n) || []) {
      const outer = popover;
      popover = p;
      for (const s of whole(p)) stops.push(s);
      popover = outer;
    }
    const flow = readingFlow(n);
    // An open popover whose opener is no stop stays in its place.
    if (!flow && !owner && !(popShows(n) && n[POP].source)) return { stops, open: true };
    for (const s of flow ? flowing(n, flow) : scope(flatKids(n))) stops.push(s);
    return { stops, open: false };
  };
  const flowing = (n, flow) => {
    const items = [], bare = [], out = [], told = new Set();
    // Boxes that stand in for their contents come before the first of those.
    const look = (nodes, around) => {
      for (const c of nodes) {
        if ($.kind(c) !== 1 || from.has(c)) continue;
        if ($.style(c, 'display') !== 'contents') { items.push({ node: c, around }); continue; }
        bare.push(c);
        if (isShut(c)) continue;
        look(flatKids(c), [...around, c]);
      }
    };
    const tell = c => {
      if (told.has(c)) return;
      told.add(c);
      enter(c);
      if (isTabStop(c) && !delegates(c)) out.push(c);
    };
    look(flatKids(n), []);
    // What is in one of those stays together, except for a slot.
    const give = (list, depth) => {
      const done = new Set();
      for (const x of list) {
        const c = x.around[depth];
        if (!c) { for (const s of whole(x.node)) out.push(s); continue; }
        if (done.has(c)) continue;
        tell(c);
        if (isSlot(c)) { give([{ node: x.node, around: x.around.slice(depth + 1) }], 0); continue; }
        done.add(c);
        give(list.filter(y => y.around[depth] === c), depth + 1);
      }
    };
    give(inReadingOrder(n, flow, items), 0);
    bare.forEach(tell);
    return out;
  };
  const scope = nodes => {
    const pending = nodes.slice().reverse(), entries = [], inner = new Map();
    while (pending.length) {
      const n = pending.pop();
      if ($.kind(n) !== 1 || from.has(n)) continue;
      let open = true;
      if (plain(n)) enter(n);
      else {
        const seen = visit(n);
        if (seen.stops.length) { entries.push(n); inner.set(n, seen.stops); }
        open = seen.open;
      }
      if (open) for (let c = $.last(n); c; c = $.prev(c)) pending.push(c);
    }
    return orderedTabStops(entries).flatMap(n => inner.get(n));
  };
  let order = roots.length === 1 && $.kind(roots[0]) === 1 ? whole(roots[0]) : scope(roots);
  // A box that scrolls is a stop when there is none inside it.
  if (scrollers.length) {
    const left = new Set(scrollers), full = new Set();
    const fill = n => { for (n = flatUp(n); n; n = flatUp(n)) if (left.has(n)) { if (full.has(n)) break; full.add(n); } };
    for (const n of order) if (!left.has(n)) fill(n);
    for (const n of scrollers.reverse()) if (!full.has(n)) fill(n);
    order = order.filter(n => !full.has(n));
  }
  grouped = grouped || (roots.length > 0 && !!groupOf(roots[0]));
  return { order, tree, stops: new Set(order), within, from, opened, grouped };
};

// Items of a group with nothing else between them share one stop.
const segmentsOf = ({ order, within, grouped }) => {
  const segments = new Map(), open = new Map();
  if (!grouped) return segments;
  for (const n of order) {
    const where = within.get(n), group = groupOf(n), before = open.get(where);
    if (!group) { open.delete(where); continue; }
    const s = before && before.group === group ? before : { group, items: [] };
    s.items.push(n);
    segments.set(n, s);
    open.set(where, s);
  }
  return segments;
};
const entryOf = ({ group, items }) => {
  const was = groupMade(group).memory && groupMemory.get(group);
  if (was && items.includes(was)) return was;
  return items.find(n => $.attr(n, 'focusgroupstart') !== null) || items[0];
};

// Tab goes on from the last element that had the focus, was pressed or was
// gone to by a link, also once that lost the focus. When it is taken out, the
// place it had is kept: after what was before it, or at the start of its parent.
const AT_IT = 0, PAST_IT = 1, INTO_IT = 2;
let tabFrom = null, tabAt = AT_IT;
K.tabStartsAt = (n, at = AT_IT) => {
  tabFrom = at === AT_IT && (n === document.documentElement || n === document.body) ? null : n;
  tabAt = at;
};
const tabStartsAt = K.tabStartsAt;
K.keepTabPlace = (node, moving) => {
  if (!tabFrom || (moving && (tabFrom !== node || tabAt === AT_IT)) || !(K.shadows ? flatHas(node, tabFrom) : $.contains(node, tabFrom))) return;
  const up = flatUp(node);
  if (!up) { tabFrom = null; return; }
  const slot = K.shadows && slotOf(node);
  let before = null;
  if (slot) for (const c of slotted(slot)) { if (c === node) break; before = c; }
  else for (before = $.prev(node); before && $.kind(before) !== 1; before = $.prev(before));
  if (before) tabStartsAt(before, PAST_IT); else tabStartsAt(up, INTO_IT);
};
// Before what scrolls come its scroll markers, one for a list of tabs, and then
// its buttons, wherever those are shown.
const partStops = el => {
  const stops = [], group = $.scrollParts(el, 'scroll-marker-group');
  if (blocked(el)) return stops;
  if (group) {
    const markers = $.scrollParts(group);
    if ($.partInfo(group)[2]) stops.push(...markers.filter((m, i) => m === (markers.find(x => $.partMark(x) === MARK_CURRENT) || markers[0])));
    else stops.push(...markers);
  }
  for (const b of $.scrollParts()) if ($.parent(b) === el && $.partInfo(b)?.[0] === PART_BUTTON && canScroll(el, $.partInfo(b)[1])) stops.push(b);
  return stops.filter(p => $.rects(p).length && $.style(p, 'visibility') === 'visible');
};
const tabStop = backward => {
  if (!$.partInfo()) return elementStop(backward);
  const owners = new Set($.scrollParts().filter(p => $.partInfo(p)).map(p => $.parent(p)));
  if (!owners.size) return elementStop(backward);
  const { tree, stops } = tabOrder($.kids(document, true)), place = n => tree.indexOf(n);
  const part = $.partAt(3);
  let next, from;
  if (part) {
    const el = $.partInfo(part)[0] === PART_BUTTON ? $.parent(part) : $.parent($.partInfo(part)[3] || part), list = partStops(el);
    const beside = list[list.indexOf(part) + (backward ? -1 : 1)];
    if (beside) return beside;
    if (!backward && stops.has(el)) return el;
    next = nextTabFocus(el, backward);
    from = place(el);
  } else {
    next = elementStop(backward);
    from = tabFrom && $.connected(tabFrom) && docOf(tabFrom) === document ? tabFrom : $.focus();
    from = from ? place(from) + (backward ? 1 : 0) : backward ? tree.length : -1;
  }
  const to = next ? place(next) : backward ? -1 : tree.length;
  const between = [...owners].map(el => [place(el), el]).filter(([i]) => (backward ? i < from && i > to : i > from && i <= to)).sort((a, b) => (backward ? b[0] - a[0] : a[0] - b[0]));
  for (const [, el] of between) {
    const list = partStops(el);
    if (list.length) return list[backward ? list.length - 1 : 0];
  }
  return next;
};
const elementStop = backward => {
  const now = $.focus();
  if (!tabFrom || !$.connected(tabFrom) || docOf(tabFrom) !== document) return nextTabFocus(now, backward);
  if (!now || tabFrom === now) {
    const next = nextTabFocus(tabFrom, backward, tabAt);
    if (next || backward || tabAt === AT_IT) return next;
    // Nothing is left after the place of what was taken out.
    for (let n = tabFrom; n; n = $.parent(n)) if ((n !== tabFrom || tabAt === PAST_IT) && $.next(n)) return null;
    return nextTabFocus(null, false);
  }
  if (!flatHas(now, tabFrom)) return nextTabFocus(now, backward);
  // From a place inside the element that has the focus, that itself isn't next.
  const next = nextTabFocus(tabFrom, backward, tabAt);
  return next && next !== now && (flatHas(now, next) || (!backward && !(parseInt($.attr(now, 'tabindex')) > 0))) ? next : nextTabFocus(now, backward);
};
const nextTabFocus = (current, backward, place = AT_IT) => {
  listStops.clear();
  // Of a list that a page styles only one option is in the order.
  const list = current && $.name(current) === 'option' && selectOf(current);
  if (list && isList(list)) current = listStop(current, true) || current;
  const near = nextInDocument(current, backward, place);
  if (near !== undefined) return near;
  const all = tabOrder($.kids(document, true));
  if (place !== AT_IT) {
    // No element is at that place. Take the one that Tab would come from.
    let i = all.tree.indexOf(current);
    if (i < 0) place = AT_IT;
    else {
      if (place === PAST_IT) while (all.tree[i + 1] && flatHas(current, all.tree[i + 1])) i++;
      current = all.tree[backward ? i + 1 : i] || null;
    }
  }
  // A host that Tab passes by still has an order for the focus inside it.
  let at = current;
  for (let h = current; h && !all.tree.includes(at); h = flatUp(h)) {
    if (h === current || $.kind(h) !== 1 || !isShut(h)) continue;
    const inside = tabOrder(flatKids(h));
    if (inside.tree.includes(at)) { const to = nextIn(inside, at, backward); if (to) return to; }
    at = h;
  }
  return nextIn(all, at, backward);
};
// Of radio buttons with one name only the checked one is a stop, or else the
// last one that had the focus. Any is when none had it.
const radioTurns = isStop => {
  const radios = new Map();
  return n => {
    if (!isRadio(n) || !$.attr(n, 'name')) return true;
    if (!radios.has(n)) {
      const group = radioGroup(n).filter(isStop);
      let to = group.find(r => r.checked), last = 0;
      if (!to) for (const r of group) {
        const serial = radioFocusHistory.get(r) || 0;
        if (serial > last) { last = serial; to = r; }
      }
      for (const r of group) radios.set(r, to || null);
    }
    const to = radios.get(n);
    return !to || to === n;
  };
};
const scrollStop = n => $.attr(n, 'tabindex') === null && scrollFocusable(n) && focusable(n, true);
// Most documents have the order that they are written in, and the next stop is
// near. Undefined if this isn't one of those, or a shadow tree is next.
const nextInDocument = (current, backward, place) => {
  const isHost = n => K.shadows && $.shadow(n, false);
  if (current && ($.name(current) === 'option' || isHost(current))) return undefined;
  const all = $.tabStops(current || document);
  if (!all || (current && all[0] < 0) || movedPopovers().size) return undefined;
  const turn = radioTurns(isTabStop), end = all.length;
  let i = backward ? end - 1 : 2;
  if (current) {
    const at = 2 + all[0], own = all[at] === current ? 1 : 0;
    i = place === PAST_IT ? 2 + all[1] : place === INTO_IT || !backward ? at + own : at;
    if (backward) i--;
  }
  for (; i >= 2 && i < end; i += backward ? -1 : 1) {
    const n = all[i];
    if (isHost(n)) return undefined;
    if (!isTabStop(n)) {
      if (!scrollStop(n)) continue;
      // A box that scrolls is a stop when there is none inside it.
      let j = i + 1;
      while (j < end && $.contains(n, all[j]) && !isHost(all[j]) && !isTabStop(all[j]) && !scrollStop(all[j])) j++;
      if (j < end && $.contains(n, all[j])) { if (isHost(all[j])) return undefined; continue; }
    }
    if (turn(n)) return n;
  }
  return null;
};
const nextIn = (all, current, backward) => {
  const { order, tree, stops, within, from, opened } = all, segments = segmentsOf(all);
  const passed = new Set(), around = new Set();
  for (let p = within.get(current); p && !around.has(p); p = within.get(from.get(p))) {
    around.add(p);
    if (!backward) passed.add(segments.get(from.get(p)));
  }
  let rest, i = order.indexOf(current);
  if (i >= 0) {
    const s = segments.get(current);
    if (s) {
      // Out of an element that keeps the arrow keys, Tab goes to the item beside it.
      if (ownArrows(current) & groupMade(s.group).axes) {
        const same = isRadio(current) ? radioGroup(current) : [], step = backward ? -1 : 1;
        for (let j = s.items.indexOf(current) + step; s.items[j]; j += step) if (!same.includes(s.items[j])) return s.items[j];
      }
      passed.add(s);
    }
    rest = backward ? order.slice(0, i).reverse() : order.slice(i + 1);
  } else if ((i = tree.indexOf(current)) >= 0) {
    // From what isn't a stop itself, on in the order the page is read.
    rest = (backward ? tree.slice(0, i).reverse() : tree.slice(i + 1)).filter(n => stops.has(n));
    const beside = rest.find(n => within.get(n) === within.get(current)), s = segments.get(beside);
    if (s && s.group === groupOf(current)) passed.add(s);
    // What a group leaves out parts the items around it while it has the focus.
    else if (s && beside === rest[0]) return entryOf({ group: s.group, items: s.items.filter(n => rest.includes(n)) });
    // The next host or slot goes by its own order.
    let owner = null;
    for (let h = rest[0]; h && !flatHas(h, current); h = flatUp(h)) if ($.kind(h) === 1 && ownsOrder(h)) owner = h;
    if (owner) {
      const held = order.filter(n => flatHas(owner, n));
      rest = (backward ? held.reverse() : held).concat(rest.filter(n => !held.includes(n)));
    }
  } else rest = backward ? order.slice().reverse() : order;
  // What a moved popover holds is found through the element that opened it.
  const reached = n => {
    for (let p = within.get(n), left = 100; p && left--; p = within.get(from.get(p))) {
      const by = from.get(p), s = segments.get(by);
      if (by === current || around.has(p)) return true;
      if (!stops.has(by) || (s && entryOf(s) !== by)) return false;
    }
    return true;
  };
  const radioTurn = radioTurns(n => stops.has(n));
  for (const n of rest) {
    if (!reached(n)) continue;
    const s = segments.get(n);
    if (!s) { if (radioTurn(n)) return n; continue; }
    if (passed.has(s)) continue;
    const entry = entryOf(s);
    // Backwards, what was opened from the entry comes first.
    if (backward && opened.has(entry) && !opened.get(entry).some(p => around.has(p))) {
      const held = order.filter(x => opened.get(entry).includes(within.get(x)));
      const last = held[held.length - 1];
      if (last) return segments.has(last) ? entryOf(segments.get(last)) : last;
    }
    return entry;
  }
  return null;
};
const focusStop = n => {
  if ($.partInfo(n)) {
    focusPart(n, true);
    K.reveal(flatUp($.parent($.partInfo(n)[3] || n)) || document.documentElement, { ifNeeded: true }, () => $.rect(n));
    return;
  }
  K.focus(n);
  if (isEditable(n)) caret(n, 0, n.value.length);
};
