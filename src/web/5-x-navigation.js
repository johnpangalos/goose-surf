// The location, history and navigation APIs use the same session history.
// Allocate entry objects and dispatch their events only for documents
// that have obtained the Navigation object.
(() => {
  const N = $.symbol('navigation state');
  const uuid = Crypto.prototype.randomUUID;
  const makeID = () => uuid.call(G.crypto);
  const target = C => Object.setPrototypeOf(new EventTarget(), C.prototype);
  const object = (C, data) => {
    const o = Object.create(C.prototype);
    hide(o,N,data);
    return o;
  };
  const navType = v => {
    if (!['push','replace','reload','traverse'].includes(v)) throw new TypeError('Invalid navigation type');
    return v;
  };
  // Serialize for storage once, before exposing a new entry or firing
  // navigate. A fresh value is produced for every getState() call.
  const snapshot = value => value === undefined ? undefined : wire(serialize(value, [], 'Navigation', true));
  const copy = data => data === undefined ? undefined : deserialize(unwire(data)).value;
  let nav, active, transition = null, activation;
  const initial = () => K.initialBlank;
  const enabled = () => !K.worker && !K.left && !initial() && !K.url.startsWith('data:') && K.may('same-origin');
  class NavigationHistoryEntry extends EventTarget {
    constructor() { illegal(); }
    get key() { return K.left ? '' : this[N].key; }
    get id() { return K.left ? '' : this[N].id; }
    get index() { return K.left ? -1 : hist.indexOf(this[N]); }
    get url() { return K.left ? '' : this[N].url; }
    get sameDocument() { return !K.left && !this[N].other; }
    getState() { return K.left ? undefined : copy(this[N].navState); }
  }
  const entry = h => {
    if (!h) return null;
    if (!h.object) {
      h.object = target(NavigationHistoryEntry);
      hide(h.object,N,h);
      if (!h.id) {
        h.key = h.key || makeID();
        h.id = makeID();
        const i = hist.indexOf(h);
        if (K.tabHistory && i >= 0) $.post('entryState', JSON.stringify({key:h.key, id:h.id, delta:i-histAt}));
      }
    }
    return h.object;
  };
  const current = () => enabled() ? entry(hist[histAt]) : null;
  const storeState = (state, h = hist[histAt]) => {
    h.navState = state;
    const i = hist.indexOf(h);
    if (K.tabHistory && i >= 0) $.post('entryState', JSON.stringify({navState:state ?? null, delta:i-histAt}));
  };
  class NavigationDestination {
    constructor() { illegal(); }
    get key() { return this[N].entry?.key ?? this[N].key; }
    get id() { return this[N].entry?.id ?? this[N].id; }
    get index() { return this[N].entry?.index ?? -1; }
    get url() { return this[N].url; }
    get sameDocument() { return this[N].sameDocument; }
    getState() { return copy(this[N].state); }
  }
  class NavigationActivation {
    constructor() { illegal(); }
    get entry() { return this[N].entry; }
    get from() { return this[N].from; }
    get navigationType() { return this[N].type; }
  }
  class NavigationTransition {
    constructor() { illegal(); }
    get from() { return this[N].from; }
    get to() { return this[N].event.destination; }
    get navigationType() { return this[N].type; }
    get finished() { return this[N].transitionDone.promise; }
    get committed() { return this[N].transitionCommit.promise; }
  }
  class NavigationCurrentEntryChangeEvent extends Event {
    constructor(type, init) {
      super(type, init);
      if (!(init?.from instanceof NavigationHistoryEntry)) throw new TypeError('Expected a NavigationHistoryEntry');
      hide(this,N,{from:init.from, type:init.navigationType == null ? null : navType(init.navigationType)});
    }
    get from() { return this[N].from; }
    get navigationType() { return this[N].type; }
  }
  const precommitJob = controller => {
    const job=controller[N];
    if (!job || job !== active || !job.precommitting || K.left)
      fail('InvalidStateError','The navigation is no longer waiting to commit');
    return job;
  };
  class NavigationPrecommitController {
    constructor() { illegal(); }
    addHandler(handler) {
      const job=precommitJob(this);
      if (typeof handler !== 'function') throw new TypeError('Expected an intercept handler');
      job.handlers.push(handler);
    }
    redirect(input, options) {
      need(1,arguments,"'redirect' on 'NavigationPrecommitController'");
      const job=precommitJob(this);
      if (job.type !== 'push' && job.type !== 'replace')
        fail('InvalidStateError','Cannot redirect this navigation');
      let url;
      try { url=new URL(str(input),K.baseURL()).href; } catch { fail('SyntaxError','Invalid navigation URL'); }
      historyURL(url,'redirect');
      const history=options?.history ?? 'auto';
      if (!['auto','push','replace'].includes(history)) throw new TypeError('Invalid history behavior');
      const event=job.event[N], dest=event.destination[N];
      if (job.observer && options?.state !== undefined) dest.state=job.navState=snapshot(options.state);
      if (options?.info !== undefined) event.info=job.info=options.info;
      if (history !== 'auto') event.navigationType=job.type=history;
      dest.url=job.url=url;
      job.fragment=url.includes('#') && url.split('#')[0]===K.url.split('#')[0];
    }
  }
  class NavigateEvent extends Event {
    constructor(type, init) {
      super(type,init);
      if (!(init?.destination instanceof NavigationDestination) || !isAbortSignal(init.signal))
        throw new TypeError('A destination and signal are required');
      hide(this,N,{
        navigationType:navType(init.navigationType === undefined ? 'push' : init.navigationType),
        destination:init.destination, canIntercept:!!init.canIntercept, userInitiated:!!init.userInitiated,
        hashChange:!!init.hashChange, signal:init.signal, formData:init.formData ?? null,
        downloadRequest:init.downloadRequest == null ? null : str(init.downloadRequest),
        info:init.info, hasUAVisualTransition:!!init.hasUAVisualTransition, sourceElement:init.sourceElement ?? null
      });
    }
    intercept(options) {
      const job = this[N].job;
      if (K.left || this.defaultPrevented) fail('InvalidStateError','The navigation was canceled');
      if (!this.isTrusted) fail('SecurityError','Cannot intercept this event');
      if (!this.canIntercept) fail('SecurityError','This navigation cannot be intercepted');
      if (!job || !this[EV].dispatching) fail('InvalidStateError','The navigation event is no longer being dispatched');
      if (options?.handler !== undefined && typeof options.handler !== 'function') throw new TypeError('Expected an intercept handler');
      if (options?.precommitHandler !== undefined) {
        if (typeof options.precommitHandler !== 'function') throw new TypeError('Expected a precommit handler');
        if (!this.cancelable) fail('InvalidStateError','This navigation is not cancelable');
        job.precommit.push(options.precommitHandler);
      }
      for (const k of ['scroll','focusReset']) {
        if (options?.[k] !== undefined && !['after-transition','manual'].includes(options[k]))
          throw new TypeError('Invalid navigation option');
      }
      if (options?.handler) job.handlers.push(options.handler);
      job.intercepted = true;
      if (options?.scroll) job.scroll = options.scroll;
      if (options?.focusReset) job.focusReset = options.focusReset;
    }
    scroll() {
      const job = this[N].job;
      if (!this.isTrusted) fail('SecurityError','Cannot scroll for this event');
      if (!job || !job.intercepted || !job.committed || job.scrolled || job !== active)
        fail('InvalidStateError','The navigation is not waiting to scroll');
      scroll(job);
    }
  }
  for (const k of ['navigationType','destination','canIntercept','userInitiated','hashChange','signal','formData','downloadRequest','info','hasUAVisualTransition','sourceElement'])
    Object.defineProperty(NavigateEvent.prototype,k,{configurable:true,enumerable:true,get() { return this[N][k]; }});
  const deferred = () => {
    let resolve, reject;
    const promise = new Promise((ok,bad) => { resolve=ok; reject=bad; });
    promise.catch(() => {});
    return {promise,resolve,reject};
  };
  const method = fn => {
    const c=deferred(), f=deferred();
    const observer = {c,f};
    try { fn(observer); } catch (e) { c.reject(e); f.reject(e); }
    return {committed:c.promise,finished:f.promise};
  };
  const change = (from, type, defer = false) => {
    const event = new NavigationCurrentEntryChangeEvent('currententrychange',{from,navigationType:type});
    event[EV].deferCheckpoint = defer;
    fire(nav,event);
  };
  const abortError = () => new DOMException('Navigation was aborted','AbortError');
  const resetFocus = job => {
    if (!job.intercepted || !job.committed || job.focusReset === 'manual' || job.focusChanged) return;
    K.focus(autofocused(document) || null, {preventScroll:true});
  };
  const failJob = (job, reason, abort) => {
    if (job !== active) return;
    if (!abort) resetFocus(job);
    if (active !== job) return;
    active = null;
    if (abort && job.event[EV].dispatching) job.event[EV].prevented = true;
    job.controller.abort(reason);
    job.observer?.c.reject(reason);
    job.observer?.f.reject(reason);
    job.transitionCommit?.reject(reason);
    const at = errorPlace(reason);
    fire(nav,new ErrorEvent('navigateerror',{error:reason,message:String(reason),
      filename:at[0] || job.startURL,lineno:at[1],colno:at[2]}));
    if (transition?.[N] === job) transition=null;
    job.transitionDone?.reject(reason);
  };
  const scroll = job => {
    job.scrolled = true;
    if (job.to && job.to.restoration === 'auto') {
      K.scroll(document,job.to.x,job.to.y);
      return;
    }
    K.revealFragment(updateFragmentTarget(job.url), job.intercepted);
  };
  const success = job => {
    if (active !== job || K.left) return;
    resetFocus(job);
    if (active !== job) return;
    if (job.intercepted && !job.scrolled && job.scroll !== 'manual' &&
        !(job.to && job.scrolledDuringNavigation)) scroll(job);
    active = null;
    job.observer?.f.resolve(job.committed);
    fire(nav,new Event('navigatesuccess'));
    if (transition?.[N] === job) transition=null;
    job.transitionDone?.resolve();
  };
  const commit = job => {
    if (active !== job) return;
    job.precommitting = false;
    const {type, to, from, url, observer} = job;
    const old = K.url, previous = hist[histAt];
    const disposed = [];
    const changed = () => {
      job.committed = current();
      observer?.c.resolve(job.committed);
      job.transitionCommit?.resolve();
      // Resolve committed first, but finish dispatch and invoke all
      // intercept handlers before running its promise reactions.
      change(from,type,true);
      for (const h of disposed) if (h.object) fire(h.object,new Event('dispose'));
      if (active !== job) return;
      const promises=[];
      for (const handler of job.handlers) {
        try { promises.push(handler.call(undefined)); } catch (e) { promises.push(Promise.reject(e)); }
      }
      const done = promises.length === 1 ? Promise.resolve(promises[0]) : Promise.all(promises);
      done.then(() => success(job),reason => failJob(job,reason,false));
      if (to) $.checkpoint();
    };
    if (type === 'traverse') traverseHistory(hist.indexOf(to)-histAt,changed,job.intercepted,job.position);
    else {
      if (type === 'reload') storeState(job.navState);
      else {
        const push = type === 'push';
        if (push) {
          disposed.push(...hist.slice(histAt+1));
          if (histAt >= 49) disposed.push(hist[0]);
        } else disposed.push(previous);
        // Native fragment navigations carry over the navigation state.
        // An explicit navigate() and classic history writes replace it.
        const state = job.fragment && !observer ? previous.navState : job.navState;
        writeHistory(url,job.classic ? job.state : null,push,state);
      }
      changed();
      if (active !== job) return;
      if (job.fragment && !job.classic) {
        if (!job.intercepted || !observer) fire(G,new PopStateEvent('popstate',{state:null}));
        if (!job.intercepted) scroll(job);
        if (!job.intercepted && old !== url) queueTask(() => fire(G,new HashChangeEvent('hashchange',{oldURL:old,newURL:url})));
      }
    }
  };
  const checkActive = () => {
    if (K.left || K.leaving || unloading) fail('InvalidStateError','The document is no longer active');
  };
  const start = job => {
    if (job.observer) checkActive();
    if (!enabled()) {
      // An initial or opaque document has no exposed navigation entries.
      // Its requests still run without events or observable completion.
      if (K.left) fail('InvalidStateError','The document is no longer active');
      if (job.frameRequest) return true;
      if (job.download) $.post('download',JSON.stringify(job.download));
      else if (job.to) traverseHistory(hist.indexOf(job.to)-histAt);
      else if (job.classic) writeHistory(job.url,job.state,job.type==='push');
      else if (job.fragment) {
        const oldURL = K.url;
        writeHistory(job.url, null, !initial() && job.type==='push');
        K.revealFragment(updateFragmentTarget(job.url));
        if (oldURL !== job.url) queueTask(() => fire(G,new HashChangeEvent('hashchange',{oldURL,newURL:job.url})));
      }
      else if (job.type==='reload') {
        // Reloading an empty lazy frame must not race the pending src.
        if (!initial() || !K.frameParent?.lazyFrame(K.framePlace)) $.post('reload','{}');
      }
      else loadDocument(job.url,job.request);
      return;
    }
    // A navigateerror listener can start another navigation synchronously.
    while (active) failJob(active,abortError(),true);
    active = job;
    const {type,url,to} = job;
    job.startURL=K.url;
    job.precommit=[];
    job.from=current();
    job.handlers=[];
    job.controller=new AbortController();
    const destinationEntry=to ? entry(to) : null;
    if (type==='reload' && !job.hasState || job.fragment && !job.observer || to) job.navState=(to || hist[histAt]).navState;
    const sameDocument=!!((to && !to.other) || job.classic || job.fragment);
    const destination=object(NavigationDestination,{
      url,sameDocument,key:destinationEntry?.key || '',id:destinationEntry?.id || '',
      entry:destinationEntry,state:job.navState
    });
    let canIntercept=!to?.other;
    try { historyURL(url,'navigate'); } catch { canIntercept=false; }
    const e=new NavigateEvent('navigate',{
      cancelable:!to || (!to.other && !K.inFrame),navigationType:type,destination,canIntercept,userInitiated:job.user,
      hashChange:!!job.fragment || !!to && !!url && K.url!==url && K.url.split('#')[0]===url.split('#')[0],
      signal:job.controller.signal,info:job.info,sourceElement:job.source,formData:job.formData,
      downloadRequest:job.download?.name
    });
    e[N].job=job;
    job.event=e;
    if (!fire(nav,e) || K.left) { failJob(job,abortError(),true); return false; }
    if (job !== active) return false;
    if (job.intercepted) {
      job.transitionDone=deferred();
      job.transitionCommit=deferred();
      transition=object(NavigationTransition,job);
      if (job.precommit.length) {
        job.precommitting=true;
        const controller=object(NavigationPrecommitController,job);
        const waiting=[];
        for (const handler of job.precommit) {
          try { waiting.push(handler.call(undefined,controller)); }
          catch (e) { waiting.push(Promise.reject(e)); }
        }
        Promise.all(waiting).then(() => commit(job),reason => failJob(job,reason,false));
        return;
      }
    } else if (job.download) {
      $.post('download',JSON.stringify(job.download));
      failJob(job,abortError(),true);
      return;
    } else if (!sameDocument) {
      if (to || job.frameRequest) return true;
      else if (type==='reload') { if (K.beforeUnload()) $.post('reload','{}'); }
      else loadDocument(url,job.request);
      return;
    }
    commit(job);
  };
  // Calls targeting the same pending traversal get distinct result
  // objects sharing one pair of promises.
  const pending = new Map();
  let traversalNumber = 0;
  const traverse = (to,options) => {
    const queued = pending.get(to);
    if (queued) return {...queued.result};
    const result = method(observer => {
      checkActive();
      if (!to || !enabled()) fail('InvalidStateError','No entry to traverse to');
      if (to === hist[histAt]) { observer.c.resolve(current()); observer.f.resolve(current()); return; }
      const info = options?.info;
      const request = ++traversalNumber;
      const reentrant = active?.to === to && active.event[EV].dispatching;
      pending.set(to,{observer,info,request,reentrant});
      K.lookForSwap();
      if (K.tabHistory) $.post('history',JSON.stringify({delta:hist.indexOf(to)-histAt,request}));
      else setTimeout(() => {
        const i = hist.indexOf(to);
        K.pendingTraversal(request,i < 0 ? null : to,i);
      },0);
    });
    const job = pending.get(to);
    if (job) job.result = result;
    return result;
  };
  K.pendingTraversal = (request,to,position,reason) => {
    for (const [target,job] of pending) {
      if (job.request !== request) continue;
      pending.delete(target);
      const {observer,info} = job;
      if (reason || target !== to) {
        const e = reason === 'SecurityError' ? new DOMException('The frame cannot navigate its parent','SecurityError') : abortError();
        observer.c.reject(e);
        observer.f.reject(e);
        return false;
      }
      if (to === hist[histAt]) {
        // A traversal requested from its own navigate listener cannot
        // traverse the target again. Independent queued callers may
        // instead find that a previous traversal already got there.
        if (job.reentrant) {
          const e = new DOMException('Already traversing this entry','InvalidStateError');
          observer.c.reject(e);
          observer.f.reject(e);
        } else {
          observer.c.resolve(current());
          observer.f.resolve(current());
        }
        return true;
      }
      return start({type:'traverse',url:to.url,to,info,observer,position}) !== false;
    }
    return false;
  };
  K.cancelTraversals = () => {
    if (active?.event[EV].dispatching) active.event[EV].prevented = true;
    else if (active?.committed && active.intercepted) failJob(active,abortError(),true);
    for (const {observer} of pending.values()) {
      const e = abortError();
      observer.c.reject(e);
      observer.f.reject(e);
    }
    pending.clear();
  };
  // Only a committed response can supply an activation, and only the
  // host knows whether a redirect crossed an origin along the way.
  K.swap = data => {
    if (data?.dropped) { vtDropped(); return false; }
    if (K.left) return false;
    const t = data && data.smooth && data.type !== 'reload' && !heldBack() ? vtLeave() : null;
    if (!hasWinListener('pageswap')) return !!t;
    let activation = null;
    if (data && current()) {
      const {type,url,delta} = data;
      const from = current();
      const dest = type === 'reload' ? from : type === 'traverse' ?
        entry(hist[histAt + delta]) : entry({url, other:true, key:type === 'replace' ? from.key : undefined});
      if (dest) activation = object(NavigationActivation,{type,from,entry:dest});
    }
    fire(G,new PageSwapEvent('pageswap',{activation, viewTransition:t}));
    // Is there something for the host to wait for?
    return !!t && vtRunning.get(t[TRANSITION].root) === t;
  };
  class Navigation extends EventTarget {
    constructor() { illegal(); }
    get currentEntry() { return current(); }
    entries() { return enabled() ? hist.map(entry) : []; }
    get canGoBack() { return enabled() && histAt > 0; }
    get canGoForward() { return enabled() && histAt + 1 < hist.length; }
    get transition() { return transition; }
    get activation() { return activation; }
    updateCurrentEntry(options) {
      if (!options || !('state' in options)) throw new TypeError('A state is required');
      const from=current();
      if (!from) fail('InvalidStateError','No current entry');
      const data=snapshot(options.state);
      if (!current()) fail('InvalidStateError','No current entry');
      storeState(data,from[N]);
      change(from,null);
    }
    navigate(input,options) {
      need(1,arguments,"'navigate' on 'Navigation'");
      return method(observer => {
        let url;
        try { url=new URL(str(input),K.baseURL()).href; } catch { fail('SyntaxError','Invalid navigation URL'); }
        const history=options?.history ?? 'auto';
        if (!['auto','push','replace'].includes(history)) throw new TypeError('Invalid history behavior');
        if (initial() && history==='push') fail('NotSupportedError','The initial document must be replaced');
        // The API rejects script URLs even when ordinary Location
        // navigation could evaluate one. A web page cannot load a local file.
        if (url.startsWith('javascript:')) fail('NotSupportedError','Cannot navigate to a javascript: URL');
        if (url.startsWith('file:') && !K.url.startsWith('file:') && enabled()) throw abortError();
        const replace=initial() || history==='replace' || history==='auto' && (url===K.url || !K.loadComplete);
        const fragment=url.includes('#') && url.split('#')[0]===K.url.split('#')[0];
        start({type:replace?'replace':'push',url,fragment,observer,info:options?.info,
          navState:snapshot(options?.state),request:{replace}});
      });
    }
    reload(options) {
      return method(observer => {
        const state = options?.state;
        start({type:'reload',url:K.url,observer,info:options?.info,
          hasState:state!==undefined,navState:snapshot(state)});
      });
    }
    traverseTo(key,options) {
      need(1,arguments,"'traverseTo' on 'Navigation'");
      key=str(key);
      return traverse(hist.find(h => h.key===key), options);
    }
    back(options) { return traverse(hist[histAt-1],options); }
    forward(options) { return traverse(hist[histAt+1],options); }
  }
  for (const cls of [Navigation,NavigationPrecommitController,NavigationHistoryEntry,NavigationDestination,NavigationActivation,NavigationTransition,NavigationCurrentEntryChangeEvent,NavigateEvent])
    tag(cls,cls.name);
  onHandlers(Navigation.prototype,['navigate','navigatesuccess','navigateerror','currententrychange']);
  onHandlers(NavigationHistoryEntry.prototype,['dispose']);
  getter('navigation',() => {
    if (!nav) {
      nav=target(Navigation);
      K.navigate=start;
      K.abortNavigation=() => { if (active) failJob(active,abortError(),true); };
      K.navigationFocus=() => { if (active?.intercepted) active.focusChanged=true; };
      K.navigationScroll=() => { if (active) active.scrolledDuringNavigation=true; };
      K.refreshActivation=() => {
        activation=enabled() ? object(NavigationActivation,{
          entry:entry(K.activationEntry), from:entry(K.activationFrom), type:K.activationType
        }) : null;
      };
      K.refreshActivation();
    }
    return nav;
  });
})();
