// -------------------------------------------------------- HTML elements
const el = (name, tags, props, members, Base) => {
  const cls = ({ [name]: class extends (Base || HTMLElement) {} })[name];
  if (members) Object.defineProperties(cls.prototype, Object.getOwnPropertyDescriptors(members));
  if (props) reflect(cls, props);
  tag(cls, name);
  for (const t of tags.split(' ').filter(Boolean)) $.proto(t, cls.prototype);
  return cls;
};
$.proto(-1, HTMLElement.prototype);
$.proto(-2, SVGElement.prototype);
$.proto(-3, Element.prototype);
$.proto(-4, ShadowRoot.prototype);
$.proto(-13, Text.prototype);
$.proto(-18, Comment.prototype);
$.proto(-12, Attr.prototype);
$.proto(-14, CDATASection.prototype);
$.proto(-17, ProcessingInstruction.prototype);
$.proto(-20, DocumentType.prototype);
$.proto(-21, DocumentFragment.prototype);
el('HTMLUnknownElement', '');
el('HTMLHtmlElement', 'html', 'version');
el('HTMLHeadElement', 'head');
el('HTMLTitleElement', 'title', '', { get text() { return $.text(this); }, set text(v) { this.textContent = v; } });
el('HTMLBaseElement', 'base', 'href:u target');
el('HTMLMetaElement', 'meta', 'name content httpEquiv:s:http-equiv media');
el('HTMLBodyElement', 'body', 'bgColor:s:bgcolor');
el('HTMLDivElement', 'div', 'align');
el('HTMLSpanElement', 'span');
el('HTMLParagraphElement', 'p', 'align');
el('HTMLHeadingElement', 'h1 h2 h3 h4 h5 h6', 'align');
el('HTMLBRElement', 'br');
el('HTMLHRElement', 'hr');
el('HTMLPreElement', 'pre listing xmp');
el('HTMLQuoteElement', 'q blockquote', 'cite:u');
el('HTMLUListElement', 'ul');
el('HTMLOListElement', 'ol', 'start:n reversed:b type');
el('HTMLLIElement', 'li', 'value:n');
el('HTMLDListElement', 'dl');
el('HTMLModElement', 'ins del', 'cite:u dateTime');
el('HTMLTimeElement', 'time', 'dateTime');
el('HTMLDataElement', 'data', 'value');
el('HTMLPictureElement', 'picture');
el('HTMLSourceElement', 'source', 'src:u srcset sizes media type');
el('HTMLTrackElement', 'track', 'src:u kind label srclang');
el('HTMLMapElement', 'map', 'name');
el('HTMLAreaElement', 'area', 'alt href:u target');
el('HTMLObjectElement', 'object', 'data:u type');
el('HTMLEmbedElement', 'embed', 'src:u type');
el('HTMLMenuElement', 'menu');
el('HTMLCanvasElement', 'canvas', 'width:n height:n', { getContext() { return null; }, toDataURL() { return 'data:,'; }, toBlob(cb) { cb(null); } });
const HTMLMediaElement = el('HTMLMediaElement', '', 'src:u autoplay:b controls:b loop:b muted:b preload', { play() { return Promise.reject(new DOMException('media is not supported', 'NotSupportedError')); }, pause() {}, load() {}, canPlayType() { return ''; }, get paused() { return true; }, get currentTime() { return 0; }, get duration() { return NaN; }, get readyState() { return 0; } });
el('HTMLVideoElement', 'video', 'poster:u width:n height:n', null, HTMLMediaElement);
el('HTMLAudioElement', 'audio', '', null, HTMLMediaElement);
// Live collections of an element, kept so that asking again gives the same one.
const liveOf = (el, key, f) => cached(el, key, () => collection(f));
const kidsNamed = (el, ...names) => $.kids(el, true).filter(c => $.ns(c) === 0 && names.includes($.name(c)));
const htmlIn = (n, t) => own2($.create(1, t), docOf(n));
const rowOf = (list, i, what) => { i = toLong(i); if (i < -1 || i >= list.length) fail('IndexSizeError', `The index provided (${i}) is outside the range [-1, ${list.length}).`); return i === -1 ? list[list.length - 1] || null : list[i]; };
const tableRows = t => { const out = [], mid = [], end = []; for (const c of $.kids(t, true)) { if ($.ns(c) !== 0) continue; const n = $.name(c); if (n === 'thead') out.push(...kidsNamed(c, 'tr')); else if (n === 'tbody') mid.push(...kidsNamed(c, 'tr')); else if (n === 'tr') mid.push(c); else if (n === 'tfoot') end.push(...kidsNamed(c, 'tr')); } return [...out, ...mid, ...end]; };
const tablePart = (t, n) => kidsNamed(t, n)[0] || null;
const setTablePart = (t, n, v) => {
  if (v !== null && (!$.isNode(v) || $.ns(v) !== 0 || $.name(v) !== n)) { if (v === undefined || !$.isNode(v) || $.kind(v) !== 1 || !/^(thead|tbody|tfoot|caption)$/.test($.name(v))) throw new TypeError(`Failed to set the '${n}' property: the value is not of the right type.`); hierarchy(`Not a ${n} element.`); }
  const was = tablePart(t, n);
  if (was) removeNode(was);
  if (!v) return;
  insertNode(t, v, n === 'caption' ? $.first(t) : n === 'thead' ? $.kids(t, true).find(c => !($.ns(c) === 0 && /^(caption|colgroup)$/.test($.name(c)))) || null : null);
};
el('HTMLTableElement', 'table', 'align border frame rules summary width bgColor:S:bgcolor cellPadding:S:cellpadding cellSpacing:S:cellspacing', {
  get caption() { return tablePart(this, 'caption'); }, set caption(v) { setTablePart(this, 'caption', v); },
  createCaption() { let c = this.caption; if (!c) insertNode(this, c = htmlIn(this, 'caption'), $.first(this)); return c; }, deleteCaption() { const c = this.caption; if (c) removeNode(c); },
  get tHead() { return tablePart(this, 'thead'); }, set tHead(v) { setTablePart(this, 'thead', v); },
  createTHead() { if (!this.tHead) setTablePart(this, 'thead', htmlIn(this, 'thead')); return this.tHead; }, deleteTHead() { const c = this.tHead; if (c) removeNode(c); },
  get tFoot() { return tablePart(this, 'tfoot'); }, set tFoot(v) { setTablePart(this, 'tfoot', v); },
  createTFoot() { let c = this.tFoot; if (!c) insertNode(this, c = htmlIn(this, 'tfoot'), null); return c; }, deleteTFoot() { const c = this.tFoot; if (c) removeNode(c); },
  get tBodies() { return liveOf(this, 'tBodies', () => kidsNamed(this, 'tbody')); },
  createTBody() { const c = htmlIn(this, 'tbody'), l = kidsNamed(this, 'tbody'), last = l[l.length - 1]; insertNode(this, c, last ? $.next(last) : null); return c; },
  get rows() { return liveOf(this, 'rows', () => tableRows(this)); },
  insertRow(i = -1) {
    const l = tableRows(this);
    i = toLong(i);
    if (i < -1 || i > l.length) fail('IndexSizeError', `Failed to execute 'insertRow' on 'HTMLTableElement': The index provided (${i}) is greater than the number of rows in the table (${l.length}).`);
    const r = htmlIn(this, 'tr');
    if (!l.length) { const bs = kidsNamed(this, 'tbody'); let b = bs[bs.length - 1]; if (!b) { b = htmlIn(this, 'tbody'); insertNode(b, r, null); insertNode(this, b, null); } else insertNode(b, r, null); }
    else if (i === -1 || i === l.length) insertNode($.parent(l[l.length - 1]), r, null);
    else insertNode($.parent(l[i]), r, l[i]);
    return r;
  },
  deleteRow(i) { need(1, arguments, "'deleteRow' on 'HTMLTableElement'"); const r = rowOf(tableRows(this), i); if (r) removeNode(r); },
});
el('HTMLTableSectionElement', 'tbody thead tfoot', 'align ch:s:char chOff:s:charoff vAlign:s:valign', {
  get rows() { return liveOf(this, 'rows', () => kidsNamed(this, 'tr')); },
  insertRow(i = -1) { const l = kidsNamed(this, 'tr'); i = toLong(i); if (i < -1 || i > l.length) fail('IndexSizeError', `The provided index (${i}) is outside the range [-1, ${l.length}].`); const r = htmlIn(this, 'tr'); insertNode(this, r, i === -1 ? null : l[i] || null); return r; },
  deleteRow(i) { need(1, arguments, "'deleteRow' on 'HTMLTableSectionElement'"); const r = rowOf(kidsNamed(this, 'tr'), i); if (r) removeNode(r); },
});
el('HTMLTableRowElement', 'tr', 'align ch:s:char chOff:s:charoff vAlign:s:valign bgColor:S:bgcolor', {
  get cells() { return liveOf(this, 'cells', () => kidsNamed(this, 'td', 'th')); },
  get rowIndex() { let t = $.parent(this); if (t && /^(thead|tbody|tfoot)$/.test($.name(t))) t = $.parent(t); return t && $.name(t) === 'table' && $.ns(t) === 0 ? tableRows(t).indexOf(this) : -1; },
  get sectionRowIndex() { const p = $.parent(this); return !p || $.ns(p) !== 0 ? -1 : $.name(p) === 'table' ? tableRows(p).indexOf(this) : /^(thead|tbody|tfoot)$/.test($.name(p)) ? kidsNamed(p, 'tr').indexOf(this) : -1; },
  insertCell(i = -1) { const l = kidsNamed(this, 'td', 'th'); i = toLong(i); if (i < -1 || i > l.length) fail('IndexSizeError', `The value provided (${i}) is outside the range [-1, ${l.length}].`); const c = htmlIn(this, 'td'); insertNode(this, c, i === -1 ? null : l[i] || null); return c; },
  deleteCell(i) { need(1, arguments, "'deleteCell' on 'HTMLTableRowElement'"); const r = rowOf(kidsNamed(this, 'td', 'th'), i); if (r) removeNode(r); },
});
el('HTMLTableCellElement', 'td th', 'headers scope abbr align axis height width ch:s:char chOff:s:charoff noWrap:b vAlign:s:valign bgColor:S:bgcolor', { get colSpan() { const v = parseInt($.attr(this, 'colspan')); return v >= 1 && v <= 1000 ? v : v > 1000 ? 1000 : 1; }, set colSpan(v) { this.setAttribute('colspan', toULong(v)); }, get rowSpan() { const v = parseInt($.attr(this, 'rowspan')); return v >= 0 && v <= 65534 ? v : v > 65534 ? 65534 : 1; }, set rowSpan(v) { this.setAttribute('rowspan', toULong(v)); }, get cellIndex() { const p = $.parent(this); return p && $.name(p) === 'tr' ? kidsNamed(p, 'td', 'th').indexOf(this) : -1; } });
el('HTMLTableCaptionElement', 'caption');
el('HTMLTableColElement', 'col colgroup', 'span:n');
el('HTMLTemplateElement', 'template', 'shadowRootMode shadowRootDelegatesFocus:b shadowRootClonable:b shadowRootSerializable:b', { get content() { const c = $.content(this); if (!c[THOST]) hide(c, THOST, this); return c; } });
el('HTMLSlotElement', 'slot', 'name', {
  assignedNodes(o) { return o && o.flatten ? flattened(this) : slotted(this); },
  assignedElements(o) { return this.assignedNodes(o).filter(n => $.kind(n) === 1); },
  assign(...nodes) { for (const n of nodes) { if (!$.isNode(n) || ($.kind(n) !== 1 && $.kind(n) !== 3)) throw new TypeError("Failed to execute 'assign' on 'HTMLSlotElement': parameter is not of type 'Node'."); const was = n[INSLOT]; if (was && was[MANUAL]) was[MANUAL] = was[MANUAL].filter(x => x !== n); hide(n, INSLOT, this); } hide(this, MANUAL, [...new Set(nodes)]); const r = $.root(this); if (isRoot(r)) assignSlots(r); },
});
const INSLOT = Symbol('manual slot');
el('HTMLDetailsElement', 'details', 'open:b name');
el('HTMLDialogElement', 'dialog', 'open:b', { returnValue: '', show() { this.open = true; }, showModal() { this.open = true; }, close(v) { if (!this.open) return; this.open = false; if (v !== undefined) this.returnValue = v; queueMicrotask(() => fireSimple(this, 'close')); } });
el('HTMLIFrameElement', 'iframe frame', 'src:u srcdoc name width height allow loading', { get contentDocument() { return null; }, get contentWindow() { return K.frameWindow(this); }, getSVGDocument() { return this.contentDocument; } });
el('HTMLStyleElement', 'style', 'media type', { get sheet() { return sheetOf(this); }, get disabled() { return false; }, set disabled(v) {} });
el('HTMLLinkElement', 'link', 'href:u rel type media as crossOrigin:s:crossorigin integrity hreflang', { get sheet() { return sheetOf(this); }, get disabled() { return this.hasAttribute('disabled'); }, set disabled(v) { this.toggleAttribute('disabled', !!v); } });
el('HTMLScriptElement', 'script', 'src:u type defer:b charset crossOrigin:s:crossorigin integrity noModule:b', { get text() { return $.text(this); }, set text(v) { this.textContent = v; }, get async() { return $.attr(this, 'async') !== null || !!this[FORCE_ASYNC]; }, set async(v) { hide(this, FORCE_ASYNC, false); this.toggleAttribute('async', !!v); } });
const FORCE_ASYNC = Symbol('force async');
const imageInfo = Symbol('image');
el('HTMLImageElement', 'img', 'alt src:u srcset sizes useMap:s:usemap crossOrigin:s:crossorigin loading decoding', {
  get complete() { const i = this[imageInfo]; return !i || i.done; }, get naturalWidth() { const i = this[imageInfo]; return i && i.ok ? i.w : 0; }, get naturalHeight() { const i = this[imageInfo]; return i && i.ok ? i.h : 0; },
  get width() { return $.connected(this) ? this.offsetWidth : parseInt($.attr(this, 'width')) || 0; }, set width(v) { this.setAttribute('width', v); }, get height() { return $.connected(this) ? this.offsetHeight : parseInt($.attr(this, 'height')) || 0; }, set height(v) { this.setAttribute('height', v); },
  get currentSrc() { return this.src; }, decode() { return Promise.resolve(); },
});
tokens(G.HTMLIFrameElement, 'sandbox', 'sandbox', ['allow-downloads', 'allow-forms', 'allow-modals', 'allow-orientation-lock', 'allow-pointer-lock', 'allow-popups', 'allow-popups-to-escape-sandbox', 'allow-presentation', 'allow-same-origin', 'allow-scripts', 'allow-top-navigation', 'allow-top-navigation-by-user-activation', 'allow-top-navigation-to-custom-protocols']);
tokens(G.HTMLLinkElement, 'relList', 'rel', ['alternate', 'dns-prefetch', 'icon', 'manifest', 'modulepreload', 'preconnect', 'prefetch', 'preload', 'stylesheet']);
tokens(G.HTMLLinkElement, 'sizes', 'sizes');
const anchorURL = { get() { try { return new URL($.attr(this, 'href') || '', K.baseURL()); } catch { return null; } } };
const A = el('HTMLAnchorElement', 'a', 'href:u target download rel hreflang type ping', { get text() { return $.text(this); }, set text(v) { this.textContent = v; }, toString() { return this.href; }});
tokens(A, 'relList', 'rel', ['noreferrer', 'noopener', 'opener']);
tokens(G.HTMLAreaElement, 'relList', 'rel', ['noreferrer', 'noopener', 'opener']);
for (const p of ['protocol', 'host', 'hostname', 'port', 'pathname', 'search', 'hash', 'origin']) Object.defineProperty(A.prototype, p, { get() { if ($.attr(this, 'href') === null) return ''; const u = anchorURL.get.call(this); return u ? u[p] : ''; }, set(v) { const u = anchorURL.get.call(this); if (u) { u[p] = v; this.setAttribute('href', u.href); } }, configurable: true });

// -------------------------------------------------------------- controls
const formOf = n => { const id = $.attr(n, 'form'); if (id !== null) { const f = G.document.getElementById(id); return f && $.name(f) === 'form' ? f : null; } return $.closest(n, 'form'); };
const labelsOf = n => { const out = []; for (const l of $.query($.root(n), 'label', true)) if (l.control === n) out.push(l); return nodeList(out); };
const LABELABLE = ['button', 'input', 'meter', 'output', 'progress', 'select', 'textarea'];
const SELR = Symbol('selection range'), FOCUSV = Symbol('value at focus'), VALID = Symbol('custom validity'), FILES = Symbol('files');
const validity = n => {
  const v = n.value, s = { badInput: false, customError: !!n[VALID], patternMismatch: false, rangeOverflow: false, rangeUnderflow: false, stepMismatch: false, tooLong: false, tooShort: false, typeMismatch: false, valueMissing: false };
  const t = n.type;
  if ($.attr(n, 'required') !== null) s.valueMissing = t === 'checkbox' ? !n.checked : t === 'radio' ? !radioGroup(n).some(r => r.checked) : v === '';
  if (v) {
    const p = $.attr(n, 'pattern');
    if (p !== null && $.name(n) === 'input') try { s.patternMismatch = !new RegExp('^(?:' + p + ')$').test(v); } catch {}
    if (t === 'email') s.typeMismatch = !/^[a-zA-Z0-9.!#$%&'*+\/=?^_`{|}~-]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*$/.test(v);
    if (t === 'url') try { new URL(v); } catch { s.typeMismatch = true; }
    if (t === 'number' || t === 'range') { const x = parseFloat(v), lo = parseFloat($.attr(n, 'min')), hi = parseFloat($.attr(n, 'max')); s.rangeUnderflow = x < lo; s.rangeOverflow = x > hi; }
    const mx = parseInt($.attr(n, 'maxlength')), mn = parseInt($.attr(n, 'minlength'));
    if (n[DIRTY]) { s.tooLong = v.length > mx; s.tooShort = v.length < mn; }
  }
  s.valid = !Object.keys(s).some(k => s[k]);
  return s;
};
const DIRTY = Symbol('dirty');
const Control = {
  get form() { return formOf(this); },
  get labels() { return labelsOf(this); },
  get name() { return $.attr(this, 'name') || ''; }, set name(v) { this.setAttribute('name', v); },
  get disabled() { return $.attr(this, 'disabled') !== null; }, set disabled(v) { this.toggleAttribute('disabled', !!v); },
  get willValidate() { return !$.disabled(this) && $.attr(this, 'readonly') === null; },
  get validity() { return Object.setPrototypeOf(validity(this), ValidityState.prototype); },
  get validationMessage() { return this[VALID] || (validity(this).valid ? '' : 'Please fill out this field.'); },
  setCustomValidity(m) { hide(this, VALID, str(m)); },
  checkValidity() { if (!this.willValidate || validity(this).valid) return true; fireSimple(this, 'invalid', false, true); return false; },
  reportValidity() { return this.checkValidity(); },
};
class ValidityState {}
tag(ValidityState, 'ValidityState');
const TextEditing = {
  get selectionStart() { return selRange(this) ? selRange(this).start : null; }, set selectionStart(v) { const r = selRange(this); this.setSelectionRange(v, Math.max(v, r.end)); },
  get selectionEnd() { return selRange(this) ? selRange(this).end : null; }, set selectionEnd(v) { const r = selRange(this); this.setSelectionRange(Math.min(r.start, v), v); },
  get selectionDirection() { return (this[SELR] && this[SELR].dir) || 'none'; },
  setSelectionRange(s, e, dir) { const n = this.value.length; s = Math.min(Math.max(0, s | 0), n); e = Math.min(Math.max(0, e | 0), n); hide(this, SELR, { start: Math.min(s, e), end: e, dir: dir || 'none' }); $.touch(); },
  select() { hide(this, SELR, { start: 0, end: this.value.length, dir: 'none' }); $.touch(); fireSimple(this, 'select', true); },
  setRangeText(t, s, e) { const r = selRange(this); if (s === undefined) { s = r.start; e = r.end; } const v = this.value; this.value = v.slice(0, s) + t + v.slice(e); this.setSelectionRange(s, s + t.length); },
  get defaultValue() { return $.name(this) === 'textarea' ? $.text(this) : $.attr(this, 'value') || ''; }, set defaultValue(v) { if ($.name(this) === 'textarea') this.textContent = v; else this.setAttribute('value', v); },
  get textLength() { return this.value.length; },
};
const selRange = n => { if ($.name(n) === 'input' && !TEXTY.includes(n.type)) return null; const len = n.value.length; let r = n[SELR]; if (!r) r = hide(n, SELR, { start: len, end: len, dir: 'none' }); if (r.start > len) r.start = len; if (r.end > len) r.end = len; return r; };
const TEXTY = ['text', 'search', 'url', 'tel', 'password'];
const TYPED = [...TEXTY, 'email', 'number', 'date', 'time', 'datetime-local', 'month', 'week'];
const INPUT_TYPES = [...TYPED, 'hidden', 'color', 'range', 'checkbox', 'radio', 'file', 'submit', 'image', 'reset', 'button'];
const radioGroup = n => { const name = $.attr(n, 'name'); if (!name) return [n]; const f = formOf(n); return $.query($.root(n), `input[type="radio" i][name="${CSS.escape(name)}"]`, true).filter(r => formOf(r) === f); };
const sanitize = (n, v) => {
  v = v === null || v === undefined ? '' : str(v);
  const t = n.type;
  if (t === 'number') return v.trim() !== '' && !Number.isNaN(Number(v)) && /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(v) ? v : '';
  const day = s => { const m = /^(\d{4,})-(\d\d)-(\d\d)$/.exec(s); return !!m && +m[2] >= 1 && +m[2] <= 12 && +m[3] >= 1 && +m[3] <= new Date(+m[1], +m[2], 0).getDate(); };
  const clock = s => /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d(\.\d{1,3})?)?$/.test(s);
  if (t === 'date') return day(v) ? v : '';
  if (t === 'time') return clock(v) ? v : '';
  if (t === 'month') return /^\d{4}-(0[1-9]|1[0-2])$/.test(v) ? v : '';
  if (t === 'week') return /^\d{4}-W(0[1-9]|[1-4]\d|5[0-3])$/.test(v) ? v : '';
  if (t === 'datetime-local') { const [d, c = ''] = v.split(/[T ]/); return day(d) && clock(c) ? d + 'T' + c : ''; }
  if (t === 'color') return /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : '#000000';
  if (t === 'range') { const lo = parseFloat($.attr(n, 'min')) || 0, hiA = parseFloat($.attr(n, 'max')), hi = Number.isNaN(hiA) ? 100 : hiA; let x = parseFloat(v); if (Number.isNaN(x)) x = hi < lo ? lo : lo + (hi - lo) / 2; x = Math.max(lo, Math.min(hi, x)); const sa = $.attr(n, 'step'), step = sa === 'any' ? 0 : parseFloat(sa) > 0 ? parseFloat(sa) : 1; if (step) { const k = Math.round((x - lo) / step); x = lo + k * step; if (x > hi) x -= step; x = +x.toFixed(10); } return String(x); }
  if (TEXTY.includes(t) || t === 'email') return v.replace(/[\r\n]/g, '');
  return v;
};
const setValue = (n, v) => { $.setValue(n, v); hide(n, SELR, { start: v.length, end: v.length, dir: 'none' }); };
el('HTMLInputElement', 'input', 'accept alt autocomplete formAction:u formMethod formTarget formNoValidate:b max min step pattern placeholder readOnly:b required:b multiple:b src:u dirName defaultChecked:b:checked capture', {
  ...{}, get type() { const t = lc($.attr(this, 'type') || 'text'); return INPUT_TYPES.includes(t) ? t : 'text'; }, set type(v) { this.setAttribute('type', v); },
  get value() {
    const t = this.type;
    if (t === 'file') { const f = this[FILES]; return f && f.length ? 'C:\\fakepath\\' + f[0].name : ''; }
    if (t === 'checkbox' || t === 'radio') { const v = $.attr(this, 'value'); return v === null ? 'on' : v; }
    if (t === 'hidden' || t === 'submit' || t === 'reset' || t === 'button' || t === 'image') return $.attr(this, 'value') || '';
    const v = $.value(this);
    return v !== null ? v : sanitize(this, $.attr(this, 'value') || '');
  },
  set value(v) {
    const t = this.type;
    if (t === 'file') { if (v === '') hide(this, FILES, []); return; }
    if (t === 'checkbox' || t === 'radio' || t === 'hidden' || t === 'submit' || t === 'reset' || t === 'button' || t === 'image') { this.setAttribute('value', v === null ? '' : v); return; }
    const old = this.value, nv = sanitize(this, v);
    if (nv !== old || $.value(this) === null) { if (nv !== old) setValue(this, nv); else $.setValue(this, nv); }
  },
  get checked() { return !!($.state(this) & 1); },
  set checked(v) { let s = $.state(this) | 2; s = v ? s | 1 : s & ~1; $.setState(this, s); if (v && this.type === 'radio') for (const r of radioGroup(this)) if (r !== this) $.setState(r, $.state(r) & ~1); },
  get indeterminate() { return !!($.state(this) & 32); }, set indeterminate(v) { const s = $.state(this); $.setState(this, v ? s | 32 : s & ~32); },
  get valueAsNumber() { const t = this.type; return t === 'number' || t === 'range' ? (this.value === '' ? NaN : +this.value) : t === 'date' ? Date.parse(this.value) : NaN; }, set valueAsNumber(v) { this.value = String(v); },
  get valueAsDate() { return this.type === 'date' && this.value ? new Date(this.value) : null; },
  get files() { if (this.type !== 'file') return null; return Object.setPrototypeOf((this[FILES] || []).slice(), FileList.prototype); }, set files(v) { hide(this, FILES, v ? [...v] : []); },
  get list() { const id = $.attr(this, 'list'); return id ? G.document.getElementById(id) : null; },
  get maxLength() { const v = parseInt($.attr(this, 'maxlength')); return Number.isNaN(v) ? -1 : v; }, set maxLength(v) { this.setAttribute('maxlength', v); },
  get minLength() { const v = parseInt($.attr(this, 'minlength')); return Number.isNaN(v) ? -1 : v; }, get size() { return parseInt($.attr(this, 'size')) || 20; }, set size(v) { this.setAttribute('size', v); },
  stepUp(n = 1) { this.value = String((+this.value || 0) + n * (parseFloat(this.step) || 1)); }, stepDown(n = 1) { this.stepUp(-n); }, showPicker() {},
});
class FileList { item(i) { return this[i] || null; } get [Symbol.iterator]() { return Array.prototype[Symbol.iterator]; } }
tag(FileList, 'FileList');
el('HTMLTextAreaElement', 'textarea', 'placeholder readOnly:b required:b autocomplete wrap', {
  get type() { return 'textarea'; }, get rows() { return parseInt($.attr(this, 'rows')) || 2; }, set rows(v) { this.setAttribute('rows', v); }, get cols() { return parseInt($.attr(this, 'cols')) || 20; }, set cols(v) { this.setAttribute('cols', v); },
  get value() { const v = $.value(this); return v !== null ? v : $.text(this); }, set value(v) { setValue(this, v === null ? '' : str(v).replace(/\r\n?/g, '\n')); },
  get maxLength() { const v = parseInt($.attr(this, 'maxlength')); return Number.isNaN(v) ? -1 : v; }, set maxLength(v) { this.setAttribute('maxlength', v); },
});
el('HTMLButtonElement', 'button', 'value formAction:u formMethod formTarget formNoValidate:b', { get type() { const t = lc($.attr(this, 'type') || ''); return t === 'button' || t === 'reset' ? t : 'submit'; }, set type(v) { this.setAttribute('type', v); } });
el('HTMLOptionElement', 'option', '', {
  get value() { const v = $.attr(this, 'value'); return v !== null ? v : this.text; }, set value(v) { this.setAttribute('value', v); },
  get text() { return $.text(this).replace(/[ \t\n\f\r]+/g, ' ').trim(); }, set text(v) { this.textContent = v; },
  get label() { return $.attr(this, 'label') || this.text; }, set label(v) { this.setAttribute('label', v); },
  get selected() { const s = $.closest(this, 'select'); return s ? selectedOptions(s).includes(this) : !!($.state(this) & 4); },
  set selected(v) { const s = $.closest(this, 'select'); if (v && s && !s.multiple) for (const o of $.query(s, 'option', true)) if (o !== this) $.setState(o, ($.state(o) & ~4) | 8); const st = $.state(this) | 8; $.setState(this, v ? st | 4 : st & ~4); },
  get defaultSelected() { return $.attr(this, 'selected') !== null; }, set defaultSelected(v) { this.toggleAttribute('selected', !!v); },
  get disabled() { return $.attr(this, 'disabled') !== null; }, set disabled(v) { this.toggleAttribute('disabled', !!v); },
  get index() { const s = $.closest(this, 'select'); return s ? $.query(s, 'option', true).indexOf(this) : 0; }, get form() { const s = $.closest(this, 'select'); return s ? s.form : null; },
});
el('HTMLOptGroupElement', 'optgroup', 'label disabled:b');
const selectedOptions = s => {
  const opts = $.query(s, 'option', true);
  if (s.multiple) return opts.filter(o => $.state(o) & 4);
  let r = null;
  for (const o of opts) if ($.state(o) & 4) r = o;
  if (r) return [r];
  if ((parseInt($.attr(s, 'size')) || 1) > 1 || s[CLEARED]) return [];
  r = opts.find(o => !$.disabled(o));
  return r ? [r] : [];
};
const CLEARED = Symbol('selection cleared');
const optionsOf = s => $.query(s, 'option', true).filter(o => $.ns(o) === 0);
const setOptionCount = (s, n) => { const o = optionsOf(s); n = toULong(n); for (let i = o.length - 1; i >= n; i--) removeNode(o[i]); if (n > o.length && n <= 100000) for (let i = o.length; i < n; i++) insertNode(s, htmlIn(s, 'option'), null); };
const setOption = (s, i, v) => { const o = optionsOf(s); if (v === null || v === undefined) { if (o[i]) removeNode(o[i]); return; } if (!(v instanceof G.HTMLOptionElement)) throw new TypeError("Failed to set an indexed property on 'HTMLOptionsCollection': parameter 2 is not of type 'HTMLOptionElement'."); if (i < o.length) replaceNode($.parent(o[i]), v, o[i]); else { setOptionCount(s, i); insertNode(s, v, null); } };
const addOption = (s, o, before) => {
  if (!(o instanceof G.HTMLOptionElement || o instanceof G.HTMLOptGroupElement)) throw new TypeError("Failed to execute 'add' on 'HTMLSelectElement': The provided value is not of type '(HTMLOptionElement or HTMLOptGroupElement)'.");
  if ($.contains(o, s)) hierarchy('The new child element contains the parent.');
  if ($.isNode(before)) { if (!$.contains(s, before) || before === s) fail('NotFoundError', 'The node before which the new node is to be inserted is not a child of this node.'); if (before === o) return; insertNode($.parent(before), o, before); return; }
  const ref = before === null || before === undefined ? null : optionsOf(s)[toLong(before)] || null;
  insertNode(ref ? $.parent(ref) : s, o, ref);
};
class HTMLOptionsCollection extends HTMLCollection {
  get length() { return itemsOf(this).length; }
  set length(n) { setOptionCount(this[ELEMENT], n); }
  add(o, before = null) { addOption(this[ELEMENT], o, before); }
  remove(i) { const o = itemsOf(this)[toLong(i)]; if (o) removeNode(o); }
  get selectedIndex() { return this[ELEMENT].selectedIndex; }
  set selectedIndex(v) { this[ELEMENT].selectedIndex = v; }
}
tag(HTMLOptionsCollection, 'HTMLOptionsCollection');
el('HTMLSelectElement', 'select', 'multiple:b required:b autocomplete', {
  get type() { return this.multiple ? 'select-multiple' : 'select-one'; },
  get options() { return cached(this, 'options', () => { const s = this, items = () => optionsOf(s); const l = liveList(HTMLOptionsCollection.prototype, items, { get: k => byName(items(), k), all: () => namesIn(items()), set: (i, v) => { setOption(s, +i, v); return true; } }); Reflect.defineProperty(l, ELEMENT, { value: s, configurable: true }); return l; }); },
  get length() { return optionsOf(this).length; }, set length(n) { setOptionCount(this, n); },
  get selectedOptions() { return liveOf(this, 'selectedOptions', () => selectedOptions(this)); },
  get selectedIndex() { const s = selectedOptions(this)[0]; return s ? $.query(this, 'option', true).indexOf(s) : -1; },
  set selectedIndex(i) { $.query(this, 'option', true).forEach((o, k) => { const st = $.state(o) | 8; $.setState(o, k === +i ? st | 4 : st & ~4); }); hide(this, CLEARED, +i < 0); },
  get value() { const s = selectedOptions(this)[0]; return s ? s.value : ''; },
  set value(v) { const o = $.query(this, 'option', true); this.selectedIndex = o.findIndex(x => x.value === str(v)); },
  get size() { return parseInt($.attr(this, 'size')) || 0; }, set size(v) { this.setAttribute('size', v); },
  add(o, before = null) { addOption(this, o, before); }, remove(i) { if (i === undefined) removeNode(this); else { const o = $.query(this, 'option', true)[i]; if (o) removeNode(o); } }, item(i) { return this.options[i] || null; }, showPicker() {},
});
el('HTMLFieldSetElement', 'fieldset', '', { get elements() { return liveOf(this, 'elements', () => $.query(this, 'button,fieldset,input,output,select,textarea', true)); }, get type() { return 'fieldset'; } });
el('HTMLLegendElement', 'legend', '', { get form() { return formOf(this); } });
el('HTMLOutputElement', 'output', '', { get type() { return 'output'; }, get value() { return $.text(this); }, set value(v) { this.textContent = v; } });
el('HTMLLabelElement', 'label', 'htmlFor:s:for', { get control() { const f = $.attr(this, 'for'); if (f !== null) { const c = f ? $.query($.root(this), '#' + CSS.escape(f), false) : null; return c && LABELABLE.includes($.name(c)) ? c : null; } return $.query(this, 'button,input:not([type=hidden i]),meter,output,progress,select,textarea', false); }, get form() { const c = this.control; return c ? c.form : null; } });
el('HTMLMeterElement', 'meter', '', { get value() { return parseFloat($.attr(this, 'value')) || 0; }, get max() { return parseFloat($.attr(this, 'max')) || 1; }, get min() { return parseFloat($.attr(this, 'min')) || 0; } });
el('HTMLProgressElement', 'progress', '', { get value() { return parseFloat($.attr(this, 'value')) || 0; }, set value(v) { this.setAttribute('value', v); }, get max() { return parseFloat($.attr(this, 'max')) || 1; }, set max(v) { this.setAttribute('max', v); }, get position() { return $.attr(this, 'value') === null ? -1 : this.value / this.max; } });
el('HTMLDataListElement', 'datalist', '', { get options() { return liveOf(this, 'options', () => $.query(this, 'option', true)); } });
for (const c of ['HTMLInputElement', 'HTMLTextAreaElement', 'HTMLSelectElement', 'HTMLButtonElement', 'HTMLFieldSetElement', 'HTMLOutputElement']) for (const [k, d] of Object.entries(Object.getOwnPropertyDescriptors(Control))) if (!Object.hasOwn(G[c].prototype, k)) Object.defineProperty(G[c].prototype, k, d);
for (const c of ['HTMLInputElement', 'HTMLTextAreaElement']) mixin(G[c], TextEditing);

// A form's controls, in tree order.
const formControls = f => $.query($.root(f), 'button,fieldset,input,object,output,select,textarea', true).filter(c => $.ns(c) === 0 && formOf(c) === f);
class RadioNodeList extends NodeList {
  get value() { for (const c of itemsOf(this)) if (c.type === 'radio' && c.checked) return c.value; return ''; }
  set value(v) { v = str(v); for (const c of itemsOf(this)) if (c.type === 'radio' && c.value === v) { c.checked = true; return; } }
}
tag(RadioNodeList, 'RadioNodeList');
const radioList = (f, k) => cached(f, 'radio ' + k, () => liveList(RadioNodeList.prototype, () => formControls(f).filter(c => c.type !== 'image' && ($.attr(c, 'id') === k || $.attr(c, 'name') === k))));
class HTMLFormControlsCollection extends HTMLCollection { namedItem(n) { need(1, arguments, "'namedItem' on 'HTMLFormControlsCollection'"); return this[NAMES].get(str(n)); } }
tag(HTMLFormControlsCollection, 'HTMLFormControlsCollection');
el('HTMLFormElement', 'form', 'name target enctype acceptCharset:s:accept-charset noValidate:b autocomplete', {
  get elements() {
    return cached(this, 'elements', () => {
      const items = () => formControls(this).filter(c => c.type !== 'image');
      return liveList(HTMLFormControlsCollection.prototype, items, { get: k => { const l = k === '' ? [] : items().filter(c => $.attr(c, 'id') === k || $.attr(c, 'name') === k); return l.length > 1 ? radioList(this, k) : l[0] || null; }, all: () => namesIn(items()) });
    });
  },
  get length() { return this.elements.length; },
  get action() { const v = $.attr(this, 'action'); try { return v ? new URL(v, K.baseURL()).href : G.location.href; } catch { return v || ''; } }, set action(v) { this.setAttribute('action', v); },
  get method() { const m = lc($.attr(this, 'method') || 'get'); return m === 'post' || m === 'dialog' ? m : 'get'; }, set method(v) { this.setAttribute('method', v); },
  submit() { K.submitForm(this, null); },
  requestSubmit(b) { K.requestSubmit(this, b || null); },
  reset() {
    if (!fireSimple(this, 'reset', true, true)) return;
    for (const c of formControls(this)) {
      const n = $.name(c);
      if (n === 'input') { $.setValue(c, null); $.setState(c, $.attr(c, 'checked') !== null ? 1 : 0); }
      else if (n === 'textarea') $.setValue(c, null);
      else if (n === 'select') for (const o of $.query(c, 'option', true)) $.setState(o, $.attr(o, 'selected') !== null ? 4 : 0);
    }
  },
  checkValidity() { let ok = true; for (const c of formControls(this)) if (c.checkValidity && !c.checkValidity()) ok = false; return ok; },
  reportValidity() { return this.checkValidity(); },
  [Symbol.iterator]() { return this.elements[Symbol.iterator](); },
});

// ------------------------------------------------------------- document
const docInfo = d => d[DOC] || null;
const currentDoc = () => G.document;
const namedChild = (d, t) => { const h = d.documentElement; if (!h || $.name(h) !== 'html' || $.ns(h) !== 0) return null; for (let c = $.first(h); c; c = $.next(c)) if ($.kind(c) === 1 && $.ns(c) === 0 && ($.name(c) === t || (t === 'body' && $.name(c) === 'frameset'))) return c; return null; };
const plainDoc = d => d === G.document || !isXML(d);
const makeElement = (d, n, o) => {
  if (customs.size && d === G.document) {
    const is = o && typeof o === 'object' && o.is !== undefined ? str(o.is) : typeof o === 'string' ? o : null, def = customs.get(is || n);
    if (def && (is ? ctorNames.get(def.ctor).tag === n : ctorNames.get(def.ctor).tag === n)) {
      if (is) { const e = $.create(1, n); $.setAttr(e, 'is', is); upgrade(e, false); return e; }
      try { const e = new def.ctor(); if (!$.isNode(e) || $.kind(e) !== 1 || !(e instanceof HTMLElement)) throw new TypeError('The result must implement HTMLElement interface'); for (const why of [$.attrNames(e).length && 'attributes', $.first(e) && 'children', $.parent(e) && 'a parent']) if (why) fail('NotSupportedError', `Failed to execute 'createElement' on 'Document': The result must not have ${why}`); if ($.name(e) !== n) fail('NotSupportedError', 'The result must have the same localName'); return e; } catch (x) { report(x); const e = $.create(1, n); return Object.setPrototypeOf(e, G.HTMLUnknownElement.prototype); }
    }
    const e = $.create(1, n);
    if (is) $.setAttr(e, 'is', is);
    return e;
  }
  const e = $.create(1, n);
  if (o && typeof o === 'object' && o.is !== undefined) hide(e, IS, str(o.is));
  return d === G.document ? e : own2(e, d);
};
const IS = Symbol('is');
const XMLNAME = /^[:A-Z_a-z\xc0-\xd6\xd8-\xf6\xf8-˿Ͱ-ͽͿ-῿‌-‍⁰-↏Ⰰ-⿯、-퟿豈-﷏ﷰ-�\u{10000}-\u{effff}][\-.0-9\xb7\u0300-\u036f\u203f-\u2040:A-Z_a-z\xc0-\xd6\xd8-\xf6\xf8-˿Ͱ-ͽͿ-῿‌-‍⁰-↏Ⰰ-⿯、-퟿豈-﷏ﷰ-�\u{10000}-\u{effff}]*$/u;
class Document extends Node {
  constructor() { const d = newDocument(new.target.prototype, { xml: true, type: 'application/xml', url: 'about:blank' }); return d; }
  get implementation() { return cached(this, 'implementation', () => { const i = Object.create(DOMImplementation.prototype); hide(i, DOC, this); return i; }); }
  get URL() { const i = docInfo(this); return i ? i.url : K.url; }
  get documentURI() { return this.URL; }
  get compatMode() { const i = docInfo(this); return (i ? !i.quirks : !$.quirks()) ? 'CSS1Compat' : 'BackCompat'; }
  get characterSet() { return (docInfo(this) ? 0 : K.charset) || 'UTF-8'; }
  get charset() { return this.characterSet; }
  get inputEncoding() { return this.characterSet; }
  get contentType() { const i = docInfo(this); return i ? i.type : K.contentType || 'text/html'; }
  get doctype() { for (let c = $.first(this); c; c = $.next(c)) if ($.kind(c) === 10) return c; return null; }
  get documentElement() { return nextElement($.first(this)); }
  getElementsByTagName(n) { need(1, arguments, "'getElementsByTagName' on 'Document'"); return byTag(this, n); }
  getElementsByTagNameNS(ns, n) { need(2, arguments, "'getElementsByTagNameNS' on 'Document'"); return byTagNS(this, ns, n); }
  getElementsByClassName(n) { need(1, arguments, "'getElementsByClassName' on 'Document'"); return byClass(this, n); }
  createElement(n, o) {
    need(1, arguments, "'createElement' on 'Document'");
    n = str(n);
    if (!/^[a-z][a-z0-9-]*$/.test(n)) { if (!okElementName(n)) badChar(`Failed to execute 'createElement' on 'Document': The tag name provided ('${n}') is not a valid name.`); }
    if (plainDoc(this)) return makeElement(this, lc(n), o);
    const html = this.contentType === 'application/xhtml+xml';
    return html ? makeElement(this, n, o) : own2($.create(1, n, 3), this);
  }
  createElementNS(ns, n, o) {
    need(2, arguments, "'createElementNS' on 'Document'");
    const [uri, prefix, local] = extract(ns, n, true);
    const k = nsIndex(uri);
    const e = k === 0 ? makeElement(this, local, o) : own2($.create(1, local, k), this);
    if (prefix !== null) { K.prefixes = true; hide(e, PREFIX, prefix); }
    return e;
  }
  createDocumentFragment() { return fragmentIn(this); }
  createTextNode(d) { need(1, arguments, "'createTextNode' on 'Document'"); return textIn(this, str(d)); }
  createCDATASection(d) { need(1, arguments, "'createCDATASection' on 'Document'"); if (!isXML(this)) fail('NotSupportedError', "Failed to execute 'createCDATASection' on 'Document': This operation is not supported for HTML documents."); d = str(d); if (d.includes(']]>')) badChar("Failed to execute 'createCDATASection' on 'Document': String cannot contain ']]>' since that is the end delimiter of a CData section."); const t = own2($.create(4, '#cdata-section'), this); $.setData(t, d); return t; }
  createComment(d) { need(1, arguments, "'createComment' on 'Document'"); const t = own2($.create(8), this); $.setData(t, str(d)); return t; }
  createProcessingInstruction(t, d) { need(2, arguments, "'createProcessingInstruction' on 'Document'"); t = str(t); d = str(d); if (!XMLNAME.test(t)) badChar(`Failed to execute 'createProcessingInstruction' on 'Document': The target provided ('${t}') is not a valid name.`); if (d.includes('?>')) badChar(`Failed to execute 'createProcessingInstruction' on 'Document': The data provided ('${d}') contains '?>'.`); const n = own2($.create(7, t), this); $.setData(n, d); return n; }
  importNode(n, deep = false) { need(1, arguments, "'importNode' on 'Document'"); isNode(n, 'importNode'); if ($.kind(n) === 9 || isRoot(n)) fail('NotSupportedError', "Failed to execute 'importNode' on 'Document': The node provided is a document, which may not be imported."); return cloneNode(n, typeof deep === 'object' && deep ? !deep.selfOnly : !!deep, this); }
  adoptNode(n) { need(1, arguments, "'adoptNode' on 'Document'"); isNode(n, 'adoptNode'); if ($.kind(n) === 9) fail('NotSupportedError', "Failed to execute 'adoptNode' on 'Document': The node provided is of type '#document', which may not be adopted."); if (isRoot(n)) hierarchy('The node provided is a shadow root, which may not be adopted.'); if ($.kind(n) === 11 && n[THOST]) return n; const from = K.docs ? docOf(n) : this; if ($.kind(n) === 2 && n[AOWNER]) dropAttr(n[AOWNER], findAttrNS(n[AOWNER], n.namespaceURI, n.localName)); removeNode(n); if (from !== this) { hide(n, OWNER, this); if (customs.size) for (const e of inclusive(n)) if (e[UP] && typeof e.adoptedCallback === 'function') guarded(() => e.adoptedCallback(from, this)); } return n; }
  createAttribute(n) { need(1, arguments, "'createAttribute' on 'Document'"); n = str(n); if (!okAttrName(n)) badChar(`Failed to execute 'createAttribute' on 'Document': The localName provided ('${n}') contains an invalid character.`); if (plainDoc(this)) n = lc(n); return newAttr(n, n, 0, '', this); }
  createAttributeNS(ns, n) { need(2, arguments, "'createAttributeNS' on 'Document'"); const [uri, , local] = extract(ns, n, false); return newAttr(str(n), local, attrNs(uri), '', this); }
  createEvent(t) { need(1, arguments, "'createEvent' on 'Document'"); const C = CREATABLE[lc(t)]; if (!C || !Object.hasOwn(CREATABLE, lc(t))) fail('NotSupportedError', `Failed to execute 'createEvent' on 'Document': The provided event type ('${t}') is invalid.`); const e = new C(''); e[EV].ready = false; return e; }
  createRange() { const r = new Range(); setBoundary(r, this, 0, this, 0); return r; }
  createNodeIterator(root, show = 0xffffffff, filter = null) { need(1, arguments, "'createNodeIterator' on 'Document'"); isNode(root, 'createNodeIterator'); return makeIterator(root, show, filter); }
  createTreeWalker(root, show = 0xffffffff, filter = null) { need(1, arguments, "'createTreeWalker' on 'Document'"); isNode(root, 'createTreeWalker'); return makeWalker(root, show, filter); }
  get location() { return docInfo(this) ? null : G.location; }
  set location(v) { if (!docInfo(this)) G.location.href = v; }
  get domain() { return docInfo(this) ? '' : G.location.hostname; }
  set domain(v) {}
  get referrer() { return docInfo(this) ? '' : K.referrer || ''; }
  get cookie() { return docInfo(this) ? '' : K.cookieGet(); }
  set cookie(v) { if (!docInfo(this)) K.cookieSet(str(v)); }
  get lastModified() { const d = new Date(), p = n => String(n).padStart(2, '0'); return `${p(d.getMonth() + 1)}/${p(d.getDate())}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`; }
  get readyState() { return docInfo(this) ? 'complete' : K.readyState; }
  get title() {
    const h = this.documentElement;
    let t;
    if (h && $.ns(h) === 1 && $.name(h) === 'svg') t = $.kids(h, true).find(c => $.name(c) === 'title' && $.ns(c) === 1);
    else t = $.query(this, '*|title', true).find(c => $.ns(c) === 0);
    if (!t) return '';
    let s = '';
    for (const c of $.kids(t, false)) if (isText(c)) s += $.data(c);
    return s.replace(/[ \t\n\f\r]+/g, ' ').replace(/^ | $/g, '');
  }
  set title(v) {
    const h = this.documentElement;
    if (!h) return;
    let t;
    if ($.ns(h) === 1 && $.name(h) === 'svg') { t = $.kids(h, true).find(c => $.name(c) === 'title' && $.ns(c) === 1); if (!t) { t = this.createElementNS(NS[1], 'title'); insertNode(h, t, $.first(h)); } }
    else if ($.ns(h) === 0) { t = $.query(this, 'title', true).find(c => $.ns(c) === 0); if (!t) { if (!this.head) return; t = own2($.create(1, 'title'), this); insertNode(this.head, t, null); } }
    else return;
    t.textContent = v;
  }
  get dir() { const h = this.documentElement; return h && $.name(h) === 'html' ? h.dir : ''; }
  set dir(v) { const h = this.documentElement; if (h && $.name(h) === 'html') h.dir = v; }
  get body() { return namedChild(this, 'body'); }
  set body(v) {
    if (!$.isNode(v) || $.kind(v) !== 1) throw new TypeError("Failed to set the 'body' property on 'Document': parameter 1 is not of type 'HTMLElement'.");
    if ($.ns(v) !== 0 || !/^(body|frameset)$/.test($.name(v))) hierarchy("The new body element is of type '" + v.tagName + "'. It must be either a 'BODY' or 'FRAMESET' element.");
    const b = this.body;
    if (b === v) return;
    if (b) replaceNode($.parent(b), v, b); else { const h = this.documentElement; if (!h) hierarchy('No document element exists.'); insertNode(h, v, null); }
  }
  get head() { return namedChild(this, 'head'); }
  get images() { return cached(this, 'images', () => collection(() => $.query(this, 'img', true))); }
  get embeds() { return cached(this, 'embeds', () => collection(() => $.query(this, 'embed', true))); }
  get plugins() { return this.embeds; }
  get links() { return cached(this, 'links', () => collection(() => $.query(this, 'a[href],area[href]', true))); }
  get forms() { return cached(this, 'forms', () => collection(() => $.query(this, 'form', true))); }
  get scripts() { return cached(this, 'scripts', () => collection(() => $.query(this, 'script', true))); }
  get anchors() { return cached(this, 'anchors', () => collection(() => $.query(this, 'a[name]', true))); }
  get applets() { return cached(this, 'applets', () => collection(() => [])); }
  get all() { return cached(this, 'all', () => collection(() => $.query(this, '*', true))); }
  getElementsByName(n) { n = str(n); return cached(this, 'name ' + n, () => liveNodes(() => $.query(this, '[name]', true).filter(e => $.ns(e) === 0 && $.attr(e, 'name') === n))); }
  get currentScript() { return docInfo(this) ? null : K.currentScript || null; }
  get defaultView() { return docInfo(this) ? null : G; }
  get hidden() { return false; } get visibilityState() { return 'visible'; }
  get fullscreenEnabled() { return false; }
  get activeElement() { if (docInfo(this)) return this.body || this.documentElement; let a = $.focus(); while (a && $.kind($.root(a)) === 11) a = $.hostOf($.root(a)); return a || this.body || this.documentElement; }
  get scrollingElement() { if (docInfo(this)) return null; return !$.quirks() ? this.documentElement : this.body; }
  get timeline() { return K.timeline || null; }
  get fonts() { return K.fonts || (K.fonts = Object.assign(new EventTarget(), { ready: Promise.resolve(), status: 'loaded', size: 0, add() {}, delete() {}, check() { return true; }, load() { return Promise.resolve([]); }, forEach() {}, [Symbol.iterator]() { return [][Symbol.iterator](); } })); }
  hasFocus() { return !docInfo(this); }
  createExpression() { return { evaluate() { return { snapshotLength: 0, snapshotItem() { return null; }, iterateNext() { return null; }, singleNodeValue: null }; } }; }
  evaluate(expr, ctx) { return K.xpath(str(expr), ctx || this); }
  getElementById(id) { need(1, arguments, "'getElementById' on 'Document'"); id = str(id); if (!id) return null; return $.query(this, '#' + CSS.escape(id), false); }
  write(...a) { noXML(this); K.write(this, a.map(str).join('')); }
  writeln(...a) { noXML(this); K.write(this, a.map(str).join('') + '\n'); }
  open(...a) { if (a.length > 2) return G.open(...a); noXML(this); K.open(this); return this; }
  close() { noXML(this); K.close(this); }
  execCommand(c, ui, v) { return K.execCommand(lc(c), v); } queryCommandSupported() { return true; } queryCommandEnabled() { return true; } queryCommandState() { return false; } queryCommandIndeterm() { return false; } queryCommandValue() { return ''; } exitFullscreen() { return Promise.resolve(); } startViewTransition(cb) { const p = Promise.resolve().then(cb); return { finished: p, ready: p, updateCallbackDone: p, skipTransition() {} }; }
  get designMode() { return this[DESIGN] || 'off'; }
  set designMode(v) { v = lc(v); if (v === 'on' || v === 'off') hide(this, DESIGN, v); }
  get bgColor() { return bodyAttr(this, 'bgcolor'); } set bgColor(v) { bodyAttr(this, 'bgcolor', v); }
  get fgColor() { return bodyAttr(this, 'text'); } set fgColor(v) { bodyAttr(this, 'text', v); }
  get linkColor() { return bodyAttr(this, 'link'); } set linkColor(v) { bodyAttr(this, 'link', v); }
  get vlinkColor() { return bodyAttr(this, 'vlink'); } set vlinkColor(v) { bodyAttr(this, 'vlink', v); }
  get alinkColor() { return bodyAttr(this, 'alink'); } set alinkColor(v) { bodyAttr(this, 'alink', v); }
  clear() {} captureEvents() {} releaseEvents() {}
}
const DESIGN = Symbol('design mode');
const bodyAttr = (d, n, v) => { const b = d.body; if (!b || $.name(b) !== 'body') return ''; if (v === undefined) return $.attr(b, n) || ''; b.setAttribute(n, nullStr(v)); };
const noXML = d => { if (isXML(d)) fail('InvalidStateError', 'Only HTML documents support dynamic markup insertion.'); };
mixin(Document, ParentNode);
mixin(Document, DocumentOrShadow);
tag(Document, 'Document');
unscopable(Document, ...PARENT, 'fullscreen');
class HTMLDocument extends Document { constructor() { illegal(); } }
tag(HTMLDocument, 'HTMLDocument');
class XMLDocument extends Document { constructor() { illegal(); } }
tag(XMLDocument, 'XMLDocument');
onHandlers(Document.prototype, [...ON, 'readystatechange', 'visibilitychange', 'fullscreenchange', 'fullscreenerror', 'pointerlockchange', 'pointerlockerror']);
$.proto(-19, HTMLDocument.prototype);
const htmlDocument = (html, url) => {
  const was = $.quirks(), d = newDocument(HTMLDocument.prototype, { xml: false, type: 'text/html', url: url || K.url, quirks: false });
  if (html !== null) { const q = $.parse(d, null, html); d[DOC].quirks = !!q; $.quirks(was); for (const s of $.query(d, 'script', true)) $.setState(s, $.state(s) | 16); }
  return d;
};
class DOMImplementation {
  constructor() { illegal(); }
  createDocumentType(n, pub, sys) { need(3, arguments, "'createDocumentType' on 'DOMImplementation'"); n = str(n); if (/[\t\n\f\r \0>]/.test(n)) badChar(`Failed to execute 'createDocumentType' on 'DOMImplementation': The qualified name provided ('${n}') contains an invalid character.`); const t = own2($.create(10, n), this[DOC]); $.doctype(t, str(pub), str(sys)); return t; }
  createDocument(ns, qn, type = null) {
    need(2, arguments, "'createDocument' on 'DOMImplementation'");
    ns = nsArg(ns); qn = qn === null ? '' : str(qn);
    if (type !== null && type !== undefined && !(type instanceof DocumentType)) throw new TypeError("Failed to execute 'createDocument' on 'DOMImplementation': parameter 3 is not of type 'DocumentType'.");
    const d = newDocument(XMLDocument.prototype, { xml: true, type: ns === NS[0] ? 'application/xhtml+xml' : ns === NS[1] ? 'image/svg+xml' : 'application/xml', url: 'about:blank' });
    const e = qn === '' ? null : d.createElementNS(ns, qn);
    if (type) insertNode(d, type, null);
    if (e) insertNode(d, e, null);
    return d;
  }
  createHTMLDocument(title) {
    const d = htmlDocument(null, 'about:blank');
    const t = own2($.create(10, 'html'), d), add = (p, n) => { const e = $.create(1, n); rawInsert(p, e, null); return e; };
    rawInsert(d, t, null);
    const h = add(d, 'html'), head = add(h, 'head');
    if (title !== undefined) { const x = add(head, 'title'); rawInsert(x, textIn(d, str(title)), null); }
    add(h, 'body');
    return d;
  }
  hasFeature() { return true; }
}
tag(DOMImplementation, 'DOMImplementation');

// ---------------------------------------------------------- traversal
class NodeFilter { constructor() { illegal(); } }
tag(NodeFilter, 'NodeFilter');
for (const [k, v] of Object.entries({ FILTER_ACCEPT: 1, FILTER_REJECT: 2, FILTER_SKIP: 3, SHOW_ALL: 0xffffffff, SHOW_ELEMENT: 1, SHOW_ATTRIBUTE: 2, SHOW_TEXT: 4, SHOW_CDATA_SECTION: 8, SHOW_ENTITY_REFERENCE: 16, SHOW_ENTITY: 32, SHOW_PROCESSING_INSTRUCTION: 64, SHOW_COMMENT: 128, SHOW_DOCUMENT: 256, SHOW_DOCUMENT_TYPE: 512, SHOW_DOCUMENT_FRAGMENT: 1024, SHOW_NOTATION: 2048 })) Object.defineProperty(NodeFilter, k, { value: v, enumerable: true });
const W = Symbol('walk');
const testNode = (w, n) => {
  if (w.active) fail('InvalidStateError', 'The filter is already running.');
  if (!((w.show >>> ($.kind(n) - 1)) & 1)) return 3;
  const f = w.filter;
  if (!f) return 1;
  w.active = true;
  try {
    if (typeof f === 'function') return toULong(f(n)) & 0xffff;
    const a = f.acceptNode;
    if (typeof a !== 'function') throw new TypeError("Failed to execute 'acceptNode' on 'NodeFilter': The provided callback is not callable.");
    return toULong(a.call(f, n)) & 0xffff;
  } finally { w.active = false; }
};
const filterArg = f => { if (f !== null && f !== undefined && typeof f !== 'function' && typeof f !== 'object') throw new TypeError("parameter 3 is not of type 'NodeFilter'."); return f === undefined ? null : f; };
const makeWalker = (root, show, filter) => { const w = Object.create(TreeWalker.prototype); hide(w, W, { root, show: show >>> 0, filter: filterArg(filter), at: root, active: false }); return w; };
const makeIterator = (root, show, filter) => { const w = Object.create(NodeIterator.prototype), s = { root, show: show >>> 0, filter: filterArg(filter), at: root, before: true, active: false }; hide(w, W, s); iterators.push(s); if (iterators.length > 64) iterators.shift(); return w; };
class TreeWalker {
  constructor() { illegal(); }
  get root() { return this[W].root; }
  get whatToShow() { return this[W].show; }
  get filter() { return this[W].filter; }
  get currentNode() { return this[W].at; }
  set currentNode(n) { this[W].at = isNode(n, 'currentNode'); }
  parentNode() { const w = this[W]; let n = w.at; while (n && n !== w.root) { n = $.parent(n); if (n && testNode(w, n) === 1) return w.at = n; } return null; }
  firstChild() { return walkChild(this[W], $.first, $.next); }
  lastChild() { return walkChild(this[W], $.last, $.prev); }
  previousSibling() { return walkSibling(this[W], $.prev, $.last); }
  nextSibling() { return walkSibling(this[W], $.next, $.first); }
  previousNode() {
    const w = this[W];
    let n = w.at;
    while (n !== w.root) {
      let s = $.prev(n);
      while (s) {
        n = s;
        let r = testNode(w, n);
        while (r !== 2 && $.last(n)) { n = $.last(n); r = testNode(w, n); }
        if (r === 1) return w.at = n;
        s = $.prev(n);
      }
      const p = $.parent(n);
      if (n === w.root || !p) return null;
      n = p;
      if (testNode(w, n) === 1) return w.at = n;
    }
    return null;
  }
  nextNode() {
    const w = this[W];
    let n = w.at, r = 1;
    for (;;) {
      while (r !== 2 && $.first(n)) { n = $.first(n); r = testNode(w, n); if (r === 1) return w.at = n; }
      let s = null;
      for (let t = n; t; t = $.parent(t)) { if (t === w.root) return null; s = $.next(t); if (s) break; }
      if (!s) return null;
      n = s;
      r = testNode(w, n);
      if (r === 1) return w.at = n;
    }
  }
}
const walkChild = (w, first, next) => {
  let n = first(w.at);
  while (n) {
    const r = testNode(w, n);
    if (r === 1) return w.at = n;
    if (r === 3) { const c = first(n); if (c) { n = c; continue; } }
    while (n) {
      const s = next(n);
      if (s) { n = s; break; }
      const p = $.parent(n);
      if (!p || p === w.root || p === w.at) return null;
      n = p;
    }
  }
  return null;
};
const walkSibling = (w, next, first) => {
  let n = w.at;
  if (n === w.root) return null;
  for (;;) {
    let s = next(n);
    while (s) {
      n = s;
      const r = testNode(w, n);
      if (r === 1) return w.at = n;
      s = first(n);
      if (r === 2 || !s) s = next(n);
    }
    n = $.parent(n);
    if (!n || n === w.root || testNode(w, n) === 1) return null;
  }
};
tag(TreeWalker, 'TreeWalker');
const following = (n, root) => { const c = $.first(n); if (c) return c; while (n && n !== root) { const s = $.next(n); if (s) return s; n = $.parent(n); } return null; };
const preceding = (n, root) => { if (n === root) return null; let p = $.prev(n); if (!p) return $.parent(n); while ($.last(p)) p = $.last(p); return p; };
const iterate = (w, next) => {
  let n = w.at, before = w.before;
  for (;;) {
    if (next) { if (!before) { n = following(n, w.root); if (!n) return null; } else before = false; }
    else if (before) { n = preceding(n, w.root); if (!n) return null; } else before = true;
    if (testNode(w, n) === 1) break;
  }
  w.at = n;
  w.before = before;
  return n;
};
class NodeIterator {
  constructor() { illegal(); }
  get root() { return this[W].root; }
  get referenceNode() { return this[W].at; }
  get pointerBeforeReferenceNode() { return this[W].before; }
  get whatToShow() { return this[W].show; }
  get filter() { return this[W].filter; }
  nextNode() { return iterate(this[W], true); }
  previousNode() { return iterate(this[W], false); }
  detach() {}
}
tag(NodeIterator, 'NodeIterator');

// ------------------------------------------------------------- ranges
// Ranges follow the tree's changes; the most recent ones, at least, as
// nothing says when the page is done with one.
let ranges = [];
const iterators = [];
const R = Symbol('range');
const nodeLen = n => { const k = $.kind(n); if (k === 10 || k === 2) return 0; if (k === 3 || k === 4 || k === 7 || k === 8) return $.data(n).length; let i = 0; for (let c = $.first(n); c; c = $.next(c)) i++; return i; };
const indexOf = n => { let i = 0, p = $.prev(n); while (p) { i++; p = $.prev(p); } return i; };
// Compare boundary points: -1, 0 or 1.
const cmpPoint = (a, ao, b, bo) => { if (a === b) return ao < bo ? -1 : ao > bo ? 1 : 0; const o = $.order(a, b); if (o === -1 && $.contains(a, b)) { let c = b; while ($.parent(c) !== a) c = $.parent(c); return indexOf(c) < ao ? 1 : -1; } if (o === 1 && $.contains(b, a)) { let c = a; while ($.parent(c) !== b) c = $.parent(c); return indexOf(c) < bo ? -1 : 1; } return o; };
const rangesRemove = (node, parent) => {
  let i = -1;
  for (const r of ranges) {
    if ($.contains(node, r.sc)) { if (i < 0) i = indexOf(node); r.sc = parent; r.so = i; }
    else if (r.sc === parent) { if (i < 0) i = indexOf(node); if (r.so > i) r.so--; }
    if ($.contains(node, r.ec)) { if (i < 0) i = indexOf(node); r.ec = parent; r.eo = i; }
    else if (r.ec === parent) { if (i < 0) i = indexOf(node); if (r.eo > i) r.eo--; }
  }
  for (const w of iterators) {
    if (node === w.root || !$.contains(node, w.at) || !$.contains(w.root, node)) continue;
    if (w.before) {
      let n = null;
      for (let t = node; t && t !== w.root; t = $.parent(t)) if ($.next(t)) { n = $.next(t); break; }
      if (n) { w.at = n; continue; }
      w.before = false;
    }
    let p = $.prev(node);
    if (!p) p = parent; else while ($.last(p)) p = $.last(p);
    w.at = p;
  }
};
const rangesInsert = (parent, i, count) => { for (const r of ranges) { if (r.sc === parent && r.so > i) r.so += count; if (r.ec === parent && r.eo > i) r.eo += count; } };
const rangesReplace = (n, o, c, len) => {
  for (const r of ranges) {
    if (r.sc === n) { if (r.so > o && r.so <= o + c) r.so = o; else if (r.so > o + c) r.so += len - c; }
    if (r.ec === n) { if (r.eo > o && r.eo <= o + c) r.eo = o; else if (r.eo > o + c) r.eo += len - c; }
  }
};
const rangesSplit = (n, t, o, p) => {
  const i = indexOf(n);
  for (const r of ranges) {
    if (r.sc === n && r.so > o) { r.sc = t; r.so -= o; }
    if (r.ec === n && r.eo > o) { r.ec = t; r.eo -= o; }
    if (r.sc === p && r.so === i + 1) r.so++;
    if (r.ec === p && r.eo === i + 1) r.eo++;
  }
};
// Text m is about to be merged into text c, at offset len.
const rangesMerge = (m, c, len) => {
  if (!ranges.length) return;
  const p = $.parent(m), i = indexOf(m);
  for (const r of ranges) {
    if (r.sc === m) { r.sc = c; r.so += len; } else if (r.sc === p && r.so === i) { r.sc = c; r.so = len; }
    if (r.ec === m) { r.ec = c; r.eo += len; } else if (r.ec === p && r.eo === i) { r.ec = c; r.eo = len; }
  }
};
const setBoundary = (r, sc, so, ec, eo) => { const p = r[R]; p.sc = sc; p.so = so; p.ec = ec; p.eo = eo; };
const contained = (p, n) => { const q = $.parent(n); if (!q) return false; const i = indexOf(n); return cmpPoint(n, 0, p.sc, p.so) > 0 && cmpPoint(n, nodeLen(n), p.ec, p.eo) < 0; };
class AbstractRange {
  constructor() { illegal(); }
  get startContainer() { return this[R].sc; }
  get startOffset() { return this[R].so; }
  get endContainer() { return this[R].ec; }
  get endOffset() { return this[R].eo; }
  get collapsed() { const p = this[R]; return p.sc === p.ec && p.so === p.eo; }
}
tag(AbstractRange, 'AbstractRange');
const rangeNode = (n, m) => { if (!$.isNode(n)) throw new TypeError(`Failed to execute '${m}' on 'Range': parameter 1 is not of type 'Node'.`); return n; };
const setPoint = (r, n, o, start) => {
  o = toULong(o);
  if ($.kind(n) === 10) fail('InvalidNodeTypeError', 'The node provided is of type DocumentType.');
  if (o > nodeLen(n)) fail('IndexSizeError', `There is no child at offset ${o}.`);
  const p = r[R];
  if (start) { if ($.root(n) !== $.root(p.sc) || cmpPoint(n, o, p.ec, p.eo) > 0) { p.ec = n; p.eo = o; } p.sc = n; p.so = o; }
  else { if ($.root(n) !== $.root(p.sc) || cmpPoint(n, o, p.sc, p.so) < 0) { p.sc = n; p.so = o; } p.ec = n; p.eo = o; }
};
const parentFor = n => $.parent(n) || fail('InvalidNodeTypeError', 'the given Node has no parent.');
const newRange = (sc, so, ec, eo) => { const r = new Range(); setBoundary(r, sc, so, ec, eo); return r; };
const isData = n => { const k = $.kind(n); return k === 3 || k === 4 || k === 7 || k === 8; };
const sliceOf = (n, s, e) => { const c = cloneNode(n, false, docOf(n)); $.setData(c, $.data(n).slice(s, e)); return c; };
class Range extends AbstractRange {
  constructor() { const r = Object.create(new.target.prototype), d = G.document, p = { sc: d, so: 0, ec: d, eo: 0 }; hide(r, R, p); if (ranges.length > 512) ranges = ranges.slice(256).concat(theSelection[SEL].r && !ranges.slice(256).includes(theSelection[SEL].r[R]) ? [theSelection[SEL].r[R]] : []); ranges.push(p); return r; }
  get commonAncestorContainer() { const p = this[R]; let n = p.sc; while (n && !$.contains(n, p.ec)) n = $.parent(n); return n; }
  setStart(n, o) { need(2, arguments, "'setStart' on 'Range'"); setPoint(this, rangeNode(n, 'setStart'), o, true); }
  setEnd(n, o) { need(2, arguments, "'setEnd' on 'Range'"); setPoint(this, rangeNode(n, 'setEnd'), o, false); }
  setStartBefore(n) { need(1, arguments, "'setStartBefore' on 'Range'"); setPoint(this, parentFor(rangeNode(n, 'setStartBefore')), indexOf(n), true); }
  setStartAfter(n) { need(1, arguments, "'setStartAfter' on 'Range'"); setPoint(this, parentFor(rangeNode(n, 'setStartAfter')), indexOf(n) + 1, true); }
  setEndBefore(n) { need(1, arguments, "'setEndBefore' on 'Range'"); setPoint(this, parentFor(rangeNode(n, 'setEndBefore')), indexOf(n), false); }
  setEndAfter(n) { need(1, arguments, "'setEndAfter' on 'Range'"); setPoint(this, parentFor(rangeNode(n, 'setEndAfter')), indexOf(n) + 1, false); }
  collapse(start = false) { const p = this[R]; if (start) { p.ec = p.sc; p.eo = p.so; } else { p.sc = p.ec; p.so = p.eo; } }
  selectNode(n) { need(1, arguments, "'selectNode' on 'Range'"); const q = parentFor(rangeNode(n, 'selectNode')), i = indexOf(n); setBoundary(this, q, i, q, i + 1); }
  selectNodeContents(n) { need(1, arguments, "'selectNodeContents' on 'Range'"); if ($.kind(rangeNode(n, 'selectNodeContents')) === 10) fail('InvalidNodeTypeError', 'The node provided is of type DocumentType.'); setBoundary(this, n, 0, n, nodeLen(n)); }
  compareBoundaryPoints(how, r) {
    need(2, arguments, "'compareBoundaryPoints' on 'Range'");
    how = toULong(how) & 0xffff;
    if (how > 3) fail('NotSupportedError', `The comparison method provided must be one of 'START_TO_START', 'START_TO_END', 'END_TO_END', or 'END_TO_START'.`);
    const a = this[R], b = r[R];
    if ($.root(a.sc) !== $.root(b.sc)) fail('WrongDocumentError', 'The source range is in a different document than this range.');
    const p = [[a.sc, a.so, b.sc, b.so], [a.ec, a.eo, b.sc, b.so], [a.ec, a.eo, b.ec, b.eo], [a.sc, a.so, b.ec, b.eo]][how];
    return cmpPoint(p[0], p[1], p[2], p[3]);
  }
  deleteContents() {
    if (this.collapsed) return;
    const p = this[R], { sc, so, ec, eo } = p;
    if (sc === ec && isData(sc)) { replaceData(sc, so, eo - so, ''); return; }
    const gone = [];
    const visit = x => { for (; x; x = $.next(x)) { if (contained(p, x)) gone.push(x); else visit($.first(x)); } };
    visit($.first(this.commonAncestorContainer));
    let node = sc, off = so;
    if (!$.contains(sc, ec)) { let n = sc; while ($.parent(n) && !$.contains($.parent(n), ec)) n = $.parent(n); node = $.parent(n); off = indexOf(n) + 1; }
    if (isData(sc)) replaceData(sc, so, nodeLen(sc) - so, '');
    for (const x of gone) removeNode(x);
    if (isData(ec)) replaceData(ec, 0, eo, '');
    setBoundary(this, node, off, node, off);
  }
  extractContents() { return takeContents(this, true); }
  cloneContents() { return takeContents(this, false); }
  insertNode(n) {
    need(1, arguments, "'insertNode' on 'Range'");
    rangeNode(n, 'insertNode');
    const p = this[R], s = p.sc;
    if ($.kind(s) === 7 || $.kind(s) === 8 || (isText(s) && !$.parent(s)) || s === n) hierarchy();
    let ref = isText(s) ? s : $.kids(s, false)[p.so] || null;
    const parent = ref ? $.parent(ref) : s;
    mayInsert(parent, n, ref, false);
    if (isText(s)) ref = splitText(s, p.so);
    if (n === ref) ref = $.next(ref);
    if ($.parent(n)) removeNode(n);
    let off = ref ? indexOf(ref) : nodeLen(parent);
    off += $.kind(n) === 11 ? nodeLen(n) : 1;
    insertNode(parent, n, ref);
    if (this.collapsed) { p.ec = parent; p.eo = off; }
  }
  surroundContents(n) {
    need(1, arguments, "'surroundContents' on 'Range'");
    rangeNode(n, 'surroundContents');
    const { sc, ec } = this[R], up = x => (isText(x) ? $.parent(x) : x);
    if (up(sc) !== up(ec)) fail('InvalidStateError', 'The Range has partially selected a non-Text node.');
    const k = $.kind(n);
    if (k === 9 || k === 10 || k === 11) fail('InvalidNodeTypeError', `The node provided is of type '${n.nodeName}'.`);
    const f = this.extractContents();
    if ($.first(n)) replaceAll(n, null);
    this.insertNode(n);
    insertNode(n, f, null);
    this.selectNode(n);
  }
  cloneRange() { const p = this[R]; return newRange(p.sc, p.so, p.ec, p.eo); }
  detach() {}
  isPointInRange(n, o) { need(2, arguments, "'isPointInRange' on 'Range'"); rangeNode(n, 'isPointInRange'); const p = this[R]; if ($.root(n) !== $.root(p.sc)) return false; pointOk(n, toULong(o)); o = toULong(o); return cmpPoint(n, o, p.sc, p.so) >= 0 && cmpPoint(n, o, p.ec, p.eo) <= 0; }
  comparePoint(n, o) { need(2, arguments, "'comparePoint' on 'Range'"); rangeNode(n, 'comparePoint'); const p = this[R]; if ($.root(n) !== $.root(p.sc)) fail('WrongDocumentError', 'The node provided and the Range are not in the same tree.'); o = toULong(o); pointOk(n, o); return cmpPoint(n, o, p.sc, p.so) < 0 ? -1 : cmpPoint(n, o, p.ec, p.eo) > 0 ? 1 : 0; }
  intersectsNode(n) { need(1, arguments, "'intersectsNode' on 'Range'"); rangeNode(n, 'intersectsNode'); const p = this[R]; if ($.root(n) !== $.root(p.sc)) return false; const q = $.parent(n); if (!q) return true; const i = indexOf(n); return cmpPoint(q, i, p.ec, p.eo) < 0 && cmpPoint(q, i + 1, p.sc, p.so) > 0; }
  toString() { return rangeTexts(this).map(([n, s, e]) => $.data(n).slice(s, e)).join(''); }
  createContextualFragment(h) {
    need(1, arguments, "'createContextualFragment' on 'Range'");
    let c = this[R].sc;
    if ($.kind(c) !== 1) c = $.kind(c) === 9 || $.kind(c) === 11 ? null : $.parent(c);
    if (!c || $.kind(c) !== 1 || ($.name(c) === 'html' && htmlNames(c))) c = own2($.create(1, 'body'), docOf(this[R].sc));
    const f = fragmentFrom(c, str(h));
    for (const s of $.query(f, 'script', true)) $.setState(s, $.state(s) & ~16);
    return f;
  }
  getClientRects() { return rectList(rangeRects(this)); }
  getBoundingClientRect() { const l = rangeRects(this).map(r => new DOMRect(r[0], r[1], r[2], r[3])); if (!l.length) { const c = this.startContainer; return $.kind(c) === 1 && !this.collapsed ? c.getBoundingClientRect() : new DOMRect(); } let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const r of l) { x0 = Math.min(x0, r.left); y0 = Math.min(y0, r.top); x1 = Math.max(x1, r.right); y1 = Math.max(y1, r.bottom); } return new DOMRect(x0, y0, x1 - x0, y1 - y0); }
}
const rangeRects = r => { const out = []; for (const [n, s, e] of rangeTexts(r)) out.push(...$.rangeRect(n, s, e)); return out; };
// The parts of text nodes a range holds.
const rangeTexts = r => {
  const p = r[R], out = [], root = r.commonAncestorContainer;
  let n = root;
  if (!isText(root)) { n = p.sc; if (!isText(n)) { n = $.first(p.sc) ? $.kids(p.sc, false)[p.so] || null : null; if (!n) { n = p.sc; while (n && n !== root && !$.next(n)) n = $.parent(n); n = n && n !== root ? $.next(n) : null; } } }
  for (; n; n = following(n, root)) {
    if (!isText(n)) { if (n === p.ec && p.eo === 0) break; if (cmpPoint(n, 0, p.ec, p.eo) > 0) break; continue; }
    const len = $.data(n).length, s = n === p.sc ? p.so : 0;
    if (n === p.ec) { out.push([n, s, p.eo]); break; }
    if (cmpPoint(n, 0, p.ec, p.eo) > 0) break;
    out.push([n, s, len]);
    if (n === root) break;
  }
  return out;
};
const pointOk = (n, o) => { if ($.kind(n) === 10) fail('InvalidNodeTypeError', 'The node provided is of type DocumentType.'); if (o > nodeLen(n)) fail('IndexSizeError', `The offset ${o} is larger than the node's length (${nodeLen(n)}).`); };
// Copy a range's contents to a fragment, taking them out of the tree or not.
const takeContents = (range, take) => {
  const f = fragmentIn(docOf(range[R].sc));
  if (range.collapsed) return f;
  const p = range[R], { sc, so, ec, eo } = p;
  const cut = (n, s, e) => { const c = sliceOf(n, s, e); rawInsert(f, c, null); if (take) replaceData(n, s, e - s, ''); return c; };
  if (sc === ec && isData(sc)) { cut(sc, so, eo); return f; }
  const common = range.commonAncestorContainer;
  let first = null, last = null;
  if (!$.contains(sc, ec)) { first = sc; while ($.parent(first) !== common) first = $.parent(first); }
  if (!$.contains(ec, sc)) { last = ec; while ($.parent(last) !== common) last = $.parent(last); }
  const all = $.kids(common, false).filter(c => contained(p, c));
  if (all.some(c => $.kind(c) === 10)) hierarchy();
  let node = sc, off = so;
  if (first) { node = common; off = indexOf(first) + 1; }
  const part = (n, s1, o1, e1, o2) => { const c = cloneNode(n, false, docOf(n)); rawInsert(f, c, null); insertInto(c, takeContents(newRange(s1, o1, e1, o2), take), null, true); };
  if (first && isData(first)) cut(sc, so, nodeLen(sc));
  else if (first) part(first, sc, so, first, nodeLen(first));
  for (const c of all) if (take) insertInto(f, c, null, true); else rawInsert(f, cloneNode(c, true, docOf(c)), null);
  if (last && isData(last)) cut(ec, 0, eo);
  else if (last) part(last, last, 0, ec, eo);
  if (take) setBoundary(range, node, off, node, off);
  return f;
};
tag(Range, 'Range');
for (const [k, v] of [['START_TO_START', 0], ['START_TO_END', 1], ['END_TO_END', 2], ['END_TO_START', 3]]) for (const o of [Range, Range.prototype]) Object.defineProperty(o, k, { value: v, enumerable: true });
tag(class StaticRange extends AbstractRange {
  constructor(i) {
    need(1, arguments, "'StaticRange'");
    if (i === null || (typeof i !== 'object' && typeof i !== 'function')) throw new TypeError("Failed to construct 'StaticRange': parameter 1 is not of type 'StaticRangeInit'.");
    for (const k of ['endContainer', 'endOffset', 'startContainer', 'startOffset']) if (i[k] === undefined) throw new TypeError(`Failed to construct 'StaticRange': required member ${k} is undefined.`);
    for (const k of ['startContainer', 'endContainer']) { if (!$.isNode(i[k])) throw new TypeError(`Failed to construct 'StaticRange': member ${k} is not of type 'Node'.`); if ($.kind(i[k]) === 10 || $.kind(i[k]) === 2) fail('InvalidNodeTypeError', 'Neither startContainer nor endContainer can be a DocumentType or Attr node.'); }
    const r = Object.create(new.target.prototype);
    hide(r, R, { sc: i.startContainer, so: toULong(i.startOffset), ec: i.endContainer, eo: toULong(i.endOffset) });
    return r;
  }
}, 'StaticRange');

// ---------------------------------------------------------- selection
const SEL = Symbol('selection');
const selected = (s, r, back) => {
  const was = s[SEL].r;
  s[SEL].r = r;
  s[SEL].back = !!back;
  s[SEL].dir = r ? (back ? 'backward' : 'forward') : 'none';
  if (r && !ranges.includes(r[R])) ranges.push(r[R]);
  if (was === null && r === null) return;
  if (!K.selScheduled) { K.selScheduled = true; setTimeout(() => { K.selScheduled = false; fireSimple(G.document, 'selectionchange'); }, 0); }
};
const ours = n => $.root(n) === G.document || hostTop(n) === G.document;
class Selection {
  constructor() { illegal(); }
  get anchorNode() { const { r, back } = this[SEL]; return r ? (back ? r.endContainer : r.startContainer) : null; }
  get anchorOffset() { const { r, back } = this[SEL]; return r ? (back ? r.endOffset : r.startOffset) : 0; }
  get focusNode() { const { r, back } = this[SEL]; return r ? (back ? r.startContainer : r.endContainer) : null; }
  get focusOffset() { const { r, back } = this[SEL]; return r ? (back ? r.startOffset : r.endOffset) : 0; }
  get isCollapsed() { const { r } = this[SEL]; return !r || r.collapsed; }
  get rangeCount() { return this[SEL].r ? 1 : 0; }
  get type() { const { r } = this[SEL]; return r ? (r.collapsed ? 'Caret' : 'Range') : 'None'; }
  get direction() { const { r, dir } = this[SEL]; return r ? dir : 'none'; }
  getRangeAt(i) { need(1, arguments, "'getRangeAt' on 'Selection'"); if (toULong(i) !== 0 || !this[SEL].r) fail('IndexSizeError', `Failed to execute 'getRangeAt' on 'Selection': ${i} is not a valid index.`); return this[SEL].r; }
  addRange(r) { need(1, arguments, "'addRange' on 'Selection'"); if (!(r instanceof Range)) throw new TypeError("Failed to execute 'addRange' on 'Selection': parameter 1 is not of type 'Range'."); if (!this[SEL].r && ours(r.startContainer)) selected(this, r); }
  removeRange(r) { need(1, arguments, "'removeRange' on 'Selection'"); if (!(r instanceof Range)) throw new TypeError("Failed to execute 'removeRange' on 'Selection': parameter 1 is not of type 'Range'."); if (this[SEL].r !== r) fail('NotFoundError', 'The given range isn\'t in document.'); selected(this, null); }
  removeAllRanges() { selected(this, null); }
  empty() { selected(this, null); }
  getComposedRanges() { const { r } = this[SEL]; return r ? [new G.StaticRange(r)] : []; }
  collapse(n, o = 0) { need(1, arguments, "'collapse' on 'Selection'"); if (n === null) { selected(this, null); return; } rangeNode(n, 'collapse'); o = toULong(o); pointOk(n, o); if (ours(n)) selected(this, newRange(n, o, n, o)); }
  setPosition(n, o = 0) { this.collapse(n, o); }
  collapseToStart() { const { r } = this[SEL]; if (!r) fail('InvalidStateError', "Failed to execute 'collapseToStart' on 'Selection': there is no selection."); selected(this, newRange(r.startContainer, r.startOffset, r.startContainer, r.startOffset)); }
  collapseToEnd() { const { r } = this[SEL]; if (!r) fail('InvalidStateError', "Failed to execute 'collapseToEnd' on 'Selection': there is no selection."); selected(this, newRange(r.endContainer, r.endOffset, r.endContainer, r.endOffset)); }
  extend(n, o = 0) {
    need(1, arguments, "'extend' on 'Selection'");
    rangeNode(n, 'extend');
    if (!ours(n)) return;
    if (!this[SEL].r) fail('InvalidStateError', "Failed to execute 'extend' on 'Selection': This Selection object doesn't have any Ranges.");
    o = toULong(o);
    pointOk(n, o);
    const a = this.anchorNode, ao = this.anchorOffset;
    if ($.root(a) !== $.root(n)) { selected(this, newRange(n, o, n, o)); return; }
    const back = cmpPoint(n, o, a, ao) < 0;
    selected(this, back ? newRange(n, o, a, ao) : newRange(a, ao, n, o), back);
  }
  setBaseAndExtent(a, ao, b, bo) {
    need(4, arguments, "'setBaseAndExtent' on 'Selection'");
    rangeNode(a, 'setBaseAndExtent'); rangeNode(b, 'setBaseAndExtent');
    ao = toULong(ao); bo = toULong(bo);
    if (ao > nodeLen(a) || bo > nodeLen(b)) fail('IndexSizeError', "Failed to execute 'setBaseAndExtent' on 'Selection': the offset is larger than the node's length.");
    if (!ours(a) || !ours(b)) return;
    const back = cmpPoint(a, ao, b, bo) > 0 && $.root(a) === $.root(b);
    selected(this, back ? newRange(b, bo, a, ao) : newRange(a, ao, b, bo), back);
  }
  selectAllChildren(n) { need(1, arguments, "'selectAllChildren' on 'Selection'"); rangeNode(n, 'selectAllChildren'); if ($.kind(n) === 10) fail('InvalidNodeTypeError', 'The node provided is of type DocumentType.'); if (!ours(n)) return; const k = $.kids(n, false).length; selected(this, newRange(n, 0, n, isData(n) ? 0 : k)); }
  modify() {}
  deleteFromDocument() { const { r } = this[SEL]; if (r) r.deleteContents(); }
  containsNode(n, part = false) { need(1, arguments, "'containsNode' on 'Selection'"); rangeNode(n, 'containsNode'); const { r } = this[SEL]; if (!r || !ours(n)) return false; const q = $.parent(n); if (!q) return n === r.commonAncestorContainer && part; const i = indexOf(n), p = r[R]; const s = cmpPoint(p.sc, p.so, q, i), e = cmpPoint(p.ec, p.eo, q, i + 1); if (part) return cmpPoint(q, i, p.ec, p.eo) < 0 && cmpPoint(q, i + 1, p.sc, p.so) > 0; return s <= 0 && e >= 0; }
  toString() { const a = $.focus(), { r } = this[SEL]; if (a && a.value !== undefined && a[SELR] && (!r || r.collapsed)) return a.value.slice(a[SELR].start, a[SELR].end); return r ? r.toString() : ''; }
}
tag(Selection, 'Selection');
const theSelection = Object.create(Selection.prototype);
hide(theSelection, SEL, { r: null, back: false, dir: 'none' });
