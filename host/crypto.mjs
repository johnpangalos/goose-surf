// The Web Crypto API of pages, done by the host's. A page knows its keys by
// number; the keys themselves stay here, with the browser context.
import { webcrypto } from 'node:crypto';

const isKey = v => v instanceof CryptoKey;
// What a page sends: {b} bytes as text, {k} a key, plain values and dictionaries.
const read = (keys, v) => {
  if (v === null || typeof v !== 'object') return v;
  if (Array.isArray(v)) return v.map(x => read(keys, x));
  if (typeof v.b === 'string') return new Uint8Array(Buffer.from(v.b, 'latin1'));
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
const METHODS = new Set(['encrypt', 'decrypt', 'sign', 'verify', 'digest', 'generateKey', 'deriveKey', 'deriveBits', 'importKey', 'exportKey', 'wrapKey', 'unwrapKey', 'encapsulateBits', 'encapsulateKey', 'decapsulateBits', 'decapsulateKey', 'getPublicKey']);
export const subtle = async (context, { method, args }) => {
  const keys = context.keys ??= new Map();
  try {
    if (!METHODS.has(method)) throw new TypeError('no such method');
    const value = await webcrypto.subtle[method](...read(keys, args));
    return { value: method === 'exportKey' && !(value instanceof ArrayBuffer) ? { j: value } : show(keys, value) };
  } catch (e) {
    return { error: e instanceof DOMException ? e.name : e instanceof TypeError ? 'TypeError' : 'OperationError', message: String(e.message) };
  }
};
