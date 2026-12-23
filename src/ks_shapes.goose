// Floats that text wraps around by shape: shape-outside, shape-margin and
// shape-image-threshold.
import ks_paint;
import ks_draw;

// The length or number a kept property was given.
fn shape_number(es: Es&, st: i64, name: const u8[:], base: f64, other: f64) -> f64 {
    let v = style_kept_value(es, st, atom(es, name));
    if v.k != CV_STR { return other; }
    let mark = es.vt.len;
    let s = es.strs[v.s];
    css_tokens(es, s.start, s.start + s.len);
    var r = other;
    if es.vt.len == mark + 1 && es.vt[mark].t != VT_IDENT { let t = es.vt[mark]; r = css_calc_tok(es, t, fs_for(es, st), base); }
    es.vt.resize(mark);
    return r;
}
// A corner of the margin box follows the border box's, but turns sharp as
// its radius goes to zero.
fn margin_radius(r: f64, m: f64) -> f64 {
    if r <= 0.0 { return 0.0; }
    if m <= 0.0 || r >= m { return max(0.0, r + m); }
    let k = r / m - 1.0;
    return r + m * (1.0 + k * k * k);
}
// Layout runs lines from left to right and down. In a vertical writing mode
// shapes are still given as they appear, so this is how to turn between a
// margin box laid out w x h and the same box on the page.
struct Turn { on: bool = false, up: bool = false, back: bool = false, w: f64 = 0.0, h: f64 = 0.0 }
fn turn_out(t: const Turn&, x: f64, y: f64) -> f64, f64 {
    if !t.on { return x, y; }
    return if t.back { t.h - y } else { y }, if t.up { t.w - x } else { x };
}
fn turn_in(t: const Turn&, x: f64, y: f64) -> f64, f64 {
    if !t.on { return x, y; }
    return if t.up { t.w - y } else { y }, if t.back { t.h - x } else { x };
}
fn turn_rect(t: const Turn&, r: Rect) -> Rect {
    let x0, y0 = turn_out(t, r.x, r.y);
    let x1, y1 = turn_out(t, r.x + r.w, r.y + r.h);
    return Rect { x: min(x0, x1), y: min(y0, y1), w: abs_f(x1 - x0), h: abs_f(y1 - y0) };
}
// A box's edges as they appear on the page, clockwise from the top.
fn page_sides(turn: const Turn&, t: f64, r: f64, b: f64, l: f64) -> f64[4] {
    if !turn.on { return [t, r, b, l]; }
    return [if turn.up { r } else { l }, if turn.back { t } else { b }, if turn.up { l } else { r }, if turn.back { b } else { t }];
}
// The outline of box c on the page, where r is its border box.
fn outside_box(es: Es&, c: i64, r: Rect, word: i64, turn: const Turn&) -> Shape {
    let q = es.boxes[c];
    let s = box_corners(es, q.st, Shape { x0: r.x, y0: r.y, x1: r.x + r.w, y1: r.y + r.h }, r.w, r.h, 1.0);
    if word >= 0 && str_eq_ascii(es, word, "border-box") { return s; }
    let e = page_sides(turn, lb_bt(es, q), lb_br(es, q), lb_bb(es, q), lb_bl(es, q));
    if word >= 0 && str_eq_ascii(es, word, "half-border-box") { return shape_inset(s, 0.0, e[0] / 2.0, e[1] / 2.0, e[2] / 2.0, e[3] / 2.0); }
    if word >= 0 && str_eq_ascii(es, word, "padding-box") { return shape_inset(s, 0.0, e[0], e[1], e[2], e[3]); }
    if word >= 0 && str_eq_ascii(es, word, "content-box") {
        let p = page_sides(turn, lb_pt(es, q), lb_pr(es, q), lb_pb(es, q), lb_pl(es, q));
        return shape_inset(s, 0.0, e[0] + p[0], e[1] + p[1], e[2] + p[2], e[3] + p[3]);
    }
    let g = page_sides(turn, lb_mt(es, q), lb_mr(es, q), lb_mb(es, q), lb_ml(es, q));
    var m = s;
    m.x0 -= g[3]; m.y0 -= g[0]; m.x1 += g[1]; m.y1 += g[2];
    m.tl = margin_radius(s.tl, g[3]); m.tlv = margin_radius(s.tlv, g[0]);
    m.tr = margin_radius(s.tr, g[1]); m.trv = margin_radius(s.trv, g[0]);
    m.br = margin_radius(s.br, g[1]); m.brv = margin_radius(s.brv, g[2]);
    m.bl = margin_radius(s.bl, g[3]); m.blv = margin_radius(s.blv, g[2]);
    return m;
}
// Where a picture stretched over r is more opaque than the threshold, as
// the left and right end of each row of pixels. False until it has loaded.
fn outside_picture(es: Es&, st: i64, tok: VTok, source: i64, r: Rect, threshold: f64, turn: const Turn&) -> bool {
    let pic = pic_of(es, tok, true, st, source);
    let w = r0(r.w) as! i64; let h = r0(r.h) as! i64;
    if pic.k == 0 || w <= 0 || h <= 0 || w * h > 16000000 { return false; }
    if pic.k != 1 && pic.k != 3 { return false; }
    var g = Grad { k: 0, rep: false, x: 0.0, y: 0.0, dx: 0.0, dy: 0.0 };
    let page = turn_rect(turn, r);
    if pic.k == 3 {
        // Layout is in CSS pixels, whatever scale was painted at last.
        let scale = es.p_s;
        es.p_s = 1.0;
        g = grad_parse(es, tok, page.w, page.h, st);
        es.p_s = scale;
        if es.gstops.len == 0 { return false; }
    }
    let m = if pic.k == 1 { es.imgs[pic.img] } else { Img { w: 1, h: 1, at: 0, room: 0 } };
    let kx = m.w as f64 / page.w; let ky = m.h as f64 / page.h;
    let least = threshold * 255.0;
    for j in h {
        var a: i64 = -1;
        var b: i64 = -1;
        for i in w {
            let px, py = turn_out(turn, r.x + i as f64 + 0.5, r.y + j as f64 + 0.5);
            let u = px - page.x; let v = py - page.y;
            var alpha = 0.0;
            if pic.k == 3 { alpha = (grad_at(es, g, u, v) & 255) as f64; }
            else { let c, cover = img_at(es, m, u * kx, v * ky, kx, ky, kx <= 1.0 && ky <= 1.0); alpha = (c & 255) as f64 * cover; }
            if alpha > least { if a < 0 { a = i; } b = i + 1; }
        }
        if a < 0 { continue; }
        let top = r.y + j as f64;
        shape_edge(es, r.x + a as f64, top, r.x + a as f64, top + 1.0);
        shape_edge(es, r.x + b as f64, top, r.x + b as f64, top + 1.0);
    }
    return true;
}
fn shape_edge(es: Es&, x0: f64, y0: f64, x1: f64, y1: f64) {
    if y0 <= y1 { es.shape_edges.push(x0); es.shape_edges.push(y0); es.shape_edges.push(x1); es.shape_edges.push(y1); }
    else { es.shape_edges.push(x1); es.shape_edges.push(y1); es.shape_edges.push(x0); es.shape_edges.push(y0); }
}
// Adds what lines wrap around for float c, laid out w x h with its
// margins, to es.shape_edges, from its margin box's corner. Without a
// shape the margin box itself is the exclusion.
fn float_shape(es: Es&, c: i64, cw: f64, f: FloatB&) {
    let st = es.boxes[c].st;
    if st < 0 || es.boxes[c].anon { return; }
    let v = style_kept_value(es, st, atom(es, "shape-outside"));
    if v.k != CV_STR { return; }
    if es.floats.len == 0 { es.shape_edges.clear(); }
    let mark = es.vt.len;
    let text = es.strs[v.s];
    css_tokens(es, text.start, text.start + text.len);
    let end = es.vt.len;
    var word: i64 = -1;
    var fun: i64 = -1;
    var ok = end > mark && end <= mark + 2;
    for i in mark..end {
        let t = es.vt[i];
        if t.t == VT_IDENT && word < 0 { word = t.s; } else if t.t == VT_FUNC && fun < 0 { fun = i; } else { ok = false; }
    }
    if ok && fun < 0 {
        ok = str_eq_ascii(es, word, "margin-box") || str_eq_ascii(es, word, "border-box") || str_eq_ascii(es, word, "padding-box") ||
            str_eq_ascii(es, word, "content-box") || str_eq_ascii(es, word, "half-border-box");
    }
    let q = es.boxes[c];
    let r = Rect { x: lb_ml(es, q), y: lb_mt(es, q), w: q.w, h: q.h };
    let from = es.shape_edges.len;
    let turn = Turn { on: es.axis_box >= 0, up: es.axis_lr && es.axis_sideways, back: !es.axis_lr, w: f.x1 - f.x0, h: f.y1 - f.y0 };
    let basic = ok && fun >= 0 && basic_shape_ok(es, es.vt[fun]);
    if ok && fun >= 0 && !basic {
        let t = es.vt[fun];
        ok = word < 0 && (str_eq_ascii(es, t.s, "url") || is_gradient(es, t.s) || css_is_set(es, t));
        if ok {
            let threshold = shape_number(es, st, "shape-image-threshold", 1.0, 0.0);
            let source = dict_or(es.css_img_seen, (es.doc << 32) | v.s as i64, -1);
            ok = outside_picture(es, st, t, source, box_part(es, c, r, 2), max(0.0, min(1.0, threshold)), turn);
        }
    } else if ok {
        let saved = es.pm;
        let at = path_start(es);
        // Curves are cut up finely enough for a circle to end where it should.
        es.pm = [16.0, 0.0, 0.0, 16.0, 0.0, 0.0];
        let o = outside_box(es, c, turn_rect(turn, r), word, turn);
        if basic {
            let t = es.vt[fun];
            let _odd = path_basic(es, t, Rect { x: o.x0, y: o.y0, w: o.x1 - o.x0, h: o.y1 - o.y0 }, st);
        } else { path_shape(es, o); }
        cv_flatten(es, at, es.cv_num.len - at, true);
        es.cv_num.resize(at);
        es.pm = saved;
        var left = 1.0e18; var right = -1.0e18; var top = 1.0e18; var bottom = -1.0e18;
        var i: i64 = 0;
        while i + 3 < es.segs.len {
            var x0 = es.segs[i] / 16.0; var y0 = es.segs[i + 1] / 16.0; var x1 = es.segs[i + 2] / 16.0; var y1 = es.segs[i + 3] / 16.0;
            x0, y0 = turn_in(turn, x0, y0); x1, y1 = turn_in(turn, x1, y1);
            shape_edge(es, x0, y0, x1, y1);
            left = min(left, min(x0, x1)); right = max(right, max(x0, x1)); top = min(top, min(y0, y1)); bottom = max(bottom, max(y0, y1));
            i += 4;
        }
        // Nothing wraps around a shape without an area, even with a margin.
        if right <= left || bottom <= top { es.shape_edges.resize(from); }
        es.segs.clear();
    }
    es.vt.resize(mark);
    if !ok { return; }
    f.from = from;
    f.end = es.shape_edges.len;
    f.margin = max(0.0, shape_number(es, st, "shape-margin", cw, 0.0));
}
fn basic_shape_ok(es: Es&, t: VTok) -> bool {
    let known = str_eq_ascii(es, t.s, "circle") || str_eq_ascii(es, t.s, "ellipse") || str_eq_ascii(es, t.s, "inset") ||
        str_eq_ascii(es, t.s, "polygon") || str_eq_ascii(es, t.s, "path") || str_eq_ascii(es, t.s, "shape") ||
        str_eq_ascii(es, t.s, "rect") || str_eq_ascii(es, t.s, "xywh");
    return known;
}
// How far from left to right float f's shape reaches between y and y + h
// from its top, or no reach at all.
fn shape_reach(es: const Es&, f: const FloatB&, y: f64, h: f64) -> bool, f64, f64 {
    let q = y + h;
    let m = f.margin;
    var a = 1.0e18;
    var b = -1.0e18;
    var i = f.from;
    while i < f.end {
        let x0 = es.shape_edges[i]; let y0 = es.shape_edges[i + 1]; let x1 = es.shape_edges[i + 2]; let y1 = es.shape_edges[i + 3];
        i += 4;
        if y1 <= y - m || y0 >= q + m { continue; }
        let flat = y1 - y0 < 1.0e-9;
        let k = if flat { 0.0 } else { (x1 - x0) / (y1 - y0) };
        if y0 < q && y1 > y {
            let u = x0 + k * (max(y0, y) - y0); let v = if flat { x1 } else { x0 + k * (min(y1, q) - y0) };
            a = min(a, min(u, v) - m); b = max(b, max(u, v) + m);
        }
        if m <= 0.0 { continue; }
        // The parts above and below reach in with a circle around each
        // point. That reach is greatest where the circle's slope is the edge's.
        let steep = k * m / sqrt(1.0 + k * k);
        for side in 2 {
            let near = if side == 0 { max(0.0, y - y1) } else { max(0.0, y0 - q) };
            let far = min(m, if side == 0 { y - y0 } else { y1 - q });
            if far < near || near >= m { continue; }
            if flat {
                let d = sqrt(m * m - near * near);
                a = min(a, min(x0, x1) - d); b = max(b, max(x0, x1) + d);
                continue;
            }
            let sign = if side == 0 { -1.0 } else { 1.0 };
            let edge = if side == 0 { x0 + k * (y - y0) } else { x0 + k * (q - y0) };
            let d0 = max(near, min(far, sign * steep));
            let d1 = max(near, min(far, 0.0 - sign * steep));
            b = max(b, edge + sign * k * d0 + sqrt(max(0.0, m * m - d0 * d0)));
            a = min(a, edge + sign * k * d1 - sqrt(max(0.0, m * m - d1 * d1)));
        }
    }
    // Layout works in 64ths of a pixel.
    return b >= a, floor(a * 64.0 + 0.5) / 64.0, floor(b * 64.0 + 0.5) / 64.0;
}
// Between what lines y to y + h of the current block lie: the margin boxes
// of floats, or their shapes.
fn line_band(es: const Es&, y: f64, height: f64, cw: f64) -> f64, f64 {
    // A line of no height still begins beside a float.
    let h = max(height, 1.0 / 64.0);
    var l = 0.0;
    var r = cw;
    for i in es.fl_mark..es.floats.len {
        let f = es.floats[i];
        if f.y1 - es.bfc_y <= y + 0.001 || f.y0 - es.bfc_y >= y + h { continue; }
        var x0 = f.x0; var x1 = f.x1;
        if f.from >= 0 {
            let any, a, b = shape_reach(es, f, y + es.bfc_y - f.y0, h);
            if !any { continue; }
            x0 = min(f.x1, max(f.x0, f.x0 + a)); x1 = max(f.x0, min(f.x1, f.x0 + b));
        }
        if f.left { l = max(l, x1 - es.bfc_x); } else { r = min(r, x0 - es.bfc_x); }
    }
    return l, r;
}
// Is there a float with a shape beside y?
fn shape_beside(es: const Es&, y: f64) -> bool {
    for i in es.fl_mark..es.floats.len {
        let f = es.floats[i];
        if f.from >= 0 && f.y1 - es.bfc_y > y + 0.001 { return true; }
    }
    return false;
}
