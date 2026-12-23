// Service worker identity and events are local to each realm. The host owns
// registration lifetime, scope selection and the worker's separate engine.
{
  const SW = $.symbol('service worker'), REG = $.symbol('registration');
  let registrations, container;
  const host = async info => {
    const result = await K.hostAsk('service',info);
    if (result?.error) {
      if (result.name && result.name !== 'TypeError') fail(result.name,result.error);
      throw new TypeError(result.error);
    }
    return result;
  };
  const clean = (path,base) => {
    const u = new URL(path,base);
    u.hash = '';
    return u.href;
  };
  const send = (target, message, options) => {
    const data = wire(serialize(message,transferOf(options),"'postMessage'"));
    if (K.inServiceWorker) $.post('service',JSON.stringify({type:'message',id:target.id,data}));
    else $.post('serviceMessage',JSON.stringify({id:target.id,scope:target.scope,data}));
  };
  class ServiceWorker extends EventTarget {
    constructor(key,info) {
      super();
      if (key !== SW) throw new TypeError('Illegal constructor');
      hide(this,SW,info);
    }
    get state() { return this[SW].state; }
    get scriptURL() { return this[SW].url; }
    postMessage(message,options) {
      need(1,arguments,"'postMessage' on 'ServiceWorker'");
      if (this.state === 'redundant') return;
      send(this[SW],message,options);
    }
  }
  onHandlers(ServiceWorker.prototype,['statechange','error']);
  tag(ServiceWorker,'ServiceWorker');
  class ServiceWorkerRegistration extends EventTarget {
    constructor(key,info) {
      super();
      if (key !== REG) throw new TypeError('Illegal constructor');
      hide(this,REG,{id:info.id,scope:info.scope});
    }
    get scope() { return this[REG].scope; }
    get installing() { return this[REG].installing; }
    get waiting() { return this[REG].waiting; }
    get active() { return this[REG].active; }
    get updateViaCache() { return this[REG].updateViaCache; }
    get navigationPreload() { const r = this[REG]; if (!r) throw new TypeError('Illegal invocation'); return r.preload ||= new NavigationPreloadManager(REG,this); }
    get cookies() { const r = this[REG]; if (!r) throw new TypeError('Illegal invocation'); return r.cookies ||= K.makeCookieStoreManager(); }
    unregister() { return host({action:'unregister',scope:this.scope,registrationId:this[REG].id}); }
    async update() { return remember(await host({action:'update',scope:this.scope,registrationId:this[REG].id})); }
  }
  const PRELOAD = $.symbol('navigation preload');
  const preload = (manager,set) => {
    const reg = manager?.[PRELOAD];
    if (!reg) throw new TypeError('Illegal invocation');
    return host({action:'preload',scope:reg.scope,registrationId:reg[REG].id,set});
  };
  class NavigationPreloadManager {
    constructor(key,reg) {
      if (key !== REG) throw new TypeError('Illegal constructor');
      hide(this,PRELOAD,reg);
    }
    async enable() { await preload(this,{enabled:true}); }
    async disable() { await preload(this,{enabled:false}); }
    async setHeaderValue(value) {
      if (!this?.[PRELOAD]) throw new TypeError('Illegal invocation');
      need(1,arguments,"'setHeaderValue' on 'NavigationPreloadManager'");
      const headerValue = byteString(value);
      if (/^[\t ]|[\t ]$|[\0\r\n]/.test(headerValue)) throw new TypeError('The value is not a valid header value.');
      await preload(this,{headerValue});
    }
    async getState() { return await preload(this); }
  }
  tag(NavigationPreloadManager,'NavigationPreloadManager');
  onHandlers(ServiceWorkerRegistration.prototype,['updatefound']);
  tag(ServiceWorkerRegistration,'ServiceWorkerRegistration');
  const workerFor = (reg, info) => {
    if (!info) return null;
    return [reg.installing,reg.waiting,reg.active].find(w=>w && w[SW].id === info.id) || new ServiceWorker(SW,info);
  };
  const remember = info => {
    if (!info) return undefined;
    registrations ??= new Map();
    let reg = registrations.get(info.id);
    if (!reg) {
      reg = new ServiceWorkerRegistration(REG,info);
      registrations.set(info.id,reg);
    }
    const previous = [reg.installing,reg.waiting,reg.active];
    const slots = ['installing','waiting','active'];
    const next = slots.map(stage=>workerFor(reg,info[stage]));
    const changed = [];
    for (const w of previous) if (w && !next.includes(w)) {
      w[SW].state = 'redundant';
      changed.push(w);
    }
    for (let i=0;i<slots.length;i++) {
      const stage = slots[i], worker = next[i];
      reg[REG][stage] = worker;
      if (worker && worker.state !== info[stage].state) {
        worker[SW].state = info[stage].state;
        changed.push(worker);
      }
    }
    reg[REG].updateViaCache = info.updateViaCache;
    if (reg.installing && reg.installing !== previous[0]) setTimeout(()=>fire(reg,new Event('updatefound')),0);
    for (const worker of changed) fire(worker,new Event('statechange'));
    if (!reg.installing && !reg.waiting && !reg.active) registrations.delete(info.id);
    return reg;
  };
  let controlled, ready;
  const checkReady = reg => {
    if (ready && reg?.active?.state === 'activated' && K.url.startsWith(reg.scope)) ready.resolve(reg);
  };
  let messagesEnabled = false, queued;
  const enableMessages = () => {
    messagesEnabled = true;
    if (queued) {
      for (const message of queued) queueTask(message);
      queued = null;
    }
  };
  K.startWorkerMessages = enableMessages;
  class ServiceWorkerContainer extends EventTarget {
    constructor(key) { super(); if (key !== SW) throw new TypeError('Illegal constructor'); }
    get controller() { return controlled || null; }
    get ready() {
      if (!ready) {
        ready = pledge();
        this.getRegistration().then(checkReady,()=>{});
      }
      return ready.promise;
    }
    async register(scriptURL,options = {}) {
      need(1,arguments,"'register' on 'ServiceWorkerContainer'");
      const url = clean(trustedString('TrustedScriptURL', scriptURL, 'ServiceWorkerContainer register'),K.baseURL());
      const scope = options?.scope === undefined ? clean('./',url) : clean(options.scope,K.baseURL());
      const type = options?.type ?? 'classic';
      if (type !== 'classic' && type !== 'module') throw new TypeError('Invalid worker type');
      const updateViaCache = options?.updateViaCache ?? 'imports';
      if (!['all','imports','none'].includes(updateViaCache)) throw new TypeError('Invalid updateViaCache');
      if (!requestAllowed('worker', url)) fail('SecurityError', `Failed to register a ServiceWorker: the script at '${url}' violates the document's Content Security Policy.`);
      return remember(await host({action:'register',url,scope,module:type === 'module',updateViaCache}));
    }
    async getRegistration(url = '') {
      return remember(await host({action:'get',url:clean(url,K.baseURL())}));
    }
    async getRegistrations() { return (await host({action:'list'})).map(remember); }
    startMessages() { enableMessages(); }
  }
  onHandlers(ServiceWorkerContainer.prototype,['message','messageerror','controllerchange']);
  const handler = Object.getOwnPropertyDescriptor(ServiceWorkerContainer.prototype,'onmessage');
  Object.defineProperty(ServiceWorkerContainer.prototype,'onmessage',{
    set(value) { handler.set.call(this,value); if (value != null) enableMessages(); }
  });
  tag(ServiceWorkerContainer,'ServiceWorkerContainer');
  const serviceWorker = () => container ??= new ServiceWorkerContainer(SW);
  getters(Navigator.prototype,{serviceWorker});
  K.serviceClient = info => {
    if (!G.isSecureContext) {
      delete Navigator.prototype.serviceWorker;
      for (const name of ['ServiceWorker','ServiceWorkerContainer','ServiceWorkerRegistration','NavigationPreloadManager']) delete G[name];
    }
    if (info) controlled = remember(info).active;
  };
  K.serviceEvent = m => {
    const reg = remember(m.registration);
    if (m.type === 'message') {
      const source = workerFor(reg,m.source);
      const message = () => deliver(serviceWorker(),unwire(m.data),{origin:G.origin,source});
      if (messagesEnabled || K.parsed) queueTask(message);
      else (queued ??= []).push(message);
    } else if (m.type === 'state') {
      if (m.control) {
        controlled = reg.active;
        fire(serviceWorker(),new Event('controllerchange'));
      }
      checkReady(reg);
    }
  };

  K.serviceGlobal = (info,WorkerGlobalScope) => {
    K.inServiceWorker = true;
    delete URL.createObjectURL;
    delete URL.revokeObjectURL;
    const reg = remember(info);
    const post = data => $.post('service',JSON.stringify(data));
    const WAIT = $.symbol('lifetime');
    class ExtendableEvent extends Event {
      waitUntil(promise) {
        const state = this[WAIT];
        if (!state) fail('InvalidStateError','Event has finished dispatching');
        // One extra microtask lets reactions to the same promise extend
        // the event. Rejection still waits for every other extension.
        const finish = rejected => queueMicrotask(()=>{
          if (rejected) state.failed = true;
          if (!--state.count && !state.dispatch) {
            this[WAIT] = null;
            state.resolve();
          }
        });
        state.count++;
        Promise.resolve(promise).then(()=>finish(false),()=>finish(true));
      }
    }
    tag(ExtendableEvent,'ExtendableEvent');
    class ExtendableMessageEvent extends ExtendableEvent {
      constructor(type,init = {}) {
        super(type,init);
        this.data = init.data ?? null;
        this.origin = init.origin || '';
        this.lastEventId = init.lastEventId || '';
        this.source = init.source || null;
        this.ports = Object.freeze([...(init.ports || [])]);
      }
    }
    tag(ExtendableMessageEvent,'ExtendableMessageEvent');
    class FetchEvent extends ExtendableEvent {
      constructor(type,init) {
        super(type,init);
        if (!(init?.request instanceof Request)) throw new TypeError('A request is required');
        this.request = init.request;
        this.clientId = init.clientId || '';
        this.resultingClientId = init.resultingClientId || '';
        this.preloadResponse = Promise.resolve(init.preloadResponse);
        hide(this,'_handled',pledge());
        this.handled = this._handled.promise;
        this.handled.catch(()=>{});
      }
      respondWith(value) {
        if (!this[WAIT]?.dispatch || this._responded) fail('InvalidStateError','Fetch event is no longer available');
        this.stopImmediatePropagation();
        this._responded = Promise.resolve(value);
        this.waitUntil(this._responded);
      }
    }
    tag(FetchEvent,'FetchEvent');
    class Client {
      constructor(info) { Object.assign(this,info); }
      postMessage(message,options) { send(this,message,options); }
    }
    class WindowClient extends Client {
      async focus() {
        if (!this.focused) fail('InvalidAccessError','Focusing a window requires user activation');
        return this;
      }
    }
    tag(Client,'Client'); tag(WindowClient,'WindowClient');
    const pending = new Map();
    let sequence = 0;
    class Clients {
      claim() { post({type:'claim'}); return Promise.resolve(); }
      async get(id) { return (await this.matchAll({includeUncontrolled:true,type:'all'})).find(c=>c.id === id); }
      matchAll(options = {}) {
        if (options.type && !['window','sharedworker','all'].includes(options.type)) return Promise.resolve([]);
        const waiter = pledge(), id = ++sequence;
        pending.set(id,waiter);
        post({type:'clients',id,all:!!options.includeUncontrolled,kind:options.type || 'window'});
        return waiter.promise;
      }
    }
    tag(Clients,'Clients');
    const ECE = new WeakMap();
    class ExtendableCookieChangeEvent extends ExtendableEvent {
      constructor(type, eventInitDict = {}) {
        need(1, arguments, "'ExtendableCookieChangeEvent'");
        super(type, eventInitDict);
        const d = eventInitDict && typeof eventInitDict === 'object' ? eventInitDict : {};
        ECE.set(this, {
          changed: Object.freeze(d.changed ? [...d.changed] : []),
          deleted: Object.freeze(d.deleted ? [...d.deleted] : []),
        });
      }
      get changed() { const s = ECE.get(this); if (!s) throw new TypeError('Illegal invocation'); return s.changed; }
      get deleted() { const s = ECE.get(this); if (!s) throw new TypeError('Illegal invocation'); return s.deleted; }
    }
    tag(ExtendableCookieChangeEvent, 'ExtendableCookieChangeEvent');
    delete G.CookieChangeEvent;
    if (G.CookieStore) delete G.CookieStore.prototype.onchange;
    class ServiceWorkerGlobalScope extends WorkerGlobalScope {}
    tag(ServiceWorkerGlobalScope,'ServiceWorkerGlobalScope');
    if (G.cookieStore) {
      const cs = G.cookieStore;
      delete G.cookieStore;
      Object.defineProperty(ServiceWorkerGlobalScope.prototype, 'cookieStore', Object.getOwnPropertyDescriptor({ get cookieStore() { if (!(this instanceof ServiceWorkerGlobalScope)) throw new TypeError('Illegal invocation'); return cs; } }, 'cookieStore'));
    }
    onHandlers(ServiceWorkerGlobalScope.prototype,['install','activate','fetch','message','messageerror','cookiechange']);
    Object.setPrototypeOf(G,ServiceWorkerGlobalScope.prototype);
    delete G.DedicatedWorkerGlobalScope;
    const current = [reg.installing,reg.waiting,reg.active].find(w=>w && w[SW].id === info.selfId);
    expose('registration',reg); expose('serviceWorker',current);
    expose('clients',new Clients());
    expose('skipWaiting',()=>{ post({type:'skip'}); return Promise.resolve(); });
    let busy = 0;
    const dispatchWork = async ev => {
      const state = hide(ev,WAIT,{dispatch:true,count:0,failed:false});
      fire(G,ev);
      state.dispatch = false;
      if (!state.count) ev[WAIT] = null;
      else {
        if (++busy === 1) post({type:'busy',busy:true});
        await new Promise(resolve=>{state.resolve=resolve;});
        if (--busy === 0) post({type:'busy',busy:false});
      }
      if (state.failed) throw new TypeError('Service worker event promise rejected');
    };
    const readers = new Map();
    const pull = async id => {
      const state = readers.get(id);
      if (!state) return {error:true};
      if (!state.bytes) {
        const {value,done} = await state.reader.read();
        if (done) { readers.delete(id); return {done:true}; }
        if (!(value instanceof Uint8Array)) throw new TypeError('Expected a byte stream');
        state.bytes = value;
        state.offset = 0;
      }
      const chunk = pack(state.bytes.subarray(state.offset,state.offset+65536));
      state.offset += chunk.length;
      if (state.offset >= state.bytes.length) state.bytes = null;
      return {chunk};
    };
    // Navigation preloads that the host has yet to answer.
    const preloads = new Map();
    const preloaded = (url,r) => {
      url = url.split('#')[0];
      // As fetch() shows a redirect that it doesn't follow; respondWith()
      // hands the real one back to the navigation.
      if ([301,302,303,307,308].includes(r.status)) return newResponse({type:'opaqueredirect',status:0,url,redirect:{status:r.status,statusText:r.statusText,headers:r.headers}},'immutable');
      return newResponse({type:'basic',url,status:r.status,statusText:r.statusText,headers:lowerHeaders(r.headers),
        body:NULL_BODY.includes(r.status) ? null : {bytes:r.body,stream:null,used:false}},'immutable');
    };
    const respond = async m => {
      let preloadResponse;
      if (m.preload) {
        const waiter = pledge();
        preloads.set(m.id,{waiter,url:m.url});
        preloadResponse = waiter.promise;
        preloadResponse.catch(()=>{});
      }
      const init = {method:m.method,headers:m.headers};
      if (m.body != null && !['GET','HEAD'].includes(m.method)) init.body = unpack(m.body);
      const request = new Request(m.url,init);
      const raw = request[BODY];
      raw.destination = ['fetch','xhr'].includes(m.kind) ? '' : m.kind === 'stylesheet' ? 'style' : m.kind;
      if (m.kind === 'document') {
        raw.mode = 'navigate';
        raw.navigation = m.navigation;
      }
      const ev = new FetchEvent('fetch',{request,clientId:m.clientId,resultingClientId:m.resultingClientId,preloadResponse,cancelable:true});
      dispatchWork(ev).catch(report);
      if (!ev._responded && !ev.defaultPrevented) { ev._handled.resolve(); return null; }
      let response;
      try { response = await ev._responded; } catch {}
      if (!(response instanceof Response) || response.type === 'error' || bodyBusy(response[BODY].body)) {
        ev._handled.reject(new TypeError('Service worker did not provide a usable response'));
        return {error:true};
      }
      ev._handled.resolve();
      if (response[BODY].redirect) return {...response[BODY].redirect,body:''};
      const body = response[BODY].body;
      const result = {status:response.status,statusText:response.statusText,headers:[...response.headers]};
      if (body?.stream) {
        readers.set(m.id,{reader:body.stream.getReader()});
        result.stream = true;
      } else result.body = await consume(body,b=>b);
      return result;
    };
    K.serviceEvent = async m => {
      if (m.type === 'fetch') {
        let response;
        try { response = await respond(m); } catch { response = {error:true}; }
        post({type:'response',id:m.id,response});
      } else if (m.type === 'preload') {
        const p = preloads.get(m.id);
        preloads.delete(m.id);
        if (m.response) p?.waiter.resolve(preloaded(p.url,m.response));
        else p?.waiter.reject(new TypeError('Failed to fetch'));
      } else if (m.type === 'pull') {
        let response;
        try { response = await pull(m.id); }
        catch {
          readers.get(m.id)?.reader.cancel().catch(()=>{});
          readers.delete(m.id);
          response = {error:true};
        }
        post({type:'response',id:m.id,response});
      } else if (m.type === 'cancel') {
        readers.get(m.id)?.reader.cancel().catch(()=>{});
        readers.delete(m.id);
      } else if (m.type === 'clients') {
        pending.get(m.id)?.resolve(m.clients.map(c=>c.type === 'window' ? new WindowClient(c) : new Client(c)));
        pending.delete(m.id);
      } else if (m.type === 'message') {
        const source = new WindowClient(m.client);
        let event;
        try {
          const message = deserialize(unwire(m.data));
          event = new ExtendableMessageEvent('message',{source,origin:G.origin,data:message.value,ports:message.ports});
        } catch { event = new ExtendableMessageEvent('messageerror',{source,origin:G.origin}); }
        await dispatchWork(event);
      } else if (m.type === 'install' || m.type === 'activate') {
        if (m.type === 'activate') {
          reg[REG].waiting = null;
          reg[REG].active = current;
          current[SW].state = 'activating';
        }
        try { await dispatchWork(new ExtendableEvent(m.type)); }
        catch {
          // A failed activation still finishes activating the installed worker.
          if (m.type === 'install') { post({type:'failed'}); return; }
        }
        const state = m.type === 'install' ? 'installed' : 'activated';
        if (state === 'installed') {
          reg[REG].installing = null;
          reg[REG].waiting = current;
        }
        current[SW].state = state;
        post({type:state});
      }
    };
  };
}
