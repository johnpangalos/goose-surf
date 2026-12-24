// -------------------------------------------------------------- controls
const resolveRefTarget = (el, pred) => {
  if (!el) return null;
  let cur = el;
  const seen = new Set();
  while (cur && !seen.has(cur)) {
    seen.add(cur);
    if (pred(cur)) return el;
    const s = K.shadows && $.kind(cur) === 1 ? $.shadow(cur, false) : null;
    const rt = s?.referenceTarget;
    if (!rt) break;
    cur = $.query(s, '#' + CSS.escape(rt), false);
  }
  return null;
};
const resolveRefFinal = el => {
  let cur = el;
  const seen = new Set();
  while (cur && !seen.has(cur)) {
    seen.add(cur);
    const s = K.shadows && $.kind(cur) === 1 ? $.shadow(cur, false) : null;
    const rt = s?.referenceTarget;
    if (!rt) break;
    cur = $.query(s, '#' + CSS.escape(rt), false);
  }
  return cur;
};
const isFormEl = f => $.name(f) === 'form' && $.ns(f) === 0;
const isDatalistEl = d => $.name(d) === 'datalist' && $.ns(d) === 0;
const formOf = n => {
  const id = $.connected(n) ? $.attr(n, 'form') : null;
  if (id !== null) { const f = id && $.query($.root(n), '#' + CSS.escape(id), false); return resolveRefTarget(f, isFormEl); }
  return $.parserForm(n) || $.closest(n, 'form');
};
const labelControl = l => {
  const f = $.attr(l, 'for'), root = $.root(l), any = 'button,input,meter,output,progress,select,textarea,*';
  if (f !== null) { const c = f ? $.query(root, '#' + CSS.escape(f), false) : null; return resolveRefTarget(c, labelable); }
  return $.query(l, any, true).find(labelable) || null;
};
const labelable = c => $.ns(c) === 0 && (LABELABLE.includes($.name(c)) ? $.name(c) !== 'input' || c.type !== 'hidden' : !!(customs.size && formAssociated(c)));
const formAssociated = c => !!(c[UP] || c[CE_UPGRADING])?.formAssociated;
const labelsOf = n => (labelable(n) ? cached(n, 'labels', () => liveList(NodeList.prototype, () => {
  if (!labelable(n)) return [];
  const root = $.root(n);
  const labels = $.query(root, 'label', true);
  if ($.kind(root) === 1 && $.ns(root) === 0 && $.name(root) === 'label') labels.unshift(root);
  const out = labels.filter(l => $.ns(l) === 0 && labelControl(l) === n);
  if (K.shadows) {
    let cur = n;
    while (cur) {
      const r = $.root(cur);
      if ($.kind(r) !== 11 || !$.hostOf(r)) break;
      const host = $.hostOf(r);
      const hid = $.attr(host, 'id');
      if (hid && resolveRefFinal(host) === n) {
        for (const l of $.query($.root(host), 'label', true)) {
          if ($.ns(l) === 0 && $.attr(l, 'for') === hid && !out.includes(l)) out.push(l);
        }
      }
      cur = host;
    }
  }
  return out;
})) : null);
const LABELABLE = ['button', 'input', 'meter', 'output', 'progress', 'select', 'textarea'];
const SELR = $.symbol('selection range'), FOCUSV = $.symbol('value at focus'), VALID = $.symbol('custom validity'), FILES = $.symbol('files'), DIRTY = $.symbol('dirty');
const TEXTY = ['text', 'search', 'url', 'tel', 'password'];
const DATED = ['date', 'month', 'week', 'time', 'datetime-local'];
const NUMERIC = [...DATED, 'number', 'range'];
const TYPED = [...TEXTY, 'email', 'number', 'date', 'time', 'datetime-local', 'month', 'week'];
const INPUT_TYPES = [...TYPED, 'hidden', 'color', 'range', 'checkbox', 'radio', 'file', 'submit', 'image', 'reset', 'button'];
// What `value` is of an input: its own value, the attribute, or files.
const valueMode = t => (TYPED.includes(t) || t === 'range' || t === 'color' ? 'value' : t === 'checkbox' || t === 'radio' ? 'on' : t === 'file' ? 'filename' : 'default');
const inputType = v => { const t = lc(v || ''); return INPUT_TYPES.includes(t) ? t : 'text'; };
// What an enumerated attribute is.
const enumAttr = (C, prop, attr, words, missing, invalid = missing) => Object.defineProperty(C.prototype, prop, { configurable: true, enumerable: true, get() { const v = $.attr(this, attr); if (v === null) return missing; const l = lc(v); return words.includes(l) ? l : invalid; }, set(v) { this.setAttribute(attr, v); } });
const leadingInt = s => { const m = s === null ? null : /^[\t\n\f\r ]*([-+]?\d+)/.exec(s); if (!m) return null; const n = +m[1]; return Math.abs(n) > 2147483647 ? null : n; };
// An attribute that is a count, or -1.
const countAttr = (C, prop, other) => Object.defineProperty(C.prototype, prop, {
  configurable: true, enumerable: true,
  get() { const n = leadingInt($.attr(this, prop.toLowerCase())); return n === null || n < 0 ? -1 : n + 0; },
  set(v) { v = toLong(v); const o = this[other]; if (v < 0) fail('IndexSizeError', `Failed to set the '${prop}' property on '${C.name}': The value provided (${v}) is negative.`); if (o >= 0 && (prop === 'maxLength' ? v < o : v > o)) fail('IndexSizeError', `Failed to set the '${prop}' property on '${C.name}': The ${prop} provided (${v}) is ${prop === 'maxLength' ? 'less than the minimum' : 'greater than the maximum'} bound (${o}).`); this.setAttribute(prop.toLowerCase(), v); },
});
const sizeAttr = (C, prop, base, strict) => Object.defineProperty(C.prototype, prop, {
  configurable: true, enumerable: true,
  get() { const n = leadingInt($.attr(this, prop)); return n === null || n <= 0 ? base : n; },
  set(v) { v = toULong(v); if (v === 0 && strict) fail('IndexSizeError', `Failed to set the '${prop}' property on '${C.name}': The value provided is 0, which is an invalid size.`); this.setAttribute(prop, v === 0 || v > 2147483647 ? base : v); },
});

// ------------------------------------------------------- dates and numbers
const FLOAT = /^-?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][-+]?\d+)?$/;
const floatOf = s => { if (s === null || s === undefined || !FLOAT.test(s)) return NaN; const x = +s; return Number.isFinite(x) ? x : NaN; };
const DAY = 86400000, LAST_DAY = 8.64e15;
const daysIn = (y, m) => new Date(Date.UTC(2000 + (y % 400), m, 0)).getUTCDate();
const utc = (y, m, d) => { const t = new Date(0); t.setUTCFullYear(y, m - 1, d); return t.getTime(); };
const readDay = s => { const m = /^(\d{4,})-(\d\d)-(\d\d)$/.exec(s); if (!m) return NaN; const [y, mo, d] = [+m[1], +m[2], +m[3]]; if (y < 1 || mo < 1 || mo > 12 || d < 1 || d > daysIn(y, mo)) return NaN; const t = utc(y, mo, d); return Math.abs(t) <= LAST_DAY ? t : NaN; };
const readClock = s => { const m = /^(\d\d):(\d\d)(?::(\d\d)(?:\.(\d{1,3}))?)?$/.exec(s); if (!m || +m[1] > 23 || +m[2] > 59 || +(m[3] || 0) > 59) return NaN; return ((+m[1] * 60 + +m[2]) * 60 + +(m[3] || 0)) * 1000 + +(m[4] || '').padEnd(3, '0'); };
// The Monday week 1 of a year starts on.
const weekOne = y => { const t = utc(y, 1, 4); return t - ((new Date(t).getUTCDay() + 6) % 7) * DAY; };
const READ = {
  date: readDay,
  month: s => { const m = /^(\d{4,})-(\d\d)$/.exec(s); return m && +m[1] >= 1 && +m[2] >= 1 && +m[2] <= 12 && !(utc(+m[1], +m[2], 1) > LAST_DAY) ? (+m[1] - 1970) * 12 + +m[2] - 1 : NaN; },
  week: s => { const m = /^(\d{4,})-W(\d\d)$/.exec(s); if (!m || +m[1] < 1 || +m[2] < 1) return NaN; const t = weekOne(+m[1]) + (+m[2] - 1) * 7 * DAY; return t < weekOne(+m[1] + 1) && t <= LAST_DAY ? t : NaN; },
  time: readClock,
  'datetime-local': s => { const i = s.search(/[T ]/); if (i < 0) return NaN; const d = readDay(s.slice(0, i)), c = readClock(s.slice(i + 1)); return d + c; },
  number: floatOf, range: floatOf,
};
const two = n => String(n).padStart(2, '0'), four = n => String(n).padStart(4, '0');
const dayText = t => { const d = new Date(t); return `${four(d.getUTCFullYear())}-${two(d.getUTCMonth() + 1)}-${two(d.getUTCDate())}`; };
const clockText = t => { const s = Math.floor(t / 1000) % 60, ms = t % 1000; return `${two(Math.floor(t / 3600000))}:${two(Math.floor(t / 60000) % 60)}${s || ms ? ':' + two(s) : ''}${ms ? '.' + String(ms).padStart(3, '0').replace(/0+$/, '') : ''}`; };
const inDay = t => ((t % DAY) + DAY) % DAY;
const WRITE = {
  date: t => (Math.abs(t) <= LAST_DAY && new Date(t).getUTCFullYear() >= 1 ? dayText(t) : ''),
  month: n => { n = Math.floor(n); const y = 1970 + Math.floor(n / 12); return y < 1 ? '' : `${four(y)}-${two(n - Math.floor(n / 12) * 12 + 1)}`; },
  week: t => { if (Math.abs(t) > LAST_DAY) return ''; const thu = t - ((new Date(t).getUTCDay() + 6) % 7) * DAY + 3 * DAY, y = new Date(thu).getUTCFullYear(); return y < 1 ? '' : `${four(y)}-W${two(Math.round((thu - 3 * DAY - weekOne(y)) / (7 * DAY)) + 1)}`; },
  time: t => clockText(inDay(Math.round(t))),
  'datetime-local': t => (Math.abs(t) <= LAST_DAY && new Date(t).getUTCFullYear() >= 1 ? dayText(t) + 'T' + clockText(inDay(t)) : ''),
  number: x => String(x), range: x => String(x),
};
const STEP = { date: [1, DAY], month: [1, 1], week: [1, 7 * DAY], time: [60, 1000], 'datetime-local': [60, 1000], number: [1, 1], range: [1, 1] };
const limitOf = (n, k, t = n.type) => { const v = $.attr(n, k); return v === null ? NaN : READ[t](v); };
const minOf = n => { const v = limitOf(n, 'min'); return Number.isNaN(v) && n.type === 'range' ? 0 : v; };
const maxOf = n => { const v = limitOf(n, 'max'); return Number.isNaN(v) && n.type === 'range' ? 100 : v; };
// How far apart a control's values are; null when they may be anything.
const stepOf = n => { const t = n.type, [base, scale] = STEP[t], a = $.attr(n, 'step'); if (a === null) return base * scale; if (lc(a) === 'any') return null; let x = floatOf(a); if (!(x > 0)) x = base; else if (t === 'date' || t === 'month' || t === 'week') x = Math.max(1, Math.round(x)); return x * scale; };
const stepBase = n => { const t = n.type, lo = limitOf(n, 'min'); if (!Number.isNaN(lo)) return lo; const a = $.attr(n, 'value'), v = a === null ? NaN : READ[t](a); if (!Number.isNaN(v)) return v; return t === 'week' ? -259200000 : 0; };
const decimals = x => { const m = /^-?\d*(?:\.(\d+))?(?:e([-+]?\d+))?$/.exec(String(x)); return m ? Math.max(0, (m[1] || '').length - +(m[2] || 0)) : 0; };
// The value k steps along from base.
const atStep = (base, step, k) => { const d = Math.min(20, Math.max(decimals(base), decimals(step))); return +(base + step * k).toFixed(d); };
const misaligned = (v, base, step) => { const q = (v - base) / step, r = Math.abs(q - Math.round(q)); return r > 1e-9 * Math.max(1, Math.abs(q)) && r > 1e-7; };
const sanitize = (n, v, t = n.type) => {
  v = v === null || v === undefined ? '' : str(v);
  switch (t) {
    case 'text': case 'search': case 'tel': case 'password': return v.replace(/[\r\n]/g, '');
    case 'url': return v.replace(/[\r\n]/g, '').replace(/^[\t\n\f\r ]+|[\t\n\f\r ]+$/g, '');
    case 'email': { const one = s => s.replace(/^[\t\n\f\r ]+|[\t\n\f\r ]+$/g, ''); return $.attr(n, 'multiple') !== null ? v.split(',').map(one).join(',') : one(v.replace(/[\r\n]/g, '')); }
    case 'number': return Number.isNaN(floatOf(v)) ? '' : v;
    case 'date': case 'month': case 'week': case 'time': return Number.isNaN(READ[t](v)) ? '' : v;
    case 'datetime-local': { const x = READ[t](v); return Number.isNaN(x) ? '' : WRITE[t](x); }
    case 'color': { const c = parseColor(v.trim()); if (!c) return '#000000'; return '#' + c.slice(0, 3).map(x => Math.max(0, Math.min(255, Math.round(x))).toString(16).padStart(2, '0')).join(''); }
    case 'range': {
      const lo = minOf(n), hi = maxOf(n), was = floatOf(v);
      let x = Number.isNaN(was) ? (hi < lo ? lo : lo + (hi - lo) / 2) : was;
      if (x > hi) x = hi;
      if (x < lo) x = lo;
      const step = stepOf(n);
      if (step !== null && hi >= lo) {
        const base = stepBase(n);
        if (misaligned(x, base, step)) {
          let k = Math.floor((x - base) / step + 0.5);
          if (atStep(base, step, k) > hi) k--;
          if (atStep(base, step, k) < lo) k++;
          const y = atStep(base, step, k);
          if (y >= lo && y <= hi) x = y;
        }
      }
      return x === was ? v : String(x);
    }
  }
  return v;
};
const noState = (what, t) => fail('InvalidStateError', `Failed to ${what}: This input element does not support ${t}.`);
const stepBy = (n, by, name) => {
  const t = n.type;
  if (!STEP[t]) fail('InvalidStateError', `Failed to execute '${name}' on 'HTMLInputElement': This form element is not steppable.`);
  const step = stepOf(n);
  if (step === null) fail('InvalidStateError', `Failed to execute '${name}' on 'HTMLInputElement': This form element does not have an allowed value step.`);
  const lo = minOf(n), hi = maxOf(n), base = stepBase(n);
  if (lo > hi) return;
  // is there any value to step to?
  const first = Number.isNaN(lo) ? NaN : atStep(base, step, Math.ceil((lo - base) / step - 1e-9)), last = Number.isNaN(hi) ? NaN : atStep(base, step, Math.floor((hi - base) / step + 1e-9));
  if (first > hi || first > last) return;
  let x = READ[t](n.value);
  if (Number.isNaN(x)) x = 0;
  const before = x, q = (x - base) / step;
  if (misaligned(x, base, step)) x = atStep(base, step, by < 0 ? Math.floor(q) : Math.ceil(q));
  else x = atStep(base, step, Math.round(q) + by);
  if (x < lo) x = first;
  if (x > hi) x = last;
  if (n.value !== '' && (by < 0 ? x > before : x < before)) return;
  n.value = WRITE[t](x);
};

// -------------------------------------------------------------- validity
// Checked radio buttons came into a tree: the last of each group stays so.
const oneOfEach = came => {
  const winners = new Map();
  for (const n of came) {
    const name = $.attr(n, 'name');
    if (!name) continue;
    if (!winners.has(name)) winners.set(name, new Map());
    winners.get(name).set(formOf(n), n);
  }
  if (!winners.size) return;
  for (const n of $.query($.root(came[0]), 'input[type="radio" i]:checked', true)) {
    const to = winners.get($.attr(n, 'name'))?.get(formOf(n));
    if (to && to !== n) $.setState(n, $.state(n) & ~1);
  }
};
const radioGroup = n => { const name = $.attr(n, 'name'); if (!name) return [n]; const f = formOf(n), r = $.root(n); return r === n ? [n] : $.query(r, `input[type="radio" i][name="${CSS.escape(name)}"]`, true).filter(x => formOf(x) === f); };
const EMAIL = /^[a-zA-Z0-9.!#$%&'*+\/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/;
const FLAWS = ['valueMissing', 'typeMismatch', 'patternMismatch', 'tooLong', 'tooShort', 'rangeUnderflow', 'rangeOverflow', 'stepMismatch', 'badInput', 'customError'];
// Is a control's validity looked at?
const validates = n => {
  if (n[INTERNALS]) return !$.disabled(n) && $.attr(n, 'readonly') === null && !$.closest(n, 'datalist');
  const k = $.name(n), t = n.type;
  if (k === 'input') { if (t === 'hidden' || t === 'button' || t === 'reset') return false; } else if (k === 'button') { if (t !== 'submit') return false; } else if (k !== 'select' && k !== 'textarea') return false;
  if ((k === 'input' || k === 'textarea') && $.attr(n, 'readonly') !== null) return false;
  return !$.disabled(n) && !$.closest(n, 'datalist');
};
const flawsOf = n => {
  const s = {}, k = $.name(n);
  for (const f of FLAWS) s[f] = false;
  s.customError = !!n[VALID];
  if (n[INTERNALS]) { Object.assign(s, n[INTERNALS].flags); return s; }
  if (k !== 'input' && k !== 'select' && k !== 'textarea') return s;
  const t = n.type, on = !$.disabled(n) && (k === 'select' || $.attr(n, 'readonly') === null), v = n.value;
  if ($.attr(n, 'required') !== null) {
    if (k === 'select') s.valueMissing = !selectedOptions(n).some(o => !(o === placeholderOf(n)));
    else if (k === 'textarea') { if (on) s.valueMissing = v === ''; }
    else if (t === 'checkbox') s.valueMissing = !n.checked;
    else if (t === 'file') s.valueMissing = !(n[FILES] && n[FILES].length);
    else if (TYPED.includes(t)) { if (on) s.valueMissing = v === ''; }
  }
  // Radios with no non-empty name do not participate in group validation.
  if (k === 'input' && t === 'radio' && $.attr(n, 'name')) { const g = radioGroup(n); s.valueMissing = g.some(r => $.attr(r, 'required') !== null) && !g.some(r => r.checked); }
  if (k === 'select' || v === '') return s;
  if (k === 'textarea' || TEXTY.includes(t) || t === 'email') {
    if (n[DIRTY]) { const mx = n.maxLength, mn = n.minLength, l = n[EDITED] ? v.length : -1; if (l >= 0) { s.tooLong = mx >= 0 && l > mx; s.tooShort = mn >= 0 && l < mn; } }
  }
  if (k === 'textarea') return s;
  const many = t === 'email' && $.attr(n, 'multiple') !== null;
  if (t === 'email') s.typeMismatch = !(many ? v.split(',') : [v]).every(x => EMAIL.test(x));
  if (t === 'url') try { new URL(v); } catch { s.typeMismatch = true; }
  const p = $.attr(n, 'pattern');
  if (p !== null && (TEXTY.includes(t) || t === 'email')) try { new RegExp(p, 'v'); const r = new RegExp(`^(?:${p})$`, 'v'); s.patternMismatch = !(many ? v.split(',') : [v]).every(x => r.test(x)); } catch {}
  if (READ[t]) {
    const x = READ[t](v), lo = limitOf(n, 'min'), hi = limitOf(n, 'max');
    if (!Number.isNaN(x)) {
      if (t === 'time' && lo > hi) { if (x < lo && x > hi) s.rangeUnderflow = s.rangeOverflow = true; }
      else { s.rangeUnderflow = x < lo; s.rangeOverflow = x > hi; }
      const step = stepOf(n);
      if (step !== null && t !== 'range') s.stepMismatch = misaligned(x, stepBase(n), step);
    }
  }
  return s;
};
// The option that only says what to choose from.
const placeholderOf = s => { if (s.multiple || (leadingInt($.attr(s, 'size')) || 1) > 1) return null; const o = optionsOf(s)[0]; return o && !grouped(o) && o.value === '' ? o : null; };
const isValid = n => { const s = flawsOf(n); return !FLAWS.some(f => s[f]); };
// Share constraint results with native selectors without calling page
// JavaScript in the middle of a style pass. User interaction survives
// programmatic edits, but form reset clears it.
const USER_VALIDITY = 1024, CONSTRAINTS = 2048, INVALID_CONTROL = 4096;
const syncControl = (n, interacted = false) => {
  const old = $.state(n);
  const flags = (old | CONSTRAINTS | (interacted ? USER_VALIDITY : 0)) & ~INVALID_CONTROL;
  // Required radio groups are resolved against the live tree by selectors.
  const valid = isRadio(n) ? !n[VALID] : isValid(n);
  const state = valid ? flags : flags | INVALID_CONTROL;
  if (state !== old) $.setState(n, state);
};
K.constraintChanged = syncControl;
const messageOf = n => {
  if (!validates(n)) return '';
  if (n[INTERNALS]) return n[INTERNALS].message;
  const s = flawsOf(n), k = $.name(n), t = n.type, v = n.value;
  if (s.customError) return n[VALID];
  if (s.valueMissing) return t === 'checkbox' ? 'Please check this box if you want to proceed.' : t === 'radio' ? 'Please select one of these options.' : k === 'select' ? 'Please select an item in the list.' : t === 'file' ? 'Please select a file.' : 'Please fill out this field.';
  if (s.typeMismatch) return t === 'url' ? 'Please enter a URL.' : !v.includes('@') ? `Please include an '@' in the email address. '${v}' is missing an '@'.` : 'Please enter an email address.';
  if (s.patternMismatch) return 'Please match the requested format.';
  if (s.tooLong) return `Please shorten this text to ${n.maxLength} characters or less (you are currently using ${v.length} characters).`;
  if (s.tooShort) return `Please lengthen this text to ${n.minLength} characters or more (you are currently using ${v.length} characters).`;
  if (s.rangeUnderflow) return `Value must be ${t === 'number' || t === 'range' ? 'greater than or equal to' : ''} ${$.attr(n, 'min')}${t === 'number' || t === 'range' ? '' : ' or later'}.`.replace('be  ', 'be ');
  if (s.rangeOverflow) return `Value must be ${t === 'number' || t === 'range' ? 'less than or equal to' : ''} ${$.attr(n, 'max')}${t === 'number' || t === 'range' ? '' : ' or earlier'}.`.replace('be  ', 'be ');
  if (s.stepMismatch) return 'Please enter a valid value.';
  return '';
};
const INTERNALS = $.symbol('element internals'), CONTROL = $.symbol('control');
class ValidityState {
  get valid() { return isValid(this[CONTROL]); }
}
for (const f of FLAWS) Object.defineProperty(ValidityState.prototype, f, { configurable: true, enumerable: true, get() { return flawsOf(this[CONTROL])[f]; } });
tag(ValidityState, 'ValidityState');
const validityOf = n => cached(n, 'validity', () => {
  const v = Object.create(ValidityState.prototype);
  hide(v, CONTROL, n);
  return v;
});
// Canceling an invalid event suppresses reporting for that control. It
// still fails validation, and all other controls must get their events.
const checkValid = (n, unhandled) => {
  if (!validates(n) || isValid(n)) return true;
  if (fireSimple(n, 'invalid', false, true) && unhandled) unhandled.push(n);
  return false;
};
const validateControls = (controls, report = false) => {
  const unhandled = report ? [] : null;
  let valid = true;
  for (const c of controls) if (!checkValid(c, unhandled)) valid = false;
  // Listeners may have removed or disabled the first candidate.
  if (unhandled) for (const c of unhandled) {
    const target = c[INTERNALS]?.anchor || c;
    if (delegates(target) ? focusDelegate(target, false) : focusable(target, true)) {
      K.focus(target);
      break;
    }
  }
  return valid;
};
const Control = {
  get form() { return formOf(this); },
  get labels() { return labelsOf(this); },
  get name() { return $.attr(this, 'name') || ''; }, set name(v) { this.setAttribute('name', v); },
  get disabled() { return $.attr(this, 'disabled') !== null; }, set disabled(v) { this.toggleAttribute('disabled', !!v); },
  get willValidate() { return validates(this); },
  get validity() { return validityOf(this); },
  get validationMessage() { return messageOf(this); },
  setCustomValidity(m) { need(1, arguments, `'setCustomValidity' on '${this.constructor.name}'`); hide(this, VALID, str(m).replace(/\r\n?/g, '\n')); syncControl(this); },
  checkValidity() { return checkValid(this); },
  reportValidity() { return validateControls([this], true); },
};

// ------------------------------------------------------- selected text
const rawValue = K.rawValue = n => {
  if ($.name(n) === 'input' && n.type === 'email') {
    const v = $.value(n);
    return v !== null ? v : ($.attr(n, 'value') || '').replace(/[\r\n]/g, '');
  }
  return n.value;
};
const selects = n => $.name(n) === 'textarea' || TEXTY.includes(n.type);
const selRange = n => { if (!selects(n)) return null; const len = n.value.length; let r = n[SELR]; if (!r) r = hide(n, SELR, { start: 0, end: 0, dir: 'none' }); if (r.start > len) r.start = len; if (r.end > len) r.end = len; return r; };
const SELECTING = $.symbol('select event');
const setSelRange = (n, s, e, dir) => {
  const len = rawValue(n).length, was = n[SELR] || { start: 0, end: 0, dir: 'none' };
  e = Math.min(e, len); s = Math.min(s, e);
  if (dir !== 'forward' && dir !== 'backward') dir = 'none';
  hide(n, SELR, { start: s, end: e, dir });
  if (s < e) K.lastSelControl = n;
  else if (K.lastSelControl === n) K.lastSelControl = null;
  $.touch();
  if (was.start === s && was.end === e && was.dir === dir) return;
  selectLater(n);
};
const selectLater = n => { if (n[SELECTING]) return; hide(n, SELECTING, true); queueTask(() => { hide(n, SELECTING, false); fireSimple(n, 'select', true); fire(n, new Event('selectionchange', { bubbles: true, composed: true })); }); };
const mustSelect = (n, what) => { if (!selects(n)) fail('InvalidStateError', `Failed to ${what} on '${n.constructor.name}': The input element's type ('${n.type}') does not support selection.`); };
const checkTextReceiver = (el, tag) => {
  checkElementReceiver(el);
  if ($.ns(el) !== 0 || $.name(el) !== tag) throw new TypeError('Illegal invocation');
};
const textEditing = (tag, iface) => ({
  createValueRange(start, end) {
    checkTextReceiver(this, tag);
    need(2, arguments, "'createValueRange' on '" + iface + "'");
    start = toULong(start);
    end = toULong(end);
    if (!selects(this)) fail('NotSupportedError', 'This control does not support value ranges.');
    const len = this.value.length;
    if (start > len || end > len) fail('IndexSizeError', 'The offset exceeds the length of the control value.');
    const range = Object.create(OpaqueRange.prototype);
    const record = {control: this, whole: true, so: start, eo: Math.max(start, end)};
    hide(range, R, record);
    ranges.push(record);
    return range;
  },
  get selectionStart() { checkTextReceiver(this, tag); return selects(this) ? selRange(this).start : null; },
  set selectionStart(v) { checkTextReceiver(this, tag); v = toULong(v); mustSelect(this, "set the 'selectionStart' property"); const r = selRange(this); setSelRange(this, v, Math.max(v, r.end), r.dir); },
  get selectionEnd() { checkTextReceiver(this, tag); return selects(this) ? selRange(this).end : null; },
  set selectionEnd(v) { checkTextReceiver(this, tag); v = toULong(v); mustSelect(this, "set the 'selectionEnd' property"); const r = selRange(this); setSelRange(this, r.start, v, r.dir); },
  get selectionDirection() { checkTextReceiver(this, tag); return selects(this) ? selRange(this).dir : null; },
  set selectionDirection(v) { checkTextReceiver(this, tag); v = str(v); mustSelect(this, "set the 'selectionDirection' property"); const r = selRange(this); setSelRange(this, r.start, r.end, v); },
  setSelectionRange(s, e, dir = 'none') {
    checkTextReceiver(this, tag);
    need(2, arguments, "'setSelectionRange' on '" + iface + "'");
    s = toULong(s); e = toULong(e); dir = str(dir);
    mustSelect(this, "execute 'setSelectionRange'");
    selRange(this);
    setSelRange(this, s, e, dir);
  },
  select() { checkTextReceiver(this, tag); if (!isEditable(this)) return; if ($.connected(this)) K.focus(this, { preventScroll: true }); if (selects(this)) selRange(this); setSelRange(this, 0, rawValue(this).length, 'none'); },
  setRangeText(text, s = undefined, e, mode = 'preserve') {
    checkTextReceiver(this, tag);
    need(1, arguments, "'setRangeText' on '" + iface + "'");
    if (arguments.length === 2) throw new TypeError(`Failed to execute 'setRangeText' on '${iface}': 2 arguments required, but only 1 present.`);
    // Web IDL conversion can change the type, selection or value. Inspect
    // the control only after converting every supplied argument in order.
    text = str(text);
    if (arguments.length >= 3) { s = toULong(s); e = toULong(e); }
    mode = str(mode);
    if (!['select', 'start', 'end', 'preserve'].includes(mode)) throw new TypeError(`Failed to execute 'setRangeText' on '${iface}': The provided value '${mode}' is not a valid enum value of type SelectionMode.`);
    mustSelect(this, "execute 'setRangeText'");
    // Textarea offsets and exposed values use newline-normalized API text.
    if (tag === 'textarea') text = text.replace(/\r\n?/g, '\n');
    const r = { ...selRange(this) };
    if (arguments.length === 1) { s = r.start; e = r.end; }
    if (s > e) fail('IndexSizeError', `Failed to execute 'setRangeText' on '${iface}': The provided start value (${s}) is larger than the provided end value (${e}).`);
    const v = this.value, len = v.length;
    s = Math.min(s, len); e = Math.min(e, len);
    let a = r.start, b = r.end;
    // Input sanitization applies to the whole value (URL edge spaces
    // included). Selection modes use the requested replacement length,
    // then clamp to the resulting value. Live ranges track actual edits.
    const next = v.slice(0, s) + text + v.slice(e);
    const value = tag === 'input' ? sanitize(this, next, inputType($.attr(this, 'type'))) : next;
    $.setValue(this, value); hide(this, DIRTY, true);
    // Removing a URL prefix or suffix can expose whitespace that was
    // previously internal. Include the trimmed edge in the deletion.
    const prefix = Math.min(s, value.length);
    const suffix = Math.min(len - e, value.length - prefix);
    editValueRanges(this, prefix, len - suffix, value.length - prefix - suffix);
    syncControl(this);
    const end = s + text.length;
    if (mode === 'select') { a = s; b = end; } else if (mode === 'start') a = b = s; else if (mode === 'end') a = b = end;
    else {
      const by = text.length - (e - s);
      a = a > e ? a + by : a > s ? s : a;
      b = b > e ? b + by : b > s ? end : b;
    }
    setSelRange(this, a, b, mode === 'preserve' ? r.dir : 'none');
  },
});
// A new value, set by script or the form's data: the caret goes to its end.
const setValue = (n, v) => { editValueRanges(n, 0, Infinity, 0); $.setValue(n, v); const r = n[SELR]; hide(n, SELR, { start: v.length, end: v.length, dir: 'none' }); if (r && (r.start !== v.length || r.end !== v.length)) selectLater(n); };
// An input's type has become another.
K.typeChanged = (n, old, now) => {
  const a = inputType(old), b = inputType(now);
  if (a === b) return;
  if (ranges.length) {
    for (const r of ranges) if (r.control === n) disconnectValueRange(r);
  }
  const was = valueMode(a), is = valueMode(b);
  if (was === 'value' && is !== 'value') {
    const v = $.value(n), held = v !== null ? v : '';
    if (held !== '' && is !== 'filename') $.setAttr(n, 'value', held);
    $.setValue(n, null);
  }
  else if (is === 'value' && was !== 'value') { $.setValue(n, null); hide(n, DIRTY, false); }
  else if (is === 'filename') hide(n, FILES, []);
  if (is === 'value') { const v = $.value(n); if (v !== null) { const w = sanitize(n, v, b); if (w !== v) $.setValue(n, w); } }
  if (!TEXTY.includes(a) && TEXTY.includes(b)) hide(n, SELR, { start: 0, end: 0, dir: 'none' });
  if (b === 'radio' && n.checked) n.checked = true;
};

K.multipleChanged = n => { const v = $.value(n); if (v !== null && n.type === 'email') $.setValue(n, sanitize(n, v, 'email')); };
K.textareaChildrenChanged = n => {
  if ($.value(n) !== null || !n[SELR]) return;
  const r = n[SELR], l = n.value.length;
  hide(n, SELR, { start: Math.min(r.start, l), end: Math.min(r.end, l), dir: r.dir });
};

// ------------------------------------------------------------- elements
const checkInputReceiver = el => checkTextReceiver(el, 'input');
el('HTMLInputElement', 'input', 'accept alt autocomplete formTarget:s:formtarget formNoValidate:b max min step pattern placeholder readOnly:b required:b multiple:b src:u dirName defaultChecked:b:checked capture align useMap:s:usemap alpha:b webkitdirectory:b', {
  get type() { return inputType($.attr(this, 'type')); }, set type(v) { this.setAttribute('type', v); },
  get value() {
    checkInputReceiver(this);
    const t = this.type, m = valueMode(t);
    if (m === 'filename') { const f = this[FILES]; return f && f.length ? 'C:\\fakepath\\' + f[0].name : ''; }
    if (m === 'on') { const v = $.attr(this, 'value'); return v === null ? 'on' : v; }
    if (m === 'default') return $.attr(this, 'value') || '';
    const v = $.value(this);
    if (v !== null) return t === 'email' ? sanitize(this, v, t) : v;
    return sanitize(this, $.attr(this, 'value') || '', t);
  },
  set value(v) {
    checkInputReceiver(this);
    v = v === null ? '' : str(v);
    const t = inputType($.attr(this, 'type')), m = valueMode(t);
    if (m === 'filename') { if (v === '') { hide(this, FILES, []); syncControl(this); } else fail('InvalidStateError', "Failed to set the 'value' property on 'HTMLInputElement': This input element accepts a filename, which may only be programmatically set to the empty string."); return; }
    if (m !== 'value') { this.setAttribute('value', v); return; }
    const old = rawValue(this), nv = sanitize(this, v, t);
    hide(this, DIRTY, true); if (this[EDITED]) hide(this, EDITED, false);
    if (K.clearControlUndo) K.clearControlUndo(this);
    if (nv !== old) setValue(this, nv); else $.setValue(this, nv);
    syncControl(this);
  },
  get defaultValue() { return $.attr(this, 'value') || ''; }, set defaultValue(v) { this.setAttribute('value', v); },
  get checked() { return !!($.state(this) & 1); },
  set checked(v) { if (!v && this.checked && this.type === 'radio') forgetRadios(this); let s = $.state(this) | 2; s = v ? s | 1 : s & ~1; $.setState(this, s); if (v && this.type === 'radio') for (const r of radioGroup(this)) if (r !== this) $.setState(r, $.state(r) & ~1); syncControl(this); },
  get indeterminate() { return !!($.state(this) & 32); }, set indeterminate(v) { const s = $.state(this); $.setState(this, v ? s | 32 : s & ~32); },
  get valueAsNumber() { const t = this.type; return READ[t] ? READ[t](this.value) : NaN; },
  set valueAsNumber(v) { const t = this.type; v = +v; if (v === Infinity || v === -Infinity) throw new TypeError("Failed to set the 'valueAsNumber' property on 'HTMLInputElement': The value provided is infinite."); if (!READ[t]) noState("set the 'valueAsNumber' property on 'HTMLInputElement'", 'Number values'); this.value = Number.isNaN(v) ? '' : WRITE[t](v); },
  get valueAsDate() { const t = this.type; if (!DATED.includes(t) || t === 'datetime-local') return null; const x = READ[t](this.value); if (Number.isNaN(x)) return null; return new Date(t === 'month' ? utc(1970 + Math.floor(x / 12), x - Math.floor(x / 12) * 12 + 1, 1) : x); },
  set valueAsDate(v) {
    const t = this.type;
    if (v !== null && v !== undefined && Object.prototype.toString.call(v) !== '[object Date]') throw new TypeError("Failed to set the 'valueAsDate' property on 'HTMLInputElement': The provided value is not a Date.");
    if (!DATED.includes(t) || t === 'datetime-local') noState("set the 'valueAsDate' property on 'HTMLInputElement'", 'Date values');
    const x = v === null || v === undefined ? NaN : Date.prototype.getTime.call(v);
    if (Number.isNaN(x)) { this.value = ''; return; }
    const d = new Date(x);
    this.value = t === 'month' ? WRITE.month((d.getUTCFullYear() - 1970) * 12 + d.getUTCMonth()) : WRITE[t](x);
  },
  get files() { if (this.type !== 'file') return null; const f = this[FILES] || hide(this, FILES, []); return fileList(f); },
  set files(v) { if (this.type !== 'file' || v === null) return; if (!(v instanceof FileList)) throw new TypeError("Failed to set the 'files' property on 'HTMLInputElement': Failed to convert value to 'FileList'."); hide(this, FILES, v); syncControl(this); },
  get list() { const t = this.type; if (['hidden', 'password', 'checkbox', 'radio', 'file', 'submit', 'image', 'reset', 'button'].includes(t)) return null; const id = $.attr(this, 'list'), d = id ? $.query($.root(this), '#' + CSS.escape(id), false) : null; return resolveRefTarget(d, isDatalistEl); },
  get width() { return this.type === 'image' && $.connected(this) && leadingInt($.attr(this, 'width')) === null ? this.offsetWidth : leadingInt($.attr(this, 'width')) || 0; }, set width(v) { v = toULong(v); this.setAttribute('width', v > 2147483647 ? 0 : v); },
  get height() { return this.type === 'image' && $.connected(this) && leadingInt($.attr(this, 'height')) === null ? this.offsetHeight : leadingInt($.attr(this, 'height')) || 0; }, set height(v) { v = toULong(v); this.setAttribute('height', v > 2147483647 ? 0 : v); },
  get willValidate() { return validates(this); },
  stepUp(n = 1) { stepBy(this, toLong(n), 'stepUp'); }, stepDown(n = 1) { stepBy(this, -toLong(n), 'stepDown'); }, showPicker() { const t = this.type; checkPicker(this, t !== 'file' && t !== 'color', $.attr(this, 'readonly') !== null && WITH_READONLY.has(t)); },
});
// A list of files; the same one while the files are.
const fileLists = new WeakSet();
const fileList = f => { if (f instanceof FileList) return f; if (f[ELEMENT]) return f[ELEMENT]; const l = $.list(f, FileList.prototype); fileLists.add(l); Reflect.defineProperty(f, ELEMENT, { value: l, configurable: true }); return l; };
class FileList {
  constructor() { illegal(); }
  get length() { if (!fileLists.has(this)) throw new TypeError('Illegal invocation'); return $.count(this); }
  item(i) { if (!fileLists.has(this)) throw new TypeError('Illegal invocation'); need(1, arguments, "'item' on 'FileList'"); return this[toULong(i)] || null; }
}
hide(FileList.prototype, Symbol.iterator, Array.prototype[Symbol.iterator]);
tag(FileList, 'FileList');
enumAttr(G.HTMLInputElement, 'colorSpace', 'colorspace', ['limited-srgb', 'display-p3'], 'limited-srgb');
enumAttr(G.HTMLInputElement, 'popoverTargetAction', 'popovertargetaction', ['toggle', 'show', 'hide'], 'toggle');
for (const [a, b] of [['maxLength', 'minLength'], ['minLength', 'maxLength']]) { countAttr(G.HTMLInputElement, a, b); }
sizeAttr(G.HTMLInputElement, 'size', 20, true);
el('HTMLTextAreaElement', 'textarea', 'placeholder readOnly:b required:b autocomplete wrap dirName', {
  get type() { return 'textarea'; },
  get value() { const v = $.value(this); return v !== null ? v : $.text(this).replace(/\r\n?/g, '\n'); },
  set value(v) { v = v === null ? '' : str(v).replace(/\r\n?/g, '\n'); const old = this.value; hide(this, DIRTY, true); if (this[EDITED]) hide(this, EDITED, false); if (K.clearControlUndo) K.clearControlUndo(this); if (v !== old) setValue(this, v); else $.setValue(this, v); syncControl(this); },
  get defaultValue() { let s = ''; for (const c of $.kids(this, false)) if ($.kind(c) === 3 || $.kind(c) === 4) s += $.data(c); return s; },
  set defaultValue(v) { const was = this.value; this.textContent = v; if ($.value(this) === null && this.value !== was && this[SELR]) { const r = this[SELR], l = this.value.length; hide(this, SELR, { start: Math.min(r.start, l), end: Math.min(r.end, l), dir: r.dir }); } },
  get textLength() { return this.value.length; },
});
for (const [a, b] of [['maxLength', 'minLength'], ['minLength', 'maxLength']]) countAttr(G.HTMLTextAreaElement, a, b);
sizeAttr(G.HTMLTextAreaElement, 'rows', 2); sizeAttr(G.HTMLTextAreaElement, 'cols', 20);
el('HTMLButtonElement', 'button', 'value formTarget:s:formtarget formNoValidate:b');
enumAttr(G.HTMLButtonElement, 'type', 'type', ['submit', 'reset', 'button'], 'submit');
Object.defineProperty(G.HTMLButtonElement.prototype, 'type', { get() { const t = lc($.attr(this, 'type') || ''); if (t === 'button' || t === 'reset' || t === 'submit') return t; const p = $.parent(this); if (p && $.kind(p) === 1 && $.ns(p) === 0 && $.name(p) === 'select') return 'button'; return $.attr(this, 'command') !== null || $.attr(this, 'commandfor') !== null ? 'button' : 'submit'; } });
const COMMANDS = ['toggle-popover', 'show-popover', 'hide-popover', 'close', 'request-close', 'show-modal'];
Object.defineProperty(G.HTMLButtonElement.prototype, 'command', { configurable: true, enumerable: true, get() { const v = $.attr(this, 'command') || '', l = lc(v); return v.startsWith('--') ? v : COMMANDS.includes(l) ? l : ''; }, set(v) { this.setAttribute('command', v); } });
enumAttr(G.HTMLButtonElement, 'popoverTargetAction', 'popovertargetaction', ['toggle', 'show', 'hide'], 'toggle');
for (const c of ['HTMLInputElement', 'HTMLButtonElement']) {
  Object.defineProperty(G[c].prototype, 'formAction', { configurable: true, enumerable: true, get() { const v = $.attr(this, 'formaction'); return v === null || v === '' ? docOf(this).URL : resolved(v) ?? v; }, set(v) { this.setAttribute('formaction', v); } });
  enumAttr(G[c], 'formMethod', 'formmethod', ['get', 'post', 'dialog'], '', 'get');
  enumAttr(G[c], 'formEnctype', 'formenctype', ['application/x-www-form-urlencoded', 'multipart/form-data', 'text/plain'], '', 'application/x-www-form-urlencoded');
}

// --------------------------------------------------------- select, option
// The select an option belongs to. One inside another option, a rule, a
// datalist or a group within a group belongs to none.
const selectOf = o => $.selectOf(o);
const grouped = o => { for (let p = $.parent(o); p && $.name(p) !== 'select'; p = $.parent(p)) if ($.name(p) === 'optgroup') return true; return false; };
const optionText = n => { let s = ''; for (const c of $.kids(n, false)) { if ($.kind(c) === 3 || $.kind(c) === 4) s += $.data(c); else if ($.kind(c) === 1 && !($.name(c) === 'script' && ($.ns(c) === 0 || $.ns(c) === 1))) s += optionText(c); } return s; };
el('HTMLOptionElement', 'option', 'disabled:b', {
  get value() { const v = $.attr(this, 'value'); return v !== null ? v : this.text; }, set value(v) { this.setAttribute('value', v); },
  get text() { return optionText(this).replace(/[ \t\n\f\r]+/g, ' ').replace(/^ | $/g, ''); }, set text(v) { this.textContent = v; },
  get label() { const l = $.attr(this, 'label'); return l !== null ? l : this.text; }, set label(v) { this.setAttribute('label', v); },
  get selected() { const s = selectOf(this); return s && !s.multiple ? choiceNow(s) === this : !!($.state(this) & 4); },
  set selected(v) { v = !!v; const s = selectOf(this); if (this.selected === v) { if (v || !s) $.setState(this, $.state(this) | (v ? 12 : 8)); return; } if (v && s && !s.multiple) $.choose(s, this, true); const st = $.state(this); $.setState(this, v ? st | 12 : st & ~4 | 8); if (s) { unclear(s); if (!v && !s.multiple && choiceNow(s) === this) $.setState(this, (st | 4) & ~8); syncControl(s); choiceChanged(s); } },
  get defaultSelected() { return $.attr(this, 'selected') !== null; }, set defaultSelected(v) { this.toggleAttribute('selected', !!v); },
  get index() { const s = selectOf(this); return s ? optionsOf(s).indexOf(this) : 0; }, get form() { const s = selectOf(this); return s ? s.form : null; },
});
el('HTMLOptGroupElement', 'optgroup', 'label disabled:b');
const selectedOptions = s => {
  if (s.multiple) return optionsOf(s).filter(o => $.state(o) & 4);
  const o = choiceNow(s);
  return o ? [o] : [];
};
// The one option selected in a select that takes one, or null.
// Asked of every option in turn, it is looked for once.
const lastNow = { select: null, version: -1, none: false, option: null };
const choiceNow = s => {
  if (s.multiple) return null;
  const version = $.version(), none = (leadingInt($.attr(s, 'size')) || 1) > 1 || !!($.state(s) & CLEARED);
  if (lastNow.select !== s || lastNow.version !== version || lastNow.none !== none) {
    lastNow.option = $.choice(s, false, none);
    lastNow.select = s;
    lastNow.version = version;
    lastNow.none = none;
  }
  return lastNow.option;
};
// On a select: a script took the choice away, so nothing is shown.
const CLEARED = 4;
const unclear = s => { const st = $.state(s); if (st & CLEARED) $.setState(s, st & ~CLEARED); };
// An option that was selected for want of another stays so when it moves.
const keepChoice = o => { const s = !($.state(o) & 4) && selectOf(o); if (s && !s.multiple && choiceNow(s) === o) $.setState(o, $.state(o) | 4); };
// Before an attribute changes that says what can be selected for want of
// another: what is selected now stays.
const holdChoice = (n, attr) => {
  if (attr !== 'disabled' && attr !== 'size') return;
  const t = $.name(n);
  if (attr === 'size' ? t !== 'select' : t !== 'option' && t !== 'optgroup') return;
  const s = t === 'select' ? n : selectOf(n);
  if (!s || s.multiple || $.ns(s) !== 0) return;
  const o = choiceNow(s);
  if (o) { if (!($.state(o) & 4)) $.setState(o, $.state(o) | 4); }
};
// Options came or went. What came last and says that it is selected wins.
K.optionsChanged = (parent, added) => {
  const s = $.name(parent) === 'select' ? parent : selectOf(parent);
  if (!s || $.ns(s) !== 0) return;
  unclear(s);
  if (added && !s.multiple) {
    let won = null;
    for (const c of added) if ($.kind(c) === 1) for (const o of [c, ...($.first(c) ? $.query(c, 'option', true) : [])])
      if ($.name(o) === 'option' && $.state(o) & 4 && selectOf(o) === s) won = o;
    if (won) onlySelected(s, won);
  }
  if ($.attr(s, 'required') !== null) syncControl(s);
  if (!added) queueChoice(s);
};
const onlySelected = (s, o) => $.choose(s, o, false);
K.optionMarked = o => { const s = selectOf(o); if (s) { unclear(s); if ($.state(o) & 4 && !s.multiple) onlySelected(s, o); choiceChanged(s); } };
K.optionEnabled = o => { const s = selectOf(o); if (s) { unclear(s); choiceChanged(s); } };
// It takes several from now on. Of the options that are marked only the last one was selected.
K.selectWidened = s => { const o = $.choice(s, false, true); if (o) onlySelected(s, o); };
K.selectChanged = (s, was) => { if (was && !s.multiple) { const o = optionsOf(s).find(x => $.state(x) & 4); if (o) onlySelected(s, o); } if (isList(s)) closeSelect(s, false); if (was) showChoice(s); else if (!s.multiple) { unclear(s); choiceChanged(s); } };
// ---------------------------------------------------------- selectedcontent
// Every <selectedcontent> of a select holds a copy of what is in the selected
// option. It is made when the choice changes, not when the option does.
const shownChoice = new WeakMap(), choiceQueue = new Set(); // select => the option last copied, and when
const choices = { made: 0 };
const lastChoice = s => shownChoice.get(s)?.option || null;
const NOT_COPIED = 'script,frame,iframe,embed,object';
const dropUncopied = root => {
  for (const n of $.query(root, NOT_COPIED, true)) if ($.parent(n)) $.remove(n);
  if (K.shadows) for (const n of $.query(root, '*', true)) { const s = $.shadow(n, false); if (s) dropUncopied(s); }
};
const showChoice = s => {
  const list = $.contents(s);
  if (!list) return;
  choiceQueue.delete(s);
  const o = choiceNow(s);
  shownChoice.set(s, { option: o, at: ++choices.made });
  for (const c of list) {
    if (!$.contains(s, c)) continue;
    const copy = $.create(11);
    if (o) for (const k of $.kids(o, false)) rawInsert(copy, cloneNode(k, true, docOf(c)), null);
    dropUncopied(copy);
    replaceAll(c, $.first(copy) ? copy : null);
  }
};
const choiceChanged = s => { if ($.contents() && (choiceQueue.has(s) || lastChoice(s) !== choiceNow(s))) showChoice(s); };
const queueChoice = (s, force) => {
  if (!$.contents() || choiceQueue.has(s) || !force && lastChoice(s) === choiceNow(s)) return;
  choiceQueue.add(s);
  queueMicrotask(() => { if (choiceQueue.delete(s) && !s.multiple) showChoice(s); });
};
const contentOwner = c => { for (let p = $.parent(c); p; p = $.parent(p)) if ($.name(p) === 'select' && $.ns(p) === 0) { const l = $.contents(p); return l && l.includes(c) ? p : null; } return null; };
// Can an option that is new in a select, or complete now, have changed the choice?
const choiceKept = (s, n) => {
  const last = lastChoice(s);
  if (!last || choiceQueue.has(s) || $.state(n) & 4 || selectOf(last) !== s || s.multiple) return false;
  return !!($.state(last) & 4) || !($.state(s) & CLEARED) && $.choice(s, true, false) === last;
};
// `since`: how many copies had been made when what `n` is part of went in.
K.choiceInserted = (n, moving, since, list) => {
  const content = $.name(n) === 'selectedcontent', s = content ? contentOwner(n) : selectOf(n);
  if (!s) return;
  if (moving) queueChoice(s, content && !list.some(r => $.contains(r, s)));
  else if (content) { if (!s.multiple && !(shownChoice.get(s)?.at > since)) showChoice(s); }
  else if (!choiceKept(s, n)) choiceChanged(s);
};
// What a string was parsed into can have choices to show already.
K.showChoices = root => { if ($.contents()) for (const s of $.query(root, 'select', true)) if ($.contents(s)?.length) showChoice(s); };
// The parser starts an option, and comes back once all of it is there.
K.choiceParsed = n => {
  if ($.name(n) === 'selectedcontent') { K.choiceInserted(n, false, choices.made); return; }
  const s = selectOf(n);
  if (!s || lastChoice(s) !== n && choiceKept(s, n)) return;
  if ($.first(n) && (s.multiple || choiceNow(s) === n)) showChoice(s);
  else choiceChanged(s);
};
el('HTMLSelectedContentElement', 'selectedcontent', '');
const WITH_READONLY = new Set(['text', 'search', 'url', 'tel', 'email', 'password', 'date', 'month', 'week', 'time', 'datetime-local', 'number']);
// The pickers of inputs aren't shown, but a page can tell when it may ask for one.
const checkPicker = (n, sameOrigin, readonly) => {
  const no = (name, why) => fail(name, `Failed to execute 'showPicker' on '${n.constructor.name}': ${why}`);
  if ($.disabled(n) || readonly) no('InvalidStateError', 'The control is not mutable.');
  if (sameOrigin) for (let w = K; w.inFrame; w = w.frameParent)
    if (!w.frameParent || w.frameParent.originHere() !== K.originHere()) no('SecurityError', 'It was called from a cross-origin frame.');
  if (!G.navigator.userActivation.isActive) no('NotAllowedError', 'It needs a user gesture.');
  K.consumeActivation();
};
const optionsOf = s => $.options(s);
const setOptionCount = (s, n) => { const o = optionsOf(s); n = toULong(n); for (let i = o.length - 1; i >= n; i--) removeNode(o[i]); if (n > o.length && n <= 100000) { const all = $.create(11); for (let i = o.length; i < n; i++) $.insert(all, htmlIn(s, 'option'), null); insertNode(s, all, null); } };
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
  add(o, before = null) { need(1, arguments, "'add' on 'HTMLOptionsCollection'"); addOption(this[ELEMENT], o, before); }
  remove(i) { need(1, arguments, "'remove' on 'HTMLOptionsCollection'"); const o = itemsOf(this)[toLong(i)]; if (o) removeNode(o); }
  get selectedIndex() { return this[ELEMENT].selectedIndex; }
  set selectedIndex(v) { this[ELEMENT].selectedIndex = v; }
}
tag(HTMLOptionsCollection, 'HTMLOptionsCollection');
const pickOption = (s, o) => { $.choose(s, o || null, true); $.setState(s, o ? $.state(s) & ~CLEARED : $.state(s) | CLEARED); syncControl(s); showChoice(s); };
el('HTMLSelectElement', 'select', 'multiple:b required:b autocomplete', {
  get type() { return this.multiple ? 'select-multiple' : 'select-one'; },
  get options() { return cached(this, 'options', () => { const s = this, items = () => optionsOf(s); const l = liveList(HTMLOptionsCollection.prototype, items, { get: k => byName(items(), k), all: () => namesIn(items()), set: (i, v) => { setOption(s, +i, v); return true; } }); Reflect.defineProperty(l, ELEMENT, { value: s, configurable: true }); return l; }); },
  get length() { return optionsOf(this).length; }, set length(n) { setOptionCount(this, n); },
  get selectedOptions() { return liveOf(this, 'selectedOptions', () => selectedOptions(this)); },
  get selectedIndex() { const s = selectedOptions(this)[0]; return s ? optionsOf(this).indexOf(s) : -1; },
  set selectedIndex(i) { pickOption(this, optionsOf(this)[toLong(i)]); },
  get value() { const s = selectedOptions(this)[0]; return s ? s.value : ''; },
  set value(v) { v = str(v); pickOption(this, optionsOf(this).find(x => x.value === v)); },
  get size() { const n = leadingInt($.attr(this, 'size')); return n === null || n < 0 ? 0 : n; }, set size(v) { this.setAttribute('size', toULong(v)); },
  showPicker() { checkPicker(this, true, false); if (!seenBox(this)) fail('NotSupportedError', "Failed to execute 'showPicker' on 'HTMLSelectElement': The element is not rendered."); openSelect(this); },
  add(o, before = null) { need(1, arguments, "'add' on 'HTMLSelectElement'"); addOption(this, o, before); }, remove(i) { if (!arguments.length) removeNode(this); else { const o = optionsOf(this)[toLong(i)]; if (o) removeNode(o); } }, item(i) { return this.options[toULong(i)] || null; }, namedItem(n) { return this.options.namedItem(n); },
  [Symbol.iterator]() { return this.options[Symbol.iterator](); },
});

// ---------------------------------------------------------------- others
const listedIn = n => $.query(n, 'button,fieldset,input,object,output,select,textarea' + (customs.size ? ',*' : ''), true).filter(c => isListed(c));
const isListed = c => $.ns(c) === 0 && (['button', 'fieldset', 'input', 'object', 'output', 'select', 'textarea'].includes($.name(c)) || !!(customs.size && formAssociated(c)));
el('HTMLFieldSetElement', 'fieldset', '', { get elements() { return liveOf(this, 'elements', () => listedIn(this)); }, get type() { return 'fieldset'; } });
el('HTMLLegendElement', 'legend', 'align', { get form() { const p = $.parent(this); return p && $.kind(p) === 1 && $.name(p) === 'fieldset' ? formOf(p) : null; } });
const OUTV = $.symbol('default output');
el('HTMLOutputElement', 'output', '', {
  get type() { return 'output'; }, get value() { return $.text(this); }, set value(v) { v = str(v); if (this[OUTV] === undefined || this[OUTV] === null) hide(this, OUTV, $.text(this)); this.textContent = v; },
  get defaultValue() { const d = this[OUTV]; return d !== undefined && d !== null ? d : $.text(this); }, set defaultValue(v) { v = str(v); if (this[OUTV] !== undefined && this[OUTV] !== null) hide(this, OUTV, v); else this.textContent = v; },
});
tokens(G.HTMLOutputElement, 'htmlFor', 'for');
el('HTMLLabelElement', 'label', 'htmlFor:s:for', { get control() { return labelControl(this); }, get form() { const c = this.control; return c ? c.form : null; } });
const numberAttr = (n, k, other) => { const m = /^[\t\n\f\r ]*([-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[-+]?\d+)?)/i.exec($.attr(n, k) || ''); return m && Number.isFinite(+m[1]) ? +m[1] : other; };
const putNumber = (n, k, v, C) => { v = +v; if (!Number.isFinite(v)) throw new TypeError(`Failed to set the '${k}' property on '${C}': The provided double value is non-finite.`); n.setAttribute(k, v); };
const meter = { get min() { return numberAttr(this, 'min', 0); }, get max() { return Math.max(this.min, numberAttr(this, 'max', 1)); }, get value() { return Math.min(this.max, Math.max(this.min, numberAttr(this, 'value', 0))); }, get low() { return Math.min(this.max, Math.max(this.min, numberAttr(this, 'low', this.min))); }, get high() { return Math.min(this.max, Math.max(this.low, numberAttr(this, 'high', this.max))); }, get optimum() { return Math.min(this.max, Math.max(this.min, numberAttr(this, 'optimum', (this.min + this.max) / 2))); } };
for (const [k, d] of Object.entries(Object.getOwnPropertyDescriptors(meter))) Object.defineProperty(meter, k, { ...d, set(v) { putNumber(this, k, v, 'HTMLMeterElement'); } });
Object.defineProperty(meter, 'labels', { configurable: true, enumerable: true, get() { return labelsOf(this); } });
el('HTMLMeterElement', 'meter', '', meter);
el('HTMLProgressElement', 'progress', '', {
  get value() { const v = numberAttr(this, 'value', 0); return Math.min(Math.max(0, v), this.max); }, set value(v) { putNumber(this, 'value', v, 'HTMLProgressElement'); },
  get max() { const m = numberAttr(this, 'max', 1); return m > 0 ? m : 1; }, set max(v) { if (+v > 0 || !Number.isFinite(+v)) putNumber(this, 'max', v, 'HTMLProgressElement'); },
  get position() { return $.attr(this, 'value') === null ? -1 : this.value / this.max; },
  get labels() { return labelsOf(this); },
});
el('HTMLDataListElement', 'datalist', '', { get options() { return liveOf(this, 'options', () => $.query(this, 'option', true).filter(o => $.ns(o) === 0)); } });
for (const c of ['HTMLInputElement', 'HTMLTextAreaElement', 'HTMLSelectElement', 'HTMLButtonElement', 'HTMLFieldSetElement', 'HTMLOutputElement', 'HTMLObjectElement']) {
  for (const [k,d] of Object.entries(Object.getOwnPropertyDescriptors(Control))) {
    if (k === 'labels' && (c === 'HTMLFieldSetElement' || c === 'HTMLObjectElement')) continue;
    if (k === 'disabled' && (c === 'HTMLOutputElement' || c === 'HTMLObjectElement')) continue;
    if (!Object.hasOwn(G[c].prototype, k)) mixMember(G[c], k, d);
  }
}
mixin(G.HTMLInputElement, textEditing('input', 'HTMLInputElement'));
mixin(G.HTMLTextAreaElement, textEditing('textarea', 'HTMLTextAreaElement'));

// A form's controls, in tree order.
const formControls = f => listedIn($.root(f)).concat().filter(c => formOf(c) === f);
class RadioNodeList extends NodeList {
  get value() { for (const c of itemsOf(this)) if (c.type === 'radio' && c.checked) return c.value; return ''; }
  set value(v) { v = str(v); for (const c of itemsOf(this)) if (c.type === 'radio' && c.value === v) { c.checked = true; return; } }
}
tag(RadioNodeList, 'RadioNodeList');
const radioList = (f, k) => cached(f, 'radio ' + k, () => liveList(RadioNodeList.prototype, () => formControls(f).filter(c => c.type !== 'image' && ($.attr(c, 'id') === k || $.attr(c, 'name') === k))));
class HTMLFormControlsCollection extends HTMLCollection { namedItem(n) { need(1, arguments, "'namedItem' on 'HTMLFormControlsCollection'"); return this[NAMES].get(str(n)); } }
tag(HTMLFormControlsCollection, 'HTMLFormControlsCollection');
const resetControl = c => {
  const n = $.name(c);
  if (n === 'input' || n === 'textarea') {
    const old = $.value(c);
    editValueRanges(c, 0, Infinity, 0);
    $.setValue(c, null);
    hide(c, DIRTY, false);
    hide(c, EDITED, false);
    // Resetting to the same value preserves the range and its direction.
    if (old !== null && c[SELR]) {
      const restored = rawValue(c);
      if (restored !== old) {
        hide(c, SELR, { start: restored.length, end: restored.length, dir: 'none' });
        if (K.lastSelControl === c) K.lastSelControl = null;
      }
    }
    if (n === 'input') {
      hide(c, FILES, []);
      $.setState(c, $.attr(c, 'checked') !== null ? 1 : 0);
    }
  }
  else if (n === 'select') { unclear(c); let won = null; for (const o of optionsOf(c)) { const on = $.attr(o, 'selected') !== null; if (on) won = o; $.setState(o, on ? 4 : 0); } if (won && !c.multiple) onlySelected(c, won); showChoice(c); }
  else if (n === 'output') { const d = c[OUTV]; if (d !== undefined && d !== null) { hide(c, OUTV, null); c.textContent = d; } }
  if (n === 'input' && c.type === 'radio' && c.checked) c.checked = true, $.setState(c, 1);
  if (n === 'input' || n === 'textarea' || n === 'select') {
    $.setState(c, $.state(c) & ~USER_VALIDITY);
    syncControl(c);
  }
};
const RESETTING = $.symbol('resetting');
const resetForm = (form, activation) => {
  if (form[RESETTING]) return;
  const custom = [];
  hide(form, RESETTING, true);
  try {
    if (!fireSimple(form, 'reset', true, true)) return;
    for (const control of formControls(form)) {
      if (control[UP]?.formAssociated) {
        if (control[UP].formResetCallback) custom.push(control);
      } else resetControl(control);
    }
  } finally { hide(form, RESETTING, false); }
  if (!custom.length) return;
  const react = () => {
    const batch = [];
    for (const control of custom) ceQueue(batch, control, 'formResetCallback');
    ceFlush(batch);
  };
  if (activation) queueMicrotask(react);
  else react();
};
el('HTMLFormElement', 'form', 'name target acceptCharset:s:accept-charset noValidate:b rel', {
  get elements() {
    return cached(this, 'elements', () => {
      const items = () => formControls(this).filter(c => c.type !== 'image');
      return liveList(HTMLFormControlsCollection.prototype, items, { get: k => { const l = k === '' ? [] : items().filter(c => $.attr(c, 'id') === k || $.attr(c, 'name') === k); return l.length > 1 ? radioList(this, k) : l[0] || null; }, all: () => namesIn(items()) });
    });
  },
  get length() { return this.elements.length; },
  get action() { const v = $.attr(this, 'action'); if (!v) return docOf(this).URL; return resolved(v) ?? v; }, set action(v) { this.setAttribute('action', v); },
  submit() { K.submitForm(this, null); },
  requestSubmit(b) {
    if (b !== undefined && b !== null) {
      if (!$.isNode(b) || !(b instanceof HTMLElement)) throw new TypeError("Failed to execute 'requestSubmit' on 'HTMLFormElement': parameter 1 is not of type 'HTMLElement'.");
      if (!isSubmitButton(b)) throw new TypeError("Failed to execute 'requestSubmit' on 'HTMLFormElement': The specified element is not a submit button.");
      if (formOf(b) !== this) fail('NotFoundError', "Failed to execute 'requestSubmit' on 'HTMLFormElement': The specified element is not owned by this form element.");
    }
    K.requestSubmit(this, b || null);
  },
  reset() { resetForm(this, false); },
  checkValidity() { return validateControls(formControls(this)); },
  reportValidity() { return validateControls(formControls(this), true); },
  [Symbol.iterator]() { return this.elements[Symbol.iterator](); },
});
enumAttr(G.HTMLFormElement, 'method', 'method', ['get', 'post', 'dialog'], 'get');
enumAttr(G.HTMLFormElement, 'enctype', 'enctype', ['application/x-www-form-urlencoded', 'multipart/form-data', 'text/plain'], 'application/x-www-form-urlencoded');
enumAttr(G.HTMLFormElement, 'encoding', 'enctype', ['application/x-www-form-urlencoded', 'multipart/form-data', 'text/plain'], 'application/x-www-form-urlencoded');
enumAttr(G.HTMLFormElement, 'autocomplete', 'autocomplete', ['on', 'off'], 'on');
tokens(G.HTMLFormElement, 'relList', 'rel', ['noreferrer', 'noopener', 'opener']);

// -------------------------------------------- parts that are properties
const PAST = $.symbol('past names');
const IN_DOCUMENT = ['embed', 'form', 'iframe', 'img', 'object'];
const documentNamed = (d, k) => $.query(d, IN_DOCUMENT.join(), true).filter(e => {
  if ($.ns(e) !== 0) return false;
  const t = $.name(e), name = $.attr(e, 'name'), id = $.attr(e, 'id');
  return name === k || (id === k && (t === 'object' || (t === 'img' && !!name)));
});
// What a form, select or document has as its property k.
K.named = (n, k) => {
  if ($.kind(n) === 9) {
    const l = documentNamed(n, k);
    if (!l.length) return undefined;
    if (l.length > 1) return cached(n, 'named ' + k, () => collection(() => documentNamed(n, k)));
    return $.name(l[0]) === 'iframe' ? K.frameWindow(l[0]) : l[0];
  }
  const i = indexKey(k);
  if ($.name(n) === 'select') return i >= 0 ? optionsOf(n)[i] : undefined;
  const all = formControls(n).filter(c => c.type !== 'image');
  if (i >= 0) return all[i];
  let l = all.filter(c => $.attr(c, 'id') === k || $.attr(c, 'name') === k);
  if (!l.length) l = $.query($.root(n), 'img', true).filter(c => ($.attr(c, 'id') === k || $.attr(c, 'name') === k) && $.ns(c) === 0 && formOf(c) === n);
  const past = n[PAST] || hide(n, PAST, new Map());
  if (!l.length) { const c = past.get(k); if (c && formOf(c) === n) return c; past.delete(k); return undefined; }
  if (l.length > 1) return radioList(n, k);
  past.set(k, l[0]);
  return l[0];
};
K.namedSet = (n, k, v) => setOption(n, +k, v);
K.namedKeys = (n, shown) => {
  if ($.kind(n) === 9) return shown ? [] : namesIn($.query(n, IN_DOCUMENT.join(), true)).filter(k => documentNamed(n, k).length);
  if ($.name(n) === 'select') return optionsOf(n).map((_, i) => String(i));
  const all = formControls(n).filter(c => c.type !== 'image'), out = all.map((_, i) => String(i));
  return shown ? out : out.concat(namesIn(all));
};
