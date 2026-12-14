// ------------------------------------------------- tools a page offers
// document.modelContext: what a page, or a form of its, can do for an agent.
const TOOLS = $.symbol('tools'), TOOL = $.symbol('tool');
const anyJSON = (v, what) => {
  if (v === undefined) return null;
  if (v === null || (typeof v !== 'object' && typeof v !== 'function')) throw new TypeError(`${what} is not an object.`);
  const text = JSON.stringify(v);
  if (text === undefined) throw new TypeError(`${what} cannot be written as JSON.`);
  return text;
};
const toolOrigin = u => {
  let x;
  try { x = new URL(u); } catch { x = null; }
  if (!x || !(x.protocol === 'https:' || x.protocol === 'wss:' || (/^(http|ws):$/.test(x.protocol) && /^(localhost|127\.\d+\.\d+\.\d+|\[::1\]|.*\.localhost)$/.test(x.hostname)))) fail('SecurityError', `The origin '${u}' is not potentially trustworthy.`);
  return x.origin;
};
class ModelContext extends EventTarget {
  constructor() { illegal(); }
  async registerTool(tool) {
    const options = arguments[1];
    need(1, arguments, "'registerTool' on 'ModelContext'");
    const c = this[TOOLS];
    if (tool === null || (typeof tool !== 'object' && typeof tool !== 'function')) throw new TypeError("The provided value is not of type 'ModelContextTool'.");
    const member = k => { const v = tool[k]; if (v === undefined) throw new TypeError(`Failed to read the '${k}' property from 'ModelContextTool': Required member is undefined.`); return v; };
    let notes = tool.annotations;
    if (notes !== undefined) { if (notes !== null && typeof notes !== 'object') throw new TypeError("The 'annotations' member is not an object."); notes = { readOnlyHint: !!notes?.readOnlyHint, untrustedContentHint: !!notes?.untrustedContentHint, consequentialHint: !!notes?.consequentialHint, debugging: !!notes?.debugging }; }
    const description = str(member('description')), execute = member('execute'), input = tool.inputSchema, name = str(member('name')), output = tool.outputSchema, title = tool.title === undefined ? '' : str(tool.title).toWellFormed();
    if (typeof execute !== 'function') throw new TypeError("The 'execute' member is not a function.");
    const signal = options?.signal, exposed = options?.exposedTo === undefined ? [] : [...options.exposedTo].map(o => str(o).toWellFormed());
    if (signal !== undefined && !(signal && signal[AB])) throw new TypeError("The 'signal' member is not of type 'AbortSignal'.");
    const rec = { name, title, description, input: anyJSON(input, 'The input schema'), output: anyJSON(output, 'The output schema'), notes: notes || null, execute, form: null };
    toolsAlive(c);
    if (signal && signal.aborted) throw signal.reason;
    if (!description || !/^[\w.-]{1,128}$/.test(name)) fail('InvalidStateError', `'${name}' is not a valid tool name, or has no description.`);
    dropForms(c);
    if (c.tools.has(name)) fail('InvalidStateError', `A tool named '${name}' is already registered.`);
    exposed.forEach(toolOrigin);
    c.tools.set(name, rec);
    await new Promise((done, no) => {
      if (signal) onAbort(signal, () => { if (c.tools.get(name) === rec) { c.tools.delete(name); toolsChanged(c); } no(signal.reason); });
      queueTask(() => { if (c.tools.get(name) === rec) fireSimple(this, 'toolchange'); done(); });
    });
  }
  async getTools() {
    const options = arguments[0];
    const c = this[TOOLS];
    if (options !== undefined && options !== null && options.fromOrigins !== undefined) [...options.fromOrigins].forEach(o => toolOrigin(str(o)));
    toolsAlive(c);
    dropForms(c);
    return [...c.tools.values()].sort((a, b) => (a.name < b.name ? -1 : 1)).map(rec => { const t = Object.create(Tool.prototype); hide(t, TOOL, { rec, context: c, input: null, output: null, notes: rec.notes && { ...rec.notes }, origin: K.originHere() }); return t; });
  }
  async executeTool(tool) {
    const inputObject = arguments[1], options = arguments[2];
    need(1, arguments, "'executeTool' on 'ModelContext'");
    const of = tool !== null && typeof tool === 'object' ? tool[TOOL] : null;
    if (!of) throw new TypeError("Failed to execute 'executeTool' on 'ModelContext': parameter 1 is not of type 'Tool'.");
    const text = inputObject === undefined ? '{}' : anyJSON(inputObject, 'The input'), signal = options?.signal;
    if (signal !== undefined && !(signal && signal[AB])) throw new TypeError("The 'signal' member is not of type 'AbortSignal'.");
    toolsAlive(this[TOOLS]);
    if (signal && signal.aborted) throw signal.reason;
    const c = of.context, { rec } = of, own = newSignal();
    return new Promise((done, no) => {
      let over = false, cancel = null;
      const stop = () => {
        if (!cancel) return;
        cancel();
        abortSignal(own, new DOMException('The tool was cancelled.', 'AbortError'));
        fire(c.self, new ToolCancelEvent('toolcancel', { toolName: rec.name }));
      };
      if (signal) onAbort(signal, () => { if (over) return; over = true; no(signal.reason); queueTask(stop); });
      const bad = () => { if (over) return; over = true; no(new DOMException('The tool failed.', 'OperationError')); };
      const good = v => {
        if (over) return;
        let s;
        try { s = v !== null && typeof v === 'object' ? JSON.stringify(v) : `${v}`; } catch { bad(); return; }
        if (s === undefined) { bad(); return; }
        over = true;
        done(options?.[TOOL] && v !== null && typeof v === 'object' ? JSON.parse(s) : s);
      };
      queueTask(() => {
        if (c.tools.get(rec.name) !== rec) { bad(); return; }
        const started = () => fire(c.self, new ToolActivatedEvent('toolactivated', { toolName: rec.name }));
        try {
          if (rec.form) cancel = runForm(rec, JSON.parse(text), started, good, bad);
          else { cancel = () => {}; let v; try { v = rec.execute.call(undefined, JSON.parse(text), { signal: own }); } finally { if (!over || !signal || !signal.aborted) started(); } Promise.resolve(v).then(good, bad); }
        } catch { bad(); }
        if (over && signal && signal.aborted && rec.form) stop();
      });
    });
  }
}
tag(ModelContext, 'ModelContext');
onHandlers(ModelContext.prototype, ['toolchange', 'toolactivated', 'toolcancel']);
for (const k of ['ontoolchange', 'ontoolactivated', 'ontoolcancel']) { const d = Object.getOwnPropertyDescriptor(ModelContext.prototype, k), mine = o => { if (!o || !o[TOOLS]) throw new TypeError('Illegal invocation'); return o; }; Object.defineProperty(ModelContext.prototype, k, { ...Object.getOwnPropertyDescriptor({ get [k]() { return d.get.call(mine(this)); }, set [k](v) { d.set.call(mine(this), v); } }, k), enumerable: true, configurable: true }); }
class Tool {
  constructor() { illegal(); }
  get name() { return this[TOOL].rec.name; } get title() { return this[TOOL].rec.title; } get description() { return this[TOOL].rec.description; }
  get inputSchema() { const t = this[TOOL]; return t.rec.input === null ? null : t.input || (t.input = JSON.parse(t.rec.input)); }
  get outputSchema() { const t = this[TOOL]; return t.rec.output === null ? null : t.output || (t.output = JSON.parse(t.rec.output)); }
  get source() { return this[TOOL].rec && G; } get origin() { return this[TOOL].origin; } get annotations() { return this[TOOL].notes; }
}
tag(Tool, 'Tool');
const ToolActivatedEvent = subEvent('ToolActivatedEvent', Event, { toolName: '' }), ToolCancelEvent = subEvent('ToolCancelEvent', Event, { toolName: '' });
const toolsAlive = c => { if (K.left || docInfo(c.doc)) fail('InvalidStateError', 'The document is not active.'); };
const toolsChanged = c => { c.moved = true; lookLater(c); };
// Takes up what changed among the forms, and says so, in a task.
const lookLater = c => { if (c.told) return; c.told = true; queueTask(() => { c.told = false; refreshTools(c); if (c.moved) { c.moved = false; fireSimple(c.self, 'toolchange'); } }); };
K.batchForms = observer => {
  const c = document[TOOLS]?.[TOOLS];
  if (!c || c.watch !== observer) return false;
  lookLater(c);
  return true;
};
const toolForms = c => new Set($.query(c.doc, 'form[toolname][tooldescription]', true).filter(f => $.attr(f, 'toolname') && $.attr(f, 'tooldescription')));
// Forms that are gone are no tools from then on.
const dropForms = c => {
  if (docInfo(c.doc)) return null;
  const forms = toolForms(c);
  for (const [name, r] of c.tools) if (r.form && (!forms.has(r.form) || $.attr(r.form, 'toolname') !== name)) { c.tools.delete(name); toolsChanged(c); }
  return forms;
};
// Forms with the right attributes are tools too.
const formSchema = f => {
  const properties = {}, required = [];
  for (const el of formControls(f)) {
    const n = $.attr(el, 'name'), k = $.name(el), t = el.type;
    if (!n || $.disabled(el) || (k === 'input' && ['hidden', 'submit', 'reset', 'button', 'image', 'file', 'password'].includes(t)) || !['input', 'select', 'textarea'].includes(k)) continue;
    const says = $.attr(el, 'toolparamdescription') || (el.labels && el.labels[0] ? $.text(el.labels[0]).trim() : '');
    const p = properties[n] || (properties[n] = {});
    const choice = (v, title) => ({ const: v, title });
    if (t === 'radio') { p.type = 'string'; (p.enum = p.enum || []).push(el.value); (p.oneOf = p.oneOf || []).push(choice(el.value, el.labels && el.labels[0] ? $.text(el.labels[0]).trim() : el.value)); }
    else if (k === 'select') { const all = optionsOf(el), o = { type: 'string', enum: all.map(x => x.value), oneOf: all.map(x => choice(x.value, x.text)) }; if (el.multiple) { p.type = 'array'; p.items = o; p.uniqueItems = true; } else Object.assign(p, o); }
    else p.type = t === 'checkbox' ? 'boolean' : t === 'number' || t === 'range' ? 'number' : 'string';
    if (says) p.description = says;
    if ($.attr(el, 'required') !== null && !required.includes(n)) required.push(n);
  }
  return JSON.stringify({ type: 'object', properties, required });
};
const refreshTools = c => {
  for (const r of c.watch.takeRecords()) { const f = $.kind(r.target) === 1 ? r.target.closest('form') : null; if (f) c.refused.delete(f); }
  const forms = dropForms(c);
  if (!forms) return;
  for (const f of forms) {
    const name = $.attr(f, 'toolname'), rec = { name, title: $.attr(f, 'tooltitle') || '', description: $.attr(f, 'tooldescription'), input: formSchema(f), output: null, notes: null, execute: null, form: f, auto: $.attr(f, 'toolautosubmit') !== null };
    const old = c.tools.get(name);
    if (old && old.form === f) { for (const k of ['title', 'description', 'input', 'auto']) if (old[k] !== rec[k]) { old[k] = rec[k]; c.moved = true; } }
    else if (old) c.refused.add(f);
    else if (!c.refused.has(f)) { c.tools.set(name, rec); c.moved = true; }
  }
};
const TOOL_ACTIVE = 128;
const running = new Map(); // form -> the run it is in
const runForm = (rec, input, started, good, bad) => {
  const f = rec.form, button = formControls(f).find(b => isSubmitButton(b) && !$.disabled(b)) || null;
  const marked = [f, button].filter(Boolean);
  for (const [name, v] of Object.entries(input)) fillField(f, name, v);
  for (const n of marked) $.setState(n, $.state(n) | TOOL_ACTIVE);
  const end = () => { running.delete(f); for (const n of marked) $.setState(n, $.state(n) & ~TOOL_ACTIVE); };
  const run = { response: null, sent: false };
  run.settle = () => { end(); if (run.response) Promise.resolve(run.response).then(good, bad); else if (run.sent) good(''); else bad(); };
  running.set(f, run);
  started();
  if (rec.auto && running.get(f) === run) { K.requestSubmit(f, button); if (running.get(f) === run) { end(); bad(); } }
  return end;
};
const fillField = (f, name, v) => {
  const els = formControls(f).filter(e => $.attr(e, 'name') === name);
  const said = e => { fireSimple(e, 'input', true); fireSimple(e, 'change', true); };
  for (const e of els) {
    const k = $.name(e), t = e.type;
    if (t === 'radio') { const on = e.value === str(v); if (on !== e.checked) { e.checked = on; if (on) said(e); } }
    else if (t === 'checkbox') { const on = Array.isArray(v) ? v.map(str).includes(e.value) : !!v; if (on !== e.checked) { e.checked = on; said(e); } }
    else if (k === 'select') { const want = (Array.isArray(v) ? v : [v]).map(str); let moved = false; for (const o of optionsOf(e)) { const on = want.includes(o.value); if (o.selected !== on && (on || e.multiple)) { o.selected = on; moved = true; } } if (moved) said(e); }
    else if (k === 'input' || k === 'textarea') { const s = str(v); if (e.value !== s) { e.value = s; said(e); } }
  }
};
K.formSent = f => { const r = running.get(f); if (r) r.sent = true; };
K.formAnswered = (f, p) => { const r = running.get(f); if (!r) fail('InvalidStateError', 'The form is not being submitted by a tool.'); r.response = p; };
K.formRuns = f => running.get(f) || null;
mixin(Document, { get modelContext() {
  if (!$.isNode(this)) throw new TypeError('Illegal invocation');
  let m = this[TOOLS];
  if (!m) {
    m = Object.create(ModelContext.prototype);
    const c = { self: m, doc: this, tools: new Map(), refused: new WeakSet(), told: false, moved: false };
    hide(m, TOOLS, c);
    hide(this, TOOLS, m);
    c.watch = new MutationObserver(list => { for (const r of list) { const f = $.kind(r.target) === 1 ? r.target.closest('form') : null; if (f) c.refused.delete(f); } lookLater(c); });
    c.watch.observe(this, { subtree: true, childList: true, attributes: true });
    if (!docInfo(this)) lookLater(c);
  }
  return m;
} });
const wasInsecure = K.insecure;
K.insecure = () => { wasInsecure(); for (const k of ['ModelContext', 'Tool', 'ToolActivatedEvent', 'ToolCancelEvent']) delete G[k]; if (G.Document) delete G.Document.prototype.modelContext; };

// CDP uses the same registration, form validation and cancellation paths
// as document.modelContext. Only start observing when a client subscribes.
let watchedContext;
const toolCalls = new Map();
const toolSnapshot = () => {
  const c = watchedContext[TOOLS];
  refreshTools(c);
  return [...c.tools.values()].map(r => ({
    name:r.name, description:r.description,
    ...(r.input && {inputSchema:JSON.parse(r.input)}),
    ...(r.notes && {annotations:r.notes}),
    ...(r.form && {backendNodeId:$.backendId(r.form)})
  }));
};
const reportTools = () => $.post('tools',JSON.stringify(toolSnapshot()));
forHost.watchTools = enabled => {
  const context = enabled && document.modelContext;
  if (watchedContext !== context) {
    if (watchedContext) watchedContext.removeEventListener('toolchange',reportTools);
    watchedContext = context;
    if (context) context.addEventListener('toolchange',reportTools);
  }
  return context ? toolSnapshot() : [];
};
forHost.cancelTool = id => toolCalls.get(id)?.abort();
forHost.invokeTool = ({invocationId,toolName,input}) => {
  const controller = new AbortController();
  toolCalls.set(invocationId,controller);
  const finish = result => {
    toolCalls.delete(invocationId);
    $.post('toolResult',JSON.stringify({invocationId,...result}));
  };
  (async () => {
    const context = document.modelContext;
    if (!context) throw Error('ModelContext unavailable');
    refreshTools(context[TOOLS]);
    const tool = (await context.getTools()).find(t => t.name === toolName);
    if (!tool) throw Error('No such tool: ' + toolName);
    const output = await context.executeTool(tool,input,{signal:controller.signal,[TOOL]:true});
    finish({status:'Completed',output});
  })().catch(e => finish({status:'Error',errorText:String(e)}));
};
