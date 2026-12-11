// CompressionStream uses the same DEFLATE codec as PNG. The prelude owns
// the stream buffers. These calls are synchronous and cannot reenter JS.
import ks_paint;

fn gzip_start(es: const Es&) -> i64 {
    let len = es.isrc.len;
    if len < 10 { return -1; }
    let flags = es.isrc[3] as i64;
    if le16(es, 0) != 0x8B1F || es.isrc[2] != 8 || flags >= 32 { return -2; }
    var p: i64 = 10;
    if (flags & 4) != 0 {
        if p + 2 > len { return -1; }
        p += 2 + le16(es, p);
        if p > len { return -1; }
    }
    for i in 2 {
        if (flags & (8 << i)) == 0 { continue; }
        while p < len && es.isrc[p] != 0 { p += 1; }
        if p == len { return -1; }
        p += 1;
    }
    if (flags & 2) != 0 {
        if p + 2 > len { return -1; }
        if le16(es, p) != (crc_of(es.isrc[0..p]) & 65535) { return -2; }
        p += 2;
    }
    return p;
}
fn codec_end(es: Es&, gzip: bool, raw: bool) -> i64 {
    let len = es.isrc.len;
    var start: i64 = 0;
    if gzip {
        start = gzip_start(es);
        if start < 0 { return start; }
    } else if !raw {
        if len < 2 { return -1; }
        let cm = es.isrc[0] as i64;
        if (cm & 15) != 8 || cm >= 128 || (es.isrc[1] & 32) != 0 || be16(es, 0) % 31 != 0 { return -2; }
        start = 2;
    }
    let p = inflate_end(es, start, len);
    if p < 0 || raw { return p; }
    if gzip {
        if p + 8 > len { return -1; }
        if le16(es, p) + le16(es, p + 2) * 65536 != crc_of(es.idat[..]) ||
            le16(es, p + 4) + le16(es, p + 6) * 65536 != es.idat.len { return -2; }
        return p + 8;
    }
    if p + 4 > len { return -1; }
    if be32(es, p) != adler32(es.idat[..]) { return -2; }
    return p + 4;
}
fn trailer_le(es: Es&, n: i64) {
    for i in 4 { es.units.push(((n >> (8 * i)) & 255) as! u16); }
}
fn stream_codec(es: Es&, format: i64, data: i64, decode: bool, last: bool) -> Val {
    let gzip = str_eq_ascii(es, format, "gzip");
    let raw = str_eq_ascii(es, format, "deflate-raw");
    let s = es.strs[data];
    let obj = plain_obj(es);
    var mark = es.units.len;
    if decode {
        es.isrc.clear();
        es.idat.clear();
        for i in s.len { es.isrc.push(es.units[s.start + i] as! u8); }
        let p = codec_end(es, gzip, raw);
        if p == -2 || (last && p < 0) {
            put_named(es, obj, "error", v_str(str_new(es, "Invalid or incomplete compressed data")));
            return v_obj(obj);
        }
        put_named(es, obj, "ended", v_bool(p >= 0));
        put_named(es, obj, "extra", v_bool(p >= 0 && p < s.len));
        mark = es.units.len;
        for x in es.idat { es.units.push(x as u16); }
    } else {
        es.zin.clear();
        for i in s.len { es.zin.push(es.units[s.start + i] as! u8); }
        zlib(es, true);
        if gzip {
            let header: u16[10] = [31, 139, 8, 0, 0, 0, 0, 0, 0, 255];
            for x in header { es.units.push(x); }
        }
        if raw || gzip {
            for i in 2..(es.zout.len - 4) { es.units.push(es.zout[i] as u16); }
        } else {
            for x in es.zout { es.units.push(x as u16); }
        }
        if gzip { trailer_le(es, crc_of(es.zin[..])); trailer_le(es, s.len); }
    }
    let result = js_text(es, str_from_tail(es, mark));
    put_named(es, obj, "bytes", v_str(result));
    return v_obj(obj);
}
