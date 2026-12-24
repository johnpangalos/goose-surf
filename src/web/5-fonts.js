// -------------------------------------------------------------- fonts
// Fonts of the page's own: what @font-face rules and FontFace objects declare.
const FACE = $.symbol('font face');
const unquote = s => { s = s.trim(); return /^(["']).*\1$/s.test(s) ? s.slice(1, -1) : s; };
// Splits at commas outside quotes and parentheses.
const commas = s => { const out = []; let d = 0, q = '', at = 0; for (let i = 0; i < s.length; i++) { const c = s[i]; if (q) { if (c === q) q = ''; } else if (c === '"' || c === "'") q = c; else if (c === '(') d++; else if (c === ')') d--; else if (c === ',' && !d) { out.push(s.slice(at, i)); at = i + 1; } } out.push(s.slice(at)); return out.map(x => x.trim()); };
const FONT_DESCRIPTORS = { style: ['style', 'normal'], weight: ['weight', 'normal'], stretch: ['stretch', 'normal'], unicodeRange: ['unicode-range', 'U+0-10FFFF'], variant: ['variant', 'normal'], featureSettings: ['feature-settings', 'normal'], variationSettings: ['variation-settings', 'normal'], display: ['display', 'auto'], ascentOverride: ['ascent-override', 'normal'], descentOverride: ['descent-override', 'normal'], lineGapOverride: ['line-gap-override', 'normal'], sizeAdjust: ['size-adjust', '100%'] };
// What the font shorthand says, or null: style, weight, size (an array of a
// number and its unit), line height and families.
const FONT_SIZES = { 'xx-small': 9, 'x-small': 10, small: 13, medium: 16, large: 18, 'x-large': 24, 'xx-large': 32, 'xxx-large': 48 };
const GENERIC_FAMILIES = new Set(['serif', 'sans-serif', 'cursive', 'fantasy', 'monospace', 'system-ui', 'math', 'ui-serif', 'ui-sans-serif', 'ui-monospace', 'ui-rounded']);
const isGenericFamily = n => { const l = lc(n); return GENERIC_FAMILIES.has(l) || /^generic\(\s*[a-z_][\w-]*\s*\)$/.test(l); };
const CANVAS_GENERIC_FAMILIES = new Set(['serif', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'system-ui', 'ui-serif', 'ui-sans-serif', 'ui-monospace', 'ui-rounded', 'math', 'fangsong', 'emoji']);
const parseFont = text => {
  const f = { style: 'normal', caps: 'normal', weight: 400, stretch: 'normal', size: null, line: 'normal', families: [], quoted: [] };
  let t = text.trim(), m;
  for (;;) {
    m = /^(normal|italic|oblique(?:\s+[-+]?[\d.]+deg)?|small-caps|bold|bolder|lighter|(?:ultra-|extra-|semi-)?(?:condensed|expanded)|\d+(?:\.\d+)?(?=\s))\s+/i.exec(t);
    if (!m) break;
    const w = lc(m[1]);
    if (/^\d/.test(w)) { if (+w < 1 || +w > 1000) return null; f.weight = +w; } else if (w === 'bold' || w === 'bolder') f.weight = 700; else if (w === 'lighter') f.weight = 100; else if (w === 'small-caps') f.caps = w; else if (/^(italic|oblique)/.test(w)) f.style = w; else if (w !== 'normal') f.stretch = w;
    t = t.slice(m[0].length);
  }
  m = /^(?:((?:x?x-)?small|medium|(?:x?x?x-)?large|smaller|larger)|(\+?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)(px|pt|pc|in|cm|mm|q|r?em|r?ex|r?ch|r?ic|r?cap|r?lh|v[whib]|vmin|vmax|[sld]v[whib]|%))(?:\s*\/\s*([^\s,]+))?\s+([^]+)$/i.exec(t);
  if (!m) return null;
  f.size = m[1] ? (FONT_SIZES[lc(m[1])] ? [FONT_SIZES[lc(m[1])], 'px'] : [lc(m[1]) === 'larger' ? 1.2 : 1 / 1.2, 'em']) : [+m[2], lc(m[3])];
  if (m[4]) f.line = m[4];
  const parts = typeof CSSV !== 'undefined' ? CSSV.splitComma(CSSV.tokenize(m[5])) : commas(m[5]).map(s => [{ t: 'raw', v: s }]);
  if (!parts.length) return null;
  for (const p of parts) {
    if (!p.length) return null;
    if (p.length === 1 && p[0].t === 's') { f.families.push(p[0].v); f.quoted.push(true); }
    else if (p.length === 1 && p[0].t === 'f' && p[0].l === 'generic' && p[0].a.length === 1 && p[0].a[0].t === 'i') { f.families.push('generic(' + p[0].a[0].v + ')'); f.quoted.push(false); }
    else if (p.every(x => x.t === 'i')) {
      const joined = p.map(x => x.v).join(' '), low = lc(joined);
      if (p.length === 1 && /^(inherit|initial|unset|default|revert|revert-layer)$/.test(low)) return null;
      f.families.push(p.length === 1 && CANVAS_GENERIC_FAMILIES.has(low) ? low : joined);
      f.quoted.push(false);
    } else return null;
  }
  return f;
};
const fontWeights = w => { const n = w.trim().split(/\s+/).map(x => (x === 'normal' ? 400 : x === 'bold' ? 700 : parseFloat(x))); return Number.isFinite(n[0]) ? ordered(n[0], Number.isFinite(n[1]) ? n[1] : n[0]) : [400, 400]; };
// A descriptor's value as it is told back, or null when it says nothing.
const fontDescriptor = (k, v) => {
  if (k === 'variant') return v;
  if (k === 'unicodeRange') {
    const out = [];
    for (const r of v.split(',')) {
      const m = /^\s*u\+(?:([0-9a-f]{1,6})(?:-([0-9a-f]{1,6}))?|([0-9a-f]{0,5}\?{1,6}))\s*$/i.exec(r);
      if (!m || (m[3] && m[3].length > 6)) return null;
      const a = parseInt(m[3] ? m[3].replace(/\?/g, '0') : m[1], 16), b = m[3] ? parseInt(m[3].replace(/\?/g, 'f'), 16) : m[2] ? parseInt(m[2], 16) : a;
      if (a > b || b > 0x10ffff) return null;
      out.push('U+' + a.toString(16).toUpperCase() + (a === b ? '' : '-' + b.toString(16).toUpperCase()));
    }
    return out.join(', ');
  }
  const x = K.fontDescriptor(FONT_DESCRIPTORS[k][0], v);
  return x !== null && k === 'featureSettings' ? x.replace(/ on\b/g, '').replace(/ off\b/g, ' 0') : x;
};
// A face that is in use goes by other words from now on.
const fontRenewed = face => {
  const f = face[FACE], was = f.id;
  if (was === null || !f.sets.size) return;
  if (f.status === 'loaded') f.id = $.useFont(was, ...fontFace(f));
  else if (waitingFonts.delete(was)) { f.id = null; awaitFont(face); }
  else return;
  $.dropFont(was);
  $.touch();
};
const FONT_SET_OK = $.symbol('font set ok');
class FontFaceFeatures { constructor() { illegal(); } }
tag(FontFaceFeatures, 'FontFaceFeatures');
class FontFaceVariationAxis {
  constructor() { illegal(); }
  get name() { if (!this || !this[FACE]) throw new TypeError('Illegal invocation'); return this[FACE].name; }
  get axisTag() { if (!this || !this[FACE]) throw new TypeError('Illegal invocation'); return this[FACE].axisTag; }
  get minimumValue() { if (!this || !this[FACE]) throw new TypeError('Illegal invocation'); return this[FACE].minimumValue; }
  get maximumValue() { if (!this || !this[FACE]) throw new TypeError('Illegal invocation'); return this[FACE].maximumValue; }
  get defaultValue() { if (!this || !this[FACE]) throw new TypeError('Illegal invocation'); return this[FACE].defaultValue; }
}
tag(FontFaceVariationAxis, 'FontFaceVariationAxis');
class FontFaceVariations {
  constructor() { illegal(); }
  get size() { if (!this || !this[FACE]) throw new TypeError('Illegal invocation'); return this[FACE].size; }
  has(v) { if (!this || !this[FACE]) throw new TypeError('Illegal invocation'); return this[FACE].has(v); }
  forEach(cb, s = undefined) { if (!this || !this[FACE]) throw new TypeError('Illegal invocation'); this[FACE].forEach((v, k) => cb.call(s, v, k, this)); }
  keys() { if (!this || !this[FACE]) throw new TypeError('Illegal invocation'); return this[FACE].values(); }
  values() { if (!this || !this[FACE]) throw new TypeError('Illegal invocation'); return this[FACE].values(); }
  entries() { if (!this || !this[FACE]) throw new TypeError('Illegal invocation'); return this[FACE].entries(); }
}
Object.defineProperty(FontFaceVariations.prototype, Symbol.iterator, { value: FontFaceVariations.prototype.values, writable: true, enumerable: false, configurable: true });
tag(FontFaceVariations, 'FontFaceVariations');
class FontFacePalette {
  constructor() { illegal(); }
  get length() { if (!this || !this[FACE]) throw new TypeError('Illegal invocation'); return this[FACE].colors.length; }
  get usableWithLightBackground() { if (!this || !this[FACE]) throw new TypeError('Illegal invocation'); return this[FACE].light; }
  get usableWithDarkBackground() { if (!this || !this[FACE]) throw new TypeError('Illegal invocation'); return this[FACE].dark; }
}
for (const m of ['values', 'keys', 'entries', 'forEach', Symbol.iterator]) Object.defineProperty(FontFacePalette.prototype, m, { value: Array.prototype[m], writable: true, enumerable: typeof m === 'string', configurable: true });
tag(FontFacePalette, 'FontFacePalette');
class FontFacePalettes {
  constructor() { illegal(); }
  get length() { if (!this || !this[FACE]) throw new TypeError('Illegal invocation'); return this[FACE].length; }
}
for (const m of ['values', 'keys', 'entries', 'forEach', Symbol.iterator]) Object.defineProperty(FontFacePalettes.prototype, m, { value: Array.prototype[m], writable: true, enumerable: typeof m === 'string', configurable: true });
tag(FontFacePalettes, 'FontFacePalettes');
class FontFace {
  constructor(family, source, descriptors = {}) {
    need(2, arguments, "construct 'FontFace'");
    const feats = Object.create(FontFaceFeatures.prototype);
    const vars = Object.create(FontFaceVariations.prototype); hide(vars, FACE, new Set());
    const pals = Object.create(FontFacePalettes.prototype); hide(pals, FACE, []);
    const f = hide(this, FACE, { family: unquote(str(family)), status: 'unloaded', data: null, sources: [], id: null, sets: new Set(), rule: false, features: feats, variations: vars, palettes: pals });
    let bad = false;
    for (const k in FONT_DESCRIPTORS) {
      f[k] = FONT_DESCRIPTORS[k][1];
      const said = k === 'stretch' && descriptors?.width !== undefined ? descriptors.width : descriptors?.[k];
      if (said === undefined) continue;
      const v = fontDescriptor(k, str(said));
      if (v === null) bad = true; else f[k] = v;
    }
    f.loaded = new Promise((yes, no) => { f.yes = yes; f.no = no; });
    f.loaded.catch(() => {});
    if (bad) { fontFailed(this, makeError('SyntaxError', 'The descriptors provided could not be parsed.')); return; }
    if (typeof source !== 'string' && source !== null && typeof source === 'object' && fontBytes(source) !== null) { f.data = fontBytes(source); takeFont(this); }
    else f.sources = fontSources(str(source), K.baseURL());
    if (typeof source === 'string' && !f.sources.length) fontFailed(this, makeError('SyntaxError', 'The source provided could not be parsed as a value list.'));
  }
  get family() { if (!this || !this[FACE]) throw new TypeError('Illegal invocation'); return this[FACE].family; }
  set family(v) { if (!this || !this[FACE]) throw new TypeError('Illegal invocation'); this[FACE].family = unquote(str(v)); fontRenewed(this); }
  get width() { if (!this || !this[FACE]) throw new TypeError('Illegal invocation'); return this[FACE].stretch; }
  set width(v) { if (!this || !this[FACE]) throw new TypeError('Illegal invocation'); this.stretch = v; }
  get status() { if (!this || !this[FACE]) throw new TypeError('Illegal invocation'); return this[FACE].status; }
  get loaded() { if (!this || !this[FACE]) return Promise.reject(new TypeError('Illegal invocation')); return this[FACE].loaded; }
  get features() { if (!this || !this[FACE]) throw new TypeError('Illegal invocation'); return this[FACE].features; }
  get variations() { if (!this || !this[FACE]) throw new TypeError('Illegal invocation'); return this[FACE].variations; }
  get palettes() { if (!this || !this[FACE]) throw new TypeError('Illegal invocation'); return this[FACE].palettes; }
  load() {
    if (!this || !this[FACE]) return Promise.reject(new TypeError('Illegal invocation'));
    return loadFace(this, false);
  }
}
const loadFace = (face, canvas) => {
  const f = face[FACE];
  if (f.status !== 'unloaded') return f.loaded;
  f.status = 'loading';
  for (const s of f.sets) fontsChanged(s);
  const list = [...f.sources];
  const checkFontCors = (s, r) => {
    if (!s.crossOrigin) return true;
    let uo = '';
    try { uo = new URL(s.url).origin; } catch { return false; }
    if (uo === location.origin || s.url.startsWith('data:')) return true;
    const hdrs = r.headers || [];
    const getH = k => { for (const [a, b] of hdrs) if (lc(a) === k) return String(b).trim(); return ''; };
    const acao = getH('access-control-allow-origin');
    if (s.crossOrigin === 'use-credentials') {
      return acao === location.origin && getH('access-control-allow-credentials') === 'true';
    }
    return acao === '*' || acao === location.origin;
  };
  const next = () => {
    const s = list.shift();
    if (!s) { fontFailed(face, makeError('NetworkError', 'A network error occurred.')); return; }
    if (s.local) { next(); return; } // none of the system's fonts go by a name
    const request = {
      kind: 'font', url: s.url, policy: s.policy, mode: 'cors',
      credentials: s.crossOrigin === 'use-credentials' ? 'include' : undefined,
      integrity: s.integrity || undefined, method: 'GET', headers: [], body: null
    };
    const finish = r => {
      if (r.error || r.status >= 400 || !checkFontCors(s, r)) { next(); return; }
      f.data = r.body || '';
      // Data that is no font is a source that failed, like one that didn't arrive.
      if (!takeFont(face, true)) next();
    };
    if (canvas && /^https?:/.test(s.url)) {
      const r = K.ask('cachedFont', request);
      if (!r.error) { K.timeResource('font',s.url,finish)(r); return; }
    }
    loadURL(request, finish);
  };
  next();
  return f.loaded;
};
for (const k in FONT_DESCRIPTORS) Object.defineProperty(FontFace.prototype, k, { get() { return this[FACE][k]; }, set(v) {
  if (!this || !this[FACE]) throw new TypeError('Illegal invocation');
  const x = fontDescriptor(k, str(v));
  if (x === null) fail('SyntaxError', `Failed to set '${k}' on 'FontFace': Failed to set '${v}' as a property value.`);
  this[FACE][k] = x;
  fontRenewed(this);
}, configurable: true, enumerable: true });
tag(FontFace, 'FontFace');
const makeError = (name, message) => { try { fail(name, message); } catch (e) { return e; } };
const fontBytes = v => (isWebBlob(v) ? null : bytesOf(v));
const fontSources = (src, base) => {
  const out = [];
  for (const part of CSSV.splitComma(CSSV.tokenize(src))) {
    if (!part.length) continue;
    const t = part[0];
    if (t.t === 'f' && t.l === 'local') { out.push({ local: true }); continue; }
    const parsed = CSSV.parseUrlFn(t);
    if (!parsed) continue;
    let fmtOk = true;
    for (let i = 1; i < part.length; i++) {
      if (part[i].t === 'f' && part[i].l === 'format' && part[i].a.length === 1) {
        const fv = part[i].a[0].t === 's' ? part[i].a[0].v : part[i].a[0].t === 'i' ? part[i].a[0].l : '';
        if (fv && !/^(truetype|opentype|woff2?)$/i.test(fv.replace(/-variations$/, ''))) fmtOk = false;
      }
    }
    if (!fmtOk) continue;
    try {
      out.push({
        url: new URL(parsed.url, base).href,
        policy: parsed.referrerPolicy || undefined,
        crossOrigin: parsed.crossOrigin || undefined,
        integrity: parsed.integrity || undefined,
      });
    } catch {}
  }
  return out;
};
// The characters a font is for, as pairs of numbers; none for all.
const charRanges = s => {
  const out = [];
  for (const r of s.split(',')) {
    const m = /^\s*u\+([0-9a-f]{0,6})(\?{0,6})(?:-([0-9a-f]{1,6}))?\s*$/i.exec(r);
    if (!m || !(m[1] + m[2])) return [];
    out.push(parseInt(m[1] + m[2].replace(/\?/g, '0'), 16), m[3] ? parseInt(m[3], 16) : parseInt(m[1] + m[2].replace(/\?/g, 'f'), 16));
  }
  return out.length === 2 && out[0] === 0 && out[1] >= 0x10ffff ? [] : out;
};
// A WOFF2 file with its tables' one stream let out, which the host does.
const letOut = s => {
  if ($.nativeWoff2 || !s.startsWith('wOF2') || s.length < 48) return s;
  const b = i => s.charCodeAt(i), n = b(12) * 256 + b(13), num = () => { let v = 0; for (let i = 0; i < 5; i++) { const c = b(at++); v = v * 128 + (c & 127); if (c < 128) break; } return v; };
  let at = 48;
  for (let i = 0; i < n; i++) {
    const f = b(at++), tag = f & 63, kind = f >> 6;
    if (tag === 63) at += 4;
    num();
    if (tag === 10 || tag === 11 ? kind !== 3 : kind !== 0) num();
  }
  const size = ((b(20) * 256 + b(21)) * 256 + b(22)) * 256 + b(23);
  const r = K.ask('decompress', { format: 'brotli', bytes: s.slice(at, at + size), last: true });
  return r && r.bytes ? s.slice(0, at) + r.bytes : '';
};
// Match the three font styles separately, even when two of them lean.
const fontSlant = style => {
  const value = lc(style.trim());
  return /^oblique/.test(value) ? 2 : value === 'italic' ? 1 : 0;
};
// The rest of what a face says of itself, for $.addFont.
const FONT_WIDTHS = { normal: 100, 'ultra-condensed': 50, 'extra-condensed': 62.5, condensed: 75, 'semi-condensed': 87.5, 'semi-expanded': 112.5, expanded: 125, 'extra-expanded': 150, 'ultra-expanded': 200 };
const fontPercent = v => (/^[-+]?[\d.]+(?:e[-+]?\d+)?%$/i.test(v) ? Math.max(0, parseFloat(v)) : FONT_WIDTHS[lc(v)] ?? 100);
const ordered = (a, b = a) => (a > b ? [b, a] : [a, b]);
const fontLimits = f => {
  const wide = f.stretch.trim().split(/\s+/).map(fontPercent), slant = fontSlant(f.style);
  const turns = [...f.style.matchAll(/([-+]?[\d.]+)(deg|grad|rad|turn)?/gi)].map(m => m[1] * (m[2] ? { deg: 1, grad: 0.9, rad: 180 / Math.PI, turn: 360 }[lc(m[2])] : 1));
  const lean = slant === 0 ? [0, 0] : slant === 1 || !turns.length ? [14, 14] : ordered(turns[0], turns[1]);
  const share = v => { const m = /^([\d.]+)%/.exec(v.trim()); return m ? m[1] / 100 : -1; };
  const scale = share(f.sizeAdjust);
  return [...ordered(wide[0], wide[1]), ...lean, f.auto || 0, share(f.ascentOverride), share(f.descentOverride), share(f.lineGapOverride), scale < 0 ? 1 : scale];
};
const settingsText = v => (/["']/.test(v) ? v : '');
const fontFace = f => [lc(f.family), ...fontWeights(f.weight), fontSlant(f.style), charRanges(f.unicodeRange).join(' '), fontLimits(f), settingsText(f.variationSettings), settingsText(f.featureSettings)];
// The fonts that get loaded once the page has text for them, by number.
const waitingFonts = new Map();
const awaitFont = (face, owner, offset) => {
  const f = face[FACE];
  if (f.id !== null) return;
  f.id = $.addFont(null, ...fontFace(f), owner, offset);
  waitingFonts.set(f.id, face);
};
// Loads what fonts the text of the page has come to ask for. (`now`: going by
// how it is laid out this moment.)
K.fontsNow = (now, canvas = false) => {
  let available = false;
  if (!waitingFonts.size) return;
  for (const i of $.fontWants(!!now)) {
    const face = waitingFonts.get(i);
    waitingFonts.delete(i);
    if (!face || face[FACE].status !== 'unloaded') continue;
    K.pending++; K.cssPending++;
    const done = () => { K.cssPending--; K.settle(); };
    loadFace(face, canvas).then(done, done);
    if (face[FACE].status === 'loaded') available = true;
  }
  return available;
};
// `more`: whether a failure is left to the caller, which has other sources.
const takeFont = (face, more) => {
  const f = face[FACE], bytes = letOut(f.data), had = f.id;
  if (had === null) f.id = $.addFont(bytes, ...fontFace(f));
  if (had === null ? f.id === null : !$.fontGot(had, bytes)) { if (!more) fontFailed(face, makeError('SyntaxError', 'The font could not be decoded.')); return false; }
  f.data = null;
  if (!f.sets.size) $.dropFont(f.id);
  f.status = 'loaded';
  f.yes(face);
  for (const s of f.sets) fontsChanged(s);
  $.touch(true);
  return true;
};
const fontFailed = (face, e) => { const f = face[FACE]; f.status = 'error'; if (f.id !== null) { $.dropFont(f.id); waitingFonts.delete(f.id); f.id = null; } f.no(e); for (const s of f.sets) fontsChanged(s); };
// The faces of a set, less those whose stylesheet is gone.
const fontList = set => { if (set === K.fonts) pageFonts(); return set[FACE].list; };
class FontFaceSet extends EventTarget {
  constructor() { if (arguments[0] !== FONT_SET_OK) illegal(); super(); hide(this, FACE, { list: new Set(), ready: null, wake: null, busy: false, pending: null, finishing: false }); readySet(this[FACE], this, true); }
  get size() { if (!this || !this[FACE]) throw new TypeError('Illegal invocation'); return fontList(this).size; }
  get status() { if (!this || !this[FACE]) throw new TypeError('Illegal invocation'); return this[FACE].busy ? 'loading' : 'loaded'; }
  get ready() { if (!this || !this[FACE]) return Promise.reject(new TypeError('Illegal invocation')); if (!this[FACE].busy) K.fontsNow(true); return this[FACE].ready; }
  has(f) { if (!this || !this[FACE]) throw new TypeError('Illegal invocation'); return fontList(this).has(f); }
  add(face) {
    if (!this || !this[FACE]) throw new TypeError('Illegal invocation');
    if (!(face instanceof FontFace)) throw new TypeError("Failed to execute 'add' on 'FontFaceSet': parameter 1 is not of type 'FontFace'.");
    const f = face[FACE];
    if (f.rule && !this[FACE].list.has(face)) fail('InvalidModificationError', 'Cannot add a CSS-connected FontFace.');
    if (this[FACE].list.has(face)) return this;
    this[FACE].list.add(face); f.sets.add(this);
    if (f.status === 'loaded') { f.id = $.useFont(f.id, ...fontFace(f)); $.touch(); } else if (f.sources.length && f.status !== 'error') awaitFont(face);
    fontsChanged(this);
    return this;
  }
  delete(face) {
    if (!this || !this[FACE]) throw new TypeError('Illegal invocation');
    need(1, arguments, "execute 'delete' on 'FontFaceSet'");
    if (!this[FACE].list.has(face) || face[FACE].rule) return false;
    removeFont(this, face);
    return true;
  }
  clear() { if (!this || !this[FACE]) throw new TypeError('Illegal invocation'); for (const f of [...this[FACE].list]) if (!f[FACE].rule) removeFont(this, f); }
  forEach(cb, self = undefined) { if (!this || !this[FACE]) throw new TypeError('Illegal invocation'); for (const f of fontList(this)) cb.call(self, f, f, this); }
  keys() { if (!this || !this[FACE]) throw new TypeError('Illegal invocation'); return fontList(this).values(); }
  values() { if (!this || !this[FACE]) throw new TypeError('Illegal invocation'); return fontList(this).values(); }
  entries() { if (!this || !this[FACE]) throw new TypeError('Illegal invocation'); return fontList(this).entries(); }
  check(font, text = ' ') { if (!this || !this[FACE]) throw new TypeError('Illegal invocation'); need(1, arguments, "execute 'check' on 'FontFaceSet'"); const l = fontsFor(this, str(font), str(text)); return l.every(f => f.status === 'loaded'); }
  load(font, text = ' ') { if (!this || !this[FACE]) return Promise.reject(new TypeError('Illegal invocation')); let l; try { need(1, arguments, "execute 'load' on 'FontFaceSet'"); l = fontsFor(this, str(font), str(text)); } catch (e) { return Promise.reject(e); } return Promise.all(l.map(f => f.load())); }
}
Object.defineProperty(FontFaceSet.prototype, Symbol.iterator, { value: FontFaceSet.prototype.values, writable: true, enumerable: false, configurable: true });
onHandlers(FontFaceSet.prototype, ['loading', 'loadingdone', 'loadingerror']);
tag(FontFaceSet, 'FontFaceSet');
class FontFaceSetLoadEvent extends Event {
  constructor(t, o = {}) { super(t, o); hide(this, FACE, Object.freeze([...(o && o.fontfaces || [])])); }
  get fontfaces() { if (!this || !this[FACE]) throw new TypeError('Illegal invocation'); return this[FACE]; }
}
tag(FontFaceSetLoadEvent, 'FontFaceSetLoadEvent');
const readySet = (s, set, now) => { s.ready = new Promise(r => { s.wake = r; }); if (now) s.wake(set); };
const removeFont = (set, face) => { const f = face[FACE]; set[FACE].list.delete(face); f.sets.delete(set); if (f.id !== null && !f.sets.size) { $.dropFont(f.id); if (waitingFonts.delete(f.id) || f.status !== 'loaded') f.id = null; $.touch(); } fontsChanged(set); };
// Match the family and face first. Its unicode-range can split it into
// several downloads. An empty string needs none, even for an unrestricted face.
const coversText = (face, text) => {
  const ranges = charRanges(face.unicodeRange);
  if (!ranges.length) return true;
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    for (let i = 0; i < ranges.length; i += 2) {
      if (cp >= ranges[i] && cp <= ranges[i + 1]) return true;
    }
  }
  return false;
};
const fontsFor = (set, font, text) => {
  if (set === K.fonts) pageFonts();
  const s = parseFont(font);
  if (!s) fail('SyntaxError', `Could not resolve '${font}' as a font.`);
  if (!text) return [];
  const names = s.families.map(lc), bold = s.weight, slant = fontSlant(s.style);
  const out = [];
  for (let i = 0; i < names.length; i++) {
    const n = names[i];
    if (!(s.quoted && s.quoted[i]) && isGenericFamily(n)) continue;
    const l = [...set[FACE].list].filter(f => lc(f.family) === n);
    const off = f => {
      const [a, b] = fontWeights(f.weight), face = fontSlant(f.style);
      const rank = face === slant ? 0 : face === 2 || (slant === 2 && face === 1) ? 1 : 2;
      const [lo, hi] = fontLimits(f), wide = FONT_WIDTHS[s.stretch] ?? 100;
      return Math.max(lo - wide, wide - hi, 0) * 1e6 + rank * 1000 + (bold < a ? a - bold : bold > b ? bold - b : 0);
    };
    const least = Math.min(...l.map(off));
    out.push(...l.filter(f => off(f) === least && coversText(f, text)));
  }
  return out;
};
// Something about a set's fonts changed: it may be busy, or done.
const fontsChanged = set => {
  const s = set[FACE];
  const loading = [...s.list].filter(f => f.status === 'loading');
  if (loading.length) {
    if (!s.busy) {
      s.busy = true;
      s.pending = new Set();
      readySet(s, set);
      setTimeout(() => fire(set, new FontFaceSetLoadEvent('loading')), 0);
    }
    for (const f of loading) s.pending.add(f);
  } else if (s.busy && !s.finishing) {
    // A cached face can finish before the loading event is dispatched.
    // Keep the set loading until the event task, including faces that
    // start in the meantime, and settle the promise for this batch.
    s.finishing = true;
    setTimeout(() => {
      s.finishing = false;
      if ([...s.list].some(f => f.status === 'loading')) return;
      const ended = [...s.pending].filter(f => s.list.has(f));
      const bad = ended.filter(f => f.status === 'error');
      s.pending = null;
      s.busy = false;
      s.wake(set);
      fire(set, new FontFaceSetLoadEvent('loadingdone', { fontfaces: ended.filter(f => f.status === 'loaded') }));
      if (bad.length) fire(set, new FontFaceSetLoadEvent('loadingerror', { fontfaces: bad }));
    }, 0);
  }
};
const pageFonts = () => {
  // a stylesheet that's gone takes its fonts with it
  for (const n of ruledOwners) if ($.isNode(n) && !$.connected(n)) { ruledOwners.delete(n); const l = n[RULED]; hide(n, RULED, null); for (const f of l || []) removeFont(K.fonts, f); }
  return K.fonts || (K.fonts = new FontFaceSet(FONT_SET_OK));
};
const ruledOwners = new Set();
// The @font-face rules of a stylesheet, whose owner had others before.
const RULED = $.symbol('font rules');
const readFonts = (owner, text, base, preLowered = null) => {
  if (owner[RULED]) for (const f of owner[RULED]) removeFont(pageFonts(), f);
  hide(owner, RULED, null);
  if (!/@font-face/i.test(text)) return;
  const all = [];
  // Keep the native parser's offsets when skipping comments.
  const raw = preLowered !== null ? preLowered : lowered(text);
  let source = raw;
  let ci = raw.indexOf('/*');
  if (ci >= 0) {
    const segs = [];
    let pos = 0;
    while (ci >= 0) {
      segs.push(raw.slice(pos, ci));
      const ce = raw.indexOf('*/', ci + 2);
      if (ce < 0) { segs.push(' '.repeat(raw.length - ci)); pos = raw.length; break; }
      segs.push(' '.repeat(ce + 2 - ci));
      pos = ce + 2;
      ci = raw.indexOf('/*', pos);
    }
    if (pos < raw.length) segs.push(raw.slice(pos));
    source = segs.join('');
  }
  for (const m of source.matchAll(/@font-face\s*\{([^}]*)\}/gi)) {
    const d = {};
    for (const p of m[1].matchAll(/([\w-]+)\s*:\s*((?:"[^"]*"|'[^']*'|\([^)]*\)|[^;])*)/g)) d[lc(p[1])] = p[2].trim();
    if (!d['font-family'] || !d.src) continue;
    const o = {};
    if (d['font-width'] !== undefined) d['font-stretch'] = d['font-width'];
    for (const k in FONT_DESCRIPTORS) { const v = d['font-' + FONT_DESCRIPTORS[k][0]] ?? d[FONT_DESCRIPTORS[k][0]]; if (v !== undefined) o[k] = v; }
    const face = new FontFace(d['font-family'], new G.ArrayBuffer(0), o), f = face[FACE];
    f.sources = fontSources(d.src, base); f.status = 'unloaded'; f.loaded = new Promise((yes, no) => { f.yes = yes; f.no = no; }); f.loaded.catch(() => {});
    pageFonts()[FACE].list.add(face); f.sets.add(pageFonts());
    f.rule = true;
    // What a rule leaves out, a font file with axes decides.
    f.auto = (o.weight === undefined || lc(o.weight) === 'auto' ? 1 : 0) | (o.stretch === undefined || lc(o.stretch) === 'auto' ? 2 : 0) | (o.style === undefined || lc(o.style) === 'auto' ? 4 : 0);
    all.push(face);
    if (!f.sources.length) continue;
    awaitFont(face, owner, m.index);
  }
  hide(owner, RULED, all);
  if (all.length) ruledOwners.add(owner);
};
// Puts together a stylesheet's text and what it imports.
const IMPORT = /^((?:\s|\/\*[^]*?\*\/|<!--|-->|@charset[^;]*;|@layer[^{;]*;)*)@import\s+(?:url\(\s*("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^)"'\s]+)((?:\s*[\w-]+\(\s*(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[\w-]+)\s*\))*)\s*\)|("[^"]*"|'[^']*'))\s*([^;]*)(?:;|$)/i;
const cssRequestOptions = parsed => ({
  mode: parsed.crossOrigin ? 'cors' : 'no-cors',
  credentials: parsed.crossOrigin === 'anonymous' ? 'same-origin' : 'include',
  policy: parsed.referrerPolicy || undefined,
  integrity: parsed.integrity || undefined,
});
// Custom property values retain relative URLs until a declaration
// substitutes them. Ordinary URLs are relative to this sheet immediately.
const absoluteURLs = (text, base) => {
  if (base === K.baseURL()) return text;
  const urlRe = /\burl\(/gi;
  let um = urlRe.exec(text);
  if (!um) return text;
  const offsets = [];
  let hasCustomUrl = false;
  do {
    const idx = um.index;
    offsets.push(idx);
    if (!hasCustomUrl) {
      let j = idx;
      while (j > 0) {
        const ch = text.charCodeAt(j - 1);
        if (ch === 59 || ch === 123 || ch === 125) break; // ';' '{' '}'
        j--;
      }
      if (/--[^:;{}\s]+\s*:/.test(text.slice(j, idx))) hasCustomUrl = true;
    }
  } while ((um = urlRe.exec(text)));
  const deferred = [];
  if (hasCustomUrl) {
    const pending = [[0, text.length]];
    while (pending.length) {
      const [start, end] = pending.pop();
      scanBodyOffsets(text, start, end, (i, colon, last) => {
        if (text.startsWith('--', i)) deferred.push([colon, last]);
      }, (i, head, body, last) => { if (body >= 0) pending.push([body, last]); });
    }
    deferred.sort((a,b) => a[0] - b[0]);
  }
  const n = text.length;
  let out = null, lastEnd = 0, next = 0;
  for (let k = 0; k < offsets.length; k++) {
    const off = offsets[k];
    while (next < deferred.length && deferred[next][1] <= off) next++;
    if (next < deferred.length && deferred[next][0] <= off) continue;
    let i = off + 4;
    while (i < n && (text.charCodeAt(i) <= 32)) i++;
    if (i >= n) continue;
    const q = text.charCodeAt(i);
    let uStart = i, uEnd = i;
    if (q === 34 || q === 39) {
      i++;
      uStart = i;
      while (i < n && text.charCodeAt(i) !== q) i++;
      if (i >= n) continue;
      uEnd = i;
      i++;
    } else {
      if (q === 41) continue;
      while (i < n) {
        const c = text.charCodeAt(i);
        if (c <= 32 || c === 41) break;
        i++;
      }
      uEnd = i;
    }
    while (i < n && text.charCodeAt(i) <= 32) i++;
    if (i >= n || text.charCodeAt(i) !== 41) continue;
    const rawEnd = i + 1;
    const u = text.slice(uStart, uEnd);
    if (!u || /^(data:|#)/i.test(u)) continue;
    let resolved;
    try { resolved = `url("${new URL(u, base).href}")`; } catch { continue; }
    if (!out) out = [];
    out.push(text.slice(lastEnd, off), resolved);
    lastEnd = rawEnd;
  }
  if (!out) return text;
  out.push(text.slice(lastEnd));
  return out.join('');
};
const IMPORTS = $.symbol('what a sheet imports'); // Map of URL to text
const withImports = (text, base, seen, done, got) => {
  if (!/@import/i.test(text)) { done(absoluteURLs(text, base)); return; }
  // Keep the source of each imported fragment through flattening.
  // A relative URL can appear later when a declaration substitutes var().
  const parts = [], imports = new Map();
  let left = 1, m;
  const part = () => {
    if (--left !== 0) return;
    const chunks = [];
    for (let i = 0; i < parts.length; i++) {
      if (i) chunks.push(['\n', base]);
      if (imports.has(i)) {
        for (const chunk of imports.get(i)) chunks.push(chunk);
      } else chunks.push([parts[i], base]);
    }
    done(chunks.map(x => x[0]).join(''), chunks);
  };
  while ((m = IMPORT.exec(text))) {
    text = text.slice(m[0].length);
    parts.push(m[1]);
    const at = parts.push('') - 1;
    let url, options, cond = m[5].trim();
    let raw = unquote(m[2] || m[4]);
    if (m[3]) {
      const parsed = CSSV.parseUrlFn(CSSV.tokenize('url(' + m[2] + m[3] + ')')[0]);
      if (!parsed) continue;
      raw = parsed.url;
      options = cssRequestOptions(parsed);
    }
    try { url = new URL(raw, base).href; } catch { continue; }
    if (seen.includes(url) || seen.length > 20) continue;
    const open = [], layer = /^layer(?:\(\s*([^)]*?)\s*\))?(?=\s|$)/i.exec(cond);
    if (layer) { open.push(`@layer ${layer[1] || ''}`); cond = cond.slice(layer[0].length).trim(); }
    const sup = /^supports\(((?:[^()]|\([^()]*\))*)\)/i.exec(cond);
    if (sup) { open.push(`@supports (${sup[1]})`); cond = cond.slice(sup[0].length).trim(); }
    if (cond) open.push(`@media ${cond}`);
    left++;
    loadURL({ kind: 'stylesheet', url, method: 'GET', headers: [], body: null, ...options }, r => {
      if (r.error || r.status >= 400) { part(); return; }
      if (got) got.set(url, absoluteURLs(r.body || '', r.url || url));
      const source = r.url || url;
      withImports(r.body || '', source, [...seen, url], (t, chunks) => {
        const body = chunks || [[t, source]];
        if (open.length) body.unshift([open.map(o => o + ' {\n').join(''), base]);
        body.push(['\n' + '}'.repeat(open.length), base]);
        imports.set(at, body);
        part();
      }, got);
    });
  }
  parts.push(absoluteURLs(text, base));
  part();
};

// The native loader has regular, bold, italic and bold italic for each
// bundled family. Web fonts join this list once their bytes are usable.
const registeredFonts = () => {
  const groups = new Map();
  const add = (family, weight, style) => {
    if (!groups.has(family)) groups.set(family, []);
    // This renderer selects fixed faces and has no variation axes.
    groups.get(family).push({weight, style, width:1, hasWghtAxis:false, axisCount:0});
  };
  for (const family of ['Liberation Sans','Liberation Serif','Liberation Mono']) {
    for (const style of ['Normal','Italic']) for (const weight of [400,700]) add(family, weight, style);
  }
  for (const face of pageFonts()[FACE].list) {
    const f = face[FACE];
    if (f.status !== 'loaded') continue;
    add(f.family, fontWeights(f.weight)[0], /^(italic|oblique)/.test(f.style.trim()) ? 'Italic' : 'Normal');
  }
  return [...groups].map(([family,faces]) => ({family,faceCount:faces.length,faces}));
};
