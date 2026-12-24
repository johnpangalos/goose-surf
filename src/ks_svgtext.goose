// Text in drawings: every letter has a place of its own.
import ks_svg;
import ks_letters;
import ks_textcase;

fn svg_is_text(es: Es&, n: i64) -> bool { return svg_is(es, n, "text") || svg_is(es, n, "tspan") || svg_is(es, n, "textPath"); }
// The <text> an element is in, or -1.
fn svg_text_of(es: Es&, n: i64) -> i64 {
    var t = n;
    while t >= 0 && es.nodes[t].ns == 1 && !svg_is(es, t, "text") { t = es.nodes[t].parent; }
    if t < 0 || es.nodes[t].ns != 1 || es.nodes[t].style < 0 { return -1; }
    return t;
}
fn svg_under(es: const Es&, n: i64, up: i64) -> bool {
    var p = n;
    while p >= 0 { if p == up { return true; } p = es.nodes[p].parent; }
    return false;
}
// The lengths an attribute lists, as es.slist.
fn svg_list(es: Es&, n: i64, name: const u8[:], base: f64) {
    es.slist.clear();
    if es.svg_motion.count > 0 && name != "rotate" {
        let slot = if name == "x" { 0 } else if name == "y" { 1 } else if name == "dx" { 2 } else { 3 };
        let list = svg_sampled_list(es, n, slot);
        if list >= 0 {
            for i in es.objs[list].el_len { es.slist.push(el_get(es, list, i).n); }
            return;
        }
    }
    let a = attr_get(es, n, atom(es, name));
    if a < 0 { return; }
    let s = es.strs[a];
    let mark = es.vt.len;
    let fs = if es.nodes[n].style >= 0 { fs_for(es, es.nodes[n].style) } else { 16.0 };
    css_tokens(es, s.start, s.start + s.len);
    for i in mark..es.vt.len {
        let t = es.vt[i];
        if t.t != VT_NUM && t.t != VT_DIM && t.t != VT_FUNC { continue; }
        let v = css_calc_tok(es, t, fs, base);
        es.slist.push(v);
    }
    es.vt.resize(mark);
}
// Adds the letters in n to es.schars, with what its attributes say of them.
recursive fn svg_chars(es: Es&, n: i64, path: i64, keep0: bool) {
    let st = es.nodes[n].style;
    let from = es.schars.len;
    var keep = keep0;
    let xs = attr_get(es, n, atom(es, "xml:space"));
    if xs >= 0 { keep = str_eq_ascii(es, xs, "preserve"); }
    let ws = s_kw(es, st, X_WHITE_SPACE);
    if ws == W_PRE || ws == W_PRE_WRAP || ws == W_BREAK_SPACES { keep = true; }
    let tt = s_kw(es, st, X_TEXT_TRANSFORM);
    let caps = caps_of(es, st);
    var c = es.nodes[n].first;
    while c >= 0 {
        if es.nodes[c].kind == NK_ELEMENT {
            let cs = es.nodes[c].style;
            let on_path = svg_is(es, c, "textPath");
            if cs >= 0 && s_kw(es, cs, X_DISPLAY) != W_NONE && (on_path || svg_is(es, c, "tspan") || svg_is(es, c, "a")) { svg_chars(es, c, if on_path { c } else { path }, keep); }
        }
        else if is_text(es.nodes[c].kind) && es.nodes[c].data >= 0 {
            let s = es.strs[es.nodes[c].data];
            var i: i64 = 0;
            while i < s.len {
                let off = i;
                var u = es.units[s.start + i] as i64;
                if u >= 0xD800 && u < 0xDC00 && i + 1 < s.len { u = ((u - 0xD800) << 10) + ((es.units[s.start + i + 1] as i64) - 0xDC00) + 0x10000; i += 1; }
                i += 1;
                if u == 9 || u == 10 || u == 13 { u = 32; }
                if u == 32 && !keep { if es.svg_sp { continue; } es.svg_sp = true; } else { es.svg_sp = false; }
                // A mapping to several characters gives the rest no text of their own.
                var more: i64 = -1;
                if tt == W_UPPERCASE || tt == W_LOWERCASE || tt == W_CAPITALIZE {
                    var p1: i64 = -1;
                    var p2: i64 = -1;
                    if off > 0 { p1, p2 = case_before(es, s.start, off); }
                    else if es.schars.len > 0 { p1 = es.schars[es.schars.len - 1].u; }
                    let _took = text_case(es, tt, case_lang(es, n), s.start, s.len, off, p1, p2);
                    if es.case_out.len == 1 { u = es.case_out[0] as i64; }
                    else if u < 0x10000 && es.case_out.len > 1 { u = es.case_out[0] as i64; more = 1; }
                }
                var own: i64 = st;
                if caps > 0 {
                    let small = caps_small(es, st, u, false);
                    if caps == 2 || small == (caps == 1) { own = caps_style(es, st); }
                    if small && u < 0x10000 { u = upper_unit(u); }
                }
                es.schars.push(SChar { u: u, node: c, off: off, units: i - off, el: n, st: own, path: path, keep: keep });
                if more > 0 {
                    for k in more..es.case_out.len { es.schars.push(SChar { u: es.case_out[k] as i64, node: c, off: off, units: 0, el: n, st: own, path: path, keep: keep }); }
                }
            }
        }
        c = es.nodes[c].next;
    }
    let end = es.schars.len;
    if from == end || svg_is(es, n, "a") { return; }
    if !svg_is(es, n, "textPath") {
        // what those inside say counts for more
        svg_list(es, n, "x", es.svg_w);
        for v, i in es.slist { if from + i < end && es.schars[from + i].x == UNSET { es.schars[from + i].x = v; } }
        svg_list(es, n, "y", es.svg_h);
        for v, i in es.slist { if from + i < end && es.schars[from + i].y == UNSET { es.schars[from + i].y = v; } }
        svg_list(es, n, "dx", es.svg_w);
        for v, i in es.slist { if from + i < end && es.schars[from + i].dx == UNSET { es.schars[from + i].dx = v; } }
        svg_list(es, n, "dy", es.svg_h);
        for v, i in es.slist { if from + i < end && es.schars[from + i].dy == UNSET { es.schars[from + i].dy = v; } }
        svg_list(es, n, "rotate", 0.0);
        if es.slist.len > 0 { for i in from..end { if es.schars[i].turn == UNSET { let v = es.slist[min(i - from, es.slist.len - 1)]; es.schars[i].turn = v; } } }
    }
    if attr_get(es, n, atom(es, "textLength")) >= 0 { es.sspans.push(from); es.sspans.push(end); es.sspans.push(n); }
}
// Is the text at i the first of some that is put somewhere?
fn svg_starts(es: const Es&, i: i64) -> bool {
    if i == 0 { return true; }
    let c = es.schars[i];
    return c.path != es.schars[i - 1].path || c.path < 0 && (c.x != UNSET || c.y != UNSET);
}
// Puts the letters lo..hi in the order they're drawn in.
fn svg_bidi(es: Es&, lo: i64, hi: i64) {
    var any = s_kw(es, es.schars[lo].st, X_DIRECTION) == W_RTL;
    for i in lo..hi { if unit_is_bidi(min(es.schars[i].u, 0xFFFF)) { any = true; } }
    if !any { return; }
    let at = es.ltext.len;
    for i in lo..hi { let u = es.schars[i].u; es.ltext.push(if u > 0xFFFF { 0x41 as u16 } else { u as! u16 }); }
    let _r = bidi_text(es, at, hi - lo, s_kw(es, es.schars[lo].st, X_DIRECTION) == W_RTL, false);
    if es.bd_v.len == hi - lo {
        let first = es.schars[lo];
        for i in lo..hi { let x = es.schars[i]; es.schars.push(x); }
        let end = es.schars.len - (hi - lo);
        for i in hi - lo {
            var x = es.schars[end + es.bd_v[i]];
            if x.u <= 0xFFFF { x.u = es.ltext[at + i] as i64; }
            x.x = UNSET; x.y = UNSET;
            if i == 0 { x.x = first.x; x.y = first.y; }
            es.schars[lo + i] = x;
        }
        es.schars.resize(end, SChar {});
    }
    es.ltext.resize(at);
}
// How far under the named baseline the alphabetic one is.
fn svg_baseline_drop(es: Es&, st: i64, v: i64) -> f64 {
    if v < 0 { return 0.0; }
    let face = style_face(es, st);
    let size = s_fs(es, st);
    let asc = face_asc(es, face, size);
    let desc = face_desc(es, face, size);
    if str_holds(es, v, "middle") { return es.faces[face].xh * size / es.faces[face].upem / 2.0; }
    if str_holds(es, v, "central") { return (asc - desc) / 2.0; }
    if str_holds(es, v, "hanging") { return asc * 0.8; }
    if str_holds(es, v, "mathematical") { return asc * 0.5; }
    if str_holds(es, v, "before-edge") || str_eq_ascii(es, v, "text-top") { return asc; }
    if str_holds(es, v, "after-edge") || str_eq_ascii(es, v, "text-bottom") || str_holds(es, v, "ideographic") { return 0.0 - desc; }
    return 0.0;
}
// How far under where a text is put its letters' baseline is, and how much of
// that the positions of the letters don't count: what dominant-baseline says.
// The letters go by their own alignment-baseline, if they have one.
fn svg_baseline(es: Es&, el: i64, t: i64) -> f64, f64 {
    let st = es.nodes[el].style;
    let v, _w = kept_of(es, st, "dominant-baseline", "dominant-baseline", "dominant-baseline", true);
    let held = svg_baseline_drop(es, st, v);
    var d = held;
    let a, _aw = kept_of(es, st, "alignment-baseline", "alignment-baseline", "alignment-baseline", false);
    if a >= 0 && !str_holds(es, a, "auto") && !str_eq_ascii(es, a, "baseline") { d = svg_baseline_drop(es, st, a); }
    var p = el;
    while p >= 0 && p != t {
        let ps = es.nodes[p].style;
        if ps >= 0 {
            let b, _bw = kept_of(es, ps, "baseline-shift", "baseline-shift", "baseline-shift", false);
            if b >= 0 {
                let half = (face_asc(es, style_face(es, ps), s_fs(es, ps)) + face_desc(es, style_face(es, ps), s_fs(es, ps))) / 2.0;
                if str_holds(es, b, "super") { d -= half; }
                else if str_holds(es, b, "sub") { d += half; }
                else {
                    let s = es.strs[b];
                    let mark = es.vt.len;
                    css_tokens(es, s.start, s.start + s.len);
                    if es.vt.len > mark { let k = es.vt[mark]; if k.t == VT_NUM || k.t == VT_DIM || k.t == VT_FUNC { d -= css_calc_tok(es, k, s_fs(es, ps), line_height(es, ps)); } }
                    es.vt.resize(mark);
                }
            }
        }
        p = es.nodes[p].parent;
    }
    return d, held;
}
fn svg_collect_text(es: Es&, t: i64) -> i64 {
    es.schars.clear();
    es.sspans.clear();
    es.svg_sp = true;
    svg_chars(es, t, -1, false);
    var n = es.schars.len;
    if n > 0 && es.schars[n - 1].u == 32 && !es.schars[n - 1].keep { n -= 1; es.schars.resize(n, SChar {}); }
    return n;
}
// HTML layout treats an SVG subtree as one replaced box. Resolve its
// character ranges before document.fonts.ready, including text outlines
// used by a clipPath. The rest of SVG text layout can wait for paint.
fn svg_text_fonts(es: Es&, root: i64) {
    var n: i64 = es.nodes[root].first;
    while n >= 0 {
        let q = es.nodes[n];
        if q.kind == NK_ELEMENT && q.ns == 1 && q.style >= 0 && svg_is(es, n, "text") && s_kw(es, q.style, X_DISPLAY) != W_NONE {
            let count = svg_collect_text(es, n);
            for i in count {
                let c = es.schars[i];
                let face = style_face(es, c.st);
                let _face = face_for(es, face, c.u);
            }
            es.schars.clear();
            es.sspans.clear();
            n = node_skip(es, n, root);
            continue;
        }
        n = node_next(es, n, root);
    }
}
// Finds the place of every letter of a <text>, on es.schars, in its units.
fn svg_lay(es: Es&, t: i64) {
    let n = svg_collect_text(es, t);
    if n == 0 { return; }
    for i in n { es.schars[i].nth = i; }
    var a: i64 = 0;
    for i in 1..n + 1 { if i == n || svg_starts(es, i) { svg_bidi(es, a, i); a = i; } }
    // how wide each is
    var pg: i64 = -1;
    for i in n {
        let c = es.schars[i];
        let face = style_face(es, c.st);
        let size = s_fs(es, c.st);
        let shown = face_for(es, face, c.u);
        var g = face_gid(es, shown, c.u);
        var said = c.u;
        if es.faces[shown].subs_n > 0 { let to = glyph_swap(es, shown, g); if to != g { g = to; said = -1; } }
        var w = adv_px(es, shown, g, said, size) + s_len(es, c.st, X_LETTER_SPACING, 0.0);
        if c.u == 32 { w += s_len(es, c.st, X_WORD_SPACING, 0.0); }
        es.schars[i].face = shown;
        es.schars[i].g = g;
        es.schars[i].adv = w;
        if i > 0 && pg > 0 && es.schars[i - 1].st == c.st && es.schars[i - 1].node == c.node && es.schars[i - 1].face == shown && !svg_starts(es, i) { let k = pair_em(es, shown, pg, g) * size; es.schars[i - 1].adv += k; }
        pg = g;
    }
    // one after another
    var x = 0.0; var y = 0.0;
    var el: i64 = -1;
    var down = 0.0;
    var held = 0.0;
    for i in n {
        let c = es.schars[i];
        if i > 0 && c.path != es.schars[i - 1].path { x = 0.0; y = 0.0; }
        if c.path < 0 {
            if c.x != UNSET { x = c.x; }
            if c.y != UNSET { y = c.y; }
        }
        if c.dx != UNSET { x += c.dx; }
        if c.dy != UNSET { y += c.dy; }
        if c.el != el { el = c.el; down, held = svg_baseline(es, el, t); }
        es.schars[i].px = x;
        es.schars[i].py = y;
        es.schars[i].down = down;
        es.schars[i].held = held;
        if c.turn == UNSET { es.schars[i].turn = 0.0; }
        x += c.adv;
    }
    // as long as is said
    var k: i64 = 0;
    while k + 2 < es.sspans.len {
        let lo = es.sspans[k];
        let hi = min(es.sspans[k + 1], n);
        let e = es.sspans[k + 2];
        k += 3;
        if hi <= lo { continue; }
        let want = svg_len(es, e, "textLength", es.svg_w, 0.0);
        var len = 0.0;
        for i in lo..hi { len += es.schars[i].adv; if i + 1 < hi { len += es.schars[i].gap; } }
        if want < 0.0 || len <= 0.0 { continue; }
        let how = attr_get(es, e, atom(es, "lengthAdjust"));
        let x0 = es.schars[lo].px;
        var trailing = 0.0;
        if how >= 0 && str_eq_ascii(es, how, "spacingAndGlyphs") {
            let f = want / len;
            for i in lo..hi { es.schars[i].px = x0 + (es.schars[i].px - x0) * f; es.schars[i].adv *= f; if i + 1 < hi { es.schars[i].gap *= f; } es.schars[i].wide *= f; }
        } else {
            // Spacing moves glyph origins without resizing their character cells.
            if hi - lo < 2 { continue; }
            let d = (want - len) / ((hi - lo - 1) as f64);
            for i in lo..hi { es.schars[i].px += d * ((i - lo) as f64); if i + 1 < hi { es.schars[i].gap += d; } }
            // Following characters in the same chunk are one more gap away.
            if hi < n && !svg_starts(es, hi) { trailing = d; es.schars[hi - 1].gap += d; }
        }
        for i in hi..n { if svg_starts(es, i) { break; } es.schars[i].px += want - len + trailing; }
    }
    // each of those put somewhere by its start, middle or end
    a = 0;
    for i in 1..n + 1 {
        if i < n && !svg_starts(es, i) { continue; }
        let c = es.schars[a];
        var x0 = 1.0e9; var x1 = -1.0e9;
        for j in a..i { let b = es.schars[j]; x0 = min(x0, b.px); x1 = max(x1, b.px + b.adv); }
        let how = s_kw(es, c.st, X_TEXT_ANCHOR);
        var rtl = s_kw(es, c.st, X_DIRECTION) == W_RTL;
        var by = 0.0;
        let start = es.schars[a].px;
        if how == atom(es, "middle") { by = start - (x0 + x1) / 2.0; }
        else if (how == W_END) != rtl { by = start - x1; }
        if by != 0.0 { for j in a..i { es.schars[j].px += by; } }
        if c.path >= 0 { svg_on_path(es, c.path, a, i); }
        a = i;
    }
    for i in n {
        let c = es.schars[i];
        if c.down == 0.0 { continue; }
        let r = c.turn * D_PI / 180.0;
        es.schars[i].px -= m_sin(r) * c.down;
        es.schars[i].py += m_cos(r) * c.down;
    }
}
// Puts the letters lo..hi on the path a <textPath> says.
fn svg_on_path(es: Es&, p: i64, lo: i64, hi: i64) {
    let to = svg_href(es, p);
    if to < 0 || !svg_is_shape(es, to) { for i in lo..hi { es.schars[i].hid = true; } return; }
    let m = es.pm;
    let from = es.cv_num.len;
    es.pm = [16.0, 0.0, 0.0, 16.0, 0.0, 0.0];
    if es.nodes[to].style >= 0 { let ts = es.nodes[to].style; svg_transform(es, to, ts); }
    svg_outline(es, to);
    es.pm = m;
    cv_flatten(es, from, es.cv_num.len - from, false);
    es.cv_num.resize(from);
    let l = segs_length(es) / 16.0;
    var at = svg_len(es, p, "startOffset", l, 0.0);
    if es.svg_motion.count > 0 {
        let offset = svg_sampled_list(es, p, 4);
        if offset >= 0 { at = el_get(es, offset, 0).n; }
    }
    let said = svg_len(es, to, "pathLength", 0.0, 0.0);
    if said > 0.0 {
        let a = attr_get(es, p, atom(es, "startOffset"));
        if a >= 0 && !str_holds(es, a, "%") { at *= l / said; }
    }
    let other = attr_get(es, p, atom(es, "side"));
    let back = other >= 0 && str_eq_ascii(es, other, "right");
    for i in lo..hi {
        let c = es.schars[i];
        let mid = c.px + c.adv / 2.0 + at;
        if mid < 0.0 || mid > l { es.schars[i].hid = true; continue; }
        let d = if back { l - mid } else { mid };
        let x, y = segs_along(es, d * 16.0);
        let ax, ay = segs_along(es, max(0.0, d - 0.05) * 16.0);
        let bx, by = segs_along(es, min(l, d + 0.05) * 16.0);
        var r = m_atan2(by - ay, bx - ax);
        if back { r += D_PI; }
        es.schars[i].px = x / 16.0 - m_cos(r) * c.adv / 2.0 - m_sin(r) * c.py;
        es.schars[i].py = y / 16.0 - m_sin(r) * c.adv / 2.0 + m_cos(r) * c.py;
        es.schars[i].turn = c.turn + r * 180.0 / D_PI;
    }
}
// Adds a letter's outline to es.segs, by a matrix.
fn svg_letter(es: Es&, c: const SChar&, m: f64[6]) {
    let size = s_fs(es, c.st);
    let f = es.faces[c.face];
    let k = size / f.upem;
    let r = c.turn * D_PI / 180.0;
    let co = m_cos(r); let si = m_sin(r);
    // along the line, and up from it
    let ax = (m[0] * co + m[2] * si) * k * c.wide; let ay = (m[1] * co + m[3] * si) * k * c.wide;
    let ux = (m[0] * si - m[2] * co) * k; let uy = (m[1] * si - m[3] * co) * k;
    let lean = if f.slant { 0.25 } else { 0.0 };
    glyph_outline(es, c.face, c.g, ax, ay, ux + ax * lean, uy + ay * lean, m[0] * c.px + m[2] * c.py + m[4], m[1] * c.px + m[3] * c.py + m[5], 0);
}
fn svg_seen(es: const Es&, c: const SChar&) -> bool { return !c.hid && c.g != 0 && c.u != 32 && s_kw(es, c.st, X_VISIBILITY) == W_VISIBLE; }
// A horizontal decoration can cover several <tspan> paint runs. Keep
// each active owner's trimmed interval for this paint only. A long row
// of siblings scans its glyphs once, including for percentage insets.
struct SvgTrim { owner: i64, start: i64, end: i64, left: f64, right: f64 }
fn svg_trim(es: Es&, trims: SvgTrim[>..]&, owner: i64, st: i64, value: i64, start: i64, run_end: i64) -> SvgTrim {
    for trim in trims {
        if trim.owner == owner && trim.start <= start && start < trim.end { return trim; }
    }
    let first = es.schars[start];
    var end = start + 1;
    var edge = first.px + first.adv;
    while end < es.schars.len {
        let c = es.schars[end];
        if c.hid || c.turn != 0.0 || c.py != first.py || abs_f(c.px - edge) >= 0.01 || !svg_under(es, c.el, owner) { break; }
        edge = c.px + c.adv;
        end += 1;
    }
    let t1, t2 = deco_inset_tokens(es, value);
    let a, b = deco_inset_lengths(es, st, t1, t2, edge - first.px);
    let rtl = s_kw(es, st, X_DIRECTION) == W_RTL;
    let trim = SvgTrim { owner: owner, start: start, end: end,
        left: first.px + (if rtl { b } else { a }), right: edge - (if rtl { a } else { b }) };
    if end > run_end { trims.push(trim); }
    return trim;
}
// Paints a <text>.
fn svg_text(es: Es&, t: i64) {
    svg_lay(es, t);
    if es.schars.len == 0 { return; }
    let box = svg_bbox(es, t, 0);
    var trims: SvgTrim[>..] = [];
    var a: i64 = 0;
    while a < es.schars.len {
        let el = es.schars[a].el;
        var z = a + 1;
        while z < es.schars.len && es.schars[z].el == el { z += 1; }
        var keep: i64 = 0;
        for trim in trims {
            if trim.end > a { trims[keep] = trim; keep += 1; }
        }
        trims.resize(keep);
        svg_text_run(es, t, a, z, box, trims);
        a = z;
    }
}
fn svg_text_run(es: Es&, t: i64, a: i64, z: i64, box: Rect, trims: SvgTrim[>..]&) {
    let el = es.schars[a].el;
    let st = es.nodes[el].style;
    let v = sv(es, st, X_TEXT_SHADOW);
    if v.k == CV_STR {
        let q = es.strs[v.s];
        let mark = es.vt.len;
        css_tokens(es, q.start, q.start + q.len);
        var end = es.vt.len;
        while end > mark {
            let next, dx, dy, blur, color = text_shadow_layer(es, st, mark, end);
            end = next;
            if blur > 0.0 || (color & 255) == 0 { continue; }
            let saved = es.pm;
            pm_mul(es, 1.0, 0.0, 0.0, 1.0, dx, dy);
            svg_text_layer(es, t, a, z, box, color, trims);
            es.pm = saved;
        }
        es.vt.resize(mark);
    }
    svg_text_layer(es, t, a, z, box, -1, trims);
}
// Preserve fill:none, stroke width and dashing when painting a shadow.
fn svg_text_paint(es: Es&, el: i64, st: i64, prop: i64, box: Rect, shadow: i64) -> Paint {
    let source = svg_paint_of(es, el, st, prop, box);
    if shadow < 0 || source.k == 0 { return source; }
    var alpha = shadow & 255;
    if source.k == 1 { alpha = (alpha * (source.c & 255) + 127) / 255; }
    return Paint { k: 1, c: shadow - (shadow & 255) + alpha };
}
fn svg_text_layer(es: Es&, t: i64, a: i64, z: i64, box: Rect, shadow: i64, trims: SvgTrim[>..]&) {
    let el = es.schars[a].el;
    let st = es.nodes[el].style;
    svg_deco(es, t, a, z, box, false, shadow, trims);
    let order = svg_strokes_first(es, st);
    for turn in 2 {
        if (turn == 0) != order {
            let p = svg_text_paint(es, el, st, X_FILL, box, shadow);
            if p.k > 0 {
                let alpha = max(0.0, min(1.0, s_num(es, st, X_FILL_OPACITY, 1.0)));
                let m = es.pm;
                es.segs.clear();
                for i in a..z {
                    let c = es.schars[i];
                    if !svg_seen(es, c) { continue; }
                    if es.faces[c.face].bold {
                        // each made heavier by itself
                        es.segs.clear();
                        svg_letter(es, c, m);
                        segs_bolder(es, s_fs(es, st) / 28.0 * sqrt(abs_f(m[0] * m[3] - m[1] * m[2])));
                        segs_fill(es, false, p, alpha);
                        es.segs.clear();
                    } else { svg_letter(es, c, m); }
                }
                if es.segs.len > 0 { segs_fill(es, false, p, alpha); }
            }
        } else {
            let p = svg_text_paint(es, el, st, X_STROKE, box, shadow);
            if p.k > 0 {
                let from = es.cv_num.len;
                for i in a..z {
                    let c = es.schars[i];
                    if !svg_seen(es, c) { continue; }
                    es.segs.clear();
                    svg_letter(es, c, [8.0, 0.0, 0.0, 8.0, 0.0, 0.0]);
                    segs_path(es, 8.0);
                }
                svg_stroke(es, el, st, from, es.cv_num.len, p);
                es.cv_num.resize(from);
            }
        }
    }
    svg_deco(es, t, a, z, box, true, shadow, trims);
}
// es.segs, made `fine` times as large, as a path at the end of es.cv_num.
fn segs_path(es: Es&, fine: f64) {
    var i: i64 = 0;
    var open = false;
    while i + 3 < es.segs.len {
        let x = es.segs[i]; let y = es.segs[i + 1];
        if !open || es.segs[i - 2] != x || es.segs[i - 1] != y {
            if open { es.cv_num.push(4.0); }
            es.cv_num.push(0.0); es.cv_num.push(x / fine); es.cv_num.push(y / fine);
            open = true;
        }
        let x2 = es.segs[i + 2]; let y2 = es.segs[i + 3];
        es.cv_num.push(1.0); es.cv_num.push(x2 / fine); es.cv_num.push(y2 / fine);
        i += 4;
    }
    if open { es.cv_num.push(4.0); }
}
// The lines under, over and through some letters.
fn svg_deco(es: Es&, t: i64, a: i64, z: i64, box: Rect, through: bool, shadow: i64, trims: SvgTrim[>..]&) {
    var p = es.schars[a].el;
    loop {
        let st = es.nodes[p].style;
        let lines = if st >= 0 { sv(es, st, X_TEXT_DECORATION_LINE).a as! i64 } else { 0 };
        let want = if through { lines & 4 } else { lines & 3 };
        if want != 0 && s_kw(es, st, X_DISPLAY) != W_CONTENTS && s_kw(es, st, X_VISIBILITY) == W_VISIBLE {
            let size = s_fs(es, st);
            // SVG paths are still in user units. The transform will
            // scale both the glyphs and their decorations.
            let thickness = sv(es, st, X_TEXT_DECORATION_THICKNESS);
            let th = if thickness.k == CV_LEN || thickness.k == CV_CALC {
                max(1.0, s_len(es, st, X_TEXT_DECORATION_THICKNESS, size))
            } else { max(1.0, size / 10.0) };
            let inset = style_kept_value(es, st, atom(es, "text-decoration-inset"));
            let face = style_face(es, st);
            let asc = face_asc(es, face, size);
            let from = es.cv_num.len;
            let m = es.pm;
            var i = a;
            while i < z {
                let start = i;
                let c = es.schars[i];
                i += 1;
                if c.hid { continue; }
                var w = c.adv;
                if c.turn == 0.0 { while i < z && es.schars[i].turn == 0.0 && !es.schars[i].hid && es.schars[i].py == c.py && abs_f(es.schars[i].px - c.px - w) < 0.01 { w += es.schars[i].adv; i += 1; } }
                var left = 0.0;
                if c.turn == 0.0 && inset.k == CV_STR {
                    let trim = svg_trim(es, trims, p, st, inset.s, start, z);
                    // Positive trims can consume entire runs. Negative
                    // trims extend only the outside edges of the chunk.
                    left = if start == trim.start { trim.left - c.px } else { max(0.0, trim.left - c.px) };
                    let right = if i == trim.end { trim.right - c.px } else { min(w, trim.right - c.px) };
                    if right <= left { continue; }
                    w = right - left;
                }
                let r = c.turn * D_PI / 180.0;
                pm_mul(es, m_cos(r), m_sin(r), 0.0 - m_sin(r), m_cos(r), c.px, c.py);
                if (want & 1) != 0 { path_rect(es, left, max(1.0, th / 2.0), w, th); }
                if (want & 2) != 0 { path_rect(es, left, 0.0 - asc - th, w, th); }
                if (want & 4) != 0 { path_rect(es, left, 0.0 - asc / 3.0 - th / 2.0, w, th); }
                es.pm = m;
            }
            cv_flatten(es, from, es.cv_num.len - from, true);
            es.cv_num.resize(from);
            let fill = svg_text_paint(es, p, st, X_FILL, box, shadow);
            if fill.k > 0 && es.segs.len > 0 { segs_fill(es, false, fill, max(0.0, min(1.0, s_num(es, st, X_FILL_OPACITY, 1.0)))); }
        }
        if p == t { break; }
        p = es.nodes[p].parent;
        if p < 0 { break; }
    }
}
// How high and low a letter's cell goes.
fn svg_cell(es: Es&, c: const SChar&) -> f64, f64 {
    let cf = st_full(es, c.st);
    let st = if cf >= 0 { cf } else { c.st };
    let face = style_face(es, st);
    let size = s_fs(es, st);
    return face_asc(es, face, size), face_desc(es, face, size);
}
// The cells of the letters in n, through es.pm, as a path.
fn svg_cells(es: Es&, n: i64) {
    let t = svg_text_of(es, n);
    if t < 0 { return; }
    svg_lay(es, t);
    let m = es.pm;
    for i in es.schars.len {
        let c = es.schars[i];
        if c.hid || !svg_under(es, c.el, n) { continue; }
        let a, d = svg_cell(es, c);
        let r = c.turn * D_PI / 180.0;
        pm_mul(es, m_cos(r), m_sin(r), 0.0 - m_sin(r), m_cos(r), c.px, c.py);
        path_rect(es, 0.0, 0.0 - a, c.adv, a + d);
        es.pm = m;
    }
}
// Is a place in the cell of a letter that is n's own?
fn svg_text_at(es: Es&, n: i64, x: f64, y: f64) -> bool {
    let t = svg_text_of(es, n);
    if t < 0 { return false; }
    svg_lay(es, t);
    for i in es.schars.len {
        let c = es.schars[i];
        if c.hid || c.el != n { continue; }
        let a, d = svg_cell(es, c);
        let r = c.turn * D_PI / 180.0;
        let u = m_cos(r) * (x - c.px) + m_sin(r) * (y - c.py);
        let v = m_cos(r) * (y - c.py) - m_sin(r) * (x - c.px);
        if u >= 0.0 && u < c.adv && v >= 0.0 - a && v < d { return true; }
    }
    return false;
}
// Where the letters in n are: for each its x, y, how far it takes the text,
// how it's turned, how high and how low it goes, and how many units it is.
fn svg_chars_said(es: Es&, n: i64) -> Val {
    let o = array_new(es);
    let t = svg_text_of(es, n);
    if t < 0 { return v_obj(o); }
    svg_lay(es, t);
    let mark = es.ktmp.len;
    es.ktmp.resize(mark + es.schars.len, 0);
    for i in es.schars.len { es.ktmp[mark + es.schars[i].nth] = i; }
    for i in es.schars.len {
        let c = es.schars[es.ktmp[mark + i]];
        if !svg_under(es, c.el, n) { continue; }
        let a, d = svg_cell(es, c);
        let r = c.turn * D_PI / 180.0;
        for v in [c.px + m_sin(r) * c.held, c.py - m_cos(r) * c.held, c.adv, c.turn, a - c.held, d + c.held, c.units as f64] { el_push(es, o, v_num(v)); }
    }
    es.ktmp.resize(mark);
    return v_obj(o);
}
// The rects on the page of the letters lo..hi of text n, on es.rect_out.
fn svg_text_rects(es: Es&, n: i64, lo: i64, hi: i64) {
    let el = es.nodes[n].parent;
    if el < 0 || es.nodes[el].ns != 1 { return; }
    let t = svg_text_of(es, el);
    if t < 0 { return; }
    let m = es.pm; let sw = es.svg_w; let sh = es.svg_h;
    if svg_place(es, t) >= 0 {
        svg_lay(es, t);
        let q = es.pm;
        var last = -1.0e9;
        var lx = -1.0e9;
        for i in es.schars.len {
            let c = es.schars[i];
            if c.node != n || c.hid || c.off < lo || c.off >= hi { continue; }
            let a, d = svg_cell(es, c);
            let r = c.turn * D_PI / 180.0;
            pm_mul(es, m_cos(r), m_sin(r), 0.0 - m_sin(r), m_cos(r), c.px, c.py);
            let p = es.pm;
            es.pm = q;
            var x0 = 1.0e9; var y0 = 1.0e9; var x1 = -1.0e9; var y1 = -1.0e9;
            for k in 4 {
                let x = if k % 2 == 0 { 0.0 } else { c.adv };
                let y = if k / 2 == 0 { 0.0 - a } else { d };
                let u = p[0] * x + p[2] * y + p[4]; let v = p[1] * x + p[3] * y + p[5];
                x0 = min(x0, u); x1 = max(x1, u); y0 = min(y0, v); y1 = max(y1, v);
            }
            if y0 == last && abs_f(x0 - lx) < 0.01 && es.rect_out.len >= 4 { let o = es.rect_out.len - 4; es.rect_out[o + 2] += x1 - x0; }
            else { es.rect_out.push(x0 - es.doc_sx); es.rect_out.push(y0 - es.doc_sy); es.rect_out.push(x1 - x0); es.rect_out.push(y1 - y0); }
            last = y0;
            lx = x1;
        }
    }
    es.pm = m; es.svg_w = sw; es.svg_h = sh;
}
