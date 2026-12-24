// ------------------------------------------------- reflected attributes
// What each element's properties say of its attributes, by type:
//   s a string, S the same with null as nothing, b whether it's there, u a URL,
//   l:n a whole number, U:n one that isn't negative, P:n one above nothing,
//   C:lo:hi:n one kept in a range, D:n a number above 0, e:list a keyword.
const WORDS = {
  cors: { attr: 'crossorigin', words: ['anonymous', 'use-credentials'], missing: null, invalid: 'anonymous', nullable: true },
  policy: { words: ['no-referrer', 'no-referrer-when-downgrade', 'same-origin', 'origin', 'strict-origin', 'origin-when-cross-origin', 'strict-origin-when-cross-origin', 'unsafe-url'] },
  dir: { words: ['ltr', 'rtl', 'auto'] },
  as: { words: ['fetch', 'audio', 'document', 'embed', 'font', 'image', 'manifest', 'object', 'report', 'script', 'sharedworker', 'style', 'track', 'video', 'worker', 'xslt'] },
  decoding: { words: ['async', 'sync', 'auto'], missing: 'auto' },
  loading: { words: ['lazy', 'eager'], missing: 'eager' },
  priority: { words: ['high', 'low', 'auto'], missing: 'auto' },
  preload: { words: ['none', 'metadata', 'auto'], missing: 'metadata', canon: { '': 'auto' } },
  kind: { words: ['subtitles', 'captions', 'descriptions', 'chapters', 'metadata'], missing: 'subtitles', invalid: 'metadata' },
  scope: { words: ['row', 'col', 'rowgroup', 'colgroup'] },
  key: { words: ['enter', 'done', 'go', 'next', 'previous', 'search', 'send'] },
  mode: { words: ['none', 'text', 'tel', 'url', 'email', 'numeric', 'decimal', 'search'] },
  behavior: { words: ['scroll', 'slide', 'alternate'], missing: 'scroll' },
  direction: { words: ['up', 'right', 'down', 'left'], missing: 'left' },
  shadow: { words: ['open', 'closed'] },
  slotassign: { words: ['named', 'manual'], missing: 'named', invalid: 'named' },
};
const wordAttr = (proto, prop, attr, w) => {
  const missing = w.missing === undefined ? '' : w.missing, invalid = w.invalid === undefined ? missing : w.invalid;
  Object.defineProperty(proto, prop, {
    configurable: true, enumerable: true,
    get() { const v = $.attr(this, attr); if (v === null) return missing; const l = lc(v); if (w.canon && l in w.canon) return w.canon[l]; return w.words.includes(l) ? l : invalid; },
    set(v) { if (w.nullable && (v === null || v === undefined)) this.removeAttribute(attr); else this.setAttribute(attr, v); },
  });
};
const countIn = s => { const m = s === null ? null : /^[\t\n\f\r ]*([-+]?\d+)/.exec(s); if (!m) return null; const n = +m[1]; return n > 2147483647 || n < -2147483648 ? null : n + 0; };
const realIn = s => { const m = s === null ? null : /^[\t\n\f\r ]*([-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)/.exec(s); if (!m) return null; const n = +m[1]; return Number.isFinite(n) ? n + 0 : null; };
const REFLECTED = {
  l: (attr, [d]) => ({ get() { return countIn($.attr(this, attr)) ?? +(d || 0); }, set(v) { this.setAttribute(attr, toLong(v)); } }),
  U: (attr, [d]) => ({ get() { const n = countIn($.attr(this, attr)); return n === null || n < 0 ? +(d || 0) : n; }, set(v) { v = toULong(v); this.setAttribute(attr, v > 2147483647 ? +(d || 0) : v); } }),
  P: (attr, [d]) => ({ get() { const n = countIn($.attr(this, attr)); return n === null || n <= 0 ? +d : n; }, set(v) { v = toULong(v); this.setAttribute(attr, v > 2147483647 || v === 0 ? +d : v); } }),
  C: (attr, [lo, hi, d]) => ({ get() { const s = $.attr(this, attr), m = s === null ? null : /^[\t\n\f\r ]*\+?(\d+|-0+(?!\d))/.exec(s); if (!m) return +d; const n = Math.abs(+m[1]); return n < +lo ? +lo : n > +hi ? +hi : n; }, set(v) { v = toULong(v); this.setAttribute(attr, v > 2147483647 ? +d : v); } }),
  D: (attr, [d]) => ({ get() { const n = realIn($.attr(this, attr)); return n === null || n <= 0 ? +d : n; }, set(v) { v = Number(v); if (!Number.isFinite(v)) throw new TypeError('The provided double value is non-finite.'); if (v > 0) this.setAttribute(attr, String(v)); } }),
};
// "prop type attr", or "prop type" when the attribute has the name's letters.
const reflects = (name, specs) => {
  const C = G[name];
  for (const spec of specs.split('; ')) {
    const [prop, type = 's', at] = spec.split(' '), [t, ...rest] = type.split(':'), attr = at || prop.toLowerCase();
    if (t === 'e') wordAttr(C.prototype, prop, WORDS[rest[0]].attr || attr, WORDS[rest[0]]);
    else if (REFLECTED[t]) Object.defineProperty(C.prototype, prop, { configurable: true, enumerable: true, ...REFLECTED[t](attr, rest) });
    else reflect(C, `${prop}:${t}:${attr}`);
  }
};
el('HTMLFontElement', 'font'); el('HTMLMarqueeElement', 'marquee', '', { start() {}, stop() {} }); el('HTMLDirectoryElement', 'dir'); el('HTMLFrameSetElement', 'frameset'); el('HTMLParamElement', 'param');
el('HTMLFrameElement', 'frame', '', { get contentDocument() { return K.frameDocument(this); }, get contentWindow() { return K.frameWindow(this); } });
for (const [n, s] of Object.entries({
  HTMLElement: 'dir e:dir; inputMode e:mode; enterKeyHint e:key',
  SVGImageElement: 'crossOrigin e:cors; referrerPolicy e:policy; decoding e:decoding',
  SVGScriptElement: 'crossOrigin e:cors; referrerPolicy e:policy',
  HTMLScriptElement: 'crossOrigin e:cors; event; htmlFor s for; referrerPolicy e:policy; fetchPriority e:priority',
  HTMLMenuElement: 'compact b', HTMLUListElement: 'compact b; type', HTMLOListElement: 'compact b; start l:1', HTMLLIElement: 'value l; type', HTMLDListElement: 'compact b', HTMLDirectoryElement: 'compact b',
  HTMLPreElement: 'width l', HTMLHRElement: 'align; color; noShade b; size; width', HTMLBRElement: 'clear',
  HTMLBodyElement: 'text S; link S; vLink S; aLink S; bgColor S; background',
  HTMLMetaElement: 'scheme',
  HTMLLinkElement: 'crossOrigin e:cors; as e:as; media; charset; rev; target; referrerPolicy e:policy; fetchPriority e:priority',
  HTMLAnchorElement: 'referrerPolicy e:policy; coords; charset; name; rev; shape',
  HTMLAreaElement: 'coords; shape; download; ping v; rel; hreflang; type; referrerPolicy e:policy; noHref b',
  HTMLImageElement: 'crossOrigin e:cors; isMap b; referrerPolicy e:policy; decoding e:decoding; loading e:loading; fetchPriority e:priority; name; lowsrc u; align; hspace U; vspace U; longDesc u; border S',
  HTMLIFrameElement: 'allowFullscreen b; referrerPolicy e:policy; loading e:loading; align; scrolling; frameBorder; longDesc u; marginHeight S; marginWidth S',
  HTMLFrameElement: 'name; scrolling; src u; frameBorder; longDesc u; noResize b; marginHeight S; marginWidth S',
  HTMLEmbedElement: 'width; height; align; name',
  HTMLObjectElement: 'name; useMap; width; height; align; archive; code; declare b; hspace U; vspace U; standby; codeBase u; codeType; border S',
  HTMLParamElement: 'name; value; type; valueType',
  HTMLMediaElement: 'crossOrigin e:cors; preload e:preload; defaultMuted b muted; loading e:loading',
  HTMLVideoElement: 'width U; height U; playsInline b',
  HTMLSourceElement: 'width U; height U',
  HTMLTrackElement: 'kind e:kind; default b',
  HTMLTableCaptionElement: 'align', HTMLTableColElement: 'span C:1:1000:1; align; ch s char; chOff s charoff; vAlign; width',
  HTMLTableCellElement: 'colSpan C:1:1000:1; rowSpan C:0:65534:1; scope e:scope',
  HTMLMarqueeElement: 'bgColor; behavior e:behavior; direction e:direction; height; hspace U; scrollAmount U:6; scrollDelay U:85; trueSpeed b; vspace U; width',
  HTMLFrameSetElement: 'cols; rows', HTMLFontElement: 'color S; face; size',
  HTMLFormElement: 'acceptCharset s accept-charset; noValidate b; target; name', HTMLLabelElement: 'htmlFor s for', HTMLLegendElement: 'align',
  HTMLInputElement: 'align; useMap; dirName; size P:20; switch b', HTMLTextAreaElement: 'cols P:20; rows P:2',
  HTMLProgressElement: 'max D:1', HTMLSelectElement: 'size U',
  HTMLTemplateElement: 'htmlFor s for; shadowRootMode e:shadow; shadowRootSlotAssignment e:slotassign',
})) reflects(n, s);
for (const c of ['Link', 'Script', 'Style']) tokens(G[`HTML${c}Element`], 'blocking', 'blocking', ['render']);
tokens(G.HTMLMediaElement, 'controlsList', 'controlslist', ['nodownload', 'nofullscreen', 'noremoteplayback']);
Object.defineProperty(G.HTMLInputElement.prototype, 'size', { configurable: true, enumerable: true, get: Object.getOwnPropertyDescriptor(G.HTMLInputElement.prototype, 'size').get, set(v) { v = toULong(v); if (v === 0) fail('IndexSizeError', "Failed to set the 'size' property on 'HTMLInputElement': The value provided is 0, which is an invalid size."); this.setAttribute('size', v > 2147483647 ? 20 : v); } });
// [[CryptographicNonce]]: the slot once something has set it, the attribute until then.
for (const C of [HTMLElement, SVGElement, MathMLElement]) Object.defineProperty(C.prototype, 'nonce', { configurable: true, enumerable: true, get() { return this[NONCE] ?? $.attr(this, 'nonce') ?? ''; }, set(v) { setNonce(this, str(v)); } });
Object.defineProperty(G.HTMLInputElement.prototype, 'webkitEntries', { configurable: true, enumerable: true, get() {
  if (!(this instanceof G.HTMLInputElement)) throw new TypeError('Illegal invocation');
  return cached(this, 'webkitEntries', () => Object.freeze([]));
} });
Object.defineProperty(G.HTMLScriptElement, 'supports', { configurable: true, enumerable: true, writable: true, value: { supports(type) {
  need(1, arguments, "'supports' on 'HTMLScriptElement'");
  return ['classic', 'module', 'importmap'].includes(str(type));
} }.supports });
Object.defineProperties(HTMLElement.prototype, {
  tabIndex: { configurable: true, enumerable: true, get() { return countIn($.attr(this, 'tabindex')) ?? K.defaultTabIndex(this); }, set(v) { this.setAttribute('tabindex', toLong(v)); } },
  translate: { configurable: true, enumerable: true, get() { for (let e = this; e && $.kind(e) === 1; e = $.parent(e)) { const v = $.ns(e) === 0 ? $.attr(e, 'translate') : null; if (v === null) continue; const l = lc(v); if (l === 'yes' || l === '') return true; if (l === 'no') return false; } return true; }, set(v) { this.setAttribute('translate', v ? 'yes' : 'no'); } },
  spellcheck: { configurable: true, enumerable: true, get() { for (let e = this; e && $.kind(e) === 1; e = $.parent(e)) { const v = $.ns(e) === 0 ? $.attr(e, 'spellcheck') : null; if (v === null) continue; const l = lc(v); if (l === 'true' || l === '') return true; if (l === 'false') return false; } return true; }, set(v) { this.setAttribute('spellcheck', v ? 'true' : 'false'); } },
  accessKeyLabel: { configurable: true, enumerable: true, get() { const k = this.accessKey; return [...k].length === 1 ? `Alt+${k.toUpperCase()}` : ''; } },
  outerText: { configurable: true, enumerable: true, get() { return this.innerText; }, set(v) {
    const p = $.parent(this);
    if (!p) fail('NoModificationAllowedError', "Failed to set the 'outerText' property on 'HTMLElement': The element has no parent.");
    const next = $.next(this), before = this.previousSibling, f = innerFragment(v);
    if (!$.first(f)) rawInsert(f, textIn(docOf(this), ''), null);
    p.replaceChild(f, this);
    const join = n => { const m = n && $.kind(n) === 3 ? $.next(n) : null; if (m && $.kind(m) === 3) { n.data += m.data; removeNode(m); } };
    if (next) join(next.previousSibling);
    join(before);
  } },
});
