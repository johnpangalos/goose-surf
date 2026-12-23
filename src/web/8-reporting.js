// ------------------------------------------------------------ Reporting API
const REPORT_BODY = $.symbol('report body'), REPORTING = $.symbol('reporting observer');
const CSP_FIELDS = ['documentURL', 'referrer', 'blockedURL', 'effectiveDirective', 'originalPolicy', 'sourceFile', 'sample', 'disposition', 'statusCode', 'lineNumber', 'columnNumber'];
const bodyData = o => { const d = o?.[REPORT_BODY]; if (!d) throw new TypeError('Illegal invocation'); return d; };
class ReportBody {
  constructor() { illegal(); }
  toJSON() { return { ...bodyData(this) }; }
}
tag(ReportBody, 'ReportBody');
class CSPViolationReportBody extends ReportBody {
  constructor() { illegal(); }
  toJSON() { return { ...bodyData(this) }; }
}
getters(CSPViolationReportBody.prototype, Object.fromEntries(CSP_FIELDS.map(k => [k, function () { return bodyData(this)[k]; }])));
tag(CSPViolationReportBody, 'CSPViolationReportBody');

const reportingObservers = new Set();
const reportBuffer = new Map(); // type -> the last 100 reports of it, oldest first
let reportSeq = 0;
const reportOrder = new WeakMap();
const takesType = (o, type) => !o.types?.length || o.types.includes(type);
const tellReporting = o => {
  o.due = false;
  if (!o.queue.length) return;
  const reports = o.queue.splice(0);
  try { o.callback.call(o.self, reports, o.self); } catch (e) { report(e); }
};
const queueReport = (o, r) => {
  o.queue.push(r);
  if (!o.due) { o.due = true; queueTask(() => tellReporting(o)); }
};
const makeReport = (type, url, body) => {
  const r = { type, url, body };
  reportOrder.set(r, ++reportSeq);
  let kept = reportBuffer.get(type);
  if (!kept) reportBuffer.set(type, kept = []);
  kept.push(r);
  if (kept.length > 100) kept.shift();
  for (const o of reportingObservers) if (takesType(o, type)) queueReport(o, r);
};
const observerState = o => { const s = o?.[REPORTING]; if (!s) throw new TypeError('Illegal invocation'); return s; };
class ReportingObserver {
  constructor(callback, options = undefined) {
    need(1, arguments, "'ReportingObserver'");
    const what = "Failed to construct 'ReportingObserver'";
    if (typeof callback !== 'function') throw new TypeError(`${what}: parameter 1 is not of type 'Function'.`);
    let { buffered, types } = isDict(options, what);
    buffered = !!buffered;
    if (types !== undefined) {
      if (types === null || typeof types !== 'object' || typeof types[Symbol.iterator] !== 'function') throw new TypeError(`${what}: Failed to read the 'types' property from 'ReportingObserverOptions': The provided value cannot be converted to a sequence.`);
      types = Array.from(types, str);
    }
    hide(this, REPORTING, { self: this, callback, types, buffered, queue: [], due: false });
  }
  observe() {
    const s = observerState(this);
    reportingObservers.add(s);
    if (!s.buffered) return;
    s.buffered = false;
    const old = [];
    for (const [type, kept] of reportBuffer) if (takesType(s, type)) old.push(...kept);
    for (const r of old.sort((a, b) => reportOrder.get(a) - reportOrder.get(b))) queueReport(s, r);
  }
  disconnect() { const s = observerState(this); reportingObservers.delete(s); s.queue.length = 0; }
  takeRecords() { return observerState(this).queue.splice(0); }
}
tag(ReportingObserver, 'ReportingObserver');

// URLs in reports lose their fragment and credentials; other than HTTP(S)
// ones are cut to the scheme.
const reportURL = url => {
  if (!url) return '';
  let u;
  try { u = new URL(url); } catch { return ''; }
  if (!/^https?:$/.test(u.protocol)) return u.protocol.slice(0, -1);
  u.username = u.password = u.hash = '';
  return u.href;
};
// A Content-Security-Policy refused a load (url) or inline text (no url).
const reportViolation = (policy, kind, url) => {
  const documentURL = reportURL(K.url);
  const body = Object.create(CSPViolationReportBody.prototype);
  hide(body, REPORT_BODY, {
    documentURL, referrer: reportURL(K.referrer),
    blockedURL: url === undefined ? 'inline' : reportURL(url),
    effectiveDirective: kind === 'script' || kind === 'style' ? `${kind}-src-elem` : `${kind}-src`,
    originalPolicy: policy.text, sourceFile: null, sample: '', disposition: 'enforce',
    // The host does not pass on the response's status: like the navigation
    // timing entry, take an HTTP document to have loaded with 200.
    statusCode: /^https?:/i.test(K.url) ? 200 : 0,
    lineNumber: null, columnNumber: null,
  });
  makeReport('csp-violation', documentURL, body);
};
