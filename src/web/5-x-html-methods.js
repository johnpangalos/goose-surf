// Methods that put HTML in a page, at once or as a stream, through the
// sanitizer if asked. A parser of their own reads it, whose state is a list
// that the engine fills (streamOpen in ks_web.goose): `list[0]` is the source
// that is left.
const openMarkup = (target, before, ctx, config, runs, live) => {
  const d = docOf(ctx || target), info = docInfo(d), name = ctx ? $.name(ctx) : null, inert = ctx && name === 'template' && !$.ns(ctx);
  const form = !ctx ? null : $.closest(ctx, 'form'), registry = live && !inert && d === document ? registryFor(target) : null;
  const rules = config && [config.comments, !!config.processingInstructions, [...(config.processingInstructions || config.removeProcessingInstructions)]];
  // The elements that a parser adds by itself.
  if (rules) for (const n of ['html', 'head', 'body', 'tbody', 'tr', 'colgroup', 'p', 'br']) rules.push(n, 0, sanAction(config, n, NS[0]));
  return {
    target, before, live, runs,
    list: $.streamOpen(target, before, name, ctx ? $.ns(ctx) : 0, d.compatMode === 'BackCompat', !!ctx && !info && !inert && K.may('scripts'), runs, form),
    // Whether comments stay, whether the targets listed are the only ones,
    // the targets, and then the elements seen so far (h_rule).
    config, rules, implied: rules ? rules.length : 0, places: new Map(),
    // The definitions of a registry that isn't the page's own are for later.
    defined: registry === defaultRegistry && customs.size > 0, scoped: registry && registry !== defaultRegistry ? registry : null,
    text: '', later: [], more: true, final: false, over: false, cr: false, busy: false, gone: false,
    constructing: false, shadows: new Set(), wait: null, deferred: [], sheets: () => false, go: null, closing: null, styles: new Set(),
  };
};
const judgeMarkup = (st, tag) => {
  const ns = tag[0], name = tag[1], rules = st.rules, key = ns + name;
  let i = st.places.get(key);
  if (i === undefined) {
    // The rules for the elements that a parser adds by itself are there already.
    for (i = 3; i < st.implied && !(rules[i] === name && rules[i + 1] === ns); ) i += 3;
    if (i >= st.implied) { i = rules.length; rules.push(name, ns, sanAction(st.config, name, NS[ns])); }
    st.places.set(key, i);
  }
  return rules[i + 2] ? [] : sanJudge(st.config, tag);
};
const settleMarkup = st => {
  let seen = $.seen();
  if (st.scoped) {
    for (const n of $.query(st.target, '*', true)) if (n[CE_REG] === undefined && registryFor(n) !== st.scoped) setRegistry(n, st.scoped);
    for (const n of seen) if (n[UP] === undefined && $.contains(st.target, n) && st.scoped[CE_DATA].defs.has(customName(n))) upgrade(n, $.connected(n), st.scoped);
  }
  // A style element counts once all of it is there.
  if (st.styles.size || seen.some(n => $.name(n) === 'style')) {
    seen = seen.filter(n => $.name(n) !== 'style' || !st.styles.add(n));
    for (const n of st.styles) {
      const open = !st.over && st.list.includes(n);
      hide(n, K.UNFINISHED, open);
      if (!open) { st.styles.delete(n); seen.push(n); }
    }
  }
  settleParsed(st, seen);
};
// Parses on until a script has to wait, or the source is used up. Returns
// whether it got that far.
const feedMarkup = st => {
  if (st.busy) return false;
  st.busy = true;
  let prepared = null, keep = null;
  try {
    while (!st.over && !st.gone) {
      if (st.wait) {
        const run = st.wait.run;
        if (!run) return false;
        st.wait = null;
        run();
        $.checkpoint();
        continue;
      }
      if (st.text) { for (const piece of inPieces(st.text)) st.later.push(piece); st.text = ''; }
      const src = st.more && st.later.length ? withNext(st.list[0], st.later) : st.list[0];
      st.more = false;
      const end = st.final && !st.later.length, ends = end && !src;
      const records = observers.length && st.live ? [] : null, slots = K.shadows ? [] : null;
      if (ends) st.over = true;
      const what = $.streamFeed(st.list, ends ? null : src, end, records, st.defined, prepared, slots, st.rules, keep, quietTree());
      const kept = keep;
      prepared = keep = null;
      K.openParsed();
      if (slots?.length) for (const root of new Set(slots)) assignSlots(root);
      tellParsed(records);
      for (const root of st.shadows) assignSlots(root);
      if (st.live) settleMarkup(st);
      else $.seen();
      // The parser had to put something before a node that has moved.
      if (st.live && st.list[2] & 256) { st.misplaced(); break; }
      if (ends) break;
      if (what === null) { st.more = true; if (end || st.later.length) continue; break; }
      if (what === true) continue;
      if (Array.isArray(what)) {
        if (typeof what[0] === 'number') keep = judgeMarkup(st, what);
        else if (typeof what[0] === 'string') { prepared = constructParsed(what, st, false, kept); keep = kept; }
        else prepared = answerParsed(what, st, false);
        continue;
      }
      if (!st.live) continue;
      $.checkpoint();
      if (!st.gone) parsedScript(what, st);
      $.checkpoint();
    }
  } finally {
    st.busy = false;
    if (st.live) K.showChoices(st.target);
  }
  return !st.wait;
};
// Parses markup in one go, into a fragment that is put in the page later.
const markupInto = (f, ctx, html, config, runs, target = ctx) => {
  const st = openMarkup(f, null, ctx, config, runs, false), d = docOf(ctx);
  st.text = html;
  st.final = true;
  feedMarkup(st);
  K.showChoices(f);
  if (K.scoped) {
    const registry = registryFor(target);
    if (registry !== d.customElementRegistry) for (const n of $.query(f, '*', true)) setRegistry(n, registry);
  }
  return f;
};
const markupFragment = (target, html, options, safe) => {
  const ctx = $.kind(target) === 1 ? target : hostElement(target);
  if (safe && isScriptContext(ctx)) return null;
  const config = sanOptions(options, safe), runs = options.runScripts;
  const d = docOf(target);
  let f;
  if (!config && !runs) {
    f = fragmentFrom(target, html, true);
    declareShadows(f);
  } else {
    f = markupInto(fragmentIn(d), ctx, html, config, runs, target);
  }
  if (K.xmlDocs && isXML(d)) for (const n of $.query(f, '*', true)) markXML(n, d);
  return f;
};
const isScriptContext = n => $.name(n) === 'script' && $.ns(n) < 2;
const isHTMLRoot = n => $.kind(n) === 1 && $.name(n) === 'html' && !$.ns(n);
const isTemplate = n => $.kind(n) === 1 && $.name(n) === 'template' && !$.ns(n);
// The element that a shadow root or a template's content belongs to.
const hostElement = f => $.hostOf(f) || f[THOST] || null;
const markupPlace = (n, what) => {
  const p = $.parent(n);
  if (!p) return null;
  const no = why => fail('HierarchyRequestError', `Failed to execute '${what}': ${why}`);
  if (isTemplate(p)) no('The parent is a template element.');
  if ($.kind(p) !== 1 && !($.kind(p) === 11 && hostElement(p))) no('The parent is not an element or a shadow root.');
  notHTMLRoot(p, what);
  return p;
};
const notHTMLRoot = (p, what) => { if (isHTMLRoot(p)) fail('HierarchyRequestError', `Failed to execute '${what}': The parent is an html element.`); };
const putMarkup = (parent, before, html, options, safe) => {
  const f = markupFragment(parent, html, options, safe), list = f && watchCustom() ? $.kids(f, false) : null;
  if (f) insertNode(parent, f, before);
  if (list) upgradeMarkup(parent, list);
};
// The elements that a method makes are custom ones too if they don't get into
// the document.
const upgradeMarkup = (parent, list) => {
  if ($.connected(parent) || docOf(parent) !== document) return;
  const registry = registryFor(parent);
  if (registry) for (const n of list) if ($.kind(n) === 1) upgradeTree(n, registry);
};
const streamMarkup = (target, before, options, safe, what, replace = null) => {
  const ctx = $.kind(target) === 1 ? target : hostElement(target);
  if (isScriptContext(ctx)) fail('NotSupportedError', `Failed to execute '${what}': The target is a script element.`);
  const config = sanOptions(options, safe), runs = options.runScripts;
  if (replace) replace();
  const st = openMarkup(target, before, ctx, config, runs, true);
  const w = newWritable();
  let error = null;
  const stop = () => {
    if (st.gone || st.over) return;
    st.gone = true;
    st.wait = null;
    st.deferred.length = 0;
    st.text = ''; st.later = [];
    // A script that is still open never runs.
    for (const n of st.list) if ($.isNode(n) && $.kind(n) === 1 && $.name(n) === 'script') $.setState(n, $.state(n) | 16);
    // A style element that is still open has all it gets.
    for (const n of st.styles) { hide(n, K.UNFINISHED, false); if ($.connected(n)) K.style(n, false); }
    st.styles.clear();
    streaming.delete(st);
  };
  st.break = (name, why) => {
    if (error) return;
    error = new DOMException(`The markup can't be streamed: ${why}`, name);
    stop();
    if (w[ST].state === 'writable') startErroring(w, error);
    if (st.closing) { st.closing.reject(error); st.closing = null; }
  };
  st.misplaced = () => st.break('HierarchyRequestError', 'the node it goes before was moved or removed');
  // Scripts that waited for the end of the markup run one by one, in tasks.
  const runLate = () => {
    if (st.deferred[0]?.run) queueTask(() => { const job = st.deferred.shift(); if (job) { job.run(); runLate(); } });
  };
  st.go = () => {
    if (st.over) { runLate(); return; }
    if (st.gone || !feedMarkup(st) || !st.over) return;
    streaming.delete(st);
    st.closing?.resolve(undefined);
    st.closing = null;
    if (st.deferred.length) queueTask(runLate);
  };
  setupWritable(w, () => undefined, chunk => {
    try { chunk = str(chunk); } catch (e) { stop(); return rejectedWith(e); }
    if (!error && before && $.parent(before) !== target) st.misplaced();
    if (error) return rejectedWith(error);
    // A line end can be split between two chunks.
    if (st.cr && chunk[0] === '\n') chunk = chunk.slice(1);
    if (chunk) st.cr = chunk.endsWith('\r');
    st.text += chunk;
    st.go();
    return error ? rejectedWith(error) : resolvedWith(undefined);
  }, () => {
    const p = pledge();
    st.closing = p;
    st.final = true;
    st.go();
    return p.promise;
  }, () => { stop(); return resolvedWith(undefined); }, 1, () => 1);
  streaming.add(st);
  return w;
};
const streaming = new Set();
// The streams of a document that goes away fail.
K.stopStreams = () => { for (const st of [...streaming]) st.break('InvalidStateError', 'the document is gone'); };
const markupOptions = (v, safe) => {
  if (v === undefined || v === null) return {};
  if (typeof v !== 'object' && typeof v !== 'function') throw new TypeError("The provided value is not of type 'SetHTMLOptions'.");
  const runScripts = !safe && !!v.runScripts;
  return { runScripts, sanitizer: v.sanitizer };
};
const markupTarget = n => (isTemplate(n) ? n.content : n);
for (const safe of [true, false]) {
  const end = safe ? 'HTML' : 'HTMLUnsafe', inside = {}, beside = {};
  const method = (on, name, count, f) => {
    name += end;
    const m = count ? { [name](html, options = undefined) { need(1, arguments, `'${name}'`); if (!$.isNode(this)) throw new TypeError('Illegal invocation'); f(this, str(html), markupOptions(options, safe), name); } }
      : { [name](options = undefined) { if (!$.isNode(this)) throw new TypeError('Illegal invocation'); return f(this, markupOptions(options, safe), name); } };
    on[name] = m[name];
  };
  method(inside, 'set', 1, (n, html, o) => {
    const target = markupTarget(n), f = markupFragment(target, html, o, safe);
    if (!f) return;
    const list = watchCustom() ? $.kids(f, false) : null;
    replaceAll(target, f);
    if (list) upgradeMarkup(target, list);
  });
  method(inside, 'append', 1, (n, html, o, name) => { const t = markupTarget(n); notHTMLRoot(t, name); putMarkup(t, null, html, o, safe); });
  method(inside, 'prepend', 1, (n, html, o, name) => { const t = markupTarget(n); notHTMLRoot(t, name); putMarkup(t, $.first(t), html, o, safe); });
  method(inside, 'stream', 0, (n, o, name) => { const t = markupTarget(n); return streamMarkup(t, null, o, safe, name, () => replaceAll(t, null)); });
  method(inside, 'streamAppend', 0, (n, o, name) => { const t = markupTarget(n); notHTMLRoot(t, name); return streamMarkup(t, null, o, safe, name); });
  method(inside, 'streamPrepend', 0, (n, o, name) => { const t = markupTarget(n); notHTMLRoot(t, name); return streamMarkup(t, $.first(t), o, safe, name); });
  method(beside, 'before', 1, (n, html, o, name) => { const p = markupPlace(n, name); if (p) putMarkup(p, n, html, o, safe); });
  method(beside, 'after', 1, (n, html, o, name) => { const p = markupPlace(n, name); if (p) putMarkup(p, $.next(n), html, o, safe); });
  method(beside, 'replaceWith', 1, (n, html, o, name) => {
    const p = markupPlace(n, name), f = p && markupFragment(p, html, o, safe);
    if (!f) return;
    const list = watchCustom() ? $.kids(f, false) : null;
    replaceNode(p, f, n);
    if (list) upgradeMarkup(p, list);
  });
  const stream = (word, f) => method(beside, word, 0, (n, o, name) => {
    const p = markupPlace(n, name);
    if (!p) fail('HierarchyRequestError', `Failed to execute '${name}': The node has no parent.`);
    return f(p, n, o, name);
  });
  stream('streamBefore', (p, n, o, name) => streamMarkup(p, n, o, safe, name));
  stream('streamAfter', (p, n, o, name) => streamMarkup(p, $.next(n), o, safe, name));
  stream('streamReplaceWith', (p, n, o, name) => streamMarkup(p, $.next(n), o, safe, name, () => removeNode(n)));
  mixin(Element, inside);
  mixin(ShadowRoot, inside);
  mixin(Element, beside);
  mixin(CharacterData, beside);
}
// Whole documents.
const parsedDocument = (html, options, safe) => {
  options = markupOptions(options, true);
  const config = sanOptions(options, safe);
  let d;
  if (!config) d = htmlDocument(html, 'about:blank');
  else {
    d = htmlDocument(null, 'about:blank');
    const st = openMarkup(d, null, null, config, false, false);
    st.text = html;
    st.final = true;
    feedMarkup(st);
    d[DOC].quirks = st.list[1];
    K.showChoices(d);
    for (const s of $.query(d, 'script', true)) $.setState(s, $.state(s) | 16);
  }
  declareShadows(d);
  d[DOC].shadows = true;
  d[DOC].ownBase = true;
  return d;
};
const parseMethod = (name, safe) => {
  const m = { [name](html, options = undefined) { need(1, arguments, `'${name}' on 'Document'`); return parsedDocument(str(html), options, safe); } };
  Object.defineProperty(Document, name, { value: m[name], writable: true, enumerable: true, configurable: true });
};
parseMethod('parseHTML', true);
parseMethod('parseHTMLUnsafe', false);
