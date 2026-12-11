// -------------------------------------------------------------- frames
// Each frame's document lives in another process; here is only its element.
const FRAME = Symbol('frame');
const frames = new Map(); // key -> {el, loading, size}
let frameSeq = 0;
K.frameCount = () => frames.size;
K.frameElements = () => (G.document ? $.query(document, 'iframe,frame', true) : []);
K.frameElement = key => { const f = frames.get(key); return f ? f.el : null; };
K.frameKey = n => (n && n[FRAME] && frames.has(n[FRAME]) ? n[FRAME] : 0);
K.frameWindow = n => { const key = K.frameKey(n); return key ? windowFor(`frame:${key}`, n.src) : null; };
const frameSize = n => { if (!$.rects(n).length) return [0, 0]; const m = $.metrics(n), pad = s => parseFloat($.style(n, 'padding-' + s)) || 0; return [m[0] - pad('left') - pad('right'), m[1] - pad('top') - pad('bottom')]; };
const loadFrame = (n, url, html, o) => {
  let key = K.frameKey(n);
  if (!key) { key = hide(n, FRAME, ++frameSeq); frames.set(key, { el: n, loading: false, size: null }); }
  const f = frames.get(key);
  if (!f.loading) { f.loading = true; K.pending++; }
  const [width, height] = frameSize(n);
  f.size = width + 'x' + height;
  $.post('frame', JSON.stringify({ key, url, html, ...o, name: $.attr(n, 'name') || $.attr(n, 'id') || '', width, height }));
};
// A frame element became connected, or its source changed.
K.frameChanged = n => {
  if (!$.connected(n) || $.root(n) === null) return;
  const html = $.attr(n, 'srcdoc'), src = $.attr(n, 'src');
  let url = 'about:blank';
  try { if (src) url = new URL(src, K.baseURL()).href; } catch {}
  if (url.startsWith('javascript:')) url = 'about:blank';
  loadFrame(n, url, html);
};
K.framesGone = () => {
  for (const [key, f] of frames) if (!$.connected(f.el)) {
    frames.delete(key);
    $.post('frameGone', JSON.stringify({ key }));
    if (f.loading) K.settle();
  }
};
K.frameLoaded = key => {
  const f = frames.get(key);
  if (!f || !f.loading) return;
  f.loading = false;
  fireSimple(f.el, 'load');
  K.settle();
};
// The frame a link or form targets by name; with a URL, also loads it there.
K.frameNamed = (name, url, o) => {
  const n = K.frameElements().find(x => $.attr(x, 'name') === name);
  if (n && url !== undefined) loadFrame(n, url, null, o);
  return n || null;
};
// Nothing more to run for now: tell the host of frames that changed size.
K.settled = () => {
  K.motion();
  for (const [key, f] of frames) {
    const [width, height] = frameSize(f.el), size = width + 'x' + height;
    if (size === f.size) continue;
    f.size = size;
    $.post('frameSize', JSON.stringify({ key, width, height }));
  }
};
const frameBox = n => { const r = $.rect(n), m = $.metrics(n), pad = s => parseFloat($.style(n, 'padding-' + s)) || 0; return { x: r[0] + m[3] + pad('left'), y: r[1] + m[2] + pad('top') }; };
const forHost = {
  frameImage({ key, data }) { const f = frames.get(key); if (!f) return; const i = $.decodeImage(atob(data), f.image === undefined ? -1 : f.image); if (i) { f.image = i[0]; $.showImage(f.el, i[0]); } },
  frameBox({ key }) { const n = K.frameElement(key); return n && frameBox(n); },
  frameAt({ x, y }) { const n = K.hitTest(x, y), key = K.frameKey(n); return key ? { key, ...frameBox(n) } : null; },
  frameReveal({ key }) { const n = K.frameElement(key); if (n) K.reveal(n, { ifNeeded: true, block: 'center', inline: 'center' }); },
};
K.hostCall = ({ name, argument }) => JSON.stringify(forHost[name](argument) ?? null);
// This document is in a frame.
K.enterFrame = f => {
  K.inFrame = true;
  G.name = f.name;
  expose('parent', windowFor('parent', ''));
  expose('top', windowFor('top', ''));
};

// ------------------------------------------------------------- workers
const workers = new Map();
let workerSeq = 0;
class Worker extends EventTarget {
  constructor(u, o = {}) {
    super();
    const url = new URL(str(u), K.baseURL()), id = ++workerSeq;
    if (url.protocol === 'blob:' && !blobs.has(url.href)) fail('SecurityError', `Script at '${url.href}' cannot be accessed.`);
    if (!/^(blob|data):$/.test(url.protocol) && url.origin !== G.location.origin) fail('SecurityError', `Failed to construct 'Worker': Script at '${url.href}' cannot be accessed from origin '${G.location.origin}'.`);
    hide(this, '_id', id);
    workers.set(id, this);
    const data = url.protocol === 'data:' ? dataURL(url.href) : null;
    $.post('worker', JSON.stringify({ id, url: url.href, text: data ? unutf8(data.body) : url.protocol === 'blob:' ? unutf8(blobs.get(url.href)._d) : null, name: str(o.name || ''), module: o.type === 'module' }));
  }
  postMessage(message, options) { need(1, arguments, "'postMessage' on 'Worker'"); const data = wire(serialize(message, transferOf(options), "'postMessage' on 'Worker'")); if (workers.has(this._id)) $.post('workerMessage', JSON.stringify({ id: this._id, data })); }
  terminate() { if (workers.delete(this._id)) $.post('workerGone', JSON.stringify({ id: this._id })); }
}
onHandlers(Worker.prototype, ['message', 'messageerror', 'error']);
tag(Worker, 'Worker');
K.workerEvent = m => {
  const w = workers.get(m.id);
  if (!w) return;
  if (m.type === 'message') deliver(w, unwire(m.data));
  else fire(w, new ErrorEvent('error', { message: m.message, cancelable: true }));
};
// This global is a worker's.
K.enterWorker = o => {
  const name = o.worker.name;
  for (const k of ['document', 'window', 'parent', 'top', 'frames', 'alert', 'confirm', 'prompt', 'open', 'localStorage', 'sessionStorage', 'history', 'Worker', 'Window', 'Image', 'opener', 'frameElement', 'getComputedStyle', 'matchMedia', 'scrollTo', 'scrollBy', 'visualViewport', 'screen']) delete G[k];
  for (const k of Object.getOwnPropertyNames(G)) if (/^(HTML|SVG|CSSStyle)|^(Element|Document|DocumentFragment|Node|Text|Comment|Attr|ShadowRoot|NodeList|MutationObserver|DOMParser|Range|Selection)$/.test(k)) delete G[k];
  class WorkerGlobalScope extends EventTarget {}
  class DedicatedWorkerGlobalScope extends WorkerGlobalScope {}
  tag(WorkerGlobalScope, 'WorkerGlobalScope'); tag(DedicatedWorkerGlobalScope, 'DedicatedWorkerGlobalScope');
  onHandlers(WorkerGlobalScope.prototype, ['error', 'unhandledrejection', 'rejectionhandled']);
  onHandlers(DedicatedWorkerGlobalScope.prototype, ['message', 'messageerror']);
  Object.setPrototypeOf(G, DedicatedWorkerGlobalScope.prototype);
  const url = K.url, here = {};
  for (const k of ['href', 'origin', 'protocol', 'host', 'hostname', 'port', 'pathname', 'search', 'hash']) here[k] = k === 'origin' ? o.origin : new URL(url)[k];
  Object.defineProperty(G, 'location', { value: Object.freeze(Object.assign(here, { toString() { return url; } })), configurable: true });
  Object.defineProperty(G, 'origin', { value: o.origin, configurable: true });
  if (!/^https?:/.test(url)) K.base = o.origin;
  expose('name', name);
  expose('postMessage', function postMessage(message, options) { need(1, arguments, "'postMessage' on 'DedicatedWorkerGlobalScope'"); $.post('workerSays', JSON.stringify({ data: wire(serialize(message, transferOf(options), "'postMessage' on 'Worker'")) })); });
  expose('close', () => { K.workerClosing = true; $.post('close', '{}'); });
  expose('importScripts', (...list) => {
    const urls = list.map(u => { try { return new URL(str(u), K.baseURL()).href; } catch { fail('SyntaxError', `Failed to execute 'importScripts' on 'WorkerGlobalScope': The URL '${u}' is invalid.`); } });
    for (const url of urls) {
      const bad = () => fail('NetworkError', `Failed to execute 'importScripts' on 'WorkerGlobalScope': The script at '${url}' failed to load.`);
      let r;
      if (url.startsWith('data:')) r = dataURL(url); else if (url.startsWith('blob:')) r = blobResponse(url, 'GET'); else r = K.ask('load', { kind: 'worker', url });
      if (!r || r.error || r.status >= 300) bad();
      $.run(/^(data|blob):/.test(url) ? unbom(r.body) : r.body);
    }
  });
};
// What arrives before the script has run waits for it.
let unheard = [];
K.workerMessage = data => { if (unheard) unheard.push(data); else if (!K.workerClosing) deliver(G, unwire(data)); };
const listening = () => { const l = unheard; unheard = null; l.forEach(data => setTimeout(() => K.workerMessage(data), 0)); };
K.workerRun = async ({ text, module }) => {
  try { if (module) { const m = inlineModule(text); await loadGraph(m); await runModule(m); } else $.run(text); } catch (f) { report(f && f.e ? f.e : f); }
  listening();
};
