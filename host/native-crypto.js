// RSA key generation and PBKDF2 can take long. The host does them beside its
// event loop, so that no other page waits.
const slowCrypto = new Map();
let slowCryptoId = 0;
const slowCryptoDone = (id, text) => { const done = slowCrypto.get(id); slowCrypto.delete(id); done?.(text); };

// The page receives a handle and public metadata. The host checks usages
// against the original key on every operation, including after cloning.
// `use` is what the key has to permit, where that's not the method itself.
function nativeKeyOperation(context, {method, args}, use = method) {
  const fail = (error, message) => ({error, message});
  const unsupported = fail('NotSupportedError', 'Unsupported native Web Crypto operation');
  const operation = fail('OperationError', 'Operation failed');
  const nameOf = a => String(typeof a === 'string' ? a : a?.name).toUpperCase();
  const run = params => bridge(26, 0, JSON.stringify({method, ...params}));
  const runSlowly = params => new Promise(done => {
    const id = slowCryptoId = slowCryptoId % 0x7fffffff + 1;
    slowCrypto.set(id, done);
    if (bridge(41, id, JSON.stringify({method, ...params})) < 0) slowCryptoDone(id, '');
  });
  if (!bridge(26)) return unsupported;
  const jwkAlgorithm = alg => alg.name === 'HMAC' ? 'HS' + alg.hash.name.slice(4) :
    'A' + alg.length + alg.name.slice(4);
  const keys = context.keys ??= new Map();
  const hashOf = alg => {
    if (alg?.hash === undefined) return {error:fail('TypeError','Missing hash')};
    const hash = nameOf(alg.hash);
    return /^SHA-(1|256|384|512)$/.test(hash) ? {hash} : {error:unsupported};
  };
  const asymmetricNames = {ECDSA:'ECDSA', ECDH:'ECDH', 'RSASSA-PKCS1-V1_5':'RSASSA-PKCS1-v1_5', 'RSA-PSS':'RSA-PSS',
    'RSA-OAEP':'RSA-OAEP',
    ED25519:'Ed25519', X25519:'X25519'};
  const isEc = name => name === 'ECDSA' || name === 'ECDH';
  // The curves of RFC 8037, whose keys are 32 bytes and name their own curve.
  const isOkp = name => name === 'Ed25519' || name === 'X25519';
  const agrees = name => name === 'ECDH' || name === 'X25519';
  // What the two halves of a pair may be used for.
  const usesOf = name => agrees(name) ? {public:[], private:['deriveKey','deriveBits']} :
    name === 'RSA-OAEP' ? {public:['encrypt','wrapKey'], private:['decrypt','unwrapKey']} :
    {public:['verify'], private:['sign']};
  // The "use" that a JWK of this algorithm may carry.
  const jwkUse = name => agrees(name) || name === 'RSA-OAEP' ? 'enc' : 'sig';
  const curves = {'P-256':32, 'P-384':48, 'P-521':66};
  const rsaParts = ['n','e','d','p','q','dp','dq','qi'];
  const typeOf = algorithm => isEc(algorithm.name) ? 'EC' : isOkp(algorithm.name) ? 'OKP' : 'RSA';
  const plain = result => result && result[0] === '+' ? atob(result.slice(1)) : result;
  const asymmetric = params => plain(run({method:'asymmetric', ...params}));
  const toUrl = encoded => encoded.replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
  const fromUrl = text => {
    if (typeof text !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(text) || text.length % 4 === 1) return null;
    const base = text.replace(/-/g,'+').replace(/_/g,'/');
    return atob(base + '='.repeat((4-base.length%4)%4));
  };
  const addKey = (bytes, type, algorithm, usages, extractable) => {
    const k = keys.size + 1;
    keys.set(k, {bytes, type, usages, algorithm, extractable});
    return {k, type, algorithm, usages, extractable};
  };
  const rsaAlgorithm = (name, hash, info) =>
    ({name, modulusLength:info.bits, publicExponent:{b:atob(info.e)}, hash:{name:hash}});
  const rsaJwkName = (name, hash) => name === 'RSA-OAEP' ? (hash === 'SHA-1' ? name : name + '-' + hash.slice(4)) :
    (name === 'RSA-PSS' ? 'PS' : 'RS') + hash.slice(4);

  function generatePair(alg, name, extractable, usages) {
    const params = {op:'generate'};
    let hash;
    const ec = isEc(name), okp = isOkp(name), uses = usesOf(name);
    if (ec) {
      if (alg.namedCurve === undefined) return fail('TypeError','Missing namedCurve');
    } else if (!okp) {
      if (alg.modulusLength === undefined || typeof alg.publicExponent?.b !== 'string')
        return fail('TypeError','RSA needs modulusLength and publicExponent');
      const checked = hashOf(alg);
      if (checked.error) return checked.error;
      hash = checked.hash;
    }
    if (usages.some(u => !uses.public.includes(u) && !uses.private.includes(u)))
      return fail('SyntaxError','Invalid key usages');
    if (ec) {
      const curve = String(alg.namedCurve);
      if (!Object.hasOwn(curves, curve)) return fail('NotSupportedError','Unrecognized namedCurve');
      params.type = 'EC';
      params.curve = curve;
    } else if (okp) {
      params.type = 'OKP';
      params.curve = name;
    } else {
      const bits = Math.trunc(Number(alg.modulusLength));
      if (!(bits >= 0 && bits <= 4294967295)) return fail('TypeError','Invalid modulusLength');
      const e = alg.publicExponent.b.replace(/^\0+/,'');
      if (bits < 512 || bits > 16384 || bits % 8 || (e !== '\x03' && e !== '\x01\x00\x01')) return operation;
      Object.assign(params, {type:'RSA', bits, e:btoa(e)});
    }
    if (!usages.some(u => uses.private.includes(u))) return fail('SyntaxError','A private key needs a usage');
    const finish = made => {
      if (!made) return operation;
      const info = JSON.parse(made);
      const algorithm = () => ec ? {name, namedCurve:params.curve} : okp ? {name} : rsaAlgorithm(name, hash, info);
      const only = type => usages.filter(u => uses[type].includes(u));
      return {value:{publicKey:addKey(info.public, 'public', algorithm(), only('public'), true),
        privateKey:addKey(info.private, 'private', algorithm(), only('private'), extractable)}};
    };
    return ec || okp ? finish(asymmetric(params)) :
      runSlowly({method:'asymmetric', ...params}).then(result => finish(plain(result)));
  }

  function importAsymmetric(format, data, alg, name, extractable, usages) {
    const ec = isEc(name), okp = isOkp(name);
    let hash, curve;
    if (ec) {
      if (alg.namedCurve === undefined) return fail('TypeError','Missing namedCurve');
      curve = String(alg.namedCurve);
      if (!Object.hasOwn(curves, curve)) return fail('NotSupportedError','Unrecognized namedCurve');
    } else if (!okp) {
      const checked = hashOf(alg);
      if (checked.error) return checked.error;
      hash = checked.hash;
    }
    const raw = format === 'raw' || format === 'raw-public';
    if (!['spki','pkcs8','jwk'].includes(format) && !((ec || okp) && raw)) return unsupported;
    const jwk = format === 'jwk' ? data.j : null;
    const secret = format === 'pkcs8' || (!!jwk && jwk.d !== undefined);
    if (usages.some(u => !usesOf(name)[secret ? 'private' : 'public'].includes(u))) return fail('SyntaxError','Invalid key usages');
    const invalid = fail('DataError','Invalid key data');
    const params = {op:'import', type:typeOf({name}), private:secret};
    if (jwk) {
      const ops = jwk.key_ops;
      if (jwk.kty !== params.type || (jwk.ext === false && extractable) ||
          (usages.length && jwk.use !== undefined && jwk.use !== jwkUse(name)) ||
          (ops !== undefined && (!Array.isArray(ops) || new Set(ops).size !== ops.length ||
            usages.some(u => !ops.includes(u)) ||
            (jwk.use === 'sig' && ops.some(u => u !== 'sign' && u !== 'verify')) ||
            (jwk.use === 'enc' && ops.some(u => u === 'sign' || u === 'verify'))))) return invalid;
      params.format = 'parts';
      if (okp) {
        // RFC 8037 names both; only signature keys have an algorithm.
        if (jwk.crv !== name || (name === 'Ed25519' && jwk.alg !== undefined &&
            jwk.alg !== 'Ed25519' && jwk.alg !== 'EdDSA')) return invalid;
        const x = fromUrl(jwk.x), d = secret ? fromUrl(jwk.d) : '';
        if (x?.length !== 32 || (secret && d?.length !== 32)) return invalid;
        Object.assign(params, {curve:name, x:btoa(x), d:btoa(d)});
      } else if (ec) {
        if (jwk.crv !== curve || (name === 'ECDSA' && jwk.alg !== undefined &&
            jwk.alg !== {'P-256':'ES256','P-384':'ES384','P-521':'ES512'}[curve])) return invalid;
        const x = fromUrl(jwk.x), y = fromUrl(jwk.y), d = secret ? fromUrl(jwk.d) : '';
        if ([x, y, ...(secret ? [d] : [])].some(v => v?.length !== curves[curve])) return invalid;
        Object.assign(params, {curve, point:btoa('\x04' + x + y), d:btoa(d)});
      } else {
        if ((jwk.alg !== undefined && jwk.alg !== rsaJwkName(name, hash)) || jwk.oth !== undefined) return invalid;
        for (const part of rsaParts.slice(0, secret ? 8 : 2)) {
          const value = fromUrl(jwk[part]);
          if (value === null) return invalid;
          params[part] = btoa(value);
        }
      }
    } else if (okp && raw) {
      if (data.b.length !== 32) return invalid;
      Object.assign(params, {format:'parts', curve:name, x:btoa(data.b)});
    } else if (raw) {
      Object.assign(params, {format:'parts', curve, point:btoa(data.b)});
    } else Object.assign(params, {format, curve:okp ? name : curve, key:btoa(data.b)});
    const read = asymmetric(params);
    if (!read) return invalid;
    const info = JSON.parse(read);
    if (ec && info.curve !== curve) return invalid;
    if (secret && !usages.length) return fail('SyntaxError','A private key needs a usage');
    const algorithm = ec ? {name, namedCurve:curve} : okp ? {name} : rsaAlgorithm(name, hash, info);
    return {value:addKey(info.key, secret ? 'private' : 'public', algorithm, usages, extractable)};
  }

  function exportAsymmetric(format, key) {
    const ec = isEc(key.algorithm.name), okp = isOkp(key.algorithm.name);
    const raw = format === 'raw' || format === 'raw-public';
    if (!['spki','pkcs8','jwk'].includes(format) && !((ec || okp) && raw)) return unsupported;
    if (!key.extractable) return fail('InvalidAccessError','Key is not extractable');
    const secret = key.type === 'private';
    if (format === 'spki' || format === 'pkcs8') {
      if (secret !== (format === 'pkcs8')) return fail('InvalidAccessError','Wrong key type for this format');
      return {value:{b:atob(key.bytes)}};
    }
    if (raw && secret) return fail('InvalidAccessError','Wrong key type for this format');
    const made = asymmetric({op:'export', type:typeOf(key.algorithm), private:secret, key:key.bytes});
    if (!made) return operation;
    const parts = JSON.parse(made);
    if (raw) return {value:{b:okp ? atob(parts.x) : '\x04' + atob(parts.x) + atob(parts.y)}};
    const jwk = ec ? {kty:'EC', crv:key.algorithm.namedCurve} :
      okp ? {kty:'OKP', crv:key.algorithm.name, ...(key.algorithm.name === 'Ed25519' && {alg:'Ed25519'})} :
      {kty:'RSA', alg:rsaJwkName(key.algorithm.name, key.algorithm.hash.name)};
    for (const part in parts) jwk[part] = toUrl(parts[part]);
    return {value:{j:{...jwk, key_ops:key.usages, ext:key.extractable}}};
  }

  // The encodings of Ed25519's points of small order, canonical or not,
  // without the sign bit: y is 0, 1, -1, p, p+1 or one of two of order eight.
  function smallOrder(point) {
    const y = Array.from(point, c => c.charCodeAt(0));
    y[31] &= 127;
    const text = y.map(b => (b + 256).toString(16).slice(1)).join('');
    const near = low => low + 'ff'.repeat(30) + '7f';
    return ['00'.repeat(32), '01' + '00'.repeat(31), near('ec'), near('ed'), near('ee'),
      '26e8958fc2b227b045c3f489f2ef98f0d5dfac05d3c63339b13802886d53fc05',
      'c7176a703d4dd84fba3c0b760d10670f2a2053fa2c39ccc64ec7fd7792ac037a'].includes(text);
  }

  function signOrVerify(alg, key, data, message) {
    const params = {op:method, type:typeOf(key.algorithm), private:key.type === 'private', key:key.bytes};
    if (key.algorithm.name === 'Ed25519') {
      // A key or R of small order verifies nothing.
      if (method === 'verify') {
        const made = asymmetric({op:'export', type:'OKP', private:false, key:key.bytes});
        if (!made) return operation;
        if (data.b.length !== 64 || smallOrder(atob(JSON.parse(made).x)) || smallOrder(data.b.slice(0, 32)))
          return {value:false};
      }
    } else if (key.algorithm.name === 'ECDSA') {
      const checked = hashOf(alg);
      if (checked.error) return checked.error;
      params.bits = Number(checked.hash.slice(4));
    } else {
      params.bits = Number(key.algorithm.hash.name.slice(4));
      if (key.algorithm.name === 'RSA-PSS') {
        const salt = Math.trunc(Number(alg.saltLength));
        if (!(salt >= 0 && salt <= 4294967295)) return fail('TypeError','Missing or invalid saltLength');
        params.salt = salt;
      }
    }
    params.input = btoa((method === 'verify' ? message : data).b);
    if (method === 'verify') params.sig = btoa(data.b);
    const result = run({method:'asymmetric', ...params});
    if (method === 'verify') return result === 'yes' || result === 'no' ? {value:result === 'yes'} : operation;
    return result && result[0] === '+' ? {value:{b:atob(result.slice(1))}} : operation;
  }

  // RSAES-OAEP: the public key encrypts and the private key decrypts.
  function oaep(alg, key, data) {
    if (alg.label !== undefined && typeof alg.label?.b !== 'string')
      return fail('TypeError','The label must be a buffer source');
    if (key.type !== (method === 'encrypt' ? 'public' : 'private'))
      return fail('InvalidAccessError','Wrong key type for this operation');
    const result = run({method:'asymmetric', op:method, type:'RSA', private:key.type === 'private', key:key.bytes,
      bits:Number(key.algorithm.hash.name.slice(4)), label:btoa(alg.label?.b ?? ''), input:btoa(data.b)});
    return result && result[0] === '+' ? {value:{b:atob(result.slice(1))}} : operation;
  }

  // What the dictionaries of AES need before a key is looked at.
  const incomplete = alg => {
    const name = nameOf(alg);
    return name === 'AES-CTR' ? typeof alg.counter?.b !== 'string' || alg.length === undefined :
      name !== 'RSA-OAEP' && typeof alg.iv?.b !== 'string';
  };
  if (method === 'wrapKey' || method === 'unwrapKey') {
    const alg = args[3];
    if (!['AES-GCM','AES-CBC','AES-CTR','RSA-OAEP'].includes(nameOf(alg))) return unsupported;
    if (incomplete(alg)) return fail('TypeError','Missing algorithm parameters');
  }
  if (method === 'importKey' && args[0] === 'jwk') {
    const jwk = args[1].j;
    if (jwk?.key_ops !== undefined && !Array.isArray(jwk.key_ops)) return fail('TypeError','key_ops is not a sequence');
    if (jwk?.ext !== undefined) jwk.ext = !!jwk.ext;
  }
  if (method === 'generateKey' || method === 'importKey') {
    const importing = method === 'importKey';
    const [alg, extractable, usages] = importing ? args.slice(2) : args;
    const name = nameOf(alg);
    if (Object.hasOwn(asymmetricNames, name)) {
      const canonical = asymmetricNames[name], uses = [...new Set(usages)];
      return importing ? importAsymmetric(args[0], args[1], alg, canonical, extractable, uses) :
        generatePair(alg, canonical, extractable, uses);
    }
    if (importing && (name === 'HKDF' || name === 'PBKDF2')) {
      if (args[0] !== 'raw' && args[0] !== 'raw-secret') return unsupported;
      if (extractable || !usages.length || usages.some(u => !['deriveBits','deriveKey'].includes(u)))
        return fail('SyntaxError', name + ' requires a non-extractable derivation key');
      return {value:addKey(btoa(args[1].b), 'secret', {name}, [...new Set(usages)], false)};
    }
    if (importing && !['raw','jwk'].includes(args[0])) return unsupported;
    if (!['AES-GCM','AES-CBC','AES-CTR','HMAC'].includes(name)) return unsupported;
    const allowed = name === 'HMAC' ? ['sign','verify'] : ['encrypt','decrypt','wrapKey','unwrapKey'];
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
  // Wrapping is an export that gets encrypted, unwrapping the way back.
  if (method === 'wrapKey') {
    const [format, handle, wrapper, alg] = args;
    if (nameOf(alg) !== nameOf(keys.get(wrapper.k)?.algorithm) || !keys.get(wrapper.k).usages.includes('wrapKey')) return fail('InvalidAccessError','Key does not permit this operation');
    const {value, ...failed} = nativeKeyOperation(context, {method:'exportKey', args:[format, handle]});
    if (!value) return failed;
    const data = {b:value.j ? $.utf8(JSON.stringify(value.j)) : value.b};
    return nativeKeyOperation(context, {method:'encrypt', args:[alg, wrapper, data]}, 'wrapKey');
  }
  if (method === 'unwrapKey') {
    const [format, wrapped, wrapper, alg, type, extractable, usages] = args;
    const {value, ...failed} = nativeKeyOperation(context, {method:'decrypt', args:[alg, wrapper, wrapped]}, 'unwrapKey');
    if (!value) return failed;
    let data = value;
    if (format === 'jwk') try { data = {j:JSON.parse($.unutf8(value.b))}; } catch { return fail('DataError','The wrapped key is not a JSON web key'); }
    return nativeKeyOperation(context, {method:'importKey', args:[format, data, type, extractable, usages]});
  }
  if (!['exportKey','encrypt','decrypt','sign','verify','deriveKey','deriveBits'].includes(method)) return unsupported;
  const [alg, handle, data, message] = args;
  const key = keys.get(handle.k);
  if (!key) return fail('InvalidStateError','Unknown key');
  if (method === 'exportKey') {
    if (key.type === 'public' || key.type === 'private') return exportAsymmetric(alg, key);
    if (!['AES-GCM','AES-CBC','AES-CTR','HMAC'].includes(key.algorithm.name)) return unsupported;
    if (!key.extractable) return fail('InvalidAccessError','Key is not extractable');
    if (alg === 'jwk') {
      const k = key.bytes.replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
      return {value:{j:{kty:'oct',k,alg:jwkAlgorithm(key.algorithm),ext:true,key_ops:key.usages}}};
    }
    if (alg !== 'raw') return unsupported;
    return {value:{b:atob(key.bytes)}};
  }
  if (nameOf(alg) !== nameOf(key.algorithm) || !key.usages.includes(use))
    return fail('InvalidAccessError','Key does not permit this operation');
  // How many bits a derived key takes; null is all that there are.
  function derivedLength(type) {
    const target = nameOf(type);
    if (target === 'HKDF' || target === 'PBKDF2') return {length:null};
    if (!['AES-GCM','AES-CBC','AES-CTR','HMAC'].includes(target)) return {error:unsupported};
    if (target === 'HMAC') {
      const checked = hashOf(type);
      if (checked.error) return checked;
      // Keys are whole bytes here, and at most 64 KiB.
      if (Number(type.length) % 8 || Number(type.length) > 524288) return {error:unsupported};
      if (type.length === undefined) return {length:['SHA-384','SHA-512'].includes(nameOf(type.hash)) ? 1024 : 512};
      return Number(type.length) ? {length:Number(type.length)} : {error:fail('TypeError','Invalid length')};
    }
    if (typeof type === 'string' || type.length === undefined) return {error:fail('TypeError','Missing length')};
    const length = Number(type.length);
    return [128,192,256].includes(length) ? {length} : {error:operation};
  }

  // The first bits of the shared secret, or the whole of it.
  function agree(alg, key, length) {
    if (key.type !== 'private') return {error:fail('InvalidAccessError','The base key is not a private key')};
    const peer = keys.get(alg.public.k);
    if (!peer) return {error:fail('InvalidStateError','Unknown key')};
    if (peer.type !== 'public' || peer.algorithm.name !== key.algorithm.name ||
        peer.algorithm.namedCurve !== key.algorithm.namedCurve)
      return {error:fail('InvalidAccessError','The public key does not match the private key')};
    const secret = asymmetric({op:'derive', type:typeOf(key.algorithm), private:true, key:key.bytes, peer:peer.bytes});
    if (!secret) return {error:operation};
    if (length === null) return {bytes:secret};
    if (length > secret.length * 8) return {error:operation};
    let bytes = secret.slice(0, Math.ceil(length / 8));
    if (length % 8) bytes = bytes.slice(0, -1) +
      String.fromCharCode(bytes.charCodeAt(bytes.length - 1) & (0xff00 >> length % 8));
    return {bytes};
  }

  function derived(raw) {
    if (method === 'deriveBits') return {value:raw};
    return nativeKeyOperation(context, {method:'importKey', args:['raw', raw, data, args[3], args[4]]});
  }

  if (method === 'deriveBits' || method === 'deriveKey') {
    if (agrees(key.algorithm.name)) {
      if (typeof alg.public?.k !== 'number') return fail('TypeError', key.algorithm.name + ' requires a public key');
      let length = data;
      if (method === 'deriveKey') {
        const wanted = derivedLength(data);
        if (wanted.error) return wanted.error;
        length = wanted.length;
        if (length % 8) return operation;
      }
      const {bytes, error} = agree(alg, key, length);
      return error || derived({b:bytes});
    }
    const kdf = key.algorithm.name;
    if (kdf !== 'HKDF' && kdf !== 'PBKDF2') return unsupported;
    if (alg.hash === undefined || typeof alg.salt?.b !== 'string' ||
        (kdf === 'HKDF' ? typeof alg.info?.b !== 'string' : alg.iterations === undefined))
      return fail('TypeError', kdf === 'HKDF' ? 'HKDF requires hash, info and salt' :
        'PBKDF2 requires hash, salt and iterations');
    const {hash, error} = hashOf(alg);
    if (error) return error;
    const bits = Number(hash.slice(4));
    const iterations = kdf === 'PBKDF2' ? Math.trunc(Number(alg.iterations)) : 0;
    if (kdf === 'PBKDF2' && !(iterations >= 0 && iterations <= 4294967295))
      return fail('TypeError','Invalid iterations');
    let length = data;
    if (method === 'deriveKey') {
      const target = nameOf(data);
      if (kdf === 'PBKDF2' && (target === 'HKDF' || target === 'PBKDF2')) return operation;
      const wanted = derivedLength(data);
      if (wanted.error) return wanted.error;
      length = wanted.length;
    }
    const derive = {key:key.bytes, bits, salt:btoa(alg.salt.b)};
    if (kdf === 'HKDF') {
      if (!Number.isInteger(length) || length <= 0 || length % 8 || length > 255 * (bits === 1 ? 160 : bits))
        return operation;
      derive.info = btoa(alg.info.b);
    } else {
      // The host holds the whole result, so a length has a practical limit.
      if (!Number.isInteger(length) || length < 0 || length % 8 || !iterations) return operation;
      if (length > 1 << 27 || iterations > 2147483647) return unsupported;
      derive.iterations = iterations;
    }
    derive.bytes = length / 8;
    const finish = encoded => encoded && encoded[0] === '+' ? derived({b:atob(encoded.slice(1))}) : operation;
    return kdf === 'PBKDF2' ? runSlowly(derive).then(finish) : finish(run(derive));
  }
  if (key.algorithm.name === 'RSA-OAEP' && (method === 'encrypt' || method === 'decrypt')) return oaep(alg, key, data);
  if (key.type === 'public' || key.type === 'private') return signOrVerify(alg, key, data, message);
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
