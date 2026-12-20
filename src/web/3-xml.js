// ----------------------------------------------------------------- XML
const XML_TYPES = /^(text\/xml|application\/xml|[^;]*\+xml)$/i;
const entityText = name => { const f = $.create(11), s = `&${name};`; $.parse(f, 'body', s, 0); const t = $.text(f); return t === s ? null : t; };
const XML_ENTITIES = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
// Reads XML into a document or fragment. Each call of the function returned
// goes on to the next script element, or null at the end; a mistake throws.
// seen(element) hears of every element made.
const xmlReader = (src, root, { context = null, seen = () => {} } = {}) => {
  src = src.replace(/\r\n?/g, '\n').replace(/^﻿/, '');
  const isDoc = $.kind(root) === 9;
  const stack = [];
  const entities = new Map();
  // Each replacement is a separate XML input. Keep its parent cursor even
  // when a script pauses the reader, and share the limit with attributes.
  const inputs = [];
  let remaining = Math.max(8 * 1024 * 1024, src.length * 16);
  const replacement = (ref, depth) => {
    if (inputs.length + depth >= 9 || inputs.some(x => x.ref === ref)) bad('entities refer to one another');
    const text = entities.get(ref);
    remaining -= text.length + 1;
    if (remaining < 0) bad('entity expansion limit exceeded');
    return text;
  };
  let i = 0, xhtml = false, top = false, ended = false;
  let at = root, scope = new Map([['xml', NS[5]], ['xmlns', XMLNS]]);
  if (context) {
    for (const e of (function up(e) { return e ? [...up(e.parentElement), e] : []; })(context)) {
      scope.set(e.prefix || '', e.namespaceURI);
      for (const a of attrsOf(e)) if (a.ns === XMLNS) scope.set(a.name === 'xmlns' ? '' : a.local, a.value);
    }
  }
  const bad = why => { const before = src.slice(0, i), line = before.split('\n').length; const e = new Error(`error on line ${line} at column ${i - before.lastIndexOf('\n')}: ${why}`); e.xml = true; throw e; };
  const NAME = /[:A-Z_a-zÀ-￿][:A-Z_a-zÀ-￿\-.0-9·]*/y, SPACE = /[ \t\n]+/y;
  const name = () => { NAME.lastIndex = i; const m = NAME.exec(src); if (!m) bad('a name is expected'); i = NAME.lastIndex; return m[0]; };
  const space = () => { SPACE.lastIndex = i; const m = SPACE.exec(src); if (m) i = SPACE.lastIndex; return !!m; };
  const until = (s, what) => { const j = src.indexOf(s, i); if (j < 0) bad(`${what} is not finished`); const t = src.slice(i, j); i = j + s.length; return t; };
  const quoted = () => { const q = src[i]; if (q !== '"' && q !== "'") bad('a quoted value is expected'); i++; return until(q, 'a quoted value'); };
  const reference = (ref, deep) => {
    if (ref[0] === '#') { const n = ref[1] === 'x' ? (/^#x[\da-f]+$/i.test(ref) ? parseInt(ref.slice(2), 16) : NaN) : /^#\d+$/.test(ref) ? parseInt(ref.slice(1), 10) : NaN; if (!(n === 9 || n === 10 || n === 13 || (n >= 32 && n <= 0xd7ff) || (n >= 0xe000 && n <= 0xfffd) || (n >= 0x10000 && n <= 0x10ffff))) bad('not a character'); return String.fromCodePoint(n); }
    if (Object.hasOwn(XML_ENTITIES, ref)) return XML_ENTITIES[ref];
    if (entities.has(ref)) return expand(replacement(ref, deep || 0), (deep || 0) + 1);
    const t = xhtml ? entityText(ref) : null;
    return t === null ? bad(`Entity '${ref}' not defined`) : t;
  };
  const expand = (s, deep) => (s.includes('&') ? s.replace(/&([^;&<\s]*)(;?)/g, (m, ref, end) => { if (!end || !ref) bad('a reference is not finished'); return reference(ref, deep); }) : s);
  const addText = s => { if (s === '') return; const last = $.last(at); if (last && $.kind(last) === 3) $.setData(last, $.data(last) + s); else rawInsert(at, textIn(G.document, s), null); };
  const add = (kind, n, data) => { const x = $.create(kind, n); if (data !== undefined) $.setData(x, data); rawInsert(at, x, null); return x; };
  const doctype = () => {
    i += 9;
    if (!space()) bad('a space is expected');
    const n = name();
    let pub = '', sys = '';
    space();
    if (src.startsWith('PUBLIC', i)) { i += 6; space(); pub = quoted(); space(); sys = quoted(); } else if (src.startsWith('SYSTEM', i)) { i += 6; space(); sys = quoted(); }
    space();
    if (src[i] === '[') {
      i++;
      for (;;) {
        space();
        if (src[i] === ']') { i++; break; }
        if (src.startsWith('<!--', i)) { i += 4; until('-->', 'a comment'); }
        else if (src.startsWith('<?', i)) until('?>', 'an instruction');
        else if (src.startsWith('<!', i)) {
          const from = i;
          while (i < src.length && src[i] !== '>') if (src[i] === '"' || src[i] === "'") quoted(); else i++;
          i++;
          const m = /^<!ENTITY\s+([^\s%]+)\s+(?:"([^"]*)"|'([^']*)')\s*>$/.exec(src.slice(from, i));
          if (m && !entities.has(m[1])) entities.set(m[1], m[2] === undefined ? m[3] : m[2]);
        } else if (src[i] === '%') until(';', 'a reference');
        else bad('the document type is malformed');
      }
      space();
    }
    if (src[i] !== '>') bad('the document type is not finished');
    i++;
    xhtml = /XHTML|MathML/.test(pub);
    const t = add(10, n);
    $.doctype(t, pub, sys);
  };
  const split = q => { const j = q.indexOf(':'); if (j < 0) return ['', q]; if (j === 0 || j === q.length - 1 || q.includes(':', j + 1)) bad(`'${q}' is not a qualified name`); return [q.slice(0, j), q.slice(j + 1)]; };
  const open = () => {
    i++;
    const q = name(), list = [];
    let empty = false;
    for (;;) {
      const gap = space();
      if (src[i] === '>') { i++; break; }
      if (src.startsWith('/>', i)) { i += 2; empty = true; break; }
      if (!gap || i >= src.length) bad(`the tag '${q}' is malformed`);
      const a = name();
      space();
      if (src[i] !== '=') bad(`Specification mandates value for attribute ${a}`);
      i++;
      space();
      const v = quoted();
      if (v.includes('<')) bad(`the value of '${a}' has a '<' in it`);
      if (list.some(x => x[0] === a)) bad(`Attribute ${a} redefined`);
      list.push([a, expand(v.replace(/[\t\n]/g, ' '))]);
    }
    const outer = scope;
    if (list.some(x => x[0].startsWith('xmlns'))) { scope = new Map(scope); for (const [a, v] of list) if (a === 'xmlns') { if (v === XMLNS || v === NS[5]) bad('reserved namespace URI'); scope.set('', v || null); } else if (a.startsWith('xmlns:')) { const p = a.slice(6); if (p === 'xmlns' || v === '' || v === XMLNS || (p === 'xml') !== (v === NS[5])) bad('invalid namespace declaration'); scope.set(p, v); } }
    const [prefix, local] = split(q);
    if (prefix && !scope.has(prefix)) bad(`Namespace prefix ${prefix} on ${local} is not defined`);
    const el = $.create(1, local, nsIndex(scope.get(prefix) || null));
    if (prefix) { treeState.prefixes = true; hide(el, PREFIX, prefix); }
    const names = new Set();
    for (const [a, v] of list) {
      const [p, l] = split(a);
      if (p && !scope.has(p)) bad(`Namespace prefix ${p} for ${l} on ${local} is not defined`);
      const ns = a === 'xmlns' ? XMLNS : p ? scope.get(p) : null, key = ns + '|' + l;
      if (names.has(key)) bad(`Namespaced Attribute ${l} in '${ns}' redefined`);
      names.add(key);
      $.putAttr(el, a, v, attrNs(ns), l);
      if (a === 'checked' || a === 'selected') attrChanged(el, a, null, v, null);
    }
    rawInsert(at, el, null);
    seen(el);
    if (!empty) { stack.push([el, q, outer]); at = $.ns(el) === 0 && local === 'template' ? el.content : el; return null; }
    scope = outer;
    return done(el);
  };
  const done = el => ($.name(el) === 'script' && $.ns(el) < 2 ? el : null);
  const close = () => {
    i += 2;
    const q = name();
    space();
    if (src[i] !== '>') bad(`the end tag '${q}' is malformed`);
    i++;
    const last = stack.pop();
    if (!last || last[1] !== q) bad(last ? `Opening and ending tag mismatch: ${last[1]} and ${q}` : `the end tag '${q}' has no start`);
    scope = last[2];
    const p = stack.length ? stack[stack.length - 1][0] : root;
    at = stack.length && $.ns(p) === 0 && $.name(p) === 'template' ? p.content : p;
    return done(last[0]);
  };
  return () => {
    if (i === 0 && /^<\?xml[ \t\n]/.test(src) && isDoc) { const t = until('?>', 'the declaration'); if (!/^<\?xml\s+version\s*=/.test(t)) bad('the XML declaration is malformed'); }
    while (i < src.length || inputs.length) {
      if (i === src.length) {
        const parent = inputs.pop();
        if (at !== parent.at) bad('unbalanced markup in entity');
        src = parent.src;
        i = parent.resume;
        continue;
      }
      if (src[i] !== '<') {
        let j = src.indexOf('<', i);
        if (j < 0) j = src.length;
        const t = src.slice(i, j);
        if (isDoc && !stack.length) { if (/[^ \t\n]/.test(t)) bad(top ? 'Extra content at the end of the document' : "Start tag expected, '<' not found"); i = j; continue; }
        if (t.includes(']]>')) bad("']]>' in text");
        if (entities.size && t.includes('&')) {
          const refs = /&([^;&#\s]+);/g;
          let m;
          while ((m = refs.exec(t)) && (Object.hasOwn(XML_ENTITIES, m[1]) || !entities.has(m[1]))) {}
          if (m) {
            if (m.index) addText(expand(t.slice(0, m.index)));
            const ref = m[1], text = replacement(ref, 0);
            inputs.push({ ref, src, resume: i + m.index + m[0].length, at });
            src = text;
            i = 0;
            continue;
          }
        }
        const v = expand(t);
        i = j;
        addText(v);
      } else if (src.startsWith('<!--', i)) { i += 4; const t = until('-->', 'Comment'); if (t.includes('--') || t.endsWith('-')) bad("'--' in a comment"); add(8, undefined, t); }
      else if (src.startsWith('<![CDATA[', i)) { if (isDoc && !stack.length) bad('text outside the root element'); i += 9; add(4, '#cdata-section', until(']]>', 'CDATA section')); }
      else if (src.startsWith('<?', i)) { i += 2; const n = name(); if (/^xml$/i.test(n)) bad('XML declaration allowed only at the start of the document'); const gap = space(); const t = until('?>', 'a processing instruction'); if (!gap && t !== '') bad('a processing instruction is malformed'); add(7, n, t); }
      else if (src.startsWith('<!DOCTYPE', i) && isDoc && !top) doctype();
      else if (src[i + 1] === '/') { const s = close(); if (s) return s; }
      else {
        if (isDoc && !stack.length) { if (top) bad('Extra content at the end of the document'); top = true; }
        const s = open();
        if (s) return s;
      }
    }
    if (stack.length) bad(`Premature end of data in tag ${stack[stack.length - 1][1]}`);
    if (isDoc && !top) bad('Document is empty');
    return null;
  };
};
const XML_ERROR = 'http://www.mozilla.org/newlayout/xml/parsererror.xml';
// What a document that cannot be read holds instead.
const xmlFailed = (d, why) => {
  for (const c of $.kids(d, false)) removeNode(c);
  const e = $.create(1, 'parsererror', nsIndex(XML_ERROR));
  $.putAttr(e, 'xmlns', XML_ERROR, 6, 'xmlns');
  rawInsert(e, textIn(G.document, why), null);
  rawInsert(d, e, null);
};
const xmlDocument = (s, type, url) => {
  const d = newDocument(Document.prototype, { xml: true, type, url: url || K.url });
  try { const next = xmlReader(s, d); for (let n = next(); n; n = next()) $.setState(n, $.state(n) | 16); } catch (e) { if (!e.xml) throw e; xmlFailed(d, e.message); }
  return d;
};
// Markup set on an element of an XML document.
K.parseXML = (s, f, context) => {
  try { const next = xmlReader(s, f, { context }); for (let n = next(); n; n = next()) $.setState(n, $.state(n) | 16); } catch (e) { if (!e.xml) throw e; fail('SyntaxError', 'The provided markup is invalid XML, and therefore cannot be inserted into an XML document.'); }
};

// --------------------------------------------------------- serialization
const xmlEscape = (s, attr) => { s = s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); return attr ? s.replace(/"/g, '&quot;').replace(/\t/g, '&#9;').replace(/\n/g, '&#xA;').replace(/\r/g, '&#xD;') : s; };
const BAD_XML_CHAR = /[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]/;
const checkXmlText = s => {
  if (BAD_XML_CHAR.test(s) || s.toWellFormed() !== s) fail('InvalidStateError', 'The serialized data contains an invalid XML character.');
};
const VOID = new Set(['area', 'base', 'basefont', 'bgsound', 'br', 'col', 'embed', 'frame', 'hr', 'img', 'input', 'keygen', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
// In XHTML, both innerHTML and the whole element serialize the inert
// template contents. A template in any other namespace uses its children.
const xmlContent = n => $.ns(n) === 0 && $.name(n) === 'template' ? n.content : n;
const xmlText = (node, inherited, prefixes, counter, strict = false) => {
  const kids = (n, ns, map) => $.kids(n, false).map(c => xmlText(c, ns, map, counter, strict)).join('');
  switch ($.kind(node)) {
    case 2: return '';
    case 3: { const d = $.data(node); if (strict) checkXmlText(d); return xmlEscape(d, false); }
    case 4: { const d = $.data(node); if (strict) { checkXmlText(d); if (d.includes(']]>')) fail('InvalidStateError', 'CDATA cannot contain ]]>'); } return `<![CDATA[${d}]]>`; }
    case 7: { const t = $.name(node), d = $.data(node); if (strict) { if (t.includes(':') || /^xml$/i.test(t) || d.includes('?>')) fail('InvalidStateError', 'Invalid processing instruction.'); checkXmlText(d); } return `<?${t} ${d}?>`; }
    case 8: { const d = $.data(node); if (strict) { checkXmlText(d); if (d.includes('--') || d.endsWith('-')) fail('InvalidStateError', 'Invalid XML comment.'); } return `<!--${d}-->`; }
    case 9: case 11: return kids(node, inherited, prefixes);
    case 10: { const p = node.publicId, s = node.systemId; return `<!DOCTYPE ${node.name}${p ? ` PUBLIC "${p}"` : s ? ' SYSTEM' : ''}${s ? ` "${s}"` : ''}>`; }
  }
  const ns = NS[$.ns(node)], local = $.name(node);
  if (strict && (local.includes(':') || !XMLNAME.test(local))) fail('InvalidStateError', `Invalid XML element local name '${local}'.`);
  const map = new Map([...prefixes].map(([k, v]) => [k, v.slice()])), localMap = new Map();
  const note = (u, p) => {
    // The nearest binding wins. Do not select an ancestor's old meaning
    // for the same prefix when serializing another namespace here.
    for (const [uri, list] of map) {
      if (uri === u) continue;
      const at = list.indexOf(p);
      if (at < 0) continue;
      list.splice(at, 1);
      if (!list.length) map.delete(uri);
    }
    const list = map.get(u);
    if (list) list.push(p);
    else map.set(u, [p]);
  };
  let localDefault = null;
  for (const a of attrsOf(node)) if (a.ns === XMLNS) {
    if (a.name === 'xmlns') { localDefault = a.value; continue; }
    if (a.value === NS[5]) continue;
    const u = a.value || null;
    if ((map.get(u) || []).includes(a.local)) continue;
    note(u, a.local);
    localMap.set(a.local, u);
  }
  const prefer = (u, want) => { const l = map.get(u); return l ? (l.includes(want) ? want : l[l.length - 1]) : null; };
  const prefixInUse = p => localMap.has(p) || [...map.values()].some(list => list.includes(p));
  const freshPrefix = () => {
    let p;
    do { p = 'ns' + counter.n++; } while (prefixInUse(p));
    return p;
  };
  let name, out = '', inner = inherited, dropDefault = false;
  if (inherited === ns) {
    if (localDefault !== null && !(localDefault === '' && [...localMap.values()].includes(null))) dropDefault = true;
    name = ns === NS[5] ? 'xml:' + local : local;
  } else {
    let prefix = node.prefix, found = prefer(ns, prefix);
    if (prefix === 'xmlns') found = 'xmlns';
    if (found !== null) { name = found + ':' + local; if (localDefault !== null && localDefault !== NS[5]) inner = localDefault || null; }
    else if (prefix !== null) {
      if (localMap.has(prefix)) prefix = freshPrefix();
      note(ns, prefix);
      name = prefix + ':' + local;
      out += ` xmlns:${prefix}="${xmlEscape(ns || '', true)}"`;
      if (localDefault !== null) inner = localDefault || null;
    } else if (localDefault === null || localDefault !== (ns || '')) {
      dropDefault = true;
      name = local;
      inner = ns;
      out += ` xmlns="${xmlEscape(ns || '', true)}"`;
    } else { name = local; inner = ns; }
  }
  for (const a of attrsOf(node)) {
    if (strict) {
      if (a.local.includes(':') || !XMLNAME.test(a.local)) fail('InvalidStateError', `Invalid XML attribute local name '${a.local}'.`);
      checkXmlText(a.value);
    }
    let p = null;
    if (a.ns === null && a.local === 'xmlns') {
      if (dropDefault || (ns || '') !== a.value) continue;
    }
    if (a.ns !== null) {
      const own = a.name !== a.local ? a.name.slice(0, a.name.length - a.local.length - 1) : null;
      if (a.ns === NS[5]) p = 'xml';
      else {
        p = prefer(a.ns, own);
        if (a.ns === XMLNS) {
          if (a.value === NS[5] || (a.name === 'xmlns' && dropDefault)) continue;
          if (own !== null) { if (!localMap.has(a.local) || localMap.get(a.local) !== a.value) { const l = prefixes.get(a.value || null); if (l && l.includes(a.local)) continue; } p = 'xmlns'; } else p = null;
        } else if (p === null) {
          p = own !== null && !prefixInUse(own) ? own : freshPrefix();
          note(a.ns, p);
          localMap.set(p, a.ns);
          out += ` xmlns:${p}="${xmlEscape(a.ns, true)}"`;
        }
      }
    }
    out += ` ${p !== null ? p + ':' : ''}${a.local}="${xmlEscape(a.value, true)}"`;
  }
  const from = xmlContent(node);
  if (!$.first(from)) return $.ns(node) === 0 ? (VOID.has(local) ? `<${name}${out} />` : `<${name}${out}></${name}>`) : `<${name}${out}/>`;
  return `<${name}${out}>${kids(from, inner, map)}</${name}>`;
};
const xmlOf = n => xmlText(n, null, new Map([[NS[5], ['xml']]]), { n: 1 }, false);
K.xmlOf = (n, outer) => {
  const serialize = c => xmlText(c, null, new Map([[NS[5], ['xml']]]), { n: 1 }, true);
  return outer ? serialize(n) : $.kids(xmlContent(n), false).map(serialize).join('');
};
