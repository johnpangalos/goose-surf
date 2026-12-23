// Fonts past their outlines: which face of a list shows a character, letters
// drawn closer together or joined, and weights between those a font has.
import ks_font;
import es_normalize;
import dictionary;

// ------------------------------------------------------------ lists of faces
// The face that stands for a list: text in it takes each character from the
// first of es.links[from..] that has it, or else from the face `back`.
fn face_chain(es: Es&, from: i64, back: i64) -> i64 {
    let n = es.links.len - from;
    face_load(es, back);
    // the one made for such a list before
    for i in BUILTIN_FACES..es.faces.len {
        let f = es.faces[i];
        if f.chain < 0 || f.chain_n != n || f.back != back { continue; }
        var same = true;
        for k in n { let a = es.links[f.chain + k]; let b = es.links[from + k]; if a.face != b.face || a.at != b.at || a.n != b.n { same = false; break; } }
        if same { es.links.resize(from); return i; }
    }
    // the first that has the space is what its lines go by
    var f = es.faces[back];
    for k in n { let x = es.links[from + k]; if x.face >= 0 && range_has(es, x, 32) { f = es.faces[x.face]; break; } }
    f.chain = from;
    f.chain_n = n;
    f.back = back;
    es.faces.push(f);
    return es.faces.len - 1;
}
fn range_has(es: const Es&, x: FaceLink, cp: i64) -> bool {
    if x.n == 0 { return true; }
    for k in x.n { if cp >= es.font_ranges[x.at + k * 2] && cp <= es.font_ranges[x.at + k * 2 + 1] { return true; } }
    return false;
}
// A missing figure, punctuation or narrow no-break space can be
// synthesized from the current font instead of switching families.
fn space_metric(cp: i64) -> i64 {
    if cp == 0x2007 { return '0'; }
    if cp == 0x2008 { return '.'; }
    if cp == 0x202F { return 32; }
    return 0;
}
fn can_make_space(es: Es&, face: i64, cp: i64) -> bool {
    let metric = space_metric(cp);
    return metric != 0 && face_gid(es, face, 32) != 0 && face_gid(es, face, metric) != 0;
}
// The face that shows a character.
fn face_for(es: Es&, face: i64, cp: i64) -> i64 {
    if face < BUILTIN_FACES && (cp < 0x250 || !es.hosted) { return face; }
    let f = es.faces[face];
    if f.chain < 0 && (cp < 0x250 || !es.hosted) { return face; }
    let key = face * 0x200000 + cp;
    let hit = es.shown_by.get(key);
    if hit { return hit; }
    var to = face;
    if f.chain >= 0 { to = f.back; }
    var any: i64 = -1;
    for k in if f.chain >= 0 { f.chain_n } else { 0 } {
        let x = es.links[f.chain + k];
        if !range_has(es, x, cp) { continue; }
        if x.face < 0 { if !is_unseen(cp) { es.web_fonts[-2 - x.face].wanted = true; } continue; }
        if any < 0 { any = x.face; }
        if face_gid(es, x.face, cp) != 0 || (cp >= 0x2007 && can_make_space(es, x.face, cp)) { to = x.face; any = -1; break; }
    }
    if any >= 0 && is_unseen(cp) { to = any; }
    if cp >= 0x250 && es.hosted && !is_unseen(cp) && !(cp >= 0xD800 && cp < 0xF900) && face_gid(es, to, cp) == 0 && !can_make_space(es, to, cp) {
        let other = fallback_face(es, cp, face_kind(es, face));
        if other >= 0 { to = other; }
    }
    es.shown_by.insert(key, to);
    return to;
}
// Offsets are UTF-16 code units. A boundary inside a supplementary
// character is a valid DOM offset, but never a separate glyph or caret.
fn inside_pair(es: const Es&, lo: i64, pos: i64, n: i64) -> bool {
    if pos <= 0 || pos >= n { return false; }
    let a = es.ltext[lo + pos - 1] as i64;
    if a < 0xD800 || a >= 0xDC00 { return false; }
    let b = es.ltext[lo + pos] as i64;
    return b >= 0xDC00 && b < 0xE000;
}
// CSS Text excludes tab, LF and CR from the visible Cc characters.
fn visible_control(c: i64) -> bool {
    return (c < 32 && c >= 0 && c != 9 && c != 10 && c != 13) || (c >= 127 && c <= 159);
}

// A mapped space or an empty outline is not a representation of a
// control. Check before accepting the font's character map.
fn control_has_ink(es: Es&, face: i64, g: i64) -> bool {
    if g == 0 || g >= es.faces[face].nglyphs { return false; }
    if es.faces[face].cff > 0 {
        let start = es.segs.len;
        cff_outline(es, face, g, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0);
        let ink = es.segs.len > start;
        es.segs.resize(start);
        return ink;
    }
    if es.faces[face].glyf == 0 { return false; }
    let at = glyph_at(es, face, g);
    return at >= 0 && fi16(es, at) != 0 && fi16(es, at + 2) < fi16(es, at + 6) &&
        fi16(es, at + 4) < fi16(es, at + 8);
}

// Keep the original UTF-16 unit for DOM offsets, selection and copy.
// C0 and DEL have Unicode Control Pictures. C1 can have glyphs in a
// fallback symbol font. A bundled square also works without host fonts.
fn control_glyph(es: Es&, face: i64, c: i64) -> i64, i64 {
    let own = face_for(es, face, c);
    let g = face_gid(es, own, c);
    if control_has_ink(es, own, g) { return own, g; }
    if c < 128 {
        let picture = if c == 127 { 0x2421 } else { 0x2400 + c };
        let shown = face_for(es, face, picture);
        let symbol = face_gid(es, shown, picture);
        if control_has_ink(es, shown, symbol) { return shown, symbol; }
    } else if es.hosted {
        let shown = fallback_face(es, c, face_kind(es, face));
        if shown >= 0 {
            let symbol = face_gid(es, shown, c);
            if control_has_ink(es, shown, symbol) { return shown, symbol; }
        }
    }
    let base = face_kind(es, face);
    face_load(es, base);
    return base, face_gid(es, base, 0x25A1);
}

// What's next of the text es.ltext[at..end]: the face that shows it, its
// glyph, how much of the text that is, and its first character. `join`:
// letters may make one shape.
fn next_glyph(es: Es&, face: i64, at: i64, end: i64, join: bool) -> i64, i64, i64, i64 {
    var c = es.ltext[at] as i64;
    // Compose modern Hangul before choosing a fallback face. Count the
    // original jamo as consumed so text ranges keep their UTF-16 offsets.
    if c >= 0x1100 && c <= 0x1112 && at + 1 < end {
        let v = es.ltext[at + 1] as i64;
        if v >= 0x1161 && v <= 0x1175 {
            var syllable = norm_pair(c, v);
            var count = 2;
            if at + 2 < end {
                let t = es.ltext[at + 2] as i64;
                if t >= 0x11A8 && t <= 0x11C2 { syllable = norm_pair(syllable, t); count = 3; }
            }
            let shown = face_for(es, face, syllable);
            let glyph = face_gid(es, shown, syllable);
            if glyph != 0 { return shown, glyph, count, syllable; }
        }
    }
    if visible_control(c) {
        let shown, glyph = control_glyph(es, face, c);
        return shown, glyph, 1, -1;
    }
    var used: i64 = 1;
    if c >= 0xD800 && c < 0xDC00 && inside_pair(es, at, 1, end - at) {
        c = ((c - 0xD800) << 10) + ((es.ltext[at + 1] as i64) - 0xDC00) + 0x10000;
        used = 2;
    }
    if es.hosted && (c >= 0x203C || at + used < end && (es.ltext[at + used] as i64 == 0xFE0F || es.ltext[at + used] as i64 == 0x20E3)) {
        let n = emoji_span(es.ltext[at..end], 0);
        if n > 0 {
            let e = emoji_face(es);
            if e >= 0 { let eg, en = emoji_glyph(es, e, at, n); if eg > 0 { return e, eg, en, -1; } }
        }
    }
    // Prefer a canonically composed glyph for a base and combining
    // accents when the selected font has it. Keep the original text
    // and its UTF-16 offsets, including when a second mark composes.
    if at + used < end && es.ltext[at + used] >= 0x300 && es.ltext[at + used] <= 0x36F {
        let base = face_for(es, face, c);
        while at + used < end {
            let mark = es.ltext[at + used] as i64;
            if mark < 0x300 || mark > 0x36F { break; }
            let pair = norm_pair(c, mark);
            if pair < 0 || face_for(es, face, pair) != base || face_gid(es, base, pair) == 0 { break; }
            c = pair;
            used += 1;
        }
    }
    let shown = face_for(es, face, c);
    var g = face_gid(es, shown, c);
    if g == 0 && can_make_space(es, shown, c) { return shown, face_gid(es, shown, 32), used, c; }
    var said = c;
    if es.faces[shown].subs_n > 0 { let to = glyph_swap(es, shown, g); if to != g { g = to; said = -1; } }
    if join && es.faces[shown].ligs_n > 0 {
        let to, n = ligature(es, shown, g, face, at + used, end);
        if n > 0 { return shown, to, used + n, -1; }
    }
    return shown, g, used, said;
}
// How far a glyph takes the text at a size.
fn adv_px(es: Es&, shown: i64, g: i64, c: i64, size: f64) -> f64 {
    let w = glyph_adv(es, shown, g, c) * size;
    if es.faces[shown].whole { return floor(w + 0.5); }
    return w;
}
// How far a glyph takes the text, in ems; `c` is its character, if it's of one.
fn glyph_adv(es: Es&, shown: i64, g: i64, c: i64) -> f64 {
    if c >= 0 { return char_adv(es, shown, c); }
    let key = shown * 0x200000 + 0x110000 + g;
    let hit = es.advs.get(key);
    if hit { return hit; }
    let a = hmtx_adv(es, shown, g);
    es.advs.insert(key, a);
    return a;
}
fn hmtx_adv(es: Es&, face: i64, g: i64) -> f64 {
    let f = es.faces[face];
    let a = fu16(es, f.hmtx + min(g, f.nhm - 1) * 4) as f64;
    if f.at_axes >= 0 { return (a + r0(var_adv(es, face, g))) / f.upem; }
    return a / f.upem;
}
// Is there half a character too much between two wide marks?
fn wide_mark(a: i64, b: i64) -> bool {
    let ka = wide_kind(a);
    let kb = wide_kind(b);
    return ka == 2 && kb > 0 || ka == 1 && kb == 1;
}
// 1 for a wide mark that opens, 2 for one that closes.
fn wide_kind(c: i64) -> i64 {
    if c >= 0x3001 && c <= 0x301F {
        if c <= 0x3002 { return 2; }
        if c >= 0x3008 && c <= 0x3011 || c >= 0x3014 && c <= 0x301B { return if c % 2 == 0 { 1 } else { 2 }; }
        if c == 0x301D { return 1; }
        if c == 0x301E || c == 0x301F { return 2; }
        return 0;
    }
    if c == 0xFF08 || c == 0xFF3B || c == 0xFF5B || c == 0xFF5F { return 1; }
    if c == 0xFF09 || c == 0xFF0C || c == 0xFF0E || c == 0xFF3D || c == 0xFF5D || c == 0xFF60 { return 2; }
    return 0;
}
// Adjacent full-width punctuation shares one half-em of side bearing.
fn shared_bearing(es: Es&, face: i64, a: i64, b: i64) -> bool {
    return a >= 0x3001 && b >= 0x3001 && wide_mark(a, b) &&
        char_adv(es, face, a) >= 1.0 && char_adv(es, face, b) >= 1.0;
}
// Position the next glyph on the same pixel grid used by advances.
fn pair_px(es: Es&, face: i64, l: i64, r: i64, size: f64) -> f64 {
    let k = pair_em(es, face, l, r) * size;
    if es.faces[face].whole { return floor(k + 0.5); }
    return k;
}
fn pair_of(es: Es&, face: i64, a: i64, b: i64, size: f64) -> f64 {
    if a >= 0 && a < 128 && b >= 0 && b < 128 && face >= 0 && face < ascii_faces.len && ascii_faces[face].state == 1 {
        if es.faces[face].nokern { return 0.0; }
        let has_l = if a < 64 { (ascii_faces[face].lk0 & (1 << a)) != 0 } else { (ascii_faces[face].lk1 & (1 << (a - 64))) != 0 };
        if !has_l { return 0.0; }
        let base = face * 128;
        let l = ascii_chars[base + a].gid;
        if l <= 0 { return 0.0; }
        let kface = if es.faces[face].base >= 0 { es.faces[face].base } else { face };
        return (kern_of(es, kface, l, ascii_chars[base + b].gid) as f64) / es.faces[face].upem * size;
    }
    let s = face_for(es, face, a);
    if face_for(es, face, b) != s { return 0.0; }
    if shared_bearing(es, s, a, b) { return -0.5 * size; }
    let l = face_gid(es, s, a);
    let r = face_gid(es, s, b);
    return pair_px(es, s, l, r, size);
}
fn pair_em(es: Es&, face: i64, l: i64, r: i64) -> f64 {
    let f = es.faces[face];
    if f.nokern { return 0.0; }
    if f.kerns_n == 0 { return (kern_of(es, if f.base >= 0 { f.base } else { face }, l, r) as f64) / f.upem; }
    let key = (face << 32) | (l << 16) | r;
    let hit = es.kerns.get(key);
    if hit { return (hit as f64) / f.upem; }
    var sum: i64 = 0;
    for k in f.kerns_n { sum += pair_in(es, es.looks[f.kerns_at + k], l, r); }
    es.kerns.insert(key, sum);
    return (sum as f64) / f.upem;
}

// ------------------------------------------------------------ OpenType tables
// Puts what a table's features have it look up on es.looks: the place of each
// lookup of kind `want`, or of kind `far`, which says where one is.
// With axes from es.var_coords[axes..], a feature can have other lookups there.
// What a font does to its glyphs without being asked.
const USUAL_FEATURES: const u8[:] = "ccmploclrligcaltcligligarcltkerncursmarkmkmkabvmblwm";
// The lookups of some features that do what's wanted, be it from further off.
fn find_lookups(es: Es&, tab: i64, tags: const u8[:], want: i64, far: i64, axes: i64 = -1, picks: const u8[:] = "") {
    let from = es.looks.len;
    let scripts = tab + fu16(es, tab + 4);
    let feats = tab + fu16(es, tab + 6);
    let list = tab + fu16(es, tab + 8);
    var script: i64 = -1;
    var rank: i64 = 0;
    for i in fu16(es, scripts) {
        let t = fu32(es, scripts + 2 + i * 6);
        let at = scripts + fu16(es, scripts + 2 + i * 6 + 4);
        let k: i64 = if t == 0x6c61746e { 3 } else if t == 0x44464c54 { 2 } else { 1 };
        if k > rank { rank = k; script = at; }
    }
    if script < 0 { return; }
    var sys = fu16(es, script);
    if sys == 0 && fu16(es, script + 2) > 0 { sys = fu16(es, script + 8); }
    if sys == 0 { return; }
    sys += script;
    var uses: i64[>..] = [];
    let swaps = if axes >= 0 { axis_subs(es, tab, axes) } else { 0 };
    for i in fu16(es, sys + 4) {
        let index = fu16(es, sys + 6 + i * 2);
        let e = feats + 2 + index * 6;
        var hit = false;
        var pick: i64 = 1;
        for k in tags.len / 4 {
            var same = true;
            for j in 4 { if fu8(es, e + j) != (tags[k * 4 + j] as i64) { same = false; } }
            if same { hit = true; if k < picks.len { pick = picks[k] as i64; } }
        }
        if !hit { continue; }
        var f = feats + fu16(es, e + 4);
        if swaps > 0 { for j in fu16(es, swaps + 4) { if fu16(es, swaps + 6 + j * 6) == index { f = swaps + fu32(es, swaps + 8 + j * 6); break; } } }
        for j in fu16(es, f + 2) { uses.push(fu16(es, f + 4 + j * 2) | (pick << 32)); }
    }
    // in the order they're in, each once
    for k in fu16(es, list) {
        var pick: i64 = 0;
        for u in uses { if u & 0xFFFF == k { pick = u >> 32; } }
        if pick == 0 { continue; }
        let at = list + fu16(es, list + 2 + k * 2);
        let kind = fu16(es, at);
        let means = if kind == far && fu16(es, at + 4) > 0 { fu16(es, at + fu16(es, at + 6) + 2) } else { kind };
        // Where there's a choice of glyphs, which one goes along.
        if want == 1 && means == 3 { es.looks.push(at | (pick << 40)); }
        else if means == want { es.looks.push(at); }
    }
}
// The first set of feature replacements whose axes are where they need to be.
fn axis_subs(es: const Es&, tab: i64, axes: i64) -> i64 {
    if fu32(es, tab) != 0x00010001 || fu32(es, tab + 10) == 0 { return 0; }
    let v = tab + fu32(es, tab + 10);
    for i in min(fu32(es, v + 4), 4096) {
        let set = fu32(es, v + 8 + i * 8);
        var ok = true;
        if set > 0 {
            for j in fu16(es, v + set) {
                let c = v + set + fu32(es, v + set + 2 + j * 4);
                let a = axes + fu16(es, c + 2);
                if fu16(es, c) != 1 || a >= es.var_coords.len || es.var_coords[a] < f2d14(es, c + 4) || es.var_coords[a] > f2d14(es, c + 6) { ok = false; break; }
            }
        }
        if ok { let to = fu32(es, v + 12 + i * 8); return if to > 0 { v + to } else { 0 }; }
    }
    return 0;
}
// A lookup's k-th table.
fn sub_table(es: const Es&, look: i64, k: i64) -> i64 {
    let at = look + fu16(es, look + 6 + k * 2);
    let kind = fu16(es, look);
    // one that's further off
    if kind == 9 || kind == 7 { return at + fu32(es, at + 4); }
    return at;
}
fn coverage(es: const Es&, at: i64, g: i64) -> i64 {
    let n = fu16(es, at + 2);
    var a: i64 = 0;
    var z = n;
    if fu16(es, at) == 1 {
        while a < z { let m = (a + z) / 2; let v = fu16(es, at + 4 + m * 2); if v == g { return m; } if v < g { a = m + 1; } else { z = m; } }
        return -1;
    }
    while a < z {
        let m = (a + z) / 2;
        let e = at + 4 + m * 6;
        if g < fu16(es, e) { z = m; } else if g > fu16(es, e + 2) { a = m + 1; } else { return fu16(es, e + 4) + g - fu16(es, e); }
    }
    return -1;
}
fn glyph_class(es: const Es&, at: i64, g: i64) -> i64 {
    if fu16(es, at) == 1 {
        let s = fu16(es, at + 2);
        if g < s || g >= s + fu16(es, at + 4) { return 0; }
        return fu16(es, at + 6 + (g - s) * 2);
    }
    var a: i64 = 0;
    var z = fu16(es, at + 2);
    while a < z {
        let m = (a + z) / 2;
        let e = at + 4 + m * 6;
        if g < fu16(es, e) { z = m; } else if g > fu16(es, e + 2) { a = m + 1; } else { return fu16(es, e + 4); }
    }
    return 0;
}
fn bits_of(v: i64) -> i64 { var n: i64 = 0; for i in 16 { if ((v >> i) & 1) != 0 { n += 1; } } return n; }
fn pair_in(es: const Es&, look: i64, l: i64, r: i64) -> i64 {
    for k in fu16(es, look + 4) {
        let at = sub_table(es, look, k);
        let c = coverage(es, at + fu16(es, at + 2), l);
        if c < 0 { continue; }
        let v1 = fu16(es, at + 4);
        let v2 = fu16(es, at + 6);
        let size = (bits_of(v1) + bits_of(v2)) * 2;
        let skip = bits_of(v1 & 3) * 2;
        if fu16(es, at) == 1 {
            let set = at + fu16(es, at + 10 + c * 2);
            var a: i64 = 0;
            var z = fu16(es, set);
            while a < z {
                let m = (a + z) / 2;
                let e = set + 2 + m * (2 + size);
                let x = fu16(es, e);
                if x == r { if (v1 & 4) == 0 { return 0; } return fi16(es, e + 2 + skip); }
                if x < r { a = m + 1; } else { z = m; }
            }
            continue;
        }
        let c1 = glyph_class(es, at + fu16(es, at + 8), l);
        let c2 = glyph_class(es, at + fu16(es, at + 10), r);
        if c1 >= fu16(es, at + 12) || c2 >= fu16(es, at + 14) { continue; }
        if (v1 & 4) == 0 { return 0; }
        return fi16(es, at + 16 + (c1 * fu16(es, at + 14) + c2) * size + skip);
    }
    return 0;
}
// What a glyph and the text after it join into: the glyph and how much more
// of the text it takes, or nothing.
fn ligature(es: Es&, shown: i64, g: i64, face: i64, at: i64, end: i64) -> i64, i64 {
    let f = es.faces[shown];
    for q in f.ligs_n {
        let look = es.looks[f.ligs_at + q];
        for k in fu16(es, look + 4) {
            let sub = sub_table(es, look, k);
            let c = coverage(es, sub + fu16(es, sub + 2), g);
            if c < 0 { continue; }
            let set = sub + fu16(es, sub + 6 + c * 2);
            for i in fu16(es, set) {
                let lig = set + fu16(es, set + 2 + i * 2);
                let n = fu16(es, lig + 2) - 1;
                if n < 1 || at + n > end { continue; }
                var same = true;
                for j in n {
                    let u = es.ltext[at + j] as i64;
                    if u >= 0xD800 && u < 0xE000 || face_for(es, face, u) != shown || face_gid(es, shown, u) != fu16(es, lig + 4 + j * 2) { same = false; break; }
                }
                if same { return fu16(es, lig), n; }
            }
        }
    }
    return 0, 0;
}

// ------------------------------------------------------------ weights in between
// A face as a style has it: at a weight, when it's one that varies, and made
// heavier or leaning when it's not what was asked for.
fn face_styled(es: Es&, face: i64, lo: f64, hi: f64, weight: f64, italic: bool, leans: bool, synthesis: i64 = 3) -> i64 {
    // CSS descriptors order matching, but a static face can already be
    // physically bold even when its @font-face omits a weight descriptor.
    let f = es.faces[face];
    let bold = synthesis & 1 != 0 && weight >= 600.0 && hi < 600.0 && !(f.fvar <= 0 && f.intrinsic_bold);
    let slant = synthesis & 2 != 0 && italic && !leans;
    return face_inst(es, FaceInst { face: face, weight: max(lo, min(hi, weight)), bold: bold, slant: slant });
}
// The same for one of the page's fonts, whose descriptors say how far it goes.
fn web_face(es: Es&, web: i64, ask: FontAsk) -> i64 {
    let w = es.web_fonts[web];
    let f = es.faces[w.face];
    var lo = w.lo; var hi = w.hi;
    var wlo = w.wide_lo; var whi = w.wide_hi;
    var llo = w.lean_lo; var lhi = w.lean_hi;
    var leans = w.slant != 0;
    if f.fvar > 0 && w.auto != 0 {
        if w.auto & 1 != 0 { let a, z, ok = axis_range(es, f.fvar, 0x77676874); if ok { lo = a; hi = z; } }
        if w.auto & 2 != 0 { let a, z, ok = axis_range(es, f.fvar, 0x77647468); if ok { wlo = a; whi = z; } }
        // The angle of the axis goes the other way.
        if w.auto & 4 != 0 { let a, z, ok = axis_range(es, f.fvar, 0x736c6e74); if ok { llo = -z; lhi = -a; leans = lhi > 0.0; } }
    }
    let bold = ask.synthesis & 1 != 0 && ask.weight >= 600.0 && hi < 600.0 && !(f.fvar <= 0 && f.intrinsic_bold);
    let slant = ask.synthesis & 2 != 0 && ask.slant != 0 && !leans;
    let id = face_inst(es, FaceInst { face: w.face, web: web, weight: max(lo, min(hi, ask.weight)),
        width: max(wlo, min(whi, ask.width)), lean: max(llo, min(lhi, ask.lean)), ital: ask.slant != 0 && ask.slant != 2, bold: bold, slant: slant });
    if w.feats >= 0 || es.has_axis_subs && es.faces[id].at_axes >= 0 { return face_variant(es, id, -1); }
    return id;
}
fn face_inst(es: Es&, want: FaceInst) -> i64 {
    var x = want;
    let face = x.face;
    var f = es.faces[face];
    let plain = x.web < 0 || web_plain(es.web_fonts[x.web]);
    if plain { x.web = -1; }
    if f.fvar <= 0 { x.weight = 0.0; x.width = 100.0; x.lean = 0.0; x.ital = false; if plain && !x.bold && !x.slant { return face; } }
    for i in es.face_insts { if i.face == face && i.web == x.web && i.weight == x.weight && i.width == x.width && i.lean == x.lean && i.ital == x.ital && i.bold == x.bold && i.slant == x.slant { return i.id; } }
    if f.fvar > 0 {
        let settings = if x.web >= 0 { es.web_fonts[x.web].axes } else { -1 };
        let n = axis_count(es, f.fvar);
        let at = es.var_coords.len;
        var moved = false;
        // Italics have an axis of their own in some fonts.
        let _a, _z, has_ital = axis_range(es, f.fvar, 0x6974616c);
        for i in n {
            let tag = axis_tag(es, f.fvar, i);
            var set = false;
            var v = 0.0;
            if tag == 0x77676874 { set = true; v = x.weight; }
            else if tag == 0x77647468 { set = true; v = x.width; }
            else if tag == 0x736c6e74 { set = true; v = if x.ital && has_ital { 0.0 } else { -x.lean }; }
            else if tag == 0x6974616c { set = true; v = if x.ital { 1.0 } else { 0.0 }; }
            let said, ok = axis_said(es, settings, tag);
            if ok { set = true; v = said; if tag == 0x6f70737a { f.opsz_said = true; } }
            let z = if set { axis_place(es, f, i, v) } else { 0.0 };
            if z != 0.0 { moved = true; }
            es.var_coords.push(z);
        }
        if axes_warp(es, f, at) { moved = true; }
        if moved { f.at_axes = at; } else { es.var_coords.resize(at); }
    }
    var id = face;
    if f.at_axes >= 0 || x.bold || x.slant || !plain {
        f.bold = x.bold;
        f.slant = x.slant;
        if f.base < 0 { f.base = face; }
        if !plain {
            let w = es.web_fonts[x.web];
            if w.asc >= 0.0 { f.asc = w.asc * f.upem; }
            if w.desc >= 0.0 { f.desc = w.desc * f.upem; }
            if w.gap >= 0.0 { f.gap = w.gap * f.upem; }
            // Fewer units to an em make everything about the font bigger.
            let scale = max(w.scale, 0.0001);
            f.upem /= scale;
            f.avg *= scale;
            f.span *= scale;
            f.own_feats = w.feats;
        }
        es.faces.push(f);
        id = es.faces.len - 1;
    }
    x.id = id;
    es.face_insts.push(x);
    return id;
}
fn web_plain(w: const WebFont&) -> bool {
    return w.asc < 0.0 && w.desc < 0.0 && w.gap < 0.0 && w.scale == 1.0 && w.axes < 0 && w.feats < 0;
}
// A face, or each of a list, with its axes where a style's settings and its
// size have them.
recursive fn face_axes(es: Es&, face: i64, ask: i64) -> i64 {
    let key = (face << 32) | ask;
    let hit = es.axis_faces.get(key);
    if hit { return hit; }
    face_load(es, face);
    while es.faces.len < BUILTIN_FACES { es.faces.push(Face {}); }
    let x = es.axis_asks[ask];
    var f = es.faces[face];
    var id = face;
    if f.chain >= 0 {
        let at = es.links.len;
        for k in f.chain_n { let x = es.links[f.chain + k]; es.links.push(x); }
        var same = true;
        for k in f.chain_n {
            let one = es.links[at + k].face;
            if one < 0 { continue; }
            let to = face_axes(es, one, ask);
            if to != one { same = false; es.links[at + k].face = to; }
        }
        let back = face_axes(es, f.back, ask);
        if back != f.back { same = false; }
        if same { es.links.resize(at); }
        else {
            // Its lines go by the first of these, as they are now.
            id = face_chain(es, at, back);
        }
    } else if f.fvar > 0 || x.metric != 0 {
        var scale = 1.0;
        if x.metric != 0 {
            let part = face_aspect(es, face, x.metric);
            if part > 0.0 { scale = max(x.aspect / part, 1.0e-6); }
        }
        // The optical size is that of the letters as they end up.
        let first = if f.base >= 0 { es.faces[f.base].upem } else { f.upem };
        let size = x.size * scale * first / f.upem;
        let n = if f.fvar > 0 { axis_count(es, f.fvar) } else { 0 };
        let at = es.var_coords.len;
        var moved = false;
        var any = false;
        for i in n {
            let was = if f.at_axes >= 0 { es.var_coords[f.at_axes + i] } else { 0.0 };
            var z = was;
            let tag = axis_tag(es, f.fvar, i);
            let v, ok = axis_said(es, x.settings, tag);
            if ok { z = axis_place(es, f, i, v); }
            else if tag == 0x6f70737a && size > 0.0 && !f.opsz_said { z = axis_place(es, f, i, size); }
            if z != was { any = true; }
            if z != 0.0 { moved = true; }
            es.var_coords.push(z);
        }
        if any && axes_warp(es, f, at) { moved = true; }
        if any || scale != 1.0 {
            if f.base < 0 { f.base = face; }
            if any { f.at_axes = if moved { at } else { -1 }; }
            f.upem /= scale;
            f.avg *= scale;
            f.span *= scale;
            es.faces.push(f);
            id = es.faces.len - 1;
        } else { es.var_coords.resize(at); }
    }
    es.axis_faces.insert(key, id);
    return id;
}
fn axis_ask(es: Es&, x: AxisAsk) -> i64 {
    for a, i in es.axis_asks { if a.settings == x.settings && a.size == x.size && a.metric == x.metric && a.aspect == x.aspect { return i; } }
    es.axis_asks.push(x);
    return es.axis_asks.len - 1;
}
// The metrics font-size-adjust goes by, as a part of an em.
const FM_EX: i64 = 1;
const FM_CAP: i64 = 2;
const FM_CH: i64 = 3;
const FM_IC: i64 = 4;
const FM_IC_TALL: i64 = 5;
fn face_aspect(es: Es&, face: i64, metric: i64) -> f64 {
    if metric == FM_CH { return glyph_adv(es, face, face_gid(es, face, 48), -1); }
    if metric == FM_IC { let g = face_gid(es, face, 0x6C34); return if g != 0 { glyph_adv(es, face, g, -1) } else { 1.0 }; }
    let f = es.faces[face];
    if f.upem <= 0.0 { return 0.0; }
    if metric == FM_CAP { return f.cap / f.upem; }
    if metric == FM_IC_TALL { return if face_gid(es, face, 0x6C34) != 0 { (f.asc + f.desc) / f.upem } else { 1.0 }; }
    return f.xh / f.upem;
}
// An avar table of the second version moves axes by where the others are.
fn axes_warp(es: Es&, f: const Face&, at: i64) -> bool {
    if f.avar <= 0 || fu16(es, f.avar) != 2 { return false; }
    let n = min(fu16(es, f.avar + 6), es.var_coords.len - at);
    var p = f.avar + 8;
    for _k in fu16(es, f.avar + 6) { p += 2 + fu16(es, p) * 4; }
    let map = fu32(es, p);
    let store = fu32(es, p + 4);
    if store <= 0 { return false; }
    let to = es.var_coords.len;
    for i in n {
        var outer: i64 = 0;
        var inner = i;
        if map > 0 { let o, k = var_index(es, f.avar + map, i); outer = o; inner = k; }
        let z = es.var_coords[at + i] + r0(store_delta(es, f.avar + store, outer, inner, at)) / 16384.0;
        es.var_coords.push(max(-1.0, min(1.0, z)));
    }
    var moved = false;
    for i in n { let z = es.var_coords[to + i]; es.var_coords[at + i] = z; if z != 0.0 { moved = true; } }
    es.var_coords.resize(to);
    return moved;
}
// Entry k of a table that says where in a store its values are.
fn var_index(es: const Es&, m: i64, k: i64) -> i64, i64 {
    let ef = fu8(es, m + 1);
    var n = fu16(es, m + 2);
    var at = m + 4;
    if fu8(es, m) == 1 { n = fu32(es, m + 2); at = m + 6; }
    if n == 0 { return 0xFFFF, 0xFFFF; }
    let i = min(k, n - 1);
    let size = ((ef >> 4) & 3) + 1;
    var v: i64 = 0;
    for j in size { v = v * 256 + fu8(es, at + i * size + j); }
    let bits = (ef & 15) + 1;
    return v >> bits, v & ((1 << bits) - 1);
}
fn fixed(es: const Es&, at: i64) -> f64 { return (fi16(es, at) as f64) + (fu16(es, at + 2) as f64) / 65536.0; }
fn f2d14(es: const Es&, at: i64) -> f64 { return (fi16(es, at) as f64) / 16384.0; }
fn axis_count(es: const Es&, fvar: i64) -> i64 { return min(fu16(es, fvar + 8), 64); }
fn axis_at(es: const Es&, fvar: i64, i: i64) -> i64 { return fvar + fu16(es, fvar + 4) + i * fu16(es, fvar + 10); }
fn axis_tag(es: const Es&, fvar: i64, i: i64) -> i64 { return fu32(es, axis_at(es, fvar, i)); }
// The least and most an axis goes to.
fn axis_range(es: const Es&, fvar: i64, tag: i64) -> f64, f64, bool {
    for i in axis_count(es, fvar) {
        if axis_tag(es, fvar, i) != tag { continue; }
        let e = axis_at(es, fvar, i);
        return fixed(es, e + 4), fixed(es, e + 12), true;
    }
    return 0.0, 0.0, false;
}
// What font-variation-settings says of an axis. The last mention counts.
fn axis_said(es: const Es&, settings: i64, tag: i64) -> f64, bool {
    if settings < 0 { return 0.0, false; }
    let s = es.strs[settings];
    var v = 0.0;
    var found = false;
    var i: i64 = 0;
    while i + 5 < s.len {
        let q = es.units[s.start + i] as i64;
        if (q != '"' && q != '\'') || es.units[s.start + i + 5] as i64 != q { i += 1; continue; }
        var code: i64 = 0;
        for k in 4 { code = code * 256 + (es.units[s.start + i + 1 + k] as i64); }
        i += 6;
        while i < s.len && is_css_space(es.units[s.start + i] as i64) { i += 1; }
        var text: u8[>..] = [];
        while i < s.len && es.units[s.start + i] != ',' as u16 && text.len < 40 { text.push(((es.units[s.start + i] as i64) & 127) as! u8); i += 1; }
        if code == tag { v = read_decimal(text[..]); found = true; }
    }
    return v, found;
}
fn read_decimal(t: const u8[:]) -> f64 {
    var i: i64 = 0;
    var sign = 1.0;
    if i < t.len && (t[i] == '-' || t[i] == '+') { if t[i] == '-' { sign = -1.0; } i += 1; }
    var v = 0.0;
    var unit = 0.0;
    while i < t.len {
        let c = t[i] as i64;
        if c == '.' && unit == 0.0 { unit = 1.0; }
        else if c >= '0' && c <= '9' { v = v * 10.0 + ((c - '0') as f64); unit *= 10.0; }
        else { break; }
        i += 1;
    }
    v = sign * v / max(unit, 1.0);
    if i + 1 < t.len && (t[i] | 32) == 'e' {
        var down = false;
        i += 1;
        if t[i] == '-' || t[i] == '+' { down = t[i] == '-'; i += 1; }
        var n: i64 = 0;
        while i < t.len && t[i] >= '0' && t[i] <= '9' && n < 40 { n = n * 10 + (t[i] - '0') as i64; i += 1; }
        for _k in n { v = if down { v / 10.0 } else { v * 10.0 }; }
    }
    return v;
}
fn axis_of(es: const Es&, f: const Face&, a: i64) -> f64 { return if f.at_axes >= 0 && a < axis_count(es, f.fvar) { es.var_coords[f.at_axes + a] } else { 0.0 }; }
// Where a value is between the least and most axis i goes to: -1 to 1.
fn axis_place(es: const Es&, f: const Face&, i: i64, w: f64) -> f64 {
    let e = axis_at(es, f.fvar, i);
    let lo = fixed(es, e + 4);
    let mid = fixed(es, e + 8);
    let hi = fixed(es, e + 12);
    let x = max(lo, min(hi, w));
    var z = 0.0;
    if x < mid && mid > lo { z = (x - mid) / (mid - lo); } else if x > mid && hi > mid { z = (x - mid) / (hi - mid); }
    if f.avar > 0 && i < fu16(es, f.avar + 6) {
        var p = f.avar + 8;
        for _k in i { p += 2 + fu16(es, p) * 4; }
        let n = fu16(es, p);
        for k in 1..max(n, 1) {
            let x0 = f2d14(es, p + 2 + (k - 1) * 4); let x1 = f2d14(es, p + 2 + k * 4);
            if z < x0 || z > x1 || x1 <= x0 { continue; }
            let y0 = f2d14(es, p + 4 + (k - 1) * 4); let y1 = f2d14(es, p + 4 + k * 4);
            z = y0 + (y1 - y0) * (z - x0) / (x1 - x0);
            break;
        }
    }
    return z;
}
// How much of what's meant for a place along an axis counts at another.
fn var_part(v: f64, lo: f64, peak: f64, hi: f64) -> f64 {
    if peak == 0.0 || v == peak { return 1.0; }
    if v <= lo || v >= hi { return 0.0; }
    if v < peak { return (v - lo) / (peak - lo); }
    return (hi - v) / (hi - peak);
}
fn var_adv(es: Es&, face: i64, g: i64) -> f64 {
    let f = es.faces[face];
    if f.hvar <= 0 {
        if f.gvar <= 0 { return 0.0; }
        let n = glyph_points(es, face, g);
        if !glyph_vary(es, face, g, n, 0) { return 0.0; }
        return es.gv_x[n + 1] - es.gv_x[n];
    }
    let map = fu32(es, f.hvar + 8);
    var outer: i64 = 0;
    var inner = g;
    if map > 0 { let o, k = var_index(es, f.hvar + map, g); outer = o; inner = k; }
    return store_delta(es, f.hvar + fu32(es, f.hvar + 4), outer, inner, f.at_axes);
}
// A value of a store of variations, with the axes at es.var_coords[from..].
fn store_delta(es: const Es&, store: i64, outer: i64, inner: i64, from: i64) -> f64 {
    if from < 0 || outer >= fu16(es, store + 6) { return 0.0; }
    let data = store + fu32(es, store + 8 + outer * 4);
    let regions = store + fu32(es, store + 2);
    let axes = fu16(es, regions);
    let words0 = fu16(es, data + 2);
    let long = (words0 & 0x8000) != 0;
    let words = words0 & 0x7FFF;
    let count = fu16(es, data + 4);
    if inner >= fu16(es, data) { return 0.0; }
    let unit: i64 = if long { 2 } else { 1 };
    let row = words * unit * 2 + (count - words) * unit;
    var p = data + 6 + count * 2 + inner * row;
    var sum = 0.0;
    for k in count {
        var d = 0.0;
        if k < words {
            if long { d = ((fi16(es, p) * 65536) + fu16(es, p + 2)) as f64; p += 4; } else { d = fi16(es, p) as f64; p += 2; }
        }
        else if long { d = fi16(es, p) as f64; p += 2; }
        else { d = fi8(es, p) as f64; p += 1; }
        if d == 0.0 { continue; }
        let r = regions + 4 + fu16(es, data + 6 + k * 2) * axes * 6;
        var part = 1.0;
        for a in axes {
            let v = if a < 64 && from + a < es.var_coords.len { es.var_coords[from + a] } else { 0.0 };
            part *= var_part(v, f2d14(es, r + a * 6), f2d14(es, r + a * 6 + 2), f2d14(es, r + a * 6 + 4));
        }
        sum += d * part;
    }
    return sum;
}
// How many points a glyph has, or parts.
fn glyph_points(es: const Es&, face: i64, g: i64) -> i64 {
    let at = glyph_at(es, face, g);
    if at < 0 { return 0; }
    let nc = fi16(es, at);
    if nc > 0 { return fu16(es, at + 10 + (nc - 1) * 2) + 1; }
    if nc == 0 { return 0; }
    var p = at + 10;
    var n: i64 = 0;
    loop {
        let fl = fu16(es, p);
        n += 1;
        p += if (fl & 1) != 0 { 8 } else { 6 };
        if (fl & 8) != 0 { p += 2; } else if (fl & 64) != 0 { p += 4; } else if (fl & 128) != 0 { p += 8; }
        if (fl & 32) == 0 || n > 200 { break; }
    }
    return n;
}
fn glyph_at(es: const Es&, face: i64, g: i64) -> i64 {
    let f = es.faces[face];
    if g >= f.nglyphs { return -1; }
    var o0: i64 = 0;
    var o1: i64 = 0;
    if f.long_loca { o0 = fu32(es, f.loca + g * 4); o1 = fu32(es, f.loca + g * 4 + 4); }
    else { o0 = fu16(es, f.loca + g * 2) * 2; o1 = fu16(es, f.loca + g * 2 + 2) * 2; }
    if o1 <= o0 { return -1; }
    return f.glyf + o0;
}
// How far the weight a face is at moves each of a glyph's n points and the
// four after those that hold its edges: es.gv_x and es.gv_y. `ends`, where its
// contours' last points are told, has points left unsaid go with those beside
// them, as es.gl_x and es.gl_y have them.
fn glyph_vary(es: Es&, face: i64, g: i64, n: i64, ends: i64) -> bool {
    let f = es.faces[face];
    let np = n + 4;
    es.gv_x.clear(); es.gv_y.clear();
    es.gv_x.resize(np, 0.0); es.gv_y.resize(np, 0.0);
    let t = f.gvar;
    if t <= 0 || g >= fu16(es, t + 12) { return false; }
    let axes = fu16(es, t + 4);
    if f.fvar <= 0 || axes != fu16(es, f.fvar + 8) { return false; }
    let shared = t + fu32(es, t + 8);
    let long = (fu16(es, t + 14) & 1) != 0;
    let base = t + fu32(es, t + 16);
    var o0: i64 = 0;
    var o1: i64 = 0;
    if long { o0 = fu32(es, t + 20 + g * 4); o1 = fu32(es, t + 24 + g * 4); } else { o0 = fu16(es, t + 20 + g * 2) * 2; o1 = fu16(es, t + 22 + g * 2) * 2; }
    if o1 <= o0 { return false; }
    let d = base + o0;
    let count = fu16(es, d);
    var data = d + fu16(es, d + 2);
    var h = d + 4;
    var common: i64[>..] = [];
    var all = true;   // the points in common are all of them
    if (count & 0x8000) != 0 { let to, whole = var_points(es, data, common); data = to; all = whole; }
    var own: i64[>..] = [];
    var dx: f64[>..] = [];
    var dy: f64[>..] = [];
    for k in count & 0xFFF {
        let size = fu16(es, h);
        let ti = fu16(es, h + 2);
        h += 4;
        var peak = shared + (ti & 0xFFF) * axes * 2;
        if (ti & 0x8000) != 0 { peak = h; h += axes * 2; }
        let between = (ti & 0x4000) != 0;
        let mid = h;
        if between { h += axes * 4; }
        var part = 1.0;
        for a in axes {
            let pk = f2d14(es, peak + a * 2);
            let v = axis_of(es, f, a);
            var lo = min(pk, 0.0);
            var hi = max(pk, 0.0);
            if between { lo = f2d14(es, mid + a * 2); hi = f2d14(es, mid + axes * 2 + a * 2); }
            part *= var_part(v, lo, pk, hi);
        }
        let next = data + size;
        if part != 0.0 {
            var p = data;
            var every = all;
            own.clear();
            if (ti & 0x2000) != 0 { let to, whole = var_points(es, p, own); p = to; every = whole; }
            else { for x in common { own.push(x); } }
            let m = if every { np } else { own.len };
            dx.clear(); dy.clear();
            p = var_deltas(es, p, m, dx);
            p = var_deltas(es, p, m, dy);
            if every { for i in np { es.gv_x[i] += dx[i] * part; es.gv_y[i] += dy[i] * part; } }
            else { vary_some(es, own, dx, dy, part, n, ends); }
        }
        data = next;
    }
    return true;
}
// Some points' moves, and what they come to for the rest.
fn vary_some(es: Es&, own: const i64[:], dx: const f64[:], dy: const f64[:], part: f64, n: i64, ends: i64) {
    let np = n + 4;
    es.gv_t.clear();
    es.gv_t.resize(np * 3, 0.0);   // whether it's told, and how far
    for i in own.len {
        let p = own[i];
        if p >= np { continue; }
        es.gv_t[p * 3] = 1.0; es.gv_t[p * 3 + 1] = dx[i]; es.gv_t[p * 3 + 2] = dy[i];
    }
    if ends > 0 {
        var s: i64 = 0;
        var c: i64 = 0;
        while s < n {
            let e = fu16(es, ends + c * 2);
            c += 1;
            if e < s || e >= n { break; }
            var first: i64 = -1;
            for i in s..(e + 1) { if es.gv_t[i * 3] == 1.0 { first = i; break; } }
            if first >= 0 {
                var a = first;
                var i = first;
                loop {
                    // the next that's told, around the contour
                    var z = if a == e { s } else { a + 1 };
                    while es.gv_t[z * 3] != 1.0 { z = if z == e { s } else { z + 1 }; }
                    i = if a == e { s } else { a + 1 };
                    while i != z {
                        let mx = vary_between(es.gl_x[i], es.gl_x[a], es.gl_x[z], es.gv_t[a * 3 + 1], es.gv_t[z * 3 + 1]);
                        let my = vary_between(es.gl_y[i], es.gl_y[a], es.gl_y[z], es.gv_t[a * 3 + 2], es.gv_t[z * 3 + 2]);
                        es.gv_t[i * 3 + 1] = mx; es.gv_t[i * 3 + 2] = my;
                        i = if i == e { s } else { i + 1 };
                    }
                    a = z;
                    if a == first { break; }
                }
            }
            s = e + 1;
        }
    }
    for i in np { es.gv_x[i] += es.gv_t[i * 3 + 1] * part; es.gv_y[i] += es.gv_t[i * 3 + 2] * part; }
}
fn vary_between(x: f64, a: f64, z: f64, da: f64, dz: f64) -> f64 {
    if a == z { if da == dz { return da; } return 0.0; }
    var lo = a; var hi = z; var dl = da; var dh = dz;
    if a > z { lo = z; hi = a; dl = dz; dh = da; }
    if x <= lo { return dl; }
    if x >= hi { return dh; }
    return dl + (dh - dl) * (x - lo) / (hi - lo);
}
// The points told at `at`; false with where they end when it's all of them.
fn var_points(es: Es&, at: i64, out: i64[>..]&) -> i64, bool {
    var p = at;
    var n = fu8(es, p);
    p += 1;
    if n == 0 { return p, true; }
    if n >= 128 { n = (n & 127) * 256 + fu8(es, p); p += 1; }
    var v: i64 = 0;
    while out.len < n && p < es.fdata.len {
        let c = fu8(es, p);
        p += 1;
        for i in (c & 127) + 1 {
            if (c & 128) != 0 { v += fu16(es, p); p += 2; } else { v += fu8(es, p); p += 1; }
            if out.len < n { out.push(v); }
        }
    }
    return p, false;
}
fn var_deltas(es: Es&, at: i64, n: i64, out: f64[>..]&) -> i64 {
    var p = at;
    while out.len < n && p < es.fdata.len {
        let c = fu8(es, p);
        p += 1;
        for i in (c & 63) + 1 {
            var v = 0.0;
            if (c & 128) == 0 { if (c & 64) != 0 { v = fi16(es, p) as f64; p += 2; } else { v = fi8(es, p) as f64; p += 1; } }
            if out.len < n { out.push(v); }
        }
    }
    while out.len < n { out.push(0.0); }
    return p;
}
