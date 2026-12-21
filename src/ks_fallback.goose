// Characters that a style's own fonts lack: the host is asked what font of the
// system has them. Emoji are pictures in such a font.
import ks_shape;
import ks_page;
import ks_image;
import dictionary;
import es_regex;
import ks_conjuncts;

// ------------------------------------------------------- fonts for characters
// What the host says of a font: the face, or -1, and whether it's bold itself.
fn ask_font(es: Es&, cp: i64, bold: bool, emoji: bool, mono: bool) -> i64, bool {
    if !es.hosted { return -1, false; }
    line_open(es);
    out(es, "{\"dialog\":\"sync\",\"message\":\"{\\\"what\\\":\\\"font\\\",\\\"cp\\\":");
    out_int(es, cp);
    if bold { out(es, ",\\\"bold\\\":true"); }
    if emoji { out(es, ",\\\"emoji\\\":true"); }
    if mono { out(es, ",\\\"mono\\\":true"); }
    out(es, "}\"}\n");
    out_flush(es);
    loop {
        let line = read_dialog_line(es);
        if line == 0 || line == 2 { return -1, false; }
        if line == 1 { break; }
    }
    // what it says is like 1|0|/a/file.ttc: bold, its place in the file, the file
    let s = es.strs[es.dialog_text];
    let end = s.start + s.len;
    var i = s.start;
    while i < end && es.units[i] as i64 != '|' { i += 1; }
    if i >= end || i == s.start { return -1, false; }
    let heavy = es.units[i - 1] as i64 == '1';
    var index: i64 = 0;
    i += 1;
    while i < end && es.units[i] as i64 != '|' { index = index * 10 + (es.units[i] as i64) - 48; i += 1; }
    i += 1;
    var e = i;
    while e < end && es.units[e] as i64 != '"' && es.units[e] as i64 != '\\' { e += 1; }
    if e <= i { return -1, false; }
    let name = str_slice(es, es.dialog_text, i - s.start, e - s.start);
    for f in es.file_faces { if f.index == index && str_eq(es, f.name, name) { return f.face, heavy; } }
    let face = face_file(es, name, index);
    es.file_faces.push(FileFace { name: name, index: index, face: face });
    return face, heavy;
}
// Generic monospace follows the system choice when available. Named
// Courier and Liberation faces still resolve to the bundled fonts.
fn system_mono(es: Es&, kind: i64) -> i64 {
    let key = 0x110000*4 + kind;
    let hit = es.falls.get(key);
    if hit { return hit; }
    let base, heavy = ask_font(es,0x30,kind & 1 != 0,false,true);
    var face: i64 = -1;
    if base >= 0 && face_gid(es,base,0x30) != 0 {
        face = face_styled(es,base,400.0,if heavy { 700.0 } else { 400.0 },if kind & 1 != 0 { 700.0 } else { 400.0 },kind & 2 != 0,false);
    }
    es.falls.insert(key,face);
    return face;
}
// The face of a font file, or -1.
fn face_file(es: Es&, name: i64, index: i64) -> i64 {
    var path: u8[>..] = [];
    str_utf8(es, name, path);
    while es.faces.len < BUILTIN_FACES { es.faces.push(Face {}); }
    let at = es.fdata.len;
    if !read_file(path[..], es.fdata) { return -1; }
    return font_take(es, at, index);
}
// Is a face bold (1), or leaning (2)?
fn face_kind(es: const Es&, face0: i64) -> i64 {
    var face = face0;
    for i in 8 {
        if face < 0 { return 0; }
        if face < BUILTIN_FACES { return face % 4; }
        let f = es.faces[face];
        if f.chain >= 0 { face = f.back; } else { face = f.base; }
    }
    return 0;
}
// The face of the system's that has a character: -1 if none does.
fn fallback_face(es: Es&, cp: i64, kind: i64) -> i64 {
    let key = cp * 4 + kind;
    let hit = es.falls.get(key);
    if hit { return hit; }
    // what has one of a kind has the rest
    var part = cp >> 7;
    if cp >= 0x2E80 && cp < 0xD800 && cp < 0xA000 || cp >= 0xAC00 && cp < 0xD7B0 { part = 0x3000 >> 7; }
    if cp >= 0x20000 && cp < 0x30000 { part = 0x20000 >> 7; }
    let pk = part * 4 + kind;
    var found: i64 = -1;
    if es.falls_asked.contains(pk) {
        for f in es.fall_list { if f.index == kind && face_gid(es, f.face, cp) != 0 { found = f.face; break; } }
    } else { es.falls_asked.insert(pk, 1); }
    if found < 0 {
        let base, heavy = ask_font(es, cp, kind & 1 != 0, false, false);
        if base >= 0 && face_gid(es, base, cp) != 0 {
            found = face_styled(es, base, 400.0, if heavy { 700.0 } else { 400.0 }, if kind & 1 != 0 { 700.0 } else { 400.0 }, kind & 2 != 0, false);
            es.faces[found].whole = kind == 0;
            var known = false;
            for f in es.fall_list { if f.face == found && f.index == kind { known = true; } }
            if !known { es.fall_list.push(FileFace { name: 0, index: kind, face: found }); }
        }
    }
    if found >= 0 { es.fallen = true; }
    es.falls.insert(key, found);
    return found;
}

// --------------------------------------------------------------------- emoji
// Pairs: the characters that are pictures unless said otherwise.
const EMOJI: i64[140] = [0x231A, 0x231B, 0x23E9, 0x23EC, 0x23F0, 0x23F0, 0x23F3, 0x23F3, 0x25FD, 0x25FE, 0x2614, 0x2615, 0x2648, 0x2653, 0x267F, 0x267F, 0x2693, 0x2693, 0x26A1, 0x26A1, 0x26AA, 0x26AB, 0x26BD, 0x26BE, 0x26C4, 0x26C5, 0x26CE, 0x26CE, 0x26D4, 0x26D4, 0x26EA, 0x26EA, 0x26F2, 0x26F3, 0x26F5, 0x26F5, 0x26FA, 0x26FA, 0x26FD, 0x26FD, 0x2705, 0x2705, 0x270A, 0x270B, 0x2728, 0x2728, 0x274C, 0x274C, 0x274E, 0x274E, 0x2753, 0x2755, 0x2757, 0x2757, 0x2795, 0x2797, 0x27B0, 0x27B0, 0x27BF, 0x27BF, 0x2B1B, 0x2B1C, 0x2B50, 0x2B50, 0x2B55, 0x2B55, 0x1F004, 0x1F004, 0x1F0CF, 0x1F0CF, 0x1F18E, 0x1F18E, 0x1F191, 0x1F19A, 0x1F1E6, 0x1F1FF, 0x1F201, 0x1F201, 0x1F21A, 0x1F21A, 0x1F22F, 0x1F22F, 0x1F232, 0x1F236, 0x1F238, 0x1F23A, 0x1F250, 0x1F251, 0x1F300, 0x1F320, 0x1F32D, 0x1F335, 0x1F337, 0x1F37C, 0x1F37E, 0x1F393, 0x1F3A0, 0x1F3CA, 0x1F3CF, 0x1F3D3, 0x1F3E0, 0x1F3F0, 0x1F3F4, 0x1F3F4, 0x1F3F8, 0x1F43E, 0x1F440, 0x1F440, 0x1F442, 0x1F4FC, 0x1F4FF, 0x1F53D, 0x1F54B, 0x1F54E, 0x1F550, 0x1F567, 0x1F57A, 0x1F57A, 0x1F595, 0x1F596, 0x1F5A4, 0x1F5A4, 0x1F5FB, 0x1F64F, 0x1F680, 0x1F6C5, 0x1F6CC, 0x1F6CC, 0x1F6D0, 0x1F6D2, 0x1F6D5, 0x1F6D7, 0x1F6DC, 0x1F6DF, 0x1F6EB, 0x1F6EC, 0x1F6F4, 0x1F6FC, 0x1F7E0, 0x1F9FF];
fn emoji_by_itself(c: i64) -> bool {
    if c < 0x231A { return false; }
    if c >= 0x1FA70 { return c <= 0x1FAFF; }
    var a: i64 = 0;
    var z = EMOJI.len / 2;
    while a < z {
        let m = (a + z) / 2;
        if c < EMOJI[m * 2] { z = m; } else if c > EMOJI[m * 2 + 1] { a = m + 1; } else { return c != 0x1F93B && c != 0x1F946; }
    }
    return false;
}
// The character at `at` of some units, and how many of them it is.
fn char_at(u: const u16[:], at: i64) -> i64, i64 {
    let c = u[at] as i64;
    if c >= 0xD800 && c < 0xDC00 && at + 1 < u.len { let d = u[at + 1] as i64; if d >= 0xDC00 && d < 0xE000 { return ((c - 0xD800) << 10) + (d - 0xDC00) + 0x10000, 2; } }
    return c, 1;
}
// How many units at `at` are one emoji; 0 if it's not one.
fn emoji_span(u: const u16[:], at: i64) -> i64 {
    let c, n = char_at(u, at);
    var next: i64 = 0;
    if at + n < u.len { next = u[at + n] as i64; }
    if c < 0x203C {
        // keys, and signs told to be pictures
        if next != 0xFE0F && next != 0x20E3 { return 0; }
        if c == 0xA9 || c == 0xAE { if next == 0xFE0F { return 2; } return 0; }
        if !(c >= '0' && c <= '9' || c == '#' || c == '*') { return 0; }
        if next == 0x20E3 { return 2; }
        if at + 2 < u.len && u[at + 2] as i64 == 0x20E3 { return 3; }
        return 0;
    }
    if next == 0xFE0E { return 0; }
    let flag = c >= 0x1F1E6 && c <= 0x1F1FF;
    if next != 0xFE0F && !emoji_by_itself(c) {
        // one with a colour of skin
        if at + n + 1 >= u.len || next != 0xD83C { return 0; }
        let t = u[at + n + 1] as i64;
        if t < 0xDFFB || t > 0xDFFF || c >= 0x10000 && c < 0x1F000 || c > 0x1FAFF { return 0; }
    }
    if c > 0x1FAFF || c >= 0x3300 && c < 0x1F000 { return 0; }
    var i = at + n;
    if flag {
        if i < u.len { let d, m = char_at(u, i); if d >= 0x1F1E6 && d <= 0x1F1FF { i += m; } }
        return i - at;
    }
    loop {
        if i < u.len && u[i] as i64 == 0xFE0F { i += 1; }
        if i >= u.len { break; }
        let d, m = char_at(u, i);
        if d >= 0x1F3FB && d <= 0x1F3FF || d >= 0xE0020 && d <= 0xE007F || d == 0x20E3 { i += m; continue; }
        if d == 0x200D && i + 1 < u.len {
            let e, k = char_at(u, i + 1);
            if e < 0x203C { break; }
            i += 1 + k;
            continue;
        }
        break;
    }
    return i - at;
}
// The face emoji are in, or -1.
fn emoji_face(es: Es&) -> i64 {
    if es.emoji_is == -2 {
        let f, _b = ask_font(es, 0x1F600, false, true, false);
        es.emoji_is = -1;
        if f >= 0 && es.faces[f].cblc > 0 {
            es.emoji_is = f;
            es.faces[f].whole = true;
            es.fallen = true;
            let n = es.looks.len;
            if es.faces[f].gsub > 0 { find_lookups(es, es.faces[f].gsub, "ccmp", 4, 7); }
            es.faces[f].ligs_at = n;
            es.faces[f].ligs_n = es.looks.len - n;
        }
    }
    return es.emoji_is;
}
// The glyph of the emoji that n units of es.ltext at `at` are, and how many
// of them it stands for.
fn emoji_glyph(es: Es&, face: i64, at: i64, n: i64) -> i64, i64 {
    let c, used = char_at(es.ltext[at..at + n], 0);
    let g = face_gid(es, face, c);
    if g == 0 { return 0, 0; }
    let f = es.faces[face];
    var best = g;
    var most = used;
    for q in f.ligs_n {
        let look = es.looks[f.ligs_at + q];
        for k in fu16(es, look + 4) {
            let sub = sub_table(es, look, k);
            let cv = coverage(es, sub + fu16(es, sub + 2), g);
            if cv < 0 { continue; }
            let set = sub + fu16(es, sub + 6 + cv * 2);
            for i in fu16(es, set) {
                let lig = set + fu16(es, set + 2 + i * 2);
                let m = fu16(es, lig + 2) - 1;
                var p = at + used;
                var same = m > 0;
                for j in m {
                    while p < at + n && es.ltext[p] as i64 == 0xFE0F { p += 1; }
                    if p >= at + n { same = false; break; }
                    let d, w = char_at(es.ltext[p..at + n], 0);
                    if face_gid(es, face, d) != fu16(es, lig + 4 + j * 2) { same = false; break; }
                    p += w;
                }
                if same && p - at > most { most = p - at; best = fu16(es, lig); }
            }
        }
    }
    while most < n && es.ltext[at + most] as i64 == 0xFE0F { most += 1; }
    return best, most;
}
// The picture of a face's glyph: its number on es.emojis.
fn emoji_pic(es: Es&, face: i64, g: i64) -> i64 {
    let key = face * 65536 + g;
    let hit = es.emoji_at.get(key);
    if hit { return hit; }
    let id = es.emojis.len;
    es.emoji_at.insert(key, id);
    es.emojis.push(Emoji {});
    let f = es.faces[face];
    // the largest size it has
    var size: i64 = -1;
    for i in fu32(es, f.cblc + 4) { let s = f.cblc + 8 + i * 48; if size < 0 || fu8(es, s + 44) > fu8(es, size + 44) { size = s; } }
    if size < 0 { return id; }
    let list = f.cblc + fu32(es, size);
    for i in fu32(es, size + 8) {
        let a = fu16(es, list + i * 8);
        let z = fu16(es, list + i * 8 + 2);
        if g < a || g > z { continue; }
        let t = list + fu32(es, list + i * 8 + 4);
        let kind = fu16(es, t);
        let form = fu16(es, t + 2);
        let base = f.cbdt + fu32(es, t + 4);
        var from: i64 = -1;
        if kind == 1 { from = base + fu32(es, t + 8 + (g - a) * 4); if fu32(es, t + 12 + (g - a) * 4) == fu32(es, t + 8 + (g - a) * 4) { from = -1; } }
        else if kind == 2 { from = base + fu32(es, t + 8) * (g - a); }
        else if kind == 3 { from = base + fu16(es, t + 8 + (g - a) * 2); }
        else if kind == 4 { for k in fu32(es, t + 8) { if fu16(es, t + 12 + k * 4) == g { from = base + fu16(es, t + 14 + k * 4); } } }
        else if kind == 5 { for k in fu32(es, t + 20) { if fu16(es, t + 24 + k * 2) == g { from = base + fu32(es, t + 8) * k; } } }
        if from < 0 || form != 17 && form != 18 && form != 19 { continue; }
        var left = 0.0; var top = 0.0;
        if form < 19 { left = signed8(fu8(es, from + 2)); top = signed8(fu8(es, from + 3)); from += if form == 17 { 5 } else { 8 }; }
        else { left = signed8(fu8(es, t + 14)); top = signed8(fu8(es, t + 15)); }
        let len = fu32(es, from);
        es.isrc.clear();
        for k in len { let x = fu8(es, from + 4 + k); es.isrc.push(x as! u8); }
        let img = png_decode(es, -1);
        es.isrc.clear();
        if img >= 0 { es.emojis[id] = Emoji { img: img, left: left, top: top, ppem: fu8(es, size + 44) as f64 }; }
        return id;
    }
    return id;
}
fn signed8(v: i64) -> f64 { if v > 127 { return (v - 256) as f64; } return v as f64; }
// Draws an emoji with its pen at (x, y) of the device.
fn draw_emoji(es: Es&, face: i64, g: i64, size: f64, x: f64, y: f64, alpha: f64, down: bool, up: bool) {
    let picture = emoji_pic(es, face, g);
    let p = es.emojis[picture];
    if p.img < 0 { return; }
    let m = es.imgs[p.img];
    let k = size / p.ppem;
    let x0 = floor(x + p.left * k + 0.5);
    let y0 = floor(y - p.top * k + 0.5);
    let w = max(1.0, floor((m.w as f64) * k + 0.5)); let h = max(1.0, floor((m.h as f64) * k + 0.5));
    let kx = (m.w as f64) / w; let ky = (m.h as f64) / h;
    let bx = x0 as! i64; let by = y0 as! i64;
    for yy in 0..h as! i64 {
        for xx in 0..w as! i64 {
            let px = if up { by + yy } else if down { 2 * (y as! i64) - by - yy - 1 } else { bx + xx };
            let py = if up { -bx - xx - 1 } else if down { bx + xx } else { by + yy };
            if es.sh_on { if py - es.sh_y < 0 || py - es.sh_y >= es.sh_h { continue; } } else if py < es.cy0 || py >= es.cy1 { continue; }
            if es.sh_on { if px - es.sh_x < 0 || px - es.sh_x >= es.sh_w { continue; } } else if px < es.cx0 || px >= es.cx1 { continue; }
            let c, a = img_at(es, m, ((xx as f64) + 0.5) * kx, ((yy as f64) + 0.5) * ky, kx, ky, false);
            if a <= 0.0 { continue; }
            if es.sh_on { let i = (py - es.sh_y) * es.sh_w + px - es.sh_x; es.sh_buf[i] = max(es.sh_buf[i], a); }
            else { blend(es, px, py, c, a * alpha); }
        }
    }
}
// ------------------------------------------------------------------ breaking
// How many units at `at` make one character that lines may break beside, as
// between Chinese ones; 0 if it's of a word.
fn ideo_span(u: const u16[:], at: i64) -> i64 {
    let c = u[at] as i64;
    if c < 0x231A { if c == 0xA9 || c == 0xAE || c < 0x40 { return emoji_span(u, at); } return 0; }
    if is_cjk(c) { return 1; }
    if c >= 0xD840 && c < 0xD880 && at + 1 < u.len { return 2; }
    if c < 0x2C00 || c >= 0xD83C && c <= 0xD83E { return emoji_span(u, at); }
    return 0;
}
// Reuse the Unicode ranges shipped for JS property escapes. Decode each
// category on first use rather than looking it up for every character.
var wrap_letters: i64[>..] = [];
var wrap_numbers: i64[>..] = [];
var wrap_marks: i64[>..] = [];
fn wrap_mark(c: i64) -> bool {
    return c >= 0x300 && (is_joined(c) || unicode_member(wrap_marks, "Mark", c));
}
fn keep_word_unit(c: i64) -> bool {
    if c < 128 { return is_alpha_unit(c) || is_digit_unit(c); }
    return unicode_member(wrap_letters, "Letter", c) || unicode_member(wrap_numbers, "Number", c) || wrap_mark(c);
}
// Indic_Conjunct_Break in the low two bits, first scalar above them.
fn conjunct_class(cp: i64) -> i64 {
    var lo = 0;
    var hi = INCB.len;
    while lo < hi {
        let mid = (lo + hi) >> 1;
        if (INCB[mid] as i64) >> 2 <= cp { lo = mid + 1; } else { hi = mid; }
    }
    return if lo == 0 { 0 } else { (INCB[lo - 1] as i64) & 3 };
}
// A decomposed Hangul syllable stays together at a character break.
fn jamo_type(c: i64) -> i64 {
    if c >= 0x1100 && c <= 0x115F || c >= 0xA960 && c <= 0xA97C { return 1; }
    if c >= 0x1160 && c <= 0x11A7 || c >= 0xD7B0 && c <= 0xD7C6 { return 2; }
    if c >= 0x11A8 && c <= 0x11FF || c >= 0xD7CB && c <= 0xD7FB { return 3; }
    return 0;
}
// How many units at `at` are one character with what goes with it.
fn char_span(u: const u16[:], at: i64) -> i64 {
    let e = emoji_span(u, at);
    if e > 0 { return e; }
    let cp, n = char_at(u, at);
    var i = at + n;
    if cp >= 0x1100 {
        var kind = jamo_type(cp);
        while kind > 0 && i < u.len {
            let next = jamo_type(u[i] as i64);
            if next != kind && next != kind + 1 { break; }
            kind = next;
            i += 1;
        }
    }
    // UAX #29 GB9c: a consonant linked to the preceding consonant
    // remains in the same cluster, even with intervening marks.
    var consonant = cp >= 0x900 && i < u.len && conjunct_class(cp) == INCB_CONSONANT;
    var linked = false;
    while i < u.len {
        let d, count = char_at(u, i);
        if consonant {
            let cls = conjunct_class(d);
            if cls == INCB_LINKER { linked = true; }
            else if cls == INCB_CONSONANT && linked { linked = false; }
            else if cls != INCB_EXTEND { consonant = false; }
        }
        // Thai and Lao SARA AM have grapheme property SpacingMark
        // even though their general category is Letter.
        if !consonant && d != 0x0e33 && d != 0x0eb3 && !wrap_mark(d) { break; }
        i += count;
    }
    return i - at;
}

// These scripts can wrap without an explicit space between words. Ask
// the same ICU service as Intl, only for runs that need a dictionary.
fn dictionary_script(c: i64) -> bool {
    return c >= 0xE00 && c <= 0xEFF || c >= 0x1000 && c <= 0x109F ||
           c >= 0x1780 && c <= 0x17FF || c >= 0x1A20 && c <= 0x1AAF ||
           c >= 0xA9E0 && c <= 0xA9FF || c >= 0xAA60 && c <= 0xAA7F;
}
// Intrinsic sizing and line layout often visit the same run repeatedly.
// Retain a bounded set of copies, never string ids or offsets into a page.
struct BreakRun { start: i64, size: i64, index: i64, count: i64 }
var break_runs: BreakRun[>..] = [];
var break_units: u16[>..] = [];
var break_points: i64[>..] = [];
fn dictionary_breaks(es: Es&, start: i64, n: i64, points: i64[>..]&) {
    points.clear();
    if !es.hosted || n < 2 { return; }
    for run in break_runs {
        if run.size != n { continue; }
        var same = true;
        for j in n { if break_units[run.start + j] != es.units[start + j] { same = false; break; } }
        if same {
            points.append(break_points[run.index..run.index + run.count]);
            return;
        }
    }
    line_open(es);
    out(es, "{\"dialog\":\"sync\",\"message\":\"{\\\"what\\\":\\\"intl\\\",\\\"cls\\\":\\\"TextLayout\\\",\\\"args\\\":[\\\"");
    // All units in this run are BMP letters, signs and marks.
    for j in n { out_unit(es, es.units[start + j] as i64); }
    out(es, "\\\"]}\"}\n");
    out_flush(es);
    loop {
        let line = read_dialog_line(es);
        if line == 0 || line == 2 { return; }
        if line == 1 { break; }
    }
    // The host returns an array of increasing UTF-16 end offsets.
    let s = es.strs[es.dialog_text];
    var i = s.start;
    let end = i + s.len;
    while i < end && es.units[i] != '[' { i += 1; }
    var prev = 0;
    while i < end && es.units[i] != ']' {
        i += 1;
        var off = 0;
        while i < end && is_digit_unit(es.units[i] as i64) {
            off = 10 * off + (es.units[i] as i64) - 48;
            if off > n { points.clear(); return; }
            i += 1;
        }
        if off <= prev { points.clear(); return; }
        prev = off;
        if off < n { points.push(off); }
    }
    if prev != n || i >= end { points.clear(); return; }
    if n > 8192 { return; }
    if break_runs.len >= 32 || break_units.len + n > 8192 {
        break_runs.clear(); break_units.clear(); break_points.clear();
    }
    break_runs.push(BreakRun { start: break_units.len, size: n, index: break_points.len, count: points.len });
    break_units.append(es.units[start..start + n]);
    break_points.append(points[..]);
}

// ------------------------------------------------------------------- Arabic
// The letters U+0621 to U+064A: the first of a letter's forms (by itself, last,
// first, in the middle), and how many it has.
const ARAB: i64[84] = [0xFE80, 1, 0xFE81, 2, 0xFE83, 2, 0xFE85, 2, 0xFE87, 2, 0xFE89, 4, 0xFE8D, 2, 0xFE8F, 4, 0xFE93, 2, 0xFE95, 4, 0xFE99, 4, 0xFE9D, 4, 0xFEA1, 4, 0xFEA5, 4, 0xFEA9, 2, 0xFEAB, 2, 0xFEAD, 2, 0xFEAF, 2, 0xFEB1, 4, 0xFEB5, 4, 0xFEB9, 4, 0xFEBD, 4, 0xFEC1, 4, 0xFEC5, 4, 0xFEC9, 4, 0xFECD, 4, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 4, 0xFED1, 4, 0xFED5, 4, 0xFED9, 4, 0xFEDD, 4, 0xFEE1, 4, 0xFEE5, 4, 0xFEE9, 4, 0xFEED, 2, 0xFEEF, 2, 0xFEF1, 4];
// Others: the letter, the first of its forms, and how many.
const ARAB_MORE: i64[99] = [0x671, 0xFB50, 2, 0x679, 0xFB66, 4, 0x67A, 0xFB5E, 4, 0x67B, 0xFB52, 4, 0x67E, 0xFB56, 4, 0x67F, 0xFB62, 4, 0x680, 0xFB5A, 4, 0x683, 0xFB76, 4, 0x684, 0xFB72, 4, 0x686, 0xFB7A, 4, 0x687, 0xFB7E, 4, 0x688, 0xFB88, 2, 0x68C, 0xFB84, 2, 0x68D, 0xFB82, 2, 0x68E, 0xFB86, 2, 0x691, 0xFB8C, 2, 0x698, 0xFB8A, 2, 0x6A4, 0xFB6A, 4, 0x6A6, 0xFB6E, 4, 0x6A9, 0xFB8E, 4, 0x6AD, 0xFBD3, 4, 0x6AF, 0xFB92, 4, 0x6B1, 0xFB9A, 4, 0x6B3, 0xFB96, 4, 0x6BA, 0xFB9E, 2, 0x6BB, 0xFBA0, 4, 0x6BE, 0xFBAA, 4, 0x6C0, 0xFBA4, 2, 0x6C1, 0xFBA6, 4, 0x6CC, 0xFBFC, 4, 0x6D0, 0xFBE4, 4, 0x6D2, 0xFBAE, 2, 0x6D3, 0xFBB0, 2];
fn arab_forms(u: i64) -> i64, i64 {
    if u >= 0x621 && u <= 0x64A { return ARAB[(u - 0x621) * 2], ARAB[(u - 0x621) * 2 + 1]; }
    if u == 0x200D { return 0, 4; }
    if u < 0x671 || u > 0x6D3 { return 0, 0; }
    for k in ARAB_MORE.len / 3 { if ARAB_MORE[k * 3] == u { return ARAB_MORE[k * 3 + 1], ARAB_MORE[k * 3 + 2]; } }
    return 0, 0;
}
// Letters join across marks and discretionary hyphens.
fn arab_mark(u: i64) -> bool { return u == 0xAD || u >= 0x64B && u <= 0x65F || u == 0x670 || u >= 0x6D6 && u <= 0x6ED && u != 0x6DD && u != 0x6E5 && u != 0x6E6; }
// Gives the Arabic letters of the n units of es.ltext at `at` their forms.
fn arab_join(es: Es&, face: i64, at: i64, n: i64) {
    var before = false; // does what's before join on?
    for k in n {
        let u = es.ltext[at + k] as i64;
        if arab_mark(u) { continue; }
        let first, count = arab_forms(u);
        if count == 0 || u >= 0xFB50 { before = false; continue; }
        var q = k + 1;
        var can_ligate = true;
        while q < n && arab_mark(es.ltext[at + q] as i64) {
            // A soft hyphen can still break the pair across lines.
            if es.ltext[at + q] == 0xAD { can_ligate = false; }
            q += 1;
        }
        var after = false;
        var alef: i64 = -1;
        if q < n && count == 4 {
            let d = es.ltext[at + q] as i64;
            let _f, c = arab_forms(d);
            after = c >= 2;
            if u == 0x644 && can_ligate { if d == 0x622 { alef = 0; } else if d == 0x623 { alef = 1; } else if d == 0x625 { alef = 2; } else if d == 0x627 { alef = 3; } }
        }
        // Presentation forms are a shaping fallback within the face
        // selected for the letter. A different font can change both
        // the advance and the design, even for an isolated consonant.
        if alef >= 0 {
            let to = 0xFEF5 + alef * 2 + (if before { 1 } else { 0 });
            if face_gid(es, face_for(es, face, u), to) != 0 {
                es.ltext[at + k] = to as! u16;
                // Keep intermediate marks in their original UTF-16 slots.
                es.ltext[at + q] = 0x200B as u16;
                before = false;
                continue;
            }
        }
        if first > 0 {
            var form: i64 = 0;
            if before { form = 1; }
            if after { form += 2; }
            if count == 2 { form = form & 1; } else if count == 1 { form = 0; }
            let to = first + form;
            if face_gid(es, face_for(es, face, u), to) != 0 { es.ltext[at + k] = to as! u16; }
        }
        before = count == 4;
    }
}
