// CSS motion paths: where offset-path puts an element, and how it is turned.
import ks_place;
import ks_draw;
import ks_paint;
import ks_svg;
import ks_css;

const MO_PATH: i64 = 0;
const MO_DISTANCE: i64 = 1;
const MO_ROTATE: i64 = 2;
const MO_ANCHOR: i64 = 3;
const MO_POSITION: i64 = 4;
// Paths are walked in sixteenths of a pixel, so curves stay close.
const MO_FINE: f64 = 16.0;

// The point the anchor goes to, from the element's own corner, and the turn
// about it in degrees.
struct Motion { on: bool = false, x: f64 = 0.0, y: f64 = 0.0, turn: f64 = 0.0 }

fn motion_path_word(es: const Es&, t: VTok) -> bool {
    if t.t == VT_FUNC {
        for name in ["ray", "url", "path", "shape", "circle", "ellipse", "inset", "polygon", "rect", "xywh"] { if str_eq_ascii(es, t.s, name) { return true; } }
        return false;
    }
    return t.t == VT_IDENT && (t.s == W_NONE || motion_box_word(es, t.s));
}
fn motion_box_word(es: const Es&, s: i64) -> bool {
    for name in ["border-box", "padding-box", "content-box", "fill-box", "stroke-box", "view-box"] { if str_eq_ascii(es, s, name) { return true; } }
    return false;
}
fn motion_turn_word(es: const Es&, t: VTok) -> bool {
    if t.t == VT_IDENT { return t.s == W_AUTO || str_eq_ascii(es, t.s, "reverse"); }
    return t.t == VT_DIM && (t.s == U_DEG || t.s == U_GRAD || t.s == U_RAD || t.s == U_TURN);
}
// The tokens of one longhand, from its own declaration or from `offset`,
// whichever is later. The caller takes them off es.vt again.
fn motion_part(es: Es&, st: i64, what: i64) -> i64, i64 {
    let name = if what == MO_PATH { W_OFFSET_PATH } else if what == MO_DISTANCE { W_OFFSET_DISTANCE } else if what == MO_ROTATE { W_OFFSET_ROTATE }
        else if what == MO_ANCHOR { W_OFFSET_ANCHOR } else { W_OFFSET_POSITION };
    let at = es.vt.len;
    let v, _owner = style_kept(es, es.cvars[..], es.styles[..], st, [name, W_OFFSET], false, false);
    if v < 0 || es.cvars[v].val < 0 { return at, at; }
    let s = es.strs[es.cvars[v].val];
    css_tokens(es, s.start, s.start + s.len);
    let end = es.vt.len;
    if es.cvars[v].name != W_OFFSET { return at, end; }
    let slash = tok_char(es, at, end, '/');
    if what == MO_ANCHOR { return min(slash + 1, end), end; }
    var path = at;
    while path < slash && !motion_path_word(es, es.vt[path]) { path += 1; }
    if what == MO_POSITION { return at, path; }
    var rest = path;
    while rest < slash && motion_path_word(es, es.vt[rest]) { rest += 1; }
    if what == MO_PATH { return path, rest; }
    // The distance and the turn come in either order.
    var a = rest;
    while a < slash && !motion_turn_word(es, es.vt[a]) { a += 1; }
    var b = a;
    while b < slash && motion_turn_word(es, es.vt[b]) { b += 1; }
    if what == MO_ROTATE { return a, b; }
    if a > rest { return rest, a; }
    return b, slash;
}
fn motion_length(es: Es&, st: i64, whole: f64) -> f64 {
    let mark = es.vt.len;
    let lo, hi = motion_part(es, st, MO_DISTANCE);
    var d = 0.0;
    let fs = fs_for(es, st);
    if lo < hi { let t = es.vt[lo]; d = css_finite(css_calc_tok(es, t, fs, whole)); }
    es.vt.resize(mark);
    return d;
}
// The turn for a path that goes `along` degrees where the element is.
fn motion_turn(es: Es&, st: i64, along: f64) -> f64 {
    let mark = es.vt.len;
    let lo, hi = motion_part(es, st, MO_ROTATE);
    var turn = 0.0;
    var follows = lo == hi;
    let fs = fs_for(es, st);
    for i in lo..hi {
        let t = es.vt[i];
        if t.t == VT_IDENT { follows = true; if t.s != W_AUTO { turn += 180.0; } }
        else { turn += css_finite(tm_turn(es, t, fs)); }
    }
    es.vt.resize(mark);
    return if follows { along + turn } else { turn };
}
// Where the anchor is, from the corner of a w x h box; or (ox, oy), the
// transform's own origin.
fn motion_anchor(es: Es&, st: i64, ox: f64, oy: f64, r: Rect) -> f64, f64 {
    let mark = es.vt.len;
    let lo, hi = motion_part(es, st, MO_ANCHOR);
    var x = ox; var y = oy;
    if lo < hi && !(es.vt[lo].t == VT_IDENT && es.vt[lo].s == W_AUTO) {
        let fs = fs_for(es, st);
        let px, py = place_at(es, lo, hi, fs, r.w, r.h);
        x = r.x + px; y = r.y + py;
    }
    es.vt.resize(mark);
    return x, y;
}
// How long a ray from (x, y) of r is, before the element is kept inside.
fn ray_length(es: const Es&, size: i64, r: Rect, x: f64, y: f64, dx: f64, dy: f64) -> f64 {
    if size >= 0 && !str_eq_ascii(es, es.vt[size].s, "sides") { return reach_of(es, es.vt[size], r, x, y, 0); }
    if size < 0 { return min(min(abs_f(x), abs_f(r.w - x)), min(abs_f(y), abs_f(r.h - y))); }
    if x < 0.0 || y < 0.0 || x > r.w || y > r.h { return 0.0; }
    var d = 1.0e30;
    if dx > 1.0e-12 { d = min(d, (r.w - x) / dx); } else if dx < -1.0e-12 { d = min(d, (0.0 - x) / dx); }
    if dy > 1.0e-12 { d = min(d, (r.h - y) / dy); } else if dy < -1.0e-12 { d = min(d, (0.0 - y) / dy); }
    return max(0.0, d);
}
// The point and direction `offset-distance` along the path at the end of
// es.cv_num, which it takes off.
fn motion_walk(es: Es&, st: i64, from: i64, loops: bool) -> Motion {
    var m = Motion { on: true };
    if es.cv_num.len < from + 3 { es.cv_num.resize(from); return m; }
    m.x = es.cv_num[from + 1]; m.y = es.cv_num[from + 2];
    var closed = loops;
    var i = from;
    while i < es.cv_num.len { let op = es.cv_num[i]; closed = loops || op == 4.0; i += cv_args(op) + 1; }
    // At the very start a curve goes where its first control point is.
    var hx = 0.0; var hy = 0.0;
    i = from + 4;
    while i + 1 < es.cv_num.len && hx == 0.0 && hy == 0.0 {
        hx = es.cv_num[i] - m.x; hy = es.cv_num[i + 1] - m.y;
        if es.cv_num[from + 3] != 3.0 && es.cv_num[from + 3] != 2.0 { break; }
        i += 2;
        if i >= from + 4 + cv_args(es.cv_num[from + 3]) { break; }
    }
    cv_flatten(es, from, es.cv_num.len - from, false);
    es.cv_num.resize(from);
    let whole = segs_length(es);
    var d = motion_length(es, st, whole / MO_FINE) * MO_FINE;
    if closed && whole > 0.0 { d = d - floor(d / whole) * whole; }
    d = min(max(d, 0.0), whole);
    let start = d == 0.0;
    var dx = 0.0; var dy = 0.0;
    i = 0;
    while i + 3 < es.segs.len {
        let a = es.segs[i]; let b = es.segs[i + 1];
        let vx = es.segs[i + 2] - a; let vy = es.segs[i + 3] - b;
        i += 4;
        if a != a { continue; }
        let l = sqrt(vx * vx + vy * vy);
        if l == 0.0 { continue; }
        dx = vx; dy = vy;
        let t = min(1.0, d / l);
        m.x = a + t * vx; m.y = b + t * vy;
        if d <= l { break; }
        d -= l;
    }
    if start && (hx != 0.0 || hy != 0.0) { dx = hx; dy = hy; }
    m.x = m.x / MO_FINE; m.y = m.y / MO_FINE;
    if dy == 0.0 { m.turn = if dx < 0.0 { 180.0 } else { 0.0 }; }
    else if dx == 0.0 { m.turn = if dy < 0.0 { -90.0 } else { 90.0 }; }
    else { m.turn = m_atan2(dy, dx) * 180.0 / D_PI; }
    return m;
}
// Works out st's motion. `area` is the border box of cb, the containing box,
// or of what stands for it without one; own is the element's.
fn motion_of(es: Es&, st: i64, cb: i64, area: Rect, own: Rect) -> Motion {
    let mark = es.vt.len;
    let lo, hi = motion_part(es, st, MO_PATH);
    var word: i64 = -1;
    var fun: i64 = -1;
    for i in lo..hi { if es.vt[i].t == VT_IDENT { word = es.vt[i].s; } else if es.vt[i].t == VT_FUNC && fun < 0 { fun = i; } }
    if fun < 0 && (word < 0 || word == W_NONE) { es.vt.resize(mark); return Motion {}; }
    let fs = fs_for(es, st);
    es.cx_st = st; es.cx_lh = st; es.cx_node = es.styles[st].node;
    let r = if cb >= 0 { reference_rect(es, cb, area, word) } else { area };
    // Rays and round shapes without a place of their own start here.
    var sx = r.w / 2.0; var sy = r.h / 2.0;
    let plo, phi = motion_part(es, st, MO_POSITION);
    if plo < phi {
        let t = es.vt[plo];
        if t.t == VT_IDENT && t.s == W_AUTO { sx = own.x - r.x; sy = own.y - r.y; }
        else if t.t != VT_IDENT || t.s != W_NORMAL { let px, py = place_at(es, plo, phi, fs, r.w, r.h); sx = px; sy = py; }
    }
    es.vt.resize(phi);
    if fun >= 0 && str_eq_ascii(es, es.vt[fun].s, "ray") {
        let q = es.vt[fun];
        let at = es.vt.len;
        css_tokens(es, q.lo, q.hi);
        let end = es.vt.len;
        let place = tok_find(es, at, end, "at");
        if place + 1 < end { let px, py = place_at(es, place + 1, end, fs, r.w, r.h); sx = px; sy = py; }
        var size: i64 = -1;
        var angle = 0.0;
        var inside = false;
        for i in at..place {
            let t = es.vt[i];
            if t.t != VT_IDENT { angle = css_finite(tm_turn(es, t, fs)); }
            else if str_eq_ascii(es, t.s, "contain") { inside = true; }
            else { size = i; }
        }
        let dx, dy = turn_pair(angle - 90.0);
        var whole = ray_length(es, size, r, sx, sy, dx, dy);
        if inside { whole = max(0.0, whole - max(own.w, own.h) / 2.0); }
        let d = motion_length(es, st, whole);
        es.vt.resize(mark);
        return Motion { on: true, x: r.x + sx + dx * d - own.x, y: r.y + sy + dy * d - own.y, turn: motion_turn(es, st, angle - 90.0) };
    }
    let pm = es.pm; let sw = es.svg_w; let sh = es.svg_h;
    let px = es.p_x; let py = es.p_y; let ps = es.p_s; let exact = es.p_exact;
    es.p_x = 0.0; es.p_y = 0.0; es.p_s = MO_FINE; es.p_exact = false;
    let from = path_start(es);
    // A path in the element's own coordinates says nothing of the page's.
    var local = false;
    // Chromium goes round every shape again, even one shape() leaves open.
    var loops = false;
    if fun >= 0 {
        let t = es.vt[fun];
        if str_eq_ascii(es, t.s, "url") {
            let n = es.styles[st].node as i64;
            let target = if n >= 0 { svg_ref(es, n, t.lo, t.hi) } else { -1 };
            if target >= 0 && es.nodes[target].ns == 1 && svg_is_shape(es, target) {
                svg_info_space(es, target);
                es.pm = [MO_FINE, 0.0, 0.0, MO_FINE, r.x * MO_FINE, r.y * MO_FINE];
                svg_outline(es, target);
            } else { local = true; }
        }
        else if str_eq_ascii(es, t.s, "path") {
            local = true;
            path_basic(es, t, Rect { x: 0.0, y: 0.0, w: r.w, h: r.h }, st);
        }
        else {
            loops = true;
            es.shape_from = true; es.shape_x = sx; es.shape_y = sy;
            path_basic(es, t, r, st);
            es.shape_from = false;
            // A circle of no size is still somewhere.
            if es.cv_num.len == from { path_move(es, r.x + sx, r.y + sy); }
        }
    }
    else if cb >= 0 {
        // The inner boxes keep the corners of the border box, as in Chromium.
        var s = box_shape(es, cb, area.x, area.y, area.w, area.h);
        s.x0 = r.x * MO_FINE; s.y0 = r.y * MO_FINE; s.x1 = (r.x + r.w) * MO_FINE; s.y1 = (r.y + r.h) * MO_FINE;
        // A square corner has no curve, so nothing starts after it.
        if s.tlk >= 8.0 { s.tl = 0.0; s.tlv = 0.0; }
        es.pm = [1.0, 0.0, 0.0, 1.0, 0.0, 0.0];
        path_shape(es, s);
    }
    else { path_rect(es, r.x, r.y, r.w, r.h); }
    var m = motion_walk(es, st, from, loops);
    es.pm = pm; es.svg_w = sw; es.svg_h = sh;
    es.p_x = px; es.p_y = py; es.p_s = ps; es.p_exact = exact;
    es.vt.resize(mark);
    if !local { m.x -= own.x; m.y -= own.y; }
    m.turn = motion_turn(es, st, m.turn);
    return m;
}
// Adds box b's motion to es.tm, which is about its transform's origin.
fn motion_matrix(es: Es&, b: i64) {
    let q = es.boxes[b];
    let cb = anchor_box_cb(es, b);
    let own = Rect { x: q.ax, y: q.ay, w: q.w, h: q.h };
    var area = Rect { x: 0.0, y: 0.0, w: es.vw, h: es.vh };
    if cb >= 0 { let c = es.boxes[cb]; area = Rect { x: c.ax, y: c.ay, w: c.w, h: c.h }; }
    let m = motion_of(es, q.st, cb, area, own);
    if !m.on { return; }
    es.tm_motion = true;
    let ox, oy = transform_origin(es, b);
    let part = if content_transform(es, q.st) { box_part(es, b, Rect { x: 0.0, y: 0.0, w: q.w, h: q.h }, 2) } else { Rect { x: 0.0, y: 0.0, w: q.w, h: q.h } };
    let ax, ay = motion_anchor(es, q.st, ox, oy, part);
    let c, s = turn_pair(m.turn);
    tm_mul(es, 1.0, 0.0, 0.0, 1.0, m.x - ox, m.y - oy);
    tm_mul(es, c, s, 0.0 - s, c, 0.0, 0.0);
    tm_mul(es, 1.0, 0.0, 0.0, 1.0, ox - ax, oy - ay);
}
// The same for an SVG element: (ox, oy) is where es.pm's origin has been
// moved to, and r is the element's reference box.
fn svg_css_motion(es: Es&, st: i64, ox: f64, oy: f64, r: Rect) {
    let area = Rect { x: 0.0, y: 0.0, w: es.svg_w, h: es.svg_h };
    let m = motion_of(es, st, -1, area, Rect { x: 0.0, y: 0.0, w: r.w, h: r.h });
    if !m.on { return; }
    let ax, ay = motion_anchor(es, st, ox, oy, r);
    let c, s = turn_pair(m.turn);
    pm_mul(es, 1.0, 0.0, 0.0, 1.0, m.x - ox, m.y - oy);
    pm_mul(es, c, s, 0.0 - s, c, 0.0, 0.0);
    pm_mul(es, 1.0, 0.0, 0.0, 1.0, ox - ax, oy - ay);
}
