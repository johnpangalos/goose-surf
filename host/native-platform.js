const process = {env:{get KS_TOUCH() { return bridge(20); }}};
const performance = {now: () => Date.now()};
const setImmediate = fn => setTimeout(fn, 0);
const now = () => performance.now() / 1000;
const safeDecode = s => { try { return decodeURIComponent(s); } catch { return s; } };
const basename = path => path.split('/').pop();
const extname = path => /\.[^.]*$/.exec(basename(path))?.[0] ?? '';
const newId = () => bridge(21);
const transportFetch = fetch;
let handshake;
const subscribe = (name, fn) => { if (name === 'undici:websocket:open') handshake = fn; };
const shaBase64 = (bits, bytes) => bridge(24, bits, btoa(bytes.bytes));
const str = String, embedder = null;
const need = (n, args) => { if (args.length < n) throw TypeError('Missing argument'); };
const hide = (o, k, v) => Object.defineProperty(o, k, {value:v, writable:true});
const tag = (c, name) => hide(c.prototype, Symbol.toStringTag, name);
// The controller asks for the same absolute URL during request setup,
// cookie lookup, policy checks and frame commit. Share only parsed records.
// URL setters can mutate the path, so every URL gets its own copy.
const parsedURLs = new Map();
const $ = {
  parseAbsoluteURL(text) {
    if (text.length > 2048 || !(text.startsWith('http:') || text.startsWith('https:'))) return parseURL(text);
    let u = parsedURLs.get(text);
    if (!u) {
      u = parseURL(text);
      if (!u || u.username || u.password) return u;
      if (parsedURLs.size >= 32) parsedURLs.clear();
      parsedURLs.set(text, u);
    }
    return { scheme:u.scheme, username:u.username, password:u.password, host:u.host, port:u.port,
      path:typeof u.path === 'string' ? u.path : u.path.slice(), query:u.query, fragment:u.fragment };
  },
  symbol: Symbol,
  encodeText: (name, text) => bridge(29, 0, name, text),
  utf8: s => unescape(encodeURIComponent(s)),
  unutf8: b => decodeURIComponent(escape(b)),
};
const domainToASCII = s => bridge(12, 0, s);
const domainToUnicode = s => bridge(12, 1, s);
const nativeDomain = text => toASCIICompat(text, domainToASCII, domainToUnicode);
const K = {ask: (what, o) => { if (what === 'domain') return nativeDomain(o.text); }};
const engines = new Map();
class Process {
  constructor() {
    this.id = bridge(5);
    if (this.id < 0) throw Error('Cannot start page engine');
    engines.set(this.id, this);
  }
  on(name, fn) { this[name] = fn; }
  writeLine(text) { bridge(6, this.id, text); }
  kill() { engines.delete(this.id); bridge(7, this.id); }
}
function sceneKey(png) { return atob(bridge(24,256,png)).slice(0,8); }
function sceneAsset() {
  const data = bridge(27);
  if (typeof data !== 'string') throw Error('scene-host Wasm is unavailable');
  return {wasm:Buffer.from(data,'base64'),sha256:hashHex(data)};
}
function scriptHash(text) { return hashHex(btoa($.utf8(text.toWellFormed()))); }
function hashHex(data) {
  const bytes = atob(bridge(24,256,data));
  let hex = '';
  for (let i=0; i<bytes.length; i++) hex += bytes.charCodeAt(i).toString(16).padStart(2,'0');
  return hex;
}
const intlRequest = json => bridge(25, 0, json);
async function answer(network, frame, o) {
  switch (o.what) {
    case 'editing': return {text: bridge(10)};
    case 'cachedFont': return network.loadForPage(frame, { ...o, freshFont:true }, { control() {} });
    case 'load': return network.loadForPage(frame, o, {control() {}});
    case 'domain': return nativeDomain(o.text);
    case 'font': return bridge(23, o.cp * 8 + (o.bold ? 1 : 0) + (o.emoji ? 2 : 0) + (o.mono ? 4 : 0)) || null;
    case 'intl': return nativeIntl(o, intlRequest);
    case 'hash': return {hash:bridge(24, Number(o.bits), btoa($.utf8(o.text)))};
    case 'cryptoCapabilities': return o.query ? { supported: false } : { native: true, keys: !!bridge(26) };
    case 'crypto': {
      if (o.method !== 'digest') return nativeKeyOperation(frame.page.context, o);
      const [alg, bytes] = o.args;
      const match = /^sha-(1|256|384|512)$/i.exec(typeof alg === 'string' ? alg : alg.name);
      if (!match) return {error:'NotSupportedError', message:'Unrecognized digest algorithm'};
      return {value:{b:atob(bridge(24, Number(match[1]), btoa(bytes.b)))}};
    }
    case 'encoding': return encodingOf(o.label);
    case 'declared': return inMeta(o.text);
    default: return null;
  }
}

class AbortController {
  constructor() {
    this.callbacks = [];
    this.signal = {aborted:false, addEventListener: (_, fn) => this.callbacks.push(fn)};
  }
  abort() {
    if (this.signal.aborted) return;
    this.signal.aborted = true;
    for (const fn of this.callbacks) fn();
  }
}
class Headers extends Map {
  constructor(init) {
    super();
    if (init) for (const [k, v] of Array.isArray(init) ? init : Object.entries(init)) this.append(k, v);
  }
  set(k, v) { return super.set(k.toLowerCase(), String(v)); }
  append(k, v) { const key = k.toLowerCase(); return super.set(key, this.has(key) ? this.get(key) + ', ' + v : String(v)); }
}

class Buffer {
  constructor(bytes) {
    this.bytes = bytes;
    this.length = bytes.length;
    for (let i = 0; i < Math.min(bytes.length, 32); i++) this[i] = bytes.charCodeAt(i);
  }
  static byteLength(text) { return $.utf8(text).length; }
  static alloc(size) { return new Buffer('\0'.repeat(size)); }
  static from(text, encoding) {
    if (text instanceof Buffer) return text;
    return new Buffer(encoding === 'base64' ? atob(text) : encoding === 'latin1' ? text : $.utf8(text));
  }
  static concat(parts) { return new Buffer(parts.map(b => b.bytes).join('')); }
  // The host stores immutable bytes as Latin-1, one code unit per byte.
  subarray(start, end) { return new Buffer(this.bytes.slice(start, end)); }
  toString(encoding, start, end) {
    const bytes = this.bytes.slice(start, end);
    // CDP previews arbitrary request bytes as text. Use replacement
    // characters for malformed UTF-8, leaving the upload bytes intact.
    return encoding === 'base64' ? btoa(bytes) : encoding === 'latin1' ? bytes : bridge(28, 0, 'UTF-8', bytes);
  }
  some(fn) { for (let i = 0; i < this.length; i++) if (fn(this.bytes.charCodeAt(i))) return true; return false; }
  readUInt32BE(i) { return this[i]*16777216 + this[i+1]*65536 + this[i+2]*256 + this[i+3]; }
  readUInt16LE(i) { return this[i] + 256*this[i+1]; }
  readUInt16BE(i) { return this[i]*256 + this[i+1]; }
}
const decoderFor = () => null;
class TextDecoder {
  constructor(label = 'utf-8') {
    this.encoding = encodingOf(label);
    if (!this.encoding) throw RangeError('Unsupported encoding');
  }
  decode(bytes, {stream = false} = {}) {
    // The Goose decoder returns the unfinished byte sequence and shift
    // state along with each chunk. Each response owns its own state.
    const decoded = bridge(28, stream ? 2 : 0, this.encoding, bytes.toString('latin1'), this.state || 0);
    if (decoded === null) throw TypeError('Invalid encoded text');
    const text = stream ? decoded[0] : decoded;
    this.state = stream ? decoded[1] : 0;
    const strip = !this.started && this.encoding.startsWith('UTF-');
    this.started = stream && (this.started || text.length > 0);
    return strip ? text.replace(/^\uFEFF/, '') : text;
  }
}
const requests = new Map();
function fetch(url, {method, headers, signal, body, contextId, bodySourceNull}) {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new Error('Aborted'));
    const pairs = Array.isArray(headers) ? headers.map(([k, v]) => [String(k), String(v)]) : Object.entries(headers || {}).map(([k, v]) => [String(k), String(v)]);
    const id = bridge(8, 0, JSON.stringify({url, method, contextId, bodySourceNull, headers: pairs, body: body?.toString('base64')}));
    if (id < 0) return reject(new Error('Only loopback fixtures are supported'));
    signal.addEventListener('abort', () => bridge(9, id));
    requests.set(id, {resolve, reject});
  });
}
function fetched(kind, id, text) {
  const pending = requests.get(id);
  if (!pending) return; // cancellation between reads
  const {resolve, reject} = pending;
  requests.delete(id);
  if (kind === 7) return reject(Object.assign(new Error('HTTP request failed'), {code:text || 'ECONNREFUSED'}));
  if (kind === 14) return resolve({done:false, value:Buffer.from(text, 'base64')});
  if (kind === 15) {
    [pending.wire.bytes, pending.wire.payload] = text.split(' ').map(Number);
    return resolve({done:true});
  }
  const {headers, requestHeaders, status, statusText, noBody, protocol, headerBytes, connectionId, connectionReused, times = []} = JSON.parse(text);
  const headersText = protocol === 'h2' ? undefined : `${protocol?.toUpperCase() ?? 'HTTP/1.1'} ${status} ${statusText}\r\n` + headers.map(([k, v]) => `${k}: ${v}\r\n`).join('') + '\r\n';
  const wire = {protocol, connectionId, connectionReused, headerBytes:headerBytes ?? headersText?.length ?? 0, headersText, rawRequestHeaders:requestHeaders, rawResponseHeaders:headers, bytes:0, framing:0};
  // The host says how long ago each phase was.
  const now = performance.now();
  wire.times = Object.fromEntries(['dnsStart', 'dnsEnd', 'connectStart', 'secureStart', 'connectEnd', 'requestStart']
    .flatMap((k, i) => typeof times[i] === 'number' ? [[k, now - times[i]]] : []));
  headers.get = k => { const low = k.toLowerCase(); const found = headers.filter(([key]) => key.toLowerCase() === low).map(([, v]) => v); return found.length ? found.join(', ') : null; };
  headers.getSetCookie = () => headers.filter(([k]) => k.toLowerCase() === 'set-cookie').map(([, v]) => v);
  const body = noBody ? {
    [Symbol.asyncIterator]() { return this; },
    next() { return Promise.resolve({done:true}); },
    async cancel() {},
    async return() { return {done:true}; },
  } : {
    [Symbol.asyncIterator]() { return this; },
    next() {
      return new Promise((resolve, reject) => {
        if (bridge(22, id) < 0) return reject(new Error('HTTP stream closed'));
        requests.set(id, {resolve, reject, wire});
      });
    },
    async cancel() { bridge(9, id); },
    async return() { this.cancel(); return {done:true}; },
  };
  resolve({status, statusText, headers, body, wire, ok:status >= 200 && status < 300});
}

// The native download operation creates the destination directory and
// commits the file in one request. Input paths come from DOM.setFileInputFiles.
const join = (dir, file) => ({dir, file});
const mkdir = async () => {};
async function writeFile({dir, file}, bytes) {
  if (bridge(13, 0, JSON.stringify({dir, file, body:bytes.toString('base64')}))) throw Error('Download failed');
}
async function readdir(path) {
  const entries = bridge(30, 0, path);
  if (typeof entries !== 'string') throw Error('Cannot read input directory');
  return JSON.parse(entries).map(([name, dir]) => ({
    name, isDirectory: () => dir, isFile: () => !dir,
  }));
}
async function readFile(path) {
  const bytes = bridge(11, 0, path);
  if (typeof bytes !== 'string') throw Error('Cannot read input file');
  return atob(bytes);
}

// Page sockets share the native HTTP session. The JS network module still
// decides which cookies and request headers accompany each handshake.
const channels = new Map();
class WebSocket {
  static OPEN = 1;
  readyState = 0;
  extensions = '';
  constructor(url, {headers, protocols}) {
    this.id = bridge(16, 0, JSON.stringify({url, headers, protocols}));
    if (this.id < 0) throw Error('Only loopback WebSockets are supported');
    channels.set(this.id, this);
  }
  send(data) {
    if (typeof data === 'string') bridge(17, this.id, data);
    else bridge(18, this.id, data.toString('base64'));
  }
  close(code = 1000, reason = '') {
    if (this.readyState >= 2) return;
    this.readyState = 2;
    bridge(19, this.id, code + ' ' + reason);
  }
  dispatch(kind, text) {
    switch (kind) {
      case 9: {
        if (this.readyState !== 0) return;
        const {protocol, headers} = JSON.parse(text);
        this.protocol = protocol;
        this.readyState = 1;
        handshake({websocket:this, handshakeResponse:{status:101, headers:Object.fromEntries(headers)}});
        this.onopen();
        return;
      }
      case 10: this.onmessage({data:text}); return;
      case 11: this.onmessage({data:Buffer.from(text, 'base64')}); return;
      case 13: this.onerror({message:'WebSocket handshake failed'}); break;
    }
    channels.delete(this.id);
    this.readyState = 3;
    this.onclose(text ? JSON.parse(text) : {code:1006, reason:'', wasClean:false});
  }
}
