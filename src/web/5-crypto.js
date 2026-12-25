// -------------------------------------------------------------- crypto
// Keys and what is done with them are the host's (host/crypto.mjs).
const KEY = $.symbol('crypto key');
class Crypto {
  constructor() { illegal(); }
  getRandomValues(array) {
    if (this !== theCrypto && !K.cryptoReceivers.has(this)) throw new TypeError('Illegal invocation');
    need(1, arguments, "'getRandomValues' on 'Crypto'");
    if (!G.ArrayBuffer.isView(array)) throw new TypeError("Failed to execute 'getRandomValues' on 'Crypto': parameter 1 is not of type 'ArrayBufferView'.");
    if (!/^(Int8|Uint8|Uint8Clamped|Int16|Uint16|Int32|Uint32|BigInt64|BigUint64)Array$/.test(array[Symbol.toStringTag])) fail('TypeMismatchError', `Failed to execute 'getRandomValues' on 'Crypto': The provided ArrayBufferView is of type '${array[Symbol.toStringTag] || 'DataView'}', which is not an integer array type.`);
    if (array.byteLength > 65536) fail('QuotaExceededError', `Failed to execute 'getRandomValues' on 'Crypto': The ArrayBufferView's byte length (${array.byteLength}) exceeds the number of bytes of entropy available via this API (65536).`);
    $.randomBytes(array.buffer, array.byteOffset, array.byteLength);
    return array;
  }
  get subtle() { if (this !== theCrypto && !K.cryptoReceivers.has(this)) throw new TypeError('Illegal invocation'); return this === theCrypto ? theSubtle : K.cryptoReceivers.get(this); }
  randomUUID() {
    if (this !== theCrypto && !K.cryptoReceivers.has(this)) throw new TypeError('Illegal invocation');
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
CLONES.CryptoKey = [v => v[KEY].wire, k => {
  if (!cryptoKeyExposed) fail('DataCloneError', 'CryptoKey is unavailable in this context.');
  return newKey(k);
}];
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
// Data to digest can be large. As base64 it needs no escapes on its way.
const plainBase64 = G.btoa;
const messageFor = v => { const bytes = bytesFor(v); return () => ({ z: plainBase64(bytes().b) }); };
const lengthFor = v => { if (v === undefined || v === null) return null; v = Math.trunc(Number(v)); if (!(v >= 0 && v <= 4294967295)) throw new TypeError("Value is outside the 'unsigned long' value range."); return v; };
const usagesFor = v => { if (v === null || typeof v !== 'object' || typeof v[Symbol.iterator] !== 'function') throw new TypeError('The provided value cannot be converted to a sequence.'); return [...v].map(u => { u = str(u); if (!/^(encrypt|decrypt|sign|verify|deriveKey|deriveBits|wrapKey|unwrapKey|encapsulateKey|encapsulateBits|decapsulateKey|decapsulateBits)$/.test(u)) throw new TypeError(`The provided value '${u}' is not a valid enum value of type KeyUsage.`); return u; }); };
const formatFor = v => { v = str(v); if (!/^(raw|pkcs8|spki|jwk|raw-public|raw-private|raw-seed|raw-secret)$/.test(v)) throw new TypeError(`The provided value '${v}' is not a valid enum value of type KeyFormat.`); return v; };
const dataFor = (format, v) => {
  if (format !== 'jwk') return bytesFor(v);
  if (v === null || typeof v !== 'object' || bytesOf(v) !== null) throw new TypeError('Key data must be an object for JWK import');
  return { j: JSON.parse(JSON.stringify(v)) };
};
const SUBTLE = {
  encrypt: [algorithmFor, keyFor, bytesFor], decrypt: [algorithmFor, keyFor, bytesFor], sign: [algorithmFor, keyFor, bytesFor], verify: [algorithmFor, keyFor, bytesFor, bytesFor], digest: [algorithmFor, messageFor],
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
// Cache only names recognized by the tables below. Native availability
// depends on one optional module, Node availability on each algorithm.
const cryptoSupport = new Map();
const cryptoHost = name => {
  let profile = cryptoSupport.get(null) || cryptoSupport.get(name);
  if (!profile) {
    profile = K.ask('cryptoCapabilities', { name });
    cryptoSupport.set(profile.native ? null : name, profile);
  }
  return profile;
};
const nativeSecret = name => ['AES-CBC', 'AES-CTR', 'AES-GCM', 'HMAC'].includes(name);
const hostSupportsCrypto = (host, op, name) => {
  if (!host.native) return !!host.methods?.includes(op);
  if (op === 'digest') return /^SHA-(1|256|384|512)$/.test(name);
  if (!host.keys) return false;
  if (name === 'HKDF' || name === 'PBKDF2') return true;
  if (['ECDSA', 'ECDH', 'ED25519', 'X25519', 'RSASSA-PKCS1-V1_5', 'RSA-PSS'].includes(name)) return op !== 'getPublicKey';
  if (name === 'RSA-OAEP') return /^(generateKey|importKey|exportKey|encrypt|decrypt|wrapKey|unwrapKey)$/.test(op);
  return nativeSecret(name) && (name !== 'HMAC' || !/wrapKey$/i.test(op));
};
class SubtleCrypto {
  constructor() { illegal(); }
  static supports(operation, algorithm, extra) {
    need(2, arguments, "'supports' on 'SubtleCrypto'");
    const op = str(operation);
    if (!/^(encrypt|decrypt|sign|verify|digest|generateKey|deriveKey|deriveBits|importKey|exportKey|wrapKey|unwrapKey|encapsulateKey|encapsulateBits|decapsulateKey|decapsulateBits|getPublicKey)$/.test(op)) return false;
    const isBuf = v => v !== null && typeof v === 'object' && (isBuffer(v) || G.ArrayBuffer.isView(v));
    const bufLen = v => { const b = bytesOf(v); return b === null ? -1 : b.length; };
    const norm = a => {
      if (a === null || a === undefined) return null;
      if (typeof a === 'object' || typeof a === 'function') {
        if (a.name === undefined) return null;
        return { name: str(a.name).toUpperCase(), obj: a };
      }
      return { name: str(a).toUpperCase(), obj: null };
    };
    const HASH_BITS = { 'SHA-1': 160, 'SHA-256': 256, 'SHA-384': 384, 'SHA-512': 512 };
    const HASH_BLOCK = { 'SHA-1': 512, 'SHA-256': 512, 'SHA-384': 1024, 'SHA-512': 1024 };
    const CURVE_BITS = { 'P-256': 256, 'P-384': 384, 'P-521': 528 };
    const parseHash = h => { const n = norm(h); return n && HASH_BITS[n.name] ? n.name : null; };
    const checkRsaExp = (exp, modBits) => {
      if (!isBuf(exp)) return false;
      const u = new G.Uint8Array(exp.buffer ?? exp, exp.byteOffset ?? 0, exp.byteLength);
      let s = 0; while (s < u.length && u[s] === 0) s++;
      if (s === u.length) return false;
      const last = u[u.length - 1];
      if ((last & 1) === 0) return false;
      const len = u.length - s;
      if (len === 1 && u[s] < 3) return false;
      const hi = u[s], bits = (len - 1) * 8 + (32 - Math.clz32(hi));
      if (bits > modBits) return false;
      if (bits === modBits) {
        const rem = modBits - (len - 1) * 8;
        const mask = rem === 8 ? 0xff : (1 << rem) - 1;
        if (hi === mask) {
          let allOnes = true;
          for (let i = s + 1; i < u.length; i++) if (u[i] !== 0xff) { allOnes = false; break; }
          if (allOnes) return false;
        }
      }
      return true;
    };
    const OPS = {
      'RSASSA-PKCS1-V1_5': ['generateKey', 'importKey', 'exportKey', 'sign', 'verify', 'getPublicKey'],
      'RSA-PSS': ['generateKey', 'importKey', 'exportKey', 'sign', 'verify', 'getPublicKey'],
      'RSA-OAEP': ['generateKey', 'importKey', 'exportKey', 'encrypt', 'decrypt', 'wrapKey', 'unwrapKey', 'getPublicKey'],
      ECDSA: ['generateKey', 'importKey', 'exportKey', 'sign', 'verify', 'getPublicKey'],
      ECDH: ['generateKey', 'importKey', 'exportKey', 'deriveBits', 'deriveKey', 'getPublicKey'],
      ED25519: ['generateKey', 'importKey', 'exportKey', 'sign', 'verify', 'getPublicKey'],
      X25519: ['generateKey', 'importKey', 'exportKey', 'deriveBits', 'deriveKey', 'getPublicKey'],
      'AES-CBC': ['generateKey', 'importKey', 'exportKey', 'encrypt', 'decrypt', 'wrapKey', 'unwrapKey'],
      'AES-CTR': ['generateKey', 'importKey', 'exportKey', 'encrypt', 'decrypt', 'wrapKey', 'unwrapKey'],
      'AES-GCM': ['generateKey', 'importKey', 'exportKey', 'encrypt', 'decrypt', 'wrapKey', 'unwrapKey'],
      'AES-KW': ['generateKey', 'importKey', 'exportKey', 'wrapKey', 'unwrapKey'],
      HMAC: ['generateKey', 'importKey', 'exportKey', 'sign', 'verify'],
      'SHA-1': ['digest'], 'SHA-256': ['digest'], 'SHA-384': ['digest'], 'SHA-512': ['digest'],
      'SHA3-256': ['digest'], 'SHA3-384': ['digest'], 'SHA3-512': ['digest'],
      CSHAKE128: ['digest'], CSHAKE256: ['digest'], TURBOSHAKE128: ['digest'], TURBOSHAKE256: ['digest'],
      KT128: ['digest'], KT256: ['digest'],
      KMAC128: ['generateKey', 'importKey', 'exportKey', 'sign', 'verify'],
      KMAC256: ['generateKey', 'importKey', 'exportKey', 'sign', 'verify'],
      ARGON2D: ['importKey', 'deriveBits', 'deriveKey'],
      ARGON2I: ['importKey', 'deriveBits', 'deriveKey'],
      ARGON2ID: ['importKey', 'deriveBits', 'deriveKey'],
      HKDF: ['importKey', 'deriveBits', 'deriveKey'],
      PBKDF2: ['importKey', 'deriveBits', 'deriveKey'],
      'ML-DSA-44': ['generateKey', 'importKey', 'exportKey', 'sign', 'verify', 'getPublicKey'],
      'ML-DSA-65': ['generateKey', 'importKey', 'exportKey', 'sign', 'verify', 'getPublicKey'],
      'ML-DSA-87': ['generateKey', 'importKey', 'exportKey', 'sign', 'verify', 'getPublicKey'],
      'ML-KEM-512': ['generateKey', 'importKey', 'exportKey', 'encapsulateKey', 'encapsulateBits', 'decapsulateKey', 'decapsulateBits', 'getPublicKey'],
      'ML-KEM-768': ['generateKey', 'importKey', 'exportKey', 'encapsulateKey', 'encapsulateBits', 'decapsulateKey', 'decapsulateBits', 'getPublicKey'],
      'ML-KEM-1024': ['generateKey', 'importKey', 'exportKey', 'encapsulateKey', 'encapsulateBits', 'decapsulateKey', 'decapsulateBits', 'getPublicKey'],
      'MLKEM768-P256': ['generateKey', 'importKey', 'exportKey', 'encapsulateKey', 'encapsulateBits', 'decapsulateKey', 'decapsulateBits', 'getPublicKey'],
      'MLKEM768-X25519': ['generateKey', 'importKey', 'exportKey', 'encapsulateKey', 'encapsulateBits', 'decapsulateKey', 'decapsulateBits', 'getPublicKey'],
      'MLKEM1024-P384': ['generateKey', 'importKey', 'exportKey', 'encapsulateKey', 'encapsulateBits', 'decapsulateKey', 'decapsulateBits', 'getPublicKey'],
      'CHACHA20-POLY1305': ['generateKey', 'importKey', 'exportKey', 'encrypt', 'decrypt', 'wrapKey', 'unwrapKey'],
    };
    const RAW_SECRET = new Set(['AES-CBC', 'AES-CTR', 'AES-GCM', 'AES-KW', 'CHACHA20-POLY1305', 'HMAC', 'HKDF', 'PBKDF2']);
    const check = (operationName, algVal, ext) => {
      const parsed = norm(algVal);
      if (!parsed) return false;
      const { name, obj } = parsed;
      const allowed = OPS[name];
      if (!allowed || !allowed.includes(operationName)) return false;
      // These optional dictionaries depend on the installed provider.
      // A probe for one output length cannot be cached for all requests.
      if (/^(CSHAKE|TURBOSHAKE|KT|KMAC|ARGON2)/.test(name)) {
        const fields = {
          digest:['outputLength','domainSeparation','functionName','customization'],
          generateKey:['length'], importKey:['length'],
          sign:['outputLength','customization'], verify:['outputLength','customization'],
          deriveBits:['nonce','parallelism','memory','passes','version'],
          deriveKey:['nonce','parallelism','memory','passes','version'],
        };
        const algorithm = {name};
        for (const field of fields[operationName] || []) {
          const value = obj?.[field];
          if (value === undefined) continue;
          if (['nonce','customization','functionName'].includes(field)) {
            if (!isBuf(value)) return false;
            algorithm[field] = {b:bytesOf(value)};
          } else algorithm[field] = Number(value);
        }
        // Optional secret and associated data need only a type check.
        // Never send their bytes or a key to a capability query.
        let extra;
        if (operationName === 'deriveKey' || operationName === 'deriveBits') {
          for (const field of ['secretValue','associatedData']) {
            const value = obj?.[field];
            if (value !== undefined && !isBuf(value)) return false;
          }
          if (operationName === 'deriveKey') {
            const dst = norm(ext);
            if (!dst || !RAW_SECRET.has(dst.name)) return false;
            extra = {name:dst.name, hash:norm(dst.obj?.hash)?.name};
            if (dst.obj?.length !== undefined) extra.length = Number(dst.obj.length);
          } else if (ext !== undefined && ext !== null) extra = Number(ext);
        }
        return K.ask('cryptoCapabilities', {query:{operation:operationName, algorithm, extra}}).supported === true;
      }
      const host = cryptoHost(name);
      if (!hostSupportsCrypto(host, operationName, name)) return false;
      if (host.native && name === 'HMAC' && obj?.length !== undefined) {
        const bits = Number(obj.length);
        if (bits > 524288 || bits % 8) return false;
      }
      const isRsa = name === 'RSASSA-PKCS1-V1_5' || name === 'RSA-PSS' || name === 'RSA-OAEP';
      const isAes = name === 'AES-CBC' || name === 'AES-CTR' || name === 'AES-GCM' || name === 'AES-KW';
      const isMlDsa = name === 'ML-DSA-44' || name === 'ML-DSA-65' || name === 'ML-DSA-87';
      const isKem = name.startsWith('ML-KEM-') || name.startsWith('MLKEM');
      if (operationName === 'generateKey') {
        if (isRsa) {
          if (!obj) return false;
          const ml = Number(obj.modulusLength);
          if (!Number.isInteger(ml) || ml < 4 || !parseHash(obj.hash) || !checkRsaExp(obj.publicExponent, ml)) return false;
          // The native host makes only the usual sizes and exponents.
          if (host.native && (ml < 512 || ml > 16384 || ml % 8 || !['\x03', '\x01\x00\x01'].includes(bytesOf(obj.publicExponent).replace(/^\0+/, '')))) return false;
        } else if (name === 'ECDSA' || name === 'ECDH') {
          if (!obj || !CURVE_BITS[str(obj.namedCurve ?? '')]) return false;
        } else if (isAes) {
          if (!obj || ![128, 192, 256].includes(Number(obj.length))) return false;
        } else if (name === 'HMAC') {
          if (!obj || !parseHash(obj.hash)) return false;
          if (obj.length !== undefined) { const l = Number(obj.length); if (!Number.isInteger(l) || l <= 0) return false; }
        }
        return true;
      }
      if (operationName === 'importKey') {
        if (isRsa) return !!obj && !!parseHash(obj.hash);
        if (name === 'ECDSA' || name === 'ECDH') return !!obj && !!CURVE_BITS[str(obj.namedCurve ?? '')];
        if (name === 'HMAC') {
          if (!obj || !parseHash(obj.hash)) return false;
          if (obj.length !== undefined) { const l = Number(obj.length); if (!Number.isInteger(l) || l <= 0) return false; }
        }
        return true;
      }
      if (operationName === 'encrypt' || operationName === 'decrypt') {
        if (name === 'RSA-OAEP') return obj?.label === undefined || isBuf(obj.label);
        if (name === 'AES-CBC') return !!obj && isBuf(obj.iv) && bufLen(obj.iv) === 16;
        if (name === 'AES-CTR') {
          if (!obj || !isBuf(obj.counter) || bufLen(obj.counter) !== 16) return false;
          const l = Number(obj.length);
          return Number.isInteger(l) && l >= 1 && l <= 128;
        }
        if (name === 'AES-GCM') {
          if (!obj || !isBuf(obj.iv) || bufLen(obj.iv) < (host.native ? 12 : 1)) return false;
          if (obj.tagLength !== undefined && ![32, 64, 96, 104, 112, 120, 128].includes(Number(obj.tagLength))) return false;
          return true;
        }
        if (name === 'CHACHA20-POLY1305') {
          if (!obj || !isBuf(obj.iv) || bufLen(obj.iv) !== 12) return false;
          if (obj.tagLength !== undefined && Number(obj.tagLength) !== 128) return false;
          return true;
        }
        return true;
      }
      if (operationName === 'sign' || operationName === 'verify') {
        if (name === 'RSA-PSS') {
          if (!obj) return false;
          const sl = Number(obj.saltLength);
          return Number.isInteger(sl) && sl >= 0;
        }
        if (name === 'ECDSA') return !!obj && !!parseHash(obj.hash);
        if (isMlDsa && obj && obj.context !== undefined) return isBuf(obj.context) && bufLen(obj.context) <= 255;
        return true;
      }
      if (operationName === 'deriveBits') {
        let len = ext === undefined ? null : ext;
        if (len !== null) {
          len = Number(len);
          if (!Number.isInteger(len) || len < 0 || len > 4294967295) return false;
        }
        if (name === 'ECDH' || name === 'X25519') {
          if (!obj || !obj.public || !obj.public[KEY]) return false;
          const pk = obj.public[KEY];
          if (pk.type !== 'public' || str(pk.algorithm?.name).toUpperCase() !== name) return false;
          const maxBits = name === 'X25519' ? 256 : CURVE_BITS[str(pk.algorithm?.namedCurve ?? '')];
          if (!maxBits) return false;
          return len === null || len <= maxBits;
        }
        if (name === 'HKDF') {
          if (!obj || len === null || len % 8 !== 0 || (host.native && !len)) return false;
          const h = parseHash(obj.hash);
          if (!h || !isBuf(obj.salt) || !isBuf(obj.info)) return false;
          return len <= 255 * HASH_BITS[h];
        }
        if (name === 'PBKDF2') {
          if (!obj || len === null || len % 8 !== 0) return false;
          if (!parseHash(obj.hash) || !isBuf(obj.salt)) return false;
          const it = Number(obj.iterations);
          return Number.isInteger(it) && it > 0 && !(host.native && (it > 2147483647 || len > 1 << 27));
        }
        return false;
      }
      if (operationName === 'deriveKey') {
        const dst = norm(ext);
        if (!dst || !RAW_SECRET.has(dst.name) || !hostSupportsCrypto(cryptoHost(dst.name), 'importKey', dst.name)) return false;
        if (host.native && !nativeSecret(dst.name) && dst.name !== 'HKDF' && dst.name !== 'PBKDF2') return false;
        let bits = null;
        if (dst.name === 'AES-CBC' || dst.name === 'AES-CTR' || dst.name === 'AES-GCM' || dst.name === 'AES-KW') {
          if (!dst.obj || ![128, 192, 256].includes(Number(dst.obj.length))) return false;
          bits = Number(dst.obj.length);
        } else if (dst.name === 'CHACHA20-POLY1305') {
          bits = 256;
        } else if (dst.name === 'HMAC') {
          if (!dst.obj) return false;
          const h = parseHash(dst.obj.hash);
          if (!h) return false;
          bits = dst.obj.length !== undefined ? Number(dst.obj.length) : HASH_BLOCK[h];
          if (!Number.isInteger(bits) || bits <= 0 || (host.native && (bits % 8 || bits > 524288))) return false;
        }
        return check('deriveBits', algVal, bits);
      }
      if (operationName === 'wrapKey' || operationName === 'unwrapKey') {
        if (ext !== undefined && ext !== null) {
          const targetOp = operationName === 'wrapKey' ? 'exportKey' : 'importKey';
          if (!check(targetOp, ext, null)) return false;
        }
        return true;
      }
      if (operationName === 'encapsulateKey' || operationName === 'decapsulateKey') {
        if (!isKem) return false;
        const dst = norm(ext);
        if (!dst || !RAW_SECRET.has(dst.name)) return false;
        const sharedBits = 256;
        if (dst.name === 'AES-CBC' || dst.name === 'AES-CTR' || dst.name === 'AES-GCM' || dst.name === 'AES-KW') {
          return !dst.obj || dst.obj.length === undefined || Number(dst.obj.length) === sharedBits;
        }
        if (dst.name === 'HMAC') {
          if (!dst.obj || !parseHash(dst.obj.hash)) return false;
          if (dst.obj.length !== undefined && Number(dst.obj.length) !== sharedBits) return false;
          return true;
        }
        return true;
      }
      return true;
    };
    return check(op, algorithm, extra);
  }
}
Object.defineProperty(SubtleCrypto.supports, 'length', { value: 2, configurable: true });
Object.defineProperty(SubtleCrypto, 'supports', { enumerable: true });
for (const [name, kinds] of Object.entries(SUBTLE)) {
  const least = name === 'deriveBits' ? 2 : kinds.length;
  const f = { [name](...l) {
    try {
      if (!K.subtleReceivers.has(this)) throw new TypeError('Illegal invocation');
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
K.shareCrypto = (receivers, subtles) => {
  K.cryptoReceivers = receivers;
  K.subtleReceivers = subtles;
  receivers.set(theCrypto, theSubtle);
  subtles.add(theSubtle);
};
K.shareCrypto(new WeakMap(), new WeakSet());
Object.defineProperty(G, 'crypto', Object.getOwnPropertyDescriptor({
  get crypto() { if (this !== undefined && this !== null && this !== G) throw new TypeError('Illegal invocation'); return theCrypto; }
}, 'crypto'));
// Only documents from a safe origin have all of it.
let cryptoKeyExposed = true;
K.insecure = () => { cryptoKeyExposed = false; for (const k of ['CryptoKey', 'SubtleCrypto', 'FetchLaterResult', 'fetchLater']) delete G[k]; for (const k of ['subtle', 'randomUUID']) delete Crypto.prototype[k]; };
