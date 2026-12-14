// Performance timeline, user timing and navigation timing.
// https://w3c.github.io/performance-timeline/ https://w3c.github.io/user-timing/
const PERF = $.symbol('performance entry');
const asDouble = (v, what) => { const n = Number(v); if (!Number.isFinite(n)) throw new TypeError(`${what}: The provided double value is non-finite.`); return n; };
const detailOf = d => (d === undefined || d === null ? null : structuredClone(d));
const isDict = (v, what) => { if (v !== undefined && v !== null && typeof v !== 'object' && typeof v !== 'function') throw new TypeError(`${what}: The provided value is not of type 'dictionary'.`); return v === undefined || v === null ? {} : v; };
const ENTRY_FIELDS = new Map();
const madeEntry = (cls, fields) => { const e = Object.create(cls.prototype); hide(e, PERF, fields); return e; };
const entryFields = (cls, own) => {
  ENTRY_FIELDS.set(cls, own);
  for (const k of own) Object.defineProperty(cls.prototype, k, { get: { [k]() { if (!this?.[PERF]) throw new TypeError('Illegal invocation'); return this[PERF][k]; } }[k], enumerable: true, configurable: true });
};
class PerformanceEntry {
  constructor() { illegal(); }
  toJSON() { const o = {}; for (let c = this.constructor.prototype; c && c !== Object.prototype; c = Object.getPrototypeOf(c)) for (const k of ENTRY_FIELDS.get(c.constructor) || []) if (!(k in o)) o[k] = this[k]; return o; }
}
entryFields(PerformanceEntry, ['name', 'entryType', 'startTime', 'duration']);
tag(PerformanceEntry, 'PerformanceEntry');
class PerformanceMark extends PerformanceEntry {
  constructor(name, options = undefined) {
    need(1, arguments, "'PerformanceMark'");
    const what = "Failed to construct 'PerformanceMark'", o = isDict(options, what);
    name = str(name);
    const detail = o.detail, start = o.startTime;
    if (G.document && TIMINGS.includes(name)) fail('SyntaxError', `${what}: '${name}' is part of the PerformanceTiming interface, and cannot be used as a mark name.`);
    const at = start === undefined ? K.now() : asDouble(start, what);
    if (at < 0) throw new TypeError(`${what}: '${name}' cannot have a negative start time.`);
    return Object.setPrototypeOf(madeEntry(PerformanceMark, { name, entryType: 'mark', startTime: at, duration: 0, detail: detailOf(detail) }), new.target.prototype);
  }
}
entryFields(PerformanceMark, ['detail']);
tag(PerformanceMark, 'PerformanceMark');
const entryClass = (name, fields, base = PerformanceEntry) => { const C = { [name]: class extends base { constructor() { illegal(); } } }[name]; entryFields(C, fields); tag(C, name); return C; };
const PerformanceMeasure = entryClass('PerformanceMeasure', ['detail']);
const PerformanceResourceTiming = entryClass('PerformanceResourceTiming', ['initiatorType', 'deliveryType', 'nextHopProtocol', 'workerStart', 'redirectStart', 'redirectEnd', 'fetchStart', 'domainLookupStart', 'domainLookupEnd', 'connectStart', 'connectEnd', 'secureConnectionStart', 'requestStart', 'responseStart', 'responseEnd', 'transferSize', 'encodedBodySize', 'decodedBodySize', 'responseStatus', 'renderBlockingStatus', 'serverTiming']);
const PerformanceNavigationTiming = entryClass('PerformanceNavigationTiming', ['unloadEventStart', 'unloadEventEnd', 'domInteractive', 'domContentLoadedEventStart', 'domContentLoadedEventEnd', 'domComplete', 'loadEventStart', 'loadEventEnd', 'type', 'redirectCount'], PerformanceResourceTiming);

let perfLog = [];
// The broker delivers a complete resource, or headers and streamed chunks.
// Publish once at completion, before a link's load event. Transport phases
// that the broker cannot measure remain zero.
let resourceLimit = 250, resourceCount = 0, overflowPending = false;
const initiators = new Map([['stylesheet','link'],['image','img'],['xhr','xmlhttprequest'],
  ['font','css'],['script','script'],['fetch','fetch']]);
K.timeResource = (kind, name, done) => {
  if (!initiators.has(kind) || !/^https?:/i.test(name)) return done;
  const startTime = K.now(), initiatorType = initiators.get(kind);
  let responseStart = 0, responseStatus = 0, decodedBodySize = 0, local = false;
  return r => {
    if (r.status !== undefined) {
      responseStart = Math.max(startTime,K.now());
      const origin = pageOrigin();
      local = !r.opaque && !r.redirected && origin !== 'null' && name.startsWith(origin + '/');
      if (local) {
        responseStatus = r.status;
        decodedBodySize = r.decodedLength || 0;
      }
    }
    if (local && r.chunk) decodedBodySize += r.chunk.length;
    if (r.more === undefined && !r.error) {
      const responseEnd = Math.max(startTime,responseStart,K.now());
      const full = resourceCount >= resourceLimit;
      if (!full) resourceCount++;
      else if (!overflowPending) {
        overflowPending = true;
        setTimeout(() => { overflowPending = false; fireSimple(G.performance,'resourcetimingbufferfull'); },0);
      }
      if (!full || perfObservers.size) K.entry('PerformanceResourceTiming', {
        name, entryType:'resource', initiatorType, startTime, duration:responseEnd-startTime,
        fetchStart:startTime, responseStart:local ? responseStart : 0, responseEnd,
        responseStatus, decodedBodySize, deliveryType:'', nextHopProtocol:'', serverTiming:[],
        renderBlockingStatus:'non-blocking', transferSize:0, encodedBodySize:0, requestStart:0,
        workerStart:0, redirectStart:0, redirectEnd:0, domainLookupStart:0, domainLookupEnd:0,
        connectStart:0, connectEnd:0, secureConnectionStart:0,
      },full);
    }
    done(r);
  };
};
const perfObservers = new Set();
const byStart = l => l.map((e, i) => [e, i]).sort((a, b) => a[0].startTime - b[0].startTime || a[1] - b[1]).map(x => x[0]);
let tellingDue = false;
const tellObservers = () => {
  tellingDue = false;
  for (const o of [...perfObservers]) {
    const list = o._q;
    o._q = [];
    if (!list.length) continue;
    const l = Object.create(PerformanceObserverEntryList.prototype);
    hide(l, PERF, byStart(list));
    try { o._cb.call(o, l, o, { droppedEntriesCount: 0 }); } catch (x) { report(x); }
  }
};
const tellSoon = () => { if (!tellingDue) { tellingDue = true; setTimeout(tellObservers, 0); } };
K.entry = (cls, fields, hidden) => {
  const e = cls === 'mark' ? fields : madeEntry(cls === 'PerformanceResourceTiming' ? PerformanceResourceTiming : G[cls], fields);
  if (!hidden) perfLog.push(e);
  for (const o of perfObservers) if (o._types.has(e.entryType)) { o._q.push(e); tellSoon(); }
  return e;
};
const picked = (l, name, type) => l.filter(e => (name === undefined || e.name === name) && (type === undefined || e.entryType === type));
class PerformanceObserverEntryList {
  constructor() { illegal(); }
  getEntries() { return this[PERF].slice(); }
  getEntriesByType(type) { need(1, arguments, "'getEntriesByType' on 'PerformanceObserverEntryList'"); return picked(this[PERF], undefined, str(type)); }
  getEntriesByName(name, type = undefined) { need(1, arguments, "'getEntriesByName' on 'PerformanceObserverEntryList'"); return picked(this[PERF], str(name), type === undefined ? type : str(type)); }
}
tag(PerformanceObserverEntryList, 'PerformanceObserverEntryList');
const ENTRY_TYPES = Object.freeze(G.document ? ['mark', 'measure', 'navigation', 'resource'] : ['mark', 'measure', 'resource']);
class PerformanceObserver {
  constructor(callback) {
    need(1, arguments, "'PerformanceObserver'");
    if (typeof callback !== 'function') throw new TypeError("Failed to construct 'PerformanceObserver': parameter 1 is not of type 'Function'.");
    hide(this, '_cb', callback); hide(this, '_q', []); hide(this, '_types', new Set()); hide(this, '_mode', '');
  }
  static get supportedEntryTypes() { return ENTRY_TYPES; }
  observe(options = {}) {
    const what = "Failed to execute 'observe' on 'PerformanceObserver'", o = isDict(options, what);
    let { buffered, durationThreshold, entryTypes: list, type } = o;
    if (list !== undefined) {
      if (list === null || typeof list !== 'object' || typeof list[Symbol.iterator] !== 'function') throw new TypeError(`${what}: Failed to read the 'entryTypes' property from 'PerformanceObserverInit': The provided value cannot be converted to a sequence.`);
      list = Array.from(list, str);
    }
    if (type !== undefined) type = str(type);
    if (list === undefined && type === undefined) throw new TypeError(`${what}: An observe() call must include either entryTypes or type arguments.`);
    if (list !== undefined && type !== undefined) throw new TypeError(`${what}: An observe() call must not include both entryTypes and type arguments.`);
    const mode = list ? 'multiple' : 'single';
    if (this._mode && this._mode !== mode) fail('InvalidModificationError', `${what}: This PerformanceObserver has performed observe({${list ? 'type' : 'entryTypes'}}), therefore it cannot perform observe({${list ? 'entryTypes' : 'type'}}).`);
    if (list) {
      list = list.filter(t => ENTRY_TYPES.includes(t));
      if (!list.length) return;
      this._mode = mode;
      this._types = new Set(list);
    } else {
      if (!ENTRY_TYPES.includes(type)) return;
      this._mode = mode;
      this._types.add(type);
      if (buffered) { const old = picked(allEntries(), undefined, type); if (old.length) { this._q.push(...old); tellSoon(); } }
    }
    perfObservers.add(this);
  }
  disconnect() { perfObservers.delete(this); this._q = []; this._types.clear(); this._mode = ''; }
  takeRecords() { const q = this._q; this._q = []; return byStart(q); }
}
tag(PerformanceObserver, 'PerformanceObserver');

K.times = {}; // milestones of this document, in milliseconds after its start
const TIMINGS = ['navigationStart', 'unloadEventStart', 'unloadEventEnd', 'redirectStart', 'redirectEnd', 'fetchStart', 'domainLookupStart', 'domainLookupEnd', 'connectStart', 'connectEnd', 'secureConnectionStart', 'requestStart', 'responseStart', 'responseEnd', 'domLoading', 'domInteractive', 'domContentLoadedEventStart', 'domContentLoadedEventEnd', 'domComplete', 'loadEventStart', 'loadEventEnd'];
class PerformanceTiming { toJSON() { const o = {}; for (const k of TIMINGS) o[k] = this[k]; return o; } }
for (const k of TIMINGS) Object.defineProperty(PerformanceTiming.prototype, k, { get() { return /^(unload|redirect|secure)/.test(k) ? 0 : /^dom(?!ain)|^load/.test(k) ? (k in K.times ? K.origin + Math.floor(K.times[k]) : k === 'domLoading' ? K.origin : 0) : K.origin; }, enumerable: true, configurable: true });
tag(PerformanceTiming, 'PerformanceTiming');
const navigationEntry = () => madeEntry(PerformanceNavigationTiming, {
  name: K.url, entryType: 'navigation', startTime: 0, duration: K.times.loadEventEnd || 0, initiatorType: 'navigation', deliveryType: '', nextHopProtocol: 'http/1.1', type: K.activationType === 'reload' ? 'reload' : K.activationType === 'traverse' ? 'back_forward' : 'navigate', renderBlockingStatus: 'non-blocking', responseStatus: 200, redirectCount: 0, serverTiming: [],
  ...Object.fromEntries(['unloadEventStart', 'unloadEventEnd', 'workerStart', 'redirectStart', 'redirectEnd', 'fetchStart', 'domainLookupStart', 'domainLookupEnd', 'connectStart', 'connectEnd', 'secureConnectionStart', 'requestStart', 'responseStart', 'responseEnd', 'transferSize', 'encodedBodySize', 'decodedBodySize'].map(k => [k, 0])),
  ...Object.fromEntries(TIMINGS.filter(k => /^dom(?!ain)|^load/.test(k)).map(k => [k, K.times[k] || 0])),
});
const allEntries = () => byStart(G.document ? [navigationEntry(), ...perfLog] : perfLog);
// The time a mark's name, or a number, stands for.
const markTime = (m, what) => {
  if (typeof m === 'number') { asDouble(m, what); if (m < 0) throw new TypeError(`${what}: The provided time value cannot be negative.`); return m; }
  m = str(m);
  if (G.document && TIMINGS.includes(m)) {
    if (m === 'navigationStart') return 0;
    const at = timingObject[m];
    if (!at) fail('InvalidAccessError', `${what}: '${m}' is empty: either the event hasn't happened yet, or it would provide cross-origin timing information.`);
    return at - K.origin;
  }
  const e = picked(perfLog, m, 'mark').pop();
  if (!e) fail('SyntaxError', `${what}: The mark '${m}' does not exist.`);
  return e.startTime;
};
const PERFORMANCE = $.symbol('performance');
const checkPerformance = self => {
  if (!self || self[PERFORMANCE] !== self) throw new TypeError('Illegal invocation');
};
class Performance extends EventTarget {
  constructor(token = undefined) {
    super();
    if (token !== PERFORMANCE) illegal();
    hide(this, PERFORMANCE, this);
  }
  now() { checkPerformance(this); return K.now(); }
  mark(name, options = undefined) { checkPerformance(this); need(1, arguments, "'mark' on 'Performance'"); return K.entry('mark', new PerformanceMark(name, options)); }
  measure(name, startOrOptions = undefined, endMark = undefined) {
    checkPerformance(this);
    need(1, arguments, "'measure' on 'Performance'");
    const what = "Failed to execute 'measure' on 'Performance'";
    name = str(name);
    let o = startOrOptions !== null && typeof startOrOptions === 'object' ? startOrOptions : null;
    const { detail, duration, end, start } = o || {};
    if (o && start === undefined && end === undefined && duration === undefined && detail === undefined) o = null, startOrOptions = undefined;
    if (o) {
      if (endMark !== undefined) throw new TypeError(`${what}: If a non-empty PerformanceMeasureOptions object was passed, |end_mark| must not be passed.`);
      if (start === undefined && end === undefined) throw new TypeError(`${what}: If a non-empty PerformanceMeasureOptions object was passed, at least one of its 'start' or 'end' properties must be present.`);
      if (start !== undefined && end !== undefined && duration !== undefined) throw new TypeError(`${what}: If a non-empty PerformanceMeasureOptions object was passed, it must not have all of its 'start', 'duration', and 'end' properties defined`);
    }
    const long = duration === undefined ? undefined : asDouble(duration, what);
    const e = endMark !== undefined ? markTime(str(endMark), what) : end !== undefined ? markTime(end, what) : long !== undefined ? markTime(start, what) + long : K.now();
    const s = start !== undefined ? markTime(start, what) : long !== undefined ? e - long : !o && startOrOptions !== undefined && startOrOptions !== null ? markTime(str(startOrOptions), what) : 0;
    return K.entry('PerformanceMeasure', { name, entryType: 'measure', startTime: s, duration: e - s, detail: detailOf(detail) });
  }
  clearMarks(name = undefined) { checkPerformance(this); perfLog = perfLog.filter(e => e.entryType !== 'mark' || (name !== undefined && e.name !== str(name))); }
  clearMeasures(name = undefined) { checkPerformance(this); perfLog = perfLog.filter(e => e.entryType !== 'measure' || (name !== undefined && e.name !== str(name))); }
  clearResourceTimings() { checkPerformance(this); resourceCount = 0; perfLog = perfLog.filter(e => e.entryType !== 'resource'); }
  setResourceTimingBufferSize(size) {
    checkPerformance(this);
    need(1, arguments, "'setResourceTimingBufferSize' on 'Performance'");
    resourceLimit = toULong(size);
  }
  getEntries() { checkPerformance(this); return allEntries(); }
  getEntriesByType(type) { checkPerformance(this); need(1, arguments, "'getEntriesByType' on 'Performance'"); return picked(allEntries(), undefined, str(type)); }
  getEntriesByName(name, type = undefined) { checkPerformance(this); need(1, arguments, "'getEntriesByName' on 'Performance'"); return picked(allEntries(), str(name), type === undefined ? type : str(type)); }
  toJSON() { checkPerformance(this); return { timeOrigin: this.timeOrigin, timing: this.timing.toJSON(), navigation: this.navigation.toJSON() }; }
}
getters(Performance.prototype, {
  timeOrigin() { checkPerformance(this); return K.origin; },
  timing() { checkPerformance(this); return timingObject; },
  navigation() { checkPerformance(this); return navigationObject; },
});
const timingObject = new PerformanceTiming();
const navigationObject = Object.defineProperty({
  get type() { return K.activationType === 'reload' ? 1 : K.activationType === 'traverse' ? 2 : 0; },
  redirectCount:0
}, 'toJSON', { value() { return { type:this.type, redirectCount:0 }; } });
tag(Performance, 'Performance');
expose('performance', new Performance(PERFORMANCE));
