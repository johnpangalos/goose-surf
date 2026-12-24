// Selects as dropdowns: opening and closing, and choosing with the mouse or
// the keyboard. `appearance: base-select` gives one a ::picker(select) in the
// page, which is a popover of its own kind. The menu of any other select is the
// system's, so nothing of it shows, but the select still is `:open`.
// `list` is the open select that has no picker in the page.
const pickers = { count: 0, list: null, down: null, typed: '', typedAt: 0, typedIn: null };
const SELECT_OPEN = 2;
const isPicker = n => pickers.count > 0 && $.ns(n) === PICKER_NS;
const PICKER_NS = -8;
const DETAILS_NS = -9; // of what a details element opens
const looksBase = s => $.style(s, 'appearance') === 'base-select';
const selectOpen = s => ($.state(s) & SELECT_OPEN) !== 0;
const markOpen = (s, on) => { const st = $.state(s); $.setState(s, on ? st | SELECT_OPEN : st & ~SELECT_OPEN); };
const openPickers = new Map(); // select => its picker, while that shows
const shownPicker = s => openPickers.get(s) || null;
const pickerShows = (picker, on) => {
  const s = $.parent(picker);
  markOpen(s, on);
  if (on) openPickers.set(s, picker); else openPickers.delete(s);
};
// The button that comes first in a select stands in for its own.
const ownButton = s => { let c = $.first(s); while (c && $.kind(c) !== 1) c = $.next(c); return c && $.name(c) === 'button' && $.ns(c) === 0 ? c : null; };
const pickerAround = (n, s) => { if (isPicker(n)) return null; const p = shownPicker(s); return p && ownButton(s) !== n ? p : null; };
// The boxes around an element that can scroll, a picker included.
const pickerChain = n => { const out = []; for (let c = n; c; c = isPicker(c) ? null : flatUp(c)) if ($.kind(c) === 1) out.push(c); return out; };
// A picker goes when a page no longer styles it, once that would show.
const checkPickers = () => { for (const s of [...openPickers.keys()]) if (!$.picker(s)) closeSelect(s); };
const seenBox = n => { if ($.locked(n, false) || !$.rects(n).length) return false; for (let p = flatUp(n); p; p = flatUp(p)) if ($.kind(p) === 1 && $.style(p, 'content-visibility') === 'hidden') return false; return true; };

const openSelect = s => {
  if (selectOpen(s) || isList(s) || $.disabled(s) || !$.connected(s)) return;
  const picker = $.picker(s);
  if (pickers.list) closeSelect(pickers.list);
  if (picker) {
    pickers.count++;
    showPop(picker, false, s);
    // Being open can itself take the look away.
    if (!$.picker(s)) closeSelect(s);
    return;
  }
  pickers.list = s;
  markOpen(s, true);
};
const closeSelect = (s, refocus = true) => {
  if (!selectOpen(s)) return;
  const picker = shownPicker(s);
  if (picker) hidePop(picker, refocus, true, false, null);
  else markOpen(s, false);
  if (pickers.list === s) pickers.list = null;
};

// The select whose options an element is among, if a page styles them: in a
// picker that shows or in a list.
const offeredIn = n => {
  if (!n) return null;
  for (let c = n, p = $.parent(n); p && $.kind(p) === 1; c = p, p = $.parent(p)) {
    if ($.name(p) !== 'select' || $.ns(p) !== 0) continue;
    if (isList(p) ? !looksBase(p) : !shownPicker(p) || c === ownButton(p)) return null;
    return p;
  }
  return null;
};
const optionAt = (n, s) => { for (; n && n !== s; n = $.parent(n)) if ($.kind(n) === 1 && $.name(n) === 'option' && $.ns(n) === 0) return selectOf(n) === s ? n : null; return null; };
const reachable = o => !$.disabled(o) && focusable(o);
// Something other than options to reach makes the picker work like a dialog.
const isDialogLike = s => { const b = ownButton(s); return $.query(s, '*', true).some(c => $.name(c) !== 'option' && !(b && $.contains(b, c)) && focusable(c) && !(parseInt($.attr(c, 'tabindex')) < 0)); };
const pickerFocus = s => {
  const b = ownButton(s), auto = $.query(s, '[autofocus]', true).find(c => !(b && $.contains(b, c)) && focusable(c));
  if (auto) return auto;
  if (isDialogLike(s)) return $.query(s, '*', true).find(c => !(b && $.contains(b, c)) && focusable(c));
  const was = selectedOptions(s)[0];
  return was && reachable(was) ? was : optionsOf(s).find(reachable) || s;
};

// The one option of a list that the Tab key gets to.
const listStops = new Map();
const listStop = (o, which = false) => {
  const s = selectOf(o);
  if (!s || !isList(s)) return !which;
  let stop = listStops.get(s);
  if (stop === undefined) listStops.set(s, stop = $.disabled(s) ? null : selectedOptions(s).find(reachable) || optionsOf(s).find(reachable) || null);
  return which ? stop : stop === o;
};

// What a person does to an option.
const chooseOption = (s, o) => {
  if ($.disabled(o) || $.disabled(s)) return;
  if (s.multiple) { o.selected = !o.selected; toggleInput(s); return; }
  const same = selectedOptions(s)[0] === o;
  pickOption(s, o);
  if (!same) toggleInput(s);
  closeSelect(s);
};

// ----------------------------------------------------------------- mouse
// A press with the main button. True when nothing else should come of it.
const selectDown = (t, p) => {
  pickers.down = null;
  const inPicker = p[HIT_PICKER] === true;
  if (pickers.list && pickers.list !== t) closeSelect(pickers.list);
  const e = $.kind(t) === 1 ? t : $.parent(t);
  if (e && $.name(e) === 'select' && $.ns(e) === 0 && !isList(e)) {
    if (inPicker) return true;
    if ($.disabled(e)) return false;
    const base = !!$.picker(e);
    if (selectOpen(e)) {
      closeSelect(e);
      if (base) K.focus(e, { mouse: true });
      return base;
    }
    if (!base) K.focus(e, { mouse: true });
    openSelect(e);
    pressedPop = shownPicker(e);
    pickers.down = { select: e, x: p.x, y: p.y };
    return base;
  }
  const s = offeredIn(e), o = s && optionAt(e, s);
  if (o) pickers.down = { select: s, option: o };
  return false;
};
const selectUp = (t, p) => {
  const down = pickers.down;
  pickers.down = null;
  if (!down) return;
  const s = down.select, e = $.kind(t) === 1 ? t : $.parent(t), o = e && offeredIn(e) === s ? optionAt(e, s) : null;
  if (!o) return;
  // The press that opened the picker can end on the option it put there.
  if (!down.option && Math.abs(p.x - down.x) + Math.abs(p.y - down.y) < 6) return;
  if (isList(s) && !s.multiple && selectedOptions(s)[0] === o) { pickOption(s, o); return; }
  chooseOption(s, o);
};

// -------------------------------------------------------------- keyboard
const focusOption = o => { if (!o) return; K.focus(o, { focusVisible: true, preventScroll: true }); K.reveal(o, { block: 'nearest', inline: 'nearest', container: 'nearest' }); };
// Is a word being typed in this select? A space is part of it then.
const typingIn = s => pickers.typedIn === s && pickers.typed && K.now() - pickers.typedAt < 1000;
// The option that a word being typed is the start of.
const optionTyped = (s, key, from) => {
  const now = K.now();
  pickers.typed = (typingIn(s) ? pickers.typed : '') + key.toLowerCase();
  pickers.typedAt = now;
  pickers.typedIn = s;
  const word = pickers.typed, os = optionsOf(s), one = [...word].every(c => c === word[0]);
  const start = Math.max(0, os.indexOf(from)) + (one && from ? 1 : 0);
  for (let i = 0; i < os.length; i++) {
    const o = os[(start + i) % os.length];
    if (!$.disabled(o) && o.label.trim().toLowerCase().startsWith(one ? word[0] : word)) return o;
  }
  return null;
};
// A page of options on from one: to the edge of what shows, and then beyond.
const optionPaged = (s, os, i, down) => {
  let box = s;
  if (!isList(s)) box = shownPicker(s);
  const [x, y, w, h] = $.rect(box), upright = $.style(s, 'writing-mode') === 'horizontal-tb';
  const lo = upright ? y : x, hi = lo + (upright ? h : w), size = Math.min(upright ? $.metrics(box)[1] : $.metrics(box)[0], hi - lo);
  const at = o => { const r = $.rect(o); return upright ? [r[1], r[1] + r[3]] : [r[0], r[0] + r[2]]; };
  const by = down ? 1 : -1, here = at(os[i]);
  let shown = i, fits = i;
  for (let k = i + by; k >= 0 && k < os.length; k += by) {
    const r = at(os[k]);
    const inside = r[0] >= lo - 1 && r[1] <= hi + 1, near = Math.max(r[1], here[1]) - Math.min(r[0], here[0]) <= size + 1;
    if (inside) shown = k;
    if (near) fits = k;
    if (!inside && !near) break;
  }
  return os[shown !== i ? shown : fits !== i ? fits : Math.max(0, Math.min(os.length - 1, i + by))];
};
// A key pressed on a select or among its options. True when it was used.
const selectKey = p => {
  const n = $.focus(), k = p.key, plain = !(p.modifiers & 7);
  if (!n || $.kind(n) !== 1) return false;
  const letter = plain && k && [...k].length === 1;
  if ($.name(n) === 'select' && $.ns(n) === 0) {
    if ($.disabled(n) || isList(n)) return false;
    const base = !!$.picker(n), arrow = /^Arrow(Up|Down|Left|Right)$/.test(k);
    if (k === 'Escape' && pickers.list === n) { closeSelect(n); return true; }
    if (k === 'Tab' && selectOpen(n)) { closeSelect(n); return false; }
    const typing = typingIn(n);
    if (plain && (k === 'Enter' || (k === ' ' && !typing)) || (base && plain && arrow) || (p.modifiers & 7) === 1 && (k === 'ArrowDown' || k === 'ArrowUp')) {
      if (!base && selectOpen(n)) closeSelect(n); else openSelect(n);
      return true;
    }
    if (letter && !n.multiple) {
      const was = selectedOptions(n)[0], o = optionTyped(n, k, was);
      if (o && o !== was) { pickOption(n, o); toggleInput(n); }
      return true;
    }
    return false;
  }
  const s = offeredIn(n);
  if (!s || isEditable(n) || richHost(n)) return false;
  const on = $.name(n) === 'option' && selectOf(n) === s;
  if (k === 'Tab') {
    if (isList(s) || isDialogLike(s)) return false;
    closeSelect(s);
    return false;
  }
  if (on && plain) {
    const typing = typingIn(s);
    if (k === 'Enter' || (k === ' ' && !typing)) {
      if (isList(s) && !s.multiple) { if (!$.disabled(n) && !$.disabled(s)) { pickOption(s, n.selected ? null : n); toggleInput(s); } } else chooseOption(s, n);
      return true;
    }
    if (letter) { const o = optionTyped(s, k, n); if (o && reachable(o)) focusOption(o); return true; }
  }
  if (!plain || !/^(Arrow|Page|Home$|End$)/.test(k)) return false;
  const vertical = $.style(s, 'writing-mode') !== 'horizontal-tb';
  if (!vertical && (k === 'ArrowLeft' || k === 'ArrowRight')) return true;
  const os = optionsOf(s), cur = optionAt(n, s);
  let i = os.indexOf(cur);
  const step = (from, by) => { for (let j = from; j >= 0 && j < os.length; j += by) if (reachable(os[j])) return os[j]; return null; };
  if (k === 'Home') focusOption(step(0, 1));
  else if (k === 'End') focusOption(step(os.length - 1, -1));
  else {
    const down = k === 'PageDown' || k === 'ArrowDown' || k === ($.style(s, 'writing-mode').endsWith('-rl') ? 'ArrowLeft' : 'ArrowRight');
    if (i < 0) {
      // From something that isn't an option, to the one after or before it.
      const all = $.query(s, '*', true), at = all.indexOf(n);
      i = down ? os.findIndex(o => all.indexOf(o) > at) - 1 : os.findLastIndex(o => all.indexOf(o) < at) + 1;
      if (i === -2) return true;
      focusOption(step(down ? i + 1 : i - 1, down ? 1 : -1));
    } else if (k.startsWith('Page')) {
      const us = os.filter(reachable);
      if (us.includes(cur)) focusOption(optionPaged(s, us, us.indexOf(cur), down));
    } else focusOption(step(i + (down ? 1 : -1), down ? 1 : -1));
  }
  return true;
};
