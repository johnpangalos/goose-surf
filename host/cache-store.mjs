// One store per browser context. The standalone document uses the same
// operations locally. No Request, Response or AbortSignal crosses the bridge.
export class CacheStore {
  #partitions = new Map();
  #serial = 0;
  #size = 0;

  // Deleting a name unlinks it. Already opened Cache objects keep working
  // until the last document or worker that opened the old cache goes away.
  #drop(partition, cache) {
    this.#size -= cache.size;
    partition.handles.delete(cache.id);
    if (!partition.handles.size) this.#partitions.delete(partition.key);
  }
  release(owner) {
    for (const partition of this.#partitions.values()) {
      for (const cache of partition.handles.values()) {
        cache.owners.delete(owner);
        if (!cache.linked && !cache.owners.size) this.#drop(partition, cache);
      }
    }
  }
  clear(origin) {
    for (const partition of this.#partitions.values()) {
      if (origin === '*' || partition.origin === origin) {
        for (const cache of partition.handles.values()) this.#drop(partition, cache);
      }
    }
  }

  ask(owner, origin, site, data) {
    if (!origin || origin === 'null') return {error:'SecurityError'};
    const {op, name, cacheId, query, options, entries} = data;
    const key = JSON.stringify([site, origin]);
    const partition = this.#partitions.get(key) ??
      {key, origin, names:new Map(), handles:new Map()};
    const {names, handles} = partition;
    // Charge for names, metadata and encoded bodies. Reject oversized
    // writes before publishing any part of an addAll batch.
    const limit = 32 * 1024 * 1024;
    if (op === 'open') {
      let cache = names.get(name);
      if (!cache) {
        const size = 256 + name.length * 2;
        if (this.#size + size > limit) return {error:'QuotaExceededError'};
        cache = {id:++this.#serial, linked:true, owners:new Set(), rows:[], size};
        this.#size += size;
        this.#partitions.set(key, partition);
        names.set(name, cache);
        handles.set(cache.id, cache);
      }
      cache.owners.add(owner);
      return {value:cache.id};
    }
    if (op === 'has') return {value:names.has(name)};
    if (op === 'names') return {value:[...names.keys()]};
    if (op === 'unlink') {
      const cache = names.get(name);
      if (!cache) return {value:false};
      names.delete(name);
      cache.linked = false;
      if (!cache.owners.size) this.#drop(partition, cache);
      return {value:true};
    }
    const matches = (entry, request, opts = {}) => {
      if (!request) return true;
      if (!opts.ignoreMethod && request.method !== 'GET') return false;
      const path = url => url.split(opts.ignoreSearch ? /[?#]/ : '#', 1)[0];
      if (path(request.url) !== path(entry.request.url)) return false;
      if (opts.ignoreVary) return true;
      const header = (req, name) => {
        const fields = req.headers.filter(h => h[0] === name);
        return fields.length ? fields.map(h => h[1]).join(', ') : null;
      };
      return entry.vary.every(k => header(request,k) === header(entry.request,k));
    };
    if (op === 'find') {
      for (const [k,cache] of names) {
        if (name !== undefined && name !== k) continue;
        const hit = cache.rows.find(row => matches(row,query,options));
        if (hit) return {value:hit.response};
      }
      return {};
    }
    const cache = handles.get(cacheId);
    if (!cache?.owners.has(owner)) return {error:'InvalidStateError'};
    if (op === 'put') {
      const added = [];
      let delta = 0;
      for (const entry of entries) {
        if (added.some(row => matches(row,entry.request))) return {error:'InvalidStateError'};
        // Account for the already encoded body without serializing it again.
        const {body, ...metadata} = entry.response;
        const size = 128 + (body?.length ?? 0) + 2 * JSON.stringify({...entry, response:metadata}).length;
        delta += size;
        added.push({...entry, size});
      }
      const kept = cache.rows.filter(row => {
        if (!added.some(item => matches(row,item.request))) return true;
        delta -= row.size;
        return false;
      });
      if (this.#size + delta > limit) return {error:'QuotaExceededError'};
      cache.rows = kept.concat(added);
      cache.size += delta;
      this.#size += delta;
      return {};
    }
    const hit = row => matches(row,query,options);
    if (op === 'match') return {value:cache.rows.find(hit)?.response};
    if (op === 'delete') {
      let removed = 0;
      cache.rows = cache.rows.filter(row => {
        if (!hit(row)) return true;
        removed += row.size;
        return false;
      });
      cache.size -= removed;
      this.#size -= removed;
      return {value:removed !== 0};
    }
    return {value:cache.rows.filter(hit).map(row => op === 'keys' ? row.request : row.response)};
  }
}
