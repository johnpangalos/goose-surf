// ----------------------------------------------------------------- URL
const SPECIAL = { 'http:': '80', 'https:': '443', 'ws:': '80', 'wss:': '443', 'ftp:': '21', 'file:': '' };
// Bytes are kept as strings with one unit per byte.
const utf8 = s => $.utf8(s);
const unutf8 = b => $.unutf8(b);
const pctEncode = (s, keep) => { let o = ''; for (const c of s) o += keep.test(c) ? c : [...utf8(c)].map(x => '%' + x.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')).join(''); return o; };
const PATHC = /[!$%&'()*+,\-.\/0-9:;=@A-Z\[\]\\^_a-z|~]/, QUERYC = /[!$%&()*+,\-.\/0-9:;=?@A-Z\[\]\\^_`a-z{|}~]/, HASHC = /[!#$%&'()*+,\-.\/0-9:;=?@A-Z\[\]\\^_a-z{|}~]/, USERC = /[!$%&'()*+,\-.0-9A-Z_a-z~]/;
const normPath = p => { const out = []; const segs = p.split('/'); segs.forEach((s, i) => { const d = s.replace(/%2e/gi, '.'); if (d === '..') { if (out.length > 1) out.pop(); if (i === segs.length - 1) out.push(''); } else if (d === '.') { if (i === segs.length - 1) out.push(''); } else out.push(s); }); return out.join('/'); };
const parseURL = (input, base) => {
  let s = input.replace(/^[\0-\x20]+|[\0-\x20]+$/g, '').replace(/[\t\n\r]/g, '');
  let hash = '', search = '', bare = false;
  const h = s.indexOf('#');
  if (h >= 0) { hash = s.slice(h + 1); s = s.slice(0, h); hash = hash ? '#' + pctEncode(hash, HASHC) : ''; bare = !hash; }
  const m = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(s);
  const u = { protocol: '', username: '', password: '', hostname: '', port: '', pathname: '', search: '', hash, bare, opaque: false };
  const takeQuery = () => { const q = s.indexOf('?'); if (q >= 0) { search = s.slice(q + 1); s = s.slice(0, q); u.search = search ? '?' + pctEncode(search, QUERYC) : ''; return true; } return false; };
  const authority = rest => {
    let i = rest.search(/[\/\\]/);
    let auth = i < 0 ? rest : rest.slice(0, i), path = i < 0 ? '' : rest.slice(i);
    const at = auth.lastIndexOf('@');
    if (at >= 0) { const cred = auth.slice(0, at); auth = auth.slice(at + 1); const c = cred.indexOf(':'); u.username = pctEncode(c < 0 ? cred : cred.slice(0, c), USERC); u.password = c < 0 ? '' : pctEncode(cred.slice(c + 1), USERC); }
    const pm = /:(\d*)$/.exec(auth);
    if (pm && !/^\[[^\]]*$/.test(auth.slice(0, pm.index))) { auth = auth.slice(0, pm.index); if (pm[1] !== '') { if (+pm[1] > 65535) return false; u.port = String(+pm[1]) === SPECIAL[u.protocol] ? '' : String(+pm[1]); } }
    if (u.protocol in SPECIAL) { try { auth = decodeURIComponent(auth).toLowerCase(); } catch { return false; } if (auth === '' && u.protocol !== 'file:') return false; if (/[\s#%\/:<>?@\\^|]/.test(auth) && !auth.startsWith('[')) return false; if (/^\d+(\.\d+){0,3}$/.test(auth) && auth.split('.').some(x => +x > 255) && auth.includes('.')) return false; }
    u.hostname = auth;
    u.pathname = path;
    return true;
  };
  if (m && !(base && m[1].toLowerCase() + ':' === base.protocol && m[1].toLowerCase() + ':' in SPECIAL && !/^[\/\\]/.test(s.slice(m[0].length)))) {
    u.protocol = m[1].toLowerCase() + ':';
    s = s.slice(m[0].length);
    takeQuery();
    if (u.protocol in SPECIAL) {
      s = s.replace(/^[\/\\]*/, '');
      if (u.protocol === 'file:') { u.pathname = '/' + s; } else if (!authority(s)) return null;
      u.pathname = pctEncode(normPath(u.pathname.replace(/\\/g, '/') || '/'), PATHC);
    } else if (s.startsWith('//')) { if (!authority(s.slice(2))) return null; u.pathname = pctEncode(normPath(u.pathname), PATHC); }
    else { u.opaque = !s.startsWith('/'); u.pathname = s; }
    return u;
  }
  if (!base) return null;
  if (m) s = s.slice(m[0].length);
  if (base.opaque && (s !== '' || h < 0)) return null;
  const hasQ = takeQuery();
  u.protocol = base.protocol;
  if (u.protocol in SPECIAL) s = s.replace(/\\/g, '/');
  if (s.startsWith('//')) { if (!authority(s.slice(2))) return null; u.pathname = pctEncode(normPath(u.pathname || '/'), PATHC); return u; }
  u.username = base.username; u.password = base.password; u.hostname = base.hostname; u.port = base.port;
  if (s === '') { u.pathname = base.pathname; u.opaque = base.opaque; if (!hasQ) u.search = base.search; return u; }
  u.pathname = pctEncode(normPath(s.startsWith('/') ? s : base.pathname.slice(0, base.pathname.lastIndexOf('/') + 1) + s), PATHC);
  return u;
};
const UD = Symbol('url');
class URL {
  constructor(u, base) {
    let b = null;
    if (base !== undefined) { b = parseURL(str(base)); if (!b) throw new TypeError("Failed to construct 'URL': Invalid base URL"); }
    const r = parseURL(str(u), b);
    if (!r) throw new TypeError("Failed to construct 'URL': Invalid URL");
    hide(this, UD, r);
  }
  static canParse(u, b) { try { new URL(u, b); return true; } catch { return false; } }
  static parse(u, b) { try { return new URL(u, b); } catch { return null; } }
  static createObjectURL(b) { const id = `blob:${G.location.origin}/${crypto.randomUUID()}`; blobs.set(id, b); return id; }
  static revokeObjectURL(id) { blobs.delete(id); }
  get href() { const u = this[UD]; const special = u.protocol in SPECIAL; return u.protocol + (special || u.hostname ? '//' + (u.username ? u.username + (u.password ? ':' + u.password : '') + '@' : '') + u.hostname + (u.port ? ':' + u.port : '') : '') + u.pathname + u.search + (u.hash || (u.bare ? '#' : '')); }
  set href(v) { const r = parseURL(str(v)); if (!r) throw new TypeError('Invalid URL'); this[UD] = r; }
  get origin() { const u = this[UD]; return u.protocol in SPECIAL && u.protocol !== 'file:' ? u.protocol + '//' + this.host : 'null'; }
  get protocol() { return this[UD].protocol; } set protocol(v) { this[UD].protocol = str(v).replace(/:.*$/, '') + ':'; }
  get username() { return this[UD].username; } set username(v) { this[UD].username = pctEncode(str(v), USERC); } get password() { return this[UD].password; } set password(v) { this[UD].password = pctEncode(str(v), USERC); }
  get host() { const u = this[UD]; return u.hostname + (u.port ? ':' + u.port : ''); } set host(v) { const [h, p] = str(v).split(':'); this[UD].hostname = h; this.port = p || ''; }
  get hostname() { return this[UD].hostname; } set hostname(v) { this[UD].hostname = str(v); } get port() { return this[UD].port; } set port(v) { v = str(v); this[UD].port = v === SPECIAL[this[UD].protocol] ? '' : v; }
  get pathname() { return this[UD].pathname; } set pathname(v) { v = str(v); this[UD].pathname = pctEncode(normPath(v.startsWith('/') ? v : '/' + v), PATHC); }
  get search() { return this[UD].search; } set search(v) { v = str(v).replace(/^\?/, ''); this[UD].search = v ? '?' + pctEncode(v, QUERYC) : ''; if (this._sp) this._sp._l = parseQS(v); }
  get hash() { return this[UD].hash; } set hash(v) { v = str(v).replace(/^#/, ''); this[UD].hash = v ? '#' + pctEncode(v, HASHC) : ''; this[UD].bare = false; }
  get searchParams() { if (!this._sp) { hide(this, '_sp', new URLSearchParams(this.search)); hide(this._sp, '_u', this); } return this._sp; }
  toString() { return this.href; } toJSON() { return this.href; }
}
tag(URL, 'URL');
const blobs = new Map();
const decodeForm = s => { s = s.replace(/\+/g, ' '); try { return decodeURIComponent(s); } catch { return s.replace(/(%[0-9a-f]{2})+/gi, m => { try { return decodeURIComponent(m); } catch { return m; } }); } };
const encodeForm = s => encodeURIComponent(s).replace(/%20/g, '+').replace(/[!'()~]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase());
const parseQS = s => (s.replace(/^\?/, '') ? s.replace(/^\?/, '').split('&').filter(Boolean).map(p => { const i = p.indexOf('='); return i < 0 ? [decodeForm(p), ''] : [decodeForm(p.slice(0, i)), decodeForm(p.slice(i + 1))]; }) : []);
class URLSearchParams {
  constructor(i) { hide(this, '_l', i === undefined || i === null ? [] : typeof i === 'string' ? parseQS(i) : typeof i[Symbol.iterator] === 'function' ? [...i].map(([k, v]) => [str(k), str(v)]) : Object.entries(i).map(([k, v]) => [k, str(v)])); hide(this, '_u', null); }
  _ch() { if (this._u) { const s = this.toString(); this._u[UD].search = s ? '?' + s : ''; } }
  append(k, v) { this._l.push([str(k), str(v)]); this._ch(); } delete(k, v) { this._l = this._l.filter(e => e[0] !== str(k) || (v !== undefined && e[1] !== str(v))); this._ch(); }
  get(k) { const e = this._l.find(x => x[0] === str(k)); return e ? e[1] : null; } getAll(k) { return this._l.filter(x => x[0] === str(k)).map(x => x[1]); } has(k, v) { return this._l.some(x => x[0] === str(k) && (v === undefined || x[1] === str(v))); }
  set(k, v) { const i = this._l.findIndex(x => x[0] === str(k)); if (i < 0) this._l.push([str(k), str(v)]); else { this._l[i] = [str(k), str(v)]; this._l = this._l.filter((x, j) => j <= i || x[0] !== str(k)); } this._ch(); }
  sort() { this._l.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)); this._ch(); } get size() { return this._l.length; }
  forEach(f, t) { for (const [k, v] of this._l) f.call(t, v, k, this); } *entries() { yield* this._l.map(e => e.slice()); } *keys() { for (const e of this._l) yield e[0]; } *values() { for (const e of this._l) yield e[1]; }
  [Symbol.iterator]() { return this.entries(); } toString() { return this._l.map(([k, v]) => encodeForm(k) + '=' + encodeForm(v)).join('&'); }
}
tag(URLSearchParams, 'URLSearchParams');

// ---------------------------------------------------------------- fetch
class AbortSignal extends EventTarget {
  constructor() { super(); hide(this, '_a', false); hide(this, '_r', undefined); }
  get aborted() { return this._a; } get reason() { return this._r; } throwIfAborted() { if (this._a) throw this._r; }
  static abort(r) { const s = new AbortSignal(); s._a = true; s._r = r === undefined ? new DOMException('signal is aborted without reason', 'AbortError') : r; return s; }
  static timeout(ms) { const c = new AbortController(); setTimeout(() => c.abort(new DOMException('signal timed out', 'TimeoutError')), ms); return c.signal; }
  static any(list) { const c = new AbortController(); for (const s of list) { if (s.aborted) { c.abort(s.reason); break; } s.addEventListener('abort', () => c.abort(s.reason)); } return c.signal; }
}
onHandlers(AbortSignal.prototype, ['abort']);
tag(AbortSignal, 'AbortSignal');
class AbortController { constructor() { this.signal = new AbortSignal(); } abort(r) { const s = this.signal; if (s._a) return; s._a = true; s._r = r === undefined ? new DOMException('signal is aborted without reason', 'AbortError') : r; for (const f of s._algos || []) f(); fireSimple(s, 'abort'); } }
tag(AbortController, 'AbortController');
class Headers {
  constructor(i) { hide(this, '_m', new Map()); if (i) { if (i instanceof Headers) i.forEach((v, k) => this.append(k, v)); else if (typeof i[Symbol.iterator] === 'function') for (const [k, v] of i) this.append(k, v); else for (const k of Object.keys(i)) this.append(k, i[k]); } }
  append(k, v) { k = lc(k); v = str(v).trim(); if (!/^[!#$%&'*+\-.^_`|~0-9a-z]+$/.test(k)) throw new TypeError(`Failed to execute 'append' on 'Headers': Invalid name`); this._m.set(k, this._m.has(k) ? this._m.get(k) + ', ' + v : v); } set(k, v) { this._m.set(lc(k), str(v).trim()); } get(k) { const v = this._m.get(lc(k)); return v === undefined ? null : v; } has(k) { return this._m.has(lc(k)); } delete(k) { this._m.delete(lc(k)); } getSetCookie() { return []; }
  _s() { return [...this._m].sort((a, b) => (a[0] < b[0] ? -1 : 1)); } forEach(f, t) { for (const [k, v] of this._s()) f.call(t, v, k, this); } entries() { return this._s()[Symbol.iterator](); } *keys() { for (const e of this._s()) yield e[0]; } *values() { for (const e of this._s()) yield e[1]; } [Symbol.iterator]() { return this.entries(); }
}
tag(Headers, 'Headers');
class Blob {
  constructor(parts = [], o = {}) { hide(this, '_d', parts.map(p => (p instanceof Blob ? p._d : p && p.byteLength !== undefined ? pack(p) : utf8(str(p)))).join('')); this._type = lc(o.type || ''); hide(this, '_type', this._type); }
  get size() { return this._d.length; } get type() { return this._type; } text() { return Promise.resolve(unutf8(this._d)); } arrayBuffer() { return Promise.resolve(unpack(this._d).buffer); } bytes() { return Promise.resolve(unpack(this._d)); } slice(a, b, t = '') { const o = new Blob([], { type: t }); hide(o, '_d', this._d.slice(a, b)); return o; }
}
tag(Blob, 'Blob');
class File extends Blob { constructor(p, name, o = {}) { super(p, o); hide(this, 'name', str(name)); hide(this, 'lastModified', o.lastModified || Date.now()); hide(this, 'webkitRelativePath', ''); } }
tag(File, 'File');
tag(class TextEncoder { get encoding() { return 'utf-8'; } encode(s = '') { return unpack(utf8(str(s))); } encodeInto(s, a) { const b = this.encode(s).subarray(0, a.length); a.set(b); return { read: s.length, written: b.length }; } }, 'TextEncoder');
tag(class TextDecoder { constructor(e = 'utf-8') { this.encoding = lc(e) === 'utf8' ? 'utf-8' : lc(e); hide(this, '_rest', ''); } decode(b, o) {
  let s = this._rest + (b ? pack(b) : '');
  hide(this, '_rest', '');
  if (/^(iso-8859-1|latin1|windows-1252|ascii|us-ascii)$/.test(this.encoding)) return s;
  if (o && o.stream) { const m = /(?:[\xc0-\xdf]|[\xe0-\xef][\x80-\xbf]?|[\xf0-\xf7][\x80-\xbf]{0,2})$/.exec(s); if (m) { hide(this, '_rest', m[0]); s = s.slice(0, m.index); } }
  s = unutf8(s);
  return s.charCodeAt(0) === 0xfeff ? s.slice(1) : s;
} }, 'TextDecoder');
class FormData {
  constructor(form, submitter) { hide(this, '_l', []); if (form) K.formEntries(form, submitter, this._l); }
  append(k, v, n) { this._l.push([str(k), v instanceof Blob ? (n ? new File([v], n, { type: v.type }) : v) : str(v)]); } delete(k) { this._l = this._l.filter(e => e[0] !== str(k)); } get(k) { const e = this._l.find(x => x[0] === str(k)); return e ? e[1] : null; } getAll(k) { return this._l.filter(x => x[0] === str(k)).map(x => x[1]); } has(k) { return this._l.some(x => x[0] === str(k)); }
  set(k, v) { const i = this._l.findIndex(x => x[0] === str(k)); v = v instanceof Blob ? v : str(v); if (i < 0) this._l.push([str(k), v]); else { this._l[i] = [str(k), v]; this._l = this._l.filter((x, j) => j <= i || x[0] !== str(k)); } }
  forEach(f, t) { for (const [k, v] of this._l) f.call(t, v, k, this); } *entries() { yield* this._l; } *keys() { for (const e of this._l) yield e[0]; } *values() { for (const e of this._l) yield e[1]; } [Symbol.iterator]() { return this.entries(); }
}
tag(FormData, 'FormData');
const multipart = list => { const b = '----WebKitFormBoundary' + Math.random().toString(36).slice(2, 18); let s = ''; for (const [k, v] of list) s += `--${b}\r\nContent-Disposition: form-data; name="${utf8(k)}"` + (v instanceof Blob ? `; filename="${utf8(v.name || 'blob')}"\r\nContent-Type: ${v.type || 'application/octet-stream'}\r\n\r\n${v._d}\r\n` : `\r\n\r\n${utf8(v)}\r\n`); return [s + `--${b}--\r\n`, 'multipart/form-data; boundary=' + b]; };
const parseMultipart = (t, type) => {
  const m = /boundary=(?:"([^"]+)"|([^;\s]+))/i.exec(type);
  if (!m) throw new TypeError('Failed to fetch');
  const out = [];
  for (const part of ('\r\n' + t).split('\r\n--' + (m[1] || m[2])).slice(1)) {
    if (part.startsWith('--')) break;
    const i = part.indexOf('\r\n\r\n');
    if (i < 0) throw new TypeError('Failed to fetch');
    const head = unutf8(part.slice(0, i)), body = part.slice(i + 4), name = /\bname="([^"]*)"/i.exec(head), file = /\bfilename="([^"]*)"/i.exec(head);
    if (!name) throw new TypeError('Failed to fetch');
    if (!file) { out.push([name[1], unutf8(body)]); continue; }
    const f = new File([], file[1], { type: (/content-type:\s*([^\r\n]+)/i.exec(head) || [])[1] || 'text/plain' });
    hide(f, '_d', body);
    out.push([name[1], f]);
  }
  return out;
};
const bodyOf = b => { if (b === null || b === undefined) return [null, null]; if (typeof b === 'string') return [utf8(b), 'text/plain;charset=UTF-8']; if (b instanceof URLSearchParams) return [b.toString(), 'application/x-www-form-urlencoded;charset=UTF-8']; if (b instanceof FormData) return multipart(b._l); if (b instanceof Blob) return [b._d, b.type || null]; if (b.byteLength !== undefined) return [pack(b), null]; return [utf8(str(b)), 'text/plain;charset=UTF-8']; };
class Body {
  _take() { if (this._used) return Promise.reject(new TypeError('body stream already read')); if (this._b !== null) hide(this, '_used', true); return Promise.resolve(this._b === null ? '' : this._b); }
  get bodyUsed() { return !!this._used; } get body() { return this._b === null ? null : { getReader: () => { let d = false; return { read: () => Promise.resolve(d ? { done: true, value: undefined } : (d = true, { done: false, value: unpack(this._b) })), cancel() { return Promise.resolve(); }, releaseLock() {} }; } }; }
  text() { return this._take().then(unutf8); } json() { return this._take().then(t => JSON.parse(unutf8(t))); } blob() { return this._take().then(t => { const b = new Blob([], { type: this.headers.get('content-type') || '' }); hide(b, '_d', t); return b; }); } arrayBuffer() { return this._take().then(t => unpack(t).buffer); } bytes() { return this._take().then(unpack); } formData() { const type = this.headers.get('content-type') || ''; return this._take().then(t => { const f = new FormData(); f._l = /^multipart\/form-data/i.test(type) ? parseMultipart(t, type) : parseQS(unutf8(t)); return f; }); }
}
class Request extends Body {
  constructor(i, o) { super(); o = o || {}; const r = i instanceof Request ? i : null; let m = str(o.method || (r ? r.method : 'GET')); if (/^(get|post|put|delete|head|options)$/i.test(m)) m = m.toUpperCase(); hide(this, 'url', r ? r.url : new URL(str(i), K.baseURL()).href); hide(this, 'method', m); hide(this, 'headers', new Headers(o.headers || (r ? r.headers : undefined))); const [b, t] = o.body !== undefined ? bodyOf(o.body) : [r ? r._b : null, null]; hide(this, '_b', b); if (t && !this.headers.has('content-type')) this.headers.set('content-type', t); hide(this, 'signal', o.signal || (r ? r.signal : new AbortSignal())); hide(this, 'credentials', o.credentials || (r ? r.credentials : 'same-origin')); hide(this, 'mode', o.mode || (r ? r.mode : 'cors')); hide(this, 'redirect', o.redirect || 'follow'); hide(this, 'cache', o.cache || 'default'); if ((m === 'GET' || m === 'HEAD') && b !== null) throw new TypeError("Failed to construct 'Request': Request with GET/HEAD method cannot have body."); }
  clone() { return new Request(this); }
}
tag(Request, 'Request');
const RAW = Symbol('raw body');
class Response extends Body {
  constructor(b, o) { super(); o = o || {}; const [t, ct] = b && b[RAW] !== undefined ? [b[RAW], null] : bodyOf(b); hide(this, '_b', t); hide(this, 'status', o.status === undefined ? 200 : o.status); hide(this, 'statusText', o.statusText || ''); hide(this, 'headers', new Headers(o.headers)); if (ct && !this.headers.has('content-type')) this.headers.set('content-type', ct); hide(this, 'url', ''); hide(this, 'redirected', false); hide(this, 'type', 'default'); }
  get ok() { return this.status >= 200 && this.status < 300; }
  clone() {
    if (this.bodyUsed) throw new TypeError('body stream already read');
    const r = new Response(this._b === null ? null : { [RAW]: this._b }, { status: this.status, statusText: this.statusText, headers: this.headers });
    for (const key of ['url', 'type', 'redirected']) hide(r, key, this[key]);
    return r;
  }
  static json(d, o) { const r = new Response(JSON.stringify(d), o); r.headers.set('content-type', 'application/json'); return r; } static error() { const r = new Response(null, { status: 0 }); hide(r, 'type', 'error'); return r; } static redirect(u, s = 302) { return new Response(null, { status: s, headers: { location: u } }); }
}
tag(Response, 'Response');
let fetchSeq = 0;
const inflight = new Map();
// Ask the host for a resource; cb({error}|{status,statusText,headers,body,url}).
const hostFetch = (o, cb) => { const id = ++fetchSeq; inflight.set(id, cb); $.post('fetch', JSON.stringify({ id, ...o })); return id; };
K.fetched = (id, r) => { if (r.cookies) K.cookiesNow(r.cookies); if (r.window) K.windowEvent(r.window); if (r.frameLoaded) K.frameLoaded(r.frameLoaded); if (r.worker) K.workerEvent(r.worker); if (r.message !== undefined) K.workerMessage(r.message); if (r.run) K.workerRun(r.run); const cb = inflight.get(id); if (cb) { if (r.more === undefined) inflight.delete(id); cb(r); } };
const dataURL = u => { const m = /^data:([^,]*?)(;base64)?,(.*)$/s.exec(u); if (!m) return null; let d; try { d = m[2] ? atob(decodeURIComponent(m[3])) : unescape(m[3]); } catch { d = m[3]; } return { status: 200, statusText: 'OK', headers: [['content-type', m[1] || 'text/plain;charset=US-ASCII']], body: d, url: u }; };
const loadURL = (o, cb) => {
  let r;
  if (o.url.startsWith('data:')) r = dataURL(o.url) || { error: 'bad data URL' };
  else if (o.url.startsWith('blob:')) { const b = blobs.get(o.url); r = b ? { status: 200, statusText: 'OK', headers: [['content-type', b.type]], body: b._d, url: o.url } : { error: 'blob not found' }; }
  else return hostFetch(o, cb);
  if (r.body !== undefined && (o.kind === 'script' || o.kind === 'stylesheet')) r.body = unutf8(r.body);
  Promise.resolve().then(() => cb(r));
  return 0;
};
expose('fetch', function fetch(i, o) {
  return new Promise((res, rej) => {
    let r;
    try { r = new Request(i, o); } catch (e) { rej(e); return; }
    const sig = r.signal;
    if (sig.aborted) { rej(sig.reason); return; }
    const id = loadURL({ kind: 'fetch', url: r.url, method: r.method, headers: [...r.headers], body: r._b, redirect: r.redirect, credentials: r.credentials, mode: r.mode }, x => {
      if (x.error) { rej(new TypeError('Failed to fetch')); return; }
      if (x.opaque) { const out = new Response(null, { status: 0 }); hide(out, 'type', 'opaque'); res(out); return; }
      const out = new Response([101, 204, 205, 304].includes(x.status) ? null : { [RAW]: x.body }, { status: x.status, statusText: x.statusText, headers: x.headers });
      hide(out, 'url', x.url); hide(out, 'redirected', x.url !== r.url); hide(out, 'type', 'basic');
      res(out);
    });
    sig.addEventListener('abort', () => { inflight.delete(id); rej(sig.reason); });
  });
});
class XMLHttpRequestEventTarget extends EventTarget {}
onHandlers(XMLHttpRequestEventTarget.prototype, ['abort', 'error', 'load', 'loadend', 'loadstart', 'progress', 'timeout']);
tag(XMLHttpRequestEventTarget, 'XMLHttpRequestEventTarget');
class XMLHttpRequest extends XMLHttpRequestEventTarget {
  constructor() { super(); this.readyState = 0; this.status = 0; this.statusText = ''; this.responseText = ''; this.responseURL = ''; this.responseType = ''; this.timeout = 0; this.withCredentials = false; hide(this, '_h', new Headers()); hide(this, 'upload', new XMLHttpRequestEventTarget()); }
  _rs(n) { this.readyState = n; fireSimple(this, 'readystatechange'); }
  _resetResponse() {
    this.status = 0; this.statusText = ''; this.responseText = ''; this.responseURL = '';
    for (const key of ['_rh', '_b', '_j', '_ab']) hide(this, key, undefined);
  }
  open(m, u) {
    const method = str(m).toUpperCase(), url = new URL(str(u), K.baseURL()).href;
    if (this._request) inflight.delete(this._request.id);
    hide(this, '_request', null);
    this._resetResponse();
    hide(this, '_m', method); hide(this, '_u', url); hide(this, '_h', new Headers());
    if (this.readyState !== 1) this._rs(1);
  }
  setRequestHeader(k, v) { if (this.readyState !== 1 || this._request) fail('InvalidStateError', "Failed to execute 'setRequestHeader' on 'XMLHttpRequest': The object's state must be OPENED."); this._h.append(k, v); }
  send(b) {
    if (this.readyState !== 1 || this._request) fail('InvalidStateError', "Failed to execute 'send' on 'XMLHttpRequest': The object's state must be OPENED.");
    const [d, t] = bodyOf(b);
    if (t && !this._h.has('content-type')) this._h.set('content-type', t);
    const request = { id: 0 };
    hide(this, '_request', request);
    fire(this, new ProgressEvent('loadstart'));
    if (this._request !== request) return;
    request.id = loadURL({ kind: 'xhr', url: this._u, method: this._m, headers: [...this._h], body: d, credentials: this.withCredentials ? 'include' : 'same-origin' }, x => {
      if (this._request !== request) return;
      if (x.error) {
        hide(this, '_request', null);
        this._rs(4);
        fire(this, new ProgressEvent('error'));
        fire(this, new ProgressEvent('loadend'));
        return;
      }
      hide(this, '_rh', new Headers(x.headers)); this.status = x.status; this.statusText = x.statusText; this.responseURL = x.url;
      this._rs(2);
      if (this._request !== request) return;
      this._rs(3);
      if (this._request !== request) return;
      hide(this, '_b', x.body || ''); if (this.responseType === '' || this.responseType === 'text') this.responseText = unutf8(this._b);
      const n = this._b.length;
      hide(this, '_request', null);
      this._rs(4);
      for (const e of ['progress', 'load', 'loadend']) fire(this, new ProgressEvent(e, { loaded: n, total: n }));
    });
  }
  get response() { if (this.responseType === 'json') try { return this._j === undefined ? hide(this, '_j', JSON.parse(unutf8(this._b))) : this._j; } catch { return null; } if (this.responseType !== '' && this.readyState !== 4) return null; if (this.responseType === 'arraybuffer') return this._ab || hide(this, '_ab', unpack(this._b).buffer); if (this.responseType === 'blob') { const b = new Blob([], { type: this.getResponseHeader('content-type') || '' }); hide(b, '_d', this._b); return b; } if (this.responseType === 'document') return new DOMParser().parseFromString(unutf8(this._b), 'text/html'); return this.responseText; }
  get responseXML() { return null; }
  abort() {
    const request = this._request;
    if (request) {
      inflight.delete(request.id);
      hide(this, '_request', null);
      this._resetResponse();
      this._rs(4);
      fire(this, new ProgressEvent('abort'));
      fire(this, new ProgressEvent('loadend'));
    }
    if (this.readyState === 4) {
      this.readyState = 0;
      this._resetResponse();
    }
  }
  getResponseHeader(k) { return this._rh ? this._rh.get(k) : null; } getAllResponseHeaders() { return this._rh ? [...this._rh].map(([k, v]) => `${k}: ${v}\r\n`).join('') : ''; } overrideMimeType() {}
}
onHandlers(XMLHttpRequest.prototype, ['readystatechange']);
for (const [k, v] of [['UNSENT', 0], ['OPENED', 1], ['HEADERS_RECEIVED', 2], ['LOADING', 3], ['DONE', 4]]) { XMLHttpRequest[k] = v; XMLHttpRequest.prototype[k] = v; }
tag(XMLHttpRequest, 'XMLHttpRequest');
class EventSource extends EventTarget {
  constructor(u, o = {}) {
    super();
    hide(this, '_s', { url: new URL(str(u), K.baseURL()).href, state: 0, last: '', retry: 3000, id: 0, timer: 0, with: !!o.withCredentials });
    this._open();
  }
  get url() { return this._s.url; } get readyState() { return this._s.state; } get withCredentials() { return this._s.with; }
  _open() {
    const s = this._s;
    let text = '', bytes = '', type = '', data = [];
    const again = () => { if (s.state === 2) return; s.state = 0; fireSimple(this, 'error'); if (s.state === 0) s.timer = setTimeout(() => this._open(), s.retry); };
    const line = l => {
      if (l === '') {
        if (data.length) fire(this, new MessageEvent(type || 'message', { data: data.join('\n'), origin: new URL(s.url).origin, lastEventId: s.last }));
        type = ''; data = [];
        return;
      }
      const m = /^([^:]*)(?:: ?([\s\S]*))?$/.exec(l), v = m[2] || '';
      if (m[1] === 'data') data.push(v); else if (m[1] === 'event') type = v; else if (m[1] === 'id') s.last = v; else if (m[1] === 'retry' && /^\d+$/.test(v)) s.retry = +v;
    };
    s.id = loadURL({ kind: 'eventsource', url: s.url, method: 'GET', headers: [['cache-control', 'no-cache'], ...(s.last ? [['last-event-id', s.last]] : [])], body: null, credentials: s.with ? 'include' : 'same-origin' }, r => {
      if (s.state === 2) return;
      if (r.status !== undefined) {
        if (r.status !== 200 || !/^text\/event-stream/i.test((r.headers.find(h => lc(h[0]) === 'content-type') || [])[1] || '')) { s.state = 2; $.post('cancel', JSON.stringify({ id: s.id })); inflight.delete(s.id); fireSimple(this, 'error'); return; }
        s.state = 1;
        fireSimple(this, 'open');
        return;
      }
      if (r.chunk === undefined) { again(); return; }
      bytes += r.chunk;
      // whole lines only, so no character is cut in half
      const cut = Math.max(bytes.lastIndexOf('\n'), bytes.lastIndexOf('\r', bytes.length - 2));
      if (cut < 0) return;
      const ready = unutf8(bytes.slice(0, cut + 1));
      bytes = bytes.slice(cut + 1);
      for (const l of ready.replace(/\r\n?/g, '\n').split('\n').slice(0, -1)) { line(l); if (s.state === 2) return; }
    });
  }
  close() { const s = this._s; if (s.state === 2) return; s.state = 2; clearTimeout(s.timer); inflight.delete(s.id); $.post('cancel', JSON.stringify({ id: s.id })); }
}
onHandlers(EventSource.prototype, ['open', 'message', 'error']);
for (const [k, v] of [['CONNECTING', 0], ['OPEN', 1], ['CLOSED', 2]]) { EventSource[k] = v; EventSource.prototype[k] = v; }
tag(EventSource, 'EventSource');
class FileReader extends EventTarget { constructor() { super(); this.readyState = 0; this.result = null; this.error = null; } _go(f) { Promise.resolve().then(() => { this.result = f(); this.readyState = 2; fire(this, new ProgressEvent('load')); fire(this, new ProgressEvent('loadend')); }); } readAsText(b) { this._go(() => unutf8(b._d)); } readAsDataURL(b) { this._go(() => `data:${b.type || 'application/octet-stream'};base64,${btoa(b._d)}`); } readAsArrayBuffer(b) { this._go(() => unpack(b._d).buffer); } readAsBinaryString(b) { this._go(() => b._d); } abort() {} }
onHandlers(FileReader.prototype, ['load', 'loadend', 'error', 'progress', 'loadstart', 'abort']);
tag(FileReader, 'FileReader');
class WebSocket extends EventTarget { constructor(u) { super(); this.url = new URL(str(u), K.baseURL()).href; this.readyState = 0; setTimeout(() => { this.readyState = 3; fireSimple(this, 'error'); fire(this, new CloseEvent('close', { code: 1006 })); }, 0); } send() { fail('InvalidStateError', 'Still in CONNECTING state.'); } close() { this.readyState = 3; } }
onHandlers(WebSocket.prototype, ['open', 'message', 'error', 'close']);
for (const [k, v] of [['CONNECTING', 0], ['OPEN', 1], ['CLOSING', 2], ['CLOSED', 3]]) { WebSocket[k] = v; WebSocket.prototype[k] = v; }
tag(WebSocket, 'WebSocket');
