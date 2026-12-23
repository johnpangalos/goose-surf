// CSS View Transitions: the states a transition goes through, without the
// animated snapshots. The engine is told while a document has an active one,
// and of which types, for :active-view-transition.
{
  const VT = $.symbol('view transition'), TYPES = $.symbol('view transition types'), ACTIVE = $.symbol('active view transition');
  const call = f => Function.prototype.call.bind(f);
  const P = Set.prototype;
  const set = { has: call(P.has), add: call(P.add), delete: call(P.delete), clear: call(P.clear), values: call(P.values), entries: call(P.entries), forEach: call(P.forEach), size: call(Object.getOwnPropertyDescriptor(P, 'size').get) };
  const data = (o, key) => {
    const d = o?.[key];
    if (!d) throw new TypeError('Illegal invocation');
    return d;
  };
  const activeOf = doc => doc[ACTIVE] || null;
  const isActive = t => activeOf(t[VT].doc) === t;
  // "none" and the user agent's own names are no types a selector may ask for.
  const tell = (t, type, on) => { if (isActive(t) && type !== 'none' && !type.startsWith('-ua-')) $.setTransition(t[VT].doc, type, on); };

  class ViewTransitionTypeSet {
    constructor() { illegal(); }
    get size() { return set.size(data(this, TYPES).values); }
    has(value) { const { values } = data(this, TYPES); need(1, arguments, "'has' on 'ViewTransitionTypeSet'"); return set.has(values, `${value}`); }
    add(value) {
      const { values, owner } = data(this, TYPES);
      need(1, arguments, "'add' on 'ViewTransitionTypeSet'");
      const type = `${value}`;
      set.add(values, type);
      tell(owner, type, true);
      return this;
    }
    delete(value) {
      const { values, owner } = data(this, TYPES);
      need(1, arguments, "'delete' on 'ViewTransitionTypeSet'");
      const type = `${value}`, had = set.delete(values, type);
      if (had) tell(owner, type, false);
      return had;
    }
    clear() {
      const { values, owner } = data(this, TYPES);
      set.forEach(values, type => tell(owner, type, false));
      set.clear(values);
    }
    entries() { return set.entries(data(this, TYPES).values); }
    values() { return set.values(data(this, TYPES).values); }
    forEach(callback, self = undefined) {
      const { values } = data(this, TYPES);
      if (typeof callback !== 'function') throw new TypeError("Failed to execute 'forEach' on 'ViewTransitionTypeSet': parameter 1 is not of type 'Function'.");
      set.forEach(values, v => callback.call(self, v, v, this));
    }
  }
  for (const key of ['keys', Symbol.iterator]) Object.defineProperty(ViewTransitionTypeSet.prototype, key, { value: ViewTransitionTypeSet.prototype.values, writable: true, configurable: true, enumerable: key === 'keys' });

  const deferred = () => {
    const d = {};
    d.promise = new Promise((yes, no) => { d.resolve = yes; d.reject = no; });
    d.promise.then(undefined, () => {}); // a transition's promises are marked as handled
    return d;
  };
  // The document stops having this transition.
  const clear = t => {
    if (!isActive(t)) return;
    const { doc, types } = t[VT];
    set.forEach(types[TYPES].values, type => tell(t, type, false));
    $.setTransition(doc, undefined, false);
    doc[ACTIVE] = null;
  };
  const skip = (t, reason) => {
    const s = t[VT];
    if (s.phase === 'done') return;
    // The page's update happens whether or not there is a transition to show.
    if (s.phase === 'pending-capture') setTimeout(() => update(t), 0);
    clear(t);
    s.phase = 'done';
    s.ready.reject(reason);
    s.finished.resolve(s.updated.promise);
  };
  const skipFor = (t, name, message) => skip(t, new DOMException(message, name));
  const update = t => {
    const s = t[VT];
    if (s.called) return;
    s.called = true;
    if (s.phase !== 'done') s.phase = 'update-callback-called';
    let result;
    try { result = new Promise(yes => yes(s.callback ? (0, s.callback)() : undefined)); }
    catch (e) { result = Promise.reject(e); }
    const timeout = setTimeout(() => skipFor(t, 'TimeoutError', 'Transition was aborted because of timeout in DOM update'), 4000);
    result.then(() => {
      clearTimeout(timeout);
      s.updated.resolve();
      activate(t);
    }, reason => {
      clearTimeout(timeout);
      s.updated.reject(reason);
      skip(t, reason);
    });
  };
  const activate = t => {
    const s = t[VT];
    if (s.phase === 'done') return;
    if (s.doc.hidden) { skipFor(t, 'InvalidStateError', 'Transition was aborted because of invalid state'); return; }
    s.phase = 'animating';
    s.ready.resolve();
    // With no snapshots to animate, stay active long enough to be styled.
    const after = frames => K.nextFrame(() => {
      if (s.phase === 'done') return;
      if (frames > 1) { after(frames - 1); return; }
      clear(t);
      s.phase = 'done';
      s.finished.resolve();
    });
    after(3);
  };

  class ViewTransition {
    constructor() { illegal(); }
    get updateCallbackDone() { return data(this, VT).updated.promise; }
    get ready() { return data(this, VT).ready.promise; }
    get finished() { return data(this, VT).finished.promise; }
    get types() { return data(this, VT).types; }
    skipTransition() { data(this, VT); skipFor(this, 'AbortError', 'Transition was skipped'); }
  }
  tag(ViewTransitionTypeSet, 'ViewTransitionTypeSet');
  tag(ViewTransition, 'ViewTransition');

  const WHAT = "Failed to execute 'startViewTransition' on 'Document'";
  const functionOrNull = f => {
    if (f === undefined || f === null) return null;
    if (typeof f !== 'function') throw new TypeError(`${WHAT}: The update callback is not a function.`);
    return f;
  };
  const methods = {
    startViewTransition() {
      checkDocumentReceiver(this);
      const options = arguments[0];
      let callback = null, types = [];
      if (typeof options === 'function') callback = options;
      else if (options !== undefined && options !== null) {
        if (typeof options !== 'object') throw new TypeError(`${WHAT}: The provided value is not of type 'StartViewTransitionOptions'.`);
        const list = options.types;
        if (list !== undefined && list !== null) {
          if (typeof list !== 'object' || typeof list[Symbol.iterator] !== 'function') throw new TypeError(`${WHAT}: 'types' is not a sequence.`);
          types = Array.from(list, v => `${v}`);
        }
        callback = functionOrNull(options.update);
      }
      const t = Object.create(ViewTransition.prototype), typeSet = Object.create(ViewTransitionTypeSet.prototype);
      const values = new Set();
      for (const type of types) set.add(values, type);
      hide(typeSet, TYPES, { values, owner: t });
      hide(t, VT, { doc: this, callback, types: typeSet, phase: 'pending-capture', called: false, updated: deferred(), ready: deferred(), finished: deferred() });
      if (this.hidden) { skipFor(t, 'InvalidStateError', 'Transition was aborted because of invalid state'); return t; }
      const before = activeOf(this);
      if (before) skipFor(before, 'AbortError', 'Transition was skipped');
      if (this[ACTIVE] === undefined) hide(this, ACTIVE, null);
      this[ACTIVE] = t;
      $.setTransition(this, undefined, true);
      set.forEach(values, type => tell(t, type, true));
      // The old state is taken at the next frame, then the page updates.
      K.nextFrame(() => setTimeout(() => { if (t[VT].phase === 'pending-capture') update(t); }, 0));
      return t;
    },
  };
  Object.defineProperty(Document.prototype, 'startViewTransition', { value: methods.startViewTransition, writable: true, configurable: true, enumerable: true });
  Object.defineProperty(Document.prototype, 'activeViewTransition', { get() { checkDocumentReceiver(this); return activeOf(this); }, configurable: true, enumerable: true });
}
