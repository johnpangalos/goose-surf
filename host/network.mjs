// Page-initiated HTTP: redirects, cookies, interception, CDP Network events.
import { textOf, extractMime, isNoSniff, shaBase64, sniffBom, decodeAs, inHeader } from './encoding.mjs';
import { site } from './cookies.mjs';
import { transportFetch } from './raw-http.mjs';

// Ports no page may reach.
const BAD_PORTS = new Set([0, 1, 7, 9, 11, 13, 15, 17, 19, 20, 21, 22, 23, 25, 37, 42, 43, 53, 69, 77, 79, 87, 95, 101, 102, 103, 104, 109, 110, 111, 113, 115, 117, 119, 123, 135, 137, 139, 143, 161, 179, 389, 427, 465, 512, 513, 514, 515, 526, 530, 531, 532, 540, 548, 554, 556, 563, 587, 601, 636, 989, 990, 993, 995, 1719, 1720, 1723, 2049, 3659, 4045, 4190, 5060, 5061, 6000, 6566, 6665, 6666, 6667, 6668, 6669, 6679, 6697, 10080]);
const isBadPortObj = u => { const p = u.port; return p !== '' && BAD_PORTS.has(Number(p)); };
const isBadPort = url => isBadPortObj(new URL(url));
const MAX_REDIRECTS = 20;
const MAX_BODY = 64 * 1024 * 1024;
const KEEP_BODIES = 200;
export const javascriptMime = mime =>
  /^(?:(?:text|application)\/(?:x-)?(?:java|ecma)script|text\/(?:javascript1\.[0-5]|jscript|livescript))$/i.test(mime);
const TYPES = { document: 'Document', stylesheet: 'Stylesheet', image: 'Image', script: 'Script', module: 'Script', font: 'Font', fetch: 'Fetch', xhr: 'XHR', eventsource: 'EventSource', worker: 'Script', prefetch: 'Other', media: 'Media' };
const ACCEPT = {
  document: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
  stylesheet: 'text/css,*/*;q=0.1', image: 'image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8',
};
// Headers a page may not set.
const FORBIDDEN = /^(accept-charset|accept-encoding|access-control-request-.*|connection|content-length|cookie2?|date|dnt|expect|host|keep-alive|origin|referer|set-cookie|te|trailer|transfer-encoding|upgrade|via|proxy-.*|sec-.*)$/i;

const errorText = (e, beforeHeaders = false) => {
  const code = e?.cause?.code ?? e?.code;
  if (code === 'ZSTD_WINDOW_SIZE_TOO_BIG') return 'net::ERR_ZSTD_WINDOW_SIZE_TOO_BIG';
  if (code === 'CONTENT_DECODING_FAILED') return 'net::ERR_CONTENT_DECODING_FAILED';
  if (code === 'EMPTY_RESPONSE' || (beforeHeaders && code === 'UND_ERR_SOCKET'))
    return 'net::ERR_EMPTY_RESPONSE';
  if (code === 'ECONNREFUSED') return 'net::ERR_CONNECTION_REFUSED';
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return 'net::ERR_NAME_NOT_RESOLVED';
  if (code === 'ECONNRESET' || code === 'UND_ERR_SOCKET') return 'net::ERR_CONNECTION_RESET';
  if (code === 'ETIMEDOUT' || code === 'UND_ERR_CONNECT_TIMEOUT') return 'net::ERR_CONNECTION_TIMED_OUT';
  if (/CERT|SIGNED|SSL|TLS/.test(String(code))) return 'net::ERR_CERT_AUTHORITY_INVALID';
  if (e?.name === 'AbortError') return 'net::ERR_ABORTED';
  return 'net::ERR_FAILED';
};
// The Referer a policy lets a document at `from` send to `target`.
let _lastRefFrom = '', _lastRefUrl = null;
const refererFor = (policy, from, target) => {
  let f;
  if (from === _lastRefFrom && _lastRefUrl) f = _lastRefUrl;
  else { f = new URL(from); _lastRefFrom = from; _lastRefUrl = f; }
  const same = f.origin === target.origin, full = f.origin + f.pathname + f.search, down = f.protocol === 'https:' && target.protocol === 'http:';
  switch (policy) {
    case 'no-referrer': return null;
    case 'no-referrer-when-downgrade': return down ? null : full;
    case 'origin': return f.origin + '/';
    case 'origin-when-cross-origin': return same ? full : f.origin + '/';
    case 'same-origin': return same ? full : null;
    case 'strict-origin': return down ? null : f.origin + '/';
    case 'unsafe-url': return full;
    default: return same ? full : down ? null : f.origin + '/';
  }
};
// Cross-origin scripts must ask first before sending anything a plain form could not.
const UNSAFE_BYTE = /[\0-\x08\x0a-\x1f"():<>?@[\\\]{}\x7f]/;
const SIMPLE_TYPE = /^\s*(application\/x-www-form-urlencoded|multipart\/form-data|text\/plain)\s*(;|$)/i;
const safelisted = (name, value) => {
  if (value.length > 128) return false;
  switch (name) {
    case 'accept': return !UNSAFE_BYTE.test(value);
    case 'accept-language': case 'content-language': return /^[\w *,\-.;=]*$/.test(value) && !value.includes('_');
    case 'content-type': return !UNSAFE_BYTE.test(value) && SIMPLE_TYPE.test(value);
    case 'range': { const m = /^bytes=(\d+)-(\d*)$/.exec(value); return !!m && (!m[2] || BigInt(m[1]) <= BigInt(m[2])); }
    default: return false;
  }
};
const unsafeHeaders = headers => {
  const unsafe = new Set(), simple = [];
  let size = 0;
  for (const [k, v] of headers) {
    const name = k.toLowerCase();
    if (FORBIDDEN.test(name)) continue;
    if (safelisted(name, v)) { simple.push(name); size += v.length; } else unsafe.add(name);
  }
  if (size > 1024) simple.forEach(n => unsafe.add(n));
  return [...unsafe].sort();
};
// The list in a header that must be one of tokens, or null when it is not.
const tokens = value => { const l = value.split(',').map(x => x.trim()).filter(Boolean); return l.every(x => /^[!#$%&'*+\-.^_`|~\w]+$/.test(x)) ? l : null; };
// What preflights said a page may send: 'credentials origin url kind name' -> when that ends.
const allowed = new Map();
const isAllowed = (key, kind, name) => { const at = allowed.get(`${key} ${kind} ${name}`); return at !== undefined && at > Date.now(); };
// Whether a response with this Cross-Origin-Resource-Policy is kept from a page of another origin.
const keptFrom = (policy, origin, url) => {
  const p = policy.trim();
  if (p !== 'same-origin' && p !== 'same-site') return false;
  if (new URL(url).origin === origin) return false;
  if (p === 'same-origin' || origin === 'null') return true;
  const from = new URL(origin);
  return site(origin) !== site(url) || (from.protocol !== 'https:' && url.startsWith('https:'));
};
// Header names as browsers write them.
const CASES = new Map(['Accept', 'Accept-Encoding', 'Accept-Language', 'Authorization', 'Cache-Control', 'Content-Type', 'Cookie', 'Origin', 'Pragma', 'Referer', 'Sec-Fetch-Dest', 'Sec-Fetch-Mode', 'Sec-Fetch-Site', 'Sec-Fetch-User', 'User-Agent'].map(n => [n.toLowerCase(), n]));
const VALID_RP = new Set(['no-referrer', 'no-referrer-when-downgrade', 'same-origin', 'origin', 'strict-origin', 'origin-when-cross-origin', 'strict-origin-when-cross-origin', 'unsafe-url']);
const isTrustworthy = u => u.protocol === 'https:' || u.hostname === 'localhost' || u.hostname.endsWith('.localhost') || u.hostname === '127.0.0.1' || u.hostname === '[::1]';
const sameSiteOrigin = (fromOrigin, targetUrl) => {
  if (!fromOrigin || fromOrigin === 'null') return false;
  try {
    const f = new URL(fromOrigin);
    return f.protocol === targetUrl.protocol && site(fromOrigin) === site(targetUrl.href);
  } catch { return false; }
};
const isValidUtf8 = buf => {
  const s = buf.bytes, n = buf.length;
  let i = 0;
  while (i < n) {
    const b0 = s !== undefined ? s.charCodeAt(i) : buf[i];
    if (b0 < 0x80) { i++; continue; }
    if (b0 >= 0xC2 && b0 <= 0xDF) {
      if (i + 1 >= n) return false;
      const b1 = s !== undefined ? s.charCodeAt(i + 1) : buf[i + 1];
      if ((b1 & 0xC0) !== 0x80) return false;
      i += 2;
    } else if (b0 >= 0xE0 && b0 <= 0xEF) {
      if (i + 2 >= n) return false;
      const b1 = s !== undefined ? s.charCodeAt(i + 1) : buf[i + 1];
      const b2 = s !== undefined ? s.charCodeAt(i + 2) : buf[i + 2];
      if ((b1 & 0xC0) !== 0x80 || (b2 & 0xC0) !== 0x80) return false;
      if ((b0 === 0xE0 && b1 < 0xA0) || (b0 === 0xED && b1 >= 0xA0)) return false;
      i += 3;
    } else if (b0 >= 0xF0 && b0 <= 0xF4) {
      if (i + 3 >= n) return false;
      const b1 = s !== undefined ? s.charCodeAt(i + 1) : buf[i + 1];
      const b2 = s !== undefined ? s.charCodeAt(i + 2) : buf[i + 2];
      const b3 = s !== undefined ? s.charCodeAt(i + 3) : buf[i + 3];
      if ((b1 & 0xC0) !== 0x80 || (b2 & 0xC0) !== 0x80 || (b3 & 0xC0) !== 0x80) return false;
      if ((b0 === 0xF0 && b1 < 0x90) || (b0 === 0xF4 && b1 >= 0x90)) return false;
      i += 4;
    } else return false;
  }
  return true;
};
// Network events describe the ordinary header view. Cookie fields travel
// separately in ExtraInfo. Keep the complete list for Fetch interception
// and synthetic responses, which have no accompanying wire headers.
const headerObject = (list, omit) => {
  const out = {};
  for (const [k, v] of list) {
    if (omit?.test(k)) continue;
    out[k] = k in out ? out[k] + (k.toLowerCase() === 'set-cookie' ? '\n' : ', ') + v : v;
  }
  return out;
};
const rawHeaderObject = list => {
  const out = {};
  for (const [k, v] of list) out[k] = k in out ? out[k] + '\n' + v : v;
  return out;
};
export const globToRegExp = pattern => new RegExp('^' + pattern.replace(/\\([*?\\])|([*?])|[.+^${}()|[\]\\/]/g, (m, esc, wild) => (esc ? '\\' + esc : wild === '*' ? '.*' : wild === '?' ? '.' : '\\' + m)) + '$', 's');

// Can a response replace the page's document?
export const displayable = r => r.status !== 204 && r.status !== 205 && !/^attachment/i.test(r.disposition) && (!r.mime || /^text\/|html|xml|json|javascript|^image\//.test(r.mime));

// Width and height of an image, from its first bytes.
const byteAt = (b, i) => (typeof b.bytes === 'string' ? b.bytes.charCodeAt(i) : b[i]);
export const imageSize = (bytes, type) => {
  const b = bytes;
  if (b.length > 24 && b.readUInt32BE(0) === 0x89504e47) return [b.readUInt32BE(16), b.readUInt32BE(20)];
  if (b.length > 10 && b.toString('latin1', 0, 3) === 'GIF') return [b.readUInt16LE(6), b.readUInt16LE(8)];
  if (b.length > 30 && b.toString('latin1', 8, 12) === 'WEBP') {
    const kind = b.toString('latin1', 12, 16);
    if (kind === 'VP8X') return [b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1];
    if (kind === 'VP8 ') return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
    if (kind === 'VP8L') { const v = b.readUInt32LE(21); return [(v & 0x3fff) + 1, ((v >> 14) & 0x3fff) + 1]; }
  }
  if (b.length > 4 && byteAt(b, 0) === 0xff && byteAt(b, 1) === 0xd8) {
    let at = 2;
    while (at + 9 < b.length && byteAt(b, at) === 0xff) {
      const m = byteAt(b, at + 1);
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return [b.readUInt16BE(at + 7), b.readUInt16BE(at + 5)];
      at += 2 + b.readUInt16BE(at + 2);
    }
  }
  if (/svg/.test(type)) {
    const tag = /<svg\b[^>]*>/.exec(b.toString('utf8', 0, 4096))?.[0] ?? '';
    const size = k => Number(new RegExp(`\\s${k}\\s*=\\s*["']?([\\d.]+)`).exec(tag)?.[1]);
    const box = /viewBox\s*=\s*["']([^"']+)/.exec(tag)?.[1].trim().split(/[\s,]+/).map(Number);
    const w = size('width'), h = size('height'), r = box?.[2] / box?.[3] || 0;
    return [w || (h && r ? h * r : box?.[2] || 300), h || (w && r ? w / r : box?.[3] || 150)];
  }
  return [0, 0];
};

// The response that a data: URL is.
const fromData = url => {
  const m = /^data:([^,]*?)(;base64)?,([^#]*)/s.exec(url);
  if (!m) return null;
  const bytes = m[2] ? Buffer.from(decodeURIComponent(m[3].replace(/%(?![\da-f]{2})/gi, '%25')), 'base64') : Buffer.from(unescape(m[3]), 'latin1');
  return { status: 200, statusText: 'OK', headers: [['content-type', m[1] || 'text/plain;charset=US-ASCII']], bytes };
};

// Bounded in-memory HTTP cache per browser context (RFC 9111 subset).
const CACHE_MAX_ENTRIES = 256;
const CACHE_MAX_BYTES = 32 * 1024 * 1024;
const CACHE_MAX_ITEM = 4 * 1024 * 1024;
const CACHEABLE_STATUS = new Set([200, 203, 204, 206, 300, 301, 404, 405, 410, 414, 501]);

const parseCC = header => {
  const out = {};
  if (!header) return out;
  const re = /([!#$%&'*+\-.^_`|~0-9A-Za-z]+)(?:\s*=\s*(?:"((?:[^"\\]|\\.)*)"|([^,\s]*)))?/g;
  for (let m; (m = re.exec(header)); ) {
    const k = m[1].toLowerCase();
    if (!(k in out)) out[k] = m[2] !== undefined ? m[2].replace(/\\(.)/g, '$1') : (m[3] ?? true);
  }
  return out;
};
const headerIdx = list => {
  const n = list.length;
  let idx = list._hidx;
  if (idx && list._hlen === n) return idx;
  idx = Object.create(null);
  for (let i = 0; i < n; i++) {
    const pair = list[i];
    const low = pair[0].toLowerCase();
    const prev = idx[low];
    if (prev === undefined) idx[low] = pair[1];
    else if (typeof prev === 'string') idx[low] = [prev, pair[1]];
    else prev.push(pair[1]);
  }
  list._hidx = idx;
  list._hlen = n;
  return idx;
};
const headerLookup = (list, name) => {
  if (list.length === 0) return null;
  const v = headerIdx(list)[name.toLowerCase()];
  return v === undefined ? null : (typeof v === 'string' ? v : v.join(', '));
};
const headerLookupAll = (list, low) => {
  if (list.length === 0) return null;
  const v = headerIdx(list)[low];
  return v === undefined ? null : (typeof v === 'string' ? [v] : v.slice());
};
const entryMeta = (entry) => {
  let m = entry._meta;
  if (m) return m;
  const headers = entry.headers;
  const ctVals = headerLookupAll(headers, 'content-type');
  const extracted = ctVals ? extractMime(ctVals) : null;
  let hb = 17 + entry.statusText.length;
  for (let i = 0; i < headers.length; i++) hb += headers[i][0].length + headers[i][1].length + 4;
  m = {
    extracted,
    mime: extracted?.essence ?? '',
    charset: extracted?.params.get('charset') ?? '',
    contentType: ctVals ? ctVals.join(', ') : '',
    disposition: headerLookup(headers, 'content-disposition') ?? '',
    cacheControl: headerLookup(headers, 'cache-control') ?? '',
    varyRaw: headerLookup(headers, 'vary') ?? '',
    nosniff: isNoSniff(headers),
    headerBytes: hb,
    headersObj: headerObject(headers, null),
    headersJson: null,
    rawHeadersObj: null,
    rawHeadersJson: null,
    headersText: null,
    headersTextJson: null,
  };
  entry._meta = m;
  return m;
};

const parseNvs = raw => {
  if (!raw || typeof raw !== 'string') return null;
  let keyOrder = false, params = false, except = null;
  let seenAny = false;
  let i = 0;
  const n = raw.length;
  const skipWs = () => { while (i < n && (raw[i] === ' ' || raw[i] === '\t')) i++; };
  const readStr = () => {
    if (raw[i] !== '"') return null;
    i++;
    let s = '';
    while (i < n && raw[i] !== '"') {
      if (raw[i] === '\\' && i + 1 < n) { i++; s += raw[i++]; }
      else s += raw[i++];
    }
    if (i >= n) return null;
    i++;
    return s;
  };
  const readList = () => {
    if (raw[i] !== '(') return null;
    i++;
    const items = [];
    for (;;) {
      skipWs();
      if (i >= n) return null;
      if (raw[i] === ')') { i++; return items; }
      const s = readStr();
      if (s === null) return null;
      items.push(s);
      if (i < n && raw[i] !== ')' && raw[i] !== ' ' && raw[i] !== '\t') return null;
    }
  };
  while (i < n) {
    skipWs();
    if (i >= n) break;
    const start = i;
    while (i < n && /[a-z0-9_\-.*]/.test(raw[i])) i++;
    const key = raw.slice(start, i);
    if (!key) return null;
    let val = true;
    if (i < n && raw[i] === '=') {
      i++;
      if (raw[i] === '?') {
        if (raw[i + 1] === '1') { val = true; i += 2; }
        else if (raw[i + 1] === '0') { val = false; i += 2; }
        else return null;
      } else if (raw[i] === '(') {
        val = readList();
        if (val === null) return null;
      } else return null;
    }
    // Skip any RFC 8941 parameters on member (e.g. ;foo=bar) or reject? Wait: ignore unknown keys.
    skipWs();
    if (i < n) {
      if (raw[i] !== ',') return null;
      i++;
    }
    if (key === 'key-order') {
      if (typeof val !== 'boolean') return null;
      keyOrder = val; seenAny = true;
    } else if (key === 'params') {
      if (typeof val !== 'boolean' && !Array.isArray(val)) return null;
      params = val; seenAny = true;
    } else if (key === 'except') {
      if (!Array.isArray(val)) return null;
      except = val; seenAny = true;
    }
  }
  if (!seenAny) return null;
  if (except !== null && params !== true) return null;
  return { keyOrder, params, except };
};
const nvsBase = url => { const i = url.indexOf('?'); return i < 0 ? url : url.slice(0, i); };
const nvsPairs = (url, nvs) => {
  const i = url.indexOf('?');
  if (i < 0) return [];
  const raw = url.slice(i + 1);
  if (!raw) return [];
  const pairs = raw.split('&').map(part => {
    const eq = part.indexOf('=');
    const k = eq < 0 ? part : part.slice(0, eq);
    const v = eq < 0 ? '' : part.slice(eq + 1);
    const dk = (() => { try { return decodeURIComponent(k.replace(/\+/g, ' ')); } catch { return k; } })();
    const dv = (() => { try { return decodeURIComponent(v.replace(/\+/g, ' ')); } catch { return v; } })();
    return [dk, dv];
  });
  let kept;
  if (nvs.params === true) {
    const exc = new Set(nvs.except || []);
    kept = pairs.filter(([k]) => exc.has(k));
  } else if (Array.isArray(nvs.params)) {
    const ign = new Set(nvs.params);
    kept = pairs.filter(([k]) => !ign.has(k));
  } else {
    kept = pairs;
  }
  if (nvs.keyOrder) kept.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  return kept;
};
const nvsMatches = (a, b, nvs) => {
  if (nvsBase(a) !== nvsBase(b)) return false;
  const pa = nvsPairs(a, nvs), pb = nvsPairs(b, nvs);
  if (pa.length !== pb.length) return false;
  for (let i = 0; i < pa.length; i++) if (pa[i][0] !== pb[i][0] || pa[i][1] !== pb[i][1]) return false;
  return true;
};
const parseByteRange = raw => {
  if (!raw) return null;
  const m = /^bytes=(\d*)-(\d*)$/i.exec(raw.trim());
  if (!m || (!m[1] && !m[2])) return null;
  if (!m[1]) return { suffix: Number(m[2]) };
  const start = Number(m[1]), end = m[2] ? Number(m[2]) : null;
  if (end !== null && end < start) return null;
  return { start, end };
};
const parseContentRange = raw => {
  if (!raw) return null;
  const m = /^bytes\s+(\d+)-(\d+)\/(\d+|\*)$/i.exec(raw.trim());
  if (!m) return null;
  return { start: Number(m[1]), end: Number(m[2]), total: m[3] === '*' ? null : Number(m[3]) };
};
const sliceForRange = (entry, range) => {
  if (entry.status === 200) {
    const total = entry.bytes.length;
    let s, e;
    if (range.suffix !== undefined) {
      if (range.suffix <= 0 || total === 0) return null;
      s = Math.max(0, total - range.suffix);
      e = total - 1;
    } else {
      s = range.start;
      e = range.end === null ? total - 1 : Math.min(range.end, total - 1);
      if (s >= total || s > e) return null;
    }
    const bytes = entry.bytes.subarray(s, e + 1);
    const headers = entry.headers.filter(([k]) => !/^(content-range|content-length)$/i.test(k));
    headers.push(['content-range', `bytes ${s}-${e}/${total}`], ['content-length', String(bytes.length)]);
    return { status: 206, statusText: 'Partial Content', headers, bytes, fromDiskCache: true };
  }
  if (entry.status === 206 && entry.contentRange) {
    const { start: S, end: E, total: T } = entry.contentRange;
    if (range.suffix !== undefined) {
      if (T === null || E !== T - 1 || range.suffix <= 0 || range.suffix > entry.bytes.length) return null;
      const bytes = entry.bytes.subarray(entry.bytes.length - range.suffix);
      const s = T - range.suffix, e = T - 1;
      const headers = entry.headers.filter(([k]) => !/^(content-range|content-length)$/i.test(k));
      headers.push(['content-range', `bytes ${s}-${e}/${T}`], ['content-length', String(bytes.length)]);
      return { status: 206, statusText: 'Partial Content', headers, bytes, fromDiskCache: true };
    }
    const s = range.start, e = range.end;
    if (s < S) return null;
    if (e === null) {
      if (T === null || E !== T - 1) return null;
      const off = s - S;
      if (off >= entry.bytes.length) return null;
      const bytes = entry.bytes.subarray(off);
      const headers = entry.headers.filter(([k]) => !/^(content-range|content-length)$/i.test(k));
      headers.push(['content-range', `bytes ${s}-${E}/${T}`], ['content-length', String(bytes.length)]);
      return { status: 206, statusText: 'Partial Content', headers, bytes, fromDiskCache: true };
    }
    if (e > E) return null;
    const off = s - S;
    if (off >= entry.bytes.length) return null;
    const bytes = entry.bytes.subarray(off, Math.min(e - S + 1, entry.bytes.length));
    const headers = entry.headers.filter(([k]) => !/^(content-range|content-length)$/i.test(k));
    headers.push(['content-range', `bytes ${s}-${e}/${T ?? '*'}`], ['content-length', String(bytes.length)]);
    return { status: 206, statusText: 'Partial Content', headers, bytes, fromDiskCache: true };
  }
  return null;
};

export class HttpCache {
  #entries = new Map(); // url -> entry[] (variants by Vary/cred)
  #byBase = new Map(); // base url -> Set<url> for No-Vary-Search entries
  #bytes = 0;
  #count = 0;
  pending = new Map(); // key -> Promise for cold subresource coalescing

  #dropUrl(key) {
    const list = this.#entries.get(key);
    if (!list) return;
    for (const e of list) { this.#bytes -= e.bytes.length; this.#count--; }
    this.#entries.delete(key);
    const b = nvsBase(key);
    const set = this.#byBase.get(b);
    if (set) { set.delete(key); if (!set.size) this.#byBase.delete(b); }
  }
  clear() { this.#entries.clear(); this.#byBase.clear(); this.#bytes = 0; this.#count = 0; }
  clearOrigin(origin) {
    for (const [k] of [...this.#entries]) {
      try { if (new URL(k).origin === origin) this.#dropUrl(k); } catch {}
    }
  }
  invalidate(url) { this.#dropUrl(url); }
  lookup(url, reqHeaders, cred = true) {
    const matchList = list => {
      for (let i = list.length - 1; i >= 0; i--) {
        const entry = list[i];
        if (entry.cred !== cred) continue;
        if (entry.vary.every(([name, expected]) => (headerLookup(reqHeaders, name) ?? '') === expected))
          return entry;
      }
      return null;
    };
    const exact = this.#entries.get(url);
    if (exact) {
      const hit = matchList(exact);
      if (hit) return hit;
    }
    const candidates = this.#byBase.get(nvsBase(url));
    if (candidates) {
      for (const u of candidates) {
        if (u === url) continue;
        const list = this.#entries.get(u);
        if (!list) continue;
        for (let i = list.length - 1; i >= 0; i--) {
          const entry = list[i];
          if (entry.cred !== cred || !entry.nvs) continue;
          if (!nvsMatches(entry.url, url, entry.nvs)) continue;
          if (entry.vary.every(([name, expected]) => (headerLookup(reqHeaders, name) ?? '') === expected))
            return entry;
        }
      }
    }
    return null;
  }
  elapsed(entry, now = Date.now()) {
    return Math.max(0, (now - entry.storedAt) / 1000) + entry.age;
  }
  lifetime(entry) {
    if (entry.maxAge !== null) return entry.maxAge;
    if (entry.expiresLifetime !== null) return entry.expiresLifetime;
    if (entry.heuristicLifetime !== null) return entry.heuristicLifetime;
    return null;
  }
  isFresh(entry, reqCC = null, now = Date.now()) {
    if (entry.noCache) return false;
    const life = this.lifetime(entry);
    if (life === null) return false;
    const elapsed = this.elapsed(entry, now);
    if (reqCC) {
      const ma = typeof reqCC['max-age'] === 'string' && /^\d+$/.test(reqCC['max-age']) ? Number(reqCC['max-age']) : null;
      const mf = typeof reqCC['min-fresh'] === 'string' && /^\d+$/.test(reqCC['min-fresh']) ? Number(reqCC['min-fresh']) : null;
      const msRaw = reqCC['max-stale'];
      const ms = msRaw === true ? true : (typeof msRaw === 'string' && /^\d+$/.test(msRaw) ? Number(msRaw) : null);
      if (ma !== null && elapsed >= ma) return false;
      if (mf !== null && elapsed + mf >= life) return false;
      if (elapsed < life) return true;
      return ms !== null && !entry.mustRevalidate && (ms === true || elapsed - life < ms);
    }
    return elapsed < life;
  }
  canSwr(entry, now = Date.now()) {
    if (entry.noCache || entry.swr === null) return false;
    const life = this.lifetime(entry);
    if (life === null) return false;
    return this.elapsed(entry, now) < life + entry.swr;
  }
  store(url, status, statusText, resHeaders, reqHeaders, bytes, cred = true, method = 'GET', protocol) {
    if (status === 304 || !bytes || bytes.length > CACHE_MAX_ITEM) return;
    const cc = parseCC(headerLookup(resHeaders, 'cache-control') || '');
    if (cc['no-store']) { this.#dropUrl(url); return; }
    const varyRaw = headerLookup(resHeaders, 'vary') || '';
    const varyNames = varyRaw.split(',').map(x => x.trim().toLowerCase()).filter(Boolean);
    if (varyNames.includes('*')) { this.#dropUrl(url); return; }
    if (headerLookup(reqHeaders, 'authorization') !== null && !cc.public && !cc['must-revalidate'] && cc['s-maxage'] === undefined)
      return;
    const maxAgeRaw = cc['max-age'];
    const maxAge = typeof maxAgeRaw === 'string' && /^\d+$/.test(maxAgeRaw) ? Number(maxAgeRaw) : null;
    const expiresRaw = headerLookup(resHeaders, 'expires');
    const dateRaw = headerLookup(resHeaders, 'date');
    const dateMs = dateRaw ? Date.parse(dateRaw) : NaN;
    const now = Date.now();
    const refMs = Number.isFinite(dateMs) ? dateMs : now;
    let expiresLifetime = null;
    if (expiresRaw !== null) {
      const expMs = Date.parse(expiresRaw);
      expiresLifetime = Number.isFinite(expMs) ? (expMs - refMs) / 1000 : 0;
    }
    const ageRaw = headerLookup(resHeaders, 'age');
    const age = Math.max((now - refMs) / 1000, ageRaw && /^\d+$/.test(ageRaw.trim()) ? Number(ageRaw.trim()) : 0);
    const etag = headerLookup(resHeaders, 'etag');
    const lastModified = headerLookup(resHeaders, 'last-modified');
    const explicit = maxAge !== null || expiresLifetime !== null || cc.public || cc.private || cc['no-cache'] || etag || lastModified;
    if (method !== 'GET' && maxAge === null && expiresLifetime === null) return;
    if (!CACHEABLE_STATUS.has(status) && !explicit) return;
    const noCache = !!cc['no-cache'] || (!headerLookup(resHeaders, 'cache-control') && /no-cache/i.test(headerLookup(resHeaders, 'pragma') || ''));
    let heuristicLifetime = null;
    if (maxAge === null && expiresLifetime === null && !noCache && lastModified && (CACHEABLE_STATUS.has(status) || cc.public)) {
      const lmMs = Date.parse(lastModified);
      if (Number.isFinite(lmMs) && lmMs < refMs) heuristicLifetime = ((refMs - lmMs) / 1000) * 0.1;
    }
    const swrRaw = cc['stale-while-revalidate'];
    const swr = typeof swrRaw === 'string' && /^\d+$/.test(swrRaw) ? Number(swrRaw) : null;
    const nvs = parseNvs(headerLookup(resHeaders, 'no-vary-search'));
    const contentRange = status === 206 ? parseContentRange(headerLookup(resHeaders, 'content-range')) : null;
    const vary = varyNames.map(name => [name, headerLookup(reqHeaders, name) ?? '']);
    const sig = vary.length === 0 ? (cred ? '1' : '0') : vary.length === 1 ? ((cred ? '1\0' : '0\0') + vary[0][0] + '\0' + vary[0][1]) : JSON.stringify([cred, vary]);
    const cleanHeaders = [];
    for (let i = 0; i < resHeaders.length; i++) {
      const k = resHeaders[i][0];
      if (!/^set-cookie2?$/i.test(k)) cleanHeaders.push([k, resHeaders[i][1]]);
    }
    const entry = {
      url, status, statusText, protocol, headers: cleanHeaders, bytes,
      storedAt: now, age, maxAge, expiresLifetime, heuristicLifetime, swr, noCache,
      mustRevalidate: !!cc['must-revalidate'], etag, lastModified, vary, cred, nvs, contentRange, sig, _meta: null,
    };
    const list = this.#entries.get(url) ?? [];
    // Replace only an existing variant with the same Vary + cred signature.
    const prevIdx = list.findIndex(e => e.sig === sig);
    if (prevIdx >= 0) {
      this.#bytes -= list[prevIdx].bytes.length;
      this.#count--;
      list.splice(prevIdx, 1);
    }
    list.push(entry);
    this.#entries.delete(url);
    this.#entries.set(url, list);
    if (nvs) {
      const b = nvsBase(url);
      let set = this.#byBase.get(b);
      if (!set) { set = new Set(); this.#byBase.set(b, set); }
      set.add(url);
    }
    this.#bytes += bytes.length;
    this.#count++;
    while (this.#count > CACHE_MAX_ENTRIES || this.#bytes > CACHE_MAX_BYTES) {
      const oldest = this.#entries.keys().next().value;
      this.#dropUrl(oldest);
    }
    return entry;
  }
}

const parseIntegrity = raw => {
  if (!raw || typeof raw !== 'string') return [];
  const out = [];
  for (const tok of raw.split(/[\t\n\f\r ]+/)) {
    const dash = tok.indexOf('-');
    if (dash <= 0) continue;
    const alg = tok.slice(0, dash).toLowerCase();
    if (alg !== 'sha256' && alg !== 'sha384' && alg !== 'sha512') continue;
    const rest = tok.slice(dash + 1);
    const q = rest.indexOf('?');
    const digest = q < 0 ? rest : rest.slice(0, q);
    if (!digest) continue;
    out.push({ bits: Number(alg.slice(3)), digest });
  }
  return out;
};
const verifyIntegrity = (list, bytes) => {
  if (!list.length) return true;
  const maxBits = Math.max(...list.map(x => x.bits));
  const strongest = list.filter(x => x.bits === maxBits);
  const actual = shaBase64(maxBits, bytes).replace(/=+$/, '');
  for (const item of strongest) {
    if (!/^[A-Za-z0-9+/_-]+={0,2}$/.test(item.digest)) continue;
    const norm = item.digest.replace(/-/g, '+').replace(/_/g, '/').replace(/=+$/, '');
    if (norm === actual) return true;
  }
  return false;
};
const ORB_NEVER_SNIFFED = new Set([
  'application/gzip', 'application/pdf', 'application/x-gzip', 'application/x-protobuf',
  'application/zip', 'text/event-stream', 'text/vtt', 'multipart/byteranges',
]);
const isOrbNeverSniffed = mime => mime.startsWith('font/') || ORB_NEVER_SNIFFED.has(mime);
const isOrbBlocklisted = mime => mime === 'text/html' || mime === 'text/xml' || mime === 'application/xml' ||
  (mime.endsWith('+xml') && mime !== 'image/svg+xml') || mime === 'application/json' || mime === 'text/json' ||
  mime.endsWith('+json') || mime === 'text/plain';
const hasMediaMagic = b => {
  if (b.length < 4) return false;
  const s = b.toString('latin1', 0, Math.min(b.length, 16));
  return s.startsWith('\x89PNG') || s.startsWith('\xff\xd8\xff') || s.startsWith('GIF87a') || s.startsWith('GIF89a') ||
    (s.startsWith('RIFF') && s.slice(8, 12) === 'WEBP') || s.startsWith('BM') || s.startsWith('\0\0\x01\0') ||
    s.startsWith('OggS') || s.startsWith('\x1a\x45\xdf\xa3') || s.startsWith('ID3') || s.startsWith('fLaC') ||
    (s.length >= 8 && s.slice(4, 8) === 'ftyp') || (s.startsWith('RIFF') && s.slice(8, 12) === 'WAVE');
};
// A prefix that is neither recognizable data nor a complete script is
// inconclusive (null). Only true permits use of the response bytes.
const orbAllowsSniffedBody = (bytes, contentType) => {
  if (!bytes.length) return false;
  if (hasMediaMagic(bytes)) return true;
  const enc = sniffBom(bytes) ?? inHeader(contentType);
  let text;
  if (enc) {
    text = decodeAs(bytes, enc);
  } else {
    text = decodeAs(bytes, 'UTF-8');
    if (text.includes('\ufffd')) text = bytes.toString('latin1');
  }
  const trimmed = text.replace(/^\ufeff/, '').trim();
  if (!trimmed) return false;
  if (/^<(?:!doctype|html|head|script|iframe|h1|div|font|table|a|style|title|b|body|br|p|!--|\?xml)\b/i.test(trimmed)) return false;
  try { JSON.parse(trimmed); return false; } catch {}
  try { new Function(text); return true; } catch {
    // Keep incomplete markup and structured data blocked as well.
    return /^[<{\[]/.test(trimmed) ? false : null;
  }
};

export class PageNetwork {
  #page;
  #nextId = 0;
  #bodies = new Map();
  #paused = new Map();
  #inflight = new Map();
  bypass = new Set();
  #intercepts = new Map();
  extraHeaders = {};
  blocked = [];
  offline = false;
  cacheDisabled = false;
  get critical() { return [...this.#inflight.values()].some(r => r.critical); }

  constructor(page) { this.#page = page; }
  // Whether the emulated conditions keep requests from a URL.
  unreachable(url) { return this.offline || isBadPort(url) || this.blocked.some(p => globToRegExp('*' + p + '*').test(url)); }

  // Does the frame's document have requests under way?
  busy(frame) { return [...this.#inflight.values()].some(r => r.frame === frame && !r.quiet); }
  // Abandons every request of the frame's document.
  cancelDocument(frame, id) {
    const current = this.#inflight.get(id);
    if (current?.frame === frame) current.control.abort();
  }
  cancel(frame, except) {
    for (const [id,r] of this.#inflight) if (r.frame === frame && id !== except && !r.keepalive) r.control.abort();
  }

  // Loads a URL for a frame. Resolves to {error} or {status, statusText, headers, url, bytes, type}.
  async load(frame, { kind, url, navigation, method = 'GET', headers = [], body = null, redirect = 'follow', credentials = 'same-origin', mode = kind === 'stylesheet' ? 'no-cors' : 'cors', cache = 'default', integrity = '', referer, referrer, policy, loaderId, requestId, control = new AbortController(), part, progress, stream = false, bypassWorkers = false, sourceSite, keepalive = false, bodySourceNull = false, freshFont = false }) {
    const page = this.#page;
    const id = requestId ?? `${page.id}.${++this.#nextId}`;
    const critical = ['document','stylesheet','image','script','module','font'].includes(kind);
    this.#inflight.set(id, { control, frame, critical, quiet: kind === 'eventsource', keepalive: !!keepalive });
    const type = TYPES[kind] ?? 'Other';
    const started = performance.now() / 1000;
    const quietSW = !!(frame.serviceWorker || bypassWorkers);
    const emitNet = (method, params) => { if (!quietSW) page.emit('Network', method, params); };
    const emitServedFromCache = () => {
      if (quietSW) return;
      const sid = page.singleNetSession();
      if (sid) page.browser.write(`{"sessionId":"${sid}","method":"Network.requestServedFromCache","params":{"requestId":"${id}"}}`);
      else page.emit('Network', 'Network.requestServedFromCache', { requestId: id });
    };
    const emitDataReceived = (dataLength, encodedDataLength) => {
      if (quietSW) return;
      const ts = performance.now() / 1000;
      const sid = page.singleNetSession();
      if (sid) page.browser.write(`{"sessionId":"${sid}","method":"Network.dataReceived","params":{"requestId":"${id}","timestamp":${ts},"dataLength":${dataLength},"encodedDataLength":${encodedDataLength}}}`);
      else page.emit('Network', 'Network.dataReceived', { requestId: id, timestamp: ts, dataLength, encodedDataLength });
    };
    const emitLoadingFinished = encodedDataLength => {
      if (quietSW) return;
      const ts = performance.now() / 1000;
      const sid = page.singleNetSession();
      if (sid) page.browser.write(`{"sessionId":"${sid}","method":"Network.loadingFinished","params":{"requestId":"${id}","timestamp":${ts},"encodedDataLength":${encodedDataLength}}}`);
      else page.emit('Network', 'Network.loadingFinished', { requestId: id, timestamp: ts, encodedDataLength });
    };
    const fail = (text, blockedReason) => {
      const msg = text || blockedReason || 'net::ERR_FAILED';
      if (!quietSW && text !== 'net::ERR_ABORTED') page.resourceError(url,id,msg);
      emitNet('Network.loadingFailed', { requestId: id, timestamp: performance.now() / 1000, type, errorText: text, canceled: text === 'net::ERR_ABORTED', ...(blockedReason ? { blockedReason } : {}) });
      return { error: msg };
    };
    // Both adapters track cancellation here, including when a native
    // transport reports only that the connection closed.
    const failed = (e, beforeHeaders = false) => fail(control.signal.aborted ? 'net::ERR_ABORTED' : errorText(e, beforeHeaders));
    const script = kind === 'fetch' || kind === 'xhr' || kind === 'eventsource' ||
      ((kind === 'media' || kind === 'image' || kind === 'font' || kind === 'stylesheet') && mode === 'cors');
    const origin = frame.origin;
    const refuse = (hop, why) => {
      frame.console('error', `Access to ${kind === 'xhr' ? 'XMLHttpRequest' : kind} at '${hop}' from origin '${origin}' has been blocked by CORS policy: ${why}`);
      return { ...fail('net::ERR_FAILED'), refused: true };
    };
    let tainted = false; // some hop left the page's origin
    let navTainted = false; // some navigation hop left its originating origin
    const reqOrigin = kind === 'document'
      ? (frame.navigationSource && /^https?:/.test(frame.navigationSource) ? new URL(frame.navigationSource).origin : origin)
      : (frame.opaque ? 'null' : origin);
    let sent = reqOrigin; // the Origin header's value
    let pass = null; // the preflight that let this request through
    const forget = () => { for (const k of pass ? [...allowed.keys()] : []) if (k.startsWith(pass)) allowed.delete(k); };
    if (script && isBadPort(url)) return { ...fail('net::ERR_UNSAFE_PORT'), refused: true };
    try {
      const extraKeys = Object.keys(this.extraHeaders);
      const fastCase = headers.length === 0 && extraKeys.length === 0;
      const cased = (k, overrides) => {
        if (fastCase && !overrides) return CASES.get(k) ?? k;
        const low = k.toLowerCase();
        return overrides?.find(([x]) => x.toLowerCase() === low)?.[0]
          ?? headers.find(([x]) => x.toLowerCase() === low)?.[0]
          ?? extraKeys.find(x => x.toLowerCase() === low)
          ?? CASES.get(low) ?? k;
      };
      let hop = url, redirected = null, redirectHasExtraInfo = false, crossed = false, droppedBody = false, prevInterceptionId = null;
      // The timing allow check of every response on the way here.
      let timingAllowed = true;
      const firstFrom = kind === 'document' ? frame.navigationSource : (sourceSite || frame.site);
      let fetchSite = kind === 'document' && (!firstFrom || !/^https?:/.test(firstFrom)) ? 'none' : 'same-origin';
      for (let n = 0; n <= MAX_REDIRECTS; n++) {
        const target = new URL(hop);
        if (script && isBadPortObj(target)) return { ...fail('net::ERR_UNSAFE_PORT'), refused: true };
        const from = kind === 'document' ? frame.navigationSource : (sourceSite || frame.site);
        const crossOrigin = kind !== 'document' && /^https?:$/.test(target.protocol) && target.origin !== origin;
        if (crossOrigin) tainted = true;
        if (/^https?:$/.test(target.protocol) && reqOrigin && reqOrigin !== 'null' && target.origin !== reqOrigin) navTainted = true;
        if (fetchSite !== 'none' && /^https?:$/.test(target.protocol)) {
          if (!origin || origin === 'null') fetchSite = 'cross-site';
          else if (target.origin !== origin) fetchSite = fetchSite !== 'cross-site' && sameSiteOrigin(origin, target) ? 'same-site' : 'cross-site';
        }
        if ((script || kind === 'image') && mode === 'same-origin' && crossOrigin) return refuse(hop, 'the request\'s mode is "same-origin".');
        const login = target.username ? 'Basic ' + Buffer.from(`${decodeURIComponent(target.username)}:${decodeURIComponent(target.password)}`).toString('base64') : null;
        if (target.username || target.password) { target.username = ''; target.password = ''; }
        const bare = target.href;
        const h = new Headers({ accept: ACCEPT[kind] ?? '*/*', 'accept-language': 'en-US,en;q=0.9', 'user-agent': page.userAgent });
        const seenHeaders = new Set();
        for (const [k, v] of headers) {
          if (FORBIDDEN.test(k)) continue;
          const low = k.toLowerCase();
          if (seenHeaders.has(low)) h.append(k, v);
          else { seenHeaders.add(low); h.set(k, v); }
        }
        for (const [k, v] of Object.entries(this.extraHeaders)) h.set(k, v);
        if (h.has('range') && !h.has('accept-encoding')) h.set('accept-encoding', 'identity');
        if (this.cacheDisabled && cache === 'default') cache = 'reload';
        if (cache === 'default' && ['if-modified-since', 'if-none-match', 'if-unmodified-since', 'if-match', 'if-range'].some(k => h.has(k))) cache = 'no-store';
        if (cache === 'no-cache' && !h.has('cache-control')) h.set('cache-control', 'max-age=0');
        if (cache === 'no-store' || cache === 'reload') { if (!h.has('pragma')) h.set('pragma', 'no-cache'); if (!h.has('cache-control')) h.set('cache-control', 'no-cache'); }
        if (from && /^https?:/.test(from)) {
          const rp = policy || frame.referrerPolicy;
          const r = referrer === '' ? null : refererFor(rp, referrer && referrer !== 'about:client' ? referrer : from, target);
          if (r) h.set('referer', r);
          if (script) referrer = r ?? '';
          if (method !== 'GET' && method !== 'HEAD') {
            let origVal = sent;
            const nonCors = kind === 'document' || mode !== 'cors';
            if (nonCors) {
              const downgrade = /^https:/.test(from) && target.protocol !== 'https:';
              if (rp === 'no-referrer' || (rp === 'same-origin' && target.origin !== reqOrigin) ||
                  ((rp === 'no-referrer-when-downgrade' || rp === 'strict-origin' || rp === 'strict-origin-when-cross-origin') && downgrade)) {
                origVal = 'null';
              }
            }
            h.set('origin', origVal);
          }
        }
        if ((script || kind === 'font') && tainted && mode !== 'no-cors' && !h.has('origin')) h.set('origin', sent);
        if (referer) h.set('referer', referer);
        if (/^https?:$/.test(target.protocol) && isTrustworthy(target)) {
          h.set('sec-fetch-dest', kind === 'document' ? (frame.main ? 'document' : 'iframe') : kind === 'stylesheet' ? 'style' : kind === 'media' ? 'video' : ['fetch','xhr','eventsource'].includes(kind) ? 'empty' : kind);
          h.set('sec-fetch-mode', kind === 'document' ? 'navigate' : (script || kind === 'font') ? mode : kind === 'worker' ? 'same-origin' : 'no-cors');
          h.set('sec-fetch-site', fetchSite);
        }
        const cookies = !script || (credentials !== 'omit' && (credentials === 'include' || !crossOrigin));
        const cookie = !cookies ? '' : page.context.cookies.header(target.href, from && /^https?:/.test(from) ? from : null, kind === 'document');
        if (login && cookies && !(script && tainted) && !h.has('authorization')) h.set('authorization', login);
        if (cookie) h.set('cookie', cookie);
        let request = { url: hop, method, headers: [...h], body };
        // A canvas draw may use an already available face synchronously.
        // Never wait on interception, revalidation or I/O on this path.
        // Check the final request headers (including Vary) before emitting
        // any events. On a miss the page starts a normal async request.
        let fontHit = null;
        if (freshFont) {
          const store = page.context.httpCache;
          if (kind !== 'font' || method !== 'GET' || cache !== 'default' || frame.opaque ||
              frame.controller || target.origin !== origin || !/^https?:$/.test(target.protocol) ||
              !store || this.offline || this.cacheDisabled || this.#intercepts.size ||
              h.has('range') || h.has('cache-control') || h.has('pragma'))
            return {error:'net::ERR_CACHE_MISS'};
          fontHit = store.lookup(bare, request.headers, cookies);
          if (!fontHit || fontHit.status !== 200 || !store.isFresh(fontHit))
            return {error:'net::ERR_CACHE_MISS'};
        }
        if (!quietSW) {
          const sid0 = !redirected && !request.body ? page.singleNetSession() : null;
          if (sid0) {
            const reqHdrs = JSON.stringify(headerObject(request.headers, /^cookie2?$/i));
            const hash = target.hash;
            const rUrl = hash ? bare.slice(0, bare.length - hash.length) : bare;
            const fragPart = hash ? `,"urlFragment":${JSON.stringify(hash)}` : '';
            const docUrl = kind === 'document' ? hop : frame.url;
            const initType = kind === 'document' ? 'other' : kind === 'fetch' || kind === 'xhr' ? 'script' : 'parser';
            const ts = performance.now() / 1000;
            const wt = Date.now() / 1000;
            page.browser.write(`{"sessionId":"${sid0}","method":"Network.requestWillBeSent","params":{"requestId":"${id}","loaderId":${JSON.stringify(loaderId ?? frame.loaderId)},"documentURL":${JSON.stringify(docUrl)},"request":{"url":${JSON.stringify(rUrl)}${fragPart},"method":"${request.method}","headers":${reqHdrs},"mixedContentType":"none","initialPriority":"High","referrerPolicy":"strict-origin-when-cross-origin","isSameSite":true},"timestamp":${ts},"wallTime":${wt},"initiator":{"type":"${initType}"},"redirectHasExtraInfo":${redirectHasExtraInfo ? 'true' : 'false'},"type":"${type}","frameId":"${frame.id}","hasUserGesture":false}}`);
          } else {
            emitNet('Network.requestWillBeSent', {
              requestId: id, loaderId: loaderId ?? frame.loaderId, documentURL: kind === 'document' ? hop : frame.url,
              request: this.#describe(request, /^cookie2?$/i, target), timestamp: performance.now() / 1000, wallTime: Date.now() / 1000,
              initiator: { type: kind === 'document' ? 'other' : kind === 'fetch' || kind === 'xhr' ? 'script' : 'parser' }, redirectHasExtraInfo,
              ...(redirected ? { redirectResponse: redirected } : {}), type, frameId: frame.id, hasUserGesture: false,
            });
          }
        }
        if (this.offline && target.protocol !== 'data:') return fail('net::ERR_INTERNET_DISCONNECTED');
        if (kind !== 'document' && target.protocol === 'http:' && !isTrustworthy(target) &&
            /^https:/i.test(frame.site || frame.url) &&
            ['font','script','module','stylesheet','worker','xhr','fetch','eventsource'].includes(kind))
          return { ...fail('', 'mixed-content'), refused: true };
        if (/^https?:$/.test(target.protocol) && page.browser.blockRequest?.(hop,type))
          return fail('net::ERR_BLOCKED_BY_CLIENT');
        if (this.blocked.some(p => globToRegExp('*' + p + '*').test(hop))) return fail('net::ERR_BLOCKED_BY_CLIENT');
        let response = null, wire = null, overrideHeaders = null, revalidated = null;
        const client = !quietSW && this.#intercepts.size ? this.#intercept(hop,type) : null;
        let interceptionId;
        if (kind === 'document' && target.protocol === 'data:') {
          response = fromData(hop);
          if (!response) return fail('net::ERR_INVALID_URL');
        } else {
          if (!fontHit && page.context.services && !this.bypass.size && !bypassWorkers &&
              !frame.serviceWorker && !tainted) {
            response = await page.context.services.intercept(frame,request,kind,control.signal,loaderId,navigation);
            if (response?.error) return fail(control.signal.aborted ? 'net::ERR_ABORTED' : 'net::ERR_FAILED');
          }
          if (!response && client) {
            interceptionId = `interception-${id}-${++this.#nextId}`;
            const verdict = await this.#pause(client, interceptionId, request, type, control.signal, frame, {networkId:id, ...(prevInterceptionId ? {redirectedRequestId:prevInterceptionId} : {})});
            if (verdict.action === 'fail') return fail(verdict.reason === 'Aborted' ? 'net::ERR_ABORTED' : 'net::ERR_' + verdict.reason.replace(/([a-z])([A-Z])/g, '$1_$2').toUpperCase().replace(/^FAILED$/, 'FAILED'));
            if (verdict.action === 'fulfill') response = verdict.response;
            else {
              if (verdict.request.headers) {
                let vh = verdict.request.headers;
                if (droppedBody) vh = vh.filter(([k]) => !/^content-(encoding|language|location|type)$/i.test(k));
                // CDP replaces ordinary headers for one hop. The referrer
                // is separate request state, even when omitted from that list.
                const supplied = headerLookup(vh, 'referer');
                if (supplied === null) {
                  if (h.has('referer')) vh.push(['Referer', h.get('referer')]);
                } else if (supplied === '' || (/^https?:\/\//i.test(supplied) && URL.canParse(supplied))) {
                  // A debugger-supplied URL survives a redirect unless an
                  // explicit policy restricts it. Never send it on downgrade.
                  referrer = supplied;
                  referer = undefined;
                  policy ||= frame.referrerPolicy || 'no-referrer-when-downgrade';
                }
                overrideHeaders = vh;
                verdict.request = { ...verdict.request, headers: vh };
              }
              request = { ...request, ...verdict.request };
              // Always refresh cookies from the browser cookie store on continue.
              const finalUrl = request.url === hop ? target : new URL(request.url);
              const sendCookies = !script || (credentials !== 'omit' && (credentials === 'include' || finalUrl.origin === origin));
              const freshCookie = !sendCookies ? '' : page.context.cookies.header(finalUrl.href, from && /^https?:/.test(from) ? from : null, kind === 'document');
              request.headers = request.headers.filter(([k]) => k.toLowerCase() !== 'cookie');
              if (freshCookie) request.headers.push(['cookie', freshCookie]);
            }
          }
        }
        const httpCache = page.context.httpCache;
        const useMapH = !client;
        const reqCCRaw = useMapH ? (h.get('cache-control') || '') : (headerLookup(request.headers, 'cache-control') || '');
        const reqCC = reqCCRaw ? parseCC(reqCCRaw) : {};
        const reqNoStore = !!reqCC['no-store'];
        const reqNoCache = !!reqCC['no-cache'] || reqCC['max-age'] === '0';
        const reqOnlyIfCached = !!reqCC['only-if-cached'];
        const reqRangeRaw = useMapH ? (h.get('range') ?? null) : headerLookup(request.headers, 'range');
        const reqRange = reqRangeRaw ? parseByteRange(reqRangeRaw) : null;
        const canUseCache = !response && httpCache && /^https?:$/.test(target.protocol) &&
          request.method === 'GET' && !this.cacheDisabled && !this.#intercepts.size && cache !== 'no-store' && cache !== 'reload' && !reqNoStore;
        const callerConditional = useMapH
          ? (h.has('if-modified-since') || h.has('if-none-match') || h.has('if-match') || h.has('if-unmodified-since') || h.has('if-range'))
          : request.headers.some(([k]) => /^if-(modified-since|none-match|match|unmodified-since|range)$/i.test(k));
        let coalesceDone = null;
        let coalesceSlot = null;
        try {
        if (canUseCache) {
          const cacheUrl = request.url === hop ? bare : request.url;
          let cached = fontHit || httpCache.lookup(cacheUrl, request.headers, cookies);
          const serveCached = entry => {
            if (reqRange) {
              const sliced = sliceForRange(entry, reqRange);
              if (sliced) { sliced.protocol = entry.protocol; emitServedFromCache(); return sliced; }
              return null;
            }
            // A full read must see one complete representation, including
            // when the response is streamed before we have all its bytes.
            if (entry.status === 206) return null;
            emitServedFromCache();
            return { status: entry.status, statusText: entry.statusText, protocol: entry.protocol, headers: entry.headers, bytes: entry.bytes, fromDiskCache: true, _entry: entry };
          };
          const canCoalesce = !fontHit && !callerConditional && !reqRange && !reqNoCache && cache === 'default' && !client && !stream &&
              !page.context.services && (useMapH ? !h.has('authorization') : headerLookup(request.headers, 'authorization') === null) &&
              (kind === 'module' || kind === 'script' || kind === 'stylesheet' || kind === 'font');
          const needsNetwork = !cached || (!httpCache.isFresh(cached, reqCC) && !httpCache.canSwr(cached));
          if (canCoalesce && needsNetwork) {
            const ck = `${cacheUrl}\0${cookies ? 1 : 0}`;
            const inflight = httpCache.pending.get(ck);
            if (inflight) {
              await new Promise(resolve => {
                if (control.signal.aborted) { resolve(); return; }
                const onAbort = () => resolve();
                control.signal.addEventListener('abort', onAbort, { once: true });
                inflight.promise.finally(() => { control.signal.removeEventListener?.('abort', onAbort); resolve(); });
              });
              if (control.signal.aborted) return fail('net::ERR_ABORTED');
              const sh = inflight.shared;
              if (sh && sh.cred === cookies && sh.status === 200 &&
                  sh.vary.every(([name, expected]) => (headerLookup(request.headers, name) ?? '') === expected)) {
                response = serveCached(sh);
              } else {
                cached = httpCache.lookup(cacheUrl, request.headers, cookies);
              }
            } else {
              let finish;
              const promise = new Promise(r => { finish = r; });
              const slot = { promise, shared: null };
              httpCache.pending.set(ck, slot);
              coalesceSlot = slot;
              coalesceDone = () => { if (httpCache.pending.get(ck) === slot) httpCache.pending.delete(ck); finish(); };
            }
          }
          if (response) {}
          else if (fontHit) response = serveCached(fontHit);
          else if (cache === 'only-if-cached' || reqOnlyIfCached) {
            const served = cached ? serveCached(cached) : null;
            if (!served) {
              if (reqOnlyIfCached && cache !== 'only-if-cached') {
                response = { status: 504, statusText: 'Gateway Timeout', headers: [], bytes: Buffer.alloc(0) };
              } else return fail('net::ERR_CACHE_MISS');
            } else response = served;
          } else if (cache === 'force-cache') {
            if (cached) response = serveCached(cached);
          } else if (cached && !callerConditional) {
            if (cache === 'default' && !reqNoCache && httpCache.isFresh(cached, reqCC)) {
              response = serveCached(cached);
            } else if (cache === 'default' && !reqNoCache && httpCache.canSwr(cached)) {
              response = serveCached(cached);
              if (response) {
                this.load(frame, { kind, url: bare, method: 'GET', headers, credentials, mode, cache: 'reload', bypassWorkers: true, sourceSite }).catch(() => {});
              }
            } else if (!reqRange && cached.status !== 206 && (cached.etag || cached.lastModified)) {
              revalidated = cached;
              if (cached.etag) request.headers.push(['if-none-match', cached.etag]);
              if (cached.lastModified) request.headers.push(['if-modified-since', cached.lastModified]);
            }
          }
        } else if (!response && (cache === 'only-if-cached' || reqOnlyIfCached)) {
          if (reqOnlyIfCached && cache !== 'only-if-cached') {
            response = { status: 504, statusText: 'Gateway Timeout', headers: [], bytes: Buffer.alloc(0) };
          } else return fail('net::ERR_CACHE_MISS');
        }
        if (freshFont && !response) return {error:'net::ERR_CACHE_MISS'};
        if (!response) {
          if (request.url !== hop && page.browser.blockRequest?.(request.url,type))
            return fail('net::ERR_BLOCKED_BY_CLIENT');
          if (!/^https?:$/.test(target.protocol)) return fail('net::ERR_UNKNOWN_URL_SCHEME');
          if (script && tainted && mode !== 'no-cors') {
            // As in other browsers, an EventSource's Last-Event-ID needs no preflight.
            const unsafe = unsafeHeaders(request.headers.filter(([k]) => headers.some(([x]) => x.toLowerCase() === k.toLowerCase())))
              .filter(k => kind !== 'eventsource' || k !== 'last-event-id');
            const plain = /^(GET|HEAD|POST)$/.test(request.method), open = credentials !== 'include', key = `${!open} ${sent} ${bare}`;
            const known = (plain || isAllowed(key, 'method', request.method) || (open && isAllowed(key, 'method', '*'))) && unsafe.every(k => isAllowed(key, 'header', k) || (open && k !== 'authorization' && isAllowed(key, 'header', '*')));
            if (!known || (redirected && !plain)) {
              const preflightUrl = request.url === hop ? bare : request.url;
              const preflightTarget = new URL(preflightUrl);
              const preflightHeaders = {
                accept: '*/*', origin: sent, 'access-control-request-method': request.method,
                ...(unsafe.length ? { 'access-control-request-headers': unsafe.join(',') } : {}),
                ...(h.has('referer') ? { referer: h.get('referer') } : {}),
                ...(isTrustworthy(preflightTarget) ? {
                  'sec-fetch-dest': 'empty', 'sec-fetch-mode': 'cors',
                  'sec-fetch-site': !origin || origin === 'null' ? 'cross-site' : preflightTarget.origin === origin ? 'same-origin' : sameSiteOrigin(origin, preflightTarget) ? 'same-site' : 'cross-site',
                } : {}),
                'user-agent': page.userAgent,
              };
              let ok;
              try {
                ok = await transportFetch(preflightUrl, {
                  contextId: page.context.id,
                  method: 'OPTIONS', headers: Object.entries(preflightHeaders), signal: control.signal,
                });
                await ok.body?.cancel();
              } catch (e) { return failed(e, true); }
              const say = k => ok.headers.get('access-control-' + k) ?? '';
              const methods = tokens(say('allow-methods')), names = tokens(say('allow-headers'))?.map(x => x.toLowerCase());
              const anyway = l => open && l.includes('*');
              const why = !ok.ok ? 'It does not have HTTP ok status.' : say('allow-origin') !== sent && !(open && say('allow-origin') === '*') ? `No matching 'Access-Control-Allow-Origin' header is present on the requested resource.`
                : !open && say('allow-credentials') !== 'true' ? `The value of the 'Access-Control-Allow-Credentials' header in the response is '${say('allow-credentials')}' which must be 'true'.`
                : !methods || !names ? `Cannot parse Access-Control-Allow-${methods ? 'Headers' : 'Methods'} response header field in preflight response.`
                : !plain && !methods.includes(request.method) && !anyway(methods) ? `Method ${request.method} is not allowed by Access-Control-Allow-Methods in preflight response.`
                : unsafe.some(k => !names.includes(k) && (k === 'authorization' || !anyway(names))) ? `Request header field ${unsafe.find(k => !names.includes(k))} is not allowed by Access-Control-Allow-Headers in preflight response.` : null;
              if (why) return refuse(hop, 'Response to preflight request doesn\'t pass access control check: ' + why);
              const maxAgeRaw = say('max-age').trim();
              const age = /^-?\d+$/.test(maxAgeRaw) ? Math.max(0, Math.min(Number(maxAgeRaw), 7200)) : 5;
              if (age > 0) {
                for (const m of plain ? methods : [...methods, request.method]) allowed.set(`${key} method ${m}`, Date.now() + age * 1000);
                for (const k of names) allowed.set(`${key} header ${k}`, Date.now() + age * 1000);
              }
            }
            pass = key;
          }
          let r;
          const destination = request.url === hop ? bare : request.url;
          let outbound = request.headers.map(([k, v]) => [cased(k, overrideHeaders), v]);
          for (let attempt = 0; ; attempt++) {
            try {
              r = await transportFetch(destination, {
                contextId: page.context.id, bodySourceNull,
                method: request.method, headers: outbound, signal: control.signal,
                body: request.method === 'GET' || request.method === 'HEAD' ? undefined : request.body ?? undefined,
              });
            } catch (e) { forget(); return failed(e, true); }
            // Match Chromium's limit before exposing a response or reading
            // any body data. Unknown codings count toward the same limit.
            const encoding = r.headers.get('content-encoding');
            if (encoding && encoding.split(',', 11).length > 10) {
              await r.body?.cancel();
              return fail('net::ERR_ABORTED');
            }
            if (r.status !== 401 || !client?.auth || attempt || !cookies || tainted ||
                this.#intercepts.get(client.session) !== client) break;
            const challenge = r.headers.get('www-authenticate') || '';
            if (!/^Basic(?:\s|$)/i.test(challenge)) break;
            const realm = /\brealm\s*=\s*(?:"((?:[^"\\]|\\.)*)"|([^,\s]+))/i.exec(challenge);
            const authChallenge = {source:'Server', origin:new URL(destination).origin, scheme:'basic',
              realm:realm?.[1]?.replace(/\\(.)/g,'$1') ?? realm?.[2] ?? ''};
            const verdict = await this.#pause(client, interceptionId, request, type, control.signal, frame, {authChallenge});
            if (verdict.action !== 'authorize' && !control.signal.aborted) break;
            await r.body?.cancel();
            if (control.signal.aborted) return fail('net::ERR_ABORTED');
            // Only retry this challenge. Redirects reconstruct their own headers.
            outbound = outbound.filter(([key]) => key.toLowerCase() !== 'authorization');
            outbound.push(['Authorization', 'Basic ' + Buffer.from(verdict.value).toString('base64')]);
          }
          wire = r.wire;
          const clear = cookies && r.headers.get('clear-site-data');
          if (clear) {
            const parts = clear.split(',').map(t => t.trim());
            const wild = parts.includes('"*"');
            const site = request.url === hop ? target : new URL(destination);
            const trustworthy = site.protocol === 'https:' || site.protocol === 'http:' && ['localhost','127.0.0.1','[::1]'].includes(site.hostname);
            if (trustworthy) {
              if (wild || parts.includes('"storage"')) {
                page.context.services?.clear(site.origin);
                page.context.indexedDB.clear(site.origin);
                page.context.cacheStorage.clear(site.origin);
                page.browser.changeStorage(page.context,null,site.origin,{});
              }
              if (wild || parts.includes('"cookies"')) {
                page.context.cookies.clearOrigin(site.origin);
                page.browser.cookiesChanged(page.context);
              }
              if (wild || parts.includes('"cache"')) page.context.httpCache.clearOrigin(site.origin);
            }
          }
          const list = wire.rawResponseHeaders ?? [...[...r.headers].filter(([k]) => k.toLowerCase() !== 'set-cookie'), ...r.headers.getSetCookie().map(c => ['set-cookie', c])];
          if (r.status === 304 && revalidated) {
            if (r.body) await r.body.cancel();
            let sameMeta = true;
            const prevMeta = entryMeta(revalidated);
            for (let i = 0; i < list.length; i++) {
              const lk = list[i][0].toLowerCase();
              const lv = list[i][1];
              if (lk === 'date' || lk === 'connection' || lk === 'keep-alive') continue;
              if (lk === 'etag') { if (lv !== revalidated.etag) { sameMeta = false; break; } continue; }
              if (lk === 'cache-control') { if (lv !== prevMeta.cacheControl) { sameMeta = false; break; } continue; }
              if (lk === 'last-modified') { if (lv !== revalidated.lastModified) { sameMeta = false; break; } continue; }
              if (lk === 'vary') { if (lv !== prevMeta.varyRaw) { sameMeta = false; break; } continue; }
              sameMeta = false;
              break;
            }
            if (sameMeta) {
              revalidated.storedAt = Date.now();
              revalidated.age = 0;
              wire.rawResponseHeaders = revalidated.headers;
              wire.headersText = prevMeta.headersText ?? (prevMeta.headersText = `HTTP/1.1 ${revalidated.status} ${revalidated.statusText}\r\n` + revalidated.headers.map(([k, v]) => `${k}: ${v}\r\n`).join('') + '\r\n');
              wire.headerBytes = wire.headersText.length;
              response = { status: revalidated.status, statusText: revalidated.statusText, headers: revalidated.headers, bytes: revalidated.bytes, extraInfo: true, revalidated: true, _entry: revalidated };
            } else {
              const freshNames = new Set(list.map(([k]) => k.toLowerCase()));
              const merged = [...revalidated.headers.filter(([k]) => !freshNames.has(k.toLowerCase())), ...list];
              wire.rawResponseHeaders = merged;
              wire.headersText = `HTTP/1.1 ${revalidated.status} ${revalidated.statusText}\r\n` + merged.map(([k, v]) => `${k}: ${v}\r\n`).join('') + '\r\n';
              wire.headerBytes = wire.headersText.length;
              response = { status: revalidated.status, statusText: revalidated.statusText, headers: merged, bytes: revalidated.bytes, extraInfo: true, revalidated: true };
            }
          } else {
            response = { status: r.status, statusText: r.statusText, headers: list, stream: r, extraInfo: true };
          }
        }
        if (httpCache && /^https?:$/.test(target.protocol) && !['GET', 'HEAD', 'OPTIONS'].includes(request.method) && response.status < 400) {
          const dest = request.url === hop ? bare : request.url;
          httpCache.invalidate(dest);
          for (const hName of ['location', 'content-location']) {
            const loc = headerLookup(response.headers, hName);
            if (loc) try { const u = new URL(loc, dest); if (u.origin === target.origin) httpCache.invalidate(u.href); } catch {}
          }
        }
        let hadSetCookie = false;
        if (!response._entry) {
          for (let i = 0; i < response.headers.length; i++) {
            if (response.headers[i][0].toLowerCase() === 'set-cookie') {
              hadSetCookie = true;
              if (cookies) page.context.cookies.setHeader(hop, response.headers[i][1]);
            }
          }
        }
        const get = k => headerLookup(response.headers, k) ?? '';
        const meta = response._entry ? entryMeta(response._entry) : null;
        let extracted, mime, charset, nosniff, headerBytes, descHeaders;
        if (meta) {
          extracted = meta.extracted;
          mime = meta.mime;
          charset = meta.charset;
          nosniff = meta.nosniff;
          headerBytes = wire?.headerBytes ?? meta.headerBytes;
          descHeaders = meta.headersObj;
        } else {
          const ctVals = headerLookupAll(response.headers, 'content-type');
          extracted = ctVals ? extractMime(ctVals) : null;
          mime = extracted?.essence ?? '';
          charset = extracted?.params.get('charset') ?? '';
          nosniff = isNoSniff(response.headers);
          headerBytes = wire?.headerBytes ?? (17 + response.statusText.length +
            response.headers.reduce((n, [k, v]) => n + k.length + v.length + 4, 0));
          descHeaders = headerObject(response.headers, response.extraInfo ? /^set-cookie2?$/i : null);
        }
        const hasExtraInfo = !!response.extraInfo;
        if (hasExtraInfo && !quietSW) {
          const sidE = page.singleNetSession();
          if (sidE) {
            const reqRawJ = JSON.stringify(rawHeaderObject(wire?.rawRequestHeaders ?? request.headers));
            page.browser.write(`{"sessionId":"${sidE}","method":"Network.requestWillBeSentExtraInfo","params":{"requestId":"${id}","associatedCookies":[],"headers":${reqRawJ}}}`);
            if (meta && wire?.rawResponseHeaders === response.headers && wire?.protocol !== 'h2') {
              const rj = meta.rawHeadersJson ?? (meta.rawHeadersJson = JSON.stringify(meta.rawHeadersObj ?? (meta.rawHeadersObj = rawHeaderObject(response.headers))));
              const htj = meta.headersTextJson ?? (meta.headersTextJson = JSON.stringify(wire.headersText));
              page.browser.write(`{"sessionId":"${sidE}","method":"Network.responseReceivedExtraInfo","params":{"requestId":"${id}","blockedCookies":[],"headers":${rj},"headersText":${htj},"resourceIPAddressSpace":"Local","statusCode":${response.status}}}`);
            } else {
              emitNet('Network.responseReceivedExtraInfo', {
                requestId: id, blockedCookies: [],
                headers: meta && wire?.rawResponseHeaders === response.headers ? (meta.rawHeadersObj ?? (meta.rawHeadersObj = rawHeaderObject(response.headers))) : rawHeaderObject(wire?.rawResponseHeaders ?? response.headers),
                headersText: wire?.protocol === 'h2' ? undefined : wire?.headersText ?? (`HTTP/1.1 ${response.status} ${response.statusText}\r\n` + response.headers.map(([k, v]) => `${k}: ${v}\r\n`).join('') + '\r\n'),
                resourceIPAddressSpace: 'Local', statusCode: response.status,
              });
            }
          } else {
            emitNet('Network.requestWillBeSentExtraInfo', {
              requestId: id, associatedCookies: [],
              headers: rawHeaderObject(wire?.rawRequestHeaders ?? request.headers),
            });
            emitNet('Network.responseReceivedExtraInfo', {
              requestId: id, blockedCookies: [],
              headers: meta && wire?.rawResponseHeaders === response.headers ? (meta.rawHeadersObj ?? (meta.rawHeadersObj = rawHeaderObject(response.headers))) : rawHeaderObject(wire?.rawResponseHeaders ?? response.headers),
              headersText: wire?.protocol === 'h2' ? undefined : wire?.headersText ?? (`HTTP/1.1 ${response.status} ${response.statusText}\r\n` + response.headers.map(([k, v]) => `${k}: ${v}\r\n`).join('') + '\r\n'),
              resourceIPAddressSpace: 'Local', statusCode: response.status,
            });
          }
        }
        const makeDescribed = () => ({
          url: hop, status: response.status, statusText: response.statusText,
          headers: descHeaders,
          mimeType: mime, charset,
          connectionReused: wire?.connectionReused ?? false, connectionId: wire?.connectionId ?? 0, fromDiskCache: !!response.fromDiskCache, fromServiceWorker: !!response.worker, fromPrefetchCache: false, encodedDataLength: headerBytes,
          timing: { requestTime: started, proxyStart: -1, proxyEnd: -1, dnsStart: -1, dnsEnd: -1, connectStart: -1, connectEnd: -1, sslStart: -1, sslEnd: -1, workerStart: -1, workerReady: -1, workerFetchStart: -1, workerRespondWithSettled: -1, sendStart: 0, sendEnd: 0, pushStart: 0, pushEnd: 0, receiveHeadersStart: 0, receiveHeadersEnd: (performance.now() / 1000 - started) * 1000 },
          responseTime: Date.now(), protocol: wire?.protocol ?? response.protocol ?? 'http/1.1', alternateProtocolUsage: 'unspecifiedReason', securityState: target.protocol === 'https:' ? 'secure' : 'insecure',
        });
        // Checks of a response from another origin, for the redirects too.
        const barred = async why => {
          if (response.stream?.body && !response.stream.body.locked) await Promise.resolve(response.stream.body.cancel()).catch(() => {});
          emitNet('Network.responseReceived', { requestId: id, loaderId: frame.loaderId, timestamp: performance.now() / 1000, type, response: makeDescribed(), hasExtraInfo, frameId: frame.id });
          return refuse(hop, why);
        };
        if (kind !== 'document' && mode === 'no-cors' && crossOrigin && keptFrom(get('cross-origin-resource-policy'), origin, hop)) return barred('the response\'s Cross-Origin-Resource-Policy keeps it.');
        if ((kind === 'script' || kind === 'worker' || kind === 'stylesheet') && response.status < 400 && !(response.status >= 300 && get('location')) && nosniff && !(kind === 'stylesheet' ? mime === 'text/css' : javascriptMime(mime))) return barred('its MIME type isn\'t one for that, and sniffing is off.');
        // A cross-origin response is readable only with the server's leave.
        if (script && tainted && mode !== 'no-cors') {
          const allow = get('access-control-allow-origin').replace(/^[\t ]+|[\t ]+$/g, ''), include = credentials === 'include';
          const why = allow !== sent && !(allow === '*' && !include) ? `No matching 'Access-Control-Allow-Origin' header is present on the requested resource.` : include && get('access-control-allow-credentials') !== 'true' ? `The value of the 'Access-Control-Allow-Credentials' header in the response is '${get('access-control-allow-credentials')}' which must be 'true' when the request's credentials mode is 'include'.` : '';
          if (why) { forget(); return barred(why); }
        }
        if (bodySourceNull && response.status === 401) {
          await response.stream?.body?.cancel();
          return fail('net::ERR_FAILED');
        }
        timingAllowed &&= (target.origin === origin && !tainted) || response.headers.some(([k, v]) =>
          k.toLowerCase() === 'timing-allow-origin' && v.split(',').some(x => x.trim() === '*' || x.trim() === sent));
        const locations = (response.status >= 301 && response.status <= 308 && response.status !== 304 && response.status !== 305 && response.status !== 306 && redirect !== 'manual') ? headerLookupAll(response.headers, 'location') : null;
        if (locations) {
          await response.stream?.body?.cancel();
          if (bodySourceNull && response.status !== 303) return fail('net::ERR_FAILED');
          if (httpCache && /^https?:$/.test(target.protocol) && request.method === 'GET' && !response.worker && !response.fromDiskCache && cache !== 'no-store' && !reqNoStore && !this.cacheDisabled && !client) {
            httpCache.store(request.url === hop ? bare : request.url, response.status, response.statusText, response.headers, request.headers, Buffer.from('', 'latin1'), cookies, request.method, wire?.protocol);
          }
          if (redirect === 'error' || locations.length > 1) return fail('net::ERR_FAILED');
          const location = locations[0];
          if (!location.trim()) return fail('net::ERR_FAILED');
          let next;
          try { next = new URL(location.replace(/[\x80-\xff]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase()), hop); }
          catch { return fail('net::ERR_FAILED'); }
          if (script && !/^https?:$/.test(next.protocol)) return { ...fail('net::ERR_UNSAFE_REDIRECT'), refused: true };
          if (script && mode === 'cors' && (next.username || next.password) && (tainted || next.origin !== origin)) return refuse(hop, 'the redirect has credentials in its URL.');
          redirected = makeDescribed();
          redirectHasExtraInfo = hasExtraInfo;
          prevInterceptionId = interceptionId ?? prevInterceptionId;
          const rp = get('referrer-policy');
          if (rp) {
            let nextPolicy = null;
            for (const tok of rp.split(',')) { const t = tok.trim().toLowerCase(); if (VALID_RP.has(t)) nextPolicy = t; }
            if (nextPolicy) policy = nextPolicy;
          }
          if (next.origin !== target.origin) crossed = true;
          if ((tainted || navTainted) && next.origin !== target.origin) sent = 'null';
          if (next.origin !== target.origin) headers = headers.filter(([k]) => !/^(authorization|proxy-authorization|cookie|host)$/i.test(k));
          if (kind === 'document' && frame.repeatsAncestor(next.href))
            return { ...fail('net::ERR_ABORTED'), repeated:true };
          hop = next.href;
          if (!next.hash && target.hash) hop += target.hash;
          // Redirect the effective upload, including a CDP method or byte
          // replacement. A 307/308 must never resurrect the original body.
          method = request.method;
          body = method === 'GET' || method === 'HEAD' ? null : request.body;
          if (((response.status === 301 || response.status === 302) && method === 'POST') ||
              (response.status === 303 && method !== 'GET' && method !== 'HEAD')) {
            method = 'GET';
            body = null;
            droppedBody = true;
            headers = headers.filter(([k]) => !/^content-(encoding|language|location|type)$/i.test(k));
          }
          continue;
        }
        const sri = parseIntegrity(integrity);
        const noCorsOpaque = kind !== 'document' && tainted && mode === 'no-cors' && !response.worker;
        // fetch() hands the page nothing of an opaque response, whatever it
        // holds. The blocking is for what the renderer itself consumes.
        const orbOpaque = noCorsOpaque && kind !== 'fetch';
        if (sri.length && noCorsOpaque) return barred('integrity check requires a non-opaque response.');
        let orbSniff = false;
        if (orbOpaque) {
          if (response.status === 206) {
            // An untyped initial range can produce a filtered fetch response.
            // Other consumers need a known type. Keep nosniff in force below.
            if (!mime || isOrbBlocklisted(mime) || isOrbNeverSniffed(mime))
              return barred('ORB blocked opaque 206 response.');
            const range = parseContentRange(get('content-range'));
            if (!range || range.start !== 0 || !Number.isSafeInteger(range.end) ||
                (range.total !== null && (!Number.isSafeInteger(range.total) || range.end >= range.total)))
              return barred('ORB blocked invalid opaque initial range.');
          } else if (response.status < 200 || response.status >= 300) {
            return barred('ORB blocked opaque non-ok response.');
          }
          if (isOrbNeverSniffed(mime)) return barred('ORB blocked opaque response MIME type.');
          if (nosniff && (!mime || isOrbBlocklisted(mime))) return barred('ORB blocked opaque response with nosniff.');
          if (isOrbBlocklisted(mime)) orbSniff = true;
        }
        // A 204 resolves fetch at the headers. Finish its empty read before
        // delivering them so a following fetch sees the fresh cache entry.
        const bufferBeforeStream = sri.length > 0 || response.status === 204;
        let orbPending = orbSniff;
        let orbSent = false;
        const emitReceived = () => {
          if (orbSent) return;
          orbSent = true;
          if (quietSW) return;
          const sidR = page.singleNetSession();
          if (sidR) {
            const mh = meta ? (meta.headersJson ?? (meta.headersJson = JSON.stringify(meta.headersObj))) : JSON.stringify(descHeaders);
            const ts = performance.now() / 1000;
            const recvEnd = (ts - started) * 1000;
            const nowMs = Date.now();
            const proto = wire?.protocol ?? response.protocol ?? 'http/1.1';
            const sec = target.protocol === 'https:' ? 'secure' : 'insecure';
            page.browser.write(`{"sessionId":"${sidR}","method":"Network.responseReceived","params":{"requestId":"${id}","loaderId":${JSON.stringify(loaderId ?? frame.loaderId)},"timestamp":${ts},"type":"${type}","response":{"url":${JSON.stringify(hop)},"status":${response.status},"statusText":${JSON.stringify(response.statusText)},"headers":${mh},"mimeType":${JSON.stringify(mime)},"charset":${JSON.stringify(charset)},"connectionReused":${wire?.connectionReused ? 'true' : 'false'},"connectionId":${wire?.connectionId ?? 0},"fromDiskCache":${response.fromDiskCache ? 'true' : 'false'},"fromServiceWorker":${response.worker ? 'true' : 'false'},"fromPrefetchCache":false,"encodedDataLength":${headerBytes},"timing":{"requestTime":${started},"proxyStart":-1,"proxyEnd":-1,"dnsStart":-1,"dnsEnd":-1,"connectStart":-1,"connectEnd":-1,"sslStart":-1,"sslEnd":-1,"workerStart":-1,"workerReady":-1,"workerFetchStart":-1,"workerRespondWithSettled":-1,"sendStart":0,"sendEnd":0,"pushStart":0,"pushEnd":0,"receiveHeadersStart":0,"receiveHeadersEnd":${recvEnd}},"responseTime":${nowMs},"protocol":"${proto}","alternateProtocolUsage":"unspecifiedReason","securityState":"${sec}"},"hasExtraInfo":${hasExtraInfo ? 'true' : 'false'},"frameId":"${frame.id}"}}`);
          } else {
            emitNet('Network.responseReceived', { requestId: id, loaderId: loaderId ?? frame.loaderId, timestamp: performance.now() / 1000, type, response: makeDescribed(), hasExtraInfo, frameId: frame.id });
          }
        };
        if (!bufferBeforeStream && !orbPending) emitReceived();
        if (!quietSW && response.status >= 400) page.resourceError(hop,id,
          'the server responded with a status of ' + response.status + ' (' + response.statusText + ')');
        let bytes = response.bytes;
        let discardBody = false;
        const cleanHeaders = response._entry ? response.headers : response.headers.filter(([k]) => !/^set-cookie/i.test(k));
        const last = { status: response.status, statusText: response.statusText, headers: cleanHeaders, url: hop, bytes, type: meta ? meta.contentType : get('content-type'), mime, disposition: meta ? meta.disposition : get('content-disposition'), redirected: hop !== url, crossed, cors: script && tainted && mode !== 'no-cors', opaque: script && tainted && mode === 'no-cors' };
        // Kept apart from the headers, which an opaque response doesn't show.
        const serverTiming = timingAllowed ? response.headers.filter(([k]) => k.toLowerCase() === 'server-timing').map(([, v]) => v) : [];
        if (serverTiming.length) last.serverTiming = serverTiming;
        // Once the response is a download, enforce the active sandbox
        // before consuming any of the attachment body or caching it.
        if (kind === 'document' && !displayable(last) && !frame.allows('downloads')) {
          await response.stream?.body?.cancel();
          return fail('net::ERR_ABORTED');
        }
        // Resource Timing. A navigation always sees its own response; anyone
        // else needs the timing allow check. Also kept apart from the headers.
        if ((timingAllowed || kind === 'document') && /^https?:$/.test(target.protocol)) {
          const base = started * 1000, t = wire?.times ?? {};
          const at = v => v === undefined ? null : Math.max(0, v - base);
          last.timing = { base,
            protocol: response.worker ? '' : response.protocol ?? wire?.protocol ?? 'http/1.1',
            cache: response.fromDiskCache ? 'cache' : '',
            marks: [t.dnsStart, t.dnsEnd, t.connectStart, t.secureStart, t.connectEnd, t.requestStart, performance.now()].map(at) };
        }
        const partial = progress && kind === 'document' && mime === 'text/html' && displayable(last);
        const streams = kind === 'eventsource' || stream;
        // The script engine only needs to know that the opaque response
        // arrived. Keep both its metadata and bytes on the host.
        const opaqueFetch = stream && kind === 'fetch' && last.opaque;
        const beginResponse = first => {
          emitReceived();
          if (!streams) return;
          if (opaqueFetch) return part({more:true, opaque:true, serverTiming:last.serverTiming, timing:last.timing});
          part({ more:true, status:last.status, statusText:last.statusText,
            headers:kind === 'eventsource' ? response.headers : last.headers, url:hop,
            redirected:last.redirected, crossed, cors:last.cors, opaque:last.opaque, serverTiming:last.serverTiming, timing:last.timing,
            cookies:page.context.cookies.forScript(frame.site) });
          if (stream && first?.length) part({ more:true, chunk:first.toString('latin1') });
        };
        if (!bufferBeforeStream && !orbPending) beginResponse(bytes);
        if (!bytes) {
          const parts = [];
          let size = 0;
          const orbChunks = [];
          let orbSize = 0;
          let orbBlocked = false;
          // A text stream may never reach EOF. Keep nothing of an opaque one
          // that isn't a script: no bytes go to the renderer or caches.
          let unclassified = opaqueFetch && mime === 'text/plain';
          try {
            if (response.stream.body) for await (const chunk of response.stream.body) {
              if (orbPending) {
                orbChunks.push(Buffer.from(chunk));
                orbSize += chunk.length;
                if (orbSize >= 1024) {
                  const sniffBuf = Buffer.concat(orbChunks);
                  const allowed = orbAllowsSniffedBody(sniffBuf, get('content-type'));
                  if (!allowed) { orbBlocked = true; break; }
                  orbPending = false;
                  if (!bufferBeforeStream) beginResponse(sniffBuf);
                  parts.push(sniffBuf);
                  size += sniffBuf.length;
                  orbChunks.length = 0;
                }
                continue;
              }
              if (streams && !bufferBeforeStream) {
                emitDataReceived(chunk.length, 0);
                if (!opaqueFetch) part({ more: true, chunk: Buffer.from(chunk).toString('latin1') });
                if (kind === 'eventsource') continue;
              }
              size += chunk.length;
              if (size > MAX_BODY) { control.abort(); return fail('net::ERR_INSUFFICIENT_RESOURCES'); }
              if (partial) progress(last, chunk);
              if (!discardBody) parts.push(chunk);
              if (unclassified && size >= 1024) {
                unclassified = false;
                const length = get('content-length');
                if (orbAllowsSniffedBody(Buffer.concat(parts), get('content-type')) === null && (!length || Number(length) > size)) {
                  discardBody = true;
                  parts.length = 0;
                }
              }
            }
          } catch (e) { return failed(e); }
          if (orbBlocked) return barred('ORB blocked opaque response body.');
          if (orbPending) {
            const sniffBuf = Buffer.concat(orbChunks);
            if (!orbAllowsSniffedBody(sniffBuf, get('content-type'))) return barred('ORB blocked opaque response body.');
            orbPending = false;
            if (!bufferBeforeStream) beginResponse(sniffBuf);
            if (sniffBuf.length) parts.push(sniffBuf);
          }
          bytes = Buffer.concat(parts);
        } else if (orbPending) {
          if (!orbAllowsSniffedBody(bytes, get('content-type'))) return barred('ORB blocked opaque response body.');
          orbPending = false;
          if (!bufferBeforeStream) beginResponse(bytes);
        }
        if (sri.length && !verifyIntegrity(sri, bytes)) {
          emitReceived();
          return fail('net::ERR_FAILED');
        }
        if (bufferBeforeStream) beginResponse(bytes);
        if (!quietSW && !discardBody) this.#remember(id, bytes, mime);
        const destUrl = request.url === hop ? bare : request.url;
        const canStorePost = (request.method === 'POST' || request.method === 'PATCH') && response.status < 400 && (() => {
          const cl = headerLookup(response.headers, 'content-location');
          if (!cl) return false;
          try { return new URL(cl, destUrl).href === destUrl; } catch { return false; }
        })();
        if (!discardBody && httpCache && /^https?:$/.test(target.protocol) && (request.method === 'GET' || canStorePost) && !response.worker && !response.fromDiskCache && cache !== 'no-store' && !reqNoStore && !this.cacheDisabled && !client) {
          const stored = response._entry ?? httpCache.store(destUrl, response.status, response.statusText, response.headers, request.headers, bytes, cookies, request.method, wire?.protocol);
          if (coalesceSlot && stored && stored.status === 200 && !hadSetCookie) {
            coalesceSlot.shared = stored;
          }
        }
        if (coalesceDone) { const done = coalesceDone; coalesceDone = null; done(); }
        // Streams already reported each decoded chunk. Report encoded
        // bytes once, at EOF, when the complete wire count is available.
        const bodyBytes = wire ? wire.bytes + (wire.framing && get('transfer-encoding') === 'chunked' ? wire.framing : 0) : bytes.length;
        emitDataReceived(streams && !response.bytes ? 0 : bytes.length, bodyBytes);
        // The size as received, before content decoding. A stored or
        // revalidated body keeps the size it first arrived with.
        const arrived = wire && !response.revalidated;
        // The native host's count of the bytes received includes chunk framing.
        const payload = wire?.payload ?? wire?.bytes;
        if (arrived) this.#encodedSizes.set(bytes, payload);
        if (last.timing) {
          const encoded = arrived ? payload : this.#encodedSizes.get(bytes) ?? bytes.length;
          Object.assign(last.timing, { encoded, decoded: bytes.length, end: performance.now() - last.timing.base,
            transfer: response.fromDiskCache ? 0 : response.revalidated ? 300 : encoded + 300 });
        }
        last.bytes = bytes;
        // a document that will not be shown ends as a canceled load
        if (kind === 'document' && !displayable(last)) fail('net::ERR_ABORTED');
        else emitLoadingFinished(headerBytes + bodyBytes);
        return last;
        } finally {
          if (coalesceDone) { const done = coalesceDone; coalesceDone = null; done(); }
        }
      }
      return fail('net::ERR_TOO_MANY_REDIRECTS');
    } finally {
      this.#inflight.delete(id);
      frame.networkChanged();
    }
  }

  // Loads for the page's scripts, in the form the engine expects: bodies are
  // strings with one unit per byte, except that the host decodes the kinds
  // which are always text.
  // `part` gets the pieces of a response that streams, and `control` the
  // means to abort it.
  async loadForPage(frame, o, { control, part, response, allowCachedBody = false }) {
    if (o.url.startsWith('blob:')) return this.#page.context.readBlob(frame.origin,o);
    const abort = new AbortController();
    control(abort);
    const r = response || await this.load(frame, { ...o, control: abort, part, body: o.body && Buffer.from(o.body, 'latin1') });
    if (r.error) return { error: r.error, refused: r.refused };
    if (frame.serviceWorker && o.kind === 'worker' && !javascriptMime(r.mime)) return {error:'Unsupported script MIME type'};
    if (o.stream) return { end: true, timing: r.timing };
    const out = { status: r.status, statusText: r.statusText, decodedLength:r.bytes.length, headers: r.headers, url: r.url, redirected: r.redirected, cors: r.cors, body: '', cookies: this.#page.context.cookies.forScript(frame.site) };
    out.serverTiming = r.serverTiming;
    out.timing = r.timing;
    if (r.opaque) return { opaque: true, serverTiming: r.serverTiming, timing: r.timing };
    if (o.kind === 'image') {
      out.mime = r.mime;
      [out.width, out.height] = imageSize(r.bytes, r.mime);
    }
    const isBin = o.kind === 'fetch' || o.kind === 'xhr' || o.kind === 'image' || o.kind === 'font' || o.kind === 'prefetch' || (o.kind === 'module' && r.mime === 'application/wasm');
    if (allowCachedBody && r.bytes.length >= 256 && typeof Process !== 'undefined' && Process.cacheBody) {
      if (isBin) {
        let h = r.bytes._binHandle;
        if (h === undefined) {
          h = Process.cacheBody(r.bytes.bytes, true) || -1;
          r.bytes._binHandle = h;
        }
        if (h > 0) {
          out._bodyHandle = h;
          out._getBody = () => r.bytes.toString('latin1');
          out._onEvict = () => { r.bytes._binHandle = undefined; };
          return out;
        }
      } else if (o.kind === 'module' || o.kind === 'worker' || o.kind === 'eventsource' ||
                 ((o.kind === 'script' || o.kind === 'stylesheet') && !o.charset && (!frame.charset || frame.charset === 'UTF-8'))) {
        let h = r.bytes._textHandle;
        if (h === undefined) {
          const text = textOf(r.bytes, { type: r.type, kind: o.kind, label: o.charset, fallback: frame.charset });
          h = Process.cacheBody(text, false) || -1;
          r.bytes._textHandle = h;
          if (h <= 0) { out.body = text; return out; }
        }
        if (h > 0) {
          out._bodyHandle = h;
          out._getBody = () => textOf(r.bytes, { type: r.type, kind: o.kind, label: o.charset, fallback: frame.charset });
          out._onEvict = () => { r.bytes._textHandle = undefined; };
          return out;
        }
      }
    }
    out.body = isBin ? r.bytes.toString('latin1') : textOf(r.bytes, { type: r.type, kind: o.kind, label: o.charset, fallback: frame.charset });
    return out;
  }
  text(frame, r, kind) { return textOf(r.bytes, { type: r.type, kind, fallback: frame.charset }); }

  // The byte storage is shared. Each inspecting session owns its eviction
  // order and limits, independently of other clients attached to this tab.
  enableBodies(session, {maxTotalBufferSize = 16 * 1024 * 1024, maxResourceBufferSize = MAX_BODY}) {
    if (![maxTotalBufferSize, maxResourceBufferSize].every(n => Number.isSafeInteger(n) && n >= 0))
      throw new Error('Invalid response buffer size');
    const cache = this.#bodies.get(session) ?? {entries:new Map(), size:0};
    cache.limit = maxTotalBufferSize;
    cache.resource = Math.min(maxResourceBufferSize, maxTotalBufferSize);
    this.#bodies.set(session, cache);
    for (const [id, entry] of cache.entries) {
      if (entry.bytes.length > cache.resource) {
        cache.size -= entry.bytes.length;
        cache.entries.delete(id);
      }
    }
    this.#trim(cache);
  }
  disableBodies(session) { this.#bodies.delete(session); }
  #trim(cache) {
    while (cache.entries.size > KEEP_BODIES || cache.size > cache.limit) {
      const oldest = cache.entries.keys().next().value;
      cache.size -= cache.entries.get(oldest).bytes.length;
      cache.entries.delete(oldest);
    }
  }
  #encodedSizes = new WeakMap(); // body -> its length on the wire
  #remember(id, bytes, mime) {
    const entry = {bytes, mime};
    for (const cache of this.#bodies.values()) {
      if (bytes.length > cache.resource) continue;
      cache.size += bytes.length - (cache.entries.get(id)?.bytes.length ?? 0);
      cache.entries.set(id, entry);
      this.#trim(cache);
    }
  }
  // The committed document request uses the loader ID as its request ID.
  committed(loaderId) {
    for (const cache of this.#bodies.values()) {
      const current = cache.entries.get(loaderId);
      cache.entries.clear();
      cache.size = current?.bytes.length ?? 0;
      if (current) cache.entries.set(loaderId, current);
    }
  }
  body(session, requestId) {
    const b = this.#bodies.get(session)?.entries.get(requestId);
    if (!b) throw new Error('No resource with given identifier found');
    const text = /^text\/|json|javascript|xml/.test(b.mime) && isValidUtf8(b.bytes);
    return { body: b.bytes.toString(text ? 'utf8' : 'base64'), base64Encoded: !text };
  }

  #describe(r, omit, parsedTarget = null) {
    const u = parsedTarget && parsedTarget.href === r.url ? parsedTarget : new URL(r.url);
    const href = u.href;
    const hash = u.hash;
    return {
      url: hash ? href.slice(0, href.length - hash.length) : href, ...(hash ? { urlFragment: hash } : {}), method: r.method, headers: headerObject(r.headers, omit),
      ...(r.body ? { postData: r.body.toString(), hasPostData: true, postDataEntries: [{ bytes: r.body.toString('base64') }] } : {}),
      mixedContentType: 'none', initialPriority: 'High', referrerPolicy: 'strict-origin-when-cross-origin', isSameSite: true,
    };
  }

  // ------------------------------------------------------ Fetch domain
  enableFetch(session, {patterns, handleAuthRequests}) {
    const active = (patterns ?? [{}]).filter(p => !p.requestStage || p.requestStage === 'Request')
      .map(p => ({type:p.resourceType, url:globToRegExp(p.urlPattern ?? '*')}));
    this.#intercepts.set(session, {session, patterns:active, auth:!!handleAuthRequests});
  }
  #intercept(url,type) {
    for (const client of this.#intercepts.values()) {
      if (client.patterns.some(p => (!p.type || p.type === type) && p.url.test(url))) return client;
    }
  }
  #pause(client, requestId, request, type, signal, frame, details) {
    const auth = !!details.authChallenge;
    return new Promise(resolve => {
      const cancel = () => done({action:'fail', reason:'Aborted'});
      const done = v => {
        if (this.#paused.get(requestId)?.done !== done) return;
        this.#paused.delete(requestId);
        signal.removeEventListener?.('abort',cancel);
        resolve(v);
      };
      this.#paused.set(requestId, {session:client.session, auth, done});
      if (signal.aborted) { cancel(); return; }
      signal.addEventListener('abort', cancel, {once:true});
      const params = {requestId, request:this.#describe(request), frameId:frame.id,
        resourceType:type === 'Fetch' ? 'XHR' : type, ...details};
      this.#page.browser.send({sessionId:client.session, method:auth ? 'Fetch.authRequired' : 'Fetch.requestPaused', params});
    });
  }
  #resume(session, id, verdict, auth = false) {
    const p = this.#paused.get(id);
    if (!p || p.session !== session || p.auth !== auth)
      throw Object.assign(new Error('Invalid InterceptionId.'), {code:-32602});
    p.done(verdict);
    return {};
  }
  continueWithAuth(session, {requestId,authChallengeResponse:answer}) {
    if (answer?.response === 'Default' || answer?.response === 'CancelAuth')
      return this.#resume(session,requestId,{action:'pass'},true);
    if (answer?.response !== 'ProvideCredentials' || typeof answer.username !== 'string' || typeof answer.password !== 'string')
      throw new Error('Invalid authChallengeResponse');
    return this.#resume(session,requestId,{action:'authorize',value:answer.username + ':' + answer.password},true);
  }
  continueRequest(session,p) {
    const request = {};
    if (p.url) request.url = p.url;
    if (p.method) request.method = p.method;
    if (p.postData !== undefined) request.body = Buffer.from(p.postData, 'base64');
    if (p.headers) request.headers = p.headers.filter(h => !/^(host|content-length|connection|cookie)$/i.test(h.name)).map(h => [h.name, h.value]);
    return this.#resume(session,p.requestId, { action: 'continue', request });
  }
  fulfillRequest(session,p) {
    const headers = (p.responseHeaders ?? []).map(h => [h.name.toLowerCase(), h.value]);
    return this.#resume(session,p.requestId, { action: 'fulfill', response: { status: p.responseCode, statusText: p.responsePhrase ?? '', headers, bytes: Buffer.from(p.body ?? '', 'base64') } });
  }
  failRequest(session,p) { return this.#resume(session,p.requestId, { action: 'fail', reason: p.errorReason }); }
  disableFetch(session) {
    if (!this.#intercepts.delete(session)) return;
    for (const p of [...this.#paused.values()]) if (p.session === session)
      p.done({action:'continue', request:{}});
  }
}
