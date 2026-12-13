// Shared by the browser and the small scene player. Each supplies its
// own storage for the input, output and reusable Huffman tables.
struct BitIn { pos: i64, end: i64, acc: i64 = 0, n: i64 = 0, bad: bool = false, short: bool = false }
// A canonical Huffman table takes HUF numbers of es.huf: how many codes there
// are of each length, then the symbols in order.
const HUF: i64 = 16 + 288;

fn huf_room<T>(es: T&) { if es.huf.len == 0 { for i in HUF * 8 { es.huf.push(0); } } }
// Build table t from the code lengths in es.hlen.
fn huf_build<T>(es: T&, t: i64) {
    let base = t * HUF;
    for i in 16 { es.huf[base + i] = 0; }
    for l in es.hlen { let q = base + l; es.huf[q] = es.huf[q] + 1; }
    es.huf[base] = 0;
    var next: i64[17] = [0; 17];
    for i in 1..16 { next[i + 1] = next[i] + es.huf[base + i]; }
    for s in es.hlen.len {
        let l = es.hlen[s];
        if l > 0 { es.huf[base + 16 + next[l]] = s; next[l] = next[l] + 1; }
    }
}

// ----------------------------------------------------------------- inflate
fn bi_bits<T>(es: const T&, b: BitIn&, k: i64) -> i64 {
    while b.n < k {
        if b.pos < b.end { b.acc = b.acc | ((es.isrc[b.pos] as i64) << b.n); } else { b.bad = true; b.short = true; }
        b.pos += 1;
        b.n += 8;
    }
    let v = b.acc & ((1 << k) - 1);
    b.acc = b.acc >> k;
    b.n -= k;
    return v;
}
fn bi_code<T>(es: const T&, b: BitIn&, t: i64) -> i64 {
    let base = t * HUF;
    var code: i64 = 0; var first: i64 = 0; var index: i64 = 0;
    for l in 1..16 {
        if b.n == 0 { code = code | bi_bits(es, b, 1); }
        else { code = code | (b.acc & 1); b.acc = b.acc >> 1; b.n -= 1; }
        let count = es.huf[base + l];
        if code - count < first { return es.huf[base + 16 + index + (code - first)]; }
        index += count;
        first = (first + count) << 1;
        code = code << 1;
    }
    b.bad = true;
    return 0;
}
// The deflate stream at es.isrc[from..end], appended to es.idat.
fn inflate<T>(es: T&, from: i64, end: i64) -> bool {
    return inflate_end(es, from, end) >= 0;
}
// Offset after the final block, -1 for incomplete input, -2 for invalid data.
fn inflate_end<T>(es: T&, from: i64, end: i64) -> i64 {
    return inflate_until(es, from, end, 600000000);
}
fn inflate_until<T>(es: T&, from: i64, end: i64, cap: i64) -> i64 {
    let len_base: i64[29] = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
    let len_bits: i64[29] = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
    let dist_base: i64[30] = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
    let order: i64[19] = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
    huf_room(es);
    var b = BitIn { pos: from, end: end };
    let start = es.idat.len;
    loop {
        let last = bi_bits(es, b, 1);
        let kind = bi_bits(es, b, 2);
        if b.short { return -1; }
        if kind == 3 { return -2; }
        if kind == 0 {
            b.acc = 0;
            b.n = 0;
            if b.pos + 4 > b.end { return -1; }
            let n = (es.isrc[b.pos] as i64) + (es.isrc[b.pos + 1] as i64) * 256;
            if n + le16(es, b.pos + 2) != 65535 { return -2; }
            b.pos += 4;
            if es.idat.len + n > cap { return -2; }
            if b.pos + n > b.end { es.idat.append(es.isrc[b.pos..b.end]); return -1; }
            es.idat.append(es.isrc[b.pos..b.pos + n]);
            b.pos += n;
        } else {
            es.hlen.clear();
            var nl: i64 = 288;
            if kind == 1 {
                for i in 288 { if i < 144 { es.hlen.push(8); } else if i < 256 { es.hlen.push(9); } else if i < 280 { es.hlen.push(7); } else { es.hlen.push(8); } }
                huf_build(es, 0);
                es.hlen.clear();
                for i in 30 { es.hlen.push(5); }
                huf_build(es, 1);
            } else {
                nl = bi_bits(es, b, 5) + 257;
                let nd = bi_bits(es, b, 5) + 1;
                let nc = bi_bits(es, b, 4) + 4;
                if b.short { return -1; }
                if nl > 286 || nd > 30 { return -2; }
                for i in 19 { es.hlen.push(0); }
                for i in nc { let v = bi_bits(es, b, 3); es.hlen[order[i]] = v; }
                if b.short { return -1; }
                huf_build(es, 2);
                if !valid_lengths(es, 2) { return -2; }
                es.hlen.clear();
                while es.hlen.len < nl + nd {
                    let s = bi_code(es, b, 2);
                    if b.bad { if b.short { return -1; } return -2; }
                    if s < 16 { es.hlen.push(s); continue; }
                    var rep: i64 = 0;
                    var v: i64 = 0;
                    if s == 16 {
                        if es.hlen.len == 0 { return -2; }
                        v = es.hlen[es.hlen.len - 1];
                        rep = 3 + bi_bits(es, b, 2);
                    } else if s == 17 { rep = 3 + bi_bits(es, b, 3); } else { rep = 11 + bi_bits(es, b, 7); }
                    for i in rep { es.hlen.push(v); }
                }
                if b.short { return -1; }
                if es.hlen[256] == 0 || es.hlen.len > nl + nd { return -2; }
                let at = es.hlen.len - nd;
                es.hlen2.clear();
                for i in nd { es.hlen2.push(es.hlen[at + i]); }
                es.hlen.resize(at);
                huf_build(es, 0);
                es.hlen.clear();
                for v in es.hlen2 { es.hlen.push(v); }
                huf_build(es, 1);
                if !valid_lengths(es, 0) || !valid_lengths(es, 1) { return -2; }
            }
            loop {
                let s = bi_code(es, b, 0);
                if b.bad { if b.short { return -1; } return -2; }
                if s < 256 { if es.idat.len >= cap { return -2; } es.idat.push(s as! u8); continue; }
                if s == 256 { break; }
                if s > 285 { return -2; }
                let n = len_base[s - 257] + bi_bits(es, b, len_bits[s - 257]);
                let ds = bi_code(es, b, 1);
                if b.short { return -1; }
                if ds > 29 || b.bad { return -2; }
                let d = dist_base[ds] + bi_bits(es, b, max(0, ds / 2 - 1));
                if b.short { return -1; }
                if d > es.idat.len - start || es.idat.len + n > cap { return -2; }
                // With overlapping matches, bytes already copied extend the
                // repeating pattern. Double the available prefix each time.
                let at = es.idat.len;
                if n < 12 {
                    for i in n { let v = es.idat[at - d + i]; es.idat.push(v); }
                } else if d == 1 {
                    let v = es.idat[at - 1];
                    es.idat.resize(at + n, v);
                } else {
                    var written: i64 = 0;
                    while written < n {
                        let amount = min(n - written, d + written);
                        es.idat.append(es.idat[at - d..at - d + amount]);
                        written += amount;
                    }
                }
            }
        }
        if last == 1 { return b.pos; }
    }
    return -2;
}


fn valid_lengths<T>(es: const T&, t: i64) -> bool {
    var left: i64 = 1;
    var count: i64 = 0;
    for i in 1..16 {
        let n = es.huf[t * HUF + i];
        count += n;
        left = left * 2 - n;
        if left < 0 { return false; }
    }
    return left == 0 || (t == 1 && count == 0) || (t != 2 && count == 1 && es.huf[t * HUF + 1] == 1);
}

// --------------------------------------------------------------------- PNG
fn be16<T>(es: const T&, at: i64) -> i64 { return (es.isrc[at] as i64) * 256 + (es.isrc[at + 1] as i64); }
fn be32<T>(es: const T&, at: i64) -> i64 { return be16(es, at) * 65536 + be16(es, at + 2); }
fn le16<T>(es: const T&, at: i64) -> i64 { return (es.isrc[at + 1] as i64) * 256 + (es.isrc[at] as i64); }
fn src_is<T>(es: const T&, at: i64, s: const u8[:]) -> bool {
    if at + s.len > es.isrc.len { return false; }
    for i in s.len { if es.isrc[at + i] != s[i] { return false; } }
    return true;
}
fn paeth(a: i64, b: i64, c: i64) -> i64 {
    let p = a + b - c;
    let pa = abs_i(p - a); let pb = abs_i(p - b); let pc = abs_i(p - c);
    if pa <= pb && pa <= pc { return a; }
    if pb <= pc { return b; }
    return c;
}
fn abs_i(v: i64) -> i64 { if v < 0 { return -v; } return v; }
