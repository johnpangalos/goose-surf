// ------------------------------------------------------------------ nodes
const toNode = x => ($.isNode(x) ? x : G.document.createTextNode(str(x)));
const toFragment = (items) => {
  if (items.length === 1 && $.isNode(items[0])) return items[0];
  const f = $.create(11);
  for (const it of items) rawInsert(f, toNode(it), null);
  return f;
};
const rawInsert = (parent, node, before) => $.insert(parent, node, before);
const ensureInsertable = (parent, node) => {
  const k = $.kind(parent);
  if (k !== 1 && k !== 9 && k !== 11) fail('HierarchyRequestError', `Failed to execute 'appendChild' on 'Node': This node type does not support this method.`);
  if ($.contains(node, parent)) fail('HierarchyRequestError', `Failed to execute 'appendChild' on 'Node': The new child element contains the parent.`);
};
// Insert with DOM semantics: adoption, fragments, records and insertion steps.
const insertNode = (parent, node, before) => {
  ensureInsertable(parent, node);
  if (before && $.parent(before) !== parent) fail('NotFoundError', "Failed to execute 'insertBefore' on 'Node': The node before which the new node is to be inserted is not a child of this node.");
  const isFrag = $.kind(node) === 11 && !$.hostOf(node);
  if (isFrag) {
    const list = $.kids(node, false);
    if (!list.length) return node;
    if (observers.length) record('childList', node, { removed: nodeList(list.slice()) });
    const prev = before ? $.prev(before) : $.last(parent);
    for (const c of list) rawInsert(parent, c, before);
    if (observers.length) record('childList', parent, { added: nodeList(list.slice()), prev, next: before });
    if ($.connected(parent)) for (const c of list) inserted(c);
    return node;
  }
  if (before === node) before = $.next(node);
  if ($.parent(node)) removeNode(node);
  const prev = observers.length ? (before ? $.prev(before) : $.last(parent)) : null;
  rawInsert(parent, node, before);
  if (observers.length) record('childList', parent, { added: nodeList([node]), prev, next: before });
  if ($.kind(node) === 1 && $.connected(parent)) inserted(node);
  return node;
};
const removeNode = node => {
  const parent = $.parent(node);
  if (!parent) return;
  const wasConnected = $.kind(node) === 1 && $.connected(node);
  const prev = observers.length ? $.prev(node) : null, next = observers.length ? $.next(node) : null;
  const act = wasConnected ? $.focus() : null;
  if (act && $.contains(node, act)) $.focus(null);
  $.remove(node);
  if (wasConnected) K.framesGone();
  if (observers.length) record('childList', parent, { removed: nodeList([node]), prev, next });
  if (wasConnected && customs.size) {
    for (const el of [node, ...$.query(node, '*', true)]) if (el[UP] && typeof el.disconnectedCallback === 'function') guarded(() => el.disconnectedCallback());
  }
};
const guarded = f => { try { f(); } catch (e) { report(e); } };
// Post-connection steps for an element subtree.
const inserted = node => {
  if ($.kind(node) !== 1) return;
  const all = $.first(node) ? [node, ...$.query(node, customs.size ? '*' : 'script,style,link,img,iframe,frame', true)] : [node];
  for (const el of all) {
    const n = $.name(el);
    if (n === 'script') K.script(el);
    else if (n === 'link') K.link(el);
    else if (n === 'img') K.image(el);
    else if (n === 'iframe' || n === 'frame') K.frameChanged(el);
    else if (n === 'style' && !K.parsing) { K.style(el); K.pending++; setTimeout(() => { fireSimple(el, 'load'); K.settle(); }, 0); }
    else if (customs.size && customs.has(customName(el))) upgrade(el, true);
  }
};
const customName = el => $.attr(el, 'is') || $.name(el);
const replaceAll = (parent, node) => {
  const old = $.kids(parent, false);
  for (const c of old) removeNode(c);
  if (node) insertNode(parent, node, null);
};

class Node extends EventTarget {
  constructor() { throw new TypeError('Illegal constructor'); }
  get nodeType() { return $.kind(this); }
  get nodeName() { const k = $.kind(this); return k === 1 ? this.tagName : $.name(this); }
  get nodeValue() { return $.data(this); }
  set nodeValue(v) { if ($.data(this) !== null) this.data = v === null ? '' : v; }
  get parentNode() { return $.parent(this); }
  get parentElement() { const p = $.parent(this); return p && $.kind(p) === 1 ? p : null; }
  get firstChild() { return $.first(this); }
  get lastChild() { return $.last(this); }
  get nextSibling() { return $.next(this); }
  get previousSibling() { return $.prev(this); }
  get childNodes() { return nodeList($.kids(this, false)); }
  get ownerDocument() { return $.kind(this) === 9 ? null : G.document; }
  get isConnected() { return $.connected(this); }
  get baseURI() { return K.baseURL(); }
  get textContent() { const k = $.kind(this); return k === 9 || k === 10 ? null : $.text(this); }
  set textContent(v) {
    const k = $.kind(this);
    if (k === 3 || k === 8) { this.data = v === null ? '' : v; return; }
    v = v === null || v === undefined ? '' : str(v);
    replaceAll(this, v === '' ? null : G.document.createTextNode(v));
  }
  hasChildNodes() { return $.first(this) !== null; }
  getRootNode(opts) { let r = $.root(this); if (opts && opts.composed) while ($.kind(r) === 11 && $.hostOf(r)) r = $.root($.hostOf(r)); return r; }
  contains(o) { return o ? $.contains(this, o) : false; }
  compareDocumentPosition(o) {
    const r = $.order(this, o);
    if (r === 0) return 0;
    if (r === 2) return 35;
    if ($.contains(this, o)) return 20;
    if ($.contains(o, this)) return 10;
    return r < 0 ? 4 : 2;
  }
  appendChild(n) { if (!$.isNode(n)) throw new TypeError("Failed to execute 'appendChild' on 'Node': parameter 1 is not of type 'Node'."); return insertNode(this, n, null); }
  insertBefore(n, ref) { if (!$.isNode(n)) throw new TypeError("Failed to execute 'insertBefore' on 'Node': parameter 1 is not of type 'Node'."); return insertNode(this, n, ref || null); }
  removeChild(n) { if (!n || $.parent(n) !== this) fail('NotFoundError', "Failed to execute 'removeChild' on 'Node': The node to be removed is not a child of this node."); removeNode(n); return n; }
  replaceChild(n, old) { if ($.parent(old) !== this) fail('NotFoundError', 'The node to be replaced is not a child of this node.'); const next = $.next(old); if (n !== old) { removeNode(old); insertNode(this, n, next === n ? $.next(n) : next); } return old; }
  cloneNode(deep) { const c = $.clone(this, !!deep); if (customs.size) upgradeTree(c); return c; }
  isEqualNode(o) { return !!o && $.kind(this) === $.kind(o) && $.html(this, true) === $.html(o, true); }
  isSameNode(o) { return this === o; }
  normalize() {
    let c = $.first(this);
    while (c) {
      const next = $.next(c);
      if ($.kind(c) === 3) {
        if ($.data(c) === '') { removeNode(c); c = next; continue; }
        if (next && $.kind(next) === 3) { $.setData(c, $.data(c) + $.data(next)); removeNode(next); continue; }
      } else c.normalize();
      c = next;
    }
  }
  lookupNamespaceURI() { return NS[0]; }
}
tag(Node, 'Node');
for (const [k, v] of Object.entries({ ELEMENT_NODE: 1, ATTRIBUTE_NODE: 2, TEXT_NODE: 3, CDATA_SECTION_NODE: 4, PROCESSING_INSTRUCTION_NODE: 7, COMMENT_NODE: 8, DOCUMENT_NODE: 9, DOCUMENT_TYPE_NODE: 10, DOCUMENT_FRAGMENT_NODE: 11, DOCUMENT_POSITION_DISCONNECTED: 1, DOCUMENT_POSITION_PRECEDING: 2, DOCUMENT_POSITION_FOLLOWING: 4, DOCUMENT_POSITION_CONTAINS: 8, DOCUMENT_POSITION_CONTAINED_BY: 16 })) { Node[k] = v; hide(Node.prototype, k, v); }
const NS = ['http://www.w3.org/1999/xhtml', 'http://www.w3.org/2000/svg', 'http://www.w3.org/1998/Math/MathML', null];

class CharacterData extends Node {
  get data() { return $.data(this); }
  set data(v) { const old = $.data(this); $.setData(this, v === null ? '' : str(v)); if (observers.length) record('characterData', this, { old }); }
  get length() { return $.data(this).length; }
  substringData(o, c) { return this.data.substr(o, c); }
  appendData(s) { this.data += s; }
  insertData(o, s) { const d = this.data; this.data = d.slice(0, o) + s + d.slice(o); }
  deleteData(o, c) { const d = this.data; this.data = d.slice(0, o) + d.slice(o + c); }
  replaceData(o, c, s) { const d = this.data; this.data = d.slice(0, o) + s + d.slice(o + c); }
}
tag(CharacterData, 'CharacterData');
class Text extends CharacterData {
  constructor(d = '') { const n = $.create(3); $.setData(n, str(d)); return Object.setPrototypeOf(n, new.target.prototype); }
  get wholeText() { return this.data; }
  splitText(o) { const t = G.document.createTextNode(this.data.slice(o)); this.data = this.data.slice(0, o); if ($.parent(this)) insertNode($.parent(this), t, $.next(this)); return t; }
  get assignedSlot() { return slotFor(this); }
}
tag(Text, 'Text');
class Comment extends CharacterData { constructor(d = '') { const n = $.create(8); $.setData(n, str(d)); return Object.setPrototypeOf(n, new.target.prototype); } }
tag(Comment, 'Comment');
class DocumentType extends Node { get name() { return 'html'; } get publicId() { return ''; } get systemId() { return ''; } }
tag(DocumentType, 'DocumentType');

// Mixins.
const mixin = (C, o) => { const d = Object.getOwnPropertyDescriptors(o); for (const k of Object.keys(d)) Object.defineProperty(C.prototype, k, d[k]); };
const ParentNode = {
  get children() { return collection($.kids(this, true)); },
  get childElementCount() { return $.kids(this, true).length; },
  get firstElementChild() { return $.kids(this, true)[0] || null; },
  get lastElementChild() { const k = $.kids(this, true); return k[k.length - 1] || null; },
  append(...a) { if (a.length) insertNode(this, toFragment(a), null); },
  prepend(...a) { if (a.length) insertNode(this, toFragment(a), $.first(this)); },
  replaceChildren(...a) { replaceAll(this, a.length ? toFragment(a) : null); },
  querySelector(s) { return query(this, s, false); },
  querySelectorAll(s) { return nodeList(query(this, s, true)); },
};
const ChildNode = {
  before(...a) { const p = $.parent(this); if (p) insertNode(p, toFragment(a), this); },
  after(...a) { const p = $.parent(this); if (p) { let n = $.next(this); while (n && a.includes(n)) n = $.next(n); insertNode(p, toFragment(a), n); } },
  replaceWith(...a) { const p = $.parent(this); if (p) { let n = $.next(this); while (n && a.includes(n)) n = $.next(n); removeNode(this); if (a.length) insertNode(p, toFragment(a), n); } },
  remove() { removeNode(this); },
  get nextElementSibling() { let n = $.next(this); while (n && $.kind(n) !== 1) n = $.next(n); return n; },
  get previousElementSibling() { let n = $.prev(this); while (n && $.kind(n) !== 1) n = $.prev(n); return n; },
};
mixin(CharacterData, ChildNode);
mixin(DocumentType, ChildNode);

class DocumentFragment extends Node {
  constructor() { return Object.setPrototypeOf($.create(11), new.target.prototype); }
  getElementById(id) { return $.query(this, '#' + CSS.escape(str(id)), false); }
}
mixin(DocumentFragment, ParentNode);
tag(DocumentFragment, 'DocumentFragment');
const ADOPTED = Symbol('adopted sheets');
const adopt = (root, list) => {
  for (const s of list) if (!(s instanceof CSSStyleSheet)) throw new TypeError("Failed to set the 'adoptedStyleSheets' property: Failed to convert value to 'CSSStyleSheet'.");
  let due = false;
  const soon = () => { if (!due) { due = true; queueMicrotask(() => { due = false; syncAdopted(); }); } return true; };
  K.adopters.add(root);
  return hide(root, ADOPTED, new Proxy([...list], { set(t, k, v) { t[k] = v; return soon(); }, deleteProperty(t, k) { delete t[k]; return soon(); } }));
};
K.adopters = new Set(); // documents and shadow roots with adopted sheets
const DocumentOrShadow = {
  elementFromPoint(x, y) { return K.hitTest(x, y); },
  elementsFromPoint(x, y) { const out = []; let e = K.hitTest(x, y); while (e) { out.push(e); e = e.parentElement; } return out; },
  getSelection() { return G.getSelection(); },
  getAnimations() { return []; },
  get adoptedStyleSheets() { return this[ADOPTED] || adopt(this, []); },
  set adoptedStyleSheets(v) { adopt(this, v); syncAdopted(); },
  get styleSheets() { return styleSheetsOf(this); },
};
class ShadowRoot extends DocumentFragment {
  get host() { return $.hostOf(this); }
  get mode() { return $.hostOf(this)[SMODE] || 'open'; }
  get innerHTML() { return $.html(this, false); }
  set innerHTML(v) { setHTML(this, this, v); }
  get activeElement() { const a = $.focus(); return a && $.root(a) === this ? a : null; }
}
mixin(ShadowRoot, DocumentOrShadow);
tag(ShadowRoot, 'ShadowRoot');
const SMODE = Symbol('shadow mode'), UP = Symbol('upgraded');

const setHTML = (target, ctxEl, html) => {
  html = html === null || html === undefined ? '' : str(html);
  if ($.name(target) === 'template' && $.kind(target) === 1) target = $.content(target);
  replaceAll(target, html === '' ? null : fragmentFrom(ctxEl, html));
};
const fragmentFrom = (ctxEl, html) => {
  const f = $.create(11);
  $.parse(f, ctxEl && $.kind(ctxEl) === 1 ? $.name(ctxEl) : 'div', html);
  return f;
};

class Attr {
  constructor(el, name) { hide(this, 'ownerElement', el); this._n = name; hide(this, '_n', name); }
  get name() { return this._n; } get localName() { return this._n; } get nodeName() { return this._n; } get nodeType() { return 2; }
  get value() { return this.ownerElement ? $.attr(this.ownerElement, this._n) || '' : this._v || ''; }
  set value(v) { if (this.ownerElement) this.ownerElement.setAttribute(this._n, v); else hide(this, '_v', str(v)); }
  get nodeValue() { return this.value; } get textContent() { return this.value; } get specified() { return true; } get prefix() { return null; } get namespaceURI() { return null; }
}
tag(Attr, 'Attr');
class NamedNodeMap { item(i) { return this[i] || null; } getNamedItem(n) { for (const a of this) if (a.name === n) return a; return null; } get [Symbol.iterator]() { return Array.prototype[Symbol.iterator]; } }
tag(NamedNodeMap, 'NamedNodeMap');

class DOMTokenList {
  constructor(el, attr) { hide(this, '_e', el); hide(this, '_a', attr); }
  _list() { const v = $.attr(this._e, this._a); return v === null ? [] : [...new Set(v.split(/[ \t\n\r\f]+/).filter(Boolean))]; }
  _save(l) { this._e.setAttribute(this._a, l.join(' ')); }
  _check(t) { t = str(t); if (t === '') fail('SyntaxError', 'The token provided must not be empty.'); if (/\s/.test(t)) fail('InvalidCharacterError', `The token provided ('${t}') contains HTML space characters, which are not valid in tokens.`); return t; }
  get length() { return this._list().length; }
  get value() { return $.attr(this._e, this._a) || ''; }
  set value(v) { this._e.setAttribute(this._a, v); }
  item(i) { return this._list()[i] || null; }
  contains(t) { return this._list().includes(str(t)); }
  add(...ts) { const l = this._list(); const n = l.length; for (const t of ts) if (!l.includes(this._check(t))) l.push(str(t)); if (l.length !== n || $.attr(this._e, this._a) === null) this._save(l); }
  remove(...ts) { const l = this._list(); const r = l.filter(x => !ts.map(t => this._check(t)).includes(x)); if ($.attr(this._e, this._a) !== null) this._save(r); }
  toggle(t, force) { t = this._check(t); const has = this.contains(t); if (has) { if (force === true) return true; this.remove(t); return false; } if (force === false) return false; this.add(t); return true; }
  replace(a, b) { const l = this._list(); const i = l.indexOf(this._check(a)); if (i < 0) return false; l[i] = this._check(b); this._save([...new Set(l)]); return true; }
  supports() { return true; }
  forEach(f, th) { this._list().forEach((x, i) => f.call(th, x, i, this)); }
  toString() { return this.value; }
  entries() { return this._list().entries(); } keys() { return this._list().keys(); } values() { return this._list().values(); }
  [Symbol.iterator]() { return this._list()[Symbol.iterator](); }
}
for (let i = 0; i < 10; i++) Object.defineProperty(DOMTokenList.prototype, i, { get() { return this._list()[i]; }, configurable: true });
tag(DOMTokenList, 'DOMTokenList');

// ---------------------------------------------------------------- style
const kebab = p => (p === 'cssFloat' ? 'float' : p.startsWith('--') ? p : p.replace(/[A-Z]/g, c => '-' + c.toLowerCase()).replace(/^(webkit|moz|ms)-/, '-$1-'));
const parseDecls = text => {
  const map = new Map();
  let i = 0, depth = 0, q = '', cur = '';
  const parts = [];
  for (; i < text.length; i++) {
    const c = text[i];
    if (q) { cur += c; if (c === '\\') cur += text[++i] || ''; else if (c === q) q = ''; continue; }
    if (c === '"' || c === "'") { q = c; cur += c; continue; }
    if (c === '/' && text[i + 1] === '*') { const e = text.indexOf('*/', i + 2); i = e < 0 ? text.length : e + 1; continue; }
    if (c === '(') depth++; else if (c === ')') depth--;
    if (c === ';' && depth <= 0) { parts.push(cur); cur = ''; } else cur += c;
  }
  parts.push(cur);
  for (const p of parts) {
    const k = p.indexOf(':');
    if (k < 0) continue;
    let name = p.slice(0, k).trim(), v = p.slice(k + 1).trim(), imp = '';
    if (!name || !v) continue;
    if (!name.startsWith('--')) name = name.toLowerCase();
    const m = /\s*!\s*important$/i.exec(v);
    if (m) { v = v.slice(0, m.index); imp = 'important'; }
    map.delete(name);
    map.set(name, [v, imp]);
  }
  return map;
};
const SIDES = ['top', 'right', 'bottom', 'left'];
const expandBox = (m, p, fmt) => {
  const vals = SIDES.map(s => m.get(fmt(s)));
  if (vals.some(v => !v)) return '';
  const [t, r, b, l] = vals.map(v => v[0]);
  return l !== r ? `${t} ${r} ${b} ${l}` : t !== b ? `${t} ${r} ${b}` : t !== r ? `${t} ${r}` : t;
};
class CSSStyleDeclaration {
  getPropertyValue(p) { return styleGet(this, kebab(str(p))); }
  getPropertyPriority(p) { const e = this[SD].map().get(kebab(str(p))); return e ? e[1] : ''; }
  setProperty(p, v, imp) { this[SD].set(kebab(str(p)), v === null ? '' : str(v), imp ? 'important' : ''); }
  removeProperty(p) { const k = kebab(str(p)); const old = styleGet(this, k); this[SD].set(k, '', ''); return old; }
  item(i) { return [...this[SD].map().keys()][i] || ''; }
  get length() { return this[SD].map().size; }
  get cssText() { return this[SD].text(); }
  set cssText(v) { this[SD].setText(str(v)); }
  get parentRule() { return null; }
}
const SD = Symbol('style data');
tag(CSSStyleDeclaration, 'CSSStyleDeclaration');
const styleGet = (s, p) => {
  const m = s[SD].map();
  const e = m.get(p);
  if (e) return e[0];
  if (p === 'margin' || p === 'padding') return expandBox(m, p, x => p + '-' + x);
  return '';
};
const styleProxy = {
  get(t, k, r) {
    if (typeof k === 'symbol' || k in t) return Reflect.get(t, k, t);
    if (/^\d+$/.test(k)) return t.item(+k);
    return t.getPropertyValue(k);
  },
  set(t, k, v) {
    if (k === 'cssText') { t.cssText = v; return true; }
    t.setProperty(k, v === null || v === undefined ? '' : v);
    return true;
  },
  has(t, k) { return typeof k === 'symbol' ? k in t : true; },
  ownKeys(t) { return t[SD].map ? [...t[SD].map().keys()].map((_, i) => String(i)) : []; },
  getOwnPropertyDescriptor(t, k) { return typeof k === 'string' && /^\d+$/.test(k) ? { value: t.item(+k), enumerable: true, configurable: true, writable: true } : undefined; },
};
const makeStyle = data => { const s = Object.create(CSSStyleDeclaration.prototype); hide(s, SD, data); return new Proxy(s, styleProxy); };
const inlineStyle = el => {
  let src = null, map = new Map();
  const load = () => { const a = $.attr(el, 'style') || ''; if (a !== src) { src = a; map = parseDecls(a); } return map; };
  const text = () => [...load()].map(([k, v]) => `${k}: ${v[0]}${v[1] ? ' !important' : ''};`).join(' ');
  return makeStyle({
    map: load, text,
    setText(v) { map = parseDecls(v); src = null; const t = [...map].map(([k, x]) => `${k}: ${x[0]}${x[1] ? ' !important' : ''};`).join(' '); src = t; el.setAttribute('style', t); },
    set(p, v, imp) {
      load();
      if (v === '') { if (!map.has(p)) return; map.delete(p); }
      else {
        if (!p.startsWith('--') && !$.supports(p, v)) return;
        if (map.has(p)) map.set(p, [v.trim(), imp]); else map.set(p, [v.trim(), imp]);
      }
      const t = [...map].map(([k, x]) => `${k}: ${x[0]}${x[1] ? ' !important' : ''};`).join(' ');
      src = t;
      el.setAttribute('style', t);
    },
  });
};

// --------------------------------------------------------------- Element
const CACHE = Symbol('cache');
const cached = (el, key, make) => { const c = el[CACHE] || hide(el, CACHE, {}); return c[key] || (c[key] = make()); };
class Element extends Node {
  get tagName() { const n = $.name(this); return $.ns(this) === 0 ? n.toUpperCase() : n; }
  get localName() { return $.name(this); }
  get namespaceURI() { return NS[$.ns(this)]; }
  get prefix() { return null; }
  get id() { return $.attr(this, 'id') || ''; }
  set id(v) { this.setAttribute('id', v); }
  get className() { return $.attr(this, 'class') || ''; }
  set className(v) { this.setAttribute('class', v); }
  get classList() { return cached(this, 'classList', () => new DOMTokenList(this, 'class')); }
  set classList(v) { this.className = v; }
  get part() { return cached(this, 'part', () => new DOMTokenList(this, 'part')); }
  get slot() { return $.attr(this, 'slot') || ''; }
  set slot(v) { this.setAttribute('slot', v); }
  get attributes() { return Object.setPrototypeOf($.attrNames(this).map(n => new Attr(this, n)), NamedNodeMap.prototype); }
  getAttributeNames() { return $.attrNames(this); }
  hasAttributes() { return $.attrNames(this).length > 0; }
  getAttribute(n) { return $.attr(this, $.ns(this) === 0 ? lc(n) : str(n)); }
  hasAttribute(n) { return $.attr(this, $.ns(this) === 0 ? lc(n) : str(n)) !== null; }
  setAttribute(n, v) {
    n = $.ns(this) === 0 ? lc(n) : str(n);
    if (n === '' || /[\s=>\/]/.test(n)) fail('InvalidCharacterError', `Failed to execute 'setAttribute' on 'Element': '${n}' is not a valid attribute name.`);
    v = str(v);
    const old = observers.length || this[UP] ? $.attr(this, n) : null;
    $.setAttr(this, n, v);
    attrChanged(this, n, old, v);
  }
  removeAttribute(n) {
    n = $.ns(this) === 0 ? lc(n) : str(n);
    const old = $.attr(this, n);
    if (old === null) return;
    $.delAttr(this, n);
    attrChanged(this, n, old, null);
  }
  toggleAttribute(n, force) { if (this.hasAttribute(n)) { if (force === true) return true; this.removeAttribute(n); return false; } if (force === false) return false; this.setAttribute(n, ''); return true; }
  getAttributeNS(ns, n) { return this.getAttribute(n); }
  setAttributeNS(ns, n, v) { this.setAttribute(n, v); }
  hasAttributeNS(ns, n) { return this.hasAttribute(n); }
  removeAttributeNS(ns, n) { this.removeAttribute(n); }
  getAttributeNode(n) { return this.hasAttribute(n) ? new Attr(this, lc(n)) : null; }
  setAttributeNode(a) { this.setAttribute(a.name, a.value); return null; }
  get innerHTML() { return $.html(this, false); }
  set innerHTML(v) { setHTML(this, this, v); }
  get outerHTML() { return $.html(this, true); }
  set outerHTML(v) { const p = $.parent(this); if (!p) return; const f = fragmentFrom($.kind(p) === 1 ? p : null, str(v)); const next = $.next(this); removeNode(this); insertNode(p, f, next); }
  getHTML() { return $.html(this, false); }
  setHTMLUnsafe(v) { this.innerHTML = v; }
  insertAdjacentElement(where, el) {
    switch (lc(where)) {
      case 'beforebegin': if (!$.parent(this)) return null; return insertNode($.parent(this), el, this);
      case 'afterbegin': return insertNode(this, el, $.first(this));
      case 'beforeend': return insertNode(this, el, null);
      case 'afterend': if (!$.parent(this)) return null; return insertNode($.parent(this), el, $.next(this));
    }
    fail('SyntaxError', `The value provided ('${where}') is not one of 'beforebegin', 'afterbegin', 'beforeend', or 'afterend'.`);
  }
  insertAdjacentHTML(where, html) { const w = lc(where); const ctx = w === 'beforebegin' || w === 'afterend' ? $.parent(this) : this; this.insertAdjacentElement(where, fragmentFrom(ctx, str(html))); }
  insertAdjacentText(where, t) { this.insertAdjacentElement(where, G.document.createTextNode(str(t))); }
  matches(s) { const r = $.matches(this, str(s)); if (r === undefined) fail('SyntaxError', `Failed to execute 'matches' on 'Element': '${s}' is not a valid selector.`); return r; }
  webkitMatchesSelector(s) { return this.matches(s); }
  closest(s) { const r = $.closest(this, str(s)); if (r === undefined) fail('SyntaxError', `Failed to execute 'closest' on 'Element': '${s}' is not a valid selector.`); return r; }
  getElementsByTagName(n) { return collection(n === '*' ? $.query(this, '*', true) : $.query(this, CSS.escape(str(n)), true)); }
  getElementsByTagNameNS(ns, n) { return this.getElementsByTagName(n); }
  getElementsByClassName(n) { const c = str(n).split(/\s+/).filter(Boolean); return collection(c.length ? $.query(this, c.map(x => '.' + CSS.escape(x)).join(''), true) : []); }
  get shadowRoot() { const r = $.shadow(this, false); return r && this[SMODE] !== 'closed' ? r : null; }
  attachShadow(init) { if ($.shadow(this, false)) fail('NotSupportedError', "Failed to execute 'attachShadow' on 'Element': Shadow root cannot be created on a host which already hosts a shadow tree."); hide(this, SMODE, (init && init.mode) || 'open'); return $.shadow(this, true); }
  get assignedSlot() { return slotFor(this); }
  getBoundingClientRect() { const r = $.rect(this); return new DOMRect(r[0], r[1], r[2], r[3]); }
  getClientRects() { const l = $.rects(this).map(r => new DOMRect(r[0], r[1], r[2], r[3])); return Object.setPrototypeOf(l, DOMRectList.prototype); }
  get clientWidth() { return Math.round($.metrics(this)[0]); }
  get clientHeight() { return Math.round($.metrics(this)[1]); }
  get clientTop() { return Math.round($.metrics(this)[2]); }
  get clientLeft() { return Math.round($.metrics(this)[3]); }
  get scrollWidth() { return Math.round($.metrics(this)[4]); }
  get scrollHeight() { return Math.round($.metrics(this)[5]); }
  get scrollTop() { return $.metrics(this)[6]; }
  set scrollTop(v) { K.scroll(this, this.scrollLeft, +v || 0); }
  get scrollLeft() { return $.metrics(this)[7]; }
  set scrollLeft(v) { K.scroll(this, +v || 0, this.scrollTop); }
  scrollTo(x, y) { const o = typeof x === 'object' && x ? x : { left: x, top: y }; K.scroll(this, o.left === undefined ? this.scrollLeft : +o.left, o.top === undefined ? this.scrollTop : +o.top); }
  scroll(x, y) { this.scrollTo(x, y); }
  scrollBy(x, y) { const o = typeof x === 'object' && x ? x : { left: x, top: y }; K.scroll(this, this.scrollLeft + (+o.left || 0), this.scrollTop + (+o.top || 0)); }
  scrollIntoView(opts) { K.reveal(this, opts); }
  scrollIntoViewIfNeeded() { K.reveal(this, { block: 'center', inline: 'center', ifNeeded: true }); }
  checkVisibility(o) { if (!$.connected(this)) return false; if (!$.rects(this).length) return false; return !(o && (o.checkVisibilityCSS || o.visibilityProperty)) || $.style(this, 'visibility') === 'visible'; }
  animate() { return { cancel() {}, finish() {}, play() {}, pause() {}, finished: Promise.resolve(), playState: 'finished', addEventListener() {}, onfinish: null }; }
  getAnimations() { return []; }
  setPointerCapture() {} releasePointerCapture() {} hasPointerCapture() { return false; }
  requestFullscreen() { return Promise.reject(new TypeError('fullscreen is not supported')); }
  computedStyleMap() { const el = this; return { get(p) { return $.style(el, p); } }; }
}
mixin(Element, ParentNode);
mixin(Element, ChildNode);
tag(Element, 'Element');
const slotFor = n => {
  const p = $.parent(n);
  const sr = p && $.kind(p) === 1 ? $.shadow(p, false) : null;
  if (!sr) return null;
  const name = $.kind(n) === 1 ? $.attr(n, 'slot') || '' : '';
  for (const s of $.query(sr, 'slot', true)) if (($.attr(s, 'name') || '') === name) return s;
  return null;
};
const attrChanged = (el, n, old, v) => {
  if (observers.length) record('attributes', el, { name: n, old });
  const t = $.name(el);
  if (t === 'input' && n === 'checked') { const s = $.state(el); if (!(s & 2)) $.setState(el, v === null ? s & ~1 : s | 1); }
  else if (t === 'option' && n === 'selected') { const s = $.state(el); if (!(s & 8)) $.setState(el, v === null ? s & ~4 : s | 4); }
  else if (t === 'img' && (n === 'src' || n === 'srcset')) K.image(el);
  else if ((t === 'iframe' || t === 'frame') && (n === 'src' || n === 'srcdoc')) K.frameChanged(el);
  else if (t === 'script' && n === 'src' && v !== null) K.script(el);
  else if (t === 'link' && (n === 'href' || n === 'rel')) K.link(el);
  if (el[UP] && typeof el.attributeChangedCallback === 'function') {
    const def = customs.get(customName(el));
    if (def && def.observed.includes(n)) guarded(() => el.attributeChangedCallback(n, old, v, null));
  }
};

// ------------------------------------------------------- custom elements
const customs = new Map(), ctorNames = new Map(), waiting = new Map();
let upgrading = [];
const upgrade = (el, connected) => {
  const def = customs.get(customName(el));
  if (!def) return;
  if (!el[UP]) {
    hide(el, UP, true);
    Object.setPrototypeOf(el, def.ctor.prototype);
    upgrading.push(el);
    try { new def.ctor(); } catch (e) { report(e); } finally { const i = upgrading.indexOf(el); if (i >= 0) upgrading.splice(i, 1); }
    if (typeof el.attributeChangedCallback === 'function') for (const n of $.attrNames(el)) if (def.observed.includes(n)) guarded(() => el.attributeChangedCallback(n, null, $.attr(el, n), null));
  }
  if (connected && $.connected(el) && typeof el.connectedCallback === 'function') guarded(() => el.connectedCallback());
};
const upgradeTree = root => {
  const k = $.kind(root);
  const list = k === 1 ? [root, ...$.query(root, '*', true)] : k === 11 || k === 9 ? $.query(root, '*', true) : [];
  for (const el of list) if (customs.has(customName(el)) && !el[UP]) upgrade(el, false);
};
class CustomElementRegistry {
  define(name, ctor, opts) {
    name = str(name);
    if (!/^[a-z][^A-Z\s]*-[^A-Z\s]*$/.test(name)) fail('SyntaxError', `Failed to execute 'define' on 'CustomElementRegistry': "${name}" is not a valid custom element name`);
    if (customs.has(name)) fail('NotSupportedError', `Failed to execute 'define' on 'CustomElementRegistry': the name "${name}" has already been used with this registry`);
    const observed = ctor.observedAttributes ? [...ctor.observedAttributes] : [];
    customs.set(name, { ctor, observed });
    ctorNames.set(ctor, opts && opts.extends ? { tag: opts.extends, is: name } : { tag: name });
    if (!(opts && opts.extends)) $.proto(name, ctor.prototype);
    const sel = opts && opts.extends ? `${opts.extends}[is="${name}"]` : CSS.escape(name);
    const visit = root => { for (const el of $.query(root, sel, true)) upgrade(el, true); for (const el of $.query(root, '*', true)) { const s = $.shadow(el, false); if (s) visit(s); } };
    visit(G.document);
    const w = waiting.get(name);
    if (w) { waiting.delete(name); w.resolve(ctor); }
  }
  get(name) { const d = customs.get(str(name)); return d && d.ctor; }
  getName(ctor) { const d = ctorNames.get(ctor); return d ? d.is || d.tag : null; }
  whenDefined(name) { if (customs.has(name)) return Promise.resolve(customs.get(name).ctor); let w = waiting.get(name); if (!w) { w = {}; w.promise = new Promise(r => w.resolve = r); waiting.set(name, w); } return w.promise; }
  upgrade(root) { upgradeTree(root); }
}
tag(CustomElementRegistry, 'CustomElementRegistry');

class HTMLElement extends Element {
  constructor() {
    const t = new.target;
    for (let i = upgrading.length - 1; i >= 0; i--) if (Object.getPrototypeOf(upgrading[i]) === t.prototype) return upgrading.splice(i, 1)[0];
    const d = ctorNames.get(t);
    if (!d) throw new TypeError('Illegal constructor');
    const el = $.create(1, d.tag);
    if (d.is) $.setAttr(el, 'is', d.is);
    hide(el, UP, true);
    return Object.setPrototypeOf(el, t.prototype);
  }
  get style() { return cached(this, 'style', () => inlineStyle(this)); }
  set style(v) { this.style.cssText = v; }
  get dataset() {
    return cached(this, 'dataset', () => {
      const name = k => 'data-' + k.replace(/[A-Z]/g, c => '-' + c.toLowerCase());
      return new Proxy(Object.create(DOMStringMap.prototype), {
        get: (t, k) => { if (typeof k === 'symbol') return t[k]; const v = $.attr(this, name(k)); return v === null ? t[k] : v; },
        set: (t, k, v) => { this.setAttribute(name(k), v); return true; },
        has: (t, k) => typeof k === 'string' && $.attr(this, name(k)) !== null,
        deleteProperty: (t, k) => { this.removeAttribute(name(k)); return true; },
        ownKeys: () => $.attrNames(this).filter(n => n.startsWith('data-')).map(n => n.slice(5).replace(/-([a-z])/g, (m, c) => c.toUpperCase())),
        getOwnPropertyDescriptor: (t, k) => { const v = typeof k === 'string' ? $.attr(this, name(k)) : null; return v === null ? undefined : { value: v, writable: true, enumerable: true, configurable: true }; },
      });
    });
  }
  get innerText() { return $.connected(this) ? $.innerText(this) : $.text(this); }
  set innerText(v) {
    const f = $.create(11);
    str(v === null ? '' : v).split(/\r\n|\r|\n/).forEach((l, i) => { if (i) rawInsert(f, $.create(1, 'br'), null); if (l) rawInsert(f, G.document.createTextNode(l), null); });
    replaceAll(this, f);
  }
  get outerText() { return this.innerText; }
  get hidden() { return this.hasAttribute('hidden'); }
  set hidden(v) { this.toggleAttribute('hidden', !!v); }
  get tabIndex() { const v = parseInt($.attr(this, 'tabindex')); return Number.isNaN(v) ? (K.naturallyFocusable(this) ? 0 : -1) : v; }
  set tabIndex(v) { this.setAttribute('tabindex', v); }
  get contentEditable() { return $.attr(this, 'contenteditable') === null ? 'inherit' : $.attr(this, 'contenteditable') || 'true'; }
  set contentEditable(v) { if (v === 'inherit') this.removeAttribute('contenteditable'); else this.setAttribute('contenteditable', v); }
  get isContentEditable() { let e = this; while (e && $.kind(e) === 1) { const v = $.attr(e, 'contenteditable'); if (v !== null) return v !== 'false'; e = $.parent(e); } return !!G.document && G.document.designMode === 'on'; }
  get draggable() { return $.attr(this, 'draggable') === 'true'; }
  set draggable(v) { this.setAttribute('draggable', !!v); }
  get offsetWidth() { return Math.round($.rect(this)[2]); }
  get offsetHeight() { return Math.round($.rect(this)[3]); }
  get offsetParent() { if (!$.rects(this).length || $.name(this) === 'body' || $.style(this, 'position') === 'fixed') return null; let p = this.parentElement; while (p) { if ($.name(p) === 'body' || $.style(p, 'position') !== 'static' || ['td', 'th', 'table'].includes($.name(p))) return p; p = p.parentElement; } return null; }
  get offsetTop() { const p = this.offsetParent; return Math.round($.rect(this)[1] - (p ? $.rect(p)[1] + p.clientTop : -G.scrollY)); }
  get offsetLeft() { const p = this.offsetParent; return Math.round($.rect(this)[0] - (p ? $.rect(p)[0] + p.clientLeft : -G.scrollX)); }
  click() { if (!$.disabled(this)) K.click(this, new PointerEvent('click', { bubbles: true, cancelable: true, composed: true, view: G, detail: 0 }), true); }
  focus(opts) { K.focus(this, opts); }
  blur() { if ($.focus() === this) K.focus(null); }
  showPopover() { this.setAttribute('popover-open', ''); } hidePopover() { this.removeAttribute('popover-open'); }
  attachInternals() { return { setFormValue() {}, setValidity() {}, states: new Set(), shadowRoot: $.shadow(this, false), form: null, checkValidity() { return true; } }; }
}
tag(HTMLElement, 'HTMLElement');
class DOMStringMap {}
tag(DOMStringMap, 'DOMStringMap');
onHandlers(Element.prototype, ON);

// Reflected attributes: property -> attribute, by type.
const reflect = (C, props) => {
  for (const spec of props.split(' ')) {
    let [prop, type = 's', attr] = spec.split(':');
    attr = attr || prop.toLowerCase();
    let get, set;
    if (type === 'b') { get = function () { return $.attr(this, attr) !== null; }; set = function (v) { this.toggleAttribute(attr, !!v); }; }
    else if (type === 'n') { get = function () { const n = parseInt($.attr(this, attr)); return Number.isNaN(n) ? 0 : n; }; set = function (v) { this.setAttribute(attr, Math.trunc(+v) || 0); }; }
    else if (type === 'u') { get = function () { const v = $.attr(this, attr); if (v === null) return ''; try { return new URL(v, K.baseURL()).href; } catch { return v; } }; set = function (v) { this.setAttribute(attr, v); }; }
    else { get = function () { return $.attr(this, attr) || ''; }; set = function (v) { this.setAttribute(attr, v); }; }
    Object.defineProperty(C.prototype, prop, { get, set, configurable: true, enumerable: true });
  }
};
reflect(HTMLElement, 'title lang dir accessKey inert:b autofocus:b nonce inputMode enterKeyHint popover autocapitalize');
reflect(Element, ['role', ...'atomic busy checked colcount colindex current description disabled expanded haspopup hidden invalid keyshortcuts label level live modal multiline multiselectable orientation placeholder posinset pressed readonly required roledescription rowcount rowindex selected setsize sort valuemax valuemin valuenow valuetext'.split(' ').map(a => `aria${a[0].toUpperCase()}${a.slice(1)}:s:aria-${a}`)].join(' '));
for (const p of ['ariaChecked', 'ariaExpanded', 'ariaLabel', 'role']) { const d = Object.getOwnPropertyDescriptor(Element.prototype, p); const a = p === 'role' ? 'role' : 'aria-' + p.slice(4).toLowerCase(); Object.defineProperty(Element.prototype, p, { ...d, get() { return $.attr(this, a); } }); }

class SVGElement extends Element {
  get style() { return cached(this, 'style', () => inlineStyle(this)); }
  get dataset() { return {}; }
  get className() { const v = $.attr(this, 'class') || ''; return { baseVal: v, animVal: v, toString() { return v; } }; }
  get ownerSVGElement() { let p = this.parentElement; while (p && $.name(p) !== 'svg') p = p.parentElement; return p; }
  get tabIndex() { return -1; }
  focus() { K.focus(this); } blur() {}
  getBBox() { const r = this.getBoundingClientRect(); return new DOMRect(0, 0, r.width, r.height); }
}
tag(SVGElement, 'SVGElement');
tag(class SVGSVGElement extends SVGElement {}, 'SVGSVGElement');
tag(class SVGGraphicsElement extends SVGElement {}, 'SVGGraphicsElement');

class DOMRectReadOnly {
  constructor(x = 0, y = 0, w = 0, h = 0) { this.x = x; this.y = y; this.width = w; this.height = h; }
  get left() { return Math.min(this.x, this.x + this.width); } get right() { return Math.max(this.x, this.x + this.width); }
  get top() { return Math.min(this.y, this.y + this.height); } get bottom() { return Math.max(this.y, this.y + this.height); }
  toJSON() { const { x, y, width, height, top, right, bottom, left } = this; return { x, y, width, height, top, right, bottom, left }; }
  static fromRect(r) { return new this(r.x, r.y, r.width, r.height); }
}
tag(DOMRectReadOnly, 'DOMRectReadOnly');
class DOMRect extends DOMRectReadOnly {}
tag(DOMRect, 'DOMRect');
class DOMRectList { item(i) { return this[i] || null; } get [Symbol.iterator]() { return Array.prototype[Symbol.iterator]; } }
tag(DOMRectList, 'DOMRectList');
