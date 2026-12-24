// Registrations live in a browser context. Each version runs in a separate
// engine. Jobs for one scope wait for installation, not for activation.
import { Worker } from './worker.mjs';
import { javascriptMime } from './network.mjs';
import { newId } from './common.mjs';

const clientId = f => f.id + '.' + f.loaderId;
const focused = frame => {
  if (frame.page.tabBlurred) return false;
  for (let f = frame.page.focused; f; f = f.parent) if (f === frame) return true;
  return false;
};
const info = f => ({id:clientId(f), url:f.url, frameType:f.main ? (f.page.opener ? 'auxiliary' : 'top-level') : 'nested',
  type:'window', visibilityState:f.page.hidden ? 'hidden' : 'visible', focused:focused(f),
  lifecycleState:'active'});
const version = v => v ? {id:v.id,scope:v.reg.scope,url:v.url,state:v.state,module:v.module} : null;
const describe = r => ({id:r.id,scope:r.scope,updateViaCache:r.updateViaCache,
  installing:version(r.installing),waiting:version(r.waiting),active:version(r.active)});
const failure = (message, name = 'TypeError') => ({error:message,name});
const preloadDefaults = {enabled:false,headerValue:'true'};
const tell = (f, service) => f.engine?.fetched(-1,{service});
const expires = result => {
  const directive = result.headers.find(([k])=>k.toLowerCase()==='cache-control')?.[1] || '';
  if (/no-cache|no-store/i.test(directive)) return 0;
  const age = /(?:^|,)\s*max-age=(\d+)/i.exec(directive);
  return age ? Date.now() + 1000 * Number(age[1]) : 0;
};

export class ServiceWorkers {
  #context;
  #registrations = new Map(); // top-level site and scope URL -> registration
  #versions = new Map();
  #jobs = new Map();
  #closed = false;
  constructor(context) { this.#context = context; }
  #site(frame) { return frame.storageSite ?? this.#context.storageSite(frame.page); }
  *#clients({origin,storageSite}) {
    for (const w of this.#context.windows) for (const page of w.pages) for (const f of page.main.tree()) {
      if (f.engine && f.base && !f.closed && f.origin === origin && this.#site(f) === storageSite) yield f;
    }
  }
  #match(url,storageSite) {
    let best;
    for (const r of this.#registrations.values()) {
      if (r.storageSite === storageSite && url.startsWith(r.scope) && (!best || r.scope.length > best.scope.length)) best = r;
    }
    return best;
  }
  controllerFor(url,storageSite) { return this.#match(url,storageSite)?.active; }
  commit(frame) {
    const r = this.#match(frame.url,this.#site(frame));
    if (r?.active && r.origin === frame.origin) {
      frame.controller = r.active;
      this.#touch(r.active);
      return describe(r);
    }
  }
  leave(frame) {
    const r = frame.controller?.reg;
    if (!r) return;
    const old = frame.controller;
    frame.controller = undefined;
    this.#activate(r);
    this.#idle(old);
  }
  async request(frame, request) {
    let {action,url,scope,registrationId,module,updateViaCache} = request;
    if (frame.opaque || this.#closed) return failure('No access to service workers','SecurityError');
    const {origin,base} = frame;
    const storageSite = this.#site(frame);
    const key = JSON.stringify([storageSite,scope]);
    if (action === 'list') return [...this.#registrations.values()].filter(r => r.origin === origin && r.storageSite === storageSite).map(describe);
    if (action === 'get') {
      if (new URL(url).origin !== origin) return failure('Client URL must be same-origin','SecurityError');
      const r = this.#match(url,storageSite);
      return r ? describe(r) : null;
    }
    if (action === 'preload') {
      // An unregistered registration lives on while its worker does.
      let r = this.#registrations.get(key);
      if (r?.id !== registrationId) r = [...this.#versions.values()].find(v => v.reg.id === registrationId)?.reg;
      if (r && r.origin !== origin) r = undefined;
      if (!request.set) return r?.preload ?? preloadDefaults;
      if (!r?.active) return failure('The registration does not have an active worker','InvalidStateError');
      r.preload = {...(r.preload ?? preloadDefaults),...request.set};
      return {};
    }
    if (action === 'unregister' || action === 'update') {
      const r = this.#registrations.get(key);
      if (!r || r.origin !== origin || r.id !== registrationId)
        return action === 'unregister' ? false : failure('Registration is gone','InvalidStateError');
      if (action === 'unregister') {
        this.#registrations.delete(key);
        r.removed = true;
        this.#stop(r.installing);
        this.#stop(r.waiting);
        this.#activate(r);
        this.#notify(r);
        return true;
      }
      const latest = r.installing || r.waiting || r.active;
      if (!latest) return failure('Registration has no worker','InvalidStateError');
      ({url,module} = latest);
      updateViaCache = r.updateViaCache;
    } else if (action !== 'register') return failure('Unknown service worker operation');
    const script = new URL(url), root = new URL(scope);
    if (!/^https?:$/.test(script.protocol) || !/^https?:$/.test(root.protocol))
      return failure('Service workers require HTTP or HTTPS URLs');
    if (script.origin !== origin || root.origin !== origin ||
        (script.protocol !== 'https:' && !['localhost','127.0.0.1','[::1]'].includes(script.hostname)) ||
        script.username || script.password)
      return failure('Service workers require a secure same-origin script and scope','SecurityError');
    if (/%2f|%5c/i.test(script.pathname + root.pathname)) return failure('Invalid service worker path');
    while (this.#jobs.has(key)) {
      const job = this.#jobs.get(key);
      await job.done;
      if (job.reg.cleared) return failure('Registration cleared','AbortError');
    }
    if (this.#closed || frame.base !== base || frame.closed) return failure('Registration interrupted');
    const existing = this.#registrations.get(key);
    const latest = existing?.waiting || existing?.active;
    if (action === 'register' && latest && latest.url === url && latest.module === module &&
        existing.updateViaCache === updateViaCache) return describe(existing);
    const r = existing || {id:newId(),key,storageSite,scope,origin,imports:new Map()};
    const job = {reg:r};
    job.done = new Promise(resolve=>{job.resolve=resolve;});
    this.#jobs.set(key,job);
    const release = () => {
      if (this.#jobs.get(key) === job) this.#jobs.delete(key);
      job.resolve();
    };
    try { return await this.#register(frame,r,{url,module,updateViaCache},release); }
    finally { if (!r.installing) release(); }
  }
  async #register(frame,r,{url,module,updateViaCache},release) {
    const {origin,base,page} = frame;
    const latest = r.waiting || r.active;
    if (updateViaCache === 'all' && latest?.url === url && latest.module === module && latest.expires > Date.now()) {
      r.updateViaCache = updateViaCache;
      this.#notify(r);
      return describe(r);
    }
    const result = await page.network.load(frame,{kind:'worker',url,redirect:'error',bypassWorkers:true});
    if (r.cleared) return failure('Registration cleared','AbortError');
    if (this.#closed || r.removed || frame.closed || frame.base !== base) return failure('Registration interrupted');
    if (result.error || result.status < 200 || result.status >= 300 || result.url !== url)
      return failure('Service worker requires a successful JavaScript response');
    if (!javascriptMime(result.mime)) return failure('Unsupported service worker MIME type','SecurityError');
    const allowed = result.headers.find(([k])=>k.toLowerCase()==='service-worker-allowed')?.[1] ?? './';
    const limit = new URL(allowed,url);
    if (limit.origin !== origin || !new URL(r.scope).pathname.startsWith(limit.pathname))
      return failure('Service worker scope exceeds its allowed path','SecurityError');
    const text = page.network.text(frame,result,'worker');
    if (latest?.url === url && latest.module === module && latest.text === text) {
      r.updateViaCache = updateViaCache;
      latest.expires = expires(result);
      this.#notify(r);
      return describe(r);
    }
    const v = {reg:r,id:newId(),url,module,state:'installing',requests:new Map(),streams:new Set(),starting:0,sequence:0,release,
      text,expires:expires(result)};
    this.#versions.set(v.id,v);
    const registration = {...describe(r),installing:version(v),updateViaCache};
    if (!await this.#run(v,frame,registration) || this.#closed || r.removed) {
      this.#stop(v);
      if (r.cleared) return failure('Registration cleared','AbortError');
      return failure('Service worker script failed');
    }
    r.installing = v;
    r.updateViaCache = updateViaCache;
    this.#registrations.set(r.key,r);
    this.#notify(r);
    this.#send(v,{type:'install'});
    return describe(r);
  }
  // Keep the registration and source after the last client goes away.
  // An incoming message or navigation can recreate the global scope
  // without dispatching install or activate a second time.
  #run(v,frame,registration = describe(v.reg)) {
    if (v.running) {
      if (v.source && v.source.page.main.closed) v.source.page = frame.page;
      return v.running;
    }
    const r = v.reg;
    const {url,module,text} = v;
    v.source = {page:frame.page,origin:r.origin,storageSite:r.storageSite,site:url,url,charset:'UTF-8',id:frame.id,
      loaderId:frame.loaderId,serviceWorker:true,networkChanged() {},console(...args) { this.page.main.console(...args); }};
    const started = new Promise(resolve=>{ v.start = resolve; });
    const timer = setTimeout(()=>this.#failed(v),15000);
    v.running = started.then(ok=>{ clearTimeout(timer); return ok; });
    try {
      v.worker = new Worker(v.source,{url,text,module,service:{
        registration:{...registration,selfId:v.id},event:m=>this.#event(v,m),closed:()=>{ if (v.worker) this.#failed(v); },
        request:data=>this.request(v.source,data),
        importScript:async (url,load)=>{
          const cached = r.imports.get(url);
          if (registration.updateViaCache !== 'none' && cached?.expires > Date.now()) return cached.response;
          const response = await load();
          if (!response.error && response.status === 200) {
            if (r.imports.size >= 64) r.imports.delete(r.imports.keys().next().value);
            r.imports.set(url,{response,expires:expires(response)});
          }
          return response;
        }
      }});
    } catch (e) { this.#failed(v); throw e; }
    return v.running;
  }
  pageClosed(page) {
    for (const v of this.#versions.values()) if (v.worker) {
      const replacement = this.#clients(v.reg).next().value;
      if (replacement) {
        if (v.source.page === page) v.source.page = replacement.page;
      } else { this.#touch(v); this.#idle(v); }
    }
  }
  #idle(v) {
    if (v.idle || !v.worker || v.state !== 'activated' || v.requests.size || v.streams.size || v.starting || v.busy) return;
    if (this.#context.shared?.hasClient(v)) return;
    const client = this.#clients(v.reg).next().value;
    if (client) {
      // A caller can hold a registration for a scope outside its own URL.
      // Let out-of-scope clients finish their initial message exchange.
      for (const f of this.#clients(v.reg)) if (f.controller === v) return;
      v.idle = setTimeout(()=>this.#suspend(v),15000);
      return;
    }
    this.#suspend(v);
  }
  #suspend(v) {
    this.#touch(v);
    if (!v.worker || v.requests.size || v.streams.size || v.starting || v.busy || this.#context.shared?.hasClient(v)) return;
    for (const f of this.#clients(v.reg)) if (f.controller === v) return;
    const worker = v.worker;
    v.worker = v.running = v.source = null;
    worker.close();
  }
  #touch(v) { clearTimeout(v.idle); v.idle = null; }
  #send(v,service) { v.worker?.engine.fetched(-1,{service}); }
  #notify(r) {
    const registration = describe(r);
    for (const frame of this.#clients(r)) {
      let control = false;
      if (r.active && (frame.controller?.reg === r || r.active.claim && this.#match(frame.url,this.#site(frame)) === r)) {
        control = frame.controller !== r.active;
        frame.controller = r.active;
      } else if (!r.active && frame.controller?.reg === r) {
        frame.controller = undefined;
        control = true;
      }
      tell(frame,{type:'state',registration,control});
    }
  }
  #activate(r) {
    if (!r.waiting && !r.removed) return;
    if (r.active && !r.waiting?.skip) {
      for (const f of this.#clients(r)) if (f.controller === r.active) return;
      if (this.#context.shared?.hasClient(r.active)) return;
    }
    this.#stop(r.active);
    if (!r.removed) {
      r.active = r.waiting;
      r.waiting = null;
      r.active.state = 'activating';
      this.#send(r.active,{type:'activate'});
    }
    this.#notify(r);
  }
  #event(v,m) {
    if (v.state === 'redundant' || this.#closed) return;
    const r = v.reg;
    switch (m.type) {
      case 'loaded': v.start(true); break;
      case 'failed': this.#failed(v); break;
      case 'installed':
        this.#stop(r.waiting);
        r.installing = null;
        r.waiting = v;
        v.state = 'installed';
        this.#notify(r);
        v.release();
        this.#activate(r);
        break;
      case 'activated': v.state = 'activated'; this.#notify(r); this.#idle(v); break;
      case 'busy': v.busy = m.busy; if (!v.busy) this.#idle(v); break;
      case 'claim':
        v.claim = true;
        if (v === r.active) this.#notify(r);
        break;
      case 'skip':
        v.skip = true;
        if (v === r.waiting) this.#activate(r);
        break;
      case 'clients': {
        const clients = [];
        if (m.kind !== 'sharedworker')
          for (const f of this.#clients(r)) if (m.all || f.controller === v) clients.push(info(f));
        if (m.kind !== 'window' && this.#context.shared)
          for (const client of this.#context.shared.clients(r.origin,v,m.all)) clients.push(client);
        clients.sort((a,b)=>Number(b.focused)-Number(a.focused));
        this.#send(v,{type:'clients',id:m.id,clients});
        break;
      }
      case 'message':
        for (const f of this.#clients(r)) if (clientId(f) === m.id)
          tell(f,{type:'message',registration:describe(r),source:version(v),data:m.data});
        break;
      case 'response':
        if (m.response?.stream) v.streams.add(m.id);
        v.requests.get(m.id)?.(m.response);
        break;
    }
  }
  async message(frame,{scope,id,data}) {
    const v = this.#versions.get(id);
    if (!v || v.reg.scope !== scope || v.reg.origin !== frame.origin || v.reg.storageSite !== this.#site(frame)) return;
    const client = info(frame);
    this.#touch(v);
    v.starting++;
    let ok;
    try { ok = await this.#run(v,frame); } finally { v.starting--; }
    if (ok && v.state !== 'redundant') this.#send(v,{type:'message',client,data});
    this.#idle(v);
  }
  broadcast(origin,from,broadcast,matches) {
    for (const v of this.#versions.values()) if (v.reg.origin === origin && v.worker && v.worker.engine !== from && matches(v.worker.page))
      v.worker?.engine.fetched(-1,{broadcast});
  }
  async intercept(frame,request,kind,signal,loaderId,navigation) {
    const r = kind === 'document' ? this.#match(request.url,frame.main ?
      this.#context.storageSite(frame.page,request.url) : this.#site(frame))?.active : frame.controller;
    if (!r || new URL(request.url).origin !== r.reg.origin ||
        frame.opaque || frame.serviceWorker) return null;
    this.#touch(r);
    r.starting++;
    let ok;
    try { ok = await this.#run(r,frame); } finally { r.starting--; }
    if (!ok || r.state === 'redundant') { this.#idle(r); return {error:true}; }
    const id = ++r.sequence;
    const preload = kind === 'document' && request.method === 'GET' && r.reg.preload?.enabled ? r.reg.preload : null;
    const response = await new Promise(resolve => {
      const done = value => {
        if (!r.requests.delete(id)) return;
        clearTimeout(timer);
        signal.removeEventListener?.('abort',cancel);
        resolve(value);
      };
      const cancel = () => done({error:true});
      const timer = setTimeout(cancel,30000);
      r.requests.set(id,done);
      if (signal.aborted) { cancel(); return; }
      signal.addEventListener('abort',cancel,{once:true});
      this.#send(r,{type:'fetch',id,kind,navigation,clientId:kind === 'document' ? '' : clientId(frame),
        resultingClientId:kind === 'document' && loaderId ? frame.id + '.' + loaderId : '',
        url:request.url,method:request.method,preload:!!preload,body:request.body?.toString('latin1'),
        headers:request.headers.filter(([k])=>!/^(cookie|authorization|proxy-authorization|host|connection)$/i.test(k))});
      if (preload) this.#preload(r,id,frame,request,preload.headerValue,signal,navigation);
    });
    if (!response || response.error) { this.#idle(r); return response; }
    const {status,statusText,headers,body} = response;
    const result = {status,statusText,headers,worker:true};
    if (response.stream) result.stream = {body:this.#reader(r,id,signal)};
    else { result.bytes = Buffer.from(body,'latin1'); this.#idle(r); }
    return result;
  }
  // The navigation's own network request, made while the worker starts on
  // the event. A redirect is the worker's to follow.
  async #preload(v,id,frame,request,headerValue,signal,navigation) {
    const control = new AbortController();
    const cancel = () => control.abort();
    signal.addEventListener('abort',cancel,{once:true});
    v.starting++;
    let response = null;
    try {
      const r = await frame.page.network.load(frame,{kind:'document',url:request.url,navigation,control,redirect:'manual',bypassWorkers:true,
        headers:[...request.headers,['Service-Worker-Navigation-Preload',headerValue]]});
      if (!r.error) response = {status:r.status,statusText:r.statusText,headers:r.headers,body:r.bytes.toString('latin1')};
    } catch {
    } finally {
      v.starting--;
      signal.removeEventListener?.('abort',cancel);
    }
    if (v.state !== 'redundant') this.#send(v,{type:'preload',id,response});
    this.#idle(v);
  }
  // Request one chunk at a time. The page can cancel an idle reader even
  // if the worker has never produced a single byte.
  #reader(v,id,signal) {
    v.streams.add(id);
    let ended = false;
    const send = type => this.#send(v,{type,id});
    const finish = () => {
      if (ended) return;
      ended = true;
      signal.removeEventListener?.('abort',cancel);
      v.streams.delete(id);
      this.#idle(v);
    };
    const cancel = () => {
      if (ended) return;
      finish();
      if (v.state !== 'redundant' && v.worker) send('cancel');
      v.requests.get(id)?.({error:true});
    };
    signal.addEventListener('abort',cancel,{once:true});
    if (signal.aborted) cancel();
    return {
      [Symbol.asyncIterator]() { return this; },
      next() {
        if (ended) return Promise.resolve({done:true});
        if (v.state === 'redundant' || !v.worker) { finish(); return Promise.reject(new Error('Worker closed')); }
        return new Promise((resolve,reject) => {
          const timer = setTimeout(cancel,30000);
          v.requests.set(id,m=>{
            v.requests.delete(id);
            clearTimeout(timer);
            if (m.error || m.done) finish();
            if (m.error) reject(new Error('Service worker stream failed'));
            else resolve(m.done ? {done:true} : {done:false,value:Buffer.from(m.chunk,'latin1')});
          });
          send('pull');
        });
      },
      cancel,
      async return() { cancel(); return {done:true}; },
    };
  }
  #failed(v) {
    if (v.state === 'redundant') return;
    const r = v.reg;
    this.#stop(v);
    if (!r.active && !r.installing && !r.waiting && this.#registrations.get(r.key) === r)
      this.#registrations.delete(r.key);
    this.#notify(r);
  }
  #stop(v) {
    if (!v || v.state === 'redundant') return;
    this.#touch(v);
    v.state = 'redundant';
    this.#versions.delete(v.id);
    for (const stage of ['installing','waiting','active']) if (v.reg[stage] === v) v.reg[stage] = null;
    v.start(false);
    v.release();
    for (const done of [...v.requests.values()]) done({error:true});
    v.streams.clear();
    v.worker?.close();
  }
  // Clearing origin storage also cancels a script still being loaded and
  // any event held open by waitUntil(), even with a controlled page.
  clear(origin) {
    const match = o => origin === '*' || o === origin;
    for (const [scope,job] of this.#jobs) if (match(job.reg.origin)) {
      this.#jobs.delete(scope);
      job.reg.cleared = true;
      job.resolve();
    }
    const affected = new Set();
    for (const v of [...this.#versions.values()]) if (match(v.reg.origin)) {
      const r = v.reg;
      r.cleared = r.removed = true;
      if (this.#registrations.get(r.key) === r) this.#registrations.delete(r.key);
      this.#stop(v);
      affected.add(r);
    }
    for (const r of affected) this.#notify(r);
  }
  close() {
    this.#closed = true;
    for (const v of [...this.#versions.values()]) this.#stop(v);
    this.#registrations.clear();
  }
}
