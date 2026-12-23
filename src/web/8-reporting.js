// ------------------------------------------ Reporting API
const REPORT_BODY = $.symbol('report body');
class ReportBody {
  constructor() { illegal(); }
  toJSON() {
    const data = this?.[REPORT_BODY];
    if (!data) throw new TypeError('Illegal invocation');
    return { ...data };
  }
}
tag(ReportBody, 'ReportBody');
class CSPViolationReportBody extends ReportBody {
  constructor() { illegal(); }
}
for (const k of ['documentURL', 'referrer', 'blockedURL', 'effectiveDirective', 'originalPolicy', 'sourceFile', 'sample', 'disposition', 'statusCode', 'lineNumber', 'columnNumber']) {
  Object.defineProperty(CSPViolationReportBody.prototype, k, { get() {
    if (!this?.[REPORT_BODY] || !(this instanceof CSPViolationReportBody)) throw new TypeError('Illegal invocation');
    return this[REPORT_BODY][k];
  }, enumerable: true, configurable: true });
}
tag(CSPViolationReportBody, 'CSPViolationReportBody');

const reportingObservers = new Set();
const reportBuffer = new Map(); // type -> the last 100 reports of it
const wantsReport = (o, r) => !o._types?.length || o._types.includes(r.type);
const deliverReport = (o, r) => {
  if (o._queue.push(r) !== 1) return; // a task is already on its way
  queueTask(() => {
    const reports = o._queue;
    if (!reports.length) return;
    o._queue = [];
    try { o._callback.call(o, reports, o); } catch (e) { report(e); }
  });
};
const queueReport = r => {
  let kept = reportBuffer.get(r.type);
  if (!kept) reportBuffer.set(r.type, kept = []);
  kept.push(r);
  if (kept.length > 100) kept.shift();
  for (const o of reportingObservers) if (wantsReport(o, r)) deliverReport(o, r);
};
class ReportingObserver {
  constructor(callback) {
    need(1, arguments, "'ReportingObserver'");
    const what = "Failed to construct 'ReportingObserver'";
    if (typeof callback !== 'function') throw new TypeError(`${what}: parameter 1 is not of type 'Function'.`);
    const options = isDict(arguments[1], what);
    const buffered = !!options.buffered;
    let types = options.types;
    if (types !== undefined) {
      if (types === null || typeof types !== 'object' || typeof types[Symbol.iterator] !== 'function') throw new TypeError(`${what}: Failed to read the 'types' property from 'ReportingObserverOptions': The provided value cannot be converted to a sequence.`);
      types = Array.from(types, str);
    }
    hide(this, '_callback', callback); hide(this, '_types', types); hide(this, '_buffered', buffered); hide(this, '_queue', []);
  }
  observe() {
    if (!this?._queue) throw new TypeError('Illegal invocation');
    reportingObservers.add(this);
    if (!this._buffered) return;
    this._buffered = false;
    for (const kept of reportBuffer.values()) for (const r of kept) if (wantsReport(this, r)) deliverReport(this, r);
  }
  disconnect() {
    if (!this?._queue) throw new TypeError('Illegal invocation');
    reportingObservers.delete(this);
    this._queue = [];
  }
  takeRecords() {
    if (!this?._queue) throw new TypeError('Illegal invocation');
    const reports = this._queue;
    this._queue = [];
    return reports;
  }
}
tag(ReportingObserver, 'ReportingObserver');

// A URL as reports show it: no credentials or fragment, and only the scheme
// of one that did not come over the network.
const reportURL = url => {
  let u;
  try { u = new URL(url); } catch { return ''; }
  if (!/^(https?|wss?):$/.test(u.protocol)) return u.protocol.slice(0, -1);
  u.username = u.password = u.hash = '';
  return u.href;
};
// `blocked` is a URL, or undefined for inline text.
const reportViolation = (effectiveDirective, originalPolicy, blocked) => {
  const url = reportURL(K.url);
  const body = Object.create(CSPViolationReportBody.prototype);
  hide(body, REPORT_BODY, {
    documentURL: url, referrer: K.referrer ? reportURL(K.referrer) : '',
    blockedURL: blocked === undefined ? 'inline' : reportURL(blocked),
    effectiveDirective, originalPolicy, sourceFile: null, sample: '', disposition: 'enforce',
    statusCode: G.document && /^https?:/.test(K.url) ? navigationEntry().responseStatus : 0,
    lineNumber: null, columnNumber: null,
  });
  queueReport({ type: 'csp-violation', url, body });
};
