// Resolve document and subresource encodings before handing them to the VM.
import { createHash } from 'node:crypto';
import { intl } from './intl.mjs';
import { cryptoCapabilities, subtle } from './crypto.mjs';
import { fontFor } from './fonts.mjs';
import { domainToASCII, domainToUnicode } from 'node:url';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import zlib from 'node:zlib';
import { decoderFor } from './decoders.mjs';
import { encodingLabels } from './encoding-names.mjs';

const NAMES = new Map();
for (const [encoding, aliases] of encodingLabels) {
  for (const alias of aliases.split(' ')) NAMES.set(alias, encoding);
}
export const encodingOf = label => {
  const name = label.replace(/^[\t\n\f\r ]+|[\t\n\f\r ]+$/g, '');
  return /^[\x20-\x7e]+$/.test(name) ? NAMES.get(name.toLowerCase()) ?? null : null;
};
export const decodeAs = (bytes, name) => {
  if (name === 'x-user-defined') return bytes.toString('latin1').replace(/[\x80-\xff]/g, c => String.fromCharCode(0xf700 + c.charCodeAt(0)));
  if (name === 'replacement') return bytes.length ? '�' : '';
  return (decoderFor(name) ?? new TextDecoder(name)).decode(bytes);
};
const bom = b => (b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf ? 'UTF-8' : b[0] === 0xfe && b[1] === 0xff ? 'UTF-16BE' : b[0] === 0xff && b[1] === 0xfe ? 'UTF-16LE' : null);
const HTTP_TOKEN = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
const trimHttpWs = s => s.replace(/^[\t\n\r ]+|[\t\n\r ]+$/g, '');
export const splitHeaderValue = input => {
  const out = [];
  let i = 0;
  const n = input.length;
  while (i < n) {
    while (i < n && (input[i] === ' ' || input[i] === '\t' || input[i] === '\n' || input[i] === '\r')) i++;
    let val = '';
    while (i < n && input[i] !== ',') {
      if (input[i] === '"') {
        val += input[i++];
        while (i < n && input[i] !== '"') {
          if (input[i] === '\\' && i + 1 < n) val += input[i++];
          val += input[i++];
        }
        if (i < n) val += input[i++];
      } else val += input[i++];
    }
    out.push(val.replace(/[\t\n\r ]+$/, ''));
    if (i < n && input[i] === ',') i++;
  }
  return out;
};
export const parseMime = s => {
  s = trimHttpWs(s);
  const m = /^([!#$%&'*+\-.^_`|~0-9A-Za-z]+)\/([!#$%&'*+\-.^_`|~0-9A-Za-z]+)[\t\n\r ]*(?=;|$)/.exec(s);
  if (!m) return null;
  const params = new Map();
  let i = m[0].length;
  while (i < s.length) {
    i++;
    while (i < s.length && (s[i] === ' ' || s[i] === '\t' || s[i] === '\n' || s[i] === '\r')) i++;
    let k = '';
    while (i < s.length && s[i] !== ';' && s[i] !== '=') k += s[i++];
    k = k.toLowerCase();
    if (i >= s.length) break;
    if (s[i] === ';') continue;
    i++;
    let v = '';
    if (s[i] === '"') {
      i++;
      while (i < s.length && s[i] !== '"') { if (s[i] === '\\' && i + 1 < s.length) i++; v += s[i++]; }
      while (i < s.length && s[i] !== ';') i++;
    } else {
      while (i < s.length && s[i] !== ';') v += s[i++];
      v = v.replace(/[\t\n\r ]+$/, '');
      if (v === '') continue;
    }
    if (HTTP_TOKEN.test(k) && /^[\t\x20-\x7e\x80-\xff]*$/.test(v) && !params.has(k)) params.set(k, v);
  }
  return { essence: (m[1] + '/' + m[2]).toLowerCase(), params };
};
export const extractMime = raw => {
  if (!raw) return null;
  const combined = Array.isArray(raw) ? raw.join(', ') : raw;
  if (!combined) return null;
  let charset = null, essence = null, type = null;
  for (const part of splitHeaderValue(combined)) {
    const m = parseMime(part);
    if (!m || m.essence === '*/*') continue;
    type = m;
    if (m.essence !== essence) { charset = m.params.has('charset') ? m.params.get('charset') : null; essence = m.essence; }
    else if (!m.params.has('charset') && charset !== null) m.params.set('charset', charset);
  }
  return type;
};
export const isNoSniff = headers => {
  const raw = Array.isArray(headers)
    ? headers.filter(([k]) => k.toLowerCase() === 'x-content-type-options').map(([, v]) => v).join(', ')
    : (headers ?? '');
  if (!raw) return false;
  const first = splitHeaderValue(raw)[0] ?? '';
  return /^[\t ]*nosniff[\t ]*$/i.test(first);
};
export const sniffBom = bom;
export const inHeader = type => { const m = extractMime(type); return m && m.params.has('charset') ? encodingOf(m.params.get('charset')) : null; };
// The encoding a page declares: in its first kilobyte, or as long as it has
// been only what belongs in a head.
const RAW = new Set(['script', 'style', 'title', 'textarea', 'xmp', 'iframe', 'noembed', 'noframes']);
const HEAD = new Set(['script', 'noscript', 'style', 'link', 'meta', 'object', 'title', 'base', 'html', 'head']);
// Labels and pragma attributes use HTML character references. Only
// ASCII can contribute to an encoding label.
const metaValue = text => text.replace(/&#(x[\da-f]+|\d+);?/gi, (_, n) => {
  const cp = /^x/i.test(n) ? parseInt(n.slice(1), 16) : parseInt(n, 10);
  return cp > 0 && cp < 128 ? String.fromCharCode(cp) : '\ufffd';
}).replace(/&Tab;/g, '\t').replace(/&NewLine;/g, '\n').replace(/&lowbar;/g, '_');
const inMeta = (text, partial) => {
  const re = /<!--[^]*?(?:-->|$)|<[!?][^>]*>|<(\/?)([a-z][^\s/>]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>/gi;
  let head = true;
  for (let m; (m = re.exec(text));) {
    if (!head && m.index >= 1024) break;
    const tag = m[2]?.toLowerCase();
    if (!tag) continue;
    if (!m[1] && tag === 'meta') {
      const at = Object.create(null);
      for (const m2 of m[3].matchAll(/([^\s=/>"']+)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([^\s>"']+)))?/g)) at[m2[1].toLowerCase()] ??= metaValue(m2[2] ?? m2[3] ?? m2[4] ?? '');
      let label = at.charset;
      if (label === undefined && /^content-type$/i.test(at['http-equiv'] ?? '')) { const c = /charset\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s;"']+))/i.exec(at.content ?? ''); label = c && (c[1] ?? c[2] ?? c[3]); }
      const name = label ? encodingOf(label) : null;
      if (name) return name.startsWith('UTF-16') ? 'UTF-8' : name === 'x-user-defined' ? 'windows-1252' : name;
    }
    if (!HEAD.has(tag) || (m[1] && (tag === 'head' || tag === 'html'))) head = false;
    if (!m[1] && RAW.has(tag)) { const end = new RegExp(`</${tag}(?=[\\s/>])`, 'gi'); end.lastIndex = re.lastIndex; const e = end.exec(text); if (!e) break; re.lastIndex = e.index; }
  }
  // Keep the first bytes until a declaration or the end of the head
  // lets us commit to an encoding. The next tag may be split in two.
  return partial && head ? undefined : null;
};
const inXML = bytes => { const m = /^<\?xml\s[^>]*?encoding\s*=\s*["']([^"']+)/.exec(bytes.toString('latin1', 0, 256)); const name = m && encodingOf(m[1]); return name?.startsWith('UTF-16') ? 'UTF-8' : name; };
const inCSS = bytes => { const m = /^@charset "([^"]*)";/.exec(bytes.toString('latin1', 0, 1024)); const name = m && encodingOf(m[1]); return name?.startsWith('UTF-16') ? 'UTF-8' : name; };
export const streamDecoder = name => {
  if (name === 'replacement' || name === 'x-user-defined') return null;
  try { return decoderFor(name) ?? new TextDecoder(name); } catch { return null; }
};
// The encoding of a document.
export const documentEncoding = (bytes, type, mime, parent = null, partial = false) => {
  const told = bom(bytes) ?? inHeader(type);
  if (told) return told;
  if (/xml/.test(mime)) return inXML(bytes) ?? 'UTF-8';
  if (/json/.test(mime)) return 'UTF-8';
  // A well-formed UTF-8 byte sequence is not an encoding declaration.
  const meta = /html/.test(mime) ? inMeta(bytes.toString('latin1', 0, 65536), partial && bytes.length < 65536) : null;
  if (meta === undefined) return null;
  return meta ?? parent ?? (/html/.test(mime) || mime === 'text/plain' ? 'windows-1252' : 'UTF-8');
};
// The text of something a document in `fallback` loaded.
export const textOf = (bytes, { type, kind, label, fallback = 'UTF-8' }) =>
  decodeAs(bytes, kind === 'worker' || kind === 'module' || kind === 'eventsource' ? 'UTF-8' : bom(bytes) ?? ( inHeader(type) ?? (kind === 'stylesheet' ? inCSS(bytes) : null) ?? (label ? encodingOf(label) : null) ?? fallback));

// ------------------------------------------------------------- compression
const pack = (format, bytes) => ({ deflate: zlib.deflateSync, 'deflate-raw': zlib.deflateRawSync, gzip: zlib.gzipSync, brotli: zlib.brotliCompressSync })[format](bytes).toString('latin1');
// As much of the data as there is so far.
const unpack = (format, bytes, last) => {
  if (!bytes.length) return last ? { error: 'Compressed input was truncated.' } : { bytes: '', ended: false };
  const f = { deflate: zlib.inflateSync, 'deflate-raw': zlib.inflateRawSync, gzip: zlib.gunzipSync, brotli: zlib.brotliDecompressSync }[format];
  const flush = format === 'brotli' ? zlib.constants.BROTLI_OPERATION_FLUSH : zlib.constants.Z_SYNC_FLUSH;
  try {
    const { buffer, engine } = f(bytes, { info: true });
    return { bytes: buffer.toString('latin1'), ended: true, extra: engine.bytesWritten < bytes.length };
  } catch (e) {
    if (!/unexpected end|BUF_ERROR|ERR__ERROR_FORMAT_PADDING/i.test(`${e.message} ${e.code}`)) return { error: 'The compressed data was not valid: ' + e.message };
    if (last) return { error: 'Compressed input was truncated.' };
    try { return { bytes: f(bytes, { finishFlush: flush }).toString('latin1'), ended: false }; } catch { return { bytes: '', ended: false }; }
  }
};

// Answers what a page waits for.
export const sceneAsset = assets => {
  const wasm = readFileSync(join(assets,'scene_host.wasm'));
  return {wasm,sha256:createHash('sha256').update(wasm).digest('hex')};
};
export const shaBase64 = (bits, bytes) => createHash('sha' + bits).update(bytes).digest('base64');
export const sceneKey = png => createHash('sha256').update(Buffer.from(png,'base64')).digest('latin1').slice(0,8);
export const scriptHash = text => createHash('sha256').update(text).digest('hex');
const punyEncode = label => {
  const cps = [...label].map(c => c.codePointAt(0));
  const out = [];
  for (const cp of cps) if (cp < 128) out.push(cp);
  const basic = out.length;
  let handled = basic;
  if (basic) out.push(45);
  const digit = d => d + (d < 26 ? 97 : 22);
  let n = 128, delta = 0, bias = 72;
  const adapt = (d, npts, first) => {
    d = first ? Math.floor(d / 700) : d >> 1;
    d += Math.floor(d / npts);
    let k = 0;
    for (; d > 455; k += 36) d = Math.floor(d / 35);
    return k + Math.floor((36 * d) / (d + 38));
  };
  while (handled < cps.length) {
    let m = 0x10ffff;
    for (const cp of cps) if (cp >= n && cp < m) m = cp;
    delta += (m - n) * (handled + 1);
    n = m;
    for (const cp of cps) {
      if (cp < n) delta++;
      else if (cp === n) {
        let q = delta;
        for (let k = 36; ; k += 36) {
          const t = k <= bias ? 1 : k >= bias + 26 ? 26 : k - bias;
          if (q < t) break;
          out.push(digit(t + ((q - t) % (36 - t))));
          q = Math.floor((q - t) / (36 - t));
        }
        out.push(digit(q));
        bias = adapt(delta, handled + 1, handled === basic);
        delta = 0;
        handled++;
      }
    }
    delta++;
    n++;
  }
  return 'xn--' + String.fromCharCode(...out);
};
// ICU 78.3 (Unicode 17.0) rejects Unicode 18.0 Small Seal (U+3D000..U+3FC3F).
// Mask those Lo/L/ccc=0 code points onto unused Plane-3 CJK Ext G placeholders
// during UTS #46 validation, then Punycode-encode any affected label cleanly.
const toASCIICompat = text => {
  const direct = domainToASCII(text);
  if (direct || !/[\u{3D000}-\u{3FC3F}]/u.test(text)) return direct;
  const used = new Set();
  for (const ch of text) used.add(ch.codePointAt(0));
  const map = new Map(), rev = new Map();
  let nextPh = 0x30000;
  let masked = '';
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    if (cp >= 0x3D000 && cp <= 0x3FC3F) {
      let ph = map.get(cp);
      if (ph === undefined) {
        while (used.has(nextPh) && nextPh <= 0x3134A) nextPh++;
        if (nextPh > 0x3134A) return '';
        ph = nextPh++;
        used.add(ph);
        map.set(cp, ph);
        rev.set(ph, cp);
      }
      masked += String.fromCodePoint(ph);
    } else masked += ch;
  }
  const ascii = domainToASCII(masked);
  if (!ascii) return '';
  const uni = domainToUnicode(ascii);
  return uni.split('.').map(lbl => {
    let changed = false, restored = '';
    for (const ch of lbl) {
      const orig = rev.get(ch.codePointAt(0));
      if (orig !== undefined) { changed = true; restored += String.fromCodePoint(orig); }
      else restored += ch;
    }
    if (!changed) return domainToASCII(lbl);
    return punyEncode(restored);
  }).join('.');
};
export const answer = async (network, frame, o) => {
  switch (o.what) {
    case 'load': return network.loadForPage(frame, o, { control() {} });
    case 'compress': return { bytes: pack(o.format, Buffer.from(o.bytes, 'latin1')) };
    case 'decompress': return unpack(o.format, Buffer.from(o.bytes, 'latin1'), o.last);
    case 'cryptoCapabilities': return cryptoCapabilities(o.name);
    case 'crypto': return subtle(frame.page.context, o);
    case 'hash': return { hash: createHash('sha' + o.bits).update(o.text).digest('base64') };
    case 'intl': return intl(o);
    case 'editing': return { text: readFileSync(join(frame.page.browser.assets, 'editing.js'), 'utf8') };
    case 'font': return fontFor(o);
    case 'domain': return toASCIICompat(o.text);
    case 'encoding': return encodingOf(o.label);
    case 'declared': return inMeta(o.text);
  }
  return null;
};
