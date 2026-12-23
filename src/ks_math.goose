// MathML layout, as MathML Core has it: rows, fractions, roots, scripts and
// operators that stretch, with the measures of the font's MATH table.
import ks_layout;
import ks_letters;
import ks_paint;
import ks_shape;
import ks_font;
import ks_bidi;
import ks_css;
import ks_math_ops;

// What an element is laid out as. Elements not in the dictionary are rows.
const MG_ROW: i64 = 0;
const MG_MATH: i64 = 1;
const MG_TOKEN: i64 = 2;
const MG_TEXT: i64 = 3;
const MG_OP: i64 = 4;
const MG_SPACE: i64 = 5;
const MG_PADDED: i64 = 6;
const MG_FRAC: i64 = 7;
const MG_SQRT: i64 = 8;
const MG_ROOT: i64 = 9;
const MG_SUB: i64 = 10;
const MG_SUP: i64 = 11;
const MG_SUBSUP: i64 = 12;
const MG_MULTI: i64 = 13;
const MG_UNDER: i64 = 14;
const MG_OVER: i64 = 15;
const MG_UNDEROVER: i64 = 16;
const MG_PRE: i64 = 17;
const MG_TABLE: i64 = 18;
const MG_CELL: i64 = 19;

// The font's constants. The first four are plain numbers.
const MC_BIG_OP: i64 = 3;
const MC_AXIS: i64 = 5;
const MC_ACCENT_BASE: i64 = 6;
const MC_SUB_SHIFT: i64 = 8;
const MC_SUB_TOP_MAX: i64 = 9;
const MC_SUB_DROP: i64 = 10;
const MC_SUP_SHIFT: i64 = 11;
const MC_SUP_SHIFT_LOW: i64 = 12;
const MC_SUP_BOTTOM_MIN: i64 = 13;
const MC_SUP_DROP: i64 = 14;
const MC_SUBSUP_GAP: i64 = 15;
const MC_SUP_BOTTOM_MAX: i64 = 16;
const MC_SCRIPT_SPACE: i64 = 17;
const MC_UPPER_GAP: i64 = 18;
const MC_UPPER_RISE: i64 = 19;
const MC_LOWER_GAP: i64 = 20;
const MC_LOWER_DROP: i64 = 21;
const MC_STACK_TOP: i64 = 22;
const MC_STACK_TOP_BIG: i64 = 23;
const MC_STACK_BOTTOM: i64 = 24;
const MC_STACK_BOTTOM_BIG: i64 = 25;
const MC_STACK_GAP: i64 = 26;
const MC_STACK_GAP_BIG: i64 = 27;
const MC_STRETCH_TOP: i64 = 28;
const MC_STRETCH_BOTTOM: i64 = 29;
const MC_STRETCH_ABOVE: i64 = 30;
const MC_STRETCH_BELOW: i64 = 31;
const MC_NUM_SHIFT: i64 = 32;
const MC_NUM_SHIFT_BIG: i64 = 33;
const MC_DEN_SHIFT: i64 = 34;
const MC_DEN_SHIFT_BIG: i64 = 35;
const MC_NUM_GAP: i64 = 36;
const MC_NUM_GAP_BIG: i64 = 37;
const MC_FRAC_RULE: i64 = 38;
const MC_DEN_GAP: i64 = 39;
const MC_DEN_GAP_BIG: i64 = 40;
const MC_OVERBAR_GAP: i64 = 43;
const MC_OVERBAR_EXTRA: i64 = 45;
const MC_UNDERBAR_GAP: i64 = 46;
const MC_UNDERBAR_EXTRA: i64 = 48;
const MC_ROOT_GAP: i64 = 49;
const MC_ROOT_GAP_BIG: i64 = 50;
const MC_ROOT_RULE: i64 = 51;
const MC_ROOT_EXTRA: i64 = 52;
const MC_ROOT_BEFORE: i64 = 53;
const MC_ROOT_AFTER: i64 = 54;
const MC_ROOT_RAISE: i64 = 55;

// The properties of an operator, in the dictionary and in MathOp.flags.
const MO_STRETCHY: i64 = 1;
const MO_SYMMETRIC: i64 = 2;
const MO_LARGE: i64 = 4;
const MO_MOVABLE: i64 = 8;
const MO_WIDE: i64 = 16;        // stretches sideways
// A shaped operator. Its parts are the last of es.math_tmp, their origins
// relative to its own on the baseline, y going up.
struct MathGlyph { ok: bool = false, w: f64 = 0.0, up: f64 = 0.0, down: f64 = 0.0, slant: f64 = 0.0 }

fn math_tags(es: Es&) {
    let names = ["math", "mi", "mn", "ms", "mtext", "mo", "mspace", "mpadded", "mfrac", "msqrt", "mroot", "msub", "msup", "msubsup", "mmultiscripts", "munder", "mover", "munderover", "mprescripts", "mtable", "mtd"];
    let kinds = [MG_MATH, MG_TOKEN, MG_TOKEN, MG_TOKEN, MG_TEXT, MG_OP, MG_SPACE, MG_PADDED, MG_FRAC, MG_SQRT, MG_ROOT, MG_SUB, MG_SUP, MG_SUBSUP, MG_MULTI, MG_UNDER, MG_OVER, MG_UNDEROVER, MG_PRE, MG_TABLE, MG_CELL];
    for i in names.len { es.math_names.insert(atom(es, names[i]), kinds[i]); }
}
fn math_node(es: const Es&, n: i64) -> i64 {
    if n < 0 || es.nodes[n].kind != NK_ELEMENT || es.nodes[n].ns != 2 { return MG_ROW; }
    return dict_or(es.math_names, es.nodes[n].name, MG_ROW);
}
fn math_tag(es: const Es&, b: i64) -> i64 { return if es.boxes[b].anon { MG_ROW } else { math_node(es, es.boxes[b].node) }; }
// Does an element with math display hold text rather than other math?
fn math_holds_text(es: const Es&, n: i64) -> bool { let k = math_node(es, n); return k >= MG_TOKEN && k <= MG_OP; }
// Which kind of token with math display a box is, or MG_ROW.
fn math_token(es: const Es&, b: i64) -> i64 {
    if es.boxes[b].kind != BX_BLOCK || es.boxes[b].anon { return MG_ROW; }
    let k = math_node(es, es.boxes[b].node);
    if k < MG_TOKEN || k > MG_OP { return MG_ROW; }
    let d = s_kw(es, es.boxes[b].st, X_DISPLAY);
    return if d == W_BLOCK_MATH || d == W_MATH { k } else { MG_ROW };
}
fn math_operator_box(es: const Es&, b: i64) -> bool { return math_token(es, b) == MG_OP; }
// The one letter of a text and the italic one it stands for in formulas, or 0.
fn math_letter(es: const Es&, t: const u16[:]) -> i64, i64 {
    var at: i64 = -1;
    for i in t.len {
        if is_css_space(t[i] as i64) { continue; }
        if at >= 0 { return 0, 0; }
        at = i;
    }
    if at < 0 { return 0, 0; }
    let _es = es.boxes.len;
    let u = t[at] as i64;
    if u >= 'A' && u <= 'Z' { return at, 0x1D434 + u - 'A'; }
    if u == 'h' { return at, 0x210E; }
    if u >= 'a' && u <= 'z' { return at, 0x1D44E + u - 'a'; }
    if u == 0x131 || u == 0x237 { return at, if u == 0x131 { 0x1D6A4 } else { 0x1D6A5 }; }
    if u >= 0x391 && u <= 0x3A9 && u != 0x3A2 { return at, 0x1D6E2 + u - 0x391; }
    if u >= 0x3B1 && u <= 0x3C9 { return at, 0x1D6FC + u - 0x3B1; }
    let odd = [0x3F4, 0x2207, 0x2202, 0x3F5, 0x3D1, 0x3F0, 0x3D5, 0x3F1, 0x3D6];
    let to = [0x1D6F3, 0x1D6FB, 0x1D715, 0x1D716, 0x1D717, 0x1D718, 0x1D719, 0x1D71A, 0x1D71B];
    for i in odd.len { if odd[i] == u { return at, to[i]; } }
    return 0, 0;
}

// ------------------------------------------------------------------- fonts
fn math_constant(es: const Es&, face: i64, i: i64) -> f64 {
    let at = es.faces[face].math;
    if at == 0 { return 0.0; }
    let c = at + fu16(es, at + 4);
    if i < 4 { return if i < 2 { fi16(es, c + i * 2) as f64 } else { fu16(es, c + i * 2) as f64 }; }
    if i == MC_ROOT_RAISE { return fi16(es, c + 8 + 51 * 4) as f64; }
    return fi16(es, c + 8 + (i - 4) * 4) as f64;
}
// The measures are those of the first font, even if no text needs it.
fn math_want(es: Es&, face: i64) {
    let f = es.faces[face];
    if f.chain >= 0 && f.chain_n > 0 { let x = es.links[f.chain]; if x.face < 0 { es.web_fonts[-2 - x.face].wanted = true; } }
}
fn math_measure(es: Es&, st: i64, i: i64) -> f64 {
    let face = style_face(es, st);
    let f = es.faces[face];
    math_want(es, face);
    let k = s_fs(es, st) / f.upem;
    if f.math != 0 { return math_constant(es, face, i) * k; }
    let x = f.xh * k;
    let rule = (f.underline_th as f64) * k;
    let em = s_fs(es, st);
    if i == MC_AXIS { return x / 2.0; }
    if i == MC_ACCENT_BASE { return x; }
    if i == MC_SUB_SHIFT || i == MC_SUB_DROP || i == MC_SUP_DROP { return x / 2.0; }
    if i == MC_SUB_TOP_MAX || i == MC_SUP_BOTTOM_MAX { return x * 0.8; }
    if i == MC_SUP_SHIFT || i == MC_SUP_SHIFT_LOW { return x; }
    if i == MC_SUP_BOTTOM_MIN { return x / 4.0; }
    if i == MC_SUBSUP_GAP || i == MC_SCRIPT_SPACE { return floor(em / 5.0); }
    if i == MC_STACK_GAP || i == MC_NUM_GAP_BIG || i == MC_DEN_GAP_BIG || i == MC_OVERBAR_GAP || i == MC_UNDERBAR_GAP { return rule * 3.0; }
    if i == MC_STACK_GAP_BIG { return rule * 7.0; }
    if i == MC_NUM_GAP || i == MC_DEN_GAP || i == MC_FRAC_RULE || i == MC_ROOT_RULE || i == MC_ROOT_EXTRA || i == MC_OVERBAR_EXTRA || i == MC_UNDERBAR_EXTRA { return rule; }
    if i == MC_ROOT_GAP { return rule * 1.25; }
    if i == MC_ROOT_GAP_BIG { return rule + x / 4.0; }
    if i == MC_ROOT_BEFORE { return em * 5.0 / 18.0; }
    if i == MC_ROOT_AFTER { return em * -10.0 / 18.0; }
    return 0.0;
}
fn math_big(es: const Es&, st: i64) -> bool { return ((es.styles[st].math_flags as i64) & MATH_COMPACT) == 0; }
fn math_low(es: const Es&, st: i64) -> bool { return ((es.styles[st].math_flags as i64) & MATH_LOW) != 0; }
// The ink of a glyph in font units: left, right, bottom and top.
fn math_ink(es: Es&, face: i64, g: i64) -> f64, f64, f64, f64 {
    es.segs.clear();
    glyph_outline(es, face, g, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0);
    if es.segs.len == 0 { return 0.0, 0.0, 0.0, 0.0; }
    var x0 = 1.0e9; var y0 = 1.0e9; var x1 = -1.0e9; var y1 = -1.0e9;
    var i: i64 = 0;
    while i < es.segs.len { x0 = min(x0, es.segs[i]); x1 = max(x1, es.segs[i]); y0 = min(y0, es.segs[i + 1]); y1 = max(y1, es.segs[i + 1]); i += 2; }
    es.segs.clear();
    return x0, x1, y0, y1;
}
// Where the ways to stretch a glyph are, or -1.
fn math_construction(es: const Es&, face: i64, g: i64, wide: bool) -> i64 {
    let at = es.faces[face].math;
    if at == 0 || fu16(es, at + 8) == 0 { return -1; }
    let v = at + fu16(es, at + 8);
    let cover = fu16(es, v + (if wide { 4 } else { 2 }));
    if cover == 0 { return -1; }
    let i = coverage(es, v + cover, g);
    if i < 0 || i >= fu16(es, v + (if wide { 8 } else { 6 })) { return -1; }
    let off = fu16(es, v + 10 + (i + (if wide { fu16(es, v + 6) } else { 0 })) * 2);
    return if off == 0 { -1 } else { v + off };
}
fn math_slant(es: const Es&, face: i64, g: i64) -> f64 {
    let at = es.faces[face].math;
    if at == 0 || fu16(es, at + 6) == 0 { return 0.0; }
    let info = at + fu16(es, at + 6);
    if fu16(es, info) == 0 { return 0.0; }
    let t = info + fu16(es, info);
    let i = coverage(es, t + fu16(es, t), g);
    return if i < 0 || i >= fu16(es, t + 2) { 0.0 } else { fi16(es, t + 4 + i * 4) as f64 };
}
fn math_single(es: Es&, face: i64, g: i64, size: f64) -> MathGlyph {
    let _x0, _x1, y0, y1 = math_ink(es, face, g);
    let k = size / es.faces[face].upem;
    es.math_tmp.push(MathMark { face: face as i32, g: g as i32, size: size });
    return MathGlyph { ok: true, w: hmtx_adv(es, face, g) * size, up: ceil(y1 * k - 0.001), down: ceil(0.0 - y0 * k - 0.001), slant: math_slant(es, face, g) * k };
}
// Shape glyph g to be at least `target` big: the first variant that is, or
// an assembly of parts, or else the biggest variant.
fn math_stretch(es: Es&, face: i64, g: i64, size: f64, target: f64, wide: bool) -> MathGlyph {
    let k = size / es.faces[face].upem;
    let at = math_construction(es, face, g, wide);
    if at < 0 { return math_single(es, face, g, size); }
    let n = fu16(es, at + 2);
    // The glyph may do as it is.
    let x0, x1, y0, y1 = math_ink(es, face, g);
    if (if wide { x1 - x0 } else { y1 - y0 }) * k >= target { return math_single(es, face, g, size); }
    for i in n {
        if (fu16(es, at + 4 + i * 4 + 2) as f64) * k >= target { return math_single(es, face, fu16(es, at + 4 + i * 4), size); }
    }
    let parts = fu16(es, at);
    if parts != 0 {
        let a = at + parts;
        let count = fu16(es, a + 4);
        let least = (fu16(es, es.faces[face].math + fu16(es, es.faces[face].math + 8)) as f64) * k;
        var fixed = 0.0; var grow = 0.0;
        var nf = 0.0; var ng = 0.0;
        var most = 1.0e9;
        for i in count {
            let p = a + 6 + i * 10;
            let full = (fu16(es, p + 6) as f64) * k;
            if (fu16(es, p + 8) & 1) != 0 { grow += full; ng += 1.0; } else { fixed += full; nf += 1.0; }
            // The last part has nothing after it, nor the first before it,
            // unless one that repeats is alone.
            if i + 1 < count { most = min(most, (fu16(es, p + 4) as f64) * k); }
            if i > 0 { most = min(most, (fu16(es, p + 2) as f64) * k); }
            most = min(most, full);
        }
        let each = grow - least * ng;
        if count > 0 && (ng == 0.0 || each > 0.0) {
            var turns = 0.0;
            if ng > 0.0 { turns = max(0.0, ceil((target - fixed + least * (nf - 1.0)) / each - 0.00001)); }
            let joins = nf + turns * ng - 1.0;
            if joins >= 0.0 && joins < 4000.0 {
                let whole = fixed + turns * grow;
                var over = least;
                if joins > 0.0 { over = min(max(most, least), max(least, (whole - target) / joins)); }
                var out = MathGlyph { ok: true };
                var pos = 0.0;
                var up = -1.0e9; var down = -1.0e9;
                for i in count {
                    let p = a + 6 + i * 10;
                    let part = fu16(es, p);
                    let full = (fu16(es, p + 6) as f64) * k;
                    let times = if (fu16(es, p + 8) & 1) != 0 { turns as! i64 } else { 1 };
                    if times == 0 { continue; }
                    let x0, _x1, y0, y1 = math_ink(es, face, part);
                    for _t in times {
                        // A part starts where its ink does.
                        es.math_tmp.push(if wide { MathMark { face: face as i32, g: part as i32, size: size, x: pos } }
                            else { MathMark { face: face as i32, g: part as i32, size: size, y: pos - y0 * k } });
                        pos += full - over;
                    }
                    let _x = x0;
                    if wide { up = max(up, y1 * k); down = max(down, 0.0 - y0 * k); } else { out.w = max(out.w, hmtx_adv(es, face, part) * size); }
                }
                pos += over;
                if wide { out.w = pos; out.up = up; out.down = down; } else { out.up = pos; }
                out.slant = math_slant(es, face, g) * k;
                let own = fu16(es, a);
                let _own = own;
                out.slant = (fi16(es, a) as f64) * k;
                return out;
            }
        }
    }
    if n == 0 { return math_single(es, face, g, size); }
    return math_single(es, face, fu16(es, at + n * 4), size);
}
// The widest a glyph can get when stretched upwards.
fn math_widest(es: const Es&, face: i64, g: i64, size: f64) -> f64 {
    var w = hmtx_adv_of(es, face, g);
    let at = math_construction(es, face, g, false);
    if at >= 0 {
        for i in fu16(es, at + 2) { w = max(w, hmtx_adv_of(es, face, fu16(es, at + 4 + i * 4))); }
        if fu16(es, at) != 0 {
            let a = at + fu16(es, at);
            for i in fu16(es, a + 4) { w = max(w, hmtx_adv_of(es, face, fu16(es, a + 6 + i * 10))); }
        }
    }
    return w * size;
}
fn hmtx_adv_of(es: const Es&, face: i64, g: i64) -> f64 {
    let f = es.faces[face];
    return (fu16(es, f.hmtx + min(g, f.nhm - 1) * 4) as f64) / f.upem;
}

// -------------------------------------------------------------- attributes
// The trimmed text of an attribute, as a range of es.units.
fn math_attr(es: Es&, n: i64, name: const u8[:]) -> i64, i64 {
    if n < 0 { return -1, -1; }
    let a = attr_get(es, n, atom(es, name));
    if a < 0 { return -1, -1; }
    let s = es.strs[a];
    var lo = s.start;
    var hi = s.start + s.len;
    while lo < hi && is_css_space(es.units[lo] as i64) { lo += 1; }
    while hi > lo && is_css_space(es.units[hi - 1] as i64) { hi -= 1; }
    return lo, hi;
}
// 1 for true, 0 for false and -1 for anything else.
fn math_flag(es: Es&, n: i64, name: const u8[:]) -> i64 {
    let a = if n < 0 { -1 } else { attr_get(es, n, atom(es, name)) };
    if a < 0 { return -1; }
    let s = es.strs[a];
    if units_eq_ci(es, s.start, s.start + s.len, "true") { return 1; }
    return if units_eq_ci(es, s.start, s.start + s.len, "false") { 0 } else { -1 };
}
// A length attribute in pixels, percentages being of `whole`; is there one?
fn math_length(es: Es&, n: i64, st: i64, name: const u8[:], whole: f64) -> f64, bool {
    let lo, hi = math_attr(es, n, name);
    if lo >= hi || lo < 0 { return 0.0, false; }
    let mark = es.vt.len;
    css_tokens(es, lo, hi);
    var v = 0.0;
    var ok = false;
    if es.vt.len == mark + 1 {
        let t = es.vt[mark];
        if t.t == VT_NUM && t.a == 0.0 { ok = true; }
        else if t.t == VT_DIM && t.s == U_PCT { ok = whole > -1.0e30; if ok { v = t.a * whole / 100.0; } }
        else if t.t == VT_DIM && css_len_unit(t.s) {
            ok = true;
            es.cx_st = st; es.cx_lh = st; es.cx_node = n;
            v = css_finite(css_calc_tok(es, t, fs_for(es, st), 0.0));
        }
    }
    es.vt.resize(mark);
    return v, ok;
}
// A width or height attribute as a hint for the property of that name.
fn math_hint(es: Es&, n: i64, name: const u8[:], prop: i64) {
    let lo, hi = math_attr(es, n, name);
    if lo < 0 || lo >= hi { return; }
    let mark = es.vt.len;
    css_tokens(es, lo, hi);
    var ok = es.vt.len == mark + 1;
    if ok { let t = es.vt[mark]; ok = t.t == VT_NUM && t.a == 0.0 || t.t == VT_DIM && css_len_unit(t.s) && t.a >= 0.0; }
    es.vt.resize(mark);
    if !ok { return; }
    let m = es.decls.len;
    css_decl(es, atom(es, name), lo, hi, false);
    for j in m..es.decls.len { let d = es.decls[j]; if d.prop == prop { style_hint(es, prop, d.v); } }
    es.decls.resize(m);
}

// --------------------------------------------------------------- structure
fn math_next(es: const Es&, c0: i64) -> i64 {
    var c = c0;
    while c >= 0 && es.boxes[c].out >= 3 { c = es.boxes[c].next; }
    return c;
}
fn math_first(es: const Es&, b: i64) -> i64 { return math_next(es, es.boxes[b].first); }
fn math_after(es: const Es&, c: i64) -> i64 { return math_next(es, es.boxes[c].next); }
fn math_count(es: const Es&, b: i64) -> i64 {
    var n: i64 = 0;
    var c = math_first(es, b);
    while c >= 0 { n += 1; c = math_after(es, c); }
    return n;
}
// What a box is laid out as: a row, if it doesn't have the children it needs.
fn math_layout(es: const Es&, b: i64) -> i64 {
    let k = math_tag(es, b);
    let n = math_count(es, b);
    if k == MG_FRAC || k == MG_ROOT || k == MG_SUB || k == MG_SUP || k == MG_UNDER || k == MG_OVER { return if n == 2 { k } else { MG_ROW }; }
    if k == MG_SUBSUP || k == MG_UNDEROVER { return if n == 3 { k } else { MG_ROW }; }
    if k == MG_MULTI {
        var c = math_first(es, b);
        if c < 0 || math_tag(es, c) == MG_PRE { return MG_ROW; }
        var i: i64 = 0;
        var pre = false;
        c = math_after(es, c);
        while c >= 0 {
            if math_tag(es, c) == MG_PRE { if pre || i % 2 != 0 { return MG_ROW; } pre = true; } else { i += 1; }
            c = math_after(es, c);
        }
        return if i % 2 == 0 { k } else { MG_ROW };
    }
    if k == MG_SQRT || k == MG_PADDED || k == MG_SPACE { return k; }
    return MG_ROW;
}
fn math_groups(k: i64) -> bool { return k == MG_ROW || k == MG_MATH || k == MG_PADDED || k == MG_PRE; }
recursive fn math_spacelike(es: const Es&, b: i64) -> bool {
    let k = math_tag(es, b);
    if es.boxes[b].kind != BX_MATH { return k == MG_TEXT; }
    if k == MG_SPACE { return true; }
    if !math_groups(k) { return false; }
    var c = math_first(es, b);
    while c >= 0 { if !math_spacelike(es, c) { return false; } c = math_after(es, c); }
    return true;
}
// The operator at the core of an embellished operator, or -1.
// Both that and the properties of operators are asked for at every level of
// a formula, so they are kept until something changes.
recursive fn math_core(es: Es&, b: i64) -> i64 {
    if es.math_dom != es.dom_ver || es.math_style != es.style_ver {
        es.math_cores.clear();
        es.math_ops.clear();
        es.math_dom = es.dom_ver;
        es.math_style = es.style_ver;
    }
    let hit = es.math_cores.get(b);
    if hit { return hit; }
    let core = math_find_core(es, b);
    es.math_cores.insert(b, core);
    return core;
}
recursive fn math_find_core(es: Es&, b: i64) -> i64 {
    if math_operator_box(es, b) { return b; }
    if es.boxes[b].kind != BX_MATH { return -1; }
    let k = math_tag(es, b);
    if k == MG_FRAC || k >= MG_SUB && k <= MG_UNDEROVER { let c = math_first(es, b); return if c < 0 { -1 } else { math_core(es, c) }; }
    if !math_groups(k) { return -1; }
    var core: i64 = -1;
    var c = math_first(es, b);
    while c >= 0 {
        let own = math_core(es, c);
        if own >= 0 { if core >= 0 { return -1; } core = own; }
        else if !math_spacelike(es, c) { return -1; }
        c = math_after(es, c);
    }
    return core;
}
// The form of an operator from where the outermost operator it embellishes is.
fn math_form(es: Es&, core: i64) -> i64, bool {
    let lo, hi = math_attr(es, es.boxes[core].node, "form");
    if lo >= 0 {
        if units_eq_ci(es, lo, hi, "infix") { return 0, true; }
        if units_eq_ci(es, lo, hi, "prefix") { return 1, true; }
        if units_eq_ci(es, lo, hi, "postfix") { return 2, true; }
    }
    var e = core;
    var p = es.boxes[e].parent as i64;
    while p >= 0 && es.boxes[p].kind == BX_MATH && math_core(es, p) == core { e = p; p = es.boxes[p].parent; }
    if p < 0 || es.boxes[p].kind != BX_MATH { return 0, false; }
    let k = math_tag(es, p);
    if k >= MG_SUB && k <= MG_UNDEROVER { return if math_first(es, p) == e { 0 } else { 2 }, false; }
    if !math_groups(k) && k != MG_SQRT { return 0, false; }
    if es.boxes[e].out >= 3 { return 0, false; }
    var c = math_first(es, p);
    while c >= 0 && c != e && math_spacelike(es, c) { c = math_after(es, c); }
    let leads = c == e;
    c = math_after(es, e);
    while c >= 0 && math_spacelike(es, c) { c = math_after(es, c); }
    return if leads == (c < 0) { 0 } else if leads { 1 } else { 2 }, false;
}
// The properties the dictionary has for a character in a form, or -1.
fn math_lookup(c: i64, form: i64) -> i64 {
    for x in MATH_OPS {
        let first = x >> 32;
        if (x & 3) == form && c >= first && c <= first + ((x >> 16) & 0xFFFF) { return x & 0xFFFF; }
    }
    return -1;
}
fn math_pair(a: i64, b: i64, form: i64) -> i64 {
    if form == 2 && a == b && (a == '!' || a == '+' || a == '-' || a == '|') { return 2; }
    if form == 1 && a == '|' && b == '|' { return 1; }
    if form != 0 { return -1; }
    if a == '&' && b == '&' { return (4 << 6) | (4 << 9); }
    if a == '*' && (b == '*' || b == '=') { return if b == '*' { (3 << 6) | (3 << 9) } else { (5 << 6) | (5 << 9) }; }
    if a == '<' && b == '>' { return (3 << 6) | (3 << 9); }
    if b == '=' && (a == '!' || a == '+' || a == '-' || a == '/' || a == ':' || a == '<' || a == '=' || a == '>') { return (5 << 6) | (5 << 9); }
    if a == '|' && b == '|' || a == '/' && b == '/' || a == '-' && b == '>' { return (5 << 6) | (5 << 9); }
    return -1;
}
fn math_wide(c: i64) -> bool {
    for x in MATH_WIDE { if c >= (x >> 32) && c <= (x & 0xFFFFFFFF) { return true; } }
    return false;
}
// The text of an operator: its first two characters and how many it has.
fn math_text(es: const Es&, n: i64) -> i64, i64, i64 {
    var a: i64 = -1;
    var b: i64 = -1;
    var len: i64 = 0;
    var blank: i64 = 0;
    var high: i64 = 0;
    var c = es.nodes[n].first as i64;
    while c >= 0 {
        let d = es.nodes[c];
        if d.kind == NK_ELEMENT { return -1, -1, 0; }
        if is_text(d.kind) {
            let s = es.strs[d.data];
            for i in s.len {
                var u = es.units[s.start + i] as i64;
                if is_css_space(u) { if len > 0 { blank += 1; } continue; }
                if u >= 0xD800 && u < 0xDC00 { high = u; continue; }
                if u >= 0xDC00 && u < 0xE000 && high != 0 { u = 0x10000 + (high - 0xD800) * 1024 + u - 0xDC00; high = 0; }
                if blank > 0 { len += 1; blank = 0; if b < 0 { b = 32; } }
                if len == 0 { a = u; } else if len == 1 { b = u; }
                len += 1;
            }
        }
        c = d.next;
    }
    return a, b, len;
}
fn math_op(es: Es&, b: i64) -> MathOp {
    let _core = math_core(es, b);
    let hit = es.math_ops.get(b);
    if hit { return hit; }
    let op = math_read_op(es, b);
    es.math_ops.insert(b, op);
    return op;
}
fn math_read_op(es: Es&, b: i64) -> MathOp {
    let n = es.boxes[b].node as i64;
    let st = es.boxes[b].st as i64;
    let a, second, len = math_text(es, n);
    let form, said = math_form(es, b);
    var known: i64 = -1;
    for i in 4 {
        // Another form does when the one it seems to have isn't there.
        let f = if i == 0 { form } else { [0, 2, 1][i - 1] };
        if len == 1 || len == 2 && (second == 0x338 || second == 0x20D2) { known = math_lookup(a, f); }
        else if len == 2 { known = math_pair(a, second, f); }
        if known >= 0 || said { break; }
    }
    let _said = said;
    if known < 0 { known = (5 << 6) | (5 << 9); }
    let em = s_fs(es, st) / 18.0;
    var op = MathOp { flags: (known >> 2) & 15, before: (((known >> 6) & 7) as f64) * em, after: (((known >> 9) & 7) as f64) * em, c: if len == 1 { a } else { -1 } };
    if len == 1 && math_wide(a) { op.flags = op.flags | MO_WIDE; }
    for name, i in ["stretchy", "symmetric", "largeop", "movablelimits"] {
        let v = math_flag(es, n, name);
        if v == 1 { op.flags = op.flags | (1 << i); } else if v == 0 { op.flags = op.flags & ~(1 << i); }
    }
    let l, has_l = math_length(es, n, st, "lspace", op.before);
    if has_l { op.before = max(0.0, l); }
    let r, has_r = math_length(es, n, st, "rspace", op.after);
    if has_r { op.after = max(0.0, r); }
    return op;
}
fn math_upright(op: MathOp) -> bool { return op.c >= 0 && (op.flags & MO_STRETCHY) != 0 && (op.flags & MO_WIDE) == 0; }
fn math_sideways(op: MathOp) -> bool { return op.c >= 0 && (op.flags & MO_STRETCHY) != 0 && (op.flags & MO_WIDE) != 0; }
// The space an operator keeps on each side of it as a child of row b.
fn math_around(es: Es&, b: i64, c: i64, own: bool) -> f64, f64 {
    let core = math_core(es, c);
    if core < 0 || own { return 0.0, 0.0; }
    let _b = b;
    let op = math_op(es, core);
    return op.before, op.after;
}

// --------------------------------------------------------------- operators
fn math_face(es: Es&, st: i64, c: i64) -> i64, i64 {
    let face = face_for(es, style_face(es, st), c);
    var g = face_gid(es, face, c);
    if s_kw(es, st, X_DIRECTION) == W_RTL {
        let m = bidi_mirror(c);
        if m != c { let h = face_gid(es, face, m); if h != 0 { return face, h; } }
        g = math_turned(es, face, g);
    }
    return face, g;
}
// The form a font has of a glyph for text from right to left.
fn math_turned(es: Es&, face: i64, g: i64) -> i64 {
    if es.faces[face].gsub == 0 || !face_has(es, face, "rtlm") { return g; }
    let from = es.looks.len;
    find_lookups(es, es.faces[face].gsub, "rtlm", 1, 7);
    let to = glyph_substitute(es, from, es.looks.len - from, g);
    es.looks.resize(from);
    return to;
}
// A token of nothing but text is one line, as high as the ink of its text.
fn math_trim(es: Es&, b: i64, cbh: f64) {
    var t = es.nodes[es.boxes[b].node].first as i64;
    while t >= 0 { if es.nodes[t].kind == NK_ELEMENT { return; } t = es.nodes[t].next; }
    let st = es.boxes[b].st as i64;
    let y = bx_bt(es, b) + bx_pt(es, b);
    let from = es.boxes[b].f0 as i64;
    var up = -1.0e9;
    var down = -1.0e9;
    var line = 0.0;
    var kept: i64 = 0;
    let held = es.ltext.len;
    for i in from..from + es.boxes[b].fn_ {
        let f = es.frags[i];
        if f.k != 1 { if kept == i - from { kept += 1; } continue; }
        if up < -1.0e8 && kept == i - from { line = f.base; }
        if f.base == line { kept = i - from + 1; }
        var at = f.s as i64;
        var n = f.n as i64;
        if f.dn == 1 && s_kw(es, st, X_TEXT_TRANSFORM) == W_MATH_AUTO && es.nodes[es.boxes[f.box].node].kind == NK_TEXT {
            // Browsers give the italic letter the height of the plain one.
            let text = es.strs[es.nodes[es.boxes[f.box].node].data];
            let _k, c = math_letter(es, es.units[text.start..text.start + text.len]);
            if c > 0 { at = es.ltext.len; n = 1; let u = es.units[text.start + f.d0]; es.ltext.push(u); }
        }
        let a, d = math_text_ink(es, if f.st >= 0 { f.st } else { st }, at, n);
        es.ltext.resize(held);
        up = max(up, a);
        down = max(down, d);
    }
    if up < -1.0e8 { up = 0.0; down = 0.0; line = y; }
    es.boxes[b].fn_ = kept as i32;
    for i in from..from + kept { es.frags[i].y += y + up - line; es.frags[i].base += y + up - line; }
    if height_prop(es, b, X_HEIGHT, cbh) < 0.0 { let h = clamp_h(es, b, up + down + vedge(es, b), cbh); es.boxes[b].h = h; }
    bx_set_b0(es, b, y + up);
    bx_set_b1(es, b, y + up);
}
// How far the ink of a text goes above and below its baseline, in whole pixels.
fn math_text_ink(es: Es&, st: i64, s: i64, n: i64) -> f64, f64 {
    let face = style_face(es, st);
    let fs = s_fs(es, st);
    var up = -1.0e9;
    var down = -1.0e9;
    var i: i64 = 0;
    while i < n {
        let shown, g, used, c = next_glyph(es, face, s + i, s + n, true);
        i += used;
        if c == 32 || is_unseen(c) { continue; }
        let x0, x1, y0, y1 = math_ink(es, shown, g);
        if x0 == x1 && y0 == y1 { continue; }
        let k = fs / es.faces[shown].upem;
        up = max(up, ceil(y1 * k - 0.001));
        down = max(down, ceil(0.0 - y0 * k - 0.001));
    }
    return up, down;
}
// Give an operator that has just been laid out as text its real shape.
fn math_shape(es: Es&, b: i64, cbh: f64) {
    let fit = es.math_fit;
    es.math_fit = MathFit {};
    math_keep(es, b, es.math_tmp.len);
    let st = es.boxes[b].st as i64;
    let op = math_op(es, b);
    if op.c < 0 { return; }
    let face, g = math_face(es, st, op.c);
    if g == 0 { return; }
    let size = s_fs(es, st);
    let mark = es.math_tmp.len;
    var m = MathGlyph {};
    var up = 0.0;
    var down = 0.0;
    if fit.on == 1 && math_upright(op) {
        let axis = math_measure(es, st, MC_AXIS);
        let _x0, _x1, y0, y1 = math_ink(es, face, g);
        let own = (y1 - y0) * size / es.faces[face].upem;
        up = fit.up;
        down = fit.down;
        if (op.flags & MO_SYMMETRIC) != 0 { let half = max(up - axis, down + axis); up = half + axis; down = half - axis; }
        var least, has_least = math_length(es, es.boxes[b].node, st, "minsize", own);
        if !has_least { least = own; }
        least = max(0.0, least);
        var most, has_most = math_length(es, es.boxes[b].node, st, "maxsize", own);
        if !has_most { most = 1.0e9; }
        most = max(most, least);
        let whole = up + down;
        if whole <= 0.0 { up = least / 2.0 + axis; down = least - up; }
        else if whole < least || whole > most {
            let to = max(least, min(whole, most));
            up = max(0.0, up - axis) * to / whole + axis;
            down = to - up;
        }
        m = math_stretch(es, face, g, size, up + down, false);
        let h = m.up + m.down;
        let top = (h + up - down) / 2.0;
        math_lift(es, mark, top - m.up);
        up = top;
        down = h - top;
    } else if fit.on == 2 && math_sideways(op) {
        m = math_stretch(es, face, g, size, fit.up, true);
        up = m.up;
        down = m.down;
    } else if (op.flags & MO_LARGE) != 0 && math_big(es, st) && math_construction(es, face, g, false) >= 0 {
        m = math_stretch(es, face, g, size, math_constant(es, face, MC_BIG_OP) * size / es.faces[face].upem, false);
        up = m.up;
        down = m.down;
        if (op.flags & MO_SYMMETRIC) != 0 {
            let half = (m.up + m.down) / 2.0;
            let top = half + math_measure(es, st, MC_AXIS);
            math_lift(es, mark, top - m.up);
            up = top;
            down = half * 2.0 - top;
        }
    }
    if !m.ok { return; }
    let x = bx_bl(es, b) + bx_pl(es, b);
    let y = bx_bt(es, b) + bx_pt(es, b);
    let h = up + down;
    if s_auto(es, st, X_WIDTH) { es.boxes[b].w = m.w + hedge(es, b); }
    if height_prop(es, b, X_HEIGHT, cbh) < 0.0 { es.boxes[b].h = h + vedge(es, b); }
    for i in mark..es.math_tmp.len { es.math_tmp[i].x += x; es.math_tmp[i].y = y + up - es.math_tmp[i].y; }
    math_keep(es, b, mark);
    es.b_ext[es.boxes[b].ext].math_slant = m.slant as f32;
    // The text it had isn't drawn.
    es.boxes[b].fn_ = 0;
    bx_set_b0(es, b, y + up);
    bx_set_b1(es, b, y + up);
}
fn math_lift(es: Es&, mark: i64, by: f64) { for i in mark..es.math_tmp.len { es.math_tmp[i].y += by; } }
// Make the marks from `mark` on those of box b, in place of any it had.
fn math_keep(es: Es&, b: i64, mark: i64) {
    let n = es.math_tmp.len - mark;
    if n == 0 { if es.boxes[b].ext >= 0 { es.b_ext[es.boxes[b].ext].marks_n = 0; } return; }
    let at = bx_ext_at(es, b);
    if es.b_ext[at].marks < 0 || es.b_ext[at].marks_room < n {
        es.b_ext[at].marks = es.math_marks.len as i32;
        es.b_ext[at].marks_room = n as i32;
        es.math_marks.resize(es.math_marks.len + n, MathMark {});
    }
    es.b_ext[at].marks_n = n as i32;
    for i in n { es.math_marks[es.b_ext[at].marks + i] = es.math_tmp[mark + i]; }
    es.math_tmp.resize(mark);
}
// The width of an operator, or -1 for that of its text.
fn math_op_width(es: Es&, b: i64) -> f64 {
    let st = es.boxes[b].st as i64;
    let op = math_op(es, b);
    if op.c < 0 { return -1.0; }
    let face, g = math_face(es, st, op.c);
    if g == 0 { return -1.0; }
    let size = s_fs(es, st);
    if math_upright(op) { return math_widest(es, face, g, size); }
    if (op.flags & MO_LARGE) == 0 || !math_big(es, st) || math_construction(es, face, g, false) < 0 { return -1.0; }
    let mark = es.math_tmp.len;
    let m = math_stretch(es, face, g, size, math_constant(es, face, MC_BIG_OP) * size / es.faces[face].upem, false);
    es.math_tmp.resize(mark);
    return m.w;
}
fn math_slant_of(es: Es&, c: i64) -> f64 {
    let core = math_core(es, c);
    if core < 0 || (math_op(es, core).flags & MO_LARGE) == 0 || es.boxes[core].ext < 0 { return 0.0; }
    let x = es.b_ext[es.boxes[core].ext];
    return if x.marks_n > 0 { x.math_slant as f64 } else { 0.0 };
}

// ------------------------------------------------------------------ layout
// Is the script of an operator with limits next to it here?
fn math_beside(es: Es&, b: i64) -> bool {
    if math_big(es, es.boxes[b].st) { return false; }
    let core = math_core(es, b);
    return core >= 0 && (math_op(es, core).flags & MO_MOVABLE) != 0;
}
// Lay out child c in a space cw wide, and add it to es.math_kids.
recursive fn math_kid(es: Es&, c: i64, cw: f64, ch: f64, fit: MathFit) {
    // How an operator was last stretched isn't part of what layouts are
    // kept for.
    if math_core(es, c) >= 0 {
        let hit = es.math_fits.get(c);
        var same = false;
        if hit { let was: MathFit = hit; same = was.on == fit.on && was.up == fit.up && was.down == fit.down; }
        if !same {
            if es.boxes[c].lay >= 0 { es.b_lay[es.boxes[c].lay].lw = -1.0e9; }
            es.math_fits.insert(c, fit);
        }
        es.math_fit = fit;
    }
    let kept = es.math_fit;
    es.math_fit = MathFit {};
    box_edges(es, c, cw);
    let ml = bx_ml(es, c);
    let mr = bx_mr(es, c);
    var w = fit_width(es, c, cw, max(0.0, cw - ml - mr));
    // What is around a stretched operator is as wide as that.
    if kept.on == 2 && es.boxes[c].kind == BX_MATH && s_auto(es, es.boxes[c].st, X_WIDTH) { w = max(w, kept.up); }
    es.math_fit = kept;
    lay(es, c, w, -1.0, ch);
    es.math_fit = MathFit {};
    let base = bx_b0(es, c);
    let up = if base >= 0.0 { base } else { es.boxes[c].h };
    es.math_kids.push(MathKid { box: c, w: es.boxes[c].w + ml + mr, up: up + bx_mt(es, c), down: es.boxes[c].h - up + bx_mb(es, c) });
}
// Lay out the children of a row, from `mark` on in es.math_kids; how far they
// go across, up and down.
recursive fn math_row(es: Es&, b: i64, cw: f64, ch: f64, fit: MathFit) -> f64, f64, f64 {
    let mark = es.math_kids.len;
    let own = math_tag(es, b) != MG_MATH && math_core(es, b) >= 0;
    var up = 0.0;
    var down = 0.0;
    var plain = false;
    var tall = false;
    var c = math_first(es, b);
    while c >= 0 {
        let at = es.math_kids.len;
        let core = math_core(es, c);
        let stands = core >= 0 && math_upright(math_op(es, core));
        if stands { tall = true; }
        if fit.on != 0 { math_kid(es, c, cw, ch, fit); }
        else if stands { es.math_kids.push(MathKid { box: c }); }
        else {
            math_kid(es, c, cw, ch, MathFit {});
            up = max(up, es.math_kids[at].up);
            down = max(down, es.math_kids[at].down);
            plain = true;
        }
        let l, r = math_around(es, b, c, own);
        es.math_kids[at].before = l;
        es.math_kids[at].after = r;
        c = math_after(es, c);
    }
    let end = es.math_kids.len;
    if tall && fit.on == 0 {
        // One alone already has the size it sets.
        let alone = !plain && end == mark + 1 && math_core(es, es.math_kids[mark].box) != es.math_kids[mark].box;
        if !plain && !alone {
            // Nothing else sets the size, so the operators do.
            for i in mark..end {
                math_kid(es, es.math_kids[i].box, cw, ch, MathFit {});
                let k = es.math_kids[es.math_kids.len - 1];
                up = max(up, k.up);
                down = max(down, k.down);
                es.math_kids.resize(end);
            }
        }
        if alone {
            let k = es.math_kids[mark];
            math_kid(es, k.box, cw, ch, MathFit {});
            var x = es.math_kids[end];
            x.before = k.before;
            x.after = k.after;
            es.math_kids.resize(end);
            es.math_kids[mark] = x;
        }
        for i in mark..(if alone { mark } else { end }) {
            let k = es.math_kids[i];
            let core = math_core(es, k.box);
            if core < 0 || !math_upright(math_op(es, core)) { continue; }
            math_kid(es, k.box, cw, ch, MathFit { on: 1, up: up, down: down });
            var x = es.math_kids[es.math_kids.len - 1];
            x.before = k.before;
            x.after = k.after;
            es.math_kids.resize(end);
            es.math_kids[i] = x;
        }
    }
    var x = 0.0;
    up = 0.0;
    down = 0.0;
    for i in mark..end {
        let k = es.math_kids[i];
        x += k.before;
        es.math_kids[i].x = x;
        x += k.w + k.after;
        up = max(up, k.up);
        down = max(down, k.down);
    }
    return x, up, down;
}
fn math_rule(es: Es&, x: f64, y: f64, w: f64, h: f64) {
    if h > 0.0 && w > 0.0 { es.math_tmp.push(MathMark { x: x, y: y, w: w, size: h }); }
}
fn math_line(es: Es&, b: i64) -> f64 {
    let st = es.boxes[b].st as i64;
    let own = math_measure(es, st, MC_FRAC_RULE);
    let v, ok = math_length(es, es.boxes[b].node, st, "linethickness", own);
    return if ok { max(0.0, v) } else { own };
}
// Raise the script pairs from es.math_kids[lo] on, one below and one above,
// or just one of either: how far down and up they go from the baseline.
fn math_scripts(es: Es&, st: i64, base: MathKid, lo: i64, hi: i64, below: bool, above: bool) -> f64, f64 {
    var sub = 0.0;
    var sup = 0.0;
    if below { sub = max(math_measure(es, st, MC_SUB_SHIFT), base.down + math_measure(es, st, MC_SUB_DROP)); }
    if above { sup = max(math_measure(es, st, if math_low(es, st) { MC_SUP_SHIFT_LOW } else { MC_SUP_SHIFT }), base.up - math_measure(es, st, MC_SUP_DROP)); }
    let top = math_measure(es, st, MC_SUB_TOP_MAX);
    let bottom = math_measure(es, st, MC_SUP_BOTTOM_MIN);
    var i = lo;
    while i < hi {
        if below { sub = max(sub, es.math_kids[i].up - top); }
        if above { sup = max(sup, es.math_kids[if below { i + 1 } else { i }].down + bottom); }
        i += if below && above { 2 } else { 1 };
    }
    if !below || !above { return sub, sup; }
    let least = math_measure(es, st, MC_SUBSUP_GAP);
    let highest = math_measure(es, st, MC_SUP_BOTTOM_MAX);
    i = lo;
    while i < hi {
        let gap = sup - es.math_kids[i + 1].down + sub - es.math_kids[i].up;
        if gap < least {
            let lift = min(least - gap, max(0.0, highest - (sup - es.math_kids[i + 1].down)));
            sup += lift;
            sub += least - gap - lift;
        }
        i += 2;
    }
    return sub, sup;
}
// Lay out a box with math display; how high its content is.
recursive fn lay_math(es: Es&, b: i64, cw: f64, ch: f64) -> f64 {
    let fit = es.math_fit;
    es.math_fit = MathFit {};
    let st = es.boxes[b].st as i64;
    let node = es.boxes[b].node as i64;
    let mark = es.math_kids.len;
    let marks = es.math_tmp.len;
    let big = math_big(es, st);
    let rtl = is_rtl(es, b);
    let px = bx_bl(es, b) + bx_pl(es, b);
    let py = bx_bt(es, b) + bx_pt(es, b);
    var kind = math_layout(es, b);
    if kind >= MG_UNDER && kind <= MG_UNDEROVER && math_beside(es, b) { kind = if kind == MG_UNDER { MG_SUB } else if kind == MG_OVER { MG_SUP } else { MG_SUBSUP }; }
    let none = MathFit {};
    var up = 0.0;
    var down = 0.0;
    if kind == MG_ROW {
        let w, u, d = math_row(es, b, cw, ch, fit);
        up = u;
        down = d;
        // A formula on its own is in the middle.
        if math_tag(es, b) == MG_MATH && !es.boxes[b].inl && w < cw {
            for i in mark..es.math_kids.len { es.math_kids[i].x += (cw - w) / 2.0; }
        } else if es.boxes[b].anon && w < cw {
            // What a cell holds is where its text would be.
            let to = s_kw(es, st, X_TEXT_ALIGN);
            let by = if to == W_CENTER { (cw - w) / 2.0 } else if to == W_END || to == (if rtl { W_LEFT } else { W_RIGHT }) { cw - w } else { 0.0 };
            for i in mark..es.math_kids.len { es.math_kids[i].x += by; }
        }
    } else if kind == MG_SPACE {
        let h, _has_h = math_length(es, node, st, "height", -1.0e300);
        let d, _has_d = math_length(es, node, st, "depth", -1.0e300);
        up = max(0.0, h);
        down = max(0.0 - up, d);
    } else if kind == MG_PADDED {
        let w, u, d = math_row(es, b, cw, ch, fit);
        let _w = w;
        let h, has_h = math_length(es, node, st, "height", -1.0e300);
        let e, has_d = math_length(es, node, st, "depth", -1.0e300);
        up = if has_h { max(0.0, h) } else { u };
        down = if has_d { max(0.0, e) } else { d };
        let dx, _has_x = math_length(es, node, st, "lspace", -1.0e300);
        let dy, _has_y = math_length(es, node, st, "voffset", -1.0e300);
        for i in mark..es.math_kids.len { es.math_kids[i].x += max(0.0, dx); es.math_kids[i].rise = dy; }
    } else if kind == MG_FRAC {
        let top = math_first(es, b);
        math_kid(es, top, cw, ch, fit);
        math_kid(es, math_after(es, top), cw, ch, none);
        let num = es.math_kids[mark];
        let den = es.math_kids[mark + 1];
        let line = math_line(es, b);
        let axis = math_measure(es, st, MC_AXIS);
        var rise = 0.0;
        var fall = 0.0;
        if line > 0.0 {
            rise = max(math_measure(es, st, if big { MC_NUM_SHIFT_BIG } else { MC_NUM_SHIFT }), axis + line / 2.0 + math_measure(es, st, if big { MC_NUM_GAP_BIG } else { MC_NUM_GAP }) + num.down);
            fall = max(math_measure(es, st, if big { MC_DEN_SHIFT_BIG } else { MC_DEN_SHIFT }), line / 2.0 - axis + math_measure(es, st, if big { MC_DEN_GAP_BIG } else { MC_DEN_GAP }) + den.up);
        } else {
            rise = math_measure(es, st, if big { MC_STACK_TOP_BIG } else { MC_STACK_TOP });
            fall = math_measure(es, st, if big { MC_STACK_BOTTOM_BIG } else { MC_STACK_BOTTOM });
            let short = math_measure(es, st, if big { MC_STACK_GAP_BIG } else { MC_STACK_GAP }) - (rise - num.down + fall - den.up);
            if short > 0.0 { rise += short / 2.0; fall += short / 2.0; }
        }
        up = max(rise + num.up, den.up - fall);
        down = max(num.down - rise, fall + den.down);
        es.math_kids[mark].rise = rise;
        es.math_kids[mark + 1].rise = 0.0 - fall;
        for i in 2 { es.math_kids[mark + i].x = (cw - es.math_kids[mark + i].w) / 2.0; }
        math_rule(es, 0.0, axis + line / 2.0, cw, line);
    } else if kind == MG_SQRT || kind == MG_ROOT {
        var w = 0.0;
        var u = 0.0;
        var d = 0.0;
        if kind == MG_SQRT { w, u, d = math_row(es, b, cw, ch, none); }
        else {
            math_kid(es, math_first(es, b), cw, ch, none);
            w = es.math_kids[mark].w; u = es.math_kids[mark].up; d = es.math_kids[mark].down;
            math_kid(es, math_after(es, math_first(es, b)), cw, ch, none);
        }
        let line = math_measure(es, st, MC_ROOT_RULE);
        let extra = math_measure(es, st, MC_ROOT_EXTRA);
        let gap = math_measure(es, st, if big { MC_ROOT_GAP_BIG } else { MC_ROOT_GAP });
        let need = u + d + gap + line;
        let face, g = math_face(es, st, 0x221A);
        let first = es.math_tmp.len;
        var sign = MathGlyph {};
        if g != 0 { sign = math_stretch(es, face, g, s_fs(es, st), need, false); }
        let tall = sign.up + sign.down;
        up = u + gap + line + extra;
        down = max(d, tall - (u + gap + line));
        var x = 0.0;
        if kind == MG_ROOT {
            let index = es.math_kids[mark + 1];
            let before = max(0.0, math_measure(es, st, MC_ROOT_BEFORE));
            let after = max(0.0 - index.w, math_measure(es, st, MC_ROOT_AFTER));
            let own = style_face(es, st);
            let share = if es.faces[own].math != 0 { math_constant(es, own, MC_ROOT_RAISE) / 100.0 } else { 0.6 };
            let rise = share * tall - down + index.down;
            es.math_kids[mark + 1].x = before;
            es.math_kids[mark + 1].rise = rise;
            x = before + index.w + after;
            up = max(up, rise + index.up);
        }
        for i in first..es.math_tmp.len {
            es.math_tmp[i].x += if rtl { cw - x - sign.w } else { x };
            es.math_tmp[i].y += u + gap + line - sign.up;
        }
        x += sign.w;
        for i in mark..(if kind == MG_ROOT { mark + 1 } else { es.math_kids.len }) { es.math_kids[i].x += x; }
        math_rule(es, if rtl { cw - x - w } else { x }, u + gap + line, w, line);
    } else if kind == MG_UNDER || kind == MG_OVER || kind == MG_UNDEROVER {
        // Children that stretch sideways are as wide as the widest other.
        var c = math_first(es, b);
        var widest = 0.0;
        var plain = false;
        for pass in 2 {
            if pass == 1 && plain { break; }
            c = math_first(es, b);
            while c >= 0 {
                let core = math_core(es, c);
                let stretches = core >= 0 && math_sideways(math_op(es, core));
                if pass == 0 && !stretches {
                    math_kid(es, c, cw, ch, if c == math_first(es, b) { fit } else { none });
                    widest = max(widest, es.math_kids[es.math_kids.len - 1].w);
                    es.math_kids.resize(mark);
                    plain = true;
                } else if pass == 1 {
                    // Laying these out twice at every level would add up.
                    box_edges(es, c, cw);
                    let _lo, hi = intrinsic(es, c);
                    widest = max(widest, hi + bx_ml(es, c) + bx_mr(es, c));
                }
                c = math_after(es, c);
            }
        }
        if fit.on == 2 { widest = max(widest, fit.up); }
        c = math_first(es, b);
        while c >= 0 {
            let core = math_core(es, c);
            let stretches = core >= 0 && math_sideways(math_op(es, core));
            math_kid(es, c, cw, ch, if stretches { MathFit { on: 2, up: widest } } else if c == math_first(es, b) { fit } else { none });
            c = math_after(es, c);
        }
        let base = es.math_kids[mark];
        let core = math_core(es, base.box);
        var flags: i64 = 0;
        if core >= 0 { flags = math_op(es, core).flags; }
        let large = (flags & MO_LARGE) != 0;
        let bars = !large && (core < 0 || (flags & MO_STRETCHY) == 0 || (flags & MO_WIDE) == 0);
        let slant = if large { math_slant_of(es, base.box) } else { 0.0 };
        up = base.up;
        down = base.down;
        let has_over = kind != MG_UNDER;
        let has_under = kind != MG_OVER;
        if has_over {
            let i = if has_under { mark + 2 } else { mark + 1 };
            let k = es.math_kids[i];
            var gap = 0.0;
            var extra = 0.0;
            if bars {
                extra = math_measure(es, st, MC_OVERBAR_EXTRA);
                if math_flag(es, node, "accent") == 1 { gap = max(0.0, math_measure(es, st, MC_ACCENT_BASE) - base.up); }
                else { gap = math_measure(es, st, MC_OVERBAR_GAP); }
            } else {
                gap = max(math_measure(es, st, if large { MC_UPPER_GAP } else { MC_STRETCH_ABOVE }), math_measure(es, st, if large { MC_UPPER_RISE } else { MC_STRETCH_TOP }) - k.down);
            }
            es.math_kids[i].rise = base.up + gap + k.down;
            up = base.up + gap + k.down + k.up + extra;
        }
        if has_under {
            let k = es.math_kids[mark + 1];
            var gap = 0.0;
            var extra = 0.0;
            if bars {
                extra = math_measure(es, st, MC_UNDERBAR_EXTRA);
                if math_flag(es, node, "accentunder") != 1 { gap = math_measure(es, st, MC_UNDERBAR_GAP); }
            } else {
                gap = max(math_measure(es, st, if large { MC_LOWER_GAP } else { MC_STRETCH_BELOW }), math_measure(es, st, if large { MC_LOWER_DROP } else { MC_STRETCH_BOTTOM }) - k.up);
            }
            es.math_kids[mark + 1].rise = 0.0 - (base.down + gap + k.up);
            down = base.down + gap + k.up + k.down + extra;
        }
        for i in mark..es.math_kids.len {
            var x = (cw - es.math_kids[i].w) / 2.0;
            if i > mark { x += if has_under && i == mark + 1 { 0.0 - slant / 2.0 } else { slant / 2.0 }; }
            es.math_kids[i].x = x;
        }
    } else {
        // Scripts: the base, then what comes after it and before it.
        var c = math_first(es, b);
        math_kid(es, c, cw, ch, fit);
        c = math_after(es, c);
        var pre: i64 = -1;
        var skipped: i64 = -1;
        while c >= 0 {
            if kind == MG_MULTI && math_tag(es, c) == MG_PRE { pre = es.math_kids.len; skipped = c; } else { math_kid(es, c, cw, ch, none); }
            c = math_after(es, c);
        }
        let end = es.math_kids.len;
        if pre < 0 { pre = end; }
        let base = es.math_kids[mark];
        let below = kind != MG_SUP;
        let above = kind != MG_SUB;
        let sub, sup = math_scripts(es, st, base, mark + 1, end, below, above);
        let space = math_measure(es, st, MC_SCRIPT_SPACE);
        let slant = math_slant_of(es, base.box);
        let step = if below && above { 2 } else { 1 };
        up = base.up;
        down = base.down;
        var x = 0.0;
        for side in 2 {
            if side == 1 { es.math_kids[mark].x = x; x += base.w; }
            var i = if side == 0 { pre } else { mark + 1 };
            let last = if side == 0 { end } else { pre };
            while i < last {
                var w = 0.0;
                for j in step { w = max(w, es.math_kids[i + j].w); }
                if side == 0 { x += space; }
                for j in step {
                    let k = es.math_kids[i + j];
                    let low = below && j == 0;
                    // Before the base they end at the same place.
                    es.math_kids[i + j].x = if side == 0 { x + w - k.w } else if low { x - slant } else { x };
                    let rise = if low { 0.0 - sub } else { sup };
                    es.math_kids[i + j].rise = rise;
                    up = max(up, k.up + rise);
                    down = max(down, k.down - rise);
                }
                x += w;
                if side == 1 { x += space; }
                i += step;
            }
        }
        if skipped >= 0 {
            box_edges(es, skipped, cw);
            lay(es, skipped, hedge(es, skipped), -1.0, ch);
            // It is on the baseline, where the base starts.
            let edge = if rtl { cw - es.math_kids[mark].x - es.boxes[skipped].w } else { es.math_kids[mark].x };
            es.boxes[skipped].x = px + edge;
            es.boxes[skipped].y = py + up - max(0.0, bx_b0(es, skipped));
        }
    }
    for i in mark..es.math_kids.len {
        let k = es.math_kids[i];
        let left = if rtl { cw - k.x - k.w } else { k.x };
        es.boxes[k.box].x = px + left + bx_ml(es, k.box);
        es.boxes[k.box].y = py + up - k.rise - k.up + bx_mt(es, k.box);
    }
    es.math_kids.resize(mark);
    for i in marks..es.math_tmp.len { es.math_tmp[i].x += px; es.math_tmp[i].y = py + up - es.math_tmp[i].y; }
    math_keep(es, b, marks);
    var c = es.boxes[b].first;
    while c >= 0 { if es.boxes[c].out >= 3 { bx_set_sux(es, c, if rtl { px + cw } else { px }); bx_set_suy(es, c, py); } c = es.boxes[c].next; }
    bx_set_b0(es, b, py + up);
    bx_set_b1(es, b, py + up);
    return max(0.0, up + down);
}
// The narrowest and widest a box with math display would be.
recursive fn math_intrinsic(es: Es&, b: i64) -> f64, f64 {
    let st = es.boxes[b].st as i64;
    var kind = math_layout(es, b);
    if kind == MG_SPACE { return 0.0, 0.0; }
    if kind == MG_PADDED {
        let w, ok = math_length(es, es.boxes[b].node, st, "width", -1.0e300);
        if ok { return max(0.0, w), max(0.0, w); }
    }
    if kind >= MG_UNDER && kind <= MG_UNDEROVER && math_beside(es, b) { kind = if kind == MG_UNDER { MG_SUB } else if kind == MG_OVER { MG_SUP } else { MG_SUBSUP }; }
    let own = math_tag(es, b) != MG_MATH && math_core(es, b) >= 0;
    let row = kind == MG_ROW || kind == MG_SQRT || kind == MG_PADDED;
    let space = math_measure(es, st, MC_SCRIPT_SPACE);
    var lo = 0.0;
    var hi = 0.0;
    var pair_lo = 0.0;
    var pair_hi = 0.0;
    var i: i64 = 0;
    var c = math_first(es, b);
    while c >= 0 {
        if kind == MG_MULTI && math_tag(es, c) == MG_PRE { c = math_after(es, c); continue; }
        box_edges(es, c, 0.0);
        var a, z = intrinsic(es, c);
        let m = bx_ml(es, c) + bx_mr(es, c);
        a += m;
        z += m;
        if row {
            let l, r = math_around(es, b, c, own);
            lo += a + l + r;
            hi += z + l + r;
        } else if kind == MG_FRAC || kind >= MG_UNDER { lo = max(lo, a); hi = max(hi, z); }
        else if kind == MG_ROOT {
            if i == 1 {
                let before = max(0.0, math_measure(es, st, MC_ROOT_BEFORE));
                let after = math_measure(es, st, MC_ROOT_AFTER);
                a += before + max(0.0 - a, after);
                z += before + max(0.0 - z, after);
            }
            lo += a; hi += z;
        }
        else if i == 0 { lo += a; hi += z; }
        else if kind == MG_SUB || kind == MG_SUP { lo += a + space; hi += z + space; }
        else if i % 2 == 1 { pair_lo = a; pair_hi = z; }
        else { lo += max(pair_lo, a) + space; hi += max(pair_hi, z) + space; }
        i += 1;
        c = math_after(es, c);
    }
    if kind == MG_SQRT || kind == MG_ROOT {
        let face, g = math_face(es, st, 0x221A);
        if g != 0 { let w = math_widest(es, face, g, s_fs(es, st)); lo += w; hi += w; }
    }
    return lo, hi;
}

// ---------------------------------------------------------------- painting
fn draw_math(es: Es&, b: i64, ax: f64, ay: f64) {
    let st = es.boxes[b].st as i64;
    if s_kw(es, st, X_VISIBILITY) != W_VISIBLE { return; }
    let x = es.b_ext[es.boxes[b].ext];
    let color = s_color(es, st, X_COLOR);
    let a = ((color & 255) as f64) / 255.0;
    if a <= 0.0 { return; }
    for i in x.marks_n {
        let m = es.math_marks[x.marks + i];
        if m.face < 0 {
            let top = r0(dev_y(es, ay + m.y));
            let left = r0(dev_x(es, ax + m.x));
            let right = r0(dev_x(es, ax + m.x + m.w));
            // Even the thinnest line is a pixel thick.
            fill_rect(es, left, top, right, top + max(1.0, r0(m.size * es.p_s)), color, 1.0);
            continue;
        }
        draw_glyph(es, m.face, m.g, m.size * es.p_s, dev_x(es, ax + m.x), dev_y(es, ay + m.y), color, a);
    }
}
fn draw_glyph(es: Es&, face: i64, g: i64, size: f64, x: f64, y: f64, color: i64, a: f64) {
    if es.record_spans { es.span_failed = true; return; }
    let q = floor(x * 4.0 + 0.5);
    let ix = floor(q / 4.0);
    let gi = glyph_image(es, face, g, size, (q - ix * 4.0) as! i64);
    let m = es.gimgs[gi];
    let gx = (ix as! i64) + m.left;
    let gy = (r0(y) as! i64) - m.top;
    for yy in max(0, es.cy0 - gy)..min(m.h, es.cy1 - gy) {
        for xx in max(0, es.cx0 - gx)..min(m.w, es.cx1 - gx) {
            let cov = es.gcov[m.at + yy * m.w + xx] as f64;
            if cov > 0.0 { blend(es, gx + xx, gy + yy, color, a * cov / 255.0); }
        }
    }
}
