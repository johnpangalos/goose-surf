// CSS Motion Path: what offset-path, offset-distance, offset-rotate,
// offset-anchor and offset-position say, as part of a box's transform.
// The declarations are kept beside the custom properties, as translate is.
import ks_place;

// The text of a kept property of style st, or -1 where it has its initial value.
fn offset_value(es: Es&, st0: i64, name: const u8[:]) -> i64 {
    let a = atom(es, name);
    var st = st0;
    while st >= 0 {
        let v = style_kept_value(es, st, a);
        if v.k != CV_STR { return -1; }
        let mark = es.vt.len;
        let s = es.strs[v.s];
        css_tokens(es, s.start, s.start + s.len);
        var word: i64 = -1;
        if es.vt.len == mark + 1 && es.vt[mark].t == VT_IDENT { word = es.vt[mark].s; }
        es.vt.resize(mark);
        if word >= 0 && name_is(es, word, "inherit") { st = es.styles[st].parent; continue; }
        if word >= 0 && (name_is(es, word, "initial") || name_is(es, word, "unset") || name_is(es, word, "revert") ||
            name_is(es, word, "revert-layer") || name_is(es, word, "none")) { return -1; }
        return v.s;
    }
    return -1;
}
// The tokens of a kept property's text, onto Es.vt.
fn offset_tokens(es: Es&, v: i64) {
    let s = es.strs[v];
    css_tokens(es, s.start, s.start + s.len);
}
// Called while b is placed, before its transform moves it from (ax, ay).
fn offset_note(es: Es&, b: i64, cb: i64, ax: f64, ay: f64) {
    if offset_value(es, es.boxes[b].st, "offset-path") < 0 { return; }
    var c = cb;
    if es.boxes[b].out < 3 { c = flow_cb(es, es.boxes[b].parent); }
    var x = 0.0; var y = 0.0;
    if c >= 0 { x = es.boxes[c].ax; y = es.boxes[c].ay; }
    else if es.boxes[b].out == 4 { x = es.doc_sx; y = es.doc_sy; }
    es.offset_refs.insert(b, OffsetRef { dx: x - ax, dy: y - ay, cb: c });
}

fn offset_line(out: f64[>..]&, x0: f64, y0: f64, x1: f64, y1: f64) { out.push(x0); out.push(y0); out.push(x1); out.push(y1); }
// A quarter or more of an ellipse, from angle a0 to a1 (degrees), as lines.
fn offset_arc(out: f64[>..]&, cx: f64, cy: f64, rx: f64, ry: f64, a0: f64, a1: f64, n: i64) {
    let c0, s0 = turn_pair(a0);
    var px = cx + rx * c0; var py = cy + ry * s0;
    for i in 1..n + 1 {
        let c, s = turn_pair(a0 + (a1 - a0) * (i as f64) / (n as f64));
        let x = cx + rx * c; let y = cy + ry * s;
        offset_line(out, px, py, x, y);
        px = x; py = y;
    }
}
fn offset_length(segs: const f64[:]) -> f64 {
    var l = 0.0;
    var i: i64 = 0;
    while i + 3 < segs.len {
        if segs[i] == segs[i] { let dx = segs[i + 2] - segs[i]; let dy = segs[i + 3] - segs[i + 1]; l += sqrt(dx * dx + dy * dy); }
        i += 4;
    }
    return l;
}
// The point d along the segments, and the way they go there.
fn offset_along(segs: const f64[:], d0: f64, x0: f64, y0: f64) -> f64, f64, f64, f64 {
    var d = d0;
    var x = x0; var y = y0; var tx = 1.0; var ty = 0.0;
    var i: i64 = 0;
    while i + 3 < segs.len {
        let a = segs[i]; let b = segs[i + 1];
        if a == a {
            let vx = segs[i + 2] - a; let vy = segs[i + 3] - b;
            let len = sqrt(vx * vx + vy * vy);
            if len > 0.0 {
                tx = vx; ty = vy;
                let t = min(1.0, d / len);
                x = a + t * vx; y = b + t * vy;
                if d <= len + 1.0e-7 { break; }
                d -= len;
            }
        }
        i += 4;
    }
    return x, y, tx, ty;
}
// How far along a path of this length offset-distance is.
fn offset_within(d: f64, length: f64, closed: bool) -> f64 {
    if !(length > 0.0) { return 0.0; }
    if !closed { return max(0.0, min(length, d)); }
    var r = fmod(d, length);
    if r < 0.0 { r += length; }
    return r;
}
// offset-distance, percentages being of length.
fn offset_distance(es: Es&, st: i64, fs: f64, length: f64) -> f64 {
    let v = offset_value(es, st, "offset-distance");
    if v < 0 { return 0.0; }
    let mark = es.vt.len;
    offset_tokens(es, v);
    var d = 0.0;
    if es.vt.len > mark { let t = es.vt[mark]; d = css_finite(css_calc_tok(es, t, fs, length)); }
    es.vt.resize(mark);
    return d;
}
// Where offset-position puts a path's start in a box of w x h; (ax, ay) is
// where the element itself is in it.
fn offset_start(es: Es&, st: i64, fs: f64, w: f64, h: f64, ax: f64, ay: f64) -> f64, f64 {
    let v = offset_value(es, st, "offset-position");
    var x = w / 2.0; var y = h / 2.0;
    if v < 0 { return x, y; }
    let mark = es.vt.len;
    offset_tokens(es, v);
    let n = es.vt.len - mark;
    if n == 1 && es.vt[mark].t == VT_IDENT && name_is(es, es.vt[mark].s, "auto") { x = ax; y = ay; }
    else if n > 0 && !(n == 1 && es.vt[mark].t == VT_IDENT && name_is(es, es.vt[mark].s, "normal")) {
        let px, py = place_at(es, mark, es.vt.len, fs, w, h);
        x = px; y = py;
    }
    es.vt.resize(mark);
    return x, y;
}
// A radius of circle() or ellipse() about c in a side of this size.
fn offset_radius(es: Es&, i: i64, fs: f64, base: f64, near: f64, far: f64) -> f64 {
    if i < 0 { return near; }
    let t = es.vt[i];
    if t.t == VT_IDENT { return if name_is(es, t.s, "farthest-side") { far } else { near }; }
    return max(0.0, css_finite(css_calc_tok(es, t, fs, base)));
}
// The offset transform of something w x h big, after its translate, rotate
// and scale and before its transform, into es.tm. (ox, oy): its transform
// origin. (rx, ry, rw, rh): the containing block, from its top left corner.
fn offset_transform(es: Es&, st: i64, w: f64, h: f64, ox: f64, oy: f64, rx0: f64, ry0: f64, rw0: f64, rh0: f64, edges: const f64[:]) {
    let path = offset_value(es, st, "offset-path");
    if path < 0 { return; }
    let fs = fs_for(es, st);
    es.cx_st = st; es.cx_lh = st; es.cx_node = es.styles[st].node;
    let mark = es.vt.len;
    offset_tokens(es, path);
    var fun: i64 = -1;
    var rx = rx0; var ry = ry0; var rw = rw0; var rh = rh0;
    var coord = false;
    for i in mark..es.vt.len {
        let t = es.vt[i];
        if t.t == VT_FUNC { fun = i; }
        else if t.t == VT_IDENT {
            var side: i64 = -1;
            if name_is(es, t.s, "padding-box") { side = 0; coord = true; }
            else if name_is(es, t.s, "content-box") || name_is(es, t.s, "fill-box") { side = 1; coord = true; }
            else if name_is(es, t.s, "border-box") || name_is(es, t.s, "stroke-box") || name_is(es, t.s, "view-box") { coord = true; }
            // edges: border then padding, each top right bottom left
            if side >= 0 && edges.len == 8 {
                let k = side * 4;
                var top = edges[0]; var right = edges[1]; var bottom = edges[2]; var left = edges[3];
                if k > 0 { top += edges[4]; right += edges[5]; bottom += edges[6]; left += edges[7]; }
                rx += left; ry += top; rw = max(0.0, rw - left - right); rh = max(0.0, rh - top - bottom);
            }
        }
    }
    if fun < 0 && !coord { es.vt.resize(mark); return; }
    var segs: f64[>..] = [];
    var closed = true;
    var ray = false;
    var contain = false;
    var ray_turn = 0.0; var ray_x = 0.0; var ray_y = 0.0; var ray_len = 0.0;
    var circle_r = -1.0; var circle_x = 0.0; var circle_y = 0.0;
    var sx = 0.0; var sy = 0.0; // where a path of no length is
    var origin_x = rx; var origin_y = ry;
    if fun < 0 {
        offset_line(segs, 0.0, 0.0, rw, 0.0); offset_line(segs, rw, 0.0, rw, rh);
        offset_line(segs, rw, rh, 0.0, rh); offset_line(segs, 0.0, rh, 0.0, 0.0);
    } else {
        let f = es.vt[fun];
        let m = es.vt.len;
        css_tokens(es, f.lo, f.hi);
        let end = es.vt.len;
        var at: i64 = -1;
        for i in m..end { if es.vt[i].t == VT_IDENT && name_is(es, es.vt[i].s, "at") { at = i; break; } }
        if name_is(es, f.s, "path") {
            // from where the element itself is
            origin_x = 0.0; origin_y = 0.0;
            var text: i64 = -1;
            for i in m..end { if es.vt[i].t == VT_STR { text = es.vt[i].s; } }
            if text >= 0 {
                let z = st_zoom(es, st);
                let fine = 16.0;
                let pm = es.pm;
                es.pm = [fine, 0.0, 0.0, fine, 0.0, 0.0];
                let from = es.cv_num.len;
                let s = es.strs[text];
                path_data(es, s.start, s.start + s.len);
                if es.cv_num.len >= from + 3 {
                    sx = es.cv_num[from + 1] * z / fine; sy = es.cv_num[from + 2] * z / fine;
                    var i = from;
                    var last = 0.0;
                    while i < es.cv_num.len { last = es.cv_num[i]; i += cv_args(last) + 1; }
                    closed = last == 4.0;
                    cv_flatten(es, from, es.cv_num.len - from, false);
                    var k: i64 = 0;
                    while k + 3 < es.segs.len {
                        offset_line(segs, es.segs[k] * z / fine, es.segs[k + 1] * z / fine, es.segs[k + 2] * z / fine, es.segs[k + 3] * z / fine);
                        k += 4;
                    }
                } else { fun = -1; }
                es.cv_num.resize(from);
                es.pm = pm;
            } else { fun = -1; }
        } else if name_is(es, f.s, "ray") {
            ray = true;
            closed = false;
            var size: i64 = -1;
            let stop = if at >= 0 { at } else { end };
            for i in m..stop {
                let t = es.vt[i];
                if t.t == VT_IDENT {
                    if name_is(es, t.s, "contain") { contain = true; } else { size = t.s; }
                } else if t.t != VT_CHAR { ray_turn = tm_turn(es, t, fs); }
            }
            if at >= 0 { let px, py = place_at(es, at + 1, end, fs, rw, rh); ray_x = px; ray_y = py; }
            else { let px, py = offset_start(es, st, fs, rw, rh, 0.0 - rx, 0.0 - ry); ray_x = px; ray_y = py; }
            let c, s = turn_pair(ray_turn - 90.0);
            let left = abs_f(ray_x); let right = abs_f(rw - ray_x); let top = abs_f(ray_y); let bottom = abs_f(rh - ray_y);
            let nx = min(left, right); let ny = min(top, bottom); let gx = max(left, right); let gy = max(top, bottom);
            if size >= 0 && name_is(es, size, "closest-corner") { ray_len = sqrt(nx * nx + ny * ny); }
            else if size >= 0 && name_is(es, size, "farthest-side") { ray_len = max(gx, gy); }
            else if size >= 0 && name_is(es, size, "farthest-corner") { ray_len = sqrt(gx * gx + gy * gy); }
            else if size >= 0 && name_is(es, size, "sides") {
                if ray_x >= 0.0 && ray_x <= rw && ray_y >= 0.0 && ray_y <= rh {
                    var hit = 1.0e30;
                    if c > 1.0e-12 { hit = min(hit, (rw - ray_x) / c); } else if c < -1.0e-12 { hit = min(hit, ray_x / (0.0 - c)); }
                    if s > 1.0e-12 { hit = min(hit, (rh - ray_y) / s); } else if s < -1.0e-12 { hit = min(hit, ray_y / (0.0 - s)); }
                    ray_len = hit;
                }
            }
            else { ray_len = min(nx, ny); }
        } else if name_is(es, f.s, "circle") || name_is(es, f.s, "ellipse") {
            var cx = 0.0; var cy = 0.0;
            if at >= 0 { let px, py = place_at(es, at + 1, end, fs, rw, rh); cx = px; cy = py; }
            else { let px, py = offset_start(es, st, fs, rw, rh, 0.0 - rx, 0.0 - ry); cx = px; cy = py; }
            let stop = if at >= 0 { at } else { end };
            let left = abs_f(cx); let right = abs_f(rw - cx); let top = abs_f(cy); let bottom = abs_f(rh - cy);
            if name_is(es, f.s, "circle") {
                let i = if stop > m { m } else { -1 };
                let r = offset_radius(es, i, fs, sqrt((rw * rw + rh * rh) / 2.0),
                    min(min(left, right), min(top, bottom)), max(max(left, right), max(top, bottom)));
                circle_r = r; circle_x = cx; circle_y = cy;
                sx = cx + r; sy = cy;
            } else {
                let i = if stop > m { m } else { -1 };
                let j = if stop > m + 1 { m + 1 } else { -1 };
                let a = offset_radius(es, i, fs, rw, min(left, right), max(left, right));
                let b = offset_radius(es, j, fs, rh, min(top, bottom), max(top, bottom));
                offset_arc(segs, cx, cy, a, b, 0.0, 360.0, 2880);
                sx = cx + a; sy = cy;
            }
        } else if name_is(es, f.s, "polygon") {
            var xs: f64[>..] = [];
            var i = m;
            var odd = false;
            while i < end {
                let t = es.vt[i];
                i += 1;
                if t.t == VT_CHAR { continue; }
                if t.t == VT_IDENT { if name_is(es, t.s, "round") { i += 1; } continue; }
                xs.push(css_finite(css_calc_tok(es, t, fs, if odd { rh } else { rw })));
                odd = !odd;
            }
            let n = xs.len / 2;
            if n > 0 {
                sx = xs[0]; sy = xs[1];
                for k in n { let j = (k + 1) % n; offset_line(segs, xs[2 * k], xs[2 * k + 1], xs[2 * j], xs[2 * j + 1]); }
            } else { fun = -1; }
        } else if name_is(es, f.s, "inset") || name_is(es, f.s, "rect") || name_is(es, f.s, "xywh") {
            var round: i64 = end;
            for i in m..end { if es.vt[i].t == VT_IDENT && name_is(es, es.vt[i].s, "round") { round = i; break; } }
            let n = min(4, round - m);
            var v: f64[4] = [0.0; 4];
            var given: bool[4] = [false; 4];
            for k in n {
                let t = es.vt[m + k];
                if t.t == VT_IDENT { continue; } // auto
                var base = if k % 2 == 0 { rh } else { rw };
                if name_is(es, f.s, "xywh") { base = if k % 2 == 0 { rw } else { rh }; }
                v[k] = css_finite(css_calc_tok(es, t, fs, base));
                given[k] = true;
            }
            var x0 = 0.0; var y0 = 0.0; var x1 = rw; var y1 = rh;
            if name_is(es, f.s, "inset") {
                let ri = if n > 1 { m + 1 } else { m };
                if n > 0 {
                    y0 = offset_again(es, m, fs, rh);
                    x1 = rw - offset_again(es, ri, fs, rw);
                    y1 = rh - offset_again(es, if n > 2 { m + 2 } else { m }, fs, rh);
                    x0 = offset_again(es, if n > 3 { m + 3 } else { ri }, fs, rw);
                }
            } else if name_is(es, f.s, "rect") {
                if given[0] { y0 = v[0]; }
                if given[1] { x1 = v[1]; }
                if given[2] { y1 = v[2]; }
                if given[3] { x0 = v[3]; }
            } else { x0 = v[0]; y0 = v[1]; x1 = v[0] + v[2]; y1 = v[1] + v[3]; }
            x1 = max(x0, x1); y1 = max(y0, y1);
            // the corners' radii: top left, top right, bottom right, bottom left
            var cr: f64[8] = [0.0; 8];
            var axis: i64 = 0;
            var k: i64 = 0;
            var count: i64[2] = [0, 0];
            for i in round + 1..end {
                let t = es.vt[i];
                if t.t == VT_CHAR { if t.s == '/' { axis = 1; k = 0; } continue; }
                if t.t == VT_IDENT || k > 3 { continue; }
                cr[axis * 4 + k] = max(0.0, css_finite(css_calc_tok(es, t, fs, if axis == 0 { rw } else { rh })));
                k += 1;
                count[axis] = k;
            }
            if count[1] == 0 {
                var j: i64 = 0;
                for i in round + 1..end {
                    let t = es.vt[i];
                    if t.t == VT_CHAR || t.t == VT_IDENT || j > 3 { continue; }
                    cr[4 + j] = max(0.0, css_finite(css_calc_tok(es, t, fs, rh)));
                    j += 1;
                }
                count[1] = j;
            }
            for a in 2 {
                if count[a] == 1 { cr[a * 4 + 1] = cr[a * 4]; }
                if count[a] < 3 && count[a] > 0 { cr[a * 4 + 2] = cr[a * 4]; }
                if count[a] < 4 && count[a] > 0 { cr[a * 4 + 3] = cr[a * 4 + 1]; }
            }
            var f0 = 1.0;
            let wide = x1 - x0; let high = y1 - y0;
            for sum in [cr[0] + cr[1], cr[3] + cr[2]] { if sum > wide { f0 = min(f0, wide / sum); } }
            for sum in [cr[4] + cr[7], cr[5] + cr[6]] { if sum > high { f0 = min(f0, high / sum); } }
            for i in 8 { cr[i] *= f0; }
            sx = x0 + cr[0]; sy = y0;
            offset_line(segs, x0 + cr[0], y0, x1 - cr[1], y0);
            if cr[1] > 0.0 && cr[5] > 0.0 { offset_arc(segs, x1 - cr[1], y0 + cr[5], cr[1], cr[5], 270.0, 360.0, 90); }
            offset_line(segs, x1, y0 + cr[5], x1, y1 - cr[6]);
            if cr[2] > 0.0 && cr[6] > 0.0 { offset_arc(segs, x1 - cr[2], y1 - cr[6], cr[2], cr[6], 0.0, 90.0, 90); }
            offset_line(segs, x1 - cr[2], y1, x0 + cr[3], y1);
            if cr[3] > 0.0 && cr[7] > 0.0 { offset_arc(segs, x0 + cr[3], y1 - cr[7], cr[3], cr[7], 90.0, 180.0, 90); }
            offset_line(segs, x0, y1 - cr[7], x0, y0 + cr[4]);
            if cr[0] > 0.0 && cr[4] > 0.0 { offset_arc(segs, x0 + cr[0], y0 + cr[4], cr[0], cr[4], 180.0, 270.0, 90); }
        } else { fun = -1; }
        if fun < 0 { es.vt.resize(mark); return; }
    }
    es.vt.resize(mark);

    var px = sx; var py = sy; var tangent = 0.0;
    if ray {
        var d = offset_distance(es, st, fs, ray_len);
        if contain { d = min(d, max(0.0, ray_len - max(w, h) / 2.0)); }
        tangent = ray_turn - 90.0;
        let c, s = turn_pair(tangent);
        px = ray_x + d * c; py = ray_y + d * s;
    } else if circle_r >= 0.0 {
        let length = 6.283185307179586 * circle_r;
        let d = offset_within(offset_distance(es, st, fs, length), length, true);
        let turn = if length > 0.0 { d / length * 360.0 } else { 0.0 };
        let c, s = turn_pair(turn);
        px = circle_x + circle_r * c; py = circle_y + circle_r * s;
        tangent = turn + 90.0;
    } else {
        let length = offset_length(segs[..]);
        let d = offset_within(offset_distance(es, st, fs, length), length, closed);
        let x, y, tx, ty = offset_along(segs[..], d, sx, sy);
        px = x; py = y;
        tangent = m_atan2(ty, tx) * 57.29577951308232;
    }
    px += origin_x; py += origin_y;

    var turn = 0.0;
    var follow = true;
    var reverse = false;
    let rv = offset_value(es, st, "offset-rotate");
    if rv >= 0 {
        offset_tokens(es, rv);
        follow = false;
        for i in mark..es.vt.len {
            let t = es.vt[i];
            if t.t == VT_IDENT {
                if name_is(es, t.s, "auto") { follow = true; }
                else if name_is(es, t.s, "reverse") { follow = true; reverse = true; }
            } else { turn = tm_turn(es, t, fs); }
        }
        es.vt.resize(mark);
    }
    if follow { turn += tangent; }
    if reverse { turn += 180.0; }
    var ax = ox; var ay = oy;
    let anchor = offset_value(es, st, "offset-anchor");
    if anchor >= 0 {
        offset_tokens(es, anchor);
        if !(es.vt.len == mark + 1 && es.vt[mark].t == VT_IDENT && name_is(es, es.vt[mark].s, "auto")) {
            let x, y = place_at(es, mark, es.vt.len, fs, w, h);
            ax = x; ay = y;
        }
        es.vt.resize(mark);
    }
    tm_mul(es, 1.0, 0.0, 0.0, 1.0, px - ox, py - oy);
    let c, s = turn_pair(turn);
    tm_mul(es, c, s, 0.0 - s, c, 0.0, 0.0);
    tm_mul(es, 1.0, 0.0, 0.0, 1.0, ox - ax, oy - ay);
}
// The percentage or length at token i of Es.vt, of another side.
fn offset_again(es: Es&, i: i64, fs: f64, base: f64) -> f64 {
    let t = es.vt[i];
    return css_finite(css_calc_tok(es, t, fs, base));
}
// offset_transform for box b, x being its reference box.
fn offset_box(es: Es&, b: i64, w: f64, h: f64) {
    let st = es.boxes[b].st;
    if offset_value(es, st, "offset-path") < 0 { return; }
    var r = OffsetRef {};
    let noted = es.offset_refs.get(b);
    if noted { r = noted; }
    var rw = es.vw; var rh = es.vh;
    var edges: f64[8] = [0.0; 8];
    if r.cb >= 0 && r.cb < es.boxes.len {
        let q = es.boxes[r.cb];
        rw = q.w; rh = q.h;
        edges = [lb_bt(es, q), lb_br(es, q), lb_bb(es, q), lb_bl(es, q), lb_pt(es, q), lb_pr(es, q), lb_pb(es, q), lb_pl(es, q)];
    }
    let ox, oy = transform_origin(es, b);
    offset_transform(es, st, w, h, ox, oy, r.dx, r.dy, rw, rh, edges);
}
