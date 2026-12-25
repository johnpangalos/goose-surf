// The HTML Sanitizer API. A configuration is kept with maps and sets, by
// "namespace|name", and only becomes lists again for get().
const SAN_NS = { H: NS[0], S: NS[1], M: NS[2] };
const SAN_ELEMENTS = {
  M: 'a:href,hreflang,type math merror mfrac mi mmultiscripts mn mo:fence,form,largeop,lspace,maxsize,minsize,movablelimits,rspace,separator,stretchy,symmetric mover:accent mpadded:depth,height,lspace,voffset,width mphantom mprescripts mroot mrow ms mspace:depth,height,width msqrt mstyle msub msubsup msup mtable mtd:columnspan,rowspan mtext mtr munder:accentunder munderover:accent,accentunder semantics',
  H: 'a:href,hreflang,type abbr address article aside b bdi bdo blockquote:cite body br caption cite code col:span colgroup:span data:value dd del:cite,datetime dfn div dl dt em figcaption figure footer h1 h2 h3 h4 h5 h6 head header hgroup hr html i ins:cite,datetime kbd li:value main mark menu nav ol:reversed,start,type p pre q rp rt ruby s samp search section small span strong sub sup table tbody td:colspan,headers,rowspan tfoot th:abbr,colspan,headers,rowspan,scope thead time:datetime title tr u ul var wbr',
  S: 'a:href,hreflang,type circle:cx,cy,pathLength,r defs desc ellipse:cx,cy,pathLength,rx,ry foreignObject:height,width,x,y g line:pathLength,x1,x2,y1,y2 marker:markerHeight,markerUnits,markerWidth,orient,preserveAspectRatio,refX,refY,viewBox metadata path:d,pathLength polygon:pathLength,points polyline:pathLength,points rect:height,pathLength,rx,ry,width,x,y svg:height,preserveAspectRatio,viewBox,width,x,y text:dx,dy,lengthAdjust,rotate,textLength,x,y textPath:lengthAdjust,method,path,side,spacing,startOffset,textLength title tspan:dx,dy,lengthAdjust,rotate,textLength,x,y',
};
const SAN_ATTRIBUTES = 'alignment-baseline baseline-shift clip-path clip-rule color color-interpolation cursor dir direction display displaystyle dominant-baseline fill fill-opacity fill-rule font-family font-size font-size-adjust font-stretch font-style font-variant font-weight lang letter-spacing marker-end marker-mid marker-start mathbackground mathcolor mathsize opacity paint-order pointer-events scriptlevel shape-rendering stop-color stop-opacity stroke stroke-dasharray stroke-dashoffset stroke-linecap stroke-linejoin stroke-miterlimit stroke-opacity stroke-width text-anchor text-decoration text-overflow text-rendering title transform transform-origin unicode-bidi vector-effect visibility white-space word-spacing writing-mode';
const sanKey = (name, ns) => (ns ?? '') + '|' + name;
const sanKeys = (names, ns) => names.split(' ').map(n => sanKey(n, ns));
// Elements that can run script.
const SAN_UNSAFE = [...sanKeys('script iframe object embed base frame', NS[0]), ...sanKeys('script use', NS[1])];
// Elements that can't be replaced with their children.
const SAN_WHOLE = new Set([sanKey('html', NS[0]), sanKey('svg', NS[1]), sanKey('math', NS[2])]);
// Attributes that hold a URL to go to.
const SAN_LINKS = new Set(['a|href', 'area|href', 'button|formaction', 'form|action', 'input|formaction'].map(k => NS[0] + '|' + k).concat(NS[1] + '|a|href'));
const SAN_ANIMATED = new Set(sanKeys('animate animateTransform set', NS[1]));
const isDataAttr = a => a.namespace === null && a.name.startsWith('data-');
const sanDict = (v, what) => {
  if (v === undefined || v === null) return {};
  if (typeof v !== 'object' && typeof v !== 'function') throw new TypeError(`The provided value is not of type '${what}'.`);
  return v;
};
const sanList = (v, what, one) => {
  if (v === null || (typeof v !== 'object' && typeof v !== 'function') || typeof v[Symbol.iterator] !== 'function') throw new TypeError(`Failed to read the '${what}' property from 'SanitizerConfig': The object must have a callable @@iterator property.`);
  const out = [];
  for (const x of v) out.push(one(x));
  return out;
};
const sanName = (v, ns) => {
  if (v === null || (typeof v !== 'object' && typeof v !== 'function')) { if (v === null || v === undefined) throw new TypeError("Required member 'name' is undefined."); return { name: str(v), namespace: ns }; }
  const name = v.name, space = v.namespace;
  if (name === undefined) throw new TypeError("Failed to read the 'name' property: Required member is undefined.");
  return { name: str(name), namespace: space === undefined ? ns : space === null ? null : str(space) || null };
};
const sanAttr = v => sanName(v, null);
const sanElement = v => sanName(v, NS[0]);
const sanTarget = v => {
  if (v !== null && (typeof v === 'object' || typeof v === 'function')) { v = v.target; if (v === undefined) throw new TypeError("Failed to read the 'target' property from 'SanitizerProcessingInstruction': Required member is undefined."); }
  return str(v);
};
const sanInvalid = why => { throw new TypeError(`Invalid sanitizer configuration: ${why}`); };
const sanMap = items => {
  const map = new Map();
  for (const x of items) { const k = sanKey(x.name, x.namespace); if (map.has(k)) sanInvalid(`'${x.name}' is listed twice`); map.set(k, x); }
  return map;
};
const sanElementWith = v => {
  const e = sanElement(v), object = v !== null && (typeof v === 'object' || typeof v === 'function');
  const keep = object ? v.attributes : undefined, drop = object ? v.removeAttributes : undefined;
  if (keep !== undefined) e.attributes = sanMap(sanList(keep, 'attributes', sanAttr));
  if (drop !== undefined) e.removeAttributes = sanMap(sanList(drop, 'removeAttributes', sanAttr));
  if (keep === undefined && drop === undefined) e.removeAttributes = new Map();
  return e;
};
const sanMeets = (a, b) => { if (a && b) for (const k of a.keys()) if (b.has(k)) return true; return false; };
// Makes a configuration out of what a page gives, or throws.
const sanConfig = (raw, permissive) => {
  raw = sanDict(raw, 'SanitizerConfig');
  const read = (name, one) => { const v = raw[name]; return v === undefined ? null : sanList(v, name, one); };
  const attributes = read('attributes', sanAttr), comments = raw.comments, dataAttributes = raw.dataAttributes;
  const elements = read('elements', x => x === null || typeof x !== 'object' ? { plain: str(x) } : x), javascriptURLs = raw.javascriptURLs;
  const pis = read('processingInstructions', sanTarget), removeAttributes = read('removeAttributes', sanAttr);
  const removeElements = read('removeElements', sanElement), removePis = read('removeProcessingInstructions', sanTarget);
  const replace = read('replaceWithChildrenElements', sanElement);
  if (elements && removeElements) sanInvalid('it has both elements and removeElements');
  if (pis && removePis) sanInvalid('it has both processingInstructions and removeProcessingInstructions');
  if (attributes && removeAttributes) sanInvalid('it has both attributes and removeAttributes');
  const once = list => { const s = new Set(list); if (s.size !== list.length) sanInvalid('a processing instruction is listed twice'); return s; };
  const c = {
    elements: elements && sanMap(elements.map(x => sanElementWith(x.plain ?? x))),
    removeElements: elements ? null : sanMap(removeElements || []),
    replaceWithChildrenElements: replace && sanMap(replace),
    processingInstructions: pis ? once(pis) : !removePis && !permissive ? new Set() : null,
    removeProcessingInstructions: null,
    attributes: attributes && sanMap(attributes),
    removeAttributes: attributes ? null : sanMap(removeAttributes || []),
    comments: comments === undefined ? permissive : !!comments,
    dataAttributes: dataAttributes === undefined ? (attributes ? permissive : undefined) : !!dataAttributes,
    javascriptURLs: javascriptURLs === undefined ? permissive : !!javascriptURLs,
  };
  if (!c.processingInstructions) c.removeProcessingInstructions = once(removePis || []);
  if (replace) {
    for (const k of c.replaceWithChildrenElements.keys()) if (SAN_WHOLE.has(k)) sanInvalid('it replaces an element that has to stay whole');
    if (sanMeets(c.elements || c.removeElements, c.replaceWithChildrenElements)) sanInvalid('an element is in two lists');
  }
  if (!attributes && c.dataAttributes !== undefined) sanInvalid('dataAttributes needs a list of attributes');
  if (c.elements) for (const e of c.elements.values()) {
    if (sanMeets(c.attributes || c.removeAttributes, e.attributes)) sanInvalid('an attribute is in two lists');
    if (attributes) {
      if (e.removeAttributes) for (const k of e.removeAttributes.keys()) if (!c.attributes.has(k)) sanInvalid('an element removes an attribute that is not allowed');
      if (c.dataAttributes && e.attributes) for (const a of e.attributes.values()) if (isDataAttr(a)) sanInvalid('a data attribute is allowed twice');
    } else {
      if (e.attributes && e.removeAttributes) sanInvalid('an element has both attributes and removeAttributes');
      if (sanMeets(c.removeAttributes, e.removeAttributes)) sanInvalid('an attribute is in two lists');
    }
  }
  if (c.dataAttributes && attributes) for (const a of c.attributes.values()) if (isDataAttr(a)) sanInvalid('a data attribute is allowed twice');
  return c;
};
const sanCopy = c => {
  const out = { ...c };
  for (const k of ['removeElements', 'replaceWithChildrenElements', 'attributes', 'removeAttributes']) if (c[k]) out[k] = new Map(c[k]);
  for (const k of ['processingInstructions', 'removeProcessingInstructions']) if (c[k]) out[k] = new Set(c[k]);
  if (c.elements) {
    out.elements = new Map();
    for (const [k, e] of c.elements) {
      const x = { ...e };
      if (e.attributes) x.attributes = new Map(e.attributes);
      if (e.removeAttributes) x.removeAttributes = new Map(e.removeAttributes);
      out.elements.set(k, x);
    }
  }
  return out;
};
let sanDefaultConfig = null;
const sanDefault = () => {
  if (sanDefaultConfig) return sanDefaultConfig;
  const attrs = names => new Map(names.map(name => [sanKey(name, null), { name, namespace: null }])), elements = new Map();
  for (const k in SAN_ELEMENTS) for (const x of SAN_ELEMENTS[k].split(' ')) {
    const [name, list] = x.split(':');
    elements.set(sanKey(name, SAN_NS[k]), { name, namespace: SAN_NS[k], attributes: attrs(list ? list.split(',') : []) });
  }
  return sanDefaultConfig = { elements, removeElements: null, replaceWithChildrenElements: null, processingInstructions: new Set(), removeProcessingInstructions: null, attributes: attrs(SAN_ATTRIBUTES.split(' ')), removeAttributes: null, comments: false, dataAttributes: false, javascriptURLs: false };
};
const sanDropElement = (c, e) => {
  const k = sanKey(e.name, e.namespace), changed = !!c.replaceWithChildrenElements?.delete(k);
  if (c.elements) return c.elements.delete(k) || changed;
  if (c.removeElements.has(k)) return changed;
  c.removeElements.set(k, { name: e.name, namespace: e.namespace });
  return true;
};
const sanDropAttribute = (c, a) => {
  const k = sanKey(a.name, a.namespace);
  let changed = false;
  if (c.attributes) changed = c.attributes.delete(k);
  else {
    if (c.removeAttributes.has(k)) return false;
    c.removeAttributes.set(k, a);
    changed = true;
  }
  if (c.elements) for (const e of c.elements.values()) {
    if (e.attributes?.delete(k)) changed = true;
    e.removeAttributes?.delete(k);
  }
  return changed;
};
const sanDropUnsafe = c => {
  let changed = false;
  for (const k of SAN_UNSAFE) { const at = k.lastIndexOf('|'); if (sanDropElement(c, { name: k.slice(at + 1), namespace: k.slice(0, at) })) changed = true; }
  for (const name of handlerNames()) if (sanDropAttribute(c, { name, namespace: null })) changed = true;
  if (c.javascriptURLs) { c.javascriptURLs = false; changed = true; }
  return changed;
};
let handlers = null;
// Every attribute whose value is an event handler.
const handlerNames = () => handlers ||= [...new Set([...ON, ...BODY_EVENTS, 'begin', 'end', 'repeat'])].map(t => 'on' + t);
const SANITIZER = $.symbol('sanitizer');
class Sanitizer {
  constructor(configuration = 'default') {
    hide(this, SANITIZER, sanInput(configuration, true));
  }
  get() {
    const c = sanOf(this), out = {};
    const less = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
    const order = (a, b) => (a.namespace === b.namespace ? less(a.name, b.name) : a.namespace === null ? -1 : b.namespace === null ? 1 : less(a.namespace, b.namespace));
    const names = map => [...map.values()].sort(order).map(x => ({ name: x.name, namespace: x.namespace }));
    const targets = set => [...set].sort(less).map(target => ({ target }));
    if (c.attributes) out.attributes = names(c.attributes);
    out.comments = c.comments;
    if (c.dataAttributes !== undefined) out.dataAttributes = c.dataAttributes;
    if (c.elements) out.elements = [...c.elements.values()].sort(order).map(e => {
      const x = {};
      if (e.attributes) x.attributes = names(e.attributes);
      x.name = e.name; x.namespace = e.namespace;
      if (e.removeAttributes) x.removeAttributes = names(e.removeAttributes);
      return x;
    });
    out.javascriptURLs = c.javascriptURLs;
    if (c.processingInstructions) out.processingInstructions = targets(c.processingInstructions);
    if (c.removeAttributes) out.removeAttributes = names(c.removeAttributes);
    if (c.removeElements) out.removeElements = names(c.removeElements);
    if (c.removeProcessingInstructions) out.removeProcessingInstructions = targets(c.removeProcessingInstructions);
    if (c.replaceWithChildrenElements) out.replaceWithChildrenElements = names(c.replaceWithChildrenElements);
    return out;
  }
  allowElement(element) {
    const c = sanOf(this);
    need(1, arguments, "'allowElement' on 'Sanitizer'");
    // A list may name an attribute twice here.
    const lists = {}, object = element !== null && typeof element === 'object', e = sanElement(element);
    if (object) for (const l of ['attributes', 'removeAttributes']) if (element[l] !== undefined) e[l] = new Map(sanList(element[l], l, sanAttr).map(a => [sanKey(a.name, a.namespace), a]));
    if (!e.attributes && !e.removeAttributes) e.removeAttributes = new Map();
    const k = sanKey(e.name, e.namespace), without = (map, other) => { if (map && other) for (const x of other.keys()) map.delete(x); };
    if (!c.elements) {
      if (e.attributes || e.removeAttributes?.size) return false;
      const changed = !!c.replaceWithChildrenElements?.delete(k);
      return c.removeElements.delete(k) || changed;
    }
    const changed = !!c.replaceWithChildrenElements?.delete(k);
    if (c.attributes) {
      without(e.attributes, c.attributes);
      if (c.dataAttributes && e.attributes) for (const [x, a] of e.attributes) if (isDataAttr(a)) e.attributes.delete(x);
      if (e.removeAttributes) for (const x of [...e.removeAttributes.keys()]) if (!c.attributes.has(x)) e.removeAttributes.delete(x);
    } else {
      if (e.attributes) {
        without(e.attributes, e.removeAttributes);
        delete e.removeAttributes;
        without(e.attributes, c.removeAttributes);
      }
      without(e.removeAttributes, c.removeAttributes);
    }
    const was = c.elements.get(k), same = (a, b) => (!a && !b) || (!!a && !!b && a.size === b.size && [...a.keys()].every(x => b.has(x)));
    if (was && same(was.attributes, e.attributes) && same(was.removeAttributes, e.removeAttributes)) return changed;
    c.elements.set(k, e);
    return true;
  }
  removeElement(element) { const c = sanOf(this); need(1, arguments, "'removeElement' on 'Sanitizer'"); return sanDropElement(c, sanElement(element)); }
  replaceElementWithChildren(element) {
    const c = sanOf(this);
    need(1, arguments, "'replaceElementWithChildren' on 'Sanitizer'");
    const e = sanElement(element), k = sanKey(e.name, e.namespace);
    if (SAN_WHOLE.has(k)) return false;
    const changed = (c.elements || c.removeElements).delete(k), list = c.replaceWithChildrenElements ||= new Map();
    if (list.has(k)) return changed;
    list.set(k, e);
    return true;
  }
  allowAttribute(attribute) {
    const c = sanOf(this);
    need(1, arguments, "'allowAttribute' on 'Sanitizer'");
    const a = sanAttr(attribute), k = sanKey(a.name, a.namespace);
    if (!c.attributes) return c.removeAttributes.delete(k);
    if ((c.dataAttributes && isDataAttr(a)) || c.attributes.has(k)) return false;
    if (c.elements) for (const e of c.elements.values()) e.attributes?.delete(k);
    c.attributes.set(k, a);
    return true;
  }
  removeAttribute(attribute) { const c = sanOf(this); need(1, arguments, "'removeAttribute' on 'Sanitizer'"); return sanDropAttribute(c, sanAttr(attribute)); }
  allowProcessingInstruction(pi) {
    const c = sanOf(this);
    need(1, arguments, "'allowProcessingInstruction' on 'Sanitizer'");
    const t = sanTarget(pi);
    if (!c.processingInstructions) return c.removeProcessingInstructions.delete(t);
    if (c.processingInstructions.has(t)) return false;
    c.processingInstructions.add(t);
    return true;
  }
  removeProcessingInstruction(pi) {
    const c = sanOf(this);
    need(1, arguments, "'removeProcessingInstruction' on 'Sanitizer'");
    const t = sanTarget(pi);
    if (c.processingInstructions) return c.processingInstructions.delete(t);
    if (c.removeProcessingInstructions.has(t)) return false;
    c.removeProcessingInstructions.add(t);
    return true;
  }
  setComments(allow) { const c = sanOf(this); need(1, arguments, "'setComments' on 'Sanitizer'"); allow = !!allow; if (c.comments === allow) return false; c.comments = allow; return true; }
  setDataAttributes(allow) {
    const c = sanOf(this);
    need(1, arguments, "'setDataAttributes' on 'Sanitizer'");
    allow = !!allow;
    if (!c.attributes || c.dataAttributes === allow) return false;
    if (allow) {
      const clean = map => { if (map) for (const [k, a] of map) if (isDataAttr(a)) map.delete(k); };
      if (c.elements) for (const e of c.elements.values()) clean(e.attributes);
      clean(c.attributes);
    }
    c.dataAttributes = allow;
    return true;
  }
  setJavascriptURLs(allow) { const c = sanOf(this); need(1, arguments, "'setJavascriptURLs' on 'Sanitizer'"); allow = !!allow; if (c.javascriptURLs === allow) return false; c.javascriptURLs = allow; return true; }
  removeUnsafe() { return sanDropUnsafe(sanOf(this)); }
}
const sanOf = s => { const c = s?.[SANITIZER]; if (!c) throw new TypeError('Illegal invocation'); return c; };
tag(Sanitizer, 'Sanitizer');
// A copy of the configuration that a page names, in any of the ways it can.
const sanInput = (v, permissive) => {
  if (v !== null && v !== undefined && typeof v !== 'object' && typeof v !== 'function') {
    if (str(v) !== 'default') throw new TypeError(`The provided value '${str(v)}' is not a valid enum value of type SanitizerPresets.`);
    return sanCopy(sanDefault());
  }
  return v?.[SANITIZER] ? sanCopy(v[SANITIZER]) : sanConfig(v, permissive);
};
// The configuration for a method's options. Null leaves everything as it is.
let sanSafeDefault = null;
const sanOptions = (options, safe) => {
  const v = options.sanitizer;
  if (v === undefined && !safe) return null;
  if ((v === undefined || v === 'default') && safe) {
    if (!sanSafeDefault) sanDropUnsafe(sanSafeDefault = sanCopy(sanDefault()));
    return sanSafeDefault;
  }
  const c = sanInput(v, !safe);
  if (safe) sanDropUnsafe(c);
  return c;
};
const sanAction = (c, name, ns) => {
  const k = sanKey(name, ns);
  if (c.replaceWithChildrenElements?.has(k)) return 2;
  return (c.elements ? c.elements.has(k) : !c.removeElements.has(k)) ? 0 : 1;
};
const isJavascriptURL = v => { try { return new URL(v).protocol === 'javascript:'; } catch { return false; } };
const sanAllows = (c, element, a, value) => {
  const own = c.elements?.get(element), k = sanKey(a.name, a.namespace);
  if (own?.removeAttributes?.has(k)) return false;
  if (c.attributes) { if (!c.attributes.has(k) && !own?.attributes?.has(k) && !(c.dataAttributes && isDataAttr(a))) return false; }
  else if ((own?.attributes && !own.attributes.has(k)) || c.removeAttributes.has(k)) return false;
  if (c.javascriptURLs) return true;
  const plain = a.namespace === null, link = a.name === 'href' && a.namespace === NS[4];
  if (plain ? SAN_LINKS.has(element + '|' + a.name) || (a.name === 'href' && element.startsWith(NS[2] + '|')) : link && (element === NS[1] + '|a' || element.startsWith(NS[2] + '|'))) return !isJavascriptURL(value);
  return !(plain && a.name === 'attributeName' && SAN_ANIMATED.has(element) && (value === 'href' || value === 'xlink:href'));
};
// Which of a start tag's attributes stay. `tag` has its namespace, its name,
// and then the names and values of the attributes.
const sanJudge = (c, tag) => {
  const element = sanKey(tag[1], NS[tag[0]]), keep = [];
  for (let i = 2; i < tag.length; i += 2) {
    const name = tag[i], at = name.indexOf(':'), prefix = tag[0] && at > 0 ? name.slice(0, at) : '';
    const ns = prefix === 'xlink' ? NS[4] : name === 'xml:lang' || name === 'xml:space' ? NS[5] : prefix === 'xmlns' || (tag[0] && name === 'xmlns') ? NS[6] : null;
    keep.push(sanAllows(c, element, { name: tag[0] && ns && at > 0 ? name.slice(at + 1) : name, namespace: tag[0] ? ns : null }, tag[i + 1]));
  }
  return keep;
};
