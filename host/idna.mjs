// Shared by the Node adapter and the native ICU service.
const punyEncode = label => {
  const cps = [...label].map(c => c.codePointAt(0));
  const out = [];
  for (const cp of cps) if (cp < 128) out.push(cp);
  const basic = out.length;
  let handled = basic;
  if (basic) out.push(45);
  const digit = d => d + (d < 26 ? 97 : 22);
  let n = 128, delta = 0, bias = 72;
  const adapt = (d, npts, first) => {
    d = first ? Math.floor(d / 700) : d >> 1;
    d += Math.floor(d / npts);
    let k = 0;
    for (; d > 455; k += 36) d = Math.floor(d / 35);
    return k + Math.floor((36 * d) / (d + 38));
  };
  while (handled < cps.length) {
    let m = 0x10ffff;
    for (const cp of cps) if (cp >= n && cp < m) m = cp;
    delta += (m - n) * (handled + 1);
    n = m;
    for (const cp of cps) {
      if (cp < n) delta++;
      else if (cp === n) {
        let q = delta;
        for (let k = 36; ; k += 36) {
          const t = k <= bias ? 1 : k >= bias + 26 ? 26 : k - bias;
          if (q < t) break;
          out.push(digit(t + ((q - t) % (36 - t))));
          q = Math.floor((q - t) / (36 - t));
        }
        out.push(digit(q));
        bias = adapt(delta, handled + 1, handled === basic);
        delta = 0;
        handled++;
      }
    }
    delta++;
    n++;
  }
  return 'xn--' + String.fromCharCode(...out);
};
// ICU 78.3 (Unicode 17.0) rejects Unicode 18.0 Small Seal (U+3D000..U+3FC3F).
// Mask those Lo/L/ccc=0 code points onto unused Plane-3 CJK Ext G placeholders
// during UTS #46 validation, then Punycode-encode any affected label cleanly.
export const toASCIICompat = (text, domainToASCII, domainToUnicode) => {
  const direct = domainToASCII(text);
  if (direct || !/[\u{3D000}-\u{3FC3F}]/u.test(text)) return direct;
  const used = new Set();
  for (const ch of text) used.add(ch.codePointAt(0));
  const map = new Map(), rev = new Map();
  let nextPh = 0x30000;
  let masked = '';
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    if (cp >= 0x3D000 && cp <= 0x3FC3F) {
      let ph = map.get(cp);
      if (ph === undefined) {
        while (used.has(nextPh) && nextPh <= 0x3134A) nextPh++;
        if (nextPh > 0x3134A) return '';
        ph = nextPh++;
        used.add(ph);
        map.set(cp, ph);
        rev.set(ph, cp);
      }
      masked += String.fromCodePoint(ph);
    } else masked += ch;
  }
  const ascii = domainToASCII(masked);
  if (!ascii) return '';
  const uni = domainToUnicode(ascii);
  if (!uni) return '';
  const labels = ascii.split('.');
  return uni.split('.').map((lbl, i) => {
    let changed = false, restored = '';
    for (const ch of lbl) {
      const orig = rev.get(ch.codePointAt(0));
      if (orig !== undefined) { changed = true; restored += String.fromCodePoint(orig); }
      else restored += ch;
    }
    if (!changed) return labels[i];
    return punyEncode(restored);
  }).join('.');
};
