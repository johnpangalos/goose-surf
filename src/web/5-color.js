// -------------------------------------------------------------- colours
// Reads a CSS colour: [red, green, blue (0 to 255), alpha], or null. `own`
// stands for currentcolor.
const NUM = '[-+]?(?:\\d*\\.)?\\d+(?:e[-+]?\\d+)?', ONE = new RegExp(`^(${NUM})(%|deg|grad|rad|turn)?$`, 'i');
const gammaOf = x => { const a = Math.abs(x), y = a <= 0.0031308 ? 12.92 * a : 1.055 * a ** (1 / 2.4) - 0.055; return (x < 0 ? -y : y) * 255; };
const fromOklab = (l, a, b, al) => {
  const p = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3, q = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3, r = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [gammaOf(4.0767416621 * p - 3.3077115913 * q + 0.2309699292 * r), gammaOf(-1.2684380046 * p + 2.6097574011 * q - 0.3413193965 * r), gammaOf(-0.0041960863 * p - 0.7034186147 * q + 1.707614701 * r), al];
};
const fromXYZ = (x, y, z, al) => [gammaOf(3.2409699419 * x - 1.5373831776 * y - 0.4986107603 * z), gammaOf(-0.9692436363 * x + 1.8759675015 * y + 0.0415550574 * z), gammaOf(0.0556300797 * x - 0.2039769589 * y + 1.0569715142 * z), al];
const fromLab = (l, a, b, al) => {
  const f1 = (l + 16) / 116, f0 = a / 500 + f1, f2 = f1 - b / 200, e = 216 / 24389, k = 24389 / 27;
  const x = (f0 ** 3 > e ? f0 ** 3 : (116 * f0 - 16) / k) * 0.9642956764, y = l > k * e ? f1 ** 3 : l / k, z = (f2 ** 3 > e ? f2 ** 3 : (116 * f2 - 16) / k) * 0.8251046025;
  return fromXYZ(0.9554734527 * x - 0.0230985369 * y + 0.0632593087 * z, -0.0283697069 * x + 1.0099954580 * y + 0.0210413990 * z, 0.0123140016 * x - 0.0205076964 * y + 1.3303659366 * z, al);
};
const fromHSL = (h, s, l, al) => { const f = n => { const k = (n + h / 30) % 12; return (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))) * 255; }; return [f(0), f(8), f(4), al]; };
const parseColor = (text, own) => {
  const t = lc(text.trim());
  if (t === 'transparent') return [0, 0, 0, 0];
  if (t === 'currentcolor') return own || [0, 0, 0, 1];
  if (t[0] === '#') {
    if (!/^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/.test(t)) return null;
    const h = t.length < 6 ? [...t.slice(1)].map(c => c + c) : t.slice(1).match(/../g), n = h.map(x => parseInt(x, 16));
    return [n[0], n[1], n[2], n.length > 3 ? n[3] / 255 : 1];
  }
  if (/^[a-z]+$/.test(t)) { const c = $.colorName(t); return c < 0 ? SYSTEM_COLORS[t] || null : [(c >>> 24) & 255, (c >>> 16) & 255, (c >>> 8) & 255, 1]; }
  const m = /^(rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(([^()]*)\)$/.exec(t);
  if (!m) return null;
  let name = m[1], body = m[2].trim(), space = '';
  if (name === 'color') { const s = /^(srgb|srgb-linear|display-p3|xyz|xyz-d65)\s+/.exec(body); if (!s) return null; space = s[1]; body = body.slice(s[0].length); }
  const old = body.includes(',');
  let parts, alpha;
  if (old) {
    if (!/^(rgb|hsl)/.test(name)) return null;
    parts = body.split(',').map(x => x.trim());
    if (parts.length < 3 || parts.length > 4) return null;
    alpha = parts[3];
  } else {
    const [a, b, ...more] = body.split('/');
    if (more.length) return null;
    parts = a.trim().split(/\s+/);
    if (parts.length !== 3) return null;
    if (b !== undefined) { alpha = b.trim(); if (!alpha) return null; }
  }
  const read = s => { if (s === 'none') return old ? null : { n: 0, u: '' }; const r = ONE.exec(s); return r ? { n: +r[1], u: r[2] || '' } : null; };
  const v = parts.slice(0, 3).map(read);
  if (v.includes(null)) return null;
  let al = 1;
  if (alpha !== undefined) { const a = read(alpha); if (!a || (a.u !== '' && a.u !== '%')) return null; al = Math.max(0, Math.min(1, a.u ? a.n / 100 : a.n)); }
  const plain = x => x.u === '' || x.u === '%', hue = x => (x.u === '%' ? null : x.n * (TURN[x.u] || 1)), scaled = (x, full) => (x.u === '%' ? x.n / 100 * full : x.n);
  if (name.startsWith('rgb')) {
    if (!v.every(plain) || (old && !v.every(x => x.u === v[0].u))) return null;
    return [...v.map(x => Math.max(0, Math.min(255, scaled(x, 255)))), al];
  }
  if (space) {
    if (!v.every(plain)) return null;
    const [r, g, b] = v.map(x => scaled(x, 1));
    if (space === 'srgb') return [r * 255, g * 255, b * 255, al];
    if (space === 'srgb-linear') return [gammaOf(r), gammaOf(g), gammaOf(b), al];
    if (space !== 'display-p3') return fromXYZ(r, g, b, al);
    const [x, y, z] = [r, g, b].map(c => { const a = Math.abs(c), l = a <= 0.04045 ? a / 12.92 : ((a + 0.055) / 1.055) ** 2.4; return c < 0 ? -l : l; });
    return fromXYZ(0.4865709486 * x + 0.2656676932 * y + 0.1982172852 * z, 0.2289745641 * x + 0.6917385218 * y + 0.0792869141 * z, 0.0451133819 * y + 1.0439443689 * z, al);
  }
  if (name.startsWith('hsl') || name === 'hwb') {
    let h = hue(v[0]);
    if (h === null || !plain(v[1]) || !plain(v[2]) || (old && (v[1].u !== '%' || v[2].u !== '%'))) return null;
    h = ((h % 360) + 360) % 360;
    if (name === 'hwb') {
      let w = Math.max(0, v[1].n / 100), b = Math.max(0, v[2].n / 100);
      if (w + b >= 1) { const g = w / (w + b) * 255; return [g, g, g, al]; }
      return [...fromHSL(h, 1, 0.5, 1).slice(0, 3).map(c => c * (1 - w - b) + w * 255), al];
    }
    return fromHSL(h, Math.max(0, Math.min(1, v[1].n / 100)), Math.max(0, Math.min(1, v[2].n / 100)), al);
  }
  const ok = name.startsWith('ok'), full = ok ? 0.4 : name === 'lab' ? 125 : 150, round = name.endsWith('lch');
  if (!plain(v[0]) || !plain(v[1])) return null;
  const l = Math.max(0, Math.min(ok ? 1 : 100, scaled(v[0], ok ? 1 : 100)));
  let a = scaled(v[1], full), b;
  if (round) { const h = hue(v[2]); if (h === null) return null; const c = Math.max(0, a), r = h * Math.PI / 180; a = c * Math.cos(r); b = c * Math.sin(r); } else { if (!plain(v[2])) return null; b = scaled(v[2], full); }
  return ok ? fromOklab(l, a, b, al) : fromLab(l, a, b, al);
};
const SYSTEM_COLORS = { accentcolor: [0, 117, 255, 1], accentcolortext: [255, 255, 255, 1], activetext: [255, 0, 0, 1], buttonborder: [0, 0, 0, 1], buttonface: [239, 239, 239, 1], buttontext: [0, 0, 0, 1], canvas: [255, 255, 255, 1], canvastext: [0, 0, 0, 1], field: [255, 255, 255, 1], fieldtext: [0, 0, 0, 1], graytext: [128, 128, 128, 1], highlight: [0, 120, 215, 1], highlighttext: [255, 255, 255, 1], linktext: [0, 0, 238, 1], mark: [255, 255, 0, 1], marktext: [0, 0, 0, 1], selecteditem: [0, 120, 215, 1], selecteditemtext: [255, 255, 255, 1], visitedtext: [85, 26, 139, 1] };
const alphaText = a => { const n = Math.round(a * 255), two = Math.round(n * 100 / 255) / 100; return String(Math.round(two * 255) === n ? two : Math.round(n * 1000 / 255) / 1000); };
// As a canvas serializes it.
const colorText = ([r, g, b, a]) => {
  const n = [r, g, b].map(x => Math.max(0, Math.min(255, Math.round(x))));
  return a >= 1 ? '#' + n.map(x => x.toString(16).padStart(2, '0')).join('') : `rgba(${n.join(', ')}, ${alphaText(a)})`;
};
