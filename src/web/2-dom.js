// ------------------------------------------------------------- namespaces
const NS = ['http://www.w3.org/1999/xhtml', 'http://www.w3.org/2000/svg', 'http://www.w3.org/1998/Math/MathML', null, 'http://www.w3.org/1999/xlink', 'http://www.w3.org/XML/1998/namespace', 'http://www.w3.org/2000/xmlns/'];
const XMLNS = NS[6];
const nsIndex = u => { let i = NS.indexOf(u); if (i < 0) NS[i = $.nsIndex(u)] = u; return i; };
// An attribute's namespace is numbered apart: none is 0, XHTML 3.
const attrNs = u => (u === null ? 0 : u === NS[0] ? 3 : nsIndex(u));
const attrNsURI = i => (i === 0 ? null : i === 3 ? NS[0] : NS[i]);
const nsArg = u => (u === null || u === undefined ? null : str(u) || null);
const badChar = what => fail('InvalidCharacterError', what);
const okAttrName = $.validAttrName;
const okElementName = n => (/^[A-Za-z]/.test(n) ? !/[\t\n\f\r \0\/>]/.test(n) : /^[:_\u0080-￿][A-Za-z0-9\-.:_\u0080-￿]*$/.test(n));
const okPrefix = n => n !== '' && !/[\t\n\f\r \0\/>]/.test(n);
// Validate and extract: [namespace, prefix, local name].
const extract = (ns, qn, element) => {
  ns = nsArg(ns);
  qn = str(qn);
  let prefix = null, local = qn;
  const i = qn.indexOf(':');
  if (i >= 0) { prefix = qn.slice(0, i); local = qn.slice(i + 1); if (!okPrefix(prefix)) badChar(`'${qn}' is not a valid qualified name.`); }
  if (!(element ? okElementName(local) : okAttrName(local))) badChar(`The qualified name provided ('${qn}') contains an invalid name.`);
  if ((prefix !== null && ns === null) || (prefix === 'xml' && ns !== NS[5]) || ((qn === 'xmlns' || prefix === 'xmlns') !== (ns === XMLNS))) fail('NamespaceError', `The namespace URI provided ('${ns}') is not valid for the qualified name provided ('${qn}').`);
  return [ns, prefix, local];
};
// The nodes in a same-origin frame can be edited, cloned and observed
// through the DOM methods of any other window sharing its tree.
// Keep the cross-realm brands on the existing treeState link. Additional
// direct references to parent objects would prevent frame seed reuse.
const treeState = K.treeState = embedder?.treeState || {
  ranges: [], iterators: [], editLog: null, liveBrands: new WeakMap(), implementations: new WeakMap(),
};
const PREFIX = $.symbol('prefix');

// -------------------------------------------------------------- documents
// A document other than the page's own notes what it is; a detached tree of
// such a document notes which at its root.
const DOC = $.symbol('document'), OWNER = $.symbol('owner document'), THOST = $.symbol('template'), REALM_WIN = $.symbol('realm window');
const peerRealm = t => K.realms && t && t[REALM_WIN] && t[REALM_WIN] !== G ? t[REALM_WIN] : null;
const HOME_DOC = $.symbol('node realm document');
const docOf = n => {
  if ($.kind(n) === 2) { const o = n[AOWNER]; if (o) return docOf(o); return n[OWNER] || G.document; }
  if (!K.docs && !K.realms) return G.document;
  let inert = false;
  for (;;) {
    const r = $.root(n);
    const kind = $.kind(r);
    // Follow the template itself so adoption also updates the document
    // of existing descendants, including nested templates and shadow trees.
    if (kind === 11 && r[THOST] && !r[OWNER]) { inert = true; n = r[THOST]; continue; }
    const host = kind === 11 && $.hostOf(r);
    if (host) { n = host; continue; }
    const doc = kind === 9 ? r : r[OWNER] || (K.realms && r[HOME_DOC]) || G.document;
    return inert ? K.templateOwner(doc) : doc;
  }
};
const isXML = d => (d[DOC] ? !!d[DOC].xml : d === G.document ? !!K.mainXML : /^(text\/xml|application\/xml|[^;]*\+xml)$/i.test(d.contentType || ''));
const XML_OWNER = 32768; // NS_XML_DOC, independent of :tool-form-active.
const markXML = (n, d) => {
  const state = $.state(n), next = isXML(d) ? state | XML_OWNER : state & ~XML_OWNER;
  if (state !== next) $.setState(n,next);
};
const own2 = (n, d) => {
  if (d !== G.document) hide(n, OWNER, d);
  if (K.xmlDocs && isXML(d)) $.setState(n, $.state(n) | XML_OWNER);
  return n;
};
const newDocument = (proto, info) => {
  domWatch[4] = true; K.docs = true;
  const d = $.create(9);
  if (info.xml) { K.xmlDocs = true; $.setState(d,XML_OWNER); }
  Object.setPrototypeOf(d, proto);
  hide(d, DOC, info);
  if (K.located) K.located(d);
  return d;
};
// Does an element go by HTML's rules for names?
const htmlNames = n => $.ns(n) === 0 && !(K.xmlDocs && isXML(docOf(n)));
const textIn = (d, s) => { const t = $.create(3); if (s !== '') $.setData(t, s); return d === G.document ? t : own2(t, d); };
const fragmentIn = d => own2($.create(11), d);

// ------------------------------------------------------------------ nodes
const rawInsert = (parent, node, before) => $.insert(parent, node, before);
const toFragment = (parent, items) => {
  const d = docOf(parent);
  const list = items.map(x => ($.isNode(x) ? x : textIn(d, str(x))));
  if (list.length === 1) return list[0];
  const f = fragmentIn(d);
  for (const n of list) insertNode(f, n, null);
  return f;
};
const hierarchy = why => fail('HierarchyRequestError', "Failed to execute 'insertBefore' on 'Node': " + (why || 'This node type does not support this method.'));
const hostIncludes = (a, b) => { for (;;) { if ($.contains(a, b)) return true; const r = $.root(b), h = $.kind(r) === 11 ? $.hostOf(r) || r[THOST] : null; if (!h) return false; b = h; } };
const typeAfter = n => { for (n = n && $.next(n); n; n = $.next(n)) if ($.kind(n) === 10) return true; return false; };
const elementBefore = n => { for (n = n && $.prev(n); n; n = $.prev(n)) if ($.kind(n) === 1) return true; return false; };
// May node go into parent before child (or, replacing, instead of it)?
const mayInsert = (parent, node, child, replacing) => {
  const pk = $.kind(parent), nk = $.kind(node);
  if (pk !== 1 && pk !== 9 && pk !== 11) hierarchy();
  if ((nk === 1 || nk === 11) && hostIncludes(node, parent)) hierarchy('The new child element contains the parent.');
  if (child && $.parent(child) !== parent) fail('NotFoundError', "Failed to execute 'insertBefore' on 'Node': The node before which the new node is to be inserted is not a child of this node.");
  if (nk === 9 || nk === 2 || (nk === 10 && pk !== 9) || ((nk === 3 || nk === 4) && pk === 9)) hierarchy(`Nodes of type '${node.nodeName}' may not be inserted inside nodes of type '${parent.nodeName}'.`);
  if (pk !== 9) return;
  const els = replacing === 'all' ? [] : $.kids(parent, true).filter(c => !replacing || c !== child);
  const elementOk = () => { if (els.length || (!replacing && child && $.kind(child) === 10) || (replacing !== 'all' && typeAfter(child))) hierarchy('Only one element on document allowed.'); };
  if (nk === 11) {
    const kids = $.kids(node, false), n = kids.filter(c => $.kind(c) === 1).length;
    if (n > 1 || kids.some(c => $.kind(c) === 3 || $.kind(c) === 4)) hierarchy('Only one element on document allowed.');
    if (replacing === 'all') {
      let seenEl = false, dt = 0;
      for (const c of kids) {
        if ($.kind(c) === 1) seenEl = true;
        else if ($.kind(c) === 10) { if (++dt > 1 || seenEl) hierarchy('Only one doctype on document allowed.'); }
      }
    }
    if (n === 1) elementOk();
  } else if (nk === 1) elementOk();
  else if (nk === 10) {
    if (replacing !== 'all' && ($.kids(parent, false).some(c => $.kind(c) === 10 && !(replacing && c === child)) || elementBefore(child) || (!child && els.length))) hierarchy('Only one doctype on document allowed.');
  }
};
// Only active during an editing transaction. A removed subtree can
// still be changed by the command before it rejoins the document.
const inEdit = node => $.contains(treeState.editLog.host, node) ||
  (treeState.editLog.removed.size && treeState.editLog.removed.has($.root(node)));
// Insert with DOM semantics: adoption, fragments, records and insertion steps.
const simpleTree = () => !treeState.editLog && !observers.length && !K.shadows && !K.docs && !K.realms && !K.scoped &&
  !ranges.length && !iterators.length && !customs.size;
const simpleAppend = (parent, node) => simpleTree() && $.name(node) !== 'audio' && $.name(node) !== 'video' && $.tryAppend(parent, node);
const insertNode = (parent, node, before) => {
  if (before === null && simpleAppend(parent, node)) return node;
  mayInsert(parent, node, before, false);
  if (before === node) before = $.next(node);
  return insertInto(parent, node, before, false);
};
const insertInto = (parent, node, before, quiet, moving = false) => {
  const frag = $.kind(node) === 11;
  const list = frag ? $.kids(node, false) : [node];
  if (!list.length) return node;
  // A node arriving from another realm can bring its own shadow trees
  // even when nothing in this realm has called attachShadow yet.
  const from = K.docs || K.realms ? docOf(node) : null;
  const batch = watchCustom() ? [] : null;
  if (frag) {
    if (ranges.length || iterators.length) for (const c of list) rangesRemove(c, node);
    if (observers.length) record('childList', node, { removed: nodeList(list) });
    if (batch && $.connected(node)) for (const c of list) disconnectCustom(c, batch, false);
  } else if ($.parent(node)) removeNode(node, false, batch, moving);
  if (ranges.length && before) rangesInsert(parent, indexOf(before), list.length);
  const prev = observers.length && !quiet ? (before ? $.prev(before) : $.last(parent)) : null;
  if (treeState.editLog) {
    const inside = inEdit(parent);
    for (const child of list) if (inside || treeState.editLog.removed.has(child)) {
      treeState.editLog.changes.push({ target: parent, child, add: true, next: before });
    }
  }
  for (const c of list) rawInsert(parent, c, before);
  if (observers.length && !quiet) record('childList', parent, { added: nodeList(list), prev, next: before });
  if (K.shadows) slotsAfterInsert(parent, list);
  if (from && from !== docOf(parent)) for (const c of list) {
    clearForeignSheets(c,docOf(parent));
    if (batch) for (const el of customTree(c)) ceQueue(batch, el, 'adoptedCallback', [from, docOf(parent)]);
  }
  const name = $.kind(parent) === 1 ? $.name(parent) : '';
  if (name === 'video' || name === 'audio') {
    K.syncTextTracks(parent);
    if (list.some(c => $.kind(c) === 1 && $.name(c) === 'source')) K.media(parent);
  }
  if (name === 'picture') {
    for (const c of list) {
      if ($.kind(c) !== 1) continue;
      const cn = $.name(c);
      if (cn === 'img') K.image(c, true);
      else if (cn === 'source') for (let s = $.next(c); s; s = $.next(s)) if ($.kind(s) === 1 && $.name(s) === 'img') K.image(s, true);
    }
  }
  if (name === 'script' && $.connected(parent)) K.script(parent);
  else if (name === 'style' && $.connected(parent)) K.style(parent);
  if ($.connected(parent)) inserted(list,batch,moving);
  else if (batch) {
    if (faceReactions) for (const c of list) for (const el of customTree(c)) ceFormState(batch, el);
    if (faceReactions && list.some(isFormLegend)) ceFieldset(batch, parent);
    ceFlush(batch);
  }
  return node;
};
const removeNode = (node, quiet, batch, moving = false) => {
  const parent = $.parent(node);
  if (!parent) return;
  const was = K.docs || K.realms ? docOf(node) : null;
  const nk = $.kind(node), pk = $.kind(parent), pn = pk === 1 ? $.name(parent) : '';
  const wasConnected = nk === 1 && $.connected(node);
  const prev = observers.length ? $.prev(node) : null, next = observers.length ? $.next(node) : null;
  const nextPic = pn === 'picture' && nk === 1 && $.name(node) === 'source' ? $.next(node) : null;
  const act = wasConnected ? $.focus() : null;
  if (act && $.contains(node, act)) $.focus(null);
  if (K.wheelActive) K.wheelNodeRemoved(node);
  if (ranges.length || iterators.length) rangesRemove(node, parent);
  const slot = K.shadows ? slotOf(node) : null;
  if (treeState.editLog && inEdit(parent)) {
    treeState.editLog.changes.push({ target: parent, child: node, add: false, next: $.next(node) });
    treeState.editLog.removed.add(node);
  }
  $.remove(node);
  if (nk === 1 && $.name(node) === 'track' && parent instanceof HTMLMediaElement) K.syncTextTracks(parent);
  if (pn === 'picture') {
    if (nk === 1 && $.name(node) === 'img') K.image(node, true);
    else if (nextPic) for (let s = nextPic; s; s = $.next(s)) if ($.kind(s) === 1 && $.name(s) === 'img') K.image(s, true);
  }
  if (pn === 'textarea' && $.ns(parent) === 0) K.textareaChildrenChanged(parent);
  if (was && K.xmlDocs) markXML(node,was);
  if (was && (was !== G.document || node[OWNER] || (K.realms && !(node instanceof Node)))) hide(node, OWNER, was);
  if (wasConnected) {
    // When a different window performs the removal, the old document
    // still owns the browsing contexts of the removed subtree.
    const movingRoot = moving ? node : null;
    if (was && was !== document) was[FRAMES_GONE]?.(movingRoot);
    else K.framesGone(movingRoot);
    K.topGone();
  }
  if (observers.length) { if (!quiet) record('childList', parent, { removed: nodeList([node]), prev, next }); watchRemoved(node, parent); }
  if (K.shadows) slotsAfterRemove(parent, node, slot);
  if ((wasConnected && watchCustom()) || (faceReactions && nk === 1)) {
    const reactions = batch || [];
    if (wasConnected) disconnectCustom(node, reactions, moving);
    else if (!moving) for (const el of customTree(node)) ceFormState(reactions, el);
    if (faceReactions) {
      if (!moving && isFormLegend(node)) ceFieldset(reactions, parent);
      ceRetargetSubtree(reactions, $.root(parent), node);
    }
    if (!batch) ceFlush(reactions);
  }
};
const inclusive = node => ($.kind(node) === 1 ? [node, ...$.query(node, '*', true)] : []);
const guarded = f => { try { f(); } catch (e) { report(e); } };
// Post-connection steps for an element subtree.
const inserted = (list,batch,moving) => {
  let last = null;
  for (const node of list) {
    if ($.kind(node) !== 1) continue;
    const all = batch || K.shadows ? customTree(node) :
        $.first(node) ? [node, ...$.query(node, 'script,style,link,img,image,video,audio,animate,animateMotion,animateTransform,set,iframe,frame,object,embed,meta,geolocation,usermedia,install,[autofocus],[nonce],form[toolname]', true)] : [node];
    for (const el of all) {
      const n = $.name(el);
      if ($.attr(el,'autofocus')!==null) K.offerAutofocus(el);
      if ($.attr(el,'nonce')) K.hideNonce(el);
      // Scripts run and frames load once the rest is in place.
      if (n === 'script' || n === 'iframe' || n === 'frame' || n === 'object' || (n === 'embed' && K.isEmbedFrame(el))) (last ||= []).push(el);
      else nowIn(el, n);
      if (batch) {
        if (el[UP]) {
          ceQueue(batch, el, moving && el[UP].connectedMoveCallback ? 'connectedMoveCallback' : 'connectedCallback');
          if (faceReactions) ceFormState(batch, el);
        } else if (el[UP] === undefined && (n.includes('-') || $.attr(el,'is'))) ceQueue(batch, el, null);
      }
    }
  }
  if (batch && faceReactions) for (const node of list) {
    const parent = $.parent(node);
    if (!parent) continue;
    if (isFormLegend(node)) ceFieldset(batch, parent);
    ceRetargetSubtree(batch, $.root(parent), node);
  }
  if (last) for (const el of last) if ($.connected(el)) {
    if ($.name(el) === 'script') K.script(el);
    // A live iframe retained by moveBefore already has its document.
    else if (!moving || $.name(el) !== 'iframe' || !K.frameKey(el)) K.frameChanged(el);
  }
  if (batch) ceFlush(batch);
};
const nowIn = (el, n) => {
    if ((n === 'animate' || n === 'animateMotion' || n === 'animateTransform' || n === 'set') && $.ns(el) === 1) svgMount(el);
    else if (isPermissionTag(n)) K.permissionAttached(el);
    else if (n === 'link') K.link(el);
    else if (n === 'meta') K.meta(el);
    else if (n === 'img' || (n === 'embed' && !K.isEmbedFrame(el)) || (n === 'image' && $.ns(el) === 1) || (n === 'input' && lc($.attr(el, 'type') || '') === 'image')) K.image(el);
    else if (n === 'audio' || n === 'video') { K.media(el); if ($.first(el)) K.syncTextTracks(el); if (n === 'video' && $.attr(el, 'poster')) K.image(el); }
    else if (n === 'style') K.style(el);
    else if (n === 'form' && $.attr(el, 'toolname') !== null) K.formToolTouched?.();
};
const customName = el => { const n = $.name(el); return n.includes('-') ? n : $.attr(el, 'is') || n; };
const replaceAll = (parent, node) => {
  if (!$.first(parent)) {
    if (node && !simpleAppend(parent, node)) insertInto(parent, node, null, false);
    return;
  }
  const old = $.kids(parent, false);
  const added = node ? ($.kind(node) === 11 ? $.kids(node, false) : [node]) : [];
  for (const c of old) removeNode(c, true);
  if (node) insertInto(parent, node, null, true);
  if (observers.length) record('childList', parent, { added: nodeList(added), removed: nodeList(old) });
};
const replaceNode = (parent, node, child) => {
  mayInsert(parent, node, child, true);
  let next = $.next(child);
  if (next === node) next = $.next(node);
  if ($.kind(node) !== 11) removeNode(node);
  const prev = $.prev(child), gone = $.parent(child) === parent ? [child] : [];
  const added = $.kind(node) === 11 ? $.kids(node, false) : [node];
  if (gone.length) removeNode(child, true);
  insertInto(parent, node, next, true);
  if (observers.length) record('childList', parent, { added: nodeList(added), removed: nodeList(gone), prev, next });
  return child;
};
const isNode = (n, m, i) => { if (!$.isNode(n)) throw new TypeError(`Failed to execute '${m}' on 'Node': parameter ${i || 1} is not of type 'Node'.`); return n; };
const isNodeOrNull = (n, m, i) => (n === null || n === undefined ? null : isNode(n, m, i));
// Check the receiver before nullable arguments, list caches or conversions
// can return early without consulting the underlying node.
const checkNodeReceiver = n => { if (!$.isNode(n)) throw new TypeError('Illegal invocation'); };

// Disconnected trees are in the order they were first compared in.
let treeSeq = 0;
const TREE = $.symbol('tree');
const apart = (a, b) => { const t = n => { const r = $.kind(n) === 2 ? n : $.root(n); return r[TREE] || hide(r, TREE, ++treeSeq); }; return t(a) < t(b) ? 37 : 35; };
class Node extends EventTarget {
  get [HOME_DOC]() { return G.document; }
  constructor() { illegal(); }
  get nodeType() { return $.kind(this); }
  get nodeName() { const k = $.kind(this); return k === 1 ? this.tagName : k === 2 ? this.name : k === 4 ? '#cdata-section' : $.name(this); }
  get baseURI() {
    const d = docOf(this);
    if (d === G.document) return K.baseURL();
    const own = d.URL === 'about:blank' ? K.baseURL() : d.URL;
    const b = $.query(d, '*|base[href]', true).find(e => $.ns(e) === 0);
    if (b) try { return new URL($.attr(b, 'href'), own).href; } catch {}
    return own;
  }
  get isConnected() { return $.connected(this); }
  get ownerDocument() { return $.kind(this) === 9 ? null : docOf(this); }
  getRootNode(opts = undefined) {
    checkNodeReceiver(this);
    // Converting the dictionary can move this node before the root lookup.
    const composed = opts !== undefined && opts !== null && dictionary(opts, "'getRootNode' on 'Node'").composed;
    let r = $.root(this);
    if (composed) while ($.kind(r) === 11 && $.hostOf(r)) r = $.root($.hostOf(r));
    return r;
  }
  get parentNode() { return $.parent(this); }
  get parentElement() { const p = $.parent(this); return p && $.kind(p) === 1 ? p : null; }
  hasChildNodes() { return $.first(this) !== null; }
  get childNodes() {
    checkNodeReceiver(this);
    return cached(this, 'childNodes', () => liveNodes(() => $.kids(this, false), this));
  }
  get firstChild() { return $.first(this); }
  get lastChild() { return $.last(this); }
  get previousSibling() { return $.prev(this); }
  get nextSibling() { return $.next(this); }
  get nodeValue() { const k = $.kind(this); return k === 2 ? this.value : k === 1 || k === 9 || k === 10 || k === 11 ? null : $.data(this); }
  set nodeValue(v) { const k = $.kind(this); v = v === null ? '' : str(v); if (k === 2) this.value = v; else if (k === 3 || k === 4 || k === 7 || k === 8) replaceData(this, 0, $.data(this).length, v); }
  get textContent() { const k = $.kind(this); return k === 9 || k === 10 ? null : k === 1 || k === 11 ? $.text(this) : this.nodeValue; }
  set textContent(v) {
    const k = $.kind(this);
    v = v === null || v === undefined ? '' : str(v);
    if (k === 1 && simpleTree() && $.name(this) !== 'style' && $.name(this) !== 'script' && $.tryInitialText(this, v)) return;
    if (k === 1 || k === 11) replaceAll(this, v === '' ? null : textIn(docOf(this), v));
    else this.nodeValue = v;
  }
  normalize() {
    let c = $.first(this);
    while (c) {
      const next = $.next(c);
      if ($.kind(c) === 3) {
        if ($.data(c) === '') { removeNode(c); c = next; continue; }
        let more = '', n = next;
        while (n && $.kind(n) === 3) { more += $.data(n); n = $.next(n); }
        if (n !== next) {
          let len = $.data(c).length;
          if (more !== '') replaceData(c, len, 0, more);
          for (let m = $.next(c); m && $.kind(m) === 3; m = $.next(m)) { rangesMerge(m, c, len); len += $.data(m).length; }
          for (let m = $.next(c); m && $.kind(m) === 3; m = $.next(c)) removeNode(m);
        }
        c = n;
        continue;
      }
      if ($.first(c)) c.normalize();
      c = next;
    }
  }
  cloneNode(deep = false) {
    if (isRoot(this)) fail('NotSupportedError', "Failed to execute 'cloneNode' on 'Node': ShadowRoot nodes are not clonable.");
    return cloneNode(this, !!deep, docOf(this));
  }
  isEqualNode(o) {
    checkNodeReceiver(this);
    need(1, arguments, "'isEqualNode' on 'Node'");
    return isNodeOrNull(o, 'isEqualNode') !== null && equalNodes(this, o);
  }
  isSameNode(o) {
    checkNodeReceiver(this);
    need(1, arguments, "'isSameNode' on 'Node'");
    return this === isNodeOrNull(o, 'isSameNode');
  }
  compareDocumentPosition(o) {
    need(1, arguments, "'compareDocumentPosition' on 'Node'");
    isNode(o, 'compareDocumentPosition');
    if (this === o) return 0;
    let a = this, b = o;
    const aa = $.kind(a) === 2, ba = $.kind(b) === 2;
    if (aa) a = this[AOWNER];
    if (ba) b = o[AOWNER];
    if (aa && ba && a && a === b) { for (const x of a.attributes) { if (x === o) return 34; if (x === this) return 36; } }
    if (!a || !b) return apart(this, o);
    if (a === b) return aa ? 10 : 20;
    const r = $.order(a, b);
    if (r === 2) return apart(a, b);
    if (!aa && $.contains(a, b)) return 20;
    if (!ba && $.contains(b, a)) return 10;
    return r < 0 ? 4 : 2;
  }
  contains(o) {
    checkNodeReceiver(this);
    need(1, arguments, "'contains' on 'Node'");
    return isNodeOrNull(o, 'contains') !== null && $.contains(this, o);
  }
  lookupPrefix(ns) {
    checkNodeReceiver(this);
    need(1, arguments, "'lookupPrefix' on 'Node'");
    ns = nsArg(ns);
    if (ns === null) return null;
    for (let e = elementFor(this); e; e = e.parentElement) {
      if (e.namespaceURI === ns && e.prefix !== null) return e.prefix;
      for (const a of attrsOf(e)) if (a.ns === XMLNS && a.name !== 'xmlns' && a.value === ns) return a.local;
    }
    return null;
  }
  lookupNamespaceURI(p) { need(1, arguments, "'lookupNamespaceURI' on 'Node'"); return locateNS(this, p === null || p === undefined || p === '' ? null : str(p)); }
  isDefaultNamespace(ns) { need(1, arguments, "'isDefaultNamespace' on 'Node'"); return locateNS(this, null) === nsArg(ns); }
  insertBefore(n, ref) { need(2, arguments, "'insertBefore' on 'Node'"); return insertNode(this, isNode(n, 'insertBefore'), isNodeOrNull(ref, 'insertBefore', 2)); }
  appendChild(n) { if (n === undefined) needCount(1, $.argumentCount(), "'appendChild' on 'Node'"); return insertNode(this, isNode(n, 'appendChild'), null); }
  replaceChild(n, old) { need(2, arguments, "'replaceChild' on 'Node'"); return replaceNode(this, isNode(n, 'replaceChild'), isNode(old, 'replaceChild', 2)); }
  removeChild(n) {
    checkNodeReceiver(this);
    need(1, arguments, "'removeChild' on 'Node'");
    if ($.parent(isNode(n, 'removeChild')) !== this) fail('NotFoundError', "Failed to execute 'removeChild' on 'Node': The node to be removed is not a child of this node.");
    removeNode(n);
    return n;
  }
}
tag(Node, 'Node');
for (const [k, v] of Object.entries({ ELEMENT_NODE: 1, ATTRIBUTE_NODE: 2, TEXT_NODE: 3, CDATA_SECTION_NODE: 4, ENTITY_REFERENCE_NODE: 5, ENTITY_NODE: 6, PROCESSING_INSTRUCTION_NODE: 7, COMMENT_NODE: 8, DOCUMENT_NODE: 9, DOCUMENT_TYPE_NODE: 10, DOCUMENT_FRAGMENT_NODE: 11, NOTATION_NODE: 12, DOCUMENT_POSITION_DISCONNECTED: 1, DOCUMENT_POSITION_PRECEDING: 2, DOCUMENT_POSITION_FOLLOWING: 4, DOCUMENT_POSITION_CONTAINS: 8, DOCUMENT_POSITION_CONTAINED_BY: 16, DOCUMENT_POSITION_IMPLEMENTATION_SPECIFIC: 32 })) for (const o of [Node, Node.prototype]) Object.defineProperty(o, k, { value: v, enumerable: true });
const isRoot = n => $.kind(n) === 11 && $.hostOf(n) !== null;
// The element whose namespaces a node sees.
const elementFor = n => { const k = $.kind(n); return k === 1 ? n : k === 9 ? n.documentElement : k === 2 ? n[AOWNER] : k === 10 || k === 11 ? null : n.parentElement; };
const locateNS = (n, p) => {
  for (let e = elementFor(n); e; e = e.parentElement) {
    if (p === 'xml') return NS[5];
    if (p === 'xmlns') return XMLNS;
    const ns = e.namespaceURI;
    if (ns !== null && e.prefix === p) return ns;
    for (const a of attrsOf(e)) if (a.ns === XMLNS && (p === null ? a.name === 'xmlns' : a.name !== 'xmlns' && a.local === p)) return a.value || null;
  }
  return null;
};
// A clone for document d.
const cloneNode = (n, deep, d) => {
  if ($.kind(n) === 2) return newAttr(n.name, n.localName, attrNs(n.namespaceURI), n.value, d);
  if ($.kind(n) === 9) {
    const c = newDocument(Object.getPrototypeOf(n), n[DOC] || { xml: false, type: 'text/html', url: K.url });
    if (deep) for (const k of $.kids(n, false)) rawInsert(c, cloneNode(k, true, c), null);
    return c;
  }
  const c = own2($.clone(n, deep),d);
  if (treeState.prefixes || treeState.cloneShadows || treeState.nonces) copyNodeState(n, c, deep, d);
  if (customs.size && d === G.document) upgradeTree(c);
  if (deep && K.hasTracks && d === G.document) K.syncTracksIn(c);
  return c;
};
// The native clone copied the light tree. Shadow roots opt into cloning
// separately, and always take their entire tree, even on a shallow clone.
const copyNodeState = (source, copy, deep, d) => {
  if (source[PREFIX]) hide(copy, PREFIX, source[PREFIX]);
  if (source[NONCE] !== undefined) hide(copy, NONCE, source[NONCE]);
  if ($.kind(source) === 1) {
    const shadow = $.shadow(source, false);
    if (shadow && shadow[SROOT]?.clonable) {
      const root = makeShadow(copy, source[SMODE], {...shadow[SROOT]});
      for (let n = $.first(shadow); n; n = $.next(n)) rawInsert(root, cloneNode(n, true, d), null);
    }
    if (deep && $.name(source) === 'template' && $.ns(source) === 0)
      copyNodeState($.content(source), $.content(copy), true, d);
  }
  if (!deep) return;
  let c = $.first(copy);
  for (let n = $.first(source); n && c; n = $.next(n), c = $.next(c)) copyNodeState(n, c, true, d);
};
const equalNodes = (a, b) => {
  const k = $.kind(a);
  if (a === b) return true;
  if (k !== $.kind(b)) return false;
  if (k === 2) return a.namespaceURI === b.namespaceURI && a.localName === b.localName && a.value === b.value;
  if (k === 10) return a.name === b.name && a.publicId === b.publicId && a.systemId === b.systemId;
  if (k === 3 || k === 4 || k === 8) return $.data(a) === $.data(b);
  if (k === 7) return $.name(a) === $.name(b) && $.data(a) === $.data(b);
  if (k === 1) {
    if ($.name(a) !== $.name(b) || $.ns(a) !== $.ns(b) || a.prefix !== b.prefix) return false;
    const x = attrsOf(a), y = attrsOf(b);
    if (x.length !== y.length || !x.every(p => y.some(q => p.ns === q.ns && p.local === q.local && p.value === q.value))) return false;
  }
  let c = $.first(a), e = $.first(b);
  while (c && e) { if (!equalNodes(c, e)) return false; c = $.next(c); e = $.next(e); }
  return !c && !e;
};

// -------------------------------------------------------- character data
const replaceData = (n, o, c, s, split = null) => {
  const d = $.data(n), len = d.length;
  if (o > len) fail('IndexSizeError', `The offset ${o} is greater than the node's length (${len}).`);
  if (o + c > len) c = len - o;
  if (treeState.editLog && inEdit(n)) {
    const old = d.slice(o, o + c);
    if (old !== s) treeState.editLog.changes.push({ target: n, offset: o, old, value: s, split });
  }
  if (observers.length) record('characterData', n, { old: d });
  $.setData(n, c === len ? s : d.slice(0, o) + s + d.slice(o + c));
  if (ranges.length) rangesReplace(n, o, c, s.length);
  const p = $.kind(n) === 3 ? $.parent(n) : null;
  if (p && $.kind(p) === 1 && $.name(p) === 'script' && $.connected(p)) K.script(p);
};
class CharacterData extends Node {
  get data() { return $.data(this); }
  set data(v) { replaceData(this, 0, $.data(this).length, v === null ? '' : str(v)); }
  get length() { return $.data(this).length; }
  substringData(o, c) { need(2, arguments, "'substringData' on 'CharacterData'"); o = toULong(o); c = toULong(c); const d = $.data(this); if (o > d.length) fail('IndexSizeError', `Failed to execute 'substringData' on 'CharacterData': The offset ${o} is greater than the node's length (${d.length}).`); return d.slice(o, o + c); }
  appendData(s) { need(1, arguments, "'appendData' on 'CharacterData'"); replaceData(this, $.data(this).length, 0, str(s)); }
  insertData(o, s) { need(2, arguments, "'insertData' on 'CharacterData'"); replaceData(this, toULong(o), 0, str(s)); }
  deleteData(o, c) { need(2, arguments, "'deleteData' on 'CharacterData'"); replaceData(this, toULong(o), toULong(c), ''); }
  replaceData(o, c, s) { need(3, arguments, "'replaceData' on 'CharacterData'"); replaceData(this, toULong(o), toULong(c), str(s)); }
}
tag(CharacterData, 'CharacterData');
const splitText = (n, o) => {
  const len = $.data(n).length;
  if (o > len) fail('IndexSizeError', `Failed to execute 'splitText' on 'Text': The offset ${o} is larger than the Text node's length.`);
  const t = $.kind(n) === 4 ? own2($.create(4, '#cdata-section'), docOf(n)) : textIn(docOf(n), '');
  $.setData(t, $.data(n).slice(o));
  const p = $.parent(n);
  if (p) { insertInto(p, t, $.next(n), false); if (ranges.length) rangesSplit(n, t, o, p); }
  replaceData(n, o, len - o, '', t);
  return t;
};
const isText = n => !!n && ($.kind(n) === 3 || $.kind(n) === 4);
class Text extends CharacterData {
  constructor(d = '') { const n = $.create(3); $.setData(n, str(d)); return Object.setPrototypeOf(n, new.target.prototype); }
  splitText(o) { const w = peerRealm(this); if (w) return w.Text.prototype.splitText.apply(this, arguments); need(1, arguments, "'splitText' on 'Text'"); return splitText(this, toULong(o)); }
  get wholeText() { let n = this, s = ''; while (isText($.prev(n))) n = $.prev(n); for (; isText(n); n = $.next(n)) s += $.data(n); return s; }
  get assignedSlot() { return slotFor(this); }
}
tag(Text, 'Text');
class CDATASection extends Text { constructor() { illegal(); } }
tag(CDATASection, 'CDATASection');
class Comment extends CharacterData { constructor(d = '') { const n = $.create(8); $.setData(n, str(d)); return Object.setPrototypeOf(n, new.target.prototype); } }
tag(Comment, 'Comment');
class ProcessingInstruction extends CharacterData {
  constructor() { illegal(); }
  get target() { return $.name(this); }
  get sheet() {
    if ($.name(this) !== 'xml-stylesheet' || !$.connected(this)) return null;
    const raw = $.data(this);
    const attrs = Object.create(null);
    const re = /([A-Za-z_][\w.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
    let m;
    while ((m = re.exec(raw))) attrs[m[1]] = (m[2] !== undefined ? m[2] : m[3]).replace(/&(#x[0-9a-fA-F]+|#[0-9]+|amp|lt|gt|quot|apos);/g, (_, e) => e === 'amp' ? '&' : e === 'lt' ? '<' : e === 'gt' ? '>' : e === 'quot' ? '"' : e === 'apos' ? "'" : String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)));
    if (!attrs.href || (attrs.type && lc(attrs.type) !== 'text/css')) return null;
    if (!this[PI_SHEET]) {
      const s = new CSSStyleSheet();
      const d = s[K.SH];
      if (d) { d.owner = this; d.href = resolved(attrs.href) || attrs.href; }
      if (attrs.media) s.media.mediaText = attrs.media;
      hide(this, PI_SHEET, s);
    }
    return this[PI_SHEET];
  }
}
const PI_SHEET = $.symbol('pi sheet');
tag(ProcessingInstruction, 'ProcessingInstruction');
class DocumentType extends Node { constructor() { illegal(); } get name() { return $.name(this); } get publicId() { return $.doctype(this)[0]; } get systemId() { return $.doctype(this)[1]; } }
tag(DocumentType, 'DocumentType');

// Mixins.
// Adds a mixin's member; each class after the first gets accessors of its own.
const mixedIn = new Set();
const mixMember = (C, k, d) => {
  const { get, set } = d;
  if (get && mixedIn.has(get)) d = { ...d, ...Object.getOwnPropertyDescriptor({ get [k]() { return get.call(this); } }, k), enumerable: d.enumerable, set: set && Object.getOwnPropertyDescriptor({ set [k](v) { set.call(this, v); } }, k).set };
  mixedIn.add(get);
  Object.defineProperty(C.prototype, k, d);
};
const mixin = (C, o) => { const d = Object.getOwnPropertyDescriptors(o); for (const k of Object.keys(d)) mixMember(C, k, d[k]); };
const unscopable = (C, ...names) => { const o = Object.create(null); for (const n of names) o[n] = true; Object.defineProperty(C.prototype, Symbol.unscopables, { value: o, configurable: true }); };
const nextElement = n => { while (n && $.kind(n) !== 1) n = $.next(n); return n; };
const prevElement = n => { while (n && $.kind(n) !== 1) n = $.prev(n); return n; };
const mixParentNode = (C, kind) => {
  // Each interface's getter must validate the receiver before caching a live collection.
  mixin(C, {
    get children() {
      if (!$.isNode(this) || $.kind(this) !== kind) throw new TypeError('Illegal invocation');
      return cached(this, 'children', () => collection(() => $.kids(this, true), null, this));
    },
  });
  mixin(C, ParentNode);
};
const ParentNode = {
  get firstElementChild() { return nextElement($.first(this)); },
  get lastElementChild() { return prevElement($.last(this)); },
  get childElementCount() { return $.kids(this, true).length; },
  prepend(...a) { insertNode(this, toFragment(this, a), $.first(this)); },
  append(...a) {
    if (simpleTree() && $.tryAppendMany(this, a)) return;
    insertNode(this, toFragment(this, a), null);
  },
  replaceChildren(...a) {
    // Removing all children requires no temporary DocumentFragment.
    if (!a.length) {
      const k = $.kind(this);
      if (k !== 1 && k !== 9 && k !== 11) throw new TypeError('Illegal invocation');
      return replaceAll(this, null);
    }
    const f = toFragment(this, a);
    mayInsert(this, f, null, 'all');
    replaceAll(this, f);
  },
  moveBefore(n, ref) {
    need(2, arguments, "'moveBefore'");
    isNode(n, 'moveBefore'); ref = isNodeOrNull(ref, 'moveBefore', 2);
    const k = $.kind(n);
    if (k === 11 || k === 9 || k === 10 || k === 2 || $.root(n) !== $.root(this) && ($.connected(n) !== $.connected(this) || hostTop(n) !== hostTop(this))) hierarchy('State-preserving atomic move cannot be performed on nodes participating in an invalid hierarchy.');
    mayInsert(this, n, ref, false);
    if (!$.parent(n)) hierarchy('State-preserving atomic move cannot be performed on nodes participating in an invalid hierarchy.');
    const act = $.focus();
    if (ref === n) ref = $.next(n);
    insertInto(this, n, ref, false, true);
    if (act && $.contains(n, act)) $.focus(act);
  },
  querySelector(s) { need(1, arguments, "'querySelector'"); return query(this, s, false); },
  querySelectorAll(s) { const w = peerRealm(this); if (w) return w[$.kind(this) === 9 ? 'Document' : $.kind(this) === 11 ? 'DocumentFragment' : 'Element'].prototype.querySelectorAll.apply(this, arguments); need(1, arguments, "'querySelectorAll'"); return nodeList(query(this, s, true)); },
};
const hostTop = n => { for (;;) { const r = $.root(n), h = $.kind(r) === 11 ? $.hostOf(r) : null; if (!h) return r; n = h; } };
const ChildNode = {
  before(...a) { const p = $.parent(this); if (!p) return; let prev = $.prev(this); while (prev && a.includes(prev)) prev = $.prev(prev); const f = toFragment(this, a); insertNode(p, f, prev ? $.next(prev) : $.first(p)); },
  after(...a) { const p = $.parent(this); if (!p) return; let n = $.next(this); while (n && a.includes(n)) n = $.next(n); insertNode(p, toFragment(this, a), n); },
  replaceWith(...a) { const p = $.parent(this); if (!p) return; let n = $.next(this); while (n && a.includes(n)) n = $.next(n); const f = toFragment(this, a); if ($.parent(this) === p) replaceNode(p, f, this); else insertNode(p, f, n); },
  remove() { removeNode(this); },
};
const Siblings = {
  get nextElementSibling() { return nextElement($.next(this)); },
  get previousElementSibling() { return prevElement($.prev(this)); },
};
mixin(CharacterData, ChildNode);
mixin(CharacterData, Siblings);
mixin(DocumentType, ChildNode);
const CHILD = ['before', 'after', 'replaceWith', 'remove'], PARENT = ['prepend', 'append', 'replaceChildren', 'moveBefore'];
unscopable(CharacterData, ...CHILD);
unscopable(DocumentType, ...CHILD);

class DocumentFragment extends Node {
  constructor() { return Object.setPrototypeOf($.create(11), new.target.prototype); }
  getElementById(id) { id = str(id); return id === '' ? null : $.query(this, '#' + CSS.escape(id), false); }
}
mixParentNode(DocumentFragment, 11);
unscopable(DocumentFragment, ...PARENT);
tag(DocumentFragment, 'DocumentFragment');
const ADOPTED = $.symbol('adopted sheets');
const ADOPTED_LIST = $.symbol('adopted sheet list');
// Template contents have an inert owner document. Keep their sheets
// when moving in and out of a template within the same document.
const clearForeignSheets = (node, destination) => {
  if (K.xmlDocs && !$.parent(node)) markXML(node,destination);
  if (!destination.defaultView || $.kind(node) !== 1) return;
  const visit = host => {
    const shadow = $.shadow(host, false);
    if (!shadow) return;
    const sheets = shadow[ADOPTED_LIST];
    if (sheets && sheets.length && K.sheetDocument(sheets[0]) !== destination) {
      sheets.length = 0;
      $.adopted('', shadow);
    }
    for (const child of $.query(shadow,'*',true)) visit(child);
  };
  for (const el of inclusive(node)) visit(el);
};
// Updating an observable array creates own indexed properties. An
// inherited setter must never receive the private backing array.
const setSheet = (target, key, value) => Object.defineProperty(target, key,
  { __proto__:null, value, writable:true, enumerable:true, configurable:true });
const adopt = (root, list) => {
  const sheets = [...list];
  for (const sheet of sheets) K.checkSheet(root, sheet);
  // Assignment replaces the contents of the same observable array. Validate
  // all entries first so an invalid sheet cannot remove the current styles.
  if (root[ADOPTED]) {
    const target = root[ADOPTED_LIST];
    target.length = 0;
    for (const sheet of sheets) setSheet(target, target.length, sheet);
    return root[ADOPTED];
  }
  const update = (t,k,v) => {
    const i = indexKey(k);
    if (i >= 0) {
      if (i > t.length) return false;
      K.checkSheet(root,v);
      setSheet(t, k, v);
    } else {
      if (k === 'length' && Number(v) > t.length) return false;
      t[k] = v;
    }
    syncAdopted();
    return true;
  };
  K.adopters.add(root);
  hide(root, ADOPTED_LIST, sheets);
  return hide(root, ADOPTED, new Proxy(sheets, Object.assign(Object.create(null), {
    set: update,
    defineProperty(t,k,d) {
      if (k !== 'length' && indexKey(k) < 0) return Reflect.defineProperty(t,k,d);
      if ('get' in d || 'set' in d || d.writable === false) return false;
      if (k === 'length' ? d.enumerable || d.configurable : d.enumerable === false || d.configurable === false) return false;
      return !('value' in d) || update(t,k,d.value);
    },
    deleteProperty(t,k) {
      const i = indexKey(k);
      if (i < 0) return Reflect.deleteProperty(t,k);
      if (i !== t.length - 1) return false;
      t.length = i;
      syncAdopted();
      return true;
    }
  })));
};
K.adopters = new Set(); // documents and shadow roots with adopted sheets
const DocumentOrShadow = {
  elementFromPoint(x, y) { if (!$.isNode(this) || ($.kind(this) !== 9 && !isRoot(this))) illegal(); need(2, arguments, "'elementFromPoint' on 'Document'"); const e = K.hitTest(x, y); return e ? retarget(e, this) : null; },
  elementsFromPoint(x, y) {
    if (!$.isNode(this) || ($.kind(this) !== 9 && !isRoot(this))) illegal();
    need(2, arguments, "'elementsFromPoint' on 'Document'");
    x = +x;
    y = +y;
    if (!Number.isFinite(x) || !Number.isFinite(y)) throw new TypeError("Failed to execute 'elementsFromPoint' on 'Document': The provided double value is non-finite.");
    const size = $.viewport(true);
    if (!(x >= 0 && y >= 0 && x < size[0] && y < size[1]) || ($.kind(this) === 9 && !this.defaultView)) return [];
    const out = new Set();
    const add = n => { const t = retarget(n, this); if (t && $.kind(t) === 1) out.add(t); };
    for (const hit of $.hits(x, y)) if ($.style(hit, 'display', '') !== 'contents') add(hit);
    // The root ends the list, whether or not its box is here.
    if (document.documentElement) add(document.documentElement);
    return [...out];
  },
  getSelection() { if (!$.isNode(this)) throw new TypeError('Illegal invocation'); return $.kind(this) === 9 && !this.defaultView ? null : G.getSelection(); },
  get adoptedStyleSheets() { if (!$.isNode(this) || ($.kind(this) !== 9 && !($.kind(this) === 11 && $.hostOf(this)))) throw new TypeError('Illegal invocation'); return this[ADOPTED] || adopt(this, []); },
  set adoptedStyleSheets(v) { if (!$.isNode(this) || ($.kind(this) !== 9 && !($.kind(this) === 11 && $.hostOf(this)))) throw new TypeError('Illegal invocation'); adopt(this, v); syncAdopted(); },
  get styleSheets() { if (!$.isNode(this) || ($.kind(this) !== 9 && !($.kind(this) === 11 && $.hostOf(this)))) throw new TypeError('Illegal invocation'); return styleSheetsOf(this); },
  get fullscreenElement() { return null; },
  get pointerLockElement() { return null; },
  get pictureInPictureElement() { return null; },
  getAnimations() { return K.animationsIn ? K.animationsIn(this) : []; },
};
const SROOT = $.symbol('shadow options');
class ShadowRoot extends DocumentFragment {
  get customElementRegistry() { return registryFor(this); }
  constructor() { illegal(); }
  get host() { return $.hostOf(this); }
  get mode() { return $.hostOf(this)[SMODE] || 'open'; }
  get delegatesFocus() { return !!(this[SROOT] && this[SROOT].delegatesFocus); }
  get slotAssignment() { return (this[SROOT] && this[SROOT].slotAssignment) || 'named'; }
  get clonable() { return !!(this[SROOT] && this[SROOT].clonable); }
  get serializable() { return !!(this[SROOT] && this[SROOT].serializable); }
  get referenceTarget() { return this[SROOT]?.referenceTarget ?? null; }
  set referenceTarget(v) { if (this[SROOT]) this[SROOT].referenceTarget = v === null ? null : str(v); }
  get innerHTML() { return $.html(this, false, htmlScripting(this)); }
  set innerHTML(v) { setHTML(this, this, trustedHTML(v, 'ShadowRoot innerHTML')); }
  setHTMLUnsafe(v) { setHTML(this, this, trustedString('TrustedHTML', v, 'ShadowRoot setHTMLUnsafe')); declareShadows(this); }
  setHTML(v, opts = undefined) {
    need(1, arguments, "'setHTML' on 'ShadowRoot'");
    const f = fragmentFrom(this.host || own2($.create(1, 'body'), docOf(this)), str(v));
    sanitizeNode(f, opts?.sanitizer);
    replaceAll(this, f);
  }
  getHTML(options) { return htmlWith(this, options); }
  get activeElement() { let a = $.focus(); while (a) { const r = $.root(a); if (r === this) return a; a = $.kind(r) === 11 ? $.hostOf(r) : null; } return null; }
}
mixin(ShadowRoot, DocumentOrShadow);
onHandlers(ShadowRoot.prototype, ['slotchange']);
tag(ShadowRoot, 'ShadowRoot');
const SMODE = $.symbol('shadow mode'), UP = $.symbol('upgraded');

// Whether an element can have a shadow root.
const canHost = n => { const t = $.name(n); return $.ns(n) === 0 && (t.includes('-') || /^(article|aside|blockquote|body|div|footer|h[1-6]|header|main|nav|p|section|span)$/.test(t)); };
// What is inside a node as HTML, with the shadow roots asked for.
const htmlScripting = n => { const d = docOf(n); return !docInfo(d) && K.may('scripts'); };
const htmlWith = (node, options) => {
  const all = !!options?.serializableShadowRoots, named = options?.shadowRoots === undefined ? [] : Array.from(options.shadowRoots);
  if (!all && !named.length) return $.html(node, false, htmlScripting(node));
  const wanted = n => { const s = $.kind(n) === 1 && $.shadow(n, false); return s && ((all && s.serializable) || named.includes(s)) ? s : null; };
  const inside = n => {
    let out = '';
    const s = wanted(n);
    if (s) {
      out += `<template shadowrootmode="${s.mode}"`;
      if (s.delegatesFocus) out += ' shadowrootdelegatesfocus=""';
      if (s.serializable) out += ' shadowrootserializable=""';
      if (s.slotAssignment === 'manual') out += ' shadowrootslotassignment="manual"';
      if (s.clonable) out += ' shadowrootclonable=""';
      if (s[SROOT]?.adoptedStylesheetsAttr != null) out += ` shadowrootadoptedstylesheets="${s[SROOT].adoptedStylesheetsAttr.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"`;
      if (s[SROOT]?.referenceTarget != null) out += ` shadowrootreferencetarget="${s[SROOT].referenceTarget.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"`;
      const registry = registryFor(s);
      if (registry !== defaultRegistry && (registry || docOf(s).customElementRegistry)) out += ' shadowrootcustomelementregistry=""';
      out += `>${inside(s)}</template>`;
    }
    if (!$.query(n, '*', true).some(wanted)) return out + $.html(n, false);
    for (const c of $.kids(n, false)) {
      const one = $.html(c.cloneNode($.kind(c) !== 1 || $.name(c) === 'template'), true), end = `</${$.name(c)}>`;
      out += $.kind(c) === 1 && $.name(c) !== 'template' && one.endsWith(end) ? one.slice(0, -end.length) + inside(c) + end : one;
    }
    return out;
  };
  return inside(node);
};
const setHTML = (target, ctxEl, html) => {
  html = html === null ? '' : str(html);
  // In the HTML root context even EOF inserts a head and body. Other
  // contexts, including an XHTML document, can still skip an empty parse.
  const parseRoot = html === '' && $.kind(ctxEl) === 1 && $.ns(ctxEl) === 0 &&
    $.name(ctxEl) === 'html' && !isXML(docOf(ctxEl));
  const f = html !== '' || parseRoot ? fragmentFrom(ctxEl, html) : null;
  if ($.kind(target) === 1 && $.name(target) === 'template' && $.ns(target) === 0) target = target.content;
  replaceAll(target, f);
  if (f && watchCustom() && !$.connected(target)) {
    const registry = registryFor(target);
    if (registry) upgradeTree(target, registry);
  }
};
const fragmentFrom = (ctxEl, html) => {
  const d = ctxEl ? docOf(ctxEl) : G.document, f = fragmentIn(d);
  const el = ctxEl && $.kind(ctxEl) === 1 ? ctxEl : ctxEl && $.kind(ctxEl) === 11 ? $.hostOf(ctxEl) : null;
  if (K.xmlDocs && isXML(d)) K.parseXML(html, f, el);
  else {
    const name = el ? $.name(el) : 'body', ns = el ? $.ns(el) : 0;
    const info = docInfo(d);
    const scripts = !(name === 'template' && ns === 0) && !info && K.may('scripts');
    $.parse(f, name, html, ns, scripts, info ? !!info.quirks : undefined);
  }
  if (ctxEl && K.scoped) {
    const registry = registryFor(ctxEl);
    if (registry !== d.customElementRegistry) for (const n of $.query(f, '*', true)) setRegistry(n, registry);
  }
  if (d === G.document && /<track/i.test(html)) K.syncTracksIn(f);
  return f;
};

// ------------------------------------------------------------- attributes
// The native element keeps its attributes' names and values; an Attr node
// stands for one, and holds the value only while it has no element.
const AOWNER = $.symbol('owner element'), AINFO = $.symbol('attribute'), ATTRS = $.symbol('attribute nodes');
const attrsOf = el => { const l = $.attrs(el), out = []; for (let i = 0; i < l.length; i += 4) out.push({ name: l[i], local: l[i + 1], i: l[i + 2], ns: attrNsURI(l[i + 2]), value: l[i + 3] }); return out; };
const newAttr = (name, local, i, value, d) => {
  const a = Object.setPrototypeOf($.create(2, name), Attr.prototype);
  hide(a, AINFO, { name, local, i });
  hide(a, AOWNER, null);
  $.setData(a, value);
  return own2(a, d || G.document);
};
// The Attr node of an element's attribute.
const attrNode = (el, x) => {
  const map = el[ATTRS] || hide(el, ATTRS, new Map()), key = x.i + '|' + x.local;
  let a = map.get(key);
  if (!a) { map.set(key, a = newAttr(x.name, x.local, x.i, x.value)); hide(a, AOWNER, el); }
  return a;
};
const findAttr = (el, name) => attrsOf(el).find(x => x.name === name) || null;
const findAttrNS = (el, ns, local) => { const i = attrNs(ns); return attrsOf(el).find(x => x.i === i && x.local === local) || null; };
// An attribute's node keeps the value it last had on leaving its element.
const loseAttr = (el, i, local, old) => { const map = el[ATTRS], key = i + '|' + local, a = map && map.get(key); if (a) { map.delete(key); hide(a, AOWNER, null); $.setData(a, old); own2(a, docOf(el)); } };
const putAttr = (el, x, value) => {
  const old = x.value === undefined ? null : x.value;
  $.putAttr(el, x.name, value, x.i, x.local);
  attrChanged(el, x.local, old, value, x.ns);
};
const dropAttr = (el, x) => {
  $.dropAttr(el, x.i, x.local);
  if (el[ATTRS]) loseAttr(el, x.i, x.local, x.value);
  attrChanged(el, x.local, x.value, null, x.ns);
};
class Attr extends Node {
  constructor() { illegal(); }
  get namespaceURI() { return attrNsURI(this[AINFO].i); }
  get prefix() { const { name, local, i } = this[AINFO]; return i !== 0 && name !== local ? name.slice(0, name.length - local.length - 1) : null; }
  get localName() { return this[AINFO].local; }
  get name() { return this[AINFO].name; }
  get value() { const el = this[AOWNER]; if (!el) return $.data(this) || ''; const x = findAttrNS(el, this.namespaceURI, this[AINFO].local); return x ? x.value : ''; }
  set value(v) { const el = this[AOWNER]; v = str(v); if (!el) $.setData(this, v); else { v = attributeValue(el, this.namespaceURI, this[AINFO].local, v); const x = findAttrNS(el, this.namespaceURI, this[AINFO].local); if (x) putAttr(el, x, v); } }
  get ownerElement() { return this[AOWNER]; }
  get specified() { return true; }
}
tag(Attr, 'Attr');
// The type of string an attribute takes, if it is a sink: Trusted Types'
// "get Trusted Type data for attribute". An element's namespace is HTML 0,
// SVG 1 or MathML 2.
const attributeSink = (space, element, ns, local) => {
  if (ns === null && space <= 2 && local[0] === 'o' && local[1] === 'n' && EVENT_ATTRIBUTES.has(local)) return ['TrustedScript', `Element ${local}`];
  if (space === 0 && element === 'iframe' && ns === null && local === 'srcdoc') return ['TrustedHTML', 'HTMLIFrameElement srcdoc'];
  if (space === 0 && element === 'script' && ns === null && local === 'src') return ['TrustedScriptURL', 'HTMLScriptElement src'];
  if (space === 1 && element === 'script' && (ns === null || ns === NS[4]) && local === 'href') return ['TrustedScriptURL', 'SVGScriptElement href'];
  return null;
};
const attributeValue = (el, ns, local, v) => {
  const sink = attributeSink($.ns(el), $.name(el), ns, local);
  return sink ? trustedString(sink[0], v, sink[1]) : str(v);
};
const isAttr = (a, m) => { if (!$.isNode(a) || $.kind(a) !== 2) throw new TypeError(`Failed to execute '${m}' on 'Element': parameter 1 is not of type 'Attr'.`); };
const setAttrNode = (el, a) => {
  isAttr(a, 'setAttributeNode');
  if (a[AOWNER] === el) return a;
  if (a[AOWNER]) fail('InUseAttributeError', "Failed to execute 'setAttributeNode' on 'Element': The node provided is an attribute node that is already an attribute of another Element; attribute nodes must be explicitly cloned.");
  const { name, local, i } = a[AINFO], ns = a.namespaceURI, value = attributeValue(el, ns, local, $.data(a) || '');
  const x = findAttrNS(el, ns, local);
  let was = null;
  if (x) { was = attrNode(el, x); loseAttr(el, i, local, x.value); if (x.name !== name) $.dropAttr(el, i, local); }
  (el[ATTRS] || hide(el, ATTRS, new Map())).set(i + '|' + local, a);
  hide(a, AOWNER, el);
  putAttr(el, { name, local, i, ns, value: x ? x.value : undefined }, value);
  return was;
};
const ELEMENT = $.symbol('element');
class NamedNodeMap {
  constructor() { illegal(); }
  get length() { return itemsOf(this).length; }
  item(i) { need(1, arguments, "'item' on 'NamedNodeMap'"); return itemsOf(this)[toULong(i)] || null; }
  getNamedItem(n) { need(1, arguments, "'getNamedItem' on 'NamedNodeMap'"); return this[ELEMENT].getAttributeNode(n); }
  getNamedItemNS(ns, n) { need(2, arguments, "'getNamedItemNS' on 'NamedNodeMap'"); return this[ELEMENT].getAttributeNodeNS(ns, n); }
  setNamedItem(a) { need(1, arguments, "'setNamedItem' on 'NamedNodeMap'"); return setAttrNode(this[ELEMENT], a); }
  setNamedItemNS(a) { need(1, arguments, "'setNamedItemNS' on 'NamedNodeMap'"); return setAttrNode(this[ELEMENT], a); }
  removeNamedItem(n) { need(1, arguments, "'removeNamedItem' on 'NamedNodeMap'"); const a = this.getNamedItem(n); if (!a) fail('NotFoundError', `Failed to execute 'removeNamedItem' on 'NamedNodeMap': No item with name '${n}' was found.`); return this[ELEMENT].removeAttributeNode(a); }
  removeNamedItemNS(ns, n) { need(2, arguments, "'removeNamedItemNS' on 'NamedNodeMap'"); const a = this.getNamedItemNS(ns, n); if (!a) fail('NotFoundError', `Failed to execute 'removeNamedItemNS' on 'NamedNodeMap': No item with name '${ns}::${n}' was found.`); return this[ELEMENT].removeAttributeNode(a); }
}
hide(NamedNodeMap.prototype, Symbol.iterator, Array.prototype[Symbol.iterator]);
tag(NamedNodeMap, 'NamedNodeMap');
const attributeMap = el => {
  let shown = -1, names = [];
  const list = () => { if (shown !== $.version()) { shown = $.version(); const html = htmlNames(el); names = [...new Set(attrsOf(el).map(x => x.name))].filter(n => !html || n === lc(n)); } return names; };
  const map = liveList(NamedNodeMap.prototype, () => attrsOf(el).map(x => attrNode(el, x)), { get: k => (list().includes(k) ? attrNode(el, findAttr(el, k)) : null), all: () => list() });
  const t = map; // the hidden link to the element lives on the list itself
  LIST_HIDDEN.add(ELEMENT);
  Reflect.defineProperty(t, ELEMENT, { value: el, configurable: true });
  return t;
};

// ------------------------------------------------------------ token lists
const TL = $.symbol('tokens'), WS = /[ \t\n\f\r]+/;
LIST_HIDDEN.add(TL);
const tokensOf = v => (v === null ? [] : [...new Set(v.split(WS))].filter(Boolean));
const checkTokenList = list => {
  if (treeState.liveBrands.get(list) !== 'DOMTokenList') throw new TypeError('Illegal invocation');
};
// The stringifier reads the reflected attribute, including whitespace and
// duplicates, even if script shadows the public value property.
const tokenListValue = list => {
  checkTokenList(list);
  const { el, attr } = list[TL];
  return $.attr(el, attr) || '';
};
class DOMTokenList {
  constructor() { illegal(); }
  get length() { return itemsOf(this).length; }
  get value() { return tokenListValue(this); }
  set value(v) { const { el, attr } = this[TL]; el.setAttribute(attr, v); }
  item(i) { need(1, arguments, "'item' on 'DOMTokenList'"); const l = itemsOf(this); i = toULong(i); return i < l.length ? l[i] : null; }
  contains(t) { need(1, arguments, "'contains' on 'DOMTokenList'"); return itemsOf(this).includes(str(t)); }
  add(...ts) { const l = itemsOf(this).slice(); for (const t of okTokens(ts)) if (!l.includes(t)) l.push(t); saveTokens(this, l); }
  remove(...ts) { ts = okTokens(ts); saveTokens(this, itemsOf(this).filter(x => !ts.includes(x))); }
  toggle(t, force = undefined) {
    checkTokenList(this);
    need(1, arguments, "'toggle' on 'DOMTokenList'");
    [t] = okTokens([t]);
    const l = itemsOf(this).slice(), i = l.indexOf(t);
    if (i >= 0) { if (force !== undefined && force) return true; l.splice(i, 1); saveTokens(this, l); return false; }
    if (force !== undefined && !force) return false;
    l.push(t);
    saveTokens(this, l);
    return true;
  }
  replace(a, b) {
    need(2, arguments, "'replace' on 'DOMTokenList'");
    if (str(a) === '' || str(b) === '') okTokens(['']);
    [a, b] = okTokens([a, b]);
    const l = itemsOf(this).slice(), i = l.indexOf(a);
    if (i < 0) return false;
    l[i] = b;
    saveTokens(this, [...new Set(l)]);
    return true;
  }
  supports(t) { need(1, arguments, "'supports' on 'DOMTokenList'"); const { known } = this[TL]; if (!known) throw new TypeError("Failed to execute 'supports' on 'DOMTokenList': DOMTokenList has no supported tokens."); return known.includes(lc(t)); }
  toString() { return tokenListValue(this); }
}
const okTokens = ts => {
  ts = ts.map(str);
  for (const t of ts) if (t === '') fail('SyntaxError', 'The token provided must not be empty.'); else if (/[ \t\n\f\r]/.test(t)) fail('InvalidCharacterError', `The token provided ('${t}') contains HTML space characters, which are not valid in tokens.`);
  return ts;
};
const saveTokens = (t, l) => { const { el, attr } = t[TL]; if ($.attr(el, attr) === null && !l.length) return; el.setAttribute(attr, l.join(' ')); };
for (const m of ['entries', 'keys', 'values', 'forEach']) Object.defineProperty(DOMTokenList.prototype, m, { value: Array.prototype[m], writable: true, configurable: true, enumerable: true });
hide(DOMTokenList.prototype, Symbol.iterator, Array.prototype[Symbol.iterator]);
tag(DOMTokenList, 'DOMTokenList');
const tokenList = (el, attr, known) => {
  const list = liveList(DOMTokenList.prototype, () => tokensOf($.attr(el, attr)));
  Reflect.defineProperty(list, TL, { value: { el, attr, known }, configurable: true });
  treeState.liveBrands.set(list, 'DOMTokenList');
  return list;
};
// A property that is an attribute's token list.
const tokens = (C, prop, attr, known) => Object.defineProperty(C.prototype, prop, { get() { if (!$.isNode(this) || $.kind(this) !== 1) throw new TypeError('Illegal invocation'); return cached(this, prop, () => tokenList(this, attr, known)); }, set(v) { Reflect.set(this[prop], 'value', v); }, configurable: true, enumerable: true });

// --------------------------------------------------------------- Element
const CACHE = $.symbol('cache');
const cached = (el, key, make) => { const c = el[CACHE] || hide(el, CACHE, {}); return c[key] || (c[key] = make()); };
const byTag = (root, qn) => {
  qn = str(qn);
  if (qn === '*') return cached(root, 'tag *', () => collection(() => $.query(root, '*', true)));
  const html = !isXML(docOf(root));
  return cached(root, (html ? 'tagH ' : 'tagX ') + qn, () => {
    const low = lc(qn), simple = html && low === qn && !qn.includes(':') && qn !== '', sel = simple ? CSS.escape(qn) : '*';
    return collection(() => { const useSimple = simple && !K.xmlDocs && !treeState.prefixes; const l = $.query(root, useSimple ? sel : '*', true); if (useSimple) return l; return l.filter(e => qualified(e) === (html && $.ns(e) === 0 ? low : qn)); });
  });
};
const qualified = e => { const p = treeState.prefixes ? e[PREFIX] : undefined; return p ? p + ':' + $.name(e) : $.name(e); };
const byTagNS = (root, ns, local) => {
  ns = nsArg(ns); local = str(local);
  // Use the tree's namespace number for both caching and matching. The
  // string "null" is distinct from no namespace, and URIs can contain '|'.
  const index = ns === '*' ? -1 : nsIndex(ns);
  return cached(root, 'ns ' + index + '|' + local, () => collection(() =>
    $.query(root, '*', true).filter(e => (index < 0 || $.ns(e) === index) &&
                                        (local === '*' || $.name(e) === local))));
};
const byClass = (root, names) => {
  names = str(names);
  return cached(root, 'class ' + names, () => {
    const c = tokensOf(names);
    return collection(() => {
      if (!c.length) return [];
      if (docOf(root).compatMode !== 'BackCompat') return $.query(root, c.map(x => '.' + CSS.escape(x)).join(''), true);
      const low = c.map(lc);
      return $.query(root, '[class]', true).filter(e => { const l = tokensOf(lc($.attr(e, 'class'))); return low.every(x => l.includes(x)); });
    });
  });
};
const adjacent = (el, where, node, m) => {
  switch (lc(where)) {
    case 'beforebegin': return $.parent(el) ? insertNode($.parent(el), node, el) : null;
    case 'afterbegin': return insertNode(el, node, $.first(el));
    case 'beforeend': return insertNode(el, node, null);
    case 'afterend': return $.parent(el) ? insertNode($.parent(el), node, $.next(el)) : null;
  }
  fail('SyntaxError', `Failed to execute '${m}' on 'Element': The value provided ('${where}') is not one of 'beforebegin', 'afterbegin', 'beforeend', or 'afterend'.`);
};
const nullStr = v => (v === null ? '' : str(v));
// Reflected attributes use the same DOM steps even when a page
// provides its own setAttribute method.
const setStringAttribute = (el, n, v) => {
  v = str(v);
  // These names have no element-specific insertion steps. Preserve
  // attribute node identity, observer records and upgrade callbacks.
  const watchedId = faceReactions && n === 'id' && $.root(el)[CE_FORM_IDS]?.size;
  if ((n === 'class' || n === 'id' || n === 'style') && !watchedId &&
      !treeState.editLog && !observers.length && !el[ATTRS] && !el[UP]) {
    $.setAttr(el, n, v);
    return;
  }
  const old = $.attr(el, n);
  if (el[ATTRS] && old !== null) { const x = findAttr(el, n); if (x.i) { putAttr(el, x, v); return; } }
  $.setAttr(el, n, v);
  attrChanged(el, n, old, v, null);
};
// A borrowed method accepts elements from other realms. Check the native
// node before argument conversion, which can run arbitrary page code.
const checkElementReceiver = el => {
  if ($.kind(el) !== 1) throw new TypeError('Illegal invocation');
};
class Element extends Node {
  get customElementRegistry() { return registryFor(this); }
  constructor() { illegal(); }
  get namespaceURI() { return NS[$.ns(this)]; }
  get prefix() { return (treeState.prefixes && this[PREFIX]) || null; }
  get localName() { return $.name(this); }
  get tagName() { const n = qualified(this); return htmlNames(this) ? uc(n) : n; }
  get id() { checkElementReceiver(this); return $.attr(this, 'id') || ''; }
  set id(v) { checkElementReceiver(this); setStringAttribute(this, 'id', v); }
  get className() { checkElementReceiver(this); return $.attr(this, 'class') || ''; }
  set className(v) { checkElementReceiver(this); setStringAttribute(this, 'class', v); }
  get slot() { checkElementReceiver(this); return $.attr(this, 'slot') || ''; }
  set slot(v) { checkElementReceiver(this); setStringAttribute(this, 'slot', v); }
  hasAttributes() { checkElementReceiver(this); return $.attrNames(this).length > 0; }
  get attributes() { checkElementReceiver(this); return cached(this, 'attributes', () => attributeMap(this)); }
  getAttributeNames() { checkElementReceiver(this); return $.attrNames(this); }
  getAttribute(n) { checkElementReceiver(this); need(1, arguments, "'getAttribute' on 'Element'"); return $.attr(this, htmlNames(this) ? lc(n) : str(n)); }
  getAttributeNS(ns, n) { checkElementReceiver(this); need(2, arguments, "'getAttributeNS' on 'Element'"); const x = findAttrNS(this, nsArg(ns), str(n)); return x ? x.value : null; }
  setAttribute(n, v) {
    checkElementReceiver(this);
    if (v === undefined) needCount(2, $.argumentCount(), "'setAttribute' on 'Element'");
    n = str(n);
    v = trustedOrString(v);
    if (!okAttrName(n)) badChar(`Failed to execute 'setAttribute' on 'Element': '${n}' is not a valid attribute name.`);
    if (htmlNames(this)) n = lc(n);
    setStringAttribute(this, n, attributeValue(this, null, n, v));
  }
  setAttributeNS(ns, n, v) {
    checkElementReceiver(this);
    need(3, arguments, "'setAttributeNS' on 'Element'");
    ns = nsArg(ns);
    n = str(n);
    v = trustedOrString(v);
    const [uri, , local] = extract(ns, n, false);
    v = attributeValue(this, uri, local, v);
    const x = findAttrNS(this, uri, local);
    putAttr(this, x || { name: n, local, i: attrNs(uri), ns: uri }, v);
  }
  removeAttribute(n) { checkElementReceiver(this); need(1, arguments, "'removeAttribute' on 'Element'"); n = htmlNames(this) ? lc(n) : str(n); if ($.attr(this, n) === null) return; dropAttr(this, findAttr(this, n)); }
  removeAttributeNS(ns, n) { checkElementReceiver(this); need(2, arguments, "'removeAttributeNS' on 'Element'"); const x = findAttrNS(this, nsArg(ns), str(n)); if (x) dropAttr(this, x); }
  toggleAttribute(n, force) {
    checkElementReceiver(this);
    need(1, arguments, "'toggleAttribute' on 'Element'");
    n = str(n);
    if (!okAttrName(n)) badChar(`Failed to execute 'toggleAttribute' on 'Element': '${n}' is not a valid attribute name.`);
    if (this.hasAttribute(n)) { if (force !== undefined && force) return true; this.removeAttribute(n); return false; }
    if (force !== undefined && !force) return false;
    // Toggling an attribute on is not a sink.
    setStringAttribute(this, htmlNames(this) ? lc(n) : n, '');
    return true;
  }
  hasAttribute(n) { checkElementReceiver(this); need(1, arguments, "'hasAttribute' on 'Element'"); return $.attr(this, htmlNames(this) ? lc(n) : str(n)) !== null; }
  hasAttributeNS(ns, n) { checkElementReceiver(this); need(2, arguments, "'hasAttributeNS' on 'Element'"); return findAttrNS(this, nsArg(ns), str(n)) !== null; }
  getAttributeNode(n) { checkElementReceiver(this); need(1, arguments, "'getAttributeNode' on 'Element'"); const x = findAttr(this, htmlNames(this) ? lc(n) : str(n)); return x ? attrNode(this, x) : null; }
  getAttributeNodeNS(ns, n) { checkElementReceiver(this); need(2, arguments, "'getAttributeNodeNS' on 'Element'"); const x = findAttrNS(this, nsArg(ns), str(n)); return x ? attrNode(this, x) : null; }
  setAttributeNode(a) { checkElementReceiver(this); need(1, arguments, "'setAttributeNode' on 'Element'"); return setAttrNode(this, a); }
  setAttributeNodeNS(a) { checkElementReceiver(this); need(1, arguments, "'setAttributeNodeNS' on 'Element'"); return setAttrNode(this, a); }
  removeAttributeNode(a) { checkElementReceiver(this); need(1, arguments, "'removeAttributeNode' on 'Element'"); isAttr(a, 'removeAttributeNode'); const x = a[AOWNER] === this && findAttrNS(this, a.namespaceURI, a.localName); if (!x) fail('NotFoundError', "Failed to execute 'removeAttributeNode' on 'Element': The node provided is owned by another element."); dropAttr(this, x); return a; }
  attachShadow(init) {
    need(1, arguments, "'attachShadow' on 'Element'");
    init = init || {};
    const mode = str(init.mode), slots = init.slotAssignment === undefined ? 'named' : str(init.slotAssignment);
    if (mode !== 'open' && mode !== 'closed') throw new TypeError(`Failed to execute 'attachShadow' on 'Element': Failed to read the 'mode' property from 'ShadowRootInit': The provided value '${mode}' is not a valid enum value of type ShadowRootMode.`);
    if (slots !== 'named' && slots !== 'manual') throw new TypeError("Failed to execute 'attachShadow' on 'Element': The provided value is not a valid enum value of type SlotAssignmentMode.");
    const n = $.name(this);
    if (!canHost(this)) fail('NotSupportedError', "Failed to execute 'attachShadow' on 'Element': This element does not support attachShadow");
    const def = customs.get(customName(this));
    if (def && def.noShadow) fail('NotSupportedError', "Failed to execute 'attachShadow' on 'Element': attachShadow() is disabled for this element.");
    const was = $.shadow(this, false);
    if (was) {
      if (!was[SROOT].declared || this[SMODE] !== mode) fail('NotSupportedError', "Failed to execute 'attachShadow' on 'Element': Shadow root cannot be created on a host which already hosts a shadow tree.");
      was[SROOT].declared = false;
      for (const c of $.kids(was, false)) removeNode(c);
      return was;
    }
    const registry = init.customElementRegistry;
    if (registry !== undefined) checkRegistry(registry);
    return makeShadow(this, mode, { registry, delegatesFocus: !!init.delegatesFocus, slotAssignment: slots, clonable: !!init.clonable, serializable: !!init.serializable, referenceTarget: init.referenceTarget === undefined || init.referenceTarget === null ? null : str(init.referenceTarget) });
  }
  get shadowRoot() { if (!K.shadows && !K.realms) return null; const r = $.shadow(this, false); return r && this[SMODE] !== 'closed' ? r : null; }
  closest(s) { need(1, arguments, "'closest' on 'Element'"); const r = $.closest(this, str(s), docOf(this).compatMode === 'BackCompat'); if (r === undefined) fail('SyntaxError', `Failed to execute 'closest' on 'Element': '${s}' is not a valid selector.`); return r; }
  matches(s) { need(1, arguments, "'matches' on 'Element'"); const r = $.matches(this, str(s), docOf(this).compatMode === 'BackCompat'); if (r === undefined) fail('SyntaxError', `Failed to execute 'matches' on 'Element': '${s}' is not a valid selector.`); return r; }
  webkitMatchesSelector(s) { need(1, arguments, "'webkitMatchesSelector' on 'Element'"); return this.matches(s); }
  getElementsByTagName(n) { checkElementReceiver(this); need(1, arguments, "'getElementsByTagName' on 'Element'"); return byTag(this, n); }
  getElementsByTagNameNS(ns, n) { checkElementReceiver(this); need(2, arguments, "'getElementsByTagNameNS' on 'Element'"); return byTagNS(this, ns, n); }
  getElementsByClassName(n) { checkElementReceiver(this); need(1, arguments, "'getElementsByClassName' on 'Element'"); return byClass(this, n); }
  insertAdjacentElement(where, el) { need(2, arguments, "'insertAdjacentElement' on 'Element'"); if (!$.isNode(el) || $.kind(el) !== 1) throw new TypeError("Failed to execute 'insertAdjacentElement' on 'Element': parameter 2 is not of type 'Element'."); return adjacent(this, where, el, 'insertAdjacentElement'); }
  insertAdjacentText(where, t) { need(2, arguments, "'insertAdjacentText' on 'Element'"); adjacent(this, where, textIn(docOf(this), str(t)), 'insertAdjacentText'); }
  insertAdjacentHTML(where, html) {
    need(2, arguments, "'insertAdjacentHTML' on 'Element'");
    where = str(where);
    html = trustedString('TrustedHTML', html, 'Element insertAdjacentHTML');
    const w = lc(where), outside = w === 'beforebegin' || w === 'afterend';
    if (!outside && w !== 'afterbegin' && w !== 'beforeend') adjacent(this, where, null, 'insertAdjacentHTML');
    let ctx = outside ? $.parent(this) : this;

    if (outside && (!ctx || $.kind(ctx) === 9)) fail('NoModificationAllowedError', "Failed to execute 'insertAdjacentHTML' on 'Element': The element has no parent.");
    if ($.kind(ctx) === 1 && $.name(ctx) === 'html' && $.ns(ctx) === 0) ctx = own2($.create(1, 'body'), docOf(this));
    adjacent(this, w, fragmentFrom($.kind(ctx) === 1 ? ctx : null, str(html)), 'insertAdjacentHTML');
  }
  get innerHTML() { return K.xmlDocs && isXML(docOf(this)) ? K.xmlOf(this, false) : $.html(this, false, htmlScripting(this)); }
  set innerHTML(v) { setHTML(this, this, trustedHTML(v, 'Element innerHTML')); }
  get outerHTML() { return K.xmlDocs && isXML(docOf(this)) ? K.xmlOf(this, true) : $.html(this, true, htmlScripting(this)); }
  set outerHTML(v) {
    v = trustedHTML(v, 'Element outerHTML');
    const p = $.parent(this);
    if (!p) return;
    if ($.kind(p) === 9) fail('NoModificationAllowedError', "Failed to set the 'outerHTML' property on 'Element': This element's parent is of type '#document', which is not an element node.");
    const f = fragmentFrom($.kind(p) === 1 ? p : own2($.create(1, 'body'), docOf(this)), nullStr(v));
    replaceNode(p, f, this);
  }
  getHTML(options) { return htmlWith(this, options); }
  setHTMLUnsafe(v) { setHTML(this, this, trustedString('TrustedHTML', v, 'Element setHTMLUnsafe')); const t = $.name(this) === 'template' ? this.content : this; declareShadows(t); }
  setHTML(v, opts = undefined) {
    need(1, arguments, "'setHTML' on 'Element'");
    const cfg = normalizeSanitizer(opts?.sanitizer);
    const ctx = this;
    const f = fragmentFrom(ctx, str(v));
    sanitizeNode(f, cfg);
    replaceAll($.name(this) === 'template' && $.ns(this) === 0 ? this.content : this, f);
  }
  get assignedSlot() { return slotFor(this); }
  getBoundingClientRect() { K.motionCheck(); const r = $.rect(this); return new DOMRect(r[0], r[1], r[2], r[3]); }
  getClientRects() { K.motionCheck(); return rectList($.rects(this)); }
  get clientWidth() { K.motionCheck(); return Math.round($.metrics(this)[0] / $.zoom(this)); }
  get clientHeight() { K.motionCheck(); return Math.round($.metrics(this)[1] / $.zoom(this)); }
  get clientTop() { return Math.round($.metrics(this)[2] / $.zoom(this)); }
  get clientLeft() { return Math.round($.metrics(this)[3] / $.zoom(this)); }
  get scrollWidth() { K.motionCheck(); return Math.round($.metrics(this)[4] / $.zoom(this)); }
  get scrollHeight() { K.motionCheck(); return Math.round($.metrics(this)[5] / $.zoom(this)); }
  get scrollTop() { return $.metrics(this)[6] / $.zoom(this); }
  set scrollTop(v) { const y = finiteScrollOffset(v), z = $.zoom(this); K.scroll(this, this.scrollLeft * z, y * z, null, 'auto'); }
  get scrollLeft() { return $.metrics(this)[7] / $.zoom(this); }
  set scrollLeft(v) { const x = finiteScrollOffset(v), z = $.zoom(this); K.scroll(this, x * z, this.scrollTop * z, null, 'auto'); }
  scrollTo(...a) { if (!$.isNode(this) || $.kind(this) !== 1) return Promise.reject(new TypeError('Illegal invocation')); return K.scrolls(a, false, this); }
  scroll(...a) { if (!$.isNode(this) || $.kind(this) !== 1) return Promise.reject(new TypeError('Illegal invocation')); return K.scrolls(a, false, this); }
  scrollBy(...a) { if (!$.isNode(this) || $.kind(this) !== 1) return Promise.reject(new TypeError('Illegal invocation')); return K.scrolls(a, true, this); }
  scrollIntoView(opts = undefined) { if (!$.isNode(this) || $.kind(this) !== 1) return Promise.reject(new TypeError('Illegal invocation')); return K.reveal(this, opts) || Promise.resolve({interrupted:false}); }
  scrollIntoViewIfNeeded() { K.reveal(this, { block: 'center', inline: 'center', ifNeeded: true }); }
  checkVisibility(o = undefined) {
    if (!$.connected(this)) return false;
    if (!$.rects(this).length) return false;
    const checkOp = !!(o && (o.checkOpacity || o.opacityProperty));
    const checkVis = !!(o && (o.checkVisibilityCSS || o.visibilityProperty));
    const checkCVA = !!(o && o.contentVisibilityAuto);
    if (checkVis && $.style(this, 'visibility') !== 'visible') return false;
    if (checkOp && parseFloat($.style(this, 'opacity')) === 0) return false;
    for (let cur = this, first = true; cur; cur = flatUp(cur), first = false) {
      if ($.kind(cur) !== 1) continue;
      if (K.shutContent(cur)) return false;
      if (!first) {
        const cv = $.style(cur, 'content-visibility');
        if (cv === 'hidden') return false;
        if (checkCVA && cv === 'auto' && $.skipsContents(cur)) return false;
        if (checkOp && parseFloat($.style(cur, 'opacity')) === 0) return false;
      }
    }
    return true;
  }
  setPointerCapture(id) { need(1,arguments,'setPointerCapture'); K.capturePointer(this,toLong(id),'set'); }
  releasePointerCapture(id) { need(1,arguments,'releasePointerCapture'); K.capturePointer(this,toLong(id),'release'); }
  hasPointerCapture(id) { need(1,arguments,'hasPointerCapture'); return K.capturePointer(this,toLong(id),'has'); }
  requestFullscreen() { return Promise.reject(new TypeError('fullscreen is not supported')); }
  get currentCSSZoom() { return !$.connected(this) || !$.rects(this).length ? 1 : $.zoom(this); }
  computedStyleMap() { return cached(this, 'computed', () => computedMap(this)); }
}
tokens(Element, 'classList', 'class');
tokens(Element, 'part', 'part');
// Pseudo-element identity belongs to the originating element, even while
// a style change removes its generated box from the display list.
const PSEUDOS = $.symbol('pseudo elements'), PSEUDO = $.symbol('pseudo');
class CSSPseudoElement {
  constructor() { illegal(); }
  get type() { return this[PSEUDO].type; }
  get element() { return this[PSEUDO].element; }
  get parent() { return this[PSEUDO].parent; }
  pseudo(type) { return getPseudo(this,str(type)); }
}
tag(CSSPseudoElement,'CSSPseudoElement');
const getPseudo = (parent,name) => {
  const match = /^:{1,2}(before|after|marker)$/i.exec(name);
  if (!match || (match[1].toLowerCase() === 'marker' && name[1] !== ':')) return null;
  const type = '::' + match[1].toLowerCase();
  const element = parent instanceof CSSPseudoElement ? parent.element : parent;
  if (parent !== element && (type !== '::marker' || parent.type === '::marker')) return null;
  const by = parent[PSEUDOS] || hide(parent,PSEUDOS,{});
  if (!by[type]) {
    const p = Object.create(CSSPseudoElement.prototype);
    hide(p,PSEUDO,{type,element,parent});
    by[type] = p;
  }
  return by[type];
};
mixin(Element,{pseudo(type) {
  need(1,arguments,"'pseudo' on 'Element'");
  return getPseudo(this,str(type));
}});
mixParentNode(Element, 1);
mixin(Element, ChildNode);
mixin(Element, Siblings);
tag(Element, 'Element');
unscopable(Element, ...CHILD, ...PARENT, 'slot');
const NONCE = $.symbol('nonce');
const setNonce = (el, v) => { treeState.nonces = true; hide(el, NONCE, v); };
const attrChanged = (el, n, old, v, ns) => {
  if (!ns && n === 'nonce') setNonce(el, v ?? '');
  if (!ns && n.startsWith('aria-') && el[ARIA_REFS]) delete el[ARIA_REFS][n];
  if (!ns && (n === 'popovertarget' || n === 'commandfor') && el[AIM]) delete el[AIM][n];
  if (treeState.editLog && !ns && old !== v && inEdit(el)) treeState.editLog.changes.push({ target: el, name: n, old, value: v });
  if (observers.length) record('attributes', el, { name: n, ns, old });
  const t = $.name(el);
  if ((t === 'animate' || t === 'animateMotion' || t === 'animateTransform' || t === 'set') && $.ns(el) === 1 && $.connected(el)) svgMount(el);
  if ((t === 'image' || t === 'script') && $.ns(el) === 1) {
    const xlink = ns === NS[4] && n === 'href' || !ns && n === 'xlink:href';
    if ((!ns && n === 'href') || (xlink && !findAttrNS(el, null, 'href'))) {
      if (t === 'image') K.image(el, true);
      else if (v !== null) K.script(el);
    }
  }
  if (!ns) {
    if (n !== 'class' && n !== 'id') {
    if (t === 'input' && n === 'type') K.typeChanged(el, old, v);
    else if (t === 'input' && n === 'multiple') K.multipleChanged(el);
    else if (t === 'input' && n === 'checked') { const s = $.state(el); if (!(s & 2)) $.setState(el, v === null ? s & ~1 : s | 1); }
    else if (t === 'option' && n === 'selected') { const s = $.state(el); if (!(s & 8)) $.setState(el, v === null ? s & ~4 : s | 4); }
    else if (t === 'img' && (n === 'src' || n === 'srcset' || n === 'sizes' || n === 'crossorigin' || n === 'loading' || n === 'referrerpolicy' || n === 'width' || n === 'height')) {
      const coState = x => x === null ? 0 : lc(x) === 'use-credentials' ? 2 : 1;
      const rpState = x => x !== null && /^(no-referrer|no-referrer-when-downgrade|same-origin|origin|strict-origin|origin-when-cross-origin|strict-origin-when-cross-origin|unsafe-url)$/i.test(x) ? lc(x) : '';
      const relevant = n === 'src' || n === 'srcset' || n === 'sizes' || n === 'loading'
        || (n === 'crossorigin' && coState(old) !== coState(v))
        || (n === 'referrerpolicy' && rpState(old) !== rpState(v))
        || ((n === 'width' || n === 'height') && lc($.attr(el, 'sizes') || '').trim() === 'auto');
      if (relevant) K.image(el, true);
    }
    else if (t === 'source' && (n === 'srcset' || n === 'sizes' || n === 'media' || n === 'type')) { const p = $.parent(el); if (p && $.kind(p) === 1 && $.name(p) === 'picture') for (let c = $.next(el); c; c = $.next(c)) if ($.kind(c) === 1 && $.name(c) === 'img') K.image(c, true); }
    else if (t === 'track' && n === 'src' && old !== v) trackSrcChanged(el);
    // Setting src starts loading afresh; removing it does nothing by itself.
    else if ((t === 'audio' || t === 'video') && n === 'src') { if (v !== null && $.ns(el) === 0) K.media(el,true); }
    else if ((t === 'audio' || t === 'video') && n === 'muted') K.mutedAttribute(el, old);
    else if (t === 'video' && n === 'poster' && !el[MOVIE]?.pixels) {
      if (!v && !el[MOVIE]?.movie) $.natural(el, 0, 0);
      K.image(el, true);
    }
    else if ((t === 'iframe' || t === 'frame') && (n === 'src' || n === 'srcdoc')) K.frameChanged(el);
    else if (t === 'object' && (n === 'data' || n === 'type')) K.objectChanged(el);
    else if (t === 'embed' && (n === 'src' || n === 'type')) { if (K.isEmbedFrame(el)) K.frameChanged(el); else K.image(el, true); }
    else if (t === 'iframe' && n === 'loading') K.frameDue(el);
    else if (t === 'iframe' && n === 'sandbox') K.sandboxChanged(el);
    else if (t === 'iframe' && n === 'allow') K.allowChanged(el);
    else if (t === 'form' && (n === 'toolname' || n === 'tooldescription')) K.formToolTouched?.();
    else if (t === 'meta' && (n === 'content' || n === 'http-equiv' || n === 'name')) K.meta(el);
    else if (t === 'canvas' && (n === 'width' || n === 'height')) K.canvasSized(el);
    else if (t === 'script' && n === 'async' && v !== null && $.ns(el) === 0) hide(el, FORCE_ASYNC, false);
    else if (t === 'script' && n === 'src' && v !== null && $.ns(el) === 0) K.script(el);
    else if (t === 'link' && (n === 'href' || n === 'rel' || n === 'disabled' || n === 'as')) K.link(el);
    else if (n === 'open') { if (t === 'dialog') { if ((old === null) !== (v === null)) K.dialogChanged(el, v); } else if (t === 'details' && (old === null) !== (v === null)) K.detailsToggled(el, v !== null); }
    if (n === 'inert' && v !== null) K.inertChanged();
    if (n === 'popover' && $.ns(el) === 0) K.popoverChanged(el, old, v);
    if (K.shadows) { if (n === 'slot') { const p = $.parent(el), sr = p && $.kind(p) === 1 ? $.shadow(p, false) : null; if (sr) assignSlots(sr); } else if (n === 'name' && t === 'slot') assignSlots($.root(el)); }
    if ((t === 'input' || t === 'textarea' || t === 'select') &&
        /^(type|value|checked|required|disabled|readonly|multiple|pattern|min|max|step|minlength|maxlength|name|form|size)$/.test(n))
      K.constraintChanged(el);
    // setting an inline handler's attribute replaces the handler
    if (n[0] === 'o' && n[1] === 'n' && `on${n.slice(2)}` in el) {
      const type = n.slice(2), win = /^(body|frameset)$/.test(t) && BODY_EVENTS.has(type) ? G : el, h = win[HAND];
      if (h && type in h) delete h[type];
      if (win !== el && el !== G.document.body) (h || hide(win, HAND, {}))[type] = v === null ? null : inlineHandler(el, type);
      const arr = v === null ? win[LIST] && win[LIST].get(type) : listOf(win, type);
      if (arr) { const i = arr.findIndex(l => l.handler); if (v === null) { if (i >= 0) { arr[i].gone = true; arr.splice(i, 1); } } else if (i < 0) arr.push({ handler: true, capture: false }); }
    }
    }
  }
  const def = el[UP];
  const observed = def && def.observed.includes(n);
  const recalc = faceReactions && !ns && old !== v && (n === 'form' || n === 'disabled' || n === 'id');
  if (recalc) {
    const batch = [];
    if (observed) ceQueue(batch, el, 'attributeChangedCallback', [n, old, v, null]);
    ceFormState(batch, el);
    if (n === 'disabled') ceFieldset(batch, el);
    if (n === 'id') {
      const root = $.root(el);
      ceRetarget(batch, root, old);
      ceRetarget(batch, root, v);
    }
    ceFlush(batch);
  } else if (observed) ceCallback(el, 'attributeChangedCallback', n, old, v, ns === undefined ? null : ns);
};

// --------------------------------------------------------------- shadows
const ASSIGNED = $.symbol('assigned'), MANUAL = $.symbol('manual');
const makeShadow = (host, mode, options) => {
  domWatch[4] = true; K.shadows = true;
  if (options.clonable) treeState.cloneShadows = true;
  hide(host, SMODE, mode);
  const s = $.shadow(host, true, mode === 'closed');
  hide(s, SROOT, options);
  if (options.slotAssignment === 'manual') $.setSlotMode(s, true);
  if (options.registry !== undefined) setRegistry(s, options.registry);
  return s;
};
const isSlot = n => $.kind(n) === 1 && $.name(n) === 'slot' && $.ns(n) === 0;
// The slot a node of a shadow host is shown in.
const slotOf = n => {
  const p = $.parent(n), sr = p && $.kind(p) === 1 && ($.kind(n) === 1 || $.kind(n) === 3) ? $.shadow(p, false) : null;
  if (!sr) return null;
  if (sr[SROOT] && sr[SROOT].slotAssignment === 'manual') {
    const slot = n[INSLOT];
    return slot && $.root(slot) === sr ? slot : null;
  }
  const name = $.kind(n) === 1 ? $.attr(n, 'slot') || '' : '';
  for (const s of $.query(sr, 'slot', true)) if ($.ns(s) === 0 && ($.attr(s, 'name') || '') === name) return s;
  return null;
};
const slotFor = (n, any) => { const s = slotOf(n); return s && (any || $.hostOf($.root(s))[SMODE] !== 'closed') ? s : null; };
if (K._prejit) K._prejit.push(slotOf, docOf, htmlNames, isSlot, isXML, nextElement,
  setStringAttribute, checkElementReceiver, Element.prototype.setAttribute,
  Object.getOwnPropertyDescriptor(Node.prototype, 'textContent').get,
  Object.getOwnPropertyDescriptor(Node.prototype, 'nodeValue').get);
// A slot's nodes.
const slotted = s => { const r = $.root(s), host = isRoot(r) ? $.hostOf(r) : null; if (!host) return []; if (r[SROOT] && r[SROOT].slotAssignment === 'manual') return (s[MANUAL] || []).filter(n => $.parent(n) === host); return $.kids(host, false).filter(n => slotOf(n) === s); };
const flattened = s => { const r = $.root(s); if (!isRoot(r)) return []; let l = slotted(s); if (!l.length) l = $.kids(s, false).filter(n => $.kind(n) === 1 || $.kind(n) === 3); const out = []; for (const n of l) if (isSlot(n) && isRoot($.root(n))) out.push(...flattened(n)); else out.push(n); return out; };
const signalSlot = s => { slotsSignalled.add(s); queueObservers(); };
// Work out again which nodes each slot of a tree shows.
const assignSlots = (root, changed = null) => {
  const all = $.query(root, 'slot', true);
  if (isSlot(root)) all.unshift(root);
  for (const s of all) {
    const now = slotted(s), was = s[ASSIGNED] || [];
    if (s === changed || now.length !== was.length || now.some((n, i) => n !== was[i])) {
      hide(s, ASSIGNED, now);
      signalSlot(s);
    }
  }
};
const slotsAfterInsert = (parent, list) => {
  const sr = $.kind(parent) === 1 ? $.shadow(parent, false) : null, r = $.root(parent);
  if (sr) assignSlots(sr);
  if (isRoot(r)) {
    if (isSlot(parent) && !slotted(parent).length) signalSlot(parent);
    if (list.some(n => $.kind(n) === 1 && (isSlot(n) || $.query(n, 'slot', false)))) assignSlots(r);
  }
};
const slotsAfterRemove = (parent, node, slot) => {
  const r = $.root(parent);
  if (slot) assignSlots($.root(slot));
  if (isRoot(r) && isSlot(parent) && !slotted(parent).length) signalSlot(parent);
  if ($.kind(node) === 1 && (isSlot(node) || $.query(node, 'slot', false))) { if (isRoot(r)) assignSlots(r); assignSlots(node); }
};

// ------------------------------------------------------- custom elements
const CE_DATA = $.symbol('custom element definitions'), CE_REG = $.symbol('registry');
const ctorNames = new Map();
const reservedNames = new Set(['annotation-xml','color-profile','font-face','font-face-src',
  'font-face-uri','font-face-format','font-face-name','missing-glyph']);
const ceValid = name => /^[a-z]/.test(name) && name.includes('-') &&
  !/[A-Z]/.test(name) && okElementName(name) && !reservedNames.has(name);
const ceInvalid = name => new DOMException(`"${name}" is not a valid custom element name`, 'SyntaxError');
const ceStrings = seq => {
  if (seq === undefined) return [];
  if (seq === null || typeof seq !== 'object' && typeof seq !== 'function') throw new TypeError('Expected a sequence of strings');
  const list = [];
  for (const v of seq) list.push(str(v));
  return list;
};
// The upgrade candidates are a snapshot in shadow-including tree order.
// Iterating with a stack also handles deeply nested shadow trees.
const watchCustom = () => customs.size || K.realms || K.scoped;
const customTree = root => {
  if (!K.shadows && !K.realms) {
    const kind = $.kind(root);
    if (kind === 1) return $.first(root) ? inclusive(root) : [root];
    return kind === 9 || kind === 11 ? $.query(root, '*', true) : [];
  }
  const elements = [], stack = [root];
  while (stack.length) {
    const n = stack.pop();
    if ($.kind(n) === 1) elements.push(n);
    const kids = $.kids(n, true);
    for (let i=kids.length-1; i>=0; i--) stack.push(kids[i]);
    if ($.kind(n) === 1) {
      const shadow = $.shadow(n, false);
      if (shadow) stack.push(shadow);
    }
  }
  return elements;
};
const checkRegistry = registry => {
  if (registry !== null && !registry?.[CE_DATA]) throw new TypeError('Expected a custom element registry');
};
const setRegistry = (node, registry) => {
  K.scoped = true;
  hide(node, CE_REG, registry);
};
const registryFor = el => {
  if (el[CE_REG] !== undefined) return el[CE_REG];
  if (K.scoped || K.realms) {
    const root = $.root(el);
    if ($.kind(root) === 11 && root[CE_REG] !== undefined) return root[CE_REG];
  }
  const d = docOf(el);
  return d === G.document ? defaultRegistry : d[CE_REG] || d.defaultView?.customElements || null;
};
// A DOM operation enqueues all of its reactions before invoking them.
// Reentering on a different element drains that element's older callbacks
// first. The queue stays on the element even across same-origin documents.
const CE_QUEUE = $.symbol('pending element reactions'), CE_UPGRADING = $.symbol('current upgrade definition');
const ceQueue = (batch, el, method, args = []) => {
  const cb = method && el[UP]?.[method];
  if (method && !cb) return;
  const list = el[CE_QUEUE] || hide(el, CE_QUEUE, []);
  list.push([cb,args]);
  batch.push(el);
};
const ceFlush = batch => {
  for (const el of batch) {
    const list = el[CE_QUEUE];
    while (list?.length) {
      const [cb,args] = list.shift();
      if (cb) guarded(() => Reflect.apply(cb, el, args));
      else if (el[UP] === undefined) upgrade(el, $.connected(el));
    }
    if (list) delete el[CE_QUEUE];
  }
};
const ceCallback = (el,method,...args) => {
  if (!el[UP]?.[method]) return;
  const batch = [];
  ceQueue(batch,el,method,args);
  ceFlush(batch);
};
// Cache only states with a registered reaction. A detached component
// starts with no owner and enabled; its disabled state can still change
// under a detached fieldset. Compare before flushing so reentry sees the
// new state, and append to the same per-element queue as connection events.
const CE_FORM = $.symbol('last custom element form owner');
const CE_DISABLED = $.symbol('last custom element disabled state');
// Index only connected custom elements that observe an explicit form ID.
// Mutating an ID can then recheck its subscribers, not the whole document.
const CE_FORM_REG = $.symbol('custom element explicit form subscription');
const CE_FORM_IDS = $.symbol('custom element explicit form IDs in tree');
let faceReactions = false;
const ceTrackFormId = el => {
  const id = $.connected(el) ? $.attr(el, 'form') : null;
  const root = id ? $.root(el) : null, old = el[CE_FORM_REG];
  if (old && old.root === root && old.id === id) return;
  if (old) {
    const ids = old.root[CE_FORM_IDS], set = ids.get(old.id);
    set.delete(el);
    if (!set.size) ids.delete(old.id);
    delete el[CE_FORM_REG];
  }
  if (root) {
    const ids = root[CE_FORM_IDS] || hide(root, CE_FORM_IDS, new Map());
    let set = ids.get(id);
    if (!set) ids.set(id, set = new Set());
    set.add(el);
    hide(el, CE_FORM_REG, {root,id});
  }
};
const ceRetarget = (batch, root, id) => {
  if (!id) return;
  const set = root[CE_FORM_IDS]?.get(id);
  if (set) for (const el of [...set]) ceFormState(batch, el);
};
const ceRetargetSubtree = (batch, root, node) => {
  if (!root[CE_FORM_IDS]?.size || $.kind(node) !== 1) return;
  const ids = new Set(), own = $.attr(node, 'id');
  if (own) ids.add(own);
  if ($.first(node)) for (const child of $.query(node, '[id]', true)) ids.add($.attr(child, 'id'));
  for (const id of ids) ceRetarget(batch, root, id);
};
const ceFormState = (batch, el) => {
  const d = el[UP];
  if (!d?.formAssociated) return;
  if (d.formAssociatedCallback) {
    ceTrackFormId(el);
    const owner = formOf(el) ?? null;
    if (owner !== (el[CE_FORM] ?? null)) {
      hide(el, CE_FORM, owner);
      ceQueue(batch, el, 'formAssociatedCallback', [owner]);
    }
  }
  if (d.formDisabledCallback) {
    const disabled = !!$.disabled(el);
    if (disabled !== !!el[CE_DISABLED]) {
      hide(el, CE_DISABLED, disabled);
      ceQueue(batch, el, 'formDisabledCallback', [disabled]);
    }
  }
};
const isFormLegend = el => $.kind(el) === 1 && $.ns(el) === 0 && $.name(el) === 'legend';
const ceFieldset = (batch, el) => {
  if (!el || $.kind(el) !== 1 || $.ns(el) !== 0 || $.name(el) !== 'fieldset') return;
  // Disabled fieldsets do not cross shadow roots.
  for (const child of $.query(el, '*', true)) ceFormState(batch, child);
};
const disconnectCustom = (node, batch, moving) => {
  const reactions = batch || [];
  for (const el of customTree(node)) {
    if (!moving || !el[UP]?.connectedMoveCallback) ceQueue(reactions, el, 'disconnectedCallback');
    if (!moving && faceReactions) ceFormState(reactions, el);
  }
  if (!batch) ceFlush(reactions);
};
const upgrade = (el, connected, registry = registryFor(el)) => {
  if (el[UP] === false || $.ns(el) !== 0) return;
  if (!el[UP]) {
    const def = registry?.[CE_DATA]?.defs.get(customName(el));
    if (!def || def.tag !== $.name(el)) return;
    // Save the reactions before construction. Changes inside the constructor
    // cannot enqueue another upgrade or alter this list.
    const attrs = [];
    if (def.observed.length) for (const n of $.attrNames(el)) {
      if (def.observed.includes(n)) attrs.push([n, null, $.attr(el,n), null]);
    }
    hide(el, UP, false);
    hide(el, CE_UPGRADING, def);
    def.stack.push(el);
    try {
      if (new def.ctor() !== el) throw new TypeError('A custom element upgrade must return the original element');
    } catch (e) {
      def.report(e);
      return;
    } finally { def.stack.pop(); delete el[CE_UPGRADING]; }
    hide(el, UP, def);
    if (def.formAssociated) $.setState(el, $.state(el) | 64);
    if (registry !== defaultRegistry) setRegistry(el, registry);
    const batch = [];
    for (const args of attrs) ceQueue(batch, el, 'attributeChangedCallback', args);
    if (connected) ceQueue(batch, el, 'connectedCallback');
    if (faceReactions) ceFormState(batch, el);
    ceFlush(batch);
  } else if (connected) {
    const batch = [];
    ceQueue(batch, el, 'connectedCallback');
    if (faceReactions) ceFormState(batch, el);
    ceFlush(batch);
  }
};
const upgradeTree = (root, registry = defaultRegistry) => {
  for (const el of customTree(root)) if (el[UP] === undefined && registryFor(el) === registry) upgrade(el, $.connected(el), registry);
};
class CustomElementRegistry {
  constructor() {
    hide(this, CE_DATA, {defs:new Map(), waiting:new Map(), running:false});
  }
  define(name, ctor, opts) {
    need(2, arguments, "'define' on 'CustomElementRegistry'");
    name = str(name);
    if (!$.isConstructor(ctor)) throw new TypeError('The element constructor is not constructible');
    const extend = opts?.extends, is = extend === undefined ? null : name;
    const tag = is ? str(extend) : name;
    if (!ceValid(name)) throw ceInvalid(name);
    const data = this[CE_DATA];
    if (data.defs.has(name) || ctorNames.has(ctor)) fail('NotSupportedError', 'This name or constructor has already been registered');
    if (is && (ceValid(tag) || !tag || $.create(1, tag) instanceof G.HTMLUnknownElement)) fail('NotSupportedError', 'Expected a built-in HTML element');
    if (data.running) fail('NotSupportedError', 'A custom element definition is already in progress');
    const def = { name, tag, is, ctor, stack: [], registry: this,
      report: K.realms && $.callbackHook(ctor) || report };
    data.running = true;
    try {
      const proto = ctor.prototype;
      if (!proto || typeof proto !== 'object' && typeof proto !== 'function') throw new TypeError('A custom element must have an object prototype');
      def.proto = proto;
      const callback = key => {
        const cb = proto[key];
        if (cb !== undefined && typeof cb !== 'function') throw new TypeError(key+' must be callable');
        def[key] = cb;
      };
      for (const key of ['connectedCallback','disconnectedCallback','connectedMoveCallback','adoptedCallback','attributeChangedCallback']) callback(key);
      def.observed = def.attributeChangedCallback ? ceStrings(ctor.observedAttributes) : [];
      const disabled = ceStrings(ctor.disabledFeatures);
      def.noShadow = disabled.includes('shadow');
      def.noInternals = disabled.includes('internals');
      def.formAssociated = !!ctor.formAssociated;
      if (def.formAssociated) for (const key of ['formAssociatedCallback','formResetCallback','formDisabledCallback','formStateRestoreCallback']) callback(key);
    } finally { data.running = false; }
    data.defs.set(name, def);
    if (def.formAssociatedCallback || def.formDisabledCallback) faceReactions = true;
    if (def.formAssociatedCallback) domWatch[5] = true;
    ctorNames.set(ctor, def);
    if (this === defaultRegistry) {
      // Only a successful constructor installs the custom prototype.
      $.proto(name, HTMLElement.prototype);
    }
    if (this === defaultRegistry || K.scoped) {
      const candidates = K.shadows ? customTree(G.document) : $.query(G.document, '*', true);
      for (const el of candidates) if (el[UP] === undefined && $.name(el) === tag &&
          customName(el) === name && registryFor(el) === this) upgrade(el, $.connected(el), this);
    }
    const w = data.waiting.get(name);
    if (w) { data.waiting.delete(name); w.resolve(ctor); }
  }
  get(name) { need(1, arguments, "'get' on 'CustomElementRegistry'"); return this[CE_DATA].defs.get(str(name))?.ctor; }
  getName(ctor) {
    if (typeof ctor !== 'function') throw new TypeError('Expected a constructor');
    const d = ctorNames.get(ctor);
    return d?.registry === this ? d.name : null;
  }
  whenDefined(name) {
    try {
      need(1, arguments, "'whenDefined' on 'CustomElementRegistry'");
      name = str(name);
      if (!ceValid(name)) return Promise.reject(ceInvalid(name));
      const data = this[CE_DATA];
      if (data.defs.has(name)) return Promise.resolve(data.defs.get(name).ctor);
      let w = data.waiting.get(name);
      if (!w) { w = {}; w.promise = new Promise(r => w.resolve = r); data.waiting.set(name, w); }
      return w.promise;
    } catch (e) { return Promise.reject(e); }
  }
  initialize(root) {
    isNode(root,'initialize');
    if ($.kind(root) !== 1 && $.kind(root) !== 9 && !isRoot(root)) fail('NotSupportedError', 'Expected a document, element or shadow root');
    if (this === defaultRegistry && docOf(root) !== G.document) fail('NotSupportedError', 'A global registry belongs to its own document');
    if (registryFor(root) === null) setRegistry(root,this);
    for (const el of customTree(root)) {
      if (registryFor(el) === null) setRegistry(el, this);
      if (registryFor(el) === this && el[UP] === undefined && $.connected(el)) upgrade(el, true, this);
    }
  }
  upgrade(root) { isNode(root,'upgrade'); upgradeTree(root, this); }
}
const defaultRegistry = new CustomElementRegistry(), customs = defaultRegistry[CE_DATA].defs;
tag(CustomElementRegistry, 'CustomElementRegistry');

// CSSOM View normalizes NaN and both infinities before scrolling.
const finiteScrollOffset = v => { v = +v; return Number.isFinite(v) ? v : 0; };
// The scroll methods, of an element or (without one) the window.
K.scrolls = (a, by, n) => {
  let o = { left: a[0], top: a[1] }, behavior = 'auto';
  if (a.length < 2) {
    o = a[0] ?? {};
    if (typeof o !== 'object' && typeof o !== 'function') return Promise.reject(new TypeError('The options are not an object'));
    const b = o.behavior;
    if (b !== undefined) behavior = str(b);
    if (!['auto', 'instant', 'smooth'].includes(behavior)) return Promise.reject(new TypeError(`'${behavior}' is not a valid scroll behavior`));
  }
  const leftArg = o.left, x = leftArg === undefined ? undefined : finiteScrollOffset(leftArg);
  const topArg = o.top, y = topArg === undefined ? undefined : finiteScrollOffset(topArg);
  // Reading the viewport forces layout. A no-op at the origin must not
  // commit transient styles between two writes. An active scroll still
  // needs to be interrupted even if it has not moved a pixel yet.
  if (!n && !by && x === 0 && y === 0 &&
      !scrollMotions.has(document) && $.atScrollOrigin()) return Promise.resolve({interrupted:false});
  const left = by || x === undefined ? (n ? n.scrollLeft : G.scrollX) + (x ?? 0) : x;
  const top = by || y === undefined ? (n ? n.scrollTop : G.scrollY) + (y ?? 0) : y;
  const z = n ? $.zoom(n) : 1;
  const job = K.scroll(n || document, left * z, top * z, null, behavior);
  return job ? job.promise : Promise.resolve({interrupted:false});
};
// Offsets in a body that isn't positioned are the document's.
K.offsetBase = p => (p && $.name(p) === 'body' && $.style(p, 'position') === 'static' ? null : p);
const innerFragment = v => {
  const f = $.create(11);
  str(v === null ? '' : v).split(/\r\n|\r|\n/).forEach((l, i) => { if (i) rawInsert(f, $.create(1, 'br'), null); if (l) rawInsert(f, textIn(G.document, l), null); });
  return f;
};
const datasetOf = el => cached(el, 'dataset', () => {
  const name = k => (typeof k !== 'string' || /-[a-z]/.test(k) ? null : 'data-' + k.replace(/[A-Z]/g, c => '-' + c.toLowerCase()));
  const at = k => { const n = name(k); if (n === null) return null; const x = findAttrNS(el, null, n); return x ? x.value : null; };
  const put = (k, v) => {
    const n = name(k);
    if (n === null) fail('SyntaxError', `Failed to set a named property '${k}' on 'DOMStringMap': '${k}' is not a valid property name.`);
    if (!okAttrName(n)) badChar(`Failed to set a named property '${k}' on 'DOMStringMap': '${n}' is not a valid attribute name.`);
    const x = findAttrNS(el, null, n);
    putAttr(el, x || { name: n, local: n, i: 0, ns: null }, str(v));
  };
  return $.exoticDefine(new Proxy(Object.create(DOMStringMap.prototype), Object.assign(Object.create(null), {
    get: (t, k) => { const v = at(k); return v === null ? t[k] : v; },
    set: (t, k, v) => { if (typeof k === 'symbol') { t[k] = v; return true; } put(k, v); return true; },
    defineProperty: (t, k, d) => { if (typeof k === 'symbol') return Reflect.defineProperty(t, k, d); if ('get' in d || 'set' in d) return false; put(k, d.value); return true; },
    has: (t, k) => at(k) !== null || k in t,
    deleteProperty: (t, k) => { const n = name(k); if (n !== null) { const x = findAttrNS(el, null, n); if (x) dropAttr(el, x); } else if (typeof k === 'symbol') delete t[k]; return true; },
    ownKeys: t => [...attrsOf(el).filter(a => a.i === 0 && /^data-[^A-Z]*$/.test(a.local)).map(a => a.local.slice(5).replace(/-([a-z])/g, (m, c) => c.toUpperCase())), ...Reflect.ownKeys(t)],
    getOwnPropertyDescriptor: (t, k) => { const v = at(k); return v === null ? Reflect.getOwnPropertyDescriptor(t, k) : { value: v, writable: true, enumerable: true, configurable: true }; },
  })));
});
K.draggable = el => {
  if ($.ns(el) !== 0) return false;
  const state = lc($.attr(el, 'draggable') || '');
  if (state === 'true' || state === 'false') return state === 'true';
  return $.name(el) === 'img' || ($.name(el) === 'a' && $.attr(el, 'href') !== null);
};
const FOCUS_IN = $.symbol('focus in'), BLUR_IN = $.symbol('blur in');
K.FOCUS_IN = FOCUS_IN; K.BLUR_IN = BLUR_IN;
const focusNode = (el, opts) => { const d = docOf(el); (d && d[FOCUS_IN] ? d[FOCUS_IN] : K.focus)(el, opts); };
const blurNode = el => { const d = docOf(el); if (d && d[BLUR_IN]) d[BLUR_IN](el); else if ($.focus() === el) K.focus(null); };
class HTMLElement extends Element {
  constructor() {
    const t = new.target;
    const d = ctorNames.get(t);
    if (!d) throw new TypeError('Illegal constructor');
    const stack = d.stack;
    if (stack.length) {
      const current = stack[stack.length-1];
      if (!current) throw new TypeError('This element has already been constructed');
      stack[stack.length-1] = null;
      return Object.setPrototypeOf(current, d.proto);
    }
    const el = $.create(1, d.tag);
    if (d.is) $.setAttr(el, 'is', d.is);
    hide(el, UP, d);
    if (d.formAssociated) $.setState(el, $.state(el) | 64);
    if (d.registry !== defaultRegistry) setRegistry(el, d.registry);
    return Object.setPrototypeOf(el, d.proto);
  }
  get style() { return cached(this, 'style', () => inlineStyle(this)); }
  set style(v) { Reflect.set(this.style, 'cssText', v); }
  get attributeStyleMap() { return cached(this, 'stylemap', () => declaredMap(...inlineBlock(this))); }
  set style(v) { Reflect.set(this.style, 'cssText', v); }
  get dataset() { return datasetOf(this); }
  get innerText() { return $.connected(this) ? $.innerText(this) : $.text(this); }
  set innerText(v) {
    replaceAll(this, innerFragment(v));
  }
  get hidden() { const v = $.attr(this, 'hidden'); return v === null ? false : lc(v) === 'until-found' ? 'until-found' : true; }
  set hidden(v) { if (typeof v === 'string' && lc(v) === 'until-found') this.setAttribute('hidden', 'until-found'); else if (v) this.setAttribute('hidden', ''); else this.removeAttribute('hidden'); }
  get tabIndex() { return countIn($.attr(this, 'tabindex')) ?? K.defaultTabIndex(this); }
  set tabIndex(v) { this.setAttribute('tabindex', toLong(v)); }
  get contentEditable() { const v = lc($.attr(this, 'contenteditable') ?? 'inherit'); return v === '' ? 'true' : v === 'true' || v === 'false' || v === 'plaintext-only' ? v : 'inherit'; }
  set contentEditable(v) { v = lc(str(v)); if (v === 'inherit') this.removeAttribute('contenteditable'); else if (v === 'true' || v === 'false' || v === 'plaintext-only') this.setAttribute('contenteditable', v); else throw new DOMException(`The value provided ('${v}') is not one of 'true', 'false', 'plaintext-only', or 'inherit'.`, 'SyntaxError'); }
  get isContentEditable() { let e = this; while (e && $.kind(e) === 1) { const v = $.attr(e, 'contenteditable'); if (v !== null) return v !== 'false'; e = $.parent(e); } return !!e && $.kind(e) === 9 && e.designMode === 'on'; }
  get draggable() { return K.draggable(this); }
  set draggable(v) { this.setAttribute('draggable', !!v); }
  get offsetWidth() { if (!$.isNode(this) || $.kind(this) !== 1) illegal(); K.motionCheck(); return Math.round($.metrics(this, true, true)); }
  get offsetHeight() { if (!$.isNode(this) || $.kind(this) !== 1) illegal(); K.motionCheck(); return Math.round($.metrics(this, false, true)); }
  get scrollParent() {
    if (!$.isNode(this) || $.kind(this) !== 1) illegal();
    if (!$.connected(this) || !$.rects(this).length) return null;
    for (let p = $.parent(this); p && $.kind(p) === 1; p = $.parent(p)) {
      const ox = $.style(p, 'overflow-x'), oy = $.style(p, 'overflow-y');
      if (ox !== 'visible' && ox !== 'clip' || oy !== 'visible' && oy !== 'clip') return p;
    }
    return document.scrollingElement;
  }
  get offsetParent() {
    if (!$.rects(this).length || $.name(this) === 'body') return null;
    // A top-layer box is positioned independently of its DOM ancestors.
    if (K.overlayState?.get(this) ?? !!($.state(this) & (256 | 512))) return null;
    const selfPos = $.style(this, 'position');
    const isFixedCB = e => {
      if ($.ns(e) === 1 && $.name(e) === 'foreignObject') return true;
      const tf = $.style(e, 'transform'); if (tf && tf !== 'none') return true;
      const fl = $.style(e, 'filter'); if (fl && fl !== 'none') return true;
      const bf = $.style(e, 'backdrop-filter'); if (bf && bf !== 'none') return true;
      const ps = $.style(e, 'perspective'); if (ps && ps !== 'none') return true;
      const ct = $.style(e, 'contain'); if (ct && /\b(?:paint|layout|strict|content)\b/.test(ct)) return true;
      const wc = $.style(e, 'will-change'); if (wc && /\b(?:transform|filter|backdrop-filter|perspective)\b/.test(wc)) return true;
      return false;
    };
    const flatUp = n => {
      if (K.shadows) { const s = slotFor(n, true); if (s) return s; }
      const p = $.parent(n);
      if (p) return $.kind(p) === 11 ? $.hostOf(p) : p;
      return $.kind(n) === 11 ? $.hostOf(n) : null;
    };
    const z = $.zoom(this);
    let fixed = $.style(this, 'position') === 'fixed';
    let foundFixedCB = !fixed;
    for (let p = flatUp(this); p && $.kind(p) === 1; p = flatUp(p)) {
      const pos = $.style(p, 'position');
      if (fixed) {
        if (!foundFixedCB) {
          if (isFixedCB(p)) {
            foundFixedCB = true;
            if (encloses(p, this)) return p;
          }
          continue;
        }
      } else if (pos === 'fixed') {
        if (encloses(p, this)) return p;
        fixed = true;
        foundFixedCB = false;
        continue;
      }
      if (encloses(p, this) && ($.name(p) === 'body' || $.zoom(p) !== z || pos !== 'static' || isFixedCB(p) || (selfPos === 'static' && ['td', 'th', 'table'].includes($.name(p))))) return p;
    }
    return null;
  }
  get offsetTop() { K.motionCheck(); const p = this.offsetParent; return Math.round($.offset(this, K.offsetBase(p))[1] / $.zoom(this)); }
  get offsetLeft() { K.motionCheck(); const p = this.offsetParent; return Math.round($.offset(this, K.offsetBase(p))[0] / $.zoom(this)); }
  click() { if (!$.disabled(this)) K.click(this, new PointerEvent('click', { bubbles: true, cancelable: true, composed: true, view: G, detail: 0, pointerId: -1 }), false); }
  focus(opts) { focusNode(this, opts); }
  blur() { blurNode(this); }
  attachInternals() {
    if (!(this instanceof HTMLElement)) throw new TypeError('Illegal invocation');
    const def = this[UP] || this[CE_UPGRADING];
    if (!def || def.is || def.noInternals || this[ATTACHED_INTERNALS]) {
      fail('NotSupportedError', 'Element internals cannot be attached to this element');
    }
    const internals = Object.create(ElementInternals.prototype);
    const states = Object.create(CustomStateSet.prototype);
    hide(states, STATE_SET, { element: this, set: new Set() });
    hide(internals, INTERNALS_TARGET, { element: this, states, aria: Object.create(null), shadowRoot: $.shadow(this, false) });
    hide(this, ATTACHED_INTERNALS, internals);
    if (def.formAssociated) hide(this, INTERNALS, { flags: {}, message: '', anchor: this });
    return internals;
  }
}
tag(HTMLElement, 'HTMLElement');
const ATTACHED_INTERNALS = $.symbol('attached internals'), INTERNALS_TARGET = $.symbol('internals target');
const internalsData = i => {
  const d = i?.[INTERNALS_TARGET];
  if (!d) throw new TypeError('Illegal invocation');
  return d;
};
const internalsControl = i => {
  const { element } = internalsData(i);
  if (!formAssociated(element)) fail('NotSupportedError', 'The target is not a form-associated custom element');
  return element;
};
class ElementInternals {
  constructor() { throw new TypeError('Illegal constructor'); }
  setFormValue(value) {
    need(1, arguments, "'setFormValue' on 'ElementInternals'");
    const element = internalsControl(this);
    if (value instanceof FormData) {
      const snapshot = new FormData();
      snapshot._l = value._l.map(([name, entry]) => [name, entry]);
      hide(element, FORMVALUE, snapshot);
    } else {
      hide(element, FORMVALUE, value === null || isWebFile(value) ? value : str(value).toWellFormed());
    }
  }
  setValidity(flags, message = '', anchor) {
    const element = internalsControl(this);
    const values = dictionary(flags, "'setValidity' on 'ElementInternals'"), next = {};
    for (const flag of FLAWS) next[flag] = Boolean(values[flag]);
    message = str(message).replace(/\r\n?/g, '\n');
    const invalid = Object.values(next).some(Boolean);
    if (invalid && !message) throw new TypeError('An invalid control needs a validation message');
    if (anchor !== undefined && (!(anchor instanceof HTMLElement) || $.ns(anchor) !== 0)) throw new TypeError('The validation anchor must be an HTML element');
    const state = element[INTERNALS];
    state.flags = next;
    state.message = invalid ? message : '';
    syncControl(element);
    if (anchor !== undefined) {
      let current = anchor;
      while (current && current !== element && !$.contains(element, current)) {
        const root = $.root(current);
        current = $.kind(root) === 11 ? $.hostOf(root) : null;
      }
      if (!current) fail('NotFoundError', 'The validation anchor must be within the control');
    }
    state.anchor = anchor ?? element;
  }
  get states() { return internalsData(this).states; }
  get shadowRoot() { return internalsData(this).shadowRoot; }
  get form() { return formOf(internalsControl(this)); }
  get labels() { return labelsOf(internalsControl(this)); }
  get willValidate() { return validates(internalsControl(this)); }
  get validity() { return validityOf(internalsControl(this)); }
  // Candidacy does not hide a disabled custom control's stored message.
  get validationMessage() { return internalsControl(this)[INTERNALS].message; }
  checkValidity() { return checkValid(internalsControl(this)); }
  reportValidity() { return validateControls([internalsControl(this)], true); }
}
tag(ElementInternals, 'ElementInternals');
// CustomStateSet, a setlike<DOMString>. The engine keeps a copy on the
// element for :state(), so every change goes to both.
const STATE_SET = $.symbol('custom states');
const SET_OPS = (() => {
  const call = f => Function.prototype.call.bind(f);
  const P = Set.prototype;
  return { has: call(P.has), add: call(P.add), delete: call(P.delete), clear: call(P.clear), values: call(P.values), forEach: call(P.forEach), size: call(Object.getOwnPropertyDescriptor(P, 'size').get) };
})();
const stateData = s => {
  const d = s?.[STATE_SET];
  if (!d) throw new TypeError('Illegal invocation');
  return d;
};
class CustomStateSet {
  constructor() { illegal(); }
  get size() { return SET_OPS.size(stateData(this).set); }
  has(value) { const { set } = stateData(this); need(1, arguments, "'has' on 'CustomStateSet'"); return SET_OPS.has(set, `${value}`); }
  add(value) {
    const { element, set } = stateData(this);
    need(1, arguments, "'add' on 'CustomStateSet'");
    const name = `${value}`;
    SET_OPS.add(set, name);
    $.setCustomState(element, name, true);
    return this;
  }
  delete(value) {
    const { element, set } = stateData(this);
    need(1, arguments, "'delete' on 'CustomStateSet'");
    const name = `${value}`, had = SET_OPS.delete(set, name);
    if (had) $.setCustomState(element, name, false);
    return had;
  }
  clear() {
    const { element, set } = stateData(this);
    SET_OPS.forEach(set, name => $.setCustomState(element, name, false));
    SET_OPS.clear(set);
  }
  entries() { const { set } = stateData(this); return Set.prototype.entries.call(set); }
  values() { return SET_OPS.values(stateData(this).set); }
  forEach(callback, self = undefined) {
    const { set } = stateData(this);
    if (typeof callback !== 'function') throw new TypeError("Failed to execute 'forEach' on 'CustomStateSet': parameter 1 is not of type 'Function'.");
    SET_OPS.forEach(set, v => callback.call(self, v, v, this));
  }
}
for (const key of ['keys', Symbol.iterator]) Object.defineProperty(CustomStateSet.prototype, key, { value: CustomStateSet.prototype.values, writable: true, configurable: true, enumerable: key === 'keys' });
tag(CustomStateSet, 'CustomStateSet');
// What an element's internals say of an ARIA attribute it doesn't have.
const internalsAria = (el, attr) => el[ATTACHED_INTERNALS]?.[INTERNALS_TARGET].aria[attr];
class DOMStringMap {}
tag(DOMStringMap, 'DOMStringMap');
// HTML Sanitizer API (setHTML / Sanitizer)
const SAN_UNSAFE = new Set(['script', 'iframe', 'object', 'embed', 'frame', 'frameset', 'base', 'applet', 'param', 'use']);
const SAN_DEFAULT_DROP = new Set(['script', 'style', 'iframe', 'object', 'embed', 'frame', 'frameset', 'base', 'meta', 'link', 'noscript', 'noframes', 'noembed', 'plaintext', 'xmp', 'applet', 'param', 'title']);
const SAN_DEFAULT_KEEP = new Set(['a', 'abbr', 'address', 'article', 'aside', 'b', 'bdi', 'bdo', 'blockquote', 'body', 'br', 'caption', 'cite', 'code', 'col', 'colgroup', 'data', 'dd', 'del', 'details', 'dfn', 'dialog', 'dir', 'div', 'dl', 'dt', 'em', 'figcaption', 'figure', 'footer', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'head', 'header', 'hgroup', 'hr', 'html', 'i', 'img', 'ins', 'kbd', 'li', 'main', 'map', 'area', 'mark', 'menu', 'nav', 'ol', 'p', 'picture', 'pre', 'q', 'rp', 'rt', 'ruby', 's', 'samp', 'search', 'section', 'small', 'source', 'span', 'strong', 'sub', 'summary', 'sup', 'table', 'tbody', 'td', 'template', 'tfoot', 'th', 'thead', 'time', 'tr', 'u', 'ul', 'var', 'wbr', 'audio', 'video', 'track', 'meter', 'progress', 'output', 'label', 'fieldset', 'legend', 'optgroup', 'option', 'select', 'datalist', 'button', 'input', 'textarea', 'form']);
const SAN_URL_ATTRS = new Set(['href', 'src', 'action', 'formaction', 'xlink:href']);
const normElSpec = e => {
  if (typeof e === 'string' || typeof e !== 'object' || e === null) return { name: str(e), namespace: NS[0] };
  if (e.attributes !== undefined && e.removeAttributes !== undefined) throw new TypeError('Cannot specify both attributes and removeAttributes on an element');
  return { name: str(e.name), namespace: e.namespace === undefined ? NS[0] : e.namespace === null ? null : str(e.namespace), attributes: e.attributes, removeAttributes: e.removeAttributes };
};
const normAttrSpec = a => typeof a === 'string' || typeof a !== 'object' || a === null ? { name: str(a), namespace: null } : { name: str(a.name), namespace: a.namespace === undefined || a.namespace === null ? null : str(a.namespace) };
const normalizeSanitizer = s => {
  if (s === undefined || s === null) return { defaultMode: true, comments: false, dataAttributes: true };
  if (s instanceof Sanitizer) return s._cfg;
  if (typeof s !== 'object') throw new TypeError('Invalid sanitizer configuration');
  if (s.elements !== undefined && s.removeElements !== undefined) throw new TypeError('Cannot specify both elements and removeElements');
  if (s.attributes !== undefined && s.removeAttributes !== undefined) throw new TypeError('Cannot specify both attributes and removeAttributes');
  const cfg = {
    defaultMode: false,
    elements: s.elements ? s.elements.map(normElSpec) : null,
    removeElements: s.removeElements ? s.removeElements.map(normElSpec) : null,
    replaceWithChildrenElements: s.replaceWithChildrenElements ? s.replaceWithChildrenElements.map(normElSpec) : null,
    attributes: s.attributes ? s.attributes.map(normAttrSpec) : null,
    removeAttributes: s.removeAttributes ? s.removeAttributes.map(normAttrSpec) : null,
    comments: s.comments !== undefined ? !!s.comments : false,
    dataAttributes: s.dataAttributes !== undefined ? !!s.dataAttributes : true,
  };
  return cfg;
};
const mergeAdjacentText = root => {
  let c = $.first(root);
  while (c) {
    const k = $.kind(c);
    if (k === 3) {
      let nx = $.next(c);
      while (nx && $.kind(nx) === 3) {
        $.setData(c, $.data(c) + $.data(nx));
        const after = $.next(nx);
        $.remove(nx);
        nx = after;
      }
      c = nx;
    } else {
      if (k === 1) {
        mergeAdjacentText(c);
        if ($.name(c) === 'template' && $.ns(c) === 0) mergeAdjacentText(c.content);
      }
      c = $.next(c);
    }
  }
};
// unsafe: remove only what the configuration names.
const sanitizeNode = (root, rawCfg, unsafe = false) => {
  const cfg = rawCfg && typeof rawCfg === 'object' && 'defaultMode' in rawCfg ? rawCfg : normalizeSanitizer(rawCfg);
  const elKey = (name, ns) => `${ns ?? ''}|${name}`;
  const allowEls = cfg.elements ? new Map(cfg.elements.map(e => [elKey(e.name, e.namespace), e])) : null;
  const dropEls = cfg.removeElements ? new Set(cfg.removeElements.map(e => elKey(e.name, e.namespace))) : null;
  const unwrapEls = cfg.replaceWithChildrenElements ? new Set(cfg.replaceWithChildrenElements.map(e => elKey(e.name, e.namespace))) : null;
  const allowAttrs = cfg.attributes ? new Set(cfg.attributes.map(a => elKey(a.name, a.namespace))) : null;
  const dropAttrs = cfg.removeAttributes ? new Set(cfg.removeAttributes.map(a => elKey(a.name, a.namespace))) : null;
  const walk = parent => {
    let c = $.first(parent);
    while (c) {
      const nx = $.next(c);
      const k = $.kind(c);
      if (k === 8) {
        if (!cfg.comments) $.remove(c);
      } else if (k === 1) {
        const nm = $.name(c), ns = NS[$.ns(c)] || null, key = elKey(nm, ns);
        let action = 'keep', elRule = null;
        if (dropEls && dropEls.has(key)) action = 'drop';
        else if (unwrapEls && unwrapEls.has(key)) action = 'unwrap';
        else if (!unsafe && SAN_UNSAFE.has(nm) && (ns === NS[0] || (ns === NS[1] && nm === 'script'))) action = 'drop';
        else if (allowEls) { elRule = allowEls.get(key); if (!elRule) action = 'drop'; }
        else if (cfg.defaultMode) {
          if (ns !== NS[0] || SAN_DEFAULT_DROP.has(nm) || !SAN_DEFAULT_KEEP.has(nm)) action = 'drop';
        }
        if (action === 'drop') { $.remove(c); }
        else if (action === 'unwrap') {
          walk(c);
          while ($.first(c)) { const gc = $.first(c); $.remove(gc); $.insert(parent, gc, c); }
          $.remove(c);
        } else {
          // Sanitize attributes
          const perAllow = elRule?.attributes ? new Set(elRule.attributes.map(a => elKey(normAttrSpec(a).name, normAttrSpec(a).namespace))) : null;
          const perDrop = elRule?.removeAttributes ? new Set(elRule.removeAttributes.map(a => elKey(normAttrSpec(a).name, normAttrSpec(a).namespace))) : null;
          for (const a of [...attrsOf(c)]) {
            const ak = elKey(a.local, a.ns);
            const isData = !a.ns && a.local.startsWith('data-');
            const isEvent = !a.ns && a.local.startsWith('on');
            let keepAttr = true;
            if (isEvent && !unsafe) keepAttr = false;
            else if (perDrop && perDrop.has(ak)) keepAttr = false;
            else if (dropAttrs && dropAttrs.has(ak)) keepAttr = false;
            else if (perAllow) keepAttr = perAllow.has(ak) || (allowAttrs && allowAttrs.has(ak)) || (cfg.dataAttributes && isData);
            else if (allowAttrs) keepAttr = allowAttrs.has(ak) || (cfg.dataAttributes && isData);
            else if (isData && !cfg.dataAttributes) keepAttr = false;
            else if (cfg.defaultMode && !a.ns && a.local === 'rel') keepAttr = false;
            if (keepAttr && !unsafe && !a.ns && SAN_URL_ATTRS.has(a.local) && /^\s*javascript:/i.test(a.value)) keepAttr = false;
            if (!keepAttr) dropAttr(c, a);
          }
          walk(c);
          if (nm === 'template' && $.ns(c) === 0) walk(c.content);
          const shadow = unsafe && $.shadow(c, false);
          if (shadow) walk(shadow);
        }
      }
      c = nx;
    }
  };
  walk(root);
  mergeAdjacentText(root);
};
class Sanitizer {
  constructor(cfg = undefined) { hide(this, '_cfg', normalizeSanitizer(cfg)); }
  get() { return { ...this._cfg }; }
}
tag(Sanitizer, 'Sanitizer');
expose('Sanitizer', Sanitizer);

// Reflected attributes: property -> attribute, by type.
const reflect = (C, props) => {
  for (const spec of props.split(' ')) {
    let [prop, type = 's', attr] = spec.split(':');
    attr = attr || prop.toLowerCase();
    let get, set;
    // S: the attribute is set to nothing for null
    if (type === 'S') { get = function () { return $.attr(this, attr) || ''; }; set = function (v) { this.setAttribute(attr, nullStr(v)); }; }
    else if (type === 'b') { get = function () { return $.attr(this, attr) !== null; }; set = function (v) { this.toggleAttribute(attr, !!v); }; }
    else if (type === 'n') { get = function () { const n = parseInt($.attr(this, attr)); return Number.isNaN(n) ? 0 : n; }; set = function (v) { this.setAttribute(attr, Math.trunc(+v) || 0); }; }
    else if (type === 'u') { get = function () { const v = $.attr(this, attr); if (v === null) return ''; return resolved(v, this) ?? v.toWellFormed(); }; set = function (v) { this.setAttribute(attr, usv(v)); }; }
    else if (type === 'v') { get = function () { return ($.attr(this, attr) || '').toWellFormed(); }; set = function (v) { this.setAttribute(attr, usv(v)); }; }
    else { get = function () { return $.attr(this, attr) || ''; }; set = function (v) { this.setAttribute(attr, v); }; }
    Object.defineProperty(C.prototype, prop, { get, set, configurable: true, enumerable: true });
  }
};
reflect(HTMLElement, 'title lang dir accessKey inert:b autofocus:b inputMode enterKeyHint autocapitalize');
for (const a of 'atomic autocomplete:AutoComplete braillelabel:BrailleLabel brailleroledescription:BrailleRoleDescription busy checked colcount:ColCount colindex:ColIndex colindextext:ColIndexText colspan:ColSpan current description disabled expanded haspopup:HasPopup hidden invalid keyshortcuts:KeyShortcuts label level live modal multiline:MultiLine multiselectable:MultiSelectable orientation placeholder posinset:PosInSet pressed readonly:ReadOnly relevant required roledescription:RoleDescription rowcount:RowCount rowindex:RowIndex rowindextext:RowIndexText rowspan:RowSpan selected setsize:SetSize sort valuemax:ValueMax valuemin:ValueMin valuenow:ValueNow valuetext:ValueText role'.split(' ')) {
  const [n, p = n[0].toUpperCase() + n.slice(1)] = a.split(':'), attr = n === 'role' ? n : 'aria-' + n;
  const name = n === 'role' ? n : 'aria' + p;
  Object.defineProperty(Element.prototype, name, { configurable: true, enumerable: true, get() { return $.attr(this, attr); }, set(v) { if (v === null || v === undefined) this.removeAttribute(attr); else this.setAttribute(attr, v); } });
  // ElementInternals has the same attributes, which the element's own override.
  Object.defineProperty(ElementInternals.prototype, name, { configurable: true, enumerable: true,
    get() { return internalsData(this).aria[attr] ?? null; },
    set(v) {
      const { element, aria } = internalsData(this);
      const value = v === null || v === undefined ? undefined : `${v}`;
      if (aria[attr] === value) return;
      aria[attr] = value;
      $.setCustomState(element); // only to say that the tree has changed
    } });
}

// ID references follow the current tree. Explicit element references survive
// removal, but only targets in the same or an enclosing tree are visible.
const ARIA_REFS = $.symbol('aria references');
const ariaTargets = (el, attr, single = false) => {
  const value = $.attr(el, attr);
  if (value === null) return null;
  const refs = el[ARIA_REFS] || hide(el, ARIA_REFS, {});
  const entry = refs[attr] || (refs[attr] = {});
  let list;
  if (entry.explicit) {
    list = entry.explicit.filter(target => hostIncludes($.root(target), el));
  } else {
    const root = $.root(el);
    const ids = single ? [value] : value.split(/[\t\n\f\r ]+/);
    list = [];
    for (const id of ids) {
      if (!id) continue;
      const target = $.kind(root) === 1 && $.attr(root, 'id') === id ? root :
        $.query(root, '#' + CSS.escape(id), false);
      if (target) list.push(target);
    }
  }
  if (single) return list[0] || null;
  const last = entry.last;
  if (last && last.length === list.length && list.every((el, i) => el === last[i])) return last;
  return entry.last = Object.freeze(list);
};
for (const name of ['ActiveDescendant', 'Actions', 'Controls', 'DescribedBy', 'Details',
                    'ErrorMessage', 'FlowTo', 'LabelledBy', 'Owns']) {
  const attr = 'aria-' + lc(name), single = name === 'ActiveDescendant';
  const prop = 'aria' + name + (single ? 'Element' : 'Elements');
  Object.defineProperty(Element.prototype, prop, {
    configurable: true, enumerable: true,
    get() { return ariaTargets(this, attr, single); },
    set(value) {
      if (value == null) { this.removeAttribute(attr); return; }
      if (!single && typeof value !== 'object' && typeof value !== 'function') throw new TypeError('Expected an iterable of Elements');
      const list = single ? [value] : [...value];
      for (const el of list) {
        if (!$.isNode(el) || $.kind(el) !== 1) throw new TypeError('Expected an Element');
      }
      setStringAttribute(this, attr, '');
      const refs = this[ARIA_REFS] || hide(this, ARIA_REFS, {});
      refs[attr] = {explicit:list};
    }
  });
}

const ARIA_NOTIFY_IN = $.symbol('aria notify in');
K.ARIA_NOTIFY_IN = ARIA_NOTIFY_IN;
const runAriaNotify = (self, iface, kind, args) => {
  if (!$.isNode(self) || $.kind(self) !== kind) throw new TypeError('Illegal invocation');
  need(1, args, `'ariaNotify' on '${iface}'`);
  const announcement = str(args[0]);
  const options = args[1];
  let priority = 'normal';
  if (options !== undefined && options !== null) {
    if (typeof options !== 'object' && typeof options !== 'function')
      throw new TypeError(`Failed to execute 'ariaNotify' on '${iface}': The provided value is not of type 'AriaNotificationOptions'.`);
    if (options.priority !== undefined) {
      priority = str(options.priority);
      if (priority !== 'normal' && priority !== 'high')
        throw new TypeError(`Failed to execute 'ariaNotify' on '${iface}': Failed to read the 'priority' property from 'AriaNotificationOptions': The provided value '${priority}' is not a valid enum value of type AriaNotifyPriority.`);
    }
  }
  const d = docOf(self);
  if (d && d[ARIA_NOTIFY_IN]) d[ARIA_NOTIFY_IN](self, announcement, priority);
};
K.runAriaNotify = runAriaNotify;
Object.defineProperty(Element.prototype, 'ariaNotify', {
  configurable: true, enumerable: true, writable: true,
  value: function ariaNotify(announcement, options = {}) {
    runAriaNotify(this, 'Element', 1, arguments);
  },
});

class SVGElement extends Element {
  get dataset() { return datasetOf(this); }
  get style() { return cached(this, 'style', () => inlineStyle(this)); }
  set style(v) { Reflect.set(this.style, 'cssText', v); }
  get attributeStyleMap() { return cached(this, 'stylemap', () => declaredMap(...inlineBlock(this))); }
  get tabIndex() { return countIn($.attr(this, 'tabindex')) ?? K.defaultTabIndex(this); }
  set tabIndex(v) { this.setAttribute('tabindex', toLong(v)); }
  focus(opts) { focusNode(this, opts); }
  blur() { blurNode(this); }
}
tag(SVGElement, 'SVGElement');
class MathMLElement extends Element {
  get dataset() { return datasetOf(this); }
  get style() { return cached(this, 'style', () => inlineStyle(this)); }
  set style(v) { Reflect.set(this.style, 'cssText', v); }
  get attributeStyleMap() { return cached(this, 'stylemap', () => declaredMap(...inlineBlock(this))); }
  get tabIndex() { return countIn($.attr(this, 'tabindex')) ?? K.defaultTabIndex(this); }
  set tabIndex(v) { this.setAttribute('tabindex', toLong(v)); }
  focus(opts) { focusNode(this, opts); }
  blur() { blurNode(this); }
}
tag(MathMLElement, 'MathMLElement');
for (const c of [SVGElement, MathMLElement]) reflect(c, 'autofocus:b');
for (const c of [HTMLElement, SVGElement, MathMLElement]) onHandlers(c.prototype, ON);

class DOMRectList {
  constructor() { illegal(); }
  get length() { if (!(this instanceof DOMRectList) || this === DOMRectList.prototype) throw new TypeError('Illegal invocation'); return $.count(this); }
  item(i) { if (!(this instanceof DOMRectList) || this === DOMRectList.prototype) throw new TypeError('Illegal invocation'); need(1, arguments, "'item' on 'DOMRectList'"); return this[toULong(i)] || null; }
}
hide(DOMRectList.prototype, Symbol.iterator, Array.prototype[Symbol.iterator]);
const rectList = l => $.list(l.map(r => new DOMRect(r[0], r[1], r[2], r[3])), DOMRectList.prototype);
tag(DOMRectList, 'DOMRectList');
