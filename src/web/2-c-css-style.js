// ---------------------------------------------------------------- style
// Blocks of declarations (element.style, a rule's style) and computed styles.
// A block is a Map from longhand to {v: text, imp, from}: `from` is the
// shorthand declaration {p, text} with var() in it that the longhand waits for.
const kebab = p => (p === 'cssFloat' ? 'float' : p.startsWith('--') ? p : p.replace(/[A-Z]/g, c => '-' + c.toLowerCase()).replace(/^(webkit|moz|ms)-/, '-$1-'));
const dimensional = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?[a-z]+$/i;
const DECLS = (() => {
const { PROPS, SHORTS, ALIAS } = CSSP;
// The name of a property as written in script: its CSS name, or null.
const names = new Map();
const propName = k => {
  let n = names.get(k);
  if (n !== undefined) return n;
  n = null;
  if (/^[a-zA-Z-]+$/.test(k) && !(k.includes('-') && /[A-Z]/.test(k))) { const c = kebab(k); if (CSSP.isProperty(c) || c === 'page-orientation' || c === 'size') n = c; }
  names.set(k, n);
  return n;
};
// Splits `name: value; …` into [name, value, important]. Blocks in braces (nested
// rules) are passed to `nested`, in order.
const split = (text, each, nested) => {
  const n = text.length;
  let i = 0;
  while (i < n) {
    const s = i;
    let depth = 0, colon = -1, plain = true;
    for (; i < n; i++) {
      const c = text[i];
      if (c === '\\') { i++; continue; }
      if (c === '"' || c === "'") { for (i++; i < n && text[i] !== c && text[i] !== '\n'; i++) if (text[i] === '\\') i++; continue; }
      if (c === '/' && text[i + 1] === '*') { const e = text.indexOf('*/', i + 2); i = e < 0 ? n : e + 1; continue; }
      if (c === '(' || c === '[') { depth++; continue; }
      if (c === ')' || c === ']') { if (depth) depth--; continue; }
      if (c === ';' && !depth) break;
      if (c === ':' && colon < 0 && !depth) colon = i;
      if (c === '{') {
        const e = blockEnd(text, i);
        if (depth || (colon >= 0 && (text.slice(s, colon).trim().startsWith('--') || (text.slice(colon + 1, i).trim() === '' && /^\s*(;|$)/.test(text.slice(e + 1)))))) { i = e; continue; }
        if (nested) nested(text.slice(s, i), text.slice(i + 1, e));
        plain = false;
        break;
      }
      if (c === '}' && !depth) { plain = plain && colon >= 0; }
    }
    if (!plain) { if (text[i] === '{') i = blockEnd(text, i); i++; continue; }
    if (colon >= 0 && colon < i) {
      let name = strip(text.slice(s, colon)), v = text.slice(colon + 1, i), imp = false;
      const m = /!\s*(?:\/\*[^]*?\*\/\s*)?important\s*(?:\/\*[^]*?\*\/\s*)?$/i.exec(v);
      if (m) { v = v.slice(0, m.index); imp = true; }
      if (/^-?-?[a-zA-Z_\\\x80-￿][-\w\\\x80-￿]*$/.test(name) || /^--/.test(name)) { if (name.includes('\\')) { const t = CSSV.tokenize(name); if (t.length === 1 && t[0].t === 'i') name = t[0].v; } { const custom = name.startsWith('--'), trimmed = stripOuterDecl(v); each(custom ? name : lc(name), custom ? (trimmed === '' ? ' ' : trimmed) : trimmed, imp); } }
    } else if (nested && text[s] === '@') nested(text.slice(s, i), null);
    i++;
  }
};
const stripOuterDecl = s => {
  let a = 0, b = s.length;
  const ws = c => c === 32 || c === 9 || c === 10 || c === 12 || c === 13;
  while (a < b) {
    if (ws(s.charCodeAt(a))) { a++; continue; }
    if (s.charCodeAt(a) === 47 && s.charCodeAt(a + 1) === 42) { const e = s.indexOf('*/', a + 2); a = e < 0 ? b : e + 2; continue; }
    break;
  }
  while (b > a) {
    if (ws(s.charCodeAt(b - 1))) { b--; continue; }
    if (b - a >= 4 && s.charCodeAt(b - 2) === 42 && s.charCodeAt(b - 1) === 47) {
      const k = s.lastIndexOf('/*', b - 4);
      if (k >= a && s.indexOf('*/', k + 2) === b - 2) { b = k; continue; }
    }
    break;
  }
  return s.slice(a, b);
};
const strip = s => (s.includes('/*') ? s.replace(/\/\*[^]*?(?:\*\/|$)/g, ' ') : s).trim();
const blockEnd = (text, i) => {
  let d = 0;
  for (; i < text.length; i++) {
    const c = text[i];
    if (c === '\\') { i++; continue; }
    if (c === '"' || c === "'") { for (i++; i < text.length && text[i] !== c && text[i] !== '\n'; i++) if (text[i] === '\\') i++; continue; }
    if (c === '/' && text[i + 1] === '*') { const e = text.indexOf('*/', i + 2); i = e < 0 ? text.length : e + 1; continue; }
    if (c === '{') d++; else if (c === '}' && --d === 0) return i;
  }
  return text.length;
};
// Numbers, and lengths in pixels, are what scripts set over and over: those
// that a property takes whatever they are need no parsing.
const anyNumber = new Map(), anyLength = new Map();
for (const p of 'width height min-width max-width min-height max-height inline-size block-size min-inline-size max-inline-size min-block-size max-block-size top right bottom left inset-block-start inset-block-end inset-inline-start inset-inline-end margin-top margin-right margin-bottom margin-left padding-top padding-right padding-bottom padding-left font-size line-height flex-basis row-gap column-gap border-top-width border-right-width border-bottom-width border-left-width border-top-left-radius border-top-right-radius border-bottom-right-radius border-bottom-left-radius letter-spacing word-spacing text-indent outline-width outline-offset'.split(' ')) anyLength.set(p, true);
for (const p of 'opacity line-height flex-grow flex-shrink zoom'.split(' ')) anyNumber.set(p, true);
const plain = (p, text) => {
  const c0 = text.charCodeAt(0);
  if (c0 < 48 || c0 > 57) return false;
  const n = parseFloat(text);
  if (!(n >= 0 && n < 1e6)) return false;
  const unit = text === n + 'px' ? 'px' : text === '' + n ? '' : null;
  if (unit === null) return false;
  const known = unit ? anyLength : anyNumber;
  let any = known.get(p);
  if (any === undefined) {
    any = PROPS.has(p) && ['0', '0.5', '1', '7', '1234.25'].every(x => { const r = CSSP.parse(p, x + unit); return r && r.raw === undefined && Object.keys(r).length === 1 && r[p] === x + unit; });
    known.set(p, any);
  }
  return any;
};
// Puts a declaration in the block; says whether it meant something.
// "all" occupies one declaration slot. It supplies a default to
// resettable longhands without changing their enumeration.
const resettable = new Set(SHORTS.get('all').longs);
const entry = (map, p) => map.get(p) || (resettable.has(p) && map.get('all'));
// The simple length parser used for box geometry reads at most seven
// fractional decimal digits. Other units and expressions go through
// the full property grammar and retain their original precision.
const fastLengths = /^(?:(?:min-)?(?:width|height|inline-size|block-size)|top|right|bottom|left|(?:margin|padding|scroll-padding)-(?:top|right|bottom|left|(?:block|inline)-(?:start|end))|font-size|shape-margin|offset-distance|c?[xy]|r[xy]?)$/;
const decimalLength = (s, sign, whole, frac, unit) => {
  const magnitude = +whole + +frac * 1.0000000000000001e-7;
  return (sign === '-' && magnitude ? '-' : '') + magnitude + unit;
};
const invalidateLines = map => { map._lines = null; map._clines = null; };
// Match the layout parser's unitless length quirk in CSSOM writes.
// Do not change numbers in calculations, custom properties or strings.
const legacyLength = /^(?:(?:min-|max-)?(?:width|height)|top|left|bottom|right|(?:margin|padding)(?:-(?:top|right|bottom|left))?|border(?:-(?:top|right|bottom|left))?-width|border-spacing|font-size|text-indent|vertical-align|letter-spacing|word-spacing|background-position|clip)$/;
const legacyNumber = /(^|[\t\n\f\r ,])([+-]?(?:\d*\.\d+|\d+)(?:[eE][+-]?\d+)?)(?=$|[\t\n\f\r ,])/g;
const legacyUnits = (p, value) => {
  if (p === 'clip') return value.replace(/^rect\(([^()]*)\)$/i, (_,v) => 'rect(' + v.replace(legacyNumber,'$1$2px') + ')');
  return value.includes('(') ? value : value.replace(legacyNumber,'$1$2px');
};
// The CSSOM map is also the source for the next unrelated inline edit.
// Preserve hashless colors accepted by the quirks-mode layout parser.
// Only the color longhands and border-color accept this quirk.
const legacyColor = /^(?:color|background-color|border(?:-(?:top|right|bottom|left))?-color)$/;
const legacyColors = text => {
  const tokens = CSSV.tokenize(text);
  if (tokens.length > 4) return text;
  let out = '', pos = 0;
  for (const t of tokens) {
    let hex;
    if (t.t === 'i' && /^(?:[\da-f]{3}|[\da-f]{6})$/i.test(t.v)) hex = t.v;
    else if ((t.t === 'n' || t.t === 'd') && t.int && text[t.s] !== '-') {
      const digits = String(t.n) + (t.u || '');
      if (/^[\da-f]{1,6}$/i.test(digits)) hex = digits.padStart(6,'0');
    }
    if (!hex) continue;
    out += text.slice(pos,t.s) + '#' + hex;
    pos = t.e;
  }
  return out + text.slice(pos);
};
// CSSOM's "set a CSS declaration" orders the target after its counterparts
// with different mapping logic, even if the value and priority are unchanged.
// Mapping groups are independent of the current writing mode.
const oppositeMappings = new Map();
const registerMappingGroup = (physical, logical) => {
  for (const p of physical) oppositeMappings.set(p, logical);
  for (const p of logical) oppositeMappings.set(p, physical);
};
for (const group of ['margin', 'padding', 'scroll-margin', 'scroll-padding', 'inset']) {
  registerMappingGroup(SHORTS.get(group).longs,
    [...SHORTS.get(group + '-block').longs, ...SHORTS.get(group + '-inline').longs]);
}
registerMappingGroup(['width', 'height'], ['inline-size', 'block-size']);
registerMappingGroup(['min-width', 'min-height'], ['min-inline-size', 'min-block-size']);
registerMappingGroup(['max-width', 'max-height'], ['max-inline-size', 'max-block-size']);
const prepareMappedWrite = (map, p) => {
  if (map.size < 2 || !map.has(p)) return;
  const others = oppositeMappings.get(p);
  if (!others) return;
  let seen = false;
  for (const key of map.keys()) {
    if (key === p) seen = true;
    else if (seen && others.includes(key)) {
      map.delete(p); // The following set appends only this longhand.
      return;
    }
  }
};
let fromSeq = 0;
const declare = (map, name, text, imp, append, source) => {
  const custom = name.startsWith('--'), p = custom ? name : CSSP.resolveName(name);
  if (!custom && source && /[0-9](?:$|[\s,)])/.test(text) && legacyLength.test(p) &&
      (source === true ? $.quirks() : source.ownerDocument?.compatMode === 'BackCompat')) text = legacyUnits(p,text);
  if (!custom && text.length >= 9 && text.includes('.') && /\.\d{7}/.test(text)) {
    if (fastLengths.test(p)) text = text.replace(/^(-?)(\d*)\.(\d{7})\d*(px|%)$/i, decimalLength);
    else if (p === 'transform' && /^(?:translate[XYZ]|translate3d|rotateZ?)\([^()]+\)$/i.test(text))
      text = text.replace(/(?<=[(, ])(-?)(\d*)\.(\d{7})\d*(px|deg|rad|grad|turn)(?=[,) ])/gi, decimalLength);
  }
  if (p === 'all') {
    const parsed = CSSP.parse(p,text);
    if (!parsed) return false;
    const prev = map.get('all');
    if (append && prev && prev.imp && !imp) return true;
    invalidateLines(map);
    const important = [];
    for (const [k,e] of map) {
      if (!resettable.has(k)) continue;
      if (append && e.imp && !imp) important.push([k,e]);
      map.delete(k);
    }
    if (append) map.delete('all');
    map.set('all',{v:parsed.raw ?? parsed.color, imp, from:null});
    for (const [k,e] of important) map.set(k,e);
    return true;
  }
  if (!append && !custom && plain(p, text)) {
    invalidateLines(map);
    prepareMappedWrite(map, p);
    // Keep the parsed value for layout even when the CSSOM rounds it.
    if ((text.length > 7 && text.includes('.')) || text.includes('e')) {
      const px = text.endsWith('px');
      if (text.includes('e') || text.length > (px ? 9 : 7)) {
        const value = CSSV.numText(parseFloat(text)) + (px ? 'px' : '');
        if (value !== text) {
          map.set(p, {v:value, exact:text, imp, from:null, seq:++fromSeq});
          return true;
        }
      }
    }
    const prev = map.get(p);
    if (prev && !prev.from && prev.absolute === undefined && prev.exact === undefined && prev.typed === undefined) { prev.v = text; prev.imp = imp; prev.seq = ++fromSeq; }
    else map.set(p, { v: text, imp, from: null, seq: ++fromSeq });
    return true;
  }
  let r = CSSP.parse(name, text);
  if (!r && source && legacyColor.test(p) &&
      (source === true ? $.quirks() : source.ownerDocument?.compatMode === 'BackCompat')) {
    const normalized = legacyColors(text);
    if (normalized !== text) r = CSSP.parse(name, normalized);
  }
  if (!r) return false;
  invalidateLines(map);
  const put = (l, e) => {
    e.seq = ++fromSeq;
    if (append) {
      const o = entry(map,l);
      if (o && o.imp && !imp) return;
      map.delete(l);
    } else prepareMappedWrite(map, l);
    map.set(l, e);
  };
  if (r.raw !== undefined) {
    const exact = CSSP.customText(r.raw);
    const sh = SHORTS.get(p);
    if (!sh) { const e = { v: r.raw, imp, from: null }; if (exact !== r.raw) e.exact = exact; put(p, e); return true; }
    const from = { p, text: r.raw, exact: exact !== r.raw ? exact : undefined, seq: ++fromSeq };
    for (const l of sh.longs) put(l, { v: '', imp, from });
    return true;
  }
  for (const l in r) {
    const e = { v: r[l], imp, from: null };
    // A rounded control point can change which side of an integer or
    // discrete boundary a sample falls on. Keep the validated curve for
    // the cascade while exposing its usual CSSOM serialization.
    if (l === p && (p === 'transition-timing-function' || p === 'animation-timing-function') &&
        text.length >= 13 && (text[0] === 'c' || text[0] === 'C') && /^cubic-bezier\([-+.0-9eE,\s]+\)$/i.test(text)) e.exact = text;
    if (l === p && e.v !== text) {
      // CSS closes open functions at EOF. Finish them before the
      // declaration separator is added, retaining full numeric precision.
      if (p === 'perspective-origin' || p === 'transform' || (p.endsWith('color') && /\bfrom\s|color-mix\(/i.test(text)) || /(?:^|[^\d.])(?:-0(?:\.0*)?[a-z%])/i.test(text)) e.exact = CSSP.customText(text);
      else {
        const c0 = text.charCodeAt(0);
        if (((c0 >= 48 && c0 <= 57) || c0 === 45 || c0 === 43 || c0 === 46) && dimensional.test(text)) e.exact = text;
      }
    }
    put(l, e);
  }
  return true;
};
const read = (text, map = new Map(), source) => { invalidateLines(map); split(text, (n, v, imp) => declare(map, n, v, imp, true, source)); return map; };
const WIDE = CSSV.WIDE;
const shortText = (map, sh, hasAll = map.has('all')) => {
  const longs = sh.longs, len = longs.length;
  let first = null, wide = 0, sameWide = true, functions = false;
  for (let i = 0; i < len; i++) {
    const l = longs[i];
    const e = hasAll ? entry(map, l) : map.get(l);
    if (!e) return '';
    if (!first) first = e;
    else if (e.imp !== first.imp || e.from !== first.from) return '';
    if (WIDE.has(e.v)) {
      wide++;
      if (e.v !== first.v) sameWide = false;
    }
    if (!functions && e.v.includes('(')) functions = true;
  }
  if (first.from) return first.from.p === sh.name ? first.from.text : '';
  if (wide) return wide === len && sameWide ? first.v : '';
  if (functions) {
    for (let i = 0; i < len; i++) {
      const l = longs[i];
      if (/(^|[^-\w])(var|env|attr|if|random-item)\(|--[^\s(]+\(/i.test((hasAll ? entry(map, l) : map.get(l)).v)) return '';
    }
  }
  return sh.text(hasAll ? l => entry(map, l).v : l => map.get(l).v);
};
const get = (map, name) => {
  if (name.startsWith('--')) { const e = map.get(name); return e ? e.v : ''; }
  const p = CSSP.resolveName(name), e = entry(map,p);
  if (p === 'all' && e) {
    for (const [k, item] of map) if (resettable.has(k) && item.v !== e.v) return '';
  }
  if (e) return e.from ? '' : e.v;
  const sh = SHORTS.get(p);
  return sh ? shortText(map, sh) : '';
};
const priority = (map, name) => {
  const p = name.startsWith('--') ? name : CSSP.resolveName(name), e = entry(map,p), sh = SHORTS.get(p);
  if (e) return e.imp ? 'important' : '';
  return sh && sh.longs.every(l => entry(map,l)?.imp) ? 'important' : '';
};
const remove = (map, name) => {
  const p = name.startsWith('--') ? name : CSSP.resolveName(name), sh = SHORTS.get(p);
  let did = map.delete(p);
  if (sh) for (const l of sh.longs) if (map.delete(l)) did = true;
  if (did) invalidateLines(map);
  return did;
};
const none = [];
const oneLong = new Set();
for (const [p, d] of PROPS) {
  if (d.in && d.in.length) {
    const shs = new Array(d.in.length);
    let min = 999;
    for (let i = 0; i < d.in.length; i++) {
      const sh = SHORTS.get(d.in[i]);
      shs[i] = sh;
      if (sh.longs.length < min) min = sh.longs.length;
    }
    d.inSh = shs;
    d.minShort = min;
    if (shs[shs.length - 1].longs.length === 1) oneLong.add(p);
  } else {
    d.inSh = null;
    d.minShort = 999;
  }
}
// Declarations keep the decoded identifier as their key. Escape it
// again when a style edit writes the block back to the attribute.
const declaredName = name => name.startsWith('--') ? CSSV.idText(name) : name;
const oneLine = (map, cascade, hint) => {
  if (hint !== undefined && !oneLong.has(hint)) {
    const e = map.get(hint);
    if (e && !e.from) return `${declaredName(hint)}: ${cascade && e.exact || e.v}${e.imp ? ' !important' : ''};`;
  }
  for (const [l, e] of map) {
    if (e.from) return cascade ? lines(map, true).join(' ') : `${declaredName(l)}: ${e.v}${e.imp ? ' !important' : ''};`;
    if (oneLong.has(l)) return lines(map, cascade).join(' ');
    return `${declaredName(l)}: ${cascade && e.exact || e.v}${e.imp ? ' !important' : ''};`;
  }
  return '';
};
// Repeated inline edits often build the same block on different elements.
// Keep one small snapshot per block size. Entries are mutable, so compare
// the ordered names, values and priorities.
const recentLines = new Map();
const lines = (map, cascade) => {
  const size = map.size;
  if (size === 0) return [];
  const cacheKey = cascade ? '_clines' : '_lines';
  if (map._size === size && map[cacheKey]) return map[cacheKey];
  if (size === 1) {
    for (const [l, e] of map) {
      if (e.from && !cascade) { map._size = 1; return map[cacheKey] = [`${declaredName(l)}: ${e.v}${e.imp ? ' !important' : ''};`]; }
      if (!e.from && !oneLong.has(l)) { map._size = 1; return map[cacheKey] = [`${declaredName(l)}: ${cascade && e.exact || e.v}${e.imp ? ' !important' : ''};`]; }
    }
  }
  const all = map.get('all');
  if (all) {
    // Serialization expands conflicting overrides. Deleting the
    // override restores the compact declaration and its default.
    for (const [p,e] of map) {
      if (!resettable.has(p) || (e.v === all.v && e.imp === all.imp)) continue;
      const expanded = new Map();
      // Explicit physical and logical overrides must follow the reset.
      for (const l of resettable) if (!map.has(l)) expanded.set(l,all);
      for (const [k,v] of map) if (k !== 'all') expanded.set(k,v);
      const out = lines(expanded,cascade);
      map._size = size;
      return map[cacheKey] = out;
    }
  }
  let snapshot;
  if (cascade) {
    let previous;
    if (!all && size >= 4 && size <= 48) {
      snapshot = [];
      previous = recentLines.get(size);
    }
    let hasPartialFrom = false;
    for (const [name, e] of map) {
      if (e.from) { hasPartialFrom = true; break; }
      if (snapshot) {
        if (e.exact !== undefined || name.length + e.v.length > 128) {
          snapshot = null;
          continue;
        }
        if (previous) {
          const i = snapshot.length, old = previous.snapshot;
          if (old[i] !== name || old[i+1] !== e.v || old[i+2] !== e.imp) previous = null;
        }
        snapshot.push(name, e.v, e.imp);
      }
    }
    if (hasPartialFrom) {
      const seenFrom = new Set(), items = [];
      for (const [l, e] of map) {
        if (all && resettable.has(l)) continue;
        if (e.from) {
          if (!seenFrom.has(e.from)) {
            seenFrom.add(e.from);
            // Resolve var() as a shorthand, but let lower rules supply
            // any longhand removed from the declaration block. Keep
            // these internal resets out of the public CSSOM text.
            const priority = e.imp ? ' !important' : '';
            let text = `${e.from.p}: ${e.from.exact || e.from.text}${priority};`;
            for (const prop of SHORTS.get(e.from.p).longs) {
              if (!map.has(prop)) text += ` ${prop}: revert-layer${priority};`;
            }
            items.push([e.from.seq || 0, text]);
          }
          continue;
        }
        items.push([e.seq || 0, `${declaredName(l)}: ${e.exact || e.v}${e.imp ? ' !important' : ''};`]);
      }
      items.sort((a, b) => a[0] - b[0]);
      const out = items.map(x => x[1]);
      map._size = size;
      return map[cacheKey] = out;
    }
    if (snapshot && previous) {
      map._size = size;
      return map._lines = map._clines = previous.lines;
    }
  }
  let done = null, failed = null;
  const out = [];
  if (size > 300) {
    const shAll = SHORTS.get('all');
    const v = shortText(map, shAll, !!all);
    if (v) {
      out.push(`all: ${v}${map.get('color').imp ? ' !important' : ''};`);
      done = new Set(shAll.longs);
    }
  }
  const hasAll = !!all;
  const order = size > 2 ? new Map() : null;
  if (order) { let idx = 0; for (const k of map.keys()) order.set(k, idx++); }
  const logGroup = p => {
    const m = /^(margin|padding|scroll-margin|scroll-padding|border|inset|overflow|overscroll-behavior|contain-intrinsic|corner)-(?:top|right|bottom|left|block|inline|start|end|x|y|width|height)/.exec(p);
    if (m) return m[1];
    if (/^(top|right|bottom|left)$/.test(p)) return 'inset';
    if (/^(?:(min-|max-)?(?:width|height|(?:inline|block)-size))$/.test(p)) return (p.startsWith('min-') ? 'min-' : p.startsWith('max-') ? 'max-' : '') + 'size';
    return '';
  };
  for (const [l, e] of map) {
    if ((done && done.has(l)) || (all && resettable.has(l))) continue;
    const d = PROPS.get(l);
    let hit = false;
    if (d && d.minShort <= size) {
      const shs = d.inSh;
      for (let si = 0; si < shs.length; si++) {
        const sh = shs[si], longs = sh.longs, len = longs.length;
        if (len > size) continue;
        const s = sh.name;
        if (failed && failed.has(s)) continue;
        let ok = true, lo = 1e9, hi = -1;
        for (let li = 0; li < len; li++) {
          const x = longs[li], o = map.get(x);
          if (!o || o.imp !== e.imp || (done && done.has(x))) { ok = false; break; }
          if (order) { const pos = order.get(x); if (pos < lo) lo = pos; if (pos > hi) hi = pos; }
        }
        if (ok && order && hi - lo >= len) {
          const grp = logGroup(longs[0]);
          if (grp) {
            const set = new Set(longs);
            for (const [k, pos] of order) if (pos > lo && pos < hi && !set.has(k) && logGroup(k) === grp) { ok = false; break; }
          }
        }
        if (!ok) { if (size > 2) (failed || (failed = new Set())).add(s); continue; }
        const v = shortText(map, sh, hasAll);
        if (v === '') { if (size > 2) (failed || (failed = new Set())).add(s); continue; }
        out.push(`${s}: ${v}${e.imp ? ' !important' : ''};`);
        if (!done) done = new Set();
        for (let li = 0; li < len; li++) done.add(longs[li]);
        hit = true;
        break;
      }
    }
    if (hit || (cascade && e.from)) continue;
    out.push(`${declaredName(l)}: ${cascade && e.exact || e.v}${e.imp ? ' !important' : ''};`);
  }
  map._size = size;
  // Without deferred shorthands or higher precision values, inline style
  // writes use the same declaration text for CSSOM and layout.
  if (snapshot) {
    recentLines.set(size, {snapshot, lines: out});
    map._lines = out;
  }
  return map[cacheKey] = out;
};
return { legacyUnits, propName, split, strip, blockEnd, declare, read, get, priority, remove, lines, oneLine, shortText, oneLong };
})();

const SD = $.symbol('style data');
const blockText = map => DECLS.lines(map).join(' ');
class CSSStyleDeclaration {
  constructor() { illegal(); }
  getPropertyValue(p) { need(1, arguments, "'getPropertyValue' on 'CSSStyleDeclaration'"); p = str(p); return this[SD].get(p.startsWith('--') ? p : lc(p)); }
  getPropertyPriority(p) { need(1, arguments, "'getPropertyPriority' on 'CSSStyleDeclaration'"); p = str(p); return this[SD].priority(p.startsWith('--') ? p : lc(p)); }
  setProperty(p, v, imp = undefined) {
    need(2, arguments, "'setProperty' on 'CSSStyleDeclaration'");
    p = str(p);
    if (p.startsWith('--')) { if (!/^--[^\s]+$/.test(p)) return; }
    else p = lc(p);
    imp = imp === undefined || imp === null ? '' : lc(imp);
    if (imp !== '' && imp !== 'important') return;
    this[SD].set(p, v === null ? '' : str(v), imp !== '');
  }
  removeProperty(p) { need(1, arguments, "'removeProperty' on 'CSSStyleDeclaration'"); p = str(p); if (!p.startsWith('--')) p = lc(p); const d = this[SD], old = d.get(p); d.set(p, '', false); return old; }
  item(i) { need(1, arguments, "'item' on 'CSSStyleDeclaration'"); return this[SD].names()[toULong(i)] || ''; }
  get length() { return this[SD].names().length; }
  get cssText() { return this[SD].text(); }
  set cssText(v) { this[SD].setText(v === null ? '' : str(v)); }
  get parentRule() { return this[SD].rule || null; }
}
hide(CSSStyleDeclaration.prototype, Symbol.iterator, Array.prototype[Symbol.iterator]);
tag(CSSStyleDeclaration, 'CSSStyleDeclaration');
class CSSStyleProperties extends CSSStyleDeclaration {
  get cssFloat() { return this[SD].get('float'); }
  set cssFloat(v) { this[SD].set('float', v === null ? '' : str(v), false); }
}
tag(CSSStyleProperties, 'CSSStyleProperties');
// Every property's name as a style has it: backgroundColor, background-color.
let propList = null;
const propNames = () => propList || (propList = [...new Set([...CSSP.PROPS.keys(), ...CSSP.SHORTS.keys(), ...Object.keys(CSSP.ALIAS)].flatMap(p => { const c = p.replace(/^-webkit-/, 'webkit-').replace(/-([a-z])/g, (_, x) => x.toUpperCase()); return p === 'float' ? ['cssFloat', 'float'] : [c, p]; }))]);
const styleProxy = {
  get(t, k) {
    if (typeof k === 'symbol' || k in t) return Reflect.get(t, k, t);
    const p = t[SD].name(k);
    if (p) return t[SD].get(p);
    const i = indexKey(k);
    return i >= 0 ? t[SD].names()[i] : undefined;
  },
  set(t, k, v) {
    if (typeof k !== 'symbol') { const p = t[SD].name(k); if (p) { t[SD].set(p, v === null ? '' : str(v), false); return true; } }
    return Reflect.set(t, k, v, t);
  },
  has(t, k) { if (typeof k === 'symbol' || k in t || t[SD].name(k)) return true; const i = indexKey(k); return i >= 0 && i < t[SD].names().length; },
  ownKeys(t) { return [...t[SD].names().keys()].map(String).concat(propNames().filter(p => !(p in t)), Reflect.ownKeys(t).filter(k => k !== SD)); },
  getOwnPropertyDescriptor(t, k) {
    const i = indexKey(k);
    if (i >= 0) { const l = t[SD].names(); return i < l.length ? { value: l[i], enumerable: true, configurable: true, writable: false } : undefined; }
    if (k === SD || (k in t && !_hasOwn.call(t, k))) return undefined;
    const p = typeof k === 'symbol' ? null : t[SD].name(k);
    return p ? { value: t[SD].get(p), enumerable: true, configurable: true, writable: true } : Reflect.getOwnPropertyDescriptor(t, k);
  },
};
const makeStyle = (data, C = CSSStyleProperties) => { const s = Object.create(C.prototype); hide(s, SD, data); return new Proxy(s, styleProxy); };
// A block of declarations: `load` gives its Map, `save` keeps what changed.
const blockData = (load, save, extra) => ({
  name: DECLS.propName,
  names: () => [...load().keys()],
  get: p => DECLS.get(load(), p),
  priority: p => DECLS.priority(load(), p),
  text: () => blockText(load()),
  set(p, v, imp) {
    const map = load();
    if (v === '') { if (DECLS.remove(map, p)) save(map); return; }
    if (DECLS.declare(map, p, v, imp, false, extra?.element || !!extra?.rule)) save(map, p);
  },
  setText(v) { const map = load(); map.clear(); DECLS.read(v,map,extra?.element || !!extra?.rule); save(map); },
  ...extra,
});
// Keep the CSSOM spelling separate from the URL used by the cascade.
// Replacing a longhand creates a new entry, so unrelated writes retain
// the base that applied when that URL was assigned.
let inlineUrlBase = '';
const inlineUrlCache = new Map();
const resolveInlineURLs = value => {
  const base = CSSP.baseURL();
  if (value.length <= 1024) {
    if (base !== inlineUrlBase) { inlineUrlCache.clear(); inlineUrlBase = base; }
    const hit = inlineUrlCache.get(value);
    if (hit !== undefined) return hit;
  }
  const tokens = CSSV.tokenize(value);
  let changed = false;
  const visit = list => {
    for (const token of list) {
      const url = token.t === 'u' ? token :
        token.t === 'f' && token.l === 'url' && token.a[0]?.t === 's' ? token.a[0] : null;
      if (url) {
        if (!url.v || url.v.startsWith('#') || /^[a-z][-+.a-z0-9]*:/i.test(url.v)) continue;
        try { url.v = new URL(url.v, base).href; changed = true; } catch {}
      } else if (token.t === 'f') visit(token.a);
    }
  };
  visit(tokens);
  const out = changed ? CSSV.rawText(tokens) : value;
  if (value.length <= 1024) {
    if (inlineUrlCache.size >= 512) inlineUrlCache.clear();
    inlineUrlCache.set(value, out);
  }
  return out;
};
const inlineBlock = el => cached(el, 'inlineBlock', () => {
  let src = null, map = new Map();
  const resolve = (m, text) => {
    if (!text.includes('url(')) return;
    let resolved;
    for (const [name,e] of m) {
      if (name.startsWith('--') || !e.v.includes('url(') || (e.v.startsWith('url("data:') && e.v.indexOf('url(', 4) < 0)) continue;
      if (e.absolute === undefined) e.absolute = resolveInlineURLs(e.v);
      if (e.absolute !== e.v) {
        if (!resolved) resolved = new Map(m);
        resolved.set(name, { ...e, v: e.absolute });
      }
    }
    return resolved;
  };
  const load = () => {
    const a = $.attr(el, 'style') || '';
    if (a !== src) {
      src = a;
      map = DECLS.read(a,undefined,el);
      if (a.includes('url(')) {
        for (const [name, e] of map) {
          if (name.startsWith('--')) continue;
          if (e.absolute === undefined && e.v.includes('url(') && !(e.v.startsWith('url("data:') && e.v.indexOf('url(', 4) < 0)) {
            e.absolute = resolveInlineURLs(e.v);
          }
        }
      }
    }
    return map;
  };
  // Capture URLs already present in markup when exposing the declaration
  // block. Its first write can occur after a change to the document base.
  load();
  const putResolved = (t, rt) => {
    if (!treeState.editLog && !observers.length && !el[ATTRS] && !el[UP]) {
      $.setAttr(el, 'style', t, rt);
    } else {
      const old = $.attr(el, 'style');
      $.setAttr(el, 'style', t, rt);
      attrChanged(el, 'style', old, t, null);
    }
  };
  const putPlain = t => {
    if (!treeState.editLog && !observers.length && !el[ATTRS] && !el[UP] && el.setAttribute === Element.prototype.setAttribute) {
      $.setAttr(el, 'style', t);
    } else {
      el.setAttribute('style', t);
    }
  };
  return [load, (m, hint) => {
    const size = m.size;
    if (size === 0) { src = ''; map = m; putPlain(''); return; }
    if (size === 1) {
      const t = DECLS.oneLine(m, true, hint);
      const specT = DECLS.oneLine(m, false, hint);
      src = specT; map = m;
      if (t.includes('url(')) {
        for (const [name, e] of m) {
          if (!e.exact && !e.from && !DECLS.oneLong.has(name)) {
            if (!name.startsWith('--') && e.v.includes('url(') && !(e.v.startsWith('url("data:') && e.v.indexOf('url(', 4) < 0)) {
              if (e.absolute === undefined) e.absolute = resolveInlineURLs(e.v);
              if (e.absolute !== e.v) {
                putResolved(specT, `${name.startsWith('--') ? CSSV.idText(name) : name}: ${e.absolute}${e.imp ? ' !important' : ''};`);
                return;
              }
            }
            if (t !== specT) putResolved(specT, t); else putPlain(t);
            return;
          }
        }
        const resolved = resolve(m, t);
        if (resolved) { putResolved(specT, DECLS.lines(resolved, true).join(' ')); return; }
      }
      if (t !== specT) putResolved(specT, t); else putPlain(t);
      return;
    }
    const arr = DECLS.lines(m, true), t = arr.join(' ');
    const specArr = DECLS.lines(m, false), specT = specArr.join(' ');
    src = specT; map = m;
    const expandForEngine = /border-(?:top|right|bottom|left|block-start|block-end|inline-start|inline-end)-radius:|background:[^;]*border-area/.test(t);
    if ((expandForEngine || t !== specT) && !t.includes('url(')) {
      if (expandForEngine) {
        const longArr = [];
        for (const [name, e] of m) {
          if (e.from) continue;
          longArr.push(`${name.startsWith('--') ? CSSV.idText(name) : name}: ${e.exact || e.v}${e.imp ? ' !important' : ''};`);
        }
        putResolved(specT, longArr.join(' '));
      } else {
        putResolved(specT, t);
      }
      return;
    }
    if (!t.includes('url(')) { putPlain(t); return; }
    let changed = null, allDirect = !m.has('all');
    for (const [name, e] of m) {
      if (name.startsWith('--') || !e.v.includes('url(') || (e.v.startsWith('url("data:') && e.v.indexOf('url(', 4) < 0)) continue;
      if (e.absolute === undefined) e.absolute = resolveInlineURLs(e.v);
      if (e.absolute !== e.v) {
        if (!changed) changed = [];
        changed.push([name, e]);
        if (allDirect) {
          const d = CSSP.PROPS.get(name);
          if (e.exact || e.from || (d && d.minShort <= size)) allDirect = false;
        }
      }
    }
    if (!changed) { putPlain(t); return; }
    if (allDirect) {
      const copy = arr.slice();
      for (let ci = 0; ci < changed.length; ci++) {
        const [name, e] = changed[ci];
        const dn = name.startsWith('--') ? CSSV.idText(name) : name;
        const imp = e.imp ? ' !important' : '';
        const oldLine = `${dn}: ${e.v}${imp};`;
        const idx = copy.indexOf(oldLine);
        if (idx >= 0) copy[idx] = `${dn}: ${e.absolute}${imp};`;
        else { allDirect = false; break; }
      }
      if (allDirect) { putResolved(t, copy.join(' ')); return; }
    }
    const resolved = new Map(m);
    for (let ci = 0; ci < changed.length; ci++) {
      const [name, e] = changed[ci];
      resolved.set(name, { ...e, v: e.absolute });
    }
    putResolved(t, DECLS.lines(resolved, true).join(' '));
  },{element:el}];
});
const inlineStyle = el => makeStyle(blockData(...inlineBlock(el)));

// -------------------------------------------------------- computed style
const COMPUTED = (() => {
const { PROPS, SHORTS } = CSSP;
const known = new Map(); // does layout know a property?
const native = p => { let v = known.get(p); if (v === undefined) { v = $.supports(p); known.set(p, v); } return v; };
// What layout keeps as it was written, computed here.
const TEXTUAL = new Set('font-style d container-type container-name font-family background-image box-shadow text-shadow filter clip-path cursor transform-origin background-size background-repeat background-clip will-change touch-action fill stroke stroke-width accent-color object-position contain aspect-ratio list-style-image animation-name animation-duration animation-delay animation-timing-function animation-iteration-count animation-direction animation-fill-mode animation-play-state transition-duration transition-property transition-delay transition-timing-function transition-behavior grid-auto-flow grid-column-start grid-column-end grid-row-start grid-row-end grid-auto-rows grid-auto-columns grid-template-areas content font-variant color-scheme mask-image mask-position mask-size mask-repeat mask-origin mask-clip mask-composite mask-mode background-origin background-attachment background-blend-mode corner-top-left-shape corner-top-right-shape corner-bottom-right-shape corner-bottom-left-shape backdrop-filter border-image-source border-image-slice border-image-width border-image-outset border-image-repeat border-top-left-radius border-top-right-radius border-bottom-right-radius border-bottom-left-radius stroke-dasharray stroke-dashoffset counter-reset counter-increment counter-set quotes list-style-type'.split(' '));
for (const p of [...PROPS.keys(), ...SHORTS.keys(), ...Object.keys(CSSP.ALIAS)]) $.knowProps(p);
const COLOURED = /color$/, MATHY = /^(?:min|max|clamp|round|mod|rem|abs|sign|hypot|random)\(|^calc\(.*\(/;
const px = (el, p, pe) => parseFloat($.style(el, p, pe)) || 0;
const contextOf = (el, pe) => {
  let view = null, fs;
  const size = () => (fs === undefined ? (fs = px(el, 'font-size', pe)) : fs);
  const unit = u => {
    switch (u) {
      case 'em': return size();
      case 'rem': return px(document.documentElement, 'font-size', '');
      case 'ex': case 'ch': case 'cap': case 'ic': case 'lh': case 'rlh': case 'rex': case 'rch': case 'rcap': case 'ric': case 'cqw': case 'cqh': case 'cqi': case 'cqb': case 'cqmin': case 'cqmax': return $.unitPx(el, u, pe);
    }
    if (!view) {
      const [vw0, vh0] = $.viewport();
      const root = document.documentElement;
      const rw = root && $.style(root, 'overflow-y', '') === 'scroll' ? Math.max(0, vw0 - 15) : vw0;
      const rh = root && $.style(root, 'overflow-x', '') === 'scroll' ? Math.max(0, vh0 - 15) : vh0;
      view = [rw, rh];
    }
    const m = /^(?:[sld]?v|cq)(w|h|i|b|min|max)$/.exec(u);
    if (!m) return undefined;
    const [w, h] = view;
    const vert = $.style(el, 'writing-mode', pe) !== 'horizontal-tb';
    switch (m[1]) {
      case 'w': return w / 100;
      case 'h': return h / 100;
      case 'i': return (vert ? h : w) / 100;
      case 'b': return (vert ? w : h) / 100;
      case 'min': return Math.min(w, h) / 100;
    }
    return Math.max(w, h) / 100;
  };
  return {
    el, pe,
    stdUrl: true,
    unit,
    color: () => { const t = CSSV.tokenize($.style(el, 'color', pe)); return (t.length && CSSV.readColor(t[0])) || { sp: 'srgb', c: [0, 0, 0], a: 1, old: true }; },
    system(n) { return systemColor(n, this.dark()); },
    dark: () => /^dark$/.test(get(el, 'color-scheme', pe)) || (/dark/.test(get(el, 'color-scheme', pe)) && $.media('(prefers-color-scheme: dark)')),
    url: u => { try { return !u || u.startsWith('#') ? u : new URL(u, CSSP.baseURL()).href; } catch { return u; } },
    sibling: n => { const p = $.parent(el); if (!p) return 1; const l = $.kids(p).filter(x => $.kind(x) === 1); return n === 'sibling-count' ? l.length : l.indexOf(el) + 1; },
    get wm() { return $.style(el, 'writing-mode', pe); },
    get dir() { return $.style(el, 'direction', pe); },
  };
};
const FLOW = { 'horizontal-tb': ['top', 'bottom', 'left', 'right'], 'vertical-rl': ['right', 'left', 'top', 'bottom'], 'sideways-rl': ['right', 'left', 'top', 'bottom'], 'vertical-lr': ['left', 'right', 'top', 'bottom'], 'sideways-lr': ['left', 'right', 'bottom', 'top'] };
// The physical property a logical one stands for on this element.
const LOGICAL = /^(?:(margin|padding|scroll-margin|scroll-padding|border|inset)-(block|inline)-(start|end)(-(?:width|style|color))?|(min-|max-)?(block|inline)-size|contain-intrinsic-(block|inline)-size|(overflow|overscroll-behavior)-(block|inline)|(border|corner)-(start|end)-(start|end)-(radius|shape))$/;
const LOGICAL_MAP = new Map();
for (const p of PROPS.keys()) { const m = LOGICAL.exec(p); if (m) LOGICAL_MAP.set(p, m); }
for (const p of SHORTS.keys()) { const m = LOGICAL.exec(p); if (m) LOGICAL_MAP.set(p, m); }
const physical = (p, el, pe) => {
  const m = LOGICAL_MAP.get(p);
  if (!m) return p;
  const mode = $.style(el, 'writing-mode', pe), f = FLOW[mode] || FLOW['horizontal-tb'], rtl = $.style(el, 'direction', pe) === 'rtl', across = f === FLOW['horizontal-tb'];
  const side = (ax, e) => f[ax === 'block' ? (e === 'start' ? 0 : 1) : (e === 'start') !== rtl ? 2 : 3];
  if (m[1]) return (m[1] === 'inset' ? '' : m[1] + '-') + side(m[2], m[3]) + (m[4] || '');
  if (m[6]) return (m[5] || '') + ((m[6] === 'inline') === across ? 'width' : 'height');
  if (m[7]) return 'contain-intrinsic-' + ((m[7] === 'inline') === across ? 'width' : 'height');
  if (m[8]) return m[8] + '-' + ((m[9] === 'inline') === across ? 'x' : 'y');
  const a = side('block', m[11]), b = side('inline', m[12]), v = a === 'top' || a === 'bottom' ? a : b, h = v === a ? b : a;
  return `${m[10]}-${v}-${h}-${m[13]}`;
};
// Logical names that may set a physical longhand layout doesn't know.
const logicalNames = p => {
  let m = /^(scroll-margin|scroll-padding)-(top|right|bottom|left)$/.exec(p);
  if (m) return ['block-start', 'block-end', 'inline-start', 'inline-end'].map(e => `${m[1]}-${e}`);
  if (/^contain-intrinsic-(width|height)$/.test(p)) return ['contain-intrinsic-block-size', 'contain-intrinsic-inline-size'];
  if (/^overscroll-behavior-[xy]$/.test(p)) return ['overscroll-behavior-block', 'overscroll-behavior-inline'];
  m = /^corner-(top|bottom)-(left|right)-shape$/.exec(p);
  if (m) return ['start-start', 'start-end', 'end-start', 'end-end'].map(e => `corner-${e}-shape`);
  return [];
};
const LOGICAL_BACK = new Map();
for (const p of PROPS.keys()) { const l = logicalNames(p); if (l.length) LOGICAL_BACK.set(p, l); }
const staticWanted = new Map();
const wantedFor = p => {
  let s = staticWanted.get(p);
  if (s !== undefined) return s;
  const w = [p, 'all'];
  const ins = PROPS.get(p).in;
  if (ins) for (let i = 0; i < ins.length; i++) w.push(ins[i]);
  const al = aliases(p);
  for (let i = 0; i < al.length; i++) w.push(al[i]);
  if (ins) for (let i = 0; i < ins.length; i++) {
    const sal = aliases(ins[i]);
    for (let j = 0; j < sal.length; j++) w.push(sal[j]);
  }
  s = (w.length > 40 ? w.slice(0, 40) : w).join(' ');
  staticWanted.set(p, s);
  return s;
};
const compute = (c, p, text) => CSSV.computing(c, () => CSSP.parseLonghand(p, text));
const computeFor = (el, pe, p, text) => {
  const hit = CSSP.peekComputed(p, text);
  if (hit !== undefined) return hit;
  return compute(contextOf(el, pe), p, text);
};
// Which styles are asked: 0 as they show, 1 without what moves, 2 those before.
let castOf = 0;
const withCast = (c, f) => { castOf = c; try { return f(); } finally { castOf = 0; } };
// [before, after] of the kept longhands of a property that has changed since motion was last looked at.
// [longhand, computed value, ...] of a declaration of something kept, for an animation.
const keyframed = (el, name, text, pe = '') => {
  const out = [], r = CSSP.parse(CSSP.resolveName(name), text);
  if (r) for (const l of longsOf(name)) {
    if (!PROPS.has(l) || native(l) || !(l in r)) continue;
    const p = physical(l, el, pe), t = r[l], up = pe ? el : el.parentElement;
    let v = WIDEWORD.has(lc(t)) ? t === 'inherit' || t === 'unset' && PROPS.get(p).inherited ? (up ? get(up, p, '') : initial(el, p, pe)) : /^revert/.test(t) ? withCast(1, () => get(el, p, pe)) : initial(el, p, pe) : computeFor(el, pe, p, t);
    if (v !== null) out.push([p, finish(el, p, v, pe, true)]);
  }
  return out;
};
const underlying = (el, p, pe = '') => p.startsWith('--') || native(p) ? $.style(el, p, pe) : withCast(1, () => get(el, p, pe));
const longsOf = name => { const p = CSSP.resolveName(name), s = SHORTS.get(p); return s ? s.longs : [p]; };
const EMPTY_KEPT = [];
const KEPT_LONGS = new Map();
const keptLongsOf = name => {
  let hit = KEPT_LONGS.get(name);
  if (hit !== undefined) return hit;
  const all = longsOf(name);
  let out = null;
  for (let i = 0; i < all.length; i++) {
    const l = all[i];
    if (PROPS.has(l) && !native(l)) (out ??= []).push(l);
  }
  hit = out ?? EMPTY_KEPT;
  if (KEPT_LONGS.size >= 512) KEPT_LONGS.clear();
  KEPT_LONGS.set(name, hit);
  return hit;
};
const turned = (box, moved, list, out) => {
  let hasWork = false;
  for (let i = 0; i < moved.length; i++) {
    const name = moved[i];
    if (name === 'all' || name.startsWith('--') || keptLongsOf(name).length) { hasWork = true; break; }
  }
  if (!hasWork) return;
  const el = Array.isArray(box) ? box[0] : box;
  const pe = Array.isArray(box) ? (pseudoNames[box[1]] || '') : '';
  let wanted = null;
  if (list) {
    wanted = new Set();
    for (let i = 0; i < list.length; i++) {
      const ln = list[i];
      if (ln.startsWith('--')) wanted.add(ln);
      else {
        const kl = keptLongsOf(ln);
        for (let j = 0; j < kl.length; j++) wanted.add(kl[j]);
      }
    }
    if (!wanted.size) return;
  }
  const seen = new Set();
  for (let mi = 0; mi < moved.length; mi++) {
    const name = moved[mi];
    if (name.startsWith('--')) {
      if (seen.has(name) || (wanted && !wanted.has(name))) continue;
      const syn = $.registered(name);
      if (!syn || syn === '*') continue;
      seen.add(name);
      const read = m => {
        const hit = $.cascaded(el, name, true, pe, m);
        return hit ? hit[1] : '';
      };
      const was = read(2), now = read(1);
      if (was !== now && was && now) out.push(box, name, was, now);
      continue;
    }
    const items = name === 'all' ? (list || EMPTY_KEPT) : keptLongsOf(name);
    for (let ii = 0; ii < items.length; ii++) {
      const l = items[ii];
      if (!PROPS.has(l) || native(l)) continue;
      const p = physical(l, el, pe);
      if (seen.has(p) || native(p) || (wanted && !wanted.has(p) && !wanted.has(l))) continue;
      seen.add(p);
      const was = withCast(2, () => get(el, p, pe)), now = withCast(1, () => get(el, p, pe));
      if (was !== now) out.push(box, p, was, now);
    }
  }
};
// The computed value of a longhand that layout doesn't know.
const kept = (el, p, pe, plain) => {
  if (p === 'overlay' && (!pe || pe === 'backdrop')) return (K.overlayState.get(el) ?? (popShows(el) || isModal(el))) ? 'auto' : 'none';
  const d = PROPS.get(p), backs = LOGICAL_BACK.get(p);
  let logical = null, wantedStr;
  if (!backs) {
    wantedStr = wantedFor(p);
  } else {
    logical = backs.filter(l => physical(l, el, pe) === p);
    if (!logical.length) {
      logical = null;
      wantedStr = wantedFor(p);
    } else {
      const allNames = [p, ...logical], wanted = [];
      for (const l of allNames) { wanted.push(l); for (const s of PROPS.get(l).in || []) wanted.push(s); for (const a of aliases(l)) wanted.push(a); }
      for (const l of allNames) for (const s of PROPS.get(l).in || []) for (const a of aliases(s)) wanted.push(a);
      wanted.splice(1, 0, 'all');
      wantedStr = wanted.slice(0, 40).join(' ');
    }
  }
  let hit = $.cascaded(el, wantedStr, d.inherited, pe, castOf);
  let text = null, from = el;
  if (hit) {
    from = hit[2];
    const r = CSSP.parse(hit[0], p === 'clip' && $.quirks() ? DECLS.legacyUnits(p,hit[1]) : hit[1]);
    if (r) {
      if (p in r) text = r[p];
      if (logical) for (let i = 0; i < logical.length; i++) if (logical[i] in r) text = r[logical[i]];
    } else if (!pe && from === el && d.inherited && hit[0] === p) { const up = el.parentElement; if (up) return get(up, p, ''); }
    if (hit[0] === 'all' && WIDEWORD.has(hit[1].trim())) text = hit[1].trim();
  }
  if (p === 'text-combine-upright' && text && /\(/.test(text)) return 'none';
  if (hit && hit[0] === 'all' && /^revert/.test(text)) text = 'unset';
  if (text === 'unset' || text === 'revert' || text === 'revert-layer' || text === 'revert-rule') text = d.inherited ? 'inherit' : 'initial';
  if (text === 'inherit') {
    // A view transition's old and new pictures are in its image pair, which is in its group.
    const of = pe && /^view-transition-(old|new|image-pair)\(/.exec(pe);
    if (of) return get(el, p, `view-transition-${of[1] === 'image-pair' ? 'group' : 'image-pair'}${pe.slice(pe.indexOf('('))}`);
    const up = pe ? el : from.parentElement; return up ? get(up, p, '') : initial(el, p, pe);
  }
  if (text === null || text === 'initial') return initial(el, p, pe);
  if (plain && lc(text) === 'currentcolor') return 'currentcolor';
  const useExact = !pe && !plain && hit?.[0] === p && (p === 'perspective-origin' || hit[1].includes('.') && dimensional.test(hit[1]));
  if (useExact) text = hit[1];
  const exactOrigin = useExact && p === 'perspective-origin';
  const v = !plain && !exactOrigin
    ? computeFor(from, from === el ? pe : '', p, text)
    : (() => { const c = contextOf(from, from === el ? pe : ''); c.typed = plain; c.exactOrigin = exactOrigin; return compute(c, p, text); })();
  return v === null ? initial(el, p, pe) : v;
};
const WIDEWORD = CSSV.WIDE;
const back = new Map();
const aliases = p => { let l = back.get(p); if (!l) { l = Object.keys(CSSP.ALIAS).filter(a => CSSP.ALIAS[a] === p); back.set(p, l); } return l; };
const initial = (el, p, pe) => { const t = PROPS.get(p).initial, v = computeFor(el, pe, p, t); return v === null ? t : v; };
const WIDTHS = { thin: '1px', medium: '3px', thick: '5px', hairline: '1px' };
const STRETCH = { normal: '100%', 'ultra-condensed': '50%', 'extra-condensed': '62.5%', condensed: '75%', 'semi-condensed': '87.5%', 'semi-expanded': '112.5%', expanded: '125%', 'extra-expanded': '150%', 'ultra-expanded': '200%' };
const linearStops = t => {
  const l = [];
  for (const s of t.split(',')) { const w = s.trim().split(/\s+/), at = w.filter(x => x.endsWith('%')).map(parseFloat), v = w.find(x => !x.endsWith('%')); if (at.length) for (const a of at) l.push([v, a]); else l.push([v, null]); }
  if (l[0][1] === null) l[0][1] = 0;
  if (l[l.length - 1][1] === null) l[l.length - 1][1] = 100;
  let top = -Infinity;
  for (const x of l) if (x[1] !== null) top = x[1] = Math.max(top, x[1]);
  for (let i = 1; i < l.length; i++) if (l[i][1] === null) { let j = i; while (l[j][1] === null) j++; const a = l[i - 1][1], b = l[j][1]; for (let k = i; k < j; k++) l[k][1] = a + (b - a) * (k - i + 1) / (j - i + 1); }
  return l.map(x => `${x[0]} ${CSSV.numText(x[1])}%`).join(', ');
};
// Computed rect() and xywh() are insets, and a shape()'s words are places.
const insetsOf = v => {
  if (v.includes('calc(')) v = v.replace(/calc\((-?[\d.]+)% [+-] 0px\)/g, '$1%');
  if (v.startsWith('rect(') || v.startsWith('xywh(')) {
    v = v.replace(/^(rect|xywh)\((.*)\)(.*)$/, (m, f, args, rest) => {
      const l = CSSP.splitTop(args), r = l.indexOf('round'), round = r < 0 ? '' : ' ' + l.slice(r).join(' ');
      const sides = (r < 0 ? l : l.slice(0, r)).map(x => {
        if (x === 'auto') return null;
        const c = /^calc\((-?[\d.]+)% ([-+]) ([\d.]+)px\)$/.exec(x);
        return c ? [+c[1], c[2] === '-' ? -c[3] : +c[3]] : x.endsWith('%') ? [parseFloat(x), 0] : [0, parseFloat(x)];
      });
      const say = ([p, x], of) => (!x && (p || of) ? `${CSSV.numText(p)}%` : !of && !p ? `${CSSV.numText(x)}px` : `calc(${CSSV.numText(p)}% ${x < 0 ? '-' : '+'} ${CSSV.numText(Math.abs(x))}px)`);
      const rest100 = (...a) => a.reduce(([p, x], y) => [p - y[0], x - y[1]], [100, 0]);
      const own = s => say(s, false);
      let t;
      if (f === 'rect') t = [sides[0] ? own(sides[0]) : '0%', sides[1] ? say(rest100(sides[1]), true) : '0%', sides[2] ? say(rest100(sides[2]), true) : '0%', sides[3] ? own(sides[3]) : '0%'];
      else t = [own(sides[1]), say(rest100(sides[0], sides[2]), true), say(rest100(sides[1], sides[3]), true), own(sides[0])];
      if (t[3] === t[1]) { t.pop(); if (t[2] === t[0]) { t.pop(); if (t[1] === t[0]) t.pop(); } }
      return `inset(${t.join(' ')}${round})${rest}`;
    });
  } else if (v.startsWith('shape(')) {
    v = v.replace(/([hv]line to )(left|top|x-start|y-start|center|right|bottom|x-end|y-end)\b/g, (m, a, w) => a + (w === 'center' ? '50%' : /start|left|top/.test(w) ? '0%' : '100%'));
  }
  return v;
};
const imageSets = v => v.replace(/-webkit-image-set\(/g, 'image-set(').replace(/image-set\(((?:[^()"']|"[^"]*"|'[^']*'|\((?:[^()"']|"[^"]*"|\([^()]*\))*\))*)\)/g, (m, list) => `image-set(${CSSP.splitList(list).map(o => {
  const [img, ...w] = CSSP.splitTop(o.trim()), type = w.find(x => x.startsWith('type(')), at = w.find(x => x !== type);
  return [img, at === undefined ? '1dppx' : at[0] === '-' ? '0dppx' : at.replace(/^([\d.]+)x$/, '$1dppx'), ...(type ? [type] : [])].join(' ');
}).join(', ')})`);
// A computed SVG stroke length is absolute or a percentage, also when
// written as a plain number. A dash list is separated by commas.
const strokeLengths = (p, v) => {
  if (!v || v === 'none') return v;
  const items = CSSP.splitList(v).flatMap(x => CSSP.splitTop(x.trim())).map(x => {
    const calc = /^calc\(([-+]?[\d.]+(?:e[-+]?\d+)?)(?:px)?\)$/i.exec(x);
    if (calc) return CSSV.numText(p === 'stroke-dashoffset' ? +calc[1] : Math.max(0, +calc[1])) + 'px';
    return /^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?$/i.test(x) ? CSSV.numText(+x) + 'px' : x;
  });
  return items.join(p === 'stroke-dasharray' ? ', ' : ' ');
};
const finish = (el, p, v, pe, keyframe = false) => {
  // Retain command types until mixed shape/path interpolation has
  // paired its points. Only serialize the final computed path here.
  if (!keyframe && !castOf && (p === 'd' || p === 'offset-path' || p === 'clip-path' || p === 'shape-outside') && v.startsWith('path(')) {
    const path = CSSP.pathData(v, true);
    if (path) return CSSP.pathValue(path);
  }
  if (p === 'offset-rotate' && /^(auto|reverse)( |$)/.test(v)) {
    const angle = (parseFloat(v.split(' ')[1]) || 0) + (v.startsWith('reverse') ? 180 : 0);
    return 'auto ' + CSSV.numText(angle) + 'deg';
  }
  if (!keyframe && (p === 'column-rule-width' || p === 'row-rule-width')) {
    return v.replace(/\b(?:thin|medium|thick|hairline)\b|(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?px/g, part => {
      if (part in WIDTHS) return WIDTHS[part];
      const width = parseFloat(part);
      return (width > 0 ? Math.max(1, Math.floor(width)) : 0) + 'px';
    });
  }
  if (v in WIDTHS && p.endsWith('-width') && p !== 'scrollbar-width') return WIDTHS[v];
  if (p.startsWith('corner-') && p.endsWith('-shape')) { const k = { round: 1, scoop: -1, bevel: 0, notch: '-infinity', square: 'infinity', squircle: 2 }[v]; if (k !== undefined) return `superellipse(${k})`; }
  switch (p) {
    case 'stroke-width': case 'stroke-dashoffset': case 'stroke-dasharray': return strokeLengths(p, v);
    case 'transition-timing-function': case 'animation-timing-function': return v.includes('linear(') ? v.replace(/linear\(([^)]*)\)/g, (m, t) => `linear(${linearStops(t)})`) : v;
    case 'text-justify': return v === 'distribute' ? 'inter-character' : v;
    case 'text-emphasis-style': return v === 'filled' ? 'circle' : v === 'open' ? 'open circle' : v;
    case 'zoom': return v === 'normal' || parseFloat(v) === 0 ? '1' : v.endsWith('%') ? CSSV.numText(parseFloat(v) / 100) : v;
    case 'position-area': {
      const w = v.split(' ');
      if (w.length !== 2) return v;
      if (w.includes('span-all')) {
        const i = w[0] === 'span-all' ? 1 : 0, m = /^(span-)?(self-)?(start|end)$/.exec(w[i]);
        return m ? (m[1] || '') + (m[2] || '') + (i ? 'inline-' : 'block-') + m[3] : w[i] === 'center' ? v : w[i];
      }
      const [a, b] = w.map(x => x.replace(/(?:block|inline)-/, ''));
      return a === b ? a : `${a} ${b}`;
    }
    case 'clip': return v && v.startsWith('rect(') && v.endsWith(')') ? 'rect(' + v.slice(5, -1).split(/[,\s]+/).filter(Boolean).join(', ') + ')' : v;
    case 'clip-path': case 'shape-outside': case 'offset-path': case 'border-shape': return insetsOf(v);
    case 'background-image': case 'list-style-image': case 'border-image-source': case 'mask-image': case 'content': return v.includes('image-set(') ? imageSets(v) : v;
    case 'filter': case 'backdrop-filter': return v === 'none' || !v ? v : CSSP.splitTop(v).map(part => {
      if (!part.startsWith('drop-shadow(') || !part.endsWith(')')) return part;
      const inner = part.slice(12, -1).trim();
      const l = CSSP.splitTop(inner), n = l.filter(x => /^[-+.\d]|^calc\(/.test(x)), c = l.find(x => !n.includes(x));
      while (n.length < 3) n.push('0px');
      const col = c === undefined || c === 'currentcolor' ? $.style(el, 'color', pe) : c;
      return `drop-shadow(${col} ${n.join(' ')})`;
    }).join(' ');
    case 'box-shadow': case 'text-shadow': return v === 'none' || !v ? v : CSSP.splitList(v).map(t => {
      const l = CSSP.splitTop(t.trim()), inset = l.includes('inset'), n = l.filter(x => /^[-+.\d]/.test(x)), c = l.find(x => x !== 'inset' && !n.includes(x));
      while (n.length < (p === 'box-shadow' ? 4 : 3)) n.push('0px');
      return [c === undefined || c === 'currentcolor' ? $.style(el, 'color', pe) : c, ...n, ...(inset ? ['inset'] : [])].join(' ');
    }).join(', ');
    case 'fill-opacity': case 'stroke-opacity': case 'stop-opacity': case 'flood-opacity': case 'shape-image-threshold': return /^-/.test(v) ? '0' : +v > 1 ? '1' : v;
    case 'font-width': return STRETCH[v] || v;
    case 'font-feature-settings': case 'font-variation-settings': {
      if (v === 'normal') return v;
      const by = new Map();
      for (const x of CSSP.splitList(v)) by.set(x.trim().split(' ')[0], x.trim());
      return [...by.keys()].sort().map(k => by.get(k)).join(', ');
    }
    case 'font-style': return v === 'oblique 0deg' ? 'normal' : v;
    case 'font-size-adjust': {
      const m = /^(?:(\S+) )?from-font$/.exec(v);
      if (!m) return v;
      const u = { 'ex-height': 'ex', 'cap-height': 'cap', 'ch-width': 'ch', 'ic-width': 'ic', 'ic-height': 'ic' }[m[1] || 'ex-height'];
      const r = CSSV.numText(+($.unitPx(el, u, pe) / parseFloat($.style(el, 'font-size', pe))).toFixed(5));
      return m[1] && m[1] !== 'ex-height' ? `${m[1]} ${r}` : r;
    }
    case 'math-depth': {
      const a = /^add\((.*)\)$/.exec(v);
      if (v !== 'auto-add' && !a) return v;
      const up = el.parentElement, was = up ? +get(up, p, '') : 0;
      return str(was + (a ? +a[1] : up && get(up, 'math-style', '') === 'compact' ? 1 : 0));
    }
    case 'transform-origin': case 'perspective-origin': {
      const m = CSSP.splitTop(v);
      const perspective = p === 'perspective-origin';
      if (m.length < 2 || !perspective && !v.includes('%') || pe) return v;
      const zoom = $.zoom(el);
      const parent = $.parent(el);
      const svg = !perspective && $.ns(el) === 1 && parent && $.ns(parent) === 1 && $.name(parent) !== 'foreignObject';
      const box = svg ? viewportOf(el).map(x => x * zoom) : $.metrics(el);
      return m.map((x, i) => {
        if (i > 1 || !x.includes('%') && (!perspective || !x.endsWith('px'))) return x;
        const c = /^calc\((-?[\d.]+)% ([-+]) ([\d.]+)px\)$/.exec(x);
        const percent = x.includes('%') ? parseFloat(c ? c[1] : x) : 0;
        const px = c ? (c[2] === '-' ? -c[3] : +c[3]) : x.endsWith('px') ? parseFloat(x) : 0;
        if (!Number.isFinite(percent) || !Number.isFinite(px)) return x;
        const distance = c ? Math.fround(percent / 100) * box[i] : percent * box[i] / 100;
        const value = Math.fround(distance + px * zoom);
        // Blink stores the used perspective origin in layout units, but
        // transform origins retain floating-point coordinates.
        const used = perspective ? Math.trunc(value * 64) / 64 : value;
        return CSSV.numText(Math.fround(used / zoom)) + 'px';
      }).join(' ');
    }
  }
  return v;
};
// Names of the custom properties an element has.
// What a property's value is like where layout keeps less than all of it.
const WHOLE = { 'text-transform': / |full-/, 'text-overflow': /["']| /, 'min-width': /^fit-content\(/, 'max-width': /^fit-content\(/, 'min-height': /^fit-content\(/, 'max-height': /^fit-content\(/ };
const CLAMPED_NATIVE = new Set(['fill-opacity', 'stroke-opacity', 'stop-opacity', 'flood-opacity', 'stroke-miterlimit', 'r', 'rx', 'ry']);
const customs = el => { return [...new Set($.customs(el))].filter(n => $.style(el, n, '') !== ''); };
// Only Grid Lanes accepts intrinsic sizes in an auto-repeat. Match each
// complete track against <fixed-size> so an intrinsic minmax() bound
// paired with a length or percentage stays valid in ordinary Grid.
const intrinsicAutoRepeat = raw => raw.includes('(') && CSSV.tokenize(raw).some(t => {
  if (t.t !== 'f' || t.l !== 'repeat') return false;
  const count = t.a[0]?.l;
  if (count !== 'auto-fill' && count !== 'auto-fit') return false;
  const fixed = CSSV.production('fixed-size');
  return t.a.slice(2).some(track => track.t !== '[' && !CSSV.matchAll(fixed, [track]));
});
const get = (el, name, pe, plain) => {
  if (name.startsWith('--')) return $.style(el, name, pe);
  let p = CSSP.resolveName(name);
  if (!$.style(el, 'display', pe)) return name === 'content' && (pe === 'before' || pe === 'after') && $.style(el, 'display', '') ? 'none' : '';
  p = physical(p, el, pe);
  if (!pe && p.startsWith('contain-intrinsic-') && isPermissionTag($.name(el)) && $.ns(el) === 0) return 'none';
  const sh = SHORTS.get(p);
  // Serialize the shorthand from both computed lists below. The native
  // pair alone cannot describe independently cascaded axes.
  if (p === 'background-position-x' || p === 'background-position-y') {
    const own = $.cascaded(el, p + ' background-position background all', false, pe, castOf);
    if (own && (own[0] === p || lc(own[1]) === 'inherit')) return kept(el, p, pe);
    const i = p.endsWith('x') ? 0 : 1;
    return CSSP.splitList(position(el, pe)).map(v => CSSP.splitTop(v)[i]).join(', ');
  }
  if (p === 'white-space') {
    if (get(el, 'white-space-trim', pe) !== 'none' || get(el, 'white-space-collapse', pe) === 'preserve-spaces') return sh.text(l => get(el, l, pe), true);
    if (native(p)) return $.style(el, p, pe);
  }
  if (p === 'text-wrap-mode') {
    const ws = $.style(el, 'white-space', pe);
    return ws === 'nowrap' || ws === 'pre' || ws.endsWith(' nowrap') ? 'nowrap' : 'wrap';
  }
  if (p === 'white-space-collapse') {
    const r = CSSP.parse('white-space', $.style(el, 'white-space', pe));
    const base = r ? r[p] : initial(el, p, pe);
    if (base === 'collapse' && kept(el, p, pe) === 'preserve-spaces') return 'preserve-spaces';
    return base;
  }
  if (sh) {
    if (sh.longs.length > 100) return '';
    // A grid-template shorthand preserves explicit track definitions.
    // An axis with only implicit tracks uses the resolved track sizes.
    if (p === 'grid-template') return sh.text(l => {
      const value = get(el, l, pe, true);
      return value === 'none' && l !== 'grid-template-areas' ? get(el, l, pe) : value;
    }, true);
    if (p === 'outline' || /^border-(top|right|bottom|left|(block|inline)-(start|end))$/.test(p)) return ['width', 'style', 'color'].map(x => get(el, `${p}-${x}`, pe)).join(' ');
    if (p === 'border' || p === 'border-block' || p === 'border-inline') { const l = (p === 'border' ? ['top', 'right', 'bottom', 'left'] : ['start', 'end']).map(x => get(el, p === 'border' ? `border-${x}` : `${p}-${x}`, pe)); return l.every(x => x === l[0]) ? l[0] : ''; }
    const v = {};
    if (p === 'text-decoration' && get(el, 'text-decoration-color', pe, true) === 'currentcolor') v['text-decoration-color'] = 'currentcolor';
    if (p === 'text-emphasis') return `${get(el, 'text-emphasis-style', pe)} ${get(el, 'text-emphasis-color', pe)}`;
    return sh.text(l => (l in v ? v[l] : (v[l] = get(el, l, pe))), true);
  }
  if (!PROPS.has(p)) return '';
  if ((pe === 'first-line' && !OF_FIRST_LINE.test(p)) || (pe === 'first-letter' && !OF_FIRST_LETTER.test(p))) {
    // With no applicable border style, even the initial medium width computes to zero.
    if (/^border-(top|right|bottom|left|(?:block|inline)-(?:start|end))-width$/.test(p)) return '0px';
    return PROPS.get(p).inherited ? get(el, p, '') : initial(el, p, pe);
  }
  if (pe === 'marker' && !OF_MARKER.test(p)) return p === 'display' ? 'inline' : PROPS.get(p).inherited ? get(el, p, '') : initial(el, p, pe);
  if (p in WHOLE && !plain) { const v = (p.endsWith('-width') || p.endsWith('-height')) && $.style(el, p, pe) !== 'fit-content' ? '' : kept(el, p, pe); if (WHOLE[p].test(v)) return v; }
  if (p === 'caret-color' && !plain) {
    const v = kept(el, p, pe);
    if (castOf) return v;
    const cur = $.style(el, 'color', pe);
    const rawParts = CSSP.splitTop(v);
    const parts = rawParts.map(x => x === 'auto' ? cur : finish(el, p, x, pe));
    if (parts.length === 2 && rawParts[1] === 'auto') parts.pop();
    return parts.join(' ');
  }
  if (p === 'outline-color' && !plain) {
    const cas = $.cascaded(el, p, false, pe);
    if (cas) {
      const raw = cas[1].trim();
      if (raw === 'auto') return $.style(el, 'outline-style', pe) === 'auto' ? 'auto' : $.style(el, 'color', pe);
    }
  }
  if (p === 'grid-template-rows' || p === 'grid-template-columns' || p === 'grid-template-areas') {
    const hit = $.cascaded(el, `grid-lanes ${p}`, false, pe);
    if (hit && hit[0] === 'grid-lanes') {
      const r = CSSP.parse('grid-lanes', hit[1]);
      if (r && r[p] !== undefined) return computeFor(el, pe, p, r[p]) || r[p];
    }
    if (p !== 'grid-template-areas') {
      const disp = get(el, 'display', pe);
      if (disp !== 'grid-lanes' && disp !== 'inline-grid-lanes' && disp !== 'inline grid-lanes') {
        const raw = $.style(el, p, pe);
        if (intrinsicAutoRepeat(raw)) return 'none';
      }
    }
  }
  // Resolve positions and lengths, then omit default reference boxes.
  if (p === 'border-shape' || p === 'overflow-clip-margin') {
    const value = CSSP.parse(p, $.style(el, p, pe))?.[p];
    return finish(el, p, value ? computeFor(el, pe, p, value) : initial(el, p, pe), pe);
  }
  if ((p === 'contain-intrinsic-width' || p === 'contain-intrinsic-height') && $.style(el, 'content-visibility', pe) === 'auto') {
    const value = finish(el, p, kept(el, p, pe, plain), pe);
    return value.startsWith('auto ') ? value : 'auto ' + value;
  }
  if (!native(p)) return finish(el, p, kept(el, p, pe, plain), pe);
  if (p === 'letter-spacing' && $.style(el, p, pe) === '0px') return 'normal';
  if (p === 'text-align' && $.style(el, p, pe) === 'match-parent') { const up = el.parentElement, a = up ? get(up, p, '') : 'start', rtl = up && $.style(up, 'direction') === 'rtl'; return a === 'start' ? (rtl ? 'right' : 'left') : a === 'end' ? (rtl ? 'left' : 'right') : a; }
  if (CLAMPED_NATIVE.has(p) && native(p)) { const v = $.style(el, p, pe); return v[0] === '-' ? '0' + (/[a-z%]+$/.exec(v) || [''])[0] : p.endsWith('opacity') && +v > 1 ? '1' : v; }
  if (p === 'outline-width' && !plain) { const w = parseFloat($.style(el, p, pe)); return (w >= 1 ? Math.floor(w) : w > 0 ? 1 : 0) + 'px'; }
  if (p === 'display' && pe === 'first-line') return 'inline';
  if (p === 'display' && pe === 'first-letter') return $.style(el, 'float', pe) === 'none' ? 'inline' : 'block';
  if (p === 'display' && !plain) {
    if (!pe && $.ns(el) === 2) { const v = $.style(el, p); if (v === 'math' || v === 'block math') return v; }
    const blockified = /^(absolute|fixed)$/.test($.style(el, 'position', pe)) || $.style(el, 'float', pe) !== 'none';
    const inl = !pe && $.attr(el, 'style') ? DECLS.get(inlineBlock(el)[0](), 'display') : '';
    const d = inl && (inl.includes(' ') || inl === 'math' || inl === 'run-in' || inl === 'grid-lanes' || inl === 'inline-grid-lanes' || inl === 'ruby-base') ? inl : kept(el, p, pe);
    if (d === 'math' || d === 'inline math' || d === 'math inline') {
      if (pe || $.ns(el) !== 2) return blockified ? 'block' : 'inline';
      return blockified ? 'block math' : 'math';
    }
    if (d === 'block math' || d === 'math block') {
      return pe || $.ns(el) !== 2 ? 'block' : 'block math';
    }
    if (!pe) {
      if (d === 'ruby-base' && blockified) return 'block';
      // The cascade can change the outer display inside a ruby.
      if (d === 'block ruby' || d === 'flow-root list-item') return $.style(el, p, pe);
      if (d && (d.includes(' ') || d === 'run-in' || d === 'grid-lanes' || d === 'inline-grid-lanes')) {
        if (blockified) {
          if (d === 'inline-grid-lanes' || d === 'inline grid-lanes') return 'grid-lanes';
          if (d === 'inline flow-root') return 'flow-root';
          if (d === 'inline list-item') return 'list-item';
          if (d === 'inline flow-root list-item') return 'flow-root list-item';
          if (d.startsWith('inline ')) return d.slice(7);
        }
        return d;
      }
    }
  }
  if (p === 'object-fit' && !plain && !pe) {
    const inl = $.attr(el, 'style') ? DECLS.get(inlineBlock(el)[0](), 'object-fit') : '';
    if (inl && inl.includes(' ')) return inl;
  }
  if (p === 'outline-offset') {
    const inl = !pe && $.attr(el, 'style') ? DECLS.get(inlineBlock(el)[0](), 'outline-offset') : '';
    if (inl === 'inset') return 'inset';
    const kv = kept(el, p, pe);
    if (kv === 'inset') return 'inset';
    const n = parseFloat($.style(el, p, pe)); return (n ? Math.sign(n) * Math.max(1, Math.floor(Math.abs(n))) : 0) + 'px';
  }
  if ((p === 'color' || p.endsWith('-color')) && !plain && !pe && $.attr(el, 'style')) {
    const e = inlineBlock(el)[0]().get(p);
    const colSrc = e && (e.exact || e.v);
    if (colSrc && /\bfrom\s|color-mix\(/i.test(colSrc)) {
      const v = computeFor(el, pe, p, colSrc);
      if (v !== null) return finish(el, p, v, pe);
    }
  }
  // Typed OM keeps a relative color's currentcolor origin until used
  // value time. Resolve the scheme and layout-dependent channels now.
  if (plain && p.endsWith('-color')) {
    const source = $.cascaded(el, p, false, pe)?.[1];
    if (source && /\bfrom\s/i.test(source) && /\bcurrentcolor\b/i.test(source)) {
      const c = contextOf(el, pe);
      c.typed = true;
      c.color = () => ({text:'currentcolor'});
      const v = compute(c, p, source);
      if (v !== null) return v;
    }
  }
  if (p === 'word-spacing' && $.computed(el, p, pe) === 'normal') return '0px';
  const raw = (plain && !p.endsWith('-color') && p !== 'border-spacing' && $.computed(el, p, pe)) || (plain && p !== 'color' && p.endsWith('color') && $.computed(el, p, pe) === 'currentcolor' ? 'currentcolor' : $.style(el, p, pe));
  // On a time-based timeline an automatic duration resolves to zero.
  if (!plain && p === 'animation-duration' && raw.includes('auto') && get(el, 'animation-timeline', pe) === 'auto') return raw.replace(/\bauto\b/g, '0s');
  if (plain && p === 'transform' && raw !== 'none') return compute(contextOf(el, pe), p, raw) || raw;
  if (raw.startsWith('calc-size(')) {
    if (!pe && isPermissionTag($.name(el)) && $.ns(el) === 0) return raw;
    return compute(contextOf(el, pe), p, raw) || raw;
  }
  if (p === 'display' && raw.endsWith('-box') && raw.startsWith('-webkit') && /^(vertical|block-axis)$/.test($.style(el, '-webkit-box-orient', pe)) && /^(collapse|discard|-webkit-legacy)$/.test(get(el, 'continue', pe))) return raw === '-webkit-box' ? 'flow-root' : 'inline-block';
  if (plain && raw === 'currentcolor') return raw;
  if (!(TEXTUAL.has(p) || (raw.includes('%') && MATHY.test(raw)) || ((p === 'grid-template-columns' || p === 'grid-template-rows') && /\(|\d(?!px)[a-z]/.test(raw)) || (p.endsWith('color') && raw.includes('(') && !/^rgba?\([\d., ]*\)$/.test(raw)) || (plain && p.startsWith('grid-'))) || raw === '') return raw;
  const v = computeFor(el, pe, p, raw);
  return finish(el, p, v === null ? (p.startsWith('transition-') || p.startsWith('animation-') || p === 'background-image' || p === 'mask-image' ? PROPS.get(p).initial : raw) : v, pe);
};
// Fast computed read for native animation/transition timing properties on connected elements.
const motionProp = (el, p, rawVal) => {
  const raw = rawVal !== undefined ? rawVal : $.style(el, p, '');
  if (!raw) return '';
  const v = computeFor(el, '', p, raw);
  return v === null ? PROPS.get(p).initial : v;
};
// What ::first-letter and ::first-line take.
const OF_FIRST_LINE = /^(--|font|color$|background|text-(decoration|transform|shadow|emphasis|justify|underline)|letter-spacing|word-spacing|line-height|vertical-align|opacity|animation|display$)/;
const OF_FIRST_LETTER = /^(--|font|color$|background|margin|padding|border|text-(decoration|transform|shadow|emphasis|box)|letter-spacing|word-spacing|line-height|float|vertical-align|alignment-baseline|baseline-|dominant-baseline|box-shadow|box-decoration|opacity|initial-letter|ruby-position|unicode-bidi|direction|display|width|height|quotes|content)/;
const OF_MARKER = /^(--|font|line-height$|white-space|text-wrap|color$|text-combine-upright$|unicode-bidi$|direction$|content$|quotes$|animation|transition|hyphens$|letter-spacing$|line-break$|overflow-wrap$|tab-size$|text-transform$|word-break$|word-spacing$|text-decoration-skip-ink$|text-emphasis|text-shadow$|cursor$)/;
const position = (el, pe, raw = $.style(el, 'background-position', pe)) => {
  const c = contextOf(el, pe);
  return CSSP.splitList(raw).map(t => {
    const r = CSSV.computing(c, () => CSSV.matchAll(CSSV.production('bg-position'), CSSV.tokenize(t)));
    return r ? CSSV.join(r) : t;
  }).join(', ');
};
let list = null;
const longhands = () => list || (list = [...PROPS.keys()].filter(p => p !== 'border-shape').sort((a, b) => (a[0] === '-') - (b[0] === '-') || (a < b ? -1 : 1)));
const locked = p => { fail('NoModificationAllowedError', `Failed to execute 'setProperty' on 'CSSStyleDeclaration': These styles are computed, and therefore ${p ? `the '${p}' property is` : 'they are'} read-only.`); };
const style = (el, pe) => makeStyle({
  name: DECLS.propName,
  names: () => ($.connected(el) ? longhands().concat(customs(el)) : []),
  get: p => { if (!p.startsWith('--') && !CSSP.isProperty(p)) return ''; K.motionCheck(); return get(el, p, pe); },
  priority: () => '', text: () => '', set: p => locked(p), setText: () => locked(''),
});
// Normalize the lengths, color position and omitted components through
// the same path used by getComputedStyle before interpolating a shadow.
const shadow = (el, pe, p, text) => {
  if (!text || text === 'none') return 'none';
  const value = computeFor(el, pe, p, text);
  return value ? finish(el, p, value, pe, true) : text;
};
return { style, get, customs, contextOf, compute, computeFor, position, shadow, motionProp, longhands, physical, turned, keyframed, underlying, native, insetsOf };
})();

// Inspect the same declarations and resolved values used by the CSSOM.
K.inspectStyle = (el, inline) => {
  if (typeof inline === 'string') return K.matchedStyles(el, inline);
  if (inline) {
    const raw = $.attr(el, 'style') || '';
    if (K.inspectDeclBlock) {
      const parsed = K.inspectDeclBlock(raw, 0, raw.length);
      return JSON.stringify({inlineStyle:{cssText:raw, ...parsed}});
    }
    const data = blockData(...inlineBlock(el));
    const cssProperties = data.names().map(name => {
      const value = data.get(name);
      return data.priority(name) === 'important' ? {name, value:value+' !important', important:true} : {name, value};
    });
    return JSON.stringify({inlineStyle:{cssText:raw, cssProperties, shorthandEntries:[]}});
  }
  K.motionCheck();
  const names = [...COMPUTED.longhands(), ...COMPUTED.customs(el)];
  return JSON.stringify({computedStyle:names.map(name => ({name, value:COMPUTED.get(el, name, '')}))});
};
