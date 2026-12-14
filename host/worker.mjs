// All worker kinds use a separate engine without a document. Dedicated
// workers also have a target of their own for the clients of their page.
import { Engine } from './engine.mjs';
import { newId } from './common.mjs';
import { Sockets } from './socket.mjs';
import { answer } from './encoding.mjs';

const CONTEXT = 1;

export class Worker {
  id = newId();
  sessions = new Map(); // sessionId -> Set of enabled domains
  parents = new Map(); // sessionId -> session of the page or parent worker that it hangs off
  workers = new Map(); // nested worker number -> Worker
  autoAttach = new Map(); // worker session -> pause new nested workers
  #frame;
  #parent = null;
  #origin;
  #originKey;
  #service;
  #shared;
  #number;
  #engine;
  #waiting = new Set(); // sessions that have not let the script run yet
  #script = null;
  #closed = false;
  #sockets = new Sockets();
  #streams = new Map();

  constructor(frame, { id, url, text, name, module, service, shared, parent = null }) {
    this.#shared = shared;
    this.#service = service;
    this.#parent = parent;
    Object.assign(this, { url, name, context: frame.page.context });
    this.#frame = frame;
    const isData = typeof url === 'string' && url.startsWith('data:');
    const creator = parent || frame;
    this.#origin = isData ? 'null' : creator.origin;
    this.crossOriginIsolated = !isData && !!creator.crossOriginIsolated;
    this.#originKey = isData ? 'opaque:' + this.id : (creator.originKey ?? creator.origin);
    this.#number = id;
    const { page } = frame;
    this.#engine = new Engine(page.browser.program, page.browser.assets);
    this.#engine.onevent = m => this.#event(m);
    this.#engine.onexit = () => this.close();
    this.#engine.commit({
      url, html: '', ctx: CONTEXT, opts: { hostIDB: !!this.#origin && this.#origin !== 'null', offline: page.network.offline, crossOriginIsolated: this.crossOriginIsolated, worker: { name, shared:!!shared, service:service?.registration }, userAgent: page.userAgent, origin: this.#origin },
      metrics: {}, media: {}, bindings: [], scripts: [], worldScripts: [],
    });
    if (!service && !shared) {
      const host = parent || page;
      for (const [session, wait] of host.autoAttach) page.browser.attach(this, wait, session, true);
    }
    this.#load(text, module);
  }
  get engine() { return this.#engine; }
  get origin() { return this.#origin; }
  get originKey() { return this.#originKey; }
  get page() { return this.#frame.page; }
  get info() { return { targetId: this.id, type: 'worker', title: this.name || this.url, url: this.url, attached: this.sessions.size > 0, canAccessOpener: false, browserContextId: this.context.id, parentFrameId: this.#frame.id }; }
  *allWorkers() {
    yield this;
    for (const child of this.workers.values()) yield* child.allWorkers();
  }
  async #load(text, module) {
    if (typeof text !== 'string') {
      const r = await this.#frame.page.network.load(this.#frame, { kind: 'worker', url: this.url });
      if (r.error || r.status >= 400) { this.#tell({ type: 'error', plain: true }); return; }
      if (r.url) this.url = r.url;
      text = this.#frame.page.network.text(this.#frame, r, 'worker');
    }
    this.#script = { text, module, url: this.url };
    this.#run();
  }
  #run() {
    if (!this.#script || this.#waiting.size || this.#closed) return;
    this.#engine.fetched(-1, { run: this.#script });
    this.#script = null;
    for (const id of this.sessions.keys()) this.#frame.page.browser.send({ method: 'Inspector.workerScriptLoaded', params: {}, sessionId: id });
  }
  #tell(event) {
    if (this.#shared) { this.#shared.tell(event); return; }
    if (this.#service) return;
    if (this.#parent) {
      if (!this.#parent.#closed) this.#parent.engine?.fetched(-1, { worker: { id: this.#number, ...event } });
      return;
    }
    if (!this.#frame.closed) this.#frame.engine?.fetched(-1, { worker: { id: this.#number, ...event } });
  }
  message(data) { if (!this.#closed) this.#engine.fetched(-1, { message: data }); }
  emit(domain, method, params) {
    for (const [id, domains] of this.sessions) if (domains.has(domain)) this.#frame.page.browser.send({ method, params, sessionId: id });
  }
  #event(m) {
    if (this.#closed) return;
    if (this.#service && m.post === 'service') { this.#service.event(m.data); return; }
    if (m.event) {
      this.emit(m.event.split('.')[0], m.event, m.params);
      if (m.event === 'Runtime.exceptionThrown') { const d = m.params.exceptionDetails; this.#tell({ type: 'error', message: 'Uncaught ' + (d.exception?.description ?? String(d.exception?.value ?? '')).split('\n')[0], filename: d.url, lineno: d.lineNumber + 1, colno: d.columnNumber + 1 }); }
    } else if (m.post === 'fetch') this.#fetch(m.data);
    else if (m.post === 'ask') this.#ask(m.data);
    else if (/^socket/.test(m.post ?? '')) this.#sockets.post(this.#frame, m.post, m.data, (id, r) => { if (!this.#closed) this.#engine.fetched(id, r); });
    else if (m.post === 'cancel') this.#streams.get(m.data.id)?.abort();
    else if (m.post === 'worker') this.workers.set(m.data.id, new Worker(this.#frame, { ...m.data, parent: this }));
    else if (m.post === 'workerMessage') this.workers.get(m.data.id)?.message(m.data.data);
    else if (m.post === 'workerGone') { this.workers.get(m.data.id)?.close(); this.workers.delete(m.data.id); }
    else if (m.post === 'workerSays') this.#tell({ type: 'message', data: m.data.data });
    else if (m.post === 'blobURL') this.context.blobURL(this.#engine,this.#origin,m.data);
    else if (m.post === 'port') this.context.ports.post(m.data, this.#engine);
    else if (m.post === 'broadcast') this.#frame.page.browser.broadcast(this, this.#engine, m.data);
    else if (m.post === 'workerFailed') this.#tell({ type: 'error', plain: true });
    else if (m.post === 'close') setImmediate(() => this.close());
    else if (m.dialog === 'sync') this.#answer(JSON.parse(m.message));
    else if (m.dialog) this.#engine.answerDialog(false, '');
  }
  async #answer(o) {
    const load = () => answer(this.#frame.page.network, this.#frame, o);
    const r = this.#service && o.what === 'load' && o.kind === 'worker'
      ? await this.#service.importScript(o.url,load) : await load();
    if (!this.#closed) this.#engine.answerDialog(true, JSON.stringify(r));
  }
  async #ask(data) {
    const r = data.what === 'indexedDB' ? await this.context.indexedDB.ask(this.#engine, this.#origin, data)
      : this.#service && data.what === 'service' ? await this.#service.request(data)
      : await answer(this.#frame.page.network, this.#frame, data);
    if (!this.#closed) this.#engine.fetched(data.id, { answer: r });
  }
  async #fetch(data) {
    const tell = r => { if (!this.#closed) this.#engine.fetched(data.id, r); };
    tell(await this.#frame.page.network.loadForPage(this.#frame, { ...data, sourceSite: this.url }, { control: c => this.#streams.set(data.id, c), part: tell }));
    this.#streams.delete(data.id);
  }
  close() {
    if (this.#closed) return;
    this.#closed = true;
    for (const child of [...this.workers.values()]) child.close();
    this.workers.clear();
    // A fetch already issued against one of our object URLs must finish
    // reading its bytes even if terminate() follows in the very same task.
    if (this.#engine.blobReads) this.#engine.closingAfterRead = true;
    else this.#engine.kill();
    this.#service?.closed();
    this.#shared?.closed();
    this.context.ports.release(this.#engine);
    this.context.indexedDB.release(this.#engine);
    this.context.releaseURLs(this.#engine);
    for (const c of this.#streams.values()) c.abort();
    this.#sockets.drop();
    for (const id of [...this.sessions.keys()]) this.#frame.page.browser.detach(id);
  }
  pauseStart(sessionId) { this.#waiting.add(sessionId); }
  detached(sessionId) {
    if (this.#waiting.delete(sessionId)) this.#run();
  }
  async handle(method, p, sessionId) {
    const domains = this.sessions.get(sessionId);
    const [domain, name] = method.split('.');
    if (method === 'Runtime.runIfWaitingForDebugger') { this.#waiting.delete(sessionId); this.#run(); return {}; }
    if (name === 'enable') {
      if (domain === 'Runtime' && !domains.has(domain)) {
        this.#frame.page.browser.send({ method: 'Runtime.executionContextCreated', params: { context: { id: CONTEXT, origin: this.#frame.origin, name: '', uniqueId: `${this.id}.1`, auxData: { isDefault: true, type: 'worker' } } }, sessionId });
      }
      domains.add(domain);
      return {};
    }
    if (name === 'disable') { domains.delete(domain); return {}; }
    if (domain !== 'Runtime') return {};
    const { uniqueContextId, ...rest } = p;
    return this.#engine.call(method, rest);
  }
}

// A shared worker stays alive while at least one of its documents is live.
// Its script and any subsequent fetches use the worker URL as the base.
export class SharedWorkers {
  #entries = new Map();
  connect(frame,data) {
    const {url,name,id,port} = data;
    const key = JSON.stringify([frame.originKey,name,name ? '' : url]);
    const notify = (f,id,event) => f.engine?.fetched(-1,{worker:{id,...event}});
    let shared = this.#entries.get(key);
    if (shared && (shared.source.url !== url || shared.module !== data.module)) {
      notify(frame,id,{type:'error',plain:true});
      return;
    }
    if (!shared) {
      const {page} = frame;
      const isData = typeof url === 'string' && url.startsWith('data:');
      const sourceId = newId();
      const origin = isData ? 'null' : frame.origin;
      const originKey = isData ? 'opaque:' + sourceId : frame.originKey;
      const source = {page,origin,originKey,url,site:url,id:sourceId,loaderId:newId(),charset:'UTF-8',
        controller:page.context.services?.controllerFor(url),networkChanged() {},console:(...args)=>source.page.main.console(...args)};
      shared = {source,module:data.module,documents:new Map()};
      this.#entries.set(key,shared);
      const closed = () => {
        this.#entries.delete(key);
        page.context.services?.leave(source);
      };
      const tell = event => {
        for (const [f,ids] of shared.documents) for (const i of ids) notify(f,i,event);
        if (event.plain) shared.worker.close();
      };
      shared.worker = new Worker(source,{...data,shared:{closed,tell}});
    }
    if (!shared.documents.has(frame)) shared.documents.set(frame,[]);
    shared.documents.get(frame).push(id);
    shared.worker.message(port);
  }
  *clients(origin,controller,all) {
    for (const {source:f} of this.#entries.values()) if (f.origin === origin && (all || f.controller === controller))
      yield {id:f.id + '.' + f.loaderId,url:f.url,type:'sharedworker',frameType:'none'};
  }
  hasClient(controller) {
    for (const {source} of this.#entries.values()) if (source.controller === controller) return true;
    return false;
  }
  broadcast(originKey,from,broadcast,matches) {
    for (const {worker} of this.#entries.values()) if (worker.originKey === originKey && worker.engine !== from && matches(worker.page))
      worker.engine.fetched(-1,{broadcast});
  }
  leave(frame) {
    for (const entry of [...this.#entries.values()]) {
      if (!entry.documents.delete(frame)) continue;
      if (!entry.documents.size) entry.worker.close();
      else entry.source.page = entry.documents.keys().next().value.page;
    }
  }
  close() { for (const entry of [...this.#entries.values()]) entry.worker.close(); }
}
