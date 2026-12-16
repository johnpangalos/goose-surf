// ----------------------------------------------------------------- URL
const SPECIAL = { ftp: 21, file: null, http: 80, https: 443, ws: 80, wss: 443 };
const special = u => Object.hasOwn(SPECIAL, u.scheme);
// Bytes are kept as strings with one unit per byte.
const utf8 = s => $.utf8(s);
const unutf8 = b => $.unutf8(b);
const hexByte = c => (c < 16 ? '%0' : '%') + c.toString(16).toUpperCase();
const pctBytes = b => { let o = ''; for (let i = 0; i < b.length; i++) o += hexByte(b.charCodeAt(i)); return o; };
const pct = (s, set) => s.replace(set, c => pctBytes(utf8(c)));
const unpct = s => (s.includes('%') ? utf8(s).replace(/%[\da-f]{2}/gi, h => String.fromCharCode(parseInt(h.slice(1), 16))) : utf8(s));
const C0SET = /[^\x20-\x7e]/gu, FRAGSET = /[^!#-;=?-_a-~]/gu, QUERYSET = /[^!$-;=?-~]/gu, SPECIALQUERYSET = /[^!$-&(-;=?-~]/gu, PATHSET = /[^!$-;=@-\]_a-z|~]/gu, USERSET = /[^!$-.0-9A-Z_a-z~]/gu;
// A query in the document's encoding.
const pctQuery = (s, u, encoding) => {
  const set = special(u) ? SPECIALQUERYSET : QUERYSET;
  if (encoding === 'UTF-8' || encoding === undefined || u.scheme === 'ws' || u.scheme === 'wss' || !(encoding === 'ISO-2022-JP' ? /[\x0e\x0f\x1b]|[^\0-\x7f]/ : /[^\0-\x7f]/).test(s)) return pct(s, set);
  return inEncoding(s, encoding).map(b => (typeof b === 'number' ? `%26%23${b}%3B` : b.replace(/[^!$-&(-;=?-~]/g, c => hexByte(c.charCodeAt(0))))).join('');
};
// Text as the bytes of an encoding, piece by piece; numbers are what it lacks.
const inEncoding = (s, encoding) => $.encodeText(encoding, s);
// What a page's URLs and forms are encoded in.
const outEncoding = () => { const c = K.charset || 'UTF-8'; return c.startsWith('UTF-16') || c === 'replacement' ? 'UTF-8' : c; };

const toASCII = domain => {
  // The URL parser preserves ASCII labels, including literal xn-- prefixes.
  // Validate the entire domain together only when it needs Unicode mapping.
  if (!/[^\0-\x7f]/.test(domain)) return domain.toLowerCase();
  // Some host converters parse URL delimiters and percent escapes again.
  if (/[#%\/?\\]/.test(domain)) return null;
  return K.ask('domain', { text: domain }) || null;
};
const parseV4 = s => {
  const parts = s.split('.');
  if (parts[parts.length - 1] === '' && parts.length > 1) parts.pop();
  if (parts.length > 4) return null;
  const n = [];
  for (const p of parts) {
    if (p === '') return null;
    const v = /^0x[\da-f]*$/i.test(p) ? (p.length === 2 ? 0 : parseInt(p.slice(2), 16)) : /^0[0-7]*$/.test(p) ? parseInt(p, 8) : /^[1-9]\d*$/.test(p) ? parseInt(p, 10) : NaN;
    if (Number.isNaN(v)) return null;
    n.push(v);
  }
  for (let i = 0; i < n.length - 1; i++) if (n[i] > 255) return null;
  let v = n[n.length - 1];
  if (v >= 256 ** (5 - n.length)) return null;
  for (let i = 0; i < n.length - 1; i++) v += n[i] * 256 ** (3 - i);
  return [3, 2, 1, 0].map(i => Math.floor(v / 256 ** i) % 256).join('.');
};
const endsInNumber = s => { const parts = s.split('.'); if (parts[parts.length - 1] === '') { if (parts.length === 1) return false; parts.pop(); } return /^(\d+|0x[\da-f]*)$/i.test(parts[parts.length - 1]); };
const parseV6 = s => {
  const a = [0, 0, 0, 0, 0, 0, 0, 0];
  let piece = 0, gap = -1, i = 0;
  if (s[0] === ':') { if (s[1] !== ':') return null; i = 2; piece = 1; gap = 1; }
  while (i < s.length) {
    if (piece === 8) return null;
    if (s[i] === ':') { if (gap >= 0) return null; i++; piece++; gap = piece; continue; }
    let v = 0, n = 0;
    while (n < 4 && i < s.length && /[\da-f]/i.test(s[i])) { v = v * 16 + parseInt(s[i], 16); i++; n++; }
    if (s[i] === '.') {
      if (n === 0) return null;
      i -= n;
      if (piece > 6) return null;
      let seen = 0;
      while (i < s.length) {
        let x = -1;
        if (seen > 0) { if (s[i] === '.' && seen < 4) i++; else return null; }
        if (!/\d/.test(s[i] || '')) return null;
        while (/\d/.test(s[i] || '')) { const d = +s[i]; if (x < 0) x = d; else if (x === 0) return null; else x = x * 10 + d; if (x > 255) return null; i++; }
        a[piece] = a[piece] * 256 + x;
        seen++;
        if (seen === 2 || seen === 4) piece++;
      }
      if (seen !== 4) return null;
      break;
    }
    if (s[i] === ':') { i++; if (i >= s.length) return null; } else if (i < s.length) return null;
    a[piece++] = v;
  }
  if (gap >= 0) { let n = piece - gap; piece = 7; while (piece !== 0 && n > 0) { const t = a[gap + n - 1]; a[gap + n - 1] = a[piece]; a[piece] = t; piece--; n--; } } else if (piece !== 8) return null;
  let best = -1, len = 1;
  for (let j = 0; j < 8;) { let k = j; while (k < 8 && a[k] === 0) k++; if (k - j > len) { best = j; len = k - j; } j = k + 1; }
  let out = '';
  for (let j = 0; j < 8; j++) {
    if (best >= 0 && j === best) { out += j === 0 ? '::' : ':'; j += len - 1; continue; }
    out += a[j].toString(16);
    if (j < 7) out += ':';
  }
  return out;
};
const BADHOST = /[\0\t\n\r #\/:<>?@[\\\]^|]/, BADDOMAIN = /[\0-\x20"#%\/:<>?@[\\\]^`{|}\x7f]/;
const parseHost = (s, opaque) => {
  if (s[0] === '[') { if (s[s.length - 1] !== ']') return null; const v = parseV6(s.slice(1, -1)); return v === null ? null : `[${v}]`; }
  if (opaque) return BADHOST.test(s) ? null : pct(s, C0SET);
  const domain = unutf8(unpct(s)), a = toASCII(domain);
  if (a === null || a === '' || /[\0-\x20#%\/:<>?@[\\\]^|\x7f]/.test(a)) return null;
  return endsInNumber(a) ? parseV4(a) : a;
};
const driveLetter = s => /^[a-z][:|]$/i.test(s);
const startsWithDrive = (s, i) => /^[a-z][:|]$/i.test(s.slice(i, i + 2)) && (i + 2 >= s.length || /[\/\\?#]/.test(s[i + 2]));
const single = s => s === '.' || /^%2e$/i.test(s), double = s => /^(\.|%2e){2}$/i.test(s);
const shorten = u => { if (u.scheme === 'file' && u.path.length === 1 && /^[a-z]:$/i.test(u.path[0])) return; u.path.pop(); };
// The URL parser. With `state`, sets one part of `url` and returns false when
// the value does not fit it.
const parseURL = (input, base = null, encoding = 'UTF-8', url = null, state = null) => {
  const only = state;
  let u = url;
  if (!u) {
    u = { scheme: '', username: '', password: '', host: null, port: null, path: [], query: null, fragment: null };
    input = input.replace(/^[\0-\x20]+|[\0-\x20]+$/g, '');
  }
  input = input.replace(/[\t\n\r]+/g, '');
  state = state || 'scheme start';
  let i = 0, buf = '', at = false, inside = false, pwSeen = false;
  for (;; i++) {
    const c = i < input.length ? input[i] : '';
    switch (state) {
      case 'scheme start':
        if (/^[a-z]$/i.test(c)) { buf += c.toLowerCase(); state = 'scheme'; }
        else if (!only) { state = 'no scheme'; i--; }
        else return false;
        break;
      case 'scheme':
        if (/^[a-z\d+.-]$/i.test(c)) buf += c.toLowerCase();
        else if (c === ':') {
          if (only) {
            if (special(u) !== Object.hasOwn(SPECIAL, buf)) return false;
            if ((u.username || u.password || u.port !== null) && buf === 'file') return false;
            if (u.scheme === 'file' && (u.host === '' || u.host === null)) return false;
          }
          u.scheme = buf;
          if (only) { if (u.port === SPECIAL[u.scheme]) u.port = null; return true; }
          buf = '';
          if (u.scheme === 'file') state = 'file';
          else if (special(u) && base && base.scheme === u.scheme) state = 'special relative or authority';
          else if (special(u)) state = 'special authority slashes';
          else if (input[i + 1] === '/') { state = 'path or authority'; i++; }
          else { u.path = ''; state = 'opaque path'; }
        } else if (!only) { buf = ''; state = 'no scheme'; i = -1; }
        else return false;
        break;
      case 'no scheme':
        if (!base || (typeof base.path === 'string' && c !== '#')) return null;
        if (typeof base.path === 'string') { u.scheme = base.scheme; u.path = base.path; u.query = base.query; u.fragment = ''; state = 'fragment'; }
        else { state = base.scheme === 'file' ? 'file' : 'relative'; i--; }
        break;
      case 'special relative or authority':
        if (c === '/' && input[i + 1] === '/') { state = 'special authority ignore slashes'; i++; } else { state = 'relative'; i--; }
        break;
      case 'path or authority':
        if (c === '/') state = 'authority'; else { state = 'path'; i--; }
        break;
      case 'relative':
        u.scheme = base.scheme;
        if (c === '/' || (special(u) && c === '\\')) state = 'relative slash';
        else {
          u.username = base.username; u.password = base.password; u.host = base.host; u.port = base.port; u.path = base.path.slice(); u.query = base.query;
          if (c === '?') { u.query = ''; state = 'query'; }
          else if (c === '#') { u.fragment = ''; state = 'fragment'; }
          else if (c !== '') { u.query = null; shorten(u); state = 'path'; i--; }
        }
        break;
      case 'relative slash':
        if (special(u) && (c === '/' || c === '\\')) state = 'special authority ignore slashes';
        else if (c === '/') state = 'authority';
        else { u.username = base.username; u.password = base.password; u.host = base.host; u.port = base.port; state = 'path'; i--; }
        break;
      case 'special authority slashes':
        if (c === '/' && input[i + 1] === '/') { state = 'special authority ignore slashes'; i++; } else { state = 'special authority ignore slashes'; i--; }
        break;
      case 'special authority ignore slashes':
        if (c !== '/' && c !== '\\') { state = 'authority'; i--; }
        break;
      case 'authority':
        if (c === '@') {
          if (at) buf = '%40' + buf;
          at = true;
          const colon = pwSeen ? -1 : buf.indexOf(':');
          if (pwSeen) u.password += pct(buf, USERSET);
          else if (colon < 0) u.username += pct(buf, USERSET);
          else { pwSeen = true; u.username += pct(buf.slice(0, colon), USERSET); u.password += pct(buf.slice(colon + 1), USERSET); }
          buf = '';
        } else if (c === '' || c === '/' || c === '?' || c === '#' || (special(u) && c === '\\')) {
          if (at && buf === '') return null;
          i -= buf.length + 1;
          buf = '';
          state = 'host';
        } else buf += c;
        break;
      case 'host':
      case 'hostname':
        if (only && u.scheme === 'file') { i--; state = 'file host'; }
        else if (c === ':' && !inside) {
          if (buf === '') return only ? false : null;
          if (only === 'hostname') return false;
          const h = parseHost(buf, !special(u));
          if (h === null) return only ? false : null;
          u.host = h; buf = ''; state = 'port';
        } else if (c === '' || c === '/' || c === '?' || c === '#' || (special(u) && c === '\\')) {
          i--;
          if (special(u) && buf === '') return only ? false : null;
          if (only && buf === '' && (u.username || u.password || u.port !== null)) return false;
          const h = parseHost(buf, !special(u));
          if (h === null) return only ? false : null;
          u.host = h; buf = ''; state = 'path start';
          if (only) return true;
        } else { if (c === '[') inside = true; if (c === ']') inside = false; buf += c; }
        break;
      case 'port':
        if (/^\d$/.test(c)) buf += c;
        else if (c === '' || c === '/' || c === '?' || c === '#' || (special(u) && c === '\\') || only) {
          if (buf !== '') {
            const p = parseInt(buf, 10);
            if (p > 65535) return only ? false : null;
            u.port = p === SPECIAL[u.scheme] ? null : p;
            buf = '';
            if (only) return true;
          }
          if (only) return false;
          state = 'path start';
          i--;
        } else return null;
        break;
      case 'file':
        u.scheme = 'file';
        u.host = '';
        if (c === '/' || c === '\\') state = 'file slash';
        else if (base && base.scheme === 'file') {
          u.host = base.host; u.path = base.path.slice(); u.query = base.query;
          if (c === '?') { u.query = ''; state = 'query'; }
          else if (c === '#') { u.fragment = ''; state = 'fragment'; }
          else if (c !== '') { u.query = null; if (!startsWithDrive(input, i)) shorten(u); else u.path = []; state = 'path'; i--; }
        } else { state = 'path'; i--; }
        break;
      case 'file slash':
        if (c === '/' || c === '\\') state = 'file host';
        else {
          if (base && base.scheme === 'file') { u.host = base.host; if (!startsWithDrive(input, i) && base.path.length && /^[a-z]:$/i.test(base.path[0])) u.path.push(base.path[0]); }
          state = 'path';
          i--;
        }
        break;
      case 'file host':
        if (c === '' || c === '/' || c === '\\' || c === '?' || c === '#') {
          i--;
          if (!only && driveLetter(buf)) state = 'path';
          else if (buf === '') { u.host = ''; if (only) return true; state = 'path start'; }
          else {
            let h = parseHost(buf, !special(u));
            if (h === null) return only ? false : null;
            if (h === 'localhost') h = '';
            u.host = h;
            if (only) return true;
            buf = '';
            state = 'path start';
          }
        } else buf += c;
        break;
      case 'path start':
        if (special(u)) { state = 'path'; if (c !== '/' && c !== '\\') i--; }
        else if (!only && c === '?') { u.query = ''; state = 'query'; }
        else if (!only && c === '#') { u.fragment = ''; state = 'fragment'; }
        else if (c !== '') { state = 'path'; if (c !== '/') i--; }
        else if (only && u.host === null) u.path.push('');
        break;
      case 'path':
        if (c === '' || c === '/' || (special(u) && c === '\\') || (!only && (c === '?' || c === '#'))) {
          const slash = c === '/' || (special(u) && c === '\\');
          buf = pct(buf, PATHSET);
          if (double(buf)) { shorten(u); if (!slash) u.path.push(''); }
          else if (single(buf)) { if (!slash) u.path.push(''); }
          else { if (u.scheme === 'file' && u.path.length === 0 && driveLetter(buf)) buf = buf[0] + ':'; u.path.push(buf); }
          buf = '';
          if (c === '?') { u.query = ''; state = 'query'; }
          if (c === '#') { u.fragment = ''; state = 'fragment'; }
        } else buf += c;
        break;
      case 'opaque path': {
        const query = input.indexOf('?', i), hash = input.indexOf('#', i);
        const j = Math.min(query < 0 ? input.length : query, hash < 0 ? input.length : hash);
        let t = input.slice(i, j);
        if (j < input.length && t.endsWith(' ')) t = t.slice(0, -1) + '%20';
        u.path += pct(t, C0SET);
        i = j;
        if (input[j] === '?') { u.query = ''; state = 'query'; } else if (input[j] === '#') { u.fragment = ''; state = 'fragment'; }
        break;
      }
      case 'query': {
        let j = only ? input.length : input.indexOf('#', i);
        if (j < 0) j = input.length;
        u.query += pctQuery(input.slice(i, j), u, encoding);
        i = j;
        if (j < input.length) { u.fragment = ''; state = 'fragment'; }
        break;
      }
      case 'fragment':
        u.fragment += pct(input.slice(i), FRAGSET);
        i = input.length;
        break;
    }
    if (i >= input.length) break;
  }
  return only ? true : u;
};
const pathOf = u => (typeof u.path === 'string' ? u.path : u.path.map(p => '/' + p).join(''));
const hrefOf = (u, bare) => {
  let o = u.scheme + ':';
  if (u.host !== null) { o += '//'; if (u.username || u.password) o += u.username + (u.password ? ':' + u.password : '') + '@'; o += u.host; if (u.port !== null) o += ':' + u.port; }
  else if (typeof u.path !== 'string' && u.path.length > 1 && u.path[0] === '') o += '/.';
  return o + pathOf(u) + (u.query !== null ? '?' + u.query : '') + (!bare && u.fragment !== null ? '#' + u.fragment : '');
};
const originOf = u => {
  if (u.scheme === 'blob') { const p = parseURL(pathOf(u)); return p && (p.scheme === 'http' || p.scheme === 'https') ? originOf(p) : 'null'; }
  return special(u) && u.scheme !== 'file' ? `${u.scheme}://${u.host}${u.port !== null ? ':' + u.port : ''}` : 'null';
};
// The part setters, shared by URL, links and location.
const urlParts = {
  protocol: [u => u.scheme + ':', (u, v) => { parseURL(v + ':', null, 'UTF-8', u, 'scheme start'); }],
  username: [u => u.username, (u, v) => { if (u.host === null || u.host === '' || u.scheme === 'file') return; u.username = pct(v, USERSET); }],
  password: [u => u.password, (u, v) => { if (u.host === null || u.host === '' || u.scheme === 'file') return; u.password = pct(v, USERSET); }],
  host: [u => (u.host === null ? '' : u.host + (u.port !== null ? ':' + u.port : '')), (u, v) => { if (typeof u.path !== 'string') parseURL(v, null, 'UTF-8', u, 'host'); }],
  hostname: [u => u.host || '', (u, v) => { if (typeof u.path !== 'string') parseURL(v, null, 'UTF-8', u, 'hostname'); }],
  port: [u => (u.port === null ? '' : String(u.port)), (u, v) => { if (u.host === null || u.host === '' || u.scheme === 'file') return; if (v === '') u.port = null; else parseURL(v, null, 'UTF-8', u, 'port'); }],
  pathname: [pathOf, (u, v) => { if (typeof u.path === 'string') return; u.path = []; parseURL(v, null, 'UTF-8', u, 'path start'); }],
  search: [u => (u.query ? '?' + u.query : ''), (u, v, encoding) => { if (v === '') { u.query = null; return; } u.query = ''; parseURL(v[0] === '?' ? v.slice(1) : v, null, encoding, u, 'query'); }],
  hash: [u => (u.fragment ? '#' + u.fragment : ''), (u, v) => { if (v === '') { u.fragment = null; return; } u.fragment = ''; parseURL(v[0] === '#' ? v.slice(1) : v, null, 'UTF-8', u, 'fragment'); }],
};
const UD = $.symbol('url');
const urlState = self => {
  if (!self || !Object.hasOwn(self, UD)) throw new TypeError('Illegal invocation');
  return self[UD];
};
const usv = v => str(v).toWellFormed();
const blobId = () => 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => ((c === 'y' ? 8 : 0) | (Math.random() * (c === 'y' ? 4 : 16))).toString(16));
const parseAbsoluteURL = $.parseAbsoluteURL ?? parseURL;
class URL {
  constructor(url, base = undefined) {
    need(1, arguments, "'URL'");
    url = usv(url);
    let b = null;
    if (base !== undefined) { b = parseAbsoluteURL(usv(base)); if (!b) throw new TypeError("Failed to construct 'URL': Invalid base URL"); }
    const r = b ? parseURL(url, b) : parseAbsoluteURL(url);
    if (!r) throw new TypeError("Failed to construct 'URL': Invalid URL");
    hide(this, UD, r);
  }
  static canParse(url, base = undefined) {
    need(1, arguments, "'canParse' on 'URL'");
    return URL.parse(url, base) !== null;
  }
  static parse(url, base = undefined) {
    need(1, arguments, "'parse' on 'URL'");
    let b = null;
    url = usv(url);
    if (base !== undefined) { b = parseAbsoluteURL(usv(base)); if (!b) return null; }
    const r = b ? parseURL(url, b) : parseAbsoluteURL(url);
    if (!r) return null;
    const u = Object.create(URL.prototype);
    hide(u, UD, r);
    return u;
  }
  static createObjectURL(b) {
    need(1, arguments, "'createObjectURL' on 'URL'");
    if (!(isWebBlob(b))) throw new TypeError("Failed to execute 'createObjectURL' on 'URL': Overload resolution failed.");
    const url = `blob:${G.origin}/${blobId()}`;
    blobs.set(url,b);
    if (embedder) (ownedURLs ??= new Set()).add(url);
    $.post('blobURL',JSON.stringify({url}));
    return url;
  }
  static revokeObjectURL(id) {
    need(1, arguments, "'revokeObjectURL' on 'URL'");
    const url = str(id);
    blobs.delete(url);
    ownedURLs?.delete(url);
    if (url.startsWith('blob:')) $.post('blobURL',JSON.stringify({url,revoke:true}));
  }
  get href() { return hrefOf(urlState(this)); }
  set href(v) { urlState(this); const r = parseURL(usv(v)); if (!r) throw new TypeError("Failed to set the 'href' property on 'URL': Invalid URL"); this[UD] = r; if (this._sp) this._sp._l = parseQS(r.query || ''); }
  get origin() { return originOf(urlState(this)); }
  get searchParams() { urlState(this); if (!this._sp) { hide(this, '_sp', new URLSearchParams()); this._sp._l = parseQS(this[UD].query || ''); hide(this._sp, '_u', this); } return this._sp; }
  toString() { return hrefOf(urlState(this)); }
  toJSON() { return hrefOf(urlState(this)); }
}
for (const k of Object.keys(urlParts)) {
  const [get, set] = urlParts[k];
  Object.defineProperty(URL.prototype, k, { get() { return get(urlState(this)); }, set(v) { set(urlState(this), usv(v), 'UTF-8'); if (k === 'search' && this._sp) this._sp._l = parseQS(this[UD].query || ''); }, configurable: true, enumerable: true });
}
for (const k of ['canParse', 'parse', 'createObjectURL', 'revokeObjectURL']) Object.defineProperty(URL, k, { enumerable: true });
tag(URL, 'URL');
// The parts of the URL an element or location has.
const partsOn = (proto, read, write, names = Object.keys(urlParts)) => { for (const k of names) Object.defineProperty(proto, k, { get() { const u = read(this); return u ? urlParts[k][0](u) : k === 'protocol' ? ':' : ''; }, set(v) { const u = read(this); if (!u) return; urlParts[k][1](u, usv(v), 'UTF-8'); write(this, hrefOf(u)); }, configurable: true, enumerable: true }); };
let ownedURLs;
const blobs = K.blobs = embedder ? embedder.blobs : new Map();

const decodeForm = s => unutf8(unpct(s.replace(/\+/g, ' ')));
const decodeFormBytes = s => unutf8(s.replace(/\+/g, ' ').replace(/%[\da-f]{2}/gi, h => String.fromCharCode(parseInt(h.slice(1), 16))));
const encodeForm = s => pct(s, /[^*\-.0-9A-Z_a-z]/gu).replace(/%20/g, '+');
const parseQS = s => s.split('&').filter(Boolean).map(p => { const i = p.indexOf('='); return i < 0 ? [decodeForm(p), ''] : [decodeForm(p.slice(0, i)), decodeForm(p.slice(i + 1))]; });
const parseQSBytes = s => s.split('&').filter(Boolean).map(p => { const i = p.indexOf('='); return i < 0 ? [decodeFormBytes(p), ''] : [decodeFormBytes(p.slice(0, i)), decodeFormBytes(p.slice(i + 1))]; });
// An iterator over a list that may change while it runs.
const listIterator = (name, list) => {
  const proto = Object.create(Object.getPrototypeOf(Object.getPrototypeOf([][Symbol.iterator]())), {
    next: { value: function next() { const s = this && this[LISTED]; if (!s) throw new TypeError('Illegal invocation'); const l = list(s.of); if (s.at >= l.length) return { value: undefined, done: true }; const e = l[s.at++]; return { value: s.kind === 0 ? e[0] : s.kind === 1 ? e[1] : [e[0], e[1]], done: false }; }, writable: true, enumerable: true, configurable: true },
    [Symbol.toStringTag]: { value: name + ' Iterator', configurable: true },
  });
  return (of, kind) => { const it = Object.create(proto); hide(it, LISTED, { of, kind, at: 0 }); return it; };
};
const LISTED = $.symbol('listed');
// keys, values, entries and forEach for an interface.
const iterable = (cls, name, list) => {
  const make = listIterator(name, list);
  const methods = { entries() { return make(this, 2); }, keys() { return make(this, 0); }, values() { return make(this, 1); }, forEach(callback, thisArg = undefined) { need(1, arguments, `'forEach' on '${name}'`); if (typeof callback !== 'function') throw new TypeError(`Failed to execute 'forEach' on '${name}': parameter 1 is not of type 'Function'.`); for (let i = 0; i < list(this).length; i++) { const e = list(this)[i]; callback.call(thisArg, e[1], e[0], this); } } };
  for (const k of Object.keys(methods)) Object.defineProperty(cls.prototype, k, { value: methods[k], writable: true, configurable: true, enumerable: true });
  Object.defineProperty(methods.forEach, 'length', { value: 1, configurable: true });
  Object.defineProperty(cls.prototype, Symbol.iterator, { value: methods.entries, writable: true, configurable: true, enumerable: false });
};
// The pairs of an init value: a sequence of pairs or a record.
const pairsOf = (v, what, conv) => {
  const it = v[Symbol.iterator];
  if (it !== undefined && it !== null) {
    if (typeof it !== 'function') throw new TypeError(`${what}: The provided value cannot be converted to a sequence.`);
    return [...{ [Symbol.iterator]: () => it.call(v) }].map(p => {
      if (p === null || typeof p !== 'object' || typeof p[Symbol.iterator] !== 'function') throw new TypeError(`${what}: The provided value cannot be converted to a sequence.`);
      const a = [...p];
      if (a.length !== 2) throw new TypeError(`${what}: Sequence initializer must only contain pair elements`);
      return [conv(a[0]), conv(a[1])];
    });
  }
  const out = new Map();
  for (const k of Reflect.ownKeys(v)) { const d = Reflect.getOwnPropertyDescriptor(v, k); if (d && d.enumerable) { const key = conv(k); out.set(key, conv(v[k])); } }
  return [...out];
};
const usvStrict = v => { if (typeof v === 'symbol') throw new TypeError('Cannot convert a Symbol value to a string'); return String(v).toWellFormed(); };
class URLSearchParams {
  constructor(init = '') {
    let l;
    if (init !== null && (typeof init === 'object' || typeof init === 'function')) l = pairsOf(init, "Failed to construct 'URLSearchParams'", usvStrict);
    else l = parseQS(usvStrict(init).replace(/^\?/, ''));
    hide(this, '_l', l);
    hide(this, '_u', null);
  }
  _ch() { if (this._u) { const s = this.toString(); this._u[UD].query = s === '' ? null : s; } }
  get size() { return this._l.length; }
  append(name, value) { need(2, arguments, "'append' on 'URLSearchParams'"); this._l.push([usvStrict(name), usvStrict(value)]); this._ch(); }
  delete(name, value = undefined) { need(1, arguments, "'delete' on 'URLSearchParams'"); name = usvStrict(name); if (value !== undefined) value = usvStrict(value); this._l = this._l.filter(e => e[0] !== name || (value !== undefined && e[1] !== value)); this._ch(); }
  get(name) { need(1, arguments, "'get' on 'URLSearchParams'"); name = usvStrict(name); const e = this._l.find(x => x[0] === name); return e ? e[1] : null; }
  getAll(name) { need(1, arguments, "'getAll' on 'URLSearchParams'"); name = usvStrict(name); return this._l.filter(x => x[0] === name).map(x => x[1]); }
  has(name, value = undefined) { need(1, arguments, "'has' on 'URLSearchParams'"); name = usvStrict(name); if (value !== undefined) value = usvStrict(value); return this._l.some(x => x[0] === name && (value === undefined || x[1] === value)); }
  set(name, value) { need(2, arguments, "'set' on 'URLSearchParams'"); name = usvStrict(name); value = usvStrict(value); const i = this._l.findIndex(x => x[0] === name); if (i < 0) this._l.push([name, value]); else { this._l[i] = [name, value]; this._l = this._l.filter((x, j) => j <= i || x[0] !== name); } this._ch(); }
  sort() { this._l.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)); this._ch(); }
  toString() { return this._l.map(([k, v]) => encodeForm(k) + '=' + encodeForm(v)).join('&'); }
}
iterable(URLSearchParams, 'URLSearchParams', o => o._l);
tag(URLSearchParams, 'URLSearchParams');

// A URL as the document reads it: its record, or null; and as text.
let baseText = null, baseRecord = null;
const resolveURL = (s, n) => { const b = K.baseURL(); if (b !== baseText) { baseText = b; baseRecord = parseURL(b); } return parseURL(usv(s), baseRecord, n && n.ownerDocument !== document ? 'UTF-8' : outEncoding()); };
const resolved = (s, n) => { const u = resolveURL(s, n); return u ? hrefOf(u) : null; };
for (const C of [G.HTMLAnchorElement, G.HTMLAreaElement]) {
  const own = n => { const v = $.attr(n, 'href'); return v === null ? null : resolveURL(v, n); };
  partsOn(C.prototype, own, (n, v) => n.setAttribute('href', v));
  Object.defineProperty(C.prototype, 'origin', { get() { const u = own(this); return u ? originOf(u) : ''; }, configurable: true, enumerable: true });
}
