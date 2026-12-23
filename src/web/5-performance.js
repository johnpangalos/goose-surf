// Performance timeline, user timing and navigation timing.
// https://w3c.github.io/performance-timeline/ https://w3c.github.io/user-timing/
const PERF = $.symbol('performance entry');
const asDouble = (v, what) => { const n = Number(v); if (!Number.isFinite(n)) throw new TypeError(`${what}: The provided double value is non-finite.`); return n; };
const detailOf = d => (d === undefined || d === null ? null : structuredClone(d));
const isDict = (v, what) => { if (v !== undefined && v !== null && typeof v !== 'object' && typeof v !== 'function') throw new TypeError(`${what}: The provided value is not of type 'dictionary'.`); return v === undefined || v === null ? {} : v; };
const ENTRY_FIELDS = new Map();
let perfEntrySeq = 0;
const perfNavId = 1;
const madeEntry = (cls, fields) => {
  const e = Object.create(cls.prototype);
  hide(e, PERF, { id: ++perfEntrySeq, navigationId: perfNavId, ...fields });
  return e;
};
const entryFields = (cls, own) => {
  ENTRY_FIELDS.set(cls, own);
  for (const k of own) Object.defineProperty(cls.prototype, k, { get: { [k]() { if (!(this instanceof cls) || !this?.[PERF]) throw new TypeError('Illegal invocation'); return this[PERF][k]; } }[k], enumerable: true, configurable: true });
};
const entryToJSON = cls => ({ toJSON() {
  if (!(this instanceof cls) || !this?.[PERF]) throw new TypeError('Illegal invocation');
  const o = {};
  for (let c = Object.getPrototypeOf(this); c && c !== Object.prototype; c = Object.getPrototypeOf(c))
    for (const k of ENTRY_FIELDS.get(c.constructor) || []) if (!(k in o)) o[k] = this[k];
  return o;
} }).toJSON;
class PerformanceEntry {
  constructor() { illegal(); }
}
Object.defineProperty(PerformanceEntry.prototype, 'toJSON', { value: entryToJSON(PerformanceEntry), writable: true, enumerable: true, configurable: true });
entryFields(PerformanceEntry, ['id', 'name', 'entryType', 'startTime', 'duration', 'navigationId']);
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
// https://w3c.github.io/server-timing/
const PerformanceServerTiming = (() => {
  const SERVER = $.symbol('server timing');
  class PerformanceServerTiming {
    constructor() { illegal(); }
    toJSON() { if (!this?.[SERVER]) throw new TypeError('Illegal invocation'); return { name: this.name, duration: this.duration, description: this.description }; }
  }
  for (const k of ['name', 'duration', 'description']) Object.defineProperty(PerformanceServerTiming.prototype, k, { get: { [k]() { if (!this?.[SERVER]) throw new TypeError('Illegal invocation'); return this[SERVER][k]; } }[k], enumerable: true, configurable: true });
  tag(PerformanceServerTiming, 'PerformanceServerTiming');
  // The values of the Server-Timing fields, as entries.
  K.serverTiming = values => {
    const s = (values || []).join(','), list = [];
    let i = 0;
    const read = re => { re.lastIndex = i; const m = re.exec(s); if (m) i = re.lastIndex; return m; };
    const space = () => read(/[ \t]*/y);
    const word = () => { space(); const m = read(/[!#$%&'*+.^_`|~0-9A-Za-z-]+/y); space(); return m?.[0]; };
    // What can't be read, up to the next delimiter.
    const skip = re => read(re);
    while (i < s.length) {
      const name = word();
      if (name !== undefined) {
        const params = new Map();
        while (s[i] === ';') {
          i++;
          const key = word()?.toLowerCase();
          let value = '';
          if (s[i] === '=') {
            i++;
            space();
            const quoted = read(/"((?:\\.|[^"\\])*)"/y);
            value = quoted ? quoted[1].replace(/\\(.)/g, '$1') : word() ?? '';
          }
          if (key !== undefined && !params.has(key)) params.set(key, value);
          skip(/[^;,]*/y);
        }
        const entry = Object.create(PerformanceServerTiming.prototype), dur = Number(params.get('dur') || 0);
        hide(entry, SERVER, { name, duration: Number.isFinite(dur) ? dur : 0, description: params.get('desc') ?? '' });
        list.push(entry);
      }
      skip(/(?:"(?:\\.|[^"\\])*"?|[^,"])*/y);
      i++;
    }
    return Object.freeze(list);
  };
  return PerformanceServerTiming;
})();

// https://w3c.github.io/paint-timing/
const PerformancePaintTiming = entryClass('PerformancePaintTiming', ['paintTime', 'presentationTime']);
Object.defineProperty(PerformancePaintTiming.prototype, 'toJSON', { value: entryToJSON(PerformancePaintTiming), writable: true, enumerable: true, configurable: true });
const PerformanceResourceTiming = entryClass('PerformanceResourceTiming', ['initiatorType', 'deliveryType', 'nextHopProtocol', 'workerStart', 'redirectStart', 'redirectEnd', 'fetchStart', 'domainLookupStart', 'domainLookupEnd', 'connectStart', 'connectEnd', 'secureConnectionStart', 'requestStart', 'finalResponseHeadersStart', 'firstInterimResponseStart', 'responseStart', 'responseEnd', 'workerRouterEvaluationStart', 'workerCacheLookupStart', 'workerMatchedRouterSource', 'workerFinalRouterSource', 'transferSize', 'encodedBodySize', 'decodedBodySize', 'responseStatus', 'renderBlockingStatus', 'contentType', 'contentEncoding', 'serverTiming']);
Object.defineProperty(PerformanceResourceTiming.prototype, 'toJSON', { value: entryToJSON(PerformanceResourceTiming), writable: true, enumerable: true, configurable: true });
const PerformanceNavigationTiming = entryClass('PerformanceNavigationTiming', ['unloadEventStart', 'unloadEventEnd', 'domInteractive', 'domContentLoadedEventStart', 'domContentLoadedEventEnd', 'domComplete', 'loadEventStart', 'loadEventEnd', 'type', 'redirectCount', 'criticalCHRestart', 'notRestoredReasons', 'confidence'], PerformanceResourceTiming);
Object.defineProperty(PerformanceNavigationTiming.prototype, 'toJSON', { value: entryToJSON(PerformanceNavigationTiming), writable: true, enumerable: true, configurable: true });

let perfLog = [];
// The broker delivers a complete resource, or headers and streamed chunks.
// Publish once at completion, before a link's load event. The host's timing is
// missing where the timing allow check fails; sizes and times stay zero then.
// https://w3c.github.io/resource-timing/#sec-timing-allow-origin
// The host's marks, in milliseconds after `origin`, in the order they happen.
// A phase it didn't see (a reused connection) is where the one before it was.
const PHASES = ['domainLookupStart', 'domainLookupEnd', 'connectStart', 'secureConnectionStart', 'connectEnd', 'requestStart', 'responseStart'];
const networkPhases = (timing, origin, least, most, secure) => {
  let last = least;
  const o = {};
  PHASES.forEach((k, i) => {
    const v = timing.marks[i];
    if (v !== null && v !== undefined) last = Math.min(most, Math.max(last, origin + v));
    o[k] = last;
  });
  if (!secure) o.secureConnectionStart = 0;
  o.finalResponseHeadersStart = o.responseStart;
  return o;
};
let resourceLimit = 250, resourceCount = 0, overflowPending = false;
// Bound the transient queue independently of the caller's primary limit.
const RESOURCE_OVERFLOW_LIMIT = 250;
const resourceOverflow = [];
const dropped = { mark: 0, measure: 0, navigation: 0, resource: 0 };
const droppedFor = o => { let n = 0; for (const t of o._types) n += dropped[t] || 0; return n; };
const drainResourceOverflow = () => {
  try {
    while (resourceOverflow.length) {
      const pending = resourceOverflow.length;
      if (resourceCount >= resourceLimit)
        fireSimple(G.performance, 'resourcetimingbufferfull');
      const count = Math.min(resourceOverflow.length, Math.max(0, resourceLimit - resourceCount));
      if (!count) break;
      for (const entry of resourceOverflow.splice(0, count)) perfLog.push(entry);
      resourceCount += count;
      if (resourceOverflow.length >= pending) break;
    }
  } finally {
    resourceOverflow.length = 0;
    overflowPending = false;
  }
};
const initiators = new Map([['stylesheet','link'],['image','img'],['xhr','xmlhttprequest'],
  ['font','css'],['script','script'],['module','script'],['fetch','fetch']]);
const publishResource = (name, initiatorType, startTime, responseStart, responseEnd, local, responseStatus, decodedBodySize, serverTiming, timing) => {
  const deferred = overflowPending || resourceCount >= resourceLimit;
  const scheduleDrain = deferred && !overflowPending;
  const queued = deferred && resourceOverflow.length < RESOURCE_OVERFLOW_LIMIT;
  if (deferred) {
    // Count each miss of the primary buffer once, even if a full-event
    // handler later makes room and recovers the entry.
    dropped.resource++;
    if (!queued && !perfObservers.size) return;
  } else resourceCount++;
  const entry = K.entry('PerformanceResourceTiming', {
    name, entryType:'resource', initiatorType, startTime, duration:responseEnd-startTime,
    fetchStart:startTime, responseStart:local ? responseStart : 0, responseEnd,
    finalResponseHeadersStart:0, firstInterimResponseStart:0,
    workerRouterEvaluationStart:0, workerCacheLookupStart:0,
    workerMatchedRouterSource:'', workerFinalRouterSource:'',
    responseStatus, decodedBodySize, deliveryType:'', nextHopProtocol:'', serverTiming: K.serverTiming(serverTiming),
    renderBlockingStatus:'non-blocking', contentType:'', contentEncoding:'',
    transferSize:0, encodedBodySize:0, requestStart:0,
    workerStart:0, redirectStart:0, redirectEnd:0, domainLookupStart:0, domainLookupEnd:0,
    connectStart:0, connectEnd:0, secureConnectionStart:0,
    ...(timing && {
      ...networkPhases(timing, startTime, startTime, responseEnd, /^https:/i.test(name)),
      nextHopProtocol: timing.protocol, deliveryType: timing.cache, transferSize: timing.transfer,
      encodedBodySize: timing.encoded, decodedBodySize: timing.decoded,
    }),
  }, deferred);
  if (queued) resourceOverflow.push(entry);
  // Queue observer delivery before dispatching the full-buffer event.
  if (scheduleDrain) {
    overflowPending = true;
    setTimeout(drainResourceOverflow, 0);
  }
};
K.recordResource = (initiatorType, name, startTime, r) => {
  if (!/^https?:/i.test(name)) return;
  const responseEnd = Math.max(startTime, K.now());
  const origin = pageOrigin();
  const local = !r?.opaque && !r?.redirected && origin !== 'null' && name.startsWith(origin + '/');
  publishResource(name, initiatorType, startTime, responseEnd, responseEnd, local, local ? (r?.status || 0) : 0, local ? (r?.decodedLength || r?.body?.length || 0) : 0, r?.serverTiming, r?.timing);
};
K.timeResource = (kind, name, done) => {
  if (!initiators.has(kind) || !/^https?:/i.test(name)) return done;
  const startTime = K.now(), initiatorType = initiators.get(kind);
  let responseStart = 0, responseStatus = 0, decodedBodySize = 0, local = false, serverTiming, timing;
  return r => {
    // The host leaves this out where the timing allow check fails.
    serverTiming ??= r.serverTiming;
    // A stream's last message has the complete one.
    timing = r.timing ?? timing;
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
      publishResource(name, initiatorType, startTime, responseStart, responseEnd, local, responseStatus, decodedBodySize, serverTiming, timing);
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
    const opts = o._needsDropped ? { droppedEntriesCount: droppedFor(o) } : {};
    o._needsDropped = false;
    try { o._cb.call(o, l, o, opts); } catch (x) { report(x); }
  }
};
const tellSoon = () => { if (!tellingDue) { tellingDue = true; setTimeout(tellObservers, 0); } };
const queueForObservers = e => {
  for (const o of perfObservers) if (o._types.has(e.entryType)) { o._q.push(e); tellSoon(); }
};
K.entry = (cls, fields, hidden) => {
  const e = cls === 'mark' ? fields : madeEntry(cls === 'PerformanceResourceTiming' ? PerformanceResourceTiming : G[cls], fields);
  if (!hidden) perfLog.push(e);
  queueForObservers(e);
  return e;
};
const picked = (l, name, type) => l.filter(e => (name === undefined || e.name === name) && (type === undefined || e.entryType === type));
class PerformanceObserverEntryList {
  constructor() { illegal(); }
  getEntries() { if (!this?.[PERF]) throw new TypeError('Illegal invocation'); return this[PERF].slice(); }
  getEntriesByType(type) { if (!this?.[PERF]) throw new TypeError('Illegal invocation'); need(1, arguments, "'getEntriesByType' on 'PerformanceObserverEntryList'"); return picked(this[PERF], undefined, str(type)); }
  getEntriesByName(name, type = undefined) { if (!this?.[PERF]) throw new TypeError('Illegal invocation'); need(1, arguments, "'getEntriesByName' on 'PerformanceObserverEntryList'"); return picked(this[PERF], str(name), type === undefined ? type : str(type)); }
}
tag(PerformanceObserverEntryList, 'PerformanceObserverEntryList');
const WINDOW_ENTRY_TYPES = Object.freeze(['event', 'first-input', 'largest-contentful-paint', 'mark', 'measure', 'navigation', 'paint', 'resource']);
const WORKER_ENTRY_TYPES = Object.freeze(['mark', 'measure', 'resource']);
const supportedTypes = () => (G.document ? WINDOW_ENTRY_TYPES : WORKER_ENTRY_TYPES);
class PerformanceObserver {
  constructor(callback) {
    need(1, arguments, "'PerformanceObserver'");
    if (typeof callback !== 'function') throw new TypeError("Failed to construct 'PerformanceObserver': parameter 1 is not of type 'Function'.");
    hide(this, '_cb', callback); hide(this, '_q', []); hide(this, '_types', new Set()); hide(this, '_mode', '');
    hide(this, '_needsDropped', false); hide(this, '_threshold', 104);
  }
  observe(options = {}) {
    if (!this?._types) throw new TypeError('Illegal invocation');
    const what = "Failed to execute 'observe' on 'PerformanceObserver'", o = isDict(options, what);
    let { buffered, durationThreshold, entryTypes: list, type } = o;
    if (list !== undefined) {
      if (list === null || typeof list !== 'object' || typeof list[Symbol.iterator] !== 'function') throw new TypeError(`${what}: Failed to read the 'entryTypes' property from 'PerformanceObserverInit': The provided value cannot be converted to a sequence.`);
      list = Array.from(list, str);
    }
    if (type !== undefined) type = str(type);
    if (list === undefined && type === undefined) throw new TypeError(`${what}: An observe() call must include either entryTypes or type arguments.`);
    if (list !== undefined && (type !== undefined || buffered !== undefined || durationThreshold !== undefined)) throw new TypeError(`${what}: entryTypes must be used on its own.`);
    const threshold = durationThreshold === undefined ? 104 : Math.max(16, asDouble(durationThreshold, what));
    const mode = list ? 'multiple' : 'single';
    if (this._mode && this._mode !== mode) fail('InvalidModificationError', `${what}: This PerformanceObserver has performed observe({${list ? 'type' : 'entryTypes'}}), therefore it cannot perform observe({${list ? 'entryTypes' : 'type'}}).`);
    this._mode = mode;
    this._needsDropped = true;
    const allowed = supportedTypes();
    if (list) {
      list = list.filter(t => allowed.includes(t));
      if (!list.length) return;
      this._types = new Set(list);
      this._threshold = 104;
    } else {
      if (!allowed.includes(type)) return;
      this._types.add(type);
      if (type === 'event') this._threshold = threshold;
      if (buffered) {
        const old = type === 'largest-contentful-paint' ? lcpBuffer : type === 'event' ? eventBuffer.filter(e => e.duration >= threshold) : picked(allEntries(), undefined, type);
        if (old.length) { this._q.push(...old); tellSoon(); }
      }
    }
    perfObservers.add(this);
  }
  disconnect() { if (!this?._types) throw new TypeError('Illegal invocation'); perfObservers.delete(this); this._q = []; this._types.clear(); this._needsDropped = false; }
  takeRecords() { if (!this?._types) throw new TypeError('Illegal invocation'); const q = this._q; this._q = []; return byStart(q); }
}
Object.defineProperty(PerformanceObserver, 'supportedEntryTypes', { get() { return supportedTypes(); }, enumerable: true, configurable: true });
tag(PerformanceObserver, 'PerformanceObserver');

// Asked at each rendering of the document until it has shown content. The
// engine has no time of presentation to report.
let contentShown = 0;
const paintEntry = (name, at) => K.entry('PerformancePaintTiming', { name, entryType: 'paint', startTime: at, duration: 0, paintTime: at, presentationTime: null });
K.paintPending = () => contentShown < 3;
K.notePaint = () => {
  if (contentShown === 3) return;
  const now = $.paintStatus();
  if (!(now & ~contentShown)) return;
  const at = K.now();
  if (!(contentShown & 1)) paintEntry('first-paint', at);
  if (now & 2) paintEntry('first-contentful-paint', at);
  contentShown |= now;
};

// https://w3c.github.io/largest-contentful-paint/
// Taken at each rendering until the user does something. The entries are
// only for observers, not in the performance timeline.
const LargestContentfulPaint = entryClass('LargestContentfulPaint', ['paintTime', 'presentationTime', 'renderTime', 'loadTime', 'size', 'url']);
Object.defineProperty(LargestContentfulPaint.prototype, 'toJSON', { value: entryToJSON(LargestContentfulPaint), writable: true, enumerable: true, configurable: true });
// `id` is here the element's, in place of the entry's number.
const lcpField = (k, value) => Object.defineProperty(LargestContentfulPaint.prototype, k, { get: { [k]() { if (!this?.[PERF] || !(this instanceof LargestContentfulPaint)) throw new TypeError('Illegal invocation'); return value(this[PERF]); } }[k], enumerable: true, configurable: true });
lcpField('element', e => (e.node.isConnected && e.node.getRootNode() === document ? e.node : null));
const lcpBuffer = [];
let lcpSize = 0, lcpStopped = false, lcpVersion = '';
const lcpTaken = new WeakMap(); // element -> the kinds and pictures reported
K.lcpPending = () => !lcpStopped;
K.stopLargestPaint = () => { lcpStopped = true; };
const pictureURL = el => {
  const name = el.localName;
  if (name === 'img' || name === 'input') return el.currentSrc || el.src;
  if (name === 'video' && el.poster) return el.poster;
  const m = /url\("((?:\\.|[^"\\])*)"\)/.exec(getComputedStyle(el).backgroundImage);
  return m ? m[1].replace(/\\(.)/g, '$1') : '';
};
K.noteLargestPaint = () => {
  const version = `${$.renderVersion(true)} ${K.readyState}`;
  if (lcpStopped || version === lcpVersion) return;
  lcpVersion = version;
  const found = $.paintedContent(lcpSize);
  let best = null;
  for (let i = 0; i < found.length; i += 3) {
    const el = found[i], size = Math.round(found[i + 1]);
    if (size <= lcpSize || (best && size <= best.size)) continue;
    const url = found[i + 2] ? pictureURL(el) : '';
    if (lcpTaken.get(el)?.has(url)) continue;
    best = { el, size, url };
  }
  if (!best) return;
  const { el, size, url } = best, at = K.now();
  if (!lcpTaken.has(el)) lcpTaken.set(el, new Set());
  lcpTaken.get(el).add(url);
  lcpSize = size;
  const loadTime = url ? picked(perfLog, url, 'resource').pop()?.responseEnd ?? at : 0;
  const entry = madeEntry(LargestContentfulPaint, { name: '', entryType: 'largest-contentful-paint', startTime: at, duration: 0, renderTime: at, paintTime: at, presentationTime: null, loadTime, size, url, id: el.id, node: el });
  if (lcpBuffer.length < 150) lcpBuffer.push(entry);
  queueForObservers(entry);
};

// https://w3c.github.io/event-timing/
// The user's input events: what their dispatch took, and how long until the
// next rendering showed what came of them.
const TIMED_EVENTS = ['auxclick', 'click', 'contextmenu', 'dblclick', 'mousedown', 'mouseenter', 'mouseleave', 'mouseout', 'mouseover', 'mouseup', 'pointerover', 'pointerenter', 'pointerdown', 'pointerup', 'pointercancel', 'pointerout', 'pointerleave', 'gotpointercapture', 'lostpointercapture', 'touchstart', 'touchend', 'touchcancel', 'keydown', 'keypress', 'keyup', 'beforeinput', 'input', 'compositionstart', 'compositionupdate', 'compositionend', 'dragstart', 'dragend', 'dragenter', 'dragleave', 'dragover', 'drop'];
const eventTotals = new Map(TIMED_EVENTS.map(type => [type, 0]));
const eventTotalsOf = self => { if (self !== eventCounts) throw new TypeError('Illegal invocation'); return eventTotals; };
class EventCounts {
  constructor() { illegal(); }
  get size() { return eventTotalsOf(this).size; }
  get(type) { const m = eventTotalsOf(this); need(1, arguments, "'get' on 'EventCounts'"); return m.get(str(type)); }
  has(type) { const m = eventTotalsOf(this); need(1, arguments, "'has' on 'EventCounts'"); return m.has(str(type)); }
  entries() { return eventTotalsOf(this).entries(); }
  keys() { return eventTotalsOf(this).keys(); }
  values() { return eventTotalsOf(this).values(); }
  forEach(callback, self = undefined) {
    const m = eventTotalsOf(this);
    if (typeof callback !== 'function') throw new TypeError("Failed to execute 'forEach' on 'EventCounts': parameter 1 is not of type 'Function'.");
    m.forEach((count, type) => callback.call(self, count, type, this));
  }
}
Object.defineProperty(EventCounts.prototype, Symbol.iterator, { value: EventCounts.prototype.entries, writable: true, configurable: true });
tag(EventCounts, 'EventCounts');
const eventCounts = Object.create(EventCounts.prototype);
const PerformanceEventTiming = entryClass('PerformanceEventTiming', ['processingStart', 'processingEnd', 'cancelable', 'interactionId']);
Object.defineProperty(PerformanceEventTiming.prototype, 'toJSON', { value: entryToJSON(PerformanceEventTiming), writable: true, enumerable: true, configurable: true });
Object.defineProperty(PerformanceEventTiming.prototype, 'target', { get: Object.getOwnPropertyDescriptor({ get target() {
  if (!(this instanceof PerformanceEventTiming) || !this?.[PERF]) throw new TypeError('Illegal invocation');
  const n = this[PERF].node;
  return $.isNode(n) && n.isConnected && n.getRootNode() === document ? n : null;
} }, 'target').get, enumerable: true, configurable: true });

const eventBuffer = [];
let untold = [], paintAwaited = false, firstInput = false;
let inputDepth = 0, keyDepth = 0, timedDispatch = false;
let interaction = 100 + Math.floor(Math.random() * 9000), keyInteraction = 0, pointerInteraction = 0, pressed = null;
const keyInteractions = new Map();
const interactionOf = ev => {
  const type = ev.type;
  if (type === 'keydown') {
    if (ev.isComposing) return 0;
    keyInteractions.set(ev.code || ev.key, keyInteraction = interaction += 7);
    return keyInteraction;
  }
  if (type === 'keyup') { const id = keyInteractions.get(ev.code || ev.key) ?? 0; keyInteractions.delete(ev.code || ev.key); return id; }
  if (type === 'pointerdown') return pointerInteraction = interaction += 7;
  if (type === 'click' || type === 'auxclick' || type === 'contextmenu') return keyDepth ? keyInteraction : pointerInteraction;
  if (type === 'pointerup') return pointerInteraction;
  // A press that became a pan or a drag was no interaction.
  if (type === 'pointercancel') { if (pressed) pressed.interactionId = 0; pointerInteraction = 0; }
  return 0;
};
const eventsPainted = () => {
  paintAwaited = false;
  const now = K.now(), list = untold;
  untold = [];
  for (const { first, fields } of list) {
    fields.duration = Math.max(0, Math.round((now - fields.startTime) / 8) * 8);
    const entry = madeEntry(PerformanceEventTiming, fields);
    if (fields.duration >= 104 && eventBuffer.length < 150) eventBuffer.push(entry);
    for (const o of perfObservers) if (o._types.has('event') && fields.duration >= o._threshold) { o._q.push(entry); tellSoon(); }
    if (first) {
      const one = madeEntry(PerformanceEventTiming, { ...fields, entryType: 'first-input' });
      perfLog.push(one);
      queueForObservers(one);
    }
  }
};
// Only what the host's input brings about counts, not what a script does
// while it listens.
K.userInput = (input, keys = false) => function (...args) {
  inputDepth++;
  if (keys) keyDepth++;
  try { return input.apply(this, args); } finally { inputDepth--; if (keys) keyDepth--; }
};
K.timedDispatch = (target, ev) => {
  if (!inputDepth || timedDispatch || !G.document) return dispatch(target, ev);
  const e = ev[EV], type = e.type;
  if (type === 'keydown' || type === 'pointerdown' || type === 'mousedown' || type === 'click' || type === 'wheel' || type === 'touchstart') K.stopLargestPaint();
  if (!eventTotals.has(type)) return dispatch(target, ev);
  eventTotals.set(type, eventTotals.get(type) + 1);
  const fields = { name: type, entryType: 'event', startTime: e.time, duration: 0, processingStart: 0, processingEnd: 0, cancelable: e.cancelable, interactionId: interactionOf(ev), node: target };
  const first = !firstInput && (type === 'keydown' || type === 'pointerdown');
  if (first) firstInput = true;
  if (type === 'pointerdown') pressed = fields;
  fields.processingStart = K.now();
  timedDispatch = true;
  try { return dispatch(target, ev); } finally {
    timedDispatch = false;
    fields.processingEnd = K.now();
    untold.push({ first, fields });
    if (!paintAwaited) { paintAwaited = true; K.nextFrame(() => setTimeout(eventsPainted, 0)); }
  }
};

K.times = {}; // milestones of this document, in milliseconds after its start
const TIMINGS = ['navigationStart', 'unloadEventStart', 'unloadEventEnd', 'redirectStart', 'redirectEnd', 'fetchStart', 'domainLookupStart', 'domainLookupEnd', 'connectStart', 'connectEnd', 'secureConnectionStart', 'requestStart', 'responseStart', 'responseEnd', 'domLoading', 'domInteractive', 'domContentLoadedEventStart', 'domContentLoadedEventEnd', 'domComplete', 'loadEventStart', 'loadEventEnd'];
const PERF_TIMING = $.symbol('perf timing'), PERF_NAV = $.symbol('perf nav'), PERF_CONF = $.symbol('perf confidence');
class PerformanceTimingConfidence {
  constructor() { illegal(); }
  get randomizedTriggerRate() { if (!this?.[PERF_CONF]) throw new TypeError('Illegal invocation'); return 0; }
  get value() { if (!this?.[PERF_CONF]) throw new TypeError('Illegal invocation'); return 'high'; }
  toJSON() { if (!this?.[PERF_CONF]) throw new TypeError('Illegal invocation'); return { randomizedTriggerRate: 0, value: 'high' }; }
}
tag(PerformanceTimingConfidence, 'PerformanceTimingConfidence');
const confidenceObject = Object.create(PerformanceTimingConfidence.prototype);
hide(confidenceObject, PERF_CONF, true);
class PerformanceTiming {
  constructor() { illegal(); }
  toJSON() { if (!this?.[PERF_TIMING]) throw new TypeError('Illegal invocation'); const o = {}; for (const k of TIMINGS) o[k] = this[k]; return o; }
}
for (const k of TIMINGS) Object.defineProperty(PerformanceTiming.prototype, k, { get() { if (!this?.[PERF_TIMING]) throw new TypeError('Illegal invocation'); if (K.times.network && /^(fetch|domain|connect|secure|request|response)/.test(k)) { const at = navigationEntry()[k]; return at ? K.origin + Math.floor(at) : k === 'secureConnectionStart' ? 0 : K.origin; } return /^(unload|redirect|secure)/.test(k) ? 0 : /^dom(?!ain)|^load/.test(k) ? (k in K.times ? K.origin + Math.floor(K.times[k]) : k === 'domLoading' ? K.origin : 0) : K.origin; }, enumerable: true, configurable: true });
tag(PerformanceTiming, 'PerformanceTiming');
class PerformanceNavigation {
  constructor() { illegal(); }
  get type() { if (!this?.[PERF_NAV]) throw new TypeError('Illegal invocation'); return K.activationType === 'reload' ? 1 : K.activationType === 'traverse' ? 2 : 0; }
  get redirectCount() { if (!this?.[PERF_NAV]) throw new TypeError('Illegal invocation'); return 0; }
  toJSON() { if (!this?.[PERF_NAV]) throw new TypeError('Illegal invocation'); return { type: this.type, redirectCount: this.redirectCount }; }
}
for (const [k, v] of [['TYPE_NAVIGATE', 0], ['TYPE_RELOAD', 1], ['TYPE_BACK_FORWARD', 2], ['TYPE_RESERVED', 255]])
  for (const o of [PerformanceNavigation, PerformanceNavigation.prototype]) Object.defineProperty(o, k, { value: v, enumerable: true });
tag(PerformanceNavigation, 'PerformanceNavigation');
// Navigation is already visible to scripts while the document is loading.
// Tie the entry to this document's milestones, even if a script retains it
// across a same-document history update or document replacement.
const navigationEntry = () => {
  const times = K.times;
  if (times.navigation) return times.navigation;
  const entry = madeEntry(PerformanceNavigationTiming, {
    name: times.url ?? K.url, entryType: 'navigation', startTime: 0, initiatorType: 'navigation', type: K.activationType === 'reload' ? 'reload' : K.activationType === 'traverse' ? 'back_forward' : 'navigate', renderBlockingStatus: 'non-blocking', responseStatus: 200, redirectCount: 0, serverTiming: K.serverTiming(times.serverTiming),
    finalResponseHeadersStart: 0, firstInterimResponseStart: 0, workerRouterEvaluationStart: 0, workerCacheLookupStart: 0, workerMatchedRouterSource: '', workerFinalRouterSource: '', contentType: '', contentEncoding: '',
    criticalCHRestart: 0, notRestoredReasons: null, confidence: confidenceObject,
    ...Object.fromEntries(['unloadEventStart', 'unloadEventEnd', 'workerStart', 'redirectStart', 'redirectEnd'].map(k => [k, 0])),
  });
  for (const key of TIMINGS) if (/^dom(?!ain)|^load/.test(key))
    Object.defineProperty(entry[PERF], key, { get() { return times[key] || 0; } });
  Object.defineProperty(entry[PERF], 'duration', { get() { return times.loadEventEnd || 0; } });
  // The network's part. A streamed document's end and sizes come later.
  const secure = /^https:/i.test(times.url ?? K.url);
  const network = () => {
    const t = times.network;
    if (!t) return {};
    const fetchStart = Math.max(0.1, t.base), responseEnd = t.end === undefined ? 0 : Math.max(fetchStart, t.base + t.end);
    return { ...networkPhases(t, t.base, fetchStart, responseEnd || Infinity, secure), fetchStart, responseEnd,
      nextHopProtocol: t.protocol, deliveryType: t.cache, transferSize: t.transfer ?? 0, encodedBodySize: t.encoded ?? 0, decodedBodySize: t.decoded ?? 0 };
  };
  for (const k of [...PHASES, 'fetchStart', 'responseEnd', 'finalResponseHeadersStart', 'nextHopProtocol', 'deliveryType', 'transferSize', 'encodedBodySize', 'decodedBodySize'])
    Object.defineProperty(entry[PERF], k, { get() { return network()[k] ?? (k === 'nextHopProtocol' || k === 'deliveryType' ? '' : 0); } });
  return times.navigation = entry;
};
K.finishNavigationTiming = () => {
  if (perfObservers.size) queueForObservers(navigationEntry());
};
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
  toJSON() { checkPerformance(this); return G.document ? { timeOrigin: this.timeOrigin, timing: this.timing, navigation: this.navigation } : { timeOrigin: this.timeOrigin }; }
}
onHandlers(Performance.prototype, ['resourcetimingbufferfull']);
getters(Performance.prototype, {
  timeOrigin() { checkPerformance(this); return K.origin; },
  eventCounts() { checkPerformance(this); return eventCounts; },
  timing() { checkPerformance(this); return timingObject; },
  navigation() { checkPerformance(this); return navigationObject; },
});
const timingObject = Object.create(PerformanceTiming.prototype);
hide(timingObject, PERF_TIMING, true);
const navigationObject = Object.create(PerformanceNavigation.prototype);
hide(navigationObject, PERF_NAV, true);
tag(Performance, 'Performance');
const perfObject = K.performance = new Performance(PERFORMANCE);
Object.defineProperty(G, 'performance', Object.getOwnPropertyDescriptor({
  get performance() { if (this !== undefined && this !== null && this !== G && !(G.Window && this instanceof G.Window)) throw new TypeError('Illegal invocation'); return perfObject; },
  set performance(v) { if (this !== undefined && this !== null && this !== G && !(G.Window && this instanceof G.Window)) throw new TypeError('Illegal invocation'); Object.defineProperty(this || G, 'performance', { value: v, writable: true, enumerable: true, configurable: true }); },
}, 'performance'));
