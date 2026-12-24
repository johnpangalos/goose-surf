// A frame of a page: one engine process, the document in it, and what that
// document asks of the host. Frames inside it are engines of their own.
import { Engine, Seat } from './engine.mjs';
import { site } from './cookies.mjs';
import { displayable } from './network.mjs';
import { Worker, SharedWorkers } from './worker.mjs';
import { ServiceWorkers } from './service-worker.mjs';
import { answer, decodeAs, documentEncoding, streamDecoder } from './encoding.mjs';
import { Sockets } from './socket.mjs';
import { basename } from 'node:path';
import { newId, now, safeDecode } from './common.mjs';

const CONTEXT_STEP = 1000;
const isXML = mime => /^(text|application)\/xml$|\+xml$/.test(mime);
// What a sandbox allows, as its `allow-…` words; null is no sandbox.
const sandboxWords = text => text.toLowerCase().split(/[ \t\n\f\r]+/).filter(w => w.startsWith('allow-'));
const bothAllow = (a, b) => (!a ? b : !b ? a : a.filter(w => b.includes(w)));
const escapeHTML = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

export class Frame {
  id = newId();
  loaderId = newId();
  url = 'about:blank';
  mime = 'text/html';
  title = '';
  referrerPolicy = '';
  charset = 'UTF-8'; // of the document
  navigationSource = null; // the document that started the navigation under way
  children = new Map(); // iframe element's key -> frame
  workers = new Map(); // the document's worker number -> worker
  base = 0; // id of the main world's context
  flags = null; // the sandbox its element or opener puts documents in
  sandbox = null; // the one its document is in
  history = []; // Session entries of this frame, including same-document entries.
  at = -1;
  engine = null;
  #imageResponse;
  #doc = 0; // numbers documents, to tell same-document history entries
  #lifecycle = [];
  #navigation = 0;
  #pendingNavigation = null;
  #stops = 0;
  #idleTimer = null;
  #windows = new Map(); // window number -> page the document opened
  #sockets = new Sockets();
  #deferred = new Map();
  #streams = new Map(); // fetch number -> controller of a response still arriving
  #sightChildren = new Set();
  #sightOn = false;
  #closed = false;

  // `place`: where documents of the parent's origin go in its engine
  constructor(page, { parent = null, key = 0, name = '', size = null, place = 0 } = {}) {
    Object.assign(this, { page, parent, key, name, size, place });
    if (!parent && page.sandboxFlags) this.flags = this.sandbox = page.sandboxFlags;
    this.number = page.adopt(this);
  }
  get main() { return !this.parent; }
  get closed() { return this.#closed; }
  // The document whose origin this one has.
  get site() { return /^about:/.test(this.url) ? this.parent?.site ?? this.page.popup?.site ?? this.url : this.url; }
  allows(what) { return !this.sandbox || this.sandbox.includes('allow-' + what); }
  // Is its document of an origin of its own?
  get opaque() { return !this.allows('same-origin'); }
  #originSite = '';
  #originVal = 'null';
  get origin() {
    if (this.opaque) return 'null';
    if (/^about:/.test(this.url)) {
      if (this.parent && this.parent.origin === 'null') return 'null';
      if (this.main && this.page.popup?.origin === 'null') return 'null';
    }
    const s = this.site;
    if (s === this.#originSite) return this.#originVal;
    let o = 'null';
    try { o = new URL(s).origin; } catch {}
    this.#originSite = s;
    this.#originVal = o;
    return o;
  }
  get docId() { return this.#doc; }
  get originKey() {
    const o = this.origin;
    if (o !== 'null') return o;
    if (this.opaque) return 'opaque:' + this.id;
    return this.parent && this.engine instanceof Seat ? this.parent.originKey : 'opaque:' + this.id;
  }
  #evalToolsAllowed(policyHeaders = []) {
    for (const raw of policyHeaders) {
      for (const item of raw.split(',')) {
        const m = /^\s*tools\s*=\s*(.*)$/i.exec(item);
        if (!m) continue;
        const rhs = m[1].trim();
        if (rhs === '()') return false;
        if (rhs === '*') continue;
        const inner = rhs.replace(/^\(|\)$/g, '').trim();
        if (!inner) return false;
        const parts = inner.split(/\s+/);
        const ok = parts.some(p => p === '*' || p === 'self' || p.replace(/^"|"$/g, '') === this.origin);
        if (!ok) return false;
      }
    }
    if (this.main) return true;
    if (!this.parent.toolsAllowed) return false;
    const allow = this.allowAttr;
    if (allow !== null && allow !== undefined) {
      for (const dir of String(allow).split(';')) {
        const words = dir.trim().split(/\s+/).filter(Boolean);
        if (!words.length || words[0].toLowerCase() !== 'tools') continue;
        const tokens = words.slice(1);
        const srcMatches = () => {
          if (!this.srcAttr || /^about:/i.test(this.srcAttr)) return /^about:/i.test(this.url);
          if (this.srcAttr === this.url) return true;
          try { return new URL(this.srcAttr, this.parent.site).origin === this.origin && this.origin !== 'null'; } catch { return false; }
        };
        if (!tokens.length) return srcMatches() || /^about:/i.test(this.url);
        if (tokens.includes('*')) return true;
        for (const tok of tokens) {
          const low = tok.toLowerCase();
          if (low === "'none'") return false;
          if (low === "'self'" && this.originKey === this.parent.originKey) return true;
          if (low === "'src'" && srcMatches()) return true;
          try { if (this.origin !== 'null' && new URL(tok).origin === this.origin) return true; } catch {}
        }
        return false;
      }
    }
    return this.originKey === this.parent.originKey;
  }
  #evalFullscreenAllowed(policyHeaders = []) {
    for (const raw of policyHeaders) {
      for (const item of raw.split(',')) {
        const m = /^\s*fullscreen\s*=\s*(.*)$/i.exec(item);
        if (!m) continue;
        const rhs = m[1].trim();
        if (rhs === '()') return false;
        if (rhs === '*') continue;
        const inner = rhs.replace(/^\(|\)$/g, '').trim();
        if (!inner) return false;
        const parts = inner.split(/\s+/);
        const ok = parts.some(p => p === '*' || p === 'self' || p.replace(/^"|"$/g, '') === this.origin);
        if (!ok) return false;
      }
    }
    if (this.main) return true;
    if (!this.parent.fullscreenAllowed) return false;
    const allow = this.allowAttr;
    if (allow !== null && allow !== undefined) {
      for (const dir of String(allow).split(';')) {
        const words = dir.trim().split(/\s+/).filter(Boolean);
        if (!words.length || words[0].toLowerCase() !== 'fullscreen') continue;
        const tokens = words.slice(1);
        const srcMatches = () => {
          if (!this.srcAttr || /^about:/i.test(this.srcAttr)) return /^about:/i.test(this.url);
          if (this.srcAttr === this.url) return true;
          try { return new URL(this.srcAttr, this.parent.site).origin === this.origin && this.origin !== 'null'; } catch { return false; }
        };
        if (!tokens.length) return srcMatches() || /^about:/i.test(this.url);
        if (tokens.includes('*')) return true;
        for (const tok of tokens) {
          const low = tok.toLowerCase();
          if (low === "'none'") return false;
          if (low === "'self'" && this.originKey === this.parent.originKey) return true;
          if (low === "'src'" && srcMatches()) return true;
          try { if (this.origin !== 'null' && new URL(tok).origin === this.origin) return true; } catch {}
        }
        return false;
      }
    }
    if (this.allowFullscreenAttr) return true;
    return this.originKey === this.parent.originKey;
  }
  #sharesOrigin() { return !!this.parent.engine && (!this.flags || this.flags.includes('allow-same-origin') || this.parent.opaque && this.flags.join() === this.parent.sandbox.join()) && (/^about:/.test(this.url) || (this.origin !== 'null' && this.origin === this.parent.origin)); }
  // Same-origin seats share their parent’s in-memory Storage maps.
  get storageOwner() {
    if (this.#localRoot) return this.parent.parent.storageOwner;
    return this.parent && this.engine instanceof Seat ? this.parent.storageOwner : this;
  }

  // A grandchild can share its grandparent's origin across an intervening
  // remote frame. Keep the Window in the matching engine, while navigation
  // and load events still belong to the actual parent.
  #outerPlace = 0;
  #reserveOuter;
  #localRoot = false;
  #outerWindow(action) {
    return this.parent.parent.hook('outerWindow', { action, key:this.parent.key, number:this.number }).catch(() => 0);
  }
  *tree() { yield this; for (const c of this.children.values()) yield* c.tree(); }

  // Gets the engine for the document about to come.
  #start(lazy = false) {
    const { browser } = this.page;
    const popup = this.main && this.page.popup;
    const owner = popup && this.page.openerFrame;
    const localPopup = !!popup && owner?.engine === popup.engine && this.origin === popup.origin && !this.opaque &&
      (popup.origin !== 'null' || /^about:blank(?:#|$)/.test(this.url));
    const shared = localPopup || (!!this.place && this.#sharesOrigin());
    const localRoot = !!this.#outerPlace && !shared && this.origin !== 'null' &&
      this.origin === this.parent.parent.origin && !!this.parent.parent.engine;
    if (this.engine && !this.engine.hasPopups && this.#localRoot === localRoot &&
        (this.engine instanceof Seat) === (shared || localRoot)) return;
    if (this.#localRoot) this.#outerWindow('remote');
    this.#localRoot = localRoot;
    if (popup && !localPopup) {
      if (owner?.engine === popup.engine) owner.windowEvent(this, {type:'remote', url:this.url});
      this.page.popup = null;
    }
    this.engine?.kill();
    if (!shared && this.place) this.parent.engine?.fetched(-1, { frameRemote: this.key });
    const engine = this.engine = localPopup ? popup.engine.seat(popup.place,true) :
      localRoot ? this.parent.parent.engine.seat(this.#outerPlace) :
      shared ? this.parent.engine.seat(this.place) : new Engine(browser.program, browser.assets, { lazy: lazy && this.main });
    engine.onevent = m => { if (engine === this.engine) this.#event(m); };
    engine.onexit = () => {
      this.page.context.indexedDB.release(engine);
      this.page.context.cacheStorage.release(engine);
      if (this.#closed || engine !== this.engine) return;
      this.engine = null;
      this.page.crashed(this);
    };
  }
  call(method, params) {
    if (!this.engine) return Promise.reject(new Error(this.#closed || !this.base ? 'Cannot find context with specified id' : 'Target crashed'));
    return this.engine.call(method, params);
  }
  // Calls a function the prelude offers the host.
  // Waits for the images its styles ask for, if not for long.
  async imagesLoaded(print) {
    for (let i = 0; i < 200 && (await this.hook('images', i === 0 ? print : undefined).catch(() => 0)) > 0; i++) await new Promise(f => setTimeout(f, 5));
  }
  async hook(name, argument) { return JSON.parse((await this.call('Host.call', { name, argument })).json ?? 'null'); }
  console(type, text) {
    this.page.emit('Runtime', 'Runtime.consoleAPICalled', { type, args: [{ type: 'string', value: text }], executionContextId: this.base, timestamp: Date.now() });
  }
  // Ends the frame and everything in it.
  close(reason) {
    if (this.#closed) return;
    this.#closed = true;
    if (this.#reserveOuter) this.#outerWindow('remove');
    // Both sides outlive individual documents. Only dropping the frame
    // severs the link to an auxiliary browsing context.
    if (this.main) this.page.openerFrame?.windowEvent(this, { type: 'closed' });
    for (const popup of this.#windows.values()) {
      popup.main.windowEvent(this, { type: 'closed' });
      popup.openerReachable = false;
    }
    this.#windows.clear();
    this.#leave(reason);
    this.engine?.kill();
    this.page.abandon(this);
  }
  // The document goes away.
  #finishDeferred(id, activate) {
    const request = this.#deferred.get(id);
    if (!request) return;
    this.#deferred.delete(id);
    if (activate) this.page.network.loadForPage(this,
      { ...request, kind:'fetch', keepalive:true, stream:true },
      { control() {}, part() {} }).catch(() => {});
  }
  #leave(reason, except) {
    for (const id of this.#deferred.keys()) this.#finishDeferred(id, true);
    clearTimeout(this.#idleTimer);
    this.page.context.services?.leave(this);
    this.page.context.shared?.leave(this);
    if (this.engine) {
      this.page.context.ports.release(this.engine);
      this.page.context.indexedDB.release(this.engine);
      this.page.context.cacheStorage.release(this.engine);
      this.page.context.releaseURLs(this.engine);
    }
    this.page.network.cancel(this, except);
    this.#streams.clear();
    this.#imageResponse = null;
    this.lastFramePng = null;
    this.#sockets.drop();
    this.#sightOn = false;
    this.#sightChildren.clear();
    this.parent?.setChildSight(this.key, false);
    for (const w of this.workers.values()) w.close();
    this.workers.clear();
    for (const c of [...this.children.values()]) this.#remove(c, reason);
  }
  async unloadTree(nested = false) {
    if (this.#closed) return;
    const tasks = [];
    for (const c of [...this.children.values()]) tasks.push(c.unloadTree(true));
    if (this.engine && !this.engine.isLazy && (!nested || this.#localRoot || !(this.engine instanceof Seat))) {
      tasks.push(Promise.race([
        this.hook('leave', false).catch(() => {}),
        new Promise(r => setTimeout(r, 200)),
      ]));
    }
    if (tasks.length) await Promise.all(tasks);
  }
  #detachSubtree(child) {
    for (const d of [...child.children.values()]) this.#detachSubtree(d);
    this.page.abandon(child);
    this.page.dropContexts(child);
    this.page.emit('Page', 'Page.frameDetached', { frameId: child.id, reason: 'remove' });
  }
  #remove(child, reason) {
    this.children.delete(child.key);
    this.setChildSight(child.key, false);
    child.close(reason);
    if (reason === 'page closed') return;
    this.page.dropContexts(child);
    this.page.emit('Page', 'Page.frameDetached', { frameId: child.id, reason: 'remove' });
  }

  // ------------------------------------------------------------ events
  #event(m) {
    if (m.event) {
      if (m.event === 'Page.fileChooserOpened') this.page.choosing(this, m.params);
      else {
        if (m.event === 'Runtime.consoleAPICalled' && m.params?.stackTrace) this.page.fixStackTrace(this, m.params.stackTrace);
        if (m.event === 'Runtime.exceptionThrown' && m.params?.exceptionDetails?.stackTrace) this.page.fixStackTrace(this, m.params.exceptionDetails.stackTrace);
        this.page.emit(m.event.split('.')[0], m.event, m.params);
      }
    }
    else if (m.lifecycle) {
      // The initial blank frame can finish synchronously before its host
      // context is assigned. Later documents must match their own context.
      if (m.ctx === undefined || m.ctx === this.base || this.#initialBlank) this.#reached(m.lifecycle);
    }
    else if (m.post) this.#post(m.post, m.data);
    else if (m.sameDocument !== undefined) this.#sameDocument(m.sameDocument, m.how, m.delta, m.position);
    else if (m.dialog === 'debugger') this.page.paused(this, m);
    else if (m.dialog === 'sync') this.#answer(JSON.parse(m.message));
    else if (m.dialog) this.page.openDialog(this, m);
  }
  #navigationStart = 0;
  // The opener can use the initial empty document immediately. Exposing
  // its URL or load to an attaching CDP client would signal that the
  // requested document is ready, even before response headers arrive.
  opening = false;
  get targetURL() { return this.opening || this.#uncommitted ? '' : this.url; }
  #initialBlank = false;
  #uncommitted = false;
  #reached(name) {
    if (this.opening) return;
    if (this.navigationPhases) {
      const elapsed = performance.now() - this.#navigationStart;
      if (name === 'DOMContentLoaded') this.navigationPhases.domContentLoadedMs = elapsed;
      if (name === 'load') this.navigationPhases.loadMs = elapsed;
    }
    if (name === 'DOMContentLoaded' && this.main) this.page.emit('Page', 'Page.domContentEventFired', { timestamp: now() });
    if (name === 'load' && this.main) this.page.emit('Page', 'Page.loadEventFired', { timestamp: now() });
    this.#mark(name);
    if (name === 'DOMContentLoaded' && !this.engine?.isLazy) this.refreshTitle();
    if (name === 'load') {
      this.#imageResponse = null;
      this.#stopped();
      // The first main document is the target's implicit about:blank. Its
      // delayed load can race a client attaching to the newly opened tab.
      if (!this.#initialBlank && (!this.main || this.#doc > 1)) this.page.accessibilityLoaded(this);
      // The parent dispatches the initial empty document's load synchronously.
      // A replacement may commit before this document ever fires load.
      if (!this.#initialBlank && (this.object || this.#localRoot || !(this.engine instanceof Seat)))
        this.parent?.engine?.fetched(-1, { frameLoaded:this.key });
      this.#initialBlank = false;
      this.networkChanged();
    }
  }
  #stopped() { this.page.emit('Page', 'Page.frameStoppedLoading', { frameId: this.id }); }
  #mark(name) {
    this.#lifecycle.push(name);
    const params = { frameId: this.id, loaderId: this.loaderId, name, timestamp: now() };
    for (const [id, domains] of this.page.sessions) if (domains.has('lifecycle')) this.page.browser.send({ method: 'Page.lifecycleEvent', params, sessionId: id });
  }
  replayLifecycle(sessionId) {
    if (this.opening) return;
    for (const name of this.#lifecycle) this.page.browser.send({ method: 'Page.lifecycleEvent', params: { frameId: this.id, loaderId: this.loaderId, name, timestamp: now() }, sessionId });
  }
  // networkIdle follows half a second without requests after load.
  networkChanged() {
    clearTimeout(this.#idleTimer);
    if (this.#closed || this.opening || this.page.network.busy(this) || !this.#lifecycle.includes('load') || this.#lifecycle.includes('networkIdle')) return;
    this.#idleTimer = setTimeout(() => { this.#mark('networkAlmostIdle'); this.#mark('networkIdle'); }, 500);
  }
  async refreshTitle() {
    if (!this.main) return;
    try {
      const { result } = await this.call('Runtime.evaluate', { expression: 'document.title', returnByValue: true });
      if (result.value === this.title) return;
      this.title = result.value;
      if (this.at >= 0) this.history[this.at].title = this.title;
      this.page.infoChanged();
    } catch {}
  }
  #post(type, data) {
    const { page } = this;
    switch (type) {
      case 'axNodes': page.accessibilityChanged(this,data); break;
      case 'ariaNotify': page.ariaNotified(this,data); break;
      case 'styleUpdate': page.styleUpdate(this,data); break;
      case 'domMuts': page.domMuts(this,data); break;
      case 'sheet': page.sheetEvent(this,data); break;
      case 'script': page.parsed(this, data); break;
      case 'dynScript': page.dynScript(this, data); break;
      case 'scriptFailed': page.scriptFailed(this, data); break;
      case 'runtimeScript': page.runtimeScript(this, data); break;
      case 'violation': page.violation(data); break;
      case 'tools': page.toolsChanged(this,data); break;
      case 'toolResult': page.toolResult(this,data); break;
      case 'pageTools': page.pageToolsChanged(this, data); break;
      case 'pageGetTools': page.pageGetTools(this, data); break;
      case 'pageExecTool': page.pageExecTool(this, data); break;
      case 'pageToolDone': page.pageToolDone(this, data); break;
      case 'pageCancelTool': page.pageCancelTool(this, data); break;
      case 'deferFetch': this.#deferred.set(data.id, data); break;
      case 'finishDeferred': this.#finishDeferred(data.id, data.activate); break;
      case 'fetch': this.#fetch(data); break;
      case 'ask': this.#ask(data); break;
      case 'cancel': this.#streams.get(data.id)?.abort(); break;
      case 'cancelDocument':
        if (data.loaderId === this.loaderId) page.network.cancelDocument(this, data.loaderId);
        break;
      case 'stop': this.stop(data.loading, data.local); break;
      case 'navigate': this.#scripted(data.url, data); break;
      case 'reload':
        page.emit('Page', 'Page.frameRequestedNavigation', { frameId: this.id, reason: 'reload', url: this.url, disposition: 'currentTab' });
        this.#soon(() => this.reload());
        break;
      case 'watchSwap': this.watchSwap = true; break;
      case 'swapped': this.#swapped?.(data.text); break;
      case 'referrerPolicy': this.referrerPolicy = data.policy; break;
      case 'replaceInitial': if (this.history[this.at]) this.history[this.at].initial = false; break;
      case 'history': {
        const {tabHistory} = page;
        const entry = data.request && this.history[this.at + data.delta];
        this.#soon(() => {
          tabHistory.go(() => data.request ? tabHistory.target(this,entry) : tabHistory.at + data.delta,
            this,data.request);
        });
        break;
      }
      case 'entryState': {
        const e = this.history[this.at + (data.delta || 0)];
        if (!e || e.origin !== this.origin) break;
        if (data.key && !e.key) e.key = data.key;
        if (data.id && !e.navId) e.navId = data.id;
        if (e.doc === this.#doc) {
          if (data.navState !== undefined) e.navState = data.navState;
          if (data.state !== undefined) e.state = data.state;
          if (data.scroll !== undefined) e.scroll = data.scroll;
        }
        break;
      }
      case 'open': { if (!this.allows('popups')) break; const popup = page.browser.openPopup(this, data, this.allows('popups-to-escape-sandbox') ? null : this.sandbox); if (data.id) this.#windows.set(data.id, popup); break; }
      case 'window': this.#toWindow(data); break;
      case 'drawFrames': page.drawFrames(this).finally(() => this.hook('framesDrawn').catch(() => {})); break;
      case 'resizeWindow': if (this.main) page.resizeWindow(data.width, data.height); break;
      case 'close': if (page.opener && this.main) this.unloadTree().finally(() => page.browser.closePage(page)); break;
      case 'cookie': if (this.opaque) break; page.context.cookies.setHeader(this.site, data.cookie, true); page.cookiesChanged(this); break;
      case 'storage': if (this.opaque) break; page.browser.changeStorage(page.context, data.kind === 'sessionStorage' ? page : null, this.origin, data, this); break;
      case 'download': this.#download({ url: data.url, name: data.name }); break;
      case 'frame': this.#frame(data); break;
      case 'frameGone': {
        const c = this.children.get(data.key);
        if (c) {
          this.children.delete(data.key);
          this.setChildSight(c.key, false);
          if (c.engine && !(c.engine instanceof Seat)) {
            this.#detachSubtree(c);
            c.unloadTree().finally(() => c.close('page closed'));
          } else this.#remove(c, 'remove');
        }
        break;
      }
      case 'frameSandbox': { const c = this.children.get(data.key); if (c) { c.ownSandbox = data.sandbox; c.flags = bothAllow(this.sandbox, data.sandbox); } break; }
      case 'frameAllow': { const c = this.children.get(data.key); if (c) c.allowAttr = data.allow; break; }
      case 'frameIntrinsic':
        if (this.parent && !this.object) {
          // How big it was before, for a document that mayn't know the rest.
          if (data.size && !this.sized) this.plainSize = this.size;
          this.sized = !!data.size;
          if (!data.direct) this.parent.engine?.fetched(-1, {frameIntrinsic:this.key, size:data.size});
        }
        else if (this.object && this.mime === 'image/svg+xml') this.parent.engine?.fetched(-1, {frameIntrinsic:this.key, size:data.size});
        break;
      case 'frameSize': this.children.get(data.key)?.resize(data); break;
      case 'frameSight': this.children.get(data.key)?.updateSight(data); break;
      case 'watchSight': {
        this.#sightOn = !!data.on;
        this.parent?.setChildSight(this.key, this.#sightOn || this.#sightChildren.size > 0);
        break;
      }
      case 'focus': page.focusFrame(this); break;
      case 'scrollOn': this.parent?.hook('frameScroll', { key: this.key, ...data }).catch(() => {}); break;
      case 'blobURL': page.context.blobURL(this.engine,this.origin,data); break;
      case 'port': page.context.ports.post(data, this.engine); break;
      case 'broadcast': page.browser.broadcast(this, this.engine, data); break;
      case 'socket': case 'socketSend': case 'socketClose': {
        const { engine, base } = this;
        this.#sockets.post(this, type, data, (id, r) => {
          if (!this.#closed && base === this.base && engine === this.engine) engine.fetched(id, r);
        });
        break;
      }
      case 'serviceMessage': page.context.services?.message(this,data); break;
      case 'sharedWorker':
        (page.context.shared ??= new SharedWorkers()).connect(this,data);
        break;
      case 'worker': this.workers.set(data.id, new Worker(this, data)); break;
      case 'workerMessage': this.workers.get(data.id)?.message(data.data); break;
      case 'workerGone': this.workers.get(data.id)?.close(); this.workers.delete(data.id); break;
    }
  }
  // Runs after the answer to the call that asked for it has been sent.
  #soon(f, source = this.engine) {
    const { engine, base } = this;
    source.owner.afterTurn(() => { if (!this.#closed && base === this.base && engine === this.engine) f(); });
  }
  async #answer(o) {
    const { engine } = this;
    if (o.what === 'parentFrameIndex') {
      const parent = this.parent;
      let value = parent?.children.size || 0;
      if (o.index !== undefined) {
        const child = parent && Array.from(parent.children.values())[o.index];
        value = child === this ? 'self' : child ? this.#nameOf(child) : null;
      }
      engine?.answerDialog(true, JSON.stringify(value));
      return;
    }
    const r = await answer(this.page.network, this, o);
    if (engine === this.engine) engine?.answerDialog(true, JSON.stringify(r));
  }
  async #ask(data) {
    const { engine, base } = this;
    let r;
    if (data.what === 'cacheStorage') {
      const {context} = this.page;
      r = context.cacheStorage.ask(engine, this.origin, context.storageSite(this.page), data);
    } else if (data.what === 'indexedDB') {
      r = await this.page.context.indexedDB.ask(engine, this.origin, data);
    } else if (data.what === 'service') {
      const services = this.page.context.services ??= new ServiceWorkers(this.page.context);
      try { r = await services.request(this,data); }
      catch (err) { r = {error:err.message}; }
    } else r = await answer(this.page.network, this, data);
    if (!this.#closed && base === this.base && engine === this.engine) engine?.fetched(data.id, { answer: r });
  }
  async #fetch(data) {
    const { engine } = this, navigation = this.#navigation;
    let controller;
    const tell = r => { if (engine === this.engine && navigation === this.#navigation) engine?.fetched(data.id, r); };
    // An image document contains one generated img. Its navigation
    // already fetched the pixels, even if the response isn't cacheable.
    const response = data.kind === 'image' && data.url === this.url && this.#imageResponse;
    if (response) this.#imageResponse = null;
    tell(await this.page.network.loadForPage(this, data, {
      response, allowCachedBody: true,
      control: c => { controller = c; this.#streams.set(data.id, c); },
      part: tell,
    }));
    if (this.#streams.get(data.id) === controller) this.#streams.delete(data.id);
  }

  // ----------------------------------------------------------- windows
  #windowAt(to) {
    const [kind, n, sub] = to.split(':');
    switch (kind) {
      case 'parent': return this.parent;
      case 'top': return this.page.main;
      case 'frame': return this.children.get(Number(n));
      case 'sibling': {
        const child = this.page.frameByNumber(Number(n));
        return this.parent && child?.parent === this.parent ? child : null;
      }
      case 'nested': {
        const child = this.page.frameByNumber(Number(n));
        return child?.parent?.parent === this ? child : null;
      }
      case 'popup': return this.#windows.get(Number(n))?.main;
      case 'popup-frame': return this.#windows.get(Number(n))?.frameByNumber(Number(sub));
      case 'opener': return this.page.openerFrame;
      case 'top-opener': return this.page.openerFrame;
    }
  }
  #nameOf(other) {
    if (other === this.parent) return 'parent';
    if (other.parent === this) return `frame:${other.key}`;
    if (other === this.page.main) return 'top';
    if (this.parent && other.parent === this.parent) return `sibling:${other.number}`;
    if (other.parent?.parent === this) return `nested:${other.number}`;
    if (other.page.id === this.page.opener && other.number === this.page.openerNumber) return this.main ? 'opener' : 'top-opener';
    for (const [n, p] of this.#windows) if (p === other.page) return other.main ? `popup:${n}` : `popup-frame:${n}:${other.number}`;
    return null;
  }
  // Opaque documents each have their own cluster. For site-keyed pages
  // use the same scheme and site approximation as BroadcastChannel.
  get #agentCluster() {
    const origin = this.origin;
    if (origin === 'null') return this;
    if (this.crossOriginIsolated || this.page.originClusters?.get(origin)) return origin;
    return new URL(origin).protocol + site(origin);
  }
  // Ports and broadcasts can outlive a sender. Include its browsing
  // context group and document cluster when cloning media resources.
  get mediaCluster() {
    const cluster = this.#agentCluster;
    const key = cluster === this ? `opaque:${this.id}:${this.#doc}` : cluster;
    return JSON.stringify([this.page.clusterGroup ?? this.page.id, key]);
  }
  // Another window did something this document can notice.
  windowEvent(other, event) {
    const from = this.#nameOf(other);
    if (event.type === 'closed' && from?.startsWith('popup:')) this.#windows.delete(Number(from.slice(6)));
    if (!this.#closed && (from || event.type === 'message')) this.engine?.fetched(-1, { window: { ...event, from } });
  }
  // A named or remote target owns fragment navigation. The requesting
  // realm has no access to the target's DOM, including the event source.
  #fragment(url, replace) {
    // A deferred iframe's placeholder has never delivered a real load.
    // Even an about:blank fragment must replace it and notify its parent.
    if (!this.base || !this.engine || this.history[this.at]?.initial ||
        !url.includes('#') || url.split('#')[0] !== this.url.split('#')[0]) return false;
    this.engine.fetched(-1, {window:{type:'fragment', url, replace}});
    return true;
  }
  #toWindow({ to, type, ...data }) {
    const other = this.#windowAt(to);
    if (!other || other.closed) return;
    if (type === 'navigate' && !this.#mayNavigate(other, !!data.userActivation)) return;
    if (type === 'navigate') this.#soon(() => {
      if (!other.#fragment(data.url, data.replace))
        other.navigate(data.url, { source:this.site, replace:data.replace || !other.base }).catch(() => {});
    });
    else if (type === 'reload') this.#soon(() => other.reload());
    else if (type === 'close') { if (other.page.opener && other.main) this.#soon(() => other.unloadTree().finally(() => this.page.browser.closePage(other.page))); }
    else if (type === 'message') other.windowEvent(this, {
      type, ...data, differentCluster: this.#agentCluster !== other.#agentCluster,
    });
  }
  // May this document navigate the other's window?
  #mayNavigate(other, userActivation = false) {
    if (!this.sandbox) return true;
    for (let f = other; f; f = f.parent) if (f === this) return true;
    if (other.page !== this.page) return other.page.openerFrame === this && this.allows('popups');
    if (other.main && (this.allows('top-navigation') || (userActivation && this.allows('top-navigation-by-user-activation')))) return true;
    return false;
  }
  #frame({ key, url, html, place, first, uncommitted, fromInitial, replace, object, name, width, height, zoom, hidden, sandbox, allow, allowfullscreen, mime, method, body, contentType }) {
    let child = this.children.get(key);
    if (!child) {
      child = new Frame(this.page, { parent: this, key, name, place });
      this.children.set(key, child);
      if (this.parent && (!(this.engine instanceof Seat) || this.#localRoot)) {
        child.#reserveOuter = child.#outerWindow('reserve');
      }
      this.page.emit('Page', 'Page.frameAttached', { frameId: child.id, parentFrameId: this.id });
    }
    if (object) child.object = true;
    if (width !== undefined) child.size = { width, height, zoom, hidden };
    if (sandbox !== undefined) { child.ownSandbox = sandbox; child.flags = bothAllow(this.sandbox, sandbox); }
    if (allow !== undefined) child.allowAttr = allow;
    if (allowfullscreen !== undefined) child.allowFullscreenAttr = !!allowfullscreen;
    child.srcAttr = url;
    if (html !== null && html !== undefined) child.load({ url, html, mime, replace });
    else if (url === 'about:blank') child.load({ url, html: '', uncommitted, keep: first && !object && !!place, replace });
    else if (!first && !object && !fromInitial && method !== 'POST' && child.#fragment(url,replace))
      this.engine?.fetched(-1, {frameLoaded:key, stopped:true});
    else {
      const go = () => child.navigate(url, { source: this.site, replace: first || fromInitial || replace, object, method, body, contentType }).catch(() => {});
      if (first || fromInitial) go(); else child.#soon(go, this.engine); // in turn with what the frame asked for itself
    }
  }
  load({ url, html, mime = 'text/html', keep, replace, uncommitted }) {
    this.#swapped?.('');
    this.#navigation++;
    this.page.emit('Page', 'Page.frameStartedLoading', { frameId: this.id });
    if (this.repeatsAncestor(url)) return this.#skipEmbedding(newId());
    this.commit({ url, html, mime, loaderId: newId(), replace: replace || !this.base, referrer: url === 'about:blank' && !keep && /^https?:/.test(this.parent?.site ?? '') ? new URL(this.parent.site).origin + '/' : this.parent?.site, keep, uncommitted });
  }
  resize({ width, height, zoom, hidden }) {
    this.size = { width, height, zoom, hidden };
    this.lastFramePng = null;
    if (this.engine && this.base) this.call('Emulation.setDeviceMetricsOverride', this.#metrics()).catch(() => {});
  }
  setChildSight(key, on) {
    const had = this.#sightChildren.has(key);
    if (on) this.#sightChildren.add(key); else this.#sightChildren.delete(key);
    if (had !== on && this.engine && this.base) this.hook('watchFrameSight', { key, on }).catch(() => {});
    this.parent?.setChildSight(this.key, this.#sightOn || this.#sightChildren.size > 0);
  }
  updateSight(data) {
    const sameOrigin = !this.main && !this.opaque && !this.parent?.opaque && this.origin !== 'null' && this.origin === this.parent?.origin;
    const topSameOrigin = !this.main && !this.opaque && !this.page.main?.opaque && this.origin !== 'null' && this.origin === this.page.main?.origin;
    const payload = { ...data, sameOrigin, topSameOrigin };
    this.sight = payload;
    if (this.engine && this.base) this.hook('frameSight', payload).catch(() => {});
  }
  #metrics() {
    const m = this.page.metrics;
    if (this.main) return m;
    const { width = 300, height = 150, zoom = 1, hidden = false } = this.size ?? {};
    return { ...m, width, height, frameZoom: zoom, frameHidden: hidden, deviceScaleFactor: (m.deviceScaleFactor ?? 1) * zoom };
  }
  // Map CDP quads and captured pointer positions through the same chain
  // of transforms used for hit testing, in opposite directions.
  async mapPoints(points, inverse = false) {
    if (this.main) return points;
    const input = inverse ? await this.parent.mapPoints(points, true) : points;
    const mapped = await this.parent.hook('framePoints', {key:this.key, points:input, inverse});
    if (!mapped) throw Error('Frame has no layout box');
    return inverse ? mapped : this.parent.mapPoints(mapped);
  }
  async hit(x, y) {
    if (this.children.size) {
      const at = await this.hook('frameAt', { x, y });
      const child = at && this.children.get(at.key);
      if (child?.engine) return child.hit(at.x, at.y);
    }
    return { frame:this, x, y };
  }

  // -------------------------------------------------------- navigation
  #scripted(url, o) {
    // A redirect from the old document cannot displace an in-flight
    // browser navigation unless the user initiates a new navigation.
    if (!o.user && !o.method && this.#pendingNavigation?.browserInitiated &&
        this.#pendingNavigation.id === this.#navigation) return;
    this.page.emit('Page', 'Page.frameRequestedNavigation', { frameId: this.id, reason: o.reason || (o.method === 'POST' ? 'formSubmissionPost' : 'scriptInitiated'), url, disposition: 'currentTab' });
    const source = this.site, stops = this.#stops;
    this.#soon(() => {
      if (stops === this.#stops) this.navigate(url, { method: o.method, body: o.body, contentType: o.contentType, replace: o.replace, source }).catch(() => {});
    });
  }
  stopLoading() {
    if (!this.engine || !this.base) return this.stop(true);
    return this.hook('stopLoading');
  }
  stop(loading = false, local = false) {
    const pending = this.#pendingNavigation?.id === this.#navigation;
    this.#stops++;
    this.#swapped?.('');
    this.#navigation++;
    this.page.network.cancel(this);
    for (const child of this.children.values()) {
      child.stopLoading()?.catch(() => {});
    }
    // The old network replies are invalid now. This document survives
    // the cancellation, so finish the requests its scripts are awaiting.
    for (const id of this.#streams.keys()) this.engine?.fetched(id, { error: 'net::ERR_ABORTED', stopped: true });
    this.#streams.clear();
    if (loading || pending) {
      this.#stopped();
      if (!local) this.parent?.engine?.fetched(-1, { frameLoaded: this.key, stopped: true });
    }
  }
  // A page can embed a copy of itself. A second matching ancestor
  // would repeat the same document tree, even with a different fragment.
  repeatsAncestor(url) {
    if (!this.parent || url.startsWith('about:')) return false;
    const target = url.split('#', 1)[0];
    let matches = 0;
    for (let f = this.parent; f; f = f.parent)
      if (f.url.split('#', 1)[0] === target && ++matches === 2) return true;
    return false;
  }
  // No replacement document and no load or error event. A new frame
  // still needs its initial about:blank and must release its parent's load.
  #skipEmbedding(loaderId) {
    if (!this.base) this.commit({url:'about:blank', html:'', mime:'text/html', loaderId, keep:true});
    else this.#stopped();
    this.parent.engine?.fetched(-1, {frameLoaded:this.key, stopped:true});
    return {loaderId, errorText:'net::ERR_ABORTED'};
  }
  // Loads a URL into the frame. Resolves once it commits (or turns out not
  // to) with {loaderId} and perhaps {errorText}; `committed` runs just before.
  async navigate(url, { browserInitiated = false, object = false, method = 'GET', body = null, contentType, replace = false, source = null, referer, history = null, cache = 'default', committed = () => {} } = {}) {
    if (!URL.canParse(url)) throw Object.assign(new Error('Cannot navigate to invalid URL'), { code: -32000 });
    const { page } = this;
    const n = ++this.#navigation;
    const loaderId = newId();
    if (this.#reserveOuter && !this.#outerPlace) {
      this.#outerPlace = await this.#reserveOuter;
      if (n !== this.#navigation || this.#closed) return {loaderId,errorText:'net::ERR_ABORTED'};
    }
    if (this.main && page.startup) {
      await page.startup;
      if (n !== this.#navigation || this.#closed) return {loaderId,errorText:'net::ERR_ABORTED'};
    }
    const start = performance.now();
    this.#swapped?.('');
    page.network.cancel(this);
    page.emit('Page', 'Page.frameStartedNavigating', { frameId: this.id, url, loaderId, navigationType: history ? 'historyDifferentDocument' : 'differentDocument' });
    page.emit('Page', 'Page.frameStartedLoading', { frameId: this.id });
    const stop = errorText => {
      if (object) {
        this.#stopped();
        this.parent.engine?.fetched(-1, {frameLoaded:this.key, failed:true});
      } else if ((!this.main || this.opening) && errorText !== 'net::ERR_ABORTED') this.commit({ url: 'chrome-error://chromewebdata/', html: '', mime: 'text/html', loaderId, replace: true });
      else { this.#stopped(); if (this.parent) this.parent.engine?.fetched(-1, { frameLoaded: this.key }); }
      return { loaderId, errorText };
    };
    let crossed = false, imageResponse, html = '', rawHtml = null, mime = 'text/html', charset = this.parent?.charset ?? 'UTF-8', final = url, csp = [], policy = '', refresh, lastModified, lang = '', permPolicy = [], crossOriginIsolated = false, originAgentCluster;
    const u = new URL(url);
    if (this.repeatsAncestor(u.href)) return this.#skipEmbedding(loaderId);
    const swap = async () => {
      const taken = await this.#swap({url:final, crossed, csp, replace, history, smooth:!browserInitiated || history !== null});
      if (n === this.#navigation && !this.#closed) { this.#handover = {navigation:n, taken}; return true; }
      // The document stays, or yet another takes its place.
      if (!this.#closed && this.engine) {
        this.watchSwap = true;
        this.hook('pageSwap', {dropped:true}).catch(() => {});
      }
      return false;
    };
    const begin = streaming => {
      const ready = performance.now();
      this.#pendingNavigation = null;
      committed(loaderId);
      this.commit({ url: final, html, _rawHtml: rawHtml, mime, charset, loaderId, replace, history, referrer: referer ?? source, csp, policy, refresh, lastModified, lang, permPolicy, streaming, crossed, crossOriginIsolated, originAgentCluster });
      this.#navigationStart = start;
      this.navigationPhases = {responseMs:ready - start, commitMs:performance.now() - ready};
    };
    if (u.protocol === 'about:') html = '';
    else {
      this.navigationSource = source;
      const headers = contentType ? [['content-type', contentType]] : [];
      const encoding = (bytes, r, partial) => {
        const inherit = u.protocol === 'data:' || this.parent?.origin === new URL(r.url).origin;
        return documentEncoding(bytes, r.type, r.mime || 'text/html', inherit ? this.parent?.charset : null, partial);
      };
      const prepare = (r, report = false) => {
        const header = name => r.headers.filter(([k]) => k.toLowerCase() === name).map(([, v]) => v);
        const frames = header('x-frame-options').join().trim().toLowerCase();
        if (!this.main && (frames === 'deny' || (frames === 'sameorigin' && new URL(r.url).origin !== this.parent.origin))) {
          // Streaming may probe the headers before the final response.
          // Report once, on the embedding document's live context.
          if (report) this.parent.console('error', `Refused to display '${new URL(r.url).origin}' in a frame because it set 'X-Frame-Options' to '${frames}'.`);
          return false;
        }
        final = r.url;
        crossed = r.crossed;
        csp = header('content-security-policy');
        policy = header('referrer-policy').join().split(',').pop().trim();
        refresh = header('refresh')[0];
        lastModified = header('last-modified')[0];
        lang = header('content-language')[0] || '';
        permPolicy = header('permissions-policy');
        const coop = (header('cross-origin-opener-policy').pop() || '').split(';')[0].trim().toLowerCase();
        const coep = (header('cross-origin-embedder-policy').pop() || '').split(';')[0].trim().toLowerCase();
        const secure = /^(https|file):|^http:\/\/(localhost|127\.|\[::1\]|[^/:]*\.localhost[:/])/.test(final);
        crossOriginIsolated = secure && (this.main ? coop === 'same-origin' : !!this.parent?.crossOriginIsolated) && (coep === 'require-corp' || coep === 'credentialless');
        originAgentCluster = secure && (crossOriginIsolated || header('origin-agent-cluster').join().trim() !== '?0');
        mime = r.mime || 'text/html';
        return true;
      };
      // Keep the one-message path for responses that arrive together.
      // While waiting for the next chunk, let the parser run any ready
      // scripts. A replacement navigation owns a different loader.
      let timer, decoder, rawUtf8 = false, chunks = [], disabled = false, cr = '', swapping;
      const decode = (bytes, end) => {
        let text = cr + decoder.decode(bytes, {stream:!end});
        // html_feed normalizes each input. Keep CRLF together even if
        // it straddles the boundary between two network reads.
        cr = !end && text.endsWith('\r') ? '\r' : '';
        return cr ? text.slice(0, -1) : text;
      };
      const cleanRawBoundary = (bytes, end) => {
        if (typeof bytes.bytes !== 'string') return false;
        if (end) return true;
        const n = bytes.bytes.length;
        if (n === 0) return true;
        const last = bytes.bytes.charCodeAt(n - 1);
        return last < 128 && last !== 13;
      };
      const flush = (r, end) => {
        timer = null;
        if (n !== this.#navigation || this.#closed || disabled) return;
        const bytes = Buffer.concat(chunks);
        if (!decoder && !rawUtf8) {
          if (bytes.length < 3) return;
          const name = encoding(bytes, r, true);
          if (!name) return;
          if (!prepare(r)) {
            disabled = true;
            chunks = [];
            return;
          }
          // The parts that come meanwhile wait too.
          if (swapping || this.watchSwap && this.engine) {
            swapping ??= swap().then(() => { swapping = null; if (chunks.length) flush(r, false); });
            return;
          }
          if (name === 'UTF-8' && typeof Process !== 'undefined' && cleanRawBoundary(bytes, false)) {
            charset = name;
            rawUtf8 = true;
            rawHtml = bytes;
            begin(true);
            rawHtml = null;
          } else {
            if (!(decoder = streamDecoder(name))) {
              disabled = true;
              chunks = [];
              return;
            }
            charset = name;
            html = decode(bytes, false);
            begin(true);
            html = '';
          }
        } else if (rawUtf8) {
          if (cleanRawBoundary(bytes, end)) {
            if (bytes.length || end) this.engine?.fetched(-1, {documentStream:loaderId, _rawBytes:bytes, end});
          } else {
            rawUtf8 = false;
            decoder = streamDecoder('UTF-8');
            if (decoder) decoder.started = true;
            const text = decode(bytes, end);
            if (text || end) this.engine?.fetched(-1, {documentStream:loaderId, text, end});
          }
        } else {
          const text = decode(bytes, end);
          if (text || end) this.engine?.fetched(-1, {documentStream:loaderId, text, end});
        }
        chunks = [];
      };
      const progress = (r, chunk) => {
        if (disabled) return;
        chunks.push(chunk);
        if (!timer) timer = setTimeout(() => flush(r, false), 8);
      };
      this.#pendingNavigation = {id:n, browserInitiated};
      const r = await page.network.load(this, { kind:'document', url, method, headers, body: body && Buffer.from(body, 'latin1'),
        navigation: history === null ? '' : history === this.at ? 'reload' : 'history',
        referer, loaderId, requestId:loaderId, cache, progress:object ? undefined : progress });
      if (swapping) await swapping;
      clearTimeout(timer);
      if (n !== this.#navigation || this.#closed) return { loaderId, errorText: 'net::ERR_ABORTED' };
      if (!(decoder || rawUtf8)) this.#pendingNavigation = null;
      if (decoder || rawUtf8) {
        flush(r, true);
        return { loaderId };
      }
      if (r.repeated) return this.#skipEmbedding(loaderId);
      if (r.error) return stop(r.error);
      if (object && r.status >= 400) return stop('net::ERR_FAILED');
      if (object && !displayable(r)) return this.#skipEmbedding(loaderId);
      if (r.status === 204 || r.status === 205) return stop('net::ERR_ABORTED');
      if (!displayable(r)) {
        this.#download({ url: r.url, name: /filename="?([^";]+)/i.exec(r.disposition)?.[1], bytes: r.bytes });
        return stop('net::ERR_ABORTED');
      }
      if (!prepare(r, true)) return stop('net::ERR_BLOCKED_BY_RESPONSE');
      if (!mime.startsWith('image/') || isXML(mime)) {
        charset = encoding(r.bytes, r, false);
        if (charset === 'UTF-8' && /html/.test(mime) && !isXML(mime) && typeof r.bytes.bytes === 'string' && typeof Process !== 'undefined') {
          rawHtml = r.bytes;
        } else {
          html = decodeAs(r.bytes, charset);
        }
      } else imageResponse = r;
    }
    if (mime.startsWith('image/') && !isXML(mime)) html = `<!doctype html><html><body style="margin:0"><img src="${escapeHTML(final)}"></body></html>`;
    else if (!/html/.test(mime) && !isXML(mime)) html = `<html><head></head><body><pre style="word-wrap: break-word; white-space: pre-wrap;">${escapeHTML(html)}</pre></body></html>`;
    if (this.watchSwap && this.engine && !await swap()) return { loaderId, errorText: 'net::ERR_ABORTED' };
    begin(false);
    this.#imageResponse = imageResponse;
    return { loaderId };
  }
  // Chromium retains the newest 50 entries after dropping forward history.
  // Keep the frame history in the host so replacing the engine does not
  // discard the entries. A new document can only see a contiguous run of
  // its own origin. Never send titles, CDP identifiers or foreign states.
  #commitEntry(url, replace, history) {
    const {at, origin} = this;
    const before = this.history[at];
    const type = history !== null ? (history === at ? 'reload' : 'traverse') :
      replace || (!this.main && !before) ? 'replace' : 'push';
    const target = history === null ? null : this.history[history];
    const id = this.page.nextEntry();
    let step;
    if (target) { this.at = history; step = target.step; }
    else if (!before && !this.main) { this.at = 0; step = 0; }
    else if (before && replace) step = before.step;
    else { this.page.tabHistory.push(this,id,false); step = id; }
    const sameOrigin = e => e && !e.initial && origin !== 'null' && e.origin === origin;
    const current = {id, step, url, title:'', doc:this.#doc, origin, initial:!before && url === 'about:blank'};
    if (sameOrigin(target)) {
      // A restored document owns the adjacent hash and pushState entries
      // made in its previous incarnation.
      const priorDoc = target.doc;
      for (const e of this.history) if (e.doc === priorDoc && sameOrigin(e)) e.doc = this.#doc;
      Object.assign(current, {id:target.id, key:target.key, navId:target.navId,
        state:target.state, navState:target.navState, scroll:target.scroll});
    } else if (type === 'replace' && sameOrigin(before)) current.key = before.key;
    this.history[this.at] = current;
    this.historyHead = -this.at;
    if (!before || origin === 'null') return undefined;
    let start = this.at, end = start + 1;
    while (start && sameOrigin(this.history[start - 1])) start--;
    while (sameOrigin(this.history[end])) end++;
    this.historyHead = -start;
    const describe = e => ({
      url:e.censored && e.doc !== this.#doc ? null : e.url, key:e.key, id:e.navId, other:e.doc !== this.#doc || undefined,
      state:e.doc === this.#doc ? e.state : undefined, navState:e.navState,
      scroll:e.doc === this.#doc ? e.scroll : undefined
    });
    const from = type === 'replace' && sameOrigin(before) ? describe(before) :
      type === 'reload' ? this.at - start : this.history.indexOf(before) - start;
    if (end === start + 1 && this.main && type === 'push' && url !== 'about:blank') return undefined;
    return {type, from, at:this.at - start, entries:this.history.slice(start,end).map(describe)};
  }
  #swapData(url, crossed, sandbox, replace, history) {
    const type = history !== null ? (history === this.at ? 'reload' : 'traverse') : replace ? 'replace' : 'push';
    const same = !crossed && this.origin !== 'null' && (!sandbox || sandbox.includes('allow-same-origin')) &&
      new URL(url).origin === this.origin;
    return same ? {url, type, delta:history - this.at} : null;
  }
  // The sandbox of a document with these policies in this frame.
  #sandboxWith(csp) {
    return csp.flatMap(p => p.split(/[;,]/)).map(d => /^\s*sandbox(?:\s+(.*))?$/is.exec(d)).filter(Boolean).reduce((s, m) => bothAllow(s, sandboxWords(m[1] ?? '')), this.flags);
  }
  #swapped = null;
  #handover = null;
  // Tells the document that another takes its place, and waits for it to take
  // the pictures of a view transition, if there is one between the two.
  async #swap({url, crossed, csp, replace, history, smooth}) {
    this.watchSwap = false;
    const engine = this.engine, data = this.#swapData(url, crossed, this.#sandboxWith(csp), replace, history);
    if (data) data.smooth = smooth;
    let timer;
    const late = new Promise(done => { timer = setTimeout(done, 4000); });
    const taken = new Promise(done => { this.#swapped = done; });
    const waits = await Promise.race([this.hook('pageSwap', data).catch(() => false), late]);
    const text = waits ? await Promise.race([taken, late]) : null;
    clearTimeout(timer);
    this.#swapped = null;
    // It has been told, but may be told of another navigation yet.
    return engine === this.engine && text || null;
  }
  // Replaces the document.
  commit({ url, html, _rawHtml = null, mime, charset = 'UTF-8', loaderId, replace = false, history = null, referrer = null, csp = [], policy = '', keep = false, uncommitted = false, refresh, lastModified, lang = '', permPolicy = [], streaming = false, crossed = false, crossOriginIsolated = false, originAgentCluster, lazy = false }) {
    const { page } = this;
    this.cspSandboxed = csp.some(p => p.split(/[;,]/).some(d => /^\s*sandbox(?:\s|$)/i.test(d)));
    const sandbox = this.#sandboxWith(csp);
    // Its pictures go to the next document of the same origin. A response may
    // still fail after they are taken, so they are only for that navigation.
    const transition = this.#handover?.navigation === this.#navigation ? this.#handover.taken : null;
    this.#handover = null;
    if (this.watchSwap && this.engine && !keep) {
      this.watchSwap = false;
      this.hook('pageSwap', this.#swapData(url, crossed, sandbox, replace, history)).catch(() => {});
    }
    this.opening = false;
    this.navigationPhases = this.memoryBaseline = null;
    page.dropDialog(this);
    page.clearTools(this);
    this.#leave('navigated', streaming ? loaderId : undefined);
    // Window proxies belong to the document, but a popup can still
    // post back to its opener after the opener navigates. Keep those
    // routes separate from the new document's positive window numbers.
    if (this.#windows.size) {
      let key = 0;
      this.#windows = new Map([...this.#windows.values()].map(child => [--key, child]));
    }
    if (!this.main && this.base) page.dropContexts(this);
    for (const e of this.history) {
      if (e.doc === this.#doc) e.censored = this.referrerPolicy === 'no-referrer';
    }
    // The element can retain its browsing context across navigations.
    // Drop the previous SVG's intrinsic size before sizing a new document.
    if (this.object && this.mime === 'image/svg+xml') {
      this.parent.engine?.fetched(-1, {frameIntrinsic:this.key, size:null});
    }
    const before = this.origin;
    Object.assign(this, { url, mime, charset, loaderId, referrerPolicy: policy, title: '', crossOriginIsolated });
    // a frame's first document is in whatever sandbox its element says
    this.sandbox = sandbox;
    // Another origin's document doesn't learn how big the last one was. Two
    // opaque origins are never the same, though both read 'null'.
    if (this.sized && (this.origin !== before || this.origin === 'null')) {
      this.sized = false;
      this.size = this.plainSize;
      this.parent.engine?.fetched(-1, {frameIntrinsic:this.key, size:null});
    }
    // Keep an origin's first choice for subsequent documents in this page.
    if (this.origin === 'null') originAgentCluster = true;
    else if (originAgentCluster !== undefined) {
      const clusters = page.originClusters ??= new Map();
      if (!clusters.has(this.origin)) clusters.set(this.origin, originAgentCluster);
      originAgentCluster = crossOriginIsolated || clusters.get(this.origin);
    }
    this.#start(lazy);
    this.toolsAllowed = this.#evalToolsAllowed(permPolicy);
    this.fullscreenAllowed = this.#evalFullscreenAllowed(permPolicy);
    this.#lifecycle = [];
    this.#initialBlank = keep;
    this.#uncommitted = uncommitted;
    this.#doc++;
    const session = this.#commitEntry(url, replace, history);
    this.base = page.nextContext(CONTEXT_STEP);
    this.#mark('init');
    if (this.main) {
      page.resetScene();
      page.network.committed(loaderId);
      page.emit('Runtime', 'Runtime.executionContextsCleared', {});
      page.emit('DOM', 'DOM.documentUpdated', {});
    }
    page.emit('Page', 'Page.frameNavigated', { frame: this.describe(), type: 'Navigation' });
    page.announceContexts(this);
    this.#mark('commit');
    if (this.sight) {
      const sameOrigin = !this.main && !this.opaque && !this.parent?.opaque && this.origin !== 'null' && this.origin === this.parent?.origin;
      const topSameOrigin = !this.main && !this.opaque && !this.page.main?.opaque && this.origin !== 'null' && this.origin === this.page.main?.origin;
      this.sight = { ...this.sight, sameOrigin, topSameOrigin };
    }
    this.engine.commit({
      url, html, ...(_rawHtml ? { _rawHtml } : {}), ctx: this.base, ...(keep ? { keep } : {}),
      opts: {
        ...(refresh ? { refresh } : {}),
        ...(transition ? { transition } : {}),
        ...(lastModified ? { lastModified } : {}),
        ...(lang ? { lang } : {}),
        toolsMeta: { frameId: this.id, docId: this.#doc, pageId: page.id, toolsAllowed: this.toolsAllowed },
        ...(streaming ? {documentStream:loaderId} : {}),
        ...(page.context.services ? {service:page.context.services.commit(this)} : {}),
        ...(page.debugMask !== undefined ? { debugMask: page.debugMask } : {}),
        ...(page.asyncDepth ? { asyncDepth: page.asyncDepth } : {}),
        ...(page.violationLimits ? { violationLimits: page.violationLimits } : {}),
        hidden: page.hidden, tabBlurred: page.tabBlurred, scriptsDisabled: page.scriptsDisabled, cacheDisabled: page.network.cacheDisabled, offline: page.network.offline, crossOriginIsolated: !!this.crossOriginIsolated, fullscreenAllowed: !!this.fullscreenAllowed,
        type: mime, charset, originAgentCluster, mediaCluster: this.mediaCluster,
        referrer: referrer && /^https?:/.test(referrer) ? referrer : '', userAgent: page.userAgent, touch: page.touch, csp, bypassCSP: page.bypassCSP, opener: this.main && page.openerFrame ? 'about:blank' : null,
        initialWindow:!this.main && this.#doc === 1 && !this.object && this.engine instanceof Seat &&
          this.origin !== 'null' && this.origin === this.parent.origin,
        tabHistory:true, histLen:page.tabHistory.steps.length, histIndex:page.tabHistory.at, session,
        sandbox: this.sandbox, cookies: this.opaque ? [] : page.context.cookies.forScript(this.site),
        hostIDB: !this.opaque && this.origin !== 'null',
        localStorage: this.opaque ? [] : [...(page.context.localStorage.get(this.origin) ?? [])],
        sessionStorage: this.opaque ? [] : [...(page.sessionStorage.get(this.origin) ?? [])],
        ...(this.main ? {} : { frame: { name:this.name, parent:this.parent.site, parentIsTop:this.parent === page.main, parentOrigin:this.parent.origin, sized:!!this.sized, topHasOpener:!!page.openerFrame, object:this.object, remoteParent:this.#localRoot ? this.parent.key : 0, localLoad:!keep && !this.object && !this.#localRoot && this.engine instanceof Seat, sight: this.sight || null }, base: /^about:/.test(url) ? this.parent.site : null }),
      },
      ...page.documentSetup(), metrics: this.#metrics(), layoutOff: page.layoutMode === 'off',
    });
    if (keep) this.hook('setToolMeta', { frameId: this.id, docId: this.#doc, pageId: page.id, toolsAllowed: this.toolsAllowed }).catch(() => {});
    page.watchTools(this);
    page.watchScripts(this);
    page.watchStyles(this);
    page.watchDom(this);
    if (this.main) page.infoChanged();
  }
  #sameDocument(url, how, delta, position) {
    this.url = url;
    if (how === 1) {
      const id = this.page.nextEntry();
      this.page.tabHistory.push(this,id,true);
      this.history[this.at] = { id, step:id, url, title: this.title, doc: this.#doc, origin:this.origin };
    } else if (how === 0) {
      const current = this.history[this.at];
      this.history[this.at] = {id:current.id, step:current.step, url, title:this.title, doc:this.#doc, origin:this.origin, key:current.key};
    }
    else {
      const at = this.at + delta;
      const target = this.history[at];
      if (target?.doc === this.#doc && target.url === url) {
        this.at = at;
        const tab = this.page.tabHistory;
        if (tab.steps[position]) tab.at = position;
      }
    }
    this.page.emit('Page', 'Page.navigatedWithinDocument', { frameId: this.id, url, navigationType: how === 2 ? 'other' : 'historyApi' });
    if (this.main) this.page.infoChanged();
  }
  reload(ignoreCache = false) { return this.navigate(this.url, { history: this.at, cache: ignoreCache ? 'reload' : 'no-cache' }).catch(() => {}); }
  async traverse(at, request, position) {
    const entry = this.history[at];
    if (!entry || this.closed) return false;
    const same = entry.doc === this.#doc, base = this.base;
    const ok = await this.hook('moveHistory', {delta:at-this.at,request,same,position});
    if (!ok || this.base !== base || this.history[at] !== entry) return false;
    if (same) return this.at === at;
    await this.navigate(entry.url, { history:at });
    return true;
  }
  describe() {
    const http = /^https?:/.test(this.site);
    return {
      id: this.id, ...(this.parent ? { parentId: this.parent.id, name: this.name } : {}), loaderId: this.loaderId, url: this.targetURL.split('#')[0], ...(this.targetURL.includes('#') ? { urlFragment: '#' + this.url.split('#').slice(1).join('#') } : {}),
      domainAndRegistry: '', securityOrigin: http ? new URL(this.site).origin : '://', mimeType: this.mime,
      secureContextType: 'Secure', crossOriginIsolatedContextType: this.crossOriginIsolated ? 'Isolated' : 'NotIsolated', gatedAPIFeatures: [],
    };
  }
  describeTree(extra = {}) {
    const children = [...this.children.values()].map(c => c.describeTree(extra));
    return { frame: this.describe(), ...extra, ...(children.length ? { childFrames: children } : {}) };
  }
  async #download({ url, name, bytes }) {
    if (!this.allows('downloads')) return;
    if (!bytes) {
      const r = await this.page.network.load(this, { kind: 'document', url });
      if (r.error) return;
      bytes = r.bytes;
      name ||= /filename="?([^";]+)/i.exec(r.disposition)?.[1];
    }
    await this.page.browser.download(this.page, url, name || safeDecode(basename(new URL(url).pathname)) || 'download', bytes);
  }
}
