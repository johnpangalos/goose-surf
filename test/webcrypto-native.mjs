// Web Crypto with asymmetric keys, PBKDF2 and key wrapping: known answers, the
// attributes of keys, the names of errors, and that slow work stops no other page.
// KS_HOST names a native host; COMPARE_CHROMIUM a browser to compare with; without
// either the Node host runs.
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';

const {chromium} = createRequire(process.env.KITESURF_TEST_DEPS ? process.env.KITESURF_TEST_DEPS + '/' : new URL('../examples/', import.meta.url))('playwright-core');
let host, browser, passed = 0, failed = 0;
const check = (name, got, want) => {
  if (JSON.stringify(got) === JSON.stringify(want)) { passed++; return; }
  failed++; console.log(`${name}: expected ${JSON.stringify(want)}, got ${JSON.stringify(got)}`);
};
// Only a secure context has crypto.subtle, and 127.0.0.1 is one.
const server = createServer((req, res) => { res.setHeader('Content-Type', 'text/html'); res.end('<!doctype html><title>crypto</title>'); }).listen(0, '127.0.0.1');
await once(server, 'listening');

// Runs in the page. It gives [name, got, want] for each check.
async function answers() {
  const s = crypto.subtle, out = [];
  const bytes = hex => Uint8Array.from(hex.match(/../g) ?? [], h => parseInt(h, 16));
  const hex = data => Array.from(new Uint8Array(data), b => (b + 256).toString(16).slice(1)).join('');
  const url = h => btoa(String.fromCharCode(...bytes(h))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const text = t => new TextEncoder().encode(t);
  const same = async (name, run, want) => {
    let got;
    try { got = await run(); } catch (e) { got = e.name; }
    out.push([name, got, want]);
  };
  const EC = name => ({name, namedCurve: 'P-256'});
  const rsa = (name, hash = 'SHA-256') => ({name, hash});

  // PBKDF2: RFC 6070 for SHA-1, RFC 7914 section 11 for SHA-256.
  const stretch = async (password, salt, iterations, hash, length) => hex(await s.deriveBits({name: 'PBKDF2', hash, salt: text(salt), iterations},
    await s.importKey('raw', text(password), 'PBKDF2', false, ['deriveBits']), length));
  await same('PBKDF2 with SHA-1', () => stretch('password', 'salt', 4096, 'SHA-1', 160), '4b007901b765489abead49d926f721d065a429c1');
  await same('PBKDF2 with SHA-256', () => stretch('passwd', 'salt', 1, 'SHA-256', 512),
    '55ac046e56e3089fec1691c22544b605f94185216dde0465e68b9d57c20dacbc49ca9cccf179b645991664b39d77ef317c71b845b1e30bd509112041d3a19783');
  await same('PBKDF2 without iterations', () => stretch('passwd', 'salt', 0, 'SHA-256', 512), 'OperationError');

  // ECDSA: RFC 6979 A.2.5, P-256 with SHA-256 and the message "sample".
  const point = {kty: 'EC', crv: 'P-256', x: url('60fed4ba255a9d31c961eb74c6356d68c049b8923b61fa6ce669622e60f29fb6'), y: url('7903fe1008b8bc99a41ae9e95628bc64f2f1b20c2d7e9f5177a3c294d4462299')};
  const ecSignature = bytes('efd48b2aacb6a8fd1140dd9cd45e81d69d2c877b56aaf991c34d0ea84eaf3716f7cb1c942d657c41d436c7a1b6e29f65f3e900dbb9aff4064dc4ab2f843acda8');
  const ecVerify = async message => s.verify(rsa('ECDSA'), await s.importKey('jwk', point, EC('ECDSA'), true, ['verify']), ecSignature, text(message));
  await same('ECDSA verifies', () => ecVerify('sample'), true);
  await same('ECDSA refuses another message', () => ecVerify('simple'), false);
  await same('a generated ECDSA pair', async () => {
    const pair = await s.generateKey(EC('ECDSA'), false, ['sign', 'verify']);
    const made = await s.sign(rsa('ECDSA'), pair.privateKey, text('x'));
    return [pair.privateKey.extractable, pair.publicKey.extractable, pair.privateKey.usages, pair.publicKey.usages, made.byteLength,
      await s.verify(rsa('ECDSA'), pair.publicKey, made, text('x'))];
  }, [false, true, ['sign'], ['verify'], 64, true]);

  // ECDH: RFC 5903 section 8.1.
  const initiator = {kty: 'EC', crv: 'P-256', x: url('dad0b65394221cf9b051e1feca5787d098dfe637fc90b9ef945d0c3772581180'), y: url('5271a0461cdb8252d61f1c456fa3e59ab1f45b33accf5f58389e0577b8990bb3'), d: url('c88f01f510d9ac3f70a292daa2316de544e9aab8afe84049c62a9c57862d1433')};
  const responder = '04d12dfb5289c8d4f81208b70270398c342296970a0bccb74c736fc7554494bf6356fbf3ca366cc23e8157854c13c58d6aac23f046ada30f8353e74f33039872ab';
  const agree = async length => hex(await s.deriveBits({name: 'ECDH', public: await s.importKey('raw', bytes(responder), EC('ECDH'), true, [])},
    await s.importKey('jwk', initiator, EC('ECDH'), true, ['deriveBits']), length));
  await same('ECDH', () => agree(256), 'd6840f6b42f6edafd13116e0e12565202fef8e9ece7dce03812464d04b9442de');
  await same('ECDH gives no more bits than there are', () => agree(264), 'OperationError');
  await same('a point that is off the curve', () => s.importKey('raw', bytes(responder.slice(0, -2) + '00'), EC('ECDH'), true, []), 'DataError');

  // Ed25519: RFC 8032 section 7.1, test 2.
  const edPublic = '3d4017c3e843895a92b70aa74d1b7ebc9c982ccf2ec4968cc0cd55f12af4660c';
  const edSignature = '92a009a9f0d4cab8720e820b5f642540a2b27b5416503f8fb3762223ebdb69da085ac1e43e15996e458f3613d0f11d8c387b2eaeb4302aeeb00d291612bb0c00';
  const ed = {kty: 'OKP', crv: 'Ed25519', x: url(edPublic), d: url('4ccd089b28ff96da9db6c346ec114e0f5b8a319f35aba624da8cf6ed4fb8a6fb')};
  await same('Ed25519 signs', async () => hex(await s.sign('Ed25519', await s.importKey('jwk', ed, 'Ed25519', false, ['sign']), bytes('72'))), edSignature);
  await same('Ed25519 verifies', async () => {
    const key = await s.importKey('raw', bytes(edPublic), 'Ed25519', true, ['verify']);
    return [await s.verify('Ed25519', key, bytes(edSignature), bytes('72')), await s.verify('Ed25519', key, bytes(edSignature), bytes('73'))];
  }, [true, false]);

  // X25519: RFC 7748 section 6.1.
  await same('X25519', async () => {
    const key = await s.importKey('jwk', {kty: 'OKP', crv: 'X25519', d: url('5dab087e624a8a4b79e17f8b83800ee66f3bb1292618b6fd1c2f8b27ff88e0eb'),
      x: url('de9edb7d7b7dc1b4d35b61c2ece435373f8343c85b78674dadfc7e146f882b4f')}, 'X25519', false, ['deriveBits']);
    const peer = await s.importKey('raw', bytes('8520f0098930a754748b7ddcb43ef75a0dbf3a0d26381af4eba4a98eaa9b4e6a'), 'X25519', true, []);
    return hex(await s.deriveBits({name: 'X25519', public: peer}, key, 256));
  }, '4a5d9d5ba4ce2de1728e3bf480350f25e07e21c947d19e3376f09b3c1e161742');

  // RSA: the key and the RS256 signature of RFC 7515 A.2. The other two were
  // made with the same key by OpenSSL.
  const key = {
      kty: 'RSA',
      n: 'ofgWCuLjybRlzo0tZWJjNiuSfb4p4fAkd_wWJcyQoTbji9k0l8W26mPddxHmfHQp-Vaw-4qPCJrcS2mJPMEzP1Pt0Bm4d4QlL-yRT-SFd2lZS-pCgNMsD1W_YpRPEwOWvG6b32690r2jZ47soMZo9wGzjb_7OMg0LOL-bSf63kpaSHSXndS5z5rexMdbBYUsLA9e-KXBdQOS-UTo7WTBEMa2R2CapHg665xsmtdVMTBQY4uDZlxvb3qCo5ZwKh9kG4LT6_I5IhlJH7aGhyxXFvUK-DWNmoudF8NAco9_h9iaGNj8q2ethFkMLs91kzk2PAcDTW9gb54h4FRWyuXpoQ',
      e: 'AQAB',
      d: 'Eq5xpGnNCivDflJsRQBXHx1hdR1k6Ulwe2JZD50LpXyWPEAeP88vLNO97IjlA7_GQ5sLKMgvfTeXZx9SE-7YwVol2NXOoAJe46sui395IW_GO-pWJ1O0BkTGoVEn2bKVRUCgu-GjBVaYLU6f3l9kJfFNS3E0QbVdxzubSu3Mkqzjkn439X0M_V51gfpRLI9JYanrC4D4qAdGcopV_0ZHHzQlBjudU2QvXt4ehNYTCBr6XCLQUShb1juUO1ZdiYoFaFQT5Tw8bGUl_x_jTj3ccPDVZFD9pIuhLhBOneufuBiB4cS98l2SR_RQyGWSeWjnczT0QU91p1DhOVRuOopznQ',
      p: '4BzEEOtIpmVdVEZNCqS7baC4crd0pqnRH_5IB3jw3bcxGn6QLvnEtfdUdiYrqBdss1l58BQ3KhooKeQTa9AB0Hw_Py5PJdTJNPY8cQn7ouZ2KKDcmnPGBY5t7yLc1QlQ5xHdwW1VhvKn-nXqhJTBgIPgtldC-KDV5z-y2XDwGUc',
      q: 'uQPEfgmVtjL0Uyyx88GZFF1fOunH3-7cepKmtH4pxhtCoHqpWmT8YAmZxaewHgHAjLYsp1ZSe7zFYHj7C6ul7TjeLQeZD_YwD66t62wDmpe_HlB-TnBA-njbglfIsRLtXlnDzQkv5dTltRJ11BKBBypeeF6689rjcJIDEz9RWdc',
      dp: 'BwKfV3Akq5_MFZDFZCnW-wzl-CCo83WoZvnLQwCTeDv8uzluRSnm71I3QCLdhrqE2e9YkxvuxdBfpT_PI7Yz-FOKnu1R6HsJeDCjn12Sk3vmAktV2zb34MCdy7cpdTh_YVr7tss2u6vneTwrA86rZtu5Mbr1C1XsmvkxHQAdYo0',
      dq: 'h_96-mK1R_7glhsum81dZxjTnYynPbZpHziZjeeHcXYsXaaMwkOlODsWa7I9xXDoRwbKgB719rrmI2oKr6N3Do9U0ajaHF-NKJnwgjMd2w9cjz3_-kyNlxAr2v4IKhGNpmM5iIgOS1VZnOZ68m6_pbLBSp3nssTdlqvd0tIiTHU',
      qi: 'IYd7DHOhrWvxkwPQsRM2tOgrjbcrfvtQJipd-DlcxyVuuM9sQLdgjVk2oy26F0EmpScGLq2MowX7fhd_QJQ3ydy5cY7YIBi87w93IKLEdfnbJtoOPLUW0ITrJReOgo1cq9SbsxYawBgfp_gh6A5603k2-ZQwVK0JKSHuLFkuQ3U',
    };
  const pub = {kty: 'RSA', n: key.n, e: key.e};
  const jws = 'eyJhbGciOiJSUzI1NiJ9.eyJpc3MiOiJqb2UiLA0KICJleHAiOjEzMDA4MTkzODAsDQogImh0dHA6Ly9leGFtcGxlLmNvbS9pc19yb290Ijp0cnVlfQ';
  const PKCS1 = 'RSASSA-PKCS1-v1_5';
  await same(PKCS1, async () => url(hex(await s.sign(PKCS1, await s.importKey('jwk', key, rsa(PKCS1), true, ['sign']), text(jws)))),
    'cC4hiUPoj9Eetdgtv3hF80EGrhuB__dzERat0XF9g2VtQgr9PJbu3XOiZj5RZmh7AAuHIm4Bh-0Qc_lF5YKt_O8W2Fp5jujGbds9uJdbF9CUAr7t1dnZcAcQjbKBYNX4BAynRFdiuB--f_nZLgrnbyTyWzO75vRK5h6xBArLIARNPvkSjtQBMHlb1L07Qe7K0GarZRmB_eSN9383LcOLn6_dO--xi12jzDwusC-eOkHWEsqtFZESc6BfI7noOPqvhJ1phCnvWh6IeYI2w9QOYEUipUTI8np6LbgGY9Fs98rqVt5AXLIhWkWywlVmtVrBp0igcN_IoypGlUPQGe77Rw');
  await same('RSA-PSS without a salt', async () => hex(await s.sign({name: 'RSA-PSS', saltLength: 0}, await s.importKey('jwk', key, rsa('RSA-PSS'), true, ['sign']), text('goose'))),
    '05cdcee271ca92f1db6748f905b2ee4431ecb9eb63899d2f5f6724cf8b422f2a6798d02328204d32acfce126359bcae244834f239369044493f893edc2223b898bbfdc7b78bcd7709de1ccd91302d513c9e6c3e2cc9d2f815c50f88dd968a62e865351f62465fd6828ca580c971c3975c51576824b1e95de6e42d4594b2ab3e7a6bb88ea66f56aad1820a0424567fff1ba42f2fc0dfdbe4fa43795e65e8c893a06401e11d21f5130bc3690ce7bef7fa93bf420bcbf1f3320c9d14d321e4ee75a5182a9cec211b8b87e2c4c37ce46b24394470d9907bc20467e9e0af3e4b61147ca11c9c1186c3f2e5c4562615726d35446ec6846e9f515733ca368d45662c623');
  await same('RSA-OAEP with a label', async () => {
    const secret = await s.importKey('jwk', key, rsa('RSA-OAEP'), true, ['decrypt']);
    return new TextDecoder().decode(await s.decrypt({name: 'RSA-OAEP', label: text('label')}, secret, bytes('4f4bfefd0f140af4d5c591e9c632800d2ec2d6f847b5d9756bdfb9d74ca1cfdf77c4a78b94b7b9bf049616f982bc04633f53ad639f3da70d3248b8b2924f77a58269941e261c043da62537c7585f08496e726143e107f1519b47fb52a83f8995622ce5fedcd8f46a9d80f500b61bfd639867df5907e6f8f16296b492a219f89363005be95b4b8ec5114d289a9fdfe1f887a9c091f8ed466ec8e92810c70a3e16f3d80f8e231c9424b78309b8d511ade84f9ab46635272a1f5bb6f2597fb520651e18c4b464ab9f1a6552cda7b75de7b41207dc85ed971929c6ad2fb3509cd61bd70cd514f353ea752b32e1a385d33aca468397f2fa315ae3b5de43b900235e7d')));
  }, 'goose');
  await same('an RSA key goes through every format', async () => {
    const seen = [];
    for (const [format, data, usages] of [['pkcs8', key, ['sign']], ['spki', pub, ['verify']]]) {
      const first = await s.importKey('jwk', data, rsa(PKCS1), true, usages);
      const again = await s.importKey(format, await s.exportKey(format, first), rsa(PKCS1), true, usages);
      const {alg, ext, key_ops, ...parts} = await s.exportKey('jwk', again);
      seen.push([Object.keys(data).every(k => parts[k] === data[k]), alg, ext, key_ops, again.algorithm.modulusLength, hex(again.algorithm.publicExponent)]);
    }
    return seen;
  }, [[true, 'RS256', true, ['sign'], 2048, '010001'], [true, 'RS256', true, ['verify'], 2048, '010001']]);
  await same('a damaged SubjectPublicKeyInfo', async () => {
    const der = new Uint8Array(await s.exportKey('spki', await s.importKey('jwk', pub, rsa(PKCS1), true, ['verify'])));
    return s.importKey('spki', der.slice(0, -9), rsa(PKCS1), true, ['verify']);
  }, 'DataError');
  await same('a generated RSA pair', async () => {
    const pair = await s.generateKey({...rsa('RSA-OAEP'), modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1])}, true, ['wrapKey', 'unwrapKey']);
    return [pair.privateKey.type, pair.privateKey.usages, pair.publicKey.usages, pair.publicKey.algorithm.modulusLength, pair.publicKey.algorithm.hash.name];
  }, ['private', ['unwrapKey'], ['wrapKey'], 2048, 'SHA-256']);

  // Wrapping is encryption of what export gives.
  const iv = new Uint8Array(12), GCM = {name: 'AES-GCM', iv}, raw = new Uint8Array(16).fill(7);
  const wrapper = await s.importKey('raw', raw, 'AES-GCM', true, ['encrypt', 'wrapKey', 'unwrapKey']);
  await same('AES-GCM wraps and unwraps', async () => {
    const wrapped = await s.wrapKey('raw', wrapper, wrapper, GCM);
    const back = await s.unwrapKey('raw', wrapped, wrapper, GCM, {name: 'HMAC', hash: 'SHA-256'}, true, ['sign']);
    return [hex(wrapped) === hex(await s.encrypt(GCM, wrapper, raw)), hex(await s.exportKey('raw', back)), back.algorithm.name, back.usages];
  }, [true, hex(raw), 'HMAC', ['sign']]);

  // The names of errors.
  const password = await s.importKey('raw', raw, 'PBKDF2', false, ['deriveBits']).catch(() => wrapper);
  const mac = await s.importKey('raw', raw, {name: 'HMAC', hash: 'SHA-1'}, true, ['sign']);
  const kept = await s.importKey('raw', raw, 'AES-CBC', false, ['encrypt']);
  await same('a password is never exported', () => s.exportKey('raw', password), 'NotSupportedError');
  await same('HMAC wraps nothing', () => s.wrapKey('raw', wrapper, mac, 'HMAC'), 'NotSupportedError');
  await same('nor does ECDSA', () => s.wrapKey('raw', wrapper, wrapper, 'ECDSA'), 'NotSupportedError');
  await same('a password is not wrapped', () => s.wrapKey('raw', password, wrapper, GCM), 'NotSupportedError');
  await same('a missing iv comes before the key', () => s.wrapKey('raw', kept, wrapper, 'AES-GCM'), 'TypeError');
  await same('a key that is not extractable', () => s.exportKey('raw', kept).then(() => 'given away', () => 'refused'), 'refused');
  const edJwk = {kty: 'OKP', crv: 'Ed25519', x: url(edPublic)};
  await same('ext is a boolean', () => s.importKey('jwk', {...edJwk, ext: 0}, 'Ed25519', true, ['verify']), 'DataError');
  await same('key_ops is a sequence', () => s.importKey('jwk', {...edJwk, key_ops: 5}, 'Ed25519', true, ['verify']), 'TypeError');
  await same('a derived HMAC key needs a known hash', async () => {
    const pair = await s.generateKey('X25519', false, ['deriveKey']);
    return s.deriveKey({name: 'X25519', public: pair.publicKey}, pair.privateKey, {name: 'HMAC', hash: 'MD5'}, true, ['sign']);
  }, 'NotSupportedError');

  // What supports() promises has to work, and what it denies is not supported.
  const source = await s.importKey('raw', raw, 'PBKDF2', false, ['deriveBits', 'deriveKey']).catch(() => wrapper);
  const PBKDF2 = {name: 'PBKDF2', hash: 'SHA-1', salt: iv, iterations: 1};
  const agrees = (name, op, alg, wanted, run) => same(`supports() agrees: ${name}`, async () => {
    const result = await run().then(() => 'works', e => e.name);
    return result === (SubtleCrypto.supports(op, alg, wanted) ? 'works' : 'NotSupportedError');
  }, true);
  const long = {name: 'HMAC', hash: 'SHA-1', length: 600000}, many = {...PBKDF2, iterations: 2 ** 31}, large = 2 ** 27 + 8;
  await agrees('a short key', 'deriveKey', PBKDF2, {...long, length: 512}, () => s.deriveKey(PBKDF2, source, {...long, length: 512}, true, ['sign']));
  await agrees('a long key', 'deriveKey', PBKDF2, long, () => s.deriveKey(PBKDF2, source, long, true, ['sign']));
  await agrees('many iterations', 'deriveBits', many, 0, () => s.deriveBits(many, source, 0));
  await agrees('many bits', 'deriveBits', PBKDF2, large, () => s.deriveBits(PBKDF2, source, large));
  return out;
}

try {
  if (process.env.COMPARE_CHROMIUM) browser = await chromium.launch({executablePath: process.env.COMPARE_CHROMIUM, args: ['--no-sandbox']});
  else {
    const native = process.env.KS_HOST;
    host = spawn(native || process.execPath, [...(native ? [] : [fileURLToPath(new URL('../host/ks-serve.mjs', import.meta.url))]), '--port', '0'], {stdio: ['ignore', 'pipe', 'inherit']});
    const [line] = await once(host.stdout, 'data');
    browser = await chromium.connectOverCDP(/ws:\S+/.exec(String(line))[0]);
  }
  const open = async () => {
    const page = await (await browser.newContext()).newPage();
    page.setDefaultTimeout(20000);
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    return page;
  };
  const page = await open(), other = await open();
  for (const [name, got, want] of await page.evaluate(answers)) check(name, got, want);

  // Another page goes on while one waits for a slow answer.
  const slow = {
    'PBKDF2': async () => {
      const base = await crypto.subtle.importKey('raw', new Uint8Array(8), 'PBKDF2', false, ['deriveBits']);
      return () => crypto.subtle.deriveBits({name: 'PBKDF2', hash: 'SHA-256', salt: new Uint8Array(8), iterations: 5000000}, base, 256);
    },
    'RSA keys': () => () => Promise.all(Array.from({length: 6}, () => crypto.subtle.generateKey({name: 'RSA-PSS', hash: 'SHA-256', modulusLength: 4096, publicExponent: new Uint8Array([1, 0, 1])}, true, ['sign']))),
  };
  for (const [name, start] of Object.entries(slow)) {
    await page.evaluate(`(async () => { window.state = 'working'; const run = await (${start})(); run().then(() => state = 'done', e => state = e.name); })()`);
    await other.evaluate(() => 1);
    check(`${name}: another page goes on`, await page.evaluate(() => state), 'working');
    await page.waitForFunction(() => state !== 'working', null, {timeout: 60000});
    check(`${name}: the answer comes`, await page.evaluate(() => state), 'done');
  }
  console.log(`${passed} passed, ${failed} failed`);
} catch (e) {
  failed++; console.log(e.message);
} finally {
  await browser?.close();
  host?.kill();
  server.close();
}
process.exitCode = failed ? 1 : 0;
