// --------------------------------------------------------------- abort
const ALGOS = $.symbol('abort algorithms'), AB = $.symbol('abort');
const isAbortSignal = signal => !!signal && Object.prototype.hasOwnProperty.call(signal, ALGOS);
const newSignal = (proto = AbortSignal.prototype) => { const s = Object.create(proto); hide(s, AB, { aborted: false, reason: undefined, sources: [], dependents: [], dependent: false }); hide(s, ALGOS, new Set()); return s; };
const abortReason = r => (r === undefined ? new DOMException('signal is aborted without reason', 'AbortError') : r);
const abortSignal = (s, reason) => {
  if (s[AB].aborted) return;
  s[AB].aborted = true;
  s[AB].reason = abortReason(reason);
  const all = [s], deps = s[AB].dependents;
  for (let i = 0; i < deps.length; i++) { const d = deps[i]; if (!d[AB].aborted) { d[AB].aborted = true; d[AB].reason = s[AB].reason; all.push(d); } }
  for (let i = 0; i < all.length; i++) {
    const x = all[i], l = [];
    x[ALGOS].forEach(f => l.push(f));
    x[ALGOS].clear();
    for (let j = 0; j < l.length; j++) l[j]();
    fireSimple(x, 'abort');
  }
};
// A signal that aborts with any of the others.
const anySignal = list => {
  const r = newSignal();
  for (const s of list) if (s[AB].aborted) { r[AB].aborted = true; r[AB].reason = s[AB].reason; return r; }
  r[AB].dependent = true;
  for (const s of list) for (const src of s[AB].dependent ? s[AB].sources : [s]) if (!r[AB].sources.includes(src)) { r[AB].sources.push(src); src[AB].dependents.push(r); }
  return r;
};
const signalOf = s => { if (!isAbortSignal(s)) throw new TypeError('Illegal invocation'); return s[AB]; };
class AbortSignal extends EventTarget {
  constructor() { illegal(); }
  get aborted() { return signalOf(this).aborted; }
  get reason() { return signalOf(this).reason; }
  throwIfAborted() { if (signalOf(this).aborted) throw this[AB].reason; }
  static abort(reason = undefined) { const s = newSignal(); s[AB].aborted = true; s[AB].reason = abortReason(reason); return s; }
  static timeout(milliseconds) {
    need(1, arguments, "'timeout' on 'AbortSignal'");
    const ms = Number(milliseconds);
    if (!Number.isFinite(ms) || ms < 0 || ms > Number.MAX_SAFE_INTEGER) throw new TypeError("Failed to execute 'timeout' on 'AbortSignal': Value is outside the 'unsigned long long' value range.");
    const s = newSignal();
    setTimeout(() => abortSignal(s, new DOMException('signal timed out', 'TimeoutError')), Math.trunc(ms));
    return s;
  }
  static any(signals) {
    need(1, arguments, "'any' on 'AbortSignal'");
    const list = [...signals];
    for (const s of list) if (!isAbortSignal(s)) throw new TypeError("Failed to execute 'any' on 'AbortSignal': Failed to convert value to 'AbortSignal'.");
    return anySignal(list);
  }
}
for (const k of ['abort', 'timeout', 'any']) Object.defineProperty(AbortSignal, k, { enumerable: true });
onHandlers(AbortSignal.prototype, ['abort']);
tag(AbortSignal, 'AbortSignal');
class AbortController {
  constructor() { hide(this, AB, newSignal()); }
  get signal() { if (!this[AB] || !this[AB][AB]) throw new TypeError('Illegal invocation'); return this[AB]; }
  abort(reason = undefined) { abortSignal(this.signal, reason); }
}
tag(AbortController, 'AbortController');

// ------------------------------------------------------------- headers
const TOKEN = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
const byteString = v => { v = usvOrThrow(v); if (/[^\0-\xff]/.test(v)) throw new TypeError('Cannot convert argument to a ByteString because it has a character with a value greater than 255.'); return v; };
const usvOrThrow = v => { if (typeof v === 'symbol') throw new TypeError('Cannot convert a Symbol value to a string'); return String(v); };
const trimHTTP = v => {
  const n = v.length;
  if (n === 0) return v;
  let s = 0, e = n;
  while (s < e) { const c = v.charCodeAt(s); if (c === 32 || c === 9 || c === 10 || c === 13) s++; else break; }
  while (e > s) { const c = v.charCodeAt(e - 1); if (c === 32 || c === 9 || c === 10 || c === 13) e--; else break; }
  return (s === 0 && e === n) ? v : v.slice(s, e);
};
const FORBIDDEN = /^(accept-charset|accept-encoding|access-control-request-headers|access-control-request-method|access-control-request-private-network|connection|content-length|cookie2?|date|dnt|expect|host|keep-alive|origin|referer|set-cookie|te|trailer|transfer-encoding|upgrade|via|(proxy|sec)-.*)$/;
const forbiddenHeader = (k, v) => FORBIDDEN.test(k) || (/^x-(http-)?method(-override)?$/.test(k) && k !== 'x-method' && k !== 'x-http-method' ? v.split(',').some(m => /^(connect|trace|track)$/i.test(m.trim())) : k === 'x-http-method' && v.split(',').some(m => /^(connect|trace|track)$/i.test(m.trim())));
const simpleType = v => { const m = parseMime(v); return !!m && ['application/x-www-form-urlencoded', 'multipart/form-data', 'text/plain'].includes(m.essence); };
const safelisted = (k, v) => {
  if (v.length > 128) return false;
  if (k === 'accept') return !/[\0-\x08\x0a-\x1f"():<>?@[\\\]{}\x7f]/.test(v);
  if (k === 'accept-language' || k === 'content-language') return /^[0-9A-Za-z *,\-.;=]*$/.test(v);
  if (k === 'content-type') return !/[\0-\x08\x0a-\x1f"():<>?@[\\\]{}\x7f]/.test(v) && simpleType(v);
  if (k === 'range') { const m = /^bytes=(\d+)-(\d*)$/.exec(v); return !!m && (!m[2] || BigInt(m[1]) <= BigInt(m[2])); }
  return false;
};
const HL = $.symbol('headers');
// May a header be changed? false: no, quietly.
const mayChange = (h, k, v, what) => {
  if (!TOKEN.test(k)) throw new TypeError(`Failed to execute '${what}' on 'Headers': Invalid name`);
  if (/[\0\r\n]/.test(v)) throw new TypeError(`Failed to execute '${what}' on 'Headers': Invalid value`);
  const n = lc(k);
  if (h.guard === 'immutable') throw new TypeError(`Failed to execute '${what}' on 'Headers': Headers are immutable`);
  if (h.guard === 'request' && forbiddenHeader(n, v)) return false;
  if (h.guard === 'response' && (n === 'set-cookie' || n === 'set-cookie2')) return false;
  return true;
};
const headerGet = (h, n) => { const l = h.list.filter(e => e[0] === n); return l.length ? l.map(e => e[1]).join(', ') : null; };
const dropNoCors = h => { if (h.guard === 'request-no-cors') h.list = h.list.filter(e => e[0] !== 'range'); };
const headersSet = new WeakSet();
const headerAppend = (h, k, v) => {
  v = trimHTTP(v);
  if (!mayChange(h, k, v, 'append')) return;
  const n = lc(k);
  if (h.guard === 'request-no-cors') { const was = headerGet(h, n); if (!safelisted(n, was === null ? v : was + ', ' + v)) return; }
  h.list.push([n, v, k]);
  dropNoCors(h);
};
const fillHeaders = (headers, init) => { for (const e of init !== null && typeof init === 'object' && headersSet.has(init) && init[Symbol.iterator] === Headers.prototype[Symbol.iterator] ? init[HL].list.slice() : pairsOf(init, "Failed to construct 'Headers'", byteString)) headerAppend(headers[HL], e[2] || e[0], e[1]); };
const sortedHeaders = h => {
  const names = [...new Set(h.list.map(e => e[0]))].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)), out = [];
  for (const n of names) if (n === 'set-cookie') { for (const e of h.list) if (e[0] === n) out.push([n, e[1]]); } else out.push([n, headerGet(h, n)]);
  return out;
};
const headersOf = o => { if (!o || !o[HL]) throw new TypeError('Illegal invocation'); return o[HL]; };
const newHeaders = (guard, list = []) => { const h = Object.create(Headers.prototype); hide(h, HL, { guard, list }); headersSet.add(h); return h; };
class Headers {
  constructor(init = undefined) {
    hide(this, HL, { guard: 'none', list: [] });
    headersSet.add(this);
    if (init === undefined) return;
    if (init === null || (typeof init !== 'object' && typeof init !== 'function')) throw new TypeError("Failed to construct 'Headers': The provided value is not of type '(record<ByteString, ByteString> or sequence<sequence<ByteString>>)'.");
    fillHeaders(this, init);
  }
  append(name, value) { const h = headersOf(this); need(2, arguments, "'append' on 'Headers'"); headerAppend(h, byteString(name), byteString(value)); }
  delete(name) {
    const h = headersOf(this);
    need(1, arguments, "'delete' on 'Headers'");
    name = byteString(name);
    if (!mayChange(h, name, '', 'delete')) return;
    const n = lc(name);
    if (h.guard === 'request-no-cors' && !/^(accept|accept-language|content-language|content-type|range)$/.test(n)) return;
    h.list = h.list.filter(e => e[0] !== n);
    dropNoCors(h);
  }
  get(name) { const h = headersOf(this); need(1, arguments, "'get' on 'Headers'"); name = byteString(name); if (!TOKEN.test(name)) throw new TypeError("Failed to execute 'get' on 'Headers': Invalid name"); return headerGet(h, lc(name)); }
  getSetCookie() { return headersOf(this).list.filter(e => e[0] === 'set-cookie').map(e => e[1]); }
  has(name) { const h = headersOf(this); need(1, arguments, "'has' on 'Headers'"); name = byteString(name); if (!TOKEN.test(name)) throw new TypeError("Failed to execute 'has' on 'Headers': Invalid name"); return headerGet(h, lc(name)) !== null; }
  set(name, value) {
    const h = headersOf(this);
    need(2, arguments, "'set' on 'Headers'");
    name = byteString(name);
    value = trimHTTP(byteString(value));
    if (!mayChange(h, name, value, 'set')) return;
    const n = lc(name);
    if (h.guard === 'request-no-cors' && !safelisted(n, value)) return;
    const i = h.list.findIndex(e => e[0] === n);
    if (i < 0) h.list.push([n, value, name]); else { h.list[i] = [n, value, h.list[i][2] || name]; h.list = h.list.filter((e, j) => j <= i || e[0] !== n); }
    dropNoCors(h);
  }
}
iterable(Headers, 'Headers', o => sortedHeaders(headersOf(o)));
tag(Headers, 'Headers');
// A MIME type, parsed: {essence, params} or null.
const mimeCache = new Map();
const parseMime = s => {
  s = trimHTTP(s);
  const hit = mimeCache.get(s);
  if (hit !== undefined) {
    if (hit === null) return null;
    const params = new Map();
    for (let i = 0; i < hit.p.length; i += 2) params.set(hit.p[i], hit.p[i + 1]);
    return { essence: hit.e, params };
  }
  const m = /^([!#$%&'*+\-.^_`|~0-9A-Za-z]+)\/([!#$%&'*+\-.^_`|~0-9A-Za-z]+)[\t\n\r ]*(?=;|$)/.exec(s);
  if (!m) {
    if (mimeCache.size < 64 && s.length <= 128) mimeCache.set(s, null);
    return null;
  }
  const params = new Map();
  let i = m[0].length;
  while (i < s.length) {
    i++;
    while (/[\t\n\r ]/.test(s[i] || '')) i++;
    let k = '';
    while (i < s.length && s[i] !== ';' && s[i] !== '=') k += s[i++];
    k = lc(k);
    if (i >= s.length) break;
    if (s[i] === ';') continue;
    i++;
    let v = '';
    if (s[i] === '"') {
      i++;
      while (i < s.length && s[i] !== '"') { if (s[i] === '\\' && i + 1 < s.length) i++; v += s[i++]; }
      while (i < s.length && s[i] !== ';') i++;
    } else { while (i < s.length && s[i] !== ';') v += s[i++]; v = v.replace(/[\t\n\r ]+$/, ''); if (v === '') continue; }
    if (TOKEN.test(k) && /^[\t\x20-\x7e\x80-\xff]*$/.test(v) && !params.has(k)) params.set(k, v);
  }
  const essence = lc(m[1] + '/' + m[2]);
  if (mimeCache.size < 64 && s.length <= 128) {
    const p = [];
    for (const [pk, pv] of params) { p.push(pk, pv); }
    mimeCache.set(s, { e: essence, p });
  }
  return { essence, params };
};
if (K._prejit) K._prejit.push(trimHTTP, parseMime);
const mimeText = m => m.essence + [...m.params].map(([k, v]) => `;${k}=${TOKEN.test(v) ? v : `"${v.replace(/["\\]/g, '\\$&')}"`}`).join('');
const splitHeader = input => {
  const n = input.length;
  if (n === 0) return [];
  if (!input.includes('"')) {
    if (!input.includes(',')) {
      const c0 = input.charCodeAt(0), c1 = input.charCodeAt(n - 1);
      if (c0 > 32 && c1 > 32) return [input];
      return [input.replace(/^[\t\n\r ]+|[\t\n\r ]+$/g, '')];
    }
    const raw = input.charCodeAt(n - 1) === 44 ? input.slice(0, n - 1).split(',') : input.split(',');
    for (let i = 0; i < raw.length; i++) {
      const s = raw[i];
      if (s.length > 0 && (s.charCodeAt(0) <= 32 || s.charCodeAt(s.length - 1) <= 32)) {
        raw[i] = s.replace(/^[\t\n\r ]+|[\t\n\r ]+$/g, '');
      }
    }
    return raw;
  }
  const out = [];
  let i = 0;
  while (i < n) {
    while (i < n && /[\t\n\r ]/.test(input[i])) i++;
    let val = '';
    while (i < n && input[i] !== ',') {
      if (input[i] === '"') {
        val += input[i++];
        while (i < n && input[i] !== '"') { if (input[i] === '\\' && i + 1 < n) val += input[i++]; val += input[i++]; }
        if (i < n) val += input[i++];
      } else val += input[i++];
    }
    out.push(val.replace(/[\t\n\r ]+$/, ''));
    if (i < n && input[i] === ',') i++;
  }
  return out;
};
// The type a list of headers gives.
const mimeOf = h => {
  const v = headerGet(h, 'content-type');
  if (v === null) return null;
  let charset = null, essence = null, type = null;
  for (const part of splitHeader(v)) {
    const m = parseMime(part);
    if (!m || m.essence === '*/*') continue;
    type = m;
    if (m.essence !== essence) { charset = m.params.has('charset') ? m.params.get('charset') : null; essence = m.essence; }
    else if (!m.params.has('charset') && charset !== null) m.params.set('charset', charset);
  }
  return type;
};

// --------------------------------------------------------------- blobs
// Blob and File instances can come from another frame. Their constructors
// differ but the engine's private field symbols are common to every realm.
const BLOB_BYTES = $.symbol('blob bytes'), FILE_META = $.symbol('file metadata');
const isWebBlob = v => v !== null && typeof v === 'object' && hasOwn(v,BLOB_BYTES);
const isWebFile = v => v !== null && typeof v === 'object' && hasOwn(v,FILE_META);
const blobType = t => { t = str(t); return /[^\x20-\x7e]/.test(t) ? '' : lc(t); };
const bytesOf = p => {
  if (isWebBlob(p)) return p[BLOB_BYTES];
  if (p !== null && typeof p === 'object') {
    const buf = ArrayBuffer.isView(p) ? p.buffer : isBuffer(p) ? p : null;
    if (buf && isBuffer(buf)) {
      if ($.bufferInfo(buf, 1) || $.bufferInfo(buf, 2) >= 0) throw new TypeError('The provided BufferSource value must not be shared or resizable.');
      return pack(p);
    }
  }
  return null;
};
const makeBlob = (d, type = '') => { const b = Object.create(Blob.prototype); hide(b, BLOB_BYTES, d); hide(b, '_type', type); return b; };
const readBlobParts = (parts, what) => {
  if (parts === null || (typeof parts !== 'object' && typeof parts !== 'function'))
    throw new TypeError(`${what}: The provided value cannot be converted to a sequence.`);
  const itFn = parts[Symbol.iterator];
  if (typeof itFn !== 'function')
    throw new TypeError(`${what}: The provided value cannot be converted to a sequence.`);
  const out = [];
  const iter = itFn.call(parts);
  const next = iter.next;
  for (;;) {
    const step = next.call(iter);
    if (step === null || (typeof step !== 'object' && typeof step !== 'function')) throw new TypeError('Invalid iterator result');
    if (step.done) break;
    const p = step.value;
    const b = bytesOf(p);
    if (b !== null) out.push({ raw: b });
    else out.push({ text: usvOrThrow(p).toWellFormed() });
  }
  return out;
};
const joinBlobParts = (items, endings) => items.map(it =>
  it.raw !== undefined ? it.raw : utf8(endings === 'native' ? it.text.replace(/\r\n?/g, '\n') : it.text)).join('');
const blobOptions = (o, what) => {
  o = asObject(o, what);
  const endings = o.endings === undefined ? 'transparent' : str(o.endings);
  if (endings !== 'transparent' && endings !== 'native') throw new TypeError(`${what}: The provided value '${endings}' is not a valid enum value of type EndingType.`);
  return { endings, type: o.type === undefined ? '' : blobType(o.type), o };
};
const clampLL = v => {
  v = Number(v);
  if (Number.isNaN(v)) return 0;
  if (v <= -9007199254740991) return -9007199254740991;
  if (v >= 9007199254740991) return 9007199254740991;
  const f = Math.floor(v), d = v - f;
  return d < 0.5 ? f : d > 0.5 ? f + 1 : (f % 2 === 0 ? f : f + 1);
};
const blobOf = o => { if (!isWebBlob(o)) throw new TypeError('Illegal invocation'); return o; };
class Blob {
  constructor(blobBits = [], options = {}) {
    const what = "Failed to construct 'Blob'";
    const items = readBlobParts(blobBits, what);
    const { endings, type } = blobOptions(options, what);
    hide(this, BLOB_BYTES, joinBlobParts(items, endings));
    hide(this, '_type', type);
  }
  get size() { return blobOf(this)[BLOB_BYTES].length; }
  get type() { return blobOf(this)._type; }
  arrayBuffer() { return isWebBlob(this) ? resolvedWith(unpackIn(this[BLOB_BYTES], peerRealm(this)).buffer) : rejectedWith(new TypeError('Illegal invocation')); }
  bytes() { return isWebBlob(this) ? resolvedWith(unpackIn(this[BLOB_BYTES], peerRealm(this))) : rejectedWith(new TypeError('Illegal invocation')); }
  slice(start = 0, end = undefined, contentType = '') {
    blobOf(this);
    const n = this[BLOB_BYTES].length;
    const bound = v => { const c = clampLL(v); return c < 0 ? Math.max(n + c, 0) : Math.min(c, n); };
    const a = bound(start), b = end === undefined ? n : bound(end);
    const r = makeBlob(this[BLOB_BYTES].slice(a, Math.max(a, b)), blobType(contentType));
    if (!(this instanceof Blob)) { let p; for (p = Object.getPrototypeOf(this); p && !Object.hasOwn(p, 'slice');) p = Object.getPrototypeOf(p); if (p) Object.setPrototypeOf(r, p); }
    return r;
  }
  stream() { return byteStream(blobOf(this)[BLOB_BYTES]); }
  textStream() { return byteStream(blobOf(this)[BLOB_BYTES]).pipeThrough(new TextDecoderStream()); }
  text() { return isWebBlob(this) ? resolvedWith(unbom(this[BLOB_BYTES])) : rejectedWith(new TypeError('Illegal invocation')); }
}
tag(Blob, 'Blob');
// A stream of bytes already here.
const CHUNK = 65536;
const byteStream = d => { let at = 0; return makeByteReadable(() => {}, c => { if (at >= d.length) closeBytes(c); else { const t = unpack(d.slice(at, at + CHUNK)); at += CHUNK; enqueueBytes(c, t); if (at >= d.length) closeBytes(c); } if (c[ST].into.length && at >= d.length && c[ST].stream[ST].state === 'closed') respondWith(c, 0); return resolvedWith(undefined); }, () => resolvedWith(undefined)); };
// Text of UTF-8 without its mark.
const unbom = d => decodeAll(d.startsWith('\xef\xbb\xbf') ? d.slice(3) : d, 'UTF-8');
class File extends Blob {
  constructor(fileBits, fileName, options = {}) {
    need(2, arguments, "'File'");
    const what = "Failed to construct 'File'";
    const items = readBlobParts(fileBits, what);
    const name = usvOrThrow(fileName).toWellFormed();
    const o = asObject(options, what);
    const endings = o.endings === undefined ? 'transparent' : str(o.endings);
    if (endings !== 'transparent' && endings !== 'native') throw new TypeError(`${what}: The provided value '${endings}' is not a valid enum value of type EndingType.`);
    const lm = o.lastModified === undefined ? Date.now() : Number(o.lastModified);
    const modified = Number.isFinite(lm) ? Math.trunc(lm) || 0 : 0;
    const type = o.type === undefined ? '' : blobType(o.type);
    super([], {});
    hide(this, BLOB_BYTES, joinBlobParts(items, endings));
    hide(this, '_type', type);
    hide(this, FILE_META, { name, modified });
  }
  get name() { if (!isWebFile(this)) throw new TypeError('Illegal invocation'); return this[FILE_META].name; }
  get lastModified() { if (!isWebFile(this)) throw new TypeError('Illegal invocation'); return this[FILE_META].modified; }
  get webkitRelativePath() { if (!isWebFile(this)) throw new TypeError('Illegal invocation'); return this[FILE_META].path || ''; }
}
tag(File, 'File');
const makeFile = (d, name, type = '', modified = Date.now(), path = '') => { const f = Object.create(File.prototype); hide(f, BLOB_BYTES, d); hide(f, '_type', type); hide(f, FILE_META, { name, modified, path }); return f; };
const FR = $.symbol('reader');
class FileReader extends EventTarget {
  constructor() { super(); hide(this, FR, { state: 0, result: null, error: null, job: null }); }
  get readyState() { return this[FR].state; }
  get result() { return this[FR].result; }
  get error() { return this[FR].error; }
  abort() {
    const s = this[FR];
    if (s.state !== 1) { s.result = null; return; }
    s.state = 2; s.result = null; s.error = new DOMException('The user aborted a request.', 'AbortError'); s.job = null;
    fire(this, new ProgressEvent('abort'));
    if (s.state !== 1) fire(this, new ProgressEvent('loadend'));
  }
}
const readFile = (reader, what, blob, f) => {
  const s = reader[FR];
  if (!(isWebBlob(blob))) throw new TypeError(`Failed to execute '${what}' on 'FileReader': parameter 1 is not of type 'Blob'.`);
  if (s.state === 1) fail('InvalidStateError', `Failed to execute '${what}' on 'FileReader': The object is already busy reading Blobs.`);
  const job = {}, n = blob[BLOB_BYTES].length, ev = type => fire(reader, new ProgressEvent(type, { lengthComputable: true, loaded: n, total: n }));
  Object.assign(s, { state: 1, result: null, error: null, job });
  setTimeout(() => {
    if (s.job !== job) return;
    fire(reader, new ProgressEvent('loadstart', { lengthComputable: true, loaded: 0, total: n }));
    setTimeout(() => {
      if (s.job !== job) return;
      if (n) ev('progress');
      if (s.job !== job) return;
      s.state = 2;
      s.job = null;
      s.result = f();
      ev('load');
      if (s.state !== 1) ev('loadend');
    }, 0);
  }, 0);
};
const fileReads = {
  readAsArrayBuffer(blob) { readFile(this, 'readAsArrayBuffer', blob, () => unpack(blob[BLOB_BYTES]).buffer); },
  readAsBinaryString(blob) { readFile(this, 'readAsBinaryString', blob, () => blob[BLOB_BYTES]); },
  readAsText(blob, encoding = undefined) { readFile(this, 'readAsText', blob, () => textOfBytes(blob[BLOB_BYTES], encoding, blob._type)); },
  readAsDataURL(blob) { readFile(this, 'readAsDataURL', blob, () => `data:${blob._type || 'application/octet-stream'};base64,${btoa(blob[BLOB_BYTES])}`); },
};
for (const k of Object.keys(fileReads)) Object.defineProperty(FileReader.prototype, k, { value: fileReads[k], writable: true, configurable: true, enumerable: true });
onHandlers(FileReader.prototype, ['loadstart', 'progress', 'load', 'abort', 'error', 'loadend']);
for (const [k, v] of [['EMPTY', 0], ['LOADING', 1], ['DONE', 2]]) for (const o of [FileReader, FileReader.prototype]) Object.defineProperty(o, k, { value: v, enumerable: true });
tag(FileReader, 'FileReader');
class FileReaderSync {
  readAsArrayBuffer(blob) {
    if (!(this instanceof FileReaderSync)) throw new TypeError('Illegal invocation');
    need(1, arguments, "'readAsArrayBuffer' on 'FileReaderSync'");
    if (!isWebBlob(blob)) throw new TypeError("Failed to execute 'readAsArrayBuffer' on 'FileReaderSync': parameter 1 is not of type 'Blob'.");
    return unpack(blob[BLOB_BYTES]).buffer;
  }
  readAsBinaryString(blob) {
    if (!(this instanceof FileReaderSync)) throw new TypeError('Illegal invocation');
    need(1, arguments, "'readAsBinaryString' on 'FileReaderSync'");
    if (!isWebBlob(blob)) throw new TypeError("Failed to execute 'readAsBinaryString' on 'FileReaderSync': parameter 1 is not of type 'Blob'.");
    return blob[BLOB_BYTES];
  }
  readAsText(blob, encoding = undefined) {
    if (!(this instanceof FileReaderSync)) throw new TypeError('Illegal invocation');
    need(1, arguments, "'readAsText' on 'FileReaderSync'");
    if (!isWebBlob(blob)) throw new TypeError("Failed to execute 'readAsText' on 'FileReaderSync': parameter 1 is not of type 'Blob'.");
    return textOfBytes(blob[BLOB_BYTES], encoding, blob._type);
  }
  readAsDataURL(blob) {
    if (!(this instanceof FileReaderSync)) throw new TypeError('Illegal invocation');
    need(1, arguments, "'readAsDataURL' on 'FileReaderSync'");
    if (!isWebBlob(blob)) throw new TypeError("Failed to execute 'readAsDataURL' on 'FileReaderSync': parameter 1 is not of type 'Blob'.");
    return `data:${blob.type || 'application/octet-stream'};base64,${btoa(blob[BLOB_BYTES])}`;
  }
}
tag(FileReaderSync, 'FileReaderSync');
delete G.FileReaderSync;
K.FileReaderSync = FileReaderSync;

// ------------------------------------------------------- text encodings
const encodings = new Map([['utf-8', 'UTF-8'], ['utf8', 'UTF-8'], ['utf-16le', 'UTF-16LE'], ['utf-16be', 'UTF-16BE']]);
const encodingNamed = label => {
  const l = lc(str(label)).replace(/^[\t\n\f\r ]+|[\t\n\f\r ]+$/g, '');
  if (!encodings.has(l)) {
    const name = /^[\x20-\x7e]{1,64}$/.test(l) && K.ask('encoding', { label: l });
    if (!name) return null;
    encodings.set(l, name);
  }
  return encodings.get(l);
};
// The stream owns its incomplete prefix, even when a worker or another
// document decodes a different encoding at the same time.
const decodeBytes = (d, bytes, stream) => {
  const result = $.decodeText(d.name, bytes, d.fatal, stream, d.state);
  if (!stream || result === null) return result;
  d.state = result[1];
  return result[0];
};
const decodeAll = (bytes, name) => $.decodeText(name, bytes, false, false, 0);
const markOf = b => (b.startsWith('\xef\xbb\xbf') ? ['UTF-8', 3] : b.startsWith('\xfe\xff') ? ['UTF-16BE', 2] : b.startsWith('\xff\xfe') ? ['UTF-16LE', 2] : null);
// Bytes as text: by their mark, a label, a MIME type's charset, or UTF-8.
const textOfBytes = (d, label, type) => {
  let name = label === undefined ? null : encodingNamed(label);
  if (!name && type) { const m = parseMime(type); if (m && m.params.has('charset')) name = encodingNamed(m.params.get('charset')); }
  const mark = markOf(d);
  return mark ? decodeAll(d.slice(mark[1]), mark[0]) : decodeAll(d, name || 'UTF-8');
};
const TE = $.symbol('encoder');
const checkEncoder = self => { if (!self || self[TE] !== self) throw new TypeError('Illegal invocation'); };
class TextEncoder {
  constructor() { hide(this, TE, this); }
  get encoding() { checkEncoder(this); return 'utf-8'; }
  encode(input = '') {
    checkEncoder(this);
    return new Uint8Array($.encodedBuffer(usvOrThrow(input), ArrayBuffer.prototype));
  }
  encodeInto(source, destination) {
    checkEncoder(this);
    need(2, arguments, "'encodeInto' on 'TextEncoder'");
    if (destination !== null && typeof destination === 'object' && ArrayBuffer.isView(destination) && $.bufferInfo(destination.buffer, 2) >= 0) {
      throw new TypeError("Failed to execute 'encodeInto' on 'TextEncoder': The provided ArrayBufferView value must not be resizable.");
    }
    const counts = $.encodeInto(usvOrThrow(source), destination);
    if (!counts) throw new TypeError("Failed to execute 'encodeInto' on 'TextEncoder': parameter 2 is not of type 'Uint8Array'.");
    return counts;
  }
}
tag(TextEncoder, 'TextEncoder');
const TD = $.symbol('decoder');
const newDecoder = (owner, type, label, options) => {
  const what = type.name;
  const name = encodingNamed(label);
  if (!name || name === 'replacement') throw new RangeError(`Failed to construct '${what}': The encoding label provided ('${label}') is invalid.`);
  const o = asObject(options, `Failed to construct '${what}'`);
  return { owner, type, name, fatal: !!o.fatal, ignore: !!o.ignoreBOM, state: 0, going: false, marked: false };
};
const runDecoder = (d, bytes, stream) => {
  if (!d.going) { d.state = 0; d.marked = false; }
  d.going = stream;
  let out = decodeBytes(d, bytes, stream);
  if (out === null) { d.going = false; d.state = 0; throw new TypeError("Failed to execute 'decode' on 'TextDecoder': The encoded data was not valid."); }
  if (!d.ignore && !d.marked && out !== '' && /^(UTF-8|UTF-16.E)$/.test(d.name)) { d.marked = true; if (out.charCodeAt(0) === 0xfeff) out = out.slice(1); }
  return out;
};
const sourceBytes = v => {
  if ($.typedInfo(v, 0) >= 0 || isBuffer(v)) return v;
  if (isDataView(v)) {
    const view = viewOf(v), size = viewLength(view);
    return size < 0 ? '' : new Uint8Array(view[0], view[1], size);
  }
  throw new TypeError("parameter 1 is not of type 'ArrayBuffer'.");
};
const decoderOf = (self, C) => {
  const d = self && self[TD];
  if (!d || d.owner !== self || d.type !== C) throw new TypeError('Illegal invocation');
  return d;
};
const decoderMembers = C => getters(C.prototype, {
  encoding() { return lc(decoderOf(this, C).name); },
  fatal() { return decoderOf(this, C).fatal; },
  ignoreBOM() { return decoderOf(this, C).ignore; },
});
class TextDecoder {
  constructor(label = 'utf-8', options = {}) { hide(this, TD, newDecoder(this, TextDecoder, label, options)); }
  decode(input = undefined, options = {}) {
    const decoder = decoderOf(this, TextDecoder);
    const bytes = input === undefined ? '' : sourceBytes(input);
    const stream = !!asObject(options, "Failed to execute 'decode' on 'TextDecoder'").stream;
    return runDecoder(decoder, bytes, stream);
  }
}
decoderMembers(TextDecoder);
tag(TextDecoder, 'TextDecoder');
const transformMembers = C => getters(C.prototype, { readable() { return this[TS].readable; }, writable() { return this[TS].writable; } });
const TS = $.symbol('transform');
class TextDecoderStream {
  constructor(label = 'utf-8', options = {}) {
    const d = newDecoder(this, TextDecoderStream, label, options);
    hide(this, TD, d);
    hide(this, TS, makeTransform((chunk, put) => { const t = runDecoder(d, sourceBytes(chunk), true); if (t !== '') put(t); }, put => { const t = runDecoder(d, '', false); if (t !== '') put(t); }));
  }
}
decoderMembers(TextDecoderStream);
transformMembers(TextDecoderStream);
tag(TextDecoderStream, 'TextDecoderStream');
class TextEncoderStream {
  constructor() {
    let lead = '';
    hide(this, TS, makeTransform((chunk, put) => {
      let s = lead + usvOrThrow(chunk);
      lead = '';
      if (s !== '' && (s.charCodeAt(s.length - 1) & 0xfc00) === 0xd800) { lead = s[s.length - 1]; s = s.slice(0, -1); }
      if (s !== '') put(unpack(utf8(s)));
    }, put => { if (lead) put(unpack('\xef\xbf\xbd')); }));
  }
  get encoding() { if (!this[TS]) throw new TypeError('Illegal invocation'); return 'utf-8'; }
}
transformMembers(TextEncoderStream);
tag(TextEncoderStream, 'TextEncoderStream');
// Decoder-only builds can delegate Brotli to the Node host.
const codec = (format, bytes, decode, last) => format === 'brotli'
  ? K.ask(decode ? 'decompress' : 'compress', { format, bytes, last })
  : $.codec(format, bytes, decode, last);
let codecRegistry = null;
const getCodecRegistry = () => codecRegistry ??= (G.FinalizationRegistry ? new G.FinalizationRegistry(box => { if (box.h >= 0) { const h = box.h; box.h = -1; $.codecClose(h); } }) : false);
const FORMATS = ['deflate', 'deflate-raw', 'gzip', 'brotli'];
const formatOf = (f, what) => { f = str(f); if (!FORMATS.includes(f)) throw new TypeError(`Failed to construct '${what}': Unsupported compression format: '${f}'`); return f; };
const chunkBytes = v => { if (v === null || typeof v !== 'object' || (!ArrayBuffer.isView(v) && !isBuffer(v)) || $.bufferInfo(ArrayBuffer.isView(v) ? v.buffer : v, 1)) throw new TypeError('The provided value is not of type \'(ArrayBuffer or ArrayBufferView)\''); return pack(v); };
class CompressionStream {
  constructor(format) {
    need(1, arguments, "'CompressionStream'");
    format = formatOf(format, 'CompressionStream');
    if (format === 'brotli' && !$.brotliStreams) {
      let all = '';
      hide(this, TS, makeTransform(chunk => { all += chunkBytes(chunk); }, put => { put(unpack(codec(format, all, false, true).bytes)); }));
      return;
    }
    const box = { h: $.codecOpen(format, false) };
    const reg = getCodecRegistry();
    const close = () => {
      if (box.h >= 0) { const h = box.h; box.h = -1; $.codecClose(h); }
      if (reg) reg.unregister(box);
    };
    hide(this, TS, makeTransform((chunk, put) => {
      const b = chunkBytes(chunk);
      if (b === '') return;
      const r = $.codecStep(box.h, b, false);
      if (r.bytes) put(unpack(r.bytes));
      if (r.error) { close(); throw new TypeError(r.error); }
    }, put => {
      if (box.h < 0) return;
      const h = box.h; box.h = -1;
      if (reg) reg.unregister(box);
      const r = $.codecStep(h, '', true);
      if (r.bytes) put(unpack(r.bytes));
      if (r.error) throw new TypeError(r.error);
    }, close));
    if (reg) reg.register(this[TS], box, box);
  }
}
transformMembers(CompressionStream);
tag(CompressionStream, 'CompressionStream');
class DecompressionStream {
  constructor(format) {
    need(1, arguments, "'DecompressionStream'");
    format = formatOf(format, 'DecompressionStream');
    if (format === 'brotli' && !$.brotliStreams) {
      let all = '', given = 0, ended = false;
      const go = (put, last) => {
        const r = codec(format, all, true, last);
        if (r.bytes && r.bytes.length > given) { const t = r.bytes.slice(given); given = r.bytes.length; put(unpack(t)); }
        if (r.error) throw new TypeError(r.error);
        ended = r.ended;
        if (r.extra) throw new TypeError('Junk found after end of compressed data.');
      };
      hide(this, TS, makeTransform((chunk, put) => { const b = chunkBytes(chunk); if (b === '') return; if (ended) throw new TypeError('Junk found after end of compressed data.'); all += b; go(put, false); }, put => { go(put, true); }));
      return;
    }
    const box = { h: $.codecOpen(format, true) };
    const reg = getCodecRegistry();
    let ended = false;
    const close = () => {
      if (box.h >= 0) { const h = box.h; box.h = -1; $.codecClose(h); }
      if (reg) reg.unregister(box);
    };
    hide(this, TS, makeTransform((chunk, put) => {
      const b = chunkBytes(chunk);
      if (b === '') return;
      if (ended) { close(); throw new TypeError('Junk found after end of compressed data.'); }
      const r = $.codecStep(box.h, b, false);
      if (r.bytes) put(unpack(r.bytes));
      if (r.error) { close(); throw new TypeError(r.error); }
      ended = r.ended;
      if (ended) { box.h = -1; if (reg) reg.unregister(box); }
      if (r.extra) throw new TypeError('Junk found after end of compressed data.');
    }, put => {
      if (ended) { close(); return; }
      if (box.h < 0) throw new TypeError('Invalid or incomplete compressed data');
      const h = box.h; box.h = -1;
      if (reg) reg.unregister(box);
      const r = $.codecStep(h, '', true);
      if (r.bytes) put(unpack(r.bytes));
      if (r.error) throw new TypeError(r.error);
      ended = r.ended;
      if (r.extra) throw new TypeError('Junk found after end of compressed data.');
    }, close));
    if (reg) reg.register(this[TS], box, box);
  }
}
transformMembers(DecompressionStream);
tag(DecompressionStream, 'DecompressionStream');

// ----------------------------------------------------------- form data
const formEntry = (name, v, file) => {
  name = usvOrThrow(name).toWellFormed();
  if (isWebBlob(v)) { if (!(isWebFile(v))) v = makeFile(v[BLOB_BYTES], file === undefined ? 'blob' : usvOrThrow(file).toWellFormed(), v._type); else if (file !== undefined) v = makeFile(v[BLOB_BYTES], usvOrThrow(file).toWellFormed(), v._type, v.lastModified); return [name, v]; }
  if (file !== undefined) throw new TypeError("parameter 2 is not of type 'Blob'.");
  return [name, usvOrThrow(v).toWellFormed()];
};
class FormData {
  constructor(form = undefined, submitter = null) {
    hide(this, '_l', []);
    if (form === undefined) return;
    if (!$.isNode(form) || $.kind(form) !== 1 || $.ns(form) !== 0 || $.name(form) !== 'form') throw new TypeError("Failed to construct 'FormData': parameter 1 is not of type 'HTMLFormElement'.");
    if (submitter !== null && submitter !== undefined) {
      if (!$.isNode(submitter) || $.kind(submitter) !== 1 || $.ns(submitter) !== 0) throw new TypeError("Failed to construct 'FormData': parameter 2 is not of type 'HTMLElement'.");
      if (!isSubmitButton(submitter)) throw new TypeError("Failed to construct 'FormData': The specified element is not a submit button.");
      if (formOf(submitter) !== form) fail('NotFoundError', "Failed to construct 'FormData': The specified element is not owned by this form element.");
    }
    const l = K.formEntries(form, submitter || null);
    if (l === null) fail('InvalidStateError', "Failed to construct 'FormData': The form is constructing entry list.");
    this._l = l;
  }
  append(name, value, filename = undefined) { need(2, arguments, "'append' on 'FormData'"); this._l.push(formEntry(name, value, filename)); }
  delete(name) { need(1, arguments, "'delete' on 'FormData'"); name = usvOrThrow(name); this._l = this._l.filter(e => e[0] !== name); }
  get(name) { need(1, arguments, "'get' on 'FormData'"); name = usvOrThrow(name); const e = this._l.find(x => x[0] === name); return e ? e[1] : null; }
  getAll(name) { need(1, arguments, "'getAll' on 'FormData'"); name = usvOrThrow(name); return this._l.filter(x => x[0] === name).map(x => x[1]); }
  has(name) { need(1, arguments, "'has' on 'FormData'"); name = usvOrThrow(name); return this._l.some(x => x[0] === name); }
  set(name, value, filename = undefined) { need(2, arguments, "'set' on 'FormData'"); const e = formEntry(name, value, filename), i = this._l.findIndex(x => x[0] === e[0]); if (i < 0) this._l.push(e); else { this._l[i] = e; this._l = this._l.filter((x, j) => j <= i || x[0] !== e[0]); } }
}
iterable(FormData, 'FormData', o => o._l);
tag(FormData, 'FormData');
const crlf = s => s.replace(/\r\n|\r|\n/g, '\r\n');
// Text in an encoding, with what it lacks as character references.
const encodedText = (s, encoding) => (encoding === 'UTF-8' ? utf8(s) : inEncoding(s, encoding).map(b => (typeof b === 'number' ? `&#${b};` : b)).join(''));
const multipart = (list, encoding = 'UTF-8') => {
  const b = '----WebKitFormBoundary' + Array.from({ length: 16 }, () => 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'[Math.floor(Math.random() * 62)]).join('');
  const quote = s => encodedText(s, encoding).replace(/\n/g, '%0A').replace(/\r/g, '%0D').replace(/"/g, '%22');
  let s = '';
  for (const [k, v] of list) s += `--${b}\r\nContent-Disposition: form-data; name="${quote(crlf(k))}"` + (isWebBlob(v) ? `; filename="${quote(v.name)}"\r\nContent-Type: ${v.type || 'application/octet-stream'}\r\n\r\n${v[BLOB_BYTES]}\r\n` : `\r\n\r\n${encodedText(crlf(v), encoding)}\r\n`);
  return [s + `--${b}--\r\n`, 'multipart/form-data; boundary=' + b];
};
const parseMultipart = (t, boundary) => {
  const bad = () => { throw new TypeError('Failed to parse body as FormData.'); };
  if (boundary === undefined) bad();
  const out = [], mark = '--' + boundary;
  let i = 0;
  if (t.startsWith('\r\n')) i = 2;
  if (!t.startsWith(mark, i)) bad();
  for (;;) {
    if (!t.startsWith(mark, i)) bad();
    i += mark.length;
    if (t.startsWith('--', i)) return out;
    while (t[i] === ' ' || t[i] === '\t') i++;
    if (!t.startsWith('\r\n', i)) bad();
    i += 2;
    let name = null, file = null, type = null;
    for (;;) {
      if (t.startsWith('\r\n', i)) { i += 2; break; }
      const j = t.indexOf('\r\n', i);
      if (j < 0) bad();
      const m = /^([!#$%&'*+\-.^_`|~0-9A-Za-z]+)[\t ]*:[\t ]*([^]*)$/.exec(t.slice(i, j));
      if (!m) bad();
      if (lc(m[1]) === 'content-disposition') {
        if (!/^form-data\s*(;|$)/i.test(m[2])) bad();
        const un = x => unutf8(x.replace(/%0A/gi, '\n').replace(/%0D/gi, '\r').replace(/%22/g, '"'));
        const n = /;\s*name="([^"]*)"/i.exec(m[2]), f = /;\s*filename="([^"]*)"/i.exec(m[2]);
        if (!n) bad();
        name = un(n[1]);
        if (f) file = un(f[1]);
      } else if (lc(m[1]) === 'content-type') type = trimHTTP(m[2]);
      i = j + 2;
    }
    if (name === null) bad();
    const end = t.startsWith(mark, i) ? i - 2 : t.indexOf('\r\n' + mark, i);
    if (end < i - 2) bad();
    const body = t.slice(i, Math.max(i, end));
    out.push([name, file !== null ? makeFile(body, file, type || 'text/plain') : unutf8(body)]);
    i = end + 2;
  }
};

// -------------------------------------------------------------- bodies
// A body is {bytes} or {stream}, or both once bytes are read as a stream.
const BODY = $.symbol('body');
const extractBody = v => {
  if (v instanceof ReadableStream) { if (readableLocked(v) || v[ST].disturbed) throw new TypeError('The stream is locked or disturbed'); return [{ bytes: null, stream: v, used: false }, null]; }
  const b = bytesOf(v);
  if (b !== null) return [{ bytes: b, stream: null, used: false }, isWebBlob(v) ? v.type || null : null];
  if (v instanceof FormData) { const [t, type] = multipart(v._l); return [{ bytes: t, stream: null, used: false }, type]; }
  if (v instanceof URLSearchParams) return [{ bytes: v.toString(), stream: null, used: false }, 'application/x-www-form-urlencoded;charset=UTF-8'];
  return [{ bytes: utf8(usvOrThrow(v)), stream: null, used: false }, 'text/plain;charset=UTF-8'];
};
const bodyUsed = b => !!b && (b.used || (b.stream !== null && b.stream[ST].disturbed));
const bodyBusy = b => !!b && (b.used || (b.stream !== null && (b.stream[ST].disturbed || readableLocked(b.stream))));
const bodyStream = b => {
  if (!b) return null;
  if (!b.stream) {
    b.stream = byteStream(b.used ? '' : b.bytes);
    if (b.used) { b.stream[ST].disturbed = true; acquireReader(b.stream); }
  }
  return b.stream;
};
const unpackIn = (s, w) => { const a = new (w ? w.Uint8Array : Uint8Array)(s.length); $.unlatin1(s, a.buffer); return a; };
// All the bytes of a stream.
const readAll = (stream, outRef) => {
  const reader = acquireReader(stream), d = pledge(), parts = [];
  if (outRef) outRef.reader = reader;
  const next = () => readDefault(reader, {
    chunk: c => { if (!(c instanceof Uint8Array)) { const e = new TypeError('Received non-Uint8Array chunk'); d.reject(e); cancelReadable(stream, e); return; } parts.push(pack(c)); next(); },
    close: () => d.resolve(parts.join('')),
    error: e => d.reject(e),
  });
  next();
  return d.promise;
};
const consume = (b, f) => {
  if (b && 'abortError' in b && !(b.stream && readableLocked(b.stream))) return rejectedWith(b.abortError);
  if (bodyBusy(b)) return rejectedWith(new TypeError('body stream already read'));
  if (!b) { try { return resolvedWith(f('')); } catch (e) { return rejectedWith(e); } }
  if (b.stream) return then(readAll(b.stream), f);
  b.used = true;
  return then(resolvedWith(b.bytes), f);
};
const cloneBody = b => {
  if (!b) return null;
  if (!b.stream) return { bytes: b.bytes, stream: null, used: false };
  const [one, two] = teeStream(b.stream, true);
  b.stream = one;
  b.bytes = null;
  return { bytes: null, stream: two, used: false };
};
const bodyMembers = {
  arrayBuffer: (d, h, w) => unpackIn(d, w).buffer,
  blob: (d, h, w) => { const m = mimeOf(h), b = makeBlob(d, m ? mimeText(m) : ''); if (w && w.Blob) Object.setPrototypeOf(b, w.Blob.prototype); return b; },
  bytes: (d, h, w) => unpackIn(d, w),
  formData: (d, h, w) => {
    const m = mimeOf(h), f = new FormData();
    if (m && m.essence === 'multipart/form-data') f._l = parseMultipart(d, m.params.get('boundary'));
    else if (m && m.essence === 'application/x-www-form-urlencoded') f._l = parseQSBytes(d);
    else throw new TypeError('Could not parse content as FormData.');
    if (w && w.FormData) Object.setPrototypeOf(f, w.FormData.prototype);
    return f;
  },
  json: (d, h, w) => (w ? w.JSON : JSON).parse(unbom(d)),
  text: d => unbom(d),
};
const bodied = C => {
  getters(C.prototype, { body() { return bodyStream(this[BODY].body); }, bodyUsed() { return bodyUsed(this[BODY].body); } });
  for (const k of Object.keys(bodyMembers)) Object.defineProperty(C.prototype, k, { value: { [k]() { if (!this || !this[BODY]) return rejectedWith(new TypeError('Illegal invocation')); const h = this[BODY].headers[HL], w = peerRealm(this); return consume(this[BODY].body, d => bodyMembers[k](d, h, w)); } }[k], writable: true, configurable: true, enumerable: true });
  Object.defineProperty(C.prototype, 'textStream', {
    value: function textStream() {
      if (!this || !this[BODY]) throw new TypeError('Illegal invocation');
      const b = this[BODY].body;
      if (bodyBusy(b)) throw new TypeError('body stream already read');
      if (!b) return byteStream('').pipeThrough(new TextDecoderStream());
      const s = bodyStream(b);
      b.used = true;
      return s.pipeThrough(new TextDecoderStream());
    },
    writable: true, configurable: true, enumerable: true,
  });
};
const oneOf = (v, list, what) => { v = usvOrThrow(v); if (!list.includes(v)) throw new TypeError(`The provided value '${v}' is not a valid enum value of type ${what}.`); return v; };
const REFERRER_POLICIES = ['', 'no-referrer', 'no-referrer-when-downgrade', 'same-origin', 'origin', 'strict-origin', 'origin-when-cross-origin', 'strict-origin-when-cross-origin', 'unsafe-url'];
const fetchMethod = m => { m = byteString(m); if (!TOKEN.test(m)) throw new TypeError(`'${m}' is not a valid HTTP method.`); if (/^(connect|trace|track)$/i.test(m)) throw new TypeError(`'${m}' HTTP method is unsupported.`); return /^(delete|get|head|options|post|put)$/i.test(m) ? m.toUpperCase() : m; };
const pageOrigin = () => (G.location ? K.originHere() : 'null');
class Request {
  constructor(input, init = {}) {
    const what = "Failed to construct 'Request'";
    need(1, arguments, "'Request'");
    init = asObject(init, what);
    const from = input !== null && typeof input === 'object' && input[BODY] && input instanceof Request ? input[BODY] : null;
    let r;
    if (from) r = { ...from, body: null };
    else {
      const url = usvOrThrow(input).toWellFormed(), u = parseURL(url, parseURL(K.baseURL()));
      if (!u) throw new TypeError(`${what}: Failed to parse URL from ${url}`);
      if (u.username || u.password) throw new TypeError(`${what}: Request cannot be constructed from a URL that includes credentials: ${url}`);
      r = { url: hrefOf(u), method: 'GET', destination: '', referrer: 'about:client', referrerPolicy: '', mode: 'cors', credentials: 'same-origin', cache: 'default', redirect: 'follow', integrity: '', keepalive: false, body: null };
    }
    // A request owns its reference even if the URL is later revoked.
    if (!from && r.url.startsWith('blob:')) r.blob = blobs.get(r.url.split('#')[0]);
    if (init.window !== undefined && init.window !== null) throw new TypeError(`${what}: 'window' is not null`);
    const any = Object.keys(init).length > 0 || ['method', 'headers', 'body', 'mode', 'credentials', 'cache', 'redirect', 'referrer', 'referrerPolicy', 'integrity', 'keepalive', 'signal', 'duplex', 'priority'].some(k => init[k] !== undefined);
    if (any && from) { r.navigation = ''; if (r.mode === 'navigate') r.mode = 'same-origin'; r.referrer = 'about:client'; r.referrerPolicy = ''; r.destination = ''; }
    const get = (k, f) => { const v = init[k]; if (v !== undefined) r[k] = f(v); };
    const bodyInit = init.body;
    get('cache', v => oneOf(v, ['default', 'no-store', 'reload', 'no-cache', 'force-cache', 'only-if-cached'], 'RequestCache'));
    get('credentials', v => oneOf(v, ['omit', 'same-origin', 'include'], 'RequestCredentials'));
    if (init.duplex !== undefined) oneOf(init.duplex, ['half'], 'RequestDuplex');
    const headersInit = init.headers;
    get('integrity', v => usvOrThrow(v));
    get('keepalive', v => !!v);
    const m = init.method;
    if (m !== undefined) r.method = fetchMethod(m);
    get('mode', v => oneOf(v, ['cors', 'navigate', 'no-cors', 'same-origin'], 'RequestMode'));
    if (init.mode !== undefined && r.mode === 'navigate') throw new TypeError(`${what}: Cannot construct a Request with a RequestInit whose mode member is set as 'navigate'.`);
    if (init.priority !== undefined) oneOf(init.priority, ['high', 'low', 'auto'], 'RequestPriority');
    get('redirect', v => oneOf(v, ['follow', 'error', 'manual'], 'RequestRedirect'));
    get('referrer', v => {
      v = usvOrThrow(v);
      if (v === '') return '';
      const u = parseURL(v, parseURL(K.baseURL()));
      if (!u) throw new TypeError(`${what}: Referrer '${v}' is not a valid URL.`);
      return (u.scheme === 'about' && u.path === 'client') || originOf(u) !== pageOrigin() ? 'about:client' : hrefOf(u);
    });
    get('referrerPolicy', v => oneOf(v, REFERRER_POLICIES, 'ReferrerPolicy'));
    let signal = from ? input.signal : null;
    if (init.signal !== undefined) { signal = init.signal; if (signal !== null && !isAbortSignal(signal)) throw new TypeError(`${what}: Failed to convert value to 'AbortSignal'.`); }
    if (r.cache === 'only-if-cached' && r.mode !== 'same-origin') throw new TypeError(`${what}: 'only-if-cached' can be set only with 'same-origin' mode`);
    r.signal = anySignal(signal ? [signal] : []);
    if (r.mode === 'no-cors' && !/^(GET|HEAD|POST)$/.test(r.method)) throw new TypeError(`${what}: '${r.method}' is unsupported in no-cors mode.`);
    r.headers = newHeaders(r.mode === 'no-cors' ? 'request-no-cors' : 'request');
    if (headersInit !== undefined) { if (headersInit === null || typeof headersInit !== 'object') throw new TypeError(`${what}: The provided value is not of type '(record<ByteString, ByteString> or sequence<sequence<ByteString>>)'.`); fillHeaders(r.headers, headersInit); }
    else if (from) for (const e of from.headers[HL].list) headerAppend(r.headers[HL], e[2] || e[0], e[1]);
    const inputBody = from ? from.body : null;
    const has = bodyInit !== undefined && bodyInit !== null;
    if ((has || inputBody) && /^(GET|HEAD)$/.test(r.method)) throw new TypeError(`${what}: Request with GET/HEAD method cannot have body.`);
    let type = null;
    if (has) {
      if (r.keepalive && bodyInit instanceof ReadableStream) throw new TypeError(`${what}: Keepalive request cannot have a ReadableStream body.`);
      [r.body, type] = extractBody(bodyInit);
      if (type !== null && headerGet(r.headers[HL], 'content-type') === null) headerAppend(r.headers[HL], 'content-type', type);
      if (r.body.bytes === null) {
        if (init.duplex === undefined) throw new TypeError(`${what}: The \`duplex\` member must be specified for a request with a streaming body`);
        if (r.mode !== 'same-origin' && r.mode !== 'cors') throw new TypeError(`${what}: If request is made from ReadableStream, mode should be"same-origin" or "cors"`);
      }
    } else if (inputBody) {
      if (bodyBusy(inputBody)) throw new TypeError(`${what}: Cannot construct a Request with a Request object that has already been used.`);
      if (inputBody.stream) { r.body = { bytes: null, stream: null, used: false }; const t = makeTransform((c, put) => put(c), () => {}); quietly(pipe(inputBody.stream, t.writable, {})); r.body.stream = t.readable; }
      else { r.body = { bytes: inputBody.bytes, stream: null, used: false }; inputBody.used = true; }
    }
    hide(this, BODY, r);
  }
  clone() {
    const r = this[BODY];
    if (bodyBusy(r.body)) throw new TypeError("Failed to execute 'clone' on 'Request': Request body is already used");
    const c = Object.create(Request.prototype);
    hide(c, BODY, { ...r, headers: newHeaders(r.headers[HL].guard, r.headers[HL].list.map(e => e.slice())), body: cloneBody(r.body), signal: anySignal([r.signal]) });
    return c;
  }
}
const requestGetters = {};
for (const k of ['method', 'url', 'headers', 'destination', 'referrerPolicy', 'mode', 'credentials', 'cache', 'redirect', 'integrity', 'keepalive', 'signal']) requestGetters[k] = { get [k]() { return this[BODY][k]; } };
for (const k of Object.keys(requestGetters)) Object.defineProperty(Request.prototype, k, { ...Object.getOwnPropertyDescriptor(requestGetters[k], k), enumerable: true });
getters(Request.prototype, {
  referrer() { return this[BODY].referrer; },
  duplex() { if (!this || !this[BODY]) throw new TypeError('Illegal invocation'); return 'half'; },
  isReloadNavigation() { if (!this || !this[BODY]) throw new TypeError('Illegal invocation'); return this[BODY].navigation === 'reload'; },
  isHistoryNavigation() { if (!this || !this[BODY]) throw new TypeError('Illegal invocation'); return this[BODY].navigation === 'history'; },
});
bodied(Request);
tag(Request, 'Request');
const NULL_BODY = [101, 103, 204, 205, 304];
const newResponse = (o, guard) => { const r = Object.create(Response.prototype); hide(r, BODY, { type: 'default', url: '', redirected: false, status: 200, statusText: '', body: null, ...o, headers: newHeaders(guard, o.headers || []) }); return r; };
const initResponse = (r, init, body) => {
  const what = "Failed to construct 'Response'";
  init = asObject(init, what);
  const headers = init.headers;
  let status = init.status === undefined ? 200 : Number(init.status);
  status = Number.isFinite(status) ? Math.trunc(status) & 0xffff : 0;
  const text = init.statusText === undefined ? '' : byteString(init.statusText);
  if (status < 200 || status > 599) throw new RangeError(`${what}: The status provided (${status}) is outside the range [200, 599].`);
  if (!/^[\t\x20-\x7e\x80-\xff]*$/.test(text)) throw new TypeError(`${what}: Invalid statusText`);
  const s = r[BODY];
  s.status = status; s.statusText = text;
  if (headers !== undefined) { if (headers === null || typeof headers !== 'object') throw new TypeError(`${what}: The provided value is not of type '(record<ByteString, ByteString> or sequence<sequence<ByteString>>)'.`); fillHeaders(s.headers, headers); }
  if (body) {
    if (NULL_BODY.includes(status)) throw new TypeError(`${what}: Response with null body status cannot have body`);
    s.body = body[0];
    if (body[1] !== null && headerGet(s.headers[HL], 'content-type') === null) headerAppend(s.headers[HL], 'content-type', body[1]);
  }
  return r;
};
class Response {
  constructor(body = null, init = {}) {
    hide(this, BODY, { type: 'default', url: '', redirected: false, status: 200, statusText: '', headers: newHeaders('response'), body: null });
    const b = body === null || body === undefined ? null : extractBody(body);
    initResponse(this, init, b);
  }
  static error() { return newResponse({ type: 'error', status: 0 }, 'immutable'); }
  static redirect(url, status = 302) {
    need(1, arguments, "'redirect' on 'Response'");
    const u = parseURL(usvOrThrow(url).toWellFormed(), parseURL(K.baseURL()));
    if (!u) throw new TypeError(`Failed to execute 'redirect' on 'Response': Failed to parse URL from ${url}`);
    status = Number(status);
    if (![301, 302, 303, 307, 308].includes(status)) throw new RangeError("Failed to execute 'redirect' on 'Response': Invalid status code");
    return newResponse({ status, headers: [['location', hrefOf(u)]] }, 'immutable');
  }
  static json(data, init = {}) {
    need(1, arguments, "'json' on 'Response'");
    const t = JSON.stringify(data);
    if (t === undefined) throw new TypeError("Failed to execute 'json' on 'Response': The data is not JSON serializable");
    return initResponse(newResponse({}, 'response'), init, [{ bytes: utf8(t), stream: null, used: false }, 'application/json']);
  }
  get type() { return this[BODY].type; }
  get url() { return this[BODY].url; }
  get redirected() { return this[BODY].redirected; }
  get status() { return this[BODY].status; }
  get ok() { const s = this[BODY].status; return s >= 200 && s < 300; }
  get statusText() { return this[BODY].statusText; }
  get headers() { return this[BODY].headers; }
  clone() {
    const r = this[BODY];
    if (bodyBusy(r.body)) throw new TypeError("Failed to execute 'clone' on 'Response': Response body is already used");
    return newResponse({ ...r, headers: r.headers[HL].list.map(e => e.slice()), body: cloneBody(r.body) }, r.headers[HL].guard);
  }
}
for (const k of ['error', 'redirect', 'json']) Object.defineProperty(Response, k, { enumerable: true });
bodied(Response);
tag(Response, 'Response');

// --------------------------------------------------------------- loads
let fetchSeq = 0;
const inflight = new Map();
// Ask the host for a resource; cb({error}|{status,statusText,headers,body,url}).
// With `stream`, cb hears {more, status, ...}, then {more, chunk}s, then {end}.
const hostFetch = (o, cb) => { const id = ++fetchSeq, trace = $.asyncTrace('fetch'), wrapped = K.timeResource(o.kind, o.url, cb); inflight.set(id, trace ? r => queueTask(() => wrapped(r), trace) : wrapped); $.post('fetch', JSON.stringify({ id, ...o })); return id; };
// Asks the host something, for a promise.
K.hostAsk = (what, o) => new Promise((res, rej) => { const id = ++fetchSeq; inflight.set(id, r => res(r.answer)); $.post('ask', JSON.stringify({ id, what, ...o })); });
const cancelLoad = id => { if (id && inflight.delete(id)) $.post('cancel', JSON.stringify({ id })); };
K.fetched = (id, r) => { if (r.documentStream) return K.documentChunk(r); if (r.revokeBlob) { blobs.delete(r.revokeBlob); ownedURLs?.delete(r.revokeBlob); } if (r.storage) K.storageNow(r.storage); if (r.cookies) K.cookiesNow(r.cookies); if (r.offline !== undefined) { const next = !!r.offline; if (next !== !!K.offline) { K.offline = next; fire(G, new Event(next ? 'offline' : 'online')); } } if (r.window) K.windowEvent(r.window); if (r.frameLoaded) K.frameLoaded(r.frameLoaded, r.stopped, r.failed); if (r.frameRemote) K.frameRemote(r.frameRemote); if (r.frameIntrinsic) K.frameIntrinsic(r.frameIntrinsic, r.size); if (r.service) K.serviceEvent(r.service); if (r.worker) K.workerEvent(r.worker); if (r.port) K.portEvent(r.port); if (r.broadcast) K.broadcast(r.broadcast); if (r.message !== undefined) K.workerMessage(r.message); if (r.run) K.workerRun(r.run); const cb = inflight.get(id); if (cb) { if (r.more === undefined) inflight.delete(id); cb(r); } };
// A data: URL as a response, or null.
const dataURL = (u, raster = false) => {
  const m = /^data:([^,]*),([^#]*)/.exec(u);
  if (!m) return null;
  let type = m[1].replace(/^[\t\n\f\r ]+|[\t\n\f\r ]+$/g, ''), body = unpct(m[2]);
  const b64 = /; *base64$/i.exec(type);
  if (raster && b64 && /^image\/(png|jpeg|webp)$/i.test(type.slice(0, b64.index))) {
    const image = $.decodeImage(body, -1, true);
    if (image) return {status:200, image};
  }
  if (b64) { type = type.slice(0, b64.index); try { body = atob(body); } catch { return null; } }
  if (type.startsWith(';')) type = 'text/plain' + type;
  const mime = parseMime(type);
  return { status: 200, statusText: 'OK', headers: [['content-type', mime ? mimeText(mime) : 'text/plain;charset=US-ASCII']], body, url: u };
};
// What a blob: URL stands for, by method and range.
const blobResponse = (url, method, range, b = blobs.get(url.split('#')[0])) => {
  if (!b || method !== 'GET') return null;
  const ct = parseMime(b.type) ? b.type : '';
  const head = [['content-length', String(b[BLOB_BYTES].length)], ['content-type', ct]];
  if (range === undefined) return { status: 200, statusText: 'OK', headers: head, body: b[BLOB_BYTES], url };
  const m = /^bytes[\t ]*=[\t ]*(\d*)[\t ]*-[\t ]*(\d*)[\t ]*$/.exec(range), n = b[BLOB_BYTES].length;
  if (!m || (m[1] === '' && m[2] === '') || (m[1] !== '' && m[2] !== '' && +m[1] > +m[2])) return null;
  const from = m[1] === '' ? Math.max(n - +m[2], 0) : +m[1], to = m[1] === '' || m[2] === '' ? n - 1 : Math.min(+m[2], n - 1);
  if (from >= n) return null;
  const body = b[BLOB_BYTES].slice(from, to + 1);
  return { status: 206, statusText: 'Partial Content', headers: [['content-length', String(body.length)], ['content-range', `bytes ${from}-${to}/${n}`], ['content-type', ct]], body, url };
};
const CONNECT_KINDS = ['fetch', 'xhr', 'eventsource'];
const loadURL = (o, cb) => {
  let r;
  const connects = CONNECT_KINDS.includes(o.kind);
  if (connects && !requestAllowed('connect', o.url)) r = { error: 'blocked by the Content Security Policy', refused: true };
  else if (/^data:/.test(o.url)) r = dataURL(o.url, o.kind === 'image') || { error: 'bad data URL' };
  else if (/^blob:/.test(o.url) && (o.blob || blobs.has(o.url.split('#')[0]))) {
    const ranges = (o.headers || []).filter(h => lc(h[0]) === 'range').map(h => h[1]);
    r = blobResponse(o.url, o.method || 'GET', ranges.length ? ranges.join(', ') : undefined, o.blob) || { error: 'blob not found' };
  }
  else if (!connects) return hostFetch(o, cb);
  else {
    let id = 0, checked = false;
    return id = hostFetch(o, x => {
      if (!checked && x.url) {
        checked = true;
        if (!requestAllowed('connect', o.url, x.url)) { cancelLoad(id); cb({ error: 'blocked by the Content Security Policy', refused: true }); return; }
      }
      cb(x);
    });
  }
  if (o.kind === 'module' && o.integrity && r.body !== undefined && !K.integrityMatches(o.integrity, r.body)) r = { error: 'net::ERR_FAILED' };
  if (r.body !== undefined && (o.kind === 'script' || o.kind === 'stylesheet' || (o.kind === 'module' && mimeOf({ list: lowerHeaders(r.headers || []) })?.essence !== 'application/wasm'))) r.body = unbom(r.body);
  const id = ++fetchSeq;
  inflight.set(id, cb);
  queueTask(() => { if (inflight.delete(id)) cb(r); }, 'fetch');
  return id;
};
// The headers a page may see of a response from elsewhere.
const exposedHeaders = (list, credentials) => {
  const names = new Set(['cache-control', 'content-language', 'content-length', 'content-type', 'expires', 'last-modified', 'pragma']);
  let all = false;
  // all of it is ignored if any of it isn't a name
  const said = list.filter(([k]) => lc(k) === 'access-control-expose-headers').flatMap(([, v]) => v.split(',')).map(v => v.replace(/^[ \t]+|[ \t]+$/g, '')).filter(Boolean);
  if (said.every(n => TOKEN.test(n))) for (const n of said) { if (n === '*' && credentials !== 'include') all = true; names.add(lc(n)); }
  return list.filter(([k]) => all || names.has(lc(k)));
};
const lowerHeaders = l => l.filter(([k]) => !/^set-cookie2?$/i.test(k)).map(([k, v]) => [lc(k), v]);
Object.defineProperty(G, 'fetch', { value: function fetch(input, init = undefined) {
  if (this !== undefined && this !== G) return rejectedWith(new TypeError("Illegal invocation"));
  if (arguments.length === 0) return rejectedWith(new TypeError("Failed to execute 'fetch' on 'Window': 1 argument required, but only 0 present."));
  return new Promise((res, rej) => {
    const req = new Request(input, init === undefined ? {} : init), r = req[BODY], sig = r.signal;
    if (sig[AB].aborted) { if (r.body && r.body.stream) quietly(cancelReadable(r.body.stream, sig[AB].reason)); rej(sig[AB].reason); return; }
    let id = 0, ctl = null, resBody = null, isOpaque = false, over = false;
    const reqReadRef = { reader: null };
    const stop = () => { over = true; sig[ALGOS].delete(abort); };
    const abort = () => {
      if (over) return;
      stop();
      const e = sig[AB].reason;
      cancelLoad(id);
      rej(e);
      if (reqReadRef.reader) {
        const rr = reqReadRef.reader;
        reqReadRef.reader = null;
        if (rr[ST].stream) quietly(cancelReadable(rr[ST].stream, e));
      } else if (r.body && r.body.stream && !bodyBusy(r.body)) quietly(cancelReadable(r.body.stream, e));
      if (ctl) {
        if (resBody && ctl[ST].stream[ST].state === 'readable') resBody.abortError = e;
        errorBytes(ctl, e);
      }
    };
    sig[ALGOS].add(abort);
    const bad = () => { stop(); rej(new TypeError('Failed to fetch')); };
    const bodySourceNull = !!(r.body && r.body.stream && r.body.bytes === null);
    const start = body => {
      if (over) return;
      const u = parseURL(r.url), same = originOf(u) === pageOrigin() || u.scheme === 'data' || u.scheme === 'blob';
      if (u.scheme !== 'http' && u.scheme !== 'https' && u.scheme !== 'data' && u.scheme !== 'blob') { queueTask(bad); return; }
      if (r.mode === 'same-origin' && !same) { queueTask(bad); return; }
      const list = r.headers[HL].list.map(e => [e[2] || e[0], e[1]]);
      id = loadURL({ kind: 'fetch', stream: true, url: r.url, blob: r.blob, method: r.method, headers: list, body, redirect: r.redirect, credentials: r.credentials, mode: r.mode, referrer: r.referrer, policy: r.referrerPolicy, cache: r.cache, integrity: r.integrity, keepalive: r.keepalive, bodySourceNull }, x => {
        if (over) return;
        if (x.error) { if (isOpaque) { stop(); return; } if (ctl) { stop(); errorBytes(ctl, new TypeError('network error')); } else bad(); return; }
        if (x.chunk !== undefined) { if (!isOpaque) enqueueBytes(ctl, unpack(x.chunk)); return; }
        if (x.end) { stop(); if (!isOpaque && ctl) { closeBytes(ctl); if (ctl[ST].into.length) respondWith(ctl, 0); } return; }
        if (x.opaque) { isOpaque = true; if (x.more === undefined) stop(); res(newResponse({ type: 'opaque', status: 0 }, 'immutable')); return; }
        const o = { status: x.status, statusText: x.statusText, url: x.url.split('#')[0], redirected: !!x.redirected, type: x.cors ? 'cors' : 'basic', headers: lowerHeaders(x.cors ? exposedHeaders(x.headers, r.credentials) : x.headers) };
        if (r.redirect === 'manual' && [301, 302, 303, 307, 308].includes(x.status)) { stop(); cancelLoad(id); res(newResponse({ type: 'opaqueredirect', status: 0, url: r.url.split('#')[0] }, 'immutable')); return; }
        if (NULL_BODY.includes(x.status) || r.method === 'HEAD' || r.method === 'CONNECT') { if (x.more === undefined) stop(); else { ctl = makeByteReadable(() => {}, () => resolvedWith(undefined), () => resolvedWith(undefined))[ST].ctl; } }
        else if (x.more === undefined) { stop(); o.body = { bytes: x.body, stream: null, used: false }; }
        else {
          const stream = makeByteReadable(() => {}, () => resolvedWith(undefined), () => { if (!over) { stop(); cancelLoad(id); } return resolvedWith(undefined); });
          ctl = stream[ST].ctl;
          resBody = { bytes: null, stream, used: false };
          o.body = resBody;
        }
        res(newResponse(o, 'immutable'));
      });
    };
    // A data URL supplies its own response. The upload may never close,
    // and no network request will consume it or acquire a reader.
    if (r.url.startsWith('data:')) start(null);
    else if (r.body && r.body.stream) {
      then(readAll(r.body.stream, reqReadRef), b => { reqReadRef.reader = null; start(b); }, e => { reqReadRef.reader = null; if (!over) { stop(); rej(e instanceof TypeError ? e : new TypeError('Failed to fetch')); } });
    }
    else start(r.body ? r.body.bytes : null);
  });
}, writable: true, configurable: true, enumerable: true });
const FLR = $.symbol('fetchLater');
let deferredBytes = 0;
class FetchLaterResult {
  constructor() { illegal(); }
  get activated() { if (!this || !this[FLR]) throw new TypeError('Illegal invocation'); return this[FLR].activated; }
}
tag(FetchLaterResult, 'FetchLaterResult');
Object.defineProperty(G, 'fetchLater', { value: function fetchLater(input, init = undefined) {
  if (this !== undefined && this !== G) throw new TypeError('Illegal invocation');
  need(1, arguments, "'fetchLater' on 'Window'");
  if (init !== undefined && init !== null && typeof init !== 'object') throw new TypeError("Failed to execute 'fetchLater' on 'Window': The provided value is not of type 'DeferredRequestInit'.");
  const opts = init || {};
  let activateAfter = null;
  if (opts.activateAfter !== undefined) {
    activateAfter = Number(opts.activateAfter);
    if (!Number.isFinite(activateAfter) || activateAfter < 0) throw new RangeError("Failed to execute 'fetchLater' on 'Window': activateAfter cannot be negative.");
  }
  const req = new Request(input, { ...opts, keepalive: true });
  const r = req[BODY], sig = r.signal;
  if (sig[AB].aborted) throw sig[AB].reason;
  if (!/^https?:/.test(r.url) || (r.body && r.body.bytes === null))
    throw new TypeError('Expected an HTTP URL and a non-streaming body');
  // The host can replace the document without running another page task.
  // Transfer the immutable request now, while the originating realm is live.
  const id = ++fetchSeq;
  const { url, method, redirect, credentials, mode, referrer, referrerPolicy: policy, cache, integrity } = r;
  const headers = r.headers[HL].list.map(e => [e[2] || e[0], e[1]]);
  const body = r.body?.bytes ?? null;
  const bytes = url.length + (body?.length || 0) + headers.reduce((n, [k,v]) => n + k.length + v.length, 0);
  if (deferredBytes + bytes > 65536) fail('QuotaExceededError', 'Deferred fetch queue is full');
  deferredBytes += bytes;
  const allowedByPolicy = requestAllowed('connect', url);
  if (allowedByPolicy) $.post('deferFetch', JSON.stringify({ id, url, method, headers, body, redirect, credentials, mode, referrer, policy, cache, integrity }));
  const state = { activated: false };
  const result = Object.create(FetchLaterResult.prototype);
  hide(result, FLR, state);
  let timer = 0;
  const finish = activate => {
    if (timer) clearTimeout(timer);
    sig[ALGOS].delete(cancel);
    deferredBytes -= bytes;
    state.activated = activate;
    if (allowedByPolicy) $.post('finishDeferred', JSON.stringify({ id, activate }));
  };
  const cancel = () => finish(false);
  sig[ALGOS].add(cancel);
  if (activateAfter !== null) timer = setTimeout(() => finish(true), activateAfter);
  return result;
}, writable: true, configurable: true, enumerable: true });

// ---------------------------------------------------------------- XHR
class XMLHttpRequestEventTarget extends EventTarget { constructor() { if (new.target === XMLHttpRequestEventTarget) illegal(); super(); } }
onHandlers(XMLHttpRequestEventTarget.prototype, ['loadstart', 'progress', 'abort', 'error', 'load', 'timeout', 'loadend']);
tag(XMLHttpRequestEventTarget, 'XMLHttpRequestEventTarget');
class XMLHttpRequestUpload extends XMLHttpRequestEventTarget { constructor() { illegal(); } }
tag(XMLHttpRequestUpload, 'XMLHttpRequestUpload');
const XR = $.symbol('xhr');
const noResponse = s => Object.assign(s, { status: 0, statusText: '', url: '', headers: [], body: '', failed: true, cache: undefined });
const xhrProgress = (t, type, loaded, total) => fire(t, new ProgressEvent(type, { lengthComputable: total !== 0, loaded, total }));
const xhrState = (x, n) => { x[XR].state = n; fireSimple(x, 'readystatechange'); };
// The request ended without a response.
const xhrFailed = (x, type, error) => {
  const s = x[XR];
  s.state = 4; s.sending = false;
  noResponse(s);
  clearTimeout(s.timer);
  if (s.sync) fail(error[0], error[1]);
  fireSimple(x, 'readystatechange');
  if (!s.uploaded) { s.uploaded = true; if (s.watched) { xhrProgress(s.upload, type, 0, 0); xhrProgress(s.upload, 'loadend', 0, 0); } }
  xhrProgress(x, type, 0, 0);
  xhrProgress(x, 'loadend', 0, 0);
};
const xhrMime = s => s.override || mimeOf({ list: s.headers }) || { essence: 'text/xml', params: new Map() };
const xhrText = s => {
  const m = xhrMime(s);
  let name = m.params.has('charset') ? encodingNamed(m.params.get('charset')) : null;
  const mark = markOf(s.body);
  if (mark) return decodeAll(s.body.slice(mark[1]), mark[0]);
  if (!name && s.type === '' && /^(text|application)\/xml$|\+xml$/.test(m.essence)) { const d = /^<\?xml\s[^>]*?encoding\s*=\s*["']([^"']+)/.exec(s.body); if (d) name = encodingNamed(d[1]); }
  return decodeAll(s.body, name || 'UTF-8');
};
const xhrDocument = s => {
  if (s.doc !== undefined) return s.doc;
  s.doc = null;
  const m = xhrMime(s), xml = /^(text|application)\/xml$|\+xml$/.test(m.essence);
  if (s.failed || !G.document || (!xml && m.essence !== 'text/html') || (s.type === '' && m.essence === 'text/html') ||
      s.method === 'HEAD' || [204, 205, 304].includes(s.status) || (xml && s.body === '')) return null;
  let name = m.params.has('charset') ? encodingNamed(m.params.get('charset')) : null;
  const mark = markOf(s.body);
  let body = s.body;
  if (mark) { name = mark[0]; body = body.slice(mark[1]); }
  if (!name && xml) { const d = /^<\?xml\s[^>]*?encoding\s*=\s*["']([^"']+)/.exec(body); if (d) name = encodingNamed(d[1]); }
  else if (!name) name = K.ask('declared', { text: body.slice(0, 65536) });
  const t = decodeAll(body, name || 'UTF-8');
  const d = xml ? xmlDocument(t, m.essence, s.url) : htmlDocument(t, s.url);
  if (xml && d.documentElement && $.name(d.documentElement) === 'parsererror') return null;
  d[DOC].charset = name || 'UTF-8';
  d[DOC].domain = G.location ? G.location.hostname : '';
  d[DOC].lastModified = headerGet({ list: s.headers }, 'last-modified') || null;
  return s.doc = d;
};
class XMLHttpRequest extends XMLHttpRequestEventTarget {
  constructor() {
    super();
    const upload = Object.create(XMLHttpRequestUpload.prototype);
    hide(this, XR, { state: 0, sending: false, sync: false, method: '', target: null, author: [], timeout: 0, credentials: false, type: '', upload, override: null, id: 0, timer: 0, ...noResponse({}) });
  }
  get readyState() { return this[XR].state; }
  open(method, url, async = true, username = undefined, password = undefined) {
    const s = this[XR], what = "Failed to execute 'open' on 'XMLHttpRequest'";
    need(2, arguments, "'open' on 'XMLHttpRequest'");
    let m = byteString(method);
    if (!TOKEN.test(m)) fail('SyntaxError', `${what}: '${m}' is not a valid HTTP method.`);
    if (/^(connect|trace|track)$/i.test(m)) fail('SecurityError', `${what}: '${m}' HTTP method is unsupported.`);
    if (/^(delete|get|head|options|post|put)$/i.test(m)) m = m.toUpperCase();
    const u = parseURL(usvOrThrow(url).toWellFormed(), parseURL(K.baseURL()), outEncoding());
    if (!u) fail('SyntaxError', `${what}: Invalid URL`);
    async = !!async;
    if (u.host !== null) { if (username !== undefined && username !== null) u.username = pct(usvOrThrow(username).toWellFormed(), USERSET); if (password !== undefined && password !== null) u.password = pct(usvOrThrow(password).toWellFormed(), USERSET); }
    if (!async && G.document && (s.timeout !== 0 || s.type !== '')) fail('InvalidAccessError', `${what}: Synchronous requests from a document must not set a timeout or response type.`);
    cancelLoad(s.id);
    clearTimeout(s.timer);
    s.request = null;
    noResponse(s);
    Object.assign(s, { sending: false, uploaded: false, method: m, target: hrefOf(u, true), sync: !async, author: [], watched: false, doc: undefined });
    s.blob = s.target.startsWith('blob:') ? blobs.get(s.target) : undefined;
    if (s.state !== 1) xhrState(this, 1);
  }
  setRequestHeader(name, value) {
    const s = this[XR];
    need(2, arguments, "'setRequestHeader' on 'XMLHttpRequest'");
    name = byteString(name); value = byteString(value);
    if (s.state !== 1 || s.sending) fail('InvalidStateError', "Failed to execute 'setRequestHeader' on 'XMLHttpRequest': The object's state must be OPENED.");
    value = trimHTTP(value);
    if (!TOKEN.test(name)) fail('SyntaxError', `Failed to execute 'setRequestHeader' on 'XMLHttpRequest': '${name}' is not a valid HTTP header field name.`);
    if (/[\0\r\n]/.test(value)) fail('SyntaxError', `Failed to execute 'setRequestHeader' on 'XMLHttpRequest': '${value}' is not a valid HTTP header field value.`);
    if (forbiddenHeader(lc(name), value)) return;
    const e = s.author.find(x => lc(x[0]) === lc(name));
    if (e) e[1] += ', ' + value; else s.author.push([name, value]);
  }
  get timeout() { return this[XR].timeout; }
  set timeout(v) { const s = this[XR]; if (s.sync && G.document && s.state !== 0) fail('InvalidAccessError', "Failed to set the 'timeout' property on 'XMLHttpRequest': Timeouts cannot be set for synchronous requests made from a document."); s.timeout = toULong(v); if (s.sending) this[XR].arm?.(); }
  get withCredentials() { return this[XR].credentials; }
  set withCredentials(v) { const s = this[XR]; if ((s.state !== 0 && s.state !== 1) || s.sending) fail('InvalidStateError', "Failed to set the 'withCredentials' property on 'XMLHttpRequest': The value may only be set if the object's state is UNSENT or OPENED."); s.credentials = !!v; }
  get upload() { return this[XR].upload; }
  send(body = null) {
    const s = this[XR], x = this;
    if (s.state !== 1 || s.sending) fail('InvalidStateError', "Failed to execute 'send' on 'XMLHttpRequest': The object's state must be OPENED.");
    let bytes = null;
    if (s.method === 'GET' || s.method === 'HEAD') body = null;
    if (body !== null && body !== undefined) {
      let type;
      const doc = $.isNode(body) && $.kind(body) === 9;
      if (doc) { const html = !isXML(body); bytes = utf8((html ? $.html(body, true) : xmlOf(body)).toWellFormed()); type = html ? 'text/html;charset=UTF-8' : 'application/xml;charset=UTF-8'; }
      else { const [b, t] = extractBody(body); bytes = b.bytes === null ? utf8(String(body)) : b.bytes; type = t; }
      const has = s.author.find(h => lc(h[0]) === 'content-type');
      if (has) { if (doc || (!bytesOf(body) && bytesOf(body) !== '')) { const m = parseMime(has[1]); if (m && m.params.has('charset') && lc(m.params.get('charset')) !== 'utf-8') { m.params.set('charset', 'UTF-8'); has[1] = mimeText(m); } } }
      else if (type !== null) s.author.push(['Content-Type', type]);
    }
    const up = s.upload;
    s.watched = ['loadstart', 'progress', 'abort', 'error', 'load', 'timeout', 'loadend'].some(t => listOf(up, t).length);
    s.uploaded = bytes === null || bytes === '';
    s.sending = true;
    s.doc = s.cache = undefined;
    const size = bytes === null ? 0 : bytes.length, request = s.request = {};
    const ask = { kind: 'xhr', url: s.target, method: s.method, headers: s.author, body: bytes, mode: 'cors', credentials: s.credentials ? 'include' : 'same-origin', upload: s.watched, redirect: 'follow' };
    const head = r => { s.failed = false; s.status = r.status; s.statusText = r.statusText; s.url = r.url.split('#')[0]; s.headers = lowerHeaders(r.cors ? exposedHeaders(r.headers, ask.credentials) : r.headers); s.body = ''; };
    const total = () => { const n = s.headers.some(h => h[0] === 'content-encoding') ? 0 : +(headerGet({ list: s.headers }, 'content-length') || 0); return Number.isFinite(n) ? n : 0; };
    if (s.sync) {
      let r;
      if (/^(data|blob):/.test(s.target)) r = !requestAllowed('connect', s.target) ? { error: 'csp' } : (/^data:/.test(s.target) ? dataURL(s.target) : blobResponse(s.target, s.method, undefined, s.blob)) || { error: 'bad' };
      else r = requestAllowed('connect', s.target) ? K.ask('load', { ...ask, timeout: s.timeout }) : { error: 'csp' };
      if (!r.error && r.url && !requestAllowed('connect', s.target, r.url)) r = { error: 'csp' };
      if (r.cookies) K.cookiesNow(r.cookies);
      if (r.error) { s.sending = false; s.state = 4; noResponse(s); if (r.error === 'timeout') xhrFailed(x, 'timeout', ['TimeoutError', `Failed to execute 'send' on 'XMLHttpRequest': Failed to load '${s.target}'.`]); xhrFailed(x, 'error', ['NetworkError', `Failed to execute 'send' on 'XMLHttpRequest': Failed to load '${s.target}'.`]); }
      head(r);
      s.body = r.body;
      s.state = 4;
      s.sending = false;
      fireSimple(x, 'readystatechange');
      xhrProgress(x, 'load', s.body.length, total());
      xhrProgress(x, 'loadend', s.body.length, total());
      return;
    }
    xhrProgress(x, 'loadstart', 0, 0);
    if (!s.uploaded && s.watched) xhrProgress(up, 'loadstart', 0, size);
    if (s.state !== 1 || !s.sending || s.request !== request) return;
    const began = Date.now();
    s.arm = () => { clearTimeout(s.timer); if (s.timeout) s.timer = setTimeout(() => { if (s.request !== request || !s.sending) return; cancelLoad(s.id); s.request = null; xhrFailed(x, 'timeout', []); }, Math.max(0, s.timeout - (Date.now() - began))); };
    s.arm();
    const uploaded = () => { if (s.uploaded) return; s.uploaded = true; if (s.watched) for (const t of ['progress', 'load', 'loadend']) { xhrProgress(up, t, size, size); if (s.request !== request) return; } };
    const finish = () => {
      clearTimeout(s.timer);
      s.sending = false;
      const n = s.body.length, t = total();
      s.state = 4;
      s.request = null;
      xhrProgress(x, 'progress', n, t);
      fireSimple(x, 'readystatechange');
      if (s.state === 4) xhrProgress(x, 'load', n, t);
      if (s.state === 4) xhrProgress(x, 'loadend', n, t);
    };
    let told = 0;
    s.id = loadURL({ ...ask, blob:s.blob, stream: true }, r => {
      if (s.request !== request) return;
      if (r.error) { s.request = null; xhrFailed(x, r.stopped ? 'abort' : 'error', []); return; }
      if (r.chunk !== undefined) {
        s.body += r.chunk;
        s.cache = undefined;
        if (s.state === 2) s.state = 3;
        fireSimple(x, 'readystatechange');
        if (s.request === request && Date.now() - told >= 50) { told = Date.now(); xhrProgress(x, 'progress', s.body.length, total()); }
        return;
      }
      if (r.end) { finish(); return; }
      uploaded();
      if (s.request !== request) return;
      head(r);
      xhrState(x, 2);
      if (s.request !== request || s.state !== 2 || r.more !== undefined) return;
      if (r.body) { s.body = r.body; xhrState(x, 3); if (s.request !== request || s.state !== 3) return; }
      finish();
    });
  }
  abort() {
    const s = this[XR], request = s.request;
    cancelLoad(s.id);
    clearTimeout(s.timer);
    if ((s.state === 1 && s.sending) || s.state === 2 || s.state === 3) { s.request = null; s.sync = false; xhrFailed(this, 'abort', []); }
    if (s.state === 4) { s.state = 0; noResponse(s); }
  }
  get responseURL() { return this[XR].url; }
  get status() { return this[XR].status; }
  get statusText() { return this[XR].statusText; }
  getResponseHeader(name) { need(1, arguments, "'getResponseHeader' on 'XMLHttpRequest'"); return headerGet({ list: this[XR].headers }, lc(byteString(name))); }
  getAllResponseHeaders() {
    const l = this[XR].headers, names = [...new Set(l.map(e => e[0]))].sort((a, b) => (uc(a) < uc(b) ? -1 : 1));
    return names.map(n => `${n}: ${headerGet({ list: l }, n)}\r\n`).join('');
  }
  overrideMimeType(mime) {
    const s = this[XR];
    need(1, arguments, "'overrideMimeType' on 'XMLHttpRequest'");
    if (s.state === 3 || s.state === 4) fail('InvalidStateError', "Failed to execute 'overrideMimeType' on 'XMLHttpRequest': MimeType cannot be overridden when the state is LOADING or DONE.");
    s.override = parseMime(str(mime)) || { essence: 'application/octet-stream', params: new Map() };
  }
  get responseType() { if (!this || !this[XR]) throw new TypeError('Illegal invocation'); return this[XR].type; }
  set responseType(v) {
    if (!this || !this[XR]) throw new TypeError('Illegal invocation');
    const s = this[XR];
    v = str(v);
    if (!['', 'arraybuffer', 'blob', 'document', 'json', 'text'].includes(v)) return;
    if (v === 'document' && !G.document) return;
    if (s.state === 3 || s.state === 4) fail('InvalidStateError', "Failed to set the 'responseType' property on 'XMLHttpRequest': The response type cannot be set if the object's state is LOADING or DONE.");
    if (G.document && s.sync && s.state !== 0) fail('InvalidAccessError', "Failed to set the 'responseType' property on 'XMLHttpRequest': The response type cannot be changed for synchronous requests made from a document.");
    s.type = v;
  }
  get response() {
    const s = this[XR];
    if (s.type === '' || s.type === 'text') return s.state !== 3 && s.state !== 4 ? '' : (s.cache ??= xhrText(s));
    if (s.state !== 4 || s.failed) return null;
    if (s.type === 'document') return xhrDocument(s);
    if (s.cache !== undefined) return s.cache;
    if (s.type === 'arraybuffer') return s.cache = unpack(s.body).buffer;
    if (s.type === 'blob') return s.cache = makeBlob(s.body, mimeText(xhrMime(s)));
    try { s.cache = JSON.parse(unbom(s.body)); } catch { s.cache = null; }
    return s.cache;
  }
  get responseText() { const s = this[XR]; if (s.type !== '' && s.type !== 'text') fail('InvalidStateError', "Failed to read the 'responseText' property from 'XMLHttpRequest': The value is only accessible if the object's 'responseType' is '' or 'text'."); return s.state !== 3 && s.state !== 4 ? '' : (s.cache ??= xhrText(s)); }
  get responseXML() { const s = this[XR]; if (s.type !== '' && s.type !== 'document') fail('InvalidStateError', "Failed to read the 'responseXML' property from 'XMLHttpRequest': The value is only accessible if the object's 'responseType' is '' or 'document'."); return s.state !== 4 ? null : xhrDocument(s); }
}
onHandlers(XMLHttpRequest.prototype, ['readystatechange']);
for (const [k, v] of [['UNSENT', 0], ['OPENED', 1], ['HEADERS_RECEIVED', 2], ['LOADING', 3], ['DONE', 4]]) for (const o of [XMLHttpRequest, XMLHttpRequest.prototype]) Object.defineProperty(o, k, { value: v, enumerable: true });
tag(XMLHttpRequest, 'XMLHttpRequest');
class EventSource extends EventTarget {
  constructor(u, o = undefined) {
    need(1, arguments, "'EventSource'");
    if (o !== undefined && o !== null && typeof o !== 'object' && typeof o !== 'function') throw new TypeError("Failed to construct 'EventSource': The provided value is not of type 'EventSourceInit'.");
    let url;
    const given = usv(u);
    try { url = new URL(given, K.baseURL()).href; } catch { fail('SyntaxError', `Failed to construct 'EventSource': Cannot open an EventSource to '${given}'. The URL is invalid.`); }
    super();
    // last: the last event ID string; buffer: what the latest id field set.
    hide(this, '_s', { url, origin: '', state: 0, last: '', buffer: '', retry: 3000, id: 0, timer: 0, with: !!o?.withCredentials });
    this._open();
  }
  get url() { return this._s.url; } get readyState() { return this._s.state; } get withCredentials() { return this._s.with; }
  _open() {
    const s = this._s;
    let bytes = '', type = '', data = [], first = true;
    // The connection was lost: try again, unless the error handler closes.
    const again = () => { if (s.state === 2) return; s.state = 0; fireSimple(this, 'error'); if (s.state === 0) s.timer = setTimeout(() => { if (s.state === 0) this._open(); }, s.retry); };
    // No use trying again.
    const give = () => { s.state = 2; cancelLoad(s.id); fireSimple(this, 'error'); };
    const line = l => {
      if (l === '') {
        s.last = s.buffer;
        if (data.length) fire(this, new MessageEvent(type || 'message', { data: data.join('\n'), origin: s.origin, lastEventId: s.last }));
        type = ''; data = [];
        return;
      }
      const m = /^([^:]*)(?:: ?([\s\S]*))?$/.exec(l), v = m[2] || '';
      if (m[1] === 'data') data.push(v); else if (m[1] === 'event') type = v; else if (m[1] === 'id') { if (!v.includes('\0')) s.buffer = v; } else if (m[1] === 'retry' && /^\d+$/.test(v)) s.retry = +v;
    };
    // Whole lines only, so no character is cut in half.
    const read = end => {
      let cut = Math.max(bytes.lastIndexOf('\n'), bytes.lastIndexOf('\r', bytes.length - 2));
      if (end && bytes.endsWith('\r')) cut = bytes.length - 1;
      if (cut < 0) return;
      let ready = unutf8(bytes.slice(0, cut + 1));
      bytes = bytes.slice(cut + 1);
      if (first) { first = false; if (ready.charCodeAt(0) === 0xfeff) ready = ready.slice(1); }
      for (const l of ready.replace(/\r\n?/g, '\n').split('\n').slice(0, -1)) { if (s.state === 2) return; line(l); }
    };
    // Only these schemes can be fetched at all.
    if (!/^(https?|data|blob):/.test(s.url)) { queueTask(() => { if (s.state !== 2) give(); }); return; }
    let id = '';
    for (const b of utf8(s.last)) id += String.fromCharCode(b);
    s.buffer = s.last;
    s.id = loadURL({ kind: 'eventsource', stream: true, url: s.url, method: 'GET', headers: id ? [['last-event-id', id]] : [], body: null, mode: 'cors', cache: 'no-store', credentials: s.with ? 'include' : 'same-origin' }, r => {
      if (s.state === 2) return;
      if (r.status !== undefined) {
        const type = mimeOf({ list: lowerHeaders(r.headers || []) })?.essence;
        if (r.status !== 200 || type !== 'text/event-stream') { give(); return; }
        s.origin = new URL(r.url || s.url).origin;
        s.state = 1;
        fireSimple(this, 'open');
        // A data: or blob: URL comes whole.
        if (r.more === undefined && s.state === 1) { bytes = r.body || ''; read(true); again(); }
        return;
      }
      if (r.chunk !== undefined) { bytes += r.chunk; read(false); return; }
      if (r.refused) { give(); return; }
      read(true);
      again();
    });
  }
  close() { const s = this._s; if (s.state === 2) return; s.state = 2; clearTimeout(s.timer); cancelLoad(s.id); }
}
onHandlers(EventSource.prototype, ['open', 'message', 'error']);
for (const [k, v] of [['CONNECTING', 0], ['OPEN', 1], ['CLOSED', 2]]) for (const o of [EventSource, EventSource.prototype]) Object.defineProperty(o, k, { value: v, enumerable: true });
tag(EventSource, 'EventSource');
const WS_STATE = $.symbol('ws');
const wsOf = o => { const s = o && o[WS_STATE]; if (!s) throw new TypeError('Illegal invocation'); return s; };
class WebSocket extends EventTarget {
  constructor(url, protocols = []) {
    const what = "Failed to construct 'WebSocket': ";
    if (!arguments.length) throw new TypeError(what + '1 argument required, but only 0 present.');
    url = usv(url);
    const list = protocols !== null && (typeof protocols === 'object' || typeof protocols === 'function') && typeof protocols[Symbol.iterator] === 'function' ? [...protocols].map(usv) : [usv(protocols)];
    if (arguments.length < 2 || protocols === undefined) list.length = 0;
    super();
    let u;
    try { u = new URL(url, K.baseURL()); } catch { fail('SyntaxError', `${what}The URL '${url}' is invalid.`); }
    if (u.protocol === 'http:') u.protocol = 'ws:'; else if (u.protocol === 'https:') u.protocol = 'wss:';
    if (u.protocol !== 'ws:' && u.protocol !== 'wss:') fail('SyntaxError', `${what}The URL's scheme must be either 'http', 'https', 'ws', or 'wss'. '${u.protocol.slice(0, -1)}' is not allowed.`);
    if (u.href.includes('#')) fail('SyntaxError', `${what}The URL contains a fragment identifier ('${u.hash.slice(1)}'). Fragment identifiers are not allowed in WebSocket URLs.`);
    list.forEach((p, i) => {
      if (!/^[!#$%&'*+\-.^\w`|~]+$/.test(p)) fail('SyntaxError', `${what}The subprotocol '${p}' is invalid.`);
      if (list.findIndex(x => lc(x) === lc(p)) < i) fail('SyntaxError', `${what}The subprotocol '${p}' is duplicated.`);
    });
    const s = { id: ++fetchSeq, url: u.href, state: 0, buffered: 0, protocol: '', extensions: '', binary: 'blob' };
    hide(this, WS_STATE, s);
    const says = data => fire(this, new MessageEvent('message', { data, origin: u.origin }));
    inflight.set(s.id, r => {
      if (r.opened) { if (s.state === 0) { s.state = 1; s.protocol = r.opened.protocol; s.extensions = r.opened.extensions; fireSimple(this, 'open'); } }
      else if (r.sent !== undefined) s.buffered = Math.max(0, s.buffered - r.sent);
      else if (r.text !== undefined) { if (s.state === 1) says(r.text); }
      else if (r.bytes !== undefined) { if (s.state === 1) says(s.binary === 'blob' ? makeBlob(r.bytes) : unpack(r.bytes).buffer); }
      else if (r.failed !== undefined) { s.state = 3; fireSimple(this, 'error'); }
      else if (r.closed) { s.state = 3; fire(this, new CloseEvent('close', { code: r.closed.code, reason: r.closed.reason, wasClean: r.closed.clean })); }
    });
    if (!requestAllowed('connect', s.url)) {
      s.state = 3;
      inflight.delete(s.id);
      queueTask(() => { fireSimple(this, 'error'); fire(this, new CloseEvent('close', { code: 1006, reason: '', wasClean: false })); });
      return;
    }
    $.post('socket', JSON.stringify({ id: s.id, url: s.url, protocols: list }));
  }
  get url() { return wsOf(this).url; }
  get readyState() { return wsOf(this).state; }
  get bufferedAmount() { return wsOf(this).buffered; }
  get extensions() { return wsOf(this).extensions; }
  get protocol() { return wsOf(this).protocol; }
  get binaryType() { return wsOf(this).binary; }
  set binaryType(v) { const s = wsOf(this); v = str(v); if (v === 'blob' || v === 'arraybuffer') s.binary = v; }
  send(data) {
    const s = wsOf(this);
    if (!arguments.length) throw new TypeError("Failed to execute 'send' on 'WebSocket': 1 argument required, but only 0 present.");
    if (s.state === 0) fail('InvalidStateError', "Failed to execute 'send' on 'WebSocket': Still in CONNECTING state.");
    const bytes = bytesOf(data), text = bytes === null ? usv(data) : undefined;
    s.buffered += bytes === null ? utf8(text).length : bytes.length;
    if (s.state === 1) $.post('socketSend', JSON.stringify(bytes === null ? { id: s.id, text } : { id: s.id, bytes }));
  }
  close(code = undefined, reason = undefined) {
    const s = wsOf(this), what = "Failed to execute 'close' on 'WebSocket': ";
    if (code !== undefined) {
      code = +code;
      code = Number.isNaN(code) ? 0 : Math.max(0, Math.min(65535, Math.round(code)));
      if (code !== 1000 && (code < 3000 || code > 4999)) fail('InvalidAccessError', `${what}The close code must be either 1000, or between 3000 and 4999. ${code} is neither.`);
    }
    if (reason !== undefined) {
      reason = usv(reason);
      if (utf8(reason).length > 123) fail('SyntaxError', `${what}The message must not be greater than 123 bytes.`);
      if (reason && code === undefined) code = 1000;
    }
    if (s.state >= 2) return;
    s.state = 2;
    $.post('socketClose', JSON.stringify({ id: s.id, code, reason }));
  }
}
onHandlers(WebSocket.prototype, ['open', 'message', 'error', 'close']);
for (const [k, v] of [['CONNECTING', 0], ['OPEN', 1], ['CLOSING', 2], ['CLOSED', 3]]) for (const o of [WebSocket, WebSocket.prototype]) Object.defineProperty(o, k, { value: v, enumerable: true });
tag(WebSocket, 'WebSocket');
