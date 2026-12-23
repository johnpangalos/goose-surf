// ------------------------------------------------------ CSS Typed OM
const { declaredMap, computedMap, CSSFACTORIES } = (() => {
const V = $.symbol('style value');
const { tokenize, UNITS, numText, splitComma } = CSSV;
const make = (C, d) => { const o = Object.create(C.prototype); hide(o, V, d); return o; };
const ofKind = (o, C) => o instanceof C && o[V];
// Keyword and unit values both store a scalar in v. Check the interface
// before converting a setter argument or reading the shared slot.
const valueData = (o, C) => {
  const data = ofKind(o, C);
  if (!data) throw new TypeError('Illegal invocation');
  return data;
};
const PRINT = {}; // how each kind of value is written
class CSSStyleValue {
  constructor() { illegal(); }
  toString() { return textOf(this); }
  static parse(p, t) { need(2, arguments, "'parse' on 'CSSStyleValue'"); return parseValue(str(p), str(t), "'parse' on 'CSSStyleValue'")[0]; }
  static parseAll(p, t) { need(2, arguments, "'parseAll' on 'CSSStyleValue'"); return parseValue(str(p), str(t), "'parseAll' on 'CSSStyleValue'"); }
}
tag(CSSStyleValue, 'CSSStyleValue');
const textOf = o => { for (let p = Object.getPrototypeOf(o); p; p = Object.getPrototypeOf(p)) { const f = PRINTERS.get(p); if (f) return f(o, o[V]); } return o[V].text; };
const PRINTERS = new Map();
const printer = (C, f) => PRINTERS.set(C.prototype, f);
const opaque = (prop, text) => make(CSSStyleValue, { text, prop });
const image = (prop, text) => make(CSSImageValue, { text, prop });
class CSSImageValue extends CSSStyleValue {}
tag(CSSImageValue, 'CSSImageValue');
K.cssImageURL = value => {
  const d = ofKind(value, CSSImageValue);
  if (!d || !/^url\(/i.test(d.text)) return;
  try { return new URL(unquote(d.text.slice(4, -1).trim()), K.baseURL()).href; } catch {}
};
class CSSKeywordValue extends CSSStyleValue {
  constructor(v) { need(1, arguments, "'CSSKeywordValue'"); v = str(v); if (v === '') throw new TypeError("Failed to construct 'CSSKeywordValue': The input must not be empty."); return make(new.target, { v }); }
  get value() { return valueData(this, CSSKeywordValue).v; }
  set value(v) { const data = valueData(this, CSSKeywordValue); v = str(v); if (v === '') throw new TypeError("Failed to set the 'value' property on 'CSSKeywordValue': The input must not be empty."); data.v = v; }
}
tag(CSSKeywordValue, 'CSSKeywordValue');
printer(CSSKeywordValue, (o, d) => CSSV.idText(d.v));
const keyword = v => new CSSKeywordValue(v);
// Lists by index: CSSUnparsedValue, CSSTransformValue, CSSNumericArray.
const byIndex = (o, check, frozen) => new Proxy(o, {
  get(t, k) { const i = indexKey(k); return i >= 0 ? t[V].list[i] : Reflect.get(t, k, t); },
  has(t, k) { const i = indexKey(k); return i >= 0 ? i < t[V].list.length : k in t; },
  set(t, k, v) { const i = indexKey(k); if (i < 0) return Reflect.set(t, k, v, t); if (frozen) return false; v = check(v); const l = t[V].list; if (i > l.length) throw new RangeError('The index is beyond the end of the list.'); l[i] = v; return true; },
  ownKeys(t) { return [...t[V].list.keys()].map(String).concat(Reflect.ownKeys(t)); },
  getOwnPropertyDescriptor(t, k) { const i = indexKey(k), l = t[V].list; return i >= 0 ? (i < l.length ? { value: l[i], enumerable: true, configurable: true, writable: !frozen } : undefined) : Reflect.getOwnPropertyDescriptor(t, k); },
});
const listy = C => { for (const m of ['entries', 'keys', 'values', 'forEach']) Object.defineProperty(C.prototype, m, { value: Array.prototype[m], writable: true, configurable: true, enumerable: true }); hide(C.prototype, Symbol.iterator, Array.prototype[Symbol.iterator]); };
class CSSVariableReferenceValue {
  constructor(v, f = null) { need(1, arguments, "'CSSVariableReferenceValue'"); v = str(v); if (!/^--./.test(v)) throw new TypeError("Failed to construct 'CSSVariableReferenceValue': Invalid custom property name"); if (f !== null && !(f instanceof CSSUnparsedValue)) throw new TypeError("Failed to construct 'CSSVariableReferenceValue': parameter 2 is not of type 'CSSUnparsedValue'."); hide(this, V, { v, f }); }
  get variable() { return this[V].v; }
  set variable(v) { v = str(v); if (!/^--./.test(v)) throw new TypeError("Failed to set the 'variable' property on 'CSSVariableReferenceValue': Invalid custom property name"); this[V].v = v; }
  get fallback() { return this[V].f; }
}
tag(CSSVariableReferenceValue, 'CSSVariableReferenceValue');
class CSSUnparsedValue extends CSSStyleValue {
  constructor(members) { need(1, arguments, "'CSSUnparsedValue'"); const list = [...members].map(member); return byIndex(make(new.target, { list }), member); }
  get length() { return this[V].list.length; }
}
const member = m => (m instanceof CSSVariableReferenceValue ? m : str(m));
listy(CSSUnparsedValue);
tag(CSSUnparsedValue, 'CSSUnparsedValue');
printer(CSSUnparsedValue, (o, d) => {
  let s = '', previous = '';
  for (const m of d.list) {
    const t = typeof m === 'string' ? m : `var(${CSSV.idText(m.variable)}${m.fallback ? ',' + m.fallback : ''})`;
    if (!t) continue;
    if (previous && CSSV.joinsName(previous, t)) s += '/**/';
    s += t;
    previous = t;
  }
  return s;
});
// The pieces of a value with var() in it.
const unparsed = text => {
  const comments = text.includes('/*') ? [] : null;
  const T = tokenize(text, comments), list = [];
  let at = 0, index = 0;
  // Strip comments only where the tokenizer consumed them. Delimiters
  // inside strings and URLs belong to the value itself.
  const append = end => {
    let part = '';
    if (comments) while (index < comments.length && comments[index][0] < end) {
      const [start, stop] = comments[index++];
      if (start < at) continue;
      part += text.slice(at, start);
      at = stop;
    }
    part += text.slice(at, end);
    if (part) list.push(part);
  };
  const walk = tokens => {
    for (const t of tokens) {
      if (t.t === 'f' && t.l === 'var' && t.a.length && t.a[0].t === 'i') {
        append(t.s);
        const comma = t.a.findIndex(x => x.t === 'c' && x.v === ',');
        const end = t.e - (text[t.e - 1] === ')' ? 1 : 0);
        list.push(new CSSVariableReferenceValue(t.a[0].v, comma < 0 ? null : unparsed(text.slice(t.a[comma].e, end))));
        at = t.e;
      } else if (t.a) walk(t.a);
    }
  };
  walk(T);
  append(text.length);
  return new CSSUnparsedValue(list);
};

// ----------------------------------------------------------- numbers
const BASES = ['length', 'angle', 'time', 'frequency', 'resolution', 'flex', 'percent'];
const unitType = u => (u === 'number' ? {} : u === 'percent' ? { percent: 1 } : { [UNITS[u.toLowerCase()][0]]: 1 });
const clean = t => { const o = {}; for (const b of BASES) if (t[b]) o[b] = t[b]; if (t.percentHint) o.percentHint = t.percentHint; return o; };
const same = (a, b) => BASES.every(k => (a[k] || 0) === (b[k] || 0)) && (a.percentHint || '') === (b.percentHint || '');
const hinted = (t, h) => { const o = { ...t, percentHint: h }; if (o.percent) { o[h] = (o[h] || 0) + o.percent; delete o.percent; } return o; };
const addTypes = (a, b) => {
  if (a.percentHint && b.percentHint && a.percentHint !== b.percentHint) return null;
  if (a.percentHint && !b.percentHint) b = hinted(b, a.percentHint); else if (b.percentHint && !a.percentHint) a = hinted(a, b.percentHint);
  if (BASES.every(k => (a[k] || 0) === (b[k] || 0))) return clean({ ...a, percentHint: a.percentHint });
  if (!a.percent && !b.percent) return null;
  for (const h of BASES) { if (h === 'percent') continue; const x = hinted(a, h), y = hinted(b, h); if (BASES.every(k => (x[k] || 0) === (y[k] || 0))) return clean(x); }
  return null;
};
const mulTypes = (a, b) => {
  if (a.percentHint && b.percentHint && a.percentHint !== b.percentHint) return null;
  if (a.percentHint && !b.percentHint) b = hinted(b, a.percentHint); else if (b.percentHint && !a.percentHint) a = hinted(a, b.percentHint);
  const o = { percentHint: a.percentHint };
  for (const k of BASES) { const n = (a[k] || 0) + (b[k] || 0); if (n) o[k] = n; }
  return clean(o);
};
const typeOfAll = (list, f, what) => { let t = null; for (const x of list) { t = t === null ? x[V].type : f(t, x[V].type); if (!t) throw new TypeError(`Failed to ${what}: Incompatible types`); } return t; };
const numberish = v => { if (v instanceof CSSNumericValue) return v; if (typeof v === 'number') { if (!Number.isFinite(v)) throw new TypeError('The provided double value is non-finite.'); return unit(v, 'number'); } v = Number(v); if (!Number.isFinite(v)) throw new TypeError('The provided value is not a number or a CSSNumericValue.'); return unit(v, 'number'); };
const unit = (v, u) => make(CSSUnitValue, { v, u, type: unitType(u) });
const simple = l => l.every(x => x instanceof CSSUnitValue && x[V].u === l[0][V].u);
class CSSNumericValue extends CSSStyleValue {
  constructor() { super(); }
  add(...a) { a = a.map(numberish); const l = [...(this instanceof CSSMathSum ? this[V].list : [this]), ...a]; if (simple(l)) return unit(l.reduce((s, x) => s + x[V].v, 0), l[0][V].u); return new CSSMathSum(...l); }
  sub(...a) { return this.add(...a.map(numberish).map(negated)); }
  mul(...a) {
    a = a.map(numberish);
    const l = [...(this instanceof CSSMathProduct ? this[V].list : [this]), ...a];
    if (l.every(x => x instanceof CSSUnitValue)) { const k = l.filter(x => x[V].u !== 'number'); if (k.length <= 1) return unit(l.reduce((s, x) => s * x[V].v, 1), k.length ? k[0][V].u : 'number'); }
    return new CSSMathProduct(...l);
  }
  div(...a) { return this.mul(...a.map(numberish).map(x => { if (x instanceof CSSUnitValue && x[V].u === 'number') { if (x[V].v === 0) throw new RangeError("Can't divide-by-zero"); return unit(1 / x[V].v, 'number'); } return x instanceof CSSMathInvert ? x[V].value : new CSSMathInvert(x); })); }
  min(...a) { const l = [...(this instanceof CSSMathMin ? this[V].list : [this]), ...a.map(numberish)]; if (simple(l)) return unit(Math.min(...l.map(x => x[V].v)), l[0][V].u); return new CSSMathMin(...l); }
  max(...a) { const l = [...(this instanceof CSSMathMax ? this[V].list : [this]), ...a.map(numberish)]; if (simple(l)) return unit(Math.max(...l.map(x => x[V].v)), l[0][V].u); return new CSSMathMax(...l); }
  equals(...a) { return a.map(numberish).every(x => alike(this, x)); }
  to(u) {
    need(1, arguments, "'to' on 'CSSNumericValue'");
    u = unitName(str(u));
    if (!u) fail('SyntaxError', "Failed to execute 'to' on 'CSSNumericValue': Invalid unit for conversion");
    const s = sumOf(this);
    if (!s || s.length !== 1) throw new TypeError("Failed to execute 'to' on 'CSSNumericValue': Cannot convert the value to a single unit");
    const r = fromSum(s[0], u);
    if (!r) throw new TypeError(`Failed to execute 'to' on 'CSSNumericValue': Cannot convert to ${u}`);
    return r;
  }
  toSum(...us) {
    us = us.map(u => { const n = unitName(str(u)); if (!n) fail('SyntaxError', "Failed to execute 'toSum' on 'CSSNumericValue': Invalid unit for conversion"); return n; });
    const s = sumOf(this);
    if (!s) throw new TypeError("Failed to execute 'toSum' on 'CSSNumericValue': Invalid value for conversion");
    if (!us.length) { const l = s.map(x => { const k = Object.keys(x.m); if (k.length > 1 || (k.length && x.m[k[0]] !== 1)) throw new TypeError("Failed to execute 'toSum' on 'CSSNumericValue': Type of value is incompatible with units"); return unit(x.v, k[0] || 'number'); }); l.sort((a, b) => (a.unit < b.unit ? -1 : a.unit > b.unit ? 1 : 0)); return new CSSMathSum(...l); }
    const left = s.slice(), out = us.map(u => { let t = 0; for (let i = 0; i < left.length; i++) { const r = fromSum(left[i], u); if (r) { t += r[V].v; left.splice(i--, 1); } } return unit(t, u); });
    if (left.length) throw new TypeError("Failed to execute 'toSum' on 'CSSNumericValue': Type of value is incompatible with units");
    return new CSSMathSum(...out);
  }
  type() { return clean(this[V].type); }
  static parse(t) {
    need(1, arguments, "'parse' on 'CSSNumericValue'");
    const T = tokenize(str(t));
    const x = T.length === 1 ? numericFrom(T[0]) : null;
    if (!x) fail('SyntaxError', "Failed to execute 'parse' on 'CSSNumericValue': Invalid math expression");
    return x;
  }
}
const unitName = u => { const l = lc(u); if (l === 'number' || l === 'percent') return l; return UNITS[l] ? l : null; };
const negated = x => (x instanceof CSSUnitValue ? unit(-x[V].v, x[V].u) : x instanceof CSSMathNegate ? x[V].value : new CSSMathNegate(x));
const alike = (a, b) => { if (Object.getPrototypeOf(a) !== Object.getPrototypeOf(b)) return false; if (a instanceof CSSUnitValue) return a[V].v === b[V].v && a[V].u === b[V].u; const x = partsOf(a), y = partsOf(b); return x.length === y.length && x.every((v, i) => alike(v, y[i])); };
const partsOf = a => (a instanceof CSSMathClamp ? [a[V].lower, a[V].value, a[V].upper] : a[V].list || [a[V].value]);
// A value as a sum of products of units, or null.
const sumOf = x => {
  if (x instanceof CSSUnitValue) { const u = x[V].u, d = u === 'number' || u === 'percent' ? null : UNITS[u.toLowerCase()]; if (d && d[1]) return [{ v: x[V].v * d[1], m: { [{ length: 'px', angle: 'deg', time: 's', frequency: 'hz', resolution: 'dppx', flex: 'fr' }[d[0]]]: 1 } }]; return [{ v: x[V].v, m: u === 'number' ? {} : { [u]: 1 } }]; }
  const key = m => Object.keys(m).sort().map(k => k + m[k]).join();
  if (x instanceof CSSMathSum) { const out = []; for (const i of x[V].list) { const s = sumOf(i); if (!s) return null; for (const p of s) { const o = out.find(q => key(q.m) === key(p.m)); if (o) o.v += p.v; else out.push({ v: p.v, m: p.m }); } } let t = null; for (const p of out) { let u = {}; for (const k in p.m) for (let n = Math.abs(p.m[k]); n--;) { const b = unitType(k); u = mulTypes(u, p.m[k] < 0 ? Object.fromEntries(Object.entries(b).map(([y, z]) => [y, -z])) : b); } t = t ? addTypes(t, u) : u; if (!t) return null; } return out; }
  if (x instanceof CSSMathNegate) { const s = sumOf(x[V].value); return s && s.map(p => ({ v: -p.v, m: p.m })); }
  if (x instanceof CSSMathInvert) { const s = sumOf(x[V].value); if (!s || s.length !== 1) return null; return [{ v: 1 / s[0].v, m: Object.fromEntries(Object.entries(s[0].m).map(([k, n]) => [k, -n])) }]; }
  if (x instanceof CSSMathProduct) { let out = [{ v: 1, m: {} }]; for (const i of x[V].list) { const s = sumOf(i); if (!s) return null; const n = []; for (const a of out) for (const b of s) { const m = { ...a.m }; for (const k in b.m) { m[k] = (m[k] || 0) + b.m[k]; if (!m[k]) delete m[k]; } n.push({ v: a.v * b.v, m }); } out = n; } return out; }
  if (x instanceof CSSMathMin || x instanceof CSSMathMax) { const l = x[V].list.map(sumOf); if (l.some(s => !s || s.length !== 1) || l.some(s => key(s[0].m) !== key(l[0][0].m))) return null; return [{ v: Math[x instanceof CSSMathMin ? 'min' : 'max'](...l.map(s => s[0].v)), m: l[0][0].m }]; }
  if (x instanceof CSSMathClamp) { const l = partsOf(x).map(sumOf); if (l.some(s => !s || s.length !== 1) || l.some(s => key(s[0].m) !== key(l[0][0].m))) return null; return [{ v: Math.max(l[0][0].v, Math.min(l[1][0].v, l[2][0].v)), m: l[0][0].m }]; }
  return null;
};
const fromSum = (p, u) => {
  const ks = Object.keys(p.m);
  if (ks.length > 1 || (ks.length && p.m[ks[0]] !== 1)) return null;
  const from = ks[0] || 'number';
  if (from === u) return unit(p.v, u);
  if (from === 'number' || u === 'number' || from === 'percent' || u === 'percent') return null;
  const a = UNITS[from.toLowerCase()], b = UNITS[u.toLowerCase()];
  return a[0] === b[0] && a[1] && b[1] ? unit((p.v * a[1]) / b[1], u) : null;
};
tag(CSSNumericValue, 'CSSNumericValue');
class CSSUnitValue extends CSSNumericValue {
  constructor(v, u) { need(2, arguments, "'CSSUnitValue'"); v = Number(v); if (!Number.isFinite(v)) throw new TypeError("Failed to construct 'CSSUnitValue': The provided double value is non-finite."); const n = unitName(str(u)); if (!n) throw new TypeError(`Failed to construct 'CSSUnitValue': Invalid unit: ${u}`); return make(new.target, { v, u: n, type: unitType(n) }); }
  get value() { return valueData(this, CSSUnitValue).v; }
  set value(v) { const data = valueData(this, CSSUnitValue); v = Number(v); if (!Number.isFinite(v)) throw new TypeError("Failed to set the 'value' property on 'CSSUnitValue': The provided double value is non-finite."); data.v = v; }
  get unit() { return valueData(this, CSSUnitValue).u; }
}
tag(CSSUnitValue, 'CSSUnitValue');
printer(CSSUnitValue, (o, d) => { const n = numText(d.v); return d.u === 'number' ? n : d.u === 'percent' ? n + '%' : n + d.u; });
class CSSNumericArray { constructor() { illegal(); } get length() { return this[V].list.length; } }
listy(CSSNumericArray);
tag(CSSNumericArray, 'CSSNumericArray');
const numericArray = list => byIndex(make(CSSNumericArray, { list }), x => x, true);
class CSSMathValue extends CSSNumericValue { get operator() { return this[V].op; } }
tag(CSSMathValue, 'CSSMathValue');
const mathList = (C, name, op, f) => {
  const K2 = class extends CSSMathValue {
    constructor(...a) { const list = a.map(numberish); if (!list.length) fail('SyntaxError', `Failed to construct '${name}': Arguments can't be empty`); return make(new.target, { list, op, type: typeOfAll(list, f, `construct '${name}'`) }); }
    get values() { const d = this[V]; return d.array || (d.array = numericArray(d.list)); }
  };
  Object.defineProperty(K2, 'name', { value: name, configurable: true });
  tag(K2, name);
  return K2;
};
const CSSMathSum = mathList(null, 'CSSMathSum', 'sum', addTypes), CSSMathProduct = mathList(null, 'CSSMathProduct', 'product', mulTypes), CSSMathMin = mathList(null, 'CSSMathMin', 'min', addTypes), CSSMathMax = mathList(null, 'CSSMathMax', 'max', addTypes);
class CSSMathNegate extends CSSMathValue { constructor(x) { need(1, arguments, "'CSSMathNegate'"); x = numberish(x); return make(new.target, { value: x, op: 'negate', type: x[V].type }); } get value() { return this[V].value; } }
tag(CSSMathNegate, 'CSSMathNegate');
class CSSMathInvert extends CSSMathValue { constructor(x) { need(1, arguments, "'CSSMathInvert'"); x = numberish(x); const t = {}; for (const k of BASES) if (x[V].type[k]) t[k] = -x[V].type[k]; if (x[V].type.percentHint) t.percentHint = x[V].type.percentHint; return make(new.target, { value: x, op: 'invert', type: t }); } get value() { return this[V].value; } }
tag(CSSMathInvert, 'CSSMathInvert');
class CSSMathClamp extends CSSMathValue { constructor(a, b, c) { need(3, arguments, "'CSSMathClamp'"); [a, b, c] = [a, b, c].map(numberish); return make(new.target, { lower: a, value: b, upper: c, op: 'clamp', type: typeOfAll([a, b, c], addTypes, "construct 'CSSMathClamp'") }); } get lower() { return this[V].lower; } get value() { return this[V].value; } get upper() { return this[V].upper; } }
tag(CSSMathClamp, 'CSSMathClamp');
const mathTexts = (x, nested, bare) => {
  const d = x[V], open = bare ? '' : nested ? '(' : 'calc(', close = bare ? '' : ')';
  if (x instanceof CSSUnitValue) return textOf(x);
  const sub = y => mathTexts(y, true, false);
  if (x instanceof CSSMathMin || x instanceof CSSMathMax) return `${d.op}(${d.list.map(y => mathTexts(y, true, true)).join(', ')})`;
  if (x instanceof CSSMathClamp) return `clamp(${partsOf(x).map(y => mathTexts(y, true, true)).join(', ')})`;
  if (x instanceof CSSMathSum) return open + d.list.map((y, i) => (i === 0 ? sub(y) : y instanceof CSSMathNegate ? ' - ' + sub(y[V].value) : ' + ' + sub(y))).join('') + close;
  if (x instanceof CSSMathNegate) return open + '-' + sub(d.value) + close;
  if (x instanceof CSSMathProduct) return open + d.list.map((y, i) => (i === 0 ? sub(y) : y instanceof CSSMathInvert ? ' / ' + sub(y[V].value) : ' * ' + sub(y))).join('') + close;
  if (x instanceof CSSMathInvert) return open + '1 / ' + sub(d.value) + close;
  return d.text;
};
printer(CSSMathValue, o => mathTexts(o, false, false));
// From a token: a number with its unit, or a calculation; null for others.
const numericFrom = t => {
  if (t.t === 'n') return unit(t.n, 'number');
  if (t.t === 'p') return unit(t.n, 'percent');
  if (t.t === 'd') { const u = unitName(t.u); return u ? unit(t.n, u) : null; }
  if (t.t !== 'f' || !CSSV.MATH.has(t.l)) return null;
  const tree = CSSV.mathTree(t);
  if (!tree) return null;
  try { const x = fromTree(tree); if (!x) return null; return t.l === 'calc' && x instanceof CSSUnitValue ? new CSSMathSum(x) : x; } catch { return null; }
};
const absolute = (a, b) => { const x = UNITS[a[V].u], y = UNITS[b[V].u]; return !!x && !!y && x[0] === y[0] && !!x[1] && !!y[1]; };
const fromTree = x => {
  switch (x.k) {
    case 'n': return unit(x.v, x.u === '' ? 'number' : x.u === '%' ? 'percent' : unitName(x.u));
    case '+': {
      const l = [];
      for (const c of x.a) {
        const y = fromTree(c);
        if (!y) return null;
        for (const z of y instanceof CSSMathSum ? y[V].list : [y]) {
          if (z instanceof CSSUnitValue) {
            const j = l.findIndex(o => o instanceof CSSUnitValue && (o[V].u === z[V].u || absolute(o, z)));
            if (j >= 0) { const o = l[j], [p] = sumOf(o), [q] = sumOf(z); l[j] = o[V].u === z[V].u ? unit(o[V].v + z[V].v, o[V].u) : unit(p.v + q.v, Object.keys(p.m)[0]); continue; }
          }
          l.push(z);
        }
      }
      return new CSSMathSum(...l);
    }
    case '*': {
      const l = x.a.map(fromTree);
      if (l.includes(null)) return null;
      if (l.every(y => y instanceof CSSUnitValue) && l.filter(y => y[V].u !== 'number').length <= 1) return l[0].mul(...l.slice(1));
      return new CSSMathProduct(...l);
    }
    case '-': { const y = fromTree(x.a[0]); return y && new CSSMathNegate(y); }
    case '/': { const y = fromTree(x.a[0]); return y && new CSSMathInvert(y); }
    case 'f': { const l = x.a.map(fromTree); if (l.includes(null)) return null; if (x.name === 'min') return new CSSMathMin(...l); if (x.name === 'max') return new CSSMathMax(...l); if (x.name === 'clamp') return new CSSMathClamp(...l); return null; }
  }
  return null;
};

// A typed declaration keeps the operands of a calculation. Converting
// through the CSS parser would fold them, and retaining the JavaScript
// objects would let later writes to a CSSUnitValue change the declaration.
const mathTree = (x, canonical = true) => {
  const d = x[V];
  if (x instanceof CSSUnitValue) {
    if (!canonical) return { k:'n', v:d.v, u:d.u === 'number' ? '' : d.u === 'percent' ? '%' : d.u };
    const [n] = sumOf(x), u = Object.keys(n.m)[0] || '';
    return { k:'n', v:n.v, u:u === 'percent' ? '%' : u };
  }
  const a = partsOf(x).map(y => mathTree(y, canonical));
  const k = { sum:'+', product:'*', negate:'-', invert:'/' }[d.op];
  return k ? { k, a } : { k:'f', name:d.op, a };
};
const mathClass = { '+':CSSMathSum, '*':CSSMathProduct, '-':CSSMathNegate, '/':CSSMathInvert,
  min:CSSMathMin, max:CSSMathMax, clamp:CSSMathClamp };
const readTyped = x => {
  if (x.k === 'keyword') return keyword(x.v);
  if (x.k === 'n') return fromTree(x);
  const ctor = mathClass[x.name || x.k];
  return new ctor(...x.a.map(readTyped));
};
const mathCSS = tree => {
  const text = CSSV.mathTextOf(tree);
  return tree.k === 'f' ? text : 'calc(' + text + ')';
};
const componentText = v => v instanceof CSSMathValue ? mathCSS(mathTree(v)) : textOf(v);

// -------------------------------------------------------- transforms
class CSSTransformComponent {
  constructor() { illegal(); }
  get is2D() { return this[V].flat; }
  set is2D(v) { this[V].flat = !!v; }
  toMatrix() { const t = textOf2(this); if (CSSV.some(tokenize(t), x => x.t === 'p' || (x.t === 'd' && UNITS[x.u] && !UNITS[x.u][1]))) throw new TypeError("Failed to execute 'toMatrix' on 'CSSTransformComponent': Lengths must be absolute"); return new DOMMatrix(t); }
  toString() { return textOf2(this); }
}
tag(CSSTransformComponent, 'CSSTransformComponent');
const textOf2 = o => { for (let p = Object.getPrototypeOf(o); p; p = Object.getPrototypeOf(p)) { const f = PRINTERS.get(p); if (f) return f(o, o[V]); } return ''; };
const typed = (x, kinds, what) => { const t = x[V].type; const ok = kinds.some(k => (k === 'number' ? same(t, {}) : k === 'lp' ? same(t, { length: 1 }) || same(t, { percent: 1 }) || (t.length === 1 && t.percentHint === 'length') : same(t, { [k]: 1 }))); if (!ok) throw new TypeError(`Failed to construct '${what}': the value has the wrong type`); return x; };
const field = (C, name, kinds, what) => Object.defineProperty(C.prototype, name, { get() { return this[V][name]; }, set(v) { v = kinds[0] === 'number' ? numberish(v) : numericArg(v); this[V][name] = typed(v, kinds, what); }, configurable: true, enumerable: true });
const numericArg = v => { if (!(v instanceof CSSNumericValue)) throw new TypeError("parameter is not of type 'CSSNumericValue'."); return v; };
class CSSTranslate extends CSSTransformComponent {
  constructor(x, y, z) { need(2, arguments, "'CSSTranslate'"); const flat = z === undefined; return make(new.target, { x: typed(numericArg(x), ['lp'], 'CSSTranslate'), y: typed(numericArg(y), ['lp'], 'CSSTranslate'), z: flat ? unit(0, 'px') : typed(numericArg(z), ['length'], 'CSSTranslate'), flat }); }
}
field(CSSTranslate, 'x', ['lp'], 'CSSTranslate'); field(CSSTranslate, 'y', ['lp'], 'CSSTranslate'); field(CSSTranslate, 'z', ['length'], 'CSSTranslate');
tag(CSSTranslate, 'CSSTranslate');
printer(CSSTranslate, (o, d) => (d.flat ? `translate(${componentText(d.x)}, ${componentText(d.y)})` : `translate3d(${componentText(d.x)}, ${componentText(d.y)}, ${componentText(d.z)})`));
class CSSRotate extends CSSTransformComponent {
  constructor(x, y, z, a) { if (arguments.length !== 1 && arguments.length < 4) throw new TypeError(`Failed to construct 'CSSRotate': Valid arities are: [1, 4], but ${arguments.length} arguments provided.`); if (arguments.length === 1) return make(new.target, { x: unit(0, 'number'), y: unit(0, 'number'), z: unit(1, 'number'), angle: typed(numericArg(x), ['angle'], 'CSSRotate'), flat: true }); return make(new.target, { x: typed(numberish(x), ['number'], 'CSSRotate'), y: typed(numberish(y), ['number'], 'CSSRotate'), z: typed(numberish(z), ['number'], 'CSSRotate'), angle: typed(numericArg(a), ['angle'], 'CSSRotate'), flat: false }); }
}
for (const k of ['x', 'y', 'z']) field(CSSRotate, k, ['number'], 'CSSRotate');
field(CSSRotate, 'angle', ['angle'], 'CSSRotate');
tag(CSSRotate, 'CSSRotate');
printer(CSSRotate, (o, d) => (d.flat ? `rotate(${componentText(d.angle)})` : `rotate3d(${componentText(d.x)}, ${componentText(d.y)}, ${componentText(d.z)}, ${componentText(d.angle)})`));
class CSSScale extends CSSTransformComponent {
  constructor(x, y, z) { need(2, arguments, "'CSSScale'"); const flat = z === undefined; return make(new.target, { x: typed(numberish(x), ['number'], 'CSSScale'), y: typed(numberish(y), ['number'], 'CSSScale'), z: flat ? unit(1, 'number') : typed(numberish(z), ['number'], 'CSSScale'), flat }); }
}
for (const k of ['x', 'y', 'z']) field(CSSScale, k, ['number'], 'CSSScale');
tag(CSSScale, 'CSSScale');
printer(CSSScale, (o, d) => (d.flat ? `scale(${componentText(d.x)}, ${componentText(d.y)})` : `scale3d(${componentText(d.x)}, ${componentText(d.y)}, ${componentText(d.z)})`));
const zeroUnit = x => x instanceof CSSUnitValue && x[V].v === 0;
const angled = (C, name, fields, print) => { for (const f of fields) field(C, f, ['angle'], name); Object.defineProperty(C.prototype, 'is2D', { get() { return true; }, set() {}, configurable: true, enumerable: true }); tag(C, name); printer(C, print); };
class CSSSkew extends CSSTransformComponent { constructor(a, b) { need(2, arguments, "'CSSSkew'"); return make(new.target, { ax: typed(numericArg(a), ['angle'], 'CSSSkew'), ay: typed(numericArg(b), ['angle'], 'CSSSkew'), flat: true }); } }
angled(CSSSkew, 'CSSSkew', ['ax', 'ay'], (o, d) => (zeroUnit(d.ay) ? `skew(${componentText(d.ax)})` : `skew(${componentText(d.ax)}, ${componentText(d.ay)})`));
class CSSSkewX extends CSSTransformComponent { constructor(a) { need(1, arguments, "'CSSSkewX'"); return make(new.target, { ax: typed(numericArg(a), ['angle'], 'CSSSkewX'), flat: true }); } }
angled(CSSSkewX, 'CSSSkewX', ['ax'], (o, d) => `skewX(${componentText(d.ax)})`);
class CSSSkewY extends CSSTransformComponent { constructor(a) { need(1, arguments, "'CSSSkewY'"); return make(new.target, { ay: typed(numericArg(a), ['angle'], 'CSSSkewY'), flat: true }); } }
angled(CSSSkewY, 'CSSSkewY', ['ay'], (o, d) => `skewY(${componentText(d.ay)})`);
const perspectiveArg = v => { if (v instanceof CSSNumericValue) return typed(v, ['length'], 'CSSPerspective'); const k = v instanceof CSSKeywordValue ? v : keyword(v); if (lc(k.value) !== 'none') throw new TypeError("Failed to construct 'CSSPerspective': Must pass length or none to CSSPerspective"); return k; };
class CSSPerspective extends CSSTransformComponent { constructor(l) { need(1, arguments, "'CSSPerspective'"); return make(new.target, { length: perspectiveArg(l), flat: false }); } get length() { return this[V].length; } set length(v) { this[V].length = perspectiveArg(v); } get is2D() { return false; } set is2D(v) {} toMatrix() { const l = this[V].length; if (!(l instanceof CSSUnitValue)) return super.toMatrix(); if (!UNITS[l[V].u][1]) throw new TypeError("Failed to execute 'toMatrix' on 'CSSPerspective': Lengths must be absolute"); const m = new DOMMatrix(); m.m34 = -1 / Math.max(1, l[V].v * UNITS[l[V].u][1]); return m; } }
tag(CSSPerspective, 'CSSPerspective');
printer(CSSPerspective, (o, d) => `perspective(${d.length instanceof CSSUnitValue && d.length[V].v < 0 ? `calc(${d.length})` : componentText(d.length)})`);
class CSSMatrixComponent extends CSSTransformComponent { constructor(m, o) { need(1, arguments, "'CSSMatrixComponent'"); if (!(m instanceof DOMMatrixReadOnly)) throw new TypeError("Failed to construct 'CSSMatrixComponent': parameter 1 is not of type 'DOMMatrixReadOnly'."); return make(new.target, { matrix: m instanceof DOMMatrix ? m : DOMMatrix.fromMatrix(m), flat: o && o.is2D !== undefined ? !!o.is2D : m.is2D }); } get matrix() { return this[V].matrix; } set matrix(m) { this[V].matrix = m instanceof DOMMatrix ? m : DOMMatrix.fromMatrix(m); } }
tag(CSSMatrixComponent, 'CSSMatrixComponent');
printer(CSSMatrixComponent, (o, d) => { const m = DOMMatrix.fromMatrix(d.matrix); if (d.flat) return `matrix(${['a', 'b', 'c', 'd', 'e', 'f'].map(k => numText(m[k])).join(', ')})`; return `matrix3d(${[...m.toFloat64Array()].map(numText).join(', ')})`; });
class CSSTransformValue extends CSSStyleValue {
  constructor(l) { need(1, arguments, "'CSSTransformValue'"); const list = [...l].map(transformPart); if (!list.length) throw new TypeError("Failed to construct 'CSSTransformValue': CSSTransformValue must have at least one component"); return byIndex(make(new.target, { list }), transformPart); }
  get length() { return this[V].list.length; }
  get is2D() { return this[V].list.every(x => x.is2D); }
  toMatrix() { let m = new DOMMatrix(); for (const x of this[V].list) m = m.multiply(x.toMatrix()); return m; }
}
const transformPart = x => { if (!(x instanceof CSSTransformComponent)) throw new TypeError("The provided value is not of type 'CSSTransformComponent'."); return x; };
listy(CSSTransformValue);
tag(CSSTransformValue, 'CSSTransformValue');
printer(CSSTransformValue, (o, d) => d.list.map(String).join(' '));
const transformFrom = t => {
  const a = splitComma(t.a).map(p => (p.length === 1 ? p[0].t === 'i' ? p[0].l : numericFrom(p[0]) : null));
  if (a.includes(null)) return null;
  const px0 = () => unit(0, 'px'), n1 = () => unit(1, 'number'), len = x => (x instanceof CSSUnitValue && x[V].u === 'number' && x[V].v === 0 ? px0() : x), ang = x => (x instanceof CSSUnitValue && x[V].u === 'number' ? unit(x[V].v, 'deg') : x);
  switch (t.l) {
    case 'translate': return new CSSTranslate(len(a[0]), a.length > 1 ? len(a[1]) : px0());
    case 'translatex': return new CSSTranslate(len(a[0]), px0());
    case 'translatey': return new CSSTranslate(px0(), len(a[0]));
    case 'translatez': return new CSSTranslate(px0(), px0(), len(a[0]));
    case 'translate3d': return new CSSTranslate(len(a[0]), len(a[1]), len(a[2]));
    case 'scale': return new CSSScale(a[0], a.length > 1 ? a[1] : a[0]);
    case 'scalex': return new CSSScale(a[0], n1());
    case 'scaley': return new CSSScale(n1(), a[0]);
    case 'scalez': return new CSSScale(n1(), n1(), a[0]);
    case 'scale3d': return new CSSScale(a[0], a[1], a[2]);
    case 'rotate': return new CSSRotate(ang(a[0]));
    case 'rotatex': return new CSSRotate(1, 0, 0, ang(a[0]));
    case 'rotatey': return new CSSRotate(0, 1, 0, ang(a[0]));
    case 'rotatez': return new CSSRotate(0, 0, 1, ang(a[0]));
    case 'rotate3d': return new CSSRotate(a[0], a[1], a[2], ang(a[3]));
    case 'skew': return new CSSSkew(ang(a[0]), a.length > 1 ? ang(a[1]) : unit(0, 'deg'));
    case 'skewx': return new CSSSkewX(ang(a[0]));
    case 'skewy': return new CSSSkewY(ang(a[0]));
    case 'perspective': return new CSSPerspective(a[0]);
    case 'matrix': case 'matrix3d': { const l = a.map(x => (x instanceof CSSUnitValue ? x[V].v : NaN)); return l.some(x => x !== x) ? null : new CSSMatrixComponent(new DOMMatrixReadOnly(l)); }
  }
  return null;
};

// ----------------------------------------------------------- colours
class CSSColorValue extends CSSStyleValue {
  static parse(t) {
    need(1, arguments, "'parse' on 'CSSColorValue'");
    const T = tokenize(str(t)), c = T.length === 1 && !CSSV.WIDE.has(T[0].l) && (T[0].t === 'i' && $.systemColor(T[0].l, false) >= 0 ? null : CSSV.computing({ color: () => null, unit: () => undefined }, () => CSSV.readColor(T[0])));
    if (c === null && T[0].t === 'i' && $.systemColor(T[0].l, false) >= 0) return keyword(T[0].l);
    if (!c || !c.c) fail('SyntaxError', "Failed to execute 'parse' on 'CSSColorValue': Invalid color expression");
    const pct = x => unit((x || 0) * 100, 'percent'), num = x => unit(x || 0, 'number'), deg = x => unit(x || 0, 'deg'), a = pct(c.a), r = c.raw || c, [x, y, z] = r.c;
    switch (r.sp) {
      case 'hsl': return new CSSHSL(deg(x), unit(y || 0, 'percent'), unit(z || 0, 'percent'), a);
      case 'hwb': return new CSSHWB(deg(x), unit(y || 0, 'percent'), unit(z || 0, 'percent'), a);
      case 'lab': return new CSSLab(unit(x || 0, 'percent'), num(y), num(z), a);
      case 'lch': return new CSSLCH(unit(x || 0, 'percent'), unit(y || 0, 'percent'), deg(z), a);
      case 'oklab': return new CSSOKLab(pct(x), num(y), num(z), a);
      case 'oklch': return new CSSOKLCH(pct(x), pct(y), deg(z), a);
    }
    if (c.old) return new CSSRGB(num(x * 255), num(y * 255), num(z * 255), a);
    return new CSSColor(c.sp, [num(x), num(y), num(z)], a);
  }
}
tag(CSSColorValue, 'CSSColorValue');
const COMP = {
  // how each kind of channel takes plain numbers, and what types it allows
  rgb: [v => unit(v * 100, 'percent'), t => same(t, {}) || same(t, { percent: 1 })],
  pct: [v => unit(v * 100, 'percent'), t => same(t, { percent: 1 })],
  num: [v => unit(v, 'number'), t => same(t, {}) || same(t, { percent: 1 })],
  hue: [v => unit(v, 'deg'), t => same(t, { angle: 1 })],
  angle: [null, t => same(t, { angle: 1 })],
};
const channel = (v, kind, alpha) => {
  const [from, ok] = COMP[kind];
  if (typeof v === 'number' && from) return from(v);
  if (v instanceof CSSNumericValue) { if (!ok(v[V].type)) fail('SyntaxError', 'Invalid type for a colour channel'); return v; }
  if (!from) throw new TypeError("The provided value is not of type 'CSSNumericValue'.");
  if (v instanceof CSSKeywordValue || (v === undefined && kind === 'hue')) return v || keyword('undefined');
  v = str(v);
  if (lc(v) !== 'none' || alpha) fail('SyntaxError', 'Invalid colour channel');
  return keyword('none');
};
const colour = (name, channels, print) => {
  const C = { [name]: class extends CSSColorValue {
    constructor(a, b, c, alpha = 1) { need(3, arguments, `'${name}'`); const d = {}; [a, b, c].forEach((v, i) => { d[channels[i][0]] = channel(v, channels[i][1]); }); d.alpha = channel(alpha, 'pct', true); return make(new.target, d); }
  } }[name];
  for (const [k, kind] of [...channels, ['alpha', 'pct']]) Object.defineProperty(C.prototype, k, { get() { return this[V][k]; }, set(v) { this[V][k] = channel(v, kind, k === 'alpha'); }, configurable: true, enumerable: true });
  tag(C, name);
  printer(C, (o, d) => { const l = channels.map(([k]) => d[k]), al = d.alpha instanceof CSSUnitValue && d.alpha[V].v === 100 ? '' : ` / ${d.alpha}`; return print ? print(l, d.alpha) : `${lc(name.slice(3))}(${l.join(' ')}${al})`; });
  return C;
};
const CSSRGB = colour('CSSRGB', [['r', 'rgb'], ['g', 'rgb'], ['b', 'rgb']]);
const CSSHSL = colour('CSSHSL', [['h', 'hue'], ['s', 'pct'], ['l', 'pct']]);
const CSSHWB = colour('CSSHWB', [['h', 'angle'], ['w', 'pct'], ['b', 'pct']]);
const CSSLab = colour('CSSLab', [['l', 'pct'], ['a', 'num'], ['b', 'num']]);
const CSSLCH = colour('CSSLCH', [['l', 'pct'], ['c', 'pct'], ['h', 'hue']]);
const CSSOKLab = colour('CSSOKLab', [['l', 'pct'], ['a', 'num'], ['b', 'num']]);
const CSSOKLCH = colour('CSSOKLCH', [['l', 'pct'], ['c', 'pct'], ['h', 'hue']]);
class CSSColor extends CSSColorValue {
  constructor(space, channels, alpha = 1) { need(2, arguments, "'CSSColor'"); return make(new.target, { space: space instanceof CSSKeywordValue ? space : keyword(space), list: [...channels].map(v => channel(v, 'rgb')), alpha: channel(alpha, 'pct', true) }); }
  get colorSpace() { return this[V].space; }
  set colorSpace(v) { this[V].space = v instanceof CSSKeywordValue ? v : keyword(v); }
  get channels() { return this[V].list; }
  set channels(v) { this[V].list = [...v].map(x => channel(x, 'rgb')); }
  get alpha() { return this[V].alpha; }
  set alpha(v) { this[V].alpha = channel(v, 'pct', true); }
}
tag(CSSColor, 'CSSColor');
printer(CSSColor, (o, d) => `color(${d.space} ${d.list.join(' ')} / ${d.alpha})`);

// ---------------------------------------------------- style to objects
// May a property have several values, between commas?
const CLASSLESS = new Set(['column-rule-width', 'anchor-scope', 'will-change', 'text-shadow', 'font-family', 'transition-property']);
const isList = p => { if (CLASSLESS.has(p)) return false; const d = CSSP.PROPS.get(p); return !!d && (/#$/.test(d.syntax) || p === 'transition-property' || p === 'box-shadow') && p !== 'quotes'; };
const COLORS = p => /color$/.test(p) || p === 'fill' || p === 'stroke';
// A single serialized term can still stand for a list or a box of
// four values. Its CSS text alone does not give it a numeric type.
const compound = /^(?:border-image-(?:width|slice|outset|repeat)|column-rule-(?:width|style))$/;
const gridLine = /^grid-(?:row|column)-(?:start|end)$/;
const reifyOne = (p, text, computed) => {
  if ((compound.test(p) || p === 'paint-order' && text !== 'normal' || p === 'position-visibility' && text.includes(' ')) && !CSSV.WIDE.has(text)) return opaque(p, text);
  if (p === 'background-size') text = text.replace(/ auto$/, '');
  if (!computed && /timing-function$/.test(p)) text = text === 'steps(1, start)' ? 'step-start' : text === 'steps(1)' ? 'step-end' : text;
  const T = tokenize(text);
  if (p === 'transform' && T.length && T.every(t => t.t === 'f')) { try { const l = T.map(transformFrom); if (!l.includes(null)) return new CSSTransformValue(l); } catch {} }
  if (T.length === 1) {
    const t = T[0];
    if (t.t === 'i') return COLORS(p) && t.l !== 'currentcolor' && CSSV.readColor(t) ? opaque(p, text) : OPAQUE_WORDS.has(p) && !/^(none|auto|normal)$/.test(t.l) && !CSSV.WIDE.has(t.l) ? opaque(p, text) : keyword(p === 'text-rendering' ? t.l : t.v);
    if (t.t === 'u' || (t.t === 'f' && /^(url|image-set|.*gradient)$/.test(t.l))) return /image|^cursor$|^content$|^shape-outside$/.test(p) ? image(p, text) : opaque(p, text);
    if (!OPAQUE_NUMBERS.has(p) && !gridLine.test(p)) { const n = numericFrom(t); if (n) return n; }
  }
  return opaque(p, text);
};
const OPAQUE_WORDS = new Set(['font-family', 'transition-property', 'vertical-align', 'will-change']);
const OPAQUE_NUMBERS = new Set(['aspect-ratio', 'border-image-slice', 'border-image-width', 'border-image-outset', 'rotate', 'scale', 'translate', 'object-position', 'vertical-align']);
const hasVar = text => CSSV.some(tokenize(text), CSSP.substitutes);
// JS trim() also drops identifier characters such as U+1680 and U+FEFF.
const trimCSSWhitespace = s => {
  const ws = c => c === 32 || c === 9 || c === 10 || c === 12 || c === 13;
  let a = 0, b = s.length;
  while (a < b && ws(s.charCodeAt(a))) a++;
  while (a < b && ws(s.charCodeAt(b - 1))) b--;
  return s.slice(a, b);
};
const reify = (p, text, computed) => {
  if (p.startsWith('--') || hasVar(text)) return [unparsed(text)];
  if (!CSSP.PROPS.has(p)) { const T = tokenize(text); return [T.length === 1 && T[0].t === 'i' && CSSV.WIDE.has(T[0].l) ? keyword(T[0].v) : opaque(p, text)]; }
  return (isList(p) ? CSSP.splitList(text, trimCSSWhitespace) : [text]).map(t => reifyOne(p, t, computed));
};
const propArg = (p, what) => { const n = p.startsWith('--') ? p : lc(p); if (n.startsWith('--') ? n.length > 2 : CSSP.isProperty(n)) return n; throw new TypeError(`Failed to execute ${what}: Invalid propertyName: ${p}`); };
const parseValue = (p, text, what) => {
  const n = propArg(p, what), r = CSSP.parse(n, text);
  if (!r || (n.startsWith('--') && text.trim() === '')) throw new TypeError(`Failed to execute ${what}: The value provided ('${text}') could not be parsed as a '${p}'.`);
  const q = n.startsWith('--') ? n : CSSP.resolveName(n), sh = CSSP.SHORTS.get(q);
  return reify(q, n.startsWith('--') ? text : r.raw !== undefined ? r.raw : sh ? sh.longs.every(l => r[l] === r[sh.longs[0]] && CSSV.WIDE.has(r[l])) ? r[sh.longs[0]] : sh.text(l => r[l]) : r[q]);
};
// What a value given to a map says for property p.
const given = (p, v, what) => {
  const bad = () => { throw new TypeError(`Failed to execute ${what}: Invalid type for property`); };
  if (!(v instanceof CSSStyleValue)) { v = str(v); const r = CSSP.parse(p, v); if (!r) bad(); return r.raw !== undefined ? r.raw : p.startsWith('--') ? v : p in r ? r[p] : v; }
  const d = v[V], text = textOf(v);
  if (v instanceof CSSUnparsedValue) return text;
  if (d.prop && d.prop !== p) bad();
  if (p.startsWith('--')) return text;
  if (v instanceof CSSTransformValue && p !== 'transform') bad();
  if (p === 'shape-image-threshold' && v instanceof CSSNumericValue && !same(d.type, {})) bad();
  if (v instanceof CSSNumericValue && ((OPAQUE_NUMBERS.has(p) && !compound.test(p)) || gridLine.test(p))) bad();
  if (CSSP.SHORTS.has(p) && !d.prop && !CSSV.WIDE.has(lc(text))) bad();
  if (v instanceof CSSKeywordValue && COLORS(p) && lc(text) !== 'currentcolor' && CSSV.readColor(tokenize(text)[0] || {})) bad();
  let r = CSSP.parse(p, text);
  if (!r && v instanceof CSSNumericValue && d.u !== 'fr') r = CSSP.parse(p, v instanceof CSSUnitValue ? `calc(${text})` : text);
  if (!r || r.raw !== undefined) bad();
  const out = p in r ? r[p] : text;
  if (v instanceof CSSUnitValue) { if (!CSSP.SHORTS.has(p) && d.u === 'number' && !/^(calc\()?[-+.\d]/.test(out)) bad(); if (d.u === 'number' && /[a-z%]/.test(out.replace(/^calc\(|[eE]/g, ''))) bad(); }
  return out;
};
const M = $.symbol('style map');
const mapValues = (source, p) => {
  const typed = source.typed?.(p);
  if (typed) return [readTyped(typed)];
  const text = source.get(p);
  return text === '' ? [] : reify(p, text, source.sorted);
};
// Each operation reads the backing map, independent of public method overrides.
const readMapProperty = (map, args, what) => {
  if (!map || !Object.hasOwn(map, M)) throw new TypeError('Illegal invocation');
  need(1, args, what);
  const n = propArg(str(args[0]), what);
  return mapValues(map[M], n.startsWith('--') ? n : CSSP.resolveName(n));
};
class StylePropertyMapReadOnly {
  constructor() { illegal(); }
  get(p) { return readMapProperty(this, arguments, "'get' on 'StylePropertyMapReadOnly'")[0]; }
  getAll(p) { return readMapProperty(this, arguments, "'getAll' on 'StylePropertyMapReadOnly'"); }
  has(p) { return readMapProperty(this, arguments, "'has' on 'StylePropertyMapReadOnly'").length > 0; }
  get size() { return this[M].names().length; }
  *entries() { const l = this[M].sorted ? sortedNames(this) : this[M].names(); for (const n of l) yield [n, mapValues(this[M], n)]; }
  *keys() { for (const e of this.entries()) yield e[0]; }
  *values() { for (const e of this.entries()) yield e[1]; }
  forEach(f, t) { for (const [k, v] of this.entries()) f.call(t, v, k, this); }
}
const sortedNames = o => o[M].names().slice().sort((a, b) => { const x = a.startsWith('--') ? 2 : a[0] === '-' ? 1 : 0, y = b.startsWith('--') ? 2 : b[0] === '-' ? 1 : 0; return x - y || (a < b ? -1 : a > b ? 1 : 0); });
hide(StylePropertyMapReadOnly.prototype, Symbol.iterator, StylePropertyMapReadOnly.prototype.entries);
tag(StylePropertyMapReadOnly, 'StylePropertyMapReadOnly');
class StylePropertyMap extends StylePropertyMapReadOnly {
  set(p, ...vs) {
    need(1, arguments, "'set' on 'StylePropertyMap'");
    const what = "'set' on 'StylePropertyMap'", n = propArg(str(p), what), q = n.startsWith('--') ? n : CSSP.resolveName(n);
    if (!vs.length || (vs.length > 1 && !isList(q))) throw new TypeError(`Failed to execute ${what}: Invalid type for property`);
    if (vs.length > 1 && vs.some(v => v instanceof CSSUnparsedValue || (typeof v === 'string' && hasVar(v)) || (v instanceof CSSKeywordValue && CSSV.WIDE.has(lc(v.value))))) throw new TypeError(`Failed to execute ${what}: Invalid type for property`);
    const text = vs.map(v => given(q, v, what)).join(', ');
    this[M].set(q, text, what, vs.length === 1 ? vs[0] : null);
  }
  append(p, ...vs) {
    need(1, arguments, "'append' on 'StylePropertyMap'");
    const what = "'append' on 'StylePropertyMap'", n = propArg(str(p), what), q = n.startsWith('--') ? n : CSSP.resolveName(n);
    // A filter chain is one typed value on read. Append its functions
    // in order and validate the combined declaration before saving it.
    const filters = q === 'filter' || q === 'backdrop-filter';
    if (!filters && !isList(q)) throw new TypeError(`Failed to execute ${what}: Property does not support multiple values`);
    if (!vs.length) return;
    if (vs.some(v => v instanceof CSSUnparsedValue || (typeof v === 'string' && (hasVar(v) || CSSV.WIDE.has(lc(v.trim())))) || (v instanceof CSSKeywordValue && CSSV.WIDE.has(lc(v.value))))) throw new TypeError(`Failed to execute ${what}: Invalid type for property`);
    const now = this[M].get(q), add = vs.map(v => given(q, v, what));
    if (now ? hasVar(now) : this[M].names().includes(q)) throw new TypeError(`Failed to execute ${what}: Cannot append to a list containing a variable reference`);
    this[M].set(q, [...(now ? [now] : []), ...add].join(filters ? ' ' : ', '), what);
  }
  delete(p) { need(1, arguments, "'delete' on 'StylePropertyMap'"); const n = propArg(str(p), "'delete' on 'StylePropertyMap'"); this[M].remove(n); }
  clear() { this[M].clear(); }
}
tag(StylePropertyMap, 'StylePropertyMap');
const declaredMap = (load, save) => {
  const o = Object.create(StylePropertyMap.prototype);
  hide(o, M, {
    get: p => DECLS.get(load(), p),
    typed: p => load().get(p)?.typed,
    names: () => [...load().keys()],
    set(p, t, what, value) {
      const m = load();
      if (!DECLS.declare(m, p, t, false, false)) throw new TypeError(`Failed to execute ${what}: Invalid type for property`);
      const e = m.get(p);
      if (e && !p.startsWith('--')) {
        if (value instanceof CSSMathValue) {
          const tree = mathTree(value);
          // Time terms are associated in seconds. A sum of angles can
          // be folded to a single term without a rendering context.
          if (tree.k === '+' && tree.a.every(n => n.k === 'n' && n.u === 'deg')) {
            tree.a = [{ k:'n', v:tree.a.reduce((s,n) => s + n.v, 0), u:'deg' }];
          }
          e.typed = value[V].type.time || value[V].type.angle ? tree : mathTree(value, false);
          e.v = mathCSS(tree);
        } else if (value instanceof CSSUnitValue &&
                   (compound.test(p) || /opacity$/.test(p) && value[V].u === 'percent')) {
          const n = mathTree(value, false);
          e.typed = e.v.startsWith('calc(') ? { k:'+', a:[n] } : n;
        } else if ((compound.test(p) || p === 'position-visibility') && value instanceof CSSKeywordValue) {
          e.typed = { k:'keyword', v:value.value };
        }
      }
      save(m);
    },
    remove(p) { const m = load(); if (DECLS.remove(m, p)) save(m); },
    clear() { const m = load(); m.clear(); save(m); }
  });
  return o;
};
const computedMap = el => {
  const o = Object.create(StylePropertyMapReadOnly.prototype);
  hide(o, M, {
    sorted: true,
    get(p) {
      if (!$.connected(el)) return '';
      K.motionCheck();
      return COMPUTED.get(el, p, '', true);
    },
    names: () => ($.connected(el) ? COMPUTED.longhands().concat(COMPUTED.customs(el)) : [])
  });
  return o;
};
const CSSFACTORIES = {};
for (const u of ['number', 'percent', 'em', 'ex', 'ch', 'ic', 'rem', 'lh', 'rlh', 'cap', 'rcap', 'rch', 'rex', 'ric', 'vw', 'vh', 'vi', 'vb', 'vmin', 'vmax', 'svw', 'svh', 'svi', 'svb', 'svmin', 'svmax', 'lvw', 'lvh', 'lvi', 'lvb', 'lvmin', 'lvmax', 'dvw', 'dvh', 'dvi', 'dvb', 'dvmin', 'dvmax', 'cqw', 'cqh', 'cqi', 'cqb', 'cqmin', 'cqmax', 'cm', 'mm', 'Q', 'in', 'pt', 'pc', 'px', 'deg', 'grad', 'rad', 'turn', 's', 'ms', 'Hz', 'kHz', 'dpi', 'dpcm', 'dppx', 'x', 'fr']) CSSFACTORIES[u] = { [u](v) { need(1, arguments, `'${u}' on 'CSS'`); return new CSSUnitValue(v, u); } }[u];
return { declaredMap, computedMap, CSSFACTORIES };
})();
