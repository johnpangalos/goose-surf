// Liang hyphenation. The read-only pattern tables need no per-page trie.
import ks_layout;
import ks_hyphen_tables;

struct Hyphens { lang: i64 = 0, shortest: i64 = 5, left: i64 = 2, right: i64 = 2 }

fn hyphen_options(es: Es&, b: i64, st: i64) -> Hyphens {
    var opt = Hyphens {};
    var box = b;
    while box >= 0 && es.boxes[box].node < 0 { box = es.boxes[box].parent; }
    if box < 0 { return opt; }
    let lang = element_lang(es, es.boxes[box].node);
    if lang < 0 { return opt; }
    if lang_matches(es, lang, atom(es, "en")) { opt.lang = 1; }
    else if lang_matches(es, lang, atom(es, "de")) { opt.lang = 2; }
    else { return opt; }
    let v = sv(es, st, X_HYPHENATE_LIMIT_CHARS);
    if v.k == CV_STR {
        let q = es.strs[v.s];
        let m = es.vt.len;
        css_tokens(es, q.start, q.start + q.len);
        for i in es.vt.len - m {
            let t = es.vt[m + i];
            if t.t != VT_NUM { continue; }
            let limit = min(t.a, 1.0e9) as i64;
            if i == 0 { opt.shortest = limit; }
            else if i == 1 { opt.left = limit; if es.vt.len == m + 2 { opt.right = limit; } }
            else { opt.right = limit; }
        }
        es.vt.resize(m);
    }
    return opt;
}

// The index uses 0 for a word boundary, then a-z and the German table's
// additional letters. In the byte strings those last letters use A-P.
fn hyphen_letter(u: i64, lang: i64) -> i64 {
    let c = lower_unit(u);
    if c >= 'a' && c <= 'z' { return c; }
    if lang == 2 && c > 127 {
        for j in HYPH_EXTRA.len { if c == HYPH_EXTRA[j] { return 'A' + j; } }
    }
    return 0;
}
fn hyphen_index(c: i64) -> i64 {
    if c == '.' { return 0; }
    if c >= 'a' { return c - 'a' + 1; }
    return c - 'A' + 27;
}

// Match only patterns starting with the next two letters. The largest
// overlapping digit wins at each boundary, with odd weights allowing a break.
fn hyphen_weights(word: const u8[:], weights: u8[:], patterns: const u8[:], index: const i32[:], stride: i64) {
    for k in word.len - 1 {
        let slot = hyphen_index(word[k] as i64) * stride + hyphen_index(word[k + 1] as i64);
        var p = index[slot] as i64;
        let end = index[slot + 1] as i64;
        while p < end {
            let start = p;
            var at = k;
            while patterns[p] != ' ' {
                let c = patterns[p];
                if c < '0' || c > '9' {
                    if at == word.len || c != word[at] { break; }
                    at += 1;
                }
                p += 1;
            }
            if patterns[p] == ' ' {
                at = k;
                for i in start..p {
                    let c = patterns[i] as i64;
                    if is_digit_unit(c) { weights[at] = max(weights[at] as i64, c - '0') as u8; }
                    else { at += 1; }
                }
            } else { while patterns[p] != ' ' { p += 1; } }
            p += 1;
        }
    }
}

// Return offsets within this run. Keep surrounding punctuation on its
// original side of the word and leave all DOM offsets unchanged.
fn hyphen_points(text: const u16[:], opt: Hyphens, points: i64[>..]&) {
    var pos = 0;
    var word: u8[>..] = [];
    var weights: u8[>..] = [];
    while pos < text.len {
        if hyphen_letter(text[pos] as i64, opt.lang) == 0 { pos += 1; continue; }
        let start = pos;
        while pos < text.len && hyphen_letter(text[pos] as i64, opt.lang) != 0 { pos += 1; }
        let n = pos - start;
        if n < opt.shortest || n < opt.left + opt.right { continue; }
        word.resize(n + 2, '.');
        for i in n { word[1 + i] = hyphen_letter(text[start + i] as i64, opt.lang) as u8; }
        word[n + 1] = '.';
        weights.resize(0);
        weights.resize(n + 3, 0);
        if opt.lang == 1 { hyphen_weights(word[..], weights[..], HYPH_EN, HYPH_EN_INDEX[..], 27); }
        else { hyphen_weights(word[..], weights[..], HYPH_DE, HYPH_DE_INDEX[..], 43); }
        for i in opt.left..n - opt.right + 1 {
            if weights[i + 1] & 1 != 0 { points.push(start + i); }
        }
    }
}

// Append the string drawn at a soft hyphen using the style at U+00AD.
fn append_hyphen(es: Es&, st: i64, face: i64, orient: i64, reverse: bool) -> f64 {
    let v = sv(es, st, X_HYPHENATE_CHARACTER);
    let at = es.ltext.len;
    if v.k == CV_STR {
        let q = es.strs[v.s];
        var sp = SelP { pos: q.start, end: q.start + q.len };
        let text = es.strs[sp_string(es, sp)];
        if reverse {
            var end = text.start + text.len;
            while end > text.start {
                var j = end - 1;
                while j > text.start && (bidi_class(es.units[j] as i64) == BT_NSM || es.units[j] >= 0xDC00 && es.units[j] < 0xE000) { j -= 1; }
                for k in j..end { es.ltext.push(es.units[k]); }
                end = j;
            }
        } else { for j in text.len { es.ltext.push(es.units[text.start + j]); } }
    } else {
        face_load(es, face);
        if face_gid(es, face, 0x2010) != 0 { es.ltext.push(0x2010); }
        else { es.ltext.push('-'); }
    }
    return line_width(es, orient, face, s_fs(es, st), s_len(es, st, X_LETTER_SPACING, 0.0), at, es.ltext.len - at);
}

// m records the extra width of a break. Only a selected break gets ink.
fn hyphen_item(es: Es&, box: i64, pos: i64, offset: i64, consumed: i64) {
    let st = es.boxes[box].st;
    let orient = if es.axis_box >= 0 && !es.axis_sideways { text_orientation(es, st) } else { -1 };
    let mark = es.ltext.len;
    let w = append_hyphen(es, st, style_face(es, st), orient, false);
    es.ltext.resize(mark);
    if consumed == 0 { es.ltext.push(0xAD); }
    es.items.push(LItem { k: IT_WORD, box: box, s: pos, n: 1, d0: offset, dn: consumed, m: w, brk: true, hyphen: true });
}

fn hyphen_part(es: Es&, it: LItem, from: i64, to: i64) {
    if to <= from { return; }
    var piece = it;
    let st = es.boxes[it.box].st;
    let orient = if es.axis_box >= 0 && !es.axis_sideways { text_orientation(es, st) } else { -1 };
    piece.s += from;
    piece.d0 += from;
    piece.n = to - from;
    piece.dn = piece.n;
    piece.w = line_width(es, orient, style_face(es, st), s_fs(es, st), s_len(es, st, X_LETTER_SPACING, 0.0), piece.s, piece.n);
    piece.brk = to == it.n && it.brk;
    es.items.push(piece);
}

// An inline edge or positioned child doesn't end a word. Collect its
// letters once, then map each opportunity back to the original text box.
// A word with discretionary hyphens already has its author-supplied breaks.
fn hyphenate_items(es: Es&, mark: i64) {
    let end = es.items.len;
    var start = mark;
    var copy = mark;
    var word: u16[>..] = [];
    var points: i64[>..] = [];
    var skip = false;
    var box: i64 = -1;
    var opt = Hyphens {};
    for i in mark..end + 1 {
        if i < end {
            let it = es.items[i];
            if it.k == IT_OPEN || it.k == IT_CLOSE || it.k == IT_ABS { continue; }
            if it.k == IT_WORD {
                let st = es.boxes[it.box].st;
                if it.hyphen || !it.wrap || s_kw(es, st, X_HYPHENS) != W_AUTO || s_kw(es, st, X_WORD_BREAK) == W_BREAK_ALL { skip = true; }
                if !skip && word.len == 0 && box != it.box {
                    box = it.box;
                    opt = hyphen_options(es, box, st);
                }
                if !skip { word.append(es.ltext[it.s..it.s + it.n]); }
                if !it.brk || it.hyphen { continue; }
            }
        }
        if !skip && opt.lang != 0 && word.len >= opt.shortest {
            points.resize(0);
            hyphen_points(word[..], opt, points);
            if points.len > 0 {
                var off = 0;
                var k = 0;
                for j in start..min(end, i + 1) {
                    let it = es.items[j];
                    if it.k != IT_WORD { continue; }
                    if points[k] <= off + it.n {
                        for a in copy..j { es.items.push(es.items[a]); }
                        var prev = 0;
                        while k < points.len && points[k] <= off + it.n {
                            let at = points[k] - off;
                            hyphen_part(es, it, prev, at);
                            hyphen_item(es, it.box, es.ltext.len, it.d0 + at, 0);
                            prev = at;
                            k += 1;
                        }
                        hyphen_part(es, it, prev, it.n);
                        copy = j + 1;
                        if k == points.len { break; }
                    }
                    off += it.n;
                }
            }
        }
        start = i + 1;
        word.resize(0);
        skip = false;
    }
    if copy > mark {
        for j in copy..end { es.items.push(es.items[j]); }
        let count = es.items.len - end;
        for i in count { es.items[mark + i] = es.items[end + i]; }
        es.items.resize(mark + count);
    }
}

// A styled U+00AD can split the text into separate boxes. Restore the
// joining forms on either side while keeping each box's own font.
fn join_hyphen_edges(es: Es&, first: i64, point: i64, next: i64) {
    var prev = point - 1;
    while prev >= first && (es.items[prev].k == IT_CLOSE || es.items[prev].k == IT_OPEN) { prev -= 1; }
    if prev < first { return; }
    let a = es.items[prev];
    let b = es.items[next];
    if a.k != IT_WORD || b.k != IT_WORD || a.n == 0 || b.n == 0 || a.box == b.box { return; }
    let left = es.boxes[a.box].txt;
    let right = es.boxes[b.box].txt;
    if left < 0 || right < 0 || a.dn == 0 || b.dn == 0 { return; }
    let x = es.strs[left];
    let y = es.strs[right];
    if a.d0 + a.dn > x.len || b.d0 >= y.len { return; }
    let fl, cl = arab_forms(es.units[x.start + a.d0 + a.dn - 1] as i64);
    let fr, cr = arab_forms(es.units[y.start + b.d0] as i64);
    if cl != 4 || cr < 2 { return; }
    if fl > 0 { join_hyphen_edge(es, prev, a.s + a.n - 1, fl, cl, 2); }
    if fr > 0 { join_hyphen_edge(es, next, b.s, fr, cr, 1); }
}
fn join_hyphen_edge(es: Es&, j: i64, at: i64, base: i64, count: i64, side: i64) {
    let c = es.ltext[at] as i64;
    if c < base || c >= base + count { return; }
    let form = base + ((c - base) | side);
    let it = es.items[j];
    let st = es.boxes[it.box].st;
    let face = style_face(es, st);
    if face_gid(es, face_for(es, face, form), form) == 0 { return; }
    es.ltext[at] = form as u16;
    let orient = if es.axis_box >= 0 && !es.axis_sideways { text_orientation(es, st) } else { -1 };
    let width = line_width(es, orient, face, s_fs(es, st), s_len(es, st, X_LETTER_SPACING, 0.0), it.s, it.n);
    es.items[j].w = width;
}
