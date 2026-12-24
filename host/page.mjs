// A page target: its frames, and the CDP methods of its sessions.
import { readFile, readdir } from 'node:fs/promises';
import { basename, extname } from 'node:path';
import { DomInspector, highlightPaths, highlightQuads, highlightSingleQuad } from './dom-inspector.mjs';
import { StyleUpdates } from './style-updates.mjs';
import { SceneRecorder } from './scene.mjs';
import { Frame } from './frame.mjs';
import { TabHistory } from './history.mjs';
import { PageNetwork } from './network.mjs';
import { scriptHash } from './encoding.mjs';
import { newId } from './common.mjs';
import { DebugSupport } from './engine.mjs';

// Advertise the headless shell so clients can install their default fonts.
export const USER_AGENT = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/151.0.0.0 Safari/537.36';
const MIME = { '.txt': 'text/plain', '.html': 'text/html', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.gif': 'image/gif', '.pdf': 'application/pdf', '.csv': 'text/csv', '.svg': 'image/svg+xml' };
async function inputFiles(paths, directory) {
  const files = [];
  const add = async (path, relative) => {
    files.push({name:basename(path), type:MIME[extname(path).toLowerCase()] ?? '',
      path:relative, bytes:await readFile(path, 'latin1')});
  };
  if (directory && paths.length) {
    if (paths.length !== 1) throw Error('Expected one input directory');
    const visit = async (path, relative) => {
      const entries = await readdir(path, {withFileTypes:true});
      for (const entry of entries) {
        const child = path + '/' + entry.name, name = relative + '/' + entry.name;
        if (entry.isDirectory()) await visit(child, name);
        else if (entry.isFile()) await add(child, name);
      }
    };
    const root = paths[0].replace(/\/+$/, '');
    await visit(root, basename(root));
  } else {
    for (const path of paths) await add(path, '');
  }
  return files;
}
// A node's id in CDP holds the number of its frame above this many bits' worth.
const NODE_STEP = 2 ** 32;
const HANDLE_STEP = 2 ** 24;

export class Page {
  sessions = new Map(); // sessionId -> Set of enabled domains
  parents = new Map(); // sessionId -> session that asked for it
  autoAttach = new Map(); // page session -> pause new workers
  #waiting = new Set();
  #focusClients = new Set();
  #emulatedFocus = false;
  #resume;
  startup = null;
  opener = null; // id of the page that opened this one
  openerReachable = false;
  metrics = {};
  // The size a script opened the window with, while a client sets none.
  windowMetrics = null;
  bypassCSP = false;
  scriptsDisabled = false;
  focused; // the frame that gets key events
  sessionStorage = new Map(); // origin -> items
  userAgent = USER_AGENT;
  touch = +(process.env.KS_TOUCH ?? 0); // touch points; WPT's runs of Chrome have touch events
  #ignoreInput = new Set();
  #nodeTraces = new Set();
  #traceEpoch = 0;
  #traceRanges = new Map();
  #frames = new Map(); // number -> frame
  #nextFrame = 0;
  #nextEntry = 0;
  tabHistory = new TabHistory(this);
  #nextContext = 1;
  #worlds = [];
  #scripts = new Map();
  #nextScript = 1;
  #inspected = new Map(); // CDP session -> last five selected nodes, newest first
  #formatters = new Map(); // session -> pending console delivery
  #formatting = new Map(); // frame -> active formatter calls
  #compiled = new Map(); // Runtime session -> one-shot scripts
  #domInspectors = new Map();
  #domClients = new Set();
  #domNodes = new Map(); // session -> frame -> local id -> exposed children
  #domExpanded = new Map(); // sessionId -> Map<frame, Set<localId>>
  #axClients = new Set();
  #highlights = new Map();
  #styleUpdates = new Map();
  #styleClients = new Set();
  #sheets = new Map();
  #debuggers = new Set();
  #compiling = new Map();
  #breakOptions = new Map();
  #breakpoints = new Map();
  #bpByPc = new Map(); // engine.owner -> Map<pc, Set<bpId>>
  #nextBp = 1;
  #paused = new Map(); // engine.owner -> stop
  #stepping = new Map(); // engine.owner -> stepCmd
  #pauseId = 0;
  debugMask;
  #traceClients = new Map();
  asyncDepth = 0;
  #sources = new Map();
  #sourceUnits = 0;
  #violationClients = new Map();
  violationLimits;
  #diagnostics = [];
  #diagnosticUnits = 0;
  #bindings = new Map(); // session -> name -> registration
  #fontOverrides = new Map();
  get #fontFamilies() {
    if (!this.#fontOverrides.size) return undefined;
    return Object.assign(Object.create(null), ...this.#fontOverrides.values());
  }
  async #applyFonts() {
    if (this.#closed) return;
    const fontFamilies = this.#fontFamilies ?? {};
    await Promise.all([...this.main.tree()].filter(f => f.base).map(f => {
      if (f.engine?.isLazy) { f.engine.updateLazy(c => { c.fontFamilies = this.#fontFamilies; }); return; }
      return f.call('Page.setFontFamilies', {fontFamilies}).catch(() => {});
    }));
  }
  #mediaOverrides = new Map(); // sessionId -> Emulation.setEmulatedMedia params
  get #media() {
    let last = {};
    for (const v of this.#mediaOverrides.values()) last = v;
    return last;
  }
  async #applyMedia() {
    if (this.#closed) return;
    const media = this.#media;
    await Promise.all([...this.main.tree()].filter(f => f.base).map(async f => {
      if (f.engine?.isLazy) { f.engine.updateLazy(c => { c.media = media; }); return; }
      await f.call('Emulation.setEmulatedMedia', media).catch(() => {});
      if (f.engine) await f.hook('mediaChanged').catch(() => {});
    }));
  }
  #dragFrame = null;
  #dragSource = null;
  #touchFrame = null;
  #touchActive = 0;
  #interceptDrags = new Set();
  #hoverFrame = null;
  #mouseQueue = Promise.resolve();
  #grab = null; // the frame the mouse button went down in
  #dialog = null;
  #streams = new Map();
  #scenes;
  #cast = null;
  #castSequence = 0;
  #cacheOverrides = new Set();
  #chooser = false;
  #closed = false;

  constructor(browser, context, opening = {}) {
    Object.assign(this, opening, { browser, context });
    this.layoutMode = browser.layoutMode;
    this.network = new PageNetwork(this);
    this.main = this.focused = new Frame(this);
    this.main.commit({ url: 'about:blank', html: '', mime: 'text/html', loaderId: this.main.loaderId, keep: !!this.popup, lazy: !this.popup && !this.opener });
  }

  // Auto-attached clients install bindings and init scripts before a
  // new target's first navigation. Each client owns its own pause.
  get isWaitingForStart() { return this.#waiting.size > 0; }
  pauseStart(sessionId) {
    this.#waiting.add(sessionId);
    if (!this.startup) this.startup = new Promise(resolve => { this.#resume = resolve; });
  }
  #resumeStart(sessionId) {
    if (!this.#waiting.delete(sessionId) || this.#waiting.size) return;
    this.#resume();
    this.#resume = this.startup = null;
  }

  // Every focus-emulating client keeps the document visible. Chromium
  // applies the most recent focus setting to the whole page, however.
  get hidden() { return this.background && !this.#focusClients.size; }
  get tabBlurred() { return this.background && !this.#emulatedFocus; }
  setBackground(background) {
    const hidden = this.hidden, blurred = this.tabBlurred;
    this.background = background;
    if (hidden !== this.hidden || blurred !== this.tabBlurred) this.#visibility(false);
  }
  #emulateFocus(session, enabled) {
    const hidden = this.hidden, blurred = this.tabBlurred;
    if (enabled) this.#focusClients.add(session);
    else this.#focusClients.delete(session);
    this.#emulatedFocus = !!enabled;
    if (hidden !== this.hidden || blurred !== this.tabBlurred) this.#visibility(true);
    return {};
  }
  #visibility(emulation) {
    if (this.#closed) return;
    // Keep these commands ordered with evaluation, without waiting on
    // a renderer that may be blocked by a dialog or a pending navigation.
    for (const frame of this.main.tree()) if (frame.engine && frame.base) {
      if (frame.engine.isLazy) frame.engine.updateLazy(c => { c.opts.hidden = this.hidden; c.opts.tabBlurred = this.tabBlurred; });
      else frame.hook('visibility', {hidden:this.hidden, blurred:this.tabBlurred, emulation}).catch(()=>{});
    }
  }

  // A popup can be opened by a subframe. Resolve its stable frame
  // number on demand so the popup cannot keep a removed frame alive.
  get openerFrame() {
    const parent = this.openerReachable && this.browser.page(this.opener);
    return parent ? parent.#frames.get(this.openerNumber) : undefined;
  }
  get id() { return this.main.id; }
  get url() { return this.main.url; }
  get info() {
    const { title, targetURL: url } = this.main;
    return { targetId: this.id, type: 'page', title: title || url, url, attached: this.sessions.size > 0, canAccessOpener: this.openerReachable, ...(this.opener ? { openerId: this.opener, openerFrameId: this.openerFrameId } : {}), browserContextId: this.context.id };
  }
  close() {
    if (this.#closed) return;
    this.#closed = true;
    this.#stopCast();
    this.#scenes?.stop();
    for (const state of this.#styleUpdates.values()) state.stop(true);
    this.#styleUpdates.clear();
    this.main.close('page closed');
  }

  // Keep only small, serializable messages for late subscribers. Large
  // entries still reach live clients without displacing the whole history.
  #record(domain,method,params,units) {
    if (units > 65536) return;
    this.#diagnostics.push({domain,method,params,units});
    this.#diagnosticUnits += units;
    while (this.#diagnostics.length > 200 || this.#diagnosticUnits > 131072)
      this.#diagnosticUnits -= this.#diagnostics.shift().units;
  }
  // Measure once at the lowest requested threshold. Filter the samples
  // for each client when the event arrives.
  async #watchViolations(session, config) {
    if (config) {
      const limits = new Map();
      for (const setting of config) {
        if (typeof setting?.name !== 'string' || !Number.isFinite(setting.threshold))
          throw new Error('Each violation requires a name and a numeric threshold');
        if (setting.threshold >= 0) limits.set(setting.name, setting.threshold);
        else limits.delete(setting.name);
      }
      this.#violationClients.set(session, limits);
    } else if (!this.#violationClients.delete(session)) return;
    if (this.#closed) return;
    const min = {};
    for (const name of ['longTask', 'longLayout', 'handler', 'recurringHandler']) {
      for (const client of this.#violationClients.values()) {
        const threshold = client.get(name);
        if (threshold !== undefined && (min[name] === undefined || threshold < min[name])) min[name] = threshold;
      }
    }
    this.violationLimits = this.#violationClients.size ? min : undefined;
    await Promise.all([...this.main.tree()].filter(f => f.base && f.engine)
      .map(f => f.hook('watchViolations', min).catch(() => {})));
  }
  violation({name, label, duration}) {
    if (!this.#violationClients.size) return;
    const time = Math.round(duration) + 'ms';
    const text = name === 'longLayout' ? 'Forced reflow while executing JavaScript took ' + time :
      name === 'longTask' ? 'Long task took ' + time : "'" + label + "' handler took " + time;
    const entry = {source:'violation',level:'verbose',timestamp:Date.now(),text,lineNumber:0};
    for (const [session, client] of this.#violationClients) {
      if (client.get(name) <= duration && this.sessions.get(session)?.has('Log'))
        this.#sendEvent(session, 'Log.entryAdded', {entry});
    }
  }
  #forgetDiagnostics(remove) {
    this.#diagnostics = this.#diagnostics.filter(event => {
      if (!remove(event)) return true;
      this.#diagnosticUnits -= event.units;
      return false;
    });
  }
  resourceError(url,networkRequestId,reason) {
    const entry = {source:'network',level:'error',text:'Failed to load resource: '+reason,
      timestamp:Date.now(),url,networkRequestId};
    this.emit('Log','Log.entryAdded',{entry});
  }
  // A preview can run page code. Only ask the owning frame when a client
  // requested formatting, and don't recursively format logs from a formatter.
  async #addPreviews(frame, args) {
    const values = args.filter(v => v?.objectId && (v.type === 'object' || v.type === 'function'));
    if (!values.length) return;
    this.#formatting.set(frame,(this.#formatting.get(frame) || 0)+1);
    try {
      const previews = await frame.hook('customPreviews',values.map(v => v.objectId));
      if (previews) for (let i=0; i<values.length; i++) if (previews[i]) values[i].customPreview = previews[i];
    } catch {
      // A navigation or a broken formatter must leave the ordinary preview usable.
    } finally {
      const n = this.#formatting.get(frame)-1;
      if (n) this.#formatting.set(frame,n);
      else this.#formatting.delete(frame);
    }
  }
  #sendEvent(sessionId,method,params) {
    const state = method === 'Runtime.consoleAPICalled' && this.#formatters.get(sessionId);
    if (!state) return this.browser.send({sessionId,method,params});
    const frame = this.#frameOf(params), base = frame.base;
    const nested = this.#formatting.has(frame);
    // Keep console order and leave the recorded event and other clients alone.
    state.pending = state.pending.then(async () => {
      if (frame.base !== base) return;
      const args = params.args.map(v => ({...v}));
      if (!nested) await this.#addPreviews(frame,args);
      if (frame.base === base && this.sessions.get(sessionId)?.has('Runtime'))
        this.browser.send({sessionId,method,params:{...params,args}});
    });
  }
  #callMaybePaused(frame, method, p) {
    const owner = frame.engine?.owner;
    if (owner && this.#paused.has(owner)) return frame.engine.callWhilePaused(method, p);
    return frame.call(method, p);
  }
  #runtimeCall(sessionId,frame,method,p) {
    const state = this.#formatters.get(sessionId), base = frame.base;
    const request = this.#callMaybePaused(frame, method, p);
    if (!state) return request;
    return request.then(async result => {
      await state.pending;
      if (p.generatePreview && !p.returnByValue && !result.exceptionDetails && frame.base === base) {
        const values = method === 'Runtime.getProperties' ? result.result.map(d => d.value) : [result.result];
        await this.#addPreviews(frame,values);
      }
      return result;
    });
  }
  singleNetSession() {
    if (this.sessions.size !== 1) return null;
    for (const [id, domains] of this.sessions) return domains.has('Network') ? id : null;
    return null;
  }
  // Sends an event to the sessions that enabled `domain` ('' for all).
  emit(domain, method, params) {
    if (method === 'Runtime.consoleAPICalled' || method === 'Log.entryAdded') {
      // Arguments are CDP RemoteObjects. A call can have no arguments,
      // and symbols, undefined and object previews have no string value.
      // Charge the whole event, including later arguments and stack frames.
      this.#record(domain,method,params,JSON.stringify(params).length);
    }
    for (const [id, domains] of this.sessions) {
      if (domain && !domains.has(domain)) continue;
      if (method === 'Runtime.bindingCalled') {
        const list = this.#bindings.get(id)?.get(params.name);
        if (!list?.length) continue;
        const base = this.#frameOf(params).base;
        if (!list.some(b => (b.contextId ?? (base + b.world)) === params.executionContextId)) continue;
      }
      this.#sendEvent(id,method,params);
    }
  }
  infoChanged() { if (this.main && this.browser.page(this.id)) this.browser.emit('Target.targetInfoChanged', { targetInfo: this.info }); }
  cookiesChanged(from) { for (const f of this.main.tree()) if (f !== from && !f.opaque && /^https?:/.test(f.site)) f.engine?.fetched(-1, { cookies: this.context.cookies.forScript(f.site) }); }
  // ------------------------------------------------------------ frames
  adopt(frame) { this.#frames.set(this.#nextFrame, frame); return this.#nextFrame++; }
  frameByNumber(n) { return this.#frames.get(n); }
  abandon(frame) {
    this.clearTools(frame);
    this.#frames.delete(frame.number);
    if (this.focused === frame) this.focused = this.main;
    if (this.#grab === frame) this.#grab = null;
    if (this.#hoverFrame === frame) this.#hoverFrame = null;
    if (this.#touchFrame === frame) { this.#touchFrame = null; this.#touchActive = 0; }
    if (this.#dragFrame === frame) this.#dragFrame = null;
    if (this.#dragSource?.frame === frame) this.#dragSource = null;
    this.dropDialog(frame);
  }
  crashed(frame) {
    if (!frame.main || this.#closed) return;
    this.#stopCast();
    this.#scenes?.stop();
    this.emit('', 'Inspector.targetCrashed', {});
    this.browser.emit('Target.targetCrashed', { targetId: this.id, status: 'crashed', errorCode: 1 });
  }
  nextEntry() { return ++this.#nextEntry; }
  nextContext(step) { const id = this.#nextContext; this.#nextContext += step; return id; }
  // What every new document of the page starts with.
  documentSetup() {
    const scripts = [...this.#scripts.values()];
    const bindings = [];
    for (const entries of this.#bindings.values()) for (const list of entries.values()) for (const binding of list) {
      if (binding.contextId === undefined) bindings.push(binding);
    }
    return { media: this.#media, fontFamilies: this.#fontFamilies, traceNodes:this.#nodeTraces.size ? this.#traceEpoch : 0, bindings, scripts: scripts.filter(s => !s.world).map(s => s.source), worldScripts: scripts.filter(s => s.world).map(s => ({ world: this.#worlds.indexOf(s.world) + 1, source: s.source })) };
  }
  // Every change of subscribers starts a new interval. A node stores
  // one number even if several inspectors were watching its creation.
  async #traceNodes(sessionId, enable) {
    if (this.#nodeTraces.has(sessionId) === enable) return {};
    const epoch = ++this.#traceEpoch;
    const ranges = this.#traceRanges.get(sessionId) ?? [];
    if (enable) {
      this.#nodeTraces.add(sessionId);
      ranges.push({start:epoch,end:Infinity});
      this.#traceRanges.set(sessionId,ranges);
    } else {
      this.#nodeTraces.delete(sessionId);
      ranges[ranges.length-1].end = epoch;
    }
    const settings = {enable:this.#nodeTraces.size > 0,epoch};
    await Promise.all([...this.main.tree()].filter(f => f.engine && f.base).map(
      f => f.call('DOM.setNodeStackTracesEnabled',settings)));
    return {};
  }
  #stopTracing(sessionId) {
    const stopping = this.#traceNodes(sessionId,false);
    this.#traceRanges.delete(sessionId);
    return stopping;
  }
  #dom(sessionId) {
    if (!this.#domInspectors.has(sessionId)) this.#domInspectors.set(sessionId,new DomInspector(NODE_STEP));
    return this.#domInspectors.get(sessionId);
  }
  #stopDom(sessionId) {
    this.#highlights.delete(sessionId);
    this.#inspected.delete(sessionId);
    this.#domNodes.delete(sessionId);
    this.#domExpanded.delete(sessionId);
    this.#domInspectors.get(sessionId)?.forget();
    this.#domInspectors.delete(sessionId);
    if (this.#domClients.delete(sessionId) && !this.#domClients.size && !this.#closed) {
      for (const f of this.main.tree()) if (f.base) f.hook('watchDom', false).catch(() => {});
    }
    return this.#stopTracing(sessionId);
  }
  watchDom(frame) {
    if (this.#domClients.size && frame.base) return frame.hook('watchDom', true).catch(() => {});
  }
  #recordDom(sessionId, frame, items) {
    if (!this.#domClients.has(sessionId) || !frame) return;
    let byFrame = this.#domNodes.get(sessionId);
    if (!byFrame) this.#domNodes.set(sessionId, byFrame = new Map());
    let expByFrame = this.#domExpanded.get(sessionId);
    if (!expByFrame) this.#domExpanded.set(sessionId, expByFrame = new Map());
    const walk = (f, list) => {
      let known = byFrame.get(f);
      if (!known) byFrame.set(f, known = new Map());
      let expanded = expByFrame.get(f);
      if (!expanded) expByFrame.set(f, expanded = new Set());
      const stack = list.slice();
      while (stack.length) {
        const cur = stack.pop();
        if (!cur) continue;
        const id = typeof cur === 'number' ? cur : cur.nodeId;
        const local = id % NODE_STEP;
        if (id > 0 && !known.has(local)) known.set(local, null);
        if (typeof cur === 'number') continue;
        const push = child => {
          if (id > 0 && child.nodeId > 0) {
            if (!known.get(local)) known.set(local, new Set());
            known.get(local).add(child.nodeId % NODE_STEP);
          }
          stack.push(child);
        };
        if (Array.isArray(cur.children)) {
          if (id > 0) expanded.add(id % NODE_STEP);
          for (const ch of cur.children) push(ch);
        }
        if (Array.isArray(cur.shadowRoots)) for (const sr of cur.shadowRoots) push(sr);
        if (cur.templateContent) push(cur.templateContent);
        if (cur.contentDocument && cur.frameId) {
          const cf = [...this.#frames.values()].find(x => x.id === cur.frameId);
          if (cf) walk(cf, [cur.contentDocument]);
        }
      }
    };
    walk(frame, items);
  }
  async #attachContentDocs(frame, node, depth, pierce) {
    if (!node || typeof node !== 'object') return node;
    const key = node.frameKey;
    if (key !== undefined) delete node.frameKey;
    if (key) {
      const child = frame.children.get(key);
      if (child) {
        node.frameId = child.id;
        if (pierce && depth !== 0 && child.engine && child.base) {
          const nextD = depth < 0 ? -1 : depth - 1;
          try {
            const { root } = await this.#call(child, 'DOM.getDocument', { depth: nextD, pierce: true });
            node.contentDocument = await this.#attachContentDocs(child, root, nextD, true);
          } catch {}
        }
      }
    }
    const nextD = depth < 0 ? -1 : depth > 0 ? depth - 1 : 0;
    if (Array.isArray(node.children)) {
      for (const ch of node.children) await this.#attachContentDocs(frame, ch, nextD, pierce);
    }
    if (Array.isArray(node.shadowRoots)) {
      const sd = pierce && depth !== 0 ? nextD : 0;
      for (const sr of node.shadowRoots) await this.#attachContentDocs(frame, sr, sd, pierce);
    }
    if (node.templateContent) {
      const td = pierce && depth !== 0 ? nextD : 0;
      await this.#attachContentDocs(frame, node.templateContent, td, pierce);
    }
    return node;
  }
  domMuts(frame, muts) {
    if (!this.#domClients.size || !Array.isArray(muts) || !muts.length) return;
    const at = frame.number * NODE_STEP;
    for (const sessionId of this.#domClients) {
      const known = this.#domNodes.get(sessionId)?.get(frame);
      if (!known || !known.size) continue;
      const expanded = this.#domExpanded.get(sessionId)?.get(frame);
      const exposeChild = (parent, id) => {
        if (!known.get(parent)) known.set(parent, new Set());
        known.get(parent).add(id);
        if (!known.has(id)) known.set(id, null);
      };
      let overflow = false;
      for (const m of muts) {
        if (m.k === 7) { overflow = true; break; }
        if (m.k === 1) {
          if (!known.has(m.p)) continue;
          if (expanded?.has(m.p)) {
            const node = JSON.parse(JSON.stringify(m.node));
            if (at) this.#shiftNodes(node, at);
            exposeChild(m.p, m.node.nodeId);
            this.browser.send({ sessionId, method: 'DOM.childNodeInserted', params: {
              parentNodeId: m.p + at, previousNodeId: m.prev ? m.prev + at : 0, node
            }});
            if (node.nodeType === 1) this.#updates(sessionId).expose(frame, [node]).catch(() => {});
          } else {
            this.browser.send({ sessionId, method: 'DOM.childNodeCountUpdated', params: {
              nodeId: m.p + at, childNodeCount: m.cnt
            }});
          }
        } else if (m.k === 2) {
          if (!known.has(m.p)) continue;
          // Removing an exposed ancestor also releases its descendants.
          // They can still be mutated through script references, but the
          // client no longer has that subtree in its document.
          known.get(m.p)?.delete(m.id);
          const removed = [m.id];
          while (removed.length) {
            const id = removed.pop();
            const children = known.get(id);
            if (children) for (const child of children) removed.push(child);
            known.delete(id);
            expanded?.delete(id);
          }
          if (expanded?.has(m.p)) {
            this.browser.send({ sessionId, method: 'DOM.childNodeRemoved', params: {
              parentNodeId: m.p + at, nodeId: m.id + at
            }});
          } else {
            this.browser.send({ sessionId, method: 'DOM.childNodeCountUpdated', params: {
              nodeId: m.p + at, childNodeCount: m.cnt
            }});
          }
        } else if (m.k === 3) {
          if (!known.has(m.id)) continue;
          this.browser.send({ sessionId, method: 'DOM.attributeModified', params: {
            nodeId: m.id + at, name: m.name, value: m.val
          }});
          if (m.name === 'style') {
            this.browser.send({ sessionId, method: 'DOM.inlineStyleInvalidated', params: { nodeIds: [m.id + at] } });
          }
        } else if (m.k === 4) {
          if (!known.has(m.id)) continue;
          this.browser.send({ sessionId, method: 'DOM.attributeRemoved', params: {
            nodeId: m.id + at, name: m.name
          }});
          if (m.name === 'style') {
            this.browser.send({ sessionId, method: 'DOM.inlineStyleInvalidated', params: { nodeIds: [m.id + at] } });
          }
        } else if (m.k === 5) {
          if (!known.has(m.id)) continue;
          this.browser.send({ sessionId, method: 'DOM.characterDataModified', params: {
            nodeId: m.id + at, characterData: m.val
          }});
        } else if (m.k === 6) {
          if (!known.has(m.p)) continue;
          const root = JSON.parse(JSON.stringify(m.node));
          if (at) this.#shiftNodes(root, at);
          exposeChild(m.p, m.node.nodeId);
          this.browser.send({ sessionId, method: 'DOM.shadowRootPushed', params: {
            hostId: m.p + at, root
          }});
        }
      }
      if (overflow) {
        known.clear();
        expanded?.clear();
        this.browser.send({ sessionId, method: 'DOM.documentUpdated', params: {} });
      }
    }
  }
  #updates(sessionId) {
    if (!this.#styleUpdates.has(sessionId)) {
      this.#styleUpdates.set(sessionId, new StyleUpdates(sessionId, NODE_STEP, nodeId => {
        this.browser.send({sessionId,method:'CSS.computedStyleUpdated',params:{nodeId}});
      }));
    }
    return this.#styleUpdates.get(sessionId);
  }
  async accessibilityLoaded(frame) {
    if (!this.#axClients.size) return;
    const base = frame.base, watch = [...this.#axClients];
    const result = await frame.hook('accessibility', {
      method:'getRootAXNode', frameId:frame.id, base, offset:frame.number * NODE_STEP, watch
    }).catch(()=>null);
    if (!result?.node || frame.base !== base) return;
    for (const sessionId of watch) if (this.#axClients.has(sessionId))
      this.browser.send({sessionId,method:'Accessibility.loadComplete',params:{root:result.node}});
  }
  accessibilityChanged(frame,{session,base,nodes}) {
    if (this.#axClients.has(session) && frame.base === base)
      this.browser.send({sessionId:session,method:'Accessibility.nodesUpdated',params:{nodes}});
  }
  ariaNotified(frame,{backendId,announcement,priority}) {
    if (!this.#axClients.size || !frame.base) return;
    const params = { frameId:frame.id, backendDOMNodeId:backendId + frame.number * NODE_STEP, announcement, priority };
    for (const sessionId of this.#axClients)
      this.browser.send({sessionId,method:'Kitesurf.ariaNotification',params});
  }
  #stopAX(sessionId) {
    if (!this.#axClients.delete(sessionId) || this.#closed) return;
    for (const frame of this.main.tree()) if (frame.engine && frame.base)
      frame.hook('releaseAX',sessionId).catch(()=>{});
  }
  styleUpdate(frame,data) { this.#styleUpdates.get(data.session)?.changed(frame,data); }
  watchStyles(frame) {
    if (this.#styleClients.size && frame.base) return frame.hook('watchStyles',true).catch(() => {});
  }
  sheetEvent(frame,{event,id,header}) {
    if (!this.#styleClients.size) return;
    const styleSheetId = 'style-sheet-' + frame.base + '-' + id;
    if (event === 'Added') {
      if (header.ownerNode) header.ownerNode += frame.number * NODE_STEP;
      Object.assign(header,{frameId:frame.id,styleSheetId});
      this.#sheets.set(styleSheetId,{frame,id,header});
      this.emit('CSS','CSS.styleSheetAdded',{header});
    } else if (this.#sheets.has(styleSheetId)) {
      if (event === 'Removed') this.#sheets.delete(styleSheetId);
      this.emit('CSS','CSS.styleSheet'+event,{styleSheetId});
    }
  }
  #stopStyles(sessionId) {
    this.#styleUpdates.get(sessionId)?.stop(false);
    if (!this.#styleClients.delete(sessionId) || this.#styleClients.size) return;
    this.#sheets.clear();
    for (const f of this.main.tree()) if (f.base) f.hook('watchStyles',false).catch(() => {});
  }
  #forgetSource(id) {
    for (const opts of this.#breakOptions.values()) opts.ranges.delete(id);
    this.#sourceUnits -= this.#sources.get(id).text.length;
    this.#sources.delete(id);
  }
  watchScripts(frame) {
    if (!this.#debuggers.size || !frame.base) return;
    const base = frame.base;
    return frame.hook('watchScripts', true).then(entries => {
      if (base === frame.base) for (const entry of entries ?? []) this.parsed(frame,entry);
    }).catch(() => {});
  }
  // Chromium captures one shared stack at the largest requested depth.
  // Runtime and Debugger update the same setting within a session.
  async #setDepth(session, depth) {
    if (depth > 0) this.#traceClients.set(session, Math.min(32, depth));
    else if (!this.#traceClients.delete(session)) return;
    let next = 0;
    for (const n of this.#traceClients.values()) next = Math.max(next, n);
    if (next === this.asyncDepth || this.#closed) return;
    this.asyncDepth = next;
    const updates = [];
    for (const f of this.main.tree()) if (f.base && f.engine) {
      const sent = f.hook('asyncDepth', next).catch(() => {});
      if (!this.#paused.has(f.engine.owner)) updates.push(sent);
    }
    await Promise.all(updates);
  }
  fixStackTrace(frame, st) { DebugSupport.fixStackTrace(st, frame.base); }
  #breakSettings(session) {
    let opts = this.#breakOptions.get(session);
    if (!opts) {
      opts = {skip:false, active:true, exceptions:0, patterns:[], skipAnonymous:false, ranges:new Map()};
      this.#breakOptions.set(session, opts);
    }
    return opts;
  }
  #stopMask(session) {
    const state = this.#breakSettings(session);
    return state.skip ? 0 : (state.active ? 1 : 0) | state.exceptions;
  }
  #syncBreaks() {
    // Bit 8 keeps script notifications active while all stops are skipped.
    let mask = this.#debuggers.size ? 8 : 0;
    for (const session of this.#debuggers) mask |= this.#stopMask(session);
    if (this.#closed || this.debugMask === (this.#debuggers.size ? mask : undefined)) return;
    this.debugMask = this.#debuggers.size ? mask : undefined;
    // Do not wait on a suspended process. The write precedes its next command.
    for (const f of this.main.tree()) if (f.base && f.engine) f.hook('debugMask', mask).catch(() => {});
  }
  #ignored(session, top, range) {
    return DebugSupport.isBlackboxed(this.#breakOptions.get(session), top, range);
  }
  #pausedForSession(sessionId) {
    for (const stop of this.#paused.values()) if (stop.owners.has(sessionId)) return stop;
    return null;
  }
  #pausedForCallFrame(callFrameId) {
    const [tok, idx] = String(callFrameId ?? '').split('.');
    const token = Number(tok), index = Number(idx);
    for (const stop of this.#paused.values()) {
      if (stop.token === token && stop.rawFrames[index]) return { stop, frameIndex: stop.rawFrames[index].frameIndex };
    }
    return null;
  }
  async #resolveBreakpointOn(bp, scriptId, entry) {
    if (!entry || !entry.frame.engine || bp.resolved.has(scriptId)) return null;
    if (bp.scriptId ? bp.scriptId !== scriptId : !DebugSupport.matchesBreakpoint(bp, entry.params)) return null;
    const serial = DebugSupport.serialFor(scriptId, entry.frame.base);
    if (!serial) return null;
    const res = await this.#callMaybePaused(entry.frame, 'Debugger.setBreakpoint', {
      serial, lineNumber: bp.lineNumber, columnNumber: bp.columnNumber || 0,
    }).catch(() => null);
    if (!res || res.pc === undefined) return null;
    const location = { scriptId, lineNumber: res.lineNumber, columnNumber: res.columnNumber };
    const owner = entry.frame.engine.owner;
    bp.resolved.set(scriptId, { frame: entry.frame, owner, pc: res.pc, location });
    let byPc = this.#bpByPc.get(owner);
    if (!byPc) { byPc = new Map(); this.#bpByPc.set(owner, byPc); }
    let set = byPc.get(res.pc);
    if (!set) { set = new Set(); byPc.set(res.pc, set); }
    set.add(bp.id);
    return location;
  }
  async #removeBreakpoint(bpId) {
    const bp = this.#breakpoints.get(bpId);
    if (!bp) return;
    this.#breakpoints.delete(bpId);
    for (const { frame, owner, pc } of bp.resolved.values()) {
      const byPc = this.#bpByPc.get(owner);
      const set = byPc?.get(pc);
      if (set) {
        set.delete(bpId);
        if (!set.size) {
          byPc.delete(pc);
          if (!byPc.size) this.#bpByPc.delete(owner);
          if (frame.engine) await this.#callMaybePaused(frame, 'Debugger.removeBreakpoint', { pc }).catch(() => {});
        }
      }
    }
  }
  async paused(frame, message) {
    const engine = frame.engine;
    const owner = engine?.owner;
    if (this.#closed || !owner || this.#paused.has(owner) || !this.#debuggers.size) {
      engine?.answerDialog(false, '');
      return;
    }
    const token = ++this.#pauseId;
    const callFrames = message.frames.map((f,index) => {
      let scriptId = f.serial < 0 ? frame.base + '.' + -f.serial : String(f.serial || 0);
      if (!this.#sources.has(scriptId) && f.url) {
        for (const [id, source] of this.#sources)
          if (source.frame === frame && source.params.url === f.url) scriptId = id;
      }
      const location = {scriptId,lineNumber:f.lineNumber || 0,columnNumber:f.columnNumber || 0};
      return {callFrameId:token+'.'+index, functionName:f.functionName, location,
        ...(f.begin ? {functionLocation:{scriptId,...f.begin}} : {}),
        url:f.url || this.#sources.get(scriptId)?.params.url || '', scopeChain:f.scopeChain || [], this:f.this};
    });
    const hitBreakpoints = [];
    if (message.bpPc !== undefined) {
      const bpIds = this.#bpByPc.get(owner)?.get(message.bpPc);
      if (bpIds) {
        for (const id of bpIds) {
          const bp = this.#breakpoints.get(id);
          if (!bp || !(this.#stopMask(bp.sessionId) & 1)) continue;
          if (bp.condition) {
            const r = await engine.callWhilePaused('Debugger.evaluateOnCallFrame', {
              frameIndex: message.frames[0]?.frameIndex ?? 0, expression: bp.condition, returnByValue: true,
            }).catch(() => null);
            if (!r || r.exceptionDetails || !r.result?.value) continue;
          }
          hitBreakpoints.push(id);
        }
      }
      if (!hitBreakpoints.length) {
        const stepCmd = this.#stepping.get(owner);
        engine.answerDialog(stepCmd ? true : false, stepCmd || '');
        return;
      }
    }
    const data = message.exception && {...message.exception,uncaught:message.uncaught};
    const kind = data ? (message.uncaught ? 4 : 2) : 1;
    const top = callFrames[0];
    const owners = new Set();
    for (const session of this.#debuggers) {
      if (top && (this.#stopMask(session) & kind) && !this.#ignored(session,top,message.frames[0])) owners.add(session);
    }
    if (!owners.size) {
      const stepCmd = this.#stepping.get(owner);
      engine?.answerDialog(stepCmd ? true : false, stepCmd || '');
      return;
    }
    this.#stepping.delete(owner);
    if (message.asyncStackTrace) DebugSupport.fixStackTrace(message.asyncStackTrace, frame.base);
    const params = {callFrames,reason:message.rejection ? 'promiseRejection' : data ? 'exception' : 'other',hitBreakpoints};
    if (data) params.data = data;
    if (message.asyncStackTrace) params.asyncStackTrace = message.asyncStackTrace;
    this.#paused.set(owner, {frame, engine, owner, owners, token, rawFrames: message.frames, params, kind, top});
    for (const session of owners) this.#sendEvent(session, 'Debugger.paused', DebugSupport.pauseFor(params, this.#breakpoints, session));
  }
  #resumeDebugger(stop, cmd = 'resume') {
    if (!stop) return;
    if (!this.#paused.delete(stop.owner)) return;
    if (cmd === 'stepInto' || cmd === 'stepOver' || cmd === 'stepOut') this.#stepping.set(stop.owner, cmd);
    else this.#stepping.delete(stop.owner);
    if (cmd && cmd !== 'resume') stop.engine?.answerDialog(true, cmd);
    else stop.engine?.answerDialog(false, '');
    for (const session of stop.owners) this.#sendEvent(session, 'Debugger.resumed', {});
  }
  #stopDebugger(sessionId) {
    this.#breakOptions.delete(sessionId);
    for (const [id, bp] of [...this.#breakpoints]) if (bp.sessionId === sessionId) this.#removeBreakpoint(id).catch(() => {});
    for (const stop of [...this.#paused.values()]) {
      if (stop.owners.delete(sessionId) && !stop.owners.size) this.#resumeDebugger(stop);
    }
    if (!this.#debuggers.delete(sessionId)) return;
    this.#syncBreaks();
    if (this.#debuggers.size) return;
    this.#sources.clear();
    this.#sourceUnits = 0;
    for (const f of this.main.tree()) if (f.base) f.hook('watchScripts', false).catch(() => {});
  }
  runtimeScript(frame, id) {
    const entry = this.#compiling.get(id);
    if (entry?.frame === frame && entry.base === frame.base) {
      this.#compiling.delete(id);
      this.parsed(frame, {text:entry.text, line:1}, String(id), entry.context);
    }
  }
  dynScript(frame, {serial, text, url, line, ctx}) {
    this.parsed(frame, {text, url, line, isModule:false, serial}, String(serial), ctx || frame.base);
  }
  scriptFailed(frame, {serial, text, url, line, ctx, errorLine, errorColumn, errorMessage}) {
    if (!this.#debuggers.size || text.length > 1048576) return;
    const m = DebugSupport.scriptMetrics(text, url, line);
    const params = {
      scriptId: String(serial), ...m,
      executionContextId: ctx || frame.base, hash: scriptHash(text), isModule: false,
      scriptLanguage: 'JavaScript', errorLine: errorLine || 0, errorColumn: errorColumn || 0,
      errorMessage: errorMessage || 'SyntaxError',
    };
    this.emit('Debugger', 'Debugger.scriptFailedToParse', params);
  }
  parsed(frame, {text, url, line, isModule = false, serial}, scriptId = frame.base + '.' + serial, context = frame.base) {
    if (!this.#debuggers.size || this.#sources.has(scriptId) || text.length > 1048576) return;
    const m = DebugSupport.scriptMetrics(text, url, line);
    const params = {scriptId, ...m,
      executionContextId:context, hash:scriptHash(text), isModule, scriptLanguage:'JavaScript'};
    const entry = {frame,text,params};
    this.#sources.set(scriptId, entry);
    this.#sourceUnits += text.length;
    while (this.#sources.size > 256 || this.#sourceUnits > 2097152) this.#forgetSource(this.#sources.keys().next().value);
    this.emit('Debugger','Debugger.scriptParsed',params);
    for (const bp of this.#breakpoints.values()) {
      this.#resolveBreakpointOn(bp, scriptId, entry).then(loc => {
        if (loc && this.#debuggers.has(bp.sessionId)) this.#sendEvent(bp.sessionId, 'Debugger.breakpointResolved', { breakpointId: bp.id, location: loc });
      }).catch(() => {});
    }
  }
  announceContexts(frame) {
    if (frame.main) {
      this.#domInspectors.clear(); this.#highlights.clear();
      this.#domNodes.clear(); this.#domExpanded.clear();
      this.#inspected.clear();
    } else {
      for (const m of this.#domNodes.values()) m.delete(frame);
      for (const m of this.#domExpanded.values()) m.delete(frame);
      for (const [sid, list] of this.#inspected) {
        const kept = list.filter(item => item.frame !== frame);
        if (kept.length) this.#inspected.set(sid, kept);
        else this.#inspected.delete(sid);
      }
    }
    if (frame.main) for (const state of this.#styleUpdates.values()) state.forget(frame);
    if (frame.main) { this.#diagnostics = []; this.#diagnosticUnits = 0; }
    if (frame.main) {
      this.#sheets.clear(); this.#sources.clear(); this.#sourceUnits = 0;
      for (const opts of this.#breakOptions.values()) opts.ranges.clear();
      for (const bp of this.#breakpoints.values()) bp.resolved.clear();
      this.#bpByPc.clear();
    }
    if (frame.main) for (const scripts of this.#compiled.values()) scripts.clear();
    for (let i = 0; i <= this.#worlds.length; i++) this.emit('Runtime', 'Runtime.executionContextCreated', this.#contextEvent(frame, i));
  }
  dropContexts(frame) {
    for (const [id,h] of this.#highlights) if (h.frame === frame) this.#highlights.delete(id);
    for (const m of this.#domNodes.values()) m.delete(frame);
    for (const m of this.#domExpanded.values()) m.delete(frame);
    for (const [sid, list] of this.#inspected) {
      const kept = list.filter(item => item.frame !== frame);
      if (kept.length) this.#inspected.set(sid, kept);
      else this.#inspected.delete(sid);
    }
    for (const agent of this.#domInspectors.values()) agent.forget(frame);
    for (const state of this.#styleUpdates.values()) state.forget(frame);
    this.#forgetDiagnostics(e => e.params.executionContextId === frame.base);
    for (const [styleSheetId,entry] of this.#sheets) if (entry.frame === frame) {
      this.#sheets.delete(styleSheetId);
      this.emit('CSS','CSS.styleSheetRemoved',{styleSheetId});
    }
    for (const [id, entry] of this.#sources) if (entry.frame === frame) {
      this.#forgetSource(id);
      for (const bp of this.#breakpoints.values()) bp.resolved.delete(id);
    }
    for (const scripts of this.#compiled.values()) {
      for (const [id, entry] of scripts) if (entry.frame === frame) scripts.delete(id);
    }
    if (frame.base) for (let i = 0; i <= this.#worlds.length; i++) this.emit('Runtime', 'Runtime.executionContextDestroyed', { executionContextId: frame.base + i, executionContextUniqueId: `${frame.base + i}.1` });
  }
  #contextEvent(frame, i) {
    const id = frame.base + i;
    return { context: { id, origin: /^https?:/.test(frame.site) ? frame.origin : '://', name: i ? this.#worlds[i - 1] : '', uniqueId: `${id}.1`, auxData: { isDefault: i === 0, type: i ? 'isolated' : 'default', frameId: frame.id } } };
  }
  #world(frame, name) {
    let i = this.#worlds.indexOf(name) + 1;
    if (!i) {
      i = this.#worlds.push(name);
      for (const f of this.main.tree()) if (f.base) this.emit('Runtime', 'Runtime.executionContextCreated', this.#contextEvent(f, i));
    }
    return frame.base + i;
  }
  #frameById(id) {
    for (const f of this.#frames.values()) if (f.id === id) return f;
    throw new Error('No frame for given id found');
  }
  // The frame a call is about, told by the ids among its parameters.
  #frameOf(p, requireObjectContext = false) {
    const object = p.objectId ?? p.promiseObjectId ?? p.arguments?.find(a => a.objectId)?.objectId;
    const context = p.contextId ?? p.executionContextId ?? (p.uniqueContextId !== undefined ? parseInt(p.uniqueContextId, 10) : object !== undefined ? Math.floor(Number(object) / HANDLE_STEP) : undefined);
    if (context !== undefined) {
      for (const f of this.#frames.values()) if (context >= f.base && context < f.base + 1000) return f;
      // A handle from a replaced document has no live context in
      // which to describe its node. Do not route it to the main frame.
      if (requireObjectContext && p.objectId !== undefined && Number.isSafeInteger(context))
        throw new Error('Cannot find context with specified id');
      return this.main;
    }
    const node = p.backendNodeId ?? p.nodeId;
    if (node >= NODE_STEP) {
      const f = this.#frames.get(Math.floor(node / NODE_STEP));
      if (!f) throw new Error('No node with given id found');
      return f;
    }
    return p.frameId !== undefined ? this.#frameById(p.frameId) : this.main;
  }
  async paintDamage(method, excludeNodeId) {
    const omit = excludeNodeId === undefined ? null : this.#frameOf({nodeId:excludeNodeId});
    const frames = [...this.main.tree()].filter(f => f.engine && f.base);
    const reports = await Promise.all(frames.map(f => this.#call(f, method, f === omit ? {nodeId:excludeNodeId} : {})));
    if (method === 'Kitesurf.markPaintDamage') return {};
    const ids = reports.flatMap(r => r.nodeIds);
    return {nodeIds:ids.slice(0,256), overflow:ids.length>256 || reports.some(r => r.overflow)};
  }

  setControlValue(nodeId, value) {
    let frame;
    try { frame = this.#frameOf({nodeId}); }
    catch { return {changed:false, error:'no such node'}; }
    return this.#call(frame, 'Kitesurf.setControlValue', {nodeId,value});
  }
  // Runs a method in a frame's engine, translating node ids both ways.
  async #call(frame, method, p) {
    const at = frame.number * NODE_STEP;
    if (at) for (const k of ['nodeId', 'backendNodeId']) if (p[k] >= NODE_STEP) p = { ...p, [k]: p[k] % NODE_STEP };
    const result = await frame.call(method, p);
    if (at && (method.startsWith('DOM.') || method === 'Kitesurf.getPaintDamageSince')) this.#shiftNodes(result, at);
    return result;
  }
  #shiftNodes(value, at) {
    if (!value || typeof value !== 'object') return;
    for (const k of Object.keys(value)) {
      if ((k === 'nodeId' || k === 'backendNodeId' || k === 'parentId') && value[k] > 0) value[k] += at;
      else if (k === 'nodeIds') value[k] = value[k].map(n => n > 0 ? n + at : n);
      else this.#shiftNodes(value[k], at);
    }
  }
  choosing(frame, params) {
    if (!this.#chooser) return;
    const at = frame.number * NODE_STEP;
    this.emit('Page', 'Page.fileChooserOpened', { frameId: frame.id, ...params, backendNodeId: params.backendNodeId + at });
  }

  // ----------------------------------------------------------- dialogs
  openDialog(frame, m) {
    const params = { url: frame.url, frameId: frame.id, message: m.message, type: m.dialog, hasBrowserHandler: false, defaultPrompt: m.defaultPrompt ?? '' };
    this.#dialog = { ...m, frame };
    let seen = false;
    for (const [id, domains] of this.sessions) if (domains.has('Page')) { seen = true; this.browser.send({ method: 'Page.javascriptDialogOpening', params, sessionId: id }); }
    if (!seen) this.#closeDialog(false, '');
  }
  #closeDialog(accept, text) {
    if (!this.#dialog) throw new Error('No dialog is showing');
    const { frame } = this.#dialog;
    this.#dialog = null;
    frame.engine?.answerDialog(accept, text);
    this.emit('Page', 'Page.javascriptDialogClosed', { frameId: frame.id, result: accept, userInput: text ?? '' });
  }
  dropDialog(frame) {
    for (const stop of [...this.#paused.values()]) {
      if (stop.frame === frame) this.#resumeDebugger(stop);
    }
    if (this.#dialog?.frame === frame) this.#closeDialog(false, '');
  }

  // ------------------------------------------------------------- input
  #zoom = null;
  get #visual() {
    return this.#zoom?.base === this.main.base ? this.#zoom : null;
  }
  async #setZoom(p) {
    const base = this.main.base;
    const v = await this.main.hook('viewportZoom',p);
    if (this.main.base === base) this.#zoom = v.scale === 1 ? null : { base, ...v };
    return {};
  }
  async #metrics() {
    const m = await this.main.call('Page.getLayoutMetrics',{});
    const v = this.#visual;
    if (v) for (const w of [m.visualViewport, m.cssVisualViewport]) {
      w.offsetX = v.x;
      w.offsetY = v.y;
      w.pageX += v.x;
      w.pageY += v.y;
      w.clientWidth /= v.scale;
      w.clientHeight /= v.scale;
      w.scale = v.scale;
    }
    return m;
  }
  resizeWindow(width, height) {
    if (!this.windowMetrics || this.metrics !== this.windowMetrics) return;
    const size = v => Math.min(10000, Math.max(100, v));
    this.windowMetrics = {...this.windowMetrics, width:size(width), height:size(height)};
    this.#setMetrics(this.windowMetrics).catch(() => {});
  }
  async #setMetrics(p, override = true) {
    this.metrics = override ? p : {};
    if (this.main.engine?.isLazy && !this.#visual) {
      this.main.engine.updateLazy(c => { c.metrics = this.metrics; });
      return {};
    }
    const r = await this.main.call('Emulation.setDeviceMetricsOverride',p);
    if (this.#visual) await this.#setZoom({absolute:this.#visual.scale});
    if (this.main.engine) await this.main.hook('mediaChanged').catch(() => {});
    return r;
  }
  #setOffline(offline) {
    if (this.network.offline === offline) return;
    this.network.offline = offline;
    const walk = w => {
      w.engine?.fetched(-1, { offline });
      for (const child of w.workers.values()) walk(child);
    };
    for (const f of this.main.tree()) {
      f.engine?.fetched(-1, { offline });
      for (const w of f.workers.values()) walk(w);
    }
  }

  focusFrame(frame) {
    if (frame === this.focused) return;
    const previous = this.focused;
    this.focused = frame;
    // Local documents already share focus state. Notify only the process
    // boundaries leaving or entering the chain of focused frames.
    const active = new Set();
    for (let f = frame; f; f = f.parent) active.add(f.engine?.owner);
    for (let f = previous; f?.parent && !active.has(f.engine?.owner); f = f.parent) {
      if (f.engine && f.engine.owner !== f.parent.engine?.owner)
        f.hook('frameBlur').catch(() => {});
    }
    for (let f = frame; f.parent; f = f.parent) {
      if (f.engine?.owner !== f.parent.engine?.owner)
        f.parent.hook('frameFocus', {key:f.key}).catch(() => {});
    }
  }

  // Clients pipeline move, down and up. A frame crossing may need more
  // round trips than the next event, which must not overtake it.
  #mouse(p) {
    const next = this.#mouseQueue.then(() => this.#routeMouse(p));
    this.#mouseQueue = next.then(() => {}, () => {});
    return next;
  }
  async #routeDrag(p) {
    const old = this.#dragFrame;
    if (p.type === 'dragCancel') {
      this.#dragFrame = null;
      if (old?.engine) await old.hook('externalDrag',{type:'dragCancel'});
      return 'none';
    }
    const target = await this.main.hit(p.x, p.y);
    // Hover needs only the list of available formats.
    const formats = {dragOperationsMask:p.data.dragOperationsMask,
      items:p.data.items.map(({mimeType}) => ({mimeType}))};
    if (old?.engine && old !== target.frame) {
      const [x,y] = await old.mapPoints([p.x,p.y], true);
      await old.hook('externalDrag',{ ...p, data:formats, type:'leaveFrame', x, y });
    }
    this.#dragFrame = p.type === 'drop' ? null : target.frame;
    return target.frame.hook('externalDrag',{ ...p, data:p.type === 'drop' ? p.data : formats, x:target.x, y:target.y });
  }
  async #finishDrag(cancel, point) {
    const d = this.#dragSource;
    this.#dragSource = this.#grab = null;
    const {x,y,modifiers,data=d.data} = point ?? d.point;
    if (d.engine !== d.frame.engine) cancel = true;
    const effect = await this.#routeDrag({x,y,modifiers,type:cancel?'dragCancel':'drop',data});
    if (d.frame.engine === d.engine) {
      const [sx,sy] = await d.frame.mapPoints([x,y],true);
      await d.frame.hook('endDrag',{x:sx,y:sy,modifiers,effect});
    }
  }
  async #routeMouse(p) {
    const source = this.#dragSource;
    if (source && (p.type === 'mouseReleased' || source.engine !== source.frame.engine)) {
      await this.#finishDrag(false,p);
      return {};
    }
    const grabbed = this.#grab?.engine && p.type !== 'mousePressed' ? this.#grab : null;
    let target;
    if (grabbed) {
      const [x,y] = await grabbed.mapPoints([p.x,p.y], true);
      target = { frame:grabbed, x, y };
    } else target = await this.main.hit(p.x, p.y);
    const { frame, x, y } = target;
    if (p.type !== 'mouseWheel' && frame !== this.#hoverFrame) {
      const path = [];
      for (let f = frame; f; f = f.parent) path.unshift(f);
      for (let f = this.#hoverFrame; f && !path.includes(f); f = f.parent) {
        if (!f.engine || f.closed) continue;
        const [x,y] = await f.mapPoints([p.x,p.y], true).catch(() => [p.x,p.y]);
        if (f.engine && !f.closed) await f.hook('frameHover', {leave:true, p:{...p,x,y}});
      }
      for (let i = 0; i + 1 < path.length; i++) {
        const f = path[i];
        const [x,y] = await f.mapPoints([p.x,p.y], true);
        await f.hook('frameHover', {key:path[i+1].key, p:{...p,x,y}});
      }
      this.#hoverFrame = frame;
    }
    if (p.type === 'mousePressed') { this.#grab = frame; this.focusFrame(frame); }
    if (p.type === 'mouseReleased') this.#grab = null;
    try {
      const local = frame.main ? p : { ...p, x, y };
      if (grabbed && p.type === 'mouseMoved') {
        const data = await frame.hook('heldMove',local);
        if (data) this.#dragSource = {frame, engine:frame.engine, data};
        if (this.#dragSource) {
          this.#dragSource.point = p;
          if (data && this.#interceptDrags.size) {
            for (const sessionId of this.#interceptDrags)
              this.browser.send({sessionId,method:'Input.dragIntercepted',params:{data}});
          } else await this.#routeDrag({...p,type:data?'dragEnter':'dragOver',data:this.#dragSource.data});
        }
        return {};
      }
      const result = await frame.call('Input.dispatchMouseEvent', local);
      if (p.type === 'mouseWheel' && this.#visual) await this.#setZoom({read:true});
      return result;
    } catch (error) {
      // The click listener may have removed its own iframe during release.
      if (p.type === 'mouseReleased' && !frame.main && frame.closed &&
          error.message === 'Cannot find context with specified id') return {};
      throw error;
    }
  }
  async #offset(frame, result) {
    if (frame.main) return result;
    const boxes = result.model ? ['content','padding','border','margin'] : [];
    const quads = result.quads ?? boxes.map(k => result.model[k]);
    if (quads.length) {
      const mapped = await frame.mapPoints(quads.flat());
      const moved = quads.map((_, i) => mapped.slice(i * 8, i * 8 + 8));
      if (result.quads) result.quads = moved;
      else boxes.forEach((k,i) => result.model[k] = moved[i]);
    }
    return result;
  }

  // Print descendants at their parent's print-media content-box size.
  // Assign resource names in postorder so forms can refer to their children
  // without rewriting streams or sending siblings' data to another frame.
  async #printPDF(p) {
    const assets = [], alpha = new Set();
    const render = async (frame, paper) => {
      const child = frame !== this.main;
      await frame.imagesLoaded(paper);
      if (!child && !frame.children.size) return frame.call('Page.printToPDF', paper);
      const placements = [];
      if (frame.children.size) {
        const keys = [...frame.children.keys()];
        const { frames } = await frame.call('Host.print', { paper, child, keys });
        for (const { key, width, height } of frames) {
          const sub = frame.children.get(key);
          if (!sub?.engine || !sub.base) continue;
          const index = await render(sub, {
            paperWidth: width / 96, paperHeight: height / 96, printBackground: paper.printBackground,
            marginLeft: 0, marginTop: 0, marginRight: 0, marginBottom: 0,
          });
          if (frame.children.get(key) === sub) placements.push({ key, index });
        }
      }
      if (!child) return frame.call('Host.print', { paper, placements, assets, alpha: [...alpha] });
      const result = await frame.call('Host.print', { paper, child, placements, offset: assets.length });
      for (const item of result.items) assets.push(item);
      for (const a of result.alpha) alpha.add(a);
      return assets.length - 1;
    };
    return render(this.main, p);
  }

  // Shows each frame's document in the frame element that holds it.
  async #drawFrames(frame) {
    if (!frame.children.size) return;
    await Promise.all([...frame.children.values()].filter(c => c.engine && c.base).map(async c => {
      try {
        await this.#drawFrames(c);
        // Let the frame element's background show through unpainted areas.
        const opts = { format: 'png', omitBackground: true, skipPartial: !this.browser.renderer.partialRaster, checkImages: true };
        let res = await c.call('Page.captureScreenshot', opts);
        if (res.pendingImages) {
          await c.imagesLoaded();
          res = await c.call('Page.captureScreenshot', { ...opts, checkImages: false });
        }
        const data = res.data;
        if (c.lastFramePng === data) return;
        c.lastFramePng = data;
        await frame.hook('frameImage', { key: c.key, data });
      } catch {}
    }));
  }

  async #overlay(sessionId) {
    const h = this.#highlights.get(sessionId);
    if (!h) return;
    if (h.quad) {
      const quads = highlightSingleQuad(h.quad, h.color);
      return quads.length ? quads : undefined;
    }
    if (h.frame.base !== h.base) return;
    try {
      const result = await this.#call(h.frame,'DOM.getBoxModel',{nodeId:h.nodeId});
      const {model} = await this.#offset(h.frame,result);
      const quads = highlightQuads(model,h.config);
      if (quads.length) return quads;
    } catch { /* an element without a box has no highlight */ }
  }

  async #capture(options, sessionId, castViewport) {
    if (this.main.children.size) await this.#drawFrames(this.main);
    if (!castViewport && !options.clip && this.#visual) {
      const {cssVisualViewport:v} = await this.#metrics();
      options = {...options, clip:{x:v.pageX,y:v.pageY,width:v.clientWidth,height:v.clientHeight,scale:v.scale}};
    }
    const marks = options.includeOverlay ? await this.#overlay(sessionId) : undefined;
    const params = {...options, highlightQuads:marks, reportRaster:true,
      skipPartial:!this.browser.renderer.partialRaster, castViewport, checkImages:true};
    let result = await this.main.call('Page.captureScreenshot', params);
    if (result.pendingImages) {
      await this.main.imagesLoaded();
      result = await this.main.call('Page.captureScreenshot', {...params, checkImages:false});
    }
    this.browser.rendered(result.raster?.partial, result.raster?.size);
    return result;
  }

  #tools = new Map();
  #calls = new Map();
  #pageTools = new Map(); // frame -> { docId, list: [...] }
  #pageCalls = new Map(); // callId -> { callerFrame, callerDoc, targetFrame, targetDoc, name }
  #toolVisibleTo(entry, viewer) {
    if (!viewer || viewer.closed || !viewer.toolsAllowed) return false;
    if (entry.originKey === viewer.originKey) return true;
    return !viewer.opaque && Array.isArray(entry.exposedTo) && entry.exposedTo.includes(viewer.origin);
  }
  #visibleSig(list, viewer) {
    return JSON.stringify(list.filter(e => this.#toolVisibleTo(e, viewer)).map(e => [e.name, e.title, e.description, e.input, e.output, e.notes, e.origin]));
  }
  pageToolsChanged(frame, data) {
    if (frame.closed || (data.docId && data.docId !== frame.docId)) return;
    const prev = this.#pageTools.get(frame)?.list ?? [];
    const list = (data.tools || []).map(t => ({
      ...t,
      frameId: frame.id,
      docId: frame.docId,
      pageId: this.id,
      origin: frame.origin,
      originKey: frame.originKey,
    }));
    this.#pageTools.set(frame, { docId: frame.docId, list });
    for (const other of this.main.tree()) {
      if (other === frame || other.closed || !other.engine || !other.base) continue;
      if (this.#visibleSig(prev, other) !== this.#visibleSig(list, other)) {
        other.hook('remoteToolChange', {}).catch(() => {});
      }
    }
  }
  async pageGetTools(caller, { reqId, fromOrigins = [] }) {
    const out = [];
    if (!caller.closed && caller.toolsAllowed) {
      await Promise.all([...this.main.tree()].filter(f => !f.closed && f.engine && f.base && f !== caller).map(async f => {
        try {
          const snap = await f.hook('flushTools', {});
          if (snap && !f.closed && snap.docId === f.docId) {
            const list = (snap.tools || []).map(t => ({
              ...t, frameId: f.id, docId: f.docId, pageId: this.id, origin: f.origin, originKey: f.originKey,
            }));
            this.#pageTools.set(f, { docId: f.docId, list });
          }
        } catch {}
      }));
      for (const [f, rec] of this.#pageTools) {
        if (f.closed || rec.docId !== f.docId) continue;
        for (const entry of rec.list) {
          if (!this.#toolVisibleTo(entry, caller)) continue;
          if (entry.originKey !== caller.originKey && !fromOrigins.includes(entry.origin)) continue;
          out.push(entry);
        }
      }
      out.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : a.frameId < b.frameId ? -1 : 1));
    }
    if (!caller.closed && caller.engine) caller.hook('pageToolsReply', { reqId, tools: out, frameId: caller.id, docId: caller.docId, pageId: this.id }).catch(() => {});
  }
  pageExecTool(caller, { callId, targetFrameId, targetDocId, name, inputText }) {
    const target = [...this.main.tree()].find(f => f.id === targetFrameId);
    if (!target || target.closed || !target.engine || (targetDocId && target.docId !== targetDocId)) {
      if (!caller.closed && caller.engine) caller.hook('remoteToolDone', { callId, error: 'InvalidStateError' }).catch(() => {});
      return;
    }
    const rec = this.#pageTools.get(target);
    const entry = rec && rec.docId === target.docId ? rec.list.find(t => t.name === name) : null;
    if (!entry || !this.#toolVisibleTo(entry, caller)) {
      if (!caller.closed && caller.engine) caller.hook('remoteToolDone', { callId, error: 'NotFoundError' }).catch(() => {});
      return;
    }
    this.#pageCalls.set(callId, { callerFrame: caller, callerDoc: caller.docId, targetFrame: target, targetDoc: target.docId, name });
    target.hook('remoteExecTool', { callId, name, inputText }).catch(() => {
      if (this.#pageCalls.delete(callId) && !caller.closed && caller.engine)
        caller.hook('remoteToolDone', { callId, error: 'AbortError' }).catch(() => {});
    });
  }
  pageToolDone(target, { callId, ok, result, error }) {
    const call = this.#pageCalls.get(callId);
    if (!call || call.targetFrame !== target) return;
    this.#pageCalls.delete(callId);
    if (!call.callerFrame.closed && call.callerFrame.engine && call.callerFrame.docId === call.callerDoc) {
      call.callerFrame.hook('remoteToolDone', { callId, ok, result, error }).catch(() => {});
    }
  }
  pageCancelTool(caller, { callId }) {
    const call = this.#pageCalls.get(callId);
    if (!call || call.callerFrame !== caller) return;
    this.#pageCalls.delete(callId);
    if (!call.targetFrame.closed && call.targetFrame.engine && call.targetFrame.docId === call.targetDoc) {
      call.targetFrame.hook('remoteToolCancel', { callId }).catch(() => {});
    }
  }
  #watchingTools() {
    for (const domains of this.sessions.values()) if (domains.has('WebMCP')) return true;
    return false;
  }
  watchTools(frame, enabled = this.#watchingTools()) {
    if (!enabled && !this.#tools.has(frame)) return;
    const base = frame.base;
    return frame.hook('watchTools', enabled).then(tools => {
      if (enabled && frame.base === base && tools) this.toolsChanged(frame,tools);
    }).catch(() => {});
  }
  toolsChanged(frame, tools) {
    if (!this.#watchingTools()) return;
    const frameId = frame.id;
    const old = this.#tools.get(frame) ?? new Map();
    const next = new Map();
    for (const tool of tools) {
      if (tool.backendNodeId) tool.backendNodeId += frame.number * NODE_STEP;
      next.set(tool.name,{...tool,frameId});
    }
    const changed = name => JSON.stringify(old.get(name)) !== JSON.stringify(next.get(name));
    const removed = [...old.keys()].filter(changed).map(name => ({name,frameId}));
    const added = [...next.values()].filter(t => changed(t.name));
    this.#tools.set(frame,next);
    if (removed.length) this.emit('WebMCP','WebMCP.toolsRemoved',{tools:removed});
    if (added.length) this.emit('WebMCP','WebMCP.toolsAdded',{tools:added});
  }
  clearTools(frame) {
    if (this.#pageTools.has(frame)) {
      const prev = this.#pageTools.get(frame)?.list ?? [];
      this.#pageTools.delete(frame);
      if (prev.length) {
        for (const other of this.main.tree()) {
          if (other === frame || other.closed || !other.engine || !other.base) continue;
          if (prev.some(e => this.#toolVisibleTo(e, other))) other.hook('remoteToolChange', {}).catch(() => {});
        }
      }
    }
    for (const [callId, call] of [...this.#pageCalls]) {
      if (call.targetFrame === frame) {
        this.#pageCalls.delete(callId);
        if (!call.callerFrame.closed && call.callerFrame.engine && call.callerFrame.docId === call.callerDoc) {
          call.callerFrame.hook('remoteToolDone', { callId, error: 'AbortError' }).catch(() => {});
        }
      } else if (call.callerFrame === frame) {
        this.#pageCalls.delete(callId);
        if (!call.targetFrame.closed && call.targetFrame.engine && call.targetFrame.docId === call.targetDoc) {
          call.targetFrame.hook('remoteToolCancel', { callId }).catch(() => {});
        }
      }
    }
    if (this.#tools.has(frame)) {
      this.toolsChanged(frame,[]);
      this.#tools.delete(frame);
    }
    for (const [invocationId,call] of this.#calls) if (call.frame === frame)
      this.toolResult(frame,{invocationId,status:'Canceled'});
  }
  toolResult(frame, result) {
    const call = this.#calls.get(result.invocationId);
    if (!call || call.frame !== frame) return;
    this.#calls.delete(result.invocationId);
    for (const sessionId of call.listeners) if (this.sessions.get(sessionId)?.has('WebMCP'))
      this.browser.send({sessionId,method:'WebMCP.toolResponded',params:result});
  }
  #cancelTool(sessionId,invocationId) {
    const call = this.#calls.get(invocationId);
    if (call && call.owner === sessionId) {
      this.toolResult(call.frame,{invocationId,status:'Canceled'});
      call.frame.hook('cancelTool',invocationId).catch(() => {});
    }
  }
  #dropTools(sessionId) {
    this.sessions.get(sessionId)?.delete('WebMCP');
    for (const [id,call] of this.#calls) if (call.owner === sessionId) this.#cancelTool(sessionId,id);
    if (this.#tools.size && !this.#watchingTools()) {
      for (const frame of this.#tools.keys()) this.watchTools(frame,false);
      this.#tools.clear();
    }
  }
  castStatus() {
    const cast = this.#cast;
    return {active:!!cast, targetId:this.id, targetUrl:this.main.url, hasPageScript:!!this.main.engine,
      ...(cast ? {framesDropped:cast.dropped, lastError:cast.error, inFlight:cast.pending ? 1 : 0} : {})};
  }
  async clearImageCache() {
    await Promise.all([...this.main.tree()].filter(f => f.base && f.engine).map(f => {
      if (f.engine.isLazy) { f.engine.updateLazy(c => { c.opts.cacheDisabled = this.network.cacheDisabled; }); return; }
      return f.hook('clearImageCache', this.network.cacheDisabled).catch(() => {});
    }));
  }
  async cacheOverride(session, disabled) {
    const net = this.network, before = net.cacheDisabled;
    if (disabled) this.#cacheOverrides.add(session);
    else this.#cacheOverrides.delete(session);
    net.cacheDisabled = [...this.#cacheOverrides].some(id => this.sessions.get(id)?.has('Network'));
    if (net.cacheDisabled !== before) await this.clearImageCache();
  }
  detached(sessionId) { this.#setDepth(sessionId, 0); this.#watchViolations(sessionId); this.#stopAX(sessionId); if (this.#focusClients.has(sessionId)) this.#emulateFocus(sessionId, false); if (this.#fontOverrides.delete(sessionId)) this.#applyFonts().catch(() => {}); if (this.#mediaOverrides.delete(sessionId)) this.#applyMedia().catch(() => {}); this.#resumeStart(sessionId); this.#stopDom(sessionId).catch(()=>{}); this.#inspected.delete(sessionId); this.#stopStyles(sessionId); this.#styleUpdates.delete(sessionId); this.#stopDebugger(sessionId); this.cacheOverride(sessionId, false); this.#ignoreInput.delete(sessionId); this.#interceptDrags.delete(sessionId); this.#bindings.delete(sessionId); this.#dropTools(sessionId); this.network.disableBodies(sessionId); this.network.disableFetch(sessionId); this.network.bypass.delete(sessionId); this.#compiled.delete(sessionId); this.#formatters.delete(sessionId); this.#stopCast(sessionId); }
  resetScene() { this.#scenes?.navigation(); }
  detachScene(owner) { this.#scenes?.stop(owner); }
  sceneCommand(method,p,owner) {
    if (!this.#scenes) this.#scenes = new SceneRecorder(this,()=>this.#metrics(),options=>this.#capture(options));
    return this.#scenes.command(method,p,owner);
  }
  #stopCast(owner) {
    if (!this.#cast || (owner !== undefined && owner !== this.#cast.owner)) return;
    clearTimeout(this.#cast.timer);
    this.#cast = null;
  }

  // Sample the current viewport. Only the owning session's acknowledgement
  // schedules the next capture, so an encoder or client can fall behind safely.
  #scheduleCast(cast, delay) {
    clearTimeout(cast.timer);
    cast.timer = null;
    const profileCast = cast.options.profileStages === true;
    const due = profileCast ? performance.now() + Math.max(0, delay) : 0;
    const run = async () => {
      if (cast !== this.#cast) return;
      try {
        const { format, quality, maxWidth, maxHeight, includeOverlay } = cast.options;
        const v = this.#visual || {x:0, y:0, scale:1};
        const start = Date.now();
        const began = profileCast ? performance.now() : 0;
        const { data, raster } = await this.#capture({format, quality, includeOverlay, ...(profileCast ? {profileCast} : {})}, cast.owner,
          {maxWidth, maxHeight, x:v.x, y:v.y, scale:v.scale, since:cast.frame});
        if (cast !== this.#cast) return;
        const captureMs = profileCast ? performance.now() - began : 0;
        const [x,y,width,height,dpr] = raster.viewport;
        const viewport = [x, y, width, height, dpr, v.scale].join(',');
        if (data === cast.data && viewport === cast.viewport) {
          cast.idle = Math.min(250, cast.idle * 2);
          this.#scheduleCast(cast, Math.max(cast.interval, cast.idle));
          return;
        }
        cast.data = data;
        cast.viewport = viewport;
        cast.idle = 16;
        cast.frame = cast.interval === 16 ? raster.frame : 0;
        cast.next = cast.frame ? 0 : start + cast.interval;
        cast.pending = ++this.#castSequence;
        const metadata = { offsetTop: 0, pageScaleFactor: v.scale, deviceWidth: width*v.scale,
          deviceHeight: height*v.scale, scrollOffsetX: x, scrollOffsetY: y, timestamp: Date.now() / 1000 };
        if (profileCast) metadata.captureStages = {
          timerLateMs: Math.max(0, began - due), captureMs,
          paintMs:raster.paintTicks / 10, encodeMs:raster.encodeTicks / 10
        };
        this.browser.send({ sessionId: cast.owner, method: 'Page.screencastFrame',
          params: { data, metadata, sessionId: cast.pending } });
      } catch (e) {
        cast.dropped++; cast.error = String(e.message || e);
        // Navigation can replace the execution context during capture.
        if (cast === this.#cast) this.#scheduleCast(cast, Math.max(250, cast.interval));
      }
    };
    if (delay <= 0) run();
    else cast.timer = setTimeout(run, delay);
  }

  // ------------------------------------------------------- CDP methods
  // Answers a method sent to one of the page's sessions; `reply` sends the
  // result early, when events must come after it.
  async handle(method, p, sessionId, reply) {
    const domains = this.sessions.get(sessionId);
    const [domain, name] = method.split('.');
    // A client waiting for a top-level evaluation would never get to resume
    // this engine. Paused inspection (getProperties, callFunctionOn, Debugger.*)
    // and unrelated processes stay live.
    if (this.#paused.size && domain === 'Runtime' &&
        ['evaluate','runScript','compileScript','awaitPromise'].includes(name)) {
      const targetFrame = this.#frameOf(p);
      if (targetFrame?.engine && this.#paused.has(targetFrame.engine.owner))
        throw new Error('Resume the debugger before inspecting live objects or executing code.');
    }
    if (domain === 'Input' && this.#ignoreInput.size && (name.startsWith('dispatch') || name.startsWith('synthesize'))) return {};
    // CDP input positions are CSS pixels from the visible corner.
    if (domain === 'Input' && this.#visual && method !== 'Input.synthesizePinchGesture') {
      const {x,y} = this.#visual;
      const toLayout = pt => ({...pt,x:pt.x+x,y:pt.y+y});
      if (p.x != null && p.y != null) p = toLayout(p);
      if (p.touchPoints) p = {...p,touchPoints:p.touchPoints.map(toLayout)};
    }
    if (name === 'enable' && domain !== 'Fetch') {
      if (domain === 'Overlay' && !domains.has('DOM')) throw Error('DOM should be enabled first');
      const fresh = !domains.has(domain);
      if (domain === 'Network') this.network.enableBodies(sessionId, p);
      const watched = domain === 'WebMCP' && this.#watchingTools();
      domains.add(domain);
      if (domain === 'Network' && this.#cacheOverrides.has(sessionId)) await this.cacheOverride(sessionId,true);
      if (domain === 'Accessibility') this.#axClients.add(sessionId);
      if (domain === 'WebMCP' && fresh) {
        if (watched) {
          for (const tools of this.#tools.values()) if (tools.size)
            this.browser.send({sessionId,method:'WebMCP.toolsAdded',params:{tools:[...tools.values()]}});
        } else await Promise.all([...this.main.tree()].map(f => this.watchTools(f,true)));
      }
      if (domain === 'DOM' && fresh) {
        this.#domClients.add(sessionId);
        if (this.#domClients.size === 1) await Promise.all([...this.main.tree()].map(f => this.watchDom(f)));
      }
      if (domain === 'CSS' && fresh) {
        this.#styleClients.add(sessionId);
        for (const {header} of this.#sheets.values()) this.browser.send({sessionId,method:'CSS.styleSheetAdded',params:{header}});
        if (this.#styleClients.size === 1) await Promise.all([...this.main.tree()].map(f => this.watchStyles(f)));
      }
      if (domain === 'Debugger') {
        if (fresh) {
          this.#debuggers.add(sessionId);
          this.#syncBreaks();
          for (const {params} of this.#sources.values()) this.browser.send({sessionId,method:'Debugger.scriptParsed',params});
          if (this.#debuggers.size === 1) await Promise.all([...this.main.tree()].map(f => this.watchScripts(f)));
          for (const stop of this.#paused.values()) {
            if (stop.top && (this.#stopMask(sessionId) & stop.kind) && !this.#ignored(sessionId, stop.top, stop.rawFrames[0])) {
              stop.owners.add(sessionId);
              this.#sendEvent(sessionId, 'Debugger.paused', DebugSupport.pauseFor(stop.params, this.#breakpoints, sessionId));
            }
          }
        }
        return {debuggerId:'debugger-' + this.id};
      }
      if (domain === 'Runtime' && fresh) {
        this.#compiled.set(sessionId, new Map());
        for (const f of this.main.tree()) if (f.base) for (let i = 0; i <= this.#worlds.length; i++) this.browser.send({ method: 'Runtime.executionContextCreated', params: this.#contextEvent(f, i), sessionId });
      }
      if (fresh && (domain === 'Log' || domain === 'Runtime')) {
        for (const event of this.#diagnostics) if (event.domain === domain)
          this.#sendEvent(sessionId,event.method,event.params);
      }
      return {};
    }
    if (name === 'disable') {
      domains.delete(domain);
      if (domain === 'Accessibility') this.#stopAX(sessionId);
      if (domain === 'WebMCP') this.#dropTools(sessionId);
      if (domain === 'Network') {
        this.network.disableBodies(sessionId);
        await this.cacheOverride(sessionId,false);
      }
      if (domain === 'DOM') {
        await this.#stopDom(sessionId);
        this.#styleUpdates.get(sessionId)?.stop(true);
        this.#styleUpdates.delete(sessionId);
      }
      if (domain === 'Overlay') this.#highlights.delete(sessionId);
      if (domain === 'CSS') this.#stopStyles(sessionId);
      if (domain === 'Debugger') { this.#stopDebugger(sessionId); await this.#setDepth(sessionId, 0); }
      if (domain === 'Log') await this.#watchViolations(sessionId);
      if (domain === 'Runtime') { this.#compiled.delete(sessionId); this.#formatters.delete(sessionId); }
      if (domain === 'Fetch') this.network.disableFetch(sessionId);
      return {};
    }
    switch (method) {
      case 'Runtime.setAsyncCallStackDepth':
      case 'Debugger.setAsyncCallStackDepth':
        if (!domains?.has('Runtime') && !domains?.has('Debugger')) throw new Error('Debugger agent is not enabled');
        if (!Number.isInteger(p.maxDepth)) throw new Error('Invalid parameters');
        await this.#setDepth(sessionId, p.maxDepth);
        return {};
      case 'Log.startViolationsReport':
        if (!domains?.has('Log')) throw new Error('Log is not enabled');
        if (!Array.isArray(p.config)) throw new Error('config must be an array');
        await this.#watchViolations(sessionId, p.config);
        return {};
      case 'Log.stopViolationsReport':
        await this.#watchViolations(sessionId);
        return {};
      case 'Log.clear':
      case 'Runtime.discardConsoleEntries':
        this.#forgetDiagnostics(e => e.domain === domain);
        return {};
      case 'WebMCP.invokeTool': {
        const {frameId,toolName,input = {}} = p;
        if (typeof toolName !== 'string') throw Error('toolName required');
        const frame = this.#frameById(frameId), invocationId = newId();
        if (this.#tools.has(frame) && !this.#tools.get(frame).has(toolName)) throw Error('Tool not found');
        const listeners = [...this.sessions].filter(([,d]) => d.has('WebMCP')).map(([id]) => id);
        this.#calls.set(invocationId,{owner:sessionId,frame,listeners});
        reply({invocationId});
        this.emit('WebMCP','WebMCP.toolInvoked',{frameId,toolName,invocationId,input:JSON.stringify(input)});
        frame.hook('invokeTool',{invocationId,toolName,input}).catch(e =>
          this.toolResult(frame,{invocationId,status:'Error',errorText:String(e)}));
        return;
      }
      case 'WebMCP.cancelInvocation':
        if (typeof p.invocationId !== 'string') throw Error('invocationId required');
        reply({});
        this.#cancelTool(sessionId,p.invocationId);
        return;
      case 'DOMStorage.getDOMStorageItems':
      case 'DOMStorage.setDOMStorageItem':
      case 'DOMStorage.removeDOMStorageItem':
      case 'DOMStorage.clear': {
        const {securityOrigin, storageKey, isLocalStorage} = p.storageId;
        const origin = storageKey?.replace(/\/$/, '') ?? securityOrigin;
        if (!origin || origin === 'null' || ![...this.main.tree()].some(f => f.origin === origin))
          throw new Error('Frame not found for the given storage id');
        const stores = isLocalStorage ? this.context.localStorage : this.sessionStorage;
        if (name === 'getDOMStorageItems') return {entries: [...(stores.get(origin) ?? [])]};
        const key = name === 'clear' ? null : p.key;
        const value = name === 'setDOMStorageItem' ? p.value : null;
        if ((name !== 'clear' && typeof key !== 'string') ||
            (name === 'setDOMStorageItem' && typeof value !== 'string')) throw new Error('Invalid storage item');
        this.browser.changeStorage(this.context, isLocalStorage ? null : this, origin, {key, value});
        return {};
      }
      case 'Page.getFrameTree': return { frameTree: this.main.describeTree() };
      case 'Page.getResourceTree': return { frameTree: this.main.describeTree({ resources: [] }) };
      case 'Page.setLifecycleEventsEnabled': {
        if (!p.enabled) { domains.delete('lifecycle'); return {}; }
        domains.add('lifecycle');
        for (const f of this.main.tree()) f.replayLifecycle(sessionId);
        return {};
      }
      case 'Page.createIsolatedWorld': return { executionContextId: this.#world(this.#frameById(p.frameId), p.worldName || '__isolated__') };
      case 'Page.addScriptToEvaluateOnNewDocument': {
        const id = String(this.#nextScript++);
        this.#scripts.set(id, { source: p.source, world: p.worldName });
        if (p.worldName) this.#world(this.main, p.worldName);
        if (p.runImmediately) await Promise.all([...this.main.tree()].filter(f => f.base).map(f => f.call('Runtime.evaluate', { expression: p.source, ...(p.worldName ? { contextId: this.#world(f, p.worldName) } : {}) }).catch(() => {})));
        return { identifier: id };
      }
      case 'Page.removeScriptToEvaluateOnNewDocument': this.#scripts.delete(p.identifier); return {};
      case 'Runtime.addBinding': {
        if (p.executionContextId !== undefined && p.executionContextName !== undefined)
          throw new Error('Specify either executionContextId or executionContextName');
        let entries = this.#bindings.get(sessionId);
        if (!entries) this.#bindings.set(sessionId,entries = new Map());
        let list = entries.get(p.name);
        if (!list) entries.set(p.name, list = []);
        if (p.executionContextId !== undefined) {
          const frame = this.#frameOf(p);
          const world = p.executionContextId - frame.base;
          if (!frame.base || world < 0 || world > this.#worlds.length) throw new Error('Cannot find context with specified id');
          const reg = {name:p.name,world,contextId:p.executionContextId};
          const idx = list.findIndex(b => b.contextId === p.executionContextId);
          if (idx >= 0) list[idx] = reg; else list.push(reg);
          await frame.call(method,{name:p.name,world});
          return {};
        }
        // Context IDs change on navigation. Store the name's offset so the
        // engine can install the binding before document scripts execute.
        const world = p.executionContextName ? this.#world(this.main,p.executionContextName)-this.main.base : 0;
        const binding = {name:p.name,world};
        const idx = list.findIndex(b => b.contextId === undefined && b.world === world);
        if (idx >= 0) list[idx] = binding; else list.push(binding);
        for (const f of this.main.tree()) if (f.base) {
          if (f.engine?.isLazy) f.engine.updateLazy(c => { (c.bindings ??= []).push(binding); });
          else await f.call(method,binding);
        }
        return {};
      }
      case 'Runtime.removeBinding': this.#bindings.get(sessionId)?.delete(p.name); return {};
      case 'Runtime.getHeapUsage': case 'HeapProfiler.collectGarbage':
        return this.main.call(method, p);
      case 'Runtime.runIfWaitingForDebugger': this.#resumeStart(sessionId); return {};
      case 'CSS.getMatchedStylesForNode': {
        if (!this.#styleClients.has(sessionId)) throw new Error('CSS agent is not enabled');
        const frame = this.#frameOf(p);
        return this.#call(frame,method,{...p, prefix:'style-sheet-' + frame.base + '-'});
      }
      case 'CSS.trackComputedStyleUpdates':
      case 'CSS.trackComputedStyleUpdatesForNode':
      case 'CSS.takeComputedStyleUpdates': {
        if (!this.#styleClients.has(sessionId)) throw Error('CSS agent is not enabled');
        const state = this.#updates(sessionId);
        if (name === 'takeComputedStyleUpdates') return state.take();
        if (name === 'trackComputedStyleUpdates') return state.track(p.propertiesToTrack);
        return state.select(p.nodeId ? this.#frameOf(p) : null, p.nodeId);
      }
      case 'CSS.getStyleSheetText': {
        if (!this.#styleClients.has(sessionId)) throw new Error('CSS agent is not enabled');
        const entry = this.#sheets.get(p.styleSheetId);
        const text = entry && await entry.frame.hook('styleText',entry.id);
        if (text == null) throw new Error('No style sheet with given id found');
        return {text};
      }
      case 'CSS.setStyleSheetText': {
        if (!this.#styleClients.has(sessionId)) throw new Error('CSS agent is not enabled');
        const entry = this.#sheets.get(p.styleSheetId);
        if (!entry) throw new Error('No style sheet with given id found');
        const res = await entry.frame.hook('inspectCss', { action: 'setStyleSheetText', id: entry.id, text: String(p.text ?? '') });
        if (res?.error) throw new Error(res.error);
        return {};
      }
      case 'CSS.setStyleTexts': {
        if (!this.#styleClients.has(sessionId)) throw new Error('CSS agent is not enabled');
        if (!Array.isArray(p.edits)) throw new Error('Invalid edits');
        const byFrame = new Map();
        const out = new Array(p.edits.length);
        for (let i = 0; i < p.edits.length; i++) {
          const ed = p.edits[i];
          const entry = this.#sheets.get(ed.styleSheetId);
          if (!entry) throw new Error('No style sheet with given id found');
          if (!byFrame.has(entry.frame)) byFrame.set(entry.frame, []);
          byFrame.get(entry.frame).push({ idx: i, id: entry.id, styleSheetId: ed.styleSheetId, range: ed.range, text: String(ed.text ?? '') });
        }
        for (const [frame, edits] of byFrame) {
          const res = await frame.hook('inspectCss', { action: 'setStyleTexts', edits });
          if (res?.error) throw new Error(res.error);
          edits.forEach((ed, j) => { out[ed.idx] = res.styles[j]; });
        }
        return { styles: out };
      }
      case 'CSS.setRuleSelector': {
        if (!this.#styleClients.has(sessionId)) throw new Error('CSS agent is not enabled');
        const entry = this.#sheets.get(p.styleSheetId);
        if (!entry) throw new Error('No style sheet with given id found');
        const res = await entry.frame.hook('inspectCss', { action: 'setRuleSelector', id: entry.id, range: p.range, selector: String(p.text ?? '') });
        if (res?.error) throw new Error(res.error);
        return { selectorList: res.selectorList };
      }
      case 'CSS.addRule': {
        if (!this.#styleClients.has(sessionId)) throw new Error('CSS agent is not enabled');
        const entry = this.#sheets.get(p.styleSheetId);
        if (!entry) throw new Error('No style sheet with given id found');
        const res = await entry.frame.hook('inspectCss', { action: 'addRule', id: entry.id, styleSheetId: p.styleSheetId, location: p.location, ruleText: String(p.ruleText ?? '') });
        if (res?.error) throw new Error(res.error);
        return { rule: res.rule };
      }
      case 'CSS.createStyleSheet': {
        if (!this.#styleClients.has(sessionId)) throw new Error('CSS agent is not enabled');
        const frame = p.frameId ? this.#frameById(p.frameId) : this.main;
        const res = await frame.hook('inspectCss', { action: 'createStyleSheet' });
        if (res?.error || !res?.id) throw new Error(res?.error || 'Could not create style sheet');
        return { styleSheetId: 'style-sheet-' + frame.base + '-' + res.id };
      }
      case 'CSS.forcePseudoState': {
        if (!this.#styleClients.has(sessionId)) throw new Error('CSS agent is not enabled');
        const frame = this.#frameOf(p);
        const res = await frame.hook('inspectCss', { action: 'forcePseudoState', nodeId: p.nodeId % NODE_STEP, forcedPseudoClasses: p.forcedPseudoClasses ?? [] });
        if (res?.error) throw new Error(res.error);
        return {};
      }
      case 'Debugger.resume': {
        const stop = this.#pausedForSession(sessionId);
        if (!stop) throw new Error('Can only perform operation while paused.');
        this.#resumeDebugger(stop, 'resume');
        return {};
      }
      case 'Debugger.stepInto': case 'Debugger.stepOver': case 'Debugger.stepOut': {
        const stop = this.#pausedForSession(sessionId);
        if (!stop) throw new Error('Can only perform operation while paused.');
        this.#resumeDebugger(stop, name);
        return {};
      }
      case 'Debugger.pause': {
        if (!this.#debuggers.has(sessionId)) throw new Error('Debugger agent is not enabled');
        const sent = new Set();
        for (const f of this.main.tree()) if (f.engine && !this.#paused.has(f.engine.owner) && !sent.has(f.engine.owner)) {
          sent.add(f.engine.owner);
          await f.call('Debugger.pause', {}).catch(() => {});
        }
        return {};
      }
      case 'Debugger.continueToLocation': {
        const stop = this.#pausedForSession(sessionId);
        if (!stop) throw new Error('Can only perform operation while paused.');
        const loc = p.location;
        const entry = this.#sources.get(loc?.scriptId);
        if (!entry) throw new Error('No script with passed id.');
        const serial = DebugSupport.serialFor(loc.scriptId, entry.frame.base);
        const res = await this.#callMaybePaused(entry.frame, 'Debugger.getPossibleBreakpoints', {
          serial, startLine: loc.lineNumber || 0, startColumn: loc.columnNumber || 0,
        });
        const first = res.locations?.[0];
        if (!first) throw new Error('Could not resolve target location.');
        this.#resumeDebugger(stop, 'toPc:' + first.pc);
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
        const serial = DebugSupport.serialFor(start.scriptId, entry.frame.base);
        const res = await this.#callMaybePaused(entry.frame, 'Debugger.getPossibleBreakpoints', {
          serial, startLine: start.lineNumber || 0, startColumn: start.columnNumber || 0,
          ...(p.end ? { endLine: p.end.lineNumber || 0, endColumn: p.end.columnNumber || 0 } : {}),
        });
        return { locations: (res.locations || []).map(l => ({ scriptId: start.scriptId, lineNumber: l.lineNumber, columnNumber: l.columnNumber })) };
      }
      case 'Debugger.evaluateOnCallFrame': {
        const hit = this.#pausedForCallFrame(p.callFrameId);
        if (!hit || !hit.stop.owners.has(sessionId)) throw new Error('Can only perform operation while paused.');
        return hit.stop.engine.callWhilePaused('Debugger.evaluateOnCallFrame', { ...p, frameIndex: hit.frameIndex });
      }
      case 'Debugger.setVariableValue': {
        const hit = this.#pausedForCallFrame(p.callFrameId);
        if (!hit || !hit.stop.owners.has(sessionId)) throw new Error('Can only perform operation while paused.');
        return hit.stop.engine.callWhilePaused('Debugger.setVariableValue', { ...p, frameIndex: hit.frameIndex });
      }
      case 'Debugger.setSkipAllPauses': case 'Debugger.setBreakpointsActive': {
        const key = name === 'setSkipAllPauses' ? 'skip' : 'active';
        if (typeof p[key] !== 'boolean') throw new Error('Invalid parameters');
        this.#breakSettings(sessionId)[key] = p[key];
        this.#syncBreaks();
        return {};
      }
      case 'Debugger.setPauseOnExceptions': {
        if (!this.#debuggers.has(sessionId)) throw new Error('Debugger agent is not enabled');
        const index = ['none','caught','uncaught','all'].indexOf(p.state);
        if (index < 0) throw new Error('Unknown pause on exceptions mode: ' + p.state);
        this.#breakSettings(sessionId).exceptions = index * 2;
        this.#syncBreaks();
        return {};
      }
      case 'Debugger.setBlackboxPatterns': {
        if (!Array.isArray(p.patterns) || p.patterns.some(pattern => typeof pattern !== 'string'))
          throw new Error('Invalid parameters');
        let patterns;
        try { patterns = p.patterns.map(pattern => new RegExp(pattern)); }
        catch (err) { throw new Error('Pattern parser error: ' + err.message); }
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
          if (!Number.isInteger(pos?.lineNumber) || !Number.isInteger(pos?.columnNumber) ||
              pos.lineNumber < 0 || pos.columnNumber < 0) throw new Error('Invalid parameters');
          if (previous && (pos.lineNumber < previous.lineNumber ||
              pos.lineNumber === previous.lineNumber && pos.columnNumber <= previous.columnNumber))
            throw new Error('Input positions array is not sorted or contains duplicate entries.');
          previous = pos;
        }
        const ranges = this.#breakSettings(sessionId).ranges;
        if (p.positions.length) ranges.set(p.scriptId, p.positions);
        else ranges.delete(p.scriptId);
        return {};
      }
      case 'Debugger.getScriptSource': {
        if (!this.#debuggers.has(sessionId)) throw new Error('Debugger agent is not enabled');
        const entry = this.#sources.get(p.scriptId);
        if (!entry) throw new Error('No script for id: ' + p.scriptId);
        return {scriptSource:entry.text};
      }
      case 'Runtime.setCustomObjectFormatterEnabled':
        if (typeof p.enabled !== 'boolean') throw new Error('enabled must be a boolean');
        if (!p.enabled) this.#formatters.delete(sessionId);
        else if (!this.#formatters.has(sessionId)) this.#formatters.set(sessionId,{pending:Promise.resolve()});
        return {};
      case 'Runtime.getProperties': case 'Runtime.awaitPromise':
        return this.#runtimeCall(sessionId,this.#frameOf(p),method,p);
      case 'Runtime.compileScript': {
        const scripts = this.#compiled.get(sessionId);
        if (!scripts) throw new Error('Runtime agent is not enabled');
        const frame = this.#frameOf(p), base = frame.base;
        const context = p.executionContextId ?? base;
        if (!Number.isInteger(context) || context < base || context > base + this.#worlds.length)
          throw new Error('Cannot find context with specified id');
        const scriptId = String(this.#nextScript++);
        const result = await frame.call(method, {...p, debugScript:Number(scriptId)});
        if (result.scriptId === undefined) return result;
        if (base !== frame.base) throw new Error('Execution context was destroyed');
        // A template number only identifies code inside a single engine.
        scripts.set(scriptId, {frame, base, template: result.scriptId, context});
        this.parsed(frame, {text:p.expression, url:p.sourceURL, line:1}, scriptId, context);
        return {scriptId};
      }
      case 'Runtime.runScript': {
        const scripts = this.#compiled.get(sessionId);
        if (!scripts) throw new Error('Runtime agent is not enabled');
        const entry = scripts.get(p.scriptId);
        if (!entry || entry.base !== entry.frame.base) throw new Error('No script with given id');
        if (p.executionContextId !== undefined && p.executionContextId !== entry.context)
          throw new Error('Cannot find context with specified id');
        scripts.delete(p.scriptId);
        return this.#runtimeCall(sessionId,entry.frame,method, {...p, scriptId: entry.template, executionContextId: entry.context});
      }
      case 'DOM.setInspectedNode': {
        const {nodeId} = p;
        const frame = this.#frameOf({nodeId}), base = frame.base;
        const result = await this.#call(frame, 'DOM.requestNode', {nodeId});
        const list = this.#inspected.get(sessionId) ?? [];
        list.unshift({frame,base,id:result.nodeId % NODE_STEP});
        if (list.length > 5) list.pop();
        this.#inspected.set(sessionId,list);
        return {};
      }
      case 'Runtime.evaluate': case 'Runtime.callFunctionOn': {
        if (p.uniqueContextId) { const { uniqueContextId, ...rest } = p; p = { ...rest, [method === 'Runtime.evaluate' ? 'contextId' : 'executionContextId']: parseInt(uniqueContextId, 10) }; }
        const frame = this.#frameOf(p);
        if (method === 'Runtime.evaluate' && p.includeCommandLineAPI) {
          const list = this.#inspected.get(sessionId) ?? [];
          p = {...p, inspectedNodes:list.map(item => item.base === frame.base ? item.id : 0)};
        }
        if (this.#debuggers.size) {
          if (method === 'Runtime.evaluate' && typeof p._ksExpr === 'number' && typeof Process !== 'undefined' && Process.readCachedExpr) {
            const { _ksExpr, ...rest } = p;
            p = { ...rest, expression: Process.readCachedExpr(_ksExpr) };
          }
          const text = method === 'Runtime.evaluate' ? p.expression : p.functionDeclaration;
          const debugScript = this.#nextScript++;
          if (typeof text === 'string' && text.length <= 1048576) {
            const context = p.contextId ?? p.executionContextId ?? frame.base;
            this.#compiling.set(debugScript,{frame,base:frame.base,text,context});
          }
          try { return await this.#runtimeCall(sessionId,frame,method,{...p,debugScript}); }
          finally { this.#compiling.delete(debugScript); }
        }
        return this.#runtimeCall(sessionId,frame,method,p);
      }
      case 'Runtime.releaseObject':
        return this.#callMaybePaused(this.#frameOf(p), method, p);
      case 'Runtime.releaseObjectGroup': for (const f of this.main.tree()) if (f.base) this.#callMaybePaused(f, method, p).catch(() => {}); return {};
      case 'Page.bringToFront': return this.tabs.activate(this);
      case 'Emulation.setFocusEmulationEnabled': return this.#emulateFocus(sessionId, p.enabled);
      case 'Page.navigate': {
        const frame = p.frameId ? this.#frameById(p.frameId) : this.main;
        const here = frame.url.split('#')[0];
        if (URL.canParse(p.url) && p.url.includes('#') && new URL(p.url).href.split('#')[0] === here) {
          await frame.call('Runtime.evaluate', { expression: `location.href = ${JSON.stringify(p.url)}` });
          return { frameId: frame.id };
        }
        const result = await frame.navigate(p.url, { browserInitiated: true, referer: p.referrer || undefined, committed: loaderId => reply({ frameId: frame.id, loaderId }) });
        return { frameId: frame.id, ...result };
      }
      case 'Page.reload': this.main.reload(!!p.ignoreCache); return {};
      case 'Page.stopLoading': await this.main.stopLoading(); return {};
      case 'Page.getNavigationHistory': return this.tabHistory.describe();
      case 'Page.navigateToHistoryEntry': {
        const at = this.tabHistory.steps.indexOf(p.entryId);
        if (at < 0) throw new Error('No entry with passed id');
        this.tabHistory.go(at);
        return {};
      }
      case 'Page.resetNavigationHistory': this.tabHistory.reset(); return {};
      case 'Page.handleJavaScriptDialog': this.#closeDialog(p.accept, p.promptText ?? this.#dialog?.defaultPrompt ?? ''); return {};
      case 'Page.setInterceptFileChooserDialog': this.#chooser = p.enabled; return {};
      case 'Page.setFontFamilies':
        if (!p.fontFamilies || typeof p.fontFamilies !== 'object' || Array.isArray(p.fontFamilies))
          throw new Error('Expected fontFamilies');
        if (this.#fontOverrides.has(sessionId)) throw new Error('Font families can only be set once');
        this.#fontOverrides.set(sessionId, p.fontFamilies);
        await this.#applyFonts();
        return {};
      case 'Page.setBypassCSP': this.bypassCSP = p.enabled; return {};
      case 'Page.close': this.browser.closePage(this); return {};
      case 'Host.print': throw new Error('Internal print command');
      case 'Page.printToPDF': {
        const { data } = await this.#printPDF(p);
        if (p.transferMode !== 'ReturnAsStream') return { data };
        const handle = newId();
        this.#streams.set(handle, data);
        return { data: '', stream: handle };
      }
      case 'IO.read': {
        const data = this.#streams.get(p.handle);
        if (data === undefined) throw new Error('Invalid stream handle');
        this.#streams.set(p.handle, '');
        return { base64Encoded: true, data, eof: true };
      }
      case 'IO.close': this.#streams.delete(p.handle); return {};
      case 'Emulation.setDeviceMetricsOverride': return this.#setMetrics(p);
      case 'Emulation.clearDeviceMetricsOverride': return this.windowMetrics ? this.#setMetrics(this.windowMetrics) : this.#setMetrics({ width: 1280, height: 720, deviceScaleFactor: 1, mobile: false }, false);
      case 'Emulation.setScriptExecutionDisabled':
        this.scriptsDisabled = !!p.value;
        await Promise.all([...this.main.tree()].filter(f => f.base).map(f => {
          if (f.engine?.isLazy) { f.engine.updateLazy(c => { c.opts.scriptsDisabled = this.scriptsDisabled; }); return; }
          return f.call(method, p);
        }));
        return {};
      case 'Emulation.setEmulatedMedia':
        this.#mediaOverrides.delete(sessionId);
        this.#mediaOverrides.set(sessionId, p);
        await this.#applyMedia();
        return {};
      case 'Emulation.setTouchEmulationEnabled': this.touch = p.enabled ? (p.maxTouchPoints || 1) : +(process.env.KS_TOUCH ?? 0); return {};
      case 'Emulation.setUserAgentOverride': case 'Network.setUserAgentOverride': this.userAgent = p.userAgent || USER_AGENT; return {};
      case 'Network.setBypassServiceWorker':
        if (typeof p.bypass !== 'boolean') throw new Error('bypass must be a boolean');
        if (p.bypass) this.network.bypass.add(sessionId);
        else this.network.bypass.delete(sessionId);
        return {};
      case 'Network.setCacheDisabled': await this.cacheOverride(sessionId, p.cacheDisabled); return {};
      case 'Network.setExtraHTTPHeaders': this.network.extraHeaders = p.headers; return {};
      case 'Network.setBlockedURLs': this.network.blocked = p.urls ?? []; return {};
      case 'Network.emulateNetworkConditions': this.#setOffline(!!p.offline); return {};
      case 'Network.emulateNetworkConditionsByRule': this.#setOffline(!!p.offline); return {};
      case 'Network.getResponseBody': return this.network.body(sessionId, p.requestId);
      case 'Network.getCookies': return { cookies: this.context.cookies.list(p.urls ?? [this.url]) };
      case 'Network.getAllCookies': return { cookies: this.context.cookies.list() };
      case 'Network.setCookie': { const success = this.context.cookies.setParam(p); this.browser.cookiesChanged(this.context); return { success }; }
      case 'Network.setCookies': return this.browser.setCookies(this.context, p.cookies);
      case 'Network.deleteCookies': this.context.cookies.remove(p); this.browser.cookiesChanged(this.context); return {};
      case 'Network.clearBrowserCookies': this.context.cookies.clear(); this.browser.cookiesChanged(this.context); return {};
      case 'Fetch.enable': this.network.enableFetch(sessionId,p); domains.add('Fetch'); return {};
      case 'Fetch.continueWithAuth': return this.network.continueWithAuth(sessionId,p);
      case 'Fetch.continueRequest': return this.network.continueRequest(sessionId,p);
      case 'Fetch.fulfillRequest': return this.network.fulfillRequest(sessionId,p);
      case 'Fetch.failRequest': return this.network.failRequest(sessionId,p);
      case 'DOM.setFileInputFiles': {
        const frame = this.#frameOf(p), context = frame.base;
        const {node} = await this.#call(frame, 'DOM.describeNode', {...p, depth:0});
        const attrs = new Map();
        for (let i = 0; i < (node.attributes?.length ?? 0); i += 2)
          attrs.set(node.attributes[i],node.attributes[i+1]);
        if (node.localName !== 'input' || attrs.get('type')?.toLowerCase() !== 'file')
          throw Error('Node is not a file input');
        const directory = attrs.has('webkitdirectory');
        const data = await inputFiles(p.files, directory);
        if (frame.closed || frame.base !== context) throw Error('Cannot find context with specified id');
        return this.#call(frame, method, { ...p, data });
      }
      case 'DOM.highlightNode': case 'Overlay.highlightNode': {
        if (!domains.has('Overlay')) throw Error('Overlay must be enabled before a tool can be shown');
        const frame = this.#frameOf(p);
        const {node} = await this.#call(frame,'DOM.describeNode',{...p,depth:0});
        this.#highlights.set(sessionId,{frame,base:frame.base,nodeId:node.nodeId,config:p.highlightConfig ?? {}});
        return {};
      }
      case 'Overlay.highlightQuad': {
        if (!domains.has('Overlay')) throw Error('Overlay must be enabled before a tool can be shown');
        if (!Array.isArray(p.quad) || p.quad.length !== 8) throw Error('Expected an 8-point quad');
        this.#highlights.set(sessionId,{quad:p.quad,color:p.color ?? {r:111,g:168,b:220,a:0.66}});
        return {};
      }
      case 'Overlay.highlightRect': {
        if (!domains.has('Overlay')) throw Error('Overlay must be enabled before a tool can be shown');
        const {x=0,y=0,width=0,height=0} = p;
        this.#highlights.set(sessionId,{quad:[x,y,x+width,y,x+width,y+height,x,y+height],color:p.color ?? {r:111,g:168,b:220,a:0.66}});
        return {};
      }
      case 'Overlay.highlightFrame': {
        if (!domains.has('Overlay')) throw Error('Overlay must be enabled before a tool can be shown');
        const frame = this.#frameById(p.frameId);
        if (frame.main) {
          const {cssLayoutViewport:v} = await this.#metrics();
          this.#highlights.set(sessionId,{quad:[0,0,v.clientWidth,0,v.clientWidth,v.clientHeight,0,v.clientHeight],color:p.contentColor ?? {r:111,g:168,b:220,a:0.66}});
        } else {
          const {nodeId} = await this.#call(frame.parent, 'DOM.getFrameOwner', { key: frame.key });
          this.#highlights.set(sessionId,{frame:frame.parent,base:frame.parent.base,nodeId,config:{contentColor:p.contentColor ?? {r:111,g:168,b:220,a:0.66}}});
        }
        return {};
      }
      case 'DOM.hideHighlight': case 'Overlay.hideHighlight':
        this.#highlights.delete(sessionId);
        return {};
      case 'Overlay.getHighlightObjectForTest': {
        const frame = this.#frameOf(p);
        const {model} = await this.#offset(frame,await this.#call(frame,'DOM.getBoxModel',p));
        const active = this.#highlights.get(sessionId);
        const cfg = active && active.nodeId === p.nodeId ? active.config : {};
        return {highlight:{paths:highlightPaths(model, cfg, this.#visual)}};
      }
      case 'DOM.performSearch': return this.#dom(sessionId).search(this.main.tree(),p.query);
      case 'DOM.getSearchResults': {
        const res = await this.#dom(sessionId).results(p,this.#updates(sessionId));
        for (const id of res.nodeIds) this.#recordDom(sessionId, this.#frameOf({nodeId:id}), [id]);
        return res;
      }
      case 'DOM.discardSearchResults': return this.#dom(sessionId).discard(p.searchId);
      case 'DOM.markUndoableState': return this.#dom(sessionId).mark();
      case 'DOM.undo': case 'DOM.redo': return this.#dom(sessionId).replay(name);
      case 'DOM.setAttributeValue': case 'DOM.removeAttribute': case 'DOM.setNodeValue':
      case 'DOM.removeNode': case 'DOM.moveTo':
        return this.#dom(sessionId).edit(this.#frameOf(p),name,p);
      case 'DOM.getNodeStackTraces': {
        const frame = this.#frameOf(p);
        const {epoch,creation} = await this.#call(frame,method,p);
        const tracked = this.#traceRanges.get(sessionId)?.some(r => epoch >= r.start && epoch < r.end);
        if (tracked && creation) this.fixStackTrace(frame, creation);
        return tracked ? {creation} : {};
      }
      case 'DOM.setNodeStackTracesEnabled': return this.#traceNodes(sessionId, !!p.enable);
      case 'DOM.getDocument': {
        const frame = this.#frameOf(p);
        const depth = p.depth ?? 2, pierce = !!p.pierce;
        const result = await this.#call(frame, method, p);
        await this.#attachContentDocs(frame, result.root, depth, pierce);
        this.#recordDom(sessionId, frame, [result.root]);
        await this.#updates(sessionId).expose(frame, [result.root]);
        return result;
      }
      case 'DOM.querySelector': case 'DOM.querySelectorAll': case 'DOM.requestNode': {
        const frame = this.#frameOf(p);
        const result = await this.#call(frame, method, p);
        const nodes = result.nodeIds ?? [result.nodeId];
        this.#recordDom(sessionId, frame, nodes);
        await this.#updates(sessionId).expose(frame, nodes);
        return result;
      }
      case 'DOM.getNodeForLocation': {
        const {frame, x, y} = await this.main.hit(p.x, p.y);
        return {...await this.#call(frame, method, {...p, x, y}), frameId:frame.id};
      }
      case 'DOM.requestChildNodes': {
        const depth = p.depth ?? 1;
        if (!Number.isInteger(depth) || depth === 0 || depth < -1) throw new Error('Invalid depth');
        const frame = this.#frameOf(p);
        const {node} = await this.#call(frame, 'DOM.describeNode', {...p, depth});
        await this.#attachContentDocs(frame, node, depth, !!p.pierce);
        this.#recordDom(sessionId, frame, [node]);
        await this.#updates(sessionId).expose(frame,[node]);
        this.browser.send({sessionId, method:'DOM.setChildNodes', params:{parentId:node.nodeId, nodes:node.children ?? []}});
        return {};
      }
      case 'Accessibility.getRootAXNode':
      case 'Accessibility.getFullAXTree':
      case 'Accessibility.getChildAXNodes':
      case 'Accessibility.getAXNodeAndAncestors':
      case 'Accessibility.getPartialAXTree':
      case 'Accessibility.queryAXTree': {
        const frame = name === 'getChildAXNodes' && !p.frameId && typeof p.id === 'string'
          ? this.#frameOf({contextId:parseInt(p.id, 10)}) : this.#frameOf(p);
        let target = p.id;
        if (p.objectId || p.nodeId || p.backendNodeId) {
          const {node} = await this.#call(frame, 'DOM.describeNode', {...p, depth:0});
          target = frame.base + '.' + node.backendNodeId;
        }
        if (!target && !['getFullAXTree', 'getRootAXNode'].includes(name)) throw new Error('Node identifier required');
        const watch = this.#axClients.has(sessionId) &&
          ['getRootAXNode','getChildAXNodes','getAXNodeAndAncestors'].includes(name) ? [sessionId] : undefined;
        const result = await frame.hook('accessibility', {
          method:name, watch, frameId:frame.id, base:frame.base, offset:frame.number * NODE_STEP, target,
          depth:name === 'getChildAXNodes' ? 1 : name === 'getFullAXTree' && p.depth >= 0 ? p.depth : undefined,
          role:p.role, accessibleName:p.accessibleName, fetchRelatives:p.fetchRelatives !== false
        });
        if (!result) throw new Error('Could not inspect accessibility tree');
        return result;
      }
      case 'DOM.getFlattenedDocument': {
        const depth = p.depth ?? -1, pierce = !!p.pierce;
        const {root} = await this.#call(this.main, 'DOM.getDocument', { depth, pierce });
        await this.#attachContentDocs(this.main, root, depth, pierce);
        this.#recordDom(sessionId, this.main, [root]);
        await this.#updates(sessionId).expose(this.main,[root]);
        // CDP lists descendants before their parent, in tree order.
        const nodes = [], stack = [root];
        while (stack.length) {
          const node = stack.pop();
          const subs = [];
          if (node.children?.length) { subs.push(...node.children); delete node.children; }
          if (pierce && node.shadowRoots?.length) { subs.push(...node.shadowRoots); }
          if (pierce && node.templateContent) { subs.push(node.templateContent); }
          if (pierce && node.contentDocument) { subs.push(node.contentDocument); }
          if (subs.length && !node.__flattened) {
            node.__flattened = true;
            stack.push(node);
            for (let i=subs.length-1; i>=0; i--) stack.push(subs[i]);
          } else {
            delete node.__flattened;
            nodes.push(node);
          }
        }
        return {nodes};
      }
      case 'DOM.pushNodeByPathToFrontend': {
        const path = p.path.split(',');
        if (path.length % 2) throw new Error('No node found for given path');
        let curFrame = this.main;
        let {root:node} = await this.#call(curFrame, 'DOM.getDocument', {depth:1, pierce:true});
        await this.#attachContentDocs(curFrame, node, 1, true);
        for (let i=0; i<path.length; i+=2) {
          if (i) {
            ({node} = await this.#call(curFrame, 'DOM.describeNode', {nodeId:node.nodeId, depth:1, pierce:true}));
            await this.#attachContentDocs(curFrame, node, 1, true);
          }
          const idx = path[i], want = path[i+1];
          if (idx === 'a' && (want === '#document-fragment' || want === 'shadowRoot')) {
            node = node.shadowRoots?.[0];
          } else if (idx === 'd' && want === '#document' && node.contentDocument) {
            curFrame = [...this.#frames.values()].find(x => x.id === node.frameId) ?? curFrame;
            node = node.contentDocument;
          } else {
            const children = (node.children ?? []).filter(n => n.nodeType !== 3 || n.nodeValue.trim());
            node = children[Number(idx)];
            if (!node || node.nodeName !== want) throw new Error('No node found for given path');
          }
          if (!node) throw new Error('No node found for given path');
        }
        this.#recordDom(sessionId, curFrame, [node.nodeId]);
        await this.#updates(sessionId).expose(curFrame,[node.nodeId]);
        return {nodeId:node.nodeId};
      }
      case 'DOM.pushNodesByBackendIdsToFrontend': {
        const nodeIds = [];
        for (const backendNodeId of p.backendNodeIds) {
          try {
            const f = this.#frameOf({backendNodeId});
            const {nodeId} = await this.#call(f, 'DOM.requestNode', {backendNodeId});
            this.#recordDom(sessionId, f, [nodeId]);
            await this.#updates(sessionId).expose(f,[nodeId]);
            nodeIds.push(nodeId);
          } catch (error) {
            if (!/find node|No node/.test(error.message)) throw error;
            nodeIds.push(0);
          }
        }
        return {nodeIds};
      }
      case 'DOM.resolveNode': {
        // Backend node ids are shared within an engine. Resolve the
        // wrapper in the requested world, even for a sibling frame.
        const frame = this.#frameOf(p);
        const source = this.#frameOf({backendNodeId:p.backendNodeId, nodeId:p.nodeId});
        const world = p.executionContextId;
        if (!frame.engine || frame.engine.owner !== source.engine?.owner ||
            (world !== undefined && (world < frame.base || world > frame.base + this.#worlds.length)))
          throw new Error('Could not find node with given id');
        const key = p.backendNodeId !== undefined ? 'backendNodeId' : 'nodeId';
        return this.#call(frame, method, {...p, [key]:p[key] % NODE_STEP});
      }
      case 'DOM.describeNode': {
        const frame = this.#frameOf(p, true), r = await this.#call(frame, method, p);
        const node = await this.#attachContentDocs(frame, r.node, p.depth ?? 0, !!p.pierce);
        if (!node.frameId && (node.nodeType === 9 || node.nodeName === 'HTML')) node.frameId = frame.id;
        return { node };
      }
      case 'DOM.getFrameOwner': {
        const frame = [...this.#frames.values()].find(f => f.id === p.frameId);
        if (!frame) throw new Error('Frame with the given id was not found.');
        if (frame.main) throw new Error('Frame with the given id does not belong to the target.');
        return this.#call(frame.parent, method, { key: frame.key });
      }
      case 'DOM.getContentQuads': case 'DOM.getBoxModel': {
        const frame = this.#frameOf(p);
        return this.#offset(frame, await this.#call(frame, method, p));
      }
      case 'DOM.scrollIntoViewIfNeeded': {
        const frame = this.#frameOf(p), result = await this.#call(frame, method, p);
        for (let f = frame; f.parent; f = f.parent) await f.parent.hook('frameReveal', { key: f.key }).catch(() => {});
        return result;
      }
      case 'Input.setIgnoreInputEvents':
        if (typeof p.ignore !== 'boolean') throw Error('ignore required');
        if (p.ignore) this.#ignoreInput.add(sessionId);
        else this.#ignoreInput.delete(sessionId);
        return {};
      case 'Page.getLayoutMetrics': return this.#metrics();
      case 'Input.synthesizePinchGesture': {
        const {x,y,scaleFactor,gestureSourceType='default'} = p;
        if (![x,y,scaleFactor].every(Number.isFinite) || scaleFactor <= 0 ||
            !['default','mouse','touch'].includes(gestureSourceType)) throw Error('Expected a pinch with a positive scale');
        return this.#setZoom({x,y,factor:scaleFactor,touch:gestureSourceType === 'touch'});
      }
      case 'Emulation.setPageScaleFactor':
        if (!Number.isFinite(p.pageScaleFactor) || p.pageScaleFactor <= 0) throw Error('Invalid page scale');
        return this.#setZoom({absolute:p.pageScaleFactor});
      case 'Input.setInterceptDrags':
        if (p.enabled) this.#interceptDrags.add(sessionId);
        else this.#interceptDrags.delete(sessionId);
        return {};
      case 'Input.dispatchDragEvent': {
        const { type, x, y, data } = p;
        if (!['dragEnter','dragOver','drop','dragCancel'].includes(type) ||
            !Number.isFinite(x) || !Number.isFinite(y) || !Array.isArray(data?.items) ||
            !data.items.every(i => typeof i?.mimeType === 'string' && typeof i.data === 'string') ||
            !Number.isInteger(data.dragOperationsMask)) throw Error('Invalid drag event');
        if (data.files?.length) throw Error('File drags are not supported');
        if (this.#dragSource && (type === 'dragCancel' || type === 'drop')) {
          await this.#finishDrag(type === 'dragCancel',p);
        } else await this.#routeDrag(p);
        return {};
      }
      case 'Input.imeSetComposition': {
        if (typeof p.text !== 'string' || !Number.isInteger(p.selectionStart) || !Number.isInteger(p.selectionEnd))
          throw Error('Invalid composition');
        const frame = this.focused.engine ? this.focused : this.main;
        if (!await frame.hook('composition',p)) throw Error('No editable text control');
        return {};
      }
      case 'Input.synthesizeScrollGesture': {
        const {x,y,xDistance = 0,yDistance = 0,repeatCount = 0,repeatDelayMs = 250} = p;
        if (![x,y,xDistance,yDistance,repeatDelayMs].every(Number.isFinite) ||
            !Number.isSafeInteger(repeatCount) || repeatCount < 0 || repeatDelayMs < 0)
          throw Error('Invalid scroll gesture');
        for (let i=0; i<=repeatCount; i++) {
          if (i) await new Promise(done => setTimeout(done,repeatDelayMs));
          if (!this.sessions.has(sessionId) || this.#ignoreInput.size) break;
          await this.#mouse({type:'mouseWheel',x,y,deltaX:-xDistance,deltaY:-yDistance});
        }
        return {};
      }
      case 'Input.dispatchKeyEvent':
        if (p.key === 'Escape' && (p.type === 'keyDown' || p.type === 'rawKeyDown')) {
          await this.#mouseQueue;
          if (this.#dragSource) { await this.#finishDrag(true); return {}; }
        }
        break;
      case 'Input.dispatchMouseEvent': { const r = await this.#mouse(p); this.main.refreshTitle(); return r; }
      case 'Page.captureScreenshot': return this.#capture({...p,sceneTicket:undefined,sceneBase:undefined},sessionId);
      case 'Page.startScreencast': {
        this.#stopCast();
        const options = { ...p, format: p.format === 'png' ? 'png' : 'jpeg' };
        const interval = Math.min(60000, Math.max(16 * (p.everyNthFrame || 1), p.minFrameIntervalMs || 0, 16));
        this.#cast = { owner: sessionId, options, interval, dropped:0, error:'' };
        this.browser.send({ sessionId, method: 'Page.screencastVisibilityChanged', params: { visible: true } });
        this.#scheduleCast(this.#cast, 0);
        return {};
      }
      case 'Page.stopScreencast': this.#stopCast(sessionId); return {};
      case 'Page.screencastFrameAck': {
        const cast = this.#cast;
        if (cast && cast.owner === sessionId && cast.pending && cast.pending === p.sessionId) {
          cast.pending = 0;
          this.#scheduleCast(cast, Math.max(0, cast.next - Date.now()));
        }
        return {};
      }
      case 'Performance.getMetrics': return { metrics: [] };
    }
    if (STUBS.has(method)) return {};
    if (method === 'Input.dispatchTouchEvent') {
      const pts = Array.isArray(p.touchPoints) ? p.touchPoints : [];
      let frame = this.#touchFrame?.engine ? this.#touchFrame : null;
      if (!frame && p.type === 'touchStart' && pts.length) {
        const hit = await this.main.hit(pts[0].x, pts[0].y);
        frame = this.#touchFrame = hit.frame;
      }
      if (!frame) frame = this.focused.engine ? this.focused : this.main;
      if (p.type === 'touchStart') this.#touchActive += pts.length;
      else if (p.type === 'touchCancel') { this.#touchActive = 0; this.#touchFrame = null; }
      else if (p.type === 'touchEnd') {
        this.#touchActive = pts.length ? Math.max(0, this.#touchActive - pts.length) : 0;
        if (!this.#touchActive) this.#touchFrame = null;
      }
      let mapped = p;
      if (!frame.main && pts.length) {
        const flat = pts.flatMap(pt => [pt.x, pt.y]);
        const local = await frame.mapPoints(flat, true);
        mapped = { ...p, touchPoints: pts.map((pt, i) => ({ ...pt, x: local[i * 2], y: local[i * 2 + 1] })) };
      }
      const result = await frame.call(method, mapped);
      // A two-contact pinch can start zoom even at scale 1. Later pans
      // change the offset used by input mapping, metrics and capture.
      if (frame.main && p.type === 'touchMove' && (this.#visual || this.#touchActive > 1))
        await this.#setZoom({read:true});
      this.main.refreshTitle();
      return result;
    }
    if (domain === 'Input') {
      const result = await (this.focused.engine ? this.focused : this.main).call(method, p);
      this.main.refreshTitle(); // scripts may have changed the title
      return result;
    }
    return domain === 'Page' || domain === 'Emulation' ? this.#frameOf(p.frameId ? { frameId: p.frameId } : {}).call(method, p) : this.#call(this.#frameOf(p), method, p);
  }
}

// Methods accepted without effect.
const STUBS = new Set([
  'Page.setWebLifecycleState', 'Page.setAdBlockingEnabled', 'Page.setDownloadBehavior',
  'Network.overrideNetworkState', 'Network.setAttachDebugStack', 'Security.setIgnoreCertificateErrors',
  'Emulation.setEmitTouchEventsForMouse', 'Emulation.setLocaleOverride', 'Emulation.setTimezoneOverride', 'Emulation.setGeolocationOverride', 'Emulation.clearGeolocationOverride',
  'Emulation.setCPUThrottlingRate', 'Emulation.setIdleOverride', 'Emulation.clearIdleOverride', 'Emulation.setVisibleSize', 'Emulation.setEmulatedVisionDeficiency', 'Emulation.setScrollbarsHidden',
  'Target.setAutoAttach', 'Target.activateTarget', 'Runtime.setMaxCallStackSizeToCapture', 'DOMDebugger.setInstrumentationBreakpoint', 'Overlay.setShowViewportSizeOnResize',
  'Performance.setTimeDomain', 'ServiceWorker.setForceUpdateOnPageLoad', 'Storage.setInterestGroupTracking', 'Autofill.setAddresses', 'WebAuthn.setUserVerified',
]);
