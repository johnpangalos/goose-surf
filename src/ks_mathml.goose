// MathML Core: the boxes of a formula and where each of their children goes.
import ks_layout;
import ks_paint;

const MK_ROW: i64 = 1;
const MK_FRAC: i64 = 2;
const MK_SUB: i64 = 3;
const MK_SUP: i64 = 4;
const MK_SUBSUP: i64 = 5;
const MK_UNDER: i64 = 6;
const MK_OVER: i64 = 7;
const MK_UNDEROVER: i64 = 8;
const MK_SQRT: i64 = 9;
const MK_ROOT: i64 = 10;
const MK_SPACE: i64 = 11;
const MK_MULTI: i64 = 12;

// What a MathML element lays its children out as; 0 for one that holds text
// like any other block.
fn math_kind(es: const Es&, n: i64) -> i64 {
    if n < 0 || es.nodes[n].ns != 2 { return 0; }
    let nm = es.nodes[n].name;
    if str_eq_ascii(es, nm, "mi") || str_eq_ascii(es, nm, "mn") || str_eq_ascii(es, nm, "mo") || str_eq_ascii(es, nm, "ms") ||
        str_eq_ascii(es, nm, "mtext") || str_eq_ascii(es, nm, "annotation") || str_eq_ascii(es, nm, "annotation-xml") { return 0; }
    if str_eq_ascii(es, nm, "mfrac") { return MK_FRAC; }
    if str_eq_ascii(es, nm, "msub") { return MK_SUB; }
    if str_eq_ascii(es, nm, "msup") { return MK_SUP; }
    if str_eq_ascii(es, nm, "msubsup") { return MK_SUBSUP; }
    if str_eq_ascii(es, nm, "munder") { return MK_UNDER; }
    if str_eq_ascii(es, nm, "mover") { return MK_OVER; }
    if str_eq_ascii(es, nm, "munderover") { return MK_UNDEROVER; }
    if str_eq_ascii(es, nm, "msqrt") { return MK_SQRT; }
    if str_eq_ascii(es, nm, "mroot") { return MK_ROOT; }
    if str_eq_ascii(es, nm, "mspace") { return MK_SPACE; }
    if str_eq_ascii(es, nm, "mmultiscripts") { return MK_MULTI; }
    return MK_ROW;
}

// A child to be placed: its margin box, split at its baseline.
struct MathItem { box: i64 = -1, w: f64 = 0.0, a: f64 = 0.0, d: f64 = 0.0, x: f64 = 0.0, y: f64 = 0.0 }

// The length an attribute of mspace says, or 0.
fn math_attr(es: Es&, b: i64, name: const u8[:]) -> f64 {
    let v = attr_get(es, es.boxes[b].node, atom(es, name));
    if v < 0 { return 0.0; }
    let text = es.strs[v];
    let mark = es.vt.len;
    css_tokens(es, text.start, text.start + text.len);
    var length = 0.0;
    if es.vt.len == mark + 1 {
        let t = es.vt[mark];
        if (t.t == VT_DIM && css_len_unit(t.s)) || (t.t == VT_FUNC && css_is_math(es, t.s)) {
            let st = es.boxes[b].st;
            es.cx_st = st; es.cx_lh = st; es.cx_node = es.styles[st].node;
            length = max(0.0, css_calc_tok(es, t, fs_for(es, st), 0.0));
        }
    }
    es.vt.resize(mark);
    return length;
}

fn math_is_prescripts(es: const Es&, c: i64) -> bool {
    let n = es.boxes[c].node;
    return n >= 0 && !es.boxes[c].anon && es.nodes[n].ns == 2 && str_eq_ascii(es, es.nodes[n].name, "mprescripts");
}

// The arrangement an element with the wrong number of children falls back to.
fn math_arrangement(es: const Es&, b: i64, count: i64) -> i64 {
    let k = math_kind(es, es.boxes[b].node);
    if (k == MK_FRAC || k == MK_SUB || k == MK_SUP || k == MK_UNDER || k == MK_OVER || k == MK_ROOT) && count != 2 { return MK_ROW; }
    if (k == MK_SUBSUP || k == MK_UNDEROVER) && count != 3 { return MK_ROW; }
    if k == MK_MULTI && count == 0 { return MK_ROW; }
    return k;
}

// The radical sign takes this much room before what is under it.
fn math_radical(es: const Es&, st: i64) -> f64 { return max(6.0, s_fs(es, st) * 0.6); }
// How thick the bar of a fraction is.
fn math_rule(es: Es&, b: i64) -> f64 {
    let st = es.boxes[b].st;
    let one = max(1.0, floor(s_fs(es, st) / 16.0));
    let v = attr_get(es, es.boxes[b].node, atom(es, "linethickness"));
    if v < 0 { return one; }
    let text = es.strs[v];
    if text.len == 1 && es.units[text.start] as i64 == '0' { return 0.0; }
    let given = math_attr(es, b, "linethickness");
    return if given > 0.0 { given } else { one };
}

// Columns of scripts: each is a subscript and a superscript, either of which
// may be missing. Those after <mprescripts> go before the base.
fn math_columns(es: const Es&, items: MathItem[>..]&, pre: i64[>..]&, post: i64[>..]&) {
    var before = false;
    var i: i64 = 1;
    while i < items.len {
        if math_is_prescripts(es, items[i].box) { before = true; i += 1; continue; }
        var second: i64 = -1;
        if i + 1 < items.len && !math_is_prescripts(es, items[i + 1].box) { second = i + 1; }
        if before { pre.push(i); pre.push(second); } else { post.push(i); post.push(second); }
        i += if second < 0 { 1 } else { 2 };
    }
}

// Places the measured children, as offsets in the content box. Returns the
// width, what is above the baseline and what is below it.
fn math_arrange(es: Es&, b: i64, items: MathItem[>..]&) -> f64, f64, f64 {
    let st = es.boxes[b].st;
    let fs = s_fs(es, st);
    let axis = fs * 0.25;
    let kind = math_arrangement(es, b, items.len);
    var w = 0.0;
    var a = 0.0;
    var d = 0.0;
    if kind == MK_SPACE {
        return math_attr(es, b, "width"), math_attr(es, b, "height"), math_attr(es, b, "depth");
    }
    if kind == MK_FRAC {
        let rule = math_rule(es, b);
        let gap = max(1.0, fs * 0.08);
        let inner = max(items[0].w, items[1].w);
        w = inner + 2.0;
        let h0 = items[0].a + items[0].d;
        let h1 = items[1].a + items[1].d;
        items[0].x = 1.0 + (inner - items[0].w) / 2.0;
        items[1].x = 1.0 + (inner - items[1].w) / 2.0;
        items[0].y = 0.0;
        items[1].y = h0 + 2.0 * gap + rule;
        a = h0 + gap + rule / 2.0 + axis;
        d = items[1].y + h1 - a;
        return w, a, d;
    }
    if kind == MK_UNDER || kind == MK_OVER || kind == MK_UNDEROVER {
        let under: i64 = if kind == MK_OVER { -1 } else { 1 };
        let over: i64 = if kind == MK_UNDER { -1 } else if kind == MK_OVER { 1 } else { 2 };
        for it in items { w = max(w, it.w); }
        for i in items.len { items[i].x = (w - items[i].w) / 2.0; }
        var y = 0.0;
        if over >= 0 { items[over].y = 0.0; y = items[over].a + items[over].d; }
        items[0].y = y;
        a = y + items[0].a;
        y += items[0].a + items[0].d;
        if under >= 0 { items[under].y = y; y += items[under].a + items[under].d; }
        return w, a, y - a;
    }
    if kind == MK_SUB || kind == MK_SUP || kind == MK_SUBSUP || kind == MK_MULTI {
        var pre: i64[>..] = [];
        var post: i64[>..] = [];
        if kind == MK_SUB { post.push(1); post.push(-1); }
        else if kind == MK_SUP { post.push(-1); post.push(1); }
        else if kind == MK_SUBSUP { post.push(1); post.push(2); }
        else { math_columns(es, items, pre, post); }
        // One height for all the subscripts, and one for the superscripts.
        var down = max(fs * 0.2, items[0].d);
        var up = max(fs * 0.4, items[0].a - fs * 0.45);
        var sub_a = 0.0;
        var sup_d = 0.0;
        var any_sub = false;
        var any_sup = false;
        for side in 2 {
            let len = if side == 0 { pre.len } else { post.len };
            for i in len {
                let at = if side == 0 { pre[i] } else { post[i] };
                if at < 0 { continue; }
                if i % 2 == 0 { sub_a = max(sub_a, items[at].a); any_sub = true; }
                else { sup_d = max(sup_d, items[at].d); any_sup = true; }
            }
        }
        if any_sub { down = max(down, sub_a - fs * 0.5); }
        if any_sup { up = max(up, sup_d + fs * 0.2); }
        // The two never overlap.
        if any_sub && any_sup { down = max(down, sub_a + sup_d - up + 1.0); }
        var x = 0.0;
        var i: i64 = 0;
        while i < pre.len {
            var col = 0.0;
            for j in 2 { if pre[i + j] >= 0 { col = max(col, items[pre[i + j]].w); } }
            for j in 2 {
                let at = pre[i + j];
                if at >= 0 { items[at].x = x + col - items[at].w; items[at].y = if j == 0 { down } else { -up }; }
            }
            x += col;
            i += 2;
        }
        items[0].x = x;
        items[0].y = 0.0;
        x += items[0].w;
        i = 0;
        while i < post.len {
            var col = 0.0;
            for j in 2 {
                let at = post[i + j];
                if at >= 0 { items[at].x = x; items[at].y = if j == 0 { down } else { -up }; col = max(col, items[at].w); }
            }
            x += col;
            i += 2;
        }
        w = x;
        for k in items.len {
            if math_is_prescripts(es, items[k].box) { continue; }
            a = max(a, items[k].a - items[k].y);
            d = max(d, items[k].d + items[k].y);
        }
        // So far y is how far each baseline is below the common one.
        for k in items.len { items[k].y = a + items[k].y - items[k].a; }
        return w, a, d;
    }
    if kind == MK_ROOT {
        // The index is the second child; the radicand is the first.
        let sign = math_radical(es, st);
        let rule = max(1.0, floor(fs / 16.0));
        let gap = max(1.0, fs * 0.1);
        let ih = items[1].a + items[1].d;
        let left = max(0.0, items[1].w - sign * 0.5);
        a = items[0].a + gap + rule;
        d = items[0].d;
        // The index ends 60% of the way up the radical.
        let lift = (a + d) * 0.6 - d;
        a = max(a, lift + ih);
        items[1].x = 0.0;
        items[1].y = a - lift - ih;
        items[0].x = left + sign;
        items[0].y = a - items[0].a;
        return left + sign + items[0].w, a, d;
    }
    for it in items { a = max(a, it.a); d = max(d, it.d); }
    var x = 0.0;
    var top = 0.0;
    if kind == MK_SQRT {
        x = math_radical(es, st);
        if items.len == 0 { a = face_asc(es, style_face(es, st), fs); d = face_desc(es, style_face(es, st), fs); }
        top = max(1.0, fs * 0.1) + max(1.0, floor(fs / 16.0));
        a += top;
    }
    for i in items.len {
        items[i].x = x;
        items[i].y = a - items[i].a;
        x += items[i].w;
    }
    return x, a, d;
}

// The width of a formula, which never wraps.
recursive fn math_intrinsic(es: Es&, b: i64) -> f64 {
    var c = es.boxes[b].first;
    while c >= 0 {
        if es.boxes[c].out == 0 {
            box_edges(es, c, 0.0);
            let _lo, _hi = intrinsic(es, c);
        }
        c = es.boxes[c].next;
    }
    return math_widths(es, b);
}
// The width that the children's widths, just measured, add up to. Heights do
// not bear on any of them.
fn math_widths(es: Es&, b: i64) -> f64 {
    var items: MathItem[>..] = [];
    var c = es.boxes[b].first;
    while c >= 0 {
        if es.boxes[c].out == 0 { items.push(MathItem { box: c, w: max(0.0, bx_imax(es, c) + bx_ml(es, c) + bx_mr(es, c)) }); }
        c = es.boxes[c].next;
    }
    let w, _a, _d = math_arrange(es, b, items);
    return w;
}

// Lays out the children of a math box. Returns the content height.
recursive fn lay_mathml(es: Es&, b: i64, cw: f64) -> f64 {
    var c = es.boxes[b].first;
    while c >= 0 {
        if es.boxes[c].out < 3 {
            box_edges(es, c, cw);
            let w = fit_width(es, c, cw, 1.0e9);
            lay(es, c, w, -1.0, -1.0);
        }
        c = es.boxes[c].next;
    }
    return math_place(es, b, cw);
}
fn math_place(es: Es&, b: i64, cw: f64) -> f64 {
    var items: MathItem[>..] = [];
    let px = inline_origin(es, b);
    let py = bx_bt(es, b) + bx_pt(es, b);
    var c = es.boxes[b].first;
    while c >= 0 {
        if es.boxes[c].out >= 3 { bx_set_sux(es, c, px); bx_set_suy(es, c, py); }
        else {
            let h = es.boxes[c].h;
            var base = bx_b0(es, c);
            // A table is centred on the axis; what has no line sits on the baseline.
            if es.boxes[c].kind == BX_TABLE { base = h / 2.0 + s_fs(es, es.boxes[b].st) * 0.25; }
            else if base < 0.0 { base = h; }
            items.push(MathItem { box: c, w: es.boxes[c].w + bx_ml(es, c) + bx_mr(es, c),
                a: base + bx_mt(es, c), d: h - base + bx_mb(es, c) });
        }
        c = es.boxes[c].next;
    }
    let w, a, d = math_arrange(es, b, items);
    let n = es.boxes[b].node;
    let st = es.boxes[b].st;
    var shift = 0.0;
    let align = s_kw(es, st, X_TEXT_ALIGN);
    // A formula on lines of its own, and a table cell, centre what they hold.
    if str_eq_ascii(es, es.nodes[n].name, "math") && !es.boxes[b].inl { shift = max(0.0, (cw - w) / 2.0); }
    else if str_eq_ascii(es, es.nodes[n].name, "mtd") {
        if align == W_CENTER { shift = max(0.0, (cw - w) / 2.0); }
        else if align == W_RIGHT { shift = max(0.0, cw - w); }
    }
    for it in items {
        let q = it.box;
        es.boxes[q].x = px + shift + it.x + bx_ml(es, q);
        es.boxes[q].y = py + it.y + bx_mt(es, q);
    }
    bx_set_b0(es, b, py + a);
    bx_set_b1(es, b, py + a);
    return max(0.0, a + d);
}

// A rectangle of the document, in the color of what is being painted.
fn math_fill(es: Es&, x0: f64, y0: f64, x1: f64, y1: f64, color: i64) {
    fill_rect(es, dev_x(es, x0), dev_y(es, y0), dev_x(es, x1), dev_y(es, y1), color, 1.0);
}
// A stroke that goes down or up from (x0, y0) to (x1, y1), a pixel at a time.
fn math_stroke(es: Es&, x0: f64, y0: f64, x1: f64, y1: f64, width: f64, color: i64) {
    let steps: i64 = max(1, ceil(max(abs_f(x1 - x0), abs_f(y1 - y0))) as! i64);
    for i in steps {
        let t = (i as f64) / (steps as f64);
        let x = x0 + (x1 - x0) * t;
        let y = y0 + (y1 - y0) * t;
        math_fill(es, x, y, x + width, y + width, color);
    }
}
// The bar of a fraction and the sign of a root.
fn draw_math(es: Es&, b: i64) {
    let q = es.boxes[b];
    let kind = math_kind(es, q.node);
    if kind != MK_FRAC && kind != MK_SQRT && kind != MK_ROOT { return; }
    var first: i64 = -1;
    var count: i64 = 0;
    var c = q.first;
    while c >= 0 {
        if es.boxes[c].out == 0 { if first < 0 { first = c; } count += 1; }
        c = es.boxes[c].next;
    }
    let arranged = math_arrangement(es, b, count);
    if arranged != kind { return; }
    let fs = s_fs(es, q.st);
    let color = s_color_own(es, q.st);
    let left = q.ax + inline_origin(es, b);
    if kind == MK_FRAC {
        let rule = math_rule(es, b);
        if rule <= 0.0 { return; }
        let mid = q.ay + bx_b0(es, b) - fs * 0.25;
        math_fill(es, left, mid - rule / 2.0, q.ax + q.w - bx_br(es, b) - bx_pr(es, b), mid + rule / 2.0, color);
        return;
    }
    let rule = max(1.0, floor(fs / 16.0));
    let sign = math_radical(es, q.st);
    var x = left + sign;
    var top = q.ay + bx_bt(es, b) + bx_pt(es, b);
    let bottom = q.ay + q.h - bx_bb(es, b) - bx_pb(es, b);
    var end = q.ax + q.w - bx_br(es, b) - bx_pr(es, b);
    if first >= 0 { x = q.ax + es.boxes[first].x - bx_ml(es, first); }
    if kind == MK_ROOT { top = q.ay + es.boxes[first].y - max(1.0, fs * 0.1) - rule; }
    math_fill(es, x, top, end, top + rule, color);
    let foot = x - sign * 0.45;
    let knee = top + (bottom - top) * 0.6;
    math_stroke(es, x - sign * 0.95, knee + 1.0, x - sign * 0.75, knee, rule, color);
    math_stroke(es, x - sign * 0.75, knee, foot, bottom - rule, rule * 1.5, color);
    math_stroke(es, foot, bottom - rule, x, top, rule, color);
}
