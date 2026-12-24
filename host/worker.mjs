// All worker kinds use a separate engine without a document. Dedicated
// workers also have a target of their own for the clients of their page.
import { Engine, matchesTargetFilter, DebugSupport } from './engine.mjs';
import { newId } from './common.mjs';
import { Sockets } from './socket.mjs';
import { answer, scriptHash } from './encoding.mjs';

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
  #waitTimer;
  #sockets = new Sockets();
  #streams = new Map();
  #debuggers = new Set();
  #breakOptions = new Map();
  #sources = new Map();
  #sourceUnits = 0;
  #breakpoints = new Map();
  #bpByPc = new Map();
  #paused = null;
  #stepping = null;
  #pauseId = 0;
  #nextScript = 1;
  #nextBp = 1;
  #compiling = new Map();
  #traceClients = new Map();
  #asyncDepth = 0;
  #debugMask;

  constructor(frame, { id, url, text, name, module, service, shared, csp = [], cspReport = [], parent = null }) {
    this.#shared = shared;
    this.#service = service;
    this.#parent = parent;
    Object.assign(this, { url, name, context: frame.page.context });
    this.#frame = frame;
    const isData = typeof url === 'string' && url.startsWith('data:');
    const creator = parent || frame;
    this.storageSite = creator.storageSite ?? this.context.storageSite(frame.page);
    // A dedicated worker belongs to its creator's agent cluster, even
    // when a data URL gives the worker an opaque origin.
    this.mediaCluster = service || shared ? null : creator.mediaCluster;
    this.#origin = isData ? 'null' : creator.origin;
    this.crossOriginIsolated = !isData && !!creator.crossOriginIsolated;
    this.#originKey = isData ? 'opaque:' + this.id : (creator.originKey ?? creator.origin);
    this.#number = id;
    const { page } = frame;
    this.#engine = new Engine(page.browser.program, page.browser.assets);
    this.#engine.onevent = m => this.#event(m);
    this.#engine.onexit = () => this.close();
    this.#engine.commit({
      url, html: '', ctx: CONTEXT, opts: { mediaCluster: this.mediaCluster, hostIDB: !!this.#origin && this.#origin !== 'null', offline: page.network.offline, crossOriginIsolated: this.crossOriginIsolated, worker: { name, shared:!!shared, service:service?.registration }, userAgent: page.userAgent, origin: this.#origin },
      metrics: {}, media: {}, bindings: [], scripts: [], worldScripts: [],
    });
    if (!service && !shared) {
      page.browser.registerWorker(this);
      const host = parent || page;
      for (const [session, sub] of host.autoAttach) {
        if (matchesTargetFilter(sub.filter, this.info.type)) page.browser.attach(this, sub.wait, session, true);
      }
    }
    this.#load(text, module, csp, cspReport);
  }
  get engine() { return this.#engine; }
  get isWaitingForStart() { return this.#waiting.size > 0; }
  get origin() { return this.#origin; }
  get originKey() { return this.#originKey; }
  get page() { return this.#frame.page; }
  get info() { return { targetId: this.id, type: 'worker', title: this.name || this.url, url: this.url, attached: this.sessions.size > 0, canAccessOpener: false, browserContextId: this.context.id, parentFrameId: this.#frame.id }; }
  *allWorkers() {
    yield this;
    for (const child of this.workers.values()) yield* child.allWorkers();
  }
  // A worker from the network has its response's policy, and one from a
  // data: or blob: URL its creator's.
  async #load(text, module, csp, cspReport) {
    if (typeof text !== 'string') {
      const r = await this.#frame.page.network.load(this.#frame, { kind: 'worker', url: this.url });
      if (r.error || r.status >= 400) { this.#tell({ type: 'error', plain: true }); return; }
      if (r.url) this.url = r.url;
      const header = name => (r.headers || []).filter(([k]) => k.toLowerCase() === name).map(([, v]) => v);
      csp = header('content-security-policy');
      cspReport = header('content-security-policy-report-only');
      text = this.#frame.page.network.text(this.#frame, r, 'worker');
    }
    this.#script = { text, module, url: this.url, csp, cspReport };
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
      if (m.event === 'Runtime.consoleAPICalled' && m.params?.stackTrace) DebugSupport.fixStackTrace(m.params.stackTrace, CONTEXT);
      if (m.event === 'Runtime.exceptionThrown' && m.params?.exceptionDetails?.stackTrace) DebugSupport.fixStackTrace(m.params.exceptionDetails.stackTrace, CONTEXT);
      this.emit(m.event.split('.')[0], m.event, m.params);
      if (m.event === 'Runtime.exceptionThrown') { const d = m.params.exceptionDetails; this.#tell({ type: 'error', message: 'Uncaught ' + (d.exception?.description ?? String(d.exception?.value ?? '')).split('\n')[0], filename: d.url, lineno: d.lineNumber + 1, colno: d.columnNumber + 1 }); }
    } else if (m.post === 'script') this.#parsed(m.data);
    else if (m.post === 'dynScript') this.#dynScript(m.data);
    else if (m.post === 'scriptFailed') this.#scriptFailed(m.data);
    else if (m.post === 'runtimeScript') this.#runtimeScript(m.data);
    else if (m.post === 'fetch') this.#fetch(m.data);
    else if (m.post === 'ask') this.#ask(m.data);
    else if (/^socket/.test(m.post ?? '')) this.#sockets.post(this.#frame, m.post, m.data, (id, r) => { if (!this.#closed) this.#engine.fetched(id, r); });
    else if (m.post === 'cancel') this.#streams.get(m.data.id)?.control.abort();
    else if (m.post === 'worker') this.workers.set(m.data.id, new Worker(this.#frame, { ...m.data, parent: this }));
    else if (m.post === 'workerMessage') this.workers.get(m.data.id)?.message(m.data.data);
    else if (m.post === 'workerGone') { this.workers.get(m.data.id)?.close(); this.workers.delete(m.data.id); }
    else if (m.post === 'workerSays') this.#tell({ type: 'message', data: m.data.data });
    else if (m.post === 'blobURL') this.context.blobURL(this.#engine,this.#origin,m.data);
    else if (m.post === 'port') this.context.ports.post(m.data, this.#engine);
    else if (m.post === 'broadcast') this.#frame.page.browser.broadcast(this, this.#engine, m.data);
    else if (m.post === 'workerFailed') this.#tell({ type: 'error', plain: true });
    else if (m.post === 'close') {
      // The guest drops future tasks at close(), but the current task can
      // still post a reply. Drain through its idle marker before killing it.
      this.#engine.afterTurn(() => this.close());
    }
    else if (m.dialog === 'debugger') this.#onPaused(m);
    else if (m.dialog === 'sync') this.#answer(JSON.parse(m.message));
    else if (m.dialog) this.#engine.answerDialog(false, '');
  }
  async #answer(o) {
    if (o.what === 'atomicsWait') {
      // Shared buffers are currently local to one engine. No other agent
      // can notify this wait, so only timeout or termination can end it.
      // Hold the worker's synchronous reply without blocking the host.
      if (o.timeout === null) return;
      const sleep = remaining => {
        const delay = Math.min(remaining, 2 ** 31 - 1);
        this.#waitTimer = setTimeout(() => {
          if (this.#closed) return;
          if (remaining > delay) return sleep(remaining - delay);
          this.#waitTimer = undefined;
          this.#engine.answerDialog(true, JSON.stringify('timed-out'));
        }, delay);
      };
      sleep(Math.ceil(o.timeout));
      return;
    }
    const load = () => answer(this.#frame.page.network, this.#frame, o);
    const r = this.#service && o.what === 'load' && o.kind === 'worker'
      ? await this.#service.importScript(o.url,load)
      : o.what === 'opfs' ? this.context.opfs.ask(this.#engine, this.#origin, this.storageSite, o)
      : await load();
    if (!this.#closed) this.#engine.answerDialog(true, JSON.stringify(r));
  }
  async #ask(data) {
    const r = data.what === 'cacheStorage' ? this.context.cacheStorage.ask(this.#engine, this.#origin, this.storageSite, data)
      : data.what === 'indexedDB' ? await this.context.indexedDB.ask(this.#engine, this.#origin, data)
      : this.#service && data.what === 'service' ? await this.#service.request(data)
      : await answer(this.#frame.page.network, this.#frame, data);
    if (!this.#closed) this.#engine.fetched(data.id, { answer: r });
  }
  async #fetch(data) {
    const tell = r => { if (!this.#closed) this.#engine.fetched(data.id, r); };
    tell(await this.#frame.page.network.loadForPage(this.#frame, { ...data, sourceSite: this.url }, { allowCachedBody: true, control: c => this.#streams.set(data.id, { control: c, keepalive: !!data.keepalive }), part: tell }));
    this.#streams.delete(data.id);
  }
  close() {
    if (this.#closed) return;
    this.#closed = true;
    clearTimeout(this.#waitTimer);
    if (this.#paused) this.#resumeDebugger();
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
    this.context.cacheStorage.release(this.#engine);
    this.context.opfs.release(this.#engine);
    this.context.releaseURLs(this.#engine);
    for (const entry of this.#streams.values()) if (!entry.keepalive) entry.control.abort();
    this.#sockets.drop();
    for (const id of [...this.sessions.keys()]) this.#frame.page.browser.detach(id);
    if (!this.#service && !this.#shared) this.#frame.page.browser.unregisterWorker(this);
  }
  async #hook(name, argument) {
    return JSON.parse((await this.#engine.call('Host.call', { name, argument })).json ?? 'null');
  }
  #send(sessionId, method, params) {
    this.#frame.page.browser.send({ sessionId, method, params });
  }
  #breakSettings(session) {
    let opts = this.#breakOptions.get(session);
    if (!opts) {
      opts = { skip: false, active: true, exceptions: 0, patterns: [], skipAnonymous: false, ranges: new Map() };
      this.#breakOptions.set(session, opts);
    }
    return opts;
  }
  #stopMask(session) {
    const state = this.#breakSettings(session);
    return state.skip ? 0 : (state.active ? 1 : 0) | state.exceptions;
  }
  #syncBreaks() {
    let mask = this.#debuggers.size ? 8 : 0;
    for (const session of this.#debuggers) mask |= this.#stopMask(session);
    if (this.#closed || this.#debugMask === (this.#debuggers.size ? mask : undefined)) return;
    this.#debugMask = this.#debuggers.size ? mask : undefined;
    this.#hook('debugMask', mask).catch(() => {});
  }
  async #setDepth(session, depth) {
    if (depth > 0) this.#traceClients.set(session, Math.min(32, depth));
    else if (!this.#traceClients.delete(session)) return;
    let next = 0;
    for (const n of this.#traceClients.values()) next = Math.max(next, n);
    if (next === this.#asyncDepth || this.#closed) return;
    this.#asyncDepth = next;
    if (!this.#paused) await this.#hook('asyncDepth', next).catch(() => {});
    else this.#hook('asyncDepth', next).catch(() => {});
  }
  #forgetSource(id) {
    for (const opts of this.#breakOptions.values()) opts.ranges.delete(id);
    this.#sourceUnits -= this.#sources.get(id).text.length;
    this.#sources.delete(id);
  }
  #parsed({ text, url, line, isModule = false, serial }, scriptId = CONTEXT + '.' + serial) {
    if (!this.#debuggers.size || this.#sources.has(scriptId) || text.length > 1048576) return;
    const m = DebugSupport.scriptMetrics(text, url, line);
    const params = {
      scriptId, ...m, executionContextId: CONTEXT,
      hash: scriptHash(text), isModule, scriptLanguage: 'JavaScript',
    };
    this.#sources.set(scriptId, { text, params });
    this.#sourceUnits += text.length;
    while (this.#sources.size > 256 || this.#sourceUnits > 2097152) this.#forgetSource(this.#sources.keys().next().value);
    this.emit('Debugger', 'Debugger.scriptParsed', params);
    for (const bp of this.#breakpoints.values()) {
      this.#resolveBreakpointOn(bp, scriptId, this.#sources.get(scriptId)).then(loc => {
        if (loc && this.#debuggers.has(bp.sessionId)) this.#send(bp.sessionId, 'Debugger.breakpointResolved', { breakpointId: bp.id, location: loc });
      }).catch(() => {});
    }
  }
  #dynScript({ serial, text, url, line }) {
    this.#parsed({ text, url, line, isModule: false, serial }, String(serial));
  }
  #scriptFailed({ serial, text, url, line, errorLine, errorColumn, errorMessage }) {
    if (!this.#debuggers.size || text.length > 1048576) return;
    const m = DebugSupport.scriptMetrics(text, url, line);
    const params = {
      scriptId: String(serial), ...m, executionContextId: CONTEXT,
      hash: scriptHash(text), isModule: false, scriptLanguage: 'JavaScript',
      errorLine: errorLine || 0, errorColumn: errorColumn || 0, errorMessage: errorMessage || 'SyntaxError',
    };
    this.emit('Debugger', 'Debugger.scriptFailedToParse', params);
  }
  #runtimeScript(id) {
    const entry = this.#compiling.get(id);
    if (entry) {
      this.#compiling.delete(id);
      this.#parsed({ text: entry.text, line: 1 }, String(id));
    }
  }
  #callEngine(method, params) {
    return this.#paused ? this.#engine.callWhilePaused(method, params) : this.#engine.call(method, params);
  }
  async #resolveBreakpointOn(bp, scriptId, entry) {
    if (!entry || bp.resolved.has(scriptId)) return null;
    if (bp.scriptId ? bp.scriptId !== scriptId : !DebugSupport.matchesBreakpoint(bp, entry.params)) return null;
    const serial = DebugSupport.serialFor(scriptId, CONTEXT);
    if (!serial) return null;
    const res = await this.#callEngine('Debugger.setBreakpoint', { serial, lineNumber: bp.lineNumber, columnNumber: bp.columnNumber || 0 }).catch(() => null);
    if (!res || res.pc === undefined) return null;
    const location = { scriptId, lineNumber: res.lineNumber, columnNumber: res.columnNumber };
    bp.resolved.set(scriptId, { pc: res.pc, location });
    let set = this.#bpByPc.get(res.pc);
    if (!set) { set = new Set(); this.#bpByPc.set(res.pc, set); }
    set.add(bp.id);
    return location;
  }
  async #removeBreakpoint(bpId) {
    const bp = this.#breakpoints.get(bpId);
    if (!bp) return;
    this.#breakpoints.delete(bpId);
    for (const { pc } of bp.resolved.values()) {
      const set = this.#bpByPc.get(pc);
      if (set) {
        set.delete(bpId);
        if (!set.size) {
          this.#bpByPc.delete(pc);
          await this.#callEngine('Debugger.removeBreakpoint', { pc }).catch(() => {});
        }
      }
    }
  }
  async #onPaused(message) {
    if (this.#closed || this.#paused || !this.#debuggers.size) {
      this.#engine.answerDialog(false, '');
      return;
    }
    const token = ++this.#pauseId;
    const callFrames = message.frames.map((f, index) => {
      let scriptId = f.serial < 0 ? CONTEXT + '.' + -f.serial : String(f.serial || 0);
      if (!this.#sources.has(scriptId) && f.url) {
        for (const [id, source] of this.#sources) if (source.params.url === f.url) scriptId = id;
      }
      const location = { scriptId, lineNumber: f.lineNumber || 0, columnNumber: f.columnNumber || 0 };
      return {
        callFrameId: token + '.' + index,
        functionName: f.functionName,
        location,
        ...(f.begin ? { functionLocation: { scriptId, ...f.begin } } : {}),
        url: f.url || this.#sources.get(scriptId)?.params.url || '',
        scopeChain: f.scopeChain || [],
        this: f.this,
      };
    });
    const hitBreakpoints = [];
    if (message.bpPc !== undefined) {
      const bpIds = this.#bpByPc.get(message.bpPc);
      if (bpIds) {
        for (const id of bpIds) {
          const bp = this.#breakpoints.get(id);
          if (!bp || !(this.#stopMask(bp.sessionId) & 1)) continue;
          if (bp.condition) {
            const r = await this.#engine.callWhilePaused('Debugger.evaluateOnCallFrame', {
              frameIndex: message.frames[0]?.frameIndex ?? 0, expression: bp.condition, returnByValue: true,
            }).catch(() => null);
            if (!r || r.exceptionDetails || !r.result?.value) continue;
          }
          hitBreakpoints.push(id);
        }
      }
      if (!hitBreakpoints.length) {
        this.#engine.answerDialog(true, this.#stepping || 'resume');
        return;
      }
    }
    const data = message.exception && { ...message.exception, uncaught: message.uncaught };
    const kind = data ? (message.uncaught ? 4 : 2) : 1;
    const top = callFrames[0];
    const owners = new Set();
    for (const session of this.#debuggers) {
      if (top && (this.#stopMask(session) & kind) && !DebugSupport.isBlackboxed(this.#breakOptions.get(session), top, message.frames[0])) {
        owners.add(session);
      }
    }
    if (!owners.size) {
      const stepCmd = this.#stepping;
      this.#engine.answerDialog(stepCmd ? true : false, stepCmd || '');
      return;
    }
    this.#stepping = null;
    if (message.asyncStackTrace) DebugSupport.fixStackTrace(message.asyncStackTrace, CONTEXT);
    const params = {
      callFrames,
      reason: message.rejection ? 'promiseRejection' : data ? 'exception' : 'other',
      hitBreakpoints,
    };
    if (data) params.data = data;
    if (message.asyncStackTrace) params.asyncStackTrace = message.asyncStackTrace;
    this.#paused = { owners, token, rawFrames: message.frames, params, kind, top };
    for (const session of owners) this.#send(session, 'Debugger.paused', DebugSupport.pauseFor(params, this.#breakpoints, session));
  }
  #resumeDebugger(cmd = 'resume') {
    const stop = this.#paused;
    if (!stop) return;
    this.#paused = null;
    this.#stepping = cmd === 'stepInto' || cmd === 'stepOver' || cmd === 'stepOut' ? cmd : null;
    if (cmd && cmd !== 'resume') this.#engine.answerDialog(true, cmd);
    else this.#engine.answerDialog(false, '');
    for (const session of stop.owners) this.#send(session, 'Debugger.resumed', {});
  }
  #stopDebugger(sessionId) {
    this.#breakOptions.delete(sessionId);
    for (const [id, bp] of [...this.#breakpoints]) if (bp.sessionId === sessionId) this.#removeBreakpoint(id).catch(() => {});
    if (this.#paused?.owners.delete(sessionId) && !this.#paused.owners.size) this.#resumeDebugger();
    if (!this.#debuggers.delete(sessionId)) return;
    this.#syncBreaks();
    if (this.#debuggers.size) return;
    this.#sources.clear();
    this.#sourceUnits = 0;
    this.#hook('watchScripts', false).catch(() => {});
  }
  pauseStart(sessionId) { this.#waiting.add(sessionId); }
  detached(sessionId) {
    this.#stopDebugger(sessionId);
    this.#setDepth(sessionId, 0).catch(() => {});
    if (this.#waiting.delete(sessionId)) this.#run();
  }
  async handle(method, p, sessionId) {
    const domains = this.sessions.get(sessionId);
    const [domain, name] = method.split('.');
    if (this.#paused && domain === 'Runtime' && ['evaluate', 'runScript', 'compileScript', 'awaitPromise'].includes(name))
      throw new Error('Resume the debugger before inspecting live objects or executing code.');
    if (method === 'Runtime.runIfWaitingForDebugger') { this.#waiting.delete(sessionId); this.#run(); return {}; }
    if (name === 'enable') {
      const fresh = !domains.has(domain);
      if (domain === 'Runtime' && fresh) {
        this.#send(sessionId, 'Runtime.executionContextCreated', { context: { id: CONTEXT, origin: this.#frame.origin, name: '', uniqueId: `${this.id}.1`, auxData: { isDefault: true, type: 'worker' } } });
      }
      domains.add(domain);
      if (domain === 'Debugger') {
        if (fresh) {
          this.#debuggers.add(sessionId);
          this.#syncBreaks();
          for (const { params } of this.#sources.values()) this.#send(sessionId, 'Debugger.scriptParsed', params);
          if (this.#debuggers.size === 1) {
            const entries = await this.#hook('watchScripts', true).catch(() => []);
            for (const entry of entries ?? []) this.#parsed(entry);
          }
          if (this.#paused && (this.#stopMask(sessionId) & this.#paused.kind) &&
              !DebugSupport.isBlackboxed(this.#breakOptions.get(sessionId), this.#paused.top, this.#paused.rawFrames[0])) {
            this.#paused.owners.add(sessionId);
            this.#send(sessionId, 'Debugger.paused', DebugSupport.pauseFor(this.#paused.params, this.#breakpoints, sessionId));
          }
        }
        return { debuggerId: 'debugger-' + this.id };
      }
      return {};
    }
    if (name === 'disable') {
      domains.delete(domain);
      if (domain === 'Debugger') { this.#stopDebugger(sessionId); await this.#setDepth(sessionId, 0); }
      return {};
    }
    if (method === 'Runtime.setAsyncCallStackDepth' || method === 'Debugger.setAsyncCallStackDepth') {
      if (!domains?.has('Runtime') && !domains?.has('Debugger')) throw new Error('Debugger agent is not enabled');
      if (!Number.isInteger(p.maxDepth)) throw new Error('Invalid parameters');
      await this.#setDepth(sessionId, p.maxDepth);
      return {};
    }
    if (domain === 'Debugger') {
      switch (method) {
        case 'Debugger.resume':
          if (!this.#paused?.owners.has(sessionId)) throw new Error('Can only perform operation while paused.');
          this.#resumeDebugger('resume');
          return {};
        case 'Debugger.stepInto': case 'Debugger.stepOver': case 'Debugger.stepOut':
          if (!this.#paused?.owners.has(sessionId)) throw new Error('Can only perform operation while paused.');
          this.#resumeDebugger(name);
          return {};
        case 'Debugger.pause':
          if (!this.#debuggers.has(sessionId)) throw new Error('Debugger agent is not enabled');
          if (!this.#paused) await this.#engine.call('Debugger.pause', {});
          return {};
        case 'Debugger.continueToLocation': {
          if (!this.#paused?.owners.has(sessionId)) throw new Error('Can only perform operation while paused.');
          const loc = p.location;
          const serial = DebugSupport.serialFor(loc?.scriptId, CONTEXT);
          if (!serial) throw new Error('No script with passed id.');
          const res = await this.#engine.callWhilePaused('Debugger.getPossibleBreakpoints', {
            serial, startLine: loc.lineNumber || 0, startColumn: loc.columnNumber || 0,
          });
          const first = res.locations?.[0];
          if (!first) throw new Error('Could not resolve target location.');
          this.#resumeDebugger('toPc:' + first.pc);
          return {};
        }
        case 'Debugger.setBreakpointsActive': case 'Debugger.setSkipAllPauses': {
          const key = name === 'setSkipAllPauses' ? 'skip' : 'active';
          if (typeof p[key] !== 'boolean') throw new Error('Invalid parameters');
          this.#breakSettings(sessionId)[key] = p[key];
          this.#syncBreaks();
          return {};
        }
        case 'Debugger.setPauseOnExceptions': {
          if (!this.#debuggers.has(sessionId)) throw new Error('Debugger agent is not enabled');
          const index = ['none', 'caught', 'uncaught', 'all'].indexOf(p.state);
          if (index < 0) throw new Error('Unknown pause on exceptions mode: ' + p.state);
          this.#breakSettings(sessionId).exceptions = index * 2;
          this.#syncBreaks();
          return {};
        }
        case 'Debugger.setBlackboxPatterns': {
          if (!Array.isArray(p.patterns) || p.patterns.some(pat => typeof pat !== 'string')) throw new Error('Invalid parameters');
          let patterns;
          try { patterns = p.patterns.map(pat => new RegExp(pat)); } catch (err) { throw new Error('Pattern parser error: ' + err.message); }
          const st = this.#breakSettings(sessionId);
          st.patterns = patterns;
          st.skipAnonymous = !!p.skipAnonymous;
          return {};
        }
        case 'Debugger.setBlackboxedRanges': {
          if (!this.#sources.has(p.scriptId)) throw new Error('No script with passed id.');
          if (!Array.isArray(p.positions)) throw new Error('Invalid parameters');
          let previous;
          for (const pos of p.positions) {
            if (!Number.isInteger(pos?.lineNumber) || !Number.isInteger(pos?.columnNumber) || pos.lineNumber < 0 || pos.columnNumber < 0) throw new Error('Invalid parameters');
            if (previous && (pos.lineNumber < previous.lineNumber || pos.lineNumber === previous.lineNumber && pos.columnNumber <= previous.columnNumber))
              throw new Error('Input positions array is not sorted or contains duplicate entries.');
            previous = pos;
          }
          const ranges = this.#breakSettings(sessionId).ranges;
          if (p.positions.length) ranges.set(p.scriptId, p.positions); else ranges.delete(p.scriptId);
          return {};
        }
        case 'Debugger.setBreakpointByUrl': {
          if (!this.#debuggers.has(sessionId)) throw new Error('Debugger agent is not enabled');
          const id = 'bp:' + (this.#nextBp++);
          const bp = DebugSupport.breakpoint(this.#breakpoints, sessionId, id, p);
          this.#breakpoints.set(id, bp);
          const locations = [];
          for (const [sid, entry] of this.#sources) {
            const loc = await this.#resolveBreakpointOn(bp, sid, entry);
            if (loc) locations.push(loc);
          }
          return { breakpointId: id, locations };
        }
        case 'Debugger.setBreakpoint': {
          if (!this.#debuggers.has(sessionId)) throw new Error('Debugger agent is not enabled');
          const loc = p.location;
          const entry = this.#sources.get(loc?.scriptId);
          if (!entry) throw new Error('No script with passed id.');
          const id = 'bp:' + (this.#nextBp++);
          const bp = DebugSupport.breakpoint(this.#breakpoints, sessionId, id, p, loc);
          this.#breakpoints.set(id, bp);
          const actualLocation = await this.#resolveBreakpointOn(bp, loc.scriptId, entry);
          if (!actualLocation) { this.#breakpoints.delete(id); throw new Error('Could not resolve breakpoint'); }
          return { breakpointId: id, actualLocation };
        }
        case 'Debugger.removeBreakpoint':
          if (this.#breakpoints.get(p.breakpointId)?.sessionId === sessionId) await this.#removeBreakpoint(p.breakpointId);
          return {};
        case 'Debugger.getPossibleBreakpoints': {
          if (!this.#debuggers.has(sessionId)) throw new Error('Debugger agent is not enabled');
          const start = p.start;
          const entry = this.#sources.get(start?.scriptId);
          if (!entry) throw new Error('No script with passed id.');
          const serial = DebugSupport.serialFor(start.scriptId, CONTEXT);
          const res = await this.#callEngine('Debugger.getPossibleBreakpoints', {
            serial, startLine: start.lineNumber || 0, startColumn: start.columnNumber || 0,
            ...(p.end ? { endLine: p.end.lineNumber || 0, endColumn: p.end.columnNumber || 0 } : {}),
          });
          return { locations: (res.locations || []).map(l => ({ scriptId: start.scriptId, lineNumber: l.lineNumber, columnNumber: l.columnNumber })) };
        }
        case 'Debugger.getScriptSource': {
          if (!this.#debuggers.has(sessionId)) throw new Error('Debugger agent is not enabled');
          const entry = this.#sources.get(p.scriptId);
          if (!entry) throw new Error('No script for id: ' + p.scriptId);
          return { scriptSource: entry.text };
        }
        case 'Debugger.evaluateOnCallFrame': {
          if (!this.#paused?.owners.has(sessionId)) throw new Error('Can only perform operation while paused.');
          const [tok, idx] = String(p.callFrameId ?? '').split('.');
          if (Number(tok) !== this.#paused.token || !this.#paused.rawFrames[Number(idx)]) throw new Error('Call frame not found');
          const frameIndex = this.#paused.rawFrames[Number(idx)].frameIndex;
          return this.#engine.callWhilePaused('Debugger.evaluateOnCallFrame', { ...p, frameIndex });
        }
        case 'Debugger.setVariableValue': {
          if (!this.#paused?.owners.has(sessionId)) throw new Error('Can only perform operation while paused.');
          const [tok, idx] = String(p.callFrameId ?? '').split('.');
          if (Number(tok) !== this.#paused.token || !this.#paused.rawFrames[Number(idx)]) throw new Error('Call frame not found');
          const frameIndex = this.#paused.rawFrames[Number(idx)].frameIndex;
          return this.#engine.callWhilePaused('Debugger.setVariableValue', { ...p, frameIndex });
        }
      }
      return {};
    }
    if (domain !== 'Runtime') return {};
    const { uniqueContextId, ...rest } = p;
    if (this.#paused && ['getProperties', 'callFunctionOn', 'releaseObject', 'releaseObjectGroup'].includes(name)) {
      return this.#engine.callWhilePaused(method, rest);
    }
    if (this.#debuggers.size && (method === 'Runtime.evaluate' || method === 'Runtime.callFunctionOn')) {
      let r2 = rest;
      if (method === 'Runtime.evaluate' && typeof r2._ksExpr === 'number' && typeof Process !== 'undefined' && Process.readCachedExpr) {
        const { _ksExpr, ...r3 } = r2;
        r2 = { ...r3, expression: Process.readCachedExpr(_ksExpr) };
      }
      const text = method === 'Runtime.evaluate' ? r2.expression : r2.functionDeclaration;
      const debugScript = this.#nextScript++;
      if (typeof text === 'string' && text.length <= 1048576) this.#compiling.set(debugScript, { text });
      try { return await this.#engine.call(method, { ...r2, debugScript }); }
      finally { this.#compiling.delete(debugScript); }
    }
    return this.#engine.call(method, rest);
  }
}

// A shared worker stays alive while at least one of its documents is live.
// Its script and any subsequent fetches use the worker URL as the base.
export class SharedWorkers {
  #entries = new Map();
  connect(frame,data) {
    const {url,name,id,port} = data;
    const storageSite = frame.page.context.storageSite(frame.page);
    const key = JSON.stringify([storageSite,frame.originKey,name,name ? '' : url]);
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
      const source = {page,origin,originKey,storageSite,url,site:url,id:sourceId,loaderId:newId(),charset:'UTF-8',
        controller:page.context.services?.controllerFor(url,storageSite),networkChanged() {},console:(...args)=>source.page.main.console(...args)};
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
    for (const {source:f} of this.#entries.values()) if (f.origin === origin && f.storageSite === controller.reg.storageSite && (all || f.controller === controller))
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
