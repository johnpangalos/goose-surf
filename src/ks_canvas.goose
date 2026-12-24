// Canvas: paths, strokes, paints and compositing, onto images (Es.imgs, four
// bytes a pixel, not multiplied by alpha). The interfaces are in
// web/9-canvas.js; what they pass is lists of numbers, kept in Es.cv_num while
// a call runs. A path is its commands one after the other: 0 x y moves, 1 x y
// draws a line, 2 and 3 curves with one and two control points, 4 closes.
import ks_paint;
import ks_svg;
import ks_bidi;
import ks_filter;

const CV_SOLID: i64 = 0;
const CV_LINEAR: i64 = 1;
const CV_RADIAL: i64 = 2;
const CV_CONIC: i64 = 3;
const CV_IMAGE: i64 = 4;
const CV_SMOOTH: f64 = 0.92; // the cosine of the sharpest turn inside a curve

// Reads a list into Es.cv_num: where it starts, and how long it is.
fn cv_read(es: Es&, v: Val) -> i64, i64 {
    let from = es.cv_num.len;
    if v.k != VK_OBJ { return from, 0; }
    let n = es.objs[v.r].el_len;
    for i in n { let x = el_get(es, v.r, i); es.cv_num.push(if x.k == VK_NUM { x.n } else { 0.0 }); }
    return from, n;
}
fn cv_seg(es: Es&, x0: f64, y0: f64, x1: f64, y1: f64) { es.segs.push(x0); es.segs.push(y0); es.segs.push(x1); es.segs.push(y1); }
fn cv_steps(d: f64) -> i64 { return max(6, min(96, ceil_f(sqrt(d) * 1.6) as! i64)); }
fn cv_nan() -> f64 { let z = 0.0; return z / z; }
// How many numbers follow a command.
fn cv_args(op: f64) -> i64 {
    if op == 2.0 { return 4; }
    if op == 3.0 { return 6; }
    if op == 4.0 { return 0; }
    return 2;
}
// The path's edges as segments. (`close`: every subpath, as filling does;
// otherwise segments of x0 = NaN part the subpaths, with y0 = 1 when closed.)
fn cv_flatten(es: Es&, from: i64, n: i64, close: bool) {
    es.segs.clear();
    var i = from;
    var x = 0.0; var y = 0.0; var sx = 0.0; var sy = 0.0;
    var open = false;
    while i < from + n {
        let op = es.cv_num[i];
        let k = cv_args(op);
        if i + k >= from + n { break; }
        if op == 0.0 {
            if open {
                if close { cv_seg(es, x, y, sx, sy); } else { cv_seg(es, cv_nan(), 0.0, 0.0, 0.0); }
            }
            x = es.cv_num[i + 1]; y = es.cv_num[i + 2];
            sx = x; sy = y;
            open = true;
        } else if op == 1.0 {
            let a = es.cv_num[i + 1]; let b = es.cv_num[i + 2];
            cv_seg(es, x, y, a, b);
            x = a; y = b;
        } else if op == 4.0 {
            cv_seg(es, x, y, sx, sy);
            x = sx; y = sy;
            if !close { cv_seg(es, cv_nan(), 1.0, 0.0, 0.0); }
            // what follows without a move starts here again
            open = false;
            if i + 1 < from + n && es.cv_num[i + 1] != 0.0 { open = true; }
        } else {
            let a = es.cv_num[i + 1]; let b = es.cv_num[i + 2]; let c = es.cv_num[i + 3]; let d = es.cv_num[i + 4];
            var e = c; var f = d;
            var len = abs_f(a - x) + abs_f(b - y) + abs_f(c - a) + abs_f(d - b);
            if op == 3.0 { e = es.cv_num[i + 5]; f = es.cv_num[i + 6]; len += abs_f(e - c) + abs_f(f - d); }
            var m = cv_steps(len);
            if len == 0.0 { m = 0; }
            // a stroke starts and ends in the curve's own direction
            if !close && m > 0 { m += 2; }
            var px = x; var py = y;
            for s in 1..m + 1 {
                var t = (s as f64) / (m as f64);
                if !close {
                    t = ((s - 1) as f64) / ((m - 2) as f64);
                    if s == 1 { t = 0.0005; } else if s == m - 1 { t = 0.9995; } else if s == m { t = 1.0; }
                }
                let u = 1.0 - t;
                var qx = u * u * x + 2.0 * u * t * a + t * t * c;
                var qy = u * u * y + 2.0 * u * t * b + t * t * d;
                if op == 3.0 {
                    qx = u * u * u * x + 3.0 * u * u * t * a + 3.0 * u * t * t * c + t * t * t * e;
                    qy = u * u * u * y + 3.0 * u * u * t * b + 3.0 * u * t * t * d + t * t * t * f;
                }
                cv_seg(es, px, py, qx, qy);
                px = qx; py = qy;
            }
            x = e; y = f;
        }
        i += k + 1;
    }
    if open { if close { cv_seg(es, x, y, sx, sy); } else { cv_seg(es, cv_nan(), 0.0, 0.0, 0.0); } }
}
// How much of each pixel of the w x h region at (x0, y0) the segments' inside
// covers, pushed onto Es.cv_cov (or multiplied with its last part).
fn cv_cover(es: Es&, x0: f64, y0: f64, w: i64, h: i64, evenodd: bool, also: bool) {
    let row = w + 2;
    es.acc.clear();
    es.acc.resize(row * h, 0.0);
    var i: i64 = 0;
    while i < es.segs.len {
        acc_line(es, row, h, es.segs[i] - x0, es.segs[i + 1] - y0, es.segs[i + 2] - x0, es.segs[i + 3] - y0);
        i += 4;
    }
    let at = es.cv_cov.len - w * h;
    for y in h {
        var sum = 0.0;
        for x in w {
            sum += es.acc[y * row + x];
            var c = abs_f(sum);
            if evenodd { c = c - 2.0 * floor(c / 2.0); if c > 1.0 { c = 2.0 - c; } }
            else { c = min(c, 1.0); }
            if c < 0.0005 { c = 0.0; }
            if also { es.cv_cov[at + y * w + x] = es.cv_cov[at + y * w + x] * c; } else { es.cv_cov.push(c); }
        }
    }
}
// The colour at paint position t: red, green, blue and alpha, not multiplied.
fn cv_stop(es: const Es&, from: i64, n: i64, t: f64) -> f64, f64, f64, f64 {
    let k = n / 5;
    if k == 0 { return 0.0, 0.0, 0.0, 0.0; }
    var i: i64 = 0;
    while i < k && es.cv_num[from + i * 5] <= t { i += 1; }
    if i == 0 { return es.cv_num[from + 1], es.cv_num[from + 2], es.cv_num[from + 3], es.cv_num[from + 4]; }
    let a = from + (i - 1) * 5;
    if i == k { return es.cv_num[a + 1], es.cv_num[a + 2], es.cv_num[a + 3], es.cv_num[a + 4]; }
    let b = a + 5;
    let f = (t - es.cv_num[a]) / (es.cv_num[b] - es.cv_num[a]);
    let g = 1.0 - f;
    return es.cv_num[a + 1] * g + es.cv_num[b + 1] * f, es.cv_num[a + 2] * g + es.cv_num[b + 2] * f, es.cv_num[a + 3] * g + es.cv_num[b + 3] * f, es.cv_num[a + 4] * g + es.cv_num[b + 4] * f;
}
fn cv_wrap(v: i64, n: i64, again: bool) -> i64 {
    if v >= 0 && v < n { return v; }
    if !again { return -1; }
    let m = v % n;
    if m < 0 { return m + n; }
    return m;
}
// The paint's colour at the device point (x, y), multiplied by its alpha.
// q: [kind, alpha, operation, rule, device to paint matrix (6), what the kind needs].
fn cv_paint(es: const Es&, q: i64, stops: i64, n_stops: i64, dx: f64, dy: f64, source: i64) -> f64, f64, f64, f64 {
    let kind = es.cv_num[q] as! i64;
    let o = q + 10;
    if kind == CV_SOLID { let a = es.cv_num[o + 3]; return es.cv_num[o] * a, es.cv_num[o + 1] * a, es.cv_num[o + 2] * a, a; }
    let x = es.cv_num[q + 4] * dx + es.cv_num[q + 6] * dy + es.cv_num[q + 8];
    let y = es.cv_num[q + 5] * dx + es.cv_num[q + 7] * dy + es.cv_num[q + 9];
    if kind == CV_IMAGE {
        // [image, across, down, smooth, part (4), filling]
        let m = es.imgs[es.cv_num[o] as! i64];
        let fill = es.cv_num[o + 8] != 0.0;  // stay inside the part, to its edges
        let rx = es.cv_num[o + 1] != 0.0; let ry = es.cv_num[o + 2] != 0.0;
        let lx = es.cv_num[o + 4] as! i64; let ly = es.cv_num[o + 5] as! i64;
        let hx = (es.cv_num[o + 4] + es.cv_num[o + 6]) as! i64; let hy = (es.cv_num[o + 5] + es.cv_num[o + 7]) as! i64;
        if m.w < 1 || m.h < 1 { return 0.0, 0.0, 0.0, 0.0; }
        let kx = sqrt(es.cv_num[q + 4] * es.cv_num[q + 4] + es.cv_num[q + 5] * es.cv_num[q + 5]);
        let ky = sqrt(es.cv_num[q + 6] * es.cv_num[q + 6] + es.cv_num[q + 7] * es.cv_num[q + 7]);
        let smooth = es.cv_num[o + 3] != 0.0;
        var r = 0.0; var g = 0.0; var b = 0.0; var a = 0.0;
        var grid: i64 = 1;
        if smooth && max(kx, ky) > 1.0 { grid = min(8, ceil_f(max(kx, ky)) as! i64); }
        for j in grid { for i in grid {
            let ox = ((i as f64) + 0.5) / (grid as f64) - 0.5; let oy = ((j as f64) + 0.5) / (grid as f64) - 0.5;
            let u = x + ox * es.cv_num[q + 4] + oy * es.cv_num[q + 6];
            let v = y + ox * es.cv_num[q + 5] + oy * es.cv_num[q + 7];
            let soft = smooth && grid == 1;
            var fu = floor(u); var fv = floor(v);
            if soft { fu = floor(u - 0.5); fv = floor(v - 0.5); }
            if abs_f(fu) > 1.0e9 || abs_f(fv) > 1.0e9 { continue; }
            let pts: i64 = if soft { 4 } else { 1 };
            for c in pts {
                var w = 1.0;
                if soft {
                    let wx = u - 0.5 - fu; let wy = v - 0.5 - fv;
                    w = (if (c & 1) == 0 { 1.0 - wx } else { wx }) * (if (c >> 1) == 0 { 1.0 - wy } else { wy });
                    if w < 0.0001 { continue; }
                }
                var sx = (fu as! i64) + (c & 1); var sy = (fv as! i64) + (c >> 1);
                if fill { sx = max(lx, min(hx - 1, sx)); sy = max(ly, min(hy - 1, sy)); if sx < 0 || sy < 0 || sx >= m.w || sy >= m.h { continue; } }
                else { sx = cv_wrap(sx, m.w, rx); sy = cv_wrap(sy, m.h, ry); if sx < 0 || sy < 0 { continue; } }
                if source >= 0 {
                    let pos = source + (sy * m.w + sx) * 16;
                    let pa = w * typed_read_num(es, pos + 12, TK_F32);
                    r += pa * typed_read_num(es, pos, TK_F32);
                    g += pa * typed_read_num(es, pos + 4, TK_F32);
                    b += pa * typed_read_num(es, pos + 8, TK_F32);
                    a += pa;
                } else {
                    let at = m.at + (sy * m.w + sx) * 4;
                    let pa = w * (es.ipix[at + 3] as f64) / 255.0;
                    r += pa * (es.ipix[at] as f64) / 255.0; g += pa * (es.ipix[at + 1] as f64) / 255.0; b += pa * (es.ipix[at + 2] as f64) / 255.0; a += pa;
                }
            }
        } }
        let k = 1.0 / ((grid * grid) as f64);
        return r * k, g * k, b * k, a * k;
    }
    var t = 0.0;
    if kind == CV_LINEAR {
        let gx = es.cv_num[o + 2] - es.cv_num[o]; let gy = es.cv_num[o + 3] - es.cv_num[o + 1];
        let l = gx * gx + gy * gy;
        if l == 0.0 { return 0.0, 0.0, 0.0, 0.0; }
        t = ((x - es.cv_num[o]) * gx + (y - es.cv_num[o + 1]) * gy) / l;
    } else if kind == CV_RADIAL {
        let x0 = es.cv_num[o]; let y0 = es.cv_num[o + 1]; let r0_ = es.cv_num[o + 2];
        let cx = es.cv_num[o + 3] - x0; let cy = es.cv_num[o + 4] - y0; let dr = es.cv_num[o + 5] - r0_;
        if cx == 0.0 && cy == 0.0 && dr == 0.0 { return 0.0, 0.0, 0.0, 0.0; }
        let px = x - x0; let py = y - y0;
        // the largest t whose circle passes here, with a radius that is not negative
        let a = cx * cx + cy * cy - dr * dr;
        let b = px * cx + py * cy + r0_ * dr;
        let c = px * px + py * py - r0_ * r0_;
        var ok = false;
        if abs_f(a) < 0.0000001 {
            if b != 0.0 { t = c / (2.0 * b); ok = r0_ + t * dr >= 0.0; }
        } else {
            let d = b * b - a * c;
            if d >= 0.0 {
                let s = sqrt(d);
                let t1 = max((b + s) / a, (b - s) / a); let t2 = min((b + s) / a, (b - s) / a);
                if r0_ + t1 * dr >= 0.0 { t = t1; ok = true; } else if r0_ + t2 * dr >= 0.0 { t = t2; ok = true; }
            }
        }
        if !ok { return 0.0, 0.0, 0.0, 0.0; }
    } else {
        t = (m_atan2(y - es.cv_num[o + 2], x - es.cv_num[o + 1]) - es.cv_num[o]) / 6.283185307179586;
        t = t - floor(t);
    }
    let r, g, b, a = cv_stop(es, stops, n_stops, t);
    return r * a, g * a, b * a, a;
}
// How a blend mode mixes one channel, below b and above s.
fn cv_blend(op: i64, b: f64, s: f64) -> f64 {
    if op == 11 { return b * s; }
    if op == 12 { return b + s - b * s; }
    if op == 13 { return cv_blend_hard(s, b); }
    if op == 14 { return min(b, s); }
    if op == 15 { return max(b, s); }
    if op == 16 { if b <= 0.0 { return 0.0; } if s >= 1.0 { return 1.0; } return min(1.0, b / (1.0 - s)); }
    if op == 17 { if b >= 1.0 { return 1.0; } if s <= 0.0 { return 0.0; } return 1.0 - min(1.0, (1.0 - b) / s); }
    if op == 18 { return cv_blend_hard(b, s); }
    if op == 19 {
        if s <= 0.5 { return b - (1.0 - 2.0 * s) * b * (1.0 - b); }
        var d = sqrt(b);
        if b <= 0.25 { d = ((16.0 * b - 12.0) * b + 4.0) * b; }
        return b + (2.0 * s - 1.0) * (d - b);
    }
    if op == 20 { return abs_f(b - s); }
    return b + s - 2.0 * b * s; // 21
}
fn cv_blend_hard(b: f64, s: f64) -> f64 { if s <= 0.5 { return b * 2.0 * s; } let t = 2.0 * s - 1.0; return b + t - b * t; }
fn cv_lum(r: f64, g: f64, b: f64) -> f64 { return 0.3 * r + 0.59 * g + 0.11 * b; }
// The colour with another luminosity.
fn cv_set_lum(r0_: f64, g0: f64, b0: f64, l: f64) -> f64, f64, f64 {
    let d = l - cv_lum(r0_, g0, b0);
    var r = r0_ + d; var g = g0 + d; var b = b0 + d;
    let m = cv_lum(r, g, b);
    let n = min(r, min(g, b)); let x = max(r, max(g, b));
    if n < 0.0 { r = m + (r - m) * m / (m - n); g = m + (g - m) * m / (m - n); b = m + (b - m) * m / (m - n); }
    if x > 1.0 { r = m + (r - m) * (1.0 - m) / (x - m); g = m + (g - m) * (1.0 - m) / (x - m); b = m + (b - m) * (1.0 - m) / (x - m); }
    return r, g, b;
}
fn cv_set_sat(r: f64, g: f64, b: f64, s: f64) -> f64, f64, f64 {
    let n = min(r, min(g, b)); let x = max(r, max(g, b));
    if x <= n { return 0.0, 0.0, 0.0; }
    return (r - n) * s / (x - n), (g - n) * s / (x - n), (b - n) * s / (x - n);
}
// Puts a colour (multiplied by its alpha) onto the pixel at es.ipix[at],
// as far as the clip lets it through.
fn cv_mix(es: Es&, at: i64, fp: i64, op: i64, r: f64, g: f64, b: f64, a: f64, clip: f64) {
    if clip <= 0.0 { return; }
    var da = 0.0; var dr = 0.0; var dg = 0.0; var db = 0.0;
    if fp >= 0 {
        dr = typed_read_num(es, fp, TK_F32); dg = typed_read_num(es, fp + 4, TK_F32);
        db = typed_read_num(es, fp + 8, TK_F32); da = typed_read_num(es, fp + 12, TK_F32);
    } else {
        da = (es.ipix[at + 3] as f64) / 255.0;
        dr = (es.ipix[at] as f64) / 255.0; dg = (es.ipix[at + 1] as f64) / 255.0; db = (es.ipix[at + 2] as f64) / 255.0;
    }
    var fa = 1.0; var fb = 1.0 - a;
    var nr = 0.0; var ng = 0.0; var nb = 0.0; var na = 0.0;
    if op == 26 {
        na = 0.0; nr = 0.0; ng = 0.0; nb = 0.0;
    } else if op >= 11 {
        na = a + da * (1.0 - a);
        var sr = 0.0; var sg = 0.0; var sb = 0.0;
        if a > 0.0 { sr = min(1.0, r / a); sg = min(1.0, g / a); sb = min(1.0, b / a); }
        var br = 0.0; var bg = 0.0; var bb = 0.0;
        if op <= 21 { br = cv_blend(op, dr, sr); bg = cv_blend(op, dg, sg); bb = cv_blend(op, db, sb); }
        else if op == 22 { // hue
            let hr, hg, hb = cv_set_sat(sr, sg, sb, max(dr, max(dg, db)) - min(dr, min(dg, db)));
            let xr, xg, xb = cv_set_lum(hr, hg, hb, cv_lum(dr, dg, db));
            br = xr; bg = xg; bb = xb;
        } else if op == 23 { // saturation
            let hr, hg, hb = cv_set_sat(dr, dg, db, max(sr, max(sg, sb)) - min(sr, min(sg, sb)));
            let xr, xg, xb = cv_set_lum(hr, hg, hb, cv_lum(dr, dg, db));
            br = xr; bg = xg; bb = xb;
        } else if op == 24 { let xr, xg, xb = cv_set_lum(sr, sg, sb, cv_lum(dr, dg, db)); br = xr; bg = xg; bb = xb; }
        else { let xr, xg, xb = cv_set_lum(dr, dg, db, cv_lum(sr, sg, sb)); br = xr; bg = xg; bb = xb; }
        nr = r * (1.0 - da) + dr * da * (1.0 - a) + a * da * br;
        ng = g * (1.0 - da) + dg * da * (1.0 - a) + a * da * bg;
        nb = b * (1.0 - da) + db * da * (1.0 - a) + a * da * bb;
    } else {
        match op {
            1 => { fa = da; fb = 0.0; },
            2 => { fa = 1.0 - da; fb = 0.0; },
            3 => { fa = da; },
            4 => { fa = 1.0 - da; fb = 1.0; },
            5 => { fa = 0.0; fb = a; },
            6 => { fa = 0.0; },
            7 => { fa = 1.0 - da; fb = a; },
            8 => { fb = 1.0; },
            9 => { fb = 0.0; },
            10 => { fa = 1.0 - da; },
            _ => {},
        }
        na = min(1.0, a * fa + da * fb);
        nr = r * fa + dr * da * fb; ng = g * fa + dg * da * fb; nb = b * fa + db * da * fb;
        if fp < 0 { nr = min(na, nr); ng = min(na, ng); nb = min(na, nb); }
    }
    if clip < 1.0 {
        let keep = 1.0 - clip;
        nr = nr * clip + dr * da * keep; ng = ng * clip + dg * da * keep; nb = nb * clip + db * da * keep; na = na * clip + da * keep;
    }
    if fp >= 0 {
        let scale = if na > 0.0 { 1.0 / na } else { 0.0 };
        typed_write_num(es, fp, TK_F32, nr * scale);
        typed_write_num(es, fp + 4, TK_F32, ng * scale);
        typed_write_num(es, fp + 8, TK_F32, nb * scale);
        typed_write_num(es, fp + 12, TK_F32, na);
        return;
    }
    if na < 0.001 { put_px(es, at, 0, 0, 0, 0); return; }
    put_px(es, at, clamp8(nr / na * 255.0), clamp8(ng / na * 255.0), clamp8(nb / na * 255.0), clamp8(na * 255.0));
}
// Blurs the w x h numbers at the end of Es.cv_cov.
fn cv_blur(es: Es&, w: i64, h: i64, sigma: f64) {
    let reach = ceil_f(sigma * 3.0) as! i64;
    let at = es.cv_cov.len - w * h;
    let cov = es.cv_cov[at..at + w * h];
    var ix0 = w; var iy0 = h; var ix1: i64 = 0; var iy1: i64 = 0;
    for y in h {
        let row = y * w;
        var l: i64 = 0;
        while l < w && cov[row + l] == 0.0 { l += 1; }
        if l < w {
            var r = w;
            while r > l && cov[row + r - 1] == 0.0 { r -= 1; }
            if l < ix0 { ix0 = l; }
            if r > ix1 { ix1 = r; }
            if y < iy0 { iy0 = y; }
            iy1 = y + 1;
        }
    }
    if ix1 <= ix0 || iy1 <= iy0 { return; }
    es.acc.clear();
    var total = 0.0;
    for i in reach * 2 + 1 { let d = (i - reach) as f64; let k = m_exp(-d * d / (2.0 * sigma * sigma)); es.acc.push(k); total += k; }
    let tmp = es.acc.len;
    es.acc.resize(tmp + max(w, h), 0.0);
    let kern = es.acc[0..tmp];
    let buf = es.acc[tmp..tmp + max(w, h)];
    let hx0 = max(0, ix0 - reach);
    let hx1 = min(w, ix1 + reach);
    for y in iy0..iy1 {
        let row = y * w;
        for x in ix0..ix1 { buf[x] = cov[row + x]; }
        for x in hx0..hx1 {
            var s = 0.0;
            let k0 = max(ix0, x - reach);
            let k1 = min(ix1, x + reach + 1);
            for xx in k0..k1 { s += kern[xx - x + reach] * buf[xx]; }
            cov[row + x] = s / total;
        }
    }
    let vy0 = max(0, iy0 - reach);
    let vy1 = min(h, iy1 + reach);
    for x in hx0..hx1 {
        for y in iy0..iy1 { buf[y] = cov[y * w + x]; }
        for y in vy0..vy1 {
            var s = 0.0;
            let k0 = max(iy0, y - reach);
            let k1 = min(iy1, y + reach + 1);
            for yy in k0..k1 { s += kern[yy - y + reach] * buf[yy]; }
            cov[y * w + x] = s / total;
        }
    }
}
// filterBitmap(bitmap, ops): the functions of ctx.filter on its pixels, in
// order: 0 sigma blurs; 1, three rows [r, g, b, offset] and a factor for
// alpha maps colours; 2 x y sigma r g b a puts a shadow below.
fn cv_filter(es: Es&, img: i64, list: Val) {
    es.cv_num.clear();
    let f, len = cv_read(es, list);
    let m = es.imgs[img];
    let w = m.w; let h = m.h; let n = w * h;
    if n < 1 { return; }
    let before = es.fpx.len;
    let at = fx_new(es, n);
    for i in n {
        let p = m.at + i * 4;
        let a = (es.ipix[p + 3] as f64) / 255.0;
        for j in 3 { es.fpx[at + i * 4 + j] = ((es.ipix[p + j] as f64) / 255.0 * a) as f32; }
        es.fpx[at + i * 4 + 3] = a as f32;
    }
    var i = f;
    while i < f + len {
        let kind = es.cv_num[i] as! i64;
        if kind == 0 {
            let sigma = es.cv_num[i + 1];
            fx_blur(es, at, w, h, sigma, sigma);
            i += 2;
        } else if kind == 1 {
            for p in n {
                let q = at + p * 4;
                let a = es.fpx[q + 3] as f64;
                var c: f64[3] = [0.0; 3];
                if a > 0.0 { for j in 3 { c[j] = min(1.0, (es.fpx[q + j] as f64) / a); } }
                let na = a * es.cv_num[i + 13];
                for j in 3 {
                    let r = i + 1 + j * 4;
                    let v = es.cv_num[r] * c[0] + es.cv_num[r + 1] * c[1] + es.cv_num[r + 2] * c[2] + es.cv_num[r + 3];
                    es.fpx[q + j] = (max(0.0, min(1.0, v)) * na) as f32;
                }
                es.fpx[q + 3] = na as f32;
            }
            i += 14;
        } else {
            // the offset is kept within reach of the picture
            let dx = max(-(w as f64), min(w as f64, es.cv_num[i + 1]));
            let dy = max(-(h as f64), min(h as f64, es.cv_num[i + 2]));
            let sigma = es.cv_num[i + 3];
            let sh = fx_new(es, n);
            let ox = floor(dx) as! i64; let oy = floor(dy) as! i64;
            let tx = dx - (ox as f64); let ty = dy - (oy as f64);
            for y in h { for x in w {
                var s = 0.0;
                for ky in 2 { for kx in 2 {
                    let px = x - ox - kx; let py = y - oy - ky;
                    if px < 0 || py < 0 || px >= w || py >= h { continue; }
                    let share = (if kx == 0 { 1.0 - tx } else { tx }) * (if ky == 0 { 1.0 - ty } else { ty });
                    s += share * (es.fpx[at + (py * w + px) * 4 + 3] as f64);
                } }
                let a = s * es.cv_num[i + 7];
                let q = sh + (y * w + x) * 4;
                for j in 3 { es.fpx[q + j] = (es.cv_num[i + 4 + j] * a) as f32; }
                es.fpx[q + 3] = a as f32;
            } }
            if sigma > 0.0 { fx_blur(es, sh, w, h, sigma, sigma); }
            fx_over(es, sh, at, n);
            for k in n * 4 { let v = es.fpx[sh + k]; es.fpx[at + k] = v; }
            es.fpx.resize(sh, 0.0);
            i += 8;
        }
    }
    for p in n {
        let q = at + p * 4;
        let a = es.fpx[q + 3] as f64;
        let to = m.at + p * 4;
        if a < 0.001 { put_px(es, to, 0, 0, 0, 0); continue; }
        put_px(es, to, clamp8((es.fpx[q] as f64) / a * 255.0), clamp8((es.fpx[q + 1] as f64) / a * 255.0), clamp8((es.fpx[q + 2] as f64) / a * 255.0), clamp8(a * 255.0));
    }
    es.fpx.resize(before, 0.0);
    bitmap_written(es, img, 0, h);
}
// draw(image, path, paint, stops, clips, shadow): fills a path. clips: one
// list for each, [rule, path...]. shadow: [x, y, blur, r, g, b, a] or none.
fn bitmap_written(es: Es&, img: i64, first: i64, end: i64) {
    let m = es.imgs[img];
    let y = max(0, first);
    let z = min(m.h, end);
    if y >= z { return; }
    // A transform may retain the pixels even after the flat painter has
    // consumed the dirty rows. Keep a monotonic revision for those layers.
    es.paint_serial += 1;
    es.imgs[img].previous_write = m.written;
    es.imgs[img].write_y0 = y;
    es.imgs[img].write_y1 = z;
    es.imgs[img].written = es.paint_serial;
    es.imgs[img].dirty_start = if m.dirty_end == 0 { y } else { min(m.dirty_start, y) };
    es.imgs[img].dirty_end = max(m.dirty_end, z);
}
fn cv_float_surface(es: const Es&, buf: Val, img: i64) -> i64 {
    if buf.k != VK_OBJ || es.objs[buf.r].cls != OC_BUFFER || img < 0 || img >= es.imgs.len { return -1; }
    let m = es.imgs[img];
    if es.objs[buf.r].b != m.w * m.h * 16 { return -1; }
    return es.objs[buf.r].a;
}
fn cv_draw(es: Es&, img: i64, path: Val, paint: Val, stop_list: Val, clips: Val, shadow: Val, dst_buf: Val, src_buf: Val) {
    es.cv_num.clear();
    es.cv_cov.clear();
    let m = es.imgs[img];
    let pf, pn = cv_read(es, path);
    let q, qn = cv_read(es, paint);
    let sf, sn = cv_read(es, stop_list);
    let hf, hn = cv_read(es, shadow);
    if qn < 10 || m.w < 1 || m.h < 1 { return; }
    let hdr = cv_float_surface(es, dst_buf, img);
    let solid = qn == 17 && es.cv_num[q] == 0.0;
    var source: i64 = -1;
    if hdr >= 0 && qn >= 19 && es.cv_num[q] == 4.0 {
        source = cv_float_surface(es, src_buf, es.cv_num[q + 10] as! i64);
    }
    let alpha = es.cv_num[q + 1];
    let op = es.cv_num[q + 2] as! i64;
    let evenodd = es.cv_num[q + 3] != 0.0;
    cv_flatten(es, pf, pn, true);
    // Fast path for integer axis-aligned solid fillRect / clearRect without shadow or active clip.
    let no_clip = clips.k != VK_OBJ || es.objs[clips.r].el_len == 0;
    if hdr < 0 && hn == 0 && no_clip && qn >= 14 && (es.cv_num[q] as! i64) == CV_SOLID &&
       (op == 0 || (op == 6 && alpha == 1.0 && es.cv_num[q + 13] == 1.0)) && es.segs.len == 16 {
        let s = es.segs[0..16];
        let closed = s[2] == s[4] && s[3] == s[5] && s[6] == s[8] && s[7] == s[9] &&
                     s[10] == s[12] && s[11] == s[13] && s[14] == s[0] && s[15] == s[1];
        let rect_hv = (s[1] == s[3] && s[0] != s[2] && s[4] == s[6] && s[5] != s[7] &&
                       s[9] == s[11] && s[8] != s[10] && s[12] == s[14] && s[13] != s[15]) ||
                      (s[0] == s[2] && s[1] != s[3] && s[5] == s[7] && s[4] != s[6] &&
                       s[8] == s[10] && s[9] != s[11] && s[13] == s[15] && s[12] != s[14]);
        if closed && rect_hv {
            let rx0 = min(s[0], s[8]); let rx1 = max(s[0], s[8]);
            let ry0 = min(s[1], s[9]); let ry1 = max(s[1], s[9]);
            if rx1 > rx0 && ry1 > ry0 &&
               rx0 == floor(rx0) && rx1 == floor(rx1) && ry0 == floor(ry0) && ry1 == floor(ry1) &&
               abs_f(rx0) < 1.0e8 && abs_f(rx1) < 1.0e8 && abs_f(ry0) < 1.0e8 && abs_f(ry1) < 1.0e8 {
                let ix0 = max(0, rx0 as! i64); let ix1 = min(m.w, rx1 as! i64);
                let iy0 = max(0, ry0 as! i64); let iy1 = min(m.h, ry1 as! i64);
                if ix1 <= ix0 || iy1 <= iy0 { return; }
                let eff_a = alpha * es.cv_num[q + 13];
                if op == 0 && eff_a <= 0.0 { return; }
                bitmap_written(es, img, iy0, iy1);
                let sr_f = min(1.0, es.cv_num[q + 10]);
                let sg_f = min(1.0, es.cv_num[q + 11]);
                let sb_f = min(1.0, es.cv_num[q + 12]);
                let rw = ix1 - ix0;
                let row_bytes = rw * 4;
                if op == 6 || eff_a >= 1.0 {
                    let r8 = if op == 6 { 0 as u8 } else { clamp8(sr_f * 255.0) as! u8 };
                    let g8 = if op == 6 { 0 as u8 } else { clamp8(sg_f * 255.0) as! u8 };
                    let b8 = if op == 6 { 0 as u8 } else { clamp8(sb_f * 255.0) as! u8 };
                    let a8 = if op == 6 { 0 as u8 } else { 255 as u8 };
                    for y in iy0..iy1 {
                        let base = m.at + (y * m.w + ix0) * 4;
                        let dst = es.ipix[base..base + row_bytes];
                        var off: i64 = 0;
                        if op == 6 {
                            while off + 16 <= row_bytes {
                                let d = dst[off..off + 16];
                                const for <J> in [0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15] { d[J] = 0; }
                                off += 16;
                            }
                            while off < row_bytes { dst[off] = 0; off += 1; }
                        } else {
                            while off + 16 <= row_bytes {
                                let d = dst[off..off + 16];
                                const for <J> in [0, 4, 8, 12] {
                                    d[J] = r8; d[J + 1] = g8; d[J + 2] = b8; d[J + 3] = a8;
                                }
                                off += 16;
                            }
                            while off < row_bytes {
                                dst[off] = r8; dst[off + 1] = g8; dst[off + 2] = b8; dst[off + 3] = a8;
                                off += 4;
                            }
                        }
                    }
                } else {
                    let pr = sr_f * eff_a;
                    let pg = sg_f * eff_a;
                    let pb = sb_f * eff_a;
                    let inv_a = 1.0 - eff_a;
                    let r8_0 = clamp8(sr_f * 255.0) as! u8;
                    let g8_0 = clamp8(sg_f * 255.0) as! u8;
                    let b8_0 = clamp8(sb_f * 255.0) as! u8;
                    let a8_0 = clamp8(eff_a * 255.0) as! u8;
                    for y in iy0..iy1 {
                        let base = m.at + (y * m.w + ix0) * 4;
                        let dst = es.ipix[base..base + row_bytes];
                        var off: i64 = 0;
                        while off < row_bytes {
                            let da8 = dst[off + 3];
                            if da8 == 0 {
                                if eff_a >= 0.001 {
                                    dst[off] = r8_0; dst[off + 1] = g8_0; dst[off + 2] = b8_0; dst[off + 3] = a8_0;
                                }
                            } else if da8 == 255 {
                                let nr = pr + ((dst[off] as f64) / 255.0) * inv_a;
                                let ng = pg + ((dst[off + 1] as f64) / 255.0) * inv_a;
                                let nb = pb + ((dst[off + 2] as f64) / 255.0) * inv_a;
                                dst[off] = clamp8(min(1.0, nr) * 255.0) as! u8;
                                dst[off + 1] = clamp8(min(1.0, ng) * 255.0) as! u8;
                                dst[off + 2] = clamp8(min(1.0, nb) * 255.0) as! u8;
                                dst[off + 3] = 255;
                            } else {
                                let da = (da8 as f64) / 255.0;
                                let na = min(1.0, eff_a + da * inv_a);
                                if na < 0.001 {
                                    dst[off] = 0; dst[off + 1] = 0; dst[off + 2] = 0; dst[off + 3] = 0;
                                } else {
                                    let daf = da * inv_a;
                                    let nr = min(na, pr + ((dst[off] as f64) / 255.0) * daf);
                                    let ng = min(na, pg + ((dst[off + 1] as f64) / 255.0) * daf);
                                    let nb = min(na, pb + ((dst[off + 2] as f64) / 255.0) * daf);
                                    dst[off] = clamp8(nr / na * 255.0) as! u8;
                                    dst[off + 1] = clamp8(ng / na * 255.0) as! u8;
                                    dst[off + 2] = clamp8(nb / na * 255.0) as! u8;
                                    dst[off + 3] = clamp8(na * 255.0) as! u8;
                                }
                            }
                            off += 4;
                        }
                    }
                }
                return;
            }
        }
    }
    // the part of the image that can change
    var x0: i64 = 0; var y0: i64 = 0; var x1 = m.w; var y1 = m.h;
    let wide = op == 1 || op == 2 || op == 5 || op == 7 || op == 9;
    if !wide {
        var ax = 1.0e9; var ay = 1.0e9; var bx = -1.0e9; var by = -1.0e9;
        var i: i64 = 0;
        while i < es.segs.len { ax = min(ax, es.segs[i]); bx = max(bx, es.segs[i]); ay = min(ay, es.segs[i + 1]); by = max(by, es.segs[i + 1]); i += 2; }
        if hn > 0 {
            let edge = es.cv_num[hf + 2] * 3.0 + 1.0;
            let ox = es.cv_num[hf]; let oy = es.cv_num[hf + 1];
            ax = min(ax, ax + ox - edge); bx = max(bx, bx + ox + edge); ay = min(ay, ay + oy - edge); by = max(by, by + oy + edge);
        }
        if bx < ax { return; }
        x0 = max(0, floor(max(ax, -1.0e8)) as! i64); y0 = max(0, floor(max(ay, -1.0e8)) as! i64);
        x1 = min(m.w, (floor(min(bx, 1.0e8)) as! i64) + 1); y1 = min(m.h, (floor(min(by, 1.0e8)) as! i64) + 1);
        if x1 <= x0 || y1 <= y0 { return; }
    }
    bitmap_written(es, img, y0, y1);
    let w = x1 - x0; let h = y1 - y0;
    let fx = x0 as f64; let fy = y0 as f64;
    // the shadow's strength at each pixel, then the shape's, then the clip's
    let sh = es.cv_cov.len;
    if hn > 0 {
        let sigma = es.cv_num[hf + 2];
        let edge = if sigma > 0.0 { ceil_f(sigma * 3.0) as! i64 } else { 0 };
        let W_ = w + edge * 2; let H_ = h + edge * 2;
        let ox = fx - es.cv_num[hf] - (edge as f64); let oy = fy - es.cv_num[hf + 1] - (edge as f64);
        cv_cover(es, ox, oy, W_, H_, evenodd, false);
        for y in H_ { for x in W_ {
            let c = es.cv_cov[sh + y * W_ + x];
            if c > 0.0 {
                let r, g, b, a = cv_paint(es, q, sf, sn, ox + (x as f64) + 0.5, oy + (y as f64) + 0.5, -1);
                es.cv_cov[sh + y * W_ + x] = c * a;
            }
        } }
        if sigma > 0.0 { cv_blur(es, W_, H_, sigma); }
        for y in h { for x in w { let v = es.cv_cov[sh + (y + edge) * W_ + x + edge]; es.cv_cov[sh + y * w + x] = v; } }
        es.cv_cov.resize(sh + w * h, 0.0);
    }
    let body = es.cv_cov.len;
    cv_cover(es, fx, fy, w, h, evenodd, false);
    let clip = es.cv_cov.len;
    var clipped = false;
    if clips.k == VK_OBJ {
        for i in es.objs[clips.r].el_len {
            let one = el_get(es, clips.r, i);
            let cf, cn = cv_read(es, one);
            if cn < 1 { continue; }
            cv_flatten(es, cf + 1, cn - 1, true);
            cv_cover(es, fx, fy, w, h, es.cv_num[cf] != 0.0, clipped);
            clipped = true;
        }
    }
    if hn > 0 {
        let sr = es.cv_num[hf + 3]; let sg = es.cv_num[hf + 4]; let sb = es.cv_num[hf + 5]; let sa = es.cv_num[hf + 6] * alpha;
        for y in h { for x in w {
            let a = es.cv_cov[sh + y * w + x] * sa;
            if a <= 0.0 && !wide { continue; }
            var c = 1.0;
            if clipped { c = es.cv_cov[clip + y * w + x]; }
            let pixel = (y0 + y) * m.w + x0 + x;
            cv_mix(es, m.at + pixel * 4, -1, op, sr * a, sg * a, sb * a, a, c);
            if hdr >= 0 { cv_mix(es, 0, hdr + pixel * 16, op, sr * a, sg * a, sb * a, a, c); }
        } }
    }
    for y in h { for x in w {
        let k = es.cv_cov[body + y * w + x] * alpha;
        if k <= 0.0 && !wide { continue; }
        var c = 1.0;
        if clipped { c = es.cv_cov[clip + y * w + x]; if c <= 0.0 { continue; } }
        var r = 0.0; var g = 0.0; var b = 0.0; var a = 0.0;
        if k > 0.0 { let pr, pg, pb, pa = cv_paint(es, q, sf, sn, fx + (x as f64) + 0.5, fy + (y as f64) + 0.5, -1); r = pr; g = pg; b = pb; a = pa; }
        let pixel = (y0 + y) * m.w + x0 + x;
        cv_mix(es, m.at + pixel * 4, -1, op, r * k, g * k, b * k, a * k, c);
        if hdr >= 0 {
            if solid {
                r = es.cv_num[q + 14] * a; g = es.cv_num[q + 15] * a; b = es.cv_num[q + 16] * a;
            } else if source >= 0 && k > 0.0 {
                let pr, pg, pb, pa = cv_paint(es, q, sf, sn, fx + (x as f64) + 0.5, fy + (y as f64) + 0.5, source);
                r = pr; g = pg; b = pb; a = pa;
            }
            cv_mix(es, 0, hdr + pixel * 16, op, r * k, g * k, b * k, a * k, c);
        }
    } }
    let cv_bytes = es.cv_cov.len * 8 + es.acc.len * 8;
    if cv_bytes > es.capture_peak { es.capture_peak = cv_bytes; }
    es.cv_cov.clear();
    es.acc.clear();
}

// --------------------------------------------------------------- strokes
// One piece of a stroke, from the points in Es.cv_pts (in the pen's own
// space), through the matrix at Es.cv_num[q+4..] and onto the list out_.
fn cv_piece(es: Es&, q: i64, out_: i64) {
    let n = es.cv_pts.len / 2;
    if n < 3 { es.cv_pts.clear(); return; }
    // all wind the same way, so that where they overlap nothing cancels
    var area = 0.0;
    for i in n { let j = (i + 1) % n; area += es.cv_pts[i * 2] * es.cv_pts[j * 2 + 1] - es.cv_pts[j * 2] * es.cv_pts[i * 2 + 1]; }
    if area == 0.0 { es.cv_pts.clear(); return; }
    for i in n {
        var k = i;
        if area < 0.0 { k = n - 1 - i; }
        let x = es.cv_pts[k * 2]; let y = es.cv_pts[k * 2 + 1];
        cv_emit(es, out_, if i == 0 { 0.0 } else { 1.0 });
        cv_emit(es, out_, es.cv_num[q + 4] * x + es.cv_num[q + 6] * y + es.cv_num[q + 8]);
        cv_emit(es, out_, es.cv_num[q + 5] * x + es.cv_num[q + 7] * y + es.cv_num[q + 9]);
    }
    cv_emit(es, out_, 4.0);
    es.cv_pts.clear();
}
// Adds to a list, or with none to es.cv_out.
fn cv_emit(es: Es&, out_: i64, v: f64) { if out_ < 0 { es.cv_out.push(v); } else { el_push(es, out_, v_num(v)); } }
fn cv_pt(es: Es&, x: f64, y: f64) { es.cv_pts.push(x); es.cv_pts.push(y); }
fn cv_disc(es: Es&, q: i64, out_: i64, x: f64, y: f64, r: f64) {
    let scale = max(sqrt(es.cv_num[q + 4] * es.cv_num[q + 4] + es.cv_num[q + 5] * es.cv_num[q + 5]), sqrt(es.cv_num[q + 6] * es.cv_num[q + 6] + es.cv_num[q + 7] * es.cv_num[q + 7]));
    let n = max(12, min(96, ceil_f(sqrt(r * scale) * 8.0) as! i64));
    for i in n { let t = 6.283185307179586 * (i as f64) / (n as f64); cv_pt(es, x + r * m_cos(t), y + r * m_sin(t)); }
    cv_piece(es, q, out_);
}
// A run of points Es.cv_run[lo..hi] (pairs) is stroked. q: [width, cap, join,
// miter limit, matrix (6)].
fn cv_stroke_run(es: Es&, q: i64, out_: i64, lo: i64, hi: i64, closed: bool) {
    let r = es.cv_num[q] / 2.0;
    let cap = es.cv_num[q + 1]; let join = es.cv_num[q + 2]; let limit = es.cv_num[q + 3];
    var n = (hi - lo) / 2;
    if closed && n > 1 && es.cv_run[lo] == es.cv_run[hi - 2] && es.cv_run[lo + 1] == es.cv_run[hi - 1] { n -= 1; }
    if n < 2 { return; }
    let last = if closed { n } else { n - 1 };
    for i in last {
        let a = lo + i * 2; let b = lo + ((i + 1) % n) * 2;
        let x0 = es.cv_run[a]; let y0 = es.cv_run[a + 1]; let x1 = es.cv_run[b]; let y1 = es.cv_run[b + 1];
        let l = sqrt((x1 - x0) * (x1 - x0) + (y1 - y0) * (y1 - y0));
        if l == 0.0 { continue; }
        let ux = (x1 - x0) / l; let uy = (y1 - y0) / l;
        // sideways from the line at its start, and at its end
        var sx = -uy * r; var sy = ux * r;
        var ex = sx; var ey = sy;
        var ax = x0; var ay = y0; var bx = x1; var by = y1;
        if !closed && cap == 2.0 {
            if i == 0 { ax -= ux * r; ay -= uy * r; }
            if i == last - 1 { bx += ux * r; by += uy * r; }
        }
        // where a curve bends, the pieces share an edge
        if closed || i > 0 {
            let p = lo + ((i + n - 1) % n) * 2;
            let m = sqrt((x0 - es.cv_run[p]) * (x0 - es.cv_run[p]) + (y0 - es.cv_run[p + 1]) * (y0 - es.cv_run[p + 1]));
            if m > 0.0 {
                let vx = (x0 - es.cv_run[p]) / m; let vy = (y0 - es.cv_run[p + 1]) / m;
                let dot = ux * vx + uy * vy;
                if dot > CV_SMOOTH { let tx = ux * m + vx * l; let ty = uy * m + vy * l; let k = r / sqrt(tx * tx + ty * ty); sx = -ty * k; sy = tx * k; }
            }
        }
        let corner = closed || i < last - 1;
        var m = 0.0;
        var vx = 0.0; var vy = 0.0;
        if corner {
            let c = lo + ((i + 2) % n) * 2;
            m = sqrt((es.cv_run[c] - x1) * (es.cv_run[c] - x1) + (es.cv_run[c + 1] - y1) * (es.cv_run[c + 1] - y1));
            if m > 0.0 { vx = (es.cv_run[c] - x1) / m; vy = (es.cv_run[c + 1] - y1) / m; }
        }
        let cross = ux * vy - uy * vx; let dot = ux * vx + uy * vy;
        if m > 0.0 && dot > CV_SMOOTH { let tx = ux * m + vx * l; let ty = uy * m + vy * l; let k = r / sqrt(tx * tx + ty * ty); ex = -ty * k; ey = tx * k; }
        // when the pen is wider than the bend, its inner sides cross
        let side = (bx + ex - ax - sx) * ux + (by + ey - ay - sy) * uy;
        let other = (bx - ex - ax + sx) * ux + (by - ey - ay + sy) * uy;
        if side >= 0.0 && other >= 0.0 {
            cv_pt(es, ax + sx, ay + sy); cv_pt(es, bx + ex, by + ey); cv_pt(es, bx - ex, by - ey); cv_pt(es, ax - sx, ay - sy);
            cv_piece(es, q, out_);
        } else {
            // the sideways lines meet at t along both
            let k = (sx * ey - sy * ex);
            if k != 0.0 {
                let t = ((bx - ax) * ey - (by - ay) * ex) / k;
                let mx = ax + sx * t; let my = ay + sy * t;
                cv_pt(es, ax + sx, ay + sy); cv_pt(es, bx + ex, by + ey); cv_pt(es, mx, my);
                cv_piece(es, q, out_);
                cv_pt(es, ax - sx, ay - sy); cv_pt(es, bx - ex, by - ey); cv_pt(es, mx, my);
                cv_piece(es, q, out_);
            }
        }
        // the corner with the next segment
        if !corner || m == 0.0 || dot > CV_SMOOTH { continue; }
        if abs_f(cross) < 0.0000001 && dot > 0.0 { continue; }
        if join == 1.0 { cv_disc(es, q, out_, x1, y1, r); continue; }
        let s = if cross > 0.0 { -r } else { r };
        cv_pt(es, x1, y1);
        cv_pt(es, x1 - uy * s, y1 + ux * s);
        let miter = if 1.0 + dot > 0.0000001 { sqrt(2.0 / (1.0 + dot)) } else { 1.0e9 };
        if join == 0.0 && miter <= limit {
            let k = s / (1.0 + dot);
            cv_pt(es, x1 + (-uy - vy) * k, y1 + (ux + vx) * k);
        }
        cv_pt(es, x1 - vy * s, y1 + vx * s);
        cv_piece(es, q, out_);
    }
    if !closed && cap == 1.0 {
        cv_disc(es, q, out_, es.cv_run[lo], es.cv_run[lo + 1], r);
        cv_disc(es, q, out_, es.cv_run[lo + (n - 1) * 2], es.cv_run[lo + (n - 1) * 2 + 1], r);
    }
}
// The subpath Es.cv_run (pairs), in dashes if there are any.
fn cv_stroke_sub(es: Es&, q: i64, out_: i64, dash: i64, nd: i64, closed: bool) {
    // points on top of each other say nothing
    var w: i64 = 0;
    let n = es.cv_run.len / 2;
    for i in n {
        let x = es.cv_run[i * 2]; let y = es.cv_run[i * 2 + 1];
        if w > 0 && x == es.cv_run[w * 2 - 2] && y == es.cv_run[w * 2 - 1] { continue; }
        es.cv_run[w * 2] = x; es.cv_run[w * 2 + 1] = y;
        w += 1;
    }
    es.cv_run.resize(w * 2, 0.0);
    if w < 2 { es.cv_run.clear(); return; }
    if nd < 2 { cv_stroke_run(es, q, out_, 0, es.cv_run.len, closed); es.cv_run.clear(); return; }
    if closed {
        let x = es.cv_run[0]; let y = es.cv_run[1];
        if es.cv_run[w * 2 - 2] != x || es.cv_run[w * 2 - 1] != y { es.cv_run.push(x); es.cv_run.push(y); }
    }
    let len = es.cv_run.len;
    var total = 0.0;
    for i in nd - 1 { total += es.cv_num[dash + 1 + i]; }
    if total <= 0.0 { cv_stroke_run(es, q, out_, 0, len, false); es.cv_run.clear(); return; }
    var at = es.cv_num[dash] - total * floor(es.cv_num[dash] / total);
    var k: i64 = 0;
    while at >= es.cv_num[dash + 1 + k] { at -= es.cv_num[dash + 1 + k]; k = (k + 1) % (nd - 1); }
    var left = es.cv_num[dash + 1 + k] - at;
    var x = es.cv_run[0]; var y = es.cv_run[1];
    var pieces: i64 = 0;
    if k % 2 == 0 { es.cv_run.push(x); es.cv_run.push(y); }
    var i: i64 = 2;
    while i < len && pieces < 100000 {
        let tx = es.cv_run[i]; let ty = es.cv_run[i + 1];
        let l = sqrt((tx - x) * (tx - x) + (ty - y) * (ty - y));
        if l <= left {
            left -= l;
            x = tx; y = ty;
            if k % 2 == 0 { es.cv_run.push(x); es.cv_run.push(y); }
            i += 2;
            continue;
        }
        x += (tx - x) * left / l; y += (ty - y) * left / l;
        if k % 2 == 0 {
            es.cv_run.push(x); es.cv_run.push(y);
            cv_stroke_run(es, q, out_, len, es.cv_run.len, false);
            es.cv_run.resize(len, 0.0);
        } else { es.cv_run.push(x); es.cv_run.push(y); }
        k = (k + 1) % (nd - 1);
        left = es.cv_num[dash + 1 + k];
        pieces += 1;
    }
    if k % 2 == 0 { cv_stroke_run(es, q, out_, len, es.cv_run.len, false); }
    es.cv_run.clear();
}
// stroke(path, pen, dashes): the outline of a path's stroke, as a path.
// dashes: none or [offset, lengths...].
fn cv_stroke(es: Es&, path: Val, pen: Val, dashes: Val) -> i64 {
    es.cv_num.clear();
    let out_ = array_new(es);
    let pf, pn = cv_read(es, path);
    let q, qn = cv_read(es, pen);
    let df, dn = cv_read(es, dashes);
    if qn < 10 { return out_; }
    let a = es.cv_num[q + 4]; let b = es.cv_num[q + 5]; let c = es.cv_num[q + 6]; let d = es.cv_num[q + 7];
    let det = a * d - b * c;
    if det == 0.0 || det - det != 0.0 { return out_; }
    cv_flatten(es, pf, pn, false);
    cv_stroke_path(es, q, out_, df, dn);
    return out_;
}
// Strokes the path es.segs are of (flattened unclosed).
fn cv_stroke_path(es: Es&, q: i64, out_: i64, df: i64, dn: i64) {
    let a = es.cv_num[q + 4]; let b = es.cv_num[q + 5]; let c = es.cv_num[q + 6]; let d = es.cv_num[q + 7]; let e = es.cv_num[q + 8]; let f = es.cv_num[q + 9];
    let det = a * d - b * c;
    es.cv_run.clear();
    es.cv_pts.clear();
    var i: i64 = 0;
    while i < es.segs.len {
        let x0 = es.segs[i];
        if x0 != x0 {
            let closed = es.segs[i + 1] == 1.0;
            cv_stroke_sub(es, q, out_, df, dn, closed);
            i += 4;
            continue;
        }
        if es.cv_run.len == 0 {
            let x = x0 - e; let y = es.segs[i + 1] - f;
            es.cv_run.push((d * x - c * y) / det); es.cv_run.push((a * y - b * x) / det);
        }
        let x = es.segs[i + 2] - e; let y = es.segs[i + 3] - f;
        es.cv_run.push((d * x - c * y) / det); es.cv_run.push((a * y - b * x) / det);
        i += 4;
    }
}
// hit(path, rule, x, y): is the point inside the path?
fn cv_hit(es: Es&, path: Val, evenodd: bool, x: f64, y: f64) -> bool {
    es.cv_num.clear();
    let pf, pn = cv_read(es, path);
    cv_flatten(es, pf, pn, true);
    return cv_contains(es, evenodd, x, y);
}
fn cv_contains(es: const Es&, evenodd: bool, x: f64, y: f64) -> bool {
    var wind: i64 = 0;
    var i: i64 = 0;
    while i < es.segs.len {
        let x0 = es.segs[i]; let y0 = es.segs[i + 1]; let x1 = es.segs[i + 2]; let y1 = es.segs[i + 3];
        i += 4;
        if x0 == x1 && y0 == y1 { continue; }
        // on the edge counts
        let cross = (x1 - x0) * (y - y0) - (x - x0) * (y1 - y0);
        if abs_f(cross) < 0.000001 && x >= min(x0, x1) && x <= max(x0, x1) && y >= min(y0, y1) && y <= max(y0, y1) { return true; }
        if y0 <= y { if y1 > y && cross > 0.0 { wind += 1; } }
        else if y1 <= y && cross < 0.0 { wind -= 1; }
    }
    if evenodd { return wind % 2 != 0; }
    return wind != 0;
}
// ------------------------------------------------------------------ text
// text(string, families, font, matrix or none): font is [size, weight,
// slant, letter spacing, word spacing]. Returns [advance, ascent, descent,
// left, top, right, bottom, x height], or with a matrix the outline as a path.
fn cv_text(es: Es&, text: i64, families: i64, font: Val, matrix: Val, images: Val) -> i64 {
    es.cv_num.clear();
    let ff, fn_ = cv_read(es, font);
    let mf, mn = cv_read(es, matrix);
    let size = es.cv_num[ff]; let weight = es.cv_num[ff + 1]; let slant = es.cv_num[ff + 2] as! i64;
    let sp = es.cv_num[ff + 3]; let wsp = es.cv_num[ff + 4];
    let nokern = fn_ > 5 && es.cv_num[ff + 5] != 0.0;
    let caps = if fn_ > 6 { es.cv_num[ff + 6] as! i64 } else { 0 };
    let no_lig = fn_ > 7 && es.cv_num[ff + 7] != 0.0;
    var kind: i64 = 0;
    if weight >= 600.0 { kind = 1; }
    if slant != 0 { kind += 2; }
    let face = face_of_list(es, families, FontAsk { weight: weight, slant: slant, lean: if slant == 0 { 0.0 } else { LEAN },
        width: if fn_ > 9 { es.cv_num[ff + 9] } else { 100.0 } }, kind);
    let l = array_new(es);
    let s = es.strs[text];
    var pen = 0.0;
    var prev: i64 = -1;
    var prev_cp: i64 = -1;
    var pf: i64 = -1;
    let lo = es.ltext.len;
    var join = false;
    let rtl = fn_ > 8 && es.cv_num[ff + 8] != 0.0;
    var reorder = rtl;
    for j in s.len {
        let u = es.units[s.start + j];
        es.ltext.push(u);
        let c = u as i64;
        if c >= 0x620 && c < 0x6E0 { join = true; }
        if unit_is_bidi(c) { reorder = true; }
    }
    // Position queries need the original UTF-16 offsets and levels.
    // Apply joining in logical order for all three paths. Only ink
    // bounds and glyph outlines need the characters in visual order.
    let measure = matrix.k == VK_BOOL;
    if measure && s.len > 0 { let _pl = text_levels(es, lo, s.len, matrix.r != 0, false); }
    if join { arab_join(es, face, lo, s.len); }
    if !measure && reorder && s.len > 0 {
        let _dir = bidi_text(es, lo, s.len, rtl, false);
    }
    var x0 = 1.0e9; var y0 = 1.0e9; var x1 = -1.0e9; var y1 = -1.0e9;
    var i: i64 = 0;
    while i < s.len {
        // A visual neighbour in a different directional run was
        // shaped separately. Kerning across the boundary can change
        // the advance (for example a space followed by a Latin A).
        if reorder && i > 0 {
            if measure {
                if es.bd_l[i] != es.bd_l[i - 1] { prev = -1; }
            } else if es.bd_k[i] != es.bd_k[i - 1] { prev = -1; }
        }
        let before = pen;
        var gsize = size;
        var small_c: i64 = -1;
        let u0 = es.ltext[lo + i] as i64;
        if caps == 1 && u0 >= 'a' && u0 <= 'z' { small_c = u0 - 32; gsize = size * 0.7; }
        else if caps == 2 && ((u0 >= 'a' && u0 <= 'z') || (u0 >= 'A' && u0 <= 'Z')) { small_c = if u0 >= 'a' { u0 - 32 } else { u0 }; gsize = size * 0.7; }
        var shown: i64 = face;
        var g: i64 = 0;
        var used: i64 = 1;
        var c: i64 = u0;
        if small_c >= 0 {
            es.ltext[lo + i] = small_c as u16;
            let sh2, g2, u2, c2 = next_glyph(es, face, lo + i, lo + i + 1, false);
            es.ltext[lo + i] = u0 as u16;
            shown = sh2; g = g2; used = u2; c = c2;
        } else {
            let sh2, g2, u2, c2 = next_glyph(es, face, lo + i, lo + s.len, sp == 0.0 && !no_lig);
            shown = sh2; g = g2; used = u2; c = c2;
        }
        i += used;
        let k = gsize / es.faces[shown].upem;
        if prev >= 0 && pf == shown && gsize == size {
            // Sharing wide punctuation bearings leaves the earlier
            // caret intact, just as in DOM ranges. A font kerning pair
            // instead changes the preceding glyph's advance.
            if shared_bearing(es, shown, prev_cp, c) { pen -= 0.5 * size; }
            else if !nokern {
                pen += pair_px(es, shown, prev, g, size);
                if measure && pen != before {
                    el_set(es, l, 3 * (i - used - 1), v_num(pen));
                }
            }
        }
        prev_cp = c;
        prev = if gsize == size { g } else { -1 };
        pf = shown;
        es.segs.clear();
        if !measure && g != 0 && c != 32 {
            if es.faces[shown].cblc > 0 {
                // Bitmap strikes have no outline. Use the same decoded
                // strike and pen origin as the DOM for metrics and paint.
                let picture = emoji_pic(es, shown, g);
                let p = es.emojis[picture];
                if p.img >= 0 && p.ppem > 0.0 {
                    let image = es.imgs[p.img];
                    let scale = gsize / p.ppem;
                    let x = pen + p.left * scale;
                    let y = -p.top * scale;
                    x0 = min(x0, x); x1 = max(x1, x + (image.w as f64) * scale);
                    y0 = min(y0, y); y1 = max(y1, y + (image.h as f64) * scale);
                    if mn == 6 && images.k == VK_OBJ {
                        el_push(es, images.r, v_int(p.img));
                        el_push(es, images.r, v_int(image.w)); el_push(es, images.r, v_int(image.h));
                        el_push(es, images.r, v_num(x)); el_push(es, images.r, v_num(y));
                        el_push(es, images.r, v_num(scale));
                    }
                }
            } else if mn == 6 {
                let a = es.cv_num[mf]; let b = es.cv_num[mf + 1]; let cc = es.cv_num[mf + 2]; let d = es.cv_num[mf + 3];
                glyph_outline(es, shown, g, a * k, b * k, -cc * k, -d * k, a * pen + es.cv_num[mf + 4], b * pen + es.cv_num[mf + 5], 0);
                var lx = 0.0; var ly = 0.0;
                var j: i64 = 0;
                while j < es.segs.len {
                    let sx = es.segs[j]; let sy = es.segs[j + 1];
                    if j == 0 || sx != lx || sy != ly { el_push(es, l, v_int(0)); el_push(es, l, v_num(sx)); el_push(es, l, v_num(sy)); }
                    lx = es.segs[j + 2]; ly = es.segs[j + 3];
                    el_push(es, l, v_int(1)); el_push(es, l, v_num(lx)); el_push(es, l, v_num(ly));
                    j += 4;
                }
            } else {
                glyph_outline(es, shown, g, k, 0.0, 0.0, -k, pen, 0.0, 0);
                var j: i64 = 0;
                while j < es.segs.len { x0 = min(x0, es.segs[j]); x1 = max(x1, es.segs[j]); y0 = min(y0, es.segs[j + 1]); y1 = max(y1, es.segs[j + 1]); j += 2; }
            }
        }
        pen += adv_px(es, shown, g, c, gsize) + letter_gap(es, lo + i - used, lo + i, lo + s.len, sp);
        if c == 32 { pen += wsp; }
        if measure {
            // Carets can land inside a ligature. Also return the shaped
            // glyph end so cluster drawing can retain the whole glyph.
            for u in used {
                let edge = if u + 1 == used { pen } else { before + (pen - before) * ((u + 1) as f64) / (used as f64) };
                el_push(es, l, v_num(edge));
                el_push(es, l, v_int(es.bd_l[i - used + u]));
                el_push(es, l, v_int(i));
            }
        }
    }
    es.ltext.resize(lo);
    if measure || mn == 6 { return l; }
    if x1 < x0 { x0 = 0.0; y0 = 0.0; x1 = 0.0; y1 = 0.0; }
    let f = es.faces[face];
    let hang = if f.horizontal.hang != NO_BASE { (f.horizontal.hang as f64) * size / f.upem } else { f.asc * 0.8 * size / f.upem };
    let ideo = if f.horizontal.ideo != NO_BASE { (f.horizontal.ideo as f64) * size / f.upem } else { -f.desc * size / f.upem };
    let nums: f64[10] = [pen, f.asc * size / f.upem, f.desc * size / f.upem, x0, y0, x1, y1, f.xh * size / f.upem, hang, ideo];
    for v in nums { el_push(es, l, v_num(v)); }
    return l;
}
// ---------------------------------------------------------------- natives
// WebGL window coordinates start at the lower left. Each clipped vertex
// supplies x, y, reciprocal w and RGBA. Interpolate colors in perspective.
fn cv_triangles(es: Es&, img: i64, data: Val) {
    if img < 0 || img >= es.imgs.len { return; }
    let m = es.imgs[img];
    es.cv_num.clear();
    let f, n = cv_read(es, data);
    if n == 4 {
        let r = clamp8(es.cv_num[f] * 255.0); let g = clamp8(es.cv_num[f + 1] * 255.0);
        let b = clamp8(es.cv_num[f + 2] * 255.0); let a = clamp8(es.cv_num[f + 3] * 255.0);
        for i in m.w * m.h { put_px(es, m.at + 4 * i, r, g, b, a); }
        return;
    }
    for i in n / 21 {
        let p = f + i * 21;
        let ax = es.cv_num[p]; let ay = es.cv_num[p + 1];
        let bx = es.cv_num[p + 7]; let by = es.cv_num[p + 8];
        let cx = es.cv_num[p + 14]; let cy = es.cv_num[p + 15];
        let area = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
        if area == 0.0 { continue; }
        let x0 = max(0, floor(min(ax, min(bx, cx))) as! i64);
        let x1 = min(m.w, ceil(max(ax, max(bx, cx))) as! i64);
        let y0 = max(0, floor(min(ay, min(by, cy))) as! i64);
        let y1 = min(m.h, ceil(max(ay, max(by, cy))) as! i64);
        let ia = es.cv_num[p + 2]; let ib = es.cv_num[p + 9]; let ic = es.cv_num[p + 16];
        if x1 <= x0 || y1 <= y0 { continue; }
        for y in y0..y1 {
            let py = (y as f64) + 0.5 - cy;
            for x in x0..x1 {
                let px = (x as f64) + 0.5 - cx;
                let u = ((by - cy) * px + (cx - bx) * py) / area;
                let v = ((cy - ay) * px + (ax - cx) * py) / area;
                let w = 1.0 - u - v;
                if u < -0.000000001 || v < -0.000000001 || w < -0.000000001 { continue; }
                let a = u * ia; let b = v * ib; let c = w * ic;
                let k = 255.0 / (a + b + c);
                let at = m.at + ((m.h - 1 - y) * m.w + x) * 4;
                for ch in 4 {
                    let j = p + 3 + ch;
                    es.ipix[at + ch] = clamp8((es.cv_num[j] * a + es.cv_num[j + 7] * b + es.cv_num[j + 14] * c) * k) as! u8;
                }
            }
        }
    }
}

// A page issues WebGL 2 commands on its dedicated renderer stream. The
// native interface is private to the prelude. Handles never leave their
// context and bulk transfers use the caller's existing backing stores.
extern fn ks_graphics(ctx: i64, op: const u8[:], args: const f64[:], data: const u8[:], dst: u8[:], sync: i64) -> i64;
fn graphics_release(es: Es&) {
    for i in es.gl_release.len {
        let _released = ks_graphics(es.gl_release[i], "release", es.cv_num[..0], es.bytes[..0], es.ipix[..0], 1);
    }
    es.gl_release.clear();
}
fn graphics_command(es: Es&, ab: i64, argc: i64) -> Val {
    let ctx = arg(es, ab, argc, 0).n as! i64;
    let op = arg(es, ab, argc, 1);
    let params = arg(es, ab, argc, 2);
    let input = arg(es, ab, argc, 3);
    let target = arg(es, ab, argc, 4);
    if op.k != VK_STR { return v_int(-1); }
    es.cv_num.clear();
    let _, count = cv_read(es, params);
    if count > 16 { return v_int(-1); }
    es.buf.clear();
    str_utf8(es, op.r, es.buf);
    let end = es.buf.len;
    if input.k == VK_STR { str_utf8(es, input.r, es.buf); }
    var off: i64 = 0;
    var n: i64 = 0;
    if input.k == VK_OBJ {
        let o = es.objs[input.r];
        if o.cls != OC_BUFFER { return v_int(-1); }
        let start = arg(es, ab, argc, 5).n as! i64;
        n = arg(es, ab, argc, 6).n as! i64;
        if start < 0 || start > o.b || n < 0 || n > o.b - start { return v_int(-1); }
        off = o.a + start;
    }
    if ctx == 0 {
        let owner = arg(es, ab, argc, 9);
        if owner.k != VK_OBJ || !str_eq_ascii(es, op.r, "create") { return v_int(0); }
        if es.gl_release.len > 0 { graphics_release(es); }
        let id = ks_graphics(0, es.buf[..end], es.cv_num[..], es.bytes[..0], es.ipix[..0], 1);
        if id > 0 && id <= 16 {
            if es.gl_owners.len <= id { es.gl_owners.resize(id + 1, -1); }
            es.gl_owners[id] = owner.r;
            return v_int(id);
        }
        return v_int(0);
    }
    let sync = if target.k == VK_UNDEF { 0 } else { 1 };
    if target.k == VK_NUM {
        let id = target.n as! i64;
        if id < 0 || id >= es.imgs.len { return v_int(-1); }
        let img = es.imgs[id];
        let size = img.w * img.h * 4;
        if img.at < 0 || size <= 0 || img.at + size > es.ipix.len { return v_int(-1); }
        let done = ks_graphics(ctx, es.buf[..end], es.cv_num[..], es.bytes[off..off+n], es.ipix[img.at..img.at+size], 1);
        if done >= 0 { bitmap_written(es, id, 0, img.h); }
        return v_int(done);
    }
    if target.k == VK_STR {
        var text: u8[>..] = [];
        text.resize(65536, 0);
        let got = ks_graphics(ctx, es.buf[..end], es.cv_num[..], es.buf[end..], text[..], 1);
        if got < 0 || got > text.len { return v_null(); }
        let s = str_new(es, text[..got]);
        return v_str(s);
    }
    if target.k == VK_OBJ {
        let outbuf = es.objs[target.r];
        if outbuf.cls != OC_BUFFER { return v_int(-1); }
        let start = arg(es, ab, argc, 7).n as! i64;
        let size = arg(es, ab, argc, 8).n as! i64;
        if start < 0 || start > outbuf.b || size < 0 || size > outbuf.b - start { return v_int(-1); }
        let dst = outbuf.a + start;
        return v_int(ks_graphics(ctx, es.buf[..end], es.cv_num[..], es.buf[end..], es.bytes[dst..dst+size], 1));
    }
    if input.k == VK_STR {
        var discard: u8[>..] = [];
        return v_int(ks_graphics(ctx, es.buf[..end], es.cv_num[..], es.buf[end..], discard[..], sync));
    }
    return v_int(ks_graphics(ctx, es.buf[..end], es.cv_num[..], es.bytes[off..off+n], es.ipix[..0], sync));
}

fn cv_native(es: Es&, id: i64, ab: i64, argc: i64) -> Val, bool {
    let a0 = arg(es, ab, argc, 0);
    let a1 = arg(es, ab, argc, 1);
    let a2 = arg(es, ab, argc, 2);
    let a3 = arg(es, ab, argc, 3);
    if id == 1610 { return graphics_command(es, ab, argc), true; }
    if id == 1589 {
        let img = a0.n as! i64;
        bitmap_written(es, img, 0, es.imgs[img].h);
        cv_triangles(es, img, a1);
        return v_undef(), true;
    }
    if id == 1530 { // bitmap(width, height, bitmap to write over): its number
        var reuse: i64 = -1;
        if a2.k == VK_NUM { reuse = a2.n as! i64; }
        let n = img_new(es, a0.n as! i64, a1.n as! i64, reuse);
        if a3.k == VK_OBJ { es.imgs[n].owner = a3.r; }
        return v_int(n), true;
    }
    if id == 1531 { // draw(bitmap, path, paint, stops, clips, shadow)
        cv_draw(es, a0.n as! i64, a1, a2, a3, arg(es, ab, argc, 4), arg(es, ab, argc, 5), arg(es, ab, argc, 6), arg(es, ab, argc, 7));
        return v_undef(), true;
    }
    if id == 1532 { // strokePath(path, pen, dashes)
        return v_obj(cv_stroke(es, a0, a1, a2)), true;
    }
    if id == 1533 { // inPath(path, even-odd, x, y)
        return v_bool(cv_hit(es, a0, truthy(es, a1), a2.n, a3.n)), true;
    }
    if id == 1534 { // textPath(string, families, font, matrix)
        return v_obj(cv_text(es, a0.r, a1.r, a2, a3, arg(es, ab, argc, 4))), true;
    }
    if id == 1535 || id == 1536 { // getPixels or putPixels(bitmap, buffer, width of it, [x, y, from x, from y, width, height])
        let m = es.imgs[a0.n as! i64];
        let buf = es.objs[a1.r];
        let w = a2.n as! i64;
        es.cv_num.clear();
        let f, n = cv_read(es, a3);
        if n < 6 { return v_undef(), true; }
        let dx = es.cv_num[f] as! i64; let dy = es.cv_num[f + 1] as! i64;
        let sx = es.cv_num[f + 2] as! i64; let sy = es.cv_num[f + 3] as! i64; let sw = es.cv_num[f + 4] as! i64; let sh = es.cv_num[f + 5] as! i64;
        if id == 1536 { bitmap_written(es, a0.n as! i64, dy + sy, dy + sy + sh); }
        for y in sy..sy + sh { for x in sx..sx + sw {
            let px = dx + x; let py = dy + y;
            if px < 0 || py < 0 || px >= m.w || py >= m.h { continue; }
            let at = m.at + (py * m.w + px) * 4;
            let k = buf.a + (y * w + x) * 4;
            if k < buf.a || k + 4 > buf.a + buf.b { continue; }
            for c in 4 { if id == 1535 { let v = es.ipix[at + c]; es.bytes[k + c] = v; } else { let v = es.bytes[k + c]; es.ipix[at + c] = v; } }
            if id == 1536 && es.ipix[at + 3] == 0 { put_px(es, at, 0, 0, 0, 0); }
        } }
        return v_undef(), true;
    }
    if id == 1537 { // encodeImage(bitmap, 0 PNG | 1 JPEG | 2 WebP, quality): the file's bytes
        let m = es.imgs[a0.n as! i64];
        es.frame_ready = false;
        es.span_ready = false;
        es.frame_partial = false;
        es.fb.clear(); es.fa.clear();
        es.pw = m.w; es.ph = m.h;
        for i in m.w * m.h {
            let at = m.at + i * 4;
            let al = es.ipix[at + 3];
            for c in 3 {
                let v = es.ipix[at + c];
                if a1.n == 1.0 { es.fb.push(((v as i64) * (al as i64) / 255) as! u8); } else { es.fb.push(v); }
            }
            es.fa.push(al);
        }
        let u0 = es.units.len;
        // toDataURL consumes Base64 directly. Blob callers need raw bytes.
        let encode = a3.k == VK_BOOL && a3.r != 0;
        var png: u8[>..] = [];
        if a1.n == 0.0 { png_bytes(es, png); }
        else {
            es.zout.clear();
            if a1.n == 1.0 { jpeg_encode(es, a2.n as! i64); } else { webp_encode(es, true); }
        }
        let bytes = if a1.n == 0.0 { png[..] } else { es.zout[..] };
        if encode {
            let at = es.out.len;
            out_base64(es, bytes);
            for x in es.out[at..] { es.units.push(x as u16); }
            es.out.resize(at);
        } else {
            for x in bytes { es.units.push(x as u16); }
        }
        es.fa.clear();
        return fresh_text_result(es, str_from_tail(es, u0)), true;
    }
    if id == 4554 { // filterBitmap(bitmap, ops)
        cv_filter(es, a0.n as! i64, a1);
        return v_undef(), true;
    }
    if id == 1656 { // written(bitmap): the revision of its pixels
        let m = es.imgs[a0.n as! i64];
        return v_int(max(m.written, m.serial)), true;
    }
    if id == 1538 { // copyBitmap(bitmap): another just like it
        let m = es.imgs[a0.n as! i64];
        let n = img_new(es, m.w, m.h, -1);
        if a1.k == VK_OBJ { es.imgs[n].owner = a1.r; }
        let to = es.imgs[n].at;
        for i in m.w * m.h * 4 { let v = es.ipix[m.at + i]; es.ipix[to + i] = v; }
        return v_int(n), true;
    }
    return v_undef(), true;
}
