// PNG checksums and chunks shared by native capture and Wasm playback.

// These two loads run on every group of pixels in the checksum and match
// loops. Keep them independent of whole-program inlining of the binary
// reader. The compiler folds each checked group into a single word load.
inline fn pixel_word(data: const u8[:], at: i64) -> u32 {
    return (data[at] as u32) | (data[at + 1] as u32 << 8)
        | (data[at + 2] as u32 << 16) | (data[at + 3] as u32 << 24);
}
inline fn pixel_pair(data: const u8[:], at: i64) -> u64 {
    return (data[at] as u64) | (data[at + 1] as u64 << 8)
        | (data[at + 2] as u64 << 16) | (data[at + 3] as u64 << 24)
        | (data[at + 4] as u64 << 32) | (data[at + 5] as u64 << 40)
        | (data[at + 6] as u64 << 48) | (data[at + 7] as u64 << 56);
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
// Precomputed GF(2) operators for advancing a CRC-32 by 2^k zero bytes.
var crc_pow: u32[1024] = [0; 1024];
var crc_ready: bool = false;

fn gf2_matrix_times(mat: const u32[:], vec: u32) -> u32 {
    let m = mat[0..32];
    var sum: u32 = 0;
    var v = vec;
    const for <J> in [0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29,30,31] {
        sum = sum ^ (m[J] & ((v & 1) * 0xFFFFFFFF));
        v = v >> 1;
    }
    return sum;
}
fn gf2_matrix_square(dst: u32[:], mat: const u32[:]) {
    for n in 32 { dst[n] = gf2_matrix_times(mat, mat[n]); }
}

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
    var odd: u32[32] = [0; 32];
    var even: u32[32] = [0; 32];
    odd[0] = 0xEDB88320;
    var row: u32 = 1;
    for n in 1..32 { odd[n] = row; row = row << 1; }
    gf2_matrix_square(even[..], odd[..]);
    gf2_matrix_square(odd[..], even[..]);
    gf2_matrix_square(even[..], odd[..]);
    for n in 32 { crc_pow[n] = even[n]; }
    for k in 1..32 {
        gf2_matrix_square(odd[..], even[..]);
        for n in 32 { crc_pow[k * 32 + n] = odd[n]; even[n] = odd[n]; }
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
var sum_wide: bool = false;  // the compiler turns simple loops into vectors
fn adler_acc(data: const u8[:], s1_in: i64, s2_in: i64) -> i64, i64 {
    let n = data.len;
    var s1 = s1_in;
    var s2 = s2_in;
    var k: i64 = 0;
    if sum_wide {
        // Weigh each byte by its distance from the end of its block. Written this
        // way the compiler sums many bytes at once, and a block of 4,096 bytes
        // stays below 2^32 even if they are all 255. The AOT compiler sums
        // one at a time here, so it is better off with the loops below.
        while k < n {
            let e = min(n, k + 4096);
            let size = e - k;
            var sum: u32 = 0;
            var weighted: u32 = 0;
            var left = size as! u32;
            for c in data[k..e] {
                sum += c as u32;
                weighted += (c as u32) * left;
                left -= 1;
            }
            s2 += size * s1 + (weighted as i64);
            s1 += sum as i64;
            k = e;
        }
        return s1, s2;
    }
    // Process 16 little-endian u64 words (128 bytes) as 8 independent pairs.
    // Every 16-bit lane stays <= 57120 (prefixes) and <= 40800 (weights) even on all-0xFF.
    while k + 128 <= n {
        let g = data[k..k + 128];
        var even_a: u64 = 0;
        var odd_a: u64 = 0;
        var even_b: u64 = 0;
        var odd_b: u64 = 0;
        var pre_e: u64 = 0;
        var pre_o: u64 = 0;
        const for <O> in [0, 16, 32, 48, 64, 80, 96, 112] {
            let va = pixel_pair(g, O);
            let vb = pixel_pair(g, O + 8);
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
    while k + 16 <= n {
        let g = data[k..k + 16];
        let va = pixel_pair(g, 0);
        let vb = pixel_pair(g, 8);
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
    while k < n { s1 += data[k] as i64; s2 += s1; k += 1; }
    return s1, s2;
}
fn adler_update(data: const u8[:], state: i64) -> i64 {
    let n = data.len;
    var s1 = state & 65535;
    var s2 = state >> 16;
    var k: i64 = 0;
    while k < n {
        let e = min(n, k + 32768);
        s1, s2 = adler_acc(data[k..e], s1, s2);
        s1 = s1 % 65521;
        s2 = s2 % 65521;
        k = e;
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
fn crc_combine(crc1: i64, crc2: i64, len2: i64) -> i64 {
    if len2 <= 0 { return crc1 & 0xFFFFFFFF; }
    if !crc_ready { crc_init(); }
    var c = (crc1 & 0xFFFFFFFF) as! u32;
    var n = len2;
    var k: i64 = 0;
    while n > 0 && k < 32 {
        if (n & 1) != 0 { c = gf2_matrix_times(crc_pow[k * 32..(k + 1) * 32], c); }
        n = n >> 1;
        k += 1;
    }
    return ((c ^ ((crc2 & 0xFFFFFFFF) as! u32)) as i64) & 0xFFFFFFFF;
}
fn png_chunk(out_: u8[>..]&, tag: const u8[:], body: const u8[:]) {
    for i in 4 { out_.push(((body.len >> (24 - i * 8)) & 255) as! u8); }
    let at = out_.len;
    out_.append(tag);
    out_.append(body);
    let c = crc_of(out_[at..]);
    for i in 4 { out_.push(((c >> (24 - i * 8)) & 255) as! u8); }
}
