// View transitions. The page's side (src/web/8-z-transition.js) builds the
// ::view-transition pseudo-elements as elements of a namespace of their own,
// apart from the document's tree. Captured elements are painted into pictures
// that the old and new pseudo-elements show, and not with the page.
import es_core;
import ks_image;
import ks_place;
import ks_draw;
import ks_paint;

// The items of captured box b: es.dl[lo..hi], without the group that carries
// b's own transform.
fn vt_items(es: const Es&, b: i64) -> i64, i64 {
    for i in es.dl.len {
        if es.dl[i].k != DL_CAPTURED || es.dl[i].box != b { continue; }
        let hi = es.dl[i].f as i64;
        var lo = i + 1;
        if lo < hi && es.dl[lo].k == 3 && es.dl[lo].box == b { lo += 1; }
        return lo, hi;
    }
    return 0, 0;
}
// The border box of what is captured of node n, in its own coordinates. Of
// the root element it is the viewport.
fn vt_rect(es: Es&, n: i64) -> Rect, bool {
    if n < 0 { return Rect { x: 0.0, y: 0.0, w: 0.0, h: 0.0 }, false; }
    if n == doc_element(es) { return Rect { x: es.doc_sx, y: es.doc_sy, w: es.vw, h: es.vh }, es.root_box >= 0; }
    let b = es.nodes[n].box as i64;
    if b < 0 || b >= es.boxes.len || es.boxes[b].node != n { return Rect { x: 0.0, y: 0.0, w: 0.0, h: 0.0 }, false; }
    if es.boxes[b].kind == BX_INLINE { return inline_bounds(es, b), true; }
    let q = es.boxes[b];
    return Rect { x: q.ax, y: q.ay, w: q.w, h: q.h }, true;
}
// From b's own coordinates to those of transform `stop`, or the document (-1).
fn vt_matrix(es: Es&, b: i64, stop: i64) -> TForm {
    var m = TForm { parent: -1, clip: 0, a: 1.0, b: 0.0, c: 0.0, d: 1.0, e: 0.0, f: 0.0, g: 0.0, h: 0.0, w: 1.0 };
    var k = bx_tf(es, b);
    while k >= 0 && k != stop {
        let t = es.tforms[k];
        let p = m;
        m.a = t.a * p.a + t.c * p.b + t.e * p.g;
        m.b = t.b * p.a + t.d * p.b + t.f * p.g;
        m.g = t.g * p.a + t.h * p.b + t.w * p.g;
        m.c = t.a * p.c + t.c * p.d + t.e * p.h;
        m.d = t.b * p.c + t.d * p.d + t.f * p.h;
        m.h = t.g * p.c + t.h * p.d + t.w * p.h;
        m.e = t.a * p.e + t.c * p.f + t.e * p.w;
        m.f = t.b * p.e + t.d * p.f + t.f * p.w;
        m.w = t.g * p.e + t.h * p.f + t.w * p.w;
        k = t.parent;
    }
    return m;
}
// Paint items lo..hi, over the page's own background or nothing, into es.lay.
fn vt_paint(es: Es&, lo: i64, hi: i64, paper: bool, x0: f64, y0: f64, k: f64, w: i64, h: i64) {
    let strip = es.strip_cur;
    es.strip_cur = -1;
    let clean = es.fb_clean_bg;
    es.fb_clean_bg = -1;
    let canvas = es.canvas_box;
    es.canvas_box = -1;
    var color: i64 = 0;
    if es.root_box >= 0 {
        let c = canvas_source(es);
        color = s_color(es, es.boxes[c].st, X_BACKGROUND_COLOR);
        if (color & 255) != 0 || sv(es, es.boxes[c].st, X_BACKGROUND_IMAGE).k == CV_STR { es.canvas_box = c; }
    }
    let view = layer_open(es, 0, 0, w, h);
    es.p_x = x0; es.p_y = y0; es.p_s = k;
    // What is behind a frame shows through it.
    if paper && !es.realms[es.shown].framed { fill_rect(es, 0.0, 0.0, w as f64, h as f64, (es.under << 24) | (es.under << 16) | (es.under << 8) | 255, 1.0); }
    if paper && es.canvas_box >= 0 {
        if (color & 255) != 0 { fill_rect(es, 0.0, 0.0, w as f64, h as f64, color, 1.0); }
        if sv(es, es.boxes[es.canvas_box].st, X_BACKGROUND_IMAGE).k == CV_STR {
            let q = es.boxes[es.root_box];
            let all = Shape { x0: 0.0, y0: 0.0, x1: w as f64, y1: h as f64 };
            draw_layers(es, es.canvas_box, es.root_box, all, Rect { x: q.ax, y: q.ay, w: q.w, h: q.h }, true);
        }
    }
    paint_range(es, lo, hi);
    layer_close(es, view);
    es.canvas_box = canvas;
    es.fb_clean_bg = clean;
    es.strip_cur = strip;
}
// Paint captured node n into image `reuse`, or a new one. Returns the image,
// or -1 if nothing shows, and what it covers relative to n's border box.
fn vt_picture(es: Es&, n: i64, reuse: i64, scale: f64) -> i64, Rect {
    let none = Rect { x: 0.0, y: 0.0, w: 0.0, h: 0.0 };
    display_list(es);
    let r, ok = vt_rect(es, n);
    if !ok { return -1, none; }
    let b = es.nodes[n].box as i64;
    let lo, hi = vt_items(es, b);
    if hi <= lo { return -1, none; }
    let root = n == doc_element(es);
    let ti = bx_tf(es, b);
    var x0 = r.x; var y0 = r.y; var x1 = r.x + r.w; var y1 = r.y + r.h;
    if !root {
        es.vt_tight = true;
        x0, y0, x1, y1 = items_bounds(es, lo, hi, ti);
        es.vt_tight = false;
    }
    if x1 <= x0 || y1 <= y0 { return -1, none; }
    var k = scale;
    let m = vt_matrix(es, b, -1);
    if !root {
        // Text is as sharp as it was on the page.
        let big = max(sqrt(m.a * m.a + m.b * m.b), sqrt(m.c * m.c + m.d * m.d));
        if big > 1.0 && big - big == 0.0 { k = scale * min(4.0, big); }
        // Of something large keep a part of three views' size, as near to the
        // viewport as there is something to show.
        if (x1 - x0) * (y1 - y0) * k * k > 16000000.0 || max(x1 - x0, y1 - y0) * k > 16000.0 {
            var ux0 = 1.0e9; var uy0 = 1.0e9; var ux1 = -1.0e9; var uy1 = -1.0e9;
            var seen = true;
            for c in 4 {
                let dx = es.doc_sx + (if c % 2 == 0 { -es.vw } else { es.vw * 2.0 });
                let dy = es.doc_sy + (if c < 2 { -es.vh } else { es.vh * 2.0 });
                let ux, uy, inside = tf_back(m, dx, dy);
                if !inside { seen = false; break; }
                ux0 = min(ux0, ux); uy0 = min(uy0, uy); ux1 = max(ux1, ux); uy1 = max(uy1, uy);
            }
            if seen {
                let wide = ux1 - ux0; let tall = uy1 - uy0;
                x0 = max(x0, min(ux0, x1 - wide)); y0 = max(y0, min(uy0, y1 - tall));
                x1 = min(x1, x0 + wide); y1 = min(y1, y0 + tall);
            }
        }
    }
    x0 = floor(x0 * k) / k; y0 = floor(y0 * k) / k;
    let room = (x1 - x0) * (y1 - y0) * k * k;
    if room > 40000000.0 { k = k * sqrt(40000000.0 / room); }
    let w = max(1, ceil_f((x1 - x0) * k) as! i64);
    let h = max(1, ceil_f((y1 - y0) * k) as! i64);
    if w > 32767 || h > 32767 { return -1, none; }
    vt_paint(es, lo, hi, root, x0, y0, k, w, h);
    let img = img_new(es, w, h, reuse);
    let at = es.imgs[img].at;
    let bytes = w * h * 4;
    es.ipix[at..at + bytes].copy_from(es.lay[0..bytes]);
    return img, Rect { x: x0 - r.x, y: y0 - r.y, w: (w as f64) / k, h: (h as f64) / k };
}
// Bring the pictures of what is still on the page up to date.
fn vt_refresh(es: Es&, scale: f64, only_new: bool) {
    if es.vt_shots.len == 0 { return; }
    // A captured element may hold a transition of its own, whose pictures
    // come first. Those were begun later, or are found by going round again.
    let rounds = if es.vts.len > 1 { 2 } else { 1 };
    for round in rounds {
        var i = es.vt_shots.len;
        while i > 0 {
            i -= 1;
            let s = es.vt_shots[i];
            if s.src < 0 || s.doc != es.doc || only_new && !s.once { continue; }
            es.vt_whole = s.whole;
            let img, ink = vt_picture(es, s.src, s.img, scale);
            es.vt_whole = false;
            es.vt_shots[i].ink = ink;
            es.vt_shots[i].empty = img < 0;
            if img >= 0 && img != s.img { img_drop(es, s.img); es.vt_shots[i].img = img; }
            if s.once && round == rounds - 1 { es.vt_shots[i].src = -1; es.vt_shots[i].once = false; }
        }
    }
}
// The pixels stay until the next collection moves the rest down.
fn img_drop(es: Es&, img: i64) {
    if img < 0 { return; }
    var w: i64 = 0;
    for i in es.img_order.len { let x = es.img_order[i]; if x != img { es.img_order[w] = x; w += 1; } }
    if w == es.img_order.len { return; }
    es.img_order.resize(w);
    // Give back the end of the store at once, since a picture is made for every frame.
    let m = es.imgs[img];
    if m.at + m.room == es.ipix.len { es.ipix.resize(m.at); }
    es.imgs[img] = Img { w: 0, h: 0, at: 0, room: 0 };
    es.img_free.push(img);
}
// Between tasks, take the pictures that a script asked for.
fn vt_take(es: Es&) {
    es.vt_wanted = false;
    for i in es.vt_shots.len {
        if !es.vt_shots[i].once { continue; }
        let r = node_realm(es, es.vt_shots[i].src as i64);
        if es.shown != r { show_realm(es, r); }
        vt_refresh(es, es.dpr, true);
    }
    for r in es.realms.len {
        if es.realms[r].vt_page != -2 || es.realms[r].gone { continue; }
        if es.shown != r { show_realm(es, r); }
        display_list(es);
        let w = max(1, ceil_f(es.vw * es.dpr) as! i64);
        let h = max(1, ceil_f(es.vh * es.dpr) as! i64);
        if w * h > 40000000 { es.realms[r].vt_page = -1; continue; }
        es.vt_whole = true;
        vt_paint(es, 0, es.dl.len, true, es.doc_sx, es.doc_sy, es.dpr, w, h);
        es.vt_whole = false;
        let img = img_new(es, w, h, -1);
        let at = es.imgs[img].at;
        es.ipix[at..at + w * h * 4].copy_from(es.lay[0..w * h * 4]);
        es.realms[r].vt_page = img;
    }
}
// Show the view as it was when the page was stopped.
fn vt_draw_page(es: Es&, w: i64, h: i64) {
    set_clip(es, 0);
    es.cx0 = 0; es.cy0 = 0; es.cx1 = w; es.cy1 = h;
    es.cm_on = false;
    let all = Shape { x0: 0.0, y0: 0.0, x1: w as f64, y1: h as f64 };
    let x = r0(dev_x(es, es.doc_sx)); let y = r0(dev_y(es, es.doc_sy));
    draw_pixels(es, es.realms[es.shown].vt_page, all, x, y, x + r0(es.vw * es.p_s), y + r0(es.vh * es.p_s), 1.0, false);
}
fn vt_forget(es: Es&, i: i64) {
    let last = es.vt_shots.len - 1;
    img_drop(es, es.vt_shots[i].img);
    es.vt_shot_at.remove(es.vt_shots[i].node as i64);
    if i != last {
        es.vt_shots[i] = es.vt_shots[last];
        es.vt_shot_at.insert(es.vt_shots[i].node as i64, i);
    }
    es.vt_shots.pop();
}
// The document of a realm goes away, and with it all of its transitions.
fn vt_end(es: Es&, r: i64) {
    var w: i64 = 0;
    for i in es.vts.len {
        let v = es.vts[i];
        if dict_or(es.doc_realm, v.doc, 0) == r { es.nodes[v.root].parent = -1; } else { es.vts[w] = v; w += 1; }
    }
    es.vts.resize(w);
    var i = es.vt_shots.len;
    while i > 0 {
        i -= 1;
        if dict_or(es.doc_realm, es.vt_shots[i].doc, 0) == r { vt_forget(es, i); }
    }
    img_drop(es, es.realms[r].vt_page);
    es.realms[r].vt_page = -1;
}
fn vt_word(es: const Es&, st: i64, name: i64, tree: i64) -> CVal {
    let v, _owner = style_kept(es, es.cvars[..], es.styles[..], st, [name], false, false);
    if v < 0 || es.cvars[v].val < 0 { return CVal {}; }
    let from = if es.cvars[v].scope >= 0 { es.cvars[v].scope as i64 } else { node_root(es, es.styles[st].node as i64) };
    return if from == tree { CVal { k: CV_STR, s: es.cvars[v].val } } else { CVal {} };
}
// The elements of `scope` that a transition captures, in the order they are
// painted, with what their styles say of it.
fn vt_named(es: Es&, scope: i64, out: i64) {
    display_list(es);
    let word_name = atom(es, "view-transition-name");
    let words = [word_name, atom(es, "view-transition-class"), atom(es, "view-transition-group"), atom(es, "view-transition-scope")];
    var seen: dictionary<i64, i64> = dictionary<i64, i64> {};
    let root = doc_element(es);
    let tree = node_root(es, scope);
    for i in es.dl.len {
        let d = es.dl[i];
        if d.k == 3 || d.k == 4 || d.k == DL_CAPTURED { continue; }
        let b = if d.k == 2 { es.frags[d.f].box as i64 } else { d.box as i64 };
        let q = es.boxes[b];
        if q.anon || q.node < 0 || q.st < 0 || q.kind == BX_TEXT || lb_sl_n(es, q) > 1 { continue; }
        let n = q.node as i64;
        if es.nodes[n].box != b || es.nodes[n].ns == NS_VT { continue; }
        if n != root && n != scope && es.styles[q.st].kept_mask & ((1 as u64) << ((word_name & 63) as u64)) == 0 { continue; }
        if seen.contains(n) { continue; }
        seen.insert(n, 1);
        if n != scope && !node_within(es, scope, n) { continue; }
        // Names, classes and groups of other trees say nothing here.
        let name = vt_word(es, q.st, word_name, tree);
        if n != root && n != scope && (name.k != CV_STR || str_eq_ascii(es, name.s, "none")) { continue; }
        let node = v_node(es, n);
        el_push(es, out, node);
        for w in words {
            let v = vt_word(es, q.st, w, tree);
            el_push(es, out, if v.k == CV_STR { v_str(v.s) } else { v_null() });
        }
    }
}
fn node_within(es: const Es&, scope: i64, n: i64) -> bool {
    var c = n;
    while c >= 0 {
        if c == scope { return true; }
        let p = es.nodes[c].parent as i64;
        c = if p >= 0 { p } else { nd_host(es, c) };
    }
    return false;
}
fn vt_native(es: Es&, id: i64, a0: Val, a1: Val, a2: Val) -> Val {
    if id == 1657 {
        // vtTree(root, scope, styled only): show a tree of pseudo-elements
        // over the scope; without a scope, take it away
        let root = node_of(es, a0);
        let scope = node_of(es, a1);
        if root < 0 { return v_undef(); }
        var w: i64 = 0;
        for i in es.vts.len { let v = es.vts[i]; if v.root != root { es.vts[w] = v; w += 1; } }
        es.vts.resize(w);
        es.nodes[root].parent = scope as i32;
        if scope >= 0 { es.vts.push(VtTree { root: root as i32, scope: scope as i32, doc: es.doc, ghost: truthy(es, a2) }); }
        touch_shown(es);
        return v_undef();
    }
    if id == 1658 { // vtNamed(scope): [element, name, class, group, scope, ...]
        let scope = node_of(es, a0);
        let o = array_new(es);
        if scope >= 0 { vt_named(es, scope, o); }
        return v_obj(o);
    }
    if id == 1659 { // vtHold(element, on): paint it apart from the page, or with it again
        let n = node_of(es, a0);
        if n < 0 { return v_undef(); }
        if truthy(es, a1) { es.vt_caps.insert(n, es.doc); } else { es.vt_caps.remove(n); }
        touch_shown(es);
        return v_undef();
    }
    if id == 1660 {
        // vtBox(element, scope): its size and the matrix that puts it on the scope, by columns
        layout_update(es);
        let n = node_of(es, a0);
        let scope = node_of(es, a1);
        let r, ok = vt_rect(es, n);
        // What is broken into pieces can't take part.
        if !ok || lb_sl_n(es, es.boxes[es.nodes[n].box]) > 1 { return v_null(); }
        let o = array_new(es);
        el_push(es, o, v_num(r.w)); el_push(es, o, v_num(r.h));
        var m = TForm { parent: -1, clip: 0, a: 1.0, b: 0.0, c: 0.0, d: 1.0, e: 0.0, f: 0.0, g: 0.0, h: 0.0, w: 1.0 };
        let sb = if scope >= 0 && scope != doc_element(es) { es.nodes[scope].box as i64 } else { -1 };
        if n != doc_element(es) && n != scope {
            // From where fixed boxes start, inside any space kept for scrollbars.
            var ox = es.doc_sx + es.icb.x; var oy = es.doc_sy + es.icb.y;
            var stop: i64 = -1;
            if sb >= 0 {
                let q = es.boxes[sb];
                stop = bx_tf(es, sb);
                ox = q.ax + lb_bl(es, q); oy = q.ay + lb_bt(es, q);
            }
            m = vt_matrix(es, es.nodes[n].box as i64, stop);
            // from the border box's corner to the scope's
            m.e += m.a * r.x + m.c * r.y;
            m.f += m.b * r.x + m.d * r.y;
            m.w += m.g * r.x + m.h * r.y;
            m.a -= ox * m.g; m.c -= ox * m.h; m.e -= ox * m.w;
            m.b -= oy * m.g; m.d -= oy * m.h; m.f -= oy * m.w;
        } else if sb >= 0 {
            let q = es.boxes[sb];
            m.e = -lb_bl(es, q); m.f = -lb_bt(es, q);
        } else { m.e = -es.icb.x; m.f = -es.icb.y; }
        for v in [m.a, m.b, m.g, m.c, m.d, m.h, m.e, m.f, m.w] { el_push(es, o, v_num(v)); }
        return v_obj(o);
    }
    if id == 1662 { // vtActive(element, its types or null, whether it keeps its size)
        let n = node_of(es, a0);
        if n < 0 { return v_undef(); }
        if truthy(es, a2) {
            layout_update(es);
            let b = es.nodes[n].box as i64;
            if b >= 0 && es.boxes[b].node == n && !es.boxes[b].anon {
                let w = max(0.0, es.boxes[b].w - hedge(es, b)); let h = max(0.0, es.boxes[b].h - vedge(es, b));
                let across = writing_axis(s_kw(es, es.boxes[b].st, X_WRITING_MODE)) != 0;
                es.vt_sized.insert(n, if across { VtSize { across: h, down: w } } else { VtSize { across: w, down: h } });
            }
        } else if es.vt_sized.contains(n) { es.vt_sized.remove(n); }
        if a1.k == VK_STR { es.vt_types.insert(n, atom_units(es, str_units(es, a1.r))); } else { es.vt_types.remove(n); }
        touch_shown(es);
        return v_undef();
    }
    if id == 1663 {
        // vtFreeze(on): once the running task has ended, show the page as it is then
        img_drop(es, es.realms[es.shown].vt_page);
        if truthy(es, a0) { es.realms[es.shown].vt_page = -2; es.vt_wanted = true; }
        else { es.realms[es.shown].vt_page = -1; touch_shown(es); }
        return v_undef();
    }
    if id == 1664 {
        // vtRule(known): do the style sheets have a @view-transition rule, or
        // as far as is known without working the styles out?
        if !truthy(es, a0) && es.style_ver != es.dom_ver { style_update(es); }
        return v_bool(es.has_vt_rule);
    }
    if id == 1665 {
        // vtTaken(pseudo-element): the picture it has, the size of what is in
        // it, and where in that the picture goes. For the next document.
        let at = dict_or(es.vt_shot_at, node_of(es, a0), -1);
        if at < 0 { return v_null(); }
        let s = es.vt_shots[at];
        if s.empty || s.img < 0 { return v_null(); }
        let o = array_new(es);
        for v in [s.img as f64, s.w, s.h, s.ink.x, s.ink.y, s.ink.w, s.ink.h] { el_push(es, o, v_num(v)); }
        return v_obj(o);
    }
    if id == 1666 { // vtGive(pseudo-element, a picture, the numbers from vtTaken)
        let n = node_of(es, a0);
        if n < 0 || a1.k != VK_NUM || a2.k != VK_OBJ || es.vt_shot_at.contains(n) { return v_undef(); }
        var v: f64[7] = [0.0; 7];
        for i in 7 { v[i] = el_get(es, a2.r as i64, i).n; }
        let img = a1.n as! i64;
        es.imgs[img].owner = -1;
        es.vt_shot_at.insert(n, es.vt_shots.len);
        es.vt_shots.push(VtShot { node: n as i32, doc: es.doc, img: img, w: v[1], h: v[2], ink: Rect { x: v[3], y: v[4], w: v[5], h: v[6] } });
        touch_shown(es);
        return v_undef();
    }
    // vtShot(pseudo-element, element, live): the picture it shows, once the
    // running task has ended, or whenever the page is painted. Painting can't
    // happen inside a script. Without an element, it shows none any more.
    // An empty string for `live` puts what is captured in the element in too.
    let n = node_of(es, a0);
    let src = node_of(es, a1);
    if n < 0 { return v_undef(); }
    let had = dict_or(es.vt_shot_at, n, -1);
    if had >= 0 { vt_forget(es, had); }
    if src < 0 { return v_undef(); }
    layout_update(es);
    let r, ok = vt_rect(es, src);
    if !ok { return v_undef(); }
    let shot = VtShot { node: n as i32, src: src as i32, doc: es.doc, w: r.w, h: r.h, empty: true, once: !truthy(es, a2), whole: a2.k == VK_STR };
    if shot.once { es.vt_wanted = true; }
    es.vt_shot_at.insert(n, es.vt_shots.len);
    es.vt_shots.push(shot);
    // The tree that this is for changes too, so there is no need to say it here.
    return v_undef();
}
