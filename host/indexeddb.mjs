// One coordinator per browser context. A document holds a database only
// while running a transaction. Independent page and worker VMs can then
// read their last snapshot until another writer changes the revision.
export class IndexedDatabases {
  #origins = new Map();
  #serial = 0;
  ask(engine, origin, {op, name, revision, token, update}) {
    if (!origin || origin === 'null') return {error:'SecurityError'};
    let databases = this.#origins.get(origin);
    if (op === 'list') {
      const result = [];
      if (databases) for (const [name,db] of databases) {
        if (db.version) result.push({name,version:db.version});
      }
      return result;
    }
    if (typeof name !== 'string') return {error:'DataError'};
    if (op === 'begin') {
      if (!databases) this.#origins.set(origin, databases = new Map());
      let db = databases.get(name);
      if (!db) databases.set(name, db = {version:0, revision:0, stores:new Map(), queue:[]});
      return new Promise(resolve => {
        db.queue.push({engine, revision, resolve});
        this.#next(db);
      });
    }
    const db = databases?.get(name);
    if (!db?.owner || db.owner !== engine || token !== db.token || op !== 'end') return {error:'AbortError'};
    if (update) {
      // Only a schema change replaces the set of object stores. Record
      // payloads stay in structured clone wire format, opaque to the host.
      if (update.schema) db.stores.clear();
      db.version = update.version;
      for (const {key,metadata,put,remove} of update.stores) {
        let store = db.stores.get(key);
        if (!store) db.stores.set(key, store = {records:new Map()});
        store.metadata = metadata;
        for (const k of remove) store.records.delete(k);
        for (const [k,v] of put) store.records.set(k,v);
      }
      db.revision = ++this.#serial;
    }
    const result = {revision:db.revision};
    db.owner = null;
    this.#next(db);
    if (!db.version && !db.owner) databases.delete(name);
    if (!databases.size) this.#origins.delete(origin);
    return result;
  }

  #next(db) {
    if (db.owner || !db.queue.length) return;
    const {engine,revision,resolve} = db.queue.shift();
    db.owner = engine;
    db.token = ++this.#serial;
    const r = {token:db.token, revision:db.revision, version:db.version};
    if (db.version && revision !== db.revision)
      r.stores = [...db.stores.values()].map(s => [s.metadata,[...s.records]]);
    resolve(r);
  }

  // A stopped page cannot finish a transaction. Its changes stay local
  // until commit, so dropping the lease also rolls back the transaction.
  release(engine) {
    for (const [origin, databases] of this.#origins) {
      for (const [name, db] of databases) {
        db.queue = db.queue.filter(p => {
          if (p.engine !== engine) return true;
          p.resolve({error:'AbortError'});
          return false;
        });
        if (db.owner === engine) { db.owner = null; this.#next(db); }
        if (!db.version && !db.owner) databases.delete(name);
      }
      if (!databases.size) this.#origins.delete(origin);
    }
  }

  clear(origin) {
    const targets = origin === '*' ? [...this.#origins.keys()] : [origin];
    for (const o of targets) {
      const databases = this.#origins.get(o);
      if (databases) for (const db of databases.values())
        for (const pending of db.queue) pending.resolve({error:'AbortError'});
      this.#origins.delete(o);
    }
  }
}
