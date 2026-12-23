// --------------------------------------------------- reporting observers
// Reports are made when the page does something a browser reports, such as a
// Content-Security-Policy violation. Each report goes to the observers that
// want its type, and the last 100 of each type are kept for buffered ones.
const CSP_BODY = $.symbol('csp report body');
const CSP_FIELDS = ['documentURL', 'referrer', 'blockedURL', 'effectiveDirective', 'originalPolicy', 'sourceFile', 'sample', 'disposition', 'statusCode', 'lineNumber', 'columnNumber'];
const reportObservers = new Set();
const reportBuffers = new Map(); // type -> [sequence, report] pairs, oldest first
let reportSequence = 0, reportingDue = false;
const wantsReport = (o, type) => o._types === null || o._types.has(type);
const tellReportObservers = () => {
  reportingDue = false;
  for (const o of [...reportObservers]) {
    const list = o._q;
    o._q = [];
    if (!list.length) continue;
    try { o._cb.call(o, list, o); } catch (x) { report(x); }
  }
};
const tellReportSoon = () => { if (!reportingDue) { reportingDue = true; setTimeout(tellReportObservers, 0); } };
const queueReport = r => {
  let buffer = reportBuffers.get(r.type);
  if (!buffer) reportBuffers.set(r.type, buffer = []);
  buffer.push([++reportSequence, r]);
  if (buffer.length > 100) buffer.shift();
  for (const o of reportObservers) if (wantsReport(o, r.type)) { o._q.push(r); tellReportSoon(); }
};
// The Content-Security-Policy violation for a refused load or style or script.
// A null url means inline text. The directive is the specific one for the element.
K.cspReport = (policy, kind, url) => {
  const body = Object.create(CSPViolationReportBody.prototype);
  hide(body, CSP_BODY, {
    documentURL: K.url, referrer: K.referrer || '', blockedURL: url === undefined ? 'inline' : url,
    effectiveDirective: kind === 'style' || kind === 'script' ? kind + '-src-elem' : kind + '-src',
    originalPolicy: policy.text, disposition: 'enforce', sourceFile: null, sample: '',
    statusCode: 200, // the navigation entry's responseStatus
    lineNumber: null, columnNumber: null,
  });
  queueReport({ type: 'csp-violation', url: K.url, body });
};
class CSPViolationReportBody {
  constructor() { illegal(); }
  toJSON() { if (!this?.[CSP_BODY]) throw new TypeError('Illegal invocation'); const o = {}; for (const k of CSP_FIELDS) o[k] = this[k]; return o; }
}
for (const k of CSP_FIELDS) Object.defineProperty(CSPViolationReportBody.prototype, k, { get() { if (!this?.[CSP_BODY]) throw new TypeError('Illegal invocation'); return this[CSP_BODY][k]; }, enumerable: true, configurable: true });
tag(CSPViolationReportBody, 'CSPViolationReportBody');
class ReportingObserver {
  constructor(callback, options = {}) {
    need(1, arguments, "'ReportingObserver'");
    if (typeof callback !== 'function') throw new TypeError("Failed to construct 'ReportingObserver': parameter 1 is not of type 'Function'.");
    const o = isDict(options, "Failed to construct 'ReportingObserver'");
    let types = null;
    if (o.types !== undefined) {
      if (o.types === null || typeof o.types !== 'object' || typeof o.types[Symbol.iterator] !== 'function') throw new TypeError("Failed to construct 'ReportingObserver': Failed to read the 'types' property from 'ReportingObserverOptions': The provided value cannot be converted to a sequence.");
      types = new Set(Array.from(o.types, str));
    }
    hide(this, '_cb', callback); hide(this, '_q', []); hide(this, '_types', types);
    hide(this, '_buffered', !!o.buffered); hide(this, '_replayed', false);
  }
  observe() {
    if (!this?._cb) throw new TypeError('Illegal invocation');
    reportObservers.add(this);
    if (!this._buffered || this._replayed) return;
    this._replayed = true;
    const earlier = [...reportBuffers.values()].flat().sort((a, b) => a[0] - b[0]);
    for (const [, r] of earlier) if (wantsReport(this, r.type)) this._q.push(r);
    if (this._q.length) tellReportSoon();
  }
  disconnect() { if (!this?._cb) throw new TypeError('Illegal invocation'); reportObservers.delete(this); this._q = []; }
  takeRecords() { if (!this?._cb) throw new TypeError('Illegal invocation'); const q = this._q; this._q = []; return q; }
}
tag(ReportingObserver, 'ReportingObserver');
