// ---------------------------------------------------------- stylesheets
// Style sheets as objects. A sheet's rules are read from its text when a page
// first asks for them; when the page changes them, their text becomes the
// sheet's text.

const { SELECT, supportsText, CSSStyleSheet, sheetOf, styleSheetsOf, syncAdopted, giveText, lowered, inspectSheets, scanBodyOffsets } = (() => {
// ---------------------------------------------------------- selectors
const SELECT = (() => {
const { tokenize, idText, strText, rawText, splitComma, low } = CSSV;
const CLASSES = new Set('active tool-form-active tool-submit-active any-link autofill blank buffering checked current default defined dir disabled empty enabled first-child first-of-type focus focus-visible focus-within fullscreen future has-slotted host hover in-range indeterminate invalid last-child last-of-type link local-link modal muted only-child only-of-type open optional out-of-range past paused picture-in-picture placeholder-shown playing popover-open read-only read-write required root scope seeking stalled state target target-current user-invalid user-valid valid visited volume-locked window-inactive xr-overlay active-view-transition -webkit-any-link -webkit-autofill -webkit-full-screen -internal-autofill-selected interest-source interest-target'.split(' '));
const ELEMENTS = new Set('after backdrop before column cue details-content file-selector-button first-letter first-line grammar-error marker placeholder scroll-marker scroll-marker-group search-text selection spelling-error target-text view-transition checkmark picker-icon interest-button'.split(' '));
const OLD = new Set(['before', 'after', 'first-line', 'first-letter']);
const NTH = new Set(['nth-child', 'nth-last-child', 'nth-of-type', 'nth-last-of-type', 'nth-col', 'nth-last-col']);
const isC = (t, v) => t && t.t === 'c' && t.v === v;
const nth = T => {
  // of S
  let of = '';
  const k = T.findIndex(t => t.t === 'i' && t.l === 'of');
  if (k > 0) { const s = list(T.slice(k + 1), {}); if (s === null) return null; of = ' of ' + s; T = T.slice(0, k); }
  const s = T.map((t, i) => (t.w && i ? ' ' : '') + (t.t === 'n' ? (t.sg && t.n >= 0 ? '+' : '') + t.n : t.t === 'd' ? (t.sg && t.n >= 0 ? '+' : '') + (t.int ? t.n : 'x') + t.u : t.t === 'i' ? t.l : t.t === 'c' ? t.v : 'x')).join('').trim().toLowerCase();
  if (s === 'even') return '2n' + of;
  if (s === 'odd') return '2n+1' + of;
  let m = /^[+-]?\d+$/.exec(s);
  if (m) return String(parseInt(s, 10)) + of;
  m = /^([+-]?\d*)n(?:\s*([+-])\s*(\d+))?$/.exec(s);
  if (!m) return null;
  const a = m[1] === '' || m[1] === '+' ? 1 : m[1] === '-' ? -1 : parseInt(m[1], 10), b = m[3] ? (m[2] === '-' ? -1 : 1) * parseInt(m[3], 10) : 0;
  if (a === 0) return String(b) + of;
  return (a === 1 ? 'n' : a === -1 ? '-n' : a + 'n') + (b > 0 ? '+' + b : b < 0 ? b : '') + of;
};
// Reads a compound from T[i]: [text, next, whether a pseudo-element ended it].
const compound = (T, i, o) => {
  let s = '', n = 0, pe = '', star = '';
  const first = i;
  const glue = t => t && (i === first || !t.w);
  for (;;) {
    const t = T[i];
    if (!t || (i > first && t.w)) break;
    if (t.t === 'i' || isC(t, '*') || (isC(t, '|') && T[i + 1] && !isC(T[i + 1], '|') && !T[i + 1].w)) {
      if (i !== first) return null;
      let ns = null, name = t;
      if (isC(t, '|')) { ns = ''; name = T[++i]; } else if (isC(T[i + 1], '|') && !T[i + 1].w && T[i + 2] && !T[i + 2].w && (T[i + 2].t === 'i' || isC(T[i + 2], '*'))) { ns = t.t === 'i' ? idText(t.v) : '*'; name = T[i + 2]; i += 2; }
      if (name.t !== 'i' && !isC(name, '*')) return null;
      if (ns !== null && ns !== '' && ns !== '*' && !(o.ns && o.ns.has(T[i - 2].v))) return null;
      const v = name.t === 'i' ? idText(name.v) : '*', pre = ns === null ? '' : ns === '*' && !(o.ns && o.ns.has('')) ? '' : ns + '|';
      if (v === '*' && pre === '') star = '*'; else s += pre + v;
      n++; i++;
      continue;
    }
    if (pe && t.t !== 'c') return null;
    if (t.t === 'h') { if (!t.id) return null; s += '#' + idText(t.v); n++; i++; continue; }
    if (isC(t, '.')) { const c = T[i + 1]; if (!c || c.t !== 'i' || c.w || pe) return null; s += '.' + idText(c.v); n++; i += 2; continue; }
    if (isC(t, '&')) { if (pe) return null; s += '&'; n++; i++; continue; }
    if (t.t === '[') { const a = attribute(t.a, o); if (a === null) return null; s += a; n++; i++; continue; }
    if (isC(t, ':')) {
      let c = T[i + 1], el = false, at = i + 2;
      if (isC(c, ':') && !c.w) { el = true; c = T[i + 2]; at = i + 3; }
      if (!c || c.w || (c.t !== 'i' && c.t !== 'f')) return null;
      const p = el || (c.t === 'i' && OLD.has(c.l)) ? pseudoElement(c, o) : pseudoClass(c, o, pe);
      if (p === null) return null;
      if (el || (c.t === 'i' && OLD.has(c.l))) {
        if (o.noPseudo) return null;
        if (pe) {
          const okPair = pe.startsWith('::part(') ? (!p.startsWith('::part(') && !p.startsWith('::slotted('))
            : pe.startsWith('::slotted(') ? /^::(before|after|marker|placeholder|file-selector-button|first-line|first-letter|selection|target-text|spelling-error|grammar-error|search-text|checkmark|picker-icon|picker\(|highlight\()/.test(p)
            : pe.startsWith('::picker(') ? /^::(picker\(|before|after|marker|placeholder|backdrop|first-line|first-letter|selection|target-text|spelling-error|grammar-error|search-text|highlight\()/.test(p)
            : (pe === '::before' || pe === '::after') ? (p === '::marker' || p === '::column')
            : (pe === '::column' || pe === '::before::column' || pe === '::after::column') ? p === '::scroll-marker'
            : pe === '::details-content' ? (p === '::before' || p === '::after')
            : false;
          if (!okPair) return null;
        }
        pe = p;
      }
      s += p; n++; i = at;
      continue;
    }
    break;
  }
  if (!n) return null;
  return [s === '' ? star : s, i, !!pe];
};
const attribute = (T, o) => {
  let i = 0, ns = '';
  if (isC(T[0], '|')) i = 1;
  else if ((T[0] && (T[0].t === 'i' || isC(T[0], '*'))) && isC(T[1], '|') && T[2] && T[2].t === 'i') { if (T[0].t === 'i' && !(o.ns && o.ns.has(T[0].v))) return null; ns = (T[0].t === 'i' ? idText(T[0].v) : '*') + '|'; i = 2; }
  const n = T[i++];
  if (!n || n.t !== 'i') return null;
  if (i === T.length) return `[${ns}${idText(n.v)}]`;
  let op = '';
  if (T[i].t === 'c' && '~|^$*'.includes(T[i].v)) { op = T[i].v; i++; if (!T[i] || T[i].w) return null; }
  if (!isC(T[i], '=')) return null;
  const v = T[++i];
  if (!v || (v.t !== 'i' && v.t !== 's')) return null;
  const f = T[++i];
  if (f && (f.t !== 'i' || !/^[is]$/.test(f.l) || T.length > i + 1)) return null;
  return `[${ns}${idText(n.v)}${op}=${strText(v.v)}${f ? ' ' + f.l : ''}]`;
};
const words = (T, min) => (T.length >= min && T.every(t => t.t === 'i') ? T.map(t => idText(t.v)).join(' ') : null);
const pseudoElement = (c, o) => {
  if (c.t === 'i') return ELEMENTS.has(c.l) || c.l.startsWith('-webkit-') || (c.l === 'slotted' && false) ? '::' + c.l : null;
  const one = () => { const r = compound(c.a, 0, { ...o, noPseudo: true, simple: true }); return r && r[1] === c.a.length ? r[0] : null; };
  let a = null;
  switch (c.l) {
    case 'slotted': case 'cue': a = one(); break;
    case 'part': a = words(c.a, 1); break;
    case 'highlight': a = c.a.length === 1 ? words(c.a, 1) : null; break;
    case 'picker': a = c.a.length === 1 && c.a[0].l === 'select' ? 'select' : null; break;
    case 'scroll-button': a = c.a.length === 1 ? (c.a[0].t === 'i' ? (/^(up|down|left|right|next|prev|(block|inline)-(start|end))$/.test(c.a[0].l) ? c.a[0].l : null) : isC(c.a[0], '*') ? '*' : null) : null; break;
    case 'view-transition-group': case 'view-transition-group-children': case 'view-transition-image-pair': case 'view-transition-old': case 'view-transition-new': {
      let i = 0; a = '';
      if (isC(c.a[0], '*')) { a = '*'; i = 1; } else if (c.a[0] && c.a[0].t === 'i') { if (/^(default|inherit|initial|unset|revert|revert-layer|none)$/.test(c.a[0].l) && c.a[0].l !== 'none') return null; a = idText(c.a[0].v); i = 1; }
      for (; i < c.a.length; i += 2) { if (!isC(c.a[i], '.') || !c.a[i + 1] || c.a[i + 1].t !== 'i' || c.a[i + 1].w) return null; a += '.' + idText(c.a[i + 1].v); }
      if (a === '') return null;
    }
  }
  return a === null ? null : `::${c.l}(${a})`;
};
// The pseudo-classes a pseudo-element may be in.
const AFTER_PE = (pe, l) => {
  const n = /^::([-\w]+)/.exec(pe)[1];
  if (n === 'part') return !/^(first|last|only|nth|empty$|root$|host|has$|slotted|scope$)/.test(l);
  if (n.startsWith('view-transition')) return l === 'only-child' && pe.includes('(');
  if (n === 'selection') return l === 'window-inactive';
  if (n === 'search-text') return l === 'current' || l === 'not';
  if (/^scroll-(marker|button)/.test(n)) return /^(hover|active|focus|focus-visible|focus-within|enabled|disabled|target-current|target-before|target-after)$/.test(l);
  if (n === 'picker' && l === 'popover-open') return false;
  return /^(-webkit-.*|file-selector-button|placeholder|details-content|picker|picker-icon|checkmark|cue)$/.test(n) && /^(hover|active|focus|focus-visible|focus-within|enabled|disabled|state|window-inactive|horizontal|vertical|is|where|not|past|future|popover-open|open)$/.test(l);
};
const pseudoClass = (c, o, pe) => {
  if (pe && !AFTER_PE(pe, c.l)) return null;
  if (c.t === 'i') { if (c.l === 'host' || CLASSES.has(c.l)) return c.l === 'state' ? null : c.l === 'dir' ? null : ':' + c.l; return null; }
  let a = null;
  const inner = { ...o, noPseudo: true };
  switch (c.l) {
    case 'is': case 'where': case '-webkit-any': case 'matches': a = forgiving(c.a, inner); if (c.l === 'matches') return null; break;
    case 'not': a = list(c.a, inner); break;
    case 'has': if (o.inHas) return null; a = list(c.a, { ...inner, relative: true, inHas: true }); break;
    case 'host': case 'host-context': { const r = compound(c.a, 0, { ...inner, simple: true }); a = r && r[1] === c.a.length ? r[0] : null; break; }
    case 'lang': { const p = splitComma(c.a); if (p.every(x => x.length === 1 && (x[0].t === 'i' || x[0].t === 's'))) a = p.map(x => (x[0].t === 'i' ? idText(x[0].v) : strText(x[0].v))).join(', '); break; }
    case 'dir': a = c.a.length === 1 && c.a[0].t === 'i' ? c.a[0].l : null; break;
    case 'state': case 'current': a = c.l === 'state' ? (c.a.length === 1 ? words(c.a, 1) : null) : pe === '::search-text' ? null : list(c.a, inner); break;
    case 'active-view-transition-type': { const p = splitComma(c.a); if (p.every(x => x.length === 1 && x[0].t === 'i')) a = p.map(x => idText(x[0].v)).join(', '); break; }
    case 'heading': { const p = splitComma(c.a); if (p.every(x => x.length === 1 && x[0].t === 'n' && x[0].int)) a = p.map(x => x[0].n).join(', '); break; }
    default: if (NTH.has(c.l)) a = nth(c.a);
  }
  return a === null ? null : `:${c.l}(${a})`;
};
const complex = (T, o) => {
  let i = 0, s = '', any = false;
  if (!T.length) return null;
  if (T[0].t === 'c' && '>+~'.includes(T[0].v)) { if (!o.relative && !o.nested) return null; s = T[0].v + ' '; i = 1; }
  for (;;) {
    const r = compound(T, i, o);
    if (!r) return null;
    s += r[0];
    any = true;
    i = r[1];
    if (i >= T.length) return s;
    if (r[2] || o.simple) return null;
    const t = T[i];
    if (t.t === 'c' && '>+~'.includes(t.v)) { s += ` ${t.v} `; i++; if (i >= T.length) return null; } else if (t.w) s += ' '; else return null;
  }
};
const list = (T, o) => {
  const out = [];
  for (const p of splitComma(T)) { const s = complex(p, o); if (s === null) return null; out.push(s); }
  return out.join(', ');
};
const forgiving = (T, o) => { if (!T.length) return ''; return splitComma(T).map(p => complex(p, o)).filter(s => s !== null).join(', '); };
return {
  // The canonical text of a selector list, or null when it's invalid.
  text(s, o = {}) { const T = tokenize(s); return T.some(t => t.t === '!') ? null : list(T, o); },
  complex: (s, o = {}) => complex(tokenize(s), o),
};
})();

// --------------------------------------------------- media and supports
const mediaQuery = T => {
  const IS = (t, w) => t && t.t === 'i' && t.l === w;
  const value = V => { let o = ''; V.forEach((t, i) => { const s = t.t === 'i' ? t.l : t.t === 'f' ? (t.l === 'random' ? CSSV.tokText(t) : CSSV.numeric(t, 'length') || CSSV.numeric(t, 'number') || CSSV.tokText(t)) : CSSV.tokText(t); o += s === '/' ? ' / ' : i && o && !o.endsWith(' ') ? ' ' + s : s; }); return o; };
  const feature = A => {
    const colon = A.findIndex(t => t.t === 'c' && t.v === ':');
    if (colon === 1 && A[0].t === 'i' && A.length > 2) return `(${A[0].l}: ${value(A.slice(2))})`;
    if (A.length === 1 && A[0].t === 'i') return `(${A[0].l})`;
    if (A.some(t => t.t === 'c' && '<>='.includes(t.v))) { let o = '', op = ''; const parts = []; let cur = []; for (let i = 0; i < A.length; i++) { const t = A[i]; if (t.t === 'c' && '<>='.includes(t.v)) { op = t.v; if (A[i + 1] && A[i + 1].t === 'c' && A[i + 1].v === '=' && !A[i + 1].w && t.v !== '=') { op += '='; i++; } parts.push(value(cur), op); cur = []; } else cur.push(t); } parts.push(value(cur)); if (parts.includes('')) return null; return `(${parts.join(' ')})`; }
    return null;
  };
  const inParens = t => {
    if (!t) return null;
    if (t.t === 'f') return CSSV.tokText(t);
    if (t.t !== '(') return null;
    if (!t.a.length) return null;
    if (t.a[0].t === '(' || t.a[0].t === 'f' || (IS(t.a[0], 'not') && t.a[1] && (t.a[1].t === '(' || t.a[1].t === 'f'))) { const c = condition(t.a); return c === null ? null : `(${c})`; }
    return feature(t.a) || `(${CSSV.rawText(t.a)})`;
  };
  const condition = A => {
    if (IS(A[0], 'not')) { const x = A.length === 2 ? inParens(A[1]) : null; return x === null ? null : `not ${x}`; }
    const out = [inParens(A[0])];
    let op = '';
    for (let i = 1; i < A.length; i += 2) { if (!IS(A[i], 'and') && !IS(A[i], 'or')) return null; if (op && op !== A[i].l) return null; op = A[i].l; out.push(op, inParens(A[i + 1])); }
    return out.includes(null) ? null : out.join(' ');
  };
  if (!T.length) return null;
  let i = 0, mod = '';
  if ((IS(T[0], 'not') || IS(T[0], 'only')) && T[1] && T[1].t === 'i') { mod = T[0].l + ' '; i = 1; }
  if (T[i].t !== 'i' || (IS(T[i], 'not'))) return condition(T);
  const type = T[i].l;
  if (/^(and|or|not|only|layer)$/.test(type)) return null;
  i++;
  if (i === T.length) return mod + (mod || type !== 'all' ? CSSV.idText(T[i - 1].v.toLowerCase()) : 'all');
  if (!IS(T[i], 'and')) return null;
  const rest = T.slice(i + 1);
  if (rest.some(t => IS(t, 'or'))) return null;
  const c = rest.length ? condition(rest) : null;
  if (c === null) return null;
  return type === 'all' && !mod ? c : `${mod}${CSSV.idText(type)} and ${c}`;
};
const mediaQueries = text => { if (!text.trim()) return []; const T = CSSV.tokenize(text); return CSSV.splitComma(T).map(q => (q.some(t => t.t === '!') ? null : mediaQuery(q)) || 'not all'); };
K.mediaText = text => mediaQueries(text).join(', ');
const ML = $.symbol('media list');
const mlBrand = o => { if (!o || !o[ML]) throw new TypeError("Illegal invocation"); return o[ML]; };
class MediaList {
  constructor() { illegal(); }
  get length() { return mlBrand(this).get().length; }
  get mediaText() { return mlBrand(this).get().join(', '); }
  set mediaText(v) { mlBrand(this).set(mediaQueries(v === null ? '' : str(v))); }
  item(i) { need(1, arguments, "'item' on 'MediaList'"); const v = mlBrand(this).get()[toULong(i)]; return v === undefined ? null : v; }
  appendMedium(m) { need(1, arguments, "'appendMedium' on 'MediaList'"); const ml = mlBrand(this), q = mediaQueries(str(m)); if (q.length !== 1) return; const l = ml.get(); if (!l.includes(q[0])) ml.set([...l, q[0]]); }
  deleteMedium(m) { need(1, arguments, "'deleteMedium' on 'MediaList'"); const ml = mlBrand(this), q = mediaQueries(str(m))[0], l = ml.get(); if (!l.includes(q)) fail('NotFoundError', `Failed to execute 'deleteMedium' on 'MediaList': Failed to delete '${m}'.`); ml.set(l.filter(x => x !== q)); }
  toString() { return mlBrand(this).get().join(', '); }
}
hide(MediaList.prototype, Symbol.iterator, Array.prototype[Symbol.iterator]);
tag(MediaList, 'MediaList');
const indexed = (o, items) => new Proxy(o, {
  get(t, k) { const i = indexKey(k); return i >= 0 ? items()[i] : Reflect.get(t, k, t); },
  has(t, k) { const i = indexKey(k); return i >= 0 ? i < items().length : k in t; },
  ownKeys(t) { return [...items().keys()].map(String).concat(Reflect.ownKeys(t)); },
  set(t, k, v) { return indexKey(k) >= 0 ? false : Reflect.set(t, k, v, t); },
  getOwnPropertyDescriptor(t, k) { const i = indexKey(k), l = i >= 0 ? items() : null; return l ? (i < l.length ? { value: l[i], enumerable: true, configurable: true, writable: false } : undefined) : Reflect.getOwnPropertyDescriptor(t, k); },
});
const mediaList = (text, changed) => { let l = mediaQueries(text); const o = Object.create(MediaList.prototype); hide(o, ML, { get: () => l, set(v) { l = v; if (changed) changed(); } }); return indexed(o, () => l); };
// CSS.supports(condition)
const ODD_PSEUDO = /::-webkit-(?!(?:scrollbar|slider|file-upload-button|inner-spin-button|outer-spin-button|calendar-picker-indicator|search|details-marker|progress|meter|input-placeholder|resizer|media|datetime|date-and-time|color-swatch|textfield|text-fill|clear-button|box))/i;
const supportsText = (text, rule) => {
  const IS = (t, w) => t && t.t === 'i' && t.l === w;
  const src = T => text.slice(T[0].s, T[T.length - 1].e);
  const decl = T => {
    if (T.length < 2 || T[0].t !== 'i' || T[1].t !== 'c' || T[1].v !== ':') return null;
    if (T.length === 2) return /^--./.test(T[0].v);
    const val = src(T.slice(2)).replace(/!\s*important\s*$/i, '');
    if (typeof rule === 'string') {
      const am = /\battr\(\s*([-\w]+)\|/gi;
      let m2;
      while ((m2 = am.exec(val))) {
        if (!new RegExp(`@namespace\\s+${m2[1]}\\s`, 'i').test(rule)) return false;
      }
    }
    return CSSP.parse(T[0].v.startsWith('--') ? T[0].v : T[0].l, val) !== null;
  };
  const one = t => {
    if (!t) return null;
    if (t.t === '(') { if (!t.a.length) return null; const d = decl(t.a); return d === null ? (t.a[0].t === '(' || t.a[0].t === 'f' || IS(t.a[0], 'not') ? cond(t.a) : false) : d; }
    if (t.t !== 'f') return null;
    if (t.l === 'selector') { const s = t.a.length ? src(t.a) : ''; if (ODD_PSEUDO.test(s)) return false; const q = /([-\w]+)\|[-\w*]/.exec(s.replace(/\[[^\]]*\]/g, '')); if (q && !(typeof rule === 'string' && new RegExp(`@namespace\\s+${q[1]}\\s`, 'i').test(rule))) return false; if (q) return true; }
    if (t.l === 'selector') return t.a.length ? SELECT.text(src(t.a).replace(/:(is|where)\(/gi, ":not(")) !== null && !t.a.some(x => x.t === 'c' && x.v === ',' ) : false;
    if (t.l === 'font-tech') return t.a.length === 1 && /^(features-opentype|color-colrv0|variations|color-svg|features-aat)$/.test(t.a[0].l);
    if (t.l === 'font-format') return t.a.length === 1 && /^(opentype|truetype|woff)$/.test(t.a[0].l);
    if (t.l === 'named-feature') return t.a.length === 1 && t.a[0].t === 'i' && t.a[0].l === 'single-axis-scroll-container';
    if (t.l === 'at-rule') return t.a.length >= 1 && t.a[0].t === '@' && /^(media|supports|import|font-face|keyframes|layer|namespace|page|container|property|function)$/.test(t.a[0].l);
    return false;
  };
  const cond = T => {
    if (IS(T[0], 'not')) { if (T.length !== 2) return null; const v = one(T[1]); return v === null ? null : !v; }
    let v = one(T[0]), op = '';
    for (let i = 1; i < T.length; i += 2) {
      if ((!IS(T[i], 'and') && !IS(T[i], 'or')) || (op && op !== T[i].l) || !T[i].w) return null;
      op = T[i].l;
      const x = one(T[i + 1]);
      if (x === null || v === null) return null;
      v = op === 'and' ? v && x : v || x;
    }
    return v;
  };
  const T = CSSV.tokenize(text);
  if (!T.length) return false;
  const d = rule ? null : decl(T);
  return d !== null ? d : cond(T) === true;
};

// -------------------------------------------------------------- rules
const RU = $.symbol('rule'); // {sheet, parent, …} of a rule
class CSSRuleList {
  constructor() { illegal(); }
  get length() { return this[RU]().length; }
  item(i) { need(1, arguments, "'item' on 'CSSRuleList'"); return this[RU]()[toULong(i)] || null; }
}
hide(CSSRuleList.prototype, Symbol.iterator, Array.prototype[Symbol.iterator]);
tag(CSSRuleList, 'CSSRuleList');
const cssRulesOf = items => { const o = Object.create(CSSRuleList.prototype); hide(o, RU, items); return indexed(o, items); };
class CSSRule {
  constructor() { illegal(); }
  get cssText() { return this[RU].text(); }
  set cssText(v) { if (!this[RU]) throw new TypeError('Illegal invocation'); }
  get parentRule() { return this[RU].parent; }
  get parentStyleSheet() { return sheetOfRule(this); }
  get type() { return this[RU].type || 0; }
}
const TYPES = { STYLE_RULE: 1, CHARSET_RULE: 2, IMPORT_RULE: 3, MEDIA_RULE: 4, FONT_FACE_RULE: 5, PAGE_RULE: 6, KEYFRAMES_RULE: 7, KEYFRAME_RULE: 8, MARGIN_RULE: 9, NAMESPACE_RULE: 10, COUNTER_STYLE_RULE: 11, SUPPORTS_RULE: 12, FONT_FEATURE_VALUES_RULE: 14 };
for (const k in TYPES) for (const o of [CSSRule, CSSRule.prototype]) Object.defineProperty(o, k, { value: TYPES[k], enumerable: true });
tag(CSSRule, 'CSSRule');
const sheetOfRule = r => { let u = r; while (u[RU].parent) u = u[RU].parent; return u[RU].gone ? null : u[RU].sheet; };
const ruleChanged = r => { const s = sheetOfRule(r); if (s) sheetChanged(s); };
const block = (head, lines) => (lines.length ? `${head} {\n${lines.map(l => '  ' + l.replace(/\n/g, '\n  ')).join('\n')}\n}` : `${head} {\n}`);
const inserting = (rules, text, i, make) => {
  if (i > rules.length) fail('IndexSizeError', `Failed to execute 'insertRule': The index provided (${i}) is larger than the maximum index (${rules.length}).`);
  const r = make(str(text));
  if (!r) fail('SyntaxError', `Failed to execute 'insertRule': Failed to parse the rule '${text}'.`);
  rules.splice(i, 0, r);
  return i;
};
const deleting = (rules, i) => { if (i >= rules.length) fail('IndexSizeError', `Failed to execute 'deleteRule': The index provided (${i}) is larger than the maximum index (${rules.length - 1}).`); hide(rules[i], RU, { ...rules[i][RU], gone: true, parent: null }); rules.splice(i, 1); };
const groupOf = { get cssRules() { const d = this[RU]; return d.list || (d.list = cssRulesOf(() => d.rules)); }, insertRule(t, i = 0) { need(1, arguments, "'insertRule' on 'CSSGroupingRule'"); const d = this[RU]; if (/^\s*@(import|namespace)\b/i.test(str(t))) fail('HierarchyRequestError', "Failed to execute 'insertRule' on 'CSSGroupingRule': This rule can't be in a group."); inserting(d.rules, t, toULong(i), s => oneRule(s, this)); ruleChanged(this); return toULong(i); }, deleteRule(i) { need(1, arguments, "'deleteRule' on 'CSSGroupingRule'"); deleting(this[RU].rules, toULong(i)); ruleChanged(this); } };
const mix = (C, o) => { for (const k of Object.keys(o)) mixMember(C, k, { ...Object.getOwnPropertyDescriptor(o, k), enumerable: true }); return C; };
class CSSGroupingRule extends CSSRule {}
mix(CSSGroupingRule, groupOf);
tag(CSSGroupingRule, 'CSSGroupingRule');
class CSSStyleRule extends CSSGroupingRule {
  get selectorText() { return this[RU].sel; }
  set selectorText(v) { const s = SELECT.text(str(v), { nested: !!this[RU].parent, ns: namespaces(this) }); if (s !== null) { this[RU].sel = s; ruleChanged(this); } }
  get style() { return this[RU].style(); }
  set style(v) { Reflect.set(this.style, 'cssText', v); }
  get styleMap() { const d = this[RU]; return d.map2 || (d.map2 = declaredMap(() => d.decls, () => ruleChanged(this))); }
}
tag(CSSStyleRule, 'CSSStyleRule');
class CSSConditionRule extends CSSGroupingRule { get conditionText() { return this[RU].cond(); } }
tag(CSSConditionRule, 'CSSConditionRule');
class CSSMediaRule extends CSSConditionRule { get media() { return this[RU].media; } set media(v) { Reflect.set(this.media, 'mediaText', v); } get matches() { return $.media(this[RU].media.mediaText); } }
tag(CSSMediaRule, 'CSSMediaRule');
class CSSSupportsRule extends CSSConditionRule { get matches() { return supportsText(this[RU].cond()); } }
tag(CSSSupportsRule, 'CSSSupportsRule');
class CSSContainerRule extends CSSConditionRule { get containerName() { return this[RU].cname; } get containerQuery() { return this[RU].query; } }
tag(CSSContainerRule, 'CSSContainerRule');
class CSSLayerBlockRule extends CSSGroupingRule { get name() { return this[RU].name; } }
tag(CSSLayerBlockRule, 'CSSLayerBlockRule');
class CSSLayerStatementRule extends CSSRule { get nameList() { return Object.freeze(this[RU].names.slice()); } }
tag(CSSLayerStatementRule, 'CSSLayerStatementRule');
class CSSScopeRule extends CSSGroupingRule { get start() { return this[RU].start; } get end() { return this[RU].end; } }
tag(CSSScopeRule, 'CSSScopeRule');
class CSSStartingStyleRule extends CSSGroupingRule {}
tag(CSSStartingStyleRule, 'CSSStartingStyleRule');
class CSSNestedDeclarations extends CSSRule { get style() { return this[RU].style(); } set style(v) { this[RU].style().cssText = v; } }
tag(CSSNestedDeclarations, 'CSSNestedDeclarations');
class CSSKeyframesRule extends CSSRule {
  get name() { return this[RU].name; }
  set name(v) { this[RU].name = str(v); ruleChanged(this); }
  get cssRules() { return groupOfRules(this); }
  get length() { return this[RU].rules.length; }
  appendRule(t) {
    if (!(this instanceof CSSKeyframesRule) || !this[RU]) illegal();
    need(1, arguments, "'appendRule' on 'CSSKeyframesRule'");
    const r = keyframe(str(t), this); if (r) { this[RU].rules.push(r); ruleChanged(this); } }
  findRule(k) {
    if (!(this instanceof CSSKeyframesRule) || !this[RU]) illegal();
    need(1, arguments, "'findRule' on 'CSSKeyframesRule'");
    const s = keySelector(str(k)); return this[RU].rules.filter(r => r[RU].key === s).pop() || null; }
  deleteRule(k) {
    if (!(this instanceof CSSKeyframesRule) || !this[RU]) illegal();
    need(1, arguments, "'deleteRule' on 'CSSKeyframesRule'");
    const s = keySelector(str(k)), l = this[RU].rules; for (let i = l.length - 1; i >= 0; i--) if (l[i][RU].key === s) { l.splice(i, 1); ruleChanged(this); return; } }
}
const groupOfRules = r => { const d = r[RU]; return d.list || (d.list = cssRulesOf(() => d.rules)); };
tag(CSSKeyframesRule, 'CSSKeyframesRule');
class CSSKeyframeRule extends CSSRule { get keyText() { return this[RU].key; } set keyText(v) { if (!(this instanceof CSSKeyframeRule) || !this[RU]) illegal(); const s = keySelector(str(v)); if (s === null) fail('SyntaxError', `Failed to set the 'keyText' property on 'CSSKeyframeRule': The key '${v}' is invalid and cannot be parsed`); this[RU].key = s; ruleChanged(this); } get style() { return this[RU].style(); } set style(v) { this[RU].style().cssText = v; } }
tag(CSSKeyframeRule, 'CSSKeyframeRule');
class CSSFontFaceRule extends CSSRule { get style() { return this[RU].style(); } set style(v) { this[RU].style().cssText = v; } }
tag(CSSFontFaceRule, 'CSSFontFaceRule');
class CSSPageDescriptors extends CSSStyleDeclaration {}
for (const name of ['margin', 'marginTop', 'marginRight', 'marginBottom', 'marginLeft', 'margin-top', 'margin-right', 'margin-bottom', 'margin-left', 'size', 'pageOrientation', 'page-orientation', 'marks', 'bleed']) {
  const prop = name.replace(/[A-Z]/g, c => '-' + c.toLowerCase());
  Object.defineProperty(CSSPageDescriptors.prototype, name, {
    configurable: true, enumerable: true,
    get() { return this[SD].get(prop); },
    set(v) { this[SD].set(prop, v === null ? '' : str(v), false); },
  });
}
tag(CSSPageDescriptors, 'CSSPageDescriptors');
class CSSPageRule extends CSSGroupingRule { get selectorText() { return this[RU].sel; } set selectorText(v) { const s = pageSelector(str(v)); if (s !== null) { this[RU].sel = s; ruleChanged(this); } } get style() { return this[RU].style(); } set style(v) { this[RU].style().cssText = v; } }
tag(CSSPageRule, 'CSSPageRule');
class CSSMarginRule extends CSSRule { get name() { return this[RU].name; } get style() { return this[RU].style(); } set style(v) { this[RU].style().cssText = v; } }
tag(CSSMarginRule, 'CSSMarginRule');
class CSSImportRule extends CSSRule {
  get href() { return this[RU].href; }
  get media() { return this[RU].media; }
  set media(v) { Reflect.set(this.media, 'mediaText', v); }
  get styleSheet() {
    const d = this[RU];
    if (d.supports !== null && !supportsText(d.supports)) return null;
    if (!d.imported) {
      const s = Object.create(CSSStyleSheet.prototype);
      const parent = sheetOfRule(this);
      let href = null;
      try { href = new URL(d.href, parent?.href || K.baseURL()).href; } catch {}
      hide(s, SH, { owner: null, rule: this, href, text: '', src: null, rules: null, disabled: false, made: false, media: this.media });
      d.imported = s;
    }
    return d.imported;
  }
  get layerName() { return this[RU].layer; }
  get supportsText() { return this[RU].supports; }
}
tag(CSSImportRule, 'CSSImportRule');
class CSSNamespaceRule extends CSSRule { get namespaceURI() { return this[RU].uri; } get prefix() { return this[RU].prefix; } }
tag(CSSNamespaceRule, 'CSSNamespaceRule');
class CSSPropertyRule extends CSSRule { get name() { return this[RU].name; } get syntax() { return this[RU].get('syntax'); } get inherits() { return this[RU].get('inherits'); } get initialValue() { return this[RU].get('initial-value'); } }
tag(CSSPropertyRule, 'CSSPropertyRule');
class CSSCounterStyleRule extends CSSRule { get name() { return this[RU].name; } set name(v) { v = str(v); const t = CSSV.tokenize(v); if (t.length === 1 && t[0].t === 'i' && counterName(t[0])) { this[RU].name = t[0].v; ruleChanged(this); } } }
for (const k of ['system', 'symbols', 'additive-symbols', 'negative', 'prefix', 'suffix', 'range', 'pad', 'speak-as', 'fallback']) { const p = k.replace(/-(.)/g, (m, c) => c.toUpperCase()); Object.defineProperty(CSSCounterStyleRule.prototype, p, { ...Object.getOwnPropertyDescriptor({ get [p]() { return this[RU].decls.get(k) || ''; }, set [p](v) { const d = this[RU]; if (!d) throw new TypeError('Illegal invocation'); const s = descriptor('counter-style', k, str(v)); if (s !== null) { d.decls.set(k, s); ruleChanged(this); } } }, p), enumerable: true }); }
tag(CSSCounterStyleRule, 'CSSCounterStyleRule');
class CSSFontPaletteValuesRule extends CSSRule { get name() { return this[RU].name; } get fontFamily() { return this[RU].decls.get('font-family') || ''; } get basePalette() { return this[RU].decls.get('base-palette') || ''; } get overrideColors() { return this[RU].decls.get('override-colors') || ''; } }
tag(CSSFontPaletteValuesRule, 'CSSFontPaletteValuesRule');
const FEATURES = { annotation: 'annotation', ornaments: 'ornaments', stylistic: 'stylistic', swash: 'swash', styleset: 'styleset', 'character-variant': 'characterVariant', 'historical-forms': 'historicalForms' };
const FV = $.symbol('feature values');
class CSSFontFeatureValuesMap {
  constructor() { illegal(); }
  get size() { return this[FV].size; }
  get(k) { return this[FV].get(str(k)); }
  has(k) { return this[FV].has(str(k)); }
  set(k, v) { this[FV].set(str(k), (v !== null && typeof v === 'object' ? [...v] : [v]).map(x => x >>> 0)); return this; }
  delete(k) { return this[FV].delete(str(k)); }
  clear() { this[FV].clear(); }
  entries() { return this[FV].entries(); }
  keys() { return this[FV].keys(); }
  values() { return this[FV].values(); }
  forEach(f, self) { this[FV].forEach((v, k) => f.call(self, v, k, this)); }
}
hide(CSSFontFeatureValuesMap.prototype, Symbol.iterator, CSSFontFeatureValuesMap.prototype.entries);
tag(CSSFontFeatureValuesMap, 'CSSFontFeatureValuesMap');
class CSSFontFeatureValuesRule extends CSSRule { get fontFamily() { return this[RU].family; } set fontFamily(v) { this[RU].family = str(v); } }
for (const k in FEATURES) Object.defineProperty(CSSFontFeatureValuesRule.prototype, FEATURES[k], { get() { return this[RU].maps[k]; }, enumerable: true, configurable: true });
tag(CSSFontFeatureValuesRule, 'CSSFontFeatureValuesRule');
// What @position-try takes, with each side and size also in its logical forms.
const TRY_NAMES = ['position-anchor', 'position-area', 'place-self', 'align-self', 'justify-self', 'inset', 'margin'];
for (const side of ['top', 'right', 'bottom', 'left', 'block', 'block-start', 'block-end', 'inline', 'inline-start', 'inline-end'])
  TRY_NAMES.push(/^[bi][ln]/.test(side) ? `inset-${side}` : side, `margin-${side}`);
for (const size of ['width', 'height', 'block-size', 'inline-size']) TRY_NAMES.push(size, `min-${size}`, `max-${size}`);
const TRY_SET = new Set(TRY_NAMES);
class CSSPositionTryDescriptors extends CSSStyleDeclaration {}
for (const prop of TRY_NAMES) for (const name of new Set([prop.replace(/-(.)/g, (_, c) => c.toUpperCase()), prop]))
  Object.defineProperty(CSSPositionTryDescriptors.prototype, name, {
    configurable: true, enumerable: true,
    get() { return this[SD].get(prop); },
    set(v) { this[SD].set(prop, v === null ? '' : str(v), false); },
  });
tag(CSSPositionTryDescriptors, 'CSSPositionTryDescriptors');
class CSSPositionTryRule extends CSSRule { get name() { return this[RU].name; } get style() { return this[RU].style(); } set style(v) { this[RU].style().cssText = v; } }
tag(CSSPositionTryRule, 'CSSPositionTryRule');
class CSSViewTransitionRule extends CSSRule { get navigation() { return this[RU].decls.get('navigation') || ''; } get types() { const v = this[RU].decls.get('types'); return Object.freeze(v && v !== 'none' ? CSSV.tokenize(v).filter(t => t.t === 'i').map(t => t.v) : []); } }
tag(CSSViewTransitionRule, 'CSSViewTransitionRule');
class CSSFontFaceDescriptors extends CSSStyleDeclaration {}
tag(CSSFontFaceDescriptors, 'CSSFontFaceDescriptors');
class CSSFunctionDescriptors extends CSSStyleDeclaration {
  get result() { return this.getPropertyValue('result'); }
  set result(v) { this.setProperty('result', str(v)); }
}
tag(CSSFunctionDescriptors, 'CSSFunctionDescriptors');
class CSSFunctionDeclarations extends CSSRule {
  get style() { return this[RU].style(); }
  set style(v) { this[RU].style().cssText = v; }
}
tag(CSSFunctionDeclarations, 'CSSFunctionDeclarations');
class CSSFunctionRule extends CSSGroupingRule {
  get name() { return this[RU].name; }
  get returnType() { return this[RU].returnType; }
  getParameters() { return this[RU].params.map(p => (p.defaultValue !== undefined ? { name: p.name, type: p.type, defaultValue: p.defaultValue } : { name: p.name, type: p.type })); }
}
tag(CSSFunctionRule, 'CSSFunctionRule');

const newRule = (C, data) => { const r = Object.create(C.prototype); hide(r, RU, data); return r; };
// The declarations of a rule: read when wanted.
const BARRED = [[() => CSSKeyframeRule, /^animation-(?!timing-function|composition)/], [() => CSSPageRule, /^(?:transform|animation-.*)$/]];
const declared = (r, map, C, own) => { const d = r[RU]; d.decls = map; let s = null; d.style = () => s || (s = makeStyle(blockData(() => d.decls, m => { for (const [c, p] of BARRED) if (r instanceof c()) for (const n of [...m.keys()]) if (p.test(n)) m.delete(n); d.decls = m; ruleChanged(r); }, { rule: r, ...own }), C)); };
const namespaces = r => { const s = r && (r instanceof CSSStyleSheet ? r : sheetOfRule(r)), set = new Map(); if (s) for (const x of s[SH].rules || []) if (x instanceof CSSNamespaceRule) set.set(x[RU].prefix, x[RU].uri); return set; };
// Splits text into statements: [prelude, block or null] each.
const statements = (text, each) => {
  const n = text.length;
  let i = 0;
  while (i < n) {
    const c = text[i];
    if (c === ' ' || c === '\n' || c === '\t' || c === '\r' || c === '\f') { i++; continue; }
    if (c === '/' && text[i + 1] === '*') { const e = text.indexOf('*/', i + 2); i = e < 0 ? n : e + 2; continue; }
    if (text.startsWith('<!--', i)) { i += 4; continue; }
    if (text.startsWith('-->', i)) { i += 3; continue; }
    const s = i, at = c === '@';
    let d = 0, body = null;
    for (; i < n; i++) {
      const x = text[i];
      if (x === '\\') { i++; continue; }
      if (x === '"' || x === "'") { for (i++; i < n && text[i] !== x && text[i] !== '\n'; i++) if (text[i] === '\\') i++; continue; }
      if (x === '/' && text[i + 1] === '*') { const e = text.indexOf('*/', i + 2); i = e < 0 ? n : e + 1; continue; }
      if (x === '(' || x === '[') d++; else if (x === ')' || x === ']') { if (d) d--; } else if (x === ';' && at && !d) break;
      else if (x === '{' && !d) break;
    }
    if (text[i] === '{') { const e = DECLS.blockEnd(text, i); body = text.slice(i + 1, e); const head = text.slice(s, i); i = e + 1; each(head, body); } else { each(text.slice(s, i), null); i++; }
  }
};
const rulesFrom = (text, parent, sheet) => { const out = []; statements(text, (head, body) => { const r = makeRule(head, body, parent, sheet, out); if (r) out.push(r); }); return out; };
// One rule of the text, or null.
const oneRule = (text, parent, sheet) => {
  let r = null, n = 0;
  statements(text, (head, body) => { n++; r = makeRule(head, body, parent, sheet, null); });
  if (n === 1 && r) return r;
  if (parent && n <= 1 && inStyle(parent)) { const map = DECLS.read(text); if (map.size) return nestedDecls(map, parent); }
  return null;
};
const inStyle = p => { for (; p; p = p[RU].parent) if (p instanceof CSSStyleRule || p instanceof CSSScopeRule) return true; return false; };
const inFunction = p => { for (; p; p = p[RU].parent) if (p instanceof CSSFunctionRule) return true; return false; };
const fnDescClean = map => {
  const out = new Map();
  for (const [k, v] of map) if (!v.imp && (k === 'result' || k.startsWith('--'))) out.set(k, v);
  return out;
};
const fnDescRead = text => {
  const out = new Map();
  DECLS.split(text, (n, v, imp) => {
    if (imp) return;
    const key = n.startsWith('--') ? n : lc(n);
    if (key !== 'result' && !key.startsWith('--')) return;
    const val = CSSP.customText(v);
    if (val === null) return;
    out.delete(key);
    out.set(key, { v: val, imp: false, from: null });
  });
  return out;
};
const fnDeclsRule = (map, parent) => {
  const r = newRule(CSSFunctionDeclarations, { parent, sheet: null, decls: map, text() { return [...this.decls].map(([k, v]) => `${k.startsWith('--') ? CSSV.idText(k) : k}: ${v.v};`).join(' '); } });
  const d = r[RU];
  let s = null;
  const name = k => { const n = k.startsWith('--') ? k : kebab(k); return n === 'result' || n.startsWith('--') ? n : null; };
  d.style = () => s || (s = makeStyle({
    rule: r, name, names: () => [...d.decls.keys()],
    get: p => d.decls.get(p)?.v || '',
    priority: () => '',
    text: () => [...d.decls].map(([k, v]) => `${k.startsWith('--') ? CSSV.idText(k) : k}: ${v.v};`).join(' '),
    set(p, v, imp) {
      if (imp) return;
      if (v === '') { if (!d.decls.delete(p)) return; }
      else { const x = CSSP.customText(v); if (x === null) return; d.decls.delete(p); d.decls.set(p, { v: x, imp: false, from: null }); }
      ruleChanged(r);
    },
    setText(t) { d.decls = fnDescRead(t); ruleChanged(r); },
  }, CSSFunctionDescriptors));
  return r;
};
const funcBody = (r, text) => {
  const rules = [];
  let map = new Map();
  const flush = () => { if (map.size) { rules.push(fnDeclsRule(map, r)); map = new Map(); } };
  DECLS.split(text, (n, v, imp) => {
    if (imp) return;
    const key = n.startsWith('--') ? n : lc(n);
    if (key !== 'result' && !key.startsWith('--')) return;
    const val = CSSP.customText(v);
    if (val === null) return;
    map.delete(key);
    map.set(key, { v: val, imp: false, from: null });
  }, (head, body) => {
    const x = makeRule(head.trim(), body, r, null, rules);
    if (!x) return;
    flush();
    rules.push(x);
  });
  flush();
  r[RU].rules = rules;
};
const nestedDecls = (map, parent) => { const r = newRule(CSSNestedDeclarations, { parent, sheet: null, text() { return DECLS.lines(this.decls).join(' '); } }); declared(r, map); return r; };
// What a style rule (or a grouping rule inside one) holds: its own
// declarations, then rules.
const nestedBody = (r, text, own) => {
  const rules = [], isPage = r instanceof CSSPageRule;
  let map = new Map(), first = own;
  const done = () => { if (first) { declared(r, map, isPage ? CSSPageDescriptors : CSSStyleProperties); } else if (map.size) rules.push(nestedDecls(map, r)); first = false; map = new Map(); };
  DECLS.split(text, (n, v, imp) => {
    if (isPage) {
      if (needsTree(CSSV.tokenize(v))) return;
      if (n === 'size') {
        const t = pageSize(v);
        if (t) { map.delete(n); map.set(n, { v:t, imp, from:null }); }
        return;
      }
      if (n === 'page-orientation') {
        const t = lc(v.trim());
        if (t === 'upright' || t === 'rotate-left' || t === 'rotate-right') { map.delete(n); map.set(n, { v:t, imp, from:null }); }
        return;
      }
    }
    DECLS.declare(map, n, v, imp, true,true);
  }, (head, body) => {
    const x = makeRule(head.trim(), body, r, null, rules);
    if (!x) return;
    if (!isPage && (first || map.size)) done();
    rules.push(x);
  });
  if (first || map.size) done();
  r[RU].rules = rules;
};
// The size a page is to have, or null.
const pageSize = v => {
  const t = CSSP.splitTop(lc(v.trim())), way = t.findIndex(x => /^(landscape|portrait)$/.test(x));
  if (t.length === 1 && t[0] === 'auto') return 'auto';
  if (t.length > 2 || !t.length) return null;
  if (way >= 0) { const o = t[1 - way]; if (o === undefined) return t[0]; return /^(a[345]|b[45]|jis-b[45]|letter|legal|ledger)$/.test(o) ? (t[way] === 'portrait' ? o : `${o} ${t[way]}`) : null; }
  if (t.length === 1 && /^(a[345]|b[45]|jis-b[45]|letter|legal|ledger)$/.test(t[0])) return t[0];
  return t.every(x => /^\+?(\d*\.)?\d+(px|in|cm|mm|q|pt|pc|em|rem)$/.test(x)) ? (t[0] === t[1] ? t[0] : t.join(' ')) : null;
};
const styleText2 = d => { if (d.rules && d.rules.length && d.rules.every(r => r instanceof G.CSSMarginRule)) return ` { ${[...DECLS.lines(d.decls), ...d.rules.map(r => r.cssText)].join(' ')} }`;
  const l = DECLS.lines(d.decls); if (!d.rules || !d.rules.length) return l.length ? ` { ${l.join(' ')} }` : ' { }'; return block('', [...(l.length ? [l.join(' ')] : []), ...d.rules.map(r => r.cssText)]); };
const groupText = head => function () { return block(head(this), this.rules.map(r => r.cssText)); };
const keySelector = s => { const out = []; for (const p of s.split(',')) { const t = lc(p.trim()); if (t === 'from') out.push('0%'); else if (t === 'to') out.push('100%'); else { const m = /^(?:(cover|contain|entry|exit|entry-crossing|exit-crossing)\s+)?([+-]?[\d.]+(?:e[+-]?\d+)?)%$/.exec(t); if (!m || (!m[1] && (+m[2] < 0 || +m[2] > 100))) return null; out.push((m[1] ? m[1] + ' ' : '') + CSSV.numText(+m[2]) + '%'); } } return out.join(', '); };
const keyframe = (text, parent) => { let r = null; statements(text, (head, body) => { r = body === null ? null : keyframeRule(head, body, parent); }); return r; };
const keyframeRule = (head, body, parent) => {
  const key = keySelector(DECLS.strip(head));
  if (key === null) return null;
  const r = newRule(CSSKeyframeRule, { parent, type: 8, key, text() { const l = DECLS.lines(this.decls); return l.length ? `${this.key} { ${l.join(' ')} }` : `${this.key} { }`; } }), map = new Map();
  DECLS.split(body, (n, v, imp) => { if (!imp) DECLS.declare(map, n, v, false, true); });
  for (const n of [...map.keys()]) if (/^animation-(?!timing-function|composition)/.test(n)) map.delete(n);
  declared(r, map);
  return r;
};
const PAGES = /^(?:first|left|right|blank)$/;
const pageSelector = s => { const T = CSSV.tokenize(s); if (!T.length) return ''; const out = []; for (const p of CSSV.splitComma(T)) { let o = '', i = 0; if (!p.length) return null; if (p[0].t === 'i') { if (p[0].v.startsWith('--')) return null; o = CSSV.idText(p[0].v); i = 1; } for (; i < p.length; i += 2) { if (p[i].t !== 'c' || p[i].v !== ':' || !p[i + 1] || p[i + 1].t !== 'i' || !PAGES.test(p[i + 1].l) || p[i + 1].w || (i && p[i].w)) return null; o += ':' + p[i + 1].l; } out.push(o); } return out.join(', '); };
const counterName = t => !/^(none|decimal|disc|square|circle|disclosure-open|disclosure-closed|initial|inherit|unset|revert|revert-layer|default)$/.test(t.l);
const FACE = { 'font-family': '<family-string> | <family-idents>', src: '<any>', 'font-style': 'auto | normal | italic | oblique <angle0>{0,2}', 'font-weight': 'auto | [ normal | bold | <number [1,1000]> ]{1,2}', 'font-stretch': 'auto | [ normal | ultra-condensed | extra-condensed | condensed | semi-condensed | semi-expanded | expanded | extra-expanded | ultra-expanded | <percentage [0,∞]> ]{1,2}', 'font-width': 'auto | [ normal | ultra-condensed | extra-condensed | condensed | semi-condensed | semi-expanded | expanded | extra-expanded | ultra-expanded | <percentage [0,∞]> ]{1,2}', 'unicode-range': '<any>', 'font-feature-settings': 'normal | <feature-tag>#', 'font-variation-settings': 'normal | [ <tag-string> <number> ]#', 'font-named-instance': 'auto | <string>', 'font-display': 'auto | block | swap | fallback | optional', 'ascent-override': '[ normal | <percentage [0,∞]> ]{1,2}', 'descent-override': '[ normal | <percentage [0,∞]> ]{1,2}', 'line-gap-override': '[ normal | <percentage [0,∞]> ]{1,2}', 'size-adjust': '<percentage [0,∞]>', 'font-variant': 'normal | <any>', 'font-language-override': 'normal | <string>' };
const SYMBOL = '[ <string> | <image> | <custom-ident> ]';
const DESCRIPTORS = {
  'font-face': FACE,
  'counter-style': { system: 'cyclic | numeric | alphabetic | symbolic | additive | fixed <integer>? | extends <custom-ident>', symbols: SYMBOL + '+', 'additive-symbols': `[ <integer [0,∞]> && ${SYMBOL} ]#`, negative: '[ <string> | <custom-ident> ]{1,2}', prefix: SYMBOL, suffix: SYMBOL, range: 'auto | [ [ <integer> | infinite ]{2} ]#', pad: `<integer [0,∞]> && ${SYMBOL}`, 'speak-as': 'auto | bullets | numbers | words | spell-out | <custom-ident>', fallback: '<custom-ident>' },
  property: { syntax: '<string>', inherits: 'true | false', 'initial-value': '<any>' },
  'font-palette-values': { 'font-family': '[ <family-string> | <family-idents> ]#', 'base-palette': 'light | dark | <integer [0,∞]>', 'override-colors': '[ <integer [0,∞]> <color> ]#' },
  'view-transition': { navigation: 'auto | none', types: 'none | <type-ident>+' },
};
// Descriptors have no element whose siblings could supply the value.
const needsTree = tokens => CSSV.some(tokens, t => t.t === 'f' && (t.l === 'sibling-index' || t.l === 'sibling-count' || t.l === 'random' || t.l === 'random-item'));
const NON_ABS_COLOR = /^(?:currentcolor|canvas|canvastext|linktext|visitedtext|activetext|buttonface|buttontext|buttonborder|field|fieldtext|highlight|highlighttext|selecteditem|selecteditemtext|mark|marktext|graytext|accentcolor|accentcolortext|activeborder|activecaption|appworkspace|background|buttonhighlight|buttonshadow|captiontext|inactiveborder|inactivecaption|inactivecaptiontext|infobackground|infotext|menu|menutext|scrollbar|threeddarkshadow|threedface|threedhighlight|threedlightshadow|threedshadow|window|windowframe|windowtext)$/;
const hasNonAbsColor = tokens => CSSV.some(tokens, t => (t.t === 'i' && NON_ABS_COLOR.test(t.l)) || (t.t === 'f' && t.l === 'light-dark'));
const descriptor = (kind, k, v) => {
  const syn = DESCRIPTORS[kind][k];
  if (!syn) return null;
  const T = CSSV.tokenize(v);
  if (needsTree(T)) return null;
  if (kind === 'font-palette-values' && k === 'override-colors' && hasNonAbsColor(T)) return null;
  if (kind === 'font-face' && k === 'src' && !CSSV.splitComma(T).some(fontEntry)) return null;
  if (/<any>/.test(syn)) return v.trim() === '' && k !== 'initial-value' ? null : CSSP.customText(v);
  if (!T.length) return null;
  const p = CSSV.matchAll(CSSV.compile(syn), T);
  return p && (kind !== 'counter-style' || counterText(k, T)) ? CSSV.join(p) : null;
};
// What the grammar of a counter style's descriptor doesn't say: names that can't be, ranges the wrong way, and weights that don't go down.
const counterText = (k, T) => {
  const named = t => t.t !== 'i' || !(CSSV.WIDE.has(t.l) || t.l === 'none' || t.l === 'default');
  if (k === 'fallback' || k === 'speak-as') return named(T[0]);
  if (k === 'system') return T[0].l !== 'extends' || named(T[1]);
  if (k === 'range') return T[0].l === 'auto' || CSSV.splitComma(T).every(([a, b]) => a.t !== 'n' || b.t !== 'n' || a.n <= b.n);
  if (k === 'additive-symbols') { let last = Infinity; return CSSV.splitComma(T).every(x => { const n = x.find(t => t.t === 'n').n, ok = n < last; last = n; return ok; }); }
  return true;
};
K.fontDescriptor = (name, v) => { const k = 'font-' + name; return descriptor('font-face', FACE[k] ? k : name, v); };
const descriptors = (kind, body) => { const map = new Map(); DECLS.split(body, (n, v, imp) => { if (imp) return; const s = descriptor(kind, n, v); if (s !== null) { map.delete(n); map.set(n, kind === 'font-face' && n === 'src' ? fontSource(s) : s); } }); return map; };
const FORMATS = /^(?:collection|opentype|truetype|woff|woff2|svg|embedded-opentype)$/, TECHS = /^(?:features-(?:opentype|aat|graphite)|color-(?:colrv0|colrv1|svg|sbix|cbdt)|variations|palettes|incremental(?:-patch|-range|-auto)?)$/;
// Is one entry of a font's sources something?
const fontEntry = T => {
  const t = T[0];
  if (!t) return false;
  if (t.t === 'f' && t.l === 'local') return T.length === 1 && t.a.length > 0 && (t.a.length === 1 && t.a[0].t === 's' || t.a.every(x => x.t === 'i') && (t.a.length > 1 || !(CSSV.WIDE.has(t.a[0].l) || t.a[0].l === 'default')));
  if (!(t.t === 'u' || (t.t === 'f' && (t.l === 'url' || t.l === 'src')))) return false;
  if (t.t === 'f' && t.l === 'url' && !CSSV.parseUrlFn(t)) return false;
  if (t.t === 'f' && t.l === 'src' && (t.a.length !== 1 || t.a[0].t !== 's')) return false;
  let i = 1;
  if (T[i] && T[i].t === 'f' && T[i].l === 'format') { const a = T[i++].a; if (a.length !== 1 || (a[0].t !== 's' && !(a[0].t === 'i' && FORMATS.test(a[0].l)))) return false; }
  if (T[i] && T[i].t === 'f' && T[i].l === 'tech') { const l = CSSV.splitComma(T[i++].a); if (!l.length || !l.every(x => x.length === 1 && x[0].t === 'i' && TECHS.test(x[0].l) && !/^incremental|graphite/.test(x[0].l))) return false; }
  return i === T.length;
};
const fontSource = s => CSSV.splitComma(CSSV.tokenize(s)).map(T => T.map(t => {
  if (t.t === 'u' || (t.t === 'f' && t.l === 'url')) { const u = CSSV.parseUrlFn(t); return u ? CSSV.formatUrlFn(u, u.url) : CSSV.tokText(t); }
  if (t.t === 'f' && t.l === 'format' && t.a.length === 1 && t.a[0].t === 's') return `format(${CSSV.strText(t.a[0].v)})`;
  if (t.t === 'f' && t.l === 'tech') return `tech(${CSSV.splitComma(t.a).map(x => x[0].l).join(', ')})`;
  return CSSV.tokText(t);
}).join(' ')).join(', ');
const descText = (head, map) => { const l = [...map].map(([k, v]) => `${k}: ${v};`); return l.length ? `${head} { ${l.join(' ')} }` : `${head} { }`; };
const descStyle = (r, kind, map) => {
  const d = r[RU];
  d.decls = map;
  let s = null;
  const name = k => { const n = kebab(k); return DESCRIPTORS[kind][n] ? n : null; };
  d.style = () => s || (s = makeStyle({ rule: r, name, names: () => [...d.decls.keys()], get: p => d.decls.get(p) || '', priority: () => '', text: () => [...d.decls].map(([k, v]) => `${k}: ${v};`).join(' '), set(p, v) { if (v === '') { if (!d.decls.delete(p)) return; } else { const x = descriptor(kind, p, v); if (x === null) return; d.decls.set(p, x); } ruleChanged(r); }, setText(t) { d.decls = descriptors(kind, t); ruleChanged(r); } }, CSSFontFaceDescriptors));
};
const MARGINS = /^(top|bottom)-(left-corner|left|center|right|right-corner)$|^(left|right)-(top|middle|bottom)$/;
const layerName = T => { let o = ''; if (!T.length) return null; for (let i = 0; i < T.length; i++) { const t = T[i]; if (i % 2 ? t.t !== 'c' || t.v !== '.' || t.w : t.t !== 'i' || (i && t.w) || CSSV.WIDE.has(t.l)) return null; o += i % 2 ? '.' : CSSV.idText(t.v); } return T.length % 2 ? o : null; };
const SYNTAX_TYPES = new Set(['angle', 'color', 'custom-ident', 'image', 'integer', 'length', 'length-percentage', 'number', 'percentage', 'resolution', 'string', 'time', 'url', 'transform-function', 'transform-list']);
const syntaxGrammar = comp => {
  const m = /^<([^>]+)>([+#])?$/.exec(comp);
  if (!m) {
    const m2 = /^(.+?)([+#])?$/.exec(comp);
    return m2[2] ? `${m2[1]}${m2[2]}` : m2[1];
  }
  const base = m[1] === 'transform-function' ? '<transform-fn>' : m[1] === 'transform-list' ? '<transform-fn>+' : `<${m[1]}>`;
  return m[2] ? `${base}${m[2]}` : base;
};
const parseSyntaxComponent = (T, i) => {
  const t = T[i];
  if (!t) return null;
  let core = null, next = i, isTransformList = false;
  if (t.t === 'c' && t.v === '<') {
    const a = T[i + 1], b = T[i + 2];
    if (!a || a.t !== 'i' || a.w || !b || b.t !== 'c' || b.v !== '>' || b.w || !SYNTAX_TYPES.has(a.l)) return null;
    core = `<${a.l}>`;
    isTransformList = a.l === 'transform-list';
    next = i + 3;
  } else if (t.t === 'i') {
    if (CSSV.WIDE.has(t.l) || t.l === 'default') return null;
    core = CSSV.idText(t.v);
    next = i + 1;
  } else return null;
  const mult = T[next];
  if (mult && mult.t === 'c' && (mult.v === '+' || mult.v === '#') && !mult.w) {
    if (isTransformList) return null;
    return [core + mult.v, next + 1];
  }
  return [core, next];
};
const parseCssType = (T, i) => {
  const t = T[i];
  if (!t) return null;
  if (t.t === 'f' && t.l === 'type') {
    const a = t.a;
    if (!a.length || a.open) return null;
    if (a.length === 1 && a[0].t === 'c' && a[0].v === '*') return ['*', i + 1, false];
    const parts = [];
    let j = 0;
    while (j < a.length) {
      const c = parseSyntaxComponent(a, j);
      if (!c) return null;
      parts.push(c[0]);
      j = c[1];
      if (j < a.length) {
        if (a[j].t !== 'c' || a[j].v !== '|') return null;
        j++;
        if (j >= a.length) return null;
      }
    }
    return [parts.join(' | '), i + 1, parts.length > 1];
  }
  const c = parseSyntaxComponent(T, i);
  return c ? [c[0], c[1], false] : null;
};
const hasBadToken = T => T.open || T.some(t => t.t === '!' || (t.a && hasBadToken(t.a)));
const validateTypedDefault = (typeStr, valTokens) => {
  if (typeStr === '*') return true;
  if (valTokens.length === 1 && valTokens[0].t === 'i' && CSSV.WIDE.has(valTokens[0].l)) return true;
  if (CSSP.substitutes(valTokens)) return true;
  const parts = typeStr.split(' | ');
  for (const p of parts) {
    if (p.startsWith('<')) {
      const m = CSSV.matchAll(CSSV.compile(syntaxGrammar(p)), valTokens);
      if (m) return true;
    } else {
      const mult = p.endsWith('+') || p.endsWith('#') ? p.slice(-1) : '';
      const rawId = mult ? p.slice(0, -1) : p;
      const idTok = CSSV.tokenize(rawId);
      const want = idTok.length === 1 && idTok[0].t === 'i' ? idTok[0].v : rawId;
      if (!mult) { if (valTokens.length === 1 && valTokens[0].t === 'i' && valTokens[0].v === want) return true; }
      else if (mult === '+') { if (valTokens.length >= 1 && valTokens.every(x => x.t === 'i' && x.v === want)) return true; }
      else { const chunks = CSSV.splitComma(valTokens); if (chunks.length >= 1 && chunks.every(c => c.length === 1 && c[0].t === 'i' && c[0].v === want)) return true; }
    }
  }
  return false;
};
const parseFunctionPrelude = (T, prelude) => {
  if (!T.length || T[0].t !== 'f' || !T[0].v.startsWith('--') || T[0].v.length <= 2 || T[0].a.open) return null;
  const fnName = T[0].v;
  const params = [];
  if (T[0].a.length) {
    if (hasBadToken(T[0].a)) return null;
    const chunks = CSSV.splitComma(T[0].a);
    for (const ch of chunks) {
      if (!ch.length || ch[0].t !== 'i' || !ch[0].v.startsWith('--') || ch[0].v.length <= 2) return null;
      const pname = ch[0].v;
      let j = 1, ptype = '*', wrapped = false, defaultValue;
      if (j < ch.length && !(ch[j].t === 'c' && ch[j].v === ':')) {
        const parsed = parseCssType(ch, j);
        if (!parsed) return null;
        [ptype, j, wrapped] = parsed;
      }
      if (j < ch.length) {
        if (ch[j].t !== 'c' || ch[j].v !== ':') return null;
        const defToks = ch.slice(j + 1);
        if (!defToks.length || defToks.some(x => x.t === 'c' && (x.v === ';' || x.v === '!'))) return null;
        if (!validateTypedDefault(ptype, defToks)) return null;
        defaultValue = CSSP.customText(prelude.slice(defToks[0].s, defToks[defToks.length - 1].e));
        if (defaultValue === null) return null;
      }
      params.push({ name: pname, type: ptype, wrapped, defaultValue });
    }
  }
  let returnType = '*', retWrapped = false;
  if (T.length > 1) {
    if (T[1].t !== 'i' || T[1].l !== 'returns') return null;
    const parsed = parseCssType(T, 2);
    if (!parsed || parsed[1] !== T.length) return null;
    [returnType, , retWrapped] = parsed;
  }
  return { name: fnName, params, returnType, retWrapped };
};
const formatCssType = (type, wrapped) => (wrapped ? `type(${type})` : type);
const makeRule = (head, body, parent, sheet, before) => {
  const base = { parent: parent || null, sheet };
  if (head[0] !== '@') {
    if (body === null || parent instanceof CSSPageRule || (parent && inFunction(parent))) return null;
    const styled = parent && inStyle(parent), sel = SELECT.text(head, { nested: !!styled, ns: namespaces(sheet || parent) });
    if (sel === null) return null;
    const r = newRule(CSSStyleRule, { ...base, type: 1, sel, text() { return this.sel + styleText2(this); } });
    nestedBody(r, body, true);
    return r;
  }
  const m = /^@(-?[a-zA-Z_][-\w]*)/.exec(head);
  if (!m) return null;
  const name = lc(m[1]).replace(/^-webkit-(keyframes)$/, '$1'), prelude = DECLS.strip(head.slice(m[0].length)), T = CSSV.tokenize(prelude), styled = parent && inStyle(parent), inFn = parent && inFunction(parent);
  const fill = r => { if (inFn) funcBody(r, body); else if (styled) nestedBody(r, body, false); else r[RU].rules = rulesFrom(body, r, null); return r; };
  const raw = () => CSSV.rawText(T);
  if (parent && parent instanceof CSSPageRule && !MARGINS.test(name)) return null;
  switch (name) {
    case 'media': { if (body === null) return null; const r = newRule(CSSMediaRule, { ...base, type: 4, cond() { return this.media.mediaText; }, text: groupText(d => `@media ${d.media.mediaText}`.trimEnd()) }); r[RU].media = mediaList(prelude, () => ruleChanged(r)); return fill(r); }
    case 'supports': { if (body === null || !T.length) return null; const c = raw(); return fill(newRule(CSSSupportsRule, { ...base, type: 12, cond: () => c, text: groupText(() => `@supports ${c}`) })); }
    case 'container': {
      if (body === null || !T.length) return null;
      let i = 0, cname = '';
      if (T[0].t === 'i' && T[0].l !== 'not') { if (/^(none|and|or|inherit|initial|unset|revert|revert-layer|default)$/.test(T[0].l)) return null; cname = CSSV.idText(T[0].v); i = 1; }
      const q = i < T.length ? containerQuery(T.slice(i), prelude) : '';
      if (q === null || (!cname && !q)) return null;
      return fill(newRule(CSSContainerRule, { ...base, cname, query: q, cond: () => [cname, q].filter(Boolean).join(' '), text: groupText(d => `@container ${d.cond()}`) }));
    }
    case 'layer': {
      const names = T.length ? CSSV.splitComma(T).map(layerName) : [];
      if (names.includes(null)) return null;
      if (body === null) return names.length ? newRule(CSSLayerStatementRule, { ...base, names, text: () => `@layer ${names.join(', ')};` }) : null;
      if (names.length > 1) return null;
      return fill(newRule(CSSLayerBlockRule, { ...base, name: names[0] || '', text: groupText(d => `@layer${d.name ? ' ' + d.name : ''}`) }));
    }
    case 'scope': {
      if (body === null) return null;
      let i = 0, start = null, end = null;
      if (T[i] && T[i].t === '(') { start = SELECT.text(prelude.slice(T[i].s + 1, T[i].e - 1)); if (start === null) return null; i++; }
      if (T[i] && T[i].t === 'i' && T[i].l === 'to') { if (!T[i + 1] || T[i + 1].t !== '(') return null; end = SELECT.text(prelude.slice(T[i + 1].s + 1, T[i + 1].e - 1), { nested: true }); if (end === null) return null; i += 2; }
      if (i < T.length) return null;
      const r = newRule(CSSScopeRule, { ...base, start, end, text: groupText(() => `@scope${start === null ? '' : ` (${start})`}${end === null ? '' : ` to (${end})`}`) });
      nestedBody(r, body, false);
      return r;
    }
    case 'starting-style': return body === null || T.length ? null : fill(newRule(CSSStartingStyleRule, { ...base, text: groupText(() => '@starting-style') }));
  }
  if (styled) return null;
  switch (name) {
    case 'keyframes': {
      if (body === null || T.length !== 1 || (T[0].t !== 'i' && T[0].t !== 's') || (T[0].t === 'i' && (CSSV.WIDE.has(T[0].l) || T[0].l === 'none' || T[0].l === 'default'))) return null;
      const rule = newRule(CSSKeyframesRule, { ...base, type: 7, name: T[0].v, rules: [], text() { const n = /^(none|initial|inherit|unset|revert|revert-layer|default)$/i.test(this.name) ? CSSV.strText(this.name) : CSSV.idText(this.name); return `@keyframes ${n} { \n${this.rules.map(x => '  ' + x.cssText + '\n').join('')}}`; } });
      const r = indexed(rule, () => rule[RU].rules);
      statements(body, (h, b) => { const k = b === null ? null : keyframeRule(h, b, r); if (k) r[RU].rules.push(k); });
      return r;
    }
    case 'font-face': { if (body === null || T.length) return null; const r = newRule(CSSFontFaceRule, { ...base, type: 5, text() { return descText('@font-face', this.decls); } }); descStyle(r, 'font-face', descriptors('font-face', body)); return r; }
    case 'page': {
      const sel = body === null ? null : pageSelector(prelude);
      if (sel === null) return null;
      const r = newRule(CSSPageRule, { ...base, type: 6, sel, text() { return '@page' + (this.sel ? ' ' + this.sel : '') + styleText2(this); } });
      nestedBody(r, body, true);
      for (const n of ['transform', 'animation-name']) r[RU].decls.delete(n);
      return r;
    }
    case 'import': {
      if (parent || body !== null || !T.length) return null;
      let u = null, uFormatted = null;
      if (T[0].t === 's') { u = T[0].v; uFormatted = CSSV.urlText(u); }
      else if (T[0].t === 'u') { u = T[0].v; uFormatted = CSSV.urlText(u); }
      else if (T[0].t === 'f' && T[0].l === 'url') {
        const parsed = CSSV.parseUrlFn(T[0]);
        if (!parsed) return null;
        u = parsed.url;
        uFormatted = CSSV.formatUrlFn(parsed, u);
      }
      if (u === null) return null;
      let i = 1, layer = null, supports = null;
      if (T[i] && T[i].t === 'i' && T[i].l === 'layer') { layer = ''; i++; } else if (T[i] && T[i].t === 'f' && T[i].l === 'layer') { layer = layerName(T[i].a); if (layer !== null) i++; }
      if (T[i] && T[i].t === 'f' && T[i].l === 'supports') { supports = CSSV.rawText(T[i].a); i++; }
      const r = newRule(CSSImportRule, { ...base, type: 3, href: u, layer, supports, text() { const q = this.media.mediaText; return `@import ${uFormatted}${layer === null ? '' : layer === '' ? ' layer' : ` layer(${layer})`}${supports === null ? '' : ` supports(${supports})`}${q ? ' ' + q : ''};`; } });
      r[RU].media = mediaList(i < T.length ? prelude.slice(T[i].s) : '', () => ruleChanged(r));
      return r;
    }
    case 'namespace': {
      if (parent || body !== null) return null;
      let prefix = '', i = 0;
      if (T[0] && T[0].t === 'i') { prefix = T[0].v; i = 1; }
      const t = T[i], uri = t && (t.t === 's' || t.t === 'u') ? t.v : t && t.t === 'f' && t.l === 'url' && t.a[0] ? t.a[0].v : null;
      return uri === null || T.length > i + 1 ? null : newRule(CSSNamespaceRule, { ...base, type: 10, prefix, uri, text: () => `@namespace ${prefix ? CSSV.idText(prefix) + ' ' : ''}${CSSV.urlText(uri)};` });
    }
    case 'property': {
      if (body === null || T.length !== 1 || T[0].t !== 'i' || !/^--./.test(T[0].v)) return null;
      const map = descriptors('property', body), syn = map.get('syntax'), inh = map.get('inherits'), iv = map.get('initial-value');
      if (!syn || !inh || (iv === undefined && syn !== '"*"')) return null;
      const r = newRule(CSSPropertyRule, { ...base, name: T[0].v, get: k => (k === 'syntax' ? CSSV.tokenize(syn)[0].v : k === 'inherits' ? inh === 'true' : iv === undefined ? null : iv), text() { return `@property ${CSSV.idText(this.name)} { syntax: ${syn}; inherits: ${inh};${iv === undefined ? '' : ` initial-value: ${iv};`} }`; } });
      return r;
    }
    case 'counter-style': { if (body === null || T.length !== 1 || T[0].t !== 'i' || !counterName(T[0])) return null; return newRule(CSSCounterStyleRule, { ...base, type: 11, name: T[0].v, decls: descriptors('counter-style', body), text() { return descText(`@counter-style ${CSSV.idText(this.name)}`, this.decls); } }); }
    case 'font-palette-values': { if (body === null || T.length !== 1 || T[0].t !== 'i' || !/^--/.test(T[0].v)) return null; return newRule(CSSFontPaletteValuesRule, { ...base, name: T[0].v, decls: descriptors('font-palette-values', body), text() { return descText(`@font-palette-values ${CSSV.idText(this.name)}`, this.decls); } }); }
    case 'font-feature-values': { if (body === null || !T.length) return null; const maps = {};
      const FFV_LIMIT = { stylistic: 1, swash: 1, ornaments: 1, annotation: 1, 'character-variant': 2, styleset: Infinity };
      for (const k in FEATURES) { maps[k] = Object.create(CSSFontFeatureValuesMap.prototype); hide(maps[k], FV, new Map()); }
      statements(body, (h, b) => {
        const ht = CSSV.tokenize(h.trim());
        if (b === null || ht.length !== 1 || ht[0].t !== '@' || !(ht[0].l in FFV_LIMIT)) return;
        const k = ht[0].l, maxN = FFV_LIMIT[k];
        let pos = 0;
        const rawDecls = [];
        let dep = 0, q = '';
        for (let i = 0; i <= b.length; i++) {
          const ch = b[i];
          if (q) { if (ch === '\\') i++; else if (ch === q) q = ''; continue; }
          if (ch === '\\') { i++; continue; }
          if (ch === '"' || ch === "'") { q = ch; continue; }
          if (ch === '(' || ch === '[' || ch === '{') dep++;
          else if (ch === ')' || ch === ']' || ch === '}') dep = Math.max(0, dep - 1);
          else if ((ch === ';' || i === b.length) && dep === 0) { rawDecls.push(b.slice(pos, i)); pos = i + 1; }
        }
        for (const chunk of rawDecls) {
          const toks = CSSV.tokenize(chunk);
          if (toks.length < 3 || toks[0].t !== 'i' || toks[1].t !== 'c' || toks[1].v !== ':') continue;
          const vals = toks.slice(2);
          if (!vals.length || vals.length > maxN || needsTree(vals)) continue;
          if (!vals.every(x => x.t === 'n' && x.int && x.n >= 0)) continue;
          maps[k][FV].set(toks[0].v, vals.map(x => x.n));
        }
      });
      return newRule(CSSFontFeatureValuesRule, { ...base, type: 14, family: raw(), maps, text() { let o = ''; for (const k in FEATURES) { const m = maps[k][FV]; if (m.size) o += `  @${k} {\n${[...m].map(([n, v]) => `    ${CSSV.idText(n)}: ${v.join(' ')};\n`).join('')}  }\n`; } return `@font-feature-values ${this.family} {\n${o}}`; } }); }
    case 'position-try': {
      if (body === null || T.length !== 1 || T[0].t !== 'i' || !/^--/.test(T[0].v)) return null;
      const r = newRule(CSSPositionTryRule, { ...base, name: CSSV.idText(T[0].v), text() { return `@position-try ${this.name}${styleText2(this)}`; } });
      const read = text => {
        const map = new Map();
        DECLS.split(text, (n, v, imp) => { if (!imp && TRY_SET.has(DECLS.propName(n))) DECLS.declare(map, DECLS.propName(n), v, false, true); });
        return map;
      };
      const own = k => { const n = DECLS.propName(k); return TRY_SET.has(n) ? n : null; };
      declared(r, read(body), CSSPositionTryDescriptors, { name: own, takes: p => TRY_SET.has(p), setText(v) { r[RU].decls = read(v); ruleChanged(r); } });
      return r;
    }
    case 'view-transition': { if (body === null || T.length) return null; return newRule(CSSViewTransitionRule, { ...base, decls: descriptors('view-transition', body), text() { return descText('@view-transition', this.decls); } }); }
    case 'function': {
      if (body === null || inFn) return null;
      const spec = parseFunctionPrelude(T, prelude);
      if (!spec) return null;
      const r = newRule(CSSFunctionRule, {
        ...base, name: spec.name, params: spec.params, returnType: spec.returnType, retWrapped: spec.retWrapped,
        text() {
          const ps = this.params.map(p => CSSV.idText(p.name) + (p.type === '*' ? '' : ' ' + formatCssType(p.type, p.wrapped)) + (p.defaultValue === undefined ? '' : ': ' + p.defaultValue)).join(', ');
          const ret = this.returnType === '*' ? '' : ` returns ${formatCssType(this.returnType, this.retWrapped)}`;
          const inner = this.rules.map(x => x.cssText).filter(Boolean);
          return inner.length ? `@function ${CSSV.idText(this.name)}(${ps})${ret} { ${inner.join(' ')} }` : `@function ${CSSV.idText(this.name)}(${ps})${ret} { }`;
        },
      });
      funcBody(r, body);
      return r;
    }
  }
  if (parent && parent instanceof CSSPageRule && MARGINS.test(name) && body !== null) { const r = newRule(CSSMarginRule, { ...base, type: 9, name, text() { return `@${name}${styleText2(this)}`; } }); declared(r, DECLS.read(body)); return r; }
  return null;
};
// The canonical text of what anchored() asks, or null.
const anchoredCond = A => {
  const IS = (t, w) => t && t.t === 'i' && t.l === w;
  const feat = F => {
    if (!F.length || !IS(F[0], 'fallback')) return null;
    if (F.length === 1) return 'fallback';
    if (F[1].t !== 'c' || F[1].v !== ':' || F.length < 3) return null;
    const val = F.slice(2);
    if (!(val.length === 1 && IS(val[0], 'none')) && CSSV.matchAll(CSSV.compile('<dashed-ident> || <try-tactic> | <area>'), val) === null) return null;
    return 'fallback: ' + val.map(t => t.v.startsWith('--') ? CSSV.tokText(t) : t.l).join(' ');
  };
  const one = t => {
    if (!t || t.t !== '(' || !t.a.length) return null;
    const c = t.a[0].t === '(' || IS(t.a[0], 'not') ? expr(t.a) : feat(t.a);
    return c === null ? null : `(${c})`;
  };
  const expr = B => {
    if (!B.length) return null;
    if (IS(B[0], 'not')) { const c = B.length === 2 ? one(B[1]) : null; return c === null ? null : `not ${c}`; }
    if (IS(B[0], 'fallback')) return feat(B);
    const out = [one(B[0])];
    for (let i = 1; i < B.length; i += 2) {
      if ((!IS(B[i], 'and') && !IS(B[i], 'or')) || (i > 1 && out[1] !== B[i].l)) return null;
      out.push(B[i].l, one(B[i + 1]));
    }
    return out.includes(null) ? null : out.join(' ');
  };
  return expr(A);
};
// A container query's canonical text, or null.
const containerQuery = (T, written) => {
  const IS = (t, w) => t && t.t === 'i' && t.l === w;
  const one = t => { if (!t) return null; if (t.t === 'f') { const low = t.l; if (low === 'anchored') { const c = anchoredCond(t.a); return c === null ? written.slice(t.s, t.e) : `anchored(${c})`; } return /^(?:style|scroll-state|font-tech|font-format)$/.test(low) ? `${low}(${CSSV.rawText(t.a)})` : CSSV.tokText(t); } if (t.t !== '(' || !t.a.length) return null; if (t.a[0].t === '(' || t.a[0].t === 'f' || IS(t.a[0], 'not')) { const c = cond(t.a); return c === null ? `(${CSSV.rawText(t.a)})` : `(${c})`; } const c = mediaQuery([t]); return c === null ? `(${CSSV.rawText(t.a)})` : c; };
  const cond = A => { if (IS(A[0], 'not')) { const x = A.length === 2 ? one(A[1]) : null; return x === null ? null : `not ${x}`; } const out = [one(A[0])]; let op = ''; for (let i = 1; i < A.length; i += 2) { if ((!IS(A[i], 'and') && !IS(A[i], 'or')) || (op && op !== A[i].l)) return null; op = A[i].l; out.push(op, one(A[i + 1])); } return out.includes(null) ? null : out.join(' '); };
  return cond(T);
};

// ------------------------------------------------------------- sheets
// Gives the engine a sheet's text, with the conditions only script can judge
// already judged.
const WRITTEN = $.symbol('sheet text'); // [what the engine has, what the sheet says]
const LOWER_COND_CACHE = new Map();
const SUPPORTS_MIXED_RE = /@(?:S|sU|suP|supP|suppO|suppoR|supporT|supportS)/;
const lowered = text => {
  const firstLow = text.indexOf('@supports');
  const hasMixed = text.includes('@') && SUPPORTS_MIXED_RE.test(text);
  if (firstLow < 0 && !hasMixed) return text;
  const parts = [];
  let at = 0;
  let top = true;
  let useGlobal = true;
  if (text.includes('@namespace') || /@namespace/i.test(text)) {
    top = /^(?:\s+|\/\*[^]*?\*\/|@(?:charset|import|namespace|layer)[^{;]*;)*/i.exec(text)[0] || true;
    useGlobal = top === true || !/@namespace/i.test(top);
  }
  const backCompat = document.compatMode === 'BackCompat';
  const cache = useGlobal ? LOWER_COND_CACHE : new Map();
  const cpre = useGlobal ? (backCompat ? 'Q' : 'S') : '';
  const n = text.length;
  const re = hasMixed ? /@supports(?=[\s(])/gi : null;
  let pos = 0;
  for (;;) {
    let idx;
    if (re) {
      re.lastIndex = pos;
      const m = re.exec(text);
      if (!m) break;
      idx = m.index;
    } else {
      idx = pos === 0 ? firstLow : text.indexOf('@supports', pos);
      if (idx < 0) break;
      const nxt = text.charCodeAt(idx + 9);
      if (nxt !== 40 && nxt !== 32 && nxt !== 9 && nxt !== 10 && nxt !== 13 && nxt !== 12 && nxt !== 11 && !(nxt > 127 && /\s/.test(text[idx + 9]))) {
        pos = idx + 9;
        continue;
      }
    }
    const start = idx + 9;
    const brace = text.indexOf('{', start);
    let i = -1;
    let rep = undefined;
    if (brace > start && brace - start <= 256) {
      const hit = cache.get(cpre + text.slice(start, brace));
      if (hit !== undefined) {
        i = brace;
        rep = hit;
      }
    }
    if (i < 0) {
      // the condition goes up to a brace outside brackets
      let d = 0;
      i = start;
      for (; i < n; i++) {
        const cc = text.charCodeAt(i);
        if (cc === 34 || cc === 39) {
          const e = text.indexOf(cc === 34 ? '"' : "'", i + 1);
          if (e < 0) break;
          i = e;
        } else if (cc === 40 || cc === 91) d++;
        else if (cc === 41 || cc === 93) d--;
        else if (cc === 59 && d <= 0) break;
        else if (cc === 123 && d <= 0) break;
      }
      if (i >= n || text.charCodeAt(i) !== 123) {
        pos = start;
        continue;
      }
      const rawCond = text.slice(start, i);
      const ckey = cpre + rawCond;
      rep = cache.get(ckey);
      if (rep === undefined) {
        const condTxt = DECLS.strip(rawCond);
        if (backCompat && !/\b(?:selector|font-tech|font-format|at-rule)\(/i.test(condTxt)) {
          rep = null;
        } else {
          rep = supportsText(condTxt, top) ? '@media all{' : '@media not all{';
        }
        if (i === brace && i - start <= 256) {
          if (useGlobal && cache.size >= 512) cache.clear();
          cache.set(ckey, rep);
        }
      }
    }
    if (rep === null) {
      parts.push(text.slice(at, i + 1));
    } else {
      parts.push(text.slice(at, idx), rep);
    }
    at = pos = i + 1;
  }
  if (!parts.length) return text;
  parts.push(text.slice(at));
  return parts.join('');
};
if (K._prejit) K._prejit.push(lowered);
const giveText = (n, text, written = text, base = undefined, chunks = undefined) => {
  let l = '', sources;
  if (chunks && /var\s*\(/i.test(text)) {
    // Measure UTF-16 offsets after lowering @supports to media queries.
    sources = [];
    const pieces = [];
    let offset = 0;
    for (const [part, url] of chunks) {
      const css = lowered(part);
      pieces.push(css);
      if (url !== base && /var\s*\(/i.test(css)) sources.push(offset, offset + css.length, url);
      offset += css.length;
    }
    l = pieces.join('');
  } else l = lowered(text);
  $.setValue(n, l, base, sources);
  hide(n, WRITTEN, [l, written]);
  return l;
};
const SH = $.symbol('sheet'); // {owner, text, src, rules, list, disabled, media}
K.SH = SH;
const shBrand = o => { if (!o || !o[SH]) throw new TypeError("Illegal invocation"); return o[SH]; };
const originClean = (s, m) => { const d = shBrand(s); if (d.tainted) fail('SecurityError', `Failed to read '${m}' from 'CSSStyleSheet': Cannot access rules`); return d; };
class StyleSheet {
  constructor() { illegal(); }
  get type() { shBrand(this); return 'text/css'; }
  get href() { const d = shBrand(this), n = d.owner; return n && $.name(n) === 'link' ? n[SHEETURL] || n.href : d.href || null; }
  get ownerNode() { return shBrand(this).owner; }
  get parentStyleSheet() { const rule = shBrand(this).rule; return rule ? sheetOfRule(rule) : null; }
  get title() { const n = shBrand(this).owner; return (n && n.getAttribute('title')) || null; }
  get media() { const d = shBrand(this); return d.media || (d.media = mediaList((d.owner && $.attr(d.owner, 'media')) || d.mediaText || '', () => { if (d.owner) d.owner.setAttribute('media', d.media.mediaText); else syncAdopted(); })); }
  set media(v) { Reflect.set(this.media, 'mediaText', v); }
  get disabled() { return shBrand(this).disabled; }
  set disabled(v) { const d = shBrand(this); v = !!v; if (v === d.disabled) return; if (v) sheetRules(this); d.disabled = v; writeSheet(this, v ? '' : d.src); }
}
tag(StyleSheet, 'StyleSheet');
const ownerOf = s => { while (s && s[SH].rule) s = sheetOfRule(s[SH].rule); return s && s[SH].owner; };
const sheetSource = s => { const n = s[SH].owner; if (!n && s[SH].rule) { const o = ownerOf(s), m = o && o[IMPORTS]; return (m && m.get(s[SH].href)) || ''; } if (!n) return s[SH].text; const v = $.value(n), w = n[WRITTEN]; return w && w[0] === v ? w[1] : v !== null ? v : $.name(n) === 'link' ? '' : $.text(n); };
const sheetRules = s => {
  const d = s[SH];
  if (d.disabled && d.rules) return d.rules;
  const src = sheetSource(s);
  if (d.rules === null || src !== d.src) { d.src = src; d.rules = []; statements(src, (head, body) => { const r = makeRule(head, body, null, s, d.rules); if (r) d.rules.push(r); }); }
  return d.rules;
};
const writeSheet = (s, text) => {
  const d = s[SH], n = d.owner;
  if (d.rule) return;
  let loweredText = null;
  if (n) { const turn = hide(n, IMPORTED, ++importSeq); loweredText = giveText(n, text); if (/@import/i.test(text)) withImports(text, K.baseURL(), [], (t, chunks) => { if (n[IMPORTED] === turn) giveText(n, t, text, K.baseURL(), chunks); }, hide(n, IMPORTS, new Map())); } else { d.text = text; syncAdopted(); }
  readFonts(n || s, text, d.base || K.baseURL(), loweredText);
  $.touch();
};
const sheetChanged = s => { const d = s[SH]; if (d.locked) return; d.revision = (d.revision || 0) + 1; d.src = d.rules.map(r => r.cssText).join('\n'); if (!d.disabled) writeSheet(s, d.src); };
const mutable = (s, m) => { if (s[SH].replacing) fail('NotAllowedError', `Failed to execute '${m}' on 'CSSStyleSheet': Can't modify a stylesheet while it's being replaced.`); };
class CSSStyleSheet extends StyleSheet {
  constructor(o = undefined) {
    const s = Object.create(new.target.prototype);
    o = o === undefined || o === null ? {} : o;
    const m = o.media;
    hide(s, SH, { owner: null, text: '', src: null, rules: null, disabled: !!o.disabled, made: true, createdIn: document, mediaText: m === undefined ? '' : m instanceof MediaList ? m.mediaText : str(m), media: null, doc: document });
    const base = o.baseURL;
    s[SH].base = K.baseURL();
    if (base !== undefined) { try { s[SH].base = new URL(str(base), s[SH].base).href; } catch { fail('NotAllowedError', "Failed to construct 'CSSStyleSheet': Constructed style sheets must have a valid base URL"); } }
    return s;
  }
  get ownerRule() { return shBrand(this).rule || null; }
  get cssRules() { const d = originClean(this, 'cssRules'); return d.list || (d.list = cssRulesOf(() => sheetRules(this))); }
  get rules() { shBrand(this); return this.cssRules; }
  insertRule(t, i = 0) {
    need(1, arguments, "'insertRule' on 'CSSStyleSheet'");
    originClean(this, 'insertRule');
    mutable(this, 'insertRule');
    const l = sheetRules(this);
    i = toULong(i);
    inserting(l, t, i, s => {
      const r = oneRule(s, null, this);
      if (!r) return null;
      if (r instanceof CSSImportRule && this[SH].made) fail('SyntaxError', "Failed to execute 'insertRule' on 'CSSStyleSheet': Can't insert @import rules into a constructed stylesheet.");
      const early = x => x instanceof CSSImportRule || x instanceof CSSLayerStatementRule;
      if (r instanceof CSSImportRule && l.slice(0, i).some(x => !early(x))) fail('HierarchyRequestError', "Failed to execute 'insertRule' on 'CSSStyleSheet': Failed to insert the rule.");
      if (!early(r) && l.slice(i).some(x => x instanceof CSSImportRule)) fail('HierarchyRequestError', "Failed to execute 'insertRule' on 'CSSStyleSheet': Failed to insert the rule.");
      if (r instanceof CSSNamespaceRule && l.some(x => !early(x) && !(x instanceof CSSNamespaceRule))) fail('InvalidStateError', "Failed to execute 'insertRule' on 'CSSStyleSheet': Failed to insert the rule.");
      return r;
    });
    sheetChanged(this);
    return i;
  }
  deleteRule(i) { need(1, arguments, "'deleteRule' on 'CSSStyleSheet'"); originClean(this, 'deleteRule'); mutable(this, 'deleteRule'); deleting(sheetRules(this), toULong(i)); sheetChanged(this); }
  addRule(sel = 'undefined', style = 'undefined', i) { originClean(this, 'addRule'); const n = sheetRules(this).length; this.insertRule(`${sel} { ${style} }`, i === undefined ? n : i); return -1; }
  removeRule(i = 0) { this.deleteRule(i); }
  replaceSync(t) { need(1, arguments, "'replaceSync' on 'CSSStyleSheet'"); const d = shBrand(this); if (!d.made) fail('NotAllowedError', "Failed to execute 'replaceSync' on 'CSSStyleSheet': Can't call replaceSync on non-constructed CSSStyleSheets."); mutable(this, 'replaceSync'); this._replace(str(t)); }
  replace(t) { try { need(1, arguments, "'replace' on 'CSSStyleSheet'"); t = str(t); const d = shBrand(this); if (!d.made) fail('NotAllowedError', "Failed to execute 'replace' on 'CSSStyleSheet': Can't call replace on non-constructed CSSStyleSheets."); mutable(this, 'replace'); d.replacing = true; return Promise.resolve().then(() => { d.replacing = false; this._replace(t); return this; }); } catch (e) { return Promise.reject(e); } }
  _replace(t) { const d = this[SH]; d.rules = null; d.text = t; d.revision = (d.revision || 0) + 1; const l = sheetRules(this); const k = l.filter(r => !(r instanceof CSSImportRule)); if (k.length !== l.length) { d.rules = k; sheetChanged(this); return; } syncAdopted(); readFonts(this, t, d.base); $.touch(); }
}
hide(CSSStyleSheet.prototype, '_replace', CSSStyleSheet.prototype._replace);
tag(CSSStyleSheet, 'CSSStyleSheet');
// A style element that is still being streamed.
K.UNFINISHED = $.symbol('unfinished');
const sheetOf = n => {
  if (!$.connected(n) || n[K.UNFINISHED]) return null;
  if ($.name(n) === 'link' && (!lc($.attr(n, 'rel') || '').split(/\s+/).includes('stylesheet') || $.value(n) === null || $.attr(n, 'disabled') !== null)) return null;
  if ($.name(n) === 'style') { const t = lc(($.attr(n, 'type') || '').trim()); if (t !== '' && t !== 'text/css') return null; }
  let s = n[SHEETED];
  if (!s) { s = Object.create(CSSStyleSheet.prototype); hide(s, SH, { owner: n, text: '', src: null, rules: null, disabled: false, made: false, media: null, tainted: !!n[K.SHEET_TAINTED] }); hide(n, SHEETED, s); }
  return s;
};
const SHEETED = $.symbol('its sheet');
K.detachLinkSheet = n => {
  const sheet = n[SHEETED];
  if (!sheet) return;
  const d = sheet[SH];
  d.text = d.disabled ? d.src : sheetSource(sheet);
  d.owner = null;
  hide(n, SHEETED, null);
};
class StyleSheetList {
  constructor() { illegal(); }
  get length() { return this[RU]().length; }
  item(i) { need(1, arguments, "'item' on 'StyleSheetList'"); return this[RU]()[toULong(i)] || null; }
}
hide(StyleSheetList.prototype, Symbol.iterator, Array.prototype[Symbol.iterator]);
tag(StyleSheetList, 'StyleSheetList');
const sheetLists = $.symbol('sheets');
const styleSheetsOf = root => { if (root[sheetLists]) return root[sheetLists]; const items = () => $.query(root, 'style,link[rel~="stylesheet" i]', true).map(sheetOf).filter(Boolean), o = Object.create(StyleSheetList.prototype); hide(o, RU, items); return hide(root, sheetLists, indexed(o, items)); };
K.sheetDocument = sheet => sheet[SH].createdIn;
K.checkSheet = (root, sheet) => {
  const data = sheet && sheet[SH];
  if (!data) throw new TypeError("Expected a CSSStyleSheet");
  if (!data.made || data.createdIn !== (root.ownerDocument || root))
    fail('NotAllowedError', 'Only stylesheets constructed in this document can be adopted');
};
// Constructed and inspector sheets are mirrored into one hidden <style> holder.
const inspectorSheets = [];
// The @view-transition rule that wins, wherever cascade layers put it.
K.transitionRule = () => {
  if (!$.vtRule()) return null;
  const top = { inner: new Map() }, found = [];
  const layerIn = (at, name) => {
    for (const w of name ? name.split('.') : [$.symbol('')]) {
      if (!at.inner.has(w)) at.inner.set(w, { inner: new Map() });
      at = at.inner.get(w);
    }
    return at;
  };
  const walk = (l, at) => {
    for (const r of l) {
      if (r instanceof CSSViewTransitionRule) found.push([at, r]);
      else if (r instanceof CSSLayerStatementRule) for (const n of r[RU].names) layerIn(at, n);
      else if (r instanceof CSSLayerBlockRule) walk(r[RU].rules, layerIn(at, r[RU].name));
      else if (r instanceof CSSImportRule) {
        const s = r.styleSheet, m = r[RU].media.mediaText, name = r[RU].layer;
        if (s && (!m || $.media(m))) walk(sheetRules(s), name === null || name === undefined ? at : layerIn(at, name));
      } else if ((r instanceof CSSMediaRule || r instanceof CSSSupportsRule) && r.matches) walk(r[RU].rules, at);
    }
  };
  for (const s of [...styleSheetsOf(document), ...(document[ADOPTED] || [])]) {
    if (!s || s.disabled) continue;
    const m = s.media.mediaText;
    if (!m || $.media(m)) walk(sheetRules(s), top);
  }
  // What is in no layer comes last, and a layer after those in it.
  let order = 0;
  const number = at => { for (const x of at.inner.values()) number(x); at.order = order++; };
  number(top);
  let best = null;
  for (const [at, r] of found) if (!best || at.order >= best[0]) best = [at.order, r];
  return best && best[1];
};
// The host asks a page before it goes only if there is something to ask.
K.lookForSwap = known => {
  if (K.watchSwap || !$.vtRule(known)) return;
  K.watchSwap = true;
  $.post('watchSwap', '{}');
};
const syncAdopted = () => {
  const roots = new Set(K.adopters);
  if (inspectorSheets.length) roots.add(document);
  for (const r of roots) {
    const list = [...(r[ADOPTED] || []), ...(r === document ? inspectorSheets : [])];
    $.adopted(list.filter(s => s && !s.disabled).map(s => { const m = s.media.mediaText; const t = lowered(absoluteURLs(s[SH].text, s[SH].base)); return m ? `@media ${m} {\n${t}\n}` : t; }).join('\n'), r);
  }
};
// Inspect the authored text. A CSSOM edit can change the rule tree
// without changing the source text of a style element.
let observed = null, serial = 0, uaParsedCache = null;
const lineTable = text => {
  const starts = [0];
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '\n') starts.push(i + 1);
    else if (text[i] === '\r') { if (text[i + 1] === '\n') i++; starts.push(i + 1); }
  }
  return starts;
};
const posToLC = (starts, pos) => {
  let lo = 0, hi = starts.length - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (starts[mid] <= pos) lo = mid; else hi = mid - 1; }
  return [lo, pos - starts[lo]];
};
const lcToPos = (starts, len, line, col) => {
  if (line < 0) return 0;
  if (line >= starts.length) return len;
  return Math.min(len, starts[line] + Math.max(0, col));
};
const makeRange = (starts, a, b) => {
  const [startLine, startColumn] = posToLC(starts, a);
  const [endLine, endColumn] = posToLC(starts, b);
  return { startLine, startColumn, endLine, endColumn };
};
const skipWsComments = (text, i, end) => {
  while (i < end) {
    const c = text[i];
    if (c === ' ' || c === '\n' || c === '\t' || c === '\r' || c === '\f') { i++; continue; }
    if (c === '/' && text[i + 1] === '*') { const e = text.indexOf('*/', i + 2); i = e < 0 || e + 2 > end ? end : e + 2; continue; }
    break;
  }
  return i;
};
const trimSpan = (text, a, b) => {
  a = skipWsComments(text, a, b);
  while (b > a) {
    const c = text[b - 1];
    if (c === ' ' || c === '\n' || c === '\t' || c === '\r' || c === '\f') { b--; continue; }
    if (b >= a + 2 && text[b - 2] === '*' && c === '/') {
      const s = text.lastIndexOf('/*', b - 2);
      if (s >= a) { b = s; continue; }
    }
    break;
  }
  return [a, b];
};
// Scan a declaration/nested-rule body with exact character offsets.
const scanBodyOffsets = (text, start, end, onDecl, onRule) => {
  let i = start;
  while (i < end) {
    i = skipWsComments(text, i, end);
    if (i >= end) break;
    if (text[i] === ';') { i++; continue; }
    const s = i, at = text[i] === '@';
    let d = 0, colon = -1, sep = -1;
    for (; i < end; i++) {
      const x = text[i];
      if (x === '\\') { i++; continue; }
      if (x === '"' || x === "'") { for (i++; i < end && text[i] !== x && text[i] !== '\n'; i++) if (text[i] === '\\') i++; continue; }
      if (x === '/' && text[i + 1] === '*') { const e = text.indexOf('*/', i + 2); i = e < 0 ? end : e + 1; continue; }
      if (x === '(' || x === '[') d++;
      else if (x === ')' || x === ']') { if (d) d--; }
      else if (x === ':' && !d && !at && colon < 0) colon = i;
      else if (x === '{' && !d) {
        // A custom declaration may contain a simple block, even with
        // semicolons. Do not turn the value into a nested selector.
        if (onDecl && colon > s) {
          const name = DECLS.strip(text.slice(s, colon));
          if (name.startsWith('--') || name.includes('\\')) {
            const tokens = CSSV.tokenize(name);
            if (tokens.length === 1 && tokens[0].t === 'i' && tokens[0].v.startsWith('--')) {
              i = Math.min(end, DECLS.blockEnd(text, i));
              continue;
            }
          }
        }
        sep = i; break;
      }
      else if (x === ';' && !d) { sep = i; break; }
    }
    if (sep >= 0 && text[sep] === '{') {
      const close = Math.min(end, DECLS.blockEnd(text, sep));
      if (onRule) onRule(s, sep, sep + 1, close);
      i = close + 1;
    } else {
      const declEnd = sep >= 0 ? sep + 1 : end;
      const valEnd = sep >= 0 ? sep : end;
      if (at) {
        if (onRule) onRule(s, valEnd, -1, -1);
      } else if (colon > s && onDecl) {
        onDecl(s, colon, valEnd, declEnd);
      }
      i = declEnd;
    }
  }
};
const parseDeclListInspect = (text, bodyStart, bodyEnd, starts, declSpans) => {
  const cssProperties = [], shorthandEntries = [], longhandSeen = new Map();
  const addDecl = (s, colon, valEnd, declEnd) => {
    const rawName = DECLS.strip(text.slice(s, colon)).trim();
    if (!rawName) return;
    const propName = rawName.startsWith('--') ? rawName : lc(rawName);
    let rawVal = DECLS.strip(text.slice(colon + 1, valEnd)).trim();
    let imp = false;
    const im = /!\s*important\s*$/i.exec(rawVal);
    if (im) { imp = true; rawVal = rawVal.slice(0, im.index).trim(); }
    const tmp = new Map();
    DECLS.declare(tmp, propName, rawVal, imp, true, true);
    const parsedOk = tmp.size > 0;
    const rawText = text.slice(s, declEnd);
    const range = makeRange(starts, s, declEnd);
    const valStr = imp ? rawVal + ' !important' : rawVal;
    const propObj = { name: propName, value: valStr, ...(imp ? { important: true } : {}), implicit: false, text: rawText, disabled: false, parsedOk, range };
    cssProperties.push(propObj);
    if (parsedOk && CSSP.SHORTS.has(propName)) {
      shorthandEntries.push({ name: propName, value: rawVal, ...(imp ? { important: true } : {}) });
      for (const [lh, entry] of tmp) {
        const lv = entry.v;
        longhandSeen.set(lh, { name: lh, value: imp ? lv + ' !important' : lv, ...(imp ? { important: true } : {}), implicit: true });
      }
    } else if (parsedOk) {
      longhandSeen.delete(propName);
    }
  };
  if (declSpans) {
    for (const [s, colon, valEnd, declEnd] of declSpans) addDecl(s, colon, valEnd, declEnd);
  } else {
    scanBodyOffsets(text, bodyStart, bodyEnd, addDecl, null);
  }
  for (const lh of longhandSeen.values()) cssProperties.push(lh);
  return { cssProperties, shorthandEntries, range: makeRange(starts, bodyStart, bodyEnd) };
};
K.inspectDeclBlock = (text, start, end) => {
  const starts = lineTable(text);
  return parseDeclListInspect(text, start, end, starts, null);
};
const splitSelectorsWithRanges = (text, headStart, headEnd, starts) => {
  const [a0, b0] = trimSpan(text, headStart, headEnd);
  const raw = text.slice(a0, b0);
  const out = [];
  let s = a0, d = 0;
  for (let i = a0; i <= b0; i++) {
    const x = i < b0 ? text[i] : ',';
    if (i < b0) {
      if (x === '\\') { i++; continue; }
      if (x === '"' || x === "'") { for (i++; i < b0 && text[i] !== x && text[i] !== '\n'; i++) if (text[i] === '\\') i++; continue; }
      if (x === '/' && text[i + 1] === '*') { const e = text.indexOf('*/', i + 2); i = e < 0 ? b0 : e + 1; continue; }
      if (x === '(' || x === '[') { d++; continue; }
      if (x === ')' || x === ']') { if (d) d--; continue; }
    }
    if (x === ',' && !d) {
      const [sa, sb] = trimSpan(text, s, i);
      if (sb > sa) out.push({ text: DECLS.strip(text.slice(sa, sb)).trim(), range: makeRange(starts, sa, sb) });
      s = i + 1;
    }
  }
  return { text: DECLS.strip(raw).trim(), selectors: out };
};
const nestExpand = (parentSel, childSel) => {
  if (!parentSel) return childSel;
  const p = parentSel.includes(',') ? `:is(${parentSel})` : parentSel;
  if (childSel.includes('&')) return childSel.replace(/&/g, p);
  if (/^[>+~]/.test(childSel)) return `${p} ${childSel}`;
  return `${p} ${childSel}`;
};
const parseScopePrelude = prelude => {
  const s = prelude.trim();
  let start = '', end = '', i = 0;
  if (s[0] === '(') {
    let d = 0, j = 0;
    for (; j < s.length; j++) { if (s[j] === '(') d++; else if (s[j] === ')') { d--; if (!d) break; } }
    start = s.slice(1, j).trim();
    i = j + 1;
  }
  const rest = s.slice(i).trim();
  const m = /^to\s*\(([\s\S]*)\)$/i.exec(rest);
  if (m) end = m[1].trim();
  return { start, end };
};
const parseSheetInspect = (text, root, ownerNode, isUa, layerOrder, anonCounter) => {
  const starts = lineTable(text);
  const rules = [];
  const registerLayer = name => {
    if (!layerOrder.has(name)) layerOrder.set(name, layerOrder.size);
    return layerOrder.get(name);
  };
  const visitBlock = (lo, hi, ctx, inStyleRule) => {
    let decls = [];
    const flushNestedDecls = () => {
      if (!decls.length || !ctx.parentSel) { decls = []; return; }
      const d0 = decls[0][0], d1 = decls[decls.length - 1][3];
      const styleInfo = parseDeclListInspect(text, d0, d1, starts, decls);
      const selParts = ctx.parentSelectors.map(s => ({ text: s.text, range: s.range }));
      rules.push({
        selectorList: { text: ctx.parentSel, selectors: selParts },
        expandedSelectors: selParts.map(s => s.text),
        styleInfo, cssText: text.slice(d0, d1).trim(),
        media: ctx.media, supports: ctx.supports, containers: ctx.containers,
        scopes: ctx.scopes, layers: ctx.layers, layerRank: ctx.layerRank,
        nestingSelectors: ctx.nesting, root, isUa,
      });
      decls = [];
    };
    const handleRule = (hs, he, bs, be, rctx) => {
      const [ha, hb] = trimSpan(text, hs, he);
      if (hb <= ha) return;
      const head = text.slice(ha, hb);
      if (head[0] === '@') {
        const m = /^@(-?[a-zA-Z_][-\w]*)/.exec(head);
        if (!m) return;
        const atName = lc(m[1]);
        const prelude = DECLS.strip(head.slice(m[0].length)).trim();
        const atRange = makeRange(starts, ha, hb);
        if (atName === 'layer') {
          if (bs < 0) {
            for (const part of prelude.split(',')) {
              const nm = part.trim();
              if (nm) registerLayer(rctx.layerPrefix ? rctx.layerPrefix + '.' + nm : nm);
            }
            return;
          }
          const full = prelude ? (rctx.layerPrefix ? rctx.layerPrefix + '.' + prelude : prelude)
            : (rctx.layerPrefix ? rctx.layerPrefix + '.' : '') + '__anon_' + (++anonCounter.n);
          const rank = registerLayer(full);
          const nextLayers = [...rctx.layers, { text: prelude, range: atRange }];
          visitBlock(bs, be, { ...rctx, layerPrefix: full, layerRank: rank, layers: nextLayers }, !!rctx.parentSel);
          return;
        }
        if (bs < 0) return;
        if (atName === 'media') {
          if (!$.media(prelude)) return;
          visitBlock(bs, be, { ...rctx, media: [...rctx.media, { text: prelude, source: 'mediaRule', range: atRange }] }, !!rctx.parentSel);
        } else if (atName === 'supports') {
          if (!supportsText(prelude, text)) return;
          visitBlock(bs, be, { ...rctx, supports: [...rctx.supports, { text: prelude, active: true, range: atRange }] }, !!rctx.parentSel);
        } else if (atName === 'container') {
          const T = CSSV.tokenize(prelude);
          let cname = '';
          if (T[0] && T[0].t === 'i' && T[0].l !== 'not') cname = T[0].v;
          visitBlock(bs, be, { ...rctx, containers: [...rctx.containers, { text: prelude, name: cname || undefined, range: atRange }] }, !!rctx.parentSel);
        } else if (atName === 'scope') {
          const sp = parseScopePrelude(prelude);
          visitBlock(bs, be, { ...rctx, scopes: [...rctx.scopes, { text: prelude, start: sp.start, end: sp.end, owner: ownerNode, range: atRange }] }, !!rctx.parentSel);
        } else if (atName === 'starting-style') {
          visitBlock(bs, be, rctx, !!rctx.parentSel);
        }
        return;
      }
      if (bs < 0) return;
      const selectorList = splitSelectorsWithRanges(text, ha, hb, starts);
      if (!selectorList.selectors.length) return;
      const expandedSelectors = selectorList.selectors.map(s => nestExpand(rctx.parentSel, s.text));
      const ownDecls = [];
      const childItems = [];
      let sawChild = false;
      const trail = [];
      scanBodyOffsets(text, bs, be, (s, colon, ve, de) => {
        if (!sawChild) ownDecls.push([s, colon, ve, de]);
        else trail.push([s, colon, ve, de]);
      }, (c0, c1, c2, c3) => {
        if (trail.length) childItems.push({ kind: 'decls', spans: trail.splice(0) });
        sawChild = true;
        childItems.push({ kind: 'rule', c0, c1, c2, c3 });
      });
      if (trail.length) childItems.push({ kind: 'decls', spans: trail.splice(0) });
      const styleInfo = parseDeclListInspect(text, bs, be, starts, ownDecls);
      const cssText = ownDecls.length ? text.slice(ownDecls[0][0], ownDecls[ownDecls.length - 1][3]).trim() : '';
      rules.push({
        selectorList, expandedSelectors, styleInfo, cssText,
        media: rctx.media, supports: rctx.supports, containers: rctx.containers,
        scopes: rctx.scopes, layers: rctx.layers, layerRank: rctx.layerRank,
        nestingSelectors: rctx.nesting, root, isUa,
      });
      if (childItems.length) {
        const subCtx = {
          ...rctx,
          parentSel: expandedSelectors.join(', '),
          parentSelectors: selectorList.selectors,
          nesting: [...rctx.nesting, selectorList.text],
        };
        for (const ch of childItems) {
          if (ch.kind === 'decls') {
            const d0 = ch.spans[0][0], d1 = ch.spans[ch.spans.length - 1][3];
            const si = parseDeclListInspect(text, d0, d1, starts, ch.spans);
            rules.push({
              selectorList, expandedSelectors, styleInfo: si, cssText: text.slice(d0, d1).trim(),
              media: rctx.media, supports: rctx.supports, containers: rctx.containers,
              scopes: rctx.scopes, layers: rctx.layers, layerRank: rctx.layerRank,
              nestingSelectors: rctx.nesting, root, isUa,
            });
          } else {
            handleRule(ch.c0, ch.c1, ch.c2, ch.c3, subCtx);
          }
        }
      }
    };
    scanBodyOffsets(text, lo, hi,
      inStyleRule ? (s, colon, ve, de) => { decls.push([s, colon, ve, de]); } : null,
      (hs, he, bs, be) => {
        if (decls.length) flushNestedDecls();
        handleRule(hs, he, bs, be, ctx);
      });
    if (decls.length) flushNestedDecls();
  };
  visitBlock(0, text.length, {
    parentSel: '', parentSelectors: [], nesting: [],
    media: [], supports: [], containers: [], scopes: [],
    layers: [], layerPrefix: '', layerRank: 1e9,
  }, false);
  return rules;
};
const collectAllRoots = () => {
  const roots = [document];
  const stack = [document];
  while (stack.length) {
    const n = stack.pop();
    if ($.kind(n) === 1) {
      const sh = $.shadow(n, false);
      if (sh) { roots.push(sh); stack.push(sh); }
    }
    for (let c = $.first(n); c; c = $.next(c)) stack.push(c);
  }
  return roots;
};
const collectSheetEntries = cascade => {
  const out = new Map();
  const addWithImports = (s, root, origin = 'regular') => {
    if (!s || out.has(s)) return;
    out.set(s, { root, origin });
    try {
      for (const r of sheetRules(s)) {
        if (r instanceof CSSImportRule && r.styleSheet) addWithImports(r.styleSheet, root, origin);
      }
    } catch {}
    // The registry keeps stable sheet IDs. Matching instead follows the
    // current document/adoption order, with imports before the parent.
    cascade?.push(s);
  };
  for (const root of collectAllRoots()) {
    for (const s of styleSheetsOf(root)) addWithImports(s, root, 'regular');
    for (const s of (root[ADOPTED] || [])) addWithImports(s, root, 'regular');
  }
  for (const s of inspectorSheets) addWithImports(s, document, 'inspector');
  return out;
};
const applySheetEditText = (sheet, entry, newText) => {
  const d = sheet[SH];
  entry.text = newText;
  entry.current = newText;
  d.rules = null;
  d.src = null;
  d.revision = (d.revision || 0) + 1;
  entry.revision = d.revision;
  if (d.rule) {
    const o = ownerOf(sheet);
    if (o) {
      if (!o[IMPORTS]) hide(o, IMPORTS, new Map());
      o[IMPORTS].set(d.href, newText);
      const topSheet = sheetOf(o);
      if (topSheet) {
        const parentText = sheetSource(topSheet);
        const turn = hide(o, IMPORTED, ++importSeq);
        giveText(o, parentText);
        if (/@import/i.test(parentText)) {
          // Rebuild combined native text synchronously using cached imports map.
          const inlineImports = (src, seen) => src.replace(/@import\s+(?:url\(\s*)?(?:"([^"]+)"|'([^']+)'|([^)\s;]+))\s*\)?([^;]*);/gi, (m, u1, u2, u3, media) => {
            const rawUrl = u1 || u2 || u3;
            let resolved;
            try { resolved = new URL(rawUrl, K.baseURL()).href; } catch { return ''; }
            if (seen.has(resolved)) return '';
            seen.add(resolved);
            const impText = o[IMPORTS]?.get(resolved);
            if (impText == null) return m;
            const body = inlineImports(impText, seen);
            const mt = (media || '').trim();
            return mt ? `@media ${mt} {\n${body}\n}` : body;
          });
          if (o[IMPORTED] === turn) giveText(o, inlineImports(parentText, new Set()), parentText);
        }
      }
    }
  } else if (d.owner) {
    entry.edited = true;
    writeSheet(sheet, newText);
  } else {
    d.text = newText;
    syncAdopted();
    readFonts(sheet, newText, d.base || K.baseURL());
  }
  $.touch();
  $.post('sheet', JSON.stringify({ event: 'Changed', id: entry.id }));
};
const inspectSheets = {
  watch(enabled) {
    observed = enabled ? new Map() : null;
    if (enabled) this.refresh();
  },
  text(id) {
    if (observed) for (const entry of observed.values()) if (entry.id === id) return entry.text;
    return null;
  },
  byId(id) {
    if (observed) for (const [sheet, entry] of observed) if (entry.id === id) return [sheet, entry];
    return null;
  },
  refresh(cascade) {
    if (!observed) return;
    const found = collectSheetEntries(cascade);
    const remove = (s, entry) => {
      observed.delete(s);
      $.post('sheet', JSON.stringify({ event: 'Removed', id: entry.id }));
    };
    for (const [s, entry] of observed) if (!found.has(s)) remove(s, entry);
    for (const [s, meta] of found) {
      const d = s[SH], n = d.owner, inline = n && $.name(n) === 'style';
      const old = observed.get(s);
      const domText = inline ? $.text(n) : null;
      const rawText = inline ? (old?.edited && old.domText === domText ? old.text : domText) : sheetSource(s);
      if (old) {
        old.root = meta.root;
        if (inline && old.domText !== domText) {
          remove(s, old);
        } else {
          if (old.current === rawText && old.revision === d.revision) continue;
          if (!inline || old.edited) {
            old.current = rawText;
            if (d.made || d.rule || old.edited) old.text = rawText;
            old.revision = d.revision;
            $.post('sheet', JSON.stringify({ event: 'Changed', id: old.id }));
            continue;
          }
          if (old.revision !== d.revision) {
            old.revision = d.revision;
            $.post('sheet', JSON.stringify({ event: 'Changed', id: old.id }));
            continue;
          }
          remove(s, old);
        }
      }
      const id = ++serial;
      const text = rawText;
      observed.set(s, { id, text, current: text, domText, revision: d.revision, root: meta.root, origin: meta.origin, edited: false });
      const lines = text.split(/\r\n?|\n/);
      const isConstructed = !!d.made;
      const header = {
        sourceURL: s.href || (inline && K.url !== 'about:blank' ? K.url : ''),
        origin: meta.origin, title: s.title || '', disabled: s.disabled,
        isInline: !!inline && K.url !== 'about:blank',
        isMutable: true, isConstructed, startLine: 0, startColumn: 0, length: text.length,
        endLine: lines.length - 1, endColumn: lines[lines.length - 1].length,
      };
      if (n) header.ownerNode = $.backendId(n);
      $.post('sheet', JSON.stringify({ event: 'Added', id, header }));
    }
  },
  edit(p) {
    this.refresh();
    const { action } = p;
    if (action === 'forcePseudoState') {
      const el = $.inspectedNode(p.nodeId);
      if (!el || $.kind(el) !== 1) return { error: 'Could not find node with given id' };
      const bits = { active: 1, focus: 2, hover: 4, visited: 8, 'focus-within': 16, 'focus-visible': 32, target: 64 };
      let mask = 0;
      for (const st of p.forcedPseudoClasses || []) mask |= (bits[st] || 0);
      $.forcePseudo(el, mask);
      return {};
    }
    if (action === 'createStyleSheet') {
      const s = new CSSStyleSheet();
      inspectorSheets.push(s);
      syncAdopted();
      this.refresh();
      const entry = observed?.get(s);
      return { id: entry?.id || 0 };
    }
    if (action === 'setStyleSheetText') {
      const pair = this.byId(p.id);
      if (!pair) return { error: 'No style sheet with given id found' };
      applySheetEditText(pair[0], pair[1], p.text);
      return {};
    }
    if (action === 'setStyleTexts') {
      const bySheet = new Map();
      const results = new Array(p.edits.length);
      for (let i = 0; i < p.edits.length; i++) {
        const ed = p.edits[i];
        const pair = this.byId(ed.id);
        if (!pair) return { error: 'No style sheet with given id found' };
        if (!bySheet.has(ed.id)) bySheet.set(ed.id, { pair, items: [] });
        bySheet.get(ed.id).items.push({ index: i, range: ed.range, text: ed.text, fullId: ed.styleSheetId });
      }
      for (const { pair, items } of bySheet.values()) {
        const [sheet, entry] = pair;
        let text = entry.text;
        const starts = lineTable(text);
        const mapped = items.map(it => ({
          ...it,
          a: lcToPos(starts, text.length, it.range.startLine, it.range.startColumn),
          b: lcToPos(starts, text.length, it.range.endLine, it.range.endColumn),
        }));
        mapped.sort((x, y) => y.a - x.a || y.b - x.b);
        const deltas = [];
        for (const it of mapped) {
          text = text.slice(0, it.a) + it.text + text.slice(it.b);
          deltas.push({ index: it.index, a: it.a, len: it.text.length, oldLen: it.b - it.a, fullId: it.fullId });
        }
        applySheetEditText(sheet, entry, text);
        const newStarts = lineTable(text);
        // Compute final offsets after earlier edits shifted later ones.
        const asc = [...deltas].sort((x, y) => x.a - y.a);
        let shift = 0;
        for (const d of asc) {
          const ns = d.a + shift, ne = ns + d.len;
          shift += d.len - d.oldLen;
          const parsed = parseDeclListInspect(text, ns, ne, newStarts, null);
          results[d.index] = { styleSheetId: d.fullId, cssText: text.slice(ns, ne), ...parsed };
        }
      }
      return { styles: results };
    }
    if (action === 'setRuleSelector') {
      const pair = this.byId(p.id);
      if (!pair) return { error: 'No style sheet with given id found' };
      const [sheet, entry] = pair;
      const starts = lineTable(entry.text);
      const a = lcToPos(starts, entry.text.length, p.range.startLine, p.range.startColumn);
      const b = lcToPos(starts, entry.text.length, p.range.endLine, p.range.endColumn);
      const newText = entry.text.slice(0, a) + p.selector + entry.text.slice(b);
      applySheetEditText(sheet, entry, newText);
      const newStarts = lineTable(newText);
      return { selectorList: splitSelectorsWithRanges(newText, a, a + p.selector.length, newStarts) };
    }
    if (action === 'addRule') {
      const pair = this.byId(p.id);
      if (!pair) return { error: 'No style sheet with given id found' };
      const [sheet, entry] = pair;
      const starts = lineTable(entry.text);
      const a = lcToPos(starts, entry.text.length, p.location.startLine, p.location.startColumn);
      const b = lcToPos(starts, entry.text.length, p.location.endLine, p.location.endColumn);
      const newText = entry.text.slice(0, a) + p.ruleText + entry.text.slice(b);
      applySheetEditText(sheet, entry, newText);
      const newStarts = lineTable(newText);
      const brace = p.ruleText.indexOf('{');
      const close = p.ruleText.lastIndexOf('}');
      const headEnd = brace >= 0 ? a + brace : a + p.ruleText.length;
      const bodyStart = brace >= 0 ? a + brace + 1 : headEnd;
      const bodyEnd = close > brace ? a + close : bodyStart;
      const selectorList = splitSelectorsWithRanges(newText, a, headEnd, newStarts);
      const styleInfo = parseDeclListInspect(newText, bodyStart, bodyEnd, newStarts, null);
      return {
        rule: {
          styleSheetId: p.styleSheetId,
          selectorList,
          origin: entry.origin || 'regular',
          style: { styleSheetId: p.styleSheetId, cssText: newText.slice(bodyStart, bodyEnd).trim(), ...styleInfo },
        },
      };
    }
    return { error: 'Unknown CSS edit action' };
  },
};
const INSPECT_PSEUDOS = ['before', 'after', 'marker', 'backdrop', 'first-line', 'first-letter', 'selection', 'placeholder'];
// Report authored, UA, shadow, imported, constructed, nested, scoped and
// container-qualified rules in exact native cascade order with source ranges.
K.matchedStyles = (el, prefix) => {
  const cascade = [];
  inspectSheets.refresh(cascade);
  const parsedSheets = [];
  if (!uaParsedCache) {
    const uaText = $.uaCss();
    uaParsedCache = parseSheetInspect(uaText, null, null, true, new Map(), { n: 0 });
  }
  parsedSheets.push({ origin: 'user-agent', styleSheetId: undefined, rules: uaParsedCache });
  if (observed) {
    const layersByRoot = new Map();
    const anonCounter = { n: 0 };
    for (const sheet of cascade) {
      const entry = observed.get(sheet);
      const media = sheet.media.mediaText;
      if (sheet.disabled || (media && !$.media(media))) continue;
      const rootKey = entry.root || document;
      let layerOrder = layersByRoot.get(rootKey);
      if (!layerOrder) layersByRoot.set(rootKey, layerOrder = new Map());
      const owner = sheet[SH].owner || null;
      const parsed = parseSheetInspect(entry.text, rootKey, owner, false, layerOrder, anonCounter);
      parsedSheets.push({ origin: entry.origin || 'regular', styleSheetId: prefix + entry.id, rules: parsed });
    }
  }
  const matchFor = (node, pe) => {
    const hits = [];
    let seq = 0;
    for (const sh of parsedSheets) {
      const originRank = sh.origin === 'user-agent' ? 0 : sh.origin === 'inspector' ? 3 : 2;
      for (const r of sh.rules) {
        const contStr = r.containers.length ? r.containers.map(c => c.text).join('\n') : '';
        const scopeArr = r.scopes.length ? r.scopes.flatMap(s => [s.start, s.end, s.owner]) : null;
        const matchingSelectors = [];
        let bestSpec = -1, bestProx = 1e9, bestTree = 0;
        for (let i = 0; i < r.expandedSelectors.length; i++) {
          const res = $.matchInspect(node, r.expandedSelectors[i], pe, r.root, contStr, scopeArr, r.isUa);
          if (!res) continue;
          matchingSelectors.push(i);
          const [spec, prox, isHost, isSlotted, isPart] = res;
          const treeRank = isPart ? 2 : isSlotted ? 1 : isHost ? -1 : 0;
          if (spec > bestSpec || (spec === bestSpec && prox < bestProx)) {
            bestSpec = spec;
            bestProx = prox;
            bestTree = treeRank;
          }
        }
        if (!matchingSelectors.length) continue;
        const style = {
          ...(sh.styleSheetId ? { styleSheetId: sh.styleSheetId } : {}),
          cssText: r.cssText,
          cssProperties: r.styleInfo.cssProperties,
          shorthandEntries: r.styleInfo.shorthandEntries,
          ...(sh.styleSheetId ? { range: r.styleInfo.range } : {}),
        };
        const rule = {
          origin: sh.origin,
          ...(sh.styleSheetId ? { styleSheetId: sh.styleSheetId } : {}),
          selectorList: r.selectorList,
          style,
          ...(r.media.length ? { media: r.media } : {}),
          ...(r.supports.length ? { supports: r.supports } : {}),
          ...(r.containers.length ? { containerQueries: r.containers } : {}),
          ...(r.scopes.length ? { scopes: r.scopes.map(({ text, range }) => ({ text, range })) } : {}),
          ...(r.layers.length ? { layers: r.layers } : {}),
          ...(r.nestingSelectors.length ? { nestingSelectors: r.nestingSelectors } : {}),
        };
        hits.push({
          entry: { matchingSelectors, rule },
          key: [originRank, bestTree, r.layerRank, bestSpec, -bestProx, seq++],
        });
      }
    }
    hits.sort((a, b) => {
      for (let i = 0; i < 6; i++) if (a.key[i] !== b.key[i]) return a.key[i] - b.key[i];
      return 0;
    });
    return hits.map(h => h.entry);
  };
  const inspect = node => {
    const result = { matchedCSSRules: matchFor(node, '') };
    if ($.attr(node, 'style') != null) result.inlineStyle = JSON.parse(K.inspectStyle(node, true)).inlineStyle;
    return result;
  };
  const pseudoElements = [];
  for (const pe of INSPECT_PSEUDOS) {
    const matches = matchFor(el, pe);
    if (matches.length) pseudoElements.push({ pseudoType: pe, matches });
  }
  const inherited = [];
  const flatParent = n => {
    const sl = K.shadows ? slotOf(n) : null;
    if (sl) return sl;
    const p = $.parent(n);
    if (!p) return null;
    if ($.kind(p) === 1) return p;
    if ($.kind(p) === 11) return $.hostOf(p) || null;
    return null;
  };
  for (let parent = flatParent(el); parent; parent = flatParent(parent)) inherited.push(inspect(parent));
  return JSON.stringify({ ...inspect(el), inherited, ...(pseudoElements.length ? { pseudoElements } : {}) });
};
return { SELECT, supportsText, CSSStyleSheet, sheetOf, styleSheetsOf, syncAdopted, giveText, lowered, inspectSheets, scanBodyOffsets };
})();
