// A tab has one ordered list of steps. A push in any frame advances it.
// Each frame keeps its own records, labelled with the first step at which
// they apply. A step never needs to hold a Frame, a document, or its state.
export class TabHistory {
  steps = [];
  at = -1;
  constructor(page) { this.page = page; }

  #index(frame, step) {
    for (let i = frame.history.length - 1; i > 0; i--) {
      if (frame.history[i].step <= step) return i;
    }
    return 0;
  }
  describe() {
    const frame = this.page.main;
    return { currentIndex:this.at, entries:this.steps.map(id => {
      const {url, title} = frame.history[this.#index(frame,id)];
      return {id, url, userTypedURL:url, title, transitionType:'typed'};
    }) };
  }
  // Same-origin frames share one position counter. Only send another
  // message when updating a different engine or pruning its local list.
  #sync(frame, trim, alreadyUpdated) {
    if (!frame.engine || !frame.base || (!trim && (alreadyUpdated || frame.storageOwner !== frame))) return;
    frame.hook('historyChanged',{length:this.steps.length, at:this.at, trim}).catch(() => {});
  }
  reset() {
    this.steps = [this.steps[this.at]];
    this.at = 0;
    for (const f of this.page.main.tree()) {
      if (!f.history.length) continue;
      f.history = [f.history[f.at]];
      f.at = 0;
      f.historyHead = 0;
      this.#sync(f,'reset');
    }
  }
  push(frame, id, local) {
    this.steps.length = ++this.at;
    if (this.at === 50) { this.steps.shift(); this.at--; }
    this.steps.push(id);
    const first = this.steps[0];
    for (const f of this.page.main.tree()) {
      let trim = '';
      if (f.at + 1 < f.history.length) {
        f.history.length = f.at + 1;
        trim = 'future';
      }
      if (f.at > 0 && f.history[1].step <= first) {
        f.history.shift();
        f.at--;
        // Each document only sees its own contiguous run. Count
        // evictions within that run, skipping older hidden entries.
        if (++f.historyHead > 0) trim = f.historyHead;
      }
      if (f !== frame) this.#sync(f,trim,local && frame.storageOwner === f);
      else if (local && typeof trim === 'number') this.#sync(f,trim);
    }
    frame.at++;
  }
  // Navigation.traverseTo targets an entry of one frame. Select the
  // nearest tab step on which that entry is current, skipping intervening
  // entries contributed by other frames.
  target(frame, entry) {
    if (!entry || !frame.history.includes(entry)) return -1;
    const direction = entry.step < frame.history[frame.at].step ? -1 : 1;
    for (let i = this.at; i >= 0 && i < this.steps.length; i += direction) {
      if (frame.history[this.#index(frame,this.steps[i])] === entry) return i;
    }
    return -1;
  }
  #queue = Promise.resolve();
  go(target, source, request) {
    // A second back() can arrive before the first traversal's popstate.
    // Resolve each delta against the last committed tab position.
    const base = source?.base;
    this.#queue = this.#queue.then(() => {
      if (source && (source.closed || source.base !== base)) return;
      return this.#move(typeof target === 'function' ? target() : target,source,request);
    }).catch(() => {});
    return this.#queue;
  }
  async #move(position, source, request) {
    const step = this.steps[position];
    const cancel = (reason = 'AbortError') => {
      if (request && source.engine) source.hook('moveHistory',{request, delta:0, reason}).catch(() => {});
    };
    if (!step) { cancel(); return; }
    if (position === this.at) {
      if (request) await source.hook('moveHistory',{request,delta:0,position});
      return;
    }
    const moves = [];
    // Visit ancestors first. A cancelled traversal in the top window
    // must not dispatch navigate or change the index in a descendant.
    for (const frame of this.page.main.tree()) {
      if (!frame.history.length) continue;
      const to = this.#index(frame,step);
      if (to === frame.at) continue;
      if (source && source !== frame && !source.allows('top-navigation') && ![...source.tree()].includes(frame)) {
        cancel('SecurityError');
        return;
      }
      moves.push({frame,to,base:frame.base});
    }
    const latest = this.steps.at(-1);
    for (const {frame,to,base} of moves) {
      if (frame.closed || frame.base !== base) continue;
      if (this.steps[position] !== step || !await frame.traverse(to,frame === source ? request : 0,position)) { cancel(); return; }
    }
    if (this.steps[position] !== step || this.steps.at(-1) !== latest) return;
    this.at = position;
    for (const f of this.page.main.tree()) this.#sync(f);
  }
}
