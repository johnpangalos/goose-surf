// Vertical writing contexts run the same inline, block, column and grid
// algorithms in logical coordinates. Exchange the physical properties for
// the duration of layout, then put the resulting rectangles in screen axes.
import ks_layout;

fn writing_axis(mode: i64) -> i64 {
    if mode == W_VERTICAL_RL { return -1; }
    if mode == W_VERTICAL_LR { return 1; }
    return 0;
}
fn document_axis(es: const Es&, r: i64) -> i64 {
    let x = es.boxes[r];
    let direct = writing_axis(s_kw(es, x.st, X_WRITING_MODE));
    if direct != 0 || es.nodes[x.node].name != A_HTML { return direct; }
    var c = x.first;
    while c >= 0 {
        let q = es.boxes[c];
        if q.node >= 0 && es.nodes[q.node].name == A_BODY { return writing_axis(s_kw(es, q.st, X_WRITING_MODE)); }
        c = q.next;
    }
    return 0;
}
fn axis_pair(es: Es&, a: i64, b: i64) {
    let temp = es.cvals[a];
    es.cvals[a] = es.cvals[b];
    es.cvals[b] = temp;
}
fn axis_style(es: Es&, v: i64, back: bool, restore: bool) {
    axis_pair(es, v + X_WIDTH, v + X_HEIGHT);
    axis_pair(es, v + X_MIN_WIDTH, v + X_MIN_HEIGHT);
    axis_pair(es, v + X_MAX_WIDTH, v + X_MAX_HEIGHT);
    axis_pair(es, v + X_OVERFLOW_X, v + X_OVERFLOW_Y);
    for group in FLOW_GROUPS {
        let at = v + group;
        if back {
            let z = if restore { 3 } else { 1 };
            let tmp = es.cvals[at];
            es.cvals[at] = es.cvals[at + z];
            es.cvals[at + z] = es.cvals[at + 2];
            es.cvals[at + 2] = es.cvals[at + 4 - z];
            es.cvals[at + 4 - z] = tmp;
        } else {
            axis_pair(es, at, at + 3);
            axis_pair(es, at + 1, at + 2);
        }
    }
}
fn axis_enter(es: Es&, st: i64, back: bool) {
    if st < 0 { return; }
    let v = es.styles[st].values;
    // Anonymous boxes and siblings may share a value array.
    let mode = es.cvals[v + X_WRITING_MODE];
    if mode.k == CV_KW && mode.s == W_HORIZONTAL_TB { return; }
    es.axis_styles.push(AxisStyles { at: v, mode: mode });
    es.cvals[v + X_WRITING_MODE] = cv_kw(W_HORIZONTAL_TB);
    axis_style(es, v, back, false);
}
fn axis_leave(es: Es&, back: bool, mark: i64) {
    for i in mark..es.axis_styles.len {
        let s = es.axis_styles[i];
        es.cvals[s.at + X_WRITING_MODE] = s.mode;
        axis_style(es, s.at, back, true);
    }
    es.axis_styles.resize(mark);
}
fn axis_start(pos: f64, length: f64, span: f64, back: bool) -> f64 {
    if back { return span - pos - length; }
    return pos;
}
fn axis_box(es: Es&, b: i64, span: f64, back: bool) {
    let x = es.boxes[b];
    // Fragments on this line are relative to the line container. Inline
    // descendants have zero size and inherit its origin during placement.
    for i in x.f0..x.f0 + x.fn_ {
        let f = es.frags[i];
        let left = axis_start(f.y, f.h, x.h, back);
        es.frags[i].x = left; es.frags[i].y = f.x;
        es.frags[i].w = f.h; es.frags[i].h = f.w;
        es.frags[i].base = left + f.h - (f.base - f.y);
    }
    for i in x.sl..x.sl + x.sl_n {
        let s = es.slices[i];
        es.slices[i] = Slice { x: axis_start(s.y, s.h, x.h, back), y: s.x, w: s.h, h: s.w, off: axis_start(s.off, s.h, s.all, back), all: s.all };
    }
    es.boxes[b].vertical_stack = true;
    es.boxes[b].x = axis_start(x.y, x.h, span, back); es.boxes[b].y = x.x;
    es.boxes[b].w = x.h; es.boxes[b].h = x.w;
    es.boxes[b].sw = x.sh; es.boxes[b].sh = x.sw;
    es.boxes[b].mt = x.ml; es.boxes[b].mb = x.mr;
    es.boxes[b].ml = if back { x.mb } else { x.mt }; es.boxes[b].mr = if back { x.mt } else { x.mb };
    es.boxes[b].pt = x.pl; es.boxes[b].pb = x.pr;
    es.boxes[b].pl = if back { x.pb } else { x.pt }; es.boxes[b].pr = if back { x.pt } else { x.pb };
    es.boxes[b].bt = x.bl; es.boxes[b].bb = x.br;
    es.boxes[b].bl = if back { x.bb } else { x.bt }; es.boxes[b].br = if back { x.bt } else { x.bb };
    es.boxes[b].b0 = x.w / 2.0; es.boxes[b].b1 = x.w / 2.0;
    es.boxes[b].sux = axis_start(x.suy, 0.0, span, back);
    es.boxes[b].suy = x.sux;
    es.boxes[b].cdy = 0.0;
}
recursive fn lay_vertical_root(es: Es&, r: i64, back: bool) {
    let mark = es.axis_styles.len;
    for i in es.boxes.len { axis_enter(es, es.boxes[i].st, back); }
    // The body's writing mode can be propagated to a horizontal html.
    let st = es.boxes[r].st;
    let root = es.styles[st].values;
    let propagated = es.axis_styles.len == mark || es.axis_styles[mark].at != root;
    if propagated { axis_style(es, root, back, false); }
    es.axis_box = r;
    es.axis_lr = !back;
    box_edges(es, r, es.vh);
    let bw = block_width(es, r, es.vh);
    lay(es, r, bw, -1.0, es.vw);
    es.axis_box = -1;
    es.axis_lr = false;
    if propagated { axis_style(es, root, back, true); }
    axis_leave(es, back, mark);
    axis_close_subtree(es, r, es.vw, back);
    // Transforms, scroll offsets and fixed positions use physical axes.
    layout_place(es);
}

// An orthogonal child establishes its own formatting context. Its available
// inline size comes from the parent's block axis, falling back to the initial
// containing block when that size is indefinite.
fn vertical_context(es: const Es&, b: i64) -> bool {
    let kind = es.boxes[b].kind;
    if es.boxes[b].anon || (kind != BX_BLOCK && kind != BX_GRID && kind != BX_FLEX) { return false; }
    let mode = s_kw(es, es.boxes[b].st, X_WRITING_MODE);
    if writing_axis(mode) == 0 { return false; }
    // Mixed subgrids still take their track lengths from the containing
    // grid's physical axes, including across another writing-mode change.
    if kind != BX_GRID { return true; }
    return parallel_grid(es, b, mode);
}
recursive fn parallel_grid(es: const Es&, b: i64, mode: i64) -> bool {
    var c = es.boxes[b].first;
    while c >= 0 {
        let item = es.boxes[c];
        if !item.anon && s_kw(es, item.st, X_WRITING_MODE) != mode { return false; }
        if item.kind == BX_GRID && !parallel_grid(es, c, mode) { return false; }
        c = item.next;
    }
    return true;
}
recursive fn axis_open_subtree(es: Es&, b: i64, back: bool) {
    axis_enter(es, es.boxes[b].st, back);
    es.boxes[b].lw = -1.0;
    es.boxes[b].imin = -1.0;
    es.boxes[b].imax = -1.0;
    var c = es.boxes[b].first;
    while c >= 0 {
        if es.boxes[c].out < 3 { axis_open_subtree(es, c, back); }
        c = es.boxes[c].next;
    }
}
recursive fn axis_close_subtree(es: Es&, b: i64, span: f64, back: bool) {
    let p = es.boxes[b];
    var c = p.first;
    while c >= 0 {
        let v = es.boxes[c];
        let inner = if p.kind == BX_INLINE { span } else { p.h };
        if v.out < 3 { axis_close_subtree(es, c, inner, back); }
        else {
            es.boxes[c].sux = axis_start(v.suy, 0.0, inner, back);
            es.boxes[c].suy = v.sux;
            if v.garea >= 0 {
                // Stored grid offsets are relative to the padding box.
                // The end inset in the block direction is a coordinate.
                let a = es.gabs[v.garea];
                let owner = es.boxes[a.box];
                let after = if a.d > -0.5e9 { owner.h - owner.bt - owner.bb - a.d } else { 0.0 };
                es.gabs[v.garea] = GAbs {
                    box: a.box, col: a.row, row: a.col,
                    l: if back { after } else { a.t }, r: if back { a.t } else { after },
                    t: a.l, d: owner.w - owner.bl - owner.br - a.r,
                };
            }
        }
        c = v.next;
    }
    axis_box(es, b, span, back);
    es.boxes[b].lw = -1.0;
    es.boxes[b].imin = -1.0;
    es.boxes[b].imax = -1.0;
}
recursive fn vertical_size(es: Es&, b: i64, bw: f64, bh: f64, cbh: f64) -> f64 {
    let x = es.boxes[b];
    let back = s_kw(es, x.st, X_WRITING_MODE) == W_VERTICAL_RL;
    let ih = es.ih;
    var h = bh;
    if h < 0.0 { h = height_prop(es, b, X_HEIGHT, cbh); }
    if h < 0.0 && b == es.stretch_box { h = es.stretch_h; }
    let ratio = aspect_of(es, b);
    if h < 0.0 && ratio > 0.0 && bw >= 0.0 {
        h = if border_sized(es, b) { bw / ratio } else { max(0.0, bw - hedge(es, b)) / ratio + vedge(es, b) };
    }
    let avail = if cbh >= 0.0 { cbh } else { es.vh };
    let outer = es.axis_box;
    let was_lr = es.axis_lr;
    es.axis_box = b;
    es.axis_lr = !back;
    var old_grid = SubGrid {};
    if x.sub >= 0 {
        old_grid = es.subs[x.sub];
        let g = old_grid;
        es.subs[x.sub] = SubGrid { c: g.r, r: g.c, cs: g.rs, rs: g.cs, ct: g.rt, rt: g.ct, n0: g.n0, n1: g.n1 };
    }
    let mark = es.axis_styles.len;
    axis_open_subtree(es, b, back);
    box_edges(es, b, avail);
    es.ih = bw;
    if h < 0.0 { h = fit_width(es, b, cbh, avail - x.mt - x.mb); }
    else { h = clamp_w(es, b, h, avail); }
    lay(es, b, h, bw, -1.0);
    es.ih = ih;
    es.axis_box = outer;
    es.axis_lr = was_lr;
    if x.sub >= 0 { es.subs[x.sub] = old_grid; }
    let natural = es.boxes[b].h;
    axis_leave(es, back, mark);
    axis_close_subtree(es, b, 0.0, back);
    // Outer dimensions, margins and the inline baseline are physical again.
    es.boxes[b].x = x.x; es.boxes[b].y = x.y;
    es.boxes[b].sux = x.sux; es.boxes[b].suy = x.suy;
    es.boxes[b].mt = x.mt; es.boxes[b].mr = x.mr; es.boxes[b].mb = x.mb; es.boxes[b].ml = x.ml;
    es.boxes[b].mbo = x.mb;
    es.boxes[b].b0 = -1.0; es.boxes[b].b1 = -1.0;
    es.boxes[b].lw = bw; es.boxes[b].lh = bh; es.boxes[b].lc = cbh;
    return natural;
}

// Overflow on a reversed physical axis extends toward decreasing offsets.
// Stop at a descendant clip just as for rightward and downward overflow.
recursive fn reverse_edge(es: const Es&, b: i64, horiz: bool) -> f64 {
    let x = es.boxes[b];
    var edge = if horiz { x.ax + x.bl } else { x.ay + x.bt };
    for i in x.f0..x.f0 + x.fn_ {
        let f = es.frags[i];
        let q = es.boxes[f.box];
        if f.k == 1 { edge = min(edge, if horiz { q.ax + f.x } else { q.ay + f.y }); }
    }
    var c = x.first;
    while c >= 0 {
        let child = es.boxes[c];
        if child.out != 4 && child.kind != BX_TEXT && child.kind != BX_BR {
            if child.kind != BX_INLINE { edge = min(edge, if horiz { child.ax } else { child.ay }); }
            if !clips_content(es, c) && child.kind != BX_REPL && child.kind != BX_INLINE {
                edge = min(edge, reverse_edge(es, c, horiz));
            }
        }
        c = child.next;
    }
    return edge;
}
