// Dialogs and popovers.
// Popovers that show, by how they were opened (the last on top); dialogs that do.
const popAuto = [], popHint = [], popManual = [], openDialogs = [];
const POP = $.symbol('popover'), DLG = $.symbol('dialog');
const popOf = n => n[POP] || hide(n, POP, { showing: false, as: null, source: null, before: null, busy: false });
const dlgOf = n => n[DLG] || hide(n, DLG, { modal: false, before: null, value: '', busy: false });
const dropFrom = (l, x) => { const i = l.indexOf(x); if (i >= 0) l.splice(i, 1); };
const isHTML = n => $.kind(n) === 1 && $.ns(n) === 0;
const isDialog = n => isHTML(n) && $.name(n) === 'dialog';
const flatUp = n => (K.shadows && slotOf(n)) || ($.kind(n) === 11 ? $.hostOf(n) : $.parent(n));
const flatHas = (a, n) => { for (; n; n = flatUp(n)) if (n === a) return true; return false; };
const popMode = n => { const v = isHTML(n) ? $.attr(n, 'popover') : null; if (v === null) return null; const l = lc(v); return l === '' || l === 'auto' ? 'auto' : l === 'hint' ? 'hint' : 'manual'; };
const popShows = n => !!n[POP] && n[POP].showing;
const isModal = n => !!n[DLG] && n[DLG].modal;
const opened = n => $.attr(n, 'open') !== null;

// Tells of a change of state, once for all changes since the last time.
const TOLDPOP = $.symbol('popover toggle'), TOLDOPEN = $.symbol('open toggle');
const tellToggle = (n, from, to, source, TOLD = TOLDPOP) => {
  const was = n[TOLD];
  if (was) { was.gone = true; from = was.from; }
  const now = hide(n, TOLD, { from, gone: false });
  queueTask(() => { if (now.gone) return; hide(n, TOLD, null); fire(n, new ToggleEvent('toggle', { oldState: from, newState: to, source })); });
};
const toggling = (n, from, to, cancelable, source) => fire(n, new ToggleEvent('beforetoggle', { cancelable, oldState: from, newState: to, source }));
K.detailsToggled = (n, open) => {
  tellToggle(n, open ? 'closed' : 'open', open ? 'open' : 'closed', null, TOLDOPEN);
  const name = open && $.attr(n, 'name');
  if (name) for (const d of $.query($.root(n), 'details[open][name]', true)) if (d !== n && $.attr(d, 'name') === name) d.removeAttribute('open');
};

// ------------------------------------------------------------------ popovers
const popCheck = (n, showing, loud, doc) => {
  const no = (name, m) => { if (loud) fail(name, m); return false; };
  if (popMode(n) === null) return no('NotSupportedError', "Not supported on elements that do not have a valid value for the 'popover' attribute.");
  if (popShows(n) !== showing) return false;
  if (!$.connected(n)) return no('InvalidStateError', 'Invalid on disconnected popover elements.');
  if (doc && docOf(n) !== doc) return no('InvalidStateError', 'Invalid when the document changes while showing or hiding a popover element.');
  if (!docOf(n).defaultView) return no('InvalidStateError', 'Invalid for popovers within documents that are not fully active.');
  if (isDialog(n) && !showing && opened(n)) return no('InvalidStateError', 'The dialog is already open as a dialog, and therefore cannot be opened as a popover.');
  return true;
};
const innerOpen = (n, l) => { for (; n; n = flatUp(n)) if ($.kind(n) === 1 && popShows(n) && l.includes(n)) return n; return null; };
// The popover that shows which a button around a node works on.
const aimedOpen = (n, l) => { for (; n; n = flatUp(n)) if ($.kind(n) === 1 && (isHTML(n) && /^(button|input)$/.test($.name(n)))) { const t = popTarget(n) || commandTarget(n); if (t && popShows(t) && l.includes(t)) return t; } return null; };
// The highest popover of a list that another is, or would be, inside of.
const popParent = (n, l, source, popover) => {
  const at = p => l.indexOf(p), from = popover && at(n) >= 0 ? at(n) : l.length;
  let best = null;
  const look = c => {
    while (c) {
      const p = innerOpen(c, l);
      if (!p) return;
      if (at(p) < from || !popover) { if (!best || at(p) > at(best)) best = p; return; }
      c = flatUp(p);
    }
  };
  look(popover || isDialog(n) ? flatUp(n) : n);
  look(source);
  return best;
};
const hideList = (l, refocus, events) => { while (l.length) { const n = l[l.length - 1]; hidePop(n, refocus, events, false, null); if (l[l.length - 1] === n) dropFrom(l, n); } };
const hideAbove = (l, end, refocus, events) => {
  let again = false, left = 100;
  do {
    const i = l.indexOf(end);
    if (i < 0) return;
    const low = l[i + 1];
    if (!low) return;
    while (popShows(low) && l.length && left-- > 0) hidePop(l[l.length - 1], refocus, events, false, null);
    again = l.includes(end) && l[l.length - 1] !== end;
    if (again) events = false;
  } while (again && left-- > 0);
};
// Hides the popovers above one, or all of them.
const hidePopsTo = (end, refocus, events) => {
  if (!end) { hideList(popHint, refocus, events); hideList(popAuto, refocus, events); return; }
  if (popHint.includes(end)) { hideAbove(popHint, end, refocus, events); return; }
  hideList(popHint, refocus, events);
  hideAbove(popAuto, end, refocus, events);
};
const showPop = (n, loud, source) => {
  if (!popCheck(n, false, loud, null)) return;
  const s = popOf(n), doc = docOf(n), nested = s.busy, events = !nested;
  s.busy = true;
  try {
    if (!toggling(n, 'closed', 'open', true, source)) return;
    if (!popCheck(n, false, loud, doc)) return;
    let refocus = false;
    const mode = popMode(n);
    if (mode !== 'manual') {
      const inAuto = popParent(n, popAuto, source, true), inHint = popParent(n, popHint, source, true);
      let stack = popAuto;
      if (mode === 'auto' && !inHint) hidePopsTo(inAuto, false, events);
      else if (inHint) { stack = popHint; hideAbove(popHint, inHint, false, events); }
      else {
        hideList(popHint, false, events);
        stack = popHint;
        if (inAuto) stack = popAuto;
      }
      if (popMode(n) !== mode) { if (loud) fail('InvalidStateError', 'The value of the popover attribute was changed while hiding the popover.'); return; }
      if (!popCheck(n, false, loud, doc)) return;
      refocus = !popAuto.length && !popHint.length;
      stack.push(n);
      establishClose(n);
    } else popManual.push(n);
    s.as = mode;
    s.before = null;
    s.source = source || null;
    const was = $.focus();
    s.showing = true;
    $.setState(n, $.state(n) | 256);
    K.changeOverlay(n, true);
    popFocus(n);
    if (refocus && popMode(n) !== null) s.before = was;
    tellToggle(n, 'closed', 'open', source);
  } finally { s.busy = nested; }
};
const popFocus = n => {
  // Resolve the new popover style before running the focusing steps.
  $.metrics(n);
  if (isDialog(n)) { dialogFocus(n); return; }
  const to = $.attr(n, 'autofocus') !== null ? n : autofocused(n);
  if (to) K.focus(to);
};
const hidePop = (n, refocus, events, loud, source) => {
  if (!popCheck(n, true, loud, null) && !(popShows(n) && popMode(n) === null)) return;
  const s = popOf(n), doc = docOf(n), nested = s.busy;
  if (nested) events = false;
  s.busy = true;
  const gone = () => { s.busy = nested; };
  try {
    const listed = () => popAuto.includes(n) || popHint.includes(n);
    if (listed()) {
      hideAbove(popAuto.includes(n) ? popAuto : popHint, n, refocus, events);
      if (!popShows(n)) return;
    }
    s.source = null;
    if (events) {
      toggling(n, 'open', 'closed', false, source);
      if (listed() && popAuto[popAuto.length - 1] !== n && popHint[popHint.length - 1] !== n) hideAbove(popAuto.includes(n) ? popAuto : popHint, n, refocus, false);
      if (!popShows(n)) return;
    }
    dropFrom(popAuto, n); dropFrom(popHint, n); dropFrom(popManual, n); destroyClose(n);
    s.showing = false;
    s.as = null;
    $.setState(n, $.state(n) & ~256);
    K.changeOverlay(n, false);
    if (events) tellToggle(n, 'open', 'closed', source);
    const to = s.before;
    s.before = null;
    if (to && refocus) { const f = $.focus(); if (!f || flatHas(n, f)) K.focus(to, { preventScroll: true }); }
  } finally { gone(); }
  void doc;
};
K.popoverChanged = (n, old, v) => { if (n[POP] && n[POP].showing && popMode(n) !== n[POP].as) hidePop(n, true, true, false, null); };

// ------------------------------------------------------------------- dialogs
const delegates = n => { const s = K.shadows && $.shadow(n, false); return !!(s && s[SROOT] && s[SROOT].delegatesFocus); };
const autofocused = n => { for (const c of $.query(n, '[autofocus]', true)) { const f = delegates(c) ? focusDelegate(c, false) : focusable(c) ? c : null; if (f) return f; } return null; };
// What takes the focus that's given to an element around it.
const focusDelegate = (n, keyboard) => {
  const s = K.shadows && $.shadow(n, false);
  if (s && !delegates(n)) return null;
  const a = autofocused(s || n);
  if (a) return a;
  for (const c of $.query(s || n, '*', true)) {
    if (delegates(c)) { const f = focusDelegate(c, keyboard); if (f) return f; } else if (focusable(c) && !isDialog(c) && !(keyboard && parseInt($.attr(c, 'tabindex')) < 0)) return c;
  }
  return null;
};
K.inertChanged = () => { if ($.focus()) setTimeout(() => { if (blocked($.focus())) K.focus(null); }, 0); };
const dialogFocus = n => {
  const to = ($.attr(n, 'autofocus') !== null && focusable(n) ? n : null) || autofocused(n) || focusDelegate(n, true) || n;
  if (focusable(to)) K.focus(to); else if (blocked($.focus())) K.focus(null);
};
const dialogUp = n => { openDialogs.push(n); establishClose(n); };
const dialogDown = n => { dropFrom(openDialogs, n); destroyClose(n); };
const closedBy = n => { const v = lc($.attr(n, 'closedby') ?? ''); return v === 'any' || v === 'closerequest' || v === 'none' ? v : isModal(n) ? 'closerequest' : 'none'; };
const openDialog = (n, modal, source) => {
  const s = dlgOf(n), what = modal ? 'showModal' : 'show';
  const bad = m => fail('InvalidStateError', `Failed to execute '${what}' on 'HTMLDialogElement': ${m}`);
  if (opened(n)) { if (isModal(n) === modal) return; bad(modal ? "The element already has an 'open' attribute, and therefore cannot be opened modally." : 'The dialog is already open as modal, and therefore cannot be opened as non-modal.'); }
  if (modal) {
    if (!docOf(n).defaultView) bad('Invalid for dialogs within documents that are not fully active.');
    if (!$.connected(n)) bad('The element is not in a Document.');
    if (popShows(n)) bad('The dialog is already open as a Popover, and therefore cannot be opened as a modal dialog.');
  }
  if (!toggling(n, 'closed', 'open', true, source)) return;
  if (opened(n)) return;
  if (modal && (!$.connected(n) || popShows(n))) return;
  tellToggle(n, 'closed', 'open', source, TOLDOPEN);
  n.setAttribute('open', '');
  if (modal) { s.modal = true; $.setState(n, $.state(n) | 512); K.changeOverlay(n, true); }
  s.before = $.focus();
  if (popAuto.length || popHint.length) hidePopsTo(popParent(n, popHint, null, false) || popParent(n, popAuto, null, false), false, true);
  dialogFocus(n);
};
const closeDialog = (n, value, source) => {
  if (!opened(n)) return;
  toggling(n, 'open', 'closed', false, source);
  if (!opened(n)) return;
  const s = dlgOf(n), modal = s.modal;
  n.removeAttribute('open');
  if (modal) { s.modal = false; $.setState(n, $.state(n) & ~512); K.changeOverlay(n, false); }
  if (value !== undefined && value !== null) s.value = str(value);
  const to = s.before;
  s.before = null;
  if (to) { const f = $.focus(); if (modal || (f && flatHas(n, f))) K.focus(to, { preventScroll: true }); }
  if (blocked($.focus()) || ($.focus() && flatHas(n, $.focus()))) K.focus(null);
  queueTask(() => fireSimple(n, 'close'));
  tellToggle(n, 'open', 'closed', source, TOLDOPEN);
};
// False when the page refused.
const requestClose = (n, value, source, byHistory = false) => {
  if (!opened(n)) return true;
  const s = dlgOf(n);
  if (s.busy) return true;
  s.busy = true;
  try {
    if (!fireSimple(n, 'cancel', false, mayPreventClose(byHistory))) { useHistoryActivation(); return false; }
    if (opened(n)) closeDialog(n, value, source);
    return true;
  } finally { s.busy = false; }
};
K.dialogChanged = (n, v) => { if (v === null) dialogDown(n); else if (!openDialogs.includes(n) && $.connected(n)) dialogUp(n); };
// Whether an element is out of reach: inert, or not in the dialog that is modal.
const blocked = n => {
  if (!n) return false;
  let top = null;
  for (const d of openDialogs) if (isModal(d)) top = d;
  if (top && !flatHas(top, n)) return true;
  for (; n; n = flatUp(n)) if ($.kind(n) === 1) { if ($.ns(n) === 0 && $.attr(n, 'inert') !== null) return true; if (n === top) return false; }
  return false;
};
// What was taken out of the document goes from the top layer.
K.topGone = () => {
  // Closing elements can still be painted after leaving the open lists.
  if (K.overlayState?.size) for (const n of K.overlayState.keys()) if (!$.connected(n)) K.dropOverlay(n);
  if (!popAuto.length && !popHint.length && !popManual.length && !openDialogs.length) return;
  for (const n of [...popAuto, ...popHint, ...popManual, ...openDialogs]) if (!$.connected(n)) leaveTop(n);
};
const leaveTop = n => {
  if (popAuto.includes(n)) hideAbove(popAuto, n, false, false); else if (popHint.includes(n)) hideAbove(popHint, n, false, false);
  dropFrom(popManual, n);
  dropFrom(popAuto, n); dropFrom(popHint, n); dialogDown(n);
  K.dropOverlay(n);
  if (popShows(n)) { const s = n[POP]; s.showing = false; s.as = null; s.before = null; }
  if (isModal(n)) n[DLG].modal = false;
  $.setState(n, $.state(n) & ~768);
};
K.topLeft = n => { if (popShows(n) || isModal(n) || openDialogs.includes(n)) leaveTop(n); };

// ------------------------------------------------------------ closing by hand
// The close watcher manager: watchers in groups, one close request for the
// last group. Dialogs, auto and hint popovers and CloseWatchers are watched.
// A group more is allowed for each new user activation.
const closeGroups = [], WATCHER = $.symbol('close watcher');
let groupsAllowed = 1, mayAllowMore = true, activationsSeen = 0;
const noticeActivation = () => {
  const n = activationState().count;
  if (n === activationsSeen) return;
  activationsSeen = n;
  if (mayAllowMore) { groupsAllowed++; mayAllowMore = false; }
};
const watched = x => closeGroups.some(g => g.includes(x));
const establishClose = x => {
  if (watched(x)) return;
  noticeActivation();
  if (closeGroups.length < groupsAllowed || !closeGroups.length) closeGroups.push([x]);
  else closeGroups[closeGroups.length - 1].push(x);
  mayAllowMore = true;
};
const destroyClose = x => {
  for (let i = closeGroups.length - 1; i >= 0; i--) {
    dropFrom(closeGroups[i], x);
    if (!closeGroups[i].length) closeGroups.splice(i, 1);
  }
};
// Only what the user did themselves lets a page hold on to what they close,
// not code that a controller ran for them.
const historyActivation = () => { const a = activationState(); return a.input > a.used; };
const useHistoryActivation = () => { const a = activationState(); a.used = a.input; };
// Whether a `cancel` event may be refused.
const mayPreventClose = byHistory => { noticeActivation(); return !byHistory || (closeGroups.length < groupsAllowed && historyActivation()); };
const fullyActive = () => !K.left && !!document.defaultView;
const closeNow = w => {
  if (!watched(w) || !fullyActive()) return;
  destroyClose(w);
  fire(w, new Event('close'));
};
const askToClose = (w, byHistory) => {
  const s = w[WATCHER];
  if (!watched(w) || s.busy || !fullyActive()) return true;
  s.busy = true;
  let go;
  try { go = fire(w, new Event('cancel', { cancelable: mayPreventClose(byHistory) })); } finally { s.busy = false; }
  if (!go) { useHistoryActivation(); return false; }
  closeNow(w);
  return true;
};
const watcherOf = w => { if (!w || !w[WATCHER]) throw new TypeError('Illegal invocation'); return w; };
class CloseWatcher extends EventTarget {
  constructor(options = undefined) {
    if (options !== undefined && options !== null && typeof options !== 'object' && typeof options !== 'function') throw new TypeError("Failed to construct 'CloseWatcher': The provided value is not of type 'CloseWatcherOptions'.");
    const signal = options?.signal;
    if (signal !== undefined && !(signal instanceof AbortSignal)) throw new TypeError("Failed to construct 'CloseWatcher': Failed to read the 'signal' property from 'CloseWatcherOptions': Failed to convert value to 'AbortSignal'.");
    if (!fullyActive()) fail('InvalidStateError', "Failed to construct 'CloseWatcher': The document is not fully active.");
    super();
    hide(this, WATCHER, { busy: false });
    if (signal?.aborted) return;
    establishClose(this);
    if (signal) onAbort(signal, () => destroyClose(this));
  }
  requestClose() { askToClose(watcherOf(this), false); }
  close() { closeNow(watcherOf(this)); }
  destroy() { destroyClose(watcherOf(this)); }
}
onHandlers(CloseWatcher.prototype, ['cancel', 'close']);
tag(CloseWatcher, 'CloseWatcher');
// A close request, as the Escape key makes: the newest of the last group
// first, and on to the ones before it unless one refuses.
K.escape = () => {
  noticeActivation();
  const group = closeGroups[closeGroups.length - 1];
  if (!group) return false;
  let done = false;
  for (const x of [...group].reverse()) {
    if (!watched(x)) continue;
    if (x[WATCHER]) { done = true; if (!askToClose(x, true)) break; }
    else if (popShows(x)) { done = true; hidePop(x, true, true, false, null); }
    else if (closedBy(x) !== 'none') { done = true; if (!requestClose(x, '', null, true)) break; }
  }
  if (groupsAllowed > 1) groupsAllowed--;
  return done;
};
let pressedPop = null, pressedDialog = null;
const clickedPop = t => { for (const l of [popHint, popAuto]) { const a = innerOpen(t, l), b = aimedOpen(t, l); if (a || b) return !a ? b : !b ? a : l.indexOf(a) > l.indexOf(b) ? a : b; } return null; };
const clickedDialog = (t, p) => {
  if (isDialog(t) && (isModal(t) || popShows(t))) { const r = $.rect(t); if (p.x < r[0] || p.y < r[1] || p.x > r[0] + r[2] || p.y > r[1] + r[3]) return null; }
  for (; t; t = flatUp(t)) if ($.kind(t) === 1 && openDialogs.includes(t)) return t;
  return null;
};
const lightDown = (t, p) => { if (popAuto.length || popHint.length) pressedPop = clickedPop(t); if (openDialogs.length) pressedDialog = clickedDialog(t, p); };
const lightUp = (t, p) => {
  if (popAuto.length || popHint.length) { const was = pressedPop; pressedPop = null; const n = clickedPop(t); if (n === was) hidePopsTo(n, false, true); }
  if (openDialogs.length) {
    const was = pressedDialog, n = clickedDialog(t, p), top = openDialogs[openDialogs.length - 1];
    pressedDialog = null;
    if (n === was && n !== top && closedBy(top) === 'any') requestClose(top);
  }
};

// ------------------------------------------------------- buttons that open them
const AIM = $.symbol('aims at');
// The element a button names by an attribute, or was given.
const aimOf = (n, attr) => {
  const set = n[AIM] && n[AIM][attr], v = $.attr(n, attr);
  if (v === null) return null;
  if (set && v === '') { for (let r = $.root(n); r; r = isRoot(r) ? $.root($.hostOf(r)) : null) if (r === $.root(set)) return set; return null; }
  const r = $.root(n);
  return v === '' ? null : $.query(r, '[id]', true).find(e => $.attr(e, 'id') === v) || null;
};
const aim = (C, prop, attr) => Object.defineProperty(C.prototype, prop, {
  configurable: true, enumerable: true,
  get() { return aimOf(this, attr); },
  set(v) {
    if (v === null || v === undefined) { if (this[AIM]) this[AIM][attr] = null; this.removeAttribute(attr); return; }
    if (!(v instanceof Element)) throw new TypeError(`Failed to set the '${prop}' property on '${C.name}': Failed to convert value to 'Element'.`);
    this.setAttribute(attr, '');
    (this[AIM] || hide(this, AIM, {}))[attr] = v;
  },
});
for (const c of ['HTMLInputElement', 'HTMLButtonElement']) aim(G[c], 'popoverTargetElement', 'popovertarget');
aim(G.HTMLButtonElement, 'commandForElement', 'commandfor');
for (const c of ['HTMLAnchorElement', 'HTMLAreaElement', 'HTMLButtonElement', 'SVGAElement']) aim(G[c], 'interestForElement', 'interestfor');
const POP_INPUTS = /^(submit|reset|image|button)$/;
const popTarget = n => {
  if ($.attr(n, 'popovertarget') === null || $.disabled(n) || ($.name(n) === 'input' && !POP_INPUTS.test(n.type))) return null;
  if (formOf(n) && isSubmitButton(n)) return null;
  const t = aimOf(n, 'popovertarget');
  return t && popMode(t) !== null ? t : null;
};
const commandTarget = n => ($.name(n) === 'button' && $.attr(n, 'commandfor') !== null && !$.disabled(n) ? aimOf(n, 'commandfor') : null);
// A button's work, when it has any of this kind.
K.buttonWorks = (n, target) => {
  if ($.name(n) === 'button' && $.attr(n, 'commandfor') !== null) {
    const t = aimOf(n, 'commandfor'), c = n.command;
    if (!t || c === '' || !isHTML(t)) return;
    if (!c.startsWith('--')) { const pop = c.endsWith('-popover'); if (!pop && !isDialog(t)) return; }
    if (!fire(t, new G.CommandEvent('command', { cancelable: true, composed: true, command: c, source: n })) || !$.connected(t)) return;
    if (c === 'show-popover' || (c === 'toggle-popover' && !popShows(t))) showPop(t, false, n);
    else if (c === 'hide-popover' || c === 'toggle-popover') hidePop(t, true, true, false, n);
    else if (c === 'show-modal') { if (!opened(t) && !popShows(t)) openDialog(t, true, n); }
    else if (c === 'close') closeDialog(t, $.attr(n, 'value'), n);
    else if (c === 'request-close') requestClose(t, $.attr(n, 'value'), n);
    return;
  }
  const t = popTarget(n);
  if (!t || (t !== n && flatHas(t, target) && flatHas(n, t))) return;
  const how = n.popoverTargetAction;
  if (popShows(t)) { if (how !== 'show') hidePop(t, true, true, false, n); } else if (how !== 'hide') showPop(t, false, n);
};

const popSource = (what, o) => { if (o === undefined || o === null) return null; if (typeof o !== 'object' && typeof o !== 'function') throw new TypeError(`Failed to execute '${what}' on 'HTMLElement': The provided value is not of type 'ShowPopoverOptions'.`); const v = o.source; if (v === undefined) return null; if (!(v instanceof HTMLElement)) throw new TypeError(`Failed to execute '${what}' on 'HTMLElement': Failed to read the 'source' property: Failed to convert value to 'HTMLElement'.`); return v; };
mixin(HTMLElement, {
  get popover() { return popMode(this); },
  set popover(v) { if (v === null || v === undefined) this.removeAttribute('popover'); else this.setAttribute('popover', v); },
  showPopover(options = {}) { showPop(this, true, popSource('showPopover', options)); },
  hidePopover() { hidePop(this, true, true, true, null); },
  togglePopover(options = {}) {
    const o = typeof options === 'object' || typeof options === 'function' ? options || {} : {}, force = o === options ? o.force : !!options;
    const source = popSource('togglePopover', o);
    if (popShows(this) && (force === undefined || !force)) hidePop(this, true, true, true, null);
    else if (force === undefined || force) showPop(this, true, source);
    else popCheck(this, popShows(this), true, null);
    return popShows(this);
  },
});
enumAttr(G.HTMLDialogElement, 'closedBy', 'closedby', ['any', 'closerequest', 'none'], '');
const closedByAttr = Object.getOwnPropertyDescriptor(G.HTMLDialogElement.prototype, 'closedBy');
Object.defineProperty(G.HTMLDialogElement.prototype, 'closedBy', { ...closedByAttr, get() { return closedBy(this); } });
mixin(G.HTMLDialogElement, {
  get returnValue() { return dlgOf(this).value; },
  set returnValue(v) { dlgOf(this).value = str(v); },
  show() { openDialog(this, false, null); },
  showModal() { openDialog(this, true, null); },
  close(returnValue = undefined) { closeDialog(this, returnValue === undefined ? undefined : str(returnValue), null); },
  requestClose(returnValue = undefined) { requestClose(this, returnValue === undefined ? undefined : str(returnValue), null); },
});
