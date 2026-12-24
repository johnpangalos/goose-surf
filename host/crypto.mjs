// The Web Crypto API of pages, done by the host's. A page knows its keys by
// number; the keys themselves stay here, with the browser context.
import { webcrypto } from 'node:crypto';

const isKey = v => v instanceof CryptoKey;
// What a page sends: {b} bytes as text, {z} bytes as base64, {k} a key, plain values and dictionaries.
const read = (keys, v) => {
  if (v === null || typeof v !== 'object') return v;
  if (Array.isArray(v)) return v.map(x => read(keys, x));
  if (typeof v.b === 'string') return new Uint8Array(Buffer.from(v.b, 'latin1'));
  if (typeof v.z === 'string') { const z = Buffer.from(v.z, 'base64'); return new Uint8Array(z.buffer, z.byteOffset, z.length); }
  if (typeof v.k === 'number') { const key = keys.get(v.k); if (!key) throw new DOMException('The key is gone', 'InvalidStateError'); return key; }
  if (v.j !== undefined) return v.j;
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, read(keys, x)]));
};
const show = (keys, v) => {
  if (v === null || typeof v !== 'object') return v;
  if (v instanceof ArrayBuffer || ArrayBuffer.isView(v)) return { b: Buffer.from(v.buffer ?? v, v.byteOffset ?? 0, v.byteLength).toString('latin1') };
  if (isKey(v)) {
    const k = keys.size + 1;
    keys.set(k, v);
    return { k, type: v.type, extractable: v.extractable, algorithm: show(keys, { ...v.algorithm }), usages: [...v.usages] };
  }
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, show(keys, x)]));
};
// Pure-JS KangarooTwelve (RFC 9861: KT128 / KT256) so customization strings
// longer than OpenSSL's 512-byte cap work identically across OpenSSL versions.
// Last 12 rounds of Keccak-f[1600] (rounds 12..23)
const KT_ROUNDS_LO = [0x8000808b,0x0000008b,0x00008089,0x00008003,0x00008002,0x00000080,0x0000800a,0x8000000a,0x80008081,0x00008080,0x80000001,0x80008008];
const KT_ROUNDS_HI = [0x00000000,0x80000000,0x80000000,0x80000000,0x80000000,0x80000000,0x00000000,0x80000000,0x80000000,0x80000000,0x00000000,0x80000000];
const KT_RHO = [0,1,62,28,27,36,44,6,55,20,3,10,43,25,39,41,45,15,21,8,18,2,61,56,14];
const KT_PI = [0,10,20,5,15,16,1,11,21,6,7,17,2,12,22,23,8,18,3,13,14,24,9,19,4];
const keccakP12 = (lo, hi) => {
  const cl = new Int32Array(5), ch = new Int32Array(5), bl = new Int32Array(25), bh = new Int32Array(25);
  for (let r = 0; r < 12; r++) {
    for (let x = 0; x < 5; x++) {
      cl[x] = lo[x] ^ lo[x + 5] ^ lo[x + 10] ^ lo[x + 15] ^ lo[x + 20];
      ch[x] = hi[x] ^ hi[x + 5] ^ hi[x + 10] ^ hi[x + 15] ^ hi[x + 20];
    }
    for (let x = 0; x < 5; x++) {
      const a = (x + 4) % 5, b = (x + 1) % 5;
      const dl = cl[a] ^ ((cl[b] << 1) | (ch[b] >>> 31));
      const dh = ch[a] ^ ((ch[b] << 1) | (cl[b] >>> 31));
      for (let y = 0; y < 25; y += 5) { lo[y + x] ^= dl; hi[y + x] ^= dh; }
    }
    for (let i = 0; i < 25; i++) {
      const s = KT_RHO[i], dst = KT_PI[i], l = lo[i], h = hi[i];
      if (s === 0) { bl[dst] = l; bh[dst] = h; }
      else if (s < 32) { bl[dst] = (l << s) | (h >>> (32 - s)); bh[dst] = (h << s) | (l >>> (32 - s)); }
      else { const k = s - 32; bl[dst] = (h << k) | (l >>> (32 - k)); bh[dst] = (l << k) | (h >>> (32 - k)); }
    }
    for (let y = 0; y < 25; y += 5) {
      for (let x = 0; x < 5; x++) {
        const i = y + x, n1 = y + ((x + 1) % 5), n2 = y + ((x + 2) % 5);
        lo[i] = bl[i] ^ (~bl[n1] & bl[n2]);
        hi[i] = bh[i] ^ (~bh[n1] & bh[n2]);
      }
    }
    lo[0] ^= KT_ROUNDS_LO[r];
    hi[0] ^= KT_ROUNDS_HI[r];
  }
};
const turboShake = (parts, rate, domain, outLen) => {
  const lo = new Int32Array(25), hi = new Int32Array(25);
  let pos = 0;
  const xorByte = b => {
    const lane = pos >> 3, off = (pos & 7) << 3;
    if (off < 32) lo[lane] ^= b << off;
    else hi[lane] ^= b << (off - 32);
    if (++pos === rate) { keccakP12(lo, hi); pos = 0; }
  };
  for (const part of parts) {
    for (let i = 0; i < part.length; i++) xorByte(part[i]);
  }
  const padLane = pos >> 3, padOff = (pos & 7) << 3;
  if (padOff < 32) lo[padLane] ^= domain << padOff;
  else hi[padLane] ^= domain << (padOff - 32);
  const endLane = (rate - 1) >> 3, endOff = ((rate - 1) & 7) << 3;
  if (endOff < 32) lo[endLane] ^= 0x80 << endOff;
  else hi[endLane] ^= 0x80 << (endOff - 32);
  keccakP12(lo, hi);
  const out = new Uint8Array(outLen);
  let o = 0;
  while (o < outLen) {
    const n = Math.min(rate, outLen - o);
    for (let i = 0; i < n; i++) {
      const lane = i >> 3, off = (i & 7) << 3;
      out[o + i] = ((off < 32 ? lo[lane] : hi[lane]) >>> (off & 31)) & 0xff;
    }
    o += n;
    if (o < outLen) keccakP12(lo, hi);
  }
  return out;
};
const ktRightEncode = x => {
  const bytes = [];
  let v = x;
  while (v > 0) { bytes.unshift(v & 0xff); v = Math.floor(v / 256); }
  bytes.push(bytes.length);
  return Uint8Array.from(bytes);
};
const kangarooTwelve = (bits, msg, custom, outBits) => {
  if (!Number.isInteger(outBits) || outBits < 0 || outBits % 8 !== 0) {
    throw new DOMException('Invalid outputLength', 'OperationError');
  }
  const rate = bits === 128 ? 168 : 136;
  const cvLen = bits === 128 ? 32 : 64;
  const outLen = outBits / 8;
  const encC = ktRightEncode(custom.length);
  const total = msg.length + custom.length + encC.length;
  if (total <= 8192) return turboShake([msg, custom, encC], rate, 0x07, outLen);
  const full = new Uint8Array(total);
  full.set(msg, 0);
  full.set(custom, msg.length);
  full.set(encC, msg.length + custom.length);
  const parts = [full.subarray(0, 8192), Uint8Array.of(3, 0, 0, 0, 0, 0, 0, 0)];
  let chunks = 0;
  for (let off = 8192; off < total; off += 8192) {
    parts.push(turboShake([full.subarray(off, Math.min(off + 8192, total))], rate, 0x0b, cvLen));
    chunks++;
  }
  parts.push(ktRightEncode(chunks), Uint8Array.of(0xff, 0xff));
  return turboShake(parts, rate, 0x06, outLen);
};
const METHODS = new Set(['encrypt', 'decrypt', 'sign', 'verify', 'digest', 'generateKey', 'deriveKey', 'deriveBits', 'importKey', 'exportKey', 'wrapKey', 'unwrapKey', 'encapsulateBits', 'encapsulateKey', 'decapsulateBits', 'decapsulateKey', 'getPublicKey']);
// Ask the installed provider about optional algorithms. Avoid probing
// unrelated experimental APIs when a page only uses standard algorithms.
export const cryptoCapabilities = (name, query) => {
  const api = webcrypto.subtle;
  if (query) {
    // Parameter-dependent queries use the provider's own normalizer.
    // No context or key handles are available on this path.
    try {
      const {operation, algorithm, extra} = read(new Map(), query);
      return {supported: METHODS.has(operation) && typeof api[operation] === 'function' &&
        api.constructor.supports?.(operation, algorithm, extra) === true};
    } catch { return {supported:false}; }
  }
  let available = true;
  try {
    if (/^(ML-DSA-|ML-KEM-|MLKEM|CHACHA20-)/.test(name))
      available = api.constructor.supports?.('generateKey', name) === true;
    else if (name.startsWith('SHA3-'))
      available = api.constructor.supports?.('digest', name) === true;
  } catch { available = false; }
  return { methods: available ? [...METHODS].filter(op => typeof api[op] === 'function') : [] };
};
export const subtle = async (context, { method, args }) => {
  const keys = context.keys ??= new Map();
  try {
    if (!METHODS.has(method)) throw new TypeError('no such method');
    if (typeof webcrypto.subtle[method] !== 'function')
      return { error: 'NotSupportedError', message: 'Unsupported Web Crypto operation' };
    const parsed = read(keys, args);
    if (method === 'digest' && parsed[0] && typeof parsed[0] === 'object') {
      const name = String(parsed[0].name || '').toUpperCase();
      if ((name === 'KT128' || name === 'KT256') && parsed[0].customization && parsed[0].customization.length > 512) {
        const out = kangarooTwelve(name === 'KT128' ? 128 : 256, parsed[1], parsed[0].customization, parsed[0].outputLength);
        return { value: show(keys, out) };
      }
    }
    const value = await webcrypto.subtle[method](...parsed);
    return { value: method === 'exportKey' && !(value instanceof ArrayBuffer) ? { j: value } : show(keys, value) };
  } catch (e) {
    return { error: e instanceof DOMException ? e.name : e instanceof TypeError ? 'TypeError' : 'OperationError', message: String(e.message) };
  }
};
