// Browser contexts keep committed IndexedDB data per origin. Standalone
// documents without a host use the same local transaction implementation.
const IDB = new WeakMap();
const idbOwn = (o, C) => { const s = IDB.get(o); if (!s || !(o instanceof C)) throw new TypeError('Illegal invocation'); return s; };
const idbMake = (C, state, base) => { const o = base || Object.create(C.prototype); IDB.set(o, state); return o; };
const idbTarget = C => Object.setPrototypeOf(new EventTarget(), C.prototype);
const idbErr = (name, msg) => new DOMException(msg, name);
const idbDatabases = new Map();   // name -> { name, version, stores: Map, conns: Set }

// -- keys
const idbKeyType = k => (typeof k === 'number' ? 1 : k instanceof Date ? 2 : typeof k === 'string' ? 3 : k instanceof ArrayBuffer ? 4 : Array.isArray(k) ? 5 : 0);
// The key a value is, or undefined when it is none.
const idbToKey = (v, seen) => {
  if (typeof v === 'number') return Number.isNaN(v) ? undefined : v;
  if (typeof v === 'string') return v;
  if (v instanceof Date) { const t = v.getTime(); return Number.isNaN(t) ? undefined : new Date(t); }
  if (v instanceof ArrayBuffer) return v.slice(0);
  if (ArrayBuffer.isView(v)) return new Uint8Array(v.buffer, v.byteOffset, v.byteLength).slice().buffer;
  if (Array.isArray(v)) {
    seen = seen || new Set();
    if (seen.has(v)) return undefined;
    seen.add(v);
    const out = [];
    for (let i = 0; i < v.length; i++) {
      if (!Object.prototype.hasOwnProperty.call(v, i)) return undefined;
      const k = idbToKey(v[i], seen);
      if (k === undefined) return undefined;
      out.push(k);
    }
    seen.delete(v);
    return out;
  }
  return undefined;
};
const idbKey = (v, what) => { const k = idbToKey(v); if (k === undefined) throw idbErr('DataError', `Failed to execute '${what}': The parameter is not a valid key.`); return k; };
const idbCmp = (a, b) => {
  const ta = idbKeyType(a), tb = idbKeyType(b);
  if (ta !== tb) return ta < tb ? -1 : 1;
  if (ta === 1) return a < b ? -1 : a > b ? 1 : 0;
  if (ta === 2) { const x = a.getTime(), y = b.getTime(); return x < y ? -1 : x > y ? 1 : 0; }
  if (ta === 3) return a < b ? -1 : a > b ? 1 : 0;
  if (ta === 4) {
    const x = new Uint8Array(a), y = new Uint8Array(b);
    for (let i = 0; i < Math.min(x.length, y.length); i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
    return x.length === y.length ? 0 : x.length < y.length ? -1 : 1;
  }
  for (let i = 0; i < Math.min(a.length, b.length); i++) { const c = idbCmp(a[i], b[i]); if (c) return c; }
  return a.length === b.length ? 0 : a.length < b.length ? -1 : 1;
};
// A copy of a key for the page to have.
const idbOut = k => (k instanceof Date ? new Date(k.getTime()) : k instanceof ArrayBuffer ? k.slice(0) : Array.isArray(k) ? k.map(idbOut) : k);

// -- key paths
const IDB_IDENT = /^[$A-Z_a-zª-￿][$\wª-￿]*$/;
const idbValidPath = p => (typeof p === 'string' ? p === '' || p.split('.').every(s => IDB_IDENT.test(s)) : Array.isArray(p) ? p.length > 0 && p.every(x => typeof x === 'string' && idbValidPath(x)) : false);
const idbPathOf = p => (p === null || p === undefined ? null : Array.isArray(p) ? p.map(str) : typeof p === 'object' && typeof p[Symbol.iterator] === 'function' ? [...p].map(str) : str(p));
const idbStep = (v, name) => {
  if (typeof v === 'string' && name === 'length') return { ok: true, v: v.length };
  if (Array.isArray(v) && name === 'length') return { ok: true, v: v.length };
  if (isWebBlob(v) && (name === 'size' || name === 'type')) return { ok: true, v: v[name] };
  if (isWebFile(v) && (name === 'name' || name === 'lastModified')) return { ok: true, v: v[name] };
  if (v === null || typeof v !== 'object' || !Object.prototype.hasOwnProperty.call(v, name)) return { ok: false };
  return { ok: true, v: v[name] };
};
// The value at a key path (undefined when it has none).
const idbAtPath = (v, path) => {
  if (Array.isArray(path)) { const out = []; for (const p of path) { const x = idbAtPath(v, p); if (x === undefined) return undefined; out.push(x); } return out; }
  if (path === '') return v;
  let cur = v;
  for (const name of path.split('.')) { const s = idbStep(cur, name); if (!s.ok) return undefined; cur = s.v; }
  return cur;
};
const idbKeyAtPath = (v, path) => { const x = idbAtPath(v, path); return x === undefined ? undefined : idbToKey(x); };
// Can a key generated for a store be put at its key path in v?
const idbCanInject = (v, path) => {
  const parts = path.split('.');
  let cur = v;
  for (let i = 0; i < parts.length - 1; i++) {
    if (cur === null || typeof cur !== 'object') return false;
    if (!Object.prototype.hasOwnProperty.call(cur, parts[i])) return true;
    cur = cur[parts[i]];
  }
  return cur !== null && typeof cur === 'object';
};
const idbInject = (v, path, key) => {
  const parts = path.split('.');
  let cur = v;
  for (let i = 0; i < parts.length - 1; i++) { if (!Object.prototype.hasOwnProperty.call(cur, parts[i])) cur[parts[i]] = {}; cur = cur[parts[i]]; }
  cur[parts[parts.length - 1]] = idbOut(key);
};

// -- sorted lists of { key, pk?, value? }
const idbFind = (list, key, pk) => {
  let lo = 0, hi = list.length;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    let c = idbCmp(list[m].key, key);
    if (c === 0 && pk !== undefined) c = idbCmp(list[m].pk, pk);
    if (c < 0) lo = m + 1; else hi = m;
  }
  return lo;
};
const idbClone = v => serialize(v, [], "'put' on 'IDBObjectStore'", true);
const idbValue = rec => deserialize(rec).value;

// Wire each key and value separately. Transfers and JSON substitution of
// the application objects would lose binary keys, dates and cycles.
const idbRecordKey = rec => rec.wireKey ??= wire(idbClone(rec.key));
const idbUpdate = t => {
  const schema = t.mode === 'versionchange';
  if (!schema && !t.undo.size) return null;
  const stores = [];
  for (const store of t.db.stores.values()) {
    const saved = t.undo.get(store);
    if (!schema && !saved) continue;
    const {name, keyPath, autoIncrement, next} = store;
    const indexes = [...store.indexes.values()].map(({name,keyPath,multiEntry,unique}) =>
      ({name,keyPath,multiEntry,unique}));
    const metadata = {name,keyPath,autoIncrement,next,indexes};
    const old = new Set(schema ? [] : saved.records);
    const put = [], remove = [];
    for (const rec of store.records) {
      if (!old.delete(rec)) put.push([idbRecordKey(rec),wire(rec.value)]);
    }
    for (const rec of old) remove.push(idbRecordKey(rec));
    stores.push({key:name,metadata,put,remove});
  }
  return {version:t.db.version,schema,stores};
};

// Object stores and indexes may already have handles when the transaction
// gets its turn. Refresh them in place before performing any requests.
const idbRestore = (db, snapshot) => {
  if (snapshot.stores) {
    const stores = new Map();
    for (const [meta, records] of snapshot.stores) {
      const {name,keyPath,autoIncrement,next} = meta;
      const store = db.stores.get(name) || idbStore(name,keyPath,autoIncrement);
      Object.assign(store,{name,keyPath,autoIncrement,next});
      store.records = records.map(([wireKey,v]) =>
        ({key:idbValue(unwire(wireKey)),wireKey,value:unwire(v)}));
      store.records.sort((a,b) => idbCmp(a.key,b.key));
      const indexes = new Map();
      for (const info of meta.indexes) {
        const ix = Object.assign(store.indexes.get(info.name) || {},info);
        idbBuildIndex(store,ix);
        indexes.set(ix.name,ix);
      }
      store.indexes = indexes;
      stores.set(name,store);
    }
    db.stores = stores;
  }
  db.version = snapshot.version;
  db.revision = snapshot.revision;
};
const idbBegin = (name,db) => K.hostAsk('indexedDB',{op:'begin',name,revision:db?.revision});
const idbEndHost = (name,token,update) => K.hostAsk('indexedDB',{op:'end',name,token,update});
const idbStartRequest = (req,name,go) => {
  if (!K.hostIDB) { setTimeout(go,0); return; }
  idbBegin(name,idbDatabases.get(name)).then(r => {
    if (r.error) {
      const s = IDB.get(req);
      s.state = 'done'; s.error = idbErr(r.error,'Could not open database.');
      req.dispatchEvent(new Event('error',{bubbles:true,cancelable:true}));
      return;
    }
    let db = idbDatabases.get(name);
    if (!r.version) idbDatabases.delete(name);
    else {
      if (!db) db = {name,stores:new Map(),conns:new Set()};
      idbRestore(db,r);
      idbDatabases.set(name,db);
    }
    setTimeout(() => go(r.token),0);
  });
};
const idbStartTransaction = (tx,t) => {
  idbBegin(t.db.name,t.db).then(r => {
    if (t.state === 'finished') {
      if (r.token) idbEndHost(t.db.name,r.token);
      return;
    }
    t.token = r.token;
    if (r.error || r.version !== t.db.version) {
      idbAbort(tx,idbErr(r.error || 'AbortError','The database version has changed.'));
      return;
    }
    idbRestore(t.db,r);
    idbSoon(tx);
  });
};

// -- key ranges
class IDBKeyRange {
  constructor() { illegal(); }
  get lower() { return idbOut(idbOwn(this, IDBKeyRange).lower); }
  get upper() { return idbOut(idbOwn(this, IDBKeyRange).upper); }
  get lowerOpen() { return idbOwn(this, IDBKeyRange).lowerOpen; }
  get upperOpen() { return idbOwn(this, IDBKeyRange).upperOpen; }
  includes(key) { const r = idbOwn(this, IDBKeyRange); need(1, arguments, "'includes' on 'IDBKeyRange'"); return idbInRange(r, idbKey(key, "includes' on 'IDBKeyRange")); }
  static only(v) { need(1, arguments, "'only' on 'IDBKeyRange'"); const k = idbKey(v, "only' on 'IDBKeyRange"); return idbRange(k, k, false, false); }
  static lowerBound(v, open = false) { need(1, arguments, "'lowerBound' on 'IDBKeyRange'"); return idbRange(idbKey(v, "lowerBound' on 'IDBKeyRange"), undefined, !!open, true); }
  static upperBound(v, open = false) { need(1, arguments, "'upperBound' on 'IDBKeyRange'"); return idbRange(undefined, idbKey(v, "upperBound' on 'IDBKeyRange"), true, !!open); }
  static bound(l, u, lo = false, uo = false) {
    need(2, arguments, "'bound' on 'IDBKeyRange'");
    const a = idbKey(l, "bound' on 'IDBKeyRange"), b = idbKey(u, "bound' on 'IDBKeyRange");
    const c = idbCmp(a, b);
    if (c > 0 || (c === 0 && (lo || uo))) throw idbErr('DataError', "Failed to execute 'bound' on 'IDBKeyRange': The lower key is greater than the upper key.");
    return idbRange(a, b, !!lo, !!uo);
  }
}
for (const k of ['only', 'lowerBound', 'upperBound', 'bound']) Object.defineProperty(IDBKeyRange, k, { enumerable: true });
tag(IDBKeyRange, 'IDBKeyRange');
const idbRange = (lower, upper, lowerOpen, upperOpen) => idbMake(IDBKeyRange, { lower, upper, lowerOpen: lower === undefined ? true : lowerOpen, upperOpen: upper === undefined ? true : upperOpen });
const idbInRange = (r, k) => {
  if (!r) return true;
  if (r.lower !== undefined) { const c = idbCmp(k, r.lower); if (c < 0 || (c === 0 && r.lowerOpen)) return false; }
  if (r.upper !== undefined) { const c = idbCmp(k, r.upper); if (c > 0 || (c === 0 && r.upperOpen)) return false; }
  return true;
};
// A range from what a method was given: a range, a key, or nothing.
const idbQuery = (q, what, needed) => {
  if (q instanceof IDBKeyRange) return IDB.get(q);
  if (q === undefined || q === null) { if (needed) throw idbErr('DataError', `Failed to execute '${what}': No key or key range specified.`); return null; }
  const k = idbKey(q, what);
  return { lower: k, upper: k, lowerOpen: false, upperOpen: false };
};
const idbFirstIn = (list, r) => (r && r.lower !== undefined ? idbFind(list, r.lower) : 0);

// -- requests
class IDBRequest extends EventTarget {
  constructor() { illegal(); }
  get result() { const s = idbOwn(this, IDBRequest); if (s.state !== 'done') throw idbErr('InvalidStateError', "Failed to read the 'result' property from 'IDBRequest': The request has not finished."); return s.result; }
  get error() { const s = idbOwn(this, IDBRequest); if (s.state !== 'done') throw idbErr('InvalidStateError', "Failed to read the 'error' property from 'IDBRequest': The request has not finished."); return s.error; }
  get source() { return idbOwn(this, IDBRequest).source; }
  get transaction() { return idbOwn(this, IDBRequest).tx; }
  get readyState() { return idbOwn(this, IDBRequest).state; }
}
tag(IDBRequest, 'IDBRequest');
onHandlers(IDBRequest.prototype, ['success', 'error']);
class IDBOpenDBRequest extends IDBRequest { constructor() { illegal(); } }
tag(IDBOpenDBRequest, 'IDBOpenDBRequest');
onHandlers(IDBOpenDBRequest.prototype, ['blocked', 'upgradeneeded']);
class IDBVersionChangeEvent extends Event {
  constructor(type, init = {}) {
    if (arguments.length < 1) throw new TypeError("Failed to construct 'IDBVersionChangeEvent': 1 argument required, but only 0 present.");
    super(type, init);
    IDB.set(this, { oldVersion: init && init.oldVersion !== undefined ? Number(init.oldVersion) : 0, newVersion: init && init.newVersion != null ? Number(init.newVersion) : null });
  }
  get oldVersion() { return idbOwn(this, IDBVersionChangeEvent).oldVersion; }
  get newVersion() { return idbOwn(this, IDBVersionChangeEvent).newVersion; }
}
tag(IDBVersionChangeEvent, 'IDBVersionChangeEvent');
const idbRequest = (source, tx, C = IDBRequest) => { const r = idbMake(C, { state: 'pending', result: undefined, error: null, source, tx }, idbTarget(C)); if (tx) r[K.PARENT] = tx; return r; };

// -- transactions: requests run one after another, a task apart
class IDBTransaction extends EventTarget {
  constructor() { illegal(); }
  get objectStoreNames() { const t = idbOwn(this, IDBTransaction); return idbNames(t.mode === 'versionchange' ? [...t.db.stores.keys()] : t.scope); }
  get mode() { return idbOwn(this, IDBTransaction).mode; }
  get durability() { return idbOwn(this, IDBTransaction).durability; }
  get db() { return idbOwn(this, IDBTransaction).conn; }
  get error() { return idbOwn(this, IDBTransaction).error; }
  objectStore(name) {
    const t = idbOwn(this, IDBTransaction);
    if (t.state === 'finished') throw idbErr('InvalidStateError', "Failed to execute 'objectStore' on 'IDBTransaction': The transaction has finished.");
    name = str(name);
    if (!t.db.stores.has(name) || (t.mode !== 'versionchange' && !t.scope.includes(name))) throw idbErr('NotFoundError', "Failed to execute 'objectStore' on 'IDBTransaction': The specified object store was not found.");
    if (!t.handles.has(name)) t.handles.set(name, idbMake(IDBObjectStore, { tx: this, store: t.db.stores.get(name), indexes: new Map() }));
    return t.handles.get(name);
  }
  abort() {
    const t = idbOwn(this, IDBTransaction);
    if (t.state === 'finished' || t.state === 'committing') throw idbErr('InvalidStateError', "Failed to execute 'abort' on 'IDBTransaction': The transaction has finished.");
    idbAbort(this, null);
  }
  commit() {
    const t = idbOwn(this, IDBTransaction);
    if (t.state !== 'active') throw idbErr('InvalidStateError', "Failed to execute 'commit' on 'IDBTransaction': The transaction is not active.");
    t.commitAsked = true;
  }
}
tag(IDBTransaction, 'IDBTransaction');
onHandlers(IDBTransaction.prototype, ['abort', 'complete', 'error']);
const idbNames = list => { const l = [...new Set(list)].sort(); const o = Object.create(DOMStringList.prototype); o._l = l; return o; };
class DOMStringList {
  constructor() { illegal(); }
  get length() { return this._l.length; }
  item(i) { return this._l[i >>> 0] ?? null; }
  contains(s) { return this._l.includes(str(s)); }
  [Symbol.iterator]() { return this._l[Symbol.iterator](); }
}
tag(DOMStringList, 'DOMStringList');

const idbTx = (conn, scope, mode, durability) => {
  const c = IDB.get(conn);
  const tx = idbTarget(IDBTransaction);
  const t = { conn, db: c.db, scope, mode, durability: durability || 'default', state: 'active', queue: [], handles: new Map(), error: null, undo: new Map(), commitAsked: false, running: false };
  IDB.set(tx, t);
  tx[K.PARENT] = conn;
  c.txs.add(tx);
  if (K.hostIDB && mode !== 'versionchange') idbStartTransaction(tx,t);
  else idbSoon(tx);
  return tx;
};
const idbSoon = tx => { const t = IDB.get(tx); if (t.running) return; t.running = true; setTimeout(() => { t.running = false; idbStep_(tx); }, 0); };
const idbActive = (tx, what) => {
  const t = IDB.get(tx);
  if (t.state !== 'active') throw idbErr('TransactionInactiveError', `Failed to execute '${what}': The transaction is not active.`);
  return t;
};
// Queue a request whose work is `op` (returning its result, or throwing).
const idbQueue = (tx, source, op, C) => {
  const t = IDB.get(tx);
  const r = idbRequest(source, tx, C);
  t.queue.push({ r, op });
  return r;
};
const idbStep_ = tx => {
  const t = IDB.get(tx);
  if (t.state === 'finished') return;
  if (t.state === 'active') t.state = 'inactive';
  if (t.queue.length) {
    const { r, op } = t.queue.shift();
    const s = IDB.get(r);
    let ok = true, value;
    try { value = op(); } catch (e) { ok = false; value = e; }
    s.state = 'done';
    if (ok) {
      s.result = value;
      t.state = 'active';
      const ev = new Event('success');
      try { r.dispatchEvent(ev); } finally { if (t.state === 'active') t.state = 'inactive'; }
    } else {
      s.result = undefined;
      s.error = value;
      t.state = 'active';
      const ev = new Event('error', { bubbles: true, cancelable: true });
      try { r.dispatchEvent(ev); } finally { if (t.state === 'active') t.state = 'inactive'; }
      if (!ev.defaultPrevented && t.state !== 'finished') { idbAbort(tx, value); return; }
    }
    if (t.state === 'finished') return;
    idbSoon(tx);
    return;
  }
  // nothing left to do: done
  t.state = 'committing';
  if (t.token) {
    let update;
    try { update = idbUpdate(t); }
    catch (e) { idbAbort(tx,e); return; }
    const token = t.token;
    t.token = null;
    idbEndHost(t.db.name,token,update).then(r => {
      if (r.error) { idbAbort(tx,idbErr(r.error,'Database commit failed.')); return; }
      t.db.revision = r.revision;
      idbComplete(tx,t);
    });
  } else idbComplete(tx,t);
};
const idbComplete = (tx,t) => {
  t.undo.clear();
  if (t.mode === 'versionchange') IDB.get(t.conn).upgrading = null;
  idbEnd(tx);
  tx.dispatchEvent(new Event('complete'));
  if (t.after) t.after(true);
};
const idbEnd = tx => {
  const t = IDB.get(tx);
  t.state = 'finished';
  IDB.get(t.conn).txs.delete(tx);
  // requests left fail
  for (const { r } of t.queue) { const s = IDB.get(r); s.state = 'done'; s.error = idbErr('AbortError', 'The transaction was aborted, so the request cannot be fulfilled.'); }
  idbRunWaiting(t.db);
};
const idbAbort = (tx, error) => {
  const t = IDB.get(tx);
  if (t.state === 'finished') return;
  if (t.token) { idbEndHost(t.db.name,t.token); t.token = null; }
  // put back what it changed
  for (const [store, saved] of t.undo) { store.records = saved.records; store.next = saved.next; store.indexes = saved.ixmap; for (const [ix, entries] of saved.indexes) ix.entries = entries; }
  t.undo.clear();
  if (t.mode === 'versionchange') {
    const db = t.db, c = IDB.get(t.conn);
    db.stores = t.oldStores; db.version = t.oldVersion; c.version = t.oldVersion;
    for (const [s, name] of t.renamed || []) s.name = name;
    for (const [ix, name] of t.renamedIx || []) ix.name = name;
    if (t.oldVersion === 0 && !t.existed) idbDatabases.delete(db.name);
  }
  t.error = error;
  const left = t.queue.splice(0);
  t.state = 'finished';
  for (const { r } of left) {
    const s = IDB.get(r);
    s.state = 'done'; s.result = undefined; s.error = idbErr('AbortError', 'The transaction was aborted, so the request cannot be fulfilled.');
    r.dispatchEvent(new Event('error', { bubbles: true, cancelable: true }));
  }
  IDB.get(t.conn).txs.delete(tx);
  setTimeout(() => {
    tx.dispatchEvent(new Event('abort', { bubbles: true }));
    if (t.mode === 'versionchange') IDB.get(t.conn).upgrading = null;
    if (t.after) t.after(false);
    idbRunWaiting(t.db);
  }, 0);
};
// Note what a store holds before a transaction first changes it.
const idbWriting = (tx, store, what) => {
  const t = idbActive(tx, what);
  if (t.mode === 'readonly') throw idbErr('ReadOnlyError', `Failed to execute '${what}': The transaction is read-only.`);
  return t;
};
const idbSave = (tx, store) => {
  const t = IDB.get(tx);
  if (t.undo.has(store)) return;
  t.undo.set(store, { records: store.records.slice(), next: store.next, ixmap: new Map(store.indexes), indexes: new Map([...store.indexes.values()].map(ix => [ix, ix.entries.slice()])) });
};

// -- stores and indexes
const idbStore = (name, keyPath, autoIncrement) => ({ name, keyPath, autoIncrement, records: [], next: 1, indexes: new Map() });
const idbIndexKeys = (ix, value) => {
  const v = idbAtPath(value, ix.keyPath);
  if (v === undefined) return [];
  if (ix.multiEntry && Array.isArray(v)) {
    const out = [];
    for (const x of v) { const k = idbToKey(x); if (k !== undefined && !out.some(o => idbCmp(o, k) === 0)) out.push(k); }
    return out;
  }
  const k = idbToKey(v);
  return k === undefined ? [] : [k];
};
const idbUnindex = (store, pk) => { for (const ix of store.indexes.values()) ix.entries = ix.entries.filter(e => idbCmp(e.pk, pk) !== 0); };
const idbDeleteRange = (store, r) => {
  const keep = [];
  for (const rec of store.records) { if (idbInRange(r, rec.key)) idbUnindex(store, rec.key); else keep.push(rec); }
  store.records = keep;
};
// Store a value (add: not over another).
const idbPut = (store, value, key, add) => {
  const clone = idbValue(idbClone(value));
  if (key === undefined && store.keyPath !== null) key = idbKeyAtPath(clone, store.keyPath);
  if (key === undefined) {
    if (store.next > 9007199254740992) throw idbErr('ConstraintError', 'The key generator has reached its maximum value.');
    key = store.next++;
    if (store.keyPath !== null) idbInject(clone, store.keyPath, key);
  } else if (store.autoIncrement && typeof key === 'number' && key >= store.next) store.next = Math.floor(key) + 1;
  const at = idbFind(store.records, key);
  const there = at < store.records.length && idbCmp(store.records[at].key, key) === 0;
  if (there && add) throw idbErr('ConstraintError', 'Key already exists in the object store.');
  // what the indexes would say
  const keys = new Map();
  for (const ix of store.indexes.values()) {
    const ks = idbIndexKeys(ix, clone);
    if (ix.unique) for (const k of ks) { const i = idbFind(ix.entries, k); if (i < ix.entries.length && idbCmp(ix.entries[i].key, k) === 0 && idbCmp(ix.entries[i].pk, key) !== 0) throw idbErr('ConstraintError', 'Unable to add key to index \'' + ix.name + '\': at least one key does not satisfy the uniqueness requirements.'); }
    keys.set(ix, ks);
  }
  if (there) idbUnindex(store, key);
  const rec = { key, value: idbClone(clone) };
  if (there) store.records[at] = rec; else store.records.splice(at, 0, rec);
  for (const [ix, ks] of keys) for (const k of ks) ix.entries.splice(idbFind(ix.entries, k, key), 0, { key: k, pk: key });
  return idbOut(key);
};
const idbBuildIndex = (store, ix) => {
  ix.entries = [];
  for (const rec of store.records) {
    const ks = idbIndexKeys(ix, idbValue(rec.value));
    for (const k of ks) {
      const i = idbFind(ix.entries, k);
      if (ix.unique && i < ix.entries.length && idbCmp(ix.entries[i].key, k) === 0) return false;
      ix.entries.splice(idbFind(ix.entries, k, rec.key), 0, { key: k, pk: rec.key });
    }
  }
  return true;
};

class IDBRecord {
  constructor() { illegal(); }
  get key() { return idbOut(idbOwn(this, IDBRecord).key); }
  get primaryKey() { return idbOut(idbOwn(this, IDBRecord).primaryKey); }
  get value() { return idbOwn(this, IDBRecord).value; }
}
tag(IDBRecord, 'IDBRecord');

class IDBObjectStore {
  constructor() { illegal(); }
  get name() { return idbOwn(this, IDBObjectStore).store.name; }
  set name(v) {
    const s = idbOwn(this, IDBObjectStore), t = IDB.get(s.tx);
    v = str(v);
    if (t.mode !== 'versionchange') throw idbErr('InvalidStateError', "Failed to set the 'name' property on 'IDBObjectStore': The object store is not in a version change transaction.");
    idbActive(s.tx, "name' on 'IDBObjectStore");
    if (v === s.store.name) return;
    if (t.db.stores.has(v)) throw idbErr('ConstraintError', "Failed to set the 'name' property on 'IDBObjectStore': An object store with the specified name already exists.");
    (t.renamed ||= []).push([s.store, s.store.name]);
    t.db.stores.delete(s.store.name); s.store.name = v; t.db.stores.set(v, s.store);
  }
  get keyPath() { const p = idbOwn(this, IDBObjectStore).store.keyPath; return Array.isArray(p) ? [...p] : p; }
  get indexNames() { return idbNames([...idbOwn(this, IDBObjectStore).store.indexes.keys()]); }
  get transaction() { return idbOwn(this, IDBObjectStore).tx; }
  get autoIncrement() { return idbOwn(this, IDBObjectStore).store.autoIncrement; }
  put(value, key = undefined) { return idbWrite(this, value, key, false, 'put'); }
  add(value, key = undefined) { return idbWrite(this, value, key, true, 'add'); }
  delete(q) {
    const s = idbOwn(this, IDBObjectStore);
    idbWriting(s.tx, s.store, "delete' on 'IDBObjectStore");
    const r = idbQuery(q, "delete' on 'IDBObjectStore", true);
    return idbQueue(s.tx, this, () => { idbSave(s.tx, s.store); idbDeleteRange(s.store, r); return undefined; });
  }
  clear() {
    const s = idbOwn(this, IDBObjectStore);
    idbWriting(s.tx, s.store, "clear' on 'IDBObjectStore");
    return idbQueue(s.tx, this, () => { idbSave(s.tx, s.store); s.store.records = []; for (const ix of s.store.indexes.values()) ix.entries = []; return undefined; });
  }
  get(q) { const s = idbOwn(this, IDBObjectStore); idbActive(s.tx, "get' on 'IDBObjectStore"); const r = idbQuery(q, "get' on 'IDBObjectStore", true); return idbQueue(s.tx, this, () => { const rec = s.store.records[idbFirstIn(s.store.records, r)]; return rec && idbInRange(r, rec.key) ? idbValue(rec.value) : undefined; }); }
  getKey(q) { const s = idbOwn(this, IDBObjectStore); idbActive(s.tx, "getKey' on 'IDBObjectStore"); const r = idbQuery(q, "getKey' on 'IDBObjectStore", true); return idbQueue(s.tx, this, () => { const rec = s.store.records[idbFirstIn(s.store.records, r)]; return rec && idbInRange(r, rec.key) ? idbOut(rec.key) : undefined; }); }
  getAll(q = undefined, count = undefined) { return idbGetAll(this, q, count, false, 'getAll'); }
  getAllKeys(q = undefined, count = undefined) { return idbGetAll(this, q, count, true, 'getAllKeys'); }
  getAllRecords(options = {}) { return idbGetAllRecords(this, options); }
  count(q = undefined) { const s = idbOwn(this, IDBObjectStore); idbActive(s.tx, "count' on 'IDBObjectStore"); const r = idbQuery(q, "count' on 'IDBObjectStore", false); return idbQueue(s.tx, this, () => s.store.records.filter(rec => idbInRange(r, rec.key)).length); }
  openCursor(q = undefined, dir = 'next') { return idbOpenCursor(this, q, dir, false); }
  openKeyCursor(q = undefined, dir = 'next') { return idbOpenCursor(this, q, dir, true); }
  index(name) {
    const s = idbOwn(this, IDBObjectStore);
    if (IDB.get(s.tx).state === 'finished') throw idbErr('InvalidStateError', "Failed to execute 'index' on 'IDBObjectStore': The transaction has finished.");
    const ix = s.store.indexes.get(str(name));
    if (!ix) throw idbErr('NotFoundError', "Failed to execute 'index' on 'IDBObjectStore': The specified index was not found.");
    if (!s.indexes.has(ix)) s.indexes.set(ix, idbMake(IDBIndex, { os: this, tx: s.tx, store: s.store, ix }));
    return s.indexes.get(ix);
  }
  createIndex(name, keyPath, options = {}) {
    const s = idbOwn(this, IDBObjectStore), t = IDB.get(s.tx);
    if (t.mode !== 'versionchange') throw idbErr('InvalidStateError', "Failed to execute 'createIndex' on 'IDBObjectStore': The database is not running a version change transaction.");
    idbActive(s.tx, "createIndex' on 'IDBObjectStore");
    name = str(name);
    if (s.store.indexes.has(name)) throw idbErr('ConstraintError', `Failed to execute 'createIndex' on 'IDBObjectStore': An index with the specified name already exists.`);
    const path = idbPathOf(keyPath);
    if (!idbValidPath(path)) throw idbErr('SyntaxError', "Failed to execute 'createIndex' on 'IDBObjectStore': The keyPath argument contains an invalid key path.");
    const multiEntry = !!(options && options.multiEntry);
    if (multiEntry && Array.isArray(path)) throw idbErr('InvalidAccessError', "Failed to execute 'createIndex' on 'IDBObjectStore': The keyPath argument was an array and the multiEntry option is true.");
    idbSave(s.tx, s.store);
    const ix = { name, keyPath: path, unique: !!(options && options.unique), multiEntry, entries: [] };
    s.store.indexes.set(name, ix);
    const h = this.index(name);
    if (!idbBuildIndex(s.store, ix)) {
      // the index can't be made: that aborts the transaction, a task later
      setTimeout(() => idbAbort(s.tx, idbErr('ConstraintError', 'Unable to add key to index \'' + name + '\': at least one key does not satisfy the uniqueness requirements.')), 0);
    }
    return h;
  }
  deleteIndex(name) {
    const s = idbOwn(this, IDBObjectStore), t = IDB.get(s.tx);
    if (t.mode !== 'versionchange') throw idbErr('InvalidStateError', "Failed to execute 'deleteIndex' on 'IDBObjectStore': The database is not running a version change transaction.");
    idbActive(s.tx, "deleteIndex' on 'IDBObjectStore");
    name = str(name);
    if (!s.store.indexes.has(name)) throw idbErr('NotFoundError', "Failed to execute 'deleteIndex' on 'IDBObjectStore': The specified index was not found.");
    idbSave(s.tx, s.store);
    s.store.indexes.delete(name);
  }
}
tag(IDBObjectStore, 'IDBObjectStore');
const idbWrite = (os, value, key, add, what) => {
  const s = idbOwn(os, IDBObjectStore);
  const where = `${what}' on 'IDBObjectStore`;
  idbWriting(s.tx, s.store, where);
  const st = s.store;
  if (key !== undefined) {
    if (st.keyPath !== null) throw idbErr('DataError', `Failed to execute '${where}': The object store uses in-line keys and the key parameter was provided.`);
    key = idbKey(key, where);
  } else if (st.keyPath === null && !st.autoIncrement) throw idbErr('DataError', `Failed to execute '${where}': The object store uses out-of-line keys and has no key generator and the key parameter was not provided.`);
  let rec;
  try { rec = idbClone(value); } catch (e) { throw e; }
  const clone = idbValue(rec);
  if (key === undefined && st.keyPath !== null) {
    const k = idbAtPath(clone, st.keyPath);
    if (k !== undefined) { if (idbToKey(k) === undefined) throw idbErr('DataError', `Failed to execute '${where}': Evaluating the object store's key path yielded a value that is not a valid key.`); }
    else if (!st.autoIncrement) throw idbErr('DataError', `Failed to execute '${where}': Evaluating the object store's key path did not yield a value.`);
    else if (Array.isArray(st.keyPath) || !idbCanInject(clone, st.keyPath)) throw idbErr('DataError', `Failed to execute '${where}': A generated key could not be inserted into the value.`);
  }
  return idbQueue(s.tx, os, () => { idbSave(s.tx, st); return idbPut(st, clone, key, add); });
};
// Index entries are sorted by key, then primary key. Both unique
// directions choose the first primary key in each group.
const idbReadOrder = (list, dir, ix) => {
  if (ix && dir.endsWith('unique')) list = list.filter((e,i) => !i || idbCmp(list[i - 1].key, e.key) !== 0);
  return dir.startsWith('prev') ? [...list].reverse() : list;
};
const idbGetAll = (src, q, count, keys, what) => {
  const ix = src instanceof IDBIndex;
  const s = idbOwn(src, ix ? IDBIndex : IDBObjectStore);
  const where = `${what}' on '${ix ? 'IDBIndex' : 'IDBObjectStore'}`;
  idbActive(s.tx, where);
  let dir = 'next';
  if (q !== null && typeof q === 'object' && !(q instanceof IDBKeyRange) && !Array.isArray(q) && !(q instanceof Date) && !(q instanceof ArrayBuffer) && !ArrayBuffer.isView(q)) { count = q.count; dir = q.direction === undefined ? 'next' : str(q.direction); if (!['next','nextunique','prev','prevunique'].includes(dir)) throw new TypeError('Invalid cursor direction'); q = q.query; }
  const r = idbQuery(q, where, false);
  const n = count === undefined || count === 0 ? Infinity : count >>> 0 || Infinity;
  return idbQueue(s.tx, src, () => {
    const out = [];
    const list = ix ? s.ix.entries : s.store.records;
    const order = idbReadOrder(list, dir, ix);
    for (const e of order) {
      if (out.length >= n) break;
      if (!idbInRange(r, e.key)) continue;
      if (ix) { const rec = s.store.records[idbFind(s.store.records, e.pk)]; out.push(keys ? idbOut(e.pk) : idbValue(rec.value)); }
      else out.push(keys ? idbOut(e.key) : idbValue(e.value));
    }
    return out;
  });
};

const idbGetAllRecords = (src, options = {}) => {
  const ix = src instanceof IDBIndex;
  const s = idbOwn(src, ix ? IDBIndex : IDBObjectStore);
  const where = `getAllRecords' on '${ix ? 'IDBIndex' : 'IDBObjectStore'}`;
  idbActive(s.tx, where);
  if (options !== null && options !== undefined && typeof options !== 'object') throw new TypeError(`Failed to execute '${where}': The provided value is not of type 'IDBGetAllOptions'.`);
  const opt = options || {};
  const dir = opt.direction === undefined ? 'next' : str(opt.direction);
  if (!['next', 'nextunique', 'prev', 'prevunique'].includes(dir)) throw new TypeError(`Failed to execute '${where}': The provided value '${dir}' is not a valid enum value of type IDBCursorDirection.`);
  const r = idbQuery(opt.query, where, false);
  const n = opt.count === undefined || opt.count === 0 ? Infinity : opt.count >>> 0 || Infinity;
  return idbQueue(s.tx, src, () => {
    const out = [];
    const list = ix ? s.ix.entries : s.store.records;
    const order = idbReadOrder(list, dir, ix);
    for (const e of order) {
      if (out.length >= n) break;
      if (!idbInRange(r, e.key)) continue;
      if (ix) {
        const rec = s.store.records[idbFind(s.store.records, e.pk)];
        out.push(idbMake(IDBRecord, { key: e.key, primaryKey: e.pk, value: idbValue(rec.value) }));
      } else {
        out.push(idbMake(IDBRecord, { key: e.key, primaryKey: e.key, value: idbValue(e.value) }));
      }
    }
    return out;
  });
};

class IDBIndex {
  constructor() { illegal(); }
  get name() { return idbOwn(this, IDBIndex).ix.name; }
  set name(v) {
    const s = idbOwn(this, IDBIndex), t = IDB.get(s.tx);
    v = str(v);
    if (t.mode !== 'versionchange') throw idbErr('InvalidStateError', "Failed to set the 'name' property on 'IDBIndex': The index is not in a version change transaction.");
    idbActive(s.tx, "name' on 'IDBIndex");
    if (v === s.ix.name) return;
    if (s.store.indexes.has(v)) throw idbErr('ConstraintError', "Failed to set the 'name' property on 'IDBIndex': An index with the specified name already exists.");
    (t.renamedIx ||= []).push([s.ix, s.ix.name]);
    s.store.indexes.delete(s.ix.name); s.ix.name = v; s.store.indexes.set(v, s.ix);
  }
  get objectStore() { return idbOwn(this, IDBIndex).os; }
  get keyPath() { const p = idbOwn(this, IDBIndex).ix.keyPath; return Array.isArray(p) ? [...p] : p; }
  get multiEntry() { return idbOwn(this, IDBIndex).ix.multiEntry; }
  get unique() { return idbOwn(this, IDBIndex).ix.unique; }
  get(q) { const s = idbOwn(this, IDBIndex); idbActive(s.tx, "get' on 'IDBIndex"); const r = idbQuery(q, "get' on 'IDBIndex", true); return idbQueue(s.tx, this, () => { const e = s.ix.entries[idbFirstIn(s.ix.entries, r)]; if (!e || !idbInRange(r, e.key)) return undefined; return idbValue(s.store.records[idbFind(s.store.records, e.pk)].value); }); }
  getKey(q) { const s = idbOwn(this, IDBIndex); idbActive(s.tx, "getKey' on 'IDBIndex"); const r = idbQuery(q, "getKey' on 'IDBIndex", true); return idbQueue(s.tx, this, () => { const e = s.ix.entries[idbFirstIn(s.ix.entries, r)]; return e && idbInRange(r, e.key) ? idbOut(e.pk) : undefined; }); }
  getAll(q = undefined, count = undefined) { return idbGetAll(this, q, count, false, 'getAll'); }
  getAllKeys(q = undefined, count = undefined) { return idbGetAll(this, q, count, true, 'getAllKeys'); }
  getAllRecords(options = {}) { return idbGetAllRecords(this, options); }
  count(q = undefined) { const s = idbOwn(this, IDBIndex); idbActive(s.tx, "count' on 'IDBIndex"); const r = idbQuery(q, "count' on 'IDBIndex", false); return idbQueue(s.tx, this, () => s.ix.entries.filter(e => idbInRange(r, e.key)).length); }
  openCursor(q = undefined, dir = 'next') { return idbOpenCursor(this, q, dir, false); }
  openKeyCursor(q = undefined, dir = 'next') { return idbOpenCursor(this, q, dir, true); }
}
tag(IDBIndex, 'IDBIndex');

// -- cursors
class IDBCursor {
  constructor() { illegal(); }
  get source() { return idbOwn(this, IDBCursor).src; }
  get direction() { return idbOwn(this, IDBCursor).dir; }
  get key() { return idbOut(idbOwn(this, IDBCursor).key); }
  get primaryKey() { const c = idbOwn(this, IDBCursor); return idbOut(c.ix ? c.pk : c.key); }
  get request() { return idbOwn(this, IDBCursor).req; }
  advance(n) {
    const c = idbOwn(this, IDBCursor);
    n = Number(n);
    if (!(n >= 1) || n > 4294967295 || !Number.isFinite(n)) throw new TypeError("Failed to execute 'advance' on 'IDBCursor': A count argument with value 0 (zero) was supplied, must be greater than 0.");
    idbCursorGo(this, c, "advance' on 'IDBCursor", () => idbCursorMove(c, null, null, Math.floor(n)));
  }
  continue(key = undefined) {
    const c = idbOwn(this, IDBCursor);
    let k = null;
    if (key !== undefined) {
      k = idbKey(key, "continue' on 'IDBCursor");
      const cmp = idbCmp(k, c.key);
      if (/^next/.test(c.dir) ? cmp <= 0 : cmp >= 0) throw idbErr('DataError', "Failed to execute 'continue' on 'IDBCursor': The parameter is less than or equal to this cursor's position.");
    }
    idbCursorGo(this, c, "continue' on 'IDBCursor", () => idbCursorMove(c, k, null, 1));
  }
  continuePrimaryKey(key, pk) {
    const c = idbOwn(this, IDBCursor);
    const k = idbKey(key, "continuePrimaryKey' on 'IDBCursor"), p = idbKey(pk, "continuePrimaryKey' on 'IDBCursor");
    if (!c.ix || /unique/.test(c.dir)) throw idbErr('InvalidAccessError', "Failed to execute 'continuePrimaryKey' on 'IDBCursor': The cursor's source is not an index or its direction is not 'next' or 'prev'.");
    idbCursorGo(this, c, "continuePrimaryKey' on 'IDBCursor", () => idbCursorMove(c, k, p, 1));
  }
  update(value) {
    const c = idbOwn(this, IDBCursor);
    idbWriting(c.tx, c.store, "update' on 'IDBCursor");
    if (c.keyOnly || !c.got) throw idbErr('InvalidStateError', "Failed to execute 'update' on 'IDBCursor': The cursor is being iterated or has iterated past its end.");
    const pk = c.ix ? c.pk : c.key;
    if (c.store.keyPath !== null) { const k = idbKeyAtPath(idbValue(idbClone(value)), c.store.keyPath); if (k === undefined || idbCmp(k, pk) !== 0) throw idbErr('DataError', "Failed to execute 'update' on 'IDBCursor': The effective object store of this cursor uses in-line keys and evaluating the key path of the value parameter results in a different value than the cursor's effective key."); }
    const clone = idbValue(idbClone(value));
    return idbQueue(c.tx, this, () => { idbSave(c.tx, c.store); return idbPut(c.store, clone, c.store.keyPath !== null ? undefined : pk, false); });
  }
  delete() {
    const c = idbOwn(this, IDBCursor);
    idbWriting(c.tx, c.store, "delete' on 'IDBCursor");
    if (c.keyOnly || !c.got) throw idbErr('InvalidStateError', "Failed to execute 'delete' on 'IDBCursor': The cursor is being iterated or has iterated past its end.");
    const pk = c.ix ? c.pk : c.key;
    return idbQueue(c.tx, this, () => { idbSave(c.tx, c.store); idbDeleteRange(c.store, { lower: pk, upper: pk, lowerOpen: false, upperOpen: false }); return undefined; });
  }
}
tag(IDBCursor, 'IDBCursor');
class IDBCursorWithValue extends IDBCursor {
  constructor() { illegal(); }
  get value() { return idbOwn(this, IDBCursor).value; }
}
tag(IDBCursorWithValue, 'IDBCursorWithValue');
const idbOpenCursor = (src, q, dir, keyOnly) => {
  const ix = src instanceof IDBIndex;
  const s = idbOwn(src, ix ? IDBIndex : IDBObjectStore);
  const where = `${keyOnly ? 'openKeyCursor' : 'openCursor'}' on '${ix ? 'IDBIndex' : 'IDBObjectStore'}`;
  idbActive(s.tx, where);
  dir = dir === undefined ? 'next' : str(dir);
  if (!['next', 'nextunique', 'prev', 'prevunique'].includes(dir)) throw new TypeError(`Failed to execute '${where}': The provided value '${dir}' is not a valid enum value of type IDBCursorDirection.`);
  const r = idbQuery(q, where, false);
  const C = keyOnly ? IDBCursor : IDBCursorWithValue;
  const cur = Object.create(C.prototype);
  const c = { src, dir, range: r, keyOnly, ix: ix ? s.ix : null, store: s.store, tx: s.tx, key: undefined, pk: undefined, value: undefined, got: false, req: null };
  IDB.set(cur, c);
  const req = idbQueue(s.tx, src, () => (idbCursorMove(c, null, null, 1) ? cur : null));
  c.req = req;
  return req;
};
// Move the cursor `n` steps on, past key (and primary key) when given; false at the end.
const idbCursorMove = (c, toKey, toPk, n) => {
  const list = c.ix ? c.ix.entries : c.store.records;
  const fwd = /^next/.test(c.dir), unique = /unique/.test(c.dir);
  const pkOf = e => (c.ix ? e.pk : e.key);
  const after = e => {
    if (!idbInRange(c.range, e.key)) return false;
    if (c.key === undefined) return true;
    let k = idbCmp(e.key, c.key);
    if (!fwd) k = -k;
    if (toKey !== null) {
      let t = idbCmp(e.key, toKey); if (!fwd) t = -t;
      if (t < 0) return false;
      if (t === 0 && toPk !== null) { let p = idbCmp(pkOf(e), toPk); if (!fwd) p = -p; return p >= 0; }
    }
    if (k > 0) return true;
    if (k < 0 || unique) return false;
    if (!c.ix) return false;
    let p = idbCmp(e.pk, c.pk); if (!fwd) p = -p;
    return p > 0;
  };
  let found = null;
  const order = fwd ? list : [...list].reverse();
  let steps = n;
  for (const e of order) {
    if (!after(e)) continue;
    if (!fwd && unique) {
      // the first of those with the same key
      const first = list[idbFind(list, e.key)];
      if (first !== e) continue;
    }
    found = e;
    c.key = e.key; c.pk = c.ix ? e.pk : undefined;
    toKey = null; toPk = null;
    if (--steps === 0) break;
  }
  if (!found || steps > 0) { c.key = undefined; c.got = false; c.value = undefined; return false; }
  c.got = true;
  if (!c.keyOnly) { const rec = c.ix ? c.store.records[idbFind(c.store.records, found.pk)] : found; c.value = idbValue(rec.value); }
  return true;
};
const idbCursorGo = (cur, c, what, move) => {
  idbActive(c.tx, what);
  if (!c.got) throw idbErr('InvalidStateError', `Failed to execute '${what}': The cursor is being iterated or has iterated past its end.`);
  c.got = false;
  const t = IDB.get(c.tx);
  const s = IDB.get(c.req);
  s.state = 'pending';
  t.queue.push({ r: c.req, op: () => (move() ? cur : null) });
};

// -- databases
class IDBDatabase extends EventTarget {
  constructor() { illegal(); }
  get name() { return idbOwn(this, IDBDatabase).db.name; }
  get version() { return idbOwn(this, IDBDatabase).version; }
  get objectStoreNames() { const c = idbOwn(this, IDBDatabase); return idbNames(c.upgrading || c.closed ? [...c.db.stores.keys()] : [...c.db.stores.keys()]); }
  createObjectStore(name, options = {}) {
    const c = idbOwn(this, IDBDatabase);
    const tx = c.upgrading;
    if (!tx) throw idbErr('InvalidStateError', "Failed to execute 'createObjectStore' on 'IDBDatabase': The database is not running a version change transaction.");
    idbActive(tx, "createObjectStore' on 'IDBDatabase");
    name = str(name);
    const keyPath = options && options.keyPath !== undefined ? idbPathOf(options.keyPath) : null;
    const auto = !!(options && options.autoIncrement);
    if (keyPath !== null && !idbValidPath(keyPath)) throw idbErr('SyntaxError', "Failed to execute 'createObjectStore' on 'IDBDatabase': The keyPath option is not a valid key path.");
    if (c.db.stores.has(name)) throw idbErr('ConstraintError', `Failed to execute 'createObjectStore' on 'IDBDatabase': An object store with the specified name already exists.`);
    if (auto && (keyPath === '' || Array.isArray(keyPath))) throw idbErr('InvalidAccessError', "Failed to execute 'createObjectStore' on 'IDBDatabase': The autoIncrement option was set but the keyPath option was empty or an array.");
    c.db.stores.set(name, idbStore(name, keyPath, auto));
    return tx.objectStore(name);
  }
  deleteObjectStore(name) {
    const c = idbOwn(this, IDBDatabase);
    const tx = c.upgrading;
    if (!tx) throw idbErr('InvalidStateError', "Failed to execute 'deleteObjectStore' on 'IDBDatabase': The database is not running a version change transaction.");
    idbActive(tx, "deleteObjectStore' on 'IDBDatabase");
    name = str(name);
    if (!c.db.stores.has(name)) throw idbErr('NotFoundError', "Failed to execute 'deleteObjectStore' on 'IDBDatabase': The specified object store was not found.");
    c.db.stores.delete(name);
    IDB.get(tx).handles.delete(name);
  }
  transaction(names, mode = 'readonly', options = {}) {
    const c = idbOwn(this, IDBDatabase);
    if (c.upgrading) throw idbErr('InvalidStateError', "Failed to execute 'transaction' on 'IDBDatabase': A version change transaction is running.");
    if (c.closed) throw idbErr('InvalidStateError', "Failed to execute 'transaction' on 'IDBDatabase': The database connection is closing.");
    const list = typeof names === 'string' ? [names] : [...names].map(str);
    if (!list.length) throw idbErr('InvalidAccessError', "Failed to execute 'transaction' on 'IDBDatabase': The tranaction scope may not be empty.");
    for (const n of list) if (!c.db.stores.has(n)) throw idbErr('NotFoundError', "Failed to execute 'transaction' on 'IDBDatabase': One of the specified object stores was not found.");
    mode = mode === undefined ? 'readonly' : str(mode);
    if (mode !== 'readonly' && mode !== 'readwrite') throw new TypeError(`Failed to execute 'transaction' on 'IDBDatabase': The provided value '${mode}' is not a valid enum value of type IDBTransactionMode.`);
    return idbTx(this, [...new Set(list)], mode, options && options.durability);
  }
  close() { const c = idbOwn(this, IDBDatabase); c.closed = true; c.db.conns.delete(this); idbRunWaiting(c.db); }
}
tag(IDBDatabase, 'IDBDatabase');
onHandlers(IDBDatabase.prototype, ['abort', 'close', 'error', 'versionchange']);

// Opens and deletions wait for the connections in their way to close.
const idbWaiting = [];
const idbRunWaiting = () => { const list = idbWaiting.splice(0); for (const w of list) w(); };

const idbOpen = (req, name, version) => {
  const rs = IDB.get(req);
  const go = token => {
    let db = idbDatabases.get(name);
    const existed = !!db;
    if (!db) { db = { name, version: 0, stores: new Map(), conns: new Set() }; idbDatabases.set(name, db); }
    const want = version === undefined ? db.version || 1 : version;
    if (token && want <= db.version) idbEndHost(name,token);
    if (want < db.version) {
      if (!existed) idbDatabases.delete(name);
      rs.state = 'done'; rs.error = idbErr('VersionError', `The requested version (${want}) is less than the existing version (${db.version}).`);
      req.dispatchEvent(new Event('error', { bubbles: true, cancelable: true }));
      return;
    }
    const conn = idbMake(IDBDatabase, { db, version: db.version, closed: false, upgrading: null, txs: new Set() }, idbTarget(IDBDatabase));
    const c = IDB.get(conn);
    if (want === db.version) { db.conns.add(conn); rs.state = 'done'; rs.result = conn; req.dispatchEvent(new Event('success')); return; }
    // ask the others to make way
    const others = [...db.conns].filter(x => !IDB.get(x).closed);
    for (const o of others) o.dispatchEvent(idbVersionEvent('versionchange', db.version, want));
    const upgrade = () => {
      if ([...db.conns].some(x => !IDB.get(x).closed && x !== conn)) { idbWaiting.push(upgrade); return; }
      db.conns.add(conn);
      const old = db.version;
      const tx = idbTx(conn, [], 'versionchange');
      const t = IDB.get(tx);
      t.token = token;
      t.oldVersion = old; t.existed = existed; t.oldStores = new Map(db.stores);
      t.undo = new Map();
      for (const s of db.stores.values()) idbSave(tx, s);
      db.version = want; c.version = want; c.upgrading = tx;
      rs.state = 'done'; rs.result = conn; rs.tx = tx;
      t.after = ok => {
        rs.tx = null;
        if (ok && !c.closed) req.dispatchEvent(new Event('success'));
        else {
          rs.result = undefined; rs.error = idbErr('AbortError', 'Version change transaction was aborted in upgradeneeded event handler.');
          db.conns.delete(conn);
          c.closed = true;
          req.dispatchEvent(new Event('error', { bubbles: true, cancelable: true }));
        }
      };
      t.state = 'active';
      try { req.dispatchEvent(idbVersionEvent('upgradeneeded', old, want)); }
      finally { if (t.state === 'active') t.state = 'inactive'; }
      if (c.closed && t.state !== 'finished') idbAbort(tx, idbErr('AbortError', 'The connection was closed.'));
    };
    if (others.some(x => !IDB.get(x).closed)) {
      setTimeout(() => { if ([...db.conns].some(x => !IDB.get(x).closed)) req.dispatchEvent(idbVersionEvent('blocked', db.version, want)); upgrade(); }, 0);
    } else upgrade();
  };
  idbStartRequest(req,name,go);
};
const idbVersionEvent = (type, oldVersion, newVersion) => new IDBVersionChangeEvent(type, { oldVersion, newVersion });

class IDBFactory {
  constructor() { illegal(); }
  open(name, version = undefined) {
    idbOwn(this, IDBFactory);
    if (arguments.length < 1) throw new TypeError("Failed to execute 'open' on 'IDBFactory': 1 argument required, but only 0 present.");
    name = str(name);
    if (version !== undefined) {
      version = Number(version);
      if (!Number.isFinite(version) || version < 1 || version > 9007199254740991) throw new TypeError("Failed to execute 'open' on 'IDBFactory': Value is outside the 'unsigned long long' value range.");
      version = Math.floor(version);
    }
    idbAllowed('open');
    const req = idbRequest(null, null, IDBOpenDBRequest);
    idbOpen(req, name, version);
    return req;
  }
  deleteDatabase(name) {
    idbOwn(this, IDBFactory);
    if (arguments.length < 1) throw new TypeError("Failed to execute 'deleteDatabase' on 'IDBFactory': 1 argument required, but only 0 present.");
    name = str(name);
    idbAllowed('deleteDatabase');
    const req = idbRequest(null, null, IDBOpenDBRequest);
    const rs = IDB.get(req);
    const go = token => {
      const db = idbDatabases.get(name);
      const old = db ? db.version : 0;
      const finish = () => {
        if (db && [...db.conns].some(x => !IDB.get(x).closed)) { idbWaiting.push(finish); return; }
        const done = r => {
          rs.state = 'done'; rs.result = undefined;
          if (r?.error) {
            rs.error = idbErr(r.error,'Database deletion failed.');
            req.dispatchEvent(new Event('error',{bubbles:true,cancelable:true}));
          } else {
            idbDatabases.delete(name);
            req.dispatchEvent(idbVersionEvent('success', old, null));
          }
        };
        if (token) idbEndHost(name,token,{version:0,schema:true,stores:[]}).then(done);
        else done();
      };
      if (db) {
        const open = [...db.conns].filter(x => !IDB.get(x).closed);
        for (const o of open) o.dispatchEvent(idbVersionEvent('versionchange', old, null));
        if (open.some(x => !IDB.get(x).closed)) { setTimeout(() => { if ([...db.conns].some(x => !IDB.get(x).closed)) req.dispatchEvent(idbVersionEvent('blocked', old, null)); finish(); }, 0); return; }
      }
      finish();
    };
    idbStartRequest(req,name,go);
    return req;
  }
  databases() {
    try { idbOwn(this, IDBFactory); } catch (e) { return Promise.reject(e); }
    if (K.hostIDB) return K.hostAsk('indexedDB',{op:'list'});
    return Promise.resolve([...idbDatabases.values()].filter(d => d.version > 0).map(d => ({ name: d.name, version: d.version })));
  }
  cmp(a, b) {
    idbOwn(this, IDBFactory);
    if (arguments.length < 2) throw new TypeError(`Failed to execute 'cmp' on 'IDBFactory': 2 arguments required, but only ${arguments.length} present.`);
    return idbCmp(idbKey(a, "cmp' on 'IDBFactory"), idbKey(b, "cmp' on 'IDBFactory"));
  }
}
tag(IDBFactory, 'IDBFactory');
const idbAllowed = what => {
  if (K.sandbox && !K.may('same-origin') || /^(about|data):/.test(K.url) && !K.base) throw idbErr('SecurityError', `Failed to execute '${what}' on 'IDBFactory': access to the Indexed Database API is denied in this context.`);
};
const indexedDB_ = idbMake(IDBFactory, {});
K.indexedDB = indexedDB_;
Object.defineProperty(G, 'indexedDB', Object.getOwnPropertyDescriptor({ get indexedDB() { if (this !== undefined && this !== null && this !== G) throw new TypeError('Illegal invocation'); return indexedDB_; } }, 'indexedDB'));
