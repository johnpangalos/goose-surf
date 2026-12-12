// The page receives a handle and public metadata. The host checks usages
// against the original key on every operation, including after cloning.
function nativeKeyOperation(context, {method, args}) {
  const fail = (error, message) => ({error, message});
  const unsupported = fail('NotSupportedError', 'Unsupported native Web Crypto operation');
  const operation = fail('OperationError', 'Operation failed');
  const nameOf = a => String(typeof a === 'string' ? a : a?.name).toUpperCase();
  const run = params => bridge(26, 0, JSON.stringify({method, ...params}));
  if (!bridge(26)) return unsupported;
  const jwkAlgorithm = alg => alg.name === 'HMAC' ? 'HS' + alg.hash.name.slice(4) :
    'A' + alg.length + alg.name.slice(4);
  const keys = context.keys ??= new Map();
  if (method === 'generateKey' || method === 'importKey') {
    const importing = method === 'importKey';
    if (importing && !['raw','jwk'].includes(args[0])) return unsupported;
    const [alg, extractable, usages] = importing ? args.slice(2) : args;
    const name = nameOf(alg);
    if (importing && name === 'HKDF') {
      if (args[0] !== 'raw') return unsupported;
      if (extractable || !usages.length || usages.some(u => !['deriveBits','deriveKey'].includes(u)))
        return fail('SyntaxError','HKDF requires a non-extractable derivation key');
      const k = keys.size + 1, algorithm = {name};
      keys.set(k, {bytes:btoa(args[1].b), usages, algorithm, extractable});
      return {value:{k, type:'secret', algorithm, usages, extractable}};
    }
    if (!['AES-GCM','AES-CBC','AES-CTR','HMAC'].includes(name)) return unsupported;
    const allowed = name === 'HMAC' ? ['sign','verify'] : ['encrypt','decrypt'];
    if (!usages.length || usages.some(u => !allowed.includes(u))) return fail('SyntaxError','Invalid key usages');
    const algorithm = {name};
    let raw = importing && args[1].b;
    const jwk = importing && args[0] === 'jwk' ? args[1].j : null;
    if (importing && args[0] === 'jwk') {
      if (jwk?.kty !== 'oct' || typeof jwk.k !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(jwk.k) ||
          jwk.k.length % 4 === 1 || (jwk.ext === false && extractable) ||
          (jwk.use !== undefined && jwk.use !== (name === 'HMAC' ? 'sig' : 'enc')))
        return fail('DataError','Invalid symmetric JWK');
      const ops = jwk.key_ops;
      if (ops !== undefined && (!Array.isArray(ops) || new Set(ops).size !== ops.length ||
          usages.some(u => !ops.includes(u)))) return fail('DataError','Invalid JWK key operations');
      const base = jwk.k.replace(/-/g,'+').replace(/_/g,'/');
      raw = atob(base + '='.repeat((4-base.length%4)%4));
    }
    let size = importing ? raw.length * 8 : Number(alg.length);
    if (name === 'HMAC') {
      if (!alg.hash) return fail('TypeError','Missing hash');
      const hash = nameOf(alg.hash);
      if (!/^SHA-(1|256|384|512)$/.test(hash)) return unsupported;
      algorithm.hash = {name:hash};
      if (!importing && alg.length === undefined) size = hash === 'SHA-384' || hash === 'SHA-512' ? 1024 : 512;
      if (importing && alg.length !== undefined && Number(alg.length) !== size) return fail('DataError','Invalid key length');
    } else if (!importing && alg.length === undefined) return fail('TypeError','Missing length');
    if (!Number.isInteger(size) || size <= 0 || size > 524288 || size % 8 ||
        (name !== 'HMAC' && ![128,192,256].includes(size)))
      return fail(importing ? 'DataError' : 'OperationError', 'Invalid key length');
    algorithm.length = size;
    if (jwk && jwk.alg !== undefined && jwk.alg !== jwkAlgorithm(algorithm))
      return fail('DataError','JWK algorithm mismatch');
    const encoded = importing ? '+' + btoa(raw) : run({bytes:size/8});
    if (!encoded || encoded[0] !== '+') return operation;
    const k = keys.size + 1;
    keys.set(k, {bytes:encoded.slice(1), usages, algorithm, extractable});
    return {value:{k, type:'secret', algorithm, usages, extractable}};
  }
  if (!['exportKey','encrypt','decrypt','sign','verify','deriveKey','deriveBits'].includes(method)) return unsupported;
  const [alg, handle, data, message] = args;
  const key = keys.get(handle.k);
  if (!key) return fail('InvalidStateError','Unknown key');
  if (method === 'exportKey') {
    if (!key.extractable) return fail('InvalidAccessError','Key is not extractable');
    if (alg === 'jwk') {
      const k = key.bytes.replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
      return {value:{j:{kty:'oct',k,alg:jwkAlgorithm(key.algorithm),ext:true,key_ops:key.usages}}};
    }
    if (alg !== 'raw') return unsupported;
    return {value:{b:atob(key.bytes)}};
  }
  if (nameOf(alg) !== key.algorithm.name || !key.usages.includes(method))
    return fail('InvalidAccessError','Key does not permit this operation');
  if (method === 'deriveBits' || method === 'deriveKey') {
    if (key.algorithm.name !== 'HKDF') return unsupported;
    if (!alg.hash || typeof alg.info?.b !== 'string' || typeof alg.salt?.b !== 'string')
      return fail('TypeError','HKDF requires hash, info and salt');
    const hash = nameOf(alg.hash);
    if (!/^SHA-(1|256|384|512)$/.test(hash)) return unsupported;
    const bits = Number(hash.slice(4));
    let length = data;
    if (method === 'deriveKey') {
      const target = nameOf(data);
      if (!['AES-GCM','AES-CBC','AES-CTR','HMAC'].includes(target)) return unsupported;
      if (target === 'HMAC' && !data.hash) return fail('TypeError','Missing hash');
      length = target === 'HMAC' && data.length === undefined ?
        (['SHA-384','SHA-512'].includes(nameOf(data.hash)) ? 1024 : 512) : Number(data.length);
      if (target !== 'HMAC' && ![128,192,256].includes(length)) return operation;
    }
    if (!Number.isInteger(length) || length <= 0 || length % 8 || length > 255 * (bits === 1 ? 160 : bits))
      return operation;
    const encoded = run({key:key.bytes, bits, bytes:length/8, salt:btoa(alg.salt.b), info:btoa(alg.info.b)});
    if (!encoded || encoded[0] !== '+') return operation;
    const raw = {b:atob(encoded.slice(1))};
    if (method === 'deriveBits') return {value:raw};
    return nativeKeyOperation(context, {method:'importKey', args:['raw', raw, data, args[3], args[4]]});
  }
  const params = {key:key.bytes, input:btoa((method === 'verify' ? message : data).b)};
  if (key.algorithm.name === 'HMAC') {
    params.bits = Number(key.algorithm.hash.name.slice(4));
    if (method === 'verify') params.sig = btoa(data.b);
  } else if (key.algorithm.name === 'AES-CBC') {
    if (typeof alg.iv?.b !== 'string') return fail('TypeError','Missing IV');
    if (alg.iv.b.length !== 16) return operation;
    params.mode = 'CBC';
    params.iv = btoa(alg.iv.b);
  } else if (key.algorithm.name === 'AES-CTR') {
    if (typeof alg.counter?.b !== 'string' || alg.length === undefined) return fail('TypeError','Missing counter or length');
    const bits = Math.trunc(Number(alg.length));
    if (!(bits >= 0 && bits <= 255)) return fail('TypeError','Invalid counter length');
    if (!bits || bits > 128 || alg.counter.b.length !== 16) return operation;
    if (Math.ceil(data.b.length / 16) > 2 ** bits) return fail('DataError','Counter would repeat');
    params.mode = 'CTR';
    params.bits = bits;
    params.iv = btoa(alg.counter.b);
  } else {
    if (typeof alg.iv?.b !== 'string' || (alg.additionalData !== undefined && typeof alg.additionalData?.b !== 'string'))
      return fail('TypeError', 'Expected IV and optional additional data as buffer sources');
    const bits = alg.tagLength === undefined ? 128 : Number(alg.tagLength);
    if (![32,64,96,104,112,120,128].includes(bits) || alg.iv.b.length < 12) return operation;
    params.tag = bits / 8;
    params.iv = btoa(alg.iv.b);
    params.aad = btoa(alg.additionalData?.b ?? '');
  }
  const result = run(params);
  if (method === 'verify' && (result === 'yes' || result === 'no')) return {value:result === 'yes'};
  return result && result[0] === '+' ? {value:{b:atob(result.slice(1))}} : operation;
}
