// TrueType: metrics, character mapping and text measurement.
// Faces are the twelve Liberation fonts: family (0 sans, 1 serif, 2 mono) * 4
// + bold + 2 * italic. They load on first use from the asset directory.
import ks_css;
import os;
import dictionary;

fn fu16(es: const Es&, at: i64) -> i64 { return (es.fdata[at] as i64) * 256 + (es.fdata[at + 1] as i64); }
fn fi16(es: const Es&, at: i64) -> i64 { let v = fu16(es, at); if v >= 32768 { return v - 65536; } return v; }
fn fu32(es: const Es&, at: i64) -> i64 { return fu16(es, at) * 65536 + fu16(es, at + 2); }

fn face_path(i: i64, out: u8[>..]&) {
    arg(arg_count() - 1, out);
    out.append("/fonts/Liberation");
    let fam = i / 4;
    if fam == 0 { out.append("Sans"); } else if fam == 1 { out.append("Serif"); } else { out.append("Mono"); }
    let v = i % 4;
    if v == 0 { out.append("-Regular.ttf"); } else if v == 1 { out.append("-Bold.ttf"); } else if v == 2 { out.append("-Italic.ttf"); } else { out.append("-BoldItalic.ttf"); }
}
fn face_load(es: Es&, i: i64) {
    while es.faces.len < 12 { es.faces.push(Face {}); }
    if es.faces[i].ok { return; }
    var path: u8[>..] = [];
    face_path(i, path);
    let at = es.fdata.len;
    var f = Face { ok: true, at: at };
    if !read_file(path[..], es.fdata) { write_stderr("cannot read font "); write_stderr(path[..]); write_stderr("\n"); es.faces[i] = f; return; }
    let n = fu16(es, at + 4);
    for k in n {
        let e = at + 12 + k * 16;
        let tag = fu32(es, e);
        let off = at + fu32(es, e + 8);
        if tag == 0x68656164 { f.upem = fu16(es, off + 18) as f64; f.long_loca = fu16(es, off + 50) != 0; }      // head
        else if tag == 0x68686561 { f.asc = fi16(es, off + 4) as f64; f.desc = -(fi16(es, off + 6) as f64); f.gap = fi16(es, off + 8) as f64; f.nhm = fu16(es, off + 34); } // hhea
        else if tag == 0x6d617870 { f.nglyphs = fu16(es, off + 4); }   // maxp
        else if tag == 0x686d7478 { f.hmtx = off; }
        else if tag == 0x6c6f6361 { f.loca = off; }
        else if tag == 0x676c7966 { f.glyf = off; }
        else if tag == 0x636d6170 {                                    // cmap
            for j in fu16(es, off + 2) {
                let sub = off + fu32(es, off + 4 + j * 8 + 4);
                let fmt = fu16(es, sub);
                if fmt == 4 && f.cmap < 0 { f.cmap = sub; }
            }
        }
        else if tag == 0x6b65726e { if fu16(es, off + 2) > 0 && fu16(es, off + 8) / 256 == 0 { face_kern(es, i, off + 4); } }   // kern
        else if tag == 0x4f532f32 { if fu16(es, off) >= 2 { f.xh = fi16(es, off + 86) as f64; } }  // OS/2
    }
    if f.xh == 0.0 { f.xh = f.upem * 0.519; }
    es.faces[i] = f;
}
fn face_gid(es: Es&, face: i64, cp: i64) -> i64 {
    let key = face * 0x200000 + cp;
    let hit = es.gids.get(key);
    if hit { return hit; }
    let g = face_lookup(es, face, cp);
    es.gids.insert(key, g);
    return g;
}
fn face_lookup(es: const Es&, face: i64, cp: i64) -> i64 {
    let c = es.faces[face].cmap;
    if c < 0 || cp > 0xFFFF { return 0; }
    let segx2 = fu16(es, c + 6);
    var lo: i64 = 0;
    var hi = segx2 / 2;
    while lo < hi {
        let mid = (lo + hi) / 2;
        if fu16(es, c + 14 + mid * 2) < cp { lo = mid + 1; } else { hi = mid; }
    }
    if lo >= segx2 / 2 { return 0; }
    let start = fu16(es, c + 16 + segx2 + lo * 2);
    if cp < start { return 0; }
    let delta = fu16(es, c + 16 + segx2 * 2 + lo * 2);
    let ro_at = c + 16 + segx2 * 3 + lo * 2;
    let ro = fu16(es, ro_at);
    if ro == 0 { return (cp + delta) % 65536; }
    let g = fu16(es, ro_at + ro + (cp - start) * 2);
    if g == 0 { return 0; }
    return (g + delta) % 65536;
}
// Advance of a character in em units.
fn char_adv(es: Es&, face: i64, cp: i64) -> f64 {
    let key = face * 0x200000 + cp;
    let hit = es.advs.get(key);
    if hit { return hit; }
    face_load(es, face);
    let f = es.faces[face];
    var a = 0.6;
    if f.nhm > 0 {
        var g = face_gid(es, face, cp);
        if cp == 0x200B || cp == 0xFEFF || cp == 0x200D || (cp >= 0xFE00 && cp <= 0xFE0F) { a = 0.0; }
        else if g == 0 && cp >= 0x1100 && cp != 0xA0 { a = 1.0; }
        else {
            if g >= f.nhm { g = f.nhm - 1; }
            a = (fu16(es, f.hmtx + g * 4) as f64) / f.upem;
        }
    }
    es.advs.insert(key, a);
    return a;
}
// Family of a font-family list.
fn font_family(es: Es&, st: i64) -> i64 {
    let v = sv(es, st, X_FONT_FAMILY);
    if v.s < 0 { return 1; }
    let hit = es.family_of.get(v.s);
    if hit { return hit; }
    var text: u8[>..] = [];
    str_utf8(es, v.s, text);
    for i in text.len { if text[i] >= 'A' && text[i] <= 'Z' { text[i] = text[i] + 32; } }
    var r: i64 = -1;
    var i: i64 = 0;
    while i < text.len && r < 0 {
        while i < text.len && (text[i] == ' ' || text[i] == '"' || text[i] == '\'' || text[i] == ',') { i += 1; }
        var e = i;
        while e < text.len && text[e] != ',' && text[e] != '"' && text[e] != '\'' { e += 1; }
        if e > i { r = family_word(text[i..e]); }
        while e < text.len && text[e] != ',' { e += 1; }
        i = e + 1;
    }
    if r < 0 { r = 0; if text.len == 0 { r = 1; } }
    es.family_of.insert(v.s, r);
    return r;
}
fn has_sub(b: const u8[:], s: const u8[:]) -> bool {
    var i: i64 = 0;
    while i + s.len <= b.len {
        var ok = true;
        for c, k in s { if b[i + k] != c { ok = false; break; } }
        if ok { return true; }
        i += 1;
    }
    return false;
}
fn family_word(w: const u8[:]) -> i64 {
    if has_sub(w, "mono") || has_sub(w, "courier") || has_sub(w, "consol") || has_sub(w, "menlo") { return 2; }
    if has_sub(w, "sans") || has_sub(w, "arial") || has_sub(w, "helvetica") || has_sub(w, "system-ui") || has_sub(w, "verdana") || has_sub(w, "tahoma") || has_sub(w, "segoe") || has_sub(w, "roboto") || has_sub(w, "inter") || has_sub(w, "apple-system") { return 0; }
    if has_sub(w, "serif") || has_sub(w, "times") || has_sub(w, "georgia") { return 1; }
    return -1;
}
fn style_face(es: Es&, st: i64) -> i64 {
    var f = font_family(es, st) * 4;
    if s_num(es, st, X_FONT_WEIGHT, 400.0) >= 600.0 { f += 1; }
    let it = s_kw(es, st, X_FONT_STYLE);
    if it == W_ITALIC || it == W_OBLIQUE { f += 2; }
    face_load(es, f);
    return f;
}
fn r0(x: f64) -> f64 { return floor(x + 0.5); }
fn face_asc(es: const Es&, face: i64, size: f64) -> f64 { return r0(es.faces[face].asc * size / es.faces[face].upem); }
fn face_desc(es: const Es&, face: i64, size: f64) -> f64 { return r0(es.faces[face].desc * size / es.faces[face].upem); }
fn face_gap(es: const Es&, face: i64, size: f64) -> f64 { return r0(es.faces[face].gap * size / es.faces[face].upem); }
// Width of es.ltext[lo..lo+n].
fn text_width(es: Es&, face: i64, size: f64, spacing: f64, lo: i64, n: i64) -> f64 {
    var w = 0.0;
    var k: i64 = 0;
    var prev: i64 = -1;
    var i: i64 = 0;
    while i < n {
        var c = es.ltext[lo + i] as i64;
        if c >= 0xD800 && c < 0xDC00 && i + 1 < n {
            c = ((c - 0xD800) << 10) + ((es.ltext[lo + i + 1] as i64) - 0xDC00) + 0x10000;
            i += 1;
        }
        w += char_adv(es, face, c) * size + spacing;
        let g = face_gid(es, face, c);
        if prev >= 0 { k += kern_of(es, face, prev, g); }
        prev = g;
        i += 1;
    }
    if k != 0 { w += (k as f64) * size / es.faces[face].upem; }
    return w;
}
fn kern_of(es: const Es&, face: i64, l: i64, r: i64) -> i64 {
    let v = es.kerns.get((face << 32) | (l << 16) | r);
    if v { return v; }
    return 0;
}
fn face_kern(es: Es&, face: i64, at: i64) {
    let n = fu16(es, at + 6);
    for i in n {
        let e = at + 14 + i * 6;
        es.kerns.insert((face << 32) | (fu16(es, e) << 16) | fu16(es, e + 2), fi16(es, e + 4));
    }
}
