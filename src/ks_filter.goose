// SVG filters: the pictures their parts make of each other, four numbers a
// pixel (the colours multiplied by the alpha) in es.fpx.
import ks_svg;

fn fx_attr(es: Es&, n: i64, name: const u8[:]) -> i64 { return attr_get(es, n, atom(es, name)); }
fn fx_says(es: Es&, n: i64, name: const u8[:], word: const u8[:]) -> bool { let a = fx_attr(es, n, name); return a >= 0 && str_eq_ascii(es, a, word); }
// The numbers in an attribute, onto es.fxn; how many. A percentage counts as a part of one.
fn fx_nums(es: Es&, n: i64, name: const u8[:]) -> i64 {
    if es.svg_motion.count > 0 {
        let attrs = svg_sampled_list(es, n, 10);
        if attrs >= 0 {
            for i in (es.objs[attrs].el_len / 2) {
                let key = el_get(es, attrs, 2*i);
                let value = el_get(es, attrs, 2*i+1);
                if key.k == VK_STR && value.k == VK_OBJ && str_eq_ascii(es, key.r, name) {
                    let count = es.objs[value.r].el_len;
                    for j in count { es.fxn.push(el_get(es, value.r, j).n); }
                    return count;
                }
            }
        }
    }
    let a = fx_attr(es, n, name);
    if a < 0 { return 0; }
    let s = es.strs[a];
    let mark = es.vt.len;
    css_tokens(es, s.start, s.start + s.len);
    let m = es.fxn.len;
    for i in mark..es.vt.len {
        let t = es.vt[i];
        if t.t == VT_NUM { es.fxn.push(t.a); }
        else if t.t == VT_DIM { es.fxn.push(if t.s == U_PCT { t.a / 100.0 } else { t.a }); }
    }
    es.vt.resize(mark);
    return es.fxn.len - m;
}
fn fx_num(es: Es&, n: i64, name: const u8[:], other: f64) -> f64 {
    let m = es.fxn.len;
    let k = fx_nums(es, n, name);
    let v = if k > 0 { es.fxn[m] } else { other };
    es.fxn.resize(m);
    return v;
}
// One or two numbers.
fn fx_two(es: Es&, n: i64, name: const u8[:], other: f64) -> f64, f64 {
    let m = es.fxn.len;
    let k = fx_nums(es, n, name);
    let a = if k > 0 { es.fxn[m] } else { other };
    let b = if k > 1 { es.fxn[m + 1] } else { a };
    es.fxn.resize(m);
    return a, b;
}
// What a property is for an element in a filter, by attribute or by style.
fn fx_prop(es: Es&, n: i64, name: const u8[:], up: bool) -> i64 {
    let id = atom(es, name);
    let st = es.nodes[n].style;
    if st >= 0 {
        let s, _w = style_kept(es, es.cvars[..], es.styles[..], st, [id], up, false);
        if s >= 0 { return es.cvars[s].val; }
    }
    var p = n;
    while p >= 0 {
        let a = attr_get(es, p, id);
        if a >= 0 { return a; }
        if !up { return -1; }
        p = es.nodes[p].parent;
    }
    return -1;
}
fn fx_color(es: Es&, n: i64, name: const u8[:], alpha: const u8[:], other: i64) -> i64 {
    var c = other;
    let s = fx_prop(es, n, name, false);
    if s >= 0 {
        let mark = es.vt.len;
        css_tokens(es, es.strs[s].start, es.strs[s].start + es.strs[s].len);
        if s_says_current(es, s) { es.fx_hot = true; }
        if es.vt.len > mark {
            let t = es.vt[mark];
            var st = es.nodes[n].style;
            if st < 0 { st = es.boxes[es.root_box].st; }
            let v = s_color_tok(es, st, t);
            if v >= 0 { c = v; }
        }
        es.vt.resize(mark);
    }
    let o = fx_prop(es, n, alpha, false);
    if o >= 0 {
        let mark = es.vt.len;
        css_tokens(es, es.strs[o].start, es.strs[o].start + es.strs[o].len);
        if es.vt.len > mark {
            let t = es.vt[mark];
            let k = max(0.0, min(1.0, if t.t == VT_DIM { t.a / 100.0 } else { t.a }));
            c = (c & 0xFFFFFF00) | clamp8(((c & 255) as f64) * k);
        }
        es.vt.resize(mark);
    }
    return c;
}
fn s_says_current(es: const Es&, s: i64) -> bool {
    let word = "currentcolor";
    let q = es.strs[s];
    for i in q.len - (word.len as i64) + 1 {
        var j: i64 = 0;
        while j < (word.len as i64) && (es.units[q.start + i + j] | 32) as i64 == word[j] as i64 { j += 1; }
        if j == word.len as i64 { return true; }
    }
    return false;
}
fn to_linear(v: f64) -> f64 { if v <= 0.04045 { return v / 12.92; } return m_pow((v + 0.055) / 1.055, 2.4); }
fn to_gamma(v: f64) -> f64 { if v <= 0.0031308 { return v * 12.92; } return 1.055 * m_pow(v, 1.0 / 2.4) - 0.055; }
// The picture from `at` in the other kind of colour, as a new one.
fn fx_convert(es: Es&, at: i64, n: i64, lin: bool) -> i64 {
    // colours that come up again are looked up
    if es.fx_lin.len == 0 { for i in 4097 { let v = (i as f64) / 4096.0; es.fx_lin.push(to_linear(v)); es.fx_gam.push(to_gamma(v)); } }
    let out_ = es.fpx.len;
    es.fpx.resize(out_ + n * 4, 0.0);
    for i in n {
        let a = es.fpx[at + i * 4 + 3] as f64;
        es.fpx[out_ + i * 4 + 3] = a as f32;
        if a <= 0.0 { continue; }
        for c in 3 {
            let v = max(0.0, min(1.0, es.fpx[at + i * 4 + c] as f64 / a)) * 4096.0;
            let k = min(4095, floor(v) as! i64);
            let f = v - (k as f64);
            var r = 0.0;
            if lin { r = es.fx_lin[k] + (es.fx_lin[k + 1] - es.fx_lin[k]) * f; } else { r = if k < 64 { to_gamma(v / 4096.0) } else { es.fx_gam[k] + (es.fx_gam[k + 1] - es.fx_gam[k]) * f }; }
            es.fpx[out_ + i * 4 + c] = (r * a) as f32;
        }
    }
    return out_;
}
fn fx_new(es: Es&, n: i64) -> i64 { let at = es.fpx.len; es.fpx.resize(at + n * 4, 0.0); return at; }
// Which of the pictures an attribute names. What's made of one that tells of the page's colours does too.
fn fx_which(es: Es&, n: i64, name: const u8[:]) -> i64 {
    let k = fx_find(es, n, name);
    if es.fxr[k].hot { es.fx_hot = true; }
    return k;
}
fn fx_find(es: Es&, n: i64, name: const u8[:]) -> i64 {
    let a = fx_attr(es, n, name);
    if a >= 0 && es.strs[a].len > 0 {
        if str_eq_ascii(es, a, "SourceGraphic") || str_eq_ascii(es, a, "BackgroundImage") { return 0; }
        if str_eq_ascii(es, a, "SourceAlpha") || str_eq_ascii(es, a, "BackgroundAlpha") { return 1; }
        var i = es.fxr.len - 1;
        while i > 1 { if es.fxr[i].name >= 0 && str_eq(es, es.fxr[i].name, a) { return i; } i -= 1; }
    }
    if es.fxr.len == 2 { return 0; }
    return es.fxr.len - 1;
}
fn fx_take(es: Es&, k: i64, n: i64, lin: bool) -> i64 {
    let r = es.fxr[k];
    if k == 1 || r.lin == lin { return r.at; }
    let at = fx_convert(es, r.at, n, lin);
    return at;
}
fn fx_input(es: Es&, e: i64, name: const u8[:], n: i64, lin: bool) -> i64 { let k = fx_which(es, e, name); let at = fx_take(es, k, n, lin); return at; }
// A length of a filter or of a part of one: of the box's when frac, else in user units.
fn fx_len(es: Es&, n: i64, name: const u8[:], frac: bool, whole: f64, size: f64, other: f64) -> f64 {
    let a = fx_attr(es, n, name);
    if a < 0 { return other; }
    let s = es.strs[a];
    let mark = es.vt.len;
    css_tokens(es, s.start, s.start + s.len);
    var v = other;
    if es.vt.len > mark {
        let t = es.vt[mark];
        if t.t == VT_NUM && frac { v = t.a * size; }
        else if t.t == VT_DIM && t.s == U_PCT { v = t.a / 100.0 * (if frac { size } else { whole }); }
        else { v = css_calc_tok(es, t, 16.0, whole); }
    }
    es.vt.resize(mark);
    return v;
}
// The part of the layer that a filter works on, in its user units.
fn fx_region(es: Es&, f: i64) -> Rect {
    let b = es.flt;
    let frac = !fx_says(es, f, "filterUnits", "userSpaceOnUse");
    let w = fx_len(es, f, "width", frac, es.flt.vw, b.bw, if frac { b.bw * 1.2 } else { es.flt.vw * 1.2 });
    let h = fx_len(es, f, "height", frac, es.flt.vh, b.bh, if frac { b.bh * 1.2 } else { es.flt.vh * 1.2 });
    var x = fx_len(es, f, "x", frac, es.flt.vw, b.bw, if frac { b.bw * -0.1 } else { es.flt.vw * -0.1 });
    var y = fx_len(es, f, "y", frac, es.flt.vh, b.bh, if frac { b.bh * -0.1 } else { es.flt.vh * -0.1 });
    if frac { x += b.bx; y += b.by; }
    return Rect { x: x, y: y, w: w, h: h };
}
// Copy a layer to premultiplied RGBA. SVG filters also need SourceAlpha.
fn fx_read_layer(es: Es&, src: i64, alp: i64, w: i64, rx0: i64, ry0: i64, rx1: i64, ry1: i64) {
    for y in ry0..ry1 { for x in rx0..rx1 {
        let i = y * w + x;
        let a = (es.la[es.la_at + i] as f64) / 255.0;
        if a <= 0.0 { continue; }
        for c in 3 { es.fpx[src + i * 4 + c] = ((es.fb[es.fb_at + i * 3 + c] as f64) / 255.0 * a) as f32; }
        es.fpx[src + i * 4 + 3] = a as f32;
        if alp >= 0 { es.fpx[alp + i * 4 + 3] = a as f32; }
    } }
}
fn fx_write_layer(es: Es&, at: i64, n: i64) {
    for i in n {
        var a = 0.0;
        if at >= 0 { a = max(0.0, min(1.0, es.fpx[at + i * 4 + 3] as f64)); }
        es.la[es.la_at + i] = clamp8(a * 255.0) as! u8;
        if a > 0.0 { for c in 3 { es.fb[es.fb_at + i * 3 + c] = clamp8(es.fpx[at + i * 4 + c] as f64 / a * 255.0) as! u8; } }
    }
}
// Puts the layer being painted, w x h pixels, through the filter element f.
fn svg_filter(es: Es&, f: i64, w: i64, h: i64) {
    let n = w * h;
    let b = es.flt;
    let r = fx_region(es, f);
    let rx0 = max(0, r0(r.x * b.kx + b.tx) as! i64); let ry0 = max(0, r0(r.y * b.ky + b.ty) as! i64);
    let rx1 = min(w, r0((r.x + r.w) * b.kx + b.tx) as! i64); let ry1 = min(h, r0((r.y + r.h) * b.ky + b.ty) as! i64);
    es.fpx.clear();
    es.fxr.clear();
    es.fxn.clear();
    let src = fx_new(es, n);
    let alp = fx_new(es, n);
    fx_read_layer(es, src, alp, w, rx0, ry0, rx1, ry1);
    es.fxr.push(FxR { name: -1, at: src, lin: false, hot: b.hot, x0: rx0, y0: ry0, x1: rx1, y1: ry1 });
    es.fxr.push(FxR { name: -1, at: alp, lin: false, x0: rx0, y0: ry0, x1: rx1, y1: ry1 });
    // Chromium uses the source color space for a filter defined under
    // display:none unless the filter requests an interpolation space.
    let linear = style_displayed(es, es.nodes[f].style);
    let frac = fx_says(es, f, "primitiveUnits", "objectBoundingBox");
    var e = es.nodes[f].first;
    while e >= 0 {
        if es.nodes[e].kind == NK_ELEMENT {
            // where it shows
            var p = FxR { name: fx_attr(es, e, "result"), at: -1, lin: true, x0: rx0, y0: ry0, x1: rx1, y1: ry1 };
            if fx_attr(es, e, "x") >= 0 || fx_attr(es, e, "y") >= 0 || fx_attr(es, e, "width") >= 0 || fx_attr(es, e, "height") >= 0 {
                var x = fx_len(es, e, "x", frac, b.vw, b.bw, 1.0e9);
                var y = fx_len(es, e, "y", frac, b.vh, b.bh, 1.0e9);
                if x > 0.9e9 { x = r.x; } else if frac { x += b.bx; }
                if y > 0.9e9 { y = r.y; } else if frac { y += b.by; }
                let pw = fx_len(es, e, "width", frac, b.vw, b.bw, r.w);
                let ph = fx_len(es, e, "height", frac, b.vh, b.bh, r.h);
                p.x0 = max(rx0, r0(x * b.kx + b.tx) as! i64); p.y0 = max(ry0, r0(y * b.ky + b.ty) as! i64);
                p.x1 = min(rx1, r0((x + pw) * b.kx + b.tx) as! i64); p.y1 = min(ry1, r0((y + ph) * b.ky + b.ty) as! i64);
            }
            let sp = fx_prop(es, e, "color-interpolation-filters", true);
            p.lin = if sp < 0 { linear } else { !str_eq_ascii(es, sp, "sRGB") };
            es.fx_hot = false;
            p.at = fx_part(es, e, p, w, h, frac);
            p.hot = es.fx_hot;
            if p.at >= 0 {
                // nothing outside of there
                for y in h { for x in w {
                    if x >= p.x0 && x < p.x1 && y >= p.y0 && y < p.y1 { continue; }
                    let i = p.at + (y * w + x) * 4;
                    for c in 4 { es.fpx[i + c] = 0.0 as f32; }
                } }
                es.fxr.push(p);
            }
        }
        e = es.nodes[e].next;
    }
    var at: i64 = -1;
    if es.fxr.len > 2 { at = fx_take(es, es.fxr.len - 1, n, false); }
    fx_write_layer(es, at, n);
    es.fpx.clear();
}
// What one part makes: where in es.fpx, or -1.
fn fx_part(es: Es&, e: i64, p: FxR, w: i64, h: i64, frac: bool) -> i64 {
    let n = w * h;
    let b = es.flt;
    // a length in a part's own units is this many pixels
    let ux = b.kx * (if frac { b.bw } else { 1.0 });
    let uy = b.ky * (if frac { b.bh } else { 1.0 });
    let lin = p.lin;
    if svg_is(es, e, "feGaussianBlur") {
        let sx, sy = fx_two(es, e, "stdDeviation", 0.0);
        let from = fx_input(es, e, "in", n, lin);
        let at = fx_copy(es, from, n);
        if sx < 0.0 || sy < 0.0 { return at; }
        fx_blur(es, at, w, h, sx * ux, sy * uy);
        return at;
    }
    if svg_is(es, e, "feOffset") {
        let dx = fx_num(es, e, "dx", 0.0); let dy = fx_num(es, e, "dy", 0.0);
        let from = fx_input(es, e, "in", n, lin);
        let at = fx_moved(es, from, w, h, dx * ux, dy * uy);
        return at;
    }
    if svg_is(es, e, "feFlood") {
        let c = fx_color(es, e, "flood-color", "flood-opacity", 255);
        let at = fx_flood(es, c, n, lin);
        return at;
    }
    if svg_is(es, e, "feMerge") {
        let at = fx_new(es, n);
        var c = es.nodes[e].first;
        while c >= 0 {
            if es.nodes[c].kind == NK_ELEMENT && svg_is(es, c, "feMergeNode") {
                let from = fx_input(es, c, "in", n, lin);
                fx_over(es, at, from, n);
            }
            c = es.nodes[c].next;
        }
        return at;
    }
    if svg_is(es, e, "feDropShadow") {
        let sx, sy = fx_two(es, e, "stdDeviation", 2.0);
        let dx = fx_num(es, e, "dx", 2.0); let dy = fx_num(es, e, "dy", 2.0);
        let c = fx_color(es, e, "flood-color", "flood-opacity", 255);
        let from = fx_input(es, e, "in", n, lin);
        let at = fx_moved(es, from, w, h, dx * ux, dy * uy);
        let col = fx_flood(es, c, 1, lin);
        var k: f64[4] = [0.0; 4];
        for j in 4 { k[j] = es.fpx[col + j] as f64; }
        for i in n { let a = es.fpx[at + i * 4 + 3] as f64; for j in 4 { es.fpx[at + i * 4 + j] = (a * k[j]) as f32; } }
        if sx >= 0.0 && sy >= 0.0 { fx_blur(es, at, w, h, sx * ux, sy * uy); }
        fx_over(es, at, from, n);
        return at;
    }
    if svg_is(es, e, "feColorMatrix") {
        var m: f64[20] = [0.0; 20];
        for j in 4 { m[j * 5 + j] = 1.0; }
        let mark = es.fxn.len;
        let k = fx_nums(es, e, "values");
        let v = if k > 0 { es.fxn[mark] } else { -1.0e9 };
        if fx_says(es, e, "type", "saturate") {
            let s = if k > 0 { v } else { 1.0 };
            let q: f64[9] = [0.213 + 0.787 * s, 0.715 - 0.715 * s, 0.072 - 0.072 * s, 0.213 - 0.213 * s, 0.715 + 0.285 * s, 0.072 - 0.072 * s, 0.213 - 0.213 * s, 0.715 - 0.715 * s, 0.072 + 0.928 * s];
            for j in 9 { m[j / 3 * 5 + j % 3] = q[j]; }
        }
        else if fx_says(es, e, "type", "hueRotate") {
            let a = (if k > 0 { v } else { 0.0 }) * D_PI / 180.0;
            let c = m_cos(a); let s = m_sin(a);
            let q: f64[9] = [0.213 + c * 0.787 - s * 0.213, 0.715 - c * 0.715 - s * 0.715, 0.072 - c * 0.072 + s * 0.928, 0.213 - c * 0.213 + s * 0.143, 0.715 + c * 0.285 + s * 0.140, 0.072 - c * 0.072 - s * 0.283, 0.213 - c * 0.213 - s * 0.787, 0.715 - c * 0.715 + s * 0.715, 0.072 + c * 0.928 + s * 0.072];
            for j in 9 { m[j / 3 * 5 + j % 3] = q[j]; }
        }
        else if fx_says(es, e, "type", "luminanceToAlpha") {
            for j in 20 { m[j] = 0.0; }
            m[15] = 0.2125; m[16] = 0.7154; m[17] = 0.0721;
        }
        else if k == 20 { for j in 20 { m[j] = es.fxn[mark + j]; } }
        es.fxn.resize(mark);
        let from = fx_input(es, e, "in", n, lin);
        let at = fx_new(es, n);
        for i in n {
            let o = from + i * 4;
            let a = es.fpx[o + 3] as f64;
            var q: f64[4] = [0.0; 4];
            if a > 0.0 { for j in 3 { q[j] = es.fpx[o + j] as f64 / a; } }
            q[3] = a;
            var t: f64[4] = [0.0; 4];
            for j in 4 { t[j] = max(0.0, min(1.0, m[j * 5] * q[0] + m[j * 5 + 1] * q[1] + m[j * 5 + 2] * q[2] + m[j * 5 + 3] * q[3] + m[j * 5 + 4])); }
            for j in 3 { es.fpx[at + i * 4 + j] = (t[j] * t[3]) as f32; }
            es.fpx[at + i * 4 + 3] = t[3] as f32;
        }
        return at;
    }
    if svg_is(es, e, "feComponentTransfer") { let at = fx_transfer(es, e, n, lin); return at; }
    if svg_is(es, e, "feComposite") {
        let a = fx_input(es, e, "in", n, lin);
        let z = fx_input(es, e, "in2", n, lin);
        let at = fx_new(es, n);
        var op: i64 = 0;
        if fx_says(es, e, "operator", "in") { op = 1; } else if fx_says(es, e, "operator", "out") { op = 2; } else if fx_says(es, e, "operator", "atop") { op = 3; }
        else if fx_says(es, e, "operator", "xor") { op = 4; } else if fx_says(es, e, "operator", "arithmetic") { op = 5; } else if fx_says(es, e, "operator", "lighter") { op = 6; }
        let k1 = fx_num(es, e, "k1", 0.0); let k2 = fx_num(es, e, "k2", 0.0); let k3 = fx_num(es, e, "k3", 0.0); let k4 = fx_num(es, e, "k4", 0.0);
        for i in n {
            let aa = es.fpx[a + i * 4 + 3] as f64; let za = es.fpx[z + i * 4 + 3] as f64;
            var most = 1.0;
            for j in 4 {
                let c = 3 - j;
                let x = es.fpx[a + i * 4 + c] as f64; let y = es.fpx[z + i * 4 + c] as f64;
                var v = 0.0;
                if op == 0 { v = x + y * (1.0 - aa); }
                else if op == 1 { v = x * za; }
                else if op == 2 { v = x * (1.0 - za); }
                else if op == 3 { v = x * za + y * (1.0 - aa); }
                else if op == 4 { v = x * (1.0 - za) + y * (1.0 - aa); }
                else if op == 5 { v = k1 * x * y + k2 * x + k3 * y + k4; }
                else { v = x + y; }
                v = max(0.0, min(most, v));
                if j == 0 { most = v; }
                es.fpx[at + i * 4 + c] = v as f32;
            }
        }
        return at;
    }
    if svg_is(es, e, "feBlend") {
        let a = fx_input(es, e, "in", n, lin);
        let z = fx_input(es, e, "in2", n, lin);
        let at = fx_new(es, n);
        let m = fx_attr(es, e, "mode");
        let op = blend_mode(es, m);
        for i in n {
            let aa = es.fpx[a + i * 4 + 3] as f64; let za = es.fpx[z + i * 4 + 3] as f64;
            var s: f64[3] = [0.0; 3]; var d: f64[3] = [0.0; 3]; var t: f64[3] = [0.0; 3];
            for j in 3 { if aa > 0.0 { s[j] = min(1.0, es.fpx[a + i * 4 + j] as f64 / aa); } if za > 0.0 { d[j] = min(1.0, es.fpx[z + i * 4 + j] as f64 / za); } }
            if op == 0 || op > 25 { t = s; }
            else if op <= 21 { for j in 3 { t[j] = cv_blend(op, d[j], s[j]); } }
            else if op == 22 { let x, y, q = cv_set_sat(s[0], s[1], s[2], max(d[0], max(d[1], d[2])) - min(d[0], min(d[1], d[2]))); let x2, y2, q2 = cv_set_lum(x, y, q, cv_lum(d[0], d[1], d[2])); t = [x2, y2, q2]; }
            else if op == 23 { let x, y, q = cv_set_sat(d[0], d[1], d[2], max(s[0], max(s[1], s[2])) - min(s[0], min(s[1], s[2]))); let x2, y2, q2 = cv_set_lum(x, y, q, cv_lum(d[0], d[1], d[2])); t = [x2, y2, q2]; }
            else if op == 24 { let x, y, q = cv_set_lum(s[0], s[1], s[2], cv_lum(d[0], d[1], d[2])); t = [x, y, q]; }
            else { let x, y, q = cv_set_lum(d[0], d[1], d[2], cv_lum(s[0], s[1], s[2])); t = [x, y, q]; }
            for j in 3 { es.fpx[at + i * 4 + j] = (aa * (1.0 - za) * s[j] + aa * za * t[j] + (1.0 - aa) * za * d[j]) as f32; }
            es.fpx[at + i * 4 + 3] = (aa + za - aa * za) as f32;
        }
        return at;
    }
    if svg_is(es, e, "feMorphology") {
        let rx0_, ry0_ = fx_two(es, e, "radius", 0.0);
        let rx = floor(rx0_ * ux + 0.0001) as! i64; let ry = floor(ry0_ * uy + 0.0001) as! i64;
        let grow = fx_says(es, e, "operator", "dilate");
        let from = fx_input(es, e, "in", n, lin);
        if rx < 0 || ry < 0 || rx == 0 && ry == 0 { let at = fx_copy(es, from, n); return at; }
        let mid = fx_new(es, n);
        let at = fx_new(es, n);
        fx_spread(es, from, mid, w, h, min(rx, w), true, grow);
        fx_spread(es, mid, at, w, h, min(ry, h), false, grow);
        return at;
    }
    if svg_is(es, e, "feTile") {
        let k = fx_which(es, e, "in");
        let q = es.fxr[k];
        let from = fx_take(es, k, n, lin);
        let at = fx_new(es, n);
        let tw = q.x1 - q.x0; let th = q.y1 - q.y0;
        if tw <= 0 || th <= 0 { return at; }
        for y in p.y0..p.y1 { for x in p.x0..p.x1 {
            let sx = q.x0 + ((x - q.x0) % tw + tw) % tw; let sy = q.y0 + ((y - q.y0) % th + th) % th;
            for j in 4 { let v = es.fpx[from + (sy * w + sx) * 4 + j]; es.fpx[at + (y * w + x) * 4 + j] = v; }
        } }
        return at;
    }
    if svg_is(es, e, "feDisplacementMap") {
        let from = fx_input(es, e, "in", n, lin);
        let mk = fx_which(es, e, "in2");
        // which way the page's colours would go isn't told
        if es.fxr[mk].hot { let at = fx_copy(es, from, n); return at; }
        let map = fx_take(es, mk, n, lin);
        let scale = fx_num(es, e, "scale", 0.0);
        let cx = fx_channel(es, e, "xChannelSelector"); let cy = fx_channel(es, e, "yChannelSelector");
        let at = fx_new(es, n);
        for y in p.y0..p.y1 { for x in p.x0..p.x1 {
            let i = map + (y * w + x) * 4;
            let a = es.fpx[i + 3] as f64;
            var dx = if cx == 3 { a } else if a > 0.0 { es.fpx[i + cx] as f64 / a } else { 0.0 };
            var dy = if cy == 3 { a } else if a > 0.0 { es.fpx[i + cy] as f64 / a } else { 0.0 };
            dx = (dx - 0.5) * scale * ux;
            dy = (dy - 0.5) * scale * uy;
            let sx = floor((x as f64) + dx + 0.5) as! i64; let sy = floor((y as f64) + dy + 0.5) as! i64;
            if sx < 0 || sy < 0 || sx >= w || sy >= h { continue; }
            for j in 4 { let v = es.fpx[from + (sy * w + sx) * 4 + j]; es.fpx[at + (y * w + x) * 4 + j] = v; }
        } }
        return at;
    }
    if svg_is(es, e, "feTurbulence") { let at = fx_noise(es, e, p, w, n); return at; }
    if svg_is(es, e, "feConvolveMatrix") { let at = fx_convolve(es, e, p, w, h, lin); return at; }
    if svg_is(es, e, "feDiffuseLighting") || svg_is(es, e, "feSpecularLighting") { let at = fx_light(es, e, p, w, h, ux, uy, lin); return at; }
    if svg_is(es, e, "feImage") { let at = fx_new(es, n); return at; }
    return -1;
}
fn fx_channel(es: Es&, e: i64, name: const u8[:]) -> i64 {
    if fx_says(es, e, name, "R") { return 0; }
    if fx_says(es, e, name, "G") { return 1; }
    if fx_says(es, e, name, "B") { return 2; }
    return 3;
}
fn fx_copy(es: Es&, from: i64, n: i64) -> i64 {
    let at = es.fpx.len;
    es.fpx.resize(at + n * 4, 0.0);
    for i in n * 4 { let v = es.fpx[from + i]; es.fpx[at + i] = v; }
    return at;
}
fn fx_moved(es: Es&, from: i64, w: i64, h: i64, dx: f64, dy: f64) -> i64 {
    let at = fx_new(es, w * h);
    let mx = r0(dx) as! i64; let my = r0(dy) as! i64;
    for y in max(0, my)..min(h, h + my) { for x in max(0, mx)..min(w, w + mx) {
        for j in 4 { let v = es.fpx[from + ((y - my) * w + x - mx) * 4 + j]; es.fpx[at + (y * w + x) * 4 + j] = v; }
    } }
    return at;
}
fn fx_flood(es: Es&, c: i64, n: i64, lin: bool) -> i64 {
    let at = fx_new(es, n);
    let a = ((c & 255) as f64) / 255.0;
    var v: f64[4] = [0.0; 4];
    for j in 3 { let q = ((c >> (24 - j * 8)) & 255) as f64 / 255.0; v[j] = (if lin { to_linear(q) } else { q }) * a; }
    v[3] = a;
    for i in n { for j in 4 { es.fpx[at + i * 4 + j] = v[j] as f32; } }
    return at;
}
// Puts the picture `top` over the one at `at`.
fn fx_over(es: Es&, at: i64, top: i64, n: i64) {
    for i in n {
        let k = 1.0 - es.fpx[top + i * 4 + 3] as f64;
        for j in 4 { let v = es.fpx[top + i * 4 + j] as f64 + es.fpx[at + i * 4 + j] as f64 * k; es.fpx[at + i * 4 + j] = v as f32; }
    }
}
fn fx_blur(es: Es&, at: i64, w: i64, h: i64, sx: f64, sy: f64) {
    if sx > 0.0 { for y in h { fx_blur_line(es, at + y * w * 4, w, 4, sx); } }
    if sy > 0.0 { for x in w { fx_blur_line(es, at + x * 4, h, w * 4, sy); } }
}
// Blurs n pixels, `step` apart, along themselves.
fn fx_blur_line(es: Es&, at: i64, n: i64, step: i64, sigma: f64) {
    es.acc.clear();
    if sigma < 2.0 {
        let reach = ceil_f(sigma * 3.0) as! i64;
        var total = 0.0;
        for i in reach * 2 + 1 { let d = (i - reach) as f64; let k = m_exp(-d * d / (2.0 * sigma * sigma)); es.acc.push(k); total += k; }
        let t = es.acc.len;
        for i in n { for j in 4 { let v = es.fpx[at + i * step + j] as f64; es.acc.push(v); } }
        for i in n { for j in 4 {
            var s = 0.0;
            for k in max(-reach, -i)..min(reach, n - 1 - i) + 1 { s += es.acc[k + reach] * es.acc[t + (i + k) * 4 + j]; }
            es.fpx[at + i * step + j] = (s / total) as f32;
        } }
        return;
    }
    // three times an average is near enough, and as fast for any size
    let d = floor(sigma * 3.0 * 2.5066282746310002 / 4.0 + 0.5) as! i64;
    for i in n * 8 { es.acc.push(0.0); }
    for j in 4 {
        for i in n { es.acc[i] = es.fpx[at + i * step + j] as f64; }
        for turn in 3 {
            var lo = d / 2; var hi = d - lo - 1;
            if d % 2 == 0 { if turn == 0 { lo = d / 2; hi = d / 2 - 1; } else if turn == 1 { lo = d / 2 - 1; hi = d / 2; } else { lo = d / 2; hi = d / 2; } }
            let many = (lo + hi + 1) as f64;
            var sum = 0.0;
            for i in min(hi, n) { sum += es.acc[i]; }
            for i in n {
                if i + hi < n { sum += es.acc[i + hi]; }
                es.acc[n + i] = sum / many;
                if i - lo >= 0 { sum -= es.acc[i - lo]; }
            }
            for i in n { es.acc[i] = es.acc[n + i]; }
        }
        for i in n { es.fpx[at + i * step + j] = max(0.0, es.acc[i]) as f32; }
    }
}
// The most (or the least) of the pixels within r along a line, for each.
fn fx_spread(es: Es&, from: i64, at: i64, w: i64, h: i64, r: i64, across: bool, grow: bool) {
    for y in h { for x in w { for j in 4 {
        var v = if grow { 0.0 } else { 1.0e9 };
        let i = if across { x } else { y };
        let n = if across { w } else { h };
        if !grow && (i - r < 0 || i + r >= n) { v = 0.0; }
        for k in max(0, i - r)..min(n, i + r + 1) {
            let q = es.fpx[from + (if across { y * w + k } else { k * w + x }) * 4 + j] as f64;
            if grow { v = max(v, q); } else { v = min(v, q); }
        }
        es.fpx[at + (y * w + x) * 4 + j] = v as f32;
    } } }
}
fn fx_transfer(es: Es&, e: i64, n: i64, lin: bool) -> i64 {
    let from = fx_input(es, e, "in", n, lin);
    let at = fx_copy(es, from, n);
    var kind: i64[4] = [0; 4]; var lo: i64[4] = [0; 4]; var many: i64[4] = [0; 4];
    let mark = es.fxn.len;
    var c = es.nodes[e].first;
    while c >= 0 {
        if es.nodes[c].kind == NK_ELEMENT {
            var j: i64 = -1;
            if svg_is(es, c, "feFuncR") { j = 0; } else if svg_is(es, c, "feFuncG") { j = 1; } else if svg_is(es, c, "feFuncB") { j = 2; } else if svg_is(es, c, "feFuncA") { j = 3; }
            if j >= 0 {
                lo[j] = es.fxn.len;
                if fx_says(es, c, "type", "table") { kind[j] = 1; many[j] = fx_nums(es, c, "tableValues"); }
                else if fx_says(es, c, "type", "discrete") { kind[j] = 2; many[j] = fx_nums(es, c, "tableValues"); }
                else if fx_says(es, c, "type", "linear") { kind[j] = 3; let a = fx_num(es, c, "slope", 1.0); let b = fx_num(es, c, "intercept", 0.0); es.fxn.push(a); es.fxn.push(b); }
                else if fx_says(es, c, "type", "gamma") { kind[j] = 4; let a = fx_num(es, c, "amplitude", 1.0); let b = fx_num(es, c, "exponent", 1.0); let d = fx_num(es, c, "offset", 0.0); es.fxn.push(a); es.fxn.push(b); es.fxn.push(d); }
                else { kind[j] = 0; }
                if kind[j] < 3 && many[j] == 0 { kind[j] = 0; }
            }
        }
        c = es.nodes[c].next;
    }
    for i in n {
        let o = at + i * 4;
        let a = es.fpx[o + 3] as f64;
        var v: f64[4] = [0.0; 4];
        if a > 0.0 { for j in 3 { v[j] = min(1.0, es.fpx[o + j] as f64 / a); } }
        v[3] = a;
        for j in 4 {
            let k = kind[j];
            if k == 0 { continue; }
            let q = lo[j];
            let x = v[j];
            var y = x;
            if k == 1 { let m = many[j] - 1; let s = min(m, floor(x * (m as f64)) as! i64); if s >= m { y = es.fxn[q + m]; } else { y = es.fxn[q + s] + (x * (m as f64) - (s as f64)) * (es.fxn[q + s + 1] - es.fxn[q + s]); } }
            else if k == 2 { let s = min(many[j] - 1, floor(x * (many[j] as f64)) as! i64); y = es.fxn[q + s]; }
            else if k == 3 { y = es.fxn[q] * x + es.fxn[q + 1]; }
            else { y = es.fxn[q] * m_pow(x, es.fxn[q + 1]) + es.fxn[q + 2]; }
            v[j] = max(0.0, min(1.0, y));
        }
        for j in 3 { es.fpx[o + j] = (v[j] * v[3]) as f32; }
        es.fpx[o + 3] = v[3] as f32;
    }
    es.fxn.resize(mark);
    return at;
}
fn fx_convolve(es: Es&, e: i64, p: FxR, w: i64, h: i64, lin: bool) -> i64 {
    let n = w * h;
    let from = fx_input(es, e, "in", n, lin);
    let ox, oy = fx_two(es, e, "order", 3.0);
    let cw = ox as! i64; let ch = oy as! i64;
    let mark = es.fxn.len;
    let k = fx_nums(es, e, "kernelMatrix");
    if cw < 1 || ch < 1 || k != cw * ch { es.fxn.resize(mark); let c = fx_copy(es, from, n); return c; }
    var sum = 0.0;
    for j in k { sum += es.fxn[mark + j]; }
    let div0 = fx_num(es, e, "divisor", 0.0);
    let div = if div0 != 0.0 { div0 } else if sum != 0.0 { sum } else { 1.0 };
    let bias = fx_num(es, e, "bias", 0.0);
    let tx = fx_num(es, e, "targetX", floor(ox / 2.0)) as! i64; let ty = fx_num(es, e, "targetY", floor(oy / 2.0)) as! i64;
    let keep = fx_says(es, e, "preserveAlpha", "true");
    let none = fx_says(es, e, "edgeMode", "none"); let wrap = fx_says(es, e, "edgeMode", "wrap");
    let at = fx_new(es, n);
    for y in p.y0..p.y1 { for x in p.x0..p.x1 {
        var s: f64[4] = [0.0; 4];
        for j in ch { for i in cw {
            let m = es.fxn[mark + (ch - 1 - j) * cw + cw - 1 - i];
            var sx = x - tx + i; var sy = y - ty + j;
            if sx < p.x0 || sx >= p.x1 || sy < p.y0 || sy >= p.y1 {
                if none { continue; }
                if wrap { let pw = p.x1 - p.x0; let ph = p.y1 - p.y0; sx = p.x0 + ((sx - p.x0) % pw + pw) % pw; sy = p.y0 + ((sy - p.y0) % ph + ph) % ph; }
                else { sx = max(p.x0, min(p.x1 - 1, sx)); sy = max(p.y0, min(p.y1 - 1, sy)); }
            }
            let o = from + (sy * w + sx) * 4;
            let a = es.fpx[o + 3] as f64;
            for c in 4 { var v = es.fpx[o + c] as f64; if keep && c < 3 { v = if a > 0.0 { v / a } else { 0.0 }; } s[c] += v * m; }
        } }
        let o = (y * w + x) * 4;
        var a = max(0.0, min(1.0, s[3] / div + bias));
        if keep { a = es.fpx[from + o + 3] as f64; }
        for c in 3 {
            var v = s[c] / div + bias * a;
            if keep { v = max(0.0, min(1.0, s[c] / div + bias)) * a; }
            es.fpx[at + o + c] = max(0.0, min(a, v)) as f32;
        }
        es.fpx[at + o + 3] = a as f32;
    } }
    es.fxn.resize(mark);
    return at;
}
// Light on what is as high as a picture is opaque.
fn fx_light(es: Es&, e: i64, p: FxR, w: i64, h: i64, ux: f64, uy: f64, lin: bool) -> i64 {
    let n = w * h;
    let from = fx_input(es, e, "in", n, lin);
    let at = fx_new(es, n);
    let shiny = svg_is(es, e, "feSpecularLighting");
    let scale = fx_num(es, e, "surfaceScale", 1.0);
    let kd = fx_num(es, e, if shiny { "specularConstant" } else { "diffuseConstant" }, 1.0);
    let power = max(1.0, min(128.0, fx_num(es, e, "specularExponent", 1.0)));
    let c = fx_color(es, e, "lighting-color", "lighting-nothing", 0xFFFFFFFF);
    var col: f64[3] = [0.0; 3];
    for j in 3 { let q = ((c >> (24 - j * 8)) & 255) as f64 / 255.0; col[j] = if lin { to_linear(q) } else { q }; }
    var l: i64 = -1;
    var k = es.nodes[e].first;
    while k >= 0 { if es.nodes[k].kind == NK_ELEMENT && (svg_is(es, k, "feDistantLight") || svg_is(es, k, "fePointLight") || svg_is(es, k, "feSpotLight")) { l = k; } k = es.nodes[k].next; }
    if l < 0 { return at; }
    let far = svg_is(es, l, "feDistantLight"); let spot = svg_is(es, l, "feSpotLight");
    let az = fx_num(es, l, "azimuth", 0.0) * D_PI / 180.0; let el = fx_num(es, l, "elevation", 0.0) * D_PI / 180.0;
    let gx = fx_num(es, l, "x", 0.0) * ux + es.flt.tx; let gy = fx_num(es, l, "y", 0.0) * uy + es.flt.ty; let gz = fx_num(es, l, "z", 0.0) * sqrt(abs_f(ux * uy));
    var ax = fx_num(es, l, "pointsAtX", 0.0) * ux + es.flt.tx - gx; var ay = fx_num(es, l, "pointsAtY", 0.0) * uy + es.flt.ty - gy; var az_ = fx_num(es, l, "pointsAtZ", 0.0) * sqrt(abs_f(ux * uy)) - gz;
    let al = sqrt(ax * ax + ay * ay + az_ * az_);
    if al > 0.0 { ax /= al; ay /= al; az_ /= al; }
    let cone = fx_num(es, l, "limitingConeAngle", 1000.0);
    let focus = fx_num(es, l, "specularExponent", 1.0);
    let edge = m_cos(min(90.0, abs_f(cone)) * D_PI / 180.0);
    for y in p.y0..p.y1 { for x in p.x0..p.x1 {
        var a: f64[9] = [0.0; 9];
        for j in 3 { for i in 3 {
            let sx = max(p.x0, min(p.x1 - 1, x + i - 1)); let sy = max(p.y0, min(p.y1 - 1, y + j - 1));
            a[j * 3 + i] = es.fpx[from + (sy * w + sx) * 4 + 3] as f64;
        } }
        let nx0 = 0.0 - scale * (a[2] + 2.0 * a[5] + a[8] - a[0] - 2.0 * a[3] - a[6]) / 4.0;
        let ny0 = 0.0 - scale * (a[6] + 2.0 * a[7] + a[8] - a[0] - 2.0 * a[1] - a[2]) / 4.0;
        let nl = sqrt(nx0 * nx0 + ny0 * ny0 + 1.0);
        var lx = m_cos(az) * m_cos(el); var ly = m_sin(az) * m_cos(el); var lz = m_sin(el);
        if !far {
            lx = gx - (x as f64); ly = gy - (y as f64); lz = gz - scale * a[4];
            let ll = sqrt(lx * lx + ly * ly + lz * lz);
            if ll > 0.0 { lx /= ll; ly /= ll; lz /= ll; }
        }
        var lit = 1.0;
        if spot {
            let d = 0.0 - (lx * ax + ly * ay + lz * az_);
            if d <= 0.0 || cone < 999.0 && d < edge { lit = 0.0; } else { lit = m_pow(d, focus); }
        }
        var v = 0.0;
        if shiny {
            let hx = lx; let hy = ly; let hz = lz + 1.0;
            let hl = sqrt(hx * hx + hy * hy + hz * hz);
            let d = if hl > 0.0 { (nx0 * hx + ny0 * hy + hz) / (nl * hl) } else { 0.0 };
            if d > 0.0 { v = kd * m_pow(d, power) * lit; }
        } else { v = kd * max(0.0, (nx0 * lx + ny0 * ly + lz) / nl) * lit; }
        let o = at + (y * w + x) * 4;
        var most = 0.0;
        for j in 3 { let q = max(0.0, min(1.0, v * col[j])); most = max(most, q); es.fpx[o + j] = q as f32; }
        es.fpx[o + 3] = (if shiny { most } else { 1.0 }) as f32;
    } }
    return at;
}
// ------------------------------------------------------------------ noise
fn noise_next(s: i64) -> i64 { var r = 16807 * (s % 127773) - 2836 * (s / 127773); if r <= 0 { r += 2147483647; } return r; }
// The lattice, in es.fx_grid (for each of four channels two numbers a place) and es.fx_perm.
fn noise_start(es: Es&, seed0: i64) {
    var seed = seed0;
    if seed <= 0 { seed = -(seed % 2147483646) + 1; }
    if seed > 2147483646 { seed = 2147483646; }
    es.fx_perm.clear();
    es.fx_grid.clear();
    es.fx_perm.resize(514, 0);
    es.fx_grid.resize(514 * 8, 0.0);
    for k in 4 {
        for i in 256 {
            es.fx_perm[i] = i;
            var g: f64[2] = [0.0; 2];
            for j in 2 { seed = noise_next(seed); g[j] = ((seed % 512 - 256) as f64) / 256.0; }
            let s = sqrt(g[0] * g[0] + g[1] * g[1]);
            for j in 2 { es.fx_grid[(i * 4 + k) * 2 + j] = g[j] / s; }
        }
    }
    var i: i64 = 255;
    while i > 0 {
        let k = es.fx_perm[i];
        seed = noise_next(seed);
        let j = seed % 256;
        es.fx_perm[i] = es.fx_perm[j];
        es.fx_perm[j] = k;
        i -= 1;
    }
    for i in 258 { es.fx_perm[256 + i] = es.fx_perm[i]; for k in 8 { es.fx_grid[(256 + i) * 8 + k] = es.fx_grid[i * 8 + k]; } }
}
fn noise_at(es: const Es&, k: i64, x: f64, y: f64, wx: i64, wy: i64, ww: i64, wh: i64) -> f64 {
    let tx = x + 4096.0; let ty = y + 4096.0;
    var bx0 = floor(tx) as! i64; var by0 = floor(ty) as! i64;
    var bx1 = bx0 + 1; var by1 = by0 + 1;
    let rx0 = tx - floor(tx); let ry0 = ty - floor(ty);
    let rx1 = rx0 - 1.0; let ry1 = ry0 - 1.0;
    if ww > 0 { if bx0 >= wx { bx0 -= ww; } if bx1 >= wx { bx1 -= ww; } if by0 >= wy { by0 -= wh; } if by1 >= wy { by1 -= wh; } }
    bx0 &= 255; bx1 &= 255; by0 &= 255; by1 &= 255;
    let i = es.fx_perm[bx0]; let j = es.fx_perm[bx1];
    let b00 = es.fx_perm[i + by0]; let b10 = es.fx_perm[j + by0]; let b01 = es.fx_perm[i + by1]; let b11 = es.fx_perm[j + by1];
    let sx = rx0 * rx0 * (3.0 - 2.0 * rx0); let sy = ry0 * ry0 * (3.0 - 2.0 * ry0);
    let u0 = rx0 * es.fx_grid[(b00 * 4 + k) * 2] + ry0 * es.fx_grid[(b00 * 4 + k) * 2 + 1];
    let v0 = rx1 * es.fx_grid[(b10 * 4 + k) * 2] + ry0 * es.fx_grid[(b10 * 4 + k) * 2 + 1];
    let u1 = rx0 * es.fx_grid[(b01 * 4 + k) * 2] + ry1 * es.fx_grid[(b01 * 4 + k) * 2 + 1];
    let v1 = rx1 * es.fx_grid[(b11 * 4 + k) * 2] + ry1 * es.fx_grid[(b11 * 4 + k) * 2 + 1];
    let a = u0 + sx * (v0 - u0); let b = u1 + sx * (v1 - u1);
    return a + sy * (b - a);
}
fn fx_noise(es: Es&, e: i64, p: FxR, w: i64, n: i64) -> i64 {
    let at = fx_new(es, n);
    let seed = fx_num(es, e, "seed", 0.0);
    noise_start(es, (if seed < 0.0 { ceil_f(seed) } else { floor(seed) }) as! i64);
    var fx, fy = fx_two(es, e, "baseFrequency", 0.0);
    if fx < 0.0 || fy < 0.0 { return at; }
    let many = max(0, min(10, fx_num(es, e, "numOctaves", 1.0) as! i64));
    let fractal = fx_says(es, e, "type", "fractalNoise");
    let stitch = fx_says(es, e, "stitchTiles", "stitch");
    let b = es.flt;
    let tw = ((p.x1 - p.x0) as f64) / b.kx; let th = ((p.y1 - p.y0) as f64) / b.ky;
    var ww: i64 = 0; var wh: i64 = 0;
    if stitch {
        if fx != 0.0 { let lo = floor(tw * fx) / tw; let hi = ceil_f(tw * fx) / tw; fx = if lo > 0.0 && fx / lo < hi / fx { lo } else { hi }; }
        if fy != 0.0 { let lo = floor(th * fy) / th; let hi = ceil_f(th * fy) / th; fy = if lo > 0.0 && fy / lo < hi / fy { lo } else { hi }; }
        ww = r0(tw * fx) as! i64; wh = r0(th * fy) as! i64;
    }
    for y in p.y0..p.y1 { for x in p.x0..p.x1 {
        let ux = ((x as f64) - b.tx) / b.kx; let uy = ((y as f64) - b.ty) / b.ky;
        var q: f64[4] = [0.0; 4];
        for k in 4 {
            var s = 0.0;
            var vx = ux * fx; var vy = uy * fy;
            var ratio = 1.0;
            var sw = ww; var sh = wh;
            var mx = 4096 + ww; var my = 4096 + wh;
            for o in many {
                let v = noise_at(es, k, vx, vy, mx, my, sw, sh);
                s += (if fractal { v } else { abs_f(v) }) / ratio;
                vx *= 2.0; vy *= 2.0; ratio *= 2.0;
                if stitch { sw *= 2; sh *= 2; mx = 2 * mx - 4096; my = 2 * my - 4096; }
            }
            q[k] = max(0.0, min(1.0, if fractal { (s + 1.0) / 2.0 } else { s }));
        }
        let i = at + (y * w + x) * 4;
        for k in 3 { es.fpx[i + k] = (q[k] * q[3]) as f32; }
        es.fpx[i + 3] = q[3] as f32;
    } }
    return at;
}
