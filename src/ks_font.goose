// TrueType: metrics, character mapping and text measurement.
// Faces are the twelve Liberation fonts: family (0 sans, 1 serif, 2 mono) * 4
// + bold + 2 * italic. They load on first use from the asset directory.
import ks_css;
import ks_assets;
import ks_image;
import os;
import dictionary;
import ks_shape;
import ks_cff;

fn fu16(es: const Es&, at: i64) -> i64 {
    if at < 0 || at + 1 >= es.fdata.len { return 0; }
    return (es.fdata[at] as i64) * 256 + (es.fdata[at + 1] as i64);
}
fn fu8(es: const Es&, at: i64) -> i64 { if at < 0 || at >= es.fdata.len { return 0; } return es.fdata[at] as i64; }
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
    if !read_asset(path[..], es.fdata) { write_stderr("cannot read font "); write_stderr(path[..]); write_stderr("\n"); es.faces[i] = Face { ok: true, at: at }; return; }
    face_parse(es, i, at, at);
}
// Match baseline tags to coordinates for the default script, falling
// back to Latin and then to the first script as for canvas metrics.
fn base_axis(es: const Es&, off: i64, end: i64, axis: i64) -> BaseAxis {
    var out = BaseAxis {};
    let start = off + axis;
    if axis == 0 || start + 4 > end { return out; }
    let tags = start + fu16(es, start);
    let list = start + fu16(es, start + 2);
    if tags == start || list == start || tags + 2 > end || list + 2 > end { return out; }
    let n = fu16(es, tags);
    let count = fu16(es, list);
    if tags + 2 + n * 4 > end || list + 2 + count * 6 > end { return out; }
    var pick = list;
    for i in count {
        let rec = list + 2 + i * 6;
        let script = fu32(es, rec);
        if pick == list || script == 0x44464c54 || script == 0x6c61746e {
            pick = list + fu16(es, rec + 4);
            if script == 0x44464c54 { break; }
        }
    }
    if pick == list || pick + 6 > end { return out; }
    let values = pick + fu16(es, pick);
    if values == pick || values + 4 > end { return out; }
    let m = fu16(es, values + 2);
    if values + 4 + m * 2 > end { return out; }
    for i in min(n, m) {
        let pos = values + fu16(es, values + 4 + i * 2);
        if pos == values || pos + 4 > end { continue; }
        let format = fu16(es, pos);
        if format < 1 || format > 3 { continue; }
        let tag = fu32(es, tags + 2 + i * 4);
        let coord = fi16(es, pos + 2) as i32;
        if tag == 0x726f6d6e { out.roman = coord; }
        else if tag == 0x68616e67 { out.hang = coord; }
        else if tag == 0x6964656f { out.ideo = coord; }
        else if tag == 0x69647470 { out.idtp = coord; }
        else if tag == 0x69636662 { out.icfb = coord; }
        else if tag == 0x69636674 { out.icft = coord; }
    }
    return out;
}
// Finds the tables of the font at es.fdata[at..], by the list of them at dir,
// which becomes face i.
fn face_parse(es: Es&, i: i64, at: i64, dir: i64) {
    var f = Face { ok: true, at: at };
    let n = fu16(es, dir + 4);
    var typo: i64 = -1;
    for k in n {
        let e = dir + 12 + k * 16;
        let tag = fu32(es, e);
        let off = at + fu32(es, e + 8);
        if tag == 0x68656164 { // head
            f.span = (fi16(es, off + 40) - fi16(es, off + 36)) as f64;
            f.upem = fu16(es, off + 18) as f64;
            f.long_loca = fu16(es, off + 50) != 0;
            if fu32(es, e + 12) >= 46 && off + 46 <= es.fdata.len && (fu16(es, off + 44) & 1) != 0 {
                f.intrinsic_bold = true;
            }
        }
        else if tag == 0x68686561 { f.asc = fi16(es, off + 4) as f64; f.desc = -(fi16(es, off + 6) as f64); f.gap = fi16(es, off + 8) as f64; f.nhm = fu16(es, off + 34); } // hhea
        else if tag == 0x6e616d65 { f.names = off; f.names_len = fu32(es, e + 12); }
        else if tag == 0x706f7374 {  // post
            let tlen = fu32(es, e + 12);
            if tlen >= 32 && off + tlen <= es.fdata.len {
                let ver = fu32(es, off);
                if ver == 0x00010000 || ver == 0x00020000 || ver == 0x00025000 || ver == 0x00030000 {
                    f.underline_pos = fi16(es, off + 8);
                    f.underline_th = fi16(es, off + 10);
                    f.has_underline_pos = true;
                }
            }
        }
        else if tag == 0x6d617870 { f.nglyphs = fu16(es, off + 4); }   // maxp
        else if tag == 0x686d7478 { f.hmtx = off; }
        else if tag == 0x76686561 && fu32(es, e + 12) >= 36 { f.nvm = fu16(es, off + 34); } // vhea
        else if tag == 0x766d7478 { f.vmtx = off; } // vmtx
        else if tag == 0x6c6f6361 { f.loca = off; }
        else if tag == 0x676c7966 { f.glyf = off; }
        else if tag == 0x636d6170 {                                    // cmap
            for j in fu16(es, off + 2) {
                let sub = off + fu32(es, off + 4 + j * 8 + 4);
                let fmt = fu16(es, sub);
                if fmt == 4 && f.cmap < 0 { f.cmap = sub; }
                if fmt == 12 && f.cmap12 < 0 { f.cmap12 = sub; }
            }
        }
        else if tag == 0x6b65726e { if fu16(es, off + 2) > 0 && fu16(es, off + 8) / 256 == 0 { face_kern(es, i, off + 4); } }   // kern
        else if tag == 0x43464620 { f.cff = off; }
        else if tag == 0x66766172 {
            f.fvar = off;
            f.fvar_len = fu32(es, e + 12);
            for a in axis_count(es, off) { if axis_tag(es, off, a) == 0x6f70737a { es.has_opsz = true; } }
        }
        else if tag == 0x4d564152 { f.mvar = off; f.mvar_len = fu32(es, e + 12); }
        else if tag == 0x43424c43 { f.cblc = off; }
        else if tag == 0x43424454 { f.cbdt = off; }
        else if tag == 0x434f4c52 { f.colr = off; }
        else if tag == 0x4350414c { f.cpal = off; }
        else if tag == 0x61766172 { f.avar = off; }
        else if tag == 0x67766172 { f.gvar = off; }
        else if tag == 0x48564152 { f.hvar = off; }
        else if tag == 0x4d415448 && fu32(es, e + 12) >= 10 { f.math = off; }
        else if tag == 0x47504f53 { f.gpos = off; }
        else if tag == 0x47535542 { f.gsub = off; if fu32(es, off) == 0x00010001 && fu32(es, off + 10) != 0 { es.has_axis_subs = true; } }
        else if tag == 0x42415345 {  // BASE
            let tlen = fu32(es, e + 12);
            if tlen >= 8 && off + tlen <= es.fdata.len {
                f.horizontal = base_axis(es, off, off + tlen, fu16(es, off + 4));
                f.vertical = base_axis(es, off, off + tlen, fu16(es, off + 6));
            }
        }
        else if tag == 0x4f532f32 {  // OS/2
            let tlen = fu32(es, e + 12);
            if tlen >= 6 && off + 6 <= es.fdata.len {
                let weight_class = fu16(es, off + 4);
                if weight_class >= 700 && weight_class <= 1000 { f.intrinsic_bold = true; }
            }
            if tlen >= 64 && off + 64 <= es.fdata.len && (fu16(es, off + 62) & 32) != 0 {
                f.intrinsic_bold = true;
            }
            f.avg = fi16(es, off + 2) as f64;
            let up = fi16(es, off + 68) as f64;
            let down = -(fi16(es, off + 70) as f64);
            if up > 0.0 && down >= 0.0 { f.em = up / (up + down); }
            if fu16(es, off) >= 2 { f.xh = fi16(es, off + 86) as f64; f.cap = fi16(es, off + 88) as f64; }
            if fu16(es, off) >= 4 && (fu16(es, off + 62) & 0x80) != 0 { typo = off + 68; }
        }
    }
    if typo >= 0 { f.asc = fi16(es, typo) as f64; f.desc = -(fi16(es, typo + 2) as f64); f.gap = fi16(es, typo + 4) as f64; }
    if f.em == 0.0 { f.em = if f.asc + f.desc > 0.0 { f.asc / (f.asc + f.desc) } else { 0.8 }; }
    if f.xh == 0.0 { f.xh = f.upem * 0.519; }
    if f.cap == 0.0 { f.cap = f.upem * 0.7; }
    f.avg /= max(1.0, f.upem);
    f.span /= max(1.0, f.upem);
    es.faces[i] = f;
}
// Decode a platform name from the selected face. Prefer Windows English
// or a Unicode record, falling back to ASCII in old Macintosh records.
fn face_name(es: Es&, face: i64, kind: i64) -> i64 {
    let at = es.faces[face].names;
    let end = at + es.faces[face].names_len;
    if at <= 0 || at + 6 > end || end > es.fdata.len { return -1; }
    let count = fu16(es, at+2);
    let pool = at + fu16(es, at+4);
    if at + 6 + count*12 > pool || pool > end { return -1; }
    var score: i64 = 0;
    var start: i64 = 0;
    var size: i64 = 0;
    for i in count {
        let rec = at + 6 + i*12;
        if fu16(es, rec+6) != kind { continue; }
        let platform = fu16(es, rec);
        let lang = fu16(es, rec+4);
        let n = fu16(es, rec+8);
        let offset = pool + fu16(es, rec+10);
        if n == 0 || n > 4096 || offset+n > end { continue; }
        var rank: i64 = 0;
        if platform == 3 && n%2 == 0 { rank = if lang == 0x0409 { 4 } else { 2 }; }
        else if platform == 0 && n%2 == 0 { rank = 3; }
        else if platform == 1 && lang == 0 { rank = 1; }
        if rank > score { score = rank; start = offset; size = n; }
    }
    if score == 0 { return -1; }
    let from = es.units.len;
    if score == 1 {
        for j in size {
            let code = fu8(es, start+j);
            if code > 127 { es.units.resize(from); return -1; }
            es.units.push(code as! u16);
        }
    } else {
        for j in size/2 { es.units.push(fu16(es, start+2*j) as! u16); }
    }
    return str_from_tail(es, from);
}

fn face_gid(es: Es&, face: i64, cp: i64) -> i64 {
    let key = face * 0x200000 + cp;
    let hit = es.gids.get(key);
    if hit { return hit; }
    var g = face_lookup(es, face, cp);
    // Keep the nonbreaking character for layout even when the font
    // provides only the ordinary hyphen glyph.
    if g == 0 && cp == 0x2011 { g = face_lookup(es, face, 0x2010); }
    es.gids.insert(key, g);
    return g;
}
fn face_lookup(es: const Es&, face: i64, cp: i64) -> i64 {
    let m = es.faces[face].cmap12;
    if m >= 0 {
        var a: i64 = 0;
        var z = min(fu32(es, m + 12), (es.fdata.len - m) / 12);
        while a < z {
            let mid = (a + z) / 2;
            let at = m + 16 + mid * 12;
            if cp < fu32(es, at) { z = mid; } else if cp > fu32(es, at + 4) { a = mid + 1; } else { return fu32(es, at + 8) + cp - fu32(es, at); }
        }
        return 0;
    }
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
// Characters that only say something about others.
fn is_unseen(cp: i64) -> bool {
    if cp < 0x200B { return cp == 0xAD || cp == 0x34F || cp == 0x61C || (cp >= 0x180B && cp <= 0x180F); }
    return cp <= 0x200F || (cp >= 0x202A && cp <= 0x202E) || (cp >= 0x2060 && cp <= 0x206F) || (cp >= 0xFE00 && cp <= 0xFE0F) || cp == 0xFEFF || cp >= 0xE0000;
}
struct AsciiFace { kern_at: i64 = 0, kern_n: i64 = 0, state: i64 = 0, lk0: i64 = 0, lk1: i64 = 0 }
struct AsciiChar { gid: i64 = 0, adv: f64 = 0.0 }
var ascii_faces: AsciiFace[>..] = [];
var ascii_chars: AsciiChar[>..] = [];

fn ascii_prepare(es: Es&, face: i64) -> bool {
    if face < 0 || face >= es.faces.len { return false; }
    if face < ascii_faces.len && ascii_faces[face].state != 0 { return ascii_faces[face].state == 1; }
    let f = es.faces[face];
    if !f.ok || f.chain >= 0 || f.subs_n > 0 || f.ligs_n > 0 || f.kerns_n > 0 || f.whole || f.nhm <= 0 || f.upem <= 0.0 {
        if face >= ascii_faces.len { ascii_faces.resize(face + 1, AsciiFace {}); }
        ascii_faces[face].state = -1;
        return false;
    }
    let need = face + 1;
    if ascii_faces.len < need { ascii_faces.resize(need, AsciiFace {}); }
    if ascii_chars.len < need * 128 { ascii_chars.resize(need * 128, AsciiChar {}); }
    let base = face * 128;
    var maxg: i64 = 0;
    for c in 128 {
        let g = face_lookup(es, face, c);
        ascii_chars[base + c].gid = g;
        ascii_chars[base + c].adv = hmtx_adv(es, face, g);
        if g > maxg { maxg = g; }
    }
    let kface = if f.base >= 0 { f.base } else { face };
    var lk0: i64 = 0;
    var lk1: i64 = 0;
    if !f.nokern && kface >= 0 && kface < ascii_faces.len && ascii_faces[kface].kern_at > 0 && maxg > 0 {
        let kat = ascii_faces[kface].kern_at;
        let kn = fu16(es, kat + 6);
        // A collision only adds a kern_of lookup. Keep scratch storage
        // independent of glyph numbering, including for large fonts.
        var left: bool[1024] = [false; 1024];
        for ki in kn {
            let lg = fu16(es, kat + 14 + ki * 6);
            if lg > 0 && lg <= maxg { left[lg & 1023] = true; }
        }
        for c in 128 {
            let g = ascii_chars[base + c].gid;
            if g > 0 && left[g & 1023] {
                if c < 64 { lk0 = lk0 | (1 << c); }
                else { lk1 = lk1 | (1 << (c - 64)); }
            }
        }
    }
    ascii_faces[face].lk0 = lk0;
    ascii_faces[face].lk1 = lk1;
    ascii_faces[face].state = 1;
    return true;
}

// Use the same pixel advance for layout spaces and ch units as for
// individually shaped glyphs, including web fonts with integer advances.
fn metric_advance(es: Es&, face: i64, cp: i64, size: f64) -> f64 {
    let w = char_adv(es, face, cp) * size;
    if face >= BUILTIN_FACES && es.faces[face_for(es,face,cp)].whole { return floor(w + 0.5); }
    return w;
}
// Advance of a character in em units.
fn char_adv(es: Es&, first: i64, cp: i64) -> f64 {
    if cp >= 0 && cp < 128 && first >= 0 && first < ascii_faces.len && ascii_faces[first].state == 1 {
        return ascii_chars[first * 128 + cp].adv;
    }
    let face = face_for(es, first, cp);
    let key = face * 0x200000 + cp;
    let hit = es.advs.get(key);
    if hit { return hit; }
    face_load(es, face);
    let f = es.faces[face];
    var a = 0.6;
    if f.nhm > 0 {
        let g = face_gid(es, face, cp);
        if is_unseen(cp) { a = 0.0; }
        else if g == 0 && can_make_space(es, face, cp) {
            a = hmtx_adv(es, face, face_gid(es, face, space_metric(cp)));
            if cp == 0x202F { a *= 0.5; }
        }
        else if g == 0 && cp >= 0x1100 && cp != 0xA0 { a = 1.0; }
        else {
            a = hmtx_adv(es, face, g);
        }
    }
    es.advs.insert(key, a);
    return a;
}
// fontSlant in 5-fonts.js distinguishes upright (0), italic (1) and
// oblique (2). With oblique-only, an italic request also excludes
// oblique fallback. Ordinary synthesis:none still permits a real face.
const STRICT_ITALIC: i64 = 3;
const NO_FACE: f64 = 1.0e18;
// Puts the page's fonts of a family that are nearest to a weight and style on
// es.links. Prefer stronger layers, then the last declaration within each.
fn web_faces(es: Es&, family: i64, ask: FontAsk) {
    var cost = NO_FACE;
    for i in es.web_fonts.len {
        let w = es.web_fonts[i];
        if w.live && w.priority >= 0 && w.family == family && w.realm == es.shown { cost = min(cost, web_cost(w, ask)); }
    }
    if cost >= NO_FACE { return; }
    let first = es.links.len;
    for k in es.web_fonts.len {
        let w = es.web_fonts[es.web_fonts.len - 1 - k];
        if !w.live || w.priority < 0 || w.family != family || w.realm != es.shown || web_cost(w, ask) > cost { continue; }
        var face = -2 - (es.web_fonts.len - 1 - k); // one that's yet to be loaded
        if w.face >= 0 { face = web_face(es, es.web_fonts.len - 1 - k, ask); }
        let link = FaceLink { face: face, at: w.ranges_at, n: w.ranges_n, priority: w.priority };
        var at = es.links.len;
        es.links.push(link);
        while at > first && es.links[at - 1].priority < w.priority {
            es.links[at] = es.links[at - 1];
            at -= 1;
        }
        es.links[at] = link;
    }
}
// The width counts for most, then the style, then the weight.
fn web_cost(w: const WebFont&, ask: FontAsk) -> f64 {
    var c = 0.0;
    let weight = ask.weight;
    if weight < w.lo || weight > w.hi {
        // lighter or bolder is first choice by the side of regular
        let near = if weight < w.lo { w.lo } else { w.hi };
        c = abs_f(near - weight);
        if weight >= 400.0 && weight <= 500.0 { if near > 500.0 { c += 2000.0; } else if near < weight { c += 1000.0; } }
        else if weight < 400.0 { if near > weight { c += 2000.0; } }
        else if near < weight { c += 2000.0; }
    }
    if ask.width < w.wide_lo || ask.width > w.wide_hi {
        // Normal and narrower look for narrower ones first, the rest for wider.
        let near = if ask.width < w.wide_lo { w.wide_lo } else { w.wide_hi };
        c += abs_f(near - ask.width) * 1.0e6;
        if (near > ask.width) == (ask.width <= 100.0) { c += 1.0e12; }
    }
    if ask.slant == STRICT_ITALIC && w.slant == 2 { return NO_FACE; }
    let requested = if ask.slant == STRICT_ITALIC { 1 } else { ask.slant };
    if w.slant == 2 && requested != 1 {
        // Both are angles. A steep one looks for steeper ones first and a slight
        // one for slighter ones, and those that lean the other way come last.
        if ask.lean < w.lean_lo || ask.lean > w.lean_hi {
            let near = if ask.lean < w.lean_lo { w.lean_lo } else { w.lean_hi };
            c += (if requested == 0 { 10000.0 } else { 5000.0 }) + abs_f(near - ask.lean) * 20.0;
            if near * ask.lean < 0.0 || (ask.lean == 0.0 && near < 0.0) { c += 8000.0; }
            else if (abs_f(near) > abs_f(ask.lean)) != (abs_f(ask.lean) >= LEAN) { c += 4000.0; }
        }
    } else if requested != w.slant {
        c += if w.slant == 2 || (requested == 2 && w.slant == 1) { 10000.0 } else { 20000.0 };
    }
    return c;
}
fn style_face(es: Es&, st: i64) -> i64 {
    var f = style_face_plain(es, st);
    if !es.feats_lang && !es.has_opsz && (st < 0 || es.styles[st].feat_owner < 0) { return f; }
    if st >= 0 {
        let axes = style_axes(es, st);
        var ask = AxisAsk { settings: axes.settings, size: if es.has_opsz && axes.optical { s_fs(es, st) } else { 0.0 }, metric: axes.metric, aspect: axes.aspect };
        // The first face keeps its size, and the others take after it.
        if ask.metric != 0 && axes.own { ask.aspect = face_aspect(es, face_for(es, f, 32), ask.metric); if ask.aspect <= 0.0 { ask.metric = 0; } }
        if ask.settings >= 0 || ask.size > 0.0 || ask.metric != 0 {
            let to = face_axes(es, f, axis_ask(es, ask));
            if to != f { f = if es.has_axis_subs { face_variant(es, to, -1) } else { to }; }
        }
    }
    if es.feats_lang || (st >= 0 && es.styles[st].feat_owner >= 0) {
        let spec = feat_spec(es, st, f);
        if spec >= 0 { f = face_variant(es, f, spec); }
    }
    return f;
}
// The width and axis settings of a style. They're looked up by the style that
// has them, as its children only pass them on.
fn style_axes(es: Es&, st: i64) -> FontAxes {
    let owner = if st < 0 { -1 } else { es.styles[st].feat_owner as i64 };
    if owner < 0 { return FontAxes {}; }
    let hit = es.font_axes.get(owner);
    if hit { return hit; }
    var x = FontAxes {};
    let w, how = kept_of(es, owner, "font-width", "font-stretch", "font", true);
    if w >= 0 { x.width = width_said(es, w, how == 2); }
    let v, from = kept_of(es, owner, "font-variation-settings", "", "font", true);
    if v >= 0 && from == 0 && (str_holds(es, v, "\"") || str_holds(es, v, "'")) { x.settings = v; }
    let o, by = kept_of(es, owner, "font-optical-sizing", "", "font", true);
    x.optical = !(o >= 0 && by == 0 && str_holds(es, o, "none"));
    let a, at = kept_of(es, owner, "font-size-adjust", "", "font", true);
    if a >= 0 && at == 0 && !str_holds(es, a, "none") {
        x.metric = if str_holds(es, a, "cap-height") { FM_CAP } else if str_holds(es, a, "ch-width") { FM_CH }
            else if str_holds(es, a, "ic-width") { FM_IC } else if str_holds(es, a, "ic-height") { FM_IC_TALL } else { FM_EX };
        x.own = str_holds(es, a, "from-font");
        if !x.own { x.aspect = last_number(es, a); if x.aspect < 0.0 { x.metric = 0; } }
    }
    if !style_building { es.font_axes.insert(owner, x); }
    return x;
}
fn last_number(es: Es&, text: i64) -> f64 {
    let s = es.strs[text];
    let mark = es.vt.len;
    css_tokens(es, s.start, s.start + s.len);
    var v = -1.0;
    if es.vt.len > mark {
        let t = es.vt[es.vt.len - 1];
        if t.t == VT_NUM { v = t.a; } else if t.t == VT_FUNC { v = css_calc_tok(es, t, 16.0, 0.0); }
    }
    es.vt.resize(mark);
    return v;
}
// A font-width in percent, or that of a font shorthand.
fn width_said(es: Es&, text: i64, short: bool) -> f64 {
    let s = es.strs[text];
    var i: i64 = 0;
    while i < s.len {
        while i < s.len && is_css_space(es.units[s.start + i] as i64) { i += 1; }
        var word: u8[>..] = [];
        while i < s.len && !is_css_space(es.units[s.start + i] as i64) && word.len < 24 {
            let c = es.units[s.start + i] as i64;
            word.push((if c >= 'A' && c <= 'Z' { c + 32 } else { min(c, 127) }) as! u8);
            i += 1;
        }
        if word.len == 0 { break; }
        for k in WIDTH_WORDS { if k.word.len == word.len && has_sub(word[..], k.word) { return k.width; } }
        if word[0] >= '0' && word[0] <= '9' || word[0] == '.' {
            // In a shorthand a number is a weight, and one with a unit the size.
            if !short { return if word[word.len - 1] == '%' { read_decimal(word[..]) } else { 100.0 }; }
            if word.len > 4 || word[word.len - 1] < '0' || word[word.len - 1] > '9' { break; }
        }
        if word.len >= 24 { break; }
    }
    return 100.0;
}
struct WidthWord { word: const u8[:], width: f64 }
const WIDTH_WORDS: WidthWord[9] = [
    WidthWord { word: "ultra-condensed", width: 50.0 }, WidthWord { word: "extra-condensed", width: 62.5 }, WidthWord { word: "condensed", width: 75.0 },
    WidthWord { word: "semi-condensed", width: 87.5 }, WidthWord { word: "normal", width: 100.0 }, WidthWord { word: "semi-expanded", width: 112.5 },
    WidthWord { word: "expanded", width: 125.0 }, WidthWord { word: "extra-expanded", width: 150.0 }, WidthWord { word: "ultra-expanded", width: 200.0 }];
fn style_face_plain(es: Es&, st: i64) -> i64 {
    // Rows of values are shared by styles that differ in width.
    let width = if st >= 0 && es.styles[st].feat_owner >= 0 { style_axes(es, st).width } else { 100.0 };
    if !style_building && st >= 0 && width == 100.0 {
        let row = es.styles[st].values / NX;
        if row < style_row_cache.len && style_row_cache[row].rfgen == font_cache_gen { return style_row_cache[row].rface; }
    }
    let weight = s_num(es, st, X_FONT_WEIGHT, 400.0);
    let it = s_kw(es, st, X_FONT_STYLE);
    let italic = it == W_ITALIC || it == W_OBLIQUE || sv(es, st, X_FONT_STYLE).k == CV_STR;
    var kind: i64 = 0;
    if weight >= 600.0 { kind = 1; }
    if italic { kind += 2; }
    let v = sv(es, st, X_FONT_FAMILY);
    var f: i64 = 0;
    // A permission control exposes the author's family to CSSOM but
    // renders its own label with the browser's sans-serif face.
    let node = es.styles[st].node;
    if node >= 0 && es.nodes[node].ns == 0 && permission_control(es.nodes[node].name) {
        face_load(es, kind);
        f = kind;
    }
    else if v.a == 1.0 { f = configured_face(es, es.generic_standard, kind); face_load(es, f); }
    else if v.s < 0 { face_load(es, 4 + kind); f = 4 + kind; }
    else {
        let policy = s_kw(es, st, X_FONT_SYNTHESIS_STYLE);
        let strict = it == W_ITALIC && policy >= 0 && str_eq_ascii(es, policy, "oblique-only");
        let slant = if strict { STRICT_ITALIC } else if it == W_ITALIC { 1 } else if italic { 2 } else { 0 };
        let synthesis = (if s_kw(es, st, X_FONT_SYNTHESIS_WEIGHT) == W_NONE { 0 } else { 1 }) +
            (if policy == W_NONE || strict { 0 } else { 2 });
        let ask = FontAsk { weight: weight, slant: slant, lean: if slant == 0 { 0.0 } else { style_lean(es, st) }, width: width, synthesis: synthesis };
        let key = ask_key(es, v.s, ask);
        let hit = es.face_of.get(key);
        if hit { f = hit; }
        else {
            f = face_of_list(es, v.s, ask, kind);
            es.face_of.insert(key, f);
        }
    }
    if !style_building && st >= 0 && width == 100.0 {
        let row = es.styles[st].values / NX;
        if row >= style_row_cache.len { style_row_cache.resize(row + 1, StyleRowCache {}); }
        style_row_cache[row].rface = f;
        style_row_cache[row].rfgen = font_cache_gen;
    }
    return f;
}
const LEAN: f64 = 14.0; // of italic, and of oblique without an angle
fn style_lean(es: const Es&, st: i64) -> f64 {
    let v = sv(es, st, X_FONT_STYLE);
    if v.k != CV_STR || v.s < 0 { return LEAN; }
    let s = es.strs[v.s];
    var i: i64 = 0;
    while i < s.len && !(es.units[s.start + i] >= '0' as u16 && es.units[s.start + i] <= '9' as u16) { i += 1; }
    if i == s.len { return LEAN; }
    if i > 0 && es.units[s.start + i - 1] == '.' as u16 { i -= 1; }
    if i > 0 && es.units[s.start + i - 1] == '-' as u16 { i -= 1; }
    var text: u8[>..] = [];
    while i < s.len && text.len < 40 { text.push(((es.units[s.start + i] as i64) & 127) as! u8); i += 1; }
    return read_decimal(text[..]);
}
// Most text asks for the ordinary width and angle, which leaves the key as is.
fn ask_key(es: Es&, families: i64, ask: FontAsk) -> i64 {
    let key = (families * 16 + ask.slant * 4 + ask.synthesis) * 1024 + ((max(0.0, min(ask.weight, 1000.0))) as! i64);
    if ask.width == 100.0 && (ask.slant == 0 || ask.lean == LEAN) { return key; }
    var at: i64 = -1;
    for a, i in es.font_asks { if a.width == ask.width && a.lean == ask.lean { at = i; break; } }
    if at < 0 { at = es.font_asks.len; es.font_asks.push(ask); }
    return key + ((min(at, 4094) + 1) << 50);
}
fn is_generic_family(w: const u8[:]) -> bool {
    if w.len == 5 && has_sub(w, "serif") { return true; }
    if w.len == 10 && has_sub(w, "sans-serif") { return true; }
    if w.len == 9 && has_sub(w, "monospace") { return true; }
    if w.len == 7 && (has_sub(w, "cursive") || has_sub(w, "fantasy")) { return true; }
    if w.len == 9 && has_sub(w, "system-ui") { return true; }
    if w.len == 4 && has_sub(w, "math") { return true; }
    if w.len == 8 && has_sub(w, "ui-serif") { return true; }
    if w.len == 13 && has_sub(w, "ui-sans-serif") { return true; }
    if w.len == 12 && has_sub(w, "ui-monospace") { return true; }
    if w.len == 10 && has_sub(w, "ui-rounded") { return true; }
    if w.len > 9 && has_sub(w[0..8], "generic(") && w[w.len - 1] == ')' { return true; }
    return false;
}
const FAMILY_SYSTEM_MONO: i64 = 3;
fn configured_face(es: Es&, family: i64, kind: i64) -> i64 {
    if family != FAMILY_SYSTEM_MONO { return family * 4 + kind; }
    if es.hosted {
        let mono = system_mono(es, kind);
        if mono >= 0 { return mono; }
    }
    return 8 + kind;
}
fn face_of_list(es: Es&, list: i64, ask: FontAsk, kind: i64) -> i64 {
    var text: u8[>..] = [];
    str_utf8(es, list, text);
    for i in text.len { if text[i] >= 'A' && text[i] <= 'Z' { text[i] = text[i] + 32; } }
    var r: i64 = -1;
    let from = es.links.len;
    var i: i64 = 0;
    while i < text.len && r < 0 {
        while i < text.len && (text[i] == ' ' || text[i] == ',') { i += 1; }
        if i >= text.len { break; }
        var quoted = false;
        var qch: u8 = 0;
        if text[i] == '"' || text[i] == '\'' { quoted = true; qch = text[i]; i += 1; }
        var e = i;
        if quoted {
            while e < text.len && text[e] != qch { e += 1; }
        } else {
            while e < text.len && text[e] != ',' { e += 1; }
        }
        var z = e;
        if !quoted { while z > i && text[z - 1] == ' ' { z -= 1; } }
        if z > i || quoted {
            let is_gen = is_generic_family(text[i..z]);
            let generic = !quoted && is_gen;
            let was = es.links.len;
            if !generic && es.web_fonts.len > 0 { let name = atom(es, text[i..z]); web_faces(es, name, ask); }
            // One of the page's own takes the place of any other of its name.
            if !(quoted && is_gen) && !(es.links.len > was && !generic) {
                r = family_word(text[i..z]);
                if generic {
                    if r < 0 { r = 1; }
                    if z - i == 9 && has_sub(text[i..z], "monospace") { r = es.generic_fixed; }
                    else if z - i == 5 && has_sub(text[i..z], "serif") { r = es.generic_serif; }
                    else if z - i == 10 && has_sub(text[i..z], "sans-serif") { r = es.generic_sans; }
                    else if z - i == 7 && has_sub(text[i..z], "cursive") { r = es.generic_cursive; }
                    else if z - i == 7 && has_sub(text[i..z], "fantasy") { r = es.generic_fantasy; }
                    else if z - i == 4 && has_sub(text[i..z], "math") { r = es.generic_math; }
                }
            }
        }
        while e < text.len && text[e] != ',' { e += 1; }
        i = e + 1;
    }
    if r < 0 { r = es.generic_standard; }
    r = configured_face(es, r, kind);
    if es.links.len == from { face_load(es, r); return r; }
    return face_chain(es, from, r);
}
const BUILTIN_FACES: i64 = 12;
// Takes in the font file at es.isrc: its face, or -1.
fn font_add(es: Es&) -> i64 {
    while es.faces.len < BUILTIN_FACES { es.faces.push(Face {}); }
    let at = es.fdata.len;
    if es.isrc.len < 12 { return -1; }
    if src_is(es, 0, "wOFF") {
        let n = be16(es, 12);
        if es.isrc.len < 44 + n * 20 { return -1; }
        for i in 4 { es.fdata.push(es.isrc[4 + i]); }
        for i in 8 { es.fdata.push(if i == 1 { (n & 255) as! u8 } else { 0 as u8 }); }
        // the directory, then each table
        for i in n * 16 { es.fdata.push(0); }
        for i in n {
            let e = 44 + i * 20;
            let from = be32(es, e + 4); let size = be32(es, e + 8); let full = be32(es, e + 12);
            if from < 0 || size < 0 || from + size > es.isrc.len || full > 30000000 { return -1; }
            let d = at + 12 + i * 16;
            for j in 4 { let x = es.isrc[e + j]; es.fdata[d + j] = x; }
            put_be32(es, d + 8, es.fdata.len - at);
            put_be32(es, d + 12, full);
            if size < full {
                es.idat.clear();
                if !inflate(es, from + 2, from + size) { return -1; }
                for x in es.idat { es.fdata.push(x); }
                es.idat.clear();
            } else { for j in size { let x = es.isrc[from + j]; es.fdata.push(x); } }
            while es.fdata.len % 4 != 0 { es.fdata.push(0); }
        }
    } else if src_is(es, 0, "wOF2") {
        if es.isrc.len < 48 || !font_woff2(es) { es.fdata.resize(at, 0); return -1; }
    } else {
        for x in es.isrc { es.fdata.push(x); }
    }
    let id = font_take(es, at, 0);
    // Downloaded faces use pixel-aligned advances on Linux. Built-in
    // families keep their original fractional measurements.
    if id >= 0 {
        es.faces[id].whole = true;
        let gsub = es.faces[id].gsub;
        if gsub > 0 {
            let subs = es.looks.len;
            find_lookups(es, gsub, USUAL_FEATURES, 1, 7);
            es.faces[id].subs_at = subs;
            es.faces[id].subs_n = es.looks.len - subs;
        }
    }
    return id;
}
// Takes in the font at es.fdata[at..], or the index-th of those there.
fn font_take(es: Es&, at: i64, index: i64) -> i64 {
    var dir = at;
    if fu32(es, at) == 0x74746366 { if index >= fu32(es, at + 8) { return -1; } dir = at + fu32(es, at + 12 + index * 4); }
    let tag = fu32(es, dir);
    if tag != 0x00010000 && tag != 0x74727565 && tag != 0x4f54544f { return -1; }
    let i = es.faces.len;
    es.faces.push(Face {});
    face_parse(es, i, at, dir);
    let f = es.faces[i];
    if f.cff > 0 { if !cff_parse(es, i, f.cff) { return -1; } }
    else if (f.glyf == 0 || f.loca == 0) && f.cblc == 0 { return -1; }
    if f.hmtx == 0 || f.upem <= 0.0 || (f.cmap < 0 && f.cmap12 < 0) { return -1; }
    if f.gsub > 0 {
        let n = es.looks.len;
        find_lookups(es, f.gsub, "ligarligclig", 4, 7);
        es.faces[i].ligs_at = n;
        es.faces[i].ligs_n = es.looks.len - n;
        let vert = es.looks.len;
        find_lookups(es, f.gsub, "vert", 1, 7);
        es.faces[i].vert_at = vert;
        es.faces[i].vert_n = es.looks.len - vert;
    }
    if f.gpos > 0 {
        let n = es.looks.len;
        find_lookups(es, f.gpos, "kern", 2, 9);
        es.faces[i].kerns_at = n;
        es.faces[i].kerns_n = es.looks.len - n;
    }
    return i;
}
fn put_be32(es: Es&, at: i64, v: i64) { for i in 4 { es.fdata[at + i] = ((v >> (24 - i * 8)) & 255) as! u8; } }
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
    if w.len > 8 && has_sub(w[0..8], "-webkit-") { return -1; }
    if has_sub(w, "mono") || has_sub(w, "courier") || has_sub(w, "consol") || has_sub(w, "menlo") { return 2; }
    if has_sub(w, "sans") || has_sub(w, "arial") || has_sub(w, "helvetica") || has_sub(w, "system-ui") || has_sub(w, "ui-rounded") || has_sub(w, "verdana") || has_sub(w, "tahoma") || has_sub(w, "segoe") || has_sub(w, "roboto") || has_sub(w, "inter") || has_sub(w, "apple-system") { return 0; }
    if has_sub(w, "serif") || has_sub(w, "times") || has_sub(w, "georgia") { return 1; }
    return -1;
}
fn r0(x: f64) -> f64 { return floor(x + 0.5); }
fn face_asc(es: const Es&, face: i64, size: f64) -> f64 { return r0(es.faces[face].asc * size / es.faces[face].upem); }
fn face_desc(es: const Es&, face: i64, size: f64) -> f64 { return r0(es.faces[face].desc * size / es.faces[face].upem); }
fn face_gap(es: const Es&, face: i64, size: f64) -> f64 { return r0(es.faces[face].gap * size / es.faces[face].upem); }
// The size a font is scaled to, in 64ths of a pixel.
fn font_size(size: f64) -> f64 { return floor(size * 64.0 + 0.001) / 64.0; }
struct TwSlot { gen: i32 = 0, face: i32 = 0, n: i32 = 0, size64: i32 = 0, w0: u64 = 0, w1: u64 = 0, w2: u64 = 0, width: f64 = 0.0 }
var tw_cache: TwSlot[4096] = [TwSlot {}; 4096];

// Width of es.ltext[lo..lo+n].
// Scripts whose letters join: spacing would break the strokes between them.
fn joined_script(c: i64) -> bool {
    return c >= 0x600 && (c <= 0x74F || c >= 0x750 && c <= 0x77F || c >= 0x7C0 && c <= 0x7FF || c >= 0x840 && c <= 0x8FF ||
        c >= 0x1800 && c <= 0x18AF || c >= 0xA840 && c <= 0xA877 || c >= 0xFB50 && c <= 0xFDFF || c >= 0xFE70 && c < 0xFEFF);
}
// The letter spacing after the glyph for the text in at..next. Marks stay
// on their base, and invisible characters take none.
fn letter_gap(es: const Es&, at: i64, next: i64, end: i64, spacing: f64) -> f64 {
    if spacing == 0.0 { return 0.0; }
    let c = es.ltext[at] as i64;
    if is_unseen(c) || joined_script(c) || next < end && wrap_mark(es.ltext[next] as i64) { return 0.0; }
    return spacing;
}
fn text_width(es: Es&, face: i64, size0: f64, spacing: f64, lo: i64, n: i64) -> f64 {
    let s64 = floor(size0 * 64.0 + 0.001) as! i64;
    let size = (s64 as f64) / 64.0;
    var tw_slot: i64 = -1;
    var tw_w0: u64 = 0;
    var tw_w1: u64 = 0;
    var tw_w2: u64 = 0;
    var all_ascii = false;
    let end = lo + n;
    if n >= 1 && n <= 24 && spacing == 0.0 && face >= 0 && face < 32767 {
        all_ascii = true;
        var k: i64 = 0;
        while k < n {
            let c = es.ltext[lo + k] as i64;
            if c < 32 || c >= 127 { all_ascii = false; break; }
            if k < 8 { tw_w0 = tw_w0 | ((c as! u64) << ((k * 8) as! u64)); }
            else if k < 16 { tw_w1 = tw_w1 | ((c as! u64) << (((k - 8) * 8) as! u64)); }
            else { tw_w2 = tw_w2 | ((c as! u64) << (((k - 16) * 8) as! u64)); }
            k += 1;
        }
        if all_ascii {
            let h = ((tw_w0 ^ (tw_w1 * 0x9e3779b97f4a7c15) ^ (tw_w2 * 0xbf58476d1ce4e5b9)) ^ ((face as! u64) << 17) ^ ((s64 as! u64) * 2654435761)) as! i64;
            tw_slot = ((h ^ (h >> 16) ^ (h >> 32)) & 4095);
            let e = tw_cache[tw_slot];
            if e.gen == (font_cache_gen as! i32) && (e.face as i64) == face && (e.size64 as i64) == s64 &&
               (e.n as i64) == n && e.w0 == tw_w0 && e.w1 == tw_w1 && e.w2 == tw_w2 {
                return e.width;
            }
        }
    }
    let asc_ok = n > 0 && ascii_prepare(es, face);
    var w = 0.0;
    var k = 0.0;
    var pg: i64 = -1;
    var pf: i64 = -1;
    var i = lo;
    if asc_ok {
        let base = face * 128;
        let lk0 = ascii_faces[face].lk0;
        let lk1 = ascii_faces[face].lk1;
        let nokern = es.faces[face].nokern || (lk0 == 0 && lk1 == 0);
        if nokern && spacing == 0.0 {
            if all_ascii {
                for j in lo..end {
                    w += ascii_chars[base + (es.ltext[j] as i64)].adv * size;
                }
                if tw_slot >= 0 {
                    tw_cache[tw_slot] = TwSlot { gen: font_cache_gen as! i32, face: face as! i32, n: n as! i32, size64: s64 as! i32, w0: tw_w0, w1: tw_w1, w2: tw_w2, width: w };
                }
                return w;
            }
            var sum = 0.0;
            var ok = true;
            for j in lo..end {
                let c = es.ltext[j] as i64;
                if c < 32 || c >= 127 { ok = false; break; }
                sum += ascii_chars[base + c].adv * size;
            }
            if ok { return sum; }
        }
        let kface = if es.faces[face].base >= 0 { es.faces[face].base } else { face };
        let upem = es.faces[face].upem;
        let hosted = es.hosted;
        var pc: i64 = -1;
        while i < end {
            let c = es.ltext[i] as i64;
            if c < 32 || c >= 127 { break; }
            if i + 1 < end {
                let nx = es.ltext[i + 1] as i64;
                if nx >= 0x300 && (nx <= 0x36F || spacing != 0.0 && wrap_mark(nx) || hosted && (nx == 0xFE0F || nx == 0x20E3)) { break; }
            }
            w += ascii_chars[base + c].adv * size + spacing;
            if !nokern && pc >= 0 {
                let has_l = if pc < 64 { (lk0 & (1 << pc)) != 0 } else { (lk1 & (1 << (pc - 64))) != 0 };
                if has_l {
                    let lg = ascii_chars[base + pc].gid;
                    if lg > 0 { k += (kern_of(es, kface, lg, ascii_chars[base + c].gid) as f64) / upem; }
                }
            }
            pc = c;
            i += 1;
        }
        if i >= end {
            let res = w + k * size;
            if tw_slot >= 0 {
                tw_cache[tw_slot] = TwSlot { gen: font_cache_gen as! i32, face: face as! i32, n: n as! i32, size64: s64 as! i32, w0: tw_w0, w1: tw_w1, w2: tw_w2, width: res };
            }
            return res;
        }
        if pc >= 0 { pg = ascii_chars[base + pc].gid; pf = face; }
    }
    while i < end {
        let shown, g, used, c = next_glyph(es, face, i, end, spacing == 0.0);
        w += adv_px(es, shown, g, c, size) + letter_gap(es, i, i + used, end, spacing);
        if pg > 0 && pf == shown { w += pair_px(es, shown, pg, g, size); }
        pg = g;
        pf = shown;
        i += used;
    }
    let res = w + k * size;
    if tw_slot >= 0 {
        tw_cache[tw_slot] = TwSlot { gen: font_cache_gen as! i32, face: face as! i32, n: n as! i32, size64: s64 as! i32, w0: tw_w0, w1: tw_w1, w2: tw_w2, width: res };
    }
    return res;
}
// How far into its n characters the k-th of a text begins.
fn text_upto(es: Es&, face: i64, size: f64, spacing: f64, lo: i64, k: i64, n: i64) -> f64 {
    let w = text_width(es, face, size, spacing, lo, k);
    if k <= 0 || k >= n { return w; }
    return w + pair_of(es, face, es.ltext[lo + k - 1] as i64, es.ltext[lo + k] as i64, font_size(size));
}
// Prose repeats a few hundred pairs. Remember them, including those
// without an entry, instead of searching the font's table each time.
struct KernSlot { key: i64 = -1, v: i64 = 0 }
var kern_seen: KernSlot[4096] = [KernSlot {}; 4096];
fn kern_of(es: const Es&, face: i64, l: i64, r: i64) -> i64 {
    if face >= 0 && face < ascii_faces.len {
        let kn = ascii_faces[face].kern_n;
        if kn > 0 {
            let base = ascii_faces[face].kern_at + 14;
            let want = (l << 16) | r;
            let key = (face << 32) | want;
            let slot = (l * 61 + r + face * 257) & 4095;
            if kern_seen[slot].key == key { return kern_seen[slot].v; }
            kern_seen[slot] = KernSlot { key: key };
            var lo: i64 = 0;
            var hi = kn;
            while lo < hi {
                let mid = (lo + hi) >> 1;
                let e = base + mid * 6;
                let k = (fu16(es, e) << 16) | fu16(es, e + 2);
                if k == want { let v = fi16(es, e + 4); kern_seen[slot].v = v; return v; }
                if k < want { lo = mid + 1; } else { hi = mid; }
            }
            return 0;
        }
        if kn == 0 { return 0; }
    }
    let v = es.kerns.get((face << 32) | (l << 16) | r);
    if v { return v; }
    return 0;
}
fn face_kern(es: Es&, face: i64, at: i64) {
    if face >= ascii_faces.len { ascii_faces.resize(face + 1, AsciiFace {}); }
    let n = fu16(es, at + 6);
    var sorted = ascii_faces[face].kern_at == 0 && n > 0;
    if sorted {
        var prev: i64 = -1;
        for i in n {
            let e = at + 14 + i * 6;
            let k = (fu16(es, e) << 16) | fu16(es, e + 2);
            if k <= prev { sorted = false; break; }
            prev = k;
        }
    }
    ascii_faces[face].kern_at = at;
    for i in kern_seen.len { if kern_seen[i].key >> 32 == face { kern_seen[i] = KernSlot {}; } }
    if sorted {
        ascii_faces[face].kern_n = n;
        return;
    }
    ascii_faces[face].kern_n = -1;
    for i in n {
        let e = at + 14 + i * 6;
        es.kerns.insert((face << 32) | (fu16(es, e) << 16) | fu16(es, e + 2), fi16(es, e + 4));
    }
}
