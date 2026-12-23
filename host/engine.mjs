// One engine process: the sandboxed program that runs a page. It reads JSON
// lines and writes JSON lines, each input line answered by some output and
// then an {"idle": ms} line.
import { Process } from './process.mjs';

// A page that does not answer for this long is stuck.
const STUCK_MS = 60_000;
const IDLE_NEG1 = Object.freeze({ idle: -1 });
const COMMITTED_TRUE = Object.freeze({ committed: true });
const EXPR_HANDLES = new Map();

export class Engine {
  get owner() { return this; }
  #process = null;
  #program;
  #assets;
  #reserved = false;
  #lazyCommit = null;
  #renew;
  #used = false; // has the process had a document?
  #after = null; // what comes after the document that is there now, from its commit on
  #pending = new Map();
  #nextId = 0;
  #owed = 0; // lines sent whose idle line has not come back
  #onIdle = null;
  #timer = null;
  #watchdog = null;
  #tail = [];
  #exited = false;
  #dialogOpen = false;
  #commits = []; // {last, slot, keep}: the last call sent before each commit under way
  #released = false;
  #popups = new Set();
  #seats = new Map(); // place -> Seat
  #about = 0; // the place that the lines coming in are about
  onevent = () => {};
  onexit = () => {};

  constructor(program, assets, { lazy = false } = {}) {
    this.#program = program;
    this.#assets = assets;
    this.#renew = (fromReserved = false) => {
      this.#process?.kill();
      const child = new Process(this.#program, this.#assets, fromReserved);
      if (fromReserved) this.#reserved = false;
      this.#process = child;
      this.#used = false;
      this.#tail = [];
      this.#owed = this.#about = 0;
      child.on('data', chunk => { if (child === this.#process) this.#receive(chunk); });
      child.on('exit', () => { if (child === this.#process) this.#crashed(); });
    };
    if (lazy) {
      if (!Process.reserve()) throw Error('Cannot start page engine');
      this.#reserved = true;
    } else {
      this.#renew(false);
    }
  }
  get isLazy() { return this.#reserved && !this.#process; }
  updateLazy(fn) { if (this.#lazyCommit) fn(this.#lazyCommit); }
  #materialize(flushBlank = true) {
    if (this.#process) return;
    this.#renew(this.#reserved);
    if (flushBlank && this.#lazyCommit) {
      const pending = this.#lazyCommit;
      this.#lazyCommit = null;
      this.#commits.push({ last: this.#nextId, slot: 0 });
      this.#send(pending);
    } else {
      this.#lazyCommit = null;
    }
  }
  #crashed() {
    if (this.#exited) return;
    this.#end('Target crashed');
    for (const seat of this.#seats.values()) seat.onexit();
    if (!this.#released) this.onexit();
  }
  #end(why) {
    this.#exited = true;
    clearTimeout(this.#timer);
    clearTimeout(this.#watchdog);
    if (this.#reserved) { this.#reserved = false; Process.releaseReserve(); }
    this.#lazyCommit = null;
    this.#process?.kill();
    for (const { reject } of this.#pending.values()) reject(new Error(why));
    this.#pending.clear();
  }

  // Events from a script can arrive before its synchronous CDP reply.
  // Wait for this command's idle marker, not later commands or promises
  // that may remain pending until the old document goes away.
  afterTurn(f) {
    if (this.#owed) (this.#onIdle ??= []).push(f);
    else setImmediate(f);
  }

  // Runs a CDP method in the page.
  call(method, params = {}, r = 0) {
    if (this.#exited) return Promise.reject(new Error('Target crashed'));
    if (this.isLazy) this.#materialize(true);
    const id = ++this.#nextId;
    return new Promise((resolve, reject) => {
      this.#pending.set(id, { resolve, reject, r });
      this.#send({ t: 'cdp', id, ...(r ? { place: r } : {}), method, params });
    });
  }
  // Runs a pause-safe inspection command while the engine is blocked in host_pause.
  // Does not increment #owed because host_pause replies without an idle marker.
  callWhilePaused(method, params = {}, r = 0) {
    if (this.#exited) return Promise.reject(new Error('Target crashed'));
    if (this.isLazy) this.#materialize(true);
    const id = ++this.#nextId;
    return new Promise((resolve, reject) => {
      this.#pending.set(id, { resolve, reject, r });
      this.#write({ t: 'cdp', paused: true, id, ...(r ? { place: r } : {}), method, params });
    });
  }
  // `t` must stay the first key of every line: the engine looks for it there.
  commit(message) {
    if (this.#exited) return;
    if (this.isLazy) {
      if (!this.#lazyCommit && message.url === 'about:blank' && !message.html && !message.keep &&
          !message.opts?.opener && !message.scripts?.length && !message.worldScripts?.length) {
        this.#lazyCommit = { t: 'commit', ...message };
        const ctx = message.ctx;
        setImmediate(() => {
          if (this.#exited || !this.isLazy || this.#lazyCommit?.ctx !== ctx) return;
          this.onevent({ lifecycle: 'DOMContentLoaded', ctx });
          if (this.#exited || !this.isLazy || this.#lazyCommit?.ctx !== ctx) return;
          this.onevent({ lifecycle: 'load', ctx });
        });
        return;
      }
      // First real navigation replaces the untouched blank document directly
      // without ever spawning and killing an initial about:blank process.
      this.#materialize(false);
    }
    this.#commits.push({ last: this.#nextId, slot: 0 });
    this.#send({ t: 'commit', ...message });
  }
  // Every document has a process of its own: the next one gets its when this
  // one has seen to what it was sent.
  #turn() {
    if (!this.#after || this.#owed > 0 || this.#exited) return;
    const after = this.#after;
    this.#after = null;
    this.#renew();
    for (const message of after) this.#send(message);
  }
  // A document in a frame of the engine's page. `place` in a line says which.
  get hasPopups() { return this.#popups.size > 0; }
  seat(place, popup = false) {
    if (this.isLazy) this.#materialize(true);
    if (popup) this.#popups.add(place);
    const seat = new Seat(this, place, message => {
      if (message.t === 'enter') this.#commits.push({ last: this.#nextId, slot: place });
      if (message.t === 'leave') { this.#drop(p => p.r === place, 'Cannot find context with specified id'); if (this.#seats.get(place) === seat) this.#seats.delete(place); }
      if (message.t === 'leave' && this.#popups.delete(place) && this.#released && !this.hasPopups) {
        this.#end('Target closed');
        return;
      }
      if (!this.#exited) this.#send(message);
    });
    this.#seats.set(place, seat);
    return seat;
  }
  #drop(which, why) { for (const [id, p] of this.#pending) if (which(p, id)) { this.#pending.delete(id); p.reject(new Error(why)); } }
  fetched(id, r) {
    if (this.#exited) return;
    if (this.isLazy) {
      if (id === -1 && r && typeof r === 'object' && Object.keys(r).length === 1 && 'offline' in r) {
        this.updateLazy(c => { c.opts.offline = r.offline; });
        return;
      }
      this.#materialize(true);
    }
    this.#send({ t: 'fetched', id, r });
  }
  answerDialog(accept, text) {
    this.#dialogOpen = false;
    this.#write(accept ? { t: 'dialog', accept: true, text: text ?? '' } : { t: 'dialog', accept: false });
    this.#guard();
  }
  kill() {
    // A popup can outlive its opener. Retire only the primary realm and
    // release the process when the last independent top-level seat leaves.
    if (!this.hasPopups || this.#exited) { this.#end('Cannot find context with specified id'); return; }
    this.#released = true;
    this.#drop(p => !p.r, 'Inspected target navigated or closed');
    this.onevent = () => {};
    this.#send({t:'leave',place:0});
  }

  #send(message) {
    if (this.#after || message.t === 'commit' && this.#used) { (this.#after ??= []).push(message); this.#turn(); return; }
    this.#used = true;
    // When responses are queued behind an earlier turn, let the page
    // service a bounded group before sampling timers and rendering.
    if (this.#owed && message.t === 'fetched' && message.id > 0 &&
        (message.r.status !== undefined || message.r.error !== undefined)) message.burst = true;
    this.#owed++;
    clearTimeout(this.#timer);
    this.#write(message);
    // Queuing more work cannot extend the current command's deadline.
    // Progress reports and dialog completion restart the clock.
    if (this.#owed === 1) this.#guard();
  }
  #write(message) {
    if (this.#exited) return;
    if ((message.t === 'commit' || message.t === 'enter') && message._rawHtml) {
      const { html: _h, _rawHtml, ...crest } = message;
      if (this.#process.writeCommitHtmlRaw &&
          this.#process.writeCommitHtmlRaw(JSON.stringify(crest), _rawHtml.bytes, !!message.opts?.documentStream)) return;
      const dec = new TextDecoder('utf-8').decode(_rawHtml);
      this.#process.writeLine(JSON.stringify({ ...crest, html: dec }));
      return;
    }
    if (message.t === 'fetched' && message.r) {
      const r = message.r;
      if (r._bodyHandle && this.#process.writeFetchedCached) {
        const handle = r._bodyHandle;
        const { body, _bodyHandle, _getBody, _onEvict, ...rest } = r;
        const env = { t: 'fetched', id: message.id, ...(message.place !== undefined ? { place: message.place } : {}), ...(message.burst ? { burst: true } : {}), r: rest };
        if (this.#process.writeFetchedCached(handle, JSON.stringify(env))) return;
        if (_onEvict) _onEvict();
        const mat = _getBody ? _getBody() : body;
        this.#process.writeLine(JSON.stringify({ ...env, r: { ...rest, body: mat } }));
        return;
      }
      if (message.id === -1 && r.documentStream !== undefined && r._rawBytes) {
        if (message.place === undefined && !message.burst &&
            this.#process.writeDocumentStreamRaw &&
            this.#process.writeDocumentStreamRaw(r.documentStream, r._rawBytes.bytes, !!r.end)) return;
        const text = new TextDecoder('utf-8').decode(r._rawBytes);
        if (message.place === undefined && !message.burst && text.length >= 256 &&
            this.#process.writeDocumentStream &&
            this.#process.writeDocumentStream(r.documentStream, text, !!r.end)) return;
        const { _rawBytes, ...rrest } = r;
        this.#process.writeLine(JSON.stringify({ ...message, r: { ...rrest, text } }));
        return;
      }
      if (message.id === -1 && r.documentStream !== undefined && typeof r.text === 'string' &&
          r.text.length >= 256 && message.place === undefined && !message.burst && this.#process.writeDocumentStream) {
        if (this.#process.writeDocumentStream(r.documentStream, r.text, !!r.end)) return;
      }
    } else if (message.t === 'cdp' && message.method === 'Runtime.evaluate' && message.params &&
               this.#process.writeCdpExprCached) {
      if (typeof message.params._ksExpr === 'number') {
        const h = message.params._ksExpr;
        const { _ksExpr, ...prest } = message.params;
        const env = { t: 'cdp', ...(message.paused ? { paused: true } : {}), id: message.id, ...(message.place !== undefined ? { place: message.place } : {}), method: message.method, params: prest };
        if (this.#process.writeCdpExprCached(h, JSON.stringify(env))) return;
        const raw = typeof Process !== 'undefined' && Process.readCachedExpr ? Process.readCachedExpr(h) : null;
        if (typeof raw === 'string') {
          this.#process.writeLine(JSON.stringify({ ...env, params: { ...prest, expression: raw } }));
          return;
        }
      } else if (typeof message.params.expression === 'string' && message.params.expression.length >= 4096 &&
                 typeof Process !== 'undefined' && Process.cacheBody) {
        const expr = message.params.expression;
        let h = EXPR_HANDLES.get(expr);
        if (h === undefined) {
          h = Process.cacheBody(expr, false) || -1;
          if (EXPR_HANDLES.size >= 16) EXPR_HANDLES.clear();
          EXPR_HANDLES.set(expr, h);
        }
        if (h > 0) {
          const { expression, ...prest } = message.params;
          const env = { t: 'cdp', ...(message.paused ? { paused: true } : {}), id: message.id, ...(message.place !== undefined ? { place: message.place } : {}), method: message.method, params: prest };
          if (this.#process.writeCdpExprCached(h, JSON.stringify(env))) return;
          EXPR_HANDLES.delete(expr);
        }
      }
    }
    this.#process.writeLine(JSON.stringify(message));
  }
  #guard() {
    clearTimeout(this.#watchdog);
    if (this.#owed > 0 && !this.#dialogOpen && !this.#exited) this.#watchdog = setTimeout(() => this.#crashed(), STUCK_MS);
  }

  #receive(chunk) {
    // The native driver already framed the engine's UTF-8 output.
    if (chunk?.result) { this.#line(chunk); return; }
    if (typeof chunk === 'string') {
      if (chunk === '{"idle":-1}') { this.#line(IDLE_NEG1); return; }
      if (chunk === '{"committed":true}') { this.#line(COMMITTED_TRUE); return; }
      this.#line(JSON.parse(chunk));
      return;
    }
    let from = 0;
    for (;;) {
      const at = chunk.indexOf(10, from);
      if (at < 0) break;
      this.#tail.push(chunk.subarray(from, at));
      const line = this.#tail.length === 1 ? this.#tail[0] : Buffer.concat(this.#tail);
      this.#tail = [];
      from = at + 1;
      if (line.length) this.#line(JSON.parse(line.toString()));
    }
    if (from < chunk.length) this.#tail.push(chunk.subarray(from));
  }
  #line(m) {
    if (this.#exited) return;
    if (m.idle !== undefined) {
      this.#owed--;
      if (this.#onIdle) {
        for (const f of this.#onIdle) setImmediate(f);
        this.#onIdle = null;
      }
      this.#guard();
      clearTimeout(this.#timer);
      if (this.#after) { this.#turn(); return; }
      if (m.idle >= 0 && this.#owed <= 0) {
        // A message backlog is runnable now. The asynchronous round trip
        // through the page process already yields to the rest of the host.
        if (m.idle === 0) this.#send({ t: 'tick' });
        else this.#timer = setTimeout(() => this.#send({ t: 'tick' }), Math.min(m.idle, 2 ** 31 - 1));
      }
      return;
    }
    // Associate the small raster report with its request. The native driver
    // can still forward a large image without reading its base64 into JS.
    if (m.raster !== undefined) {
      const p = this.#pending.get(m.raster);
      if (p) p.raster = m;
      return;
    }
    if (m.id !== undefined) {
      const p = this.#pending.get(m.id);
      if (!p) return;
      this.#pending.delete(m.id);
      if (m.error) p.reject(Object.assign(new Error(m.error.message), { code: m.error.code }));
      else {
        if (p.raster) Object.defineProperty(m.result, 'raster', {value:p.raster});
        p.resolve(m.result);
      }
      return;
    }
    if (m.realm !== undefined) { this.#about = m.realm; return; }
    if (m.committed !== undefined) {
      // Even a detached frame consumes its own queue entry. Otherwise the
      // next navigation would cancel calls in the wrong document.
      const { last, slot } = this.#commits.shift() ?? { last: 0, slot: 0 };
      this.#drop((p, id) => id <= last && (!slot || (p.r === slot)), 'Inspected target navigated or closed');
      return;
    }
    // A replacement document is already installed in the host while the
    // old process finishes its pending commands. Drain replies above, but
    // never attach old frame requests or lifecycle events to the new page.
    const target = this.#about ? this.#seats.get(this.#about) : this;
    if (this.#after || !target) {
      // Synchronous host calls still need an answer before the old process
      // can reach idle, even when their frame has already been detached.
      if (m.dialog) this.answerDialog(false, m.dialog === 'sync' ? '{}' : '');
      return;
    }
    if (m.dialog) { this.#dialogOpen = true; this.#guard(); }
    target.onevent(m);
  }
}

// A document that shares the engine of the document its frame is in.
class Seat {
  get owner() { return this.#engine; }
  #engine;
  #place;
  #send;
  onevent = () => {};
  onexit = () => {};
  constructor(engine, place, send) { this.#engine = engine; this.#place = place; this.#send = send; }
  call(method, params) { return this.#engine.call(method, params, this.#place); }
  callWhilePaused(method, params) { return this.#engine.callWhilePaused(method, params, this.#place); }
  commit(message) { this.#send({ t: 'enter', place: this.#place, ...message }); }
  fetched(id, r) { this.#send({ t: 'fetched', place: this.#place, id, r }); }
  answerDialog(accept, text) { this.#engine.answerDialog(accept, text); }
  seat(place) { return this.#engine.seat(place); }
  kill() { this.#send({ t: 'leave', place: this.#place }); }
}
export const matchesTargetFilter = (filter, type) => {
  if (!Array.isArray(filter)) return true;
  for (const entry of filter) {
    if (!entry || typeof entry !== 'object') continue;
    if (entry.type === undefined || entry.type === type) return !entry.exclude;
  }
  return false;
};
export const DebugSupport = {
  scriptMetrics(text, url, line = 1) {
    // Match the VM's last sourceURL in the bounded suffix. This is
    // debugger metadata only, independent of the worker's load URL.
    let label;
    for (const match of text.slice(-512).matchAll(/(?:^|;)[ \t]*\/\/# sourceURL=(\S+)[ \t]*$/gm))
      label = match[1];
    const startLine = Math.max(0, (line || 1) - 1);
    let endLine = startLine, endColumn = 0;
    for (let i = 0; i < text.length; i++) {
      const c = text.charCodeAt(i);
      if (c === 13 || c === 10 || c === 8232 || c === 8233) {
        if (c === 13 && text.charCodeAt(i + 1) === 10) i++;
        endLine++;
        endColumn = 0;
      } else endColumn++;
    }
    return { url: label || url || '', hasSourceURL: !!label, startLine, startColumn: 0, endLine, endColumn, length: text.length };
  },
  serialFor(scriptId, base) {
    const s = String(scriptId ?? '');
    const prefix = base + '.';
    if (s.startsWith(prefix)) {
      const n = Number(s.slice(prefix.length));
      return Number.isInteger(n) && n > 0 ? -n : 0;
    }
    const n = Number(s);
    return Number.isInteger(n) && n > 0 ? n : 0;
  },
  fixStackTrace(st, base) {
    for (let cur = st; cur; cur = cur.parent) {
      if (!Array.isArray(cur.callFrames)) continue;
      for (const f of cur.callFrames) {
        if (typeof f.scriptId === 'string' && f.scriptId.startsWith('-')) {
          f.scriptId = base + '.' + f.scriptId.slice(1);
        }
      }
    }
  },
  isBlackboxed(state, top, rawFrame) {
    if (!state || !top) return false;
    if (!top.url && state.skipAnonymous) return true;
    if (top.url && state.patterns.some(pattern => pattern.test(top.url))) return true;
    const points = state.ranges.get(top.location.scriptId);
    if (!points) return false;
    const compare = (a, b) => a.lineNumber - b.lineNumber || a.columnNumber - b.columnNumber;
    for (let i = 0; i < points.length; i += 2) {
      if (compare(points[i], rawFrame?.begin || top.location) > 0) break;
      if (!points[i + 1] || compare(points[i + 1], rawFrame?.end || top.location) >= 0) return true;
    }
    return false;
  },
  // Location uniqueness belongs to one Debugger agent. The underlying VM
  // can share a PC between clients with entirely different conditions.
  breakpoint(breakpoints, sessionId, id, p, location) {
    const {lineNumber, columnNumber = 0} = location ?? p;
    if (!Number.isInteger(lineNumber) || lineNumber < 0 ||
        !Number.isInteger(columnNumber) || columnNumber < 0) throw new Error('Invalid breakpoint location');
    const bp = {id, sessionId, lineNumber, columnNumber, condition: p.condition || '', resolved: new Map()};
    if (location) bp.scriptId = location.scriptId;
    else {
      const keys = ['url', 'urlRegex', 'scriptHash'].filter(k => p[k] !== undefined);
      if (keys.length !== 1 || typeof p[keys[0]] !== 'string')
        throw new Error('Either url or urlRegex or scriptHash must be specified.');
      const key = keys[0];
      bp[key] = key === 'urlRegex' ? new RegExp(p[key]) : p[key];
    }
    for (const prev of breakpoints.values()) {
      if (prev.sessionId === sessionId && prev.lineNumber === lineNumber &&
          prev.columnNumber === columnNumber && prev.scriptId === bp.scriptId &&
          prev.url === bp.url && prev.urlRegex?.source === bp.urlRegex?.source &&
          prev.scriptHash === bp.scriptHash) throw new Error('Breakpoint at specified location already exists.');
    }
    return bp;
  },
  pauseFor(params, breakpoints, sessionId) {
    return {...params, hitBreakpoints: params.hitBreakpoints.filter(id => breakpoints.get(id)?.sessionId === sessionId)};
  },
  matchesBreakpoint(bp, params) {
    if (bp.scriptHash !== undefined && bp.scriptHash !== params.hash) return false;
    if (bp.url !== undefined && bp.url !== params.url) return false;
    if (bp.urlRegex !== undefined && !bp.urlRegex.test(params.url || '')) return false;
    return true;
  },
};
export { Seat };
