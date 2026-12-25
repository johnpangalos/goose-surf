// ------------------------------------------------------------ ES modules
// $.module(text) compiles one; see compile_module_source for what it returns.
const moduleMap = new Map(); // type and URL -> module
const importMap = { imports: [], scopes: [], integrity: new Map() };
// Mappings of an earlier map stand; the longest comes first.
const addMappings = (list, more) => { for (const m of more) if (!list.some(([k]) => k === m[0])) list.push(m); list.sort((a, b) => b[0].length - a[0].length); };
K.importMap = text => {
  const base = K.baseURL();
  const entries = o => Object.entries(o || {}).map(([k, v]) => [/^(\/|\.\.?\/)/.test(k) ? new URL(k, base).href : k, new URL(v, base).href]);
  try {
    const m = JSON.parse(text);
    addMappings(importMap.imports, entries(m.imports));
    for (const [k, v] of Object.entries(m.scopes || {})) {
      const prefix = new URL(k, base).href;
      let scope = importMap.scopes.find(s => s[0] === prefix);
      if (!scope) importMap.scopes.push(scope = [prefix, []]);
      addMappings(scope[1], entries(v));
    }
    for (const [k, v] of Object.entries(m.integrity || {})) {
      const url = /^(\/|\.\.?\/)/.test(k) || parseURL(k) ? new URL(k, base).href : null;
      if (url && !importMap.integrity.has(url)) importMap.integrity.set(url, str(v));
    }
    importMap.scopes.sort(([a], [b]) => (a < b ? 1 : -1));
  } catch (e) { report(e); }
};
const mapped = (list, key) => {
  for (const [k, v] of list) if (k === key) return v;
  for (const [k, v] of list) if (k.endsWith('/') && key.startsWith(k)) return new URL(key.slice(k.length), v).href;
  return null;
};
const resolveModule = (spec, base) => {
  let url = null;
  if (typeof spec === 'string') {
    const c0 = spec.charCodeAt(0);
    const rel = c0 === 47 || (c0 === 46 && (spec.charCodeAt(1) === 47 || (spec.charCodeAt(1) === 46 && spec.charCodeAt(2) === 47)));
    if (rel && typeof base === 'string') {
      const rec = parseWithBaseRaw(spec, base);
      if (rec) url = hrefOf(rec);
    } else if (!rel) {
      const rec = parseURL(spec);
      if (rec) url = hrefOf(rec);
    } else {
      try { url = new URL(spec, base).href; } catch {}
    }
  } else {
    try { url = new URL(spec, /^(\/|\.\.?\/)/.test(spec) ? base : undefined).href; } catch {}
  }
  if (importMap.scopes.length === 0 && importMap.imports.length === 0) {
    if (!url) throw new TypeError(`Failed to resolve module specifier "${spec}". Relative references must start with either "/", "./", or "../".`);
    return url;
  }
  const key = url ?? spec;
  for (const [prefix, list] of importMap.scopes) if (base === prefix || (prefix.endsWith('/') && base.startsWith(prefix))) { const hit = mapped(list, key); if (hit) return hit; }
  const hit = mapped(importMap.imports, key) ?? url;
  if (!hit) throw new TypeError(`Failed to resolve module specifier "${spec}". Relative references must start with either "/", "./", or "../".`);
  return hit;
};
K.resolveImport = resolveModule;
if (K._prejit) K._prejit.push(resolveModule, mapped);
// A late debugger attachment can inspect recent scripts without
// streaming page sources to the host during normal execution.
let watchingScripts = false, sourceUnits = 0, scriptSerial = 0;
const recentScripts = [];
const rememberScript = (text, url, line, isModule = false) => {
  if (text.length > 1048576) return;
  const entry = {text, url, line, isModule, serial: ++scriptSerial};
  recentScripts.push(entry);
  sourceUnits += text.length;
  while (sourceUnits > 1048576 || recentScripts.length > 128) sourceUnits -= recentScripts.shift().text.length;
  if (watchingScripts) $.post('script', JSON.stringify(entry));
  return entry.serial;
};
// What an import from a script needs to know of it: its base URL, which is
// also the referrer, and the credentials and referrer policy it was fetched
// with. A module's own record does for that. The engine keeps the number of
// each script, twice its place here, plus one if its errors are muted.
const scriptHosts = [null];
const hostNumbers = new Map(); // the same, of classic scripts, by its text
const scriptHost = (url, { credentials, policy }, muted = false) => {
  const key = `${credentials} ${policy || ''} ${url}`;
  let at = hostNumbers.get(key);
  if (at === undefined) hostNumbers.set(key, at = scriptHosts.push({ url, credentials, policy }) - 1);
  return 2 * at + (muted ? 1 : 0);
};
const PLAIN = { credentials: 'same-origin', policy: undefined };
const runningScript = () => scriptHosts[$.scriptHost() >> 1] || { url: K.baseURL(), ...PLAIN };
const newModule = (url, { credentials, policy } = PLAIN) => ({ url, credentials, policy, ready: false, threw: null, ns: Object.create(null, { [Symbol.toStringTag]: { value: 'Module' } }), reqs: [], deps: [], imports: [], exports: [], body: null, async: false, linked: false, ran: false, failure: null, waiting: undefined, loaded: undefined });
const isJsMime = e => /^(?:(?:text|application)\/(?:x-)?(?:java|ecma)script|text\/(?:javascript1\.[0-5]|jscript|livescript))$/.test(e);
const mimeEssence = headers => mimeOf({ list: lowerHeaders(headers || []) })?.essence || '';
const moduleMimeOk = (headers, type) => {
  if (type === 'text') return true;
  const e = mimeEssence(headers);
  if (!e) return false;
  if (type === '%source') return e === 'application/wasm';
  if (type === 'json') return e === 'application/json' || e === 'text/json' || e.endsWith('+json');
  if (type === 'css') return e === 'text/css';
  return isJsMime(e) || (type === undefined && e === 'application/wasm');
};
const wasmSources = new Map(); // url -> WebAssembly.Module
const wasmReserved = s => s.startsWith('wasm:') || s.startsWith('wasm-js:');
const compileWasmESM = (url, body) => {
  let mod = wasmSources.get(url);
  if (!mod) {
    mod = new G.WebAssembly.Module(unpack(body), {
      builtins: ['js-string'],
      importedStringConstants: 'wasm:js/string-constants',
    });
    wasmSources.set(url, mod);
  }
  return mod;
};
const fillModule = (m, text, type, essence = '') => {
  try {
    if (type === '%source') {
      const mod = compileWasmESM(m.url, text);
      m.sourcePhase = true;
      m.ns = mod;
      m.linked = true;
      m.ran = true;
      return;
    }
    if (type === undefined && essence === 'application/wasm') {
      const mod = compileWasmESM(m.url, text);
      const imps = G.WebAssembly.Module.imports(mod);
      const exps = G.WebAssembly.Module.exports(mod);
      for (const imp of imps) {
        if (wasmReserved(imp.module) || wasmReserved(imp.name)) {
          throw new G.WebAssembly.LinkError(`Reserved WebAssembly ESM import name: "${imp.module}" "${imp.name}"`);
        }
      }
      for (const exp of exps) {
        if (wasmReserved(exp.name)) {
          throw new G.WebAssembly.LinkError(`Reserved WebAssembly ESM export name: "${exp.name}"`);
        }
      }
      m.isWasm = true;
      m.wasmMod = mod;
      m.wasmImports = imps;
      m.wasmExports = exps;
      const depOrder = [];
      const depIdx = new Map();
      for (const imp of imps) {
        if (!depIdx.has(imp.module)) {
          depIdx.set(imp.module, depOrder.length);
          depOrder.push(imp.module);
        }
      }
      m.reqs = depOrder.map(spec => [spec, undefined]);
      m.imports = imps.map(imp => [depIdx.get(imp.module), imp.name]);
      m.exports = exps.map(exp => [exp.name, -1, null]);
      m.deps = depOrder.map(spec => fetchModule(resolveModule(spec, m.url), undefined, m));
      return;
    }
    if (type === 'json') { m.at = [m.url, 1, 1]; const v = JSON.parse(text); m.exports = [['default', -1, null]]; m.make = () => [() => {}, () => v]; return; }
    if (type === 'text') { m.exports = [['default', -1, null]]; m.make = () => [() => {}, () => text]; return; }
    if (type === 'css') { const v = new G.CSSStyleSheet({ baseURL: m.url }); v.replaceSync(text); m.exports = [['default', -1, null]]; m.make = () => [() => {}, () => v]; return; }
    [m.make, m.reqs, m.imports, m.exports, m.async] = $.module(text, m.url, m.line || 1, (s, u, l) => rememberScript(s, u, l, true), 2 * (scriptHosts.push(m) - 1));
    m.deps = m.reqs.map(([spec, t]) => fetchModule(resolveModule(spec, m.url), t, m));
  } catch (e) { m.failure = { e, at: m.at }; }
};
const MODULE_ACCEPT = { json: 'application/json,*/*;q=0.5', css: 'text/css,*/*;q=0.1', text: 'text/plain,*/*;q=0.5' };
const MODULE_DEST = { json: 'json', css: 'style', text: 'text' };
// The last policy a response names that there is.
const policyOf = headers => {
  let policy;
  for (const [k, v] of headers || []) if (lc(k) === 'referrer-policy') for (const p of v.split(',')) if (referrerPolicy(p.trim())) policy = lc(p.trim());
  return policy;
};
// `by` is the module or script that asks for it, or for one that a script
// element names, the options of that. Only those have an integrity of their own.
const fetchModule = (url, type, by = PLAIN, integrity = importMap.integrity.get(url)) => {
  type = type ?? undefined;
  if (type !== undefined && type !== '%source' && type !== 'json' && type !== 'text' && (type !== 'css' || !G.CSSStyleSheet)) throw new TypeError(`'${type}' is not a valid module type.`);
  const key = (type || '') + ' ' + url;
  let m = moduleMap.get(key);
  if (m) return m;
  const failure = () => ({ e: new TypeError(`Failed to fetch dynamically imported module: ${url}`), fetch: true });
  if (!allowed(null, 'script', url)) { m = newModule(url); m.failure = failure(); return m; }
  moduleMap.set(key, m = newModule(url, by));
  const headers = MODULE_ACCEPT[type] ? [['accept', MODULE_ACCEPT[type]]] : [];
  m.loaded = new Promise(done => loadURL({ kind: 'module', url, method: 'GET', headers, body: null, mode: 'cors', credentials: by.credentials, policy: by.policy, referrer: by.url && /^https?:/.test(by.url) ? by.url : undefined, integrity: integrity || '', dest: MODULE_DEST[type] || 'script' }, r => {
    const essence = mimeEssence(r.headers);
    if (r.error || r.status >= 400 || !moduleMimeOk(r.headers, type)) { m.failure = failure(); moduleMap.delete(key); }
    else {
      if (r.redirected && r.url) m.url = r.url;
      m.policy = policyOf(r.headers) || m.policy;
      fillModule(m, r.body || '', type, essence);
    }
    done();
  }));
  return m;
};
const inlineModule = (text, line, options) => { const m = newModule(K.baseURL(), options); m.line = line; fillModule(m, text); return m; };
// Waits for a module and everything it imports, then links them. What went
// wrong is thrown as {e}, with `fetch` if some of it could not be had. That
// comes before any mistake in the source, and that before a missing export.
const loadGraph = async m => {
  if (m.ready) return;
  const all = new Set();
  const walk = async x => {
    if (x.ready || all.has(x)) return;
    all.add(x);
    if (x.loaded) await x.loaded;
    if (x.failure?.fetch) throw x.failure;
    await Promise.all(x.deps.map(walk));
  };
  await walk(m);
  const order = [], seen = new Set(); // each after what it imports
  const visit = x => {
    if (x.ready || seen.has(x)) return;
    seen.add(x);
    if (x.failure) throw x.failure;
    x.deps.forEach(visit);
    order.push(x);
  };
  visit(m);
  const fresh = order.filter(x => !x.linked);
  for (const x of fresh) {
    x.linked = true;
    if (x.isWasm) {
      x.names = new Map();
      x.body = () => {
        const importObj = Object.create(null);
        for (let i = 0; i < x.reqs.length; i++) {
          const spec = x.reqs[i][0], dep = x.deps[i];
          importObj[spec] = dep.isWasm ? dep.wasmInst.exports : dep.ns;
        }
        x.wasmInst = new G.WebAssembly.Instance(x.wasmMod, importObj);
        K.wasmNSInst?.set(x.ns, x.wasmInst);
      };
      for (const exp of x.wasmExports) {
        const name = exp.name, kind = exp.kind;
        x.names.set(name, () => {
          if (!x.wasmInst) throw new ReferenceError(`Cannot access '${name}' before initialization`);
          const val = x.wasmInst.exports[name];
          if (kind === 'global') {
            if (K.wasmGlobalIsV128?.(val)) throw new ReferenceError(`Cannot access v128 global export '${name}'`);
            return val.value;
          }
          return val;
        });
      }
      continue;
    }
    const at = x.url, make = x.make, meta = Object.create(null);
    meta.url = at;
    meta.resolve = { resolve(s) { return resolveModule(str(s), at); } }.resolve;
    const [body, ...getters] = make(meta, importer(() => x), sourceImporter(() => x), ...x.deps.map(d => d.ns));
    x.body = body;
    let g = 0;
    x.names = new Map(); // what each export reads
    for (const [name, dep, imported] of x.exports) if (name !== null) x.names.set(name, dep < 0 ? getters[g++] : imported === null ? () => x.deps[dep].ns : () => x.deps[dep].ns[imported]);
  }
  for (const x of fresh) {
    // Flatten direct re-export chains to the originating leaf getter so the JIT can inline live env loads.
    for (const [name, dep, imported] of x.exports) {
      if (name === null || dep < 0 || imported === null) continue;
      const orig = exportOrigin(x.deps[dep], imported);
      if (!orig && !x.deps[dep].sourcePhase) x.names.delete(name); // see below
      if (orig && orig[1] !== null && orig[0].names) {
        const leaf = orig[0].names.get(orig[1]);
        if (leaf) x.names.set(name, leaf);
      }
    }
    const star = new Map();
    const AMBIGUOUS = {};
    for (const [name, dep, origMod, origName] of starNames(x, new Set())) {
      if (x.names.has(name)) continue;
      const prev = star.get(name);
      if (!prev) star.set(name, { dep, origMod, origName });
      else if (prev !== AMBIGUOUS && (prev.origMod !== origMod || prev.origName !== origName)) star.set(name, AMBIGUOUS);
    }
    for (const [name, entry] of star) if (entry !== AMBIGUOUS) {
      const leaf = entry.origName !== null && entry.origMod?.names?.get(entry.origName);
      x.names.set(name, leaf || (() => entry.dep.ns[name]));
    }
    for (const [name, get] of [...x.names].sort((a, b) => (a[0] < b[0] ? -1 : 1))) Object.defineProperty(x.ns, name, { get, enumerable: true });
  }
  for (const x of fresh) Object.preventExtensions(x.ns);
  for (const x of order) for (const [dep, name] of [...x.exports.filter(e => e[1] >= 0 && e[0] !== null).map(e => [e[1], e[2]]), ...x.imports]) {
    if (name === null || name in x.deps[dep].ns) continue;
    const from = `The requested module '${x.reqs[dep][0]}' `;
    throw { e: new SyntaxError(from + (resolveExport(x.deps[dep], name) === CLASH ? `contains conflicting star exports for name '${name}'` : `does not provide an export named '${name}'`)) };
  }
  for (const x of order) x.ready = true;
};
// Where a name that a module exports is from: [module, name], with null for
// all of that module. null if there is none, and CLASH if two `export *`
// disagree. A named re-export may itself refer to a star export, so this
// remembers both the module and the name: an alias can come back to a module.
const CLASH = {};
const resolveExport = (m, name, seen = new Map()) => {
  let names = seen.get(m);
  if (!names) seen.set(m, names = new Set());
  if (names.has(name)) return null;
  names.add(name);
  for (const [n, dep, imported] of m.exports) {
    if (n !== name) continue;
    if (dep < 0) return [m, name];
    if (imported === null) return [m.deps[dep], null];
    return resolveExport(m.deps[dep], imported, seen);
  }
  let found = null;
  if (name !== 'default') for (const [n, dep] of m.exports) {
    if (n !== null) continue;
    const origin = resolveExport(m.deps[dep], name, seen);
    if (origin === CLASH) return CLASH;
    if (origin && found && (origin[0] !== found[0] || origin[1] !== found[1])) return CLASH;
    found ||= origin;
  }
  return found;
};
const exportOrigin = (m, name) => { const r = resolveExport(m, name); return r === CLASH ? null : r; };
// [name, directDep, origMod, origName] of everything `export *` brings in.
const starNames = (m, seen) => {
  const out = [];
  seen.add(m);
  for (const [name, dep] of m.exports) if (name === null && !seen.has(m.deps[dep])) {
    const d = m.deps[dep];
    for (const [n] of d.exports) if (n !== null && n !== 'default') {
      const [om, on] = exportOrigin(d, n) || [d, n];
      out.push([n, d, om, on]);
    }
    const explicit = new Set(d.exports.map(e => e[0]));
    for (const [n, , om, on] of starNames(d, seen)) if (!explicit.has(n)) out.push([n, d, om, on]);
  }
  seen.delete(m);
  return out;
};
// Runs a linked module after those it imports. Returns a promise when any of
// them awaits at its top level.
const evalModule = m => {
  if (m.ran) { if (m.threw) throw m.threw.e; return m.waiting; }
  m.ran = true;
  const failed = e => { m.threw = { e }; m.waiting = undefined; throw e; };
  try {
    const waits = [];
    for (const d of m.deps) {
      const w = evalModule(d);
      if (w) waits.push(w);
    }
    if (waits.length) m.waiting = Promise.all(waits).then(() => writeless(m.body));
    else { const r = writeless(m.body); if (m.async) m.waiting = r; }
    if (m.waiting) m.waiting = m.waiting.then(() => { m.waiting = undefined; }, failed);
    return m.waiting;
  } catch (e) { failed(e); }
};
const runModule = m => { try { return evalModule(m); } catch (e) { return Promise.reject(e); } };
// import() for the code of a script.
const writeless = f => { const q = K.quiet; K.quiet = true; try { return f(); } finally { K.quiet = q; } };
// Cached evaluation failures wrap the original thrown value, even 0 or null.
// A failed request is a different error for each import().
const rethrowModuleFailure = f => { throw f?.fetch ? new TypeError(f.e.message) : f && Object.hasOwn(f, 'e') ? f.e : f; };
const importer = script => async (spec, o) => {
  const by = script();
  spec = str(spec);
  const objectLike = v => v !== null && (typeof v === 'object' || typeof v === 'function');
  if (o !== undefined && !objectLike(o)) throw new TypeError('The second argument of import() must be an object');
  const w = o?.with;
  let type;
  if (w !== undefined) {
    if (!objectLike(w)) throw new TypeError("The 'options' argument's 'with' property must be an object");
    // Snapshot enumerable own attributes once. Reading w.type again would
    // invoke an accessor twice or include a non-enumerable/inherited value.
    let invalid, nonString = false;
    for (const key of Object.keys(w)) {
      const value = w[key];
      // A later getter can throw before attribute values are validated.
      if (typeof value !== 'string') nonString = true;
      if (key === 'type') type = value;
      else invalid ??= key;
    }
    if (nonString) throw new TypeError('Import attribute value must be a string');
    if (invalid !== undefined) throw new TypeError(`Invalid attribute key "${invalid}".`);
  }
  // Coercion and attribute access precede the host check. Never start a load.
  if (K.inServiceWorker) throw new TypeError('Dynamic import is disallowed in service workers');
  const m = fetchModule(resolveModule(spec, by.url), type, by);
  await loadGraph(m).catch(rethrowModuleFailure);
  await runModule(m);
  return m.ns;
};
const sourceImporter = script => async spec => {
  const by = script();
  if (K.inServiceWorker) throw new TypeError('Dynamic import is disallowed in service workers');
  spec = str(spec);
  const m = fetchModule(resolveModule(spec, by.url), '%source', by);
  await loadGraph(m).catch(rethrowModuleFailure);
  return m.ns;
};
Object.defineProperty(K, '%import', { value: importer(runningScript) });
Object.defineProperty(K, '%import_source', { value: sourceImporter(runningScript) });
K.fetchModule = fetchModule;
