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
    if f.wght != 0.0 { return (a + r0(var_adv(es, face, g))) / f.upem; }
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
fn find_lookups(es: Es&, tab: i64, tags: const u8[:], want: i64, far: i64) {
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
    for i in fu16(es, sys + 4) {
        let e = feats + 2 + fu16(es, sys + 6 + i * 2) * 6;
        var hit = false;
        for k in tags.len / 4 {
            var same = true;
            for j in 4 { if fu8(es, e + j) != (tags[k * 4 + j] as i64) { same = false; } }
            if same { hit = true; }
        }
        if !hit { continue; }
        let f = feats + fu16(es, e + 4);
        for j in fu16(es, f + 2) { uses.push(fu16(es, f + 4 + j * 2)); }
    }
    // in the order they're in, each once
    for k in fu16(es, list) {
        var used = false;
        for u in uses { if u == k { used = true; } }
        if !used { continue; }
        let at = list + fu16(es, list + 2 + k * 2);
        let kind = fu16(es, at);
        if kind == far && fu16(es, at + 4) > 0 && fu16(es, at + fu16(es, at + 6) + 2) == want || kind == want { es.looks.push(at); }
    }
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
    var f = es.faces[face];
    let w = max(lo, min(hi, weight));
    var z = 0.0;
    if f.fvar > 0 { z = var_place(es, face, w); }
    // CSS descriptors order matching, but a static face can already be
    // physically bold even when its @font-face omits a weight descriptor.
    let bold = synthesis & 1 != 0 && weight >= 600.0 && hi < 600.0 && !(f.fvar <= 0 && f.intrinsic_bold);
    let slant = synthesis & 2 != 0 && italic && !leans;
    if z == 0.0 && !bold && !slant { return face; }
    let key = ((face << 24) | (((z + 2.0) * 16384.0) as! i64) << 2) | (bold as i64 * 2) | (slant as i64);
    let hit = es.insts.get(key);
    if hit { return hit; }
    f.wght = z;
    f.bold = bold;
    f.slant = slant;
    if f.base < 0 { f.base = face; }
    es.faces.push(f);
    es.insts.insert(key, es.faces.len - 1);
    return es.faces.len - 1;
}
fn fixed(es: const Es&, at: i64) -> f64 { return (fi16(es, at) as f64) + (fu16(es, at + 2) as f64) / 65536.0; }
fn f2d14(es: const Es&, at: i64) -> f64 { return (fi16(es, at) as f64) / 16384.0; }
// Where a weight is between the least and most a font goes to: -1 to 1.
fn var_place(es: Es&, face: i64, w: f64) -> f64 {
    let at = es.faces[face].fvar;
    let axes = at + fu16(es, at + 4);
    let size = fu16(es, at + 10);
    for i in fu16(es, at + 8) {
        let e = axes + i * size;
        if fu32(es, e) != 0x77676874 { continue; }
        es.faces[face].axis = i;
        let lo = fixed(es, e + 4);
        let mid = fixed(es, e + 8);
        let hi = fixed(es, e + 12);
        let x = max(lo, min(hi, w));
        var z = 0.0;
        if x < mid && mid > lo { z = (x - mid) / (mid - lo); } else if x > mid && hi > mid { z = (x - mid) / (hi - mid); }
        let av = es.faces[face].avar;
        if av > 0 && i < fu16(es, av + 6) {
            var p = av + 8;
            for k in i { p += 2 + fu16(es, p) * 4; }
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
    return 0.0;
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
    let store = f.hvar + fu32(es, f.hvar + 4);
    let map = fu32(es, f.hvar + 8);
    var outer: i64 = 0;
    var inner = g;
    if map > 0 {
        let m = f.hvar + map;
        let ef = fu8(es, m + 1);
        var n = fu16(es, m + 2);
        var at = m + 4;
        if fu8(es, m) == 1 { n = fu32(es, m + 2); at = m + 6; }
        if n == 0 { return 0.0; }
        let k = min(g, n - 1);
        let size = ((ef >> 4) & 3) + 1;
        var v: i64 = 0;
        for j in size { v = v * 256 + fu8(es, at + k * size + j); }
        let bits = (ef & 15) + 1;
        outer = v >> bits;
        inner = v & ((1 << bits) - 1);
    }
    if outer >= fu16(es, store + 6) { return 0.0; }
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
        for a in axes { part *= var_part(if a == f.axis { f.wght } else { 0.0 }, f2d14(es, r + a * 6), f2d14(es, r + a * 6 + 2), f2d14(es, r + a * 6 + 4)); }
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
            let v = if a == f.axis { f.wght } else { 0.0 };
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
