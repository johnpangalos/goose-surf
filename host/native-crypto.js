// The page receives a handle and public metadata. The host checks usages
// against the original key on every operation, including after cloning.
function nativeKeyOperation(context, {method, args}) {
  const fail = (error, message) => ({error, message});
  const unsupported = fail('NotSupportedError', 'Unsupported native Web Crypto operation');
  const operation = fail('OperationError', 'Operation failed');
  const nameOf = a => String(typeof a === 'string' ? a : a?.name).toUpperCase();
  const run = params => bridge(26, 0, JSON.stringify({method, ...params}));
  if (!bridge(26)) return unsupported;
  const keys = context.keys ??= new Map();
  if (method === 'generateKey' || method === 'importKey') {
    const importing = method === 'importKey';
    if (importing && args[0] !== 'raw') return unsupported;
    const [alg, extractable, usages] = importing ? args.slice(2) : args;
    const name = nameOf(alg);
    if (!['AES-GCM','AES-CBC','AES-CTR','HMAC'].includes(name)) return unsupported;
    const allowed = name === 'HMAC' ? ['sign','verify'] : ['encrypt','decrypt'];
    if (!usages.length || usages.some(u => !allowed.includes(u))) return fail('SyntaxError','Invalid key usages');
    const algorithm = {name};
    let size = importing ? args[1].b.length * 8 : Number(alg.length);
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
    const encoded = importing ? '+' + btoa(args[1].b) : run({bytes:size/8});
    if (!encoded || encoded[0] !== '+') return operation;
    const k = keys.size + 1;
    keys.set(k, {bytes:encoded.slice(1), usages, algorithm, extractable});
    return {value:{k, type:'secret', algorithm, usages, extractable}};
  }
  if (!['exportKey','encrypt','decrypt','sign','verify'].includes(method)) return unsupported;
  const [alg, handle, data, message] = args;
  const key = keys.get(handle.k);
  if (!key) return fail('InvalidStateError','Unknown key');
  if (method === 'exportKey') {
    if (!key.extractable) return fail('InvalidAccessError','Key is not extractable');
    if (alg !== 'raw') return unsupported;
    return {value:{b:atob(key.bytes)}};
  }
  if (nameOf(alg) !== key.algorithm.name || !key.usages.includes(method))
    return fail('InvalidAccessError','Key does not permit this operation');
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
