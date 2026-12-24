// What is more than a filled box: images and gradients in backgrounds and
// masks, shapes that clip, filters, and whatever is painted as a group.
import ks_canvas;
import ks_svg;
import ks_color;
import ks_filter;

// A gradient: k 0 linear, 1 radial, 2 conic. A linear one is at
// (u - x) * dx + (v - y) * dy; a radial one has radii dx and dy, a conic one
// starts at the angle dx. Its stops are es.gstops.
struct Grad { k: i64, rep: bool, x: f64, y: f64, dx: f64, dy: f64, space: i64 = -1, hue: i64 = 0 }
// A picture: k 0 nothing, 1 pixels, 2 an SVG, 3 a gradient.
// Its own size and the ratio of them are 0 where it has none.
struct Pic { k: i64, img: i64 = -1, node: i64 = -1, w: f64 = 0.0, h: f64 = 0.0, r: f64 = 0.0 }
struct View { x: f64, y: f64, s: f64, w: i64, h: i64, was: bool, fb: i64, la: i64, x0: i64, y0: i64, x1: i64, y1: i64, clip: i64, round: bool }

const D_PI: f64 = 3.14159265358979323846;
const UNSET: f64 = 1.0e300;

// ------------------------------------------------------------------ layers
// Paint from here on goes to w x h transparent pixels of their own, that start
// at device pixel (dx, dy).
fn layer_open(es: Es&, dx: i64, dy: i64, w: i64, h: i64) -> View {
    let v = View { x: es.p_x, y: es.p_y, s: es.p_s, w: es.pw, h: es.ph, was: es.in_layer, fb: es.fb_at, la: es.la_at, x0: es.cx0, y0: es.cy0, x1: es.cx1, y1: es.cy1, clip: es.clip_now, round: es.cm_on };
    // Push only the child's pixels. A full-size viewport stays in
    // place even when compositing many small, nested layers.
    es.fb_at = es.fb.len;
    es.la_at = es.la.len;
    es.fb.resize(es.fb_at + w * h * 3, 0);
    es.la.resize(es.la_at + w * h, 0);
    es.in_layer = true;
    es.cm_on = false;
    es.p_x += (dx as f64) / es.p_s;
    es.p_y += (dy as f64) / es.p_s;
    es.pw = w;
    es.ph = h;
    es.cx0 = 0; es.cy0 = 0; es.cx1 = w; es.cy1 = h;
    return v;
}
// Back to what was painted before; the layer is in es.lay.
fn layer_close(es: Es&, v: View) {
    let n = es.pw * es.ph;
    es.lay.clear();
    es.lay.resize(n * 4, 0);
    if n > 0 {
        let src_fb = es.fb[es.fb_at..es.fb_at + n * 3];
        let src_la = es.la[es.la_at..es.la_at + n];
        let dst = es.lay[0..n * 4];
        var i: i64 = 0;
        while i + 16 <= n {
            let rgb = src_fb[i * 3..i * 3 + 48];
            let al = src_la[i..i + 16];
            let d = dst[i * 4..i * 4 + 64];
            const for <J> in [0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15] {
                d[J * 4] = rgb[J * 3];
                d[J * 4 + 1] = rgb[J * 3 + 1];
                d[J * 4 + 2] = rgb[J * 3 + 2];
                d[J * 4 + 3] = al[J];
            }
            i += 16;
        }
        while i < n {
            dst[i * 4] = src_fb[i * 3];
            dst[i * 4 + 1] = src_fb[i * 3 + 1];
            dst[i * 4 + 2] = src_fb[i * 3 + 2];
            dst[i * 4 + 3] = src_la[i];
            i += 1;
        }
    }
    layer_restore(es, v);
}
fn layer_restore(es: Es&, v: View) {
    es.fb.resize(es.fb_at);
    es.la.resize(es.la_at);
    es.fb_at = v.fb;
    es.la_at = v.la;
    es.in_layer = v.was;
    es.cm_on = false;
    es.p_x = v.x; es.p_y = v.y; es.p_s = v.s; es.pw = v.w; es.ph = v.h;
    es.cx0 = 0; es.cy0 = 0; es.cx1 = v.w; es.cy1 = v.h;
}
// The same, with what it was being clipped to then.
fn layer_back(es: Es&, v: View) {
    layer_close(es, v);
    if v.round { set_clip(es, v.clip); }
    es.clip_now = v.clip;
    es.cx0 = v.x0; es.cy0 = v.y0; es.cx1 = v.x1; es.cy1 = v.y1;
}
// The SVG image that element n shows, nw x nh CSS pixels of it, over the whole
// of bitmap `out`. What isn't painted stays transparent.
fn svg_bitmap(es: Es&, n: i64, root: i64, nw: f64, nh: f64, out: i64) {
    let m = es.imgs[out];
    let v = layer_open(es, 0, 0, m.w, m.h);
    let sx = (m.w as f64) / nw; let sy = (m.h as f64) / nh;
    es.p_x = 0.0; es.p_y = 0.0; es.p_s = sx;
    let zoom = es.svg_image_zoom; let view = es.svg_view_node;
    let page_w = es.vw; let page_h = es.vh;
    es.svg_image_zoom = 1.0;
    es.vw = nw; es.vh = nh;
    let frag = es.node_svg_frag.get(n);
    es.svg_view_node = if frag { svg_view_el(es, root, frag) } else { -1 };
    svg_style(es, root);
    let back = s_color(es, es.nodes[root].style, X_BACKGROUND_COLOR);
    if (back & 255) != 0 { let whole = Shape { x0: 0.0, y0: 0.0, x1: m.w as f64, y1: m.h as f64 }; fill_shape(es, whole, back, 1.0); }
    es.pm = [sx, 0.0, 0.0, sy, 0.0, 0.0];
    es.svg_images.push(root);
    svg_view(es, root, nw, nh, 0);
    es.svg_images.resize(es.svg_images.len - 1);
    es.svg_view_node = view;
    es.svg_image_zoom = zoom;
    es.vw = page_w; es.vh = page_h;
    layer_back(es, v);
    // The root has no box here, so its opacity is applied to the picture.
    let alpha = max(0.0, min(1.0, s_num(es, es.nodes[root].style, X_OPACITY, 1.0)));
    for i in m.w * m.h * 4 {
        var c = es.lay[i];
        if i % 4 == 3 && alpha < 1.0 { c = ((c as f64) * alpha + 0.5) as! u8; }
        es.ipix[m.at + i] = c;
    }
}
inline fn is_int_blend(op: i64) -> bool {
    return op == 11 || op == 12 || op == 13 || op == 14 || op == 15 || op == 18 || op == 20 || op == 21 || op == 26;
}
inline fn blend_int_chan(op: i64, d: i64, s: i64) -> i64 {
    if op == 11 { return ((d * s + 128) * 257) >> 16; }
    if op == 12 { return d + s - (((d * s + 128) * 257) >> 16); }
    if op == 14 { return if d < s { d } else { s }; }
    if op == 15 { return if d > s { d } else { s }; }
    if op == 20 { return if d > s { d - s } else { s - d }; }
    if op == 21 { return d + s - (2 * d * s + 127) / 255; }
    if op == 13 {
        if d * 2 <= 255 { return ((2 * d * s + 128) * 257) >> 16; }
        return 255 - (((2 * (255 - d) * (255 - s) + 128) * 257) >> 16);
    }
    if op == 18 {
        if s * 2 <= 255 { return ((2 * d * s + 128) * 257) >> 16; }
        return 255 - (((2 * (255 - d) * (255 - s) + 128) * 257) >> 16);
    }
    let v = d + s;
    return if v > 255 { 255 } else { v };
}
inline fn blend_f64_rgb(op: i64, dr: f64, dg: f64, db: f64, sr: f64, sg: f64, sb: f64) -> f64, f64, f64 {
    if op <= 21 { return cv_blend(op, dr, sr), cv_blend(op, dg, sg), cv_blend(op, db, sb); }
    if op == 22 {
        let hr, hg, hb = cv_set_sat(sr, sg, sb, max(dr, max(dg, db)) - min(dr, min(dg, db)));
        let xr, xg, xb = cv_set_lum(hr, hg, hb, cv_lum(dr, dg, db));
        return xr, xg, xb;
    }
    if op == 23 {
        let hr, hg, hb = cv_set_sat(dr, dg, db, max(sr, max(sg, sb)) - min(sr, min(sg, sb)));
        let xr, xg, xb = cv_set_lum(hr, hg, hb, cv_lum(dr, dg, db));
        return xr, xg, xb;
    }
    if op == 24 { let xr, xg, xb = cv_set_lum(sr, sg, sb, cv_lum(dr, dg, db)); return xr, xg, xb; }
    if op == 25 { let xr, xg, xb = cv_set_lum(dr, dg, db, cv_lum(sr, sg, sb)); return xr, xg, xb; }
    return min(1.0, dr + sr), min(1.0, dg + sg), min(1.0, db + sb);
}
fn layer_onto_opaque(fb: u8[:], fb_at: i64, pw: i64, src_all: const u8[:],
                     dx: i64, dy: i64, w: i64, x0: i64, y0: i64, x1: i64, y1: i64, alpha: f64, mode: i64) {
    let count = x1 - x0;
    let unit_a = alpha == 1.0;
    var af: f64[256] = [0.0; 256];
    var ai: i64[256] = [0; 256];
    if !unit_a {
        for i in 256 {
            let a = (i as f64) / 255.0 * alpha;
            af[i] = a;
            ai[i] = (a * 65536.0 + 0.5) as! i64;
        }
    }
    if mode == 0 {
        for y in y0..y1 {
            let s_off = ((y - dy) * w + (x0 - dx)) * 4;
            let d_off = fb_at + (y * pw + x0) * 3;
            let src = src_all[s_off..s_off + count * 4];
            let dst = fb[d_off..d_off + count * 3];
            var x: i64 = 0;
            while x < count {
                if x + 4 <= count && pixel_pair(src[x * 4..x * 4 + 8], 0) == 0 && pixel_pair(src[x * 4 + 8..x * 4 + 16], 0) == 0 { x += 4; continue; }
                if x + 2 <= count && pixel_pair(src[x * 4..x * 4 + 8], 0) == 0 { x += 2; continue; }
                let sp = x * 4;
                let a8 = src[sp + 3] as i64;
                if a8 == 0 { x += 1; continue; }
                let dp = x * 3;
                if unit_a {
                    if a8 == 255 {
                        dst[dp] = src[sp]; dst[dp + 1] = src[sp + 1]; dst[dp + 2] = src[sp + 2];
                    } else {
                        let ia = 255 - a8;
                        let v0 = (src[sp] as i64) * a8 + (dst[dp] as i64) * ia + 128;
                        let v1 = (src[sp + 1] as i64) * a8 + (dst[dp + 1] as i64) * ia + 128;
                        let v2 = (src[sp + 2] as i64) * a8 + (dst[dp + 2] as i64) * ia + 128;
                        dst[dp] = ((v0 + (v0 >> 8)) >> 8) as! u8;
                        dst[dp + 1] = ((v1 + (v1 >> 8)) >> 8) as! u8;
                        dst[dp + 2] = ((v2 + (v2 >> 8)) >> 8) as! u8;
                    }
                } else {
                    let a16 = ai[a8];
                    let dr = dst[dp] as i64; let dg = dst[dp + 1] as i64; let db = dst[dp + 2] as i64;
                    dst[dp] = (((dr << 16) + ((src[sp] as i64) - dr) * a16 + 32768) >> 16) as! u8;
                    dst[dp + 1] = (((dg << 16) + ((src[sp + 1] as i64) - dg) * a16 + 32768) >> 16) as! u8;
                    dst[dp + 2] = (((db << 16) + ((src[sp + 2] as i64) - db) * a16 + 32768) >> 16) as! u8;
                }
                x += 1;
            }
        }
        return;
    }
    if mode == 11 {
        for y in y0..y1 {
            let s_off = ((y - dy) * w + (x0 - dx)) * 4;
            let d_off = fb_at + (y * pw + x0) * 3;
            let src = src_all[s_off..s_off + count * 4];
            let dst = fb[d_off..d_off + count * 3];
            var x: i64 = 0;
            while x < count {
                if x + 2 <= count && pixel_pair(src[x * 4..x * 4 + 8], 0) == 0 { x += 2; continue; }
                let sp = x * 4;
                let a8 = src[sp + 3] as i64;
                if a8 == 0 { x += 1; continue; }
                let dp = x * 3;
                let dr = dst[dp] as i64; let dg = dst[dp + 1] as i64; let db = dst[dp + 2] as i64;
                let cr = ((dr * (src[sp] as i64) + 128) * 257) >> 16;
                let cg = ((dg * (src[sp + 1] as i64) + 128) * 257) >> 16;
                let cb = ((db * (src[sp + 2] as i64) + 128) * 257) >> 16;
                if unit_a {
                    if a8 == 255 {
                        dst[dp] = cr as! u8; dst[dp + 1] = cg as! u8; dst[dp + 2] = cb as! u8;
                    } else {
                        let ia = 255 - a8;
                        let v0 = cr * a8 + dr * ia + 128;
                        let v1 = cg * a8 + dg * ia + 128;
                        let v2 = cb * a8 + db * ia + 128;
                        dst[dp] = ((v0 + (v0 >> 8)) >> 8) as! u8;
                        dst[dp + 1] = ((v1 + (v1 >> 8)) >> 8) as! u8;
                        dst[dp + 2] = ((v2 + (v2 >> 8)) >> 8) as! u8;
                    }
                } else {
                    let a = af[a8];
                    dst[dp] = fast_trunc((dr as f64) + ((cr - dr) as f64) * a + 0.5) as! u8;
                    dst[dp + 1] = fast_trunc((dg as f64) + ((cg - dg) as f64) * a + 0.5) as! u8;
                    dst[dp + 2] = fast_trunc((db as f64) + ((cb - db) as f64) * a + 0.5) as! u8;
                }
                x += 1;
            }
        }
        return;
    }
    if mode == 12 {
        for y in y0..y1 {
            let s_off = ((y - dy) * w + (x0 - dx)) * 4;
            let d_off = fb_at + (y * pw + x0) * 3;
            let src = src_all[s_off..s_off + count * 4];
            let dst = fb[d_off..d_off + count * 3];
            var x: i64 = 0;
            while x < count {
                if x + 2 <= count && pixel_pair(src[x * 4..x * 4 + 8], 0) == 0 { x += 2; continue; }
                let sp = x * 4;
                let a8 = src[sp + 3] as i64;
                if a8 == 0 { x += 1; continue; }
                let dp = x * 3;
                let dr = dst[dp] as i64; let dg = dst[dp + 1] as i64; let db = dst[dp + 2] as i64;
                let sr = src[sp] as i64; let sg = src[sp + 1] as i64; let sb = src[sp + 2] as i64;
                let cr = dr + sr - (((dr * sr + 128) * 257) >> 16);
                let cg = dg + sg - (((dg * sg + 128) * 257) >> 16);
                let cb = db + sb - (((db * sb + 128) * 257) >> 16);
                if unit_a {
                    if a8 == 255 {
                        dst[dp] = cr as! u8; dst[dp + 1] = cg as! u8; dst[dp + 2] = cb as! u8;
                    } else {
                        let ia = 255 - a8;
                        let v0 = cr * a8 + dr * ia + 128;
                        let v1 = cg * a8 + dg * ia + 128;
                        let v2 = cb * a8 + db * ia + 128;
                        dst[dp] = ((v0 + (v0 >> 8)) >> 8) as! u8;
                        dst[dp + 1] = ((v1 + (v1 >> 8)) >> 8) as! u8;
                        dst[dp + 2] = ((v2 + (v2 >> 8)) >> 8) as! u8;
                    }
                } else {
                    let a = af[a8];
                    dst[dp] = fast_trunc((dr as f64) + ((cr - dr) as f64) * a + 0.5) as! u8;
                    dst[dp + 1] = fast_trunc((dg as f64) + ((cg - dg) as f64) * a + 0.5) as! u8;
                    dst[dp + 2] = fast_trunc((db as f64) + ((cb - db) as f64) * a + 0.5) as! u8;
                }
                x += 1;
            }
        }
        return;
    }
    if is_int_blend(mode) {
        for y in y0..y1 {
            let s_off = ((y - dy) * w + (x0 - dx)) * 4;
            let d_off = fb_at + (y * pw + x0) * 3;
            let src = src_all[s_off..s_off + count * 4];
            let dst = fb[d_off..d_off + count * 3];
            var x: i64 = 0;
            while x < count {
                if x + 2 <= count && pixel_pair(src[x * 4..x * 4 + 8], 0) == 0 { x += 2; continue; }
                let sp = x * 4;
                let a8 = src[sp + 3] as i64;
                if a8 == 0 { x += 1; continue; }
                let dp = x * 3;
                let dr = dst[dp] as i64; let dg = dst[dp + 1] as i64; let db = dst[dp + 2] as i64;
                let cr = blend_int_chan(mode, dr, src[sp] as i64);
                let cg = blend_int_chan(mode, dg, src[sp + 1] as i64);
                let cb = blend_int_chan(mode, db, src[sp + 2] as i64);
                if unit_a {
                    if a8 == 255 {
                        dst[dp] = cr as! u8; dst[dp + 1] = cg as! u8; dst[dp + 2] = cb as! u8;
                    } else {
                        let ia = 255 - a8;
                        let v0 = cr * a8 + dr * ia + 128;
                        let v1 = cg * a8 + dg * ia + 128;
                        let v2 = cb * a8 + db * ia + 128;
                        dst[dp] = ((v0 + (v0 >> 8)) >> 8) as! u8;
                        dst[dp + 1] = ((v1 + (v1 >> 8)) >> 8) as! u8;
                        dst[dp + 2] = ((v2 + (v2 >> 8)) >> 8) as! u8;
                    }
                } else {
                    let a = af[a8];
                    dst[dp] = fast_trunc((dr as f64) + ((cr - dr) as f64) * a + 0.5) as! u8;
                    dst[dp + 1] = fast_trunc((dg as f64) + ((cg - dg) as f64) * a + 0.5) as! u8;
                    dst[dp + 2] = fast_trunc((db as f64) + ((cb - db) as f64) * a + 0.5) as! u8;
                }
                x += 1;
            }
        }
        return;
    }
    if !alpha_ready { alpha_init(); }
    for y in y0..y1 {
        let s_off = ((y - dy) * w + (x0 - dx)) * 4;
        let d_off = fb_at + (y * pw + x0) * 3;
        let src = src_all[s_off..s_off + count * 4];
        let dst = fb[d_off..d_off + count * 3];
        var x: i64 = 0;
        while x < count {
            if x + 2 <= count && pixel_pair(src[x * 4..x * 4 + 8], 0) == 0 { x += 2; continue; }
            let sp = x * 4;
            let a8 = src[sp + 3] as i64;
            if a8 == 0 { x += 1; continue; }
            let dp = x * 3;
            let dr = dst[dp] as i64; let dg = dst[dp + 1] as i64; let db = dst[dp + 2] as i64;
            let br, bg, bb = blend_f64_rgb(mode, alpha_unit[dr], alpha_unit[dg], alpha_unit[db],
                alpha_unit[src[sp] as i64], alpha_unit[src[sp + 1] as i64], alpha_unit[src[sp + 2] as i64]);
            let cr = clamp8(br * 255.0); let cg = clamp8(bg * 255.0); let cb = clamp8(bb * 255.0);
            if unit_a {
                if a8 == 255 {
                    dst[dp] = cr as! u8; dst[dp + 1] = cg as! u8; dst[dp + 2] = cb as! u8;
                } else {
                    let ia = 255 - a8;
                    let v0 = cr * a8 + dr * ia + 128;
                    let v1 = cg * a8 + dg * ia + 128;
                    let v2 = cb * a8 + db * ia + 128;
                    dst[dp] = ((v0 + (v0 >> 8)) >> 8) as! u8;
                    dst[dp + 1] = ((v1 + (v1 >> 8)) >> 8) as! u8;
                    dst[dp + 2] = ((v2 + (v2 >> 8)) >> 8) as! u8;
                }
            } else {
                let a = af[a8];
                dst[dp] = fast_trunc((dr as f64) + ((cr - dr) as f64) * a + 0.5) as! u8;
                dst[dp + 1] = fast_trunc((dg as f64) + ((cg - dg) as f64) * a + 0.5) as! u8;
                dst[dp + 2] = fast_trunc((db as f64) + ((cb - db) as f64) * a + 0.5) as! u8;
            }
            x += 1;
        }
    }
}
fn layer_onto_layer(fb: u8[:], la: u8[:], fb_at: i64, la_at: i64, pw: i64, src_all: const u8[:],
                    dx: i64, dy: i64, w: i64, x0: i64, y0: i64, x1: i64, y1: i64, alpha: f64, mode: i64) {
    let count = x1 - x0;
    let unit_a = alpha == 1.0;
    if !alpha_ready { alpha_init(); }
    var af: f64[256] = [0.0; 256];
    if !unit_a {
        for i in 256 { af[i] = alpha_unit[i] * alpha; }
    }
    if mode == 0 {
        for y in y0..y1 {
            let s_off = ((y - dy) * w + (x0 - dx)) * 4;
            let row_k = y * pw + x0;
            let src = src_all[s_off..s_off + count * 4];
            let dst = fb[fb_at + row_k * 3..fb_at + (row_k + count) * 3];
            let dla = la[la_at + row_k..la_at + row_k + count];
            var x: i64 = 0;
            while x < count {
                if x + 2 <= count && pixel_pair(src[x * 4..x * 4 + 8], 0) == 0 { x += 2; continue; }
                let sp = x * 4;
                let a8 = src[sp + 3] as i64;
                if a8 == 0 { x += 1; continue; }
                let dp = x * 3;
                let da = dla[x] as i64;
                if unit_a {
                    if a8 == 255 || da == 0 {
                        dst[dp] = src[sp]; dst[dp + 1] = src[sp + 1]; dst[dp + 2] = src[sp + 2];
                        dla[x] = a8 as! u8;
                    } else if da == 255 {
                        let ia = 255 - a8;
                        let v0 = (src[sp] as i64) * a8 + (dst[dp] as i64) * ia + 128;
                        let v1 = (src[sp + 1] as i64) * a8 + (dst[dp + 1] as i64) * ia + 128;
                        let v2 = (src[sp + 2] as i64) * a8 + (dst[dp + 2] as i64) * ia + 128;
                        dst[dp] = ((v0 + (v0 >> 8)) >> 8) as! u8;
                        dst[dp + 1] = ((v1 + (v1 >> 8)) >> 8) as! u8;
                        dst[dp + 2] = ((v2 + (v2 >> 8)) >> 8) as! u8;
                    } else {
                        let a = alpha_unit[a8];
                        let under = alpha_unit[da];
                        let u1 = under * (1.0 - a);
                        let o = a + u1;
                        dst[dp] = fast_trunc(((src[sp] as f64) * a + (dst[dp] as f64) * u1) / o + 0.5) as! u8;
                        dst[dp + 1] = fast_trunc(((src[sp + 1] as f64) * a + (dst[dp + 1] as f64) * u1) / o + 0.5) as! u8;
                        dst[dp + 2] = fast_trunc(((src[sp + 2] as f64) * a + (dst[dp + 2] as f64) * u1) / o + 0.5) as! u8;
                        dla[x] = fast_trunc(o * 255.0 + 0.5) as! u8;
                    }
                } else {
                    let a = af[a8];
                    if a >= 1.0 || da == 0 {
                        dst[dp] = src[sp]; dst[dp + 1] = src[sp + 1]; dst[dp + 2] = src[sp + 2];
                        dla[x] = fast_trunc(min(a, 1.0) * 255.0 + 0.5) as! u8;
                    } else {
                        let under = alpha_unit[da];
                        let u1 = under * (1.0 - a);
                        let o = a + u1;
                        dst[dp] = fast_trunc(((src[sp] as f64) * a + (dst[dp] as f64) * u1) / o + 0.5) as! u8;
                        dst[dp + 1] = fast_trunc(((src[sp + 1] as f64) * a + (dst[dp + 1] as f64) * u1) / o + 0.5) as! u8;
                        dst[dp + 2] = fast_trunc(((src[sp + 2] as f64) * a + (dst[dp + 2] as f64) * u1) / o + 0.5) as! u8;
                        dla[x] = fast_trunc(o * 255.0 + 0.5) as! u8;
                    }
                }
                x += 1;
            }
        }
        return;
    }
    let int_m = is_int_blend(mode);
    for y in y0..y1 {
        let s_off = ((y - dy) * w + (x0 - dx)) * 4;
        let row_k = y * pw + x0;
        let src = src_all[s_off..s_off + count * 4];
        let dst = fb[fb_at + row_k * 3..fb_at + (row_k + count) * 3];
        let dla = la[la_at + row_k..la_at + row_k + count];
        var x: i64 = 0;
        while x < count {
            if x + 2 <= count && pixel_pair(src[x * 4..x * 4 + 8], 0) == 0 { x += 2; continue; }
            let sp = x * 4;
            let a8 = src[sp + 3] as i64;
            if a8 == 0 { x += 1; continue; }
            let dp = x * 3;
            let da = dla[x] as i64;
            if da == 0 {
                dst[dp] = src[sp]; dst[dp + 1] = src[sp + 1]; dst[dp + 2] = src[sp + 2];
                dla[x] = if unit_a { a8 as! u8 } else { fast_trunc(min(af[a8], 1.0) * 255.0 + 0.5) as! u8 };
                x += 1;
                continue;
            }
            let sr_i = src[sp] as i64; let sg_i = src[sp + 1] as i64; let sb_i = src[sp + 2] as i64;
            let dr_i = dst[dp] as i64; let dg_i = dst[dp + 1] as i64; let db_i = dst[dp + 2] as i64;
            var cr: i64 = 0; var cg: i64 = 0; var cb: i64 = 0;
            if da == 255 {
                if int_m {
                    cr = blend_int_chan(mode, dr_i, sr_i);
                    cg = blend_int_chan(mode, dg_i, sg_i);
                    cb = blend_int_chan(mode, db_i, sb_i);
                } else {
                    let br, bg, bb = blend_f64_rgb(mode, alpha_unit[dr_i], alpha_unit[dg_i], alpha_unit[db_i],
                        alpha_unit[sr_i], alpha_unit[sg_i], alpha_unit[sb_i]);
                    cr = clamp8(br * 255.0); cg = clamp8(bg * 255.0); cb = clamp8(bb * 255.0);
                }
                if unit_a {
                    if a8 == 255 {
                        dst[dp] = cr as! u8; dst[dp + 1] = cg as! u8; dst[dp + 2] = cb as! u8;
                    } else {
                        let ia = 255 - a8;
                        let v0 = cr * a8 + dr_i * ia + 128;
                        let v1 = cg * a8 + dg_i * ia + 128;
                        let v2 = cb * a8 + db_i * ia + 128;
                        dst[dp] = ((v0 + (v0 >> 8)) >> 8) as! u8;
                        dst[dp + 1] = ((v1 + (v1 >> 8)) >> 8) as! u8;
                        dst[dp + 2] = ((v2 + (v2 >> 8)) >> 8) as! u8;
                    }
                } else {
                    let a = af[a8];
                    let u1 = 1.0 - a;
                    dst[dp] = fast_trunc((cr as f64) * a + (dr_i as f64) * u1 + 0.5) as! u8;
                    dst[dp + 1] = fast_trunc((cg as f64) * a + (dg_i as f64) * u1 + 0.5) as! u8;
                    dst[dp + 2] = fast_trunc((cb as f64) * a + (db_i as f64) * u1 + 0.5) as! u8;
                }
            } else {
                let ab = alpha_unit[da];
                let sr = alpha_unit[sr_i]; let sg = alpha_unit[sg_i]; let sb = alpha_unit[sb_i];
                let br, bg, bb = blend_f64_rgb(mode, alpha_unit[dr_i], alpha_unit[dg_i], alpha_unit[db_i], sr, sg, sb);
                let k = 1.0 - ab;
                cr = clamp8((sr * k + br * ab) * 255.0);
                cg = clamp8((sg * k + bg * ab) * 255.0);
                cb = clamp8((sb * k + bb * ab) * 255.0);
                let a = if unit_a { alpha_unit[a8] } else { af[a8] };
                if a >= 1.0 {
                    dst[dp] = cr as! u8; dst[dp + 1] = cg as! u8; dst[dp + 2] = cb as! u8;
                    dla[x] = 255;
                } else {
                    let u1 = ab * (1.0 - a);
                    let o = a + u1;
                    dst[dp] = fast_trunc(((cr as f64) * a + (dr_i as f64) * u1) / o + 0.5) as! u8;
                    dst[dp + 1] = fast_trunc(((cg as f64) * a + (dg_i as f64) * u1) / o + 0.5) as! u8;
                    dst[dp + 2] = fast_trunc(((cb as f64) * a + (db_i as f64) * u1) / o + 0.5) as! u8;
                    dla[x] = fast_trunc(o * 255.0 + 0.5) as! u8;
                }
            }
            x += 1;
        }
    }
}
fn layer_onto_source(es: Es&, from_raster: bool, src_at: i64, dx: i64, dy: i64, w: i64, h: i64, alpha: f64, mode: i64) {
    let y0 = max(es.cy0, dy);
    let y1 = min(es.cy1, dy + h);
    let x0 = max(es.cx0, dx);
    let x1 = min(es.cx1, dx + w);
    if x1 <= x0 || y1 <= y0 || alpha <= 0.0 { return; }
    let bytes = w * h * 4;
    // plus-lighter adds premultiplied components and alpha, clamping
    // both before converting back to our straight-alpha layer format.
    if mode == 26 {
        for y in y0..y1 {
            for x in x0..x1 {
                let at = src_at + ((y - dy) * w + x - dx) * 4;
                var a = (if from_raster { es.raster_rgba[at + 3] } else { es.lay[at + 3] }) as f64 * alpha;
                if a <= 0.0 { continue; }
                if es.cm_on {
                    if x < es.cm_x0 || x >= es.cm_x1 || y < es.cm_y0 || y >= es.cm_y1 { continue; }
                    a *= (es.cmask[(y - es.cm_y0) * (es.cm_x1 - es.cm_x0) + x - es.cm_x0] as f64) / 255.0;
                    if a <= 0.0 { continue; }
                }
                let pos = y * es.pw + x;
                let dst = if es.in_layer { es.la[es.la_at + pos] as f64 } else { 255.0 };
                let out_ = min(255.0, dst + a);
                for ch in 3 {
                    let s = (if from_raster { es.raster_rgba[at + ch] } else { es.lay[at + ch] }) as f64;
                    let i = es.fb_at + pos * 3 + ch;
                    es.fb[i] = clamp8((s * a + (es.fb[i] as f64) * dst) / out_) as! u8;
                }
                if es.in_layer { es.la[es.la_at + pos] = clamp8(out_) as! u8; }
            }
        }
        return;
    }
    if !es.cm_on {
        if !es.in_layer {
            es.fb_clean_bg = -1;
            if from_raster { layer_onto_opaque(es.fb[..], es.fb_at, es.pw, es.raster_rgba[src_at..src_at + bytes], dx, dy, w, x0, y0, x1, y1, alpha, mode); }
            else { layer_onto_opaque(es.fb[..], es.fb_at, es.pw, es.lay[0..bytes], dx, dy, w, x0, y0, x1, y1, alpha, mode); }
        } else {
            if from_raster { layer_onto_layer(es.fb[..], es.la[..], es.fb_at, es.la_at, es.pw, es.raster_rgba[src_at..src_at + bytes], dx, dy, w, x0, y0, x1, y1, alpha, mode); }
            else { layer_onto_layer(es.fb[..], es.la[..], es.fb_at, es.la_at, es.pw, es.lay[0..bytes], dx, dy, w, x0, y0, x1, y1, alpha, mode); }
        }
        return;
    }
    let rx0 = max(x0, es.cm_x0); let rx1 = min(x1, es.cm_x1);
    let ry0 = max(y0, es.cm_y0); let ry1 = min(y1, es.cm_y1);
    if rx1 <= rx0 || ry1 <= ry0 { return; }
    let cm_w = es.cm_x1 - es.cm_x0;
    if es.cm_convex {
        let top = (ry0 - es.cm_y0) * cm_w;
        let bot = (ry1 - 1 - es.cm_y0) * cm_w;
        let cl = rx0 - es.cm_x0;
        let cr = rx1 - 1 - es.cm_x0;
        if es.cmask[top + cl] == 255 && es.cmask[top + cr] == 255 &&
           es.cmask[bot + cl] == 255 && es.cmask[bot + cr] == 255 {
            if !es.in_layer {
                es.fb_clean_bg = -1;
                if from_raster { layer_onto_opaque(es.fb[..], es.fb_at, es.pw, es.raster_rgba[src_at..src_at + bytes], dx, dy, w, rx0, ry0, rx1, ry1, alpha, mode); }
                else { layer_onto_opaque(es.fb[..], es.fb_at, es.pw, es.lay[0..bytes], dx, dy, w, rx0, ry0, rx1, ry1, alpha, mode); }
            } else {
                if from_raster { layer_onto_layer(es.fb[..], es.la[..], es.fb_at, es.la_at, es.pw, es.raster_rgba[src_at..src_at + bytes], dx, dy, w, rx0, ry0, rx1, ry1, alpha, mode); }
                else { layer_onto_layer(es.fb[..], es.la[..], es.fb_at, es.la_at, es.pw, es.lay[0..bytes], dx, dy, w, rx0, ry0, rx1, ry1, alpha, mode); }
            }
            return;
        }
    }
    for y in ry0..ry1 {
        let cm_row = (y - es.cm_y0) * cm_w - es.cm_x0;
        for x in rx0..rx1 {
            if es.cmask[cm_row + x] == 0 { continue; }
            let at = src_at + ((y - dy) * w + x - dx) * 4;
            let a8 = if from_raster { es.raster_rgba[at + 3] } else { es.lay[at + 3] };
            if a8 == 0 { continue; }
            let a = (a8 as f64) / 255.0 * alpha;
            let r = (if from_raster { es.raster_rgba[at] } else { es.lay[at] }) as i64;
            let g = (if from_raster { es.raster_rgba[at + 1] } else { es.lay[at + 1] }) as i64;
            let b = (if from_raster { es.raster_rgba[at + 2] } else { es.lay[at + 2] }) as i64;
            var c = (r << 24) | (g << 16) | (b << 8) | 255;
            if mode > 0 { c = blended(es, x, y, c, mode); }
            blend(es, x, y, c, a);
        }
    }
}
// Composite planar child layer (es.fb[src_fb..], es.la[src_la..]) directly onto opaque parent es.fb[dst_fb..].
fn layer_onto_planar_opaque(fb: u8[:], dst_fb: i64, pw: i64, src_fb: i64, la: const u8[:], src_la: i64,
                            dx: i64, dy: i64, w: i64, x0: i64, y0: i64, x1: i64, y1: i64, alpha: f64) {
    let count = x1 - x0;
    if count <= 0 || y1 <= y0 || alpha <= 0.0 { return; }
    let unit_a = alpha == 1.0;
    var ai: i64[256] = [0; 256];
    if !unit_a {
        for i in 256 { ai[i] = ((i as f64) / 255.0 * alpha * 65536.0 + 0.5) as! i64; }
    }
    for y in y0..y1 {
        let s_px = (y - dy) * w + (x0 - dx);
        let d_off = dst_fb + (y * pw + x0) * 3;
        let s_off = src_fb + s_px * 3;
        let la_row = la[src_la + s_px..src_la + s_px + count];
        var x: i64 = 0;
        while x < count {
            if x + 8 <= count {
                let p8 = pixel_pair(la_row[x..x + 8], 0);
                if p8 == 0 { x += 8; continue; }
                if unit_a && p8 == ~(0 as u64) {
                    let x0_run = x;
                    x += 8;
                    while x + 8 <= count && pixel_pair(la_row[x..x + 8], 0) == ~(0 as u64) { x += 8; }
                    let n3 = (x - x0_run) * 3;
                    let sp = s_off + x0_run * 3;
                    let dp = d_off + x0_run * 3;
                    fb[dp..dp + n3].copy_from(fb[sp..sp + n3]);
                    continue;
                }
            }
            let a8 = la_row[x] as i64;
            if a8 == 0 { x += 1; continue; }
            let sp = s_off + x * 3;
            let dp = d_off + x * 3;
            if unit_a {
                if a8 == 255 {
                    fb[dp] = fb[sp]; fb[dp + 1] = fb[sp + 1]; fb[dp + 2] = fb[sp + 2];
                } else {
                    let ia = 255 - a8;
                    let v0 = (fb[sp] as i64) * a8 + (fb[dp] as i64) * ia + 128;
                    let v1 = (fb[sp + 1] as i64) * a8 + (fb[dp + 1] as i64) * ia + 128;
                    let v2 = (fb[sp + 2] as i64) * a8 + (fb[dp + 2] as i64) * ia + 128;
                    fb[dp] = ((v0 + (v0 >> 8)) >> 8) as! u8;
                    fb[dp + 1] = ((v1 + (v1 >> 8)) >> 8) as! u8;
                    fb[dp + 2] = ((v2 + (v2 >> 8)) >> 8) as! u8;
                }
            } else {
                let a16 = ai[a8];
                let dr = fb[dp] as i64; let dg = fb[dp + 1] as i64; let db = fb[dp + 2] as i64;
                fb[dp] = (((dr << 16) + ((fb[sp] as i64) - dr) * a16 + 32768) >> 16) as! u8;
                fb[dp + 1] = (((dg << 16) + ((fb[sp + 1] as i64) - dg) * a16 + 32768) >> 16) as! u8;
                fb[dp + 2] = (((db << 16) + ((fb[sp + 2] as i64) - db) * a16 + 32768) >> 16) as! u8;
            }
            x += 1;
        }
    }
}

// Puts es.lay, w x h pixels, down at (dx, dy).
fn layer_onto(es: Es&, dx: i64, dy: i64, w: i64, h: i64, alpha: f64, mode: i64) {
    layer_onto_source(es, false, 0, dx, dy, w, h, alpha, mode);
}
// A colour as it comes out over the pixel at (x, y) in a blend mode.
fn blended(es: const Es&, x: i64, y: i64, c: i64, op: i64) -> i64 {
    let at = y * es.pw + x;
    var ab = 1.0;
    if es.in_layer { ab = (es.la[es.la_at + at] as f64) / 255.0; }
    if ab <= 0.0 { return c; }
    let sr = ((c >> 24) & 255) as f64 / 255.0; let sg = ((c >> 16) & 255) as f64 / 255.0; let sb = ((c >> 8) & 255) as f64 / 255.0;
    let dr = (es.fb[es.fb_at + at * 3] as f64) / 255.0; let dg = (es.fb[es.fb_at + at * 3 + 1] as f64) / 255.0; let db = (es.fb[es.fb_at + at * 3 + 2] as f64) / 255.0;
    var br = 0.0; var bg = 0.0; var bb = 0.0;
    if op <= 21 { br = cv_blend(op, dr, sr); bg = cv_blend(op, dg, sg); bb = cv_blend(op, db, sb); }
    else if op == 22 {
        let hr, hg, hb = cv_set_sat(sr, sg, sb, max(dr, max(dg, db)) - min(dr, min(dg, db)));
        let xr, xg, xb = cv_set_lum(hr, hg, hb, cv_lum(dr, dg, db));
        br = xr; bg = xg; bb = xb;
    } else if op == 23 {
        let hr, hg, hb = cv_set_sat(dr, dg, db, max(sr, max(sg, sb)) - min(sr, min(sg, sb)));
        let xr, xg, xb = cv_set_lum(hr, hg, hb, cv_lum(dr, dg, db));
        br = xr; bg = xg; bb = xb;
    } else if op == 24 { let xr, xg, xb = cv_set_lum(sr, sg, sb, cv_lum(dr, dg, db)); br = xr; bg = xg; bb = xb; }
    else if op == 25 { let xr, xg, xb = cv_set_lum(dr, dg, db, cv_lum(sr, sg, sb)); br = xr; bg = xg; bb = xb; }
    else { br = min(1.0, dr + sr); bg = min(1.0, dg + sg); bb = min(1.0, db + sb); }
    let k = 1.0 - ab;
    return (clamp8((sr * k + br * ab) * 255.0) << 24) | (clamp8((sg * k + bg * ab) * 255.0) << 16) | (clamp8((sb * k + bb * ab) * 255.0) << 8) | 255;
}
fn blend_mode(es: const Es&, s: i64) -> i64 {
    if s < 0 || s == W_NORMAL { return 0; }
    if str_eq_ascii(es, s, "multiply") { return 11; }
    if str_eq_ascii(es, s, "screen") { return 12; }
    if str_eq_ascii(es, s, "overlay") { return 13; }
    if str_eq_ascii(es, s, "darken") { return 14; }
    if str_eq_ascii(es, s, "lighten") { return 15; }
    if str_eq_ascii(es, s, "color-dodge") { return 16; }
    if str_eq_ascii(es, s, "color-burn") { return 17; }
    if str_eq_ascii(es, s, "hard-light") { return 18; }
    if str_eq_ascii(es, s, "soft-light") { return 19; }
    if str_eq_ascii(es, s, "difference") { return 20; }
    if str_eq_ascii(es, s, "exclusion") { return 21; }
    if str_eq_ascii(es, s, "hue") { return 22; }
    if str_eq_ascii(es, s, "saturation") { return 23; }
    if str_eq_ascii(es, s, "color") { return 24; }
    if str_eq_ascii(es, s, "luminosity") { return 25; }
    if str_eq_ascii(es, s, "plus-lighter") { return 26; }
    return 0;
}

// ------------------------------------------------------------------ values
// How many values a list of them has.
fn list_len(es: const Es&, st: i64, p: i64) -> i64 {
    return list_value_len(es, sv(es, st, p));
}
fn list_value_len(es: const Es&, v: CVal) -> i64 {
    if v.k != CV_STR { return 1; }
    let s = es.strs[v.s];
    var n: i64 = 1;
    var depth: i64 = 0;
    var i = s.start;
    while i < s.start + s.len {
        let c = es.units[i] as i64;
        if c == '"' || c == '\'' { i += 1; while i < s.start + s.len && es.units[i] as i64 != c { if es.units[i] as i64 == '\\' { i += 1; } i += 1; } }
        else if c == '\\' { i += 1; }
        else if c == '(' { depth += 1; }
        else if c == ')' { depth -= 1; }
        else if c == ',' && depth == 0 { n += 1; }
        i += 1;
    }
    return n;
}
// Value k of a list (over and over), as a range of es.units.
fn list_at(es: const Es&, st: i64, p: i64, k: i64) -> i64, i64 {
    return list_value_at(es, sv(es, st, p), k);
}
fn list_value_at(es: const Es&, v: CVal, k: i64) -> i64, i64 {
    if v.k != CV_STR && v.k != CV_KW { return 0, 0; }
    let s = es.strs[v.s];
    if v.k == CV_KW { return s.start, s.start + s.len; }
    let want = k % list_value_len(es, v);
    var n: i64 = 0;
    var depth: i64 = 0;
    var from = s.start;
    var i = s.start;
    let end = s.start + s.len;
    while i < end {
        let c = es.units[i] as i64;
        if c == '"' || c == '\'' { i += 1; while i < end && es.units[i] as i64 != c { if es.units[i] as i64 == '\\' { i += 1; } i += 1; } }
        else if c == '\\' { i += 1; }
        else if c == '(' { depth += 1; }
        else if c == ')' { depth -= 1; }
        else if c == ',' && depth == 0 {
            if n == want { return from, i; }
            n += 1;
            from = i + 1;
        }
        i += 1;
    }
    return from, end;
}
fn list_is(es: const Es&, st: i64, p: i64, k: i64, w: const u8[:]) -> bool {
    let a, b = list_at(es, st, p, k);
    var lo = a;
    var hi = b;
    while lo < hi && is_css_space(es.units[lo] as i64) { lo += 1; }
    while hi > lo && is_css_space(es.units[hi - 1] as i64) { hi -= 1; }
    if hi - lo != w.len { return false; }
    for i in w.len { if ascii_lower(es.units[lo + i] as i64) != w[i] as i64 { return false; } }
    return true;
}
// One of the words of a place in a box.
fn is_side(es: const Es&, t: VTok) -> bool { return t.t == VT_IDENT && (t.s == W_LEFT || t.s == W_RIGHT || t.s == W_TOP || t.s == W_BOTTOM || t.s == W_CENTER); }
fn side_part(es: Es&, t: VTok, fs: f64, free: f64) -> f64 {
    if t.t == VT_IDENT {
        if t.s == W_CENTER { return free / 2.0; }
        if t.s == W_RIGHT || t.s == W_BOTTOM { return free; }
        return 0.0;
    }
    return css_calc_tok(es, t, fs, free);
}
// The place tokens m..end say, in a space of fw x fh left over.
fn place_at(es: Es&, m: i64, end: i64, fs: f64, fw: f64, fh: f64) -> f64, f64 {
    let n = end - m;
    if n <= 0 { return 0.0, 0.0; }
    let a = es.vt[m];
    if n == 1 {
        if a.t == VT_IDENT && (a.s == W_TOP || a.s == W_BOTTOM) { let y = side_part(es, a, fs, fh); return fw / 2.0, y; }
        let x = side_part(es, a, fs, fw);
        return x, fh / 2.0;
    }
    if n == 2 {
        let b = es.vt[m + 1];
        if (a.t == VT_IDENT && (a.s == W_TOP || a.s == W_BOTTOM)) || (b.t == VT_IDENT && (b.s == W_LEFT || b.s == W_RIGHT)) {
            let x = side_part(es, b, fs, fw);
            let y = side_part(es, a, fs, fh);
            return x, y;
        }
        let x = side_part(es, a, fs, fw);
        let y = side_part(es, b, fs, fh);
        return x, y;
    }
    var x = fw / 2.0;
    var y = fh / 2.0;
    var i = m;
    while i < end {
        let t = es.vt[i];
        i += 1;
        if t.t != VT_IDENT || t.s == W_CENTER { continue; }
        let down = t.s == W_TOP || t.s == W_BOTTOM;
        var free = fw;
        if down { free = fh; }
        var off = 0.0;
        if i < end && es.vt[i].t != VT_IDENT { let o = es.vt[i]; off = css_calc_tok(es, o, fs, free); i += 1; }
        if t.s == W_RIGHT || t.s == W_BOTTOM { off = free - off; }
        if down { y = off; } else { x = off; }
    }
    return x, y;
}

// ------------------------------------------------------------------ images
// The image a url() stands for, given what is between its brackets.
fn css_img(es: Es&, lo: i64, hi: i64, source: i64 = -1) -> i64 {
    return css_resource(es, lo, hi, false, source);
}
// Filter documents have different fetch defaults and select a node,
// even when an ordinary image uses the identical URL.
fn css_resource(es: Es&, lo: i64, hi: i64, filter: bool, source: i64) -> i64 {
    var id: i64 = -1;
    var key: i64 = 0;
    if hi - lo < 512 {
        id = atom_units(es, es.units[lo..hi]);
        key = (es.doc << 32) | id;
    } else { key = -1 - ((str_hash_units(es.units[lo..hi]) >> 1) as! i64); }
    let head = dict_or(es.css_imgs, key, -1);
    var hit = head;
    while hit >= 0 {
        let c = es.cssi[hit];
        if c.doc == es.doc && c.filter == filter && c.source == source && (id >= 0 || str_units(es, c.url) == es.units[lo..hi]) {
            es.cssi[hit].used = true;
            return hit;
        }
        hit = c.next;
    }
    if id < 0 { id = js_text(es, css_text(es, lo, hi)); }
    var i = es.cssi.len;
    let item = CssImg { filter: filter, source: source as i32, next: head, url: id, doc: es.doc };
    if es.css_free.len > 0 {
        i = es.css_free[es.css_free.len - 1];
        es.css_free.pop();
        es.cssi[i] = item;
    } else { es.cssi.push(item); }
    if head >= 0 { es.css_imgs.remove(key); }
    es.css_imgs.insert(key, i);
    return i;
}
// A bare fragment resolves against the current tree. For an external
// document keep the whole token, including any request modifiers, until
// the loader has separated the request URL from the filter ID.
fn filter_image(es: Es&, t: VTok, source: i64) -> i64 {
    var lo = t.lo;
    while lo < t.hi && is_css_space(es.units[lo] as i64) { lo += 1; }
    if lo < t.hi && (es.units[lo] as i64 == '"' || es.units[lo] as i64 == '\'') { lo += 1; }
    if lo >= t.hi || es.units[lo] as i64 == '#' { return -1; }
    for i in lo..t.hi - 1 {
        if es.units[i] as i64 == '#' { return css_resource(es, t.lo, t.hi, true, source); }
    }
    return -1;
}
fn filter_ref(es: Es&, t: VTok, source: i64) -> i64 {
    let image = filter_image(es, t, source);
    if image < 0 { return svg_ref(es, es.flt.n, t.lo, t.hi); }
    return es.cssi[image].node;
}
fn filter_want(es: Es&, s: i64, source: i64) {
    let q = es.strs[s];
    if !units_have(es, q.start, q.start + q.len, "url") { return; }
    let mark = es.vt.len;
    css_tokens(es, q.start, q.start + q.len);
    for i in mark..es.vt.len {
        let t = es.vt[i];
        if t.t != VT_FUNC || !str_eq_ascii(es, t.s, "url") { continue; }
        filter_image(es, t, source);
    }
    es.vt.resize(mark);
}
// Request only the image-set candidate that layout and paint will use.
fn css_want(es: Es&, s: i64, source: i64) {
    let key = (es.doc << 32) | s;
    if dict_or(es.css_img_seen, key, -2) == source { return; }
    es.css_img_seen.insert(key, source);
    let q = es.strs[s];
    let mark = es.vt.len;
    css_tokens(es, q.start, q.start + q.len);
    let end = es.vt.len;
    for i in mark..end {
        let t = es.vt[i];
        if t.t != VT_FUNC { continue; }
        if str_eq_ascii(es, t.s, "url") || str_eq_ascii(es, t.s, "src") { css_img(es, t.lo, t.hi, source); }
        else if css_is_set(es, t) {
            let pick, density = set_choice(es, t);
            if pick.t == VT_STR || (pick.t == VT_FUNC && str_eq_ascii(es, pick.s, "url")) { css_img(es, pick.lo, pick.hi, source); }
        }
    }
    es.vt.resize(mark);
}
fn is_gradient(es: const Es&, s: i64) -> bool {
    let q = es.strs[s];
    let w = "-gradient";
    if q.len < w.len { return false; }
    for i in w.len { if es.units[q.start + q.len - w.len + i] as i64 != w[i] as i64 { return false; } }
    return true;
}
fn has_word(es: const Es&, s: i64, w: const u8[:]) -> bool {
    let q = es.strs[s];
    var i: i64 = 0;
    while i + w.len <= q.len {
        var k: i64 = 0;
        while k < w.len && es.units[q.start + i + k] as i64 == w[k] as i64 { k += 1; }
        if k == w.len { return true; }
        i += 1;
    }
    return false;
}
// The choice of an image-set() for this screen, as a token.
fn set_choice(es: Es&, t: VTok) -> VTok, f64 {
    let mark = es.vt.len;
    css_tokens(es, t.lo, t.hi);
    let end = es.vt.len;
    var best = VTok { t: VT_IDENT, s: W_NONE };
    var at = -1.0;
    var i = mark;
    while i < end {
        let x = es.vt[i];
        var res = 1.0;
        var supported = true;
        var j = i + 1;
        while j < end && !(es.vt[j].t == VT_CHAR && es.vt[j].s == ',') {
            let r = es.vt[j];
            if r.t == VT_DIM { res = r.a * cq_resolution(es, r); }
            else if r.t == VT_FUNC && str_eq_ascii(es, r.s, "type") {
                css_tokens(es, r.lo, r.hi);
                let mime = if es.vt.len == end + 1 && es.vt[end].t == VT_STR { es.vt[end].s } else { -1 };
                supported = image_type_supported(es, mime);
                es.vt.resize(end);
            } else if r.t == VT_FUNC { res = css_calc_tok(es, r, 16.0, 0.0); }
            j += 1;
        }
        // Take the lowest supported density at or above the device
        // scale, or the largest available. Keep the first equal choice.
        if supported && res > 0.0 && (at < 0.0 || (at < es.dpr && res > at) || (res >= es.dpr && res < at)) {
            best = x; at = res;
        }
        i = j + 1;
    }
    es.vt.resize(mark);
    return best, at;
}
fn pic_of(es: Es&, t0: VTok, for_layout: bool = false, st: i64 = -1, source: i64 = -1) -> Pic {
    var t = t0;
    var density = 1.0;
    if css_is_set(es, t) {
        let pick, scale = set_choice(es, t);
        t = pick; density = scale;
    }
    if t.t == VT_FUNC && (is_gradient(es, t.s) || str_eq_ascii(es, t.s, "image")) { return Pic { k: 3 }; }
    if t.t != VT_STR && !(t.t == VT_FUNC && str_eq_ascii(es, t.s, "url")) { return Pic { k: 0 }; }
    let i = css_img(es, t.lo, t.hi, source);
    if for_layout { es.cssi[i].affects_layout = true; }
    let c = es.cssi[i];
    if c.how != 2 { return Pic { k: 0 }; }
    if c.img >= 0 {
        let img = if st >= 0 && s_kw(es, st, X_IMAGE_ORIENTATION) == W_NONE { raw_image(es, c.img) } else { c.img };
        let w = es.imgs[img].w as f64; let h = es.imgs[img].h as f64;
        return Pic { k: 1, img: img, w: w / density, h: h / density, r: w / h };
    }
    if c.node >= 0 { let w, h, r = svg_size(es, c.node); return Pic { k: 2, node: c.node, w: w / density, h: h / density, r: r }; }
    return Pic { k: 0 };
}
// The colour of image m around (u, v), a pixel kx x ky of its own across;
// not multiplied by its alpha (0 to 1).
fn img_at(es: const Es&, m: Img, u: f64, v: f64, kx: f64, ky: f64, near: bool) -> i64, f64 {
    if near {
        let sx = max(0, min(m.w - 1, floor(u) as! i64)); let sy = max(0, min(m.h - 1, floor(v) as! i64));
        let at = m.at + (sy * m.w + sx) * 4;
        return ((es.ipix[at] as i64) << 24) | ((es.ipix[at + 1] as i64) << 16) | ((es.ipix[at + 2] as i64) << 8) | 255, (es.ipix[at + 3] as f64) / 255.0;
    }
    var r = 0.0; var g = 0.0; var b = 0.0; var a = 0.0; var n = 0.0;
    if kx > 1.0 || ky > 1.0 {
        let sx0 = max(0, min(m.w - 1, floor(u - kx / 2.0 + 0.001) as! i64)); let sy0 = max(0, min(m.h - 1, floor(v - ky / 2.0 + 0.001) as! i64));
        let sx1 = max(sx0 + 1, min(m.w, floor(u + kx / 2.0 + 0.001) as! i64)); let sy1 = max(sy0 + 1, min(m.h, floor(v + ky / 2.0 + 0.001) as! i64));
        for sy in sy0..sy1 { for sx in sx0..sx1 {
            let at = m.at + (sy * m.w + sx) * 4;
            let pa = es.ipix[at + 3] as f64;
            r += pa * (es.ipix[at] as f64); g += pa * (es.ipix[at + 1] as f64); b += pa * (es.ipix[at + 2] as f64); a += pa; n += 1.0;
        } }
    } else {
        let fu = floor(u - 0.5); let fv = floor(v - 0.5);
        for j in 2 { for i in 2 {
            let sx = max(0, min(m.w - 1, (fu as! i64) + i)); let sy = max(0, min(m.h - 1, (fv as! i64) + j));
            var wx = u - 0.5 - fu; if i == 0 { wx = 1.0 - wx; }
            var wy = v - 0.5 - fv; if j == 0 { wy = 1.0 - wy; }
            let k = wx * wy;
            if k <= 0.000001 { continue; }
            let at = m.at + (sy * m.w + sx) * 4;
            let pa = k * (es.ipix[at + 3] as f64);
            r += pa * (es.ipix[at] as f64); g += pa * (es.ipix[at + 1] as f64); b += pa * (es.ipix[at + 2] as f64); a += pa; n += k;
        } }
    }
    if a <= 0.0 { return 0, 0.0; }
    return (clamp8(r / a) << 24) | (clamp8(g / a) << 16) | (clamp8(b / a) << 8) | 255, a / (n * 255.0);
}

// --------------------------------------------------------------- gradients
fn str_unit(es: const Es&, t: VTok, u: const u8[:]) -> bool {
    if t.hi - t.lo < u.len { return false; }
    for c, i in u { if ascii_lower(es.units[t.hi - u.len + i] as i64) != c as i64 { return false; } }
    return true;
}
fn stop_color(es: Es&, st: i64, t: VTok) -> i64 { return s_color_tok(es, st, t); }
// The gradient of a function token over w x h device pixels; stops in es.gstops.
fn grad_parse(es: Es&, source: VTok, w: f64, h: f64, st: i64) -> Grad {
    var t = source;
    if css_is_set(es, t) { let pick, density = set_choice(es, t); t = pick; }
    let z = es.p_s;
    let fs = fs_for(es, st);
    var gr = Grad { k: 0, rep: has_word(es, t.s, "repeating"), x: w / 2.0, y: h / 2.0, dx: 0.0, dy: 0.0 };
    if has_word(es, t.s, "radial") { gr.k = 1; } else if has_word(es, t.s, "conic") { gr.k = 2; }
    let old = has_word(es, t.s, "-webkit-");
    es.gstops.clear();
    es.gcolors.clear();
    let mark = es.vt.len;
    css_tokens(es, t.lo, t.hi);
    let end = es.vt.len;
    // the first there is of containers may be here
    if !es.cq_used { for j in mark..end { let d = es.vt[j]; if d.t == VT_DIM && d.s >= U_CQW && d.s <= U_CQMAX { es.cq_used = true; let _m = cq_measure(es); break; } } }
    var e = mark;
    while e < end && !(es.vt[e].t == VT_CHAR && es.vt[e].s == ',') { e += 1; }
    var i = mark;
    let f = es.vt[mark];
    let coloured = e > mark && stop_color(es, st, f) >= 0;
    if !coloured {
        for j in mark..e {
            if es.vt[j].t != VT_IDENT || !str_eq_ascii(es, es.vt[j].s, "in") { continue; }
            if j + 1 < e && es.vt[j + 1].t == VT_IDENT { gr.space = col_space(es, es.vt[j + 1].s); }
            if j + 2 < e && es.vt[j + 2].t == VT_IDENT { gr.hue = max(0, col_hue_mode(es, es.vt[j + 2].s)); }
            break;
        }
    }
    var len = 1.0;
    if gr.k == 0 {
        var ang = D_PI;
        if !coloured {
            var j = mark;
            while j < e {
                let q = es.vt[j];
                if q.t == VT_DIM && (q.s == U_DEG || q.s == U_RAD || q.s == U_TURN || str_unit(es, q, "grad")) {
                    ang = tm_angle(es, q);
                    if old { ang = D_PI / 2.0 - ang; }
                }
                if q.t == VT_NUM && q.a == 0.0 { ang = 0.0; }
                if q.t == VT_FUNC { ang = css_calc_tok(es, q, fs, 0.0) * D_PI / 180.0; }
                j += 1;
            }
            var sx = 0.0;
            var sy = 0.0;
            for k in mark..e { let q = es.vt[k]; if q.t != VT_IDENT { continue; } if q.s == W_LEFT { sx = -1.0; } else if q.s == W_RIGHT { sx = 1.0; } else if q.s == W_TOP { sy = -1.0; } else if q.s == W_BOTTOM { sy = 1.0; } }
            if old { sx = 0.0 - sx; sy = 0.0 - sy; }
            if sx != 0.0 && sy != 0.0 { ang = m_atan2(sx * h, 0.0 - sy * w); }
            else if sx > 0.0 { ang = D_PI / 2.0; } else if sx < 0.0 { ang = 1.5 * D_PI; } else if sy < 0.0 { ang = 0.0; } else if sy > 0.0 { ang = D_PI; }
            i = e + 1;
        }
        let dx = m_sin(ang);
        let dy = 0.0 - m_cos(ang);
        len = max(0.0001, abs_f(w * dx) + abs_f(h * dy));
        gr.dx = dx / len;
        gr.dy = dy / len;
        gr.x -= dx * len / 2.0;
        gr.y -= dy * len / 2.0;
    } else {
        var at = e;
        var from = 0.0;
        if !coloured {
            for k in mark..e { if es.vt[k].t == VT_IDENT && str_eq_ascii(es, es.vt[k].s, "at") { at = k; } }
            var stop = e;
            for k in at..e { if es.vt[k].t == VT_IDENT && str_eq_ascii(es, es.vt[k].s, "in") { stop = k; } }
            if at + 1 < stop {
                // Bound CSS lengths before deriving radii or normalizing
                // stop positions. Infinity / Infinity would lose the stop.
                let px, py = place_at(es, at + 1, stop, fs, w / z, h / z);
                gr.x = css_finite(px) * z;
                gr.y = css_finite(py) * z;
            }
            i = e + 1;
        } else { at = mark; }
        if gr.k == 2 {
            for k in mark..at { let q = es.vt[k]; if q.t == VT_DIM { from = tm_angle(es, q); } else if q.t == VT_FUNC { from = css_calc_tok(es, q, fs, 0.0) * D_PI / 180.0; } }
            gr.dx = from;
        } else {
            let nx = min(abs_f(gr.x), abs_f(w - gr.x)); let ny = min(abs_f(gr.y), abs_f(h - gr.y));
            let mx = max(abs_f(gr.x), abs_f(w - gr.x)); let my = max(abs_f(gr.y), abs_f(h - gr.y));
            var circle = false;
            var size: i64 = 3; // 0 closest side, 1 farthest side, 2 closest corner, 3 farthest corner, 4 lengths
            var n: i64 = 0;
            var r0_ = 0.0;
            var r1_ = 0.0;
            for k in mark..at {
                let q = es.vt[k];
                if q.t == VT_IDENT {
                    if str_eq_ascii(es, q.s, "circle") { circle = true; }
                    else if str_eq_ascii(es, q.s, "closest-side") { size = 0; } else if str_eq_ascii(es, q.s, "farthest-side") { size = 1; }
                    else if str_eq_ascii(es, q.s, "closest-corner") { size = 2; } else if str_eq_ascii(es, q.s, "farthest-corner") { size = 3; }
                    continue;
                }
                var base = w / z;
                if n > 0 { base = h / z; }
                let d = css_finite(css_calc_tok(es, q, fs, base)) * z;
                if n == 0 { r0_ = d; r1_ = d; } else { r1_ = d; }
                n += 1;
                size = 4;
            }
            if size == 4 { gr.dx = r0_; gr.dy = r1_; }
            else {
                var sx = mx; var sy = my;
                if size == 0 || size == 2 { sx = nx; sy = ny; }
                if circle {
                    var r = sqrt(sx * sx + sy * sy);
                    if size == 0 { r = min(sx, sy); } else if size == 1 { r = max(sx, sy); }
                    gr.dx = r; gr.dy = r;
                }
                else if size < 2 { gr.dx = sx; gr.dy = sy; }
                else { gr.dx = sx * 1.4142135623731; gr.dy = sy * 1.4142135623731; }
            }
            gr.dx = max(gr.dx, 0.0001);
            gr.dy = max(gr.dy, 0.0001);
            len = gr.dx;
        }
    }
    // Keep functional colors until we know the interpolation space. A
    // modern color anywhere in the list changes the default to Oklab.
    let prev_node = es.cx_node; let prev_st = es.cx_st; let prev_lh = es.cx_lh;
    es.cx_node = es.styles[st].node; es.cx_st = st; es.cx_lh = st;
    while i < end {
        var color: i64 = -1;
        var c: i64 = -1;
        var n: i64 = 0;
        var p0 = UNSET;
        var p1 = UNSET;
        while i < end && !(es.vt[i].t == VT_CHAR && es.vt[i].s == ',') {
            let q = es.vt[i];
            i += 1;
            if q.t == VT_FUNC && col_is(es, q.s) {
                es.col_cur = s_color_own(es, st);
                es.col_night = s_night(es, st);
                let raw = col_token(es, q);
                if raw.ok {
                    let legacy = raw.sp == CS_SRGB || raw.sp == CS_HSL || raw.sp == CS_HWB;
                    if gr.space < 0 && (!legacy || raw.none != 0 || str_eq_ascii(es, q.s, "color")) {
                        gr.space = CS_OKLAB;
                    }
                    color = es.gcolors.len;
                    es.gcolors.push(raw);
                    c = col_bytes(raw);
                    continue;
                }
            } else {
                let d = stop_color(es, st, q);
                if d >= 0 { c = d; continue; }
            }
            var p = UNSET;
            if q.t == VT_DIM && q.s == U_PCT { p = q.a / 100.0; }
            else if gr.k == 2 {
                if q.t == VT_DIM { p = tm_angle(es, q) / (2.0 * D_PI); } else if q.t == VT_NUM { p = 0.0; } else if q.t == VT_FUNC { p = css_calc_tok(es, q, fs, 360.0) / 360.0; }
            }
            else if q.t == VT_DIM || q.t == VT_NUM || q.t == VT_FUNC { p = css_finite(css_calc_tok(es, q, fs, len / z)) * z / len; }
            if p == UNSET { continue; }
            if n == 0 { p0 = p; } else { p1 = p; }
            n += 1;
        }
        i += 1;
        es.gstops.push(GStop { p: p0, c: c, color: color });
        if n > 1 { es.gstops.push(GStop { p: p1, c: c, color: color }); }
    }
    es.cx_node = prev_node; es.cx_st = prev_st; es.cx_lh = prev_lh;
    es.vt.resize(mark);
    if gr.space >= 0 {
        for j in es.gcolors.len { es.gcolors[j] = col_in(es.gcolors[j], gr.space); }
        for j in es.gstops.len {
            let stop = es.gstops[j];
            if stop.c >= 0 && stop.color < 0 {
                es.gstops[j].color = es.gcolors.len;
                es.gcolors.push(col_in(col_of_bytes(stop.c), gr.space));
            }
        }
    }
    grad_fix(es, gr.space >= 0);
    if gr.space >= 0 && !gr.rep { grad_edges(es, gr); }
    return gr;
}
// Carry missing components to the edges too. The byte color on the
// authored stop predates interpolation, so it still has zeros there.
fn grad_edges(es: Es&, gr: Grad) {
    let n = es.gstops.len;
    if n < 2 { return; }
    let last = es.gstops[n - 1];
    let prev = es.gstops[n - 2];
    if last.color >= 0 && prev.color >= 0 && es.gcolors[last.color].none != 0 {
        let c = col_interpolate(es.gcolors[prev.color], es.gcolors[last.color], gr.space, gr.hue, 0.0);
        es.gstops[n - 1].c = col_bytes(c);
    }
    let first = es.gstops[0];
    let next = es.gstops[1];
    if first.color < 0 || next.color < 0 { return; }
    var start = es.gcolors[first.color];
    if start.none == 0 { return; }
    let resolved = col_interpolate(start, es.gcolors[next.color], gr.space, gr.hue, 1.0);
    es.gstops[0].c = col_bytes(resolved);
    // Chromium pads the start of a normalized gradient with the
    // unfilled color at zero. An extended range or a longer hue arc
    // instead clamps to the first resolved stop.
    if first.p <= 0.0 || last.p > 1.0 || gr.hue == 1 || start.none == resolved.none { return; }
    if (start.none & 8) != 0 { start.al = 0.0; }
    start.none = 0;
    es.gstops[0].color = es.gcolors.len;
    es.gcolors.push(resolved);
    es.gstops.push(last);
    for j in 1..n { es.gstops[n - j] = es.gstops[n - j - 1]; }
    es.gstops[0] = GStop { p: 0.0, c: first.c, color: es.gcolors.len };
    es.gcolors.push(start);
}
// Gives every stop a place, and turns the middles between stops into stops.
fn grad_fix(es: Es&, typed: bool) {
    let n = es.gstops.len;
    if n == 0 { return; }
    if es.gstops[0].p == UNSET { es.gstops[0].p = 0.0; }
    if es.gstops[n - 1].p == UNSET { es.gstops[n - 1].p = 1.0; }
    var top = es.gstops[0].p;
    for i in n { let p = es.gstops[i].p; if p == UNSET { continue; } if p < top { es.gstops[i].p = top; } else { top = p; } }
    var j: i64 = 1;
    while j < n {
        if es.gstops[j].p != UNSET { j += 1; continue; }
        var e = j;
        while es.gstops[e].p == UNSET { e += 1; }
        let p0 = es.gstops[j - 1].p;
        let p1 = es.gstops[e].p;
        for q in j..e { es.gstops[q].p = p0 + (p1 - p0) * ((q - j + 1) as f64) / ((e - j + 1) as f64); }
        j = e;
    }
    for i in n {
        let s = es.gstops[i];
        if s.c >= 0 || i == 0 || i == n - 1 { if s.c >= 0 { es.gstops.push(s); } continue; }
        let a = es.gstops[i - 1];
        let b = es.gstops[i + 1];
        if a.c < 0 || b.c < 0 || b.p <= a.p { continue; }
        let mid = (s.p - a.p) / (b.p - a.p);
        if mid <= 0.0 { es.gstops.push(GStop { p: s.p, c: b.c }); continue; }
        if mid >= 1.0 { es.gstops.push(GStop { p: s.p, c: a.c }); continue; }
        let pow_ = -0.6931471805599453 / m_log(mid);
        // Subdividing a polar segment would choose a new hue arc at
        // every subdivision. Apply the hint to the original segment.
        if typed {
            es.gstops[es.gstops.len - 1].power = pow_;
            continue;
        }
        for k in 1..32 {
            let t = (k as f64) / 32.0;
            es.gstops.push(GStop { p: a.p + (b.p - a.p) * t, c: mix_color(a.c, b.c, m_pow(t, pow_)) });
        }
    }
    let m = es.gstops.len - n;
    for i in m { let s = es.gstops[n + i]; es.gstops[i] = s; }
    es.gstops.resize(m);
}
// Between two colours, multiplied by their alphas.
fn mix_color(a: i64, b: i64, k: f64) -> i64 {
    let aa = (a & 255) as f64;
    let ba = (b & 255) as f64;
    let o = aa + (ba - aa) * k;
    if o <= 0.0 { return 0; }
    var out_: i64 = 0;
    for s in 3 {
        let sh = 24 - s * 8;
        let x = ((a >> sh) & 255) as f64 * aa;
        let y = ((b >> sh) & 255) as f64 * ba;
        out_ = out_ * 256 + clamp8((x + (y - x) * k) / o);
    }
    return out_ * 256 + clamp8(o);
}
fn grad_at(es: const Es&, g: Grad, u: f64, v: f64) -> i64 {
    let n = es.gstops.len;
    if n == 0 { return 0; }
    var t = 0.0;
    if g.k == 0 { t = (u - g.x) * g.dx + (v - g.y) * g.dy; }
    else if g.k == 1 { let x = (u - g.x) / g.dx; let y = (v - g.y) / g.dy; t = sqrt(x * x + y * y); }
    else { t = (m_atan2(u - g.x, g.y - v) - g.dx) / (2.0 * D_PI); t = t - floor(t); }
    let first = es.gstops[0];
    let last = es.gstops[n - 1];
    if g.rep {
        let d = last.p - first.p;
        if d <= 0.000001 { return last.c; }
        let k = (t - first.p) / d;
        t = first.p + (k - floor(k)) * d;
    }
    if t < first.p { return first.c; }
    if t >= last.p { return last.c; }
    for i in 1..n {
        let b = es.gstops[i];
        if t < b.p {
            let a = es.gstops[i - 1];
            if g.space >= 0 && a.color >= 0 && b.color >= 0 {
                var f = (t - a.p) / (b.p - a.p);
                if a.power != 1.0 { f = m_pow(f, a.power); }
                return col_bytes(col_interpolate(es.gcolors[a.color], es.gcolors[b.color], g.space, g.hue, 1.0 - f));
            }
            if a.c == b.c { return a.c; }
            return mix_color(a.c, b.c, (t - a.p) / (b.p - a.p));
        }
    }
    return last.c;
}

// ------------------------------------------------------------ backgrounds
// A box's rectangle less its borders, or its paddings too.
fn box_part(es: const Es&, b: i64, r: Rect, how: i64) -> Rect {
    let q = es.boxes[b];
    if how == 0 { return r; }
    var t = lb_bt(es, q); var rt = lb_br(es, q); var bt = lb_bb(es, q); var l = lb_bl(es, q);
    if how == 2 { t += lb_pt(es, q); rt += lb_pr(es, q); bt += lb_pb(es, q); l += lb_pl(es, q); }
    return Rect { x: r.x + l, y: r.y + t, w: max(0.0, r.w - l - rt), h: max(0.0, r.h - t - bt) };
}
// Which box of its own a value names: 0 border, 1 padding, 2 content, 3 none of them.
fn named_box(es: const Es&, st: i64, p: i64, k: i64) -> i64 {
    if list_is(es, st, p, k, "padding-box") { return 1; }
    if list_is(es, st, p, k, "content-box") || list_is(es, st, p, k, "fill-box") { return 2; }
    if list_is(es, st, p, k, "no-clip") { return 3; }
    if list_is(es, st, p, k, "text") { return 4; }
    return 0;
}
fn shape_part(es: const Es&, b: i64, s: const Shape&, how: i64) -> Shape {
    let q = es.boxes[b];
    let z = es.p_s;
    if how == 1 { return shape_inset(s, 0.0, r0(lb_bt(es, q) * z), r0(lb_br(es, q) * z), r0(lb_bb(es, q) * z), r0(lb_bl(es, q) * z)); }
    if how == 2 { return shape_inset(s, 0.0, r0((lb_bt(es, q) + lb_pt(es, q)) * z), r0((lb_br(es, q) + lb_pr(es, q)) * z), r0((lb_bb(es, q) + lb_pb(es, q)) * z), r0((lb_bl(es, q) + lb_pl(es, q)) * z)); }
    return s;
}
// The background of a row, a group of rows or a column shows only behind its
// cells when there is space between them. The table's info then, or -1.
fn cells_filled(es: const Es&, b: i64) -> i64 {
    let kind = es.boxes[b].kind;
    if kind != BX_ROW && kind != BX_GROUP && kind != BX_COL { return -1; }
    var tbl = es.boxes[b].parent;
    while tbl >= 0 && es.boxes[tbl].kind != BX_TABLE { tbl = es.boxes[tbl].parent; }
    let id = if tbl >= 0 { bx_tbl(es, tbl) } else { -1 };
    if id < 0 || table_collapsed(es, tbl) { return -1; }
    // A short row leaves uncovered slots even with no border spacing.
    let sparse = kind == BX_COL && es.tinfo[id].cells_n < es.tinfo[id].nc * es.tinfo[id].nr;
    return if sparse || table_spacing(es, tbl) > 0.0 || table_rowspacing(es, tbl) > 0.0 { id } else { -1 };
}
// A box's background: its colour and images, in a shape.
fn draw_backgrounds(es: Es&, b: i64, s: const Shape&, r: Rect) {
    let st = es.boxes[b].st;
    let color = s_color(es, st, X_BACKGROUND_COLOR);
    let images = sv(es, st, X_BACKGROUND_IMAGE).k == CV_STR;
    if (color & 255) == 0 && !images { return; }
    let bk = es.boxes[b].kind;
    if bk == BX_ROW || bk == BX_GROUP || bk == BX_COL {
        let id = cells_filled(es, b);
        if id >= 0 {
            let t = es.tinfo[id];
            let ox0 = es.cx0; let oy0 = es.cy0; let ox1 = es.cx1; let oy1 = es.cy1;
            let last = list_len(es, st, X_BACKGROUND_IMAGE) - 1;
            let how = named_box(es, st, X_BACKGROUND_CLIP, last);
            let c = shape_part(es, b, s, how);
            for i in t.cells..t.cells + t.cells_n {
                let g = es.tcells[i];
                let cell = g.box;
                if es.boxes[cell].hid { continue; }
                var hit = false;
                if bk == BX_ROW { hit = es.boxes[cell].parent == b; }
                else if bk == BX_GROUP { let rp = es.boxes[cell].parent; hit = rp >= 0 && es.boxes[rp].parent == b; }
                else {
                    for col in g.c..g.c + g.cs {
                        if es.tcols[t.cols + col * 2] == b || es.tcols[t.cols + col * 2 + 1] == b { hit = true; break; }
                    }
                }
                if !hit { continue; }
                let q = es.boxes[cell];
                // Intersect with each cell fragment separately. Its bounding
                // rectangle includes border spacing and gaps between columns.
                let count = lb_sl_n(es, q);
                for part in max(count, 1) {
                    var x = q.ax; var y = q.ay; var w = q.w; var h = q.h;
                    if count > 0 {
                        let piece = es.slices[lb_sl(es, q) + part];
                        x += piece.x; y += piece.y; w = piece.w; h = piece.h;
                    }
                    let cx0 = max(ox0, r0(dev_x(es, x)) as! i64);
                    let cy0 = max(oy0, r0(dev_y(es, y)) as! i64);
                    let cx1 = min(ox1, r0(dev_x(es, x + w)) as! i64);
                    let cy1 = min(oy1, r0(dev_y(es, y + h)) as! i64);
                    if cx1 <= cx0 || cy1 <= cy0 { continue; }
                    es.cx0 = cx0; es.cy0 = cy0; es.cx1 = cx1; es.cy1 = cy1;
                    fill_shape(es, c, color, 1.0);
                    if images { draw_layers(es, b, b, s, r, false); }
                }
            }
            es.cx0 = ox0; es.cy0 = oy0; es.cx1 = ox1; es.cy1 = oy1;
            return;
        }
    }
    if !images {
        let clip_v = sv(es, st, X_BACKGROUND_CLIP);
        if clip_v.k == CV_KW && clip_v.a == (W_BORDER_BOX as f64) {
            fill_shape(es, s, color, 1.0);
            return;
        }
    }
    let last = if images { list_len(es, st, X_BACKGROUND_IMAGE) - 1 } else { 0 };
    let how = named_box(es, st, X_BACKGROUND_CLIP, last);
    if how == 4 { draw_text_background(es, b, s, r, color); return; }
    let c = shape_part(es, b, s, how);
    fill_shape(es, c, color, 1.0);
    if images { draw_layers(es, b, b, s, r, false); }
}
// A background that shows through the letters only.
fn draw_text_background(es: Es&, b: i64, s: const Shape&, r: Rect, color: i64) {
    let x0 = max(es.cx0, floor(s.x0) as! i64); let y0 = max(es.cy0, floor(s.y0) as! i64);
    let w = min(es.cx1, ceil_f(s.x1) as! i64) - x0; let h = min(es.cy1, ceil_f(s.y1) as! i64) - y0;
    if w <= 0 || h <= 0 { return; }
    let fx = x0 as f64; let fy = y0 as f64;
    let v = layer_open(es, x0, y0, w, h);
    var in_ = s;
    in_.x0 -= fx; in_.x1 -= fx; in_.y0 -= fy; in_.y1 -= fy;
    fill_shape(es, in_, color, 1.0);
    draw_layers(es, b, b, in_, r, false);
    let v2 = layer_open(es, 0, 0, w, h);
    for i in es.dl.len {
        let d = es.dl[i];
        if d.k != 2 { continue; }
        let f = es.frags[d.f];
        if f.k != 1 || f.n == 0 { continue; }
        var p = f.box;
        while p >= 0 && p != b { p = es.boxes[p].parent; }
        if p < 0 { continue; }
        let q = es.boxes[f.box];
        es.cx0 = 0; es.cy0 = 0; es.cx1 = w; es.cy1 = h;
        draw_text(es, q.st, f.s, f.n, text_ink_x(es, f, q.st, q.ax + f.x), q.ay + f.base, 255, 1.0, 0.0);
    }
    layer_close(es, v2);
    for i in w * h { let a = es.la[es.la_at + i] as f64; let k = es.lay[i * 4 + 3] as f64; es.la[es.la_at + i] = (a * k / 255.0 + 0.5) as! u8; }
    layer_close(es, v);
    es.cx0 = x0; es.cy0 = y0; es.cx1 = x0 + w; es.cy1 = y0 + h;
    layer_onto(es, x0, y0, w, h, 1.0, 0);
}
// The images of box b's background, the last first. Their places are of box
// `from`, at the rectangle r.
recursive fn draw_layers(es: Es&, b: i64, from: i64, s: const Shape&, r: Rect, canvas: bool) {
    let st = es.boxes[b].st;
    var k = list_len(es, st, X_BACKGROUND_IMAGE) - 1;
    while k >= 0 {
        let how = named_box(es, st, X_BACKGROUND_CLIP, k);
        var c = s;
        if !canvas { c = shape_part(es, b, s, how); }
        let mode = list_mode(es, st, k);
        draw_layer(es, st, from, false, k, c, r, mode);
        k -= 1;
    }
}
fn list_mode(es: Es&, st: i64, k: i64) -> i64 {
    let v = sv(es, st, X_BACKGROUND_BLEND_MODE);
    if v.k == CV_KW { return blend_mode(es, v.s); }
    if v.k != CV_STR { return 0; }
    let lo, hi = list_at(es, st, X_BACKGROUND_BLEND_MODE, k);
    var a = lo;
    while a < hi && is_css_space(es.units[a] as i64) { a += 1; }
    let id = atom_units(es, es.units[a..hi]);
    return blend_mode(es, id);
}
// A separate axis has its own period. Select by the image index, never
// by the length of the other axis or a reserialized pair.
fn background_axis(es: Es&, st0: i64, x: bool, k: i64, free: f64, paired: f64) -> f64 {
    let axis = if x { atom(es,"background-position-x") } else { atom(es,"background-position-y") };
    let names = [axis, es.css_names[X_BACKGROUND_POSITION], atom(es,"background"), atom(es,"all")];
    var st = st0;
    while st >= 0 {
        let v, _owner = style_kept(es, es.cvars[..], es.styles[..], st, names, false, false);
        if v >= 0 && es.cvars[v].val >= 0 && str_is_nocase(es, es.cvars[v].val, "inherit") {
            st = es.styles[st].parent;
            continue;
        }
        let separate = v >= 0 && es.cvars[v].name == axis;
        if !separate && st == st0 { return paired; }
        if separate && es.cvars[v].val < 0 { return 0.0; }
        let value = if separate { CVal { k: CV_STR, s: es.cvars[v].val } } else { sv(es,st,X_BACKGROUND_POSITION) };
        let lo, hi = list_value_at(es,value,k);
        let m = es.vt.len;
        css_tokens(es,lo,hi);
        let fs = fs_for(es,st);
        if !separate {
            let px, py = place_at(es,m,es.vt.len,fs,free,free);
            es.vt.resize(m);
            return if x { px } else { py };
        }
        if es.vt.len == m { return 0.0; }
        let a = es.vt[m];
        let last = es.vt[es.vt.len - 1];
        es.vt.resize(m);
        return axis_offset(es,st,x,a,last,fs,free);
    }
    return 0.0;
}
// A bare offset always starts at the left or top, even after an
// entry measured from the opposite edge.
fn axis_offset(es: Es&, st: i64, x: bool, a: VTok, last: VTok, fs: f64, free: f64) -> f64 {
    if a.t != VT_IDENT { return side_part(es,a,fs,free); }
    if a.s == W_CENTER { return free / 2.0; }
    let offset = if last.t == VT_IDENT { 0.0 } else { side_part(es,last,fs,free) };
    var reverse = a.s == W_RIGHT || a.s == W_BOTTOM;
    if str_eq_ascii(es,a.s,"x-start") || str_eq_ascii(es,a.s,"x-end") ||
        str_eq_ascii(es,a.s,"y-start") || str_eq_ascii(es,a.s,"y-end") {
        let across = s_kw(es,st,X_WRITING_MODE) == W_HORIZONTAL_TB;
        let start = flow_prop(es,st,if across == x { X_LEFT } else { X_TOP });
        reverse = (start == X_RIGHT || start == X_BOTTOM) != has_ascii_end(es,a.s,"-end");
    }
    return if reverse { free - offset } else { offset };
}
// One image of a background (or a mask), in shape s.
recursive fn draw_layer(es: Es&, st: i64, b: i64, mask: bool, k: i64, s: const Shape&, r: Rect, mode: i64) {
    var base = X_BACKGROUND_IMAGE; var at_ = X_BACKGROUND_POSITION; var size_ = X_BACKGROUND_SIZE; var rep_ = X_BACKGROUND_REPEAT; var org_ = X_BACKGROUND_ORIGIN;
    if mask { base = X_MASK_IMAGE; at_ = X_MASK_POSITION; size_ = X_MASK_SIZE; rep_ = X_MASK_REPEAT; org_ = X_MASK_ORIGIN; }
    let z = es.p_s;
    let fs = fs_for(es, st);
    let mark = es.vt.len;
    let lo, hi = list_at(es, st, base, k);
    css_tokens(es, lo, hi);
    if es.vt.len == mark { return; }
    let tok = es.vt[mark];
    es.vt.resize(mark);
    let pic = pic_of(es, tok, false, st, sv(es, st, base).source);
    if pic.k == 0 { return; }
    // where it goes
    var area = if b < 0 { r } else { box_part(es, b, r, named_box(es, st, org_, k)) };
    if !mask && list_is(es, st, X_BACKGROUND_ATTACHMENT, k, "fixed") && (b < 0 || bx_tf(es, b) < 0) { area = Rect { x: es.doc_sx, y: es.doc_sy, w: es.vw, h: es.vh }; }
    let ax = r0(dev_x(es, area.x)); let ay = r0(dev_y(es, area.y));
    let w = r0(dev_x(es, area.x + area.w)) - ax; let h = r0(dev_y(es, area.y + area.h)) - ay;
    // how big a piece is
    var tw = pic.w * z * es.cx_zoom; var th = pic.h * z * es.cx_zoom;
    let ratio = pic.r;
    var auto_w = true; var auto_h = true;
    let a0, a1 = list_at(es, st, size_, k);
    css_tokens(es, a0, a1);
    let n = es.vt.len - mark;
    let fits = n > 0 && es.vt[mark].t == VT_IDENT && es.vt[mark].s != W_AUTO;
    if n > 0 && es.vt[mark].t != VT_IDENT { let q = es.vt[mark]; auto_w = false; tw = max(0.0, css_calc_tok(es, q, fs, w / z) * z); }
    if n > 1 && es.vt[mark + 1].t != VT_IDENT { let q = es.vt[mark + 1]; auto_h = false; th = max(0.0, css_calc_tok(es, q, fs, h / z) * z); }
    if fits || (auto_w && auto_h && tw <= 0.0 && th <= 0.0) {
        if ratio <= 0.0 { tw = w; th = h; }
        else {
            // the side that fits does so exactly
            var byw = w / ratio <= h;
            if fits && es.vt[mark].s == W_COVER { byw = !byw; }
            if byw { tw = w; th = w / ratio; } else { th = h; tw = h * ratio; }
        }
        if fits { auto_w = false; auto_h = false; }
    }
    else if auto_w && auto_h {
        if tw <= 0.0 { if ratio > 0.0 { tw = th * ratio; } else { tw = w; } }
        if th <= 0.0 { if ratio > 0.0 { th = tw / ratio; } else { th = h; } }
    }
    else if auto_h { if ratio > 0.0 { th = tw / ratio; } else if th <= 0.0 { th = h; } }
    else if auto_w { if ratio > 0.0 { tw = th * ratio; } else if tw <= 0.0 { tw = w; } }
    let sized = ratio > 0.0;
    es.vt.resize(mark);
    if tw <= 0.0 || th <= 0.0 { return; }
    // how it repeats
    var rx: i64 = 1; var ry: i64 = 1; // 0 not, 1 over and over, 2 spaced, 3 rounded
    let b0, b1 = list_at(es, st, rep_, k);
    css_tokens(es, b0, b1);
    let rn = es.vt.len - mark;
    if rn > 0 {
        let q = es.vt[mark].s;
        if str_eq_ascii(es, q, "repeat-x") { ry = 0; }
        else if str_eq_ascii(es, q, "repeat-y") { rx = 0; }
        else {
            rx = repeat_of(es, q);
            ry = rx;
            if rn > 1 { ry = repeat_of(es, es.vt[mark + 1].s); }
        }
    }
    es.vt.resize(mark);
    if rx == 3 && w > 0.0 { let c = max(1.0, r0(w / tw)); let nw = w / c; if auto_h && ry != 3 && sized { th = th * nw / tw; } tw = nw; }
    if ry == 3 && h > 0.0 { let c = max(1.0, r0(h / th)); let nh = h / c; if auto_w && rx != 3 && sized { tw = tw * nh / th; } th = nh; }
    let c0, c1 = list_at(es, st, at_, k);
    css_tokens(es, c0, c1);
    let fw = (w - tw) / z; let fh = (h - th) / z;
    let px, py = place_at(es, mark, es.vt.len, fs, fw, fh);
    es.vt.resize(mark);
    let axes = !mask && es.styles[st].vars >= 0;
    var ox = ax + (if axes { background_axis(es,st,true,k,fw,px) } else { px }) * z;
    var oy = ay + (if axes { background_axis(es,st,false,k,fh,py) } else { py }) * z;
    var stepx = tw; var stepy = th;
    if rx == 2 { let c = floor(w / tw + 0.0001); if c >= 2.0 { ox = ax; stepx = tw + (w - c * tw) / (c - 1.0); } else { rx = 0; } }
    if ry == 2 { let c = floor(h / th + 0.0001); if c >= 2.0 { oy = ay; stepy = th + (h - c * th) / (c - 1.0); } else { ry = 0; } }
    // whole pixels, where the size allows
    if abs_f(tw - r0(tw)) < 0.01 || rx == 0 { let e = r0(ox + tw); ox = r0(ox); if rx == 0 { tw = max(1.0, e - ox); stepx = tw; } }
    if abs_f(th - r0(th)) < 0.01 || ry == 0 { let e = r0(oy + th); oy = r0(oy); if ry == 0 { th = max(1.0, e - oy); stepy = th; } }
    draw_tiles(es, st, pic, tok, s, ox, oy, tw, th, stepx, stepy, rx != 0, ry != 0, mode);
}
fn repeat_of(es: const Es&, s: i64) -> i64 {
    if str_eq_ascii(es, s, "no-repeat") { return 0; }
    if str_eq_ascii(es, s, "space") { return 2; }
    if str_eq_ascii(es, s, "round") { return 3; }
    return 1;
}
// Fills shape s with copies of a picture, tw x th pixels, the first at (ox, oy).
fn draw_tiles(es: Es&, st: i64, pic: Pic, tok: VTok, s: const Shape&, ox: f64, oy: f64, tw: f64, th: f64, stepx: f64, stepy: f64, rx: bool, ry: bool, mode: i64) {
    var x0 = max(es.cx0, floor(s.x0) as! i64); var y0 = max(es.cy0, floor(s.y0) as! i64);
    var x1 = min(es.cx1, ceil_f(s.x1) as! i64); var y1 = min(es.cy1, ceil_f(s.y1) as! i64);
    if !rx { x0 = max(x0, floor(ox) as! i64); x1 = min(x1, ceil_f(ox + tw) as! i64); }
    if !ry { y0 = max(y0, floor(oy) as! i64); y1 = min(y1, ceil_f(oy + th) as! i64); }
    if x1 <= x0 || y1 <= y0 { return; }
    var gr = Grad { k: 0, rep: false, x: 0.0, y: 0.0, dx: 0.0, dy: 0.0 };
    var m = Img { w: 1, h: 1, at: 0, room: 0 };
    var kx = 1.0; var ky = 1.0;
    var lw: i64 = 0; var lh: i64 = 0;
    let cut = es.tile_cut;
    if cut.on && pic.k == 3 { gr = grad_parse(es, tok, cut.iw * es.p_s, cut.ih * es.p_s, st); if es.gstops.len == 0 { return; } kx = cut.w * es.p_s / tw; ky = cut.h * es.p_s / th; }
    else if cut.on && pic.k == 1 { m = es.imgs[pic.img]; kx = cut.w / tw; ky = cut.h / th; }
    else if cut.on {
        // as large as makes the part as large as it's drawn
        kx = max(cut.iw * tw / cut.w / 3000.0, 1.0); ky = max(cut.ih * th / cut.h / 3000.0, 1.0);
        let gw = cut.iw * tw / cut.w / kx; let gh = cut.ih * th / cut.h / ky;
        lw = max(1, ceil_f(gw) as! i64);
        lh = max(1, ceil_f(gh) as! i64);
        svg_tile(es, pic.node, lw, lh, gw, gh, st_zoom(es, st));
    }
    else if pic.k == 3 { gr = grad_parse(es, tok, tw, th, st); if es.gstops.len == 0 { return; } }
    else if pic.k == 1 { m = es.imgs[pic.img]; kx = (m.w as f64) / tw; ky = (m.h as f64) / th; }
    else {
        lw = min(4000, ceil_f(tw) as! i64);
        lh = min(4000, ceil_f(th) as! i64);
        svg_tile(es, pic.node, lw, lh, tw, th, st_zoom(es, st));
    }
    let near = s_says(es, st, X_IMAGE_RENDERING, "pixelated") || s_says(es, st, X_IMAGE_RENDERING, "crisp-edges");
    let round = is_round(s);
    // Axis-aligned gradients need only one color conversion per visible
    // column or row. Keep coverage and blending per pixel.
    let linear = pic.k == 3 && !cut.on && gr.k == 0;
    let vertical = linear && abs_f(gr.dx) <= abs_f(gr.dy) * 1.0e-15;
    // Pre-rasterize small integer-sized repeating gradient tiles (e.g. radial dot grids)
    // so repeating across large areas evaluates grad_at once per tile pixel instead of per output pixel.
    if pic.k == 3 && !cut.on && !vertical && (rx || ry) &&
       abs_f(stepx - tw) < 1.0e-6 && abs_f(stepy - th) < 1.0e-6 &&
       tw >= 1.0 && th >= 1.0 && tw <= 128.0 && th <= 128.0 &&
       abs_f(tw - floor(tw + 0.5)) < 1.0e-6 && abs_f(th - floor(th + 0.5)) < 1.0e-6 {
        let itw = floor(tw + 0.5) as! i64;
        let ith = floor(th + 0.5) as! i64;
        if (x1 - x0) * (y1 - y0) > itw * ith * 2 {
            let ox0 = floor(ox) as! i64;
            let oy0 = floor(oy) as! i64;
            var u_lut: f64[128] = [0.0; 128];
            for tx in itw {
                let fx_t = ((ox0 + tx) as f64) + 0.5;
                u_lut[tx] = fx_t - ox - floor((fx_t - ox) / tw) * tw;
            }
            var tile_c: i64[>..] = [];
            tile_c.resize(itw * ith, 0);
            var row_nonempty: bool[128] = [false; 128];
            for ty in ith {
                let fy_t = ((oy0 + ty) as f64) + 0.5;
                let v_t = fy_t - oy - floor((fy_t - oy) / th) * th;
                let roff = ty * itw;
                var any = false;
                for tx in itw {
                    let c = grad_at(es, gr, u_lut[tx], v_t);
                    tile_c[roff + tx] = c;
                    if (c & 255) != 0 { any = true; }
                }
                row_nonempty[ty] = any;
            }
            var tx_start = (x0 - ox0) % itw;
            if tx_start < 0 { tx_start += itw; }
            for y in y0..y1 {
                var ty = (y - oy0) % ith;
                if ty < 0 { ty += ith; }
                if !row_nonempty[ty] { continue; }
                let roff = ty * itw;
                let fy = (y as f64) + 0.5;
                var tx = tx_start;
                for x in x0..x1 {
                    let c = tile_c[roff + tx];
                    tx += 1;
                    if tx == itw { tx = 0; }
                    let ca = c & 255;
                    if ca == 0 { continue; }
                    var cov = (ca as f64) / 255.0;
                    if round {
                        let sc = shape_cov(s, (x as f64) + 0.5, fy);
                        if sc <= 0.0 { continue; }
                        cov = cov * sc;
                    }
                    let c2 = if mode > 0 { blended(es, x, y, c, mode) } else { c };
                    blend(es, x, y, c2, cov);
                }
            }
            return;
        }
    }
    var ramp: i64[>..] = [];
    if linear && !vertical && abs_f(gr.dy) <= abs_f(gr.dx) * 1.0e-15 {
        for x in x0..x1 {
            let fx = (x as f64) + 0.5;
            let u = fx - ox - floor((fx - ox) / stepx) * stepx;
            ramp.push(grad_at(es, gr, u, gr.y));
        }
    }
    let fast_vgrad = vertical && mode == 0 && !cut.on && !es.sh_on && !es.cm_on &&
        (!rx || abs_f(stepx - tw) < 1.0e-6) &&
        (!round || (s.tl_dx >= 0.0 && s.tr_dx >= 0.0 && s.br_dx >= 0.0 && s.bl_dx >= 0.0));
    if fast_vgrad {
        let lv = if round { down_of(s.tl, s.tlv) } else { 0.0 };
        let rv = if round { down_of(s.tr, s.trv) } else { 0.0 };
        let bv = if round { down_of(s.br, s.brv) } else { 0.0 };
        let kv = if round { down_of(s.bl, s.blv) } else { 0.0 };
        let pw = es.pw;
        for y in y0..y1 {
            let fy = (y as f64) + 0.5;
            let v = fy - oy - floor((fy - oy) / stepy) * stepy;
            if v >= th { continue; }
            let c = grad_at(es, gr, gr.x, v);
            let ca = c & 255;
            if ca == 0 { continue; }
            let cr = ((c >> 24) & 255) as! u8;
            let cg = ((c >> 16) & 255) as! u8;
            let cb = ((c >> 8) & 255) as! u8;
            if !round {
                if ca == 255 { fill_opaque_span(es, y * pw + x0, x1 - x0, cr, cg, cb, c); }
                else { fill_span_alpha(es, y, x0, x1, cr, cg, cb, (ca as f64) / 255.0); }
                continue;
            }
            let fa = (ca as f64) / 255.0;
            if fy < s.y0 || fy >= s.y1 {
                for x in x0..x1 { blend(es, x, y, c, fa * shape_cov(s, (x as f64) + 0.5, fy)); }
                continue;
            }
            var lc = s.x0;
            if s.tl > 0.0 && fy < s.y0 + lv { lc = max(lc, s.x0 + s.tl); }
            if s.bl > 0.0 && fy > s.y1 - kv { lc = max(lc, s.x0 + s.bl); }
            var rc = s.x1;
            if s.tr > 0.0 && fy < s.y0 + rv { rc = min(rc, s.x1 - s.tr); }
            if s.br > 0.0 && fy > s.y1 - bv { rc = min(rc, s.x1 - s.br); }
            let ix0 = max(x0, (floor(lc) as! i64) + 1);
            let ix1 = min(x1, floor(rc) as! i64);
            if ix0 < ix1 {
                for x in x0..ix0 { blend(es, x, y, c, fa * shape_cov(s, (x as f64) + 0.5, fy)); }
                if ca == 255 { fill_opaque_span(es, y * pw + ix0, ix1 - ix0, cr, cg, cb, c); }
                else { fill_span_alpha(es, y, ix0, ix1, cr, cg, cb, fa); }
                for x in ix1..x1 { blend(es, x, y, c, fa * shape_cov(s, (x as f64) + 0.5, fy)); }
            } else {
                for x in x0..x1 { blend(es, x, y, c, fa * shape_cov(s, (x as f64) + 0.5, fy)); }
            }
        }
        return;
    }
    for y in y0..y1 {
        let fy = (y as f64) + 0.5;
        let v = fy - oy - floor((fy - oy) / stepy) * stepy;
        if v >= th { continue; }
        var row_color: i64 = 0;
        if vertical { row_color = grad_at(es, gr, gr.x, v); }
        for x in x0..x1 {
            let fx = (x as f64) + 0.5;
            let u = fx - ox - floor((fx - ox) / stepx) * stepx;
            if u >= tw { continue; }
            var cov = 1.0;
            if round { cov = shape_cov(s, fx, fy); if cov <= 0.0 { continue; } }
            var c: i64 = 0;
            if cut.on && pic.k == 3 { c = grad_at(es, gr, cut.x * es.p_s + u * kx, cut.y * es.p_s + v * ky); cov = cov * ((c & 255) as f64) / 255.0; }
            else if cut.on && pic.k == 1 {
                // nothing from beyond the slice
                var su = cut.x + u * kx; var sv_ = cut.y + v * ky;
                su = max(min(su, cut.x + cut.w - min(0.5, cut.w / 2.0)), cut.x + min(0.5, cut.w / 2.0)); sv_ = max(min(sv_, cut.y + cut.h - min(0.5, cut.h / 2.0)), cut.y + min(0.5, cut.h / 2.0));
                let q, a = img_at(es, m, su, sv_, kx, ky, near && kx <= 1.0 && ky <= 1.0);
                c = q; cov = cov * a;
            }
            else if cut.on {
                let cx = cut.x * tw / cut.w / kx; let cy = cut.y * th / cut.h / ky;
                let px = max(floor(cx + u / kx), floor(cx + 0.5)) as! i64; let py = max(floor(cy + v / ky), floor(cy + 0.5)) as! i64;
                let at = (max(0, min(min(lh - 1, (floor(cy + th / ky + 0.5) as! i64) - 1), py)) * lw + max(0, min(min(lw - 1, (floor(cx + tw / kx + 0.5) as! i64) - 1), px))) * 4;
                c = ((es.lay[at] as i64) << 24) | ((es.lay[at + 1] as i64) << 16) | ((es.lay[at + 2] as i64) << 8) | 255;
                cov = cov * (es.lay[at + 3] as f64) / 255.0;
            }
            else if pic.k == 3 {
                if vertical { c = row_color; }
                else if ramp.len > 0 { c = ramp[x - x0]; }
                else { c = grad_at(es, gr, u, v); }
                cov = cov * ((c & 255) as f64) / 255.0;
            }
            else if pic.k == 1 { let q, a = img_at(es, m, u * kx, v * ky, kx, ky, near && kx <= 1.0 && ky <= 1.0); c = q; cov = cov * a; }
            else {
                let at = (min(lh - 1, floor(v) as! i64) * lw + min(lw - 1, floor(u) as! i64)) * 4;
                c = ((es.lay[at] as i64) << 24) | ((es.lay[at + 1] as i64) << 16) | ((es.lay[at + 2] as i64) << 8) | 255;
                cov = cov * (es.lay[at + 3] as f64) / 255.0;
            }
            if cov <= 0.0 { continue; }
            if mode > 0 { c = blended(es, x, y, c, mode); }
            blend(es, x, y, c, cov);
        }
    }
}
// ------------------------------------------------------------------- paths
// Paths are lists in es.cv_num, as canvas has them, of device pixels.
fn path_start(es: Es&) -> i64 {
    es.pm = [es.p_s, 0.0, 0.0, es.p_s, 0.0 - es.p_x * es.p_s, 0.0 - es.p_y * es.p_s];
    return es.cv_num.len;
}
fn path_pt(es: Es&, x: f64, y: f64) {
    let a = es.pm[0] * x + es.pm[2] * y + es.pm[4];
    let b = es.pm[1] * x + es.pm[3] * y + es.pm[5];
    es.cv_num.push(a);
    es.cv_num.push(b);
}
fn path_move(es: Es&, x: f64, y: f64) { es.cv_num.push(0.0); path_pt(es, x, y); }
fn path_line(es: Es&, x: f64, y: f64) { es.cv_num.push(1.0); path_pt(es, x, y); }
fn path_quad(es: Es&, cx: f64, cy: f64, x: f64, y: f64) { es.cv_num.push(2.0); path_pt(es, cx, cy); path_pt(es, x, y); }
fn path_cube(es: Es&, ax: f64, ay: f64, bx: f64, by: f64, x: f64, y: f64) { es.cv_num.push(3.0); path_pt(es, ax, ay); path_pt(es, bx, by); path_pt(es, x, y); }
fn path_close(es: Es&) { es.cv_num.push(4.0); }
fn path_rect(es: Es&, x: f64, y: f64, w: f64, h: f64) { path_move(es, x, y); path_line(es, x + w, y); path_line(es, x + w, y + h); path_line(es, x, y + h); path_close(es); }
fn path_ellipse(es: Es&, cx: f64, cy: f64, rx: f64, ry: f64) {
    let k = 0.5522847498;
    path_move(es, cx + rx, cy);
    path_cube(es, cx + rx, cy + ry * k, cx + rx * k, cy + ry, cx, cy + ry);
    path_cube(es, cx - rx * k, cy + ry, cx - rx, cy + ry * k, cx - rx, cy);
    path_cube(es, cx - rx, cy - ry * k, cx - rx * k, cy - ry, cx, cy - ry);
    path_cube(es, cx + rx * k, cy - ry, cx + rx, cy - ry * k, cx + rx, cy);
    path_close(es);
}
// A corner from (x0, y0) to (x1, y1) that turns at (x, y).
fn path_corner(es: Es&, x0: f64, y0: f64, x: f64, y: f64, x1: f64, y1: f64, k: f64) {
    path_line(es, x0, y0);
    if x0 == x1 && y0 == y1 { return; }
    let c = 0.5522847498;
    if k == 1.0 { path_cube(es, x0 + (x - x0) * c, y0 + (y - y0) * c, x1 + (x - x1) * c, y1 + (y - y1) * c, x1, y1); return; }
    if k >= 8.0 { path_line(es, x, y); path_line(es, x1, y1); return; }
    // the inner corner is at (x0 + x1 - x, y0 + y1 - y)
    let ix = x0 + x1 - x; let iy = y0 + y1 - y;
    if k <= -8.0 { path_line(es, ix, iy); path_line(es, x1, y1); return; }
    if k == 0.0 { path_line(es, x1, y1); return; }
    let n = 2.0 / m_pow(2.0, abs_f(k));
    for i in 1..32 {
        let t = (i as f64) / 32.0 * D_PI / 2.0;
        var u = m_pow(m_sin(t), n); var v = m_pow(m_cos(t), n);
        // from (0, 1) to (1, 0), bulging to (1, 1)
        if k < 0.0 { let w = u; u = 1.0 - v; v = 1.0 - w; }
        path_line(es, ix + (x1 - ix) * u + (x0 - ix) * v, iy + (y1 - iy) * u + (y0 - iy) * v);
    }
    path_line(es, x1, y1);
}
// A shape's outline, in the units its numbers are in.
fn path_shape(es: Es&, s: const Shape&) {
    if !is_round(s) { path_rect(es, s.x0, s.y0, s.x1 - s.x0, s.y1 - s.y0); return; }
    let lv = down_of(s.tl, s.tlv); let rv = down_of(s.tr, s.trv); let bv = down_of(s.br, s.brv); let kv = down_of(s.bl, s.blv);
    path_move(es, s.x0 + s.tl, s.y0);
    path_corner(es, s.x1 - s.tr, s.y0, s.x1, s.y0, s.x1, s.y0 + rv, s.trk);
    path_corner(es, s.x1, s.y1 - bv, s.x1, s.y1, s.x1 - s.br, s.y1, s.brk);
    path_corner(es, s.x0 + s.bl, s.y1, s.x0, s.y1, s.x0, s.y1 - kv, s.blk);
    path_corner(es, s.x0, s.y0 + lv, s.x0, s.y0, s.x0 + s.tl, s.y0, s.tlk);
    path_close(es);
}
// An arc of an ellipse from (x0, y0) to (x, y), as SVG has them.
fn path_arc(es: Es&, x0: f64, y0: f64, rx0: f64, ry0: f64, turn: f64, large: bool, sweep: bool, x: f64, y: f64) {
    var rx = abs_f(rx0); var ry = abs_f(ry0);
    if x0 == x && y0 == y { return; }
    if rx == 0.0 || ry == 0.0 { path_line(es, x, y); return; }
    let a = turn * D_PI / 180.0;
    let ca = m_cos(a); let sa = m_sin(a);
    let hx = (x0 - x) / 2.0; let hy = (y0 - y) / 2.0;
    let ux = ca * hx + sa * hy; let uy = ca * hy - sa * hx;
    let grow = ux * ux / (rx * rx) + uy * uy / (ry * ry);
    if grow > 1.0 { rx = rx * sqrt(grow); ry = ry * sqrt(grow); }
    let q = rx * rx * uy * uy + ry * ry * ux * ux;
    var f = sqrt(max(0.0, (rx * rx * ry * ry - q) / q));
    if large == sweep { f = 0.0 - f; }
    let cx1 = f * rx * uy / ry; let cy1 = 0.0 - f * ry * ux / rx;
    let cx = ca * cx1 - sa * cy1 + (x0 + x) / 2.0; let cy = sa * cx1 + ca * cy1 + (y0 + y) / 2.0;
    let t0 = m_atan2((uy - cy1) / ry, (ux - cx1) / rx);
    var dt = m_atan2((0.0 - uy - cy1) / ry, (0.0 - ux - cx1) / rx) - t0;
    if sweep && dt < 0.0 { dt += 2.0 * D_PI; }
    if !sweep && dt > 0.0 { dt -= 2.0 * D_PI; }
    let n = max(1, ceil_f(abs_f(dt) / (D_PI / 2.0) - 0.0001) as! i64);
    let step = dt / (n as f64);
    let k = 4.0 / 3.0 * m_tan(step / 4.0);
    for i in n {
        let p = t0 + step * (i as f64); let e = p + step;
        let cp = m_cos(p); let sp = m_sin(p); let ce = m_cos(e); let se = m_sin(e);
        let ax = rx * (cp - k * sp); let ay = ry * (sp + k * cp);
        let bx = rx * (ce + k * se); let by = ry * (se - k * ce);
        var ex = cx + ca * rx * ce - sa * ry * se; var ey = cy + sa * rx * ce + ca * ry * se;
        if i == n - 1 { ex = x; ey = y; }
        path_cube(es, cx + ca * ax - sa * ay, cy + sa * ax + ca * ay, cx + ca * bx - sa * by, cy + sa * bx + ca * by, ex, ey);
    }
}
// A path's data, as SVG's d has it, from es.units[lo..hi].
fn path_data(es: Es&, lo: i64, hi: i64, track_arcs: bool = false, serialize: bool = false) {
    var i = lo;
    var cmd: i64 = 0;
    var x = 0.0; var y = 0.0; var sx = 0.0; var sy = 0.0;
    var cx = 0.0; var cy = 0.0; // the last control point
    var last: i64 = 0;
    var n: f64[7] = [0.0; 7];
    loop {
        while i < hi && (is_css_space(es.units[i] as i64) || es.units[i] as i64 == ',') { i += 1; }
        if i >= hi { return; }
        let c = es.units[i] as i64;
        if (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') {
            if cmd == 0 && c != 'M' && c != 'm' { return; }
            cmd = c;
            i += 1;
            if c == 'Z' || c == 'z' {
                if serialize { units_ascii(es, " Z"); } else { path_close(es); }
                x = sx; y = sy; last = 'Z'; continue;
            }
        }
        else if cmd == 0 || cmd == 'Z' || cmd == 'z' { return; }
        let up = cmd & 0xDF;
        let rel = cmd >= 'a';
        var want: i64 = 2;
        if up == 'H' || up == 'V' { want = 1; } else if up == 'C' { want = 6; } else if up == 'S' || up == 'Q' { want = 4; } else if up == 'A' { want = 7; }
        else if up != 'M' && up != 'L' && up != 'T' { return; }
        for k in want {
            while i < hi && (is_css_space(es.units[i] as i64) || es.units[i] as i64 == ',') { i += 1; }
            if i >= hi { return; }
            if up == 'A' && (k == 3 || k == 4) {
                let f = es.units[i] as i64;
                if f != '0' && f != '1' { return; }
                n[k] = (f - '0') as f64;
                i += 1;
                continue;
            }
            let value, after = svg_number(es, i, hi);
            if after == i { return; }
            n[k] = value;
            i = after;
        }
        if serialize {
            if last != 0 { es.units.push(' '); }
            es.units.push(cmd as u16);
            for j in want { es.units.push(' '); units_num(es, n[j]); }
            if up == 'M' { cmd = if rel { 'l' } else { 'L' }; }
            last = up;
            continue;
        }
        var dx = 0.0; var dy = 0.0;
        if rel { dx = x; dy = y; }
        if up == 'M' {
            x = n[0] + dx; y = n[1] + dy; sx = x; sy = y;
            path_move(es, x, y);
            if rel { cmd = 'l'; } else { cmd = 'L'; }
        }
        else if up == 'L' { x = n[0] + dx; y = n[1] + dy; path_line(es, x, y); }
        else if up == 'H' { x = n[0] + dx; path_line(es, x, y); }
        else if up == 'V' { y = n[0] + dy; path_line(es, x, y); }
        else if up == 'C' || up == 'S' {
            var ax = x; var ay = y;
            var k: i64 = 0;
            if up == 'C' { ax = n[0] + dx; ay = n[1] + dy; k = 2; }
            else if last == 'C' { ax = 2.0 * x - cx; ay = 2.0 * y - cy; }
            let bx = n[k] + dx; let by = n[k + 1] + dy;
            x = n[k + 2] + dx; y = n[k + 3] + dy;
            path_cube(es, ax, ay, bx, by, x, y);
            cx = bx; cy = by;
            last = 'C';
            continue;
        }
        else if up == 'Q' || up == 'T' {
            var ax = x; var ay = y;
            var k: i64 = 0;
            if up == 'Q' { ax = n[0] + dx; ay = n[1] + dy; k = 2; }
            else if last == 'Q' { ax = 2.0 * x - cx; ay = 2.0 * y - cy; }
            x = n[k] + dx; y = n[k + 1] + dy;
            path_quad(es, ax, ay, x, y);
            cx = ax; cy = ay;
            last = 'Q';
            continue;
        }
        else {
            let ex = n[5] + dx; let ey = n[6] + dy;
            let arc = es.cv_num.len;
            path_arc(es, x, y, n[0], n[1], n[2], n[3] != 0.0, n[4] != 0.0, ex, ey);
            // Each cubic is seven numbers. Internal joins of a single
            // elliptical arc are not vertices for marker placement.
            if track_arcs {
                var j = arc + 7;
                while j < es.cv_num.len { es.svg_arc_joins.push(j); j += 7; }
            }
            x = ex; y = ey;
        }
        last = up;
    }
}
// The path since `from` as a coverage of w x h pixels at the end of es.cv_cov
// (`also`: of what is there already), and no path any more.
fn path_cover(es: Es&, from: i64, evenodd: bool, w: i64, h: i64, also: bool) {
    cv_flatten(es, from, es.cv_num.len - from, true);
    es.cv_num.resize(from);
    cv_cover(es, 0.0, 0.0, w, h, evenodd, also);
}

// ------------------------------------------------------------- clip paths
// The box a shape is of.
fn ref_box(es: Es&, b: i64, word: i64) -> Rect {
    return reference_rect(es, b, own_rect(es, b), word);
}
fn reference_rect(es: const Es&, b: i64, r: Rect, word: i64) -> Rect {
    let q = es.boxes[b];
    if word < 0 { return r; }
    if str_eq_ascii(es, word, "padding-box") { return box_part(es, b, r, 1); }
    if str_eq_ascii(es, word, "content-box") || str_eq_ascii(es, word, "fill-box") { return box_part(es, b, r, 2); }
    if str_eq_ascii(es, word, "margin-box") { return Rect { x: r.x - lb_ml(es, q), y: r.y - lb_mt(es, q), w: r.w + lb_ml(es, q) + lb_mr(es, q), h: r.h + lb_mt(es, q) + lb_mb(es, q) }; }
    return r;
}
// A box's own rectangle; around all its pieces when it is inline.
fn own_rect(es: const Es&, b: i64) -> Rect {
    let q = es.boxes[b];
    if q.kind != BX_INLINE { return Rect { x: q.ax, y: q.ay, w: q.w, h: q.h }; }
    var x0 = 1.0e9; var y0 = 1.0e9; var x1 = -1.0e9; var y1 = -1.0e9;
    let root = ifc_root(es, b);
    if root < 0 { return Rect { x: q.ax, y: q.ay, w: 0.0, h: 0.0 }; }
    let x = es.boxes[root];
    for i in x.f0..x.f0 + x.fn_ {
        let f = es.frags[i];
        if f.k != 2 || f.box != b { continue; }
        x0 = min(x0, q.ax + f.x); y0 = min(y0, q.ay + f.y); x1 = max(x1, q.ax + f.x + f.w); y1 = max(y1, q.ay + f.y + f.h);
    }
    if x1 < x0 { return Rect { x: q.ax, y: q.ay, w: 0.0, h: 0.0 }; }
    return Rect { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
// How far (x, y) is from a side of r, for circle() and its like.
fn reach_of(es: const Es&, t: VTok, r: Rect, x: f64, y: f64, axis: i64) -> f64 {
    let l = abs_f(x); let rt = abs_f(r.w - x); let u = abs_f(y); let d = abs_f(r.h - y);
    let far = has_word(es, t.s, "farthest");
    let corner_ = has_word(es, t.s, "corner");
    var a = min(l, rt); var b = min(u, d);
    if far { a = max(l, rt); b = max(u, d); }
    if corner_ { return sqrt(a * a + b * b); }
    if axis == 0 { if far { return max(a, b); } return min(a, b); }
    if axis == 1 { return a; }
    return b;
}
// The next token that is a separator or a word.
fn tok_find(es: const Es&, m: i64, end: i64, w: const u8[:]) -> i64 {
    for i in m..end { if es.vt[i].t == VT_IDENT && str_eq_ascii(es, es.vt[i].s, w) { return i; } }
    return end;
}
fn tok_char(es: const Es&, m: i64, end: i64, c: i64) -> i64 {
    for i in m..end { if es.vt[i].t == VT_CHAR && es.vt[i].s == c { return i; } }
    return end;
}
struct ClipVertex { x: f64, y: f64 }
// Trim each adjacent edge at its tangent point. Reserving at most half
// of each edge keeps neighboring arcs from crossing on short segments.
fn rounded_polygon(es: Es&, points: const ClipVertex[:], radius: f64) {
    let n = points.len;
    if n < 3 { return; }
    for i in n {
        let v = points[i];
        let a = points[(i + n - 1) % n];
        let b = points[(i + 1) % n];
        let ax = a.x - v.x; let ay = a.y - v.y;
        let bx = b.x - v.x; let by = b.y - v.y;
        let la = sqrt(ax * ax + ay * ay);
        let lb = sqrt(bx * bx + by * by);
        let cross = ax * by - ay * bx;
        let dot = ax * bx + ay * by;
        if la == 0.0 || lb == 0.0 || abs_f(cross) <= la * lb * 1.0e-10 {
            if i == 0 { path_move(es, v.x, v.y); } else { path_line(es, v.x, v.y); }
            continue;
        }
        // tan(angle / 2), choosing the form that avoids cancellation.
        let tangent = if dot > 0.0 { abs_f(cross) / (la * lb + dot) } else { (la * lb - dot) / abs_f(cross) };
        let trim = min(radius / tangent, 0.5 * min(la, lb));
        let r = trim * tangent;
        let x = v.x + ax * (trim / la); let y = v.y + ay * (trim / la);
        let ex = v.x + bx * (trim / lb); let ey = v.y + by * (trim / lb);
        if i == 0 { path_move(es, x, y); }
        if dot == 0.0 {
            path_corner(es, x, y, v.x, v.y, ex, ey, 1.0);
        } else {
            if i != 0 { path_line(es, x, y); }
            path_arc(es, x, y, r, r, 0.0, false, cross < 0.0, ex, ey);
        }
    }
    path_close(es);
}
// Adds a basic shape function's path. Does it take the even-odd rule?
// Keep basic shapes in CSS coordinates until the caller chooses a path or a raster mask.
fn basic_contour(es: Es&, t: VTok, r: Rect, fs: f64, mark: i64, end: i64) -> Shape, bool {
    if str_eq_ascii(es, t.s, "circle") || str_eq_ascii(es, t.s, "ellipse") {
        let at = tok_find(es, mark, end, "at");
        var x = r.w / 2.0; var y = r.h / 2.0;
        if at + 1 < end { let px, py = place_at(es, at + 1, end, fs, r.w, r.h); x = px; y = py; }
        else if es.shape_from { x = es.shape_x; y = es.shape_y; }
        var rx = min(abs_f(x), abs_f(r.w - x)); var ry = min(abs_f(y), abs_f(r.h - y));
        if str_eq_ascii(es, t.s, "circle") {
            var d = min(min(abs_f(x), abs_f(r.w - x)), min(abs_f(y), abs_f(r.h - y)));
            if at > mark { let q = es.vt[mark]; if q.t == VT_IDENT { d = reach_of(es, q, r, x, y, 0); } else { d = css_calc_tok(es, q, fs, sqrt((r.w * r.w + r.h * r.h) / 2.0)); } }
            rx = d; ry = d;
        } else {
            if at > mark { let q = es.vt[mark]; if q.t == VT_IDENT { rx = reach_of(es, q, r, x, y, 1); } else { rx = css_calc_tok(es, q, fs, r.w); } ry = rx; }
            if at > mark + 1 { let q = es.vt[mark + 1]; if q.t == VT_IDENT { ry = reach_of(es, q, r, x, y, 2); } else { ry = css_calc_tok(es, q, fs, r.h); } }
            else if at > mark { let q = es.vt[mark]; if q.t == VT_IDENT { ry = reach_of(es, q, r, x, y, 2); } }
        }
        rx = max(0.0, rx); ry = max(0.0, ry);
        return Shape { x0: r.x + x - rx, y0: r.y + y - ry, x1: r.x + x + rx, y1: r.y + y + ry,
            tl: rx, tr: rx, br: rx, bl: rx, tlv: ry, trv: ry, brv: ry, blv: ry }, true;
    }
    else if str_eq_ascii(es, t.s, "inset") || str_eq_ascii(es, t.s, "rect") || str_eq_ascii(es, t.s, "xywh") {
        let at = tok_find(es, mark, end, "round");
        let n = at - mark;
        if n == 0 || n > 4 || (n != 4 && !str_eq_ascii(es, t.s, "inset")) {
            return Shape { x0: r.x, y0: r.y, x1: r.x, y1: r.y }, false;
        }
        var e: f64[4] = [0.0; 4];
        let inset = str_eq_ascii(es, t.s, "inset");
        let xywh = str_eq_ascii(es, t.s, "xywh");
        if n > 0 {
            for i in 4 {
                let q = es.vt[mark + css_side(i, n)];
                var base = r.h;
                if (!xywh && i % 2 == 1) || (xywh && i % 2 == 0) { base = r.w; }
                e[i] = css_calc_tok(es, q, fs, base);
                if q.t == VT_IDENT { if i == 1 { e[i] = r.w; } else if i == 2 { e[i] = r.h; } else { e[i] = 0.0; } }
            }
        }
        var x0 = r.x; var y0 = r.y; var x1 = r.x + r.w; var y1 = r.y + r.h;
        if inset {
            if e[1] + e[3] > r.w && r.w > 0.0 { let k = r.w / (e[1] + e[3]); e[1] = e[1] * k; e[3] = e[3] * k; }
            if e[0] + e[2] > r.h && r.h > 0.0 { let k = r.h / (e[0] + e[2]); e[0] = e[0] * k; e[2] = e[2] * k; }
            x0 += e[3]; y0 += e[0]; x1 -= e[1]; y1 -= e[2];
        }
        else if xywh { x0 += e[0]; y0 += e[1]; x1 = x0 + max(0.0, e[2]); y1 = y0 + max(0.0, e[3]); }
        else { x1 = r.x + max(e[1], e[3]); y1 = r.y + max(e[0], e[2]); x0 += e[3]; y0 += e[0]; }
        var s = Shape { x0: x0, y0: y0, x1: max(x0, x1), y1: max(y0, y1) };
        if at + 1 < end {
            let sl = tok_char(es, at + 1, end, '/');
            let hn = sl - at - 1;
            var vn = end - sl - 1;
            var vm = sl + 1;
            if vn <= 0 { vn = hn; vm = at + 1; }
            var h: f64[4] = [0.0; 4];
            var v: f64[4] = [0.0; 4];
            let w = s.x1 - s.x0; let hh = s.y1 - s.y0;
            if hn > 0 { for i in 4 { let q = es.vt[at + 1 + css_side(i, hn)]; let o = es.vt[vm + css_side(i, vn)]; h[i] = css_calc_tok(es, q, fs, r.w); v[i] = css_calc_tok(es, o, fs, r.h); } }
            var f = 1.0;
            if h[0] + h[1] > w { f = min(f, w / (h[0] + h[1])); }
            if h[2] + h[3] > w { f = min(f, w / (h[2] + h[3])); }
            if v[0] + v[3] > hh { f = min(f, hh / (v[0] + v[3])); }
            if v[1] + v[2] > hh { f = min(f, hh / (v[1] + v[2])); }
            s.tl = h[0] * f; s.tr = h[1] * f; s.br = h[2] * f; s.bl = h[3] * f;
            s.tlv = v[0] * f; s.trv = v[1] * f; s.brv = v[2] * f; s.blv = v[3] * f;
        }
        return s, true;
    }
    return Shape { x0: r.x, y0: r.y, x1: r.x, y1: r.y }, false;
}
// A single shape describes the centre of a stroke. Two shapes describe
// its outer and inner edges independently, even with zero border widths.
struct BorderPaths {
    count: i64 = 0, side: i64 = 0, width: f64 = 0.0, vector: bool = false,
    funcs: VTok[2] = [VTok { t: 0 }; 2], boxes: Rect[2],
}
fn border_paths(es: Es&, b: i64, r: Rect) -> BorderPaths {
    var paths = BorderPaths { boxes: [r; 2] };
    let q = es.boxes[b];
    let st = q.st;
    let v = sv(es, st, X_BORDER_SHAPE);
    if v.k != CV_STR { return paths; }
    let start = es.vt.len;
    let str = es.strs[v.s];
    css_tokens(es, str.start, str.start + str.len);
    let end = es.vt.len;
    var funcs: i64[2] = [-1; 2];
    var words: i64[2] = [-1; 2];
    var count: i64 = 0;
    var i = start;
    while i < end && count < 2 && es.vt[i].t == VT_FUNC {
        funcs[count] = i; i += 1;
        if i < end && es.vt[i].t == VT_IDENT { words[count] = es.vt[i].s; i += 1; }
        count += 1;
    }
    if i != end || count == 0 { es.vt.resize(start); return paths; }
    let mode = s_kw(es, st, X_WRITING_MODE);
    let rtl = s_kw(es, st, X_DIRECTION) == W_RTL;
    var side: i64 = 0;
    for j in [0, 3, 2, 1] {
        let p = flow_prop_for(X_BORDER_TOP_STYLE + j, mode, rtl);
        if s_kw(es, st, p) != W_NONE { side = p - X_BORDER_TOP_STYLE; break; }
    }
    for j in count {
        let word = words[j];
        var box = r;
        if (word < 0 && count == 1) || (word >= 0 && str_eq_ascii(es, word, "half-border-box")) {
            let padding = box_part(es, b, r, 1);
            box = Rect { x: (r.x + padding.x) / 2.0, y: (r.y + padding.y) / 2.0, w: (r.w + padding.w) / 2.0, h: (r.h + padding.h) / 2.0 };
        } else if word < 0 && j == 1 { box = box_part(es, b, r, 1); }
        else { box = reference_rect(es, b, r, word); }
        let t = es.vt[funcs[j]];
        paths.funcs[j] = t;
        paths.boxes[j] = box;
        if str_eq_ascii(es, t.s, "polygon") || str_eq_ascii(es, t.s, "path") || str_eq_ascii(es, t.s, "shape") { paths.vector = true; }
    }
    es.vt.resize(start);
    paths.count = count;
    paths.side = side;
    let widths = [lb_bt(es, q), lb_br(es, q), lb_bb(es, q), lb_bl(es, q)];
    paths.width = widths[side];
    return paths;
}
fn border_contours(es: Es&, b: i64, r: Rect) -> Shape, Shape, i64, bool {
    let paths = border_paths(es, b, r);
    return rounded_edges(es, es.boxes[b].st, paths);
}
fn rounded_edges(es: Es&, st: i64, paths: const BorderPaths&) -> Shape, Shape, i64, bool {
    let empty = Shape { x0: 0.0, y0: 0.0, x1: 0.0, y1: 0.0 };
    if paths.count == 0 || paths.vector { return empty, empty, 0, false; }
    let side = paths.side;
    let saved = es.cx_st; let lh = es.cx_lh; let zoom = es.cx_zoom;
    es.cx_st = st; es.cx_lh = st;
    let fs = fs_for(es, st);
    var edges: Shape[2] = [empty; 2];
    var ok = true;
    let end = es.vt.len;
    for j in paths.count {
        let t = paths.funcs[j];
        let box = paths.boxes[j];
        css_tokens(es, t.lo, t.hi);
        let edge, found = basic_contour(es, t, box, fs, end, es.vt.len);
        es.vt.resize(end);
        if !found { ok = false; break; }
        edges[j] = edge;
    }
    es.cx_st = saved; es.cx_lh = lh; es.cx_zoom = zoom;
    if paths.count == 1 {
        if edges[0].x1 <= edges[0].x0 || edges[0].y1 <= edges[0].y0 { return empty, empty, side, ok; }
        let d = paths.width / 2.0;
        return shape_outset(edges[0], d), shape_outset(edges[0], -d), side, ok;
    }
    return edges[0], edges[1], side, ok;
}
// Reuse the SVG scan converter for non-rectangular paths. The path and
// stroke are in device space, while hit tests use the identity transform.
fn border_segments(es: Es&, st: i64, paths: const BorderPaths&, index: i64, point: bool, stroke: bool) -> bool {
    let saved = es.pm;
    let from = path_start(es);
    if point { es.pm = [1.0, 0.0, 0.0, 1.0, 0.0, 0.0]; }
    let odd = path_basic(es, paths.funcs[index], paths.boxes[index], st);
    cv_flatten(es, from, es.cv_num.len - from, !stroke);
    let end = es.cv_num.len;
    if stroke {
        // Preserve sharp line joins, but limit miters on curves.
        var limit = 1000.0;
        var at = from;
        while at < end {
            let op = es.cv_num[at];
            if op == 2.0 || op == 3.0 { limit = 4.0; break; }
            at += cv_args(op) + 1;
        }
        es.cv_num.push(paths.width);
        es.cv_num.push(0.0); es.cv_num.push(0.0); es.cv_num.push(limit);
        for j in 6 { let value = es.pm[j]; es.cv_num.push(value); }
        es.cv_out.clear();
        cv_stroke_path(es, end, -1, end + 10, 0);
        es.cv_num.resize(end);
        es.cv_num.append(es.cv_out[..]);
        cv_flatten(es, end, es.cv_num.len - end, true);
    }
    es.cv_num.resize(from);
    es.pm = saved;
    return odd && !stroke;
}
fn vector_border_hit(es: Es&, st: i64, paths: const BorderPaths&, x: f64, y: f64, inner: bool) -> bool {
    let odd = border_segments(es, st, paths, if inner { paths.count - 1 } else { 0 }, true, false);
    let inside = cv_contains(es, odd, x, y);
    if inside != inner || paths.count == 2 || paths.width <= 0.0 { return inside; }
    let stroked = border_segments(es, st, paths, 0, true, true);
    if cv_contains(es, stroked, x, y) { return !inner; }
    return inside;
}
fn draw_vector_border(es: Es&, st: i64, paths: const BorderPaths&) {
    let bg = s_color(es, st, X_BACKGROUND_COLOR);
    let color = s_color(es, st, X_BORDER_TOP_COLOR + paths.side);
    let odd = border_segments(es, st, paths, 0, false, false);
    if paths.count == 1 {
        if (bg & 255) != 0 { segs_fill(es, odd, Paint { k: 1, c: bg }, 1.0); }
        if paths.width > 0.0 && (color & 255) != 0 {
            let rule = border_segments(es, st, paths, 0, false, true);
            segs_fill(es, rule, Paint { k: 1, c: color }, 1.0);
        }
        return;
    }
    // Subtract the inner coverage only from the border, leaving the
    // backdrop visible through transparent colours and through the hole.
    let r = segs_bounds(es);
    let x0 = max(es.cx0, floor(r.x) as! i64); let y0 = max(es.cy0, floor(r.y) as! i64);
    let w = min(es.cx1, ceil_f(r.x + r.w) as! i64) - x0;
    let h = min(es.cy1, ceil_f(r.y + r.h) as! i64) - y0;
    if w <= 0 || h <= 0 { return; }
    let start = es.cv_cov.len;
    cv_cover(es, x0 as f64, y0 as f64, w, h, odd, false);
    let hole = border_segments(es, st, paths, 1, false, false);
    cv_cover(es, x0 as f64, y0 as f64, w, h, hole, false);
    for y in h { for x in w {
        let at = start + y * w + x;
        let outside = es.cv_cov[at];
        let inside = min(outside, es.cv_cov[at + w * h]);
        if outside > inside { blend(es, x0 + x, y0 + y, color, (outside - inside) * ((color & 255) as f64) / 255.0); }
        if inside > 0.0 { blend(es, x0 + x, y0 + y, bg, inside * ((bg & 255) as f64) / 255.0); }
    } }
    es.cv_cov.resize(start);
}
fn path_basic(es: Es&, t: VTok, r: Rect, st: i64) -> bool {
    // Resolve font-relative coordinates against the clipped element.
    let saved = es.cx_st; let lh = es.cx_lh; let zoom = es.cx_zoom;
    es.cx_st = st; es.cx_lh = st;
    let fs = fs_for(es, st);
    let mark = es.vt.len;
    css_tokens(es, t.lo, t.hi);
    let end = es.vt.len;
    var odd = false;
    let contour, found = basic_contour(es, t, r, fs, mark, end);
    if found {
        if str_eq_ascii(es, t.s, "circle") || str_eq_ascii(es, t.s, "ellipse") {
            let rx = contour.tl; let ry = contour.tlv;
            if rx > 0.0 && ry > 0.0 { path_ellipse(es, contour.x0 + rx, contour.y0 + ry, rx, ry); }
        } else { path_shape(es, contour); }
    }
    else if str_eq_ascii(es, t.s, "polygon") {
        var i = mark;
        var first = true;
        var radius = 0.0;
        var points: ClipVertex[>..] = [];
        if i < end && es.vt[i].t == VT_IDENT {
            let c = tok_char(es, i, end, ',');
            odd = str_eq_ascii(es, es.vt[i].s, "evenodd");
            let at = tok_find(es, i, c, "round");
            if at + 1 < c {
                let t0 = es.vt[at + 1];
                radius = css_calc_tok(es, t0, fs, r.w);
            }
            i = c + 1;
        }
        while i < end {
            let c = tok_char(es, i, end, ',');
            if c - i >= 2 {
                let a = es.vt[i]; let b = es.vt[i + 1];
                let x = r.x + css_calc_tok(es, a, fs, r.w);
                let y = r.y + css_calc_tok(es, b, fs, r.h);
                if radius > 0.0 { points.push(ClipVertex { x: x, y: y }); }
                else if first { path_move(es, x, y); }
                else { path_line(es, x, y); }
                first = false;
            }
            i = c + 1;
        }
        if radius > 0.0 { rounded_polygon(es, points[..], radius); }
        else if !first { path_close(es); }
    }
    else if str_eq_ascii(es, t.s, "path") {
        for i in mark..end {
            let q = es.vt[i];
            if q.t == VT_IDENT && str_eq_ascii(es, q.s, "evenodd") { odd = true; }
            if q.t == VT_STR {
                let was = es.pm;
                // Unitless path coordinates are CSS pixels. Other basic
                // shapes resolve their lengths through css_calc_tok.
                pm_mul(es, es.cx_zoom, 0.0, 0.0, es.cx_zoom, r.x, r.y);
                let s = es.strs[q.s];
                path_data(es, s.start, s.start + s.len);
                es.pm = was;
            }
        }
    }
    else if str_eq_ascii(es, t.s, "shape") { odd = path_commands(es, mark, end, r, fs); }
    es.vt.resize(mark);
    es.cx_st = saved; es.cx_lh = lh; es.cx_zoom = zoom;
    return odd;
}
// A coordinate of shape(), a word or a length.
fn shape_xy(es: Es&, i: i64, base: f64, fs: f64) -> f64 {
    let t = es.vt[i];
    if t.t == VT_IDENT {
        if t.s == W_CENTER { return base / 2.0; }
        if t.s == W_RIGHT || t.s == W_BOTTOM || str_eq_ascii(es, t.s, "x-end") || str_eq_ascii(es, t.s, "y-end") { return base; }
        return 0.0;
    }
    return css_calc_tok(es, t, fs, base);
}
// A point of shape(): its words may come in either order.
fn shape_pt(es: Es&, i: i64, r: Rect, fs: f64) -> f64, f64 {
    let a = es.vt[i];
    let b = es.vt[i + 1];
    if (a.t == VT_IDENT && (a.s == W_TOP || a.s == W_BOTTOM)) || (b.t == VT_IDENT && (b.s == W_LEFT || b.s == W_RIGHT)) {
        let x = shape_xy(es, i + 1, r.w, fs);
        let y = shape_xy(es, i, r.h, fs);
        return x, y;
    }
    let x = shape_xy(es, i, r.w, fs);
    let y = shape_xy(es, i + 1, r.h, fs);
    return x, y;
}
// The commands of shape(), tokens m..end.
fn path_commands(es: Es&, m: i64, end: i64, r: Rect, fs: f64) -> bool {
    var odd = false;
    var x = 0.0; var y = 0.0; var sx = 0.0; var sy = 0.0;
    var cx = 0.0; var cy = 0.0;
    var last: i64 = 0; // 2 after a curve of two control points, 1 of one
    var i = m;
    while i < end {
        let e = tok_char(es, i, end, ',');
        var k = i;
        if es.vt[k].t == VT_IDENT && (str_eq_ascii(es, es.vt[k].s, "evenodd") || str_eq_ascii(es, es.vt[k].s, "nonzero")) { if str_eq_ascii(es, es.vt[k].s, "evenodd") { odd = true; } k += 1; }
        if k + 2 < e && es.vt[k].t == VT_IDENT && str_eq_ascii(es, es.vt[k].s, "from") {
            let px, py = shape_pt(es, k + 1, r, fs);
            x = px; y = py; sx = x; sy = y;
            path_move(es, r.x + x, r.y + y);
            last = 0;
            i = e + 1;
            continue;
        }
        if k < e && es.vt[k].t == VT_IDENT && str_eq_ascii(es, es.vt[k].s, "close") { path_close(es); x = sx; y = sy; last = 0; i = e + 1; continue; }
        if k + 2 >= e { i = e + 1; continue; }
        let what = es.vt[k].s;
        let by = es.vt[k + 1].t == VT_IDENT && str_eq_ascii(es, es.vt[k + 1].s, "by");
        var dx = 0.0; var dy = 0.0;
        if by { dx = x; dy = y; }
        if str_eq_ascii(es, what, "hline") { x = shape_xy(es, k + 2, r.w, fs) + dx; path_line(es, r.x + x, r.y + y); last = 0; i = e + 1; continue; }
        if str_eq_ascii(es, what, "vline") { y = shape_xy(es, k + 2, r.h, fs) + dy; path_line(es, r.x + x, r.y + y); last = 0; i = e + 1; continue; }
        if k + 3 >= e { i = e + 1; continue; }
        let px, py = shape_pt(es, k + 2, r, fs);
        let ex = px + dx; let ey = py + dy;
        if str_eq_ascii(es, what, "move") { x = ex; y = ey; sx = x; sy = y; path_move(es, r.x + x, r.y + y); last = 0; }
        else if str_eq_ascii(es, what, "line") { x = ex; y = ey; path_line(es, r.x + x, r.y + y); last = 0; }
        else if str_eq_ascii(es, what, "curve") || str_eq_ascii(es, what, "smooth") {
            let smooth = str_eq_ascii(es, what, "smooth");
            var ax = x; var ay = y; var bx = x; var by_ = y;
            var n: i64 = 0;
            let w = tok_find(es, k, e, "with");
            if w < e {
                let sl = tok_char(es, w, e, '/');
                let p0, p1 = shape_control(es, w + 1, sl, r, fs, x, y, ex, ey, by);
                ax = p0; ay = p1; bx = p0; by_ = p1;
                n = 1;
                if sl < e { let q0, q1 = shape_control(es, sl + 1, e, r, fs, x, y, ex, ey, by); bx = q0; by_ = q1; n = 2; }
            }
            if smooth {
                var mx = x; var my = y;
                if last == 2 || last == 1 { mx = 2.0 * x - cx; my = 2.0 * y - cy; }
                if n == 0 { if last != 1 { mx = x; my = y; if last == 1 { mx = 2.0 * x - cx; } } ax = mx; ay = my; bx = mx; by_ = my; n = 1; }
                else { if last != 2 { mx = x; my = y; } bx = ax; by_ = ay; ax = mx; ay = my; n = 2; }
            }
            if n == 1 { path_quad(es, r.x + ax, r.y + ay, r.x + ex, r.y + ey); }
            else { path_cube(es, r.x + ax, r.y + ay, r.x + bx, r.y + by_, r.x + ex, r.y + ey); }
            cx = bx; cy = by_;
            last = n;
            x = ex; y = ey;
        }
        else if str_eq_ascii(es, what, "arc") {
            var rx = 0.0; var ry = 0.0; var turn = 0.0;
            let of = tok_find(es, k, e, "of");
            if of + 1 < e {
                let q = es.vt[of + 1];
                let d = sqrt((r.w * r.w + r.h * r.h) / 2.0);
                rx = css_calc_tok(es, q, fs, d);
                ry = rx;
                if of + 2 < e && es.vt[of + 2].t != VT_IDENT { let o = es.vt[of + 2]; rx = css_calc_tok(es, q, fs, r.w); ry = css_calc_tok(es, o, fs, r.h); }
            }
            let rot = tok_find(es, k, e, "rotate");
            if rot + 1 < e { turn = tm_angle(es, es.vt[rot + 1]) * 180.0 / D_PI; }
            let large = tok_find(es, k, e, "large") < e;
            let cw = tok_find(es, k, e, "cw") < e;
            path_arc(es, r.x + x, r.y + y, rx, ry, turn, large, cw, r.x + ex, r.y + ey);
            x = ex; y = ey;
            last = 0;
        }
        i = e + 1;
    }
    return odd;
}
fn shape_control(es: Es&, i: i64, e: i64, r: Rect, fs: f64, x: f64, y: f64, ex: f64, ey: f64, by: bool) -> f64, f64 {
    if i + 1 >= e { return x, y; }
    let px, py = shape_pt(es, i, r, fs);
    let w = tok_find(es, i + 2, e, "from");
    if w + 1 < e {
        let s = es.vt[w + 1].s;
        if s == W_START { return px + x, py + y; }
        if s == W_END { return px + ex, py + ey; }
        return px, py;
    }
    if es.vt[i].t == VT_IDENT { return px, py; }
    if by { return px + x, py + y; }
    return px, py;
}
// What box b's clip-path lets through, onto the end of es.cv_cov. Is there one?
// Paint and pointer queries use the same path, reference box and winding
// rule. Test one point without rasterizing a bitmap.
struct ClipTarget { w: i64 = 1, h: i64 = 1, point: bool = false, x: f64 = 0.0, y: f64 = 0.0 }
fn clip_samples(es: Es&, from: i64, odd: bool, dest: ClipTarget) {
    if from >= 0 {
        cv_flatten(es, from, es.cv_num.len - from, true);
        es.cv_num.resize(from);
    }
    if dest.point {
        let inside = cv_contains(es, odd, dest.x, dest.y);
        es.cv_cov.push(if inside { 1.0 } else { 0.0 });
    } else { cv_cover(es, 0.0, 0.0, dest.w, dest.h, odd, false); }
}
fn clip_at(es: Es&, b: i64, x: f64, y: f64) -> bool {
    let save = es.pm;
    let dx = es.p_x; let dy = es.p_y; let ds = es.p_s;
    let sw = es.svg_w; let sh = es.svg_h;
    es.p_x = 0.0; es.p_y = 0.0; es.p_s = 1.0;
    let base = es.cv_cov.len;
    let clipped = clip_cover(es, b, ClipTarget { point: true, x: x, y: y });
    let ok = !clipped || es.cv_cov[base] > 0.0;
    es.cv_cov.resize(base);
    es.p_x = dx; es.p_y = dy; es.p_s = ds;
    es.pm = save; es.svg_w = sw; es.svg_h = sh;
    return ok;
}
recursive fn clip_cover(es: Es&, b: i64, dest: ClipTarget) -> bool {
    let st = es.boxes[b].st;
    let v = sv(es, st, X_CLIP_PATH);
    if v.k != CV_STR && v.k != CV_KW || (v.k == CV_KW && v.s == W_NONE) { return false; }
    let mark = es.vt.len;
    let q = es.strs[v.s];
    css_tokens(es, q.start, q.start + q.len);
    let end = es.vt.len;
    var word: i64 = -1;
    var f: i64 = -1;
    for i in mark..end { if es.vt[i].t == VT_IDENT { word = es.vt[i].s; } else if es.vt[i].t == VT_FUNC { f = i; } }
    let r = ref_box(es, b, word);
    var done = false;
    if f >= 0 && str_eq_ascii(es, es.vt[f].s, "url") { done = svg_clip(es, b, es.vt[f], r, dest); }
    else if f >= 0 {
        let t = es.vt[f];
        let from = path_start(es);
        let odd = path_basic(es, t, r, st);
        clip_samples(es, from, odd, dest);
        done = true;
    }
    else if word >= 0 {
        // the box itself, with its corners
        let o = own_rect(es, b);
        let s0 = box_shape(es, b, o.x, o.y, o.w, o.h);
        var s = s0;
        if str_eq_ascii(es, word, "padding-box") { s = shape_part(es, b, s0, 1); }
        else if str_eq_ascii(es, word, "content-box") || str_eq_ascii(es, word, "fill-box") { s = shape_part(es, b, s0, 2); }
        else if str_eq_ascii(es, word, "margin-box") {
            let x = es.boxes[b];
            s = Shape { x0: r0(dev_x(es, r.x)), y0: r0(dev_y(es, r.y)), x1: r0(dev_x(es, r.x + r.w)), y1: r0(dev_y(es, r.y + r.h)) };
            if is_round(s0) { let g = shape_outset(s0, max(0.0, min(min(lb_mt(es, x), lb_mb(es, x)), min(lb_ml(es, x), lb_mr(es, x)))) * es.p_s); s.tl = g.tl; s.tr = g.tr; s.br = g.br; s.bl = g.bl; s.tlv = g.tlv; s.trv = g.trv; s.brv = g.brv; s.blv = g.blv; }
        }
        let from = path_start(es);
        es.pm = [1.0, 0.0, 0.0, 1.0, 0.0, 0.0];
        path_shape(es, s);
        clip_samples(es, from, false, dest);
        done = true;
    }
    es.vt.resize(mark);
    return done;
}
// A clipPath element over a box of the page.
fn svg_clip(es: Es&, b: i64, t: VTok, r: Rect, dest: ClipTarget) -> bool {
    let n = es.boxes[b].node;
    if n < 0 { return false; }
    let c = svg_ref(es, n, t.lo, t.hi);
    if c < 0 || !svg_is(es, c, "clipPath") { return false; }
    let _f = path_start(es);
    pm_mul(es, 1.0, 0.0, 0.0, 1.0, r.x, r.y);
    es.svg_w = r.w; es.svg_h = r.h;
    svg_clip_cover(es, c, Rect { x: 0.0, y: 0.0, w: r.w, h: r.h }, dest, 0);
    return true;
}

// ------------------------------------------------------------------- masks
// Cuts the layer being painted down to what box b's mask lets through.
recursive fn mask_layer(es: Es&, b: i64, w: i64, h: i64) {
    let st = es.boxes[b].st;
    if sv(es, st, X_MASK_IMAGE).k != CV_STR { return; }
    let n = list_len(es, st, X_MASK_IMAGE);
    let base = es.cv_cov.len;
    es.cv_cov.resize(base + w * h, 0.0);
    let r = own_rect(es, b);
    let s = box_shape(es, b, r.x, r.y, r.w, r.h);
    let all = Shape { x0: 0.0, y0: 0.0, x1: w as f64, y1: h as f64 };
    var k = n - 1;
    while k >= 0 {
        let ref = mask_ref(es, es.boxes[b].node, st, k);
        if ref >= 0 {
            let _f = path_start(es);
            pm_mul(es, 1.0, 0.0, 0.0, 1.0, r.x, r.y);
            es.svg_w = r.w; es.svg_h = r.h;
            svg_mask_cover(es, ref, Rect { x: 0.0, y: 0.0, w: r.w, h: r.h }, w, h, 0);
            let top = es.cv_cov.len - w * h;
            for i in w * h { let d = es.cv_cov[top + i]; es.lay[i * 4 + 3] = clamp8(d * 255.0) as! u8; }
            es.cv_cov.resize(top);
        } else {
            let v = layer_open(es, 0, 0, w, h);
            let how = named_box(es, st, X_MASK_CLIP, k);
            var c = all;
            if how != 3 { c = shape_part(es, b, s, how); }
            draw_layer(es, st, b, true, k, c, r, 0);
            layer_close(es, v);
        }
        let lum = ref < 0 && list_is(es, st, X_MASK_MODE, k, "luminance");
        let op = mask_operation(es, st, k, n);
        for i in w * h {
            let a = mask_alpha(es, i, lum);
            es.cv_cov[base + i] = mask_combine(a, es.cv_cov[base + i], op);
        }
        k -= 1;
    }
    cover_layer(es, base, w * h);
}
// CSS boxes and SVG shapes composite the same stack, bottom layer first.
fn mask_operation(es: const Es&, st: i64, k: i64, count: i64) -> i64 {
    if k == count - 1 { return 0; }
    if list_is(es, st, X_MASK_COMPOSITE, k, "subtract") { return 1; }
    if list_is(es, st, X_MASK_COMPOSITE, k, "intersect") { return 2; }
    if list_is(es, st, X_MASK_COMPOSITE, k, "exclude") { return 3; }
    return 0;
}
fn mask_alpha(es: const Es&, i: i64, lum: bool) -> f64 {
    let a = (es.lay[i * 4 + 3] as f64) / 255.0;
    if !lum || a == 0.0 { return a; }
    return a * ((es.lay[i * 4] as f64) * 0.2125 + (es.lay[i * 4 + 1] as f64) * 0.7154 + (es.lay[i * 4 + 2] as f64) * 0.0721) / 255.0;
}
fn mask_combine(a: f64, d: f64, op: i64) -> f64 {
    if op == 1 { return a * (1.0 - d); }
    if op == 2 { return a * d; }
    if op == 3 { return a * (1.0 - d) + d * (1.0 - a); }
    return a + d * (1.0 - a);
}
fn mask_ref(es: Es&, node: i64, st: i64, k: i64) -> i64 {
    let lo, hi = list_at(es, st, X_MASK_IMAGE, k);
    let mark = es.vt.len;
    css_tokens(es, lo, hi);
    var r: i64 = -1;
    if es.vt.len > mark { let t = es.vt[mark]; if t.t == VT_FUNC && str_eq_ascii(es, t.s, "url") && node >= 0 { r = svg_ref(es, node, t.lo, t.hi); } }
    es.vt.resize(mark);
    if !svg_mask_available(es, r) { return -1; }
    return r;
}
// Multiplies the layer being painted by the coverage at the end of es.cv_cov.
fn cover_layer(es: Es&, base: i64, n: i64) {
    for i in n {
        let a = es.la[es.la_at + i];
        if a == 0 { continue; }
        let c = es.cv_cov[base + i];
        if c >= 1.0 { continue; }
        es.la[es.la_at + i] = ((a as f64) * max(0.0, c) + 0.5) as! u8;
    }
    es.cv_cov.resize(base);
}

// ----------------------------------------------------------------- filters
fn filter_amount(es: Es&, t: VTok, other: f64) -> f64 {
    let mark = es.vt.len;
    css_tokens(es, t.lo, t.hi);
    var r = other;
    if es.vt.len > mark {
        let q = es.vt[mark];
        if q.t == VT_DIM && q.s == U_PCT { r = q.a / 100.0; }
        else if q.t == VT_DIM { r = q.a; }
        else { r = css_calc_tok(es, q, 16.0, 1.0); }
    }
    es.vt.resize(mark);
    return r;
}
// How far what a filter paints may be from what it is of, in CSS pixels.
fn filter_reach(es: Es&, st: i64, prop: i64) -> f64 {
    let v = sv(es, st, prop);
    if v.k != CV_STR { return 0.0; }
    let mark = es.vt.len;
    let q = es.strs[v.s];
    css_tokens(es, q.start, q.start + q.len);
    var r = 0.0;
    for i in mark..es.vt.len {
        let t = es.vt[i];
        if t.t != VT_FUNC { continue; }
        if str_eq_ascii(es, t.s, "blur") { r += filter_px(es, st, t) * 3.0; }
        else if str_eq_ascii(es, t.s, "url") && es.flt.n >= 0 {
            let f = filter_ref(es, t, v.source);
            if f >= 0 && svg_is(es, f, "filter") { let o = fx_region(es, f); let m = es.flt; r += min(500.0, max(0.0, max(max(m.bx - o.x, m.by - o.y), max(o.x + o.w - m.bx - m.bw, o.y + o.h - m.by - m.bh)))); }
        }
        else if str_eq_ascii(es, t.s, "drop-shadow") { let x, y, b, c = shadow_of(es, st, t); r += max(abs_f(x), abs_f(y)) + b * 3.0; let _c = c; }
    }
    es.vt.resize(mark);
    return r;
}
fn filter_px(es: Es&, st: i64, t: VTok) -> f64 {
    let mark = es.vt.len;
    css_tokens(es, t.lo, t.hi);
    var r = 0.0;
    if es.vt.len > mark { let q = es.vt[mark]; r = css_calc_tok(es, q, fs_for(es, st), 0.0); }
    es.vt.resize(mark);
    return r;
}
fn shadow_of(es: Es&, st: i64, t: VTok) -> f64, f64, f64, i64 {
    let mark = es.vt.len;
    css_tokens(es, t.lo, t.hi);
    var l: f64[3] = [0.0; 3];
    var n: i64 = 0;
    var c = s_color_own(es, st);
    for i in mark..es.vt.len {
        let q = es.vt[i];
        let d = stop_color(es, st, q);
        if d >= 0 { c = d; continue; }
        if n < 3 { l[n] = css_calc_tok(es, q, fs_for(es, st), 0.0); n += 1; }
    }
    es.vt.resize(mark);
    return l[0], l[1], l[2], c;
}
// Applies a filter property to the w x h pixels being painted.
fn filter_layer(es: Es&, st: i64, prop: i64, w: i64, h: i64) {
    let v = sv(es, st, prop);
    if v.k != CV_STR { return; }
    let mark = es.vt.len;
    let q = es.strs[v.s];
    css_tokens(es, q.start, q.start + q.len);
    let end = es.vt.len;
    for i in mark..end {
        let t = es.vt[i];
        if t.t != VT_FUNC { continue; }
        if str_eq_ascii(es, t.s, "url") { if es.flt.n >= 0 { let f = filter_ref(es, t, v.source); if f >= 0 && svg_is(es, f, "filter") { svg_filter(es, f, w, h); } } }
        else if str_eq_ascii(es, t.s, "blur") { let d = filter_px(es, st, t) * es.p_s; if d > 0.0 { blur_layer(es, w, h, d); } }
        else if str_eq_ascii(es, t.s, "drop-shadow") { let x, y, d, c = shadow_of(es, st, t); if s_says_current(es, sv(es, st, prop).s) { es.flt.hot = true; } drop_layer(es, w, h, x * es.p_s, y * es.p_s, d * es.p_s, c); }
        else if str_eq_ascii(es, t.s, "opacity") { let a = max(0.0, min(1.0, filter_amount(es, t, 1.0))); for k in w * h { let o = es.la[es.la_at + k] as f64; es.la[es.la_at + k] = (o * a + 0.5) as! u8; } }
        else if str_eq_ascii(es, t.s, "brightness") { let a = filter_amount(es, t, 1.0); tone_layer(es, w * h, a, 0.0); }
        else if str_eq_ascii(es, t.s, "contrast") { let a = filter_amount(es, t, 1.0); tone_layer(es, w * h, a, 127.5 - 127.5 * a); }
        else if str_eq_ascii(es, t.s, "invert") { let a = min(1.0, filter_amount(es, t, 1.0)); tone_layer(es, w * h, 1.0 - 2.0 * a, 255.0 * a); }
        else if str_eq_ascii(es, t.s, "grayscale") { let a = 1.0 - min(1.0, filter_amount(es, t, 1.0)); saturate_layer(es, w * h, a); }
        else if str_eq_ascii(es, t.s, "saturate") { let a = filter_amount(es, t, 1.0); saturate_layer(es, w * h, a); }
        else if str_eq_ascii(es, t.s, "sepia") {
            let a = 1.0 - min(1.0, filter_amount(es, t, 1.0));
            matrix_layer(es, w * h, [0.393 + 0.607 * a, 0.769 - 0.769 * a, 0.189 - 0.189 * a, 0.349 - 0.349 * a, 0.686 + 0.314 * a, 0.168 - 0.168 * a, 0.272 - 0.272 * a, 0.534 - 0.534 * a, 0.131 + 0.869 * a]);
        }
        else if str_eq_ascii(es, t.s, "hue-rotate") {
            let m2 = es.vt.len;
            css_tokens(es, t.lo, t.hi);
            var a = 0.0;
            if es.vt.len > m2 { a = tm_angle(es, es.vt[m2]); }
            es.vt.resize(m2);
            let c = m_cos(a); let s = m_sin(a);
            matrix_layer(es, w * h, [0.213 + c * 0.787 - s * 0.213, 0.715 - c * 0.715 - s * 0.715, 0.072 - c * 0.072 + s * 0.928, 0.213 - c * 0.213 + s * 0.143, 0.715 + c * 0.285 + s * 0.140, 0.072 - c * 0.072 - s * 0.283, 0.213 - c * 0.213 - s * 0.787, 0.715 - c * 0.715 + s * 0.715, 0.072 + c * 0.928 + s * 0.072]);
        }
    }
    es.vt.resize(mark);
}
fn tone_layer(es: Es&, n: i64, k: f64, d: f64) {
    var lut: u8[256] = [0; 256];
    for i in 256 { lut[i] = clamp8((i as f64) * k + d) as! u8; }
    let dst = es.fb[es.fb_at..es.fb_at + n * 3];
    for i in n * 3 { dst[i] = lut[dst[i] as i64]; }
}
fn saturate_layer(es: Es&, n: i64, s: f64) {
    matrix_layer(es, n, [0.213 + 0.787 * s, 0.715 - 0.715 * s, 0.072 - 0.072 * s, 0.213 - 0.213 * s, 0.715 + 0.285 * s, 0.072 - 0.072 * s, 0.213 - 0.213 * s, 0.715 - 0.715 * s, 0.072 + 0.928 * s]);
}
fn matrix_layer(es: Es&, n: i64, m: f64[9]) {
    let m0 = m[0]; let m1 = m[1]; let m2 = m[2];
    let m3 = m[3]; let m4 = m[4]; let m5 = m[5];
    let m6 = m[6]; let m7 = m[7]; let m8 = m[8];
    let fb = es.fb[es.fb_at..es.fb_at + n * 3];
    if es.in_layer {
        let la = es.la[es.la_at..es.la_at + n];
        for i in n {
            if la[i] == 0 { continue; }
            let p = i * 3;
            let r = fb[p] as f64; let g = fb[p + 1] as f64; let b = fb[p + 2] as f64;
            fb[p] = clamp8(m0 * r + m1 * g + m2 * b) as! u8;
            fb[p + 1] = clamp8(m3 * r + m4 * g + m5 * b) as! u8;
            fb[p + 2] = clamp8(m6 * r + m7 * g + m8 * b) as! u8;
        }
    } else {
        for i in n {
            let p = i * 3;
            let r = fb[p] as f64; let g = fb[p + 1] as f64; let b = fb[p + 2] as f64;
            fb[p] = clamp8(m0 * r + m1 * g + m2 * b) as! u8;
            fb[p + 1] = clamp8(m3 * r + m4 * g + m5 * b) as! u8;
            fb[p + 2] = clamp8(m6 * r + m7 * g + m8 * b) as! u8;
        }
    }
}
fn box_blur_line4(src: const f64[:], dst: f64[:], len: i64, lo: i64, hi: i64) {
    let inv = 1.0 / ((lo + hi + 1) as f64);
    var s0 = 0.0; var s1 = 0.0; var s2 = 0.0; var s3 = 0.0;
    for i in min(hi, len) {
        let p4 = i * 4;
        s0 += src[p4]; s1 += src[p4 + 1]; s2 += src[p4 + 2]; s3 += src[p4 + 3];
    }
    if lo >= 0 && hi >= 0 && lo + hi <= len {
        for i in 0..lo {
            let p4 = (i + hi) * 4;
            s0 += src[p4]; s1 += src[p4 + 1]; s2 += src[p4 + 2]; s3 += src[p4 + 3];
            let o4 = i * 4;
            dst[o4] = s0 * inv; dst[o4 + 1] = s1 * inv; dst[o4 + 2] = s2 * inv; dst[o4 + 3] = s3 * inv;
        }
        let mid = len - hi;
        for i in lo..mid {
            let a4 = (i + hi) * 4;
            s0 += src[a4]; s1 += src[a4 + 1]; s2 += src[a4 + 2]; s3 += src[a4 + 3];
            let o4 = i * 4;
            dst[o4] = s0 * inv; dst[o4 + 1] = s1 * inv; dst[o4 + 2] = s2 * inv; dst[o4 + 3] = s3 * inv;
            let r4 = (i - lo) * 4;
            s0 -= src[r4]; s1 -= src[r4 + 1]; s2 -= src[r4 + 2]; s3 -= src[r4 + 3];
        }
        for i in mid..len {
            let o4 = i * 4;
            dst[o4] = s0 * inv; dst[o4 + 1] = s1 * inv; dst[o4 + 2] = s2 * inv; dst[o4 + 3] = s3 * inv;
            let r4 = (i - lo) * 4;
            s0 -= src[r4]; s1 -= src[r4 + 1]; s2 -= src[r4 + 2]; s3 -= src[r4 + 3];
        }
    } else {
        for i in len {
            if i + hi < len {
                let p4 = (i + hi) * 4;
                s0 += src[p4]; s1 += src[p4 + 1]; s2 += src[p4 + 2]; s3 += src[p4 + 3];
            }
            let o4 = i * 4;
            dst[o4] = s0 * inv; dst[o4 + 1] = s1 * inv; dst[o4 + 2] = s2 * inv; dst[o4 + 3] = s3 * inv;
            if i - lo >= 0 {
                let p4 = (i - lo) * 4;
                s0 -= src[p4]; s1 -= src[p4 + 1]; s2 -= src[p4 + 2]; s3 -= src[p4 + 3];
            }
        }
    }
}
fn box_blur_vert4(src: const f32[:], src_base: i64, src_stride: i64, dst: f32[:], dst_base: i64, dst_stride: i64, tw4: i64, h: i64, lo: i64, hi: i64, vsum: f64[:], clamp0: bool) {
    let inv = 1.0 / ((lo + hi + 1) as f64);
    for i in tw4 { vsum[i] = 0.0; }
    for y in min(hi, h) {
        let s = src_base + y * src_stride;
        for i in tw4 { vsum[i] += src[s + i] as f64; }
    }
    for y in h {
        if y + hi < h {
            let s = src_base + (y + hi) * src_stride;
            for i in tw4 { vsum[i] += src[s + i] as f64; }
        }
        let d = dst_base + y * dst_stride;
        if clamp0 {
            for i in tw4 { dst[d + i] = max(0.0, vsum[i] * inv) as f32; }
        } else {
            for i in tw4 { dst[d + i] = (vsum[i] * inv) as f32; }
        }
        if y - lo >= 0 {
            let s = src_base + (y - lo) * src_stride;
            for i in tw4 { vsum[i] -= src[s + i] as f64; }
        }
    }
}
fn blur_layer(es: Es&, w: i64, h: i64, sigma: f64) {
    // Use the same premultiplied samples and kernel as feGaussianBlur,
    // skipping transparent margins and precomputing the kernel once.
    if w <= 0 || h <= 0 { return; }
    let n = w * h;
    let la_all = es.la[es.la_at..es.la_at + n];
    var ix0 = w; var iy0 = h; var ix1: i64 = 0; var iy1: i64 = 0;
    for y in h {
        let row = y * w;
        var l: i64 = 0;
        while l < w && la_all[row + l] == 0 { l += 1; }
        if l < w {
            var r = w;
            while r > l && la_all[row + r - 1] == 0 { r -= 1; }
            if l < ix0 { ix0 = l; }
            if r > ix1 { ix1 = r; }
            if y < iy0 { iy0 = y; }
            iy1 = y + 1;
        }
    }
    if ix1 <= ix0 || iy1 <= iy0 { return; }
    if !alpha_ready { alpha_init(); }
    let at = fx_new(es, n);
    let fb_all = es.fb[es.fb_at..es.fb_at + n * 3];
    let fpx = es.fpx[at..at + n * 4];
    for y in iy0..iy1 {
        let row = y * w;
        for x in ix0..ix1 {
            let i = row + x;
            let a8 = la_all[i] as i64;
            if a8 == 0 { continue; }
            let a = alpha_unit[a8];
            let p3 = i * 3;
            let p4 = i * 4;
            fpx[p4] = (alpha_unit[fb_all[p3] as i64] * a) as f32;
            fpx[p4 + 1] = (alpha_unit[fb_all[p3 + 1] as i64] * a) as f32;
            fpx[p4 + 2] = (alpha_unit[fb_all[p3 + 2] as i64] * a) as f32;
            fpx[p4 + 3] = a as f32;
        }
    }
    var hx0 = ix0; var hx1 = ix1; var vy0 = iy0; var vy1 = iy1;
    es.acc.clear();
    if sigma < 2.0 {
        let reach = ceil_f(sigma * 3.0) as! i64;
        hx0 = max(0, ix0 - reach); hx1 = min(w, ix1 + reach);
        vy0 = max(0, iy0 - reach); vy1 = min(h, iy1 + reach);
        var total = 0.0;
        for i in reach * 2 + 1 { let d = (i - reach) as f64; let k = m_exp(-d * d / (2.0 * sigma * sigma)); es.acc.push(k); total += k; }
        let t = es.acc.len;
        let span = max(w, h);
        es.acc.resize(t + span * 4, 0.0);
        let kern = es.acc[0..t];
        let tmp = es.acc[t..t + span * 4];
        for y in iy0..iy1 {
            let row4 = y * w * 4;
            for x in ix0..ix1 {
                let s4 = row4 + x * 4;
                let d4 = x * 4;
                tmp[d4] = fpx[s4] as f64; tmp[d4 + 1] = fpx[s4 + 1] as f64;
                tmp[d4 + 2] = fpx[s4 + 2] as f64; tmp[d4 + 3] = fpx[s4 + 3] as f64;
            }
            for x in hx0..hx1 {
                let k0 = max(ix0, x - reach);
                let k1 = min(ix1, x + reach + 1);
                var s0 = 0.0; var s1 = 0.0; var s2 = 0.0; var s3 = 0.0;
                for xx in k0..k1 {
                    let kv = kern[xx - x + reach];
                    let p4 = xx * 4;
                    s0 += kv * tmp[p4]; s1 += kv * tmp[p4 + 1];
                    s2 += kv * tmp[p4 + 2]; s3 += kv * tmp[p4 + 3];
                }
                let d4 = row4 + x * 4;
                fpx[d4] = (s0 / total) as f32; fpx[d4 + 1] = (s1 / total) as f32;
                fpx[d4 + 2] = (s2 / total) as f32; fpx[d4 + 3] = (s3 / total) as f32;
            }
        }
        for x in hx0..hx1 {
            for y in iy0..iy1 {
                let s4 = (y * w + x) * 4;
                let d4 = y * 4;
                tmp[d4] = fpx[s4] as f64; tmp[d4 + 1] = fpx[s4 + 1] as f64;
                tmp[d4 + 2] = fpx[s4 + 2] as f64; tmp[d4 + 3] = fpx[s4 + 3] as f64;
            }
            for y in vy0..vy1 {
                let k0 = max(iy0, y - reach);
                let k1 = min(iy1, y + reach + 1);
                var s0 = 0.0; var s1 = 0.0; var s2 = 0.0; var s3 = 0.0;
                for yy in k0..k1 {
                    let kv = kern[yy - y + reach];
                    let p4 = yy * 4;
                    s0 += kv * tmp[p4]; s1 += kv * tmp[p4 + 1];
                    s2 += kv * tmp[p4 + 2]; s3 += kv * tmp[p4 + 3];
                }
                let d4 = (y * w + x) * 4;
                fpx[d4] = (s0 / total) as f32; fpx[d4 + 1] = (s1 / total) as f32;
                fpx[d4 + 2] = (s2 / total) as f32; fpx[d4 + 3] = (s3 / total) as f32;
            }
        }
    } else {
        let d = floor(sigma * 3.0 * 2.5066282746310002 / 4.0 + 0.5) as! i64;
        let margin = 3 * ((d + 1) / 2) + 1;
        hx0 = max(0, ix0 - margin); hx1 = min(w, ix1 + margin);
        vy0 = max(0, iy0 - margin); vy1 = min(h, iy1 + margin);
        let span = max(w, h);
        es.acc.resize(span * 8, 0.0);
        let a_buf = es.acc[0..span * 4];
        let b_buf = es.acc[span * 4..span * 8];
        let lo0 = d / 2;
        let hi0 = if d % 2 == 0 { d / 2 - 1 } else { d - lo0 - 1 };
        let lo1 = if d % 2 == 0 { d / 2 - 1 } else { lo0 };
        let hi1 = if d % 2 == 0 { d / 2 } else { hi0 };
        let lo2 = d / 2;
        let hi2 = if d % 2 == 0 { d / 2 } else { hi0 };
        for y in iy0..iy1 {
            let row4 = y * w * 4;
            for x in w {
                let s4 = row4 + x * 4;
                let d4 = x * 4;
                a_buf[d4] = fpx[s4] as f64; a_buf[d4 + 1] = fpx[s4 + 1] as f64;
                a_buf[d4 + 2] = fpx[s4 + 2] as f64; a_buf[d4 + 3] = fpx[s4 + 3] as f64;
            }
            box_blur_line4(a_buf, b_buf, w, lo0, hi0);
            box_blur_line4(b_buf, a_buf, w, lo1, hi1);
            box_blur_line4(a_buf, b_buf, w, lo2, hi2);
            for x in hx0..hx1 {
                let d4 = row4 + x * 4;
                let s4 = x * 4;
                fpx[d4] = max(0.0, b_buf[s4]) as f32;
                fpx[d4 + 1] = max(0.0, b_buf[s4 + 1]) as f32;
                fpx[d4 + 2] = max(0.0, b_buf[s4 + 2]) as f32;
                fpx[d4 + 3] = max(0.0, b_buf[s4 + 3]) as f32;
            }
        }
        let tile_w = min(64, hx1 - hx0);
        if tile_w > 0 && vy1 > vy0 {
            let vat = fx_new(es, tile_w * h);
            let fpx_v = es.fpx[at..at + n * 4];
            let tbuf = es.fpx[vat..vat + tile_w * h * 4];
            if es.acc.len < tile_w * 4 { es.acc.resize(tile_w * 4, 0.0); }
            let vsum = es.acc[0..tile_w * 4];
            let w4 = w * 4;
            var tx0 = hx0;
            while tx0 < hx1 {
                let tw = min(64, hx1 - tx0);
                let tw4 = tw * 4;
                box_blur_vert4(fpx_v, tx0 * 4, w4, tbuf, 0, tw4, tw4, h, lo0, hi0, vsum, false);
                box_blur_vert4(tbuf, 0, tw4, fpx_v, tx0 * 4, w4, tw4, h, lo1, hi1, vsum, false);
                box_blur_vert4(fpx_v, tx0 * 4, w4, tbuf, 0, tw4, tw4, h, lo2, hi2, vsum, true);
                for y in vy0..vy1 {
                    let row = y * w + tx0;
                    let trow = y * tw4;
                    for k in tw {
                        let p4 = trow + k * 4;
                        let a = max(0.0, min(1.0, tbuf[p4 + 3] as f64));
                        la_all[row + k] = clamp8(a * 255.0) as! u8;
                        if a > 0.0 {
                            let sc = 255.0 / a;
                            let p3 = (row + k) * 3;
                            fb_all[p3] = clamp8((tbuf[p4] as f64) * sc) as! u8;
                            fb_all[p3 + 1] = clamp8((tbuf[p4 + 1] as f64) * sc) as! u8;
                            fb_all[p3 + 2] = clamp8((tbuf[p4 + 2] as f64) * sc) as! u8;
                        }
                    }
                }
                tx0 += tw;
            }
        }
        es.fpx.resize(at);
        return;
    }
    for y in vy0..vy1 {
        let row = y * w;
        for x in hx0..hx1 {
            let i = row + x;
            let p4 = i * 4;
            let a = max(0.0, min(1.0, fpx[p4 + 3] as f64));
            la_all[i] = clamp8(a * 255.0) as! u8;
            if a > 0.0 {
                let sc = 255.0 / a;
                let p3 = i * 3;
                fb_all[p3] = clamp8((fpx[p4] as f64) * sc) as! u8;
                fb_all[p3 + 1] = clamp8((fpx[p4 + 1] as f64) * sc) as! u8;
                fb_all[p3 + 2] = clamp8((fpx[p4 + 2] as f64) * sc) as! u8;
            }
        }
    }
    es.fpx.resize(at);
}
fn drop_layer(es: Es&, w: i64, h: i64, x: f64, y: f64, sigma: f64, c: i64) {
    let n = w * h;
    if n <= 0 { return; }
    if !alpha_ready { alpha_init(); }
    let base = es.cv_cov.len;
    es.cv_cov.resize(base + n, 0.0);
    let dx = r0(x) as! i64; let dy = r0(y) as! i64;
    let py0 = max(0, dy); let py1 = min(h, h + dy);
    let px0 = max(0, dx); let px1 = min(w, w + dx);
    if px1 > px0 && py1 > py0 {
        let la_src = es.la[es.la_at..es.la_at + n];
        let cov_dst = es.cv_cov[base..base + n];
        for py in py0..py1 {
            let drow = py * w;
            let srow = (py - dy) * w - dx;
            for px in px0..px1 {
                let a8 = la_src[srow + px] as i64;
                if a8 != 0 { cov_dst[drow + px] = alpha_unit[a8]; }
            }
        }
    }
    if sigma > 0.0 { cv_blur(es, w, h, sigma); }
    let ca = ((c & 255) as f64) / 255.0;
    let cr_i = (c >> 24) & 255; let cg_i = (c >> 16) & 255; let cb_i = (c >> 8) & 255;
    let cr_u = cr_i as! u8; let cg_u = cg_i as! u8; let cb_u = cb_i as! u8;
    let cr_f = cr_i as f64; let cg_f = cg_i as f64; let cb_f = cb_i as f64;
    let cov = es.cv_cov[base..base + n];
    let fb = es.fb[es.fb_at..es.fb_at + n * 3];
    let la = es.la[es.la_at..es.la_at + n];
    for i in n {
        let sh = cov[i] * ca;
        if sh <= 0.0 { continue; }
        let a8 = la[i] as i64;
        if a8 == 255 { continue; }
        let p = i * 3;
        if a8 == 0 {
            fb[p] = cr_u; fb[p + 1] = cg_u; fb[p + 2] = cb_u;
            la[i] = clamp8(sh * 255.0) as! u8;
            continue;
        }
        let a = alpha_unit[a8];
        let sh1 = sh * (1.0 - a);
        let o = a + sh1;
        fb[p] = clamp8(((fb[p] as f64) * a + cr_f * sh1) / o) as! u8;
        fb[p + 1] = clamp8(((fb[p + 1] as f64) * a + cg_f * sh1) / o) as! u8;
        fb[p + 2] = clamp8(((fb[p + 2] as f64) * a + cb_f * sh1) / o) as! u8;
        la[i] = clamp8(o * 255.0) as! u8;
    }
    es.cv_cov.resize(base);
}

// ------------------------------------------------------------------ groups
fn layer_ink(src: const u8[:], w: i64, h: i64) -> i64[4] {
    var x0 = w; var y0 = h; var x1: i64 = 0; var y1: i64 = 0;
    for y in h {
        let row = y * w * 4;
        var l: i64 = 0;
        while l < w && src[row + l * 4 + 3] == 0 { l += 1; }
        if l < w {
            var r = w;
            while r > l && src[row + (r - 1) * 4 + 3] == 0 { r -= 1; }
            if l < x0 { x0 = l; }
            if r > x1 { x1 = r; }
            if y < y0 { y0 = y; }
            y1 = y + 1;
        }
    }
    return [x0, y0, x1, y1];
}
// A propagated canvas background participates in the root element's
// opacity and filter. Its bounds extend beyond the root's border box.
fn canvas_in_effects(es: Es&) -> bool {
    if es.root_box < 0 { return false; }
    let st = es.boxes[es.root_box].st;
    return has_effects(es, st) && (s_num(es, st, X_OPACITY, 1.0) < 1.0 || s_kw(es, st, X_FILTER) != W_NONE);
}
// Paint items lo..hi, all there is of box b, as one picture with its effects.
recursive fn paint_effects(es: Es&, b: i64, lo: i64, hi: i64) {
    paint_effects_opacity(es, b, lo, hi, s_num(es, es.boxes[b].st, X_OPACITY, 1.0), true);
}
fn clip_contains(es: const Es&, c: i64, anc: i64) -> bool {
    var cur = c;
    var steps: i64 = 0;
    while cur >= 0 && steps < 64 {
        if cur == anc { return true; }
        cur = es.clips[cur].up;
        steps += 1;
    }
    return false;
}
fn items_all_in_clip(es: const Es&, lo: i64, hi: i64, anc: i64) -> bool {
    for i in lo..hi {
        let d = es.dl[i];
        var bx = d.box;
        if d.k == 1 {
            if d.f < 0 { return false; }
            bx = es.frags[d.f].box;
        }
        if bx < 0 { return false; }
        let q = es.boxes[bx];
        let c = if q.kind == BX_BLOCK && d.k == 1 { q.iclip } else { q.clip };
        if !clip_contains(es, c, anc) { return false; }
    }
    return true;
}
recursive fn paint_effects_opacity(es: Es&, b: i64, lo: i64, hi: i64, opacity: f64, use_blend: bool) {
    let q = es.boxes[b];
    let st = q.st;
    if opacity <= 0.0 { return; }
    let canvas = b == es.root_box && es.canvas_box >= 0 && canvas_in_effects(es);
    let mode = if use_blend { blend_mode(es, s_kw(es, st, X_MIX_BLEND_MODE)) } else { 0 };
    if !canvas && opacity == 1.0 && mode == 0 &&
       s_kw(es, st, X_FILTER) == W_NONE &&
       s_kw(es, st, X_CLIP_PATH) == W_NONE &&
       s_kw(es, st, X_MASK_IMAGE) == W_NONE {
        var need_iso = false;
        var b_opaque = -1;
        for i in lo..hi {
            let d = es.dl[i];
            if d.k == 3 || d.k == 4 {
                let db = d.box;
                if db >= 0 && db < es.boxes.len {
                    let dst = es.boxes[db].st;
                    if dst >= 0 {
                        if es.any_blend && s_kw(es, dst, X_MIX_BLEND_MODE) != W_NORMAL {
                            need_iso = true;
                            break;
                        }
                        if d.k == 4 && db != b && s_kw(es, dst, X_BACKDROP_FILTER) != W_NONE {
                            if b_opaque < 0 {
                                let bs = box_shape(es, b, q.ax, q.ay, q.w, q.h);
                                let ok_bg = !es.in_layer && lo < hi && es.dl[lo].k == 1 && es.dl[lo].box == b &&
                                    !q.anon && !q.hid && !is_hidden(es, st) && lb_tf(es, q) < 0 && q.clip <= 0 &&
                                    (s_color(es, st, X_BACKGROUND_COLOR) & 255) == 255 &&
                                    named_box(es, st, X_BACKGROUND_CLIP, -1) == 0 &&
                                    !is_round(bs);
                                b_opaque = if ok_bg { 1 } else { 0 };
                            }
                            if b_opaque == 0 {
                                need_iso = true;
                                break;
                            }
                            let dq = es.boxes[db];
                            if lb_tf(es, dq) >= 0 || dq.ax < q.ax || dq.ay < q.ay ||
                               dq.ax + dq.w > q.ax + q.w || dq.ay + dq.h > q.ay + q.h {
                                need_iso = true;
                                break;
                            }
                        }
                    }
                }
            }
        }
        if !need_iso {
            backdrop(es, b);
            paint_range(es, lo, hi);
            return;
        }
    }
    var x0, y0, x1, y1 = items_bounds(es, lo, hi, lb_tf(es, q));
    if canvas {
        x0 = es.p_x; y0 = es.p_y;
        x1 = x0 + (es.pw as f64) / es.p_s; y1 = y0 + (es.ph as f64) / es.p_s;
    }
    if x1 <= x0 || y1 <= y0 { return; }
    flt_of(es, b, lo, hi);
    let reach = filter_reach(es, st, X_FILTER);
    let more = ceil_f(reach * es.p_s) as! i64;
    var vx0: i64 = 0; var vy0: i64 = 0; var vx1 = es.pw; var vy1 = es.ph;
    if more > 0 || (!canvas && q.clip > max(es.clip_base, 0) && items_all_in_clip(es, lo, hi, q.clip)) {
        let _qr, _rb = set_clip_rect(es, q.clip);
        vx0 = es.cx0; vy0 = es.cy0; vx1 = es.cx1; vy1 = es.cy1;
        if vx1 <= vx0 || vy1 <= vy0 { return; }
    }
    let dx = max(vx0 - more, floor(dev_x(es, x0 - reach)) as! i64);
    let dy = max(vy0 - more, floor(dev_y(es, y0 - reach)) as! i64);
    let w = min(vx1 + more, ceil_f(dev_x(es, x1 + reach)) as! i64) - dx;
    let h = min(vy1 + more, ceil_f(dev_y(es, y1 + reach)) as! i64) - dy;
    if w <= 0 || h <= 0 { return; }
    let node = q.node;
    let pixels = w * h;
    let bytes = pixels * 4;
    let lx = es.p_x + (dx as f64) / es.p_s;
    let ly = es.p_y + (dy as f64) / es.p_s;
    let ckey = if more > 0 { max(q.clip, 0) } else { es.clip_base };
    var retained: i64 = -1;
    var replace: i64 = -1;
    var resize_slot: i64 = -1;
    var promote_slot: i64 = -1;
    var probe_slot: i64 = -1;
    var probe_new = false;
    var probe_changed = false;
    var immediate_new = false;
    var keep = false;
    var revision: i64 = -1;
    if !canvas && bytes <= 524288 && !(lb_tf(es, q) >= 0 && es.in_layer) &&
       (!es.in_layer || es.in_replace > 0 || es.raster_motion.contains(node)) &&
       !filter_has_url(es, st, X_FILTER) && local_clip_path(es, st) && local_mask(es, st) {
        revision = raster_revision(es, b, lo, hi, !es.in_layer || es.in_replace > 0);
    }
    if revision >= 0 {
        sync_raster_layers(es);
        var slot: i64 = -1;
        for i in es.raster_layers.len {
            if es.raster_layers[i].node == node && es.raster_layers[i].kind == 1 { slot = i; break; }
        }
        if slot >= 0 {
            let r = es.raster_layers[slot];
            let same = r.x == lx && r.y == ly && r.scale == es.p_s && r.w == w && r.h == h && r.clip_key == ckey;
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
    backdrop(es, b);
    if retained >= 0 {
        let ink = es.raster_layers[retained].ink;
        if ink[2] <= ink[0] || ink[3] <= ink[1] { return; }
        if more > 0 { set_clip(es, q.clip); }
        else { es.cx0 = 0; es.cy0 = 0; es.cx1 = es.pw; es.cy1 = es.ph; es.cm_on = false; }
        if es.frame_partial && !es.in_layer {
            let clip = es.frame_clip;
            es.cx0 = max(es.cx0, clip.x); es.cx1 = min(es.cx1, clip.end);
            es.cy0 = max(es.cy0, clip.y); es.cy1 = min(es.cy1, clip.bottom);
        }
        es.cx0 = max(es.cx0, dx + ink[0]); es.cx1 = min(es.cx1, dx + ink[2]);
        es.cy0 = max(es.cy0, dy + ink[1]); es.cy1 = min(es.cy1, dy + ink[3]);
        layer_onto_source(es, true, es.raster_layers[retained].at, dx, dy, w, h, opacity, mode);
        es.cm_on = false;
        return;
    }
    let v = layer_open(es, dx, dy, w, h);
    if canvas {
        let cst = es.boxes[es.canvas_box].st;
        let all = Shape { x0: 0.0, y0: 0.0, x1: w as f64, y1: h as f64 };
        fill_rect(es, 0.0, 0.0, all.x1, all.y1, s_color(es, cst, X_BACKGROUND_COLOR), 1.0);
        if sv(es, cst, X_BACKGROUND_IMAGE).k == CV_STR {
            draw_layers(es, es.canvas_box, b, all, Rect { x: q.ax, y: q.ay, w: q.w, h: q.h }, true);
        }
    }
    let base_was = es.clip_base;
    if more > 0 { es.clip_base = max(q.clip, 0); }
    if replace >= 0 || resize_slot >= 0 || probe_changed { es.in_replace += 1; }
    if promote_slot >= 0 || immediate_new { es.in_promote += 1; }
    paint_range(es, lo, hi);
    if promote_slot >= 0 || immediate_new { es.in_promote -= 1; }
    if replace >= 0 || resize_slot >= 0 || probe_changed { es.in_replace -= 1; }
    es.clip_base = base_was;
    flt_of(es, b, lo, hi);
    filter_layer(es, st, X_FILTER, w, h);
    let base = es.cv_cov.len;
    if clip_cover(es, b, ClipTarget { w: w, h: h }) { cover_layer(es, base, w * h); }
    mask_layer(es, b, w, h);
    if replace < 0 && !keep && !v.was && more == 0 && mode == 0 {
        let child_fb = es.fb_at;
        let child_la = es.la_at;
        var cx0: i64 = 0; var cy0: i64 = 0; var cx1 = v.w; var cy1 = v.h;
        if es.frame_partial {
            let clip = es.frame_clip;
            cx0 = max(cx0, clip.x); cx1 = min(cx1, clip.end);
            cy0 = max(cy0, clip.y); cy1 = min(cy1, clip.bottom);
        }
        let rx0 = max(cx0, dx); let rx1 = min(cx1, dx + w);
        let ry0 = max(cy0, dy); let ry1 = min(cy1, dy + h);
        if !v.was { es.fb_clean_bg = -1; }
        layer_onto_planar_opaque(es.fb[..], v.fb, v.w, child_fb, es.la[..], child_la, dx, dy, w, rx0, ry0, rx1, ry1, opacity);
        layer_restore(es, v);
        if resize_slot >= 0 {
            es.raster_layers[resize_slot].revision = -1;
            es.raster_layers[resize_slot].ready = false;
        } else if probe_slot >= 0 {
            es.raster_layers[probe_slot].revision = revision;
            es.raster_layers[probe_slot].x = lx;
            es.raster_layers[probe_slot].y = ly;
            es.raster_layers[probe_slot].scale = es.p_s;
            es.raster_layers[probe_slot].w = w;
            es.raster_layers[probe_slot].h = h;
            es.raster_layers[probe_slot].clip_key = ckey;
        } else if probe_new && w > 0 && h > 0 {
            es.raster_layers.push(RasterLayer { revision: revision, node: node, x: lx, y: ly, scale: es.p_s, w: w, h: h, at: -1, room: 0, tag_at: -1, kind: 1, clip_key: ckey });
        }
        es.cm_on = false;
        return;
    }
    layer_close(es, v);
    if replace >= 0 {
        let at = es.raster_layers[replace].at;
        let ink = layer_ink(es.lay[0..bytes], w, h);
        es.raster_rgba[at..at + bytes].copy_from(es.lay[0..bytes]);
        es.raster_layers[replace].x = lx;
        es.raster_layers[replace].y = ly;
        es.raster_layers[replace].scale = es.p_s;
        es.raster_layers[replace].w = w;
        es.raster_layers[replace].h = h;
        es.raster_layers[replace].clip_key = ckey;
        es.raster_layers[replace].ink = ink;
        es.raster_layers[replace].revision = revision;
        es.raster_layers[replace].ready = false;
    } else if keep && w > 0 && h > 0 && es.raster_rgba.len + bytes <= 2097152 {
        var alloc_px = pixels;
        if resize_slot >= 0 {
            alloc_px = min(131072, max(pixels, pixels * 3 / 2));
            if es.raster_rgba.len + alloc_px * 4 > 2097152 { alloc_px = pixels; }
        }
        let at = es.raster_rgba.len;
        es.raster_rgba.resize(at + alloc_px * 4, 0);
        let ink = layer_ink(es.lay[0..bytes], w, h);
        es.raster_rgba[at..at + bytes].copy_from(es.lay[0..bytes]);
        let item = RasterLayer { revision: revision, node: node, x: lx, y: ly, scale: es.p_s, w: w, h: h, at: at, room: alloc_px, tag_at: -1, kind: 1, clip_key: ckey, ink: ink };
        let dst_slot = if resize_slot >= 0 { resize_slot } else { promote_slot };
        if dst_slot >= 0 { es.raster_layers[dst_slot] = item; }
        else { es.raster_layers.push(item); }
    } else if resize_slot >= 0 {
        es.raster_layers[resize_slot].revision = -1;
        es.raster_layers[resize_slot].ready = false;
    } else if probe_slot >= 0 {
        es.raster_layers[probe_slot].revision = revision;
        es.raster_layers[probe_slot].x = lx;
        es.raster_layers[probe_slot].y = ly;
        es.raster_layers[probe_slot].scale = es.p_s;
        es.raster_layers[probe_slot].w = w;
        es.raster_layers[probe_slot].h = h;
        es.raster_layers[probe_slot].clip_key = ckey;
    } else if probe_new && w > 0 && h > 0 {
        es.raster_layers.push(RasterLayer { revision: revision, node: node, x: lx, y: ly, scale: es.p_s, w: w, h: h, at: -1, room: 0, tag_at: -1, kind: 1, clip_key: ckey });
    }
    if more > 0 { set_clip(es, q.clip); }
    if es.frame_partial && !es.in_layer {
        let clip = es.frame_clip;
        es.cx0 = max(es.cx0, clip.x); es.cx1 = min(es.cx1, clip.end);
        es.cy0 = max(es.cy0, clip.y); es.cy1 = min(es.cy1, clip.bottom);
    }
    layer_onto(es, dx, dy, w, h, opacity, mode);
    es.cm_on = false;
}
// A filter is of box b.
fn flt_of(es: Es&, b: i64, lo: i64, hi: i64) {
    let q = es.boxes[b];
    // A wrapping inline has its dimensions on the line fragments.
    let r = own_rect(es, b);
    var x0 = r.x; var y0 = r.y; var x1 = x0 + r.w; var y1 = y0 + r.h;
    if sv(es, q.st, X_FILTER).k == CV_STR {
        let a0, b0, a1, b1 = some_bounds(es, lo, hi, lb_tf(es, q), b);
        x0 = min(x0, a0); y0 = min(y0, b0); x1 = max(x1, a1); y1 = max(y1, b1);
    }
    es.flt = Flt { n: q.node, kx: es.p_s, ky: es.p_s, tx: dev_x(es, q.ax), ty: dev_y(es, q.ay), bx: x0 - q.ax, by: y0 - q.ay, bw: x1 - x0, bh: y1 - y0, vw: es.vw, vh: es.vh };
}
// True when a filter property contains only blur(...) functions (or no functions).
fn filter_is_pure_blur(es: Es&, st: i64, prop: i64) -> bool {
    let v = sv(es, st, prop);
    if v.k != CV_STR { return false; }
    let mark = es.vt.len;
    let q = es.strs[v.s];
    css_tokens(es, q.start, q.start + q.len);
    var ok = true;
    for i in mark..es.vt.len {
        let t = es.vt[i];
        if t.t == VT_FUNC && !str_eq_ascii(es, t.s, "blur") {
            ok = false;
            break;
        }
    }
    es.vt.resize(mark);
    return ok;
}
// True when every pixel in [x0..x0+w) x [y0..y0+h) of es.fb[fb_at..] has identical RGB.
fn fb_rect_uniform(es: const Es&, fb_at: i64, pw: i64, x0: i64, y0: i64, w: i64, h: i64) -> bool {
    if w <= 0 || h <= 0 { return true; }
    let p0 = fb_at + (y0 * pw + x0) * 3;
    let r0 = es.fb[p0];
    let g0 = es.fb[p0 + 1];
    let b0 = es.fb[p0 + 2];
    let row_bytes = w * 3;
    if r0 == g0 && g0 == b0 {
        let rep = (r0 as u64) * 0x0101010101010101;
        for y in h {
            let base = fb_at + ((y0 + y) * pw + x0) * 3;
            let row = es.fb[base..base + row_bytes];
            var i: i64 = 0;
            while i + 8 <= row_bytes {
                if pixel_pair(row[i..i + 8], 0) != rep { return false; }
                i += 8;
            }
            while i < row_bytes {
                if row[i] != r0 { return false; }
                i += 1;
            }
        }
        return true;
    }
    for y in h {
        let base = fb_at + ((y0 + y) * pw + x0) * 3;
        let row = es.fb[base..base + row_bytes];
        for x in w {
            let off = x * 3;
            if row[off] != r0 || row[off + 1] != g0 || row[off + 2] != b0 { return false; }
        }
    }
    return true;
}
// What is behind box b, through its backdrop-filter.
fn backdrop(es: Es&, b: i64) {
    let q = es.boxes[b];
    if sv(es, q.st, X_BACKDROP_FILTER).k != CV_STR { return; }
    if q.node >= 0 && q.node == doc_element(es) { return; }
    // A scroll clip limits where the filtered backdrop is drawn. A blur
    // can still sample the scroller's border within the filter box.
    let area = own_rect(es, b);
    let s = box_shape(es, b, area.x, area.y, area.w, area.h);
    var x0 = max(0, floor(s.x0) as! i64); var y0 = max(0, floor(s.y0) as! i64);
    var x1 = min(es.pw, ceil_f(s.x1) as! i64); var y1 = min(es.ph, ceil_f(s.y1) as! i64);
    if es.frame_partial && !es.in_layer && !filter_has_spread(es, q.st, X_BACKDROP_FILTER) {
        let clip = es.frame_clip;
        x0 = max(x0, clip.x); y0 = max(y0, clip.y);
        x1 = min(x1, clip.end); y1 = min(y1, clip.bottom);
    }
    let w = x1 - x0; let h = y1 - y0;
    if w <= 0 || h <= 0 { return; }
    let pw = es.pw;
    let solid = !es.in_layer;
    // Blurring a uniform opaque backdrop produces that exact same RGB everywhere;
    // compositing any edge alpha onto the same RGB leaves es.fb bit-for-bit unchanged.
    if solid && filter_is_pure_blur(es, q.st, X_BACKDROP_FILTER) &&
       (es.fb_clean_bg >= 0 || fb_rect_uniform(es, es.fb_at, pw, x0, y0, w, h)) {
        return;
    }
    if solid { es.fb_clean_bg = -1; }
    let v = layer_open(es, x0, y0, w, h);
    for y in h {
        let src_fb = v.fb + ((y + y0) * pw + x0) * 3;
        let dst_fb = es.fb_at + y * w * 3;
        es.fb[dst_fb..dst_fb + w * 3].copy_from(es.fb[src_fb..src_fb + w * 3]);
        if !solid {
            let src_la = v.la + (y + y0) * pw + x0;
            let dst_la = es.la_at + y * w;
            es.la[dst_la..dst_la + w].copy_from(es.la[src_la..src_la + w]);
        }
    }
    if solid {
        let dla = es.la[es.la_at..es.la_at + w * h];
        for i in w * h { dla[i] = 255; }
    }
    // SVG filter regions use coordinates relative to the copied layer.
    let saved = es.flt;
    es.flt = Flt { n: q.node, kx: es.p_s, ky: es.p_s, tx: dev_x(es, q.ax), ty: dev_y(es, q.ay), bx: area.x - q.ax, by: area.y - q.ay, bw: area.w, bh: area.h, vw: es.vw, vh: es.vh };
    filter_layer(es, q.st, X_BACKDROP_FILTER, w, h);
    es.flt = saved;
    let cbase = es.cv_cov.len;
    if clip_cover(es, b, ClipTarget { w: w, h: h }) { cover_layer(es, cbase, w * h); }
    let fx = x0 as f64; let fy = y0 as f64;
    let fade = s_num(es, q.st, X_OPACITY, 1.0);
    var flut: u8[256] = [0; 256];
    if fade < 1.0 { for i in 256 { flut[i] = ((i as f64) * fade + 0.5) as! u8; } }
    let dla = es.la[es.la_at..es.la_at + w * h];
    if is_round(s) {
        let fast = s.tl_dx >= 0.0 && s.tr_dx >= 0.0 && s.br_dx >= 0.0 && s.bl_dx >= 0.0;
        let lv = down_of(s.tl, s.tlv); let rv = down_of(s.tr, s.trv);
        let bv = down_of(s.br, s.brv); let kv = down_of(s.bl, s.blv);
        for y in h {
            let py = (y as f64) + 0.5 + fy;
            let row = y * w;
            if fast && py >= s.y0 && py < s.y1 {
                var lc = s.x0;
                if s.tl > 0.0 && py < s.y0 + lv { lc = max(lc, s.x0 + s.tl); }
                if s.bl > 0.0 && py > s.y1 - kv { lc = max(lc, s.x0 + s.bl); }
                var rc = s.x1;
                if s.tr > 0.0 && py < s.y0 + rv { rc = min(rc, s.x1 - s.tr); }
                if s.br > 0.0 && py > s.y1 - bv { rc = min(rc, s.x1 - s.br); }
                let ix0 = max(0, (floor(lc) as! i64) + 1 - x0);
                let ix1 = min(w, (floor(rc) as! i64) - x0);
                if ix0 < ix1 {
                    for x in 0..ix0 {
                        let c = shape_cov(s, (x as f64) + 0.5 + fx, py) * fade;
                        if c < 1.0 { dla[row + x] = ((dla[row + x] as f64) * c + 0.5) as! u8; }
                    }
                    if fade < 1.0 {
                        for x in ix0..ix1 { dla[row + x] = flut[dla[row + x] as i64]; }
                    }
                    for x in ix1..w {
                        let c = shape_cov(s, (x as f64) + 0.5 + fx, py) * fade;
                        if c < 1.0 { dla[row + x] = ((dla[row + x] as f64) * c + 0.5) as! u8; }
                    }
                    continue;
                }
            }
            for x in w {
                let c = shape_cov(s, (x as f64) + 0.5 + fx, py) * fade;
                if c < 1.0 { dla[row + x] = ((dla[row + x] as f64) * c + 0.5) as! u8; }
            }
        }
    } else {
        for y in h {
            let py = (y as f64) + 0.5 + fy;
            let row = y * w;
            if py < s.y0 || py >= s.y1 {
                for x in w { dla[row + x] = 0; }
                continue;
            }
            for x in w {
                let px = (x as f64) + 0.5 + fx;
                if px < s.x0 || px >= s.x1 { dla[row + x] = 0; }
                else if fade < 1.0 { dla[row + x] = flut[dla[row + x] as i64]; }
            }
        }
    }
    if solid && (q.clip <= 0 || es.clips[q.clip].r < 0) && es.clip_base < 0 {
        let cq = es.clips[max(q.clip, 0)];
        var cx0 = max(0.0, min((cq.x0 - v.x) * v.s, v.w as f64) + 0.5) as! i64;
        var cy0 = max(0.0, min((cq.y0 - v.y) * v.s, v.h as f64) + 0.5) as! i64;
        var cx1 = min(v.w, max(0.0, min((cq.x1 - v.x) * v.s, v.w as f64) + 0.5) as! i64);
        var cy1 = min(v.h, max(0.0, min((cq.y1 - v.y) * v.s, v.h as f64) + 0.5) as! i64);
        if es.frame_partial {
            let clip = es.frame_clip;
            cx0 = max(cx0, clip.x); cx1 = min(cx1, clip.end);
            cy0 = max(cy0, clip.y); cy1 = min(cy1, clip.bottom);
        }
        let oy0 = max(cy0, y0); let oy1 = min(cy1, y0 + h);
        let ox0 = max(cx0, x0); let ox1 = min(cx1, x0 + w);
        let sfb_at = es.fb_at;
        let sla_at = es.la_at;
        let dfb_at = v.fb;
        let dpw = v.w;
        for y in oy0..oy1 {
            let srow = (y - y0) * w + (ox0 - x0);
            let drow = y * dpw + ox0;
            for dx in (ox1 - ox0) {
                let a8 = es.la[sla_at + srow + dx] as i64;
                if a8 == 0 { continue; }
                let sp = sfb_at + (srow + dx) * 3;
                let dp = dfb_at + (drow + dx) * 3;
                if a8 == 255 {
                    es.fb[dp] = es.fb[sp]; es.fb[dp + 1] = es.fb[sp + 1]; es.fb[dp + 2] = es.fb[sp + 2];
                } else {
                    let ia = 255 - a8;
                    let v0 = (es.fb[sp] as i64) * a8 + (es.fb[dp] as i64) * ia + 128;
                    let v1 = (es.fb[sp + 1] as i64) * a8 + (es.fb[dp + 1] as i64) * ia + 128;
                    let v2 = (es.fb[sp + 2] as i64) * a8 + (es.fb[dp + 2] as i64) * ia + 128;
                    es.fb[dp] = ((v0 + (v0 >> 8)) >> 8) as! u8;
                    es.fb[dp + 1] = ((v1 + (v1 >> 8)) >> 8) as! u8;
                    es.fb[dp + 2] = ((v2 + (v2 >> 8)) >> 8) as! u8;
                }
            }
        }
        layer_restore(es, v);
        es.cm_on = false;
        return;
    }
    layer_close(es, v);
    set_clip(es, q.clip);
    if es.frame_partial && !es.in_layer {
        let clip = es.frame_clip;
        es.cx0 = max(es.cx0, clip.x); es.cx1 = min(es.cx1, clip.end);
        es.cy0 = max(es.cy0, clip.y); es.cy1 = min(es.cy1, clip.bottom);
    }
    layer_onto(es, x0, y0, w, h, 1.0, 0);
    es.cm_on = false;
}
