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

fn adler32(data: const u8[:]) -> i64 {
    return adler_update(data, 1);
}
fn adler_update(data: const u8[:], state: i64) -> i64 {
    let n = data.len;
    var s1 = state & 65535;
    var s2 = state >> 16;
    var k: i64 = 0;
    while k < n {
        let e = min(n, k + 3800);
        // Treat each word as four even and four odd 16-bit lanes.
        // Over eight words the sum of all earlier bytes across groups
        // is at most 28*8*255 = 57120, so it fits in one lane.
        while k + 64 <= e {
            let group = data[k..k + 64];
            var even: u64 = 0;
            var odd: u64 = 0;
            var prefix: u64 = 0;
            for j in 8 {
                let v = pixel_pair(group, j * 8);
                prefix += even + odd;
                even += v & 0x00FF00FF00FF00FF;
                odd += (v >> 8) & 0x00FF00FF00FF00FF;
            }
            // The high lane of the product is the dot product, with
            // weights 8,7,...,1 for the bytes of each little-endian word.
            // Each product fits (at most 40800). Add the high lanes
            // separately since their sum can exceed 65535 on light pixels.
            let weighted = ((even * 0x0008000600040002) >> 48) + ((odd * 0x0007000500030001) >> 48);
            let prior = prefix * 0x0001000100010001;
            let total = (even + odd) * 0x0001000100010001;
            s2 += 64 * s1 + 8 * ((prior >> 48) as! i64) + (weighted as! i64);
            s1 += (total >> 48) as! i64;
            k += 64;
        }
        // Eight Adler-32 steps at once. The first byte contributes eight
        // times to the running sum, the last just once.
        while k + 8 <= e {
            let group = data[k..k + 8];
            let a = group[0] as i64;
            let b0 = group[1] as i64;
            let c = group[2] as i64;
            let d = group[3] as i64;
            let f = group[4] as i64;
            let g = group[5] as i64;
            let h = group[6] as i64;
            let j = group[7] as i64;
            s2 += 8 * (s1 + a) + 7 * b0 + 6 * c + 5 * d + 4 * f + 3 * g + 2 * h + j;
            s1 += a + b0 + c + d + f + g + h + j;
            k += 8;
        }
        while k < e { s1 += data[k] as i64; s2 += s1; k += 1; }
        s1 = s1 % 65521;
        s2 = s2 % 65521;
    }
    return s2 * 65536 + s1;
}
fn crc_of(b: const u8[:]) -> i64 {
    var table: i64[256] = [0; 256];
    for i in 256 {
        var c = i;
        for k in 8 { if (c & 1) != 0 { c = 0xEDB88320 ^ (c >> 1); } else { c = c >> 1; } }
        table[i] = c;
    }
    var c: i64 = 0xFFFFFFFF;
    var at: i64 = 0;
    // Slice four bytes at once for large chunks. Avoid the table setup
    // on short chunks such as the PNG header and end marker.
    if b.len >= 4096 {
        var t1: i64[256] = [0; 256];
        var t2: i64[256] = [0; 256];
        var t3: i64[256] = [0; 256];
        for i in 256 {
            t1[i] = table[table[i] & 255] ^ (table[i] >> 8);
            t2[i] = table[t1[i] & 255] ^ (t1[i] >> 8);
            t3[i] = table[t2[i] & 255] ^ (t2[i] >> 8);
        }
        while at + 4 <= b.len {
            let v = c ^ (pixel_word(b[at..at + 4], 0) as i64);
            c = t3[v & 255] ^ t2[(v >> 8) & 255] ^ t1[(v >> 16) & 255] ^ table[(v >> 24) & 255];
            at += 4;
        }
    }
    for x in b[at..] { c = table[(c ^ (x as i64)) & 255] ^ (c >> 8); }
    return c ^ 0xFFFFFFFF;
}
fn png_chunk(out_: u8[>..]&, tag: const u8[:], body: const u8[:]) {
    for i in 4 { out_.push(((body.len >> (24 - i * 8)) & 255) as! u8); }
    let at = out_.len;
    out_.append(tag);
    out_.append(body);
    let c = crc_of(out_[at..]);
    for i in 4 { out_.push(((c >> (24 - i * 8)) & 255) as! u8); }
}
