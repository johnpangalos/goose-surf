// Character encodings: what a resource's bytes are written in, and text in the
// encodings a page cannot read or write by itself.
import { createHash } from 'node:crypto';
import { intl } from './intl.mjs';
import { subtle } from './crypto.mjs';
import { fontFor } from './fonts.mjs';
import { domainToASCII } from 'node:url';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import zlib from 'node:zlib';
import { decoderFor } from './decoders.mjs';
import { indexOf } from './indexes.mjs';

const NAMES = { 'utf-8': 'UTF-8', 'utf-16le': 'UTF-16LE', 'utf-16be': 'UTF-16BE', gbk: 'GBK', big5: 'Big5', shift_jis: 'Shift_JIS', ibm866: 'IBM866', replacement: 'replacement' };
// The name of the encoding a label stands for, or null.
export const encodingOf = label => {
  label = label.trim().toLowerCase();
  if (label === 'x-user-defined') return label;
  if (/^(replacement|csiso2022kr|hz-gb-2312|iso-2022-(cn|cn-ext|kr))$/.test(label)) return 'replacement';
  let name;
  try { name = new TextDecoder(label).encoding; } catch { return null; }
  return NAMES[name] ?? (/^(iso-|euc-|koi8-)/.test(name) ? name.toUpperCase() : name);
};
export const decodeAs = (bytes, name) => {
  if (name === 'x-user-defined') return bytes.toString('latin1').replace(/[\x80-\xff]/g, c => String.fromCharCode(0xf700 + c.charCodeAt(0)));
  if (name === 'replacement') return bytes.length ? '�' : '';
  return (decoderFor(name) ?? new TextDecoder(name)).decode(bytes);
};
const bom = b => (b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf ? 'UTF-8' : b[0] === 0xfe && b[1] === 0xff ? 'UTF-16BE' : b[0] === 0xff && b[1] === 0xfe ? 'UTF-16LE' : null);
const inHeader = type => { const m = /;\s*charset\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s;]+))/i.exec(type ?? ''); return m ? encodingOf(m[1] ?? m[2] ?? m[3]) : null; };
// The encoding a page declares: in its first kilobyte, or as long as it has
// been only what belongs in a head.
const RAW = new Set(['script', 'style', 'title', 'textarea', 'xmp', 'iframe', 'noembed', 'noframes']);
const HEAD = new Set(['script', 'noscript', 'style', 'link', 'meta', 'object', 'title', 'base', 'html', 'head']);
const inMeta = text => {
  const re = /<!--[^]*?(?:-->|$)|<[!?][^>]*>|<(\/?)([a-z][^\s/>]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>/gi;
  let head = true;
  for (let m; (m = re.exec(text));) {
    const tag = m[2]?.toLowerCase();
    if (!tag) { if (!head && m.index >= 1024) break; continue; }
    if (!m[1] && tag === 'meta') {
      const at = {};
      for (const m2 of m[3].matchAll(/([^\s=/>"']+)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([^\s>"']+)))?/g)) at[m2[1].toLowerCase()] ??= m2[2] ?? m2[3] ?? m2[4] ?? '';
      let label = at.charset;
      if (label === undefined && /^content-type$/i.test(at['http-equiv'] ?? '')) { const c = /charset\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s;"']+))/i.exec(at.content ?? ''); label = c && (c[1] ?? c[2] ?? c[3]); }
      const name = label ? encodingOf(label) : null;
      if (name) return name.startsWith('UTF-16') ? 'UTF-8' : name === 'x-user-defined' ? 'windows-1252' : name;
    }
    if (!HEAD.has(tag)) head = false;
    if (!head && m.index >= 1024) break;
    if (!m[1] && RAW.has(tag)) { const end = new RegExp(`</${tag}(?=[\\s/>])`, 'gi'); end.lastIndex = re.lastIndex; const e = end.exec(text); if (!e) break; re.lastIndex = e.index; }
  }
  return null;
};
const inXML = bytes => { const m = /^<\?xml\s[^>]*?encoding\s*=\s*["']([^"']+)/.exec(bytes.toString('latin1', 0, 256)); const name = m && encodingOf(m[1]); return name?.startsWith('UTF-16') ? 'UTF-8' : name; };
const inCSS = bytes => { const m = /^@charset "([^"]*)";/.exec(bytes.toString('latin1', 0, 1024)); const name = m && encodingOf(m[1]); return name?.startsWith('UTF-16') ? 'UTF-8' : name; };
const isUTF8 = bytes => { try { new TextDecoder('utf-8', { fatal: true }).decode(bytes); return true; } catch { return false; } };
// The encoding of a document.
export const documentEncoding = (bytes, type, mime, parent = null) => {
  const told = bom(bytes) ?? inHeader(type);
  if (told) return told;
  if (/xml/.test(mime)) return inXML(bytes) ?? 'UTF-8';
  return (/html/.test(mime) ? inMeta(bytes.toString('latin1', 0, 65536)) : null) ?? parent ?? (/json/.test(mime) || (bytes.some(b => b > 127) && isUTF8(bytes)) ? 'UTF-8' : /html/.test(mime) ? 'windows-1252' : 'UTF-8');
};
// The text of something a document in `fallback` loaded.
export const textOf = (bytes, { type, kind, label, fallback = 'UTF-8' }) =>
  decodeAs(bytes, kind === 'worker' || kind === 'module' || kind === 'eventsource' ? 'UTF-8' : bom(bytes) ?? ( inHeader(type) ?? (kind === 'stylesheet' ? inCSS(bytes) : null) ?? (label ? encodingOf(label) : null) ?? fallback));

// ---------------------------------------------------------------- encoding
const tables = new Map();
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
// Code point -> bytes, for the two-byte part of an encoding: of the pointers
// that stand for the same one the first counts, but for those in `last`.
const invert = (index, bytes, { from = 0, to = Infinity, last = new Set() } = {}) => {
  const out = new Map(), t = indexOf(index);
  for (let p = from; p < Math.min(to, t.length); p++) if (t[p] && (!out.has(t[p]) || last.has(t[p]))) { const b = bytes(p); if (b) out.set(t[p], String.fromCharCode(...b)); }
  return out;
};
// What GB 18030 has of late given code points of their own.
const GB_NEW = [0xa6d9, 'FE10 FE12 FE11 FE13 FE14 FE15 FE16', 0xa6ec, 'FE17 FE18', 0xa6f3, 'FE19', 0xfe59, '9FB4', 0xfe61, '9FB5', 0xfe66, '9FB6', 0xfe67, '9FB7', 0xfe6d, '9FB8', 0xfe7e, '9FB9', 0xfe90, '9FBA', 0xfea0, '9FBB',
  0xa6d9, 'E78D E78E E78F E790 E791 E792 E793', 0xa6ec, 'E794 E795', 0xa6f3, 'E796', 0xfe59, 'E81E', 0xfe61, 'E826', 0xfe66, 'E82B', 0xfe67, 'E82C', 0xfe6d, 'E832', 0xfe7e, 'E843', 0xfe90, 'E854', 0xfea0, 'E864'];
const chinese = name => {
  const out = new Map(), d = new TextDecoder('gbk');
  for (const a of range(0x81, 0xfe)) for (const b of [...range(0x40, 0x7e), ...range(0x80, 0xfe)]) {
    const s = d.decode(Uint8Array.of(a, b)), c = s.codePointAt(0);
    if (s.length === 1 && c !== 0xfffd && c !== 0xe5e5 && !out.has(c)) out.set(c, String.fromCharCode(a, b));
  }
  for (let i = 0; i < GB_NEW.length; i += 2) GB_NEW[i + 1].split(' ').forEach((c, k) => out.set(parseInt(c, 16), String.fromCharCode(GB_NEW[i] >> 8, (GB_NEW[i] & 255) + k)));
  return out.set(0x20ac, name === 'GBK' ? '\x80' : '\xa2\xe3');
};
const shifted = p => { const a = Math.floor(p / 188), b = p % 188; return p >= 8272 && p <= 8835 ? null : [a + (a < 0x1f ? 0x81 : 0xc1), b + (b < 0x3f ? 0x40 : 0x41)]; };
const build = name => {
  switch (name) {
    case 'Big5': return invert('big5', p => { const b = p % 157; return [Math.floor(p / 157) + 0x81, b + (b < 0x3f ? 0x40 : 0x62)]; }, { from: (0xa1 - 0x81) * 157, last: new Set([0x2550, 0x255e, 0x2561, 0x256a, 0x5341, 0x5345]) });
    case 'EUC-KR': return invert('korean', p => [Math.floor(p / 190) + 0x81, p % 190 + 0x41]);
    case 'GBK': case 'gb18030': return chinese(name);
    case 'EUC-JP': case 'ISO-2022-JP': return invert('jis0208', p => [Math.floor(p / 94) + 0xa1, p % 94 + 0xa1], { to: 94 * 94 });
    case 'Shift_JIS': return invert('jis0208', shifted);
  }
  const out = new Map(), bytes = Buffer.from(range(0x80, 0xff));
  [...decodeAs(bytes, name)].forEach((c, i) => { if (c !== '�') out.set(c.codePointAt(0), String.fromCharCode(0x80 + i)); });
  return out;
};
const tableOf = name => { let t = tables.get(name); if (!t) tables.set(name, (t = build(name))); return t; };
// Text as a list of byte strings and, for what the encoding lacks, code points.
export const encodeAs = (text, name) => {
  const t = tableOf(name), out = [], japanese = name === 'EUC-JP' || name === 'Shift_JIS' || name === 'ISO-2022-JP';
  let mode = 'ascii';
  const turn = to => { if (mode !== to) { mode = to; out.push({ ascii: '\x1b(B', roman: '\x1b(J', jis: '\x1b$B' }[to]); } };
  for (const ch of text.toWellFormed()) {
    let c = ch.codePointAt(0);
    if (japanese && c === 0x2212) c = 0xff0d;
    if (name === 'ISO-2022-JP') {
      if (c === 0x0e || c === 0x0f || c === 0x1b) { if (mode === 'jis') turn('ascii'); out.push(0xfffd); continue; }
      if (c === 0xa5 || c === 0x203e) { turn('roman'); out.push(c === 0xa5 ? '\\' : '~'); continue; }
      if (c < 0x80) { if (mode !== 'roman' || c === 0x5c || c === 0x7e) turn('ascii'); out.push(String.fromCharCode(c)); continue; }
      if (c >= 0xff61 && c <= 0xff9f) c = KANA.codePointAt(c - 0xff61);
      const two = t.get(c);
      if (!two) { if (mode === 'jis') turn('ascii'); out.push(c); continue; }
      turn('jis');
      out.push(String.fromCharCode(two.charCodeAt(0) & 0x7f, two.charCodeAt(1) & 0x7f));
      continue;
    }
    if (c < 0x80 && name !== 'x-user-defined') { out.push(String.fromCharCode(c)); continue; }
    if (japanese) {
      if (c === 0xa5 || c === 0x203e) { out.push(c === 0xa5 ? '\\' : '~'); continue; }
      if (name === 'Shift_JIS' && c === 0x80) { out.push('\x80'); continue; }
      if (c >= 0xff61 && c <= 0xff9f) { out.push((name === 'EUC-JP' ? '\x8e' : '') + String.fromCharCode(c - 0xff61 + 0xa1)); continue; }
    }
    out.push(t.get(c) ?? (name === 'gb18030' ? fourBytes(c) : null) ?? c);
  }
  if (name === 'ISO-2022-JP') turn('ascii');
  return out;
};
const KANA = '。「」、・ヲァィゥェォャュョッーアイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホマミムメモヤユヨラリルレロワン゛゜';
// GB 18030 gives every code point that has no shorter form four bytes.
let gbFour = null;
const four = n => String.fromCharCode(0x81 + Math.floor(n / 12600), 0x30 + (Math.floor(n / 1260) % 10), 0x81 + (Math.floor(n / 10) % 126), 0x30 + (n % 10));
const fourBytes = c => {
  if (c > 0xffff) return four(c - 0x10000 + 189000);
  if (!gbFour) {
    gbFour = new Map();
    const d = new TextDecoder('gb18030');
    for (let n = 0; n < 39420; n++) { const s = d.decode(Buffer.from(four(n), 'latin1')); if (s.length === 1 && s !== '�') gbFour.set(s.charCodeAt(0), four(n)); }
  }
  return gbFour.get(c);
};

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
export const sceneKey = png => createHash('sha256').update(Buffer.from(png,'base64')).digest('latin1').slice(0,8);
export const scriptHash = text => createHash('sha256').update(text).digest('hex');
export const answer = async (network, frame, o, owner = frame) => {
  switch (o.what) {
    case 'load': return network.loadForPage(frame, o, { control() {} });
    case 'compress': return { bytes: pack(o.format, Buffer.from(o.bytes, 'latin1')) };
    case 'decompress': return unpack(o.format, Buffer.from(o.bytes, 'latin1'), o.last);
    case 'crypto': return subtle(frame.page.context, o);
    case 'hash': return { hash: createHash('sha' + o.bits).update(o.text).digest('base64') };
    case 'intl': return intl(o);
    case 'editing': return { text: readFileSync(join(frame.page.browser.assets, 'editing.js'), 'utf8') };
    case 'font': return fontFor(o);
    case 'domain': return domainToASCII(o.text);
    case 'encoding': return encodingOf(o.label);
    case 'declared': return inMeta(o.text);
    case 'encode': return encodeAs(o.text, o.encoding);
    case 'decode': {
      // Each window and worker starts numbering decoders at one.
      const decoders = owner.decoders ??= new Map();
      const key = o.id;
      let d = o.id ? decoders.get(key) : null;
      try {
        d ??= decoderFor(o.encoding, !!o.fatal) ?? new TextDecoder(o.encoding, { fatal: !!o.fatal, ignoreBOM: true });
        const text = d.decode(Buffer.from(o.bytes, 'latin1'), { stream: !!o.stream });
        if (o.id) { if (o.stream) decoders.set(key, d); else decoders.delete(key); }
        return { text };
      } catch { decoders.delete(key); return { error: 'bad' }; }
    }
  }
  return null;
};
