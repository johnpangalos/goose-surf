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
el('HTMLTableElement', 'table', '', {
  get rows() { return collection($.query(this, 'tr', true)); },
  get tBodies() { return collection($.kids(this, true).filter(c => $.name(c) === 'tbody')); },
  get tHead() { return $.kids(this, true).find(c => $.name(c) === 'thead') || null; }, get tFoot() { return $.kids(this, true).find(c => $.name(c) === 'tfoot') || null; }, get caption() { return $.kids(this, true).find(c => $.name(c) === 'caption') || null; },
  insertRow(i = -1) { let b = this.tBodies[this.tBodies.length - 1]; if (!b) b = this.appendChild($.create(1, 'tbody')); return b.insertRow(i); },
  deleteRow(i) { const r = this.rows; removeNode(r[i < 0 ? r.length + i : i]); },
});
el('HTMLTableSectionElement', 'tbody thead tfoot', '', { get rows() { return collection($.kids(this, true).filter(c => $.name(c) === 'tr')); }, insertRow(i = -1) { const r = $.create(1, 'tr'); insertNode(this, r, i < 0 ? null : this.rows[i] || null); return r; }, deleteRow(i) { const r = this.rows; removeNode(r[i < 0 ? r.length + i : i]); } });
el('HTMLTableRowElement', 'tr', '', { get cells() { return collection($.kids(this, true)); }, get rowIndex() { const t = this.closest('table'); return t ? t.rows.indexOf(this) : -1; }, insertCell(i = -1) { const c = $.create(1, 'td'); insertNode(this, c, i < 0 ? null : this.cells[i] || null); return c; }, deleteCell(i) { const c = this.cells; removeNode(c[i < 0 ? c.length + i : i]); } });
el('HTMLTableCellElement', 'td th', 'headers scope', { get colSpan() { return parseInt($.attr(this, 'colspan')) || 1; }, set colSpan(v) { this.setAttribute('colspan', v); }, get rowSpan() { return parseInt($.attr(this, 'rowspan')) || 1; }, set rowSpan(v) { this.setAttribute('rowspan', v); }, get cellIndex() { return $.kids($.parent(this), true).indexOf(this); } });
el('HTMLTableCaptionElement', 'caption');
el('HTMLTableColElement', 'col colgroup', 'span:n');
el('HTMLTemplateElement', 'template', '', { get content() { return $.content(this); } });
el('HTMLSlotElement', 'slot', 'name', {
  assignedNodes(o) { const sr = $.root(this); const host = sr && $.kind(sr) === 11 ? $.hostOf(sr) : null; if (!host) return []; const name = $.attr(this, 'name') || ''; const l = $.kids(host, false).filter(n => $.kind(n) === 1 ? ($.attr(n, 'slot') || '') === name : $.kind(n) === 3 && name === ''); return l.length || !(o && o.flatten) ? l : $.kids(this, false); },
  assignedElements(o) { return this.assignedNodes(o).filter(n => $.kind(n) === 1); }, assign() {},
});
el('HTMLDetailsElement', 'details', 'open:b name');
el('HTMLDialogElement', 'dialog', 'open:b', { returnValue: '', show() { this.open = true; }, showModal() { this.open = true; }, close(v) { if (!this.open) return; this.open = false; if (v !== undefined) this.returnValue = v; queueMicrotask(() => fireSimple(this, 'close')); } });
el('HTMLIFrameElement', 'iframe frame', 'src:u srcdoc name width height allow loading', { get contentDocument() { return null; }, get contentWindow() { return K.frameWindow(this); }, get sandbox() { return new DOMTokenList(this, 'sandbox'); } });
el('HTMLStyleElement', 'style', 'media type', { get sheet() { return sheetOf(this); }, get disabled() { return false; }, set disabled(v) {} });
el('HTMLLinkElement', 'link', 'href:u rel type media as crossOrigin:s:crossorigin integrity hreflang', { get relList() { return new DOMTokenList(this, 'rel'); }, get sheet() { return sheetOf(this); }, get disabled() { return this.hasAttribute('disabled'); }, set disabled(v) { this.toggleAttribute('disabled', !!v); } });
el('HTMLScriptElement', 'script', 'src:u type defer:b charset crossOrigin:s:crossorigin integrity noModule:b', { get text() { return $.text(this); }, set text(v) { this.textContent = v; }, get async() { return $.attr(this, 'async') !== null || !!this[FORCE_ASYNC]; }, set async(v) { hide(this, FORCE_ASYNC, false); this.toggleAttribute('async', !!v); } });
const FORCE_ASYNC = Symbol('force async');
const imageInfo = Symbol('image');
el('HTMLImageElement', 'img', 'alt src:u srcset sizes useMap:s:usemap crossOrigin:s:crossorigin loading decoding', {
  get complete() { const i = this[imageInfo]; return !i || i.done; }, get naturalWidth() { const i = this[imageInfo]; return i && i.ok ? i.w : 0; }, get naturalHeight() { const i = this[imageInfo]; return i && i.ok ? i.h : 0; },
  get width() { return $.connected(this) ? this.offsetWidth : parseInt($.attr(this, 'width')) || 0; }, set width(v) { this.setAttribute('width', v); }, get height() { return $.connected(this) ? this.offsetHeight : parseInt($.attr(this, 'height')) || 0; }, set height(v) { this.setAttribute('height', v); },
  get currentSrc() { return this.src; }, decode() { return Promise.resolve(); },
});
const anchorURL = { get() { try { return new URL($.attr(this, 'href') || '', K.baseURL()); } catch { return null; } } };
const A = el('HTMLAnchorElement', 'a', 'href:u target download rel hreflang type ping', { get text() { return $.text(this); }, set text(v) { this.textContent = v; }, toString() { return this.href; }, get relList() { return new DOMTokenList(this, 'rel'); } });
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
el('HTMLSelectElement', 'select', 'multiple:b required:b autocomplete', {
  get type() { return this.multiple ? 'select-multiple' : 'select-one'; },
  get options() { const a = collection($.query(this, 'option', true)); const s = this; hide(a, 'add', o => s.add(o)); hide(a, 'remove', i => s.remove(i)); Object.defineProperty(a, 'selectedIndex', { get: () => s.selectedIndex, set: v => { s.selectedIndex = v; }, configurable: true }); return a; },
  get length() { return $.query(this, 'option', true).length; }, set length(n) { const o = $.query(this, 'option', true); for (let i = o.length - 1; i >= n; i--) removeNode(o[i]); },
  get selectedOptions() { return collection(selectedOptions(this)); },
  get selectedIndex() { const s = selectedOptions(this)[0]; return s ? $.query(this, 'option', true).indexOf(s) : -1; },
  set selectedIndex(i) { $.query(this, 'option', true).forEach((o, k) => { const st = $.state(o) | 8; $.setState(o, k === +i ? st | 4 : st & ~4); }); hide(this, CLEARED, +i < 0); },
  get value() { const s = selectedOptions(this)[0]; return s ? s.value : ''; },
  set value(v) { const o = $.query(this, 'option', true); this.selectedIndex = o.findIndex(x => x.value === str(v)); },
  get size() { return parseInt($.attr(this, 'size')) || 0; }, set size(v) { this.setAttribute('size', v); },
  add(o, before) { insertNode(this, o, before && $.isNode(before) ? before : null); }, remove(i) { if (i === undefined) removeNode(this); else { const o = $.query(this, 'option', true)[i]; if (o) removeNode(o); } }, item(i) { return this.options[i] || null; }, showPicker() {},
});
el('HTMLFieldSetElement', 'fieldset', '', { get elements() { return collection($.query(this, 'button,fieldset,input,output,select,textarea', true)); }, get type() { return 'fieldset'; } });
el('HTMLLegendElement', 'legend', '', { get form() { return formOf(this); } });
el('HTMLOutputElement', 'output', '', { get type() { return 'output'; }, get value() { return $.text(this); }, set value(v) { this.textContent = v; } });
el('HTMLLabelElement', 'label', 'htmlFor:s:for', { get control() { const f = $.attr(this, 'for'); if (f !== null) { const c = f ? $.query($.root(this), '#' + CSS.escape(f), false) : null; return c && LABELABLE.includes($.name(c)) ? c : null; } return $.query(this, 'button,input:not([type=hidden i]),meter,output,progress,select,textarea', false); }, get form() { const c = this.control; return c ? c.form : null; } });
el('HTMLMeterElement', 'meter', '', { get value() { return parseFloat($.attr(this, 'value')) || 0; }, get max() { return parseFloat($.attr(this, 'max')) || 1; }, get min() { return parseFloat($.attr(this, 'min')) || 0; } });
el('HTMLProgressElement', 'progress', '', { get value() { return parseFloat($.attr(this, 'value')) || 0; }, set value(v) { this.setAttribute('value', v); }, get max() { return parseFloat($.attr(this, 'max')) || 1; }, set max(v) { this.setAttribute('max', v); }, get position() { return $.attr(this, 'value') === null ? -1 : this.value / this.max; } });
el('HTMLDataListElement', 'datalist', '', { get options() { return collection($.query(this, 'option', true)); } });
for (const c of ['HTMLInputElement', 'HTMLTextAreaElement', 'HTMLSelectElement', 'HTMLButtonElement', 'HTMLFieldSetElement', 'HTMLOutputElement']) for (const [k, d] of Object.entries(Object.getOwnPropertyDescriptors(Control))) if (!Object.hasOwn(G[c].prototype, k)) Object.defineProperty(G[c].prototype, k, d);
for (const c of ['HTMLInputElement', 'HTMLTextAreaElement']) mixin(G[c], TextEditing);

el('HTMLFormElement', 'form', 'name target enctype acceptCharset:s:accept-charset noValidate:b autocomplete', {
  get elements() {
    const root = $.root(this), out = [];
    for (const c of $.query(root, 'button,fieldset,input,object,output,select,textarea', true)) if (formOf(c) === this && c.type !== 'image') out.push(c);
    const a = collection(out);
    for (const c of out) for (const key of [$.attr(c, 'id'), $.attr(c, 'name')]) if (key && !(key in a)) hide(a, key, c);
    return a;
  },
  get length() { return this.elements.length; },
  get action() { const v = $.attr(this, 'action'); try { return v ? new URL(v, K.baseURL()).href : G.location.href; } catch { return v || ''; } }, set action(v) { this.setAttribute('action', v); },
  get method() { const m = lc($.attr(this, 'method') || 'get'); return m === 'post' || m === 'dialog' ? m : 'get'; }, set method(v) { this.setAttribute('method', v); },
  submit() { K.submitForm(this, null); },
  requestSubmit(b) { K.requestSubmit(this, b || null); },
  reset() {
    if (!fireSimple(this, 'reset', true, true)) return;
    for (const c of this.elements) {
      const n = $.name(c);
      if (n === 'input') { $.setValue(c, null); $.setState(c, $.attr(c, 'checked') !== null ? 1 : 0); }
      else if (n === 'textarea') $.setValue(c, null);
      else if (n === 'select') for (const o of $.query(c, 'option', true)) $.setState(o, $.attr(o, 'selected') !== null ? 4 : 0);
    }
  },
  checkValidity() { let ok = true; for (const c of this.elements) if (c.checkValidity && !c.checkValidity()) ok = false; return ok; },
  reportValidity() { return this.checkValidity(); },
  [Symbol.iterator]() { return this.elements[Symbol.iterator](); },
});

// ------------------------------------------------------------- document
const rewrite = (d, h) => { for (const c of $.kids(d, false)) removeNode(c); $.parse(d, null, h); if (K.opened !== undefined) for (const n of $.query(d, 'script', true)) K.script(n); };
class Document extends Node {
  constructor() { return Object.setPrototypeOf($.create(9), new.target.prototype); }
  get documentElement() { return $.kids(this, true)[0] || null; }
  get head() { const h = this.documentElement; return (h && $.kids(h, true).find(c => $.name(c) === 'head')) || null; }
  get body() { const h = this.documentElement; return (h && $.kids(h, true).find(c => $.name(c) === 'body' || $.name(c) === 'frameset')) || null; }
  set body(v) { const b = this.body; if (b) this.documentElement.replaceChild(v, b); else this.documentElement.appendChild(v); }
  get title() { const t = $.query(this, 'title', false); return t ? $.text(t).replace(/[ \t\n\f\r]+/g, ' ').trim() : ''; }
  set title(v) { let t = $.query(this, 'title', false); if (!t) { t = $.create(1, 'title'); if (this.head) insertNode(this.head, t, null); } t.textContent = v; }
  get doctype() { const c = $.first(this); return c && $.kind(c) === 10 ? c : null; }
  get readyState() { return this === G.document ? K.readyState : 'complete'; }
  get URL() { return this === G.document ? K.url : 'about:blank'; } get documentURI() { return this.URL; }
  get location() { return this === G.document ? G.location : null; } set location(v) { G.location.href = v; }
  get referrer() { return K.referrer || ''; } get domain() { return G.location.hostname; } get cookie() { return K.cookieGet(); } set cookie(v) { K.cookieSet(str(v)); }
  get compatMode() { return this.doctype ? 'CSS1Compat' : 'BackCompat'; } get characterSet() { return 'UTF-8'; } get charset() { return 'UTF-8'; } get inputEncoding() { return 'UTF-8'; } get contentType() { return 'text/html'; }
  get defaultView() { return this === G.document ? G : null; } get hidden() { return false; } get visibilityState() { return 'visible'; } get lastModified() { return ''; } get fullscreenElement() { return null; } get pointerLockElement() { return null; }
  get activeElement() { let a = $.focus(); while (a && $.kind($.root(a)) === 11) a = $.hostOf($.root(a)); return a || this.body || this.documentElement; }
  get scrollingElement() { return this.doctype ? this.documentElement : this.body; }
  get implementation() { return { createHTMLDocument(t) { const d = new Document(); Object.setPrototypeOf(d, HTMLDocument.prototype); $.parse(d, null, `<!doctype html><html><head>${t === undefined ? '' : '<title></title>'}</head><body></body></html>`); if (t !== undefined) d.title = t; return d; }, createDocument() { return new Document(); }, createDocumentType() { return null; }, hasFeature() { return true; } }; }
  get forms() { return collection($.query(this, 'form', true)); } get images() { return collection($.query(this, 'img', true)); } get links() { return collection($.query(this, 'a[href],area[href]', true)); } get scripts() { return collection($.query(this, 'script', true)); } get all() { return collection($.query(this, '*', true)); } get anchors() { return collection($.query(this, 'a[name]', true)); }
  get currentScript() { return K.currentScript || null; }
  get fonts() { return K.fonts || (K.fonts = Object.assign(new EventTarget(), { ready: Promise.resolve(), status: 'loaded', size: 0, add() {}, delete() {}, check() { return true; }, load() { return Promise.resolve([]); }, forEach() {}, [Symbol.iterator]() { return [][Symbol.iterator](); } })); }
  hasFocus() { return true; }
  createElement(n, o) {
    n = lc(n);
    if (!/^[a-z_][^\s\/>]*$/i.test(n)) fail('InvalidCharacterError', `Failed to execute 'createElement' on 'Document': The tag name provided ('${n}') is not a valid name.`);
    if (customs.size) { const d = customs.get((o && o.is) || n); if (d) return new d.ctor(); }
    return $.create(1, n);
  }
  createElementNS(ns, n) { n = str(n); const k = NS.indexOf(ns); const local = n.includes(':') ? n.split(':')[1] : n; return k > 0 ? $.create(1, local, k < 0 ? 3 : k) : k < 0 ? $.create(1, local, 3) : this.createElement(local); }
  createTextNode(d) { const t = $.create(3); $.setData(t, str(d)); return t; }
  createComment(d) { const t = $.create(8); $.setData(t, str(d)); return t; }
  createDocumentFragment() { return $.create(11); }
  createAttribute(n) { return new Attr(null, lc(n)); }
  createEvent(t) { const C = { mouseevent: MouseEvent, mouseevents: MouseEvent, uievent: UIEvent, customevent: CustomEvent, keyboardevent: KeyboardEvent, focusevent: FocusEvent }[lc(t)] || Event; return new C(''); }
  createRange() { return new Range(); }
  createTreeWalker(root, show, filter) { return new TreeWalker(root, show, filter); }
  createNodeIterator(root, show, filter) { return new NodeIterator(root, show, filter); }
  createExpression() { return { evaluate() { return { snapshotLength: 0, snapshotItem() { return null; }, iterateNext() { return null; }, singleNodeValue: null }; } }; }
  evaluate(expr, ctx) { return K.xpath(str(expr), ctx || this); }
  getElementById(id) { id = str(id); if (!id) return null; return $.query(this, '#' + CSS.escape(id), false); }
  getElementsByTagName(n) { return Element.prototype.getElementsByTagName.call(this, n); }
  getElementsByTagNameNS(ns, n) { return this.getElementsByTagName(n); }
  getElementsByClassName(n) { return Element.prototype.getElementsByClassName.call(this, n); }
  getElementsByName(n) { return nodeList($.query(this, `[name="${CSS.escape(str(n))}"]`, true)); }
  importNode(n, deep) { return n.cloneNode(deep); }
  adoptNode(n) { if ($.parent(n)) removeNode(n); return n; }
  write(...a) { const h = a.join(''); if (K.readyState === 'loading' && K.currentScript && $.connected(K.currentScript)) insertNode($.parent(K.currentScript), fragmentFrom($.parent(K.currentScript), h), $.next(K.currentScript)); else { this.open(); this.write(h); } }
  writeln(...a) { this.write(...a, '\n'); }
  open() { for (const c of $.kids(this, false)) removeNode(c); $.focus(null); K.opened = ''; const add = h => { K.opened += h; if (!this._soon) { hide(this, '_soon', true); setTimeout(() => { hide(this, '_soon', false); if (K.opened !== undefined) rewrite(this, K.opened); }, 0); } }; hide(this, 'write', (...a) => add(a.join(''))); hide(this, 'writeln', (...a) => add(a.join('') + '\n')); return this; }
  close() { if (K.opened === undefined) return; delete this.write; delete this.writeln; const h = K.opened; K.opened = undefined; rewrite(this, h); K.ranWrite(this); }
  execCommand(c, ui, v) { return K.execCommand(lc(c), v); } queryCommandSupported() { return true; } queryCommandEnabled() { return true; } exitFullscreen() { return Promise.resolve(); } startViewTransition(cb) { const p = Promise.resolve().then(cb); return { finished: p, ready: p, updateCallbackDone: p, skipTransition() {} }; }
  designMode = 'off';
}
mixin(Document, ParentNode);
mixin(Document, DocumentOrShadow);
tag(Document, 'Document');
class HTMLDocument extends Document {}
tag(HTMLDocument, 'HTMLDocument');
tag(class XMLDocument extends Document {}, 'XMLDocument');
onHandlers(Document.prototype, [...ON, 'readystatechange', 'visibilitychange', 'selectionchange', 'DOMContentLoaded']);
$.proto(-19, HTMLDocument.prototype);

// ---------------------------------------------------------- traversal
class NodeFilter {}
tag(NodeFilter, 'NodeFilter');
Object.assign(NodeFilter, { FILTER_ACCEPT: 1, FILTER_REJECT: 2, FILTER_SKIP: 3, SHOW_ALL: 0xffffffff, SHOW_ELEMENT: 1, SHOW_TEXT: 4, SHOW_COMMENT: 128, SHOW_DOCUMENT: 256, SHOW_DOCUMENT_FRAGMENT: 1024 });
const testNode = (w, n) => { if (!((w.whatToShow >>> ($.kind(n) - 1)) & 1)) return 3; const f = w.filter; if (!f) return 1; return +(typeof f === 'function' ? f(n) : f.acceptNode(n)); };
class TreeWalker {
  constructor(root, show = 0xffffffff, filter = null) { this.root = root; this.whatToShow = show >>> 0; this.filter = filter; this.currentNode = root; }
  _child(first) { let n = first ? $.first(this.currentNode) : $.last(this.currentNode); while (n) { const r = testNode(this, n); if (r === 1) { this.currentNode = n; return n; } if (r === 3) { const c = first ? $.first(n) : $.last(n); if (c) { n = c; continue; } } while (n) { const s = first ? $.next(n) : $.prev(n); if (s) { n = s; break; } const p = $.parent(n); if (!p || p === this.root || p === this.currentNode) return null; n = p; } } return null; }
  firstChild() { return this._child(true); } lastChild() { return this._child(false); }
  _sib(next) { let n = this.currentNode; if (n === this.root) return null; for (;;) { let s = next ? $.next(n) : $.prev(n); while (s) { n = s; const r = testNode(this, n); if (r === 1) { this.currentNode = n; return n; } s = next ? $.first(n) : $.last(n); if (r === 2 || !s) s = next ? $.next(n) : $.prev(n); } n = $.parent(n); if (!n || n === this.root || testNode(this, n) === 1) return null; } }
  nextSibling() { return this._sib(true); } previousSibling() { return this._sib(false); }
  parentNode() { let n = this.currentNode; while (n && n !== this.root) { n = $.parent(n); if (n && testNode(this, n) === 1) { this.currentNode = n; return n; } } return null; }
  nextNode() { let n = this.currentNode, r = 1; for (;;) { while (r !== 2 && $.first(n)) { n = $.first(n); r = testNode(this, n); if (r === 1) { this.currentNode = n; return n; } } let t = n, s = null; while (t) { if (t === this.root) return null; s = $.next(t); if (s) { n = s; break; } t = $.parent(t); } if (!s) return null; r = testNode(this, n); if (r === 1) { this.currentNode = n; return n; } } }
  previousNode() { let n = this.currentNode; while (n !== this.root) { let s = $.prev(n); while (s) { n = s; let r = testNode(this, n); while (r !== 2 && $.last(n)) { n = $.last(n); r = testNode(this, n); } if (r === 1) { this.currentNode = n; return n; } s = $.prev(n); } const p = $.parent(n); if (n === this.root || !p) return null; n = p; if (testNode(this, n) === 1) { this.currentNode = n; return n; } } return null; }
}
tag(TreeWalker, 'TreeWalker');
class NodeIterator {
  constructor(root, show = 0xffffffff, filter = null) { this.root = root; this.whatToShow = show >>> 0; this.filter = filter; this.referenceNode = root; this.pointerBeforeReferenceNode = true; }
  nextNode() { let n = this.referenceNode, before = this.pointerBeforeReferenceNode; for (;;) { if (!before) { let x = $.first(n); if (!x) { let t = n; while (t && t !== this.root && !$.next(t)) t = $.parent(t); x = t && t !== this.root ? $.next(t) : null; } if (!x) return null; n = x; } before = false; if (testNode(this, n) === 1) { this.referenceNode = n; this.pointerBeforeReferenceNode = false; return n; } } }
  previousNode() { let n = this.referenceNode, before = this.pointerBeforeReferenceNode; for (;;) { if (before) { if (n === this.root) return null; let x = $.prev(n); if (x) { while ($.last(x)) x = $.last(x); } else x = $.parent(n); if (!x) return null; n = x; } before = true; if (testNode(this, n) === 1) { this.referenceNode = n; this.pointerBeforeReferenceNode = true; return n; } } }
  detach() {}
}
tag(NodeIterator, 'NodeIterator');
const nodeLen = n => { const d = $.data(n); return d !== null ? d.length : $.kids(n, false).length; };
const indexOf = n => { let i = 0, p = $.prev(n); while (p) { i++; p = $.prev(p); } return i; };
// Compare boundary points: -1, 0 or 1.
const cmpPoint = (a, ao, b, bo) => { if (a === b) return ao < bo ? -1 : ao > bo ? 1 : 0; const o = $.order(a, b); if (o === -1 && $.contains(a, b)) { let c = b; while ($.parent(c) !== a) c = $.parent(c); return indexOf(c) < ao ? 1 : -1; } if (o === 1 && $.contains(b, a)) { let c = a; while ($.parent(c) !== b) c = $.parent(c); return indexOf(c) < bo ? -1 : 1; } return o; };
class AbstractRange {}
tag(AbstractRange, 'AbstractRange');
class Range extends AbstractRange {
  constructor() { super(); this.startContainer = this.endContainer = G.document; this.startOffset = this.endOffset = 0; }
  get collapsed() { return this.startContainer === this.endContainer && this.startOffset === this.endOffset; }
  get commonAncestorContainer() { let n = this.startContainer; while (n && !$.contains(n, this.endContainer)) n = $.parent(n); return n; }
  setStart(n, o) { this.startContainer = n; this.startOffset = o; if (cmpPoint(n, o, this.endContainer, this.endOffset) !== -1 && cmpPoint(n, o, this.endContainer, this.endOffset) !== 0) { this.endContainer = n; this.endOffset = o; } }
  setEnd(n, o) { this.endContainer = n; this.endOffset = o; const c = cmpPoint(this.startContainer, this.startOffset, n, o); if (c === 1 || c === 2) { this.startContainer = n; this.startOffset = o; } }
  setStartBefore(n) { this.setStart($.parent(n), indexOf(n)); } setStartAfter(n) { this.setStart($.parent(n), indexOf(n) + 1); } setEndBefore(n) { this.setEnd($.parent(n), indexOf(n)); } setEndAfter(n) { this.setEnd($.parent(n), indexOf(n) + 1); }
  collapse(start) { if (start) { this.endContainer = this.startContainer; this.endOffset = this.startOffset; } else { this.startContainer = this.endContainer; this.startOffset = this.endOffset; } }
  selectNode(n) { const i = indexOf(n); this.startContainer = this.endContainer = $.parent(n); this.startOffset = i; this.endOffset = i + 1; }
  selectNodeContents(n) { this.startContainer = this.endContainer = n; this.startOffset = 0; this.endOffset = nodeLen(n); }
  cloneRange() { const r = new Range(); r.startContainer = this.startContainer; r.startOffset = this.startOffset; r.endContainer = this.endContainer; r.endOffset = this.endOffset; return r; }
  _texts() { const out = [], root = this.commonAncestorContainer; const w = new TreeWalker(root, 4); let n = $.kind(root) === 3 ? root : w.nextNode(); while (n) { const len = $.data(n).length; let s = 0, e = len; if (n === this.startContainer) s = this.startOffset; else if (cmpPoint(n, len, this.startContainer, this.startOffset) < 0) { n = w.nextNode(); continue; } if (n === this.endContainer) e = this.endOffset; else if (cmpPoint(n, 0, this.endContainer, this.endOffset) > 0) break; out.push([n, s, e]); if (n === root) break; n = w.nextNode(); } return out; }
  toString() { return this._texts().map(([n, s, e]) => $.data(n).slice(s, e)).join(''); }
  compareBoundaryPoints(how, r) { const p = [[this.startContainer, this.startOffset, r.startContainer, r.startOffset], [this.endContainer, this.endOffset, r.startContainer, r.startOffset], [this.endContainer, this.endOffset, r.endContainer, r.endOffset], [this.startContainer, this.startOffset, r.endContainer, r.endOffset]][how]; return cmpPoint(p[0], p[1], p[2], p[3]); }
  comparePoint(n, o) { return cmpPoint(n, o, this.startContainer, this.startOffset) < 0 ? -1 : cmpPoint(n, o, this.endContainer, this.endOffset) > 0 ? 1 : 0; }
  isPointInRange(n, o) { return this.comparePoint(n, o) === 0; }
  intersectsNode(n) { const p = $.parent(n); if (!p) return true; const i = indexOf(n); return cmpPoint(p, i, this.endContainer, this.endOffset) < 0 && cmpPoint(p, i + 1, this.startContainer, this.startOffset) > 0; }
  deleteContents() {
    if (this.collapsed) return;
    const { startContainer: sc, startOffset: so, endContainer: ec, endOffset: eo } = this;
    if (sc === ec && $.data(sc) !== null) { sc.deleteData(so, eo - so); this.collapse(true); return; }
    const gone = [], root = this.commonAncestorContainer;
    let n = $.first(root);
    const visit = x => { for (; x; x = $.next(x)) { const p = $.parent(x), i = indexOf(x); if (cmpPoint(p, i, sc, so) >= 0 && cmpPoint(p, i + 1, ec, eo) <= 0) gone.push(x); else visit($.first(x)); } };
    visit(n);
    if ($.data(sc) !== null) sc.data = $.data(sc).slice(0, so);
    if ($.data(ec) !== null) ec.data = $.data(ec).slice(eo);
    for (const x of gone) if (x !== sc && x !== ec) removeNode(x);
    this.endContainer = sc; this.endOffset = so; this.collapse(true);
  }
  cloneContents() { const f = $.create(11); if (this.collapsed) return f; const { startContainer: sc, endContainer: ec } = this; if (sc === ec && $.data(sc) !== null) { rawInsert(f, G.document.createTextNode($.data(sc).slice(this.startOffset, this.endOffset)), null); return f; } const copy = (src, dst) => { for (let x = $.first(src); x; x = $.next(x)) { if (!this.intersectsNode(x)) continue; const d = $.data(x); if (d !== null) { const t = $.clone(x, false); $.setData(t, d.slice(x === sc ? this.startOffset : 0, x === ec ? this.endOffset : d.length)); rawInsert(dst, t, null); } else { const c = $.clone(x, false); rawInsert(dst, c, null); copy(x, c); } } }; copy(this.commonAncestorContainer, f); return f; }
  extractContents() { const f = this.cloneContents(); this.deleteContents(); return f; }
  insertNode(n) { const c = this.startContainer; if ($.kind(c) === 3) { const t = c.splitText(this.startOffset); insertNode($.parent(t), n, t); } else insertNode(c, n, $.kids(c, false)[this.startOffset] || null); }
  surroundContents(n) { const f = this.extractContents(); n.appendChild(f); this.insertNode(n); this.selectNode(n); }
  createContextualFragment(h) { let c = this.startContainer; if ($.kind(c) !== 1) c = $.parent(c); return fragmentFrom(c, str(h)); }
  getClientRects() { const out = []; for (const [n, s, e] of this._texts()) for (const r of $.rangeRect(n, s, e)) out.push(new DOMRect(r[0], r[1], r[2], r[3])); return Object.setPrototypeOf(out, DOMRectList.prototype); }
  getBoundingClientRect() { const l = this.getClientRects(); if (!l.length) { const c = this.startContainer; return $.kind(c) === 1 && !this.collapsed ? c.getBoundingClientRect() : new DOMRect(); } let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const r of l) { x0 = Math.min(x0, r.left); y0 = Math.min(y0, r.top); x1 = Math.max(x1, r.right); y1 = Math.max(y1, r.bottom); } return new DOMRect(x0, y0, x1 - x0, y1 - y0); }
  detach() {}
}
tag(Range, 'Range');
Object.assign(Range, { START_TO_START: 0, START_TO_END: 1, END_TO_END: 2, END_TO_START: 3 });
tag(class StaticRange extends AbstractRange { constructor(i) { super(); Object.assign(this, i); } }, 'StaticRange');
class Selection {
  constructor() { hide(this, '_r', null); hide(this, '_back', false); }
  get rangeCount() { return this._r ? 1 : 0; }
  get anchorNode() { const r = this._r; return r ? (this._back ? r.endContainer : r.startContainer) : null; } get anchorOffset() { const r = this._r; return r ? (this._back ? r.endOffset : r.startOffset) : 0; }
  get focusNode() { const r = this._r; return r ? (this._back ? r.startContainer : r.endContainer) : null; } get focusOffset() { const r = this._r; return r ? (this._back ? r.startOffset : r.endOffset) : 0; }
  get isCollapsed() { return !this._r || this._r.collapsed; } get type() { return this._r ? (this._r.collapsed ? 'Caret' : 'Range') : 'None'; }
  getRangeAt() { if (!this._r) fail('IndexSizeError', "Failed to execute 'getRangeAt' on 'Selection': 0 is not a valid index."); return this._r; }
  _set(r, back) { this._r = r; this._back = !!back; if (!K.selScheduled) { K.selScheduled = true; queueMicrotask(() => { K.selScheduled = false; fireSimple(G.document, 'selectionchange'); }); } }
  addRange(r) { if (!this._r) this._set(r); } removeRange(r) { if (this._r === r) this._set(null); } removeAllRanges() { this._set(null); } empty() { this._set(null); }
  collapse(n, o = 0) { if (!n) { this._set(null); return; } const r = new Range(); r.setStart(n, o); r.setEnd(n, o); this._set(r); } setPosition(n, o) { this.collapse(n, o); }
  collapseToStart() { if (this._r) { const r = this._r.cloneRange(); r.collapse(true); this._set(r); } } collapseToEnd() { if (this._r) { const r = this._r.cloneRange(); r.collapse(false); this._set(r); } }
  extend(n, o = 0) { this.setBaseAndExtent(this.anchorNode, this.anchorOffset, n, o); }
  setBaseAndExtent(a, ao, b, bo) { const r = new Range(); const back = cmpPoint(a, ao, b, bo) > 0; r.startContainer = back ? b : a; r.startOffset = back ? bo : ao; r.endContainer = back ? a : b; r.endOffset = back ? ao : bo; this._set(r, back); }
  selectAllChildren(n) { const r = new Range(); r.selectNodeContents(n); this._set(r); }
  containsNode(n) { return !!this._r && this._r.intersectsNode(n); } deleteFromDocument() { if (this._r) this._r.deleteContents(); } modify() {}
  toString() { const a = $.focus(); if (a && a.value !== undefined && a[SELR] && (!this._r || this._r.collapsed)) return a.value.slice(a[SELR].start, a[SELR].end); return this._r ? this._r.toString() : ''; }
}
tag(Selection, 'Selection');
const theSelection = new Selection();
