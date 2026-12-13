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
  const copy = value => value === undefined ? undefined : structuredClone(value);
  let nav, active, transition = null, activation;
  const enabled = () => !K.worker && (!/^(?:about:blank|data:)/.test(K.url) || !!K.base) && K.may('same-origin');
  class NavigationHistoryEntry extends EventTarget {
    constructor() { illegal(); }
    get key() { return this[N].key; }
    get id() { return this[N].id; }
    get index() { return hist.indexOf(this[N]); }
    get url() { return this[N].url; }
    get sameDocument() { return true; }
    getState() { return copy(this[N].navState); }
  }
  const entry = h => {
    if (!h) return null;
    if (!h.object) {
      h.object = target(NavigationHistoryEntry);
      hide(h.object,N,h);
      h.key = h.key || makeID();
      h.id = makeID();
    }
    return h.object;
  };
  const current = () => enabled() ? entry(hist[histAt]) : null;
  class NavigationDestination {
    constructor() { illegal(); }
    get key() { return this[N].key; }
    get id() { return this[N].id; }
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
      if (job.observer && options?.state !== undefined) dest.state=job.navState=copy(options.state);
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
      if (!this.isTrusted || this.defaultPrevented) fail('SecurityError','Cannot intercept this event');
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
  const change = (from, type) => fire(nav,new NavigationCurrentEntryChangeEvent('currententrychange',{from,navigationType:type}));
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
    if (abort) job.controller.abort(reason);
    job.observer?.c.reject(reason);
    job.observer?.f.reject(reason);
    job.transitionCommit?.reject(reason);
    job.transitionDone?.reject(reason);
    const at = errorPlace(reason);
    fire(nav,new ErrorEvent('navigateerror',{error:reason,message:String(reason),
      filename:at[0] || job.startURL,lineno:at[1],colno:at[2]}));
    if (transition?.[N] === job) transition=null;
  };
  const scroll = job => {
    job.scrolled = true;
    if (job.to && job.to.restoration === 'auto') {
      K.scroll(document,job.to.x,job.to.y);
      return;
    }
    const {n,id} = updateFragmentTarget(job.url);
    if (n) K.reveal(n,{block:'start'});
    else if (job.intercepted || !id || /^top$/i.test(id)) K.scroll(document,0,0);
  };
  const success = job => {
    if (active !== job) return;
    resetFocus(job);
    if (active !== job) return;
    if (job.intercepted && !job.scrolled && job.scroll !== 'manual') scroll(job);
    active = null;
    fire(nav,new Event('navigatesuccess'));
    if (transition?.[N] === job) transition=null;
    job.observer?.f.resolve(job.committed);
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
      change(from,type);
      for (const h of disposed) if (h.object) fire(h.object,new Event('dispose'));
    };
    if (type === 'traverse') traverseHistory(hist.indexOf(to)-histAt,changed,job.intercepted);
    else {
      if (type === 'reload') previous.navState=job.navState;
      else {
        const push = type === 'push';
        if (push) {
          disposed.push(...hist.slice(histAt+1));
          if (histAt >= 49) disposed.push(hist[0]);
        } else disposed.push(previous);
        writeHistory(url,job.classic ? job.state : null,push);
        if (!push) hist[histAt].key=from.key;
        hist[histAt].navState=job.navState;
      }
      changed();
      if (active !== job) return;
      if (job.fragment && !job.classic) {
        if (!job.intercepted) fire(G,new PopStateEvent('popstate',{state:null}));
        if (!job.intercepted) scroll(job);
        if (old !== url) setTimeout(() => fire(G,new HashChangeEvent('hashchange',{oldURL:old,newURL:url})),0);
      }
    }
    if (active !== job) return;
    const promises=[];
    for (const handler of job.handlers) {
      try { promises.push(handler.call(undefined)); } catch (e) { promises.push(Promise.reject(e)); }
    }
    Promise.all(promises).then(() => success(job),reason => failJob(job,reason,false));
  };
  const start = job => {
    if (!enabled()) {
      if (job.observer) fail('InvalidStateError','Navigation is unavailable for this document');
      if (job.to) traverseHistory(hist.indexOf(job.to)-histAt);
      else if (job.classic) writeHistory(job.url,job.state,job.type==='push');
      else if (job.type==='reload') $.post('reload','{}');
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
    if (type==='reload' && !job.hasState || to) job.navState=(to || hist[histAt]).navState;
    const sameDocument=!!(to || job.classic || job.fragment);
    const destination=object(NavigationDestination,{
      url,sameDocument,key:destinationEntry?.key || '',id:destinationEntry?.id || '',
      entry:destinationEntry,state:job.navState
    });
    let canIntercept=true;
    try { historyURL(url,'navigate'); } catch { canIntercept=false; }
    const e=new NavigateEvent('navigate',{
      cancelable:true,navigationType:type,destination,canIntercept,userInitiated:job.user,
      hashChange:!!job.fragment || !!to && K.url!==url && K.url.split('#')[0]===url.split('#')[0],
      signal:job.controller.signal,info:job.info,sourceElement:job.source,formData:job.formData
    });
    e[N].job=job;
    job.event=e;
    if (!fire(nav,e)) { failJob(job,abortError(),true); return; }
    if (job !== active) return;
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
    } else if (!sameDocument) {
      if (type==='reload') $.post('reload','{}');
      else loadDocument(url,job.request);
      return;
    }
    commit(job);
  };
  const traverse = (to,options) => method(observer => {
    if (!to || !enabled()) fail('InvalidStateError','No entry to traverse to');
    if (to === hist[histAt]) { observer.c.resolve(current()); observer.f.resolve(current()); return; }
    setTimeout(() => {
      if (!hist.includes(to)) { const e=abortError(); observer.c.reject(e); observer.f.reject(e); return; }
      start({type:'traverse',url:to.url,to,info:options?.info,observer});
    },0);
  });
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
      hist[histAt].navState=copy(options.state);
      change(from,null);
    }
    navigate(input,options) {
      need(1,arguments,"'navigate' on 'Navigation'");
      return method(observer => {
        let url;
        try { url=new URL(str(input),K.baseURL()).href; } catch { fail('SyntaxError','Invalid navigation URL'); }
        const history=options?.history ?? 'auto';
        if (!['auto','push','replace'].includes(history)) throw new TypeError('Invalid history behavior');
        const replace=history==='replace' || history==='auto' && (url===K.url || K.readyState!=='complete');
        const fragment=url.includes('#') && url.split('#')[0]===K.url.split('#')[0];
        start({type:replace?'replace':'push',url,fragment,observer,info:options?.info,
          navState:copy(options?.state),request:{replace}});
      });
    }
    reload(options) {
      return method(observer=>start({type:'reload',url:K.url,observer,info:options?.info,
        hasState:options?.state!==undefined,navState:copy(options?.state)}));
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
      activation=enabled() ? object(NavigationActivation,{entry:current(),from:null,type:'push'}) : null;
    }
    return nav;
  });
})();
