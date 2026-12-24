// ---------------------------------------------------------- CSS values
// Reads CSS values into tokens, matches them against the value definition
// syntax of the specifications, and prints them in their canonical form.
const CSSV = (() => {
const low = s => $.asciiLower(typeof s === 'string' ? s : str(s));

// ------------------------------------------------------------- tokens
// {t: kind, w: whitespace came before, s, e: range in the text}. Kinds:
// i identifier (v, l lowercase) · f function (v, l, a arguments) · s string
// u url · n number (n, int) · p percentage · d dimension (n, u) · h hash
// c any other character (v) · @ at-keyword · ( [ { block (a) · ! an error
const RE_NUM = /[+-]?(?:\d*\.)?\d+(?:e[+-]?\d+)?/iy;
const RE_ID_ASCII = /(?:--|-?[a-z_])[-\w]*/iy;
const RE_HASH_ASCII = /[-\w]+/iy;
const RE_ID = /(?:--|-?(?:[a-z_\u00b7\u00c0-\u00d6\u00d8-\u00f6\u00f8-\u037d\u037f-\u1fff\u200c\u200d\u203f\u2040\u2070-\u218f\u2c00-\u2fef\u3001-\ud7ff\uf900-\ufdcf\ufdf0-\ufffd\u{10000}-\u{10ffff}]|\\[^\n\r\f]))(?:[-\w\u00b7\u00c0-\u00d6\u00d8-\u00f6\u00f8-\u037d\u037f-\u1fff\u200c\u200d\u203f\u2040\u2070-\u218f\u2c00-\u2fef\u3001-\ud7ff\uf900-\ufdcf\ufdf0-\ufffd\u{10000}-\u{10ffff}]|\\[^\n\r\f])*/iyu;
const RE_HASH = /(?:[-\w\u00b7\u00c0-\u00d6\u00d8-\u00f6\u00f8-\u037d\u037f-\u1fff\u200c\u200d\u203f\u2040\u2070-\u218f\u2c00-\u2fef\u3001-\ud7ff\uf900-\ufdcf\ufdf0-\ufffd\u{10000}-\u{10ffff}]|\\[^\n\r\f])+/iyu;
const RE_ID_CH = /[-\w\u00b7\u00c0-\u00d6\u00d8-\u00f6\u00f8-\u037d\u037f-\u1fff\u200c\u200d\u203f\u2040\u2070-\u218f\u2c00-\u2fef\u3001-\ud7ff\uf900-\ufdcf\ufdf0-\ufffd\u{10000}-\u{10ffff}]/yu;
const at = (re, text, p) => { re.lastIndex = p; const m = re.exec(text); return m ? m[0] : ''; };
const escChar = h => { const n = parseInt(h, 16); return n === 0 || n > 0x10ffff || (n >= 0xd800 && n <= 0xdfff) ? '�' : String.fromCodePoint(n); };
// An identifier may hold escapes: its extent, and what it says.
const ident = (text, p, re) => {
  const fast = re === RE_ID ? RE_ID_ASCII : re === RE_HASH ? RE_HASH_ASCII : null;
  if (fast) {
    const fm = at(fast, text, p);
    if (fm) {
      const end = p + fm.length;
      if (end === text.length || (text.charCodeAt(end) < 128 && text.charCodeAt(end) !== 92)) return [fm, end];
    }
  }
  let m = at(re, text, p);
  if (!m.includes('\\')) return [m, p + m.length];
  let o = '', q = p;
  while (q < text.length) {
    const c = text[q];
    if (c === '\\') {
      const x = /^\\(?:([\da-f]{1,6})(?:\r\n|[ \t\n\r\f])?|([^]))/iu.exec(text.slice(q, q + 10));
      if (!x || /[\n\r\f]/.test(x[2] || '')) break;
      q += x[0].length; o += x[1] ? escChar(x[1]) : x[2];
    } else { const ch = at(RE_ID_CH, text, q); if (ch) { o += ch; q += ch.length; } else break; }
  }
  return [o, q];
};
// Keep adjacent unparsed segments from merging into a single identifier.
// A final escape can include punctuation or a hex escape's terminating space.
const joinsName = (left, right) => {
  // The hash name grammar accepts any identifier continuation, including escapes.
  if (!at(RE_HASH, right, 0)) return false;
  const last = left.length - 1;
  if (at(RE_ID_CH, left, last > 0 && left.codePointAt(last - 1) > 0xffff ? last - 1 : last)) return true;
  let slash = left.lastIndexOf('\\');
  if (slash < 0) return false;
  while (slash && left[slash - 1] === '\\') slash--;
  return ident(left, slash, RE_HASH)[1] === left.length;
};
const CLOSE = { '(': ')', '[': ']', '{': '}' };
const tokenize = (text, comments) => {
  if (/[\0\ud800-\udfff]/.test(text)) text = text.replace(/\0/g, '\ufffd').toWellFormed();
  let p = 0, count = 0;
  const n = text.length;
  const read = close => {
    const out = [];
    let w = false;
    while (p < n) {
      const c = text[p];
      if (c === ' ' || c === '\n' || c === '\t' || c === '\r' || c === '\f') { p++; w = true; continue; }
      if (c === '/' && text[p + 1] === '*') {
        const start = p, e = text.indexOf('*/', p + 2);
        p = e < 0 ? n : e + 2;
        if (Array.isArray(comments)) comments.push([start,p]);
        continue;
      }
      if (c === close) { p++; out.tail = w; return out; }
      if (++count > 32768) { p = n; return [{ t: '!' }]; }
      const s = p, t = one(c);
      t.w = w; t.s = s; t.e = p;
      w = false;
      out.push(t);
    }
    out.tail = w;
    out.open = !!close;
    return out;
  };
  const one = c => {
    if (c === '"' || c === "'") {
      // Copy long, unescaped spans once. Escapes and malformed strings
      // still go through the CSS escape parser below.
      if (n - p > 64) {
        const end = text.indexOf(c, p + 1);
        const value = text.slice(p + 1, end < 0 ? n : end);
        if (!/[\\\n\r\f]/.test(value)) {
          p = end < 0 ? n : end + 1;
          return { t: 's', v: value };
        }
      }
      let o = '';
      for (p++; p < n; p++) {
        const d = text[p];
        if (d === c) { p++; return { t: 's', v: o }; }
        if (d === '\n' || d === '\r' || d === '\f') return { t: '!' };
        if (d === '\\') {
          if (p + 1 >= n) continue;
          const x = /^\\(?:([\da-f]{1,6})(?:\r\n|[ \t\n\r\f])?|(\r\n|[^]))/i.exec(text.slice(p, p + 10));
          p += x[0].length - 1;
          if (x[1]) o += escChar(x[1]); else if (!/[\n\r\f]/.test(x[2])) o += x[2];
        } else o += d;
      }
      return { t: 's', v: o };
    }
    if (c === '#') { const [v, q] = ident(text, p + 1, RE_HASH); if (q > p + 1) { const id = at(RE_ID, text, p + 1) !== ''; p = q; return { t: 'h', v, id }; } p++; return { t: 'c', v: '#' }; }
    const num = /[-+.\d]/.test(c) ? at(RE_NUM, text, p) : '';
    if (num) {
      p += num.length;
      const v = +num;
      if (text[p] === '%') { p++; return { t: 'p', n: v, sg: /^[+-]/.test(num) }; }
      const [u, q] = ident(text, p, RE_ID);
      if (q > p) { p = q; return { t: 'd', n: v, u: low(u), int: /^[+-]?\d+$/.test(num), sg: /^[+-]/.test(num) }; }
      return { t: 'n', n: v, int: /^[+-]?\d+$/.test(num), sg: /^[+-]/.test(num) };
    }
    const [v, q] = ident(text, p, RE_ID);
    if (q > p && !(v === '-' && q === p + 1)) {
      p = q;
      const l = low(v);
      if (text[p] !== '(') return { t: 'i', v, l };
      if (l === 'url') {
        const m = /^\([ \t\n\r\f]*(["']?)/.exec(text.slice(p));
        if (!m[1]) {
          p += m[0].length;
          if (n - p > 64) {
            const end = text.indexOf(')', p);
            const value = text.slice(p, end < 0 ? n : end);
            if (!/[\0-\x20"'(\\]/.test(value)) {
              p = end < 0 ? n : end + 1;
              return { t: 'u', v: value };
            }
          }
          let o = '';
          for (; p < n; p++) {
            const d = text[p];
            if (d === ')') { p++; return { t: 'u', v: o }; }
            if (/[ \t\n\r\f]/.test(d)) { const r = /^[ \t\n\r\f]*(\)|$)/.exec(text.slice(p)); if (r) { p += r[0].length; return { t: 'u', v: o }; } while (p < n && text[p] !== ')') p++; p++; return { t: '!' }; }
            if (d === '"' || d === "'" || d === '(' || d < ' ') { while (p < n && text[p] !== ')') p += text[p] === '\\' ? 2 : 1; p++; return { t: '!' }; }
            if (d === '\\') { const x = /^\\(?:([\da-f]{1,6})(?:\r\n|[ \t\n\r\f])?|([^\n\r\f]))/i.exec(text.slice(p, p + 10)); if (!x) { while (p < n && text[p] !== ')') p++; p++; return { t: '!' }; } p += x[0].length - 1; o += x[1] ? escChar(x[1]) : x[2]; } else o += d;
          }
          return { t: 'u', v: o };
        }
      }
      p++;
      const a = read(')');
      return { t: 'f', v, l, a };
    }
    if (c === '@') { const [k, e] = ident(text, p + 1, RE_ID); if (e > p + 1) { p = e; return { t: '@', v: k, l: low(k) }; } }
    if (c === '<' && text.startsWith('<!--', p)) { p += 4; return { t: 'c', v: '<!--' }; }
    p++;
    if (CLOSE[c]) { const a = read(CLOSE[c]); return { t: c, a }; }
    if (c === ')' || c === ']' || c === '}') return { t: '!', v: c };
    return { t: 'c', v: c };
  };
  return read('');
};
const some = (T, f) => T.some(t => f(t) || (t.a && some(t.a, f)));

// --------------------------------------------------------------- text
const numText = n => {
  if (n === Infinity) return 'infinity';
  if (n === -Infinity) return '-infinity';
  if (n !== n) return 'NaN';
  if (Number.isInteger(n) && Math.abs(n) < 1e6) return String(n === 0 ? 0 : n);
  return $.cssNumber(Math.max(-3.4028234663852886e38, Math.min(3.4028234663852886e38, n)));
};
const strText = s => {
  if (!/[\0-\x1f"\\\x7f]/.test(s)) return '"' + s + '"';
  let o = '"'; for (const c of s) o += c === '"' || c === '\\' ? '\\' + c : c === '\0' ? '�' : (c < ' ' || c === '\x7f') ? '\\' + c.charCodeAt(0).toString(16) + ' ' : c;
  return o + '"';
};
const idText = s => (/^(?:--|-?[a-zA-Z_])[-\w]*$/.test(s) ? s : G.CSS.escape(s));
const urlText = s => `url(${strText(s)})`;
// Joins printed pieces: one space between, none before a comma.
const join = ps => {
  let o = '';
  for (const p of ps) {
    const s = typeof p === 'string' ? p : p.s;
    if (s === '') continue;
    if (s === ',') o += ','; else o += o === '' ? s : ' ' + s;
  }
  return o;
};
// A token as it might have been written, for values kept as they are.
const tokText = t => {
  switch (t.t) {
    case 'i': return idText(t.v);
    case 'f': return idText(t.v) + '(' + rawText(t.a) + ')';
    case 's': return strText(t.v);
    case 'u': return urlText(t.v);
    case 'n': return numText(t.n);
    case 'p': return numText(t.n) + '%';
    case 'd': return numText(t.n) + t.u;
    case 'h': return '#' + t.v;
    case '@': return '@' + idText(t.v);
    case '(': case '[': case '{': return t.t + rawText(t.a) + CLOSE[t.t];
  }
  return t.v;
};
const rawText = T => { let o = ''; T.forEach((t, i) => { o += (t.w && i ? ' ' : '') + tokText(t); }); return o; };

// -------------------------------------------------------------- units
// While a computed value is wanted, C says what relative things mean.
let C = null;
let ctxUsed = false, urlUsed = false, lastPure = 0;
const LENGTHS = { px: 1, cm: 96 / 2.54, mm: 9.6 / 2.54, q: 2.4 / 2.54, in: 96, pt: 4 / 3, pc: 16 };
const RELATIVE = new Set('em rem ex rex cap rcap ch rch ic ric lh rlh vw vh vi vb vmin vmax svw svh svi svb svmin svmax lvw lvh lvi lvb lvmin lvmax dvw dvh dvi dvb dvmin dvmax cqw cqh cqi cqb cqmin cqmax'.split(' '));
const UNITS = { deg: ['angle', 1], grad: ['angle', 0.9], rad: ['angle', 180 / Math.PI], turn: ['angle', 360], s: ['time', 1], ms: ['time', 0.001], hz: ['frequency', 1], khz: ['frequency', 1000], dppx: ['resolution', 1], x: ['resolution', 1], dpi: ['resolution', 1 / 96], dpcm: ['resolution', 2.54 / 96], fr: ['flex', 1] };
for (const u in LENGTHS) UNITS[u] = ['length', LENGTHS[u]];
for (const u of RELATIVE) UNITS[u] = ['length', 0];
const CANON = { length: 'px', angle: 'deg', time: 's', frequency: 'hz', resolution: 'dppx', flex: 'fr' };
const perUnit = u => { if (!C) return undefined; ctxUsed = true; return C.unit(u); };
// A numeric value in canonical units, as far as it is known now.
const canon = (v, u) => {
  const d = UNITS[u];
  if (!d) return [v, u];
  const k = d[1] !== 0 ? d[1] : perUnit(u);
  return k !== undefined ? [v * k, CANON[d[0]]] : [v, u];
};

// --------------------------------------------------------------- math
const MATH = new Set('calc calc-mix -webkit-calc -moz-calc min max clamp round mod rem sin cos tan asin acos atan atan2 pow sqrt hypot log exp abs sign sibling-index sibling-count progress random'.split(' '));
const MAX_RANDOM_BASE = 0.999999;
let randProp = '';
const stampRandom = T => {
  let idx = 0;
  const walk = list => {
    for (let i = 0; i < list.length; i++) {
      const t = list[i];
      if (t.t === 'f' && t.l === 'random') t._ri = ++idx;
      if (t.a) walk(t.a);
    }
  };
  walk(T);
  return idx;
};
const withRandProp = (prop, T, f) => {
  const old = randProp;
  randProp = prop || '';
  if (T) stampRandom(T);
  try { return f(); } finally { randProp = old; }
};
const evalRandom = (b0, mn, mx, step, hasStep) => {
  if (b0 !== b0 || mn !== mn || mx !== mx || (hasStep && step !== step)) return NaN;
  const b = Math.min(MAX_RANDOM_BASE, Math.max(0, b0));
  if (mx <= mn) return mn;
  const span = mx - mn;
  if (!Number.isFinite(span)) return NaN;
  if (!hasStep || step <= 0) return mn + b * span;
  const n = Math.floor(span / step);
  if (n <= 0) return mn;
  if (!Number.isFinite(n)) return mn + b * span;
  const k = Math.min(n, Math.max(0, Math.floor(b * (n + 1))));
  return mn + k * step;
};
const randFixedText = b0 => {
  if (!Number.isFinite(b0)) return '0';
  const b = Math.min(MAX_RANDOM_BASE, Math.max(0, b0));
  if (b === 0) return '0';
  if (b < 0.0001) {
    const micro = Math.round(b * 1000000);
    if (micro <= 0) return '0';
    return '0.' + String(micro).padStart(6, '0').replace(/0+$/, '');
  }
  return numText(b);
};
const isRandomOptTok = t => t && t.t === 'i' && (
  t.l === 'auto' || t.l === 'fixed' || t.l === 'element-scoped' ||
  t.l === 'property-scoped' || t.l === 'property-index-scoped' ||
  t.v.startsWith('--') || (t.v.startsWith('ua-') && t.v.length > 3)
);
const parseRandomOpt = (seg, ri) => {
  if (!seg.length || seg[0].t !== 'i') return null;
  const first = seg[0];
  if (first.l === 'auto') {
    if (seg.length !== 1) return null;
    return { kind: 'scope', dashed: '', elem: true, ua: randProp ? `ua-${randProp}-${ri || 1}` : '' };
  }
  if (first.l === 'fixed') {
    if (seg.length !== 2) return null;
    const t1 = seg[1];
    if (t1.t === 'n') {
      if (t1.n < 0 || t1.n > 1) return null;
      return { kind: 'fixed', val: N(t1.n), fn: false };
    }
    if (t1.t === 'f' && MATH.has(t1.l)) {
      const fv = mathFn(t1);
      if (!fv) return null;
      const ft = typeOf(fv);
      if (!ft || !sameType(ft, {})) return null;
      return { kind: 'fixed', val: fv, fn: true };
    }
    return null;
  }
  if (seg.length > 3) return null;
  let dashed = '', elem = false, ua = '', hasProp = false;
  for (const tk of seg) {
    if (tk.t !== 'i') return null;
    if (tk.l === 'element-scoped') { if (elem) return null; elem = true; }
    else if (tk.l === 'property-scoped') { if (hasProp) return null; hasProp = true; ua = randProp ? `ua-${randProp}` : ''; }
    else if (tk.l === 'property-index-scoped') { if (hasProp) return null; hasProp = true; ua = randProp ? `ua-${randProp}-${ri || 1}` : ''; }
    else if (tk.v.startsWith('ua-') && tk.v.length > 3) { if (hasProp) return null; hasProp = true; ua = tk.v; }
    else if (tk.v.startsWith('--')) { if (dashed) return null; dashed = tk.v; }
    else return null;
  }
  if (!dashed && !elem && !hasProp) return null;
  return { kind: 'scope', dashed, elem, ua };
};
let channels = null; // what r, g, b … mean inside a relative colour
let sizeScope = false; // only within the second argument of calc-size()
const N = (v, u = '') => ({ k: 'n', v, u });
const mathArg = T => { const [x, i] = mathSum(T, 0); if (!x || i !== T.length) return null; return x; };
const splitComma = T => { const out = [[]]; for (const t of T) if (t.t === 'c' && t.v === ',') out.push([]); else out[out.length - 1].push(t); return out; };
const mathSum = (T, i) => {
  let x;
  [x, i] = mathProduct(T, i);
  if (!x) return [null, i];
  const a = [x];
  while (i < T.length && T[i].t === 'c' && (T[i].v === '+' || T[i].v === '-')) {
    if (!T[i].w || !T[i + 1] || !T[i + 1].w) return [null, i];
    const op = T[i].v;
    [x, i] = mathProduct(T, i + 1);
    if (!x) return [null, i];
    a.push(op === '+' ? x : { k: '-', a: [x] });
  }
  return [a.length === 1 ? a[0] : { k: '+', a }, i];
};
const mathProduct = (T, i) => {
  let x;
  [x, i] = mathValue(T, i);
  if (!x) return [null, i];
  const a = [x];
  while (i < T.length && T[i].t === 'c' && (T[i].v === '*' || T[i].v === '/')) {
    const op = T[i].v;
    [x, i] = mathValue(T, i + 1);
    if (!x) return [null, i];
    a.push(op === '*' ? x : { k: '/', a: [x] });
  }
  return [a.length === 1 ? a[0] : { k: '*', a }, i];
};
const WORDS = { e: Math.E, pi: Math.PI, infinity: Infinity, '-infinity': -Infinity, nan: NaN };
const mathValue = (T, i) => {
  const t = T[i];
  if (!t) return [null, i];
  switch (t.t) {
    case 'n': return [N(t.n), i + 1];
    case 'p': return [N(t.n, '%'), i + 1];
    case 'd': return [UNITS[t.u] ? N(t.n, t.u) : null, i + 1];
    case 'i':
      if (sizeScope && t.l === 'size') return [{ k: 'x', s: 'size', type: 'length' }, i + 1];
      if (t.l in WORDS) return [N(WORDS[t.l]), i + 1];
      if (channels && channels.has(t.l)) return [{ k: 'w', v: t.l }, i + 1];
      return [null, i];
    case '(': return [mathArg(t.a), i + 1];
    case 'f': return [mathFn(t), i + 1];
  }
  return [null, i];
};
const ARITY = { calc: [1, 1], min: [1, 99], max: [1, 99], clamp: [3, 3], round: [1, 3], mod: [2, 2], rem: [2, 2], sin: [1, 1], cos: [1, 1], tan: [1, 1], asin: [1, 1], acos: [1, 1], atan: [1, 1], atan2: [2, 2], pow: [2, 2], sqrt: [1, 1], hypot: [1, 99], log: [1, 2], exp: [1, 1], abs: [1, 1], sign: [1, 1], progress: [3, 3] };
const ROUNDING = ['nearest', 'up', 'down', 'to-zero'];
// A mix takes sums of a common type. Its optional weights are percentages
// in their own right, even when the surrounding property takes numbers.
const mathMix = tokens => {
  const a = [], weights = [];
  for (const part of splitComma(tokens)) {
    const [value, i] = mathSum(part, 0), t = part[i];
    if (!value || i + 1 < part.length) return null;
    let w = null;
    if (t) {
      if (t.t === 'p' && t.n >= 0 && t.n <= 100) w = N(t.n, '%');
      else if (t.t === 'f') w = calculation(t, 'percentage');
      if (!w) return null;
    }
    a.push(value);
    weights.push(w);
  }
  return { k: 'f', name: 'calc-mix', a, weights };
};
const simplifyMix = x => {
  const values = x.a.map(v => {
    const term = simplify(v);
    // Keep an explicit product around an unresolved tree-dependent operand.
    return !C && v.k === '*' && term.k === 'x' ? { k: '*', a: [N(1), term] } : term;
  });
  let total = 0, missing = 0;
  for (const w of x.weights) {
    if (!w) { missing++; continue; }
    // A computed weight can change every other weight, including omitted ones.
    if (!isN(w) || (!C && (w.v < 0 || w.v > 100))) return { ...x, a: values };
    total += clampTo(w.v, 0, 100);
  }
  const share = missing ? Math.max(0, 100 - total) / missing : 0;
  const a = [], weights = [];
  for (let i = 0; i < values.length; i++) {
    const w = x.weights[i];
    const percent = w ? clampTo(w.v, 0, 100) * 100 / Math.max(100, total) : share;
    if (!percent) continue;
    a.push(values[i]);
    weights.push(N(percent, '%'));
  }
  if (!a.length) {
    // Preserve the first argument's unit, including an unresolved percentage.
    const first = values[0];
    const unit = isN(first) ? first : first.a?.find(v => isN(v) && v.u);
    if (unit || sameType(typeOf(first), {})) return N(0, unit?.u);
    return { ...x, a: values };
  }
  if (a.every(v => isN(v) && v.u === a[0].u))
    return N(a.reduce((sum, v, i) => sum + v.v * weights[i].v, 0) / 100, a[0].u);
  if (C && a.every(isN)) return simplify({ k: '+', a: a.map((v, i) => N(v.v * weights[i].v / 100, v.u)) });
  return { ...x, a, weights };
};
const mathFn = t => {
  if (t.l === 'calc-mix') return mathMix(t.a);
  let name = t.l;
  if (name === '-webkit-calc' || name === '-moz-calc') name = 'calc';
  if (name === 'anchor' || name === 'anchor-size') { const s = anchors(t); return s ? { k: 'x', s, type: 'length' } : null; }
  if (name === 'sibling-index' || name === 'sibling-count') { if (t.a.length) return null; if (C && C.sibling) ctxUsed = true; const v = C && C.sibling ? C.sibling(name) : undefined; return v === undefined ? { k: 'x', s: name + '()', type: '' } : N(v); }
  if (name === 'random') {
    const parts = splitComma(t.a);
    if (parts.length < 2 || parts.length > 4 || parts.some(p => !p.length)) return null;
    let opt, argParts;
    if (isRandomOptTok(parts[0][0])) {
      if (parts.length < 3 || parts.length > 4) return null;
      opt = parseRandomOpt(parts[0], t._ri);
      if (!opt) return null;
      argParts = parts.slice(1);
    } else {
      if (parts.length < 2 || parts.length > 3) return null;
      opt = { kind: 'scope', dashed: '', elem: true, ua: randProp ? `ua-${randProp}-${t._ri || 1}` : '' };
      argParts = parts;
    }
    const a = argParts.map(mathArg);
    if (a.some(x => !x)) return null;
    return { k: 'f', name: 'random', opt, a };
  }
  const ar = ARITY[name];
  if (!ar) return null;
  const parts = splitComma(t.a);
  let how = '';
  if (name === 'progress' && parts[0].length > 1 && parts[0][0].t === 'i' && parts[0][0].l === 'no-clamp') { how = 'no-clamp'; parts[0].shift(); }
  if (name === 'round' && parts[0].length === 1 && parts[0][0].t === 'i' && ROUNDING.includes(parts[0][0].l)) how = parts.shift()[0].l;
  if (parts.length < ar[0] || parts.length > (name === 'round' ? 2 : ar[1])) return null;
  const a = parts.map((p, j) => (name === 'clamp' && j !== 1 && p.length === 1 && p[0].t === 'i' && p[0].l === 'none' ? { k: 'x', s: 'none', type: null } : mathArg(p)));
  if (a.some(x => !x)) return null;
  if (name === 'calc' || (a.length === 1 && (name === 'min' || name === 'max'))) return a[0];
  return { k: 'f', name, a, how };
};
// The type of a calculation, as powers of its base types; null when broken.
let pctBase = 'percent';
const sameType = (a, b) => { const k = Object.keys(a), l = Object.keys(b); return k.length === l.length && k.every(x => a[x] === b[x]); };
const powers = (a, b, s) => { const o = { ...a }; for (const k in b) { o[k] = (o[k] || 0) + s * b[k]; if (!o[k]) delete o[k]; } return o; };
const typeOf = x => {
  switch (x.k) {
    case 'n': if (x.u === '') return {}; if (x.u === '%') return pctBase ? { [pctBase]: 1 } : null; return { [UNITS[x.u][0]]: 1 };
    case 'w': return {};
    case 'x': return x.type ? { [x.type]: 1 } : {};
    case '-': return typeOf(x.a[0]);
    case '/': { const t = typeOf(x.a[0]); return t && powers({}, t, -1); }
    case '+': return allSame(x.a);
    case '*': { let o = {}; for (const c of x.a) { const t = typeOf(c); if (!t) return null; o = powers(o, t, 1); } return o; }
  }
  if (x.name === 'random') {
    if (x.opt && x.opt.kind === 'fixed') {
      const ft = typeOf(x.opt.val);
      if (!ft || !sameType(ft, {})) return null;
    }
  }
  const args = x.a.filter(c => c.type !== null), was = pctBase;
  if (x.name === 'progress' && !pctBase) pctBase = 'percent';
  const t = allSame(args);
  pctBase = was;
  if (!t) return null;
  const num = sameType(t, {});
  switch (x.name) {
    case 'sin': case 'cos': case 'tan': return num || sameType(t, { angle: 1 }) ? {} : null;
    case 'asin': case 'acos': case 'atan': return num ? { angle: 1 } : null;
    case 'atan2': return { angle: 1 };
    case 'pow': case 'sqrt': case 'log': case 'exp': return num ? {} : null;
    case 'round': return x.a.length === 1 && !num ? null : t;
    case 'progress': if (Object.keys(t).length > 1 || Object.values(t).some(v => v !== 1)) return null; return {};
    case 'sign': return {};
  }
  return t;
};
const allSame = a => { let t = null; for (const c of a) { const u = typeOf(c); if (!u || (t && !sameType(t, u))) return null; t = u; } return t || {}; };
const isN = x => x.k === 'n';
const simplify = x => {
  switch (x.k) {
    case 'n': { const [v, u] = canon(x.v, x.u); return N(v, u); }
    case 'w': { const v = channels && channels.get(x.v); return typeof v === 'number' ? N(v) : v === null ? N(0) : x; }
    case 'x': return x;
    case '-': { const c = simplify(x.a[0]); return isN(c) ? N(-c.v, c.u) : c.k === '-' ? c.a[0] : c.k === '+' && c.a.every(isN) ? { k: '+', a: c.a.map(n => N(-n.v, n.u)) } : { k: '-', a: [c] }; }
    case '/': { const c = simplify(x.a[0]); return isN(c) && c.u === '' ? N(1 / c.v) : c.k === '/' ? c.a[0] : { k: '/', a: [c] }; }
    case '+': {
      const out = [];
      const add = c => { if (c.k === '+') { c.a.forEach(add); return; } if (isN(c)) { const j = out.findIndex(o => isN(o) && o.u === c.u); if (j >= 0) { out[j] = N(out[j].v + c.v, c.u); return; } } out.push(c); };
      for (const c of x.a) add(simplify(c));
      return out.length === 1 ? out[0] : { k: '+', a: out };
    }
    case '*': {
      let out = [], k = 1, had = false;
      const add = c => { if (c.k === '*') { c.a.forEach(add); return; } if (isN(c) && c.u === '') { k *= c.v; had = true; return; } out.push(c); };
      for (const c of x.a) add(simplify(c));
      if (!out.length) return N(k);
      if (out.every(c => isN(c) || (c.k === '/' && isN(c.a[0])))) {
        let v = k;
        const p = {};
        for (const c of out) { const d = c.k === '/' ? c.a[0] : c, s = c.k === '/' ? -1 : 1; v = s > 0 ? v * d.v : v / d.v; p[d.u] = (p[d.u] || 0) + s; if (!p[d.u]) delete p[d.u]; }
        const us = Object.keys(p);
        if (!us.length) return N(v);
        if (us.length === 1 && p[us[0]] === 1) return N(v, us[0]);
      }
      if (!had) return out.length === 1 ? out[0] : { k: '*', a: out };
      if (out.length === 1 && out[0].k === '+' && out[0].a.every(isN)) return { k: '+', a: out[0].a.map(c => N(c.v * k, c.u)) };
      if (k === 1 && out.length === 1 && out[0].k !== '+' && out[0].k !== 'f') return out[0];
      const j = out.findIndex(isN);
      if (j >= 0 && out.filter(isN).length === 1) { out[j] = N(out[j].v * k, out[j].u); return { k: '*', a: out }; }
      return { k: '*', a: [N(k), ...out] };
    }
  }
  if (x.name === 'calc-mix') return simplifyMix(x);
  if (x.name === 'random') {
    const a = x.a.map(simplify);
    let opt = x.opt;
    if (opt.kind === 'fixed') opt = { kind: 'fixed', val: simplify(opt.val), fn: opt.fn, computed: opt.computed };
    const sameN = a.every(c => isN(c) && c.u === a[0].u);
    if (!C) {
      if (opt.kind === 'fixed' && isN(opt.val) && opt.val.u === '' && sameN && a[0].u !== '%') {
        return N(evalRandom(opt.val.v, a[0].v, a[1].v, a.length > 2 ? a[2].v : 0, a.length > 2), a[0].u);
      }
      return { k: 'f', name: 'random', opt, a };
    }
    let b;
    if (opt.kind === 'fixed') {
      if (!isN(opt.val)) return { k: 'f', name: 'random', opt, a };
      b = opt.val.v;
    } else {
      ctxUsed = true;
      const pe = C.pe ? String(C.pe).replace(/^:+/, '') : '';
      b = $.randomBase(C.el || null, pe, !!opt.elem, opt.dashed || '', opt.ua || '');
    }
    if (sameN && (a[0].u !== '%' || pctBase === 'percent' || C.resolvePct)) {
      return N(evalRandom(b, a[0].v, a[1].v, a.length > 2 ? a[2].v : 0, a.length > 2), a[0].u);
    }
    const bc = b !== b ? NaN : Math.min(MAX_RANDOM_BASE, Math.max(0, b));
    return { k: 'f', name: 'random', opt: { kind: 'fixed', val: N(bc), fn: false, computed: true }, a };
  }
  const savedPct = pctBase;
  if (x.name === 'progress' && !pctBase) pctBase = 'percent';
  try {
    const a = x.a.map(simplify), y = { k: 'f', name: x.name, a, how: x.how };
    return solve(y) || y;
  } finally { pctBase = savedPct; }
};
const solve = ({ name, a, how }) => {
  if (name === 'clamp') {
    if (a[0].type === null && a[2].type === null) return a[1];
    if (a[0].type === null || a[2].type === null) { if (!a.every(c => c.type === null || isN(c))) return a[0].type === null ? { k: 'f', name: 'min', a: [a[1], a[2]] } : { k: 'f', name: 'max', a: [a[0], a[1]] }; if (a.every(c => c.type === null || (isN(c) && c.u === a[1].u))) return a[0].type === null ? N(Math.min(a[1].v, a[2].v), a[1].u) : N(Math.max(a[0].v, a[1].v), a[1].u); return a[0].type === null ? { k: 'f', name: 'min', a: [a[1], a[2]] } : { k: 'f', name: 'max', a: [a[0], a[1]] }; }
  }
  if (!a.every(c => isN(c) && c.u === a[0].u)) return null;
  const u = a[0].u, v = a.map(c => c.v), rad = x => (u === 'deg' ? x * Math.PI / 180 : x), deg = x => N(x * 180 / Math.PI, 'deg');
  // Like-unit percentages in progress() form a number even in a length
  // expression. Mixed-unit arguments were retained by the check above.
  if (u === '%' && pctBase !== 'percent' && !['min', 'max', 'clamp', 'hypot', 'progress'].includes(name)) return null;
  switch (name) {
    case 'min': case 'max': if (a.length === 1) return a[0]; if (u === '%' && pctBase !== 'percent') return null; return N(v.some(z => z !== z) ? NaN : Math[name](...v), u);
    case 'clamp': if (u === '%' && pctBase !== 'percent') return null; return N(v.some(z => z !== z) ? NaN : Math.max(v[0], Math.min(v[1], v[2])), u);
    case 'round': return N(rounded(how || 'nearest', v[0], v.length > 1 ? v[1] : 1), u);
    case 'mod': { const [p, q] = v; if (!Number.isFinite(q) && Number.isFinite(p)) return N((p < 0 || Object.is(p, -0)) !== q < 0 ? NaN : p, u); const r = p - q * Math.floor(p / q); return N(r === 0 ? (q < 0 ? -0 : 0) : r, u); }
    case 'rem': return N(v[0] % v[1], u);
    case 'sin': return N(snap(Math.sin(rad(v[0]))));
    case 'cos': return N(snap(Math.cos(rad(v[0]))));
    case 'tan': { if (u === 'deg') { const m = ((v[0] % 180) + 180) % 180; if (m === 90) return N(((v[0] % 360) + 360) % 360 === 90 ? Infinity : -Infinity); } return N(snap(Math.tan(rad(v[0])))); }
    case 'asin': return deg(Math.asin(v[0]));
    case 'acos': return deg(Math.acos(v[0]));
    case 'atan': return deg(Math.atan(v[0]));
    case 'atan2': return deg(Math.atan2(v[0], v[1]));
    case 'pow': return N(v[0] !== v[0] ? NaN : v[0] ** v[1]);
    case 'sqrt': return N(Math.sqrt(v[0]));
    case 'hypot': return N(v.some(z => z !== z) ? NaN : v.length === 1 ? Math.abs(v[0]) : Math.hypot(...v), u);
    case 'log': if (v.length > 1) { if (v[1] <= 0 || v[1] === 1 || v[0] !== v[0] || v[1] !== v[1]) return N(NaN); if (v[0] === 1) return N(0); return N(Math.log(v[0]) / Math.log(v[1])); } return N(Math.log(v[0]));
    case 'exp': return N(Math.exp(v[0]));
    case 'abs': return N(Math.abs(v[0]), u);
    case 'sign': if (!C && RELATIVE.has(u)) return null; return N(Math.sign(v[0]));
    case 'progress': { const [p, s, e] = v; return N(how ? (s === e ? (p === s ? 0 : p < s ? -Infinity : Infinity) : (p - s) / (e - s)) : s === e ? 0 : Math.min(1, Math.max(0, (p - s) / (e - s)))); }
  }
  return null;
};
const snap = x => (Math.abs(x) < 1e-15 ? 0 : x);
const rounded = (how, a, b) => {
  if (a !== a || b !== b || b === 0) return NaN;
  if (!Number.isFinite(a)) return Number.isFinite(b) ? a : NaN;
  if (!Number.isFinite(b)) {
    const neg = a < 0 || Object.is(a, -0);
    if (how === 'up') return a > 0 ? Infinity : neg ? -0 : 0;
    if (how === 'down') return a < 0 ? -Infinity : neg ? -0 : 0;
    return neg ? -0 : 0;
  }
  const s = Math.abs(b), lo = Math.floor(a / s) * s, hi = Math.ceil(a / s) * s;
  if (lo === hi || Number.isInteger(a / s)) return a;
  const r = how === 'up' ? hi : how === 'down' ? lo : how === 'to-zero' ? (a < 0 ? hi : lo) : a - lo < hi - a ? lo : hi;
  return r === 0 && a < 0 ? -0 : r;
};
const ORDER = x => (isN(x) ? (x.u === '' ? [0, ''] : x.u === '%' ? [1, ''] : [2, x.u]) : [3, '']);
const sorted = a => a.map((x, i) => [x, i, ORDER(x)]).sort((p, q) => p[2][0] - q[2][0] || (p[2][1] < q[2][1] ? -1 : p[2][1] > q[2][1] ? 1 : p[1] - q[1])).map(x => x[0]);
const numUnit = x => (Number.isFinite(x.v) ? numText(x.v) + x.u : x.u ? numText(x.v) + ' * 1' + x.u : numText(x.v));
// An unresolved expression is parsed again at computed-value time. Keep
// canonical resolution operands at full precision until that calculation.
const mathOperand = x => !C && x.u === 'dppx' && Number.isFinite(x.v)
  ? String(x.v === 0 ? 0 : x.v) + x.u : numUnit(x);
const mathTextOf = x => {
  switch (x.k) {
    case 'n': return mathOperand(x);
    case 'w': return x.v;
    case 'x': return x.s;
    case '-': return '-1 * ' + wrap(x.a[0]);
    case '/': return '1 / ' + wrap(x.a[0]);
    case '+': { let o = ''; sorted(x.a).forEach((c, i) => { if (!i) o += c.k === '-' ? '(-1 * ' + wrap(c.a[0]) + ')' : bare(c); else if (c.k === '-') o += ' - ' + wrap(c.a[0]); else if (isN(c) && (c.v < 0 || Object.is(c.v, -0))) o += ' - ' + mathOperand(N(-c.v, c.u)); else o += ' + ' + bare(c); }); return o; }
    case '*': { let o = ''; sorted(x.a).forEach((c, i) => { if (c.k === '/') o += (i ? ' / ' : '1 / ') + wrap(c.a[0]); else o += (i ? ' * ' : '') + wrap(c); }); return o; }
  }
  if (x.name === 'calc-mix') {
    const parts = x.a.map((v, i) => {
      const w = x.weights[i];
      if (!w) return mathTextOf(v);
      const text = mathTextOf(w);
      return mathTextOf(v) + ' ' + (w.k === 'f' || (isN(w) && w.v >= 0 && w.v <= 100) ? text : 'calc(' + text + ')');
    });
    return 'calc-mix(' + parts.join(', ') + ')';
  }
  if (x.name === 'random') {
    let optStr = '';
    if (x.opt.kind === 'fixed') {
      if (x.opt.computed) optStr = 'fixed ' + randFixedText(x.opt.val.v);
      else if (x.opt.fn && (isN(x.opt.val) || x.opt.val.k !== 'f')) optStr = 'fixed calc(' + mathTextOf(x.opt.val) + ')';
      else optStr = 'fixed ' + mathTextOf(x.opt.val);
    } else {
      const parts = [];
      if (x.opt.dashed) parts.push(idText(x.opt.dashed));
      if (x.opt.elem) parts.push('element-scoped');
      if (x.opt.ua) parts.push(idText(x.opt.ua));
      optStr = parts.join(' ');
    }
    return `random(${optStr ? optStr + ', ' : ''}${x.a.map(mathTextOf).join(', ')})`;
  }
  return `${x.name}(${x.how === 'no-clamp' ? 'no-clamp ' : ''}${[...(x.how && x.how !== 'nearest' && x.how !== 'no-clamp' ? [x.how] : []), ...x.a.map(mathTextOf)].join(', ')})`;
};
const bare = c => (c.k === '+' ? '(' + mathTextOf(c) + ')' : isN(c) && !Number.isFinite(c.v) && c.u ? '(' + mathTextOf(c) + ')' : c.k === '*' ? '(' + mathTextOf(c) + ')' : mathTextOf(c));
const wrap = c => (c.k === '+' || c.k === '*' || c.k === '-' || c.k === '/' || (isN(c) && c.u && !Number.isFinite(c.v)) ? '(' + mathTextOf(c) + ')' : mathTextOf(c));
// The parsed and simplified calculation of a math function, or null when it
// doesn't make a `want` ('length', 'length-percentage', 'number' …).
const calculation = (t, want, pctHint = null) => {
  const old = pctBase, base = want.replace('-percentage', '').replace('integer', 'number');
  pctBase = want === 'percentage' ? 'percent' : want.endsWith('-percentage') ? base : pctHint;
  try {
    const x = mathFn(t);
    const ty = x && typeOf(x);
    if (!ty || !sameType(ty, base === 'number' ? {} : base === 'percentage' ? { percent: 1 } : { [base]: 1 })) return null;
    return simplify(x);
  } finally { pctBase = old; }
};
const sizeMath = (a, allowSize) => {
  const old = sizeScope;
  sizeScope = allowSize;
  try {
    const x = calculation({ l: 'calc', a }, 'length-percentage');
    return x && mathTextOf(x);
  } finally { sizeScope = old; }
};
const clampTo = (v, lo, hi) => { if (v !== v) v = 0; if (lo !== undefined && v < lo) v = lo; if (hi !== undefined && v > hi) v = hi; return v; };
const mathText = (t, want, lo, hi, pctHint = null) => {
  const x = calculation(t, want, pctHint);
  if (!x) return null;
  if (isN(x)) {
    if (C) {
      let v = clampTo(x.v, lo, hi);
      if (want === 'integer') v = Math.floor(v + 0.5);
      if (!Number.isFinite(v)) {
        const lim = x.u === 'px' || want === 'length' || (want === 'length-percentage' && x.u !== '%') ? 33554400 : 3.4028234663852886e38;
        v = v > 0 ? lim : -lim;
      }
      return numText(v) + x.u;
    }
    return 'calc(' + numUnit(x) + ')';
  }
  if (x.k === 'f' && t.l === 'calc' && /^(?:pow|sqrt|hypot|log|exp|abs|sign|sin|cos|tan|asin|acos|atan|atan2|progress)$/.test(x.name)) return 'calc(' + mathTextOf(x) + ')';
  return x.k === 'f' ? mathTextOf(x) : x.k === 'x' ? x.s : 'calc(' + mathTextOf(x) + ')';
};
const anchors = t => {
  const r = matchAll(production(t.l + '()'), [t]);
  return r ? join(r) : null;
};

// -------------------------------------------------- one-token values
const WIDE = new Set(['initial', 'inherit', 'unset', 'revert', 'revert-layer', 'revert-rule']);
const inRange = (v, lo, hi) => !(v < lo) && !(v > hi);
const numeric = (t, want, lo, hi, pctHint = null) => {
  if (t.t === 'f') return MATH.has(t.l) || ((t.l === 'anchor' || t.l === 'anchor-size') && false) ? mathText(t, want, lo, hi, pctHint) : null;
  const base = want.replace('-percentage', '');
  if (t.t === 'p') return (base !== want || want === 'percentage') && inRange(t.n, lo, hi) ? numText(t.n) + '%' : null;
  if (t.t === 'n') {
    if (base === 'number') return inRange(t.n, lo, hi) ? numText(t.n) : null;
    if (base === 'integer') return t.int && inRange(t.n, lo, hi) ? String(t.n) : null;
    return base === 'length' && t.n === 0 ? '0px' : null;
  }
  if (t.t !== 'd') return null;
  const d = UNITS[t.u];
  if (!d || d[0] !== base || !inRange(t.n, lo, hi)) return null;
  // CSS Values excludes negative resolutions even without an explicit range.
  if (base === 'resolution' && t.n < 0) return null;
  if (C) {
    const [v, u] = canon(t.n, t.u);
    // Reify typed angles at their computed precision. Rounding happens
    // when the CSSUnitValue is serialized, not before reading .value.
    return (((C.typed && base === 'angle') || (C.exactOrigin && base === 'length')) && Number.isFinite(v) ? String(v) : numText(base === 'length' && !C.typed ? Math.fround(Math.max(-33554400, Math.min(33554400, v))) : v)) + u;
  }
  return numText(t.n) + t.u;
};
const REFERRER_POLICIES = new Set(['no-referrer','no-referrer-when-downgrade','same-origin','origin','strict-origin','origin-when-cross-origin','strict-origin-when-cross-origin','unsafe-url']);
const parseUrlFn = t => {
  if (t.t === 'u') return { url: t.v, crossOrigin: null, integrity: null, referrerPolicy: null };
  if (t.t !== 'f' || t.l !== 'url' || !t.a.length || t.a[0].t !== 's') return null;
  const out = { url: t.a[0].v, crossOrigin: null, integrity: null, referrerPolicy: null };
  for (let i = 1; i < t.a.length; i++) {
    const m = t.a[i];
    if (m.t !== 'f' || m.a.length !== 1) return null;
    const a = m.a[0];
    if (m.l === 'cross-origin') {
      if (out.crossOrigin !== null || a.t !== 'i' || (a.l !== 'anonymous' && a.l !== 'use-credentials')) return null;
      out.crossOrigin = a.l;
    } else if (m.l === 'integrity') {
      if (out.integrity !== null || a.t !== 's') return null;
      out.integrity = a.v;
    } else if (m.l === 'referrer-policy') {
      if (out.referrerPolicy !== null || a.t !== 'i' || !REFERRER_POLICIES.has(a.l)) return null;
      out.referrerPolicy = a.l;
    } else return null;
  }
  return out;
};
const formatUrlFn = (u, resolved) => {
  const mods = [];
  if (u.crossOrigin !== null) mods.push(`cross-origin(${u.crossOrigin})`);
  if (u.integrity !== null) mods.push(`integrity(${strText(u.integrity)})`);
  if (u.referrerPolicy !== null) mods.push(`referrer-policy(${u.referrerPolicy})`);
  return `url(${strText(resolved)}${mods.length ? ' ' + mods.join(' ') : ''})`;
};
const evalIdentFn = t => {
  if (!t || t.t !== 'f' || t.l !== 'ident' || !t.a.length) return null;
  if (!C) return `ident(${rawText(t.a)})`;
  let out = '';
  for (const a of t.a) {
    if (a.t === 's' || a.t === 'i') out += a.v;
    else if (a.t === 'n' && a.i) out += numText(a.n);
    else if (a.t === 'f' && MATH.has(a.l)) {
      const x = calculation(a, 'integer');
      if (!x || !isN(x) || x.u !== '' || !Number.isFinite(x.v)) return null;
      out += numText(Math.round(x.v));
    } else return null;
  }
  return out ? idText(out) : null;
};
const LEAF = {
  string: t => (t.t === 's' ? strText(t.v) : null),
  url: t => {
    const u = parseUrlFn(t);
    if (u) {
      if (C && C.url) urlUsed = true;
      const resolved = C && C.url ? C.url(u.url) : u.url;
      return formatUrlFn(u, resolved);
    }
    if (t.t === 'f' && t.l === 'src' && t.a.length === 1 && t.a[0].t === 's') {
      if (C && C.url) { urlUsed = true; return `url(${strText(C.url(t.a[0].v))})`; }
      return `src(${strText(t.a[0].v)})`;
    }
    return null;
  },
  ident: t => (t.t === 'i' ? idText(t.v) : evalIdentFn(t)),
  'type-ident': t => t.t === 'i' && !WIDE.has(t.l) && t.l !== 'default' && t.l !== 'none' && !t.v.startsWith('-ua-') ? idText(t.v) : null,
  'custom-ident': t => {
    if (t.t === 'i') return !WIDE.has(t.l) && t.l !== 'default' ? idText(t.v) : null;
    const s = evalIdentFn(t);
    if (!s) return null;
    if (C && (WIDE.has(s.toLowerCase()) || s.toLowerCase() === 'default')) return null;
    return s;
  },
  'dashed-ident': t => {
    if (t.t === 'i') return t.v.startsWith('--') ? idText(t.v) : null;
    const s = evalIdentFn(t);
    return s && (!C || s.startsWith('--')) ? s : null;
  },
  zero: t => (t.t === 'n' && t.n === 0 ? '0' : null),
  color: t => colorText(t),
  alpha: t => { if (t.t === 'p') return numText(t.n / 100); const r = numeric(t, 'number', undefined, undefined, 'percent') || numeric(t, 'percentage'); return r && r.endsWith('%') && !r.includes('(') ? numText(parseFloat(r) / 100) : r; },
  'lh-number': (t, lo, hi) => numeric(t, 'number', lo, hi, 'length'),
  'font-family-name': t => (t.t === 's' ? strText(t.v) : null),
};
for (const k of ['length', 'percentage', 'length-percentage', 'number', 'integer', 'angle', 'angle-percentage', 'time', 'resolution', 'flex', 'frequency']) LEAF[k] = (t, lo, hi) => numeric(t, k, lo, hi);

// ------------------------------------------------------------ colours
const SYSTEM = new Set('accentcolor accentcolortext activetext buttonborder buttonface buttontext canvas canvastext field fieldtext graytext highlight highlighttext linktext mark marktext selecteditem selecteditemtext visitedtext activeborder activecaption appworkspace background buttonhighlight buttonshadow captiontext inactiveborder inactivecaption inactivecaptiontext infobackground infotext menu menutext scrollbar threeddarkshadow threedface threedhighlight threedlightshadow threedshadow window windowframe windowtext -webkit-link -webkit-focus-ring-color -webkit-activelink -webkit-text'.split(' '));
const alphaText = a => { let x = Math.round(a * 100) / 100; if (Math.round(x * 255) !== Math.round(a * 255)) x = Math.round(a * 1000) / 1000; return numText(x); };
const byteOf = x => Math.max(0, Math.min(255, Math.round(x + 1e-9)));
const rgbText = (r, g, b, a) => (a >= 1 ? `rgb(${byteOf(r)}, ${byteOf(g)}, ${byteOf(b)})` : `rgba(${byteOf(r)}, ${byteOf(g)}, ${byteOf(b)}, ${alphaText(a)})`);
const hslRGB = (h, s, l) => { h = ((h % 360) + 360) % 360; const f = n => { const k = (n + h / 30) % 12; return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)); }; return [f(0), f(8), f(4)]; };
const hwbRGB = (h, w, b) => { if (w + b >= 1) { const g = w / (w + b); return [g, g, g]; } return hslRGB(h, 1, 0.5).map(x => x * (1 - w - b) + w); };
const rgbHSL = (r, g, b) => { const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn, l = (mx + mn) / 2; let h = 0, s = 0; if (d > 1e-12) { s = l === 0 || l === 1 ? 0 : (mx - l) / Math.min(l, 1 - l); h = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h *= 60; if (s < 0) { h = (h + 180) % 360; s = -s; } } return [h, s, l]; };
const hueOf = ([r, g, b]) => { const mx = Math.max(r, g, b), d = mx - Math.min(r, g, b); return d <= 1e-12 ? 0 : 60 * (mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4); };
const mul = (m, [x, y, z]) => [m[0] * x + m[1] * y + m[2] * z, m[3] * x + m[4] * y + m[5] * z, m[6] * x + m[7] * y + m[8] * z];
const inv = m => { const [a, b, c, d, e, f, g, h, i] = m, t = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g); return [e * i - f * h, c * h - b * i, b * f - c * e, f * g - d * i, a * i - c * g, c * d - a * f, d * h - e * g, b * g - a * h, a * e - b * d].map(x => x / t); };
const sgn = (f, x) => (x < 0 ? -f(-x) : f(x));
const GAMMA = {
  srgb: [x => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4), x => (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055)],
  a98: [x => x ** (563 / 256), x => x ** (256 / 563)],
  pro: [x => (x <= 16 / 512 ? x / 16 : x ** 1.8), x => (x < 1 / 512 ? 16 * x : x ** (1 / 1.8))],
  rec: [x => x ** 2.4, x => x ** (1 / 2.4)],
  lin: [x => x, x => x],
};
const M_SRGB = [506752 / 1228815, 87881 / 245763, 12673 / 70218, 87098 / 409605, 175762 / 245763, 12673 / 175545, 7918 / 409605, 87881 / 737289, 1001167 / 1053270];
const M_P3 = [608311 / 1250200, 189793 / 714400, 198249 / 1000160, 35783 / 156275, 247089 / 357200, 198249 / 2500400, 0, 32229 / 714400, 5220557 / 5000800];
const M_A98 = [573536 / 994567, 263643 / 1420810, 187206 / 994567, 591459 / 1989134, 6239551 / 9945670, 374412 / 4972835, 53769 / 1989134, 351524 / 4972835, 4929758 / 4972835];
const M_PRO = [0.7977666449006423, 0.13518129740053308, 0.0313477341283922, 0.2880748288194013, 0.711835234241873, 0.00008993693872564, 0, 0, 0.8251046025104602];
const M_REC = [63426534 / 99577255, 20160776 / 139408157, 47086771 / 278816314, 26158966 / 99577255, 472592308 / 697040785, 8267143 / 139408157, 0, 19567812 / 697040785, 295819943 / 278816314];
const D50_65 = [0.955473421488075, -0.02309845494876471, 0.06325924320057072, -0.0283697093338637, 1.0099953980813041, 0.021041441191917323, 0.012314014864481998, -0.020507649298898964, 1.330365926242124];
const RGBS = { srgb: [M_SRGB, 'srgb'], 'srgb-linear': [M_SRGB, 'lin'], 'display-p3': [M_P3, 'srgb'], 'display-p3-linear': [M_P3, 'lin'], 'a98-rgb': [M_A98, 'a98'], 'prophoto-rgb': [M_PRO, 'pro', true], rec2020: [M_REC, 'rec'] };
const K50 = [0.3457 / 0.3585, 1, (1 - 0.3457 - 0.3585) / 0.3585], EPS = 216 / 24389, KAP = 24389 / 27;
const OK1 = [0.819022437996703, 0.3619062600528904, -0.1288737815209879, 0.0329836539323885, 0.9292868615863434, 0.0361446663506424, 0.0481771893596242, 0.2642395317527308, 0.6335478284694309];
const OK2 = [0.210454268309314, 0.7936177747023054, -0.0040720430116193, 1.9779985324311684, -2.4285922420485799, 0.450593709617411, 0.0259040424655478, 0.7827717124575296, -0.8086757549230774];
const polar = ([l, a, b], e) => { const c = Math.hypot(a, b); return [l, c, c <= e ? 0 : ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360]; };
const cart = ([l, c, h]) => [l, c * Math.cos((h * Math.PI) / 180), c * Math.sin((h * Math.PI) / 180)];
// To and from XYZ with a D65 white.
const toXYZ = (space, c) => {
  const r = RGBS[space];
  if (r) { const x = mul(r[0], c.map(v => sgn(GAMMA[r[1]][0], v))); return r[2] ? mul(D50_65, x) : x; }
  switch (space) {
    case 'hsl': return toXYZ('srgb', hslRGB(c[0], c[1] / 100, c[2] / 100));
    case 'hwb': return toXYZ('srgb', hwbRGB(c[0], c[1] / 100, c[2] / 100));
    case 'xyz-d50': return mul(D50_65, c);
    case 'lch': return toXYZ('lab', cart(c));
    case 'lab': { const f1 = (c[0] + 16) / 116, f0 = c[1] / 500 + f1, f2 = f1 - c[2] / 200; return toXYZ('xyz-d50', [f0 ** 3 > EPS ? f0 ** 3 : (116 * f0 - 16) / KAP, c[0] > KAP * EPS ? f1 ** 3 : c[0] / KAP, f2 ** 3 > EPS ? f2 ** 3 : (116 * f2 - 16) / KAP].map((v, i) => v * K50[i])); }
    case 'oklch': return toXYZ('oklab', cart(c));
    case 'oklab': return mul(inv(OK1), mul(inv(OK2), c).map(v => v ** 3));
  }
  return c;
};
const fromXYZ = (space, x) => {
  const r = RGBS[space];
  if (r) return mul(inv(r[0]), r[2] ? mul(inv(D50_65), x) : x).map(v => sgn(GAMMA[r[1]][1], v));
  switch (space) {
    case 'hsl': { const [h, s, l] = rgbHSL(...fromXYZ('srgb', x)); return [h, s * 100, l * 100]; }
    case 'hwb': { const c = fromXYZ('srgb', x), h = hueOf(c); return [h, Math.min(...c) * 100, (1 - Math.max(...c)) * 100]; }
    case 'xyz-d50': return mul(inv(D50_65), x);
    case 'lch': return polar(fromXYZ('lab', x), 0.0015);
    case 'lab': { const f = mul(inv(D50_65), x).map((v, i) => v / K50[i]).map(v => (v > EPS ? Math.cbrt(v) : (KAP * v + 16) / 116)); return [116 * f[1] - 16, 500 * (f[0] - f[1]), 200 * (f[1] - f[2])]; }
    case 'oklch': return polar(fromXYZ('oklab', x), 0.000004);
    case 'oklab': return mul(OK2, mul(OK1, x).map(Math.cbrt));
  }
  return x;
};
// A colour in hand: {sp: space, c: three numbers (null for none), a: alpha or
// null, old: written the old way, so printed as rgb()}.
const convert = (col, space) => {
  if (col.sp === space) return col.c;
  return fromXYZ(space, toXYZ(col.sp, col.c.map(v => (v === null ? 0 : v))));
};
const bytesOf = t => { const n = $.colorName(t.l); return n < 0 ? null : [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, t.l === 'transparent' ? 0 : 1]; };
const ALIASES = { xyz: 'xyz-d65' };
const FUNCS = {
  rgb: ['r', 'g', 'b'], rgba: ['r', 'g', 'b'], hsl: ['h', 's', 'l'], hsla: ['h', 's', 'l'], hwb: ['h', 'w', 'b'], lab: ['l', 'a', 'b'], lch: ['l', 'c', 'h'], oklab: ['l', 'a', 'b'], oklch: ['l', 'c', 'h'],
};
const PCT = { rgb: [255, 255, 255], hsl: [0, 100, 100], hwb: [0, 100, 100], lab: [100, 125, 125], lch: [100, 150, 0], oklab: [1, 0.4, 0.4], oklch: [1, 0.4, 0] };
// One component: a number, null for none, undefined when wrong, or text that
// can't be known yet.
const bareMath = x => (x.k === 'f' || x.k === 'x' ? mathTextOf(x) : 'calc(' + mathTextOf(x) + ')');
const component = (t, scale, hue, keepCalc = false) => {
  if (t.t === 'i' && t.l === 'none') return null;
  if (t.t === 'i' && channels && channels.has(t.l)) { const v = channels.get(t.l); return typeof v === 'number' || v === null ? v : t.l; }
  if (t.t === 'n') return t.n;
  if (t.t === 'p') return hue ? undefined : (t.n * scale) / 100;
  if (t.t === 'd') return hue && UNITS[t.u] && UNITS[t.u][0] === 'angle' ? t.n * UNITS[t.u][1] : undefined;
  if (t.t === 'f' && MATH.has(t.l)) {
    for (const want of hue ? ['number', 'angle'] : ['number', 'percentage']) {
      const x = calculation(t, want);
      if (!x) continue;
      if (isN(x)) {
        if (keepCalc) return 'calc(' + numUnit(x) + ')';
        return want === 'percentage' ? (x.v * scale) / 100 : x.v;
      }
      return bareMath(x);
    }
  }
  return undefined;
};
const alphaOf = (t, keepCalc = false) => { const v = component(t, 1, false, keepCalc); return typeof v === 'number' ? clampTo(v, 0, 1) : v; };
// Reads a colour: {text} when it can only be repeated, or a colour in hand.
const readColor = t => {
  if (t.t === 'h') {
    const h = t.v;
    if (!/^[\da-f]+$/i.test(h) || ![3, 4, 6, 8].includes(h.length)) return null;
    const n = (h.length < 6 ? [...h].map(c => c + c) : h.match(/../g)).map(x => parseInt(x, 16));
    return { sp: 'srgb', c: n.slice(0, 3).map(x => x / 255), a: n.length > 3 ? n[3] / 255 : 1, old: true };
  }
  if (t.t === 'i') {
    if (t.l === 'currentcolor') { if (C) ctxUsed = true; return C ? C.color() : { text: 'currentcolor' }; }
    if (t.l === 'transparent') return C ? { sp: 'srgb', c: [0, 0, 0], a: 0, old: true } : { text: 'transparent' };
    const n = bytesOf(t);
    if (n) return C ? { sp: 'srgb', c: n.slice(0, 3).map(x => x / 255), a: 1, old: true } : { text: t.l };
    if (SYSTEM.has(t.l)) { if (!C) return { text: t.l }; ctxUsed = true; const s = C.system && C.system(t.l); return s ? { sp: 'srgb', c: s.slice(0, 3).map(x => x / 255), a: s[3] === undefined ? 1 : s[3], old: true } : { sp: 'srgb', c: [0, 0, 0], a: 1, old: true }; }
    return null;
  }
  if (t.t !== 'f') return null;
  const name = t.l, fn = FUNCS[name];
  if (fn) return colorFn(name.replace(/^(rgb|hsl)a$/, '$1'), t.a);
  if (name === 'color') return colorFn('color', t.a);
  if (name === 'light-dark') {
    const p = splitComma(t.a);
    if (p.length !== 2 || p.some(x => x.length !== 1)) return null;
    const a = readColor(p[0][0]), b = readColor(p[1][0]);
    if (!a || !b) return null;
    if (C) ctxUsed = true;
    return C ? (C.dark && C.dark() ? b : a) : { text: `light-dark(${colText(a)}, ${colText(b)})` };
  }
  if (name === 'color-mix') return colorMix(t.a);
  if (name === 'color-layers') {
    const parts = splitComma(t.a);
    if (!parts.length) return null;
    const BLENDS = new Set(['normal','multiply','screen','overlay','darken','lighten','color-dodge','color-burn','hard-light','soft-light','difference','exclusion','hue','saturation','color','luminosity']);
    let blendMode = '';
    if (parts[0].length === 1 && parts[0][0].t === 'i' && BLENDS.has(parts[0][0].l)) {
      if (parts.length < 2) return null;
      blendMode = parts.shift()[0].l;
    }
    const cols = [];
    for (const p of parts) {
      if (p.length !== 1) return null;
      const c = readColor(p[0]);
      if (!c) return null;
      cols.push(c);
    }
    if (!cols.length) return null;
    const pre = blendMode && blendMode !== 'normal' ? blendMode + ', ' : '';
    return { text: `color-layers(${pre}${cols.map(colText).join(', ')})` };
  }
  if (name === 'alpha') {
    const [f, o, s, a] = t.a;
    if (t.a.length !== 4 || f.t !== 'i' || f.l !== 'from' || s.t !== 'c' || s.v !== '/') return null;
    const col = readColor(o);
    if (!col) return null;
    const old = channels;
    channels = new Map([['alpha', col.text || !C ? 'known' : col.a]]);
    try {
      const v = alphaOf(a);
      if (v === undefined) return null;
      if (!C || col.text) return { text: `alpha(from ${colText(col)} / ${a.t === 'i' ? a.l : a.t === 'p' ? numText(a.n) + '%' : a.t === 'n' ? numText(a.n) : typeof v === 'string' ? v : numeric(a, 'number') || numeric(a, 'percentage') || numText(v)})` };
      return { sp: col.sp, c: col.c, a: typeof v === 'string' ? 1 : v };
    } finally { channels = old; }
  }
  if (name === 'contrast-color') {
    if (t.a.length !== 1) return null;
    const a = readColor(t.a[0]);
    if (!a) return null;
    if (a.text) return { text: `contrast-color(${a.text})` };
    if (!C) return { text: `contrast-color(${colText(a)})` };
    const y = toXYZ(a.sp, a.c.map(v => v || 0))[1];
    const w = 1.05 / (y + 0.05), b = (y + 0.05) / 0.05;
    return { sp: 'srgb', c: w >= b ? [1, 1, 1] : [0, 0, 0], a: 1, old: true };
  }
  return null;
};
const colorFn = (name, T) => {
  let origin = null, i = 0, sp = name === 'rgb' ? 'srgb' : name;
  if (T.length && T[0].t === 'i' && T[0].l === 'from') {
    if (!T[1]) return null;
    origin = readColor(T[1]);
    if (!origin) return null;
    i = 2;
  }
  let names = FUNCS[name];
  if (name === 'color') {
    const s = T[i++];
    if (!s || s.t !== 'i') return null;
    sp = ALIASES[s.l] || s.l;
    if (!RGBS[sp] && sp !== 'xyz-d50' && sp !== 'xyz-d65') return null;
    names = sp.startsWith('xyz') ? ['x', 'y', 'z'] : ['r', 'g', 'b'];
  }
  let A = T.slice(i), alpha, old = false;
  const comma = A.some(t => t.t === 'c' && t.v === ',');
  if (comma) {
    if (origin || (name !== 'rgb' && name !== 'hsl')) return null;
    const p = splitComma(A);
    if (p.length < 3 || p.length > 4 || p.some(x => x.length !== 1)) return null;
    A = p.slice(0, 3).map(x => x[0]);
    if (A.concat(p[3] || []).some(t => t.t === 'i')) return null;
    if (name === 'hsl' && A.slice(1).some(t => t.t !== 'p' && t.t !== 'f')) return null;
    if (name === 'rgb') { const pc = A.map(t => (t.t === 'f' ? (calculation(t, 'percentage') ? 'p' : 'n') : t.t)); if (!pc.every(k => k === pc[0])) return null; }
    alpha = p[3] && p[3][0];
    old = true;
  } else {
    const k = A.findIndex(t => t.t === 'c' && t.v === '/');
    if (k >= 0) { if (k !== A.length - 2) return null; alpha = A[k + 1]; A = A.slice(0, k); }
    if (A.length !== 3) return null;
  }
  const before = channels, beforeC = C;
  try {
    if (origin) {
      channels = new Map([...names, 'alpha'].map(n => [n, 'known']));
      if (!origin.text && C) {
        const c = missing(origin, sp).map(v => (v === null ? null : name === 'rgb' ? v * 255 : v));
        names.forEach((n, j) => channels.set(n, c[j]));
        channels.set('alpha', origin.a);
      }
    }
    const pct = PCT[name] || [1, 1, 1];
    const keepCalc = !C && (name === 'color' || name === 'lab' || name === 'lch' || name === 'oklab' || name === 'oklch');
    const c = A.map((t, j) => component(t, pct[j], names[j] === 'h', keepCalc));
    let a = alpha ? alphaOf(alpha, keepCalc) : origin ? (C && !origin.text ? origin.a : undefined) : 1;
    if (c.includes(undefined) || (alpha && a === undefined)) return null;
    if (origin && !(C && !origin.text)) return { text: relativeText(name, sp, origin, A, c, names, alpha, a) };
    if (name === 'hsl' && typeof c[1] === 'number') c[1] = Math.max(0, c[1]);
    if ((name === 'lab' || name === 'lch') && typeof c[0] === 'number') c[0] = clampTo(c[0], 0, 100);
    if ((name === 'oklab' || name === 'oklch') && typeof c[0] === 'number') c[0] = clampTo(c[0], 0, 1);
    if ((name === 'lch' || name === 'oklch') && typeof c[1] === 'number') c[1] = Math.max(0, c[1]);
    if (name === 'rgb' && c.some(v => typeof v === 'string')) c.forEach((v, j) => { if (typeof v === 'number') c[j] = clampTo(v, 0, 255); });
    if (c.some(v => typeof v === 'string') || typeof a === 'string') return { text: `${name}(${name === 'color' ? sp + ' ' : ''}${c.map(v => (v === null ? 'none' : typeof v === 'string' ? v : numText(v))).join(' ')}${a === 1 ? '' : ' / ' + (a === null ? 'none' : typeof a === 'string' ? a : numText(a))})` };
    const fix = (v, lo, hi) => (v === null ? null : clampTo(v, lo, hi));
    switch (name) {
      case 'rgb': if (origin) return { sp: 'srgb', c: c.map(v => (v === null ? null : v / 255)), a }; if (c.includes(null) || a === null) return { sp: 'srgb', c: c.map(v => (v === null ? null : fix(v, 0, 255) / 255)), a }; return { sp: 'srgb', c: c.map(v => fix(v === null ? 0 : v, 0, 255) / 255), a: a === null ? 0 : a, old: true };
      case 'hsl': case 'hwb': {
        if (origin) {
          if (c.includes(null) || a === null) return { sp: name, c: [c[0] === null ? null : ((c[0] % 360) + 360) % 360, c[1], c[2]], a };
          const z = c.map(v => v || 0);
          const r = name === 'hsl' ? hslRGB(z[0], z[1] / 100, z[2] / 100) : hwbRGB(z[0], z[1] / 100, z[2] / 100);
          return { sp: 'srgb', c: r, a, raw: { sp: name, c: [((c[0] % 360) + 360) % 360, c[1], c[2]], a } };
        }
        if (c.includes(null) || a === null) return { sp: name, c: [c[0] === null ? null : ((c[0] % 360) + 360) % 360, c[1] === null ? null : name === 'hsl' ? Math.max(0, c[1]) : c[1], c[2]], a };
        const z = [Number.isFinite(c[0]) ? c[0] : 0, name === 'hsl' ? Math.max(0, c[1] || 0) : c[1] || 0, c[2] || 0];
        const r = name === 'hsl' ? hslRGB(z[0], z[1] / 100, z[2] / 100) : hwbRGB(z[0], z[1] / 100, z[2] / 100);
        return { sp: 'srgb', c: r.map(v => clampTo(v, 0, 1)), a: a === null ? 0 : a, old: true, raw: { sp: name, c: [((c[0] % 360) + 360) % 360, c[1], c[2]], a } };
      }
      case 'lab': case 'oklab': return { sp: name, c: [fix(c[0], 0, name === 'lab' ? 100 : 1), c[1], c[2]], a };
      case 'lch': case 'oklch': return { sp: name, c: [fix(c[0], 0, name === 'lch' ? 100 : 1), fix(c[1], 0), c[2] === null ? null : Number.isFinite(c[2]) ? ((c[2] % 360) + 360) % 360 : 0], a };
    }
    return { sp, c, a };
  } finally { channels = before; C = beforeC; }
};
const relativeText = (name, sp, origin, A, c, names, alpha, a) => {
  const one = (t, j) => (t.t === 'i' ? t.l : t.t === 'p' ? numText(t.n) + '%' : t.t === 'n' ? numText(t.n) : t.t === 'd' ? numText(t.n) + t.u : typeof c[j] === 'string' ? c[j] : numeric(t, 'number') || numeric(t, 'percentage') || numeric(t, 'angle') || tokText(t));
  const last = alpha && (alpha.t === 'i' ? alpha.l : alpha.t === 'p' ? numText(alpha.n) + '%' : alpha.t === 'n' ? numText(alpha.n) : typeof a === 'string' ? a : tokText(alpha));
  return `${name}(from ${colText(origin).replace(/^color-mix\(in oklab, /, 'color-mix(')} ${name === 'color' ? sp + ' ' : ''}${A.map(one).join(' ')}${last ? ' / ' + last : ''})`;
};
const RECT = new Set(['srgb', 'srgb-linear', 'display-p3', 'display-p3-linear', 'a98-rgb', 'prophoto-rgb', 'rec2020', 'lab', 'oklab', 'xyz', 'xyz-d50', 'xyz-d65']), POLAR = new Set(['hsl', 'hwb', 'lch', 'oklch']);
const readMethod = T => {
  if (T.length < 2 || T[0].t !== 'i' || T[0].l !== 'in' || T[1].t !== 'i') return null;
  const sp = ALIASES[T[1].l] || T[1].l;
  if (RECT.has(T[1].l)) return T.length === 2 ? { sp, hue: 'shorter' } : null;
  if (!POLAR.has(sp)) return null;
  if (T.length === 2) return { sp, hue: 'shorter' };
  if (T.length === 4 && T[2].t === 'i' && ['shorter', 'longer', 'increasing', 'decreasing'].includes(T[2].l) && T[3].t === 'i' && T[3].l === 'hue') return { sp, hue: T[2].l };
  return null;
};
const methodText = m => `in ${m.sp}${m.hue === 'shorter' ? '' : ` ${m.hue} hue`}`;
const colorMix = T => {
  const parts = splitComma(T);
  let m = { sp: 'oklab', hue: 'shorter' }, said = false;
  if (parts[0].length && parts[0][0].t === 'i' && parts[0][0].l === 'in') { m = readMethod(parts.shift()); said = true; if (!m) return null; }
  if (!parts.length) return null;
  const cols = [];
  for (const p of parts) {
    if (p.length < 1 || p.length > 2) return null;
    let k = p.findIndex(t => t.t === 'p' || (t.t === 'f' && MATH.has(t.l)));
    let w, wt, isCalc = false;
    if (p.length === 2) {
      if (k < 0) return null;
      wt = numeric(p[k], 'percentage', 0, 100);
      if (!wt) return null;
      if (p[k].t === 'f') {
        isCalc = true;
        const x = calculation(p[k], 'percentage');
        w = isN(x) ? clampTo(x.v, 0, 100) : undefined;
        if (!C && isN(x)) wt = 'calc(' + numText(w) + '%)';
      } else {
        w = clampTo(p[k].n, 0, 100);
      }
    }
    const c = readColor(p[p.length === 2 ? 1 - k : 0]);
    if (!c) return null;
    cols.push({ c, w, wt, isCalc });
  }
  const known = cols.every(x => x.wt === undefined || x.w !== undefined);
  const anyCalc = cols.some(x => x.isCalc);
  if (!C || cols.some(x => x.c.text) || !known) {
    let wts = cols.map(x => x.wt);
    if (!anyCalc && known && cols.some(x => x.w !== undefined)) {
      const given = cols.reduce((s, x) => s + (x.w || 0), 0), open = cols.filter(x => x.w === undefined).length;
      const ws = cols.map(x => (x.w === undefined ? Math.max(0, 100 - given) / open : x.w));
      if ((ws.length === 1 && ws[0] === 100) || (ws.length === 2 && ws[0] === 50 && ws[1] === 50)) wts = ws.map(() => undefined);
      else wts = ws.map(v => numText(v) + '%');
    }
    const meth = m.sp === 'oklab' ? '' : methodText(m) + ', ';
    return { text: `color-mix(${meth}${cols.map((x, i) => colText(x.c) + (wts[i] ? ' ' + wts[i] : '')).join(', ')})` };
  }
  const given = cols.reduce((s, x) => s + (x.w || 0), 0), open = cols.filter(x => x.w === undefined).length;
  const ws = cols.map(x => (x.w === undefined ? Math.max(0, 100 - given) / open : x.w)), sum = ws.reduce((s, x) => s + x, 0);
  const extra = sum < 100 ? sum / 100 : 1;
  let acc = cols[0].c;
  if (cols.length === 1) {
    const c = missing(acc, m.sp);
    if ((m.sp === 'hsl' || m.sp === 'hwb') && !c.includes(null) && acc.a !== null) {
      const z = c.map(v => v || 0);
      acc = { sp: 'srgb', c: m.sp === 'hsl' ? hslRGB(z[0], z[1] / 100, z[2] / 100) : hwbRGB(z[0], z[1] / 100, z[2] / 100), a: acc.a, raw: { sp: m.sp, c, a: acc.a } };
    } else {
      acc = { sp: m.sp, c, a: acc.a };
    }
  } else if (sum === 0) {
    for (let i = 1; i < cols.length; i++) acc = blend(m, acc, cols[i].c, 0.5);
  } else {
    let at = ws[0] / sum;
    for (let i = 1; i < cols.length; i++) { const w = ws[i] / sum, tot = at + w; acc = blend(m, acc, cols[i].c, tot === 0 ? 0.5 : at / tot); at = tot; }
  }
  if (acc.a !== null) acc.a *= extra;
  return acc;
};
const carry = { srgb: 'rgb', 'srgb-linear': 'rgb', 'display-p3': 'rgb', 'display-p3-linear': 'rgb', 'a98-rgb': 'rgb', 'prophoto-rgb': 'rgb', rec2020: 'rgb', 'xyz-d50': 'rgb', 'xyz-d65': 'rgb' };
const ROLE = { lab: ['L', 'a', 'b'], oklab: ['L', 'a', 'b'], lch: ['L', 'C', 'H'], oklch: ['L', 'C', 'H'], hsl: ['H', 'C', 'L'], hwb: ['H', 'w', 'k'] };
const roles = sp => ROLE[sp] || (carry[sp] ? ['R', 'G', 'B'] : []);
const missing = (col, sp) => {
  const src = col.raw || col, r = roles(src.sp), none = new Set(src.c.map((v, i) => (v === null ? r[i] : '')).filter(Boolean));
  if (src.c.every(v => v === null)) return [null, null, null];
  if (none.has('a') && none.has('b')) { none.add('C'); none.add('H'); }
  if (none.has('C') && none.has('H')) { none.add('a'); none.add('b'); }
  if (none.has('w') && none.has('k')) { none.add('C'); none.add('L'); }
  if (none.has('C') && none.has('L')) { none.add('w'); none.add('k'); }
  let sc = src.c.slice();
  if (src.sp !== sp) {
    if (src.sp === 'lch' && sc[1] !== null && sc[1] <= 0.0015) { sc[1] = 0; none.add('H'); }
    else if (src.sp === 'oklch' && sc[1] !== null && sc[1] <= 0.000004) { sc[1] = 0; none.add('H'); }
    else if (src.sp === 'hsl') {
      if ((sc[1] !== null && sc[1] <= 0.001) || (sc[2] !== null && (Math.abs(sc[2]) <= 0.001 || Math.abs(sc[2] - 100) <= 0.001))) {
        sc[1] = 0;
        if (sc[2] !== null && Math.abs(sc[2]) <= 0.001) sc[2] = 0;
        if (sc[2] !== null && Math.abs(sc[2] - 100) <= 0.001) sc[2] = 100;
        none.add('H');
      }
    } else if (src.sp === 'hwb' && (sc[1] !== null || sc[2] !== null)) {
      const w = sc[1] || 0, k = sc[2] || 0;
      if (w + k >= 99.999) {
        const g = (w / (w + k)) * 100;
        sc = [0, g, 100 - g];
        none.add('H');
      }
    }
  }
  const c = src.sp === sp ? sc : convert({ sp: src.sp, c: sc }, sp).slice(), q = roles(sp);
  if (POLAR.has(sp) && src.sp !== sp) {
    const h = q.indexOf('H');
    const grey = sp === 'hsl' ? c[1] <= 0.001 : sp === 'hwb' ? c[1] + c[2] >= 99.999 : c[1] <= (sp === 'lch' ? 0.0015 : 0.000004);
    if (grey) {
      c[h] = null;
      if (sp === 'lch' || sp === 'oklch' || sp === 'hsl') c[1] = 0;
    }
  }
  c.forEach((v, i) => { if (none.has(q[i])) c[i] = null; });
  return c;
};
const blend = (m, A, B, p) => {
  const x = missing(A, m.sp), y = missing(B, m.sp), hue = roles(m.sp).indexOf('H');
  for (let i = 0; i < 3; i++) { if (x[i] === null) x[i] = y[i]; else if (y[i] === null) y[i] = x[i]; }
  let a = A.a, b = B.a;
  if (a === null) a = b; else if (b === null) b = a;
  if (hue >= 0 && x[hue] !== null) {
    let d = y[hue] - x[hue];
    if (m.hue === 'shorter') { if (d > 180) x[hue] += 360; else if (d < -180) y[hue] += 360; }
    else if (m.hue === 'longer') { if (d > 0 && d < 180) x[hue] += 360; else if (d > -180 && d <= 0) y[hue] += 360; }
    else if (m.hue === 'increasing') { if (d < 0) y[hue] += 360; } else if (d > 0) x[hue] += 360;
  }
  const q = 1 - p, al = a === null ? null : a * p + b * q;
  const c = x.map((v, i) => {
    if (v === null) return null;
    if (i === hue) return (((v * p + y[i] * q) % 360) + 360) % 360;
    if (al === null) return v * p + y[i] * q;
    return al === 0 ? 0 : (v * a * p + y[i] * b * q) / al;
  });
  if (m.sp === 'hsl' || m.sp === 'hwb') {
    if (c.includes(null) || al === null) return { sp: m.sp, c, a: al };
    const z = c.map(v => v || 0);
    return { sp: 'srgb', c: m.sp === 'hsl' ? hslRGB(z[0], z[1] / 100, z[2] / 100) : hwbRGB(z[0], z[1] / 100, z[2] / 100), a: al, raw: { sp: m.sp, c, a: al } };
  }
  return { sp: m.sp, c, a: al };
};
const colText = c => {
  if (c.text) return c.text;
  if (c.old) return rgbText(c.c[0] * 255, c.c[1] * 255, c.c[2] * 255, c.a === null ? 0 : c.a);
  const fmt = v => {
    if (v === null) return 'none';
    if (v === Infinity) return 'calc(infinity)';
    if (v === -Infinity) return 'calc(-infinity)';
    if (v !== v) return '0';
    if (Math.abs(v) < 1e-12) return '0';
    const s = numText(+v.toPrecision(6));
    return s.includes('e') ? (v.toFixed(6).replace(/\.?0+$/, '') || '0') : s;
  };
  const n = fmt, p = v => (v === null ? 'none' : fmt(v) + '%'), al = c.a === null ? ' / none' : c.a >= 1 ? '' : ' / ' + fmt(c.a);
  if (RGBS[c.sp] || c.sp.startsWith('xyz')) return `color(${c.sp} ${c.c.map(n).join(' ')}${al})`;
  if (c.sp === 'hsl' || c.sp === 'hwb') return `${c.sp}(${n(c.c[0])} ${p(c.c[1])} ${p(c.c[2])}${al})`;
  return `${c.sp}(${c.c.map(n).join(' ')}${al})`;
};
const colorText = t => { const c = readColor(t); return c ? colText(c) : null; };
// [red, green, blue (0 to 255), alpha]
const colorBytes = c => { const x = convert(c, 'srgb').map(v => Math.max(0, Math.min(255, (v || 0) * 255))); return [...x, c.a === null ? 0 : c.a]; };

// ------------------------------------------------------------ grammar
// A matcher is (T, i, k): tries to match tokens from i, and calls k(j, pieces)
// for each way it can; gives k's first result that isn't null.
const compiled = new Map();
const SYNTAX = {}, SERIAL = {}; // named productions, and what prints them
const compile = src => {
  let m = compiled.get(src);
  if (!m) { m = new Parser(src).all(); compiled.set(src, m); }
  return m;
};
const production = name => {
  let m = compiled.get('\0' + name);
  if (m) return m;
  const hold = { m: null }, lazy = (T, i, k) => hold.m(T, i, k);
  compiled.set('\0' + name, lazy);
  const src = SYNTAX[name];
  if (src === undefined) throw new Error('no CSS production ' + name);
  const inner = typeof src === 'function' ? src : compile(src), ser = SERIAL[name];
  hold.m = ser ? (T, i, k) => inner(T, i, (j, p) => { const q = ser(p); return q ? k(j, q) : null; }) : inner;
  compiled.set('\0' + name, hold.m);
  return hold.m;
};
const leafOf = (f, lo, hi, not) => (T, i, k) => {
  const t = T[i];
  if (!t || (not && t.t === 'i' && not.includes(t.l))) return null;
  const s = f(t, lo, hi);
  return s === null || s === undefined ? null : k(i + 1, [s]);
};
const kwMatch = w => { const l = low(w); return (T, i, k) => { const t = T[i]; return t && t.t === 'i' && t.l === l ? k(i + 1, [C || w === l ? w : w]) : null; }; };
const chMatch = c => (T, i, k) => { const t = T[i]; return t && t.t === 'c' && t.v === c ? k(i + 1, [c]) : null; };
const seqMatch = a => {
  if (a.length === 1) return a[0];
  const step = (n, T, i, p, k) => (n === a.length ? k(i, p) : a[n](T, i, (j, q) => step(n + 1, T, j, q.length ? p.concat(q) : p, k)));
  return (T, i, k) => step(0, T, i, [], k);
};
const altMatch = a => (T, i, k) => { for (const m of a) { const r = m(T, i, k); if (r) return r; } return null; };
const anyMatch = (a, all) => (T, i, k) => {
  const slots = a.map(() => null);
  const flat = () => { const o = []; for (const s of slots) if (s) o.push(...s); return o; };
  const step = (i, n) => {
    if (n < a.length) for (let x = 0; x < a.length; x++) {
      if (slots[x]) continue;
      const r = a[x](T, i, (j, p) => { if (j === i) return null; slots[x] = p; const r = step(j, n + 1); slots[x] = null; return r; });
      if (r) return r;
    }
    if (!all) return n ? k(i, flat()) : null;
    if (n === a.length) return k(i, flat());
    // whatever is left has to match nothing
    const rest = a.map((m, x) => x).filter(x => !slots[x]);
    const empty = y => { if (y === rest.length) return k(i, flat()); const x = rest[y]; return a[x](T, i, (j, p) => { if (j !== i) return null; slots[x] = p; const r = empty(y + 1); slots[x] = null; return r; }); };
    return empty(0);
  };
  return step(i, 0);
};
const repMatch = (m, lo, hi, comma) => (T, i, k) => {
  if (hi > 64 && T.length - i > 64) {
    // Iterative greedy repetition for long lists (e.g. 1000-stop gradients) to avoid stack overflow.
    const pos = [i], chunks = [];
    let cur = i, n = 0;
    while (n < hi) {
      let j = cur;
      const sep = comma && n > 0;
      if (sep) {
        if (!T[cur] || T[cur].t !== 'c' || T[cur].v !== ',') break;
        j = cur + 1;
      }
      let next = -1, got = null;
      m(T, j, (e, q) => { if (e === j) return null; next = e; got = q; return true; });
      if (next < 0) break;
      chunks.push(sep ? [',', ...got] : got);
      cur = next;
      pos.push(cur);
      n++;
    }
    const flat = [];
    for (let x = 0; x < n; x++) for (let y = 0; y < chunks[x].length; y++) flat.push(chunks[x][y]);
    for (let c = n; c >= lo; c--) {
      const r = k(pos[c], flat);
      if (r) return r;
      if (c > lo) flat.length -= chunks[c - 1].length;
    }
    return null;
  }
  const step = (n, i, p) => {
    if (n < hi) {
      let j = i;
      const sep = comma && n > 0;
      if (!sep || (T[i] && T[i].t === 'c' && T[i].v === ',')) {
        if (sep) j = i + 1;
        const r = m(T, j, (e, q) => (e === j ? null : step(n + 1, e, p.concat(sep ? [',', ...q] : q))));
        if (r) return r;
      }
    }
    return n >= lo ? k(i, p) : null;
  };
  return step(0, i, []);
};
const fnMatch = (name, inner) => {
  const ser = SERIAL[name + '()'], lo = low(name);
  return (T, i, k) => {
    const t = T[i];
    if (!t || t.t !== 'f' || t.l !== lo) return null;
    let p = inner(t.a, 0, (j, p) => (j === t.a.length ? p : null));
    if (!p) return null;
    if (ser) { p = ser(p); if (!p) return null; }
    const canonical = lo === '-webkit-image-set' ? 'image-set' : name;
    return k(i + 1, [canonical + '(' + join(p) + ')']);
  };
};
const blockMatch = (open, inner) => (T, i, k) => {
  const t = T[i];
  if (!t || t.t !== open) return null;
  const p = inner(t.a, 0, (j, p) => (j === t.a.length ? p : null));
  return p ? k(i + 1, [open + join(p) + CLOSE[open]]) : null;
};
const refMatch = name => (T, i, k) => longhandMatch(name)(T, i, (j, p) => k(j, [{ p: name, s: join(p) }]));
const longhandMatch = name => { const key = "'" + name; let m = compiled.get(key); if (!m) { const d = PROPS.get(name); if (!d) throw new Error('no CSS property ' + name); m = compile(d.syntax); const ser = SERIAL["'" + name]; if (ser) { const inner = m; m = (T, i, k) => inner(T, i, (j, p) => { const q = ser(p); return q ? k(j, q) : null; }); } compiled.set(key, m); } return m; };
class Parser {
  constructor(src) { this.k = src.match(/<'[^']+'>|<[^>]+>(?!\])|'[^']+'|\|\||&&|\{[\d, ]+\}|[-\w]+\(|[-\w]+|[^\s]/g) || []; this.i = 0; }
  all() { const m = this.alt(); if (this.i < this.k.length) throw new Error('bad CSS syntax near ' + this.k.slice(this.i).join(' ')); return m; }
  list(sep, next) { const a = [next()]; while (this.k[this.i] === sep) { this.i++; a.push(next()); } return a; }
  alt() { const a = this.list('|', () => this.or()); return a.length === 1 ? a[0] : altMatch(a); }
  or() { const a = this.list('||', () => this.and()); return a.length === 1 ? a[0] : anyMatch(a, false); }
  and() { const a = this.list('&&', () => this.seq()); return a.length === 1 ? a[0] : anyMatch(a, true); }
  seq() { const a = []; while (this.i < this.k.length && !['|', '||', '&&', ']', ')', '}', '⟧'].includes(this.k[this.i])) a.push(this.mult(this.term())); return seqMatch(a); }
  mult(m) {
    for (;;) {
      const x = this.k[this.i];
      let lo = 1, hi = 1, comma = false;
      if (x === '?') lo = 0; else if (x === '*') { lo = 0; hi = 4096; } else if (x === '+') hi = 4096; else if (x === '#') { hi = 4096; comma = true; }
      else if (x && x[0] === '{' && x.length > 1) { [lo, hi] = this.range(x); }
      else if (x === '!') { this.i++; const y = m; m = (T, i, k) => y(T, i, (j, p) => (j === i ? null : k(j, p))); continue; }
      else return m;
      this.i++;
      if (comma && this.k[this.i] && this.k[this.i][0] === '{' && this.k[this.i].length > 1) [lo, hi] = this.range(this.k[this.i++]);
      m = lo === 0 && hi === 1 ? optional(m) : repMatch(m, lo, hi, comma);
    }
  }
  range(x) { const p = x.slice(1, -1).split(','); return [+p[0], p.length === 1 ? +p[0] : p[1].trim() ? +p[1] : 4096]; }
  term() {
    const x = this.k[this.i++];
    if (x === '[') { const m = this.alt(); this.i++; return m; }
    if (x.startsWith("<'")) return refMatch(x.slice(2, -2));
    if (x[0] === '<' && x.length > 1) {
      let [, name, range, not] = /^<([^\[\s^]+)\s*(?:\[([^\]]+)\])?(?:\^([-\w,]+))?>$/.exec(x), lo, hi;
      if (range) { [lo, hi] = range.split(',').map(v => v.trim()); lo = lo.startsWith('-∞') ? undefined : parseFloat(lo); hi = hi === '∞' ? undefined : parseFloat(hi); }
      if (name === 'any') return (T, i, k) => k(T.length, [rawText(T.slice(i))]);
      if (LEAF[name]) return leafOf(LEAF[name], lo, hi, not && not.split(','));
      return (T, i, k) => production(name)(T, i, k);
    }
    if (x[0] === "'" && x.length > 2) return chMatch(x.slice(1, -1));
    if (x === '(' || x === '{') { const m = this.alt(); this.i++; return blockMatch(x, m); }
    if (x === '⟦') { const m = this.alt(); this.i++; return blockMatch('[', m); }
    if (x.endsWith('(')) { const name = x.slice(0, -1); if (this.k[this.i] === ')') { this.i++; return fnMatch(name, (T, i, k) => k(i, [])); } const m = this.alt(); this.i++; return fnMatch(name, m); }
    if (/^[-\w]+$/.test(x)) return kwMatch(x);
    return chMatch(x);
  }
}
const optional = m => (T, i, k) => m(T, i, k) || k(i, []);
const matchAll = (m, T) => m(T, 0, (j, p) => (j === T.length ? p : null));
const PROPS = new Map();

return {
  tokenize, some, low, join, rawText, tokText, numText, strText, idText, urlText, parseUrlFn, formatUrlFn, SYNTAX, SERIAL, LEAF, PROPS, WIDE, MATH, UNITS, production, compile, longhandMatch, matchAll, numeric, splitComma, mathTree: mathFn, calculation, readColor, blend, colText, colorText, colorBytes, bytesOf, rgbText, mathTextOf, readMethod, methodText, convert,
  sizeMath, withRandProp, stampRandom, joinsName,
  // Runs f while values mean what `c` says.
  computing(c, f) { const old = C; C = c; try { return f(); } finally { C = old; } },
  computed: () => C,
  useCtx: () => { ctxUsed = true; },
  runTracked(f) {
    const prevCtx = ctxUsed, prevUrl = urlUsed;
    ctxUsed = false; urlUsed = false;
    try { return f(); }
    finally {
      lastPure = (ctxUsed ? 1 : 0) | (urlUsed ? 2 : 0);
      ctxUsed = prevCtx || ctxUsed;
      urlUsed = prevUrl || urlUsed;
    }
  },
  pureFlags: () => lastPure,
};
})();
