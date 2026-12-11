// Painting: the display list into an RGB framebuffer, and PNG.
import ks_place;
import ks_image;

struct Shape { x0: f64, y0: f64, x1: f64, y1: f64, tl: f64 = 0.0, tr: f64 = 0.0, br: f64 = 0.0, bl: f64 = 0.0 }

// ------------------------------------------------------------------ glyphs
// Outline of glyph g as line segments in font units, through the transform
// (a b c d e f), appended to es.segs.
recursive fn glyph_outline(es: Es&, face: i64, g: i64, a: f64, b: f64, c: f64, d: f64, e: f64, f: f64, depth: i64) {
    let fc = es.faces[face];
    if g >= fc.nglyphs || depth > 5 { return; }
    var o0: i64 = 0;
    var o1: i64 = 0;
    if fc.long_loca { o0 = fu32(es, fc.loca + g * 4); o1 = fu32(es, fc.loca + g * 4 + 4); }
    else { o0 = fu16(es, fc.loca + g * 2) * 2; o1 = fu16(es, fc.loca + g * 2 + 2) * 2; }
    if o1 <= o0 { return; }
    let at = fc.glyf + o0;
    let nc = fi16(es, at);
    var p = at + 10;
    if nc < 0 {
        loop {
            let fl = fu16(es, p);
            let sub = fu16(es, p + 2);
            p += 4;
            var dx = 0.0;
            var dy = 0.0;
            if (fl & 1) != 0 { dx = fi16(es, p) as f64; dy = fi16(es, p + 2) as f64; p += 4; }
            else { dx = fi8(es, p) as f64; dy = fi8(es, p + 1) as f64; p += 2; }
            if (fl & 2) == 0 { dx = 0.0; dy = 0.0; }
            var ma = 1.0; var mb = 0.0; var mc = 0.0; var md = 1.0;
            if (fl & 8) != 0 { ma = (fi16(es, p) as f64) / 16384.0; md = ma; p += 2; }
            else if (fl & 64) != 0 { ma = (fi16(es, p) as f64) / 16384.0; md = (fi16(es, p + 2) as f64) / 16384.0; p += 4; }
            else if (fl & 128) != 0 { ma = (fi16(es, p) as f64) / 16384.0; mb = (fi16(es, p + 2) as f64) / 16384.0; mc = (fi16(es, p + 4) as f64) / 16384.0; md = (fi16(es, p + 6) as f64) / 16384.0; p += 8; }
            glyph_outline(es, face, sub, a * ma + c * mb, b * ma + d * mb, a * mc + c * md, b * mc + d * md, a * dx + c * dy + e, b * dx + d * dy + f, depth + 1);
            if (fl & 32) == 0 { break; }
        }
        return;
    }
    let ends = p;
    if nc == 0 { return; }
    let np = fu16(es, ends + (nc - 1) * 2) + 1;
    p = ends + nc * 2;
    p += 2 + fu16(es, p);
    es.gl_flag.clear();
    es.gl_x.clear();
    es.gl_y.clear();
    while es.gl_flag.len < np {
        let fl = fu8(es, p);
        p += 1;
        es.gl_flag.push(fl);
        if (fl & 8) != 0 { let n = fu8(es, p); p += 1; for i in n { es.gl_flag.push(fl); } }
    }
    var v: i64 = 0;
    for i in np {
        let fl = es.gl_flag[i];
        if (fl & 2) != 0 { let q = fu8(es, p); p += 1; if (fl & 16) != 0 { v += q; } else { v -= q; } }
        else if (fl & 16) == 0 { v += fi16(es, p); p += 2; }
        es.gl_x.push(v as f64);
    }
    v = 0;
    for i in np {
        let fl = es.gl_flag[i];
        if (fl & 4) != 0 { let q = fu8(es, p); p += 1; if (fl & 32) != 0 { v += q; } else { v -= q; } }
        else if (fl & 32) == 0 { v += fi16(es, p); p += 2; }
        es.gl_y.push(v as f64);
    }
    for i in np { let x = es.gl_x[i]; let y = es.gl_y[i]; es.gl_x[i] = a * x + c * y + e; es.gl_y[i] = b * x + d * y + f; }
    var s: i64 = 0;
    for k in nc {
        let end = fu16(es, ends + k * 2);
        let n = end - s + 1;
        if n >= 2 && end < np {
            // start on a point of the curve
            var x0 = es.gl_x[s];
            var y0 = es.gl_y[s];
            if (es.gl_flag[s] & 1) == 0 {
                if (es.gl_flag[end] & 1) != 0 { x0 = es.gl_x[end]; y0 = es.gl_y[end]; }
                else { x0 = (x0 + es.gl_x[end]) / 2.0; y0 = (y0 + es.gl_y[end]) / 2.0; }
            }
            let sx = x0;
            let sy = y0;
            var cx = 0.0;
            var cy = 0.0;
            var ctl = false;
            for i in n {
                let j = s + i;
                let px = es.gl_x[j];
                let py = es.gl_y[j];
                if (es.gl_flag[j] & 1) != 0 {
                    if ctl { seg_quad(es, x0, y0, cx, cy, px, py); } else { seg(es, x0, y0, px, py); }
                    x0 = px; y0 = py;
                    ctl = false;
                } else {
                    if ctl { let mx = (cx + px) / 2.0; let my = (cy + py) / 2.0; seg_quad(es, x0, y0, cx, cy, mx, my); x0 = mx; y0 = my; }
                    cx = px; cy = py;
                    ctl = true;
                }
            }
            if ctl { seg_quad(es, x0, y0, cx, cy, sx, sy); } else { seg(es, x0, y0, sx, sy); }
        }
        s = end + 1;
    }
}
fn fi8(es: const Es&, at: i64) -> i64 { let v = fu8(es, at); if v >= 128 { return v - 256; } return v; }
fn seg(es: Es&, x0: f64, y0: f64, x1: f64, y1: f64) { es.segs.push(x0); es.segs.push(y0); es.segs.push(x1); es.segs.push(y1); }
fn seg_quad(es: Es&, x0: f64, y0: f64, cx: f64, cy: f64, x1: f64, y1: f64) {
    let n: i64 = 6;
    var px = x0;
    var py = y0;
    for i in 1..n + 1 {
        let t = (i as f64) / (n as f64);
        let u = 1.0 - t;
        let x = u * u * x0 + 2.0 * u * t * cx + t * t * x1;
        let y = u * u * y0 + 2.0 * u * t * cy + t * t * y1;
        seg(es, px, py, x, y);
        px = x;
        py = y;
    }
}
// Add one edge to the w-wide accumulation buffer.
fn acc_line(es: Es&, w: i64, h: i64, x0: f64, y0: f64, x1: f64, y1: f64) {
    if y0 == y1 { return; }
    var dir = 1.0;
    var ax = x0; var ay = y0; var bx = x1; var by = y1;
    if y0 > y1 { dir = -1.0; ax = x1; ay = y1; bx = x0; by = y0; }
    let dxdy = (bx - ax) / (by - ay);
    var x = ax;
    if ay < 0.0 { x -= ay * dxdy; }
    let yi0 = max(0, floor(ay) as! i64);
    let yi1 = min(h, ceil_f(by) as! i64);
    for yi in yi0..yi1 {
        let y = yi as f64;
        let row = yi * w;
        let dy = min(y + 1.0, by) - max(y, ay);
        if dy <= 0.0 { continue; }
        let xn = x + dxdy * dy;
        let d = dy * dir;
        let xa = max(0.0, min(min(x, xn), (w - 2) as f64));
        let xb = max(0.0, min(max(x, xn), (w - 2) as f64));
        let x0f = floor(xa);
        let x0i = x0f as! i64;
        let x1c = ceil_f(xb);
        let x1i = x1c as! i64;
        if x1i <= x0i + 1 {
            let m = 0.5 * (xa + xb) - x0f;
            es.acc[row + x0i] += d - d * m;
            es.acc[row + x0i + 1] += d * m;
        } else {
            let s = 1.0 / (xb - xa);
            let f0 = xa - x0f;
            let a0 = 0.5 * s * (1.0 - f0) * (1.0 - f0);
            let f1 = xb - x1c + 1.0;
            let am = 0.5 * s * f1 * f1;
            es.acc[row + x0i] += d * a0;
            if x1i == x0i + 2 { es.acc[row + x0i + 1] += d * (1.0 - a0 - am); }
            else {
                let a1 = s * (1.5 - f0);
                es.acc[row + x0i + 1] += d * (a1 - a0);
                for xi in x0i + 2..x1i - 1 { es.acc[row + xi] += d * s; }
                let a2 = a1 + ((x1i - x0i - 3) as f64) * s;
                es.acc[row + x1i - 1] += d * (1.0 - a2 - am);
            }
            es.acc[row + x1i] += d * am;
        }
        x = xn;
    }
}
// Coverage image of glyph g at `size` pixels, shifted right by sub/4 pixel.
fn glyph_image(es: Es&, face: i64, g: i64, size: f64, sub: i64) -> i64 {
    let key = (((face * 65536 + g) * 4 + sub) << 20) | ((size * 16.0) as! i64);
    let hit = es.gcache.get(key);
    if hit { return hit; }
    es.segs.clear();
    glyph_outline(es, face, g, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0);
    let id = es.gimgs.len;
    es.gcache.insert(key, id);
    if es.segs.len == 0 { es.gimgs.push(GImg { at: 0, w: 0, h: 0, left: 0, top: 0 }); return id; }
    let k = size / es.faces[face].upem;
    let sx = (sub as f64) / 4.0;
    var x0 = 1.0e9; var y0 = 1.0e9; var x1 = -1.0e9; var y1 = -1.0e9;
    var i: i64 = 0;
    while i < es.segs.len { x0 = min(x0, es.segs[i]); x1 = max(x1, es.segs[i]); y0 = min(y0, es.segs[i + 1]); y1 = max(y1, es.segs[i + 1]); i += 2; }
    let left = floor(x0 * k + sx) as! i64;
    let top = ceil_f(y1 * k) as! i64;
    let w = (ceil_f(x1 * k + sx) as! i64) - left + 3;
    let h = top - (floor(y0 * k) as! i64) + 1;
    if w > 4000 || h > 4000 { es.gimgs.push(GImg { at: 0, w: 0, h: 0, left: 0, top: 0 }); return id; }
    es.acc.clear();
    for j in w * h { es.acc.push(0.0); }
    i = 0;
    while i < es.segs.len {
        acc_line(es, w, h, es.segs[i] * k + sx - (left as f64), (top as f64) - es.segs[i + 1] * k, es.segs[i + 2] * k + sx - (left as f64), (top as f64) - es.segs[i + 3] * k);
        i += 4;
    }
    let at = es.gcov.len;
    for y in h {
        var sum = 0.0;
        for x in w {
            sum += es.acc[y * w + x];
            es.gcov.push((min(abs_f(sum), 1.0) * 255.0 + 0.5) as! u8);
        }
    }
    es.gimgs.push(GImg { at: at, w: w, h: h, left: left, top: top });
    return id;
}

// ------------------------------------------------------------- framebuffer
// Device pixels; es.pw x es.ph, 3 bytes each. es.p_x/p_y/p_s map document
// coordinates: device = (doc - origin) * scale.
fn dev_x(es: const Es&, x: f64) -> f64 { return (x - es.p_x) * es.p_s; }
fn dev_y(es: const Es&, y: f64) -> f64 { return (y - es.p_y) * es.p_s; }
fn blend(es: Es&, x: i64, y: i64, color: i64, a: f64) {
    if a <= 0.0 { return; }
    let at = (y * es.pw + x) * 3;
    if es.in_layer {
        // over a layer that may be transparent here
        let k = y * es.pw + x;
        let under = (es.la[k] as f64) / 255.0;
        let o = a + under * (1.0 - a);
        for s in 3 {
            let c = ((color >> (24 - s * 8)) & 255) as f64;
            let v = es.fb[at + s] as f64;
            es.fb[at + s] = ((c * a + v * under * (1.0 - a)) / o + 0.5) as! u8;
        }
        es.la[k] = (o * 255.0 + 0.5) as! u8;
        return;
    }
    let r = es.fb[at] as f64;
    let g = es.fb[at + 1] as f64;
    let b = es.fb[at + 2] as f64;
    es.fb[at] = (r + (((color >> 24) & 255) as f64 - r) * a + 0.5) as! u8;
    es.fb[at + 1] = (g + (((color >> 16) & 255) as f64 - g) * a + 0.5) as! u8;
    es.fb[at + 2] = (b + (((color >> 8) & 255) as f64 - b) * a + 0.5) as! u8;
}
fn set_clip(es: Es&, c: i64) {
    let q = es.clips[max(c, 0)];
    es.cx0 = max(0.0, min(dev_x(es, q.x0), es.pw as f64) + 0.5) as! i64;
    es.cy0 = max(0.0, min(dev_y(es, q.y0), es.ph as f64) + 0.5) as! i64;
    es.cx1 = max(0.0, min(dev_x(es, q.x1), es.pw as f64) + 0.5) as! i64;
    es.cy1 = max(0.0, min(dev_y(es, q.y1), es.ph as f64) + 0.5) as! i64;
    es.cx1 = min(es.cx1, es.pw);
    es.cy1 = min(es.cy1, es.ph);
}
fn corner(dx: f64, dy: f64, r: f64) -> f64 {
    let d = sqrt(dx * dx + dy * dy);
    return max(0.0, min(1.0, r - d + 0.5));
}
fn shape_cov(s: const Shape&, x: f64, y: f64) -> f64 {
    if x < s.x0 - 0.5 || y < s.y0 - 0.5 || x > s.x1 + 0.5 || y > s.y1 + 0.5 { return 0.0; }
    if s.tl > 0.0 && x < s.x0 + s.tl && y < s.y0 + s.tl { return corner(s.x0 + s.tl - x, s.y0 + s.tl - y, s.tl); }
    if s.tr > 0.0 && x > s.x1 - s.tr && y < s.y0 + s.tr { return corner(x - s.x1 + s.tr, s.y0 + s.tr - y, s.tr); }
    if s.br > 0.0 && x > s.x1 - s.br && y > s.y1 - s.br { return corner(x - s.x1 + s.br, y - s.y1 + s.br, s.br); }
    if s.bl > 0.0 && x < s.x0 + s.bl && y > s.y1 - s.bl { return corner(s.x0 + s.bl - x, y - s.y1 + s.bl, s.bl); }
    if x < s.x0 || y < s.y0 || x >= s.x1 || y >= s.y1 { return 0.0; }
    return 1.0;
}
fn fill_shape(es: Es&, s: const Shape&, color: i64, alpha: f64) {
    let a = ((color & 255) as f64) / 255.0 * alpha;
    if a <= 0.0 { return; }
    let x0 = max(es.cx0, floor(s.x0) as! i64);
    let y0 = max(es.cy0, floor(s.y0) as! i64);
    let x1 = min(es.cx1, ceil_f(s.x1) as! i64);
    let y1 = min(es.cy1, ceil_f(s.y1) as! i64);
    let square = s.tl <= 0.0 && s.tr <= 0.0 && s.br <= 0.0 && s.bl <= 0.0;
    if square && a >= 1.0 && !es.in_layer {
        let r = ((color >> 24) & 255) as! u8;
        let g = ((color >> 16) & 255) as! u8;
        let b = ((color >> 8) & 255) as! u8;
        for y in y0..y1 {
            var at = (y * es.pw + x0) * 3;
            for x in x0..x1 { es.fb[at] = r; es.fb[at + 1] = g; es.fb[at + 2] = b; at += 3; }
        }
        return;
    }
    for y in y0..y1 { for x in x0..x1 {
        if square { blend(es, x, y, color, a); }
        else { blend(es, x, y, color, a * shape_cov(s, (x as f64) + 0.5, (y as f64) + 0.5)); }
    } }
}
// The area of `o` outside `i`.
fn fill_ring(es: Es&, o: const Shape&, i: const Shape&, color: i64, alpha: f64) {
    let a = ((color & 255) as f64) / 255.0 * alpha;
    if a <= 0.0 { return; }
    let x0 = max(es.cx0, floor(o.x0) as! i64);
    let y0 = max(es.cy0, floor(o.y0) as! i64);
    let x1 = min(es.cx1, ceil_f(o.x1) as! i64);
    let y1 = min(es.cy1, ceil_f(o.y1) as! i64);
    for y in y0..y1 {
        var x = x0;
        while x < x1 {
            let px = (x as f64) + 0.5;
            let py = (y as f64) + 0.5;
            let c = shape_cov(o, px, py) - shape_cov(i, px, py);
            if c > 0.0 { blend(es, x, y, color, a * c); }
            x += 1;
        }
    }
}
fn fill_rect(es: Es&, x0: f64, y0: f64, x1: f64, y1: f64, color: i64, alpha: f64) {
    let s = Shape { x0: r0(x0), y0: r0(y0), x1: r0(x1), y1: r0(y1) };
    fill_shape(es, s, color, alpha);
}
fn fill_circle(es: Es&, cx: f64, cy: f64, r: f64, color: i64, alpha: f64) {
    let s = Shape { x0: cx - r, y0: cy - r, x1: cx + r, y1: cy + r, tl: r, tr: r, br: r, bl: r };
    fill_shape(es, s, color, alpha);
}

// ---------------------------------------------------------------- gradients
// Parse a linear-gradient function token into es.gstops; returns its angle
// in radians (0 = up).
fn gradient_parse(es: Es&, t: VTok, w: f64, h: f64) -> f64 {
    let pi = 3.14159265358979;
    var ang = pi;
    es.gstops.clear();
    let mark = es.vt.len;
    css_tokens(es, t.lo, t.hi);
    let end = es.vt.len;
    var i = mark;
    if i < end {
        let f = es.vt[i];
        if f.t == VT_DIM {
            if str_unit(es, f, "deg") { ang = f.a * pi / 180.0; } else if str_unit(es, f, "turn") { ang = f.a * 2.0 * pi; } else if str_unit(es, f, "rad") { ang = f.a; }
        }
        else if f.t == VT_IDENT && str_eq_ascii(es, f.s, "to") {
            var dx = 0.0;
            var dy = 0.0;
            i += 1;
            while i < end && es.vt[i].t == VT_IDENT {
                let k = es.vt[i].s;
                if k == W_LEFT { dx = -1.0; } else if k == W_RIGHT { dx = 1.0; } else if k == W_TOP { dy = -1.0; } else if k == W_BOTTOM { dy = 1.0; }
                i += 1;
            }
            if dx != 0.0 && dy != 0.0 { ang = m_atan2(dx * h, -dy * w); }
            else if dx > 0.0 { ang = pi / 2.0; } else if dx < 0.0 { ang = 1.5 * pi; } else if dy < 0.0 { ang = 0.0; }
        }
    }
    let len = abs_f(w * m_sin(ang)) + abs_f(h * m_cos(ang));
    while i < end {
        let k = es.vt[i];
        if k.t == VT_IDENT || k.t == VT_HASH || k.t == VT_FUNC {
            let c = css_color(es, k);
            if c >= 0 { es.gstops.push(GStop { p: -1.0, c: c }); }
        }
        else if k.t == VT_DIM && es.gstops.len > 0 {
            var p = 0.0;
            if k.s == U_PCT { p = k.a / 100.0; } else if len > 0.0 { p = k.a / len; }
            let l = es.gstops.len - 1;
            if es.gstops[l].p >= 0.0 { let c = es.gstops[l].c; es.gstops.push(GStop { p: p, c: c }); } else { es.gstops[l].p = p; }
        }
        i += 1;
    }
    es.vt.resize(mark);
    let n = es.gstops.len;
    if n > 0 {
        if es.gstops[0].p < 0.0 { es.gstops[0].p = 0.0; }
        if es.gstops[n - 1].p < 0.0 { es.gstops[n - 1].p = 1.0; }
        var j: i64 = 1;
        while j < n {
            if es.gstops[j].p >= 0.0 { j += 1; continue; }
            var e = j;
            while es.gstops[e].p < 0.0 { e += 1; }
            let p0 = es.gstops[j - 1].p;
            let p1 = es.gstops[e].p;
            for q in j..e { es.gstops[q].p = p0 + (p1 - p0) * ((q - j + 1) as f64) / ((e - j + 1) as f64); }
            j = e;
        }
    }
    return ang;
}
fn str_unit(es: const Es&, t: VTok, u: const u8[:]) -> bool {
    if t.hi - t.lo < u.len { return false; }
    for c, i in u { if es.units[t.hi - u.len + i] != (c as u16) { return false; } }
    return true;
}
fn gradient_at(es: const Es&, t: f64) -> i64 {
    let n = es.gstops.len;
    if t <= es.gstops[0].p { return es.gstops[0].c; }
    for i in 1..n {
        let b = es.gstops[i];
        if t < b.p {
            let a = es.gstops[i - 1];
            let k = (t - a.p) / (b.p - a.p);
            var out_: i64 = 0;
            for s in 4 {
                let sh = 24 - s * 8;
                let x = ((a.c >> sh) & 255) as f64;
                let y = ((b.c >> sh) & 255) as f64;
                out_ = out_ * 256 + ((x + (y - x) * k + 0.5) as! i64);
            }
            return out_;
        }
    }
    return es.gstops[n - 1].c;
}
fn fill_gradient(es: Es&, s: const Shape&, ang: f64, radial: bool, alpha: f64) {
    if es.gstops.len == 0 { return; }
    let w = s.x1 - s.x0;
    let h = s.y1 - s.y0;
    let dx = m_sin(ang);
    let dy = -m_cos(ang);
    let len = max(0.001, abs_f(w * dx) + abs_f(h * dy));
    let cx = (s.x0 + s.x1) / 2.0;
    let cy = (s.y0 + s.y1) / 2.0;
    for y in max(es.cy0, floor(s.y0) as! i64)..min(es.cy1, ceil_f(s.y1) as! i64) {
        for x in max(es.cx0, floor(s.x0) as! i64)..min(es.cx1, ceil_f(s.x1) as! i64) {
            let px = (x as f64) + 0.5;
            let py = (y as f64) + 0.5;
            let cov = shape_cov(s, px, py);
            if cov <= 0.0 { continue; }
            var t = ((px - cx) * dx + (py - cy) * dy) / len + 0.5;
            if radial { let ex = (px - cx) / (w * 0.7071); let ey = (py - cy) / (h * 0.7071); t = sqrt(ex * ex + ey * ey); }
            let c = gradient_at(es, t);
            blend(es, x, y, c, cov * alpha * ((c & 255) as f64) / 255.0);
        }
    }
}

// -------------------------------------------------------------------- text
// Draw es.ltext[lo..lo+n] with its baseline at document (x, y).
fn draw_text(es: Es&, st: i64, lo: i64, n: i64, x: f64, y: f64, color: i64, alpha: f64, extra: f64) {
    let a = ((color & 255) as f64) / 255.0 * alpha;
    if a <= 0.0 { return; }
    let face = style_face(es, st);
    let fs = s_fs(es, st);
    let sp = s_len(es, st, X_LETTER_SPACING, 0.0) + extra;
    let size = fs * es.p_s;
    let by = r0(dev_y(es, y)) as! i64;
    var pen = x;
    var prev: i64 = -1;
    var i: i64 = 0;
    while i < n {
        var c = es.ltext[lo + i] as i64;
        if c >= 0xD800 && c < 0xDC00 && i + 1 < n { c = ((c - 0xD800) << 10) + ((es.ltext[lo + i + 1] as i64) - 0xDC00) + 0x10000; i += 1; }
        i += 1;
        let shown = face_for(es, face, c);
        let g = face_gid(es, shown, c);
        if prev >= 0 { pen += (kern_of(es, face, prev, g) as f64) * fs / es.faces[face].upem; }
        prev = g;
        let dx = dev_x(es, pen);
        pen += char_adv(es, shown, c) * fs + sp;
        if g == 0 || c == 32 || c == 0xA0 { continue; }
        let q = floor(dx * 4.0 + 0.5);
        let ix = floor(q / 4.0);
        let sub = (q - ix * 4.0) as! i64;
        let gi = glyph_image(es, shown, g, size, sub);
        let m = es.gimgs[gi];
        let gx = (ix as! i64) + m.left;
        let gy = by - m.top;
        for yy in max(0, es.cy0 - gy)..min(m.h, es.cy1 - gy) {
            for xx in max(0, es.cx0 - gx)..min(m.w, es.cx1 - gx) {
                let cov = es.gcov[m.at + yy * m.w + xx];
                if cov > 0 { blend(es, gx + xx, gy + yy, color, a * (cov as f64) / 255.0); }
            }
        }
    }
}
// Draw a whole string in st's font.
fn draw_string(es: Es&, st: i64, s: i64, x: f64, y: f64, color: i64, alpha: f64) {
    let lo = es.ltext.len;
    let q = es.strs[s];
    for i in q.len { es.ltext.push(es.units[q.start + i]); }
    draw_text(es, st, lo, q.len, x, y, color, alpha, 0.0);
    es.ltext.resize(lo);
}

// ------------------------------------------------------------------- boxes
fn radius(es: Es&, st: i64, p: i64, w: f64, h: f64) -> f64 { return max(0.0, min(s_len(es, st, p, w), min(w, h) / 2.0)) * es.p_s; }
fn box_shape(es: Es&, b: i64, x: f64, y: f64, w: f64, h: f64) -> Shape {
    let st = es.boxes[b].st;
    return Shape { x0: r0(dev_x(es, x)), y0: r0(dev_y(es, y)), x1: r0(dev_x(es, x + w)), y1: r0(dev_y(es, y + h)),
        tl: radius(es, st, X_BORDER_TOP_LEFT_RADIUS, w, h), tr: radius(es, st, X_BORDER_TOP_RIGHT_RADIUS, w, h), br: radius(es, st, X_BORDER_BOTTOM_RIGHT_RADIUS, w, h), bl: radius(es, st, X_BORDER_BOTTOM_LEFT_RADIUS, w, h) };
}
fn draw_shadow(es: Es&, st: i64, s: const Shape&, alpha: f64) {
    let v = sv(es, st, X_BOX_SHADOW);
    if v.k != CV_STR { return; }
    let mark = es.vt.len;
    let q = es.strs[v.s];
    css_tokens(es, q.start, q.start + q.len);
    let end = es.vt.len;
    var i = mark;
    while i < end {
        var l0 = 0.0; var l1 = 0.0; var l2 = 0.0; var l3 = 0.0;
        var k: i64 = 0;
        var color = s_color_own(es, st);
        var inset = false;
        while i < end && !(es.vt[i].t == VT_CHAR && es.vt[i].s == ',') {
            let t = es.vt[i];
            if t.t == VT_DIM || t.t == VT_NUM {
                var d = t.a;
                if t.t == VT_DIM { d = css_abs_px(es, t.a, t.s, s_fs(es, st)); }
                if k == 0 { l0 = d; } else if k == 1 { l1 = d; } else if k == 2 { l2 = d; } else { l3 = d; }
                k += 1;
            }
            else if t.t == VT_IDENT && str_eq_ascii(es, t.s, "inset") { inset = true; }
            else { let c = css_color(es, t); if c >= 0 { color = c; } }
            i += 1;
        }
        i += 1;
        if k < 2 || inset { continue; }
        let z = es.p_s;
        let o = Shape { x0: s.x0 + (l0 - l3) * z, y0: s.y0 + (l1 - l3) * z, x1: s.x1 + (l0 + l3) * z, y1: s.y1 + (l1 + l3) * z, tl: s.tl, tr: s.tr, br: s.br, bl: s.bl };
        let blur = l2 * z;
        let r = max(max(s.tl, s.tr), max(s.br, s.bl)) + l3 * z;
        let cx = (o.x0 + o.x1) / 2.0;
        let cy = (o.y0 + o.y1) / 2.0;
        let hw = (o.x1 - o.x0) / 2.0;
        let hh = (o.y1 - o.y0) / 2.0;
        let a = ((color & 255) as f64) / 255.0 * alpha;
        for y in max(es.cy0, floor(o.y0 - blur) as! i64)..min(es.cy1, ceil_f(o.y1 + blur) as! i64) {
            for x in max(es.cx0, floor(o.x0 - blur) as! i64)..min(es.cx1, ceil_f(o.x1 + blur) as! i64) {
                let px = (x as f64) + 0.5;
                let py = (y as f64) + 0.5;
                let under = shape_cov(s, px, py);
                if under >= 1.0 { continue; }
                // signed distance to the rounded shadow rectangle
                let ex = abs_f(px - cx) - hw + r;
                let ey = abs_f(py - cy) - hh + r;
                let d = sqrt(max(ex, 0.0) * max(ex, 0.0) + max(ey, 0.0) * max(ey, 0.0)) + min(max(ex, ey), 0.0) - r;
                var cov = 0.0;
                if blur <= 0.0 { cov = max(0.0, min(1.0, 0.5 - d)); }
                else { let t = max(0.0, min(1.0, 0.5 - d / (blur * 2.0))); cov = t * t * (3.0 - 2.0 * t); }
                blend(es, x, y, color, a * cov * (1.0 - under));
            }
        }
    }
    es.vt.resize(mark);
}
fn draw_side(es: Es&, x0: f64, y0: f64, x1: f64, y1: f64, style: i64, color: i64, alpha: f64, horiz: bool) {
    if (style == W_DASHED || style == W_DOTTED) && (x1 > x0) && (y1 > y0) {
        var t = y1 - y0;
        if !horiz { t = x1 - x0; }
        var on = t;
        if style == W_DASHED { on = max(3.0, t * 2.0); }
        var p = x0;
        var e = x1;
        if !horiz { p = y0; e = y1; }
        while p < e {
            let q = min(p + on, e);
            if style == W_DOTTED && t >= 3.0 {
                if horiz { fill_circle(es, p + t / 2.0, (y0 + y1) / 2.0, t / 2.0, color, alpha); } else { fill_circle(es, (x0 + x1) / 2.0, p + t / 2.0, t / 2.0, color, alpha); }
            }
            else if horiz { fill_rect(es, p, y0, q, y1, color, alpha); } else { fill_rect(es, x0, p, x1, q, color, alpha); }
            p += on * 2.0;
        }
        return;
    }
    if style == W_DOUBLE {
        if horiz { let t = r0((y1 - y0) / 3.0); fill_rect(es, x0, y0, x1, y0 + t, color, alpha); fill_rect(es, x0, y1 - t, x1, y1, color, alpha); }
        else { let t = r0((x1 - x0) / 3.0); fill_rect(es, x0, y0, x0 + t, y1, color, alpha); fill_rect(es, x1 - t, y0, x1, y1, color, alpha); }
        return;
    }
    fill_rect(es, x0, y0, x1, y1, color, alpha);
}
// Background, border and shadow of box b drawn at a document rectangle.
fn draw_decor(es: Es&, b: i64, x: f64, y: f64, w: f64, h: f64, left_open: bool, right_open: bool) {
    let q = es.boxes[b];
    let st = q.st;
    if w <= 0.0 && h <= 0.0 { return; }
    let s = box_shape(es, b, x, y, w, h);
    draw_shadow(es, st, s, q.alpha);
    if b != es.canvas_box {
        fill_shape(es, s, s_color(es, st, X_BACKGROUND_COLOR), q.alpha);
        let bi = sv(es, st, X_BACKGROUND_IMAGE);
        if bi.k == CV_STR {
            let mark = es.vt.len;
            let z = es.strs[bi.s];
            css_tokens(es, z.start, z.start + z.len);
            let end = es.vt.len;
            var i = end - 1;
            while i >= mark {
                let t = es.vt[i];
                if t.t == VT_FUNC && (str_eq_ascii(es, t.s, "linear-gradient") || str_eq_ascii(es, t.s, "radial-gradient")) {
                    let ang = gradient_parse(es, t, w, h);
                    fill_gradient(es, s, ang, str_eq_ascii(es, t.s, "radial-gradient"), q.alpha);
                }
                i -= 1;
            }
            es.vt.resize(mark);
        }
    }
    // borders
    let bt = q.bt * es.p_s; let br = q.br * es.p_s; let bb = q.bb * es.p_s; let bl = q.bl * es.p_s;
    var dt = bt; var dr = br; var db = bb; var dl = bl;
    if dt > 0.0 { dt = max(1.0, floor(dt)); } if dr > 0.0 { dr = max(1.0, floor(dr)); }
    if db > 0.0 { db = max(1.0, floor(db)); } if dl > 0.0 { dl = max(1.0, floor(dl)); }
    if left_open { dl = 0.0; }
    if right_open { dr = 0.0; }
    if dt > 0.0 || dr > 0.0 || db > 0.0 || dl > 0.0 {
        let ct = s_color(es, st, X_BORDER_TOP_COLOR); let cr = s_color(es, st, X_BORDER_RIGHT_COLOR);
        let cb = s_color(es, st, X_BORDER_BOTTOM_COLOR); let cl = s_color(es, st, X_BORDER_LEFT_COLOR);
        let round = s.tl > 0.0 || s.tr > 0.0 || s.br > 0.0 || s.bl > 0.0;
        if round {
            let i = Shape { x0: s.x0 + dl, y0: s.y0 + dt, x1: s.x1 - dr, y1: s.y1 - db, tl: max(0.0, s.tl - max(dl, dt)), tr: max(0.0, s.tr - max(dr, dt)), br: max(0.0, s.br - max(dr, db)), bl: max(0.0, s.bl - max(dl, db)) };
            var c = ct;
            if dt <= 0.0 { c = cb; if db <= 0.0 { c = cl; if dl <= 0.0 { c = cr; } } }
            fill_ring(es, s, i, c, q.alpha);
        } else {
            if dt > 0.0 { draw_side(es, s.x0, s.y0, s.x1, s.y0 + dt, s_kw(es, st, X_BORDER_TOP_STYLE), ct, q.alpha, true); }
            if db > 0.0 { draw_side(es, s.x0, s.y1 - db, s.x1, s.y1, s_kw(es, st, X_BORDER_BOTTOM_STYLE), cb, q.alpha, true); }
            if dl > 0.0 { draw_side(es, s.x0, s.y0 + dt, s.x0 + dl, s.y1 - db, s_kw(es, st, X_BORDER_LEFT_STYLE), cl, q.alpha, false); }
            if dr > 0.0 { draw_side(es, s.x1 - dr, s.y0 + dt, s.x1, s.y1 - db, s_kw(es, st, X_BORDER_RIGHT_STYLE), cr, q.alpha, false); }
        }
    }
    let ow = s_px(es, st, X_OUTLINE_WIDTH) * es.p_s;
    if ow > 0.0 && s_kw(es, st, X_OUTLINE_STYLE) != W_NONE {
        let o = Shape { x0: s.x0 - ow, y0: s.y0 - ow, x1: s.x1 + ow, y1: s.y1 + ow, tl: s.tl, tr: s.tr, br: s.br, bl: s.bl };
        fill_ring(es, o, s, s_color(es, st, X_OUTLINE_COLOR), q.alpha);
    }
}
const INK: i64 = 0x000000FF;
const GREY: i64 = 0x767676FF;
const BLUE: i64 = 0x0075FFFF;
const WHITE: i64 = 0xFFFFFFFF;

fn draw_control(es: Es&, b: i64) {
    let q = es.boxes[b];
    let n = q.node;
    let st = q.st;
    if n < 0 { return; }
    let color = s_color_own(es, st);
    let x = q.ax + q.bl + q.pl;
    let w = q.w - hedge(es, b);
    if q.ctl == CT_CHECK || q.ctl == CT_RADIO {
        let on = (es.nodes[n].state & NS_CHECKED) != 0;
        let s0 = box_shape(es, b, q.ax, q.ay, q.w, q.h);
        var r = 2.5 * es.p_s;
        if q.ctl == CT_RADIO { r = (s0.x1 - s0.x0) / 2.0; }
        let s = Shape { x0: s0.x0, y0: s0.y0, x1: s0.x1, y1: s0.y1, tl: r, tr: r, br: r, bl: r };
        if node_disabled(es, n) { fill_shape(es, s, 0xD3D3D3FF, q.alpha); return; }
        if !on {
            fill_shape(es, s, GREY, q.alpha);
            let i = Shape { x0: s.x0 + 1.0, y0: s.y0 + 1.0, x1: s.x1 - 1.0, y1: s.y1 - 1.0, tl: max(0.0, r - 1.0), tr: max(0.0, r - 1.0), br: max(0.0, r - 1.0), bl: max(0.0, r - 1.0) };
            fill_shape(es, i, WHITE, q.alpha);
            return;
        }
        fill_shape(es, s, BLUE, q.alpha);
        let d = s.x1 - s.x0;
        if q.ctl == CT_RADIO {
            let cx = (s.x0 + s.x1) / 2.0;
            let cy = (s.y0 + s.y1) / 2.0;
            fill_circle(es, cx, cy, d / 2.0 - 1.0, WHITE, q.alpha);
            fill_circle(es, cx, cy, d / 2.0 - 3.0, BLUE, q.alpha);
        } else {
            // a tick, as dots along two strokes
            for k in 24 {
                let t = (k as f64) / 23.0;
                var px = 0.22 + t * 0.6;
                var py = 0.52 + (px - 0.22) * 1.0;
                if px > 0.42 { py = 0.72 - (px - 0.42) * 1.15; }
                fill_circle(es, s.x0 + px * d, s.y0 + py * d, d * 0.075, WHITE, q.alpha);
            }
        }
        return;
    }
    if q.ctl == CT_TEXT || q.ctl == CT_AREA {
        var v = control_value(es, n);
        var c = color;
        if es.strs[v].len == 0 { let ph = attr_get(es, n, A_PLACEHOLDER); if ph < 0 { return; } v = ph; c = 0x757575FF; }
        else if input_type_is(es, n, "password") && q.ctl == CT_TEXT {
            let u0 = es.units.len;
            for i in es.strs[v].len { es.units.push(0x2022 as u16); }
            v = str_from_tail(es, u0);
        }
        set_clip(es, q.iclip);
        if q.ctl == CT_TEXT { draw_string(es, st, v, x, q.ay + q.b0, c, q.alpha); return; }
        let face = style_face(es, st);
        let fs = s_fs(es, st);
        let lh = line_height(es, st);
        let z = es.strs[v];
        var y = q.ay + q.bt + q.pt + face_asc(es, face, fs) + floor((lh - face_asc(es, face, fs) - face_desc(es, face, fs)) / 2.0);
        let lo = es.ltext.len;
        for i in z.len { es.ltext.push(es.units[z.start + i]); }
        var s: i64 = 0;
        while s <= z.len {
            // one visual line: to a newline, or the last space that fits
            var e = s;
            var brk: i64 = -1;
            while e < z.len && es.ltext[lo + e] != 10 {
                if es.ltext[lo + e] == 32 { brk = e + 1; }
                if e > s && text_width(es, face, fs, 0.0, lo + s, e - s + 1) > w { break; }
                e += 1;
            }
            var next = e + 1;
            if e < z.len && es.ltext[lo + e] != 10 { if brk > s { e = brk; } next = e; }
            draw_text(es, st, lo + s, e - s, x, y, c, q.alpha, 0.0);
            y += lh;
            if next <= s { break; }
            s = next;
        }
        es.ltext.resize(lo);
        return;
    }
    if q.ctl == CT_SELECT {
        let o = select_shown(es, n);
        if o >= 0 { let t = option_text(es, o); draw_string(es, st, t, x, q.ay + q.b0, color, q.alpha); }
        let cx = dev_x(es, q.ax + q.w - 10.0);
        let cy = dev_y(es, q.ay + q.h / 2.0);
        for k in 4 { let t = (k as f64) * es.p_s; fill_rect(es, cx - 4.0 * es.p_s + t, cy - 2.0 * es.p_s + t, cx + 4.0 * es.p_s - t, cy - 1.0 * es.p_s + t, color, q.alpha); }
        return;
    }
    if q.ctl == CT_BUTTON {
        let t = button_label(es, n);
        let tw = text_advance(es, st, t);
        draw_string(es, st, t, x + max(0.0, (w - tw) / 2.0), q.ay + q.b0, color, q.alpha);
        return;
    }
    if q.ctl == CT_FILE { draw_string(es, st, atom(es, "Choose File  No file chosen"), x, q.ay + q.b0, color, q.alpha); return; }
    if q.ctl == CT_PROGRESS {
        let s = box_shape(es, b, q.ax, q.ay, q.w, q.h);
        fill_rect(es, s.x0, s.y0, s.x1, s.y1, 0xEFEFEFFF, q.alpha);
        let v = attr_get(es, n, A_VALUE_ATTR);
        if v >= 0 {
            let z = es.strs[v];
            var mx = 1.0;
            let ma = attr_get(es, n, atom(es, "max"));
            if ma >= 0 { let y = es.strs[ma]; mx = units_to_num(es.units[y.start..y.start + y.len]); }
            let f = max(0.0, min(1.0, units_to_num(es.units[z.start..z.start + z.len]) / mx));
            if f == f { fill_rect(es, s.x0, s.y0, s.x0 + (s.x1 - s.x0) * f, s.y1, BLUE, q.alpha); }
        }
        return;
    }
    if q.ctl == CT_RANGE {
        let cy = q.ay + q.h / 2.0;
        fill_rect(es, dev_x(es, q.ax), dev_y(es, cy - 2.0), dev_x(es, q.ax + q.w), dev_y(es, cy + 2.0), 0xCFCFCFFF, q.alpha);
        fill_circle(es, dev_x(es, q.ax + q.w / 2.0), dev_y(es, cy), 8.0 * es.p_s, BLUE, q.alpha);
    }
}
fn draw_marker(es: Es&, b: i64) {
    let q = es.boxes[b];
    if q.marker < 0 { return; }
    let st = q.st;
    let fs = s_fs(es, st);
    let face = style_face(es, st);
    let color = s_color_own(es, st);
    var base = q.b0;
    if base < 0.0 { base = q.bt + q.pt + face_asc(es, face, fs); }
    let y = q.ay + base;
    set_clip(es, q.clip);
    let dot = str_eq_ascii(es, q.marker, "disc");
    let ring = str_eq_ascii(es, q.marker, "circle");
    let sq = str_eq_ascii(es, q.marker, "square");
    if dot || ring || sq {
        let r = fs * 0.17 * es.p_s;
        let cx = dev_x(es, q.ax - fs * 0.68);
        let cy = dev_y(es, y - fs * 0.32);
        if sq { fill_rect(es, cx - r, cy - r, cx + r, cy + r, color, q.alpha); return; }
        if dot { fill_circle(es, cx, cy, r, color, q.alpha); return; }
        let o = Shape { x0: cx - r, y0: cy - r, x1: cx + r, y1: cy + r, tl: r, tr: r, br: r, bl: r };
        let i = Shape { x0: cx - r + 1.0, y0: cy - r + 1.0, x1: cx + r - 1.0, y1: cy + r - 1.0, tl: r - 1.0, tr: r - 1.0, br: r - 1.0, bl: r - 1.0 };
        fill_ring(es, o, i, color, q.alpha);
        return;
    }
    let w = text_advance(es, st, q.marker);
    draw_string(es, st, q.marker, q.ax - w - fs * 0.45, y, color, q.alpha);
}
// Lines through and under a text fragment, from the decorating ancestors.
fn draw_lines(es: Es&, f: Frag, x: f64) {
    var p = f.box;
    var first = true;
    while p >= 0 {
        let q = es.boxes[p];
        if q.st >= 0 && (first || !q.anon) {
            let k = s_kw(es, q.st, X_TEXT_DECORATION_LINE);
            if k == W_UNDERLINE || k == W_LINE_THROUGH || k == W_OVERLINE {
                let fs = s_fs(es, q.st);
                let t = max(1.0, r0(fs / 14.0 * es.p_s));
                var y = es.boxes[f.box].ay + f.base + fs * 0.11;
                if k == W_LINE_THROUGH { y = es.boxes[f.box].ay + f.base - fs * 0.29; }
                else if k == W_OVERLINE { y = es.boxes[f.box].ay + f.y; }
                let yd = r0(dev_y(es, y));
                var c = s_color(es, q.st, X_TEXT_DECORATION_COLOR);
                if c == 0 { c = s_color_own(es, q.st); }
                fill_rect(es, dev_x(es, x), yd, dev_x(es, x + f.w), yd + t, c, q.alpha);
            }
        }
        if !first && (q.kind != BX_INLINE && q.inl || q.out != 0) { break; }
        first = false;
        p = q.parent;
    }
}
fn is_hidden(es: const Es&, st: i64) -> bool { let v = s_kw(es, st, X_VISIBILITY); return v == W_HIDDEN || v == W_COLLAPSE; }
fn paint_item(es: Es&, d: DItem) {
    if d.k == 2 {
        let f = es.frags[d.f];
        let q = es.boxes[f.box];
        if is_hidden(es, q.st) { return; }
        set_clip(es, q.clip);
        let x = q.ax + f.x;
        let y = q.ay + f.y;
        if dev_y(es, y) > es.ph as f64 || dev_y(es, y + f.h) < 0.0 { return; }
        if f.k == 2 { draw_decor(es, f.box, x, y, f.w, f.h, false, false); return; }
        if f.n == 0 { return; }
        // justified spaces and letters carry their own widths
        draw_text(es, q.st, f.s, f.n, x, q.ay + f.base, s_color_own(es, q.st), q.alpha, 0.0);
        draw_lines(es, f, x);
        return;
    }
    let q = es.boxes[d.box];
    if q.anon || is_hidden(es, q.st) { return; }
    if dev_y(es, q.ay) > (es.ph as f64) + 100.0 || dev_y(es, q.ay + q.h) < -100.0 { return; }
    set_clip(es, q.clip);
    draw_decor(es, d.box, q.ax, q.ay, q.w, q.h, false, false);
    if q.kind == BX_REPL {
        let shown = es.node_img.get(q.node);
        if shown { draw_image(es, d.box, shown); } else { draw_control(es, d.box); }
    }
    if q.marker >= 0 { draw_marker(es, d.box); }
}
// Draw an image in a replaced element's content box.
fn draw_image(es: Es&, b: i64, img: i64) {
    let q = es.boxes[b];
    let m = es.imgs[img];
    let cw = q.w - hedge(es, b); let ch = q.h - vedge(es, b);
    if cw <= 0.0 || ch <= 0.0 || m.w < 1 || m.h < 1 { return; }
    let shape = box_shape(es, b, q.ax + q.bl + q.pl, q.ay + q.bt + q.pt, cw, ch);
    var iw = m.w as f64; var ih = m.h as f64;
    let fit = s_kw(es, q.st, X_OBJECT_FIT);
    if fit == W_CONTAIN || fit == W_COVER || fit == W_SCALE_DOWN {
        var k = min(cw / iw, ch / ih);
        if fit == W_COVER { k = max(cw / iw, ch / ih); }
        if fit == W_SCALE_DOWN { k = min(k, 1.0); }
        iw = iw * k; ih = ih * k;
    } else if fit != W_NONE { iw = cw; ih = ch; }
    let ox = q.ax + q.bl + q.pl + (cw - iw) / 2.0; let oy = q.ay + q.bt + q.pt + (ch - ih) / 2.0;
    draw_pixels(es, m, shape, r0(dev_x(es, ox)), r0(dev_y(es, oy)), r0(dev_x(es, ox + iw)), r0(dev_y(es, oy + ih)), q.alpha);
}
// Draw image m stretched over device pixels (x0, y0)..(x1, y1), inside a shape.
fn draw_pixels(es: Es&, m: Img, shape: const Shape&, x0: f64, y0: f64, x1: f64, y1: f64, alpha: f64) {
    if x1 <= x0 || y1 <= y0 { return; }
    let kx = (m.w as f64) / (x1 - x0); let ky = (m.h as f64) / (y1 - y0);
    let px0 = max(es.cx0, floor(max(shape.x0, x0)) as! i64); let py0 = max(es.cy0, floor(max(shape.y0, y0)) as! i64);
    let px1 = min(es.cx1, ceil_f(min(shape.x1, x1)) as! i64); let py1 = min(es.cy1, ceil_f(min(shape.y1, y1)) as! i64);
    let round = shape.tl > 0.0 || shape.tr > 0.0 || shape.br > 0.0 || shape.bl > 0.0;
    for y in py0..py1 { for x in px0..px1 {
        // the source pixels under this one: an average when shrinking, the
        // four nearest when growing
        let u0 = ((x as f64) - x0) * kx; let v0 = ((y as f64) - y0) * ky;
        var r = 0.0; var g = 0.0; var b = 0.0; var a = 0.0; var n = 0.0;
        if kx > 1.0 || ky > 1.0 {
            let sx0 = max(0, min(m.w - 1, floor(u0) as! i64)); let sy0 = max(0, min(m.h - 1, floor(v0) as! i64));
            let sx1 = max(sx0 + 1, min(m.w, floor(u0 + kx) as! i64)); let sy1 = max(sy0 + 1, min(m.h, floor(v0 + ky) as! i64));
            for sy in sy0..sy1 { for sx in sx0..sx1 {
                let at = m.at + (sy * m.w + sx) * 4;
                let pa = es.ipix[at + 3] as f64;
                r += pa * (es.ipix[at] as f64); g += pa * (es.ipix[at + 1] as f64); b += pa * (es.ipix[at + 2] as f64); a += pa; n += 1.0;
            } }
        } else {
            let u = u0 + kx / 2.0 - 0.5; let v = v0 + ky / 2.0 - 0.5;
            let fu = floor(u); let fv = floor(v);
            for j in 2 { for i in 2 {
                let sx = max(0, min(m.w - 1, (fu as! i64) + i)); let sy = max(0, min(m.h - 1, (fv as! i64) + j));
                var wx = u - fu; if i == 0 { wx = 1.0 - wx; }
                var wy = v - fv; if j == 0 { wy = 1.0 - wy; }
                let k = wx * wy;
                if k <= 0.0 { continue; }
                let at = m.at + (sy * m.w + sx) * 4;
                let pa = k * (es.ipix[at + 3] as f64);
                r += pa * (es.ipix[at] as f64); g += pa * (es.ipix[at + 1] as f64); b += pa * (es.ipix[at + 2] as f64); a += pa; n += k;
            } }
        }
        if a <= 0.0 { continue; }
        var cover = alpha * a / (n * 255.0);
        if round { cover = cover * shape_cov(shape, (x as f64) + 0.5, (y as f64) + 0.5); }
        let color = (clamp8(r / a) << 24) | (clamp8(g / a) << 16) | (clamp8(b / a) << 8) | 255;
        blend(es, x, y, color, cover);
    } }
}
// Paint the document rectangle at (x, y) onto a w x h pixel buffer.
recursive fn paint_range(es: Es&, lo: i64, hi: i64) {
    var i = lo;
    while i < hi {
        let d = es.dl[i];
        if d.k == 3 { paint_group(es, d.box, i + 1, d.f); i = d.f; continue; }
        paint_item(es, d);
        i += 1;
    }
}
// Paint items lo..hi, the contents of the transformed box b: upright into a
// layer of their own, which is then drawn through the box's matrix.
recursive fn paint_group(es: Es&, b: i64, lo: i64, hi: i64) {
    let ti = es.boxes[b].tf;
    if ti < 0 { return; }
    let t = es.tforms[ti];
    let det = t.a * t.d - t.b * t.c;
    if abs_f(det) < 0.000001 { return; }
    // what the items cover, in their own coordinates
    var x0 = 1.0e9; var y0 = 1.0e9; var x1 = -1.0e9; var y1 = -1.0e9;
    for i in lo..hi {
        let d = es.dl[i];
        if d.k == 3 { continue; }
        var q = es.boxes[d.box];
        var r = Rect { x: q.ax, y: q.ay, w: q.w, h: q.h };
        if d.k == 2 { let f = es.frags[d.f]; q = es.boxes[f.box]; r = Rect { x: q.ax + f.x, y: q.ay + f.y, w: f.w, h: f.h }; }
        // through transforms nested inside this one
        var k = q.tf;
        while k >= 0 && k != ti {
            let n = es.tforms[k];
            let up = n.parent;
            es.tforms[k].parent = -1;
            r = tf_bounds(es, k, r.x, r.y, r.w, r.h);
            es.tforms[k].parent = up;
            k = up;
        }
        var edge = 4.0;
        if sv(es, q.st, X_BOX_SHADOW).k == CV_STR || sv(es, q.st, X_OUTLINE_STYLE).s != W_NONE { edge = 60.0; }
        x0 = min(x0, r.x - edge); y0 = min(y0, r.y - edge); x1 = max(x1, r.x + r.w + edge); y1 = max(y1, r.y + r.h + edge);
    }
    // of that, what can be seen: the target's corners brought inside
    set_clip(es, t.clip);
    let kx0 = es.cx0; let ky0 = es.cy0; let kx1 = es.cx1; let ky1 = es.cy1;
    if kx1 <= kx0 || ky1 <= ky0 { return; }
    var ux0 = 1.0e9; var uy0 = 1.0e9; var ux1 = -1.0e9; var uy1 = -1.0e9;
    for c in 4 {
        var dx = kx0 as f64; var dy = ky0 as f64;
        if c == 1 || c == 3 { dx = kx1 as f64; }
        if c >= 2 { dy = ky1 as f64; }
        let px = dx / es.p_s + es.p_x - t.e; let py = dy / es.p_s + es.p_y - t.f;
        let ux = (t.d * px - t.c * py) / det; let uy = (t.a * py - t.b * px) / det;
        ux0 = min(ux0, ux); uy0 = min(uy0, uy); ux1 = max(ux1, ux); uy1 = max(uy1, uy);
    }
    x0 = floor(max(x0, ux0 - 2.0)); y0 = floor(max(y0, uy0 - 2.0)); x1 = ceil_f(min(x1, ux1 + 2.0)); y1 = ceil_f(min(y1, uy1 + 2.0));
    if x1 <= x0 || y1 <= y0 { return; }
    let ps = es.p_s; let pdx = es.p_x; let pdy = es.p_y; let pw = es.pw; let ph = es.ph; let was = es.in_layer;
    var k = ps * max(1.0, min(4.0, max(sqrt(t.a * t.a + t.b * t.b), sqrt(t.c * t.c + t.d * t.d))));
    let room = (x1 - x0) * (y1 - y0) * k * k;
    if room > 40000000.0 { k = k * sqrt(40000000.0 / room); }
    let w = ceil_f((x1 - x0) * k) as! i64;
    let h = ceil_f((y1 - y0) * k) as! i64;
    let held = es.fb_held.len;
    es.fb_held.append(es.fb[..]);
    let la_held = es.la_held.len;
    es.la_held.append(es.la[..]);
    es.fb.clear();
    es.fb.resize(w * h * 3, 0);
    es.la.clear();
    es.la.resize(w * h, 0);
    es.in_layer = true;
    es.p_x = x0; es.p_y = y0; es.p_s = k; es.pw = w; es.ph = h;
    paint_range(es, lo, hi);
    es.lay.clear();
    es.lay.resize(w * h * 4, 0);
    for i in w * h {
        for s in 3 { let v = es.fb[i * 3 + s]; es.lay[i * 4 + s] = v; }
        let v = es.la[i];
        es.lay[i * 4 + 3] = v;
    }
    es.fb.clear();
    es.fb.append(es.fb_held[held..]);
    es.fb_held.resize(held);
    es.la.clear();
    es.la.append(es.la_held[la_held..]);
    es.la_held.resize(la_held);
    es.in_layer = was;
    es.p_x = pdx; es.p_y = pdy; es.p_s = ps; es.pw = pw; es.ph = ph;
    es.cx0 = kx0; es.cy0 = ky0; es.cx1 = kx1; es.cy1 = ky1;
    // draw it: for every pixel it may reach, look where it came from
    es.tforms[ti].parent = -1;
    let o = tf_bounds(es, ti, x0, y0, x1 - x0, y1 - y0);
    es.tforms[ti].parent = t.parent;
    let ox0 = max(kx0, floor(dev_x(es, o.x)) as! i64); let oy0 = max(ky0, floor(dev_y(es, o.y)) as! i64);
    let ox1 = min(kx1, ceil_f(dev_x(es, o.x + o.w)) as! i64); let oy1 = min(ky1, ceil_f(dev_y(es, o.y + o.h)) as! i64);
    for y in oy0..oy1 { for x in ox0..ox1 {
        let px = ((x as f64) + 0.5) / ps + pdx - t.e; let py = ((y as f64) + 0.5) / ps + pdy - t.f;
        let u = ((t.d * px - t.c * py) / det - x0) * k - 0.5;
        let v = ((t.a * py - t.b * px) / det - y0) * k - 0.5;
        if u < -1.0 || v < -1.0 || u > w as f64 || v > h as f64 { continue; }
        let iu = floor(u) as! i64; let iv = floor(v) as! i64;
        let fu = u - floor(u); let fv = v - floor(v);
        var r = 0.0; var g = 0.0; var bl = 0.0; var a = 0.0;
        for c in 4 {
            let cx = iu + (c & 1); let cy = iv + (c >> 1);
            if cx < 0 || cy < 0 || cx >= w || cy >= h { continue; }
            var m = fu;
            if (c & 1) == 0 { m = 1.0 - fu; }
            if (c >> 1) == 0 { m = m * (1.0 - fv); } else { m = m * fv; }
            let at = (cy * w + cx) * 4;
            let al = (es.lay[at + 3] as f64) * m;
            r += (es.lay[at] as f64) * al; g += (es.lay[at + 1] as f64) * al; bl += (es.lay[at + 2] as f64) * al; a += al;
        }
        if a <= 0.0 { continue; }
        let col = (((r / a + 0.5) as! i64) << 24) | (((g / a + 0.5) as! i64) << 16) | (((bl / a + 0.5) as! i64) << 8) | 255;
        blend(es, x, y, col, min(1.0, a / 255.0));
    } }
}
fn paint(es: Es&, x: f64, y: f64, scale: f64, w: i64, h: i64) {
    display_list(es);
    es.p_x = x;
    es.p_y = y;
    es.p_s = scale;
    es.pw = w;
    es.ph = h;
    es.fb.clear();
    var bg = (es.under << 24) | (es.under << 16) | (es.under << 8) | 255;
    let under = es.under as f64;
    es.canvas_box = -1;
    if es.root_box >= 0 {
        var c = es.root_box;
        if (s_color(es, es.boxes[c].st, X_BACKGROUND_COLOR) & 255) == 0 {
            // the body's background covers the canvas
            var k = es.boxes[c].first;
            while k >= 0 { let n = es.boxes[k].node; if n >= 0 && es.nodes[n].name == A_BODY { c = k; } k = es.boxes[k].next; }
        }
        let col = s_color(es, es.boxes[c].st, X_BACKGROUND_COLOR);
        if (col & 255) > 0 {
            es.canvas_box = c;
            let a = ((col & 255) as f64) / 255.0;
            var out_: i64 = 0;
            for s in 3 { let v = ((col >> (24 - s * 8)) & 255) as f64; out_ = out_ * 256 + ((under + (v - under) * a + 0.5) as! i64); }
            bg = out_ * 256 + 255;
        }
    }
    let r = ((bg >> 24) & 255) as! u8;
    let g = ((bg >> 16) & 255) as! u8;
    let b = ((bg >> 8) & 255) as! u8;
    for i in w * h { es.fb.push(r); es.fb.push(g); es.fb.push(b); }
    paint_range(es, 0, es.dl.len);
}

// --------------------------------------------------------------------- PNG
struct Bits { acc: u64 = 0, n: i64 = 0 }
fn put_bits(es: Es&, b: Bits&, v: i64, n: i64) {
    b.acc = b.acc | ((v as! u64) << (b.n as! u64));
    b.n += n;
    while b.n >= 8 { es.zout.push((b.acc & 255) as! u8); b.acc = b.acc >> 8; b.n -= 8; }
}
fn bit_reverse(v: i64, n: i64) -> i64 {
    var r: i64 = 0;
    for i in n { r = (r << 1) | ((v >> i) & 1); }
    return r;
}
fn put_lit(es: Es&, b: Bits&, v: i64) {
    if v < 144 { put_bits(es, b, bit_reverse(0x30 + v, 8), 8); }
    else if v < 256 { put_bits(es, b, bit_reverse(0x190 + v - 144, 9), 9); }
    else if v < 280 { put_bits(es, b, bit_reverse(v - 256, 7), 7); }
    else { put_bits(es, b, bit_reverse(0xC0 + v - 280, 8), 8); }
}
fn put_match(es: Es&, b: Bits&, len: i64, dist: i64) {
    // length code
    if len == 258 { put_lit(es, b, 285); }
    else {
        var l = len - 3;
        var eb: i64 = 0;
        while l >= (8 << eb) { eb += 1; }
        if l < 8 { put_lit(es, b, 257 + l); }
        else { let code = 257 + eb * 4 + (l >> eb); put_lit(es, b, code); put_bits(es, b, l & ((1 << eb) - 1), eb); }
    }
    let d = dist - 1;
    var de: i64 = 0;
    while d >= (4 << de) { de += 1; }
    if d < 4 { put_bits(es, b, bit_reverse(d, 5), 5); }
    else { let code = de * 2 + (d >> de); put_bits(es, b, bit_reverse(code, 5), 5); put_bits(es, b, d & ((1 << de) - 1), de); }
}
// zlib stream of es.zin into es.zout.
fn zlib(es: Es&) {
    es.zout.clear();
    es.zout.push(0x78);
    es.zout.push(0x01);
    es.zhash.clear();
    for i in 65536 { es.zhash.push(-1); }
    var b = Bits {};
    put_bits(es, b, 1, 1);
    put_bits(es, b, 1, 2);
    let n = es.zin.len;
    var i: i64 = 0;
    while i < n {
        if i + 3 < n {
            let h = (((es.zin[i] as i64) * 2654435 + (es.zin[i + 1] as i64) * 40503 + (es.zin[i + 2] as i64) * 2971 + (es.zin[i + 3] as i64) * 131) >> 4) & 65535;
            let at = es.zhash[h];
            es.zhash[h] = i;
            if at >= 0 && i - at <= 32768 {
                var l: i64 = 0;
                let lim = min(258, n - i);
                while l < lim && es.zin[at + l] == es.zin[i + l] { l += 1; }
                if l >= 4 {
                    put_match(es, b, l, i - at);
                    i += l;
                    continue;
                }
            }
        }
        put_lit(es, b, es.zin[i] as i64);
        i += 1;
    }
    put_lit(es, b, 256);
    if b.n > 0 { put_bits(es, b, 0, 8 - b.n); }
    var s1: i64 = 1;
    var s2: i64 = 0;
    var k: i64 = 0;
    while k < n {
        let e = min(n, k + 3800);
        while k < e { s1 += es.zin[k] as i64; s2 += s1; k += 1; }
        s1 = s1 % 65521;
        s2 = s2 % 65521;
    }
    put32(es, s2 * 65536 + s1);
}
fn put32(es: Es&, v: i64) { for i in 4 { es.zout.push(((v >> (24 - i * 8)) & 255) as! u8); } }
fn crc_of(b: const u8[:]) -> i64 {
    var table: i64[256] = [0; 256];
    for i in 256 {
        var c = i;
        for k in 8 { if (c & 1) != 0 { c = 0xEDB88320 ^ (c >> 1); } else { c = c >> 1; } }
        table[i] = c;
    }
    var c: i64 = 0xFFFFFFFF;
    for x in b { c = table[(c ^ (x as i64)) & 255] ^ (c >> 8); }
    return c ^ 0xFFFFFFFF;
}
fn png_chunk(out_: u8[>..]&, tag: const u8[:], body: const u8[:]) {
    for i in 4 { out_.push(((body.len >> (24 - i * 8)) & 255) as! u8); }
    let at = out_.len;
    out_.append(tag);
    out_.append(body);
    let c = crc_of(out_[at..]);
    for i in 4 { out_.push(((c >> (24 - i * 8)) & 255) as! u8); }
}
fn png_bytes(es: Es&, out_: u8[>..]&) {
    es.zin.clear();
    for y in es.ph {
        es.zin.push(0);
        let at = y * es.pw * 3;
        if es.fa.len == 0 { for x in es.pw * 3 { es.zin.push(es.fb[at + x]); } continue; }
        for x in es.pw { for k in 3 { es.zin.push(es.fb[at + x * 3 + k]); } es.zin.push(es.fa[y * es.pw + x]); }
    }
    zlib(es);
    let sig: u8[8] = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A];
    out_.append(sig[..]);
    var head: u8[>..] = [];
    for i in 4 { head.push(((es.pw >> (24 - i * 8)) & 255) as! u8); }
    for i in 4 { head.push(((es.ph >> (24 - i * 8)) & 255) as! u8); }
    head.push(8);
    if es.fa.len > 0 { head.push(6); } else { head.push(2); }
    head.push(0); head.push(0); head.push(0);
    png_chunk(out_, "IHDR", head[..]);
    png_chunk(out_, "IDAT", es.zout[..]);
    png_chunk(out_, "IEND", "");
}
fn out_base64(es: Es&, b: const u8[:]) {
    let abc = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    var i: i64 = 0;
    while i < b.len {
        var v = (b[i] as i64) << 16;
        if i + 1 < b.len { v = v | ((b[i + 1] as i64) << 8); }
        if i + 2 < b.len { v = v | (b[i + 2] as i64); }
        es.out.push(abc[(v >> 18) & 63]);
        es.out.push(abc[(v >> 12) & 63]);
        if i + 1 < b.len { es.out.push(abc[(v >> 6) & 63]); } else { es.out.push('='); }
        if i + 2 < b.len { es.out.push(abc[v & 63]); } else { es.out.push('='); }
        i += 3;
    }
}
recursive fn cdp_screenshot(es: Es&, id: i64, p: Val) {
    layout_update(es);
    let fmt = param_str(es, p, "format");
    let jpeg = fmt >= 0 && str_eq_ascii(es, fmt, "jpeg");
    let webp = fmt >= 0 && str_eq_ascii(es, fmt, "webp");
    var x = es.doc_sx;
    var y = es.doc_sy;
    var w = es.vw;
    var h = es.vh;
    var s = es.dpr;
    let c = param(es, p, "clip");
    if c.k == VK_OBJ {
        x = param_num(es, c, "x", 0.0);
        y = param_num(es, c, "y", 0.0);
        w = param_num(es, c, "width", w);
        h = param_num(es, c, "height", h);
        s = s * param_num(es, c, "scale", 1.0);
    }
    let pw = r0(w * s);
    let ph = r0(h * s);
    if pw < 1.0 || ph < 1.0 || pw * ph > 200000000.0 { reply_error(es, id, "Unable to capture screenshot"); return; }
    es.fa.clear();
    es.under = 255;
    if es.clear_back && !jpeg {
        // what differs between a black and a white canvas is transparent
        es.under = 0;
        paint(es, x, y, s, pw as! i64, ph as! i64);
        es.itmp.clear();
        for v in es.fb { es.itmp.push(v); }
        es.under = 255;
        paint(es, x, y, s, pw as! i64, ph as! i64);
        for i in es.pw * es.ph {
            let a = max(0, min(255, 255 - (es.fb[i * 3 + 1] as i64) + (es.itmp[i * 3 + 1] as i64)));
            es.fa.push(a as! u8);
            for k in 3 {
                var v: i64 = 0;
                if a > 0 { v = min(255, (es.itmp[i * 3 + k] as i64) * 255 / a); }
                es.fb[i * 3 + k] = v as! u8;
            }
        }
        es.itmp.clear();
    } else { paint(es, x, y, s, pw as! i64, ph as! i64); }
    var bytes: u8[>..] = [];
    if jpeg { jpeg_encode(es, param_num(es, p, "quality", 80.0) as! i64); bytes.append(es.zout[..]); }
    else if webp { webp_encode(es, es.fa.len > 0); bytes.append(es.zout[..]); }
    else { png_bytes(es, bytes); }
    reply_open(es, id);
    out(es, "{\"data\":\"");
    out_base64(es, bytes[..]);
    out(es, "\"}");
    reply_close(es);
    es.fb.clear();
    es.fa.clear();
    es.zin.clear();
    es.zout.clear();
}
