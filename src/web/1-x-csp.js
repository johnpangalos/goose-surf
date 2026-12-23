// ------------------------------------------ Content-Security-Policy
// The document's policies, what enforces Trusted Types, and the reports of
// what a policy blocked.
const EvalError = G.EvalError;
// A script element's text as the parser or a trusted setter left it.
const SCRIPT_TEXT = $.symbol('script text');
let policies = [];
const addPolicy = (text, report = false) => {
  for (const p of text.split(',')) {
    const d = new Map();
    for (const part of p.split(';')) {
      const [n, ...v] = part.trim().split(/\s+/);
      const name = n && String(n).toLowerCase();
      if (name && !d.has(name)) d.set(name, v);
    }
    if (d.size) { d.text = p.trim(); d.report = report; policies.push(d); }
  }
};
K.policyTexts = () => policies.filter(p => !p.report).map(p => p.text);
K.reportPolicyTexts = () => policies.filter(p => p.report).map(p => p.text);

// A URL as a report shows it.
const reportURL = u => {
  if (!u) return '';
  try {
    const url = new URL(u);
    if (!/^(https?|wss?):$/.test(url.protocol)) return url.protocol.slice(0, -1);
    url.hash = url.username = url.password = '';
    return url.href;
  } catch { return u; }
};
// Where the script that is running is; the prelude is left out of traces.
const sourcePlace = () => {
  const m = /^ *at (?:.*\()?((?:https?|file):[^\s()]*?):(\d+):(\d+)\)?$/m.exec(new Error().stack || '');
  return m ? { sourceFile: reportURL(m[1]), lineNumber: +m[2], columnNumber: +m[3] } : { sourceFile: '', lineNumber: 0, columnNumber: 0 };
};
// One violation: the event, then the report.
const violation = (policy, directive, blockedURL, sample, element) => {
  const init = {
    documentURI: reportURL(K.url), referrer: reportURL(K.referrer), blockedURI: blockedURL,
    violatedDirective: directive, effectiveDirective: directive, originalPolicy: policy.text,
    sample, disposition: policy.report ? 'report' : 'enforce', statusCode: K.status || 0, ...sourcePlace(),
  };
  queueTask(() => {
    const global = K.WorkerGlobalScope ? G : null;
    const target = global || (element && $.isNode(element) && $.connected(element) && docOf(element) === document ? element : document);
    fire(target, new G.SecurityPolicyViolationEvent('securitypolicyviolation', { ...init, bubbles: true, composed: true }));
    const body = Object.create(CSPViolationReportBody.prototype);
    REPORTS.set(body, {
      documentURL: init.documentURI, referrer: init.referrer || null, blockedURL: init.blockedURI || null,
      effectiveDirective: directive, originalPolicy: init.originalPolicy, sourceFile: init.sourceFile || null,
      sample: sample || null, disposition: init.disposition, statusCode: init.statusCode,
      lineNumber: init.lineNumber || null, columnNumber: init.columnNumber || null,
    });
    queueReport('csp-violation', init.documentURI, body);
  });
};

// ----------------------------------------------------------- requests
// The directives that rule a kind of request, the most specific first.
const REQUEST_DIRECTIVES = {
  connect: ['connect-src', 'default-src'],
  img: ['img-src', 'default-src'],
  worker: ['worker-src', 'child-src', 'script-src', 'default-src'],
  frame: ['frame-src', 'child-src', 'default-src'],
};
// May a request of this kind go to the URL? Each policy that says no reports
// it; only an enforced one stops it. After a redirect paths don't count, and
// the report still names the URL first asked for.
const requestAllowed = (kind, url, redirected = undefined) => {
  if (!policies.length) return true;
  let u, from;
  try { u = new URL(redirected ?? url); from = new URL(url); } catch { return true; }
  if (redirected !== undefined) { from.hash = ''; u.hash = ''; if (u.href === from.href) return true; }
  let may = true;
  for (const p of policies) {
    const name = REQUEST_DIRECTIVES[kind].find(x => p.has(x));
    if (!name) continue;
    const list = p.get(name);
    if (name === 'script-src' && list.includes("'strict-dynamic'")) continue;
    if (list.some(s => sourceAllows(s, u, redirected !== undefined))) continue;
    G.console.error(`${p.report ? '[Report Only] ' : ''}Refused to ${kind === 'connect' ? 'connect to' : kind === 'img' ? 'load the image' : kind === 'worker' ? 'create a worker from' : 'frame'} '${url}' because it violates the following Content Security Policy directive: "${name} ${list.join(' ')}".`);
    violation(p, `${kind}-src`, reportURL(url), '', null);
    if (!p.report) may = false;
  }
  return may;
};

// ------------------------------------------------------------ reporting
const REPORTS = new WeakMap(); // reports and their bodies -> their members
const reportMembers = (self, C) => {
  const m = self !== null && typeof self === 'object' && self instanceof C && REPORTS.get(self);
  if (!m) throw new TypeError('Illegal invocation');
  return m;
};
const reportInterface = (name, C, keys) => {
  for (const k of keys) Object.defineProperty(C.prototype, k, { get() { return reportMembers(this, C)[k]; }, configurable: true, enumerable: true });
  return tag(C, name);
};
class ReportBody {
  constructor() { illegal(); }
  toJSON() { return { ...reportMembers(this, ReportBody) }; }
}
tag(ReportBody, 'ReportBody');
class CSPViolationReportBody extends ReportBody {
  toJSON() { return { ...reportMembers(this, CSPViolationReportBody) }; }
}
reportInterface('CSPViolationReportBody', CSPViolationReportBody, ['documentURL', 'referrer', 'blockedURL', 'effectiveDirective', 'originalPolicy', 'sourceFile', 'sample', 'disposition', 'statusCode', 'lineNumber', 'columnNumber']);
class Report {
  constructor() { illegal(); }
  toJSON() { const m = reportMembers(this, Report); return { type: m.type, url: m.url, body: m.body.toJSON() }; }
}
reportInterface('Report', Report, ['type', 'url', 'body']);

const reportObservers = [], reportBuffer = [];
const giveReport = (observer, report) => {
  const s = REPORTS.get(observer);
  if (s.types.length && !s.types.includes(report.type)) return;
  s.queue.push(report);
  if (s.queue.length > 1) return;
  queueTask(() => {
    const list = s.queue.splice(0);
    if (list.length) try { Reflect.apply(s.callback, observer, [list, observer]); } catch (e) { K.report(e); }
  });
};
const queueReport = (type, url, body) => {
  const report = Object.create(Report.prototype);
  REPORTS.set(report, { type, url, body });
  // The buffer keeps the last hundred of each type.
  reportBuffer.push(report);
  if (reportBuffer.filter(r => r.type === type).length > 100) reportBuffer.splice(reportBuffer.findIndex(r => r.type === type), 1);
  for (const o of reportObservers.slice()) giveReport(o, report);
};
const observerState = self => {
  const s = self !== null && typeof self === 'object' && REPORTS.get(self);
  if (!s || !s.callback) throw new TypeError('Illegal invocation');
  return s;
};
class ReportingObserver {
  constructor(callback, options = undefined) {
    need(1, arguments, "'ReportingObserver'");
    if (typeof callback !== 'function') throw new TypeError("Failed to construct 'ReportingObserver': parameter 1 is not of type 'Function'.");
    if (options !== undefined && options !== null && typeof options !== 'object' && typeof options !== 'function') throw new TypeError("Failed to construct 'ReportingObserver': The provided value is not of type 'ReportingObserverOptions'.");
    const buffered = !!options?.buffered;
    const given = options?.types;
    if (given !== undefined && (given === null || typeof given !== 'object' && typeof given !== 'function')) throw new TypeError("Failed to construct 'ReportingObserver': The provided value cannot be converted to a sequence.");
    REPORTS.set(this, { callback, buffered, types: given === undefined ? [] : [...given].map(str), queue: [] });
  }
  observe() {
    const s = observerState(this);
    if (!reportObservers.includes(this)) reportObservers.push(this);
    if (s.buffered) { s.buffered = false; for (const r of reportBuffer) giveReport(this, r); }
  }
  disconnect() {
    observerState(this);
    const i = reportObservers.indexOf(this);
    if (i >= 0) reportObservers.splice(i, 1);
  }
  takeRecords() { return observerState(this).queue.splice(0); }
}
tag(ReportingObserver, 'ReportingObserver');

// ------------------------------------------------------- trusted types
// The values that policies made, shared by the same-origin windows.
const trustedMap = new WeakMap();
const trustedValues = () => treeState.trusted ??= trustedMap;
const trustedData = (v, type) => {
  if (v === null || typeof v !== 'object') return undefined;
  const t = trustedValues().get(v);
  return t && t.type === type ? t.data : undefined;
};
// An argument that is a trusted type or a string, converted as one.
const trustedOrString = v => (v !== null && typeof v === 'object' && trustedValues().has(v) ? v : str(v));
const trustedMethod = { TrustedHTML: 'createHTML', TrustedScript: 'createScript', TrustedScriptURL: 'createScriptURL' };
let defaultPolicy = null; // { object, rules }
const ttEnforced = () => policies.some(p => !p.report && p.get('require-trusted-types-for')?.includes("'script'"));
// The string a sink may take, or null when the policy blocks it.
const trustedOrNull = (type, value, sink) => {
  const data = trustedData(value, type);
  if (data !== undefined) return data;
  const s = str(value);
  if (!ttEnforced()) return s;
  const rule = defaultPolicy?.rules[trustedMethod[type]];
  if (rule) {
    const out = rule(s, type, sink);
    if (out !== null && out !== undefined) return trustedData(out, type) ?? str(out);
  }
  for (const p of policies) {
    if (p.get('require-trusted-types-for')?.includes("'script'")) violation(p, 'require-trusted-types-for', 'trusted-types-sink', `${sink}|${s.slice(0, 40)}`, null);
  }
  return null;
};
const trustedString = (type, value, sink) => {
  const s = trustedOrNull(type, value, sink);
  if (s === null) throw new TypeError(`Failed to set '${sink}': This document requires '${type}' assignment.`);
  return s;
};
const trustedHTML = (v, sink) => trustedString('TrustedHTML', v === null ? '' : v, sink);
// The text a script element is to run, or null. Text put there any other way
// than by the parser or a trusted setter goes past the policy first.
const scriptText = n => {
  const text = $.text(n);
  if (!ttEnforced() || n[SCRIPT_TEXT] === text) return text;
  return trustedOrNull('TrustedScript', text, `${$.ns(n) === 1 ? 'SVG' : 'HTML'}ScriptElement text`);
};
// May a policy of this name be made?
const mayMakePolicy = (name, made) => {
  let may = true;
  for (const p of policies) {
    const list = p.get('trusted-types');
    if (!list) continue;
    if (!list.includes("'none'") || list.length > 1) {
      if ((list.includes('*') || list.includes(name)) && /^[-a-zA-Z0-9=_/@.%#]*$/.test(name) &&
          (list.includes("'allow-duplicates'") || !made.has(name))) continue;
    }
    violation(p, 'trusted-types', 'trusted-types-policy', name.slice(0, 40), null);
    if (!p.report) may = false;
  }
  return may;
};
// What eval and the Function constructors ask the engine to compile. The
// debugger's own evaluations are not held to the policy.
K.codegen = (kind, value, skip) => {
  // The data of a TrustedScript argument to a Function constructor.
  if (kind === 'trusted') return trustedData(value, 'TrustedScript');
  if (kind === 'eval') {
    const data = trustedData(value, 'TrustedScript');
    if (data !== undefined) return data;
    if (typeof value !== 'string') return value;
  }
  if (skip || K.ownCompile || !ttEnforced()) return value;
  if (trustedOrNull('TrustedScript', value, kind) !== value) throw new EvalError(`Refused to evaluate a string as JavaScript: this document requires 'TrustedScript' assignment.`);
  return value;
};
// The prelude compiles what it has to, whatever the page's policy says.
const ownCompile = f => {
  const was = K.ownCompile;
  K.ownCompile = true;
  try { return f(); } finally { K.ownCompile = was; }
};
