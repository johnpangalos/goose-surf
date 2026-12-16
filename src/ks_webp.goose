// WebP images: the lossless kind (VP8L), the lossy kind (a VP8 key frame, RFC
// 6386) with an alpha channel beside it, and the first frame of moving ones.
import ks_image;

// ------------------------------------------------------------ lossless
const WL_ORDER: i64[19] = [17, 18, 0, 1, 2, 3, 4, 5, 16, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];
// Where the 120 nearest distances are: how many rows up, and 8 less how many
// columns left.
const WL_PLACES: const u8[:] = "1807171928062729161a262a38053739151b363a252b48044749141c353b464a242c58454b343c035759131d565a232d444c555b333d68026769121e666a222e545c434d656b323e78017779535d111f646c424e767a212f757b313f636d525e00747c414f1020626e30737d515f40727e616f50717f6070";
// A code from the lengths in es.hlen: its place in es.whuf.
fn wl_build(es: Es&) -> i64 {
    let t = es.whuf.len;
    var some: i64 = 0;
    var which: i64 = 0;
    for l, s in es.hlen { if l > 0 { some += 1; which = s; } }
    if some < 2 { es.whuf.push(-1 - which); return t; }
    var count: i64[17] = [0; 17];
    for l in es.hlen { if l > 0 && l < 16 { count[l] = count[l] + 1; } }
    var next: i64[17] = [0; 17];
    for i in 1..16 { next[i + 1] = next[i] + count[i]; }
    for i in 16 { es.whuf.push(count[i]); }
    for i in some { es.whuf.push(0); }
    for l, s in es.hlen { if l > 0 && l < 16 { es.whuf[t + 16 + next[l]] = s; next[l] = next[l] + 1; } }
    return t;
}
fn wl_code(es: const Es&, b: BitIn&, t: i64) -> i64 {
    let one = es.whuf[t];
    if one < 0 { return -1 - one; }
    var code: i64 = 0; var first: i64 = 0; var index: i64 = 0;
    for l in 1..16 {
        if b.n == 0 { code = code | bi_bits(es, b, 1); }
        else { code = code | (b.acc & 1); b.acc = b.acc >> 1; b.n -= 1; }
        let count = es.whuf[t + l];
        if code - count < first { return es.whuf[t + 16 + index + (code - first)]; }
        index += count;
        first = (first + count) << 1;
        code = code << 1;
    }
    b.bad = true;
    return 0;
}
// Reads a code for `size` symbols.
fn wl_table(es: Es&, b: BitIn&, size: i64) -> i64 {
    es.hlen.clear();
    if bi_bits(es, b, 1) != 0 {
        es.hlen.resize(max(size, 256), 0);
        let two = bi_bits(es, b, 1) != 0;
        let k = if bi_bits(es, b, 1) != 0 { 8 } else { 1 };
        let a = bi_bits(es, b, k);
        es.hlen[a] = 1;
        if two { let c = bi_bits(es, b, 8); es.hlen[c] = 1; }
        return wl_build(es);
    }
    es.hlen.resize(19, 0);
    for i in 4 + bi_bits(es, b, 4) { let l = bi_bits(es, b, 3); es.hlen[WL_ORDER[i]] = l; }
    let t = wl_build(es);
    var left = size;
    if bi_bits(es, b, 1) != 0 { let k = 2 + 2 * bi_bits(es, b, 3); left = 2 + bi_bits(es, b, k); }
    es.hlen.clear();
    var last: i64 = 8;
    while es.hlen.len < size && left > 0 && !b.bad {
        left -= 1;
        let s = wl_code(es, b, t);
        if s < 16 { es.hlen.push(s); if s != 0 { last = s; } continue; }
        var n: i64 = 0;
        var v: i64 = 0;
        if s == 16 { n = 3 + bi_bits(es, b, 2); v = last; }
        else if s == 17 { n = 3 + bi_bits(es, b, 3); }
        else { n = 11 + bi_bits(es, b, 7); }
        for i in n { if es.hlen.len < size { es.hlen.push(v); } }
    }
    while es.hlen.len < size { es.hlen.push(0); }
    es.whuf.resize(t, 0);
    return wl_build(es);
}
fn wl_value(es: const Es&, b: BitIn&, s: i64) -> i64 {
    if s < 4 { return s + 1; }
    let k = (s - 2) >> 1;
    return ((2 + (s & 1)) << k) + bi_bits(es, b, k) + 1;
}
// The pixels of an image, put on es.wpix: where they start, or -1.
recursive fn wl_image(es: Es&, b: BitIn&, xs: i64, ys: i64, whole: bool) -> i64 {
    var kept: i64 = 0;
    if bi_bits(es, b, 1) != 0 { kept = bi_bits(es, b, 4); if kept < 1 || kept > 11 { return -1; } }
    var meta: i64 = -1;
    var shift: i64 = 0;
    var mw: i64 = 0;
    var groups: i64 = 1;
    if whole && bi_bits(es, b, 1) != 0 {
        shift = bi_bits(es, b, 3) + 2;
        mw = (xs + (1 << shift) - 1) >> shift;
        let mh = (ys + (1 << shift) - 1) >> shift;
        meta = wl_image(es, b, mw, mh, false);
        if meta < 0 { return -1; }
        for i in mw * mh { let c = (es.wpix[meta + i] >> 8) & 0xFFFF; es.wpix[meta + i] = c; groups = max(groups, c + 1); }
    }
    let tabs = es.wtab.len;
    for g in groups {
        for k in 5 {
            var size: i64 = 256;
            if k == 0 { size = 280; if kept > 0 { size += 1 << kept; } } else if k == 4 { size = 40; }
            let t = wl_table(es, b, size);
            if b.bad { return -1; }
            es.wtab.push(t);
        }
    }
    let from = es.wpix.len;
    let total = xs * ys;
    var cache: i64 = 0;
    if kept > 0 { cache = es.wcache.len; es.wcache.resize(cache + (1 << kept), 0); }
    var i: i64 = 0;
    var g = tabs;
    while i < total {
        if meta >= 0 { let x = i % xs; let y = i / xs; g = tabs + es.wpix[meta + (y >> shift) * mw + (x >> shift)] * 5; }
        let s = wl_code(es, b, es.wtab[g]);
        if s < 256 {
            let r = wl_code(es, b, es.wtab[g + 1]);
            let u = wl_code(es, b, es.wtab[g + 2]);
            let a = wl_code(es, b, es.wtab[g + 3]);
            let px = (a << 24) | (r << 16) | (s << 8) | u;
            es.wpix.push(px);
            if kept > 0 { es.wcache[cache + wl_slot(px, kept)] = px; }
            i += 1;
        }
        else if s < 280 {
            let n = wl_value(es, b, s - 256);
            let ds = wl_code(es, b, es.wtab[g + 4]);
            if ds >= 40 { return -1; }
            let d = wl_value(es, b, ds);
            var dist = d - 120;
            if d <= 120 {
                let c = hex_at(WL_PLACES, d - 1);
                dist = max(1, (c >> 4) * xs + 8 - (c & 15));
            }
            if dist > i || n > total - i { return -1; }
            for k in n {
                let px = es.wpix[es.wpix.len - dist];
                es.wpix.push(px);
                if kept > 0 { es.wcache[cache + wl_slot(px, kept)] = px; }
            }
            i += n;
        }
        else {
            if kept == 0 || s - 280 >= 1 << kept { return -1; }
            let px = es.wcache[cache + s - 280];
            es.wpix.push(px);
            i += 1;
        }
        if b.bad { return -1; }
    }
    es.wtab.resize(tabs, 0);
    return from;
}
fn wl_slot(px: i64, bits: i64) -> i64 { return ((0x1E35A7BD * px) & 0xFFFFFFFF) >> (32 - bits); }
fn wl_add(a: i64, b: i64) -> i64 {
    return (((a & 0xFF00FF00) + (b & 0xFF00FF00)) & 0xFF00FF00) | (((a & 0x00FF00FF) + (b & 0x00FF00FF)) & 0x00FF00FF);
}
fn wl_mean(a: i64, b: i64) -> i64 { return (((a ^ b) & 0xFEFEFEFE) >> 1) + (a & b); }
fn wl_part(v: i64, k: i64) -> i64 { return (v >> (k * 8)) & 255; }
fn wl_guess(mode: i64, l: i64, t: i64, tr: i64, tl: i64) -> i64 {
    if mode == 1 { return l; }
    if mode == 2 { return t; }
    if mode == 3 { return tr; }
    if mode == 4 { return tl; }
    if mode == 5 { return wl_mean(wl_mean(l, tr), t); }
    if mode == 6 { return wl_mean(l, tl); }
    if mode == 7 { return wl_mean(l, t); }
    if mode == 8 { return wl_mean(tl, t); }
    if mode == 9 { return wl_mean(t, tr); }
    if mode == 10 { return wl_mean(wl_mean(l, tl), wl_mean(t, tr)); }
    if mode == 11 {
        // whichever is nearer to l + t - tl
        var pl: i64 = 0;
        var pt: i64 = 0;
        for k in 4 { let p = wl_part(l, k) + wl_part(t, k) - wl_part(tl, k); pl += abs_i(p - wl_part(l, k)); pt += abs_i(p - wl_part(t, k)); }
        if pl < pt { return l; }
        return t;
    }
    if mode == 12 || mode == 13 {
        var v: i64 = 0;
        for k in 4 {
            var x: i64 = 0;
            if mode == 12 { x = wl_part(l, k) + wl_part(t, k) - wl_part(tl, k); }
            else { let m = (wl_part(l, k) + wl_part(t, k)) >> 1; x = m + (m - wl_part(tl, k)) / 2; }
            v = v | (max(0, min(255, x)) << (k * 8));
        }
        return v;
    }
    return 0xFF000000;
}
fn wl_signed(v: i64) -> i64 { if v >= 128 { return v - 256; } return v; }
fn wl_shift(t: i64, c: i64) -> i64 { return (wl_signed(t & 255) * wl_signed(c & 255)) >> 5; }
// The image that es.isrc[from..end] has past its header: where its w x h
// pixels start on es.wpix, or -1.
fn wl_pixels(es: Es&, b: BitIn&, w: i64, h: i64) -> i64 {
    var kinds: i64[4] = [0; 4];
    var bits: i64[4] = [0; 4];
    var data: i64[4] = [0; 4];
    var wide: i64[4] = [0; 4];
    var n: i64 = 0;
    var xs = w;
    while bi_bits(es, b, 1) != 0 {
        if n == 4 || b.bad { return -1; }
        let kind = bi_bits(es, b, 2);
        kinds[n] = kind;
        wide[n] = xs;
        if kind < 2 {
            let k = bi_bits(es, b, 3) + 2;
            bits[n] = k;
            let at = wl_image(es, b, (xs + (1 << k) - 1) >> k, (h + (1 << k) - 1) >> k, false);
            if at < 0 { return -1; }
            data[n] = at;
        }
        else if kind == 3 {
            let size = bi_bits(es, b, 8) + 1;
            let at = wl_image(es, b, size, 1, false);
            if at < 0 { return -1; }
            for i in 1..size { let v = wl_add(es.wpix[at + i], es.wpix[at + i - 1]); es.wpix[at + i] = v; }
            data[n] = at;
            // past the colours there are, nothing
            es.wpix.resize(at + 256, 0);
            for i in size..256 { es.wpix[at + i] = 0; }
            if size <= 2 { bits[n] = 3; } else if size <= 4 { bits[n] = 2; } else if size <= 16 { bits[n] = 1; }
            xs = (xs + (1 << bits[n]) - 1) >> bits[n];
        }
        n += 1;
    }
    var at = wl_image(es, b, xs, h, true);
    if at < 0 { return -1; }
    while n > 0 {
        n -= 1;
        let kind = kinds[n];
        let k = bits[n];
        let xw = wide[n];
        let d = data[n];
        if kind == 0 {
            let tw = (xw + (1 << k) - 1) >> k;
            for y in h { for x in xw {
                let i = at + y * xw + x;
                var guess: i64 = 0xFF000000;
                if y == 0 { if x > 0 { guess = es.wpix[i - 1]; } }
                else if x == 0 { guess = es.wpix[i - xw]; }
                else {
                    let mode = (es.wpix[d + (y >> k) * tw + (x >> k)] >> 8) & 15;
                    guess = wl_guess(mode, es.wpix[i - 1], es.wpix[i - xw], es.wpix[i - xw + 1], es.wpix[i - xw - 1]);
                }
                let v = wl_add(es.wpix[i], guess);
                es.wpix[i] = v;
            } }
        }
        else if kind == 1 {
            let tw = (xw + (1 << k) - 1) >> k;
            for y in h { for x in xw {
                let i = at + y * xw + x;
                let c = es.wpix[d + (y >> k) * tw + (x >> k)];
                let p = es.wpix[i];
                let g = wl_part(p, 1);
                let r = (wl_part(p, 2) + wl_shift(c, g)) & 255;
                let u = (wl_part(p, 0) + wl_shift(c >> 8, g) + wl_shift(c >> 16, r)) & 255;
                es.wpix[i] = (p & 0xFF00FF00) | (r << 16) | u;
            } }
        }
        else if kind == 2 {
            for i in xw * h {
                let p = es.wpix[at + i];
                let g = wl_part(p, 1);
                es.wpix[at + i] = (p & 0xFF00FF00) | (((wl_part(p, 2) + g) & 255) << 16) | ((wl_part(p, 0) + g) & 255);
            }
        }
        else {
            let each: i64 = 8 >> k;
            let pw = (xw + (1 << k) - 1) >> k;
            let to = es.wpix.len;
            for y in h { for x in xw {
                let g = wl_part(es.wpix[at + y * pw + (x >> k)], 1);
                let v = es.wpix[d + ((g >> ((x & ((1 << k) - 1)) * each)) & ((1 << each) - 1))];
                es.wpix.push(v);
            } }
            at = to;
        }
    }
    return at;
}
fn wl_begin(es: Es&) { es.wpix.clear(); es.whuf.clear(); es.wtab.clear(); es.wcache.clear(); }

// ------------------------------------------------------------ lossy
struct VpBits { at: i64, end: i64, value: i64 = 0, range: i64 = 255, n: i64 = 0 }
fn vb(es: const Es&, b: VpBits&, p: i64) -> i64 {
    while b.n < 8 {
        var x: i64 = 0;
        if b.at < b.end { x = es.isrc[b.at] as i64; }
        b.at += 1;
        b.value = (b.value << 8) | x;
        b.n += 8;
    }
    let split = 1 + (((b.range - 1) * p) >> 8);
    let big = split << (b.n - 8);
    var r: i64 = 0;
    if b.value >= big { r = 1; b.value -= big; b.range -= split; } else { b.range = split; }
    while b.range < 128 { b.range = b.range << 1; b.n -= 1; }
    return r;
}
fn vb_num(es: const Es&, b: VpBits&, k: i64) -> i64 { var v: i64 = 0; for i in k { v = v * 2 + vb(es, b, 128); } return v; }
fn vb_signed(es: const Es&, b: VpBits&, k: i64) -> i64 { let v = vb_num(es, b, k); if vb(es, b, 128) != 0 { return -v; } return v; }
// A number that may be left out.
fn vb_maybe(es: const Es&, b: VpBits&, k: i64) -> i64 { if vb(es, b, 128) != 0 { return vb_signed(es, b, k); } return 0; }
const VP_ZIGZAG: i64[16] = [0, 1, 4, 8, 5, 2, 3, 6, 9, 12, 13, 10, 7, 11, 14, 15];
const VP_BANDS: i64[17] = [0, 1, 2, 3, 6, 4, 5, 6, 6, 6, 6, 6, 6, 6, 6, 7, 0];
const VP_CAT3: i64[3] = [173, 148, 140];
const VP_CAT4: i64[4] = [176, 155, 140, 135];
const VP_CAT5: i64[5] = [180, 157, 141, 134, 130];
const VP_CAT6: i64[11] = [254, 254, 243, 230, 196, 177, 153, 140, 133, 130, 129];
// The chances of each of the ways to foretell a small block, after those
// above and to its left; of the chances of numbers changing; those chances;
// and what numbers are multiplied by.
const VP_MODES: i64[900] = [231, 120, 48, 89, 115, 113, 120, 152, 112, 152, 179, 64, 126, 170, 118, 46, 70, 95, 175, 69, 143, 80, 85, 82, 72, 155, 103, 56, 58, 10, 171, 218, 189, 17, 13, 152, 144, 71, 10, 38, 171, 213, 144, 34, 26, 114, 26, 17, 163, 44, 195, 21, 10, 173, 121, 24, 80, 195, 26, 62, 44, 64, 85, 170, 46, 55, 19, 136, 160, 33, 206, 71, 63, 20, 8, 114, 114, 208, 12, 9, 226, 81, 40, 11, 96, 182, 84, 29, 16, 36, 134, 183, 89, 137, 98, 101, 106, 165, 148, 72, 187, 100, 130, 157, 111, 32, 75, 80, 66, 102, 167, 99, 74, 62, 40, 234, 128, 41, 53, 9, 178, 241, 141, 26, 8, 107, 104, 79, 12, 27, 217, 255, 87, 17, 7, 74, 43, 26, 146, 73, 166, 49, 23, 157, 65, 38, 105, 160, 51, 52, 31, 115, 128, 87, 68, 71, 44, 114, 51, 15, 186, 23, 47, 41, 14, 110, 182, 183, 21, 17, 194, 66, 45, 25, 102, 197, 189, 23, 18, 22, 88, 88, 147, 150, 42, 46, 45, 196, 205, 43, 97, 183, 117, 85, 38, 35, 179, 61, 39, 53, 200, 87, 26, 21, 43, 232, 171, 56, 34, 51, 104, 114, 102, 29, 93, 77, 107, 54, 32, 26, 51, 1, 81, 43, 31, 39, 28, 85, 171, 58, 165, 90, 98, 64, 34, 22, 116, 206, 23, 34, 43, 166, 73, 68, 25, 106, 22, 64, 171, 36, 225, 114, 34, 19, 21, 102, 132, 188, 16, 76, 124, 62, 18, 78, 95, 85, 57, 50, 48, 51, 193, 101, 35, 159, 215, 111, 89, 46, 111, 60, 148, 31, 172, 219, 228, 21, 18, 111, 112, 113, 77, 85, 179, 255, 38, 120, 114, 40, 42, 1, 196, 245, 209, 10, 25, 109, 100, 80, 8, 43, 154, 1, 51, 26, 71, 88, 43, 29, 140, 166, 213, 37, 43, 154, 61, 63, 30, 155, 67, 45, 68, 1, 209, 142, 78, 78, 16, 255, 128, 34, 197, 171, 41, 40, 5, 102, 211, 183, 4, 1, 221, 51, 50, 17, 168, 209, 192, 23, 25, 82, 125, 98, 42, 88, 104, 85, 117, 175, 82, 95, 84, 53, 89, 128, 100, 113, 101, 45, 75, 79, 123, 47, 51, 128, 81, 171, 1, 57, 17, 5, 71, 102, 57, 53, 41, 49, 115, 21, 2, 10, 102, 255, 166, 23, 6, 38, 33, 13, 121, 57, 73, 26, 1, 85, 41, 10, 67, 138, 77, 110, 90, 47, 114, 101, 29, 16, 10, 85, 128, 101, 196, 26, 57, 18, 10, 102, 102, 213, 34, 20, 43, 117, 20, 15, 36, 163, 128, 68, 1, 26, 138, 31, 36, 171, 27, 166, 38, 44, 229, 67, 87, 58, 169, 82, 115, 26, 59, 179, 63, 59, 90, 180, 59, 166, 93, 73, 154, 40, 40, 21, 116, 143, 209, 34, 39, 175, 57, 46, 22, 24, 128, 1, 54, 17, 37, 47, 15, 16, 183, 34, 223, 49, 45, 183, 46, 17, 33, 183, 6, 98, 15, 32, 183, 65, 32, 73, 115, 28, 128, 23, 128, 205, 40, 3, 9, 115, 51, 192, 18, 6, 223, 87, 37, 9, 115, 59, 77, 64, 21, 47, 104, 55, 44, 218, 9, 54, 53, 130, 226, 64, 90, 70, 205, 40, 41, 23, 26, 57, 54, 57, 112, 184, 5, 41, 38, 166, 213, 30, 34, 26, 133, 152, 116, 10, 32, 134, 75, 32, 12, 51, 192, 255, 160, 43, 51, 39, 19, 53, 221, 26, 114, 32, 73, 255, 31, 9, 65, 234, 2, 15, 1, 118, 73, 88, 31, 35, 67, 102, 85, 55, 186, 85, 56, 21, 23, 111, 59, 205, 45, 37, 192, 55, 38, 70, 124, 73, 102, 1, 34, 98, 102, 61, 71, 37, 34, 53, 31, 243, 192, 69, 60, 71, 38, 73, 119, 28, 222, 37, 68, 45, 128, 34, 1, 47, 11, 245, 171, 62, 17, 19, 70, 146, 85, 55, 62, 70, 75, 15, 9, 9, 64, 255, 184, 119, 16, 37, 43, 37, 154, 100, 163, 85, 160, 1, 63, 9, 92, 136, 28, 64, 32, 201, 85, 86, 6, 28, 5, 64, 255, 25, 248, 1, 56, 8, 17, 132, 137, 255, 55, 116, 128, 58, 15, 20, 82, 135, 57, 26, 121, 40, 164, 50, 31, 137, 154, 133, 25, 35, 218, 51, 103, 44, 131, 131, 123, 31, 6, 158, 86, 40, 64, 135, 148, 224, 45, 183, 128, 22, 26, 17, 131, 240, 154, 14, 1, 209, 83, 12, 13, 54, 192, 255, 68, 47, 28, 45, 16, 21, 91, 64, 222, 7, 1, 197, 56, 21, 39, 155, 60, 138, 23, 102, 213, 85, 26, 85, 85, 128, 128, 32, 146, 171, 18, 11, 7, 63, 144, 171, 4, 4, 246, 35, 27, 10, 146, 174, 171, 12, 26, 128, 190, 80, 35, 99, 180, 80, 126, 54, 45, 85, 126, 47, 87, 176, 51, 41, 20, 32, 101, 75, 128, 139, 118, 146, 116, 128, 85, 56, 41, 15, 176, 236, 85, 37, 9, 62, 146, 36, 19, 30, 171, 255, 97, 27, 20, 71, 30, 17, 119, 118, 255, 17, 18, 138, 101, 38, 60, 138, 55, 70, 43, 26, 142, 138, 45, 61, 62, 219, 1, 81, 188, 64, 32, 41, 20, 117, 151, 142, 20, 21, 163, 112, 19, 12, 61, 195, 128, 48, 4, 24];
const VP_UPDATES: i64[1056] = [255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 176, 246, 255, 255, 255, 255, 255, 255, 255, 255, 255, 223, 241, 252, 255, 255, 255, 255, 255, 255, 255, 255, 249, 253, 253, 255, 255, 255, 255, 255, 255, 255, 255, 255, 244, 252, 255, 255, 255, 255, 255, 255, 255, 255, 234, 254, 254, 255, 255, 255, 255, 255, 255, 255, 255, 253, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 246, 254, 255, 255, 255, 255, 255, 255, 255, 255, 239, 253, 254, 255, 255, 255, 255, 255, 255, 255, 255, 254, 255, 254, 255, 255, 255, 255, 255, 255, 255, 255, 255, 248, 254, 255, 255, 255, 255, 255, 255, 255, 255, 251, 255, 254, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 253, 254, 255, 255, 255, 255, 255, 255, 255, 255, 251, 254, 254, 255, 255, 255, 255, 255, 255, 255, 255, 254, 255, 254, 255, 255, 255, 255, 255, 255, 255, 255, 255, 254, 253, 255, 254, 255, 255, 255, 255, 255, 255, 250, 255, 254, 255, 254, 255, 255, 255, 255, 255, 255, 254, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 217, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 225, 252, 241, 253, 255, 255, 254, 255, 255, 255, 255, 234, 250, 241, 250, 253, 255, 253, 254, 255, 255, 255, 255, 254, 255, 255, 255, 255, 255, 255, 255, 255, 255, 223, 254, 254, 255, 255, 255, 255, 255, 255, 255, 255, 238, 253, 254, 254, 255, 255, 255, 255, 255, 255, 255, 255, 248, 254, 255, 255, 255, 255, 255, 255, 255, 255, 249, 254, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 253, 255, 255, 255, 255, 255, 255, 255, 255, 255, 247, 254, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 253, 254, 255, 255, 255, 255, 255, 255, 255, 255, 252, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 254, 254, 255, 255, 255, 255, 255, 255, 255, 255, 253, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 254, 253, 255, 255, 255, 255, 255, 255, 255, 255, 250, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 254, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 186, 251, 250, 255, 255, 255, 255, 255, 255, 255, 255, 234, 251, 244, 254, 255, 255, 255, 255, 255, 255, 255, 251, 251, 243, 253, 254, 255, 254, 255, 255, 255, 255, 255, 253, 254, 255, 255, 255, 255, 255, 255, 255, 255, 236, 253, 254, 255, 255, 255, 255, 255, 255, 255, 255, 251, 253, 253, 254, 254, 255, 255, 255, 255, 255, 255, 255, 254, 254, 255, 255, 255, 255, 255, 255, 255, 255, 254, 254, 254, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 254, 255, 255, 255, 255, 255, 255, 255, 255, 255, 254, 254, 255, 255, 255, 255, 255, 255, 255, 255, 255, 254, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 254, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 248, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 250, 254, 252, 254, 255, 255, 255, 255, 255, 255, 255, 248, 254, 249, 253, 255, 255, 255, 255, 255, 255, 255, 255, 253, 253, 255, 255, 255, 255, 255, 255, 255, 255, 246, 253, 253, 255, 255, 255, 255, 255, 255, 255, 255, 252, 254, 251, 254, 254, 255, 255, 255, 255, 255, 255, 255, 254, 252, 255, 255, 255, 255, 255, 255, 255, 255, 248, 254, 253, 255, 255, 255, 255, 255, 255, 255, 255, 253, 255, 254, 254, 255, 255, 255, 255, 255, 255, 255, 255, 251, 254, 255, 255, 255, 255, 255, 255, 255, 255, 245, 251, 254, 255, 255, 255, 255, 255, 255, 255, 255, 253, 253, 254, 255, 255, 255, 255, 255, 255, 255, 255, 255, 251, 253, 255, 255, 255, 255, 255, 255, 255, 255, 252, 253, 254, 255, 255, 255, 255, 255, 255, 255, 255, 255, 254, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 252, 255, 255, 255, 255, 255, 255, 255, 255, 255, 249, 255, 254, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 254, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 253, 255, 255, 255, 255, 255, 255, 255, 255, 250, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 254, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255];
const VP_PROBS: i64[1056] = [128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 253, 136, 254, 255, 228, 219, 128, 128, 128, 128, 128, 189, 129, 242, 255, 227, 213, 255, 219, 128, 128, 128, 106, 126, 227, 252, 214, 209, 255, 255, 128, 128, 128, 1, 98, 248, 255, 236, 226, 255, 255, 128, 128, 128, 181, 133, 238, 254, 221, 234, 255, 154, 128, 128, 128, 78, 134, 202, 247, 198, 180, 255, 219, 128, 128, 128, 1, 185, 249, 255, 243, 255, 128, 128, 128, 128, 128, 184, 150, 247, 255, 236, 224, 128, 128, 128, 128, 128, 77, 110, 216, 255, 236, 230, 128, 128, 128, 128, 128, 1, 101, 251, 255, 241, 255, 128, 128, 128, 128, 128, 170, 139, 241, 252, 236, 209, 255, 255, 128, 128, 128, 37, 116, 196, 243, 228, 255, 255, 255, 128, 128, 128, 1, 204, 254, 255, 245, 255, 128, 128, 128, 128, 128, 207, 160, 250, 255, 238, 128, 128, 128, 128, 128, 128, 102, 103, 231, 255, 211, 171, 128, 128, 128, 128, 128, 1, 152, 252, 255, 240, 255, 128, 128, 128, 128, 128, 177, 135, 243, 255, 234, 225, 128, 128, 128, 128, 128, 80, 129, 211, 255, 194, 224, 128, 128, 128, 128, 128, 1, 1, 255, 128, 128, 128, 128, 128, 128, 128, 128, 246, 1, 255, 128, 128, 128, 128, 128, 128, 128, 128, 255, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 198, 35, 237, 223, 193, 187, 162, 160, 145, 155, 62, 131, 45, 198, 221, 172, 176, 220, 157, 252, 221, 1, 68, 47, 146, 208, 149, 167, 221, 162, 255, 223, 128, 1, 149, 241, 255, 221, 224, 255, 255, 128, 128, 128, 184, 141, 234, 253, 222, 220, 255, 199, 128, 128, 128, 81, 99, 181, 242, 176, 190, 249, 202, 255, 255, 128, 1, 129, 232, 253, 214, 197, 242, 196, 255, 255, 128, 99, 121, 210, 250, 201, 198, 255, 202, 128, 128, 128, 23, 91, 163, 242, 170, 187, 247, 210, 255, 255, 128, 1, 200, 246, 255, 234, 255, 128, 128, 128, 128, 128, 109, 178, 241, 255, 231, 245, 255, 255, 128, 128, 128, 44, 130, 201, 253, 205, 192, 255, 255, 128, 128, 128, 1, 132, 239, 251, 219, 209, 255, 165, 128, 128, 128, 94, 136, 225, 251, 218, 190, 255, 255, 128, 128, 128, 22, 100, 174, 245, 186, 161, 255, 199, 128, 128, 128, 1, 182, 249, 255, 232, 235, 128, 128, 128, 128, 128, 124, 143, 241, 255, 227, 234, 128, 128, 128, 128, 128, 35, 77, 181, 251, 193, 211, 255, 205, 128, 128, 128, 1, 157, 247, 255, 236, 231, 255, 255, 128, 128, 128, 121, 141, 235, 255, 225, 227, 255, 255, 128, 128, 128, 45, 99, 188, 251, 195, 217, 255, 224, 128, 128, 128, 1, 1, 251, 255, 213, 255, 128, 128, 128, 128, 128, 203, 1, 248, 255, 255, 128, 128, 128, 128, 128, 128, 137, 1, 177, 255, 224, 255, 128, 128, 128, 128, 128, 253, 9, 248, 251, 207, 208, 255, 192, 128, 128, 128, 175, 13, 224, 243, 193, 185, 249, 198, 255, 255, 128, 73, 17, 171, 221, 161, 179, 236, 167, 255, 234, 128, 1, 95, 247, 253, 212, 183, 255, 255, 128, 128, 128, 239, 90, 244, 250, 211, 209, 255, 255, 128, 128, 128, 155, 77, 195, 248, 188, 195, 255, 255, 128, 128, 128, 1, 24, 239, 251, 218, 219, 255, 205, 128, 128, 128, 201, 51, 219, 255, 196, 186, 128, 128, 128, 128, 128, 69, 46, 190, 239, 201, 218, 255, 228, 128, 128, 128, 1, 191, 251, 255, 255, 128, 128, 128, 128, 128, 128, 223, 165, 249, 255, 213, 255, 128, 128, 128, 128, 128, 141, 124, 248, 255, 255, 128, 128, 128, 128, 128, 128, 1, 16, 248, 255, 255, 128, 128, 128, 128, 128, 128, 190, 36, 230, 255, 236, 255, 128, 128, 128, 128, 128, 149, 1, 255, 128, 128, 128, 128, 128, 128, 128, 128, 1, 226, 255, 128, 128, 128, 128, 128, 128, 128, 128, 247, 192, 255, 128, 128, 128, 128, 128, 128, 128, 128, 240, 128, 255, 128, 128, 128, 128, 128, 128, 128, 128, 1, 134, 252, 255, 255, 128, 128, 128, 128, 128, 128, 213, 62, 250, 255, 255, 128, 128, 128, 128, 128, 128, 55, 93, 255, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 202, 24, 213, 235, 186, 191, 220, 160, 240, 175, 255, 126, 38, 182, 232, 169, 184, 228, 174, 255, 187, 128, 61, 46, 138, 219, 151, 178, 240, 170, 255, 216, 128, 1, 112, 230, 250, 199, 191, 247, 159, 255, 255, 128, 166, 109, 228, 252, 211, 215, 255, 174, 128, 128, 128, 39, 77, 162, 232, 172, 180, 245, 178, 255, 255, 128, 1, 52, 220, 246, 198, 199, 249, 220, 255, 255, 128, 124, 74, 191, 243, 183, 193, 250, 221, 255, 255, 128, 24, 71, 130, 219, 154, 170, 243, 182, 255, 255, 128, 1, 182, 225, 249, 219, 240, 255, 224, 128, 128, 128, 149, 150, 226, 252, 216, 205, 255, 171, 128, 128, 128, 28, 108, 170, 242, 183, 194, 254, 223, 255, 255, 128, 1, 81, 230, 252, 204, 203, 255, 192, 128, 128, 128, 123, 102, 209, 247, 188, 196, 255, 233, 128, 128, 128, 20, 95, 153, 243, 164, 173, 255, 203, 128, 128, 128, 1, 222, 248, 255, 216, 213, 128, 128, 128, 128, 128, 168, 175, 246, 252, 235, 205, 255, 255, 128, 128, 128, 47, 116, 215, 255, 211, 212, 255, 255, 128, 128, 128, 1, 121, 236, 253, 212, 214, 255, 255, 128, 128, 128, 141, 84, 213, 252, 201, 202, 255, 219, 128, 128, 128, 42, 80, 160, 240, 162, 185, 255, 205, 128, 128, 128, 1, 1, 255, 128, 128, 128, 128, 128, 128, 128, 128, 244, 1, 255, 128, 128, 128, 128, 128, 128, 128, 128, 238, 1, 255, 128, 128, 128, 128, 128, 128, 128, 128];
const VP_DC: i64[128] = [4, 5, 6, 7, 8, 9, 10, 10, 11, 12, 13, 14, 15, 16, 17, 17, 18, 19, 20, 20, 21, 21, 22, 22, 23, 23, 24, 25, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 46, 47, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59, 60, 61, 62, 63, 64, 65, 66, 67, 68, 69, 70, 71, 72, 73, 74, 75, 76, 76, 77, 78, 79, 80, 81, 82, 83, 84, 85, 86, 87, 88, 89, 91, 93, 95, 96, 98, 100, 101, 102, 104, 106, 108, 110, 112, 114, 116, 118, 122, 124, 126, 128, 130, 132, 134, 136, 138, 140, 143, 145, 148, 151, 154, 157];
const VP_AC: i64[128] = [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 58, 60, 62, 64, 66, 68, 70, 72, 74, 76, 78, 80, 82, 84, 86, 88, 90, 92, 94, 96, 98, 100, 102, 104, 106, 108, 110, 112, 114, 116, 119, 122, 125, 128, 131, 134, 137, 140, 143, 146, 149, 152, 155, 158, 161, 164, 167, 170, 173, 177, 181, 185, 189, 193, 197, 201, 205, 209, 213, 217, 221, 225, 229, 234, 239, 245, 249, 254, 259, 264, 269, 274, 279, 284];
// A block's numbers, onto es.vpc from `to`: how far they go.
fn vp_block(es: Es&, b: VpBits&, kind: i64, ctx: i64, first: i64, dc: i64, ac: i64, to: i64) -> i64 {
    var n = first;
    var p = ((kind * 8 + VP_BANDS[n]) * 3 + ctx) * 11;
    while n < 16 {
        if vb(es, b, es.vpp[p]) == 0 { return n; }
        while vb(es, b, es.vpp[p + 1]) == 0 {
            n += 1;
            if n == 16 { return 16; }
            p = ((kind * 8 + VP_BANDS[n]) * 3) * 11;
        }
        var v: i64 = 1;
        var next: i64 = 1;
        if vb(es, b, es.vpp[p + 2]) != 0 {
            next = 2;
            if vb(es, b, es.vpp[p + 3]) == 0 {
                if vb(es, b, es.vpp[p + 4]) == 0 { v = 2; } else { v = 3 + vb(es, b, es.vpp[p + 5]); }
            }
            else if vb(es, b, es.vpp[p + 6]) == 0 {
                if vb(es, b, es.vpp[p + 7]) == 0 { v = 5 + vb(es, b, 159); }
                else { v = 7 + 2 * vb(es, b, 165); v += vb(es, b, 145); }
            }
            else {
                let hi = vb(es, b, es.vpp[p + 8]);
                let lo = vb(es, b, es.vpp[p + 9 + hi]);
                let cat = hi * 2 + lo;
                v = 0;
                if cat == 0 { for x in VP_CAT3 { v = v * 2 + vb(es, b, x); } }
                else if cat == 1 { for x in VP_CAT4 { v = v * 2 + vb(es, b, x); } }
                else if cat == 2 { for x in VP_CAT5 { v = v * 2 + vb(es, b, x); } }
                else { for x in VP_CAT6 { v = v * 2 + vb(es, b, x); } }
                v += 3 + (8 << cat);
            }
        }
        if vb(es, b, 128) != 0 { v = -v; }
        es.vpc[to + VP_ZIGZAG[n]] = v * (if n > 0 { ac } else { dc });
        n += 1;
        p = ((kind * 8 + VP_BANDS[n]) * 3 + next) * 11;
    }
    return 16;
}
fn vp_clip(v: i64) -> i64 { if v < 0 { return 0; } if v > 255 { return 255; } return v; }
// Adds what block es.vpc[c..] comes to to the pixels at `at`.
fn vp_add(es: Es&, c: i64, at: i64, stride: i64) {
    var t: i64[16] = [0; 16];
    var any = false;
    for i in 16 { if es.vpc[c + i] != 0 { any = true; } }
    if !any { return; }
    for i in 4 {
        let z0 = es.vpc[c + i]; let z4 = es.vpc[c + 4 + i]; let z8 = es.vpc[c + 8 + i]; let z12 = es.vpc[c + 12 + i];
        let a = z0 + z8; let b = z0 - z8;
        let cc = ((z4 * 35468) >> 16) - (z12 + ((z12 * 20091) >> 16));
        let d = z4 + ((z4 * 20091) >> 16) + ((z12 * 35468) >> 16);
        t[i] = a + d; t[12 + i] = a - d; t[4 + i] = b + cc; t[8 + i] = b - cc;
    }
    for i in 4 {
        let z0 = t[i * 4]; let z1 = t[i * 4 + 1]; let z2 = t[i * 4 + 2]; let z3 = t[i * 4 + 3];
        let a = z0 + z2; let b = z0 - z2;
        let cc = ((z1 * 35468) >> 16) - (z3 + ((z3 * 20091) >> 16));
        let d = z1 + ((z1 * 20091) >> 16) + ((z3 * 35468) >> 16);
        let p = at + i * stride;
        let p0 = vp_clip(es.ypix[p] as i64 + ((a + d + 4) >> 3)); let p1 = vp_clip(es.ypix[p + 1] as i64 + ((b + cc + 4) >> 3));
        let p2 = vp_clip(es.ypix[p + 2] as i64 + ((b - cc + 4) >> 3)); let p3 = vp_clip(es.ypix[p + 3] as i64 + ((a - d + 4) >> 3));
        es.ypix[p] = p0 as! u8; es.ypix[p + 1] = p1 as! u8; es.ypix[p + 2] = p2 as! u8; es.ypix[p + 3] = p3 as! u8;
    }
}
// Foretells a square of pixels from those around it: 0 their mean, 1 down
// from above, 2 across from the left, 3 both.
fn vp_square(es: Es&, mode: i64, at: i64, stride: i64, size: i64, top: bool, left: bool) {
    if mode == 0 {
        var sum: i64 = 0;
        var n: i64 = 0;
        if top { for i in size { sum += es.ypix[at - stride + i] as i64; } n += size; }
        if left { for i in size { sum += es.ypix[at + i * stride - 1] as i64; } n += size; }
        var v: i64 = 128;
        if n > 0 { v = (sum + n / 2) / n; }
        for y in size { for x in size { es.ypix[at + y * stride + x] = v as! u8; } }
        return;
    }
    let corner = es.ypix[at - stride - 1] as i64;
    for y in size {
        let l = es.ypix[at + y * stride - 1];
        for x in size {
            let t = es.ypix[at - stride + x];
            var v = t;
            if mode == 2 { v = l; }
            else if mode == 3 { v = vp_clip(l as i64 + t as i64 - corner) as! u8; }
            es.ypix[at + y * stride + x] = v;
        }
    }
}
// The same for four by four pixels. e: the left from the bottom up, the
// corner, then eight above.
fn vp_small(es: Es&, mode: i64, at: i64, stride: i64, above: i64) {
    var e: i64[14] = [0; 14];
    for i in 4 { e[i] = es.ypix[at + (3 - i) * stride - 1] as i64; }
    for i in 5 { e[4 + i] = es.ypix[at - stride - 1 + i] as i64; }
    for i in 4 { e[9 + i] = es.ypix[above + i] as i64; }
    e[13] = e[12];
    var v: i64 = 0;
    if mode == 0 {
        v = 4;
        for i in 4 { v += e[i] + e[5 + i]; }
        v = v >> 3;
    }
    for y in 4 { for x in 4 {
        if mode == 1 { v = vp_clip(e[3 - y] + e[5 + x] - e[4]); }
        else if mode == 2 { v = vp_three(e, 5 + x); }
        else if mode == 3 { if y == 3 { v = (e[1] + e[0] + e[0] + e[0] + 2) >> 2; } else { v = vp_three(e, 3 - y); } }
        else if mode == 4 { v = vp_three(e, 6 + x + y); }
        else if mode == 5 { v = vp_three(e, 4 + x - y); }
        else if mode == 6 {
            let k = x * 2 - y;
            if k < -1 { v = vp_three(e, 5 - y); }
            else if k == -1 { v = vp_three(e, 4); }
            else if k % 2 == 0 { v = vp_two(e, 4 + k / 2); }
            else { v = vp_three(e, 4 + (k + 1) / 2); }
        }
        else if mode == 7 {
            if x == 3 && y == 2 { v = vp_three(e, 10); }
            else if x == 3 && y == 3 { v = vp_three(e, 11); }
            else if y % 2 == 0 { v = vp_two(e, 5 + x + y / 2); }
            else { v = vp_three(e, 6 + x + y / 2); }
        }
        else if mode == 8 {
            let k = y * 2 - x;
            if k < -1 { v = vp_three(e, 3 + x); }
            else if k == -1 { v = vp_three(e, 4); }
            else if k % 2 == 0 { v = vp_two(e, 3 - k / 2); }
            else { v = vp_three(e, 3 - (k - 1) / 2); }
        }
        else if mode == 9 {
            let k = x + y * 2;
            if k > 5 { v = e[0]; }
            else if k == 5 { v = (e[1] + 3 * e[0] + 2) >> 2; }
            else if k % 2 == 0 { v = vp_two(e, 2 - k / 2); }
            else { v = vp_three(e, 2 - k / 2); }
        }
        es.ypix[at + y * stride + x] = v as! u8;
    } }
}
fn vp_three(e: const i64[:], i: i64) -> i64 { return (e[i - 1] + 2 * e[i] + e[i + 1] + 2) >> 2; }
fn vp_two(e: const i64[:], i: i64) -> i64 { return (e[i] + e[i + 1] + 1) >> 1; }
fn vp_s8(v: i64) -> i64 { if v < -128 { return -128; } if v > 127 { return 127; } return v; }
// Smooths n pixels along an edge: `step` is across it, `along` by it. kind: 0
// the simple way, 1 inside a block, 2 between blocks.
fn vp_smooth(es: Es&, at: i64, step: i64, along: i64, n: i64, limit: i64, inner: i64, sharp: i64, kind: i64) {
    for i in n {
        let q = at + i * along;
        let p0 = es.ypix[q - step] as i64; let q0 = es.ypix[q] as i64;
        let p1 = es.ypix[q - 2 * step] as i64; let q1 = es.ypix[q + step] as i64;
        if abs_i(p0 - q0) * 2 + (abs_i(p1 - q1) >> 1) > limit { continue; }
        if kind == 0 {
            let a = vp_s8(vp_s8(p1 - q1) + 3 * (q0 - p0));
            let f = vp_s8(a + 4) >> 3;
            let g = vp_s8(a + 3) >> 3;
            vp_set(es, q, q0 - f);
            vp_set(es, q - step, p0 + g);
            continue;
        }
        let p3 = es.ypix[q - 4 * step] as i64; let p2 = es.ypix[q - 3 * step] as i64;
        let q2 = es.ypix[q + 2 * step] as i64; let q3 = es.ypix[q + 3 * step] as i64;
        if abs_i(p3 - p2) > inner || abs_i(p2 - p1) > inner || abs_i(p1 - p0) > inner || abs_i(q1 - q0) > inner || abs_i(q2 - q1) > inner || abs_i(q3 - q2) > inner { continue; }
        let rough = abs_i(p1 - p0) > sharp || abs_i(q1 - q0) > sharp;
        if rough {
            let a = vp_s8(vp_s8(p1 - q1) + 3 * (q0 - p0));
            vp_set(es, q, q0 - (vp_s8(a + 4) >> 3));
            vp_set(es, q - step, p0 + (vp_s8(a + 3) >> 3));
        }
        else if kind == 1 {
            let a = vp_s8(3 * (q0 - p0));
            let f = vp_s8(a + 4) >> 3;
            vp_set(es, q, q0 - f);
            vp_set(es, q - step, p0 + (vp_s8(a + 3) >> 3));
            let h = (f + 1) >> 1;
            vp_set(es, q + step, q1 - h);
            vp_set(es, q - 2 * step, p1 + h);
        }
        else {
            let w = vp_s8(vp_s8(p1 - q1) + 3 * (q0 - p0));
            let a = vp_s8((27 * w + 63) >> 7);
            vp_set(es, q, q0 - a); vp_set(es, q - step, p0 + a);
            let b = vp_s8((18 * w + 63) >> 7);
            vp_set(es, q + step, q1 - b); vp_set(es, q - 2 * step, p1 + b);
            let c = vp_s8((9 * w + 63) >> 7);
            vp_set(es, q + 2 * step, q2 - c); vp_set(es, q - 3 * step, p2 + c);
        }
    }
}
fn vp_set(es: Es&, at: i64, v: i64) { es.ypix[at] = vp_clip(v) as! u8; }
struct VpFrame { w: i64, h: i64, mw: i64, mh: i64, y: i64, u: i64, v: i64, ys: i64, uvs: i64 }
// The frame at es.isrc[from..end], as planes on es.ypix. Its width is 0 if it
// can't be read.
fn vp_frame(es: Es&, from: i64, end: i64) -> VpFrame {
    var fr = VpFrame { w: 0, h: 0, mw: 0, mh: 0, y: 0, u: 0, v: 0, ys: 0, uvs: 0 };
    if end - from < 10 || (es.isrc[from] & 1) != 0 || es.isrc[from + 3] != 0x9D || es.isrc[from + 4] != 1 || es.isrc[from + 5] != 0x2A { return fr; }
    let size0 = (es.isrc[from] as i64 + es.isrc[from + 1] as i64 * 256 + es.isrc[from + 2] as i64 * 65536) >> 5;
    let w = le16(es, from + 6) & 0x3FFF;
    let h = le16(es, from + 8) & 0x3FFF;
    if w == 0 || h == 0 || from + 10 + size0 > end { return fr; }
    let mw = (w + 15) / 16;
    let mh = (h + 15) / 16;
    var b = VpBits { at: from + 10, end: from + 10 + size0 };
    let _space = vb_num(es, b, 2);
    // segments
    var seg_on = vb(es, b, 128) != 0;
    var seg_map = false;
    var seg_own = false;
    var seg_q: i64[4] = [0; 4];
    var seg_f: i64[4] = [0; 4];
    var seg_p: i64[3] = [255; 3];
    if seg_on {
        seg_map = vb(es, b, 128) != 0;
        if vb(es, b, 128) != 0 {
            seg_own = vb(es, b, 128) != 0;
            for i in 4 { let x = vb_maybe(es, b, 7); seg_q[i] = x; }
            for i in 4 { let x = vb_maybe(es, b, 6); seg_f[i] = x; }
        }
        if seg_map { for i in 3 { if vb(es, b, 128) != 0 { let x = vb_num(es, b, 8); seg_p[i] = x; } } }
    }
    let simple = vb(es, b, 128) != 0;
    let level = vb_num(es, b, 6);
    let sharpness = vb_num(es, b, 3);
    var lf_ref: i64 = 0;
    var lf_mode: i64 = 0;
    let lf_on = vb(es, b, 128) != 0;
    if lf_on && vb(es, b, 128) != 0 {
        for i in 8 { let x = vb_maybe(es, b, 6); if i == 0 { lf_ref = x; } if i == 4 { lf_mode = x; } }
    }
    let parts: i64 = 1 << vb_num(es, b, 2);
    let q0 = vb_num(es, b, 7);
    let qd = [vb_maybe(es, b, 4), vb_maybe(es, b, 4), vb_maybe(es, b, 4), vb_maybe(es, b, 4), vb_maybe(es, b, 4)];
    let _keep = vb(es, b, 128);
    es.vpp.clear();
    for i in 1056 { let x = if vb(es, b, VP_UPDATES[i]) != 0 { vb_num(es, b, 8) } else { VP_PROBS[i] }; es.vpp.push(x); }
    let skips = vb(es, b, 128) != 0;
    var skip_p: i64 = 0;
    if skips { skip_p = vb_num(es, b, 8); }
    // what each segment's numbers are to be multiplied by
    var mul: i64[24] = [0; 24];
    for s in 4 {
        var q = q0;
        if seg_on { if seg_own { q = seg_q[s]; } else { q += seg_q[s]; } }
        mul[s * 6] = VP_DC[vp_index(q + qd[0])];
        mul[s * 6 + 1] = VP_AC[vp_index(q)];
        mul[s * 6 + 2] = VP_DC[vp_index(q + qd[1])] * 2;
        mul[s * 6 + 3] = max(8, VP_AC[vp_index(q + qd[2])] * 155 / 100);
        mul[s * 6 + 4] = min(132, VP_DC[vp_index(q + qd[3])]);
        mul[s * 6 + 5] = VP_AC[vp_index(q + qd[4])];
    }
    // the other parts
    var tok: VpBits[8] = [VpBits { at: 0, end: 0 }; 8];
    let sizes = from + 10 + size0;
    var at = sizes + (parts - 1) * 3;
    if at > end { return fr; }
    for i in parts {
        var z = end;
        if i < parts - 1 { z = min(end, at + es.isrc[sizes + i * 3] as i64 + es.isrc[sizes + i * 3 + 1] as i64 * 256 + es.isrc[sizes + i * 3 + 2] as i64 * 65536); }
        tok[i] = VpBits { at: at, end: z };
        at = z;
    }
    // the planes, each with a row above and some columns about it
    let ys = mw * 16 + 32;
    let us = mw * 8 + 16;
    es.ypix.clear();
    es.ypix.resize(ys * (mh * 16 + 1) + 2 * us * (mh * 8 + 1), 0);
    let y0 = ys + 16;
    let u0 = ys * (mh * 16 + 1) + us + 8;
    let v0 = u0 + us * (mh * 8 + 1);
    for i in ys { es.ypix[i] = 127; }
    for i in us { es.ypix[u0 - us - 8 + i] = 127; es.ypix[v0 - us - 8 + i] = 127; }
    for i in mh * 16 { es.ypix[y0 + i * ys - 1] = 129; }
    for i in mh * 8 { es.ypix[u0 + i * us - 1] = 129; es.ypix[v0 + i * us - 1] = 129; }
    var above: i64[>..] = [];  // the kinds of the small blocks above
    var had: i64[>..] = [];    // whether the blocks above had numbers: 4 and 4 of colour, 1 of means
    var lev: i64[>..] = [];    // each block's smoothing, times two, and one more if inside too
    above.resize(mw * 4, 0);
    had.resize(mw * 9, 0);
    var modes: i64[16] = [0; 16];
    for my in mh {
        var beside: i64[4] = [0; 4];
        var left: i64[9] = [0; 9];
        for mx in mw {
            var seg: i64 = 0;
            if seg_map { if vb(es, b, seg_p[0]) == 0 { seg = vb(es, b, seg_p[1]); } else { seg = 2 + vb(es, b, seg_p[2]); } }
            let skip = skips && vb(es, b, skip_p) != 0;
            var mode: i64 = -1;
            if vb(es, b, 145) != 0 {
                if vb(es, b, 156) != 0 { mode = if vb(es, b, 128) != 0 { 3 } else { 2 }; }
                else { mode = if vb(es, b, 163) != 0 { 1 } else { 0 }; }
                var as_small = mode;
                // in the order the small ones are: the mean, both, down, across
                if mode == 1 { as_small = 2; } else if mode == 2 { as_small = 3; } else if mode == 3 { as_small = 1; }
                for i in 4 { above[mx * 4 + i] = as_small; beside[i] = as_small; }
            } else {
                for y in 4 { for x in 4 {
                    let p = (above[mx * 4 + x] * 10 + beside[y]) * 9;
                    var k: i64 = 0;
                    if vb(es, b, VP_MODES[p]) == 0 { k = 0; }
                    else if vb(es, b, VP_MODES[p + 1]) == 0 { k = 1; }
                    else if vb(es, b, VP_MODES[p + 2]) == 0 { k = 2; }
                    else if vb(es, b, VP_MODES[p + 3]) == 0 {
                        if vb(es, b, VP_MODES[p + 4]) == 0 { k = 3; } else if vb(es, b, VP_MODES[p + 5]) == 0 { k = 5; } else { k = 6; }
                    }
                    else if vb(es, b, VP_MODES[p + 6]) == 0 { k = 4; }
                    else if vb(es, b, VP_MODES[p + 7]) == 0 { k = 7; }
                    else if vb(es, b, VP_MODES[p + 8]) == 0 { k = 8; }
                    else { k = 9; }
                    modes[y * 4 + x] = k;
                    above[mx * 4 + x] = k;
                    beside[y] = k;
                } }
            }
            var hue: i64 = 0;
            if vb(es, b, 142) != 0 { if vb(es, b, 114) == 0 { hue = 1; } else if vb(es, b, 183) != 0 { hue = 3; } else { hue = 2; } }
            // the numbers
            es.vpc.clear();
            es.vpc.resize(400, 0);
            var some = false;
            if !skip {
                let tp = my % parts;
                var t = tok[tp];
                let m = seg * 6;
                var first: i64 = 0;
                var kind: i64 = 3;
                if mode >= 0 {
                    let n = vp_block(es, t, 1, left[8] + had[mx * 9 + 8], 0, mul[m + 2], mul[m + 3], 384);
                    let got = (n > 0) as i64;
                    left[8] = got;
                    had[mx * 9 + 8] = got;
                    if n > 0 { some = true; vp_means(es); }
                    first = 1;
                    kind = 0;
                }
                for y in 4 { for x in 4 {
                    let n = vp_block(es, t, kind, left[y] + had[mx * 9 + x], first, mul[m], mul[m + 1], (y * 4 + x) * 16);
                    let got = (n > first) as i64;
                    left[y] = got;
                    had[mx * 9 + x] = got;
                    if n > first { some = true; }
                } }
                for c in 2 { for y in 2 { for x in 2 {
                    let li = 4 + c * 2 + y;
                    let hi = mx * 9 + 4 + c * 2 + x;
                    let n = vp_block(es, t, 2, left[li] + had[hi], 0, mul[m + 4], mul[m + 5], (16 + c * 4 + y * 2 + x) * 16);
                    let got = (n > 0) as i64;
                    left[li] = got;
                    had[hi] = got;
                    if n > 0 { some = true; }
                } } }
                tok[tp] = t;
            } else {
                for i in 8 { left[i] = 0; had[mx * 9 + i] = 0; }
                if mode >= 0 { left[8] = 0; had[mx * 9 + 8] = 0; }
            }
            // the pixels
            let yp = y0 + my * 16 * ys + mx * 16;
            if mode >= 0 {
                vp_square(es, mode, yp, ys, 16, my > 0, mx > 0);
                for y in 4 { for x in 4 { vp_add(es, (y * 4 + x) * 16, yp + y * 4 * ys + x * 4, ys); } }
            } else {
                for y in 4 { for x in 4 {
                    let p = yp + y * 4 * ys + x * 4;
                    var next = p - ys + 4;
                    if x == 3 { next = yp - ys + 16; }
                    vp_small(es, modes[y * 4 + x], p, ys, next);
                    vp_add(es, (y * 4 + x) * 16, p, ys);
                } }
            }
            for c in 2 {
                let up = (if c == 0 { u0 } else { v0 }) + my * 8 * us + mx * 8;
                vp_square(es, hue, up, us, 8, my > 0, mx > 0);
                for y in 2 { for x in 2 { vp_add(es, (16 + c * 4 + y * 2 + x) * 16, up + y * 4 * us + x * 4, us); } }
            }
            // its smoothing
            var f = level;
            if seg_on { if seg_own { f = seg_f[seg]; } else { f += seg_f[seg]; } }
            if lf_on { f += lf_ref; if mode < 0 { f += lf_mode; } }
            f = max(0, min(63, f));
            lev.push(f * 2 + ((mode < 0 || some) as i64));
        }
        // what the last block of the next row takes for being above and beyond it
        let last = y0 + (my * 16 + 15) * ys + mw * 16;
        for i in 4 { let x = es.ypix[last - 1]; es.ypix[last + i] = x; }
    }
    if level > 0 || seg_on {
        for my in mh { for mx in mw {
            let l = lev[my * mw + mx];
            let f = l >> 1;
            if f == 0 { continue; }
            let inside = (l & 1) != 0;
            var inner = f;
            if sharpness > 0 { inner = inner >> (if sharpness > 4 { 2 } else { 1 }); inner = min(inner, 9 - sharpness); }
            inner = max(inner, 1);
            let lim = f * 2 + inner;
            var sharp: i64 = 0;
            if f >= 40 { sharp = 2; } else if f >= 15 { sharp = 1; }
            let yp = y0 + my * 16 * ys + mx * 16;
            let k: i64 = if simple { 0 } else { 2 };
            let k1: i64 = if simple { 0 } else { 1 };
            let up = u0 + my * 8 * us + mx * 8;
            let vp = v0 + my * 8 * us + mx * 8;
            if mx > 0 {
                vp_smooth(es, yp, 1, ys, 16, lim + 4, inner, sharp, k);
                if !simple { vp_smooth(es, up, 1, us, 8, lim + 4, inner, sharp, 2); vp_smooth(es, vp, 1, us, 8, lim + 4, inner, sharp, 2); }
            }
            if inside {
                for i in 1..4 { vp_smooth(es, yp + i * 4, 1, ys, 16, lim, inner, sharp, k1); }
                if !simple { vp_smooth(es, up + 4, 1, us, 8, lim, inner, sharp, 1); vp_smooth(es, vp + 4, 1, us, 8, lim, inner, sharp, 1); }
            }
            if my > 0 {
                vp_smooth(es, yp, ys, 1, 16, lim + 4, inner, sharp, k);
                if !simple { vp_smooth(es, up, us, 1, 8, lim + 4, inner, sharp, 2); vp_smooth(es, vp, us, 1, 8, lim + 4, inner, sharp, 2); }
            }
            if inside {
                for i in 1..4 { vp_smooth(es, yp + i * 4 * ys, ys, 1, 16, lim, inner, sharp, k1); }
                if !simple { vp_smooth(es, up + 4 * us, us, 1, 8, lim, inner, sharp, 1); vp_smooth(es, vp + 4 * us, us, 1, 8, lim, inner, sharp, 1); }
            }
        } }
    }
    fr.w = w; fr.h = h; fr.mw = mw; fr.mh = mh;
    fr.y = y0; fr.u = u0; fr.v = v0; fr.ys = ys; fr.uvs = us;
    return fr;
}
fn vp_index(q: i64) -> i64 { return max(0, min(127, q)); }
// The sixteen means at es.vpc[384..], taken back to the first number of each
// small block.
fn vp_means(es: Es&) {
    var t: i64[16] = [0; 16];
    for i in 4 {
        let z0 = es.vpc[384 + i]; let z4 = es.vpc[388 + i]; let z8 = es.vpc[392 + i]; let z12 = es.vpc[396 + i];
        let a = z0 + z12; let b = z4 + z8; let c = z4 - z8; let d = z0 - z12;
        t[i] = a + b; t[4 + i] = c + d; t[8 + i] = a - b; t[12 + i] = d - c;
    }
    for i in 4 {
        let a = t[i * 4] + t[i * 4 + 3]; let b = t[i * 4 + 1] + t[i * 4 + 2];
        let c = t[i * 4 + 1] - t[i * 4 + 2]; let d = t[i * 4] - t[i * 4 + 3];
        es.vpc[i * 64] = (a + b + 3) >> 3;
        es.vpc[i * 64 + 16] = (c + d + 3) >> 3;
        es.vpc[i * 64 + 32] = (a - b + 3) >> 3;
        es.vpc[i * 64 + 48] = (d - c + 3) >> 3;
    }
}
// A colour sample between those of its plane.
fn vp_hue(es: const Es&, base: i64, stride: i64, x: i64, y: i64, cw: i64, ch: i64) -> i64 {
    let cx = x >> 1; let cy = y >> 1;
    let ox = max(0, min(cw - 1, if (x & 1) != 0 { cx + 1 } else { cx - 1 }));
    let oy = max(0, min(ch - 1, if (y & 1) != 0 { cy + 1 } else { cy - 1 }));
    let n = es.ypix[base + cy * stride + cx] as i64; let h = es.ypix[base + cy * stride + ox] as i64;
    let v = es.ypix[base + oy * stride + cx] as i64; let d = es.ypix[base + oy * stride + ox] as i64;
    return (((d + 3 * h + 3 * v + n + 8) >> 3) + n) >> 1;
}
fn vp_level(v: i64) -> i64 { if v < 0 { return 0; } return min(255, v >> 6); }

// ------------------------------------------------------------ the file
fn webp_decode(es: Es&, reuse: i64, planar: bool) -> i64 {
    let end = es.isrc.len;
    if end < 30 || !src_is(es, 8, "WEBP") { return -1; }
    var w: i64 = 0;
    var h: i64 = 0;
    var ox: i64 = 0;
    var oy: i64 = 0;
    var alpha: i64 = -1;
    var alpha_end: i64 = 0;
    var data: i64 = -1;
    var data_end: i64 = 0;
    var lossless = false;
    var at: i64 = 12;
    while at + 8 <= end && data < 0 {
        let size = le16(es, at + 4) + le16(es, at + 6) * 65536;
        let from = at + 8;
        let z = min(end, from + size);
        if src_is(es, at, "VP8X") && z - from >= 10 { w = le24(es, from + 4) + 1; h = le24(es, from + 7) + 1; }
        else if src_is(es, at, "ANMF") && z - from >= 16 {
            ox = le24(es, from) * 2; oy = le24(es, from + 3) * 2;
            at = from + 16;
            continue;
        }
        else if src_is(es, at, "ALPH") && z > from { alpha = from; alpha_end = z; }
        else if src_is(es, at, "VP8 ") { data = from; data_end = z; }
        else if src_is(es, at, "VP8L") && z - from > 5 { data = from; data_end = z; lossless = true; }
        at = from + size + size % 2;
    }
    if data < 0 { return -1; }
    wl_begin(es);
    var fw: i64 = 0;
    var fh: i64 = 0;
    var px: i64 = -1;
    var fr = VpFrame { w: 0, h: 0, mw: 0, mh: 0, y: 0, u: 0, v: 0, ys: 0, uvs: 0 };
    var clear_ = false;
    if lossless {
        if es.isrc[data] != 0x2F { return -1; }
        var b = BitIn { pos: data + 1, end: data_end };
        fw = bi_bits(es, b, 14) + 1;
        fh = bi_bits(es, b, 14) + 1;
        clear_ = bi_bits(es, b, 1) != 0;
        if bi_bits(es, b, 3) != 0 || fw * fh > 40000000 { return -1; }
        px = wl_pixels(es, b, fw, fh);
        if px < 0 { return -1; }
    } else {
        fr = vp_frame(es, data, data_end);
        fw = fr.w;
        fh = fr.h;
        if fw == 0 { return -1; }
    }
    if w == 0 { w = fw; h = fh; }
    if w * h > 40000000 { return -1; }
    var ap: i64 = -1;
    var how: i64 = 0;
    if alpha >= 0 && !lossless {
        how = es.isrc[alpha] as i64;
        if (how & 3) == 1 {
            var b = BitIn { pos: alpha + 1, end: alpha_end };
            ap = wl_pixels(es, b, fw, fh);
            if ap >= 0 { for i in fw * fh { let v = (es.wpix[ap + i] >> 8) & 255; es.wpix[ap + i] = v; } }
        }
        else if (how & 3) == 0 && alpha_end - alpha - 1 >= fw * fh { ap = es.wpix.len; for i in fw * fh { let v = es.isrc[alpha + 1 + i] as i64; es.wpix.push(v); } }
        let filter = (how >> 2) & 3;
        if ap >= 0 && filter > 0 {
            for y in fh { for x in fw {
                let i = ap + y * fw + x;
                var guess: i64 = 0;
                if y == 0 { if x > 0 { guess = es.wpix[i - 1]; } }
                else if x == 0 { guess = es.wpix[i - fw]; }
                else if filter == 1 { guess = es.wpix[i - 1]; }
                else if filter == 2 { guess = es.wpix[i - fw]; }
                else { guess = vp_clip(es.wpix[i - 1] + es.wpix[i - fw] - es.wpix[i - fw - 1]); }
                let v = (es.wpix[i] + guess) & 255;
                es.wpix[i] = v;
            } }
        }
    }
    let id = img_new(es, w, h, reuse);
    let out_ = es.imgs[id].at;
    let cw = (fw + 1) / 2;
    let ch = (fh + 1) / 2;
    for y in fh { for x in fw {
        if x + ox >= w || y + oy >= h { continue; }
        let to = out_ + ((y + oy) * w + x + ox) * 4;
        if lossless {
            let p = es.wpix[px + y * fw + x];
            put_px(es, to, wl_part(p, 2), wl_part(p, 1), wl_part(p, 0), if clear_ { wl_part(p, 3) } else { 255 });
            continue;
        }
        let l = ((es.ypix[fr.y + y * fr.ys + x] as i64) * 19077) >> 8;
        let u = vp_hue(es, fr.u, fr.uvs, x, y, cw, ch);
        let v = vp_hue(es, fr.v, fr.uvs, x, y, cw, ch);
        let a = if ap >= 0 { es.wpix[ap + y * fw + x] } else { 255 };
        put_px(es, to, vp_level(l + ((v * 26149) >> 8) - 14234), vp_level(l - ((u * 6419) >> 8) - ((v * 13320) >> 8) + 8708), vp_level(l + ((u * 33050) >> 8) - 17685), a);
    } }
    if planar {
        es.itmp.clear();
        if !lossless && ap < 0 && fw == w && fh == h && ox == 0 && oy == 0 {
            for y in h {
                let i = fr.y + y * fr.ys;
                es.itmp.append(es.ypix[i..i + w]);
            }
            for start in [fr.u, fr.v] {
                for y in ch {
                    let i = start + y * fr.uvs;
                    es.itmp.append(es.ypix[i..i + cw]);
                }
            }
        }
    }
    wl_begin(es);
    es.ypix.clear();
    return id;
}
fn le24(es: const Es&, at: i64) -> i64 { return le16(es, at) + (es.isrc[at + 2] as i64) * 65536; }
