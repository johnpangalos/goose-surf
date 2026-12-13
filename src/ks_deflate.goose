// Fixed-code DEFLATE for PNG, canvas and CompressionStream.
// An individual PNG band may be replayed. Keep its references inside
// that band. Streaming encodes retain the previous 32 KiB instead.
import es_core;
import ks_png;
import ks_png_tables;

const ZHASH_LEN: i64 = 8192;
const ZHASH_SHIFT: u32 = 19; // 32 - 13
struct Bits { acc: u64 = 0, n: i64 = 0 }
fn put_bits(es: Es&, b: Bits&, v: i64, n: i64) {
    b.acc = b.acc | ((v as! u64) << (b.n as! u64));
    b.n += n;
    while b.n >= 8 { es.zout.push((b.acc & 255) as! u8); b.acc = b.acc >> 8; b.n -= 8; }
}
fn dist_pack(dist: i64) -> u64, i64 {
    if dist <= 512 {
        let pk = Z_DIST_SMALL[dist] as u64;
        return pk & 65535, (pk >> 16) as! i64;
    }
    let d = dist - 1;
    let de = 62 - clz((d | 1) as! u64);
    let code = de * 2 + (d >> de);
    let val = (Z_DIST_REV[code] as u64) | (((d & ((1 << de) - 1)) as! u64) << 5);
    return val, 5 + de;
}
fn rle1_len(src: const u8[:], start: i64, n: i64, b0: u64) -> i64 {
    var run: i64 = 0;
    let w = b0 * 0x0101010101010101;
    while start + run + 32 <= n {
        let s = src[start + run..start + run + 32];
        const for <J> in [0, 8, 16, 24] {
            let sw = pixel_pair(s, J);
            let diff = sw ^ w;
            if diff != 0 { return run + J + (ctz(diff) >> 3); }
        }
        run += 32;
    }
    while start + run + 8 <= n {
        let s = src[start + run..start + run + 8];
        let sw = pixel_pair(s, 0);
        let diff = sw ^ w;
        if diff != 0 { return run + (ctz(diff) >> 3); }
        run += 8;
    }
    let bv = b0 as! u8;
    while start + run < n && src[start + run] == bv { run += 1; }
    return run;
}
fn rle3_len(src: const u8[:], i: i64, n: i64, v: u32) -> i64 {
    let b0 = (v & 255) as u64;
    let b1 = ((v >> 8) & 255) as u64;
    let b2 = ((v >> 16) & 255) as u64;
    var run: i64 = 4;
    let p0 = b1 | (b2 << 8) | (b0 << 16);
    let w0 = p0 | (p0 << 24) | ((b1 | (b2 << 8)) << 48);
    let w1 = b0 | (p0 << 8) | (p0 << 32) | (b1 << 56);
    let w2 = b2 | (b0 << 8) | (p0 << 16) | (p0 << 40);
    while i + run + 24 <= n {
        let s = src[i + run..i + run + 24];
        let s0 = pixel_pair(s, 0);
        let d0 = s0 ^ w0;
        if d0 != 0 { return run + (ctz(d0) >> 3); }
        let s1 = pixel_pair(s, 8);
        let d1 = s1 ^ w1;
        if d1 != 0 { return run + 8 + (ctz(d1) >> 3); }
        let s2 = pixel_pair(s, 16);
        let d2 = s2 ^ w2;
        if d2 != 0 { return run + 16 + (ctz(d2) >> 3); }
        run += 24;
    }
    while i + run < n && src[i + run] == src[i + run - 3] { run += 1; }
    return run;
}
fn rle4_len(src: const u8[:], i: i64, n: i64, v: u32) -> i64 {
    let w = (v as u64) | ((v as u64) << 32);
    var run: i64 = 4;
    while i + run + 32 <= n {
        let s = src[i + run..i + run + 32];
        const for <J> in [0, 8, 16, 24] {
            let sw = pixel_pair(s, J);
            let diff = sw ^ w;
            if diff != 0 { return run + J + (ctz(diff) >> 3); }
        }
        run += 32;
    }
    while i + run + 8 <= n {
        let s = src[i + run..i + run + 8];
        let sw = pixel_pair(s, 0);
        let diff = sw ^ w;
        if diff != 0 { return run + (ctz(diff) >> 3); }
        run += 8;
    }
    while i + run < n && src[i + run] == src[i + run - 4] { run += 1; }
    return run;
}
// Fixed slices let the compiler check a whole run once. A nonzero
// little-endian XOR identifies the first different byte directly.
fn match_length(data: const u8[:], other: const u8[:], at: i64, pos: i64, limit: i64, start_l: i64) -> i64 {
    var l = start_l;
    while l + 32 <= limit {
        let x = data[at + l..at + l + 32];
        let y = other[pos + l..pos + l + 32];
        const for <J> in [0, 8, 16, 24] {
            let xw = pixel_pair(x, J);
            let yw = pixel_pair(y, J);
            let diff = xw ^ yw;
            if diff != 0 { return l + J + (ctz(diff) >> 3); }
        }
        l += 32;
    }
    while l + 8 <= limit {
        let x = data[at + l..at + l + 8];
        let y = other[pos + l..pos + l + 8];
        let xw = pixel_pair(x, 0);
        let yw = pixel_pair(y, 0);
        let diff = xw ^ yw;
        if diff != 0 { return l + (ctz(diff) >> 3); }
        l += 8;
    }
    while l < limit && data[at + l] == other[pos + l] { l += 1; }
    return l;
}
// Hash positions are absolute so a sliding window and a contiguous
// input produce identical matches. A match can extend past stop.
// Before a write there are at most 31 bits pending. The longest
// fixed length/distance token occupies 31 bits. A 64-bit accumulator
// therefore has space for the next token and needs at most one drain.
// Keep room for the block terminator and byte-alignment padding.
inline fn drain_word(zout: u8[>..]&, out: u8[:], count: i64&, bits: u64&, pending: i64&) {
    if pending < 32 { return; }
    let at = count;
    let word = bits;
    out[at] = (word & 255) as! u8;
    out[at + 1] = ((word >> 8) & 255) as! u8;
    out[at + 2] = ((word >> 16) & 255) as! u8;
    out[at + 3] = ((word >> 24) & 255) as! u8;
    bits >>= 32;
    pending -= 32;
    if at + 4 >= 4064 { zout.append(out[0..at + 4]); count = 0; }
    else { count = at + 4; }
}
// Preserve the original four-byte hash for small images and arbitrary
// byte streams, including CompressionStream's stored-block decisions.
fn fixed_span(es: Es&, b: Bits&, base: i64, start: i64, stop: i64, n: i64) -> i64 {
    let src = es.zin[0..n];
    let ht = es.zhash[0..65536];
    var out: u8[4096] = [0; 4096];
    var out_n: i64 = 0;
    var acc = b.acc;
    var nb = b.n;
    var i = start;
    while i < stop {
        if i + 3 < n {
            let s4 = src[i..i + 4];
            let h = (((s4[0] as i64) * 2654435 + (s4[1] as i64) * 40503 + (s4[2] as i64) * 2971 + (s4[3] as i64) * 131) >> 4) & 65535;
            let at = (ht[h] as i64) - base;
            ht[h] = (base + i) as! i32;
            if at >= 0 && i - at <= 32768 {
                let l = match_length(src, src, at, i, min(258, n - i), 0);
                if l >= 4 {
                    let lp = Z_LEN[l] as u64;
                    let lnb = (lp >> 16) as! i64;
                    let dv, dn = dist_pack(i - at);
                    acc |= ((lp & 65535) | (dv << (lnb as! u64))) << (nb as! u64);
                    nb += lnb + dn;
                    drain_word(es.zout, out, out_n, acc, nb);
                    i += l;
                    continue;
                }
            }
        }
        let lit = Z_LIT[src[i] as i64] as u64;
        acc |= (lit & 4095) << (nb as! u64);
        nb += (lit >> 12) as! i64;
        drain_word(es.zout, out, out_n, acc, nb);
        i += 1;
    }
    while nb >= 8 {
        out[out_n] = (acc & 255) as! u8;
        out_n += 1; acc >>= 8; nb -= 8;
    }
    if out_n > 0 { es.zout.append(out[0..out_n]); }
    b.acc = acc;
    b.n = nb;
    return i;
}
// Store positions relative to a new origin for each dictionary. An
// entry left by an earlier band always decodes to a negative index.
fn band_dictionary(es: Es&, need: i64) {
    if es.zhash.len != ZHASH_LEN || es.zhash_base + need > 1000000000 {
        es.zhash.clear();
        es.zhash.resize(ZHASH_LEN, 0);
        es.zhash_base = 1;
    }
}
fn emit_stored_band(zout: u8[>..]&, src: const u8[:], is_last: bool) {
    let n = src.len;
    var pos: i64 = 0;
    while pos < n {
        let chunk = min(65535, n - pos);
        let final_blk = is_last && (pos + chunk == n);
        zout.push(if final_blk { 1 } else { 0 });
        zout.push((chunk & 255) as! u8);
        zout.push(((chunk >> 8) & 255) as! u8);
        let inv = 65535 - chunk;
        zout.push((inv & 255) as! u8);
        zout.push(((inv >> 8) & 255) as! u8);
        zout.append(src[pos..pos + chunk]);
        pos += chunk;
    }
}
// Fast fixed-Huffman encoder for an independent band (RGB, 3 bpp) with solid-byte/RGB RLE,
// previous-row repeat matching, adaptive literal skipping, and stored-block fallback.
fn encode_band_fast(es: Es&, src: const u8[:], base: i64, row_stride: i64, is_last: bool) {
    let n = src.len;
    let at_start = es.zout.len;
    let stored_budget = n + 5 * ((n + 65534) / 65535);
    let ht = es.zhash[0..ZHASH_LEN];

    var out: u8[4096] = [0; 4096];
    var out_n: i64 = 0;
    var acc: u64 = if is_last { 3 } else { 2 };
    var nb: i64 = 3;

    var r258_val: u64 = 0;
    var r258_nb: i64 = 0;
    var rd_val: u64 = 0;
    var rd_nb: i64 = 0;
    if row_stride > 0 && row_stride <= 32768 {
        let dv, dn = dist_pack(row_stride);
        rd_val = dv; rd_nb = dn;
        r258_val = 0xA3 | (dv << 8);
        r258_nb = 8 + dn;
    }

    var i: i64 = 0;
    var miss: i64 = 0;
    let n4 = n - 4;
    while i <= n4 {
        let sq = src[i..i + 4];
        let v = pixel_word(sq, 0);

        if ((v ^ (v >> 24)) & 255) == 0 {
            if ((v ^ (v >> 8)) & 0x00FFFFFF) == 0 {
                let b0 = (v & 255) as i64;
                if i == 0 || (src[i - 1] as i64) != b0 {
                    let lit = Z_LIT[b0] as u64;
                    acc |= (lit & 4095) << (nb as! u64);
                    nb += (lit >> 12) as! i64;
                    drain_word(es.zout, out, out_n, acc, nb);
                    i += 1;
                }
                var run = rle1_len(src, i, n, b0 as u64);
                i += run;
                miss = 0;
                while run >= 258 {
                    acc |= (0x00A3 as u64) << (nb as! u64);
                    nb += 13;
                    drain_word(es.zout, out, out_n, acc, nb);
                    run -= 258;
                }
                if run >= 3 {
                    let lp = Z_LEN[run] as u64;
                    let lnb = (lp >> 16) as! i64;
                    acc |= (lp & 65535) << (nb as! u64);
                    nb += lnb + 5;
                    drain_word(es.zout, out, out_n, acc, nb);
                } else if run > 0 {
                    i -= run;
                }
                continue;
            }
            if i >= 3 {
                let p3 = src[i - 3..i + 1];
                let pv = pixel_word(p3, 0);
                if v == pv {
                    var run = rle3_len(src, i, n, v);
                    i += run;
                    miss = 0;
                    while run >= 258 {
                        acc |= (0x08A3 as u64) << (nb as! u64);
                        nb += 13;
                        drain_word(es.zout, out, out_n, acc, nb);
                        run -= 258;
                    }
                    if run >= 3 {
                        let lp = Z_LEN[run] as u64;
                        let lnb = (lp >> 16) as! i64;
                        acc |= ((lp & 65535) | ((0x08 as u64) << (lnb as! u64))) << (nb as! u64);
                        nb += lnb + 5;
                        drain_word(es.zout, out, out_n, acc, nb);
                    } else if run > 0 {
                        i -= run;
                    }
                    continue;
                }
            }
        }

        if miss == 0 && r258_nb > 0 && i >= row_stride {
            let pr = src[i - row_stride..i - row_stride + 4];
            if v == (pixel_word(pr, 0)) {
                var run = match_length(src, src, i - row_stride, i, n - i, 4);
                i += run;
                while run >= 258 {
                    acc |= r258_val << (nb as! u64);
                    nb += r258_nb;
                    drain_word(es.zout, out, out_n, acc, nb);
                    run -= 258;
                }
                if run >= 4 {
                    let lp = Z_LEN[run] as u64;
                    let lnb = (lp >> 16) as! i64;
                    acc |= ((lp & 65535) | (rd_val << (lnb as! u64))) << (nb as! u64);
                    nb += lnb + rd_nb;
                    drain_word(es.zout, out, out_n, acc, nb);
                } else if run > 0 {
                    i -= run;
                }
                continue;
            }
        }

        let h = ((v * 2654435761) >> ZHASH_SHIFT) as i64;
        let at = (ht[h] as i64) - base;
        ht[h] = (base + i) as! i32;
        if at >= 0 && i - at <= 32768 {
            let aq = src[at..at + 4];
            if pixel_word(aq, 0) == v {
                let limit = min(258, n - i);
                var l: i64 = 4;
                if limit >= 8 {
                    let a8 = src[at..at + 8];
                    let b8 = src[i..i + 8];
                    let aw = pixel_pair(a8, 0);
                    let bw = pixel_pair(b8, 0);
                    let d8 = aw ^ bw;
                    if d8 != 0 { l = ctz(d8) >> 3; }
                    else { l = match_length(src, src, at, i, limit, 8); }
                } else {
                    while l < limit && src[at + l] == src[i + l] { l += 1; }
                }
                let lp = Z_LEN[l] as u64;
                let lnb = (lp >> 16) as! i64;
                let dv, dn = dist_pack(i - at);
                acc |= ((lp & 65535) | (dv << (lnb as! u64))) << (nb as! u64);
                nb += lnb + dn;
                drain_word(es.zout, out, out_n, acc, nb);
                if out_n == 0 && es.zout.len - at_start >= stored_budget {
                    es.zout.resize(at_start);
                    emit_stored_band(es.zout, src, is_last);
                    return;
                }
                i += l;
                miss = 0;
                continue;
            }
        }

        miss += 1;
        if miss < 16 {
            let lit = Z_LIT[(v & 255) as i64] as u64;
            acc |= (lit & 4095) << (nb as! u64);
            nb += (lit >> 12) as! i64;
            drain_word(es.zout, out, out_n, acc, nb);
            if out_n == 0 && es.zout.len - at_start >= stored_budget {
                es.zout.resize(at_start);
                emit_stored_band(es.zout, src, is_last);
                return;
            }
            i += 1;
        } else {
            let step = min(min(24, miss >> 3), n - i);
            let chunk = src[i..i + step];
            var k: i64 = 0;
            while k + 3 <= step {
                let s3 = chunk[k..k + 3];
                const for <J> in [0, 1, 2] {
                    let lit = Z_LIT[s3[J] as i64] as u64;
                    acc |= (lit & 4095) << (nb as! u64);
                    nb += (lit >> 12) as! i64;
                }
                drain_word(es.zout, out, out_n, acc, nb);
                if out_n == 0 && es.zout.len - at_start >= stored_budget {
                    es.zout.resize(at_start);
                    emit_stored_band(es.zout, src, is_last);
                    return;
                }
                k += 3;
            }
            while k < step {
                let lit = Z_LIT[chunk[k] as i64] as u64;
                acc |= (lit & 4095) << (nb as! u64);
                nb += (lit >> 12) as! i64;
                drain_word(es.zout, out, out_n, acc, nb);
                k += 1;
            }
            i += step;
        }
    }
    while i < n {
        let lit = Z_LIT[src[i] as i64] as u64;
        acc |= (lit & 4095) << (nb as! u64);
        nb += (lit >> 12) as! i64;
        drain_word(es.zout, out, out_n, acc, nb);
        i += 1;
    }
    nb += 7;
    if !is_last { nb += 3; }
    while nb >= 8 {
        out[out_n] = (acc & 255) as! u8;
        out_n += 1; acc >>= 8; nb -= 8;
    }
    if nb > 0 {
        out[out_n] = (acc & 255) as! u8;
        out_n += 1;
    }
    if !is_last {
        out[out_n] = 0; out[out_n + 1] = 0; out[out_n + 2] = 255; out[out_n + 3] = 255;
        out_n += 4;
    }
    if out_n > 0 { es.zout.append(out[0..out_n]); }
    if es.zout.len - at_start > stored_budget {
        es.zout.resize(at_start);
        emit_stored_band(es.zout, src, is_last);
    }
}
// Fast streaming span encoder for large (>4 MiB) or RGBA non-banded PNG frames.
fn fixed_span_fast(es: Es&, b: Bits&, base: i64, start: i64, stop: i64, n: i64, bpp: i64, row_stride: i64) -> i64 {
    let src = es.zin[0..n];
    let ht = es.zhash[0..ZHASH_LEN];
    var out: u8[4096] = [0; 4096];
    var out_n: i64 = 0;
    var acc = b.acc;
    var nb = b.n;

    var r258_val: u64 = 0;
    var r258_nb: i64 = 0;
    var rd_val: u64 = 0;
    var rd_nb: i64 = 0;
    if row_stride > 0 && row_stride <= 32768 {
        let dv, dn = dist_pack(row_stride);
        rd_val = dv; rd_nb = dn;
        r258_val = 0xA3 | (dv << 8);
        r258_nb = 8 + dn;
    }

    var i = start;
    var miss: i64 = 0;
    while i < stop {
        if i + 4 <= n {
            let sq = src[i..i + 4];
            let v = pixel_word(sq, 0);
            let max_end = min(n, stop + 257);
            if ((v ^ (v >> 8)) & 0x00FFFFFF) == 0 {
                let b0 = (v & 255) as i64;
                if i == 0 || (src[i - 1] as i64) != b0 {
                    let lit = Z_LIT[b0] as u64;
                    acc |= (lit & 4095) << (nb as! u64);
                    nb += (lit >> 12) as! i64;
                    drain_word(es.zout, out, out_n, acc, nb);
                    i += 1;
                }
                var run = rle1_len(src, i, max_end, b0 as u64);
                i += run;
                miss = 0;
                while run >= 258 {
                    acc |= (0x00A3 as u64) << (nb as! u64);
                    nb += 13;
                    drain_word(es.zout, out, out_n, acc, nb);
                    run -= 258;
                }
                if run >= 3 {
                    let lp = Z_LEN[run] as u64;
                    let lnb = (lp >> 16) as! i64;
                    acc |= (lp & 65535) << (nb as! u64);
                    nb += lnb + 5;
                    drain_word(es.zout, out, out_n, acc, nb);
                } else if run > 0 { i -= run; }
                continue;
            }
            if bpp == 3 && ((v ^ (v >> 24)) & 255) == 0 && i >= 3 {
                let p3 = src[i - 3..i + 1];
                if v == (pixel_word(p3, 0)) {
                    var run = rle3_len(src, i, max_end, v);
                    i += run;
                    miss = 0;
                    while run >= 258 {
                        acc |= (0x08A3 as u64) << (nb as! u64);
                        nb += 13;
                        drain_word(es.zout, out, out_n, acc, nb);
                        run -= 258;
                    }
                    if run >= 3 {
                        let lp = Z_LEN[run] as u64;
                        let lnb = (lp >> 16) as! i64;
                        acc |= ((lp & 65535) | ((0x08 as u64) << (lnb as! u64))) << (nb as! u64);
                        nb += lnb + 5;
                        drain_word(es.zout, out, out_n, acc, nb);
                    } else if run > 0 { i -= run; }
                    continue;
                }
            }
            if bpp == 4 && i >= 4 {
                let p4 = src[i - 4..i];
                if v == (pixel_word(p4, 0)) {
                    var run = rle4_len(src, i, max_end, v);
                    i += run;
                    miss = 0;
                    while run >= 258 {
                        acc |= (0x18A3 as u64) << (nb as! u64);
                        nb += 13;
                        drain_word(es.zout, out, out_n, acc, nb);
                        run -= 258;
                    }
                    if run >= 4 {
                        let lp = Z_LEN[run] as u64;
                        let lnb = (lp >> 16) as! i64;
                        acc |= ((lp & 65535) | ((0x18 as u64) << (lnb as! u64))) << (nb as! u64);
                        nb += lnb + 5;
                        drain_word(es.zout, out, out_n, acc, nb);
                    } else if run > 0 { i -= run; }
                    continue;
                }
            }
            if miss == 0 && r258_nb > 0 && i >= row_stride {
                let pr = src[i - row_stride..i - row_stride + 4];
                if v == (pixel_word(pr, 0)) {
                    var run = match_length(src, src, i - row_stride, i, max_end - i, 4);
                    i += run;
                    while run >= 258 {
                        acc |= r258_val << (nb as! u64);
                        nb += r258_nb;
                        drain_word(es.zout, out, out_n, acc, nb);
                        run -= 258;
                    }
                    if run >= 4 {
                        let lp = Z_LEN[run] as u64;
                        let lnb = (lp >> 16) as! i64;
                        acc |= ((lp & 65535) | (rd_val << (lnb as! u64))) << (nb as! u64);
                        nb += lnb + rd_nb;
                        drain_word(es.zout, out, out_n, acc, nb);
                    } else if run > 0 { i -= run; }
                    continue;
                }
            }
            let h = ((v * 2654435761) >> ZHASH_SHIFT) as i64;
            let at = (ht[h] as i64) - base;
            ht[h] = (base + i) as! i32;
            if at >= 0 && i - at <= 32768 {
                let aq = src[at..at + 4];
                if pixel_word(aq, 0) == v {
                    let limit = min(258, n - i);
                    var l: i64 = 4;
                    if limit >= 8 {
                        let a8 = src[at..at + 8];
                        let b8 = src[i..i + 8];
                        let aw = pixel_pair(a8, 0);
                        let bw = pixel_pair(b8, 0);
                        let d8 = aw ^ bw;
                        if d8 != 0 { l = ctz(d8) >> 3; }
                        else { l = match_length(src, src, at, i, limit, 8); }
                    } else {
                        while l < limit && src[at + l] == src[i + l] { l += 1; }
                    }
                    let lp = Z_LEN[l] as u64;
                    let lnb = (lp >> 16) as! i64;
                    let dv, dn = dist_pack(i - at);
                    acc |= ((lp & 65535) | (dv << (lnb as! u64))) << (nb as! u64);
                    nb += lnb + dn;
                    drain_word(es.zout, out, out_n, acc, nb);
                    i += l;
                    miss = 0;
                    continue;
                }
            }
        }
        miss += 1;
        let lit = Z_LIT[src[i] as i64] as u64;
        acc |= (lit & 4095) << (nb as! u64);
        nb += (lit >> 12) as! i64;
        drain_word(es.zout, out, out_n, acc, nb);
        i += 1;
    }
    while nb >= 8 {
        out[out_n] = (acc & 255) as! u8;
        out_n += 1; acc >>= 8; nb -= 8;
    }
    if out_n > 0 { es.zout.append(out[0..out_n]); }
    b.acc = acc;
    b.n = nb;
    return i;
}
fn fixed_block(es: Es&, b: Bits&, start: i64, n: i64, last: i64) {
    put_bits(es, b, last, 1);
    put_bits(es, b, 1, 2);
    let _end = fixed_span(es, b, 0, start, n, n);
    put_bits(es, b, 0, 7);
}
fn zlib_start(es: Es&) {
    es.zout.clear();
    es.zout.push(0x78);
    es.zout.push(0x01);
    es.zhash.clear();
    es.zhash.resize(65536, -1);
}
// For arbitrary binary streams compare the fixed-code cost against a
// stored block every 8 KiB. Keep the history across both kinds.
fn zlib(es: Es&) {
    zlib_start(es);
    var b = Bits {};
    let n = es.zin.len;
    var i: i64 = 0;
    loop {
        let end = min(i + 8192, n);
        let len = end - i;
        var last: i64 = 0;
        if end == n { last = 1; }
        let at = es.zout.len;
        let saved = b;
        fixed_block(es, b, i, end, last);
        let stored = (saved.n + 3 + 7) / 8 + 4 + len;
        if (es.zout.len - at) * 8 + b.n > stored * 8 {
            es.zout.resize(at);
            b = saved;
            put_bits(es, b, last, 3);
            if b.n > 0 { put_bits(es, b, 0, 8 - b.n); }
            put_bits(es, b, len, 16);
            put_bits(es, b, 65535 - len, 16);
            es.zout.append(es.zin[i..end]);
        }
        if last == 1 { break; }
        i = end;
    }
    if b.n > 0 { put_bits(es, b, 0, 8 - b.n); }
    put32(es, adler32(es.zin[..]));
}
fn put32(es: Es&, v: i64) { for i in 4 { es.zout.push(((v >> (24 - i * 8)) & 255) as! u8); } }

// The shortest legal reference has three bytes. Split 259 and 260
// as 255 plus four or five to avoid leaving an unencodable tail.
fn emit_dist_run(zout: u8[>..]&, out: u8[:], out_n: i64&, acc: u64&, nb: i64&,
        run_in: i64, r258_val: u64, r258_nb: i64, rd_val: u64, rd_nb: i64) {
    var a = acc;
    var b = nb;
    var on = out_n;
    var run = run_in;
    while run > 260 {
        a |= r258_val << (b as! u64); b += r258_nb;
        drain_word(zout, out, on, a, b);
        run -= 258;
    }
    if run > 258 {
        let lp = Z_LEN[255] as u64; let lnb = (lp >> 16) as! i64;
        a |= ((lp & 65535) | (rd_val << (lnb as! u64))) << (b as! u64); b += lnb + rd_nb;
        drain_word(zout, out, on, a, b);
        run -= 255;
    }
    let lp = Z_LEN[run] as u64; let lnb = (lp >> 16) as! i64;
    a |= ((lp & 65535) | (rd_val << (lnb as! u64))) << (b as! u64); b += lnb + rd_nb;
    drain_word(zout, out, on, a, b);
    acc = a; nb = b; out_n = on;
}
fn emit_solid_rgb(zout: u8[>..]&, out: u8[:], out_n: i64&, acc: u64&, nb: i64&,
        color: i64, px: i64, prev_byte: i64) {
    let r = (color >> 24) & 255;
    let g = (color >> 16) & 255;
    let b = (color >> 8) & 255;
    var a = acc;
    var n = nb;
    var on = out_n;
    if r == g && g == b {
        let lb = Z_LIT[r] as u64;
        var run = px * 3;
        if prev_byte != r {
            a |= (lb & 4095) << (n as! u64); n += (lb >> 12) as! i64;
            drain_word(zout, out, on, a, n);
            run -= 1;
        }
        if run >= 3 {
            acc = a; nb = n; out_n = on;
            emit_dist_run(zout, out, out_n, acc, nb, run, 0x00A3, 13, 0, 5);
            return;
        }
        for _ in run {
            a |= (lb & 4095) << (n as! u64); n += (lb >> 12) as! i64;
            drain_word(zout, out, on, a, n);
        }
        acc = a; nb = n; out_n = on;
        return;
    }
    let lr = Z_LIT[r] as u64; let lg = Z_LIT[g] as u64; let lb = Z_LIT[b] as u64;
    a |= (lr & 4095) << (n as! u64); n += (lr >> 12) as! i64;
    a |= (lg & 4095) << (n as! u64); n += (lg >> 12) as! i64;
    drain_word(zout, out, on, a, n);
    a |= (lb & 4095) << (n as! u64); n += (lb >> 12) as! i64;
    drain_word(zout, out, on, a, n);
    acc = a; nb = n; out_n = on;
    let run = (px - 1) * 3;
    if run >= 3 { emit_dist_run(zout, out, out_n, acc, nb, run, 0x08A3, 13, 0x08, 5); }
}
