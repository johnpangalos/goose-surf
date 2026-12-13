// A dedicated worker: an engine process without a document, and a target of
// its own for the clients of its page.
import { Engine } from './engine.mjs';
import { newId } from './common.mjs';
import { Sockets } from './socket.mjs';
import { answer } from './encoding.mjs';

const CONTEXT = 1;

export class Worker {
  id = newId();
  sessions = new Map(); // sessionId -> Set of enabled domains
  parents = new Map(); // sessionId -> session of the page that it hangs off
  #frame;
  #number;
  #engine;
  #waiting = new Set(); // sessions that have not let the script run yet
  #script = null;
  #closed = false;
  #sockets = new Sockets();
  #streams = new Map();

  constructor(frame, { id, url, text, name, module }) {
    Object.assign(this, { url, name, context: frame.page.context });
    this.#frame = frame;
    this.#number = id;
    const { page } = frame;
    this.#engine = new Engine(page.browser.program, page.browser.assets);
    this.#engine.onevent = m => this.#event(m);
    this.#engine.onexit = () => this.close();
    this.#engine.commit({
      url, html: '', ctx: CONTEXT, opts: { worker: { name }, userAgent: page.userAgent, origin: frame.origin },
      metrics: {}, media: {}, bindings: [], scripts: [], worldScripts: [],
    });
    for (const [session,wait] of page.autoAttach) page.browser.attach(this,wait,session,true);
    this.#load(text, module);
  }
  get engine() { return this.#engine; }
  get info() { return { targetId: this.id, type: 'worker', title: this.name || this.url, url: this.url, attached: this.sessions.size > 0, canAccessOpener: false, browserContextId: this.context.id }; }
  async #load(text, module) {
    if (typeof text !== 'string') {
      const r = await this.#frame.page.network.load(this.#frame, { kind: 'worker', url: this.url });
      if (r.error || r.status >= 400) { this.#tell({ type: 'error', plain: true }); return; }
      text = this.#frame.page.network.text(this.#frame, r, 'worker');
    }
    this.#script = { text, module };
    this.#run();
  }
  #run() {
    if (!this.#script || this.#waiting.size || this.#closed) return;
    this.#engine.fetched(-1, { run: this.#script });
    this.#script = null;
    for (const id of this.sessions.keys()) this.#frame.page.browser.send({ method: 'Inspector.workerScriptLoaded', params: {}, sessionId: id });
  }
  #tell(event) { if (!this.#frame.closed) this.#frame.engine?.fetched(-1, { worker: { id: this.#number, ...event } }); }
  message(data) { if (!this.#closed) this.#engine.fetched(-1, { message: data }); }
  emit(domain, method, params) {
    for (const [id, domains] of this.sessions) if (domains.has(domain)) this.#frame.page.browser.send({ method, params, sessionId: id });
  }
  #event(m) {
    if (m.event) {
      this.emit(m.event.split('.')[0], m.event, m.params);
      if (m.event === 'Runtime.exceptionThrown') { const d = m.params.exceptionDetails; this.#tell({ type: 'error', message: 'Uncaught ' + (d.exception?.description ?? String(d.exception?.value ?? '')).split('\n')[0], filename: d.url, lineno: d.lineNumber + 1, colno: d.columnNumber + 1 }); }
    } else if (m.post === 'fetch') this.#fetch(m.data);
    else if (m.post === 'ask') this.#ask(m.data);
    else if (/^socket/.test(m.post ?? '')) this.#sockets.post(this.#frame, m.post, m.data, (id, r) => { if (!this.#closed) this.#engine.fetched(id, r); });
    else if (m.post === 'cancel') this.#streams.get(m.data.id)?.abort();
    else if (m.post === 'workerSays') this.#tell({ type: 'message', data: m.data.data });
    else if (m.post === 'port') this.context.ports.post(m.data, this.#engine);
    else if (m.post === 'broadcast') this.#frame.page.browser.broadcast(this.#frame, this.#engine, m.data);
    else if (m.post === 'workerFailed') this.#tell({ type: 'error', plain: true });
    else if (m.post === 'close') setImmediate(() => this.close());
    else if (m.dialog === 'sync') this.#answer(JSON.parse(m.message));
    else if (m.dialog) this.#engine.answerDialog(false, '');
  }
  async #answer(o) {
    const r = await answer(this.#frame.page.network, this.#frame, o);
    if (!this.#closed) this.#engine.answerDialog(true, JSON.stringify(r));
  }
  async #ask(data) {
    const r = await answer(this.#frame.page.network, this.#frame, data);
    if (!this.#closed) this.#engine.fetched(data.id, { answer: r });
  }
  async #fetch(data) {
    const tell = r => { if (!this.#closed) this.#engine.fetched(data.id, r); };
    tell(await this.#frame.page.network.loadForPage(this.#frame, data, { control: c => this.#streams.set(data.id, c), part: tell }));
    this.#streams.delete(data.id);
  }
  close() {
    if (this.#closed) return;
    this.#closed = true;
    this.#engine.kill();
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
