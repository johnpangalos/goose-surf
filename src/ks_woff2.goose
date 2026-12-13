// WOFF2 fonts: the tables come in one Brotli stream, with outlines and
// advances packed in ways of their own. Builds without the native decoder
// can receive expanded data from the development host.
extern fn ks_has_brotli() -> i64;
extern fn ks_brotli(input: const u8[:], output: u8[:]) -> i64;
const WOFF2_TAGS: const u8[:] = "cmapheadhheahmtxmaxpnameOS/2postcvt fpgmglyflocaprepCFF VORGEBDTEBLCgasphdmxkernLTSHPCLTVDMXvheavmtxBASEGDEFGPOSGSUBEBSCJSTFMATHCBDTCBLCCOLRCPALSVG sbixacntavarbdatblocbslncvarfdscfeatfmtxfvargvarhstyjustlcarmortmorxopbdproptrakZapfSilfGlatGlocFeatSill";
// Where reading has come to in es.isrc.
struct W2Read { at: i64, ok: bool = true }
fn w2_byte(es: const Es&, r: W2Read&) -> i64 {
    if r.at < 0 || r.at >= es.isrc.len { r.ok = false; return 0; }
    r.at += 1;
    return es.isrc[r.at - 1] as i64;
}
fn w2_short(es: const Es&, r: W2Read&) -> i64 { let a = w2_byte(es, r); return a * 256 + w2_byte(es, r); }
fn w2_long(es: const Es&, r: W2Read&) -> i64 { let a = w2_short(es, r); return a * 65536 + w2_short(es, r); }
fn w2_base128(es: const Es&, r: W2Read&) -> i64 {
    var v: i64 = 0;
    for i in 5 {
        let b = w2_byte(es, r);
        v = v * 128 + (b & 127);
        if b < 128 { return v; }
    }
    r.ok = false;
    return 0;
}
fn w2_255(es: const Es&, r: W2Read&) -> i64 {
    let c = w2_byte(es, r);
    if c == 253 { return w2_short(es, r); }
    if c == 255 { return w2_byte(es, r) + 253; }
    if c == 254 { return w2_byte(es, r) + 506; }
    return c;
}
fn fd16(es: Es&, v: i64) { es.fdata.push(((v >> 8) & 255) as! u8); es.fdata.push((v & 255) as! u8); }
fn fd32(es: Es&, v: i64) { fd16(es, v >> 16); fd16(es, v); }
fn fd_set16(es: Es&, at: i64, v: i64) { es.fdata[at] = ((v >> 8) & 255) as! u8; es.fdata[at + 1] = (v & 255) as! u8; }
struct W2Table { tag: i64, size: i64, from: i64, len: i64, packed: bool, at: i64 = 0 }
// Append the reconstructed OpenType font to es.fdata.
fn font_woff2(es: Es&) -> bool {
    let base = es.fdata.len;
    var r = W2Read { at: 12 };
    let n = w2_short(es, r);
    if n == 0 || n > 64 || be32(es, 4) == 0x74746366 { return false; }
    r.at = 48;
    var tables: W2Table[64] = [W2Table { tag: 0, size: 0, from: 0, len: 0, packed: false }; 64];
    var glyf: i64 = -1; var loca: i64 = -1; var hhea: i64 = -1; var hmtx: i64 = -1; var head: i64 = -1; var maxp: i64 = -1;
    for i in n {
        let f = w2_byte(es, r);
        var tag: i64 = 0;
        if (f & 63) == 63 { tag = w2_long(es, r); }
        else { for j in 4 { let c = WOFF2_TAGS[(f & 63) * 4 + j]; tag = tag * 256 + (c as i64); } }
        let size = w2_base128(es, r);
        var len = size;
        let kind = f >> 6;
        let outline = tag == 0x676c7966 || tag == 0x6c6f6361;
        let packed = if outline { kind != 3 } else { kind != 0 };
        if packed { len = w2_base128(es, r); }
        if size > 40000000 || len > 40000000 { return false; }
        tables[i] = W2Table { tag: tag, size: size, from: 0, len: len, packed: packed };
        if tag == 0x676c7966 { glyf = i; } else if tag == 0x6c6f6361 { loca = i; } else if tag == 0x68686561 { hhea = i; }
        else if tag == 0x686d7478 { hmtx = i; } else if tag == 0x68656164 { head = i; } else if tag == 0x6d617870 { maxp = i; }
    }
    if !r.ok { return false; }
    var from = r.at;
    for i in n { tables[i].from = from; from += tables[i].len; }
    if head < 0 || from - r.at > 40000000 { return false; }
    if ks_has_brotli() != 0 {
        let size = be32(es, 20);
        if size == 0 || r.at + size > es.isrc.len || from <= r.at { return false; }
        var compressed: u8[>..] = [];
        compressed.append(es.isrc[r.at..r.at + size]);
        es.isrc.resize(from, 0);
        if ks_brotli(compressed[..], es.isrc[r.at..]) == 0 { return false; }
    } else if from > es.isrc.len { return false; }
    fd32(es, be32(es, 4));
    fd16(es, n);
    fd16(es, 0); fd16(es, 0); fd16(es, 0);
    for i in n * 4 { fd32(es, 0); }
    // glyf first, as it says what loca is
    var sides: i64[>..] = []; // the left edge of each glyph
    var ends: i64[>..] = [];
    for pass in 2 {
        for i in n {
            if (i == glyf) != (pass == 0) { continue; }
            let t = tables[i];
            let d = base + 12 + i * 16;
            put_be32(es, d, t.tag);
            let at = es.fdata.len;
            if i == glyf && t.packed {
                if loca < 0 || !w2_glyphs(es, t.from, t.len, ends, sides) { return false; }
            }
            else if i == loca && t.packed { if ends.len == 0 { return false; } fd32(es, 0); for x in ends { fd32(es, x); } }
            else if i == hmtx && t.packed {
                if hhea < 0 || maxp < 0 { return false; }
                let nh = be16(es, tables[hhea].from + 34);
                let ng = be16(es, tables[maxp].from + 4);
                var q = W2Read { at: t.from };
                let f = w2_byte(es, q);
                var lsb = W2Read { at: q.at + nh * 2 };
                for k in ng {
                    if k < nh { fd16(es, w2_short(es, q)); }
                    let given = if k < nh { (f & 1) == 0 } else { (f & 2) == 0 };
                    if given { fd16(es, w2_short(es, lsb)); }
                    else if k < sides.len { fd16(es, sides[k]); }
                    else { fd16(es, 0); }
                }
                if !q.ok || !lsb.ok { return false; }
            }
            else { for j in t.len { let x = es.isrc[t.from + j]; es.fdata.push(x); } }
            if i == head && t.len >= 54 && glyf >= 0 && tables[glyf].packed { fd_set16(es, at + 50, 1); }
            put_be32(es, d + 8, at - base);
            put_be32(es, d + 12, es.fdata.len - at);
            while es.fdata.len % 4 != 0 { es.fdata.push(0); }
        }
    }
    return true;
}
// The outlines packed in the bytes of es.isrc from `from`, written out; where
// each ends goes on `ends`, and its left edge on `sides`.
fn w2_glyphs(es: Es&, from: i64, len: i64, ends: i64[>..]&, sides: i64[>..]&) -> bool {
    if len < 36 { return false; }
    let n = be16(es, from + 4);
    var at = from + 36;
    var s: W2Read[7] = [W2Read { at: 0 }; 7]; // contours, points, flags, places, parts, boxes, instructions
    for k in 7 {
        s[k].at = at;
        at += be32(es, from + 8 + k * 4);
    }
    if at > from + len { return false; }
    let bits = s[5].at;
    s[5].at += 4 * ((n + 31) >> 5);
    let base = es.fdata.len;
    var xs: i64[>..] = [];
    var ys: i64[>..] = [];
    var on: bool[>..] = [];
    var last: i64[>..] = [];
    for g in n {
        var nc = w2_short(es, s[0]);
        if nc >= 32768 { nc -= 65536; }
        if bits + (g >> 3) >= es.isrc.len { return false; }
        let boxed = (((es.isrc[bits + (g >> 3)] as i64) >> (7 - (g & 7))) & 1) != 0;
        var side: i64 = 0;
        if nc < 0 {
            if !boxed { return false; }
            fd16(es, 0xFFFF);
            for k in 4 { let v = w2_short(es, s[5]); fd16(es, v); if k == 0 { side = v; } }
            var more = true;
            var told = false;
            while more && s[4].ok {
                let f = w2_short(es, s[4]);
                more = (f & 0x20) != 0;
                if (f & 0x100) != 0 { told = true; }
                fd16(es, f & 0xFEFF);
                fd16(es, w2_short(es, s[4]));
                var k: i64 = 2;
                if (f & 1) != 0 { k = 4; }
                if (f & 8) != 0 { k += 2; } else if (f & 0x40) != 0 { k += 4; } else if (f & 0x80) != 0 { k += 8; }
                for j in k { es.fdata.push(w2_byte(es, s[4]) as! u8); }
            }
            if told { let _k = w2_255(es, s[3]); }
        }
        else if nc > 0 {
            xs.clear(); ys.clear(); on.clear(); last.clear();
            var total: i64 = 0;
            for k in nc { total += w2_255(es, s[1]); last.push(total - 1); }
            if total > 65535 || !s[1].ok { return false; }
            var x: i64 = 0;
            var y: i64 = 0;
            for k in total {
                let f0 = w2_byte(es, s[2]);
                let f = f0 & 127;
                on.push(f0 < 128);
                var dx: i64 = 0;
                var dy: i64 = 0;
                let b = w2_byte(es, s[3]);
                if f < 10 { dy = w2_sign(f, ((f & 14) << 7) + b); }
                else if f < 20 { dx = w2_sign(f, (((f - 10) & 14) << 7) + b); }
                else if f < 84 { let q = f - 20; dx = w2_sign(f, 1 + (q & 0x30) + (b >> 4)); dy = w2_sign(f >> 1, 1 + ((q & 12) << 2) + (b & 15)); }
                else if f < 120 { let q = f - 84; dx = w2_sign(f, 1 + ((q / 12) << 8) + b); dy = w2_sign(f >> 1, 1 + (((q % 12) >> 2) << 8) + w2_byte(es, s[3])); }
                else if f < 124 { let c = w2_byte(es, s[3]); dx = w2_sign(f, (b << 4) + (c >> 4)); dy = w2_sign(f >> 1, ((c & 15) << 8) + w2_byte(es, s[3])); }
                else {
                    let c = w2_byte(es, s[3]);
                    dx = w2_sign(f, (b << 8) + c);
                    let e = w2_byte(es, s[3]);
                    dy = w2_sign(f >> 1, (e << 8) + w2_byte(es, s[3]));
                }
                x += dx;
                y += dy;
                xs.push(x);
                ys.push(y);
            }
            let _k = w2_255(es, s[3]); // its instructions, which go unused
            fd16(es, nc);
            if boxed { for k in 4 { let v = w2_short(es, s[5]); fd16(es, v); if k == 0 { side = v; } } }
            else {
                var x0: i64 = 32767; var y0: i64 = 32767; var x1: i64 = -32768; var y1: i64 = -32768;
                for k in total { x0 = min(x0, xs[k]); x1 = max(x1, xs[k]); y0 = min(y0, ys[k]); y1 = max(y1, ys[k]); }
                fd16(es, x0); fd16(es, y0); fd16(es, x1); fd16(es, y1);
                side = x0;
            }
            for k in last { fd16(es, k); }
            fd16(es, 0);
            for k in total { es.fdata.push(if on[k] { 1 as u8 } else { 0 as u8 }); }
            x = 0;
            for k in total { fd16(es, xs[k] - x); x = xs[k]; }
            y = 0;
            for k in total { fd16(es, ys[k] - y); y = ys[k]; }
        }
        for k in 6 { if !s[k].ok { return false; } }
        while (es.fdata.len - base) % 4 != 0 { es.fdata.push(0); }
        ends.push(es.fdata.len - base);
        sides.push(side);
    }
    return true;
}
fn w2_sign(f: i64, v: i64) -> i64 { if (f & 1) != 0 { return v; } return -v; }
