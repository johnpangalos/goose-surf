// Borders and outlines: their styles, and pictures for them.
import ks_paint;
import ks_draw;

// The four sides of a border, from the top clockwise: how wide, of what style, what colour.
struct Sides { w: f64[4] = [0.0; 4], k: i64[4] = [-1; 4], c: i64[4] = [0; 4] }

fn darker(c: i64) -> i64 {
    let r = ((c >> 24) & 255) as f64; let g = ((c >> 16) & 255) as f64; let b = ((c >> 8) & 255) as f64;
    if r >= 255.0 && g >= 255.0 && b >= 255.0 { return 0xABABAB00 | (c & 255); }
    let v = max(r, max(g, b)) / 255.0;
    if v <= 0.0 { return 0x54545400 | (c & 255); }
    let k = max(0.0, (v - 0.33) / v);
    return (clamp8(r * k) << 24) | (clamp8(g * k) << 16) | (clamp8(b * k) << 8) | (c & 255);
}
fn lighter(c: i64) -> i64 {
    let r = ((c >> 24) & 255) as f64; let g = ((c >> 16) & 255) as f64; let b = ((c >> 8) & 255) as f64;
    let v = max(r, max(g, b)) / 255.0;
    if v <= 0.0 { return 0xA8A8A800 | (c & 255); }
    let k = min(1.0, v + 0.33) / v;
    return (clamp8(floor(r * k)) << 24) | (clamp8(floor(g * k)) << 16) | (clamp8(floor(b * k)) << 8) | (c & 255);
}
// The colour of side i at a depth of 0 (out) to 1 (in). 0 where there is none.
fn side_tone(es: const Es&, k: i64, c: i64, i: i64, depth: f64) -> i64 {
    if k == W_SOLID { return c; }
    if k == W_NONE || k == W_HIDDEN { return 0; }
    if k == W_DOUBLE || k == W_DASHED || k == W_DOTTED { return c; }
    let under = i == 1 || i == 2;
    var dark = !under;
    if k == W_OUTSET { dark = under; }
    else if k == W_INSET {}
    else if str_eq_ascii(es, k, "groove") { dark = under != (depth < 0.5); }
    else if str_eq_ascii(es, k, "ridge") { dark = under == (depth < 0.5); }
    else { return c; }
    if dark { return darker(c); }
    return lighter(c);
}
// The gap between dashes that has a whole number of them.
fn dash_gap(len: f64, on: f64, off: f64, closed: bool) -> f64 {
    let room = if closed { len } else { len + off };
    let n = floor(room / (on + off));
    let one = if closed { 0.0 } else { 1.0 };
    let wide = if n - one > 0.0 { (len - n * on) / (n - one) } else { 1.0e9 };
    let tight = if n + 1.0 - one > 0.0 { (len - (n + 1.0) * on) / (n + 1.0 - one) } else { 0.0 };
    if tight <= 0.0 || abs_f(wide - off) < abs_f(tight - off) { return wide; }
    return tight;
}
// How long dashes are in a line that is t thick, and how far apart.
fn dash_of(k: i64, t: f64, len: f64, closed: bool) -> f64, f64 {
    var on = t;
    var off = t;
    if k == W_DASHED { if t >= 3.0 { on = t * 2.0; } else { on = t * 3.0; off = t * 2.0; } }
    if k == W_DASHED && !closed {
        if len <= on * 2.0 { return len, 1.0; }
        // two, smaller
        if len <= on * 2.0 + off { let by = len / (on * 2.0 + off); return on * by, off * by; }
    }
    if k == W_DOTTED && len < t * 2.0 { return on, len; }
    let gap = dash_gap(len, on, off, closed);
    return on, gap;
}
// How much of the pixel around `at` dashes cover.
fn dash_cov(at: f64, on: f64, gap: f64) -> f64 {
    let step = on + gap;
    if step <= 0.0 { return 1.0; }
    let p = at - floor(at / step) * step;
    var c = max(0.0, min(p + 0.5, on) - max(p - 0.5, 0.0));
    c += max(0.0, p + 0.5 - step);
    return min(1.0, c);
}
// A straight side.
fn draw_side(es: Es&, x0: f64, y0: f64, x1: f64, y1: f64, style: i64, color: i64, alpha: f64, horiz: bool) {
    if x1 <= x0 || y1 <= y0 { return; }
    let t = if horiz { y1 - y0 } else { x1 - x0 };
    let len = if horiz { x1 - x0 } else { y1 - y0 };
    if style == W_DASHED || style == W_DOTTED {
        let on, gap = dash_of(style, t, len, false);
        let from = if horiz { x0 } else { y0 };
        if style == W_DOTTED && (t == 2.0 || t == 3.0) && len >= t * 3.0 {
            // a square at either end, and as many as fit between
            let n = floor((len - t * 2.0) / (t * 2.0));
            let first = t + floor((len - t * 2.0 - (n * 2.0 - 1.0) * t) / 2.0);
            for j in (n as! i64) + 2 {
                var a = from + first + (j as f64) * t * 2.0;
                if j == n as! i64 { a = from; } else if j > n as! i64 { a = from + len - t; }
                if horiz { fill_rect(es, a, y0, a + t, y1, color, alpha); } else { fill_rect(es, x0, a, x1, a + t, color, alpha); }
            }
            return;
        }
        var p = 0.0;
        while p < len - 0.01 {
            let a = from + p;
            let e = min(a + on, from + len);
            if style == W_DOTTED && t > 3.0 {
                if horiz { fill_circle(es, a + t / 2.0, (y0 + y1) / 2.0, t / 2.0, color, alpha); } else { fill_circle(es, (x0 + x1) / 2.0, a + t / 2.0, t / 2.0, color, alpha); }
            }
            else if style == W_DOTTED {
                let b = floor(a + 0.001);
                if horiz { fill_rect(es, b, y0, b + t, y1, color, alpha); } else { fill_rect(es, x0, b, x1, b + t, color, alpha); }
            }
            else if horiz { fill_soft(es, a, y0, e, y1, color, alpha); }
            else { fill_soft(es, x0, a, x1, e, color, alpha); }
            p += max(on + gap, 0.5);
        }
        return;
    }
    if style == W_DOUBLE && t >= 3.0 {
        let part = r0(t / 3.0);
        if horiz { fill_rect(es, x0, y0, x1, y0 + part, color, alpha); fill_rect(es, x0, y1 - part, x1, y1, color, alpha); }
        else { fill_rect(es, x0, y0, x0 + part, y1, color, alpha); fill_rect(es, x1 - part, y0, x1, y1, color, alpha); }
        return;
    }
    if style == W_SOLID || style == W_DOUBLE { fill_rect(es, x0, y0, x1, y1, color, alpha); return; }
    let i = if horiz { 0 } else { 3 };
    let half = ceil(t / 2.0);
    if t < 2.0 && is_carved(es, style) { fill_rect(es, x0, y0, x1, y1, color, alpha); return; }
    let a = side_tone(es, style, color, i, 0.0);
    let b = side_tone(es, style, color, i, 1.0);
    if a == b || half < 1.0 { fill_rect(es, x0, y0, x1, y1, b, alpha); return; }
    if horiz { fill_rect(es, x0, y0, x1, y0 + half, a, alpha); fill_rect(es, x0, y0 + half, x1, y1, b, alpha); }
    else { fill_rect(es, x0, y0, x0 + half, y1, a, alpha); fill_rect(es, x0 + half, y0, x1, y1, b, alpha); }
}
// A rectangle whose sides may be between pixels.
fn fill_soft(es: Es&, x0: f64, y0: f64, x1: f64, y1: f64, color: i64, alpha: f64) {
    let a = ((color & 255) as f64) / 255.0 * alpha;
    for y in max(es.cy0, floor(y0) as! i64)..min(es.cy1, ceil_f(y1) as! i64) {
        let cy = min(y1, (y as f64) + 1.0) - max(y0, y as f64);
        for x in max(es.cx0, floor(x0) as! i64)..min(es.cx1, ceil_f(x1) as! i64) {
            let cx = min(x1, (x as f64) + 1.0) - max(x0, x as f64);
            let k = a * max(0.0, cx) * max(0.0, cy);
            if k > 0.0 { blend(es, x, y, color, k); }
        }
    }
}
fn is_carved(es: const Es&, k: i64) -> bool { return str_eq_ascii(es, k, "groove") || str_eq_ascii(es, k, "ridge"); }
fn is_gappy(k: i64) -> bool { return k == W_DASHED || k == W_DOTTED; }
// How long a quarter of an ellipse is.
fn quarter(a: f64, b: f64) -> f64 {
    if a <= 0.0 || b <= 0.0 { return 0.0; }
    let h = (a - b) * (a - b) / ((a + b) * (a + b));
    return D_PI * (a + b) * (1.0 + 3.0 * h / (10.0 + sqrt(4.0 - 3.0 * h))) / 4.0;
}
// How far around shape m, from where its left side begins at the bottom, a
// point is the nearest to.
fn around(m: const Shape&, len: const f64[:], x: f64, y: f64) -> f64 {
    var at = 0.0;
    let tlv = down_of(m.tl, m.tlv); let trv = down_of(m.tr, m.trv); let brv = down_of(m.br, m.brv); let blv = down_of(m.bl, m.blv);
    if m.tl > 0.0 && x < m.x0 + m.tl && y < m.y0 + tlv { return len[0] + len[1] * m_atan2((m.y0 + tlv - y) / tlv, (m.x0 + m.tl - x) / m.tl) / (D_PI / 2.0); }
    at = len[0] + len[1];
    if m.tr > 0.0 && x > m.x1 - m.tr && y < m.y0 + trv { return at + len[2] + len[3] * m_atan2((x - m.x1 + m.tr) / m.tr, (m.y0 + trv - y) / trv) / (D_PI / 2.0); }
    let at2 = at + len[2] + len[3];
    if m.br > 0.0 && x > m.x1 - m.br && y > m.y1 - brv { return at2 + len[4] + len[5] * m_atan2((y - m.y1 + brv) / brv, (x - m.x1 + m.br) / m.br) / (D_PI / 2.0); }
    let at3 = at2 + len[4] + len[5];
    if m.bl > 0.0 && x < m.x0 + m.bl && y > m.y1 - blv { return at3 + len[6] + len[7] * m_atan2((m.x0 + m.bl - x) / m.bl, (y - m.y1 + blv) / blv) / (D_PI / 2.0); }
    let dl = abs_f(x - m.x0); let dr = abs_f(m.x1 - x); let dt = abs_f(y - m.y0); let db = abs_f(m.y1 - y);
    let least = min(min(dl, dr), min(dt, db));
    if least == dl { return m.y1 - blv - y; }
    if least == dt { return at + x - m.x0 - m.tl; }
    if least == dr { return at2 + y - m.y0 - trv; }
    return at3 + m.x1 - m.br - x;
}
// The point that far around it.
fn around_at(m: const Shape&, len: const f64[:], s: f64) -> f64, f64 {
    var p = s;
    let tlv = down_of(m.tl, m.tlv); let trv = down_of(m.tr, m.trv); let brv = down_of(m.br, m.brv); let blv = down_of(m.bl, m.blv);
    if p < len[0] { return m.x0, m.y1 - blv - p; }
    p -= len[0];
    if p < len[1] { let a = p / len[1] * D_PI / 2.0; return m.x0 + m.tl - m.tl * m_cos(a), m.y0 + tlv - tlv * m_sin(a); }
    p -= len[1];
    if p < len[2] { return m.x0 + m.tl + p, m.y0; }
    p -= len[2];
    if p < len[3] { let a = p / len[3] * D_PI / 2.0; return m.x1 - m.tr + m.tr * m_sin(a), m.y0 + trv - trv * m_cos(a); }
    p -= len[3];
    if p < len[4] { return m.x1, m.y0 + trv + p; }
    p -= len[4];
    if p < len[5] { let a = p / len[5] * D_PI / 2.0; return m.x1 - m.br + m.br * m_cos(a), m.y1 - brv + brv * m_sin(a); }
    p -= len[5];
    if p < len[6] { return m.x1 - m.br - p, m.y1; }
    p -= len[6];
    if len[7] <= 0.0 { return m.x0, m.y1; }
    let a = p / len[7] * D_PI / 2.0;
    return m.x0 + m.bl - m.bl * m_sin(a), m.y1 - blv + blv * m_cos(a);
}
// Dashes or dots all around a rounded shape, w wide.
fn draw_dashes_around(es: Es&, o: const Shape&, w: f64, k: i64, color: i64) {
    let m = shape_inset(o, 0.0, w / 2.0, w / 2.0, w / 2.0, w / 2.0);
    let i = shape_inset(o, 0.0, w, w, w, w);
    let tlv = down_of(m.tl, m.tlv); let trv = down_of(m.tr, m.trv); let brv = down_of(m.br, m.brv); let blv = down_of(m.bl, m.blv);
    var len: f64[8] = [0.0; 8];
    len[0] = max(0.0, m.y1 - m.y0 - blv - tlv); len[1] = quarter(m.tl, tlv);
    len[2] = max(0.0, m.x1 - m.x0 - m.tl - m.tr); len[3] = quarter(m.tr, trv);
    len[4] = max(0.0, m.y1 - m.y0 - trv - brv); len[5] = quarter(m.br, brv);
    len[6] = max(0.0, m.x1 - m.x0 - m.bl - m.br); len[7] = quarter(m.bl, blv);
    var all = 0.0;
    for j in 8 { all += len[j]; }
    let on, gap = dash_of(k, w, all, true);
    // they begin at the left of the top
    let first = len[0] + len[1];
    if k == W_DOTTED && w > 3.0 {
        var p = 0.0;
        while p < all - 0.5 {
            let x, y = around_at(m, len[..], p + first - floor((p + first) / all) * all);
            fill_circle(es, x, y, w / 2.0, color, 1.0);
            p += max(on + gap, 0.5);
        }
        return;
    }
    let a = ((color & 255) as f64) / 255.0;
    for y in max(es.cy0, floor(o.y0) as! i64)..min(es.cy1, ceil_f(o.y1) as! i64) {
        for x in max(es.cx0, floor(o.x0) as! i64)..min(es.cx1, ceil_f(o.x1) as! i64) {
            let px = (x as f64) + 0.5; let py = (y as f64) + 0.5;
            let c = shape_cov(o, px, py) - shape_cov(i, px, py);
            if c <= 0.0 { continue; }
            var s = around(m, len[..], px, py) - first;
            if s < 0.0 { s += all; }
            let d = dash_cov(s, on, gap);
            if d > 0.0 { blend(es, x, y, color, a * c * d); }
        }
    }
}
// Side j of a border with square corners, no further than half way into them.
fn draw_mitred(es: Es&, f: const Sides&, o: const Shape&, j: i64) {
    let w = f.w[j];
    var x0 = o.x0; var y0 = o.y0; var x1 = o.x1; var y1 = o.y1;
    if j == 0 { y1 = y0 + w; } else if j == 1 { x0 = x1 - w; } else if j == 2 { y0 = y1 - w; } else { x1 = x0 + w; }
    let lx = max(es.cx0, floor(x0) as! i64); let ly = max(es.cy0, floor(y0) as! i64);
    let hx = min(es.cx1, ceil_f(x1) as! i64); let hy = min(es.cy1, ceil_f(y1) as! i64);
    let lw = hx - lx; let lh = hy - ly;
    if lw <= 0 || lh <= 0 { return; }
    let fx = lx as f64; let fy = ly as f64;
    let v = layer_open(es, lx, ly, lw, lh);
    draw_side(es, x0 - fx, y0 - fy, x1 - fx, y1 - fy, f.k[j], f.c[j], 1.0, j % 2 == 0);
    for y in lh { for x in lw {
        let px = fx + (x as f64) + 0.5; let py = fy + (y as f64) + 0.5;
        var ds: f64[4] = [py - o.y0, o.x1 - px, o.y1 - py, px - o.x0];
        var k = 1.0;
        for i in 2 {
            let n = (j + 1 + i * 2) % 4;
            if f.w[n] <= 0.0 { continue; }
            k *= max(0.0, min(1.0, 0.5 + (ds[n] / f.w[n] - ds[j] / w) / sqrt(1.0 / (w * w) + 1.0 / (f.w[n] * f.w[n]))));
        }
        if k < 1.0 { let at = y * lw + x; es.la[es.la_at + at] = ((es.la[es.la_at + at] as f64) * k + 0.5) as! u8; }
    } }
    layer_back(es, v);
    layer_onto(es, lx, ly, lw, lh, 1.0, 0);
}
// A border around shape o.
fn draw_sides(es: Es&, f: const Sides&, o: const Shape&) {
    var one = true;   // all the sides are alike
    var gaps = false;
    var all_flat = true;
    for j in 4 {
        if f.w[j] != f.w[0] || f.k[j] != f.k[0] || f.c[j] != f.c[0] { one = false; }
        if f.w[j] > 0.0 {
            if is_gappy(f.k[j]) { gaps = true; }
            else if f.k[j] != W_SOLID { all_flat = false; }
        }
    }
    let round = is_round(o);
    if one && f.w[0] > 0.0 && is_gappy(f.k[0]) && round { draw_dashes_around(es, o, f.w[0], f.k[0], f.c[0]); return; }
    if !round && all_flat {
        let adj = (f.w[0] > 0.0 && (f.w[1] > 0.0 || f.w[3] > 0.0)) ||
                  (f.w[2] > 0.0 && (f.w[1] > 0.0 || f.w[3] > 0.0));
        var plain = true; // no colours to keep apart
        for j in 4 { if f.w[j] > 0.0 && (f.c[j] & 255) < 255 { plain = false; } for i in j { if f.w[j] > 0.0 && f.w[i] > 0.0 && f.c[i] != f.c[j] { plain = false; } } }
        if !adj || plain || gaps {
            for j in 4 {
                let w = f.w[j];
                if w <= 0.0 { continue; }
                if adj && gaps && !plain { draw_mitred(es, f, o, j); continue; }
                let own = is_gappy(f.k[j]);
                // a solid side goes between the others
                let a = if own || !adj { 0.0 } else { f.w[0] };
                let b = if own || !adj { 0.0 } else { f.w[2] };
                if j == 0 { draw_side(es, o.x0, o.y0, o.x1, o.y0 + w, f.k[j], f.c[j], 1.0, true); }
                else if j == 1 { draw_side(es, o.x1 - w, o.y0 + a, o.x1, o.y1 - b, f.k[j], f.c[j], 1.0, false); }
                else if j == 2 { draw_side(es, o.x0, o.y1 - w, o.x1, o.y1, f.k[j], f.c[j], 1.0, true); }
                else { draw_side(es, o.x0, o.y0 + a, o.x0 + w, o.y1 - b, f.k[j], f.c[j], 1.0, false); }
            }
            return;
        }
    }
    let i = shape_inset(o, 0.0, f.w[0], f.w[1], f.w[2], f.w[3]);
    if one && f.k[0] == W_SOLID { fill_ring(es, o, i, f.c[0], 1.0); return; }
    var twice = false; // some side is double
    var half = false;  // or of two halves
    for j in 4 {
        if f.k[j] == W_DOUBLE && f.w[j] >= 3.0 { twice = true; }
        if f.w[j] >= 2.0 && is_carved(es, f.k[j]) { half = true; }
    }
    var thin: f64[4] = [0.0; 4];
    var mid: f64[4] = [0.0; 4];
    for j in 4 { thin[j] = if f.k[j] == W_DOUBLE && f.w[j] >= 3.0 { r0(f.w[j] / 3.0) } else { f.w[j] / 2.0 }; mid[j] = if j == 0 || j == 3 { ceil(f.w[j] / 2.0) } else { floor(f.w[j] / 2.0) }; }
    let d0_ = shape_inset(o, 0.0, thin[0], thin[1], thin[2], thin[3]);
    let d1_ = shape_inset(o, 0.0, f.w[0] - thin[0], f.w[1] - thin[1], f.w[2] - thin[2], f.w[3] - thin[3]);
    let dm = shape_inset(o, 0.0, mid[0], mid[1], mid[2], mid[3]);
    let empty = i.x1 <= i.x0 || i.y1 <= i.y0;
    let bx0 = max(o.x0, i.x0);
    let bx1 = min(o.x1, i.x1);
    let by0 = max(o.y0, i.y0);
    let by1 = min(o.y1, i.y1);
    let can_skip = !empty && bx1 > bx0 + 2.0 && by1 > by0 + 2.0;
    let hr_x = if can_skip { max(max(max(o.tl, o.tr), max(o.br, o.bl)), max(max(i.tl, i.tr), max(i.br, i.bl))) } else { 0.0 };
    let hr_y = if can_skip { max(
        max(max(down_of(o.tl, o.tlv), down_of(o.tr, o.trv)), max(down_of(o.br, o.brv), down_of(o.bl, o.blv))),
        max(max(down_of(i.tl, i.tlv), down_of(i.tr, i.trv)), max(down_of(i.br, i.brv), down_of(i.bl, i.blv)))) } else { 0.0 };
    let in_y0 = if can_skip { ceil_f(by0 + 1.0) as! i64 } else { 0 };
    let in_y1 = if can_skip { floor(by1 - 1.0) as! i64 } else { 0 };
    let mid_y0 = if can_skip { ceil_f(by0 + hr_y + 1.0) as! i64 } else { 0 };
    let mid_y1 = if can_skip { floor(by1 - hr_y - 1.0) as! i64 } else { 0 };
    let in_x0 = if can_skip { ceil_f(bx0 + 1.0) as! i64 } else { 0 };
    let in_x1 = if can_skip { floor(bx1 - 1.0) as! i64 } else { 0 };
    let mid_x0 = if can_skip { ceil_f(bx0 + hr_x + 1.0) as! i64 } else { 0 };
    let mid_x1 = if can_skip { floor(bx1 - hr_x - 1.0) as! i64 } else { 0 };
    let rx0 = max(es.cx0, floor(o.x0) as! i64);
    let rx1 = min(es.cx1, ceil_f(o.x1) as! i64);
    for y in max(es.cy0, floor(o.y0) as! i64)..min(es.cy1, ceil_f(o.y1) as! i64) {
        var sx0: i64 = rx1;
        var sx1: i64 = rx1;
        if can_skip && y >= in_y0 && y < in_y1 {
            if y >= mid_y0 && y < mid_y1 { sx0 = in_x0; sx1 = in_x1; }
            else { sx0 = mid_x0; sx1 = mid_x1; }
        }
        var x = rx0;
        while x < rx1 {
            if x >= sx0 && x < sx1 { x = sx1; continue; }
            let px = (x as f64) + 0.5;
            let py = (y as f64) + 0.5;
            let outer = shape_cov(o, px, py);
            var cov = outer;
            if cov > 0.0 && !empty { cov -= shape_cov(i, px, py); }
            if cov <= 0.0 { x += 1; continue; }
            // the two sides it is the nearest to
            var d0 = 1.0e9; var d1 = 1.0e9; var s0: i64 = -1; var s1: i64 = -1; var w0 = 1.0; var w1 = 1.0;
            for j in 4 {
                let w = f.w[j];
                if w <= 0.0 { continue; }
                var d = py - o.y0;
                if j == 1 { d = o.x1 - px; } else if j == 2 { d = o.y1 - py; } else if j == 3 { d = px - o.x0; }
                d = d / w;
                if d < d0 { d1 = d0; s1 = s0; w1 = w0; d0 = d; s0 = j; w0 = w; }
                else if d < d1 { d1 = d; s1 = j; w1 = w; }
            }
            if s0 < 0 { x += 1; continue; }
            if twice && f.k[s0] == W_DOUBLE && f.w[s0] >= 3.0 { cov -= max(0.0, min(cov, shape_cov(d0_, px, py) - shape_cov(d1_, px, py))); if cov <= 0.0 { x += 1; continue; } }
            var deep = 0.0;
            if half && shape_cov(dm, px, py) > 0.5 { deep = 1.0; }
            let a = side_tone(es, if f.w[s0] < 2.0 && is_carved(es, f.k[s0]) { W_SOLID } else { f.k[s0] }, f.c[s0], s0, deep);
            var mix = 1.0;
            if s1 >= 0 && (s0 % 2) != (s1 % 2) { mix = min(1.0, 0.5 + (d1 - d0) / sqrt(1.0 / (w0 * w0) + 1.0 / (w1 * w1))); }
            if mix >= 1.0 { blend(es, x, y, a, cov * ((a & 255) as f64) / 255.0); x += 1; continue; }
            let c = side_tone(es, if f.w[s1] < 2.0 && is_carved(es, f.k[s1]) { W_SOLID } else { f.k[s1] }, f.c[s1], s1, deep);
            if a == c { blend(es, x, y, a, cov * ((a & 255) as f64) / 255.0); x += 1; continue; }
            let ka = cov * mix * ((a & 255) as f64) / 255.0;
            let kc = cov * (1.0 - mix) * ((c & 255) as f64) / 255.0;
            let sum = ka + kc;
            if sum <= 0.0 { x += 1; continue; }
            var q: i64 = 0;
            for n in 3 { let sh = 24 - n * 8; let va = ((a >> sh) & 255) as f64; let vc = ((c >> sh) & 255) as f64; q = q * 256 + clamp8((va * ka + vc * kc) / sum); }
            blend(es, x, y, q * 256 + 255, sum);
            x += 1;
        }
    }
}
fn draw_outline(es: Es&, st: i64, s: const Shape&) {
    var ow = s_px(es, st, X_OUTLINE_WIDTH) * es.p_s;
    if ow <= 0.0 { return; }
    let k = s_kw(es, st, X_OUTLINE_STYLE);
    if k == W_NONE { return; }
    ow = max(1.0, floor(ow));
    let off = s_px(es, st, X_OUTLINE_OFFSET) * es.p_s;
    let i = shape_outset(s, max(off, 0.0 - min(s.x1 - s.x0, s.y1 - s.y0) / 2.0));
    let o = shape_outset(i, ow);
    let c = s_color(es, st, X_OUTLINE_COLOR);
    if k == W_SOLID || k == W_AUTO { fill_ring(es, o, i, c, 1.0); return; }
    // A shaped outline has continuous bands, without the four side joins.
    if sv(es, st, X_BORDER_SHAPE).k == CV_STR {
        if k == W_INSET || k == W_OUTSET { fill_ring(es, o, i, side_tone(es, k, c, 0, 0.0), 1.0); return; }
        if str_eq_ascii(es, k, "groove") || str_eq_ascii(es, k, "ridge") {
            let mid = shape_outset(i, ow / 2.0);
            fill_ring(es, o, mid, side_tone(es, k, c, 0, 0.0), 1.0);
            fill_ring(es, mid, i, side_tone(es, k, c, 0, 1.0), 1.0);
            return;
        }
    }
    let f = Sides { w: [ow; 4], k: [k; 4], c: [c; 4] };
    draw_sides(es, f, o);
}

// --------------------------------------------------------- border pictures
// The four lengths of a border-image property, onto out_ from the top
// clockwise: numbers times unit[i], percentages of w x h, auto less than 0.
fn image_four(es: Es&, st: i64, p: i64, unit: const f64[:], fs: f64, w: f64, h: f64, z: f64, out_: f64[4]&) -> bool {
    let mark = es.vt.len;
    let lo, hi = list_at(es, st, p, 0);
    css_tokens(es, lo, hi);
    var n: i64 = 0;
    var filled = false;
    for i in mark..es.vt.len {
        let t = es.vt[i];
        if t.t == VT_IDENT && str_eq_ascii(es, t.s, "fill") { filled = true; continue; }
        if n > 3 { break; }
        // each is put where it goes if it's the last there is
        for j in n..4 {
            if n == 1 && j == 2 || n == 3 && j < 3 { continue; }
            let base = if j % 2 == 0 { h } else { w };
            var v = -1.0;
            if t.t == VT_NUM { v = t.a * unit[j]; }
            else if t.t != VT_IDENT { v = css_calc_tok(es, t, fs, base / z) * z; }
            out_[j] = v;
            if n == 2 { break; }
        }
        n += 1;
    }
    es.vt.resize(mark);
    return filled;
}
// Draws border-image, if there is one: at shape s, with sides w wide.
fn draw_border_image(es: Es&, st: i64, s: const Shape&, w: const f64[:]) -> bool {
    let v = sv(es, st, X_BORDER_IMAGE_SOURCE);
    if v.k != CV_STR { return false; }
    let mark = es.vt.len;
    let lo, hi = list_at(es, st, X_BORDER_IMAGE_SOURCE, 0);
    css_tokens(es, lo, hi);
    if es.vt.len == mark { return false; }
    let tok = es.vt[mark];
    es.vt.resize(mark);
    let pic = pic_of(es, tok, false, st, v.source);
    if pic.k == 0 { return false; }
    let z = es.p_s;
    let fs = fs_for(es, st);
    var out_: f64[4] = [0.0; 4];
    let bw = s.x1 - s.x0; let bh = s.y1 - s.y0;
    let _f = image_four(es, st, X_BORDER_IMAGE_OUTSET, w, fs, bw, bh, z, out_);
    let ax = r0(s.x0 - out_[3]); let ay = r0(s.y0 - out_[0]);
    let aw = r0(s.x1 + out_[1]) - ax; let ah = r0(s.y1 + out_[2]) - ay;
    if aw <= 0.0 || ah <= 0.0 { return true; }
    // how big the picture is
    var iw = pic.w; var ih = pic.h;
    if pic.k == 3 || iw <= 0.0 && ih <= 0.0 { iw = aw / z; ih = ah / z; }
    else if iw <= 0.0 { iw = if pic.r > 0.0 { ih * pic.r } else { aw / z }; }
    else if ih <= 0.0 { ih = if pic.r > 0.0 { iw / pic.r } else { ah / z }; }
    var cut: f64[4] = [0.0; 4];
    let ones: f64[4] = [1.0; 4];
    let fill = image_four(es, st, X_BORDER_IMAGE_SLICE, ones[..], fs, iw, ih, 1.0, cut);
    for j in 4 { cut[j] = max(0.0, min(cut[j], if j % 2 == 0 { ih } else { iw })); }
    var wide: f64[4] = [0.0; 4];
    let _g = image_four(es, st, X_BORDER_IMAGE_WIDTH, w, fs, aw, ah, z, wide);
    for j in 4 { if wide[j] < 0.0 { wide[j] = if pic.k == 3 { w[j] } else { cut[j] * z }; } }
    let k = min(1.0, min(aw / max(0.0001, wide[1] + wide[3]), ah / max(0.0001, wide[0] + wide[2])));
    for j in 4 { wide[j] = r0(wide[j] * k); }
    // how the sides go on
    var how: i64[2] = [0; 2];
    let a0, a1 = list_at(es, st, X_BORDER_IMAGE_REPEAT, 0);
    css_tokens(es, a0, a1);
    var n: i64 = 0;
    for i in mark..es.vt.len {
        let t = es.vt[i];
        var h: i64 = 0;
        if str_eq_ascii(es, t.s, "repeat") { h = 1; } else if str_eq_ascii(es, t.s, "space") { h = 2; } else if str_eq_ascii(es, t.s, "round") { h = 3; }
        if n == 0 { how[0] = h; how[1] = h; } else { how[1] = h; }
        n += 1;
    }
    es.vt.resize(mark);
    let xs: f64[4] = [ax, ax + wide[3], ax + aw - wide[1], ax + aw];
    let ys: f64[4] = [ay, ay + wide[0], ay + ah - wide[2], ay + ah];
    let us: f64[4] = [0.0, cut[3], iw - cut[1], iw];
    let vs: f64[4] = [0.0, cut[0], ih - cut[2], ih];
    for row in 3 {
        for col in 3 {
            if row == 1 && col == 1 && !fill { continue; }
            let x0 = xs[col]; let x1 = xs[col + 1]; let y0 = ys[row]; let y1 = ys[row + 1];
            let sw = us[col + 1] - us[col]; let sh = vs[row + 1] - vs[row];
            if x1 <= x0 || y1 <= y0 || sw <= 0.0 || sh <= 0.0 { continue; }
            var tw = x1 - x0; var th = y1 - y0;
            var ox = x0; var oy = y0; var px = tw; var py = th;
            // tiles are as big as the side they are of makes them
            if col == 1 && how[0] != 0 {
                var by = 1.0;
                if row != 1 { by = th / sh; } else if wide[0] > 0.0 && cut[0] > 0.0 { by = wide[0] / cut[0]; } else if wide[2] > 0.0 && cut[2] > 0.0 { by = wide[2] / cut[2]; } else { by = z; }
                let o, t, p = tile_run(how[0], x0, x1 - x0, sw * by);
                ox = o; tw = t; px = p;
            }
            if row == 1 && how[1] != 0 {
                var by = 1.0;
                if col != 1 { by = (x1 - x0) / sw; } else if wide[3] > 0.0 && cut[3] > 0.0 { by = wide[3] / cut[3]; } else if wide[1] > 0.0 && cut[1] > 0.0 { by = wide[1] / cut[1]; } else { by = z; }
                let o, t, p = tile_run(how[1], y0, y1 - y0, sh * by);
                oy = o; th = t; py = p;
            }
            if tw <= 0.0 || th <= 0.0 { continue; }
            let area = Shape { x0: x0, y0: y0, x1: x1, y1: y1 };
            es.tile_cut = Cut { on: true, x: us[col], y: vs[row], w: sw, h: sh, iw: iw, ih: ih };
            draw_tiles(es, st, pic, tok, area, ox, oy, tw, th, px, py, col == 1, row == 1, 0);
            es.tile_cut.on = false;
        }
    }
    return true;
}
// Where the first of the tiles t long in room from x starts, how long they are and how far apart.
fn tile_run(how: i64, x: f64, room: f64, t: f64) -> f64, f64, f64 {
    if how == 3 { let n = max(1.0, r0(room / t)); return x, room / n, room / n; }
    if how == 2 {
        let n = floor(room / t + 0.0001);
        if n < 1.0 { return x, 0.0, 1.0; }
        let gap = (room - n * t) / (n + 1.0);
        return x + gap, t, t + gap;
    }
    return x + (room - t) / 2.0, t, t;
}
