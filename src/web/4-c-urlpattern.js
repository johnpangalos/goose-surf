// URLPattern. https://urlpattern.spec.whatwg.org/
const UP_PARTS = ['protocol', 'username', 'password', 'hostname', 'port', 'pathname', 'search', 'hash'];
const UPAT = $.symbol('url pattern');
const upFail = why => { throw new TypeError(`Invalid URLPattern: ${why}`); };
const upIdStart = /^[$_\p{ID_Start}]$/u, upIdPart = /^[$‌‍\p{ID_Continue}]$/u;
const upName = (c, first) => c !== undefined && (first ? upIdStart : upIdPart).test(c);
const upFirst = s => { for (const c of s) return c; };
const upAscii = c => c !== undefined && c.length === 1 && c < '\x80';
const upToken = (input, lenient) => {
  const s = [...input], out = [];
  let i = 0;
  const add = (type, next, from, to = next) => { out.push({ type, at: i, value: s.slice(from, to).join('') }); i = next; };
  const bad = (next, from) => { if (!lenient) upFail('unexpected character'); add('invalid-char', next, from); };
  while (i < s.length) {
    const c = s[i];
    if (c === '*') add('asterisk', i + 1, i);
    else if (c === '+' || c === '?') add('other-modifier', i + 1, i);
    else if (c === '\\') { if (i === s.length - 1) bad(i + 1, i); else add('escaped-char', i + 2, i + 1); }
    else if (c === '{') add('open', i + 1, i);
    else if (c === '}') add('close', i + 1, i);
    else if (c === ':') {
      let n = i + 1;
      while (n < s.length && upName(s[n], n === i + 1)) n++;
      if (n === i + 1) bad(n, i); else add('name', n, i + 1);
    } else if (c === '(') {
      const from = i + 1;
      let n = from, depth = 1, wrong = false;
      while (n < s.length) {
        if (!upAscii(s[n]) || (n === from && s[n] === '?')) { wrong = true; break; }
        if (s[n] === '\\') { if (n === s.length - 1 || !upAscii(s[n + 1])) { wrong = true; break; } n += 2; continue; }
        if (s[n] === ')') { if (--depth === 0) { n++; break; } }
        else if (s[n] === '(') { depth++; if (n === s.length - 1 || s[n + 1] !== '?') { wrong = true; break; } }
        n++;
      }
      if (wrong || depth || n - from - 1 === 0) bad(from, i); else add('regexp', n, from, n - 1);
    } else add('char', i + 1, i);
  }
  add('end', i, i);
  return out;
};
const upEscapeRe = s => s.replace(/[.+*?^${}()[\]|/\\]/g, '\\$&');
const upEscape = s => s.replace(/[+*?:{}()\\]/g, '\\$&');
const upSegment = o => `[^${upEscapeRe(o.delimiter)}]+?`;
const UP_MODS = { '': '', '?': '?', '*': '*', '+': '+' };
const upParse = (input, o, encode) => {
  const tokens = upToken(input, false), parts = [], segment = upSegment(o);
  let i = 0, pending = '', numeric = 0;
  const take = type => (tokens[i].type === type ? tokens[i++] : null);
  const takeValue = name => take('regexp') || (name ? null : take('asterisk'));
  const takeModifier = () => { const t = take('other-modifier') || take('asterisk'); return t ? UP_MODS[t.value] : ''; };
  const takeText = () => { let o = '', t; while ((t = take('char') || take('escaped-char'))) o += t.value; return o; };
  const must = type => { if (!take(type)) upFail(`expected ${type} but found '${tokens[i].value}'`); };
  const flush = () => { if (!pending) return; const value = encode(pending); pending = ''; parts.push({ type: 'fixed-text', value, modifier: '', prefix: '', suffix: '', name: '' }); };
  const add = (prefix, name, value, suffix, modifier) => {
    if (!name && !value && !modifier) { pending += prefix; return; }
    flush();
    if (!name && !value) { if (prefix) parts.push({ type: 'fixed-text', value: encode(prefix), modifier, prefix: '', suffix: '', name: '' }); return; }
    let re = !value ? segment : value.type === 'asterisk' ? '.*' : value.value, type = 'regexp';
    if (re === segment) { type = 'segment-wildcard'; re = ''; } else if (re === '.*') { type = 'full-wildcard'; re = ''; }
    const key = name ? name.value : String(numeric++);
    if (parts.some(p => p.name === key)) upFail(`duplicate name '${key}'`);
    parts.push({ type, value: re, modifier, name: key, prefix: encode(prefix), suffix: encode(suffix) });
  };
  while (i < tokens.length) {
    const char = take('char'), name = take('name'), value = takeValue(name);
    if (name || value) {
      let prefix = char ? char.value : '';
      if (prefix && prefix !== o.prefix) { pending += prefix; prefix = ''; }
      flush();
      add(prefix, name, value, '', takeModifier());
      continue;
    }
    const fixed = char || take('escaped-char');
    if (fixed) { pending += fixed.value; continue; }
    if (take('open')) {
      const prefix = takeText(), name = take('name'), value = takeValue(name), suffix = takeText();
      must('close');
      add(prefix, name, value, suffix, takeModifier());
      continue;
    }
    flush();
    must('end');
  }
  return parts;
};
const upRegExp = (parts, o) => {
  let re = '^';
  const names = [], segment = upSegment(o);
  for (const p of parts) {
    const m = p.modifier;
    if (p.type === 'fixed-text') { re += m ? `(?:${upEscapeRe(p.value)})${m}` : upEscapeRe(p.value); continue; }
    const v = p.type === 'segment-wildcard' ? segment : p.type === 'full-wildcard' ? '.*' : p.value, a = upEscapeRe(p.prefix), z = upEscapeRe(p.suffix);
    names.push(p.name);
    if (!a && !z) re += m === '' || m === '?' ? `(${v})${m}` : `((?:${v})${m})`;
    else if (m === '' || m === '?') re += `(?:${a}(${v})${z})${m}`;
    else re += `(?:${a}((?:${v})(?:${z}${a}(?:${v}))*)${z})${m === '*' ? '?' : ''}`;
  }
  return [re + '$', names];
};
const upText = (parts, o) => {
  let out = '';
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i], prev = parts[i - 1], next = parts[i + 1];
    if (p.type === 'fixed-text') { out += p.modifier ? `{${upEscape(p.value)}}${p.modifier}` : upEscape(p.value); continue; }
    const custom = !/^\d/.test(p.name);
    let group = p.suffix !== '' || (p.prefix !== '' && p.prefix !== o.prefix);
    if (!group && custom && p.type === 'segment-wildcard' && !p.modifier && next && !next.prefix && !next.suffix) group = next.type === 'fixed-text' ? upName(upFirst(next.value), false) : /^\d/.test(next.name);
    if (!group && !p.prefix && prev && prev.type === 'fixed-text' && o.prefix && prev.value.endsWith(o.prefix)) group = true;
    if (group) out += '{';
    out += upEscape(p.prefix);
    if (custom) out += ':' + p.name;
    if (p.type === 'regexp') out += `(${p.value})`;
    else if (p.type === 'segment-wildcard') { if (!custom) out += `(${upSegment(o)})`; }
    else if (!custom && (!prev || prev.type === 'fixed-text' || prev.modifier || group || p.prefix)) out += '*';
    else out += '(.*)';
    if (p.type === 'segment-wildcard' && custom && p.suffix && upName(upFirst(p.suffix), false)) out += '\\';
    out += upEscape(p.suffix);
    if (group) out += '}';
    out += p.modifier;
  }
  return out;
};
const UP_DEFAULT = { delimiter: '', prefix: '' }, UP_HOST = { delimiter: '.', prefix: '' }, UP_PATH = { delimiter: '/', prefix: '/' };
const upCompile = (input, encode, o, ignoreCase = false) => {
  const parts = upParse(input, o, encode), [source, names] = upRegExp(parts, o);
  let re;
  try { re = new RegExp(source, ignoreCase ? 'vi' : 'v'); } catch { upFail(`'${input}' is not a valid regular expression`); }
  return { pattern: upText(parts, o), re, names, regExps: parts.some(p => p.type === 'regexp') };
};
const upSpecial = c => Object.keys(SPECIAL).some(s => c.re.test(s));
// What each part of a URL is written as.
const upDummy = scheme => ({ scheme: scheme || 'https', username: '', password: '', host: 'dummy.invalid', port: null, path: [], query: null, fragment: null });
const upSet = (u, v, state) => { if (parseURL(v, null, 'UTF-8', u, state) === false) upFail(`'${v}' is not a valid ${state}`); return u; };
const upCanon = {
  protocol: v => { if (!v) return v; const u = parseURL(v + '://dummy.invalid/'); if (!u) upFail(`'${v}' is not a valid protocol`); return u.scheme; },
  username: v => pct(v, USERSET),
  password: v => pct(v, USERSET),
  hostname: v => { if (!v) return v; return upSet(upDummy(), v, 'hostname').host; },
  ipv6: v => { if (!/^[\da-f[\]:]*$/i.test(v)) upFail(`'${v}' is not a valid IPv6 address`); return v.toLowerCase(); },
  port: (v, protocol) => { if (!v) return v; const u = upDummy(protocol || 'any'); upSet(u, v, 'port'); return u.port === null ? '' : String(u.port); },
  pathname: v => { if (!v) return v; const lead = v[0] === '/', u = upDummy(); upSet(u, lead ? v : '/-' + v, 'path start'); const p = pathOf(u); return lead ? p : p.slice(2); },
  opaque: v => { if (!v) return v; const u = upDummy('data'); u.host = null; u.path = ''; upSet(u, v, 'opaque path'); return u.path; },
  search: v => { if (!v) return v; const u = upDummy(); u.query = ''; return upSet(u, v, 'query').query; },
  hash: v => { if (!v) return v; const u = upDummy(); u.fragment = ''; return upSet(u, v, 'fragment').fragment; },
};
const upInit = (init, type, seed = {}) => {
  const out = { ...seed }, isPattern = type === 'pattern', has = (...l) => l.some(k => init[k] !== undefined), quoted = s => (isPattern ? upEscape(s) : s);
  let base = null;
  if (init.baseURL !== undefined) {
    base = parseURL(init.baseURL);
    if (!base) upFail(`'${init.baseURL}' is not a valid base URL`);
    if (!has('protocol')) out.protocol = quoted(base.scheme);
    if (!isPattern && !has('protocol', 'hostname', 'port', 'username')) out.username = quoted(base.username);
    if (!isPattern && !has('protocol', 'hostname', 'port', 'username', 'password')) out.password = quoted(base.password);
    if (!has('protocol', 'hostname')) out.hostname = quoted(base.host || '');
    if (!has('protocol', 'hostname', 'port')) out.port = base.port === null ? '' : String(base.port);
    if (!has('protocol', 'hostname', 'port', 'pathname')) out.pathname = quoted(pathOf(base));
    if (!has('protocol', 'hostname', 'port', 'pathname', 'search')) out.search = quoted(base.query || '');
    if (!has('protocol', 'hostname', 'port', 'pathname', 'search', 'hash')) out.hash = quoted(base.fragment || '');
  }
  if (has('protocol')) { const v = init.protocol.replace(/:$/, ''); out.protocol = isPattern ? v : upCanon.protocol(v); }
  if (has('username')) out.username = isPattern ? init.username : upCanon.username(init.username);
  if (has('password')) out.password = isPattern ? init.password : upCanon.password(init.password);
  if (has('hostname')) out.hostname = isPattern ? init.hostname : /^\[/.test(init.hostname) ? upCanon.ipv6(init.hostname) : upCanon.hostname(init.hostname);
  if (has('port')) out.port = isPattern ? init.port : upCanon.port(init.port, out.protocol);
  if (has('pathname')) {
    let p = init.pathname;
    if (base && typeof base.path !== 'string' && !(p[0] === '/' || (isPattern && /^[\\{]\//.test(p)))) { const b = quoted(pathOf(base)), at = b.lastIndexOf('/'); if (at >= 0) p = b.slice(0, at + 1) + p; }
    out.pathname = isPattern ? p : !out.protocol || Object.hasOwn(SPECIAL, out.protocol) ? upCanon.pathname(p) : upCanon.opaque(p);
  }
  if (has('search')) { const v = init.search.replace(/^\?/, ''); out.search = isPattern ? v : upCanon.search(v); }
  if (has('hash')) { const v = init.hash.replace(/^#/, ''); out.hash = isPattern ? v : upCanon.hash(v); }
  return out;
};
// A pattern written as one URL, split into its parts.
const upSplit = input => {
  const tokens = upToken(input, true), chars = [...input], out = {};
  let start = 0, i = 0, step = 1, depth = 0, brackets = 0, isSpecial = false, state = 'init';
  const at = n => tokens[Math.min(n, tokens.length - 1)];
  const plain = (n, v) => { const t = at(n); return t.value === v && (t.type === 'char' || t.type === 'escaped-char' || t.type === 'invalid-char'); };
  const made = () => chars.slice(at(start).at, tokens[i].at).join('');
  const to = (next, skip) => {
    if (!['init', 'authority', 'done'].includes(state)) out[state] = made();
    if (state !== 'init' && next !== 'done') {
      const from = ['protocol', 'authority', 'username', 'password', 'hostname', 'port', 'pathname'].indexOf(state);
      if (from >= 0 && from < 4 && ['port', 'pathname', 'search', 'hash'].includes(next) && out.hostname === undefined) out.hostname = '';
      if (from >= 0 && from < 6 && (next === 'search' || next === 'hash') && out.pathname === undefined) out.pathname = isSpecial ? '/' : '';
      if (from >= 0 && next === 'hash' && out.search === undefined) out.search = '';
    }
    state = next; i += skip; start = i; step = 0;
  };
  const rewind = next => { i = start; step = 0; if (next) state = next; };
  const isHash = () => plain(i, '#');
  const isSearch = () => { if (plain(i, '?')) return true; if (tokens[i].value !== '?') return false; return i === 0 || !['name', 'regexp', 'close', 'asterisk'].includes(tokens[i - 1].type); };
  const later = () => { if (isSearch()) to('search', 1); else if (isHash()) to('hash', 1); };
  for (; i < tokens.length; i += step) {
    step = 1;
    const type = tokens[i].type;
    if (type === 'end') {
      if (state === 'init') { rewind(); if (isHash()) to('hash', 1); else if (isSearch()) to('search', 1); else to('pathname', 0); continue; }
      if (state === 'authority') { rewind('hostname'); continue; }
      to('done', 0);
      break;
    }
    if (type === 'open') { depth++; continue; }
    if (depth > 0) { if (type === 'close') depth--; else continue; }
    switch (state) {
      case 'init': if (plain(i, ':')) rewind('protocol'); break;
      case 'protocol':
        if (plain(i, ':')) {
          isSpecial = upSpecial(upCompile(made(), upCanon.protocol, UP_DEFAULT));
          if (plain(i + 1, '/') && plain(i + 2, '/')) to('authority', 3);
          else to(isSpecial ? 'authority' : 'pathname', 1);
        }
        break;
      case 'authority': if (plain(i, '@')) rewind('username'); else if (plain(i, '/') || isSearch() || isHash()) rewind('hostname'); break;
      case 'username': if (plain(i, ':')) to('password', 1); else if (plain(i, '@')) to('hostname', 1); break;
      case 'password': if (plain(i, '@')) to('hostname', 1); break;
      case 'hostname':
        if (plain(i, '[')) brackets++;
        else if (plain(i, ']')) brackets--;
        else if (plain(i, ':') && brackets === 0) to('port', 1);
        else if (plain(i, '/')) to('pathname', 0);
        else later();
        break;
      case 'port': if (plain(i, '/')) to('pathname', 0); else later(); break;
      case 'pathname': later(); break;
      case 'search': if (isHash()) to('hash', 1); break;
    }
  }
  if (out.hostname !== undefined && out.port === undefined) out.port = '';
  return out;
};
const upDict = (v, what) => {
  if (v === undefined || v === null) return {};
  if (typeof v !== 'object' && typeof v !== 'function') throw new TypeError(`${what}: The provided value is not of type '(URLPatternInit or USVString)'.`);
  const o = {};
  for (const k of ['baseURL', ...UP_PARTS].sort()) { const x = v[k]; if (x !== undefined) o[k] = usv(x); }
  return o;
};
const upInput = (v, what) => (v === undefined || v === null || typeof v === 'object' || typeof v === 'function' ? upDict(v, what) : usv(v));
class URLPattern {
  constructor(input = undefined, second = undefined, third = undefined) {
    const what = "Failed to construct 'URLPattern'", asBase = arguments.length > 2 || (second !== undefined && second !== null && typeof second !== 'object' && typeof second !== 'function');
    const base = asBase ? usv(second) : null, options = (asBase ? third : second) || {};
    let init = upInput(input, what);
    if (typeof init === 'string') {
      init = upSplit(init);
      if (base === null && init.protocol === undefined) throw new TypeError(`${what}: A base URL must be provided for a relative constructor string.`);
      if (base !== null) init.baseURL = base;
    } else if (base !== null) throw new TypeError(`${what}: Invalid second argument baseURL '${base}' provided with a URLPatternInit input. Use the URLPatternInit.baseURL property instead.`);
    const p = upInit(init, 'pattern');
    for (const k of UP_PARTS) if (p[k] === undefined) p[k] = '*';
    if (Object.hasOwn(SPECIAL, p.protocol) && p.port === String(SPECIAL[p.protocol])) p.port = '';
    const c = { protocol: upCompile(p.protocol, upCanon.protocol, UP_DEFAULT), username: upCompile(p.username, upCanon.username, UP_DEFAULT), password: upCompile(p.password, upCanon.password, UP_DEFAULT) };
    c.hostname = upCompile(p.hostname, /^[{\\]?\[/.test(p.hostname) ? upCanon.ipv6 : upCanon.hostname, UP_HOST);
    c.port = upCompile(p.port, upCanon.port, UP_DEFAULT);
    const fold = !!options.ignoreCase;
    c.pathname = upSpecial(c.protocol) ? upCompile(p.pathname, upCanon.pathname, UP_PATH, fold) : upCompile(p.pathname, upCanon.opaque, UP_DEFAULT, fold);
    c.search = upCompile(p.search, upCanon.search, UP_DEFAULT, fold);
    c.hash = upCompile(p.hash, upCanon.hash, UP_DEFAULT, fold);
    hide(this, UPAT, c);
  }
  test(input = undefined, baseURL = undefined) { return upMatch(this, input, baseURL, "Failed to execute 'test' on 'URLPattern'") !== null; }
  exec(input = undefined, baseURL = undefined) { return upMatch(this, input, baseURL, "Failed to execute 'exec' on 'URLPattern'"); }
  get hasRegExpGroups() { return UP_PARTS.some(k => this[UPAT][k].regExps); }
}
for (const k of UP_PARTS) Object.defineProperty(URLPattern.prototype, k, { get: { [k]() { if (!this?.[UPAT]) throw new TypeError('Illegal invocation'); return this[UPAT][k].pattern; } }[k], enumerable: true, configurable: true });
const upMatch = (pattern, input, baseURL, what) => {
  if (!pattern?.[UPAT]) throw new TypeError('Illegal invocation');
  input = upInput(input, what);
  const inputs = [input];
  let v;
  if (typeof input !== 'string') {
    if (baseURL !== undefined) throw new TypeError(`${what}: Invalid second argument baseURL '${baseURL}' provided with a URLPatternInit input. Use the URLPatternInit.baseURL property instead.`);
    try { v = upInit(input, 'url', Object.fromEntries(UP_PARTS.map(k => [k, '']))); } catch { return null; }
  } else {
    let base = null;
    if (baseURL !== undefined) { baseURL = usv(baseURL); base = parseURL(baseURL); if (!base) return null; inputs.push(baseURL); }
    const u = parseURL(input, base);
    if (!u) return null;
    v = { protocol: u.scheme, username: u.username, password: u.password, hostname: u.host || '', port: u.port === null ? '' : String(u.port), pathname: pathOf(u), search: u.query || '', hash: u.fragment || '' };
  }
  const out = { inputs };
  for (const k of UP_PARTS) {
    const c = pattern[UPAT][k], m = c.re.exec(v[k]);
    if (!m) return null;
    const groups = {};
    c.names.forEach((n, i) => { groups[n] = m[i + 1]; });
    out[k] = { input: v[k], groups };
  }
  return out;
};
tag(URLPattern, 'URLPattern');
