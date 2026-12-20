import assert from 'node:assert/strict';

// The quota is a byte count on the view, independent of the backing buffer.
async function cryptoTrace() {
  const thrown = run => {
    try { run(); return null; } catch (e) { return e.name; }
  };
  const arrays = [Int8Array, Uint8Array, Uint8ClampedArray, Int16Array, Uint16Array,
    Int32Array, Uint32Array, BigInt64Array, BigUint64Array];
  const boundary = arrays.map(Type => {
    const count = 65536 / Type.BYTES_PER_ELEMENT;
    const buffer = new ArrayBuffer(65536 + 2 * Type.BYTES_PER_ELEMENT);
    const bytes = new Uint8Array(buffer);
    bytes[0] = 42;
    bytes[bytes.length - 1] = 17;
    const view = new Type(buffer, Type.BYTES_PER_ELEMENT, count);
    return [crypto.getRandomValues(view) === view, bytes[0], bytes[bytes.length - 1],
      thrown(() => crypto.getRandomValues(new Type(count + 1)))];
  });
  const invalid = [
    () => Crypto.prototype.getRandomValues.call({}, new Uint8Array(1)),
    () => Crypto.prototype.randomUUID.call({}),
    () => Crypto.prototype.getRandomValues.call(crypto.subtle, new Uint8Array(1)),
    () => Object.getOwnPropertyDescriptor(Crypto.prototype, 'subtle').get.call({}),
    () => Object.getOwnPropertyDescriptor(CryptoKey.prototype, 'type').get.call({}),
    () => new Crypto(), () => new SubtleCrypto(), () => new CryptoKey(),
  ].map(thrown);
  const digest = SubtleCrypto.prototype.digest;
  const rejected = await Promise.all([{},crypto].map(receiver =>
    digest.call(receiver, 'SHA-256', new Uint8Array()).then(() => null, e => e.name)));
  const result = await digest.call(crypto.subtle, 'SHA-256', new Uint8Array());
  return {boundary, invalid, rejected, digest:result.byteLength,
    globals:[isSecureContext, self.crypto === crypto, crypto instanceof Crypto,
      crypto.subtle === self.crypto.subtle, crypto.subtle instanceof SubtleCrypto]};
}

export const cryptoWorker = `onmessage = async () => {
  try { postMessage(await (${cryptoTrace})()); } catch (e) { postMessage({error:e.name}); }
  close();
};`;

export async function webCryptoGlobals({page}, base) {
  await page.goto(base + '/two');
  const local = await page.evaluate(cryptoTrace);
  const worker = await page.evaluate(() => new Promise((resolve,reject) => {
    const worker = new Worker('/webcrypto-contract-worker.js');
    worker.onmessage = e => resolve(e.data);
    worker.onerror = e => reject(new Error(e.message));
    worker.postMessage('start');
  }));
  const expected = {
    boundary:Array(9).fill([true,42,17,'QuotaExceededError']),
    invalid:Array(8).fill('TypeError'), rejected:['TypeError','TypeError'], digest:32, globals:Array(5).fill(true),
  };
  assert.deepEqual(local, expected);
  assert.deepEqual(worker, expected);
  const frame = await page.evaluate(async () => {
    const child = document.createElement('iframe');
    const loaded = new Promise(resolve => { child.onload = resolve; });
    child.srcdoc = '<!doctype html><title>local digest</title>';
    document.body.append(child);
    await loaded;
    const other = child.contentWindow.crypto;
    const bytes = new Uint8Array(8);
    const random = Crypto.prototype.getRandomValues.call(other, bytes) === bytes;
    const result = await SubtleCrypto.prototype.digest.call(other.subtle, 'SHA-256', bytes)
      .then(buffer => buffer.byteLength, error => error.name);
    const pending = other.subtle.digest('SHA-256', new Uint8Array());
    pending.catch(() => {});
    child.remove();
    return [random, result, (await crypto.subtle.digest('SHA-256', bytes)).byteLength];
  });
  console.log('#83 local frame and surviving document', frame);
  assert.deepEqual(frame, [true, 32, 32]);
}

// Only public examples are used. Report operation outcomes, never key material.
async function providerTrace() {
  const c = crypto.subtle, rows = [];
  const probe = async (operation, algorithm, task, extra) => {
    const name = algorithm.name || algorithm;
    const advertised = SubtleCrypto.supports?.(operation, algorithm, extra) ?? null;
    try {
      const value = await task();
      rows.push([operation, name, advertised, 'ok']);
      return value;
    } catch (e) {
      rows.push([operation, name, advertised, e.name]);
      return null;
    }
  };
  const hex = bytes => Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2,'0')).join('');
  const vectors = {};
  for (const alg of ['SHA-256','SHA3-256',{name:'cSHAKE128',outputLength:256},'unlisted-digest']) {
    const digest = await probe('digest',alg,() => c.digest(alg,new Uint8Array()));
    if (digest) vectors[alg.name || alg] = hex(digest);
  }
  for (const name of ['AES-GCM','AES-KW']) {
    const alg = {name,length:128};
    await probe('generateKey',alg,() => c.generateKey(alg,false,[name === 'AES-KW' ? 'wrapKey' : 'encrypt']));
  }
  const hmac = {name:'HMAC', hash:'SHA-256'};
  await probe('importKey',hmac,() => c.importKey('raw',new Uint8Array(20).fill(11),hmac,false,['sign']));
  await probe('importKey','HKDF',() => c.importKey('raw',new Uint8Array(22).fill(11),'HKDF',false,['deriveBits']));
  // NIST KMAC sample 1.
  const data = Uint8Array.of(0,1,2,3);
  const kmac = {name:'KMAC128',outputLength:256};
  const k = await probe('importKey',kmac.name,() => c.importKey('raw-secret',
    Uint8Array.from({length:32},(_,i) => 0x40+i),kmac.name,false,['sign','verify']));
  if (k) {
    const sig = await probe('sign',kmac,() => c.sign(kmac,k,data));
    if (sig) {
      vectors.kmac = hex(sig);
      vectors.verified = await probe('verify',kmac,() => c.verify(kmac,k,sig,data));
    }
  }
  // RFC 9106 section 5.3, as in WPT modern-algos/derive_bits_keys.
  const argon = {name:'Argon2id', memory:32, passes:3, parallelism:4, nonce:new Uint8Array(16).fill(2),
    secretValue:new Uint8Array(8).fill(3), associatedData:new Uint8Array(12).fill(4)};
  const key = await probe('importKey',argon.name,() => c.importKey('raw-secret',
    new Uint8Array(32).fill(1),argon.name,false,['deriveBits']));
  if (key) {
    const bits = await probe('deriveBits',argon,() => c.deriveBits(argon,key,256),256);
    if (bits) vectors.argon = hex(bits);
  }
  // A previous positive parameterized query must not make outputLength optional.
  return {rows,vectors,missingLength:SubtleCrypto.supports?.('digest','cSHAKE128') ?? null};
}

export async function webCryptoProviders({page,reference},base) {
  await page.goto(base + '/two');
  const {rows,vectors,missingLength} = await page.evaluate(providerTrace);
  const native = !reference && !!process.env.KS_HOST;
  const keys = !native || process.env.TEST_WITHOUT_CRYPTO_MODULE !== '1';
  console.log('#83 provider', native && !keys ? 'without crypto.so' : 'default', JSON.stringify(rows));
  if (!reference || missingLength !== null) assert.equal(missingLength,false);
  for (const [op,name,reported,result] of rows) {
    const label = op + ' ' + name;
    if (!reference || reported !== null) assert.equal(reported, result === 'ok', label);
    assert.ok(['ok','NotSupportedError'].includes(result), label + ' ' + result);
    if (['AES-GCM','HMAC','HKDF'].includes(name)) assert.equal(result === 'ok', keys, label);
    if (name === 'AES-KW') assert.equal(result === 'ok', !native, label);
    if (name === 'unlisted-digest' || (native && ['SHA3-256','cSHAKE128','KMAC128','Argon2id'].includes(name)))
      assert.equal(result,'NotSupportedError',label);
  }
  assert.equal(vectors['SHA-256'],'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  if (vectors['SHA3-256']) assert.equal(vectors['SHA3-256'],'a7ffc6f8bf1ed76651c14756a061d662f580ff4de43b49fa82d80a4b80f8434a');
  if (vectors.cSHAKE128) assert.equal(vectors.cSHAKE128,'7f9c2ba4e88f827d616045507605853ed73b8093f6efbc88eb1a6eacfa66ef26');
  if (vectors.kmac) {
    assert.equal(vectors.kmac,'e5780b0d3ea6f7d3a429c5706aa43a00fadbd7d49628839e3187243f456ee14e');
    assert.equal(vectors.verified,true);
  }
  if (vectors.argon) assert.equal(vectors.argon,'0d640df58d78766c08c037a34a8b53c9d01ef0452d75b65eb52520e96b01e659');
}
