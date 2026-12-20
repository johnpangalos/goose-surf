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

// DOM.getBoxModel reports viewport quads for content, padding, border and
// margin. Use the same geometry for the path description and the capture.
const parts = ['content','padding','border','margin'];
function rgba(c) {
  if (!c) return 0;
  const byte = x => Math.max(0,Math.min(255,Math.round(Number(x)||0)));
  return byte(c.r)*16777216 + byte(c.g)*65536 + byte(c.b)*256 + byte((c.a ?? 1)*255);
}
function rgbaCss(c, fallback) {
  if (!c) return fallback;
  const byte = x => Math.max(0,Math.min(255,Math.round(Number(x)||0)));
  return `rgba(${byte(c.r)}, ${byte(c.g)}, ${byte(c.b)}, ${c.a ?? 1})`;
}
export const highlightPaths = (model, config = {}, visual) => {
  return parts.map((name,i) => {
    // The protocol path is in visual viewport pixels. Keep the box model
    // in layout pixels so the rasterizer applies its own transform once.
    const [x,y,a,b,c,d,e,f] = visual
      ? model[name].map((v,j) => (v - (j % 2 ? visual.y : visual.x)) * visual.scale)
      : model[name];
    const defaults = ['rgba(255, 0, 0, 0)','rgba(0, 255, 0, 0)','rgba(0, 0, 255, 0)','rgba(255, 255, 255, 0)'];
    return {name,path:['M',x,y,'L',a,b,'L',c,d,'L',e,f,'Z'],fillColor:rgbaCss(config[name+'Color'], defaults[i])};
  });
};
export const highlightQuads = (model, config = {}) => {
  const quads = [];
  let inside = null;
  for (const name of parts) {
    const q = model[name];
    const color = rgba(config[name+'Color']);
    if (color && q?.length === 8) {
      if (inside) quads.push(...q, 1, ...inside, color);
      else quads.push(...q, 0, 0, 0, 0, 0, 0, 0, 0, 0, color);
    }
    inside = q;
  }
  return quads;
};
export const highlightSingleQuad = (quad, colorObj) => {
  const color = rgba(colorObj);
  if (!color || quad?.length !== 8) return [];
  return [...quad, 0, 0, 0, 0, 0, 0, 0, 0, 0, color];
};
export const highlightRects = (model,config) => {
  const rects = [];
  let inside;
  for (const name of parts) {
    const [x,y,,,right,bottom] = model[name];
    const color = rgba(config[name+'Color']);
    const rect = (l,t,r,b) => {
      if (color && r>l && b>t) rects.push(l,t,r,b,color);
    };
    if (inside) {
      // Draw a ring, so translucent layers do not change the color
      // already painted in the interior.
      const [l,t,r,b] = inside;
      rect(x,y,right,Math.min(t,bottom));
      rect(x,Math.max(b,y),right,bottom);
      rect(x,Math.max(t,y),Math.min(l,right),Math.min(b,bottom));
      rect(Math.max(r,x),Math.max(t,y),right,Math.min(b,bottom));
    } else rect(x,y,right,bottom);
    inside = [x,y,right,bottom];
  }
  return rects;
};
