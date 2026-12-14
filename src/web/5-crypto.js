// -------------------------------------------------------------- crypto
// Keys and what is done with them are the host's (host/crypto.mjs).
const KEY = $.symbol('crypto key');
class Crypto {
  constructor() { illegal(); }
  getRandomValues(array) {
    if (this !== theCrypto) throw new TypeError('Illegal invocation');
    need(1, arguments, "'getRandomValues' on 'Crypto'");
    if (!G.ArrayBuffer.isView(array)) throw new TypeError("Failed to execute 'getRandomValues' on 'Crypto': parameter 1 is not of type 'ArrayBufferView'.");
    if (!/^(Int8|Uint8|Uint8Clamped|Int16|Uint16|Int32|Uint32|BigInt64|BigUint64)Array$/.test(array[Symbol.toStringTag])) fail('TypeMismatchError', `Failed to execute 'getRandomValues' on 'Crypto': The provided ArrayBufferView is of type '${array[Symbol.toStringTag] || 'DataView'}', which is not an integer array type.`);
    if (array.byteLength > 65536) fail('QuotaExceededError', `Failed to execute 'getRandomValues' on 'Crypto': The ArrayBufferView's byte length (${array.byteLength}) exceeds the number of bytes of entropy available via this API (65536).`);
    $.randomBytes(array.buffer, array.byteOffset, array.byteLength);
    return array;
  }
  get subtle() { if (this !== theCrypto) throw new TypeError('Illegal invocation'); return theSubtle; }
  randomUUID() {
    if (this !== theCrypto) throw new TypeError('Illegal invocation');
    const b = new Uint8Array($.randomBytes(new ArrayBuffer(16), 0, 16));
    b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
    const s = Array.from(b, x => (x + 256).toString(16).slice(1)).join('');
    return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20)}`;
  }
}
tag(Crypto, 'Crypto');
const keyOf = t => { if (!t || !t[KEY]) throw new TypeError('Illegal invocation'); return t[KEY]; };
class CryptoKey {
  constructor() { illegal(); }
  get type() { return keyOf(this).type; }
  get extractable() { return keyOf(this).extractable; }
  get algorithm() { return keyOf(this).algorithm; }
  get usages() { return keyOf(this).usages; }
}
tag(CryptoKey, 'CryptoKey');
const plainBytes = v => { if (v === null || typeof v !== 'object') return v; if (typeof v.b === 'string') return new G.Uint8Array(bufferFrom(v.b)); const o = {}; for (const k in v) o[k] = plainBytes(v[k]); return o; };
const bufferFrom = s => { const b = new G.ArrayBuffer(s.length); $.unlatin1(s, b); return b; };
const newKey = k => { const key = Object.create(CryptoKey.prototype); hide(key, KEY, { id: k.k, type: k.type, extractable: k.extractable, algorithm: plainBytes(k.algorithm), usages: k.usages, wire: k }); return key; };
CLONES.CryptoKey = [v => v[KEY].wire, k => newKey(k)];
const ALGORITHM_PARTS = ['hash', 'length', 'iv', 'counter', 'tagLength', 'additionalData', 'associatedData', 'label', 'public', 'salt', 'saltLength', 'info', 'iterations', 'namedCurve', 'modulusLength', 'publicExponent', 'context', 'outputLength', 'functionName', 'customization', 'domainSeparation', 'nonce', 'parallelism', 'memory', 'passes', 'version', 'secretValue'];
const algorithmFor = a => {
  if (a === null || (typeof a !== 'object' && typeof a !== 'function')) return a === undefined ? fail('NotSupportedError', 'Algorithm: Unrecognized name') : str(a);
  const name = a.name;
  if (name === undefined) throw new TypeError("Algorithm: name: Missing or not a string");
  const o = { name: str(name) };
  for (const k of ALGORITHM_PARTS) { const v = a[k]; if (v !== undefined) o[k] = part(v, k); }
  return o;
};
const part = (v, k) => {
  if (v !== null && typeof v === 'object') {
    if (v[KEY]) return { k: v[KEY].id };
    const b = bytesOf(v);
    if (b !== null) return { b };
    if (k === 'hash') return algorithmFor(v);
    return {};
  }
  return typeof v === 'bigint' || typeof v === 'symbol' ? str(v) : v;
};
const keyFor = v => { if (!v || !v[KEY]) throw new TypeError("parameter is not of type 'CryptoKey'."); return { k: v[KEY].id }; };
// Bytes are copied once everything else has been read.
const bytesFor = v => { if (v === null || typeof v !== 'object' || !(isBuffer(v) || G.ArrayBuffer.isView(v))) throw new TypeError("The provided value is not of type '(ArrayBuffer or ArrayBufferView)'."); return () => ({ b: bytesOf(v) }); };
const lengthFor = v => { if (v === undefined || v === null) return null; v = Math.trunc(Number(v)); if (!(v >= 0 && v <= 4294967295)) throw new TypeError("Value is outside the 'unsigned long' value range."); return v; };
const usagesFor = v => { if (v === null || typeof v !== 'object' || typeof v[Symbol.iterator] !== 'function') throw new TypeError('The provided value cannot be converted to a sequence.'); return [...v].map(u => { u = str(u); if (!/^(encrypt|decrypt|sign|verify|deriveKey|deriveBits|wrapKey|unwrapKey|encapsulateKey|encapsulateBits|decapsulateKey|decapsulateBits)$/.test(u)) throw new TypeError(`The provided value '${u}' is not a valid enum value of type KeyUsage.`); return u; }); };
const formatFor = v => { v = str(v); if (!/^(raw|pkcs8|spki|jwk|raw-public|raw-private|raw-seed|raw-secret)$/.test(v)) throw new TypeError(`The provided value '${v}' is not a valid enum value of type KeyFormat.`); return v; };
const dataFor = (format, v) => {
  if (format !== 'jwk') return bytesFor(v);
  if (v === null || typeof v !== 'object' || bytesOf(v) !== null) throw new TypeError('Key data must be an object for JWK import');
  return { j: JSON.parse(JSON.stringify(v)) };
};
const SUBTLE = {
  encrypt: [algorithmFor, keyFor, bytesFor], decrypt: [algorithmFor, keyFor, bytesFor], sign: [algorithmFor, keyFor, bytesFor], verify: [algorithmFor, keyFor, bytesFor, bytesFor], digest: [algorithmFor, bytesFor],
  generateKey: [algorithmFor, v => !!v, usagesFor], deriveKey: [algorithmFor, keyFor, algorithmFor, v => !!v, usagesFor], deriveBits: [algorithmFor, keyFor, lengthFor],
  importKey: [formatFor, (v, l) => dataFor(str(l[0]), v), algorithmFor, v => !!v, usagesFor], exportKey: [formatFor, keyFor], wrapKey: [formatFor, keyFor, keyFor, algorithmFor], unwrapKey: [formatFor, bytesFor, keyFor, algorithmFor, algorithmFor, v => !!v, usagesFor],
  encapsulateBits: [algorithmFor, keyFor], encapsulateKey: [algorithmFor, keyFor, algorithmFor, v => !!v, usagesFor],
  decapsulateBits: [algorithmFor, keyFor, bytesFor], decapsulateKey: [algorithmFor, keyFor, bytesFor, algorithmFor, v => !!v, usagesFor],
  getPublicKey: [keyFor, usagesFor],
};
const cryptoResult = v => {
  if (v === null || typeof v !== 'object') return v;
  if (typeof v.b === 'string') return bufferFrom(v.b);
  if (v.k !== undefined) return newKey(v);
  if (v.j !== undefined) return v.j;
  if ('sharedKey' in v && 'ciphertext' in v) return { sharedKey: cryptoResult(v.sharedKey), ciphertext: cryptoResult(v.ciphertext) };
  return { publicKey: newKey(v.publicKey), privateKey: newKey(v.privateKey) };
};
class SubtleCrypto { constructor() { illegal(); } }
for (const [name, kinds] of Object.entries(SUBTLE)) {
  const least = name === 'deriveBits' ? 2 : kinds.length;
  const f = { [name](...l) {
    try {
      if (this !== theSubtle) throw new TypeError('Illegal invocation');
      if (l.length < least) throw new TypeError(`Failed to execute '${name}' on 'SubtleCrypto': ${least} arguments required, but only ${l.length} present.`);
      const args = kinds.map((k, i) => k(l[i], l)).map(v => (typeof v === 'function' ? v() : v));
      if (K.left) return new Promise(() => {});
      return K.hostAsk('crypto', { method: name, args }).then(r => {
        if (r.error) throw r.error === 'TypeError' ? new TypeError(r.message) : makeError(r.error, r.message);
        return cryptoResult(r.value);
      });
    } catch (e) { return Promise.reject(e); }
  } }[name];
  Object.defineProperty(f, 'length', { value: least, configurable: true });
  Object.defineProperty(SubtleCrypto.prototype, name, { value: f, writable: true, enumerable: true, configurable: true });
}
tag(SubtleCrypto, 'SubtleCrypto');
const theSubtle = Object.create(SubtleCrypto.prototype), theCrypto = Object.create(Crypto.prototype);
K.crypto = theCrypto;
Object.defineProperty(G, 'crypto', Object.getOwnPropertyDescriptor({
  get crypto() { if (this !== undefined && this !== null && this !== G) throw new TypeError('Illegal invocation'); return theCrypto; }
}, 'crypto'));
// Only documents from a safe origin have all of it.
K.insecure = () => { for (const k of ['CryptoKey', 'SubtleCrypto']) delete G[k]; for (const k of ['subtle', 'randomUUID']) delete Crypto.prototype[k]; };
