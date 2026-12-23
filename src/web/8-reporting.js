// The Reporting API: ReportingObserver, and the reports of CSP violations.
// https://w3c.github.io/reporting/ https://w3c.github.io/webappsec-csp/#reporting
const REPORTING = $.symbol('reporting observer');
const KEPT_REPORTS = 100; // of each type, for buffered observers
const reportObservers = new Set();
let keptReports = [];
let reportingDue = false;
const tellReportObservers = () => {
  reportingDue = false;
  for (const o of [...reportObservers]) {
    const s = o[REPORTING], list = s.queue;
    // An earlier callback can have disconnected this one.
    if (!list.length || !reportObservers.has(o)) continue;
    s.queue = [];
    try { s.call.call(o, list, o); } catch (x) { report(x); }
  }
};
const queueReport = (o, r) => {
  const s = o[REPORTING];
  if (s.types.length && !s.types.includes(r.type)) return;
  s.queue.push(r);
  if (!reportingDue) { reportingDue = true; setTimeout(tellReportObservers, 0); }
};
const publishReport = (type, body) => {
  const r = { type, url: K.url, body };
  keptReports.push(r);
  if (keptReports.filter(x => x.type === type).length > KEPT_REPORTS) keptReports.splice(keptReports.findIndex(x => x.type === type), 1);
  for (const o of reportObservers) queueReport(o, r);
};
class ReportingObserver {
  constructor(callback, options = {}) {
    need(1, arguments, "'ReportingObserver'");
    const what = "Failed to construct 'ReportingObserver'";
    if (typeof callback !== 'function') throw new TypeError(`${what}: parameter 1 is not of type 'Function'.`);
    let { buffered, types } = isDict(options, what);
    if (types === undefined || types === null) types = [];
    else if (typeof types !== 'object' || typeof types[Symbol.iterator] !== 'function') throw new TypeError(`${what}: Failed to read the 'types' property from 'ReportingObserverOptions': The provided value cannot be converted to a sequence.`);
    hide(this, REPORTING, { call: callback, types: Array.from(types, str), buffered: !!buffered, queue: [] });
  }
  observe() {
    const s = this?.[REPORTING];
    if (!s) throw new TypeError('Illegal invocation');
    reportObservers.add(this);
    if (!s.buffered) return;
    s.buffered = false;
    for (const r of keptReports) queueReport(this, r);
  }
  disconnect() { if (!this?.[REPORTING]) throw new TypeError('Illegal invocation'); reportObservers.delete(this); }
  takeRecords() { const s = this?.[REPORTING]; if (!s) throw new TypeError('Illegal invocation'); const q = s.queue; s.queue = []; return q; }
}
tag(ReportingObserver, 'ReportingObserver');

class CSPViolationReportBody {
  constructor() { illegal(); }
}
entryFields(CSPViolationReportBody, ['documentURL', 'referrer', 'blockedURL', 'effectiveDirective', 'originalPolicy', 'sourceFile', 'sample', 'disposition', 'statusCode', 'lineNumber', 'columnNumber']);
Object.defineProperty(CSPViolationReportBody.prototype, 'toJSON', { value: entryToJSON(CSPViolationReportBody), writable: true, enumerable: true, configurable: true });
tag(CSPViolationReportBody, 'CSPViolationReportBody');
// A URL as reports show it: no credentials or fragment, and only the scheme
// of one that isn't HTTP(S).
const reportedURL = url => {
  let u;
  try { u = new URL(url); } catch { return ''; }
  if (!/^https?:$/.test(u.protocol)) return u.protocol.slice(0, -1);
  u.username = u.password = u.hash = '';
  return u.href;
};
// The element n, or a module's import when it is null, broke the policy with
// its URL, or with its own text when there is no URL.
const reportViolation = (n, kind, url, policy) => {
  // The script that is running, else the line of a script the parser read.
  let [file, line, column] = $.thrownAt(undefined, true);
  if (!file && url === undefined && n?.[LINE]) { file = K.url; line = n[LINE]; column = 0; }
  const sourceFile = file ? reportedURL(file) || null : null;
  const body = Object.create(CSPViolationReportBody.prototype);
  hide(body, PERF, {
    documentURL: reportedURL(K.url), referrer: reportedURL(K.referrer),
    blockedURL: url === undefined ? 'inline' : reportedURL(url),
    effectiveDirective: kind + (kind === 'style' || kind === 'script' ? '-src-elem' : '-src'),
    originalPolicy: policy.text, sourceFile, sample: '', disposition: 'enforce',
    // The host doesn't pass on the status of the response, so this is what
    // the navigation's timing entry says. Other schemes have none.
    statusCode: /^https?:/.test(K.url) ? navigationEntry().responseStatus : 0,
    lineNumber: sourceFile && line ? line : null, columnNumber: sourceFile && column ? column : null,
  });
  publishReport('csp-violation', body);
};
