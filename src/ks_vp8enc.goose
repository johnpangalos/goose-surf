// Lossy WebP for screenshots. Encode a VP8 key frame with one token
// partition and DC prediction. Share probability tables and reconstruction
// with the decoder so each block predicts from the pixels a reader sees.
import ks_image;
import ks_webp;

struct VpWriter { start: i64, low: i64 = 0, range: i64 = 255, n: i64 = 0 }

fn vp_bit(es: Es&, b: VpWriter&, prob: i64, bit: bool) {
    let split = 1 + (((b.range - 1) * prob) >> 8);
    if bit { b.low += split; b.range -= split; } else { b.range = split; }
    while b.range < 128 {
        b.range *= 2; b.low *= 2; b.n += 1;
        if b.n == 8 {
            if b.low >= 65536 {
                var j = es.zout.len;
                while j > b.start {
                    j -= 1;
                    if es.zout[j] < 255 { es.zout[j] += 1; break; }
                    es.zout[j] = 0;
                }
            }
            es.zout.push(((b.low >> 8) & 255) as! u8);
            b.low = b.low & 255;
            b.n = 0;
        }
    }
}
fn vp_bits(es: Es&, b: VpWriter&, value: i64, n: i64) {
    for i in n { vp_bit(es, b, 128, ((value >> (n - 1 - i)) & 1) != 0); }
}
fn vp_extra(es: Es&, b: VpWriter&, value: i64, probs: const i64[:]) {
    for i in probs.len { vp_bit(es, b, probs[i], ((value >> (probs.len - 1 - i)) & 1) != 0); }
}
fn vp_magnitude(es: Es&, b: VpWriter&, p: i64, v: i64) {
    vp_bit(es, b, VP_PROBS[p + 2], v > 1);
    if v == 1 { return; }
    vp_bit(es, b, VP_PROBS[p + 3], v > 4);
    if v <= 4 {
        vp_bit(es, b, VP_PROBS[p + 4], v > 2);
        if v > 2 { vp_bit(es, b, VP_PROBS[p + 5], v == 4); }
        return;
    }
    vp_bit(es, b, VP_PROBS[p + 6], v > 10);
    if v <= 10 {
        vp_bit(es, b, VP_PROBS[p + 7], v > 6);
        if v <= 6 { vp_bit(es, b, 159, v == 6); }
        else { vp_bit(es, b, 165, v >= 9); vp_bit(es, b, 145, (v & 1) == 0); }
        return;
    }
    vp_bit(es, b, VP_PROBS[p + 8], v >= 35);
    if v < 35 {
        vp_bit(es, b, VP_PROBS[p + 9], v >= 19);
        if v < 19 { vp_extra(es, b, v - 11, VP_CAT3[..]); }
        else { vp_extra(es, b, v - 19, VP_CAT4[..]); }
    } else {
        vp_bit(es, b, VP_PROBS[p + 10], v >= 67);
        if v < 67 { vp_extra(es, b, v - 35, VP_CAT5[..]); }
        else { vp_extra(es, b, v - 67, VP_CAT6[..]); }
    }
}

// Scaled forward cosine transform. The two passes transpose the 4x4
// block and leave it at the scale expected by vp_add.
fn vp_dct(coeff: i64[16]&) {
    for pass in 2 {
        var t: i64[16] = [0; 16];
        for i in 4 {
            let a = coeff[i * 4] + coeff[i * 4 + 3];
            let b = coeff[i * 4 + 1] + coeff[i * 4 + 2];
            let c = coeff[i * 4 + 1] - coeff[i * 4 + 2];
            let d = coeff[i * 4] - coeff[i * 4 + 3];
            t[i] = a + b; t[i + 8] = a - b;
            t[i + 4] = (d * 5352 + c * 2217 + 2048) >> 12;
            t[i + 12] = (d * 2217 - c * 5352 + 2048) >> 12;
        }
        coeff = t;
    }
}
fn vp_residual(es: Es&, b: VpWriter&, pixels: const i64[:], offset: i64, width: i64,
               at: i64, stride: i64, kind: i64, ctx: i64, dc: i64, ac: i64) -> i64 {
    var coeff: i64[16] = [0; 16];
    for y in 4 { for x in 4 {
        coeff[y * 4 + x] = pixels[offset + y * width + x] - es.ypix[at + y * stride + x] as i64;
    } }
    vp_dct(coeff);
    var end: i64 = 0;
    for n in 16 {
        let i = VP_ZIGZAG[n];
        let q = if i == 0 { dc } else { ac };
        let v = (abs_i(coeff[i]) + q) / (q * 2);
        if v > 0 { end = n + 1; }
        coeff[i] = if coeff[i] < 0 { -v } else { v };
        es.vpc[i] = coeff[i] * q;
    }
    var context = ctx;
    var check_end = true;
    for n in 16 {
        let p = ((kind * 8 + VP_BANDS[n]) * 3 + context) * 11;
        if check_end { vp_bit(es, b, VP_PROBS[p], n < end); }
        if n == end { break; }
        let v = coeff[VP_ZIGZAG[n]];
        vp_bit(es, b, VP_PROBS[p + 1], v != 0);
        check_end = v != 0;
        if v == 0 { context = 0; continue; }
        vp_magnitude(es, b, p, abs_i(v));
        vp_bit(es, b, 128, v < 0);
        context = min(2, abs_i(v));
    }
    if end == 0 { return 0; }
    vp_add(es, 0, at, stride);
    return 1;
}

// Pad the right and bottom edges by repeating the final pixel. Average
// chroma over each 2x2 group before rounding to studio-range YUV 4:2:0.
fn vp_input(es: const Es&, mx: i64, my: i64, pixels: i64[384]&) {
    for y in 8 { for x in 8 {
        var r: i64 = 0; var g: i64 = 0; var b: i64 = 0;
        for j in 2 { for i in 2 {
            let sx = min(es.pw - 1, mx * 16 + x * 2 + i);
            let sy = min(es.ph - 1, my * 16 + y * 2 + j);
            let pos = 3 * (sy * es.pw + sx);
            let red = es.fb[pos] as i64; let green = es.fb[pos + 1] as i64; let blue = es.fb[pos + 2] as i64;
            r += red; g += green; b += blue;
            pixels[(y * 2 + j) * 16 + x * 2 + i] = 16 + ((16839 * red + 33059 * green + 6420 * blue + 32768) >> 16);
        } }
        pixels[256 + y * 8 + x] = 128 + ((-9719 * r - 19081 * g + 28800 * b + 131072) >> 18);
        pixels[320 + y * 8 + x] = 128 + ((28800 * r - 24116 * g - 4684 * b + 131072) >> 18);
    } }
}
fn vp_planes(es: Es&, mw: i64, mh: i64, q: i64) {
    var b = VpWriter { start: es.zout.len };
    // Only the preceding row and the current strip of macroblocks are live.
    let ys = mw * 16 + 8;
    let us = mw * 8 + 1;
    let bases = [ys + 1, ys * 17 + us + 1, ys * 17 + us * 10 + 1];
    let dc = VP_DC[q]; let ac = VP_AC[q];
    es.ypix.clear(); es.ypix.resize(ys * 17 + us * 18, 127);
    es.vpc.resize(16, 0);
    var above: i64[>..] = [];
    above.resize(mw * 8, 0);
    var pixels: i64[384] = [0; 384];
    for my in mh {
        var left: i64[8] = [0; 8];
        for i in 16 { es.ypix[ys + i * ys] = 129; }
        for mx in mw {
            vp_input(es, mx, my, pixels);
            for plane in 3 {
                let w = if plane == 0 { 16 } else { 8 };
                let stride = if plane == 0 { ys } else { us };
                let start = bases[plane] + mx * w;
                let offset = if plane == 0 { 0 } else { 192 + 64 * plane };
                let kind = if plane == 0 { 3 } else { 2 };
                let slot = if plane == 0 { 0 } else { 2 + plane * 2 };
                let scale = if plane == 0 { dc } else { min(dc, 132) };
                if plane != 0 { vp_square(es, 0, start, stride, 8, my > 0, mx > 0); }
                for y in (w / 4) { for x in (w / 4) {
                    let pos = start + y * 4 * stride + x * 4;
                    if plane == 0 { vp_small(es, 0, pos, stride, pos - stride + 4); }
                    let ti = mx * 8 + slot + x;
                    let got = vp_residual(es, b, pixels[..], offset + y * 4 * w + x * 4, w,
                                          pos, stride, kind, above[ti] + left[slot + y], scale, ac);
                    left[slot + y] = got;
                    above[ti] = got;
                } }
                for i in w { es.ypix[start - stride + i] = es.ypix[start + (w - 1) * stride + i]; }
            }
        }
    }
    vp_bits(es, b, 0, 32);
}
fn vp_le(es: Es&, v: i64, count: i64) {
    for i in count { es.zout.push(((v >> (i * 8)) & 255) as! u8); }
}
fn vp_patch(es: Es&, pos: i64, v: i64, count: i64) {
    for i in count { es.zout[pos + i] = ((v >> (i * 8)) & 255) as! u8; }
}
fn vp8_write(es: Es&, quality: i64) {
    let mw = (es.pw + 15) / 16; let mh = (es.ph + 15) / 16;
    let q = ((100 - quality) * 127 + 50) / 100;
    es.zout.clear();
    es.zout.append("RIFF"); vp_le(es, 0, 4); es.zout.append("WEBP");
    if es.fa.len > 0 {
        es.zout.append("VP8X"); vp_le(es, 10, 4); vp_le(es, 16, 4);
        vp_le(es, es.pw - 1, 3); vp_le(es, es.ph - 1, 3);
        es.zout.append("ALPH"); vp_le(es, es.fa.len + 1, 4);
        es.zout.push(0); es.zout.append(es.fa[..]);
        if es.zout.len % 2 != 0 { es.zout.push(0); }
    }
    es.zout.append("VP8 ");
    let size = es.zout.len;
    vp_le(es, 0, 4); vp_le(es, 0, 3); vp_le(es, 0x2A019D, 3);
    vp_le(es, es.pw, 2); vp_le(es, es.ph, 2);
    var b = VpWriter { start: es.zout.len };
    // Default color space, one segment, no filter, one token partition.
    vp_bits(es, b, 0, 16);
    vp_bits(es, b, q, 7);
    vp_bits(es, b, 0, 6);
    for p in VP_UPDATES { vp_bit(es, b, p, false); }
    vp_bit(es, b, 128, false);
    for i in (mw * mh) {
        vp_bit(es, b, 145, false);
        for j in 16 { vp_bit(es, b, VP_MODES[0], false); }
        vp_bit(es, b, 142, false);
    }
    vp_bits(es, b, 0, 32);
    let len = es.zout.len - b.start;
    if len >= 524288 { webp_encode(es, es.fa.len > 0); return; }
    vp_patch(es, size + 4, 16 + 32 * len, 3);
    vp_planes(es, mw, mh, q);
    vp_patch(es, size, es.zout.len - size - 4, 4);
    if es.zout.len % 2 != 0 { es.zout.push(0); }
    vp_patch(es, 4, es.zout.len - 8, 4);
}
