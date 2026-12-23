// ------------------------------------------------------------ Reporting API
const REPORT_BODY = $.symbol('report body');
class ReportBody {
  constructor() { illegal(); }
  toJSON() { if (!this?.[REPORT_BODY]) throw new TypeError('Illegal invocation'); return { ...this[REPORT_BODY] }; }
}
tag(ReportBody, 'ReportBody');
class CSPViolationReportBody extends ReportBody {
  constructor() { illegal(); }
}
for (const k of ['documentURL', 'referrer', 'blockedURL', 'effectiveDirective', 'originalPolicy', 'sourceFile', 'sample', 'disposition', 'statusCode', 'lineNumber', 'columnNumber']) {
  Object.defineProperty(CSPViolationReportBody.prototype, k, { get() { if (!this?.[REPORT_BODY]) throw new TypeError('Illegal invocation'); return this[REPORT_BODY][k]; }, enumerable: true, configurable: true });
}
tag(CSPViolationReportBody, 'CSPViolationReportBody');

const REPORTS_KEPT = 100; // of each type, for observers that come later
const reportBuffer = new Map(), reportingObservers = new Set();
let reportsDue = false;
const tellReportingObservers = () => {
  reportsDue = false;
  for (const o of [...reportingObservers]) {
    const list = o._q;
    o._q = [];
    if (!list.length) continue;
    try { o._cb.call(o, list, o); } catch (x) { report(x); }
  }
};
const queueReport = (o, r) => {
  if (o._types && !o._types.includes(r.type)) return;
  o._q.push({ type: r.type, url: r.url, body: r.body });
  if (!reportsDue) { reportsDue = true; queueTask(tellReportingObservers); }
};
const generateReport = (type, url, body) => {
  const r = { type, url, body };
  let kept = reportBuffer.get(type);
  if (!kept) reportBuffer.set(type, kept = []);
  kept.push(r);
  if (kept.length > REPORTS_KEPT) kept.shift();
  for (const o of reportingObservers) queueReport(o, r);
};
class ReportingObserver {
  constructor(callback, options = {}) {
    need(1, arguments, "'ReportingObserver'");
    if (typeof callback !== 'function') throw new TypeError("Failed to construct 'ReportingObserver': parameter 1 is not of type 'Function'.");
    const what = "Failed to construct 'ReportingObserver'", o = isDict(options, what) ?? {};
    const buffered = !!o.buffered;
    let types = o.types;
    if (types !== undefined) {
      if (types === null || typeof types !== 'object' || typeof types[Symbol.iterator] !== 'function') throw new TypeError(`${what}: Failed to read the 'types' property from 'ReportingObserverOptions': The provided value cannot be converted to a sequence.`);
      types = Array.from(types, str);
    }
    // An empty list asks for every type, as a missing one does.
    hide(this, '_cb', callback); hide(this, '_q', []); hide(this, '_types', types?.length ? types : null); hide(this, '_buffered', buffered);
  }
  observe() {
    if (!this?._q) throw new TypeError('Illegal invocation');
    reportingObservers.add(this);
    if (!this._buffered) return;
    this._buffered = false;
    for (const kept of reportBuffer.values()) for (const r of kept) queueReport(this, r);
  }
  disconnect() { if (!this?._q) throw new TypeError('Illegal invocation'); reportingObservers.delete(this); this._q = []; }
  takeRecords() { if (!this?._q) throw new TypeError('Illegal invocation'); const q = this._q; this._q = []; return q; }
}
tag(ReportingObserver, 'ReportingObserver');

// A URL as reports carry it: no credentials or fragment, and only the
// scheme of one that is not fetched over the network.
const reportedURL = url => {
  let u;
  try { u = new URL(url); } catch { return ''; }
  if (!/^(https?|wss?):$/.test(u.protocol)) return u.protocol.slice(0, -1);
  u.username = ''; u.password = ''; u.hash = '';
  return u.href;
};
// One policy refused a load, or with no URL an inline script or style.
const reportViolation = (kind, url, directive, policy) => {
  const documentURL = reportedURL(K.url);
  // The navigation timing entry is where the document's status is kept.
  const status = /^https?:/i.test(K.url) ? picked(allEntries(), undefined, 'navigation')[0]?.responseStatus ?? 0 : 0;
  const body = Object.create(CSPViolationReportBody.prototype);
  hide(body, REPORT_BODY, {
    documentURL, referrer: K.referrer ? reportedURL(K.referrer) : '', blockedURL: url === undefined ? 'inline' : reportedURL(url),
    effectiveDirective: directive, originalPolicy: policy, sourceFile: null, sample: '', disposition: 'enforce',
    statusCode: status, lineNumber: null, columnNumber: null,
  });
  generateReport('csp-violation', documentURL, body);
};
