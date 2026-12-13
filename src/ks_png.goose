// PNG checksums and chunks shared by native capture and Wasm playback.

// These two loads run on every group of pixels in the checksum and match
// loops. Keep them independent of whole-program inlining of the binary
// reader. The compiler folds each checked group into a single word load.
inline fn pixel_word(data: const u8[:], at: i64) -> u32 {
    return (data[at] as u32) | (data[at + 1] as u32 << 8)
        | (data[at + 2] as u32 << 16) | (data[at + 3] as u32 << 24);
}
inline fn pixel_pair(data: const u8[:], at: i64) -> u64 {
    return (pixel_word(data, at) as u64) | (pixel_word(data, at + 4) as u64 << 32);
}

// CRC slicing-by-eight tables. Initialize on the first PNG use.
var crc_t0: u32[256] = [0; 256];
var crc_t1: u32[256] = [0; 256];
var crc_t2: u32[256] = [0; 256];
var crc_t3: u32[256] = [0; 256];
var crc_t4: u32[256] = [0; 256];
var crc_t5: u32[256] = [0; 256];
var crc_t6: u32[256] = [0; 256];
var crc_t7: u32[256] = [0; 256];
var crc_ready: bool = false;

fn crc_init() {
    for i in 256 {
        var c: u32 = i as! u32;
        for k in 8 { if (c & 1) != 0 { c = 0xEDB88320 ^ (c >> 1); } else { c = c >> 1; } }
        crc_t0[i] = c;
    }
    for i in 256 {
        let a = crc_t0[i];
        let b = crc_t0[(a & 255) as i64] ^ (a >> 8);
        let c = crc_t0[(b & 255) as i64] ^ (b >> 8);
        let d = crc_t0[(c & 255) as i64] ^ (c >> 8);
        let e = crc_t0[(d & 255) as i64] ^ (d >> 8);
        let f = crc_t0[(e & 255) as i64] ^ (e >> 8);
        let g = crc_t0[(f & 255) as i64] ^ (f >> 8);
        let h = crc_t0[(g & 255) as i64] ^ (g >> 8);
        crc_t1[i] = b; crc_t2[i] = c; crc_t3[i] = d;
        crc_t4[i] = e; crc_t5[i] = f; crc_t6[i] = g; crc_t7[i] = h;
    }
    crc_ready = true;
}

fn adler32(data: const u8[:]) -> i64 {
    return adler_update(data, 1);
}
// O(1) Adler-32 update for `pixels` repetitions of the 3-byte RGB tuple (r, g, b).
// Each repeated triple adds r+g+b to s1. Its contribution to s2
// includes 3r+2g+b and three copies of all preceding values of s1.
fn adler_rgb_repeat(state: i64, r: i64, g: i64, b: i64, pixels: i64) -> i64 {
    if pixels <= 0 { return state; }
    let s1 = state & 65535;
    let s2 = state >> 16;
    let t = r + g + b;
    let w1 = 3 * r + 2 * g + b;
    let p_mod = pixels % 65521;
    let tri = ((pixels * (pixels - 1)) / 2) % 65521;
    let ns1 = (s1 + p_mod * t) % 65521;
    let ns2 = (s2 + 3 * p_mod * s1 + 3 * tri * t + p_mod * w1) % 65521;
    return (ns2 << 16) | ns1;
}
// Loading through unsigned 16-bit halves keeps the Adler masks from
// turning a single unaligned read into multiple byte loads under Clang.
inline fn adler_quad(g: const u8[:], o: i64) -> u32 {
    let lo = (g[o] as u16) | ((g[o + 1] as u16) << 8);
    let hi = (g[o + 2] as u16) | ((g[o + 3] as u16) << 8);
    return (lo as u32) | ((hi as u32) << 16);
}
fn adler_update(data: const u8[:], state: i64) -> i64 {
    let n = data.len;
    var s1 = state & 65535;
    var s2 = state >> 16;
    var k: i64 = 0;
    while k < n {
        let e = min(n, k + 32768);
        // Process 16 little-endian u64 words (128 bytes) as 8 independent pairs.
        // Every 16-bit lane stays <= 57120 (prefixes) and <= 40800 (weights) even on all-0xFF.
        while k + 128 <= e {
            let g = data[k..k + 128];
            var even_a: u64 = 0;
            var odd_a: u64 = 0;
            var even_b: u64 = 0;
            var odd_b: u64 = 0;
            var pre_e: u64 = 0;
            var pre_o: u64 = 0;
            for j in 8 {
                let o = j * 16;
                let a0 = adler_quad(g, o);
                let a1 = adler_quad(g, o + 4);
                let va = (a0 as u64) | ((a1 as u64) << 32);
                let b0 = adler_quad(g, o + 8);
                let b1 = adler_quad(g, o + 12);
                let vb = (b0 as u64) | ((b1 as u64) << 32);
                pre_e += even_a + even_b;
                pre_o += odd_a + odd_b;
                even_a += va & 0x00FF00FF00FF00FF;
                odd_a += (va >> 8) & 0x00FF00FF00FF00FF;
                even_b += vb & 0x00FF00FF00FF00FF;
                odd_b += (vb >> 8) & 0x00FF00FF00FF00FF;
            }
            let weighted = ((even_a * 0x0008000600040002) >> 48) + ((odd_a * 0x0007000500030001) >> 48) +
                           ((even_b * 0x0008000600040002) >> 48) + ((odd_b * 0x0007000500030001) >> 48);
            let prior16 = ((pre_e * 0x0001000100010001) >> 48) + ((pre_o * 0x0001000100010001) >> 48);
            let first8 = ((even_a + odd_a) * 0x0001000100010001) >> 48;
            let total = (((even_a + even_b) * 0x0001000100010001) >> 48) + (((odd_a + odd_b) * 0x0001000100010001) >> 48);
            s2 += 128 * s1 + 16 * (prior16 as! i64) + 8 * (first8 as! i64) + (weighted as! i64);
            s1 += total as! i64;
            k += 128;
        }
        while k + 16 <= e {
            let g = data[k..k + 16];
            let a0 = adler_quad(g, 0);
            let a1 = adler_quad(g, 4);
            let va = (a0 as u64) | ((a1 as u64) << 32);
            let b0 = adler_quad(g, 8);
            let b1 = adler_quad(g, 12);
            let vb = (b0 as u64) | ((b1 as u64) << 32);
            let ea = va & 0x00FF00FF00FF00FF;
            let oa = (va >> 8) & 0x00FF00FF00FF00FF;
            let eb = vb & 0x00FF00FF00FF00FF;
            let ob = (vb >> 8) & 0x00FF00FF00FF00FF;
            let even = ea + eb;
            let odd = oa + ob;
            let weighted = ((even * 0x0008000600040002) >> 48) + ((odd * 0x0007000500030001) >> 48);
            let first8 = ((ea + oa) * 0x0001000100010001) >> 48;
            let total = ((even + odd) * 0x0001000100010001) >> 48;
            s2 += 16 * s1 + 8 * (first8 as! i64) + (weighted as! i64);
            s1 += total as! i64;
            k += 16;
        }
        while k < e { s1 += data[k] as i64; s2 += s1; k += 1; }
        s1 = s1 % 65521;
        s2 = s2 % 65521;
    }
    return s2 * 65536 + s1;
}
fn crc_update(state: i64, b: const u8[:]) -> i64 {
    if !crc_ready { crc_init(); }
    var c: u32 = state as! u32;
    var at: i64 = 0;
    let n = b.len;
    while at + 32 <= n {
        let s = b[at..at + 32];
        const for <J> in [0, 8, 16, 24] {
            let lo = c ^ pixel_word(s, J);
            let hi = pixel_word(s, J + 4);
            c = crc_t7[(lo & 255) as i64] ^ crc_t6[((lo >> 8) & 255) as i64] ^
                crc_t5[((lo >> 16) & 255) as i64] ^ crc_t4[(lo >> 24) as i64] ^
                crc_t3[(hi & 255) as i64] ^ crc_t2[((hi >> 8) & 255) as i64] ^
                crc_t1[((hi >> 16) & 255) as i64] ^ crc_t0[(hi >> 24) as i64];
        }
        at += 32;
    }
    while at + 8 <= n {
        let s = b[at..at + 8];
        let lo = c ^ pixel_word(s, 0);
        let hi = pixel_word(s, 4);
        c = crc_t7[(lo & 255) as i64] ^ crc_t6[((lo >> 8) & 255) as i64] ^
            crc_t5[((lo >> 16) & 255) as i64] ^ crc_t4[(lo >> 24) as i64] ^
            crc_t3[(hi & 255) as i64] ^ crc_t2[((hi >> 8) & 255) as i64] ^
            crc_t1[((hi >> 16) & 255) as i64] ^ crc_t0[(hi >> 24) as i64];
        at += 8;
    }
    for x in b[at..] { c = crc_t0[((c ^ (x as u32)) & 255) as i64] ^ (c >> 8); }
    return c as i64;
}
fn crc_of(b: const u8[:]) -> i64 {
    return (crc_update(0xFFFFFFFF, b) ^ 0xFFFFFFFF) & 0xFFFFFFFF;
}
fn png_chunk(out_: u8[>..]&, tag: const u8[:], body: const u8[:]) {
    for i in 4 { out_.push(((body.len >> (24 - i * 8)) & 255) as! u8); }
    let at = out_.len;
    out_.append(tag);
    out_.append(body);
    let c = crc_of(out_[at..]);
    for i in 4 { out_.push(((c >> (24 - i * 8)) & 255) as! u8); }
}
