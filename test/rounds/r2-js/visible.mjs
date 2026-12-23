// Visible cases for the r2-js tasks.
export default {
  'crypto-ecdh': {
    'two parties derive the same bits on P-256': `
      const gen = () => crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
      const a = await gen(), b = await gen();
      const x = await crypto.subtle.deriveBits({ name: 'ECDH', public: b.publicKey }, a.privateKey, 256);
      const y = await crypto.subtle.deriveBits({ name: 'ECDH', public: a.publicKey }, b.privateKey, 256);
      same([...new Uint8Array(x)], [...new Uint8Array(y)]);
      same(x.byteLength, 32);`,
    'keys round-trip and derive an AES key': `
      const alg = { name: 'ECDH', namedCurve: 'P-384' };
      const a = await crypto.subtle.generateKey(alg, true, ['deriveKey']);
      const jwk = await crypto.subtle.exportKey('jwk', a.privateKey);
      same([jwk.kty, jwk.crv], ['EC', 'P-384']);
      const raw = await crypto.subtle.exportKey('raw', a.publicKey);
      same(raw.byteLength, 97);
      const pub = await crypto.subtle.importKey('raw', raw, alg, true, []);
      const priv = await crypto.subtle.importKey('jwk', jwk, alg, false, ['deriveKey']);
      const k = await crypto.subtle.deriveKey({ name: 'ECDH', public: pub }, priv, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
      same(k.algorithm.length, 256);`,
  },
  'crypto-curve25519': {
    'Ed25519 signs and verifies': `
      const k = await crypto.subtle.generateKey('Ed25519', false, ['sign', 'verify']);
      const data = new TextEncoder().encode('hello');
      const sig = await crypto.subtle.sign('Ed25519', k.privateKey, data);
      same(sig.byteLength, 64);
      same(await crypto.subtle.verify('Ed25519', k.publicKey, sig, data), true);
      same(await crypto.subtle.verify('Ed25519', k.publicKey, sig, new Uint8Array(1)), false);`,
    'X25519 agrees on a secret': `
      const gen = () => crypto.subtle.generateKey('X25519', false, ['deriveBits']);
      const a = await gen(), b = await gen();
      const x = await crypto.subtle.deriveBits({ name: 'X25519', public: b.publicKey }, a.privateKey, 256);
      const y = await crypto.subtle.deriveBits({ name: 'X25519', public: a.publicKey }, b.privateKey, 256);
      same([...new Uint8Array(x)], [...new Uint8Array(y)]);`,
  },
  'crypto-rsa-oaep-wrap': {
    'RSA-OAEP encrypts and decrypts': `
      const k = await crypto.subtle.generateKey({ name: 'RSA-OAEP', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, false, ['encrypt', 'decrypt']);
      const c = await crypto.subtle.encrypt({ name: 'RSA-OAEP' }, k.publicKey, new Uint8Array([1, 2, 3]));
      same(c.byteLength, 256);
      same([...new Uint8Array(await crypto.subtle.decrypt({ name: 'RSA-OAEP' }, k.privateKey, c))], [1, 2, 3]);`,
    'an AES-GCM key wraps an HMAC key': `
      const iv = new Uint8Array(12), hmac = { name: 'HMAC', hash: 'SHA-256' };
      const w = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 128 }, false, ['wrapKey', 'unwrapKey']);
      const k = await crypto.subtle.generateKey(hmac, true, ['sign']);
      const data = await crypto.subtle.wrapKey('jwk', k, w, { name: 'AES-GCM', iv });
      const back = await crypto.subtle.unwrapKey('jwk', data, w, { name: 'AES-GCM', iv }, hmac, true, ['sign']);
      same((await crypto.subtle.exportKey('jwk', back)).k, (await crypto.subtle.exportKey('jwk', k)).k);`,
  },
  'perf-resource-sizes': {
    'a fetch reports its sizes and protocol': { serve: { '/d.txt': ['text/plain', 'x'.repeat(1234)] }, body: `
      await (await fetch('/d.txt')).text();
      const e = await until(() => performance.getEntriesByName(location.origin + '/d.txt')[0]);
      same([e.encodedBodySize, e.decodedBodySize, e.transferSize, e.nextHopProtocol], [1234, 1234, 1534, 'http/1.1']);
      need(e.requestStart > 0 && e.requestStart <= e.responseStart, 'requestStart ' + e.requestStart);` },
  },
  'perf-lcp': {
    'a text block is reported': `
      need(PerformanceObserver.supportedEntryTypes.includes('largest-contentful-paint'), 'supported');
      html('<h1>Hello there, world</h1>');
      const seen = [];
      new PerformanceObserver(l => seen.push(...l.getEntries())).observe({ type: 'largest-contentful-paint', buffered: true });
      const e = await until(() => seen.at(-1));
      same([e.entryType, e.element.tagName, e.url], ['largest-contentful-paint', 'H1', '']);
      need(e.size > 0 && e.startTime > 0 && e.renderTime > 0, 'size and times');`,
  },
  'perf-event-timing': {
    'a slow key handler shows up as first-input and event': {
      body: `
        html('<input>').focus();
        $('input').onkeydown = () => { const t = performance.now(); while (performance.now() < t + 130); };
        window.first = []; window.events = [];
        new PerformanceObserver(l => first.push(...l.getEntries())).observe({ type: 'first-input', buffered: true });
        new PerformanceObserver(l => events.push(...l.getEntries())).observe({ type: 'event' });`,
      press: 'a',
      then: `
        const e = await until(() => events.find(e => e.name === 'keydown'));
        need(e.duration >= 128, 'duration ' + e.duration);
        need(e.processingEnd - e.processingStart >= 120, 'processing');
        need(e.interactionId > 0, 'interactionId');
        same([first.length, first[0].entryType, first[0].target.tagName], [1, 'first-input', 'INPUT']);` },
  },
};
