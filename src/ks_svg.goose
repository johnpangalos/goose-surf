// SVG: an <svg> element's shapes, or those of an SVG image. Points go through
// es.pm, from the units an element's attributes are in to device pixels.
import ks_draw;
import ks_motion;
import ks_svgtext;

// What fills a shape: k 0 nothing, 1 a colour, 2 a gradient, 3 a tiled pattern.
struct Paint { k: i64, c: i64 = 0, g: Grad = Grad { k: 0, rep: false, x: 0.0, y: 0.0, dx: 1.0, dy: 1.0 }, flip: bool = false, pattern: i64 = -1, tile_w: i64 = 0, tile_h: i64 = 0 }

fn svg_is(es: Es&, n: i64, name: const u8[:]) -> bool { return str_eq_ascii(es, es.nodes[n].name, name); }
// An attribute that is a length, or `other`.
fn svg_len(es: Es&, n: i64, name: const u8[:], base: f64, other: f64) -> f64 {
    let st = es.nodes[n].style;
    if st >= 0 {
        let t = svg_geometry(es, n);
        var i: i64 = 0;
        while i < t.len {
            let e = css_word_end(t, i);
            if t[i..e] == name {
                let id = dict_or(es.css_ids, atom(es, name), -1);
                if s_auto(es, st, id) { return other; }
                // Geometry is in SVG user units. A fraction of a unit
                // can span many device pixels in an objectBoundingBox.
                return s_len_raw(es, st, id, base);
            }
            i = e + 1;
        }
    }
    let a = attr_get(es, n, atom(es, name));
    if a < 0 { return other; }
    let s = es.strs[a];
    let mark = es.vt.len;
    css_tokens(es, s.start, s.start + s.len);
    var r = other;
    if es.vt.len > mark {
        let t = es.vt[mark];
        var fs = 16.0;
        if es.nodes[n].style >= 0 { fs = fs_for(es, es.nodes[n].style); }
        if t.t == VT_NUM || t.t == VT_DIM || t.t == VT_FUNC { r = css_calc_tok(es, t, fs, base); }
    }
    es.vt.resize(mark);
    return r;
}
// The DOM sampler resolves units against the same viewport as animVal.
fn svg_sampled_list(es: const Es&, n: i64, slot: i64) -> i64 {
    let lists = es.svg_motion.get(n);
    if lists {
        let value = el_get(es, lists, slot);
        if value.k == VK_OBJ && es.objs[value.r].cls == OC_ARRAY { return value.r; }
    }
    return -1;
}
// The numbers of a list, at most four. How many?
fn svg_four(es: Es&, n: i64, name: const u8[:], v: f64[:]) -> i64 {
    if es.svg_motion.count > 0 && name == "viewBox" {
        let list = svg_sampled_list(es, n, 9);
        if list >= 0 && es.objs[list].el_len == 4 {
            for i in 4 { v[i] = el_get(es, list, i).n; }
            return 4;
        }
    }
    let a = attr_get(es, n, atom(es, name));
    if a < 0 { return 0; }
    let s = es.strs[a];
    let mark = es.vt.len;
    css_tokens(es, s.start, s.start + s.len);
    var k: i64 = 0;
    for i in mark..es.vt.len { let t = es.vt[i]; if t.t == VT_NUM && k < 4 { v[k] = t.a; k += 1; } }
    es.vt.resize(mark);
    return k;
}
// The width and height an SVG has of its own, and their ratio; 0 for none.
fn svg_size(es: Es&, n: i64) -> f64, f64, f64 {
    let w, h, r = svg_dimensions(es, n);
    return max(0.0, w), max(0.0, h), r;
}
// A standalone SVG has its own initial font and no outer viewport.
// A missing dimension and a percentage are not intrinsic lengths, but
// an explicit zero is. Presentation attributes also allow unitless px.
fn svg_image_value(es: Es&, a: i64, fs: f64, font: bool) -> f64 {
    if a < 0 { return -1.0; }
    let s = es.strs[a];
    let mark = es.vt.len;
    css_tokens(es, s.start, s.start + s.len);
    var result = -1.0;
    if es.vt.len == mark + 1 {
        let t = es.vt[mark];
        let u = t.s;
        let v = t.a;
        if t.t == VT_NUM { if v >= 0.0 { result = v; } }
        else if t.t == VT_DIM {
            if v < 0.0 { es.vt.resize(mark); return -1.0; }
            let scale = v;
            if u == U_PCT && font { result = scale * fs / 100.0; }
            else if u == U_PCT && v == 0.0 { result = 0.0; }
            else if u == U_EM || u == U_REM || u == U_IC || u == U_RIC { result = scale * fs; }
            else if u == U_CH || u == U_RCH || u == U_EX || u == U_REX || u == U_CAP || u == U_RCAP || u == U_LH || u == U_RLH {
                // Initial serif face, independent of the embedding page.
                let f: i64 = 4;
                face_load(es, f);
                let face = es.faces[f];
                if u == U_CH || u == U_RCH { result = scale * fs * char_adv(es, f, '0'); }
                else if u == U_EX || u == U_REX { result = scale * fs * face.xh / face.upem; }
                else if u == U_CAP || u == U_RCAP { result = scale * fs * face.cap / face.upem; }
                else { result = scale * (face_asc(es, f, fs) + face_desc(es, f, fs) + face_gap(es, f, fs)); }
            }
            else if u >= U_VW && u <= U_VMAX || u == U_VI || u == U_VB || u >= U_CQW && u <= U_CQMAX { result = 0.0; }
            else if u == U_PX || u >= U_PT && u <= U_Q { result = css_abs_px(es, scale, u, fs); }
        }
        else if t.t == VT_FUNC && css_is_math(es, t.s) {
            result = max(0.0, css_calc_tok(es, t, fs, if font { fs } else { 1.0 }));
        }
    }
    es.vt.resize(mark);
    if result != result { return -1.0; }
    return min(result, 33554431.0);
}
fn svg_image_dimensions(es: Es&, n: i64, width: i64, height: i64, font: i64) -> f64, f64, f64 {
    let zoom = es.cx_zoom;
    es.cx_zoom = 1.0;
    let fs = svg_image_value(es, if font >= 0 && es.strs[font].len > 0 { font } else { attr_get(es, n, atom(es, "font-size")) }, 16.0, true);
    let size = if fs >= 0.0 { fs } else { 16.0 };
    let w = svg_image_value(es, if width >= 0 && es.strs[width].len > 0 { width } else { attr_get(es, n, A_WIDTH) }, size, false);
    let h = svg_image_value(es, if height >= 0 && es.strs[height].len > 0 { height } else { attr_get(es, n, A_HEIGHT) }, size, false);
    es.cx_zoom = zoom;
    let r = if w > 0.0 && h > 0.0 { w / h } else { svg_ratio(es, n) };
    return w, h, r;
}
fn svg_dimensions(es: Es&, n: i64) -> f64, f64, f64 {
    return svg_image_dimensions(es, n, -1, -1, -1);
}
// A ratio representable in integer layout units needs no conversion.
// Otherwise approximate it with a short continued fraction, so repeated
// transfers between the two axes do not drift at subpixel boundaries.
fn svg_layout_ratio(w: f64, h: f64, r: f64) -> f64 {
    if r <= 0.0 || r >= 1.0e6 || w <= 0.0 || h <= 0.0 { return r; }
    if floor(w * 64.0) == w * 64.0 && floor(h * 64.0) == h * 64.0 { return r; }
    var a = 0.0; var b = 1.0;
    var c = 1.0; var d = 0.0;
    var x = r;
    for _i in 24 {
        let n = floor(x);
        let top = a + n * c;
        let bottom = b + n * d;
        let value = top / bottom;
        if top > 0.0 && abs_f(value - r) < 0.000001 { return value; }
        if n == x { break; }
        x = 1.0 / (x - n);
        a = c; b = d; c = top; d = bottom;
    }
    return r;
}
fn svg_intrinsic_image(es: Es&, n: i64, width: i64, height: i64, font: i64, density: f64) -> ImageSize {
    let iw0, ih0, ratio = svg_image_dimensions(es, n, width, height, font);
    let r = if ratio > 0.0 && ratio < 1e100 { ratio } else { 0.0 };
    let d = if density > 0.0 { density } else { 1.0 };
    let iw = if iw0 >= 0.0 && d != 1.0 { iw0 / d } else { iw0 };
    let ih = if ih0 >= 0.0 && d != 1.0 { ih0 / d } else { ih0 };
    var w = iw;
    var h = ih;
    if r > 0.0 && w < 0.0 && h >= 0.0 { w = h * r; }
    if r > 0.0 && h < 0.0 && w >= 0.0 { h = w / r; }
    let flags = (if w >= 0.0 { 1 } else { 0 }) + (if h >= 0.0 { 2 } else { 0 });
    if w < 0.0 { w = if r > 0.0 { min(300.0, 150.0 * r) } else { 300.0 }; }
    if h < 0.0 { h = if r > 0.0 { min(150.0, 300.0 / r) } else { 150.0 }; }
    return ImageSize { w: min(w, 33554431.0), h: min(h, 33554431.0), ratio: svg_layout_ratio(iw, ih, r), flags: flags };
}
// es.pm then this, as an element's transform does.
fn pm_mul(es: Es&, a: f64, b: f64, c: f64, d: f64, e: f64, f: f64) {
    let m = es.pm;
    es.pm[0] = m[0] * a + m[2] * b;
    es.pm[1] = m[1] * a + m[3] * b;
    es.pm[2] = m[0] * c + m[2] * d;
    es.pm[3] = m[1] * c + m[3] * d;
    es.pm[4] = m[0] * e + m[2] * f + m[4];
    es.pm[5] = m[1] * e + m[3] * f + m[5];
}
// A transform list, of an attribute or a property.
fn pm_list(es: Es&, lo: i64, hi: i64, fs: f64, w: f64, h: f64) {
    let mark = es.vt.len;
    css_tokens(es, lo, hi);
    let end = es.vt.len;
    for i in mark..end {
        let t = es.vt[i];
        if t.t != VT_FUNC { continue; }
        var g: f64[6] = [0.0; 6];
        var k: i64 = 0;
        let turns = str_eq_ascii(es, t.s, "rotate") || str_eq_ascii(es, t.s, "rotatez") || has_word(es, t.s, "skew");
        let m = es.vt.len;
        css_tokens(es, t.lo, t.hi);
        for j in m..es.vt.len {
            let q = es.vt[j];
            if q.t == VT_CHAR || k >= 6 { continue; }
            if turns && (q.t == VT_DIM || (q.t == VT_NUM && k == 0)) { g[k] = tm_angle(es, q); }
            else if k == 0 { g[k] = css_calc_tok(es, q, fs, w); }
            else { g[k] = css_calc_tok(es, q, fs, h); }
            k += 1;
        }
        es.vt.resize(m);
        if k == 0 { continue; }
        if str_eq_ascii(es, t.s, "translate") { pm_mul(es, 1.0, 0.0, 0.0, 1.0, g[0], g[1]); }
        else if str_eq_ascii(es, t.s, "translatex") { pm_mul(es, 1.0, 0.0, 0.0, 1.0, g[0], 0.0); }
        else if str_eq_ascii(es, t.s, "translatey") { pm_mul(es, 1.0, 0.0, 0.0, 1.0, 0.0, g[0]); }
        else if str_eq_ascii(es, t.s, "scale") { var y = g[1]; if k == 1 { y = g[0]; } pm_mul(es, g[0], 0.0, 0.0, y, 0.0, 0.0); }
        else if str_eq_ascii(es, t.s, "scalex") { pm_mul(es, g[0], 0.0, 0.0, 1.0, 0.0, 0.0); }
        else if str_eq_ascii(es, t.s, "scaley") { pm_mul(es, 1.0, 0.0, 0.0, g[0], 0.0, 0.0); }
        else if turns && has_word(es, t.s, "rotate") {
            let c = m_cos(g[0]); let s = m_sin(g[0]);
            if k >= 3 { pm_mul(es, 1.0, 0.0, 0.0, 1.0, g[1], g[2]); }
            pm_mul(es, c, s, 0.0 - s, c, 0.0, 0.0);
            if k >= 3 { pm_mul(es, 1.0, 0.0, 0.0, 1.0, 0.0 - g[1], 0.0 - g[2]); }
        }
        else if str_eq_ascii(es, t.s, "skewx") { pm_mul(es, 1.0, 0.0, m_tan(g[0]), 1.0, 0.0, 0.0); }
        else if str_eq_ascii(es, t.s, "skewy") { pm_mul(es, 1.0, m_tan(g[0]), 0.0, 1.0, 0.0, 0.0); }
        else if str_eq_ascii(es, t.s, "matrix") { pm_mul(es, g[0], g[1], g[2], g[3], g[4], g[5]); }
    }
    es.vt.resize(mark);
}
// What an element's transform is relative to: the viewport, unless
// transform-box asks for the element's own box.
recursive fn svg_transform_box(es: Es&, n: i64, st: i64) -> Rect {
    let v = style_kept_value(es, st, atom(es, "transform-box"));
    if v.k == CV_STR {
        if str_eq_ascii(es, v.s, "fill-box") || str_eq_ascii(es, v.s, "content-box") { return svg_own_box(es, n, false); }
        if str_eq_ascii(es, v.s, "stroke-box") || str_eq_ascii(es, v.s, "border-box") { return svg_own_box(es, n, true); }
    }
    return Rect { x: 0.0, y: 0.0, w: es.svg_w, h: es.svg_h };
}
// The box of an element that its transform goes by. The boxes inside of it
// can depend on ones of their own, at every level, so each is worked out
// once for the outermost. An element inside its own box has none there.
recursive fn svg_own_box(es: Es&, n: i64, stroke: bool) -> Rect {
    let key = n * 2 + (if stroke { 1 } else { 0 });
    let hit = es.svg_boxes.get(key);
    if hit { let b: SvgBox = hit; if !b.done || b.w == es.svg_w && b.h == es.svg_h { return b.box; } }
    es.svg_boxes.insert(key, SvgBox {});
    es.svg_boxing += 1;
    let r = svg_bbox_with_stroke(es, n, 0, stroke);
    es.svg_boxing -= 1;
    if es.svg_boxing == 0 { es.svg_boxes.clear(); }
    else { es.svg_boxes.insert(key, SvgBox { box: r, w: es.svg_w, h: es.svg_h, done: true }); }
    return r;
}
recursive fn svg_transform(es: Es&, n: i64, st: i64) {
    // Motion is in parent space, outside the element's own transform.
    if es.svg_motion.count > 0 {
        let motion = svg_sampled_list(es, n, 6);
        if motion >= 0 {
            pm_mul(es, el_get(es, motion, 0).n, el_get(es, motion, 1).n, el_get(es, motion, 2).n,
                el_get(es, motion, 3).n, el_get(es, motion, 4).n, el_get(es, motion, 5).n);
        }
    }
    let parts = es.styles[st].parts;
    let v = sv(es, st, X_TRANSFORM);
    if !parts && v.k != CV_STR { return; }
    // about its origin, when that is somewhere else than usual
    let r = svg_transform_box(es, n, st);
    let o = sv(es, st, X_TRANSFORM_ORIGIN);
    var ox = r.x; var oy = r.y;
    let fs = s_fs(es, st);
    if o.k == CV_STR || o.k == CV_KW {
        let q = es.strs[o.s];
        let mark = es.vt.len;
        css_tokens(es, q.start, q.start + q.len);
        let x, y = place_at(es, mark, min(es.vt.len, mark + 2), fs, r.w, r.h);
        ox += x; oy += y;
        es.vt.resize(mark);
    }
    pm_mul(es, 1.0, 0.0, 0.0, 1.0, ox, oy);
    if parts {
        es.tm = [1.0, 0.0, 0.0, 1.0, 0.0, 0.0];
        transform_parts(es, st, r.w, r.h);
        pm_mul(es, es.tm[0], es.tm[1], es.tm[2], es.tm[3], es.tm[4], es.tm[5]);
        svg_css_motion(es, st, ox, oy, r);
    }
    if v.k == CV_STR {
        let s = es.strs[v.s];
        pm_list(es, s.start, s.start + s.len, fs, r.w, r.h);
    }
    pm_mul(es, 1.0, 0.0, 0.0, 1.0, 0.0 - ox, 0.0 - oy);
}
// The element of n's tree with the id that es.units[lo..hi] has after a '#'.
fn svg_ref(es: Es&, n: i64, lo0: i64, hi0: i64) -> i64 {
    var lo = lo0;
    var hi = hi0;
    while lo < hi && (is_css_space(es.units[lo] as i64) || es.units[lo] as i64 == '"' || es.units[lo] as i64 == '\'') { lo += 1; }
    while hi > lo && (is_css_space(es.units[hi - 1] as i64) || es.units[hi - 1] as i64 == '"' || es.units[hi - 1] as i64 == '\'') { hi -= 1; }
    if lo >= hi || es.units[lo] as i64 != '#' { return -1; }
    let id = atom_units(es, es.units[lo + 1..hi]);
    let aid = atom(es, "id");
    let root = node_root(es, n);
    var c = node_next(es, root, root);
    while c >= 0 {
        if es.nodes[c].kind == NK_ELEMENT {
            let v = attr_get(es, c, aid);
            if v >= 0 && str_eq(es, v, id) { return c; }
        }
        c = node_next(es, c, root);
    }
    return -1;
}
fn svg_view_el(es: Es&, root: i64, frag: i64) -> i64 {
    if root < 0 || frag < 0 || es.strs[frag].len == 0 { return -1; }
    let aid = atom(es, "id");
    let aview = atom(es, "view");
    var c = node_next(es, root, root);
    while c >= 0 {
        if es.nodes[c].kind == NK_ELEMENT && es.nodes[c].name == aview {
            let v = attr_get(es, c, aid);
            if v >= 0 && str_eq(es, v, frag) { return c; }
        }
        c = node_next(es, c, root);
    }
    return -1;
}
fn svg_href(es: Es&, n: i64) -> i64 {
    var a = attr_get(es, n, atom(es, "href"));
    if a < 0 { a = attr_get(es, n, atom(es, "xlink:href")); }
    if a < 0 { return -1; }
    let s = es.strs[a];
    return svg_ref(es, n, s.start, s.start + s.len);
}
// What a <use> shows, unless it is in that itself.
fn svg_used(es: Es&, n: i64) -> i64 {
    let t = svg_href(es, n);
    return if t < 0 || es.svg_using.contains(t) || node_contains(es, t, n) { -1 } else { t };
}

// ------------------------------------------------------------------ shapes
// Adds the outline of a shape element, in its own units.
fn svg_outline(es: Es&, n: i64, track_arcs: bool = false) {
    let w = es.svg_w; let h = es.svg_h;
    if svg_is(es, n, "path") {
        let st = es.nodes[n].style;
        if st >= 0 {
            let v = sv(es, st, X_D);
            if v.k == CV_STR {
                let s = es.strs[v.s];
                if v.a == 1.0 { path_data(es, s.start, s.start + s.len, track_arcs); return; }
                // path("...")
                var lo = s.start;
                var hi = s.start + s.len;
                while lo < hi && es.units[lo] as i64 != '"' && es.units[lo] as i64 != '\'' { lo += 1; }
                while hi > lo && es.units[hi - 1] as i64 != '"' && es.units[hi - 1] as i64 != '\'' { hi -= 1; }
                if lo + 1 < hi { path_data(es, lo + 1, hi - 1, track_arcs); return; }
            }
        }
        // An explicit CSS d:none suppresses the attribute.
        if st >= 0 { return; }
        let a = attr_get(es, n, atom(es, "d"));
        if a >= 0 { let s = es.strs[a]; path_data(es, s.start, s.start + s.len, track_arcs); }
    }
    else if svg_is(es, n, "rect") {
        let x = svg_len(es, n, "x", w, 0.0); let y = svg_len(es, n, "y", h, 0.0);
        let rw = svg_len(es, n, "width", w, 0.0); let rh = svg_len(es, n, "height", h, 0.0);
        if rw <= 0.0 || rh <= 0.0 { return; }
        var rx = svg_len(es, n, "rx", w, -1.0); var ry = svg_len(es, n, "ry", h, -1.0);
        if rx < 0.0 { rx = ry; }
        if ry < 0.0 { ry = rx; }
        rx = max(0.0, min(rx, rw / 2.0)); ry = max(0.0, min(ry, rh / 2.0));
        let s = Shape { x0: x, y0: y, x1: x + rw, y1: y + rh, tl: rx, tr: rx, br: rx, bl: rx, tlv: ry, trv: ry, brv: ry, blv: ry };
        path_shape(es, s);
    }
    else if svg_is(es, n, "circle") {
        let r = svg_len(es, n, "r", sqrt((w * w + h * h) / 2.0), 0.0);
        let cx = svg_len(es, n, "cx", w, 0.0); let cy = svg_len(es, n, "cy", h, 0.0);
        if r > 0.0 { path_ellipse(es, cx, cy, r, r); }
    }
    else if svg_is(es, n, "ellipse") {
        var rx = svg_len(es, n, "rx", w, -1.0); var ry = svg_len(es, n, "ry", h, -1.0);
        if rx < 0.0 { rx = ry; }
        if ry < 0.0 { ry = rx; }
        let cx = svg_len(es, n, "cx", w, 0.0); let cy = svg_len(es, n, "cy", h, 0.0);
        if rx > 0.0 && ry > 0.0 { path_ellipse(es, cx, cy, rx, ry); }
    }
    else if svg_is(es, n, "line") {
        let x1 = svg_len(es, n, "x1", w, 0.0); let y1 = svg_len(es, n, "y1", h, 0.0); let x2 = svg_len(es, n, "x2", w, 0.0); let y2 = svg_len(es, n, "y2", h, 0.0);
        path_move(es, x1, y1);
        path_line(es, x2, y2);
    }
    else if svg_is(es, n, "polyline") || svg_is(es, n, "polygon") {
        let list = if es.svg_motion.count > 0 { svg_sampled_list(es, n, 7) } else { -1 };
        if list >= 0 {
            let count = es.objs[list].el_len / 2;
            for i in count {
                let x = el_get(es, list, i*2).n;
                let y = el_get(es, list, i*2 + 1).n;
                if i == 0 { path_move(es, x, y); } else { path_line(es, x, y); }
            }
            if count > 0 && svg_is(es, n, "polygon") { path_close(es); }
            return;
        }
        let a = attr_get(es, n, atom(es, "points"));
        if a < 0 { return; }
        let s = es.strs[a];
        let mark = es.vt.len;
        css_tokens(es, s.start, s.start + s.len);
        var x = 0.0;
        var k: i64 = 0;
        for i in mark..es.vt.len {
            let t = es.vt[i];
            if t.t != VT_NUM { continue; }
            if k % 2 == 0 { x = t.a; } else if k == 1 { path_move(es, x, t.a); } else { path_line(es, x, t.a); }
            k += 1;
        }
        es.vt.resize(mark);
        if k > 1 && svg_is(es, n, "polygon") { path_close(es); }
    }
}
fn svg_is_shape(es: Es&, n: i64) -> bool {
    return svg_is(es, n, "path") || svg_is(es, n, "rect") || svg_is(es, n, "circle") || svg_is(es, n, "ellipse") || svg_is(es, n, "line") || svg_is(es, n, "polyline") || svg_is(es, n, "polygon");
}
// Where the path since `from` is.
fn path_bounds(es: Es&, from: i64) -> Rect {
    cv_flatten(es, from, es.cv_num.len - from, true);
    return segs_bounds(es);
}
fn segs_bounds(es: const Es&) -> Rect {
    if es.segs.len == 0 { return Rect { x: 0.0, y: 0.0, w: 0.0, h: 0.0 }; }
    var x0 = 1.0e9; var y0 = 1.0e9; var x1 = -1.0e9; var y1 = -1.0e9;
    var i: i64 = 0;
    while i < es.segs.len { x0 = min(x0, es.segs[i]); x1 = max(x1, es.segs[i]); y0 = min(y0, es.segs[i + 1]); y1 = max(y1, es.segs[i + 1]); i += 2; }
    return Rect { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
// A copy of commands from..to through es.pm, at the end of es.cv_num.
fn path_through(es: Es&, from: i64, to: i64) {
    var i = from;
    while i < to {
        let op = es.cv_num[i];
        let k = cv_args(op);
        es.cv_num.push(op);
        var j: i64 = 0;
        while j < k { let x = es.cv_num[i + 1 + j]; let y = es.cv_num[i + 2 + j]; path_pt(es, x, y); j += 2; }
        i += k + 1;
    }
}
// Fills what es.segs go around.
fn segs_fill(es: Es&, evenodd: bool, p: Paint, alpha: f64) {
    let r = segs_bounds(es);
    let x0 = max(es.cx0, floor(r.x) as! i64); let y0 = max(es.cy0, floor(r.y) as! i64);
    let w = min(es.cx1, ceil_f(r.x + r.w) as! i64) - x0; let h = min(es.cy1, ceil_f(r.y + r.h) as! i64) - y0;
    if w <= 0 || h <= 0 { return; }
    let at = es.cv_cov.len;
    cv_cover(es, x0 as f64, y0 as f64, w, h, evenodd, false);
    let q = es.pmi;
    for y in h { for x in w {
        let cov = es.cv_cov[at + y * w + x];
        if cov <= 0.0 { continue; }
        var c = p.c;
        if p.k == 2 || p.k == 3 {
            let px = ((x + x0) as f64) + 0.5; let py = ((y + y0) as f64) + 0.5;
            let u = q[0] * px + q[2] * py + q[4]; let v = q[1] * px + q[3] * py + q[5];
            if p.k == 2 { c = grad_spread(es, p, u, v); }
            else {
                let col = ((floor(u) as! i64) % p.tile_w + p.tile_w) % p.tile_w;
                let row = ((floor(v) as! i64) % p.tile_h + p.tile_h) % p.tile_h;
                let i = (row * p.tile_w + col) * 4;
                c = ((es.lay[i] as i64) << 24) | ((es.lay[i+1] as i64) << 16) | ((es.lay[i+2] as i64) << 8) | (es.lay[i+3] as i64);
            }
        }
        // Translating into a smaller layer can put an exact half-pixel
        // just below the alpha rounding boundary.
        let coverage = if abs_f(cov - 0.5) < 1.0e-12 { 0.5 } else { cov };
        blend(es, x + x0, y + y0, c, coverage * alpha * ((c & 255) as f64) / 255.0);
    } }
    es.cv_cov.resize(at);
}
fn grad_spread(es: const Es&, p: Paint, u: f64, v: f64) -> i64 {
    if !p.flip { return grad_at(es, p.g, u, v); }
    // there and back again
    var t = 0.0;
    if p.g.k == 0 { t = (u - p.g.x) * p.g.dx + (v - p.g.y) * p.g.dy; } else { let x = (u - p.g.x) / p.g.dx; let y = (v - p.g.y) / p.g.dy; t = sqrt(x * x + y * y); }
    t = abs_f(t - 2.0 * floor(t / 2.0 + 0.5));
    let g = Grad { k: 0, rep: false, x: 0.0, y: 0.0, dx: 1.0, dy: 0.0 };
    return grad_at(es, g, t, 0.0);
}
// An attribute of a paint server, following template references.
fn paint_server_transform(es: Es&, n: i64, name: i64, w: f64, h: f64) {
    var g = n;
    for i in 8 {
        if es.svg_motion.count > 0 {
            let samples = es.svg_motion.get(g);
            if samples {
                let t = el_get(es, samples, 8);
                if t.k == VK_STR {
                    let s = es.strs[t.r];
                    pm_list(es, s.start, s.start + s.len, 16.0, w, h);
                    return;
                }
            }
        }
        let st = es.nodes[g].style;
        // Presentation attributes participate in the cascade. CSS can
        // override the local transform, including resetting it to none.
        if st >= 0 && sv(es, st, X_TRANSFORM).k == CV_STR { svg_transform(es, g, st); return; }
        let a = attr_get(es, g, name);
        if a >= 0 {
            let value = svg_transform_value(es, a);
            if value >= 0 {
                if st < 0 { let s = es.strs[value]; pm_list(es, s.start, s.start + s.len, 16.0, w, h); }
                return;
            }
        }
        g = svg_href(es, g);
        if g < 0 { break; }
    }
}
fn grad_attr(es: Es&, n: i64, name: i64) -> i64 {
    var g = n;
    for i in 8 {
        let a = attr_get(es, g, name);
        if a >= 0 { return a; }
        g = svg_href(es, g);
        if g < 0 { return -1; }
        let _i = i;
    }
    return -1;
}
fn grad_len(es: Es&, n: i64, name: const u8[:], base: f64, other: f64) -> f64 {
    let a = grad_attr(es, n, atom(es, name));
    if a < 0 { return other * base; }
    let s = es.strs[a];
    let mark = es.vt.len;
    css_tokens(es, s.start, s.start + s.len);
    var r = other * base;
    if es.vt.len > mark { let t = es.vt[mark]; r = css_calc_tok(es, t, 16.0, base); }
    es.vt.resize(mark);
    return r;
}
// A gradient element as a paint, for a shape at `box` in its own units.
fn svg_gradient(es: Es&, n: i64, box: Rect) -> Paint {
    let radial = svg_is(es, n, "radialGradient");
    if !radial && !svg_is(es, n, "linearGradient") { return Paint { k: 0 }; }
    let ua = grad_attr(es, n, atom(es, "gradientUnits"));
    let user = ua >= 0 && str_eq_ascii(es, ua, "userSpaceOnUse");
    if !user && (box.w <= 0.0 || box.h <= 0.0) { return Paint { k: 0 }; }
    var w = 1.0; var h = 1.0; var d = 1.0;
    if user { w = es.svg_w; h = es.svg_h; d = sqrt((w * w + h * h) / 2.0); }
    var p = Paint { k: 2 };
    if radial {
        let r = grad_len(es, n, "r", d, 0.5);
        let cx = grad_len(es, n, "cx", w, 0.5); let cy = grad_len(es, n, "cy", h, 0.5);
        p.g = Grad { k: 1, rep: false, x: cx, y: cy, dx: max(r, 0.000001), dy: max(r, 0.000001) };
    } else {
        let x1 = grad_len(es, n, "x1", w, 0.0); let y1 = grad_len(es, n, "y1", h, 0.0); let x2 = grad_len(es, n, "x2", w, 1.0); let y2 = grad_len(es, n, "y2", h, 0.0);
        let l = (x2 - x1) * (x2 - x1) + (y2 - y1) * (y2 - y1);
        if l > 0.0 { p.g = Grad { k: 0, rep: false, x: x1, y: y1, dx: (x2 - x1) / l, dy: (y2 - y1) / l }; }
        else { p.g = Grad { k: 0, rep: false, x: x1, y: y1, dx: 0.0, dy: 0.0 }; }
    }
    let sp = grad_attr(es, n, atom(es, "spreadMethod"));
    if sp >= 0 && str_eq_ascii(es, sp, "repeat") { p.g.rep = true; }
    if sp >= 0 && str_eq_ascii(es, sp, "reflect") { p.flip = true; }
    // from device pixels to the gradient's units
    let was = es.pm;
    if !user { pm_mul(es, box.w, 0.0, 0.0, box.h, box.x, box.y); }
    paint_server_transform(es, n, atom(es, "gradientTransform"), 0.0, 0.0);
    let m = es.pm;
    es.pm = was;
    let det = m[0] * m[3] - m[1] * m[2];
    if det == 0.0 { return Paint { k: 0 }; }
    es.pmi = [m[3] / det, 0.0 - m[1] / det, 0.0 - m[2] / det, m[0] / det, (m[2] * m[5] - m[3] * m[4]) / det, (m[1] * m[4] - m[0] * m[5]) / det];
    // stops
    es.gstops.clear();
    var g = n;
    for i in 8 {
        var c = es.nodes[g].first;
        while c >= 0 {
            if es.nodes[c].kind == NK_ELEMENT && svg_is(es, c, "stop") {
                let st = es.nodes[c].style;
                let o = max(0.0, min(1.0, svg_len(es, c, "offset", 1.0, 0.0)));
                var col: i64 = 255;
                if st >= 0 { col = with_alpha(s_color(es, st, X_STOP_COLOR), s_num(es, st, X_STOP_OPACITY, 1.0)); }
                es.gstops.push(GStop { p: o, c: col });
            }
            c = es.nodes[c].next;
        }
        if es.gstops.len > 0 { break; }
        g = svg_href(es, g);
        if g < 0 { break; }
        let _i = i;
    }
    if es.gstops.len == 0 { return Paint { k: 0 }; }
    if es.gstops.len == 1 || (!radial && p.g.dx == 0.0 && p.g.dy == 0.0) { let l = es.gstops[es.gstops.len - 1]; return Paint { k: 1, c: l.c }; }
    grad_fix(es, false);
    return p;
}
fn with_alpha(c: i64, a: f64) -> i64 { return (c & 0xFFFFFF00) | clamp8(((c & 255) as f64) * max(0.0, min(1.0, a))); }
// What a fill or stroke property says.
fn svg_server(es: Es&, n: i64, st: i64, prop: i64, box: Rect) -> Paint {
    let v = sv(es, st, prop);
    if v.k == CV_KW {
        if v.s == W_NONE { return Paint { k: 0 }; }
        if v.s == W_CURRENTCOLOR { return Paint { k: 1, c: s_color_own(es, st) }; }
    }
    if v.k != CV_KW && v.k != CV_STR { return Paint { k: 0 }; }
    let s = es.strs[v.s];
    let mark = es.vt.len;
    css_tokens(es, s.start, s.start + s.len);
    var r = Paint { k: 0 };
    for i in mark..es.vt.len {
        let t = es.vt[i];
        if t.t == VT_FUNC && str_eq_ascii(es, t.s, "url") {
            let g = svg_ref(es, n, t.lo, t.hi);
            if g >= 0 && svg_is(es, g, "pattern") && svg_is_shape(es, n) {
                r.pattern = g;
                continue;
            }
            if g >= 0 { r = svg_gradient(es, g, box); break; }
            continue;
        }
        if t.t == VT_IDENT && t.s == W_NONE { break; }
        let c = stop_color(es, st, t);
        if c >= 0 { r.k = 1; r.c = c; break; }
    }
    es.vt.resize(mark);
    return r;
}
// A pattern paints its children once into a transparent tile. Sample the
// tile in the inverse pattern transform while filling the shape's coverage.
// Keep the pattern stack separate from href inheritance: a tile can itself
// contain a shape painted with another pattern.
fn pattern_contents(es: Es&, n: i64) -> i64 {
    var p = n;
    for i in 8 {
        if p < 0 || !svg_is(es, p, "pattern") { return -1; }
        let parent = es.nodes[p].parent;
        if parent >= 0 && svg_is_text(es, parent) { return -1; }
        var c = es.nodes[p].first;
        while c >= 0 {
            if es.nodes[c].kind == NK_ELEMENT && es.nodes[c].ns == 1 && svg_drawn(es, c) { return p; }
            c = es.nodes[c].next;
        }
        p = svg_href(es, p);
        let _i = i;
    }
    return -1;
}
recursive fn svg_pattern(es: Es&, p: Paint, box: Rect) -> Paint {
    let n = p.pattern;
    var fallback = p;
    fallback.pattern = -1;
    if es.svg_patterns.len >= 8 { return fallback; }
    for ancestor in es.svg_patterns { if ancestor == n { return fallback; } }
    let source = pattern_contents(es, n);
    if source < 0 { return fallback; }
    let units = grad_attr(es, n, atom(es, "patternUnits"));
    let user = units >= 0 && str_eq_ascii(es, units, "userSpaceOnUse");
    let sw = es.svg_w; let sh = es.svg_h;
    let bw = if user { sw } else { 1.0 };
    let bh = if user { sh } else { 1.0 };
    var x = grad_len(es, n, "x", bw, 0.0);
    var y = grad_len(es, n, "y", bh, 0.0);
    var tw = grad_len(es, n, "width", bw, 0.0);
    var th = grad_len(es, n, "height", bh, 0.0);
    if !user {
        x = box.x + x * box.w; y = box.y + y * box.h;
        tw *= box.w; th *= box.h;
    }
    if !(tw > 0.0 && th > 0.0) { return fallback; }
    let was = es.pm;
    paint_server_transform(es, n, atom(es, "patternTransform"), sw, sh);
    pm_mul(es, 1.0, 0.0, 0.0, 1.0, x, y);
    let m = es.pm;
    es.pm = was;
    let det = m[0] * m[3] - m[1] * m[2];
    if !(abs_f(det) > 0.0) { return fallback; }
    // Rasterize near device scale but bound temporary pixels even for
    // gigantic object-relative widths or deeply nested paint servers.
    let limit = if es.svg_patterns.len == 0 { 2048.0 } else { 1024.0 };
    let w = min(limit, max(1.0, ceil_f(tw * sqrt(m[0]*m[0] + m[1]*m[1])))) as! i64;
    let h = min(limit, max(1.0, ceil_f(th * sqrt(m[2]*m[2] + m[3]*m[3])))) as! i64;
    if w <= 0 || h <= 0 { return fallback; }
    let sx = (w as f64) / tw; let sy = (h as f64) / th;
    let v = layer_open(es, 0, 0, w, h);
    es.pm = [sx, 0.0, 0.0, sy, 0.0, 0.0];
    let view = es.svg_view_node;
    es.svg_view_node = -1;
    var visible = true;
    var vb = n;
    for i in 8 {
        if vb < 0 || attr_get(es, vb, atom(es, "viewBox")) >= 0 || svg_sampled_list(es, vb, 9) >= 0 { break; }
        vb = svg_href(es, vb);
        let _i = i;
    }
    if vb >= 0 { visible = svg_view_in(es, vb, tw, th); }
    else {
        let content = grad_attr(es, n, atom(es, "patternContentUnits"));
        if content >= 0 && str_eq_ascii(es, content, "objectBoundingBox") {
            pm_mul(es, box.w, 0.0, 0.0, box.h, 0.0, 0.0);
            es.svg_w = 1.0; es.svg_h = 1.0;
        }
    }
    if visible {
        let context = es.svg_context;
        es.svg_context = -1;
        es.svg_patterns.push(n);
        svg_kids(es, source, 0);
        es.svg_patterns.resize(es.svg_patterns.len - 1);
        es.svg_context = context;
    }
    layer_back(es, v);
    es.pm = was; es.svg_w = sw; es.svg_h = sh; es.svg_view_node = view;
    es.pmi = [sx*m[3]/det, -sy*m[1]/det, -sx*m[2]/det, sy*m[0]/det,
        sx*(m[2]*m[5]-m[3]*m[4])/det, sy*(m[1]*m[4]-m[0]*m[5])/det];
    return Paint { k: 3, tile_w: w, tile_h: h };
}
fn svg_context_paint(es: Es&, n: i64, st: i64, prop: i64, box: Rect) -> Paint, Rect {
    var bounds = box;
    var owner = st;
    var key = prop;
    // A marker can itself contain a marked path. Follow context paint
    // through each reference until we find the actual paint server.
    var context = es.svg_context;
    while context >= 0 {
        let value = sv(es, owner, key);
        if value.k != CV_KW && value.k != CV_STR { break; }
        let fill = str_eq_ascii(es, value.s, "context-fill");
        if !fill && !str_eq_ascii(es, value.s, "context-stroke") { break; }
        let frame = es.svg_contexts[context];
        owner = es.nodes[frame.owner].style;
        key = if fill { X_FILL } else { X_STROKE };
        let server = sv(es, owner, key);
        if (server.k == CV_KW || server.k == CV_STR) && server.s == W_CURRENTCOLOR {
            return Paint { k: 1, c: s_color_own(es, st) }, bounds;
        }
        bounds = if svg_is(es, frame.owner, "use") { svg_bbox(es, frame.resource, 0) } else { frame.bounds };
        es.pm = frame.matrix;
        context = frame.parent;
    }
    return svg_server(es, n, owner, key, bounds), bounds;
}
fn svg_paint_of(es: Es&, n: i64, st: i64, prop: i64, box: Rect) -> Paint {
    let matrix = es.pm;
    let p, _bounds = svg_context_paint(es, n, st, prop, box);
    es.pm = matrix;
    return p;
}
recursive fn svg_shape_paint(es: Es&, n: i64, st: i64, prop: i64, box: Rect) -> Paint {
    let matrix = es.pm;
    let p, bounds = svg_context_paint(es, n, st, prop, box);
    let paint = if p.pattern >= 0 { svg_pattern(es, p, bounds) } else { p };
    es.pm = matrix;
    return paint;
}
// Resolve each paint immediately before drawing. The two paint servers
// may need different tiles, gradient stops or inverse matrices.
recursive fn svg_shape(es: Es&, n: i64, st: i64, depth: i64) {
    let v = s_kw(es, st, X_VISIBILITY);
    if v == W_HIDDEN || v == W_COLLAPSE { return; }
    let m = es.pm;
    let from = es.cv_num.len;
    es.pm = [1.0, 0.0, 0.0, 1.0, 0.0, 0.0];
    let joins = es.svg_arc_joins.len;
    svg_outline(es, n, true);
    es.pm = m;
    let end = es.cv_num.len;
    if end == from { return; }
    let box = path_bounds(es, from);
    let order = svg_paint_order(es, st);
    for pass in order {
        if pass == 0 {
            let fill = svg_shape_paint(es, n, st, X_FILL, box);
            if fill.k > 0 && !svg_is(es, n, "line") {
                path_through(es, from, end);
                cv_flatten(es, end, es.cv_num.len - end, true);
                es.cv_num.resize(end);
                segs_fill(es, s_says(es, st, X_FILL_RULE, "evenodd") || s_kw(es, st, X_FILL_RULE) == atom(es, "evenodd"), fill, max(0.0, min(1.0, s_num(es, st, X_FILL_OPACITY, 1.0))));
            }
        } else if pass == 1 {
            let pen = svg_shape_paint(es, n, st, X_STROKE, box);
            if pen.k > 0 { svg_stroke(es, n, st, from, end, pen); }
        } else if svg_is(es, n, "line") || svg_is(es, n, "path") || svg_is(es, n, "polyline") || svg_is(es, n, "polygon") {
            svg_markers(es, n, st, from, end, box, depth, joins);
        }
    }
    es.svg_arc_joins.resize(joins);
    es.cv_num.resize(from);
}
fn svg_marker_ref(es: Es&, n: i64, st: i64, name: const u8[:]) -> i64 {
    let v, _which = kept_of(es, st, name, "marker", name, true);
    if v < 0 { return -1; }
    let marker = svg_url_text(es, n, v);
    if marker < 0 || !svg_is(es, marker, "marker") || es.nodes[marker].style < 0 { return -1; }
    for frame in es.svg_contexts { if frame.resource == marker { return -1; } }
    return marker;
}
fn svg_marker_angle(es: Es&, marker: i64, direction: f64, start: bool) -> f64 {
    let orient = attr_get(es, marker, atom(es, "orient"));
    if orient < 0 { return 0.0; }
    if str_eq_ascii(es, orient, "auto") { return direction; }
    if str_eq_ascii(es, orient, "auto-start-reverse") {
        return if start { direction + 3.141592653589793 } else { direction };
    }
    let s = es.strs[orient];
    let mark = es.vt.len;
    css_tokens(es, s.start, s.start + s.len);
    let angle = if es.vt.len == mark + 1 { tm_angle(es, es.vt[mark]) } else { 0.0 };
    es.vt.resize(mark);
    return angle;
}
// The reference point is in marker content coordinates, after viewBox
// fitting. Place that point on the vertex in the host's coordinate space.
recursive fn svg_marker(es: Es&, n: i64, marker: i64, box: Rect, depth: i64, x: f64, y: f64, direction: f64, start: bool) {
    let w = svg_len(es, marker, "markerWidth", es.svg_w, 3.0);
    let h = svg_len(es, marker, "markerHeight", es.svg_h, 3.0);
    if w <= 0.0 || h <= 0.0 { return; }
    let units = attr_get(es, marker, atom(es, "markerUnits"));
    var scale = 1.0;
    if units < 0 || !str_eq_ascii(es, units, "userSpaceOnUse") {
        let st = es.nodes[n].style;
        scale = svg_value(es, st, X_STROKE_WIDTH, 1.0);
        let effect, _which = kept_of(es, st, "vector-effect", "vector-effect", "vector-effect", false);
        if effect >= 0 && str_eq_ascii(es, effect, "non-scaling-stroke") {
            let k = sqrt(abs_f(es.pm[0]*es.pm[3] - es.pm[1]*es.pm[2]));
            if k > 0.0 { scale *= es.p_s * es.svg_image_zoom / k; }
        }
        if scale <= 0.0 { return; }
    }
    let theta = svg_marker_angle(es, marker, direction, start);
    let cosine, sine = turn_pair(theta * 180.0 / D_PI);
    let c = cosine * scale; let s = sine * scale;
    let m = es.pm; let view = es.svg_view_node;
    let sw = es.svg_w; let sh = es.svg_h;
    es.svg_view_node = -1;
    es.pm = [1.0, 0.0, 0.0, 1.0, 0.0, 0.0];
    if svg_view_in(es, marker, w, h) {
        let fit = es.pm;
        let rx = svg_len(es, marker, "refX", es.svg_w, 0.0);
        let ry = svg_len(es, marker, "refY", es.svg_h, 0.0);
        es.pm = m;
        pm_mul(es, c, s, -s, c, x, y);
        pm_mul(es, 1.0, 0.0, 0.0, 1.0, -fit[0]*rx - fit[4], -fit[3]*ry - fit[5]);
        let parent = es.svg_context;
        es.svg_context = es.svg_contexts.len;
        es.svg_contexts.push(SvgContext { parent: parent, owner: n, resource: marker, matrix: m, bounds: box });
        svg_marker_content(es, marker, depth, w, h, fit);
        es.svg_contexts.resize(es.svg_context); es.svg_context = parent;
    }
    es.pm = m; es.svg_w = sw; es.svg_h = sh; es.svg_view_node = view;
}
// Avoid applying fractional coverage twice when the marker's only
// shape already lies inside the viewport. The control hull bounds
// the whole curve, including its extrema between vertices.
fn svg_marker_inside(es: Es&, marker: i64, w: f64, h: f64, fit: f64[6]) -> bool {
    let n = next_el(es, es.nodes[marker].first);
    if n < 0 || !svg_is_shape(es, n) || next_el(es, es.nodes[n].next) >= 0 { return false; }
    let st = es.nodes[n].style;
    if st < 0 || s_kw(es, st, X_STROKE) != W_NONE || s_kw(es, st, X_FILTER) != W_NONE ||
        sv(es, st, X_TRANSFORM).k == CV_STR || es.styles[st].parts || es.svg_motion.contains(n) { return false; }
    if svg_marker_ref(es, n, st, "marker-start") >= 0 || svg_marker_ref(es, n, st, "marker-mid") >= 0 ||
        svg_marker_ref(es, n, st, "marker-end") >= 0 { return false; }
    let m = es.pm;
    let from = es.cv_num.len;
    es.pm = fit;
    svg_outline(es, n);
    es.pm = m;
    var inside = true;
    var i = from;
    while i < es.cv_num.len && inside {
        let end = i + 1 + cv_args(es.cv_num[i]);
        i += 1;
        while i < end {
            let x = es.cv_num[i]; let y = es.cv_num[i + 1];
            if x < 0.0 || x > w || y < 0.0 || y > h { inside = false; break; }
            i += 2;
        }
    }
    es.cv_num.resize(from);
    return inside;
}
// A rotated or fractional marker viewport needs the same antialiased
// coverage as a clipPath. Only allocate the intersecting device pixels.
recursive fn svg_marker_content(es: Es&, marker: i64, depth: i64, w: f64, h: f64, fit: f64[6]) {
    let m = es.pm;
    let overflow = s_kw(es, es.nodes[marker].style, X_OVERFLOW_X);
    let clip = overflow != W_VISIBLE && overflow != W_AUTO;
    let exact = m[1] == 0.0 && m[2] == 0.0 && m[4] == floor(m[4]) && m[5] == floor(m[5]) &&
        m[0]*w == floor(m[0]*w) && m[3]*h == floor(m[3]*h);
    if !clip || exact || svg_marker_inside(es, marker, w, h, fit) {
        let x0 = es.cx0; let y0 = es.cy0; let x1 = es.cx1; let y1 = es.cy1;
        if clip { svg_clip_to(es, 0.0, 0.0, w, h); }
        pm_mul(es, fit[0], fit[1], fit[2], fit[3], fit[4], fit[5]);
        svg_kids(es, marker, depth + 1);
        es.cx0 = x0; es.cy0 = y0; es.cx1 = x1; es.cy1 = y1;
        return;
    }
    let from = es.cv_num.len;
    path_rect(es, 0.0, 0.0, w, h);
    let b = path_bounds(es, from);
    es.cv_num.resize(from);
    // Keep an extra pixel for the antialiasing kernel at the edges.
    let x = max(es.cx0, (floor(b.x) as! i64) - 1); let y = max(es.cy0, (floor(b.y) as! i64) - 1);
    let width = min(es.cx1, (ceil_f(b.x + b.w) as! i64) + 1) - x;
    let height = min(es.cy1, (ceil_f(b.y + b.h) as! i64) + 1) - y;
    if width <= 0 || height <= 0 { return; }
    let view = layer_open(es, x, y, width, height);
    es.pm[4] -= x as f64; es.pm[5] -= y as f64;
    let base = es.cv_cov.len;
    path_rect(es, 0.0, 0.0, w, h);
    clip_samples(es, from, false, ClipTarget { w: width, h: height });
    pm_mul(es, fit[0], fit[1], fit[2], fit[3], fit[4], fit[5]);
    for i in es.svg_contexts.len {
        es.svg_contexts[i].matrix[4] -= x as f64; es.svg_contexts[i].matrix[5] -= y as f64;
    }
    svg_kids(es, marker, depth + 1);
    for i in es.svg_contexts.len {
        es.svg_contexts[i].matrix[4] += x as f64; es.svg_contexts[i].matrix[5] += y as f64;
    }
    cover_layer(es, base, width * height);
    layer_back(es, view);
    layer_onto(es, x, y, width, height, 1.0, 0);
}
// Iterate command vertices, not the extra points from curve flattening.
// Use the first distinct control point at each end for the tangent.
recursive fn svg_markers(es: Es&, n: i64, st: i64, from: i64, end: i64, box: Rect, depth: i64, joins: i64) {
    if depth >= 40 || from + 3 > end || es.cv_num[from] != 0.0 { return; }
    let first = svg_marker_ref(es, n, st, "marker-start");
    let mid = svg_marker_ref(es, n, st, "marker-mid");
    let last = svg_marker_ref(es, n, st, "marker-end");
    if first < 0 && mid < 0 && last < 0 { return; }
    var x = es.cv_num[from + 1]; var y = es.cv_num[from + 2];
    var sx = x; var sy = y;
    var incoming = 0.0;
    var arc = joins;
    var opening = true;
    var first_angle = 0.0;
    var i = from + 3;
    while i < end {
        let op = es.cv_num[i];
        let next = i + cv_args(op) + 1;
        let ex = if op == 4.0 { sx } else { es.cv_num[next - 2] };
        let ey = if op == 4.0 { sy } else { es.cv_num[next - 1] };
        var ax = ex - x; var ay = ey - y;
        var bx = ax; var by = ay;
        var j = i + 1;
        while j < next - 2 {
            let px = es.cv_num[j]; let py = es.cv_num[j + 1];
            if px != ex || py != ey { bx = ex - px; by = ey - py; }
            j += 2;
        }
        while j > i + 1 {
            j -= 2;
            let px = es.cv_num[j]; let py = es.cv_num[j + 1];
            if px != x || py != y { ax = px - x; ay = py - y; }
        }
        let start = i == from + 3;
        let marker = if start { first } else { mid };
        let outgoing = if op == 4.0 && ax == 0.0 && ay == 0.0 { incoming } else { m_atan2(ay, ax) };
        if opening {
            first_angle = outgoing;
            // Closing a subpath joins its last edge to its first.
            var k = i;
            var px = x; var py = y;
            while k < end && es.cv_num[k] != 0.0 {
                if es.cv_num[k] == 4.0 {
                    if px != x || py != y { first_angle = svg_bisect(m_atan2(y - py, x - px), outgoing); }
                    break;
                }
                k += cv_args(es.cv_num[k]) + 1;
                px = es.cv_num[k - 2]; py = es.cv_num[k - 1];
            }
        }
        if arc < es.svg_arc_joins.len && es.svg_arc_joins[arc] == i { arc += 1; }
        else if marker >= 0 {
            let angle = if opening { first_angle } else if op == 0.0 { incoming } else { svg_bisect(incoming, outgoing) };
            svg_marker(es, n, marker, box, depth, x, y, angle, start);
        }
        incoming = if op == 4.0 { first_angle } else { m_atan2(by, bx) };
        opening = op == 0.0;
        x = ex; y = ey;
        if op == 0.0 { sx = x; sy = y; }
        i = next;
    }
    if last >= 0 { svg_marker(es, n, last, box, depth, x, y, incoming, false); }
}
fn svg_bisect(a: f64, b: f64) -> f64 {
    let mid = (a + b) * 0.5;
    if abs_f(a - b) == D_PI { return b + D_PI * 0.5; }
    return if abs_f(a - b) > D_PI { mid + D_PI } else { mid };
}
// Keep the normal order of any operations omitted from paint-order.
fn svg_paint_order(es: Es&, st: i64) -> i64[3] {
    var order: i64[3] = [0, 1, 2];
    let v, _w = kept_of(es, st, "paint-order", "paint-order", "paint-order", true);
    if v < 0 { return order; }
    let s = es.strs[v];
    var i = s.start; var count = 0;
    while i < s.start + s.len && count < 2 {
        let c = es.units[i] as i64;
        if is_css_space(c) { i += 1; continue; }
        let first = c | 32;
        let pass = if first == 'f' { 0 } else if first == 's' { 1 } else if first == 'm' { 2 } else { -1 };
        if pass < 0 { break; }
        var k = count;
        while k < 3 && order[k] != pass { k += 1; }
        if k >= 3 { break; }
        while k > count { order[k] = order[k - 1]; k -= 1; }
        order[count] = pass;
        count += 1;
        while i < s.start + s.len && !is_css_space(es.units[i] as i64) { i += 1; }
    }
    return order;
}
fn svg_strokes_first(es: Es&, st: i64) -> bool {
    let order = svg_paint_order(es, st);
    return order[0] == 1 || order[2] == 0;
}
// Draws the line of element n, along the path from..end of es.cv_num.
fn svg_stroke(es: Es&, n: i64, st: i64, from: i64, end: i64, pen: Paint) {
    let q = es.cv_num.len;
    if svg_pen(es, st) {
        // The outline and paint server follow the full transform. Only
        // the pen remains in the outer viewport's CSS pixel coordinates.
        let effect, _which = kept_of(es, st, "vector-effect", "vector-effect", "vector-effect", false);
        if effect >= 0 && str_eq_ascii(es, effect, "non-scaling-stroke") {
            let scale = es.p_s * es.svg_image_zoom;
            es.cv_num[q+4] = scale; es.cv_num[q+5] = 0.0;
            es.cv_num[q+6] = 0.0; es.cv_num[q+7] = scale;
        }
        let dn = es.cv_num.len - q - 10;
        let o = es.cv_num.len;
        if dn > 0 {
            // dashes are in the units its length is said in
            let said = svg_len(es, n, "pathLength", 0.0, 0.0);
            if said > 0.0 {
                cv_flatten(es, from, end - from, false);
                let k = segs_length(es) / said;
                for i in dn { es.cv_num[q + 10 + i] *= k; }
            }
        }
        path_through(es, from, end);
        cv_flatten(es, o, es.cv_num.len - o, false);
        es.cv_num.resize(o);
        es.cv_out.clear();
        cv_stroke_path(es, q, -1, q + 10, dn);
        es.cv_num.append(es.cv_out[..]);
        cv_flatten(es, o, es.cv_num.len - o, true);
        segs_fill(es, false, pen, max(0.0, min(1.0, s_num(es, st, X_STROKE_OPACITY, 1.0))));
    }
    es.cv_num.resize(q);
}
// A style's pen, with es.pm, and its dashes, at the end of es.cv_num. Does it
// draw anything?
fn svg_pen(es: Es&, st: i64) -> bool {
    let w = svg_value(es, st, X_STROKE_WIDTH, 1.0);
    if w <= 0.0 { return false; }
    es.cv_num.push(w);
    let cap = s_kw(es, st, X_STROKE_LINECAP);
    var k = 0.0;
    if cap == atom(es, "round") { k = 1.0; } else if cap == atom(es, "square") { k = 2.0; }
    es.cv_num.push(k);
    let join = s_kw(es, st, X_STROKE_LINEJOIN);
    k = 0.0;
    if join == atom(es, "round") { k = 1.0; } else if join == atom(es, "bevel") { k = 2.0; }
    es.cv_num.push(k);
    es.cv_num.push(s_num(es, st, X_STROKE_MITERLIMIT, 4.0));
    for i in 6 { let x = es.pm[i]; es.cv_num.push(x); }
    if es.pm[0] * es.pm[3] - es.pm[1] * es.pm[2] == 0.0 { return false; }
    let v = sv(es, st, X_STROKE_DASHARRAY);
    if v.k != CV_STR { return true; }
    let from = es.cv_num.len;
    es.cv_num.push(svg_value(es, st, X_STROKE_DASHOFFSET, 0.0));
    let s = es.strs[v.s];
    let mark = es.vt.len;
    css_tokens(es, s.start, s.start + s.len);
    var sum = 0.0;
    var bad = false;
    for i in mark..es.vt.len {
        let t = es.vt[i];
        if t.t == VT_CHAR { continue; }
        let d = css_calc_tok(es, t, fs_for(es, st), sqrt((es.svg_w * es.svg_w + es.svg_h * es.svg_h) / 2.0));
        if d < 0.0 { bad = true; }
        sum += d;
        es.cv_num.push(d);
    }
    es.vt.resize(mark);
    if sum <= 0.0 || bad { es.cv_num.resize(from); return true; }
    let n = es.cv_num.len - from - 1;
    if n % 2 == 1 { for i in n { let d = es.cv_num[from + 1 + i]; es.cv_num.push(d); } }
    return true;
}
// A property that is a length, with or without a unit.
fn svg_value(es: Es&, st: i64, p: i64, other: f64) -> f64 {
    let v = sv(es, st, p);
    let base = sqrt((es.svg_w * es.svg_w + es.svg_h * es.svg_h) / 2.0);
    if v.k == CV_LEN || v.k == CV_CALC { return s_len(es, st, p, base); }
    if v.k == CV_NUM { return v.a; }
    if v.k != CV_STR { return other; }
    let s = es.strs[v.s];
    let mark = es.vt.len;
    css_tokens(es, s.start, s.start + s.len);
    var r = other;
    if es.vt.len > mark { let t = es.vt[mark]; r = css_calc_tok(es, t, fs_for(es, st), base); }
    es.vt.resize(mark);
    return r;
}

// ---------------------------------------------------------------- elements
recursive fn svg_kids(es: Es&, n: i64, depth: i64) {
    var c = es.nodes[n].first;
    while c >= 0 { svg_el(es, c, depth); c = es.nodes[c].next; }
}
recursive fn svg_el(es: Es&, n: i64, depth: i64) {
    if es.nodes[n].kind != NK_ELEMENT || es.nodes[n].ns != 1 || depth > 40 { return; }
    let st = es.nodes[n].style;
    if st < 0 || s_kw(es, st, X_DISPLAY) == W_NONE { return; }
    if !svg_drawn(es, n) { return; }
    let m = es.pm;
    svg_transform(es, n, st);
    let op = s_num(es, st, X_OPACITY, 1.0);
    let whole = op < 1.0 || s_kw(es, st, X_CLIP_PATH) != W_NONE || s_kw(es, st, X_MASK_IMAGE) != W_NONE ||
        s_kw(es, st, X_FILTER) != W_NONE || s_kw(es, st, X_MIX_BLEND_MODE) != W_NORMAL ||
        s_kw(es, st, X_ISOLATION) != W_AUTO || s_says(es, st, X_WILL_CHANGE, "opacity");
    if !whole { svg_body(es, n, st, depth); es.pm = m; return; }
    let x0 = es.cx0; let y0 = es.cy0; let w = es.cx1 - x0; let h = es.cy1 - y0;
    if op <= 0.0 || w <= 0 || h <= 0 { es.pm = m; return; }
    let v = layer_open(es, x0, y0, w, h);
    es.pm[4] -= x0 as f64;
    es.pm[5] -= y0 as f64;
    let mine = es.pm;
    svg_body(es, n, st, depth);
    es.pm = mine;
    es.cx0 = 0; es.cy0 = 0; es.cx1 = w; es.cy1 = h;
    let box = svg_bbox(es, n, depth);
    es.pm = mine;
    es.cx0 = 0; es.cy0 = 0; es.cx1 = w; es.cy1 = h;
    es.flt = Flt { n: n, kx: sqrt(mine[0] * mine[0] + mine[1] * mine[1]), ky: sqrt(mine[2] * mine[2] + mine[3] * mine[3]), tx: mine[4], ty: mine[5], bx: box.x, by: box.y, bw: box.w, bh: box.h, vw: es.svg_w, vh: es.svg_h };
    var flt_user = false;
    if box.w <= 0.0 && box.h <= 0.0 && (svg_is(es, n, "g") || svg_is(es, n, "svg") || svg_is(es, n, "a")) && s_kw(es, st, X_FILTER) != W_NONE {
        let fn_ = svg_url(es, n, st, X_FILTER);
        if fn_ >= 0 && svg_is(es, fn_, "filter") && fx_says(es, fn_, "filterUnits", "userSpaceOnUse") { flt_user = true; }
    }
    if flt_user || box.w > 0.0 && box.h > 0.0 || (box.w > 0.0 || box.h > 0.0) && (svg_is(es, n, "path") || svg_is(es, n, "line") || svg_is(es, n, "polyline") || svg_is(es, n, "polygon")) { filter_layer(es, st, X_FILTER, w, h); }
    es.pm = mine;
    svg_clip_layer(es, n, st, box, w, h);
    es.pm = mine;
    svg_mask_layer(es, n, st, box, w, h, depth);
    layer_close(es, v);
    es.cx0 = x0; es.cy0 = y0; es.cx1 = x0 + w; es.cy1 = y0 + h;
    layer_onto(es, x0, y0, w, h, op, blend_mode(es, s_kw(es, st, X_MIX_BLEND_MODE)));
    es.pm = m;
}
// Conditions govern graphics, including children of paint resources.
// The resource elements themselves are never directly rendered.
fn svg_conditions(es: Es&, n: i64) -> bool {
    let ext = attr_get(es, n, atom(es, "requiredExtensions"));
    if ext >= 0 && !str_eq_ascii(es, ext, "http://www.w3.org/1999/xhtml") && !str_eq_ascii(es, ext, "http://www.w3.org/1998/Math/MathML") { return false; }
    let lang = attr_get(es, n, atom(es, "systemLanguage"));
    if lang < 0 { return true; }
    let s = es.strs[lang];
    let end = s.start + s.len;
    // Keep this in sync with navigator.languages.
    let preferred = atom(es, "en-US");
    var i = s.start;
    while i < end {
        while i < end && is_css_space(es.units[i] as i64) { i += 1; }
        let start = i;
        while i < end && es.units[i] as i64 != ',' { i += 1; }
        var stop = i;
        while stop > start && is_css_space(es.units[stop - 1] as i64) { stop -= 1; }
        if stop > start && lang_matches(es, preferred, atom_units(es, es.units[start..stop])) { return true; }
        i += 1;
    }
    return false;
}
fn svg_switch_child(es: Es&, n: i64) -> i64 {
    var c = es.nodes[n].first;
    while c >= 0 {
        if es.nodes[c].kind == NK_ELEMENT && es.nodes[c].ns == 1 && svg_conditions(es, c) { return c; }
        c = es.nodes[c].next;
    }
    return -1;
}
fn svg_drawn(es: Es&, n: i64) -> bool {
    if !svg_conditions(es, n) { return false; }
    return svg_is(es, n, "g") || svg_is_shape(es, n) || svg_is(es, n, "use") || svg_is(es, n, "text") || svg_is(es, n, "svg") || svg_is(es, n, "a") || svg_is(es, n, "image") || svg_is(es, n, "foreignObject") || svg_is(es, n, "switch");
}
recursive fn svg_body(es: Es&, n: i64, st: i64, depth: i64) {
    if svg_is(es, n, "foreignObject") { svg_paint_foreign(es, n); return; }
    if svg_is_shape(es, n) { svg_shape(es, n, st, depth); return; }
    if svg_is(es, n, "use") {
        let t = svg_used(es, n);
        if t < 0 { return; }
        let x = svg_len(es, n, "x", es.svg_w, 0.0); let y = svg_len(es, n, "y", es.svg_h, 0.0);
        pm_mul(es, 1.0, 0.0, 0.0, 1.0, x, y);
        let viewport = svg_is(es, t, "symbol") || svg_is(es, t, "svg");
        if viewport && es.nodes[t].style < 0 { return; }
        let context = es.svg_context;
        es.svg_context = es.svg_contexts.len;
        es.svg_contexts.push(SvgContext { parent: context, owner: n, resource: t, matrix: es.pm, bounds: Rect { x: 0.0, y: 0.0, w: 0.0, h: 0.0 } });
        es.svg_using.insert(t, 1);
        svg_lend(es, t, st, depth);
        if viewport {
            let outer = es.pm;
            let w, h = svg_use_size(es, n, t);
            svg_view(es, t, w, h, depth + 1);
            es.pm = outer;
        } else { svg_el(es, t, depth + 1); }
        svg_return(es, t);
        es.svg_using.remove(t);
        es.svg_contexts.resize(es.svg_context); es.svg_context = context;
        return;
    }
    if svg_is(es, n, "svg") {
        let x = svg_len(es, n, "x", es.svg_w, 0.0); let y = svg_len(es, n, "y", es.svg_h, 0.0);
        let w = svg_len(es, n, "width", es.svg_w, es.svg_w); let h = svg_len(es, n, "height", es.svg_h, es.svg_h);
        pm_mul(es, 1.0, 0.0, 0.0, 1.0, x, y);
        svg_view(es, n, w, h, depth + 1);
        return;
    }
    if svg_is(es, n, "text") {
        svg_text(es, n);
        return;
    }
    if svg_is(es, n, "image") { svg_image(es, n, depth); return; }
    if svg_is(es, n, "switch") {
        let c = svg_switch_child(es, n);
        if c >= 0 { svg_el(es, c, depth + 1); }
        return;
    }
    svg_kids(es, n, depth + 1);
}
// The viewport <use> n gives the symbol or svg element t that it shows, with
// es.pm at the use's x and y: moves to where it starts and returns its size.
// The size the use says wins over the svg element's own; 100% if neither does.
fn svg_use_size(es: Es&, n: i64, t: i64) -> f64, f64 {
    var w = es.svg_w; var h = es.svg_h;
    if es.nodes[t].style >= 0 { svg_transform(es, t, es.nodes[t].style); }
    if svg_is(es, t, "svg") {
        pm_mul(es, 1.0, 0.0, 0.0, 1.0, svg_len(es, t, "x", es.svg_w, 0.0), svg_len(es, t, "y", es.svg_h, 0.0));
        w = svg_len(es, t, "width", es.svg_w, es.svg_w); h = svg_len(es, t, "height", es.svg_h, es.svg_h);
    }
    w = svg_len(es, n, "width", es.svg_w, w); h = svg_len(es, n, "height", es.svg_h, h);
    return w, h;
}
// What <use> shows is styled as if it were inside it.
recursive fn svg_borrow(es: Es&, n: i64, st: i64, depth: i64) {
    let old = es.nodes[n].style;
    es.svg_lent.push(n);
    es.svg_lent.push(old);
    if depth > 20 { return; }
    let moving = es.css_motion;
    es.css_motion = false;
    style_under(es, n, st);
    es.css_motion = moving;
    let mine = es.nodes[n].style;
    var c = es.nodes[n].first;
    while c >= 0 { if es.nodes[c].kind == NK_ELEMENT { svg_borrow(es, c, mine, depth); } c = es.nodes[c].next; }
}
fn svg_return(es: Es&, n: i64) {
    while es.svg_lent.len > 0 {
        let at = es.svg_lent.len - 2;
        let c = es.svg_lent[at];
        es.nodes[c].style = es.svg_lent[at + 1] as i32;
        es.svg_lent.resize(at);
        if c == n { return; }
    }
}
// A missing dimension can come from the image. An explicit zero
// suppresses painting even when the image has a natural size.
fn svg_image_used(es: Es&, n: i64, iw: f64, ih: f64, ratio: f64) -> f64, f64 {
    var w = svg_len(es, n, "width", es.svg_w, -1.0);
    var h = svg_len(es, n, "height", es.svg_h, -1.0);
    if w < 0.0 && h < 0.0 { w = iw; h = ih; }
    if w < 0.0 { w = if ratio > 0.0 && h > 0.0 { h * ratio } else if iw > 0.0 { iw } else { 300.0 }; }
    if h < 0.0 { h = if ratio > 0.0 { w / ratio } else if ih > 0.0 { ih } else { 150.0 }; }
    return w, h;
}
fn svg_oriented_image(es: Es&, n: i64, img: i64) -> i64 {
    let st = es.nodes[n].style;
    if st >= 0 && s_kw(es, st, X_IMAGE_ORIENTATION) == W_NONE { return raw_image(es, img); }
    return img;
}
fn svg_graphic_size(es: Es&, n: i64) -> f64, f64 {
    if svg_is(es, n, "image") {
        let shown = es.node_img.get(n);
        if shown {
            let img = svg_oriented_image(es, n, shown);
            let w = es.imgs[img].w as f64; let h = es.imgs[img].h as f64;
            if w > 0.0 && h > 0.0 { return svg_image_used(es, n, w, h, w / h); }
        }
        let root = es.node_svg.get(n);
        if root {
            let w, h, ratio = svg_dimensions(es, root);
            if w != 0.0 && h != 0.0 { return svg_image_used(es, n, w, h, ratio); }
        }
    }
    return svg_len(es, n, "width", es.svg_w, 0.0), svg_len(es, n, "height", es.svg_h, 0.0);
}
// Render embedded drawings in the parent's device space. Rasterizing first
// would scale non-scaling strokes along with the rest of the picture.
recursive fn svg_embedded(es: Es&, n: i64, root: i64, depth: i64) {
    let iw, ih, ratio = svg_dimensions(es, root);
    if iw == 0.0 || ih == 0.0 { return; }
    let w, h = svg_image_used(es, n, iw, ih, ratio);
    if w <= 0.0 || h <= 0.0 { return; }
    let x = svg_len(es, n, "x", es.svg_w, 0.0);
    let y = svg_len(es, n, "y", es.svg_h, 0.0);
    // Ordinarily the external root fits its own viewBox into this viewport.
    // With "none" stretch the intrinsic picture independently on each axis.
    var vw = w; var vh = h;
    let fit = attr_get(es, n, atom(es, "preserveAspectRatio"));
    if svg_ratio(es, root) <= 0.0 {
        if iw > 0.0 { vw = iw; }
        if ih > 0.0 { vh = ih; }
    } else if ratio > 0.0 && fit >= 0 && has_word(es, fit, "none") {
        vw = h * ratio;
    }
    let page_w = es.vw; let page_h = es.vh;
    es.vw = vw; es.vh = vh;
    svg_style(es, root);
    es.vw = page_w; es.vh = page_h;
    let m = es.pm; let context = es.svg_context;
    let x0 = es.cx0; let y0 = es.cy0; let x1 = es.cx1; let y1 = es.cy1;
    es.svg_context = -1;
    svg_clip_to(es, x, y, w, h);
    pm_mul(es, w / vw, 0.0, 0.0, h / vh, x, y);
    svg_view(es, root, vw, vh, depth + 1);
    es.cx0 = x0; es.cy0 = y0; es.cx1 = x1; es.cy1 = y1;
    es.pm = m; es.svg_context = context;
}
recursive fn svg_image(es: Es&, n: i64, depth: i64) {
    var drawing = -1;
    var img = -1;
    if (es.nodes[n].state & NS_DOM_IMAGE) != 0 {
        let shown = es.node_img.get(n);
        if shown { img = shown; }
        let root = es.node_svg.get(n);
        if root { drawing = root; }
    } else {
        // Drawings outside the DOM still resolve resources via the CSS cache.
        var a = attr_get(es, n, atom(es, "href"));
        if a < 0 { a = attr_get(es, n, atom(es, "xlink:href")); }
        if a < 0 { return; }
        let s = es.strs[a];
        let i = css_img(es, s.start, s.start + s.len);
        if es.cssi[i].how == 2 { img = es.cssi[i].img; drawing = es.cssi[i].node; }
    }
    if drawing >= 0 {
        for root in es.svg_images { if root == drawing { return; } }
        es.svg_images.push(drawing);
        let view = es.svg_view_node;
        let frag = es.node_svg_frag.get(n);
        es.svg_view_node = if frag { svg_view_el(es, drawing, frag) } else { -1 };
        svg_embedded(es, n, drawing, depth);
        es.svg_images.resize(es.svg_images.len - 1);
        es.svg_view_node = view;
        return;
    }
    if img < 0 { return; }
    img = svg_oriented_image(es, n, img);
    let m = es.imgs[img];
    let x = svg_len(es, n, "x", es.svg_w, 0.0); let y = svg_len(es, n, "y", es.svg_h, 0.0);
    let w, h = svg_image_used(es, n, m.w as f64, m.h as f64, (m.w as f64) / (m.h as f64));
    if w <= 0.0 || h <= 0.0 { return; }
    let sx, sy, ox, oy = svg_fit(es, n, m.w as f64, m.h as f64, w, h);
    let p = es.pm;
    pm_mul(es, sx, 0.0, 0.0, sy, x + ox, y + oy);
    let q = es.pm;
    let det = q[0] * q[3] - q[1] * q[2];
    es.pm = p;
    if det == 0.0 { return; }
    let from = es.cv_num.len;
    path_rect(es, x, y, w, h);
    cv_flatten(es, from, es.cv_num.len - from, true);
    es.cv_num.resize(from);
    let r = segs_bounds(es);
    let k = 1.0 / sqrt(abs_f(det));
    for py in max(es.cy0, floor(r.y) as! i64)..min(es.cy1, ceil_f(r.y + r.h) as! i64) {
        for px in max(es.cx0, floor(r.x) as! i64)..min(es.cx1, ceil_f(r.x + r.w) as! i64) {
            let dx = (px as f64) + 0.5 - q[4]; let dy = (py as f64) + 0.5 - q[5];
            let u = (q[3] * dx - q[2] * dy) / det; let v = (q[0] * dy - q[1] * dx) / det;
            if u < 0.0 || v < 0.0 || u >= m.w as f64 || v >= m.h as f64 { continue; }
            let col, al = img_at(es, m, u, v, k, k, false);
            blend(es, px, py, col, al);
        }
    }
}
// How preserveAspectRatio puts a w x h picture in bw x bh: scales and offsets.
fn svg_fit(es: Es&, n: i64, w: f64, h: f64, bw: f64, bh: f64) -> f64, f64, f64, f64 {
    var sx = bw / w; var sy = bh / h;
    var fx = 0.5; var fy = 0.5;
    var a = if es.svg_view_node >= 0 { attr_get(es, es.svg_view_node, atom(es, "preserveAspectRatio")) } else { -1 };
    if a < 0 { a = attr_get(es, n, atom(es, "preserveAspectRatio")); }
    var slice = false;
    if a >= 0 {
        if has_word(es, a, "none") { return sx, sy, 0.0, 0.0; }
        if has_word(es, a, "xMin") { fx = 0.0; } else if has_word(es, a, "xMax") { fx = 1.0; }
        if has_word(es, a, "YMin") { fy = 0.0; } else if has_word(es, a, "YMax") { fy = 1.0; }
        slice = has_word(es, a, "slice");
    }
    var s = min(sx, sy);
    if slice { s = max(sx, sy); }
    return s, s, (bw - w * s) * fx, (bh - h * s) * fy;
}
// es.pm made that of the contents of an svg or symbol element in a w x h view.
// Is there any of it?
fn svg_view_in(es: Es&, n: i64, w: f64, h: f64) -> bool {
    // The outermost svg pans in viewport coordinates, before the viewBox.
    if es.nodes[n].name == A_SVG {
        let pan = es.svg_pan.get(n);
        if pan && !svg_nested_viewport(es, n) {
            let v: SvgPan = pan;
            pm_mul(es, v.scale, 0.0, 0.0, v.scale, v.x, v.y);
        }
    }
    var v: f64[4] = [0.0; 4];
    var k: i64 = 0;
    if es.svg_view_node >= 0 {
        k = svg_four(es, es.svg_view_node, "viewBox", v[..]);
        if k != 4 || v[2] < 0.0 || v[3] < 0.0 { k = 0; }
    }
    if k != 4 { k = svg_four(es, n, "viewBox", v[..]); }
    es.svg_w = w; es.svg_h = h;
    if k != 4 {
        // it is zoomed as a whole
        if es.nodes[n].style >= 0 {
            let z = st_zoom(es, es.nodes[n].style);
            if z != 1.0 { es.svg_w = w / z; es.svg_h = h / z; pm_mul(es, z, 0.0, 0.0, z, 0.0, 0.0); }
        }
        return true;
    }
    if v[2] < 0.0 || v[3] < 0.0 { return true; }
    if v[2] == 0.0 || v[3] == 0.0 { return false; }
    let sx, sy, ox, oy = svg_fit(es, n, v[2], v[3], w, h);
    pm_mul(es, sx, 0.0, 0.0, sy, ox - v[0] * sx, oy - v[1] * sy);
    es.svg_w = v[2]; es.svg_h = v[3];
    return true;
}
// The same of an svg element in another.
fn svg_inner(es: Es&, n: i64) -> bool {
    let x = svg_len(es, n, "x", es.svg_w, 0.0); let y = svg_len(es, n, "y", es.svg_h, 0.0);
    let w = svg_len(es, n, "width", es.svg_w, es.svg_w); let h = svg_len(es, n, "height", es.svg_h, es.svg_h);
    pm_mul(es, 1.0, 0.0, 0.0, 1.0, x, y);
    return w > 0.0 && h > 0.0 && svg_view_in(es, n, w, h);
}
// Paints the contents of an svg or symbol element in a w x h view.
recursive fn svg_view(es: Es&, n: i64, w: f64, h: f64, depth: i64) {
    if w <= 0.0 || h <= 0.0 { return; }
    let m = es.pm;
    let ow = es.svg_w; let oh = es.svg_h;
    let x0 = es.cx0; let y0 = es.cy0; let x1 = es.cx1; let y1 = es.cy1;
    let st = es.nodes[n].style;
    if st >= 0 {
        let b = es.nodes[n].box;
        // The outermost svg has a CSS box with two independent edges.
        // Nested SVG establishes a single clipping viewport.
        if depth == 0 && b >= 0 && es.boxes[b].kind == BX_REPL {
            let clip_x = s_kw(es, st, X_OVERFLOW_X) != W_VISIBLE;
            let clip_y = s_kw(es, st, X_OVERFLOW_Y) != W_VISIBLE;
            if clip_x && clip_y {
                let margins = clip_margins(es, b);
                svg_clip_to(es, -margins[3], -margins[0], w + margins[1] + margins[3], h + margins[0] + margins[2]);
            } else if clip_x || clip_y {
                svg_clip_to(es, 0.0, 0.0, w, h);
                if !clip_x { es.cx0 = x0; es.cx1 = x1; }
                if !clip_y { es.cy0 = y0; es.cy1 = y1; }
            }
        } else if s_kw(es, st, X_OVERFLOW_X) != W_VISIBLE { svg_clip_to(es, 0.0, 0.0, w, h); }
    }
    if svg_view_in(es, n, w, h) { svg_kids(es, n, depth); }
    es.pm = m;
    es.svg_w = ow; es.svg_h = oh;
    es.cx0 = x0; es.cy0 = y0; es.cx1 = x1; es.cy1 = y1;
}
// Paint goes to a rectangle only, from here on (upright ones).
fn svg_clip_to(es: Es&, x: f64, y: f64, w: f64, h: f64) {
    let m = es.pm;
    if m[1] != 0.0 || m[2] != 0.0 { return; }
    let ax = m[0] * x + m[4]; let bx = m[0] * (x + w) + m[4];
    let ay = m[3] * y + m[5]; let by = m[3] * (y + h) + m[5];
    es.cx0 = max(es.cx0, r0(min(ax, bx)) as! i64); es.cx1 = min(es.cx1, r0(max(ax, bx)) as! i64);
    es.cy0 = max(es.cy0, r0(min(ay, by)) as! i64); es.cy1 = min(es.cy1, r0(max(ay, by)) as! i64);
}
// An element's bounding box in its own units.
recursive fn svg_bbox(es: Es&, n: i64, depth: i64) -> Rect {
    return svg_bbox_with_stroke(es, n, depth, false);
}
// A group's stroke box includes the strokes of its descendants in
// their own transforms. Dashes do not reduce the reference rectangle.
recursive fn svg_bbox_with_stroke(es: Es&, n: i64, depth: i64, stroke: bool) -> Rect {
    let m = es.pm;
    es.pm = [1.0, 0.0, 0.0, 1.0, 0.0, 0.0];
    let from = es.cv_num.len;
    svg_bbox_add(es, n, depth, true, stroke);
    es.pm = m;
    let r = path_bounds(es, from);
    es.cv_num.resize(from);
    return r;
}
recursive fn svg_bbox_add(es: Es&, n: i64, depth: i64, top: bool, stroke: bool) {
    if es.nodes[n].kind != NK_ELEMENT || depth > 40 || es.nodes[n].style < 0 { return; }
    let st = es.nodes[n].style;
    if s_kw(es, st, X_DISPLAY) == W_NONE || !(svg_drawn(es, n) || svg_is_text(es, n) || svg_is(es, n, "foreignObject")) { return; }
    let m = es.pm;
    if !top { svg_transform(es, n, st); }
    if svg_is_text(es, n) { svg_cells(es, n); }
    else if svg_is(es, n, "svg") && !top {
        let ow = es.svg_w; let oh = es.svg_h;
        if svg_inner(es, n) { var c = es.nodes[n].first; while c >= 0 { svg_bbox_add(es, c, depth + 1, false, stroke); c = es.nodes[c].next; } }
        es.svg_w = ow; es.svg_h = oh;
    }
    else if svg_is_shape(es, n) {
        let start = es.cv_num.len;
        svg_outline(es, n);
        if stroke && s_kw(es, st, X_STROKE) != W_NONE {
            let at = es.cv_num.len;
            if svg_pen(es, st) {
                cv_flatten(es, start, at - start, false);
                es.cv_out.clear();
                cv_stroke_path(es, at, -1, at + 10, 0);
                es.cv_num.resize(at);
                es.cv_num.append(es.cv_out[..]);
            } else { es.cv_num.resize(at); }
        }
    }
    else if svg_is(es, n, "image") || svg_is(es, n, "foreignObject") {
        let w, h = svg_graphic_size(es, n);
        if w > 0.0 && h > 0.0 { path_rect(es, svg_len(es, n, "x", es.svg_w, 0.0), svg_len(es, n, "y", es.svg_h, 0.0), w, h); }
    }
    else if svg_is(es, n, "use") {
        let t = svg_used(es, n);
        pm_mul(es, 1.0, 0.0, 0.0, 1.0, svg_len(es, n, "x", es.svg_w, 0.0), svg_len(es, n, "y", es.svg_h, 0.0));
        if t >= 0 {
            es.svg_using.insert(t, 1);
            if svg_is(es, t, "symbol") || svg_is(es, t, "svg") {
                let ow = es.svg_w; let oh = es.svg_h;
                if es.nodes[t].style >= 0 && s_kw(es, es.nodes[t].style, X_DISPLAY) != W_NONE {
                    let w, h = svg_use_size(es, n, t);
                    if w > 0.0 && h > 0.0 && svg_view_in(es, t, w, h) {
                        var c = es.nodes[t].first;
                        while c >= 0 { svg_bbox_add(es, c, depth + 2, false, stroke); c = es.nodes[c].next; }
                    }
                }
                es.svg_w = ow; es.svg_h = oh;
            } else { svg_bbox_add(es, t, depth + 1, false, stroke); }
            es.svg_using.remove(t);
        }
    }
    else if svg_is(es, n, "switch") {
        let child = svg_switch_child(es, n);
        if child >= 0 { svg_bbox_add(es, child, depth + 1, false, stroke); }
    }
    else { var c = es.nodes[n].first; while c >= 0 { svg_bbox_add(es, c, depth + 1, false, stroke); c = es.nodes[c].next; } }
    es.pm = m;
}
// What a clipPath's shapes cover of w x h pixels, at the end of es.cv_cov.
// es.pm is of the units of what is clipped, which is at box.
recursive fn svg_clip_cover(es: Es&, cp: i64, box: Rect, dest: ClipTarget, depth: i64) {
    let w = dest.w; let h = dest.h;
    let at = es.cv_cov.len;
    es.cv_cov.resize(at + w * h, 0.0);
    let m = es.pm;
    let cs = es.nodes[cp].style;
    if cs >= 0 { svg_transform(es, cp, cs); }
    let u = attr_get(es, cp, atom(es, "clipPathUnits"));
    if u >= 0 && str_eq_ascii(es, u, "objectBoundingBox") { pm_mul(es, box.w, 0.0, 0.0, box.h, box.x, box.y); }
    let unit = es.pm;
    var c = es.nodes[cp].first;
    while c >= 0 {
        var t: i64 = c;
        c = es.nodes[c].next;
        if es.nodes[t].kind != NK_ELEMENT || es.nodes[t].style < 0 || !svg_conditions(es, t) { continue; }
        let st = es.nodes[t].style;
        if s_kw(es, st, X_DISPLAY) == W_NONE || s_kw(es, st, X_VISIBILITY) == W_HIDDEN { continue; }
        svg_transform(es, t, st);
        if svg_is(es, t, "use") {
            pm_mul(es, 1.0, 0.0, 0.0, 1.0, svg_len(es, t, "x", es.svg_w, 0.0), svg_len(es, t, "y", es.svg_h, 0.0));
            t = svg_href(es, t);
            if t < 0 || es.nodes[t].style < 0 { es.pm = unit; continue; }
            svg_transform(es, t, es.nodes[t].style);
        }
        let child_matrix = es.pm;
        let from = es.cv_num.len;
        let cst = es.nodes[t].style;
        if svg_is_shape(es, t) { svg_outline(es, t); }
        if svg_is(es, t, "text") {
            svg_lay(es, t);
            es.segs.clear();
            let q = es.pm;
            for i in es.schars.len { let k = es.schars[i]; if svg_seen(es, k) { svg_letter(es, k, q); } }
        }
        let odd = s_kw(es, cst, X_CLIP_RULE) == atom(es, "evenodd");
        if es.cv_num.len > from { clip_samples(es, from, odd, dest); }
        else if svg_is(es, t, "text") { clip_samples(es, -1, false, dest); }
        else { es.pm = unit; continue; }
        let top = at + w * h;
        // Clip each child in its own coordinate system before taking the
        // union of siblings. Hit testing uses the same one-sample path.
        if depth < 8 && s_kw(es, cst, X_CLIP_PATH) != W_NONE {
            let nested = svg_url(es, t, cst, X_CLIP_PATH);
            if nested >= 0 && svg_is(es, nested, "clipPath") {
                es.pm = child_matrix;
                let bounds = svg_bbox(es, t, 0);
                svg_clip_cover(es, nested, bounds, dest, depth + 1);
                let sub = top + w * h;
                for i in w * h { es.cv_cov[top + i] *= es.cv_cov[sub + i]; }
                es.cv_cov.resize(sub);
            }
        }
        for i in w * h { let d = es.cv_cov[top + i]; if d > 0.0 { let e = es.cv_cov[at + i]; es.cv_cov[at + i] = e + d * (1.0 - e); } }
        es.cv_cov.resize(top);
        es.pm = unit;
    }
    es.pm = m;
    // a clipPath may be clipped itself
    if cs >= 0 && depth < 8 {
        let k = svg_url(es, cp, cs, X_CLIP_PATH);
        if k >= 0 && svg_is(es, k, "clipPath") {
            svg_clip_cover(es, k, box, dest, depth + 1);
            let top = at + w * h;
            for i in w * h { let d = es.cv_cov[top + i]; let e = es.cv_cov[at + i]; es.cv_cov[at + i] = e * d; }
            es.cv_cov.resize(top);
        }
    }
}
// The element a property's url() refers to.
fn svg_url(es: Es&, n: i64, st: i64, p: i64) -> i64 {
    let v = sv(es, st, p);
    if v.k != CV_STR { return -1; }
    return svg_url_text(es, n, v.s);
}
fn svg_url_text(es: Es&, n: i64, value: i64) -> i64 {
    let s = es.strs[value];
    let mark = es.vt.len;
    css_tokens(es, s.start, s.start + s.len);
    var r: i64 = -1;
    if es.vt.len > mark { let t = es.vt[mark]; if t.t == VT_FUNC && str_eq_ascii(es, t.s, "url") { r = svg_ref(es, n, t.lo, t.hi); } }
    es.vt.resize(mark);
    return r;
}
recursive fn svg_clip_layer(es: Es&, n: i64, st: i64, box: Rect, w: i64, h: i64) {
    let base = es.cv_cov.len;
    if svg_clip_value(es, n, st, box, ClipTarget { w: w, h: h }) { cover_layer(es, base, w * h); }
}
recursive fn svg_clip_value(es: Es&, n: i64, st: i64, box: Rect, dest: ClipTarget) -> bool {
    let v = sv(es, st, X_CLIP_PATH);
    if v.k != CV_STR { return false; }
    let c = svg_url(es, n, st, X_CLIP_PATH);
    if c >= 0 {
        if !svg_is(es, c, "clipPath") { return false; }
        svg_clip_cover(es, c, box, dest, 0);
        return true;
    }
    let mark = es.vt.len;
    let s = es.strs[v.s];
    css_tokens(es, s.start, s.start + s.len);
    var f: i64 = -1;
    var word: i64 = -1;
    for i in mark..es.vt.len {
        if es.vt[i].t == VT_FUNC { f = i; }
        else if es.vt[i].t == VT_IDENT { word = es.vt[i].s; }
    }
    var done = false;
    if (f >= 0 && !str_eq_ascii(es, es.vt[f].s, "url")) || (f < 0 && word >= 0) {
        var r = box;
        if word >= 0 && str_eq_ascii(es, word, "view-box") { r = Rect { x: 0.0, y: 0.0, w: es.svg_w, h: es.svg_h }; }
        else if word >= 0 && (str_eq_ascii(es, word, "stroke-box") || str_eq_ascii(es, word, "border-box") || str_eq_ascii(es, word, "margin-box")) {
            r = svg_bbox_with_stroke(es, n, 0, true);
        }
        let from = es.cv_num.len;
        var odd = false;
        if f >= 0 { let t = es.vt[f]; odd = path_basic(es, t, r, st); }
        else { path_rect(es, r.x, r.y, r.w, r.h); }
        clip_samples(es, from, odd, dest);
        done = true;
    }
    es.vt.resize(mark);
    return done;
}
// A mask in a display:none subtree supplies no rendered resource.
// As with a missing reference, SVG skips the effect while CSS paints
// an empty image for that layer.
fn svg_mask_available(es: Es&, n: i64) -> bool {
    return n >= 0 && svg_is(es, n, "mask") && es.nodes[n].style >= 0 && style_displayed(es, es.nodes[n].style);
}
recursive fn svg_mask_layer(es: Es&, n: i64, st: i64, box: Rect, w: i64, h: i64, depth: i64) {
    if depth > 10 || sv(es, st, X_MASK_IMAGE).k != CV_STR { return; }
    let count = list_len(es, st, X_MASK_IMAGE);
    let base = es.cv_cov.len;
    if count == 1 {
        let m = mask_ref(es, n, st, 0);
        if m >= 0 {
            svg_mask_cover(es, m, box, w, h, depth);
            cover_layer(es, base, w * h);
            return;
        }
    }
    let matrix = es.pm;
    let vw = es.svg_w; let vh = es.svg_h;
    es.cv_cov.resize(base + w * h, 0.0);
    var any = false;
    var k = count - 1;
    while k >= 0 {
        let ref = mask_ref(es, n, st, k);
        let op = mask_operation(es, st, k, count);
        if ref >= 0 {
            svg_mask_cover(es, ref, box, w, h, depth);
            let top = base + w * h;
            for i in w * h { es.cv_cov[base + i] = mask_combine(es.cv_cov[top + i], es.cv_cov[base + i], op); }
            es.cv_cov.resize(top);
            any = true;
        } else {
            // Fragment URLs with no rendered mask have no effect on SVG.
            let lo, hi = list_at(es, st, X_MASK_IMAGE, k);
            let mark = es.vt.len;
            css_tokens(es, lo, hi);
            var picture = false;
            if es.vt.len > mark { let t = es.vt[mark]; picture = pic_of(es, t, false, -1, sv(es, st, X_MASK_IMAGE).source).k != 0; }
            es.vt.resize(mark);
            if picture {
                var area = box;
                if !list_is(es, st, X_MASK_ORIGIN, k, "fill-box") && !list_is(es, st, X_MASK_ORIGIN, k, "content-box") && !list_is(es, st, X_MASK_ORIGIN, k, "padding-box") {
                    area = svg_bbox_with_stroke(es, n, depth, true);
                }
                if list_is(es, st, X_MASK_ORIGIN, k, "view-box") { area = Rect { x: 0.0, y: 0.0, w: vw, h: vh }; }
                es.pm = matrix;
                svg_picture_mask(es, st, k, area, w, h, base, op);
                any = true;
            }
        }
        es.pm = matrix; es.svg_w = vw; es.svg_h = vh;
        k -= 1;
    }
    if any { cover_layer(es, base, w * h); } else { es.cv_cov.resize(base); }
}
// Rasterize CSS image tiles in local user space, then sample through
// the inverse SVG transform. Bound the scratch image for large viewBoxes.
recursive fn svg_picture_mask(es: Es&, st: i64, k: i64, area: Rect, w: i64, h: i64, base: i64, op: i64) {
    let m = es.pm;
    let det = m[0] * m[3] - m[1] * m[2];
    if !(abs_f(det) > 0.0 && area.w > 0.0 && area.h > 0.0) { return; }
    let z = min(3072.0 / max(area.w, area.h), sqrt(abs_f(det)));
    if !(z > 0.0) { return; }
    let rw = max(1, ceil_f(area.w * z) as! i64); let rh = max(1, ceil_f(area.h * z) as! i64);
    let v = layer_open(es, 0, 0, rw, rh);
    es.p_x = area.x; es.p_y = area.y; es.p_s = z;
    let all = Shape { x0: 0.0, y0: 0.0, x1: rw as f64, y1: rh as f64 };
    draw_layer(es, st, -1, true, k, all, area, 0);
    layer_close(es, v);
    let lum = list_is(es, st, X_MASK_MODE, k, "luminance");
    for y in h {
        let dy = (y as f64) + 0.5 - m[5];
        for x in w {
            let dx = (x as f64) + 0.5 - m[4];
            let u = ((m[3] * dx - m[2] * dy) / det - area.x) * z;
            let t = ((m[0] * dy - m[1] * dx) / det - area.y) * z;
            var a = 0.0;
            if u >= 0.0 && u < rw as f64 && t >= 0.0 && t < rh as f64 { a = mask_alpha(es, (t as! i64) * rw + (u as! i64), lum); }
            let at = base + y * w + x;
            es.cv_cov[at] = mask_combine(a, es.cv_cov[at], op);
        }
    }
}
// What a mask element lets through, at the end of es.cv_cov.
recursive fn svg_mask_cover(es: Es&, m: i64, box: Rect, w: i64, h: i64, depth: i64) {
    let v = layer_open(es, 0, 0, w, h);
    let was = es.pm;
    let u = attr_get(es, m, atom(es, "maskUnits"));
    if u >= 0 && str_eq_ascii(es, u, "userSpaceOnUse") {
        svg_clip_to(es, svg_len(es, m, "x", es.svg_w, 0.0 - es.svg_w / 10.0), svg_len(es, m, "y", es.svg_h, 0.0 - es.svg_h / 10.0), svg_len(es, m, "width", es.svg_w, es.svg_w * 1.2), svg_len(es, m, "height", es.svg_h, es.svg_h * 1.2));
    } else {
        svg_clip_to(es, box.x + box.w * svg_len(es, m, "x", 1.0, -0.1), box.y + box.h * svg_len(es, m, "y", 1.0, -0.1), box.w * svg_len(es, m, "width", 1.0, 1.2), box.h * svg_len(es, m, "height", 1.0, 1.2));
    }
    let cu = attr_get(es, m, atom(es, "maskContentUnits"));
    if cu >= 0 && str_eq_ascii(es, cu, "objectBoundingBox") { pm_mul(es, box.w, 0.0, 0.0, box.h, box.x, box.y); }
    svg_kids(es, m, depth + 1);
    es.pm = was;
    layer_close(es, v);
    es.cx0 = 0; es.cy0 = 0; es.cx1 = w; es.cy1 = h;
    let st = es.nodes[m].style;
    let alpha = st >= 0 && s_says(es, st, X_MASK_TYPE, "alpha");
    for i in w * h {
        var a = (es.lay[i * 4 + 3] as f64) / 255.0;
        if !alpha && a > 0.0 { a = a * ((es.lay[i * 4] as f64) * 0.2125 + (es.lay[i * 4 + 1] as f64) * 0.7154 + (es.lay[i * 4 + 2] as f64) * 0.0721) / 255.0; }
        es.cv_cov.push(a);
    }
}

// ---------------------------------------------------------------- pictures
// Styles for the elements of an SVG image, which the page's sheets don't reach.
// Put the sheets of the tree a node is in where the page's rules are, which
// svg_sheets_close puts back.
fn svg_sheets_open(es: Es&, root: i64) -> i64 {
    let top = node_root(es, root);
    let n = es.act.len;
    es.act_held.clear();
    for i in n { let a = es.act[i]; es.act_held.push(a); }
    es.act.clear();
    es.rule_stale = true;
    css_activate(es, es.ua_sheet, 0, -1);
    css_collect(es, top);
    return top;
}
fn svg_sheets_close(es: Es&) {
    es.act.clear();
    es.rule_stale = true;
    for i in es.act_held.len { let a = es.act_held[i]; es.act.push(a); }
}
fn svg_style(es: Es&, root: i64) {
    if es.nodes[root].style >= 0 { return; }
    let top = svg_sheets_open(es, root);
    let fs = es.root_fs; let doc = es.doc;
    // What an image's styles name is the image's, not the page's to fetch.
    if es.nodes[top].kind == NK_DOCUMENT { es.doc = top; }
    style_tree(es, top);
    es.doc = doc;
    es.root_fs = fs;
    svg_sheets_close(es);
}
// Style what <use> shows. In an SVG image the rules are the image's own,
// not those of the page it's drawn on.
fn svg_lend(es: Es&, t: i64, st: i64, depth: i64) {
    if es.svg_images.len == 0 { svg_borrow(es, t, st, depth); return; }
    let root = es.svg_images[es.svg_images.len - 1];
    let _top = svg_sheets_open(es, root);
    let fs = es.root_fs;
    if es.nodes[root].style >= 0 { es.root_fs = s_fs(es, es.nodes[root].style); }
    svg_borrow(es, t, st, depth);
    es.root_fs = fs;
    svg_sheets_close(es);
}
// Paints an svg element over device pixels, from (x, y); k device pixels make
// one of its own.
fn svg_draw(es: Es&, n: i64, x: f64, y: f64, w: f64, h: f64, k: f64) {
    if w <= 0.0 || h <= 0.0 { return; }
    svg_style(es, n);
    es.pm = [k, 0.0, 0.0, k, x, y];
    svg_view(es, n, w / k, h / k, 0);
}
// An svg element in the page.
fn svg_box_draw(es: Es&, b: i64) {
    let q = es.boxes[b];
    let x = dev_x(es, q.ax + lb_bl(es, q) + lb_pl(es, q)); let y = dev_y(es, q.ay + lb_bt(es, q) + lb_pt(es, q));
    let zoom = es.svg_image_zoom;
    es.svg_image_zoom = st_zoom(es, q.st);
    svg_draw(es, q.node, x, y, (q.w - hedge(es, b)) * es.p_s, (q.h - vedge(es, b)) * es.p_s, es.p_s);
    es.svg_image_zoom = zoom;
}
// An SVG image over w x h pixels of their own, into es.lay. (tw, th) is how
// big it is to be, (ow, oh) its own size, if it has one.
fn svg_tile(es: Es&, node: i64, w: i64, h: i64, tw: f64, th: f64, zoom: f64) {
    let old_zoom = es.svg_image_zoom;
    es.svg_image_zoom = zoom;
    let v = layer_open(es, 0, 0, w, h);
    let iw, ih, r = svg_dimensions(es, node);
    svg_style(es, node);
    let back = s_color(es, es.nodes[node].style, X_BACKGROUND_COLOR);
    if (back & 255) != 0 { let whole = Shape { x0: 0.0, y0: 0.0, x1: tw, y1: th }; fill_shape(es, whole, back, 1.0); }
    var sx = es.p_s; var sy = es.p_s;
    // A definite zero leaves no intrinsic viewport to scale. A missing
    // dimension still permits the other axis to use its specified scale.
    if svg_ratio(es, node) <= 0.0 && iw != 0.0 && ih != 0.0 {
        if iw > 0.0 { sx = tw / iw; }
        if ih > 0.0 { sy = th / ih; }
    }
    // what rounding to whole pixels took from its shape stretches it
    if r > 0.0 { let whole = th / sy * r; if abs_f(tw / sx - whole) < 1.0 && whole > 0.0 { sx = tw / whole; } }
    es.pm = [sx, 0.0, 0.0, sy, 0.0, 0.0];
    es.svg_images.push(node);
    svg_view(es, node, tw / sx, th / sy, 0);
    es.svg_images.resize(es.svg_images.len - 1);
    es.svg_image_zoom = old_zoom;
    layer_back(es, v);
}

// ------------------------------------------------------------ what it is like
fn segs_length(es: const Es&) -> f64 {
    var l = 0.0;
    var i: i64 = 0;
    while i + 3 < es.segs.len {
        let dx = es.segs[i + 2] - es.segs[i]; let dy = es.segs[i + 3] - es.segs[i + 1];
        if es.segs[i] == es.segs[i] { l += sqrt(dx * dx + dy * dy); }
        i += 4;
    }
    return l;
}
// How far along the segments: a point, and whether they go on.
fn segs_along(es: const Es&, d0: f64) -> f64, f64 {
    var d = max(0.0, d0);
    var x = 0.0; var y = 0.0;
    var i: i64 = 0;
    while i + 3 < es.segs.len {
        if es.segs[i] == es.segs[i] {
            let dx = es.segs[i + 2] - es.segs[i]; let dy = es.segs[i + 3] - es.segs[i + 1];
            let l = sqrt(dx * dx + dy * dy);
            if l > 0.0 {
                if d <= l { let t = d / l; return es.segs[i] + dx * t, es.segs[i + 1] + dy * t; }
                d -= l;
            }
            x = es.segs[i + 2]; y = es.segs[i + 3];
        }
        i += 4;
    }
    return x, y;
}
fn svg_info_space(es: Es&, n: i64) {
    es.svg_w = 300.0; es.svg_h = 150.0;
    var p = es.nodes[n].parent;
    // What is in the outermost svg is measured against its own viewport.
    if es.nodes[n].ns == 1 && svg_is(es, n, "svg") && !svg_nested_viewport(es, n) { p = n as! i32; }
    while p >= 0 {
        if es.nodes[p].ns == 1 && svg_is(es, p, "svg") {
            var v: f64[4] = [0.0; 4];
            if svg_four(es, p, "viewBox", v[..]) == 4 { es.svg_w = v[2]; es.svg_h = v[3]; }
            else { let w, h, _r = svg_size(es, p); if w > 0.0 { es.svg_w = w; } if h > 0.0 { es.svg_h = h; } }
            break;
        }
        p = es.nodes[p].parent;
    }
    es.pm = [1.0, 0.0, 0.0, 1.0, 0.0, 0.0];
}

// SVG descendants usually expose their bounding box. An SVG viewport
// inside foreignObject participates in its parent’s CSS coordinate space.
fn svg_resize_rect(es: Es&, n: i64) -> Rect {
    let p = es.nodes[n].parent;
    if p >= 0 && svg_is(es, n, "svg") && svg_is(es, p, "foreignObject") {
        svg_info_space(es, p);
        let parent = svg_bbox(es, p, 0);
        let w = svg_len(es, n, "width", parent.w, parent.w);
        let h = svg_len(es, n, "height", parent.h, parent.h);
        return Rect { x: 0.0, y: 0.0, w: max(0.0, w), h: max(0.0, h) };
    }
    svg_info_space(es, n);
    return svg_bbox(es, n, 0);
}
// A motion path can be an inline path or the outline of an mpath
// reference. Both use the same user-space geometry as getPointAtLength.
// Return the position and tangent, plus the endpoint for accumulation.
fn svg_motion_path(es: Es&, n: i64, progress: f64, discrete: bool) -> Val {
    let from = es.cv_num.len;
    let fine = 16.0;
    es.pm = [fine, 0.0, 0.0, fine, 0.0, 0.0];
    if svg_is(es, n, "animateMotion") {
        let path = attr_get(es, n, atom(es, "path"));
        if path < 0 { return v_null(); }
        let s = es.strs[path];
        path_data(es, s.start, s.start + s.len);
    } else { svg_outline(es, n); }
    if es.cv_num.len < from + 3 { es.cv_num.resize(from); return v_null(); }
    let out = array_new(es);
    var x = es.cv_num[from + 1]; var y = es.cv_num[from + 2];
    if discrete {
        // Use the endpoints of commands, never the line segments the
        // rasterizer generates while approximating a curve.
        var i = from;
        var sx = x; var sy = y;
        while i < es.cv_num.len {
            let op = es.cv_num[i];
            i += cv_args(op) + 1;
            if op == 4.0 { x = sx; y = sy; }
            else { x = es.cv_num[i - 2]; y = es.cv_num[i - 1]; }
            if op == 0.0 { sx = x; sy = y; }
            el_push(es, out, v_num(x / fine)); el_push(es, out, v_num(y / fine));
        }
    } else {
        cv_flatten(es, from, es.cv_num.len - from, false);
        var distance = segs_length(es) * progress;
        var dx = 0.0; var dy = 0.0;
        var end_x = x; var end_y = y;
        var i: i64 = 0;
        while i + 3 < es.segs.len {
            let a = es.segs[i]; let b = es.segs[i + 1];
            i += 4;
            if a != a { continue; }
            end_x = es.segs[i - 2]; end_y = es.segs[i - 1];
            if distance < 0.0 { continue; }
            let vx = end_x - a; let vy = end_y - b;
            let len = sqrt(vx * vx + vy * vy);
            if len > 0.0 {
                dx = vx; dy = vy;
                let t = min(1.0, distance / len);
                x = a + t * vx; y = b + t * vy;
                distance = if distance <= len { -1.0 } else { distance - len };
            }
        }
        el_push(es, out, v_num(x / fine)); el_push(es, out, v_num(y / fine));
        el_push(es, out, v_num(dx)); el_push(es, out, v_num(dy));
        el_push(es, out, v_num(end_x / fine)); el_push(es, out, v_num(end_y / fine));
    }
    es.cv_num.resize(from);
    return v_obj(out);
}
fn svg_info(es: Es&, n: i64, what: i64, a: f64, b: f64) -> Val {
    if n < 0 { return v_null(); }
    // Animation eligibility must be checked before layout samples effects.
    if what == 8 {
        var c = n;
        while c >= 0 && es.nodes[c].ns == 1 {
            if !svg_conditions(es, c) { return v_bool(false); }
            let parent = es.nodes[c].parent;
            if parent >= 0 && svg_is(es, parent, "switch") && svg_switch_child(es, parent) != c { return v_bool(false); }
            c = parent;
        }
        return v_bool(true);
    }
    if (what == 6 || what == 7) && svg_is(es, n, "animateMotion") {
        return svg_motion_path(es, n, a, what == 7);
    }
    layout_update(es);
    if what == 10 {
        // Screen CTM starts in the same viewport and CSS transform chain
        // as painting. Bounding rectangles lose orientation and scale.
        let saved = es.pm; let w = es.svg_w; let h = es.svg_h;
        let owner = svg_place(es, n);
        var m = es.pm;
        es.pm = saved; es.svg_w = w; es.svg_h = h;
        if owner < 0 { return v_null(); }
        var tf = bx_tf(es, owner);
        while tf >= 0 {
            let t = es.tforms[tf];
            if t.g != 0.0 || t.h != 0.0 { return v_null(); }
            let old = m;
            for k in [0, 2, 4] {
                m[k] = t.a * old[k] + t.c * old[k+1];
                m[k+1] = t.b * old[k] + t.d * old[k+1];
            }
            m[4] += t.e; m[5] += t.f;
            tf = t.parent;
        }
        m[4] -= es.doc_sx; m[5] -= es.doc_sy;
        let o = array_new(es);
        for i in 6 { el_push(es, o, v_num(m[i])); }
        return v_obj(o);
    }
    svg_info_space(es, n);
    if what == 0 {
        let r = svg_bbox(es, n, 0);
        let o = array_new(es);
        el_push(es, o, v_num(r.x)); el_push(es, o, v_num(r.y)); el_push(es, o, v_num(r.w)); el_push(es, o, v_num(r.h));
        return v_obj(o);
    }
    if what == 5 { return svg_chars_said(es, n); }
    if what == 6 || what == 7 { return svg_motion_path(es, n, a, what == 7); }
    let from = es.cv_num.len;
    // in finer units, for curves
    let fine = 16.0;
    if what < 3 { es.pm = [fine, 0.0, 0.0, fine, 0.0, 0.0]; }
    svg_outline(es, n);
    if what < 3 {
        cv_flatten(es, from, es.cv_num.len - from, false);
        es.cv_num.resize(from);
        if what == 1 { return v_num(segs_length(es) / fine); }
        let x, y = segs_along(es, a * fine);
        let o = array_new(es);
        el_push(es, o, v_num(x / fine)); el_push(es, o, v_num(y / fine));
        return v_obj(o);
    }
    es.cv_num.resize(from);
    return v_bool(svg_within(es, n, what == 4, a, b));
}
// Whether a place in n's own units is in what its shape fills, or in its line.
fn svg_within(es: Es&, n: i64, stroke: bool, a0: f64, b0: f64) -> bool {
    let from = es.cv_num.len;
    let m = es.pm;
    let a = a0 * 16.0; let b = b0 * 16.0;
    es.pm = [16.0, 0.0, 0.0, 16.0, 0.0, 0.0];
    svg_outline(es, n);
    let st = es.nodes[n].style;
    var even = st >= 0 && s_kw(es, st, X_FILL_RULE) == atom(es, "evenodd");
    if stroke && st >= 0 {
        let q = es.cv_num.len;
        if svg_pen(es, st) {
            let dn = es.cv_num.len - q - 10;
            cv_flatten(es, from, q - from, false);
            es.cv_out.clear();
            cv_stroke_path(es, q, -1, q + 10, dn);
            es.cv_num.resize(q);
            es.cv_num.append(es.cv_out[..]);
            cv_flatten(es, q, es.cv_num.len - q, true);
        }
        even = false;
    } else { cv_flatten(es, from, es.cv_num.len - from, true); }
    es.cv_num.resize(from);
    es.pm = m;
    var wind: i64 = 0;
    var i: i64 = 0;
    while i + 3 < es.segs.len {
        let x0 = es.segs[i]; let y0 = es.segs[i + 1]; let x1 = es.segs[i + 2]; let y1 = es.segs[i + 3];
        if (y0 <= b) != (y1 <= b) {
            let x = x0 + (b - y0) * (x1 - x0) / (y1 - y0);
            if x > a { if y1 > y0 { wind += 1; } else { wind -= 1; } }
        }
        i += 4;
    }
    if even { return wind % 2 != 0; }
    return wind != 0;
}

// SVG owns the geometry and stacking order. Give each foreignObject a
// separate formatting context after the enclosing viewport has a size.
// Nested CSS boxes may themselves introduce further SVG viewports.
fn svg_layout_foreign(es: Es&) {
    let m = es.pm; let w = es.svg_w; let h = es.svg_h;
    var b: i64 = 0;
    while b < es.boxes.len {
        let q = es.boxes[b];
        if q.kind == BX_REPL && q.node >= 0 {
            var root: i64 = -1;
            if es.nodes[q.node].ns == 1 && es.nodes[q.node].name == A_SVG { root = q.node; }
            else {
            }
            if root >= 0 && svg_start(es, root, b) { svg_foreign_children(es, root, b, 0); }
        }
        b += 1;
    }
    es.pm = m; es.svg_w = w; es.svg_h = h;
}
recursive fn svg_foreign_children(es: Es&, n: i64, owner: i64, depth: i64) {
    if depth > 40 { return; }
    let only = svg_is(es, n, "switch");
    var c = if only { svg_switch_child(es, n) } else { es.nodes[n].first };
    while c >= 0 {
        let st = es.nodes[c].style;
        if es.nodes[c].ns == 1 && st >= 0 && s_kw(es, st, X_DISPLAY) != W_NONE && svg_conditions(es, c) {
            let m = es.pm; let w = es.svg_w; let h = es.svg_h;
            svg_transform(es, c, st);
            if svg_is(es, c, "foreignObject") { svg_foreign_box(es, c, st, owner); }
            else if !svg_is(es, c, "svg") || svg_inner(es, c) { svg_foreign_children(es, c, owner, depth + 1); }
            es.pm = m; es.svg_w = w; es.svg_h = h;
        }
        if only { break; }
        c = es.nodes[c].next;
    }
}
fn svg_foreign_box(es: Es&, n: i64, st: i64, owner: i64) {
    let w = svg_len(es, n, "width", es.svg_w, 0.0);
    let h = svg_len(es, n, "height", es.svg_h, 0.0);
    if w <= 0.0 || h <= 0.0 { return; }
    let x = svg_len(es, n, "x", es.svg_w, 0.0);
    let y = svg_len(es, n, "y", es.svg_h, 0.0);
    pm_mul(es, 1.0, 0.0, 0.0, 1.0, x, y);
    let m = es.pm;
    var b: i64 = es.nodes[n].box;
    if b < 0 {
        // Link up for invalidation, but leave the subtree out of the
        // CSS sibling list. SVG will insert it at its own paint position.
        b = box_new(es, -1, n, st, BX_BLOCK);
        es.nodes[n].box = b as i32;
        es.boxes[b].parent = owner as i32;
        es.boxes[b].anon = true;
        es.boxes[b].inl = true;
        build_children(es, n, b, st);
        box_fixup(es, b);
    } else if es.boxes[b].parent != owner { return; }
    lay(es, b, w, h, h);
    let parent = es.cur_tf;
    let fixed = es.fcb; let fclip = es.fclip;
    es.cur_tf = es.tforms.len;
    es.tforms.push(TForm { parent: bx_tf(es, owner), clip: es.boxes[owner].clip, a: m[0], b: m[1], c: m[2], d: m[3], e: m[4], f: m[5] });
    let clip = es.clips.len;
    let x_edge = if s_kw(es, st, X_OVERFLOW_X) == W_VISIBLE { 1.0e9 } else { 0.0 };
    let y_edge = if s_kw(es, st, X_OVERFLOW_Y) == W_VISIBLE { 1.0e9 } else { 0.0 };
    let mrg = if x_edge == 0.0 && y_edge == 0.0 { clip_margins(es, b) } else { [y_edge, x_edge, y_edge, x_edge] };
    es.clips.push(Clip { x0: -mrg[3], y0: -mrg[0], x1: w + mrg[1], y1: h + mrg[2],
        own: Rect { x: -mrg[3], y: -mrg[0], w: w + mrg[3] + mrg[1], h: h + mrg[0] + mrg[2] } });
    es.fcb = b; es.fclip = clip;
    let _r, _d = place(es, b, 0.0, 0.0, clip, clip, b, 1.0);
    es.cur_tf = parent;
    es.fcb = fixed; es.fclip = fclip;
}
// Project the CSS display list through the current SVG transform. This
// may differ from the document transform inside an image, mask or use.
recursive fn svg_paint_foreign(es: Es&, n: i64) {
    // An SVG image has no boxes of its own: they are made to paint it.
    if es.svg_images.len > 0 { svg_image_foreign(es, n); return; }
    svg_paint_boxes(es, n);
}
// The box of a foreignObject in an SVG image lasts as long as it takes to
// paint it. Its layout is taken back off the page's, which it mustn't move.
recursive fn svg_image_foreign(es: Es&, n: i64) {
    let st = es.nodes[n].style;
    if st < 0 || es.svg_foreign_depth >= 16 { return; }
    let boxes = es.boxes.len; let edges = es.b_edges.len; let lays = es.b_lay.len; let exts = es.b_ext.len;
    let frags = es.frags.len; let text = es.ltext.len; let ruby = es.ruby_lines.len; let atoms = es.ruby_atoms.len;
    let cuts = es.overflow_cuts.len; let clips = es.clips.len; let tforms = es.tforms.len; let floats = es.floats.len;
    let cnts = es.cnts.len; let cnt = es.cnt_mark; let quote = es.quote_at;
    let tf = es.cur_tf; let fl = es.fl_mark; let bx = es.bfc_x; let by = es.bfc_y; let icb = es.icb;
    let ext_l = es.ext_l; let ext_t = es.ext_t; let ext_tf = es.ext_tf;
    let placed = es.placed_absolute; let sticky = es.saw_sticky; let unstuck = es.unstuck;
    let stx = es.stx; let sty = es.sty; let quirks = es.quirks; let reuse = es.flow_reuse;
    let doc = es.doc; let m = es.pm;
    let top = node_root(es, n);
    if es.nodes[top].kind == NK_DOCUMENT { es.doc = top; }
    es.icb = Rect { x: 0.0, y: 0.0, w: es.svg_w, h: es.svg_h };
    es.cur_tf = -1; es.fl_mark = es.floats.len; es.bfc_x = 0.0; es.bfc_y = 0.0; es.flow_reuse = false;
    es.stx = -1; es.sty = -1; es.unstuck = 1; es.quirks = false;
    if es.clips.len == 0 { es.clips.push(Clip { x0: -1.0e9, y0: -1.0e9, x1: 1.0e9, y1: 1.0e9 }); }
    let owner = box_new(es, -1, -1, st, BX_BLOCK);
    es.nodes[n].box = -1;
    svg_forget_boxes(es, n);
    svg_foreign_box(es, n, st, owner);
    es.pm = m;
    svg_paint_boxes(es, n);
    es.nodes[n].box = -1;
    svg_forget_boxes(es, n);
    es.boxes.resize(boxes); es.b_edges.resize(edges); es.b_lay.resize(lays); es.b_ext.resize(exts);
    es.frags.resize(frags); es.ltext.resize(text); es.ruby_lines.resize(ruby); es.ruby_atoms.resize(atoms);
    es.overflow_cuts.resize(cuts); es.clips.resize(clips); es.tforms.resize(tforms); es.floats.resize(floats);
    es.cnts.resize(cnts); es.cnt_mark = cnt; es.quote_at = quote;
    es.cur_tf = tf; es.fl_mark = fl; es.bfc_x = bx; es.bfc_y = by; es.icb = icb;
    es.ext_l = ext_l; es.ext_t = ext_t; es.ext_tf = ext_tf;
    es.placed_absolute = placed; es.saw_sticky = sticky; es.unstuck = unstuck;
    es.stx = stx; es.sty = sty; es.quirks = quirks; es.flow_reuse = reuse;
    es.doc = doc;
}
recursive fn svg_forget_boxes(es: Es&, n: i64) {
    var c = es.nodes[n].first;
    while c >= 0 {
        es.nodes[c].box = -1;
        svg_forget_boxes(es, c);
        c = es.nodes[c].next;
    }
}
recursive fn svg_paint_boxes(es: Es&, n: i64) {
    let b = es.nodes[n].box;
    if b < 0 || !es.boxes[b].anon || es.boxes[b].first < 0 { return; }
    let ti = bx_tf(es, b);
    if ti < 0 || es.svg_foreign_depth >= 16 { return; }
    es.svg_foreign_depth += 1;
    let vw = es.svg_w; let vh = es.svg_h;
    let cx = es.cx_node; let style = es.cx_st; let lh = es.cx_lh;
    let round_clip = es.cm_on;
    let saved = es.tforms[ti];
    let pm = es.pm;
    let x = svg_len(es, n, "x", es.svg_w, 0.0);
    let y = svg_len(es, n, "y", es.svg_h, 0.0);
    pm_mul(es, 1.0, 0.0, 0.0, 1.0, x, y);
    let m = es.pm;
    let dx = es.p_x; let dy = es.p_y; let k = es.p_s;
    let x0 = es.cx0; let x1 = es.cx1; let y0 = es.cy0; let y1 = es.cy1;
    let base = es.clip_base; let now = es.clip_now;
    let clip = es.clips.len;
    es.clips.push(Clip { x0: dx + (x0 as f64) / k, y0: dy + (y0 as f64) / k, x1: dx + (x1 as f64) / k, y1: dy + (y1 as f64) / k });
    es.clip_base = -1;
    es.tforms[ti] = TForm { parent: -1, clip: clip, a: m[0]/k, b: m[1]/k, c: m[2]/k, d: m[3]/k, e: dx + m[4]/k, f: dy + m[5]/k };
    let from = es.dl.len;
    paint_context(es, b, true);
    paint_group(es, b, from, es.dl.len);
    es.dl.resize(from);
    es.tforms[ti] = saved;
    es.clips.resize(clip);
    es.clip_base = base; es.clip_now = now;
    es.cx_node = cx; es.cx_st = style; es.cx_lh = lh;
    es.svg_w = vw; es.svg_h = vh;
    if round_clip { set_clip(es, now); } else { es.cm_on = false; }
    es.cx0 = x0; es.cx1 = x1; es.cy0 = y0; es.cy1 = y1;
    es.pm = pm;
    es.svg_foreign_depth -= 1;
}

// ------------------------------------------------------------ where it is
// es.pm made what takes the units of an element in an svg one to the page's;
// returns the box it is drawn in, or -1.
fn svg_place(es: Es&, n: i64) -> i64 {
    var up: i64[64] = [0; 64];
    var k: i64 = 0;
    var p = n;
    while p >= 0 && k < 64 && es.nodes[p].kind == NK_ELEMENT && es.nodes[p].ns == 1 && es.nodes[p].box < 0 {
        let st = es.nodes[p].style;
        if st < 0 || s_kw(es, st, X_DISPLAY) == W_NONE || !(svg_drawn(es, p) || svg_is_text(es, p)) { return -1; }
        up[k] = p;
        k += 1;
        p = es.nodes[p].parent;
    }
    if p < 0 || k == 64 || es.nodes[p].ns != 1 || es.nodes[p].box < 0 || !svg_is(es, p, "svg") { return -1; }
    let b = es.nodes[p].box;
    if !svg_start(es, p, b) { return -1; }
    while k > 0 {
        k -= 1;
        let e = up[k];
        let st = es.nodes[e].style;
        svg_transform(es, e, st);
        if svg_is(es, e, "svg") && !svg_inner(es, e) { return -1; }
    }
    return b;
}
fn svg_start(es: Es&, n: i64, b: i64) -> bool {
    let q = es.boxes[b];
    es.pm = [1.0, 0.0, 0.0, 1.0, q.ax + lb_bl(es, q) + lb_pl(es, q), q.ay + lb_bt(es, q) + lb_pt(es, q)];
    return svg_view_in(es, n, q.w - hedge(es, b), q.h - vedge(es, b));
}
// The bounds on the page of an element in an svg one, and the box it is drawn
// in, or -1.
fn svg_bounds(es: Es&, n: i64, stroke: bool) -> Rect, i64 {
    let m = es.pm; let w = es.svg_w; let h = es.svg_h;
    var r = Rect { x: 0.0, y: 0.0, w: 0.0, h: 0.0 };
    let b = svg_place(es, n);
    if b >= 0 {
        let q = es.pm;
        let o = if stroke { svg_bbox_with_stroke(es, n, 0, true) } else { svg_bbox(es, n, 0) };
        var x0 = 1.0e9; var y0 = 1.0e9; var x1 = -1.0e9; var y1 = -1.0e9;
        for i in 4 {
            let x = o.x + o.w * ((i % 2) as f64); let y = o.y + o.h * ((i / 2) as f64);
            let u = q[0] * x + q[2] * y + q[4]; let v = q[1] * x + q[3] * y + q[5];
            x0 = min(x0, u); x1 = max(x1, u); y0 = min(y0, v); y1 = max(y1, v);
        }
        r = Rect { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    }
    es.pm = m; es.svg_w = w; es.svg_h = h;
    return r, b;
}
// The topmost thing in an svg element, with box b, that is at a place on the
// page, or -1.
fn svg_hit(es: Es&, n: i64, b: i64, x: f64, y: f64) -> i64 {
    let m = es.pm; let w = es.svg_w; let h = es.svg_h;
    var hit: i64 = -1;
    if svg_start(es, n, b) { hit = svg_hit_kids(es, n, x, y, 0); }
    es.pm = m; es.svg_w = w; es.svg_h = h;
    return hit;
}
recursive fn svg_hit_kids(es: Es&, n: i64, x: f64, y: f64, depth: i64) -> i64 {
    if svg_is(es, n, "switch") {
        let child = svg_switch_child(es, n);
        let h = if child >= 0 { svg_hit_el(es, child, x, y, depth) } else { -1 };
        if es.hit_all && h >= 0 && h == child { es.hits.push(h); }
        return h;
    }
    var first: i64 = -1;
    var c = es.nodes[n].last;
    while c >= 0 {
        let h = svg_hit_el(es, c, x, y, depth);
        if h >= 0 {
            if !es.hit_all { return h; }
            // a group's own hits are already noted
            if h == c { es.hits.push(h); }
            if first < 0 { first = h; }
        }
        c = es.nodes[c].prev;
    }
    return first;
}
// A place on the page in es.pm's units.
fn pm_in(es: const Es&, x: f64, y: f64) -> f64, f64, bool {
    let q = es.pm;
    let det = q[0] * q[3] - q[1] * q[2];
    if det == 0.0 { return 0.0, 0.0, false; }
    let dx = x - q[4]; let dy = y - q[5];
    return (q[3] * dx - q[2] * dy) / det, (q[0] * dy - q[1] * dx) / det, true;
}
recursive fn svg_hit_el(es: Es&, n: i64, x: f64, y: f64, depth: i64) -> i64 {
    if es.nodes[n].kind != NK_ELEMENT || es.nodes[n].ns != 1 || depth > 40 { return -1; }
    let st = es.nodes[n].style;
    if st < 0 || s_kw(es, st, X_DISPLAY) == W_NONE || !(svg_drawn(es, n) || svg_is_text(es, n)) { return -1; }
    let m = es.pm;
    svg_transform(es, n, st);
    let mine = es.pm;
    var hit: i64 = -1;
    let noted = es.hits.len;
    let a, b, ok = pm_in(es, x, y);
    let pe = s_kw(es, st, X_POINTER_EVENTS);
    if !ok { es.pm = m; return -1; }
    if svg_is(es, n, "foreignObject") {
        let root = es.nodes[n].box;
        if root >= 0 && bx_tf(es, root) >= 0 {
            let t = es.tforms[bx_tf(es, root)];
            let px, py = tf_out(es, t.parent, x, y);
            let from = es.dl.len;
            paint_context(es, root, true);
            let target, _pseudo = hit_range(es, px - es.doc_sx, py - es.doc_sy, from);
            es.dl.resize(from);
            hit = target;
            if (hit < 0 || es.hit_all) && pe != W_NONE && !is_hidden(es, st) {
                let lx, ly, inside = tf_back(t, x, y);
                if inside && lx >= 0.0 && ly >= 0.0 && lx < es.boxes[root].w && ly < es.boxes[root].h {
                    // under its contents, it is listed after them
                    if hit < 0 { hit = n; } else { es.hits.push(n); }
                }
            }
        }
    }
    else if svg_is_shape(es, n) { if svg_touch(es, n, st, pe, a, b) { hit = n; } }
    else if svg_is(es, n, "use") {
        let t = svg_used(es, n);
        if t >= 0 {
            let ow = es.svg_w; let oh = es.svg_h;
            let ux = svg_len(es, n, "x", ow, 0.0); let uy = svg_len(es, n, "y", oh, 0.0);
            pm_mul(es, 1.0, 0.0, 0.0, 1.0, ux, uy);
            es.svg_using.insert(t, 1);
            svg_borrow(es, t, st, depth);
            if svg_is(es, t, "symbol") || svg_is(es, t, "svg") {
                let uw, uh = svg_use_size(es, n, t);
                var inside = uw > 0.0 && uh > 0.0;
                if inside && es.nodes[t].style >= 0 && s_kw(es, es.nodes[t].style, X_OVERFLOW_X) != W_VISIBLE {
                    let lx, ly, ok = pm_in(es, x, y);
                    inside = ok && lx >= 0.0 && ly >= 0.0 && lx < uw && ly < uh;
                }
                if inside && svg_view_in(es, t, uw, uh) { hit = svg_hit_kids(es, t, x, y, depth + 1); }
            }
            else { hit = svg_hit_el(es, t, x, y, depth + 1); }
            svg_return(es, t);
            es.svg_using.remove(t);
            es.svg_w = ow; es.svg_h = oh;
            // what a use shows is not in the document
            es.hits.resize(noted);
            if hit >= 0 { hit = n; }
        }
    }
    else if svg_is(es, n, "svg") {
        let ow = es.svg_w; let oh = es.svg_h;
        var inside = true;
        if s_kw(es, st, X_OVERFLOW_X) != W_VISIBLE {
            let dx = a - svg_len(es, n, "x", ow, 0.0); let dy = b - svg_len(es, n, "y", oh, 0.0);
            inside = dx >= 0.0 && dy >= 0.0 && dx < svg_len(es, n, "width", ow, ow) && dy < svg_len(es, n, "height", oh, oh);
        }
        if inside && svg_inner(es, n) { hit = svg_hit_kids(es, n, x, y, depth + 1); }
        es.svg_w = ow; es.svg_h = oh;
    }
    else if svg_is_text(es, n) || svg_is(es, n, "image") {
        if svg_is_text(es, n) { hit = svg_hit_kids(es, n, x, y, depth + 1); }
        if hit < 0 && pe != W_NONE && s_kw(es, st, X_VISIBILITY) == W_VISIBLE {
            if svg_is_text(es, n) { if svg_text_at(es, n, a, b) { hit = n; } }
            else {
                let r = svg_bbox(es, n, depth);
                if a >= r.x && b >= r.y && a < r.x + r.w && b < r.y + r.h { hit = n; }
            }
        }
    }
    else { hit = svg_hit_kids(es, n, x, y, depth + 1); }
    es.pm = mine;
    if hit >= 0 && s_kw(es, st, X_CLIP_PATH) != W_NONE {
        let r = svg_bbox(es, n, depth);
        let at = es.cv_cov.len;
        if svg_clip_value(es, n, st, r, ClipTarget { point: true, x: x, y: y }) && es.cv_cov[at] == 0.0 { hit = -1; es.hits.resize(noted); }
        es.cv_cov.resize(at);
    }
    es.pm = m;
    return hit;
}
// Is a place in a shape's units where it takes the pointer?
fn svg_touch(es: Es&, n: i64, st: i64, pe: i64, a: f64, b: f64) -> bool {
    if pe == W_NONE { return false; }
    let seen = s_kw(es, st, X_VISIBILITY) == W_VISIBLE;
    let any = str_eq_ascii(es, pe, "all") || str_eq_ascii(es, pe, "fill") || str_eq_ascii(es, pe, "stroke") || str_eq_ascii(es, pe, "painted");
    if !seen && !any { return false; }
    if str_eq_ascii(es, pe, "bounding-box") {
        let r = svg_bbox(es, n, 0);
        return a >= r.x && b >= r.y && a < r.x + r.w && b < r.y + r.h;
    }
    let fills = str_eq_ascii(es, pe, "fill") || str_eq_ascii(es, pe, "visiblefill") || str_eq_ascii(es, pe, "visibleFill");
    let lines = str_eq_ascii(es, pe, "stroke") || str_eq_ascii(es, pe, "visiblestroke") || str_eq_ascii(es, pe, "visibleStroke");
    let whole = str_eq_ascii(es, pe, "all") || str_eq_ascii(es, pe, "visible");
    let inked = !fills && !lines && !whole;
    if !lines && (!inked || s_kw(es, st, X_FILL) != W_NONE) && svg_within(es, n, false, a, b) { return true; }
    return !fills && (!inked || s_kw(es, st, X_STROKE) != W_NONE) && svg_within(es, n, true, a, b);
}
