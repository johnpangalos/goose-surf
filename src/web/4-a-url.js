// ----------------------------------------------------------------- URL
const SPECIAL = { ftp: 21, file: null, http: 80, https: 443, ws: 80, wss: 443 };
const special = u => Object.hasOwn(SPECIAL, u.scheme);
// Bytes are kept as strings with one unit per byte.
const utf8 = s => $.utf8(s);
const unutf8 = b => $.unutf8(b);
const HEX_BYTES = [];
for (let _hc = 0; _hc < 256; _hc++) HEX_BYTES.push((_hc < 16 ? '%0' : '%') + _hc.toString(16).toUpperCase());
const hexByte = c => HEX_BYTES[c];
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
const shorten = u => { if (u.scheme === 'file' && u.path.length === 1 && /^[a-z]:$/i.test(u.path[0])) return; u.path.pop(); u._p = undefined; };
const URL_CHAR_MASK = [];
for (let _uc = 0; _uc < 128; _uc++) URL_CHAR_MASK.push(0);
// bit 1: host label [a-z0-9-]
for (let _uc = 48; _uc <= 57; _uc++) URL_CHAR_MASK[_uc] |= 1;
for (let _uc = 97; _uc <= 122; _uc++) URL_CHAR_MASK[_uc] |= 1;
URL_CHAR_MASK[45] |= 1;
// bit 2: path [!$&'()*+,\-./0-9:;=@A-Z\[\]_a-z|~]
for (let _uc = 33; _uc <= 126; _uc++) {
  if (_uc !== 34 && _uc !== 35 && _uc !== 37 && _uc !== 60 && _uc !== 62 && _uc !== 63 && _uc !== 92 && _uc !== 94 && _uc !== 96 && _uc !== 123 && _uc !== 125) URL_CHAR_MASK[_uc] |= 2;
}
// bit 4: special query [!$-&(-;=?-~]
for (let _uc = 33; _uc <= 126; _uc++) {
  if (_uc !== 34 && _uc !== 35 && _uc !== 39 && _uc !== 60 && _uc !== 62) URL_CHAR_MASK[_uc] |= 4;
}
// bit 8: fragment [!#-;=?-_a-~]
for (let _uc = 33; _uc <= 126; _uc++) {
  if (_uc !== 34 && _uc !== 60 && _uc !== 62 && _uc !== 96) URL_CHAR_MASK[_uc] |= 8;
}
// bit 16: form-safe [*-.0-9A-Z_a-z]
URL_CHAR_MASK[42] |= 16; URL_CHAR_MASK[45] |= 16; URL_CHAR_MASK[46] |= 16; URL_CHAR_MASK[95] |= 16;
for (let _uc = 48; _uc <= 57; _uc++) URL_CHAR_MASK[_uc] |= 16;
for (let _uc = 65; _uc <= 90; _uc++) URL_CHAR_MASK[_uc] |= 16;
for (let _uc = 97; _uc <= 122; _uc++) URL_CHAR_MASK[_uc] |= 16;
const FAST_DOT_PATH = /^\.\/([!$&'()*+,\-./0-9:;=@A-Z\[\]_a-z|~]*)(?:\?([!$-&(-;=?-~]*))?(?:#([!#-;=?-_a-~]*))?$/;
const FAST_FRAG = /^#([!#-;=?-_a-~]*)$/;
const FAST_IPV4 = /^(?:0|[1-9]\d{0,2})\.(?:0|[1-9]\d{0,2})\.(?:0|[1-9]\d{0,2})\.(?:0|[1-9]\d{0,2})$/;
const fastHostOk = host => {
  const c = host.charCodeAt(host.lastIndexOf('.') + 1);
  if (c < 48 || c > 57) return true;
  if (host === '127.0.0.1') return true;
  if (!FAST_IPV4.test(host)) return false;
  const p = host.split('.');
  return +p[0] <= 255 && +p[1] <= 255 && +p[2] <= 255 && +p[3] <= 255;
};
// The URL parser. With `state`, sets one part of `url` and returns false when
// the value does not fit it.
const pathArr = u => (u.path !== null ? u.path : u._p.slice(1).split('/'));
const parseURL = (input, base = null, encoding = 'UTF-8', url = null, state = null) => {
  if (!state && !url && (encoding === 'UTF-8' || encoding === undefined)) {
    if ($.parseFastHTTP) {
      const fast = $.parseFastHTTP(input, base);
      if (fast !== undefined) return fast === false ? null : fast;
    }
    const len = input.length;
    const c0 = len > 0 ? input.charCodeAt(0) : -1;
    if (c0 === 104 && len >= 8) {
      let i = -1, scheme = '';
      if (input.startsWith('http://')) { i = 7; scheme = 'http'; }
      else if (input.startsWith('https://')) { i = 8; scheme = 'https'; }
      if (i > 0) {
        const hStart = i;
        let lbl = 0, hostOk = true;
        while (i < len) {
          const ch = input.charCodeAt(i);
          if (ch < 128 && (URL_CHAR_MASK[ch] & 1)) { lbl++; i++; }
          else if (ch === 46) { if (lbl === 0) { hostOk = false; break; } lbl = 0; i++; }
          else break;
        }
        if (hostOk && lbl > 0) {
          const hEnd = i;
          let port = null, pStart = -1, pEnd = -1, portOk = true;
          if (i < len && input.charCodeAt(i) === 58) {
            pStart = ++i;
            let pv = 0;
            while (i < len) {
              const ch = input.charCodeAt(i);
              if (ch >= 48 && ch <= 57) { pv = pv * 10 + (ch - 48); i++; }
              else break;
            }
            pEnd = i;
            const pd = pEnd - pStart;
            if (pd < 1 || pd > 5) portOk = false;
            else if (pv > 65535) return null;
            else port = pv === (scheme === 'http' ? 80 : 443) ? null : pv;
          }
          if (portOk) {
            let pathStart = -1, pathEnd = -1, dotSeg = false;
            if (i < len && input.charCodeAt(i) === 47) {
              pathStart = i;
              let prev = 47;
              i++;
              while (i < len) {
                const ch = input.charCodeAt(i);
                if (ch < 128 && (URL_CHAR_MASK[ch] & 2)) {
                  if (ch === 46 && prev === 47) { dotSeg = true; break; }
                  prev = ch; i++;
                } else break;
              }
              pathEnd = i;
            }
            if (!dotSeg) {
              let qStart = -1, qEnd = -1, fStart = -1, fEnd = -1;
              if (i < len && input.charCodeAt(i) === 63) {
                qStart = ++i;
                while (i < len) {
                  const ch = input.charCodeAt(i);
                  if (ch < 128 && (URL_CHAR_MASK[ch] & 4)) i++;
                  else break;
                }
                qEnd = i;
              }
              if (i < len && input.charCodeAt(i) === 35) {
                fStart = ++i;
                while (i < len) {
                  const ch = input.charCodeAt(i);
                  if (ch < 128 && (URL_CHAR_MASK[ch] & 8)) i++;
                  else break;
                }
                fEnd = i;
              }
              if (i === len) {
                const host = input.slice(hStart, hEnd);
                if (fastHostOk(host)) {
                  const rawPath = pathStart >= 0 ? input.slice(pathStart, pathEnd) : '';
                  const orig = port !== null ? scheme + '://' + host + ':' + port : scheme + '://' + host;
                  const href = rawPath && (pStart < 0 || (port !== null && input.charCodeAt(pStart) !== 48)) ? input : undefined;
                  return {
                    scheme, username: '', password: '', host, port,
                    path: null,
                    _p: rawPath || '/',
                    query: qStart >= 0 ? input.slice(qStart, qEnd) : null,
                    fragment: fStart >= 0 ? input.slice(fStart, fEnd) : null,
                    _orig: orig,
                    _href: href,
                    _ro: false,
                  };
                }
              }
            }
          }
        }
      }
    } else if (base && (base.scheme === 'http' || base.scheme === 'https')) {
      if (c0 === 47 && (len === 1 || (input.charCodeAt(1) !== 47 && input.charCodeAt(1) !== 92))) {
        let i = 1, prev = 47, dotSeg = false;
        while (i < len) {
          const ch = input.charCodeAt(i);
          if (ch < 128 && (URL_CHAR_MASK[ch] & 2)) {
            if (ch === 46 && prev === 47) { dotSeg = true; break; }
            prev = ch; i++;
          } else break;
        }
        if (!dotSeg) {
          const pathEnd = i;
          let qStart = -1, qEnd = -1, fStart = -1, fEnd = -1;
          if (i < len && input.charCodeAt(i) === 63) {
            qStart = ++i;
            while (i < len) {
              const ch = input.charCodeAt(i);
              if (ch < 128 && (URL_CHAR_MASK[ch] & 4)) i++;
              else break;
            }
            qEnd = i;
          }
          if (i < len && input.charCodeAt(i) === 35) {
            fStart = ++i;
            while (i < len) {
              const ch = input.charCodeAt(i);
              if (ch < 128 && (URL_CHAR_MASK[ch] & 8)) i++;
              else break;
            }
            fEnd = i;
          }
          if (i === len) {
            const orig = base._orig !== undefined ? base._orig : originOf(base);
            return {
              scheme: base.scheme, username: base.username, password: base.password, host: base.host, port: base.port,
              path: null,
              _p: pathEnd === len ? input : input.slice(0, pathEnd),
              query: qStart >= 0 ? input.slice(qStart, qEnd) : null,
              fragment: fStart >= 0 ? input.slice(fStart, fEnd) : null,
              _orig: orig,
              _href: (!base.username && !base.password) ? orig + input : undefined,
              _ro: false,
            };
          }
        }
      } else if (c0 === 46 && len >= 2 && input.charCodeAt(1) === 47) {
        let i = 2, prev = 47, dotSeg = false;
        while (i < len) {
          const ch = input.charCodeAt(i);
          if (ch < 128 && (URL_CHAR_MASK[ch] & 2)) {
            if (ch === 46 && prev === 47) { dotSeg = true; break; }
            prev = ch; i++;
          } else break;
        }
        if (!dotSeg) {
          const pathEnd = i;
          let qStart = -1, qEnd = -1, fStart = -1, fEnd = -1;
          if (i < len && input.charCodeAt(i) === 63) {
            qStart = ++i;
            while (i < len) {
              const ch = input.charCodeAt(i);
              if (ch < 128 && (URL_CHAR_MASK[ch] & 4)) i++;
              else break;
            }
            qEnd = i;
          }
          if (i < len && input.charCodeAt(i) === 35) {
            fStart = ++i;
            while (i < len) {
              const ch = input.charCodeAt(i);
              if (ch < 128 && (URL_CHAR_MASK[ch] & 8)) i++;
              else break;
            }
            fEnd = i;
          }
          if (i === len) {
            const rawPath = input.slice(2, pathEnd);
            const bp = pathArr(base).slice();
            bp.pop();
            const segs = rawPath.split('/');
            for (let k = 0; k < segs.length; k++) bp.push(segs[k]);
            return {
              scheme: base.scheme, username: base.username, password: base.password, host: base.host, port: base.port,
              path: bp,
              _p: undefined,
              query: qStart >= 0 ? input.slice(qStart, qEnd) : null,
              fragment: fStart >= 0 ? input.slice(fStart, fEnd) : null,
              _orig: base._orig !== undefined ? base._orig : originOf(base),
              _href: undefined,
              _ro: false,
            };
          }
        }
      } else if (c0 === 35) {
        const m = FAST_FRAG.exec(input);
        if (m) {
          return {
            scheme: base.scheme, username: base.username, password: base.password, host: base.host, port: base.port,
            path: base.path === null ? null : base.path.slice(), _p: base._p, query: base.query, fragment: m[1],
            _orig: base._orig !== undefined ? base._orig : originOf(base),
            _href: undefined,
            _ro: false,
          };
        }
      } else if (len === 0) {
        return {
          scheme: base.scheme, username: base.username, password: base.password, host: base.host, port: base.port,
          path: base.path === null ? null : base.path.slice(), _p: base._p, query: base.query, fragment: null,
          _orig: base._orig !== undefined ? base._orig : originOf(base),
          _href: base.fragment === null ? base._href : undefined,
          _ro: false,
        };
      }
    }
  }
  const only = state;
  let u = url;
  if (u) { u._p = undefined; u._href = undefined; u._orig = undefined; }
  if (!u) {
    u = { scheme: '', username: '', password: '', host: null, port: null, path: [], _p: undefined, query: null, fragment: null, _orig: undefined, _href: undefined, _ro: false };
    let lo = 0, hi = input.length;
    while (lo < hi && input.charCodeAt(lo) <= 32) lo++;
    while (hi > lo && input.charCodeAt(hi - 1) <= 32) hi--;
    if (lo !== 0 || hi !== input.length) input = input.slice(lo, hi);
  }
  {
    let hasTab = false;
    for (let k = 0; k < input.length; k++) {
      const ch = input.charCodeAt(k);
      if (ch === 9 || ch === 10 || ch === 13) { hasTab = true; break; }
    }
    if (hasTab) {
      let clean = '', s0 = 0;
      for (let k = 0; k < input.length; k++) {
        const ch = input.charCodeAt(k);
        if (ch === 9 || ch === 10 || ch === 13) {
          if (k > s0) clean += input.slice(s0, k);
          s0 = k + 1;
        }
      }
      if (s0 < input.length) clean += input.slice(s0);
      input = clean;
    }
  }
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
          u.username = base.username; u.password = base.password; u.host = base.host; u.port = base.port; u.path = pathArr(base).slice(); u.query = base.query;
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
          u.host = base.host; u.path = pathArr(base).slice(); u.query = base.query;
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
const pathOf = u => {
  if (u._p !== undefined) return u._p;
  if (typeof u.path === 'string') return u.path;
  let s = '';
  const p = u.path;
  for (let i = 0; i < p.length; i++) s += '/' + p[i];
  u._p = s;
  return s;
};
const hrefOf = (u, bare) => {
  if (u._href !== undefined && (!bare || u.fragment === null)) return u._href;
  let o = u.scheme + ':';
  if (u.host !== null) { o += '//'; if (u.username || u.password) o += u.username + (u.password ? ':' + u.password : '') + '@'; o += u.host; if (u.port !== null) o += ':' + u.port; }
  else if (typeof u.path !== 'string' && u.path.length > 1 && u.path[0] === '') o += '/.';
  const res = o + pathOf(u) + (u.query !== null ? '?' + u.query : '') + (!bare && u.fragment !== null ? '#' + u.fragment : '');
  if (!bare && u._ro) u._href = res;
  return res;
};
const originOf = u => {
  if (u._orig !== undefined) return u._orig;
  let res;
  if (u.scheme === 'blob') { const p = parseURL(pathOf(u)); res = p && (p.scheme === 'http' || p.scheme === 'https') ? originOf(p) : 'null'; }
  else res = special(u) && u.scheme !== 'file' ? `${u.scheme}://${u.host}${u.port !== null ? ':' + u.port : ''}` : 'null';
  if (u._ro) u._orig = res;
  return res;
};
// The part setters, shared by URL, links and location.
const urlParts = {
  protocol: [u => u.scheme + ':', (u, v) => { parseURL(v + ':', null, 'UTF-8', u, 'scheme start'); }],
  username: [u => u.username, (u, v) => { if (u.host === null || u.host === '' || u.scheme === 'file') return; u.username = pct(v, USERSET); }],
  password: [u => u.password, (u, v) => { if (u.host === null || u.host === '' || u.scheme === 'file') return; u.password = pct(v, USERSET); }],
  host: [u => (u.host === null ? '' : u.host + (u.port !== null ? ':' + u.port : '')), (u, v) => { if (typeof u.path !== 'string') parseURL(v, null, 'UTF-8', u, 'host'); }],
  hostname: [u => u.host || '', (u, v) => { if (typeof u.path !== 'string') parseURL(v, null, 'UTF-8', u, 'hostname'); }],
  port: [u => (u.port === null ? '' : String(u.port)), (u, v) => { if (u.host === null || u.host === '' || u.scheme === 'file') return; if (v === '') u.port = null; else parseURL(v, null, 'UTF-8', u, 'port'); }],
  pathname: [pathOf, (u, v) => { if (typeof u.path === 'string') return; u.path = []; u._p = undefined; parseURL(v, null, 'UTF-8', u, 'path start'); }],
  search: [u => (u.query ? '?' + u.query : ''), (u, v, encoding) => { if (v === '') { u.query = null; return; } u.query = ''; parseURL(v[0] === '?' ? v.slice(1) : v, null, encoding, u, 'query'); }],
  hash: [u => (u.fragment ? '#' + u.fragment : ''), (u, v) => { if (v === '') { u.fragment = null; return; } u.fragment = ''; parseURL(v[0] === '#' ? v.slice(1) : v, null, 'UTF-8', u, 'fragment'); }],
};
const UD = $.symbol('url');
const urlState = self => {
  if (!self || !Object.hasOwn(self, UD)) throw new TypeError('Illegal invocation');
  return self[UD];
};
const usv = v => (typeof v === 'string' ? v.toWellFormed() : str(v).toWellFormed());
const blobId = () => 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => ((c === 'y' ? 8 : 0) | (Math.random() * (c === 'y' ? 4 : 16))).toString(16));
const parsedAbsURLs = new Map();
const parsedRelByBase = new Map();
let lastRelBase = null, lastRelBaseRec = null, lastRelMap = null;
const cloneURL = u => ({
  scheme: u.scheme, username: u.username, password: u.password, host: u.host, port: u.port,
  path: typeof u.path === 'string' ? u.path : pathArr(u).slice(),
  _p: u._p, query: u.query, fragment: u.fragment,
  _orig: undefined, _href: undefined, _ro: false,
});
const getCachedAbsURL = text => {
  if (text.length > 2048 || !(text.startsWith('http:') || text.startsWith('https:'))) return parseURL(text);
  let u = parsedAbsURLs.get(text);
  if (!u) {
    u = parseURL(text);
    if (!u || u.username || u.password) return u;
    u._ro = true;
    if (parsedAbsURLs.size >= ($.parseFastHTTP ? 4096 : 512)) parsedAbsURLs.clear();
    parsedAbsURLs.set(text, u);
  }
  return u;
};
const parseAbsoluteURL = $.parseAbsoluteURL ?? (text => getCachedAbsURL(text));
const parseAbsRaw = url => {
  if (typeof url === 'string') {
    const hit = parsedAbsURLs.get(url);
    if (hit !== undefined) return hit;
  }
  return parseAbsoluteURL(usv(url));
};
const parseWithBaseRaw = (url, base) => {
  if (typeof url === 'string' && typeof base === 'string') {
    if (base === lastRelBase) {
      const hit = lastRelMap.get(url);
      if (hit !== undefined) return hit;
    } else {
      const entry = parsedRelByBase.get(base);
      if (entry !== undefined) {
        lastRelBase = base;
        lastRelBaseRec = entry[0];
        lastRelMap = entry[1];
        const hit = lastRelMap.get(url);
        if (hit !== undefined) return hit;
      }
    }
  }
  const urlStr = usv(url);
  const baseStr = usv(base);
  if (baseStr === lastRelBase) {
    const hit = lastRelMap.get(urlStr);
    if (hit !== undefined) return hit;
    const r = parseURL(urlStr, lastRelBaseRec);
    if (!r) return null;
    if (!r.username && !r.password && urlStr.length <= 512) {
      r._ro = true;
      if (lastRelMap.size >= 512) lastRelMap.clear();
      lastRelMap.set(urlStr, r);
    }
    return r;
  }
  const b = getCachedAbsURL(baseStr);
  if (!b) return undefined;
  const r = parseURL(urlStr, b);
  if (!r) return null;
  if (!r.username && !r.password && urlStr.length <= 512 && baseStr.length <= 512) {
    r._ro = true;
    let entry = parsedRelByBase.get(baseStr);
    if (!entry) {
      if (parsedRelByBase.size >= 16) parsedRelByBase.clear();
      entry = [b, new Map()];
      parsedRelByBase.set(baseStr, entry);
    }
    const map = entry[1];
    if (map.size >= 512) map.clear();
    map.set(urlStr, r);
    lastRelBase = baseStr;
    lastRelBaseRec = b;
    lastRelMap = map;
  }
  return r;
};
class URL {
  constructor(url, base = undefined) {
    if (arguments.length < 1) needCount(1, 0, "'URL'");
    let r;
    if (base !== undefined) {
      r = parseWithBaseRaw(url, base);
      if (r === undefined) throw new TypeError("Failed to construct 'URL': Invalid base URL");
    } else {
      r = parseAbsRaw(url);
    }
    if (!r) throw new TypeError("Failed to construct 'URL': Invalid URL");
    hide(this, UD, r);
  }
  static canParse(url, base = undefined) {
    if (arguments.length < 1) needCount(1, 0, "'canParse' on 'URL'");
    return URL.parse(url, base) !== null;
  }
  static parse(url, base = undefined) {
    if (arguments.length < 1) needCount(1, 0, "'parse' on 'URL'");
    const r = base !== undefined ? parseWithBaseRaw(url, base) : parseAbsRaw(url);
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
  get href() { if (!this || !Object.hasOwn(this, UD)) throw new TypeError('Illegal invocation'); const u = this[UD]; return u._href !== undefined ? u._href : hrefOf(u); }
  set href(v) { urlState(this); const r = parseURL(usv(v)); if (!r) throw new TypeError("Failed to set the 'href' property on 'URL': Invalid URL"); this[UD] = r; if (this._sp) this._sp._l = parseQS(r.query || ''); }
  get origin() { if (!this || !Object.hasOwn(this, UD)) throw new TypeError('Illegal invocation'); const u = this[UD]; return u._orig !== undefined ? u._orig : originOf(u); }
  get searchParams() { urlState(this); if (!this._sp) { hide(this, '_sp', new URLSearchParams()); this._sp._l = parseQS(this[UD].query || ''); hide(this._sp, '_u', this); } return this._sp; }
  toString() { if (!this || !Object.hasOwn(this, UD)) throw new TypeError('Illegal invocation'); const u = this[UD]; return u._href !== undefined ? u._href : hrefOf(u); }
  toJSON() { if (!this || !Object.hasOwn(this, UD)) throw new TypeError('Illegal invocation'); const u = this[UD]; return u._href !== undefined ? u._href : hrefOf(u); }
}
{
  const defPart = (k, get) => {
    const set = urlParts[k][1];
    Object.defineProperty(URL.prototype, k, {
      get,
      set(v) {
        let u = urlState(this);
        if (u._ro) { u = cloneURL(u); this[UD] = u; }
        set(u, usv(v), 'UTF-8');
        u._href = undefined;
        u._orig = undefined;
        if (k === 'search' && this._sp) this._sp._l = parseQS(u.query || '');
      },
      configurable: true,
      enumerable: true,
    });
  };
  defPart('protocol', function () { if (!this || !Object.hasOwn(this, UD)) throw new TypeError('Illegal invocation'); return this[UD].scheme + ':'; });
  defPart('username', function () { if (!this || !Object.hasOwn(this, UD)) throw new TypeError('Illegal invocation'); return this[UD].username; });
  defPart('password', function () { if (!this || !Object.hasOwn(this, UD)) throw new TypeError('Illegal invocation'); return this[UD].password; });
  defPart('host', function () { if (!this || !Object.hasOwn(this, UD)) throw new TypeError('Illegal invocation'); const u = this[UD]; return u.host === null ? '' : u.host + (u.port !== null ? ':' + u.port : ''); });
  defPart('hostname', function () { if (!this || !Object.hasOwn(this, UD)) throw new TypeError('Illegal invocation'); return this[UD].host || ''; });
  defPart('port', function () { if (!this || !Object.hasOwn(this, UD)) throw new TypeError('Illegal invocation'); const p = this[UD].port; return p === null ? '' : String(p); });
  defPart('pathname', function () { if (!this || !Object.hasOwn(this, UD)) throw new TypeError('Illegal invocation'); const u = this[UD]; return u._p !== undefined ? u._p : pathOf(u); });
  defPart('search', function () { if (!this || !Object.hasOwn(this, UD)) throw new TypeError('Illegal invocation'); const q = this[UD].query; return q ? '?' + q : ''; });
  defPart('hash', function () { if (!this || !Object.hasOwn(this, UD)) throw new TypeError('Illegal invocation'); const f = this[UD].fragment; return f ? '#' + f : ''; });
}
for (const k of ['canParse', 'parse', 'createObjectURL', 'revokeObjectURL']) Object.defineProperty(URL, k, { enumerable: true });
tag(URL, 'URL');
// The parts of the URL an element or location has.
const partsOn = (proto, read, write, names = Object.keys(urlParts)) => { for (const k of names) Object.defineProperty(proto, k, { get() { const u = read(this); return u ? urlParts[k][0](u) : k === 'protocol' ? ':' : ''; }, set(v) { let u = read(this); if (!u) return; if (u._ro) u = cloneURL(u); urlParts[k][1](u, usv(v), 'UTF-8'); u._href = undefined; u._orig = undefined; write(this, hrefOf(u)); }, configurable: true, enumerable: true }); };
let ownedURLs;
const blobs = K.blobs = embedder ? embedder.blobs : new Map();

const decodeForm = s => unutf8(unpct(s.replace(/\+/g, ' ')));
const decodeFormBytes = s => unutf8(s.replace(/\+/g, ' ').replace(/%[\da-f]{2}/gi, h => String.fromCharCode(parseInt(h.slice(1), 16))));
const encodeForm = s => {
  const len = s.length;
  let out = '', start = 0;
  for (let i = 0; i < len; i++) {
    const c = s.charCodeAt(i);
    if (c < 128) {
      if (URL_CHAR_MASK[c] & 16) continue;
      if (i > start) out += s.slice(start, i);
      out += c === 32 ? '+' : HEX_BYTES[c];
      start = i + 1;
    } else {
      if (i > start) out += s.slice(start, i);
      let end = i + 1;
      if (c >= 0xD800 && c <= 0xDBFF && end < len) {
        const d = s.charCodeAt(end);
        if (d >= 0xDC00 && d <= 0xDFFF) end++;
      }
      out += pctBytes(utf8(s.slice(i, end)));
      i = end - 1;
      start = end;
    }
  }
  if (start === 0) return s;
  if (start < len) out += s.slice(start);
  return out;
};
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
  _ch() {
    if (this._u) {
      let u = this._u[UD];
      if (u._ro) { u = cloneURL(u); this._u[UD] = u; }
      const s = this.toString();
      u.query = s === '' ? null : s;
      u._href = undefined;
    }
  }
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
let baseText = null, baseRecord = null, resolvedCacheBase = null, resolvedCacheEnc = null;
const resolvedCache = new Map();
const resolveURL = (s, n) => {
  const enc = n && n.ownerDocument !== document ? 'UTF-8' : outEncoding();
  const b = K.baseURL();
  if (enc === 'UTF-8') {
    const r = parseWithBaseRaw(s, b);
    return r === undefined ? null : r;
  }
  if (b !== baseText) { baseText = b; baseRecord = parseURL(b); }
  return parseURL(usv(s), baseRecord, enc);
};
const resolved = (s, n) => {
  const b = K.baseURL();
  const enc = n && n.ownerDocument !== document ? 'UTF-8' : outEncoding();
  if (typeof s === 'string' && s.length <= 512 && b === resolvedCacheBase && enc === resolvedCacheEnc) {
    const hit = resolvedCache.get(s);
    if (hit !== undefined) return hit;
  }
  const raw = usv(s);
  if (raw.length <= 512) {
    if (b !== resolvedCacheBase || enc !== resolvedCacheEnc) {
      resolvedCacheBase = b;
      resolvedCacheEnc = enc;
      resolvedCache.clear();
    }
    const hit = resolvedCache.get(raw);
    if (hit !== undefined) return hit;
    const u = enc === 'UTF-8' ? parseWithBaseRaw(raw, b) : (() => { if (b !== baseText) { baseText = b; baseRecord = parseURL(b); } return parseURL(raw, baseRecord, enc); })();
    const out = u ? hrefOf(u) : null;
    if (resolvedCache.size >= 512) resolvedCache.clear();
    resolvedCache.set(raw, out);
    return out;
  }
  const u = resolveURL(raw, n);
  return u ? hrefOf(u) : null;
};
for (const C of [G.HTMLAnchorElement, G.HTMLAreaElement]) {
  const own = n => { const v = $.attr(n, 'href'); return v === null ? null : resolveURL(v, n); };
  partsOn(C.prototype, own, (n, v) => n.setAttribute('href', v));
  Object.defineProperty(C.prototype, 'origin', { get() { const u = own(this); return u ? originOf(u) : ''; }, configurable: true, enumerable: true });
}
if (K._prejit) {
  K._prejit.push(parseURL, parseAbsRaw, parseWithBaseRaw, getCachedAbsURL, fastHostOk, pathOf, hrefOf, originOf, pathArr, pctBytes, hexByte, encodeForm, special, single, double, shorten, parseV4, endsInNumber, parseV6);
  for (const k of ['href', 'origin', 'protocol', 'username', 'password', 'host', 'hostname', 'port', 'pathname', 'search', 'hash']) {
    const d = Object.getOwnPropertyDescriptor(URL.prototype, k);
    if (d && d.get) K._prejit.push(d.get);
  }
  for (const k of ['pathname', 'href', 'rel', 'search', 'hash']) {
    const d = Object.getOwnPropertyDescriptor(G.HTMLAnchorElement.prototype, k);
    if (d && d.get) K._prejit.push(d.get);
  }
  K._prejit.push(URL.prototype.toString, URL.prototype.toJSON);
}
