// The absolute pass over the box tree (positions, clips, scrolling), the
// display list, hit testing, and the natives and queries built on them.
import ks_snap;
import ks_layout;
import ks_motion;

const SF_POS: i64 = 1;
const SF_XFORM: i64 = 2;
const SF_FILTER: i64 = 4;
const SF_FIX_BLK: i64 = 8;
const SF_EFFECTS: i64 = 16;
const SF_ZINDEX: i64 = 32;
const SF_OVF: i64 = 64;
const SF_BLEND: i64 = 128;

var dl_has_layer: bool = true;
var dl_has_float: bool = true;

// Retained declarations live on the style, outside the shared value row.
fn perspective_value(es: const Es&, st: i64) -> i64 {
    if !es.styles[st].deep { return W_NONE; }
    let v, _owner = style_kept(es, es.cvars[..], es.styles[..], st, [W_PERSPECTIVE, W_WEBKIT_PERSPECTIVE], false, false);
    if v < 0 || es.cvars[v].val < 0 { return W_NONE; }
    return es.cvars[v].val;
}
// What a transition can capture is painted as a whole, also without one.
fn transition_named(es: const Es&, st: i64) -> bool {
    let v, _owner = style_kept(es, es.cvars[..], es.styles[..], st, [W_VIEW_TRANSITION_NAME], false, false);
    return v >= 0 && es.cvars[v].val >= 0 && !str_eq_ascii(es, es.cvars[v].val, "none");
}
// Is b the box of an element that a transition has captured?
fn captured_box(es: const Es&, b: i64) -> bool {
    if es.vt_caps.count == 0 { return false; }
    let q = es.boxes[b];
    return !q.anon && q.node >= 0 && q.kind != BX_TEXT && es.nodes[q.node].box == b && es.vt_caps.contains(q.node as i64);
}
// ::view-transition contains what is positioned in it, however it is itself.
fn transition_root(es: const Es&, n: i64) -> bool {
    return n >= 0 && es.nodes[n].ns == NS_VT && (es.nodes[n].parent < 0 || es.nodes[es.nodes[n].parent].ns != NS_VT);
}
// An element that a transition is in has layout containment.
fn transition_scope(es: const Es&, n: i64) -> bool { return n >= 0 && es.vt_types.contains(n) && n != doc_element(es); }
fn style_flags(es: const Es&, st: i64) -> i64 {
    var fl = style_row_flags(es, st);
    if es.vts.len > 0 && st >= 0 && transition_root(es, es.styles[st].node as i64) { fl = fl | SF_POS; }
    if es.vt_types.count > 0 && st >= 0 && transition_scope(es, es.styles[st].node as i64) { fl = fl | SF_FIX_BLK; }
    if st < 0 || !es.styles[st].deep { return fl; }
    let more = if transition_named(es, st) { fl | SF_EFFECTS } else { fl };
    return if str_eq_ascii(es, perspective_value(es, st), "none") { more } else { more | SF_FIX_BLK };
}
fn style_row_flags(es: const Es&, st: i64) -> i64 {
    if st < 0 { return 0; }
    let row = es.styles[st].values / NX;
    if row < style_row_cache.len && style_row_cache[row].sgen == style_row_gen { return style_row_cache[row].sflags; }
    var fl: i64 = 0;
    if s_kw(es, st, X_POSITION) != W_STATIC { fl = fl | SF_POS; }
    if sv(es, st, X_TRANSFORM).k == CV_STR { fl = fl | SF_XFORM; }
    let flt = sv(es, st, X_FILTER).k == CV_STR || sv(es, st, X_BACKDROP_FILTER).k == CV_STR;
    if flt || s_says(es, st, X_WILL_CHANGE, "filter") { fl = fl | SF_FILTER; }
    let held = contained(es, st);
    if held & (HOLD_LAYOUT | HOLD_PAINT) != 0 || s_says(es, st, X_WILL_CHANGE, "transform") || s_says(es, st, X_WILL_CHANGE, "perspective") { fl = fl | SF_FIX_BLK; }
    let blend = s_kw(es, st, X_MIX_BLEND_MODE) != W_NORMAL;
    if blend { fl = fl | SF_BLEND; }
    if s_num(es, st, X_OPACITY, 1.0) < 1.0 || blend || s_kw(es, st, X_ISOLATION) != W_AUTO || s_kw(es, st, X_CLIP_PATH) != W_NONE || s_kw(es, st, X_MASK_IMAGE) != W_NONE || s_kw(es, st, X_FILTER) != W_NONE || s_kw(es, st, X_BACKDROP_FILTER) != W_NONE || s_says(es, st, X_WILL_CHANGE, "clip-path") || s_says(es, st, X_WILL_CHANGE, "mix-blend-mode") || s_says(es, st, X_WILL_CHANGE, "opacity") || s_says(es, st, X_WILL_CHANGE, "filter") || s_says(es, st, X_WILL_CHANGE, "backdrop-filter") || s_says(es, st, X_WILL_CHANGE, "mask") || s_says(es, st, X_WILL_CHANGE, "isolation") || s_says(es, st, X_WILL_CHANGE, "contain") { fl = fl | SF_EFFECTS; }
    if sv(es, st, X_Z_INDEX).k == CV_NUM { fl = fl | SF_ZINDEX; }
    if s_kw(es, st, X_OVERFLOW_Y) != W_VISIBLE || s_kw(es, st, X_OVERFLOW_X) != W_VISIBLE || held & HOLD_PAINT != 0 { fl = fl | SF_OVF; }
    if row >= style_row_cache.len { style_row_cache.resize(row + 1, StyleRowCache {}); }
    style_row_cache[row].sflags = fl;
    style_row_cache[row].sgen = style_row_gen;
    return fl;
}

fn positioned(es: const Es&, b: i64) -> bool { return !es.boxes[b].anon && es.boxes[b].kind != BX_TEXT && (style_flags(es, es.boxes[b].st) & SF_POS) != 0; }
// Ruby text uses an internal block for line layout, but remains
// non-transformable like the other inline ruby parts.
fn takes_transform(es: const Es&, b: i64, st: i64, flags: i64) -> bool {
    return es.boxes[b].kind != BX_INLINE && (es.styles[st].parts || (flags & SF_XFORM) != 0) && !ruby_text(es, b);
}
fn transformed(es: const Es&, b: i64) -> bool {
    if es.boxes[b].anon || es.boxes[b].kind == BX_TEXT || es.boxes[b].kind == BX_INLINE { return false; }
    let st = es.boxes[b].st;
    return takes_transform(es, b, st, style_flags(es, st));
}
// Does a property's text have a word in it?
fn s_says(es: const Es&, st: i64, p: i64, w: const u8[:]) -> bool {
    let v = sv(es, st, p);
    if v.k != CV_STR && v.k != CV_KW { return false; }
    let s = es.strs[v.s];
    var i: i64 = 0;
    while i + w.len <= s.len {
        var k: i64 = 0;
        while k < w.len && (es.units[s.start + i + k] as i64 | 32) == w[k] as i64 { k += 1; }
        if k == w.len { return true; }
        i += 1;
    }
    return false;
}
// Does b hold the fixed boxes in it?
fn holds_fixed_with_flags(es: const Es&, b: i64, st: i64, flags: i64) -> bool {
    return (flags & SF_FILTER) != 0 || takes_transform(es, b, st, flags) ||
        ((flags & SF_FIX_BLK) != 0 && es.boxes[b].kind != BX_INLINE && !ruby_text(es, b));
}
fn holds_fixed(es: const Es&, b: i64) -> bool {
    if es.boxes[b].anon || es.boxes[b].kind == BX_TEXT { return false; }
    let st = es.boxes[b].st;
    return holds_fixed_with_flags(es, b, st, style_flags(es, st));
}
fn tm_mul(es: Es&, a: f64, b: f64, c: f64, d: f64, e: f64, f: f64) {
    let ma = es.tm[0]; let mb = es.tm[1]; let mc = es.tm[2]; let md = es.tm[3]; let me = es.tm[4]; let mf = es.tm[5];
    es.tm[0] = ma * a + mc * b;
    es.tm[1] = mb * a + md * b;
    es.tm[2] = ma * c + mc * d;
    es.tm[3] = mb * c + md * d;
    es.tm[4] = ma * e + mc * f + me;
    es.tm[5] = mb * e + md * f + mf;
    tm3_mul(es, [a, b, 0.0, 0.0, c, d, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, e, f, 0.0, 1.0]);
}
fn mat_times(a: f64[16], b: f64[16]) -> f64[16] {
    var m: f64[16] = [0.0; 16];
    for c in 4 { for r in 4 { m[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]; } }
    return m;
}
fn mat_one() -> f64[16] { return [1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0]; }
fn mat_move(x: f64, y: f64, z: f64) -> f64[16] { var m = mat_one(); m[12] = x; m[13] = y; m[14] = z; return m; }
fn tm3_mul(es: Es&, b: f64[16]) { es.tm3 = mat_times(es.tm3, b); }
// A transform of depth: what of it shows flat goes into es.tm.
fn tm3_deep(es: Es&, b: f64[16]) {
    tm3_mul(es, b);
    let m = es.tm3;
    es.tm = [m[0], m[1], m[4], m[5], m[12], m[13]];
}
fn tm_reset(es: Es&) { es.tm_motion = false; es.tm = [1.0, 0.0, 0.0, 1.0, 0.0, 0.0]; es.tm3 = mat_one(); }
// Reduce rotations in degrees before converting the remaining angle
// to radians. Reflect odd octants so sin and cos share the same range.
// Equal components on a diagonal keep opposite rotations exact.
fn turn_pair(degrees: f64) -> f64, f64 {
    let factor = 0.017453292519943295;
    let n = floor(degrees / 45.0);
    if !(abs_f(n) < 9007199254740992.0) { return m_cos(degrees * factor), m_sin(degrees * factor); }
    let octant = (n as! i64) & 7;
    let odd = (octant & 1) != 0;
    let r = degrees - n * 45.0;
    let a = if odd { 45.0 - r } else { r };
    let c = if a == 45.0 { 0.7071067811865476 } else { m_cos(a * factor) };
    let s = if a == 45.0 { c } else { m_sin(a * factor) };
    let x = if odd { s } else { c };
    let y = if odd { c } else { s };
    if octant < 2 { return x, y; }
    if octant < 4 { return -y, x; }
    if octant < 6 { return -x, -y; }
    return y, -x;
}
// Turned by r about the axis (x, y, z).
fn mat_turn(x0: f64, y0: f64, z0: f64, r: f64) -> f64[16] {
    var m = mat_one();
    let long = sqrt(x0 * x0 + y0 * y0 + z0 * z0);
    if long == 0.0 { return m; }
    let x = x0 / long; let y = y0 / long; let z = z0 / long;
    let c, s = turn_pair(r); let k = 1.0 - c;
    m[0] = c + x * x * k; m[1] = y * x * k + z * s; m[2] = z * x * k - y * s;
    m[4] = x * y * k - z * s; m[5] = c + y * y * k; m[6] = z * y * k + x * s;
    m[8] = x * z * k + y * s; m[9] = y * z * k - x * s; m[10] = c + z * z * k;
    return m;
}
// Seen from d in front; not at all where it's none.
fn mat_view(d: f64) -> f64[16] { var m = mat_one(); if d >= 0.0 { m[11] = 0.0 - 1.0 / max(d, 1.0); } return m; }
fn tm_angle(es: const Es&, t: VTok) -> f64 {
    let pi = 3.14159265358979323846;
    if t.t == VT_DIM {
        if t.s == U_RAD { return t.a; }
        if t.s == U_TURN { return t.a * 2.0 * pi; }
        if t.hi - t.lo > 4 && es.units[t.hi - 4] as i64 == 'g' && es.units[t.hi - 3] as i64 == 'r' { return t.a * pi / 200.0; }
    }
    return t.a * pi / 180.0;
}
// Rotation angles stay in degrees until the quadrant has been chosen.
fn tm_turn(es: Es&, t: VTok, fs: f64) -> f64 {
    if t.t != VT_FUNC { return css_degrees(t); }
    let d = css_calc_tok(es, t, fs, 0.0);
    if d - d != 0.0 { return 0.0; }
    return d;
}
fn name_is(es: const Es&, s: i64, t: const u8[:]) -> bool { return str_eq_ascii(es, s, t); }
// A CSS layout box uses the content box for both content-box and
// fill-box. Other transform-box values refer to its border box.
fn content_transform(es: Es&, st: i64) -> bool {
    let v = style_kept_value(es, st, atom(es, "transform-box"));
    return v.k == CV_STR && (str_eq_ascii(es, v.s, "content-box") || str_eq_ascii(es, v.s, "fill-box"));
}
// The matrix of b's transform, about its top left corner, into es.tm.
fn transform_matrix(es: Es&, b: i64) {
    tm_reset(es);
    var x = es.boxes[b];
    if content_transform(es, x.st) { x.w -= hedge(es, b); x.h -= vedge(es, b); }
    if es.styles[x.st].parts { transform_parts(es, x.st, x.w, x.h); motion_matrix(es, b); }
    if sv(es, x.st, X_TRANSFORM).k == CV_STR { transform_list(es, x.st, x.w, x.h); }
}
// What the properties that each make part of a transform say, into es.tm, for
// something w x h big.
fn transform_parts(es: Es&, st: i64, w: f64, h: f64) {
    for what in [W_TRANSLATE, W_ROTATE, W_SCALE] {
        let v, _o = style_kept(es, es.cvars[..], es.styles[..], st, [what], false, false);
        if v < 0 || es.cvars[v].val < 0 { continue; }
        let s = es.strs[es.cvars[v].val];
        let mark = es.vt.len;
        css_tokens(es, s.start, s.start + s.len);
        let fs = fs_for(es, st);
        es.cx_st = st; es.cx_lh = st; es.cx_node = es.styles[st].node;
        var g: f64[4] = [0.0; 4];
        var k: i64 = 0;
        var axis: i64 = -1;
        for i in mark..es.vt.len {
            let t = es.vt[i];
            if t.t == VT_IDENT { let a = es.strs[t.s]; if a.len == 1 { axis = es.units[a.start] as i64 | 32; } continue; }
            if t.t == VT_CHAR || k > 3 { continue; }
            if what == W_TRANSLATE { g[k] = css_finite(css_calc_tok(es, t, fs, if k == 0 { w } else if k == 1 { h } else { 0.0 })); }
            else if what == W_ROTATE && (t.t == VT_DIM || t.t == VT_FUNC && k == 0) { g[3] = tm_turn(es, t, fs); }
            else if t.t == VT_DIM && t.s == U_PCT { g[k] = t.a / 100.0; }
            else if t.t == VT_FUNC { g[k] = css_finite(css_calc_tok(es, t, fs, 1.0)); }
            else { g[k] = t.a; }
            k += 1;
        }
        es.vt.resize(mark);
        if k == 0 { continue; }
        if what == W_TRANSLATE { if g[2] != 0.0 { tm3_deep(es, mat_move(g[0], g[1], g[2])); } else { tm_mul(es, 1.0, 0.0, 0.0, 1.0, g[0], g[1]); } }
        else if what == W_SCALE {
            tm_mul(es, g[0], 0.0, 0.0, if k == 1 { g[0] } else { g[1] }, 0.0, 0.0);
            if k == 3 { var m = mat_one(); m[10] = g[2]; tm3_deep(es, m); }
        }
        else {
            if k < 4 && axis < 0 || axis == 'z' { g[0] = 0.0; g[1] = 0.0; g[2] = 1.0; }
            else if axis == 'x' { g[0] = 1.0; g[1] = 0.0; g[2] = 0.0; }
            else if axis == 'y' { g[0] = 0.0; g[1] = 1.0; g[2] = 0.0; }
            if g[0] == 0.0 && g[1] == 0.0 { if g[2] != 0.0 { let r = if g[2] < 0.0 { 0.0 - g[3] } else { g[3] }; let cc, ss = turn_pair(r); tm_mul(es, cc, ss, 0.0 - ss, cc, 0.0, 0.0); } }
            else { tm3_deep(es, mat_turn(g[0], g[1], g[2], g[3])); }
        }
    }
}
fn transform_list(es: Es&, st: i64, width: f64, height: f64) {
    let v = sv(es, st, X_TRANSFORM);
    let mark = es.vt.len;
    let s = es.strs[v.s];
    css_tokens(es, s.start, s.start + s.len);
    let end = es.vt.len;
    let fs = fs_for(es, st);
    for i in mark..end {
        let t = es.vt[i];
        if t.t != VT_FUNC { continue; }
        let m2 = es.vt.len;
        css_tokens(es, t.lo, t.hi);
        let is_len = name_is(es, t.s, "translate") || name_is(es, t.s, "translatex") || name_is(es, t.s, "translatey") || name_is(es, t.s, "translate3d") || name_is(es, t.s, "translatez") || name_is(es, t.s, "perspective");
        let only_y = name_is(es, t.s, "translatey") || name_is(es, t.s, "scaley") || name_is(es, t.s, "skewy");
        let turn = name_is(es, t.s, "rotate") || name_is(es, t.s, "rotatez") || name_is(es, t.s, "rotatex") || name_is(es, t.s, "rotatey") || name_is(es, t.s, "skew") || name_is(es, t.s, "skewx") || name_is(es, t.s, "skewy");
        var g: f64[16] = [0.0; 16];
        var k: i64 = 0;
        for j in m2..es.vt.len {
            let a = es.vt[j];
            if a.t == VT_CHAR || k >= 16 { continue; }
            es.cx_st = st; es.cx_lh = st; es.cx_node = es.styles[st].node;
            if is_len {
                var base = width;
                if k == 1 || only_y { base = height; }
                if k == 2 || a.t == VT_IDENT { base = 0.0; }
                if a.t == VT_IDENT { g[k] = -1.0; k += 1; continue; }
                if a.t == VT_FUNC { g[k] = css_finite(css_calc_tok(es, a, fs, base)); }
                else { let _k, n = raw_breadth(es, a, fs, base); g[k] = css_finite(n); }
            }
            else if turn {
                g[k] = tm_turn(es, a, fs);
                if name_is(es, t.s, "skew") || name_is(es, t.s, "skewx") || name_is(es, t.s, "skewy") { g[k] *= 0.017453292519943295; }
            }
            else if a.t == VT_DIM && a.s == U_PCT { g[k] = a.a / 100.0; }
            else if a.t == VT_FUNC { g[k] = css_finite(css_calc_tok(es, a, fs, 1.0)); }
            else { g[k] = a.a; }
            k += 1;
        }
        es.vt.resize(m2);
        if k == 0 { continue; }
        if name_is(es, t.s, "scale") || name_is(es, t.s, "scalex") || name_is(es, t.s, "scaley") || name_is(es, t.s, "scalez") || name_is(es, t.s, "scale3d") {
            for j in k { g[j] = (g[j] as f32) as f64; }
        }
        if name_is(es, t.s, "translatex") { tm_mul(es, 1.0, 0.0, 0.0, 1.0, g[0], 0.0); }
        else if name_is(es, t.s, "translatey") { tm_mul(es, 1.0, 0.0, 0.0, 1.0, 0.0, g[0]); }
        else if name_is(es, t.s, "translatez") { tm3_deep(es, mat_move(0.0, 0.0, g[0])); }
        else if name_is(es, t.s, "perspective") { tm3_deep(es, mat_view(g[0])); }
        else if is_len { if k == 3 && g[2] != 0.0 { tm3_deep(es, mat_move(g[0], g[1], g[2])); } else { tm_mul(es, 1.0, 0.0, 0.0, 1.0, g[0], g[1]); } }
        else if name_is(es, t.s, "scale") || name_is(es, t.s, "scale3d") { var sy = g[1]; if k == 1 { sy = g[0]; } tm_mul(es, g[0], 0.0, 0.0, sy, 0.0, 0.0); if k == 3 { var m = mat_one(); m[10] = g[2]; tm3_deep(es, m); } }
        else if name_is(es, t.s, "scalez") { var m = mat_one(); m[10] = g[0]; tm3_deep(es, m); }
        else if name_is(es, t.s, "scalex") { tm_mul(es, g[0], 0.0, 0.0, 1.0, 0.0, 0.0); }
        else if name_is(es, t.s, "scaley") { tm_mul(es, 1.0, 0.0, 0.0, g[0], 0.0, 0.0); }
        else if name_is(es, t.s, "rotate") || name_is(es, t.s, "rotatez") { let cc, ss = turn_pair(g[0]); tm_mul(es, cc, ss, 0.0 - ss, cc, 0.0, 0.0); }
        else if name_is(es, t.s, "rotatex") { tm3_deep(es, mat_turn(1.0, 0.0, 0.0, g[0])); }
        else if name_is(es, t.s, "rotatey") { tm3_deep(es, mat_turn(0.0, 1.0, 0.0, g[0])); }
        else if name_is(es, t.s, "rotate3d") {
            var last = es.vt[end - 1];
            let m3 = es.vt.len;
            css_tokens(es, t.lo, t.hi);
            last = es.vt[es.vt.len - 1];
            es.vt.resize(m3);
            let r = tm_turn(es, last, fs);
            if g[0] == 0.0 && g[1] == 0.0 { if g[2] != 0.0 { let q = if g[2] < 0.0 { 0.0 - r } else { r }; let cc, ss = turn_pair(q); tm_mul(es, cc, ss, 0.0 - ss, cc, 0.0, 0.0); } }
            else { tm3_deep(es, mat_turn(g[0], g[1], g[2], r)); }
        }
        else if name_is(es, t.s, "skew") { tm_mul(es, 1.0, m_tan(g[1]), m_tan(g[0]), 1.0, 0.0, 0.0); }
        else if name_is(es, t.s, "skewx") { tm_mul(es, 1.0, 0.0, m_tan(g[0]), 1.0, 0.0, 0.0); }
        else if name_is(es, t.s, "skewy") { tm_mul(es, 1.0, m_tan(g[0]), 0.0, 1.0, 0.0, 0.0); }
        else if name_is(es, t.s, "matrix") {
            let z = st_zoom(es, st);
            tm_mul(es, g[0], g[1], g[2], g[3], g[4] * z, g[5] * z);
        }
        else if name_is(es, t.s, "matrix3d") {
            // Matrix numbers are in CSS pixels. Conjugate by the page
            // zoom to put translation and perspective in layout space.
            let z = st_zoom(es, st);
            for j in 3 { g[12 + j] *= z; g[4 * j + 3] = g[4 * j + 3] / z; }
            tm3_deep(es, g);
        }
    }
    es.vt.resize(mark);
}
// Where b's transform-origin is, from its top left corner.
fn transform_origin(es: Es&, b: i64, fragment_h: f64 = -1.0) -> f64, f64 {
    var x = es.boxes[b];
    if fragment_h >= 0.0 { x.h = fragment_h; }
    let content = content_transform(es, x.st);
    if content { x.w -= hedge(es, b); x.h -= vedge(es, b); }
    let v = sv(es, x.st, X_TRANSFORM_ORIGIN);
    var ox = x.w / 2.0;
    var oy = x.h / 2.0;
    es.org_z = 0.0;
    let mark = es.vt.len;
    let s = es.strs[v.s];
    css_tokens(es, s.start, s.start + s.len);
    let fs = fs_for(es, x.st);
    var k: i64 = 0;
    for i in mark..es.vt.len {
        let t = es.vt[i];
        if t.t == VT_IDENT {
            if t.s == W_LEFT { ox = 0.0; } else if t.s == W_RIGHT { ox = x.w; }
            else if t.s == W_TOP { oy = 0.0; if k == 0 { k = -1; } } else if t.s == W_BOTTOM { oy = x.h; if k == 0 { k = -1; } }
        } else if k <= 0 && i == mark { ox = css_finite(css_calc_tok(es, t, fs, x.w)); }
        else if k == 1 { oy = css_finite(css_calc_tok(es, t, fs, x.h)); }
        else if k == 2 { es.org_z = css_finite(css_calc_tok(es, t, fs, 0.0)); }
        k += 1;
    }
    es.vt.resize(mark);
    if content { ox += lb_bl(es, x) + lb_pl(es, x); oy += lb_bt(es, x) + lb_pt(es, x); }
    return ox, oy;
}
// A transform that only moves the box is part of its position.
fn only_moves(es: Es&, b: i64) -> bool {
    // Printing must choose the page from the untransformed position.
    // A path is worked out again once the box has its place.
    if es.paginating || es.tm_motion || captured_box(es, b) { return false; }
    if es.tm[0] != 1.0 || es.tm[1] != 0.0 || es.tm[2] != 0.0 || es.tm[3] != 1.0 { return false; }
    let m = es.tm3;
    if m[3] != 0.0 || m[7] != 0.0 || m[15] != 1.0 { return false; }
    if m[14] == 0.0 && m[2] == 0.0 && m[6] == 0.0 { return true; }
    // how deep it is shows where there's depth
    return !in_depth(es, b);
}
// The box that b's element is in.
fn box_up(es: const Es&, b: i64) -> i64 {
    var p = es.boxes[b].parent;
    while p >= 0 && es.boxes[p].anon { p = es.boxes[p].parent; }
    return p;
}
fn in_depth(es: Es&, b: i64) -> bool {
    let p = box_up(es, b);
    if p < 0 || !es.styles[es.boxes[p].st].deep { return false; }
    return keeps_depth(es, p) || view_of(es, p) >= 0.0;
}
// Is what's in b in the same space as b is?
fn keeps_depth(es: Es&, b: i64) -> bool {
    let x = es.boxes[b];
    if x.anon || x.kind == BX_TEXT || x.kind == BX_INLINE || !es.styles[x.st].deep || ruby_text(es, b) { return false; }
    let s, _w = kept_of(es, x.st, "transform-style", "-webkit-transform-style", "transform-style", false);
    return s >= 0 && str_eq_ascii(es, s, "preserve-3d") && !clips_content(es, b) && !has_effects(es, x.st) && !captured_box(es, b) && s_num(es, x.st, X_OPACITY, 1.0) >= 1.0;
}
// From how far what's in b is seen; less than 0 if not from anywhere.
fn view_of(es: Es&, b: i64) -> f64 {
    let x = es.boxes[b];
    if x.anon || x.kind == BX_TEXT || x.kind == BX_INLINE || !es.styles[x.st].deep || ruby_text(es, b) { return -1.0; }
    let s = perspective_value(es, x.st);
    if s < 0 || str_eq_ascii(es, s, "none") { return -1.0; }
    let mark = es.vt.len;
    css_tokens(es, es.strs[s].start, es.strs[s].start + es.strs[s].len);
    var d = -1.0;
    let fs = fs_for(es, x.st);
    if es.vt.len > mark && es.vt[mark].t != VT_IDENT { let t = es.vt[mark]; d = css_calc_tok(es, t, fs, 0.0); }
    es.vt.resize(mark);
    return d;
}
fn hides_back(es: Es&, b: i64) -> bool {
    let x = es.boxes[b];
    if x.anon || x.kind == BX_TEXT || !es.styles[x.st].deep || ruby_text(es, b) { return false; }
    let s, _w = kept_of(es, x.st, "backface-visibility", "-webkit-backface-visibility", "backface-visibility", false);
    return s >= 0 && str_eq_ascii(es, s, "hidden");
}
// Works out b's transform, its place being known.
fn settle_form(es: Es&, b: i64) {
    let i = bx_m3(es, b);
    let f = es.form3[i];
    let x = es.boxes[b];
    var m = mat_one();
    if f.up >= 0 { m = es.form3[f.up].m; }
    let p = box_up(es, b);
    if p >= 0 {
        let d = view_of(es, p);
        if d >= 0.0 {
            let q = es.boxes[p];
            var ox = q.w / 2.0;
            var oy = q.h / 2.0;
            let s, _w = kept_of(es, q.st, "perspective-origin", "-webkit-perspective-origin", "perspective-origin", false);
            if s >= 0 {
                let mark = es.vt.len;
                css_tokens(es, es.strs[s].start, es.strs[s].start + es.strs[s].len);
                let fs = fs_for(es, q.st);
                let gx, gy = place_at(es, mark, es.vt.len, fs, q.w, q.h);
                ox = gx;
                oy = gy;
                es.vt.resize(mark);
            }
            ox += q.ax;
            oy += q.ay;
            m = mat_times(mat_times(mat_times(m, mat_move(ox, oy, 0.0)), mat_view(d)), mat_move(0.0 - ox, 0.0 - oy, 0.0));
        }
    }
    if f.tf >= 0 {
        // One that is only captured has no transform.
        let moved = transformed(es, b);
        if moved { transform_matrix(es, b); }
        let own = if moved { es.tm3 } else { mat_one() };
        let px, py = transform_origin(es, b);
        let gx = x.ax + px; let gy = x.ay + py; let gz = es.org_z;
        m = mat_times(mat_times(mat_times(m, mat_move(gx, gy, gz)), own), mat_move(0.0 - gx, 0.0 - gy, 0.0 - gz));
        es.tforms[f.tf].a = m[0]; es.tforms[f.tf].b = m[1]; es.tforms[f.tf].g = m[3];
        es.tforms[f.tf].c = m[4]; es.tforms[f.tf].d = m[5]; es.tforms[f.tf].h = m[7];
        es.tforms[f.tf].e = m[12]; es.tforms[f.tf].f = m[13]; es.tforms[f.tf].w = m[15];
    }
    es.form3[i].m = m;
}
fn det3(a: f64, b: f64, c: f64, d: f64, e: f64, f: f64, g: f64, h: f64, i: f64) -> f64 { return a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g); }
// Is it the back of b that is seen?
fn turned_away(es: const Es&, b: i64) -> bool {
    let i = bx_m3(es, b);
    if i < 0 { return false; }
    let m = es.form3[i].m;
    let co = det3(m[0], m[1], m[3], m[4], m[5], m[7], m[12], m[13], m[15]);
    var all = 0.0;
    // along the first column
    all += m[0] * det3(m[5], m[6], m[7], m[9], m[10], m[11], m[13], m[14], m[15]);
    all -= m[4] * det3(m[1], m[2], m[3], m[9], m[10], m[11], m[13], m[14], m[15]);
    all += m[8] * det3(m[1], m[2], m[3], m[5], m[6], m[7], m[13], m[14], m[15]);
    all -= m[12] * det3(m[1], m[2], m[3], m[5], m[6], m[7], m[9], m[10], m[11]);
    return abs_f(all) > 0.000000001 && co * all < 0.0;
}
// How near the middle of b is.
fn nearness(es: const Es&, b: i64) -> f64 {
    let x = es.boxes[b];
    if lb_m3(es, x) < 0 { return 0.0; }
    let m = es.form3[lb_m3(es, x)].m;
    let cx = x.ax + x.w / 2.0; let cy = x.ay + x.h / 2.0;
    let w = m[3] * cx + m[7] * cy + m[15];
    return (m[2] * cx + m[6] * cy + m[14]) / (if abs_f(w) < 0.000001 { 0.000001 } else { w });
}
fn tf_map(t: const TForm&, x: f64, y: f64) -> f64, f64 {
    let px = t.a * x + t.c * y + t.e; let py = t.b * x + t.d * y + t.f;
    if t.g == 0.0 && t.h == 0.0 && t.w == 1.0 { return px, py; }
    let w = max(0.0001, t.g * x + t.h * y + t.w);
    return px / w, py / w;
}
// The way back; false when there is none.
fn tf_back(t: const TForm&, x: f64, y: f64) -> f64, f64, bool {
    if t.g == 0.0 && t.h == 0.0 && t.w == 1.0 {
        let det = t.a * t.d - t.b * t.c;
        if det == 0.0 { return 0.0, 0.0, false; }
        let dx = x - t.e; let dy = y - t.f;
        return (t.d * dx - t.c * dy) / det, (t.a * dy - t.b * dx) / det, true;
    }
    // a x + c y + e = X (g x + h y + w), and so on
    let a = t.a - x * t.g; let c = t.c - x * t.h; let e = x * t.w - t.e;
    let b = t.b - y * t.g; let d = t.d - y * t.h; let f = y * t.w - t.f;
    let det = a * d - b * c;
    if abs_f(det) < 0.000000000001 { return 0.0, 0.0, false; }
    let u = (e * d - c * f) / det;
    let v = (a * f - b * e) / det;
    return u, v, t.g * u + t.h * v + t.w > 0.0;
}
// A point in page coordinates of transform i (and those around it) to the page's.
fn tf_out(es: const Es&, i: i64, x0: f64, y0: f64) -> f64, f64 {
    var x = x0;
    var y = y0;
    var k = i;
    while k >= 0 { let t = es.tforms[k]; let nx, ny = tf_map(t, x, y); x = nx; y = ny; k = t.parent; }
    return x, y;
}
// The other way; false when a transform on the way hides the point.
recursive fn tf_in(es: const Es&, i: i64, x0: f64, y0: f64) -> f64, f64, bool {
    return unproject(es, i, x0, y0, true);
}
// A captured pointer can travel outside the frame's clip during a drag.
recursive fn unproject(es: const Es&, i: i64, x0: f64, y0: f64, clip: bool) -> f64, f64, bool {
    if i < 0 { return x0, y0, true; }
    let t = es.tforms[i];
    let x, y, ok = unproject(es, t.parent, x0, y0, clip);
    if !ok { return 0.0, 0.0, false; }
    if clip {
        let c = es.clips[max(t.clip, 0)];
        if x < c.x0 || y < c.y0 || x >= c.x1 || y >= c.y1 { return 0.0, 0.0, false; }
    }
    let u, v, back = tf_back(t, x, y);
    return u, v, back;
}
// The bounds of a rectangle seen through transform i.
fn tf_bounds(es: const Es&, i: i64, x: f64, y: f64, w: f64, h: f64) -> Rect {
    let ax, ay = tf_out(es, i, x, y);
    let bx, by = tf_out(es, i, x + w, y);
    let cx, cy = tf_out(es, i, x, y + h);
    let dx, dy = tf_out(es, i, x + w, y + h);
    let x0 = min(min(ax, bx), min(cx, dx));
    let y0 = min(min(ay, by), min(cy, dy));
    return Rect { x: x0, y: y0, w: max(max(ax, bx), max(cx, dx)) - x0, h: max(max(ay, by), max(cy, dy)) - y0 };
}
// Rectangles pushed to es.rect_out since mark belong to box b: show them
// where its transforms put them.
fn rects_out(es: Es&, b: i64, mark: i64) {
    // Repeated sections have one CSSOM rectangle per occurrence,
    // all expressed at the principal fragment's position.
    let ext = es.boxes[b].ext;
    if ext >= 0 && es.b_ext[ext].copies_n > 0 {
        let first = es.slices[es.b_ext[ext].copies];
        let end = es.rect_out.len;
        for i in mark..end {
            if (i - mark) % 4 == 0 { es.rect_out[i] += first.x; }
            if (i - mark) % 4 == 1 { es.rect_out[i] += first.y; }
        }
        for j in 1..es.b_ext[ext].copies_n {
            for i in mark..end { let value = es.rect_out[i]; es.rect_out.push(value); }
        }
    }
    if es.rect_flat { return; }
    let i = bx_tf(es, b);
    if i < 0 { return; }
    var k = mark;
    while k + 3 < es.rect_out.len {
        let r = tf_bounds(es, i, es.rect_out[k] + es.doc_sx, es.rect_out[k + 1] + es.doc_sy, es.rect_out[k + 2], es.rect_out[k + 3]);
        es.rect_out[k] = r.x - es.doc_sx;
        es.rect_out[k + 1] = r.y - es.doc_sy;
        es.rect_out[k + 2] = r.w;
        es.rect_out[k + 3] = r.h;
        k += 4;
    }
}
// A column preceding an overflow clip has no fragment of its owner.
// Keep all enclosing clips and any clip established inside the subtree.
fn column_piece_clip(es: const Es&, clip: i64, owner: i64) -> i64 {
    if owner >= 0 && clip > 0 && es.boxes[owner].iclip == clip { return es.clips[clip].in_; }
    return clip;
}
// Place a box; when its transform does more than move it, its contents keep
// untransformed coordinates and a matrix of their own.
recursive fn place(es: Es&, b: i64, ox: f64, oy: f64, inherited_clip: i64, aclip: i64, cb: i64, alpha: f64) -> f64, f64 {
    if es.boxes[b].kind == BX_TEXT && es.boxes[b].ext < 0 && es.boxes[b].out == 0 &&
       es.stx < 0 && es.sty < 0 && alpha == 1.0 && es.cur_tf < 0 {
        es.boxes[b].ax = ox;
        es.boxes[b].ay = oy;
        es.boxes[b].clip = inherited_clip as i32;
        es.boxes[b].iclip = inherited_clip as i32;
        return ox, oy;
    }
    var clip = inherited_clip;
    let ext = es.boxes[b].ext;
    if ext >= 0 && es.b_ext[ext].before_clip >= 0 { clip = column_piece_clip(es, clip, es.b_ext[ext].before_clip); }
    var bottom = 1.0e30;
    let out_ = es.boxes[b].out;
    if out_ == 1 || out_ == 2 {
        // Clip floats in the enclosing formatting context's coordinates,
        // before any transform on the float. Leave the other edges open.
        var root = es.boxes[b].parent;
        while root >= 0 && !is_bfc(es, root) { root = es.boxes[root].parent; }
        if root >= 0 && !es.boxes[root].anon && line_clamp(es, es.boxes[root].st) != 0 {
            bottom = es.boxes[root].ay + es.boxes[root].h - bx_pb(es, root) - bx_bb(es, root);
            clip = clip_with(es, clip, -1.0e9, -1.0e9, 1.0e9, bottom);
        }
    }
    var turned = false;
    if transformed(es, b) {
        transform_matrix(es, b);
        turned = !only_moves(es, b);
    }
    // A captured element is painted in coordinates of its own, cut by nothing around it.
    if es.vt_caps.count > 0 && captured_box(es, b) { turned = true; }
    bx_set_m3(es, b, -1);
    let was = es.cur_tf;
    var base = was;
    var bclip = clip;
    var deep = turned;
    var up: i64 = -1;
    if !es.boxes[b].anon && es.boxes[b].kind != BX_TEXT {
        let p = box_up(es, b);
        if p >= 0 && bx_m3(es, p) >= 0 && keeps_depth(es, p) { up = bx_m3(es, p); base = es.form3[up].base; bclip = es.form3[up].clip; }
        if es.styles[es.boxes[b].st].deep && !deep { deep = keeps_depth(es, b) || up >= 0 && hides_back(es, b); }
    }
    if deep {
        bx_set_m3(es, b, es.form3.len);
        es.form3.push(Form3 { up: up, base: base, clip: bclip, box: b, m: mat_one() });
    }
    if !turned { let r, d = place_in(es, b, ox, oy, clip, aclip, cb, alpha); return r, min(d, bottom); }
    let i = es.tforms.len;
    es.tforms.push(TForm { parent: base, clip: bclip });
    es.form3[bx_m3(es, b)].tf = i;
    es.cur_tf = i;
    es.clips.push(Clip { x0: -1.0e9, y0: -1.0e9, x1: 1.0e9, y1: 1.0e9 });
    let open = es.clips.len - 1;
    let r, d = place_in(es, b, ox, oy, open, open, cb, alpha);
    es.cur_tf = was;
    if up >= 0 || es.paginating { return r, min(d, bottom); }
    let x = es.boxes[b];
    es.tforms[i].parent = -1;
    let o = tf_bounds(es, i, x.ax, x.ay, r - x.ax, d - x.ay);
    es.tforms[i].parent = base;
    return o.x + o.w, min(o.y + o.h, bottom);
}
// The containing block of a box in the flow, from its parent.
fn flow_cb(es: const Es&, b: i64) -> i64 {
    var c = b;
    while c >= 0 && es.boxes[c].parent >= 0 {
        let k = es.boxes[c].kind;
        if es.boxes[c].anon && k != BX_TABLE || k == BX_INLINE || k == BX_ROW || k == BX_GROUP || (k == BX_BLOCK && !es.boxes[c].anon && es.boxes[c].st >= 0 && s_kw(es, es.boxes[c].st, X_DISPLAY) == W_INLINE) { c = es.boxes[c].parent; } else { break; }
    }
    return c;
}
// Is b's height known before its contents'?
fn definite_height(es: Es&, b: i64) -> bool {
    let x = es.boxes[b];
    if x.known != 0 { return x.known == 1; }
    if x.out >= 3 { return lb_lh(es, x) >= 0.0; }
    return lb_lh(es, x) >= 0.0 && x.parent >= 0 || height_prop(es, b, X_HEIGHT, lb_lc(es, x)) >= 0.0;
}
// The normal border box and the limits of its travel in its containing
// block. Placement and view progress use the same fractional constraints.
fn sticky_bounds(es: Es&, b: i64, col: bool, scr: i64) -> f64, f64, f64, f64, i64 {
    let x = es.boxes[b];
    // the box
    var b0 = x.ax;
    var size = x.w;
    if col { b0 = x.ay; size = x.h; }
    if x.kind == BX_INLINE {
        let r = inline_bounds(es, b);
        b0 = r.x; size = r.w;
        if col { b0 = r.y; size = r.h; }
    }
    // its containing block
    let c = flow_cb(es, x.parent);
    let q = es.boxes[c];
    var c0 = q.ax + lb_bl(es, q) + lb_pl(es, q);
    var c1 = q.ax + q.w - lb_br(es, q) - lb_pr(es, q);
    if !margin_auto(es, b, X_MARGIN_LEFT) { c0 += lb_ml(es, x); }
    if !margin_auto(es, b, X_MARGIN_RIGHT) { c1 -= lb_mr(es, x); }
    if col { c0 = q.ay + lb_bt(es, q) + lb_pt(es, q) + lb_mt(es, x); c1 = q.ay + q.h - lb_bb(es, q) - lb_pb(es, q) - lb_mb(es, x); }
    if c == scr && q.node >= 0 {
        let y0, y1 = scroll_span(lb_sh(es, q) - (q.h - lb_bt(es, q) - lb_bb(es, q)), (q.back & 2) != 0);
        let x0, x1 = scroll_span(lb_sw(es, q) - (q.w - lb_bl(es, q) - lb_br(es, q)), (q.back & 1) != 0);
        if col { c0 += y0 - nd_sy(es, q.node); c1 += y1 - nd_sy(es, q.node); }
        else { c0 += x0 - nd_sx(es, q.node); c1 += x1 - nd_sx(es, q.node); }
    }
    return b0, size, c0, c1, c;
}
// How far a sticky box moves along an axis to stay in view of its scroller,
// within its containing block.
fn sticky_shift(es: Es&, b: i64, col: bool) -> f64 {
    let x = es.boxes[b];
    var p0 = X_LEFT;
    var p1 = X_RIGHT;
    if col { p0 = X_TOP; p1 = X_BOTTOM; }
    let has0 = !s_auto(es, x.st, p0);
    let has1 = !s_auto(es, x.st, p1);
    if !has0 && !has1 { return 0.0; }
    // the view
    var v0 = es.doc_sx;
    var v1 = es.doc_sx + es.vw;
    var scr = es.stx;
    if col { v0 = es.doc_sy; v1 = es.doc_sy + es.vh; scr = es.sty; }
    if scr >= 0 {
        let s = es.boxes[scr];
        if col { v0 = s.ay + lb_bt(es, s) + lb_pt(es, s); v1 = s.ay + s.h - lb_bb(es, s) - lb_pb(es, s); }
        else { v0 = s.ax + lb_bl(es, s) + lb_pl(es, s); v1 = s.ax + s.w - lb_br(es, s) - lb_pr(es, s); }
    }
    let span = v1 - v0;
    if has0 { v0 += s_len(es, x.st, p0, span); }
    if has1 { v1 -= s_len(es, x.st, p1, span); }
    var b0, size, c0, c1, c = sticky_bounds(es, b, col, scr);
    // what moves its ancestors afterwards has no part in it
    var a = x.parent;
    var t = 0.0;
    while a >= 0 && a != scr {
        if transformed(es, a) { transform_matrix(es, a); if only_moves(es, a) { if col { t += es.tm[5]; } else { t += es.tm[4]; } } }
        a = es.boxes[a].parent;
    }
    b0 -= t;
    c0 -= t;
    c1 -= t;
    var d = 0.0;
    let turn = !col && is_rtl(es, c);
    if turn && has0 && b0 < v0 { d = max(0.0, min(v0 - b0, c1 - size - b0)); }
    if has1 && b0 + d + size > v1 { d += min(0.0, max(v1 - size - b0 - d, c0 - b0 - d)); }
    if !turn && has0 && b0 + d < v0 { d += max(0.0, min(v0 - b0 - d, c1 - size - b0 - d)); }
    return d;
}
// Out-of-flow boxes scroll with their containing block. Skip intervening
// ancestors, including scroll containers that do not move the box.
fn offset_parent_box(es: Es&, b: i64, stop: i64) -> i32 {
    let q = es.boxes[b];
    var c = q.parent;
    if q.out == 4 {
        if bx_top(es, b) > 0 { return -1; }
        while c >= 0 && c != stop && !holds_fixed(es, c) { c = es.boxes[c].parent; }
    } else if q.out == 3 {
        while c >= 0 && !positioned(es, c) && !holds_fixed(es, c) { c = es.boxes[c].parent; }
    }
    return c;
}
// Where n is in the padding box of its ancestor p, or the document, however
// anything is scrolled or transformed.
fn node_offset(es: Es&, n: i64, p: i64) -> f64, f64 {
    layout_update(es);
    if es.realms[es.shown].layout_off {
        if n < 0 || n >= es.rough_rects.len { return 0.0, 0.0; }
        let r = es.rough_rects[n];
        if p < 0 || p >= es.rough_rects.len { return r.x, r.y; }
        return r.x - es.rough_rects[p].x, r.y - es.rough_rects[p].y;
    }
    return box_offset(es, es.nodes[n].box, p);
}
// Inline box origins are relative to their formatting context. CSSOM
// offsets use the first fragment for both the target and its offsetParent.
fn offset_origin(es: const Es&, b: i64) -> f64, f64 {
    let q = es.boxes[b];
    if q.kind == BX_INLINE || q.kind == BX_BR {
        let root = ifc_root(es, b);
        if root >= 0 {
            for i in es.boxes[root].f0..es.boxes[root].f0 + es.boxes[root].fn_ {
                let f = es.frags[i];
                if f.box == b { return q.ax + f.x, q.ay + f.y; }
            }
        }
    } else if lb_sl_n(es, q) > 0 {
        // Column pieces are stored relative to their union. The first
        // border box can begin below it or in a column to its right.
        let first = es.slices[lb_sl(es, q)];
        return q.ax + first.x, q.ay + first.y;
    }
    return q.ax, q.ay;
}
fn box_offset(es: Es&, b: i64, p: i64) -> f64, f64 {
    if b < 0 { return 0.0, 0.0; }
    var x, y = offset_origin(es, b);
    var to: i64 = -1;
    if p >= 0 { to = es.nodes[p].box; }
    var c = b;
    while c >= 0 && c != to {
        let q = es.boxes[c];
        if transformed(es, c) { transform_matrix(es, c); if only_moves(es, c) { x -= es.tm[4]; y -= es.tm[5]; } }
        // Only viewport-fixed boxes include the document scroll added by
        // placement. A local fixed containing block still contributes its
        // own scroll and transforms, even across a shadow boundary.
        c = offset_parent_box(es, c, to);
        if q.out == 4 && c < 0 { x -= es.doc_sx; y -= es.doc_sy; break; }
        if c >= 0 && es.boxes[c].node >= 0 && clips_content(es, c) { x += nd_sx(es, es.boxes[c].node); y += nd_sy(es, es.boxes[c].node); }
    }
    if to >= 0 {
        let q = es.boxes[to];
        let px, py = offset_origin(es, to);
        x -= px + lb_bl(es, q);
        y -= py + lb_bt(es, q) - lb_leg(es, q);
    }
    return x, y;
}
fn timeline_box(es: const Es&, n: i64, pseudo: i64) -> i64 {
    if pseudo == 0 { return es.nodes[n].box; }
    let st = es.nodes[n].style;
    if st < 0 { return -1; }
    let ps = if pseudo == 1 { st_before(es, st) } else { st_after(es, st) };
    return dict_or(es.pseudo_boxes, ps, -1);
}
// View timelines use normal-flow geometry. Undo the current sticky
// translation and extend the range by the available travel on each side.
fn view_geometry(es: Es&, n: i64, p: i64, col: bool, pseudo: i64) -> Val {
    let b = timeline_box(es, n, pseudo);
    if b < 0 { return v_null(); }
    let scr = if p >= 0 { es.nodes[p].box } else { -1 };
    let x, y = box_offset(es, b, p);
    var at = if col { y } else { x };
    var extent = if col { es.boxes[b].h } else { es.boxes[b].w };
    if pseudo == 0 {
        es.rect_flat = true;
        let r = placed_rect(es, n);
        es.rect_flat = false;
        extent = if col { r.h } else { r.w };
    }
    var span = if col { es.vh } else { es.vw };
    if scr >= 0 {
        let q = es.boxes[scr];
        span = if col { q.h - lb_bt(es, q) - lb_bb(es, q) } else { q.w - lb_bl(es, q) - lb_br(es, q) };
    }
    // Four edge crossings define the named intervals. When an ancestor
    // sticks, only crossings beyond its sticking point move by its travel.
    var start = 0.0;
    var entry = 0.0;
    var exit = 0.0;
    var end = 0.0;
    var c = b;
    while c >= 0 && c != scr {
        let q = es.boxes[c];
        if q.parent >= 0 && !q.anon && q.st >= 0 && s_kw(es, q.st, X_POSITION) == W_STICKY {
            let shift = if col { bx_sdy(es, c) } else { bx_sdx(es, c) };
            let pos, size, lo, hi, _cb = sticky_bounds(es, c, col, scr);
            let normal = pos - shift;
            var relative = 0.0;
            if c != b && q.node >= 0 {
                let dx, dy = box_offset(es, b, q.node);
                relative = (if col { dy + lb_bt(es, q) - lb_leg(es, q) } else { dx + lb_bl(es, q) }) + at - (if col { y } else { x });
            }
            at -= shift;
            let first = if col { X_TOP } else { X_LEFT };
            let last = if col { X_BOTTOM } else { X_RIGHT };
            if !s_auto(es, q.st, first) {
                let off = s_len(es, q.st, first, span) + relative;
                let travel = max(0.0, hi - size - normal);
                if off > span { start += travel; }
                if off + extent > span { entry += travel; }
                if off >= 0.0 { exit += travel; }
                if off + extent >= 0.0 { end += travel; }
            }
            if !s_auto(es, q.st, last) {
                let off = span - s_len(es, q.st, last, span) - size + relative;
                let travel = max(0.0, normal - lo);
                if off <= span { start -= travel; }
                if off + extent <= span { entry -= travel; }
                if off < 0.0 { exit -= travel; }
                if off + extent < 0.0 { end -= travel; }
            }
        }
        c = offset_parent_box(es, c, scr);
    }
    let legend = if col && scr >= 0 { bx_leg(es, scr) } else { 0.0 };
    let o = array_new(es);
    el_push(es, o, v_num(at - legend));
    el_push(es, o, v_num(extent));
    el_push(es, o, v_num(legend));
    el_push(es, o, v_num(start));
    el_push(es, o, v_num(entry));
    el_push(es, o, v_num(exit));
    el_push(es, o, v_num(end));
    return v_obj(o);
}
fn clip_with(es: Es&, c: i64, x0: f64, y0: f64, x1: f64, y1: f64) -> i64 {
    let p = es.clips[c];
    es.clips.push(Clip { x0: max(p.x0, x0), y0: max(p.y0, y0), x1: min(p.x1, x1), y1: min(p.y1, y1), r: p.r, in_: c, own: Rect { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } });
    return es.clips.len - 1;
}
// Signed movement of each clip edge from the padding box. Scroll
// containers can contract their clip, but cannot expose extra content.
fn clip_margins(es: Es&, b: i64) -> f64[4] {
    let q = es.boxes[b]; let st = q.st;
    let v = sv(es, st, X_OVERFLOW_CLIP_MARGIN);
    var sides: f64[4] = [0.0; 4];
    if v.k != CV_STR && v.k != CV_KW { return sides; }
    var spread = 0.0;
    var border_box = false;
    let mark = es.vt.len;
    let text = es.strs[v.s];
    css_tokens(es, text.start, text.start + text.len);
    let saved = es.cx_st; let lh = es.cx_lh; let zoom = es.cx_zoom;
    es.cx_st = st; es.cx_lh = st;
    let fs = fs_for(es, st);
    for j in mark..es.vt.len {
        let t = es.vt[j];
        if t.t == VT_IDENT {
            if str_eq_ascii(es, t.s, "border-box") { border_box = true; sides = [lb_bt(es, q), lb_br(es, q), lb_bb(es, q), lb_bl(es, q)]; }
            if str_eq_ascii(es, t.s, "content-box") { sides = [-lb_pt(es, q), -lb_pr(es, q), -lb_pb(es, q), -lb_pl(es, q)]; }
        } else { spread = css_calc_tok(es, t, fs, 0.0); }
    }
    es.cx_st = saved; es.cx_lh = lh; es.cx_zoom = zoom;
    es.vt.resize(mark);
    let svg = q.kind == BX_REPL && q.node >= 0 && es.nodes[q.node].ns == 1;
    let scroll = !svg && (scroll_axis(es, st, X_OVERFLOW_X) || scroll_axis(es, st, X_OVERFLOW_Y));
    if scroll && border_box { return [0.0; 4]; }
    for j in 4 { sides[j] += spread; if scroll { sides[j] = min(0.0, sides[j]); } }
    return sides;
}
// A fragmented clip is a union of boxes. Keep the column gutters
// outside it and inset the block edges only where the box starts or ends.
fn fragment_clip(es: const Es&, b: i64, j: i64, m: const f64[:]) -> Rect {
    let q = es.boxes[b]; let piece = es.slices[j];
    let l = lb_bl(es, q) - m[3]; let r = lb_br(es, q) - m[1];
    let t = if piece.off == 0.0 || piece.whole { lb_bt(es, q) - m[0] } else { 0.0 };
    let bottom = if piece.whole || piece.off + piece.h >= piece.all { lb_bb(es, q) - m[2] } else { 0.0 };
    return Rect { x: q.ax + piece.x + l, y: q.ay + piece.y + t,
        w: max(0.0, piece.w - l - r), h: max(0.0, piece.h - t - bottom) };
}
fn spread_clip(s: const Shape&, margins: const f64[:], scale: f64) -> Shape {
    if margins[0] == margins[1] && margins[0] == margins[2] && margins[0] == margins[3] {
        return shape_outset(s, margins[0] * scale);
    }
    return shape_inset(s, 0.0, -margins[0] * scale, -margins[1] * scale, -margins[2] * scale, -margins[3] * scale);
}
fn rounded(es: const Es&, st: i64) -> bool {
    if sv(es, st, X_BORDER_SHAPE).k == CV_STR { return true; }
    for i in 4 { let v = sv(es, st, X_BORDER_TOP_LEFT_RADIUS + i); if v.k == CV_STR || v.a != 0.0 || v.b != 0.0 { return true; } }
    return false;
}
// Does b clip (and scroll) its contents? The root's and body's overflow
// belong to the viewport.
fn clips_content(es: const Es&, b: i64) -> bool {
    let kind = es.boxes[b].kind;
    if kind == BX_TEXT || kind == BX_INLINE || kind == BX_ROW || kind == BX_GROUP || es.boxes[b].anon { return false; }
    if kind == BX_REPL {
        // but the picture of a captured element can hold more than its box
        let n = es.boxes[b].node as i64;
        return n < 0 || es.nodes[n].ns != NS_VT || (style_flags(es, es.boxes[b].st) & SF_OVF) != 0;
    }
    let parent = es.boxes[b].parent;
    if parent < 0 { return false; }
    if (style_flags(es, es.boxes[b].st) & SF_OVF) == 0 { return false; }
    let node = es.boxes[b].node;
    if node >= 0 && es.nodes[node].name == A_BODY && es.boxes[parent].st >= 0 { return s_kw(es, es.boxes[parent].st, X_OVERFLOW_Y) != W_VISIBLE || root_contained(es, es.boxes[parent].st, es.boxes[b].st); }
    return true;
}
// A clip on one axis can leave the perpendicular axis visible.
// Propagate that axis through both placement and DOM scroll metrics.
fn visible_axis(es: const Es&, b: i64, axis: i64) -> bool {
    let q = es.boxes[b];
    if q.anon || q.kind == BX_REPL || s_kw(es, q.st, axis) != W_VISIBLE { return false; }
    return s_kw(es, q.st, if axis == X_OVERFLOW_X { X_OVERFLOW_Y } else { X_OVERFLOW_X }) == W_CLIP;
}
fn scroll_axis(es: const Es&, st: i64, prop: i64) -> bool {
    let v = s_kw(es, st, prop);
    return v != W_VISIBLE && v != W_CLIP;
}
// What the `clip` property leaves of an absolutely positioned box at (ax, ay)
// and of all that it holds. Offsets are from its top left border corner.
fn legacy_clip(es: Es&, b: i64, clip: i64, ax: f64, ay: f64) -> i64 {
    let st = es.boxes[b].st;
    let s, _k = kept_of(es, st, "clip", "clip", "clip", false);
    if s < 0 { return clip; }
    let x = es.strs[s];
    let mark = es.vt.len;
    css_tokens(es, x.start, x.start + x.len);
    var at = clip;
    if es.vt.len > mark && es.vt[mark].t == VT_FUNC && str_eq_ascii(es, es.vt[mark].s, "rect") {
        let t = es.vt[mark];
        es.vt.resize(mark);
        css_tokens(es, t.lo, t.hi);
        var e = [0.0, es.boxes[b].w, es.boxes[b].h, 0.0];
        var n: i64 = 0;
        var commas: i64 = 0;
        var good = true;
        es.cx_st = st; es.cx_lh = st; es.cx_node = es.styles[st].node;
        for i in mark..es.vt.len {
            let q = es.vt[i];
            if q.t == VT_CHAR && q.s == ',' { commas += 1; good = good && n == commas; continue; }
            if n < 4 && q.t != VT_IDENT { e[n] = css_calc_tok(es, q, fs_for(es, st), 0.0); }
            n += 1;
        }
        if good && n == 4 && (commas == 0 || commas == 3) { at = clip_with(es, clip, ax + e[3], ay + e[0], max(ax + e[3], ax + e[1]), max(ay + e[0], ay + e[2])); }
    }
    es.vt.resize(mark);
    return at;
}
// Give b and everything below it absolute (document) positions. (ox, oy) is
// the parent's content origin; clip applies here, aclip to absolute
// descendants of the containing block cb.
// Returns the rightmost and lowest extent.
recursive fn place_in(es: Es&, b: i64, ox: f64, oy: f64, clip_: i64, aclip: i64, cb: i64, alpha: f64) -> f64, f64 {
    let kind = es.boxes[b].kind;
    let anon = es.boxes[b].anon;
    let st = es.boxes[b].st;
    let parent = es.boxes[b].parent;
    let stx = es.stx;
    let sty = es.sty;
    let fcb = es.fcb;
    let fclip = es.fclip;
    var ax = ox + es.boxes[b].x;
    var ay = oy + es.boxes[b].y;
    if kind == BX_TEXT || kind == BX_INLINE || kind == BX_BR || parent < 0 { ax = ox; ay = oy; }
    let flow_y = ay;
    var al = alpha;
    var clip = clip_;
    // The anonymous block between inline continuations shares their
    // relative shift, but never establishes its own containing block.
    let split_owner = if anon && kind == BX_BLOCK { split_inline_owner(es, b) } else { -1 };
    let own = !anon && kind != BX_TEXT;
    let fl = if own { style_flags(es, st) } else { 0 };
    if own || split_owner >= 0 {
        if (fl & SF_POS) != 0 || split_owner >= 0 {
            let pos = s_kw(es, st, X_POSITION);
            if pos == W_RELATIVE {
                var bw = es.vw;
                var bh = -1.0;
                var c = flow_cb(es, parent);
                // Of two opposite offsets the one on the start side of the
                // containing block's own axes holds.
                var from_right = false;
                var from_bottom = false;
                if c >= 0 {
                    // Percentages of a box in columns refer to one piece of it.
                    let split = !es.boxes[c].vertical_stack && lb_sl_n(es, es.boxes[c]) > 1;
                    let piece = if split { es.slices[lb_sl(es, es.boxes[c])] } else { Slice { x: 0.0, y: 0.0, w: es.boxes[c].w, h: 0.0, off: 0.0, all: es.boxes[c].h } };
                    bw = max(0.0, piece.w - hedge(es, c));
                    let axis = writing_axis(s_kw(es, es.boxes[c].st, X_WRITING_MODE));
                    let rtl = s_kw(es, es.boxes[c].st, X_DIRECTION) == W_RTL;
                    from_right = if axis == 0 { rtl } else { axis < 0 };
                    from_bottom = axis != 0 && rtl != (axis == 2);
                    if definite_height(es, c) { bh = max(0.0, piece.all - vedge(es, c)); }
                }
                let area = lb_garea(es, es.boxes[b]);
                if area >= 0 && es.gabs[area].box == c {
                    bw = es.gabs[area].r;
                    bh = es.gabs[area].d;
                }
                // Table parts resolve percentage relative top/bottom against their
                // parent table/group/row's specified height, not its stretched used height.
                if parent >= 0 && !es.boxes[parent].anon && (kind == BX_GROUP || kind == BX_ROW || is_cell(es, b)) {
                    let pk = es.boxes[parent].kind;
                    if pk == BX_TABLE || pk == BX_GROUP || pk == BX_ROW {
                        let pst = es.boxes[parent].st;
                        if !s_auto(es, pst, X_HEIGHT) && !s_pct(es, pst, X_HEIGHT) {
                            var sh = s_len(es, pst, X_HEIGHT, 0.0);
                            if pk == BX_TABLE && border_sized(es, parent) { sh = max(0.0, sh - vedge(es, parent)); }
                            bh = sh;
                        } else { bh = -1.0; }
                    }
                }
                let t0 = !s_auto(es, st, X_TOP) && !(bh < 0.0 && s_pct(es, st, X_TOP));
                let t1 = !s_auto(es, st, X_BOTTOM) && !(bh < 0.0 && s_pct(es, st, X_BOTTOM));
                var dx = 0.0; var dy = 0.0;
                if !s_auto(es, st, X_LEFT) && (!from_right || s_auto(es, st, X_RIGHT)) { dx = s_len(es, st, X_LEFT, bw); } else if !s_auto(es, st, X_RIGHT) { dx = -s_len(es, st, X_RIGHT, bw); }
                if t0 && !(from_bottom && t1) { dy = s_len(es, st, X_TOP, bh); } else if t1 { dy = -s_len(es, st, X_BOTTOM, bh); }
                ax += dx; ay += dy;
                if area >= 0 {
                    es.gabs[area].left = dx; es.gabs[area].right = -dx;
                    es.gabs[area].top = dy; es.gabs[area].bottom = -dy;
                }
            }
            else if pos == W_STICKY && parent >= 0 {
                es.saw_sticky = true;
                if es.unstuck == 0 {
                    es.boxes[b].ax = ax;
                    es.boxes[b].ay = ay;
                    bx_set_sdx(es, b, 0.0);
                    bx_set_sdy(es, b, 0.0);
                    let dx = sticky_shift(es, b, false);
                    let dy = sticky_shift(es, b, true);
                    ax += dx;
                    ay += dy;
                    bx_set_sdx(es, b, dx);
                    bx_set_sdy(es, b, dy);
                }
            }
        }
        if own && takes_transform(es, b, st, fl) { transform_matrix(es, b); if only_moves(es, b) { ax += es.tm[4]; ay += es.tm[5]; } }
        if (fl & SF_EFFECTS) != 0 { al = alpha * s_num(es, st, X_OPACITY, 1.0); }
        if own && (fl & SF_POS) != 0 && es.boxes[b].out >= 3 { clip = legacy_clip(es, b, clip, ax, ay); }
    }
    if ay != flow_y || es.boxes[b].ext >= 0 { let ext = bx_ext_at(es, b); es.b_ext[ext].moved = ay - flow_y; }
    es.boxes[b].ax = ax;
    es.boxes[b].ay = ay;
    bx_set_ostx(es, b, stx);
    bx_set_osty(es, b, sty);
    es.boxes[b].clip = clip as i32;
    es.boxes[b].iclip = clip as i32;
    bx_set_alpha(es, b, al);
    bx_set_tf(es, b, es.cur_tf);
    if bx_m3(es, b) >= 0 { settle_form(es, b); }
    let bw_ = es.boxes[b].w;
    let bh_ = es.boxes[b].h;
    if es.cur_tf == es.ext_tf && bw_ > 0.0 && bh_ > 0.0 { es.ext_l = min(es.ext_l, ax); es.ext_t = min(es.ext_t, ay); }
    if kind == BX_TEXT || kind == BX_BR { return ax, ay; }
    if kind == BX_REPL {
        let rc = clip_with(es, clip, ax + bx_bl(es, b), ay + bx_bt(es, b), ax + bw_ - bx_br(es, b), ay + bh_ - bx_bb(es, b));
        es.boxes[b].iclip = (if skipped_inside(es, b) { clip_with(es, rc, ax, ay, ax, ay) } else { rc }) as i32;
        if es.boxes[b].ctl == CT_AREA { area_layout(es,b); }
        else if es.boxes[b].ctl == CT_TEXT { field_layout(es,b,clip); }
        return ax + bw_, ay + bh_;
    }
    var kcb = cb;
    var kac = aclip;
    if own && (fl & SF_POS) != 0 { kcb = b; kac = clip; }
    if split_owner >= 0 && s_kw(es, st, X_POSITION) == W_RELATIVE { kcb = split_owner; kac = clip; }
    var kclip = clip;
    var clips = clips_content(es, b);
    if es.boxes[b].hid && (kind == BX_ROW || kind == BX_GROUP || parent >= 0 && es.boxes[parent].kind == BX_ROW) {
        kclip = clip_with(es, clip, ax, ay, ax, ay);
        es.boxes[b].iclip = kclip as i32;
    } else if !clips && parent >= 0 && es.boxes[parent].kind == BX_ROW {
        var tbl = es.boxes[parent].parent;
        while tbl >= 0 && es.boxes[tbl].kind != BX_TABLE { tbl = es.boxes[tbl].parent; }
        if tbl >= 0 && bx_tbl(es, tbl) >= 0 {
            let ti = es.tinfo[bx_tbl(es, tbl)];
            for ci in ti.nc { if col_collapsed(es, ti, ci) { clips = true; break; } }
        }
    }
    let skipped = skipped_inside(es, b);
    if skipped { es.has_intrinsic_sizes = true; }
    let gutters = if clips { box_gutters(es, es.boxes[b]) } else { Gutters {} };
    let open_x = clips && visible_axis(es, b, X_OVERFLOW_X);
    let open_y = clips && visible_axis(es, b, X_OVERFLOW_Y);
    if clips {
        let spread = clip_margins(es, b);
        let sliced = bx_sl_n(es, b) > 1;
        let l = if sliced { -max(0.0, spread[3]) } else { bx_bl(es, b) + (gutters.l as f64) - spread[3] };
        let t = if sliced { -max(0.0, spread[0]) } else { bx_bt(es, b) + (gutters.t as f64) - spread[0] };
        let r = if sliced { -max(0.0, spread[1]) } else { bx_br(es, b) + (gutters.r as f64) - spread[1] };
        let u = if sliced { -max(0.0, spread[2]) } else { bx_bb(es, b) + (gutters.b as f64) - spread[2] };
        kclip = clip_with(es, clip, if open_x { -1.0e9 } else { ax + l }, if open_y { -1.0e9 } else { ay + t },
            if open_x { 1.0e9 } else { ax + bw_ - r }, if open_y { 1.0e9 } else { ay + bh_ - u });
        if sliced || (!open_x && !open_y && rounded(es, st)) {
            es.clips[kclip].box = b; es.clips[kclip].up = es.clips[clip].r; es.clips[kclip].r = kclip;
        }
        // Nothing shows of what is skipped, and nothing there is hit.
        if skipped { kclip = clip_with(es, kclip, ax, ay, ax, ay); }
        es.boxes[b].iclip = kclip as i32;
        if kcb == b { kac = kclip; }
        if kind != BX_INLINE {
            if scroll_axis(es, st, X_OVERFLOW_X) { es.stx = b; }
            if scroll_axis(es, st, X_OVERFLOW_Y) { es.sty = b; }
        }
    }
    if own && holds_fixed_with_flags(es, b, st, fl) { kcb = b; kac = kclip; es.fcb = b; es.fclip = kclip; }
    bx_set_stx(es, b, es.stx);
    bx_set_sty(es, b, es.sty);
    if kind == BX_INLINE {
        var mr = ax;
        var mb = ay;
        let fast_txt = es.stx < 0 && es.sty < 0 && al == 1.0 && es.cur_tf < 0;
        var c = es.boxes[b].first;
        while c >= 0 {
            if fast_txt && es.boxes[c].kind == BX_TEXT && es.boxes[c].ext < 0 && es.boxes[c].out == 0 {
                es.boxes[c].ax = ax;
                es.boxes[c].ay = ay;
                es.boxes[c].clip = kclip as i32;
                es.boxes[c].iclip = kclip as i32;
            } else if es.boxes[c].out >= 3 { let r, d = place_abs(es, c, ax, ay, kcb, kac, kclip, al); mr = max(mr, r); mb = max(mb, d); }
            else { let r, d = place(es, c, ax, ay, kclip, kac, kcb, al); mr = max(mr, r); mb = max(mb, d); }
            c = es.boxes[c].next;
        }
        es.stx = stx;
        es.sty = sty;
        es.fcb = fcb;
        es.fclip = fclip;
        return mr, mb;
    }
    var sx = 0.0;
    var sy = 0.0;
    let scroll_x = clips && scroll_axis(es, st, X_OVERFLOW_X);
    let scroll_y = clips && scroll_axis(es, st, X_OVERFLOW_Y);
    // What the element is scrolled by says nothing of its ::before and ::after.
    let node = if es.boxes[b].node >= 0 && es.nodes[es.boxes[b].node].box == b { es.boxes[b].node as i64 } else { -1 };
    if node >= 0 && !anon {
        let ext = es.nodes[node].ext;
        if ext >= 0 {
            es.node_ext[ext].suspend_x = !scroll_x;
            es.node_ext[ext].suspend_y = !scroll_y;
            if scroll_x { sx = es.node_ext[ext].sx; }
            if scroll_y { sy = es.node_ext[ext].sy; }
        }
    }
    var mr = ax + bw_;
    var mb = ay + bh_;
    let saw = es.saw_sticky;
    let ext_l = es.ext_l; let ext_t = es.ext_t; let ext_tf = es.ext_tf;
    let back = if clips || es.boxes[b].vertical_stack { scrolls_back(es, b, scroll_x || scroll_y) } else { 0 };
    es.boxes[b].back = back as u8;
    if clips { es.ext_tf = es.cur_tf; }
    // what is on the border doesn't scroll
    let legend = if clips { legend_of(es, b) } else { -1 };
    var bbl = 0.0; var bbt = 0.0; var bbr = 0.0; var bbb = 0.0;
    var bpl = 0.0; var bpr = 0.0; var bpt = 0.0; var bpb = 0.0;
    let ei = es.boxes[b].edges;
    if ei >= 0 {
        let be = es.b_edges[ei];
        bbl = be.bl; bbt = be.bt; bbr = be.br; bbb = be.bb;
        bpl = be.pl; bpr = be.pr; bpt = be.pt; bpb = be.pb;
    }
    bbl += gutters.l as f64; bbr += gutters.r as f64;
    bbt += gutters.t as f64; bbb += gutters.b as f64;
    let bcdy = bx_cdy(es, b);
    let esc = es.escaped_extents.len;
    let bf0 = es.boxes[b].f0;
    let bfn = es.boxes[b].fn_;
    for round in 3 {
        if clips {
            if round > 0 { es.escaped_extents.resize(esc); }
            es.ext_l = 1.0e9; es.ext_t = 1.0e9;
        }
        // first without anything stuck, for the extent of the contents
        if clips && round == 0 { es.unstuck += 1; es.saw_sticky = false; }
        let bx = ax - sx;
        let by = ay - sy + bcdy;
        mr = ax - sx + bbl;
        mb = ay - sy + bbt;
        if !clips { mr = ax + bw_; mb = ay + bh_; }
        var c = es.boxes[b].first;
        var any_oof = false;
        let fast_txt = es.stx < 0 && es.sty < 0 && al == 1.0 && es.cur_tf < 0;
        while c >= 0 {
            if es.boxes[c].out >= 3 { any_oof = true; c = es.boxes[c].next; continue; }
            if fast_txt && es.boxes[c].kind == BX_TEXT && es.boxes[c].ext < 0 && c != legend {
                es.boxes[c].ax = bx;
                es.boxes[c].ay = by;
                es.boxes[c].clip = kclip as i32;
                es.boxes[c].iclip = kclip as i32;
                mr = max(mr, bx);
                mb = max(mb, by);
                c = es.boxes[c].next;
                continue;
            }
            var r = 0.0;
            var d = 0.0;
            if c == legend { let _r, _d = place(es, c, ax, ay, clip, kac, kcb, al); }
            else {
                let r1, d1 = place(es, c, bx, by, kclip, kac, kcb, al);
                r = r1;
                d = d1;
                // a scroller also reaches its children's margins and padding
                if clips {
                    let ck = es.boxes[c].kind;
                    if ck != BX_TEXT && ck != BX_INLINE && ck != BX_BR {
                        let under = if bpb == 0.0 && bbb == 0.0 && !is_bfc(es, b) { 0.0 } else { trailing_margin(es, b, c) };
                        d = max(d, by + es.boxes[c].y + es.boxes[c].h + under + bpb);
                        r = max(r, bx + es.boxes[c].x + es.boxes[c].w + bx_mr(es, c) + bpr);
                        es.ext_l = min(es.ext_l, bx + es.boxes[c].x - bx_ml(es, c) - bpl);
                        es.ext_t = min(es.ext_t, by + es.boxes[c].y - max(0.0, bx_mt(es, c)) - bpt);
                    }
                } else if es.boxes[c].inl {
                    // A line is as long as what stands in it with its margins.
                    let ck = es.boxes[c].kind;
                    if ck != BX_TEXT && ck != BX_INLINE && ck != BX_BR { r = max(r, bx + es.boxes[c].x + es.boxes[c].w + bx_mr(es, c)); }
                }
            }
            mr = max(mr, r);
            mb = max(mb, d);
            c = es.boxes[c].next;
        }
        if any_oof {
            c = es.boxes[b].first;
            while c >= 0 {
                if es.boxes[c].out >= 3 {
                    let r1, d1 = place_abs(es, c, bx, by, kcb, kac, kclip, al);
                    mr = max(mr, r1);
                    mb = max(mb, d1);
                }
                c = es.boxes[c].next;
            }
        }
        if (clips || b == es.root_box) && es.escaped_extents.len > esc {
            var keep = esc;
            for i in esc..es.escaped_extents.len {
                let v = es.escaped_extents[i];
                if v.clip == kclip {
                    mr = max(mr, v.right); mb = max(mb, v.bottom);
                    es.ext_l = min(es.ext_l, v.left); es.ext_t = min(es.ext_t, v.top);
                } else if b != es.root_box {
                    es.escaped_extents[keep] = v;
                    keep += 1;
                }
            }
            es.escaped_extents.resize(keep);
        }
        for i in bf0..bf0 + bfn {
            let f = es.frags[i];
            mr = max(mr, bx + scroll_right(f));
            if clips && es.boxes[b].vertical_stack && (back & 2) != 0 { es.ext_t = min(es.ext_t, by + f.y - bpt); }
            if clips { es.ext_l = min(es.ext_l, bx + f.x - min(0.0, f.hang as f64) - bpl); }
            if f.k == 1 { mb = max(mb, by + f.y + f.h); }
        }
        if es.col_runs.len > 0 { mr = max(mr, column_right(es, b, bx)); }
        if !clips { break; }
        let cwid = bw_ - bbl - bbr;
        let chei = bh_ - bbt - bbb;
        var sw = max(cwid, if (back & 1) != 0 { bx + bbl + cwid - es.ext_l } else { mr - bx - bbl });
        var sh = max(chei, if (back & 2) != 0 { ay - sy + bbt + chei - es.ext_t } else { mb - (ay - sy) - bbt });
        if (scroll_x || scroll_y) && es.boxes[b].kind == BX_GRID {
            let grid = bx_grid(es, b);
            if grid >= 0 {
                // Grid layout stores logical track extents. Padding
                // and scroll offsets here are in physical coordinates.
                let vertical = es.boxes[b].vertical_stack;
                let g = es.ginfo[grid];
                sw = max(sw, bpl + (if vertical { g.track_h } else { g.track_w }) + bpr);
                sh = max(sh, bpt + (if vertical { g.track_w } else { g.track_h }) + bpb);
            }
        }
        // A box inside a column reports the continuous geometry of
        // its in-flow contents. Positioned descendants participate in
        // the column's overflow instead.
        if (open_x || open_y) && es.col_runs.len > 0 &&
            (bx_sl_n(es, b) > 1 || any_oof || mr > ax + bw_ || mb > ay + bh_) && positioned_column_root(es, b) >= 0 {
            let item_w, item_h = unfragmented_size(es, es.boxes[b]);
            sw = item_w - bbl - bbr;
            sh = item_h - bbt - bbb;
            var flow = es.boxes[b].first;
            while flow >= 0 {
                let child = es.boxes[flow];
                if child.out < 3 {
                    let right, bottom = content_extent(es, flow, true);
                    sw = max(sw, right - bx - bbl);
                    sh = max(sh, bottom - by - bbt);
                }
                flow = child.next;
            }
        }
        if round == 0 { bx_set_sw(es, b, sw); bx_set_sh(es, b, sh); }
        let again = round == 0 && es.unstuck == 1 && es.saw_sticky;
        if round == 0 { es.unstuck -= 1; es.saw_sticky = es.saw_sticky || saw; }
        let x0, x1 = scroll_span(if scroll_x { sw - cwid } else { 0.0 }, (back & 1) != 0);
        let y0, y1 = scroll_span(if scroll_y { sh - chei } else { 0.0 }, (back & 2) != 0);
        if node < 0 || (!again && sx >= x0 - 0.01 && sx <= x1 + 0.01 && sy >= y0 - 0.01 && sy <= y1 + 0.01) { break; }
        sx = max(x0, min(sx, x1));
        sy = max(y0, min(sy, y1));
        if scroll_x { nd_set_sx(es, node, sx); }
        if scroll_y { nd_set_sy(es, node, sy); }
    }
    es.stx = stx;
    es.sty = sty;
    es.fcb = fcb;
    es.fclip = fclip;
    if clips { es.ext_tf = ext_tf; es.ext_l = min(ext_l, ax); es.ext_t = min(ext_t, ay); }
    if clips {
        return if open_x { max(ax + bw_, mr) } else { ax + bw_ }, if open_y { max(ay + bh_, mb) } else { ay + bh_ };
    }
    // What sticks out of a box with layout containment is only ink.
    if own && contained(es, st) & HOLD_LAYOUT != 0 { return ax + bw_, ay + bh_; }
    return mr, mb;
}
// Lay out and place the absolutely positioned box c; (ox, oy) is its parent's
// origin, for the static position.
// Where an absolutely positioned box would be: the start, from its parent's
// border edge, of the space it has along an axis, the size of that, and what
// share of the room left goes before it.
fn static_rtl(es: const Es&, c: i64) -> bool {
    let b = ifc_root(es, c);
    if b < 0 { return false; }
    if es.boxes[b].vertical_stack { return writing_axis(s_kw(es, es.boxes[b].st, X_WRITING_MODE)) < 0; }
    return es.boxes[b].kind != BX_GRID && es.boxes[b].kind != BX_FLEX && inline_from_end(es, c, b);
}
fn inline_from_end(es: const Es&, c: i64, root: i64) -> bool {
    let ext = es.boxes[c].ext;
    let up = es.boxes[root].vertical_stack && s_kw(es, es.boxes[root].st, X_WRITING_MODE) == W_SIDEWAYS_LR;
    if ext >= 0 && es.b_ext[ext].inline_anchor >= 0 { return (es.b_ext[ext].inline_anchor == 1) != up; }
    return is_rtl(es, root) != up;
}
fn static_side(es: Es&, c: i64, col: bool) -> f64, f64, f64 {
    let x = es.boxes[c];
    var at = lb_suy(es, x);
    if col { at = lb_sux(es, x); }
    if x.parent < 0 { return at, 0.0, 0.0; }
    let b = x.parent;
    let p = es.boxes[b];
    if bx_top(es, c) > 0 {
        // Top-layer boxes use the initial containing block and its logical
        // start corner, independent of the last in-flow child of the root.
        let bs = flow_prop(es, p.st, X_TOP);
        let is = flow_prop(es, p.st, X_LEFT);
        let end = if col { X_RIGHT } else { X_BOTTOM };
        let span = if col { es.vw } else { es.vh };
        return 0.0, span, if bs == end || is == end { 1.0 } else { 0.0 };
    }
    if p.kind != BX_GRID && p.kind != BX_FLEX && p.st >= 0 {
        let axis = abs_axis(es, x.st, p.st, col);
        let line = p.kind == BX_INLINE;
        let block_axis = col == (writing_axis(s_kw(es, p.st, X_WRITING_MODE)) != 0);
        // Only justify-items applies to an in-flow block.
        var how = axis.how;
        if how == W_AUTO && !line && !block_axis { how = self_align(es, b, c, X_JUSTIFY_SELF, X_JUSTIFY_ITEMS); }
        if how != W_AUTO && how != W_NORMAL && how != W_STRETCH && how != W_LEGACY {
            if str_eq_ascii(es, how, "anchor-center") { how = W_CENTER; }
            // A block's static rectangle spans the available inline size
            // at its hypothetical block position. An inline parent instead
            // supplies the line height at the hypothetical inline position.
            var extent = 0.0;
            if line && block_axis { extent = line_height(es, p.st); }
            if !line && !block_axis {
                extent = if col { p.w - hedge(es, b) } else { p.h - vedge(es, b) };
            }
            return if axis.back { at - extent } else { at }, extent, align_share(how, axis.back, axis.own_back);
        }
    }
    // The line box establishes the static position. An intermediate
    // inline may itself run in the opposite direction.
    if !col && p.kind != BX_GRID && p.kind != BX_FLEX {
        let root = ifc_root(es, c);
        if root >= 0 && es.boxes[root].vertical_stack && inline_from_end(es, c, root) { return at, 0.0, 1.0; }
    }
    if p.kind != BX_GRID && p.kind != BX_FLEX { if col && static_rtl(es, c) { return at, 0.0, 1.0; } return at, 0.0, 0.0; }
    var size = p.h - vedge(es, b);
    if col { size = p.w - hedge(es, b); }
    if p.kind == BX_FLEX && lb_sl_n(es, p) > 1 {
        // Align in the continuous flex container. Only the block axis
        // accumulates extent across fragments.
        let first = es.slices[lb_sl(es, p)];
        if col { size = (if p.vertical_stack { column_block_extent(es, p) } else { first.w }) - hedge(es, b); }
        else { size = (if p.vertical_stack { first.h } else { column_block_extent(es, p) }) - vedge(es, b); }
    }
    let vertical = writing_axis(s_kw(es, p.st, X_WRITING_MODE)) != 0;
    let block_axis = col == vertical;
    let edge = if col { X_RIGHT } else { X_BOTTOM };
    let back = flow_prop(es, p.st, if block_axis { X_TOP } else { X_LEFT }) == edge;
    let own = flow_prop(es, x.st, X_LEFT) == edge || flow_prop(es, x.st, X_TOP) == edge;
    // The logical block origin is mirrored when vertical lines stack right to left.
    if vertical && col && back { at -= size; }
    if p.kind == BX_GRID {
        let how = if block_axis { self_align(es, b, c, X_ALIGN_SELF, X_ALIGN_ITEMS) }
                  else { self_align(es, b, c, X_JUSTIFY_SELF, X_JUSTIFY_ITEMS) };
        // A reversed stack starts at the far edge. Across tracks only
        // normal and flow-relative alignment follow the reversed origin.
        let grid = bx_grid(es, b);
        if grid >= 0 {
            let info = es.ginfo[grid];
            let reversed = if block_axis { info.reverse_y } else { info.reverse_x };
            if reversed {
                let fill = if block_axis { info.fill_y } else { info.fill_x };
                let aligned = if fill || how == W_NORMAL { W_END } else { lane_align(how, true) };
                return at, size, align_share(aligned, back, own);
            }
        }
        return at, size, align_share(how, back, own);
    }
    if flex_is_row(es, b) != block_axis {
        let dir = s_kw(es, p.st, X_FLEX_DIRECTION);
        let rev = dir == W_ROW_REVERSE || dir == W_COLUMN_REVERSE;
        let jc = s_kw(es, p.st, X_JUSTIFY_CONTENT);
        if jc == W_CENTER || jc == W_SPACE_AROUND || jc == W_SPACE_EVENLY { return at, size, 0.5; }
        if jc == W_START || jc == W_END || col && (jc == W_LEFT || jc == W_RIGHT) { return at, size, align_share(jc, back, own); }
        if jc == W_LEFT || jc == W_RIGHT { return at, size, align_share(W_START, back, own); }
        if jc == W_FLEX_END { return at, size, align_share(W_END, back != rev, own); }
        return at, size, align_share(W_START, back != rev, own);
    }
    let al = item_align(es, b, c);
    let flip = flex_wraps_back(es, p.st);
    if flip && (al == W_FLEX_END || al == W_FLEX_START || al == W_STRETCH) { return at, size, align_share(al, !back, own); }
    return at, size, align_share(al, back, own);
}
// Is a style's height that of what is inside, however tall the place is?
fn fits_height(es: Es&, st: i64) -> bool {
    let k = s_kw(es, st, X_HEIGHT);
    return k == W_MIN_CONTENT || k == W_MAX_CONTENT || k == W_FIT_CONTENT;
}
// Whether an anchor defined in anchor_root is tree-scoped visible from query_root.
fn anchor_scope_visible(es: const Es&, anchor_root: i64, query_root: i64) -> bool {
    var r = query_root;
    while r >= 0 {
        if r == anchor_root { return true; }
        let host = nd_host(es, r);
        if host < 0 { break; }
        r = node_root(es, host);
    }
    return anchor_root < 0;
}
fn anchor_scope_matches(es: Es&, val: i64, name: i64) -> bool {
    if val < 0 || name < 0 { return false; }
    let s = es.strs[val];
    let mark = es.vt.len;
    css_tokens(es, s.start, s.start + s.len);
    var hit = false;
    for i in mark..es.vt.len {
        let tok = es.vt[i];
        if tok.t == VT_IDENT && (str_eq_ascii(es, tok.s, "all") || str_eq(es, tok.s, name)) { hit = true; break; }
    }
    es.vt.resize(mark);
    return hit;
}
// Scope names belong to the stylesheet tree, but boxes inherit through
// slots. A scope from ::part or ::slotted can come from a different tree.
fn anchor_scope_owner(es: Es&, node: i64, name: i64, root: i64) -> i64 {
    let as_atom = atom(es, "anchor-scope");
    var p = node;
    while p >= 0 {
        if es.nodes[p].kind == NK_ELEMENT && es.nodes[p].style >= 0 {
            let vi, _o = style_kept(es, es.cvars[..], es.styles[..], es.nodes[p].style, [as_atom], false, false);
            if vi >= 0 && es.cvars[vi].val >= 0 {
                let scope = if es.cvars[vi].scope >= 0 { es.cvars[vi].scope as i64 } else { node_root(es, p) };
                if scope == root && anchor_scope_matches(es, es.cvars[vi].val, name) { return p; }
            }
        }
        p = flat_up(es, p);
    }
    return -1;
}
fn anchor_default_name(es: Es&, st: i64) -> i64, i64 {
    if st < 0 { return -1, -1; }
    let pa = atom(es, "position-anchor");
    let vi, _o = style_kept(es, es.cvars[..], es.styles[..], st, [pa], false, false);
    if vi < 0 || es.cvars[vi].val < 0 { return W_NORMAL, -1; }
    let s = es.strs[es.cvars[vi].val];
    let mark = es.vt.len;
    css_tokens(es, s.start, s.start + s.len);
    var res: i64 = -1;
    if es.vt.len == mark + 1 && es.vt[mark].t == VT_IDENT {
        let name = es.vt[mark].s;
        if name == W_AUTO || name == W_NORMAL || str_starts_ascii(es, name, "--") { res = name; }
    }
    es.vt.resize(mark);
    return res, es.cvars[vi].scope;
}
// The same box for every part of an inline box that blocks interrupt.
fn whole_inline(es: const Es&, b: i64) -> i64 {
    if b < 0 || es.boxes[b].kind != BX_INLINE || es.boxes[b].node < 0 { return b; }
    let first = es.nodes[es.boxes[b].node].box;
    return if first >= 0 && bx_part(es, first) >= 0 { first } else { b };
}
// The box around b, where a block that interrupts an inline box is in it.
fn box_around(es: const Es&, b: i64) -> i64 {
    let owner = split_inline_owner(es, b);
    return if owner >= 0 { owner } else { whole_inline(es, es.boxes[b].parent) };
}
fn anchor_box_cb(es: const Es&, b: i64) -> i64 {
    let out_ = es.boxes[b].out;
    if out_ == 4 {
        if bx_top(es, b) > 0 { return -1; }
        var p = box_around(es, b);
        while p >= 0 && !holds_fixed(es, p) { p = box_around(es, p); }
        return p;
    }
    if out_ == 3 {
        var p = box_around(es, b);
        while p >= 0 && !positioned(es, p) && !holds_fixed(es, p) { p = box_around(es, p); }
        return p;
    }
    var p = box_around(es, b);
    while p >= 0 && (es.boxes[p].anon || es.boxes[p].kind == BX_INLINE && !positioned(es, p)) { p = box_around(es, p); }
    return p;
}
fn anchor_box_in(es: const Es&, b: i64, anc: i64) -> bool {
    if anc < 0 { return true; }
    var p = box_around(es, b);
    while p >= 0 {
        if p == anc { return true; }
        p = box_around(es, p);
    }
    return false;
}
fn anchor_acceptable(es: const Es&, i: i64, c: i64, cb_: i64) -> bool {
    let cb = whole_inline(es, cb_);
    if i == c || anchor_box_in(es, i, c) { return false; }
    if cb >= 0 && !anchor_box_in(es, i, cb) { return false; }
    var u = i;
    var steps: i64 = 0;
    while steps < 1024 {
        steps += 1;
        let ucb = anchor_box_cb(es, u);
        if ucb == cb { return es.boxes[u].out < 3 || u < c; }
        if ucb < 0 { return false; }
        u = ucb;
    }
    return false;
}
// Lists the boxes with an anchor name, in tree order.
fn anchor_list_names(es: Es&) {
    es.anchor_names.clear();
    es.anchor_last.clear();
    es.anchor_names_listed = es.anchor_names_kept;
    if !es.has_anchor_names { return; }
    let aname = atom(es, "anchor-name");
    for i in es.boxes.len {
        let q = es.boxes[i];
        if q.anon || q.st < 0 || q.node < 0 { continue; }
        let vi, _owner = style_kept(es, es.cvars[..], es.styles[..], q.st, [aname], false, false);
        if vi < 0 || es.cvars[vi].val < 0 { continue; }
        let s = es.strs[es.cvars[vi].val];
        let mark = es.vt.len;
        css_tokens(es, s.start, s.start + s.len);
        for k in mark..es.vt.len {
            if es.vt[k].t != VT_IDENT { continue; }
            let name = intern(es, es.vt[k].s);
            es.anchor_names.push(AnchorName { b: i, scope: es.cvars[vi].scope as i64, before: dict_or(es.anchor_last, name, -1) });
            es.anchor_last.insert(name, es.anchor_names.len - 1);
        }
        es.vt.resize(mark);
    }
}
fn anchor_find_box(es: Es&, c: i64, name: i64, query_root: i64, cb: i64) -> i64 {
    if name < 0 { return -1; }
    if name == W_AUTO || name == W_NORMAL {
        // The originating element is an implicit anchor for its generated
        // children. With normal this requires a non-none position-area.
        let q = es.boxes[c];
        if q.node < 0 { return -1; }
        let base = es.nodes[q.node].style;
        var source: i64 = q.node;
        if base == q.st {
            if es.top_sources.count == 0 { return -1; }
            source = dict_or(es.top_sources, q.node, -1);
            if source < 0 { return -1; }
        } else if base < 0 || (st_before(es, base) != q.st && st_after(es, base) != q.st) { return -1; }
        if name == W_NORMAL {
            let vi, _o = style_kept(es, es.cvars[..], es.styles[..], q.st, [atom(es, "position-area")], false, false);
            if vi < 0 || es.cvars[vi].val < 0 || str_eq_ascii(es, es.cvars[vi].val, "none") { return -1; }
        }
        let b = es.nodes[source].box;
        if b < 0 || b >= es.boxes.len || es.boxes[b].node != source || !anchor_acceptable(es, b, c, cb) { return -1; }
        if es.has_intrinsic_sizes {
            if anchor_hidden(es, source, q.node) { return -1; }
            anchor_used(es, source, q.node);
        }
        return b;
    }
    let aname = atom(es, "anchor-name");
    let qscope = if es.boxes[c].node >= 0 { anchor_scope_owner(es, es.boxes[c].node, name, query_root) } else { -1 };
    var best: i64 = -1;
    // Last acceptable anchor in tree order wins.
    if !es.anchor_names_listed { anchor_list_names(es); }
    var at = dict_or(es.anchor_last, intern(es, name), -1);
    while at >= 0 {
        let a = es.anchor_names[at];
        at = a.before;
        let node = es.boxes[a.b].node as i64;
        let aroot = if a.scope >= 0 { a.scope } else { node_root(es, node) };
        if !anchor_scope_visible(es, aroot, query_root) || anchor_scope_owner(es, node, name, aroot) != qscope { continue; }
        if !anchor_acceptable(es, a.b, c, cb) { continue; }
        if es.has_intrinsic_sizes && anchor_hidden(es, node, es.boxes[c].node) { continue; }
        best = a.b;
        break;
    }
    if best >= 0 && es.has_intrinsic_sizes { anchor_used(es, es.boxes[best].node, es.boxes[c].node); }
    return best;
}
fn anchor_named(es: Es&, st: i64) -> bool {
    let at, _owner = style_kept(es, es.cvars[..], es.styles[..], st, [atom(es, "anchor-name")], false, false);
    return at >= 0 && es.cvars[at].val >= 0 && !str_eq_ascii(es, es.cvars[at].val, "none");
}
// Where an anchor is, painted at r, when the columns of `root` are one long
// one and the containing block, in them too, stays where it begins.
fn anchor_in_flow(es: Es&, ab: i64, cb: i64, root: i64, r: Rect) -> Rect {
    let p = es.boxes[root];
    let run = es.col_runs[lb_cr(es, p)];
    if run.pitch == 0.0 || run.h <= 0.0 { return r; }
    let q = es.boxes[ab];
    let holder = es.boxes[cb];
    var first = Slice {};
    if lb_sl_n(es, holder) > 0 { first = es.slices[lb_sl(es, holder)]; }
    let from = column_of(es, cb);
    var pieces: Rect[>..] = [];
    var at: i64 = -1;
    // A box that is split where a spanner or a block is has no single column.
    if q.node >= 0 && es.nodes[q.node].style == q.st && (q.kind == BX_INLINE || es.nodes[q.node].box != ab || bx_part(es, ab) >= 0) {
        let mark = es.rect_out.len;
        let flat = es.rect_flat;
        es.rect_flat = true;
        placed_rects(es, q.node);
        es.rect_flat = flat;
        var i = mark;
        while i + 3 < es.rect_out.len {
            pieces.push(Rect { x: es.rect_out[i] + es.doc_sx, y: es.rect_out[i + 1] + es.doc_sy, w: es.rect_out[i + 2], h: es.rect_out[i + 3] });
            i += 4;
        }
        es.rect_out.resize(mark);
    } else {
        at = column_of(es, ab);
        for i in lb_sl(es, q)..lb_sl(es, q) + lb_sl_n(es, q) {
            let z = es.slices[i];
            pieces.push(Rect { x: q.ax + z.x, y: q.ay + z.y, w: z.w, h: z.h });
        }
        if pieces.len == 0 { pieces.push(r); }
    }
    if pieces.len == 0 { return r; }
    var left = 1.0e30; var top = 1.0e30;
    var right = -1.0e30; var bottom = -1.0e30;
    for z, i in pieces {
        let k = if at >= 0 { at + i } else { max(0.0, floor((z.x - p.ax - run.x) / run.pitch + 0.0001)) as! i64 };
        let x = z.x - column_offset(run.pitch, k) + column_offset(run.pitch, from) - first.x;
        let y = z.y + ((k - from) as f64) * run.h - first.y;
        left = min(left, x); top = min(top, y);
        right = max(right, x + z.w); bottom = max(bottom, y + z.h);
    }
    return Rect { x: left, y: top, w: right - left, h: bottom - top };
}
// Where anchor `ab` is now, as transform `tf` around the containing block `cb`
// has it.
fn anchor_live(es: Es&, ab: i64, cb: i64, tf: i64) -> Rect {
    let q = es.boxes[ab];
    var r = Rect { x: q.ax, y: q.ay, w: q.w, h: q.h };
    // A spanner can break an anchor in columns into several boxes.
    if q.kind == BX_INLINE || es.col_runs.len > 0 {
        if q.node >= 0 && es.nodes[q.node].style == q.st {
            let flat = es.rect_flat;
            es.rect_flat = true;
            r = placed_rect(es, q.node);
            es.rect_flat = flat;
            r.x += es.doc_sx; r.y += es.doc_sy;
        } else if q.kind == BX_INLINE { r = inline_bounds(es, ab); }
    }
    let columns = if cb >= 0 && es.col_runs.len > 0 && !es.paginating { positioned_column_root(es, cb) } else { -1 };
    if columns >= 0 { r = anchor_in_flow(es, ab, cb, columns, r); }
    // In a fragmented block, anchor queries precede projection
    // into a physical column. Use the unfragmented dimensions
    // of a split anchor, not its painted union across columns.
    else if cb >= 0 && lb_sl_n(es, es.boxes[cb]) > 1 && lb_sl_n(es, q) > 1 &&
        es.boxes[cb].kind == BX_BLOCK && q.vertical_stack == es.boxes[cb].vertical_stack {
        let first = es.slices[lb_sl(es, q)];
        r.w = if q.vertical_stack { first.all } else { first.w };
        r.h = if q.vertical_stack { first.h } else { first.all };
    }
    var k = bx_tf(es, ab);
    if k == tf || k >= es.tforms.len { return r; }
    var px = [r.x, r.x + r.w, r.x, r.x + r.w];
    var py = [r.y, r.y, r.y + r.h, r.y + r.h];
    while k >= 0 && k != tf && k < es.tforms.len {
        let t = es.tforms[k];
        for i in 4 { let x, y = tf_map(t, px[i], py[i]); px[i] = x; py[i] = y; }
        k = t.parent;
    }
    let x0 = min(min(px[0], px[1]), min(px[2], px[3]));
    let y0 = min(min(py[0], py[1]), min(py[2], py[3]));
    return Rect { x: x0, y: y0, w: max(max(px[0], px[1]), max(px[2], px[3])) - x0, h: max(max(py[0], py[1]), max(py[2], py[3])) - y0 };
}
// How far an anchor has moved from where layout alone puts it: by scrolling
// around it, sticking, or following an anchor of its own. `x_by` and `y_by`
// are the nearest boxes that scroll it, -1 for none and -2 for the page.
fn anchor_step(es: const Es&, t: AnchorTravel&, of: i64, tf: i64, x: f64, y: f64) {
    if x == 0.0 && y == 0.0 { return; }
    var dx = x; var dy = y;
    var k = of;
    while k >= 0 && k != tf && k < es.tforms.len {
        let m = es.tforms[k];
        let nx = m.a * dx + m.c * dy;
        dy = m.b * dx + m.d * dy; dx = nx;
        k = m.parent;
    }
    t.x += dx; t.y += dy;
}
// The transform that is box b's own, or -1.
fn own_tform(es: const Es&, b: i64) -> i64 {
    let m = bx_m3(es, b);
    let tf = bx_tf(es, b);
    return if m >= 0 && m < es.form3.len && tf >= 0 && tf < es.tforms.len && es.form3[m].tf == tf { tf } else { -1 };
}
fn anchor_travel(es: const Es&, ab: i64, c: i64, cb: i64, tf: i64) -> AnchorTravel {
    var t = AnchorTravel {};
    let stop = whole_inline(es, cb);
    var u = ab;
    var pinned = false;
    while u >= 0 && u != stop {
        let q = es.boxes[u];
        let area = if q.out >= 3 { lb_garea(es, q) } else { -1 };
        // What moves a box itself is measured outside its own transform.
        var outside = bx_tf(es, u);
        if own_tform(es, u) >= 0 { outside = es.tforms[outside].parent; }
        anchor_step(es, t, outside, tf, bx_sdx(es, u), bx_sdy(es, u));
        if area >= 0 { anchor_step(es, t, outside, tf, es.gabs[area].follow_x, es.gabs[area].follow_y); }
        if q.out == 4 { pinned = true; }
        let p = if q.out >= 3 { anchor_box_cb(es, u) } else { box_around(es, u) };
        if q.out != 4 || p >= 0 { pinned = false; }
        if p >= 0 && p != stop && clips_content(es, p) && es.boxes[p].node >= 0 {
            let v = es.boxes[p];
            if t.x_by == -1 && scroll_axis(es, v.st, X_OVERFLOW_X) { t.x_by = p; }
            if t.y_by == -1 && scroll_axis(es, v.st, X_OVERFLOW_Y) { t.y_by = p; }
            anchor_step(es, t, bx_tf(es, p), tf, -nd_sx(es, v.node), -nd_sy(es, v.node));
        }
        u = p;
    }
    if cb < 0 {
        // The page scrolls under fixed boxes.
        let fixed = es.boxes[c].out == 4;
        if fixed && !pinned {
            t.x -= es.doc_sx; t.y -= es.doc_sy;
            if t.x_by == -1 { t.x_by = -2; }
            if t.y_by == -1 { t.y_by = -2; }
        } else if !fixed && pinned { t.x += es.doc_sx; t.y += es.doc_sy; }
    }
    return t;
}
// Is anchor `ab` out of sight for box c, whose containing block clips at
// `stop`? Only what is between the two counts.
fn anchor_gone(es: Es&, ab: i64, stop: i64) -> bool {
    let q = es.boxes[ab];
    if q.st >= 0 && s_kw(es, q.st, X_VISIBILITY) != W_VISIBLE { return true; }
    var u = ab;
    while u >= 0 {
        let area = lb_garea(es, es.boxes[u]);
        if es.boxes[u].out >= 3 && area >= 0 && es.gabs[area].unseen { return true; }
        u = box_around(es, u);
    }
    var r = Rect { x: q.ax, y: q.ay, w: q.w, h: q.h };
    if q.kind == BX_INLINE { r = anchor_live(es, ab, -1, bx_tf(es, ab)); }
    var tf = bx_tf(es, ab);
    var i = q.clip as i64;
    if own_tform(es, ab) >= 0 {
        let t = es.tforms[tf];
        r = turned_bounds(t, r);
        i = t.clip; tf = t.parent;
    }
    for _step in es.clips.len {
        if i == stop || i < 0 || i >= es.clips.len { break; }
        let k = es.clips[i];
        let x0 = max(r.x, k.own.x); let x1 = min(r.x + r.w, k.own.x + k.own.w);
        let y0 = max(r.y, k.own.y); let y1 = min(r.y + r.h, k.own.y + k.own.h);
        if x1 < x0 || y1 < y0 || x1 == x0 && r.w > 0.0 || y1 == y0 && r.h > 0.0 { return true; }
        r = Rect { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
        i = k.in_;
        if i < 0 && tf >= 0 && tf < es.tforms.len {
            let t = es.tforms[tf];
            r = turned_bounds(t, r);
            i = t.clip; tf = t.parent;
        }
    }
    return false;
}
fn turned_bounds(t: const TForm&, r: Rect) -> Rect {
    let ax, ay = tf_map(t, r.x, r.y);
    let bx, by = tf_map(t, r.x + r.w, r.y);
    let cx, cy = tf_map(t, r.x, r.y + r.h);
    let dx, dy = tf_map(t, r.x + r.w, r.y + r.h);
    let x0 = min(min(ax, bx), min(cx, dx));
    let y0 = min(min(ay, by), min(cy, dy));
    return Rect { x: x0, y: y0, w: max(max(ax, bx), max(cx, dx)) - x0, h: max(max(ay, by), max(cy, dy)) - y0 };
}
fn anchor_note(es: Es&, ab: i64, c: i64, cb: i64, live: Rect, travel: AnchorTravel) {
    var i = es.anchor_uses.len - 1;
    while i >= 0 && es.anchor_uses[i].c == c {
        if es.anchor_uses[i].ab == ab { return; }
        i -= 1;
    }
    es.anchor_uses.push(AnchorUse { ab: ab, c: c, cb: cb, tf: es.cur_tf, live: live, x: travel.x, y: travel.y });
}
// Does every box still have the place its anchor gave it, now that all are
// placed?
fn anchors_moved(es: Es&) -> bool {
    for i in es.anchor_uses.len {
        let u = es.anchor_uses[i];
        if u.clip >= 0 {
            if anchor_gone(es, u.ab, u.clip) != u.gone { return true; }
            continue;
        }
        let r = anchor_live(es, u.ab, u.cb, u.tf);
        if !(abs_f(r.x - u.live.x) < 0.01 && abs_f(r.y - u.live.y) < 0.01 && abs_f(r.w - u.live.w) < 0.01 && abs_f(r.h - u.live.h) < 0.01) { return true; }
        let t = anchor_travel(es, u.ab, u.c, u.cb, u.tf);
        if !(abs_f(t.x - u.x) < 0.01 && abs_f(t.y - u.y) < 0.01) { return true; }
    }
    return false;
}
// The rectangle that box c is placed by. Box c only follows what moves its
// default anchor. Another anchor is where it is now in the axes in which the
// same box scrolls both, else where it is without any scrolling.
fn anchor_rect(es: Es&, ab: i64, c: i64, cb: i64, x: bool, y: bool) -> Rect {
    var r = anchor_live(es, ab, cb, es.cur_tf);
    let t = anchor_travel(es, ab, c, cb, es.cur_tf);
    anchor_note(es, ab, c, cb, r, t);
    let a = es.anchoring;
    if a.ab >= 0 && t.x_by == a.now.x_by { if x { es.anchoring.follow_x = true; } } else { r.x -= t.x; }
    if a.ab >= 0 && t.y_by == a.now.y_by { if y { es.anchoring.follow_y = true; } } else { r.y -= t.y; }
    return r;
}
// Take ab for the default anchor of box c.
fn anchor_begin(es: Es&, ab: i64, c: i64, cb: i64) {
    es.anchoring = Anchoring { ab: ab };
    if ab >= 0 { es.anchoring.now = anchor_travel(es, ab, c, cb, es.cur_tf); }
}
fn anchor_visibility(es: Es&, st: i64) -> bool, bool, bool {
    let v, _o = style_kept(es, es.cvars[..], es.styles[..], st, [atom(es, "position-visibility")], false, false);
    if v < 0 || es.cvars[v].val < 0 { return false, true, false; }
    let s = es.strs[es.cvars[v].val];
    var valid = false; var seen = false; var inside = false;
    let mark = es.vt.len;
    css_tokens(es, s.start, s.start + s.len);
    for i in mark..es.vt.len {
        let t = es.vt[i];
        if t.t != VT_IDENT { continue; }
        if str_eq_ascii(es, t.s, "anchor-valid") { valid = true; }
        else if str_eq_ascii(es, t.s, "anchor-visible") { seen = true; }
        else if str_eq_ascii(es, t.s, "no-overflow") { inside = true; }
    }
    es.vt.resize(mark);
    return valid, seen, inside;
}
fn anchor_resolve_cval(es: Es&, st: i64, v: CVal, base: f64) -> f64, bool {
    if v.k == CV_LEN { return v.a + v.b * base / 100.0, false; }
    if v.k == CV_DIM {
        if v.s == U_PCT { return v.a * base / 100.0, false; }
        es.cx_st = st; es.cx_lh = st; es.cx_zoom = st_zoom(es, st); es.cx_node = es.styles[st].node;
        return css_abs_px(es, v.a, v.s, s_fs(es, st)), false;
    }
    if v.k == CV_CALC {
        es.cx_st = st; es.cx_lh = st; es.cx_zoom = st_zoom(es, st); es.cx_node = es.styles[st].node;
        let vv = css_calc(es, v.s, s_fs(es, st), base);
        if vv - vv != 0.0 { return 0.0, true; }
        return vv, false;
    }
    return 0.0, true;
}
// The style whose writing mode the words of anchor() follow: st, or
// with -1 that of the containing block.
fn anchor_flow(es: const Es&, cb: i64, st: i64) -> i64 {
    if st >= 0 { return st; }
    let b = if cb >= 0 { cb } else { es.root_box };
    return if b < 0 || es.boxes[b].anon { -1 } else { es.boxes[b].st as i64 };
}
// Whether the start of an axis is its right or bottom edge.
fn anchor_back(es: const Es&, cb: i64, st: i64, across: bool) -> bool {
    let of = anchor_flow(es, cb, st);
    if of < 0 { return false; }
    let line = flow_prop(es, of, X_LEFT);
    let lies = line == X_LEFT || line == X_RIGHT;
    let start = if lies == across { line } else { flow_prop(es, of, X_TOP) };
    return start == X_RIGHT || start == X_BOTTOM;
}
fn anchor_upright(es: const Es&, cb: i64, st: i64) -> bool {
    let of = anchor_flow(es, cb, st);
    return of >= 0 && writing_axis(s_kw(es, of, X_WRITING_MODE)) != 0;
}
fn anchor_append_px(es: Es&, out: u16[>..]&, px: f64) {
    let u0 = es.units.len;
    units_num(es, px);
    units_ascii(es, "px");
    for k in u0..es.units.len { out.push(es.units[k]); }
    es.units.resize(u0);
}
fn anchor_match_fn(es: const Es&, pos: i64, hi: i64) -> i64 {
    // Returns 1 for "anchor(", 2 for "anchor-size(", 0 otherwise.
    if pos + 6 >= hi { return 0; }
    if ascii_lower(es.units[pos] as i64) != 'a' || ascii_lower(es.units[pos + 1] as i64) != 'n' ||
       ascii_lower(es.units[pos + 2] as i64) != 'c' || ascii_lower(es.units[pos + 3] as i64) != 'h' ||
       ascii_lower(es.units[pos + 4] as i64) != 'o' || ascii_lower(es.units[pos + 5] as i64) != 'r' { return 0; }
    if es.units[pos + 6] as i64 == '(' { return 1; }
    if pos + 11 < hi && es.units[pos + 6] as i64 == '-' &&
       ascii_lower(es.units[pos + 7] as i64) == 's' && ascii_lower(es.units[pos + 8] as i64) == 'i' &&
       ascii_lower(es.units[pos + 9] as i64) == 'z' && ascii_lower(es.units[pos + 10] as i64) == 'e' &&
       es.units[pos + 11] as i64 == '(' { return 2; }
    return 0;
}
// Recursively resolve anchor() and anchor-size() inside es.units[lo..hi], appending to out.
recursive fn anchor_subst(es: Es&, c: i64, cb: i64, st: i64, prop: i64, lo: i64, hi: i64, x0: f64, y0: f64, cw: f64, ch: f64, out: u16[>..]&, flip_frac: bool = false, swap: bool = false) -> bool {
    var i = lo;
    while i < hi {
        let prev_ok = i == lo || !is_css_ident(es.units[i - 1] as i64);
        let kind = if prev_ok { anchor_match_fn(es, i, hi) } else { 0 };
        if kind == 0 { out.push(es.units[i]); i += 1; continue; }
        let open = i + (if kind == 1 { 6 } else { 11 });
        let close = css_scan(es, open + 1, hi, ')', -1, -1);
        if close >= hi { return false; }
        // Split top-level comma inside anchor(...).
        var comma: i64 = -1;
        var depth: i64 = 0;
        for k in (open + 1)..close {
            let u = es.units[k] as i64;
            if u == '(' { depth += 1; }
            else if u == ')' { depth -= 1; }
            else if u == ',' && depth == 0 { comma = k; break; }
        }
        let arg_end = if comma >= 0 { comma } else { close };
        let mark = es.vt.len;
        css_tokens(es, open + 1, arg_end);
        let tend = es.vt.len;
        var aname: i64 = -1;
        var kw: i64 = -1;
        var pct = 0.0;
        var has_pct = false;
        var bad = false;
        for ti in mark..tend {
            let tok = es.vt[ti];
            if tok.t == VT_IDENT && str_starts_ascii(es, tok.s, "--") { if aname >= 0 { bad = true; } aname = tok.s; }
            else if tok.t == VT_IDENT { if kw >= 0 || has_pct { bad = true; } kw = tok.s; }
            else if tok.t == VT_DIM && tok.s == U_PCT && kind == 1 { if kw >= 0 || has_pct { bad = true; } pct = tok.a / 100.0; has_pct = true; }
            else if tok.t == VT_FUNC && css_is_math(es, tok.s) && kind == 1 {
                if kw >= 0 || has_pct { bad = true; }
                else {
                    es.cx_st = st; es.cx_lh = st; es.cx_zoom = st_zoom(es, st); es.cx_node = es.styles[st].node;
                    let v = css_calc_tok(es, tok, s_fs(es, st), 100.0);
                    if v - v != 0.0 { bad = true; } else { pct = v / 100.0; has_pct = true; }
                }
            }
            else { bad = true; }
        }
        es.vt.resize(mark);
        var declaration_root: i64 = -1;
        if aname < 0 {
            let def, root = anchor_default_name(es, st);
            if es.anchoring.ab < 0 { es.anchoring.missing = true; }
            aname = def;
            declaration_root = root;
        }
        let is_inset = prop >= X_TOP && prop <= X_LEFT;
        let is_size = prop >= X_WIDTH && prop <= X_MAX_HEIGHT;
        let is_margin = prop >= X_MARGIN_TOP && prop <= X_MARGIN_LEFT;
        var resolved_ok = false;
        var px = 0.0;
        if kind == 1 && !is_inset { return false; }
        if kind == 2 && !is_inset && !is_size && !is_margin { return false; }
        if !bad && aname >= 0 && c >= 0 {
            let qroot = if declaration_root >= 0 { declaration_root } else if es.boxes[c].node >= 0 { node_root(es, es.boxes[c].node) } else { es.doc };
            let ab = anchor_find_box(es, c, aname, qroot, cb);
            if ab >= 0 {
                let ax = anchor_rect(es, ab, c, cb, kind == 1 && (prop == X_LEFT || prop == X_RIGHT), kind == 1 && (prop == X_TOP || prop == X_BOTTOM));
                if kind == 1 {
                    // A word names a side in the axis the value was written
                    // for, which a fallback can turn into the other one.
                    let horiz = prop == X_LEFT || prop == X_RIGHT;
                    let across = horiz != swap;
                    var frac = if anchor_back(es, cb, -1, across) { 1.0 - pct } else { pct };
                    var has_frac = has_pct;
                    var is_rel_kw = false;
                    if !has_frac && kw >= 0 {
                        let far = prop == X_RIGHT || prop == X_BOTTOM;
                        has_frac = true;
                        if str_eq_ascii(es, kw, if across { "left" } else { "top" }) { frac = 0.0; }
                        else if str_eq_ascii(es, kw, if across { "right" } else { "bottom" }) { frac = 1.0; }
                        else if str_eq_ascii(es, kw, "center") { frac = 0.5; }
                        else if str_eq_ascii(es, kw, "start") { frac = if anchor_back(es, cb, -1, across) { 1.0 } else { 0.0 }; }
                        else if str_eq_ascii(es, kw, "end") { frac = if anchor_back(es, cb, -1, across) { 0.0 } else { 1.0 }; }
                        else if str_eq_ascii(es, kw, "self-start") { frac = if anchor_back(es, cb, st, across) { 1.0 } else { 0.0 }; }
                        else if str_eq_ascii(es, kw, "self-end") { frac = if anchor_back(es, cb, st, across) { 0.0 } else { 1.0 }; }
                        else if str_eq_ascii(es, kw, "inside") { frac = if far { 1.0 } else { 0.0 }; is_rel_kw = true; }
                        else if str_eq_ascii(es, kw, "outside") { frac = if far { 0.0 } else { 1.0 }; is_rel_kw = true; }
                        else { has_frac = false; }
                    }
                    if has_frac {
                        if flip_frac && !is_rel_kw { frac = 1.0 - frac; }
                        if horiz {
                            let edge = ax.x + ax.w * frac;
                            px = if prop == X_LEFT { edge - x0 } else { x0 + cw - edge };
                        } else {
                            let edge = ax.y + ax.h * frac;
                            px = if prop == X_TOP { edge - y0 } else { y0 + ch - edge };
                        }
                        resolved_ok = true;
                    }
                } else {
                    // anchor-size()
                    var use_w = prop == X_WIDTH || prop == X_MIN_WIDTH || prop == X_MAX_WIDTH || prop == X_LEFT || prop == X_RIGHT || prop == X_MARGIN_LEFT || prop == X_MARGIN_RIGHT;
                    var valid_kw = true;
                    if kw >= 0 {
                        if str_eq_ascii(es, kw, "width") { use_w = true; }
                        else if str_eq_ascii(es, kw, "height") { use_w = false; }
                        else if str_eq_ascii(es, kw, "inline") { use_w = !anchor_upright(es, cb, -1); }
                        else if str_eq_ascii(es, kw, "block") { use_w = anchor_upright(es, cb, -1); }
                        else if str_eq_ascii(es, kw, "self-inline") { use_w = !anchor_upright(es, cb, st); }
                        else if str_eq_ascii(es, kw, "self-block") { use_w = anchor_upright(es, cb, st); }
                        else { valid_kw = false; }
                    }
                    if valid_kw {
                        if swap && kw >= 0 { use_w = !use_w; }
                        px = if use_w { ax.w } else { ax.h };
                        resolved_ok = true;
                    }
                }
            }
        }
        if resolved_ok {
            anchor_append_px(es, out, px / st_zoom(es, st));
        } else {
            if comma < 0 { return false; }
            if !anchor_subst(es, c, cb, st, prop, comma + 1, close, x0, y0, cw, ch, out, flip_frac, swap) { return false; }
        }
        i = close + 1;
    }
    return true;
}
fn anchor_subst_str(es: Es&, c: i64, cb: i64, st: i64, prop: i64, lo: i64, hi: i64, x0: f64, y0: f64, cw: f64, ch: f64, flip_frac: bool = false, swap: bool = false) -> i64, bool {
    var out: u16[>..] = [];
    if !anchor_subst(es, c, cb, st, prop, lo, hi, x0, y0, cw, ch, out, flip_frac, swap) { return -1, false; }
    let u0 = es.units.len;
    for k in out.len { es.units.push(out[k]); }
    return str_from_tail(es, u0), true;
}
fn anchor_eval_len(es: Es&, c: i64, cb: i64, st: i64, prop: i64, v: CVal, base: f64, x0: f64, y0: f64, cw: f64, ch: f64, flip_frac: bool = false, swap: bool = false) -> f64, bool, i64 {
    let s = es.strs[v.s];
    let sub, ok = anchor_subst_str(es, c, cb, st, prop, s.start, s.start + s.len, x0, y0, cw, ch, flip_frac, swap);
    if !ok || sub < 0 { return 0.0, true, -1; }
    let ss = es.strs[sub];
    let mark = es.vt.len;
    css_tokens(es, ss.start, ss.start + ss.len);
    let n = es.vt.len - mark;
    var val = 0.0;
    var bad = true;
    if n == 1 {
        let cv = css_value(es, es.vt[mark], 'l');
        let vv, va = anchor_resolve_cval(es, st, cv, base);
        val = vv; bad = va;
    }
    es.vt.resize(mark);
    if !bad && (prop >= X_WIDTH && prop <= X_MAX_HEIGHT) { val = max(0.0, val); }
    return val, bad, sub;
}
// A tactic permutes physical edges. Keep its inverse so an inset, its
// anchor query, margins and the corresponding dimension move together.
struct PositionOption {
    body: i64 = -1, area: i64 = -1, scope: i64 = -1, entry: i64 = -1,
    source: i64[4] = [X_TOP, X_RIGHT, X_BOTTOM, X_LEFT],
}
fn flip_area(side: i64, reverse: bool) -> i64 {
    return if reverse && side != 3 { -side } else { side };
}
fn position_options(es: Es&, text: i64, root: i64, cst: i64, opts: PositionOption[>..]&) {
    let v = es.strs[text];
    let mark = es.vt.len;
    css_tokens(es, v.start, v.start + v.len);
    let end = es.vt.len;
    let vertical = cst >= 0 && writing_axis(s_kw(es, cst, X_WRITING_MODE)) != 0;
    let bs = if cst >= 0 { flow_prop(es, cst, X_TOP) } else { X_TOP };
    let ls = if cst >= 0 { flow_prop(es, cst, X_LEFT) } else { X_LEFT };
    var option = PositionOption {};
    var name: i64 = -1;
    var start = mark;
    var entry: i64 = 0;
    for i in mark..end+1 {
        if i == end || es.vt[i].t == VT_CHAR && es.vt[i].s == ',' {
            option.entry = entry;
            entry += 1;
            if name >= 0 {
                let body, scope = find_position_try(es, name, root);
                option.body = body;
                option.scope = scope;
            }
            if i > start && (name < 0 || option.body >= 0) { opts.push(option); }
            name = -1; start = i+1; option = PositionOption {};
            continue;
        }
        let t = es.vt[i];
        if t.t != VT_IDENT { continue; }
        if str_starts_ascii(es, t.s, "--") { name = t.s; continue; }
        let word = str_lower_ascii(es, t.s);
        let old = option.source;
        if str_eq_ascii(es, word, "flip-start") {
            let b = bs - X_TOP; let l = ls - X_TOP;
            option.source[b] = old[l]; option.source[l] = old[b];
            option.source[(b+2)%4] = old[(l+2)%4]; option.source[(l+2)%4] = old[(b+2)%4];
        } else if str_eq_ascii(es, word, "flip-x") || str_eq_ascii(es, word, if vertical { "flip-block" } else { "flip-inline" }) {
            option.source[1] = old[3]; option.source[3] = old[1];
        } else if str_eq_ascii(es, word, "flip-y") || str_eq_ascii(es, word, if vertical { "flip-inline" } else { "flip-block" }) {
            option.source[0] = old[2]; option.source[2] = old[0];
        } else if i == start {
            option.area = word;
        } else if option.area >= 0 {
            let at = es.units.len;
            units_add(es, option.area); es.units.push(32); units_add(es, word);
            option.area = str_from_tail(es, at);
        }
    }
    es.vt.resize(mark);
}
struct PositionValues {
    inset: CVal[4] = [CVal {};4], margin: CVal[4] = [CVal {};4], sizes: CVal[6] = [CVal {};6], area: i64 = -1, anchor: i64 = -1
}
fn position_declaration(es: const Es&, st: i64, dl: CssDecl, values: PositionValues&) {
    let prop = decl_prop(es, st, dl);
    let x = es.styles[st].extra;
    if x >= 0 && prop >= X_MARGIN_TOP && prop <= X_LEFT && (es.style_ext[x].try_priority & (1 << (prop - X_MARGIN_TOP)) as i32) != 0 { return; }
    // Reverting just the fallback layer exposes the cascaded base value.
    let v = if dl.v.k == CV_KW && (dl.v.s == W_REVERT_LAYER || dl.v.s == W_REVERT_RULE) { CVal {} } else { dl.v };
    if prop >= X_TOP && prop <= X_LEFT { values.inset[prop - X_TOP] = v; }
    else if prop >= X_MARGIN_TOP && prop <= X_MARGIN_LEFT { values.margin[prop - X_MARGIN_TOP] = v; }
    else if prop >= X_WIDTH && prop <= X_MAX_HEIGHT { values.sizes[prop - X_WIDTH] = v; }
    else if dl.prop == -4 && str_eq_ascii(es, dl.name, "position-anchor") { values.anchor = dl.v.s; }
    else if dl.prop == -4 && str_eq_ascii(es, dl.name, "position-area") { values.area = dl.v.s; }
}
fn position_values(es: Es&, st: i64, opt: PositionOption) -> PositionValues {
    var values = PositionValues { area: opt.area };
    if opt.body < 0 { return values; }
    let mark = es.decls.len;
    let s = es.strs[opt.body];
    css_decl_list(es, s.start, s.start + s.len);
    for j in mark..es.decls.len {
        let dl = es.decls[j];
        if dl.prop != -3 {
            position_declaration(es, st, dl, values);
            continue;
        }
        // Substitute only the value of this declaration, then expand
        // shorthands in source order using this candidate's element.
        let prev_node = es.sub_node;
        let prev_scope = es.fn_scope;
        let prev_st = es.reg_st;
        es.sub_node = es.styles[st].node;
        es.fn_scope = if opt.scope >= 0 { opt.scope } else { node_root(es, es.sub_node) };
        es.reg_st = st;
        let text = css_subst_decl(es, dl, es.styles[st].vars);
        es.sub_node = prev_node;
        es.fn_scope = prev_scope;
        es.reg_st = prev_st;
        if text >= 0 {
            let at = es.decls.len;
            let v = es.strs[text];
            css_decl(es, dl.name, v.start, v.start + v.len, dl.imp);
            for k in at..es.decls.len { position_declaration(es, st, es.decls[k], values); }
            es.decls.resize(at);
        }
    }
    es.decls.resize(mark);
    return values;
}
fn place_inset(es: Es&, c: i64, cb: i64, st: i64, prop: i64, x0: f64, y0: f64, cw: f64, ch: f64, opt: PositionOption, values: PositionValues) -> f64, bool {
    let horizontal = prop == X_LEFT || prop == X_RIGHT;
    let base = if horizontal { cw } else { ch };
    let source = opt.source[prop - X_TOP];
    let override = values.inset[source - X_TOP];
    let v = if override.k != 0 { override } else { sv(es, st, source) };
    if v.k != CV_ANCHOR {
        if override.k != 0 { return anchor_resolve_cval(es, st, v, base); }
        return s_len(es, st, source, base), s_auto(es, st, source);
    }
    let side = if horizontal { opt.source[3] } else { opt.source[0] };
    let flip = side == X_RIGHT || side == X_BOTTOM;
    let swap = horizontal != (source == X_LEFT || source == X_RIGHT);
    let vv, va, _sub = anchor_eval_len(es, c, cb, st, prop, v, base, x0, y0, cw, ch, flip, swap);
    return vv, va;
}
fn find_position_try(es: const Es&, name: i64, start_root: i64) -> i64, i64 {
    var r = start_root;
    while r >= 0 {
        let body = dict_or(es.try_rules, (r + 1) * 0x100000000 + name, -1);
        if body >= 0 { return body, r; }
        let host = nd_host(es, r);
        if host < 0 { break; }
        r = node_root(es, host);
    }
    return dict_or(es.try_rules, name, -1), es.doc;
}
// Placement runs in physical coordinates. The containing block chooses
// the alignment property and its start edge. Only self-start/self-end
// use the corresponding physical edge of the positioned box itself.
struct AbsAxis { how: i64, overflow: f64, block_axis: bool, scroll: bool, back: bool, own_back: bool }
// The scrollable containing block is measured before abspos children
// contribute overflow. Use in-flow margin edges in local coordinates,
// excluding transforms, relative shifts and overflowing grandchildren.
fn anchor_scroll_rect(es: const Es&, cb: i64, local: Rect) -> Rect {
    var left = local.x; var top = local.y;
    var right = left + local.w; var bottom = top + local.h;
    if cb < 0 {
        if es.root_box < 0 { return local; }
        let root = es.boxes[es.root_box];
        left = min(left, root.ax - lb_ml(es, root));
        top = min(top, root.ay - lb_mt(es, root));
        right = max(right, root.ax + root.w + lb_mr(es, root));
        bottom = max(bottom, root.ay + root.h + lb_mb(es, root));
    } else {
        let p = es.boxes[cb];
        if p.anon || p.st < 0 || !clips_content(es, cb) { return local; }
        let sx = scroll_axis(es, p.st, X_OVERFLOW_X);
        let sy = scroll_axis(es, p.st, X_OVERFLOW_Y);
        if !sx && !sy { return local; }
        let g = box_gutters(es, p);
        let ox = local.x - lb_bl(es, p) - (g.l as f64);
        let oy = local.y - lb_bt(es, p) - (g.t as f64) + bx_cdy(es, cb);
        var child = p.first;
        while child >= 0 {
            let q = es.boxes[child];
            if q.out < 3 {
                if sx && (p.back & 1) != 0 { left = min(left, ox + q.x - lb_ml(es, q) - lb_pl(es, p)); }
                else if sx { right = max(right, ox + q.x + q.w + lb_mr(es, q) + lb_pr(es, p)); }
                if sy && (p.back & 2) != 0 { top = min(top, oy + q.y - lb_mt(es, q) - lb_pt(es, p)); }
                else if sy { bottom = max(bottom, oy + q.y + q.h + lb_mb(es, q) + lb_pb(es, p)); }
            }
            child = q.next;
        }
    }
    return Rect { x: left, y: top, w: right - left, h: bottom - top };
}
// Each axis of the position-area grid has three tracks. A signed 2
// selects the outer track, a signed 1 includes the middle track, 0
// selects the middle alone and 3 spans all three.
struct AnchorArea { x: i64 = 3, y: i64 = 3, active: bool = false }

fn area_word(es: Es&, word: i64, st: i64, cst: i64, preferred: i64) -> i64, i64 {
    var s = word;
    if str_eq_ascii(es, s, "span-all") { return 0, 3; }
    if str_eq_ascii(es, s, "center") { return 0, 0; }
    var span: i64 = 2;
    if str_starts_ascii(es, s, "span-") { span = 1; s = str_slice(es, s, 5, str_len(es, s)); }
    if str_eq_ascii(es, s, "left") { return 1, -span; }
    if str_eq_ascii(es, s, "right") { return 1, span; }
    if str_eq_ascii(es, s, "top") { return 2, -span; }
    if str_eq_ascii(es, s, "bottom") { return 2, span; }
    var style = cst;
    if str_starts_ascii(es, s, "self-") { style = st; s = str_slice(es, s, 5, str_len(es, s)); }
    let bs = if style < 0 { X_TOP } else { flow_prop(es, style, X_TOP) };
    let line = if style < 0 { X_LEFT } else { flow_prop(es, style, X_LEFT) };
    let bx = bs == X_LEFT || bs == X_RIGHT;
    var axis = preferred;
    if str_starts_ascii(es, s, "x-") { axis = 1; }
    else if str_starts_ascii(es, s, "y-") { axis = 2; }
    else if str_starts_ascii(es, s, "inline-") { axis = if bx { 2 } else { 1 }; }
    else if str_starts_ascii(es, s, "block-") { axis = if bx { 1 } else { 2 }; }
    else if axis == 0 { return 0, 0; }
    let first = if (axis == 1) == bx { bs } else { line };
    let end = str_ends_ascii(es, s, "end");
    return axis, if end == (first == X_LEFT || first == X_TOP) { span } else { -span };
}
fn anchor_area(es: Es&, value: i64, st: i64, cst: i64) -> AnchorArea {
    let s = es.strs[value];
    let mark = es.vt.len;
    css_tokens(es, s.start, s.start + s.len);
    let count = es.vt.len - mark;
    let a = if count > 0 && es.vt[mark].t == VT_IDENT { str_lower_ascii(es, es.vt[mark].s) } else { -1 };
    let b = if count == 2 && es.vt[mark+1].t == VT_IDENT { str_lower_ascii(es, es.vt[mark+1].s) } else { -1 };
    es.vt.resize(mark);
    if a < 0 || str_eq_ascii(es, a, "none") || count > 2 || count == 2 && b < 0 { return AnchorArea {}; }
    let first, v = area_word(es, a, st, cst, 0);
    if b < 0 && first != 0 {
        return AnchorArea { active: true, x: if first == 1 { v } else { 3 }, y: if first == 2 { v } else { 3 } };
    }
    let other = if b < 0 { a } else { b };
    let second, _v = area_word(es, other, st, cst, 0);
    let basis = if str_starts_ascii(es, a, "self-") || str_starts_ascii(es, other, "self-") ||
                   str_starts_ascii(es, a, "span-self-") || str_starts_ascii(es, other, "span-self-") { st } else { cst };
    let vertical = basis >= 0 && writing_axis(s_kw(es, basis, X_WRITING_MODE)) != 0;
    let x_first = first == 1 || second == 2 || first == 0 && second == 0 && vertical;
    let _x, x = area_word(es, if x_first { a } else { other }, st, cst, 1);
    let _y, y = area_word(es, if x_first { other } else { a }, st, cst, 2);
    return AnchorArea { x: x, y: y, active: true };
}
fn area_interval(side: i64, origin: f64, size: f64, anchor: f64, extent: f64) -> f64, f64 {
    let lo = if side < 0 || side == 3 { min(origin, anchor) } else if side == 2 { anchor + extent } else { anchor };
    let hi = if side > 0 { max(origin + size, anchor + extent) } else if side == -2 { anchor } else { anchor + extent };
    return lo, hi - lo;
}
// Center the margin box on the anchor, shifting it only as far as
// necessary to fit. An oversized box can use the space outside the
// insets, up to the edges of the original containing block.
fn anchor_center_pos(axis: AbsAxis, center: f64, start: f64, extent: f64, size: f64, before: f64, after: f64, m1: f64, m2: f64) -> f64 {
    let pos = center - (size + m1 + m2) / 2.0;
    let end = start + extent - size - m1 - m2;
    let lo = start + before;
    let hi = end - after;
    if axis.overflow == 2.0 { return pos + m1; }
    if lo <= hi { return max(lo, min(pos, hi)) + m1; }
    if axis.overflow == 1.0 { return (if axis.back { hi } else { lo }) + m1; }
    let left = min(start, lo);
    let right = max(end, hi);
    return (if axis.back { min(right, max(pos, left)) } else { max(left, min(pos, right)) }) + m1;
}
fn area_safe(pos: f64, axis: AbsAxis, lo: f64, hi: f64) -> f64 {
    if axis.overflow == 2.0 { return pos; }
    if axis.overflow == 0.0 && axis.scroll { return if axis.back { min(pos, hi) } else { max(pos, lo) }; }
    return if axis.back { min(hi, max(pos, lo)) } else { max(lo, min(pos, hi)) };
}
fn area_axis(axis: AbsAxis, side: i64) -> AbsAxis {
    var a = axis;
    if a.how == W_AUTO || a.how == W_NORMAL {
        a.how = if side == 0 || side == 3 { W_CENTER } else if side < 0 { W_RIGHT } else { W_LEFT };
    }
    return a;
}
fn abs_axis(es: const Es&, st: i64, parent: i64, horizontal: bool) -> AbsAxis {
    let vertical = parent >= 0 && writing_axis(s_kw(es, parent, X_WRITING_MODE)) != 0;
    let prop = if horizontal == vertical { X_ALIGN_SELF } else { X_JUSTIFY_SELF };
    let edge = if horizontal { X_RIGHT } else { X_BOTTOM };
    let back = parent >= 0 && flow_prop(es, parent, if horizontal == vertical { X_TOP } else { X_LEFT }) == edge;
    let how = s_kw(es, st, prop);
    let own = (how == W_SELF_START || how == W_SELF_END) &&
        (flow_prop(es, st, X_LEFT) == edge || flow_prop(es, st, X_TOP) == edge);
    return AbsAxis { how: how, overflow: sv(es, st, prop).a, block_axis: horizontal == vertical,
        scroll: parent >= 0 && scroll_axis(es, parent, if horizontal { X_OVERFLOW_X } else { X_OVERFLOW_Y }), back: back, own_back: own };
}

fn abs_aligned(axis: AbsAxis, room: f64, before: f64, after: f64) -> f64 {
    let pos = room * align_share(axis.how, axis.back, axis.own_back);
    if room >= 0.0 || axis.overflow == 2.0 { return pos; }
    let start = if axis.back { room } else { 0.0 };
    if axis.overflow == 1.0 { return start; }
    // With no explicit overflow preference, use the union of the
    // containing block and the inset-modified containing block as limits.
    // A scroll container can expose overflow past its end edge.
    if axis.scroll { return if axis.back { min(pos, room + max(0.0, after)) } else { max(pos, -max(0.0, before)) }; }
    let lo = -max(0.0, before);
    let hi = room + max(0.0, after);
    if hi < lo { return if axis.back { hi } else { lo }; }
    return max(lo, min(hi, pos));
}

// When both insets are auto, the static position chooses a point in
// the containing block. A centered point leaves equal space on each side,
// limited by the nearer edge. Safe alignment uses this interval's start.
fn abs_static(es: const Es&, c: i64, axis: AbsAxis, point: f64, share: f64, size: f64, extent: f64) -> f64 {
    let pos = point - share * size;
    let b = es.boxes[c].parent;
    if b < 0 { return pos; }
    let p = es.boxes[b];
    var safe = axis.overflow == 1.0;
    if p.kind == BX_FLEX {
        let cross = flex_is_row(es, b) == axis.block_axis;
        safe = if cross { item_safe(es, b, c) } else { s_safe(es, p.st, X_JUSTIFY_CONTENT) };
    }
    if !safe { return pos; }
    if share == 0.5 {
        let half = max(0.0, min(point, extent - point));
        if size > 2.0 * half { return if axis.back { point + half - size } else { point - half }; }
    } else if axis.back && share == 0.0 { return min(pos, extent - size); }
    else if !axis.back && share == 1.0 { return max(0.0, pos); }
    return pos;
}

// Position one out-of-flow box, including anchor fallback attempts.
fn abs_coords(es: Es&, c: i64, x0: f64, y0: f64, cw: f64, ch: f64, ox: f64, oy: f64, w: f64, h: f64, l: f64, r: f64, t: f64, d: f64, la: bool, ra: bool, ta: bool, ba: bool, acol: bool, arow: bool, ax: AbsAxis, ay: AbsAxis, j_fills: bool, a_fills: bool, ma: bool[4]) -> f64, f64 {
    let x = es.boxes[c];
    let m = lb_ml(es, x) + lb_mr(es, x);
    var nx = 0.0;
    var ny = 0.0;
    let mla = ma[3];
    let mra = ma[1];
    let mta = ma[0];
    let mba = ma[2];
    if !la && !ra {
        let room = cw - l - r - w - m;
        if mla && mra { nx = x0 + l; if room >= 0.0 { nx += room / 2.0; } else if ax.back { nx += room; } }
        else if mla { nx = x0 + cw - r - lb_mr(es, x) - w; }
        else if mra { nx = x0 + l + lb_ml(es, x); }
        else if j_fills { nx = x0 + l + lb_ml(es, x); if ax.back { nx += room; } }
        else { nx = x0 + l + lb_ml(es, x) + abs_aligned(ax, room, l, r); }
    }
    else if !la { nx = x0 + l + lb_ml(es, x); }
    else if !ra { nx = x0 + cw - r - lb_mr(es, x) - w; }
    else {
        let sx, sw, share = static_side(es, c, true);
        let point = if acol { cw * share } else { ox + sx - x0 + sw * share };
        nx = x0 + lb_ml(es, x) + abs_static(es, c, ax, point, share, w + m, cw);
    }
    if !ta && !ba {
        let room = ch - t - d - h - lb_mt(es, x) - lb_mb(es, x);
        ny = y0 + t + lb_mt(es, x);
        if mta && mba { ny += max(0.0, room / 2.0); }
        else if mta { ny += room; }
        else if !mba {
            if !a_fills { ny += abs_aligned(ay, room, t, d); }
            else if ay.back { ny += room; }
        }
    }
    else if !ta { ny = y0 + t + lb_mt(es, x); }
    else if !ba { ny = y0 + ch - d - lb_mb(es, x) - h; }
    else {
        let sy, sh, share = static_side(es, c, false);
        let point = if arow { ch * share } else { oy + sy - y0 + sh * share };
        ny = y0 + lb_mt(es, x) + abs_static(es, c, ay, point, share, h + lb_mt(es, x) + lb_mb(es, x), ch);
    }
    return nx, ny;
}
fn place_abs_check_fit(nx: f64, ny: f64, w: f64, h: f64, x0: f64, y0: f64, cw: f64, ch: f64) -> bool {
    return nx >= x0 - 0.01 && nx + w <= x0 + cw + 0.01 && ny >= y0 - 0.01 && ny + h <= y0 + ch + 0.01;
}
// A positioned box can continue past its clipping ancestor. Only
// columns that contain a piece of the ancestor apply its inline clip.
// Give that subtree its own clip so its siblings keep the original.
fn positioned_clip(es: Es&, c: i64, cb: i64, kc: i64, nx: f64) -> i64 {
    let root = positioned_column_root(es, cb);
    var owner = cb;
    while owner >= 0 && owner != root && !clips_content(es, owner) { owner = es.boxes[owner].parent; }
    if root >= 0 && owner >= 0 && owner != root && es.boxes[owner].iclip == kc && visible_axis(es, owner, X_OVERFLOW_Y) {
        let at = lb_cr(es, es.boxes[root]);
        let run = es.col_runs[at];
        let count = bx_sl_n(es, c);
        let covered = max(1, bx_sl_n(es, owner));
        if run.pitch > 0.0 {
            es.col_runs[at].n = max(run.n, count);
            if count > covered {
                let outer = es.clips[kc].in_;
                let next = clip_with(es, outer, es.clips[kc].own.x, -1.0e9, 1.0e9, 1.0e9);
                es.clips[next].unclipped_from = nx + es.slices[lb_sl(es, es.boxes[c]) + covered].x;
                es.clips[next].box = owner;
                es.clips[next].up = es.clips[outer].r;
                es.clips[next].r = next;
                return next;
            }
        }
    }
    return kc;
}
recursive fn place_abs(es: Es&, c: i64, ox0: f64, oy0: f64, cb0: i64, aclip: i64, clip: i64, alpha: f64) -> f64, f64 {
    es.placed_absolute = true;
    var x0 = es.icb.x;
    var y0 = es.icb.y;
    var cw = es.icb.w;
    var ch = es.icb.h;
    let st = es.boxes[c].st;
    var cb = cb0;
    var kc = aclip;
    if es.boxes[c].out == 4 { cb = es.fcb; kc = es.fclip; }
    let top_layer = bx_top(es, c) > 0;
    if top_layer { cb = -1; kc = 0; }
    let fixed = es.boxes[c].out == 4 && cb < 0;
    var kcb = cb;
    var columns = InlineColumns {};
    var split: i64 = -1;
    var flex_span = false;
    // An inline box continues through the columns its lines are in.
    var through_lines = false;
    if fixed { x0 += es.doc_sx; y0 += es.doc_sy; kcb = -1; kc = 0; }
    else if cb >= 0 {
        let p = es.boxes[cb];
        // cut_move already translated static positions. Explicit insets on
        // both axes instead resolve in the continuous containing block.
        let root = if p.kind == BX_INLINE { ifc_root(es, cb) } else { cb };
        if root >= 0 && lb_sl_n(es, es.boxes[root]) > 1 &&
           (!s_auto(es, st, X_LEFT) || !s_auto(es, st, X_RIGHT) ||
            p.kind == BX_BLOCK && !p.vertical_stack && p.parent >= 0 &&
            es.boxes[p.parent].kind == BX_GRID && bx_grid(es, p.parent) >= 0 && es.ginfo[bx_grid(es, p.parent)].lane_breaks) &&
           (!s_auto(es, st, X_TOP) || !s_auto(es, st, X_BOTTOM)) { split = root; }
        columns = flex_column_span(es, c, cb);
        if columns.count > 1 { split = cb; flex_span = true; }
        // Grid alignment uses the continuous area even when both
        // insets are auto. A descendant of a static item can also
        // use that area when both starting insets are explicit.
        if p.kind == BX_GRID && bx_grid(es, cb) >= 0 && es.ginfo[bx_grid(es, cb)].lane_breaks &&
            lb_sl_n(es, p) > 1 && p.parent >= 0 && es.boxes[c].first < 0 &&
            (es.boxes[c].parent == cb || !s_auto(es, st, X_TOP) && !s_auto(es, st, X_LEFT)) && !column_monolith(es, c) {
            columns = inline_column_span(es, es.boxes[p.parent], 0, lb_sl_n(es, p) - 1);
            if columns.count > 1 { split = cb; }
        }
        if p.kind == BX_INLINE {
            let first = if p.node >= 0 { es.nodes[p.node].box } else { -1 };
            if first >= 0 && bx_part(es, first) >= 0 {
                let r, span = interrupted_cb(es, first);
                if span.count > 1 { columns = span; split = -1; }
                x0 = r.x; y0 = r.y; cw = r.w; ch = r.h;
            } else {
                through_lines = split < 0 && root >= 0 && lb_sl_n(es, es.boxes[root]) > 1 && !es.boxes[root].vertical_stack &&
                    s_auto(es, st, X_LEFT) && s_auto(es, st, X_RIGHT) && (!s_auto(es, st, X_TOP) || !s_auto(es, st, X_BOTTOM)) &&
                    positioned_column_root(es, cb) >= 0;
                let r, span = inline_cb_rect(es, cb, root, !through_lines && es.boxes[c].kind == BX_BLOCK && es.boxes[c].first < 0, split >= 0 || through_lines, 0);
                columns = span;
                x0 = r.x; y0 = r.y; cw = r.w; ch = r.h;
                if through_lines {
                    let dx, dy = slice_shift(es.slices[lb_sl(es, es.boxes[root]) + span.slice], false);
                    x0 += dx; y0 += dy;
                    let ext = bx_ext_at(es, cb);
                    es.b_ext[ext].col_first = span.first as i32;
                }
            }
        } else {
            let g = box_gutters(es, p);
            x0 = p.ax + lb_bl(es, p) + (g.l as f64);
            y0 = p.ay + lb_bt(es, p) + (g.t as f64);
            cw = max(0.0, p.w - lb_bl(es, p) - lb_br(es, p) - ((g.l + g.r) as f64));
            ch = max(0.0, p.h - lb_bt(es, p) - lb_bb(es, p) - ((g.t + g.b) as f64));
            // Static coordinates already follow the containing block's
            // fragments. Percentages still use its continuous padding box.
            // A flex span or a grid lane projects its own first fragment
            // below. Translating here too would apply the offset twice.
            let from_first = split < 0 && block_column_inset(es, c, cb);
            if split >= 0 || from_first || p.kind == BX_BLOCK && !p.vertical_stack && lb_sl_n(es, p) > 1 &&
                    (visible_axis(es, cb, X_OVERFLOW_X) || s_auto(es, st, X_TOP) && s_auto(es, st, X_BOTTOM)) && positioned_column_root(es, cb) >= 0 {
                let first = es.slices[lb_sl(es, p)];
                cw = max(0.0, cw - p.w + (if p.vertical_stack { first.all } else { first.w }));
                ch = max(0.0, ch - p.h + (if p.vertical_stack { first.h } else { first.all }));
                // In RTL the first slice is at the right of the union.
                if p.kind == BX_GRID && columns.count > 1 { x0 += first.x; }
                if from_first { x0 += first.x; y0 += first.y; }
                if flex_span {
                    // The padding box includes space left by a break
                    // inside an item. Resolve block-end against that size.
                    if p.vertical_stack { cw = max(0.0, cw + column_block_extent(es, p) - first.all); }
                    else { ch = max(0.0, ch + column_block_extent(es, p) - first.all); }
                }
            }
            // The caption is outside the scrolling content and resolves its
            // positioned descendants against the fieldset's own padding box.
            var caption = false;
            if control_container(es, cb) && is_el(es, p.node, A_FIELDSET) {
                var child = c;
                while es.boxes[child].parent >= 0 && es.boxes[child].parent != cb { child = es.boxes[child].parent; }
                caption = child == legend_of(es, cb);
            }
            if caption {
                let axis = writing_axis(s_kw(es, p.st, X_WRITING_MODE));
                let extra = lb_leg(es, p);
                if axis == 0 { y0 -= extra; ch += extra; }
                else { if axis > 0 { x0 -= extra; } cw += extra; }
            } else if clips_content(es, cb) && p.node >= 0 && (es.vts.len == 0 || !transition_root(es, es.boxes[c].node as i64)) { x0 -= nd_sx(es, p.node); y0 -= nd_sy(es, p.node); }
        }
    }
    // how far what is between it and what holds it is scrolled says nothing
    // of where it would be
    var ox = ox0;
    var oy = oy0;
    var held = fixed;
    var up = es.boxes[c].parent;
    while up >= 0 && up != kcb {
        let v = es.boxes[up];
        if v.node >= 0 && v.kind != BX_INLINE && clips_content(es, up) { ox += nd_sx(es, v.node); oy += nd_sy(es, v.node); }
        if v.out == 4 { held = false; }
        up = v.parent;
    }
    if held { ox += es.doc_sx; oy += es.doc_sy; }
    if top_layer { ox = x0; oy = y0; }
    let own = es.boxes[c];
    var acol = !fixed && cb >= 0 && es.boxes[cb].kind == BX_GRID && es.boxes[c].parent == cb;
    var arow = acol;
    if !fixed && cb >= 0 && lb_garea(es, own) >= 0 && es.gabs[lb_garea(es, own)].box == cb {
        // in its area of a grid
        let a = es.gabs[lb_garea(es, own)];
        x0 += a.l;
        y0 += a.t;
        cw = max(0.0, cw - a.l - a.r);
        if a.d > -0.5e9 { ch = max(0.0, a.d - a.t); } else { ch = max(0.0, ch - a.t); }
    }
    let container = if kcb >= 0 { kcb } else { es.root_box };
    let cst = if container >= 0 { es.boxes[container].st } else { -1 };
    let def_aname, def_root = anchor_default_name(es, st);
    let qroot_def = if def_root >= 0 { def_root } else if es.boxes[c].node >= 0 { node_root(es, es.boxes[c].node) } else { es.doc };
    let def_ab = if def_aname >= 0 { anchor_find_box(es, c, def_aname, qroot_def, kcb) } else { -1 };
    let outer = Rect { x: x0, y: y0, w: cw, h: ch };
    let pos, paired_x, paired_y = position_select(es, c, kcb, cst, def_ab, outer, ox, oy, acol, arow);
    let anchored = es.anchoring;
    var unseen = false;
    let valid, seen, inside = anchor_visibility(es, st);
    if valid && anchored.missing || inside && anchored.over { unseen = true; }
    if seen && anchored.ab >= 0 {
        let gone = anchor_gone(es, anchored.ab, kc);
        es.anchor_uses.push(AnchorUse { ab: anchored.ab, c: c, clip: kc, gone: gone });
        unseen = unseen || gone;
    }
    let spot = lb_garea(es, es.boxes[c]);
    es.gabs[spot].unseen = unseen;
    es.gabs[spot].follow_x = if anchored.follow_x { anchored.now.x } else { 0.0 };
    es.gabs[spot].follow_y = if anchored.follow_y { anchored.now.y } else { 0.0 };
    // An anchor() inset is indefinite until fallback selection. Project
    // only after confirming both axes now have resolved insets.
    if split < 0 && cb >= 0 && paired_x && paired_y && es.boxes[cb].kind == BX_BLOCK &&
        lb_sl_n(es, es.boxes[cb]) > 1 && (sv(es, st, X_TOP).k == CV_ANCHOR || sv(es, st, X_LEFT).k == CV_ANCHOR ||
        sv(es, st, X_BOTTOM).k == CV_ANCHOR || sv(es, st, X_RIGHT).k == CV_ANCHOR) { split = cb; }
    var nx = pos.x;
    var ny = pos.y;
    let w = pos.w;
    es.boxes[c].x = 0.0;
    es.boxes[c].y = 0.0;
    let stx = es.stx;
    let sty = es.sty;
    es.stx = -1;
    es.sty = -1;
    if kcb >= 0 { es.stx = bx_stx(es, kcb); es.sty = bx_sty(es, kcb); }
    // Flex alignment can also supply the static position when the
    // containing block is the outer multicolumn box. The origin is
    // already in the first physical column in this case.
    if split < 0 && own.parent >= 0 && es.boxes[own.parent].kind == BX_FLEX &&
        cb >= 0 && es.boxes[own.parent].parent == cb && lb_sl_n(es, es.boxes[own.parent]) > 1 &&
        lb_cr_n(es, es.boxes[cb]) == 1 && !es.boxes[cb].vertical_stack &&
        s_auto(es, st, X_TOP) && s_auto(es, st, X_BOTTOM) && s_auto(es, st, X_LEFT) && s_auto(es, st, X_RIGHT) {
        let span = inline_column_span(es, es.boxes[cb], 0, lb_sl_n(es, es.boxes[own.parent]) - 1);
        // The alignment point selects the column. The positioned box
        // belongs to the multicol itself and can overflow that column.
        if span.depth > 0.0 {
            let _start, _size, share = static_side(es, c, false);
            let point = ny + (pos.h + lb_mt(es, own) + lb_mb(es, own)) * share - lb_mt(es, own) - span.edge;
            let column = max(0.0, min((span.count - 1) as f64, ceil(point / span.depth) - 1.0));
            nx += span.pitch * column;
            ny -= span.depth * column;
        }
    } else if flex_span {
        let q = es.boxes[split];
        let first = es.slices[lb_sl(es, q)];
        // A static grandchild's inline coordinate already includes
        // the containing block's origin. In vertical-rl, explicit
        // insets use the full block extent from the right edge.
        if columns.vertical {
            if own.parent == split || !s_auto(es, st, X_TOP) || !s_auto(es, st, X_BOTTOM) { ny += first.y; }
            nx += first.x;
            if columns.back && (!s_auto(es, st, X_LEFT) || !s_auto(es, st, X_RIGHT)) { nx += first.w - column_block_extent(es, q); }
        } else {
            if own.parent == split || !s_auto(es, st, X_LEFT) || !s_auto(es, st, X_RIGHT) { nx += first.x; }
            ny += first.y;
        }
        if !columns.vertical && ny < columns.edge && columns.first > 0 {
            let previous = min(columns.first as f64, ceil((columns.edge - ny) / columns.depth)) as! i64;
            nx -= (previous as f64) * columns.pitch;
            ny += (previous as f64) * columns.depth;
            columns.count += previous;
        }
        if q.parent >= 0 && lb_cr_n(es, es.boxes[q.parent]) == 1 && es.col_runs[lb_cr(es, es.boxes[q.parent])].nested_flow > 0.0 {
            let dx, dy = nested_flex_item(es, split, c, nx - q.ax - first.x, ny - q.ay - first.y);
            nx = q.ax + dx; ny = q.ay + dy;
        } else {
            // The positioned child can continue beyond its last parent
            // fragment. Use the same column limit as cut_at.
            if q.kind == BX_BLOCK && !columns.vertical && columns.depth > 0.0 {
                columns.count = max(columns.count, min(2000.0, ceil((ny - columns.edge + pos.h) / columns.depth)) as! i64);
            }
            let px, py = slice_positioned(es, c, columns, nx, ny);
            nx = px; ny = py;
        }
    } else if split >= 0 && columns.count > 1 && es.boxes[split].kind == BX_GRID {
        let px, py = slice_positioned(es, c, columns, nx, ny);
        nx = px; ny = py;
    } else if split >= 0 && !es.paginating && !es.boxes[split].vertical_stack && es.boxes[split].kind == BX_BLOCK && es.boxes[c].kind == BX_BLOCK &&
        !column_monolith(es, c) && !visible_axis(es, cb, X_OVERFLOW_X) && positioned_column_root(es, cb) >= 0 {
        // Continue from the first column of the containing block.
        let first = es.slices[lb_sl(es, es.boxes[split])];
        nx += first.x; ny += first.y;
        if es.boxes[cb].kind == BX_INLINE {
            let ext = bx_ext_at(es, cb);
            es.b_ext[ext].col_first = (columns.first - columns.slice) as i32;
        }
        let dx, dy, steps = earlier_column(es, cb, ny);
        nx += dx; ny += dy;
        positioned_columns(es, c, cb, ny, steps);
        nx += es.boxes[c].x; ny += es.boxes[c].y;
        es.boxes[c].x = 0.0; es.boxes[c].y = 0.0;
    } else if split >= 0 {
        let q = es.boxes[split];
        let back = q.vertical_stack && writing_axis(s_kw(es, q.st, X_WRITING_MODE)) < 0;
        // Project the block-start edge into the matching physical slice.
        let edge = if !q.vertical_stack { ny - q.ay } else if back { nx + w - q.ax } else { nx - q.ax };
        let stop = lb_sl(es, q) + lb_sl_n(es, q);
        for i in lb_sl(es, q)..stop {
            let piece = es.slices[i];
            let size = if q.vertical_stack { piece.w } else { piece.h };
            let inside = if back { edge > piece.off } else { edge < piece.off + size };
            if inside || i + 1 == stop {
                let dx, dy = slice_shift(piece, q.vertical_stack);
                nx += dx; ny += dy;
                break;
            }
        }
    } else if columns.count > 1 && (if columns.vertical { paired_x } else { paired_y }) {
        let px, py = slice_positioned(es, c, columns, nx, ny);
        nx = px; ny = py;
    } else if cb >= 0 && !es.paginating && es.col_runs.len > 0 {
        var previous: i64 = 0;
        if !s_auto(es, st, X_TOP) || !s_auto(es, st, X_BOTTOM) {
            // What c is in may have started in another column.
            let between = if s_auto(es, st, X_LEFT) && s_auto(es, st, X_RIGHT) { positioned_between(es, c, cb) } else { -1 };
            let root = if between >= 0 { positioned_column_root(es, cb) } else { -1 };
            if root >= 0 {
                let pitch = es.col_runs[lb_cr(es, es.boxes[root])].pitch;
                nx += column_offset(pitch, column_of(es, cb)) - column_offset(pitch, column_of(es, between));
            }
            if through_lines {
                let pitch = es.col_runs[lb_cr(es, es.boxes[positioned_column_root(es, cb)])].pitch;
                nx += column_offset(pitch, column_of(es, cb)) - column_offset(pitch, if es.boxes[c].ext >= 0 { es.b_ext[es.boxes[c].ext].col_static as i64 } else { 0 });
            }
            let dx, dy, steps = earlier_column(es, cb, ny);
            nx += dx; ny += dy; previous = steps;
        }
        positioned_columns(es, c, cb, ny, previous);
        if previous > 0 && bx_sl_n(es, c) == 0 && visible_axis(es, cb, X_OVERFLOW_X) {
            kc = column_piece_clip(es, kc, cb);
        }
        nx += es.boxes[c].x; ny += es.boxes[c].y;
        es.boxes[c].x = 0.0; es.boxes[c].y = 0.0;
    }
    if es.paginating && !fixed && es.page_sheets.len > 0 && es.boxes[c].kind == BX_BLOCK && !es.boxes[c].ifc {
        // Positioned descendants fragment independently at their used
        // origin, after resolving insets against the containing block.
        page_names(es, c, -1, atom(es, "page"), false);
        // Size containment makes this subtree monolithic. Slice an
        // oversized box at the sheet edge without moving its children.
        if (sizeless(es, c) & 2) == 0 { let _growth = page_flow(es, c, ny, es.vh, 0.0, true); }
    }
    if cb >= 0 && es.boxes[cb].ext >= 0 {
        let ext = es.boxes[cb].ext;
        if es.b_ext[ext].copies_n > 0 {
            mark_column_copies(es, c, es.b_ext[ext].copies, es.b_ext[ext].copies_n);
        }
    }
    // An absolute descendant can skip one or more clipping ancestors.
    // Send all four edges to its containing block's clip instead.
    let escaped = kc != clip && !fixed;
    let left = es.ext_l; let top = es.ext_t;
    if escaped { es.ext_l = 1.0e9; es.ext_t = 1.0e9; }
    if cb >= 0 && kc > 0 && bx_sl_n(es, c) > 1 && !fixed {
        kc = positioned_clip(es, c, cb, kc, nx);
    }
    // It is as if nothing in it were there to see, or to hit.
    let shown = if unseen { clip_with(es, kc, nx, ny, nx, ny) } else { kc };
    let fclip = es.fclip;
    if unseen { es.fclip = shown; }
    let mr, mb = place(es, c, nx, ny, shown, shown, kcb, alpha);
    es.fclip = fclip;
    if escaped {
        es.escaped_extents.push(ScrollExtent { clip: kc, left: es.ext_l, top: es.ext_t, right: mr, bottom: mb });
        es.ext_l = left; es.ext_t = top;
    }
    es.stx = stx;
    es.sty = sty;
    if fixed {
        if es.paginating { page_fixed(es, c); }
    }
    if fixed || escaped { return -1.0e9, -1.0e9; }
    return mr, mb;
}
// Logical ordering follows the containing block, even when the
// positioned element has an orthogonal writing mode.
fn position_order_axis(es: const Es&, order: i64, vertical: bool) -> i64 {
    if str_eq_ascii(es, order, "most-width") || str_eq_ascii(es, order, if vertical { "most-block-size" } else { "most-inline-size" }) { return 1; }
    if str_eq_ascii(es, order, "most-height") || str_eq_ascii(es, order, if vertical { "most-inline-size" } else { "most-block-size" }) { return 2; }
    return 0;
}
struct PositionRank { index: i64, room: f64 }
// Stable merge by decreasing size. Ties keep the base first, then the
// fallback list order. Keep indices intact for last-successful lookup.
fn rank_positions(ranks: PositionRank[>..]&) {
    var work: PositionRank[>..] = [];
    var span: i64 = 1;
    while span < ranks.len {
        work.clear();
        var lo: i64 = 0;
        while lo < ranks.len {
            let mid = min(lo + span, ranks.len);
            let end = min(mid + span, ranks.len);
            var a = lo; var b = mid;
            while a < mid || b < end {
                if b == end || a < mid && ranks[a].room >= ranks[b].room { work.push(ranks[a]); a += 1; }
                else { work.push(ranks[b]); b += 1; }
            }
            lo = end;
        }
        for i in work.len { ranks[i] = work[i]; }
        span *= 2;
    }
}
fn position_select(es: Es&, c: i64, kcb: i64, cst: i64, def_ab: i64, outer: Rect, ox: f64, oy: f64, acol: bool, arow: bool) -> Rect, bool, bool {
    let own = es.boxes[c];
    let st = own.st;
    // Evaluate the remembered option first, then the base style and the
    // remaining fallbacks in list order. A failed trial must not leave
    // its width, descendants or insets installed on the selected box.
    var options: PositionOption[>..] = [];
    var list: i64 = -1;
    if !own.anon && own.node >= 0 && es.styles[st].vars >= 0 {
        let vi, _owner = style_kept(es, es.cvars[..], es.styles[..], st, [atom(es, "position-try-fallbacks")], false, false);
        if vi >= 0 && es.cvars[vi].val >= 0 && !str_eq_ascii(es, es.cvars[vi].val, "none") {
            list = es.cvars[vi].val;
            let scope = if es.cvars[vi].scope >= 0 { es.cvars[vi].scope as i64 } else { node_root(es, own.node) };
            options.push(PositionOption {});
            position_options(es, list, scope, cst, options);
        }
    }
    var order: i64 = 0;
    if options.len > 1 {
        let vi, _owner = style_kept(es, es.cvars[..], es.styles[..], st, [atom(es, "position-try-order")], false, false);
        if vi >= 0 && es.cvars[vi].val >= 0 {
            order = position_order_axis(es, es.cvars[vi].val, cst >= 0 && writing_axis(s_kw(es, cst, X_WRITING_MODE)) != 0);
        }
    }
    var key: i64 = own.node;
    var last: i64 = 0;
    if options.len > 1 || es.try_last.count > 0 {
        if own.node >= 0 && es.nodes[own.node].style != st {
            for part in 1..MOTION_PARTS { if motion_style(es, own.node, part) == st { key = motion_key(own.node, part); break; } }
        }
        let prev = es.try_last.get(key);
        if prev {
            let item: TryResult = prev;
            if list >= 0 && item.doc == es.doc && item.frame == es.realms[es.shown].try_frame &&
                item.choice < options.len && item.order == order && str_eq(es, item.list, list) {
                let body = options[item.choice].body;
                if body == item.body || body >= 0 && item.body >= 0 && str_eq(es, body, item.body) { last = item.choice; }
            }
        }
    }
    if options.len == 0 {
        if es.try_last.count > 0 && es.try_last.contains(key) {
            es.try_pending.push(TryResult { key: key, doc: es.doc, list: -1, choice: 0, body: -1 });
        }
        let z, _ok, px, py = position_box(es, c, kcb, cst, def_ab, outer, ox, oy, acol, arow, PositionOption {}, false);
        return z, px, py;
    }
    var ranks: PositionRank[>..] = [];
    if order != 0 {
        for i in options.len {
            let region, _ok, _px, _py = position_box(es, c, kcb, cst, def_ab, outer, ox, oy, acol, arow, options[i], i != 0, true);
            ranks.push(PositionRank { index: i, room: if order == 1 { region.w } else { region.h } });
        }
        rank_positions(ranks);
    }
    var selected = if last == 0 && order != 0 { ranks[0].index } else { last };
    // Each option has its own minimum and maximum sizes, which a kept
    // layout doesn't know of.
    if options.len > 1 { bx_set_lw(es, c, -1.0); }
    var pos, fit, paired_x, paired_y = position_box(es, c, kcb, cst, def_ab, outer, ox, oy, acol, arow, options[selected], selected != 0);
    if !fit && options.len > 1 {
        for n in options.len {
            let i = if order == 0 { n } else { ranks[n].index };
            if i == selected { continue; }
            bx_set_lw(es, c, -1.0);
            let z, ok, px, py = position_box(es, c, kcb, cst, def_ab, outer, ox, oy, acol, arow, options[i], i != 0);
            if ok { pos = z; paired_x = px; paired_y = py; selected = i; fit = true; break; }
        }
        if !fit {
            selected = last;
            bx_set_lw(es, c, -1.0);
            let z, _ok, px, py = position_box(es, c, kcb, cst, def_ab, outer, ox, oy, acol, arow, options[last], last != 0);
            pos = z; paired_x = px; paired_y = py;
        }
    }
    if options.len > 1 || es.try_last.contains(key) {
        es.try_pending.push(TryResult { key: key, doc: es.doc, list: list, choice: selected, body: options[selected].body, order: order, entry: options[selected].entry });
    }
    return pos, paired_x, paired_y;
}
// Resolve margins after sizing as well as before it. Laying out the
// subtree can restore the box edges from the original declarations.
fn position_margins(es: Es&, c: i64, st: i64, kcb: i64, x0: f64, y0: f64, cw: f64, ch: f64, opt: PositionOption, values: PositionValues) -> bool[4] {
    var auto = [false;4];
    if es.boxes[c].anon { return auto; }
    let x = es.boxes[c];
    let margins = [lb_mt(es, x), lb_mr(es, x), lb_mb(es, x), lb_ml(es, x)];
    for i in 4 {
        let j = opt.source[i] - X_TOP;
        let prop = X_MARGIN_TOP + j;
        let override = values.margin[j].k != 0;
        let v = if override { values.margin[j] } else { sv(es, st, prop) };
        auto[i] = if override { v.k == CV_KW && v.s == W_AUTO } else { margin_auto(es, c, prop) };
        var px = margins[j];
        if v.k == CV_ANCHOR {
            let mv, bad, _s = anchor_eval_len(es, c, kcb, st, prop, v, cw, x0, y0, cw, ch);
            px = if bad { 0.0 } else { mv };
        } else if override {
            let mv, _bad = anchor_resolve_cval(es, st, v, cw);
            px = mv;
        } else if j == i { continue; }
        if i == 0 { bx_set_mt(es, c, px); }
        else if i == 1 { bx_set_mr(es, c, px); }
        else if i == 2 { bx_set_mb(es, c, px); }
        else { bx_set_ml(es, c, px); }
    }
    return auto;
}
// The room for a box between its static position and the edges of its
// containing block, without the margins m.
fn static_room_x(es: Es&, c: i64, ox: f64, x0: f64, cw: f64, m: f64) -> f64 {
    let x = es.boxes[c];
    let sx, sw, share = static_side(es, c, true);
    let at = ox + sx + sw * share;
    if share == 0.5 { return max(0.0, 2.0 * min(at - x0, x0 + cw - at) - m); }
    if share == 1.0 && sw > 0.0 { return max(0.0, at - x0 - m); }
    if bx_top(es, c) > 0 { return max(0.0, cw - m); }
    if static_rtl(es, c) { return max(0.0, ox + lb_sux(es, x) - x0 - m); }
    return max(0.0, x0 + cw - ox - lb_sux(es, x) - m);
}
fn static_room_y(es: Es&, c: i64, oy: f64, y0: f64, ch: f64) -> f64 {
    let x = es.boxes[c];
    let m = lb_mt(es, x) + lb_mb(es, x);
    let sy, sh, share = static_side(es, c, false);
    let at = oy + sy + sh * share;
    if share == 0.5 { return max(0.0, 2.0 * min(at - y0, y0 + ch - at) - m); }
    // A zero-height static position can still anchor the bottom edge.
    if share == 1.0 { return max(0.0, at - y0 - m); }
    return max(0.0, y0 + ch - oy - lb_suy(es, x) - m);
}
// Compute one candidate against its own containing block. Only the
// selected candidate is placed into the display tree.
recursive fn position_box(es: Es&, c: i64, kcb: i64, cst: i64, base_anchor: i64, outer: Rect, ox: f64, oy: f64, acol: bool, arow: bool, opt: PositionOption, used_try: bool, measure: bool = false) -> Rect, bool, bool, bool {
    let own = es.boxes[c];
    let st = own.st;
    var x0 = outer.x; var y0 = outer.y;
    var cw = outer.w; var ch = outer.h;
    var ax = abs_axis(es, st, cst, true);
    var ay = abs_axis(es, st, cst, false);
    let pa_vi, _pao = style_kept(es, es.cvars[..], es.styles[..], st, [atom(es, "position-area")], false, false);
    let has_pa = pa_vi >= 0 && es.cvars[pa_vi].val >= 0 && !str_eq_ascii(es, es.cvars[pa_vi].val, "none");
    let values = position_values(es, st, opt);
    // Keep an alternate default anchor local to this attempt. All anchor()
    // and anchor-size() queries in the candidate use the same name.
    let old_vars = es.styles[st].vars;
    let mark = es.cvars.len;
    var def_ab = base_anchor;
    if values.anchor >= 0 {
        let pa = atom(es, "position-anchor");
        es.cvars.push(CssVar { name: pa as i32, val: values.anchor as i32, next: old_vars, scope: opt.scope as i32 });
        es.styles[st].vars = mark as i32;
        let name, scope = anchor_default_name(es, st);
        def_ab = anchor_find_box(es, c, name, scope, kcb);
    }
    anchor_begin(es, def_ab, c, kcb);
    let swap = opt.source[0] == X_LEFT || opt.source[0] == X_RIGHT;
    let flip_x = opt.source[3] == X_RIGHT || opt.source[3] == X_BOTTOM;
    let flip_y = opt.source[0] == X_RIGHT || opt.source[0] == X_BOTTOM;
    if swap {
        let how = ax.how;
        ax.how = ay.how; ay.how = how;
    }
    let normal_x = ax.how == W_AUTO || ax.how == W_NORMAL;
    let normal_y = ay.how == W_AUTO || ay.how == W_NORMAL;
    if def_ab < 0 {
        if ax.how >= 0 && str_eq_ascii(es, ax.how, "anchor-center") { ax.how = W_CENTER; es.anchoring.missing = true; }
        if ay.how >= 0 && str_eq_ascii(es, ay.how, "anchor-center") { ay.how = W_CENTER; es.anchoring.missing = true; }
    }
    let value = if values.area >= 0 { values.area } else if has_pa { es.cvars[pa_vi].val as i64 } else { -1 };
    var pa = if def_ab >= 0 && value >= 0 { anchor_area(es, value, st, cst) } else { AnchorArea {} };
    if pa.active {
        let region = pa;
        pa.x = flip_area(if swap { region.y } else { region.x }, flip_x);
        pa.y = flip_area(if swap { region.x } else { region.y }, flip_y);
    }
    if def_ab < 0 && value >= 0 { es.anchoring.missing = true; }
    if def_ab >= 0 && own.out == 3 {
        // The whole area that scrolls contains a box with an anchor.
        let scroll = anchor_scroll_rect(es, kcb, outer);
        x0 = scroll.x; y0 = scroll.y; cw = scroll.w; ch = scroll.h;
    }
    if pa.active {
        let ab = anchor_rect(es, def_ab, c, kcb, true, true);
        let px, pw = area_interval(pa.x, x0, cw, ab.x, ab.w);
        let py, ph = area_interval(pa.y, y0, ch, ab.y, ab.h);
        x0 = px; cw = pw; y0 = py; ch = ph;
        ax = area_axis(ax, pa.x);
        ay = area_axis(ay, pa.y);
    }
    // Margins and padding use the containing block's inline axis.
    let inline_size = if cst >= 0 && writing_axis(s_kw(es, cst, X_WRITING_MODE)) != 0 { ch } else { cw };
    var l, la = place_inset(es, c, kcb, st, X_LEFT, x0, y0, cw, ch, opt, values);
    var r, ra = place_inset(es, c, kcb, st, X_RIGHT, x0, y0, cw, ch, opt, values);
    var t, ta = place_inset(es, c, kcb, st, X_TOP, x0, y0, cw, ch, opt, values);
    var d, ba = place_inset(es, c, kcb, st, X_BOTTOM, x0, y0, cw, ch, opt, values);
    let explicit_insets = (if ta { 0 } else { 1 }) + (if ra { 0 } else { 2 }) +
        (if ba { 0 } else { 4 }) + (if la { 0 } else { 8 });
    if measure {
        // Order by the inset-modified containing block before margins
        // or layout. Never install dimensions on a measured candidate.
        if values.anchor >= 0 {
            es.styles[st].vars = old_vars;
            if es.cvars.len == mark + 1 { es.cvars.resize(mark); }
        }
        return Rect { x: x0 + l, y: y0 + t, w: cw - l - r, h: ch - t - d }, false, false, false;
    }
    box_edges(es, c, inline_size);
    let _ma = position_margins(es, c, st, kcb, x0, y0, cw, ch, opt, values);
    if pa.active {
        // With normal alignment a single specified inset pins that
        // edge. Explicit alignment uses the whole remaining interval.
        if normal_x && la != ra { ax.overflow = 2.0; }
        else {
            if la { l = 0.0; la = false; }
            if ra { r = 0.0; ra = false; }
        }
        if normal_y && ta != ba { ay.overflow = 2.0; }
        else {
            if ta { t = 0.0; ta = false; }
            if ba { d = 0.0; ba = false; }
        }
        if kcb < 0 && es.root_box >= 0 {
            let root = es.boxes[es.root_box];
            ax.scroll = own.out != 4 || root.w > outer.w;
            ay.scroll = own.out != 4 || root.h > outer.h;
        }
    }
    let js = ax.how;
    let al = ay.how;
    let center_x = def_ab >= 0 && str_eq_ascii(es, js, "anchor-center");
    let center_y = def_ab >= 0 && str_eq_ascii(es, al, "anchor-center");
    let zero_x = pa.active || center_x;
    let zero_y = pa.active || center_y;
    if center_x {
        if la { l = 0.0; la = false; }
        if ra { r = 0.0; ra = false; }
    }
    if center_y {
        if ta { t = 0.0; ta = false; }
        if ba { d = 0.0; ba = false; }
    }
    var x = es.boxes[c];
    let m = lb_ml(es, x) + lb_mr(es, x);
    let j_fills = js == W_AUTO || js == W_NORMAL || js == W_STRETCH;
    let a_fills = al == W_AUTO || al == W_NORMAL || al == W_STRETCH;
    // an image keeps to its own size; what a form is made of doesn't
    let whole = x.kind == BX_REPL && (x.ctl == CT_IMG || x.ctl == CT_OTHER || x.ctl == CT_CHECK || x.ctl == CT_RADIO);
    let ar, border = preferred_ratio(es, c);
    let ratio = x.kind != BX_REPL && ar > 0.0;
    // Size constraints and intrinsic measurement read the same style row.
    // Give them the candidate dimensions together, then restore the row
    // before considering another candidate or returning to the cascade.
    let at = es.styles[st].values;
    let row = at / NX;
    var saved = [CVal {};6];
    var installs = used_try;
    for i in 6 {
        saved[i] = sv(es, st, X_WIDTH + i);
        if saved[i].k == CV_ANCHOR { installs = true; }
    }
    if installs {
        for i in 6 {
            let from = if swap { i ^ 1 } else { i };
            var v = values.sizes[from];
            if v.k == 0 { v = saved[from]; }
            else if v.k == CV_DIM && v.s == U_PCT { v = CVal { k: CV_LEN, b: v.a }; }
            else if v.k == CV_DIM || v.k == CV_CALC {
                let px, auto = anchor_resolve_cval(es, st, v, if i % 2 == 0 { cw } else { ch });
                if !auto { v = cv_px(px); }
            }
            // Keep the computed anchor size before min/max constraints apply.
            if v.k == CV_ANCHOR {
                let base = if i % 2 == 0 { cw } else { ch };
                let px, invalid, _sub = anchor_eval_len(es, c, kcb, st, X_WIDTH + i, v, base, x0, y0, cw, ch, false, swap);
                v = if invalid { cv_kw(if i >= 4 { W_NONE } else { W_AUTO }) } else { cv_px(px) };
            }
            es.cvals[at + X_WIDTH + i] = v;
        }
        if row < style_row_cache.len { style_row_cache[row].lgen = style_row_gen - 1; }
    }
    let old_fill = es.fill_box;
    let old_fill_w = es.fill_w;
    let old_fill_h = es.fill_h;
    if fills_axis(es, st, X_WIDTH) || fills_axis(es, st, X_HEIGHT) {
        es.fill_w = if la && ra && !acol { static_room_x(es, c, ox, x0, cw, m) }
                    else { cw - (if la { 0.0 } else { l }) - (if ra { 0.0 } else { r }) - m };
        es.fill_h = if ta && ba && !arow { static_room_y(es, c, oy, y0, ch) }
                    else { ch - (if ta { 0.0 } else { t }) - (if ba { 0.0 } else { d }) - lb_mt(es, x) - lb_mb(es, x) };
        es.fill_h = max(0.0, es.fill_h);
        es.fill_box = c;
    }
    var w = width_prop(es, c, X_WIDTH, cw);
    let auto_w = w < 0.0 && width_keyword(es, c, cw) < 0.0;
    var h = height_prop(es, c, X_HEIGHT, ch);
    let auto_h = h < 0.0;
    if !auto_h { h = clamp_h(es, c, h, ch); }
    else if !ta && !ba && !whole && (x.kind != BX_TABLE || al == W_STRETCH) && a_fills && !fits_height(es, st) && !(ratio && (!auto_w || !la && !ra && j_fills)) { h = clamp_h(es, c, ch - t - d - lb_mt(es, x) - lb_mb(es, x), ch); }
    var lay_ch = ch;
    if center_y && auto_h && vertical_context(es, c) {
        lay_ch = max(0.0, ch - t - d);
    } else if ta && ba && !arow && vertical_context(es, c) {
        lay_ch = static_room_y(es, c, oy, y0, ch);
    }
    if auto_w && !la && !ra && !whole && (x.kind != BX_TABLE || js == W_STRETCH) && j_fills && (!ratio || auto_h || js == W_STRETCH) { w = clamp_w(es, c, cw - l - r - m, cw); }
    else if auto_w && ratio && h >= 0.0 {
        w = ratio_inline(es, c, h, ar, border);
        if s_kw(es, st, X_MIN_WIDTH) == W_AUTO && s_kw(es, st, X_OVERFLOW_X) == W_VISIBLE {
            let least, _most = intrinsic_content(es, c);
            w = max(w, least + hedge(es, c));
        }
        w = clamp_w(es, c, w, cw);
    }
    else if w >= 0.0 { w = clamp_w(es, c, w, cw); }
    else {
        var avail = cw - m;
        if !la { avail -= l; }
        if !ra { avail -= r; }
        es.ih = lay_ch;
        if la && ra && !acol { avail = static_room_x(es, c, ox, x0, cw, m); }
        if x.kind == BX_REPL && h >= 0.0 && auto_w && aspect_of(es, c) > 0.0 { w = clamp_w(es, c, max(0.0, h - vedge(es, c)) * aspect_of(es, c) + hedge(es, c), cw); }
        else if h >= 0.0 && auto_w && vertical_context(es, c) { w = clamp_w(es, c, vertical_size(es, c, -1.0, h, lay_ch), cw); }
        else {
            // A definite stretched height resolves descendant percentages
            // during shrink-to-fit measurement, including aspect ratios.
            let sb = es.stretch_box;
            let sh = es.stretch_h;
            if auto_h && h >= 0.0 { es.stretch_box = c; es.stretch_h = h; }
            w = fit_width(es, c, cw, avail);
            es.stretch_box = sb;
            es.stretch_h = sh;
        }
        es.ih = -1.0;
    }
    // Transfer definite block limits to the automatic inline size,
    // resolving percentages against the positioned containing block.
    if ratio && auto_w && h < 0.0 {
        let limited = ratio_width_limits(es, c, w, ch, ar, border);
        if limited != w { w = clamp_w(es, c, limited, cw); }
    }
    // A table's stretched size is still bounded by its intrinsic minimum.
    if x.kind == BX_TABLE && auto_w && js == W_STRETCH && !la && !ra && !vertical_context(es, c) {
        w = max(w, table_least(es, c));
    }
    let max_hk = s_kw(es, st, X_MAX_HEIGHT);
    let min_hk = s_kw(es, st, X_MIN_HEIGHT);
    let fit_max_h = max_hk == W_FIT_CONTENT || max_hk == W_MIN_CONTENT || max_hk == W_MAX_CONTENT;
    let fit_min_h = min_hk == W_FIT_CONTENT || min_hk == W_MIN_CONTENT || min_hk == W_MAX_CONTENT;
    let table_stretch = x.kind == BX_TABLE && auto_h && al == W_STRETCH && vertical_context(es, c);
    if h >= 0.0 && (fit_max_h || fit_min_h || table_stretch) {
        var nat_h = 0.0;
        if auto_h { lay(es, c, w, -1.0, lay_ch); nat_h = es.boxes[c].h; }
        else { nat_h = natural_height(es, c, w, h, lay_ch); }
        if fit_max_h { h = min(h, nat_h); }
        if fit_min_h || table_stretch { h = max(h, nat_h); }
        h = clamp_h(es, c, h, ch);
    }
    lay(es, c, w, h, lay_ch);
    es.fill_box = old_fill;
    es.fill_w = old_fill_w;
    es.fill_h = old_fill_h;
    h = es.boxes[c].h;
    box_edges(es, c, inline_size);
    let ma = position_margins(es, c, st, kcb, x0, y0, cw, ch, opt, values);
    x = es.boxes[c];
    // Safety is measured against the original containing block. Align
    // freely inside the reduced area, then limit overflow only once.
    var xalign = ax; var yalign = ay;
    // Beside an anchor, automatic margins are zero.
    var given = ma;
    if zero_x { given[1] = false; given[3] = false; }
    if zero_y { given[0] = false; given[2] = false; }
    if pa.active { xalign.overflow = 2.0; yalign.overflow = 2.0; }
    var nx, ny = abs_coords(es, c, x0, y0, cw, ch, ox, oy, w, h, l, r, t, d, la, ra, ta, ba, acol, arow, xalign, yalign, j_fills, a_fills, given);
    if pa.active {
        let ab = anchor_rect(es, def_ab, c, kcb, true, true);
        // A single non-auto inset with normal alignment already pinned
        // this axis in abs_coords. Only center an unpinned full span.
        if pa.x == 3 && ax.how == W_CENTER && la == ra { nx = ab.x + (ab.w - w + lb_ml(es, x) - lb_mr(es, x)) / 2.0; }
        if pa.y == 3 && ay.how == W_CENTER && ta == ba { ny = ab.y + (ab.h - h + lb_mt(es, x) - lb_mb(es, x)) / 2.0; }
        nx = area_safe(nx, ax, min(outer.x, ab.x) + lb_ml(es, x), max(outer.x + outer.w, ab.x + ab.w) - w - lb_mr(es, x));
        ny = area_safe(ny, ay, min(outer.y, ab.y) + lb_mt(es, x), max(outer.y + outer.h, ab.y + ab.h) - h - lb_mb(es, x));
    }
    if center_x || center_y {
        let ab = anchor_rect(es, def_ab, c, kcb, center_x, center_y);
        if center_x { nx = anchor_center_pos(ax, ab.x + ab.w / 2.0, x0, cw, w, l, r, lb_ml(es, x), lb_mr(es, x)); }
        if center_y { ny = anchor_center_pos(ay, ab.y + ab.h / 2.0, y0, ch, h, t, d, lb_mt(es, x), lb_mb(es, x)); }
    }
    // Persist used auto margins after abs_coords and @position-try resolution
    // so abs_coords sees unmodified auto margins while getComputedStyle sees used values.
    let mla = ma[3];
    let mra = ma[1];
    let mta = ma[0];
    let mba = ma[2];
    if zero_x {
        if mla { bx_set_ml(es, c, 0.0); }
        if mra { bx_set_mr(es, c, 0.0); }
    } else if !la && !ra {
        let orig_ml = if mla { 0.0 } else { lb_ml(es, x) };
        let orig_mr = if mra { 0.0 } else { lb_mr(es, x) };
        let room_x = cw - l - r - w - orig_ml - orig_mr;
        if mla && mra {
            if room_x >= 0.0 { bx_set_ml(es, c, room_x / 2.0); bx_set_mr(es, c, room_x / 2.0); }
            else if ax.back { bx_set_ml(es, c, room_x); bx_set_mr(es, c, 0.0); }
            else { bx_set_ml(es, c, 0.0); bx_set_mr(es, c, room_x); }
        } else if mla { bx_set_ml(es, c, room_x); }
        else if mra { bx_set_mr(es, c, room_x); }
    }
    if zero_y {
        if mta { bx_set_mt(es, c, 0.0); }
        if mba { bx_set_mb(es, c, 0.0); }
    } else if !ta && !ba {
        let orig_mt = if mta { 0.0 } else { lb_mt(es, x) };
        let orig_mb = if mba { 0.0 } else { lb_mb(es, x) };
        let room_y = ch - t - d - h - orig_mt - orig_mb;
        if mta && mba { bx_set_mt(es, c, max(0.0, room_y / 2.0)); bx_set_mb(es, c, max(0.0, room_y / 2.0)); }
        else if mta { bx_set_mt(es, c, room_y); }
        else if mba { bx_set_mb(es, c, room_y); }
    }
    x = es.boxes[c];
    // A non-auto inset keeps its resolved length even on an
    // overconstrained axis. Auto measures to the placed margin edge.
    var area = lb_garea(es, own);
    if area < 0 {
        area = es.gabs.len;
        es.gabs.push(GAbs {});
        bx_set_garea(es, c, area);
    }
    if own.node >= 0 && es.nodes[own.node].style != st { es.pseudo_boxes.insert(st, c); }
    es.gabs[area].tried = used_try;
    es.gabs[area].explicit_insets = explicit_insets as u8;
    if used_try {
        // Only boxes that actually try a fallback need a CSSOM snapshot.
        // Reuse it across rejected trials and clear it with the box tree.
        if es.gabs[area].trial < 0 {
            es.gabs[area].trial = es.try_values.len as i32;
            es.try_values.resize(es.try_values.len + X_LEFT - X_WIDTH + 1, CVal {});
        }
        let start = es.gabs[area].trial;
        for i in 6 {
            es.try_values[start + i] = sv(es, st, X_WIDTH + i);
        }
        for i in 4 {
            let src = opt.source[i];
            let v = values.inset[src - X_TOP];
            es.try_values[start + X_TOP - X_WIDTH + i] = if v.k != 0 { v } else { sv(es, st, src) };
        }
    }
    if installs {
        for i in 6 { es.cvals[at + X_WIDTH + i] = saved[i]; }
        if row < style_row_cache.len { style_row_cache[row].lgen = style_row_gen - 1; }
    }
    es.gabs[area].left = if la { if zero_x { 0.0 } else { nx - x0 - lb_ml(es, x) } } else { l };
    es.gabs[area].right = if ra { if zero_x { 0.0 } else { x0 + cw - nx - w - lb_mr(es, x) } } else { r };
    es.gabs[area].top = if ta { if zero_y { 0.0 } else { ny - y0 - lb_mt(es, x) } } else { t };
    es.gabs[area].bottom = if ba { if zero_y { 0.0 } else { y0 + ch - ny - h - lb_mb(es, x) } } else { d };
    // Alignment safety can shift an overflowing box back into view.
    // The option still has to fit between the specified insets.
    let fit = (la || ra || w + lb_ml(es, x) + lb_mr(es, x) <= cw - l - r + 0.01) &&
        (ta || ba || h + lb_mt(es, x) + lb_mb(es, x) <= ch - t - d + 0.01) &&
        place_abs_check_fit(nx - lb_ml(es, x), ny - lb_mt(es, x), w + lb_ml(es, x) + lb_mr(es, x), h + lb_mt(es, x) + lb_mb(es, x), x0, y0, cw, ch);
    es.anchoring.over = !fit;
    if values.anchor >= 0 {
        es.styles[st].vars = old_vars;
        if es.cvars.len == mark + 1 { es.cvars.resize(mark); }
    }
    return Rect { x: nx, y: ny, w: w, h: h }, fit, !la || !ra, !ta || !ba;
}
// Fragments are already in their painted columns. Resolve insets in a
// continuous block axis first, then split the decoration at column breaks.
struct InlineColumns {
    count: i64 = 0, pitch: f64 = 0.0, depth: f64 = 0.0, edge: f64 = 0.0,
    vertical: bool = false, back: bool = false,
    first: i64 = 0, last: i64 = 0,
    slice: i64 = 0, // of the box that holds the lines, where the first one is
}
fn inline_column_span(es: const Es&, q: const LBox&, first: i64, last: i64) -> InlineColumns {
    var span = InlineColumns { first: first, last: last };
    if last <= first || lb_cr_n(es, q) != 1 { return span; }
    let run = es.col_runs[lb_cr(es, q)];
    if run.h <= 0.0 { return span; }
    let axis = if q.vertical_stack { writing_axis(s_kw(es, q.st, X_WRITING_MODE)) } else { 0 };
    span.count = last - first + 1;
    span.depth = run.h;
    span.pitch = if axis == 2 { -run.pitch } else { run.pitch };
    span.vertical = q.vertical_stack;
    span.back = axis < 0;
    span.edge = if !q.vertical_stack { q.ay + run.y } else if axis < 0 { q.ax + q.w - run.y } else { q.ax + run.y };
    return span;
}
fn column_block_extent(es: const Es&, q: const LBox&) -> f64 {
    var used = 0.0;
    for i in lb_sl(es, q)..lb_sl(es, q) + lb_sl_n(es, q) {
        used += if q.vertical_stack { es.slices[i].w } else { es.slices[i].h };
    }
    return used;
}
// A positioned flex child uses the continuous alignment area. A
// positioned descendant of an item with a definite block inset also
// chooses its column independently of its hypothetical position.
fn flex_column_root(es: Es&, c: i64, cb: i64) -> i64 {
    let q = es.boxes[cb];
    let child = es.boxes[c];
    if q.anon || q.st < 0 || lb_sl_n(es, q) < 2 || s_kw(es, q.st, X_POSITION) == W_STATIC ||
        child.out != 3 || child.first >= 0 || column_monolith(es, c) { return -1; }
    // A static flex item passes its positioned descendants up to
    // the flex container. Their block insets still span its slices.
    let auto_block = if q.vertical_stack { s_auto(es, child.st, X_LEFT) && s_auto(es, child.st, X_RIGHT) }
        else { s_auto(es, child.st, X_TOP) && s_auto(es, child.st, X_BOTTOM) };
    if child.parent != cb && (q.kind != BX_FLEX || child.parent < 0 ||
        es.boxes[child.parent].parent != cb || auto_block) { return -1; }
    if q.kind != BX_FLEX && (q.kind != BX_BLOCK || q.parent < 0 ||
        es.boxes[q.parent].kind != BX_FLEX || auto_block) { return -1; }
    var parent = q.parent;
    if q.kind == BX_BLOCK { parent = es.boxes[parent].parent; }
    if parent < 0 || es.boxes[parent].vertical_stack != q.vertical_stack || bx_cr_n(es, parent) != 1 { return -1; }
    let root = es.boxes[parent];
    let run = es.col_runs[lb_cr(es, root)];
    if run.pitch == 0.0 || run.h <= 0.0 { return -1; }
    return parent;
}
fn flex_column_span(es: Es&, c: i64, cb: i64) -> InlineColumns {
    let parent = flex_column_root(es, c, cb);
    if parent < 0 { return InlineColumns {}; }
    let q = es.boxes[cb];
    let root = es.boxes[parent];
    let run = es.col_runs[lb_cr(es, root)];
    let piece = es.slices[lb_sl(es, q)];
    let start = if q.vertical_stack { q.ay + piece.y - root.ay } else { q.ax + piece.x - root.ax };
    let first = min(run.n - 1, max(0.0, floor((start - run.x) / run.pitch + 0.0001)) as! i64);
    return inline_column_span(es, root, first, first + lb_sl_n(es, q) - 1);
}
fn slice_positioned(es: Es&, c: i64, run: InlineColumns, x: f64, y: f64) -> f64, f64 {
    let v = run.vertical;
    let q = es.boxes[c];
    let all = if v { q.w } else { q.h };
    let start = if !v { y - run.edge } else if run.back { run.edge - x - all } else { x - run.edge };
    let first = es.slices.len;
    var left = 1.0e30; var top = 1.0e30;
    var right = -1.0e30; var bottom = -1.0e30;
    for k in run.count {
        let base = (k as f64) * run.depth;
        let lo = if k == 0 { start } else { max(start, base) };
        let hi = if k == run.count - 1 { start + all } else { min(start + all, base + run.depth) };
        if hi <= lo { continue; }
        let block_pos = if run.back { run.edge - (hi - base) } else { run.edge + (lo - base) };
        let shift = (k as f64) * run.pitch;
        let sx = if v { block_pos } else { x + shift };
        let sy = if v { y + shift } else { block_pos };
        let sw = if v { hi - lo } else { q.w };
        let sh = if v { q.h } else { hi - lo };
        let off = if run.back { start + all - hi } else { lo - start };
        es.slices.push(Slice { x: sx, y: sy, w: sw, h: sh, off: off, all: all });
        left = min(left, sx); top = min(top, sy);
        right = max(right, sx + sw); bottom = max(bottom, sy + sh);
    }
    if es.slices.len == first { return x, y; }
    for i in first..es.slices.len { es.slices[i].x -= left; es.slices[i].y -= top; }
    bx_set_sl(es, c, first);
    bx_set_sl_n(es, c, es.slices.len - first);
    es.boxes[c].w = right - left; es.boxes[c].h = bottom - top;
    es.boxes[c].vertical_stack = v;
    return left, top;
}
// Translate from continuous block coordinates to a painted column.
fn slice_shift(piece: Slice, vertical: bool) -> f64, f64 {
    if vertical { return piece.x - piece.off, piece.y; }
    return piece.x, piece.y - piece.off;
}
// A block interrupts the inline formatting context, but the outer fragments
// still supply the containing edges. The trailing run can be unplaced when
// placing a descendant of the first run, so use the wrappers' layout offsets.
fn interrupted_cb(es: Es&, first: i64) -> Rect, InlineColumns {
    var last = first;
    while bx_part(es, last) >= 0 { last = bx_part(es, last); }
    let a = ifc_root(es, first);
    let b = ifc_root(es, last);
    let start, leading = inline_cb_rect(es, first, a, false, false, -1);
    let end, trailing = inline_cb_rect(es, last, b, false, false, 1);
    var span = InlineColumns {};
    if a < 0 || b < 0 { return start, span; }
    var ex = end.x - es.boxes[last].ax + es.boxes[first].ax + es.boxes[b].x - es.boxes[a].x;
    var ey = end.y - es.boxes[last].ay + es.boxes[first].ay + es.boxes[b].y - es.boxes[a].y;
    let vertical = es.boxes[a].vertical_stack;
    let axis = if vertical { writing_axis(s_kw(es, es.boxes[a].st, X_WRITING_MODE)) } else { 0 };
    // The two wrappers use separate sets of slices. Reconstruct the
    // continuous end position from the columns in their common run.
    let parent = es.boxes[a].parent;
    if parent >= 0 && parent == es.boxes[b].parent {
        span = inline_column_span(es, es.boxes[parent], leading.first, trailing.last);
        if span.count > 1 {
            let n = (span.count - 1) as f64;
            if vertical {
                ex += n * (if span.back { -span.depth } else { span.depth });
                ey -= n * span.pitch;
            } else {
                ex -= n * span.pitch;
                ey += n * span.depth;
            }
        }
    }
    let x_back = if vertical { axis < 0 } else { is_rtl(es, first) };
    let y_back = vertical && (is_rtl(es, first) != (axis == 2));
    let x = if x_back { ex } else { start.x };
    let y = if y_back { ey } else { start.y };
    let right = if x_back { start.x + start.w } else { ex + end.w };
    let bottom = if y_back { start.y + start.h } else { ey + end.h };
    return Rect { x: x, y: y, w: max(0.0, right - x), h: max(0.0, bottom - y) }, span;
}
// CSS Position 3 §2.1: containing block formed by a fragmented inline is the
// rectangle from the first box's start edge to the last box's end edge.
fn inline_cb_rect(es: Es&, b: i64, root: i64, fragment: bool, split: bool, endpoint: i64) -> Rect, InlineColumns {
    var span = InlineColumns {};
    var r = Rect { x: es.boxes[b].ax, y: es.boxes[b].ay, w: 0.0, h: 0.0 };
    if root < 0 { return r, span; }
    var first_i: i64 = -1;
    var last_i: i64 = -1;
    let q = es.boxes[root];
    for i in q.f0..q.f0 + q.fn_ {
        let f = es.frags[i];
        if f.k != 2 || f.box != b { continue; }
        if first_i < 0 { first_i = i; }
        last_i = i;
    }
    if first_i < 0 { return r, span; }
    // For an interrupted inline only one line of each wrapper supplies
    // an edge. In physical coordinates the last line may precede the
    // first, so taking the wrapper's clamped rectangle loses that edge.
    if endpoint < 0 { last_i = first_i; }
    if endpoint > 0 { first_i = last_i; }
    // Keep the ranges of the first and last lines separate. Fragments in
    // adjacent columns can have identical physical line coordinates.
    var first_end: i64 = q.f0 + q.fn_;
    var last_start: i64 = q.f0;
    var advance = 0.0;
    var across = 0.0;
    var dx = 0.0;
    var dy = 0.0;
    if (split || endpoint != 0 || (fragment && lb_cr_n(es, q) == 1)) && lb_ln_n(es, q) > 0 {
        var a: i64 = 0; var z: i64 = 0;
        for i in lb_ln(es, q)..lb_ln(es, q) + lb_ln_n(es, q) {
            let line = es.col_lines[i];
            if first_i >= line.f0 && first_i < line.f1 { first_end = line.f1; a = line.slice; span.first = line.column; }
            if last_i >= line.f0 && last_i < line.f1 { last_start = line.f0; z = line.slice; span.last = line.column; }
        }
        let axis = if q.vertical_stack { writing_axis(s_kw(es, q.st, X_WRITING_MODE)) } else { 0 };
        if split {
            // Undo each line's physical translation before forming the
            // containing rectangle. The two slices can have unequal depths.
            if a >= 0 && z >= a && z < lb_sl_n(es, q) {
                span.slice = a;
                let x, y = slice_shift(es.slices[lb_sl(es, q) + a], q.vertical_stack);
                let ex, ey = slice_shift(es.slices[lb_sl(es, q) + z], q.vertical_stack);
                dx = x; dy = y;
                advance = if !q.vertical_stack { y - ey } else if axis < 0 { ex - x } else { x - ex };
                across = if q.vertical_stack { ey - y } else { ex - x };
            }
        } else if fragment && z > a && lb_cr_n(es, q) == 1 {
            span = inline_column_span(es, q, a, z);
            advance = ((z - a) as f64) * span.depth;
            across = ((z - a) as f64) * span.pitch;
        }
    }
    let f0 = es.frags[first_i];
    let f1 = es.frags[last_i];
    let bx = es.boxes[b];
    let bl = lb_bl(es, bx);
    let br = lb_br(es, bx);
    let bt = lb_bt(es, bx);
    let bb = lb_bb(es, bx);
    if q.vertical_stack {
        let axis = writing_axis(s_kw(es, q.st, X_WRITING_MODE));
        let x0 = (if axis < 0 { bx.ax + f1.x - advance } else { bx.ax + f0.x }) + bl;
        let x1 = (if axis < 0 { bx.ax + f0.x + f0.w } else { bx.ax + f1.x + f1.w + advance }) - br;
        var f0_t = bx.ay + f0.y;
        var f0_b = f0_t + f0.h;
        var f0_has = f0.h > 0.0;
        var f1_t = bx.ay + f1.y;
        var f1_b = f1_t + f1.h;
        var f1_has = f1.h > 0.0;
        for i in q.f0..q.f0 + q.fn_ {
            let f = es.frags[i];
            if f.k != 2 || f.box != b { continue; }
            let fy0 = bx.ay + f.y;
            let fy1 = fy0 + f.h;
            if i < first_end && abs_f(f.x - f0.x) < 0.01 && f.h > 0.0 {
                if !f0_has { f0_t = fy0; f0_b = fy1; f0_has = true; }
                else { f0_t = min(f0_t, fy0); f0_b = max(f0_b, fy1); }
            }
            if i >= last_start && abs_f(f.x - f1.x) < 0.01 && f.h > 0.0 {
                if !f1_has { f1_t = fy0; f1_b = fy1; f1_has = true; }
                else { f1_t = min(f1_t, fy0); f1_b = max(f1_b, fy1); }
            }
        }
        f1_t -= across; f1_b -= across;
        let flip = is_rtl(es, root) != (axis == 2);
        let y0 = (if flip { f1_t } else { f0_t }) + bt;
        let y1 = (if flip { f0_b } else { f1_b }) - bb;
        return Rect { x: x0 - dx, y: y0 - dy, w: max(0.0, x1 - x0), h: max(0.0, y1 - y0) }, span;
    }
    let y0 = bx.ay + f0.y + bt;
    let y1 = bx.ay + f1.y + f1.h - bb + advance;
    var f0_l = bx.ax + f0.x;
    var f0_r = f0_l + f0.w;
    var f0_has = f0.w > 0.0;
    var f1_l = bx.ax + f1.x;
    var f1_r = f1_l + f1.w;
    var f1_has = f1.w > 0.0;
    for i in q.f0..q.f0 + q.fn_ {
        let f = es.frags[i];
        if f.k != 2 || f.box != b { continue; }
        let fx0 = bx.ax + f.x;
        let fx1 = fx0 + f.w;
        if i < first_end && abs_f(f.y - f0.y) < 0.01 {
            if f.w > 0.0 {
                if !f0_has { f0_l = fx0; f0_r = fx1; f0_has = true; }
                else { f0_l = min(f0_l, fx0); f0_r = max(f0_r, fx1); }
            }
        }
        if i >= last_start && abs_f(f.y - f1.y) < 0.01 {
            if f.w > 0.0 {
                if !f1_has { f1_l = fx0; f1_r = fx1; f1_has = true; }
                else { f1_l = min(f1_l, fx0); f1_r = max(f1_r, fx1); }
            }
        }
    }
    f1_l -= across; f1_r -= across;
    var x0 = 0.0;
    var x1 = 0.0;
    if is_rtl(es, root) {
        x0 = f1_l + bl;
        x1 = f0_r - br;
    } else {
        x0 = f0_l + bl;
        x1 = f1_r - br;
    }
    return Rect { x: x0 - dx, y: y0 - dy, w: max(0.0, x1 - x0), h: max(0.0, y1 - y0) }, span;
}
// Document-space bounds of an inline box's fragments.
fn inline_bounds(es: Es&, b: i64) -> Rect {
    let root = ifc_root(es, b);
    var r = Rect { x: es.boxes[b].ax, y: es.boxes[b].ay, w: 0.0, h: 0.0 };
    if root < 0 { return r; }
    var any = false;
    let q = es.boxes[root];
    for i in q.f0..q.f0 + q.fn_ {
        let f = es.frags[i];
        if f.k != 2 || f.box != b { continue; }
        let x = es.boxes[b].ax + f.x;
        let y = es.boxes[b].ay + f.y;
        if !any { r = Rect { x: x, y: y, w: f.w, h: f.h }; any = true; continue; }
        let x1 = max(r.x + r.w, x + f.w);
        let y1 = max(r.y + r.h, y + f.h);
        r.x = min(r.x, x);
        r.y = min(r.y, y);
        r.w = x1 - r.x;
        r.h = y1 - r.y;
    }
    return r;
}

// ------------------------------------------------------------ display list
// es.dl in painting order. k: 1 box decoration, 2 fragment f of block box,
// 3 a transformed box, 4 a box with effects, whose items follow up to f.
// Must a box be painted as a whole before it goes onto the page?
fn has_effects(es: const Es&, st: i64) -> bool {
    return (style_flags(es, st) & SF_EFFECTS) != 0;
}
fn inner_effects(es: const Es&, st: i64) -> bool {
    if s_kw(es, st, X_ISOLATION) != W_AUTO { return true; }
    return s_kw(es, st, X_CLIP_PATH) != W_NONE || s_kw(es, st, X_MASK_IMAGE) != W_NONE || s_kw(es, st, X_FILTER) != W_NONE || s_kw(es, st, X_BACKDROP_FILTER) != W_NONE;
}
fn is_layered(es: const Es&, b: i64) -> bool {
    let k = es.boxes[b].kind;
    if es.boxes[b].anon || k == BX_TEXT || k == BX_BR { return false; }
    if bx_top(es, b) > 0 || bx_m3(es, b) >= 0 { return true; }
    let st = es.boxes[b].st;
    let fl = style_flags(es, st);
    if k == BX_INLINE {
        if (fl & (SF_POS | SF_FILTER | SF_EFFECTS)) != 0 { return true; }
    } else {
        if es.styles[st].parts || (fl & (SF_POS | SF_XFORM | SF_FILTER | SF_FIX_BLK | SF_EFFECTS)) != 0 { return true; }
    }
    if (fl & SF_ZINDEX) != 0 {
        let p = es.boxes[b].parent;
        if p >= 0 && (es.boxes[p].kind == BX_FLEX || es.boxes[p].kind == BX_GRID) { return true; }
    }
    return false;
}
fn is_context(es: const Es&, b: i64) -> bool {
    if bx_top(es, b) > 0 || bx_m3(es, b) >= 0 { return true; }
    let st = es.boxes[b].st;
    let fl = style_flags(es, st);
    if (fl & (SF_ZINDEX | SF_EFFECTS)) != 0 { return true; }
    if (fl & SF_POS) != 0 {
        let p = s_kw(es, st, X_POSITION);
        if p == W_FIXED || p == W_STICKY { return true; }
    }
    return holds_fixed(es, b);
}
recursive fn layer_collect(es: Es&, b: i64, clipped: i64) {
    var c = es.boxes[b].first;
    while c >= 0 {
        var cut = clipped;
        if cut >= 0 && es.boxes[c].out >= 3 {
            // Fixed and absolute descendants follow their containing
            // block even if the DOM parent lies past the clamp.
            let cb = anchor_box_cb(es, c);
            if cb < 0 || cb != cut && !anchor_box_in(es, cb, cut) { cut = -1; }
        }
        if cut < 0 && es.boxes[c].cut { cut = c; }
        if cut >= 0 { layer_collect(es, c, cut); }
        else if is_layered(es, c) {
            let sc = is_context(es, c);
            var z = s_num(es, es.boxes[c].st, X_Z_INDEX, 0.0);
            if bx_top(es, c) > 0 { z = 1.0e15 + bx_top(es, c) as! f64; }
            // A relative inline at z-index:auto paints all its continuations
            // before its positioned descendants. Keep the normal traversal
            // so clipped pieces stay excluded and hit testing sees paint order.
            var order = es.zl.len;
            let q = es.boxes[c];
            if !sc && q.kind == BX_INLINE && q.node >= 0 {
                let first = es.nodes[q.node].box;
                if first >= 0 && bx_part(es, first) >= 0 {
                    let slot = es.boxes[first].ext;
                    if first == c { es.b_ext[slot].inline_layer = order as i32; }
                    else {
                        let at = es.b_ext[slot].inline_layer;
                        if at >= 0 && at < order && es.zl[at].box == first { order = at; }
                    }
                }
            }
            es.zl.push(ZEnt { z: z, box: c, order: order as i32, sc: sc });
            if !sc { layer_collect(es, c, -1); }
        } else { layer_collect(es, c, -1); }
        c = es.boxes[c].next;
    }
}
recursive fn paint_context(es: Es&, b: i64, context: bool) {
    let m3 = bx_m3(es, b);
    if m3 >= 0 {
        if turned_away(es, b) && hides_back(es, b) { return; }
        if es.form3[m3].up >= 0 && es.scene >= 0 && es.scene_now != b {
            // it is in a space with others: which are painted from the back
            es.planes.push(b);
            return;
        }
        if es.form3[m3].up < 0 && keeps_depth(es, b) { paint_scene(es, b, context); return; }
    }
    paint_flat(es, b, context);
}
// What shares a space with b, the farthest first.
recursive fn paint_scene(es: Es&, b: i64, context: bool) {
    let was = es.scene;
    let now = es.scene_now;
    let mark = es.planes.len;
    let at = es.plane_at.len;
    let from = es.dl.len;
    es.scene = b;
    es.scene_now = b;
    let zm = es.plane_z.len;
    es.plane_at.push(from);
    let z0 = nearness(es, b);
    es.plane_z.push(z0);
    paint_flat(es, b, context);
    var i = mark;
    while i < es.planes.len {
        let p = es.planes[i];
        es.scene_now = p;
        es.plane_at.push(es.dl.len);
        let z = nearness(es, p);
        es.plane_z.push(z);
        paint_flat(es, p, true);
        i += 1;
    }
    es.plane_at.push(es.dl.len);
    let n = es.planes.len - mark + 1;
    es.planes.resize(mark);
    es.scene = was;
    es.scene_now = now;
    // sort them
    es.dl2.clear();
    for i in from..es.dl.len { let d = es.dl[i]; es.dl2.push(d); }
    for i in n { es.planes.push(i); }
    for i in 1..n {
        let v = es.planes[mark + i];
        var j = i - 1;
        while j >= 0 && es.plane_z[zm + es.planes[mark + j]] > es.plane_z[zm + v] + 0.0001 { es.planes[mark + j + 1] = es.planes[mark + j]; j -= 1; }
        es.planes[mark + j + 1] = v;
    }
    es.dl.resize(from);
    for i in n {
        let k = es.planes[mark + i];
        let a = es.plane_at[at + k];
        let by = es.dl.len - a;
        for q in a..es.plane_at[at + k + 1] {
            var d = es.dl2[q - from];
            if d.k == 3 || d.k == 4 || d.k == DL_CAPTURED { d.f = (d.f + by) as i32; }
            es.dl.push(d);
        }
    }
    es.planes.resize(mark);
    es.plane_z.resize(zm);
    es.plane_at.resize(at);
}
// A transparent root propagates the body's background onto the canvas.
// When neither supplies a background the root group must blend against
// transparency, before the screenshot backing color is applied.
fn has_canvas_paint(es: Es&, b: i64) -> bool {
    let st = es.boxes[b].st;
    return (s_color(es, st, X_BACKGROUND_COLOR) & 255) != 0 || sv(es, st, X_BACKGROUND_IMAGE).k == CV_STR;
}
fn canvas_source(es: Es&) -> i64 {
    let root = es.root_box;
    if !has_canvas_paint(es, root) {
        var k = es.boxes[root].first;
        while k >= 0 {
            let n = es.boxes[k].node;
            if n >= 0 && es.nodes[n].name == A_BODY { return if root_contained(es, es.boxes[root].st, es.boxes[k].st) { root } else { k }; }
            k = es.boxes[k].next;
        }
    }
    return root;
}
// The pseudo-elements of a transition in box b, above everything else in it.
recursive fn paint_transition(es: Es&, b: i64) {
    let n = es.boxes[b].node;
    if n < 0 || es.boxes[b].anon || es.nodes[n].box != b { return; }
    for v in es.vts {
        if v.ghost || v.scope != n || v.doc != es.doc { continue; }
        let t = es.nodes[v.root].box as i64;
        if t < 0 || es.boxes[t].node != v.root { continue; }
        let m3 = bx_m3(es, b);
        let turned = m3 >= 0 && b != es.root_box && bx_tf(es, b) != es.form3[m3].base;
        let group = es.dl.len;
        if turned { es.dl.push(DItem { k: 3, box: b as i32 }); }
        paint_context(es, t, true);
        if turned { es.dl[group].f = es.dl.len as i32; }
    }
}
recursive fn paint_flat(es: Es&, b: i64, context: bool) {
    let mark = es.zl.len;
    if context && dl_has_layer {
        layer_collect(es, b, -1);
        var i = mark + 1;
        while i < es.zl.len {
            let v = es.zl[i];
            var j = i - 1;
            while j >= mark && (es.zl[j].z > v.z || es.zl[j].z == v.z && es.zl[j].order > v.order) {
                es.zl[j + 1] = es.zl[j]; j -= 1;
            }
            es.zl[j + 1] = v;
            i += 1;
        }
    }
    let end = es.zl.len;
    var held: i64 = -1;
    if es.vt_caps.count > 0 && captured_box(es, b) { held = es.dl.len; es.dl.push(DItem { k: DL_CAPTURED, box: b as i32 }); }
    let group = es.dl.len;
    let m3 = bx_m3(es, b);
    var turned = false;
    if m3 >= 0 { turned = bx_tf(es, b) != es.form3[m3].base; }
    if turned { es.dl.push(DItem { k: 3, box: b as i32 }); }
    var whole: i64 = -1;
    let isolate = es.any_blend && context && (is_context(es, b) || b == es.root_box && !has_canvas_paint(es, canvas_source(es)));
    if !es.boxes[b].anon && es.boxes[b].kind != BX_TEXT && (has_effects(es, es.boxes[b].st) || isolate) {
        whole = es.dl.len;
        es.dl.push(DItem { k: 4, box: b as i32 });
    }
    if es.boxes[b].kind != BX_INLINE { es.dl.push(DItem { k: 1, box: b as i32 }); }
    for i in mark..end { let z = es.zl[i]; if z.z < 0.0 { paint_context(es, z.box, z.sc); } }
    if es.boxes[b].kind == BX_INLINE { if dl_has_float { paint_floats(es, b); } paint_inline_box(es, b); }
    else {
        paint_blocks(es, b);
        if dl_has_float { paint_floats(es, b); }
        paint_inline(es, b);
    }
    for i in mark..end { let z = es.zl[i]; if z.z >= 0.0 { paint_context(es, z.box, z.sc); } }
    if whole >= 0 { es.dl[whole].f = es.dl.len as i32; }
    if turned { es.dl[group].f = es.dl.len as i32; }
    if held >= 0 { es.dl[held].f = es.dl.len as i32; }
    if es.vts.len > 0 { paint_transition(es, b); }
    es.zl.resize(mark);
}
// Does a box's children paint one whole after another?
fn paints_items(es: const Es&, b: i64) -> bool { return es.boxes[b].kind == BX_FLEX || es.boxes[b].kind == BX_GRID; }
recursive fn paint_block_child(es: Es&, c: i64) {
    if es.boxes[c].cut { return; }
    let kind = es.boxes[c].kind;
    if es.boxes[c].out == 0 && !es.boxes[c].inl && kind != BX_TEXT && (!dl_has_layer || !is_layered(es, c)) {
        es.dl.push(DItem { k: 1, box: c as i32 });
        if kind != BX_REPL { paint_blocks(es, c); }
    }
}
recursive fn paint_blocks(es: Es&, b: i64) {
    if paints_items(es, b) { return; }
    var head = -1;
    var foot = -1;
    if es.paginating && es.boxes[b].kind == BX_TABLE && b < es.page_boxes.len && es.page_boxes[b].band >= 0 {
        let band = es.page_bands[es.page_boxes[b].band];
        if band.box == b && band.sliced { head = band.head; foot = band.foot; }
    }
    var c = es.boxes[b].first;
    while c >= 0 {
        if c != head && c != foot { paint_block_child(es, c); }
        c = es.boxes[c].next;
    }
    // Repeated rows paint over content sliced through a page edge.
    if head >= 0 { paint_block_child(es, head); }
    if foot >= 0 { paint_block_child(es, foot); }
    if es.boxes[b].kind == BX_TABLE && es.boxes[b].bare { es.dl.push(DItem { k: 5, box: b as i32 }); }
}
recursive fn paint_floats(es: Es&, b: i64) {
    if paints_items(es, b) { return; }
    var c = es.boxes[b].first;
    while c >= 0 {
        let out_ = es.boxes[c].out;
        let kind = es.boxes[c].kind;
        let nx = es.boxes[c].next;
        if es.boxes[c].cut { c = nx; continue; }
        if out_ == 1 || out_ == 2 { if !dl_has_layer || !is_layered(es, c) { paint_context(es, c, false); } }
        else if out_ == 0 && kind != BX_TEXT && kind != BX_REPL && (!dl_has_layer || !is_layered(es, c)) && (!es.boxes[c].inl || kind == BX_INLINE) { paint_floats(es, c); }
        c = nx;
    }
}
fn paint_frag_count(es: const Es&, b: i64) -> i64 {
    let ext = es.boxes[b].ext;
    if ext >= 0 && es.b_ext[ext].visible_frags >= 0 {
        return min(es.b_ext[ext].visible_frags, es.boxes[b].fn_);
    }
    return es.boxes[b].fn_;
}
// A block's outline paints above its in-flow contents and floats, but
// below positioned descendants. Slices and shaped borders have their
// own contours and stay with the corresponding decoration.
const DL_OUTLINE: u8 = 6;
fn late_outline(es: Es&, b: i64) -> bool {
    let q = es.boxes[b];
    return q.kind == BX_BLOCK && q.first >= 0 && !q.anon && !q.bare &&
        s_kw(es, q.st, X_OUTLINE_STYLE) != W_NONE && s_px(es, q.st, X_OUTLINE_WIDTH) > 0.0 &&
        lb_sl_n(es, q) == 0 && legend_of(es, b) < 0 && !native_look(es, b) &&
        sv(es, q.st, X_BORDER_SHAPE).k != CV_STR;
}
recursive fn paint_inline(es: Es&, b: i64) {
    paint_inline_content(es, b);
    if late_outline(es, b) { es.dl.push(DItem { k: DL_OUTLINE, box: b as i32 }); }
}
recursive fn paint_inline_content(es: Es&, b: i64) {
    if es.boxes[b].ifc {
        paint_line_contents(es, b, b);
        return;
    }
    let items = paints_items(es, b);
    var c = es.boxes[b].first;
    while c >= 0 {
        let kind = es.boxes[c].kind;
        let nx = es.boxes[c].next;
        if es.boxes[c].cut { c = nx; continue; }
        if es.boxes[c].out == 0 && kind != BX_TEXT && (!dl_has_layer || !is_layered(es, c)) {
            if items { paint_context(es, c, false); }
            else if kind != BX_REPL { paint_inline(es, c); }
        }
        c = nx;
    }
}
// A closing tag emits its inline background after its children's text.
// Index each box's fragments so the paint walk can put that background
// behind its own children but in front of preceding siblings.
recursive fn paint_line_contents(es: Es&, root: i64, scope: i64) {
    let start = es.boxes[root].f0 as i64;
    let end = start + paint_frag_count(es, root);
    // A single text child is already in paint order. Keep the common
    // case allocation-free, except for a generated first-line background.
    let first = es.boxes[root].first;
    if scope == root && first >= 0 && es.boxes[first].kind == BX_TEXT && es.boxes[first].next < 0 {
        for j in start..end { if es.frags[j].k == 2 { es.dl.push(DItem { k: 2, box: root as i32, f: j as i32 }); } }
        for j in start..end { if es.frags[j].k == 1 { es.dl.push(DItem { k: 2, box: root as i32, f: j as i32 }); } }
        return;
    }
    let mark = es.paint_next.len;
    if end > start {
        var i = end;
        while i > start {
            i -= 1;
            let f = es.frags[i];
            if f.box == root {
                es.paint_next.push(-1);
                // A first-line background belongs behind all child boxes.
                if scope == root && f.k == 2 { es.dl.push(DItem { k: 2, box: root as i32, f: i as i32 }); }
            } else {
                es.paint_next.push(es.boxes[f.box].paint_head);
                es.boxes[f.box].paint_head = i as i32;
            }
        }
    }
    paint_line_children(es, root, scope, mark + end - 1);
    for j in start..end {
        let f = es.frags[j];
        if f.box == root {
            // Generated ellipses follow the visible text.
            if scope == root && f.k == 1 { es.dl.push(DItem { k: 2, box: root as i32, f: j as i32 }); }
        } else { es.boxes[f.box].paint_head = -1; }
    }
    es.paint_next.resize(mark);
}
recursive fn paint_line_children(es: Es&, root: i64, b: i64, delta: i64) {
    if b != root {
        var i = es.boxes[b].paint_head as i64;
        while i >= 0 {
            if es.frags[i].k != 3 { es.dl.push(DItem { k: 2, box: root as i32, f: i as i32 }); }
            i = es.paint_next[delta - i];
        }
    }
    var c = es.boxes[b].first;
    while c >= 0 {
        let q = es.boxes[c];
        if q.out == 0 && !q.cut && (!dl_has_layer || !is_layered(es, c)) {
            if q.kind == BX_INLINE || q.kind == BX_TEXT { paint_line_children(es, root, c, delta); }
            else if q.kind != BX_BR { paint_context(es, c, false); }
        }
        c = q.next;
    }
}
recursive fn paint_inline_box(es: Es&, b: i64) {
    let root = ifc_root(es, b);
    if root >= 0 { paint_line_contents(es, root, b); }
}
fn display_list(es: Es&) {
    layout_update(es);
    if es.dl_ver == es.layout_seq { return; }
    es.dl_ver = es.layout_seq;
    es.dl.clear();
    es.zl.clear();
    es.any_blend = es.svg_has_blend;
    var any_layer = false;
    var any_float = false;
    for i in es.boxes.len {
        let st = es.boxes[i].st;
        if st >= 0 && (style_flags(es, st) & SF_BLEND) != 0 { es.any_blend = true; }
        if !any_layer && is_layered(es, i) { any_layer = true; }
        let o = es.boxes[i].out;
        if o == 1 || o == 2 { any_float = true; }
    }
    dl_has_layer = any_layer;
    dl_has_float = any_float;
    if es.root_box >= 0 { paint_context(es, es.root_box, true); }
    dl_has_layer = true;
    dl_has_float = true;
}
// Do the styles of a page make this inert? A scroll marker is as its group is.
fn inert_style(es: Es&, style: i64) -> bool {
    var st = style;
    if st < 0 { return false; }
    let n = es.styles[st].node as i64;
    if n >= 0 && (es.nodes[n].ns == NS_MARKER || es.nodes[n].ns == NS_COLUMN) {
        let g = group_of(es, n);
        if g >= 0 { st = es.nodes[g].style as i64; }
    }
    if st < 0 { return false; }
    let said, _which = kept_of(es, st, "interactivity", "", "", true);
    return said >= 0 && str_eq_ascii(es, said, "inert");
}
// Is box b of something inert, or outside of the dialog that is modal?
fn inert_at(es: Es&, b: i64) -> bool {
    let name = atom(es, "inert");
    if es.has_interactivity && inert_style(es, es.boxes[b].st) { return true; }
    var modal: i64 = -1;
    for t in es.tops { if (es.nodes[t].state & 512) != 0 { modal = t; } }
    var i = b;
    while i >= 0 {
        let n = es.boxes[i].node;
        if n >= 0 && n == modal { return false; }
        // What is shown next to a scroll container is as inert as that.
        if n >= 0 && (es.nodes[n].ns == NS_MARKERS || es.nodes[n].ns == NS_BUTTON) && attr_has(es, es.nodes[n].parent, name) { return true; }
        if n >= 0 && es.nodes[n].kind == NK_ELEMENT && es.nodes[n].ns == 0 && attr_has(es, n, name) { return true; }
        // what is in the top layer has its box elsewhere
        if bx_top(es, i) > 0 && n >= 0 {
            var c: i64 = es.nodes[n].parent;
            while c >= 0 {
                if c == modal { return false; }
                if es.nodes[c].kind == NK_ELEMENT && es.nodes[c].ns == 0 && attr_has(es, c, name) { return true; }
                if es.nodes[c].kind == NK_ELEMENT || es.nodes[c].parent >= 0 { c = es.nodes[c].parent; } else { c = nd_host(es, c); }
            }
            break;
        }
        i = es.boxes[i].parent;
    }
    return modal >= 0 && es.nodes[modal].box >= 0;
}
// The pointer is in document space. A descendant can have a different
// transform from the ancestor that clips it.
fn outside_clip_path(es: Es&, b: i64, x: f64, y: f64) -> bool {
    var p = b;
    while p >= 0 {
        let q = es.boxes[p];
        if !q.anon && q.kind != BX_TEXT && has_effects(es, q.st) && s_kw(es, q.st, X_CLIP_PATH) != W_NONE {
            let px, py, ok = tf_in(es, lb_tf(es, q), x, y);
            if !ok || !clip_at(es, p, px, py) { return true; }
        }
        if p != b && lb_sl_n(es, q) > 1 && clips_content(es, p) {
            let px, py, valid = tf_in(es, lb_tf(es, q), x, y);
            let m = clip_margins(es, p);
            let open_y = visible_axis(es, p, X_OVERFLOW_Y);
            var hit = false;
            if open_y {
                var r = es.clips[max(0, es.boxes[b].clip)].r;
                while r >= 0 {
                    let part = es.clips[r];
                    if part.box == p && px >= part.unclipped_from { hit = true; break; }
                    r = part.up;
                }
            }
            for j in lb_sl(es, q)..lb_sl(es, q) + lb_sl_n(es, q) {
                let piece = fragment_clip(es, p, j, m[..]);
                if px >= piece.x && px < piece.x + piece.w && (open_y || (py >= piece.y && py < piece.y + piece.h)) { hit = true; break; }
            }
            if !valid || !hit { return true; }
        }
        if p != b && !q.anon && q.kind != BX_TEXT && sv(es, q.st, X_BORDER_SHAPE).k == CV_STR && clips_content(es, p) {
            let px, py, valid = tf_in(es, lb_tf(es, q), x, y);
            if !valid { return true; }
            let paths = border_paths(es, p, own_rect(es, p));
            if paths.vector && !vector_border_hit(es, q.st, paths, px, py, true) { return true; }
            let outer, inner, side, ok = rounded_edges(es, q.st, paths);
            let margins = clip_margins(es, p);
            let edge = spread_clip(inner, margins[..], 1.0);
            if ok && shape_cov(edge, px, py) < 0.5 { return true; }
        }
        if bx_top(es, p) > 0 { break; }
        p = q.parent;
    }
    return false;
}
fn hit_test(es: Es&, vx: f64, vy: f64) -> i64, i64 {
    display_list(es);
    var x = vx + es.doc_sx;
    var y = vy + es.doc_sy;
    if es.realms[es.shown].layout_off { return rough_hit(es, x, y), 0; }
    es.hit_part = -1;
    let node, pseudo = hit_range(es, vx, vy, 0);
    // Of a transition's pseudo-elements it is the element they are in that is hit.
    if node >= 0 && es.nodes[node].ns == NS_VT {
        var up = node;
        while up >= 0 && es.nodes[up].ns == NS_VT { up = es.nodes[up].parent as i64; }
        return if up >= 0 { up } else { doc_element(es) }, 0;
    }
    if node >= 0 && es.nodes[node].ns == NS_PICKER { return es.nodes[node].parent as i64, 4; }
    if node >= 0 && es.nodes[node].ns == NS_DETAILS { return es.nodes[node].parent as i64, 6; }
    if node >= 0 && es.nodes[node].ns == NS_LABEL { return es.nodes[node].parent as i64, 5; }
    if node >= 0 && is_part(es, node) { es.hit_part = node; return es.nodes[node].parent as i64, 7; }
    if node >= 0 && es.uses_active {
        // The button in a select is there for its looks.
        var c = node;
        while c >= 0 && es.nodes[c].name != A_BUTTON { c = es.nodes[c].parent as i64; }
        if c >= 0 {
            let p = es.nodes[c].parent as i64;
            if p >= 0 && is_el(es, p, A_SELECT) && base_control(es, p) && select_button(es, p) == c { return p, 0; }
        }
    }
    return if node >= 0 { node } else { doc_element(es) }, pseudo;
}
recursive fn hit_range(es: Es&, vx: f64, vy: f64, start: i64) -> i64, i64 {
    var x = vx + es.doc_sx;
    var y = vy + es.doc_sy;
    var tf: i64 = -1;
    var seen = true;
    var i = es.dl.len - 1;
    // Pointers don't reach what a transition has captured.
    var held: i64 = -1;
    if es.vt_caps.count > 0 { for j in start..es.dl.len { if es.dl[j].k == DL_CAPTURED { held = j; } } }
    while i >= start {
        if held >= 0 && i < es.dl[held].f && i >= held {
            i = held - 1;
            var j = i;
            while j >= start && es.dl[j].k != DL_CAPTURED { j -= 1; }
            held = if j >= start { j } else { -1 };
            continue;
        }
        let d = es.dl[i];
        i -= 1;
        if d.k >= 3 || d.k == 1 && es.boxes[d.box].kind == BX_COL { continue; }
        var at = bx_tf(es, d.box);
        if d.k == 2 { at = bx_tf(es, es.frags[d.f].box); }
        if at != tf {
            tf = at;
            let lx, ly, ok = tf_in(es, tf, vx + es.doc_sx, vy + es.doc_sy);
            x = lx;
            y = ly;
            seen = ok;
        }
        if !seen { continue; }
        var bx = es.boxes[d.box].ax;
        var by = es.boxes[d.box].ay;
        var w = es.boxes[d.box].w;
        var h = es.boxes[d.box].h;
        var b = d.box;
        var clip = es.boxes[b].clip;
        if d.k == 2 {
            let f = es.frags[d.f];
            // Hit test the original inline content under a generated marker.
            if f.cut < -1 { continue; }
            b = f.box;
            bx = es.boxes[b].ax + f.x;
            by = es.boxes[b].ay + f.y;
            w = f.w;
            h = f.h;
            clip = es.boxes[b].clip;
        }
        let ext = es.boxes[b].ext;
        if ext >= 0 && es.b_ext[ext].copies_n > 0 {
            let first = es.b_ext[ext].copies;
            for j in first..first + es.b_ext[ext].copies_n {
                let piece = es.slices[j];
                if x >= bx + piece.x && y >= by + piece.y && x < bx + piece.x + w && y < by + piece.y + h {
                    bx += piece.x;
                    by += piece.y;
                    break;
                }
            }
        }
        var inside = x >= bx && y >= by && x < bx + w && y < by + h;
        if d.k != 2 && !es.boxes[b].anon && sv(es, es.boxes[b].st, X_BORDER_SHAPE).k == CV_STR {
            let paths = border_paths(es, b, Rect { x: bx, y: by, w: w, h: h });
            let outer, inner, side, ok = rounded_edges(es, es.boxes[b].st, paths);
            if paths.vector { inside = vector_border_hit(es, es.boxes[b].st, paths, x, y, false); }
            if ok { inside = x >= outer.x0 && x < outer.x1 && y >= outer.y0 && y < outer.y1 && shape_cov(outer, x, y) >= 0.5; }
        } else if inside && d.k != 2 && !es.boxes[b].anon && lb_sl_n(es, es.boxes[b]) == 0 {
            let bounds = Shape { x0: bx, y0: by, x1: bx + w, y1: by + h };
            let shape = box_corners(es, es.boxes[b].st, bounds, w, h, 1.0);
            inside = shape_cov(shape, x, y) >= 0.5;
            if !inside && tf < 0 {
                // A pointer covers a CSS pixel. At a rounded corner even
                // the far edge of that pixel can touch the border.
                let right = min(x + 1.0, shape.x1);
                let bottom = min(y + 1.0, shape.y1);
                inside = shape_cov(shape, right, y) >= 0.5 || shape_cov(shape, x, bottom) >= 0.5 ||
                         shape_cov(shape, right, bottom) >= 0.5;
            }
        }
        // Painted SVG descendants can extend beyond the CSS box.
        // The box itself is never a fallback target in the overflow.
        if !inside {
            let svg = es.boxes[b];
            if d.k == 2 || svg.kind != BX_REPL || svg.node < 0 || es.nodes[svg.node].ns != 1 ||
                x >= bx && x < bx + w && y >= by && y < by + h { continue; }
            let clip_x = s_kw(es, svg.st, X_OVERFLOW_X) != W_VISIBLE;
            let clip_y = s_kw(es, svg.st, X_OVERFLOW_Y) != W_VISIBLE;
            let m = if clip_x && clip_y { clip_margins(es, b) } else { [0.0; 4] };
            if clip_x && (x < bx + lb_bl(es, svg) + lb_pl(es, svg) - m[3] ||
                           x >= bx + w - lb_br(es, svg) - lb_pr(es, svg) + m[1]) { continue; }
            if clip_y && (y < by + lb_bt(es, svg) + lb_pt(es, svg) - m[0] ||
                           y >= by + h - lb_bb(es, svg) - lb_pb(es, svg) + m[2]) { continue; }
        }
        // The bounding box spans the gutters too. Pick the same
        // fragment and enclosing clip used by the painter.
        let q = es.boxes[b];
        if d.k != 2 && lb_sl_n(es, q) > 0 {
            var hit = false;
            for j in lb_sl(es, q)..lb_sl(es, q) + lb_sl_n(es, q) {
                let piece = es.slices[j];
                let left = bx + piece.x;
                let top = by + piece.y;
                if x >= left && x < left + piece.w && y >= top && y < top + piece.h {
                    clip = column_piece_clip(es, clip, piece.before_clip) as i32;
                    hit = true;
                    break;
                }
            }
            if !hit { continue; }
        }
        let c = es.clips[max(clip, 0)];
        if x < c.x0 || y < c.y0 || x >= c.x1 || y >= c.y1 { continue; }
        // A single piece and its positioned continuation can have
        // a gap between them. The enclosing rectangle includes it.
        var mask = c.r;
        var gap = false;
        while mask >= 0 {
            let part = es.clips[mask];
            if part.unclipped_from < 1.0e9 && x < part.unclipped_from {
                let owner = es.boxes[part.box];
                if lb_sl_n(es, owner) <= 1 {
                    let own = es.clips[owner.iclip].own;
                    if x >= own.x + own.w { gap = true; break; }
                }
            }
            mask = part.up;
        }
        if gap { continue; }
        if q.anon && q.kind != BX_TEXT {
            if q.kind != BX_BLOCK || q.node < 0 || es.nodes[q.node].box < 0 ||
                bx_part(es, es.nodes[q.node].box) < 0 { continue; }
        }
        var n: i64 = q.node;
        var p: i64 = q.parent;
        // The text of a marker without a box of its own is still the marker's.
        if es.any_parts && n < 0 && q.st >= 0 && es.styles[q.st].node >= 0 && is_part(es, es.styles[q.st].node) { n = es.styles[q.st].node; }
        if inert_at(es, b) || outside_clip_path(es, b, vx + es.doc_sx, vy + es.doc_sy) { continue; }
        if q.kind == BX_REPL && n >= 0 && es.nodes[n].kind == NK_ELEMENT && es.nodes[n].ns == 1 {
            let s = svg_hit(es, n, b, x, y);
            if s >= 0 { return s, 0; }
            if !inside { continue; }
        }
        if s_kw(es, q.st, X_VISIBILITY) == W_HIDDEN || s_kw(es, q.st, X_VISIBILITY) == W_COLLAPSE || s_kw(es, q.st, X_POINTER_EVENTS) == W_NONE { continue; }
        while (n < 0 || es.nodes[n].kind != NK_ELEMENT) && p >= 0 {
            if n >= 0 && is_text(es.nodes[n].kind) {
                // a text node: its flat-tree parent element
                let e = style_parent(es, n);
                if e >= 0 && nd_shadow(es, e) < 0 { n = e; break; }
            }
            n = es.boxes[p].node;
            p = es.boxes[p].parent;
        }
        if n >= 0 {
            let st = es.nodes[n].style;
            if st >= 0 {
                if st_before(es, st) == q.st { return n, 1; }
                if st_after(es, st) == q.st { return n, 2; }
                if st_marker(es, st) == q.st { return n, 3; }
            }
            return n, 0;
        }
    }
    return -1, 0;
}

// ------------------------------------------------------------------ queries
// Keep a moving layer's local image. Its transform or opacity is baked
// into the pixels of any containing layer, even if it is now invisible.
// Use the last layout tree so slotted descendants update their paint parent.
fn mark_motion_parents(es: Es&, n: i64) -> bool {
    let b = es.nodes[n].box;
    if b < 0 || b >= es.boxes.len || es.boxes[b].node != n { return false; }
    var p = es.boxes[b].parent;
    while p >= 0 {
        let node = es.boxes[p].node;
        if node >= 0 && node != n && es.raster_motion.contains(node) {
            es.paint_serial += 1;
            es.raster_motion.insert(node, es.paint_serial);
        }
        p = es.boxes[p].parent;
    }
    return true;
}

fn node_has_box(es: Es&, n: i64) -> bool {
    layout_update(es);
    if n < 0 { return false; }
    let mark = es.rect_out.len;
    node_rects(es, n);
    let any = es.rect_out.len > mark;
    es.rect_out.resize(mark);
    return any;
}
// Push the client rects of n (x, y, w, h in viewport coordinates).
fn node_rects(es: Es&, n: i64) {
    layout_update(es);
    placed_rects(es, n);
}
fn placed_rects(es: Es&, n: i64) { placed_rects_opt(es, n, false); }
fn inline_part_rects(es: Es&, b: i64) {
    let x = es.boxes[b];
    let root = ifc_root(es, b);
    if root < 0 { return; }
    let r = es.boxes[root];
    let mark = es.rect_out.len;
    var base = -1.0e9;
    for i in r.f0..r.f0 + r.fn_ {
        let f = es.frags[i];
        if f.box != b || (f.k == 3 && x.kind == BX_TEXT) { continue; }
        let fx = x.ax + f.x - es.doc_sx;
        let fy = x.ay + f.y - es.doc_sy;
        if f.k == 1 && es.rect_out.len > mark && abs_f(base - f.base) < 0.001 {
            // the same line: extend
            let o = es.rect_out.len - 4;
            if x.vertical_stack { es.rect_out[o + 3] = fy + f.h - es.rect_out[o + 1]; }
            else { es.rect_out[o + 2] = fx + f.w - es.rect_out[o]; }
        } else {
            es.rect_out.push(fx); es.rect_out.push(fy); es.rect_out.push(f.w); es.rect_out.push(f.h);
        }
        base = f.base;
    }
    rects_out(es, b, mark);
}
fn placed_rects_opt(es: Es&, n: i64, stroke: bool) {
    if n < 0 { return; }
    if es.realms[es.shown].layout_off {
        if n >= es.rough_rects.len { return; }
        let r = es.rough_rects[n];
        if r.h <= 0.0 { return; }
        es.rect_out.push(r.x - es.doc_sx); es.rect_out.push(r.y - es.doc_sy);
        es.rect_out.push(r.w); es.rect_out.push(r.h);
        return;
    }
    let b = es.nodes[n].box;
    if b < 0 {
        if es.nodes[n].kind != NK_ELEMENT || es.nodes[n].ns != 1 { return; }
        let r, in_ = svg_bounds(es, n, stroke);
        if in_ < 0 { return; }
        let mark = es.rect_out.len;
        es.rect_out.push(r.x - es.doc_sx); es.rect_out.push(r.y - es.doc_sy); es.rect_out.push(r.w); es.rect_out.push(r.h);
        rects_out(es, in_, mark);
        return;
    }
    let x = es.boxes[b];
    if x.kind == BX_INLINE || x.kind == BX_TEXT || x.kind == BX_BR {
        var part: i64 = b;
        while part >= 0 {
            inline_part_rects(es, part);
            if x.kind != BX_INLINE { break; }
            let parent = es.boxes[part].parent;
            part = bx_part(es, part);
            if part >= 0 && parent >= 0 {
                let mid = es.boxes[parent].next;
                if mid >= 0 && es.boxes[mid].anon && es.boxes[mid].node == n {
                    let r = es.boxes[mid];
                    let mark = es.rect_out.len;
                    es.rect_out.push(r.ax - es.doc_sx); es.rect_out.push(r.ay - es.doc_sy);
                    es.rect_out.push(r.w); es.rect_out.push(r.h);
                    rects_out(es, mid, mark);
                }
            }
        }
        return;
    }
    var piece: i64 = b;
    while piece >= 0 {
        let q = es.boxes[piece];
        let mark = es.rect_out.len;
        if lb_sl_n(es, q) > 0 {
            for i in lb_sl(es, q)..lb_sl(es, q) + lb_sl_n(es, q) {
                let s = es.slices[i];
                es.rect_out.push(q.ax + s.x - es.doc_sx); es.rect_out.push(q.ay + s.y - es.doc_sy);
                es.rect_out.push(s.w); es.rect_out.push(s.h);
            }
        } else {
            var y = q.ay;
            var h = q.h;
            // A horizontal ruby annotation's inline border box is measured
            // from its own font and baseline, not its overflowing atomic
            // child. Keep the larger internal box for layout and paint.
            if !q.vertical_stack && !q.anon && q.st >= 0 &&
                s_kw(es, q.st, X_DISPLAY) == W_RUBY_TEXT && ruby_empty_atom(es, piece) >= 0 {
                let base = bx_b0(es, piece);
                if base >= 0.0 {
                    let face = style_face(es, q.st);
                    let size = s_fs(es, q.st);
                    let up = face_asc(es, face, size);
                    let down = face_desc(es, face, size);
                    y += base - up - lb_bt(es, q) - lb_pt(es, q);
                    h = up + down + lb_bt(es, q) + lb_pt(es, q) + lb_bb(es, q) + lb_pb(es, q);
                }
            }
            es.rect_out.push(q.ax - es.doc_sx); es.rect_out.push(y - es.doc_sy);
            es.rect_out.push(q.w); es.rect_out.push(h);
        }
        rects_out(es, piece, mark);
        piece = bx_part(es, piece);
    }
}
fn node_rect(es: Es&, n: i64) -> Rect {
    layout_update(es);
    return placed_rect_opt(es, n, false);
}
fn node_rect_opt(es: Es&, n: i64, stroke: bool) -> Rect {
    layout_update(es);
    return placed_rect_opt(es, n, stroke);
}
fn placed_rect(es: Es&, n: i64) -> Rect { return placed_rect_opt(es, n, false); }
fn placed_rect_opt(es: Es&, n: i64, stroke: bool) -> Rect {
    let mark = es.rect_out.len;
    placed_rects_opt(es, n, stroke);
    var r = Rect { x: 0.0, y: 0.0, w: 0.0, h: 0.0 };
    var i = mark;
    while i + 3 < es.rect_out.len {
        let x = es.rect_out[i];
        let y = es.rect_out[i + 1];
        let w = es.rect_out[i + 2];
        let h = es.rect_out[i + 3];
        // CSSOM View keeps empty fragments in getClientRects(), but only
        // returns the first one as the bounds if every fragment is empty.
        if i != mark && (w == 0.0 || h == 0.0) { i += 4; continue; }
        if i == mark || r.w == 0.0 || r.h == 0.0 { r = Rect { x: x, y: y, w: w, h: h }; }
        else {
            let x1 = max(r.x + r.w, x + w);
            let y1 = max(r.y + r.h, y + h);
            r.x = min(r.x, x);
            r.y = min(r.y, y);
            r.w = x1 - r.x;
            r.h = y1 - r.y;
        }
        i += 4;
    }
    es.rect_out.resize(mark);
    return r;
}
fn node_edges(es: Es&, n: i64) -> Edges {
    var e = Edges { bl: 0.0, bt: 0.0, br: 0.0, bb: 0.0, pl: 0.0, pt: 0.0, pr: 0.0, pb: 0.0, ml: 0.0, mt: 0.0, mr: 0.0, mb: 0.0 };
    let b = es.nodes[n].box;
    if b < 0 { return e; }
    let x = es.boxes[b];
    e.bl = lb_bl(es, x); e.bt = lb_bt(es, x); e.br = lb_br(es, x); e.bb = lb_bb(es, x);
    e.pl = lb_pl(es, x); e.pt = lb_pt(es, x); e.pr = lb_pr(es, x); e.pb = lb_pb(es, x);
    e.ml = lb_ml(es, x); e.mt = lb_mt(es, x); e.mr = lb_mr(es, x); e.mb = lb_mb(es, x);
    return e;
}
// From where to where a scroller with so much to spare goes.
fn scroll_span(room: f64, back: bool) -> f64, f64 { if room <= 0.0 { return 0.0, 0.0; } if back { return -room, 0.0; } return 0.0, room; }
// Does the viewport scroll to the left, as its body, or root element, reads?
fn doc_runs_left(es: Es&, r: i64) -> bool {
    var c = es.nodes[doc_element(es)].first;
    while c >= 0 {
        if es.nodes[c].name == A_BODY && es.nodes[c].style >= 0 { return s_kw(es, es.nodes[c].style, X_DIRECTION) == W_RTL; }
        c = es.nodes[c].next;
    }
    return is_rtl(es, r);
}
// Which ways a scroller's contents overflow before their start: where they
// run to the left (1), or up (2).
fn scrolls_back(es: Es&, b: i64, scroller: bool) -> i64 {
    let x = es.boxes[b];
    let rtl = is_rtl(es, b);
    if x.vertical_stack || x.kind == BX_GRID {
        var back = if rtl { 1 } else { 0 };
        if x.vertical_stack {
            let axis = writing_axis(s_kw(es, x.st, X_WRITING_MODE));
            back = (if axis < 0 { 1 } else { 0 }) | (if rtl != (axis == 2) { 2 } else { 0 });
        }
        let grid = if scroller && x.kind == BX_GRID { bx_grid(es, b) } else { -1 };
        if grid >= 0 {
            let g = es.ginfo[grid];
            if g.reverse_x { back = back ^ (if x.vertical_stack { 2 } else { 1 }); }
            if g.reverse_y { back = back ^ (if x.vertical_stack { 1 } else { 2 }); }
        }
        return back;
    }
    if x.kind != BX_FLEX { return if rtl { 1 } else { 0 }; }
    let row = flex_is_row(es, b);
    let dir = s_kw(es, x.st, X_FLEX_DIRECTION);
    let rev = dir == W_ROW_REVERSE || dir == W_COLUMN_REVERSE;
    let flip = flex_wraps_back(es, x.st);
    let across = if row { rev } else { flip };
    let down = if row { flip } else { rev };
    return (if across != rtl { 1 } else { 0 }) | (if down { 2 } else { 0 });
}
// Pixel snapping the leading edge and the full inner width separately
// can leave one pixel of positive scroll range in a right-to-left input.
fn field_span(room: f64, rtl: bool) -> f64, f64 {
    let start = if rtl { -floor(room) } else { 0.0 };
    return start, start + r0(room);
}
fn scroll_room(es: const Es&, b: i64) -> f64, f64 {
    let x = es.boxes[b];
    if x.ctl == CT_TEXT && field_axis(es, x) != 0 { return 0.0, max(0.0, lb_sh(es,x) - max(0.0,x.h - vedge(es,b))); }
    if x.ctl == CT_TEXT { return max(0.0,lb_sw(es,x) - max(0.0,x.w - hedge(es,b))), 0.0; }
    let area = x.ctl == CT_AREA;
    if !area && (!clips_content(es, b) || x.kind == BX_REPL) { return 0.0, 0.0; }
    let g = box_gutters(es, x);
    let dx = if area || scroll_axis(es, x.st, X_OVERFLOW_X) { max(0.0, lb_sw(es, x) - (x.w - lb_bl(es, x) - lb_br(es, x) - ((g.l + g.r) as f64))) } else { 0.0 };
    let dy = if area || scroll_axis(es, x.st, X_OVERFLOW_Y) { max(0.0, lb_sh(es, x) - (x.h - lb_bt(es, x) - lb_bb(es, x) - ((g.t + g.b) as f64))) } else { 0.0 };
    return dx, dy;
}
// The element standing for the viewport's scrolling: body in quirks mode.
fn scroll_node(es: Es&) -> i64 {
    let h = doc_element(es);
    if !es.quirks || h < 0 { return h; }
    var c = es.nodes[h].first;
    while c >= 0 {
        if es.nodes[c].name == A_BODY {
            let hs = es.nodes[h].style;
            let bs = es.nodes[c].style;
            if hs >= 0 && bs >= 0 {
                let hox = s_kw(es, hs, X_OVERFLOW_X);
                let hoy = s_kw(es, hs, X_OVERFLOW_Y);
                let box_ = s_kw(es, bs, X_OVERFLOW_X);
                let boy = s_kw(es, bs, X_OVERFLOW_Y);
                let h_scroll = (hox != W_VISIBLE && hox != W_CLIP) || (hoy != W_VISIBLE && hoy != W_CLIP);
                let b_scroll = (box_ != W_VISIBLE && box_ != W_CLIP) || (boy != W_VISIBLE && boy != W_CLIP);
                if h_scroll && b_scroll { return -1; }
            }
            return c;
        }
        c = es.nodes[c].next;
    }
    return -1;
}
// The scroll position of a reader within a laid-out document. Keep DOM
// indices, never box or style indices: both arenas can be rebuilt on a
// mutation or a switch to an iframe. The indices are weak during GC.
fn scroll_origin(es: const Es&, n: i64, root: i64) -> f64, f64 {
    if n == es.doc { return es.doc_sx + es.icb.x, es.doc_sy + es.icb.y; }
    let b = es.boxes[root];
    return b.ax + lb_bl(es, b), b.ay + lb_bt(es, b);
}
fn anchor_padding(es: Es&, st: i64, axis: i64, size: f64) -> f64 {
    let val, which = if axis < 0 { kept_of(es, st, "scroll-padding-right", "scroll-padding-block-start", "scroll-padding", false) }
        else if axis > 0 { kept_of(es, st, "scroll-padding-left", "scroll-padding-block-start", "scroll-padding", false) }
        else { kept_of(es, st, "scroll-padding-top", "scroll-padding-block-start", "scroll-padding", false) };
    if val < 0 { return 0.0; }
    let x = es.strs[val];
    let mark = es.vt.len;
    css_tokens(es, x.start, x.start + x.len);
    let count = es.vt.len - mark;
    var px = 0.0;
    if count > 0 {
        let i = if which != 2 || count == 1 || axis == 0 { 0 } else if axis > 0 && count == 4 { 3 } else { 1 };
        let t = es.vt[mark + i];
        es.cx_st = st; es.cx_lh = st; es.cx_node = es.styles[st].node;
        if t.t == VT_DIM || t.t == VT_FUNC { px = css_calc_tok(es, t, fs_for(es, st), size); }
    }
    es.vt.resize(mark);
    return max(0.0, px);
}
fn anchor_excluded(es: Es&, b: i64) -> bool {
    let x = es.boxes[b];
    if x.anon || x.kind == BX_TEXT || x.st < 0 { return false; }
    let pos = s_kw(es, x.st, X_POSITION);
    if pos == W_FIXED || pos == W_STICKY { return true; }
    if es.styles[x.st].vars >= 0 {
        let val, _which = kept_of(es, x.st, "overflow-anchor", "", "", false);
        if val >= 0 && str_eq_ascii(es, val, "none") { return true; }
    }
    return false;
}
// Avoid scanning the entire paragraph for every candidate text node.
// Only a long inline context needs the index. Keep a range and check
// f.box within it, because bidi reordering can split a run.
fn anchor_fragments(es: Es&, b: i64, root: i64) -> i64, i64 {
    let a: i64 = es.boxes[root].f0;
    let end = a + es.boxes[root].fn_;
    if end - a < 64 { return a, end; }
    if es.anchor_frags.len == 0 {
        es.anchor_frags.resize(es.boxes.len, 0);
        for i in es.frags.len {
            let f = es.frags[i];
            if f.k != 1 || f.box < 0 { continue; }
            let old = es.anchor_frags[f.box];
            let first = if old != 0 { old >> 32 } else { i };
            es.anchor_frags[f.box] = (first << 32) | (i + 1);
        }
    }
    let span = es.anchor_frags[b];
    return max(a, span >> 32), min(end, span & 4294967295);
}
fn anchor_bounds(es: Es&, b: i64) -> Rect {
    let x = es.boxes[b];
    if x.kind == BX_TEXT {
        let container = ifc_root(es, b);
        if container >= 0 {
            let r = es.boxes[container];
            var left = 1.0e12; var top = 1.0e12;
            var right = -1.0e12; var bottom = -1.0e12;
            let start, end = anchor_fragments(es,b,container);
            for i in start..end {
                let f = es.frags[i];
                if f.box != b || f.k != 1 { continue; }
                left = min(left, f.x); top = min(top, f.y);
                right = max(right, f.x + f.w); bottom = max(bottom, f.y + f.h);
            }
            if bottom > top { return Rect { x:r.ax + left, y:r.ay + top, w:right-left, h:bottom-top }; }
        }
    }
    return Rect { x:x.ax, y:x.ay, w:x.w, h:x.h };
}
// Prefer the first fully visible box. A partially visible container
// yields to a visible descendant, including a wrapped text run.
recursive fn anchor_pick(es: Es&, b: i64, view: Rect, clip: i64, depth: i64) -> i64 {
    if depth > 256 || anchor_excluded(es, b) { return -1; }
    let x = es.boxes[b];
    // An absolutely positioned subtree may have escaped this scroller.
    // It does not move with the scroller and cannot anchor its contents.
    if x.out >= 3 && clip >= 0 {
        var c: i64 = x.clip;
        while c >= 0 && c != clip { c = es.clips[c].in_; }
        if c < 0 { return -1; }
    }
    let r = anchor_bounds(es, b);
    let visible = r.w > 0.0 && r.h > 0.0 &&
        r.y < view.y + view.h && r.x < view.x + view.w &&
        r.y + r.h > view.y && r.x + r.w > view.x;
    let eligible = visible && x.node >= 0 && x.kind != BX_INLINE && (!x.anon || x.kind == BX_TEXT) &&
        es.nodes[x.node].box == b && s_kw(es, x.st, X_VISIBILITY) != W_HIDDEN;
    if eligible && r.y >= view.y && r.x >= view.x &&
        r.y + r.h <= view.y + view.h && r.x + r.w <= view.x + view.w { return b; }
    if !visible && !x.anon && x.st >= 0 && contained(es, x.st) & HOLD_PAINT != 0 { return -1; }
    var descend = !clips_content(es,b);
    if !descend && visible && x.kind != BX_REPL {
        let rx, ry = scroll_room(es,b);
        descend = rx <= 0.0 && ry <= 0.0;
    }
    if descend {
        var c: i64 = x.first;
        while c >= 0 {
            let v = anchor_pick(es,c,view,clip,depth+1);
            if v >= 0 { return v; }
            c = es.boxes[c].next;
        }
    }
    if eligible { return b; }
    return -1;
}
// Suppress adjustments when a change to the anchor or its ancestors
// themselves moved it. Use computed declarations, not the used height
// of an auto-sized ancestor, which can change on every insertion.
fn anchor_path(es: Es&, b: i64, root: i64) -> u64 {
    var hash: u64 = 14695981039346656037;
    var c = b;
    while c != root && c >= 0 {
        let x = es.boxes[c];
        if anchor_excluded(es, c) { return 0; }
        if !x.anon && x.kind != BX_TEXT && x.st >= 0 {
            hash = damage_mix(hash, x.node as! u64);
            // Changes to the individual transform properties suppress
            // scroll anchoring just like a change to the transform list.
            if es.styles[x.st].vars >= 0 {
                for name in [W_TRANSLATE, W_ROTATE, W_SCALE] {
                    let part = style_kept_value(es, x.st, name);
                    if part.k == CV_STR {
                        hash = damage_mix(hash, name as! u64);
                        hash = damage_mix(hash, str_hash(es, part.s));
                    }
                }
            }
            for p in X_MARGIN_TOP..X_LEFT + 3 {
                let prop = if p == X_LEFT + 1 { X_POSITION } else if p == X_LEFT + 2 { X_TRANSFORM } else { p };
                let v = sv(es, x.st, prop);
                hash = damage_mix(hash, v.k as! u64);
                hash = damage_mix(hash, f64_bits(v.a));
                hash = damage_mix(hash, f64_bits(v.b));
                if v.s >= 0 && (v.k == CV_STR || v.k == CV_CALC || v.k == CV_VAR || v.k == CV_SIZE) {
                    hash = damage_mix(hash, str_hash(es,v.s));
                } else { hash = damage_mix(hash, v.s as! u64); }
            }
        }
        c = x.parent;
    }
    if c != root { return 0; }
    return hash;
}
fn anchor_position(es: Es&, a: ScrollAnchor, root: i64, b: i64) -> f64 {
    let r = anchor_bounds(es,b);
    let x, y = scroll_origin(es,a.owner,root);
    let dx = if a.owner == es.doc { es.doc_sx } else { nd_sx(es,a.owner) };
    let dy = if a.owner == es.doc { es.doc_sy } else { nd_sy(es,a.owner) };
    if a.axis == 0 { return r.y - y + dy; }
    if a.axis > 0 { return r.x - x + dx; }
    // Vertical-rl anchors are measured from the right of the scrollport.
    // Resizing the viewport alone must not count as anchor movement.
    let port = es.boxes[root];
    let width = if a.owner == es.doc { es.icb.w } else { port.w - lb_bl(es, port) - lb_br(es, port) };
    return r.x + r.w - x - width + dx;
}
fn anchor_select(es: Es&, n: i64, root: i64, sx: f64, sy: f64) -> ScrollAnchor {
    let x = es.boxes[root];
    let doc = n == es.doc;
    let axis = if doc { document_axis(es,root) } else { writing_axis(s_kw(es,x.st,X_WRITING_MODE)) };
    var a = ScrollAnchor { doc:es.doc, owner:n, axis:axis, focus:es.focus, version:es.dom_ver, offset:if axis == 0 { sy } else { sx } };
    if a.offset == 0.0 || anchor_excluded(es,root) { return a; }
    let dx = if doc { es.doc_sx } else { nd_sx(es,n) };
    let dy = if doc { es.doc_sy } else { nd_sy(es,n) };
    let ox, oy = scroll_origin(es,n,root);
    let w = if doc { es.icb.w } else { x.w - lb_bl(es,x) - lb_br(es,x) };
    let h = if doc { es.icb.h } else { x.h - lb_bt(es,x) - lb_bb(es,x) };
    var view = Rect { x:ox + sx - dx, y:oy + sy - dy, w:w, h:h };
    let clip = if doc { -1 } else { x.iclip as i64 };
    let gap = anchor_padding(es,x.st,axis,if axis == 0 { h } else { w });
    if axis == 0 { view.y += gap; view.h -= gap; }
    else { if axis > 0 { view.x += gap; } view.w -= gap; }
    // Give visible editing targets priority within their own scroller.
    if es.focus >= 0 && sel_writable(es,es.focus) {
        let f: i64 = es.nodes[es.focus].box;
        if f >= 0 && f != root && anchor_path(es,f,root) != 0 {
            var c: i64 = es.boxes[f].parent;
            while c >= 0 && c != root && !clips_content(es,c) { c = es.boxes[c].parent; }
            let picked = if c == root { anchor_pick(es,f,view,clip,0) } else { -1 };
            if picked >= 0 {
                a.node = es.boxes[picked].node;
                a.pos = anchor_position(es,a,root,picked);
                a.path = anchor_path(es,picked,root);
                return a;
            }
        }
    }
    var c: i64 = x.first;
    while c >= 0 {
        let b = anchor_pick(es,c,view,clip,0);
        if b >= 0 {
            a.node = es.boxes[b].node;
            a.pos = anchor_position(es,a,root,b);
            a.path = anchor_path(es,b,root);
            break;
        }
        c = es.boxes[c].next;
    }
    return a;
}
fn anchor_watch(es: Es&, n: i64, sx: f64, sy: f64) {
    if es.print || es.root_box < 0 || es.realms[es.shown].layout_off { return; }
    let root = if n == es.doc { es.root_box } else { es.nodes[n].box as i64 };
    if root < 0 { return; }
    let a = anchor_select(es,n,root,sx,sy);
    for i in es.anchors.len {
        if es.anchors[i].owner != n { continue; }
        if a.offset != 0.0 { es.anchors[i] = a; }
        else { es.anchors[i] = es.anchors[es.anchors.len-1]; es.anchors.pop(); }
        return;
    }
    if a.offset != 0.0 { es.anchors.push(a); }
}
// Inspect the old box tree against the new styles while both are
// available. An existing box entering or leaving normal flow suppresses
// the adjustment for the scrollers containing it. Insertion does not.
fn anchor_check_flow(es: Es&) {
    var changed = false;
    for i in es.anchors.len {
        let a = es.anchors[i];
        if a.doc == es.doc && a.version != es.dom_ver { changed = true; break; }
    }
    if !changed || es.root_box < 0 || es.boxes[es.root_box].node != doc_element(es) { return; }
    for i in es.boxes.len {
        let x = es.boxes[i];
        if x.anon || x.node < 0 || x.node == es.doc || es.nodes[x.node].box != i { continue; }
        let st: i64 = es.nodes[x.node].style;
        if st < 0 { continue; }
        let pos = s_kw(es,st,X_POSITION);
        if (pos == W_FIXED || pos == W_ABSOLUTE) == (x.out >= 3) || s_kw(es,st,X_DISPLAY) == W_NONE { continue; }
        for j in es.anchors.len {
            if es.anchors[j].doc != es.doc { continue; }
            let n = es.anchors[j].owner;
            var c: i64 = x.parent;
            while c >= 0 {
                if n == es.doc || es.boxes[c].node == n { es.anchors[j].suppressed = true; break; }
                c = es.boxes[c].parent;
            }
        }
    }
}
// The final layout may already have clamped the offset. Apply the shift
// to the pre-layout value and clamp once against the new scrollable range.
fn anchor_adjust(es: Es&) -> bool {
    if es.print { return false; }
    var moved = false;
    var end = 0;
    for i in es.anchors.len {
        var a = es.anchors[i];
        if a.doc == es.doc {
            let n = a.owner;
            let doc = n == es.doc;
            let root = if doc { es.root_box } else { es.nodes[n].box as i64 };
            if root < 0 || es.root_box < 0 { continue; }
            var sx = if doc { es.doc_sx } else { nd_sx(es,n) };
            var sy = if doc { es.doc_sy } else { nd_sy(es,n) };
            let b = if a.node >= 0 { es.nodes[a.node].box as i64 } else { -1 };
            let previous = if a.pending { a.reported } else { a.offset };
            if b >= 0 && !a.suppressed && a.offset != 0.0 && a.focus == es.focus && a.path != 0 && !anchor_excluded(es,root) && anchor_path(es,b,root) == a.path {
                let pos = anchor_position(es,a,root,b);
                let delta = floor(pos + 0.5) - floor(a.pos + 0.5);
                if delta != 0.0 {
                    let goal = a.offset + delta;
                    if scroll_offset(es,n,if a.axis == 0 { sx } else { goal },if a.axis == 0 { goal } else { sy },false) {
                        moved = true;
                        sx = if doc { es.doc_sx } else { nd_sx(es,n) };
                        sy = if doc { es.doc_sy } else { nd_sy(es,n) };
                    }
                }
                a.offset = if a.axis == 0 { sy } else { sx };
                a.pos = pos;
            } else {
                a = anchor_select(es,n,root,sx,sy);
            }
            // Coalesce intermediate layouts. Revealing and hiding the
            // same block within a scroll handler must not retrigger it.
            a.version = es.dom_ver;
            a.reported = previous;
            a.pending = a.offset != previous;
            if a.offset == 0.0 && !a.pending { continue; }
        }
        es.anchors[end] = a;
        end += 1;
    }
    es.anchors.resize(end);
    return moved;
}
fn scroll_set(es: Es&, n: i64, x: f64, y: f64) -> bool {
    layout_update(es);
    if es.has_scroll_start && n >= 0 { let ext = nd_ext_at(es, if n == scroll_node(es) { es.doc } else { n }); es.node_ext[ext].scrolled = true; }
    return scroll_offset(es,n,x,y,true);
}
fn scroll_offset(es: Es&, n: i64, x: f64, y: f64, explicit: bool) -> bool {
    if n < 0 { return false; }
    if n == es.doc || n == scroll_node(es) {
        let x0, x1 = scroll_span(es.doc_w - es.icb.w, es.doc_back);
        let y0, y1 = scroll_span(es.doc_h - es.icb.h, es.doc_up);
        let nx = max(x0, min(x, x1));
        let ny = max(y0, min(y, y1));
        if nx == es.doc_sx && ny == es.doc_sy { return false; }
        es.scroll_seq += 1;
        es.raster_ver = -1;
        if explicit { anchor_watch(es,es.doc,nx,ny); }
        es.doc_sx = nx;
        es.doc_sy = ny;
        if explicit && !reposition_scroll(es, true) { es.layout_ver = -1; }
        return true;
    }
    let b = es.nodes[n].box;
    if b < 0 { return false; }
    let rx, ry = scroll_room(es, b);
    let back = es.boxes[b].back;
    var x0, x1 = scroll_span(rx, (back & 1) != 0);
    var y0, y1 = scroll_span(ry, (back & 2) != 0);
    if es.boxes[b].ctl == CT_TEXT {
        if field_axis(es, es.boxes[b]) != 0 {
            let lo, hi = field_span(ry, (back & 2) != 0);
            y0 = lo; y1 = hi;
        } else {
            let lo, hi = field_span(rx, (back & 1) != 0);
            x0 = lo; x1 = hi;
        }
    }
    let nx = max(x0, min(x, x1));
    let ny = max(y0, min(y, y1));
    if nx == nd_sx(es, n) && ny == nd_sy(es, n) { return false; }
    es.scroll_seq += 1;
    es.raster_ver = -1;
    if es.boxes[b].ctl == CT_AREA || es.boxes[b].ctl == CT_TEXT {
        nd_set_sx(es,n,nx); nd_set_sy(es,n,ny);
        return true;
    }
    if explicit { anchor_watch(es,n,nx,ny); }
    nd_set_sx(es, n, nx);
    nd_set_sy(es, n, ny);
    let ext = es.boxes[b].ext;
    if explicit && ((ext >= 0 && es.b_ext[ext].overflow_line) || !reposition_scroll(es, false)) { es.layout_ver = -1; }
    return true;
}
fn rect_array(es: Es&, x: f64, y: f64, w: f64, h: f64) -> Val {
    let o = array_new(es);
    el_push(es, o, v_num(x)); el_push(es, o, v_num(y)); el_push(es, o, v_num(w)); el_push(es, o, v_num(h));
    return v_obj(o);
}
// Sizes come in 64ths of a pixel.
fn snap(v: f64) -> f64 { return floor(v * 64.0 + 0.5) / 64.0; }
// Rects pushed to es.rect_out since mark, as an array of arrays.
fn rects_array(es: Es&, mark: i64) -> Val {
    let o = array_new(es);
    var i = mark;
    while i + 3 < es.rect_out.len {
        let r = rect_array(es, es.rect_out[i], es.rect_out[i + 1], es.rect_out[i + 2], es.rect_out[i + 3]);
        el_push(es, o, r);
        i += 4;
    }
    es.rect_out.resize(mark);
    return v_obj(o);
}
// Rects of characters lo..hi of a text node.
fn text_rects(es: Es&, n: i64, lo: i64, hi: i64) {
    layout_update(es);
    var b: i64 = es.nodes[n].box;
    if b < 0 { svg_text_rects(es, n, lo, hi); return; }
    if lo >= 0 && hi >= lo && (es.boxes[b].ctl == CT_TEXT || es.boxes[b].ctl == CT_AREA) {
        control_position(es, b, 0.0, 0.0, lo, hi);
        return;
    }
    while b >= 0 && es.boxes[b].kind == BX_TEXT {
        box_text_rects(es, b, lo, hi);
        b = bx_part(es, b);
    }
}
fn box_text_rects(es: Es&, b: i64, lo: i64, hi: i64) {
    let x = es.boxes[b];
    let root = ifc_root(es, b);
    if root < 0 { return; }
    let r = es.boxes[root];
    let face = style_face(es, x.st);
    let fs = s_fs(es, x.st);
    let sp = s_len(es, x.st, X_LETTER_SPACING, 0.0);
    let mark = es.rect_out.len;
    var base = -1.0e9;
    var after_br: i64 = -1;
    var reversed = false;
    for i in r.f0..r.f0 + r.fn_ {
        let f = es.frags[i];
        if f.box != b { continue; }
        if f.k == 3 {
            if lo == hi {
                if f.d0 == lo && es.rect_out.len == mark {
                    es.rect_out.push(x.ax + f.x - es.doc_sx);
                    es.rect_out.push(x.ay + f.y - es.doc_sy);
                    es.rect_out.push(0.0);
                    es.rect_out.push(f.h);
                    base = f.base;
                } else if f.d0 + f.dn == lo {
                    after_br = i;
                }
            }
            continue;
        }
        if f.k != 1 || f.d0 + f.dn < lo || f.d0 > hi { continue; }
        if (f.d0 + f.dn == lo || f.d0 == hi) && lo != hi { continue; }
        var a = max(0, min(f.n as i64, lo - (f.d0 as i64)));
        var z = max(a, min(f.n as i64, hi - (f.d0 as i64)));
        // A generated hyphen string belongs to the single selected U+00AD.
        if f.dn == 1 && f.n > 1 {
            if lo > f.d0 { a = f.n; }
            if hi > f.d0 { z = f.n; }
        }
        // Include the complete character even for a collapsed DOM range
        // between its two code units. Reversed runs store visual order.
        if inside_pair(es, f.s, if f.rev { f.n - a } else { a }, f.n) { a -= 1; }
        if inside_pair(es, f.s, if f.rev { f.n - z } else { z }, f.n) { z += 1; }
        let orient = if x.vertical_stack { run_orientation(es, x.st) } else { -1 };
        var xa = line_prefix(es, orient, face, fs, sp, f.s, a, f.n);
        var xz = line_prefix(es, orient, face, fs, sp, f.s, z, f.n);
        let extent = if x.vertical_stack { f.h } else { f.w };
        if f.rev {
            xa = extent - line_width(es, orient, face, fs, sp, f.s + f.n - a, a);
            xz = extent - line_width(es, orient, face, fs, sp, f.s + f.n - z, z);
        }
        if a == f.n && f.dn >= f.n { xa = if f.rev { 0.0 } else { extent }; }
        if z == f.n && f.dn >= f.n { xz = if f.rev { 0.0 } else { extent }; }
        if x.vertical_stack && s_kw(es, x.st, X_WRITING_MODE) == W_SIDEWAYS_LR {
            xa = extent - xa; xz = extent - xz;
        }
        if xz < xa { let t = xa; xa = xz; xz = t; }
        let w = max(0.0, xz - xa);
        let fx = x.ax + f.x - es.doc_sx;
        let fy = x.ay + f.y - es.doc_sy;
        if es.rect_out.len > mark && abs_f(base - f.base) < 0.001 && reversed == f.rev {
            let o = es.rect_out.len - 4;
            if x.vertical_stack {
                let far = max(es.rect_out[o + 1] + es.rect_out[o + 3], fy + xz);
                es.rect_out[o + 1] = min(es.rect_out[o + 1], fy + xa);
                es.rect_out[o + 3] = far - es.rect_out[o + 1];
            }
            else { es.rect_out[o + 2] = fx + xz - es.rect_out[o]; }
        } else if !(lo == hi && es.rect_out.len > mark && abs_f(base - f.base) >= 0.001) {
            if x.vertical_stack { es.rect_out.push(fx); es.rect_out.push(fy + xa); es.rect_out.push(f.w); es.rect_out.push(w); }
            else { es.rect_out.push(fx + xa); es.rect_out.push(fy); es.rect_out.push(w); es.rect_out.push(f.h); }
        }
        base = f.base;
        reversed = f.rev;
    }
    if lo == hi && es.rect_out.len == mark && after_br >= 0 {
        let f = es.frags[after_br];
        var found = false;
        if after_br + 1 < r.f0 + r.fn_ {
            let f2 = es.frags[after_br + 1];
            if f2.y > f.y || abs_f(f2.base - f.base) >= 0.001 {
                let b2 = es.boxes[f2.box];
                es.rect_out.push(b2.ax + f2.x - es.doc_sx);
                es.rect_out.push(b2.ay + f2.y - es.doc_sy);
                es.rect_out.push(0.0);
                es.rect_out.push(f2.h);
                found = true;
            }
        }
        if !found {
            es.rect_out.push(r.ax + lb_bl(es, r) + lb_pl(es, r) - es.doc_sx);
            es.rect_out.push(x.ay + f.y + f.h - es.doc_sy);
            es.rect_out.push(0.0);
            es.rect_out.push(f.h);
        }
    }
    rects_out(es, b, mark);
}

// Where in n units of es.ltext, from lo, x falls between two.
fn caret_in(es: Es&, st: i64, lo: i64, n: i64, x: f64) -> i64 {
    let face = style_face(es, st);
    let fs = s_fs(es, st);
    let sp = s_len(es, st, X_LETTER_SPACING, 0.0);
    let orient = run_orientation(es, st);
    // A long unwrapped input or text node can contain thousands of
    // characters. Locate the nearest boundary without measuring every
    // prefix. Negative spacing can put the boundaries out of order.
    if n > 24 && sp >= 0.0 {
        var a: i64 = 0;
        var z = n;
        var before = 0.0;
        var after = line_prefix(es,orient,face,fs,sp,lo,n,n);
        while z > a+1 {
            var mid = (a+z)/2;
            if inside_pair(es, lo, mid, n) {
                if mid + 1 < z { mid += 1; }
                else { break; }
            }
            let edge = line_prefix(es,orient,face,fs,sp,lo,mid,n);
            if edge <= x { a = mid; before = edge; }
            else { z = mid; after = edge; }
        }
        return if x <= (before+after)/2.0 { a } else { z };
    }
    var was = 0.0;
    var prev: i64 = 0;
    for i in n {
        if inside_pair(es, lo, i + 1, n) { continue; }
        let now = line_prefix(es, orient, face, fs, sp, lo, i + 1, n);
        if x <= (was + now) / 2.0 { return prev; }
        was = now;
        prev = i + 1;
    }
    return n;
}
fn caret_at(es: Es&, vx: f64, vy: f64, root: i64) -> i64, i64 {
    layout_update(es);
    let rb = es.nodes[root].box;
    if rb >= 0 && (es.boxes[rb].ctl == CT_TEXT || es.boxes[rb].ctl == CT_AREA) {
        let q = es.boxes[rb];
        let x, y, ok = tf_in(es, lb_tf(es, q), vx + es.doc_sx, vy + es.doc_sy);
        if !ok { return -1, 0; }
        let out = control_position(es, rb, x, y, -1, -1);
        return root, out;
    }
    var best_y = 1.0e9;
    var best_x = 1.0e9;
    var best: i64 = -1;
    var into = 0.0;
    var best_box: i64 = -1;
    for r in es.boxes.len {
        let first = es.boxes[r].f0;
        // The pieces of a text box follow each other: look at it once.
        var b: i64 = -1;
        var usable = false;
        var x = 0.0; var y = 0.0;
        for i in first..first + es.boxes[r].fn_ {
            let f = es.frags[i];
            if f.k != 1 || f.box < 0 { continue; }
            if f.box != b {
                b = f.box;
                let q = es.boxes[b];
                usable = q.kind == BX_TEXT && q.node >= 0 && ifc_root(es, b) == r;
                if usable {
                    var p: i64 = q.node;
                    while p >= 0 && p != root { let up = es.nodes[p].parent; if up < 0 { p = nd_host(es, p); } else { p = up; } }
                    usable = p >= 0;
                }
                if usable {
                    let tx, ty, ok = tf_in(es, lb_tf(es, q), vx + es.doc_sx, vy + es.doc_sy);
                    x = tx; y = ty; usable = ok;
                }
            }
            if !usable { continue; }
            let q = es.boxes[b];
            let x0 = q.ax + f.x;
            let y0 = q.ay + f.y;
            let dy = max(0.0, max(y0 - y, y - (y0 + f.h)));
            let dx = max(0.0, max(x0 - x, x - (x0 + f.w)));
            let line = if q.vertical_stack { dx } else { dy };
            let along = if q.vertical_stack { dy } else { dx };
            if line < best_y || line == best_y && (along < best_x || along == best_x && b < best_box) {
                best_y = line; best_x = along; best = i; best_box = b;
                into = if q.vertical_stack { y - y0 } else { x - x0 };
            }
        }
    }
    if best < 0 { return -1, 0; }
    let f = es.frags[best];
    let q = es.boxes[f.box];
    var at: i64 = 0;
    if q.vertical_stack && s_kw(es, q.st, X_WRITING_MODE) == W_SIDEWAYS_LR { into = f.h - into; }
    if f.n == 1 {
        let half = (if q.vertical_stack { f.h } else { f.w }) * 0.5;
        at = if (into > half) != f.rev { 1 } else { 0 };
    }
    else if f.rev { at = f.n - caret_in(es, q.st, f.s, f.n, into); } else { at = caret_in(es, q.st, f.s, f.n, into); }
    return q.node, f.d0 + min(at, f.dn);
}
// Build the same transient run for painting, measuring and locating a
// caret. Joining may change glyphs but preserves UTF-16 value offsets.
fn control_text(es: Es&, st: i64, v: i64, mask: bool) -> i64 {
    let z = es.strs[v];
    let start = es.ltext.len;
    var join = false;
    for i in z.len {
        let c = if mask { 0x2022 as u16 } else { es.units[z.start+i] };
        if c >= 0x620 && c < 0x6E0 { join = true; }
        es.ltext.push(c);
    }
    if join { arab_join(es,style_face(es,st),start,z.len); }
    return start;
}
fn control_baseline(es: Es&, q: const LBox&, axis: i64) -> f64 {
    if axis == 0 { return q.ay + lb_b0(es, q); }
    let f = style_face(es, q.st);
    let fs = s_fs(es, q.st);
    let rise = (face_asc(es, f, fs) - face_desc(es, f, fs)) / 2.0;
    let left = lb_bl(es, q) + lb_pl(es, q);
    let right = lb_br(es, q) + lb_pr(es, q);
    return q.ax + (left + q.w - right) / 2.0 + (if axis == 2 { rise } else { -rise });
}
fn field_axis(es: Es&, q: const LBox&) -> i64 {
    if q.ctl == CT_BUTTON { return writing_axis(s_kw(es, q.st, X_WRITING_MODE)); }
    if q.ctl != CT_TEXT { return 0; }
    let axis = writing_axis(s_kw(es, q.st, X_WRITING_MODE));
    return if axis != 0 && date_kind(es, q.node) > 0 { 0 } else { axis };
}
// Keep the line in increasing coordinates for bidi, caret and selection.
// In sideways-lr the coordinate is the negative of the physical y.
fn field_origin(es: const Es&, q: const LBox&, axis: i64) -> f64 {
    if axis == 2 { return nd_sy(es, q.node) - q.ay - q.h + lb_bb(es, q) + lb_pb(es, q); }
    if axis != 0 { return q.ay + lb_bt(es, q) + lb_pt(es, q) - nd_sy(es, q.node); }
    return q.ax + lb_bl(es, q) + lb_pl(es, q) - nd_sx(es, q.node);
}
// Textarea rows bypass inline layout. Share the extra leading between
// paint, scroll extents and caret hit tests. An over mark can occupy the
// previous row's trailing leading, except at the top of the editor.
fn area_emphasis(es: Es&, q: const LBox&, lh: f64) -> f64, f64, f64 {
    let st = q.st;
    if !es.has_emphasis || q.ctl != CT_AREA || !has_emphasis_mark(es, st, false) { return 0.0, 0.0, 0.0; }
    let fs = s_fs(es, st);
    let face = style_face(es, st);
    let asc = face_asc(es, face, fs);
    let baseline = asc + floor((lh - asc - face_desc(es, face, fs)) * 0.5);
    let top = baseline - fs * es.faces[face].em;
    if emphasis_below_or_left(es, st, false) {
        return 0.0, 0.0, max(0.0, floor(top + 1.5 * fs - lh + 0.5));
    }
    return max(0.0, floor(0.5 * fs - top + 0.5)), max(0.0, floor(1.5 * fs - lh + 0.5)), 0.0;
}
// Hit tests, caret positions and ranges share wrapping, alignment and
// password masking. A negative start requests a hit test.
fn control_position(es: Es&, b: i64, x: f64, y: f64, offset: i64, limit: i64) -> i64 {
    let q = es.boxes[b];
    let v = control_value(es, q.node);
    let z = es.strs[v];
    let single = q.ctl == CT_TEXT;
    let start = control_text(es,q.st,v,single && input_type_is(es,q.node,"password"));
    let st = q.st;
    let face = style_face(es, st);
    let fs = s_fs(es, st);
    let spacing = s_len(es, st, X_LETTER_SPACING, 0.0);
    let axis = field_axis(es, q);
    let left = field_origin(es, q, axis);
    let w = if axis == 0 { q.w - hedge(es, b) } else { q.h - vedge(es, b) };
    let pointer = if axis == 0 { x } else if axis == 2 { -y } else { y };
    let wrap = area_wrap(es,q,w);
    let lh = line_height(es, st);
    let first, more, below = area_emphasis(es, q, lh);
    let h = face_asc(es, face, fs) + face_desc(es, face, fs);
    let mark = es.rect_out.len;
    var top = q.ay + lb_bt(es, q) + lb_pt(es, q) - nd_sy(es, q.node);
    var s: i64 = 0;
    var out = offset;
    var para = ControlParagraph {};
    var row_at = if single { -1 } else { area_rows(es,st,start,z.len,wrap) };
    while s <= z.len {
        var e = z.len;
        var next = e + 1;
        if !single {
            let last, following = area_line(es, st, start, s, z.len, wrap, row_at);
            if row_at >= 0 { row_at += 1; }
            e = last;
            next = following;
        }
        if e > s { top += if s == 0 { first } else { more }; }
        let bottom = top + lh + (if e > s { below } else { 0.0 });
        let hit = offset < 0;
        let here = if hit { next > z.len || y < bottom }
            else { offset < next && (limit > s || limit == offset && offset >= s) };
        if here {
            let lo = start + s;
            let n = e - s;
            let rtl, _width, shift, gaps = control_line_position(es,st,lo,n,w,!single && e == next,start,z.len,para);
            let at = left + shift;
            if hit {
                let i = control_hit(es,st,lo,n,pointer-at,gaps);
                out = s + i;
                if es.bd_v.len > 0 {
                    // At a boundary between opposite runs the same x
                    // describes two offsets. Prefer the side running in
                    // the paragraph direction, including the outer edges.
                    if i > 0 && (es.bd_k[i-1]%2 == 1) == rtl {
                        out = s + es.bd_v[i-1] + (if rtl { 0 } else { 1 });
                    } else if i < n && (es.bd_k[i]%2 == 1) == rtl {
                        out = s + es.bd_v[i] + (if rtl { 1 } else { 0 });
                    } else if i == 0 || i == n {
                        out = if (i == 0) == rtl { e } else { s };
                    } else {
                        out = s + es.bd_v[i] + (if rtl { 0 } else { 1 });
                    }
                }
                break;
            }
            let row = if single { q.ay + lb_b0(es, q) - face_asc(es, face, fs) }
                else { top + floor((lh - h) / 2.0) };
            var a = min(n,max(0,offset-s));
            var z1 = min(n,limit-s);
            if es.bd_v.len > 0 {
                if offset == limit {
                    let k = min(n-1,a);
                    for i in n {
                        if es.bd_v[i] == k {
                            a = if (es.bd_k[i]%2 == 1) != (a == n) { i+1 } else { i };
                            break;
                        }
                    }
                } else {
                    var first = n; var last: i64 = 0;
                    for i in n {
                        if es.bd_v[i] >= a && es.bd_v[i] < z1 { first = min(first,i); last = i+1; }
                    }
                    a = first; z1 = last;
                }
            }
            let x0 = text_upto(es,face,fs,spacing,lo,a,n) + control_extra(es,gaps,lo,a);
            let x1 = if limit == offset { x0 } else { text_upto(es,face,fs,spacing,lo,z1,n) + control_extra(es,gaps,lo,z1) };
            let extent = max(0.0, x1 - x0);
            if axis != 0 {
                let base = control_baseline(es, q, axis);
                es.rect_out.push(base - (if axis == 2 { face_asc(es, face, fs) } else { face_desc(es, face, fs) }) - es.doc_sx);
                es.rect_out.push((if axis == 2 { -at - x1 } else { at + x0 }) - es.doc_sy);
                es.rect_out.push(h);
                es.rect_out.push(extent);
            } else {
                es.rect_out.push(at + x0 - es.doc_sx);
                es.rect_out.push(row - es.doc_sy);
                es.rect_out.push(extent);
                es.rect_out.push(h);
            }
            if limit <= next { break; }
        }
        if next <= s { break; }
        top = bottom;
        s = next;
    }
    if es.rect_out.len > mark { rects_out(es, b, mark); }
    es.ltext.resize(start);
    return out;
}
// Scroll geometry, painting, caret positions and hit tests all use the
// same line boundaries. A negative width permits only hard line breaks.
// Shared scratch levels hold one paragraph at a time during a walk
// over a control. Each row is reordered independently for display.
struct ControlParagraph { start: i64 = 0, end: i64 = -1, level: i64 = 0 }
// A justified row keeps its original logical offsets. Only visible spaces
// following the last tab can expand, even after bidi reordering.
struct ControlSpacing { first: i64 = 0, end: i64 = 0, add: f64 = 0.0 }
fn control_gap(es: const Es&, gaps: ControlSpacing, lo: i64, i: i64) -> bool {
    let c = es.ltext[lo+i];
    if c != 32 && c != 0xA0 { return false; }
    let logical = if es.bd_v.len > 0 { es.bd_v[i] } else { i };
    return logical >= gaps.first && logical < gaps.end;
}
fn control_extra(es: const Es&, gaps: ControlSpacing, lo: i64, pos: i64) -> f64 {
    if gaps.add == 0.0 { return 0.0; }
    var extra = 0.0;
    for i in pos { if control_gap(es,gaps,lo,i) { extra += gaps.add; } }
    return extra;
}
// Hit-test words with the ordinary shaped-text routine. A stretched
// space has a caret stop on either side of its new midpoint.
fn control_hit(es: Es&, st: i64, lo: i64, n: i64, x: f64, gaps: ControlSpacing) -> i64 {
    if gaps.add == 0.0 { return caret_in(es,st,lo,n,x); }
    let face = style_face(es,st);
    let fs = s_fs(es,st);
    let sp = s_len(es,st,X_LETTER_SPACING,0.0);
    var start: i64 = 0;
    var at = 0.0;
    for i in n {
        if !control_gap(es,gaps,lo,i) { continue; }
        let edge = at + text_width(es,face,fs,sp,lo+start,i-start);
        if x < edge { return start + caret_in(es,st,lo+start,i-start,x-at); }
        at = edge + text_width(es,face,fs,sp,lo+i,1) + gaps.add;
        if x < at { return if x <= (edge+at)/2.0 { i } else { i+1 }; }
        start = i+1;
    }
    return start + caret_in(es,st,lo+start,n-start,x-at);
}
// Align the visible part of the row while leaving hanging spaces in
// the bidi map. Painting, caret rectangles and point hits share the origin.
fn control_line_position(es: Es&, st: i64, lo: i64, n: i64, w: f64, soft: bool, base: i64, length: i64, para: ControlParagraph&) -> bool, f64, f64, ControlSpacing {
    let face = style_face(es,st);
    let fs = s_fs(es,st);
    let sp = s_len(es,st,X_LETTER_SPACING,0.0);
    var end = n;
    if soft && s_kw(es,st,X_WHITE_SPACE) != W_BREAK_SPACES {
        while end > 0 && es.ltext[lo+end-1] == 32 { end -= 1; }
    }
    let hanging = if end < n { text_width(es,face,fs,sp,lo+end,n-end) } else { 0.0 };
    let direction = s_kw(es,st,X_DIRECTION) == W_RTL;
    let plain = s_kw(es,st,X_UNICODE_BIDI) == W_PLAINTEXT;
    var rtl = false;
    if n > 0 && (soft || para.end > lo || lo > base) && s_kw(es,st,X_WHITE_SPACE) == W_BREAK_SPACES {
        if para.end <= lo {
            para.start = lo;
            while para.start > base && es.ltext[para.start-1] != 10 { para.start -= 1; }
            para.end = lo + n;
            while para.end < base + length && es.ltext[para.end] != 10 { para.end += 1; }
            para.level = text_levels(es,para.start,para.end-para.start,direction,plain);
        }
        rtl = bidi_row(es,lo,n,lo-para.start,para.level,false);
    } else { rtl = bidi_text(es,lo,n,direction,plain); }
    let width = text_width(es,face,fs,sp,lo,n);
    let room = w - width + hanging;
    var al = text_alignment(es,st);
    if !soft {
        let last = last_alignment(es,st);
        if last != W_AUTO { al = last; }
        else if al == W_JUSTIFY { al = W_START; }
    }
    var gaps = ControlSpacing { end: end };
    var shift = if rtl { -hanging } else { 0.0 };
    if al == W_JUSTIFY && room > 0.0 {
        for i in n {
            if es.ltext[lo+i] == 9 {
                let logical = if es.bd_v.len > 0 { es.bd_v[i] } else { i };
                gaps.first = max(gaps.first, logical + 1);
            }
        }
        var count: i64 = 0;
        for i in n { if control_gap(es,gaps,lo,i) { count += 1; } }
        if count > 0 {
            gaps.add = room / (count as f64);
            return rtl, width + room, shift, gaps;
        }
        al = justify_fallback(es,st,rtl);
    }
    if room < 0.0 {
        if rtl { shift += room; }
    } else if al == W_CENTER { shift += room / 2.0; }
    else if physical_alignment(al,rtl) == W_RIGHT { shift += room; }
    return rtl, width, shift, gaps;
}
fn area_wrap(es: Es&, q: const LBox&, w: f64) -> f64 {
    let ws = s_kw(es,q.st,X_WHITE_SPACE);
    if ws == W_NOWRAP || ws == W_PRE || ws == W_BREAKS_NOWRAP || ws == W_SPACES_NOWRAP { return -1.0; }
    return max(0.0, w);
}
// Single-line inputs expose their inner editor as the scrollport.
// Measure password glyphs exactly as painted, never the clear text.
fn field_layout(es: Es&, b: i64, clip: i64) {
    let q = es.boxes[b];
    let n: i64 = q.node;
    if date_kind(es,n) > 0 { nd_set_sx(es,n,0.0); return; }
    let st = q.st;
    let axis = writing_axis(s_kw(es, st, X_WRITING_MODE));
    let vertical = axis != 0;
    let w = if vertical { max(0.0, q.h - vedge(es,b)) } else { max(0.0, q.w - hedge(es,b)) };
    let x = q.ax + lb_bl(es,q);
    let y = q.ay + lb_bt(es,q);
    if vertical {
        let top = y + lb_pt(es,q);
        es.boxes[b].iclip = clip_with(es,clip,x,top,q.ax+q.w-lb_br(es,q),top+w) as i32;
    } else {
        let left = x + lb_pl(es,q);
        es.boxes[b].iclip = clip_with(es,clip,left,y,left+w,q.ay+q.h-lb_bb(es,q)) as i32;
    }
    let v = control_value(es,n);
    let z = es.strs[v];
    var sw = w;
    if z.len > 0 {
        let start = control_text(es,st,v,input_type_is(es,n,"password"));
        var advance = text_width(es,style_face(es,st),s_fs(es,st),s_len(es,st,X_LETTER_SPACING,0.0),start,z.len);
        es.ltext.resize(start);
        // The spinner and search cancel button take space in the inner
        // editor. The latter scales with the font until it reaches 21px.
        if input_type_is(es,n,"number") { advance += 15.0 * st_zoom(es,st); }
        else if input_type_is(es,n,"search") {
            let zoom = st_zoom(es,st);
            advance += zoom * (4.0 + min(21.0,max(5.0,r0(s_fs(es,st)/zoom*9.0/13.0))));
        }
        sw = max(w,advance);
    }
    let reverse = is_rtl(es, b) != (axis == 2);
    es.boxes[b].back = if !reverse { 0 } else if vertical { 2 } else { 1 };
    let lo, hi = field_span(sw-w,reverse);
    if vertical {
        bx_set_sh(es,b,sw);
        if nd_sy(es,n) < lo || nd_sy(es,n) > hi { nd_set_sy(es,n,max(lo,min(nd_sy(es,n),hi))); }
        if nd_sx(es,n) != 0.0 { nd_set_sx(es,n,0.0); }
    } else {
        bx_set_sw(es,b,sw);
        if nd_sx(es,n) < lo || nd_sx(es,n) > hi { nd_set_sx(es,n,max(lo,min(nd_sx(es,n),hi))); }
        if nd_sy(es,n) != 0.0 { nd_set_sy(es,n,0.0); }
    }
}
fn area_layout(es: Es&, b: i64) {
    let q = es.boxes[b];
    let n: i64 = q.node;
    let cw = max(0.0, q.w - lb_bl(es,q) - lb_br(es,q));
    let ch = max(0.0, q.h - lb_bt(es,q) - lb_bb(es,q));
    let wrap = area_wrap(es,q,q.w - hedge(es,b));
    let v = control_value(es,n);
    let z = es.strs[v];
    let lo = control_text(es,q.st,v,false);
    let lh = line_height(es,q.st);
    let first, more, below = area_emphasis(es, q, lh);
    let rtl = s_kw(es,q.st,X_DIRECTION) == W_RTL;
    let inset = if rtl { lb_pr(es,q) } else { lb_pl(es,q) };
    var sw = cw; var sh = lb_pt(es,q);
    var last_text = 0.0;
    var start: i64 = 0;
    var row_at = area_rows(es,q.st,lo,z.len,wrap);
    while start <= z.len {
        let end, next = area_line(es,q.st,lo,start,z.len,wrap,row_at);
        if row_at >= 0 { row_at += 1; }
        if wrap < 0.0 || s_kw(es,q.st,X_WHITE_SPACE) == W_BREAK_SPACES {
            let advance = text_width(es,style_face(es,q.st),s_fs(es,q.st),s_len(es,q.st,X_LETTER_SPACING,0.0),lo+start,end-start);
            sw = max(sw, floor(inset + advance + 0.5));
        }
        sh += lh;
        if end > start {
            sh += if start == 0 { first } else { more };
            last_text = sh;
            sh += below;
        }
        start = next;
    }
    // Text may extend below a short line box into the bottom padding.
    // The empty row after a final newline contributes only its line box.
    sh += lb_pb(es,q);
    if last_text > 0.0 {
        let face = style_face(es,q.st);
        let fs = s_fs(es,q.st);
        let h = face_asc(es,face,fs) + face_desc(es,face,fs);
        sh = max(sh,last_text + floor((h - lh) / 2.0));
    }
    es.ltext.resize(lo);
    bx_set_sw(es,b,sw); bx_set_sh(es,b,max(sh,ch));
    es.boxes[b].back = if rtl { 1 } else { 0 };
    let x0, x1 = scroll_span(sw-cw,rtl);
    if nd_sx(es,n) < x0 || nd_sx(es,n) > x1 { nd_set_sx(es,n,max(x0,min(nd_sx(es,n),x1))); }
    if nd_sy(es,n) > max(0.0,sh-ch) { nd_set_sy(es,n,max(0.0,sh-ch)); }
}
// A caret move may ask for the same wrapped lines during layout, hit
// testing, scrolling and paint. Keep one bounded list of row starts.
// Compare the shaped UTF-16 units, since string ids can be reclaimed.
fn area_rows(es: Es&, st: i64, lo: i64, n: i64, w: f64) -> i64 {
    if n < 256 || n > 65536 || w < 0.0 || s_kw(es,st,X_WHITE_SPACE) == W_BREAK_SPACES { return -1; }
    let face = style_face(es,st);
    let fs = s_fs(es,st);
    let sp = s_len(es,st,X_LETTER_SPACING,0.0);
    if es.area_text.len == n && es.area_width == w && es.area_font == face
        && es.area_gen == font_cache_gen && es.area_size == fs && es.area_spacing == sp {
        var same = true;
        for i in n {
            if es.area_text[i] != es.ltext[lo+i] { same = false; break; }
        }
        if same { return 0; }
    }
    es.area_width = w; es.area_font = face; es.area_gen = font_cache_gen;
    es.area_size = fs; es.area_spacing = sp;
    es.area_text.resize(n, 0);
    for i in n { es.area_text[i] = es.ltext[lo+i]; }
    es.area_breaks.clear();
    return 0;
}
fn area_line(es: Es&, st: i64, lo: i64, s: i64, n: i64, w: f64, row: i64) -> i64, i64 {
    if row >= 0 && row < es.area_breaks.len {
        let next = es.area_breaks[row] as i64;
        // Hard breaks skip a newline. Soft wraps resume at the end.
        let skip = next > n || es.ltext[lo+next-1] == 10;
        return if skip { next-1 } else { next }, next;
    }
    let end, next = measure_area_line(es,st,lo,s,n,w);
    if row >= 0 { es.area_breaks.push(next as i32); }
    return end, next;
}
// Find the longest fitting prefix without measuring every prefix of a
// long line. Then prefer the preceding word break, including a hanging space.
fn measure_area_line(es: Es&, st: i64, lo: i64, s: i64, n: i64, w: f64) -> i64, i64 {
    if s >= n { return n, n + 1; }
    let face = style_face(es, st);
    let fs = s_fs(es, st);
    let sp = s_len(es,st,X_LETTER_SPACING,0.0);
    var good = s;
    var e = s;
    while true {
        let stop = if w < 0.0 { n } else { min(n,s+max(8,(e-s)*2)) };
        while e < stop && es.ltext[lo+e] != 10 { e += 1; }
        if w >= 0.0 && e > s && text_width(es,face,fs,sp,lo+s,e-s) > w { break; }
        if e == n || es.ltext[lo+e] == 10 { return e,e+1; }
        good = e;
    }
    while good + 1 < e {
        let mid = (good + e) / 2;
        if text_width(es,face,fs,sp,lo+s,mid-s) > w { e = mid; }
        else { good = mid; }
    }
    // break-spaces allows a break after each space, without hanging
    // the rest of the run. Prefer an earlier opportunity to overflow.
    let split = s_kw(es,st,X_WHITE_SPACE) == W_BREAK_SPACES;
    var i = if split { good - 1 } else { good };
    while i >= s {
        if es.ltext[lo+i] == 32 {
            var next = i + 1;
            while !split && next < n && es.ltext[lo+next] == 32 { next += 1; }
            if next == n || es.ltext[lo+next] == 10 { return next,next+1; }
            return next,next;
        }
        i -= 1;
    }
    if split && s_kw(es,st,X_OVERFLOW_WRAP) == W_NORMAL && s_kw(es,st,X_WORD_BREAK) == W_NORMAL {
        // With no emergency wrapping an overlong word extends to the
        // next legal break. Its first following space stays on the row.
        var next = good;
        while next < n && es.ltext[lo+next] != 10 && es.ltext[lo+next] != 32 { next += 1; }
        if next == n || es.ltext[lo+next] == 10 { return next,next+1; }
        if next + 1 == n || es.ltext[lo+next+1] == 10 { return next+1,next+2; }
        return next+1,next+1;
    }
    good = max(s+1,good);
    if good < n && es.ltext[lo+good] >= 0xdc00 && es.ltext[lo+good] <= 0xdfff {
        if good == s+1 { good += 1; } else { good -= 1; }
    }
    return good,good;
}

// ---------------------------------------------------------------- innerText
struct InnerT { selection_root: i64 = -1, nl: i64 = 0, space: bool = false, any: bool = false, u0: i64 = 0, in_select: i64 = 0, has_row: bool = false, a_lang: i64 = -1, a_xml: i64 = -1 }
fn inner_block(t: InnerT&, n: i64) { t.nl = max(t.nl, n); t.space = false; }
fn inner_flush(es: Es&, t: InnerT&) {
    if es.units.len > t.u0 { for i in t.nl { es.units.push(10); } }
    t.nl = 0;
}
fn inner_ignored(es: const Es&, n: i64) -> bool {
    let d = es.nodes[n];
    if d.kind != NK_ELEMENT || d.ns != 0 { return false; }
    return permission_control(d.name) || d.name == A_TEXTAREA || d.name == A_INPUT_TAG || d.name == A_IFRAME || d.name == A_VIDEO || d.name == A_CANVAS || d.name == A_IMG || d.name == A_OBJECT || str_eq_ascii(es, d.name, "audio") || (es.hp_scripting && str_eq_ascii(es, d.name, "noscript"));
}
fn inner_is_turkic(es: const Es&, n: i64, a_lang: i64, a_xml: i64) -> bool {
    var cur = n;
    while cur >= 0 {
        if es.nodes[cur].kind == NK_ELEMENT {
            var a = attr_get(es, cur, a_lang);
            if a < 0 { a = attr_get(es, cur, a_xml); }
            if a >= 0 {
                let s = es.strs[a];
                if s.len >= 2 {
                    var c0 = es.units[s.start] as i64;
                    var c1 = es.units[s.start + 1] as i64;
                    if c0 >= 65 && c0 <= 90 { c0 += 32; }
                    if c1 >= 65 && c1 <= 90 { c1 += 32; }
                    if ((c0 == 116 && c1 == 114) || (c0 == 97 && c1 == 122)) && (s.len == 2 || es.units[s.start + 2] as i64 == 45) { return true; }
                }
                return false;
            }
        }
        cur = es.nodes[cur].parent;
    }
    return false;
}
fn inner_char_tt(es: const Es&, n: i64, st: i64, tt: i64, idx: i64) -> i64 {
    let b = es.nodes[n].box;
    if b >= 0 {
        if bx_part(es, b) >= 0 {
            var pb: i64 = b;
            while pb >= 0 {
                let t0 = bx_t0(es, pb);
                let t1 = bx_t1(es, pb);
                if idx >= t0 && (t1 < 0 || idx < t1) {
                    let pst = es.boxes[pb].st;
                    if pst >= 0 && pst != st {
                        let ptt = s_kw(es, pst, X_TEXT_TRANSFORM);
                        if ptt != W_NONE { return ptt; }
                    }
                    break;
                }
                pb = bx_part(es, pb);
            }
        }
        let root = ifc_root(es, b);
        if root >= 0 && first_line_style(es, root) >= 0 {
            let r = es.boxes[root];
            for fi in r.f0..r.f0 + r.fn_ {
                let f = es.frags[fi];
                if f.k == 1 && f.st >= 0 && es.boxes[f.box].node == n && idx >= f.d0 && idx < f.d0 + f.dn {
                    let ftt = s_kw(es, f.st, X_TEXT_TRANSFORM);
                    if ftt != W_NONE { return ftt; }
                }
            }
        }
    }
    return tt;
}
fn inner_svg_text_ok(es: const Es&, n: i64) -> bool {
    var p = es.nodes[n].parent;
    var saw_text = false;
    while p >= 0 && es.nodes[p].kind == NK_ELEMENT && es.nodes[p].ns == 1 {
        if str_eq_ascii(es, es.nodes[p].name, "defs") { return false; }
        if str_eq_ascii(es, es.nodes[p].name, "text") { saw_text = true; }
        p = es.nodes[p].parent;
    }
    return saw_text;
}
fn inner_table_parent(es: const Es&, n: i64) -> bool {
    let p = es.nodes[n].parent;
    if p < 0 || es.nodes[p].kind != NK_ELEMENT || es.nodes[p].style < 0 { return false; }
    let pd = s_kw(es, es.nodes[p].style, X_DISPLAY);
    return pd == W_TABLE || pd == W_INLINE_TABLE || pd == W_TABLE_ROW_GROUP || pd == W_TABLE_HEADER_GROUP || pd == W_TABLE_FOOTER_GROUP || pd == W_TABLE_ROW;
}
recursive fn inner_walk(es: Es&, n: i64, st: i64, t: InnerT&) {
    let d = es.nodes[n];
    if is_text(d.kind) {
        if st < 0 || s_kw(es, st, X_VISIBILITY) != W_VISIBLE { return; }
        if !es.inner_sel {
            if t.in_select > 0 { return; }
            let par = d.parent;
            if par >= 0 && es.nodes[par].kind == NK_ELEMENT && es.nodes[par].ns == 1 && !inner_svg_text_ok(es, n) { return; }
        }
        if es.inner_sel && s_kw(es, st, X_USER_SELECT) == W_NONE {
            let s = es.strs[d.data];
            var has_vis = false;
            for i in s.len { if !is_css_space(es.units[s.start + i] as i64) { has_vis = true; break; } }
            if has_vis && t.space { inner_flush(es, t); es.units.push(32); t.space = false; }
            return;
        }
        let s = es.strs[d.data];
        if !es.inner_sel && inner_table_parent(es, n) {
            var all_ws = true;
            for i in s.len { if !is_css_space(es.units[s.start + i] as i64) { all_ws = false; break; } }
            if all_ws { return; }
        }
        let keep = !ws_collapses(es, st);
        let ws = s_kw(es, st, X_WHITE_SPACE);
        let lines = ws == W_PRE_LINE || ws == W_BREAKS_NOWRAP;
        let tt = s_kw(es, st, X_TEXT_TRANSFORM);
        let turkic = !es.inner_sel && inner_is_turkic(es, n, t.a_lang, t.a_xml);
        var start = true;
        var from: i64 = 0;
        var till = s.len;
        if es.inner_sel {
            let at = dict_or(es.sel_at, n, -1);
            if at < 0 { return; }
            from = max(0, es.sel_lo[at]);
            till = min(till, es.sel_hi[at]);
        }
        for i in from..till {
            let c = es.units[s.start + i] as i64;
            if !keep && is_css_space(c) {
                start = true;
                if lines && c == 10 { t.space = false; inner_flush(es, t); es.units.push(10); t.any = true; }
                else if t.any && t.nl == 0 && (es.units.len == t.u0 || es.units[es.units.len - 1] as i64 != 10) { t.space = true; }
                continue;
            }
            inner_flush(es, t);
            if t.space { es.units.push(32); t.space = false; }
            let ctt = if es.inner_sel { tt } else { inner_char_tt(es, n, st, tt, i) };
            if ctt == W_UPPERCASE {
                if c == 0x00DF { es.units.push(83); es.units.push(83); }
                else if c == 0x0069 && turkic { es.units.push(0x0130); }
                else if c == 0x0131 { es.units.push(73); }
                else { es.units.push(upper_unit(c) as u16); }
            } else if ctt == W_LOWERCASE {
                if c == 0x0049 && turkic { es.units.push(0x0131); }
                else if c == 0x0130 { es.units.push(105); }
                else { es.units.push(lower_unit(c) as u16); }
            } else if ctt == W_CAPITALIZE && start {
                if c == 0x00DF { es.units.push(83); es.units.push(115); }
                else if c == 0x0069 && turkic { es.units.push(0x0130); }
                else if c == 0x0131 { es.units.push(73); }
                else { es.units.push(upper_unit(c) as u16); }
            } else {
                es.units.push(c as u16);
            }
            start = is_css_space(c);
            t.any = true;
        }
        return;
    }
    if d.kind != NK_ELEMENT && d.kind != NK_FRAGMENT { return; }
    var kst = st;
    var brk: i64 = 0;
    var disp: i64 = W_INLINE;
    if d.kind == NK_ELEMENT {
        if d.style < 0 { return; }
        kst = d.style;
        disp = s_kw(es, kst, X_DISPLAY);
        if disp == W_NONE || hides_inside(es, n, true) { return; }
        if d.ns == 1 && !es.inner_sel {
            if str_eq_ascii(es, d.name, "defs") || str_eq_ascii(es, d.name, "style") || str_eq_ascii(es, d.name, "script") || str_eq_ascii(es, d.name, "title") || str_eq_ascii(es, d.name, "desc") || str_eq_ascii(es, d.name, "metadata") { return; }
        }
        if d.ns == 0 {
            if d.name == A_BR && es.inner_sel { t.nl += 1; t.space = false; return; }
            if d.name == A_BR { inner_flush(es, t); es.units.push(10); t.space = false; t.any = true; return; }
            if inner_ignored(es, n) {
                let inline_like = disp == W_INLINE || disp == W_INLINE_BLOCK || disp == W_INLINE_FLEX || disp == W_INLINE_GRID || disp == W_INLINE_TABLE || disp == W_CONTENTS || disp == W_TABLE_CELL || disp == W_RUBY || disp == W_RUBY_TEXT;
                if !inline_like { inner_block(t, 1); }
                else if !es.inner_sel && s_kw(es, kst, X_VISIBILITY) == W_VISIBLE && !str_eq_ascii(es, d.name, "noscript") {
                    inner_flush(es, t);
                    if t.space { es.units.push(32); t.space = false; }
                    t.any = true;
                }
                return;
            }
            if !es.inner_sel && d.name == A_OPTGROUP && t.in_select == 2 { return; }
            if d.name == A_P && (es.inner_sel || s_kw(es, kst, X_VISIBILITY) == W_VISIBLE) { brk = 2; }
        }
        if !es.inner_sel && (disp == W_INLINE_BLOCK || disp == W_INLINE_FLEX || disp == W_INLINE_GRID || disp == W_INLINE_TABLE) && !(d.ns == 0 && d.name == A_SELECT) {
            if brk > 0 { inner_block(t, brk); }
            else if s_kw(es, kst, X_VISIBILITY) == W_VISIBLE {
                inner_flush(es, t);
                if t.space { es.units.push(32); t.space = false; }
                t.any = true;
            }
            let mark = es.units.len;
            var sub = InnerT { u0: mark, in_select: t.in_select, a_lang: t.a_lang, a_xml: t.a_xml };
            let shut = details_closed(es, n);
            var c: i64 = if shut { details_summary(es, n) } else { d.first };
            while c >= 0 {
                inner_walk(es, c, kst, sub);
                c = if shut { -1 } else { es.nodes[c].next };
            }
            if es.units.len > mark && mark > t.u0 && t.nl > 0 {
                let add = t.nl;
                let end = es.units.len;
                es.units.resize(end + add, 10);
                var j = end - 1;
                while j >= mark { es.units[j + add] = es.units[j]; j -= 1; }
                for k in add { es.units[mark + k] = 10; }
                t.nl = 0;
            }
            if sub.any { t.any = true; }
            if brk > 0 { inner_block(t, brk); }
            return;
        }
        let is_ruby = disp == W_RUBY || disp == W_RUBY_TEXT || disp == W_RUBY_BASE || disp == W_RUBY_BASE_CONTAINER || disp == W_RUBY_TEXT_CONTAINER;
        if brk == 0 && !is_ruby && disp != W_INLINE && disp != W_INLINE_BLOCK && disp != W_CONTENTS && disp != W_TABLE_CELL && disp != W_INLINE_FLEX && disp != W_INLINE_GRID && disp != W_INLINE_TABLE && disp != W_TABLE_ROW && disp != W_TABLE_ROW_GROUP && disp != W_TABLE_HEADER_GROUP && disp != W_TABLE_FOOTER_GROUP { brk = 1; }
        if disp == W_TABLE_CELL && n != t.selection_root && has_prev_cell(es, n) {
            inner_flush(es, t); es.units.push(9); t.space = false;
        }
        if disp == W_TABLE_ROW {
            if es.inner_sel { brk = 1; }
            else if s_kw(es, kst, X_VISIBILITY) == W_VISIBLE {
                if t.has_row && t.any { inner_flush(es, t); es.units.push(10); t.space = false; }
                t.has_row = true;
            }
        }
    }
    if brk > 0 { inner_block(t, brk); }
    let old_sel = t.in_select;
    let old_row = t.has_row;
    if d.kind == NK_ELEMENT && d.ns == 0 && !es.inner_sel {
        if d.name == A_SELECT { t.in_select = 1; }
        else if d.name == A_OPTGROUP && t.in_select == 1 { t.in_select = 2; }
        else if d.name == A_OPTION { t.in_select = 0; }
    }
    if d.kind == NK_ELEMENT && disp == W_TABLE { t.has_row = false; }
    if !es.inner_sel && details_closed(es, n) {
        let sum = details_summary(es, n);
        if sum >= 0 { inner_walk(es, sum, kst, t); }
    } else {
        var c: i64 = d.first;
        if es.inner_sel {
            let dsh = nd_shadow(es, n);
            if dsh >= 0 { c = es.nodes[dsh].first; }
        }
        while c >= 0 {
            inner_walk(es, c, kst, t);
            c = es.nodes[c].next;
        }
    }
    t.in_select = old_sel;
    if d.kind == NK_ELEMENT && disp == W_TABLE { t.has_row = old_row; }
    if brk > 0 { inner_block(t, brk); }
}
fn has_prev_cell(es: const Es&, n: i64) -> bool {
    var p = prev_el(es, es.nodes[n].prev);
    while p >= 0 && es.nodes[p].style >= 0 && s_kw(es, es.nodes[p].style, X_DISPLAY) == W_NONE {
        p = prev_el(es, es.nodes[p].prev);
    }
    return p >= 0 && es.nodes[p].style >= 0 && s_kw(es, es.nodes[p].style, X_DISPLAY) == W_TABLE_CELL;
}
fn inner_text(es: Es&, n: i64) -> i64 {
    layout_update(es);
    let st = es.nodes[n].style;
    if st < 0 || s_kw(es, st, X_DISPLAY) == W_NONE { return text_content(es, n); }
    let a_lang = atom(es, "lang");
    let a_xml = atom(es, "xml:lang");
    let u0 = es.units.len;
    if inner_ignored(es, n) || hides_inside(es, n, true) || locked_by(es, n, true) >= 0 { return str_from_tail(es, u0); }
    var t = InnerT { u0: u0, a_lang: a_lang, a_xml: a_xml };
    if es.nodes[n].kind == NK_ELEMENT && es.nodes[n].ns == 0 {
        if es.nodes[n].name == A_SELECT { t.in_select = 1; }
        else if es.nodes[n].name == A_OPTGROUP && es.nodes[n].parent >= 0 && is_el(es, es.nodes[n].parent, A_SELECT) { t.in_select = 2; }
    }
    var c = es.nodes[n].first;
    let shut = details_closed(es, n);
    while c >= 0 {
        if shut && c != details_summary(es, n) { c = es.nodes[c].next; continue; }
        inner_walk(es, c, st, t);
        c = es.nodes[c].next;
    }
    return str_from_tail(es, u0);
}

// ---------------------------------------------------------- computed style
fn px_text(es: Es&, v: f64) -> i64 {
    let u0 = es.units.len;
    units_num(es, v);
    units_ascii(es, "px");
    return js_tail(es, u0);
}
fn position_value(es: Es&, n: i64, st: i64, id: i64) -> i64 {
    let b = es.nodes[n].box;
    if b < 0 || es.boxes[b].out < 3 { return -1; }
    let area = lb_garea(es, es.boxes[b]);
    if area < 0 || !es.gabs[area].tried { return -1; }
    let v = es.try_values[es.gabs[area].trial + id - X_WIDTH];
    if v.k == CV_ANCHOR || v.k == CV_DIM && v.s != U_PCT {
        return resolved(es, n, st, id, false);
    }
    return css_longhand_text(es, st, id, v);
}
// Resolved value of a longhand: used lengths where the box knows them.
fn resolved(es: Es&, n: i64, st: i64, p: i64, pseudo: bool) -> i64 {
    let b = if pseudo { dict_or(es.pseudo_boxes, st, -1) } else { es.nodes[n].box };
    let z = st_zoom(es, st);
    if p >= X_TOP && p <= X_LEFT {
        let area = if b >= 0 { lb_garea(es, es.boxes[b]) } else { -1 };
        if area >= 0 {
            let a = es.gabs[area];
            let length = sv(es, st, p);
            if !a.tried && length.k == CV_LEN && !s_pct(es, st, p) { return px_text(es, css_finite(length.a / z)); }
            if p == X_TOP { return px_text(es, a.top / z); }
            if p == X_RIGHT { return px_text(es, a.right / z); }
            if p == X_BOTTOM { return px_text(es, a.bottom / z); }
            return px_text(es, a.left / z);
        }
    }
    // Geometry properties on displayed SVG graphics resolve against
    // their viewport even though they have no independent CSS box.
    if b < 0 && !pseudo && (p == X_WIDTH || p == X_HEIGHT) && es.nodes[n].ns == 1 &&
        (svg_is(es, n, "rect") || svg_is(es, n, "image") || svg_is(es, n, "foreignObject")) {
        let m = es.pm; let w = es.svg_w; let h = es.svg_h;
        let owner = svg_place(es, n);
        let width, height = svg_graphic_size(es, n);
        es.pm = m; es.svg_w = w; es.svg_h = h;
        if owner >= 0 {
            let used = if p == X_WIDTH { width } else { height };
            return px_text(es, max(0.0, used) / z);
        }
    }
    if b >= 0 && (!pseudo || p == X_WIDTH || p == X_HEIGHT) {
        let x = es.boxes[b];
        if p >= X_MIN_WIDTH && p <= X_MAX_HEIGHT && x.out >= 3 {
            let area = lb_garea(es, x);
            if area >= 0 && es.gabs[area].tried {
                return css_longhand_text(es, st, p, es.try_values[es.gabs[area].trial + p - X_WIDTH]);
            }
        }
        if x.kind != BX_INLINE {
            let inner = s_kw(es, st, X_BOX_SIZING) != W_BORDER_BOX;
            if p == X_WIDTH { if inner { return px_text(es, (snap(x.w - hedge(es, b))) / z); } return px_text(es, (snap(x.w)) / z); }
            if p == X_HEIGHT { if inner { return px_text(es, (snap(x.h - vedge(es, b))) / z); } return px_text(es, (snap(x.h)) / z); }
        }
        // Fixed margins and padding serialize at computed precision.
        // Percentages and automatic margins need the used layout value.
        if p >= X_MARGIN_TOP && p <= X_PADDING_LEFT {
            let length = sv(es, st, p);
            let tried = p <= X_MARGIN_LEFT && x.out >= 3 && lb_garea(es, x) >= 0 && es.gabs[lb_garea(es, x)].tried;
            if !tried && length.k == CV_LEN && !s_pct(es, st, p) { return px_text(es, css_finite(length.a / z)); }
        }
        if p == X_MARGIN_TOP { return px_text(es, (lb_mt(es, x)) / z); }
        if p == X_MARGIN_RIGHT { return px_text(es, (lb_mr(es, x)) / z); }
        if p == X_MARGIN_BOTTOM { return px_text(es, (lb_mb(es, x)) / z); }
        if p == X_MARGIN_LEFT { return px_text(es, (lb_ml(es, x)) / z); }
        if p == X_PADDING_TOP { return px_text(es, (snap(lb_pt(es, x))) / z); }
        if p == X_PADDING_RIGHT { return px_text(es, (snap(lb_pr(es, x))) / z); }
        if p == X_PADDING_BOTTOM { return px_text(es, (snap(lb_pb(es, x))) / z); }
        if p == X_PADDING_LEFT { return px_text(es, (snap(lb_pl(es, x))) / z); }
        if p >= X_TOP && p <= X_LEFT && s_kw(es, st, X_POSITION) == W_STICKY && s_pct(es, st, p) {
            let col = p == X_TOP || p == X_BOTTOM;
            var span = es.vw;
            var scr = -1;
            if col { span = es.vh; scr = lb_osty(es, x); } else { scr = lb_ostx(es, x); }
            if scr >= 0 { if col { span = es.boxes[scr].h - vedge(es, scr); } else { span = es.boxes[scr].w - hedge(es, scr); } }
            return px_text(es, s_len(es, st, p, span) / z);
        }
    }
    if p == X_TRANSFORM && !pseudo && sv(es, st, p).k == CV_STR {
        // A non-replaced inline has no transform reference box. Its
        // computed transform still resolves to a matrix for CSSOM.
        let box = b >= 0 && es.boxes[b].kind != BX_INLINE;
        tm_reset(es);
        transform_list(es, st, if box { es.boxes[b].w } else { 0.0 }, if box { es.boxes[b].h } else { 0.0 });
        let u0 = es.units.len;
        let m = es.tm3;
        let flat = m[2] == 0.0 && m[3] == 0.0 && m[6] == 0.0 && m[7] == 0.0 &&
                   m[8] == 0.0 && m[9] == 0.0 && m[10] == 1.0 && m[11] == 0.0 && m[14] == 0.0 && m[15] == 1.0;
        if flat {
            units_ascii(es, "matrix(");
            for i in [0, 1, 4, 5, 12, 13] {
                if i > 0 { units_ascii(es, ", "); }
                units_num(es, if i >= 12 { m[i] / z } else { m[i] });
            }
        } else {
            units_ascii(es, "matrix3d(");
            for i in 16 {
                if i > 0 { units_ascii(es, ", "); }
                units_num(es, if i == 15 { m[i] } else if i >= 12 { m[i] / z } else if (i & 3) == 3 { m[i] * z } else { m[i] });
            }
        }
        units_ascii(es, ")");
        return str_from_tail(es, u0);
    }
    if (p == X_GRID_TEMPLATE_COLUMNS || p == X_GRID_TEMPLATE_ROWS) && b >= 0 && !pseudo && bx_grid(es, b) >= 0 { return grid_resolved(es, b, p == X_GRID_TEMPLATE_ROWS); }
    let v = sv(es, st, p);
    if !pseudo && (p == X_MIN_HEIGHT || p == X_MAX_HEIGHT || p == X_MIN_WIDTH || p == X_MAX_WIDTH) &&
       es.nodes[n].ns == 0 && permission_control(es.nodes[n].name) {
        if (p == X_MIN_HEIGHT || p == X_MAX_HEIGHT) && v.k == CV_LEN && v.s == 2 {
            let u = es.units.len;
            units_ascii(es, "calc("); units_num(es, v.a / z); units_ascii(es, "px)");
            return str_from_tail(es, u);
        }
        if p == X_MIN_WIDTH || p == X_MAX_WIDTH {
            let u = es.units.len;
            units_ascii(es, "calc-size(fit-content, ");
            if v.k == CV_LEN {
                if p == X_MIN_WIDTH { units_ascii(es, "clamp(1 * size, "); }
                else { units_ascii(es, "min(3 * size, "); }
                units_add(es, css_value_text(es, st, p));
                if p == X_MIN_WIDTH { units_ascii(es, ", 3 * size)"); }
                else { units_ascii(es, ")"); }
            } else if p == X_MIN_WIDTH { units_ascii(es, "1 * size"); }
            else { units_ascii(es, "3 * size"); }
            units_ascii(es, ")");
            return str_from_tail(es, u);
        }
    }
    if v.k == CV_ANCHOR && b >= 0 && !pseudo && (p == X_MIN_WIDTH || p == X_MAX_WIDTH || p == X_MIN_HEIGHT || p == X_MAX_HEIGHT) {
        let cb = anchor_box_cb(es, b);
        let rtl_cb = if cb >= 0 { is_rtl(es, cb) } else { false };
        let s = es.strs[v.s];
        let sub, ok = anchor_subst_str(es, b, cb, st, p, s.start, s.start + s.len, 0.0, 0.0, es.vw, es.vh, rtl_cb);
        if !ok || sub < 0 {
            if p == X_MAX_WIDTH || p == X_MAX_HEIGHT { return W_NONE; }
            var up: i64 = es.boxes[b].parent;
            if up < 0 || es.boxes[up].kind != BX_FLEX && es.boxes[up].kind != BX_GRID { return px_text(es, 0.0); }
            return W_AUTO;
        }
        let ss = es.strs[sub];
        let mark = es.vt.len;
        css_tokens(es, ss.start, ss.start + ss.len);
        var out_s: i64 = -1;
        if es.vt.len == mark + 1 {
            let cv = css_value(es, es.vt[mark], 'l');
            let fs = s_fs(es, st);
            es.cx_st = st; es.cx_lh = st; es.cx_zoom = z; es.cx_node = n;
            if cv.k == CV_DIM && cv.s == U_PCT {
                let u0 = es.units.len; units_num(es, (cv.a as f32) as f64); units_ascii(es, "%"); out_s = str_from_tail(es, u0);
            } else if cv.k == CV_DIM {
                out_s = px_text(es, max(0.0, css_abs_px(es, cv.a, cv.s, fs)));
            } else if cv.k == CV_LEN {
                out_s = px_text(es, max(0.0, cv.a));
            } else if cv.k == CV_CALC {
                let a = css_calc_raw(es, cv.s, fs, 0.0);
                let bv = css_calc_raw(es, cv.s, fs, 100.0);
                let c2 = css_calc_raw(es, cv.s, fs, 1000.0);
                if a == bv && bv == c2 { out_s = px_text(es, max(0.0, a)); }
                else {
                    let slope = (bv - a) / 100.0;
                    if abs_f(a + slope * 1000.0 - c2) < 0.001 {
                        let u0 = es.units.len;
                        if a == 0.0 { units_num(es, ((slope * 100.0) as f32) as f64); units_ascii(es, "%"); }
                        else { units_ascii(es, "calc("); units_num(es, slope * 100.0); if a < 0.0 { units_ascii(es, "% - "); units_num(es, 0.0 - a); } else { units_ascii(es, "% + "); units_num(es, a); } units_ascii(es, "px)"); }
                        out_s = str_from_tail(es, u0);
                    } else { out_s = cv.s; }
                }
            }
        }
        es.vt.resize(mark);
        if out_s >= 0 { return out_s; }
        if p == X_MAX_WIDTH || p == X_MAX_HEIGHT { return W_NONE; }
        return px_text(es, 0.0);
    }
    if (p == X_MIN_WIDTH || p == X_MIN_HEIGHT) && v.k == CV_KW && v.s == W_AUTO && !pseudo {
        // An element without a box cannot participate as a grid or flex item.
        if b < 0 { return px_text(es, 0.0); }
        let up = es.boxes[b].parent;
        if (up < 0 || es.boxes[up].kind != BX_FLEX && es.boxes[up].kind != BX_GRID) && sv(es, st, X_ASPECT_RATIO).k != CV_STR { return px_text(es, 0.0); }
    }
    // A static inset has no used position. Keep the percentage term
    // for CSSOM instead of resolving against the viewport.
    if v.k == CV_CALC && p >= X_TOP && p <= X_LEFT && s_kw(es, st, X_POSITION) == W_STATIC && s_pct(es, st, p) { return v.s; }
    if v.k == CV_CALC && p >= X_MARGIN_TOP && p <= X_LEFT { return px_text(es, (s_len(es, st, p, es.vw)) / z); }
    return css_value_text(es, st, p);
}
fn join_sides(es: Es&, n: i64, st: i64, p0: i64, p1: i64, p2: i64, p3: i64, ps: bool) -> i64 {
    let a = resolved(es, n, st, p0, ps);
    let b = resolved(es, n, st, p1, ps);
    let c = resolved(es, n, st, p2, ps);
    let d = resolved(es, n, st, p3, ps);
    let u0 = es.units.len;
    units_add(es, a);
    let eb = str_eq(es, a, b);
    let ec = str_eq(es, a, c);
    let ed = str_eq(es, b, d);
    if !(eb && ec && ed) { es.units.push(32); units_add(es, b); }
    if !(ec && ed) { es.units.push(32); units_add(es, c); }
    if !ed { es.units.push(32); units_add(es, d); }
    return str_from_tail(es, u0);
}
fn join_two(es: Es&, n: i64, st: i64, p0: i64, p1: i64, ps: bool) -> i64 {
    let a = resolved(es, n, st, p0, ps);
    let b = resolved(es, n, st, p1, ps);
    if str_eq(es, a, b) { return a; }
    let u0 = es.units.len;
    units_add(es, a);
    es.units.push(32);
    units_add(es, b);
    return str_from_tail(es, u0);
}
fn join_three(es: Es&, n: i64, st: i64, p0: i64, p1: i64, p2: i64, ps: bool) -> i64 {
    let a = resolved(es, n, st, p0, ps);
    let b = resolved(es, n, st, p1, ps);
    let c = resolved(es, n, st, p2, ps);
    let u0 = es.units.len;
    units_add(es, a);
    es.units.push(32);
    units_add(es, b);
    es.units.push(32);
    units_add(es, c);
    return str_from_tail(es, u0);
}
fn computed(es: Es&, n: i64, name: i64, pe: i64) -> i64 {
    // Non-box CSS properties only depend on computed style (never layout boxes).
    // style_of still settles container queries if active.
    if (pe < 0 || es.strs[pe].len == 0) && !es.css_discrete && es.ua_sheet >= 0 {
        let a_fast = intern(es, name);
        let id_fast = dict_or(es.css_ids, a_fast, -1);
        if id_fast >= 0 && (id_fast < X_MARGIN_TOP || (id_fast > X_LEFT && id_fast != X_TRANSFORM && id_fast != X_GRID_TEMPLATE_COLUMNS && id_fast != X_GRID_TEMPLATE_ROWS)) {
            let style = style_of(es, n, pe);
            if style < 0 { return A_EMPTY; }
            return css_value_text(es, style, id_fast);
        }
    }
    layout_update(es);
    if n < 0 { return A_EMPTY; }
    var st: i64 = es.nodes[n].style;
    if st < 0 { return A_EMPTY; }
    var ps = false;
    if pe >= 0 && es.strs[pe].len > 0 {
        if has_ascii_end(es, pe, "before") { st = style_bare(es, st, W_BEFORE); ps = true; }
        else if has_ascii_end(es, pe, "after") { st = style_bare(es, st, W_AFTER); ps = true; }
        else { let q = style_of(es, n, pe); ps = q != st; st = q; }
        if st < 0 {
            if ps && str_eq_ascii(es, name, "content") { return W_NONE; }
            return A_EMPTY;
        }
    }
    let nm = es.strs[name];
    if nm.len > 2 && es.units[nm.start] as i64 == '-' && es.units[nm.start + 1] as i64 == '-' {
        let at = intern(es, name);
        let v = css_var_value(es, es.styles[st].vars, at);
        if v < 0 { return A_EMPTY; }
        // Declaration whitespace was stripped before substitution. Space
        // introduced by the selected value belongs to the result.
        return v;
    }
    let a = intern(es, name);
    let id = dict_or(es.css_ids, a, -1);
    if ps && id == X_CONTENT && s_kw(es, st, X_CONTENT) == W_NORMAL && !has_ascii_end(es, pe, "marker") && !part_named(es, pe) { return W_NONE; }
    if id >= 0 { return resolved(es, n, st, id, ps); }
    if a == W_PERSPECTIVE || a == W_WEBKIT_PERSPECTIVE { return perspective_value(es, st); }
    if str_eq_ascii(es, a, "margin") { return join_sides(es, n, st, X_MARGIN_TOP, X_MARGIN_RIGHT, X_MARGIN_BOTTOM, X_MARGIN_LEFT, ps); }
    if str_eq_ascii(es, a, "padding") { return join_sides(es, n, st, X_PADDING_TOP, X_PADDING_RIGHT, X_PADDING_BOTTOM, X_PADDING_LEFT, ps); }
    if str_eq_ascii(es, a, "inset") { return join_sides(es, n, st, X_TOP, X_RIGHT, X_BOTTOM, X_LEFT, ps); }
    if str_eq_ascii(es, a, "border-width") { return join_sides(es, n, st, X_BORDER_TOP_WIDTH, X_BORDER_RIGHT_WIDTH, X_BORDER_BOTTOM_WIDTH, X_BORDER_LEFT_WIDTH, ps); }
    if str_eq_ascii(es, a, "border-style") { return join_sides(es, n, st, X_BORDER_TOP_STYLE, X_BORDER_RIGHT_STYLE, X_BORDER_BOTTOM_STYLE, X_BORDER_LEFT_STYLE, ps); }
    if str_eq_ascii(es, a, "border-color") { return join_sides(es, n, st, X_BORDER_TOP_COLOR, X_BORDER_RIGHT_COLOR, X_BORDER_BOTTOM_COLOR, X_BORDER_LEFT_COLOR, ps); }
    if str_eq_ascii(es, a, "border-radius") { return join_sides(es, n, st, X_BORDER_TOP_LEFT_RADIUS, X_BORDER_TOP_RIGHT_RADIUS, X_BORDER_BOTTOM_RIGHT_RADIUS, X_BORDER_BOTTOM_LEFT_RADIUS, ps); }
    if str_eq_ascii(es, a, "border") || str_eq_ascii(es, a, "border-top") { return join_three(es, n, st, X_BORDER_TOP_WIDTH, X_BORDER_TOP_STYLE, X_BORDER_TOP_COLOR, ps); }
    if str_eq_ascii(es, a, "border-right") { return join_three(es, n, st, X_BORDER_RIGHT_WIDTH, X_BORDER_RIGHT_STYLE, X_BORDER_RIGHT_COLOR, ps); }
    if str_eq_ascii(es, a, "border-bottom") { return join_three(es, n, st, X_BORDER_BOTTOM_WIDTH, X_BORDER_BOTTOM_STYLE, X_BORDER_BOTTOM_COLOR, ps); }
    if str_eq_ascii(es, a, "border-left") { return join_three(es, n, st, X_BORDER_LEFT_WIDTH, X_BORDER_LEFT_STYLE, X_BORDER_LEFT_COLOR, ps); }
    if str_eq_ascii(es, a, "outline") { return join_three(es, n, st, X_OUTLINE_COLOR, X_OUTLINE_STYLE, X_OUTLINE_WIDTH, ps); }
    if str_eq_ascii(es, a, "flex") { return join_three(es, n, st, X_FLEX_GROW, X_FLEX_SHRINK, X_FLEX_BASIS, ps); }
    if str_eq_ascii(es, a, "overflow") { return join_two(es, n, st, X_OVERFLOW_X, X_OVERFLOW_Y, ps); }
    if str_eq_ascii(es, a, "gap") { return join_two(es, n, st, X_ROW_GAP, X_COLUMN_GAP, ps); }
    if str_eq_ascii(es, a, "text-decoration") { return css_value_text(es, st, X_TEXT_DECORATION_LINE); }
    if str_eq_ascii(es, a, "background") { return css_value_text(es, st, X_BACKGROUND_COLOR); }
    if str_eq_ascii(es, a, "list-style") { return css_value_text(es, st, X_LIST_STYLE_TYPE); }
    return A_EMPTY;
}
// computed(element, property, pseudo-element): what children would inherit,
// before layout; or undefined.
// unitPx(element, unit, pseudo-element): the pixels in one, or undefined.
fn native_unit_px(es: Es&, a0: Val, a1: Val, a2: Val) -> Val, bool {
    let n = node_of(es, a0);
    var pe: i64 = -1;
    if a2.k == VK_STR { pe = a2.r; }
    var st = style_of(es, n, pe);
    let s = web_str(es, a1);
    let t = es.strs[s];
    if st < 0 || t.len == 0 { return v_undef(), true; }
    let u0 = es.units.len;
    for i in t.len { es.units.push(es.units[t.start + i]); }
    let u = css_unit(es, u0, u0 + t.len);
    es.units.resize(u0);
    if u < 0 { return v_undef(), true; }
    es.cx_st = st;
    es.cx_lh = st;
    es.cx_node = n;
    if u >= U_CQW && u <= U_CQMAX && !es.cq_used {
        es.cq_used = true;
        es.layout_ver = -1;
        layout_update(es);
        st = style_of(es, n, pe);
        es.cx_st = st;
        es.cx_lh = st;
        es.cx_node = n;
    }
    let fs = fs_for(es, st);
    let r = css_abs_px(es, 1.0, u, fs) / st_zoom(es, st);
    es.cx_zoom = 1.0;
    es.cx_st = -1;
    es.cx_lh = -1;
    return v_num(r), true;
}
fn motion_arg(v: Val) -> i64 {
    if v.k == VK_NUM && v.n >= 1.0 && v.n < MOTION_PARTS as f64 { return v.n as! i64; }
    return 0;
}
fn native_computed(es: Es&, a0: Val, a1: Val, a2: Val) -> Val, bool {
    let n = node_of(es, a0);
    var pe: i64 = -1;
    if a2.k == VK_STR { pe = a2.r; }
    if a2.k == VK_NUM { pe = motion_name(es, motion_arg(a2), n); }
    var st = style_of(es, n, pe);
    if st < 0 { return v_undef(), true; }
    let s = web_str(es, a1);
    let id = dict_or(es.css_ids, intern(es, s), -1);
    if a2.k == VK_BOOL || a2.k == VK_NUM {
        // computed(element, name, true) asks for the value below the
        // overlay. Let the usual computed-value path handle the rest.
        let x = es.styles[st].extra;
        if x >= 0 && id >= 0 {
            var i: i64 = es.style_ext[x].underlying;
            while i >= 0 {
                let item = es.motion_values[i];
                if item.prop == id { return v_str(css_longhand_text(es, st, id, item.value)), true; }
                i = item.previous;
            }
        }
        let vars = es.styles[st].plain_vars;
        if vars != -2 && id < 0 {
            let value = css_var_value(es, vars, intern(es, s));
            // Without one below, the overlay's own value isn't the answer.
            return v_str(if value >= 0 { value } else { A_EMPTY }), true;
        }
        return v_undef(), true;
    }
    if id < 0 { return v_undef(), true; }
    if id >= X_WIDTH && id <= X_LEFT && es.has_position_tries &&
       es.styles[st].vars >= 0 && es.nodes[n].style == st {
        let vi, _owner = style_kept(es, es.cvars[..], es.styles[..], st, [atom(es, "position-try-fallbacks")], false, false);
        if vi >= 0 {
            layout_update(es);
            st = es.nodes[n].style;
            if st < 0 { return v_undef(), true; }
            let value = position_value(es, n, st, id);
            if value >= 0 { return v_str(value), true; }
        }
    }
    if id >= X_BORDER_TOP_WIDTH && id <= X_BORDER_LEFT_WIDTH {
        let line = sv(es, st, X_BORDER_TOP_STYLE + id - X_BORDER_TOP_WIDTH);
        if line.s == W_NONE || line.s == W_HIDDEN {
            return v_str(px_text(es, line.a / st_zoom(es, st))), true;
        }
    }
    let v = sv(es, st, id);
    if id == X_COLOR && v.b == COLOR_CURRENT { return v_str(W_CURRENTCOLOR), true; }
    if v.k == CV_KW && v.a == 0.0 && !css_aligns(id) { return v_str(v.s), true; }
    if v.k == CV_NUM && id == X_LINE_HEIGHT {
        let u0 = es.units.len;
        units_num(es, v.a);
        return v_str(str_from_tail(es, u0)), true;
    }
    return v_str(css_value_text(es, st, id)), true;
}
// customs(element): the names of its custom properties.
fn native_customs(es: Es&, a0: Val) -> Val, bool {
    let n = node_of(es, a0);
    let st = style_of(es, n, -1);
    let o = array_new(es);
    if st >= 0 {
        var v = es.styles[st].vars;
        while v >= 0 {
            if es.cvars[v].name < 0 { v = es.cvars[v].next; continue; }
            let s = es.strs[es.cvars[v].name];
            if s.len > 2 && es.units[s.start] as i64 == '-' && es.units[s.start + 1] as i64 == '-' { let t = v_str(es.cvars[v].name); el_push(es, o, t); }
            v = es.cvars[v].next;
        }
    }
    return v_obj(o), true;
}
// The style of element n or its pseudo-element, or -1.
fn cached_pseudo_style(es: Es&, st: i64, n: i64, name: i64) -> i64 {
    if str_eq_ascii(es, name, "backdrop") && st_backdrop(es, st) >= 0 { return st_backdrop(es, st); }
    if st_glyph(es, st) >= 0 && glyph_name(es, n) == name { return st_glyph(es, st); }
    let key = st * 65536 + name;
    let had = dict_or(es.style_pes, key, -1);
    if had >= 0 { return had; }
    let ps = style_pseudo(es, st, n, name, true);
    es.style_pes.insert(key, ps);
    return ps;
}
fn style_of(es: Es&, n: i64, pe: i64) -> i64 {
    style_now(es);
    if n < 0 { return -1; }
    var st = es.nodes[n].style;
    if st < 0 && es.nodes[n].kind == NK_ELEMENT && node_connected(es, n) {
        es.sd_full = true;
        es.style_ver = -1;
        style_now(es);
        st = es.nodes[n].style;
    }
    if st < 0 { return -1; }
    if pe >= 0 && es.strs[pe].len > 0 {
        if has_ascii_end(es, pe, "picker(select)") && es.nodes[n].ns == 0 && es.nodes[n].name == A_SELECT {
            let pick = picker_of(es, n);
            if pick >= 0 { return es.nodes[pick].style; }
            return if is_list(es, n) { -1 } else { cached_pseudo_style(es, st, n, atom(es, "picker")) };
        }
        if part_named(es, pe) { return part_style(es, n, st, pe); }
        if is_details(es, n) && has_ascii_end(es, pe, "details-content") { return es.nodes[nd_picker(es, n)].style; }
        if pe_starts(es, pe, "highlight(") || str_eq_ascii(es, pe, "selection") || str_eq_ascii(es, pe, "target-text") || str_eq_ascii(es, pe, "search-text") || str_eq_ascii(es, pe, "spelling-error") || str_eq_ascii(es, pe, "grammar-error") {
            var name = if str_eq_ascii(es, pe, "target-text") { atom(es, "target-text") }
                else if str_eq_ascii(es, pe, "search-text") { atom(es, "search-text") }
                else if str_eq_ascii(es, pe, "spelling-error") { atom(es, "spelling-error") }
                else if str_eq_ascii(es, pe, "grammar-error") { atom(es, "grammar-error") }
                else { atom(es, "selection") };
            if pe_starts(es, pe, "highlight(") {
                let t = es.strs[pe];
                var sp = SelP { pos: t.start + 10, end: t.start + t.len };
                name = sp_highlight(es, sp, false);
                if name < 0 || sp.pos != sp.end { return -1; }
            }
            layout_update(es);
            let base = es.nodes[n].style;
            if base < 0 { return -1; }
            highlight_measure(es);
            let h = highlight_style(es, base, name);
            if h.st >= 0 {
                if es.styles[h.st].parent == base { return h.st; }
                // Painting can share an ancestor's colors. CSSOM also needs
                // the originating element's inherited properties and metrics.
                let ps = highlight_base(es, n, base, h);
                let slot = dict_or(es.hi_cached, (base << 32) + name, -1);
                if slot >= 0 { es.hi_styles[slot].st = ps; }
                return ps;
            }
            // An unstyled highlight inherits text properties only.
            let key = -1 - base;
            let old = dict_or(es.style_pes, key, -1);
            if old >= 0 { return old; }
            let blank = style_new(es, n, base);
            es.style_pes.insert(key, blank);
            return blank;
        }
        if has_ascii_end(es, pe, "before") { return style_bare(es, st, W_BEFORE); }
        if has_ascii_end(es, pe, "after") { return style_bare(es, st, W_AFTER); }
        if (str_eq_ascii(es, pe, "::marker") || str_eq_ascii(es, pe, ":marker") || str_eq_ascii(es, pe, "marker")) && st_marker(es, st) >= 0 { return st_marker(es, st); }
        if has_ascii_end(es, pe, "first-line") && st_first_line(es, st) >= 0 { return st_first_line(es, st); }
        if has_ascii_end(es, pe, "first-letter") || has_ascii_end(es, pe, "first-line") || has_ascii_end(es, pe, "marker") || has_ascii_end(es, pe, "backdrop") || has_ascii_end(es, pe, "placeholder") || has_ascii_end(es, pe, "file-selector-button") || has_ascii_end(es, pe, "details-content") || has_ascii_end(es, pe, "checkmark") || has_ascii_end(es, pe, "picker-icon") || has_ascii_end(es, pe, "column") {
            let s = es.strs[pe];
            var at = s.start;
            while es.units[at] as i64 == ':' { at += 1; }
            let name = atom_units(es, es.units[at..s.start + s.len]);
            return cached_pseudo_style(es, st, n, name);
        }
    }
    return st;
}
// cascaded(element, "name name", whether children inherit it, pseudo-element):
// [name, text, element it was set on], or null.
recursive fn native_cascaded(es: Es&, a0: Val, a1: Val, up: bool, a3: Val, mode: i64) -> Val, bool {
    let n = node_of(es, a0);
    var pe: i64 = -1;
    if a3.k == VK_STR { pe = a3.r; }
    let st = style_of(es, n, pe);
    if st < 0 { return v_null(), true; }
    let list = web_str(es, a1);
    var names: i64[16] = [0; 16];
    var count: i64 = 0;
    let s = es.strs[list];
    var i = s.start;
    let end = s.start + s.len;
    while i < end && count < 16 {
        var e = i;
        while e < end && es.units[e] as i64 != 32 { e += 1; }
        let at = atom_units(es, es.units[i..e]);
        names[count] = at;
        count += 1;
        i = e + 1;
    }
    var v: i64 = -1;
    var owner: i64 = -1;
    if mode == 2 {
        var told: i64 = es.nodes[n].style_told;
        if pe >= 0 {
            var part: i64 = 0;
            if pe == W_BEFORE || str_eq_ascii(es, pe, "::before") || str_eq_ascii(es, pe, ":before") { part = 1; }
            else if pe == W_AFTER || str_eq_ascii(es, pe, "::after") || str_eq_ascii(es, pe, ":after") { part = 2; }
            else if str_eq_ascii(es, pe, "::marker") || str_eq_ascii(es, pe, ":marker") || str_eq_ascii(es, pe, "marker") { part = 3; }
            else if has_ascii_end(es, pe, "first-line") { part = 4; }
            if part > 0 { told = dict_or(es.told_pseudo, motion_key(n, part), -1); }
        }
        if told < 0 || told >= es.told_styles.len { return v_undef(), true; }
        let v2, o2 = style_kept(es, es.told_vars[..], es.told_styles[..], told, names[0..count], up, true);
        v = v2;
        if v >= 0 { owner = es.told_styles[o2].node; }
    } else {
        let v2, o2 = style_kept(es, es.cvars[..], es.styles[..], st, names[0..count], up, mode == 1);
        v = v2;
        if v >= 0 { owner = es.styles[o2].node; }
    }
    if v < 0 { return v_null(), true; }
    var c = CssVar { name: 0, val: 0, next: 0 };
    if mode == 2 { c = es.told_vars[v]; } else { c = es.cvars[v]; }
    let o = array_new(es);
    el_push(es, o, v_str(c.name));
    el_push(es, o, v_str(c.val));
    let w = v_node(es, owner);
    el_push(es, o, w);
    return v_obj(o), true;
}
fn has_ascii_end(es: const Es&, s: i64, t: const u8[:]) -> bool {
    let x = es.strs[s];
    if x.len < t.len { return false; }
    for c, i in t { if es.units[x.start + x.len - t.len + i] != (c as u16) { return false; } }
    return true;
}

// The text of the first entry of a name in a chain, or -1.
fn kept_first(vs: const CssVar[:], v0: i64, x: i64) -> i64 {
    var v = v0;
    while v >= 0 {
        if vs[v].name == x { return vs[v].val; }
        v = vs[v].next;
    }
    return -1;
}
// The names in a chain that aren't custom properties go on es.kept_seen.
fn kept_names(es: Es&, v0: i64, told: bool) {
    var v = v0;
    while v >= 0 {
        var c = CssVar { name: 0, val: 0, next: 0 };
        if told { c = es.told_vars[v]; } else { c = es.cvars[v]; }
        v = c.next;
        if c.name < 0 { continue; }
        let s = es.strs[c.name];
        if s.len > 1 && es.units[s.start] as i64 == '-' && es.units[s.start + 1] as i64 == '-' && dict_or(es.reg_at, c.name, -1) < 0 { continue; }
        var had = false;
        for x in es.kept_seen { if x == c.name { had = true; } }
        if !had { es.kept_seen.push(c.name); }
    }
}

// The properties kept as text that say something else of n than when motion was
// last asked, or -1.
fn kept_moved(es: Es&, key: i64) -> i64 {
    let n = motion_node(key);
    let part = motion_part(key);
    let st = motion_style(es, n, part);
    let told = if part == 0 { es.nodes[n].style_told } else { dict_or(es.told_pseudo, key, -1) };
    if st < 0 || told < 0 || told >= es.told_styles.len { return -1; }
    if es.told_same_arena && st == told { return -1; }
    var a = es.told_styles[told].plain_vars;
    if a == -2 { a = es.told_styles[told].vars; }
    var b = es.styles[st].plain_vars;
    if b == -2 { b = es.styles[st].vars; }
    if es.told_same_arena && a == b { return -1; }
    if a < 0 && b < 0 { return -1; }
    var l: i64 = -1;
    for now in 2 {
        es.kept_seen.clear();
        if now == 0 { kept_names(es, a, true); } else { kept_names(es, b, false); }
        for i in es.kept_seen.len {
            let x = es.kept_seen[i];
            let p = kept_first(es.told_vars[..], a, x);
            if now == 1 { if p >= 0 { continue; } }
            else { let q = kept_first(es.cvars[..], b, x); if q >= 0 && (p == q || str_eq(es, p, q)) { continue; } }
            if l < 0 { l = array_new(es); }
            el_push(es, l, v_str(x));
        }
    }
    return l;
}

// ------------------------------------------------------------------ natives
// A fragmented box has one content size, even though its border box
// is displayed in multiple columns. Do not count the gaps between them.
fn unfragmented_size(es: const Es&, q: const LBox&) -> f64, f64 {
    if lb_sl_n(es, q) == 0 { return q.w, q.h; }
    let first = es.slices[lb_sl(es, q)];
    return first.w, first.all;
}
// Walk the selected interval in the same order as cmpComposed. A shadow
// root precedes the host's light children. A boundary between children
// points at the first node on its right.
fn selection_after(es: const Es&, n: i64) -> i64 {
    var p = n;
    while p >= 0 {
        if es.nodes[p].next >= 0 { return es.nodes[p].next; }
        let host = nd_host(es, p);
        if host >= 0 && es.nodes[host].first >= 0 { return es.nodes[host].first; }
        p = if host >= 0 { host } else { es.nodes[p].parent };
    }
    return -1;
}
fn selection_boundary(es: const Es&, n: i64, offset: i64, end: bool) -> i64 {
    if is_text(es.nodes[n].kind) {
        if end { return selection_after(es, n); }
        return n;
    }
    var child = es.nodes[n].first;
    var at = offset;
    while child >= 0 && at > 0 { child = es.nodes[child].next; at -= 1; }
    if child >= 0 { return child; }
    return selection_after(es, n);
}
// Mark empty and replaced elements as well as text. Visit the range once
// instead of comparing every auto box with both endpoints. Keep no extra
// node references after the selection changes.
fn selection_overlap(es: Es&, sc: i64, so: i64, ec: i64, eo: i64) {
    if sc >= 0 && ec >= 0 && (sc != ec || so != eo) && node_outer_root(es, sc) == es.doc && node_outer_root(es, ec) == es.doc {
        var n = selection_boundary(es, sc, so, false);
        let stop = selection_boundary(es, ec, eo, true);
        if n >= 0 && n != stop {
            var p = flat_up(es, n);
            while p >= 0 {
                let i = remembered_index(es, p);
                if i >= 0 { es.remembered_sizes[i].next_selected = true; }
                p = flat_up(es, p);
            }
        }
        while n >= 0 && n != stop {
            let i = remembered_index(es, n);
            if i >= 0 { es.remembered_sizes[i].next_selected = true; }
            let shadow = nd_shadow(es, n);
            if shadow >= 0 { n = shadow; }
            else if es.nodes[n].first >= 0 { n = es.nodes[n].first; }
            else { n = selection_after(es, n); }
        }
    }
    var dirty = false;
    for i in es.remembered_sizes.len {
        let entry = es.remembered_sizes[i];
        if entry.doc != es.doc { continue; }
        if entry.offscreen && entry.selected != entry.next_selected { dirty = true; }
        es.remembered_sizes[i].selected = entry.next_selected;
        es.remembered_sizes[i].next_selected = false;
    }
    if dirty { touch_shown(es); }
}
fn far_from_view(es: Es&, n: i64) -> bool {
    let r = placed_rect(es, n);
    var x0 = r.x; var y0 = r.y; var x1 = r.x + r.w; var y1 = r.y + r.h;
    let b = es.nodes[n].box;
    if b >= 0 && es.boxes[b].node == n && sv(es, es.boxes[b].st, X_OVERFLOW_CLIP_MARGIN).k == CV_STR {
        // What shows outside of the box counts.
        let m = clip_margins(es, b);
        y0 -= max(0.0, m[0]); x1 += max(0.0, m[1]); y1 += max(0.0, m[2]); x0 -= max(0.0, m[3]);
    }
    return x1 < -es.vw || y1 < -es.vh || x0 > 2.0 * es.vw || y0 > 2.0 * es.vh;
}
// New auto boxes need a position before the engine can decide to skip
// their contents. Only repeat layout for boxes initially far from view.
fn initial_offscreen_sizes(es: Es&) -> bool {
    var changed = false;
    for i in es.remembered_sizes.len {
        let entry = es.remembered_sizes[i];
        if entry.placed || entry.doc != es.doc { continue; }
        let n = entry.node;
        if n >= es.nodes.len || remembered_index(es, n) != i { continue; }
        let b = es.nodes[n].box;
        if b < 0 || b >= es.boxes.len || es.boxes[b].node != n { continue; }
        // Until the first frame, where the document is scrolled to can change.
        if s_kw(es, es.boxes[b].st, X_CONTENT_VISIBILITY) == W_AUTO && !entry.offscreen && far_from_view(es, n) {
            es.remembered_sizes[i].anchored = entry.anchor_tick == es.realms[es.shown].placings;
            es.remembered_sizes[i].offscreen = true;
            changed = true;
        }
    }
    return changed;
}
// Update the last remembered sizes at a rendering opportunity, not
// during synchronous geometry reads. Node indices are weak references.
// A collected node loses its extension, including the back pointer.
// Returns whether what is skipped changed, so that layout has to run again.
fn commit_intrinsic_sizes(es: Es&) -> bool {
    var count = 0;
    var dirty = false;
    for i in es.remembered_sizes.len {
        var entry = es.remembered_sizes[i];
        let n = entry.node;
        if n >= es.nodes.len || remembered_index(es, n) != i { continue; }
        let ext = es.nodes[n].ext;
        if entry.axes == 0 || (entry.doc == es.doc && !node_connected(es, n)) {
            es.node_ext[ext].remembered = -1;
            continue;
        }
        let b = es.nodes[n].box;
        // What is hidden with something else waits until that shows.
        if entry.doc == es.doc && b >= 0 && b < es.boxes.len && es.boxes[b].node == n && es.boxes[b].kind != BX_INLINE && locked_by(es, n, true) < 0 {
            let q = es.boxes[b];
            let st = q.st;
            let cv = s_kw(es, st, X_CONTENT_VISIBILITY);
            let skipped = skips_size_contents(es, st, n);
            // The size of what was laid out with its contents.
            if !skipped && cv != W_HIDDEN {
                let vertical = writing_axis(s_kw(es, st, X_WRITING_MODE)) != 0;
                let g = box_gutters(es, q);
                let z = st_zoom(es, st);
                let bw, bh = unfragmented_size(es, q);
                let w = max(0.0, bw - hedge(es, b) - ((g.l + g.r) as f64)) / z;
                let h = max(0.0, bh - vedge(es, b) + lb_leg(es, q) - ((g.t + g.b) as f64)) / z;
                if entry.axes & 1 != 0 { entry.inline_size = if vertical { h } else { w }; }
                if entry.axes & 2 != 0 { entry.block_size = if vertical { w } else { h }; }
            }
            entry.anchored = entry.anchor_tick == es.realms[es.shown].placings;
            entry.offscreen = far_from_view(es, n);
            entry.placed = true;
            es.remembered_sizes[i].anchored = entry.anchored;
            es.remembered_sizes[i].offscreen = entry.offscreen;
            if cv != W_AUTO { entry.told = -1; entry.tell = false; }
            else {
                let now = skips_size_contents(es, st, n);
                if now != skipped { dirty = true; }
                let state: i64 = if now { 1 } else { 0 };
                if contained(es, st) & HOLD_PAINT != 0 && entry.told != state { entry.told = state; entry.tell = true; }
            }
        }
        es.node_ext[ext].remembered = count as i32;
        es.remembered_sizes[count] = entry;
        count += 1;
    }
    es.remembered_sizes.resize(count);
    if dirty { touch_shown(es); }
    return dirty;
}
// Before a picture is taken: what has come near since the last frame shows.
fn settle_skipped(es: Es&) {
    if !es.has_intrinsic_sizes { return; }
    let shown = es.shown;
    for r in es.realms.len {
        if es.realms[r].gone || es.realms[r].retired || es.realms[r].layout_off { continue; }
        show_realm(es, r);
        // What shows can move the next of them near, or out of reach.
        for _k in 4 {
            layout_update(es);
            if !commit_intrinsic_sizes(es) { break; }
        }
    }
    show_realm(es, shown);
}
// Read all ResizeObserver sizes from the same layout. CSS dimensions
// exclude effective zoom. Device pixels span the two snapped content
// edges relative to the box origin, before applying transforms.
fn resize_sizes(es: Es&, n: i64) -> Val {
    if n < 0 || !node_connected(es, n) || es.realms[es.shown].layout_off { return v_null(); }
    let b = es.nodes[n].box;
    let st = es.nodes[n].style;
    if st < 0 { return v_null(); }
    var z = st_zoom(es, st);
    var pl = 0.0; var pt = 0.0;
    var x = 0.0; var y = 0.0;
    var w = 0.0; var h = 0.0;
    var bw = 0.0; var bh = 0.0;
    if b < 0 && es.nodes[n].ns == 1 {
        var parent = es.nodes[n].parent;
        while parent >= 0 && es.nodes[parent].ns == 1 && es.nodes[parent].box < 0 { parent = es.nodes[parent].parent; }
        if parent < 0 || es.nodes[parent].ns != 1 || es.nodes[parent].box < 0 { return v_null(); }
        z = st_zoom(es, es.boxes[es.nodes[parent].box].st);
        let r = svg_resize_rect(es, n);
        w = r.w * z; h = r.h * z; bw = w; bh = h;
    } else {
        if b < 0 || es.boxes[b].kind == BX_INLINE { return v_null(); }
        let q = es.boxes[b];
        let g = box_gutters(es, q);
        pl = lb_pl(es, q);
        pt = lb_pt(es, q);
        x = q.ax;
        y = q.ay;
        bw = q.w; bh = q.h;
        w = max(0.0, bw - hedge(es, b) - ((g.l + g.r) as f64));
        h = max(0.0, bh - vedge(es, b) + lb_leg(es, q) - ((g.t + g.b) as f64));
    }
    let dw = floor((x + w) * es.dpr + 0.5) - floor(x * es.dpr + 0.5);
    let dh = floor((y + h) * es.dpr + 0.5) - floor(y * es.dpr + 0.5);
    let o = array_new(es);
    el_push(es, o, v_num(pl / z)); el_push(es, o, v_num(pt / z));
    el_push(es, o, v_num(w / z)); el_push(es, o, v_num(h / z));
    el_push(es, o, v_num(bw / z)); el_push(es, o, v_num(bh / z));
    el_push(es, o, v_num(dw)); el_push(es, o, v_num(dh));
    el_push(es, o, v_bool(writing_axis(s_kw(es, st, X_WRITING_MODE)) != 0));
    return v_obj(o);
}

// Use plain node wrappers in the common case. A pseudo-element also
// identifies its box, while keeping the same originating DOM element.
fn motion_target(es: Es&, key: i64) -> Val {
    let v = v_node(es, motion_node(key));
    if key >= 0 { return v; }
    let o = array_new(es);
    el_push(es, o, v);
    el_push(es, o, v_int(motion_part(key)));
    return v_obj(o);
}
// Same-origin documents share style storage but have independent
// animation lists. Keep an unconsumed change for its own document,
// dropping it when the target or its browsing context has gone away.
fn motion_owner(es: const Es&, n: i64) -> i64 {
    if es.realms.len == 1 { return es.doc; }
    let doc = node_outer_root(es, n);
    if doc == es.doc { return doc; }
    let r = es.doc_realm.get(doc);
    if r && !es.realms[r].gone { return doc; }
    return -1;
}
// A name declared by :host or ::slotted belongs to the shadow
// stylesheet's tree. Look up the winning declaration on both sides.
fn timeline_tree(es: Es&, n: i64, longhand: i64, shorthand: i64) -> i64 {
    let st = es.nodes[n].style;
    if st >= 0 {
        let v, _owner = style_kept(es, es.cvars[..], es.styles[..], st, [longhand, shorthand], false, false);
        if v >= 0 && es.cvars[v].scope >= 0 { return es.cvars[v].scope; }
    }
    return node_root(es, n);
}
fn timeline_visible(es: Es&, n: i64, target: i64, view: bool) -> bool {
    let scope = if view { timeline_tree(es, n, atom(es, "view-timeline-name"), atom(es, "view-timeline")) }
        else { timeline_tree(es, n, atom(es, "scroll-timeline-name"), atom(es, "scroll-timeline")) };
    var root = timeline_tree(es, target, atom(es, "animation-timeline"), atom(es, "animation"));
    while root != scope {
        let host = nd_host(es, root);
        if host < 0 { return false; }
        root = node_root(es, host);
    }
    return true;
}
// Most nodes in a timeline scope have no related declarations.
// Avoid building CSSOM and pseudo styles for them during a name search.
fn timeline_candidates(es: Es&, n: i64) -> i64 {
    let st = es.nodes[n].style;
    if st < 0 || s_kw(es, st, X_DISPLAY) == W_NONE { return -1; }
    var mask: i64 = 0;
    var bit: i64 = 1;
    for ps in [st as i64, st_before(es, st), st_after(es, st)] {
        if ps >= 0 && es.styles[ps].vars >= 0 {
            let v, _owner = style_kept(es, es.cvars[..], es.styles[..], ps,
                [atom(es, "scroll-timeline-name"), atom(es, "scroll-timeline"),
                 atom(es, "view-timeline-name"), atom(es, "view-timeline"),
                 atom(es, "timeline-scope")], false, false);
            if v >= 0 { mask = mask | bit; }
        }
        bit *= 2;
    }
    return mask;
}
// The style pass cannot see an inset change caused solely by selecting
// or dropping a position fallback. Capture the previous used insets for
// transitioning boxes before the pending placement replaces their GAbs.
fn motion_position_area(es: const Es&, n: i64) -> i64 {
    let b = es.nodes[n].box;
    if b < 0 || b >= es.boxes.len || es.boxes[b].node != n || es.boxes[b].out < 3 { return -1; }
    let area = lb_garea(es, es.boxes[b]);
    return if area < es.gabs.len { area } else { -1 };
}
recursive fn position_transitions(es: Es&) {
    if !es.has_position_tries || es.realms[es.shown].layout_off || es.css_easing.len == 0 ||
        es.layout_ver == es.dom_ver || es.gabs.len == 0 { return; }
    let mark = es.position_before.len;
    for n in es.css_easing {
        if n < 0 || motion_owner(es, n) != es.doc || es.css_over.contains(n) { continue; }
        let st = es.nodes[n].style;
        let at = motion_position_area(es, n);
        if at < 0 || st < 0 { continue; }
        if !es.gabs[at].tried {
            let vi, _owner = style_kept(es, es.cvars[..], es.styles[..], st, [atom(es, "position-try-fallbacks")], false, false);
            if vi < 0 || es.cvars[vi].val < 0 || str_eq_ascii(es, es.cvars[vi].val, "none") { continue; }
        }
        es.position_before.push(PositionBefore { node: n, area: es.gabs[at] });
    }
    if es.position_before.len == mark { return; }
    layout_update(es);
    var moved: dictionary<i64, i64> = dictionary<i64, i64> {};
    for m in es.css_moves {
        if m.prop >= X_TOP && m.prop <= X_LEFT { moved.insert(m.node * 4 + m.prop - X_TOP, 1); }
    }
    for j in mark..es.position_before.len {
        let before = es.position_before[j];
        let n = before.node;
        let at = motion_position_area(es, n);
        if at < 0 || es.nodes[n].style < 0 { continue; }
        let a = before.area; let b = es.gabs[at];
        if !a.tried && !b.tried { continue; }
        let from = [a.top, a.right, a.bottom, a.left];
        let to = [b.top, b.right, b.bottom, b.left];
        let zoom = st_zoom(es, es.nodes[n].style);
        for i in 4 {
            if (a.explicit_insets & b.explicit_insets & (1 << i) as u8) == 0 || from[i] == to[i] { continue; }
            // Leave ordinary transitions to the style pass. The existing
            // animation layer selects the property and timing function.
            if moved.contains(n * 4 + i) { continue; }
            let was = px_text(es, from[i] / zoom);
            let now = px_text(es, to[i] / zoom);
            es.css_moves.push(CssMove { node: n, prop: X_TOP + i, was: was, now: now });
        }
    }
    es.position_before.resize(mark);
}
// Elements that Tab may stop at, in document order, after two numbers: how
// many come before n, and how many before or inside it. Whether each is a stop
// is for the page to say. Null when something gives the document another order.
// With whole, all below n that Tab can stop at or that orders what it holds.
fn tab_stops(es: Es&, n: i64, whole: bool) -> Val, bool {
    layout_update(es);
    if es.doc < 0 || n < 0 || es.has_reading_flow { return v_null(), true; }
    let popover = atom(es, "popover"); let slot = atom(es, "slot");
    let top = if whole { n } else { es.doc };
    let tabindex = atom(es, "tabindex"); let editable = atom(es, "contenteditable"); let controls = atom(es, "controls");
    let group = atom(es, "focusgroup"); let summary = atom(es, "summary"); let iframe = atom(es, "iframe");
    let result = array_new(es);
    if !whole { el_push(es, result, v_num(-1.0)); el_push(es, result, v_num(-1.0)); }
    var count: i64 = 0;
    var before: i64 = -1;
    var past: i64 = -1;
    var end: i64 = -2;
    var c = node_next(es, top, top);
    while c >= 0 {
        if c == end { past = count; end = -2; }
        if c == n { before = count; end = node_skip(es, n, top); }
        let d = es.nodes[c];
        if d.kind == NK_ELEMENT {
            var may = d.name == A_INPUT_TAG || d.name == A_BUTTON || d.name == A_SELECT || d.name == A_TEXTAREA || d.name == A_OPTION ||
                d.name == summary || d.name == iframe || whole && (d.name == slot || nd_shadow(es, c) >= 0) || d.name == A_GEOLOCATION || d.name == A_USERMEDIA || d.name == A_INSTALL || d.name == A_DETAILS;
            var a = d.attr;
            while a >= 0 {
                let name = es.attrs[a].name;
                if name == group && !whole { return v_null(), true; }
                if name == tabindex && !whole {
                    let t = es.strs[es.attrs[a].val];
                    if units_to_num(es.units[t.start..t.start + t.len]) >= 1.0 { return v_null(), true; }
                    may = true;
                } else if name == A_HREF || name == editable || name == controls || whole && (name == tabindex || name == group || name == popover) { may = true; }
                a = es.attrs[a].next;
            }
            if !may && d.box >= 0 && d.box < es.boxes.len && es.boxes[d.box].node == c {
                may = scrolls(es, d.box, X_OVERFLOW_X) || scrolls(es, d.box, X_OVERFLOW_Y);
            }
            // What a host holds goes by its own order.
            let host = !whole && nd_shadow(es, c) >= 0;
            if may || host { el_push(es, result, v_node(es, c)); count += 1; }
            if host { c = node_skip(es, c, top); continue; }
        }
        c = node_next(es, c, top);
    }
    if whole { return v_obj(result), true; }
    if before >= 0 && past < 0 { past = count; }
    el_set(es, result, 0, v_num(before as f64));
    el_set(es, result, 1, v_num(past as f64));
    return v_obj(result), true;
}
recursive fn native_layout(es: Es&, id: i64, a0: Val, a1: Val, a2: Val) -> Val, bool {
    if id == 1618 {
        layout_update(es);
        for a in es.anchors {
            if a.doc != es.doc || a.owner != es.doc || a.offset == 0.0 || a.node < 0 { continue; }
            let n = if is_text(es.nodes[a.node].kind) { es.nodes[a.node].parent } else { a.node };
            if n < 0 || es.nodes[n].kind != NK_ELEMENT || n == doc_element(es) { break; }
            let o = array_new(es);
            el_push(es,o,v_node(es,n));
            el_push(es,o,v_int(a.axis));
            return v_obj(o),true;
        }
        return v_null(),true;
    }
    if id == 1646 {
        // Commit once per frame, including same-process child documents
        // whose layout was requested from the parent's animation callback.
        let root = realm_now(es);
        let shown = es.shown;
        // Discover fallback declarations before the first geometry read.
        // Ordinary pages need no extra layout pass.
        if !es.has_position_tries && es.realms[root].styled_ver != max(es.render_all, es.realms[root].render_ver) {
            show_realm(es, root);
            style_update(es);
        }
        for r in es.realms.len {
            if (!es.has_position_tries && !es.has_intrinsic_sizes) || es.realms[r].gone || es.realms[r].retired || es.realms[r].layout_off { continue; }
            var owner = r;
            while owner != root && owner > 0 && es.realms[owner].frame_owner >= 0 { owner = es.realms[owner].parent; }
            if owner != root { continue; }
            if r > 0 { sync_frame_layout(es, r); }
            show_realm(es, r);
            layout_update(es);
            if es.has_intrinsic_sizes { let _changed = commit_intrinsic_sizes(es); }
            if !es.has_position_tries || !truthy(es, a0) { continue; }
            // A box that disappears for a rendered frame loses its last
            // successful fallback. Layout reads alone do not advance time.
            es.realms[r].try_frame += 1;
            for item in es.try_pending {
                if item.doc != es.doc { continue; }
                if item.choice == 0 { es.try_last.remove(item.key); }
                else {
                    var picked = item;
                    picked.frame = es.realms[r].try_frame;
                    es.try_last.insert(item.key, picked);
                }
            }
        }
        show_realm(es, shown);
        // What began or stopped to be skipped, each with its state. A frame
        // asks for its own: only there are the listeners known.
        var told: i64 = -1;
        for i in es.remembered_sizes.len {
            if !es.remembered_sizes[i].tell || node_realm(es, es.remembered_sizes[i].node) != root { continue; }
            es.remembered_sizes[i].tell = false;
            if told < 0 { told = array_new(es); }
            let node = v_node(es, es.remembered_sizes[i].node);
            el_push(es, told, node);
            el_push(es, told, v_bool(es.remembered_sizes[i].told == 1));
        }
        return if told >= 0 { v_obj(told) } else { v_undef() }, true;
    }
    if id == 1676 { es.realms[realm_now(es)].calm = -1; return v_undef(), true; } // stir()
    if id == 1675 { return v_bool(es.has_intrinsic_sizes || es.any_details), true; } // skips()
    if id == 1609 {
        layout_update(es);
        var events = -1;
        var active = false;
        for i in es.anchors.len {
            if es.anchors[i].doc != es.doc { continue; }
            active = active || es.anchors[i].offset != 0.0;
            if es.anchors[i].pending {
                es.anchors[i].pending = false;
                if events < 0 { events = array_new(es); }
                let node = v_node(es, es.anchors[i].owner);
                el_push(es,events,node);
            }
        }
        for i in es.starts.len {
            if es.starts[i].doc != es.doc { continue; }
            active = true;
            if es.starts[i].moved {
                es.starts[i].moved = false;
                if events < 0 { events = array_new(es); }
                let node = v_node(es, es.starts[i].owner);
                el_push(es, events, node);
            }
        }
        for i in es.snaps.len {
            if es.snaps[i].doc != es.doc { continue; }
            active = true;
            if es.snaps[i].moved {
                es.snaps[i].moved = false;
                if events < 0 { events = array_new(es); }
                let node = v_node(es, es.snaps[i].owner);
                el_push(es, events, node);
            }
        }
        if events >= 0 { return v_obj(events), true; }
        return v_bool(active), true;
    }
    if id == 1457 { let q = web_str(es, a0); return v_bool(css_media(es, q)), true; }
    if id == 1459 {
        if es.ua_sheet < 0 { css_init(es); }
        let p = web_str(es, a0);
        let ip = intern(es, p);
        return v_bool(dict_or(es.css_ids, ip, -1) >= 0 || dict_or(es.css_short, ip, 0) > 0), true;
    }
    if id == 1651 { // atScrollOrigin(), of the asking document, shown or not
        let r = realm_now(es);
        if r != es.shown { return v_bool(es.realms[r].sx == 0.0 && es.realms[r].sy == 0.0), true; }
        return v_bool(es.doc_sx == 0.0 && es.doc_sy == 0.0), true;
    }
    if id == 1653 { // hasScrollSnap(): may something snap, or begin at an element of its own?
        if es.style_ver != es.dom_ver { style_update(es); }
        return v_bool(es.has_scroll_snap || es.has_scroll_start), true;
    }
    if id == 1456 {
        if !(a1.k == VK_BOOL && !truthy(es, a1) && es.doc_sx == 0.0 && es.doc_sy == 0.0) {
            layout_update(es);
        }
        let o = array_new(es);
        var vw = es.vw;
        var vh = es.vh;
        if a0.k == VK_BOOL && truthy(es, a0) {
            // Window dimensions are integer CSS pixels. For a magnified
            // viewport, allow for the half-pixel lost by layout snapping.
            let z = es.realms[es.shown].frame_zoom;
            let bias = if z > 1.0 { 0.5 } else { 0.0 };
            vw = floor((vw * z + bias) / z + 1e-7);
            vh = floor((vh * z + bias) / z + 1e-7);
        }
        el_push(es, o, v_num(vw)); el_push(es, o, v_num(vh)); el_push(es, o, v_num(es.doc_sx)); el_push(es, o, v_num(es.doc_sy)); el_push(es, o, v_num(es.dpr));
        return v_obj(o), true;
    }
    if id >= 1657 && id <= 1666 { return vt_native(es, id, a0, a1, a2), true; }
    if id == 1656 { // framedSize(): the width and height a frame can take from this document
        let o = array_new(es);
        el_push(es, o, v_num(framed_size(es, false))); el_push(es, o, v_num(framed_size(es, true)));
        return v_obj(o), true;
    }
    if id == 1567 {
        // caretAt(x, y, root): the text node in the root, or the control that it is, nearest to a place; and where in that
        let r = node_of(es, a2);
        if r < 0 { return v_null(), true; }
        let n, at = caret_at(es, a0.n, a1.n, r);
        if n < 0 { return v_null(), true; }
        let o = array_new(es);
        let w = v_node(es, n);
        el_push(es, o, w);
        el_push(es, o, v_int(at));
        return v_obj(o), true;
    }
    if id == 1613 {
        // A registry supplies spans in painting order when a frame is captured.
        // Look up existing selector names only, so transient registry entries
        // do not permanently intern arbitrary page strings.
        es.hi_used = true;
        if a0.k == VK_STR { es.hi_pe = highlight_pe(es, a0.r, false); }
        else if a0.k == VK_NULL { es.hi_pe = atom(es, "target-text"); }
        else {
            let n = node_of(es, a0);
            if n >= 0 && es.hi_pe >= 0 && a2.n > a1.n {
                let next = dict_or(es.hi_at, n, -1);
                es.hi_at.insert(n, es.hi_spans.len);
                es.hi_spans.push(HighlightSpan { pe: es.hi_pe, lo: a1.n as! i64, hi: a2.n as! i64, next: next });
            }
        }
        return v_undef(), true;
    }
    if id == 1568 {
        // selection(node, lo, hi): that of it is selected too; of no node, nothing is
        let n = node_of(es, a0);
        es.raster_ver = -1;
        if n < 0 { es.sel_at.clear(); es.sel_lo.clear(); es.sel_hi.clear(); }
        else { es.sel_at.insert(n, es.sel_lo.len); es.sel_lo.push(a1.n as! i64); es.sel_hi.push(a2.n as! i64); }
        es.dl_ver = -1;
        return v_undef(), true;
    }
    if id == 1451 {
        let n, pseudo = hit_test(es, a0.n, a1.n);
        if a2.k == VK_BOOL && truthy(es, a2) && pseudo != 0 {
            let pair = array_new(es);
            el_push(es, pair, v_node(es, n));
            el_push(es, pair, v_int(pseudo));
            return v_obj(pair), true;
        }
        return v_node(es, n), true;
    }
    if id == 1476 {
        let candidate = node_of(es, a0);
        if candidate >= 0 {
            let target = node_of(es, a1);
            if target >= 0 { return v_bool(timeline_visible(es, candidate, target, truthy(es, a2))), true; }
            return v_int(timeline_candidates(es, candidate)), true;
        }
        // motion(): [elements with animations, changes as element, property, old, new ...]
        if a0.k != VK_BOOL && !es.css_motion && es.style_ver >= 0 { return v_null(), true; }
        style_now(es);
        es.css_told = true;
        if !es.css_motion { return v_null(), true; }
        position_transitions(es);
        let o = array_new(es);
        let els = array_new(es);
        for i in es.css_moving.len { let w = motion_target(es, es.css_moving[i]); el_push(es, els, w); }
        let moves = array_new(es);
        var keep: i64 = 0;
        for i in es.css_moves.len {
            let c = es.css_moves[i];
            let owner = motion_owner(es, motion_node(c.node));
            if owner != es.doc {
                if owner >= 0 { es.css_moves[keep] = c; keep += 1; }
                continue;
            }
            let w = motion_target(es, c.node);
            el_push(es, moves, w);
            el_push(es, moves, v_str(es.css_names[c.prop]));
            el_push(es, moves, v_str(c.was));
            el_push(es, moves, v_str(c.now));
        }
        es.css_moves.resize(keep);
        el_push(es, o, v_obj(els));
        el_push(es, o, v_obj(moves));
        let easing = array_new(es);
        for i in es.css_easing.len {
            let k = es.css_easing[i];
            let mn = motion_node(k);
            if es.told_same_arena && motion_part(k) == 0 && es.nodes[mn].style == es.nodes[mn].style_told { continue; }
            if motion_owner(es, mn) != es.doc { continue; }
            let names = kept_moved(es, k);
            if names < 0 { continue; }
            let w = motion_target(es, k);
            el_push(es, easing, w);
            el_push(es, easing, v_obj(names));
        }
        el_push(es, o, v_obj(easing));
        let others = array_new(es);
        keep = 0;
        for i in es.anim_new.len {
            let target = es.anim_new[i];
            let owner = motion_owner(es, motion_node(target));
            if owner == es.doc { let w = motion_target(es, target); el_push(es, others, w); }
            else if owner >= 0 { es.anim_new[keep] = target; keep += 1; }
        }
        es.anim_new.resize(keep);
        el_push(es, o, v_obj(others));
        if es.anim_restyle.len > 0 {
            let changes = array_new(es);
            keep = 0;
            for i in es.anim_restyle.len {
                let k = es.anim_restyle[i];
                if dict_or(es.anim_watch,k,-1) != 1 { continue; }
                let owner = motion_owner(es, k);
                if owner != es.doc && owner >= 0 { es.anim_restyle[keep] = k; keep += 1; continue; }
                es.anim_watch.insert(k,0);
                let node = v_node(es,k);
                el_push(es,changes,node);
            }
            es.anim_restyle.resize(keep);
            el_push(es,o,v_obj(changes));
        }
        return v_obj(o), true;
    }
    if id == 1478 {
        // keyframes(name): the rule's body, or null
        let s = web_str(es, a0);
        let nm = intern(es, s);
        let body = dict_or(es.keyframes, nm, -1);
        if body < 0 { return v_null(), true; }
        return v_str(body), true;
    }
    let n = node_of(es, a0);
    if n < 0 { return v_undef(), true; }
    if id == 1650 {
        layout_update(es);
        let st = es.nodes[n].style;
        return v_bool(st >= 0 && skips_size_contents(es, st, n)), true;
    }
    if id == 1674 { // locked(n, soft): what keeps n from showing, or null
        style_now(es);
        let by = locked_by(es, n, truthy(es, a1));
        return if by >= 0 { v_node(es, by) } else { v_null() }, true;
    }
    if id == 1647 {
        // Scrolling to a descendant needs its real position and the
        // scroll range of the expanded subtree. Activate all its auto
        // ancestors together, until proximity is checked next frame.
        layout_update(es);
        if es.remembered_sizes.len == 0 { return v_undef(), true; }
        var b = es.nodes[n].box;
        var changed = false;
        while b >= 0 {
            b = es.boxes[b].parent;
            if b < 0 { break; }
            let i = remembered_index(es, es.boxes[b].node);
            if i >= 0 && es.remembered_sizes[i].offscreen {
                es.remembered_sizes[i].placed = true;
                es.remembered_sizes[i].offscreen = false;
                changed = true;
            }
        }
        if changed { touch_shown(es); }
        return v_undef(), true;
    }
    if id == 1678 { return tab_stops(es, n, truthy(es, a1)); }
    if id == 1677 {
        // cells(grid): each item with the row and column it starts in, or null
        layout_update(es);
        let b = es.nodes[n].box;
        if b < 0 || bx_grid(es, b) < 0 || bx_sub(es, b) >= es.subs.len { return v_null(), true; }
        let st = es.boxes[b].st;
        let w = es.boxes[b].w - hedge(es, b);
        let h = if s_kw(es, st, X_HEIGHT) == W_AUTO { -1.0 } else { es.boxes[b].h - vedge(es, b) };
        let s = grid_setup(es, b, w, h, s_len(es, st, X_COLUMN_GAP, w), s_len(es, st, X_ROW_GAP, max(h, 0.0)), bx_lc(es, b));
        let result = array_new(es);
        for i in s.gm..es.gi.len {
            let g = es.gi[i];
            let item = es.boxes[g.box].node;
            if item < 0 { continue; }
            el_push(es, result, v_node(es, item));
            el_push(es, result, v_num(g.r as f64));
            el_push(es, result, v_num(g.c as f64));
        }
        grid_close(es, s);
        return v_obj(result), true;
    }
    if id == 1622 {
        layout_update(es);
        let b = es.nodes[n].box;
        if b < 0 || a1.k != VK_OBJ || es.objs[a1.r].cls != OC_ARRAY { return v_null(), true; }
        // Project relative to the iframe's content origin, before applying
        // transforms. The bounds of a rotated border box lose this origin.
        let box = es.boxes[b];
        let cw = box.w - hedge(es, b); let ch = box.h - vedge(es, b);
        let area, embedded = embedded_svg_area(es, b, cw, ch);
        let ox = box.ax + lb_bl(es, box) + lb_pl(es, box) + area.x;
        let oy = box.ay + lb_bt(es, box) + lb_pt(es, box) + area.y;
        let z = st_zoom(es, box.st);
        let tf = bx_tf(es, b);
        let result = array_new(es);
        var i: i64 = 0;
        while i + 1 < es.objs[a1.r].el_len {
            let x = el_get(es, a1.r, i).n;
            let y = el_get(es, a1.r, i + 1).n;
            if truthy(es, a2) {
                let px, py, ok = unproject(es, tf, x + es.doc_sx, y + es.doc_sy, false);
                if !ok { return v_null(), true; }
                // Only hit tests clip to the visible part of the child.
                // A captured pointer can move outside its original viewport.
                if embedded && a2.k == VK_STR {
                    let u = px - ox; let v = py - oy;
                    if u < 0.0 || u >= area.w || v < 0.0 || v >= area.h ||
                       u + area.x < 0.0 || u + area.x >= cw || v + area.y < 0.0 || v + area.y >= ch { return v_null(), true; }
                }
                el_push(es, result, v_num((px - ox) / z));
                el_push(es, result, v_num((py - oy) / z));
            } else {
                let px, py = tf_out(es, tf, ox + x * z, oy + y * z);
                el_push(es, result, v_num(px - es.doc_sx));
                el_push(es, result, v_num(py - es.doc_sy));
            }
            i += 2;
        }
        return v_obj(result), true;
    }
    if id == 1450 {
        peek_inside(es, n);
        let stroke = truthy(es, a1);
        let r = node_rect_opt(es, n, stroke);
        let b = es.nodes[n].box;
        // A transformed quad need not align to the layout grid. Keep
        // the same fractional edges as getClientRects() after projection.
        if (b >= 0 && bx_tf(es, b) >= 0) || (b < 0 && es.nodes[n].ns == 1 && es.nodes[n].kind == NK_ELEMENT) {
            return rect_array(es, r.x, r.y, r.w, r.h), true;
        }
        let x = snap(r.x); let y = snap(r.y);
        // Pure translations are folded into the placed coordinates and
        // leave no transform record. Preserve the fractional displacement
        // on the translated box and its descendants. Grid-aligned positions
        // require no ancestor walk.
        if x != r.x || y != r.y {
            var a = b;
            while a >= 0 {
                if transformed(es, a) { return rect_array(es, r.x, r.y, r.w, r.h), true; }
                a = es.boxes[a].parent;
            }
        }
        return rect_array(es, x, y, snap(r.x + r.w) - x, snap(r.y + r.h) - y), true;
    }
    if id == 1529 {
        if truthy(es, a2) {
            // how far n itself and its strict ancestors inside optional container a1 have stuck
            layout_update(es);
            let cn = node_of(es, a1);
            let tb = if cn >= 0 { es.nodes[cn].box } else { -1 };
            var own_dx = 0.0;
            var own_dy = 0.0;
            var anc_dx = 0.0;
            var anc_dy = 0.0;
            var b: i64 = es.nodes[n].box;
            if b >= 0 && b != tb {
                own_dx = bx_sdx(es, b);
                own_dy = bx_sdy(es, b);
                b = es.boxes[b].parent;
                while b >= 0 && b != tb {
                    anc_dx += bx_sdx(es, b);
                    anc_dy += bx_sdy(es, b);
                    b = es.boxes[b].parent;
                }
            }
            return rect_array(es, own_dx, own_dy, anc_dx, anc_dy), true;
        }
        let x, y = node_offset(es, n, node_of(es, a1));
        return rect_array(es, x, y, 0.0, 0.0), true;
    }
    if id == 1455 { peek_inside(es, n); let mark = es.rect_out.len; node_rects(es, n); return rects_array(es, mark), true; }
    if id == 1477 {
        // The third argument is a pseudo-element number or SVG samples
        // (geometry, transforms, class and filter values) outside the CSS cascade.
        let key = motion_key(n, motion_arg(a2));
        let before = svg_motion_class(es, n);
        if a2.k == VK_OBJ && es.objs[a2.r].cls == OC_ARRAY { es.svg_motion.insert(n, a2.r); }
        else if key == n && es.svg_motion.count > 0 { es.svg_motion.remove(n); }
        let after = svg_motion_class(es, n);
        if before != after {
            let base = attr_get(es, n, A_CLASS);
            mark_attr_change(es, n, A_CLASS, if before >= 0 { before } else { base }, if after >= 0 { after } else { base });
            es.nodes[n].csrc = -1;
            es.raster_ver = -1;
        }
        if key != n { es.pseudo_motion = true; es.raster_ver = -1; }
        let reuse = key == n && es.raster_ver == es.dom_ver && a1.k == VK_STR && es.raster_motion.contains(n) && mark_motion_parents(es, n);
        if a1.k == VK_STR { es.css_over.insert(key, a1.r); }
        else { es.css_over.remove(key); es.raster_motion.remove(n); }
        es.css_motion = true;
        if touch_node(es, n) {
            if key == n && before == after { style_mark_motion(es, n); }
            else { style_mark(es, n); }
        }
        if reuse { es.raster_ver = es.dom_ver; }
        return v_undef(), true;
    }
    if id == 1479 {
        // longhands(element, declarations): [property, computed value, ...]
        let s = web_str(es, a1);
        let k = style_values(es, n, s, motion_arg(a2));
        let o = array_new(es);
        let m = es.css_moves.len - k;
        for i in m..es.css_moves.len { let c = es.css_moves[i]; var nm: i64 = 0; if c.prop < 0 { nm = -1 - c.prop; } else { nm = es.css_names[c.prop]; } el_push(es, o, v_str(nm)); el_push(es, o, v_str(c.was)); }
        es.css_moves.resize(m);
        return v_obj(o), true;
    }
    if id == 1452 {
        if a1.k == VK_NUM {
            if n < 0 || !in_flat_tree(es, n) { return v_int(-1), true; }
            style_now(es);
            let st = es.nodes[n].style;
            if st < 0 { return v_int(-1), true; }
            let fl = style_flags(es, st);
            var mask: i64 = 0;
            if (fl & SF_POS) != 0 {
                let pos = s_kw(es, st, X_POSITION);
                if pos == W_FIXED { mask = 3; }
                else if pos == W_ABSOLUTE { mask = 2; }
                else if pos != W_STATIC { mask = 1; }
            }
            let disp = s_kw(es, st, X_DISPLAY);
            if disp == W_INLINE || disp == W_CONTENTS || disp == W_NONE || disp == W_TABLE || disp == W_INLINE_TABLE {
                mask = mask | 4;
            }
            let ov = s_kw(es, st, X_OVERFLOW_X);
            if ov != W_VISIBLE {
                mask = mask | 8;
                if ov == W_AUTO || ov == W_SCROLL || ov == W_HIDDEN { mask = mask | 16; }
            }
            if (fl & SF_OVF) != 0 && contained(es, st) & HOLD_PAINT != 0 {
                mask = mask | 32;
            }
            if ((fl & SF_EFFECTS) != 0 && s_kw(es, st, X_CLIP_PATH) != W_NONE) ||
               (es.nodes[n].ns == 1 && attr_get(es, n, atom(es, "clip-path")) >= 0) {
                mask = mask | 64;
            }
            if (fl & (SF_XFORM | SF_FILTER | SF_FIX_BLK)) != 0 {
                var hf = sv(es, st, X_TRANSFORM).k == CV_STR || sv(es, st, X_FILTER).k == CV_STR;
                if !hf && es.styles[st].deep && !str_eq_ascii(es, perspective_value(es, st), "none") { hf = true; }
                if !hf && (s_says(es, st, X_WILL_CHANGE, "transform") || s_says(es, st, X_WILL_CHANGE, "filter") || s_says(es, st, X_WILL_CHANGE, "perspective")) { hf = true; }
                if !hf && contained(es, st) & (HOLD_LAYOUT | HOLD_PAINT) != 0 { hf = true; }
                if hf { mask = mask | 128; }
            }
            return v_int(mask), true;
        }
        let name = web_str(es, a1);
        var pe: i64 = -1;
        if a2.k == VK_STR { pe = a2.r; }
        if !in_flat_tree(es, n) { return v_str(A_EMPTY), true; }
        if pe < 0 && (str_eq_ascii(es, name, "width") || str_eq_ascii(es, name, "height") || str_eq_ascii(es, name, "inline-size") || str_eq_ascii(es, name, "block-size")) { peek_inside(es, n); }
        return v_str(computed(es, n, name, pe)), true;
    }
    if id == 1453 {
        peek_inside(es, n);
        if a1.k == VK_NUM {
            layout_update(es);
            if a1.n == 1.0 { return resize_sizes(es, n), true; }
            if es.realms[es.shown].layout_off || n < 0 { return v_null(), true; }
            if a1.n == 2.0 {
                // Offset in the embedding content box and its clip extents.
                let b = es.nodes[n].box;
                if b < 0 { return v_null(), true; }
                let cw = es.boxes[b].w - hedge(es, b); let ch = es.boxes[b].h - vedge(es, b);
                let area, embedded = embedded_svg_area(es, b, cw, ch);
                if !embedded { return v_null(), true; }
                let o = array_new(es);
                el_push(es, o, v_num(area.x)); el_push(es, o, v_num(area.y));
                el_push(es, o, v_num(cw)); el_push(es, o, v_num(ch));
                return v_obj(o), true;
            }
            if a1.n == 3.0 {
                var b = es.nodes[n].box;
                if b < 0 { return v_null(), true; }
                b = offset_parent_box(es, b, -1);
                while b >= 0 && (es.boxes[b].anon || es.boxes[b].node < 0) { b = offset_parent_box(es, b, -1); }
                if b < 0 { return v_null(), true; }
                return v_node(es, es.boxes[b].node), true;
            }
            // Horizontal and vertical view geometry for an element,
            // its ::before box or its ::after box, in that order.
            if a1.n >= 4.0 && a1.n < 10.0 {
                let mode = (a1.n as i64) - 4;
                return view_geometry(es, n, node_of(es, a2), (mode & 1) != 0, mode / 2), true;
            }
            if a1.n == 10.0 || a1.n == 11.0 {
                let b = timeline_box(es, n, if a1.n == 10.0 { 1 } else { 2 });
                if b < 0 { return v_null(), true; }
                let dx, dy = scroll_room(es, b);
                let o = array_new(es);
                el_push(es, o, v_num(dx)); el_push(es, o, v_num(dy));
                return v_obj(o), true;
            }
            let w, h, z, hidden = frame_metrics(es, n);
            let o = array_new(es);
            el_push(es, o, v_num(w));
            el_push(es, o, v_num(h));
            el_push(es, o, v_num(z));
            el_push(es, o, v_bool(hidden));
            return v_obj(o), true;
        }
        layout_ensure(es, a1.k == VK_BOOL);
        var z = 1.0;
        if a2.k == VK_BOOL && truthy(es, a2) && n >= 0 && es.nodes[n].style >= 0 { z = st_zoom(es, es.nodes[n].style); }
        if es.placement_pending {
            let b = es.nodes[n].box;
            if b >= 0 && es.boxes[b].kind == BX_BLOCK && bx_sl_n(es, b) == 0 {
                let size = if truthy(es, a1) { es.boxes[b].w } else { es.boxes[b].h };
                // On the layout grid, snapping both edges cancels the origin.
                if snap(size) == size { return v_num(size / z), true; }
            }
            layout_place(es);
        }
        // An offset dimension needs just the untransformed border box.
        // Computing the scroll extent can walk the whole subtree.
        if a1.k == VK_BOOL {
            es.rect_flat = true;
            let r = node_rect(es, n);
            es.rect_flat = false;
            if truthy(es, a1) { return v_num((snap(r.x + r.w) - snap(r.x)) / z), true; }
            return v_num((snap(r.y + r.h) - snap(r.y)) / z), true;
        }
        let o = array_new(es);
        let b = es.nodes[n].box;
        // Reveal and snap start at documentElement even in quirks mode,
        // where the DOM exposes the viewport metrics on body instead.
        if n == scroll_node(es) || a1.k == VK_STR && n == doc_element(es) {
            // Scroll alignment uses the space inside the gutters. Viewport
            // metrics exposed to script continue to include them.
            if a1.k == VK_STR && es.root_box >= 0 {
                el_push(es, o, v_num(es.icb.w)); el_push(es, o, v_num(es.icb.h));
                el_push(es, o, v_num(es.icb.y)); el_push(es, o, v_num(es.icb.x));
            } else {
                el_push(es, o, v_num(es.vw)); el_push(es, o, v_num(es.vh)); el_push(es, o, v_int(0)); el_push(es, o, v_int(0));
            }
            el_push(es, o, v_num(es.doc_w)); el_push(es, o, v_num(es.doc_h)); el_push(es, o, v_num(es.doc_sy)); el_push(es, o, v_num(es.doc_sx));
            el_push(es, o, v_int(0)); el_push(es, o, v_int(0));
            el_push(es, o, v_num(if es.doc_back { es.icb.w - es.doc_w } else { 0.0 }));
            el_push(es, o, v_num(if es.doc_up { es.icb.h - es.doc_h } else { 0.0 }));
            return v_obj(o), true;
        }
        es.rect_flat = true;
        let flat = node_rect(es, n);
        es.rect_flat = false;
        let fw = snap(flat.x + flat.w) - snap(flat.x);
        let fh = snap(flat.y + flat.h) - snap(flat.y);
        if es.realms[es.shown].layout_off {
            for i in 3 {
                el_push(es, o, v_num(fw)); el_push(es, o, v_num(fh));
                if i < 2 { el_push(es, o, v_int(0)); el_push(es, o, v_int(0)); }
            }
            return v_obj(o), true;
        }
        if b < 0 || es.boxes[b].kind == BX_INLINE { for i in 8 { el_push(es, o, v_int(0)); } el_push(es, o, v_num(fw)); el_push(es, o, v_num(fh)); return v_obj(o), true; }
        let x = es.boxes[b];
        // all of a table counts
        let whole = x.kind == BX_TABLE;
        let g = box_gutters(es, x);
        let field = x.ctl == CT_TEXT && date_kind(es,n) == 0;
        let vertical_field = field && writing_axis(s_kw(es, x.st, X_WRITING_MODE)) != 0;
        let client_w, client_h = unfragmented_size(es, x);
        let cw = if field && !vertical_field { max(0.0,client_w-hedge(es,b)) } else if whole { client_w } else { max(0.0, client_w - lb_bl(es, x) - lb_br(es, x) - ((g.l + g.r) as f64)) };
        let ch = if vertical_field { max(0.0, client_h-vedge(es,b)) } else if whole { client_h } else { max(0.0, client_h - lb_bt(es, x) + lb_leg(es, x) - lb_bb(es, x) - ((g.t + g.b) as f64)) };
        // Observers need the effective clip, without changing client dimensions.
        if a2.k == VK_NUM && a2.n == 1.0 {
            let m = clip_margins(es, b);
            el_push(es, o, v_num(cw + m[1] + m[3])); el_push(es, o, v_num(ch + m[0] + m[2]));
            el_push(es, o, v_num((if whole { 0.0 } else { lb_bt(es, x) - lb_leg(es, x) + (g.t as f64) + (if vertical_field { lb_pt(es,x) } else { 0.0 }) }) - m[0]));
            el_push(es, o, v_num((if whole { 0.0 } else { lb_bl(es, x) + (g.l as f64) + (if field && !vertical_field { lb_pl(es,x) } else { 0.0 }) }) - m[3]));
            return v_obj(o), true;
        }
        var sw = lb_sw(es, x);
        var sh = lb_sh(es, x);
        // Viewport metrics were returned above for the scrolling element.
        // In quirks mode the root itself can have a different scroll area.
        if vertical_field { sw = cw; }
        else if field { sh = ch; }
        else if x.ctl != CT_AREA && (!clips_content(es, b) || x.kind == BX_REPL) {
            let mr, mb = visible_extent(es, b);
            sw = max(cw, mr - x.ax - lb_bl(es, x));
            sh = max(ch, mb - x.ay - lb_bt(es, x));
            if x.kind == BX_GRID && !x.vertical_stack && is_rtl(es, b) {
                sw = max(cw, x.ax + x.w - lb_br(es, x) - reverse_edge(es, b, true));
            }
            if x.vertical_stack {
                if x.back & 1 != 0 { sw = max(cw, x.ax + x.w - lb_br(es, x) - reverse_edge(es, b, true)); }
                if x.back & 2 != 0 { sh = max(ch, x.ay + x.h - lb_bb(es, x) - reverse_edge(es, b, false)); }
            }
        }
        el_push(es, o, v_num(cw)); el_push(es, o, v_num(ch)); el_push(es, o, v_num(if whole { 0.0 } else { lb_bt(es, x) - lb_leg(es, x) + (g.t as f64) + (if vertical_field { lb_pt(es,x) } else { 0.0 }) })); el_push(es, o, v_num(if whole { 0.0 } else { lb_bl(es, x) + (g.l as f64) + (if field && !vertical_field { lb_pl(es,x) } else { 0.0 }) }));
        el_push(es, o, v_num(sw)); el_push(es, o, v_num(sh)); el_push(es, o, v_num(nd_sy(es, n))); el_push(es, o, v_num(nd_sx(es, n)));
        el_push(es, o, v_num(fw)); el_push(es, o, v_num(fh));
        el_push(es, o, v_num(if (x.back & 1) != 0 { cw - sw } else { 0.0 })); el_push(es, o, v_num(if (x.back & 2) != 0 { ch - sh } else { 0.0 }));
        return v_obj(o), true;
    }
    if id == 1454 {
        let moved = scroll_set(es, n, a1.n, a2.n);
        snap_after_scroll(es, n);
        return v_bool(moved), true;
    }
    if id == 1573 { // selectedText(): what of this is selected, as it reads
        style_now(es);
        let u0 = es.units.len;
        var t = InnerT { u0: u0, selection_root: n };
        es.inner_sel = true;
        inner_walk(es, n, -1, t);
        es.inner_sel = false;
        return v_str(str_from_tail(es, u0)), true;
    }
    if id == 1458 { return v_str(inner_text(es, n)), true; }
    if id == 1461 {
        peek_inside(es, n);
        let mark = es.rect_out.len;
        text_rects(es, n, a1.n as! i64, a2.n as! i64);
        return rects_array(es, mark), true;
    }
    return v_undef(), true;
}
// Is n, if it's in a document, somewhere that could be shown?
fn in_flat_tree(es: Es&, n: i64) -> bool {
    var c = n;
    while c >= 0 {
        let p = es.nodes[c].parent;
        if p < 0 { c = nd_host(es, c); continue; }
        if es.nodes[p].kind == NK_ELEMENT {
            if nd_shadow(es, p) >= 0 && slot_of(es, c) < 0 { return false; }
            if es.nodes[p].name == A_SLOT && es.nodes[p].ns == 0 {
                // what a slot holds is only there for want of something else
                let sr = node_root(es, p);
                let h = nd_host(es, sr);
                if h >= 0 && nd_slot_manual(es, sr) {
                    let s0 = nd_slot_start(es, p);
                    let sn = nd_slot_len(es, p);
                    for i in sn {
                        let k = es.slot_pool[s0 + i];
                        if k >= 0 && k < es.nodes.len && es.nodes[k].parent == h && nd_slot_node(es, k) == p { return false; }
                    }
                } else {
                    var k: i64 = -1;
                    if h >= 0 { k = es.nodes[h].first; }
                    let nm = attr_get(es, p, A_NAME_ATTR);
                    let named = nm >= 0 && es.strs[nm].len > 0;
                    while k >= 0 {
                        if is_text(es.nodes[k].kind) && !named || es.nodes[k].kind == NK_ELEMENT && slot_of(es, k) == p { return false; }
                        k = es.nodes[k].next;
                    }
                }
            }
        }
        c = p;
    }
    return true;
}
// A continuation occupies its column even if the inline clip
// leaves only a narrow strip of the descendant visible.
fn column_right(es: const Es&, b: i64, left: f64) -> f64 {
    if bx_cr_n(es, b) != 1 { return -1.0e9; }
    let run = es.col_runs[lb_cr(es, es.boxes[b])];
    if run.n <= 1 || run.pitch <= 0.0 || es.boxes[b].vertical_stack { return -1.0e9; }
    return left + run.x + ((run.n - 1) as f64) * run.pitch + run.w;
}
// Both scrollports and overflow:visible boxes expose scrollWidth.
fn scroll_right(f: const Frag&) -> f64 { return f.x + f.w - max(0.0, f.hang as f64); }
// How far the contents of a box that doesn't clip them reach, with its
// padding around those in the flow.
fn visible_extent(es: const Es&, b: i64) -> f64, f64 {
    let x = es.boxes[b];
    var mr = max(x.ax + lb_bl(es, x), column_right(es, b, x.ax));
    var mb = x.ay + lb_bt(es, x);
    for i in x.f0..x.f0 + x.fn_ {
        let f = es.frags[i];
        if f.k != 1 { continue; }
        mr = max(mr, es.boxes[f.box].ax + scroll_right(f));
        mb = max(mb, es.boxes[f.box].ay + f.y + f.h);
    }
    if x.kind == BX_REPL { return mr, mb; }
    // An absolutely positioned descendant contributes only when its
    // containing block lies inside the box being measured.
    let inside = positioned(es, b) || holds_fixed(es, b);
    var c = x.first;
    while c >= 0 {
        let k = es.boxes[c];
        if k.out != 4 && (k.out != 3 || inside) {
            let r, d = content_extent(es, c, false, inside);
            mr = max(mr, r);
            mb = max(mb, d);
            if k.out < 3 && k.kind != BX_TEXT && k.kind != BX_INLINE && k.kind != BX_BR {
                mr = max(mr, x.ax + k.x + k.w + lb_mr(es, k) + lb_pr(es, x));
                var under = trailing_margin(es, b, c);
                // a margin that collapses through the bottom is outside
                if lb_pb(es, x) == 0.0 && lb_bb(es, x) == 0.0 && !is_bfc(es, b) { under = 0.0; }
                mb = max(mb, x.ay + lb_cdy(es, x) + k.y + k.h + under + lb_pb(es, x));
            }
        }
        c = k.next;
    }
    return mr, mb;
}
// How far b's contents reach (document coordinates).
recursive fn content_extent(es: const Es&, b: i64, continuous: bool, inside: bool = false) -> f64, f64 {
    let x = es.boxes[b];
    var w = x.w; var h = x.h;
    if continuous {
        let width, height = unfragmented_size(es, x);
        w = width; h = height;
    }
    var mr = x.ax + w;
    var mb = x.ay + h;
    if x.kind == BX_TEXT || x.kind == BX_BR { return -1.0e9, -1.0e9; }
    if x.kind == BX_INLINE { mr = -1.0e9; mb = -1.0e9; }
    let clips = clips_content(es, b);
    let pass_x = !clips || visible_axis(es, b, X_OVERFLOW_X);
    let pass_y = !clips || visible_axis(es, b, X_OVERFLOW_Y);
    if !pass_x && !pass_y { return mr, mb; }
    mr = max(mr, column_right(es, b, x.ax));
    for i in x.f0..x.f0 + x.fn_ {
        let f = es.frags[i];
        if f.k != 1 { continue; }
        mr = max(mr, es.boxes[f.box].ax + scroll_right(f));
        mb = max(mb, es.boxes[f.box].ay + f.y + f.h);
    }
    if x.kind == BX_REPL || !x.anon && x.st >= 0 && contained(es, x.st) & HOLD_LAYOUT != 0 { return mr, mb; }
    let contains = inside || positioned(es, b) || holds_fixed(es, b);
    var c = x.first;
    while c >= 0 {
        if es.boxes[c].out < 3 || es.boxes[c].out == 3 && !continuous && contains {
            let r, d = content_extent(es, c, continuous, contains);
            mr = max(mr, r);
            mb = max(mb, d);
        }
        c = es.boxes[c].next;
    }
    return if pass_x { mr } else { x.ax + w }, if pass_y { mb } else { x.ay + h };
}

// The snapped content box, before transforms, with padding and the
// cumulative CSS zoom from the same layout pass.
fn frame_metrics(es: Es&, n: i64) -> f64, f64, f64, bool {
    let parent_zoom = es.realms[es.shown].frame_zoom;
    var z = parent_zoom;
    var w = 0.0;
    var h = 0.0;
    let b = es.nodes[n].box;
    if b >= 0 && s_kw(es, es.boxes[b].st, X_CONTENT_VISIBILITY) != W_HIDDEN {
        let x = es.boxes[b];
        z *= st_zoom(es, x.st);
        let cw = x.w - lb_bl(es, x) - lb_br(es, x) - lb_pl(es, x) - lb_pr(es, x);
        let ch = x.h - lb_bt(es, x) - lb_bb(es, x) - lb_pt(es, x) - lb_pb(es, x);
        let area, _svg = embedded_svg_area(es, b, cw, ch);
        w = max(0.0, floor(area.w * parent_zoom + 0.5)) / z;
        h = max(0.0, floor(area.h * parent_zoom + 0.5)) / z;
    }
    return w, h, z, b < 0;
}
