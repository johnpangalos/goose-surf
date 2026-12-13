// Optional distribution format for trusted built-in assets only. Each file
// has a little-endian length and one LZ4 block. Decode into the final buffer
// so a second copy of the prelude or the expanded font is never needed.
import os;
import binary;

fn run_length(src: const u8[:], at: i64, nibble: i64) -> i64, i64 {
    if nibble < 15 { return nibble, at; }
    var n: i64 = 15;
    var p = at;
    while p < src.len {
        let v = src[p];
        n += v;
        p += 1;
        if v < 255 { return n, p; }
    }
    return -1, p;
}

fn asset_block(src: const u8[:], dst: u8[:]) -> bool {
    var p: i64 = 0;
    var w: i64 = 0;
    while p < src.len {
        let tag = src[p] as i64;
        let n, start = run_length(src, p + 1, tag >> 4);
        if n < 0 || start + n > src.len || w + n > dst.len { return false; }
        let input = src[start..start + n];
        if n <= 8 { for i in n { dst[w + i] = input[i]; } }
        else { dst[w..w + n].copy_from(input); }
        w += n;
        p = start + n;
        if p == src.len { return w == dst.len; }
        if p + 2 > src.len { return false; }
        let dist = binary::u16le(src, p) as i64;
        let extra, next = run_length(src, p + 2, tag & 15);
        if dist == 0 || dist > w || extra < 0 || w + extra + 4 > dst.len { return false; }
        // Overlapping matches can repeat within their own output.
        let m = extra + 4;
        if m <= 12 || dist < m {
            for i in m { dst[w + i] = dst[w + i - dist]; }
        } else {
            dst[w..w + m].copy_from(dst[w - dist..w - dist + m]);
        }
        w += m;
        p = next;
    }
    return false;
}

fn read_asset(path: const u8[:], out: u8[>..]&) -> bool {
    if read_file(path, out) { return true; }
    var name: u8[>..] = [];
    name.append(path);
    name.append(".lz4");
    var data: u8[>..] = [];
    if !read_file(name[..], data) || data.len < 5 { return false; }
    let n = binary::u32le(data[..], 0) as i64;
    if n > 16777216 { return false; }
    let at = out.len;
    out.resize(at + n, 0);
    if asset_block(data[4..], out[at..]) { return true; }
    out.resize(at);
    return false;
}
