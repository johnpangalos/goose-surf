// ------------------------------------------ Reporting API
// Reports this document makes. Each observer that observes a report's type
// is queued the report, and is told in a later task with everything queued.
const REPORT_BODY = $.symbol('csp report body');
const REPORT_KEEP = 100; // the last reports of each type, for buffered observers
const reportBuffers = new Map(); // type -> its last reports
const reportObservers = new Set();
const reportOrder = new WeakMap(); // report -> the order it was made in
let reportCount = 0, reportingDue = false;
const wants = (o, type) => o._types === null || o._types.has(type);
const tellReportObservers = () => {
  reportingDue = false;
  for (const o of [...reportObservers]) {
    if (!reportObservers.has(o) || !o._q.length) continue;
    const list = o._q;
    o._q = [];
    try { o._cb.call(o, list, o); } catch (x) { report(x); }
  }
};
const tellReportSoon = () => { if (!reportingDue) { reportingDue = true; setTimeout(tellReportObservers, 0); } };
const sendReport = r => {
  reportOrder.set(r, ++reportCount);
  const list = reportBuffers.get(r.type) || [];
  list.push(r);
  if (list.length > REPORT_KEEP) list.splice(0, list.length - REPORT_KEEP);
  reportBuffers.set(r.type, list);
  let queued = false;
  for (const o of reportObservers) if (wants(o, r.type)) { o._q.push(r); queued = true; }
  if (queued) tellReportSoon();
};
class ReportingObserver {
  constructor(callback, options = {}) {
    need(1, arguments, "'ReportingObserver'");
    if (typeof callback !== 'function') throw new TypeError("Failed to construct 'ReportingObserver': parameter 1 is not of type 'Function'.");
    const what = "Failed to construct 'ReportingObserver'", o = isDict(options, what);
    if (o.types !== undefined && (o.types === null || typeof o.types !== 'object' || typeof o.types[Symbol.iterator] !== 'function')) throw new TypeError(`${what}: Failed to read the 'types' property from 'ReportingObserverOptions': The provided value cannot be converted to a sequence.`);
    hide(this, '_cb', callback);
    hide(this, '_q', []);
    hide(this, '_types', o.types === undefined ? null : new Set(Array.from(o.types, str)));
    hide(this, '_buffered', !!o.buffered);
  }
  observe() {
    if (!this?._q) throw new TypeError('Illegal invocation');
    reportObservers.add(this);
    if (this._buffered) {
      // The earlier reports, in the order they were made, once per observer.
      this._buffered = false;
      const old = [...reportBuffers.values()].flat().filter(r => wants(this, r.type)).sort((a, b) => reportOrder.get(a) - reportOrder.get(b));
      if (old.length) { this._q.push(...old); tellReportSoon(); }
    }
  }
  disconnect() { if (!this?._q) throw new TypeError('Illegal invocation'); reportObservers.delete(this); this._q = []; }
  takeRecords() { if (!this?._q) throw new TypeError('Illegal invocation'); const q = this._q; this._q = []; return q; }
}
tag(ReportingObserver, 'ReportingObserver');
const CSP_FIELDS = ['documentURL', 'referrer', 'blockedURL', 'effectiveDirective', 'originalPolicy', 'sourceFile', 'sample', 'disposition', 'statusCode', 'lineNumber', 'columnNumber'];
class CSPViolationReportBody {
  constructor() { illegal(); }
  toJSON() { if (!this?.[REPORT_BODY]) throw new TypeError('Illegal invocation'); return Object.fromEntries(CSP_FIELDS.map(k => [k, this[REPORT_BODY][k]])); }
}
for (const k of CSP_FIELDS) Object.defineProperty(CSPViolationReportBody.prototype, k, { get() { if (!this?.[REPORT_BODY]) throw new TypeError('Illegal invocation'); return this[REPORT_BODY][k]; }, enumerable: true, configurable: true });
tag(CSPViolationReportBody, 'CSPViolationReportBody');
// A policy was refused in `allowed`. `kind` is what it checked and `url` what
// it refused, or undefined for an inline script or style.
const reportCSPViolation = (originalPolicy, kind, url) => {
  const body = Object.create(CSPViolationReportBody.prototype);
  hide(body, REPORT_BODY, {
    documentURL: K.url, referrer: K.referrer || '', blockedURL: url === undefined ? 'inline' : url,
    effectiveDirective: kind === 'style' ? 'style-src-elem' : kind === 'script' ? 'script-src-elem' : kind + '-src',
    originalPolicy: originalPolicy ?? '', sourceFile: null, sample: '', disposition: 'enforce',
    statusCode: navigationEntry().responseStatus, lineNumber: null, columnNumber: null,
  });
  sendReport({ type: 'csp-violation', url: K.url, body });
};
