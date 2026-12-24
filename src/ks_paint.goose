// Painting: the display list into an RGB framebuffer, and PNG.
import ks_place;
import ks_vertical;
import os;
import ks_image;
import ks_png;
import ks_deflate;
import ks_vp8enc;
import ks_draw;
import ks_border;
import ks_shapes;
import ks_gaps;
import ks_math;
import binary;

// A rectangle with corners: across radii (tl...), down ones where they differ
// (tlv...), and curvatures (1 round, 0 bevelled, -1 scooped).
struct Shape {
    x0: f64, y0: f64, x1: f64, y1: f64, tl: f64 = 0.0, tr: f64 = 0.0, br: f64 = 0.0, bl: f64 = 0.0,
    tlv: f64 = -1.0, trv: f64 = -1.0, brv: f64 = -1.0, blv: f64 = -1.0,
    tlk: f64 = 1.0, trk: f64 = 1.0, brk: f64 = 1.0, blk: f64 = 1.0,
    // Distance from the clipping edges to each arc's local origin.
    tl_dx: f64 = 0.0, tl_dy: f64 = 0.0, tr_dx: f64 = 0.0, tr_dy: f64 = 0.0,
    br_dx: f64 = 0.0, br_dy: f64 = 0.0, bl_dx: f64 = 0.0, bl_dy: f64 = 0.0,
}

// ------------------------------------------------------------------ glyphs
// Outline of glyph g as line segments in font units, through the transform
// (a b c d e f), appended to es.segs.
// How far a part of a glyph made of others moves at the face's weight.
fn part_moved(es: Es&, face: i64, g: i64, part: i64) -> f64, f64 {
    let n = glyph_points(es, face, g);
    if part >= n || !glyph_vary(es, face, g, n, 0) { return 0.0, 0.0; }
    return es.gv_x[part], es.gv_y[part];
}
recursive fn glyph_outline(es: Es&, face: i64, g: i64, a: f64, b: f64, c: f64, d: f64, e: f64, f: f64, depth: i64) {
    let fc = es.faces[face];
    if g >= fc.nglyphs || depth > 5 { return; }
    if fc.cff > 0 { cff_outline(es, face, g, a, b, c, d, e, f); return; }
    if fc.glyf == 0 { return; }
    var o0: i64 = 0;
    var o1: i64 = 0;
    if fc.long_loca { o0 = fu32(es, fc.loca + g * 4); o1 = fu32(es, fc.loca + g * 4 + 4); }
    else { o0 = fu16(es, fc.loca + g * 2) * 2; o1 = fu16(es, fc.loca + g * 2 + 2) * 2; }
    if o1 <= o0 { return; }
    let at = fc.glyf + o0;
    let nc = fi16(es, at);
    var p = at + 10;
    if nc < 0 {
        var part: i64 = 0;
        loop {
            let fl = fu16(es, p);
            let sub = fu16(es, p + 2);
            p += 4;
            var dx = 0.0;
            var dy = 0.0;
            if (fl & 1) != 0 { dx = fi16(es, p) as f64; dy = fi16(es, p + 2) as f64; p += 4; }
            else { dx = fi8(es, p) as f64; dy = fi8(es, p + 1) as f64; p += 2; }
            if (fl & 2) == 0 { dx = 0.0; dy = 0.0; }
            if (fl & 2) != 0 && fc.at_axes >= 0 {
                let vx, vy = part_moved(es, face, g, part);
                dx += vx;
                dy += vy;
            }
            part += 1;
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
    if fc.at_axes >= 0 && glyph_vary(es, face, g, np, ends) { for i in np { let vx = es.gv_x[i]; let vy = es.gv_y[i]; es.gl_x[i] += vx; es.gl_y[i] += vy; } }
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
// Makes the shapes in es.segs, each a run of lines that meet, heavier.
fn segs_bolder(es: Es&, by: f64) {
    let n = es.segs.len / 4;
    var turn = 0.0;
    for i in n { turn += es.segs[i * 4] * es.segs[i * 4 + 3] - es.segs[i * 4 + 2] * es.segs[i * 4 + 1]; }
    var half = by / 2.0;
    if turn > 0.0 { half = -half; }
    var out: f64[>..] = [];
    var s: i64 = 0;
    while s < n {
        var e = s;
        while e + 1 < n && es.segs[e * 4 + 2] == es.segs[e * 4 + 4] && es.segs[e * 4 + 3] == es.segs[e * 4 + 5] { e += 1; }
        let m = e - s + 1;
        out.clear();
        for k in m {
            let i = s + k;
            let h = s + (k + m - 1) % m;
            let ax = es.segs[h * 4 + 2] - es.segs[h * 4]; let ay = es.segs[h * 4 + 3] - es.segs[h * 4 + 1];
            let bx = es.segs[i * 4 + 2] - es.segs[i * 4]; let by = es.segs[i * 4 + 3] - es.segs[i * 4 + 1];
            let al = max(0.0001, sqrt(ax * ax + ay * ay)); let bl = max(0.0001, sqrt(bx * bx + by * by));
            // out along what both sides face
            var nx = -(ay / al + by / bl); var ny = ax / al + bx / bl;
            let q = nx * nx + ny * ny;
            if q > 0.1 { nx = nx * 2.0 / q; ny = ny * 2.0 / q; }
            out.push(es.segs[i * 4] + nx * half);
            out.push(es.segs[i * 4 + 1] + ny * half);
        }
        for k in m {
            let i = s + k;
            let z = (k + 1) % m;
            es.segs[i * 4] = out[k * 2]; es.segs[i * 4 + 1] = out[k * 2 + 1];
            es.segs[i * 4 + 2] = out[z * 2]; es.segs[i * 4 + 3] = out[z * 2 + 1];
        }
        s = e + 1;
    }
}
// A solid cell that is exactly one em tall should cover exactly that
// many pixel rows at an integral size. Align both edges with the rounded
// baseline metrics. Do not shift outlines with curves or interior detail.
fn solid_em_cell(es: const Es&, left: f64, bottom: f64, right: f64, top: f64) -> bool {
    if es.segs.len > 20 || es.segs.len < 16 || left == right { return false; }
    var edges: i64 = 0;
    var i: i64 = 0;
    while i < es.segs.len {
        let x = es.segs[i]; let y = es.segs[i + 1];
        let u = es.segs[i + 2]; let v = es.segs[i + 3];
        i += 4;
        if x == u && y == v { continue; }
        if (x != left && x != right) || (y != bottom && y != top) { return false; }
        if x == u { edges = edges | (if x == left { 1 } else { 2 }); }
        else if y == v { edges = edges | (if y == bottom { 4 } else { 8 }); }
        else { return false; }
    }
    return edges == 15;
}

fn glyph_image(es: Es&, face: i64, g: i64, size: f64, sub: i64) -> i64 {
    let key = (((face * 65536 + g) * 4 + sub) << 20) | ((size * 16.0) as! i64);
    let hit = es.gcache.get(key);
    if hit { return hit; }
    es.segs.clear();
    glyph_outline(es, face, g, 1.0, 0.0, if es.faces[face].slant { 0.25 } else { 0.0 }, 1.0, 0.0, 0.0, 0);
    if es.faces[face].bold { segs_bolder(es, es.faces[face].upem / 28.0); }
    let id = es.gimgs.len;
    es.gcache.insert(key, id);
    if es.segs.len == 0 { es.gimgs.push(GImg { at: 0, w: 0, h: 0, left: 0, top: 0 }); return id; }
    let k = size / es.faces[face].upem;
    let sx = (sub as f64) / 4.0;
    var x0 = 1.0e9; var y0 = 1.0e9; var x1 = -1.0e9; var y1 = -1.0e9;
    var i: i64 = 0;
    while i < es.segs.len { x0 = min(x0, es.segs[i]); x1 = max(x1, es.segs[i]); y0 = min(y0, es.segs[i + 1]); y1 = max(y1, es.segs[i + 1]); i += 2; }
    let left = floor(x0 * k + sx) as! i64;
    var sy = 0.0;
    if size == floor(size) && y1 - y0 == es.faces[face].upem && solid_em_cell(es, x0, y0, x1, y1) {
        sy = r0(y1 * k) - y1 * k;
    }
    let top = ceil_f(y1 * k + sy) as! i64;
    let w = (ceil_f(x1 * k + sx) as! i64) - left + 3;
    let h = top - (floor(y0 * k + sy) as! i64) + 1;
    if w > 4000 || h > 4000 { es.gimgs.push(GImg { at: 0, w: 0, h: 0, left: 0, top: 0 }); return id; }
    es.acc.clear();
    for j in w * h { es.acc.push(0.0); }
    i = 0;
    while i < es.segs.len {
        acc_line(es, w, h, es.segs[i] * k + sx - (left as f64), (top as f64) - sy - es.segs[i + 1] * k, es.segs[i + 2] * k + sx - (left as f64), (top as f64) - sy - es.segs[i + 3] * k);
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
fn blend(es: Es&, x: i64, y: i64, color: i64, a0: f64) {
    if a0 <= 0.0 { return; }
    if !es.in_layer { es.fb_clean_bg = -1; }
    var a = a0;
    if es.cm_on {
        if x < es.cm_x0 || x >= es.cm_x1 || y < es.cm_y0 || y >= es.cm_y1 { return; }
        let m = es.cmask[(y - es.cm_y0) * (es.cm_x1 - es.cm_x0) + (x - es.cm_x0)] as f64;
        if m == 0.0 { return; }
        a = a * m / 255.0;
    }
    let at = (y * es.pw + x) * 3;
    if es.in_layer {
        // over a layer that may be transparent here
        let k = y * es.pw + x;
        if a >= 1.0 || es.la[es.la_at + k] == 0 {
            es.fb[es.fb_at + at] = ((color >> 24) & 255) as! u8;
            es.fb[es.fb_at + at + 1] = ((color >> 16) & 255) as! u8;
            es.fb[es.fb_at + at + 2] = ((color >> 8) & 255) as! u8;
            es.la[es.la_at + k] = (min(a, 1.0) * 255.0 + 0.5) as! u8;
            return;
        }
        let under = (es.la[es.la_at + k] as f64) / 255.0;
        let o = a + under * (1.0 - a);
        for s in 3 {
            let c = ((color >> (24 - s * 8)) & 255) as f64;
            let v = es.fb[es.fb_at + at + s] as f64;
            es.fb[es.fb_at + at + s] = ((c * a + v * under * (1.0 - a)) / o + 0.5) as! u8;
        }
        es.la[es.la_at + k] = (o * 255.0 + 0.5) as! u8;
        return;
    }
    let r = es.fb[es.fb_at + at] as f64;
    let g = es.fb[es.fb_at + at + 1] as f64;
    let b = es.fb[es.fb_at + at + 2] as f64;
    es.fb[es.fb_at + at] = (r + (((color >> 24) & 255) as f64 - r) * a + 0.5) as! u8;
    es.fb[es.fb_at + at + 1] = (g + (((color >> 16) & 255) as f64 - g) * a + 0.5) as! u8;
    es.fb[es.fb_at + at + 2] = (b + (((color >> 8) & 255) as f64 - b) * a + 0.5) as! u8;
}
fn set_clip_rect(es: Es&, c: i64) -> i64, i64 {
    es.clip_now = c;
    var q = es.clips[max(c, 0)];
    var rb: i64 = -1;
    if es.clip_base >= 0 {
        // what clips the whole picture does so once it has been through its filter
        rb = es.clips[es.clip_base].r;
        q.x0 = -1.0e9; q.y0 = -1.0e9; q.x1 = 1.0e9; q.y1 = 1.0e9;
        var k = max(c, 0);
        while k >= 0 && k != es.clip_base {
            let o = es.clips[k].own;
            q.x0 = max(q.x0, o.x); q.y0 = max(q.y0, o.y); q.x1 = min(q.x1, o.x + o.w); q.y1 = min(q.y1, o.y + o.h);
            k = es.clips[k].in_;
        }
        if q.r == rb { q.r = -1; }
    }
    es.cx0 = max(0.0, min(dev_x(es, q.x0), es.pw as f64) + 0.5) as! i64;
    es.cy0 = max(0.0, min(dev_y(es, q.y0), es.ph as f64) + 0.5) as! i64;
    es.cx1 = max(0.0, min(dev_x(es, q.x1), es.pw as f64) + 0.5) as! i64;
    es.cy1 = max(0.0, min(dev_y(es, q.y1), es.ph as f64) + 0.5) as! i64;
    es.cx1 = min(es.cx1, es.pw);
    es.cy1 = min(es.cy1, es.ph);
    if es.frame_item_clip && !es.in_layer {
        es.cx0 = max(es.cx0, es.frame_clip.x);
        es.cy0 = max(es.cy0, es.frame_clip.y);
        es.cx1 = min(es.cx1, es.frame_clip.end);
        es.cy1 = min(es.cy1, es.frame_clip.bottom);
    }
    es.cm_on = q.r >= 0;
    return q.r, rb;
}
fn set_clip(es: Es&, c: i64) {
    let qr, rb = set_clip_rect(es, c);
    if !es.cm_on { return; }
    if es.cm_for == qr && es.cm_rb == rb && es.cm_px == es.p_x && es.cm_py == es.p_y &&
       es.cm_ps == es.p_s && es.cm_pw == es.pw && es.cm_ph == es.ph { return; }
    var bx0: i64 = 0; var by0: i64 = 0; var bx1 = es.pw; var by1 = es.ph;
    var convex = true;
    var r = qr;
    while r >= 0 && r != rb {
        let o = es.clips[r];
        let i = overflow_contour(es, o);
        bx0 = max(bx0, floor(i.x0 - 1.0) as! i64);
        by0 = max(by0, floor(i.y0 - 1.0) as! i64);
        bx1 = min(bx1, (ceil_f(i.x1) as! i64) + 1);
        by1 = min(by1, (ceil_f(i.y1) as! i64) + 1);
        if !(i.tl_dx >= 0.0 && i.tr_dx >= 0.0 && i.br_dx >= 0.0 && i.bl_dx >= 0.0 &&
             i.tlk >= 0.0 && i.trk >= 0.0 && i.brk >= 0.0 && i.blk >= 0.0) { convex = false; }
        r = o.up;
    }
    es.cm_for = qr; es.cm_rb = rb; es.cm_convex = convex;
    es.cm_px = es.p_x; es.cm_py = es.p_y; es.cm_ps = es.p_s; es.cm_pw = es.pw; es.cm_ph = es.ph;
    es.cm_x0 = bx0; es.cm_y0 = by0; es.cm_x1 = bx1; es.cm_y1 = by1;
    es.cmask.clear();
    if bx1 <= bx0 || by1 <= by0 { return; }
    let bw = bx1 - bx0;
    let bh = by1 - by0;
    es.cmask.resize(bw * bh, 255);
    r = qr;
    while r >= 0 && r != rb {
        let o = es.clips[r];
        let clipped = es.boxes[o.box];
        var use_path = false; var odd = false;
        if lb_sl_n(es, clipped) > 1 || o.unclipped_from < 1.0e9 {
            let m = clip_margins(es, o.box);
            let open_y = visible_axis(es, o.box, X_OVERFLOW_Y);
            let saved = es.pm; let from = path_start(es);
            if o.unclipped_from < 1.0e9 {
                let end = es.p_x + (es.pw as f64) / es.p_s;
                if o.unclipped_from < end { path_rect(es, o.unclipped_from, es.p_y, end - o.unclipped_from, (es.ph as f64) / es.p_s); }
                if lb_sl_n(es, clipped) <= 1 {
                    let own = es.clips[clipped.iclip].own;
                    path_rect(es, own.x, es.p_y, own.w, (es.ph as f64) / es.p_s);
                }
            }
            for j in lb_sl(es, clipped)..lb_sl(es, clipped) + lb_sl_n(es, clipped) {
                let piece = fragment_clip(es, o.box, j, m[..]);
                path_rect(es, piece.x, if open_y { es.p_y } else { piece.y },
                    piece.w, if open_y { (es.ph as f64) / es.p_s } else { piece.h });
            }
            cv_flatten(es, from, es.cv_num.len - from, true);
            es.cv_num.resize(from); es.pm = saved;
            use_path = true;
        } else if sv(es, clipped.st, X_BORDER_SHAPE).k == CV_STR {
            let paths = border_paths(es, o.box, own_rect(es, o.box));
            if paths.vector {
                odd = border_segments(es, clipped.st, paths, paths.count - 1, false, false);
                use_path = true;
            }
        }
        if use_path {
            es.cm_convex = false;
            let base = es.cv_cov.len;
            cv_cover(es, bx0 as f64, by0 as f64, bw, bh, odd, false);
            for at in bw * bh {
                let a = es.cmask[at] as f64;
                es.cmask[at] = (a * es.cv_cov[base + at] + 0.5) as! u8;
            }
            es.cv_cov.resize(base);
            r = o.up;
            continue;
        }
        let i = overflow_contour(es, o);
        let cm = es.cmask[0..bw * bh];
        let fast = i.tl_dx >= 0.0 && i.tr_dx >= 0.0 && i.br_dx >= 0.0 && i.bl_dx >= 0.0;
        let lv = down_of(i.tl, i.tlv); let rv = down_of(i.tr, i.trv);
        let bv = down_of(i.br, i.brv); let kv = down_of(i.bl, i.blv);
        for py in by0..by1 {
            let fy = (py as f64) + 0.5;
            let row = (py - by0) * bw;
            if fast && fy >= i.y0 && fy < i.y1 {
                var lc = i.x0;
                if i.tl > 0.0 && fy < i.y0 + lv { lc = max(lc, i.x0 + i.tl); }
                if i.bl > 0.0 && fy > i.y1 - kv { lc = max(lc, i.x0 + i.bl); }
                var rc = i.x1;
                if i.tr > 0.0 && fy < i.y0 + rv { rc = min(rc, i.x1 - i.tr); }
                if i.br > 0.0 && fy > i.y1 - bv { rc = min(rc, i.x1 - i.br); }
                let ix0 = max(bx0, (floor(lc) as! i64) + 1);
                let ix1 = min(bx1, floor(rc) as! i64);
                if ix0 < ix1 {
                    for px in bx0..ix0 {
                        let at = row + px - bx0;
                        let m = cm[at];
                        if m == 0 { continue; }
                        let cov = shape_cov(i, (px as f64) + 0.5, fy);
                        if cov < 1.0 { cm[at] = ((m as f64) * cov + 0.5) as! u8; }
                    }
                    for px in ix1..bx1 {
                        let at = row + px - bx0;
                        let m = cm[at];
                        if m == 0 { continue; }
                        let cov = shape_cov(i, (px as f64) + 0.5, fy);
                        if cov < 1.0 { cm[at] = ((m as f64) * cov + 0.5) as! u8; }
                    }
                    continue;
                }
            }
            for px in bx0..bx1 {
                let at = row + px - bx0;
                let m = cm[at];
                if m == 0 { continue; }
                let cov = shape_cov(i, (px as f64) + 0.5, fy);
                if cov < 1.0 { cm[at] = ((m as f64) * cov + 0.5) as! u8; }
            }
        }
        r = o.up;
    }
}
// How much of the pixel at (dx, dy) past the middle of a corner with radii rx
// and ry is inside it.
fn corner_control(k: f64) -> f64 {
    let half = m_pow(0.5, 1.0 / m_pow(2.0, abs_f(k)));
    return (if k > 0.0 { half } else { 1.0-half }) / (sqrt(2.0)-1.0) - 1.0/sqrt(2.0);
}
fn corner_cov(dx: f64, dy: f64, w: f64, h: f64, k: f64, ix: f64, iy: f64) -> f64 {
    // A scoop curves around the original corner. Insetting the box
    // increases its radius, then clips it against the new edges.
    var rx = w; var ry = h;
    if k < 1.0 {
        rx += ix; ry += iy;
        // Past the end of the arc, the two edge extensions meet.
        if rx <= 0.0 || ry <= 0.0 { return if dx > 0.0 && dy > 0.0 { 0.0 } else { 1.0 }; }
        // A shallow concave spread continues along its tangent from the
        // arc endpoint to the outside edge. Approximate the aspect ratio
        // with that of the offset arc.
        if k < 0.0 && k > -1.0 && (dx > rx || dy > ry) {
            let c = corner_control(k);
            var slope = c*rx / ((1.0-c)*ry);
            var distance = dx + (dy-ry)*slope;
            if dx > rx {
                slope = c*ry / ((1.0-c)*rx);
                distance = dy + (dx-rx)*slope;
            }
            return max(0.0, min(1.0, 0.5 - distance/sqrt(1.0+slope*slope)));
        }
        if dx <= 0.0 || dy <= 0.0 { return 1.0; }
    }
    if k == 1.0 {
        if rx == ry { return corner(dx, dy, rx); }
        let u = dx / rx; let v = dy / ry;
        let gx = 2.0 * u / rx; let gy = 2.0 * v / ry;
        let g = sqrt(gx * gx + gy * gy);
        if g <= 0.0 { return 1.0; }
        return max(0.0, min(1.0, 0.5 - (u * u + v * v - 1.0) / g));
    }
    if k >= 8.0 { return 1.0; }
    if k == 0.0 {
        let span = sqrt(rx * rx + ry * ry);
        if span <= 0.0 { return 1.0; }
        return max(0.0, min(1.0, 0.5 + (rx * ry - dx * ry - dy * rx) / span));
    }
    var u = dx / rx; var v = dy / ry;
    if k <= -8.0 { if u > 0.0 && v > 0.0 { return 0.0; } return 1.0; }
    if k < 0.0 { u = 1.0 - u; v = 1.0 - v; if u <= 0.0 || v <= 0.0 { u = max(u, 0.0); v = max(v, 0.0); } }
    let n = m_pow(2.0, abs_f(k));
    let gx = n * m_pow(u, n - 1.0) / rx; let gy = n * m_pow(v, n - 1.0) / ry;
    let g = sqrt(gx * gx + gy * gy);
    let f = m_pow(u, n) + m_pow(v, n) - 1.0;
    if k < 0.0 {
        if g <= 0.0 { return 0.0; }
        return max(0.0, min(1.0, 0.5 + f / g));
    }
    if g <= 0.0 { return 1.0; }
    return max(0.0, min(1.0, 0.5 - f / g));
}
fn is_round(s: const Shape&) -> bool { return s.tl > 0.0 || s.tr > 0.0 || s.br > 0.0 || s.bl > 0.0; }
// The vertical radius of a corner with this horizontal and vertical one.
fn down_of(h: f64, v: f64) -> f64 { if v < 0.0 { return h; } return v; }
// Project the endpoints of a corner along its normals. A quarter
// ellipse has axis-aligned normals, a bevel has a single normal, and
// a scoop or notch moves in the opposite direction to a round corner.
// The result is the bounding extent plus the offset of the arc origin.
fn offset_corner(x: f64, y: f64, k: f64, d: f64, e: f64) -> f64, f64, f64, f64 {
    if x <= 0.0 || y <= 0.0 { return 0.0, 0.0, 0.0, 0.0; }
    if k >= 1.0 {
        if x <= d || y <= e { return 0.0, 0.0, 0.0, 0.0; }
        return x-d, y-e, 0.0, 0.0;
    }
    let dif = max(-y, min(x, d-e));
    if k <= 0.0 && (dif == x || dif == -y) { return 0.0, 0.0, 0.0, 0.0; }
    if k <= -1.0 { return x+e-d, y+d-e, d, e; }

    // The diagonal of the unit superellipse fixes the tangent angle
    // between a scoop and a round corner. Adjust it for unequal insets.
    let c = if k == 0.0 { 0.5 } else { corner_control(k) };
    var a = c;
    if dif != 0.0 {
        let norm = sqrt(max(0.0, x*x + y*y - dif*dif));
        let nx = y*norm + x*dif; let ny = x*norm - y*dif;
        let f = y*ny / (y*ny + x*nx);
        a = if k < 0.0 { 2.0*c*f } else { 1.0-2.0*(1.0-c)*(1.0-f) };
    }
    let b = 2.0*c - a;
    let ax = (1.0-a)*y; let ay = a*x;
    let bx = b*y; let by = (1.0-b)*x;
    let an = sqrt(ax*ax + ay*ay); let bn = sqrt(bx*bx + by*by);
    var w = x-d + e*ax/an; var h = y-e + d*by/bn;
    var dx = d*(1.0-bx/bn); var dy = e*(1.0-ay/an);
    // A convex spread meets the extended sides at a miter. For a bevel
    // the same line also intersects the inside edges of the border.
    if k == 0.0 || (e < 0.0 && k > 0.0) { w = x-d + e*ax/(an+ay); dy = 0.0; }
    if k == 0.0 || (d < 0.0 && k > 0.0) { h = y-e + d*by/(bn+bx); dx = 0.0; }
    if w <= 0.0 || h <= 0.0 { return 0.0, 0.0, 0.0, 0.0; }
    return w, h, dx, dy;
}
fn shape_inset(s: const Shape&, whole: f64, t: f64, r: f64, b: f64, l: f64) -> Shape {
    let _w = whole;
    var o = s;
    o.x0 += l; o.y0 += t; o.x1 -= r; o.y1 -= b;
    if !is_round(s) { return o; }
    o.tl, o.tlv, o.tl_dx, o.tl_dy = offset_corner(s.tl, down_of(s.tl, s.tlv), s.tlk, l, t);
    o.tr, o.trv, o.tr_dx, o.tr_dy = offset_corner(s.tr, down_of(s.tr, s.trv), s.trk, r, t);
    o.br, o.brv, o.br_dx, o.br_dy = offset_corner(s.br, down_of(s.br, s.brv), s.brk, r, b);
    o.bl, o.blv, o.bl_dx, o.bl_dy = offset_corner(s.bl, down_of(s.bl, s.blv), s.blk, l, b);
    return o;
}
fn spread_corner(x: f64, y: f64, k: f64, d: f64, w: f64, h: f64) -> f64, f64, f64, f64 {
    let cover = 2.0 * min(x / w, y / h);
    let rx = outset_r(x, cover, d);
    let ry = outset_r(y, cover, d);
    if k >= 1.0 { return rx, ry, 0.0, 0.0; }
    return offset_corner(x, y, k, x-rx, y-ry);
}
fn shape_outset(s: const Shape&, d: f64) -> Shape {
    if d == 0.0 { return s; }
    if d < 0.0 { return shape_inset(s, 0.0, -d, -d, -d, -d); }
    let w = s.x1 - s.x0; let h = s.y1 - s.y0;
    var o = s;
    o.x0 -= d; o.y0 -= d; o.x1 += d; o.y1 += d;
    if !is_round(s) || w <= 0.0 || h <= 0.0 { return o; }
    o.tl, o.tlv, o.tl_dx, o.tl_dy = spread_corner(s.tl, down_of(s.tl, s.tlv), s.tlk, d, w, h);
    o.tr, o.trv, o.tr_dx, o.tr_dy = spread_corner(s.tr, down_of(s.tr, s.trv), s.trk, d, w, h);
    o.br, o.brv, o.br_dx, o.br_dy = spread_corner(s.br, down_of(s.br, s.brv), s.brk, d, w, h);
    o.bl, o.blv, o.bl_dx, o.bl_dy = spread_corner(s.bl, down_of(s.bl, s.blv), s.blk, d, w, h);
    return o;
}
fn outset_r(r: f64, cover: f64, d: f64) -> f64 {
    if r <= 0.0 { return 0.0; }
    if r > d || cover > 1.0 { return r + d; }
    let q = 1.0 - r / d;
    return r + d * (1.0 - q * q * q * (1.0 - cover * cover * cover));
}
fn corner(dx: f64, dy: f64, r: f64) -> f64 {
    let d = sqrt(dx * dx + dy * dy);
    return max(0.0, min(1.0, r - d + 0.5));
}
fn shape_cov(s: const Shape&, x: f64, y: f64) -> f64 {
    if x < s.x0 - 0.5 || y < s.y0 - 0.5 || x > s.x1 + 0.5 || y > s.y1 + 0.5 { return 0.0; }
    let lv = down_of(s.tl, s.tlv); let rv = down_of(s.tr, s.trv); let bv = down_of(s.br, s.brv); let kv = down_of(s.bl, s.blv);
    // Inside a thick border the corner cutouts can overlap. A pixel
    // must be inside every contour that reaches it.
    var coverage = 1.0;
    if s.tl > 0.0 && ((x < s.x0 + s.tl && y < s.y0 + lv) || (s.tl_dx < 0.0 && s.tlk > -1.0)) {
        coverage = min(coverage, corner_cov(s.x0 + s.tl - x, s.y0 + lv - y, s.tl, lv, s.tlk, s.tl_dx, s.tl_dy));
    }
    if s.tr > 0.0 && ((x > s.x1 - s.tr && y < s.y0 + rv) || (s.tr_dx < 0.0 && s.trk > -1.0)) {
        coverage = min(coverage, corner_cov(x - s.x1 + s.tr, s.y0 + rv - y, s.tr, rv, s.trk, s.tr_dx, s.tr_dy));
    }
    if s.br > 0.0 && ((x > s.x1 - s.br && y > s.y1 - bv) || (s.br_dx < 0.0 && s.brk > -1.0)) {
        coverage = min(coverage, corner_cov(x - s.x1 + s.br, y - s.y1 + bv, s.br, bv, s.brk, s.br_dx, s.br_dy));
    }
    if s.bl > 0.0 && ((x < s.x0 + s.bl && y > s.y1 - kv) || (s.bl_dx < 0.0 && s.blk > -1.0)) {
        coverage = min(coverage, corner_cov(s.x0 + s.bl - x, y - s.y1 + kv, s.bl, kv, s.blk, s.bl_dx, s.bl_dy));
    }
    // A subpixel sample just outside an edge can still partly cover
    // a curved corner. Use hard edges only on the straight sections.
    if coverage < 1.0 { return coverage; }
    if x < s.x0 || y < s.y0 || x >= s.x1 || y >= s.y1 { return 0.0; }
    return 1.0;
}
fn fill_span_alpha(es: Es&, y: i64, ix0: i64, ix1: i64, r: u8, g: u8, b: u8, a: f64) {
    let w = ix1 - ix0;
    if w <= 0 { return; }
    if !es.in_layer { es.fb_clean_bg = -1; }
    let row_k = y * es.pw + ix0;
    let dst = es.fb[es.fb_at + row_k * 3..es.fb_at + (row_k + w) * 3];
    let rf = r as f64; let gf = g as f64; let bf = b as f64;
    if es.in_layer {
        if !alpha_ready { alpha_init(); }
        let dla = es.la[es.la_at + row_k..es.la_at + row_k + w];
        let a8 = (a * 255.0 + 0.5) as! u8;
        let ia = 1.0 - a;
        let ra = rf * a; let ga = gf * a; let ba = bf * a;
        for x in w {
            let dp = x * 3;
            let da = dla[x] as i64;
            if da == 0 {
                dst[dp] = r; dst[dp + 1] = g; dst[dp + 2] = b;
                dla[x] = a8;
            } else {
                let u1 = alpha_unit[da] * ia;
                let o = a + u1;
                dst[dp] = fast_trunc((ra + (dst[dp] as f64) * u1) / o + 0.5) as! u8;
                dst[dp + 1] = fast_trunc((ga + (dst[dp + 1] as f64) * u1) / o + 0.5) as! u8;
                dst[dp + 2] = fast_trunc((ba + (dst[dp + 2] as f64) * u1) / o + 0.5) as! u8;
                dla[x] = fast_trunc(o * 255.0 + 0.5) as! u8;
            }
        }
        return;
    }
    let a16 = (a * 65536.0 + 0.5) as! i64;
    let ia16 = 65536 - a16;
    let ra16 = (r as i64) * a16 + 32768;
    let ga16 = (g as i64) * a16 + 32768;
    let ba16 = (b as i64) * a16 + 32768;
    for x in w {
        let dp = x * 3;
        dst[dp] = ((dst[dp] as i64) * ia16 + ra16 >> 16) as! u8;
        dst[dp + 1] = ((dst[dp + 1] as i64) * ia16 + ga16 >> 16) as! u8;
        dst[dp + 2] = ((dst[dp + 2] as i64) * ia16 + ba16 >> 16) as! u8;
    }
}
const OPAQUE_ALPHA_ROW: u8[4096] = [255; 4096];

fn fill_opaque_span(es: Es&, row_k: i64, w: i64, r: u8, g: u8, b: u8, color: i64) {
    if !es.in_layer { es.fb_clean_bg = -1; }
    let dst = es.fb[es.fb_at + row_k * 3..es.fb_at + (row_k + w) * 3];
    if w >= 16 {
        let cap = min(w, 4096);
        ensure_bg_stripe(es, color, cap);
        var off: i64 = 0;
        while off < w {
            let step = min(cap, w - off);
            dst[off * 3..(off + step) * 3].copy_from(es.bg_stripe[0..step * 3]);
            off += step;
        }
    } else {
        for x in w { dst[x * 3] = r; dst[x * 3 + 1] = g; dst[x * 3 + 2] = b; }
    }
    if es.in_layer {
        let dla = es.la[es.la_at + row_k..es.la_at + row_k + w];
        if w >= 16 {
            var off: i64 = 0;
            while off < w {
                let step = min(4096, w - off);
                dla[off..off + step].copy_from(OPAQUE_ALPHA_ROW[0..step]);
                off += step;
            }
        } else {
            for x in w { dla[x] = 255; }
        }
    }
}

inline fn cm_rect_opaque(es: const Es&, x0: i64, y0: i64, x1: i64, y1: i64) -> bool {
    if !es.cm_on { return true; }
    if !es.cm_convex || x0 < es.cm_x0 || x1 > es.cm_x1 || y0 < es.cm_y0 || y1 > es.cm_y1 { return false; }
    let cmw = es.cm_x1 - es.cm_x0;
    let ry0 = (y0 - es.cm_y0) * cmw;
    let ry1 = (y1 - 1 - es.cm_y0) * cmw;
    let rx0 = x0 - es.cm_x0;
    let rx1 = x1 - 1 - es.cm_x0;
    return es.cmask[ry0 + rx0] == 255 && es.cmask[ry0 + rx1] == 255 &&
           es.cmask[ry1 + rx0] == 255 && es.cmask[ry1 + rx1] == 255;
}

fn fill_span_cmask(es: Es&, y: i64, sx0: i64, sx1: i64, r: u8, g: u8, b: u8, color: i64, a: f64) {
    if sx1 <= sx0 { return; }
    let cmw = es.cm_x1 - es.cm_x0;
    let row = (y - es.cm_y0) * cmw;
    let cm = es.cmask[row..row + cmw];
    let pw = es.pw;
    let ypw = y * pw;
    let opaque = a >= 1.0;
    var x = sx0;
    while x < sx1 {
        var cx = x - es.cm_x0;
        let m = cm[cx];
        if m == 0 {
            x += 1;
            cx += 1;
            while x + 8 <= sx1 && pixel_pair(cm[cx..cx + 8], 0) == 0 { x += 8; cx += 8; }
            while x < sx1 && cm[cx] == 0 { x += 1; cx += 1; }
            continue;
        }
        if m == 255 {
            let run0 = x;
            x += 1;
            cx += 1;
            while x + 8 <= sx1 && pixel_pair(cm[cx..cx + 8], 0) == 0xFFFFFFFFFFFFFFFF { x += 8; cx += 8; }
            while x < sx1 && cm[cx] == 255 { x += 1; cx += 1; }
            if opaque { fill_opaque_span(es, ypw + run0, x - run0, r, g, b, color); }
            else { fill_span_alpha(es, y, run0, x, r, g, b, a); }
            continue;
        }
        blend(es, x, y, color, a);
        x += 1;
    }
}

fn fill_shape(es: Es&, s: const Shape&, color: i64, alpha: f64) {
    let a = ((color & 255) as f64) / 255.0 * alpha;
    if a <= 0.0 { return; }
    if !es.in_layer && !es.sh_on && es.fb_clean_bg >= 0 {
        if a >= 1.0 && color == es.fb_clean_bg { return; }
        es.fb_clean_bg = -1;
    }
    if es.sh_on {
        // Decoration geometry joins glyph coverage before the blur.
        // Clip the source to the mask, not the final compositing bounds.
        let x0 = max(es.sh_x, floor(s.x0) as! i64);
        let y0 = max(es.sh_y, floor(s.y0) as! i64);
        let x1 = min(es.sh_x + es.sh_w, ceil_f(s.x1) as! i64);
        let y1 = min(es.sh_y + es.sh_h, ceil_f(s.y1) as! i64);
        let square = !is_round(s);
        for y in y0..y1 { for x in x0..x1 {
            let at = (y - es.sh_y) * es.sh_w + x - es.sh_x;
            let cov = if square { a } else { a * shape_cov(s, (x as f64) + 0.5, (y as f64) + 0.5) };
            es.sh_buf[at] = max(es.sh_buf[at], cov);
        } }
        return;
    }
    var x0 = max(es.cx0, floor(s.x0) as! i64);
    var y0 = max(es.cy0, floor(s.y0) as! i64);
    var x1 = min(es.cx1, ceil_f(s.x1) as! i64);
    var y1 = min(es.cy1, ceil_f(s.y1) as! i64);
    if es.cm_on {
        x0 = max(x0, es.cm_x0); y0 = max(y0, es.cm_y0);
        x1 = min(x1, es.cm_x1); y1 = min(y1, es.cm_y1);
    }
    if x1 <= x0 || y1 <= y0 { return; }
    let square = !is_round(s);
    let cm_op = cm_rect_opaque(es, x0, y0, x1, y1);
    let r = ((color >> 24) & 255) as! u8;
    let g = ((color >> 16) & 255) as! u8;
    let b = ((color >> 8) & 255) as! u8;
    let pw = es.pw;
    if cm_op {
        if square {
            if a >= 1.0 {
                let w = x1 - x0;
                if w >= 16 { ensure_bg_stripe(es, color, min(w, 4096)); }
                for y in y0..y1 { fill_opaque_span(es, y * pw + x0, w, r, g, b, color); }
            } else {
                for y in y0..y1 { fill_span_alpha(es, y, x0, x1, r, g, b, a); }
            }
            return;
        }
        if s.tl_dx >= 0.0 && s.tr_dx >= 0.0 && s.br_dx >= 0.0 && s.bl_dx >= 0.0 {
            let lv = down_of(s.tl, s.tlv); let rv = down_of(s.tr, s.trv);
            let bv = down_of(s.br, s.brv); let kv = down_of(s.bl, s.blv);
            if a >= 1.0 && x1 - x0 >= 16 { ensure_bg_stripe(es, color, min(x1 - x0, 4096)); }
            for y in y0..y1 {
                let py = (y as f64) + 0.5;
                if py < s.y0 || py >= s.y1 {
                    for x in x0..x1 { blend(es, x, y, color, a * shape_cov(s, (x as f64) + 0.5, py)); }
                    continue;
                }
                var lc = s.x0;
                if s.tl > 0.0 && py < s.y0 + lv { lc = max(lc, s.x0 + s.tl); }
                if s.bl > 0.0 && py > s.y1 - kv { lc = max(lc, s.x0 + s.bl); }
                var rc = s.x1;
                if s.tr > 0.0 && py < s.y0 + rv { rc = min(rc, s.x1 - s.tr); }
                if s.br > 0.0 && py > s.y1 - bv { rc = min(rc, s.x1 - s.br); }
                let ix0 = max(x0, (floor(lc) as! i64) + 1);
                let ix1 = min(x1, floor(rc) as! i64);
                if ix0 < ix1 {
                    for x in x0..ix0 { blend(es, x, y, color, a * shape_cov(s, (x as f64) + 0.5, py)); }
                    if a >= 1.0 {
                        fill_opaque_span(es, y * pw + ix0, ix1 - ix0, r, g, b, color);
                    } else {
                        fill_span_alpha(es, y, ix0, ix1, r, g, b, a);
                    }
                    for x in ix1..x1 { blend(es, x, y, color, a * shape_cov(s, (x as f64) + 0.5, py)); }
                } else {
                    for x in x0..x1 { blend(es, x, y, color, a * shape_cov(s, (x as f64) + 0.5, py)); }
                }
            }
            return;
        }
    } else if square {
        if a >= 1.0 && x1 - x0 >= 16 { ensure_bg_stripe(es, color, min(x1 - x0, 4096)); }
        for y in y0..y1 { fill_span_cmask(es, y, x0, x1, r, g, b, color, a); }
        return;
    } else if s.tl_dx >= 0.0 && s.tr_dx >= 0.0 && s.br_dx >= 0.0 && s.bl_dx >= 0.0 {
        let lv = down_of(s.tl, s.tlv); let rv = down_of(s.tr, s.trv);
        let bv = down_of(s.br, s.brv); let kv = down_of(s.bl, s.blv);
        if a >= 1.0 && x1 - x0 >= 16 { ensure_bg_stripe(es, color, min(x1 - x0, 4096)); }
        for y in y0..y1 {
            let py = (y as f64) + 0.5;
            if py < s.y0 || py >= s.y1 {
                for x in x0..x1 { blend(es, x, y, color, a * shape_cov(s, (x as f64) + 0.5, py)); }
                continue;
            }
            var lc = s.x0;
            if s.tl > 0.0 && py < s.y0 + lv { lc = max(lc, s.x0 + s.tl); }
            if s.bl > 0.0 && py > s.y1 - kv { lc = max(lc, s.x0 + s.bl); }
            var rc = s.x1;
            if s.tr > 0.0 && py < s.y0 + rv { rc = min(rc, s.x1 - s.tr); }
            if s.br > 0.0 && py > s.y1 - bv { rc = min(rc, s.x1 - s.br); }
            let ix0 = max(x0, (floor(lc) as! i64) + 1);
            let ix1 = min(x1, floor(rc) as! i64);
            if ix0 < ix1 {
                for x in x0..ix0 { blend(es, x, y, color, a * shape_cov(s, (x as f64) + 0.5, py)); }
                fill_span_cmask(es, y, ix0, ix1, r, g, b, color, a);
                for x in ix1..x1 { blend(es, x, y, color, a * shape_cov(s, (x as f64) + 0.5, py)); }
            } else {
                for x in x0..x1 { blend(es, x, y, color, a * shape_cov(s, (x as f64) + 0.5, py)); }
            }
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
    if !es.in_layer { es.fb_clean_bg = -1; }
    let a = ((color & 255) as f64) / 255.0 * alpha;
    if a <= 0.0 { return; }
    let x0 = max(es.cx0, floor(o.x0) as! i64);
    let y0 = max(es.cy0, floor(o.y0) as! i64);
    let x1 = min(es.cx1, ceil_f(o.x1) as! i64);
    let y1 = min(es.cy1, ceil_f(o.y1) as! i64);
    if x1 <= x0 || y1 <= y0 { return; }
    // Skip pixels strictly inside both `o` and `i`, where both coverages are
    // 1.0 across all 4x4 subsamples so (shape_cov(o) - shape_cov(i)) == 0.
    let bx0 = max(o.x0, i.x0);
    let bx1 = min(o.x1, i.x1);
    let by0 = max(o.y0, i.y0);
    let by1 = min(o.y1, i.y1);
    let can_skip = bx1 > bx0 + 2.0 && by1 > by0 + 2.0;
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
    let fast_straight = cm_rect_opaque(es, x0, y0, x1, y1) && !es.in_layer &&
        o.tl_dx >= 0.0 && o.tr_dx >= 0.0 && o.br_dx >= 0.0 && o.bl_dx >= 0.0 &&
        i.tl_dx >= 0.0 && i.tr_dx >= 0.0 && i.br_dx >= 0.0 && i.bl_dx >= 0.0;
    let sr = ((color >> 24) & 255) as! u8;
    let sg = ((color >> 16) & 255) as! u8;
    let sb = ((color >> 8) & 255) as! u8;
    let o_top_r = max(down_of(o.tl, o.tlv), down_of(o.tr, o.trv));
    let o_bot_r = max(down_of(o.bl, o.blv), down_of(o.br, o.brv));
    let o_left_r = max(o.tl, o.bl);
    let o_right_r = max(o.tr, o.br);
    let o_mid_x0 = max(x0, (floor(o.x0 + o_left_r) as! i64) + 1);
    let o_mid_x1 = min(x1, floor(o.x1 - o_right_r) as! i64);
    let pw = es.pw;
    for y in y0..y1 {
        let py = (y as f64) + 0.5;
        // Fast path for straight horizontal top/bottom spans strictly inside o and outside i.
        if fast_straight && py >= o.y0 && py < o.y1 && (py < i.y0 - 0.5 || py > i.y1 + 0.5) && o_mid_x0 < o_mid_x1 {
            for x in x0..o_mid_x0 {
                let px = (x as f64) + 0.5;
                let c = shape_cov(o, px, py);
                if c > 0.0 { blend(es, x, y, color, a * c); }
            }
            if a >= 1.0 {
                let w = o_mid_x1 - o_mid_x0;
                let row_k = y * pw + o_mid_x0;
                let dst = es.fb[es.fb_at + row_k * 3..es.fb_at + (row_k + w) * 3];
                for x in w { dst[x * 3] = sr; dst[x * 3 + 1] = sg; dst[x * 3 + 2] = sb; }
            } else {
                fill_span_alpha(es, y, o_mid_x0, o_mid_x1, sr, sg, sb, a);
            }
            for x in o_mid_x1..x1 {
                let px = (x as f64) + 0.5;
                let c = shape_cov(o, px, py);
                if c > 0.0 { blend(es, x, y, color, a * c); }
            }
            continue;
        }
        // Fast path for straight vertical left/right bands away from all corners.
        if fast_straight && i.x0 < i.x1 && i.y0 < i.y1 && o.x0 <= i.x0 && i.x1 <= o.x1 &&
           py >= o.y0 + o_top_r && py < o.y1 - o_bot_r &&
           py >= i.y0 + max(down_of(i.tl, i.tlv), down_of(i.tr, i.trv)) &&
           py < i.y1 - max(down_of(i.bl, i.blv), down_of(i.br, i.brv)) &&
           o.x0 == floor(o.x0) && o.x1 == floor(o.x1) && i.x0 == floor(i.x0) && i.x1 == floor(i.x1) {
            let fl0 = max(x0, o.x0 as! i64);
            let fl1 = min(x1, i.x0 as! i64);
            let fr0 = max(x0, i.x1 as! i64);
            let fr1 = min(x1, o.x1 as! i64);
            if fl0 < fl1 {
                if a >= 1.0 {
                    let w = fl1 - fl0;
                    let row_k = y * pw + fl0;
                    let dst = es.fb[es.fb_at + row_k * 3..es.fb_at + (row_k + w) * 3];
                    for x in w { dst[x * 3] = sr; dst[x * 3 + 1] = sg; dst[x * 3 + 2] = sb; }
                } else { fill_span_alpha(es, y, fl0, fl1, sr, sg, sb, a); }
            }
            if fr0 < fr1 {
                if a >= 1.0 {
                    let w = fr1 - fr0;
                    let row_k = y * pw + fr0;
                    let dst = es.fb[es.fb_at + row_k * 3..es.fb_at + (row_k + w) * 3];
                    for x in w { dst[x * 3] = sr; dst[x * 3 + 1] = sg; dst[x * 3 + 2] = sb; }
                } else { fill_span_alpha(es, y, fr0, fr1, sr, sg, sb, a); }
            }
            continue;
        }
        var sx0: i64 = x1;
        var sx1: i64 = x1;
        if can_skip && y >= in_y0 && y < in_y1 {
            if y >= mid_y0 && y < mid_y1 { sx0 = in_x0; sx1 = in_x1; }
            else { sx0 = mid_x0; sx1 = mid_x1; }
        }
        var x = x0;
        while x < x1 {
            if x >= sx0 && x < sx1 { x = sx1; continue; }
            let px = (x as f64) + 0.5;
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

// -------------------------------------------------------------------- text
// Draw es.ltext[lo..lo+n] with its baseline at document (x, y).
recursive fn draw_text(es: Es&, st: i64, lo: i64, n: i64, x: f64, y: f64, color: i64, alpha: f64, extra: f64) {
    draw_glyph_run(es, st, lo, n, x, y, color, alpha, extra, false);
}
fn emphasis_color(es: Es&, st: i64, fallback: i64) -> i64 {
    let value = emphasis_value(es, st, "text-emphasis-color", "-webkit-text-emphasis-color");
    if value < 0 { return fallback; }
    let s = es.strs[value];
    let mark = es.vt.len;
    css_tokens(es, s.start, s.start + s.len);
    var color = fallback;
    for i in mark..es.vt.len {
        let c = s_color_tok(es, st, es.vt[i]);
        if c >= 0 { color = c; break; }
    }
    es.vt.resize(mark);
    return color;
}
// Each annotation on the marked side adds one more row between the
// base text and its emphasis. The mark stays centered on the base.
fn mark_offset(es: Es&, box: i64, under: bool) -> f64 {
    var b = box;
    var offset = 0.0;
    while b >= 0 {
        let q = es.boxes[b];
        if q.ruby == 3 { break; }
        if q.ruby == 2 { offset += ruby_mark_offset(es, b, under); }
        b = q.parent;
    }
    return offset;
}
fn emphasis_sesame(es: Es&, x: f64, y: f64, size: f64, color: i64, alpha: f64, open: bool) {
    if size <= 0.0 || size * es.p_s > 1024.0 { return; }
    if es.record_spans { es.span_failed = true; return; }
    let old = es.pm;
    let start = path_start(es);
    // Rotate the narrow oval 45 degrees around the mark's center.
    let c = 0.70710678118 * es.p_s;
    // Match glyph rasterization's quarter-pixel phases. Subpixel
    // accumulation in a long run must not change the shape's coverage.
    let cx = floor(dev_x(es, x) * 4.0 + 0.5) * 0.25;
    let cy = floor(dev_y(es, y) * 4.0 + 0.5) * 0.25;
    es.pm = [c, c, -c, c, cx, cy];
    path_ellipse(es, 0.0, 0.0, size * 0.25, size * 0.11);
    if open { path_ellipse(es, 0.0, 0.0, -size * 0.18, size * 0.057); }
    es.pm = old;
    let ink = (color & 0xFFFFFF00) | r0((color & 255) as f64 * alpha) as! i64;
    let side = size * es.p_s;
    fill_path(es, start, ink, cx - side * 0.5, cy - side * 0.5, side);
}
fn draw_emphasis(es: Es&, st: i64, box: i64, lo: i64, n: i64, x: f64, y: f64, color: i64, alpha: f64, vertical: bool, source_end: i64 = -1) {
    let value = emphasis_value(es, st, "text-emphasis-style", "-webkit-text-emphasis-style");
    if value < 0 || str_eq_ascii(es, value, "none") { return; }
    let mark = es.ltext.len;
    emphasis_mark(es, value, vertical);
    let len = es.ltext.len - mark;
    if len == 0 { return; }
    let ink = emphasis_color(es, st, color);
    let side = emphasis_below_or_left(es, st, vertical);
    let left = vertical && side;
    let under = !vertical && side;
    let fs = s_fs(es, st);
    let size = fs / 2.0;
    let face = style_face(es, st);
    let width = text_width(es, face, size, 0.0, mark, len);
    let shown_mark, _glyph, _used, _code = next_glyph(es, face, mark, mark + len, false);
    let above = fs * es.faces[face].em;
    let offset = if lay_has_ruby { mark_offset(es, box, side) } else { 0.0 };
    let base = if under { floor(y + fs - above + above * 0.5 + 0.45) + offset }
        else { y - ceil(above) - face_desc(es, face, size) - offset };
    let mid = x + (face_asc(es, face, fs) - face_desc(es, face, fs)) * 0.5;
    let mx = mid + (if left { -1.0 } else { 1.0 }) * (0.75 * fs + offset) - width * 0.5;
    let orient = if vertical { text_orientation(es, st) } else { -1 };
    let spacing = s_len(es, st, X_LETTER_SPACING, 0.0);
    var pen = if vertical { y } else { x };
    var prev: i64 = -1;
    var pf: i64 = -1;
    var i = lo;
    let end = i + n;
    while i < end {
        // A grapheme takes one mark even when it needs multiple glyphs.
        let at_start = i;
        let stop = i + char_span(es.ltext[..end], i);
        let first, units = char_at(es.ltext[..end], i);
        var start = pen;
        while i < stop {
            let shown, orig, used, c = next_glyph(es, face, i, end, false);
            let g, upright = vertical_glyph(es, shown, orig, c, orient);
            if !upright && prev >= 0 && pf == shown { pen += pair_px(es, shown, prev, g, fs); }
            pf = shown;
            prev = if upright { -1 } else { g };
            if i == at_start { start = pen; }
            i += used;
            let cell = if upright { upright_advance(es, shown, g, fs) } else { adv_px(es, shown, g, if g == orig { c } else { -1 }, fs) };
            if !upright || !is_unseen(c) { pen += cell + letter_gap(es, i - used, i, end, spacing); }
        }
        if pen - spacing <= start { continue; }
        if first == 32 || space_ba(first) || space_gl(first) {
            var combined = emphasis_combining(es.ltext[at_start + units..stop]);
            // Layout can split after a breakable space. Consult only the
            // continuation of this text box, never adjacent scratch text.
            if !combined && stop == end && source_end > 0 && es.boxes[box].txt >= 0 {
                let src = es.strs[es.boxes[box].txt];
                let limit = bx_t1(es, box);
                let last = if limit >= 0 { min(src.len, limit) } else { src.len };
                if source_end > bx_t0(es, box) && source_end < last {
                    combined = emphasis_combining(es.units[src.start + source_end..src.start + last]);
                }
            }
            if !combined { continue; }
        } else if !emphasis_eligible(first) { continue; }
        let center = (start + pen - spacing) * 0.5;
        if vertical && orient < 0 {
            let at = if left { x - floor(fs - above * 0.5 + 0.45) - offset } else { x + ceil(above) + face_desc(es, face, size) + offset };
            draw_glyph_run(es, st, mark, len, center - width * 0.5, at, ink, alpha, 0.0, true, size);
        } else {
            let dx = if vertical { mx } else { center - width * 0.5 };
            let dy = if vertical { center + (face_asc(es, shown_mark, size) - face_desc(es, shown_mark, size)) * 0.5 } else { base };
            draw_glyph_run(es, st, mark, len, dx, dy, ink, alpha, 0.0, false, size);
        }
    }
    es.ltext.resize(mark);
}

// The pen advances along the inline axis, and the baseline is a position
// along the block axis. Sideways glyphs reuse horizontal coverage masks.
// Blend one row of glyph coverage over opaque pixels. Most of a glyph's
// box is empty, so step over eight clear samples at a time.
fn glyph_row(dst: u8[:], cov: const u8[:], r: i64, g: i64, b: i64) {
    let n = cov.len;
    // Three 16-bit lanes hold the channels. Neither the weighted sum nor
    // its rounding carry reaches 65536, so lanes never touch each other.
    let ink = (r as! u64) | ((g as! u64) << 16) | ((b as! u64) << 32);
    var x: i64 = 0;
    while x < n {
        if x + 8 <= n {
            let group = pixel_pair(cov[x..x + 8], 0);
            if group == 0 { x += 8; continue; }
            x += ctz(group) >> 3;
        }
        let c = cov[x] as u64;
        if c != 0 {
            let px = dst[x * 3..x * 3 + 3];
            if c == 255 {
                px[0] = r as! u8; px[1] = g as! u8; px[2] = b as! u8;
            } else {
                let under = (px[0] as u64) | ((px[1] as u64) << 16) | ((px[2] as u64) << 32);
                let sum = ink * c + under * (255 - c) + 0x008000800080;
                let v = (sum + ((sum >> 8) & 0x00FF00FF00FF)) >> 8;
                px[0] = (v & 255) as! u8;
                px[1] = ((v >> 16) & 255) as! u8;
                px[2] = ((v >> 32) & 255) as! u8;
            }
        }
        x += 1;
    }
}
// Draws a glyph as the coloured ones it is made of. Is it?
fn draw_layers(es: Es&, face: i64, g: i64, size: f64, x: f64, y: f64, color: i64, a: f64) -> bool {
    let f = es.faces[face];
    if f.cpal <= 0 { return false; }
    let bases = f.colr + fu32(es, f.colr + 4);
    var lo: i64 = 0;
    var hi = fu16(es, f.colr + 2);
    while lo < hi {
        let m = (lo + hi) / 2;
        if fu16(es, bases + m * 6) < g { lo = m + 1; } else { hi = m; }
    }
    if lo >= fu16(es, f.colr + 2) || fu16(es, bases + lo * 6) != g { return false; }
    let first = fu16(es, bases + lo * 6 + 2);
    for i in fu16(es, bases + lo * 6 + 4) {
        let at = f.colr + fu32(es, f.colr + 8) + (first + i) * 4;
        let index = fu16(es, at + 2);
        let c = if index == 0xFFFF { color } else { layer_color(es, face, index) };
        let part = if index == 0xFFFF { a } else { a * ((c & 255) as f64) / 255.0 };
        draw_glyph(es, face, fu16(es, at), size, x, y, c, part);
    }
    return true;
}
// A colour of the palette a face uses.
fn layer_color(es: Es&, face: i64, index: i64) -> i64 {
    let key = (face << 16) | index;
    let hit = es.layer_colors.get(key);
    if hit { return hit; }
    let f = es.faces[face];
    let said = if f.palette >= 0 { es.font_palettes[f.palette].over } else { -1 };
    let c = palette_color(es, f, face_family(es, face), said, index, 0);
    es.layer_colors.insert(key, c);
    return c;
}
// A colour of the palette a font-palette value stands for. depth is how many
// mixes it is in.
recursive fn palette_color(es: Es&, f: const Face&, family: i64, said: i64, index: i64, depth: i64) -> i64 {
    var palette: i64 = 0;
    let n = fu16(es, f.cpal + 4);
    if said >= 0 {
        let s = es.strs[said];
        let light = str_eq_ascii(es, said, "light");
        if light || str_eq_ascii(es, said, "dark") { palette = palette_for(es, f, light); }
        else if s.len > 13 && str_holds(es, said, "palette-mix(") { if depth < 32 { return mixed_color(es, f, family, said, index, depth); } }
        else if s.len > 2 && es.units[s.start] == '-' as u16 {
            let id = dict_or(es.font_values, font_value_key(es, family, 'p', said), -1);
            if id >= 0 {
                palette_colors_read(es, id);
                let p = es.font_palettes[id];
                var own: i64 = -1;
                for i in p.n { if es.palette_colors[p.at + i].index == index { own = es.palette_colors[p.at + i].color; } }
                if own >= 0 { return own; }
                palette = if p.base < 0 { palette_for(es, f, p.base == -2) } else if p.base < n { p.base } else { 0 };
            }
        }
    }
    if index >= fu16(es, f.cpal + 2) { return 255; }
    let at = f.cpal + fu32(es, f.cpal + 8) + (fu16(es, f.cpal + 12 + palette * 2) + index) * 4;
    return (fu8(es, at + 2) << 24) | (fu8(es, at + 1) << 16) | (fu8(es, at) << 8) | fu8(es, at + 3);
}
// The first palette that is right on a light or dark background.
fn palette_for(es: const Es&, f: const Face&, light: bool) -> i64 {
    if fu16(es, f.cpal) < 1 { return 0; }
    let n = fu16(es, f.cpal + 4);
    let kinds = fu32(es, f.cpal + 12 + n * 2);
    if kinds <= 0 { return 0; }
    for i in n { if fu32(es, f.cpal + kinds + i * 4) & (if light { 1 } else { 2 }) != 0 { return i; } }
    return 0;
}
// A colour of `palette-mix(in space, one 20%, other)`: the same mix of theirs.
recursive fn mixed_color(es: Es&, f: const Face&, family: i64, said: i64, index: i64, depth: i64) -> i64 {
    let s = es.strs[said];
    var i: i64 = 12;
    let from = es.units.len;
    for c in "color-mix(" { es.units.push(c as u16); }
    while i < s.len && es.units[s.start + i] != ',' as u16 { let u = es.units[s.start + i]; es.units.push(u); i += 1; }
    let head = str_from_tail(es, from);
    var parts: i64[2] = [0; 2];
    var shares: i64[2] = [-1; 2];
    var found: i64 = 0;
    while i < s.len && es.units[s.start + i] == ',' as u16 {
        i += 1;
        var share: i64 = -1;
        var name: i64 = -1;
        while i < s.len {
            while i < s.len && is_css_space(es.units[s.start + i] as i64) { i += 1; }
            let lo = i;
            var deep: i64 = 0;
            while i < s.len {
                let c = es.units[s.start + i] as i64;
                if deep == 0 && (c == ',' || c == ')' || is_css_space(c)) { break; }
                if c == '(' { deep += 1; } else if c == ')' { deep -= 1; }
                i += 1;
            }
            if i == lo { break; }
            let word = atom_units(es, es.units[s.start + lo..s.start + i]);
            if es.units[s.start + i - 1] == '%' as u16 || str_holds(es, word, "calc(") { share = word; } else { name = word; }
        }
        if found == 2 { return 255; }
        parts[found] = palette_color(es, f, family, name, index, depth + 1);
        shares[found] = share;
        found += 1;
    }
    if found != 2 { return 255; }
    let at = es.units.len;
    units_add(es, head);
    for k in 2 {
        let c = parts[k];
        for w in ", color(srgb" { es.units.push(w as u16); }
        for shift in [24, 16, 8, 0] {
            if shift == 0 { es.units.push('/' as u16); } else { es.units.push(' ' as u16); }
            units_num(es, ((c >> shift) & 255) as f64 / 255.0);
        }
        es.units.push(')' as u16);
        if shares[k] >= 0 { es.units.push(' ' as u16); units_add(es, shares[k]); }
    }
    es.units.push(')' as u16);
    let text = str_from_tail(es, at);
    let mix = intern(es, text);
    let c = col_text(es, mix, 255, max(0, es.root_st));
    return if c >= 0 { c } else { 255 };
}
// The colours a palette has in place of the font's: pairs like `3 #f0f`.
fn palette_colors_read(es: Es&, p: i64) {
    if es.font_palettes[p].at >= 0 || es.font_palettes[p].over < 0 { return; }
    let at = es.palette_colors.len;
    let s = es.strs[es.font_palettes[p].over];
    var i: i64 = 0;
    while i < s.len {
        while i < s.len && (is_css_space(es.units[s.start + i] as i64) || es.units[s.start + i] == ',' as u16) { i += 1; }
        var n: i64 = 0;
        let lo = i;
        while i < s.len && es.units[s.start + i] >= '0' as u16 && es.units[s.start + i] <= '9' as u16 { n = min(n * 10 + (es.units[s.start + i] as i64) - '0', 65535); i += 1; }
        if i == lo { break; }
        while i < s.len && is_css_space(es.units[s.start + i] as i64) { i += 1; }
        let from = i;
        var deep: i64 = 0;
        while i < s.len {
            let c = es.units[s.start + i] as i64;
            if c == '(' { deep += 1; } else if c == ')' { deep -= 1; } else if c == ',' && deep == 0 { break; }
            i += 1;
        }
        if i > from {
            let text = atom_units(es, es.units[s.start + from..s.start + i]);
            let c = col_text(es, text, 255, max(0, es.root_st));
            if c >= 0 { es.palette_colors.push(PaletteColor { index: n, color: c }); }
        }
    }
    es.font_palettes[p].at = at;
    es.font_palettes[p].n = es.palette_colors.len - at;
}
recursive fn draw_glyph_run(es: Es&, st: i64, lo: i64, n: i64, x: f64, y: f64, color: i64, alpha: f64, extra: f64, down: bool, mark_size: f64 = -1.0) {
    let a = ((color & 255) as f64) / 255.0 * alpha;
    if a <= 0.0 { return; }
    if !es.in_layer { es.fb_clean_bg = -1; }
    if down && es.record_spans { es.span_failed = true; return; }
    let face = style_face(es, st);
    let fs = if mark_size >= 0.0 { mark_size } else { s_fs(es, st) };
    let sp = if mark_size >= 0.0 { 0.0 } else { s_len(es, st, X_LETTER_SPACING, 0.0) + extra };
    let size = fs * es.p_s;
    let base = r0(if down { dev_x(es, y) } else { dev_y(es, y) }) as! i64;
    let mode = if down { s_kw(es, st, X_WRITING_MODE) } else { W_HORIZONTAL_TB };
    let up = mode == W_SIDEWAYS_LR;
    let orient = if down && !up && mode != W_SIDEWAYS_RL { text_orientation(es, st) } else { -1 };
    var pen = if up { 0.0 - x } else { x };
    var prev: i64 = -1;
    var pf: i64 = -1;
    var i: i64 = 0;
    while i < n {
        let shown, orig, used, c = next_glyph(es, face, lo + i, lo + n, orient <= 0 && sp == 0.0);
        i += used;
        let g, upright = vertical_glyph(es, shown, orig, c, orient);
        if !upright && prev >= 0 && pf == shown { pen += pair_px(es, shown, prev, g, fs); }
        prev = if upright { -1 } else { g };
        pf = shown;
        var by = base;
        var dx = if up { 0.0 - dev_y(es, 0.0 - pen) } else if down { dev_y(es, pen) } else { dev_x(es, pen) };
        let advance = adv_px(es, shown, g, if g == orig { c } else { -1 }, fs);
        var cell = advance;
        var shift = 0.0;
        if upright { cell, shift = upright_cell(es, shown, g, fs); }
        if !upright || !is_unseen(c) { pen += cell + letter_gap(es, lo + i - used, lo + i, lo + n, sp); }
        // Keep missing sesame glyphs visible in both the emphasis layer
        // and ordinary text (including ruby). Use the same advance and
        // baseline as a font glyph, without changing the shaped run.
        if g == 0 && (c == 0xFE45 || c == 0xFE46) {
            let center = pen - sp - cell * 0.5;
            let middle = (face_asc(es, face, fs) - face_desc(es, face, fs)) * 0.5;
            if down {
                emphasis_sesame(es, y + (if up { -middle } else { middle }), if up { -center } else { center }, fs, color, alpha, c == 0xFE46);
            } else {
                emphasis_sesame(es, center, y - middle, fs, color, alpha, c == 0xFE46);
            }
            continue;
        }
        if g == 0 || (c == 32 || c == 0xA0) && shown < BUILTIN_FACES || is_unseen(c) { continue; }
        if es.record_spans && (a != 1.0 || es.cm_on || es.faces[shown].cblc > 0) { es.span_failed = true; return; }
        if upright {
            let asc = face_asc(es, shown, fs);
            let desc = face_desc(es, shown, fs);
            let middle = y + (face_asc(es, face, fs) - face_desc(es, face, fs)) * 0.5;
            dx = dev_x(es, middle - advance * 0.5);
            by = r0(dev_y(es, pen - sp + shift - (cell - asc + desc) * 0.5)) as! i64;
        }
        if es.faces[shown].cblc > 0 { draw_emoji(es, shown, g, size, dx, by as f64, a, down && !upright, up); continue; }
        if es.faces[shown].colr > 0 && !es.sh_on && (!down || upright) && draw_layers(es, shown, g, size, dx, by as f64, color, a) { continue; }
        let q = floor(dx * 4.0 + 0.5);
        let ix = floor(q / 4.0);
        let sub = (q - ix * 4.0) as! i64;
        let gi = glyph_image(es, shown, g, size, sub);
        let m = es.gimgs[gi];
        let gx = (ix as! i64) + m.left;
        let gy = by - m.top;
        if up {
            for yy in max(0, es.cx0 - gy)..min(m.h, es.cx1 - gy) {
                for xx in max(0, -gx - es.cy1)..min(m.w, -gx - es.cy0) {
                    let cov = es.gcov[m.at + yy * m.w + xx] as f64;
                    if cov > 0.0 { blend(es, gy + yy, -gx - xx - 1, color, a * cov / 255.0); }
                }
            }
            continue;
        }
        if down && !upright {
            let right = by + m.top;
            for yy in max(0, right - es.cx1)..min(m.h, right - es.cx0) {
                for xx in max(0, es.cy0 - gx)..min(m.w, es.cy1 - gx) {
                    let cov = es.gcov[m.at + yy * m.w + xx] as f64;
                    if cov > 0.0 { blend(es, right - yy - 1, gx + xx, color, a * cov / 255.0); }
                }
            }
            continue;
        }
        if es.sh_on {
            for yy in m.h { for xx in m.w {
                let bx = gx + xx - es.sh_x;
                let bb = gy + yy - es.sh_y;
                if bx < 0 || bb < 0 || bx >= es.sh_w || bb >= es.sh_h { continue; }
                let cov = (es.gcov[m.at + yy * m.w + xx] as f64) / 255.0;
                let k = bb * es.sh_w + bx;
                es.sh_buf[k] = max(es.sh_buf[k], cov);
            } }
            continue;
        }
        let left = max(0, es.cx0 - gx);
        let right = min(m.w, es.cx1 - gx);
        if left >= right { continue; }
        if es.record_spans {
            let top = max(es.cy0, gy);
            span_add(es, InkRect { x: gx + left, y: top, end: gx + right, bottom: min(gy + m.h, es.cy1) },
                color, m.at + (top - gy) * m.w + left, m.w);
            continue;
        }
        let gtop = max(0, es.cy0 - gy);
        let gbot = min(m.h, es.cy1 - gy);
        if gtop >= gbot { continue; }
        // Coverage already has 8-bit precision. On an opaque destination
        // integer source-over rounds exactly as the floating-point path.
        let opaque = a == 1.0 && cm_rect_opaque(es, gx + left, gy + gtop, gx + right, gy + gbot);
        let sr = (color >> 24) & 255;
        let sg = (color >> 16) & 255;
        let sb = (color >> 8) & 255;
        let sr8 = sr as! u8; let sg8 = sg as! u8; let sb8 = sb as! u8;
        let fast_opaque = opaque && !es.in_layer;
        for yy in gtop..gbot {
            let from = m.at + yy * m.w;
            let row = (gy + yy) * es.pw + gx;
            if fast_opaque {
                glyph_row(es.fb[es.fb_at + (row + left) * 3..es.fb_at + (row + right) * 3],
                    es.gcov[from + left..from + right], sr, sg, sb);
            } else {
                for xx in left..right {
                    let cov = es.gcov[from + xx] as i64;
                    if cov == 0 { continue; }
                    if opaque && es.la[es.la_at + row + xx] == 255 {
                        let at = es.fb_at + (row + xx) * 3;
                        if cov == 255 {
                            es.fb[at] = sr8;
                            es.fb[at + 1] = sg8;
                            es.fb[at + 2] = sb8;
                        } else {
                            let icov = 255 - cov;
                            let tr = sr * cov + (es.fb[at] as i64) * icov + 128;
                            let tg = sg * cov + (es.fb[at + 1] as i64) * icov + 128;
                            let tb = sb * cov + (es.fb[at + 2] as i64) * icov + 128;
                            es.fb[at] = ((tr + (tr >> 8)) >> 8) as! u8;
                            es.fb[at + 1] = ((tg + (tg >> 8)) >> 8) as! u8;
                            es.fb[at + 2] = ((tb + (tb >> 8)) >> 8) as! u8;
                        }
                    } else { blend(es, gx + xx, gy + yy, color, a * (cov as f64) / 255.0); }
                }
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
// A corner's radii, across and down.
fn radii(es: Es&, st: i64, p: i64, w: f64, h: f64, scale: f64) -> f64, f64 {
    let v = sv(es, st, p);
    if v.k != CV_STR { return max(0.0, s_len(es, st, p, w)) * scale, max(0.0, s_len(es, st, p, h)) * scale; }
    let mark = es.vt.len;
    let q = es.strs[v.s];
    css_tokens(es, q.start, q.start + q.len);
    var a = 0.0;
    var b = 0.0;
    if es.vt.len >= mark + 2 { a = css_calc_tok(es, es.vt[mark], fs_for(es, st), w); b = css_calc_tok(es, es.vt[mark + 1], fs_for(es, st), h); }
    es.vt.resize(mark);
    if a <= 0.0 || b <= 0.0 { return 0.0, 0.0; }
    return a * scale, b * scale;
}
// A corner's curvature.
fn curvature(es: Es&, st: i64, p: i64) -> f64 {
    let v = sv(es, st, p);
    if v.k != CV_STR && v.k != CV_KW { return 1.0; }
    let s = intern(es, v.s);
    if str_eq_ascii(es, s, "round") { return 1.0; }
    if str_eq_ascii(es, s, "bevel") { return 0.0; }
    if str_eq_ascii(es, s, "scoop") { return -1.0; }
    if str_eq_ascii(es, s, "notch") { return -20.0; }
    if str_eq_ascii(es, s, "square") { return 20.0; }
    if str_eq_ascii(es, s, "squircle") { return 2.0; }
    let mark = es.vt.len;
    let q = es.strs[v.s];
    css_tokens(es, q.start, q.start + q.len);
    var k = 1.0;
    if es.vt.len > mark && es.vt[mark].t == VT_FUNC && str_eq_ascii(es, es.vt[mark].s, "superellipse") {
        let t = es.vt[mark];
        let m = es.vt.len;
        css_tokens(es, t.lo, t.hi);
        if es.vt.len > m {
            let x = es.vt[m];
            if x.t == VT_IDENT { k = 20.0; if es.units[x.lo] as i64 == '-' { k = -20.0; } }
            else if x.t == VT_CHAR { k = -20.0; }
            else { k = max(-20.0, min(20.0, css_calc_tok(es, x, 16.0, 0.0))); }
        }
    }
    es.vt.resize(mark);
    return k;
}
fn overflow_contour(es: Es&, clip: const Clip&) -> Shape {
    let b = clip.box;
    let x = es.boxes[b];
    if clip.unclipped_from < 1.0e9 || lb_sl_n(es, x) > 1 {
        let bounds = clip.own;
        return Shape { x0: dev_x(es, bounds.x), y0: dev_y(es, bounds.y),
            x1: dev_x(es, bounds.x + bounds.w), y1: dev_y(es, bounds.y + bounds.h) };
    }
    let margins = clip_margins(es, b);
    if sv(es, x.st, X_BORDER_SHAPE).k == CV_STR {
        let outer, inner, side, ok = border_contours(es, b, own_rect(es, b));
        if ok { return device_contour(es, spread_clip(inner, margins[..], 1.0)); }
    }
    let s = box_shape(es, b, x.ax, x.ay, x.w, x.h);
    let i = shape_inset(s, s.x1 - s.x0, r0(lb_bt(es, x) * es.p_s), r0(lb_br(es, x) * es.p_s), r0(lb_bb(es, x) * es.p_s), r0(lb_bl(es, x) * es.p_s));
    return spread_clip(i, margins[..], es.p_s);
}
fn device_contour(es: const Es&, s: Shape) -> Shape {
    let z = es.p_s;
    return Shape { x0: dev_x(es, s.x0), y0: dev_y(es, s.y0), x1: dev_x(es, s.x1), y1: dev_y(es, s.y1),
        tl: s.tl * z, tr: s.tr * z, br: s.br * z, bl: s.bl * z,
        tlv: s.tlv * z, trv: s.trv * z, brv: s.brv * z, blv: s.blv * z };
}
fn box_shape(es: Es&, b: i64, x: f64, y: f64, w: f64, h: f64) -> Shape {
    let st = es.boxes[b].st;
    if sv(es, st, X_BORDER_SHAPE).k == CV_STR {
        let outer, inner, side, ok = border_contours(es, b, Rect { x: x, y: y, w: w, h: h });
        if ok { return device_contour(es, outer); }
    }
    var s = Shape { x0: r0(dev_x(es, x)), y0: r0(dev_y(es, y)), x1: r0(dev_x(es, x + w)), y1: r0(dev_y(es, y + h)) };
    if es.p_exact { s = Shape { x0: dev_x(es, r0(x)), y0: dev_y(es, r0(y)), x1: dev_x(es, r0(x + w)), y1: dev_y(es, r0(y + h)) }; }
    return box_corners(es, st, s, w, h, es.p_s);
}
// Painting uses device coordinates. Hit testing uses unsnapped CSS pixels.
fn box_corners(es: Es&, st: i64, bounds: Shape, w: f64, h: f64, scale: f64) -> Shape {
    var s = bounds;
    let a, av = radii(es, st, X_BORDER_TOP_LEFT_RADIUS, w, h, scale);
    let c, cv = radii(es, st, X_BORDER_TOP_RIGHT_RADIUS, w, h, scale);
    let d, dv = radii(es, st, X_BORDER_BOTTOM_RIGHT_RADIUS, w, h, scale);
    let e, ev = radii(es, st, X_BORDER_BOTTOM_LEFT_RADIUS, w, h, scale);
    if a + c + d + e <= 0.0 { return s; }
    // all shrink until none overlap
    let dw = w * scale; let dh = h * scale;
    var f = 1.0;
    if a + c > dw { f = min(f, dw / (a + c)); }
    if d + e > dw { f = min(f, dw / (d + e)); }
    if av + ev > dh { f = min(f, dh / (av + ev)); }
    if cv + dv > dh { f = min(f, dh / (cv + dv)); }
    s.tl = a * f; s.tr = c * f; s.br = d * f; s.bl = e * f;
    s.tlv = av * f; s.trv = cv * f; s.brv = dv * f; s.blv = ev * f;
    s.tlk = curvature(es, st, X_CORNER_TOP_LEFT_SHAPE); s.trk = curvature(es, st, X_CORNER_TOP_RIGHT_SHAPE);
    s.brk = curvature(es, st, X_CORNER_BOTTOM_RIGHT_SHAPE); s.blk = curvature(es, st, X_CORNER_BOTTOM_LEFT_SHAPE);
    return s;
}
// Integral of a Gaussian up to a box edge, with sigma = blur / 2.
// Approximate erf with Abramowitz and Stegun 7.1.27. The maximum
// approximation error is below one 8-bit coverage step.
fn shadow_cdf(d: f64, blur: f64) -> f64 {
    let x = abs_f(d) * 1.4142135623730951 / blur;
    if x > 3.0 { if d < 0.0 { return 0.0; } return 1.0; }
    let p = 1.0 + x * (0.278393 + x * (0.230389 + x * (0.000972 + x * 0.078108)));
    let tail = 0.5 / (p * p * p * p);
    if d < 0.0 { return tail; }
    return 1.0 - tail;
}
fn shadow_span(at: f64, lo: f64, hi: f64, blur: f64) -> f64 {
    if lo >= hi { return 0.0; }
    return shadow_cdf(at - lo, blur) - shadow_cdf(at - hi, blur);
}
// Fast cache for parsed box-shadow lists (identical across cards & band strips).
struct ParsedShadow { l0: f64 = 0.0, l1: f64 = 0.0, l2: f64 = 0.0, l3: f64 = 0.0, color: i64 = 0, inset: bool = false }
struct ShadowCacheSlot {
    str_id: i64 = -1, start: i64 = -1, len: i64 = -1, gc: i64 = -1,
    own: i64 = 0, scheme: i64 = 0, zoom: f64 = 1.0, n: i64 = 0,
    has_in: bool = false, has_out: bool = false,
    items: ParsedShadow[8] = [ParsedShadow {}; 8],
}
var sh_cache: ShadowCacheSlot[16] = [ShadowCacheSlot {}; 16];

// A box's shadows: those around it, or those inside its padding edge.
fn draw_shadow(es: Es&, st: i64, s: const Shape&, within: bool) {
    let v = sv(es, st, X_BOX_SHADOW);
    if v.k != CV_STR { return; }
    let q = es.strs[v.s];
    let own_col = s_color_own(es, st);
    let scheme = s_kw(es, st, X_COLOR_SCHEME);
    let zoom = st_zoom(es, st);
    var count: i64 = 0;
    var items: ParsedShadow[64] = [ParsedShadow {}; 64];
    var from_cache = false;
    let cslot = ((v.s * 31 + own_col) & 15);
    if sh_cache[cslot].str_id == v.s && sh_cache[cslot].start == q.start && sh_cache[cslot].len == q.len &&
       sh_cache[cslot].gc == es.collections && sh_cache[cslot].own == own_col && sh_cache[cslot].scheme == scheme && sh_cache[cslot].zoom == zoom {
        if within && !sh_cache[cslot].has_in { return; }
        if !within && !sh_cache[cslot].has_out { return; }
        count = sh_cache[cslot].n;
        from_cache = true;
    } else {
        let mark = es.vt.len;
        css_tokens(es, q.start, q.start + q.len);
        let end = es.vt.len;
        var at: i64[64] = [0; 64];
        var n: i64 = 1;
        at[0] = mark;
        for t in mark..end { if n < 64 && es.vt[t].t == VT_CHAR && es.vt[t].s == ',' { at[n] = t + 1; n += 1; } }
        var cacheable = n <= 8;
        var has_in = false;
        var has_out = false;
        while n > 0 {
            n -= 1;
            var i = at[n];
            var l0 = 0.0; var l1 = 0.0; var l2 = 0.0; var l3 = 0.0;
            var k: i64 = 0;
            var color = own_col;
            var inset = false;
            while i < end && !(es.vt[i].t == VT_CHAR && es.vt[i].s == ',') {
                let t = es.vt[i];
                if t.t == VT_DIM || t.t == VT_NUM || (t.t == VT_FUNC && css_is_math(es, t.s)) {
                    if t.t == VT_FUNC || (t.t == VT_DIM && t.s != U_PX) { cacheable = false; }
                    let d = css_calc_tok(es, t, fs_for(es, st), 0.0);
                    if k == 0 { l0 = d; } else if k == 1 { l1 = d; } else if k == 2 { l2 = d; } else { l3 = d; }
                    k += 1;
                }
                else if t.t == VT_IDENT && str_eq_ascii(es, t.s, "inset") { inset = true; }
                else { let c = s_color_tok(es, st, t); if c >= 0 { color = c; } }
                i += 1;
            }
            l2 = max(0.0, l2);
            if k < 2 { continue; }
            if inset { has_in = true; } else { has_out = true; }
            items[count] = ParsedShadow { l0: l0, l1: l1, l2: l2, l3: l3, color: color, inset: inset };
            count += 1;
        }
        es.vt.resize(mark);
        if cacheable && count <= 8 {
            sh_cache[cslot].str_id = v.s;
            sh_cache[cslot].start = q.start;
            sh_cache[cslot].len = q.len;
            sh_cache[cslot].gc = es.collections;
            sh_cache[cslot].own = own_col;
            sh_cache[cslot].scheme = scheme;
            sh_cache[cslot].zoom = zoom;
            sh_cache[cslot].n = count;
            sh_cache[cslot].has_in = has_in;
            sh_cache[cslot].has_out = has_out;
            for ci in count { sh_cache[cslot].items[ci] = items[ci]; }
            from_cache = true;
        }
        if within && !has_in { return; }
        if !within && !has_out { return; }
    }
    // under an opaque background, a shadow goes on a little
    let solid = !within && (s_color(es, st, X_BACKGROUND_COLOR) & 255) == 255;
    var hole = s;
    if solid { hole = shape_inset(s, 0.0, 1.0, 1.0, 1.0, 1.0); }
    for idx in count {
        let item = if from_cache { sh_cache[cslot].items[idx] } else { items[idx] };
        let l0 = item.l0; let l1 = item.l1; let l2 = item.l2; let l3 = item.l3;
        let color = item.color; let inset = item.inset;
        if inset != within { continue; }
        let z = es.p_s;
        var spread = l3 * z;
        if inset { spread = 0.0 - spread; }
        var o = shape_outset(s, spread);
        o.x0 += l0 * z; o.x1 += l0 * z; o.y0 += l1 * z; o.y1 += l1 * z;
        let blur = l2 * z;
        let r = max(max(max(o.tl, o.tr), max(o.br, o.bl)), max(max(down_of(o.tl, o.tlv), down_of(o.tr, o.trv)), max(down_of(o.br, o.brv), down_of(o.bl, o.blv))));
        let cx = (o.x0 + o.x1) / 2.0;
        let cy = (o.y0 + o.y1) / 2.0;
        let hw = (o.x1 - o.x0) / 2.0;
        let hh = (o.y1 - o.y0) / 2.0;
        let a = ((color & 255) as f64) / 255.0;
        if a <= 0.0 { continue; }
        // The convolution of an axis-aligned rectangle separates into two
        // 1D integrals. Cache each column once, clipped to the paint area.
        let rect_blur = blur > 0.0 && r == 0.0;
        var reach = blur;
        if rect_blur { reach = blur * 1.5; }
        var rx0 = o.x0 - reach; var ry0 = o.y0 - reach; var rx1 = o.x1 + reach; var ry1 = o.y1 + reach;
        if inset { rx0 = s.x0; ry0 = s.y0; rx1 = s.x1; ry1 = s.y1; }
        let x0 = max(es.cx0, floor(rx0) as! i64);
        let x1 = min(es.cx1, ceil_f(rx1) as! i64);
        let y0 = max(es.cy0, floor(ry0) as! i64);
        let y1 = min(es.cy1, ceil_f(ry1) as! i64);
        if x1 <= x0 || y1 <= y0 { continue; }
        let base = es.cv_cov.len;
        var flat_x0 = x1;
        var flat_x1 = x0;
        if rect_blur {
            for x in x0..x1 {
                let cv = shadow_span((x as f64) + 0.5, o.x0, o.x1, blur);
                es.cv_cov.push(cv);
                if cv == 1.0 {
                    if flat_x0 == x1 { flat_x0 = x; }
                    flat_x1 = x + 1;
                }
            }
            if flat_x0 < flat_x1 {
                // Ensure flat_x0..flat_x1 is a contiguous run of 1.0.
                for x in flat_x0..flat_x1 {
                    if es.cv_cov[base + x - x0] != 1.0 { flat_x0 = x1; flat_x1 = x0; break; }
                }
            }
        }
        let fast_fb = !es.cm_on && !es.in_layer;
        let sr = ((color >> 24) & 255) as! u8;
        let sg = ((color >> 16) & 255) as! u8;
        let sb = ((color >> 8) & 255) as! u8;
        let srf = sr as f64; let sgf = sg as f64; let sbf = sb as f64;
        let blur2 = blur * 2.0;
        let pw = es.pw;
        let hx0_out = hole.x0 - 0.5;
        let hx1_out = hole.x1 + 0.5;
        let hy0_out = hole.y0 - 0.5;
        let hy1_out = hole.y1 + 0.5;
        // For outer shadows, skip the guaranteed interior of `hole` where all
        // 4x4 subsamples have coverage 1.0 (bit-exact with calling shape_cov).
        // For inset shadows, skip the guaranteed interior of `o` where cov == 1.0
        // so (1.0 - cov) == 0.0 (zero shadow alpha).
        let skip_outer = !inset && hole.x1 > hole.x0 + 2.0 && hole.y1 > hole.y0 + 2.0;
        let skip_inset_round = inset && !rect_blur && blur > 0.0 && hw > blur + 1.5 && hh > blur + 1.5;
        let skip_inset_sharp = inset && blur <= 0.0 && o.x1 > o.x0 + 2.0 && o.y1 > o.y0 + 2.0;
        let hr_x = if skip_outer { max(max(hole.tl, hole.tr), max(hole.br, hole.bl)) }
            else if skip_inset_sharp { max(max(o.tl, o.tr), max(o.br, o.bl)) } else { 0.0 };
        let hr_y = if skip_outer { max(max(down_of(hole.tl, hole.tlv), down_of(hole.tr, hole.trv)),
            max(down_of(hole.br, hole.brv), down_of(hole.bl, hole.blv))) }
            else if skip_inset_sharp { max(max(down_of(o.tl, o.tlv), down_of(o.tr, o.trv)),
            max(down_of(o.br, o.brv), down_of(o.bl, o.blv))) } else { 0.0 };
        let in_y0 = if skip_outer { ceil_f(hole.y0 + 1.0) as! i64 }
            else if skip_inset_round { ceil_f(cy - (hh - blur - 0.5)) as! i64 }
            else if skip_inset_sharp { ceil_f(o.y0 + 1.0) as! i64 } else { 0 };
        let in_y1 = if skip_outer { floor(hole.y1 - 1.0) as! i64 }
            else if skip_inset_round { floor(cy + (hh - blur - 0.5)) as! i64 }
            else if skip_inset_sharp { floor(o.y1 - 1.0) as! i64 } else { 0 };
        let mid_y0 = if skip_outer { ceil_f(hole.y0 + hr_y + 1.0) as! i64 }
            else if skip_inset_round { ceil_f(cy - (hh - max(r, blur) - 0.5)) as! i64 }
            else if skip_inset_sharp { ceil_f(o.y0 + hr_y + 1.0) as! i64 } else { 0 };
        let mid_y1 = if skip_outer { floor(hole.y1 - hr_y - 1.0) as! i64 }
            else if skip_inset_round { floor(cy + (hh - max(r, blur) - 0.5)) as! i64 }
            else if skip_inset_sharp { floor(o.y1 - hr_y - 1.0) as! i64 } else { 0 };
        let in_x0 = if skip_outer { ceil_f(hole.x0 + 1.0) as! i64 }
            else if skip_inset_round { ceil_f(cx - (hw - blur - 0.5)) as! i64 }
            else if skip_inset_sharp { ceil_f(o.x0 + 1.0) as! i64 } else { 0 };
        let in_x1 = if skip_outer { floor(hole.x1 - 1.0) as! i64 }
            else if skip_inset_round { floor(cx + (hw - blur - 0.5)) as! i64 }
            else if skip_inset_sharp { floor(o.x1 - 1.0) as! i64 } else { 0 };
        let mid_x0 = if skip_outer { ceil_f(hole.x0 + hr_x + 1.0) as! i64 }
            else if skip_inset_round { ceil_f(cx - (hw - max(r, blur) - 0.5)) as! i64 }
            else if skip_inset_sharp { ceil_f(o.x0 + hr_x + 1.0) as! i64 } else { 0 };
        let mid_x1 = if skip_outer { floor(hole.x1 - hr_x - 1.0) as! i64 }
            else if skip_inset_round { floor(cx + (hw - max(r, blur) - 0.5)) as! i64 }
            else if skip_inset_sharp { floor(o.x1 - hr_x - 1.0) as! i64 } else { 0 };
        // Precompute 1D vertical side-strip alpha for the straight vertical middle
        // of outer rounded shadows where ey <= 0 and x is strictly outside hole.
        let left_end = max(x0, min(x1, floor(hx0_out - 0.5) as! i64 + 1));
        let right_start = min(x1, max(x0, ceil_f(hx1_out - 0.5) as! i64));
        let side_l_n = max(0, left_end - x0);
        let side_r_n = max(0, x1 - right_start);
        var side_la: f64[64] = [0.0; 64];
        var side_ra: f64[64] = [0.0; 64];
        let side_fast = fast_fb && skip_outer && !rect_blur && blur > 0.0 &&
            left_end <= right_start && side_l_n <= 64 && side_r_n <= 64 && mid_y0 < mid_y1;
        let o_vert_y0 = max(mid_y0, ceil_f(cy - (hh - r) - 0.5) as! i64);
        let o_vert_y1 = min(mid_y1, floor(cy + (hh - r) - 0.5) as! i64 + 1);
        let use_side_fast = side_fast && o_vert_y0 < o_vert_y1 && hh > r;
        if use_side_fast {
            for k in side_l_n {
                let ex = abs_f(((x0 + k) as f64) + 0.5 - cx) - hw + r;
                if ex > 0.0 {
                    let t = max(0.0, min(1.0, 0.5 - (ex - r) / blur2));
                    side_la[k] = a * (t * t * (3.0 - 2.0 * t));
                } else {
                    side_la[k] = -1.0;
                }
            }
            for k in side_r_n {
                let ex = abs_f(((right_start + k) as f64) + 0.5 - cx) - hw + r;
                if ex > 0.0 {
                    let t = max(0.0, min(1.0, 0.5 - (ex - r) / blur2));
                    side_ra[k] = a * (t * t * (3.0 - 2.0 * t));
                } else {
                    side_ra[k] = -1.0;
                }
            }
        }
        for y in y0..y1 {
            let py = (y as f64) + 0.5;
            let row_fb = es.fb_at + y * pw * 3;
            var row = 0.0;
            if rect_blur {
                row = shadow_span(py, o.y0, o.y1, blur);
                if !inset && row <= 0.0 { continue; }
            }
            let y_out_hole = !inset && (py < hy0_out || py > hy1_out);
            // Fast horizontal span path for rows strictly outside `hole`.
            if fast_fb && y_out_hole {
                if rect_blur {
                    let ra = a * row;
                    if flat_x0 < flat_x1 {
                        for x in x0..flat_x0 {
                            let ca = ra * es.cv_cov[base + x - x0];
                            if ca > 0.0 {
                                let at = row_fb + x * 3;
                                let dr = es.fb[at] as f64; let dg = es.fb[at + 1] as f64; let db = es.fb[at + 2] as f64;
                                es.fb[at] = fast_trunc(dr + (srf - dr) * ca + 0.5) as! u8;
                                es.fb[at + 1] = fast_trunc(dg + (sgf - dg) * ca + 0.5) as! u8;
                                es.fb[at + 2] = fast_trunc(db + (sbf - db) * ca + 0.5) as! u8;
                            }
                        }
                        fill_span_alpha(es, y, flat_x0, flat_x1, sr, sg, sb, ra);
                        for x in flat_x1..x1 {
                            let ca = ra * es.cv_cov[base + x - x0];
                            if ca > 0.0 {
                                let at = row_fb + x * 3;
                                let dr = es.fb[at] as f64; let dg = es.fb[at + 1] as f64; let db = es.fb[at + 2] as f64;
                                es.fb[at] = fast_trunc(dr + (srf - dr) * ca + 0.5) as! u8;
                                es.fb[at + 1] = fast_trunc(dg + (sgf - dg) * ca + 0.5) as! u8;
                                es.fb[at + 2] = fast_trunc(db + (sbf - db) * ca + 0.5) as! u8;
                            }
                        }
                    } else {
                        for x in x0..x1 {
                            let ca = ra * es.cv_cov[base + x - x0];
                            if ca > 0.0 {
                                let at = row_fb + x * 3;
                                let dr = es.fb[at] as f64; let dg = es.fb[at + 1] as f64; let db = es.fb[at + 2] as f64;
                                es.fb[at] = fast_trunc(dr + (srf - dr) * ca + 0.5) as! u8;
                                es.fb[at + 1] = fast_trunc(dg + (sgf - dg) * ca + 0.5) as! u8;
                                es.fb[at + 2] = fast_trunc(db + (sbf - db) * ca + 0.5) as! u8;
                            }
                        }
                    }
                    continue;
                }
                if blur > 0.0 {
                    let ey = abs_f(py - cy) - hh + r;
                    let d_min = ey - r;
                    if d_min >= blur { continue; }
                    let mid_half = hw - r + min(ey, 0.0);
                    var mx0 = x1;
                    var mx1 = x0;
                    if mid_half > 0.0 {
                        mx0 = max(x0, ceil_f(cx - mid_half - 0.5) as! i64);
                        mx1 = min(x1, (floor(cx + mid_half - 0.5) as! i64) + 1);
                    }
                    let ey_pos = max(ey, 0.0);
                    let ey2 = ey_pos * ey_pos;
                    if mx0 < mx1 {
                        for x in x0..mx0 {
                            let ex = abs_f((x as f64) + 0.5 - cx) - hw + r;
                            let d = if ex <= 0.0 && ey <= 0.0 { max(ex, ey) - r }
                                else if ex <= 0.0 { ey - r }
                                else if ey <= 0.0 { ex - r }
                                else { sqrt(ex * ex + ey2) - r };
                            let t = max(0.0, min(1.0, 0.5 - d / blur2));
                            if t > 0.0 {
                                let ca = a * (t * t * (3.0 - 2.0 * t));
                                let at = row_fb + x * 3;
                                let dr = es.fb[at] as f64; let dg = es.fb[at + 1] as f64; let db = es.fb[at + 2] as f64;
                                es.fb[at] = fast_trunc(dr + (srf - dr) * ca + 0.5) as! u8;
                                es.fb[at + 1] = fast_trunc(dg + (sgf - dg) * ca + 0.5) as! u8;
                                es.fb[at + 2] = fast_trunc(db + (sbf - db) * ca + 0.5) as! u8;
                            }
                        }
                        let t = max(0.0, min(1.0, 0.5 - d_min / blur2));
                        if t > 0.0 { fill_span_alpha(es, y, mx0, mx1, sr, sg, sb, a * (t * t * (3.0 - 2.0 * t))); }
                        for x in mx1..x1 {
                            let ex = abs_f((x as f64) + 0.5 - cx) - hw + r;
                            let d = if ex <= 0.0 && ey <= 0.0 { max(ex, ey) - r }
                                else if ex <= 0.0 { ey - r }
                                else if ey <= 0.0 { ex - r }
                                else { sqrt(ex * ex + ey2) - r };
                            let t = max(0.0, min(1.0, 0.5 - d / blur2));
                            if t > 0.0 {
                                let ca = a * (t * t * (3.0 - 2.0 * t));
                                let at = row_fb + x * 3;
                                let dr = es.fb[at] as f64; let dg = es.fb[at + 1] as f64; let db = es.fb[at + 2] as f64;
                                es.fb[at] = fast_trunc(dr + (srf - dr) * ca + 0.5) as! u8;
                                es.fb[at + 1] = fast_trunc(dg + (sgf - dg) * ca + 0.5) as! u8;
                                es.fb[at + 2] = fast_trunc(db + (sbf - db) * ca + 0.5) as! u8;
                            }
                        }
                    } else {
                        for x in x0..x1 {
                            let ex = abs_f((x as f64) + 0.5 - cx) - hw + r;
                            let d = if ex <= 0.0 && ey <= 0.0 { max(ex, ey) - r }
                                else if ex <= 0.0 { ey - r }
                                else if ey <= 0.0 { ex - r }
                                else { sqrt(ex * ex + ey2) - r };
                            let t = max(0.0, min(1.0, 0.5 - d / blur2));
                            if t > 0.0 {
                                let ca = a * (t * t * (3.0 - 2.0 * t));
                                let at = row_fb + x * 3;
                                let dr = es.fb[at] as f64; let dg = es.fb[at + 1] as f64; let db = es.fb[at + 2] as f64;
                                es.fb[at] = fast_trunc(dr + (srf - dr) * ca + 0.5) as! u8;
                                es.fb[at + 1] = fast_trunc(dg + (sgf - dg) * ca + 0.5) as! u8;
                                es.fb[at + 2] = fast_trunc(db + (sbf - db) * ca + 0.5) as! u8;
                            }
                        }
                    }
                    continue;
                }
            }
            var sx0: i64 = x1;
            var sx1: i64 = x1;
            if (skip_outer || skip_inset_round || skip_inset_sharp) && y >= in_y0 && y < in_y1 {
                if y >= mid_y0 && y < mid_y1 { sx0 = in_x0; sx1 = in_x1; }
                else { sx0 = mid_x0; sx1 = mid_x1; }
            } else if inset && rect_blur && row == 1.0 && flat_x0 < flat_x1 {
                sx0 = flat_x0; sx1 = flat_x1;
            }
            if fast_fb && skip_outer && rect_blur && left_end <= right_start && y >= mid_y0 && y < mid_y1 {
                let lsx0 = max(left_end, min(right_start, sx0));
                let rsx1 = max(lsx0, min(right_start, sx1));
                let ra = a * row;
                for x in x0..left_end {
                    let ca = ra * es.cv_cov[base + x - x0];
                    if ca > 0.0 {
                        let at = row_fb + x * 3;
                        let dr = es.fb[at] as f64; let dg = es.fb[at + 1] as f64; let db = es.fb[at + 2] as f64;
                        es.fb[at] = fast_trunc(dr + (srf - dr) * ca + 0.5) as! u8;
                        es.fb[at + 1] = fast_trunc(dg + (sgf - dg) * ca + 0.5) as! u8;
                        es.fb[at + 2] = fast_trunc(db + (sbf - db) * ca + 0.5) as! u8;
                    }
                }
                for x in left_end..lsx0 {
                    let under = shape_cov(hole, (x as f64) + 0.5, py);
                    if under < 1.0 {
                        let ca = ra * es.cv_cov[base + x - x0] * (1.0 - under);
                        if ca > 0.0 {
                            let at = row_fb + x * 3;
                            let dr = es.fb[at] as f64; let dg = es.fb[at + 1] as f64; let db = es.fb[at + 2] as f64;
                            es.fb[at] = fast_trunc(dr + (srf - dr) * ca + 0.5) as! u8;
                            es.fb[at + 1] = fast_trunc(dg + (sgf - dg) * ca + 0.5) as! u8;
                            es.fb[at + 2] = fast_trunc(db + (sbf - db) * ca + 0.5) as! u8;
                        }
                    }
                }
                for x in rsx1..right_start {
                    let under = shape_cov(hole, (x as f64) + 0.5, py);
                    if under < 1.0 {
                        let ca = ra * es.cv_cov[base + x - x0] * (1.0 - under);
                        if ca > 0.0 {
                            let at = row_fb + x * 3;
                            let dr = es.fb[at] as f64; let dg = es.fb[at + 1] as f64; let db = es.fb[at + 2] as f64;
                            es.fb[at] = fast_trunc(dr + (srf - dr) * ca + 0.5) as! u8;
                            es.fb[at + 1] = fast_trunc(dg + (sgf - dg) * ca + 0.5) as! u8;
                            es.fb[at + 2] = fast_trunc(db + (sbf - db) * ca + 0.5) as! u8;
                        }
                    }
                }
                for x in right_start..x1 {
                    let ca = ra * es.cv_cov[base + x - x0];
                    if ca > 0.0 {
                        let at = row_fb + x * 3;
                        let dr = es.fb[at] as f64; let dg = es.fb[at + 1] as f64; let db = es.fb[at + 2] as f64;
                        es.fb[at] = fast_trunc(dr + (srf - dr) * ca + 0.5) as! u8;
                        es.fb[at + 1] = fast_trunc(dg + (sgf - dg) * ca + 0.5) as! u8;
                        es.fb[at + 2] = fast_trunc(db + (sbf - db) * ca + 0.5) as! u8;
                    }
                }
                continue;
            }
            if use_side_fast && y >= o_vert_y0 && y < o_vert_y1 {
                let lsx0 = max(left_end, min(right_start, sx0));
                let rsx1 = max(lsx0, min(right_start, sx1));
                // Fast precomputed left strip strictly outside hole.
                for k in side_l_n {
                    let ca = side_la[k];
                    if ca > 0.0 {
                        let at = row_fb + (x0 + k) * 3;
                        let dr = es.fb[at] as f64; let dg = es.fb[at + 1] as f64; let db = es.fb[at + 2] as f64;
                        es.fb[at] = fast_trunc(dr + (srf - dr) * ca + 0.5) as! u8;
                        es.fb[at + 1] = fast_trunc(dg + (sgf - dg) * ca + 0.5) as! u8;
                        es.fb[at + 2] = fast_trunc(db + (sbf - db) * ca + 0.5) as! u8;
                    } else if ca < 0.0 {
                        let px = ((x0 + k) as f64) + 0.5;
                        let ex = abs_f(px - cx) - hw + r;
                        let ey = abs_f(py - cy) - hh + r;
                        let d = max(ex, ey) - r;
                        let t = max(0.0, min(1.0, 0.5 - d / blur2));
                        if t > 0.0 {
                            let c2 = a * (t * t * (3.0 - 2.0 * t));
                            let at = row_fb + (x0 + k) * 3;
                            let dr = es.fb[at] as f64; let dg = es.fb[at + 1] as f64; let db = es.fb[at + 2] as f64;
                            es.fb[at] = fast_trunc(dr + (srf - dr) * c2 + 0.5) as! u8;
                            es.fb[at + 1] = fast_trunc(dg + (sgf - dg) * c2 + 0.5) as! u8;
                            es.fb[at + 2] = fast_trunc(db + (sbf - db) * c2 + 0.5) as! u8;
                        }
                    }
                }
                // Narrow transition band [left_end..lsx0) and [rsx1..right_start)
                let ey = abs_f(py - cy) - hh + r;
                for x in left_end..lsx0 {
                    let px = (x as f64) + 0.5;
                    let under = shape_cov(hole, px, py);
                    if under >= 1.0 { continue; }
                    let ex = abs_f(px - cx) - hw + r;
                    let d = if ex <= 0.0 { max(ex, ey) - r } else { ex - r };
                    let t = max(0.0, min(1.0, 0.5 - d / blur2));
                    if t > 0.0 {
                        let ca = a * (t * t * (3.0 - 2.0 * t)) * (1.0 - under);
                        let at = row_fb + x * 3;
                        let dr = es.fb[at] as f64; let dg = es.fb[at + 1] as f64; let db = es.fb[at + 2] as f64;
                        es.fb[at] = fast_trunc(dr + (srf - dr) * ca + 0.5) as! u8;
                        es.fb[at + 1] = fast_trunc(dg + (sgf - dg) * ca + 0.5) as! u8;
                        es.fb[at + 2] = fast_trunc(db + (sbf - db) * ca + 0.5) as! u8;
                    }
                }
                for x in rsx1..right_start {
                    let px = (x as f64) + 0.5;
                    let under = shape_cov(hole, px, py);
                    if under >= 1.0 { continue; }
                    let ex = abs_f(px - cx) - hw + r;
                    let d = if ex <= 0.0 { max(ex, ey) - r } else { ex - r };
                    let t = max(0.0, min(1.0, 0.5 - d / blur2));
                    if t > 0.0 {
                        let ca = a * (t * t * (3.0 - 2.0 * t)) * (1.0 - under);
                        let at = row_fb + x * 3;
                        let dr = es.fb[at] as f64; let dg = es.fb[at + 1] as f64; let db = es.fb[at + 2] as f64;
                        es.fb[at] = fast_trunc(dr + (srf - dr) * ca + 0.5) as! u8;
                        es.fb[at + 1] = fast_trunc(dg + (sgf - dg) * ca + 0.5) as! u8;
                        es.fb[at + 2] = fast_trunc(db + (sbf - db) * ca + 0.5) as! u8;
                    }
                }
                for k in side_r_n {
                    let ca = side_ra[k];
                    if ca > 0.0 {
                        let at = row_fb + (right_start + k) * 3;
                        let dr = es.fb[at] as f64; let dg = es.fb[at + 1] as f64; let db = es.fb[at + 2] as f64;
                        es.fb[at] = fast_trunc(dr + (srf - dr) * ca + 0.5) as! u8;
                        es.fb[at + 1] = fast_trunc(dg + (sgf - dg) * ca + 0.5) as! u8;
                        es.fb[at + 2] = fast_trunc(db + (sbf - db) * ca + 0.5) as! u8;
                    } else if ca < 0.0 {
                        let px = ((right_start + k) as f64) + 0.5;
                        let ex = abs_f(px - cx) - hw + r;
                        let d = max(ex, ey) - r;
                        let t = max(0.0, min(1.0, 0.5 - d / blur2));
                        if t > 0.0 {
                            let c2 = a * (t * t * (3.0 - 2.0 * t));
                            let at = row_fb + (right_start + k) * 3;
                            let dr = es.fb[at] as f64; let dg = es.fb[at + 1] as f64; let db = es.fb[at + 2] as f64;
                            es.fb[at] = fast_trunc(dr + (srf - dr) * c2 + 0.5) as! u8;
                            es.fb[at + 1] = fast_trunc(dg + (sgf - dg) * c2 + 0.5) as! u8;
                            es.fb[at + 2] = fast_trunc(db + (sbf - db) * c2 + 0.5) as! u8;
                        }
                    }
                }
                continue;
            }
            let ey = abs_f(py - cy) - hh + r;
            let ey_pos = max(ey, 0.0);
            let ey2 = ey_pos * ey_pos;
            var x = x0;
            while x < x1 {
                if x >= sx0 && x < sx1 { x = sx1; continue; }
                let px = (x as f64) + 0.5;
                var under = 0.0;
                if inset {
                    under = 1.0 - shape_cov(hole, px, py);
                } else if !y_out_hole && px >= hx0_out && px <= hx1_out {
                    under = shape_cov(hole, px, py);
                }
                if under >= 1.0 { x += 1; continue; }
                var cov = 0.0;
                if rect_blur { cov = row * es.cv_cov[base + x - x0]; }
                else if blur <= 0.0 { if o.x1 > o.x0 && o.y1 > o.y0 { cov = shape_cov(o, px, py); } }
                else {
                    // Signed distance to the rounded shadow rectangle.
                    let ex = abs_f(px - cx) - hw + r;
                    let d = if ex <= 0.0 && ey <= 0.0 { max(ex, ey) - r }
                        else if ex <= 0.0 { ey - r }
                        else if ey <= 0.0 { ex - r }
                        else { sqrt(ex * ex + ey2) - r };
                    let t = max(0.0, min(1.0, 0.5 - d / blur2));
                    cov = t * t * (3.0 - 2.0 * t);
                }
                if inset { cov = 1.0 - cov; }
                if cov > 0.0 {
                    let ca = a * cov * (1.0 - under);
                    if fast_fb {
                        let at = row_fb + x * 3;
                        let dr = es.fb[at] as f64; let dg = es.fb[at + 1] as f64; let db = es.fb[at + 2] as f64;
                        es.fb[at] = fast_trunc(dr + (srf - dr) * ca + 0.5) as! u8;
                        es.fb[at + 1] = fast_trunc(dg + (sgf - dg) * ca + 0.5) as! u8;
                        es.fb[at + 2] = fast_trunc(db + (sbf - db) * ca + 0.5) as! u8;
                    } else {
                        blend(es, x, y, color, ca);
                    }
                }
                x += 1;
            }
        }
        es.cv_cov.resize(base);
    }
}
// Background, border and shadow of box b drawn at a document rectangle.
fn draw_decor(es: Es&, b: i64, x: f64, y: f64, w: f64, h: f64, left_open: bool, right_open: bool) {
    let leg = bx_leg(es, b);
    let off = bx_leg_off(es, b);
    let legend = legend_of(es, b);
    if legend < 0 { decor(es, b, x, y, w, h, left_open, right_open, -1); return; }
    // Layout reserves extra space at block start for the caption. Paint
    // the actual border centered on it, using the physical side after rotation.
    let axis = writing_axis(s_kw(es, es.boxes[b].st, X_WRITING_MODE));
    if axis == 0 {
        let start = bx_bt(es, b);
        bx_set_bt(es, b, start - leg);
        decor(es, b, x, y + off, w, h - off, left_open, right_open, legend);
        bx_set_bt(es, b, start);
    } else if axis > 0 {
        let start = bx_bl(es, b);
        bx_set_bl(es, b, start - leg);
        decor(es, b, x + off, y, w - off, h, left_open, right_open, legend);
        bx_set_bl(es, b, start);
    } else {
        let start = bx_br(es, b);
        bx_set_br(es, b, start - leg);
        decor(es, b, x, y, w - off, h, left_open, right_open, legend);
        bx_set_br(es, b, start);
    }
}
// A uniform opaque border hides the fill under its outer arc. Painting
// two antialiased copies of that arc lets the fill show through. For
// concentric circles at least one device pixel apart, paint the outer
// silhouette once in the border color, then fill the padding box.
fn solid_round_box(es: Es&, b: i64, s: const Shape&) -> bool {
    let q = es.boxes[b]; let st = q.st;
    let w = lb_bt(es, q);
    if w <= 0.0 || lb_br(es, q) != w || lb_bb(es, q) != w || lb_bl(es, q) != w { return false; }
    if s.tlk != 1.0 || s.trk != 1.0 || s.brk != 1.0 || s.blk != 1.0 ||
        s.tl != s.tlv || s.tr != s.trv || s.br != s.brv || s.bl != s.blv { return false; }
    if q.kind != BX_BLOCK || q.bare || b == es.canvas_box || es.cm_on ||
        sv(es, st, X_BOX_SHADOW).k == CV_STR || sv(es, st, X_BORDER_IMAGE_SOURCE).k == CV_STR ||
        sv(es, st, X_BACKGROUND_IMAGE).k == CV_STR || named_box(es, st, X_BACKGROUND_CLIP, 0) != 0 { return false; }
    let fill = s_color(es, st, X_BACKGROUND_COLOR);
    let edge = s_color(es, st, X_BORDER_TOP_COLOR);
    if (fill & 255) != 255 || (edge & 255) != 255 { return false; }
    for j in 4 {
        if s_kw(es, st, X_BORDER_TOP_STYLE + j) != W_SOLID || s_color(es, st, X_BORDER_TOP_COLOR + j) != edge { return false; }
    }
    let d = max(1.0, floor(w * es.p_s));
    fill_shape(es, s, edge, 1.0);
    let inner = shape_inset(s, 0.0, d, d, d, d);
    if inner.x1 > inner.x0 && inner.y1 > inner.y0 { fill_shape(es, inner, fill, 1.0); }
    return true;
}
// The same, with a legend on the border.
fn decor(es: Es&, b: i64, x: f64, y: f64, w: f64, h: f64, left_open: bool, right_open: bool, legend: i64) {
    let q = es.boxes[b];
    let st = q.st;
    if w <= 0.0 && h <= 0.0 { return; }
    if !es.record_spans && sv(es, st, X_BORDER_SHAPE).k != CV_STR && sv(es, st, X_BOX_SHADOW).k != CV_STR &&
        (b == es.canvas_box || ((s_color(es, st, X_BACKGROUND_COLOR) & 255) == 0 && sv(es, st, X_BACKGROUND_IMAGE).k != CV_STR)) &&
        lb_bt(es, q) == 0.0 && lb_br(es, q) == 0.0 && lb_bb(es, q) == 0.0 && lb_bl(es, q) == 0.0 &&
        sv(es, st, X_BORDER_IMAGE_SOURCE).k != CV_STR && s_kw(es, st, X_OUTLINE_STYLE) == W_NONE {
        return;
    }
    if sv(es, st, X_BORDER_SHAPE).k == CV_STR {
        let r = Rect { x: x, y: y, w: w, h: h };
        let paths = border_paths(es, b, r);
        let outer, inner, side, ok = rounded_edges(es, st, paths);
        // Stroke simple curves once, sharing the SVG antialiasing of the
        // fill and stroke. Shadows and outlines use offset contours below.
        let stroke = ok && paths.count == 1 && paths.width > 0.0 && outer.x1 > outer.x0 &&
            (str_eq_ascii(es, paths.funcs[0].s, "circle") || str_eq_ascii(es, paths.funcs[0].s, "ellipse")) &&
            sv(es, st, X_BACKGROUND_IMAGE).k != CV_STR && sv(es, st, X_BOX_SHADOW).k != CV_STR &&
            s_kw(es, st, X_OUTLINE_STYLE) == W_NONE;
        if !es.record_spans && (paths.vector || stroke) {
            draw_vector_border(es, st, paths);
            return;
        }
        if ok {
            let edge = device_contour(es, outer);
            let hole = device_contour(es, inner);
            if es.record_spans { es.span_failed = true; return; }
            draw_shadow(es, st, edge, false);
            if b != es.canvas_box && hole.x0 < hole.x1 && hole.y0 < hole.y1 { draw_backgrounds(es, b, edge, r); }
            if sv(es, st, X_BOX_SHADOW).k == CV_STR { draw_shadow(es, st, hole, true); }
            if !q.bare && q.kind != BX_COL {
                fill_ring(es, edge, hole, s_color(es, st, X_BORDER_TOP_COLOR + side), 1.0);
                draw_outline(es, st, edge);
            }
            return;
        }
    }
    var s = box_shape(es, b, x, y, w, h);
    if left_open { s.tl = 0.0; s.bl = 0.0; s.tlv = 0.0; s.blv = 0.0; }
    if right_open { s.tr = 0.0; s.br = 0.0; s.trv = 0.0; s.brv = 0.0; }
    if es.record_spans { span_decor(es, b, s, left_open, right_open, legend); return; }
    draw_shadow(es, st, s, false);
    if native_look(es, b) { draw_native(es, b, s); draw_outline(es, st, s); return; }
    if legend < 0 && !left_open && !right_open && is_round(s) && solid_round_box(es, b, s) {
        if !late_outline(es, b) { draw_outline(es, st, s); }
        return;
    }
    if b != es.canvas_box { draw_backgrounds(es, b, s, Rect { x: x, y: y, w: w, h: h }); }
    if sv(es, st, X_BOX_SHADOW).k == CV_STR { let n = shape_inset(s, 0.0, r0(lb_bt(es, q) * es.p_s), r0(lb_br(es, q) * es.p_s), r0(lb_bb(es, q) * es.p_s), r0(lb_bl(es, q) * es.p_s)); draw_shadow(es, st, n, true); }
    // borders
    if q.bare || q.kind == BX_COL { return; }
    let bt = lb_bt(es, q) * es.p_s; let br = lb_br(es, q) * es.p_s; let bb = lb_bb(es, q) * es.p_s; let bl = lb_bl(es, q) * es.p_s;
    var dt = bt; var dr = br; var db = bb; var dl = bl;
    if dt > 0.0 { dt = max(1.0, floor(dt)); } if dr > 0.0 { dr = max(1.0, floor(dr)); }
    if db > 0.0 { db = max(1.0, floor(db)); } if dl > 0.0 { dl = max(1.0, floor(dl)); }
    if left_open { dl = 0.0; }
    if right_open { dr = 0.0; }
    let ws: f64[4] = [dt, dr, db, dl];
    if draw_border_image(es, st, s, ws[..]) {}
    else if dt > 0.0 || dr > 0.0 || db > 0.0 || dl > 0.0 {
        var f = Sides { w: [dt, dr, db, dl] };
        for j in 4 { f.k[j] = s_kw(es, st, X_BORDER_TOP_STYLE + j); f.c[j] = s_color(es, st, X_BORDER_TOP_COLOR + j); }
        if legend >= 0 {
            let x0, y0, x1, y1 = gap_rect(es, legend, s, f);
            let held = gap_keep(es, x0, y0, x1, y1);
            draw_sides(es, f, s);
            gap_back(es, held, x0, y0, x1, y1);
        } else { draw_sides(es, f, s); }
    }
    if !late_outline(es, b) { draw_outline(es, st, s); }
}
// Cut through the full block-start border even when thicker than the caption.
fn gap_rect(es: Es&, c: i64, s: const Shape&, f: const Sides&) -> i64, i64, i64, i64 {
    let k = es.boxes[c];
    // The border gap stays where layout placed the legend, before
    // relative offsets or transforms. Negative margins can reach a side.
    let p = es.boxes[k.parent];
    let x = p.ax + k.x;
    let y = p.ay + k.y;
    var l = dev_x(es, x); var r = dev_x(es, x + k.w);
    var t = dev_y(es, y); var d = dev_y(es, y + k.h);
    let axis = writing_axis(s_kw(es, p.st, X_WRITING_MODE));
    if axis == 0 { t = min(t, s.y0); d = max(d, s.y0 + f.w[0]); }
    else if axis > 0 { l = min(l, s.x0); r = max(r, s.x0 + f.w[3]); }
    else { l = min(l, s.x1 - f.w[1]); r = max(r, s.x1); }
    let x0 = max(es.cx0, r0(l) as! i64); let y0 = max(es.cy0, r0(t) as! i64);
    let x1 = min(es.cx1, r0(r) as! i64); let y1 = min(es.cy1, r0(d) as! i64);
    return x0, y0, max(x0, x1), max(y0, y1);
}
fn gap_keep(es: Es&, x0: i64, y0: i64, x1: i64, y1: i64) -> i64 {
    let at = es.gap_px.len;
    for y in y0..y1 { for x in x0..x1 {
        let i = y * es.pw + x;
        for k in 3 { let v = es.fb[es.fb_at + i * 3 + k]; es.gap_px.push(v); }
        var a: u8 = 255;
        if es.in_layer { a = es.la[es.la_at + i]; }
        es.gap_px.push(a);
    } }
    return at;
}
fn gap_back(es: Es&, held: i64, x0: i64, y0: i64, x1: i64, y1: i64) {
    var j = held;
    for y in y0..y1 { for x in x0..x1 {
        let i = y * es.pw + x;
        for k in 3 { let v = es.gap_px[j + k]; es.fb[es.fb_at + i * 3 + k] = v; }
        if es.in_layer { let a = es.gap_px[j + 3]; es.la[es.la_at + i] = a; }
        j += 4;
    } }
    es.gap_px.resize(held);
}
// Does a control look as the browser makes it, not having been given a border
// or a background of its own?
fn native_look(es: Es&, b: i64) -> bool {
    let q = es.boxes[b];
    if q.node < 0 || q.anon || es.nodes[q.node].ns != 0 { return false; }
    let nm = es.nodes[q.node].name;
    // A list box uses its CSS border, even when the author squares
    // the default corners. Only the drop-down uses a native face.
    if nm == A_SELECT && q.kind != BX_REPL { return false; }
    let btn = nm == A_BUTTON || q.kind == BX_REPL && (q.ctl == CT_BUTTON || q.ctl == CT_COLOR);
    if !btn && nm != A_SELECT && !(q.kind == BX_REPL && (q.ctl == CT_TEXT || q.ctl == CT_AREA)) { return false; }
    if s_kw(es, q.st, X_APPEARANCE) == W_NONE || nm != A_SELECT && es.styles[q.st].dressed != 0 { return false; }
    var wide = 2.0;
    if nm == A_SELECT || q.ctl == CT_COLOR || q.ctl == CT_AREA { wide = 1.0; }
    let one = wide == 1.0;
    wide = max(1.0, floor(wide * st_zoom(es, q.st)));
    if lb_bt(es, q) != wide || lb_br(es, q) != wide || lb_bb(es, q) != wide || lb_bl(es, q) != wide { return false; }
    let style = s_kw(es, q.st, X_BORDER_TOP_STYLE);
    if one && style != W_SOLID || !one && btn && style != W_OUTSET || !one && !btn && style != W_INSET { return false; }
    for i in 4 {
        if s_kw(es, q.st, X_BORDER_TOP_STYLE + i) != style { return false; }
        let c = s_color(es, q.st, X_BORDER_TOP_COLOR + i);
        if c != GREY && !(btn && c == 0x000000FF) && c / 256 != 0x767676 { return false; }
        let r = sv(es, q.st, X_BORDER_TOP_LEFT_RADIUS + i);
        if r.k != CV_LEN || r.a != 0.0 || r.b != 0.0 { return false; }
    }
    if sv(es, q.st, X_BACKGROUND_IMAGE).k == CV_STR { return false; }
    let g = s_color(es, q.st, X_BACKGROUND_COLOR);
    if btn || nm == A_SELECT { return g / 256 == 0xEFEFEF; }
    return g == WHITE || g / 256 == 0xEFEFEF && g % 256 < 255;
}
fn draw_native(es: Es&, b: i64, s: const Shape&) {
    let q = es.boxes[b];
    let off = node_disabled(es, q.node);
    var line = GREY;
    var face = WHITE;
    if off { line = 0xD0D0D0FF; face = 0xF8F8F8FF; }
    let z = max(1.0, es.p_s);
    if es.nodes[q.node].name == A_BUTTON || q.kind == BX_REPL && (q.ctl == CT_BUTTON || q.ctl == CT_COLOR) {
        if !off {
            face = 0xEFEFEFFF;
            if es.hover >= 0 && node_contains(es, q.node, es.hover) { face = 0xE5E5E5FF; line = 0x4F4F4FFF; }
        }
        native_face(es, s, 2.0 * es.p_s, z, face, line);
        return;
    }
    if !off && es.hover >= 0 && node_contains(es, q.node, es.hover) && q.kind == BX_REPL { line = 0x4F4F4FFF; }
    fill_rect(es, s.x0 + z, s.y0, s.x1 - z, s.y1, line, 1.0);
    fill_rect(es, s.x0, s.y0 + z, s.x0 + z, s.y1 - z, line, 1.0);
    fill_rect(es, s.x1 - z, s.y0 + z, s.x1, s.y1 - z, line, 1.0);
    fill_rect(es, s.x0 + z, s.y0 + z, s.x1 - z, s.y1 - z, face, 1.0);
}
// A face with a line around it and round corners.
fn native_face(es: Es&, s: const Shape&, r: f64, z: f64, face: i64, line: i64) {
    let o = Shape { x0: s.x0, y0: s.y0, x1: s.x1, y1: s.y1, tl: r, tr: r, br: r, bl: r };
    let k = max(0.0, r - z);
    let i = Shape { x0: s.x0 + z, y0: s.y0 + z, x1: s.x1 - z, y1: s.y1 - z, tl: k, tr: k, br: k, bl: k };
    fill_shape(es, i, face, 1.0);
    fill_ring(es, o, i, line, 1.0);
}
// Clip the fill at the current value, preserving the rounded start.
fn fill_track(es: Es&, track: const Shape&, f: f64, vertical: bool, reverse: bool, color: i64) {
    if f <= 0.0 { return; }
    var e = track;
    if f < 1.0 {
        if vertical {
            let part = (e.y1 - e.y0) * f;
            if reverse { e.y0 = e.y1 - part; e.tl = 0.0; e.tr = 0.0; }
            else { e.y1 = e.y0 + part; e.bl = 0.0; e.br = 0.0; }
        } else {
            let part = (e.x1 - e.x0) * f;
            if reverse { e.x0 = e.x1 - part; e.tl = 0.0; e.bl = 0.0; }
            else { e.x1 = e.x0 + part; e.tr = 0.0; e.br = 0.0; }
        }
    }
    fill_shape(es, e, color, 1.0);
}
fn draw_track(es: Es&, s: const Shape&, f: f64, vertical: bool, reverse: bool, face: i64, full: i64) {
    let r = (if vertical { s.x1 - s.x0 } else { s.y1 - s.y0 }) / 2.0;
    let o = Shape { x0: s.x0, y0: s.y0, x1: s.x1, y1: s.y1, tl: r, tr: r, br: r, bl: r };
    fill_shape(es, o, face, 1.0);
    fill_track(es, o, f, vertical, reverse, full);
    let z = max(1.0, es.p_s);
    let k = max(0.0, r - z);
    let i = Shape { x0: s.x0 + z, y0: s.y0 + z, x1: s.x1 - z, y1: s.y1 - z, tl: k, tr: k, br: k, bl: k };
    fill_ring(es, o, i, 0x76767680, 1.0);
}
const INK: i64 = 0x000000FF;
const GREY: i64 = 0x767676FF;
const BLUE: i64 = 0x0075FFFF;
const WHITE: i64 = 0xFFFFFFFF;

// A line of a control's text, between x and x + w.
fn draw_control_line(es: Es&, b: i64, lo: i64, n: i64, offset: i64, x: f64, w: f64, y: f64, c: i64, soft: bool, length: i64, para: ControlParagraph&) {
    let q = es.boxes[b];
    let st = q.st;
    let rtl, width, shift, gaps = control_line_position(es,st,lo,n,w,soft,lo-offset,length,para);
    let at = x + shift;
    // Paint the marker over the end of the editor's visual line. Keep
    // the full value for scroll geometry, caret movement and selection.
    if width > w + 0.02 && (q.ctl == CT_BUTTON ||
        es.focus != q.node && nd_sx(es,q.node) == 0.0 && (field_axis(es, q) == 0 || nd_sy(es,q.node) == 0.0)) {
        let dots = overflow_mark(es,st);
        if dots >= 0 {
            let face = style_face(es,st);
            let fs = s_fs(es,st);
            let gap = s_len(es,st,X_LETTER_SPACING,0.0);
            let mw = mark_width(es,dots,face,fs);
            let keep, used = overflow_fit(es,face,fs,gap,lo,n,w-mw,rtl,true);
            let start = if rtl { n-keep } else { 0 };
            let left = if rtl { at+width-used } else { at };
            draw_control_run(es,b,lo+start,keep,offset,left,used,y,c,rtl);
            if dots != NO_MARK {
                let pos = es.ltext.len;
                mark_visual(es,dots,rtl);
                let axis = field_axis(es, q);
                let from = if rtl { left-mw } else { left+used };
                draw_glyph_run(es,st,pos,es.ltext.len-pos,if axis == 2 { -from } else { from },y,c,1.0,0.0,axis != 0);
                es.ltext.resize(pos);
            }
            return;
        }
    }
    if gaps.add == 0.0 {
        draw_control_run(es,b,lo,n,offset,at,width,y,c,rtl);
        return;
    }
    // Leave expanded spaces as separate fragments so selections cover
    // their whole advance. The bidi map relates visual runs to the value.
    let face = style_face(es,st);
    let fs = s_fs(es,st);
    let sp = s_len(es,st,X_LETTER_SPACING,0.0);
    var i: i64 = 0;
    var pos = at;
    while i < n {
        let gap = control_gap(es,gaps,lo,i);
        var end = i+1;
        if !gap {
            while end < n && !control_gap(es,gaps,lo,end) {
                if es.bd_v.len > 0 && es.bd_k[end] != es.bd_k[i] { break; }
                end += 1;
            }
        }
        let advance = text_width(es,face,fs,sp,lo+i,end-i) + (if gap { gaps.add } else { 0.0 });
        let rev = es.bd_v.len > 0 && es.bd_k[i] % 2 == 1;
        let start = if es.bd_v.len > 0 { es.bd_v[if rev { end-1 } else { i }] } else { i };
        draw_control_run(es,b,lo+i,end-i,offset+start,pos,advance,y,c,rev);
        pos += advance;
        i = end;
    }
}
fn draw_control_run(es: Es&, b: i64, lo: i64, n: i64, offset: i64, at: f64, width: f64, y: f64, c: i64, rtl: bool) {
    let q = es.boxes[b];
    let st = q.st;
    let chosen = dict_or(es.sel_at, q.node, -1);
    let hi = if es.hi_spans.len > 0 { dict_or(es.hi_at, q.node, -1) } else { -1 };
    if (hi >= 0 || chosen >= 0) && n > 0 {
        // Form controls do not expose their text nodes. Describe this
        // wrapped line in value coordinates for the ordinary text painter.
        let face = style_face(es, st);
        let fs = s_fs(es, st);
        let asc = face_asc(es, face, fs);
        var f = Frag { k: 1, box: b as i32, x: at - q.ax, y: y - asc - q.ay, w: width,
            h: asc + face_desc(es, face, fs), base: y - q.ay, s: lo as i32, n: n as i32,
            d0: offset as i32, dn: n as i32, rev: rtl };
        let axis = field_axis(es, q);
        if axis != 0 {
            f.x = y - (if axis == 2 { asc } else { face_desc(es, face, fs) }) - q.ax;
            f.y = (if axis == 2 { -at - width } else { at }) - q.ay;
            f.w = f.h; f.h = width; f.base = y - q.ax;
        }
        let sa, sz = chosen_part(es, f, q.node);
        let fi = es.frags.len;
        es.frags.push(f);
        let drawn = draw_highlights(es, fi, hi, q.ax + f.x, q.ay + f.y, sa, sz);
        es.frags.resize(fi);
        if drawn { return; }
        if sz > sa { fill_text_part(es, f, q.ax + f.x, q.ay + f.y, sa, sz, CHOSEN); }
    }
    let axis = field_axis(es, q);
    draw_glyph_run(es, st, lo, n, if axis == 2 { -at } else { at }, y, c, 1.0, 0.0, axis != 0);
    if es.has_emphasis && q.ctl == CT_AREA && n > 0 {
        draw_emphasis(es, st, b, lo, n, at, y, c, 1.0, false);
    }
}
// The colour behind selected text.
const CHOSEN: i64 = 0x3390FFFF;
// Which units of fragment f, of text node n, are selected.
fn chosen_part(es: const Es&, f: const Frag&, n: i64) -> i64, i64 {
    if f.cut < -1 {
        let cut = es.overflow_cuts[-2 - f.cut];
        let sel = dict_or(es.sel_at, cut.node, -1);
        let pos = cut.pos;
        if sel >= 0 && es.sel_lo[sel] <= pos && es.sel_hi[sel] > pos { return 0, f.n; }
        return 0, 0;
    }
    let i = dict_or(es.sel_at, n, -1);
    if i < 0 { return 0, 0; }
    let lo = max(0, es.sel_lo[i] - (f.d0 as i64));
    return lo, max(lo, min(f.n as i64, es.sel_hi[i] - (f.d0 as i64)));
}
// Paint and measure exactly the same part of a shaped fragment, including
// the edge of a justified space and reversed runs in vertical writing.
// A replaced field's inner editor can have a different writing mode
// from the line that contains the field.
fn vertical_run(es: const Es&, q: const LBox&) -> bool {
    if q.ctl == CT_TEXT { return writing_axis(s_kw(es, q.st, X_WRITING_MODE)) != 0; }
    return q.vertical_stack;
}
fn part_bounds(es: Es&, f: Frag, sa: i64, sz: i64) -> f64, f64 {
    let q = es.boxes[f.box];
    let face = style_face(es, q.st);
    let fs = s_fs(es, q.st);
    let sp = s_len(es, q.st, X_LETTER_SPACING, 0.0);
    let extent = if vertical_run(es, q) { f.h } else { f.w };
    let orient = if vertical_run(es, q) { run_orientation(es, q.st) } else { -1 };
    var xa = line_width(es, orient, face, fs, sp, f.s, sa);
    var xz = line_width(es, orient, face, fs, sp, f.s, sz);
    if sz == f.n { xz = extent; }
    let up = vertical_run(es, q) && s_kw(es, q.st, X_WRITING_MODE) == W_SIDEWAYS_LR;
    if f.rev != up { let t = xa; xa = extent - xz; xz = extent - t; }
    return xa, xz;
}
fn fill_text_part(es: Es&, f: Frag, x: f64, y: f64, sa: i64, sz: i64, color: i64) {
    let q = es.boxes[f.box];
    let xa, xz = part_bounds(es, f, sa, sz);
    if vertical_run(es, q) { fill_rect(es, dev_x(es, x), dev_y(es, y + xa), dev_x(es, x + f.w), dev_y(es, y + xz), color, 1.0); }
    else { fill_rect(es, dev_x(es, x + xa), dev_y(es, y), dev_x(es, x + xz), dev_y(es, y + f.h), color, 1.0); }
}
fn highlight_lines(es: Es&, fi: i64, x: f64, mark: i64, count: i64, through: bool) {
    let f = visible_fragment(es, fi);
    let q = es.boxes[f.box];
    if !vertical_run(es, q) {
        draw_lines(es, fi, x, through);
        for i in count {
            let v = es.hi_parts[mark + count - i - 1];
            if v.st.st >= 0 && sv(es, v.st.st, X_TEXT_DECORATION_LINE).a > 0.0 {
                let left, right = part_bounds(es, f, v.lo, v.hi);
                draw_line_part(es, v.st.st, fi, fi, x, left, right, through, -1);
            }
        }
    }
}
// Overlay backgrounds in registration/priority order. Clip the original
// glyph run for each foreground interval instead of reshaping substrings.
fn draw_highlights(es: Es&, fi: i64, first: i64, x: f64, y: f64, sa: i64, sz: i64) -> bool {
    let f = visible_fragment(es, fi);
    let q = es.boxes[f.box];
    let mark = es.hi_parts.len;
    var chosen = sz > sa && s_kw(es, q.st, X_USER_SELECT) != W_NONE;
    if chosen {
        let selection = highlight_style(es, q.st, atom(es, "selection"));
        if selection.st >= 0 {
            es.hi_parts.push(HighlightPart { lo: sa, hi: sz, st: selection });
            chosen = !selection.fg && !selection.bg;
        }
    }
    var at = first;
    while at >= 0 {
        let v = es.hi_spans[at];
        let a = max(0, v.lo - (f.d0 as i64));
        let b = min(f.n as i64, v.hi - (f.d0 as i64));
        if b > a {
            let h = highlight_style(es, q.st, v.pe);
            // Paint the UA color pair only when neither color was specified.
            // These colors are not author declarations in computed style.
            let ua = !h.fg && !h.bg && str_eq_ascii(es, v.pe, "target-text");
            if h.st >= 0 || ua { es.hi_parts.push(HighlightPart { lo: a, hi: b, st: h, default_target: ua }); }
        }
        at = v.next;
    }
    let count = es.hi_parts.len - mark;
    if count == 0 { return false; }
    for i in count {
        let v = es.hi_parts[mark + count - i - 1];
        if v.default_target { fill_text_part(es, f, x, y, v.lo, v.hi, 0xE9D2FDFF); }
        else if v.st.bg {
            let color = s_color(es, v.st.st, X_BACKGROUND_COLOR);
            if (color & 255) != 0 { fill_text_part(es, f, x, y, v.lo, v.hi, color); }
        }
    }
    if chosen { fill_text_part(es, f, x, y, sa, sz, CHOSEN); }
    let base_x = if vertical_run(es, q) { q.ax + f.base } else { x };
    let base_y = if vertical_run(es, q) { y } else { q.ay + f.base };
    draw_text_shadows(es, f, base_x, base_y, fi);
    highlight_lines(es, fi, x, mark, count, false);
    let c0 = es.cx0; let c1 = es.cx1; let d0 = es.cy0; let d1 = es.cy1;
    var start: i64 = 0;
    while start < f.n {
        var end = f.n as i64;
        var fg: i64 = -1;
        var shadow: i64 = -1;
        for i in count {
            let v = es.hi_parts[mark + i];
            if !v.st.fg && !v.st.shadow && !v.default_target { continue; }
            if v.lo > start { end = min(end, v.lo); }
            else if v.hi > start {
                end = min(end, v.hi);
                if v.default_target && fg == -1 { fg = -2; }
                if v.st.fg && fg == -1 { fg = v.st.st; }
                if v.st.shadow && shadow < 0 { shadow = v.st.st; }
            }
        }
        if start > 0 || end < f.n {
            let l, r = part_bounds(es, f, start, end);
            let extent = if vertical_run(es, q) { f.h } else { f.w };
            if vertical_run(es, q) {
                if l > 0.0 { es.cy0 = max(d0, r0(dev_y(es, y + l)) as! i64); }
                if r < extent { es.cy1 = min(d1, r0(dev_y(es, y + r)) as! i64); }
            } else {
                if l > 0.0 { es.cx0 = max(c0, r0(dev_x(es, x + l)) as! i64); }
                if r < extent { es.cx1 = min(c1, r0(dev_x(es, x + r)) as! i64); }
            }
        }
        if es.cx1 > es.cx0 && es.cy1 > es.cy0 {
            if shadow >= 0 { draw_shadows_at(es, shadow, f, base_x, base_y); }
            let color = if fg == -2 { 0x000000FF } else { s_color_own(es, if fg >= 0 { fg } else { q.st as i64 }) };
            draw_oriented_run(es, q.st, f, base_x, base_y, color);
        }
        es.cx0 = c0; es.cx1 = c1; es.cy0 = d0; es.cy1 = d1;
        start = end;
    }
    highlight_lines(es, fi, x, mark, count, true);
    es.hi_parts.resize(mark);
    return true;
}
// A location pin, camera or download arrow, in a 24-unit square.
fn permission_icon(es: Es&, tag: i64, x: f64, y: f64, size: f64, color: i64) {
    if size <= 0.0 || size * es.p_s > 1024.0 { return; }
    let u = size / 24.0;
    let start = path_start(es);
    if tag == A_GEOLOCATION {
        path_move(es, x + 12.0*u, y + 22.0*u);
        path_quad(es, x + 4.0*u, y + 14.0*u, x + 4.0*u, y + 10.0*u);
        path_cube(es, x + 4.0*u, y - 0.67*u, x + 20.0*u, y - 0.67*u, x + 20.0*u, y + 10.0*u);
        path_quad(es, x + 20.0*u, y + 14.0*u, x + 12.0*u, y + 22.0*u);
        path_close(es);
        // Reverse the inner contour to leave the background visible.
        path_move(es, x + 12.0*u, y + 19.0*u);
        path_quad(es, x + 18.0*u, y + 13.0*u, x + 18.0*u, y + 10.0*u);
        path_cube(es, x + 18.0*u, y + 2.0*u, x + 6.0*u, y + 2.0*u, x + 6.0*u, y + 10.0*u);
        path_quad(es, x + 6.0*u, y + 13.0*u, x + 12.0*u, y + 19.0*u);
        path_close(es);
        path_ellipse(es, x + 12.0*u, y + 10.0*u, 2.0*u, 2.0*u);
    } else if tag == A_USERMEDIA {
        path_rect(es, x + 2.0*u, y + 4.0*u, 15.0*u, 16.0*u);
        path_rect(es, x + 15.0*u, y + 6.0*u, -11.0*u, 12.0*u);
        path_move(es, x + 17.0*u, y + 10.0*u);
        path_line(es, x + 22.0*u, y + 6.0*u);
        path_line(es, x + 22.0*u, y + 18.0*u);
        path_line(es, x + 17.0*u, y + 14.0*u);
        path_close(es);
    } else {
        path_rect(es, x + 2.0*u, y + 4.0*u, 2.0*u, 16.0*u);
        path_rect(es, x + 4.0*u, y + 4.0*u, 8.0*u, 2.0*u);
        path_rect(es, x + 4.0*u, y + 18.0*u, 18.0*u, 2.0*u);
        path_rect(es, x + 20.0*u, y + 15.0*u, 2.0*u, 3.0*u);
        path_rect(es, x + 8.0*u, y + 20.0*u, 8.0*u, 2.0*u);
        path_rect(es, x + 16.0*u, y + 2.0*u, 2.0*u, 9.0*u);
        path_move(es, x + 11.5*u, y + 9.0*u);
        path_line(es, x + 13.0*u, y + 7.5*u);
        path_line(es, x + 17.0*u, y + 11.5*u);
        path_line(es, x + 21.0*u, y + 7.5*u);
        path_line(es, x + 22.5*u, y + 9.0*u);
        path_line(es, x + 17.0*u, y + 14.5*u);
        path_close(es);
    }
    fill_path(es, start, color, dev_x(es, x), dev_y(es, y), size * es.p_s);
}
// Inline coordinates increase along the run, including bottom to top
// for sideways-lr. The baseline stays in physical coordinates.
fn control_label(es: Es&, st: i64, axis: i64, t: i64, start: f64, base: f64, ink: i64) {
    let lo = control_text(es, st, t, false);
    draw_glyph_run(es, st, lo, es.strs[t].len, start, base, ink, 1.0, 0.0, axis != 0);
    es.ltext.resize(lo);
}
fn draw_control(es: Es&, b: i64) {
    let q = es.boxes[b];
    let n = q.node;
    let st = q.st;
    if n < 0 { return; }
    let color = s_color_own(es, st);
    let x = q.ax + lb_bl(es, q) + lb_pl(es, q);
    let w = q.w - hedge(es, b);
    let bare = s_kw(es, st, X_APPEARANCE) == W_NONE || q.ctl == CT_PROGRESS && es.styles[st].dressed != 0;
    if q.ctl == CT_PERMISSION {
        let size = permission_icon_size(es, st);
        let ix, tx = permission_offsets(es, b, x, w);
        permission_icon(es, es.nodes[n].name, ix, q.ay + (q.h - size) / 2.0, size, color);
        let label = permission_label(es, n);
        let spacing = s_len(es, st, X_WORD_SPACING, 0.0);
        let y = q.ay + lb_b0(es, q);
        if spacing == 0.0 { draw_string(es, st, label, tx, y, color, 1.0); }
        else {
            let str = es.strs[label];
            var start: i64 = 0;
            var at = tx;
            for i in str.len {
                if es.units[str.start + i] == ' ' || i == str.len - 1 {
                    let word = str_slice(es, label, start, i + 1);
                    draw_string(es, st, word, at, y, color, 1.0);
                    at += text_advance(es, st, word) + spacing;
                    start = i + 1;
                }
            }
        }
        return;
    }
    if bare && q.ctl != CT_TEXT && q.ctl != CT_AREA && q.ctl != CT_SELECT && q.ctl != CT_BUTTON && q.ctl != CT_FILE && q.ctl != CT_RANGE && q.ctl != CT_PROGRESS && q.ctl != CT_COLOR { return; }
    if q.ctl == CT_CHECK || q.ctl == CT_RADIO {
        let on = (es.nodes[n].state & NS_CHECKED) != 0;
        let s0 = box_shape(es, b, q.ax, q.ay, q.w, q.h);
        var r = 2.5 * es.p_s;
        if q.ctl == CT_RADIO { r = (s0.x1 - s0.x0) / 2.0; }
        let s = Shape { x0: s0.x0, y0: s0.y0, x1: s0.x1, y1: s0.y1, tl: r, tr: r, br: r, bl: r };
        let off = node_disabled(es, n);
        var line = GREY;
        var full = BLUE;
        var blank = WHITE;
        var tick = WHITE;
        if off { line = 0xD1D1D1FF; full = 0xD1D1D1FF; blank = 0xF8F8F8FF; tick = 0xEDEDEDFF; }
        if !on {
            fill_shape(es, s, line, 1.0);
            let i = Shape { x0: s.x0 + 1.0, y0: s.y0 + 1.0, x1: s.x1 - 1.0, y1: s.y1 - 1.0, tl: max(0.0, r - 1.0), tr: max(0.0, r - 1.0), br: max(0.0, r - 1.0), bl: max(0.0, r - 1.0) };
            fill_shape(es, i, blank, 1.0);
            return;
        }
        fill_shape(es, s, full, 1.0);
        let d = s.x1 - s.x0;
        if q.ctl == CT_RADIO {
            let cx = (s.x0 + s.x1) / 2.0;
            let cy = (s.y0 + s.y1) / 2.0;
            fill_circle(es, cx, cy, d / 2.0 - 1.0, blank, 1.0);
            fill_circle(es, cx, cy, d / 2.0 - 3.0, full, 1.0);
        } else {
            // a tick, as dots along two strokes
            for k in 24 {
                let t = (k as f64) / 23.0;
                var px = 0.22 + t * 0.6;
                var py = 0.52 + (px - 0.22) * 1.0;
                if px > 0.42 { py = 0.72 - (px - 0.42) * 1.15; }
                fill_circle(es, s.x0 + px * d, s.y0 + py * d, d * 0.075, tick, 1.0);
            }
        }
        return;
    }
    if q.ctl == CT_TEXT || q.ctl == CT_AREA {
        var v = control_value(es, n);
        var placeholder = false;
        var c = color;
        if q.ctl == CT_TEXT && date_kind(es, n) > 0 { if !bare { draw_picker(es, b, date_kind(es, n), color); } v = date_text(es, date_kind(es, n), v); }
        else if es.strs[v].len == 0 { placeholder = true; let ph = attr_get(es, n, A_PLACEHOLDER); if ph < 0 { draw_grip(es, b); return; } v = ph; c = 0x757575FF; }
        set_clip(es, q.iclip);
        let z = es.strs[v];
        let lo = control_text(es,st,v,q.ctl == CT_TEXT && input_type_is(es,n,"password") && !placeholder);
        var para = ControlParagraph {};
        if q.ctl == CT_TEXT {
            let axis = field_axis(es, q);
            let length = if axis == 0 { w } else { q.h - vedge(es, b) };
            draw_control_line(es, b, lo, z.len, 0, field_origin(es, q, axis), length, control_baseline(es, q, axis), c, false, z.len, para);
            es.ltext.resize(lo);
            return;
        }
        let face = style_face(es, st);
        let fs = s_fs(es, st);
        let lh = line_height(es, st);
        var y = q.ay + lb_bt(es, q) + lb_pt(es, q) + face_asc(es, face, fs) + floor((lh - face_asc(es, face, fs) - face_desc(es, face, fs)) / 2.0);
        let wrap = area_wrap(es,q,w);
        let left = x - nd_sx(es,n);
        let first, more, below = area_emphasis(es, q, lh);
        y -= nd_sy(es,n);
        var s: i64 = 0;
        var row_at = area_rows(es,st,lo,z.len,wrap);
        while s <= z.len && y - lh < q.ay + q.h {
            let e, next = area_line(es, st, lo, s, z.len, wrap, row_at);
            if row_at >= 0 { row_at += 1; }
            if e > s { y += if s == 0 { first } else { more }; }
            if y + lh + below > q.ay { draw_control_line(es, b, lo + s, e - s, s, left, w, y, c, e == next, z.len, para); }
            y += lh + (if e > s { below } else { 0.0 });
            if next <= s { break; }
            s = next;
        }
        es.ltext.resize(lo);
        draw_grip(es, b);
        return;
    }
    if q.ctl == CT_SELECT {
        let o = select_shown(es, n);
        var ink = color;
        if node_disabled(es, n) && native_look(es, b) { ink = 0xA7A7A7FF; }
        if o >= 0 {
            let t = option_text(es, o);
            set_clip(es, clip_with(es, q.clip, x, q.ay, x + w, q.ay + q.h));
            var at = x;
            if !bare { at += 4.0; }
            if is_rtl(es, b) { at = x + w - text_advance(es, st, t); if !bare { at -= 4.0; } }
            draw_string(es, st, t, at, q.ay + lb_b0(es, q), ink, 1.0);
            set_clip(es, q.clip);
        }
        if bare { return; }
        var cx = q.ax + q.w - 9.0;
        if is_rtl(es, b) { cx = q.ax + 9.0; }
        let cy = q.ay + q.h / 2.0;
        let from = path_start(es);
        path_move(es, cx - 3.5, cy - 3.414); path_line(es, cx, cy + 0.086); path_line(es, cx + 3.5, cy - 3.414);
        path_line(es, cx + 4.914, cy - 2.0); path_line(es, cx, cy + 2.914); path_line(es, cx - 4.914, cy - 2.0);
        path_close(es);
        fill_path(es, from, ink, dev_x(es, cx - 5.0), dev_y(es, cy - 5.0), 10.0 * es.p_s);
        return;
    }
    if q.ctl == CT_BUTTON {
        let axis = writing_axis(s_kw(es, st, X_WRITING_MODE));
        let t = button_label(es, n);
        let z = es.strs[t];
        let f = style_face(es, st);
        let fs = s_fs(es, st);
        set_clip(es, q.iclip);
        let lh = if native_look(es, b) { face_asc(es, f, fs) + face_desc(es, f, fs) + face_gap(es, f, fs) } else { line_height(es, st) };
        let length = if axis == 0 { w } else { q.h - vedge(es, b) };
        let origin = if axis == 0 { x } else if axis == 2 { q.ay + q.h - lb_bb(es, q) - lb_pb(es, q) } else { q.ay + lb_bt(es, q) + lb_pt(es, q) };
        var base = control_baseline(es, q, axis);
        let step = if axis < 0 { -lh } else { lh };
        if axis != 0 {
            let rows = button_rows(es, t);
            base -= ((rows - 1) as f64) * step / 2.0;
        }
        let lo = control_text(es, st, t, false);
        var para = ControlParagraph {};
        var start: i64 = 0;
        while start < z.len {
            let end, next = button_line(es, t, start);
            draw_control_line(es, b, lo + start, end - start, start, if axis == 2 { -origin } else { origin },
                length, base, color, false, z.len, para);
            base += step;
            start = next;
        }
        es.ltext.resize(lo);
        return;
    }
    if q.ctl == CT_FILE {
        let axis = writing_axis(s_kw(es, st, X_WRITING_MODE));
        let reverse = is_rtl(es, b) != (axis == 2);
        let t = if attr_get(es, n, atom(es, "multiple")) >= 0 { atom(es, "Choose Files") } else { atom(es, "Choose File") };
        let tw = text_advance(es, st, t) + 16.0;
        let length = if axis == 0 { w } else { q.h - vedge(es, b) };
        let origin = if axis == 0 { x } else { q.ay + lb_bt(es, q) + lb_pt(es, q) };
        let pos = origin + (if reverse { length - tw } else { 0.0 });
        let left = if axis == 0 { pos } else { q.ax };
        let top = if axis == 0 { q.ay } else { pos };
        let right = left + (if axis == 0 { tw } else { q.w });
        let bottom = top + (if axis == 0 { q.h } else { tw });
        let s = Shape { x0: r0(dev_x(es, left)), y0: r0(dev_y(es, top)), x1: r0(dev_x(es, right)), y1: r0(dev_y(es, bottom)) };
        var face = 0xEFEFEFFF;
        var line = GREY;
        var ink = 0x000000FF;
        if node_disabled(es, n) { face = 0xF8F8F8FF; line = 0xD0D0D0FF; ink = 0xA7A7A7FF; }
        native_face(es, s, 2.0 * es.p_s, max(1.0, es.p_s), face, line);
        let base = control_baseline(es, q, axis);
        control_label(es, st, axis, t, pos + (if axis == 2 { tw - 8.0 } else { 8.0 }), base, ink);
        let label = atom(es, "No file chosen");
        let advance = text_advance(es, st, label);
        let status = if reverse { pos - advance - 4.0 } else { pos + tw + 4.0 };
        control_label(es, st, axis, label, status + (if axis == 2 { advance } else { 0.0 }), base, color);
        return;
    }
    if q.ctl == CT_COLOR {
        var v = control_value(es, n);
        if es.strs[v].len == 0 { v = atom(es, "#000000"); }
        let mark = es.vt.len;
        let z = es.strs[v];
        css_tokens(es, z.start, z.start + z.len);
        var c = 0x000000FF;
        if es.vt.len > mark { let k = css_value(es, es.vt[mark], 'c'); if k.k == CV_COLOR { c = cv_rgba(k); } }
        es.vt.resize(mark);
        let i = Shape { x0: r0(dev_x(es, q.ax + 5.0)), y0: r0(dev_y(es, q.ay + 6.0)), x1: r0(dev_x(es, q.ax + q.w - 5.0)), y1: r0(dev_y(es, q.ay + q.h - 6.0)) };
        if i.x1 <= i.x0 || i.y1 <= i.y0 { return; }
        fill_shape(es, i, 0x777777FF, 1.0);
        let o = shape_inset(i, 0.0, 1.0, 1.0, 1.0, 1.0);
        fill_shape(es, o, c, 1.0);
        return;
    }
    if q.ctl == CT_PROGRESS || q.ctl == CT_RANGE {
        let mode = s_kw(es, st, X_WRITING_MODE);
        let vertical = writing_axis(mode) != 0;
        let reverse = is_rtl(es, b) != (mode == W_SIDEWAYS_LR);
        let length = if vertical { q.h } else { q.w };
        let mid_x = q.ax + q.w / 2.0;
        let mid_y = q.ay + q.h / 2.0;
        var s = Shape { x0: dev_x(es, q.ax), y0: dev_y(es, q.ay), x1: dev_x(es, q.ax + q.w), y1: dev_y(es, q.ay + q.h) };
        if !bare {
            if vertical { s.x0 = r0(dev_x(es, mid_x - 4.0)); s.x1 = r0(dev_x(es, mid_x + 4.0)); }
            else { s.y0 = r0(dev_y(es, mid_y - 4.0)); s.y1 = r0(dev_y(es, mid_y + 4.0)); }
        }
        if q.ctl == CT_PROGRESS {
            s.x0 = r0(s.x0); s.x1 = r0(s.x1); s.y0 = r0(s.y0); s.y1 = r0(s.y1);
        }
        let off = node_disabled(es, n);
        if q.ctl == CT_PROGRESS && es.nodes[n].name != A_METER {
            let v = attr_num(es, n, A_VALUE_ATTR, 0.0);
            let mx = attr_num(es, n, atom(es, "max"), 1.0);
            let has = attr_get(es, n, A_VALUE_ATTR) >= 0;
            var f = max(0.0, min(1.0, v / mx));
            if !has || f != f { f = 0.2; }
            if bare {
                fill_shape(es, s, 0x808080FF, 1.0);
                if has { fill_track(es, s, f, vertical, reverse, 0x008000FF); }
            } else { draw_track(es, s, f, vertical, reverse, 0xEFEFEFFF, BLUE); }
            return;
        }
        if q.ctl == CT_PROGRESS {
            let mn = attr_num(es, n, atom(es, "min"), 0.0);
            let mx = max(mn, attr_num(es, n, atom(es, "max"), max(mn, 1.0)));
            let v = max(mn, min(mx, attr_num(es, n, A_VALUE_ATTR, 0.0)));
            let lo = max(mn, min(mx, attr_num(es, n, atom(es, "low"), mn)));
            let hi = max(lo, min(mx, attr_num(es, n, atom(es, "high"), mx)));
            let best = max(mn, min(mx, attr_num(es, n, atom(es, "optimum"), (mn + mx) / 2.0)));
            // how far it is from where it's best
            var mine: i64 = 1; var good: i64 = 1;
            if v < lo { mine = 0; } else if v > hi { mine = 2; }
            if best < lo { good = 0; } else if best > hi { good = 2; }
            var c = 0x107C10FF;
            if good == 1 && mine != 1 || good != 1 && mine == 1 { c = 0xFFB900FF; } else if mine != good { c = 0xD83B01FF; }
            var f = 0.0;
            if mx > mn { f = (v - mn) / (mx - mn); }
            native_face(es, s, 4.0 * es.p_s, max(1.0, es.p_s), 0xEFEFEFFF, 0xCBCBCBFF);
            let z = max(1.0, es.p_s);
            let i = Shape { x0: s.x0 + z, y0: s.y0 + z, x1: s.x1 - z, y1: s.y1 - z, tl: 3.0 * es.p_s, tr: 3.0 * es.p_s, br: 3.0 * es.p_s, bl: 3.0 * es.p_s };
            fill_track(es, i, f, vertical, reverse, c);
            return;
        }
        let mn = attr_num(es, n, atom(es, "min"), 0.0);
        let mx = max(mn, attr_num(es, n, atom(es, "max"), 100.0));
        let vs = es.strs[control_value(es, n)];
        var v = units_to_num(es.units[vs.start..vs.start + vs.len]);
        if vs.len == 0 || v != v { v = (mn + mx) / 2.0; }
        var f = 0.0;
        if mx > mn { f = max(0.0, min(1.0, (v - mn) / (mx - mn))); }
        let travel = max(0.0, length - 16.0);
        let pos = 8.0 + (if reverse { 1.0 - f } else { f }) * travel;
        let cx = if vertical { mid_x } else { q.ax + pos };
        let cy = if vertical { q.ay + pos } else { mid_y };
        let full = if off { 0xCBCBCBFF } else { BLUE };
        if !bare && length > 2.0 {
            if vertical { s.y0 += es.p_s; s.y1 -= es.p_s; }
            else { s.x0 += es.p_s; s.x1 -= es.p_s; }
            let face = if off { 0xF8F8F8FF } else { 0xEFEFEFFF };
            draw_track(es, s, (7.0 + f * travel) / (length - 2.0), vertical, reverse, face, full);
        }
        fill_circle(es, dev_x(es, cx), dev_y(es, cy), 8.0 * es.p_s, full, 1.0);
    }
}
// The little calendar or clock at the end of a date or time.
fn draw_picker(es: Es&, b: i64, kind: i64, color: i64) {
    let q = es.boxes[b];
    let z = es.p_s;
    let y = r0(dev_y(es, q.ay + q.h / 2.0)) - z;
    var x = r0(dev_x(es, q.ax + q.w - 11.0));
    if is_rtl(es, b) { x = r0(dev_x(es, q.ax + 11.0)); }
    if kind == 2 {
        x -= z;
        fill_circle(es, x, y + z, 6.0 * z, color, 1.0);
        fill_circle(es, x, y + z, 4.7 * z, WHITE, 1.0);
        fill_rect(es, x - z, y - 3.0 * z, x, y + 2.0 * z, color, 1.0);
        fill_rect(es, x, y + z, x + 3.0 * z, y + 2.0 * z, color, 1.0);
        return;
    }
    fill_rect(es, x - 5.0 * z, y - 4.0 * z, x + 5.0 * z, y + 6.0 * z, color, 1.0);
    fill_rect(es, x - 3.0 * z, y - 6.0 * z, x - 2.0 * z, y - 4.0 * z, color, 1.0);
    fill_rect(es, x + 2.0 * z, y - 6.0 * z, x + 3.0 * z, y - 4.0 * z, color, 1.0);
    fill_rect(es, x - 4.0 * z, y - z, x + 4.0 * z, y + 5.0 * z, WHITE, 1.0);
    fill_rect(es, x, y + z, x + 3.0 * z, y + 4.0 * z, color, 1.0);
}
// The corner a textarea is resized by.
fn draw_grip(es: Es&, b: i64) {
    let q = es.boxes[b];
    if q.ctl != CT_AREA || s_kw(es, q.st, X_RESIZE) == W_NONE { return; }
    set_clip(es, q.clip);
    let z = es.p_s;
    let x = r0(dev_x(es, q.ax + q.w - lb_br(es, q))) - 3.0 * z;
    let y = r0(dev_y(es, q.ay + q.h - lb_bb(es, q))) - 3.0 * z;
    for k in 7 { let d = (k as f64) * z; fill_rect(es, x - d, y - 6.0 * z + d, x - d + z, y - 5.0 * z + d, 0x666666FF, 1.0); }
    for k in 3 { let d = (k as f64) * z; fill_rect(es, x - d, y - 2.0 * z + d, x - d + z, y - z + d, 0x666666FF, 1.0); }
}
// A date or time as it's shown for editing.
fn date_text(es: Es&, kind: i64, v: i64) -> i64 {
    let s = es.strs[v];
    let u0 = es.units.len;
    if s.len == 0 {
        if kind == 1 { return atom(es, "mm/dd/yyyy"); }
        if kind == 2 { return atom(es, "--:-- --"); }
        if kind == 3 { return atom(es, "--------- ----"); }
        if kind == 4 { return atom(es, "Week --, ----"); }
        return atom(es, "mm/dd/yyyy, --:-- --");
    }
    if (kind == 1 || kind == 5) && s.len >= 10 {
        for i in 5..7 { es.units.push(es.units[s.start + i]); }
        es.units.push('/' as u16);
        for i in 8..10 { es.units.push(es.units[s.start + i]); }
        es.units.push('/' as u16);
        for i in 4 { es.units.push(es.units[s.start + i]); }
        if kind == 1 { return str_from_tail(es, u0); }
        es.units.push(',' as u16);
        es.units.push(' ' as u16);
    }
    var t = s.start;
    if kind == 5 { t += 11; }
    if (kind == 2 || kind == 5) && t + 5 <= s.start + s.len {
        let h = (es.units[t] as i64 - '0') * 10 + es.units[t + 1] as i64 - '0';
        var h2 = h % 12;
        if h2 == 0 { h2 = 12; }
        es.units.push(('0' + h2 / 10) as u16);
        es.units.push(('0' + h2 % 10) as u16);
        for i in (t + 2)..(s.start + s.len) { es.units.push(es.units[i]); }
        units_ascii(es, if h < 12 { " AM" } else { " PM" });
        return str_from_tail(es, u0);
    }
    return v;
}
fn attr_num(es: Es&, n: i64, name: i64, d: f64) -> f64 {
    let a = attr_get(es, n, name);
    if a < 0 { return d; }
    let z = es.strs[a];
    let v = units_to_num(es.units[z.start..z.start + z.len]);
    if v == v { return v; }
    return d;
}
fn marker_image_rect(es: Es&, b: i64) -> Rect, Pic, VTok {
    let q = es.boxes[b];
    let inside = q.ctl == CT_MARK;
    let st = if inside { lb_mst(es, q) } else { q.st };
    let ms = if inside { q.st } else { lb_mst(es, q) };
    let pic, tok, w, h = marker_picture(es, st, ms);
    let rtl = s_kw(es, st, X_DIRECTION) == W_RTL;
    let gap = MARK_GAP * st_zoom(es, st);
    var x = if rtl { q.ax + q.w - w } else { q.ax };
    var base = q.h;
    if !inside {
        x = if rtl { q.ax + q.w + gap } else { q.ax - w - gap };
        base = lb_b0(es, q);
        if base < 0.0 { base = lb_bt(es, q) + lb_pt(es, q) + face_asc(es, style_face(es, ms), s_fs(es, ms)); }
    }
    return Rect { x: x, y: q.ay + base - h, w: w, h: h }, pic, tok;
}
// A small landscape with a slash. Draw it in the marker's own box
// so it follows the text under clipping, zoom and transforms.
fn draw_failed_image(es: Es&, b: i64) {
    let q = es.boxes[b];
    let left = dev_x(es, q.ax);
    let top = dev_y(es, q.ay);
    let z = es.p_s * q.w / 16.0;
    fill_rect(es, left, top, left + 16.0 * z, top + 16.0 * z, 0x82919BFF, 1.0);
    fill_rect(es, left + z, top + z, left + 15.0 * z, top + 15.0 * z, 0xE2EFF7FF, 1.0);
    fill_circle(es, left + 5.0 * z, top + 5.0 * z, 2.0 * z, 0xF5AE42FF, 1.0);
    for k in 14 {
        let v = (k as f64) + 1.0;
        let rise = min(9.0 + abs_f(v - 5.0), 6.0 + abs_f(v - 11.0));
        fill_rect(es, left + v * z, top + rise * z, left + (v + 1.0) * z, top + 15.0 * z, 0x489676FF, 1.0);
    }
    for k in 12 {
        let v = (k as f64) + 2.0;
        fill_rect(es, left + v * z, top + (15.0 - v) * z, left + (v + 1.0) * z, top + (17.0 - v) * z, 0xFFFFFFFF, 1.0);
    }
}
fn draw_marker_image(es: Es&, b: i64) {
    let r, pic, tok = marker_image_rect(es, b);
    if pic.k == 0 { return; }
    let x = r0(dev_x(es, r.x));
    let y = r0(dev_y(es, r.y));
    let w = r.w * es.p_s;
    let h = r.h * es.p_s;
    let sh = Shape { x0: x, y0: y, x1: x + w, y1: y + h };
    draw_tiles(es, es.boxes[b].st, pic, tok, sh, x, y, w, h, w, h, false, false, 0);
}
fn draw_marker(es: Es&, b: i64) {
    let q = es.boxes[b];
    if lb_marker(es, q) < 0 { return; }
    var st = lb_mst(es, q);
    if st < 0 { st = q.st; }
    let fs = s_fs(es, st);
    let face = style_face(es, st);
    let color = s_color_own(es, st);
    var base = lb_b0(es, q);
    if base < 0.0 { base = lb_bt(es, q) + lb_pt(es, q) + face_asc(es, face, fs); }
    let y = q.ay + base;
    set_clip(es, q.clip);
    let rtl = s_kw(es, q.st, X_DIRECTION) == W_RTL;
    if lb_mkind(es, q) == MARK_IMAGE { draw_marker_image(es, b); return; }
    if lb_mkind(es, q) > 0 {
        var x = q.ax - floor(face_asc(es, face, fs) * 2.0 / 3.0) - 8.0;
        if lb_mkind(es, q) > 3 { x = q.ax - fs * 0.66 - 8.0; }
        if rtl { x = 2.0 * q.ax + q.w - x; }
        draw_mark(es, st, lb_mkind(es, q), x, y, rtl);
        return;
    }
    // Resolve the outside marker as its own bidi paragraph. Measure the
    // same joined and reordered glyphs that will be painted.
    let marker = lb_marker(es, q);
    let lo = control_text(es, st, marker, false);
    let n = es.strs[marker].len;
    let _r = bidi_text(es, lo, n, s_kw(es, st, X_DIRECTION) == W_RTL, s_kw(es, st, X_UNICODE_BIDI) == W_PLAINTEXT);
    let w = text_width(es, face, fs, s_len(es, st, X_LETTER_SPACING, 0.0), lo, n);
    let x = if rtl { q.ax + q.w } else { q.ax - w };
    draw_text(es, st, lo, n, x, y, color, 1.0, 0.0);
    es.ltext.resize(lo);
}
// A disc, a circle, a square or a triangle before (after, from right to left)
// x, at the baseline y.
fn draw_mark(es: Es&, st: i64, kind: i64, x0: f64, y: f64, rtl: bool) {
        let fs = s_fs(es, st);
        let face = style_face(es, st);
        let color = s_color_own(es, st);
        let asc = face_asc(es, face, fs);
        if kind > 3 {
            let s = fs * 0.66;
            var left = x0;
            if rtl { left -= s; }
            let from = path_start(es);
            let top = y - s;
            if kind == 5 { path_move(es, left, top + 0.07 * s); path_line(es, left + 0.5 * s, top + 0.93 * s); path_line(es, left + s, top + 0.07 * s); }
            else if rtl { path_move(es, left + s, top); path_line(es, left + 0.14 * s, top + 0.5 * s); path_line(es, left + s, top + s); }
            else { path_move(es, left, top); path_line(es, left + 0.86 * s, top + 0.5 * s); path_line(es, left, top + s); }
            path_close(es);
            fill_path(es, from, color, dev_x(es, left), dev_y(es, top), s * es.p_s);
            return;
        }
        let t = floor(asc * 2.0 / 3.0);
        let w = floor((t + 1.0) / 2.0);
        var x = x0;
        if rtl { x -= w; }
        let top = y - asc + floor(3.0 * (asc - t) / 2.0);
        let r = w / 2.0 * es.p_s;
        let cx = dev_x(es, x) + r;
        let cy = dev_y(es, top) + r;
        if kind == 3 { fill_rect(es, cx - r, cy - r, cx + r, cy + r, color, 1.0); return; }
        if kind == 1 { fill_circle(es, cx, cy, r, color, 1.0); return; }
        let o = Shape { x0: cx - r, y0: cy - r, x1: cx + r, y1: cy + r, tl: r, tr: r, br: r, bl: r };
        let i = Shape { x0: cx - r + 1.0, y0: cy - r + 1.0, x1: cx + r - 1.0, y1: cy + r - 1.0, tl: r - 1.0, tr: r - 1.0, br: r - 1.0, bl: r - 1.0 };
        fill_ring(es, o, i, color, 1.0);
}
// Fills the path since `from`, which is in the size x size device pixels at x, y.
fn fill_path(es: Es&, from: i64, color: i64, x: f64, y: f64, size: f64) {
    let ox = floor(x) - 1.0;
    let oy = floor(y) - 1.0;
    let n = ceil_f(size) as! i64 + 3;
    cv_flatten(es, from, es.cv_num.len - from, true);
    es.cv_num.resize(from);
    let base = es.cv_cov.len;
    cv_cover(es, ox, oy, n, n, false, false);
    for j in n { for i in n {
        let c = es.cv_cov[base + j * n + i];
        let px = ox + i as f64;
        let py = oy + j as f64;
        if c > 0.0 { fill_rect(es, px, py, px + 1.0, py + 1.0, color, c); }
    } }
    es.cv_cov.resize(base);
}
// Keep the inline coordinate increasing. Rotate only the final ink
// into physical pixels. A positive turn is clockwise and a negative
// turn is counterclockwise (sideways-lr).
fn deco_start(f: const Frag&, turn: i64) -> f64 {
    if turn < 0 { return -f.y - f.h; }
    return if turn > 0 { f.y } else { f.x };
}
fn deco_span(f: const Frag&, turn: i64) -> f64 {
    return if turn != 0 { f.h } else { f.w };
}
fn deco_device(es: const Es&, x: f64, turn: i64) -> f64 {
    if turn < 0 { return -dev_y(es, -x); }
    return if turn > 0 { dev_y(es, x) } else { dev_x(es, x) };
}
fn draw_origin_line(es: Es&, layer: DecorationLayer, fi: i64, last: i64, x: f64, wide: f64,
                    through: bool, turn: i64, shadow: i64, bit: i64, tmark: i64, tn: i64) {
    if tn == 0 {
        draw_line_part(es, layer.style, fi, last, x, 0.0, wide, through, layer.owner, layer.metrics, turn, shadow, bit);
        return;
    }
    // Clip each color to its own interval, keeping the same baseline,
    // wave phase, and ink gaps. Do not double-paint translucent lines.
    let left = es.cx0; let right = es.cx1;
    var at = left;
    for ti in tn {
        let tint = es.deco_tints[tmark + ti];
        let lo = max(at, min(right, tint.lo));
        let hi = max(lo, min(right, tint.hi));
        if lo > at {
            es.cx0 = at; es.cx1 = lo;
            draw_line_part(es, layer.style, fi, last, x, 0.0, wide, through, layer.owner, layer.metrics, turn, shadow, bit);
        }
        if hi > lo {
            es.cx0 = lo; es.cx1 = hi;
            draw_line_part(es, layer.style, fi, last, x, 0.0, wide, through, layer.owner, layer.metrics, turn, tint.color, bit);
        }
        at = hi;
    }
    if at < right {
        es.cx0 = at; es.cx1 = right;
        draw_line_part(es, layer.style, fi, last, x, 0.0, wide, through, layer.owner, layer.metrics, turn, shadow, bit);
    }
    es.cx0 = left; es.cx1 = right;
}
// Lines under, over (or, when `through`, through) a text fragment, from the
// ancestors that decorate it.
fn draw_lines(es: Es&, fi: i64, x: f64, through: bool, turn: i64 = 0, shadow: i64 = -1) {
    let f = visible_fragment(es, fi);
    // the words of a line are done as one, with the first
    if fi > 0 && frag_goes_on(es, fi - 1, turn) { return; }
    var last = fi;
    while last + 1 < es.frags.len && frag_goes_on(es, last, turn) { last += 1; }
    let tail = visible_fragment(es, last);
    let wide = deco_start(tail, turn) + deco_span(tail, turn) - deco_start(f, turn);
    var p = f.box;
    var first = true;
    var was: i64 = -1;
    var line_style: i64 = -1;
    let mask: i64 = if through { 4 } else { 3 };
    var local = DecorationLayer {};
    let lmark = es.deco_layers.len;
    while p >= 0 {
        let q = es.boxes[p];
        if line_style < 0 && !q.anon && q.kind != BX_INLINE && q.kind != BX_TEXT { line_style = q.st; }
        if q.st >= 0 && q.st != was && s_kw(es, q.st, X_DISPLAY) != W_CONTENTS && (first || !q.anon || split_inline_owner(es, p) >= 0) {
            was = q.st;
            if ((sv(es, q.st, X_TEXT_DECORATION_LINE).a as! i64) & mask) != 0 {
                let layer = DecorationLayer { style: q.st, owner: p, metrics: line_style };
                if local.style < 0 { local = layer; }
                else { es.deco_layers.push(layer); }
            }
        }
        if es.quirks && q.node >= 0 && es.nodes[q.node].ns == 0 && es.nodes[q.node].name == A_TABLE { break; }
        // A ruby column is not an atomic inline for decoration propagation:
        // the base inherits the decorating box's lines; the annotation does not.
        if q.ruby == 3 || !first && (q.kind != BX_INLINE && q.inl && q.ruby != 1 || q.out != 0) { break; }
        first = false;
        p = q.parent;
    }
    if local.style < 0 { return; }
    let tmark = es.deco_tints.len;
    if turn == 0 && shadow < 0 && es.sel_lo.len > 0 {
        let q = es.boxes[f.box];
        if s_kw(es, q.st, X_USER_SELECT) != W_NONE && dict_or(es.sel_at, q.node, -1) >= 0 {
            let selection = highlight_style(es, q.st, atom(es, "selection"));
            if selection.st >= 0 && selection.recolor {
                let color = s_color_own(es, selection.st);
                var fully_selected = true;
                for i in fi..last + 1 {
                    let part = visible_fragment(es, i);
                    let a, b = chosen_part(es, part, q.node);
                    if a != 0 || b != part.n { fully_selected = false; }
                    if b <= a { continue; }
                    let l, r = part_bounds(es, part, a, b);
                    let px = x + part.x - f.x;
                    let lo = r0(dev_x(es, px + l)) as! i64;
                    let hi = r0(dev_x(es, px + r)) as! i64;
                    if hi <= lo { continue; }
                    if es.deco_tints.len > tmark && es.deco_tints[es.deco_tints.len - 1].hi == lo { es.deco_tints[es.deco_tints.len - 1].hi = hi; }
                    else { es.deco_tints.push(DecorationTint { lo: lo, hi: hi, color: color }); }
                }
                // A fully selected run also owns its decoration end pixels:
                // rounding the glyph range can leave part of the last wave
                // in the original color. Partial selections still clip.
                if fully_selected && es.deco_tints.len > tmark {
                    es.deco_tints.resize(tmark + 1);
                    es.deco_tints[tmark] = DecorationTint { lo: es.cx0, hi: es.cx1, color: color };
                }
            }
        }
    }
    let count = es.deco_layers.len - lmark;
    if count == 0 {
        draw_origin_line(es, local, fi, last, x, wide, through, turn, shadow, 7, tmark, es.deco_tints.len - tmark);
        es.deco_tints.resize(tmark);
        return;
    }
    // Outer decoration is below inner decoration at the same line level.
    // Finish all underlines first; overlines are above them regardless of owner.
    for bit in [1, 2, 4] {
        if (mask & bit) == 0 { continue; }
        for i in count {
            let layer = es.deco_layers[lmark + count - i - 1];
            draw_origin_line(es, layer, fi, last, x, wide, through, turn, shadow, bit, tmark, es.deco_tints.len - tmark);
        }
        draw_origin_line(es, local, fi, last, x, wide, through, turn, shadow, bit, tmark, es.deco_tints.len - tmark);
    }
    es.deco_tints.resize(tmark);
    es.deco_layers.resize(lmark);
}
// Is there a block between two siblings whose lines run another way? Its
// text can come before that of both, if it was laid out while measuring.
fn crossed_between(es: const Es&, from: i64, to: i64, writing: i64) -> bool {
    if from < 0 || to < 0 || es.boxes[from].parent != es.boxes[to].parent { return false; }
    var c = es.boxes[from].next as i64;
    while c >= 0 && c != to {
        let x = es.boxes[c];
        if !x.anon && x.out == 0 && s_kw(es, x.st, X_WRITING_MODE) != writing { return true; }
        c = x.next;
    }
    return false;
}
// An underline belongs to its decorating ancestor. Adjacent runs can
// have different fonts, baselines and bidi levels. Only the two outside
// edges take insets, even when those edges land on different lines.
fn deco_neighbour(es: const Es&, start: i64, step: i64, owner: i64) -> i64 {
    let source = es.frags[start].box;
    let writing = s_kw(es, es.boxes[source].st, X_WRITING_MODE);
    let source_root = ifc_root(es, source);
    var i = start + step;
    while i >= 0 && i < es.frags.len {
        let f = es.frags[i];
        if f.k == 1 {
            // Intrinsic sizing can leave an earlier set of fragments
            // in the arena. Only the final line range owns decoration edges.
            if es.boxes[f.box].kind == BX_TEXT {
                let root = ifc_root(es, f.box);
                if root >= 0 && (i < es.boxes[root].f0 || i >= es.boxes[root].f0 + es.boxes[root].fn_) { return -1; }
                // A propagated decoration restarts in an orthogonal
                // formatting context, even when it shares an owner.
                if root != source_root && (s_kw(es, es.boxes[f.box].st, X_WRITING_MODE) != writing ||
                    crossed_between(es, if step > 0 { source_root } else { root }, if step > 0 { root } else { source_root }, writing)) { return -1; }
            }
            var b: i64 = f.box;
            while b >= 0 {
                if b == owner { return i; }
                let q = es.boxes[b];
                if es.quirks && q.node >= 0 && es.nodes[q.node].ns == 0 && es.nodes[q.node].name == A_TABLE { break; }
                if q.ruby == 3 || q.out != 0 || q.kind != BX_INLINE && q.kind != BX_TEXT && q.inl && q.ruby != 1 { break; }
                b = q.parent;
            }
            // Bidi order can put a different inline's text physically
            // between two fragments of this sliced RTL decoration.
            // Skip that text only within this same formatting context.
            if !is_rtl(es, owner) || source_root < 0 || ifc_root(es, f.box) != source_root { return -1; }
        }
        i += step;
    }
    return -1;
}
// HTML runs and SVG text chunks use the same CSS inset grammar. A
// percentage needs the width of the entire decoration before clipping.
fn deco_inset_tokens(es: Es&, value: i64) -> VTok, VTok {
    if str_eq_ascii(es, value, "auto") {
        let auto = VTok { t: VT_IDENT, s: W_AUTO };
        return auto, auto;
    }
    let mark = es.vt.len;
    let s = es.strs[value];
    css_tokens(es, s.start, s.start + s.len);
    var a = VTok { t: VT_NUM };
    var b = a;
    if es.vt.len > mark && es.vt.len <= mark + 2 {
        a = es.vt[mark];
        b = es.vt[es.vt.len - 1];
    }
    es.vt.resize(mark);
    return a, b;
}
fn deco_inset_lengths(es: Es&, st: i64, t1: VTok, t2: VTok, span: f64) -> f64, f64 {
    let fs = s_fs(es, st);
    let zoom = st_zoom(es, st);
    if t1.t == VT_IDENT && t1.s == W_AUTO {
        let auto = min(2.0 * zoom, max(zoom, fs / 20.0));
        return auto, auto;
    }
    let old = es.cx_st;
    let old_zoom = es.cx_zoom;
    es.cx_st = st;
    es.cx_zoom = zoom;
    let a = css_finite(css_calc_tok(es, t1, fs, span));
    let b = css_finite(css_calc_tok(es, t2, fs, span));
    es.cx_st = old;
    es.cx_zoom = old_zoom;
    return a, b;
}
fn deco_insets(es: Es&, st: i64, b: i64, fi: i64, last: i64, wide: f64, turn: i64) -> f64, f64 {
    if es.styles[st].vars < 0 { return 0.0, 0.0; }
    let prop = atom(es, "text-decoration-inset");
    let v = style_kept_value(es, st, prop);
    if v.k != CV_STR { return 0.0, 0.0; }
    var owner = b;
    if owner < 0 { owner = es.frags[fi].box; }
    while es.boxes[owner].parent >= 0 && es.boxes[es.boxes[owner].parent].st == st {
        owner = es.boxes[owner].parent;
    }
    let split, _at = style_kept(es, es.cvars[..], es.styles[..], st,
        [atom(es, "box-decoration-break"), atom(es, "-webkit-box-decoration-break")], false, false);
    let clone = split >= 0 && es.cvars[split].val >= 0 && str_eq_ascii(es, es.cvars[split].val, "clone");
    let first = es.frags[fi];
    let prev = deco_neighbour(es, fi, -1, owner);
    let next = deco_neighbour(es, last, 1, owner);
    let rtl = is_rtl(es, owner);
    let at_start = prev < 0;
    let at_end = next < 0;
    // Lines advance top to bottom here, but runs inside a line are
    // stored in physical order. The first RTL line owns the right edge.
    let starts_line = at_start || es.frags[prev].base != first.base;
    let ends_line = at_end || es.frags[next].base != first.base;
    var left = at_start || clone && starts_line;
    var right = at_end || clone && ends_line;
    if rtl && !clone {
        left = starts_line && at_end;
        right = ends_line && at_start;
        if starts_line && !ends_line {
            var j = next;
            while j >= 0 && es.frags[j].base == first.base { j = deco_neighbour(es, j, 1, owner); }
            left = j < 0;
        }
        if ends_line && !starts_line {
            var j = prev;
            while j >= 0 && es.frags[j].base == first.base { j = deco_neighbour(es, j, -1, owner); }
            right = j < 0;
        }
    }
    if !left && !right { return 0.0, 0.0; }

    let t1, t2 = deco_inset_tokens(es, v.s);
    // For slice, percentages use the combined width of all lines.
    // Clone gives each line its own independent decoration.
    var span = wide;
    if t1.t == VT_FUNC || t2.t == VT_FUNC || t1.s == U_PCT || t2.s == U_PCT {
        var i = prev;
        while i >= 0 && (!clone || es.frags[i].base == first.base) { span += deco_span(es.frags[i], turn); i = deco_neighbour(es, i, -1, owner); }
        i = next;
        while i >= 0 && (!clone || es.frags[i].base == first.base) { span += deco_span(es.frags[i], turn); i = deco_neighbour(es, i, 1, owner); }
        // The decorating inline's own padding and borders are not
        // painted, but they are part of the percentage basis.
        let q = es.boxes[owner];
        if q.kind == BX_INLINE {
            if turn == 0 { span += lb_pl(es, q) + lb_pr(es, q) + lb_bl(es, q) + lb_br(es, q); }
            else { span += lb_pt(es, q) + lb_pb(es, q) + lb_bt(es, q) + lb_bb(es, q); }
        }
    }
    let l, r = deco_inset_lengths(es, st, t1, t2, span);
    var a = l; var z = r;
    if rtl { let t = a; a = z; z = t; }
    if !left { a = 0.0; }
    if !right { z = 0.0; }
    return a, z;
}
// Two MVAR deltas, where the axes of the face are.
// The item store is bounded by the table length, including every row and region.
fn underline_var(es: const Es&, face: i64) -> f64, f64 {
    let f = es.faces[face];
    let end = f.mvar + f.mvar_len;
    let fend = f.fvar + f.fvar_len;
    if f.mvar <= 0 || f.mvar_len < 12 || end > es.fdata.len ||
        f.fvar <= 0 || f.fvar_len < 16 || fend > es.fdata.len || fu16(es, f.mvar) != 1 { return 0.0, 0.0; }
    let stride = fu16(es, f.mvar + 6);
    let records = fu16(es, f.mvar + 8);
    let store = f.mvar + fu16(es, f.mvar + 10);
    if stride < 8 || f.mvar + 12 + records * stride > store || store + 8 > end || fu16(es, store) != 1 { return 0.0, 0.0; }
    let regions = store + fu32(es, store + 2);
    let data_count = fu16(es, store + 6);
    if store + 8 + data_count * 4 > end || regions + 4 > end { return 0.0, 0.0; }
    let axes = fu16(es, f.fvar + 8);
    let axis_size = fu16(es, f.fvar + 10);
    let axes_from = f.fvar + fu16(es, f.fvar + 4);
    if axes == 0 || axes > 64 || axis_size < 20 || axes_from + axes * axis_size > fend ||
        fu16(es, regions) != axes { return 0.0, 0.0; }
    let region_count = fu16(es, regions + 2);
    if regions + 4 + axes * 6 * region_count > end { return 0.0, 0.0; }
    var position = 0.0;
    var thickness = 0.0;
    for i in records {
        let rec = f.mvar + 12 + i * stride;
        let tag = fu32(es, rec);
        if tag != 0x756e646f && tag != 0x756e6473 { continue; }  // undo, unds
        let outer = fu16(es, rec + 4);
        let inner = fu16(es, rec + 6);
        if outer >= data_count { continue; }
        let data = store + fu32(es, store + 8 + outer * 4);
        if data + 6 > end || inner >= fu16(es, data) { continue; }
        let word_flag = fu16(es, data + 2);
        let words = word_flag & 0x7fff;
        let unit: i64 = if (word_flag & 0x8000) != 0 { 2 } else { 1 };
        let n = fu16(es, data + 4);
        if words > n { continue; }
        let row = (n + words) * unit;
        let start = data + 6 + n * 2 + inner * row;
        if start + row > end { continue; }
        var delta = 0.0;
        var q = start;
        for k in n {
            let width = if k < words { unit * 2 } else { unit };
            let d = if width == 4 { fi16(es, q) * 65536 + fu16(es, q + 2) }
                else if width == 2 { fi16(es, q) } else { fi8(es, q) };
            q += width;
            let index = fu16(es, data + 6 + k * 2);
            if d == 0 || index >= region_count { continue; }
            let r = regions + 4 + index * axes * 6;
            var part = 1.0;
            for a in axes {
                let t = r + a * 6;
                part *= var_part(axis_of(es, f, a), f2d14(es, t), f2d14(es, t + 2), f2d14(es, t + 4));
            }
            delta += (d as f64) * part;
        }
        if tag == 0x756e646f { position = delta; } else { thickness = delta; }
    }
    return position, thickness;
}
fn decoration_spacer(c: i64) -> bool {
    // Unicode Zs (space separators); preserved tabs are not spacers.
    return c == 32 || c == 0xA0 || c == 0x1680 || (c >= 0x2000 && c <= 0x200A) ||
        c == 0x205F || c == 0x3000;
}
// Uninterrupted horizontal text: find the first/last non-spacer on each
// formatted line in fragment order. Keep layout, selection and wave phase.
fn decoration_space_edges(es: Es&, fi: i64, last: i64, x: f64) -> f64, f64 {
    let f = visible_fragment(es, fi);
    let box = es.boxes[f.box];
    let parent = box.parent;
    if parent < 0 || f.rev || es.boxes[parent].first != f.box || es.boxes[parent].last != f.box ||
        es.boxes[parent].kind == BX_INLINE || is_rtl(es, parent) { return -1.0, -1.0; }
    let val = sv(es, box.st, X_TEXT_DECORATION_SKIP_SPACES);
    if val.s < 0 || str_eq_ascii(es, val.s, "none") { return -1.0, -1.0; }
    let left = has_word(es, val.s, "start");
    let right = has_word(es, val.s, "end");
    var a = -1.0;
    var b = -1.0;
    if left {
        var i = fi;
        while i <= last {
            let g = visible_fragment(es, i);
            if g.rev { return -1.0, -1.0; }
            var j: i64 = 0;
            while j < g.n && decoration_spacer(es.ltext[g.s + j] as i64) { j += 1; }
            if j < g.n || i == last {
                if i > fi || j > 0 {
                    // A preserved space and the following glyph may share one
                    // shaped run. Include kerning across that boundary.
                    let pos = text_upto(es, style_face(es, box.st), s_fs(es, box.st),
                        s_len(es, box.st, X_LETTER_SPACING, 0.0), g.s, j, g.n);
                    a = dev_x(es, x + g.x - f.x + pos);
                }
                break;
            }
            i += 1;
        }
    }
    if right {
        var i = last;
        while i >= fi {
            let g = visible_fragment(es, i);
            if g.rev { return -1.0, -1.0; }
            var j = g.n as i64;
            while j > 0 && decoration_spacer(es.ltext[g.s + j - 1] as i64) { j -= 1; }
            if j > 0 || i == fi {
                if i < last || j < g.n {
                    let _pos, end = part_bounds(es, g, j, j);
                    b = dev_x(es, x + g.x - f.x + end);
                }
                break;
            }
            i -= 1;
        }
    }
    return a, b;
}
fn draw_line_part(es: Es&, st: i64, fi: i64, last: i64, x: f64, lo: f64, hi: f64, through: bool, owner: i64, line_style: i64 = -1, turn: i64 = 0, shadow: i64 = -1, mask: i64 = 7) {
    let f = visible_fragment(es, fi);
    let lines = sv(es, st, X_TEXT_DECORATION_LINE).a as! i64;
    var want = lines & 3;
    if through { want = lines & 4; }
    want = want & mask;
    if want != 0 {
        if es.record_spans { es.span_failed = true; return; }
        // Propagated decorations restart at the nearest block. Keep
        // the ancestor's color and style, but use the local font metrics.
        let metrics = if line_style >= 0 { line_style } else { st };
        let font_size = s_fs(es, metrics);
        let size = font_size * es.p_s;
        let face = style_face(es, metrics);
        let fnt = es.faces[face];
        let thickness = s_kw(es, st, X_TEXT_DECORATION_THICKNESS);
        let use_thickness = thickness >= 0 && str_eq_ascii(es, thickness, "from-font") &&
            fnt.has_underline_pos && fnt.underline_th > 0 && fnt.upem > 0.0;
        var font_position = false;
        var under = false;
        if turn == 0 && (want & 1) != 0 {
            let pos, _style = kept_of(es, st, "text-underline-position", "", "", true);
            // Explicit offsets have a CSS-defined reference edge.
            // Leave automatic offsets on the existing UA placement path.
            let offset = sv(es, st, X_TEXT_UNDERLINE_OFFSET);
            under = pos >= 0 && has_word(es, pos, "under") && (offset.k == CV_LEN || offset.k == CV_CALC);
            font_position = pos >= 0 && fnt.has_underline_pos && fnt.upem > 0.0 && has_word(es, pos, "from-font");
        }
        var pos_delta = 0.0;
        var th_delta = 0.0;
        if fnt.mvar > 0 && (font_position || use_thickness) {
            let dp, dt = underline_var(es, face);
            pos_delta = dp;
            th_delta = dt;
        }
        let default_th = if use_thickness { max(1.0, r0(((fnt.underline_th as f64) + th_delta) * size / fnt.upem)) }
            else { max(1.0, size / 10.0) };
        let th = deco_length(es, st, X_TEXT_DECORATION_THICKNESS, font_size, default_th, true);
        // A propagated underline stays on the decorating baseline even
        // when an inline descendant raises or lowers its own text.
        var shift = 0.0;
        var b = f.box;
        while owner >= 0 && b >= 0 && b != owner {
            let q = es.boxes[b];
            if q.kind == BX_INLINE { shift += inl_shift(es, b); }
            else if q.kind != BX_TEXT && !q.anon { break; }
            b = q.parent;
        }
        let base = if turn == 0 { r0(dev_y(es, es.boxes[f.box].ay + f.base - shift)) }
            else { -turn as f64 * r0(dev_x(es, es.boxes[f.box].ax + f.base + turn as f64 * shift)) };
        let asc = face_asc(es, face, s_fs(es, metrics)) * es.p_s;
        let c = if shadow >= 0 { shadow } else { s_color(es, st, X_TEXT_DECORATION_COLOR) };
        if (c & 255) == 0 { return; }
        let style = s_kw(es, st, X_TEXT_DECORATION_STYLE);
        let l, r = deco_insets(es, st, owner, fi, last, hi - lo, turn);
        var x0 = deco_device(es, x + lo + l, turn);
        var x1 = deco_device(es, x + hi - r, turn);
        // Snap explicit RTL insets like the corresponding clipping edges.
        // Leave the untouched sides and un-inset glyph geometry alone.
        if turn == 0 && owner >= 0 && (l != 0.0 || r != 0.0) && is_rtl(es, owner) {
            if l != 0.0 { x0 = r0(x0); }
            if r != 0.0 { x1 = r0(x1); }
        }
        if x1 <= x0 { return; }
        var pattern_origin = x0;
        if turn == 0 && owner >= 0 && (style == W_DOTTED || style == atom(es, "wavy")) {
            let root = ifc_root(es, f.box);
            var decorating = owner;
            // Anonymous text or inline continuations can share the
            // decorator's style. Match the same owner used for insets.
            while es.boxes[decorating].parent >= 0 && es.boxes[es.boxes[decorating].parent].st == st {
                decorating = es.boxes[decorating].parent;
            }
            // Adjacent inline fragments use a common coordinate system
            // even when a descendant splits the decorating inline.
            if root >= 0 && (es.boxes[root].st == st || es.boxes[decorating].kind == BX_INLINE) { decorating = root; }
            let decor_box = es.boxes[decorating];
            if decor_box.kind != BX_INLINE && decor_box.kind != BX_TEXT {
                pattern_origin = deco_device(es, decor_box.ax + lb_bl(es, decor_box) + lb_pl(es, decor_box), turn);
            }
        }
        if owner >= 0 && turn == 0 {
            let a, b = decoration_space_edges(es, fi, last, x);
            if a >= 0.0 { x0 = max(x0, a); }
            if b >= 0.0 { x1 = min(x1, b); }
            if x1 <= x0 { return; }
        }
        var spaces: f64[>..] = [];
        let text_style = es.boxes[f.box].st;
        let skip = sv(es, text_style, X_TEXT_DECORATION_SKIP_SPACES).s;
        if owner >= 0 && turn == 0 && skip >= 0 && str_eq_ascii(es, skip, "all") {
            let text_face = style_face(es, text_style);
            let text_size = s_fs(es, text_style);
            let spacing = s_len(es, text_style, X_LETTER_SPACING, 0.0);
            for k in fi..last + 1 {
                let g = visible_fragment(es, k);
                if g.rev || spacing < 0.0 { continue; }
                let left = x + g.x - f.x;
                var pen = left;
                var gap_end: i64 = -1;
                var prev: i64 = -1;
                var pf: i64 = -1;
                var i: i64 = 0;
                while i < g.n {
                    let shown, glyph, used, ch = next_glyph(es, text_face, g.s + i, g.s + g.n, spacing == 0.0);
                    i += used;
                    if prev >= 0 && pf == shown { pen += pair_px(es, shown, prev, glyph, text_size); }
                    // Close the preceding space at the actual next glyph origin.
                    if gap_end >= 0 {
                        spaces[gap_end] = max(spaces[gap_end - 1], dev_x(es, pen));
                        gap_end = -1;
                    }
                    let to = if i == g.n { left + g.w } else { pen + adv_px(es, shown, glyph, ch, text_size) + letter_gap(es, g.s + i - used, g.s + i, g.s + g.n, spacing) };
                    let space = decoration_spacer(ch) || ch == 9 || ch == 0x202F;
                    if space || i == g.n && k == last && spacing > 0.0 {
                        let from = if space { pen - spacing } else { to - spacing };
                        let a = dev_x(es, from);
                        let b = dev_x(es, to);
                        if b > a {
                            let n = spaces.len;
                            if n >= 2 && spaces[n - 1] >= a { spaces[n - 1] = max(spaces[n - 1], b); }
                            else { spaces.push(a); spaces.push(b); }
                            if space { gap_end = spaces.len - 1; }
                        }
                    }
                    pen = to;
                    prev = glyph;
                    pf = shown;
                }
            }
        }
        let wm = s_kw(es, es.boxes[f.box].st, X_WRITING_MODE);
        let central = turn != 0 && text_orientation(es, es.boxes[f.box].st) >= 0 && (wm == W_VERTICAL_RL || wm == W_VERTICAL_LR);
        var right = false;
        var center = base;
        if central {
            let desc = face_desc(es, face, s_fs(es, metrics)) * es.p_s;
            center -= floor((asc - desc) * 0.5);
            let pos, _style = kept_of(es, st, "text-underline-position", "", "", true);
            if pos >= 0 && has_word(es, pos, "right") { right = true; }
            else if pos < 0 || !has_word(es, pos, "left") {
                let lang = element_lang(es, es.styles[st].node);
                right = lang >= 0 && (lang_matches(es, lang, atom(es, "ja")) || lang_matches(es, lang, atom(es, "ko")) || lang_matches(es, lang, atom(es, "mn")));
            }
        }
        let edge = floor(size / 2.0) + 1.0;
        if (want & 1) != 0 {
            var auto = if central { 0.0 } else { max(1.0, ceil_f(th / 2.0)) };
            var font_offset = 0.0;
            if under {
                // Start below the decorating font's descent, then apply
                // the specified offset relative to that edge.
                font_offset = face_desc(es, face, font_size) * es.p_s + 1.0;
                auto = 0.0;
            } else if font_position {
                // post measures the top of the line above the baseline.
                font_offset = -((fnt.underline_pos as f64) + pos_delta) * size / fnt.upem;
                auto = 0.0;
            }
            let offset = deco_length(es, st, X_TEXT_UNDERLINE_OFFSET, font_size, auto, false);
            let y = if right { center - edge - offset - th } else if central { center + edge + offset } else { base + font_offset + offset };
            // Avoid tracing every glyph outline for a fully clipped underline.
            let top_px = floor(y + 0.5);
            let outside = turn == 0 && deco_outside_y(es, style, top_px, th);
            es.gaps.clear();
            if !outside && s_kw(es, st, X_TEXT_DECORATION_SKIP_INK) != W_NONE {
                let top = y - base - shift * es.p_s;
                for k in fi..(last + 1) {
                    let g = visible_fragment(es, k);
                    ink_gaps(es, g, x + deco_start(g, turn) - deco_start(f, turn), top, top + th, min(th, 13.0), turn);
                }
            }
            if !outside { draw_deco(es, style, x0, x1, top_px, th, c, if right { -1.0 } else { 1.0 }, turn, pattern_origin, spaces[..]); }
        }
        es.gaps.clear();
        if (want & 2) != 0 {
            let y = if right { center + edge } else if central { center - edge - th } else { base - asc - max(1.0, floor(th)) };
            draw_deco(es, style, x0, x1, floor(y + 0.5), th, c, if right { 1.0 } else { -1.0 }, turn, pattern_origin, spaces[..]);
        }
        if (want & 4) != 0 { draw_deco(es, style, x0, x1, floor((if central { center } else { base - asc / 3.0 }) - th / 2.0 + 0.5), th, c, 0.0, turn, pattern_origin, spaces[..]); }
    }
}
// Is the fragment after fi more of the same text on its line?
fn frag_goes_on(es: const Es&, fi: i64, turn: i64) -> bool {
    let a = es.frags[fi];
    let b = es.frags[fi + 1];
    return a.k == 1 && b.k == 1 && a.cut < 0 && b.cut < 0 && a.box == b.box && a.base == b.base && abs_f(deco_start(a, turn) + deco_span(a, turn) - deco_start(b, turn)) < 0.01;
}
// A length of a decoration in pixels of the device.
fn deco_length(es: Es&, st: i64, p: i64, font_size: f64, other: f64, least: bool) -> f64 {
    let v = sv(es, st, p);
    if v.k != CV_LEN && v.k != CV_CALC { return other; }
    // Percentages use the decorating box's font. A nested block
    // establishes its own metrics while an inline keeps the parent's.
    let d = r0(s_len(es, st, p, font_size) * es.p_s);
    if least { return max(1.0, d); }
    return d;
}
// Where the letters of a fragment cross the band from y0 to y1 under their
// baseline, with some room: pairs on es.gaps, in the device's pixels.
fn ink_gaps(es: Es&, f: Frag, x: f64, y0: f64, y1: f64, room: f64, turn: i64) {
    let st = es.boxes[f.box].st;
    let face = style_face(es, st);
    let fs = s_fs(es, st);
    let sp = s_len(es, st, X_LETTER_SPACING, 0.0);
    var pen = x;
    var prev: i64 = -1;
    var pf: i64 = -1;
    var i: i64 = 0;
    while i < f.n {
        let shown, g, used, c = next_glyph(es, face, f.s + i, f.s + f.n, sp == 0.0);
        i += used;
        if prev >= 0 && pf == shown { pen += pair_px(es, shown, prev, g, fs); }
        prev = g;
        pf = shown;
        let dx = deco_device(es, pen, turn);
        pen += adv_px(es, shown, g, c, fs) + letter_gap(es, f.s + i - used, f.s + i, f.s + f.n, sp);
        if g == 0 || (c == 32 || c == 0xA0) && shown < BUILTIN_FACES || is_unseen(c) { continue; }
        let k = fs * es.p_s / es.faces[shown].upem;
        es.segs.clear();
        glyph_outline(es, shown, g, k, 0.0, 0.0, 0.0 - k, 0.0, 0.0, 0);
        var lo = 1000000.0;
        var hi = -1000000.0;
        var j: i64 = 0;
        while j + 3 < es.segs.len {
            var ax = es.segs[j]; var ay = es.segs[j + 1]; var bx = es.segs[j + 2]; var by = es.segs[j + 3];
            j += 4;
            if ay > by { let tx = ax; ax = bx; bx = tx; let ty = ay; ay = by; by = ty; }
            // A contour touching the line but not crossing its interior
            // leaves no ink to skip.
            if by <= y0 || ay >= y1 { continue; }
            if ay < y0 { ax += (bx - ax) * (y0 - ay) / (by - ay); ay = y0; }
            if by > y1 { bx = ax + (bx - ax) * (y1 - ay) / (by - ay); }
            lo = min(lo, min(ax, bx));
            hi = max(hi, max(ax, bx));
        }
        if hi >= lo { es.gaps.push(dx + lo - room); es.gaps.push(dx + hi + room); }
    }
    es.segs.clear();
}
// Conservative bounds for horizontal ink, in device pixels.
fn deco_outside_y(es: Es&, style: i64, y: f64, th: f64) -> bool {
    // Ink outside the final clip can blur back into it. In a shadow pass,
    // let fill_shape clip the source to the expanded mask on both axes.
    if es.sh_on { return false; }
    let bottom = y + max(1.0, floor(th));
    if y < es.cy1 as f64 && bottom > es.cy0 as f64 { return false; }
    // Double adds a band on either side. For the curve in deco_part,
    // |mid-y| <= 2.5w, |dy| <= 1.875w and half < 1.1w (|sy/sx| <= 2).
    let reach = if style == W_DOUBLE { floor(th + 1.0) }
        else if style == atom(es, "wavy") { 6.0 * max(1.0, th) } else { 0.0 };
    return y - reach >= es.cy1 as f64 || bottom + reach <= es.cy0 as f64;
}
// One line of a decoration, without the parts in es.gaps.
fn draw_deco(es: Es&, style: i64, x0: f64, x1: f64, y: f64, th: f64, c: i64, side: f64, turn: i64, pattern_origin: f64, spaces: const f64[:]) {
    if turn == 0 && deco_outside_y(es, style, y, th) { return; }
    var from = x0;
    var i: i64 = 0;
    var j: i64 = 0;
    while from < x1 {
        let ink = i + 1 < es.gaps.len;
        let space = j + 1 < spaces.len;
        var to = x1;
        var next = x1;
        // Walk both gap lists once, preserving the original pattern origin.
        if space && (!ink || spaces[j] <= es.gaps[i]) {
            to = min(x1, spaces[j]); next = min(x1, spaces[j + 1]); j += 2;
        } else if ink {
            to = min(x1, es.gaps[i]); next = min(x1, es.gaps[i + 1]); i += 2;
        }
        if to > from { deco_part(es, style, x0, x1, from, to, y, th, c, side, turn, pattern_origin); }
        from = max(from, next);
    }
}
fn deco_shape(es: Es&, s: const Shape&, c: i64, turn: i64) {
    if turn == 0 { fill_shape(es, s, c, 1.0); }
    else if turn > 0 { let rotated = Shape { x0: -s.y1, y0: s.x0, x1: -s.y0, y1: s.x1 }; fill_shape(es, rotated, c, 1.0); }
    else { let rotated = Shape { x0: s.y0, y0: -s.x1, x1: s.y1, y1: -s.x0 }; fill_shape(es, rotated, c, 1.0); }
}
fn deco_part(es: Es&, style: i64, x0: f64, x1: f64, from: f64, to: f64, y: f64, th: f64, c: i64, side: f64, turn: i64, pattern_origin: f64) {
    let t = max(1.0, floor(th));
    let crop = turn == 0 && !es.sh_on;
    if style == W_DOTTED || style == W_DASHED {
        var on = t;
        var off = t;
        if style == W_DASHED { if t >= 3.0 { on = t * 2.0; } else { on = t * 3.0; off = t * 2.0; } }
        // One horizontal dotted decoration has a fixed period, including
        // across inline boundaries and ink gaps. Start at the first dot
        // that could touch this slice rather than replaying the prefix.
        let continuous = turn == 0 && style == W_DOTTED;
        let least = max(1.0, floor((x1 - x0 + off) / (on + off)));
        if !continuous && least > 1.0 {
            let wide = (x1 - x0 - least * on) / (least - 1.0);
            let tight = (x1 - x0 - (least + 1.0) * on) / least;
            if tight <= 0.0 || abs_f(wide - off) < abs_f(tight - off) { off = wide; } else { off = tight; }
        }
        let pitch = on + max(off, 0.5);
        var p = if continuous { pattern_origin + floor((from - pattern_origin) / pitch) * pitch } else { x0 };
        // Jump whole periods to the clip for distant runs, retaining the
        // previous period in case it straddles the first visible pixel.
        if crop && p + pitch < es.cx0 as f64 {
            p += (floor(((es.cx0 as f64) - p) / pitch) - 1.0) * pitch;
        }
        let stop = if crop { min(to, es.cx1 as f64) } else { to };
        // A round dot crossing a cut still has one centre. Clip each
        // half to the current run so translucent edges paint once.
        let left = es.cx0; let right = es.cx1;
        if continuous && t > 3.0 {
            es.cx0 = max(left, r0(from) as! i64);
            es.cx1 = min(right, r0(to) as! i64);
        }
        while p < stop {
            let a = max(p, from);
            let z = min(p + on, to);
            if z > a {
                if style == W_DOTTED && t > 3.0 {
                    let u = p + t / 2.0;
                    let v = y + t / 2.0;
                    if turn == 0 { fill_circle(es, u, v, t / 2.0, c, 1.0); }
                    else { fill_circle(es, -turn as f64 * v, turn as f64 * u, t / 2.0, c, 1.0); }
                }
                else { let s = Shape { x0: a, y0: y, x1: z, y1: y + t }; deco_shape(es, s, c, turn); }
            }
            p += pitch;
        }
        es.cx0 = left; es.cx1 = right;
        return;
    }
    if style == atom(es, "wavy") {
        let w = max(1.0, th);
        let reach = 0.5 + 2.0 * w;
        let step = w * 2.75;
        let mid = y + w / 2.0 + side * (w + 1.0);
        // Phase is relative to pattern_origin, so off-clip pixels need no
        // curve evaluation. The clip is in device pixels for horizontal text.
        var px = if crop { max(floor(from), es.cx0 as f64) } else { floor(from) };
        let stop = if crop { min(to, es.cx1 as f64) } else { to };
        while px < stop {
            let at = px + 0.5 - pattern_origin;
            let u = at - floor(at / (step * 2.0)) * step * 2.0;
            var a = 0.0;
            var z = 1.0;
            for k in 20 { let m = (a + z) / 2.0; if 3.0 * m * (1.0 - m) * step + m * m * m * step * 2.0 < u { a = m; } else { z = m; } }
            let m = a;
            let dy = 3.0 * (1.0 - m) * m * (1.0 - 2.0 * m) * reach;
            let sx = 3.0 * step * (1.0 - 2.0 * m) + 6.0 * m * m * step;
            let sy = 3.0 * reach * (1.0 - 6.0 * m + 6.0 * m * m);
            let half = w / 2.0 * sqrt(1.0 + (sy / max(sx, 0.1)) * (sy / max(sx, 0.1)));
            let s = Shape { x0: max(px, from), y0: mid + dy - half, x1: min(px + 1.0, to), y1: mid + dy + half };
            deco_shape(es, s, c, turn);
            px += 1.0;
        }
        return;
    }
    let s = Shape { x0: from, y0: y, x1: to, y1: y + t };
    deco_shape(es, s, c, turn);
    if style == W_DOUBLE {
        var d = floor(th + 1.0);
        if side < 0.0 { d = 0.0 - d; }
        let s2 = Shape { x0: from, y0: y + d, x1: to, y1: y + d + t };
        deco_shape(es, s2, c, turn);
    }
}
// The shadows of a text fragment.
// Shadow offsets are physical even when the baseline is vertical.
fn draw_oriented_run(es: Es&, st: i64, f: Frag, x: f64, y: f64, color: i64) {
    if vertical_run(es, es.boxes[f.box]) {
        let start = if s_kw(es, st, X_WRITING_MODE) == W_SIDEWAYS_LR { y + f.h } else { y };
        draw_glyph_run(es, st, f.s, f.n, start, x, color, 1.0, 0.0, true);
    } else {
        draw_text(es, st, f.s, f.n, text_ink_x(es, f, st, x), y, color, 1.0, 0.0);
    }
}
fn draw_text_shadows(es: Es&, f: Frag, x: f64, y: f64, fi: i64) {
    draw_shadows_at(es, es.boxes[f.box].st, f, x, y, fi);
}
// Text and SVG paint the last shadow first. Consume one layer at a
// time, keeping commas inside CSS functions in their own tokens.
fn text_shadow_layer(es: Es&, st: i64, mark: i64, end: i64) -> i64, f64, f64, f64, i64 {
    var start = end;
    while start > mark && !(es.vt[start - 1].t == VT_CHAR && es.vt[start - 1].s == ',') { start -= 1; }
    var l0 = 0.0; var l1 = 0.0; var l2 = 0.0;
    var k: i64 = 0;
    var color = s_color_own(es, st);
    var i = start;
    while i < end {
        let t = es.vt[i];
        if t.t == VT_DIM || t.t == VT_NUM || (t.t == VT_FUNC && css_is_math(es, t.s)) {
            let d = css_calc_tok(es, t, fs_for(es, st), 0.0);
            if k == 0 { l0 = d; } else if k == 1 { l1 = d; } else { l2 = max(0.0, d); }
            k += 1;
        }
        else { let c = s_color_tok(es, st, t); if c >= 0 { color = c; } }
        i += 1;
    }
    return start - 1, l0, l1, l2, if k < 2 { 0 } else { color };
}
fn draw_shadows_at(es: Es&, st: i64, f: Frag, x: f64, y: f64, fi: i64 = -1) {
    let v = sv(es, st, X_TEXT_SHADOW);
    if v.k != CV_STR { return; }
    let mark = es.vt.len;
    let q = es.strs[v.s];
    css_tokens(es, q.start, q.start + q.len);
    var end = es.vt.len;
    while end > mark {
        let next, l0, l1, l2, color = text_shadow_layer(es, st, mark, end);
        end = next;
        if (color & 255) == 0 { continue; }
        if l2 == 0.0 {
            // The whole unblurred layer is behind the next shadow.
            // Translate the origin so glyphs, lines and ink gaps move together.
            let px = es.p_x;
            let py = es.p_y;
            es.p_x -= l0;
            es.p_y -= l1;
            let vertical = es.boxes[f.box].vertical_stack;
            let turn = if !vertical { 0 } else if s_kw(es, st, X_WRITING_MODE) == W_SIDEWAYS_LR { -1 } else { 1 };
            let pen = if turn == 0 { x } else if turn > 0 { y } else { -y - f.h };
            if fi >= 0 { draw_lines(es, fi, pen, false, turn, color); }
            draw_oriented_run(es, st, f, x, y, color);
            if fi >= 0 { draw_lines(es, fi, pen, true, turn, color); }
            es.p_x = px;
            es.p_y = py;
            continue;
        }
        // Use the same translated backdrop for text and decoration masks.
        let px = es.p_x;
        let py = es.p_y;
        es.p_x -= l0;
        es.p_y -= l1;
        blur_text(es, st, f, x, y, l2 * es.p_s / 2.0, color, fi);
        es.p_x = px;
        es.p_y = py;
    }
    es.vt.resize(mark);
}
// Text blurred, its baseline at (x, y).
fn blur_text(es: Es&, st: i64, f: Frag, x: f64, y: f64, sigma: f64, color: i64, fi: i64) {
    let r = ceil_f(sigma * 2.5) as! i64;
    let size = s_fs(es, st) * es.p_s;
    let down = es.boxes[f.box].vertical_stack;
    let x0 = max(es.cx0 - r, (floor(dev_x(es, x) - size) as! i64) - r);
    let x1 = min(es.cx1 + r, (ceil_f(dev_x(es, x + f.w) + size) as! i64) + r);
    let y0 = max(es.cy0 - r, (floor(dev_y(es, y) - size * 1.5) as! i64) - r);
    let y1 = min(es.cy1 + r, (ceil_f(dev_y(es, if down { y + f.h } else { y }) + size) as! i64) + r);
    let w = x1 - x0;
    let h = y1 - y0;
    if w <= 0 || h <= 0 || w * h > 40000000 { return; }
    es.sh_x = x0; es.sh_y = y0; es.sh_w = w; es.sh_h = h;
    es.sh_buf.clear();
    es.sh_tmp.clear();
    es.sh_buf.resize(w * h, 0.0);
    es.sh_tmp.resize(w * h, 0.0);
    es.sh_on = true;
    let turn = if !down { 0 } else if s_kw(es, st, X_WRITING_MODE) == W_SIDEWAYS_LR { -1 } else { 1 };
    let pen = if turn == 0 { x } else if turn > 0 { y } else { -y - f.h };
    if fi >= 0 { draw_lines(es, fi, pen, false, turn, 255); }
    draw_oriented_run(es, st, f, x, y, 255);
    if fi >= 0 { draw_lines(es, fi, pen, true, turn, 255); }
    es.sh_on = false;
    var ks: f64[512] = [0.0; 512];
    let rr = min(r, 255);
    var sum = 0.0;
    for i in 0..(rr * 2 + 1) { let d = (i - rr) as f64; let g = m_exp(0.0 - d * d / (2.0 * sigma * sigma)); ks[i] = g; sum += g; }
    for yy in h { for xx in w {
        var t = 0.0;
        for i in max(0 - rr, 0 - xx)..(min(rr, w - 1 - xx) + 1) { t += es.sh_buf[yy * w + xx + i] * ks[i + rr]; }
        es.sh_tmp[yy * w + xx] = t / sum;
    } }
    let a = ((color & 255) as f64) / 255.0;
    for yy in h { for xx in w {
        let px = x0 + xx;
        let py = y0 + yy;
        if px < es.cx0 || px >= es.cx1 || py < es.cy0 || py >= es.cy1 { continue; }
        var t = 0.0;
        for i in max(0 - rr, 0 - yy)..(min(rr, h - 1 - yy) + 1) { t += es.sh_tmp[(yy + i) * w + xx] * ks[i + rr]; }
        if t > 0.002 { blend(es, px, py, color, a * t / sum); }
    } }
}
fn is_hidden(es: const Es&, st: i64) -> bool { let v = s_kw(es, st, X_VISIBILITY); return v == W_HIDDEN || v == W_COLLAPSE; }
fn first_line_color(es: Es&, b: i64, line: i64) -> i64 {
    var box = b;
    while box >= 0 && (es.boxes[box].kind != BX_BLOCK || es.boxes[box].ruby != 0) {
        let st = es.boxes[box].st;
        if st >= 0 && es.styles[st].own_color && (es.boxes[box].kind == BX_INLINE || es.boxes[box].ruby == 3) { return s_color_own(es, st); }
        box = es.boxes[box].parent;
    }
    if es.styles[line].own_color { return s_color_own(es, line); }
    return s_color_own(es, es.boxes[b].st);
}
recursive fn paint_item(es: Es&, d: DItem) {
    let b = if d.k == 2 { es.frags[d.f].box } else { d.box };
    if b >= 0 && es.boxes[b].ext >= 0 {
        let ext = es.boxes[b].ext;
        let n = es.b_ext[ext].copies_n;
        if n > 0 {
            let start = es.b_ext[ext].copies;
            let x = es.boxes[b].ax;
            let y = es.boxes[b].ay;
            for i in start..start + n {
                es.boxes[b].ax = x + es.slices[i].x;
                es.boxes[b].ay = y + es.slices[i].y;
                paint_single_item(es, d);
            }
            es.boxes[b].ax = x;
            es.boxes[b].ay = y;
            return;
        }
    }
    paint_single_item(es, d);
}
recursive fn paint_single_item(es: Es&, d: DItem) {
    if d.box >= 0 && es.boxes[d.box].st >= 0 { let x = es.boxes[d.box]; es.cx_st = x.st; es.cx_lh = x.st; es.cx_node = x.node; if x.node < 0 { es.cx_node = es.styles[x.st].node; } }
    if d.k == 2 {
        let f = visible_fragment(es, d.f);
        if f.k == 1 && f.n == 0 { return; }
        let q = es.boxes[f.box];
        if is_hidden(es, q.st) { return; }
        set_clip(es, if q.kind == BX_BLOCK && (f.k == 1 || f.st >= 0) { q.iclip } else { q.clip });
        let x = q.ax + f.x;
        let y = q.ay + f.y;
        let dy0 = dev_y(es, y);
        let dy1 = dev_y(es, y + f.h);
        if dy0 > (es.ph as f64) + es.band_reach || dy1 < -es.band_reach { return; }
        if es.cx1 <= es.cx0 || es.cy1 <= es.cy0 { return; }
        if !q.vertical_stack && !es.record_spans && (f.k == 2 || (sv(es, q.st, X_TEXT_SHADOW).k != CV_STR && !es.has_emphasis)) {
            let cmarg = max(32.0, f.h * es.p_s);
            if dy0 >= (es.cy1 as f64) + cmarg || dy1 <= (es.cy0 as f64) - cmarg {
                // The glyphs are outside, but a thick or offset line can still
                // reach the clip. Keep the normal ancestor, phase and selection
                // logic without rasterizing the off-clip text.
                if f.k == 1 && (f.st < 0 || s_num(es, f.st, X_OPACITY, 1.0) > 0.0) {
                    draw_lines(es, d.f, x, false);
                    draw_lines(es, d.f, x, true);
                }
                return;
            }
            let dx0 = dev_x(es, x);
            let dx1 = dev_x(es, x + f.w);
            if dx0 >= (es.cx1 as f64) + cmarg || dx1 <= (es.cx0 as f64) - cmarg { return; }
        }
        let alpha = if f.st >= 0 { s_num(es, f.st, X_OPACITY, 1.0) } else { 1.0 };
        if alpha <= 0.0 { return; }
        // Blending and the root inline background need the raster buffer.
        if es.record_spans && f.st >= 0 && (alpha < 1.0 || f.k == 2) { es.span_failed = true; return; }
        if f.k == 2 && f.st >= 0 && q.kind == BX_INLINE {
            swap_line_inline(es, f.box);
            draw_decor(es, f.box, x, y, f.w, f.h, f.lo, f.ro);
            swap_line_inline(es, f.box);
            return;
        }
        if f.k == 2 && f.st >= 0 {
            fill_rect(es, dev_x(es, x), dev_y(es, y), dev_x(es, x + f.w), dev_y(es, y + f.h),
                      s_color(es, f.st, X_BACKGROUND_COLOR), alpha);
            return;
        }
        if f.k == 2 { draw_decor(es, f.box, x, y, f.w, f.h, f.lo, f.ro); return; }
        let sa, sz = chosen_part(es, f, q.node);
        let hi = if es.hi_spans.len > 0 { dict_or(es.hi_at, q.node, -1) } else { -1 };
        if (hi >= 0 || sz > sa) && draw_highlights(es, d.f, hi, x, y, sa, sz) { return; }
        if sz > sa && s_kw(es, q.st, X_USER_SELECT) != W_NONE { fill_text_part(es, f, x, y, sa, sz, CHOSEN); }
        let text_st = if f.st >= 0 && q.kind != BX_BLOCK && es.boxes[d.box].ruby == 0 && style_face(es, q.st) == style_face(es, es.boxes[d.box].st) && s_fs(es, q.st) == s_fs(es, es.boxes[d.box].st) { f.st as i64 } else { q.st };
        let text_col = if f.st >= 0 { first_line_color(es, f.box, f.st) } else { s_color_own(es, text_st) };
        if q.vertical_stack {
            draw_text_shadows(es, f, q.ax + f.base, y, d.f);
            let up = s_kw(es, text_st, X_WRITING_MODE) == W_SIDEWAYS_LR;
            let turn = if up { -1 } else { 1 };
            let pen = if up { -y - f.h } else { y };
            draw_lines(es, d.f, pen, false, turn);
            draw_oriented_run(es, text_st, f, q.ax + f.base, y, text_col);
            draw_lines(es, d.f, pen, true, turn);
            if es.has_emphasis { draw_emphasis(es, text_st, f.box, f.s, f.n, q.ax + f.base, y, text_col, alpha, true, f.d0 + f.dn); }
            return;
        }
        // justified spaces and letters carry their own widths
        if es.record_spans && sv(es, q.st, X_TEXT_SHADOW).k == CV_STR { es.span_failed = true; return; }
        draw_text_shadows(es, f, x, q.ay + f.base, d.f);
        draw_lines(es, d.f, x, false);
        draw_text(es, text_st, f.s, f.n, text_ink_x(es, f, text_st, x), q.ay + f.base, text_col, alpha, 0.0);
        if es.has_emphasis { draw_emphasis(es, text_st, f.box, f.s, f.n, text_ink_x(es, f, text_st, x), q.ay + f.base, text_col, alpha, false, f.d0 + f.dn); }
        draw_lines(es, d.f, x, true);
        return;
    }
    let q = es.boxes[d.box];
    if q.ctl == CT_GENERATED && !is_hidden(es, q.st) {
        set_clip(es, q.clip);
        let _drew = draw_replaced_image(es, d.box);
        return;
    }
    if q.ctl == CT_MARK && q.kind == BX_REPL && !is_hidden(es, q.st) {
        set_clip(es, q.clip);
        let rtl = s_kw(es, q.st, X_DIRECTION) == W_RTL;
        var x = q.ax;
        if rtl { x += q.w; }
        if lb_mkind(es, q) == MARK_IMAGE { draw_marker_image(es, d.box); return; }
        if lb_mkind(es, q) == MARK_FALLBACK { draw_failed_image(es, d.box); return; }
        draw_mark(es, q.st, lb_mkind(es, q), x, q.ay + q.h, rtl);
        return;
    }
    if d.k == 5 { if !is_hidden(es, q.st) { draw_shared(es, d.box); } return; }
    if q.anon || q.hid || is_hidden(es, q.st) { return; }
    let reach = 100.0 + es.band_reach;
    if dev_y(es, q.ay) > (es.ph as f64) + reach || dev_y(es, q.ay + q.h) < -reach { return; }
    set_clip(es, q.clip);
    if es.cx1 <= es.cx0 || es.cy1 <= es.cy0 { return; }
    if d.k != DL_OUTLINE && !q.vertical_stack && !es.record_spans && !lb_ruled(es, q) && d.box != es.root_box &&
       (q.node < 0 || (es.nodes[q.node].name != A_BODY && es.nodes[q.node].name != A_HTML)) &&
       sv(es, q.st, X_BOX_SHADOW).k != CV_STR && sv(es, q.st, X_BORDER_IMAGE_SOURCE).k != CV_STR &&
       sv(es, q.st, X_BORDER_SHAPE).k != CV_STR {
        if dev_y(es, q.ay) >= (es.cy1 as f64) + 16.0 || dev_y(es, q.ay + q.h) <= (es.cy0 as f64) - 16.0 ||
           dev_x(es, q.ax) >= (es.cx1 as f64) + 16.0 || dev_x(es, q.ax + q.w) <= (es.cx0 as f64) - 16.0 {
            return;
        }
    }
    if d.k == DL_OUTLINE {
        if q.w > 0.0 || q.h > 0.0 {
            let shape = box_shape(es, d.box, q.ax, q.ay, q.w, q.h);
            draw_outline(es, q.st, shape);
        }
        return;
    }
    // Captions are stored in logical order, but vertical slices and
    // their offsets already run from the physical left edge.
    let top = lb_cap_t(es, q);
    let bottom = lb_cap_b(es, q);
    let vertical_caps = q.vertical_stack && (top > 0.0 || bottom > 0.0);
    let reverse_caps = vertical_caps && writing_axis(s_kw(es, q.st, X_WRITING_MODE)) < 0;
    let cap_left = if reverse_caps { bottom } else { top };
    let cap_right = if reverse_caps { top } else { bottom };
    if lb_sl_n(es, q) > 0 {
        // each piece of what is cut between columns
        for i in lb_sl(es, q)..lb_sl(es, q) + lb_sl_n(es, q) {
            let s = es.slices[i];
            // The caption fragment can include the grid's leading
            // spacing in its bounds. The grid paints only where it starts.
            if top > 0.0 && i + 1 < lb_sl(es, q) + lb_sl_n(es, q) {
                let next = es.slices[i + 1];
                let start = if reverse_caps { next.all - next.off - next.w } else { next.off };
                if start <= top + 0.01 { continue; }
            }
            set_clip(es, column_piece_clip(es, q.clip, s.before_clip));
            if q.vertical_stack {
                let left = r0(dev_x(es, q.ax + s.x)) as! i64;
                let right = r0(dev_x(es, q.ax + s.x + s.w)) as! i64;
                if s.off > 0.0 { es.cx0 = max(es.cx0, left); }
                if s.off + s.w < s.all - 0.01 { es.cx1 = min(es.cx1, right); }
                let end = s.all - cap_right;
                if s.off + s.w <= cap_left || s.off >= end { continue; }
                draw_decor(es, d.box, q.ax + s.x - s.off + cap_left, q.ay + s.y, end - cap_left, s.h, false, false);
                continue;
            }
            let a = r0(dev_y(es, q.ay + s.y)) as! i64;
            let z = r0(dev_y(es, q.ay + s.y + s.h)) as! i64;
            // Keep a visible sliver when the two snapped edges meet.
            // Chromium drops fragments up to four 1/64 px units.
            let thin = z == a && s.h * es.p_s > 0.0625;
            let edge = if thin { a + 1 } else { z };
            if s.off > 0.0 { es.cy0 = max(es.cy0, a); }
            if s.off + s.h < s.all - 0.01 { es.cy1 = min(es.cy1, edge); }
            let end = s.all - bottom;
            if top > 0.0 && s.off + s.h <= top + lb_bt(es, q) + 0.01 { continue; }
            if s.off >= end { continue; }
            let start = if top > 0.0 && s.off > top && s.off <= top + lb_bt(es, q) + 0.01 { s.off } else { top };
            let extend = if thin && end == s.all && s.off + s.h >= s.all - 0.01 {
                ((edge as f64) - dev_y(es, q.ay + s.y + s.h)) / es.p_s
            } else { 0.0 };
            draw_decor(es, d.box, q.ax + s.x, q.ay + s.y - s.off + start, s.w, end - start + extend, false, false);
        }
        set_clip(es, q.clip);
    }
    else if vertical_caps { draw_decor(es, d.box, q.ax + cap_left, q.ay, q.w - cap_left - cap_right, q.h, false, false); }
    else { draw_decor(es, d.box, q.ax, q.ay + top, q.w, q.h - top - bottom, false, false); }
    if lb_cr_n(es, q) > 0 { draw_rules(es, d.box); }
    if lb_gaps(es, q) >= 0 { draw_gaps(es, d.box, lb_gaps(es, q)); }
    if lb_marks(es, q) > 0 { draw_math(es, d.box, q.ax, q.ay); }
    if q.kind == BX_REPL {
        if !draw_replaced_image(es, d.box) { draw_control(es, d.box); }
        if es.hi_spans.len > 0 && (q.ctl == CT_IMG || q.ctl == CT_OTHER) {
            var at = dict_or(es.hi_at, q.node, -1);
            let mark = es.hi_layers.len;
            while at >= 0 {
                let v = es.hi_spans[at];
                let h = highlight_style(es, q.st, v.pe);
                if h.st >= 0 { es.hi_layers.push(h); }
                at = v.next;
            }
            var color = s_color_own(es, q.st);
            let count = es.hi_layers.len - mark;
            for i in count {
                let h = es.hi_layers[mark + count - i - 1];
                if h.fg { color = s_color_own(es, h.st); }
                if h.bg {
                    let bg = sv(es, h.st, X_BACKGROUND_COLOR);
                    let c = if bg.k == CV_KW && bg.s == W_CURRENTCOLOR { color } else { s_color(es, h.st, X_BACKGROUND_COLOR) };
                    fill_rect(es, dev_x(es, q.ax), dev_y(es, q.ay), dev_x(es, q.ax + q.w), dev_y(es, q.ay + q.h), c, 1.0);
                }
            }
            es.hi_layers.resize(mark);
        }
    }
    if lb_marker(es, q) >= 0 { draw_marker(es, d.box); }
}
// Percentages align the same point on the image and content box.
fn object_offset(es: Es&, st: i64, fw: f64, fh: f64) -> f64, f64 {
    let mark = es.vt.len;
    let lo, hi = list_at(es, st, X_OBJECT_POSITION, 0);
    css_tokens(es, lo, hi);
    if es.vt.len == mark { return fw / 2.0, fh / 2.0; }
    let fs = fs_for(es, st);
    let dx, dy = place_at(es, mark, es.vt.len, fs, fw, fh);
    es.vt.resize(mark);
    return dx, dy;
}
// Draw an image in a replaced element's content box.
// Share foreground image painting with PDF output, including content: url().
fn draw_replaced_image(es: Es&, b: i64) -> bool {
    if !es.in_layer { es.fb_clean_bg = -1; }
    let q = es.boxes[b];
    if content_is_image(es, q.st) {
        let pic = content_picture(es, q.st);
        if pic.k == 1 { draw_image(es, b, pic.img); }
        else if pic.k == 2 { draw_drawing(es, b, pic.node); }
        return true;
    }
    let shown = es.node_img.get(q.node);
    let drawing = es.node_svg.get(q.node);
    if shown {
        let img = if s_kw(es, q.st, X_IMAGE_ORIENTATION) == W_NONE { raw_image(es, shown) } else { shown };
        draw_image(es, b, img);
    }
    else if drawing { draw_drawing(es, b, drawing); }
    else if es.nodes[q.node].ns == 1 { svg_box_draw(es, b); }
    else { return false; }
    return true;
}
// Position the selected region, then map back to the full source. The
// element's content box clips the result, so letterboxing can show pixels
// outside the view box.
fn object_area(es: Es&, st: i64, cw: f64, ch: f64, w: f64, h: f64, ratio: bool, sized: bool = true) -> Rect {
    let view = if sized { object_view(es, st, w, h) } else { Rect { x: 0.0, y: 0.0, w: w, h: h } };
    let fit = s_kw(es, st, X_OBJECT_FIT);
    var tw = cw; var th = ch;
    if fit == W_NONE { tw = view.w; th = view.h; }
    else if ratio && (fit == W_CONTAIN || fit == W_COVER || fit == W_SCALE_DOWN) {
        var k = min(cw / view.w, ch / view.h);
        if fit == W_COVER { k = max(cw / view.w, ch / view.h); }
        if fit == W_SCALE_DOWN { k = min(k, 1.0); }
        tw = view.w * k; th = view.h * k;
    }
    let dx, dy = object_offset(es, st, cw - tw, ch - th);
    if view.x == 0.0 && view.y == 0.0 && view.w == w && view.h == h {
        return Rect { x: dx, y: dy, w: tw, h: th };
    }
    let sx = tw / view.w; let sy = th / view.h;
    return Rect { x: dx - view.x * sx, y: dy - view.y * sy, w: w * sx, h: h * sy };
}
// A captured child document has already been laid out at the fitted
// size. Its raster dimensions (including device scale) are not natural
// lengths. Use the same placement for layout, painting and input.
fn embedded_svg_area(es: Es&, b: i64, cw: f64, ch: f64) -> Rect, bool {
    let q = es.boxes[b];
    let n = q.node;
    if n >= 0 && (es.nodes[n].name == A_OBJECT || es.nodes[n].name == A_EMBED) {
        let hit = es.img_size.get(n);
        if hit {
            let size: ImageSize = hit;
            if size.flags >= 0 && cw > 0.0 && ch > 0.0 {
                let z = st_zoom(es, q.st);
                var w = if size.flags & 1 != 0 { size.w * z } else { cw };
                var h = if size.flags & 2 != 0 { size.h * z } else { ch };
                if size.ratio > 0.0 {
                    if size.flags == 0 { w = min(cw, ch * size.ratio); h = w / size.ratio; }
                    else if w <= 0.0 && h > 0.0 { w = h * size.ratio; }
                    else if h <= 0.0 && w > 0.0 { h = w / size.ratio; }
                }
                if w > 0.0 && h > 0.0 {
                    return object_area(es, q.st, cw, ch, w, h, size.ratio > 0.0, size.flags == 3), true;
                }
            }
        }
    }
    return Rect { x: 0.0, y: 0.0, w: cw, h: ch }, false;
}
fn draw_image(es: Es&, b: i64, img: i64) {
    let q = es.boxes[b];
    let m = es.imgs[img];
    let cw = q.w - hedge(es, b); let ch = q.h - vedge(es, b);
    if cw <= 0.0 || ch <= 0.0 || m.w < 1 || m.h < 1 { return; }
    let z = es.p_s;
    let outer = box_shape(es, b, q.ax, q.ay, q.w, q.h);
    let shape = shape_inset(outer, 0.0, r0((lb_bt(es, q) + lb_pt(es, q)) * z), r0((lb_br(es, q) + lb_pr(es, q)) * z), r0((lb_bb(es, q) + lb_pb(es, q)) * z), r0((lb_bl(es, q) + lb_pl(es, q)) * z));
    let fitted, embedded = embedded_svg_area(es, b, cw, ch);
    let area = if embedded { fitted } else { object_area(es, q.st, cw, ch, m.w as f64, m.h as f64, true) };
    let ox = q.ax + lb_bl(es, q) + lb_pl(es, q) + area.x;
    let oy = q.ay + lb_bt(es, q) + lb_pt(es, q) + area.y;
    let iw = area.w; let ih = area.h;
    let near = s_says(es, q.st, X_IMAGE_RENDERING, "pixelated") || s_says(es, q.st, X_IMAGE_RENDERING, "crisp-edges");
    draw_pixels(es, img, shape, r0(dev_x(es, ox)), r0(dev_y(es, oy)), r0(dev_x(es, ox + iw)), r0(dev_y(es, oy + ih)), 1.0, near);
}
// Draw an SVG image in a replaced element's content box.
fn draw_drawing(es: Es&, b: i64, n: i64) {
    let q = es.boxes[b];
    let cw = q.w - hedge(es, b); let ch = q.h - vedge(es, b);
    if cw <= 0.0 || ch <= 0.0 { return; }
    let prev_view = es.svg_view_node;
    let frag = es.node_svg_frag.get(q.node);
    es.svg_view_node = if frag { svg_view_el(es, n, frag) } else { -1 };
    let iw, ih, r = svg_size(es, n);
    // With no natural lengths, use the content box as the default object
    // size. A viewBox alone contributes a ratio under a contain constraint.
    // svg_tile still needs to draw an explicitly sized element when its
    // source has a zero dimension and provides no intrinsic scale.
    var w = iw; var h = ih;
    if w <= 0.0 && h <= 0.0 {
        w = cw; h = ch;
        if r > 0.0 { w = min(cw, ch * r); h = w / r; }
    } else if w <= 0.0 { w = if r > 0.0 { h * r } else { cw }; }
    else if h <= 0.0 { h = if r > 0.0 { w / r } else { ch }; }
    let area = object_area(es, q.st, cw, ch, w, h, r > 0.0, iw > 0.0 && ih > 0.0);
    let tw = area.w; let th = area.h;
    let pw = max(1, r0(tw * es.p_s) as! i64); let ph = max(1, r0(th * es.p_s) as! i64);
    if pw > 4000 || ph > 4000 { es.svg_view_node = prev_view; return; }
    set_clip(es, q.iclip);
    let dx = area.x; let dy = area.y;
    let x = q.ax + lb_bl(es, q) + lb_pl(es, q); let y = q.ay + lb_bt(es, q) + lb_pt(es, q);
    let x0 = max(es.cx0, r0(dev_x(es, x)) as! i64);
    let y0 = max(es.cy0, r0(dev_y(es, y)) as! i64);
    let x1 = min(es.cx1, r0(dev_x(es, x + cw)) as! i64);
    let y1 = min(es.cy1, r0(dev_y(es, y + ch)) as! i64);
    svg_tile(es, n, pw, ph, tw * es.p_s, th * es.p_s, st_zoom(es, q.st));
    es.svg_view_node = prev_view;
    es.cx0 = x0; es.cy0 = y0; es.cx1 = x1; es.cy1 = y1;
    layer_onto(es, r0(dev_x(es, x + dx)) as! i64, r0(dev_y(es, y + dy)) as! i64, pw, ph, 1.0, 0);
    set_clip(es, q.clip);
}
// Draw image m stretched over device pixels (x0, y0)..(x1, y1), inside a shape.
fn draw_pixels(es: Es&, img: i64, shape: const Shape&, x0: f64, y0: f64, x1: f64, y1: f64, alpha: f64, near: bool) {
    if x1 <= x0 || y1 <= y0 { return; }
    let m = es.imgs[img];
    let kx = (m.w as f64) / (x1 - x0); let ky = (m.h as f64) / (y1 - y0);
    let px0 = max(es.cx0, floor(max(shape.x0, x0)) as! i64); let py0 = max(es.cy0, floor(max(shape.y0, y0)) as! i64);
    let px1 = min(es.cx1, ceil_f(min(shape.x1, x1)) as! i64); let py1 = min(es.cy1, ceil_f(min(shape.y1, y1)) as! i64);
    let round = is_round(shape);
    if es.record_spans {
        if round || es.cm_on || alpha != 1.0 || near && (kx != 1.0 || ky != 1.0) { es.span_failed = true; return; }
        span_image(es, InkRect { x: px0, y: py0, end: px1, bottom: py1 }, img, x0, y0, kx, ky);
        return;
    }
    if px1 <= px0 || py1 <= py0 { return; }
    if !round && !es.cm_on && alpha == 1.0 && kx == 1.0 && ky == 1.0 && x0 == floor(x0) && y0 == floor(y0) {
        let ox = px0 - (x0 as! i64);
        let oy = py0 - (y0 as! i64);
        let w = px1 - px0;
        let h = py1 - py0;
        if ox >= 0 && ox + w <= m.w && oy >= 0 && oy + h <= m.h {
            let pw = es.pw;
            if !es.in_layer {
                for dy in h {
                    let s_off = m.at + ((oy + dy) * m.w + ox) * 4;
                    let d_off = es.fb_at + ((py0 + dy) * pw + px0) * 3;
                    let src = es.ipix[s_off..s_off + w * 4];
                    let dst = es.fb[d_off..d_off + w * 3];
                    var x: i64 = 0;
                    while x < w {
                        if x + 2 <= w && pixel_pair(src[x * 4..x * 4 + 8], 0) == 0 { x += 2; continue; }
                        let sp = x * 4;
                        let a = src[sp + 3] as i64;
                        if a == 0 { x += 1; continue; }
                        let dp = x * 3;
                        if a == 255 {
                            dst[dp] = src[sp]; dst[dp + 1] = src[sp + 1]; dst[dp + 2] = src[sp + 2];
                        } else {
                            let ia = 255 - a;
                            let v0 = (src[sp] as i64) * a + (dst[dp] as i64) * ia + 128;
                            let v1 = (src[sp + 1] as i64) * a + (dst[dp + 1] as i64) * ia + 128;
                            let v2 = (src[sp + 2] as i64) * a + (dst[dp + 2] as i64) * ia + 128;
                            dst[dp] = ((v0 + (v0 >> 8)) >> 8) as! u8;
                            dst[dp + 1] = ((v1 + (v1 >> 8)) >> 8) as! u8;
                            dst[dp + 2] = ((v2 + (v2 >> 8)) >> 8) as! u8;
                        }
                        x += 1;
                    }
                }
                return;
            }
            for dy in h {
                let s_off = m.at + ((oy + dy) * m.w + ox) * 4;
                let row_k = (py0 + dy) * pw + px0;
                let src = es.ipix[s_off..s_off + w * 4];
                let dst = es.fb[es.fb_at + row_k * 3..es.fb_at + (row_k + w) * 3];
                let dla = es.la[es.la_at + row_k..es.la_at + row_k + w];
                var x: i64 = 0;
                while x < w {
                    if x + 2 <= w && pixel_pair(src[x * 4..x * 4 + 8], 0) == 0 { x += 2; continue; }
                    let sp = x * 4;
                    let a = src[sp + 3] as i64;
                    if a == 0 { x += 1; continue; }
                    let dp = x * 3;
                    let da = dla[x] as i64;
                    if a == 255 || da == 0 {
                        dst[dp] = src[sp]; dst[dp + 1] = src[sp + 1]; dst[dp + 2] = src[sp + 2];
                        dla[x] = a as! u8;
                    } else if da == 255 {
                        let ia = 255 - a;
                        let v0 = (src[sp] as i64) * a + (dst[dp] as i64) * ia + 128;
                        let v1 = (src[sp + 1] as i64) * a + (dst[dp + 1] as i64) * ia + 128;
                        let v2 = (src[sp + 2] as i64) * a + (dst[dp + 2] as i64) * ia + 128;
                        dst[dp] = ((v0 + (v0 >> 8)) >> 8) as! u8;
                        dst[dp + 1] = ((v1 + (v1 >> 8)) >> 8) as! u8;
                        dst[dp + 2] = ((v2 + (v2 >> 8)) >> 8) as! u8;
                    } else {
                        let af = (a as f64) / 255.0;
                        let under = (da as f64) / 255.0;
                        let u1 = under * (1.0 - af);
                        let o = af + u1;
                        dst[dp] = (((src[sp] as f64) * af + (dst[dp] as f64) * u1) / o + 0.5) as! u8;
                        dst[dp + 1] = (((src[sp + 1] as f64) * af + (dst[dp + 1] as f64) * u1) / o + 0.5) as! u8;
                        dst[dp + 2] = (((src[sp + 2] as f64) * af + (dst[dp + 2] as f64) * u1) / o + 0.5) as! u8;
                        dla[x] = (o * 255.0 + 0.5) as! u8;
                    }
                    x += 1;
                }
            }
            return;
        }
    }
    if near && kx <= 1.0 && ky <= 1.0 {
        for y in py0..py1 { for x in px0..px1 {
            let px = (x as f64) + 0.5; let py = (y as f64) + 0.5;
            let color, a = img_at(es, m, (px - x0) * kx, (py - y0) * ky, kx, ky, true);
            if a > 0.0 { blend(es, x, y, color, alpha * a * (if round { shape_cov(shape, px, py) } else { 1.0 })); }
        } }
        return;
    }
    if kx <= 1.0 && ky <= 1.0 && (kx != 1.0 || ky != 1.0) {
        for y in py0..py1 {
            let v = ((y as f64) - y0) * ky + ky / 2.0 - 0.5;
            let fv = floor(v);
            let row = m.at + max(0, min(m.h - 1, fv as! i64)) * m.w * 4;
            let next_row = m.at + max(0, min(m.h - 1, (fv as! i64) + 1)) * m.w * 4;
            let ty = v - fv;
            for x in px0..px1 {
                let u = ((x as f64) - x0) * kx + kx / 2.0 - 0.5;
                let color, a = pixel_sample_grow(es, m, u, row, next_row, ty);
                if a <= 0.0 { continue; }
                var cover = alpha * a;
                if round { cover = cover * shape_cov(shape, (x as f64) + 0.5, (y as f64) + 0.5); }
                blend(es, x, y, color, cover);
            }
        }
        return;
    }
    for y in py0..py1 { for x in px0..px1 {
        let color, a = pixel_sample(es, m, ((x as f64) - x0) * kx, ((y as f64) - y0) * ky, kx, ky);
        if a <= 0.0 { continue; }
        var cover = alpha * a;
        if round { cover = cover * shape_cov(shape, (x as f64) + 0.5, (y as f64) + 0.5); }
        blend(es, x, y, color, cover);
    } }
}
// The growing-image loop shares the vertical taps across a row and
// calculates each horizontal tap once. Preserve the generic sampler's
// arithmetic order and alpha normalization, including clamped edge taps.
inline fn pixel_sample_grow(es: const Es&, m: Img, u: f64, row: i64, next_row: i64, ty: f64) -> i64, f64 {
    let fu = floor(u);
    let col = max(0, min(m.w - 1, fu as! i64)) * 4;
    let next_col = max(0, min(m.w - 1, (fu as! i64) + 1)) * 4;
    let tx = u - fu;
    var r = 0.0; var g = 0.0; var b = 0.0; var a = 0.0; var n = 0.0;
    for j in 2 { for i in 2 {
        let at = (if j == 0 { row } else { next_row }) + (if i == 0 { col } else { next_col });
        let wx = if i == 0 { 1.0 - tx } else { tx };
        let wy = if j == 0 { 1.0 - ty } else { ty };
        let k = wx * wy;
        if k <= 0.0 { continue; }
        let pa = k * (es.ipix[at + 3] as f64);
        r += pa * (es.ipix[at] as f64); g += pa * (es.ipix[at + 1] as f64); b += pa * (es.ipix[at + 2] as f64); a += pa; n += k;
    } }
    if a <= 0.0 { return 0, 0.0; }
    let color = (clamp8(r / a) << 24) | (clamp8(g / a) << 16) | (clamp8(b / a) << 8) | 255;
    return color, a / (n * 255.0);
}
// Exact device-pixel alignment needs only one source pixel. Otherwise
// average when shrinking and interpolate the four neighbours when growing.
fn pixel_sample(es: const Es&, m: Img, u0: f64, v0: f64, kx: f64, ky: f64) -> i64, f64 {
    if kx == 1.0 && ky == 1.0 {
        let at = m.at + ((v0 as! i64) * m.w + (u0 as! i64)) * 4;
        let a = es.ipix[at+3];
        if a == 0 { return 0, 0.0; }
        let color = ((es.ipix[at] as i64) << 24) | ((es.ipix[at+1] as i64) << 16) | ((es.ipix[at+2] as i64) << 8) | 255;
        return color, (a as f64) / 255.0;
    }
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
    if a <= 0.0 { return 0, 0.0; }
    let color = (clamp8(r / a) << 24) | (clamp8(g / a) << 16) | (clamp8(b / a) << 8) | 255;
    return color, a / (n * 255.0);
}
// Paint the document rectangle at (x, y) onto a w x h pixel buffer.
recursive fn paint_range(es: Es&, lo: i64, hi: i64) {
    let sc = if !es.in_layer { es.strip_cur } else { -1 };
    var i = lo;
    while i < hi {
        let d = es.dl[i];
        let next_i = if d.k == 3 || d.k == 4 { d.f as i64 } else { i + 1 };
        if sc >= 0 {
            let rng = es.band_ranges[i];
            if rng == 0xFFFFFFFF { i = next_i; continue; }
            let s0 = (rng & 65535) as i64;
            let s1 = (rng >> 16) as i64;
            if sc < s0 || sc > s1 { i = next_i; continue; }
        }
        if d.k == 3 {
            let saved = es.strip_cur;
            es.strip_cur = -1;
            paint_group(es, d.box, i + 1, d.f);
            es.strip_cur = saved;
            i = next_i;
            continue;
        }
        if d.k == 4 { paint_effects(es, d.box, i + 1, d.f); i = next_i; continue; }
        paint_item(es, d);
        i = next_i;
    }
}
// Colour and opacity filters keep pixels at their original coordinates.
// Their children already contribute all the ink to the group's bounds.
fn filter_spreads(es: Es&, st: i64) -> bool {
    return filter_scan(es, st, X_FILTER, true);
}
fn filter_has_url(es: Es&, st: i64, prop: i64) -> bool {
    return filter_scan(es, st, prop, false);
}
fn filter_has_spread(es: Es&, st: i64, prop: i64) -> bool {
    return filter_scan(es, st, prop, true);
}
inline fn ascii_lc(c: i64) -> i64 { if c >= 'A' && c <= 'Z' { return c + 32; } return c; }
fn units_ends_ci(es: const Es&, lo: i64, hi: i64, w: const u8[:]) -> bool {
    if hi - lo < w.len { return false; }
    let at = hi - w.len;
    for i in w.len { if ascii_lc(es.units[at + i] as i64) != (w[i] as i64) { return false; } }
    return true;
}
// A backdrop is clipped to the affected box. An ordinary filter can
// expand its ink. SVG references can read independent resources in either.
fn outside_filter(es: Es&, st: i64, prop: i64) -> bool {
    return filter_scan(es, st, prop, prop == X_FILTER);
}
fn filter_scan(es: Es&, st: i64, prop: i64, check_spread: bool) -> bool {
    let v = sv(es, st, prop);
    if v.k != CV_STR { return false; }
    let q = es.strs[v.s];
    let lo = q.start;
    let hi = q.start + q.len;
    var depth: i64 = 0;
    var tok: i64 = -1;
    var complex = false;
    var i = lo;
    while i < hi {
        let c = es.units[i] as i64;
        if c == '\\' || c == '"' || c == '\'' || (c == '/' && i + 1 < hi && (es.units[i + 1] as i64) == '*') {
            complex = true;
            break;
        }
        if c == '(' {
            if depth == 0 && tok >= 0 {
                if units_eq_ci(es, tok, i, "url") ||
                    (check_spread && (units_eq_ci(es, tok, i, "blur") || units_eq_ci(es, tok, i, "drop-shadow"))) {
                    return true;
                }
            }
            depth += 1;
            tok = -1;
        } else if c == ')' {
            if depth > 0 { depth -= 1; }
            tok = -1;
        } else if depth == 0 {
            if (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c == '-' || c == '_' {
                if tok < 0 { tok = i; }
            } else {
                tok = -1;
            }
        }
        i += 1;
    }
    if !complex { return false; }
    let mark = es.vt.len;
    css_tokens(es, lo, hi);
    var spread = false;
    for k in mark..es.vt.len {
        let t = es.vt[k];
        if t.t == VT_FUNC && (str_eq_ascii(es, t.s, "url") ||
            (check_spread && (str_eq_ascii(es, t.s, "blur") || str_eq_ascii(es, t.s, "drop-shadow")))) {
            spread = true;
            break;
        }
    }
    es.vt.resize(mark);
    return spread;
}
// What items lo..hi of the display list cover, in the coordinates of
// transform ti.
fn items_bounds(es: Es&, lo: i64, hi: i64, ti: i64) -> f64, f64, f64, f64 {
    let x0, y0, x1, y1 = some_bounds(es, lo, hi, ti, -1);
    return x0, y0, x1, y1;
}
// The same of box b (unless -1) and only such boxes in it as are painted apart, by their edges.
fn some_bounds(es: Es&, lo: i64, hi: i64, ti: i64, b: i64) -> f64, f64, f64, f64 {
    // what the items cover, in their own coordinates
    var x0 = 1.0e9; var y0 = 1.0e9; var x1 = -1.0e9; var y1 = -1.0e9;
    var sp_end: i64[16] = [0; 16];
    var sp_edge: f64[16] = [0.0; 16];
    var sp_n: i64 = 0;
    for i in lo..hi {
        while sp_n > 0 && i >= sp_end[sp_n - 1] { sp_n -= 1; }
        let d = es.dl[i];
        if d.k == 3 { continue; }
        if b >= 0 {
            let c = es.boxes[d.box];
            if d.k == 2 || d.box != b && lb_tf(es, c) == ti && s_kw(es, c.st, X_POSITION) == W_STATIC && sv(es, c.st, X_TRANSFORM).k != CV_STR { continue; }
        }
        else if d.k == 4 && !filter_spreads(es, es.boxes[d.box].st) { continue; }
        var q = es.boxes[d.box];
        var r = Rect { x: q.ax, y: q.ay, w: q.w, h: q.h };
        if d.k == 2 { let f = es.frags[d.f]; q = es.boxes[f.box]; r = Rect { x: q.ax + f.x, y: q.ay + f.y, w: f.w, h: f.h }; }
        // through transforms nested inside this one
        var k = lb_tf(es, q);
        while k >= 0 && k != ti {
            let n = es.tforms[k];
            let up = n.parent;
            es.tforms[k].parent = -1;
            r = tf_bounds(es, k, r.x, r.y, r.w, r.h);
            es.tforms[k].parent = up;
            k = up;
        }
        var edge = if b >= 0 { 0.0 } else { 4.0 };
        if b >= 0 { }
        else if sv(es, q.st, X_BOX_SHADOW).k == CV_STR || sv(es, q.st, X_OUTLINE_STYLE).s != W_NONE || sv(es, q.st, X_TEXT_SHADOW).k == CV_STR { edge = 150.0; }
        else if d.k == 4 {
            if filter_has_url(es, q.st, X_FILTER) { edge = 150.0; }
            else {
                let reach = filter_reach(es, q.st, X_FILTER);
                // Align to 2 mod 4 (matching 150.0) so fractional scales keep identical sample phase.
                edge = min(150.0, 2.0 + ceil_f((reach + 2.0) / 4.0) * 4.0);
            }
            if sp_n < 16 && (d.f as i64) > i + 1 {
                let eff = if sp_n > 0 { max(edge, sp_edge[sp_n - 1]) } else { edge };
                sp_end[sp_n] = d.f as i64;
                sp_edge[sp_n] = eff;
                sp_n += 1;
            }
        }
        if b < 0 && sp_n > 0 { edge = max(edge, sp_edge[sp_n - 1]); }
        x0 = min(x0, r.x - edge); y0 = min(y0, r.y - edge); x1 = max(x1, r.x + r.w + edge); y1 = max(y1, r.y + r.h + edge);
    }
    return x0, y0, x1, y1;
}
// Truncate bounded, nonnegative coordinates and channel values. Adding 2^52
// rounds to the nearest integer. Correct any round up before using it as
// an index. All inputs are below 2^30, including the fixed-point stride.
inline fn fast_trunc(x: f64) -> i64 {
    let n = (binary::bits_of_f64(x + 4503599627370496.0) & 4503599627370495) as i64;
    if (n as f64) > x { return n - 1; }
    return n;
}

// Tags describe the four pixels touched by a bilinear sample. Mixed
// footprints have tag 0, uniform secondary colours 1. An empty footprint
// starts at 2 and a primary-colour footprint at 128. Add the radius of
// the largest square of like neighbours, capped within the same class.
// The outermost cells have radius zero. One pass in each direction
// propagates the nearest boundary, including the diagonals.
fn finish_tags(tags: u8[:], w: i64, h: i64) {
    if w < 4 || h < 4 { return; }
    // Forward pass: top-left to bottom-right.
    for y in 1..(h - 2) {
        let prev = tags[(y - 1) * w..y * w];
        let cur = tags[y * w..(y + 1) * w];
        var d = cur[0] as i64;
        var a = prev[0] as i64;
        var b = prev[1] as i64;
        for x in 1..(w - 2) {
            let c = prev[x + 1] as i64;
            let t = cur[x] as i64;
            if t >= 2 {
                let lo = min(min(a, b), min(c, d));
                var v: i64 = 0;
                if t >= 128 {
                    v = min(255, max(128, lo + 1));
                } else {
                    let hi = max(max(a, b), max(c, d));
                    if hi >= 128 { v = 2; }
                    else { v = min(127, max(2, lo + 1)); }
                }
                cur[x] = v as! u8;
                d = v;
            } else {
                d = t;
            }
            a = b;
            b = c;
        }
    }
    // Backward pass: bottom-right to top-left.
    for j in 1..(h - 2) {
        let y = h - 2 - j;
        let next = tags[(y + 1) * w..(y + 2) * w];
        let cur = tags[y * w..(y + 1) * w];
        var x = w - 3;
        var d = cur[x + 1] as i64;
        var c = next[x + 1] as i64;
        var b = next[x] as i64;
        while x >= 1 {
            let a = next[x - 1] as i64;
            let t = cur[x] as i64;
            if t >= 2 {
                let lo = min(min(a, b), min(c, d));
                var v: i64 = 0;
                if t >= 128 {
                    v = min(255, max(128, lo + 1));
                } else {
                    let hi = max(max(a, b), max(c, d));
                    if hi >= 128 { v = 2; }
                    else { v = min(127, max(2, lo + 1)); }
                }
                if v < t { cur[x] = v as! u8; d = v; }
                else { d = t; }
            } else {
                d = t;
            }
            c = b;
            b = a;
            x -= 1;
        }
    }
}

// Classify every 2x2 bilinear cell of a solid coverage mask (with 1 px apron)
// as empty (0), fully opaque (255), or mixed, then compute jump radii.
fn build_fill_tags(mask: const u8[:], w: i64, h: i64, tags: u8[:]) {
    if w < 2 || h < 2 { return; }
    let stride = w + 2;
    for y in 0..(h - 1) {
        let r0 = mask[(y + 1) * stride + 1..(y + 1) * stride + 1 + w];
        let r1 = mask[(y + 2) * stride + 1..(y + 2) * stride + 1 + w];
        let out = tags[y * w..y * w + w];
        for x in 0..(w - 1) {
            let a = r0[x] as i64;
            let b = r0[x + 1] as i64;
            let c = r1[x] as i64;
            let d = r1[x + 1] as i64;
            if (a | b | c | d) == 0 { out[x] = 2; }
            else if (a & b & c & d) == 255 { out[x] = 128; }
            else { out[x] = 0; }
        }
    }
    finish_tags(tags, w, h);
}

// Measure the nontransparent bounds, choose a candidate RGBA colour,
// and build a Chebyshev jump-radius map over all 2x2 bilinear footprints.
fn build_layer_tags(src: const u8[:], w: i64, h: i64, tags: u8[:]) -> i64[4], u32 {
    var ink: i64[4] = [w, h, 0, 0];
    var cand: u32 = 0;
    var votes: i64 = 0;
    let stride = w * 4;
    for y in h {
        let row = y * stride;
        let r0 = src[row..row + stride];
        var l: i64 = 0;
        var r = w;
        while l < r && r0[l * 4 + 3] == 0 { l += 1; }
        if l < r {
            while r > l && r0[r * 4 - 1] == 0 { r -= 1; }
            ink[0] = min(ink[0], l); ink[1] = min(ink[1], y);
            ink[2] = max(ink[2], r); ink[3] = max(ink[3], y + 1);
        }
        if y + 1 >= h || w < 2 { continue; }
        let r1 = src[row + stride..row + stride * 2];
        let out = tags[y * w..y * w + w];
        var p00 = pixel_word(r0, 0);
        var p01 = pixel_word(r1, 0);
        for x in 0..(w - 1) {
            let off = (x + 1) * 4;
            let p10 = pixel_word(r0, off);
            let p11 = pixel_word(r1, off);
            if ((p00 | p10 | p01 | p11) >> 24) == 0 {
                out[x] = 2;
            } else if p00 == p10 && p00 == p01 && p00 == p11 {
                out[x] = 1;
                if votes == 0 { cand = p00; votes = 1; }
                else if p00 == cand { votes += 1; }
                else { votes -= 1; }
            } else {
                out[x] = 0;
            }
            p00 = p10;
            p01 = p11;
        }
    }
    if w >= 2 && h >= 2 && cand != 0 {
        for y in 0..(h - 1) {
            let r0 = src[y * stride..(y + 1) * stride];
            let out = tags[y * w..y * w + w];
            for x in 0..(w - 1) {
                if out[x] == 1 && pixel_word(r0, x * 4) == cand {
                    out[x] = 128;
                }
            }
        }
    }
    finish_tags(tags, w, h);
    return ink, cand;
}

// Bound the whole bilinear footprint, including the transparent apron.
// Round outwards so the regular pixel path still decides edge coverage.
inline fn outer_columns(u: f64, step: f64, inv_step: f64, size: i64, lo: i64, hi: i64) -> i64, i64 {
    let l = -1.0001; let r = (size as f64) + 0.0001;
    if step == 0.0 {
        if u < l || u > r { return lo, lo; }
        return lo, hi;
    }
    let p = (l - u) * inv_step; let q = (r - u) * inv_step;
    let x = max(lo as f64, min(p, q));
    let end = min(hi as f64, max(p, q));
    if !(x < end) { return lo, lo; }
    return fast_trunc(x), min(hi, fast_trunc(end) + 1);
}

// Every pixel in a solid span blends to the same RGB when no earlier
// layer intersects this group. Record the tight transformed bounds and
// return the blended RGB without touching an intermediate scanline buffer.
fn prepare_row(es: Es&, has_primary: bool, red: i64, green: i64, blue: i64, under: i64, item: i64, tight: InkRect) -> bool, u8, u8, u8 {
    if !es.frame_ready { return false, 0, 0, 0; }
    var i: i64 = es.frame_layer_idx;
    if i < 0 || i >= es.frame_layers.len || es.frame_layers[i].item != item {
        i = 0;
        while i < es.frame_layers.len && es.frame_layers[i].item < item { i += 1; }
        if i == es.frame_layers.len || es.frame_layers[i].item != item { return false, 0, 0, 0; }
    }
    es.frame_layers[i].tight = tight;
    if !has_primary || tight.end <= tight.x { return false, 0, 0, 0; }
    // Even an opaque primary colour can have translucent neighbours.
    // The projected rows reuse the backdrop for their edge samples too.
    for j in i { if ink_overlap(tight, es.frame_layers[j].tight) { return false, 0, 0, 0; } }
    let bg = es.frame_key[5] as! i64;
    let r = (red + ((bg >> 24) & 255) * under) / 255;
    let g = (green + ((bg >> 16) & 255) * under) / 255;
    let b = (blue + ((bg >> 8) & 255) * under) / 255;
    return true, r as! u8, g as! u8, b as! u8;
}

struct AffineProj {
    ta: f64, tb: f64, tc: f64, td: f64, te: f64, tf: f64, det: f64,
    x0: f64, y0: f64, k: f64, ps: f64, pdx: f64, pdy: f64,
    dx0: f64, du: f64, dv: f64, inv_step: i64,
    w: i64, h: i64, fb_at: i64, pw: i64,
    ox0: i64, oy0: i64, ox1: i64, oy1: i64,
    ink: i64[4], spans: bool, uniform: bool,
    red: i64, green: i64, blue: i64, weight: i64, under: i64,
    uni_r: u8, uni_g: u8, uni_b: u8,
    bg_r: i64, bg_g: i64, bg_b: i64,
}

fn flush_primary_blend(row_fb: u8[:], start: i64, stop: i64, p: const AffineProj&) {
    if p.weight <= 0 || stop <= start { return; }
    let dst = row_fb[start * 3..stop * 3];
    let size = dst.len;
    let pr1 = p.red + 1; let pg1 = p.green + 1; let pb1 = p.blue + 1; let under = p.under;
    var i: i64 = 0;
    while i + 12 <= size {
        let d = dst[i..i + 12];
        const for <J> in [0, 3, 6, 9] {
            let v0 = pr1 + (d[J] as i64) * under;
            let v1 = pg1 + (d[J + 1] as i64) * under;
            let v2 = pb1 + (d[J + 2] as i64) * under;
            d[J] = ((v0 + (v0 >> 8)) >> 8) as! u8;
            d[J + 1] = ((v1 + (v1 >> 8)) >> 8) as! u8;
            d[J + 2] = ((v2 + (v2 >> 8)) >> 8) as! u8;
        }
        i += 12;
    }
    while i < size {
        let v0 = pr1 + (dst[i] as i64) * under;
        let v1 = pg1 + (dst[i + 1] as i64) * under;
        let v2 = pb1 + (dst[i + 2] as i64) * under;
        dst[i] = ((v0 + (v0 >> 8)) >> 8) as! u8;
        dst[i + 1] = ((v1 + (v1 >> 8)) >> 8) as! u8;
        dst[i + 2] = ((v2 + (v2 >> 8)) >> 8) as! u8;
        i += 3;
    }
}

var alpha_unit: f64[256] = [0.0; 256];
var alpha_id: u8[256] = [0; 256];
var alpha_ready: bool = false;

fn alpha_init() {
    for i in 256 {
        alpha_unit[i] = (i as f64) / 255.0;
        alpha_id[i] = i as! u8;
    }
    alpha_ready = true;
}

// Do not rely on the incremental row calculation to choose between
// neighbouring cells within the rounding margin of a boundary.
inline fn inside_cell(u: f64, v: f64, iu: i64, iv: i64) -> bool {
    let fu = u - (iu as f64); let fv = v - (iv as f64);
    return fu > 0.0001 && fu < 0.9999 && fv > 0.0001 && fv < 0.9999;
}

// Project a retained solid coverage mask onto the opaque canvas.
fn project_solid(fb: u8[:], src: const u8[:], tags: const u8[:],
                 alpha: const u8[256]&, solid: i64, p: const AffineProj&) {
    let stride = p.w + 2;
    let sr = ((solid >> 24) & 255) as f64;
    let sg = ((solid >> 16) & 255) as f64;
    let sb = ((solid >> 8) & 255) as f64;
    let pr1 = p.red + 1; let pg1 = p.green + 1; let pb1 = p.blue + 1; let under = p.under;
    let wf = p.w as f64; let hf = p.h as f64;
    let wm1 = (p.w - 1) as f64; let hm1 = (p.h - 1) as f64;
    let unit_ps = p.ps == 1.0;
    let unit_det = p.det == 1.0;
    let inv_du = if p.du != 0.0 { 1.0 / p.du } else { 0.0 };
    let inv_dv = if p.dv != 0.0 { 1.0 / p.dv } else { 0.0 };
    let max_ca = max(abs_f(p.tc), abs_f(p.ta));
    let uni_bg = p.uniform;
    let uni_r = p.uni_r; let uni_g = p.uni_g; let uni_b = p.uni_b;
    let bgr = p.bg_r as f64; let bgg = p.bg_g as f64; let bgb = p.bg_b as f64;
    let dsr = sr - bgr; let dsg = sg - bgg; let dsb = sb - bgb;
    for y in p.oy0..p.oy1 {
        let dy = if unit_ps { (y as f64) + 0.5 + p.pdy - p.tf } else { ((y as f64) + 0.5) / p.ps + p.pdy - p.tf };
        let cdy = p.tc * dy; let ady = p.ta * dy;
        let row = p.fb_at + y * p.pw * 3;
        var start = p.ox0;
        var stop = p.ox1;
        var u0 = 0.0; var v0 = 0.0;
        let row_spans = p.spans && max_ca * abs_f(dy / p.det * p.k) < 1.0e8;
        if row_spans {
            u0 = ((if unit_det { p.td * p.dx0 - cdy } else { (p.td * p.dx0 - cdy) / p.det }) - p.x0) * p.k - 0.5;
            v0 = ((if unit_det { ady - p.tb * p.dx0 } else { (ady - p.tb * p.dx0) / p.det }) - p.y0) * p.k - 0.5;
            let l, r = outer_columns(u0 - (p.ink[0] as f64), p.du, inv_du, p.ink[2] - p.ink[0], p.ox0, p.ox1);
            start, stop = outer_columns(v0 - (p.ink[1] as f64), p.dv, inv_dv, p.ink[3] - p.ink[1], l, r);
        }
        if stop <= start { continue; }
        let row_fb = fb[row..row + stop * 3];
        var x = start;
        while x < stop {
            if row_spans {
                var ux = u0 + (x as f64) * p.du;
                var vx = v0 + (x as f64) * p.dv;
                if ux >= 0.0 && vx >= 0.0 && ux < wm1 && vx < hm1 {
                    let iu = fast_trunc(ux);
                    let iv = fast_trunc(vx);
                    let tag = tags[iv * p.w + iu] as i64;
                    if tag >= 128 {
                        var r = tag - 128;
                        if r > 0 || inside_cell(ux, vx, iu, iv) {
                            let span_start = x;
                            loop {
                                x = min(stop, x + 1 + ((r * p.inv_step) >> 16));
                                if x >= stop { break; }
                                ux = u0 + (x as f64) * p.du;
                                vx = v0 + (x as f64) * p.dv;
                                if !(ux >= 0.0 && vx >= 0.0 && ux < wm1 && vx < hm1) { break; }
                                let niu = fast_trunc(ux);
                                let niv = fast_trunc(vx);
                                let ntag = tags[niv * p.w + niu] as i64;
                                if ntag < 128 { break; }
                                r = ntag - 128;
                                if r == 0 && !inside_cell(ux, vx, niu, niv) { break; }
                            }
                            if uni_bg {
                                if p.weight > 0 {
                                    let dst = row_fb[span_start * 3..x * 3];
                                    let size = dst.len;
                                    var off: i64 = 0;
                                    while off + 24 <= size {
                                        let d = dst[off..off + 24];
                                        const for <J> in [0, 3, 6, 9, 12, 15, 18, 21] {
                                            d[J] = uni_r; d[J + 1] = uni_g; d[J + 2] = uni_b;
                                        }
                                        off += 24;
                                    }
                                    while off + 12 <= size {
                                        let d = dst[off..off + 12];
                                        const for <J> in [0, 3, 6, 9] {
                                            d[J] = uni_r; d[J + 1] = uni_g; d[J + 2] = uni_b;
                                        }
                                        off += 12;
                                    }
                                    while off < size {
                                        dst[off] = uni_r; dst[off + 1] = uni_g; dst[off + 2] = uni_b;
                                        off += 3;
                                    }
                                }
                            } else {
                                flush_primary_blend(row_fb, span_start, x, p);
                            }
                            continue;
                        }
                    } else if tag >= 2 {
                        let r = tag - 2;
                        if r > 0 || inside_cell(ux, vx, iu, iv) {
                            x = min(stop, x + 1 + ((r * p.inv_step) >> 16));
                            continue;
                        }
                    } else if inside_cell(ux, vx, iu, iv) {
                        let at = (iv + 1) * stride + iu + 1;
                        let t0 = src[at] as i64; let t1 = src[at + 1] as i64;
                        let b0 = src[at + stride] as i64; let b1 = src[at + stride + 1] as i64;
                        if (t0 | t1 | b0 | b1) != 0 {
                            if (t0 & t1 & b0 & b1) == 255 {
                                let pos = x * 3;
                                if uni_bg {
                                    row_fb[pos] = uni_r; row_fb[pos + 1] = uni_g; row_fb[pos + 2] = uni_b;
                                } else {
                                    let v0 = pr1 + (row_fb[pos] as i64) * under;
                                    let v1 = pg1 + (row_fb[pos + 1] as i64) * under;
                                    let v2 = pb1 + (row_fb[pos + 2] as i64) * under;
                                    row_fb[pos] = ((v0 + (v0 >> 8)) >> 8) as! u8;
                                    row_fb[pos + 1] = ((v1 + (v1 >> 8)) >> 8) as! u8;
                                    row_fb[pos + 2] = ((v2 + (v2 >> 8)) >> 8) as! u8;
                                }
                            } else {
                                let dx = if unit_ps { (x as f64) + 0.5 + p.pdx - p.te } else { ((x as f64) + 0.5) / p.ps + p.pdx - p.te };
                                let u = ((if unit_det { p.td * dx - cdy } else { (p.td * dx - cdy) / p.det }) - p.x0) * p.k - 0.5;
                                let v = ((if unit_det { ady - p.tb * dx } else { (ady - p.tb * dx) / p.det }) - p.y0) * p.k - 0.5;
                                let fu = u - (iu as f64); let fv = v - (iv as f64);
                                let ifu = 1.0 - fu; let ifv = 1.0 - fv;
                                let a = (alpha[t0] as f64) * (ifu * ifv) + (alpha[t1] as f64) * (fu * ifv)
                                      + (alpha[b0] as f64) * (ifu * fv) + (alpha[b1] as f64) * (fu * fv);
                                let cov = min(1.0, a / 255.0);
                                if cov > 0.0 {
                                    let pos = x * 3;
                                    if uni_bg {
                                        row_fb[pos] = fast_trunc(bgr + dsr * cov + 0.5) as! u8;
                                        row_fb[pos + 1] = fast_trunc(bgg + dsg * cov + 0.5) as! u8;
                                        row_fb[pos + 2] = fast_trunc(bgb + dsb * cov + 0.5) as! u8;
                                    } else {
                                        let dr = row_fb[pos] as f64; let dg = row_fb[pos + 1] as f64; let db = row_fb[pos + 2] as f64;
                                        row_fb[pos] = fast_trunc(dr + (sr - dr) * cov + 0.5) as! u8;
                                        row_fb[pos + 1] = fast_trunc(dg + (sg - dg) * cov + 0.5) as! u8;
                                        row_fb[pos + 2] = fast_trunc(db + (sb - db) * cov + 0.5) as! u8;
                                    }
                                }
                            }
                        }
                        x += 1;
                        continue;
                    }
                } else if ux < -1.001 || vx < -1.001 || ux > wf + 0.001 || vx > hf + 0.001 {
                    x += 1;
                    continue;
                }
            }
            let dx = if unit_ps { (x as f64) + 0.5 + p.pdx - p.te } else { ((x as f64) + 0.5) / p.ps + p.pdx - p.te };
            let u = ((if unit_det { p.td * dx - cdy } else { (p.td * dx - cdy) / p.det }) - p.x0) * p.k - 0.5;
            let v = ((if unit_det { ady - p.tb * dx } else { (ady - p.tb * dx) / p.det }) - p.y0) * p.k - 0.5;
            if u >= -1.0 && v >= -1.0 && u < wf && v < hf {
                let iu = if u < 0.0 { -1 } else { fast_trunc(u) };
                let iv = if v < 0.0 { -1 } else { fast_trunc(v) };
                let at = (iv + 1) * stride + iu + 1;
                let t0 = src[at] as i64; let t1 = src[at + 1] as i64;
                let b0 = src[at + stride] as i64; let b1 = src[at + stride + 1] as i64;
                if (t0 | t1 | b0 | b1) != 0 {
                    if (t0 & t1 & b0 & b1) == 255 {
                        let pos = x * 3;
                        if uni_bg {
                            row_fb[pos] = uni_r; row_fb[pos + 1] = uni_g; row_fb[pos + 2] = uni_b;
                        } else {
                            let v0 = pr1 + (row_fb[pos] as i64) * under;
                            let v1 = pg1 + (row_fb[pos + 1] as i64) * under;
                            let v2 = pb1 + (row_fb[pos + 2] as i64) * under;
                            row_fb[pos] = ((v0 + (v0 >> 8)) >> 8) as! u8;
                            row_fb[pos + 1] = ((v1 + (v1 >> 8)) >> 8) as! u8;
                            row_fb[pos + 2] = ((v2 + (v2 >> 8)) >> 8) as! u8;
                        }
                    } else {
                        let fu = u - (iu as f64); let fv = v - (iv as f64);
                        let ifu = 1.0 - fu; let ifv = 1.0 - fv;
                        let a = (alpha[t0] as f64) * (ifu * ifv) + (alpha[t1] as f64) * (fu * ifv)
                              + (alpha[b0] as f64) * (ifu * fv) + (alpha[b1] as f64) * (fu * fv);
                        let cov = min(1.0, a / 255.0);
                        if cov > 0.0 {
                            let pos = x * 3;
                            if uni_bg {
                                row_fb[pos] = fast_trunc(bgr + dsr * cov + 0.5) as! u8;
                                row_fb[pos + 1] = fast_trunc(bgg + dsg * cov + 0.5) as! u8;
                                row_fb[pos + 2] = fast_trunc(bgb + dsb * cov + 0.5) as! u8;
                            } else {
                                let dr = row_fb[pos] as f64; let dg = row_fb[pos + 1] as f64; let db = row_fb[pos + 2] as f64;
                                row_fb[pos] = fast_trunc(dr + (sr - dr) * cov + 0.5) as! u8;
                                row_fb[pos + 1] = fast_trunc(dg + (sg - dg) * cov + 0.5) as! u8;
                                row_fb[pos + 2] = fast_trunc(db + (sb - db) * cov + 0.5) as! u8;
                            }
                        }
                    }
                }
            }
            x += 1;
        }
    }
}

// Project an RGBA layer onto the opaque canvas. Well inside a uniform region
// we fill a whole run or skip empty pixels. On uniform-alpha bilinear cells
// (typical for text over an opaque card) weights sum to one without dividing.
fn project_rgba(fb: u8[:], src: const u8[:], tags: const u8[:],
                alpha: const u8[256]&, p: const AffineProj&) {
    let wf = p.w as f64; let hf = p.h as f64;
    let wm1 = (p.w - 1) as f64; let hm1 = (p.h - 1) as f64;
    let row_bytes = p.w * 4;
    let unit_ps = p.ps == 1.0;
    let unit_det = p.det == 1.0;
    let inv_du = if p.du != 0.0 { 1.0 / p.du } else { 0.0 };
    let inv_dv = if p.dv != 0.0 { 1.0 / p.dv } else { 0.0 };
    let max_ca = max(abs_f(p.tc), abs_f(p.ta));
    let uni_bg = p.uniform;
    let uni_r = p.uni_r; let uni_g = p.uni_g; let uni_b = p.uni_b;
    let bgr = p.bg_r as f64; let bgg = p.bg_g as f64; let bgb = p.bg_b as f64;
    let full_a = alpha[255] as i64;
    let full_ua = 255 - full_a;
    let bg_ru = p.bg_r * full_ua + 128;
    let bg_gu = p.bg_g * full_ua + 128;
    let bg_bu = p.bg_b * full_ua + 128;
    for y in p.oy0..p.oy1 {
        let dy = if unit_ps { (y as f64) + 0.5 + p.pdy - p.tf } else { ((y as f64) + 0.5) / p.ps + p.pdy - p.tf };
        let cdy = p.tc * dy; let ady = p.ta * dy;
        let row = p.fb_at + y * p.pw * 3;
        var start = p.ox0;
        var stop = p.ox1;
        var u0 = 0.0; var v0 = 0.0;
        let row_spans = p.spans && max_ca * abs_f(dy / p.det * p.k) < 1.0e8;
        if row_spans {
            u0 = ((if unit_det { p.td * p.dx0 - cdy } else { (p.td * p.dx0 - cdy) / p.det }) - p.x0) * p.k - 0.5;
            v0 = ((if unit_det { ady - p.tb * p.dx0 } else { (ady - p.tb * p.dx0) / p.det }) - p.y0) * p.k - 0.5;
            let l, r = outer_columns(u0 - (p.ink[0] as f64), p.du, inv_du, p.ink[2] - p.ink[0], p.ox0, p.ox1);
            start, stop = outer_columns(v0 - (p.ink[1] as f64), p.dv, inv_dv, p.ink[3] - p.ink[1], l, r);
        }
        if stop <= start { continue; }
        let row_fb = fb[row..row + stop * 3];
        var x = start;
        while x < stop {
            if row_spans {
                var ux = u0 + (x as f64) * p.du;
                var vx = v0 + (x as f64) * p.dv;
                if ux >= 0.0 && vx >= 0.0 && ux < wm1 && vx < hm1 {
                    let iu = fast_trunc(ux);
                    let iv = fast_trunc(vx);
                    let tag = tags[iv * p.w + iu] as i64;
                    if tag >= 128 {
                        var r = tag - 128;
                        if r > 0 || inside_cell(ux, vx, iu, iv) {
                            let span_start = x;
                            loop {
                                x = min(stop, x + 1 + ((r * p.inv_step) >> 16));
                                if x >= stop { break; }
                                ux = u0 + (x as f64) * p.du;
                                vx = v0 + (x as f64) * p.dv;
                                if !(ux >= 0.0 && vx >= 0.0 && ux < wm1 && vx < hm1) { break; }
                                let niu = fast_trunc(ux);
                                let niv = fast_trunc(vx);
                                let ntag = tags[niv * p.w + niu] as i64;
                                if ntag < 128 { break; }
                                r = ntag - 128;
                                if r == 0 && !inside_cell(ux, vx, niu, niv) { break; }
                            }
                            if uni_bg {
                                if p.weight > 0 {
                                    let dst = row_fb[span_start * 3..x * 3];
                                    let size = dst.len;
                                    var off: i64 = 0;
                                    while off + 24 <= size {
                                        let d = dst[off..off + 24];
                                        const for <J> in [0, 3, 6, 9, 12, 15, 18, 21] {
                                            d[J] = uni_r; d[J + 1] = uni_g; d[J + 2] = uni_b;
                                        }
                                        off += 24;
                                    }
                                    while off + 12 <= size {
                                        let d = dst[off..off + 12];
                                        const for <J> in [0, 3, 6, 9] {
                                            d[J] = uni_r; d[J + 1] = uni_g; d[J + 2] = uni_b;
                                        }
                                        off += 12;
                                    }
                                    while off < size {
                                        dst[off] = uni_r; dst[off + 1] = uni_g; dst[off + 2] = uni_b;
                                        off += 3;
                                    }
                                }
                            } else {
                                flush_primary_blend(row_fb, span_start, x, p);
                            }
                            continue;
                        }
                    } else if tag >= 2 {
                        let r = tag - 2;
                        if r > 0 || inside_cell(ux, vx, iu, iv) {
                            x = min(stop, x + 1 + ((r * p.inv_step) >> 16));
                            continue;
                        }
                    } else if tag == 1 {
                        if inside_cell(ux, vx, iu, iv) {
                            let at = (iv * p.w + iu) * 4;
                            let a = alpha[src[at + 3] as i64] as i64;
                            if a > 0 {
                                let pos = x * 3;
                                let s = src[at..at + 3];
                                if a == 255 {
                                    row_fb[pos] = s[0]; row_fb[pos + 1] = s[1]; row_fb[pos + 2] = s[2];
                                } else {
                                    let ua = 255 - a;
                                    let v0 = (s[0] as i64) * a + (row_fb[pos] as i64) * ua + 128;
                                    let v1 = (s[1] as i64) * a + (row_fb[pos + 1] as i64) * ua + 128;
                                    let v2 = (s[2] as i64) * a + (row_fb[pos + 2] as i64) * ua + 128;
                                    row_fb[pos] = ((v0 + (v0 >> 8)) >> 8) as! u8;
                                    row_fb[pos + 1] = ((v1 + (v1 >> 8)) >> 8) as! u8;
                                    row_fb[pos + 2] = ((v2 + (v2 >> 8)) >> 8) as! u8;
                                }
                            }
                            x += 1;
                            continue;
                        }
                    } else if inside_cell(ux, vx, iu, iv) {
                        let at = (iv * p.w + iu) * 4;
                        let below = at + row_bytes;
                        let t = src[at..at + 8];
                        let b = src[below..below + 8];
                        let a0 = t[3];
                        if a0 == t[7] && a0 == b[3] && a0 == b[7] {
                            let a = if a0 == 255 { full_a } else { alpha[a0 as i64] as i64 };
                            if a > 0 {
                                let dx = if unit_ps { (x as f64) + 0.5 + p.pdx - p.te } else { ((x as f64) + 0.5) / p.ps + p.pdx - p.te };
                                let u = ((if unit_det { p.td * dx - cdy } else { (p.td * dx - cdy) / p.det }) - p.x0) * p.k - 0.5;
                                let v = ((if unit_det { ady - p.tb * dx } else { (ady - p.tb * dx) / p.det }) - p.y0) * p.k - 0.5;
                                let fu = u - (iu as f64); let fv = v - (iv as f64);
                                let ifu = 1.0 - fu; let ifv = 1.0 - fv;
                                let w00 = ifu * ifv; let w10 = fu * ifv;
                                let w01 = ifu * fv; let w11 = fu * fv;
                                let sr = fast_trunc((t[0] as f64) * w00 + (t[4] as f64) * w10 + (b[0] as f64) * w01 + (b[4] as f64) * w11 + 0.5);
                                let sg = fast_trunc((t[1] as f64) * w00 + (t[5] as f64) * w10 + (b[1] as f64) * w01 + (b[5] as f64) * w11 + 0.5);
                                let sb = fast_trunc((t[2] as f64) * w00 + (t[6] as f64) * w10 + (b[2] as f64) * w01 + (b[6] as f64) * w11 + 0.5);
                                let pos = x * 3;
                                if a == 255 {
                                    row_fb[pos] = sr as! u8; row_fb[pos + 1] = sg as! u8; row_fb[pos + 2] = sb as! u8;
                                } else if uni_bg && a0 == 255 {
                                    let v0 = sr * full_a + bg_ru;
                                    let v1 = sg * full_a + bg_gu;
                                    let v2 = sb * full_a + bg_bu;
                                    row_fb[pos] = ((v0 + (v0 >> 8)) >> 8) as! u8;
                                    row_fb[pos + 1] = ((v1 + (v1 >> 8)) >> 8) as! u8;
                                    row_fb[pos + 2] = ((v2 + (v2 >> 8)) >> 8) as! u8;
                                } else {
                                    let ua = 255 - a;
                                    let v0 = sr * a + (row_fb[pos] as i64) * ua + 128;
                                    let v1 = sg * a + (row_fb[pos + 1] as i64) * ua + 128;
                                    let v2 = sb * a + (row_fb[pos + 2] as i64) * ua + 128;
                                    row_fb[pos] = ((v0 + (v0 >> 8)) >> 8) as! u8;
                                    row_fb[pos + 1] = ((v1 + (v1 >> 8)) >> 8) as! u8;
                                    row_fb[pos + 2] = ((v2 + (v2 >> 8)) >> 8) as! u8;
                                }
                            }
                        } else {
                            let a00 = alpha[a0 as i64] as i64;
                            let a10 = alpha[t[7] as i64] as i64;
                            let a01 = alpha[b[3] as i64] as i64;
                            let a11 = alpha[b[7] as i64] as i64;
                            if (a00 | a10 | a01 | a11) != 0 {
                                let dx = if unit_ps { (x as f64) + 0.5 + p.pdx - p.te } else { ((x as f64) + 0.5) / p.ps + p.pdx - p.te };
                                let u = ((if unit_det { p.td * dx - cdy } else { (p.td * dx - cdy) / p.det }) - p.x0) * p.k - 0.5;
                                let v = ((if unit_det { ady - p.tb * dx } else { (ady - p.tb * dx) / p.det }) - p.y0) * p.k - 0.5;
                                let fu = u - (iu as f64); let fv = v - (iv as f64);
                                let ifu = 1.0 - fu; let ifv = 1.0 - fv;
                                let wa = (a00 as f64) * (ifu * ifv);
                                let wb = (a10 as f64) * (fu * ifv);
                                let wc = (a01 as f64) * (ifu * fv);
                                let wd = (a11 as f64) * (fu * fv);
                                let sum = wa + wb + wc + wd;
                                if sum > 0.0 {
                                    let cov = min(1.0, sum / 255.0);
                                    let pos = x * 3;
                                    let vr = (t[0] as f64) * wa + (t[4] as f64) * wb + (b[0] as f64) * wc + (b[4] as f64) * wd;
                                    let vg = (t[1] as f64) * wa + (t[5] as f64) * wb + (b[1] as f64) * wc + (b[5] as f64) * wd;
                                    let vb = (t[2] as f64) * wa + (t[6] as f64) * wb + (b[2] as f64) * wc + (b[6] as f64) * wd;
                                    let sr = fast_trunc(vr / sum + 0.5) as f64;
                                    let sg = fast_trunc(vg / sum + 0.5) as f64;
                                    let sb = fast_trunc(vb / sum + 0.5) as f64;
                                    if uni_bg {
                                        row_fb[pos] = fast_trunc(bgr + (sr - bgr) * cov + 0.5) as! u8;
                                        row_fb[pos + 1] = fast_trunc(bgg + (sg - bgg) * cov + 0.5) as! u8;
                                        row_fb[pos + 2] = fast_trunc(bgb + (sb - bgb) * cov + 0.5) as! u8;
                                    } else {
                                        let dr = row_fb[pos] as f64; let dg = row_fb[pos + 1] as f64; let db = row_fb[pos + 2] as f64;
                                        row_fb[pos] = fast_trunc(dr + (sr - dr) * cov + 0.5) as! u8;
                                        row_fb[pos + 1] = fast_trunc(dg + (sg - dg) * cov + 0.5) as! u8;
                                        row_fb[pos + 2] = fast_trunc(db + (sb - db) * cov + 0.5) as! u8;
                                    }
                                }
                            }
                        }
                        x += 1;
                        continue;
                    }
                } else if ux < -1.001 || vx < -1.001 || ux > wf + 0.001 || vx > hf + 0.001 {
                    x += 1;
                    continue;
                }
            }
            let dx = if unit_ps { (x as f64) + 0.5 + p.pdx - p.te } else { ((x as f64) + 0.5) / p.ps + p.pdx - p.te };
            let u = ((if unit_det { p.td * dx - cdy } else { (p.td * dx - cdy) / p.det }) - p.x0) * p.k - 0.5;
            let v = ((if unit_det { ady - p.tb * dx } else { (ady - p.tb * dx) / p.det }) - p.y0) * p.k - 0.5;
            if u >= -1.0 && v >= -1.0 && u < wf && v < hf {
                let iu = if u < 0.0 { -1 } else { fast_trunc(u) };
                let iv = if v < 0.0 { -1 } else { fast_trunc(v) };
                let fu = u - (iu as f64); let fv = v - (iv as f64);
                if iu >= 0 && iv >= 0 && iu + 1 < p.w && iv + 1 < p.h {
                    let at = (iv * p.w + iu) * 4;
                    let below = at + row_bytes;
                    let t = src[at..at + 8];
                    let b = src[below..below + 8];
                    let a0 = t[3];
                    if a0 == t[7] && a0 == b[3] && a0 == b[7] {
                        let a = if a0 == 255 { full_a } else { alpha[a0 as i64] as i64 };
                        if a > 0 {
                            let ifu = 1.0 - fu; let ifv = 1.0 - fv;
                            let w00 = ifu * ifv; let w10 = fu * ifv;
                            let w01 = ifu * fv; let w11 = fu * fv;
                            let sr = fast_trunc((t[0] as f64) * w00 + (t[4] as f64) * w10 + (b[0] as f64) * w01 + (b[4] as f64) * w11 + 0.5);
                            let sg = fast_trunc((t[1] as f64) * w00 + (t[5] as f64) * w10 + (b[1] as f64) * w01 + (b[5] as f64) * w11 + 0.5);
                            let sb = fast_trunc((t[2] as f64) * w00 + (t[6] as f64) * w10 + (b[2] as f64) * w01 + (b[6] as f64) * w11 + 0.5);
                            let pos = x * 3;
                            if a == 255 {
                                row_fb[pos] = sr as! u8; row_fb[pos + 1] = sg as! u8; row_fb[pos + 2] = sb as! u8;
                            } else if uni_bg && a0 == 255 {
                                let v0 = sr * full_a + bg_ru;
                                let v1 = sg * full_a + bg_gu;
                                let v2 = sb * full_a + bg_bu;
                                row_fb[pos] = ((v0 + (v0 >> 8)) >> 8) as! u8;
                                row_fb[pos + 1] = ((v1 + (v1 >> 8)) >> 8) as! u8;
                                row_fb[pos + 2] = ((v2 + (v2 >> 8)) >> 8) as! u8;
                            } else {
                                let ua = 255 - a;
                                let v0 = sr * a + (row_fb[pos] as i64) * ua + 128;
                                let v1 = sg * a + (row_fb[pos + 1] as i64) * ua + 128;
                                let v2 = sb * a + (row_fb[pos + 2] as i64) * ua + 128;
                                row_fb[pos] = ((v0 + (v0 >> 8)) >> 8) as! u8;
                                row_fb[pos + 1] = ((v1 + (v1 >> 8)) >> 8) as! u8;
                                row_fb[pos + 2] = ((v2 + (v2 >> 8)) >> 8) as! u8;
                            }
                        }
                    } else {
                        let a00 = alpha[a0 as i64] as i64;
                        let a10 = alpha[t[7] as i64] as i64;
                        let a01 = alpha[b[3] as i64] as i64;
                        let a11 = alpha[b[7] as i64] as i64;
                        if (a00 | a10 | a01 | a11) != 0 {
                            let ifu = 1.0 - fu; let ifv = 1.0 - fv;
                            let wa = (a00 as f64) * (ifu * ifv);
                            let wb = (a10 as f64) * (fu * ifv);
                            let wc = (a01 as f64) * (ifu * fv);
                            let wd = (a11 as f64) * (fu * fv);
                            let sum = wa + wb + wc + wd;
                            if sum > 0.0 {
                                let cov = min(1.0, sum / 255.0);
                                let pos = x * 3;
                                let vr = (t[0] as f64) * wa + (t[4] as f64) * wb + (b[0] as f64) * wc + (b[4] as f64) * wd;
                                let vg = (t[1] as f64) * wa + (t[5] as f64) * wb + (b[1] as f64) * wc + (b[5] as f64) * wd;
                                let vb = (t[2] as f64) * wa + (t[6] as f64) * wb + (b[2] as f64) * wc + (b[6] as f64) * wd;
                                let sr = fast_trunc(vr / sum + 0.5) as f64;
                                let sg = fast_trunc(vg / sum + 0.5) as f64;
                                let sb = fast_trunc(vb / sum + 0.5) as f64;
                                if uni_bg {
                                    row_fb[pos] = fast_trunc(bgr + (sr - bgr) * cov + 0.5) as! u8;
                                    row_fb[pos + 1] = fast_trunc(bgg + (sg - bgg) * cov + 0.5) as! u8;
                                    row_fb[pos + 2] = fast_trunc(bgb + (sb - bgb) * cov + 0.5) as! u8;
                                } else {
                                    let dr = row_fb[pos] as f64; let dg = row_fb[pos + 1] as f64; let db = row_fb[pos + 2] as f64;
                                    row_fb[pos] = fast_trunc(dr + (sr - dr) * cov + 0.5) as! u8;
                                    row_fb[pos + 1] = fast_trunc(dg + (sg - dg) * cov + 0.5) as! u8;
                                    row_fb[pos + 2] = fast_trunc(db + (sb - db) * cov + 0.5) as! u8;
                                }
                            }
                        }
                    }
                } else {
                    var r = 0.0; var g = 0.0; var bl = 0.0; var a = 0.0;
                    for c in 4 {
                        let cx = iu + (c & 1); let cy = iv + (c >> 1);
                        if cx < 0 || cy < 0 || cx >= p.w || cy >= p.h { continue; }
                        var m = fu;
                        if (c & 1) == 0 { m = 1.0 - fu; }
                        if (c >> 1) == 0 { m = m * (1.0 - fv); } else { m = m * fv; }
                        let at = (cy * p.w + cx) * 4;
                        let al = (alpha[src[at + 3] as i64] as f64) * m;
                        r += (src[at] as f64) * al; g += (src[at + 1] as f64) * al; bl += (src[at + 2] as f64) * al; a += al;
                    }
                    if a > 0.0 {
                        let cov = min(1.0, a / 255.0);
                        let pos = x * 3;
                        let sr = fast_trunc(r / a + 0.5) as f64;
                        let sg = fast_trunc(g / a + 0.5) as f64;
                        let sb = fast_trunc(bl / a + 0.5) as f64;
                        if uni_bg {
                            row_fb[pos] = fast_trunc(bgr + (sr - bgr) * cov + 0.5) as! u8;
                            row_fb[pos + 1] = fast_trunc(bgg + (sg - bgg) * cov + 0.5) as! u8;
                            row_fb[pos + 2] = fast_trunc(bgb + (sb - bgb) * cov + 0.5) as! u8;
                        } else {
                            let dr = row_fb[pos] as f64; let dg = row_fb[pos + 1] as f64; let db = row_fb[pos + 2] as f64;
                            row_fb[pos] = fast_trunc(dr + (sr - dr) * cov + 0.5) as! u8;
                            row_fb[pos + 1] = fast_trunc(dg + (sg - dg) * cov + 0.5) as! u8;
                            row_fb[pos + 2] = fast_trunc(db + (sb - db) * cov + 0.5) as! u8;
                        }
                    }
                }
            }
            x += 1;
        }
    }
}

// Project a nested RGBA layer onto an enclosing offscreen layer.
fn project_layer_flat(fb: u8[:], la: u8[:], src: const u8[:], tags: const u8[:],
                      alpha: const u8[256]&, la_at: i64, p: const AffineProj&) {
    let wf = p.w as f64; let hf = p.h as f64;
    let wm1 = (p.w - 1) as f64; let hm1 = (p.h - 1) as f64;
    let row_bytes = p.w * 4;
    let unit_ps = p.ps == 1.0;
    let unit_det = p.det == 1.0;
    let inv_du = if p.du != 0.0 { 1.0 / p.du } else { 0.0 };
    let inv_dv = if p.dv != 0.0 { 1.0 / p.dv } else { 0.0 };
    let max_ca = max(abs_f(p.tc), abs_f(p.ta));
    let use_tags = tags.len > 0 && p.spans && p.inv_step > 0;
    let p_a = p.weight;
    let p_ua = 255 - p_a;
    let p_r = p.uni_r; let p_g = p.uni_g; let p_b = p.uni_b;
    let p_rf = p_r as f64; let p_gf = p_g as f64; let p_bf = p_b as f64;
    let p_af = alpha_unit[p_a];
    let p_ra = (p_r as i64) * p_a + 128;
    let p_ga = (p_g as i64) * p_a + 128;
    let p_ba = (p_b as i64) * p_a + 128;
    for y in p.oy0..p.oy1 {
        let dy = if unit_ps { (y as f64) + 0.5 + p.pdy - p.tf } else { ((y as f64) + 0.5) / p.ps + p.pdy - p.tf };
        let cdy = p.tc * dy; let ady = p.ta * dy;
        let row_k = y * p.pw;
        let row = p.fb_at + row_k * 3;
        var start = p.ox0;
        var stop = p.ox1;
        var u0 = 0.0; var v0 = 0.0;
        let row_spans = p.spans && max_ca * abs_f(dy / p.det * p.k) < 1.0e8;
        if row_spans {
            u0 = ((if unit_det { p.td * p.dx0 - cdy } else { (p.td * p.dx0 - cdy) / p.det }) - p.x0) * p.k - 0.5;
            v0 = ((if unit_det { ady - p.tb * p.dx0 } else { (ady - p.tb * p.dx0) / p.det }) - p.y0) * p.k - 0.5;
            let l, r = outer_columns(u0 - (p.ink[0] as f64), p.du, inv_du, p.ink[2] - p.ink[0], p.ox0, p.ox1);
            start, stop = outer_columns(v0 - (p.ink[1] as f64), p.dv, inv_dv, p.ink[3] - p.ink[1], l, r);
        }
        if stop <= start { continue; }
        var x = start;
        while x < stop {
            if use_tags && row_spans {
                var ux = u0 + (x as f64) * p.du;
                var vx = v0 + (x as f64) * p.dv;
                if ux >= 0.0 && vx >= 0.0 && ux < wm1 && vx < hm1 {
                    let iu = fast_trunc(ux);
                    let iv = fast_trunc(vx);
                    let tag = tags[iv * p.w + iu] as i64;
                    if tag >= 128 {
                        var r = tag - 128;
                        if r > 0 || inside_cell(ux, vx, iu, iv) {
                            let span_start = x;
                            loop {
                                x = min(stop, x + 1 + ((r * p.inv_step) >> 16));
                                if x >= stop { break; }
                                ux = u0 + (x as f64) * p.du;
                                vx = v0 + (x as f64) * p.dv;
                                if !(ux >= 0.0 && vx >= 0.0 && ux < wm1 && vx < hm1) { break; }
                                let niu = fast_trunc(ux);
                                let niv = fast_trunc(vx);
                                let ntag = tags[niv * p.w + niu] as i64;
                                if ntag < 128 { break; }
                                r = ntag - 128;
                                if r == 0 && !inside_cell(ux, vx, niu, niv) { break; }
                            }
                            if p_a > 0 {
                                let dst = fb[row + span_start * 3..row + x * 3];
                                let dla = la[la_at + row_k + span_start..la_at + row_k + x];
                                let cnt = x - span_start;
                                if p_a == 255 {
                                    for j in cnt {
                                        let dp = j * 3;
                                        dst[dp] = p_r; dst[dp + 1] = p_g; dst[dp + 2] = p_b;
                                        dla[j] = 255;
                                    }
                                } else {
                                    for j in cnt {
                                        let dp = j * 3;
                                        let da = dla[j] as i64;
                                        if da == 0 {
                                            dst[dp] = p_r; dst[dp + 1] = p_g; dst[dp + 2] = p_b;
                                            dla[j] = p_a as! u8;
                                        } else if da == 255 {
                                            let v0 = p_ra + (dst[dp] as i64) * p_ua;
                                            let v1 = p_ga + (dst[dp + 1] as i64) * p_ua;
                                            let v2 = p_ba + (dst[dp + 2] as i64) * p_ua;
                                            dst[dp] = ((v0 + (v0 >> 8)) >> 8) as! u8;
                                            dst[dp + 1] = ((v1 + (v1 >> 8)) >> 8) as! u8;
                                            dst[dp + 2] = ((v2 + (v2 >> 8)) >> 8) as! u8;
                                        } else {
                                            let under = alpha_unit[da];
                                            let u1 = under * (1.0 - p_af);
                                            let o = p_af + u1;
                                            dst[dp] = fast_trunc((p_rf * p_af + (dst[dp] as f64) * u1) / o + 0.5) as! u8;
                                            dst[dp + 1] = fast_trunc((p_gf * p_af + (dst[dp + 1] as f64) * u1) / o + 0.5) as! u8;
                                            dst[dp + 2] = fast_trunc((p_bf * p_af + (dst[dp + 2] as f64) * u1) / o + 0.5) as! u8;
                                            dla[j] = fast_trunc(o * 255.0 + 0.5) as! u8;
                                        }
                                    }
                                }
                            }
                            continue;
                        }
                    } else if tag >= 2 {
                        let r = tag - 2;
                        if r > 0 || inside_cell(ux, vx, iu, iv) {
                            x = min(stop, x + 1 + ((r * p.inv_step) >> 16));
                            continue;
                        }
                    } else if tag == 1 && inside_cell(ux, vx, iu, iv) {
                        let at = (iv * p.w + iu) * 4;
                        let a_int = alpha[src[at + 3] as i64] as i64;
                        if a_int > 0 {
                            let lk = la_at + row_k + x;
                            let da = la[lk] as i64;
                            let pos = row + x * 3;
                            if a_int == 255 || da == 0 {
                                fb[pos] = src[at]; fb[pos + 1] = src[at + 1]; fb[pos + 2] = src[at + 2];
                                la[lk] = a_int as! u8;
                            } else if da == 255 {
                                let ua = 255 - a_int;
                                let v0 = (src[at] as i64) * a_int + (fb[pos] as i64) * ua + 128;
                                let v1 = (src[at + 1] as i64) * a_int + (fb[pos + 1] as i64) * ua + 128;
                                let v2 = (src[at + 2] as i64) * a_int + (fb[pos + 2] as i64) * ua + 128;
                                fb[pos] = ((v0 + (v0 >> 8)) >> 8) as! u8;
                                fb[pos + 1] = ((v1 + (v1 >> 8)) >> 8) as! u8;
                                fb[pos + 2] = ((v2 + (v2 >> 8)) >> 8) as! u8;
                            } else {
                                let cov = alpha_unit[a_int];
                                let under = alpha_unit[da];
                                let u1 = under * (1.0 - cov);
                                let o = cov + u1;
                                fb[pos] = fast_trunc(((src[at] as f64) * cov + (fb[pos] as f64) * u1) / o + 0.5) as! u8;
                                fb[pos + 1] = fast_trunc(((src[at + 1] as f64) * cov + (fb[pos + 1] as f64) * u1) / o + 0.5) as! u8;
                                fb[pos + 2] = fast_trunc(((src[at + 2] as f64) * cov + (fb[pos + 2] as f64) * u1) / o + 0.5) as! u8;
                                la[lk] = fast_trunc(o * 255.0 + 0.5) as! u8;
                            }
                        }
                        x += 1;
                        continue;
                    }
                }
            }
            let dx = if unit_ps { (x as f64) + 0.5 + p.pdx - p.te } else { ((x as f64) + 0.5) / p.ps + p.pdx - p.te };
            let u = ((if unit_det { p.td * dx - cdy } else { (p.td * dx - cdy) / p.det }) - p.x0) * p.k - 0.5;
            let v = ((if unit_det { ady - p.tb * dx } else { (ady - p.tb * dx) / p.det }) - p.y0) * p.k - 0.5;
            if u < -1.0 || v < -1.0 || u > wf || v > hf { x += 1; continue; }
            let iu = if u < 0.0 { -1 } else { fast_trunc(u) };
            let iv = if v < 0.0 { -1 } else { fast_trunc(v) };
            let fu = u - (iu as f64); let fv = v - (iv as f64);
            var sr_i: i64 = 0; var sg_i: i64 = 0; var sb_i: i64 = 0;
            var a_int: i64 = -1;
            var cov = 0.0;
            if iu >= 0 && iv >= 0 && iu + 1 < p.w && iv + 1 < p.h {
                let at = (iv * p.w + iu) * 4;
                let below = at + row_bytes;
                let t = src[at..at + 8];
                let b = src[below..below + 8];
                let a0 = t[3];
                if a0 == t[7] && a0 == b[3] && a0 == b[7] {
                    let a = alpha[a0 as i64] as i64;
                    if a == 0 { x += 1; continue; }
                    let ifu = 1.0 - fu; let ifv = 1.0 - fv;
                    let w00 = ifu * ifv; let w10 = fu * ifv;
                    let w01 = ifu * fv; let w11 = fu * fv;
                    sr_i = fast_trunc((t[0] as f64) * w00 + (t[4] as f64) * w10 + (b[0] as f64) * w01 + (b[4] as f64) * w11 + 0.5);
                    sg_i = fast_trunc((t[1] as f64) * w00 + (t[5] as f64) * w10 + (b[1] as f64) * w01 + (b[5] as f64) * w11 + 0.5);
                    sb_i = fast_trunc((t[2] as f64) * w00 + (t[6] as f64) * w10 + (b[2] as f64) * w01 + (b[6] as f64) * w11 + 0.5);
                    a_int = a;
                    cov = (a as f64) / 255.0;
                } else {
                    let a00 = alpha[a0 as i64] as i64;
                    let a10 = alpha[t[7] as i64] as i64;
                    let a01 = alpha[b[3] as i64] as i64;
                    let a11 = alpha[b[7] as i64] as i64;
                    if (a00 | a10 | a01 | a11) == 0 { x += 1; continue; }
                    let ifu = 1.0 - fu; let ifv = 1.0 - fv;
                    let wa = (a00 as f64) * (ifu * ifv);
                    let wb = (a10 as f64) * (fu * ifv);
                    let wc = (a01 as f64) * (ifu * fv);
                    let wd = (a11 as f64) * (fu * fv);
                    let sum = wa + wb + wc + wd;
                    if sum <= 0.0 { x += 1; continue; }
                    cov = min(1.0, sum / 255.0);
                    let vr = (t[0] as f64) * wa + (t[4] as f64) * wb + (b[0] as f64) * wc + (b[4] as f64) * wd;
                    let vg = (t[1] as f64) * wa + (t[5] as f64) * wb + (b[1] as f64) * wc + (b[5] as f64) * wd;
                    let vb = (t[2] as f64) * wa + (t[6] as f64) * wb + (b[2] as f64) * wc + (b[6] as f64) * wd;
                    sr_i = fast_trunc(vr / sum + 0.5);
                    sg_i = fast_trunc(vg / sum + 0.5);
                    sb_i = fast_trunc(vb / sum + 0.5);
                }
            } else {
                var r = 0.0; var g = 0.0; var bl = 0.0; var a = 0.0;
                for c in 4 {
                    let cx = iu + (c & 1); let cy = iv + (c >> 1);
                    if cx < 0 || cy < 0 || cx >= p.w || cy >= p.h { continue; }
                    var m = fu;
                    if (c & 1) == 0 { m = 1.0 - fu; }
                    if (c >> 1) == 0 { m = m * (1.0 - fv); } else { m = m * fv; }
                    let at = (cy * p.w + cx) * 4;
                    let al = (alpha[src[at + 3] as i64] as f64) * m;
                    r += (src[at] as f64) * al; g += (src[at + 1] as f64) * al; bl += (src[at + 2] as f64) * al; a += al;
                }
                if a <= 0.0 { x += 1; continue; }
                cov = min(1.0, a / 255.0);
                sr_i = fast_trunc(r / a + 0.5);
                sg_i = fast_trunc(g / a + 0.5);
                sb_i = fast_trunc(bl / a + 0.5);
            }
            let lk = la_at + row_k + x;
            let da = la[lk] as i64;
            let pos = row + x * 3;
            let d = fb[pos..pos + 3];
            if cov >= 1.0 || da == 0 {
                d[0] = sr_i as! u8; d[1] = sg_i as! u8; d[2] = sb_i as! u8;
                la[lk] = if a_int >= 0 { a_int as! u8 } else { (min(cov, 1.0) * 255.0 + 0.5) as! u8 };
            } else if da == 255 && a_int >= 0 {
                let ua = 255 - a_int;
                let v0 = sr_i * a_int + (d[0] as i64) * ua + 128;
                let v1 = sg_i * a_int + (d[1] as i64) * ua + 128;
                let v2 = sb_i * a_int + (d[2] as i64) * ua + 128;
                d[0] = ((v0 + (v0 >> 8)) >> 8) as! u8;
                d[1] = ((v1 + (v1 >> 8)) >> 8) as! u8;
                d[2] = ((v2 + (v2 >> 8)) >> 8) as! u8;
            } else {
                let under = (da as f64) / 255.0;
                let u1 = under * (1.0 - cov);
                let o = cov + u1;
                d[0] = (((sr_i as f64) * cov + (d[0] as f64) * u1) / o + 0.5) as! u8;
                d[1] = (((sg_i as f64) * cov + (d[1] as f64) * u1) / o + 0.5) as! u8;
                d[2] = (((sb_i as f64) * cov + (d[2] as f64) * u1) / o + 0.5) as! u8;
                la[lk] = (o * 255.0 + 0.5) as! u8;
            }
            x += 1;
        }
    }
}

// A transformed solid background needs only a coverage mask. Keep up to
// 16 device-space shapes across frames, up to 256 KiB each for masks and
// tags. Layout can change the node and style IDs. Resample colour and
// opacity on each use.
fn retained_fill(es: Es&, b: i64, w: i64, h: i64) -> i64 {
    let q = es.boxes[b]; let st = q.st;
    if q.kind != BX_BLOCK || q.anon || q.hid || q.node < 0 || lb_marker(es, q) >= 0 || b == es.canvas_box ||
       lb_ruled(es, q) || lb_sl_n(es, q) > 0 || lb_cap_t(es, q) != 0.0 || lb_cap_b(es, q) != 0.0 || q.w <= 0.0 || q.h <= 0.0 ||
       lb_bt(es, q) != 0.0 || lb_bl(es, q) != 0.0 || lb_br(es, q) != 0.0 || lb_bb(es, q) != 0.0 || is_hidden(es, st) ||
       s_kw(es, st, X_OUTLINE_STYLE) != W_NONE || sv(es, st, X_BOX_SHADOW).k == CV_STR ||
       sv(es, st, X_BACKGROUND_IMAGE).k == CV_STR || native_look(es, b) || legend_of(es, b) >= 0 ||
       dev_y(es, q.ay) > (es.ph as f64) + 100.0 || dev_y(es, q.ay + q.h) < -100.0 { return -1; }
    es.cx_st = st; es.cx_lh = st; es.cx_node = q.node;
    let color = s_color(es, st, X_BACKGROUND_COLOR);
    if (color & 255) == 0 { return -1; }
    let how = named_box(es, st, X_BACKGROUND_CLIP, list_len(es, st, X_BACKGROUND_IMAGE) - 1);
    if how == 4 { return -1; }
    set_clip(es, q.clip);
    if es.cm_on { return -1; }
    let shape = box_shape(es, b, q.ax, q.ay, q.w, q.h);
    let s = shape_part(es, b, shape, how);
    let x0 = max(es.cx0, floor(s.x0) as! i64); let x1 = min(es.cx1, ceil_f(s.x1) as! i64);
    let y0 = max(es.cy0, floor(s.y0) as! i64); let y1 = min(es.cy1, ceil_f(s.y1) as! i64);
    es.fill_ink = [x0,y0,x1,y1];
    let key: f64[31] = [w as f64, h as f64, x0 as f64, y0 as f64, x1 as f64, y1 as f64,
        s.x0, s.y0, s.x1, s.y1, s.tl, s.tr, s.br, s.bl, s.tlv, s.trv, s.brv, s.blv,
        s.tlk, s.trk, s.brk, s.blk, s.tl_dx, s.tl_dy, s.tr_dx, s.tr_dy, s.br_dx, s.br_dy, s.bl_dx, s.bl_dy, (color & 255) as f64];
    for j in es.fill_cache.len {
        let k = es.fill_cache.len - j - 1;
        var hit = true;
        for i in key.len { if key[i] != es.fill_cache[k].key[i] { hit = false; break; } }
        if hit {
            es.fill_at = es.fill_cache[k].at;
            es.fill_tag_at = es.fill_cache[k].tag_at;
            return color;
        }
    }
    // Discard the batch together so masks stay contiguous, with a
    // transparent apron for the bilinear sampler at each layer edge.
    let bytes = (w + 2) * (h + 2);
    if es.fill_cache.len >= 16 || es.fill_mask.len + bytes > 262144 {
        es.fill_cache.clear();
        es.fill_mask.clear();
        es.fill_tags.clear();
    }
    es.fill_at = es.fill_mask.len;
    es.fill_mask.resize(es.fill_at + bytes, 0);
    let a = ((color & 255) as f64) / 255.0;
    for y in y0..y1 { for x in x0..x1 {
        let cov = if is_round(s) { shape_cov(s, (x as f64) + 0.5, (y as f64) + 0.5) } else { 1.0 };
        es.fill_mask[es.fill_at + (y + 1) * (w + 2) + x + 1] = (a * cov * 255.0 + 0.5) as! u8;
    } }
    let tag_bytes = w * h;
    es.fill_tag_at = es.fill_tags.len;
    es.fill_tags.resize(es.fill_tag_at + tag_bytes, 0);
    build_fill_tags(es.fill_mask[es.fill_at..es.fill_at + bytes], w, h, es.fill_tags[es.fill_tag_at..es.fill_tag_at + tag_bytes]);
    es.fill_cache.push(FillMask { key: key, at: es.fill_at, tag_at: es.fill_tag_at });
    return color;
}

// Retain gradients drawn entirely from the layer's computed style.
// A URL can refer to an independently changing image or SVG subtree.
fn local_mask(es: Es&, st: i64) -> bool {
    if s_kw(es, st, X_MASK_IMAGE) == W_NONE { return true; }
    let v = sv(es, st, X_MASK_IMAGE);
    if v.k != CV_STR { return false; }
    let q = es.strs[v.s];
    let lo = q.start;
    let hi = q.start + q.len;
    var i = lo;
    var complex = false;
    var items: i64 = 0;
    while i < hi {
        while i < hi && is_css_space(es.units[i] as i64) { i += 1; }
        if i >= hi { break; }
        let start = i;
        while i < hi {
            let c = es.units[i] as i64;
            if c == '\\' || c == '"' || c == '\'' || (c == '/' && i + 1 < hi && (es.units[i + 1] as i64) == '*') {
                complex = true;
                break;
            }
            if !((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c == '-' || c == '_') { break; }
            i += 1;
        }
        if complex { break; }
        if i >= hi || (es.units[i] as i64) != '(' || !units_ends_ci(es, start, i, "-gradient") { return false; }
        items += 1;
        var depth: i64 = 0;
        while i < hi {
            let c = es.units[i] as i64;
            if c == '\\' || c == '"' || c == '\'' || (c == '/' && i + 1 < hi && (es.units[i + 1] as i64) == '*') {
                complex = true;
                break;
            }
            if c == '(' { depth += 1; }
            else if c == ')' { if depth > 0 { depth -= 1; } }
            else if c == ',' && depth == 0 { i += 1; break; }
            i += 1;
        }
        if complex { break; }
    }
    if !complex { return items > 0; }
    let count = list_len(es, st, X_MASK_IMAGE);
    for k in count {
        let ilo, ihi = list_at(es, st, X_MASK_IMAGE, k);
        let mark = es.vt.len;
        css_tokens(es, ilo, ihi);
        let grad = es.vt.len > mark && es.vt[mark].t == VT_FUNC && is_gradient(es, es.vt[mark].s);
        es.vt.resize(mark);
        if !grad { return false; }
    }
    return count > 0;
}

fn local_clip_path(es: Es&, st: i64) -> bool {
    return !filter_has_url(es, st, X_CLIP_PATH);
}

fn local_group_effects(es: Es&, st: i64) -> bool {
    return s_kw(es, st, X_BACKDROP_FILTER) == W_NONE &&
        local_clip_path(es, st) &&
        !filter_has_url(es, st, X_FILTER) &&
        local_mask(es, st);
}

// Keep the local, unattenuated RGBA. Projection, opacity, parent clips,
// outer blend modes and outer backdrops are evaluated afresh in display order.
// Descendant animations, canvas writes and image replacements advance
// the same revision. Isolated group layers confine descendant blends and
// backdrop filters to the group's own offscreen buffer.
fn raster_revision_info(es: Es&, b: i64, lo: i64, hi: i64, allow_static: bool) -> i64, i32 {
    let n = es.boxes[b].node;
    if n < 0 || es.nodes[n].box != b || es.print { return -1, -2; }
    let moving = es.raster_motion.contains(n);
    var revision: i64 = 0;
    if moving {
        revision = dict_or(es.raster_motion, n, -1);
        if revision < 0 { return -1, -2; }
    } else {
        if !allow_static || es.css_over.contains(n) { return -1, -2; }
    }
    var img_id: i32 = -1;
    for i in lo..hi {
        let d = es.dl[i];
        let q = es.boxes[if d.k == 2 { es.frags[d.f].box } else { d.box }];
        if q.node >= 0 && q.node != n && es.css_over.contains(q.node) {
            if !moving || !es.raster_motion.contains(q.node) { return -1, -2; }
        }
        if d.k == 3 || d.k == 4 {
            if d.box == b {
                if d.k != 4 || i != lo || q.st < 0 || !local_group_effects(es, q.st) { return -1, -2; }
            } else if q.st < 0 || (lb_m3(es, q) >= 0 && (es.form3[lb_m3(es, q)].up >= 0 || keeps_depth(es, d.box))) ||
                filter_has_url(es, q.st, X_BACKDROP_FILTER) ||
                filter_has_url(es, q.st, X_FILTER) ||
                !local_clip_path(es, q.st) ||
                !local_mask(es, q.st) { return -1, -2; }
        } else if d.k != 1 && d.k != 2 { return -1, -2; }
        if q.kind == BX_REPL {
            if q.node < 0 || (es.nodes[q.node].name != A_IMG && es.nodes[q.node].name != A_CANVAS) { return -1, -2; }
            let image = es.node_img.get(q.node);
            if !image { return -1, -2; }
            if img_id == -1 { img_id = image as i32; }
            else if img_id >= 0 && (img_id as i64) != image { img_id = -2; }
            let m = es.imgs[image];
            revision = max(revision, max(m.written, m.serial));
        }
    }
    return revision, img_id;
}
fn raster_revision(es: Es&, b: i64, lo: i64, hi: i64, allow_static: bool) -> i64 {
    let rev, _img = raster_revision_info(es, b, lo, hi, allow_static);
    return rev;
}
// Save the backdrop and the finished RGB together, only after the same
// projection occurs twice. Moving layers never reserve patch memory.
// Restore only after comparing every row, so a moving sibling behind a
// translucent layer cannot leave stale pixels in the overlap.
fn reuse_projection(es: Es&, i: i64, t: TForm, opacity: f64, x: i64, y: i64, w: i64, h: i64) -> bool, i64 {
    let size = w * h * 3;
    if w <= 0 || h <= 0 || size > 262144 { return false, -1; }
    let key: f64[14] = [t.a,t.b,t.c,t.d,t.e,t.f,opacity,es.p_s,es.p_x,es.p_y,x as f64,y as f64,w as f64,h as f64];
    if es.raster_layers[i].projection != key {
        es.raster_layers[i].projection = key;
        es.raster_layers[i].ready = false;
        return false, -1;
    }
    let stride = w * 3;
    var at = es.raster_layers[i].patch;
    var room = es.raster_layers[i].capacity;
    if at < 0 {
        at = es.raster_patches.len;
        if at + size + stride > 2097152 { return false, -1; }
        // A flat or vertically striped backdrop needs only one row.
        // Keep full rows for other backgrounds when space permits.
        room = size + stride;
        let first = (y * es.pw + x) * 3;
        for row in 1..h {
            let from = first + row * es.pw * 3;
            if es.fb[from..from+stride] != es.fb[first..first+stride] { room = size * 2; break; }
        }
        if at + room > 2097152 { return false, -1; }
        es.raster_patches.resize(at + room, 0);
        es.raster_layers[i].patch = at;
        es.raster_layers[i].capacity = room;
    } else if size + stride > room { return false, -1; }
    let step = if room >= size * 2 { stride } else { 0 };
    let output = at + room - size;
    if es.raster_layers[i].ready {
        var same = true;
        for row in h {
            let from = ((y + row) * es.pw + x) * 3;
            let to = at + row * step;
            if es.fb[from..from+stride] != es.raster_patches[to..to+stride] { same = false; break; }
        }
        if same {
            for row in h {
                let from = output + row * stride;
                let to = ((y + row) * es.pw + x) * 3;
                es.fb[to..to+stride].copy_from(es.raster_patches[from..from+stride]);
            }
            return true, -1;
        }
    }
    es.raster_layers[i].ready = false;
    for row in h {
        let from = ((y + row) * es.pw + x) * 3;
        let to = at + row * step;
        if step == 0 && row > 0 {
            // A sibling can move behind a previously flat layer.
            if es.fb[from..from+stride] != es.raster_patches[to..to+stride] { return false, -1; }
        } else { es.raster_patches[to..to+stride].copy_from(es.fb[from..from+stride]); }
    }
    return false, output;
}
// Only change the sampling grid for an inline SVG whose entire layer
// consists of vector shapes. An optional opacity wrapper is composited
// as usual. CSS box paint and mixed or filtered content keep their grid.
fn vector_svg_layer(es: Es&, b: i64, lo: i64, hi: i64) -> bool {
    let q = es.boxes[b];
    if q.kind != BX_REPL || q.anon || q.node < 0 || q.st < 0 || es.print ||
        es.nodes[q.node].ns != 1 || es.nodes[q.node].name != A_SVG { return false; }
    if hi <= lo || es.dl[hi - 1].k != 1 || es.dl[hi - 1].box != b { return false; }
    if hi != lo + 1 && !(hi == lo + 2 && es.dl[lo].k == 4 && es.dl[lo].box == b && es.dl[lo].f == hi) { return false; }
    let st = q.st;
    if inner_effects(es, st) || s_kw(es, st, X_MIX_BLEND_MODE) != W_NORMAL ||
        lb_sl_n(es, q) > 0 || lb_marker(es, q) >= 0 || hedge(es, b) != 0.0 || vedge(es, b) != 0.0 ||
        has_canvas_paint(es, b) || sv(es, st, X_BOX_SHADOW).k == CV_STR ||
        sv(es, st, X_BORDER_IMAGE_SOURCE).k == CV_STR || s_kw(es, st, X_OUTLINE_STYLE) != W_NONE ||
        content_is_image(es, st) || es.node_img.contains(q.node) || es.node_svg.contains(q.node) ||
        es.hi_at.contains(q.node) { return false; }
    var child = next_el(es, es.nodes[q.node].first);
    if child < 0 { return false; }
    while child >= 0 {
        let cs = es.nodes[child].style;
        if cs < 0 || es.nodes[child].ns != 1 || !svg_is_shape(es, child) || inner_effects(es, cs) ||
            s_kw(es, cs, X_MIX_BLEND_MODE) != W_NORMAL || filter_has_url(es, cs, X_FILL) || filter_has_url(es, cs, X_STROKE) ||
            svg_marker_ref(es, child, cs, "marker-start") >= 0 || svg_marker_ref(es, child, cs, "marker-mid") >= 0 ||
            svg_marker_ref(es, child, cs, "marker-end") >= 0 { return false; }
        child = next_el(es, es.nodes[child].next);
    }
    return true;
}

// Rasterize simple reductions at destination scale. The layer origin is
// aligned in device space, including the matrix's transform-origin offset.
// Geometry, clipping and the projection matrix stay in their original spaces.
fn reduced_svg_grid(es: Es&, b: i64, lo: i64, hi: i64, t: TForm, x0: f64, y0: f64, x1: f64, y1: f64) -> bool, f64, f64 {
    if t.parent >= 0 || t.g != 0.0 || t.h != 0.0 || t.w != 1.0 || t.b != 0.0 || t.c != 0.0 ||
        !(t.a > 0.0 && t.a < 1.0 && t.a == t.d && t.a * t.d >= 0.000001) ||
        !vector_svg_layer(es, b, lo, hi) { return false, x0, y0; }
    let ps = es.p_s;
    let k = ps * t.a;
    let x = (floor((x0 * t.a + t.e - es.p_x) * ps) / ps + es.p_x - t.e) / t.a;
    let y = (floor((y0 * t.a + t.f - es.p_y) * ps) / ps + es.p_y - t.f) / t.a;
    // Snapping can add a row or column. Check both rounded dimensions
    // before committing the grid, and never grow the original pixel count.
    let w = ceil_f((x1 - x) * k);
    let h = ceil_f((y1 - y) * k);
    if w > 0.0 && h > 0.0 && w * h <= 40000000.0 &&
        w * h <= ceil_f((x1 - x0) * ps) * ceil_f((y1 - y0) * ps) { return true, x, y; }
    return false, x0, y0;
}

// Paint items lo..hi, the contents of the transformed box b: upright into a
// layer of their own, which is then drawn through the box's matrix.
recursive fn paint_group(es: Es&, b: i64, lo: i64, hi: i64) {
    let cached_lb = es.frame_bounds_item == lo - 1;
    let clb = es.frame_lb;
    let fl_idx = if cached_lb { es.frame_layer_idx } else { -1 };
    let fl_rev = if cached_lb { es.frame_rev } else { -1 };
    let fl_rslot = if cached_lb { es.frame_rslot } else { -1 };
    es.frame_bounds_item = -1;
    es.frame_layer_idx = -1;
    es.frame_rev = -1;
    es.frame_rslot = -1;
    let ti = bx_tf(es, b);
    if ti < 0 { return; }
    let t = es.tforms[ti];
    let flat = t.g == 0.0 && t.h == 0.0 && t.w == 1.0;
    let det = t.a * t.d - t.b * t.c;
    if flat && abs_f(det) < 0.000001 { return; }
    var x0 = 0.0; var y0 = 0.0; var x1 = 0.0; var y1 = 0.0;
    if cached_lb {
        x0 = clb[0]; y0 = clb[1]; x1 = clb[2]; y1 = clb[3];
    } else {
        x0, y0, x1, y1 = items_bounds(es, lo, hi, ti);
    }
    // of that, what can be seen: the target's corners brought inside
    let _qr, _rb = set_clip_rect(es, t.clip);
    let kx0 = es.cx0; let ky0 = es.cy0; let kx1 = es.cx1; let ky1 = es.cy1;
    if kx1 <= kx0 || ky1 <= ky0 { return; }
    var ux0 = 1.0e9; var uy0 = 1.0e9; var ux1 = -1.0e9; var uy1 = -1.0e9;
    for c in 4 {
        var dx = kx0 as f64; var dy = ky0 as f64;
        if c == 1 || c == 3 { dx = kx1 as f64; }
        if c >= 2 { dy = ky1 as f64; }
        let ux, uy, ok = tf_back(t, dx / es.p_s + es.p_x, dy / es.p_s + es.p_y);
        if !ok { ux0 = -1.0e9; uy0 = -1.0e9; ux1 = 1.0e9; uy1 = 1.0e9; continue; }
        ux0 = min(ux0, ux); uy0 = min(uy0, uy); ux1 = max(ux1, ux); uy1 = max(uy1, uy);
    }
    // Keep the sampling margin and its rounding in raster pixels. A CSS
    // pixel can span thousands of pixels inside a magnified parent layer.
    let uniform_zoom = flat && t.b == 0.0 && t.c == 0.0 && t.a > 1.0 && t.a == t.d;
    let grid = max(1.0, if uniform_zoom { es.p_s * t.a } else { es.p_s });
    x0 = max(floor(x0), (floor(ux0 * grid) - 2.0) / grid);
    y0 = max(floor(y0), (floor(uy0 * grid) - 2.0) / grid);
    x1 = min(ceil_f(x1), (ceil_f(ux1 * grid) + 2.0) / grid);
    y1 = min(ceil_f(y1), (ceil_f(uy1 * grid) + 2.0) / grid);
    if x1 <= x0 || y1 <= y0 { return; }
    let ps = es.p_s; let pdx = es.p_x; let pdy = es.p_y;
    var big = max(sqrt(t.a * t.a + t.b * t.b), sqrt(t.c * t.c + t.d * t.d));
    if !flat {
        // as large as the nearest of it
        big = 1.0;
        for c in 4 {
            let cx = if c % 2 == 0 { x0 } else { x1 - 1.0 }; let cy = if c < 2 { y0 } else { y1 - 1.0 };
            let ax, ay = tf_map(t, cx, cy); let bx, by = tf_map(t, cx + 1.0, cy); let gx, gy = tf_map(t, cx, cy + 1.0);
            big = max(big, max(sqrt((bx - ax) * (bx - ax) + (by - ay) * (by - ay)), sqrt((gx - ax) * (gx - ax) + (gy - ay) * (gy - ay))));
        }
    }
    var k = ps * max(1.0, min(4.0, big));
    let larger = uniform_zoom && (x1 - x0) * (y1 - y0) * ps * ps * t.a * t.a < 40000000.0;
    if larger {
        k = ps * t.a;
        x0 = (floor((x0 * t.a + t.e - pdx) * ps) / ps + pdx - t.e) / t.a;
        y0 = (floor((y0 * t.a + t.f - pdy) * ps) / ps + pdy - t.f) / t.a;
    } else if t.a < 1.0 {
        let reduce, x, y = reduced_svg_grid(es, b, lo, hi, t, x0, y0, x1, y1);
        if reduce { k = ps * t.a; x0 = x; y0 = y; }
    }
    let room = (x1 - x0) * (y1 - y0) * k * k;
    if room > 40000000.0 { k = k * sqrt(40000000.0 / room); }
    let w = ceil_f((x1 - x0) * k) as! i64;
    let h = ceil_f((y1 - y0) * k) as! i64;
    // A transform already isolates the entire group. If opacity is its
    // only effect, or all other effects are local, factor opacity out so
    // the local RGBA can be cached independently of opacity animations.
    var start = lo;
    var opacity = 1.0;
    var mode: i64 = 0;
    var strip_effects_opacity = false;
    if lo < hi && es.dl[lo].k == 4 && es.dl[lo].box == b && es.dl[lo].f == hi {
        let st = es.boxes[b].st;
        // Blend against the destination after projection. The local
        // transform surface is transparent and has no backdrop of its own.
        mode = blend_mode(es, s_kw(es, st, X_MIX_BLEND_MODE));
        if !inner_effects(es, st) {
            opacity = s_num(es, st, X_OPACITY, 1.0);
            if opacity <= 0.0 { return; }
            start += 1;
        } else if local_group_effects(es, st) {
            opacity = min(1.0, s_num(es, st, X_OPACITY, 1.0));
            if opacity <= 0.0 { return; }
            strip_effects_opacity = true;
        }
    }
    var solid: i64 = -1;
    if mode == 0 && flat && start + 1 == hi && es.dl[start].k == 1 && es.dl[start].box == b && (w + 2) * (h + 2) <= 262144 {
        let was_in = es.in_layer;
        let saved_pw = es.pw; let saved_ph = es.ph;
        let saved_exact = es.p_exact;
        es.in_layer = true;
        es.cm_on = false;
        es.p_exact = larger;
        es.p_x = x0; es.p_y = y0; es.p_s = k;
        es.pw = w; es.ph = h;
        es.cx0 = 0; es.cy0 = 0; es.cx1 = w; es.cy1 = h;
        solid = retained_fill(es, b, w, h);
        es.in_layer = was_in;
        es.cm_on = false;
        es.p_exact = saved_exact;
        es.p_x = pdx; es.p_y = pdy; es.p_s = ps;
        es.pw = saved_pw; es.ph = saved_ph;
        es.cx0 = 0; es.cy0 = 0; es.cx1 = saved_pw; es.cy1 = saved_ph;
    }
    var retained: i64 = -1;
    var keep = false;
    var replace: i64 = -1;
    var resize_slot: i64 = -1;
    var promote_slot: i64 = -1;
    var probe_slot: i64 = -1;
    var probe_new = false;
    var probe_changed = false;
    var immediate_new = false;
    var revision: i64 = -1;
    let node = es.boxes[b].node;
    let pixels = w * h;
    let bytes = pixels * 4;
    if solid < 0 && flat && !larger && bytes <= 524288 {
        if fl_rev >= 0 && t.parent < 0 {
            revision = fl_rev;
        } else if t.parent < 0 || es.raster_motion.contains(node) || es.in_replace > 0 {
            revision = raster_revision(es, b, start, hi, t.parent >= 0 && es.in_replace > 0);
        }
    }
    if revision >= 0 {
        if es.raster_ver != es.dom_ver { sync_raster_layers(es); }
        var slot: i64 = -1;
        if fl_rslot >= 0 && fl_rslot < es.raster_layers.len &&
           es.raster_layers[fl_rslot].node == node && es.raster_layers[fl_rslot].kind == 0 {
            slot = fl_rslot;
        } else {
            for i in es.raster_layers.len {
                if es.raster_layers[i].node == node && es.raster_layers[i].kind == 0 { slot = i; break; }
            }
        }
        if slot >= 0 {
            let r = es.raster_layers[slot];
            let same = r.x == x0 && r.y == y0 && r.scale == k && r.w == w && r.h == h;
            if r.at >= 0 {
                if same {
                    if r.revision == revision { retained = slot; }
                    else { replace = slot; }
                } else if pixels <= r.room {
                    replace = slot;
                } else {
                    resize_slot = slot;
                }
            } else if same && r.revision == revision {
                if es.in_promote == 0 && es.raster_rgba.len + bytes <= 2097152 {
                    promote_slot = slot;
                }
            } else {
                probe_slot = slot;
                probe_changed = true;
            }
        } else if es.in_promote == 0 && es.raster_layers.len < 256 {
            if es.in_replace > 0 && es.raster_rgba.len + bytes <= 2097152 { immediate_new = true; }
            else { probe_new = true; }
        }
        keep = (promote_slot >= 0 || resize_slot >= 0 || immediate_new) && es.raster_rgba.len + bytes <= 2097152;
    }
    // Only the opt-in repaint probe samples direct transformed canvases.
    let profile_canvas = es.profile_canvas_paint && !es.in_layer &&
        node >= 0 && es.nodes[node].name == A_CANVAS;
    if revision < 0 && solid < 0 && retained < 0 && flat &&
       t.a == 1.0 && t.b == 0.0 && t.c == 0.0 && t.d == 1.0 &&
       mode == 0 && opacity == 1.0 && !strip_effects_opacity &&
       !es.any_blend && !profile_canvas &&
       es.clips[max(t.clip, 0)].r < 0 &&
       kx0 == 0 && ky0 == 0 && kx1 == es.pw && ky1 == es.ph &&
       t.e * ps == floor(t.e * ps) && t.f * ps == floor(t.f * ps) {
        es.p_x -= t.e;
        es.p_y -= t.f;
        paint_range(es, start, hi);
        es.p_x = pdx;
        es.p_y = pdy;
        return;
    }
    if solid < 0 && retained < 0 {
        let scratch_begin = if profile_canvas { page_ticks(es) } else { 0 };
        let view = layer_open(es, 0, 0, w, h);
        let exact = es.p_exact;
        es.p_exact = larger;
        es.p_x = x0; es.p_y = y0; es.p_s = k;
        if replace >= 0 || resize_slot >= 0 || probe_changed { es.in_replace += 1; }
        if promote_slot >= 0 || immediate_new { es.in_promote += 1; }
        if strip_effects_opacity { paint_effects_opacity(es, b, start + 1, hi, 1.0, false); }
        else { paint_range(es, start, hi); }
        if promote_slot >= 0 || immediate_new { es.in_promote -= 1; }
        if replace >= 0 || resize_slot >= 0 || probe_changed { es.in_replace -= 1; }
        es.p_exact = exact;
        layer_close(es, view);
        if profile_canvas {
            es.profile_canvas_parts[0] += page_ticks(es) - scratch_begin;
            es.profile_canvas_parts[1] += pixels;
        }
    }
    let store_begin = if profile_canvas && (replace >= 0 || keep) { page_ticks(es) } else { 0 };
    var layer_idx = retained;
    if replace >= 0 {
        let at = es.raster_layers[replace].at;
        let tag_at = es.raster_layers[replace].tag_at;
        let ink, primary = build_layer_tags(es.lay[..], w, h, es.raster_tags[tag_at..tag_at + pixels]);
        es.raster_rgba[at..at + bytes].copy_from(es.lay[..]);
        es.raster_layers[replace].x = x0;
        es.raster_layers[replace].y = y0;
        es.raster_layers[replace].scale = k;
        es.raster_layers[replace].w = w;
        es.raster_layers[replace].h = h;
        es.raster_layers[replace].ink = ink;
        es.raster_layers[replace].primary = primary;
        es.raster_layers[replace].revision = revision;
        es.raster_layers[replace].ready = false;
        layer_idx = replace;
    } else if keep && w > 0 && h > 0 && es.raster_rgba.len + bytes <= 2097152 {
        var alloc_px = pixels;
        if resize_slot >= 0 {
            alloc_px = min(131072, max(pixels, pixels * 3 / 2));
            if es.raster_rgba.len + alloc_px * 4 > 2097152 { alloc_px = pixels; }
        }
        let at = es.raster_rgba.len;
        let tag_at = es.raster_tags.len;
        es.raster_tags.resize(tag_at + alloc_px, 0);
        es.raster_rgba.resize(at + alloc_px * 4, 0);
        let ink, primary = build_layer_tags(es.lay[..], w, h, es.raster_tags[tag_at..tag_at + pixels]);
        es.raster_rgba[at..at + bytes].copy_from(es.lay[..]);
        let item = RasterLayer { revision: revision, node: node, x: x0, y: y0, scale: k, w: w, h: h, at: at, room: alloc_px, tag_at: tag_at, kind: 0, ink: ink, primary: primary };
        let dst_slot = if resize_slot >= 0 { resize_slot } else { promote_slot };
        if dst_slot >= 0 {
            es.raster_layers[dst_slot] = item;
            layer_idx = dst_slot;
        } else {
            es.raster_layers.push(item);
            layer_idx = es.raster_layers.len - 1;
        }
    } else if resize_slot >= 0 {
        es.raster_layers[resize_slot].revision = -1;
        es.raster_layers[resize_slot].ready = false;
    } else if probe_slot >= 0 {
        es.raster_layers[probe_slot].revision = revision;
        es.raster_layers[probe_slot].x = x0;
        es.raster_layers[probe_slot].y = y0;
        es.raster_layers[probe_slot].scale = k;
        es.raster_layers[probe_slot].w = w;
        es.raster_layers[probe_slot].h = h;
    } else if probe_new && w > 0 && h > 0 {
        es.raster_layers.push(RasterLayer { revision: revision, node: node, x: x0, y: y0, scale: k, w: w, h: h, at: -1, room: 0, tag_at: -1, kind: 0 });
    }
    if profile_canvas && retained < 0 && layer_idx >= 0 {
        es.profile_canvas_parts[2] += page_ticks(es) - store_begin;
        es.profile_canvas_parts[3] += pixels;
    }
    set_clip(es, t.clip);
    // draw it: for every pixel it may reach, look where it came from
    es.tforms[ti].parent = -1;
    let o = tf_bounds(es, ti, x0, y0, x1 - x0, y1 - y0);
    es.tforms[ti].parent = t.parent;
    var ox0 = max(kx0, floor(dev_x(es, o.x)) as! i64); var oy0 = max(ky0, floor(dev_y(es, o.y)) as! i64);
    var ox1 = min(kx1, ceil_f(dev_x(es, o.x + o.w)) as! i64); var oy1 = min(ky1, ceil_f(dev_y(es, o.y + o.h)) as! i64);
    if es.frame_partial && !es.in_layer {
        let clip = es.frame_clip;
        ox0 = max(ox0, clip.x); ox1 = min(ox1, clip.end);
        oy0 = max(oy0, clip.y); oy1 = min(oy1, clip.bottom);
        if ox1 <= ox0 || oy1 <= oy0 { return; }
    }
    if solid >= 0 && (es.fill_ink[2] <= es.fill_ink[0] || es.fill_ink[3] <= es.fill_ink[1]) { return; }
    if w <= 0 || h <= 0 { return; }
    var cm_opaque = !es.cm_on;
    if es.cm_on {
        ox0 = max(ox0, es.cm_x0); ox1 = min(ox1, es.cm_x1);
        oy0 = max(oy0, es.cm_y0); oy1 = min(oy1, es.cm_y1);
        if ox1 <= ox0 || oy1 <= oy0 { return; }
        if !es.in_layer && es.cm_convex {
            let cmw = es.cm_x1 - es.cm_x0;
            let ry0 = (oy0 - es.cm_y0) * cmw;
            let ry1 = (oy1 - 1 - es.cm_y0) * cmw;
            let rx0 = ox0 - es.cm_x0;
            let rx1 = ox1 - 1 - es.cm_x0;
            if es.cmask[ry0 + rx0] == 255 && es.cmask[ry0 + rx1] == 255 &&
               es.cmask[ry1 + rx0] == 255 && es.cmask[ry1 + rx1] == 255 {
                cm_opaque = true;
            }
        }
    }
    if mode != 0 && larger && k == ps * t.a {
        // The enlarged surface is already aligned to destination pixels.
        let dx = floor((x0 * t.a + t.e - pdx) * ps + 0.5) as! i64;
        let dy = floor((y0 * t.d + t.f - pdy) * ps + 0.5) as! i64;
        es.cx0 = ox0; es.cy0 = oy0; es.cx1 = ox1; es.cy1 = oy1;
        layer_onto(es, dx, dy, w, h, opacity, mode);
        return;
    }
    let direct = !es.in_layer && cm_opaque && mode == 0;
    var patch: i64 = -1;
    if retained >= 0 && direct && !es.frame_partial {
        let hit, write = reuse_projection(es, retained, t, opacity, ox0, oy0, ox1 - ox0, oy1 - oy0);
        if hit { return; }
        patch = write;
    }
    // Match the intermediate alpha rounding of a composited group.
    if !alpha_ready { alpha_init(); }
    var alpha: u8[256] = alpha_id;
    if opacity < 1.0 {
        if opacity == es.alpha_op {
            alpha = es.alpha_lut;
        } else {
            for i in 256 { alpha[i] = fast_trunc(alpha_unit[i] * opacity * 255.0 + 0.5) as! u8; }
            es.alpha_op = opacity;
            es.alpha_lut = alpha;
        }
    }
    if direct && flat {
        let dx0 = 0.5 / ps + pdx - t.e;
        let du = t.d / ps / det * k; let dv = -t.b / ps / det * k;
        let step_max = max(abs_f(du), abs_f(dv));
        // A step along the row moves at most step_max in either source
        // direction. Round the reciprocal down and leave a margin for
        // floating point cancellation. Near-singular transforms use
        // the exact pixel path for the entire row.
        let inv_step = if step_max <= 0.0001 { 268435456 } else { fast_trunc(65500.0 / step_max) };
        let use_tmp_tags = solid < 0 && layer_idx < 0 && pixels > 0 && pixels <= 65536 &&
            abs_f(x0 * k) < 1.0e8 && abs_f(y0 * k) < 1.0e8 &&
            step_max * (abs_f(dx0 * ps) + (es.pw as f64)) < 1.0e8;
        let spans = (solid >= 0 || layer_idx >= 0 || use_tmp_tags) && abs_f(x0 * k) < 1.0e8 && abs_f(y0 * k) < 1.0e8 &&
            step_max * (abs_f(dx0 * ps) + (es.pw as f64)) < 1.0e8;
        var ink: i64[4] = [0, 0, w, h];
        var weight: i64 = 0; var red: i64 = 0; var green: i64 = 0; var blue: i64 = 0;
        if solid >= 0 {
            ink = es.fill_ink;
            weight = alpha[255] as i64;
            red = ((solid >> 24) & 255) * weight + 127;
            green = ((solid >> 16) & 255) * weight + 127;
            blue = ((solid >> 8) & 255) * weight + 127;
        } else if layer_idx >= 0 {
            ink = es.raster_layers[layer_idx].ink;
            if ink[2] <= ink[0] { return; }
            let primary = es.raster_layers[layer_idx].primary;
            if primary != 0 {
                weight = alpha[((primary >> 24) & 255) as i64] as i64;
                red = ((primary & 255) as i64) * weight + 127;
                green = (((primary >> 8) & 255) as i64) * weight + 127;
                blue = (((primary >> 16) & 255) as i64) * weight + 127;
            }
        } else if use_tmp_tags {
            if es.tmp_tags.len < pixels { es.tmp_tags.resize(pixels, 0); }
            let tmp_ink, tmp_primary = build_layer_tags(es.lay[0..bytes], w, h, es.tmp_tags[0..pixels]);
            ink = tmp_ink;
            if probe_slot >= 0 { es.raster_layers[probe_slot].ink = tmp_ink; }
            else if probe_new && es.raster_layers.len > 0 && es.raster_layers[es.raster_layers.len - 1].node == node && es.raster_layers[es.raster_layers.len - 1].kind == 0 {
                es.raster_layers[es.raster_layers.len - 1].ink = tmp_ink;
            }
            if ink[2] <= ink[0] { return; }
            if tmp_primary != 0 {
                weight = alpha[((tmp_primary >> 24) & 255) as i64] as i64;
                red = ((tmp_primary & 255) as i64) * weight + 127;
                green = (((tmp_primary >> 8) & 255) as i64) * weight + 127;
                blue = (((tmp_primary >> 16) & 255) as i64) * weight + 127;
            }
        }
        let under = 255 - weight;
        var tight = InkRect { x: max(kx0, floor(dev_x(es, o.x)) as! i64), y: max(ky0, floor(dev_y(es, o.y)) as! i64),
            end: min(kx1, ceil_f(dev_x(es, o.x + o.w)) as! i64), bottom: min(ky1, ceil_f(dev_y(es, o.y + o.h)) as! i64) };
        var pox0 = ox0; var poy0 = oy0; var pox1 = ox1; var poy1 = oy1;
        if spans {
            let tx = x0 + ((ink[0] as f64) - 0.501) / k;
            let ty = y0 + ((ink[1] as f64) - 0.501) / k;
            let tw = (((ink[2] - ink[0]) as f64) + 1.002) / k;
            let th = (((ink[3] - ink[1]) as f64) + 1.002) / k;
            es.tforms[ti].parent = -1;
            let tr = tf_bounds(es, ti, tx, ty, tw, th);
            es.tforms[ti].parent = t.parent;
            tight = InkRect {
                x: max(kx0, floor(dev_x(es, tr.x)) as! i64),
                y: max(ky0, floor(dev_y(es, tr.y)) as! i64),
                end: min(kx1, ceil_f(dev_x(es, tr.x + tr.w)) as! i64),
                bottom: min(ky1, ceil_f(dev_y(es, tr.y + tr.h)) as! i64),
            };
            pox0 = max(ox0, tight.x); poy0 = max(oy0, tight.y);
            pox1 = min(ox1, tight.end); poy1 = min(oy1, tight.bottom);
        }
        es.frame_layer_idx = fl_idx;
        let uniform, uni_r, uni_g, uni_b = prepare_row(es, spans && weight > 0, red, green, blue, under, lo - 1, tight);
        es.frame_layer_idx = -1;
        let fbg = if uniform { es.frame_key[5] as! i64 } else { 0 };
        let proj = AffineProj {
            ta: t.a, tb: t.b, tc: t.c, td: t.d, te: t.e, tf: t.f, det: det,
            x0: x0, y0: y0, k: k, ps: ps, pdx: pdx, pdy: pdy,
            dx0: dx0, du: du, dv: dv, inv_step: inv_step,
            w: w, h: h, fb_at: es.fb_at, pw: es.pw,
            ox0: pox0, oy0: poy0, ox1: pox1, oy1: poy1,
            ink: ink, spans: spans, uniform: uniform,
            red: red, green: green, blue: blue, weight: weight, under: under,
            uni_r: uni_r, uni_g: uni_g, uni_b: uni_b,
            bg_r: (fbg >> 24) & 255, bg_g: (fbg >> 16) & 255, bg_b: (fbg >> 8) & 255,
        };
        if pox1 > pox0 && poy1 > poy0 {
            if !es.in_layer { es.fb_clean_bg = -1; }
            let project_begin = if profile_canvas { page_ticks(es) } else { 0 };
            if solid >= 0 {
                let mask_len = (w + 2) * (h + 2);
                project_solid(es.fb[..], es.fill_mask[es.fill_at..es.fill_at + mask_len],
                    es.fill_tags[es.fill_tag_at..es.fill_tag_at + w * h], alpha, solid, proj);
            } else if layer_idx >= 0 {
                let at = es.raster_layers[layer_idx].at;
                let tag_at = es.raster_layers[layer_idx].tag_at;
                project_rgba(es.fb[..], es.raster_rgba[at..at + bytes],
                    es.raster_tags[tag_at..tag_at + w * h], alpha, proj);
            } else if use_tmp_tags {
                project_rgba(es.fb[..], es.lay[..], es.tmp_tags[0..pixels], alpha, proj);
            } else {
                project_rgba(es.fb[..], es.lay[..], es.lay[0..0], alpha, proj);
            }
            if profile_canvas {
                es.profile_canvas_parts[4] += page_ticks(es) - project_begin;
                es.profile_canvas_parts[5] += (pox1 - pox0) * (poy1 - poy0);
            }
        }
    } else if solid >= 0 {
        let stride = w + 2;
        for y in oy0..oy1 {
            let dy = ((y as f64) + 0.5) / ps + pdy - t.f;
            let cdy = t.c * dy; let ady = t.a * dy;
            for x in ox0..ox1 {
                let dx = ((x as f64) + 0.5) / ps + pdx - t.e;
                let u = ((t.d * dx - cdy) / det - x0) * k - 0.5;
                let v = ((ady - t.b * dx) / det - y0) * k - 0.5;
                if !(u >= -1.0 && v >= -1.0 && u < w as f64 && v < h as f64) { continue; }
                let iu = if u < 0.0 { -1 } else { fast_trunc(u) };
                let iv = if v < 0.0 { -1 } else { fast_trunc(v) };
                let at = es.fill_at + (iv + 1) * stride + iu + 1;
                let t0 = es.fill_mask[at] as i64; let t1 = es.fill_mask[at + 1] as i64;
                let b0 = es.fill_mask[at + stride] as i64; let b1 = es.fill_mask[at + stride + 1] as i64;
                if (t0 | t1 | b0 | b1) == 0 { continue; }
                let fu = u - (iu as f64); let fv = v - (iv as f64);
                let a = (alpha[t0] as f64) * ((1.0 - fu) * (1.0 - fv))
                      + (alpha[t1] as f64) * (fu * (1.0 - fv))
                      + (alpha[b0] as f64) * ((1.0 - fu) * fv)
                      + (alpha[b1] as f64) * (fu * fv);
                blend(es, x, y, solid, min(1.0, a / 255.0));
            }
        }
    } else if mode == 0 && es.in_layer && flat && !es.cm_on {
        let use_stored = layer_idx >= 0;
        var ink: i64[4] = [0, 0, w, h];
        var weight: i64 = 0; var pr_u: u8 = 0; var pg_u: u8 = 0; var pb_u: u8 = 0;
        if use_stored {
            ink = es.raster_layers[layer_idx].ink;
            if ink[2] <= ink[0] { return; }
            let primary = es.raster_layers[layer_idx].primary;
            if primary != 0 {
                weight = alpha[((primary >> 24) & 255) as i64] as i64;
                pr_u = (primary & 255) as! u8;
                pg_u = ((primary >> 8) & 255) as! u8;
                pb_u = ((primary >> 16) & 255) as! u8;
            }
        }
        let dx0 = 0.5 / ps + pdx - t.e;
        let du = t.d / ps / det * k; let dv = -t.b / ps / det * k;
        let step_max = max(abs_f(du), abs_f(dv));
        let inv_step = if step_max <= 0.0001 { 268435456 } else { fast_trunc(65500.0 / step_max) };
        let spans = abs_f(x0 * k) < 1.0e8 && abs_f(y0 * k) < 1.0e8 &&
            step_max * (abs_f(dx0 * ps) + (es.pw as f64)) < 1.0e8;
        let proj = AffineProj {
            ta: t.a, tb: t.b, tc: t.c, td: t.d, te: t.e, tf: t.f, det: det,
            x0: x0, y0: y0, k: k, ps: ps, pdx: pdx, pdy: pdy,
            dx0: dx0, du: du, dv: dv, inv_step: inv_step,
            w: w, h: h, fb_at: es.fb_at, pw: es.pw,
            ox0: ox0, oy0: oy0, ox1: ox1, oy1: oy1,
            ink: ink, spans: spans, uniform: false,
            red: 0, green: 0, blue: 0, weight: weight, under: 0,
            uni_r: pr_u, uni_g: pg_u, uni_b: pb_u,
            bg_r: 0, bg_g: 0, bg_b: 0,
        };
        if use_stored {
            let at = es.raster_layers[layer_idx].at;
            let tag_at = es.raster_layers[layer_idx].tag_at;
            project_layer_flat(es.fb[..], es.la[..], es.raster_rgba[at..at + bytes],
                es.raster_tags[tag_at..tag_at + w * h], alpha, es.la_at, proj);
        } else {
            project_layer_flat(es.fb[..], es.la[..], es.lay[..], es.lay[0..0], alpha, es.la_at, proj);
        }
    } else {
        let use_stored = layer_idx >= 0;
        let src_at = if use_stored { es.raster_layers[layer_idx].at } else { 0 };
        if use_stored && es.raster_layers[layer_idx].ink[2] <= es.raster_layers[layer_idx].ink[0] { return; }
        let cm_on = es.cm_on;
        let cm_x0 = es.cm_x0; let cm_y0 = es.cm_y0; let cm_w = es.cm_x1 - es.cm_x0;
        let dx0 = 0.5 / ps + pdx - t.e;
        let du = if flat { t.d / ps / det * k } else { 0.0 };
        let dv = if flat { -t.b / ps / det * k } else { 0.0 };
        let inv_du = if du != 0.0 { 1.0 / du } else { 0.0 };
        let inv_dv = if dv != 0.0 { 1.0 / dv } else { 0.0 };
        let step_max = max(abs_f(du), abs_f(dv));
        let spans = flat && abs_f(x0 * k) < 1.0e8 && abs_f(y0 * k) < 1.0e8 &&
            step_max * (abs_f(dx0 * ps) + (es.pw as f64)) < 1.0e8;
        let max_ca = max(abs_f(t.c), abs_f(t.a));
        let ink = if use_stored { es.raster_layers[layer_idx].ink } else { [0, 0, w, h] };
        let pw = es.pw;
        for y in oy0..oy1 {
            let py = ((y as f64) + 0.5) / ps + pdy;
            let dy = py - t.f;
            let cdy = t.c * dy; let ady = t.a * dy;
            var start = ox0;
            var stop = ox1;
            if spans && max_ca * abs_f(dy / det * k) < 1.0e8 {
                let u0 = ((t.d * dx0 - cdy) / det - x0) * k - 0.5;
                let v0 = ((ady - t.b * dx0) / det - y0) * k - 0.5;
                let l, r = outer_columns(u0 - (ink[0] as f64), du, inv_du, ink[2] - ink[0], ox0, ox1);
                start, stop = outer_columns(v0 - (ink[1] as f64), dv, inv_dv, ink[3] - ink[1], l, r);
            }
            let cm_row = if cm_on { (y - cm_y0) * cm_w - cm_x0 } else { 0 };
            for x in start..stop {
                var cm_m: i64 = 255;
                if cm_on {
                    cm_m = es.cmask[cm_row + x] as i64;
                    if cm_m == 0 { continue; }
                }
                let px = ((x as f64) + 0.5) / ps + pdx;
                var mx = 0.0; var my = 0.0;
                if flat {
                    let dx = px - t.e;
                    mx = (t.d * dx - cdy) / det;
                    my = (ady - t.b * dx) / det;
                } else {
                    let tx, ty, seen = tf_back(t, px, py);
                    if !seen { continue; }
                    mx = tx; my = ty;
                }
                let u = (mx - x0) * k - 0.5;
                let v = (my - y0) * k - 0.5;
                if u < -1.0 || v < -1.0 || u > w as f64 || v > h as f64 { continue; }
                let iu = if u < 0.0 { -1 } else { fast_trunc(u) };
                let iv = if v < 0.0 { -1 } else { fast_trunc(v) };
                let fu = u - (iu as f64); let fv = v - (iv as f64);
                var r = 0.0; var g = 0.0; var bl = 0.0; var a = 0.0;
                for c in 4 {
                    let cx = iu + (c & 1); let cy = iv + (c >> 1);
                    if cx < 0 || cy < 0 || cx >= w || cy >= h { continue; }
                    var m = fu;
                    if (c & 1) == 0 { m = 1.0 - fu; }
                    if (c >> 1) == 0 { m = m * (1.0 - fv); } else { m = m * fv; }
                    let at = src_at + (cy * w + cx) * 4;
                    if use_stored {
                        let al = (alpha[es.raster_rgba[at + 3] as i64] as f64) * m;
                        r += (es.raster_rgba[at] as f64) * al; g += (es.raster_rgba[at + 1] as f64) * al; bl += (es.raster_rgba[at + 2] as f64) * al; a += al;
                    } else {
                        let al = (alpha[es.lay[at + 3] as i64] as f64) * m;
                        r += (es.lay[at] as f64) * al; g += (es.lay[at + 1] as f64) * al; bl += (es.lay[at + 2] as f64) * al; a += al;
                    }
                }
                if a <= 0.0 { continue; }
                let sr = fast_trunc(r / a + 0.5);
                let sg = fast_trunc(g / a + 0.5);
                let sb = fast_trunc(bl / a + 0.5);
                if mode != 0 {
                    if !es.in_layer && (mode == 11 || mode == 12) {
                        var cov = min(1.0, a / 255.0);
                        if cm_on && cm_m < 255 { cov = cov * (cm_m as f64) / 255.0; }
                        let pos = es.fb_at + (y * pw + x) * 3;
                        let dr = es.fb[pos] as i64;
                        let dg = es.fb[pos + 1] as i64;
                        let db = es.fb[pos + 2] as i64;
                        let br = if mode == 11 { (2 * dr * sr + 255) / 510 } else { dr + sr - (2 * dr * sr + 255) / 510 };
                        let bg = if mode == 11 { (2 * dg * sg + 255) / 510 } else { dg + sg - (2 * dg * sg + 255) / 510 };
                        let bb = if mode == 11 { (2 * db * sb + 255) / 510 } else { db + sb - (2 * db * sb + 255) / 510 };
                        es.fb[pos] = fast_trunc((dr as f64) + ((br - dr) as f64) * cov + 0.5) as! u8;
                        es.fb[pos + 1] = fast_trunc((dg as f64) + ((bg - dg) as f64) * cov + 0.5) as! u8;
                        es.fb[pos + 2] = fast_trunc((db as f64) + ((bb - db) as f64) * cov + 0.5) as! u8;
                    } else {
                        let col = (sr << 24) | (sg << 16) | (sb << 8) | 255;
                        blend(es, x, y, blended(es, x, y, col, mode), min(1.0, a / 255.0));
                    }
                } else if !es.in_layer {
                    var cov = min(1.0, a / 255.0);
                    if cm_on && cm_m < 255 { cov = cov * (cm_m as f64) / 255.0; }
                    let pos = es.fb_at + (y * pw + x) * 3;
                    let dr = es.fb[pos] as f64;
                    let dg = es.fb[pos + 1] as f64;
                    let db = es.fb[pos + 2] as f64;
                    es.fb[pos] = fast_trunc(dr + ((sr as f64) - dr) * cov + 0.5) as! u8;
                    es.fb[pos + 1] = fast_trunc(dg + ((sg as f64) - dg) * cov + 0.5) as! u8;
                    es.fb[pos + 2] = fast_trunc(db + ((sb as f64) - db) * cov + 0.5) as! u8;
                } else {
                    let col = (sr << 24) | (sg << 16) | (sb << 8) | 255;
                    blend(es, x, y, col, min(1.0, a / 255.0));
                }
            }
        }
    }
    if patch >= 0 {
        let stride = (ox1 - ox0) * 3;
        for row in oy0..oy1 {
            let from = (row * es.pw + ox0) * 3;
            es.raster_patches[patch..patch + stride].copy_from(es.fb[from..from + stride]);
            patch += stride;
        }
        es.raster_layers[retained].ready = true;
    }
}
fn sync_raster_layers(es: Es&) {
    if es.raster_ver == es.dom_ver { return; }
    es.raster_layers.clear();
    es.raster_rgba.clear();
    es.raster_tags.clear();
    es.raster_patches.clear();
    es.raster_ver = es.dom_ver;
}
fn release_raster(es: Es&) {
    es.scene_capture = -1;
    es.scene_rows.clear();
    es.frame_direct = false;
    es.frame_ready = false;
    es.frame_partial = false;
    es.frame_layers.clear(); es.frame_damage.clear();
    es.spans.clear(); es.span_images.clear(); es.span_ready = false;
    es.fb.clear(); es.fa.clear(); es.lay.clear(); es.la.clear();
    es.scan_row.clear(); es.scan_row_bg = -1;
    es.bg_stripe.clear(); es.bg_stripe_color = -1;
    es.alpha_op = -1.0;
    es.capture_peak = 0;
    es.png_bands.clear(); es.png_saved.clear();
    es.png_b64.clear(); es.png_b64_ok = false;
    es.tile_band_slot.clear(); es.tile_rows.clear(); es.tile_bits.clear();
    es.zin.clear(); es.zout.clear(); es.zhash.clear();
    es.fill_cache.clear(); es.fill_mask.clear(); es.fill_tags.clear();
    es.raster_ver = -1;
    es.cm_for = -1; es.cmask.clear();
    es.raster_layers.clear(); es.raster_rgba.clear(); es.raster_tags.clear(); es.raster_patches.clear(); es.tmp_tags.clear();
    es.dl.clear(); es.dl_ver = -1;
    let _trimmed = trim_memory();
}

// A partial capture retains only the original RGB buffer. Recompute the
// union of old and new ink, then replay intersecting groups in order.
// Restrict this path to a solid canvas and flat animated layers.
fn plain_canvas(es: Es&, b: i64) -> bool {
    let q = es.boxes[b];
    let st = q.st;
    if q.kind != BX_BLOCK || q.anon || q.node < 0 || lb_marker(es, q) >= 0 || lb_ruled(es, q) || lb_sl_n(es, q) > 0 ||
        lb_bt(es, q) != 0.0 || lb_bl(es, q) != 0.0 || lb_br(es, q) != 0.0 || lb_bb(es, q) != 0.0 ||
        (es.nodes[q.node].name != A_HTML && es.nodes[q.node].name != A_BODY) ||
        s_kw(es, st, X_OUTLINE_STYLE) != W_NONE || sv(es, st, X_BOX_SHADOW).k == CV_STR ||
        sv(es, st, X_BACKGROUND_IMAGE).k == CV_STR || sv(es, st, X_BORDER_IMAGE_SOURCE).k == CV_STR { return false; }
    return b == es.canvas_box || (s_color(es, st, X_BACKGROUND_COLOR) & 255) == 0;
}

// Paint Timing: what would the document show now? 0 nothing but the default
// background, 1 something, 3 contentful (text, a picture, a canvas, drawing).
// https://w3c.github.io/paint-timing/
fn shown_area(es: const Es&, b: i64, x: f64, y: f64, w: f64, h: f64) -> bool {
    // Some of it has to be in the area that can be scrolled to, and unclipped.
    if w <= 0.0 || h <= 0.0 || x + w <= 0.0 || y + h <= 0.0 { return false; }
    let c = es.boxes[b].clip;
    if c > 0 {
        let a = es.clips[c];
        if a.x1 <= a.x0 || a.y1 <= a.y0 || x >= a.x1 || y >= a.y1 || x + w <= a.x0 || y + h <= a.y0 { return false; }
    }
    var p = b;
    while p >= 0 {
        let st = es.boxes[p].st;
        if st >= 0 && s_num(es, st, X_OPACITY, 1.0) <= 0.0 { return false; }
        p = es.boxes[p].parent;
    }
    return true;
}
recursive fn background_kind(es: Es&, st: i64) -> i64 {
    if sv(es, st, X_BACKGROUND_IMAGE).k != CV_STR { return 0; }
    var found: i64 = 0;
    for k in list_len(es, st, X_BACKGROUND_IMAGE) {
        let mark = es.vt.len;
        let lo, hi = list_at(es, st, X_BACKGROUND_IMAGE, k);
        css_tokens(es, lo, hi);
        if es.vt.len == mark { continue; }
        let tok = es.vt[mark];
        es.vt.resize(mark);
        let pic = pic_of(es, tok, false, st, sv(es, st, X_BACKGROUND_IMAGE).source);
        if pic.k == 1 || pic.k == 2 { return 3; }
        if pic.k == 3 { found = 1; }
    }
    return found;
}
fn decorated(es: Es&, b: i64) -> bool {
    let q = es.boxes[b];
    return lb_bt(es, q) > 0.0 || lb_br(es, q) > 0.0 || lb_bb(es, q) > 0.0 || lb_bl(es, q) > 0.0 ||
        s_kw(es, q.st, X_OUTLINE_STYLE) != W_NONE || sv(es, q.st, X_BOX_SHADOW).k == CV_STR;
}
fn drawing_has_shape(es: Es&, root: i64) -> bool {
    let shapes = [atom(es, "path"), atom(es, "rect"), atom(es, "circle"), atom(es, "ellipse"), atom(es, "line"),
        atom(es, "polygon"), atom(es, "polyline"), atom(es, "text"), atom(es, "image"), atom(es, "use"), atom(es, "foreignObject")];
    var c = node_next(es, root, root);
    while c >= 0 {
        if es.nodes[c].kind == NK_ELEMENT { for name in shapes { if es.nodes[c].name == name { return true; } } }
        c = node_next(es, c, root);
    }
    return false;
}
recursive fn replaced_contentful(es: Es&, b: i64) -> bool {
    let q = es.boxes[b];
    let n = q.node;
    if content_is_image(es, q.st) { return content_picture(es, q.st).k != 0; }
    if n < 0 { return false; }
    if es.node_img.get(n) || es.node_svg.get(n) { return true; }
    if es.nodes[n].ns == 1 { return drawing_has_shape(es, n); }
    if q.ctl == CT_BUTTON || q.ctl == CT_SELECT || q.ctl == CT_FILE { return true; }
    if q.ctl != CT_TEXT && q.ctl != CT_AREA { return false; }
    let value = nd_value(es, n);
    if value >= 0 { if es.strs[value].len > 0 { return true; } }
    else if attr_has(es, n, atom(es, "value")) { return true; }
    return attr_has(es, n, atom(es, "placeholder"));
}
// Largest Contentful Paint: of a box, or a part of one, what is inside the
// viewport and unclipped.
fn painted_area(es: const Es&, b: i64, x: f64, y: f64, w: f64, h: f64) -> f64 {
    if !shown_area(es, b, x, y, w, h) { return 0.0; }
    var x0 = max(x, 0.0);
    var y0 = max(y, 0.0);
    var x1 = min(x + w, es.vw);
    var y1 = min(y + h, es.vh);
    let c = es.boxes[b].clip;
    if c > 0 {
        let a = es.clips[c];
        x0 = max(x0, a.x0);
        y0 = max(y0, a.y0);
        x1 = min(x1, a.x1);
        y1 = min(y1, a.y1);
    }
    return max(x1 - x0, 0.0) * max(y1 - y0, 0.0);
}
struct Painted { node: i64, area: f64, image: bool }
var painted_found: Painted[>..] = [];
fn add_painted(node: i64, area: f64, image: bool) {
    if area <= 0.0 { return; }
    for i in painted_found.len {
        if painted_found[i].node == node && painted_found[i].image == image {
            painted_found[i].area += area;
            return;
        }
    }
    painted_found.push(Painted { node: node, area: area, image: image });
}
// The text blocks and pictures that a rendering of the document shows. The
// text of an element is that of its lines, without the inline boxes' own.
recursive fn painted_content(es: Es&) {
    painted_found.resize(0);
    display_list(es);
    if es.root_box < 0 { return; }
    let canvas = canvas_source(es);
    for i in es.dl.len {
        let d = es.dl[i];
        if d.k == 2 {
            let f = visible_fragment(es, d.f);
            let q = es.boxes[f.box];
            if f.k == 2 || q.st < 0 || is_hidden(es, q.st) { continue; }
            if f.st >= 0 && s_num(es, f.st, X_OPACITY, 1.0) <= 0.0 { continue; }
            var ink = false;
            for j in f.s..f.s + f.n {
                let c = es.ltext[j] as i64;
                if c != 32 && c != 9 && c != 10 && c != 12 && c != 13 && !is_unseen(c) { ink = true; break; }
            }
            if !ink { continue; }
            let color = if f.st >= 0 { first_line_color(es, f.box, f.st) } else { s_color_own(es, q.st) };
            if (color & 255) == 0 && sv(es, q.st, X_TEXT_SHADOW).k != CV_STR { continue; }
            var p = f.box;
            while p >= 0 && (es.boxes[p].kind == BX_TEXT || es.boxes[p].kind == BX_INLINE || es.boxes[p].node < 0 || es.boxes[p].anon) {
                p = es.boxes[p].parent;
            }
            if p >= 0 { add_painted(es.boxes[p].node, painted_area(es, f.box, q.ax + f.x, q.ay + f.y, f.w, f.h), false); }
            continue;
        }
        if d.k != 1 { continue; }
        let q = es.boxes[d.box];
        if q.st < 0 || q.anon || q.hid || q.node < 0 || is_hidden(es, q.st) { continue; }
        let area = painted_area(es, d.box, q.ax, q.ay, q.w, q.h);
        if q.kind == BX_REPL && (es.node_img.get(q.node) || es.node_svg.get(q.node)) {
            let natural = image_size(es, d.box);
            add_painted(q.node, if natural.w > 0.0 { min(area, natural.w * natural.h) } else { area }, true);
        } else if d.box != canvas && d.box != es.root_box && background_kind(es, q.st) == 3 {
            add_painted(q.node, area, true);
        }
    }
}
recursive fn paint_status(es: Es&) -> i64 {
    display_list(es);
    if es.root_box < 0 { return 0; }
    var found: i64 = 0;
    let canvas = canvas_source(es);
    let under = es.boxes[canvas].st;
    if s_num(es, es.boxes[es.root_box].st, X_OPACITY, 1.0) > 0.0 {
        let col = s_color(es, under, X_BACKGROUND_COLOR);
        if (col & 255) > 0 && (col >> 8) != 0xffffff { found = 1; }
        found = max(found, background_kind(es, under));
    }
    for i in es.dl.len {
        if found == 3 { break; }
        let d = es.dl[i];
        if d.k == 2 {
            let f = visible_fragment(es, d.f);
            let q = es.boxes[f.box];
            if q.st < 0 || is_hidden(es, q.st) { continue; }
            if f.st >= 0 && s_num(es, f.st, X_OPACITY, 1.0) <= 0.0 { continue; }
            if !shown_area(es, f.box, q.ax + f.x, q.ay + f.y, f.w, f.h) { continue; }
            if f.k == 2 {
                if f.st >= 0 { if (s_color(es, f.st, X_BACKGROUND_COLOR) & 255) > 0 { found = max(found, 1); } }
                else if (s_color(es, q.st, X_BACKGROUND_COLOR) & 255) > 0 || decorated(es, f.box) { found = max(found, 1); }
                if f.st < 0 { found = max(found, background_kind(es, q.st)); }
                continue;
            }
            var ink = false;
            for j in f.s..f.s + f.n {
                let c = es.ltext[j] as i64;
                if c != 32 && c != 9 && c != 10 && c != 12 && c != 13 && !is_unseen(c) { ink = true; break; }
            }
            if !ink { continue; }
            let color = if f.st >= 0 { first_line_color(es, f.box, f.st) } else { s_color_own(es, q.st) };
            if (color & 255) > 0 || sv(es, q.st, X_TEXT_SHADOW).k == CV_STR { found = 3; }
            continue;
        }
        if d.k != 1 && d.k != DL_OUTLINE { continue; }
        let q = es.boxes[d.box];
        if q.st < 0 || q.anon || q.hid || is_hidden(es, q.st) { continue; }
        if !shown_area(es, d.box, q.ax, q.ay, q.w, q.h) { continue; }
        if d.k == DL_OUTLINE { found = max(found, 1); continue; }
        if q.ctl == CT_GENERATED || (q.ctl == CT_MARK && q.kind == BX_REPL) { found = 3; continue; }
        if d.box != canvas && d.box != es.root_box {
            if (s_color(es, q.st, X_BACKGROUND_COLOR) & 255) > 0 { found = max(found, 1); }
            found = max(found, background_kind(es, q.st));
        }
        if decorated(es, d.box) || lb_marker(es, q) >= 0 { found = max(found, 1); }
        if q.kind == BX_REPL {
            // Controls that the engine draws itself.
            if q.ctl == CT_CHECK || q.ctl == CT_RADIO || q.ctl == CT_RANGE || q.ctl == CT_PROGRESS || q.ctl == CT_COLOR { found = max(found, 1); }
            if replaced_contentful(es, d.box) { found = 3; }
        }
    }
    return found;
}

fn ink_overlap(a: InkRect, b: InkRect) -> bool {
    return a.x < b.end && b.x < a.end && a.y < b.bottom && b.y < a.bottom;
}
// Join overlapping rectangles, including any newly covered in the process.
// The list is bounded by the number of layers. For dense motion fall back
// to one full paint instead of repeatedly visiting the display list.
fn frame_invalidate(es: Es&, box: InkRect) {
    if box.x >= box.end || box.y >= box.bottom || es.frame_damage.len > 16 { return; }
    var r = box;
    var i: i64 = 0;
    while i < es.frame_damage.len {
        let q = es.frame_damage[i];
        if !ink_overlap(q, r) { i += 1; continue; }
        r.x = min(q.x, r.x); r.y = min(q.y, r.y);
        r.end = max(q.end, r.end); r.bottom = max(q.bottom, r.bottom);
        es.frame_damage[i] = es.frame_damage[es.frame_damage.len - 1];
        es.frame_damage.resize(es.frame_damage.len - 1);
        i = 0;
    }
    es.frame_damage.push(r);
}
fn rows_changed(es: Es&, start: i64, end: i64) -> bool {
    for k in es.frame_damage.len {
        let r = es.frame_damage[k];
        if start < r.bottom && end > r.y { return true; }
    }
    return false;
}
fn clip_ink(es: const Es&, c: i64, r: InkRect) -> InkRect {
    if c <= 0 { return r; }
    let cl = es.clips[c];
    let cx0 = max(0, (floor(dev_x(es, cl.x0)) as! i64) - 1);
    let cy0 = max(0, (floor(dev_y(es, cl.y0)) as! i64) - 1);
    let cx1 = min(es.pw, (ceil_f(dev_x(es, cl.x1)) as! i64) + 1);
    let cy1 = min(es.ph, (ceil_f(dev_y(es, cl.y1)) as! i64) + 1);
    return InkRect { x: max(r.x, cx0), y: max(r.y, cy0), end: min(r.end, cx1), bottom: min(r.bottom, cy1) };
}
// A clip may retain its owner and top left corner while either far
// edge moves. A transformed layer also uses the last two matrix entries.
fn frame_clip_bounds(es: const Es&, clip_id: i64) -> f64[4] {
    if clip_id <= 0 { return [0.0; 4]; }
    let area = es.clips[clip_id];
    return [area.x0, area.y0, area.x1, area.y1];
}
fn capture_regions(es: Es&, bg: i64) -> bool {
    es.frame_partial = false;
    if !es.frame_direct || es.dl.len < 2 || es.dl.len > 4096 || es.print ||
        es.pw * es.ph > 1398101 || es.sel_lo.len > 0 ||
        (es.canvas_box >= 0 && sv(es, es.boxes[es.canvas_box].st, X_BACKGROUND_IMAGE).k == CV_STR) { return false; }
    let key: f64[6] = [es.p_x, es.p_y, es.p_s, es.pw as f64, es.ph as f64, bg as f64];
    var same = es.frame_allow && es.frame_ready && es.raster_ver == es.dom_ver && es.frame_key == key && es.fb.len == es.pw * es.ph * 3;
    es.frame_key = key;
    es.frame_damage.clear();
    var i: i64 = 0;
    var count: i64 = 0;
    var has_layer = false;
    while i < es.dl.len {
        let d = es.dl[i];
        if d.k == 1 && (plain_canvas(es, d.box) || es.boxes[d.box].anon || es.boxes[d.box].hid) { i += 1; continue; }
        if (d.k != 1 && d.k != 3 && d.k != 4) || count >= 256 { return false; }
        let b = d.box;
        let q = es.boxes[b];
        if q.st < 0 { return false; }
        var sig: f64[15] = [0.0; 15];
        var revision: i64 = -1;
        var x = 0.0; var y = 0.0; var x1 = 0.0; var y1 = 0.0;
        var ti: i64 = -1;
        var clip_id: i64 = 0;
        var bd_spread = false;
        let bmode: i8 = blend_mode(es, s_kw(es, q.st, X_MIX_BLEND_MODE)) as! i8;
        var next_i = d.f as i64;
        var dl_len: i32 = (next_i - i) as i32;
        var motion_rev: i64 = -2;
        var img_id: i32 = -2;
        var rslot: i32 = -1;
        let can_fast = same && count < es.frame_layers.len &&
            es.frame_layers[count].node == q.node && es.frame_layers[count].kind == d.k;
        if d.k == 1 {
            dl_len = 1;
            if can_fast && es.frame_layers[count].dl_len == 1 &&
               q.ax == es.frame_layers[count].key[7] && q.ay == es.frame_layers[count].key[8] &&
               q.w == es.frame_layers[count].key[9] && q.h == es.frame_layers[count].key[10] &&
               !es.css_over.contains(q.node) {
                let old = es.frame_layers[count];
                clip_id = q.clip;
                let clip_box: i32 = if clip_id > 0 { es.clips[clip_id].box as i32 } else { -1 };
                let clip_rbox: i32 = if clip_id > 0 && es.clips[clip_id].r >= 0 { es.clips[es.clips[clip_id].r].box as i32 } else { -1 };
                if old.clip_box == clip_box && old.clip_rbox == clip_rbox && old.clip_bounds == frame_clip_bounds(es, clip_id) {
                    es.frame_layers[count].item = i;
                    count += 1;
                    i += 1;
                    continue;
                }
            }
            if q.node < 0 || es.nodes[q.node].box != b || es.css_over.contains(q.node) ||
               lb_marker(es, q) >= 0 || lb_ruled(es, q) || lb_sl_n(es, q) > 0 ||
               q.kind == BX_REPL || native_look(es, b) || legend_of(es, b) >= 0 { return false; }
            let edge = if sv(es, q.st, X_BOX_SHADOW).k == CV_STR || sv(es, q.st, X_OUTLINE_STYLE).s != W_NONE { 150.0 } else { 4.0 };
            x = q.ax - edge; y = q.ay - edge; x1 = q.ax + q.w + edge; y1 = q.ay + q.h + edge;
            if x1 <= x || y1 <= y { i += 1; continue; }
            revision = 0;
            clip_id = q.clip;
            sig = [1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, q.ax, q.ay, q.w, q.h, x, y, x1, y1];
            next_i = i + 1;
        } else if d.k == 3 {
            has_layer = true;
            ti = lb_tf(es, q);
            if ti < 0 { return false; }
            let t = es.tforms[ti];
            if t.parent >= 0 || t.g != 0.0 || t.h != 0.0 || t.w != 1.0 ||
                (t.b == 0.0 && t.c == 0.0 && t.a > 1.0 && t.a == t.d) { return false; }
            var fast_ok = false;
            if can_fast {
                let old = es.frame_layers[count];
                if old.dl_len == dl_len && old.img_id >= -1 && old.motion_rev >= -1 &&
                   q.ax == old.key[7] && q.ay == old.key[8] && q.w == old.key[9] && q.h == old.key[10] {
                    let cur_mrev = if es.raster_motion.contains(q.node) { dict_or(es.raster_motion, q.node, -1) } else { -1 };
                    if cur_mrev == old.motion_rev && (old.img_id < 0 || (old.img_id as i64) < es.imgs.len) {
                        fast_ok = true;
                        motion_rev = cur_mrev;
                        img_id = old.img_id;
                        rslot = old.raster_slot;
                        revision = if cur_mrev >= 0 { cur_mrev } else { 0 };
                        if img_id >= 0 {
                            let m = es.imgs[img_id as i64];
                            revision = max(revision, max(m.written, m.serial));
                        }
                        let opacity = s_num(es, q.st, X_OPACITY, 1.0);
                        clip_id = t.clip;
                        x = old.key[11]; y = old.key[12]; x1 = old.key[13]; y1 = old.key[14];
                        let clip_box: i32 = if clip_id > 0 { es.clips[clip_id].box as i32 } else { -1 };
                        let clip_rbox: i32 = if clip_id > 0 && es.clips[clip_id].r >= 0 { es.clips[es.clips[clip_id].r].box as i32 } else { -1 };
                        if old.clip_box == clip_box && old.clip_rbox == clip_rbox &&
                           old.revision == revision && old.blend_mode == bmode && opacity == old.key[6] &&
                           old.clip_bounds == frame_clip_bounds(es, clip_id) && t.a == old.key[0] && t.b == old.key[1] && t.c == old.key[2] &&
                           t.d == old.key[3] && t.e == old.key[4] && t.f == old.key[5] {
                            es.frame_layers[count].item = i;
                            count += 1;
                            i = next_i;
                            continue;
                        }
                        sig = [t.a,t.b,t.c,t.d,t.e,t.f,opacity,q.ax,q.ay,q.w,q.h,x,y,x1,y1];
                    }
                }
            }
            if !fast_ok {
                if !local_group_effects(es, q.st) { return false; }
                var lo = i + 1;
                if lo < next_i && es.dl[lo].k == 4 && es.dl[lo].box == b && es.dl[lo].f == d.f {
                    if !inner_effects(es, q.st) { lo += 1; }
                }
                revision, img_id = raster_revision_info(es, b, lo, d.f, true);
                if revision < 0 { return false; }
                motion_rev = if es.raster_motion.contains(q.node) { dict_or(es.raster_motion, q.node, -1) } else { -1 };
                let opacity = s_num(es, q.st, X_OPACITY, 1.0);
                x, y, x1, y1 = items_bounds(es, i + 1, d.f, ti);
                if x1 <= x || y1 <= y { return false; }
                clip_id = t.clip;
                sig = [t.a,t.b,t.c,t.d,t.e,t.f,opacity,q.ax,q.ay,q.w,q.h,x,y,x1,y1];
            }
        } else {
            has_layer = true;
            var fast_ok = false;
            if can_fast {
                let old = es.frame_layers[count];
                if old.dl_len == dl_len && old.img_id >= -1 && old.motion_rev >= -1 && lb_tf(es, q) < 0 &&
                   q.ax == old.key[7] && q.ay == old.key[8] && q.w == old.key[9] && q.h == old.key[10] {
                    let cur_mrev = if es.raster_motion.contains(q.node) { dict_or(es.raster_motion, q.node, -1) } else { -1 };
                    if cur_mrev == old.motion_rev && (old.img_id < 0 || (old.img_id as i64) < es.imgs.len) {
                        fast_ok = true;
                        motion_rev = cur_mrev;
                        img_id = old.img_id;
                        bd_spread = old.bd_spread;
                        revision = if cur_mrev >= 0 { cur_mrev } else { 0 };
                        if img_id >= 0 {
                            let m = es.imgs[img_id as i64];
                            revision = max(revision, max(m.written, m.serial));
                        }
                        let opacity = s_num(es, q.st, X_OPACITY, 1.0);
                        clip_id = q.clip;
                        x = old.key[11]; y = old.key[12]; x1 = old.key[13]; y1 = old.key[14];
                        let clip_box: i32 = if clip_id > 0 { es.clips[clip_id].box as i32 } else { -1 };
                        let clip_rbox: i32 = if clip_id > 0 && es.clips[clip_id].r >= 0 { es.clips[es.clips[clip_id].r].box as i32 } else { -1 };
                        if old.clip_box == clip_box && old.clip_rbox == clip_rbox &&
                           old.revision == revision && old.blend_mode == bmode && opacity == old.key[6] &&
                           old.clip_bounds == frame_clip_bounds(es, clip_id) {
                            es.frame_layers[count].item = i;
                            count += 1;
                            i = next_i;
                            continue;
                        }
                        sig = [1.0,0.0,0.0,1.0,0.0,0.0,opacity,q.ax,q.ay,q.w,q.h,x,y,x1,y1];
                    }
                }
            }
            if !fast_ok {
                if lb_tf(es, q) >= 0 || filter_has_url(es, q.st, X_FILTER) ||
                   filter_has_url(es, q.st, X_BACKDROP_FILTER) ||
                   !local_clip_path(es, q.st) || !local_mask(es, q.st) { return false; }
                revision, img_id = raster_revision_info(es, b, i + 1, d.f, true);
                if revision < 0 { return false; }
                motion_rev = if es.raster_motion.contains(q.node) { dict_or(es.raster_motion, q.node, -1) } else { -1 };
                let opacity = s_num(es, q.st, X_OPACITY, 1.0);
                x, y, x1, y1 = items_bounds(es, i + 1, d.f, -1);
                if filter_spreads(es, q.st) {
                    let reach = filter_reach(es, q.st, X_FILTER);
                    x -= reach; y -= reach; x1 += reach; y1 += reach;
                }
                if sv(es, q.st, X_BACKDROP_FILTER).k == CV_STR {
                    let area = own_rect(es, b);
                    x = min(x, area.x - 1.0); y = min(y, area.y - 1.0);
                    x1 = max(x1, area.x + area.w + 1.0); y1 = max(y1, area.y + area.h + 1.0);
                    bd_spread = filter_has_spread(es, q.st, X_BACKDROP_FILTER);
                }
                if x1 <= x || y1 <= y { return false; }
                clip_id = q.clip;
                sig = [1.0,0.0,0.0,1.0,0.0,0.0,opacity,q.ax,q.ay,q.w,q.h,x,y,x1,y1];
            }
        }
        let clip_box: i32 = if clip_id > 0 { es.clips[clip_id].box as i32 } else { -1 };
        let clip_rbox: i32 = if clip_id > 0 && es.clips[clip_id].r >= 0 { es.clips[es.clips[clip_id].r].box as i32 } else { -1 };
        if count == es.frame_layers.len {
            same = false;
            es.frame_layers.push(FrameLayer {});
        }
        let old = es.frame_layers[count];
        if !same || old.node != q.node || old.kind != d.k || old.clip_box != clip_box || old.clip_rbox != clip_rbox || old.clip_bounds != frame_clip_bounds(es, clip_id) ||
           old.bd_spread != bd_spread || old.blend_mode != bmode || old.key != sig || old.revision != revision {
            var rx0 = x; var ry0 = y; var rx1 = x1; var ry1 = y1;
            if ti >= 0 {
                let r = tf_bounds(es, ti, floor(x), floor(y), ceil_f(x1) - floor(x), ceil_f(y1) - floor(y));
                rx0 = r.x; ry0 = r.y; rx1 = r.x + r.w; ry1 = r.y + r.h;
            }
            var ink = InkRect {
                x: max(0, (floor(dev_x(es, rx0)) as! i64) - 1),
                y: max(0, (floor(dev_y(es, ry0)) as! i64) - 1),
                end: min(es.pw, (ceil_f(dev_x(es, rx1)) as! i64) + 1),
                bottom: min(es.ph, (ceil_f(dev_y(es, ry1)) as! i64) + 1),
            };
            ink = clip_ink(es, clip_id, ink);
            var tight = ink;
            if ti >= 0 && same && ink.x > 0 && ink.y > 0 && ink.end < es.pw && ink.bottom < es.ph {
                let t = es.tforms[ti];
                let fx0 = floor(x); let fy0 = floor(y);
                let fx1 = ceil_f(x1); let fy1 = ceil_f(y1);
                let big = max(sqrt(t.a * t.a + t.b * t.b), sqrt(t.c * t.c + t.d * t.d));
                var k = es.p_s * max(1.0, min(4.0, big));
                let room = (fx1 - fx0) * (fy1 - fy0) * k * k;
                if room > 40000000.0 { k = k * sqrt(40000000.0 / room); }
                let gw = ceil_f((fx1 - fx0) * k) as! i64;
                let gh = ceil_f((fy1 - fy0) * k) as! i64;
                var found: i64 = -1;
                if rslot >= 0 && (rslot as i64) < es.raster_layers.len &&
                   es.raster_layers[rslot as i64].node == q.node && es.raster_layers[rslot as i64].kind == 0 {
                    found = rslot as i64;
                } else {
                    for ri in es.raster_layers.len {
                        if es.raster_layers[ri].node == q.node && es.raster_layers[ri].kind == 0 {
                            found = ri;
                            rslot = ri as i32;
                            break;
                        }
                    }
                }
                if found >= 0 {
                    let rl = es.raster_layers[found];
                    if rl.revision == revision && rl.x == fx0 && rl.y == fy0 && rl.scale == k && rl.w == gw && rl.h == gh && rl.ink[2] > rl.ink[0] {
                        let tx = fx0 + ((rl.ink[0] as f64) - 0.501) / k;
                        let ty = fy0 + ((rl.ink[1] as f64) - 0.501) / k;
                        let tw = (((rl.ink[2] - rl.ink[0]) as f64) + 1.002) / k;
                        let th = (((rl.ink[3] - rl.ink[1]) as f64) + 1.002) / k;
                        let tr = tf_bounds(es, ti, tx, ty, tw, th);
                        tight = InkRect {
                            x: max(ink.x, floor(dev_x(es, tr.x)) as! i64),
                            y: max(ink.y, floor(dev_y(es, tr.y)) as! i64),
                            end: min(ink.end, ceil_f(dev_x(es, tr.x + tr.w)) as! i64),
                            bottom: min(ink.bottom, ceil_f(dev_y(es, tr.y + tr.h)) as! i64),
                        };
                    }
                }
            }
            if same {
                // A sole, axis-aligned canvas whose transform and style
                // stayed fixed needs only the changed image rows. Require
                // the previously presented revision to be its immediate
                // predecessor; multiple edits and backing-store changes
                // keep the existing full bounds. Expand for both image
                // sampling and the subsequent layer projection.
                var used_rows = false;
                if ti >= 0 && q.kind == BX_REPL && q.node >= 0 && es.nodes[q.node].name == A_CANVAS
                && next_i == i + 2 && es.dl[i+1].k == 1 && es.dl[i+1].box == b
                && img_id >= 0 && old.img_id == img_id && old.motion_rev == motion_rev
                && old.node == q.node && old.kind == d.k && old.key == sig && old.dl_len == dl_len
                && old.clip_box == clip_box && old.clip_rbox == clip_rbox && old.clip_bounds == frame_clip_bounds(es, clip_id)
                && old.blend_mode == bmode && !inner_effects(es, q.st) && hedge(es, b) == 0.0 && vedge(es, b) == 0.0 {
                    let t = es.tforms[ti];
                    let image = es.imgs[img_id as i64];
                    if t.b == 0.0 && t.c == 0.0 && t.a >= 0.5 && t.a <= 1.0 && t.d >= 0.5 && t.d <= 1.0
                    && es.p_s >= 0.5 && image.w >= 1 && image.h >= 1 && q.w > 0.0 && q.h > 0.0
                    && old.revision > 0 && old.revision == image.previous_write && image.serial <= old.revision
                    && revision == image.written && revision > old.revision && image.write_y1 > image.write_y0 {
                        let area = object_area(es, q.st, q.w, q.h, image.w as f64, image.h as f64, true);
                        let scale = q.h / (image.h as f64);
                        if scale >= 0.5 && scale <= 2.0 && area.x == 0.0 && area.y == 0.0 && area.w == q.w && area.h == q.h {
                            let top = q.ay + (max(0, image.write_y0 - 3) as f64) * scale;
                            let bottom = q.ay + (min(image.h, image.write_y1 + 3) as f64) * scale;
                            let rows = tf_bounds(es, ti, q.ax, top, q.w, bottom - top);
                            let dirty = InkRect {
                                x: min(old.tight.x, tight.x),
                                y: max(min(old.tight.y, tight.y), (floor(dev_y(es, rows.y)) as! i64) - 2),
                                end: max(old.tight.end, tight.end),
                                bottom: min(max(old.tight.bottom, tight.bottom), (ceil_f(dev_y(es, rows.y + rows.h)) as! i64) + 2),
                            };
                            frame_invalidate(es, dirty);
                            used_rows = true;
                        }
                    }
                }
                if !used_rows { frame_invalidate(es, old.tight); frame_invalidate(es, tight); }
            }
            es.frame_layers[count] = FrameLayer { revision: revision, node: q.node, key: sig, ink: ink, tight: tight, item: i, kind: d.k, clip_box: clip_box, clip_rbox: clip_rbox, clip_bounds: frame_clip_bounds(es, clip_id), bd_spread: bd_spread, dl_len: dl_len, motion_rev: motion_rev, img_id: img_id, raster_slot: rslot, blend_mode: bmode };
        }
        es.frame_layers[count].item = i;
        count += 1;
        i = next_i;
    }
    if count == 0 || !has_layer { return false; }
    if es.frame_layers.len != count { same = false; es.frame_layers.resize(count); }
    // A spreading backdrop-filter (blur / drop-shadow) reads neighbours across
    // its entire backdrop box. Expand any intersecting damage to cover the full
    // box so the filter sees exact, unbroken pixels.
    if same && es.frame_damage.len > 0 && es.frame_damage.len <= 16 {
        // Long chains of intersecting backdrops can be cheaper to redraw
        // once. Fall back before propagating damage indefinitely.
        var passes: i64 = 0;
        var grown = true;
        while grown && es.frame_damage.len <= 16 {
            if passes >= 16 { same = false; break; }
            passes += 1;
            grown = false;
            for k in es.frame_layers.len {
                let fl = es.frame_layers[k];
                if !fl.bd_spread || fl.tight.end <= fl.tight.x || fl.tight.bottom <= fl.tight.y { continue; }
                var hit = false;
                var covered = false;
                for j in es.frame_damage.len {
                    let r = es.frame_damage[j];
                    if ink_overlap(r, fl.tight) {
                        hit = true;
                        if r.x <= fl.tight.x && r.y <= fl.tight.y && r.end >= fl.tight.end && r.bottom >= fl.tight.bottom {
                            covered = true;
                        }
                    }
                }
                if hit && !covered {
                    frame_invalidate(es, fl.tight);
                    grown = true;
                }
            }
        }
    }
    if same && es.frame_damage.len <= 16 {
        var area: i64 = 0;
        for k in es.frame_damage.len {
            let r = es.frame_damage[k];
            area += (r.end - r.x) * (r.bottom - r.y);
        }
        es.frame_partial = area < es.ph * es.pw * 3 / 4;
    }
    if es.frame_allow { sync_raster_layers(es); }
    return true;
}

// Record clipped, opaque rectangles and runs of glyph coverage in paint
// order. Glyph images live in an append-only pool. Their offsets distinguish
// even different subpixel phases of the same character.
fn span_add(es: Es&, ink: InkRect, color: i64, mask: i64, step: i64) {
    span_record(es, PaintSpan { ink: ink, color: color, mask: mask, step: step }, false);
}
fn same_span(a: PaintSpan, b: PaintSpan) -> bool {
    return a.image == b.image && a.color == b.color && a.mask == b.mask && a.step == b.step &&
        a.ink.x == b.ink.x && a.ink.y == b.ink.y && a.ink.end == b.ink.end && a.ink.bottom == b.ink.bottom;
}
// A span repaint always encodes entire rows. Glyphs with disjoint ink on
// the same text line therefore only need one vertical damage interval.
fn span_dirty(es: Es&, ink: InkRect) {
    if ink.y >= ink.bottom { return; }
    // Keep the normal full-row damage and cache rules. A negotiated
    // stationary capture additionally needs the union of old and new ink.
    if es.scene_ink.x >= 0 {
        es.scene_ink.x = min(es.scene_ink.x, ink.x);
        es.scene_ink.y = min(es.scene_ink.y, ink.y);
        es.scene_ink.end = max(es.scene_ink.end, ink.end);
        es.scene_ink.bottom = max(es.scene_ink.bottom, ink.bottom);
    }
    frame_invalidate(es, InkRect { x: 0, end: es.pw, y: ink.y, bottom: ink.bottom });
}
fn span_record(es: Es&, op: PaintSpan, changed: bool) {
    let ink = op.ink;
    if ink.x >= ink.end || ink.y >= ink.bottom { return; }
    let i = es.span_count;
    if i >= 8192 { es.span_failed = true; return; }
    es.span_count += 1;
    if !es.frame_partial {
        if i == es.spans.len { es.spans.push(op); }
        else { es.spans[i] = op; }
        return;
    }
    // A replaced image may use the same slot and rectangle.
    if changed { span_dirty(es, ink); }
    if es.span_change < 0 {
        if i < es.spans.len && same_span(es.spans[i], op) { return; }
        es.span_change = i;
    }
    es.spans.push(op);
}
// From the first change onward, the new paint operations follow the old
// ones in the same buffer. Compare from the end too, so adding a letter
// cannot invalidate every line that follows it.
fn span_finish(es: Es&) {
    let n = es.span_count;
    let first = es.span_change;
    if first < 0 {
        for i in n..es.spans.len { span_dirty(es, es.spans[i].ink); }
        return;
    }
    let at = es.spans.len - (n - first);
    var old = at - first;
    var now = n - first;
    while old > 0 && now > 0 && same_span(es.spans[first + old - 1], es.spans[at + now - 1]) {
        old -= 1;
        now -= 1;
    }
    for i in max(old, now) {
        if i < old && i < now && same_span(es.spans[first + i], es.spans[at + i]) { continue; }
        if i < old { span_dirty(es, es.spans[first + i].ink); }
        if i < now { span_dirty(es, es.spans[at + i].ink); }
    }
    es.spans[first..n].copy_from(es.spans[at..]);
}
// The owner can write the same canvas between any two captures. Index
// reuse and resizes get a new image serial. In-place changes carry the
// union of written rows until every placement has checked it.
fn span_image(es: Es&, ink: InkRect, src: i64, x: f64, y: f64, kx: f64, ky: f64) {
    if ink.x >= ink.end || ink.y >= ink.bottom { return; }
    let m = es.imgs[src];
    let i = es.span_image_count;
    let item = SpanImage { src: src, serial: m.serial, x: x, y: y, kx: kx, ky: ky };
    var changed = true;
    if i == es.span_images.len { es.span_images.push(item); }
    else {
        let old = es.span_images[i];
        changed = old.serial != m.serial || old.x != x || old.y != y || old.kx != kx || old.ky != ky;
        es.span_images[i] = item;
    }
    es.span_image_count += 1;
    if es.frame_partial && !changed && m.dirty_end > m.dirty_start {
        // Cover neighbouring samples during interpolation and rounding
        // at the edges of a downscaled source pixel.
        var dirty = ink;
        dirty.y = max(ink.y, (floor(y + ((m.dirty_start-1) as f64) / ky) as! i64) - 1);
        dirty.bottom = min(ink.bottom, (ceil_f(y + ((m.dirty_end+1) as f64) / ky) as! i64) + 1);
        span_dirty(es, dirty);
    }
    span_record(es, PaintSpan { ink: ink, image: i }, changed);
}
fn span_pixels(es: Es&, image: i64, left: i64, right: i64, y0: i64, y1: i64, at: i64, stride: i64) {
    let v = es.span_images[image];
    let m = es.imgs[v.src];
    let w = right - left;
    if v.kx == 1.0 && v.ky == 1.0 && v.x == floor(v.x) && v.y == floor(v.y) {
        let ox = left - (v.x as! i64);
        let oy = y0 - (v.y as! i64);
        let h = y1 - y0;
        if ox >= 0 && ox + w <= m.w && oy >= 0 && oy + h <= m.h {
            for dy in h {
                let s_off = m.at + ((oy + dy) * m.w + ox) * 4;
                let d_off = at + dy * stride;
                let src = es.ipix[s_off..s_off + w * 4];
                let dst = es.zin[d_off..d_off + w * 3];
                var x: i64 = 0;
                while x < w {
                    if x + 8 <= w {
                        let q = src[x * 4..x * 4 + 32];
                        if (pixel_pair(q, 0) | pixel_pair(q, 8) | pixel_pair(q, 16) | pixel_pair(q, 24)) == 0 {
                            x += 8;
                            continue;
                        }
                    }
                    if x + 2 <= w {
                        let q = src[x * 4..x * 4 + 8];
                        if (pixel_pair(q, 0)) == 0 {
                            x += 2;
                            continue;
                        }
                    }
                    let sp = x * 4;
                    let a = src[sp + 3] as i64;
                    if a == 0 { x += 1; continue; }
                    let dp = x * 3;
                    if a == 255 {
                        dst[dp] = src[sp];
                        dst[dp + 1] = src[sp + 1];
                        dst[dp + 2] = src[sp + 2];
                    } else {
                        let ia = 255 - a;
                        let v0 = (src[sp] as i64) * a + (dst[dp] as i64) * ia + 128;
                        let v1 = (src[sp + 1] as i64) * a + (dst[dp + 1] as i64) * ia + 128;
                        let v2 = (src[sp + 2] as i64) * a + (dst[dp + 2] as i64) * ia + 128;
                        dst[dp] = ((v0 + (v0 >> 8)) >> 8) as! u8;
                        dst[dp + 1] = ((v1 + (v1 >> 8)) >> 8) as! u8;
                        dst[dp + 2] = ((v2 + (v2 >> 8)) >> 8) as! u8;
                    }
                    x += 1;
                }
            }
            return;
        }
    }
    for y in y0..y1 {
        let row = at + (y-y0) * stride;
        let dst = es.zin[row..row + w * 3];
        let sy = ((y as f64) - v.y) * v.ky;
        for x in left..right {
            let sx = ((x as f64) - v.x) * v.kx;
            let col, a = pixel_sample(es, m, sx, sy, v.kx, v.ky);
            if a <= 0.0 { continue; }
            let pos = (x-left) * 3;
            let f0 = ((col >> 24) & 255) as f64;
            let f1 = ((col >> 16) & 255) as f64;
            let f2 = ((col >> 8) & 255) as f64;
            let d0 = dst[pos] as f64;
            let d1 = dst[pos+1] as f64;
            let d2 = dst[pos+2] as f64;
            dst[pos] = (d0 + (f0 - d0) * a + 0.5) as! u8;
            dst[pos+1] = (d1 + (f1 - d1) * a + 0.5) as! u8;
            dst[pos+2] = (d2 + (f2 - d2) * a + 0.5) as! u8;
        }
    }
}
fn span_decor(es: Es&, b: i64, s: const Shape&, left_open: bool, right_open: bool, legend: i64) {
    let q = es.boxes[b];
    let st = q.st;
    if es.cm_on || sv(es, st, X_BOX_SHADOW).k == CV_STR || sv(es, st, X_BACKGROUND_IMAGE).k == CV_STR ||
        sv(es, st, X_BORDER_IMAGE_SOURCE).k == CV_STR || s_kw(es, st, X_OUTLINE_STYLE) != W_NONE {
        es.span_failed = true;
        return;
    }
    var dt = lb_bt(es, q) * es.p_s; var dr = lb_br(es, q) * es.p_s;
    var db = lb_bb(es, q) * es.p_s; var dl = lb_bl(es, q) * es.p_s;
    if dt > 0.0 { dt = max(1.0, floor(dt)); } if dr > 0.0 { dr = max(1.0, floor(dr)); }
    if db > 0.0 { db = max(1.0, floor(db)); } if dl > 0.0 { dl = max(1.0, floor(dl)); }
    if left_open { dl = 0.0; }
    if right_open { dr = 0.0; }
    let has_border = !q.bare && q.kind != BX_COL && (dt > 0.0 || dr > 0.0 || db > 0.0 || dl > 0.0);
    if has_border {
        if is_round(s) || legend >= 0 || native_look(es, b) ||
           s.x1 - s.x0 < dl + dr || s.y1 - s.y0 < dt + db {
            es.span_failed = true;
            return;
        }
        let ws: f64[4] = [dt, dr, db, dl];
        var cs: i64[4] = [0; 4];
        for j in 4 {
            if ws[j] <= 0.0 { continue; }
            if s_kw(es, st, X_BORDER_TOP_STYLE + j) != W_SOLID { es.span_failed = true; return; }
            let col = s_color(es, st, X_BORDER_TOP_COLOR + j);
            if (col & 255) != 255 { es.span_failed = true; return; }
            cs[j] = col;
        }
        // Adjacent non-zero sides of different colors require diagonal mitres.
        if (dt > 0.0 && dr > 0.0 && cs[0] != cs[1]) ||
           (dr > 0.0 && db > 0.0 && cs[1] != cs[2]) ||
           (db > 0.0 && dl > 0.0 && cs[2] != cs[3]) ||
           (dl > 0.0 && dt > 0.0 && cs[3] != cs[0]) {
            es.span_failed = true;
            return;
        }
    }
    if b != es.canvas_box {
        let color = s_color(es, st, X_BACKGROUND_COLOR);
        if (color & 255) != 0 {
            let how = named_box(es, st, X_BACKGROUND_CLIP, list_len(es, st, X_BACKGROUND_IMAGE) - 1);
            let c = shape_part(es, b, s, how);
            if how == 4 || (color & 255) != 255 || is_round(c) || cells_filled(es, b) >= 0 { es.span_failed = true; return; }
            span_add(es, InkRect { x: max(es.cx0, floor(c.x0) as! i64), y: max(es.cy0, floor(c.y0) as! i64),
                end: min(es.cx1, ceil_f(c.x1) as! i64), bottom: min(es.cy1, ceil_f(c.y1) as! i64) }, color, -1, 0);
        }
    }
    if has_border {
        let x0 = r0(s.x0); let y0 = r0(s.y0); let x1 = r0(s.x1); let y1 = r0(s.y1);
        if dt > 0.0 {
            let col = s_color(es, st, X_BORDER_TOP_COLOR);
            span_add(es, InkRect { x: max(es.cx0, floor(x0) as! i64), y: max(es.cy0, floor(y0) as! i64),
                end: min(es.cx1, ceil_f(x1) as! i64), bottom: min(es.cy1, ceil_f(r0(s.y0 + dt)) as! i64) }, col, -1, 0);
        }
        if dr > 0.0 {
            let col = s_color(es, st, X_BORDER_RIGHT_COLOR);
            span_add(es, InkRect { x: max(es.cx0, floor(r0(s.x1 - dr)) as! i64), y: max(es.cy0, floor(r0(s.y0 + dt)) as! i64),
                end: min(es.cx1, ceil_f(x1) as! i64), bottom: min(es.cy1, ceil_f(r0(s.y1 - db)) as! i64) }, col, -1, 0);
        }
        if db > 0.0 {
            let col = s_color(es, st, X_BORDER_BOTTOM_COLOR);
            span_add(es, InkRect { x: max(es.cx0, floor(x0) as! i64), y: max(es.cy0, floor(r0(s.y1 - db)) as! i64),
                end: min(es.cx1, ceil_f(x1) as! i64), bottom: min(es.cy1, ceil_f(y1) as! i64) }, col, -1, 0);
        }
        if dl > 0.0 {
            let col = s_color(es, st, X_BORDER_LEFT_COLOR);
            span_add(es, InkRect { x: max(es.cx0, floor(x0) as! i64), y: max(es.cy0, floor(r0(s.y0 + dt)) as! i64),
                end: min(es.cx1, ceil_f(r0(s.x0 + dl)) as! i64), bottom: min(es.cy1, ceil_f(r0(s.y1 - db)) as! i64) }, col, -1, 0);
        }
    }
}
// Reuse the display list's geometry, font selection and clipping. A failed
// recording has no pixels to undo. The regular painter handles that frame.
fn capture_spans(es: Es&, bg: i64, reuse: bool) -> bool {
    if !es.frame_allow || es.print || es.any_blend || es.sel_lo.len > 0 ||
        !png_band_size(es.pw, es.ph) ||
        (es.canvas_box >= 0 && sv(es, es.boxes[es.canvas_box].st, X_BACKGROUND_IMAGE).k == CV_STR) { return false; }
    es.frame_damage.clear();
    es.frame_partial = reuse;
    es.span_count = 0;
    es.span_change = -1;
    es.span_image_count = 0;
    es.span_failed = false;
    es.record_spans = true;
    let py = es.p_y;
    let ps = es.p_s;
    let ph_f = es.ph as f64;
    let ph_pad = ph_f + 100.0;
    var last_st_box: i64 = -1;
    for i in es.dl.len {
        let d = es.dl[i];
        if d.k != 1 && d.k != 2 && d.k != 5 { es.span_failed = true; break; }
        if d.k == 5 {
            let b = es.boxes[d.box];
            if b.st >= 0 && !is_hidden(es, b.st) {
                paint_item(es, d);
                if es.span_failed { break; }
            }
            continue;
        }
        if d.k == 1 {
            let b = es.boxes[d.box];
            if (b.kind == BX_REPL && (b.ctl == CT_MARK || b.node < 0 || !es.node_img.contains(b.node))) ||
                lb_marker(es, b) >= 0 || lb_ruled(es, b) || lb_sl_n(es, b) != 0 {
                es.span_failed = true;
                break;
            }
            if b.anon || b.hid || (b.ay - py) * ps > ph_pad || ((b.ay + b.h) - py) * ps < -100.0 {
                if b.st >= 0 { last_st_box = d.box; }
                continue;
            }
        } else {
            let f = es.frags[d.f];
            if f.k != 2 && f.n == 0 {
                if d.box >= 0 && es.boxes[d.box].st >= 0 { last_st_box = d.box; }
                continue;
            }
            let q = es.boxes[f.box];
            let fy = q.ay + f.y;
            if (fy - py) * ps > ph_f || ((fy + f.h) - py) * ps < 0.0 {
                if d.box >= 0 && es.boxes[d.box].st >= 0 { last_st_box = d.box; }
                continue;
            }
        }
        if last_st_box >= 0 && (d.box < 0 || es.boxes[d.box].st < 0) {
            let x = es.boxes[last_st_box];
            es.cx_st = x.st; es.cx_lh = x.st;
            es.cx_node = if x.node < 0 { es.styles[x.st].node } else { x.node };
        }
        last_st_box = -1;
        paint_item(es, d);
        if es.span_failed { break; }
    }
    es.record_spans = false;
    if es.span_failed { es.frame_partial = false; return false; }
    if reuse { span_finish(es); }
    es.spans.resize(es.span_count);
    es.span_images.resize(es.span_image_count);
    for image in es.span_images { es.imgs[image.src].dirty_end = 0; }
    es.span_bg = bg;
    es.span_width = es.pw;
    es.span_height = es.ph;
    es.fb.clear();
    if es.frame_damage.len > 16 { es.frame_partial = false; }
    return true;
}
fn span_rgb_row(dst: u8[:], color: i64, width: i64) {
    let r = ((color >> 24) & 255) as! u8;
    let g = ((color >> 16) & 255) as! u8;
    let b = ((color >> 8) & 255) as! u8;
    let size = width * 3;
    if r == g && g == b {
        var i: i64 = 0;
        while i + 16 <= size {
            let d = dst[i..i + 16];
            const for <J> in [0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15] { d[J] = r; }
            i += 16;
        }
        while i < size { dst[i] = r; i += 1; }
        return;
    }
    var i: i64 = 0;
    while i + 24 <= size {
        let d = dst[i..i + 24];
        const for <J> in [0, 3, 6, 9, 12, 15, 18, 21] { d[J] = r; d[J + 1] = g; d[J + 2] = b; }
        i += 24;
    }
    while i + 12 <= size {
        let d = dst[i..i + 12];
        const for <J> in [0, 3, 6, 9] { d[J] = r; d[J + 1] = g; d[J + 2] = b; }
        i += 12;
    }
    while i < size { dst[i] = r; dst[i + 1] = g; dst[i + 2] = b; i += 3; }
}
fn span_rgb(data: u8[>..]&, at: i64, color: i64, width: i64, stride: i64, rows: i64) {
    let size = width * 3;
    for i in rows {
        let row = at + i * stride;
        span_rgb_row(data[row..row + size], color, width);
    }
}
fn span_glyph_row(dst: u8[:], gcov: const u8[:], color: i64, w: i64) {
    let cr = (color >> 24) & 255;
    let cg = (color >> 16) & 255;
    let cb = (color >> 8) & 255;
    for x in w {
        let cov = gcov[x] as i64;
        if cov == 0 { continue; }
        let pos = x * 3;
        let icov = 255 - cov;
        let v0 = cr * cov + (dst[pos] as i64) * icov + 128;
        let v1 = cg * cov + (dst[pos + 1] as i64) * icov + 128;
        let v2 = cb * cov + (dst[pos + 2] as i64) * icov + 128;
        dst[pos] = ((v0 + (v0 >> 8)) >> 8) as! u8;
        dst[pos + 1] = ((v1 + (v1 >> 8)) >> 8) as! u8;
        dst[pos + 2] = ((v2 + (v2 >> 8)) >> 8) as! u8;
    }
}
fn span_rows(es: Es&, start: i64, end: i64, stride: i64) {
    for y in start..end { es.zin.append(es.scan_row[..]); }
    for i in es.spans.len {
        let op = es.spans[i];
        let r = op.ink;
        let y0 = max(start, r.y);
        let y1 = min(end, r.bottom);
        if y1 <= y0 { continue; }
        let at = (y0-start) * stride + 1 + r.x * 3;
        let w = r.end - r.x;
        if op.image >= 0 {
            span_pixels(es, op.image, r.x, r.end, y0, y1, at, stride);
            continue;
        }
        if op.mask < 0 {
            span_rgb(es.zin, at, op.color, w, stride, y1-y0);
            continue;
        }
        for y in y0..y1 {
            let row = at + (y-y0) * stride;
            let source = op.mask + (y-r.y) * op.step;
            span_glyph_row(es.zin[row..row + w * 3], es.gcov[source..source + w], op.color, w);
        }
    }
}

// How far a fragment's ink may leave its box and still paint in a strip.
// paint_single_item drops text 32 pixels outside its clip.
let BAND_REACH = 31.0;
inline fn bh_mix(h: u64, v: u64) -> u64 {
    return (h ^ v) * 0x100000001b3;
}
inline fn bh_f64(h: u64, x: f64) -> u64 {
    return bh_mix(h, ((x * 256.0) as! i64) as! u64);
}
fn band_shadow_bounds(es: Es&, st: i64, ay0: f64, ay1: f64) -> f64, f64, bool {
    let v = sv(es, st, X_BOX_SHADOW);
    if v.k != CV_STR { return ay0, ay1, true; }
    let mark = es.vt.len;
    let q = es.strs[v.s];
    css_tokens(es, q.start, q.start + q.len);
    let end = es.vt.len;
    var lo = ay0;
    var hi = ay1;
    var ok = true;
    var i = mark;
    while i < end {
        var l1 = 0.0; var l2 = 0.0; var l3 = 0.0;
        var k: i64 = 0;
        var inset = false;
        while i < end && !(es.vt[i].t == VT_CHAR && es.vt[i].s == ',') {
            let t = es.vt[i];
            if t.t == VT_DIM || t.t == VT_NUM || (t.t == VT_FUNC && css_is_math(es, t.s)) {
                let d = css_calc_tok(es, t, fs_for(es, st), 0.0);
                if k == 1 { l1 = d; } else if k == 2 { l2 = d; } else if k == 3 { l3 = d; }
                k += 1;
            } else if t.t == VT_IDENT && str_eq_ascii(es, t.s, "inset") {
                inset = true;
            }
            i += 1;
        }
        if !inset {
            if l2 > 64.0 || l3 > 64.0 || abs_f(l1) > 64.0 { ok = false; break; }
            let reach = max(0.0, l2) * 1.5 + max(0.0, l3) + 2.0;
            lo = min(lo, ay0 + l1 - reach);
            hi = max(hi, ay1 + l1 + reach);
        }
        if i < end { i += 1; }
    }
    es.vt.resize(mark);
    return lo, hi, ok;
}
fn band_hash_cval(es: const Es&, h_in: u64, v: CVal) -> u64 {
    var h = bh_mix(h_in, v.k as! u64);
    h = bh_f64(h, v.a);
    h = bh_f64(h, v.b);
    if v.k == CV_STR && v.s >= 0 && v.s < strs_len(es) {
        let s = es.strs[v.s];
        h = bh_mix(h, s.len as! u64);
        for k in s.len { h = bh_mix(h, es.units[s.start + k] as u64); }
    } else {
        h = bh_mix(h, v.s as! u64);
    }
    return h;
}
// How far decoration lines on a box's text can reach from its baseline: zero
// without lines, negative when the strips can't place them.
fn band_line_reach(es: Es&, box: i64) -> f64 {
    var lines = false;
    var size = 0.0;
    var extra = 0.0;
    var b = box;
    while b >= 0 {
        let q = es.boxes[b];
        if q.st >= 0 && sv(es, q.st, X_TEXT_DECORATION_LINE).a > 0.0 { lines = true; }
        b = q.parent;
    }
    if !lines { return 0.0; }
    b = box;
    while b >= 0 {
        let q = es.boxes[b];
        if q.st >= 0 {
            if q.kind == BX_INLINE && inl_shift(es, b) != 0.0 { return -1.0; }
            let fs = s_fs(es, q.st);
            size = max(size, fs);
            if sv(es, q.st, X_TEXT_DECORATION_LINE).a > 0.0 {
                let th = deco_length(es, q.st, X_TEXT_DECORATION_THICKNESS, fs, max(1.0, fs / 5.0), true);
                let style = s_kw(es, q.st, X_TEXT_DECORATION_STYLE);
                let rows = if style == W_DOUBLE { 3.0 } else if style == atom(es, "wavy") { 7.0 } else { 1.0 };
                extra = max(extra, abs_f(deco_length(es, q.st, X_TEXT_UNDERLINE_OFFSET, fs, 0.0, false)) + rows * (th + 1.0));
            }
        }
        b = q.parent;
    }
    return size * 1.2 + extra;
}
// Band-strip painter for non-span, non-layer pages (e.g. rounded shadowed cards).
// Computes per-band content signatures from the display list so unchanged bands
// reuse cached PNG bytes with zero framebuffer allocation and dirty bands paint
// only into a tiny L2-resident 16-row strip buffer.
fn band_prepare(es: Es&, bg: i64, can_reuse: bool) -> bool {
    if !es.band_allow || !es.frame_allow || es.print || es.any_blend || es.has_emphasis ||
        es.sel_lo.len > 0 || es.hi_spans.len > 0 ||
        es.p_s != 1.0 || es.p_x != floor(es.p_x) || es.p_y != floor(es.p_y) ||
        !png_band_size(es.pw, es.ph) ||
        (es.canvas_box >= 0 && sv(es, es.boxes[es.canvas_box].st, X_BACKGROUND_IMAGE).k == CV_STR) {
        return false;
    }
    let rows = band_rows(3 * es.pw);
    let count = (es.ph + rows - 1) / rows;
    if count < 2 || count > 128 || es.dl.len > 4096 { return false; }
    let dl_n = es.dl.len as! i32;
    for b in count {
        es.band_sig[b] = 0xcbf29ce484222325 ^ (b as! u64);
        es.band_dl_lo[b] = dl_n;
        es.band_dl_hi[b] = 0;
    }
    es.band_ranges.clear();
    es.band_ranges.resize(es.dl.len, 0xFFFFFFFF);
    for i in es.dl.len {
        let d = es.dl[i];
        if d.k != 1 && d.k != 2 { es.band_ranges.clear(); return false; }
        let bd = if d.k == 2 { es.frags[d.f].box } else { d.box };
        if bd >= 0 && es.boxes[bd].ext >= 0 && es.b_ext[es.boxes[bd].ext].copies_n > 0 {
            es.band_ranges.clear(); return false;
        }
        if d.k == 1 {
            let q = es.boxes[d.box];
            let st = q.st;
            if lb_marker(es, q) >= 0 || lb_sl_n(es, q) != 0 || lb_ruled(es, q) ||
                q.ctl == CT_MARK || q.ctl == CT_GENERATED {
                es.band_ranges.clear(); return false;
            }
            if q.anon || q.hid || is_hidden(es, st) { continue; }
            if st < 0 || es.clips[max(q.clip, 0)].r >= 0 ||
                sv(es, st, X_BACKGROUND_IMAGE).k == CV_STR ||
                sv(es, st, X_BORDER_IMAGE_SOURCE).k == CV_STR ||
                sv(es, st, X_BORDER_SHAPE).k == CV_STR ||
                s_kw(es, st, X_OUTLINE_STYLE) != W_NONE ||
                native_look(es, d.box) || legend_of(es, d.box) >= 0 {
                es.band_ranges.clear(); return false;
            }
            var img_h: u64 = 0;
            if q.kind == BX_REPL {
                if q.node < 0 || content_is_image(es, st) || es.node_svg.contains(q.node) ||
                    es.nodes[q.node].ns != 0 {
                    es.band_ranges.clear(); return false;
                }
                let tag = es.nodes[q.node].name;
                let ok_img = tag == A_IMG && (q.ctl == CT_IMG || q.ctl == 0);
                let ok_frame = tag == A_IFRAME && (q.ctl == CT_OTHER || q.ctl == 0);
                if !ok_img && !ok_frame { es.band_ranges.clear(); return false; }
                let img_id = dict_or(es.node_img, q.node, -1);
                if img_id >= 0 {
                    if img_id >= es.imgs.len || es.imgs[img_id].dirty_end > es.imgs[img_id].dirty_start {
                        es.band_ranges.clear(); return false;
                    }
                    let m = es.imgs[img_id];
                    img_h = bh_mix(bh_mix(bh_mix(bh_mix(bh_mix(0x9e3779b9, img_id as! u64), m.serial as! u64), m.written as! u64), m.w as! u64), m.h as! u64);
                    img_h = bh_f64(bh_f64(bh_f64(bh_f64(img_h, lb_pt(es, q)), lb_pr(es, q)), lb_pb(es, q)), lb_pl(es, q));
                    img_h = bh_mix(bh_mix(bh_mix(img_h, s_kw(es, st, X_OBJECT_FIT) as! u64), s_kw(es, st, X_IMAGE_RENDERING) as! u64), s_kw(es, st, X_IMAGE_ORIENTATION) as! u64);
                    img_h = band_hash_cval(es, img_h, sv(es, st, X_OBJECT_POSITION));
                    img_h = band_hash_cval(es, img_h, sv(es, st, X_OBJECT_VIEW_BOX));
                } else {
                    if !ok_img { es.band_ranges.clear(); return false; }
                    img_h = bh_f64(bh_f64(bh_f64(bh_f64(0xdeadbeef, lb_pt(es, q)), lb_pr(es, q)), lb_pb(es, q)), lb_pl(es, q));
                }
            }
            let sy0, sy1, sh_ok = band_shadow_bounds(es, st, q.ay, q.ay + q.h);
            if !sh_ok { es.band_ranges.clear(); return false; }
            let iy0 = (floor(sy0 - es.p_y) as! i64) - 2;
            let iy1 = (ceil_f(sy1 - es.p_y) as! i64) + 2;
            if iy1 <= 0 || iy0 >= es.ph { continue; }
            let b0 = max(0, iy0 / rows);
            let b1 = min(count - 1, (min(es.ph, iy1) - 1) / rows);
            es.band_ranges[i] = (b0 as! u32) | ((b1 as! u32) << 16);
            let i32_cur = i as! i32;
            let i32_next = (i + 1) as! i32;
            var h: u64 = 0x517cc1b727220a95;
            h = bh_mix(h, q.kind as! u64);
            if q.bare { h = bh_mix(h, 1); }
            if d.box == es.canvas_box { h = bh_mix(h, 2); }
            h = bh_f64(bh_f64(bh_f64(bh_f64(h, q.ax), q.ay), q.w), q.h);
            let cl = es.clips[max(q.clip, 0)];
            h = bh_f64(bh_f64(bh_f64(bh_f64(h, cl.x0), cl.y0), cl.x1), cl.y1);
            h = bh_mix(h, s_color(es, st, X_BACKGROUND_COLOR) as! u64);
            h = bh_mix(h, named_box(es, st, X_BACKGROUND_CLIP, -1) as! u64);
            let bw0 = lb_bt(es, q); let bw1 = lb_br(es, q); let bw2 = lb_bb(es, q); let bw3 = lb_bl(es, q);
            h = bh_f64(bh_f64(bh_f64(bh_f64(h, bw0), bw1), bw2), bw3);
            if bw0 > 0.0 || bw1 > 0.0 || bw2 > 0.0 || bw3 > 0.0 {
                for j in 4 {
                    h = bh_mix(h, s_kw(es, st, X_BORDER_TOP_STYLE + j) as! u64);
                    h = bh_mix(h, s_color(es, st, X_BORDER_TOP_COLOR + j) as! u64);
                }
            }
            for j in 4 {
                h = band_hash_cval(es, h, sv(es, st, X_BORDER_TOP_LEFT_RADIUS + j));
                h = band_hash_cval(es, h, sv(es, st, X_CORNER_TOP_LEFT_SHAPE + j));
            }
            let bsh = sv(es, st, X_BOX_SHADOW);
            if bsh.k == CV_STR {
                h = bh_mix(h, s_color_own(es, st) as! u64);
                h = band_hash_cval(es, h, bsh);
            }
            if img_h != 0 { h = bh_mix(h, img_h); }
            for b in b0..b1 + 1 {
                es.band_sig[b] = bh_mix(es.band_sig[b], h);
                if i32_cur < es.band_dl_lo[b] { es.band_dl_lo[b] = i32_cur; }
                es.band_dl_hi[b] = i32_next;
            }
        } else {
            let f = visible_fragment(es, d.f);
            if f.k == 1 && f.n == 0 { continue; }
            if f.k != 1 || f.st >= 0 { es.band_ranges.clear(); return false; }
            let q = es.boxes[f.box];
            let st = q.st;
            if is_hidden(es, st) { continue; }
            if st < 0 || s_kw(es, st, X_WRITING_MODE) != W_HORIZONTAL_TB ||
                sv(es, st, X_TEXT_SHADOW).k == CV_STR {
                es.band_ranges.clear(); return false;
            }
            let line_reach = band_line_reach(es, f.box);
            let clip_id = if q.kind == BX_BLOCK { q.iclip } else { q.clip };
            if es.clips[max(clip_id, 0)].r >= 0 { es.band_ranges.clear(); return false; }
            let fs = s_fs(es, st);
            let fx = q.ax + f.x;
            let fy = q.ay + f.y;
            var y_top = min(fy, fy + f.base - fs * 1.5) - 4.0;
            var y_bot = max(fy + f.h, fy + f.base + fs * 0.8) + 4.0;
            if line_reach != 0.0 {
                y_top = min(y_top, q.ay + f.base - line_reach);
                y_bot = max(y_bot, q.ay + f.base + line_reach);
                if line_reach < 0.0 || y_top < fy - BAND_REACH || y_bot > fy + f.h + BAND_REACH {
                    es.band_ranges.clear(); return false;
                }
            }
            // The full framebuffer painter drops these whole fragments.
            if fy - es.p_y > es.ph as f64 || fy + f.h < es.p_y { continue; }
            let iy0 = floor(y_top - es.p_y) as! i64;
            let iy1 = ceil_f(y_bot - es.p_y) as! i64;
            if iy1 <= 0 || iy0 >= es.ph { continue; }
            let b0 = max(0, iy0 / rows);
            let b1 = min(count - 1, (min(es.ph, iy1) - 1) / rows);
            es.band_ranges[i] = (b0 as! u32) | ((b1 as! u32) << 16);
            let i32_cur = i as! i32;
            let i32_next = (i + 1) as! i32;
            var h: u64 = 0x2545f4914f6cdd1d;
            // A line depends on its ancestors and on the rest of its run.
            // Repaint those bands rather than hash all of that.
            if line_reach != 0.0 { es.band_line_serial += 1; h = bh_mix(h, es.band_line_serial as! u64); }
            h = bh_f64(bh_f64(bh_f64(bh_f64(bh_f64(h, fx), fy), f.w), f.h), f.base);
            h = bh_f64(h, f.hang as f64);
            if f.rev { h = bh_mix(h, 1); }
            let cl = es.clips[max(clip_id, 0)];
            h = bh_f64(bh_f64(bh_f64(bh_f64(h, cl.x0), cl.y0), cl.x1), cl.y1);
            h = bh_mix(h, style_face(es, st) as! u64);
            h = bh_f64(h, fs);
            h = bh_mix(h, s_color_own(es, st) as! u64);
            h = bh_f64(h, s_len(es, st, X_LETTER_SPACING, 0.0));
            h = bh_mix(h, f.n as! u64);
            let s0 = f.s as i64;
            for k in f.n { h = bh_mix(h, es.ltext[s0 + k] as u64); }
            for b in b0..b1 + 1 {
                es.band_sig[b] = bh_mix(es.band_sig[b], h);
                if i32_cur < es.band_dl_lo[b] { es.band_dl_lo[b] = i32_cur; }
                es.band_dl_hi[b] = i32_next;
            }
        }
    }
    let prev_ok = can_reuse && es.band_has_prev && es.band_w == es.pw && es.band_h == es.ph &&
        es.band_bg == bg && es.band_px == es.p_x && es.band_py == es.p_y &&
        es.band_count == count && es.png_bands.len == count;
    es.frame_damage.clear();
    var reused: i64 = 0;
    for b in count {
        let same = prev_ok && es.band_sig[b] == es.band_prev_sig[b];
        es.band_dirty[b] = !same;
        if same { reused += 1; }
        else {
            let y0 = b * rows;
            let y1 = min(es.ph, y0 + rows);
            frame_invalidate(es, InkRect { x: 0, end: es.pw, y: y0, bottom: y1 });
        }
    }
    es.band_prev_ok = prev_ok;
    es.band_count = count;
    es.band_bg = bg;
    es.band_w = es.pw;
    es.band_h = es.ph;
    es.band_px = es.p_x;
    es.band_py = es.p_y;
    es.frame_partial = prev_ok && reused > 0;
    es.fb.clear();
    return true;
}
fn band_paint_strip(es: Es&, band_idx: i64, start: i64, bh: i64, bg: i64) {
    let orig_py = es.p_y;
    let orig_ph = es.ph;
    let total_bytes = es.pw * bh * 3;
    fb_fill(es, bg, total_bytes);
    es.p_y = orig_py + (start as f64);
    es.ph = bh;
    es.band_reach = BAND_REACH;
    es.cm_for = -1;
    let lo = es.band_dl_lo[band_idx] as i64;
    let hi = es.band_dl_hi[band_idx] as i64;
    for i in lo..hi {
        let rng = es.band_ranges[i];
        if rng == 0xFFFFFFFF { continue; }
        let b0 = (rng & 65535) as i64;
        let b1 = (rng >> 16) as i64;
        if band_idx < b0 || band_idx > b1 { continue; }
        paint_item(es, es.dl[i]);
    }
    es.p_y = orig_py;
    es.ph = orig_ph;
    es.band_reach = 0.0;
    es.cm_for = -1;
}

// Appending chunk by chunk writes each byte once. Resizing first would
// zero the whole buffer, one byte at a time in the Wasm64 build.
fn fb_fill(es: Es&, bg: i64, bytes: i64) {
    es.fb.clear();
    if bytes <= 0 { return; }
    let chunk = min(bytes, 4096 * 3);
    ensure_bg_stripe(es, bg, chunk / 3);
    while es.fb.len < bytes { es.fb.append(es.bg_stripe[0..min(chunk, bytes - es.fb.len)]); }
}
fn ensure_bg_stripe(es: Es&, bg: i64, w: i64) {
    let need = w * 3;
    if es.bg_stripe.len >= need && es.bg_stripe_color == bg { return; }
    let r = ((bg >> 24) & 255) as! u8;
    let g = ((bg >> 16) & 255) as! u8;
    let b = ((bg >> 8) & 255) as! u8;
    es.bg_stripe.resize(need, 0);
    for x in w {
        es.bg_stripe[x * 3] = r;
        es.bg_stripe[x * 3 + 1] = g;
        es.bg_stripe[x * 3 + 2] = b;
    }
    es.bg_stripe_color = bg;
}
fn paint_regions(es: Es&, bg: i64) {
    for i in es.frame_damage.len {
        let rect = es.frame_damage[i];
        let at = (rect.y * es.pw + rect.x) * 3;
        span_rgb(es.fb, at, bg, rect.end - rect.x, es.pw * 3, rect.bottom - rect.y);
        es.frame_clip = rect;
        for k in es.frame_layers.len {
            let f = es.frame_layers[k];
            if !ink_overlap(f.tight, rect) { continue; }
            let d = es.dl[f.item];
            if d.k == 3 {
                es.frame_bounds_item = f.item;
                es.frame_layer_idx = k;
                es.frame_rev = f.revision;
                es.frame_rslot = f.raster_slot as i64;
                es.frame_lb = [f.key[11], f.key[12], f.key[13], f.key[14]];
                paint_group(es, d.box, f.item + 1, d.f);
                es.frame_bounds_item = -1;
            }
            else if d.k == 4 { paint_effects(es, d.box, f.item + 1, d.f); }
            else {
                es.frame_item_clip = true;
                paint_item(es, d);
                es.frame_item_clip = false;
            }
        }
    }
}
fn paint(es: Es&, x: f64, y: f64, scale: f64, w: i64, h: i64) {
    display_list(es);
    // A highlight is paint-only. If it is the first consumer of container
    // sizes, make the completed layout available to its style resolution.
    if es.hi_spans.len > 0 || es.sel_lo.len > 0 { highlight_measure(es); }
    es.p_x = x;
    es.p_y = y;
    es.p_s = scale;
    es.pw = w;
    es.ph = h;
    var bg = (es.under << 24) | (es.under << 16) | (es.under << 8) | 255;
    let under = es.under as f64;
    es.canvas_box = -1;
    var grouped = false;
    if es.root_box >= 0 {
        let c = canvas_source(es);
        let col = s_color(es, es.boxes[c].st, X_BACKGROUND_COLOR);
        if sv(es, es.boxes[c].st, X_BACKGROUND_IMAGE).k == CV_STR { es.canvas_box = c; }
        if (col & 255) > 0 { es.canvas_box = c; }
        grouped = es.canvas_box >= 0 && canvas_in_effects(es);
        if !grouped && (col & 255) > 0 {
            let a = ((col & 255) as f64) / 255.0;
            var out_: i64 = 0;
            for s in 3 { let v = ((col >> (24 - s * 8)) & 255) as f64; out_ = out_ * 256 + ((under + (v - under) * a + 0.5) as! i64); }
            bg = out_ * 256 + 255;
        }
    }
    let reuse = es.frame_ready && es.span_ready && es.span_width == w && es.span_height == h &&
        es.span_bg == bg && es.png_bands.len > 0;
    let band_reuse = es.frame_ready && es.band_has_prev;
    // A forced repaint may use the same PNG encoder, but must read every
    // pixel afresh, without retaining any pixels, layers or bands.
    var track_x = 0.0;
    var track_y = 0.0;
    if es.root_box >= 0 && (es.icb.w < es.vw || es.icb.h < es.vh) {
        let tx, ty = viewport_tracks(es, es.boxes[es.root_box].st);
        track_x = tx;
        track_y = ty;
    }
    let tracks = track_x > 0.0 || track_y > 0.0;
    es.frame_partial = false;
    es.band_ready = false;
    es.frame_direct = !grouped && !tracks && capture_regions(es, bg);
    es.frame_key[5] = bg as f64;
    es.frame_ready = es.frame_direct && es.frame_allow;
    es.cm_for = -1;
    es.span_ready = !grouped && !tracks && !es.frame_ready && capture_spans(es, bg, reuse);
    if es.span_ready { es.frame_ready = true; return; }
    es.spans.clear(); es.span_images.clear();
    if !grouped && !tracks && !es.frame_ready && band_prepare(es, bg, band_reuse) {
        es.band_ready = true;
        es.frame_ready = true;
        return;
    }
    es.band_has_prev = false;
    es.band_ranges.clear();
    if es.frame_partial { paint_regions(es, bg); return; }
    // Nothing of this frame is kept for the next one.
    if es.strip_allow && !es.frame_ready && paint_and_encode_strips(es, x, y, w, h) { es.strip_done = true; return; }
    fb_fill(es, bg, w * h * 3);
    es.cm_for = -1;
    es.fb_clean_bg = if !es.in_layer && (bg & 255) == 255 { bg } else { -1 };
    if !grouped && es.canvas_box >= 0 && sv(es, es.boxes[es.canvas_box].st, X_BACKGROUND_IMAGE).k == CV_STR {
        es.fb_clean_bg = -1;
        set_clip(es, 0);
        let q = es.boxes[es.root_box];
        let all = Shape { x0: 0.0, y0: 0.0, x1: w as f64, y1: h as f64 };
        draw_layers(es, es.canvas_box, es.root_box, all, Rect { x: q.ax, y: q.ay, w: q.w, h: q.h }, true);
    }
    if es.frame_direct {
        for k in es.frame_layers.len {
            let f = es.frame_layers[k];
            let d = es.dl[f.item];
            if d.k == 3 {
                es.frame_bounds_item = f.item;
                es.frame_layer_idx = k;
                es.frame_rev = f.revision;
                es.frame_rslot = f.raster_slot as i64;
                es.frame_lb = [f.key[11], f.key[12], f.key[13], f.key[14]];
                paint_group(es, d.box, f.item + 1, d.f);
                es.frame_bounds_item = -1;
            } else if d.k == 4 { paint_effects(es, d.box, f.item + 1, d.f); }
            else { paint_item(es, d); }
        }
    } else {
        paint_range(es, 0, es.dl.len);
    }
    es.fb_clean_bg = -1;
    // The viewport's reserved tracks are outside the document canvas.
    if tracks {
        es.cx0 = 0; es.cy0 = 0; es.cx1 = w; es.cy1 = h;
        es.cm_on = false;
        let surface = (es.under << 24) | (es.under << 16) | (es.under << 8) | 255;
        let right = dev_x(es, es.vw);
        let bottom = dev_y(es, es.vh);
        if track_x > 0.0 { fill_rect(es, dev_x(es, es.vw - track_x), dev_y(es, 0.0), right, bottom, surface, 1.0); }
        if track_y > 0.0 { fill_rect(es, dev_x(es, 0.0), dev_y(es, es.vh - track_y), right, bottom, surface, 1.0); }
    }
}

// General tall-strip painter + direct PNG band encoder for large full-page PNGs.
// Paints into a single L3-resident <= 1.9 MiB strip buffer (528 rows at 1200px wide),
// avoiding tens of MB of page-faulted framebuffer allocation and trim_memory() teardown.
fn strip_sub_safe(es: Es&, lo: i64, hi: i64, y: f64, h: i64, strip_rows: i64, n_strips: i64) -> bool {
    for k in lo..hi {
        let d = es.dl[k];
        if d.k == 4 {
            let q = es.boxes[d.box];
            let st = q.st;
            if st < 0 { continue; }
            if filter_has_url(es, st, X_FILTER) || filter_has_url(es, st, X_BACKDROP_FILTER) ||
               filter_has_url(es, st, X_CLIP_PATH) || filter_has_url(es, st, X_MASK_IMAGE) {
                return false;
            }
            let has_bd = s_kw(es, st, X_BACKDROP_FILTER) != W_NONE;
            let has_sp = filter_has_spread(es, st, X_FILTER);
            let has_mc = s_kw(es, st, X_MASK_IMAGE) != W_NONE || s_kw(es, st, X_CLIP_PATH) != W_NONE;
            if has_bd || has_sp || has_mc {
                var r = Rect { x: q.ax, y: q.ay, w: q.w, h: q.h };
                if has_sp {
                    let gx0, gy0, gx1, gy1 = items_bounds(es, k + 1, d.f, -1);
                    if gx1 > gx0 && gy1 > gy0 {
                        r = Rect { x: min(r.x, gx0), y: min(r.y, gy0), w: max(r.x + r.w, gx1) - min(r.x, gx0), h: max(r.y + r.h, gy1) - min(r.y, gy0) };
                    }
                }
                var tf = lb_tf(es, q);
                while tf >= 0 {
                    let t = es.tforms[tf];
                    let up = t.parent;
                    es.tforms[tf].parent = -1;
                    r = tf_bounds(es, tf, r.x, r.y, r.w, r.h);
                    es.tforms[tf].parent = up;
                    tf = up;
                }
                let margin = if has_bd || has_sp { 128.0 } else { 8.0 };
                let iy0 = floor(r.y - margin - y) as! i64;
                let iy1 = ceil_f(r.y + r.h + margin - y) as! i64;
                if iy1 > 0 && iy0 < h {
                    let s0 = max(0, iy0 / strip_rows);
                    let s1 = min(n_strips - 1, (min(h, iy1) - 1) / strip_rows);
                    if s0 != s1 { return false; }
                }
            }
        } else if d.k == 3 {
            let ti = bx_tf(es, d.box);
            if ti < 0 { continue; }
            let t = es.tforms[ti];
            let pure_shift = t.parent < 0 && t.g == 0.0 && t.h == 0.0 && t.w == 1.0 &&
                             t.a == 1.0 && t.b == 0.0 && t.c == 0.0 && t.d == 1.0;
            if !pure_shift {
                let gx0, gy0, gx1, gy1 = items_bounds(es, k + 1, d.f, ti);
                if gx1 > gx0 && gy1 > gy0 {
                    var r = Rect { x: gx0, y: gy0, w: gx1 - gx0, h: gy1 - gy0 };
                    var tf = ti;
                    while tf >= 0 {
                        let tn = es.tforms[tf];
                        let up = tn.parent;
                        es.tforms[tf].parent = -1;
                        r = tf_bounds(es, tf, r.x, r.y, r.w, r.h);
                        es.tforms[tf].parent = up;
                        tf = up;
                    }
                    let iy0 = (floor(r.y - y) as! i64) - 8;
                    let iy1 = (ceil_f(r.y + r.h - y) as! i64) + 8;
                    if iy1 > 0 && iy0 < h {
                        let s0 = max(0, iy0 / strip_rows);
                        let s1 = min(n_strips - 1, (min(h, iy1) - 1) / strip_rows);
                        if s0 != s1 { return false; }
                    }
                }
            }
        }
    }
    return true;
}

recursive fn strip_mark_range(es: Es&, lo: i64, hi: i64, y: f64, h: i64, strip_rows: i64, n_strips: i64,
        top_level: bool, strip_lo: i32[:], strip_hi: i32[:]) -> bool, i64, i64 {
    var min_s = n_strips;
    var max_s: i64 = -1;
    var i = lo;
    while i < hi {
        let d = es.dl[i];
        var next_i = i + 1;
        var iy0: i64 = 0;
        var iy1: i64 = h;
        var s0: i64 = n_strips;
        var s1: i64 = -1;
        var drawing = false;
        if d.k == 1 {
            let q = es.boxes[d.box];
            let st = q.st;
            let special = q.ctl == CT_GENERATED || (q.ctl == CT_MARK && q.kind == BX_REPL);
            if (!special && (q.anon || q.hid)) || (st >= 0 && is_hidden(es, st)) {
                i = next_i;
                continue;
            }
            drawing = q.kind == BX_REPL && q.node >= 0 && es.nodes[q.node].ns == 1 && es.nodes[q.node].name == A_SVG;
            if (q.ext >= 0 && es.b_ext[q.ext].copies_n > 0) ||
               (st >= 0 && sv(es, st, X_BORDER_SHAPE).k == CV_STR) || lb_ruled(es, q) || lb_sl_n(es, q) > 0 ||
               (drawing && q.clip <= 0 && st >= 0 && s_kw(es, st, X_OVERFLOW_Y) == W_VISIBLE) {
                iy0 = 0;
                iy1 = h;
            } else {
                var by0 = q.ay;
                var by1 = q.ay + q.h;
                var edge = 8.0;
                if st >= 0 {
                    if sv(es, st, X_BOX_SHADOW).k == CV_STR {
                        let sy0, sy1, sh_ok = band_shadow_bounds(es, st, q.ay, q.ay + q.h);
                        if sh_ok { by0 = min(by0, sy0); by1 = max(by1, sy1); }
                        else { by0 = y; by1 = y + (h as f64); }
                    }
                    if sv(es, st, X_OUTLINE_STYLE).s != W_NONE {
                        let ow = abs_f(s_len(es, st, X_OUTLINE_OFFSET, 0.0)) + s_len(es, st, X_OUTLINE_WIDTH, 3.0) + 8.0;
                        edge = max(edge, max(ow, 16.0));
                    }
                    if sv(es, st, X_BORDER_IMAGE_SOURCE).k == CV_STR { edge = max(edge, 150.0); }
                }
                if q.ctl == CT_MARK || q.ctl == CT_GENERATED || lb_marker(es, q) >= 0 {
                    edge = max(edge, 64.0);
                }
                iy0 = floor(by0 - edge - y) as! i64;
                iy1 = ceil_f(by1 + edge - y) as! i64;
            }
        } else if d.k == 2 {
            let f = visible_fragment(es, d.f);
            let q = es.boxes[f.box];
            let st = q.st;
            if f.k == 1 && f.n == 0 { i = next_i; continue; }
            if st >= 0 && is_hidden(es, st) { i = next_i; continue; }
            // The lines of a decoration can go far from their text.
            let lines = band_line_reach(es, f.box);
            if q.ext >= 0 && es.b_ext[q.ext].copies_n > 0 || lines < 0.0 || q.vertical_stack ||
               (st >= 0 && s_kw(es, st, X_WRITING_MODE) != W_HORIZONTAL_TB) {
                iy0 = 0; iy1 = h;
            } else {
                let fs = if st >= 0 { s_fs(es, st) } else { 16.0 };
                let fy = q.ay + f.y;
                var tpad = max(max(8.0, fs * 2.0), lines);
                if st >= 0 && sv(es, st, X_TEXT_SHADOW).k == CV_STR { tpad = max(tpad, 150.0); }
                if es.has_emphasis { tpad = max(tpad, fs * 3.0); }
                var y0 = min(fy, fy + f.base - tpad) - 4.0;
                var y1 = max(fy + f.h, fy + f.base + tpad) + 4.0;
                iy0 = floor(y0 - y) as! i64;
                iy1 = ceil_f(y1 - y) as! i64;
            }
        } else if d.k == 3 {
            next_i = d.f as i64;
            if top_level && !strip_sub_safe(es, i, next_i, y, h, strip_rows, n_strips) {
                return false, 0, -1;
            }
            let ti = bx_tf(es, d.box);
            if ti < 0 { i = next_i; continue; }
            let gx0, gy0, gx1, gy1 = items_bounds(es, i + 1, next_i, ti);
            if gx1 <= gx0 || gy1 <= gy0 { i = next_i; continue; }
            let t = es.tforms[ti];
            es.tforms[ti].parent = -1;
            let o = tf_bounds(es, ti, gx0, gy0, gx1 - gx0, gy1 - gy0);
            es.tforms[ti].parent = t.parent;
            iy0 = (floor(o.y - y) as! i64) - 8;
            iy1 = (ceil_f(o.y + o.h - y) as! i64) + 8;
        } else if d.k == 4 {
            next_i = d.f as i64;
            if top_level && !strip_sub_safe(es, i, next_i, y, h, strip_rows, n_strips) {
                return false, 0, -1;
            }
            let q = es.boxes[d.box];
            let spread = q.st >= 0 && filter_has_spread(es, q.st, X_FILTER);
            var by0 = q.ay - 8.0;
            var by1 = q.ay + q.h + 8.0;
            if spread {
                by0 -= 150.0;
                by1 += 150.0;
            }
            iy0 = floor(by0 - y) as! i64;
            iy1 = ceil_f(by1 - y) as! i64;
            let ok, cs0, cs1 = strip_mark_range(es, i + 1, next_i, y, h, strip_rows, n_strips, false, strip_lo, strip_hi);
            if !ok { return false, 0, -1; }
            if cs1 >= cs0 {
                if spread {
                    s0 = max(0, cs0 - 1);
                    s1 = min(n_strips - 1, cs1 + 1);
                } else {
                    s0 = cs0;
                    s1 = cs1;
                }
            }
        } else if d.k == 5 {
            let q = es.boxes[d.box];
            if q.st >= 0 && is_hidden(es, q.st) { i = next_i; continue; }
            iy0 = 0;
            iy1 = h;
        } else if d.k == DL_OUTLINE {
            let q = es.boxes[d.box];
            let st = q.st;
            if q.anon || q.hid || (st >= 0 && is_hidden(es, st)) { i = next_i; continue; }
            if q.ext >= 0 && es.b_ext[q.ext].copies_n > 0 {
                iy0 = 0; iy1 = h;
            } else {
                let ow = if st >= 0 { abs_f(s_len(es, st, X_OUTLINE_OFFSET, 0.0)) + s_len(es, st, X_OUTLINE_WIDTH, 3.0) + 16.0 } else { 16.0 };
                iy0 = floor(q.ay - ow - y) as! i64;
                iy1 = ceil_f(q.ay + q.h + ow - y) as! i64;
            }
        } else {
            return false, 0, -1;
        }
        if iy1 > 0 && iy0 < h {
            let is0 = max(0, iy0 / strip_rows);
            let is1 = min(n_strips - 1, (min(h, iy1) - 1) / strip_rows);
            if is0 < s0 { s0 = is0; }
            if is1 > s1 { s1 = is1; }
        }
        // A filter inside a drawing needs the pixels of its other strips.
        if drawing && s1 > s0 { return false, 0, -1; }
        if s1 >= s0 {
            es.band_ranges[i] = (s0 as! u32) | ((s1 as! u32) << 16);
            if s0 < min_s { min_s = s0; }
            if s1 > max_s { max_s = s1; }
            if top_level {
                let i32_cur = i as! i32;
                let i32_next = next_i as! i32;
                for s in s0..s1 + 1 {
                    if i32_cur < strip_lo[s] { strip_lo[s] = i32_cur; }
                    strip_hi[s] = i32_next;
                }
            }
        }
        i = next_i;
    }
    return true, min_s, max_s;
}

const SMALL_STRIP_ROWS = 192;
const STRIP_REACH = 65536.0;
fn paint_and_encode_strips(es: Es&, x: f64, y: f64, w: i64, h: i64) -> bool {
    let large = h >= 1024 && w * h > 1398101;
    if es.print || w <= 0 || h <= 0 || w > 8192 || w * h * 3 < 524288 ||
       x != floor(x) || y != floor(y) || es.sel_lo.len > 0 || es.hi_spans.len > 0 {
        return false;
    }
    display_list(es);
    if es.any_blend || es.dl.len == 0 { return false; }
    var bg = (es.under << 24) | (es.under << 16) | (es.under << 8) | 255;
    let under = es.under as f64;
    es.canvas_box = -1;
    var grouped = false;
    if es.root_box >= 0 {
        let c = canvas_source(es);
        let col = s_color(es, es.boxes[c].st, X_BACKGROUND_COLOR);
        if sv(es, es.boxes[c].st, X_BACKGROUND_IMAGE).k == CV_STR { es.canvas_box = c; }
        if (col & 255) > 0 { es.canvas_box = c; }
        grouped = es.canvas_box >= 0 && canvas_in_effects(es);
        if !grouped && (col & 255) > 0 {
            let a = ((col & 255) as f64) / 255.0;
            var out_: i64 = 0;
            for s in 3 { let v = ((col >> (24 - s * 8)) & 255) as f64; out_ = out_ * 256 + ((under + (v - under) * a + 0.5) as! i64); }
            bg = out_ * 256 + 255;
        }
    }
    if grouped { return false; }
    if es.canvas_box >= 0 && sv(es, es.boxes[es.canvas_box].st, X_BACKGROUND_IMAGE).k == CV_STR { return false; }
    if es.root_box >= 0 && (es.icb.w < es.vw || es.icb.h < es.vh) {
        let tx, ty = viewport_tracks(es, es.boxes[es.root_box].st);
        if tx > 0.0 || ty > 0.0 { return false; }
    }
    let stride = 3 * w;
    let row_stride = stride + 1;
    let rows = band_rows(stride);
    // Strips of a common viewport stay small enough for the CPU cache.
    let strip_bands = max(1, min(22, (if large { 528 } else { SMALL_STRIP_ROWS }) / rows));
    let strip_rows = rows * strip_bands;
    let n_strips = (h + strip_rows - 1) / strip_rows;
    if n_strips < 2 || n_strips > 256 { return false; }

    var strip_lo: i32[256] = [0; 256];
    var strip_hi: i32[256] = [0; 256];
    let dl_n = es.dl.len as! i32;
    for s in n_strips { strip_lo[s] = dl_n; strip_hi[s] = 0; }
    es.band_ranges.clear();
    es.band_ranges.resize(es.dl.len, 0xFFFFFFFF);

    let ok, _ms0, _ms1 = strip_mark_range(es, 0, es.dl.len, y, h, strip_rows, n_strips, true, strip_lo[..], strip_hi[..]);
    if !ok {
        es.band_ranges.clear();
        return false;
    }

    clear_png_bands(es);
    es.frame_direct = false;
    es.frame_ready = false;
    es.frame_partial = false;
    es.band_ready = false;
    es.span_ready = false;
    es.scene_capture = -1;
    es.frame_key[5] = bg as f64;

    es.zout.clear();
    es.zout.push(0x78);
    es.zout.push(0x01);
    let n_total_bands = (h + rows - 1) / rows;
    band_dictionary(es, h * (row_stride + 1) + n_total_bands);
    let idat_hdr: u8[6] = [73, 68, 65, 84, 0x78, 0x01];
    var idat_crc = crc_of(idat_hdr[..]);
    var sum: i64 = 1;
    let empty_row_adler = adler_rgb_repeat(65537, (bg >> 24) & 255, (bg >> 16) & 255, (bg >> 8) & 255, w);

    for si in n_strips {
        let sy0 = si * strip_rows;
        let sy1 = min(h, sy0 + strip_rows);
        let sh = sy1 - sy0;
        fb_fill(es, bg, w * sh * 3);
        es.p_x = x;
        es.p_y = y + (sy0 as f64);
        es.p_s = 1.0;
        es.pw = w;
        es.ph = sh;
        es.cm_for = -1;
        es.fb_clean_bg = if (bg & 255) == 255 { bg } else { -1 };

        let lo = strip_lo[si] as i64;
        let hi = strip_hi[si] as i64;
        if lo < hi {
            es.strip_cur = si;
            // The marks above already say which items reach this strip.
            es.band_reach = STRIP_REACH;
            paint_range(es, lo, hi);
            es.band_reach = 0.0;
            es.strip_cur = -1;
        }
        es.fb_clean_bg = -1;

        var by: i64 = 0;
        while by < sh {
            let bend = min(by + rows, sh);
            let bh = bend - by;
            let n = bh * row_stride;
            let is_last = (sy0 + bend) == h;
            let at = es.zout.len;
            var local: i64 = 1;
            let direct = encode_fb_band(es, by, bend, row_stride, is_last, empty_row_adler);
            if direct >= 0 {
                local = direct;
            } else {
                es.zin.clear();
                for yy in by..bend {
                    es.zin.push(0);
                    es.zin.append(es.fb[yy * stride..(yy + 1) * stride]);
                }
                let band_src = es.zin[0..n];
                local = adler32(band_src);
                encode_band_fast(es, band_src, es.zhash_base, row_stride, is_last);
                es.zhash_base += n + 1;
            }
            // The same bytes as png_bands writes for a frame it keeps, so that
            // a later screenshot of an unchanged page is the same file.
            if !large && !is_last { pad_band(es); }
            let band_crc = crc_of(es.zout[at..]);
            idat_crc = crc_combine(idat_crc, band_crc, es.zout.len - at);
            sum = png_sum(sum, local, n);
            by = bend;
        }
    }

    let tr_at = es.zout.len;
    put32(es, sum);
    es.idat_crc = crc_combine(idat_crc, crc_of(es.zout[tr_at..]), 4);
    es.p_x = x;
    es.p_y = y;
    es.p_s = 1.0;
    es.pw = w;
    es.ph = h;
    es.cm_for = -1;
    es.band_ranges.clear();
    es.fb.clear();
    return true;
}

// --------------------------------------------------------------------- PNG
const PNG_IEND: u8[12] = [0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130];

fn png_band_size(w: i64, h: i64) -> bool {
    let n = w * h * 3;
    return w <= 8192 && n >= 524288 && n <= 4194304;
}
// Independently encoded bands allow replay even when an earlier band
// changes length. Absolute hash offsets limit each dictionary to its band.
// End nonfinal blocks with an empty stored block for byte alignment.
fn png_sum(sum: i64, local: i64, n: i64) -> i64 {
    // Combine Adler-32 sums, accounting for the initial 1 in each
    // band and the length over which the preceding sum contributes.
    let s1 = ((sum & 65535) + (local & 65535) + 65520) % 65521;
    let s2 = ((sum >> 16) + (local >> 16) + n * ((sum & 65535) + 65520)) % 65521;
    return (s2 << 16) | s1;
}
fn band_rows(stride: i64) -> i64 { return max(1, min(24, 196608 / (stride + 1))); }

// Independent 32 KiB cross-row hash table for direct es.fb band encoding.
// Packs (gen:8, dy:5, fb_pos:18) so matches read es.fb directly with zero
// multiplies, zero es.zin copy, O(1) empty rows/margins, and one Adler-32 mod per band.
var fb_zhash: i32[8192] = [0; 8192];
var fb_zgen: i64 = 1;

// Deflate [b0..b1) of row dy. Restrict back-references to the same
// columns [col_b0..col_b1) in this band so a reused tile is independent
// of dirty neighbors. Whole-band encoding can use the entire row and
// the known leading pixel. Tiles start with no preceding byte.
fn encode_fb_span(zout: u8[>..]&, out: u8[:], out_n_in: i64, acc_in: u64, nb_in: i64,
        fb: const u8[:], b0: i64, b1: i64, col_b0: i64, col_b1: i64, stride: i64, dy: i64,
        history_start: i64, prev_byte: i64, has_prev: bool, gen: i64,
        r258_val: u64, r258_nb: i64, rd_val: u64, rd_nb: i64) -> i64, u64, i64 {
    var out_n = out_n_in;
    var acc = acc_in;
    var nb = nb_in;
    let tag_hi = (gen << 23) | (dy << 18);
    var pos = b0;
    var miss: i64 = 0;
    let n4 = b1 - 4;
    while pos <= n4 {
        let sq = fb[pos..pos + 4];
        let v = pixel_word(sq, 0);
        if ((v ^ (v >> 24)) & 255) == 0 {
            if ((v ^ (v >> 8)) & 0x00FFFFFF) == 0 {
                let bv = (v & 255) as i64;
                let pb = if pos > b0 { fb[pos - 1] as i64 } else { prev_byte };
                if pb != bv {
                    let lit = Z_LIT[bv] as u64;
                    acc |= (lit & 4095) << (nb as! u64); nb += (lit >> 12) as! i64;
                    drain_word(zout, out, out_n, acc, nb);
                    pos += 1;
                }
                var run = rle1_len(fb, pos, b1, bv as u64);
                pos += run;
                miss = 0;
                while run >= 258 {
                    acc |= (0x00A3 as u64) << (nb as! u64); nb += 13;
                    drain_word(zout, out, out_n, acc, nb);
                    run -= 258;
                }
                if run >= 3 {
                    let lp = Z_LEN[run] as u64; let lnb = (lp >> 16) as! i64;
                    acc |= (lp & 65535) << (nb as! u64); nb += lnb + 5;
                    drain_word(zout, out, out_n, acc, nb);
                } else if run > 0 { pos -= run; }
                continue;
            }
            if pos >= history_start + 3 {
                let p3 = fb[pos - 3..pos + 1];
                if v == pixel_word(p3, 0) {
                    var run = rle3_len(fb, pos, b1, v);
                    pos += run;
                    miss = 0;
                    while run >= 258 {
                        acc |= (0x08A3 as u64) << (nb as! u64); nb += 13;
                        drain_word(zout, out, out_n, acc, nb);
                        run -= 258;
                    }
                    if run >= 3 {
                        let lp = Z_LEN[run] as u64; let lnb = (lp >> 16) as! i64;
                        acc |= ((lp & 65535) | ((0x08 as u64) << (lnb as! u64))) << (nb as! u64); nb += lnb + 5;
                        drain_word(zout, out, out_n, acc, nb);
                    } else if run > 0 { pos -= run; }
                    continue;
                }
            }
            if has_prev {
                let pr = fb[pos - stride..pos - stride + 4];
                if v == pixel_word(pr, 0) {
                    var run = match_length(fb, fb, pos - stride, pos, b1 - pos, 4);
                    pos += run;
                    miss = 0;
                    while run >= 258 {
                        acc |= r258_val << (nb as! u64); nb += r258_nb;
                        drain_word(zout, out, out_n, acc, nb);
                        run -= 258;
                    }
                    if run >= 4 {
                        let lp = Z_LEN[run] as u64; let lnb = (lp >> 16) as! i64;
                        acc |= ((lp & 65535) | (rd_val << (lnb as! u64))) << (nb as! u64); nb += lnb + rd_nb;
                        drain_word(zout, out, out_n, acc, nb);
                    } else if run > 0 { pos -= run; }
                    continue;
                }
            }
            if pos + 6 <= b1 && (fb[pos + 4] as u32) == ((v >> 8) & 255) && (fb[pos + 5] as u32) == ((v >> 16) & 255) {
                let l0 = Z_LIT[(v & 255) as i64] as u64;
                let l1 = Z_LIT[((v >> 8) & 255) as i64] as u64;
                let l2 = Z_LIT[((v >> 16) & 255) as i64] as u64;
                acc |= (l0 & 4095) << (nb as! u64); nb += (l0 >> 12) as! i64;
                acc |= (l1 & 4095) << (nb as! u64); nb += (l1 >> 12) as! i64;
                acc |= (l2 & 4095) << (nb as! u64); nb += (l2 >> 12) as! i64;
                drain_word(zout, out, out_n, acc, nb);
                pos += 3;
                var run: i64 = 3;
                if pos + 4 <= b1 && (fb[pos + 3] as u32) == (v & 255) { run = rle3_len(fb, pos, b1, v); }
                pos += run;
                miss = 0;
                while run >= 258 {
                    acc |= (0x08A3 as u64) << (nb as! u64); nb += 13;
                    drain_word(zout, out, out_n, acc, nb);
                    run -= 258;
                }
                if run >= 3 {
                    let lp = Z_LEN[run] as u64; let lnb = (lp >> 16) as! i64;
                    acc |= ((lp & 65535) | ((0x08 as u64) << (lnb as! u64))) << (nb as! u64); nb += lnb + 5;
                    drain_word(zout, out, out_n, acc, nb);
                } else if run > 0 { pos -= run; }
                continue;
            }
        }
        if miss == 0 && has_prev {
            let pr = fb[pos - stride..pos - stride + 4];
            if v == pixel_word(pr, 0) {
                var run = match_length(fb, fb, pos - stride, pos, b1 - pos, 4);
                pos += run;
                while run >= 258 {
                    acc |= r258_val << (nb as! u64); nb += r258_nb;
                    drain_word(zout, out, out_n, acc, nb);
                    run -= 258;
                }
                if run >= 4 {
                    let lp = Z_LEN[run] as u64; let lnb = (lp >> 16) as! i64;
                    acc |= ((lp & 65535) | (rd_val << (lnb as! u64))) << (nb as! u64); nb += lnb + rd_nb;
                    drain_word(zout, out, out_n, acc, nb);
                } else if run > 0 { pos -= run; }
                continue;
            }
        }
        if miss < 3 {
            let h_idx = ((v * 2654435761) >> ZHASH_SHIFT) as i64;
            let ent = fb_zhash[h_idx] as i64;
            fb_zhash[h_idx] = (tag_hi | pos) as! i32;
            if (ent >> 23) == gen {
                let ref_pos = ent & 262143;
                let pdy = (ent >> 18) & 31;
                let ref_col = ref_pos - pdy * stride;
                if ref_col >= col_b0 && ref_col + 4 <= col_b1 {
                    let dist = (pos - ref_pos) + (dy - pdy);
                    if dist > 0 && dist <= 32768 {
                        if pixel_word(fb[ref_pos..ref_pos + 4], 0) == v {
                            let ref_end = pdy * stride + col_b1;
                            let limit = min(258, min(b1 - pos, ref_end - ref_pos));
                            var l: i64 = 4;
                            if limit >= 8 {
                                let d4 = pixel_word(fb[ref_pos + 4..ref_pos + 8], 0) ^ pixel_word(fb[pos + 4..pos + 8], 0);
                                if d4 != 0 { l = 4 + (ctz(d4 as u64) >> 3); }
                                else { l = match_length(fb, fb, ref_pos, pos, limit, 8); }
                            } else {
                                while l < limit && fb[ref_pos + l] == fb[pos + l] { l += 1; }
                            }
                            let lp = Z_LEN[l] as u64; let lnb = (lp >> 16) as! i64;
                            let dv, dn = dist_pack(dist);
                            acc |= ((lp & 65535) | (dv << (lnb as! u64))) << (nb as! u64); nb += lnb + dn;
                            drain_word(zout, out, out_n, acc, nb);
                            pos += l;
                            miss = 0;
                            continue;
                        }
                    }
                }
            }
        }
        miss += 1;
        if miss < 6 {
            let l0 = Z_LIT[(v & 255) as i64] as u64;
            let l1 = Z_LIT[((v >> 8) & 255) as i64] as u64;
            let l2 = Z_LIT[((v >> 16) & 255) as i64] as u64;
            acc |= (l0 & 4095) << (nb as! u64); nb += (l0 >> 12) as! i64;
            acc |= (l1 & 4095) << (nb as! u64); nb += (l1 >> 12) as! i64;
            acc |= (l2 & 4095) << (nb as! u64); nb += (l2 >> 12) as! i64;
            drain_word(zout, out, out_n, acc, nb);
            pos += 3;
        } else {
            let step = min(min(24, (miss >> 1) * 3), b1 - pos);
            let chunk = fb[pos..pos + step];
            var k: i64 = 0;
            while k + 3 <= step {
                let s3 = chunk[k..k + 3];
                const for <J> in [0, 1, 2] {
                    let lit = Z_LIT[s3[J] as i64] as u64;
                    acc |= (lit & 4095) << (nb as! u64); nb += (lit >> 12) as! i64;
                }
                drain_word(zout, out, out_n, acc, nb);
                k += 3;
            }
            while k < step {
                let lit = Z_LIT[chunk[k] as i64] as u64;
                acc |= (lit & 4095) << (nb as! u64); nb += (lit >> 12) as! i64;
                drain_word(zout, out, out_n, acc, nb);
                k += 1;
            }
            pos += step;
        }
    }
    while pos < b1 {
        let lit = Z_LIT[fb[pos] as i64] as u64;
        acc |= (lit & 4095) << (nb as! u64); nb += (lit >> 12) as! i64;
        drain_word(zout, out, out_n, acc, nb);
        pos += 1;
    }
    return out_n, acc, nb;
}

fn replay_tile_bits(zout: u8[>..]&, out: u8[:], out_n: i64&, acc: u64&, nb: i64&,
        bits: const u8[:], nbits: i64) {
    var rem = nbits;
    var bi: i64 = 0;
    var a = acc;
    var n = nb;
    var on = out_n;
    while rem >= 32 {
        let w32 = pixel_word(bits[bi..bi + 4], 0) as u64;
        a |= w32 << (n as! u64);
        n += 32;
        drain_word(zout, out, on, a, n);
        bi += 4;
        rem -= 32;
    }
    while rem >= 8 {
        a |= (bits[bi] as u64) << (n as! u64);
        n += 8;
        drain_word(zout, out, on, a, n);
        bi += 1;
        rem -= 8;
    }
    if rem > 0 {
        let mask = ((1 as u64) << (rem as! u64)) - 1;
        a |= ((bits[bi] as u64) & mask) << (n as! u64);
        n += rem;
        drain_word(zout, out, on, a, n);
    }
    acc = a; nb = n; out_n = on;
}

fn trim_bg_right(fb: const u8[:], lo_b: i64, hi_b: i64, bg_r: i64, bg_g: i64, bg_b: i64,
        bgv0: u32, bgv1: u32, bgv2: u32) -> i64 {
    var p = hi_b;
    while p - 12 >= lo_b {
        let s = fb[p - 12..p];
        if pixel_word(s, 0) != bgv0 || pixel_word(s, 4) != bgv1 || pixel_word(s, 8) != bgv2 { break; }
        p -= 12;
    }
    while p - 3 >= lo_b {
        if (fb[p - 3] as i64) != bg_r || (fb[p - 2] as i64) != bg_g || (fb[p - 1] as i64) != bg_b { break; }
        p -= 3;
    }
    return p;
}

fn encode_fb_band_tiled(es: Es&, band_idx: i64, band_count: i64, start: i64, end: i64, row_stride: i64,
        is_last: bool, empty_row_adler: i64) -> i64 {
    let h = end - start;
    let w = es.pw;
    let stride = w * 3;
    if h <= 0 || h > 24 || w < 256 || h * stride > 262144 {
        return encode_fb_band(es, start, end, row_stride, is_last, empty_row_adler);
    }
    var tx0s: i64[8] = [0; 8];
    var tx1s: i64[8] = [0; 8];
    for t in 8 { tx0s[t] = (t * w) / 8; tx1s[t] = ((t + 1) * w) / 8; }
    var dirty_mask: i64 = 0;
    for d in es.frame_damage.len {
        let r = es.frame_damage[d];
        if r.bottom <= start || r.y >= end { continue; }
        for t in 8 {
            if r.x < tx1s[t] && r.end > tx0s[t] { dirty_mask |= (1 << t); }
        }
    }
    if dirty_mask == 255 {
        // A completely repainted band can become sparse again. Reuse its
        // slot and invalidate all row matches instead of losing one of the
        // bounded slots every time an object crosses the viewport.
        if band_idx < es.tile_band_slot.len {
            let at = es.tile_band_slot[band_idx] as i64;
            if at >= 0 { for j in 192 { es.tile_rows[at * 192 + j].nbits = -2; } }
        }
        return encode_fb_band(es, start, end, row_stride, is_last, empty_row_adler);
    }
    if es.tile_band_slot.len != band_count {
        es.tile_band_slot.clear();
        es.tile_band_slot.resize(band_count, -1);
    }
    var slot = es.tile_band_slot[band_idx] as i64;
    if slot < 0 {
        let next_slot = es.tile_rows.len / 192;
        if next_slot >= 48 {
            return encode_fb_band(es, start, end, row_stride, is_last, empty_row_adler);
        }
        es.tile_rows.resize((next_slot + 1) * 192, BandTileRow {});
        es.tile_band_slot[band_idx] = next_slot as i32;
        slot = next_slot;
    }
    let slot_base = slot * 192;
    for t in 8 {
        if (dirty_mask & (1 << t)) != 0 {
            for dy in h { es.tile_rows[slot_base + dy * 8 + t].nbits = -2; }
        }
    }

    let bg = es.frame_key[5] as! i64;
    let bg_r = (bg >> 24) & 255;
    let bg_g = (bg >> 16) & 255;
    let bg_b = (bg >> 8) & 255;
    let bg_t = bg_r + bg_g + bg_b;
    let bg_w1 = 3 * bg_r + 2 * bg_g + bg_b;
    let bg_gray = bg_r == bg_g && bg_g == bg_b;
    let bgv0: u32 = (bg_r as u32) | ((bg_g as u32) << 8) | ((bg_b as u32) << 16) | ((bg_r as u32) << 24);
    let bgv1: u32 = (bg_g as u32) | ((bg_b as u32) << 8) | ((bg_r as u32) << 16) | ((bg_g as u32) << 24);
    let bgv2: u32 = (bg_b as u32) | ((bg_r as u32) << 8) | ((bg_g as u32) << 16) | ((bg_b as u32) << 24);
    let at_start = es.zout.len;
    let total_n = h * row_stride;
    let stored_budget = total_n + 5 * ((total_n + 65534) / 65535);

    var row_lo: i32[24] = [0; 24];
    var row_hi: i32[24] = [0; 24];
    if es.frame_ready {
        for dy in h { row_lo[dy] = w as! i32; row_hi[dy] = 0; }
        for k in es.frame_layers.len {
            let r = es.frame_layers[k].tight;
            if r.x >= r.end || r.bottom <= start || r.y >= end { continue; }
            let rx0 = max(0, r.x) as! i32;
            let rx1 = min(w, r.end) as! i32;
            if rx1 <= rx0 { continue; }
            let d0 = max(0, r.y - start);
            let d1 = min(h, r.bottom - start);
            for dy in d0..d1 {
                if rx0 < row_lo[dy] { row_lo[dy] = rx0; }
                if rx1 > row_hi[dy] { row_hi[dy] = rx1; }
            }
        }
    }

    var out: u8[4096] = [0; 4096];
    var out_n: i64 = 0;
    var acc: u64 = if is_last { 3 } else { 2 };
    var nb: i64 = 3;
    var tout: u8[4096] = [0; 4096];

    var r258_val: u64 = 0;
    var r258_nb: i64 = 0;
    var rd_val: u64 = 0;
    var rd_nb: i64 = 0;
    if row_stride > 0 && row_stride <= 32768 {
        let dv, dn = dist_pack(row_stride);
        rd_val = dv; rd_nb = dn;
        r258_val = 0xA3 | (dv << 8);
        r258_nb = 8 + dn;
    }

    if fb_zgen >= 254 {
        for zi in 8192 { fb_zhash[zi] = 0; }
        fb_zgen = 1;
    }
    let gen = fb_zgen;
    fb_zgen += 1;

    let fb = es.fb[start * stride..end * stride];
    let bg_row_s1 = w * bg_t;
    let bg_row_s2 = 3 * ((w * (w - 1)) / 2) * bg_t + w * bg_w1;
    var s1: i64 = 1;
    var s2: i64 = 0;
    let lit0 = Z_LIT[0] as u64;
    let lit0_v = lit0 & 4095;
    let lit0_n = (lit0 >> 12) as! i64;

    var dy: i64 = 0;
    while dy < h {
        let sx0 = row_lo[dy] as i64;
        let sx1 = row_hi[dy] as i64;
        if sx1 <= sx0 {
            var rep: i64 = 1;
            while dy + rep < h && row_hi[dy + rep] <= row_lo[dy + rep] { rep += 1; }
            for _ in rep {
                s2 += s1;
                s2 += 3 * w * s1 + bg_row_s2;
                s1 += bg_row_s1;
            }
            if w >= 32 || r258_nb <= 0 {
                for _ in rep {
                    acc |= lit0_v << (nb as! u64); nb += lit0_n;
                    drain_word(es.zout, out, out_n, acc, nb);
                    emit_solid_rgb(es.zout, out[..], out_n, acc, nb, bg, w, 0);
                }
            } else {
                acc |= lit0_v << (nb as! u64); nb += lit0_n;
                drain_word(es.zout, out, out_n, acc, nb);
                emit_solid_rgb(es.zout, out[..], out_n, acc, nb, bg, w, 0);
                if rep > 1 {
                    emit_dist_run(es.zout, out[..], out_n, acc, nb, (rep - 1) * row_stride, r258_val, r258_nb, rd_val, rd_nb);
                }
            }
            dy += rep;
            continue;
        }

        // Filter byte 0.
        s2 += s1;
        acc |= lit0_v << (nb as! u64); nb += lit0_n;
        drain_word(es.zout, out, out_n, acc, nb);

        let row_base = dy * stride;
        let has_prev = dy > 0 && r258_nb > 0;
        for t in 8 {
            let tx0 = tx0s[t];
            let tx1 = tx1s[t];
            let tw = tx1 - tx0;
            let tlen = tw * 3;
            let ent_idx = slot_base + dy * 8 + t;
            let ent = es.tile_rows[ent_idx];
            if (dirty_mask & (1 << t)) == 0 && ent.nbits >= -1 {
                if ent.nbits == -1 {
                    s2 += tlen * s1 + 3 * ((tw * (tw - 1)) / 2) * bg_t + tw * bg_w1;
                    s1 += tw * bg_t;
                    emit_solid_rgb(es.zout, out[..], out_n, acc, nb, bg, tw, -1);
                } else {
                    s2 += tlen * s1 + ent.s2;
                    s1 += ent.s1 as i64;
                    let t_at = ent.at as i64;
                    let t_end = t_at + (((ent.nbits as i64) + 7) >> 3);
                    replay_tile_bits(es.zout, out[..], out_n, acc, nb, es.tile_bits[t_at..t_end], ent.nbits as i64);
                }
                continue;
            }
            let col_b0 = tx0 * 3;
            let col_b1 = tx1 * 3;
            let tb0 = row_base + col_b0;
            let tb1 = row_base + col_b1;
            var lbytes: i64 = 0;
            if tx0 >= sx1 || tx1 <= sx0 {
                lbytes = tlen;
            } else if (fb[tb0] as i64) == bg_r && (fb[tb0 + 1] as i64) == bg_g && (fb[tb0 + 2] as i64) == bg_b {
                if bg_gray { lbytes = (rle1_len(fb, tb0, tb1, bg_r as u64) / 3) * 3; }
                else if tb0 + 4 <= tb1 && pixel_word(fb[tb0..tb0 + 4], 0) == bgv0 { lbytes = (rle3_len(fb, tb0, tb1, bgv0) / 3) * 3; }
                else { lbytes = 3; }
            }
            if lbytes >= tlen {
                s2 += tlen * s1 + 3 * ((tw * (tw - 1)) / 2) * bg_t + tw * bg_w1;
                s1 += tw * bg_t;
                emit_solid_rgb(es.zout, out[..], out_n, acc, nb, bg, tw, -1);
                if (dirty_mask & (1 << t)) == 0 {
                    es.tile_rows[ent_idx] = BandTileRow { at: 0, nbits: -1, s1: 0, s2: 0 };
                }
                continue;
            }
            let nb0 = tb0 + lbytes;
            let nb1 = trim_bg_right(fb, nb0, tb1, bg_r, bg_g, bg_b, bgv0, bgv1, bgv2);
            let lpx = lbytes / 3;
            let rpx = (tb1 - nb1) / 3;
            if (dirty_mask & (1 << t)) == 0 && es.tile_bits.len < 262144 {
                var cs1: i64 = 0;
                var cs2: i64 = 0;
                let t_at = es.tile_bits.len;
                var t_on: i64 = 0;
                var t_acc: u64 = 0;
                var t_nb: i64 = 0;
                if lpx > 0 {
                    cs2 += 3 * ((lpx * (lpx - 1)) / 2) * bg_t + lpx * bg_w1;
                    cs1 += lpx * bg_t;
                    emit_solid_rgb(es.tile_bits, tout[..], t_on, t_acc, t_nb, bg, lpx, -1);
                }
                cs1, cs2 = adler_acc(fb[nb0..nb1], cs1, cs2);
                t_on, t_acc, t_nb = encode_fb_span(es.tile_bits, tout[..], t_on, t_acc, t_nb,
                    fb, nb0, nb1, col_b0, col_b1, stride, dy, nb0, -1, has_prev, gen,
                    r258_val, r258_nb, rd_val, rd_nb);
                if rpx > 0 {
                    cs2 += 3 * rpx * cs1 + 3 * ((rpx * (rpx - 1)) / 2) * bg_t + rpx * bg_w1;
                    cs1 += rpx * bg_t;
                    emit_solid_rgb(es.tile_bits, tout[..], t_on, t_acc, t_nb, bg, rpx, -1);
                }
                if t_on > 0 { es.tile_bits.append(tout[0..t_on]); }
                var racc = t_acc;
                var rnb = t_nb;
                while rnb >= 8 {
                    es.tile_bits.push((racc & 255) as! u8);
                    racc >>= 8; rnb -= 8;
                }
                let nbits = (es.tile_bits.len - t_at) * 8 + rnb;
                if rnb > 0 { es.tile_bits.push((racc & (((1 as u64) << (rnb as! u64)) - 1)) as! u8); }
                s2 += tlen * s1 + cs2;
                s1 += cs1;
                es.tile_rows[ent_idx] = BandTileRow { at: t_at as i32, nbits: nbits as i32, s1: cs1 as i32, s2: cs2 };
                replay_tile_bits(es.zout, out[..], out_n, acc, nb, es.tile_bits[t_at..es.tile_bits.len], nbits);
            } else {
                if lpx > 0 {
                    s2 += 3 * lpx * s1 + 3 * ((lpx * (lpx - 1)) / 2) * bg_t + lpx * bg_w1;
                    s1 += lpx * bg_t;
                    emit_solid_rgb(es.zout, out[..], out_n, acc, nb, bg, lpx, -1);
                }
                s1, s2 = adler_acc(fb[nb0..nb1], s1, s2);
                out_n, acc, nb = encode_fb_span(es.zout, out[..], out_n, acc, nb,
                    fb, nb0, nb1, col_b0, col_b1, stride, dy, nb0, -1, has_prev, gen,
                    r258_val, r258_nb, rd_val, rd_nb);
                if rpx > 0 {
                    s2 += 3 * rpx * s1 + 3 * ((rpx * (rpx - 1)) / 2) * bg_t + rpx * bg_w1;
                    s1 += rpx * bg_t;
                    emit_solid_rgb(es.zout, out[..], out_n, acc, nb, bg, rpx, -1);
                }
            }
        }
        if (es.zout.len - at_start + out_n) >= stored_budget {
            es.zout.resize(at_start);
            return -1;
        }
        dy += 1;
    }

    nb += 7;
    if !is_last { nb += 3; }
    while nb >= 8 { out[out_n] = (acc & 255) as! u8; out_n += 1; acc >>= 8; nb -= 8; }
    if nb > 0 { out[out_n] = (acc & 255) as! u8; out_n += 1; }
    if !is_last { out[out_n] = 0; out[out_n + 1] = 0; out[out_n + 2] = 255; out[out_n + 3] = 255; out_n += 4; }
    if out_n > 0 { es.zout.append(out[0..out_n]); }
    if es.zout.len - at_start > stored_budget {
        es.zout.resize(at_start);
        return -1;
    }
    return ((s2 % 65521) << 16) | (s1 % 65521);
}

fn encode_fb_band(es: Es&, start: i64, end: i64, row_stride: i64, is_last: bool,
        empty_row_adler: i64) -> i64 {
    let h = end - start;
    let w = es.pw;
    let stride = w * 3;
    if h <= 0 || h > 31 || h * stride > 262144 { return -1; }
    let bg = es.frame_key[5] as! i64;
    let bg_r = (bg >> 24) & 255;
    let bg_g = (bg >> 16) & 255;
    let bg_b = (bg >> 8) & 255;
    let bg_t = bg_r + bg_g + bg_b;
    let bg_w1 = 3 * bg_r + 2 * bg_g + bg_b;
    let bg_gray = bg_r == bg_g && bg_g == bg_b;
    let bgv0: u32 = (bg_r as u32) | ((bg_g as u32) << 8) | ((bg_b as u32) << 16) | ((bg_r as u32) << 24);
    let bgv1: u32 = (bg_g as u32) | ((bg_b as u32) << 8) | ((bg_r as u32) << 16) | ((bg_g as u32) << 24);
    let bgv2: u32 = (bg_b as u32) | ((bg_r as u32) << 8) | ((bg_g as u32) << 16) | ((bg_b as u32) << 24);
    let at_start = es.zout.len;
    let total_n = h * row_stride;
    let stored_budget = total_n + 5 * ((total_n + 65534) / 65535);

    var row_lo: i32[32] = [0; 32];
    var row_hi: i32[32] = [0; 32];
    let use_layers = es.frame_ready && !es.band_ready && !es.span_ready;
    if use_layers {
        for dy in h { row_lo[dy] = w as! i32; row_hi[dy] = 0; }
        for k in es.frame_layers.len {
            let r = es.frame_layers[k].tight;
            if r.x >= r.end || r.bottom <= start || r.y >= end { continue; }
            let rx0 = max(0, r.x) as! i32;
            let rx1 = min(w, r.end) as! i32;
            if rx1 <= rx0 { continue; }
            let d0 = max(0, r.y - start);
            let d1 = min(h, r.bottom - start);
            for dy in d0..d1 {
                if rx0 < row_lo[dy] { row_lo[dy] = rx0; }
                if rx1 > row_hi[dy] { row_hi[dy] = rx1; }
            }
        }
    }

    // Word-level trim of leading/trailing solid bg per row.
    var any_active = false;
    for dy in h {
        var lo = if use_layers { row_lo[dy] as i64 } else { 0 };
        var hi = if use_layers { row_hi[dy] as i64 } else { w };
        if lo < hi {
            let row = (start + dy) * stride;
            let lo_b = row + lo * 3;
            let hi_b = row + hi * 3;
            var lbytes: i64 = 0;
            if (es.fb[lo_b] as i64) == bg_r && (es.fb[lo_b + 1] as i64) == bg_g && (es.fb[lo_b + 2] as i64) == bg_b {
                if bg_gray { lbytes = (rle1_len(es.fb[..], lo_b, hi_b, bg_r as u64) / 3) * 3; }
                else if lo_b + 4 <= hi_b && pixel_word(es.fb[lo_b..lo_b + 4], 0) == bgv0 { lbytes = (rle3_len(es.fb[..], lo_b, hi_b, bgv0) / 3) * 3; }
                else { lbytes = 3; }
            }
            let nlo_b = lo_b + lbytes;
            if nlo_b >= hi_b {
                lo = hi;
            } else {
                let nhi_b = trim_bg_right(es.fb[..], nlo_b, hi_b, bg_r, bg_g, bg_b, bgv0, bgv1, bgv2);
                lo = (nlo_b - row) / 3;
                hi = (nhi_b - row) / 3;
            }
        }
        row_lo[dy] = lo as! i32;
        row_hi[dy] = hi as! i32;
        if hi > lo { any_active = true; }
    }

    var out: u8[4096] = [0; 4096];
    var out_n: i64 = 0;
    var acc: u64 = if is_last { 3 } else { 2 };
    var nb: i64 = 3;

    var r258_val: u64 = 0;
    var r258_nb: i64 = 0;
    var rd_val: u64 = 0;
    var rd_nb: i64 = 0;
    if row_stride > 0 && row_stride <= 32768 {
        let dv, dn = dist_pack(row_stride);
        rd_val = dv; rd_nb = dn;
        r258_val = 0xA3 | (dv << 8);
        r258_nb = 8 + dn;
    }

    if !any_active {
        var local = empty_row_adler;
        for _ in 1..h { local = png_sum(local, empty_row_adler, row_stride); }
        let lit0 = Z_LIT[0] as u64;
        if w >= 32 || r258_nb <= 0 {
            for _ in h {
                acc |= (lit0 & 4095) << (nb as! u64); nb += (lit0 >> 12) as! i64;
                drain_word(es.zout, out, out_n, acc, nb);
                emit_solid_rgb(es.zout, out[..], out_n, acc, nb, bg, w, 0);
            }
        } else {
            acc |= (lit0 & 4095) << (nb as! u64); nb += (lit0 >> 12) as! i64;
            drain_word(es.zout, out, out_n, acc, nb);
            emit_solid_rgb(es.zout, out[..], out_n, acc, nb, bg, w, 0);
            if h > 1 {
                emit_dist_run(es.zout, out[..], out_n, acc, nb, (h - 1) * row_stride, r258_val, r258_nb, rd_val, rd_nb);
            }
        }
        nb += 7;
        if !is_last { nb += 3; }
        while nb >= 8 { out[out_n] = (acc & 255) as! u8; out_n += 1; acc >>= 8; nb -= 8; }
        if nb > 0 { out[out_n] = (acc & 255) as! u8; out_n += 1; }
        if !is_last { out[out_n] = 0; out[out_n + 1] = 0; out[out_n + 2] = 255; out[out_n + 3] = 255; out_n += 4; }
        if out_n > 0 { es.zout.append(out[0..out_n]); }
        return local;
    }

    if fb_zgen >= 254 {
        for zi in 8192 { fb_zhash[zi] = 0; }
        fb_zgen = 1;
    }
    let gen = fb_zgen;
    fb_zgen += 1;

    let fb = es.fb[start * stride..end * stride];
    let bg_row_s1 = w * bg_t;
    let bg_row_s2 = 3 * ((w * (w - 1)) / 2) * bg_t + w * bg_w1;
    var s1: i64 = 1;
    var s2: i64 = 0;
    let lit0 = Z_LIT[0] as u64;
    let lit0_v = lit0 & 4095;
    let lit0_n = (lit0 >> 12) as! i64;

    var dy: i64 = 0;
    while dy < h {
        let sx0 = row_lo[dy] as i64;
        let sx1 = row_hi[dy] as i64;
        if sx1 <= sx0 {
            var rep: i64 = 1;
            while dy + rep < h && row_hi[dy + rep] <= row_lo[dy + rep] { rep += 1; }
            for _ in rep {
                s2 += s1;
                s2 += 3 * w * s1 + bg_row_s2;
                s1 += bg_row_s1;
            }
            if w >= 32 || r258_nb <= 0 {
                for _ in rep {
                    acc |= lit0_v << (nb as! u64); nb += lit0_n;
                    drain_word(es.zout, out, out_n, acc, nb);
                    emit_solid_rgb(es.zout, out[..], out_n, acc, nb, bg, w, 0);
                }
            } else {
                acc |= lit0_v << (nb as! u64); nb += lit0_n;
                drain_word(es.zout, out, out_n, acc, nb);
                emit_solid_rgb(es.zout, out[..], out_n, acc, nb, bg, w, 0);
                if rep > 1 {
                    emit_dist_run(es.zout, out[..], out_n, acc, nb, (rep - 1) * row_stride, r258_val, r258_nb, rd_val, rd_nb);
                }
            }
            dy += rep;
            continue;
        }

        // Filter byte 0.
        s2 += s1;
        acc |= lit0_v << (nb as! u64); nb += lit0_n;
        drain_word(es.zout, out, out_n, acc, nb);

        var prev_byte: i64 = 0;
        if sx0 > 0 {
            s2 += 3 * sx0 * s1 + 3 * ((sx0 * (sx0 - 1)) / 2) * bg_t + sx0 * bg_w1;
            s1 += sx0 * bg_t;
            emit_solid_rgb(es.zout, out[..], out_n, acc, nb, bg, sx0, 0);
            prev_byte = bg_b;
        }

        let row_base = dy * stride;
        let b0 = row_base + sx0 * 3;
        let b1 = row_base + sx1 * 3;
        s1, s2 = adler_acc(fb[b0..b1], s1, s2);
        let has_prev = dy > 0 && r258_nb > 0;
        out_n, acc, nb = encode_fb_span(es.zout, out[..], out_n, acc, nb,
            fb, b0, b1, 0, stride, stride, dy, row_base, prev_byte, has_prev, gen,
            r258_val, r258_nb, rd_val, rd_nb);

        if sx1 < w {
            let gpx = w - sx1;
            s2 += 3 * gpx * s1 + 3 * ((gpx * (gpx - 1)) / 2) * bg_t + gpx * bg_w1;
            s1 += gpx * bg_t;
            let last_b = fb[b1 - 1] as i64;
            if (fb[b1 - 3] as i64) == bg_r && (fb[b1 - 2] as i64) == bg_g && last_b == bg_b {
                if bg_gray {
                    emit_dist_run(es.zout, out[..], out_n, acc, nb, gpx * 3, 0x00A3, 13, 0, 5);
                } else {
                    emit_dist_run(es.zout, out[..], out_n, acc, nb, gpx * 3, 0x08A3, 13, 0x08, 5);
                }
            } else {
                emit_solid_rgb(es.zout, out[..], out_n, acc, nb, bg, gpx, last_b);
            }
        }
        if (es.zout.len - at_start + out_n) >= stored_budget {
            es.zout.resize(at_start);
            return -1;
        }
        dy += 1;
    }

    nb += 7;
    if !is_last { nb += 3; }
    while nb >= 8 { out[out_n] = (acc & 255) as! u8; out_n += 1; acc >>= 8; nb -= 8; }
    if nb > 0 { out[out_n] = (acc & 255) as! u8; out_n += 1; }
    if !is_last { out[out_n] = 0; out[out_n + 1] = 0; out[out_n + 2] = 255; out[out_n + 3] = 255; out_n += 4; }
    if out_n > 0 { es.zout.append(out[0..out_n]); }
    if es.zout.len - at_start > stored_budget {
        es.zout.resize(at_start);
        return -1;
    }
    return ((s2 % 65521) << 16) | (s1 % 65521);
}
fn ipix_row_eq(ipix: const u8[:], a: i64, b: i64, bytes: i64) -> bool {
    let sa = ipix[a..a + bytes];
    let sb = ipix[b..b + bytes];
    var i: i64 = 0;
    while i + 32 <= bytes {
        let qa = sa[i..i + 32];
        let qb = sb[i..i + 32];
        if ((pixel_pair(qa, 0) ^ pixel_pair(qb, 0)) |
            (pixel_pair(qa, 8) ^ pixel_pair(qb, 8)) |
            (pixel_pair(qa, 16) ^ pixel_pair(qb, 16)) |
            (pixel_pair(qa, 24) ^ pixel_pair(qb, 24))) != 0 { return false; }
        i += 32;
    }
    while i + 8 <= bytes {
        if pixel_pair(sa[i..i + 8], 0) != pixel_pair(sb[i..i + 8], 0) { return false; }
        i += 8;
    }
    while i < bytes {
        if sa[i] != sb[i] { return false; }
        i += 1;
    }
    return true;
}

fn ipix_trim_right(ipix: const u8[:], off: i64, w: i64) -> i64 {
    let s = ipix[off..off + w * 4];
    var x = w;
    while x >= 8 {
        let q = s[(x - 8) * 4..x * 4];
        if (pixel_pair(q, 0) | pixel_pair(q, 8) | pixel_pair(q, 16) | pixel_pair(q, 24)) != 0 { break; }
        x -= 8;
    }
    while x >= 2 {
        if pixel_pair(s[(x - 2) * 4..x * 4], 0) != 0 { break; }
        x -= 2;
    }
    while x > 0 && s[x * 4 - 1] == 0 { x -= 1; }
    return x;
}

// Direct row-by-row encoder for span_ready bands. Tracks a per-row 2-segment
// solid tail [active_w..mid_end) + [mid_end..w) so wide solid backgrounds and
// untouched margins are handled in O(1) for both Adler-32 and Deflate without
// materializing a full 184 KiB band buffer. Returns band Adler-32, or -1 to fall back.
fn encode_span_band(es: Es&, start: i64, end: i64, row_stride: i64, is_last: bool,
        empty_row_adler: i64, span_lo: i64, span_hi: i64) -> i64 {
    let h = end - start;
    if h > 48 { return -1; }
    let w = es.pw;
    let bg = es.span_bg;
    let at_start = es.zout.len;
    let total_n = h * row_stride;
    let stored_budget = total_n + 5 * ((total_n + 65534) / 65535);

    var bspans: i32[512] = [0; 512];
    var bn: i64 = 0;
    var row_flags: u8[48] = [0; 48];
    var row_active: i32[48] = [0; 48];
    var row_mid_end: i32[48] = [0; 48];
    var row_mid_col: i64[48] = [0; 48];
    var row_bg_cov: i32[48] = [0; 48];
    for dy in h { row_mid_col[dy] = bg; }
    for si in span_lo..span_hi {
        let op = es.spans[si];
        let r = op.ink;
        let y0 = max(start, r.y);
        let y1 = min(end, r.bottom);
        if y1 <= y0 { continue; }
        if bn == 512 { return -1; }
        bspans[bn] = si as! i32;
        bn += 1;
        let d0 = y0 - start;
        let d1 = y1 - start;
        let rx0 = r.x as! i32;
        let rx1 = r.end as! i32;
        if op.mask < 0 && op.image < 0 {
            row_flags[d0] = row_flags[d0] | 2;
            if d1 < h { row_flags[d1] = row_flags[d1] | 2; }
            let c = op.color;
            for dy in d0..d1 {
                if rx0 == 0 && rx1 > row_bg_cov[dy] { row_bg_cov[dy] = rx1; }
                if rx1 >= row_mid_end[dy] {
                    row_active[dy] = rx0;
                    if c == bg {
                        row_mid_end[dy] = rx0;
                        row_mid_col[dy] = bg;
                    } else {
                        row_mid_end[dy] = rx1;
                        row_mid_col[dy] = c;
                    }
                } else if rx1 > row_active[dy] {
                    row_active[dy] = rx1;
                }
            }
        } else {
            for dy in d0..d1 {
                row_flags[dy] = row_flags[dy] | 1;
                if rx1 > row_active[dy] {
                    row_active[dy] = rx1;
                    if rx1 > row_mid_end[dy] { row_mid_end[dy] = rx1; }
                }
            }
        }
    }

    let bg_r = (bg >> 24) & 255;
    let bg_g = (bg >> 16) & 255;
    let bg_b = (bg >> 8) & 255;

    var out: u8[4096] = [0; 4096];
    var out_n: i64 = 0;
    var acc: u64 = if is_last { 3 } else { 2 };
    var nb: i64 = 3;

    let rd_val, rd_nb = dist_pack(row_stride);
    let r258_val: u64 = 0xA3 | (rd_val << 8);
    let r258_nb: i64 = 8 + rd_nb;

    // A band with no spans needs only the canvas color.
    if bn == 0 {
        var local = empty_row_adler;
        for _ in 1..h { local = png_sum(local, empty_row_adler, row_stride); }
        let lit0 = Z_LIT[0] as u64;
        if w >= 32 {
            for _ in h {
                acc |= (lit0 & 4095) << (nb as! u64); nb += (lit0 >> 12) as! i64;
                drain_word(es.zout, out, out_n, acc, nb);
                emit_solid_rgb(es.zout, out[..], out_n, acc, nb, bg, w, 0);
            }
        } else {
            acc |= (lit0 & 4095) << (nb as! u64); nb += (lit0 >> 12) as! i64;
            emit_solid_rgb(es.zout, out[..], out_n, acc, nb, bg, w, 0);
            if h > 1 {
                emit_dist_run(es.zout, out[..], out_n, acc, nb, (h - 1) * row_stride, r258_val, r258_nb, rd_val, rd_nb);
            }
        }
        nb += 7;
        if !is_last { nb += 3; }
        while nb >= 8 { out[out_n] = (acc & 255) as! u8; out_n += 1; acc >>= 8; nb -= 8; }
        if nb > 0 { out[out_n] = (acc & 255) as! u8; out_n += 1; }
        if !is_last { out[out_n] = 0; out[out_n + 1] = 0; out[out_n + 2] = 255; out[out_n + 3] = 255; out_n += 4; }
        if out_n > 0 { es.zout.append(out[0..out_n]); }
        return local;
    }

    // Alternate between two rows so the previous row stays available.
    if es.zin.len < row_stride * 2 { es.zin.resize(row_stride * 2, 0); }
    let ht = es.zhash[0..ZHASH_LEN];
    var local: i64 = 1;
    var prev_row_adler: i64 = 1;
    var prev_solid_ok = false;
    var prev_solid_mid: i64 = -1;
    var prev_solid_col: i64 = 0;
    var cur_slot: i64 = 0;
    var prev_valid = false;
    var prev_active_len: i64 = 0;
    var prev_active_w: i64 = -1;
    var prev_mid_end: i64 = -1;
    var prev_mid_col: i64 = 0;

    var dy: i64 = 0;
    while dy < h {
        let active_w = row_active[dy] as i64;
        let mid_end = row_mid_end[dy] as i64;
        let mid_col = row_mid_col[dy];

        // Pure 1- or 2-segment solid row: O(1) Adler-32 + O(1) RLE (13 bits/258B,
        // smaller and as fast as repeating the previous row at dist = row_stride).
        if active_w == 0 {
            var ra: i64 = 1;
            if prev_solid_ok && mid_end == prev_solid_mid && mid_col == prev_solid_col {
                ra = prev_row_adler;
            } else if mid_end == 0 {
                ra = empty_row_adler;
            } else {
                ra = adler_rgb_repeat(65537, (mid_col >> 24) & 255, (mid_col >> 16) & 255, (mid_col >> 8) & 255, mid_end);
                if mid_end < w { ra = adler_rgb_repeat(ra, bg_r, bg_g, bg_b, w - mid_end); }
            }
            local = png_sum(local, ra, row_stride);
            prev_row_adler = ra;
            prev_solid_ok = true;
            prev_solid_mid = mid_end;
            prev_solid_col = mid_col;
            prev_valid = false;

            let lit0 = Z_LIT[0] as u64;
            acc |= (lit0 & 4095) << (nb as! u64); nb += (lit0 >> 12) as! i64;
            drain_word(es.zout, out, out_n, acc, nb);
            var prev_b: i64 = 0;
            if mid_end > 0 {
                emit_solid_rgb(es.zout, out[..], out_n, acc, nb, mid_col, mid_end, prev_b);
                prev_b = (mid_col >> 8) & 255;
            }
            if mid_end < w {
                emit_solid_rgb(es.zout, out[..], out_n, acc, nb, bg, w - mid_end, prev_b);
            }
            dy += 1;
            continue;
        }
        prev_solid_ok = false;

        // Exact deduplication of consecutive identical multi-segment solid rows.
        if dy > 0 && (row_flags[dy] & 3) == 0 && (row_flags[dy - 1] & 1) == 0 {
            var rep: i64 = 1;
            while dy + rep < h && (row_flags[dy + rep] & 3) == 0 { rep += 1; }
            for _ in rep { local = png_sum(local, prev_row_adler, row_stride); }
            emit_dist_run(es.zout, out[..], out_n, acc, nb, rep * row_stride, r258_val, r258_nb, rd_val, rd_nb);
            dy += rep;
            continue;
        }

        // Exact deduplication and transparent-tail trimming for 1:1 image/canvas rows.
        let y = start + dy;
        let orig_aw = active_w;
        let orig_me = mid_end;
        var eff_aw = active_w;
        var eff_me = mid_end;
        if bn == 1 && (row_flags[dy] & 2) == 0 {
            let op0 = es.spans[bspans[0] as i64];
            let r0 = op0.ink;
            if op0.image >= 0 && y >= r0.y && y < r0.bottom && r0.x < active_w {
                let v0 = es.span_images[op0.image];
                let m0 = es.imgs[v0.src];
                if v0.kx == 1.0 && v0.ky == 1.0 && v0.x == floor(v0.x) && v0.y == floor(v0.y) {
                    let ox = r0.x - (v0.x as! i64);
                    let oy = y - (v0.y as! i64);
                    let sw = min(r0.end, active_w) - r0.x;
                    if ox >= 0 && ox + sw <= m0.w && oy >= 0 && oy < m0.h {
                        let rb = sw * 4;
                        let c_off = m0.at + (oy * m0.w + ox) * 4;
                        if dy > 0 && prev_valid && y > r0.y && oy >= 1 &&
                           orig_aw == prev_active_w && orig_me == prev_mid_end && mid_col == prev_mid_col {
                            let p_off = m0.at + ((oy - 1) * m0.w + ox) * 4;
                            if ipix_row_eq(es.ipix[..], c_off, p_off, rb) {
                                var rep: i64 = 1;
                                while dy + rep < h && (row_flags[dy + rep] & 2) == 0 &&
                                      (row_active[dy + rep] as i64) == orig_aw &&
                                      (row_mid_end[dy + rep] as i64) == orig_me &&
                                      row_mid_col[dy + rep] == mid_col &&
                                      y + rep < r0.bottom && oy + rep < m0.h {
                                    let n_off = m0.at + ((oy + rep) * m0.w + ox) * 4;
                                    if !ipix_row_eq(es.ipix[..], n_off, p_off, rb) { break; }
                                    rep += 1;
                                }
                                for _ in rep { local = png_sum(local, prev_row_adler, row_stride); }
                                emit_dist_run(es.zout, out[..], out_n, acc, nb, rep * row_stride, r258_val, r258_nb, rd_val, rd_nb);
                                dy += rep;
                                continue;
                            }
                        }
                        if mid_end == active_w && (row_bg_cov[dy] as i64) == 0 {
                            let trimmed = ipix_trim_right(es.ipix[..], c_off, sw);
                            if trimmed == 0 {
                                local = png_sum(local, empty_row_adler, row_stride);
                                prev_row_adler = empty_row_adler;
                                prev_solid_ok = true;
                                prev_solid_mid = 0;
                                prev_solid_col = bg;
                                prev_valid = false;
                                let lit0 = Z_LIT[0] as u64;
                                acc |= (lit0 & 4095) << (nb as! u64); nb += (lit0 >> 12) as! i64;
                                drain_word(es.zout, out, out_n, acc, nb);
                                emit_solid_rgb(es.zout, out[..], out_n, acc, nb, bg, w, 0);
                                dy += 1;
                                continue;
                            }
                            if r0.x + trimmed < eff_aw {
                                eff_aw = r0.x + trimmed;
                                eff_me = eff_aw;
                            }
                        }
                    }
                }
            }
        }

        // Materialize active prefix [0..active_len) of row y into es.zin[cur_off..].
        let active_len = 1 + eff_aw * 3;
        let cur_off = cur_slot * row_stride;
        let prev_off = (1 - cur_slot) * row_stride;
        if (row_bg_cov[dy] as i64) >= eff_aw {
            es.zin[cur_off] = 0;
        } else {
            es.zin[cur_off..cur_off + active_len].copy_from(es.scan_row[0..active_len]);
        }
        for bi in bn {
            let op = es.spans[bspans[bi] as i64];
            let r = op.ink;
            if y < r.y || y >= r.bottom || r.x >= eff_aw { continue; }
            let ex = min(r.end, eff_aw);
            let at = cur_off + 1 + r.x * 3;
            let sw = ex - r.x;
            if op.image >= 0 {
                span_pixels(es, op.image, r.x, ex, y, y + 1, at, row_stride);
            } else if op.mask < 0 {
                span_rgb_row(es.zin[at..at + sw * 3], op.color, sw);
            } else {
                let source = op.mask + (y - r.y) * op.step;
                span_glyph_row(es.zin[at..at + sw * 3], es.gcov[source..source + sw], op.color, sw);
            }
        }

        // Exact Adler-32: scan [0..active_len) + O(1) mid_col + O(1) background tail.
        let src = es.zin[cur_off..cur_off + active_len];
        var ra = adler32(src);
        if eff_me > eff_aw {
            ra = adler_rgb_repeat(ra, (mid_col >> 24) & 255, (mid_col >> 16) & 255, (mid_col >> 8) & 255, eff_me - eff_aw);
        }
        if eff_me < w {
            ra = adler_rgb_repeat(ra, bg_r, bg_g, bg_b, w - eff_me);
        }
        local = png_sum(local, ra, row_stride);
        prev_row_adler = ra;

        // Encode active prefix [0..active_len) with RLE + prev-row + L1 row hash.
        let prev_src = es.zin[prev_off..prev_off + prev_active_len];
        let row_base = es.zhash_base;
        es.zhash_base += active_len + 1;
        var i: i64 = 0;
        var miss: i64 = 0;
        let n4 = active_len - 4;
        while i <= n4 {
            let sq = src[i..i + 4];
            let v = pixel_word(sq, 0);
            if ((v ^ (v >> 24)) & 255) == 0 {
                if ((v ^ (v >> 8)) & 0x00FFFFFF) == 0 {
                    let b0 = (v & 255) as i64;
                    if i == 0 || (src[i - 1] as i64) != b0 {
                        let lit = Z_LIT[b0] as u64;
                        acc |= (lit & 4095) << (nb as! u64); nb += (lit >> 12) as! i64;
                        drain_word(es.zout, out, out_n, acc, nb);
                        i += 1;
                    }
                    var run = rle1_len(src, i, active_len, b0 as u64);
                    i += run;
                    miss = 0;
                    while run >= 258 {
                        acc |= (0x00A3 as u64) << (nb as! u64); nb += 13;
                        drain_word(es.zout, out, out_n, acc, nb);
                        run -= 258;
                    }
                    if run >= 3 {
                        let lp = Z_LEN[run] as u64; let lnb = (lp >> 16) as! i64;
                        acc |= (lp & 65535) << (nb as! u64); nb += lnb + 5;
                        drain_word(es.zout, out, out_n, acc, nb);
                    } else if run > 0 { i -= run; }
                    continue;
                }
                if i >= 3 {
                    let p3 = src[i - 3..i + 1];
                    if v == (pixel_word(p3, 0)) {
                        var run = rle3_len(src, i, active_len, v);
                        i += run;
                        miss = 0;
                        while run >= 258 {
                            acc |= (0x08A3 as u64) << (nb as! u64); nb += 13;
                            drain_word(es.zout, out, out_n, acc, nb);
                            run -= 258;
                        }
                        if run >= 3 {
                            let lp = Z_LEN[run] as u64; let lnb = (lp >> 16) as! i64;
                            acc |= ((lp & 65535) | ((0x08 as u64) << (lnb as! u64))) << (nb as! u64); nb += lnb + 5;
                            drain_word(es.zout, out, out_n, acc, nb);
                        } else if run > 0 { i -= run; }
                        continue;
                    }
                }
            }
            if prev_valid && i + 4 <= prev_active_len {
                let pq = prev_src[i..i + 4];
                if v == (pixel_word(pq, 0)) {
                    var run = match_length(prev_src, src, i, i, min(active_len, prev_active_len) - i, 4);
                    i += run;
                    miss = 0;
                    while run >= 258 {
                        acc |= r258_val << (nb as! u64); nb += r258_nb;
                        drain_word(es.zout, out, out_n, acc, nb);
                        run -= 258;
                    }
                    if run >= 4 {
                        let lp = Z_LEN[run] as u64; let lnb = (lp >> 16) as! i64;
                        acc |= ((lp & 65535) | (rd_val << (lnb as! u64))) << (nb as! u64); nb += lnb + rd_nb;
                        drain_word(es.zout, out, out_n, acc, nb);
                    } else if run > 0 { i -= run; }
                    continue;
                }
            }
            let h_idx = ((v * 2654435761) >> ZHASH_SHIFT) as i64;
            let at = (ht[h_idx] as i64) - row_base;
            ht[h_idx] = (row_base + i) as! i32;
            if at >= 0 && i - at <= 32768 {
                let aq = src[at..at + 4];
                if pixel_word(aq, 0) == v {
                    let limit = min(258, active_len - i);
                    var l: i64 = 4;
                    if limit >= 8 {
                        let a8 = src[at..at + 8];
                        let b8 = src[i..i + 8];
                        let aw = pixel_pair(a8, 0);
                        let bw = pixel_pair(b8, 0);
                        let d8 = aw ^ bw;
                        if d8 != 0 { l = ctz(d8) >> 3; }
                        else { l = match_length(src, src, at, i, limit, 8); }
                    } else {
                        while l < limit && src[at + l] == src[i + l] { l += 1; }
                    }
                    let lp = Z_LEN[l] as u64; let lnb = (lp >> 16) as! i64;
                    let dv, dn = dist_pack(i - at);
                    acc |= ((lp & 65535) | (dv << (lnb as! u64))) << (nb as! u64); nb += lnb + dn;
                    drain_word(es.zout, out, out_n, acc, nb);
                    i += l;
                    miss = 0;
                    continue;
                }
            }
            miss += 1;
            if miss < 16 {
                let lit = Z_LIT[(v & 255) as i64] as u64;
                acc |= (lit & 4095) << (nb as! u64); nb += (lit >> 12) as! i64;
                drain_word(es.zout, out, out_n, acc, nb);
                i += 1;
            } else {
                let step = min(min(24, miss >> 3), active_len - i);
                let chunk = src[i..i + step];
                var k: i64 = 0;
                while k + 3 <= step {
                    let s3 = chunk[k..k + 3];
                    const for <J> in [0, 1, 2] {
                        let lit = Z_LIT[s3[J] as i64] as u64;
                        acc |= (lit & 4095) << (nb as! u64); nb += (lit >> 12) as! i64;
                    }
                    drain_word(es.zout, out, out_n, acc, nb);
                    k += 3;
                }
                while k < step {
                    let lit = Z_LIT[chunk[k] as i64] as u64;
                    acc |= (lit & 4095) << (nb as! u64); nb += (lit >> 12) as! i64;
                    drain_word(es.zout, out, out_n, acc, nb);
                    k += 1;
                }
                i += step;
            }
        }
        while i < active_len {
            let lit = Z_LIT[src[i] as i64] as u64;
            acc |= (lit & 4095) << (nb as! u64); nb += (lit >> 12) as! i64;
            drain_word(es.zout, out, out_n, acc, nb);
            i += 1;
        }
        // Emit 2-segment solid tail [eff_aw..eff_me) + [eff_me..w) in O(1).
        var prev_b = src[active_len - 1] as i64;
        if eff_me > eff_aw {
            emit_solid_rgb(es.zout, out[..], out_n, acc, nb, mid_col, eff_me - eff_aw, prev_b);
            prev_b = (mid_col >> 8) & 255;
        }
        if eff_me < w {
            emit_solid_rgb(es.zout, out[..], out_n, acc, nb, bg, w - eff_me, prev_b);
        }
        if (es.zout.len - at_start + out_n) >= stored_budget {
            es.zout.resize(at_start);
            return -1;
        }
        prev_valid = true;
        prev_active_len = active_len;
        prev_active_w = orig_aw;
        prev_mid_end = orig_me;
        prev_mid_col = mid_col;
        cur_slot = 1 - cur_slot;
        dy += 1;
    }

    nb += 7;
    if !is_last { nb += 3; }
    while nb >= 8 { out[out_n] = (acc & 255) as! u8; out_n += 1; acc >>= 8; nb -= 8; }
    if nb > 0 { out[out_n] = (acc & 255) as! u8; out_n += 1; }
    if !is_last { out[out_n] = 0; out[out_n + 1] = 0; out[out_n + 2] = 255; out[out_n + 3] = 255; out_n += 4; }
    if out_n > 0 { es.zout.append(out[0..out_n]); }
    if es.zout.len - at_start > stored_budget {
        es.zout.resize(at_start);
        return -1;
    }
    return local;
}
fn prepare_span_row(es: Es&) {
    let row_stride = es.pw * 3 + 1;
    if es.scan_row.len != row_stride || es.scan_row_bg != es.span_bg {
        es.scan_row.resize(row_stride, 0);
        es.scan_row[0] = 0;
        span_rgb(es.scan_row, 1, es.span_bg, es.pw, row_stride, 1);
        es.scan_row_bg = es.span_bg;
    }
}
fn clear_png_bands(es: Es&) {
    es.png_bands.clear();
    es.png_saved.clear();
    es.png_b64.clear();
    es.png_b64_ok = false;
    es.band_has_prev = false;
    es.tile_band_slot.clear();
    es.tile_rows.clear();
    es.tile_bits.clear();
}
fn png_bands_strip(es: Es&) {
    let stride = 3 * es.pw;
    let row_stride = stride + 1;
    let rows = band_rows(stride);
    let count = (es.ph + rows - 1) / rows;
    let bg = es.band_bg;
    let empty_row_adler = adler_rgb_repeat(65537, (bg >> 24) & 255, (bg >> 16) & 255, (bg >> 8) & 255, es.pw);
    let prev = es.band_prev_ok && es.png_bands.len == count;
    if !prev { clear_png_bands(es); }
    let align_bands = count >= 2;
    es.zout.clear();
    es.zout.push(0x78);
    es.zout.push(0x01);
    band_dictionary(es, es.ph * (row_stride + 1) + count);
    let idat_hdr: u8[6] = [73, 68, 65, 84, 0x78, 0x01];
    var idat_crc = crc_of(idat_hdr[..]);
    var sum: i64 = 1;
    var reused = false;
    for i in count {
        let start = i * rows;
        let end = min(start + rows, es.ph);
        let bh = end - start;
        let n = bh * row_stride;
        let at = es.zout.len;
        var local: i64 = 1;
        var band_crc: i64 = 0;
        var b64_at: i32 = -1;
        var b64_end: i32 = 0;
        var b64_cap: i32 = 0;
        if prev && !es.band_dirty[i] {
            reused = true;
            let item = es.png_bands[i];
            local = item.sum;
            band_crc = item.crc as i64;
            b64_at = item.b64_at;
            b64_end = if item.b64_end == -2 { 0 } else { item.b64_end };
            b64_cap = item.b64_cap;
            es.zout.append(es.png_saved[item.at..item.end]);
        } else {
            if prev {
                let item = es.png_bands[i];
                b64_at = item.b64_at;
                b64_end = -2;
                b64_cap = item.b64_cap;
            }
            band_paint_strip(es, i, start, bh, bg);
            let direct = encode_fb_band(es, 0, bh, row_stride, end == es.ph, empty_row_adler);
            if direct >= 0 {
                local = direct;
            } else {
                es.zin.clear();
                for y in bh {
                    es.zin.push(0);
                    es.zin.append(es.fb[y*stride..(y+1)*stride]);
                }
                let band_src = es.zin[0..n];
                local = adler32(band_src);
                encode_band_fast(es, band_src, es.zhash_base, row_stride, end == es.ph);
                es.zhash_base += n + 1;
            }
            if align_bands && i + 1 < count {
                let rem = (es.zout.len - 1) % 3;
                if rem == 1 {
                    let pad5: u8[5] = [0, 0, 0, 255, 255];
                    es.zout.append(pad5[..]);
                } else if rem == 2 {
                    let pad10: u8[10] = [0, 0, 0, 255, 255, 0, 0, 0, 255, 255];
                    es.zout.append(pad10[..]);
                }
            }
            band_crc = crc_of(es.zout[at..]);
        }
        idat_crc = crc_combine(idat_crc, band_crc, es.zout.len - at);
        sum = png_sum(sum, local, n);
        let item = PngBand { at: at, end: es.zout.len, sum: local, crc: band_crc as! u32, b64_at: b64_at, b64_end: b64_end, b64_cap: b64_cap };
        if prev { es.png_bands[i] = item; }
        else { es.png_bands.push(item); }
    }
    let tr_at = es.zout.len;
    put32(es, sum);
    es.idat_crc = crc_combine(idat_crc, crc_of(es.zout[tr_at..]), 4);
    es.frame_partial = reused;
    es.fb.clear();
    es.band_ranges.clear();
    for b in count { es.band_prev_sig[b] = es.band_sig[b]; }
    es.band_has_prev = true;
    es.png_saved.clear();
    if es.zout.len <= 524288 {
        es.png_saved.append(es.zout[..]);
        es.png_b64_ok = prev && align_bands && es.png_bands.len == count;
    } else {
        es.png_bands.clear();
        es.png_b64.clear();
        es.png_b64_ok = false;
        es.band_has_prev = false;
    }
}

// Pad non-final bands with 0..2 empty stored blocks so every band
// ends at zout.len % 3 == 1, keeping per-band base64 byte-invariant.
fn pad_band(es: Es&) {
    let rem = (es.zout.len - 1) % 3;
    if rem == 1 {
        let pad5: u8[5] = [0, 0, 0, 255, 255];
        es.zout.append(pad5[..]);
    } else if rem == 2 {
        let pad10: u8[10] = [0, 0, 0, 255, 255, 0, 0, 0, 255, 255];
        es.zout.append(pad10[..]);
    }
}
fn png_bands(es: Es&) {
    let stride = 3 * es.pw;
    let row_stride = stride + 1;
    let keep = es.frame_ready;
    let rows = band_rows(stride);
    let count = (es.ph + rows - 1) / rows;
    // The span and direct-fb encoders only scan the portion of a row containing ink.
    // Reuse a single background row checksum for the rest.
    var empty_row_adler: i64 = 1;
    var band_lo: i32[128] = [0; 128];
    var band_hi: i32[128] = [0; 128];
    let prev = keep && es.frame_partial && es.png_bands.len == count;
    let bucket_spans = es.span_ready && keep && !prev && count <= 128;
    let bg = if es.span_ready { es.span_bg } else { es.frame_key[5] as! i64 };
    empty_row_adler = adler_rgb_repeat(65537, (bg >> 24) & 255, (bg >> 16) & 255, (bg >> 8) & 255, es.pw);
    if es.span_ready && keep {
        prepare_span_row(es);
        if bucket_spans {
            let sn = es.spans.len as! i32;
            for b in count { band_lo[b] = sn; band_hi[b] = 0; }
            for si in es.spans.len {
                let r = es.spans[si].ink;
                let b0 = max(0, r.y / rows);
                let b1 = min(count - 1, (r.bottom - 1) / rows);
                let s32 = si as! i32;
                let snext = (si + 1) as! i32;
                for b in b0..b1 + 1 {
                    if s32 < band_lo[b] { band_lo[b] = s32; }
                    band_hi[b] = snext;
                }
            }
        }
    }
    if !prev {
        clear_png_bands(es);
    }
    let align_bands = keep && count >= 2;
    es.zout.clear();
    es.zout.push(0x78);
    es.zout.push(0x01);
    band_dictionary(es, es.ph * (row_stride + 1) + count);
    let idat_hdr: u8[6] = [73, 68, 65, 84, 0x78, 0x01];
    var idat_crc = crc_of(idat_hdr[..]);
    var sum: i64 = 1;
    var reused = false;
    for i in count {
        let start = i * rows;
        let end = min(start + rows, es.ph);
        let n = (end - start) * row_stride;
        let at = es.zout.len;
        var local: i64 = 1;
        var band_crc: i64 = 0;
        var b64_at: i32 = -1;
        var b64_end: i32 = 0;
        var b64_cap: i32 = 0;
        if prev && !rows_changed(es, start, end) {
            reused = true;
            let item = es.png_bands[i];
            local = item.sum;
            band_crc = item.crc as i64;
            b64_at = item.b64_at;
            b64_end = if item.b64_end == -2 { 0 } else { item.b64_end };
            b64_cap = item.b64_cap;
            es.zout.append(es.png_saved[item.at..item.end]);
        } else {
            if prev {
                let item = es.png_bands[i];
                b64_at = item.b64_at;
                b64_end = -2;
                b64_cap = item.b64_cap;
            }
            var direct: i64 = -1;
            if es.span_ready && keep {
                let slo = if bucket_spans { band_lo[i] as i64 } else { 0 };
                let shi = if bucket_spans { band_hi[i] as i64 } else { es.spans.len };
                direct = encode_span_band(es, start, end, row_stride, end == es.ph, empty_row_adler, slo, shi);
            } else if !es.span_ready {
                if prev && (keep || es.frame_direct) {
                    direct = encode_fb_band_tiled(es, i, count, start, end, row_stride, end == es.ph, empty_row_adler);
                } else {
                    direct = encode_fb_band(es, start, end, row_stride, end == es.ph, empty_row_adler);
                }
            }
            if direct >= 0 {
                local = direct;
            } else {
                es.zin.clear();
                if es.span_ready && keep { span_rows(es, start, end, row_stride); }
                else {
                    for y in start..end {
                        es.zin.push(0);
                        es.zin.append(es.fb[y*stride..(y+1)*stride]);
                    }
                }
                let band_src = es.zin[0..n];
                local = adler32(band_src);
                encode_band_fast(es, band_src, es.zhash_base, row_stride, end == es.ph);
                es.zhash_base += n + 1;
            }
            if align_bands && i + 1 < count { pad_band(es); }
            band_crc = crc_of(es.zout[at..]);
        }
        idat_crc = crc_combine(idat_crc, band_crc, es.zout.len - at);
        sum = png_sum(sum, local, n);
        if keep {
            let item = PngBand { at: at, end: es.zout.len, sum: local, crc: band_crc as! u32, b64_at: b64_at, b64_end: b64_end, b64_cap: b64_cap };
            if prev { es.png_bands[i] = item; }
            else { es.png_bands.push(item); }
        }
    }
    let tr_at = es.zout.len;
    put32(es, sum);
    es.idat_crc = crc_combine(idat_crc, crc_of(es.zout[tr_at..]), 4);
    if es.span_ready && keep { es.frame_partial = reused; }
    if keep {
        es.png_saved.clear();
        if es.zout.len <= 524288 {
            es.png_saved.append(es.zout[..]);
            es.png_b64_ok = prev && align_bands && es.png_bands.len == count;
        } else {
            es.png_bands.clear();
            es.png_b64.clear();
            es.png_b64_ok = false;
        }
    } else {
        es.png_b64_ok = false;
    }
}
// Feed rows to one fixed-code block. Keep a 32 KiB dictionary and
// enough lookahead for a maximum-length match between batches.
fn png_deflate(es: Es&) {
    es.scene_capture = -1;
    es.idat_crc = -1;
    es.png_b64_ok = false;
    let nbytes = es.pw * es.ph * 3;
    if es.fa.len == 0 && es.pw <= 8192 && nbytes >= 524288 && (!es.frame_ready || nbytes <= 4194304) {
        png_bands(es);
        return;
    }
    let has_alpha = es.fa.len > 0;
    let fast_stream = has_alpha || es.pw * es.ph * 3 >= 524288;
    let bpp = if has_alpha { 4 } else { 3 };
    let row_stride = es.pw * bpp + 1;
    if fast_stream {
        es.zout.clear();
        es.zout.push(0x78);
        es.zout.push(0x01);
        band_dictionary(es, es.ph * row_stride + 1);
    } else {
        zlib_start(es);
    }
    if has_alpha { es.scan_row.resize(row_stride, 0); es.scan_row[0] = 0; }
    var b = Bits {};
    put_bits(es, b, 3, 3);
    es.zin.clear();
    var base: i64 = if fast_stream { es.zhash_base } else { 0 };
    var next: i64 = 0;
    var sum: i64 = 1;
    for y in es.ph {
        let row = es.zin.len;
        let at = y * es.pw * 3;
        if !has_alpha {
            es.zin.push(0);
            es.zin.append(es.fb[at..at + es.pw * 3]);
        } else {
            let src_rgb = es.fb[at..at + es.pw * 3];
            let src_a = es.fa[y * es.pw..(y + 1) * es.pw];
            let dst = es.scan_row[1..row_stride];
            var x: i64 = 0;
            while x + 16 <= es.pw {
                let rgb = src_rgb[x * 3..x * 3 + 48];
                let al = src_a[x..x + 16];
                let d = dst[x * 4..x * 4 + 64];
                const for <J> in [0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15] {
                    d[J * 4] = rgb[J * 3];
                    d[J * 4 + 1] = rgb[J * 3 + 1];
                    d[J * 4 + 2] = rgb[J * 3 + 2];
                    d[J * 4 + 3] = al[J];
                }
                x += 16;
            }
            while x < es.pw {
                dst[x * 4] = src_rgb[x * 3];
                dst[x * 4 + 1] = src_rgb[x * 3 + 1];
                dst[x * 4 + 2] = src_rgb[x * 3 + 2];
                dst[x * 4 + 3] = src_a[x];
                x += 1;
            }
            es.zin.append(es.scan_row[0..row_stride]);
        }
        sum = adler_update(es.zin[row..], sum);
        let n = es.zin.len;
        if n < 196608 || y + 1 == es.ph { continue; }
        if fast_stream {
            next = fixed_span_fast(es, b, base, next, n - 257, n, bpp, row_stride);
        } else {
            next = fixed_span(es, b, base, next, n - 257, n);
        }
        let drop = next - 32768;
        es.zin[0..n - drop].copy_from(es.zin[drop..n]);
        es.zin.resize(n - drop);
        next -= drop;
        base += drop;
    }
    if fast_stream {
        let _end = fixed_span_fast(es, b, base, next, es.zin.len, es.zin.len, bpp, row_stride);
        es.zhash_base = base + es.zin.len + 1;
    } else {
        let _end = fixed_span(es, b, base, next, es.zin.len, es.zin.len);
    }
    put_bits(es, b, 0, 7);
    if b.n > 0 { put_bits(es, b, 0, 8 - b.n); }
    put32(es, sum);
}
// Store the same filter-zero RGB rows used by the image encoder. Work in
// band-sized scratch space. On reverse scroll visit the bottom band first
// so overwriting a destination never destroys a later comparison source.
fn scene_scroll_rows(es: Es&, dy: i64, compare_bands: bool) -> bool, i64, i64 {
    let stride = es.pw * 3 + 1;
    let n = stride * es.ph;
    if n > 4194304 { es.scene_rows.clear(); return false, -1, 0; }
    let shift = max(dy, -dy);
    let rows = band_rows(stride - 1);
    let count = (es.ph + rows - 1) / rows;
    var same = shift > 0 && shift <= 96 && shift < es.ph && es.scene_rows.len == n;
    // After a strip the raw rows are current but no full PNG bands exist.
    // Locate changes against those rows for the first stationary edit.
    var first = if compare_bands && es.scene_rows.len == n { count } else { -1 };
    var last: i64 = 0;
    if es.span_ready { prepare_span_row(es); }
    es.scene_rows.resize(n, 0);
    for i in count {
        let start = (if dy < 0 { count - i - 1 } else { i }) * rows;
        let end = min(start + rows, es.ph);
        es.zin.clear();
        if es.span_ready { span_rows(es, start, end, stride); }
        else {
            for y in start..end {
                es.zin.push(0);
                es.zin.append(es.fb[y * (stride-1)..(y+1) * (stride-1)]);
            }
        }
        let lo = max(start, -dy);
        let hi = min(end, es.ph - dy);
        if (same || first >= 0) && lo < hi {
            let bytes = (hi - lo) * stride;
            if match_length(es.zin[..], es.scene_rows[..], (lo-start)*stride, (lo+dy)*stride, bytes, 0) != bytes {
                same = false;
                if first >= 0 { first = min(first, i); last = i + 1; }
            }
        }
        es.scene_rows[start*stride..end*stride].copy_from(es.zin[..]);
    }
    return same, first, last;
}
fn scene_encode_strip(es: Es&, dy: i64) -> bool {
    let stride = es.pw * 3 + 1;
    let n = es.scene_rows.len;
    let shift = max(dy, -dy);
    let at = if dy > 0 { n - shift * stride } else { 0 };
    let strip = es.scene_rows[at..at + shift * stride];
    es.zout.clear();
    es.zout.push(0x78);
    es.zout.push(0x01);
    band_dictionary(es, strip.len + 1);
    encode_band_fast(es, strip, es.zhash_base, stride, true);
    es.zhash_base += strip.len + 1;
    put32(es, adler32(strip));
    // png_bands uses stored or fixed Huffman blocks. A match covers at
    // most 258 bytes and costs at least 7 length + 5 distance bits. Thus
    // a full stream needs at least n / 172 bytes. Reserve 12 bytes for
    // the longer envelope and base64 rounding. Otherwise build the full PNG.
    if es.zout.len + 12 >= n / 172 { return false; }
    clear_png_bands(es);
    es.idat_crc = -1;
    return true;
}
// Every band starts a new Deflate block at a byte boundary without
// references to earlier rows. A receiver holding the preceding frame
// can use just the consecutive bands covering this frame's edits.
fn scene_band_range(es: Es&, first_hint: i64, last_hint: i64) -> i64, i64 {
    if es.png_bands.len < 2 { return 0, es.ph; }
    let stride = 3 * es.pw;
    let rows = band_rows(stride);
    var first = first_hint;
    var last = last_hint;
    if first < 0 {
        if !es.frame_partial { return 0, es.ph; }
        first = es.png_bands.len;
        for i in es.png_bands.len {
            if rows_changed(es, i * rows, (i + 1) * rows) {
                first = min(first, i);
                last = i + 1;
            }
        }
    }
    if last == 0 { return 0, 0; }
    let bottom = min(es.ph, last * rows);
    if first == 0 && bottom == es.ph { return 0, es.ph; }
    es.png_b64_ok = false;
    es.zout.resize(2); // keep the zlib header
    let idat_hdr: u8[6] = [73, 68, 65, 84, 0x78, 0x01];
    var idat_crc = crc_of(idat_hdr[..]);
    var sum: i64 = 1;
    for i in first..last {
        let band = es.png_bands[i];
        es.zout.append(es.png_saved[band.at..band.end]);
        idat_crc = crc_combine(idat_crc, band.crc as i64, band.end - band.at);
        sum = png_sum(sum, band.sum, min(rows, es.ph - i * rows) * (stride + 1));
    }
    // A band ending before the last image row has a sync flush. Finish
    // the cropped stream with a final, empty fixed-Huffman block.
    let tail_at = es.zout.len;
    if bottom != es.ph { es.zout.push(3); es.zout.push(0); }
    put32(es, sum);
    es.idat_crc = crc_combine(idat_crc, crc_of(es.zout[tail_at..]), es.zout.len - tail_at);
    return first * rows, bottom - first * rows;
}
// Repaint the changed ink, including backgrounds and overlapping spans,
// from the same opaque span list that produced this frame's saved bands.
// Neither the retained bands nor the viewport dimensions change.
fn scene_ink_patch(es: Es&, top: i64, height: i64) -> bool {
    let r = es.scene_ink;
    let w = r.end - r.x;
    let h = r.bottom - r.y;
    if !es.span_ready || !es.frame_partial || es.span_images.len != 0 || height >= es.ph ||
        r.x < 0 || r.end > es.pw || r.y < top || r.bottom > top + height ||
        w < 1 || w > 384 || w >= es.pw || h < 1 || h > 24 { return false; }
    let stride = es.pw * 3 + 1;
    let cropped = w * 3 + 1;
    es.zin.clear();
    span_rows(es, r.y, r.bottom, stride);
    var pixels: u8[>..] = [];
    for i in h {
        let start = i * stride + 1 + r.x * 3;
        pixels.push(0);
        pixels.append(es.zin[start..start + cropped - 1]);
    }
    let budget = es.zout.len;
    es.zout.resize(2); // same zlib header as the band packet
    band_dictionary(es, pixels.len + 1);
    encode_band_fast(es, pixels[..], es.zhash_base, cropped, true);
    es.zhash_base += pixels.len + 1;
    put32(es, adler32(pixels[..]));
    if es.zout.len >= budget {
        // Restore exactly the original band stream, including its CRC.
        let _top, _h = scene_band_range(es, -1, 0);
        return false;
    }
    es.idat_crc = -1;
    return true;
}
fn png_bytes(es: Es&, out_: u8[>..]&) {
    png_deflate(es);
    png_write(es, out_, es.ph);
}
fn png_write(es: Es&, out_: u8[>..]&, height: i64) {
    let sig: u8[8] = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A];
    out_.append(sig[..]);
    var head: u8[13] = [0; 13];
    for i in 4 {
        head[i] = ((es.pw >> (24 - i * 8)) & 255) as! u8;
        head[4 + i] = ((height >> (24 - i * 8)) & 255) as! u8;
    }
    head[8] = 8;
    head[9] = if es.fa.len > 0 { 6 } else { 2 };
    png_chunk(out_, "IHDR", head[..]);
    png_chunk(out_, "IDAT", es.zout[..]);
    out_.append(PNG_IEND[..]);
}
const B64_TAB: u8[64] = [
    65,66,67,68,69,70,71,72,73,74,75,76,77,78,79,80,81,82,83,84,85,86,87,88,89,90,
    97,98,99,100,101,102,103,104,105,106,107,108,109,110,111,112,113,114,115,116,117,118,119,120,121,122,
    48,49,50,51,52,53,54,55,56,57,43,47
];
var b64_pair: u16[4096] = [0; 4096];
var b64_pair_ready: bool = false;
fn b64_pair_init() {
    for i in 4096 {
        let c0 = B64_TAB[i >> 6] as u16;
        let c1 = B64_TAB[i & 63] as u16;
        b64_pair[i] = c0 | (c1 << 8);
    }
    b64_pair_ready = true;
}
fn out_base64(es: Es&, b: const u8[:]) {
    let n = b.len;
    if n == 0 { return; }
    if !b64_pair_ready { b64_pair_init(); }
    var buf: u8[16384] = [0; 16384];
    var i: i64 = 0;
    while i + 12 <= n {
        var o: i64 = 0;
        let stop = min(n - 11, i + 12288);
        while i < stop {
            let s = b[i..i + 12];
            let d = buf[o..o + 16];
            const for <K> in [0, 1, 2, 3] {
                let v = ((s[K * 3] as i64) << 16) | ((s[K * 3 + 1] as i64) << 8) | (s[K * 3 + 2] as i64);
                let p0 = b64_pair[v >> 12];
                let p1 = b64_pair[v & 4095];
                d[K * 4] = (p0 & 255) as! u8;
                d[K * 4 + 1] = (p0 >> 8) as! u8;
                d[K * 4 + 2] = (p1 & 255) as! u8;
                d[K * 4 + 3] = (p1 >> 8) as! u8;
            }
            i += 12;
            o += 16;
        }
        es.out.append(buf[0..o]);
    }
    if i < n {
        var o: i64 = 0;
        while i + 3 <= n {
            let x = b[i] as i64;
            let y = b[i + 1] as i64;
            let z = b[i + 2] as i64;
            buf[o] = B64_TAB[x >> 2];
            buf[o + 1] = B64_TAB[((x & 3) << 4) | (y >> 4)];
            buf[o + 2] = B64_TAB[((y & 15) << 2) | (z >> 6)];
            buf[o + 3] = B64_TAB[z & 63];
            i += 3;
            o += 4;
        }
        if i < n {
            let x = b[i] as i64;
            let y = if i + 1 < n { b[i + 1] as i64 } else { 0 };
            buf[o] = B64_TAB[x >> 2];
            buf[o + 1] = B64_TAB[((x & 3) << 4) | (y >> 4)];
            buf[o + 2] = if i + 1 < n { B64_TAB[(y & 15) << 2] } else { 61 };
            buf[o + 3] = 61;
            o += 4;
        }
        es.out.append(buf[0..o]);
    }
}
// Stream PNG header + IDAT body (es.zout) + CRC/IEND directly to base64
// without allocating or copying an intermediate PNG buffer.
fn out_png_base64(es: Es&, width: i64, height: i64) {
    var head: u8[41] = [
        0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A,
        0, 0, 0, 13, 73, 72, 68, 82,
        0, 0, 0, 0, 0, 0, 0, 0, 8, 2, 0, 0, 0,
        0, 0, 0, 0,
        0, 0, 0, 0, 73, 68, 65, 84
    ];
    let zlen = es.zout.len;
    for i in 4 {
        head[16 + i] = ((width >> (24 - i * 8)) & 255) as! u8;
        head[20 + i] = ((height >> (24 - i * 8)) & 255) as! u8;
        head[33 + i] = ((zlen >> (24 - i * 8)) & 255) as! u8;
    }
    if es.fa.len > 0 { head[25] = 6; }
    let ihdr_crc = crc_of(head[12..29]);
    for i in 4 { head[29 + i] = ((ihdr_crc >> (24 - i * 8)) & 255) as! u8; }
    let idat_crc = if es.idat_crc >= 0 { es.idat_crc } else { (crc_update(crc_update(0xFFFFFFFF, "IDAT"), es.zout[..]) ^ 0xFFFFFFFF) & 0xFFFFFFFF };
    var tail: u8[18] = [0; 18];
    // 41 = 39 + 2. Encode the first 39 bytes cleanly, bridge 2 bytes into zout.
    out_base64(es, head[0..39]);
    var bridge: u8[3] = [head[39], head[40], 0];
    var rem: i64 = 0;
    if zlen > 0 {
        bridge[2] = es.zout[0];
        out_base64(es, bridge[0..3]);
        if es.png_b64_ok && height == es.ph && es.png_bands.len >= 2 {
            let nb = es.png_bands.len;
            for i in 0..(nb - 1) {
                let b = es.png_bands[i];
                if b.b64_at >= 0 && b.b64_end > b.b64_at {
                    let s0 = b.b64_at as i64;
                    let s1 = b.b64_end as i64;
                    es.out.append(es.png_b64[s0..s1]);
                } else {
                    let raw_lo = if i == 0 { 1 } else { b.at };
                    let raw_hi = b.end;
                    let out_start = es.out.len;
                    out_base64(es, es.zout[raw_lo..raw_hi]);
                    if b.b64_end != -2 {
                        let blen = es.out.len - out_start;
                        if b.b64_at >= 0 && blen <= (b.b64_cap as i64) {
                            let dst_at = b.b64_at as i64;
                            es.png_b64[dst_at..dst_at + blen].copy_from(es.out[out_start..out_start + blen]);
                            es.png_bands[i].b64_end = (dst_at + blen) as! i32;
                        } else if es.png_b64.len + blen <= 393216 {
                            let dst_at = es.png_b64.len;
                            es.png_b64.append(es.out[out_start..out_start + blen]);
                            es.png_bands[i].b64_at = dst_at as! i32;
                            es.png_bands[i].b64_end = (dst_at + blen) as! i32;
                            es.png_bands[i].b64_cap = blen as! i32;
                        } else {
                            es.png_bands[i].b64_at = -1;
                            es.png_bands[i].b64_end = 0;
                            es.png_bands[i].b64_cap = 0;
                        }
                    }
                }
            }
            let last_at = es.png_bands[nb - 1].at;
            let body_len = zlen - last_at;
            let full = (body_len / 3) * 3;
            if full > 0 { out_base64(es, es.zout[last_at..last_at + full]); }
            rem = body_len - full;
            for k in rem { tail[k] = es.zout[last_at + full + k]; }
        } else {
            let body_len = zlen - 1;
            let full = (body_len / 3) * 3;
            if full > 0 { out_base64(es, es.zout[1..1 + full]); }
            rem = body_len - full;
            for k in rem { tail[k] = es.zout[1 + full + k]; }
        }
    } else {
        tail[0] = head[39];
        tail[1] = head[40];
        rem = 2;
    }
    for i in 4 { tail[rem + i] = ((idat_crc >> (24 - i * 8)) & 255) as! u8; }
    for i in 12 { tail[rem + 4 + i] = PNG_IEND[i]; }
    out_base64(es, tail[0..rem + 16]);
}
// The selection reports viewport coordinates. Convert to the same device
// space and ancestor clip as the editable box, even for cropped captures.
fn paint_caret(es: Es&, caret: Val) {
    if caret.k != VK_OBJ || es.objs[caret.r].el_len != 5 { return; }
    let n = node_of(es, el_get(es, caret.r, 0));
    if n < 0 || es.nodes[n].box < 0 { return; }
    let x = dev_x(es, el_get(es, caret.r, 1).n + es.doc_sx);
    let y = dev_y(es, el_get(es, caret.r, 2).n + es.doc_sy);
    let h = el_get(es, caret.r, 3).n * es.p_s;
    let color = el_get(es, caret.r, 4).n as! i64;
    set_clip(es, es.boxes[es.nodes[n].box].clip);
    fill_rect(es, x, y, x + max(1.0, es.p_s), y + h, color, 1.0);
}
// Inspector paint is separate from document layout. The host resolves
// each rectangle in viewport CSS pixels, including any frame offsets.
fn in_quad(x0: f64, y0: f64, x1: f64, y1: f64, x2: f64, y2: f64, x3: f64, y3: f64, px: f64, py: f64) -> bool {
    let area = (x1 - x0) * (y2 - y0) - (y1 - y0) * (x2 - x0) + (x2 - x0) * (y3 - y0) - (y2 - y0) * (x3 - x0);
    if abs_f(area) < 0.001 { return false; }
    let c0 = (x1 - x0) * (py - y0) - (y1 - y0) * (px - x0);
    let c1 = (x2 - x1) * (py - y1) - (y2 - y1) * (px - x1);
    let c2 = (x3 - x2) * (py - y2) - (y3 - y2) * (px - x2);
    let c3 = (x0 - x3) * (py - y3) - (y0 - y3) * (px - x3);
    return (c0 >= 0.0 && c1 >= 0.0 && c2 >= 0.0 && c3 >= 0.0) || (c0 <= 0.0 && c1 <= 0.0 && c2 <= 0.0 && c3 <= 0.0);
}
fn paint_overlay_quads(es: Es&, quads: Val) {
    if quads.k != VK_OBJ || es.clips.len == 0 { return; }
    set_clip(es, 0);
    var i: i64 = 0;
    let n = es.objs[quads.r].el_len;
    while i + 17 < n {
        let ox0 = dev_x(es, el_get(es, quads.r, i).n + es.doc_sx);
        let oy0 = dev_y(es, el_get(es, quads.r, i + 1).n + es.doc_sy);
        let ox1 = dev_x(es, el_get(es, quads.r, i + 2).n + es.doc_sx);
        let oy1 = dev_y(es, el_get(es, quads.r, i + 3).n + es.doc_sy);
        let ox2 = dev_x(es, el_get(es, quads.r, i + 4).n + es.doc_sx);
        let oy2 = dev_y(es, el_get(es, quads.r, i + 5).n + es.doc_sy);
        let ox3 = dev_x(es, el_get(es, quads.r, i + 6).n + es.doc_sx);
        let oy3 = dev_y(es, el_get(es, quads.r, i + 7).n + es.doc_sy);
        let has_in = el_get(es, quads.r, i + 8).n != 0.0;
        let ix0 = dev_x(es, el_get(es, quads.r, i + 9).n + es.doc_sx);
        let iy0 = dev_y(es, el_get(es, quads.r, i + 10).n + es.doc_sy);
        let ix1 = dev_x(es, el_get(es, quads.r, i + 11).n + es.doc_sx);
        let iy1 = dev_y(es, el_get(es, quads.r, i + 12).n + es.doc_sy);
        let ix2 = dev_x(es, el_get(es, quads.r, i + 13).n + es.doc_sx);
        let iy2 = dev_y(es, el_get(es, quads.r, i + 14).n + es.doc_sy);
        let ix3 = dev_x(es, el_get(es, quads.r, i + 15).n + es.doc_sx);
        let iy3 = dev_y(es, el_get(es, quads.r, i + 16).n + es.doc_sy);
        let color = el_get(es, quads.r, i + 17).n as! i64;
        i += 18;
        if (color & 255) == 0 { continue; }
        let a = ((color & 255) as f64) / 255.0;
        let x0 = max(es.cx0, floor(min(min(ox0, ox1), min(ox2, ox3))) as! i64);
        let y0 = max(es.cy0, floor(min(min(oy0, oy1), min(oy2, oy3))) as! i64);
        let x1 = min(es.cx1, ceil_f(max(max(ox0, ox1), max(ox2, ox3))) as! i64);
        let y1 = min(es.cy1, ceil_f(max(max(oy0, oy1), max(oy2, oy3))) as! i64);
        for y in y0..y1 {
            let py = (y as f64) + 0.5;
            for x in x0..x1 {
                let px = (x as f64) + 0.5;
                if !in_quad(ox0, oy0, ox1, oy1, ox2, oy2, ox3, oy3, px, py) { continue; }
                if has_in && in_quad(ix0, iy0, ix1, iy1, ix2, iy2, ix3, iy3, px, py) { continue; }
                blend(es, x, y, color, a);
            }
        }
    }
}
fn paint_overlay(es: Es&, rects: Val) {
    if rects.k != VK_OBJ || es.clips.len == 0 { return; }
    set_clip(es, 0);
    var i: i64 = 0;
    while i + 4 < es.objs[rects.r].el_len {
        let x = dev_x(es, el_get(es, rects.r, i).n + es.doc_sx);
        let y = dev_y(es, el_get(es, rects.r, i+1).n + es.doc_sy);
        let right = dev_x(es, el_get(es, rects.r, i+2).n + es.doc_sx);
        let bottom = dev_y(es, el_get(es, rects.r, i+3).n + es.doc_sy);
        let color = el_get(es, rects.r, i+4).n as! i64;
        fill_rect(es, x, y, right, bottom, color, 1.0);
        i += 5;
    }
}
recursive fn cdp_screenshot(es: Es&, id: i64, p: Val, caret: Val) {
    let profile = (param_true(es, p, "profileCast") && param(es, p, "castViewport").k == VK_OBJ) ||
        (param_true(es, p, "profileScene") && param_num(es, p, "sceneTicket", -1.0) >= 0.0);
    let begin = if profile { page_ticks(es) } else { 0 };
    let repaint_profile = profile && param_true(es, p, "profileRepaint");
    if es.hi_used {
        let had = es.hi_spans.len > 0;
        es.hi_at.clear();
        es.hi_spans.clear();
        es.hi_pe = -1;
        style_now(es);
        hook0(es, "paintHighlights");
        if had || es.hi_spans.len > 0 { es.raster_ver = -1; es.frame_ready = false; es.scene_capture = -1; }
    }
    damage_resolve(es);
    let previous = es.scene_capture;
    es.scene_capture = -1;
    let ticket = param_num(es, p, "sceneTicket", -1.0) as! i64;
    let region = ticket >= 0 && previous >= 0 && param_num(es, p, "sceneBase", -1.0) == (previous as f64);
    let transparent = es.clear_back || param_true(es, p, "omitBackground");
    let fmt = param_str(es, p, "format");
    let jpeg = fmt >= 0 && str_eq_ascii(es, fmt, "jpeg");
    let webp = fmt >= 0 && str_eq_ascii(es, fmt, "webp");
    var x = es.doc_sx;
    var y = es.doc_sy;
    var w = es.vw;
    var h = es.vh;
    var s = es.dpr;
    let c = param(es, p, "clip");
    let stream = param(es, p, "castViewport");
    var frame: i64 = 0;
    if stream.k == VK_OBJ {
        frame = capture_frame(es);
        let scale = param_num(es, stream, "scale", 1.0);
        let mw = param_num(es, stream, "maxWidth", 0.0);
        let mh = param_num(es, stream, "maxHeight", 0.0);
        x += param_num(es, stream, "x", 0.0);
        y += param_num(es, stream, "y", 0.0);
        w /= scale; h /= scale;
        let sx = if mw > 0.0 { mw / (w * s) } else { 1.0 };
        let sy = if mh > 0.0 { mh / (h * s) } else { 1.0 };
        s *= min(scale, min(sx, sy));
    }
    else if c.k == VK_OBJ {
        x = param_num(es, c, "x", 0.0);
        y = param_num(es, c, "y", 0.0);
        w = param_num(es, c, "width", w);
        h = param_num(es, c, "height", h);
        s = s * param_num(es, c, "scale", 1.0);
    }
    let pw = r0(w * s);
    let ph = r0(h * s);
    if pw < 1.0 || ph < 1.0 || pw * ph > 200000000.0 { reply_error(es, id, "Unable to capture screenshot"); return; }
    if repaint_profile { es.profile_canvas_parts = [0; 6]; }
    es.profile_canvas_paint = repaint_profile;
    es.fa.clear();
    let overlay = param(es, p, "highlightRects");
    let overlay_q = param(es, p, "highlightQuads");
    let has_overlay = overlay.k == VK_OBJ || overlay_q.k == VK_OBJ;
    es.frame_direct = !has_overlay && !transparent && !jpeg && !webp && caret.k != VK_OBJ;
    es.frame_allow = es.frame_direct && es.hi_spans.len == 0 && !param_true(es, p, "skipPartial");
    es.band_allow = es.frame_allow && !param_true(es, p, "sceneRetain");
    let ink = region && es.frame_allow && s == 1.0 && param_true(es, p, "sceneInk");
    es.scene_ink = if ink { InkRect { x: pw as! i64, y: ph as! i64 } } else { InkRect { x: -1 } };
    es.under = 255;
    let pw_i = pw as! i64;
    let ph_i = ph as! i64;
    var strip_done = false;
    if !transparent && !jpeg && !webp && !has_overlay && caret.k != VK_OBJ &&
       ticket < 0 && stream.k != VK_OBJ && s == 1.0 &&
       es.sel_lo.len == 0 && es.hi_spans.len == 0 {
        es.strip_allow = true;
        if ph_i >= 1024 && pw_i * ph_i > 1398101 { strip_done = paint_and_encode_strips(es, x, y, pw_i, ph_i); }
    }
    if !strip_done && transparent && !jpeg {
        // what differs between a black and a white canvas is transparent
        es.under = 0;
        paint(es, x, y, s, pw_i, ph_i); paint_caret(es, caret); paint_overlay(es, overlay); paint_overlay_quads(es, overlay_q);
        es.itmp.clear();
        es.itmp.append(es.fb[..]);
        es.under = 255;
        paint(es, x, y, s, pw_i, ph_i); paint_caret(es, caret); paint_overlay(es, overlay); paint_overlay_quads(es, overlay_q);
        let pixels = es.pw * es.ph;
        es.fa.resize(pixels, 0);
        let fb = es.fb[0..pixels * 3];
        let itmp = es.itmp[0..pixels * 3];
        let fa = es.fa[0..pixels];
        for i in pixels {
            let at = i * 3;
            var a = 255 - (fb[at + 1] as i64) + (itmp[at + 1] as i64);
            if a <= 0 {
                fa[i] = 0;
                fb[at] = 0; fb[at + 1] = 0; fb[at + 2] = 0;
            } else if a >= 255 {
                fa[i] = 255;
                fb[at] = itmp[at]; fb[at + 1] = itmp[at + 1]; fb[at + 2] = itmp[at + 2];
            } else {
                fa[i] = a as! u8;
                let r = UNPREMUL_RECIP[a] as i64;
                let v0 = ((itmp[at] as i64) * r) >> 16;
                let v1 = ((itmp[at + 1] as i64) * r) >> 16;
                let v2 = ((itmp[at + 2] as i64) * r) >> 16;
                fb[at] = (if v0 > 255 { 255 } else { v0 }) as! u8;
                fb[at + 1] = (if v1 > 255 { 255 } else { v1 }) as! u8;
                fb[at + 2] = (if v2 > 255 { 255 } else { v2 }) as! u8;
            }
        }
        es.itmp.clear();
    } else if !strip_done {
        es.strip_done = false;
        paint(es, x, y, s, pw_i, ph_i);
        strip_done = es.strip_done;
        if !strip_done { paint_caret(es, caret); paint_overlay(es, overlay); paint_overlay_quads(es, overlay_q); }
    }
    es.strip_allow = false;
    if has_overlay { es.frame_ready = false; es.raster_ver = -1; }
    es.profile_canvas_paint = false;
    let painted = if profile { page_ticks(es) } else { 0 };
    let paint_partial = es.frame_partial;
    var width = es.pw;
    var top: i64 = 0;
    var height = es.ph;
    var shifted = false;
    if strip_done { }
    else if jpeg { jpeg_encode(es, param_num(es, p, "quality", 80.0) as! i64); }
    else if webp {
        // Chromium reserves quality 100 and an absent quality for VP8L.
        let quality = param_num(es, p, "quality", 100.0);
        if quality >= 0.0 && quality < 100.0 && es.pw < 16384 && es.ph < 16384 {
            vp8_write(es, quality as! i64);
        } else { webp_encode(es, es.fa.len > 0); }
    }
    else if ticket >= 0 {
        let cacheable = es.frame_ready && es.fa.len == 0 && png_band_size(es.pw, es.ph);
        let retain = cacheable && s == 1.0 && param_true(es, p, "sceneRetain");
        let dy = param_num(es, p, "sceneShift", 0.0) as! i64;
        let rebuild = region && retain && dy == 0 && es.png_bands.len == 0;
        var first: i64 = -1;
        var last: i64 = 0;
        if region && retain && (dy != 0 || rebuild) {
            let same, lo, hi = scene_scroll_rows(es, dy, rebuild);
            first = lo;
            last = hi;
            shifted = same && scene_encode_strip(es, dy);
        }
        if shifted {
            top = if dy > 0 { es.ph - dy } else { 0 };
            height = max(dy, -dy);
        } else {
            if es.band_ready && es.fa.len == 0 && png_band_size(es.pw, es.ph) {
                es.scene_capture = -1;
                es.idat_crc = -1;
                es.png_b64_ok = false;
                png_bands_strip(es);
            } else {
                png_deflate(es);
            }
            if cacheable && region && dy == 0 {
                let t, h1 = scene_band_range(es, first, last);
                top = t;
                height = h1;
                if ink && !rebuild && height > 0 && scene_ink_patch(es, top, height) {
                    width = es.scene_ink.end - es.scene_ink.x;
                    top = es.scene_ink.y;
                    height = es.scene_ink.bottom - top;
                }
            }
            if retain && (!region || (dy == 0 && !rebuild)) && height > 0 {
                let _same, _lo, _hi = scene_scroll_rows(es, 0, false);
            }
        }
        if cacheable { es.scene_capture = ticket; }
        if !retain { es.scene_rows.clear(); }
    }
    else if es.band_ready && es.fa.len == 0 && png_band_size(es.pw, es.ph) {
        es.scene_capture = -1;
        es.idat_crc = -1;
        es.png_b64_ok = false;
        png_bands_strip(es);
    }
    else { png_deflate(es); }
    if es.scene_capture < 0 { es.scene_rows.clear(); }
    let encoded = if profile { page_ticks(es) } else { 0 };
    // Keep the image response data-only for the native transport.
    if param_true(es, p, "reportRaster") {
        out(es, "{\"raster\":"); out_int(es, id);
        out(es, ",\"partial\":"); out_bool(es, es.frame_partial);
        if profile {
            out(es, ",\"paintTicks\":"); out_int(es, painted - begin);
            out(es, ",\"encodeTicks\":"); out_int(es, encoded - painted);
            // These are clipped repaint bounds and live payload lengths,
            // not allocated table capacity or total process memory.
            if repaint_profile {
                let viewport_pixels = es.pw * es.ph;
                var damage_pixels = viewport_pixels;
                if paint_partial {
                    damage_pixels = 0;
                    for k in es.frame_damage.len {
                        let box = es.frame_damage[k];
                        let w = max(0, min(es.pw, box.end) - max(0, box.x));
                        let h = max(0, min(es.ph, box.bottom) - max(0, box.y));
                        damage_pixels += w * h;
                    }
                }
                out(es, ",\"paintPartial\":"); out_bool(es, paint_partial);
                out(es, ",\"damageBoundsPixels\":"); out_int(es, damage_pixels);
                out(es, ",\"viewportPixels\":"); out_int(es, viewport_pixels);
                out(es, ",\"rasterPayloadBytes\":");
                out_int(es, es.raster_rgba.len + es.raster_tags.len + es.raster_patches.len);
                out(es, ",\"pngSavedBytes\":"); out_int(es, es.png_saved.len);
                out(es, ",\"canvasParts\":[");
                for part in 6 {
                    if part > 0 { out(es, ","); }
                    out_int(es, es.profile_canvas_parts[part]);
                }
                out(es, "]");
            }
        }
        if stream.k == VK_OBJ {
            out(es, ",\"frame\":"); out_int(es, frame);
            out(es, ",\"viewport\":["); out_num(es, x); out(es, ","); out_num(es, y);
            out(es, ","); out_num(es, w); out(es, ","); out_num(es, h);
            out(es, ","); out_num(es, es.dpr); out(es, "]");
        }
        if ticket >= 0 {
            out(es, ",\"sceneTop\":"); out_int(es, top);
            out(es, ",\"sceneHeight\":"); out_int(es, height);
            if width != es.pw {
                out(es, ",\"sceneLeft\":"); out_int(es, es.scene_ink.x);
                out(es, ",\"sceneWidth\":"); out_int(es, width);
            }
            if shifted { out(es, ",\"sceneShifted\":true"); }
        }
        out(es, ",\"size\":\""); out_int(es, es.pw); out(es, "x"); out_int(es, es.ph);
        out(es, "\"}\n");
    }
    reply_open(es, id);
    out(es, "{\"data\":\"");
    if jpeg || webp { out_base64(es, es.zout[..]); }
    else if height > 0 { out_png_base64(es, width, height); }
    out(es, "\"}");
    reply_close(es);
    out_flush(es);
    let scratch_peak = max(es.fb.len, max(es.lay.len + es.zin.len + es.zout.len, es.cv_cov.len * 8 + es.acc.len * 8));
    es.capture_peak = max(es.capture_peak, scratch_peak);
    es.fa.clear();
    es.lay.clear();
    es.la.clear();
    es.zin.clear();
    es.zout.clear();
    es.cv_cov.clear();
    es.acc.clear();
    es.frame_direct = false;
    if !es.frame_ready { es.fb.clear(); }
    // Reclaim commit + first-capture scratch + pool buffers once per document
    // (after replying to the client), and whenever large scratch drops >= 8 MiB.
    if (es.doc >= 0 && es.doc != es.trimmed_doc && es.capture_peak >= 4194304) || es.capture_peak - es.fb.len >= 8388608 {
        if es.doc >= 0 { es.trimmed_doc = es.doc; }
        if es.hp_stack.len == 0 {
            es.hp_vb.clear(); es.hp_nb.clear(); es.hp_an.clear(); es.hp_av.clear();
        }
        es.items.clear(); es.opens.clear(); es.floats.clear(); es.zl.clear();
        let _trimmed = trim_memory();
        es.capture_peak = es.fb.len;
    }
}
