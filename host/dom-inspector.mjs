// State owned by one DOM agent. A search or edit refers to the document
// that handled the request, never to its replacement after navigation.
import { newId } from './common.mjs';

export class DomInspector {
  #step;
  #searches = new Map();
  #past = [];
  #future = [];
  #boundary = true;
  constructor(step) { this.#step = step; }

  async #call(entry, args) {
    const {frame,base,id} = entry;
    if (!frame.engine || frame.base !== base) throw Error('Document changed');
    const result = await frame.hook('inspectDom',{...args,id});
    if (frame.base !== base) throw Error('Document changed');
    if (result.error) throw Error(result.error);
    return result;
  }

  // Group releases by document. Detached frame hooks no longer exist.
  async #release(entries) {
    const release = new Map();
    for (const {frame,base,id} of entries) {
      if (!frame.engine || frame.base !== base) continue;
      if (!release.has(frame)) release.set(frame,[]);
      release.get(frame).push(id);
    }
    await Promise.all([...release].map(([frame,ids]) =>
      frame.hook('inspectDom',{action:'release',ids}).catch(()=>{})));
  }

  async search(frames, query) {
    if (typeof query !== 'string' || !query.trim()) throw Error('Expected a non-empty search query');
    const searchId = newId(), entries = [];
    let resultCount = 0;
    try {
      for (const frame of frames) {
        if (!frame.base || !frame.engine) continue;
        const entry = {frame,base:frame.base,id:searchId,start:resultCount};
        const {count} = await this.#call(entry,{action:'search',query:query.trim()});
        if (!count) continue;
        resultCount += count;
        entries.push({...entry,end:resultCount});
      }
    } catch (e) {
      await this.#release(entries);
      throw e;
    }
    this.#searches.set(searchId,{entries,resultCount});
    return {searchId,resultCount};
  }

  async results({searchId,fromIndex,toIndex}, updates) {
    const found = this.#searches.get(searchId);
    if (!found) throw Error('No search session with given id found');
    if (![fromIndex,toIndex].every(Number.isInteger) || fromIndex < 0 ||
        fromIndex >= toIndex || toIndex > found.resultCount) throw Error('Invalid search result range');
    const nodeIds = [];
    for (const entry of found.entries) {
      const {frame,start,end} = entry;
      if (end <= fromIndex || start >= toIndex) continue;
      const {ids} = await this.#call(entry,{action:'results',from:Math.max(fromIndex,start)-start,to:Math.min(toIndex,end)-start});
      const offset = frame.number*this.#step;
      const part = ids.map(id=>id+offset);
      await updates.expose(frame,part);
      for (const id of part) nodeIds.push(id);
    }
    return {nodeIds};
  }

  async discard(searchId) {
    const found = this.#searches.get(searchId);
    this.#searches.delete(searchId);
    if (found) await this.#release(found.entries);
    return {};
  }

  mark() { this.#boundary = true; return {}; }

  async edit(frame, method, params) {
    const entry = {frame,base:frame.base,id:newId()};
    const p = {method,name:params.name,value:params.value};
    for (const key of ['nodeId','targetNodeId','insertBeforeNodeId']) {
      const id = params[key];
      if (!id && key !== 'nodeId') continue;
      if (!Number.isInteger(id) || id < 1 || Math.floor(id/this.#step) !== frame.number)
        throw Error('Expected a node in the same frame');
      p[key] = id % this.#step;
    }
    if ((method === 'setAttributeValue' || method === 'setNodeValue') && typeof p.value !== 'string')
      throw Error('Expected a string value');
    await this.#call(entry,{...p,action:'edit'});
    if (this.#boundary) this.#past.push([]);
    this.#past[this.#past.length-1].push(entry);
    this.#boundary = false;
    if (this.#future.length) {
      const old = this.#future;
      this.#future = [];
      await this.#release(old.flat());
    }
    return method === 'moveTo' ? {nodeId:params.nodeId} : {};
  }

  async replay(action) {
    const undo = action === 'undo';
    const from = undo ? this.#past : this.#future, to = undo ? this.#future : this.#past;
    const edits = from[from.length-1];
    this.mark();
    if (!edits) return {};
    const done = [];
    try {
      for (const edit of undo ? [...edits].reverse() : edits) {
        await this.#call(edit,{action});
        done.push(edit);
      }
    } catch (e) {
      for (const edit of done.reverse())
        await this.#call(edit,{action:undo?'redo':'undo'}).catch(()=>{});
      throw e;
    }
    from.pop();
    to.push(edits);
    return {};
  }

  forget(frame) {
    const stale = e => !frame || e.frame === frame;
    for (const [id,search] of this.#searches) if (!frame || search.entries.some(stale))
      this.discard(id).catch(()=>{});
    const keep = stack => stack.filter(group => {
      if (!group.some(stale)) return true;
      this.#release(group).catch(()=>{});
      return false;
    });
    this.#past = keep(this.#past);
    this.#future = keep(this.#future);
    this.mark();
  }
}
