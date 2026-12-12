// One inspector session, possibly observing several documents. The DOM
// agent can push more elements after the client starts tracking styles.
export class StyleUpdates {
  #session;
  #notify;
  #front = new Map(); // frame -> node ids local to that document
  #step;
  #properties = [];
  #selected;
  #dirty = new Set();
  #pending;
  #timer;

  constructor(session, step, notify) {
    this.#session = session;
    this.#step = step;
    this.#notify = notify;
  }
  async expose(frame, nodes) {
    const ids = this.#front.get(frame) ?? new Set();
    const before = ids.size;
    const stack = nodes.slice();
    while (stack.length) {
      const current = stack.pop();
      if (!current) continue;
      const id = typeof current === 'number' ? current : current.nodeId;
      if (id && (!current.nodeType || current.nodeType === 1)) ids.add(id % this.#step);
      if (current.children) for (const child of current.children) stack.push(child);
      if (current.shadowRoots) for (const root of current.shadowRoots) stack.push(root);
    }
    if (ids.size === before) return;
    this.#front.set(frame, ids);
    if (this.#properties.length) await this.#sync(frame);
  }
  #sync(frame) {
    const selected = this.#selected?.frame === frame ? this.#selected.id : 0;
    const ids = this.#properties.length ? [...(this.#front.get(frame) ?? [])] : [];
    return frame.hook('observeStyles', {session:this.#session, selected, ids, properties:this.#properties});
  }
  async track(properties) {
    if (!Array.isArray(properties) || properties.some(p => typeof p?.name !== 'string' || typeof p.value !== 'string'))
      throw Error('Expected computed style names and values');
    this.#properties = properties;
    this.#dirty.clear();
    if (!properties.length) this.#flush();
    await Promise.all([...this.#front.keys()].map(frame => this.#sync(frame)));
    return {};
  }
  async select(frame, nodeId) {
    const previous = this.#selected?.frame;
    clearTimeout(this.#timer);
    this.#timer = undefined;
    this.#selected = frame ? {frame, id:nodeId % this.#step} : undefined;
    if (previous && previous !== frame) await this.#sync(previous);
    if (frame) await this.#sync(frame);
    return {};
  }
  changed(frame, {selected, ids}) {
    const offset = frame.number * this.#step;
    if (selected && this.#selected?.frame === frame && this.#selected.id === selected && !this.#timer) {
      this.#timer = setTimeout(() => {
        this.#timer = undefined;
        this.#notify(offset + selected);
      }, 50);
    }
    if (this.#properties.length) {
      for (const id of ids) if (this.#front.get(frame)?.has(id)) this.#dirty.add(offset + id);
      if (this.#dirty.size) this.#flush();
    }
  }
  #flush() {
    if (!this.#pending) return;
    this.#pending({nodeIds:[...this.#dirty]});
    this.#pending = undefined;
    this.#dirty.clear();
  }
  take() {
    if (!this.#properties.length) throw Error('No computed styles are being tracked right now.');
    if (this.#pending) throw Error('A previous request has not been resolved yet.');
    return new Promise(resolve => {
      this.#pending = resolve;
      if (this.#dirty.size) this.#flush();
    });
  }
  forget(frame) {
    this.#front.delete(frame);
    if (this.#selected?.frame === frame) {
      clearTimeout(this.#timer);
      this.#timer = this.#selected = undefined;
    }
    for (const id of this.#dirty) if (Math.floor(id / this.#step) === frame.number) this.#dirty.delete(id);
  }
  stop(clear) {
    const active = this.#properties.length || this.#selected;
    const frames = new Set(this.#front.keys());
    if (this.#selected) frames.add(this.#selected.frame);
    clearTimeout(this.#timer);
    this.#timer = this.#selected = undefined;
    this.#properties = [];
    this.#dirty.clear();
    this.#flush();
    if (clear) this.#front.clear();
    if (active) for (const frame of frames) this.#sync(frame).catch(() => {});
  }
}
