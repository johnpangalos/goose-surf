// CSS View Transitions: the states a transition goes through and the animations
// of its pseudo-elements, without the snapshots they would show. The engine is
// told while a document has an active one, and of which types, for
// :active-view-transition, and the classes of the names it captured.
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
  // The names of what is shown, each with where it is and its classes.
  const capture = doc => {
    const found = new Map();
    const root = doc.documentElement;
    if (!root) return found;
    let unnamed = 0;
    for (const el of [root, ...root.querySelectorAll('*')]) {
      const style = COMPUTED.style(el, '');
      let name = style.getPropertyValue('view-transition-name');
      if (!name || name === 'none') continue;
      if (el !== root && !el.getClientRects().length) continue;
      if (name === 'auto' || name === 'match-element') name = el.id && name === 'auto' ? el.id : `-ua-auto-${++unnamed}`;
      if (found.has(name)) return null; // two have the same name
      const classes = style.getPropertyValue('view-transition-class');
      const r = el.getBoundingClientRect();
      found.set(name, { x: r.x, y: r.y, width: r.width, height: r.height, classes: !classes || classes === 'none' ? [] : classes.split(' ') });
    }
    return found;
  };
  const tellClasses = (s, on) => {
    for (const [name, classes] of s.classes) for (const c of classes) $.setTransition(s.doc, `\x02vt:${name} ${c}`, on);
  };
  const ofTransition = (s, a) => {
    const e = a[MOTION].effect?.[MOTION];
    return !!e && e.target === s.doc.documentElement && !!e.pseudo && e.pseudo.startsWith('::view-transition');
  };
  const animationsOf = s => {
    const all = [...live];
    for (const a of foreignEffects) all.push(a);
    if (s.doc !== G.document) for (const a of s.doc[FOREIGN_MOTION] || []) all.push(a);
    return all.filter(a => ofTransition(s, a));
  };
  // The pseudo-elements go, and what animates them with them.
  const drop = s => {
    for (const a of s.made) {
      const st = a[MOTION];
      if (st.gone) continue;
      if (st.finished) st.finished.promise.catch(() => {});
      stopCss(a);
    }
    for (const a of animationsOf(s)) {
      if (a[MOTION].finished) a[MOTION].finished.promise.catch(() => {});
      a.cancel();
    }
    s.made = [];
  };
  const times = text => motionList(text || '0s').map(v => millis(v) || 0);
  // The CSS animations the styles of one pseudo-element of the root name.
  const animate = (s, part, name, frames) => {
    const root = s.doc.documentElement, pseudo = `::view-transition-${part}(${name})`;
    const list = p => motionList(COMPUTED.get(root, `animation-${p}`, pseudo.slice(2)) || '');
    const names = list('name');
    if (names.every(n => n === 'none' || !n)) return;
    const durations = list('duration'), delays = list('delay'), eases = list('timing-function'), counts = list('iteration-count'),
      directions = list('direction'), fills = list('fill-mode'), plays = list('play-state');
    let group;
    names.forEach((wanted, index) => {
      const body = $.keyframes(wanted);
      if (body === null && !(wanted.startsWith('-ua-view-transition-') && frames)) return;
      const ease = cyclic(eases, index) || 'ease', count = cyclic(counts, index), duration = cyclic(durations, index);
      const timing = {
        delay: times(cyclic(delays, index))[0], endDelay: 0, fill: cyclic(fills, index) || 'none', iterationStart: 0,
        iterations: count === 'infinite' ? Infinity : parseFloat(count), duration: duration === 'auto' ? 0 : times(duration)[0],
        direction: cyclic(directions, index) || 'normal', easing: 'linear',
      };
      const keys = body === null ? readFrames(frames) : cssFrames(body, ease);
      const e = makeEffect(root, keys, timing, 'replace', pseudo);
      e[MOTION].cssEase = ease;
      e[MOTION].rest = easing(ease) || EASINGS.ease;
      const a = new CSSAnimation(e, s.doc === G.document ? timeline : s.doc.timeline), st = a[MOTION];
      group ??= st.seq;
      Object.assign(st, { kind: 'css', name: wanted, cssTiming: timing, css: cyclic(plays, index) === 'paused', target: root, group, index, transitionPseudo: pseudo });
      s.made.push(a);
      if (st.css) {
        st.hold = 0; st.start = null; st.paused = true;
        requestPlayback(a);
        animChanged(a, st);
      } else a.play();
    });
  };
  const setUp = (s, now) => {
    const names = new Set([...s.old.keys(), ...now.keys()]);
    s.classes = new Map();
    for (const name of names) s.classes.set(name, (now.get(name) || s.old.get(name)).classes);
    tellClasses(s, true);
    for (const name of names) {
      const a = s.old.get(name), b = now.get(name);
      const box = r => ({ transform: `matrix(1, 0, 0, 1, ${r.x}, ${r.y})`, width: `${r.width}px`, height: `${r.height}px` });
      if (a && b) animate(s, 'group', name, [box(a), box(b)]);
      if (a) animate(s, 'old', name, [{ opacity: 1 }, { opacity: 0 }]);
      if (b) animate(s, 'new', name, [{ opacity: 0 }, { opacity: 1 }]);
    }
  };
  // The document stops having this transition.
  const clear = t => {
    if (!isActive(t)) return;
    const { doc, types } = t[VT];
    drop(t[VT]);
    tellClasses(t[VT], false);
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
    if (s.phase !== 'done') {
      const old = capture(s.doc);
      if (!old) skipFor(t, 'InvalidStateError', 'Transition was aborted because of invalid state');
      else { s.old = old; s.phase = 'update-callback-called'; }
    }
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
    const now = capture(s.doc);
    if (!now) { skipFor(t, 'InvalidStateError', 'Transition was aborted because of invalid state'); return; }
    s.phase = 'animating';
    setUp(s, now);
    s.ready.resolve();
    // Active until nothing on the pseudo-elements is still to finish, which is
    // first asked after the page has had a frame to add its own.
    const after = frames => K.nextFrame(() => {
      if (s.phase === 'done') return;
      if (frames > 1 || animationsOf(s).some(a => {
        const state = animPlayState(a[MOTION]);
        return a[MOTION].pending || state === 'running' || state === 'paused';
      })) { after(frames - 1); return; }
      // Finish events and promises come before the transition's.
      setTimeout(() => {
        if (s.phase === 'done') return;
        clear(t);
        s.phase = 'done';
        s.finished.resolve();
      }, 0);
    });
    after(2);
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
      hide(t, VT, { doc: this, callback, types: typeSet, old: new Map(), classes: new Map(), made: [], phase: 'pending-capture', called: false, updated: deferred(), ready: deferred(), finished: deferred() });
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
