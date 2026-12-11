// XPath 1.0: a tokenizer, a Pratt parser and a direct evaluator.
const xpBad = s => fail('SyntaxError', `The string '${s}' is not a valid XPath expression.`);
const XP_TOKEN = /[ \t\r\n]*(?:(\/\/|::|\.\.(?!\d)|!=|<=|>=|\.(?!\d)|[\/()\[\]@,|+=<>*$-])|("[^"]*"|'[^']*')|(\d+(?:\.\d*)?|\.\d+)|([A-Za-z_À-῿⁰-↏Ⰰ-⿯、-�][\w.·-῿‿⁀⁰-↏Ⰰ-⿯、-�-]*)(?::(\*|[A-Za-z_À-῿⁰-↏Ⰰ-⿯、-�][\w.·-῿⁰-↏Ⰰ-⿯、-�-]*))?)/y;
const xpTokens = s => {
  const out = [];
  let i = 0;
  const end = s.replace(/[ \t\r\n]+$/, '').length;
  while (i < end) {
    XP_TOKEN.lastIndex = i;
    const m = XP_TOKEN.exec(s);
    if (!m) xpBad(s);
    i = XP_TOKEN.lastIndex;
    out.push(m[1] ? { t: m[1], op: true } : m[2] ? { t: m[2].slice(1, -1), lit: true } : m[3] ? { t: m[3], num: true } : m[5] ? { t: m[4] + ':' + m[5], prefix: m[4], local: m[5], name: true } : { t: m[4], prefix: '', local: m[4], name: true });
  }
  return out;
};
const xpTree = n => $.isNode(n) && $.kind(n) !== 2;
const xpText = n => { if (!xpTree(n)) return n.value; const d = $.data(n); return d !== null ? d : $.text(n); };
const xpStr = v => (Array.isArray(v) ? (v.length ? xpText(xpSort(v)[0]) : '') : String(v));
const xpNum = v => { if (typeof v === 'number') return v; if (typeof v === 'boolean') return v ? 1 : 0; const s = xpStr(v).replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, ''); return /^-?(?:\d+(?:\.\d*)?|\.\d+)$/.test(s) ? +s : NaN; };
const xpBool = v => (Array.isArray(v) ? v.length > 0 : typeof v === 'number' ? v !== 0 && !Number.isNaN(v) : typeof v === 'string' ? v !== '' : v);
const xpSet = v => { if (!Array.isArray(v)) throw new TypeError('The result is not a node set, and therefore cannot be converted to the desired type.'); return v; };
const XP_AXES = new Set(['ancestor', 'ancestor-or-self', 'attribute', 'child', 'descendant', 'descendant-or-self', 'following', 'following-sibling', 'namespace', 'parent', 'preceding', 'preceding-sibling', 'self']);
const XP_KINDS = ['text', 'node', 'comment', 'processing-instruction'];
const XP_LEVELS = [['or'], ['and'], ['=', '!='], ['<', '>', '<=', '>='], ['+', '-'], ['*', 'div', 'mod']];
// `lookup` finds the namespace a prefix stands for.
const xpParse = (s, lookup) => {
  const k = xpTokens(s);
  let i = 0;
  const bad = () => xpBad(s);
  const at = t => k[i] && k[i].op && k[i].t === t, eat = t => { if (at(t)) { i++; return true; } return false; }, need = t => { if (!eat(t)) bad(); };
  const uri = p => { const u = lookup ? lookup(p) : null; if (u === null || u === undefined) fail('NamespaceError', `The string '${s}' contains unresolvable namespaces.`); return u; };
  const bin = l => { if (l === XP_LEVELS.length) return unary(); let a = bin(l + 1); while (k[i] && (k[i].op || k[i].name) && XP_LEVELS[l].includes(k[i].t)) { const op = k[i++].t; a = { bin: op, a, b: bin(l + 1) }; } return a; };
  const unary = () => (eat('-') ? { neg: unary() } : union());
  const union = () => { let a = path(); while (eat('|')) a = { union: [a, path()] }; return a; };
  const preds = () => { const p = []; while (eat('[')) { p.push(bin(0)); need(']'); } return p; };
  const step = () => {
    if (eat('.')) return { axis: 'self', kind: 'node', preds: [] };
    if (eat('..')) return { axis: 'parent', kind: 'node', preds: [] };
    let axis = 'child';
    if (eat('@')) axis = 'attribute';
    else if (k[i + 1] && k[i + 1].op && k[i + 1].t === '::' && k[i].name) { axis = k[i].t; if (!XP_AXES.has(axis)) bad(); i += 2; }
    const c = k[i];
    if (eat('*')) return { axis, any: true, ns: null, preds: preds() };
    if (!c || !c.name) bad();
    i++;
    if (XP_KINDS.includes(c.t) && eat('(')) {
      let target;
      if (c.t === 'processing-instruction' && k[i] && k[i].lit) target = k[i++].t;
      need(')');
      return { axis, kind: c.t, target, preds: preds() };
    }
    if (at('(')) bad();
    const ns = c.prefix ? uri(c.prefix) : null;
    return { axis, any: c.local === '*', local: c.local, low: lc(c.local), ns, preds: preds() };
  };
  // "//x" is a descendant x, unless a predicate counts among its siblings.
  const deep = out => { const x = step(); if (x.axis === 'child' && !x.preds.length) out.push({ ...x, axis: 'descendant' }); else out.push({ axis: 'descendant-or-self', kind: 'node', preds: [] }, x); };
  const steps = (out, first) => { if (first) deep(out); else out.push(step()); for (;;) { if (eat('//')) deep(out); else if (eat('/')) out.push(step()); else return out; } };
  const path = () => {
    const c = k[i];
    if (!c) bad();
    if (eat('//')) return { path: steps([], true), abs: true };
    if (eat('/')) return { path: k[i] && (k[i].name || at('*') || at('@') || at('.') || at('..')) ? steps([]) : [], abs: true };
    let e = null;
    if (c.lit) { i++; e = { lit: c.t }; }
    else if (c.num) { i++; e = { lit: +c.t }; }
    else if (eat('$')) { const v = k[i++]; if (!v || !v.name) bad(); if (v.prefix) uri(v.prefix); e = { lit: '' }; }
    else if (eat('(')) { e = bin(0); need(')'); }
    else if (c.name && k[i + 1] && k[i + 1].op && k[i + 1].t === '(' && !XP_KINDS.includes(c.t)) {
      i += 2;
      const args = [];
      if (!eat(')')) { do args.push(bin(0)); while (eat(',')); need(')'); }
      if (c.prefix) uri(c.prefix);
      const f = Object.hasOwn(XF, c.t) && XF[c.t];
      if (!f || args.length < f[0] || args.length > f[1]) bad();
      e = { fn: f[2], args };
    }
    if (!e) return { path: steps([]) };
    const p = preds();
    if (p.length) e = { filter: e, preds: p };
    if (eat('//')) return { from: e, path: steps([], true) };
    if (eat('/')) return { from: e, path: steps([]) };
    return e;
  };
  const r = bin(0);
  if (i < k.length) bad();
  return r;
};
const xpUp = n => (xpTree(n) ? $.parent(n) : n.ownerElement);
const xpAxis = (n, axis) => {
  const out = [];
  const down = x => { for (const c of $.kids(x, false)) { out.push(c); if ($.kind(c) === 1) down(c); } };
  const tree = xpTree(n);
  switch (axis) {
    case 'child': return tree ? $.kids(n, false) : out;
    case 'self': return [n];
    case 'parent': { const p = xpUp(n); return p ? [p] : out; }
    case 'descendant': if (tree) down(n); return out;
    case 'descendant-or-self': out.push(n); if (tree) down(n); return out;
    case 'ancestor': case 'ancestor-or-self': for (let p = axis === 'ancestor' ? xpUp(n) : n; p; p = xpUp(p)) out.push(p); return out;
    case 'following-sibling': if (tree) for (let p = $.next(n); p; p = $.next(p)) out.push(p); return out;
    case 'preceding-sibling': if (tree) for (let p = $.prev(n); p; p = $.prev(p)) out.push(p); return out;
    case 'following': if (!tree) { n = n.ownerElement; if (!n) return out; down(n); } for (let a = n; a; a = $.parent(a)) for (let p = $.next(a); p; p = $.next(p)) { out.push(p); down(p); } return out;
    case 'preceding': if (!tree) { n = n.ownerElement; if (!n) return out; } for (let a = n; a; a = $.parent(a)) for (let p = $.prev(a); p; p = $.prev(p)) { const l = out.length; out.push(p); down(p); out.push(...out.splice(l).reverse()); } return out;
    case 'attribute': return tree && $.kind(n) === 1 ? attrsOf(n).filter(x => x.ns !== XMLNS).map(x => attrNode(n, x)) : out;
  }
  return out;
};
const xpFits = (n, s) => {
  if (s.kind) {
    if (s.kind === 'node') return true;
    const k = xpTree(n) ? $.kind(n) : 2;
    return s.kind === 'text' ? k === 3 || k === 4 : s.kind === 'comment' ? k === 8 : k === 7 && (s.target === undefined || n.target === s.target);
  }
  if (!xpTree(n)) {
    if (s.axis !== 'attribute') return false;
    const { name, local, i } = n[AINFO], ns = attrNsURI(i);
    if (s.any) return s.ns === null || s.ns === ns;
    if (ns !== s.ns) return false;
    if (local === s.local) return true;
    const el = n.ownerElement;
    return local === s.low && !!el && $.ns(el) === 0 && !isXML(docOf(el));
  }
  if (s.axis === 'attribute' || $.kind(n) !== 1) return false;
  const i = $.ns(n);
  if (s.any) return s.ns === null || NS[i] === s.ns;
  const name = $.name(n);
  // An HTML document's elements go by any case, and need no prefix.
  if (i === 0 && !isXML(docOf(n))) return lc(name) === s.low && (s.ns === null || s.ns === NS[0]);
  return name === s.local && NS[i] === s.ns;
};
const xpCmp = (op, a, b) => {
  if (Array.isArray(a) && typeof b === 'boolean') a = xpBool(a);
  if (Array.isArray(b) && typeof a === 'boolean') b = xpBool(b);
  if (Array.isArray(a)) return a.some(x => xpCmp(op, xpText(x), b));
  if (Array.isArray(b)) return b.some(x => xpCmp(op, a, xpText(x)));
  if (op === '=' || op === '!=') { const eq = typeof a === 'boolean' || typeof b === 'boolean' ? xpBool(a) === xpBool(b) : typeof a === 'number' || typeof b === 'number' ? xpNum(a) === xpNum(b) : a === b; return op === '=' ? eq : !eq; }
  const x = xpNum(a), y = xpNum(b);
  return op === '<' ? x < y : op === '>' ? x > y : op === '<=' ? x <= y : x >= y;
};
const xpFirst = (c, a) => (a === undefined ? c.n : xpSort(xpSet(a))[0]);
const xpOwn = (c, a) => xpStr(a === undefined ? [c.n] : a);
// Each function: how few and how many arguments it takes, and what it does.
const XF = {
  last: [0, 0, c => c.size], position: [0, 0, c => c.pos], count: [1, 1, (c, a) => xpSet(a).length],
  id: [1, 1, (c, a) => { const d = docOf(xpTree(c.n) ? c.n : c.n.ownerElement || c.n); return xpSort((Array.isArray(a) ? a.map(xpText).join(' ') : xpStr(a)).split(/[ \t\r\n]+/).map(i => i && d.getElementById(i)).filter(Boolean)); }],
  'local-name': [0, 1, (c, a) => { const n = xpFirst(c, a); if (!n) return ''; return xpTree(n) ? ($.kind(n) === 1 ? $.name(n) : $.kind(n) === 7 ? n.target : '') : n.localName; }],
  'namespace-uri': [0, 1, (c, a) => { const n = xpFirst(c, a); return n && (!xpTree(n) || $.kind(n) === 1) ? n.namespaceURI || '' : ''; }],
  name: [0, 1, (c, a) => { const n = xpFirst(c, a); if (!n) return ''; return xpTree(n) ? ($.kind(n) === 1 ? (n.prefix ? n.prefix + ':' : '') + $.name(n) : $.kind(n) === 7 ? n.target : '') : n.name; }],
  string: [0, 1, xpOwn], concat: [2, Infinity, (c, ...a) => a.map(xpStr).join('')],
  'starts-with': [2, 2, (c, a, b) => xpStr(a).startsWith(xpStr(b))], contains: [2, 2, (c, a, b) => xpStr(a).includes(xpStr(b))],
  'substring-before': [2, 2, (c, a, b) => { a = xpStr(a); const i = a.indexOf(xpStr(b)); return i < 0 ? '' : a.slice(0, i); }],
  'substring-after': [2, 2, (c, a, b) => { a = xpStr(a); b = xpStr(b); const i = a.indexOf(b); return i < 0 ? '' : a.slice(i + b.length); }],
  substring: [2, 3, (c, a, b, l) => { const s = Math.round(xpNum(b)), e = l === undefined ? Infinity : s + Math.round(xpNum(l)); return [...xpStr(a)].filter((x, i) => i + 1 >= s && i + 1 < e).join(''); }],
  'string-length': [0, 1, (c, a) => [...xpOwn(c, a)].length],
  'normalize-space': [0, 1, (c, a) => xpOwn(c, a).replace(/[ \t\r\n]+/g, ' ').replace(/^ | $/g, '')],
  translate: [3, 3, (c, a, b, d) => { const f = [...xpStr(b)], t = [...xpStr(d)]; return [...xpStr(a)].map(x => { const i = f.indexOf(x); return i < 0 ? x : t[i] || ''; }).join(''); }],
  boolean: [1, 1, (c, a) => xpBool(a)], not: [1, 1, (c, a) => !xpBool(a)], true: [0, 0, () => true], false: [0, 0, () => false],
  lang: [1, 1, (c, a) => {
    for (let n = c.n; n; n = xpUp(n)) if (xpTree(n) && $.kind(n) === 1) { const v = n.getAttributeNS(NS[5], 'lang'); if (v !== null) { const l = lc(v), w = lc(xpStr(a)); return l === w || l.startsWith(w + '-'); } }
    return false;
  }],
  number: [0, 1, (c, a) => xpNum(a === undefined ? [c.n] : a)], sum: [1, 1, (c, a) => xpSet(a).reduce((s, n) => s + xpNum(xpText(n)), 0)],
  floor: [1, 1, (c, a) => Math.floor(xpNum(a))], ceiling: [1, 1, (c, a) => Math.ceil(xpNum(a))], round: [1, 1, (c, a) => Math.round(xpNum(a))],
};
// A set of nodes in the document's order, an element before its attributes.
const xpSort = l => {
  const u = [...new Set(l)];
  return u.length < 2 ? u : u.sort((a, b) => {
    const x = xpTree(a) ? a : a.ownerElement, y = xpTree(b) ? b : b.ownerElement;
    if (x !== y) return x && y ? $.order(x, y) : x ? 1 : -1;
    if (a === x || b === x) return a === x ? -1 : 1;
    const all = x ? attrsOf(x).map(z => z.name) : [];
    return all.indexOf(a.name) - all.indexOf(b.name);
  });
};
const xpNarrow = (l, ps) => { for (const p of ps) { const size = l.length; l = l.filter((n, i) => { const v = xpEval(p, { n, pos: i + 1, size }); return typeof v === 'number' ? v === i + 1 : xpBool(v); }); } return l; };
const xpRoot = n => { if (!xpTree(n)) { n = n.ownerElement; if (!n) return []; } return [$.root(n)]; };
const xpEval = (e, c) => {
  if ('lit' in e) return e.lit;
  if (e.bin) {
    if (e.bin === 'or') return xpBool(xpEval(e.a, c)) || xpBool(xpEval(e.b, c));
    if (e.bin === 'and') return xpBool(xpEval(e.a, c)) && xpBool(xpEval(e.b, c));
    const a = xpEval(e.a, c), b = xpEval(e.b, c);
    switch (e.bin) { case '+': return xpNum(a) + xpNum(b); case '-': return xpNum(a) - xpNum(b); case '*': return xpNum(a) * xpNum(b); case 'div': return xpNum(a) / xpNum(b); case 'mod': return xpNum(a) % xpNum(b); }
    return xpCmp(e.bin, a, b);
  }
  if (e.neg) return -xpNum(xpEval(e.neg, c));
  if (e.union) return xpSort(xpSet(xpEval(e.union[0], c)).concat(xpSet(xpEval(e.union[1], c))));
  if (e.fn) return e.fn(c, ...e.args.map(a => xpEval(a, c)));
  if (e.filter) return xpNarrow(xpSort(xpSet(xpEval(e.filter, c))), e.preds);
  let cur = e.from ? xpSet(xpEval(e.from, c)) : e.abs ? xpRoot(c.n) : [c.n];
  for (const s of e.path) {
    const out = [];
    for (const n of cur) for (const x of xpNarrow(xpAxis(n, s.axis).filter(y => xpFits(y, s)), s.preds)) out.push(x);
    cur = cur.length > 1 || s.axis.startsWith('preceding') || s.axis.startsWith('ancestor') ? xpSort(out) : out;
  }
  return cur;
};
// What a page's resolver says of a prefix; one that throws is reported.
const xpLookup = r => {
  if (r === null || r === undefined) return null;
  if (typeof r !== 'object' && typeof r !== 'function') throw new TypeError("Failed to execute 'evaluate': The provided value is not of type 'XPathNSResolver'.");
  return p => {
    try {
      let f = r;
      if (typeof r !== 'function') { f = r.lookupNamespaceURI; if (typeof f !== 'function') throw new TypeError("The provided callback is not callable."); }
      const v = f === r ? f.call(undefined, p) : f.call(r, p);
      return v === null || v === undefined ? null : `${v}`;
    } catch (err) { report(err); return null; }
  };
};
const XP_RESULT = $.symbol('xpath result'), XP_CODE = $.symbol('xpath expression');
const xpRun = (code, ctx, type, what) => {
  if (!$.isNode(ctx)) throw new TypeError(`Failed to execute 'evaluate' on '${what}': parameter 1 is not of type 'Node'.`);
  const kind = ctx.nodeType;
  if (kind === 10 || kind === 11 && !$.hostOf(ctx)) fail('NotSupportedError', `The node provided is '${ctx.nodeName}', which is not a valid context node type.`);
  type = Number(type === undefined ? 0 : type) & 0xffff;
  let v = xpEval(code, { n: ctx, pos: 1, size: 1 });
  if (type === 0) type = Array.isArray(v) ? 4 : typeof v === 'number' ? 1 : typeof v === 'string' ? 2 : 3;
  else if (type === 1) v = xpNum(v); else if (type === 2) v = xpStr(v); else if (type === 3) v = xpBool(v);
  else if (type <= 9) { if (!Array.isArray(v)) throw new TypeError("The result is not a node set, and therefore cannot be converted to the desired type."); }
  else fail('NotSupportedError', 'The result type is not supported.');
  const r = Object.create(XPathResult.prototype);
  hide(r, XP_RESULT, { v, type, at: 0, version: $.version() });
  return r;
};
class XPathResult {
  constructor() { illegal(); }
  get resultType() { return this[XP_RESULT].type; }
  get numberValue() { const r = this[XP_RESULT]; if (r.type !== 1) throw new TypeError('The result type is not a number.'); return r.v; }
  get stringValue() { const r = this[XP_RESULT]; if (r.type !== 2) throw new TypeError('The result type is not a string.'); return r.v; }
  get booleanValue() { const r = this[XP_RESULT]; if (r.type !== 3) throw new TypeError('The result type is not a boolean.'); return r.v; }
  get singleNodeValue() { const r = this[XP_RESULT]; if (r.type < 8) throw new TypeError('The result type is not a single node.'); return r.v[0] || null; }
  get invalidIteratorState() { const r = this[XP_RESULT]; return (r.type === 4 || r.type === 5) && r.version !== $.version(); }
  get snapshotLength() { const r = this[XP_RESULT]; if (r.type !== 6 && r.type !== 7) throw new TypeError('The result type is not a snapshot.'); return r.v.length; }
  iterateNext() {
    const r = this[XP_RESULT];
    if (r.type !== 4 && r.type !== 5) throw new TypeError('The result type is not an iterator.');
    if (r.version !== $.version()) fail('InvalidStateError', 'The document has mutated since the result was returned.');
    return r.v[r.at++] || null;
  }
  snapshotItem(i) { need(1, arguments, "'snapshotItem' on 'XPathResult'"); const r = this[XP_RESULT]; if (r.type !== 6 && r.type !== 7) throw new TypeError('The result type is not a snapshot.'); return r.v[toULong(i)] || null; }
}
tag(XPathResult, 'XPathResult');
constants(XPathResult, ['ANY_TYPE', 'NUMBER_TYPE', 'STRING_TYPE', 'BOOLEAN_TYPE', 'UNORDERED_NODE_ITERATOR_TYPE', 'ORDERED_NODE_ITERATOR_TYPE', 'UNORDERED_NODE_SNAPSHOT_TYPE', 'ORDERED_NODE_SNAPSHOT_TYPE', 'ANY_UNORDERED_NODE_TYPE', 'FIRST_ORDERED_NODE_TYPE']);
class XPathExpression {
  constructor() { illegal(); }
  evaluate(ctx, type) { need(1, arguments, "'evaluate' on 'XPathExpression'"); return xpRun(this[XP_CODE], ctx, type, 'XPathExpression'); }
}
tag(XPathExpression, 'XPathExpression');
const XPathParts = {
  createExpression(s) { need(1, arguments, `'createExpression' on '${this.constructor.name}'`); s = str(s); const code = xpParse(s, xpLookup(arguments[1])), x = Object.create(XPathExpression.prototype); hide(x, XP_CODE, code); return x; },
  createNSResolver(n) { need(1, arguments, `'createNSResolver' on '${this.constructor.name}'`); if (!$.isNode(n)) throw new TypeError("parameter 1 is not of type 'Node'."); return n; },
  evaluate(s, ctx) { need(2, arguments, `'evaluate' on '${this.constructor.name}'`); s = str(s); if (!$.isNode(ctx)) throw new TypeError("Failed to execute 'evaluate': parameter 2 is not of type 'Node'."); return xpRun(xpParse(s, xpLookup(arguments[2])), ctx, arguments[3], 'Document'); },
};
class XPathEvaluator { constructor() {} }
tag(XPathEvaluator, 'XPathEvaluator');
for (const C of [XPathEvaluator, Document]) mixin(C, XPathParts);
