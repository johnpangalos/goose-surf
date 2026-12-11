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
const parseFont = text => {
  const f = { style: 'normal', caps: 'normal', weight: 400, stretch: 'normal', size: null, line: 'normal', families: [] };
  let t = text.trim(), m;
  for (;;) {
    m = /^(normal|italic|oblique(?:\s+[-+]?[\d.]+deg)?|small-caps|bold|bolder|lighter|(?:ultra-|extra-|semi-)?(?:condensed|expanded)|\d+(?:\.\d+)?(?=\s))\s+/i.exec(t);
    if (!m) break;
    const w = lc(m[1]);
    if (/^\d/.test(w)) { if (+w < 1 || +w > 1000) return null; f.weight = +w; } else if (w === 'bold' || w === 'bolder') f.weight = 700; else if (w === 'lighter') f.weight = 100; else if (w === 'small-caps') f.caps = w; else if (/^(italic|oblique)/.test(w)) f.style = w; else if (w !== 'normal') f.stretch = w;
    t = t.slice(m[0].length);
  }
  m = /^(?:((?:x?x-)?small|medium|(?:x?x?x-)?large|smaller|larger)|(\+?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)(px|pt|pc|in|cm|mm|q|r?em|ex|ch|v[wh]|vmin|vmax|%))(?:\s*\/\s*([^\s,]+))?\s+([^]+)$/i.exec(t);
  if (!m) return null;
  f.size = m[1] ? (FONT_SIZES[lc(m[1])] ? [FONT_SIZES[lc(m[1])], 'px'] : [lc(m[1]) === 'larger' ? 1.2 : 1 / 1.2, 'em']) : [+m[2], lc(m[3])];
  if (m[4]) f.line = m[4];
  for (const name of commas(m[5])) {
    if (/^"[^"]*"$|^'[^']*'$/.test(name)) f.families.push(name.slice(1, -1));
    else if (/^-?[a-z_\u0080-\uffff][\w\u0080-\uffff-]*(\s+-?[a-z_\u0080-\uffff][\w\u0080-\uffff-]*)*$/i.test(name) && !/^(inherit|initial|unset|default|revert)$/i.test(name)) f.families.push(name.replace(/\s+/g, ' '));
    else return null;
  }
  return f;
};
const fontWeights = w => { const n = w.trim().split(/\s+/).map(x => (x === 'normal' ? 400 : x === 'bold' ? 700 : parseFloat(x))); return Number.isFinite(n[0]) ? [n[0], Number.isFinite(n[1]) ? n[1] : n[0]] : [400, 400]; };
class FontFace {
  constructor(family, source, descriptors = {}) {
    need(2, arguments, "construct 'FontFace'");
    const f = hide(this, FACE, { family: unquote(str(family)), status: 'unloaded', data: null, sources: [], id: null, sets: new Set(), rule: false });
    for (const k in FONT_DESCRIPTORS) f[k] = descriptors && descriptors[k] !== undefined ? str(descriptors[k]) : FONT_DESCRIPTORS[k][1];
    f.loaded = new Promise((yes, no) => { f.yes = yes; f.no = no; });
    f.loaded.catch(() => {});
    if (typeof source !== 'string' && source !== null && typeof source === 'object' && fontBytes(source) !== null) { f.data = fontBytes(source); takeFont(this); }
    else f.sources = fontSources(str(source), K.baseURL());
    if (typeof source === 'string' && !f.sources.length) fontFailed(this, makeError('SyntaxError', 'The source provided could not be parsed as a value list.'));
  }
  get family() { return this[FACE].family; } set family(v) { this[FACE].family = unquote(str(v)); }
  get status() { return this[FACE].status; }
  get loaded() { return this[FACE].loaded; }
  load() {
    const f = this[FACE];
    if (f.status !== 'unloaded') return f.loaded;
    f.status = 'loading';
    for (const s of f.sets) fontsChanged(s);
    const list = [...f.sources];
    const next = () => {
      const s = list.shift();
      if (!s) { fontFailed(this, makeError('NetworkError', 'A network error occurred.')); return; }
      loadURL({ kind: 'font', url: s, method: 'GET', headers: [], body: null }, r => {
        if (r.error || r.status >= 400) { next(); return; }
        f.data = r.body || '';
        if (!takeFont(this, list.length > 0)) next();
      });
    };
    next();
    return f.loaded;
  }
}
for (const k in FONT_DESCRIPTORS) Object.defineProperty(FontFace.prototype, k, { get() { return this[FACE][k]; }, set(v) { this[FACE][k] = str(v); }, configurable: true, enumerable: true });
tag(FontFace, 'FontFace');
const makeError = (name, message) => { try { fail(name, message); } catch (e) { return e; } };
const fontBytes = v => (v instanceof Blob ? null : bytesOf(v));
const fontSources = (src, base) => {
  const out = [];
  for (const one of commas(src)) {
    const m = /^url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*?))\s*\)\s*(?:format\(\s*["']?([\w-]+)["']?[^)]*\))?/i.exec(one);
    if (!m || (m[4] && !/^(truetype|opentype|woff)$/i.test(m[4].replace(/-variations$/, '')))) continue;
    try { out.push(new URL(m[1] ?? m[2] ?? m[3], base).href); } catch {}
  }
  return out;
};
// Gives the loaded bytes to the engine. (`more`: there are other sources.)
const takeFont = (face, more) => {
  const f = face[FACE], [lo, hi] = fontWeights(f.weight);
  f.id = $.addFont(f.data, lc(f.family), lo, hi, /^(italic|oblique)/.test(f.style.trim()));
  if (f.id === null) { if (!more) fontFailed(face, makeError('SyntaxError', 'The font could not be decoded.')); return false; }
  f.data = null;
  if (!f.sets.size) $.dropFont(f.id);
  f.status = 'loaded';
  f.yes(face);
  for (const s of f.sets) fontsChanged(s);
  $.touch();
  return true;
};
const fontFailed = (face, e) => { const f = face[FACE]; f.status = 'error'; f.no(e); for (const s of f.sets) fontsChanged(s); };
class FontFaceSet extends EventTarget {
  constructor() { super(); hide(this, FACE, { list: new Set(), ready: null, wake: null, busy: false, done: [] }); readySet(this[FACE], this, true); }
  get size() { return this[FACE].list.size; }
  get status() { return this[FACE].busy ? 'loading' : 'loaded'; }
  get ready() { return this[FACE].ready; }
  has(f) { return this[FACE].list.has(f); }
  add(face) {
    if (!(face instanceof FontFace)) throw new TypeError("Failed to execute 'add' on 'FontFaceSet': parameter 1 is not of type 'FontFace'.");
    const f = face[FACE];
    if (f.rule && !this[FACE].list.has(face)) fail('InvalidModificationError', 'Cannot add a CSS-connected FontFace.');
    if (this[FACE].list.has(face)) return this;
    this[FACE].list.add(face); f.sets.add(this);
    if (f.status === 'loaded') { const d = fontWeights(f.weight); f.id = $.useFont(f.id, lc(f.family), ...d, /^(italic|oblique)/.test(f.style.trim())); $.touch(); }
    fontsChanged(this);
    return this;
  }
  delete(face) {
    if (!this[FACE].list.has(face) || face[FACE].rule) return false;
    removeFont(this, face);
    return true;
  }
  clear() { for (const f of [...this[FACE].list]) if (!f[FACE].rule) removeFont(this, f); }
  forEach(cb, self) { for (const f of this[FACE].list) cb.call(self, f, f, this); }
  keys() { return this[FACE].list.values(); } values() { return this[FACE].list.values(); } entries() { return this[FACE].list.entries(); }
  [Symbol.iterator]() { return this[FACE].list.values(); }
  check(font) { const l = fontsFor(this, font); return l.every(f => f.status === 'loaded'); }
  load(font) { let l; try { l = fontsFor(this, font); } catch (e) { return Promise.reject(e); } return Promise.all(l.map(f => f.load())); }
}
onHandlers(FontFaceSet.prototype, ['loading', 'loadingdone', 'loadingerror']);
tag(FontFaceSet, 'FontFaceSet');
class FontFaceSetLoadEvent extends Event { constructor(t, o = {}) { super(t, o); hide(this, FACE, Object.freeze([...(o && o.fontfaces || [])])); } get fontfaces() { return this[FACE]; } }
tag(FontFaceSetLoadEvent, 'FontFaceSetLoadEvent');
const readySet = (s, set, now) => { s.ready = new Promise(r => { s.wake = r; }); if (now) s.wake(set); };
const removeFont = (set, face) => { const f = face[FACE]; set[FACE].list.delete(face); f.sets.delete(set); if (f.id !== null && !f.sets.size) { $.dropFont(f.id); $.touch(); } fontsChanged(set); };
const fontsFor = (set, font) => {
  const s = parseFont(str(font));
  if (!s) fail('SyntaxError', `Could not resolve '${font}' as a font.`);
  const names = s.families.map(lc), bold = s.weight, slant = s.style !== 'normal';
  const out = [];
  for (const n of names) {
    const l = [...set[FACE].list].filter(f => lc(f.family) === n), off = f => { const [a, b] = fontWeights(f.weight); return (slant !== /^(italic|oblique)/.test(f.style) ? 1000 : 0) + (bold < a ? a - bold : bold > b ? bold - b : 0); };
    const least = Math.min(...l.map(off));
    out.push(...l.filter(f => off(f) === least));
  }
  return out;
};
// Something about a set's fonts changed: it may be busy, or done.
const fontsChanged = set => {
  const s = set[FACE], busy = [...s.list].some(f => f.status === 'loading');
  if (busy && !s.busy) { s.busy = true; if (s.was !== 'loading') readySet(s, set); s.before = new Set([...s.list].filter(f => f.status !== 'loading' && f.status !== 'unloaded')); setTimeout(() => fire(set, new FontFaceSetLoadEvent('loading', { fontfaces: [...s.list].filter(f => f.status === 'loading') })), 0); }
  else if (!busy && s.busy) {
    s.busy = false;
    const ended = [...s.list].filter(f => !s.before.has(f)), bad = ended.filter(f => f.status === 'error');
    setTimeout(() => {
      fire(set, new FontFaceSetLoadEvent('loadingdone', { fontfaces: ended.filter(f => f.status === 'loaded') }));
      if (bad.length) fire(set, new FontFaceSetLoadEvent('loadingerror', { fontfaces: bad }));
      s.wake(set);
    }, 0);
  }
};
const pageFonts = () => K.fonts || (K.fonts = new FontFaceSet());
// The @font-face rules of a stylesheet, whose owner had others before.
const RULED = $.symbol('font rules');
const readFonts = (owner, text, base) => {
  if (owner[RULED]) for (const f of owner[RULED]) removeFont(pageFonts(), f);
  hide(owner, RULED, null);
  if (!/@font-face/i.test(text)) return;
  const all = [];
  for (const m of text.replace(/\/\*[^]*?\*\//g, '').matchAll(/@font-face\s*\{([^}]*)\}/gi)) {
    const d = {};
    for (const p of m[1].matchAll(/([\w-]+)\s*:\s*((?:"[^"]*"|'[^']*'|\([^)]*\)|[^;])*)/g)) d[lc(p[1])] = p[2].trim();
    if (!d['font-family'] || !d.src) continue;
    const o = {};
    for (const k in FONT_DESCRIPTORS) { const v = d['font-' + FONT_DESCRIPTORS[k][0]] ?? d[FONT_DESCRIPTORS[k][0]]; if (v !== undefined) o[k] = v; }
    const face = new FontFace(d['font-family'], new G.ArrayBuffer(0), o), f = face[FACE];
    f.sources = fontSources(d.src, base); f.status = 'unloaded'; f.loaded = new Promise((yes, no) => { f.yes = yes; f.no = no; }); f.loaded.catch(() => {});
    pageFonts()[FACE].list.add(face); f.sets.add(pageFonts());
    f.rule = true;
    all.push(face);
    if (!f.sources.length) continue;
    K.pending++;
    const done = () => K.settle();
    face.load().then(done, done);
  }
  hide(owner, RULED, all);
};
// Puts together a stylesheet's text and what it imports.
const IMPORT = /^((?:\s|\/\*[^]*?\*\/|<!--|-->|@charset[^;]*;|@layer[^{;]*;)*)@import\s+(?:url\(\s*("[^"]*"|'[^']*'|[^)\s]*)\s*\)|("[^"]*"|'[^']*'))\s*([^;]*)(?:;|$)/i;
const absoluteURLs = (text, base) => (base === K.baseURL() ? text : text.replace(/\burl\(\s*("[^"]*"|'[^']*'|[^"')\s][^)\s]*)\s*\)/gi, (all, u) => { u = unquote(u); if (!u || /^(data:|#)/i.test(u)) return all; try { return `url("${new URL(u, base).href}")`; } catch { return all; } }));
const IMPORTS = $.symbol('what a sheet imports'); // Map of URL to text
const withImports = (text, base, seen, done, got) => {
  if (!/@import/i.test(text)) { done(absoluteURLs(text, base)); return; }
  const parts = [];
  let left = 1, m;
  const part = () => { if (--left === 0) done(parts.join('\n')); };
  while ((m = IMPORT.exec(text))) {
    text = text.slice(m[0].length);
    parts.push(m[1]);
    const at = parts.push('') - 1;
    let url, cond = m[4].trim();
    try { url = new URL(unquote(m[2] || m[3]), base).href; } catch { continue; }
    if (seen.includes(url) || seen.length > 20) continue;
    const open = [], layer = /^layer(?:\(\s*([^)]*?)\s*\))?(?=\s|$)/i.exec(cond);
    if (layer) { open.push(`@layer ${layer[1] || ''}`); cond = cond.slice(layer[0].length).trim(); }
    const sup = /^supports\(((?:[^()]|\([^()]*\))*)\)/i.exec(cond);
    if (sup) { open.push(`@supports (${sup[1]})`); cond = cond.slice(sup[0].length).trim(); }
    if (cond) open.push(`@media ${cond}`);
    left++;
    loadURL({ kind: 'stylesheet', url, method: 'GET', headers: [], body: null }, r => {
      if (r.error || r.status >= 400) { part(); return; }
      if (got) got.set(url, absoluteURLs(r.body || '', r.url || url));
      withImports(r.body || '', r.url || url, [...seen, url], t => { parts[at] = open.map(o => o + ' {\n').join('') + t + '\n' + '}'.repeat(open.length); part(); }, got);
    });
  }
  parts.push(absoluteURLs(text, base));
  part();
};
