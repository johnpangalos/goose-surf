// -------------------------------------------------------------- scrolling
K.hitTest = (x, y) => (x < 0 || y < 0 || x >= G.innerWidth || y >= G.innerHeight ? null : $.hit(+x, +y));
const scrollPending = new Set();
K.scroll = (n, x, y) => {
  const isDoc = $.kind(n) === 9 || n === document.scrollingElement;
  const t = isDoc ? document : n;
  if ($.scrollTo(t, +x || 0, +y || 0)) {
    const ev = isDoc ? document : n;
    if (!scrollPending.has(ev)) { scrollPending.add(ev); setTimeout(() => { scrollPending.delete(ev); fireSimple(ev, 'scroll', isDoc); fireSimple(ev, 'scrollend', isDoc); K.frame(); }, 0); }
  }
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
K.reveal = (n, o) => {
  if (o === false) o = { block: 'end' };
  o = typeof o === 'object' && o ? o : {};
  const block = o.block || (o.ifNeeded ? 'nearest' : 'start'), inline = o.inline || 'nearest';
  // The target's scroll margin expands its alignment bounds, not its layout.
  // Leave the engine's focus/scrollIntoViewIfNeeded visibility heuristic alone.
  const margin = side => o.ifNeeded ? 0 : parseFloat($.style(n, 'scroll-margin-' + side)) || 0;
  const mt = margin('top'), mr = margin('right'), mb = margin('bottom'), ml = margin('left');
  let p = $.parent(n);
  for (; p; p = $.kind(p) === 11 ? $.hostOf(p) : $.parent(p)) {
    const isRoot = p === document.documentElement;
    if ($.kind(p) !== 1) continue;
    if (!isRoot && (p === document.body || !/auto|scroll|hidden/.test($.style(p, 'overflow-y') + $.style(p, 'overflow-x')))) continue;
    const m = $.metrics(p), r = $.rect(n), stuck = $.offset(n, null, true);
    r[0] -= stuck[0]; r[1] -= stuck[1];
    let vx, vy;
    if (isRoot) { vx = 0; vy = 0; } else { const b = $.rect(p); vx = b[0] + m[3]; vy = b[1] + m[2]; }
    const w = isRoot ? G.innerWidth : m[0], h = isRoot ? G.innerHeight : m[1];
    if (o.ifNeeded && r[0] >= vx && r[1] >= vy && r[0] + r[2] <= vx + w && r[1] + r[3] <= vy + h) continue;
    const dx = alignTo(inline, r[0] - ml, r[0] + r[2] + mr, vx, vx + w);
    const dy = alignTo(block, r[1] - mt, r[1] + r[3] + mb, vy, vy + h);
    if (dx || dy) { if (isRoot) K.scroll(document, vp()[2] + dx, vp()[3] + dy); else K.scroll(p, m[7] + dx, m[6] + dy); }
  }
};

// ------------------------------------------------------------------ focus
K.naturallyFocusable = n => { const t = $.name(n); if (t === 'input') return lc($.attr(n, 'type') || '') !== 'hidden'; if (t === 'a' || t === 'area') return $.attr(n, 'href') !== null; return ['button', 'select', 'textarea', 'iframe', 'summary'].includes(t) || ($.attr(n, 'contenteditable') !== null && $.attr(n, 'contenteditable') !== 'false'); };
const focusable = n => $.kind(n) === 1 && $.connected(n) && !$.disabled(n) && $.attr(n, 'inert') === null && (K.naturallyFocusable(n) || !Number.isNaN(parseInt($.attr(n, 'tabindex')))) && $.rects(n).length > 0 && $.style(n, 'visibility') === 'visible';
const isEditable = n => ($.name(n) === 'input' && TYPED.includes(n.type)) || $.name(n) === 'textarea';
const commitChange = n => { if (isEditable(n) && n[EDITED]) { hide(n, EDITED, false); if (n.value !== n[FOCUSV]) { hide(n, FOCUSV, n.value); fireSimple(n, 'change', true); } } };
const EDITED = $.symbol('edited by the user');
K.focus = (n, o) => {
  const old = $.focus();
  if (n && !focusable(n)) return;
  if (old === n) return;
  if (old) {
    commitChange(old);
    $.focus(null);
    fire(old, new FocusEvent('blur', { composed: true, relatedTarget: n }));
    fire(old, new FocusEvent('focusout', { bubbles: true, composed: true, relatedTarget: n }));
    if ($.focus() !== null && $.focus() !== n) return;
  }
  if (!n) return;
  $.focus(n);
  if (K.inFrame || K.frameCount()) $.post('focus', '{}');
  if (isEditable(n)) hide(n, FOCUSV, n.value);
  if (!(o && o.preventScroll)) K.reveal(n, { ifNeeded: true });
  fire(n, new FocusEvent('focus', { composed: true, relatedTarget: old }));
  if ($.focus() === n) fire(n, new FocusEvent('focusin', { bubbles: true, composed: true, relatedTarget: old }));
};
const focusOrder = () => { const all = $.query(document, '*', true).filter(n => focusable(n) && !(parseInt($.attr(n, 'tabindex')) < 0)); const key = n => { const t = parseInt($.attr(n, 'tabindex')); return t > 0 ? t : Infinity; }; return all.map((n, i) => [n, key(n), i]).sort((a, b) => (a[1] === b[1] ? a[2] - b[2] : a[1] - b[1])).map(x => x[0]); };

// ------------------------------------------------------- click activation
const activationTarget = n => {
  for (; n && $.kind(n) === 1; n = $.parent(n)) {
    const t = $.name(n);
    if (t === 'input' || t === 'button' || t === 'select' || t === 'textarea' || t === 'label' || t === 'summary' || t === 'option') return n;
    if ((t === 'a' || t === 'area') && $.attr(n, 'href') !== null) return n;
  }
  return null;
};
const FORWARDED = ['pointerId', 'pointerType', 'isPrimary', 'clientX', 'clientY', 'screenX', 'screenY', 'button', 'buttons', 'altKey', 'ctrlKey', 'metaKey', 'shiftKey'];
const isInteractive = n => { const t = $.name(n); return ['button', 'details', 'embed', 'iframe', 'label', 'select', 'textarea'].includes(t) || (t === 'input' && n.type !== 'hidden') || (t === 'a' && $.attr(n, 'href') !== null) || ((t === 'audio' || t === 'video') && $.attr(n, 'controls') !== null) || ((t === 'img' || t === 'object') && $.attr(n, 'usemap') !== null); };
const toggleInput = n => { fireSimple(n, 'input', true); fireSimple(n, 'change', true); };
K.click = (target, ev, trusted) => {
  const send = () => (trusted ? fire(target, ev) : dispatch(target, ev));
  const a = activationTarget(target);
  if (!a) return send();
  if (['input', 'button', 'select', 'textarea'].includes($.name(a)) && $.disabled(a)) return a === target && trusted ? true : send();
  const t = $.name(a) === 'input' ? a.type : $.name(a) === 'button' ? a.type : '';
  let undo = null;
  if ($.name(a) === 'input' && (t === 'checkbox' || t === 'radio')) {
    const before = a.checked, ind = a.indeterminate, prev = t === 'radio' ? radioGroup(a).find(r => r.checked) : null;
    if (t === 'checkbox') { a.checked = !before; a.indeterminate = false; } else a.checked = true;
    undo = () => { a.checked = before; a.indeterminate = ind; if (prev) prev.checked = true; };
    if (!send()) { undo(); return false; }
    if (a.checked !== before && $.connected(a)) toggleInput(a);
    return true;
  }
  if (!send()) return false;
  switch ($.name(a)) {
    case 'a': case 'area': {
      const href = resolved($.attr(a, 'href'));
      if (href === null) return true;
      const to = $.attr(a, 'target') || '';
      if ($.attr(a, 'download') !== null) { $.post('download', JSON.stringify({ url: href, name: $.attr(a, 'download') })); return true; }
      if (to === '_top' || to === '_parent') G.open(href, to);
      else if (to && to !== '_self' && K.frameNamed(to, href)) return true;
      else if (to && to !== '_self') $.post('open', JSON.stringify({ url: href, link: true, noopener: !/\bopener\b/.test($.attr(a, 'rel') || '') }));
      else goTo(href);
      return true;
    }
    case 'input': case 'button':
      if (t === 'submit' || t === 'image') { const f = formOf(a); if (f && $.connected(f)) K.requestSubmit(f, a); }
      else if (t === 'reset') { const f = formOf(a); if (f) f.reset(); }
      else if (t === 'file' && $.name(a) === 'input') $.fileChooser(a, $.attr(a, 'multiple') !== null);
      else if ($.name(a) === 'button' && $.attr(a, 'popovertarget')) { const p = document.getElementById($.attr(a, 'popovertarget')); if (p) { if (p.hasAttribute('popover-open')) p.hidePopover(); else p.showPopover(); } }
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
    case 'summary': { const d = $.parent(a); if (d && $.name(d) === 'details' && $.kids(d, true).find(c => $.name(c) === 'summary') === a) { d.open = !d.open; fire(d, new Event('toggle')); } return true; }
  }
  return true;
};

// ------------------------------------------------------------------ forms
const isSubmitButton = n => { const t = $.name(n), type = n.type; return $.ns(n) === 0 && ((t === 'input' && (type === 'submit' || type === 'image')) || (t === 'button' && type === 'submit')); };
const BUILDING = $.symbol('building'), CLICKED = $.symbol('clicked');
// The names and values a form sends; null while it is already at it.
K.formEntries = (form, submitter, encoding = 'UTF-8') => {
  if (form[BUILDING]) return null;
  hide(form, BUILDING, true);
  const list = [], add = (n, v) => list.push([n.toWellFormed(), typeof v === 'string' ? v.toWellFormed() : v]);
  for (const c of formControls(form)) {
    const t = $.name(c), type = c.type;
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
  hide(form, BUILDING, false);
  return data._l.slice();
};
const FORMVALUE = $.symbol('form value');
// Names and values as application/x-www-form-urlencoded, in an encoding.
const urlencoded = (list, encoding) => {
  const one = s => (encoding === 'UTF-8' || !/[^\0-\x7f]/.test(s) ? encodeForm(s) : encodedText(s, encoding).replace(/[^*\-.0-9A-Z_a-z ]/g, c => hexByte(c.charCodeAt(0))).replace(/ /g, '+'));
  return list.map(([k, v]) => one(crlf(k)) + '=' + one(crlf(v instanceof Blob ? v.name : v))).join('&');
};
K.submitForm = (form, btn) => {
  if (!$.connected(form)) return;
  const at = (n, d) => (btn && $.attr(btn, 'form' + n) !== null ? $.attr(btn, 'form' + n) : $.attr(form, n)) ?? d;
  const method = lc(at('method', 'get'));
  let encoding = outEncoding();
  const accept = $.attr(form, 'accept-charset');
  if (accept !== null) { encoding = 'UTF-8'; for (const l of accept.split(/[\t\n\f\r ]+/)) { const e = l && encodingNamed(l); if (e) { encoding = e.startsWith('UTF-16') || e === 'replacement' ? 'UTF-8' : e; break; } } }
  if (method === 'dialog') { const d = $.closest(form, 'dialog'); if (d && $.attr(d, 'open') !== null) d.close(btn ? (btn[CLICKED] && btn.type === 'image' ? btn[CLICKED].join() : $.attr(btn, 'value') ?? undefined) : undefined); return; }
  const list = K.formEntries(form, btn, encoding);
  if (list === null || !$.connected(form)) return;
  const u = resolveURL(at('action', '') || K.url);
  if (!u) return;
  const target = at('target', '') || '', go = o => formTo(target, hrefOf(u), o, form);
  if (u.scheme === 'javascript') { goTo(hrefOf(u)); return; }
  if (method !== 'post') { if (u.scheme !== 'mailto' && u.scheme !== 'data') { u.query = urlencoded(list, encoding); } go({}); return; }
  const enc = lc(at('enctype', ''));
  if (enc === 'multipart/form-data') { const [b, type] = multipart(list, encoding); go({ method: 'POST', body: b, contentType: type }); }
  else if (enc === 'text/plain') go({ method: 'POST', body: encodedText(list.map(([k, v]) => `${crlf(k)}=${crlf(v instanceof Blob ? v.name : v)}\r\n`).join(''), encoding), contentType: 'text/plain' });
  else go({ method: 'POST', body: urlencoded(list, encoding), contentType: 'application/x-www-form-urlencoded' });
};
// Navigates the window a form or link names.
const formTo = (target, url, o, n) => {
  const to = lc(target);
  if (to === '' || to === '_self') { navigate(url, o); return; }
  if (to === '_top' || to === '_parent') { if (!K.inFrame) navigate(url, o); else G.open(url, to); return; }
  if (to !== '_blank' && K.frameNamed(target, url, o)) return;
  $.post('open', JSON.stringify({ url, link: true, ...o, noopener: /\b(noopener|noreferrer)\b/.test($.attr(n, 'rel') || '') || (to === '_blank' && !/\bopener\b/.test($.attr(n, 'rel') || '')) }));
};
K.requestSubmit = (form, btn) => {
  if (form[SUBMITTING]) return;
  hide(form, SUBMITTING, true);
  try {
    if ($.attr(form, 'novalidate') === null && !(btn && $.attr(btn, 'formnovalidate') !== null)) { const bad = formControls(form).filter(c => c.checkValidity || c[INTERNALS]).filter(c => !checkValid(c)); if (bad[0]) { K.focus(bad[0]); return; } }
    if (fire(form, new SubmitEvent('submit', { bubbles: true, cancelable: true, submitter: btn })) && $.connected(form)) K.submitForm(form, btn);
  } finally { hide(form, SUBMITTING, false); }
};
const SUBMITTING = $.symbol('submitting');
const implicitSubmit = n => {
  const f = formOf(n);
  if (!f) return;
  const all = formControls(f);
  const b = all.find(c => c.type === 'submit' || c.type === 'image');
  if (b) { if (!$.disabled(b)) K.click(b, new PointerEvent('click', { bubbles: true, cancelable: true, composed: true, view: G }), true); return; }
  if (all.filter(c => $.name(c) === 'input' && TYPED.includes(c.type)).length <= 1) K.requestSubmit(f, null);
};

// ----------------------------------------------------------- text editing
const editRange = n => { const len = n.value.length; let r = n[SELR]; if (!r) r = hide(n, SELR, { start: 0, end: 0, dir: 'none' }); r.start = Math.min(r.start, len); r.end = Math.min(r.end, len); return r; };
const richHost = n => { let h = null; for (; n && $.kind(n) === 1; n = $.parent(n)) { const v = $.attr(n, 'contenteditable'); if (v === 'false') break; if (v !== null) h = n; } return h; };
const caret = (n, s, e = s) => { hide(n, SELR, { start: s, end: e, dir: 'none' }); $.touch(); };
// Replace [s, e) of a control with text, with beforeinput and input events.
const editControl = (n, s, e, text, inputType, data) => {
  if ($.attr(n, 'readonly') !== null || $.disabled(n)) return false;
  if (!fire(n, new InputEvent('beforeinput', { bubbles: true, cancelable: true, composed: true, data, inputType }))) return false;
  if (inputType === 'insertText' && !fire(n, new TextEvent('textInput', { bubbles: true, cancelable: true, composed: true, view: G, data }))) return false;
  const v = n.value;
  const mx = $.name(n) === 'textarea' || TEXTY.includes(n.type) || n.type === 'email' ? n.maxLength : -1;
  if (text && mx >= 0) text = text.slice(0, Math.max(0, mx - (v.length - (e - s))));
  if ($.name(n) === 'input') text = text.replace(/[\r\n]+/g, '');
  $.setValue(n, v.slice(0, s) + text + v.slice(e));
  hide(n, DIRTY, true); hide(n, EDITED, true);
  caret(n, s + text.length);
  fire(n, new InputEvent('input', { bubbles: true, composed: true, data, inputType }));
  return true;
};
const editRich = (host, act, inputType, data) => {
  if (!fire(host, new InputEvent('beforeinput', { bubbles: true, cancelable: true, composed: true, data, inputType }))) return;
  let r = theSelection[SEL].r;
  if (!r || !$.contains(host, r.startContainer)) { r = new Range(); r.selectNodeContents(host); r.collapse(false); selected(theSelection, r); }
  act(r);
  fire(host, new InputEvent('input', { bubbles: true, composed: true, data, inputType }));
};
const insertRich = (r, text) => {
  r.deleteContents();
  let c = r.startContainer, o = r.startOffset;
  if ($.kind(c) !== 3) { const k = $.kids(c, false), prev = k[o - 1]; if (prev && $.kind(prev) === 3) { c = prev; o = $.data(prev).length; } else { const t = document.createTextNode(''); insertNode(c, t, k[o] || null); c = t; o = 0; } }
  c.insertData(o, text);
  const nr = new Range(); nr.setStart(c, o + text.length); nr.setEnd(c, o + text.length);
  selected(theSelection, nr);
};
K.insertText = text => {
  const n = $.focus();
  if (!n) return;
  if (isEditable(n)) { const r = editRange(n); editControl(n, r.start, r.end, text, 'insertText', text); return; }
  const h = richHost(n);
  if (h) editRich(h, r => insertRich(r, text), 'insertText', text);
};
const deleteText = (n, back, word) => {
  if (isEditable(n)) {
    const r = editRange(n), v = n.value;
    let s = r.start, e = r.end;
    if (s === e) {
      if (back) { if (s === 0) return; s -= s > 1 && /[\udc00-\udfff]/.test(v[s - 1]) ? 2 : 1; if (word) while (s > 0 && !(/\s/.test(v[s - 1]) && !/\s/.test(v[s]))) s--; }
      else { if (e >= v.length) return; e += /[\ud800-\udbff]/.test(v[e]) && e + 1 < v.length ? 2 : 1; if (word) while (e < v.length && !/\s/.test(v[e])) e++; }
    }
    editControl(n, s, e, '', back ? 'deleteContentBackward' : 'deleteContentForward', null);
    return;
  }
  const h = richHost(n);
  if (!h) return;
  editRich(h, r => {
    if (!r.collapsed) { r.deleteContents(); return; }
    let c = r.startContainer, o = r.startOffset;
    if ($.kind(c) !== 3) { const k = $.kids(c, false)[back ? o - 1 : o]; if (!k) return; if ($.kind(k) !== 3) { removeNode(k); return; } c = k; o = back ? $.data(k).length : 0; }
    if (back && o > 0) { c.deleteData(o - 1, 1); const nr = new Range(); nr.setStart(c, o - 1); nr.setEnd(c, o - 1); selected(theSelection, nr); } else if (!back) c.deleteData(o, 1);
  }, back ? 'deleteContentBackward' : 'deleteContentForward', null);
};
const selectAll = n => { if (n && isEditable(n)) { caret(n, 0, n.value.length); fireSimple(n, 'select', true); return; } const h = n && richHost(n); const r = new Range(); r.selectNodeContents(h || document.body || document); selected(theSelection, r); };
K.execCommand = (c, v) => { const n = $.focus(); switch (c) { case 'inserttext': K.insertText(str(v)); return true; case 'delete': if (n) deleteText(n, true); return true; case 'forwarddelete': if (n) deleteText(n, false); return true; case 'selectall': selectAll(n); return true; case 'copy': K.clip = theSelection.toString(); return true; } return false; };

// --------------------------------------------------------------- keyboard
const MOVE = { ArrowLeft: 1, ArrowRight: 1, ArrowUp: 1, ArrowDown: 1, Home: 1, End: 1 };
const keyInit = p => ({ bubbles: true, cancelable: true, composed: true, view: G, key: p.key || '', code: p.code || '', location: p.location || 0, repeat: !!p.autoRepeat, altKey: !!(p.modifiers & 1), ctrlKey: !!(p.modifiers & 2), metaKey: !!(p.modifiers & 4), shiftKey: !!(p.modifiers & 8), keyCode: p.windowsVirtualKeyCode || 0, which: p.windowsVirtualKeyCode || 0 });
const keyTarget = () => $.focus() || document.body || document.documentElement;
const charKey = (p, text) => {
  const t = keyTarget();
  const code = text.charCodeAt(0);
  if (!fire(t, new KeyboardEvent('keypress', { ...keyInit(p), keyCode: code, charCode: code, which: code }))) return;
  const n = $.focus();
  if (!n) return;
  if (text === '\r' || text === '\n') {
    if ($.name(n) === 'textarea') { const r = editRange(n); editControl(n, r.start, r.end, '\n', 'insertLineBreak', null); }
    else if (isEditable(n)) { commitChange(n); implicitSubmit(n); }
    else if (['input', 'button', 'a', 'summary'].includes($.name(n))) {
      if ($.name(n) === 'input' && (n.type === 'checkbox' || n.type === 'radio')) implicitSubmit(n);
      else K.click(n, new PointerEvent('click', { bubbles: true, cancelable: true, composed: true, view: G }), true);
    } else { const h = richHost(n); if (h) editRich(h, r => insertRich(r, '\n'), 'insertParagraph', null); }
    return;
  }
  if (p.modifiers & 6) return;
  if (text === ' ' && !isEditable(n) && !richHost(n)) return;
  K.insertText(text);
};
const defaultKey = p => {
  const n = $.focus(), k = p.key, mod = p.modifiers & 6;
  if (mod && lc(k) === 'a') { selectAll(n); return; }
  if (mod && (lc(k) === 'c' || lc(k) === 'x') && n) { if (isEditable(n)) { const r = editRange(n); K.clip = n.value.slice(r.start, r.end); if (lc(k) === 'x') editControl(n, r.start, r.end, '', 'deleteByCut', null); } else K.clip = theSelection.toString(); return; }
  if (mod && lc(k) === 'v') { if (K.clip) K.insertText(K.clip); return; }
  if (k === 'Tab') { const l = focusOrder(); if (!l.length) return; const i = l.indexOf(n); const next = p.modifiers & 8 ? (i <= 0 ? l.length - 1 : i - 1) : i + 1 >= l.length ? 0 : i + 1; K.focus(l[next]); if (isEditable(l[next])) caret(l[next], 0, l[next].value.length); return; }
  if (n && (k === 'Backspace' || k === 'Delete')) { deleteText(n, k === 'Backspace', !!(p.modifiers & 2)); return; }
  if (k === 'Escape') { const d = $.query(document, 'dialog[open]', true).pop(); if (d && fireSimple(d, 'cancel', false, true)) d.close(); return; }
  if (n && $.name(n) === 'select' && MOVE[k]) {
    const os = $.query(n, 'option', true).filter(o => !$.disabled(o)), cur = os.indexOf(selectedOptions(n)[0]);
    const to = k === 'Home' ? 0 : k === 'End' ? os.length - 1 : k === 'ArrowDown' || k === 'ArrowRight' ? Math.min(os.length - 1, cur + 1) : Math.max(0, cur - 1);
    if (to !== cur && os[to]) { os[to].selected = true; toggleInput(n); }
    return;
  }
  if (n && $.name(n) === 'input' && n.type === 'radio' && MOVE[k]) { const g = radioGroup(n).filter(r => !$.disabled(r)), i = g.indexOf(n), to = g[(i + (k === 'ArrowDown' || k === 'ArrowRight' ? 1 : g.length - 1)) % g.length]; if (to && to !== n) { K.focus(to); to.click(); } return; }
  if (n && $.name(n) === 'input' && (n.type === 'range' || n.type === 'number') && (k === 'ArrowUp' || k === 'ArrowDown')) { const step = parseFloat($.attr(n, 'step')) || 1, old = n.value; let v = (+old || 0) + (k === 'ArrowUp' ? step : -step); const lo = parseFloat($.attr(n, 'min')), hi = parseFloat($.attr(n, 'max')); if (v < lo) v = lo; if (v > hi) v = hi; n.value = String(v); if (n.value !== old) toggleInput(n); return; }
  if (n && isEditable(n) && MOVE[k]) {
    const r = editRange(n), v = n.value, fwd = k === 'ArrowRight' || k === 'ArrowDown' || k === 'End';
    const back = r.dir === 'backward', anchor = back ? r.end : r.start, head = back ? r.start : r.end;
    let to;
    if (k === 'Home') { to = $.name(n) === 'textarea' ? v.lastIndexOf('\n', head - 1) + 1 : 0; }
    else if (k === 'End') { const e = $.name(n) === 'textarea' ? v.indexOf('\n', head) : -1; to = e < 0 ? v.length : e; }
    else if (k === 'ArrowUp' || k === 'ArrowDown') { const ls = v.lastIndexOf('\n', head - 1) + 1; if (k === 'ArrowUp') { if (ls === 0) to = 0; else { const ps = v.lastIndexOf('\n', ls - 2) + 1; to = Math.min(ps + head - ls, ls - 1); } } else { const le = v.indexOf('\n', head); if (le < 0) to = v.length; else { const ne = v.indexOf('\n', le + 1); to = Math.min(le + 1 + head - ls, ne < 0 ? v.length : ne); } } }
    else if (!(p.modifiers & 8) && r.start !== r.end) to = fwd ? r.end : r.start;
    else if (p.modifiers & 2) { to = head; if (fwd) { while (to < v.length && /\s/.test(v[to])) to++; while (to < v.length && !/\s/.test(v[to])) to++; } else { while (to > 0 && /\s/.test(v[to - 1])) to--; while (to > 0 && !/\s/.test(v[to - 1])) to--; } }
    else to = Math.max(0, Math.min(v.length, head + (fwd ? 1 : -1)));
    if (p.modifiers & 8) hide(n, SELR, { start: Math.min(anchor, to), end: Math.max(anchor, to), dir: to < anchor ? 'backward' : 'forward' }); else caret(n, to);
    $.touch();
    return;
  }
  const page = { PageDown: G.innerHeight * 0.875, PageUp: -G.innerHeight * 0.875, ArrowDown: 40, ArrowUp: -40, End: 1e9, Home: -1e9 }[k];
  if (page && !(n && (isEditable(n) || richHost(n)))) K.scroll(document, G.scrollX, G.scrollY + page);
};
// The element a space went down on.
let spaced = null;
K.key = p => {
  const init = keyInit(p);
  if (p.type === 'char') { if (p.text) charKey(p, p.text); return; }
  if (p.type === 'keyUp') {
    const t = keyTarget();
    const ok = fire(t, new KeyboardEvent('keyup', init));
    const n = $.focus();
    if (ok && p.key === ' ' && n && spaced === n && ($.name(n) === 'button' || $.name(n) === 'summary' || ($.name(n) === 'input' && !TYPED.includes(n.type) && n.type !== 'range'))) K.click(n, new PointerEvent('click', { bubbles: true, cancelable: true, composed: true, view: G }), true);
    return;
  }
  if (p.key === ' ') spaced = null;
  if (!fire(keyTarget(), new KeyboardEvent('keydown', init))) return;
  if (p.key === ' ') spaced = $.focus();
  if (p.text && !(p.modifiers & 2 && p.text !== '\r')) charKey(p, p.text);
  else defaultKey(p);
  for (const c of p.commands || []) if (lc(c).replace(':', '') === 'selectall') selectAll($.focus());
};

// ------------------------------------------------------------------ mouse
let over = null, downAt = null, dragging = null;
K.mx = 0; K.my = 0;
const chain = n => { const out = []; while (n) { if ($.kind(n) === 1) out.push(n); n = $.kind(n) === 11 ? $.hostOf(n) : $.parent(n); } return out; };
const mouseInit = (p, o) => ({ bubbles: true, cancelable: true, composed: true, view: G, clientX: p.x, clientY: p.y, screenX: p.x, screenY: p.y, button: { none: 0, left: 0, middle: 1, right: 2, back: 3, forward: 4 }[p.button] || 0, buttons: p.buttons || 0, altKey: !!(p.modifiers & 1), ctrlKey: !!(p.modifiers & 2), metaKey: !!(p.modifiers & 4), shiftKey: !!(p.modifiers & 8), movementX: p.x - K.mx, movementY: p.y - K.my, ...o });
const pointer = (type, p, o) => new PointerEvent(type, { ...mouseInit(p), pointerId: 1, pointerType: 'mouse', isPrimary: true, pressure: p.buttons ? 0.5 : 0, ...o });
const hover = (t, p) => {
  if (over === t) return;
  const old = over && $.connected(over) ? over : null;
  const a = chain(old), b = chain(t);
  over = t;
  $.hover(t);
  if (old) { fire(old, pointer('pointerout', p, { relatedTarget: t })); fire(old, new MouseEvent('mouseout', mouseInit(p, { relatedTarget: t }))); }
  for (const n of a) if (!b.includes(n)) { fire(n, pointer('pointerleave', p, { bubbles: false, cancelable: false, relatedTarget: t })); fire(n, new MouseEvent('mouseleave', mouseInit(p, { bubbles: false, cancelable: false, relatedTarget: t }))); }
  if (t) { fire(t, pointer('pointerover', p, { relatedTarget: old })); fire(t, new MouseEvent('mouseover', mouseInit(p, { relatedTarget: old }))); }
  for (const n of b.reverse()) if (!a.includes(n)) { fire(n, pointer('pointerenter', p, { bubbles: false, cancelable: false, relatedTarget: old })); fire(n, new MouseEvent('mouseenter', mouseInit(p, { bubbles: false, cancelable: false, relatedTarget: old }))); }
};
class DataTransferItem { constructor(kind, type, v) { hide(this, 'kind', kind); hide(this, 'type', type); hide(this, '_v', v); } getAsString(f) { if (this.kind === 'string') setTimeout(() => f(this._v), 0); } getAsFile() { return this.kind === 'file' ? this._v : null; } webkitGetAsEntry() { return null; } }
tag(DataTransferItem, 'DataTransferItem');
class DataTransferItemList {
  constructor(d) { hide(this, '_t', d); hide(this, '_l', []); }
  get length() { return this._l.length; }
  add(v, type) {
    const file = v instanceof File;
    if (!file && this._l.some(i => i.kind === 'string' && i.type === lc(type))) fail('NotSupportedError', `Failed to execute 'add' on 'DataTransferItemList': An item already exists for type '${lc(type)}'.`);
    const i = file ? new DataTransferItem('file', v.type, v) : new DataTransferItem('string', lc(type), str(v));
    this[this._l.push(i) - 1] = i;
    return i;
  }
  remove(n) { this._reset(this._l.filter((_, i) => i !== n)); } clear() { this._reset([]); }
  _reset(l) { for (let i = 0; i < this._l.length; i++) delete this[i]; hide(this, '_l', l); l.forEach((x, i) => { this[i] = x; }); }
  [Symbol.iterator]() { return this._l[Symbol.iterator](); }
}
tag(DataTransferItemList, 'DataTransferItemList');
const dataType = t => ((t = lc(str(t))) === 'text' ? 'text/plain' : t === 'url' ? 'text/uri-list' : t);
class DataTransfer {
  constructor() { hide(this, 'items', new DataTransferItemList(this)); this.dropEffect = 'none'; this.effectAllowed = 'none'; }
  get types() { const l = this.items._l; return [...l.filter(i => i.kind === 'string').map(i => i.type), ...(l.some(i => i.kind === 'file') ? ['Files'] : [])]; }
  get files() { return Object.setPrototypeOf(this.items._l.filter(i => i.kind === 'file').map(i => i._v), FileList.prototype); }
  getData(t) { const i = this.items._l.find(x => x.kind === 'string' && x.type === dataType(t)); return i ? i._v : ''; }
  setData(t, v) { t = dataType(t); this.items._reset(this.items._l.filter(i => i.kind !== 'string' || i.type !== t)); this.items.add(v, t); }
  clearData(t) { this.items._reset(this.items._l.filter(i => i.kind !== 'string' || (t !== undefined && i.type !== dataType(t)))); }
  setDragImage() {}
}
tag(DataTransfer, 'DataTransfer');
const dragEv = (type, p, o) => new DragEvent(type, mouseInit(p, { dataTransfer: dragging.data, ...o }));
const dragMove = (t, p) => {
  if (dragging.over !== t) { if (t) fire(t, dragEv('dragenter', p)); if (dragging.over) fire(dragging.over, dragEv('dragleave', p)); dragging.over = t; }
  fire(dragging.el, dragEv('drag', p));
  dragging.ok = !!t && !fire(t, dragEv('dragover', p));
};
const dragEnd = p => { const d = dragging; if (d.over) { if (d.ok) fire(d.over, dragEv('drop', p)); else fire(d.over, dragEv('dragleave', p)); } fire(d.el, dragEv('dragend', p, { cancelable: false })); dragging = null; downAt = null; };
K.mouse = p => {
  const t = K.hitTest(p.x, p.y) || document.documentElement;
  if (p.type === 'mouseMoved') {
    if (dragging) { dragMove(t, p); K.mx = p.x; K.my = p.y; return; }
    if (downAt && (p.buttons & 1) && Math.abs(p.x - downAt.x) + Math.abs(p.y - downAt.y) > 3 && !downAt.tried) {
      downAt.tried = true;
      const el = chain(downAt.t).find(n => $.attr(n, 'draggable') === 'true');
      if (el) { dragging = { el, data: new DataTransfer(), over: null, ok: false }; if (fire(el, dragEv('dragstart', p))) { dragMove(t, p); K.mx = p.x; K.my = p.y; return; } dragging = null; }
    }
    hover(t, p);
    fire(t, pointer('pointermove', p)); fire(t, new MouseEvent('mousemove', mouseInit(p)));
  } else if (p.type === 'mousePressed') {
    hover(t, p);
    const n = p.clickCount || 1;
    downAt = { t, x: p.x, y: p.y };
    const go = fire(t, pointer('pointerdown', p));
    const ok = fire(t, new MouseEvent('mousedown', mouseInit(p, { detail: n })));
    if (ok) {
      let f = t;
      while (f && !($.kind(f) === 1 && focusable(f))) f = $.kind(f) === 11 ? $.hostOf(f) : $.parent(f);
      const lab = !f && $.closest(t, 'label');
      if (!lab) K.focus(f || null);
      if (f && isEditable(f) && mouseInit(p).button === 0) { if (n >= 2) selectAll(f); else caret(f, f.value.length); }
      else if (f && richHost(f)) { const r = new Range(); r.selectNodeContents(richHost(f)); if (n < 3) r.collapse(false); selected(theSelection, r); }
      else if (n >= 2 && $.kind(t) === 1) { const r = new Range(); r.selectNodeContents(t); selected(theSelection, r); }
      else if (theSelection[SEL].r) selected(theSelection, null);
    }
    if (p.button === 'right') fire(t, pointer('contextmenu', p));
  } else if (p.type === 'mouseReleased') {
    if (dragging) { dragEnd(p); K.mx = p.x; K.my = p.y; return; }
    const n = p.clickCount === undefined ? 1 : p.clickCount;
    fire(t, pointer('pointerup', p)); fire(t, new MouseEvent('mouseup', mouseInit(p, { detail: n })));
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
    if (!fire(t, new WheelEvent('wheel', mouseInit(p, { deltaX: p.deltaX || 0, deltaY: p.deltaY || 0 })))) return;
    let dx = p.deltaX || 0, dy = p.deltaY || 0;
    for (const n of chain(t)) {
      const root = n === document.documentElement, m = $.metrics(n);
      if (!root && (n === document.body || !/auto|scroll/.test($.style(n, 'overflow-y') + $.style(n, 'overflow-x')))) continue;
      if (!root && ((dy > 0 && m[6] + m[1] >= m[5] - 1) || (dy < 0 && m[6] <= 0)) && !dx) continue;
      if (root) K.scroll(document, vp()[2] + dx, vp()[3] + dy); else K.scroll(n, m[7] + dx, m[6] + dy);
      break;
    }
  }
  K.mx = p.x; K.my = p.y;
};
K.touch = p => {
  const pt = p.touchPoints && p.touchPoints[0];
  const mk = (t, q) => ({ identifier: 0, target: t, clientX: q.x, clientY: q.y, pageX: q.x + G.scrollX, pageY: q.y + G.scrollY, screenX: q.x, screenY: q.y, radiusX: 1, radiusY: 1, force: 1 });
  if (p.type === 'touchStart' && pt) { const t = K.hitTest(pt.x, pt.y) || document.documentElement; K.touching = { t, x: pt.x, y: pt.y, moved: false }; const c = [mk(t, pt)]; fire(t, pointer('pointerdown', { ...pt, buttons: 1 }, { pointerType: 'touch' })); fire(t, new TouchEvent('touchstart', { bubbles: true, cancelable: true, composed: true, touches: c, targetTouches: c, changedTouches: c })); }
  else if (p.type === 'touchMove' && pt && K.touching) { K.touching.moved = true; K.touching.x = pt.x; K.touching.y = pt.y; const c = [mk(K.touching.t, pt)]; fire(K.touching.t, new TouchEvent('touchmove', { bubbles: true, cancelable: true, composed: true, touches: c, targetTouches: c, changedTouches: c })); }
  else if (K.touching) { const q = K.touching; K.touching = null; const c = [mk(q.t, q)]; fire(q.t, pointer('pointerup', q, { pointerType: 'touch' })); const ok = fire(q.t, new TouchEvent(p.type === 'touchCancel' ? 'touchcancel' : 'touchend', { bubbles: true, cancelable: true, composed: true, changedTouches: c })); if (ok && p.type === 'touchEnd' && !q.moved) { const b = { x: q.x, y: q.y, button: 'left', clickCount: 1 }; K.mouse({ ...b, type: 'mouseMoved' }); K.mouse({ ...b, type: 'mousePressed', buttons: 1 }); K.mouse({ ...b, type: 'mouseReleased' }); } }
};
K.setFiles = (n, files) => { hide(n, FILES, files.map(f => makeFile(f.bytes, f.name, f.type || ''))); toggleInput(n); };
K.resized = () => { fireSimple(G, 'resize'); K.frame(); };

// ------------------------------------------------------------------ XPath
// XPath 1.0: a tokenizer, a Pratt parser and a direct evaluator.
const xpTokens = s => { const re = /\s*(?:(\/\/|::|\.\.|!=|<=|>=|[\/()\[\].@,|+=<>*$-])|("[^"]*"|'[^']*')|(\d+(?:\.\d*)?|\.\d+)|([\w\u00b7-\uffff][\w.\u00b7-\uffff-]*(?::[\w*][\w.-]*)?))/y; const out = []; let i = 0; while (i < s.length && /\S/.test(s.slice(i))) { re.lastIndex = i; const m = re.exec(s); if (!m) fail('SyntaxError', `The string '${s}' is not a valid XPath expression.`); i = re.lastIndex; out.push(m[1] ? { t: m[1], op: true } : m[2] ? { t: m[2].slice(1, -1), lit: true } : m[3] ? { t: m[3], num: true } : { t: m[4], name: true }); } return out; };
const xpString = n => ($.isNode(n) ? ($.data(n) !== null ? $.data(n) : $.text(n)) : n.value);
const xpStr = v => (Array.isArray(v) ? (v.length ? xpString(v[0]) : '') : typeof v === 'number' ? (Object.is(v, -0) ? '0' : String(v)) : String(v));
const xpNum = v => { if (typeof v === 'number') return v; if (typeof v === 'boolean') return v ? 1 : 0; const s = xpStr(v).trim(); return s === '' ? NaN : +s; };
const xpBool = v => (Array.isArray(v) ? v.length > 0 : typeof v === 'number' ? v !== 0 && !Number.isNaN(v) : typeof v === 'string' ? v !== '' : v);
const xpParse = s => {
  const k = xpTokens(s);
  let i = 0;
  const bad = () => fail('SyntaxError', `The string '${s}' is not a valid XPath expression.`);
  const at = t => k[i] && k[i].op && k[i].t === t, eat = t => { if (at(t)) { i++; return true; } return false; }, need = t => { if (!eat(t)) bad(); };
  const LEVELS = [['or'], ['and'], ['=', '!='], ['<', '>', '<=', '>='], ['+', '-'], ['*', 'div', 'mod']];
  const bin = l => { if (l === LEVELS.length) return unary(); let a = bin(l + 1); while (k[i] && LEVELS[l].includes(k[i].t) && !k[i].lit) { const op = k[i++].t; a = { bin: op, a, b: bin(l + 1) }; } return a; };
  const unary = () => (eat('-') ? { neg: unary() } : union());
  const union = () => { let a = path(); while (eat('|')) a = { union: [a, path()] }; return a; };
  const preds = () => { const p = []; while (eat('[')) { p.push(bin(0)); need(']'); } return p; };
  const step = () => {
    if (eat('.')) return { axis: 'self', test: 'node()', preds: [] };
    if (eat('..')) return { axis: 'parent', test: 'node()', preds: [] };
    let axis = 'child';
    if (eat('@')) axis = 'attribute'; else if (k[i + 1] && k[i + 1].t === '::' && k[i].name) { axis = k[i].t; i += 2; }
    let test;
    if (eat('*')) test = '*'; else if (k[i] && k[i].name) { test = k[i++].t; if (['text', 'node', 'comment', 'processing-instruction'].includes(test) && eat('(')) { need(')'); test += '()'; } } else bad();
    return { axis, test, preds: preds() };
  };
  const DESC = { axis: 'descendant-or-self', test: 'node()', preds: [] };
  const steps = out => { out.push(step()); for (;;) { if (eat('//')) { out.push(DESC, step()); } else if (eat('/')) out.push(step()); else return out; } };
  const path = () => {
    const c = k[i];
    if (!c) bad();
    if (c.op && c.t === '//') { i++; return { path: steps([DESC]), abs: true }; }
    if (c.op && c.t === '/') { i++; return { path: k[i] && (k[i].name || at('*') || at('@') || at('.')) ? steps([]) : [], abs: true }; }
    let e = null;
    if (c.lit) { i++; e = { lit: c.t }; } else if (c.num) { i++; e = { lit: +c.t }; } else if (eat('(')) { e = bin(0); need(')'); }
    else if (c.name && k[i + 1] && k[i + 1].op && k[i + 1].t === '(' && !['text', 'node', 'comment', 'processing-instruction'].includes(c.t)) { i += 2; const args = []; if (!eat(')')) { do args.push(bin(0)); while (eat(',')); need(')'); } e = { fn: c.t, args }; }
    if (e) { const p = preds(); if (p.length) e = { filter: e, preds: p }; if (eat('//')) return { from: e, path: steps([DESC]) }; if (eat('/')) return { from: e, path: steps([]) }; return e; }
    return { path: steps([]) };
  };
  const r = bin(0);
  if (i < k.length) bad();
  return r;
};
const treeNode = n => $.isNode(n) && $.kind(n) !== 2;
const xpAxis = (n, axis) => {
  const out = [];
  const down = x => { for (const c of $.kids(x, false)) { out.push(c); down(c); } };
  if (!treeNode(n)) { if (axis === 'parent') return [n.ownerElement]; if (axis === 'self') return [n]; return []; }
  switch (axis) {
    case 'child': return $.kids(n, false);
    case 'self': return [n];
    case 'parent': return $.parent(n) ? [$.parent(n)] : [];
    case 'descendant': down(n); return out;
    case 'descendant-or-self': out.push(n); down(n); return out;
    case 'ancestor': case 'ancestor-or-self': for (let p = axis === 'ancestor' ? $.parent(n) : n; p; p = $.parent(p)) out.push(p); return out;
    case 'following-sibling': for (let p = $.next(n); p; p = $.next(p)) out.push(p); return out;
    case 'preceding-sibling': for (let p = $.prev(n); p; p = $.prev(p)) out.push(p); return out;
    case 'following': for (let a = n; a; a = $.parent(a)) for (let p = $.next(a); p; p = $.next(p)) { out.push(p); down(p); } return out;
    case 'preceding': for (let a = n; a; a = $.parent(a)) for (let p = $.prev(a); p; p = $.prev(p)) { const l = out.length; out.push(p); down(p); out.push(...out.splice(l).reverse()); } return out;
    case 'attribute': return $.kind(n) === 1 ? attrsOf(n).map(x => attrNode(n, x)) : [];
  }
  return out;
};
const xpTest = (n, axis, t) => { if (t === 'node()') return true; if (!treeNode(n)) return t === '*' || n.name === t; const k = $.kind(n); if (t === 'text()') return k === 3; if (t === 'comment()') return k === 8; if (t === '*') return k === 1; return k === 1 && ($.name(n) === (t.includes(':') ? t.split(':')[1] : t) || lc(t) === $.name(n)); };
const xpCmp = (op, a, b) => {
  if (Array.isArray(a) && Array.isArray(b)) return a.some(x => b.some(y => xpCmp(op, xpString(x), xpString(y))));
  if (Array.isArray(a) && typeof b !== 'boolean') return a.some(x => xpCmp(op, xpString(x), b));
  if (Array.isArray(b) && typeof a !== 'boolean') return b.some(x => xpCmp(op, a, xpString(x)));
  if (op === '=' || op === '!=') { const eq = typeof a === 'boolean' || typeof b === 'boolean' ? xpBool(a) === xpBool(b) : typeof a === 'number' || typeof b === 'number' ? xpNum(a) === xpNum(b) : xpStr(a) === xpStr(b); return op === '=' ? eq : !eq; }
  const x = xpNum(a), y = xpNum(b);
  return op === '<' ? x < y : op === '>' ? x > y : op === '<=' ? x <= y : x >= y;
};
const XF = {
  last: c => c.size, position: c => c.pos, count: (c, a) => a.length, string: (c, a) => xpStr(a === undefined ? [c.n] : a), concat: (c, ...a) => a.map(xpStr).join(''), 'starts-with': (c, a, b) => xpStr(a).startsWith(xpStr(b)), contains: (c, a, b) => xpStr(a).includes(xpStr(b)),
  'substring-before': (c, a, b) => { const i = xpStr(a).indexOf(xpStr(b)); return i < 0 ? '' : xpStr(a).slice(0, i); }, 'substring-after': (c, a, b) => { const i = xpStr(a).indexOf(xpStr(b)); return i < 0 ? '' : xpStr(a).slice(i + xpStr(b).length); },
  substring: (c, a, b, l) => { const s = Math.round(xpNum(b)), e = l === undefined ? Infinity : s + Math.round(xpNum(l)); return [...xpStr(a)].filter((x, i) => i + 1 >= s && i + 1 < e).join(''); }, 'string-length': (c, a) => xpStr(a === undefined ? [c.n] : a).length, 'normalize-space': (c, a) => xpStr(a === undefined ? [c.n] : a).replace(/[ \t\r\n]+/g, ' ').trim(),
  translate: (c, a, b, d) => { const f = xpStr(b), t = xpStr(d); return [...xpStr(a)].map(x => { const i = f.indexOf(x); return i < 0 ? x : t[i] || ''; }).join(''); }, boolean: (c, a) => xpBool(a), not: (c, a) => !xpBool(a), true: () => true, false: () => false, number: (c, a) => xpNum(a === undefined ? [c.n] : a), sum: (c, a) => a.reduce((s, n) => s + xpNum([n]), 0), floor: (c, a) => Math.floor(xpNum(a)), ceiling: (c, a) => Math.ceil(xpNum(a)), round: (c, a) => Math.round(xpNum(a)),
  name: (c, a) => { const n = a === undefined ? c.n : a[0]; return n ? (treeNode(n) ? ($.kind(n) === 1 ? $.name(n) : '') : n.name) : ''; }, id: (c, a) => xpStr(a).split(/\s+/).map(i => document.getElementById(i)).filter(Boolean),
};
XF['local-name'] = XF.name;
const xpSort = l => { const u = [...new Set(l)]; return u.length < 2 ? u : u.sort((a, b) => (treeNode(a) && treeNode(b) ? $.order(a, b) : 0)); };
const xpEval = (e, c) => {
  if ('lit' in e) return e.lit;
  if (e.bin) { if (e.bin === 'or') return xpBool(xpEval(e.a, c)) || xpBool(xpEval(e.b, c)); if (e.bin === 'and') return xpBool(xpEval(e.a, c)) && xpBool(xpEval(e.b, c)); const a = xpEval(e.a, c), b = xpEval(e.b, c); switch (e.bin) { case '+': return xpNum(a) + xpNum(b); case '-': return xpNum(a) - xpNum(b); case '*': return xpNum(a) * xpNum(b); case 'div': return xpNum(a) / xpNum(b); case 'mod': return xpNum(a) % xpNum(b); } return xpCmp(e.bin, a, b); }
  if (e.neg) return -xpNum(xpEval(e.neg, c));
  if (e.union) return xpSort(xpEval(e.union[0], c).concat(xpEval(e.union[1], c)));
  if (e.fn) { const f = XF[e.fn]; if (!f) fail('SyntaxError', `'${e.fn}' is not a valid XPath function.`); return f(c, ...e.args.map(a => xpEval(a, c))); }
  const narrow = (l, ps) => { for (const p of ps) { const size = l.length; l = l.filter((n, i) => { const v = xpEval(p, { n, pos: i + 1, size }); return typeof v === 'number' ? v === i + 1 : xpBool(v); }); } return l; };
  if (e.filter) return narrow(xpEval(e.filter, c), e.preds);
  let cur = e.from ? xpEval(e.from, c) : e.abs ? [treeNode(c.n) ? $.root(c.n) : document] : [c.n];
  for (const s of e.path) { let out = []; for (const n of cur) out = out.concat(narrow(xpAxis(n, s.axis).filter(x => xpTest(x, s.axis, s.test)), s.preds)); cur = cur.length > 1 || /^(ancestor|preceding)/.test(s.axis) ? xpSort(out) : out; }
  return cur;
};
class XPathResult {
  get snapshotLength() { return this._v.length; } snapshotItem(i) { return this._v[i] || null; } iterateNext() { return this._v[this._i++] || null; }
  get singleNodeValue() { return this._v[0] || null; } get stringValue() { return xpStr(this._v); } get numberValue() { return xpNum(this._v); } get booleanValue() { return xpBool(this._v); } get resultType() { return Array.isArray(this._v) ? 4 : typeof this._v === 'number' ? 1 : typeof this._v === 'string' ? 2 : 3; }
}
tag(XPathResult, 'XPathResult');
Object.assign(XPathResult, { ANY_TYPE: 0, NUMBER_TYPE: 1, STRING_TYPE: 2, BOOLEAN_TYPE: 3, UNORDERED_NODE_ITERATOR_TYPE: 4, ORDERED_NODE_ITERATOR_TYPE: 5, UNORDERED_NODE_SNAPSHOT_TYPE: 6, ORDERED_NODE_SNAPSHOT_TYPE: 7, ANY_UNORDERED_NODE_TYPE: 8, FIRST_ORDERED_NODE_TYPE: 9 });
K.xpath = (expr, ctx) => { const r = new XPathResult(); hide(r, '_v', xpEval(xpParse(expr), { n: ctx, pos: 1, size: 1 })); hide(r, '_i', 0); return r; };
