// Multi-column layout. The contents are laid out as one tall column, which is
// then cut where it may be and its pieces put side by side.
import ks_layout;

// Where the last of the declarations named in `names` is that a style has, or
// where the one is that it inherits the value of.
fn kept_place(es: Es&, st: i64, names: const i64[:], up: bool) -> i64 {
    var v, owner = style_kept(es, es.cvars[..], es.styles[..], st, names, up, false);
    while v >= 0 && es.cvars[v].val >= 0 && str_is_nocase(es, es.cvars[v].val, "inherit") {
        let parent = es.styles[owner].parent;
        if parent < 0 { return -1; }
        v, owner = style_kept(es, es.cvars[..], es.styles[..], parent, names, up, false);
    }
    return v;
}
// The text of the first of some properties that a style has, though layout
// knows nothing of them, or -1; and which it is.
fn kept_of(es: Es&, st: i64, a: const u8[:], b: const u8[:], c: const u8[:], up: bool) -> i64, i64 {
    let na = atom(es, a);
    let nb = atom(es, b);
    let nc = atom(es, c);
    let v = kept_place(es, st, [na, nb, nc], up);
    if v < 0 { return -1, -1; }
    let x = es.cvars[v];
    return x.val, if x.name == na { 0 } else if x.name == nb { 1 } else { 2 };
}
// Is b laid out in columns?
fn in_columns(es: const Es&, b: i64) -> bool {
    let st = es.boxes[b].st;
    if es.boxes[b].kind != BX_BLOCK || es.boxes[b].anon || st < 0 { return false; }
    return sv(es, st, X_COLUMN_COUNT).k == CV_NUM || es.styles[st].cols;
}
// How many columns a style says, 0 if it doesn't, and how wide, less than 0 if not.
fn columns_said(es: Es&, st: i64) -> i64, f64 {
    var n = s_num(es, st, X_COLUMN_COUNT, 0.0) as! i64;
    var w = -1.0;
    let fs = fs_for(es, st);
    let a, _wa = kept_of(es, st, "column-width", "columns", "-webkit-columns", false);
    let b, _wb = kept_of(es, st, "columns", "-webkit-columns", "-webkit-column-count", false);
    es.cx_st = st; es.cx_lh = st; es.cx_node = es.styles[st].node;
    for s, k in [a, b] {
        if s < 0 { continue; }
        let x = es.strs[s];
        let mark = es.vt.len;
        css_tokens(es, x.start, x.start + x.len);
        for i in mark..es.vt.len {
            let t = es.vt[i];
            if t.t == VT_CHAR && t.s == '/' { break; }
            if t.t == VT_NUM && t.a > 0.0 && n == 0 && k == 1 { n = t.a as! i64; }
            else if (t.t == VT_DIM || t.t == VT_FUNC || t.t == VT_NUM && t.a == 0.0) && w < 0.0 && k == 0 { w = max(0.0, css_calc_tok(es, t, fs, 0.0)); }
        }
        es.vt.resize(mark);
    }
    return n, w;
}
// How high a style says each row of columns is, less than 0 if it doesn't,
// and whether the columns that don't fit side by side go in further rows.
fn column_rows(es: Es&, st: i64) -> f64, bool {
    let s, k = kept_of(es, st, "column-height", "columns", "-webkit-columns", false);
    var h = -1.0;
    if s >= 0 {
        let x = es.strs[s];
        let mark = es.vt.len;
        css_tokens(es, x.start, x.start + x.len);
        var on = k == 0;
        for i in mark..es.vt.len {
            let t = es.vt[i];
            if t.t == VT_CHAR && t.s == '/' { on = true; }
            else if on && t.t != VT_IDENT { h = max(0.0, css_calc_tok(es, t, fs_for(es, st), 0.0)); }
        }
        es.vt.resize(mark);
    }
    let wrap, w = kept_of(es, st, "column-wrap", "columns", "-webkit-columns", false);
    if wrap >= 0 && w == 0 && str_eq_ascii(es, wrap, "wrap") { return h, true; }
    if wrap >= 0 && w == 0 && str_eq_ascii(es, wrap, "nowrap") { return h, false; }
    return h, h >= 0.0;
}
fn columns_gap(es: Es&, st: i64, cw: f64) -> f64 {
    if s_auto(es, st, X_COLUMN_GAP) { return s_fs(es, st); }
    return s_len(es, st, X_COLUMN_GAP, max(cw, 0.0));
}
fn columns_counted(es: Es&, st: i64) -> bool { let n, _w = columns_said(es, st); return n > 0; }
// How many columns there are and how wide they are.
fn columns_used(es: Es&, st: i64, cw: f64) -> i64, f64 {
    let n, w = columns_said(es, st);
    let gap = columns_gap(es, st, cw);
    if w < 0.0 { let k = max(n, 1); return k, max(0.0, (cw - gap * ((k - 1) as f64)) / (k as f64)); }
    var k = max(1.0, min(1000.0, floor((cw + gap) / max(1.0, w + gap) + 0.0001))) as! i64;
    if n > 0 { k = min(k, n); }
    return k, max(0.0, (cw + gap) / (k as f64) - gap);
}
// The least and the most a box of columns takes, where a column takes lo and hi.
fn columns_intrinsic(es: Es&, b: i64, lo: f64, hi: f64) -> f64, f64 {
    let st = es.boxes[b].st;
    let n, w = columns_said(es, st);
    let gap = columns_gap(es, st, 0.0);
    let k = max(n, 1) as f64;
    if w >= 0.0 { return min(w, lo), max(w, hi) * k + gap * (k - 1.0); }
    return lo * k + gap * (k - 1.0), hi * k + gap * (k - 1.0);
}
fn forces_column(es: Es&, v: i64) -> bool {
    return v >= 0 && (str_eq_ascii(es, v, "column") || str_eq_ascii(es, v, "always") || str_eq_ascii(es, v, "all"));
}
fn avoids_column(es: Es&, v: i64) -> bool {
    return v >= 0 && (str_eq_ascii(es, v, "avoid") || str_eq_ascii(es, v, "avoid-column"));
}
fn says_column(es: Es&, st: i64, a: const u8[:], b: const u8[:], c: const u8[:]) -> bool {
    let s, _w = kept_of(es, st, a, b, c, false);
    return forces_column(es, s);
}
fn column_avoid(es: Es&, st: i64, prop: const u8[:], alias: const u8[:]) -> bool {
    if !es.styles[st].broken { return false; }
    let v, _owner = kept_of(es, st, prop, alias, "", false);
    return avoids_column(es, v);
}
// A forced break on the first or last child belongs to the outer
// sibling boundary. Keep independent fragmentation contexts local.
fn propagates_breaks(es: Es&, b: i64) -> bool {
    let x = es.boxes[b];
    if x.kind != BX_BLOCK || x.ifc || x.inl || x.out != 0 { return false; }
    if x.anon { return true; }
    if x.st < 0 || in_columns(es, b) || column_monolith(es, b) { return false; }
    return contained(es, x.st) & HOLD_LAYOUT == 0;
}
// A kept block contributes one cut unit. Walk down its in-flow edge
// once, since a forced break deeper in the chain outranks an avoid.
fn column_edge_break(es: Es&, b: i64, before: bool, descendants: bool) -> bool, bool {
    var c = b;
    var avoid = false;
    var force = descendants;
    while c >= 0 {
        let q = es.boxes[c];
        if !q.anon && q.st >= 0 && es.styles[q.st].broken {
            let v, _owner = if before { kept_of(es, q.st, "break-before", "-webkit-column-break-before", "", false) }
                else { kept_of(es, q.st, "break-after", "-webkit-column-break-after", "", false) };
            if avoids_column(es, v) { avoid = true; }
            // cut_box handles the box's own request, including
            // suppression at internal boundaries of flex rows.
            if c != b && force && forces_column(es, v) { return avoid, true; }
        }
        if q.ifc || q.kind == BX_FLEX || q.kind == BX_GRID || q.kind == BX_REPL { break; }
        force = force && propagates_breaks(es, c);
        if avoid && !force { break; }
        var child = q.first;
        c = -1;
        while child >= 0 {
            if es.boxes[child].out == 0 {
                c = child;
                if before { break; }
            }
            child = es.boxes[child].next;
        }
    }
    return avoid, false;
}
fn column_edge_avoid(es: Es&, b: i64, before: bool) -> bool {
    let avoid, _force = column_edge_break(es, b, before, false);
    return avoid;
}
fn spans_columns(es: Es&, c: i64) -> bool {
    let x = es.boxes[c];
    if x.anon || x.out != 0 || x.inl || x.kind == BX_TEXT || !es.styles[x.st].broken { return false; }
    let s, _w = kept_of(es, x.st, "column-span", "-webkit-column-span", "column-span", false);
    return s >= 0 && str_eq_ascii(es, s, "all");
}
// A spanner interrupts each enclosing block up to the nearest
// multicol container. Split only the box tree, keeping the pieces
// linked in flow order for DOM geometry. An independent formatting
// context or a transform keeps its descendants in the column.
recursive fn split_column_blocks(es: Es&, b: i64, root: i64) {
    let q = es.boxes[b];
    var run = b;
    var prev: i64 = -1;
    var c = q.first;
    while c >= 0 {
        let child = es.boxes[c];
        if run != b { es.boxes[c].parent = run as i32; }
        if spans_columns(es, c) {
            if b != root {
                let tail = box_new(es, -1, q.node, q.st, BX_BLOCK);
                es.boxes[tail].parent = q.parent;
                es.boxes[tail].first = child.next;
                es.boxes[tail].next = q.next;
                let tail_ext = bx_ext_at(es, tail);
                es.b_ext[tail_ext].column_used = 0.0;
                bx_set_part(es, run, tail);
                es.boxes[run].last = prev as i32;
                if prev < 0 { es.boxes[run].first = -1; }
                else { es.boxes[prev].next = -1; }
                es.boxes[run].next = c as i32;
                es.boxes[c].parent = q.parent;
                es.boxes[c].next = tail as i32;
                run = tail;
                prev = -1;
                c = child.next;
                continue;
            }
        } else if child.kind == BX_BLOCK && !child.ifc && child.first >= 0 && !child.anon &&
                child.out == 0 && !child.inl && !is_bfc(es, c) && !holds_fixed(es, c) &&
                !(child.ext >= 0 && es.b_ext[child.ext].column_used >= 0.0) {
            split_column_blocks(es, c, root);
        }
        prev = c;
        c = es.boxes[c].next;
    }
    es.boxes[run].last = prev as i32;
}
// A size-contained box, a replaced element, or a box occupied
// entirely by one decorated edge has no internal break point.
fn column_monolith(es: Es&, c: i64) -> bool {
    let x = es.boxes[c];
    if !x.anon {
        // An orthogonal lane item has its own block axis.
        if x.parent >= 0 && es.boxes[x.parent].kind == BX_GRID && bx_grid(es, x.parent) >= 0 &&
            es.ginfo[bx_grid(es, x.parent)].fill_x && vertical_context(es, c) { return true; }
        // Scroll containers keep their own viewport. overflow:clip
        // clips paint alone and still allows fragmentation.
        let overflow = s_kw(es, x.st, X_OVERFLOW_Y);
        if overflow == W_AUTO || overflow == W_SCROLL || overflow == W_HIDDEN { return true; }
    }
    return x.kind == BX_REPL || sizeless(es, c) & 2 != 0 ||
        x.h > 0.0 && (lb_pt(es, x) + lb_bt(es, x) >= x.h || lb_pb(es, x) + lb_bb(es, x) >= x.h);
}
// Can columns break b, or something that it is in? Nothing breaks in a box of
// a line, in one that scrolls or is sized without its contents, across columns,
// or in one whose lines run the other way.
fn column_broken(es: Es&, b: i64) -> bool {
    var c = b;
    while c >= 0 {
        let x = es.boxes[c];
        let p = x.parent as i64;
        if p < 0 || x.inl || x.out >= 3 { return false; }
        if !x.anon && x.st >= 0 {
            if c != b {
                let overflow = s_kw(es, x.st, X_OVERFLOW_Y);
                if overflow == W_AUTO || overflow == W_SCROLL || overflow == W_HIDDEN || sizeless(es, c) & 2 != 0 { return false; }
            }
            if spans_columns(es, c) { return false; }
            let up = es.boxes[p].st;
            if up >= 0 && (writing_axis(s_kw(es, x.st, X_WRITING_MODE)) != 0) != (writing_axis(s_kw(es, up, X_WRITING_MODE)) != 0) { return false; }
        }
        if in_columns(es, p) { return true; }
        c = p;
    }
    return false;
}
fn column_parallel(es: const Es&, b: i64) -> bool {
    return b >= 0 && es.boxes[b].ext >= 0 && es.b_ext[es.boxes[b].ext].parallel_columns;
}
// Single cells can use their own breaks. Parallel cells can split
// independently once their advances have been measured.
fn column_grid_flow(es: const Es&, b: i64) -> bool {
    if b < 0 || es.boxes[b].kind != BX_GRID || bx_grid(es, b) < 0 { return false; }
    let g = es.ginfo[bx_grid(es, b)];
    return g.lane_breaks || (g.nc == 1 && g.nr == 1 && !vertical_context(es, b)) || column_parallel(es, b);
}
// A float can defer independently while the fixed height of its
// containing block continues to advance in normal flow.
fn column_independent_float(es: Es&, c: i64) -> bool {
    let q = es.boxes[c];
    if q.out == 0 || q.out >= 3 || q.parent < 0 || q.anon || !column_avoid(es, q.st, "break-inside", "-webkit-column-break-inside") { return false; }
    let p = es.boxes[q.parent];
    return p.kind == BX_BLOCK && !p.anon && !s_auto(es, p.st, X_HEIGHT) && !in_columns(es, q.parent);
}
// A grid of one column whose rows break where their items do.
fn column_grid_rows(es: const Es&, b: i64) -> bool {
    if b < 0 || es.boxes[b].kind != BX_GRID || bx_grid(es, b) < 0 { return false; }
    let g = es.ginfo[bx_grid(es, b)];
    return g.nc == 1 && g.row_pos >= 0;
}
// May a box be cut?
fn may_cut(es: Es&, c: i64) -> bool {
    let x = es.boxes[c];
    if x.out >= 3 || column_monolith(es, c) { return false; }
    let cell = x.parent >= 0 && es.boxes[x.parent].kind == BX_ROW;
    let tbl_part = x.kind == BX_COL || x.kind == BX_TABLE || x.kind == BX_GROUP || x.kind == BX_ROW ||
        x.kind == BX_BLOCK && (cell || is_cell(es, c) || (x.h > 0.0 && is_caption(es, c)));
    let grid = x.kind == BX_GRID && bx_grid(es, c) >= 0 && (es.ginfo[bx_grid(es, c)].row_pos >= 0 ||
        column_grid_flow(es, c) || x.first < 0 && !x.anon && s_kw(es, x.st, X_DISPLAY) == W_GRID_LANES);
    // A fieldset establishes its own formatting context but can
    // still break between its in-flow children.
    let fieldset = !x.anon && is_el(es, x.node, A_FIELDSET) && !x.inl;
    let item = x.parent >= 0 && es.boxes[x.parent].kind == BX_FLEX;
    // A definite column with a definite basis and explicit minimum
    // can shrink this item below its content. Its overflowing children
    // must not move the following flex items to a later column.
    // Only keep indivisible content together. Ordinary blocks can
    // continue independently even after the flex item ends.
    if item && !x.anon && !x.ifc && !flex_is_row(es, x.parent) && !s_auto(es, es.boxes[x.parent].st, X_HEIGHT) &&
        !s_auto(es, x.st, X_FLEX_BASIS) && !s_auto(es, x.st, X_MIN_HEIGHT) {
        var child = x.first;
        while child >= 0 {
            let inner = es.boxes[child];
            if inner.out == 0 && inner.y + inner.h > x.h + 0.01 && column_monolith(es, child) { return false; }
            child = inner.next;
        }
    }
    // Layout containment stops a descendant from spanning the outer
    // columns, but the containing block can itself break across them.
    let can_split_block = x.kind == BX_BLOCK && (fieldset || item || column_grid_flow(es, x.parent) || column_grid_rows(es, x.parent) || !is_bfc(es, c) ||
        x.out != 0 || !x.anon && (s_kw(es, x.st, X_DISPLAY) == W_FLOW_ROOT ||
        !in_columns(es, c) && contained(es, x.st) & (HOLD_LAYOUT | HOLD_PAINT) != 0));
    if !tbl_part && !grid && x.kind != BX_FLEX && !can_split_block { return false; }
    if x.anon || !es.styles[x.st].broken { return true; }
    let s, _w = kept_of(es, x.st, "break-inside", "-webkit-column-break-inside", "page-break-inside", false);
    return s < 0 || !(str_eq_ascii(es, s, "avoid") || str_eq_ascii(es, s, "avoid-column"));
}
// Descendants that overflow a fixed flex item can break independently
// of the next item. Keep the same condition for measuring and moving.
fn column_fixed_item(es: Es&, c: i64) -> bool {
    let x = es.boxes[c];
    return !x.anon && x.parent >= 0 && es.boxes[x.parent].kind == BX_FLEX &&
        !flex_is_row(es, x.parent) && !s_auto(es, x.st, X_HEIGHT) && !s_auto(es, x.st, X_FLEX_BASIS);
}
// With a definite height the flex item keeps its allocation while
// indivisible descendants can continue next to following items.
// A non-shrinking content basis can still grow with those descendants.
fn column_sized_item(es: Es&, c: i64) -> bool {
    let x = es.boxes[c];
    if x.anon || x.parent < 0 || es.boxes[x.parent].kind != BX_FLEX ||
        flex_is_row(es, x.parent) || s_auto(es, x.st, X_HEIGHT) || s_auto(es, es.boxes[x.parent].st, X_HEIGHT) { return false; }
    let basis = s_kw(es, x.st, X_FLEX_BASIS);
    return s_num(es, x.st, X_FLEX_SHRINK, 1.0) > 0.0 || !(size_intrinsic(basis) || basis >= 0 && str_eq_ascii(es, basis, "content"));
}
fn drop_units(es: Es&, um: i64) {
    es.cut_units.resize(um);
    while es.cut_clones.len > 0 && es.cut_clones[es.cut_clones.len - 1].unit >= um { es.cut_clones.pop(); }
}
fn clones_edges(es: Es&, b: i64) -> bool {
    let x = es.boxes[b];
    return es.has_deco_clone && !x.anon && !x.vertical_stack && !es.paginating &&
        (x.kind == BX_BLOCK || x.kind == BX_FLEX || x.kind == BX_GRID) &&
        lb_pt(es, x) + lb_bt(es, x) + lb_pb(es, x) + lb_bb(es, x) > 0.0 && column_clone(es, x.st);
}
fn clone_open(q: const ColClone&, y: f64) -> bool { return q.y0 < y - 0.01 && q.y1 > y + 0.01; }
// Do the items of a grid come one below the other, in order?
fn column_single_rows(es: const Es&, b: i64) -> bool {
    var c = es.boxes[b].first;
    var y = -1.0e18;
    while c >= 0 {
        let q = es.boxes[c];
        if q.out == 0 { if q.y <= y { return false; } y = q.y; }
        c = q.next;
    }
    return true;
}
// What the boxes broken at y repeat after and before the break. Boxes
// beside each other share the room, so only the deepest nesting counts.
fn clone_edges(es: Es&, um: i64, y: f64) -> f64, f64 {
    var from = es.cut_clones.len;
    while from > 0 && es.cut_clones[from - 1].unit >= um { from -= 1; }
    var before = 0.0;
    var after = 0.0;
    for i in from..es.cut_clones.len {
        let q = es.cut_clones[i];
        var b = if q.up >= from { es.cut_clones[q.up].sum_before } else { 0.0 };
        var a = if q.up >= from { es.cut_clones[q.up].sum_after } else { 0.0 };
        if clone_open(q, y) { b += q.before; a += q.after; }
        es.cut_clones[i].sum_before = b;
        es.cut_clones[i].sum_after = a;
        before = max(before, b);
        after = max(after, a);
    }
    return before, after;
}
// The same for the boxes that the one being moved is in.
fn outer_clones(es: const Es&, y: f64) -> f64, f64 {
    var before = 0.0;
    var after = 0.0;
    for i in es.clone_base..es.clone_path.len {
        let q = es.clone_path[i];
        if clone_open(q, y) { before += q.before; after += q.after; }
    }
    return before, after;
}
fn cut_unit(es: Es&, y0: f64, y1: f64, soft: bool) {
    es.cut_units.push(ColUnit { y0: y0, y1: y1, forced: es.cut_next, soft: soft });
    es.cut_next = false;
}
// A trailing margin inside an auto-sized formatting context can
// consume spare room, but cannot create a column on its own.
fn column_last_margin(es: const Es&, q: const LBox&) -> f64 {
    if q.kind != BX_BLOCK || q.anon || q.last < 0 || !s_auto(es, q.st, X_HEIGHT) ||
        lb_pb(es, q) + lb_bb(es, q) > 0.0 { return 0.0; }
    let child = es.boxes[q.last];
    if child.out != 0 || child.inl || lb_mb(es, child) <= 0.0 { return 0.0; }
    let space = q.h - child.y - child.h;
    return if abs_f(space - lb_mb(es, child)) < 0.01 { space } else { 0.0 };
}
// An auto-sized row includes the last item's bottom margin in its
// height. The margin alone cannot create a continuation.
fn column_row_trailing_margin(es: Es&, b: i64, edge: f64) -> bool {
    let q = es.boxes[b];
    if q.kind != BX_FLEX || !flex_is_row(es, b) || !s_auto(es, q.st, X_HEIGHT) { return false; }
    var c = q.first;
    while c >= 0 {
        let x = es.boxes[c];
        if x.out == 0 && x.y + x.h <= edge + 0.01 && lb_mb(es, x) > 0.0 &&
            abs_f(x.y + x.h + lb_mb(es, x) - q.h) < 0.01 { return true; }
        c = x.next;
    }
    return false;
}
// How much of a column there is for what is at top, and how much of that is
// left there. Borders repeated before it took up room as well.
fn column_room(es: const Es&, top: f64) -> f64, f64 {
    let y = top + es.clone_extra;
    if es.clone_edge <= 0.0 { return es.lane_h, es.lane_h - (y - floor(y / es.lane_h) * es.lane_h); }
    // The boxes around it have borders at both ends of every column.
    let start = es.clone_from;
    let lane = max(1.0, es.lane_h - es.clone_edge);
    let first = es.lane_h - (start - floor(start / es.lane_h) * es.lane_h) - es.clone_foot;
    let used = y - start;
    if used < first { return lane, first - used; }
    let past = used - first;
    return lane, lane - (past - floor(past / lane) * lane);
}
// The height of a border box takes in the borders that it repeats. So less
// of it is left for contents, and what follows moves up.
fn clone_border_box(es: Es&, c: i64, top: f64) {
    let x = es.boxes[c];
    if es.lane_h <= 0.0 || x.out != 0 || s_auto(es, x.st, X_HEIGHT) || s_kw(es, x.st, X_BOX_SIZING) != W_BORDER_BOX ||
        x.ext >= 0 && es.b_ext[x.ext].clone_h == x.h { return; }
    let edges = lb_pt(es, x) + lb_bt(es, x) + lb_pb(es, x) + lb_bb(es, x);
    let lane, room = column_room(es, top);
    if x.h <= room + 0.01 || edges >= lane { return; }
    let less = min(ceil((x.h - room) / lane - 0.001) * edges, x.h - edges);
    if less <= 0.0 { return; }
    es.boxes[c].h -= less;
    let ext = bx_ext_at(es, c);
    es.b_ext[ext].clone_h = es.boxes[c].h;
    var b = c;
    while es.boxes[b].parent >= 0 {
        var after = es.boxes[b].next;
        let parent = es.boxes[b].parent;
        if es.boxes[parent].kind != BX_BLOCK { break; }
        while after >= 0 { if es.boxes[after].out == 0 { es.boxes[after].y -= less; } after = es.boxes[after].next; }
        if in_columns(es, parent) || !es.boxes[parent].anon && !s_auto(es, es.boxes[parent].st, X_HEIGHT) { break; }
        es.boxes[parent].h -= less;
        b = parent;
    }
}
// What of c, whose parent is at oy, has to be kept whole.
recursive fn cut_box(es: Es&, c: i64, oy: f64, fixed: bool, positioned: bool = false) {
    var x = es.boxes[c];
    if x.kind == BX_INLINE {
        // Inline line boxes account for the text, but a float nested
        // inside the inline still contributes its own break constraints.
        var child = x.first;
        while child >= 0 { cut_box(es, child, oy, fixed); child = es.boxes[child].next; }
        return;
    }
    // Columns and column groups follow the row fragments. They don't
    // constrain where a table can break or reserve their own space.
    if x.kind == BX_COL { return; }
    if x.kind == BX_TEXT || x.kind == BX_BR || x.out >= 3 && !positioned || x.inl && x.out == 0 { return; }
    if x.ext >= 0 { es.b_ext[x.ext].col_end = 0.0; }
    let top = oy + x.y;
    let broken = !x.anon && es.styles[x.st].broken;
    let before = broken && !(fixed && x.ext >= 0 && es.b_ext[x.ext].flex_before);
    let after = broken && !(fixed && x.ext >= 0 && es.b_ext[x.ext].flex_after);
    if before && says_column(es, x.st, "break-before", "-webkit-column-break-before", "break-before") { es.cut_next = true; }
    let m = es.cut_units.len;
    if !positioned && !may_cut(es, c) {
        cut_unit(es, top, top + x.h, false);
        es.cut_units[m].whole = column_monolith(es, c);
        es.cut_units[m].monolith = es.cut_units[m].whole;
        if !es.cut_units[m].whole && x.h > 0.0 && (x.first < 0 || lb_cr_n(es, x) == 0) && clones_edges(es, c) {
            es.cut_clones.push(ColClone { unit: m, up: es.clone_up, y0: top, y1: top + x.h,
                before: lb_pt(es, x) + lb_bt(es, x), after: lb_pb(es, x) + lb_bb(es, x) });
        }
        if x.out != 0 {
            es.cut_units[m].y0 -= lb_mt(es, x);
            es.cut_units[m].y1 += lb_mb(es, x);
            if fixed && column_independent_float(es, c) { es.cut_units[m].soft = true; }
        }
        if x.first >= 0 && !es.cut_units[m].whole {
            let avoid_start, force_start = column_edge_break(es, c, true, true);
            let avoid_end, force_end = column_edge_break(es, c, false, true);
            es.cut_units[m].avoid_before = avoid_start;
            es.cut_units[m].avoid_after = avoid_end;
            if force_start { es.cut_units[m].forced = true; }
            if force_end {
                es.cut_next = true;
                // The in-flow content is finished, but a following
                // positioned child still has a static position in the
                // new column. Keep the empty continuation for geometry.
                if es.boxes[x.last].out >= 3 {
                    let ext = bx_ext_at(es, c);
                    es.b_ext[ext].column_tail = true;
                }
            }
        }
        // A nested column set establishes a formatting context, but
        // its whole height is not a minimum for the enclosing columns.
        if lb_cr_n(es, x) == 1 && !es.cut_units[m].whole {
            let _w0, flow = column_stream(es, c);
            let avoid, _w = kept_of(es, x.st, "break-inside", "-webkit-column-break-inside", "page-break-inside", false);
            // With several inner columns an avoid-break child can
            // move the group to a fresh outer column. In one column
            // there is no inner break to avoid.
            var split = x.ifc || es.col_runs[lb_cr(es, x)].nested_flow > 0.0 && x.first != x.last;
            if flow > 0.0 {
                let lanes, _width = columns_used(es, x.st, x.w - hedge(es, c));
                split = lanes == 1 || may_cut(es, x.first);
            }
            if split &&
                (avoid < 0 || !(str_eq_ascii(es, avoid, "avoid") || str_eq_ascii(es, avoid, "avoid-column"))) {
                es.cut_units[m].soft = true;
            }
        }
        // A fixed flex container can break through free space beside
        // a whole item. cut_move carries that item to the next column.
        if fixed && es.cut_units[m].whole && x.parent >= 0 {
            let parent = es.boxes[x.parent];
            if parent.kind == BX_FLEX && !s_auto(es, parent.st, X_HEIGHT) &&
                x.y + x.h <= parent.h && x.h < parent.h { es.cut_units[m].soft = true; }
        }
    }
    else {
        let clones = clones_edges(es, c);
        let clone = es.cut_clones.len;
        let counts = clones && es.lane_h > 0.0;
        if counts {
            // A box without room for its first line starts in the next column.
            let lane, room = column_room(es, top);
            let first = if x.ifc && lb_ln_n(es, x) > 0 { es.col_lines[lb_ln(es, x)].y1 } else { lb_pt(es, x) + lb_bt(es, x) };
            if room < lane && first + lb_pb(es, x) + lb_bb(es, x) > room + 0.01 { es.clone_extra += room; }
        }
        if clones { clone_border_box(es, c, top); x = es.boxes[c]; }
        let outer_clone = es.clone_up;
        if clones {
            es.cut_clones.push(ColClone { unit: m, up: outer_clone, y0: top, y1: top + x.h,
                before: lb_pt(es, x) + lb_bt(es, x), after: lb_pb(es, x) + lb_bb(es, x) });
            es.clone_up = clone;
        }
        var lane = 0.0;
        var room = 0.0;
        if counts { let whole, left = column_room(es, top); lane = whole; room = left; }
        let edge = es.clone_edge;
        let foot = es.clone_foot;
        if counts {
            if edge <= 0.0 { es.clone_from = top + es.clone_extra; }
            es.clone_foot += lb_pb(es, x) + lb_bb(es, x);
            es.clone_edge += lb_pt(es, x) + lb_bt(es, x) + lb_pb(es, x) + lb_bb(es, x);
        }
        cut_inside(es, c, top, fixed);
        es.clone_up = outer_clone;
        // The boxes in it can have become shorter, and it with them.
        if clones { es.cut_clones[clone].y1 = top + es.boxes[c].h; }
        if counts {
            let edges = es.clone_edge - edge;
            es.clone_edge = edge;
            es.clone_foot = foot;
            let over = es.boxes[c].h - room;
            if over > 0.01 && edges < lane { es.clone_extra += ceil(over / (lane - edges) - 0.001) * edges; }
        }
        if es.cut_units.len == m { if x.h > 0.0 { cut_unit(es, top, top + x.h, true); } }
        else {
            let leading = es.cut_units[m].y0 > top + lb_pt(es, x) + lb_bt(es, x) + 0.01;
            // Keep clearance separate from the first line. Alignment in
            // a flex container can leave several columns before an item.
            let cleared_line = leading && x.ifc && lb_ln_n(es, x) > 0 && es.cut_units[m].whole && !es.cut_units[m].monolith;
            if leading && x.kind != BX_FLEX && !cleared_line { es.cut_units[m].whole = false; }
            if !leading || x.kind != BX_FLEX && !cleared_line { es.cut_units[m].y0 = min(es.cut_units[m].y0, top); }
            let l = es.cut_units.len - 1;
            // An automatic final item with a definite basis can grow to
            // hold its children when the flex column is also automatic.
            var end = top + es.boxes[c].h;
            if !x.anon && s_auto(es, x.st, X_HEIGHT) && !s_auto(es, x.st, X_FLEX_BASIS) &&
                x.parent >= 0 && es.boxes[x.parent].kind == BX_FLEX && s_auto(es, es.boxes[x.parent].st, X_HEIGHT) &&
                !flex_is_row(es, x.parent) && x.next < 0 && es.cut_units[l].y1 > end {
                end = top + clamp_h(es, c, es.cut_units[l].y1 - top, -1.0);
                es.boxes[c].h = end - top;
                let parent_h = clamp_h(es, x.parent, x.y + end - top, -1.0);
                es.boxes[x.parent].h = max(es.boxes[x.parent].h, parent_h);
            }
            // A float in an otherwise empty inline context may follow
            // zero-height lines. Keep its top decoration with it too.
            if es.cut_units[l].monolith && es.cut_units[l].whole && !x.anon &&
                lb_pt(es, x) + lb_bt(es, x) > 0.0 && column_clone(es, x.st) &&
                abs_f(es.cut_units[l].y0 - top - lb_pt(es, x) - lb_bt(es, x)) < 0.01 {
                es.cut_units[l].y0 = top;
            }
            // The trailing decoration of a cloned fragment cannot be
            // separated from its final child, even for an oversized float.
            // Room that a height leaves between them can be.
            let spare = !x.anon && !s_auto(es, x.st, X_HEIGHT) && x.kind == BX_BLOCK &&
                es.cut_units[l].y1 < end - lb_pb(es, x) - lb_bb(es, x) - 0.01;
            if !spare && lb_pb(es, x) + lb_bb(es, x) > 0.0 && (!fixed || !es.cut_units[l].whole ||
                    es.cut_units[l].monolith && !x.anon && column_clone(es, x.st)) {
                es.cut_units[l].y1 = max(es.cut_units[l].y1, end);
            }
            let constrained = x.kind == BX_FLEX && !s_auto(es, x.st, X_HEIGHT);
            let clipped = clips_content(es, c) && !visible_axis(es, c, X_OVERFLOW_Y);
            var max_y = top;
            var continuation = top;
            var kept = m;
            for k in m..es.cut_units.len {
                var u = es.cut_units[k];
                if clipped && u.y0 >= end { continue; }
                if clipped {
                    u.y1 = min(u.y1, end);
                    if u.table >= 0 && (u.clip_end < 0.0 || u.clip_end > end) { u.clip_end = end as f32; }
                }
                // Only internal breaks run independently. Keep the first
                // child with its item and preserve explicit breaks.
                if u.monolith && u.whole && !u.forced && u.y0 > top &&
                        u.y1 - u.y0 <= es.lane_h && column_sized_item(es, c) {
                    u.monolith = false;
                    u.independent = true;
                    if u.y0 >= end { u.soft = true; }
                }
                // A monolithic child can overflow the flex item's own
                // border. Its ink past that edge does not move the item.
                if u.whole && !u.independent && u.y0 < end && u.y1 - u.y0 > x.h &&
                    (x.kind == BX_FLEX || x.parent >= 0 && es.boxes[x.parent].kind == BX_FLEX) {
                    u.y1 = min(u.y1, end);
                }
                // Overflow beyond the end of a block runs in parallel
                // with following siblings. It cannot consume their room.
                if u.monolith && u.y0 >= end {
                    u.monolith = false;
                    if column_fixed_item(es, c) { u.soft = true; }
                }
                // A definite block that fits can stay in this column.
                // Its indivisible child still paints at full height.
                if u.monolith && (x.kind == BX_BLOCK || x.kind == BX_GRID) && u.y1 > end && !s_auto(es, x.st, X_HEIGHT) {
                    if u.fit_end == 0.0 || end < u.fit_end { u.fit_end = end as f32; }
                }
                if u.monolith && x.kind == BX_ROW && x.first >= 0 && es.boxes[x.first].next >= 0 {
                    u.monolith = false;
                }
                max_y = max(max_y, u.y1);
                // A fixed flex container can need another column for
                // the moved child even when its own height is exhausted.
                let reserve = constrained && u.independent && !u.soft && u.y0 < end;
                continuation = max(continuation, if u.whole && !reserve { u.y0 } else { u.y1 - 0.03 });
                es.cut_units[kept] = u;
                kept += 1;
            }
            es.cut_units.resize(kept);
            // Nor do borders past the end of a clipped box repeat.
            if clipped {
                for i in clone..es.cut_clones.len {
                    es.cut_clones[i].y0 = min(es.cut_clones[i].y0, end);
                    es.cut_clones[i].y1 = min(es.cut_clones[i].y1, end);
                }
            }
            // An item starting exactly at the border can still
            // produce a zero-height continuation of its parent.
            if (constrained || continuation >= end) && continuation > top {
                let ext = bx_ext_at(es, c);
                es.b_ext[ext].col_end = (continuation - top) as f32;
            }
            // Distributed free space consumes column height. Explicit
            // row gaps can instead be discarded at a column break.
            if constrained && l > m && s_len(es, x.st, X_ROW_GAP, x.h) == 0.0 {
                es.cut_units.push(ColUnit { y0: top, y1: end, forced: false, soft: true });
            } else if end > max_y + 0.01 && !(fixed && column_row_trailing_margin(es, c, max_y - top)) {
                if fixed || end - max_y > column_last_margin(es, x) + 0.01 { cut_unit(es, max_y, end, true); }
            }
        }
    }
    if fixed && (x.kind == BX_GROUP || x.kind == BX_ROW) && x.parent >= 0 && es.cut_units.len > m {
        // Keep the grid's leading border and spacing with the first
        // row whether it belongs to a row group or directly to the table.
        let table = es.boxes[x.parent];
        if table.kind == BX_TABLE && lb_cap_t(es, table) > 0.0 {
            let inset = lb_bt(es, table) + lb_pt(es, table) + table_rowspacing(es, x.parent);
            // The first cell's negative margin can already extend into
            // the border. Anchor the break to the caption itself.
            if x.y == lb_cap_t(es, table) + inset { es.cut_units[m].y0 = oy + lb_cap_t(es, table); }
        }
    }
    if es.cut_units.len > m {
        if fixed && x.kind == BX_FLEX && may_cut(es, c) { flex_column_edges(es, c, top); }
        if broken && column_avoid(es, x.st, "break-before", "-webkit-column-break-before") { es.cut_units[m].avoid_before = true; }
        if after && column_avoid(es, x.st, "break-after", "-webkit-column-break-after") { es.cut_units[es.cut_units.len - 1].avoid_after = true; }
    }
    // Break at the margin edge. A positive margin reserves space
    // in the new column, and a negative one can pull the entire
    // border box above its start.
    if fixed && es.cut_units.len > m && es.cut_units[m].forced &&
        (x.ext >= 0 && es.b_ext[x.ext].flex_margin_break || lb_mt(es, x) > 0.0 && x.parent >= 0 &&
        es.boxes[x.parent].kind == BX_FLEX && !flex_is_row(es, x.parent) && s_auto(es, es.boxes[x.parent].st, X_HEIGHT)) {
        let edge = top - lb_mt(es, x);
        es.cut_units[m].y0 = edge;
        es.cut_units[m].y1 = max(edge, es.cut_units[m].y1);
    }
    // The forced cut consumes the space left by the preceding row.
    if fixed && before && x.ext >= 0 && es.cut_units.len > m && es.cut_units[m].forced &&
            es.b_ext[x.ext].flex_blank > 0.0 {
        es.cut_units[m].y0 -= es.b_ext[x.ext].flex_blank as f64;
    }
    // A resumed row can leave space before its successor. Preserve
    // this span across a cut even when the next row forces the break.
    if fixed && x.ext >= 0 && es.b_ext[x.ext].flex_carry > 0.0 {
        let start = top - (es.b_ext[x.ext].flex_carry as f64);
        if es.cut_units.len > m && es.cut_units[m].forced {
            es.cut_units[m].y0 = start;
        } else {
            es.cut_units.push(ColUnit { y0: start, y1: top, soft: true, forced: false });
        }
    }
    if fixed && x.kind == BX_ROW && es.cut_units.len > m { es.cut_units[m].row_start = true; }
    if fixed && x.kind == BX_TABLE && es.cut_units.len > m && may_cut(es, c) {
        es.cut_units[m].table = c as i32;
    }
    if after && says_column(es, x.st, "break-after", "-webkit-column-break-after", "break-after") { es.cut_next = true; }
}
// Keep outer breaks off the internal boundaries between parallel
// items. A break at the start has no height and cannot fill row gaps.
fn flex_column_edges(es: Es&, b: i64, top: f64) {
    let row = flex_is_row(es, b);
    var before = false;
    var avoid = false;
    var c = es.boxes[b].first;
    while c >= 0 {
        let x = es.boxes[c];
        c = x.next;
        if x.out != 0 { continue; }
        // A flex item's margin does not collapse. If it spans a
        // column edge, consume its remainder in the next column.
        if row && lb_mt(es, x) > 0.0 {
            es.cut_units.push(ColUnit { y0: top + x.y - lb_mt(es, x), y1: top + x.y, soft: true, forced: false });
        }
        if x.ext < 0 { continue; }
        if es.b_ext[x.ext].flex_before && says_column(es, x.st, "break-before", "-webkit-column-break-before", "break-before") {
            before = true;
        }
        if es.b_ext[x.ext].flex_after {
            if says_column(es, x.st, "break-after", "-webkit-column-break-after", "break-after") { es.cut_next = true; }
            if column_avoid(es, x.st, "break-after", "-webkit-column-break-after") { avoid = true; }
        }
    }
    if before { es.cut_units.push(ColUnit { y0: top, y1: top, soft: true, forced: true }); }
    if avoid { es.cut_units[es.cut_units.len - 1].avoid_after = true; }
}
// A multicolumn container trims each column. A nested block with
// its own trim consumes that side at the original block edge unless
// its decorations are cloned at each break.
fn column_trim(es: Es&, b: i64) -> bool, bool, bool, bool {
    if !es.has_text_trim { return false, false, false, false; }
    var column_top = false;
    var column_bottom = false;
    var start = false;
    var end = false;
    var saw_start = false;
    var saw_end = false;
    var c = b;
    while c >= 0 {
        let q = es.boxes[c];
        if q.kind != BX_BLOCK || q.out != 0 || q.inl { break; }
        if !q.anon && q.st >= 0 {
            let columns = in_columns(es, c);
            let top, bottom = trim_sides(es, q.st);
            if top || bottom {
                let split = style_kept_value(es, q.st, atom(es, "box-decoration-break"));
                let repeat = columns || split.k == CV_STR && str_eq_ascii(es, split.s, "clone");
                if top && !saw_start { start = repeat; column_top = columns; saw_start = true; }
                if bottom && !saw_end { end = repeat; column_bottom = columns; saw_end = true; }
            }
            if columns || saw_start && saw_end { break; }
        }
        c = q.parent;
    }
    return start, end, column_top, column_bottom;
}
fn column_line_min(es: Es&, st: i64, name: const u8[:], n: i64) -> i64 {
    let v, _owner = style_kept(es, es.cvars[..], es.styles[..], st, [atom(es, name)], true, false);
    if v >= 0 && es.cvars[v].val >= 0 {
        let x = es.strs[es.cvars[v].val];
        let value, end = svg_number(es, x.start, x.start + x.len);
        if end == x.start + x.len && value >= 1.0 && floor(value) == value { return min(value, n as f64) as! i64; }
    }
    return 2;
}
// An oversized item at the column start has to overflow. Its neighbor
// still measures the available space against the original column edge.
// Move the neighbor past the overflow before collecting break points.
fn column_oversized_row(es: Es&, mark: i64, end: i64, height: f64, extent: f64) -> f64 {
    var whole = height;
    for i in mark..end {
        let c = es.fx[i].box;
        let x = es.boxes[c];
        if x.anon || x.kind != BX_BLOCK || !column_monolith(es, c) || es.styles[x.st].broken ||
            x.y < 0.0 || abs_f(x.y - lb_mt(es, x)) > 0.01 || lb_mb(es, x) != 0.0 { return 0.0; }
        if x.y == 0.0 { whole = max(whole, x.h); }
    }
    if whole <= height { return 0.0; }
    var used = extent;
    for i in mark..end {
        let c = es.fx[i].box;
        let x = es.boxes[c];
        if x.y > 0.0 && x.y < whole && x.y + x.h > height {
            es.boxes[c].y = whole;
            used = max(used, whole + x.h);
        }
    }
    return used - extent;
}
// In a flex row each stack of indivisible blocks consumes the column
// independently. Only the tallest continuation moves the next row.
fn column_flex_rows(es: Es&, b: i64, mark: i64, end: i64, height: f64) -> f64 {
    // Check the whole flow before shifting boxes. Items must share
    // a row start, but their non-collapsing top margins can differ.
    var parallel = false;
    for i in mark..end {
        let c = es.fx[i].box;
        let x = es.boxes[c];
        if x.anon || x.ifc && x.first >= 0 || x.kind != BX_BLOCK || clips_content(es, c) ||
            vedge(es, c) != 0.0 || lb_mt(es, x) < 0.0 || lb_mb(es, x) != 0.0 { return 0.0; }
        let whole = column_monolith(es, c);
        if whole {
            if x.first >= 0 || x.h > height { return 0.0; }
        } else if lb_mt(es, x) > 0.0 || !may_cut(es, c) { return 0.0; }
        if es.styles[x.st].broken &&
            (!says_column(es, x.st, "break-before", "-webkit-column-break-before", "break-before") ||
            says_column(es, x.st, "break-after", "-webkit-column-break-after", "break-after")) { return 0.0; }
        if i > mark && es.fx[i - 1].line == es.fx[i].line {
            let prev = es.boxes[es.fx[i - 1].box];
            if abs_f(x.y - lb_mt(es, x) - prev.y + lb_mt(es, prev)) > 0.01 { return 0.0; }
            parallel = true;
        }
        var d = x.first;
        var y = 0.0;
        while d >= 0 {
            let child = es.boxes[d];
            if child.out < 3 {
                if child.out != 0 || child.anon || !column_monolith(es, d) || child.h > height ||
                    abs_f(child.y - y) > 0.01 || es.styles[child.st].broken { return 0.0; }
                y += child.h;
            }
            d = child.next;
        }
    }
    if !parallel { return 0.0; }
    var i = mark;
    var shift = 0.0;
    var carry = 0.0;
    while i < end {
        let first = i;
        let start = es.boxes[es.fx[i].box];
        let top = start.y - lb_mt(es, start) + shift;
        let free = height - (top - floor(top / height) * height);
        var extent = 0.0;
        var advance = 0.0;
        var forced = false;
        var pending = false;
        while i < end && es.fx[i].line == es.fx[first].line {
            let item = es.boxes[es.fx[i].box];
            let margin = lb_mt(es, item);
            extent = max(extent, margin + item.h);
            if es.styles[item.st].broken { forced = true; }
            if margin == 0.0 && item.h > free + 0.01 && column_monolith(es, es.fx[i].box) {
                if advance == 0.0 && extent > height { pending = true; }
                advance = free;
            }
            var d = item.first;
            while d >= 0 && es.boxes[d].out >= 3 { d = es.boxes[d].next; }
            if d >= 0 && margin == 0.0 && es.boxes[d].h > free + 0.01 { advance = free; }
            i += 1;
        }
        if forced && first != mark && free < height { advance = free; }
        if carry > 0.0 {
            let ext = bx_ext_at(es, es.fx[first].box);
            es.b_ext[ext].flex_carry = carry as f32;
            advance += carry;
            carry = 0.0;
        }
        shift += advance;
        var longest = extent;
        for j in first..i {
            let c = es.fx[j].box;
            let x = es.boxes[c];
            let margin = lb_mt(es, x);
            es.boxes[c].y += shift;
            // After consuming a positive margin, an indivisible item
            // can need another column while a neighbor still fits.
            if margin > 0.0 {
                let pos = top + advance + margin;
                let room = height - (pos - floor(pos / height) * height);
                if x.h > room + 0.01 { es.boxes[c].y += room; }
                let bottom = es.boxes[c].y + x.h - top - advance;
                longest = max(longest, bottom);
                continue;
            }
            var extra = 0.0;
            var inner = 0.0;
            var d = x.first;
            while d >= 0 {
                let child = es.boxes[d];
                if child.out >= 3 {
                    bx_set_suy(es, d, lb_suy(es, child) + extra);
                } else {
                    let pos = top + advance + child.y + extra;
                    let room = height - (pos - floor(pos / height) * height);
                    if child.h > room + 0.01 { extra += room; }
                    es.boxes[d].y += extra;
                    inner = child.y + child.h + extra;
                }
                d = child.next;
            }
            if extra > 0.0 && s_auto(es, x.st, X_HEIGHT) {
                let h = clamp_h(es, c, inner, -1.0);
                es.boxes[c].h = max(x.h, h);
                longest = max(longest, es.boxes[c].h);
            }
        }
        // A later peer can defer the row after a taller item has
        // already requested a continuation. The next line keeps
        // this unused space even after a forced break.
        if pending && !forced { carry = free; }
        if longest > extent {
            for j in first..i {
                let c = es.fx[j].box;
                if s_auto(es, es.boxes[c].st, X_HEIGHT) && item_align(es, b, c) == W_STRETCH {
                    let h = clamp_h(es, c, longest - bx_mt(es, c), -1.0);
                    es.boxes[c].h = h;
                }
            }
            shift += longest - extent;
        }
    }
    return shift;
}
fn column_stack_after_block(es: Es&, b: i64) -> bool {
    if es.lane_root < 0 || es.lane_h <= 0.0 { return false; }
    let head = es.boxes[es.lane_root];
    return head.next == b && head.kind == BX_BLOCK && head.first < 0 && head.out == 0 &&
        !head.anon && !es.styles[head.st].broken && es.boxes[b].next < 0 &&
        lb_mt(es, head) == 0.0 && lb_mb(es, head) == 0.0 && head.h > 0.0 && head.h < es.lane_h;
}
fn column_stack_owner(es: const Es&, b: i64) -> bool {
    return es.stack_base < es.flex_stacks.len && es.boxes[es.flex_stacks[es.stack_base].box].parent == b;
}
// Wrapped flex columns progress independently. Compute breaks in
// order-modified document order while keeping the tree in paint order.
// A break inside one line cannot consume space in a neighboring line.
fn flex_stack_cuts(es: Es&, b: i64, height: f64, inset: f64) -> f64 {
    let q = es.boxes[b];
    let um = es.cut_units.len;
    let forced = es.cut_next;
    var at = es.stack_base;
    var total = q.h;
    while at < es.flex_stacks.len {
        let start = at;
        let line = es.flex_stacks[at].line;
        let cm = es.cuts.len;
        es.cut_next = false;
        var end = 0.0;
        while at < es.flex_stacks.len && es.flex_stacks[at].line == line {
            let item = es.flex_stacks[at].box;
            let x = es.boxes[item];
            let unit = es.cut_units.len;
            cut_box(es, item, 0.0, true);
            // Forced boundaries preserve the following margin. Break
            // before the margin box even if its border starts earlier.
            if unit < es.cut_units.len && es.cut_units[unit].forced && lb_mt(es, x) != 0.0 {
                es.cut_units[unit].y0 = x.y - lb_mt(es, x);
                es.flex_stacks[at].forced = true;
                // A leading positive margin puts the border past the
                // start. Honor the forced break before consuming it.
                if at == start && x.y > 0.0 && es.cut_units[unit].y0 == 0.0 {
                    es.cuts.push(ColCut { at: 0.0, start: 0.0 });
                }
            }
            end = max(end, x.y + x.h);
            at += 1;
        }
        // An indivisible descendant can overflow the final item.
        // Reserve its starting column without advancing the container
        // through all of the ink below that column.
        for j in um..es.cut_units.len {
            let u = es.cut_units[j];
            end = max(end, if u.whole { u.y0 + 0.03 } else { u.y1 });
        }
        // An avoid rule between items cannot prevent an earlier
        // break inside the first item in a partially occupied column.
        if inset > 0.0 {
            for j in um..es.cut_units.len {
                let piece = es.cut_units[j];
                if piece.soft && piece.y0 < height - inset && piece.y1 > height - inset && j + 1 < es.cut_units.len {
                    es.cut_units[j + 1].avoid_before = false;
                }
            }
        }
        join_column_runs(es, um, height);
        let _short = cut_at(es, um, 0.0, end, height, -1, inset);
        let count = es.cuts.len - cm;
        for i in start..at {
            es.flex_stacks[i].cut = cm as i32;
            es.flex_stacks[i].count = count as i32;
        }
        total = max(total, ((count - 1) as f64) * height + end - es.cuts[cm + count - 1].start - (if count > 1 { inset } else { 0.0 }));
        drop_units(es, um);
    }
    es.cut_next = forced;
    return total;
}
recursive fn cut_inside(es: Es&, b: i64, top: f64, fixed: bool) {
    let x = es.boxes[b];
    // An empty editing host still has a caret line. Like a text line
    // it stays with the start padding, and the end padding can advance
    // as a separate unit when the line already fills the column.
    if fixed && x.first < 0 && !x.anon && x.node >= 0 && s_auto(es, x.st, X_HEIGHT) &&
        (x.kind == BX_BLOCK || x.kind == BX_FLEX || x.kind == BX_GRID && s_kw(es, x.st, X_DISPLAY) == W_GRID_LANES) &&
        sel_editing_host(es, x.node) {
        let line = x.h - lb_pb(es, x) - lb_bb(es, x);
        for side in 2 {
            let y0 = if side == 0 { top } else { top + line };
            let y1 = if side == 0 { top + line } else { top + x.h };
            if y1 > y0 {
                cut_unit(es, y0, y1, false);
                es.cut_units[es.cut_units.len - 1].whole = true;
                es.cut_units[es.cut_units.len - 1].monolith = true;
            }
        }
        return;
    }
    if fixed && x.kind == BX_FLEX && column_stack_owner(es, b) {
        // A break before the first item moves the entire flexbox.
        // At the first column edge a forced break wins over avoidance
        // on a parallel line. Later breaks affect only their own line.
        var inset = if b == es.lane_root { 0.0 } else { es.boxes[es.lane_root].h };
        if inset > 0.0 {
            var move = false;
            var forced = false;
            for i in es.stack_base..es.flex_stacks.len {
                let item = es.boxes[es.flex_stacks[i].box];
                if item.anon || !es.styles[item.st].broken { continue; }
                let before = says_column(es, item.st, "break-before", "-webkit-column-break-before", "break-before");
                if item.y == 0.0 && before { es.cut_next = true; break; }
                if item.y == es.lane_h - inset {
                    if before { forced = true; }
                    if column_avoid(es, item.st, "break-before", "-webkit-column-break-before") { move = true; }
                }
            }
            if move && !forced { es.cut_next = true; }
            if es.cut_next { inset = 0.0; }
        }
        let used = flex_stack_cuts(es, b, es.lane_h, inset);
        cut_unit(es, top, top + used, true);
        return;
    }
    if fixed && column_parallel(es, b) && (x.kind == BX_ROW ||
            x.kind == BX_GRID && bx_grid(es, b) >= 0 && es.ginfo[bx_grid(es, b)].nr == 1) {
        cut_unit(es, top, top + x.h, true);
        return;
    }
    if x.kind == BX_GRID && bx_grid(es, b) >= 0 {
        let g = es.ginfo[bx_grid(es, b)];
        // A lane grid has already accounted for breaks in each stack.
        if g.lane_breaks {
            var end = x.h;
            var child = x.first;
            while child >= 0 {
                let q = es.boxes[child];
                if q.out == 0 && g.fill_x && !column_monolith(es, child) { end = max(end, q.y + q.h); }
                if q.out == 0 && q.ext >= 0 && es.b_ext[q.ext].col_end > 0.0 {
                    end = max(end, q.y + es.b_ext[q.ext].col_end as f64 + 0.03);
                }
                child = q.next;
            }
            cut_unit(es, top, top + end, true);
            return;
        }
        // Items in one track must move together, regardless of their
        // individual baselines, margins and alignment within the row.
        if g.row_pos >= 0 {
            // With one item in each row, a row breaks where its item does.
            var item = if column_grid_rows(es, b) && column_single_rows(es, b) { x.first } else { -1 };
            for i in g.nr {
                let at = g.row_pos + i * 3;
                let y = top + es.gsz[at];
                while item >= 0 && es.boxes[item].out != 0 { item = es.boxes[item].next; }
                if item >= 0 && es.gsz[at + 1] > 0.0 && (es.gsz[at + 2] as! i64) & ROW_MONOLITH == 0 &&
                    es.boxes[item].y >= es.gsz[at] - 0.01 && es.boxes[item].y < es.gsz[at] + es.gsz[at + 1] && may_cut(es, item) {
                    let first = es.cut_units.len;
                    cut_unit(es, y, y + es.gsz[at + 1], true);
                    cut_box(es, item, top, fixed);
                    let last = es.cut_units.len - 1;
                    let flags = es.gsz[at + 2] as! i64;
                    // A forced break at either end of the item is the row's.
                    let _avoid0, force_start = column_edge_break(es, item, true, true);
                    let _avoid1, force_end = column_edge_break(es, item, false, true);
                    if force_start {
                        es.cut_units[first].forced = true;
                        for k in first + 1..es.cut_units.len { if es.cut_units[k].forced { es.cut_units[k].forced = false; break; } }
                    }
                    if force_end { es.cut_next = true; }
                    if flags & ROW_AVOID_BEFORE != 0 { es.cut_units[first].avoid_before = true; }
                    if flags & ROW_AVOID_AFTER != 0 { es.cut_units[last].avoid_after = true; }
                    item = es.boxes[item].next;
                    continue;
                }
                // A vertical stack taller than a column can make
                // progress without moving every lane to the next one.
                let split = g.fill_y && fixed && es.lane_h > 0.0 && es.gsz[at + 1] > es.lane_h;
                cut_unit(es, y, y + es.gsz[at + 1], split);
                let flags = es.gsz[at + 2] as! i64;
                let unit = es.cut_units.len - 1;
                es.cut_units[unit].avoid_before = flags & ROW_AVOID_BEFORE != 0;
                es.cut_units[unit].avoid_after = flags & ROW_AVOID_AFTER != 0;
                if fixed && flags & ROW_MONOLITH != 0 {
                    es.cut_units[es.cut_units.len - 1].monolith = true;
                    es.cut_units[es.cut_units.len - 1].whole = true;
                }
                if es.gsz[g.rat + i] == 0.0 { es.cut_units[es.cut_units.len - 1].collapsed = true; }
            }
            return;
        }
    }
    if x.ifc && lb_ln_n(es, x) > 0 {
        // An anonymous wrapper following a block in an inline resumes
        // the paragraph. Its first line can fill the previous column.
        let n = lb_ln_n(es, x);
        let head = x.first;
        let first = if x.anon && head >= 0 && es.boxes[head].kind == BX_INLINE && es.boxes[head].node >= 0 {
            es.nodes[es.boxes[head].node].box
        } else { -1 };
        let resumes = first >= 0 && first != head && bx_part(es, first) >= 0;
        let trim_top, trim_bottom, column_top, column_bottom = column_trim(es, b);
        let edge = if trim_top || trim_bottom { trim_edge_value(es, x.st) } else { -1 };
        var above = 0.0;
        var below = 0.0;
        if trim_top || trim_bottom {
            let face = style_face(es, x.st);
            let fs = s_fs(es, x.st);
            above = trim_extent(es, x.st, edge, true, face_asc(es, face, fs));
            below = trim_extent(es, x.st, edge, false, face_desc(es, face, fs));
        }
        let orphans = column_line_min(es, x.st, "orphans", n);
        let widows = column_line_min(es, x.st, "widows", n);
        // Extra space before a deferred line can expand an auto-sized
        // flow, except when stretched into a definite row.
        var grows = x.anon || s_auto(es, x.st, X_HEIGHT);
        if grows && x.parent >= 0 && es.boxes[x.parent].kind == BX_FLEX && flex_is_row(es, x.parent) &&
            !s_auto(es, es.boxes[x.parent].st, X_HEIGHT) && item_align(es, x.parent, b) == W_STRETCH { grows = false; }
        var i: i64 = 0;
        while i < n {
            var e = i + 1;
            if i == 0 && !resumes { e = min(n, orphans); }
            if n - e < widows && (i > 0 || resumes) { e = n; }
            let a = es.col_lines[lb_ln(es, x) + i];
            // Relax line-count constraints when the group cannot
            // fit even in an empty column. Keep each line intact.
            if grows && es.lane_h > 0.0 && e > i + 1 &&
                es.col_lines[lb_ln(es, x) + e - 1].y1 - a.y0 > es.lane_h - es.clone_edge + 0.01 { e = i + 1; }
            let z = es.col_lines[lb_ln(es, x) + e - 1];
            cut_unit(es, top + a.y0, top + z.y1, false);
            let k = es.cut_units.len - 1;
            es.cut_units[k].whole = e == i + 1;
            if e == n && i > 0 && e - i > 1 && orphans > 1 {
                es.cut_units[k].widow_line = (lb_ln(es, x) + i) as i32;
                es.cut_units[k].before = min(i, orphans) as i32;
                es.cut_units[k].after = (e - i) as i32;
            }
            if trim_top && a.baseline >= 0.0 { es.cut_units[k].column_top = column_top; es.cut_units[k].trim_start = (a.baseline - a.y0 - above) as f32; }
            if trim_bottom && z.baseline >= 0.0 { es.cut_units[k].column_bottom = column_bottom; es.cut_units[k].trim_end = (z.y1 - z.baseline - below) as f32; }
            i = e;
        }
    }
    var c = x.first;
    // Search for an earlier break in physical row order. A reversed
    // wrap puts the preceding row later in the box tree.
    if fixed && x.kind == BX_FLEX && flex_is_row(es, b) && flex_wraps_back(es, x.st) {
        let mark = es.gstack.len;
        while c >= 0 { es.gstack.push(c); c = es.boxes[c].next; }
        var i = es.gstack.len;
        while i > mark {
            i -= 1;
            let item = es.gstack[i];
            cut_box(es, item, top, fixed);
        }
        es.gstack.resize(mark);
        return;
    }
    while c >= 0 {
        let q = es.boxes[c];
        // Positive margins between items in a column flexbox reserve
        // space even if the previous item exhausted the column.
        if fixed && x.kind == BX_FLEX && c != x.first && q.out == 0 && lb_mt(es, q) > 0.0 &&
                !flex_is_row(es, b) && s_auto(es, x.st, X_HEIGHT) {
            cut_unit(es, top + q.y - lb_mt(es, q), top + q.y, true);
        }
        cut_box(es, c, top, fixed);
        c = q.next;
    }
}
// A soft break between adjacent blocks or table cells can be avoided
// at either edge. Link the last piece before the boundary to the first
// piece after it. Don't change their offsets, overflow or forced breaks.
fn join_column_runs(es: Es&, um: i64, room: f64) {
    let end = es.cut_units.len;
    for i in um..end {
        let u = es.cut_units[i];
        if u.forced || i == um || !u.avoid_before && !es.cut_units[i - 1].avoid_after { continue; }
        var j = i - 1;
        while j > um && es.cut_units[j].y0 >= u.y0 - 0.01 && !es.cut_units[j].forced { j -= 1; }
        let prev = es.cut_units[j];
        if prev.y0 >= u.y0 || u.y1 <= u.y0 { continue; }
        // At an avoid boundary a splittable next item only needs to
        // start in this column. Allow the break inside the item.
        var until = u.y1;
        if room >= 0.0 && until - prev.y0 > room + 0.01 {
            if !u.soft || u.monolith || abs_f(prev.y1 - u.y0) > 0.01 || u.y0 - prev.y0 >= room - 0.01 { continue; }
            until = min(until, u.y0 + 0.03);
        }
        es.cut_units.push(ColUnit { y0: prev.y0, y1: until, forced: false, soft: false });
    }
}
// Where columns h tall begin, of contents from s0 to s1: onto es.cuts. How
// much taller they would have to be for anything more to fit in one of them.
// The first `lead` columns can have another height, `first`.
fn cut_at(es: Es&, um: i64, s0: f64, s1: f64, height: f64, limit_at: i64 = -1, inset: f64 = 0.0, lead: i64 = 0, first: f64 = 0.0) -> f64 {
    let eps = 0.01;
    var short = 1.0e18;
    var s = s0;
    let base = es.cuts.len;
    es.cuts.push(ColCut { at: s0, start: s0, head: inset });
    for turn in 2000 {
        let current = es.cuts.len - 1;
        let h = if current - base < lead { first } else { height };
        var brk = s + h - es.cuts[current].head;
        var foot = 0.0;
        if es.cut_clones.len > 0 && !(limit_at >= 0 && es.cuts.len >= limit_at) {
            let full = brk;
            for _i in es.cut_clones.len + 1 {
                let _before, after = clone_edges(es, um, brk);
                if full - after >= brk - 0.001 { break; }
                var to = full - after;
                // One that has no room for its first borders starts in the
                // next column, and what is before it keeps the room.
                for i in 0..es.cut_clones.len {
                    let q = es.cut_clones[i];
                    if q.unit >= um && clone_open(q, brk) && q.y0 > s + eps { if to <= q.y0 + q.before { to = max(to, q.y0); } }
                }
                if to >= brk - 0.001 { break; }
                foot = full - to;
                brk = to;
            }
            // There is always room for some of the contents: the first line or
            // picture of a box that is in this column from its top.
            var line = 1.0e18;
            for i in um..es.cut_units.len {
                let u = es.cut_units[i];
                if u.whole && u.y0 <= s + eps && u.y1 >= s + 1.0 { line = min(line, u.y1); }
            }
            if brk < line - eps && line < 1.0e17 {
                var held = false;
                for i in 0..es.cut_clones.len {
                    let q = es.cut_clones[i];
                    if q.unit >= um && q.y0 <= s + eps && q.y1 > line - eps { held = true; break; }
                }
                if held {
                    short = min(short, line - brk);
                    brk = line;
                    // The ends of boxes without more contents come with it.
                    var i = es.cut_clones.len;
                    while i > 0 && es.cut_clones[i - 1].unit >= um {
                        i -= 1;
                        let q = es.cut_clones[i];
                        if clone_open(q, brk) && q.y1 - q.after <= brk + eps { brk = q.y1; }
                    }
                    es.cuts[current].whole_end = brk;
                }
            }
            if brk < s + 1.0 { brk = s + 1.0; }
        }
        var forced = false;
        var row_start = false;
        var tables = es.cut_units.len;
        var whole_end = s;
        var parallel = 1.0e18;
        for i in um..es.cut_units.len {
            let u = es.cut_units[i];
            if u.monolith && u.whole && (abs_f(u.y0 - s) < eps ||
                u.y0 > s && u.fit_end > 0.0 && u.fit_end <= brk + eps) {
                if u.fit_end > 0.0 && u.y1 > brk + eps {
                    parallel = min(parallel, u.fit_end as f64);
                }
                whole_end = max(whole_end, u.y1);
            }
            if u.table >= 0 { tables = min(tables, i); }
            if u.forced && u.y0 > s + eps && u.y0 <= brk + eps && (!forced || u.y0 < brk) {
                brk = u.y0;
                forced = true;
                row_start = u.row_start;
            }
        }
        // Source coordinates contain each section once. A continuation
        // needs a header above the next row and a footer below this one.
        var table_top = -1.0;
        var table_end = -1.0;
        var band = PageBand { box: -1, clone: false };
        for i in tables..es.cut_units.len {
            let u = es.cut_units[i];
            if u.table < 0 || brk <= u.y0 + eps || brk >= u.y0 + es.boxes[u.table].h - eps { continue; }
            let table = es.boxes[u.table];
            let top = u.y0 + lb_cap_t(es, table) + lb_bt(es, table);
            let end = u.y0 + table.h - lb_cap_b(es, table) - lb_bb(es, table);
            // Even a splittable first row needs some space past the
            // grid's leading decoration to start in this column.
            let caption_end = u.y0 + lb_cap_t(es, table);
            if !forced && caption_end > u.y0 && caption_end > s + eps && brk > caption_end &&
                    brk <= top + lb_pt(es, table) + table_rowspacing(es, u.table) + eps {
                brk = caption_end;
                break;
            }
            if brk <= top + eps || brk >= end - eps { continue; }
            // Trailing border spacing cannot create a column by itself.
            if brk >= end - table_rowspacing(es, u.table) - eps && !forced {
                brk = end;
                break;
            }
            let candidate = page_band(es, u.table, h, true);
            if candidate.before + candidate.after <= 0.0 || candidate.before + candidate.after >= h - eps { continue; }
            // Clip the last physical fragment even when repeated
            // sections left more source material than it can hold.
            if u.clip_end >= 0.0 && brk < u.clip_end && !forced &&
                    s0 + ((current - base + 1) as f64) * h >= u.clip_end - eps {
                brk = u.clip_end;
                break;
            }
            table_top = top;
            table_end = end;
            band = candidate;
            let limit = s + h - es.cuts[current].head - foot - band.after;
            if brk > limit { brk = limit; forced = false; }
            // A whole first item taller than the available body area
            // overflows below this column. Pushing it past the header
            // in every continuation never gives it any more room.
            if !forced {
                let body = max(s, top + band.before);
                for j in i..es.cut_units.len {
                    let child = es.cut_units[j];
                    if child.whole && abs_f(child.y0 - body) < eps && child.y1 > brk + eps {
                        brk = child.y1;
                        break;
                    }
                }
            }
            break;
        }
        if !forced {
            // If an indivisible box starts at the column edge, moving
            // it again cannot help. Consume the full height once, even
            // if a flexible track or distributed space overlaps it.
            if whole_end > brk + eps {
                es.cuts[current].whole_end = whole_end;
                brk = whole_end;
            }
            // Only the last line of the fragment may give up its
            // trailing half-leading. Keep the untrimmed coordinates
            // for deciding which lines belong to the next column.
            if es.has_text_trim {
                let limit = brk;
                for i in um..es.cut_units.len {
                    let u = es.cut_units[i];
                    if u.trim_end > 0.0 && u.y0 < limit - eps && u.y1 > limit + eps &&
                            u.y1 - (u.trim_end as f64) <= limit + eps { brk = max(brk, u.y1); }
                }
            }
            if brk >= s1 - eps { break; }
            var moved = true;
            for i in um..es.cut_units.len { let u = es.cut_units[i]; if u.y1 > brk + eps { short = min(short, u.y1 - brk); } }
            if foot > 0.0 {
                // A column that reaches the end of a box needs no room for
                // its repeated borders.
                let full = s + h - es.cuts[current].head;
                for i in 0..es.cut_clones.len {
                    let q = es.cut_clones[i];
                    if q.unit >= um && clone_open(q, brk) && q.y1 > full + eps { short = min(short, q.y1 - full); }
                }
            }
            while moved {
                moved = false;
                for i in um..es.cut_units.len {
                    let u = es.cut_units[i];
                    if u.independent || u.soft && !(u.monolith && u.y1 - u.y0 > h + eps) { continue; }
                    if u.y0 >= brk - eps || u.y1 <= brk + eps { continue; }
                    if u.y0 <= s + eps { continue; }
                    var target = u.y0;
                    if u.widow_line >= 0 {
                        // Pull lines to the last column only while the
                        // current fragment keeps its minimum line count.
                        let line = u.widow_line;
                        let offset = u.y0 - es.col_lines[line].y0;
                        var missing: i64 = 0;
                        while missing < u.before && offset + es.col_lines[line - u.before + missing].y0 < s - eps {
                            missing += 1;
                        }
                        if missing > 0 {
                            target = offset + es.col_lines[line + min(missing, u.after - 1)].y0;
                        }
                    }
                    if target < brk - eps { brk = target; moved = true; }
                }
                // A repeated border isn't broken, and stays with some contents.
                for i in 0..es.cut_clones.len {
                    let q = es.cut_clones[i];
                    if q.unit >= um && q.y0 > s + eps && brk > q.y0 + eps && brk <= q.y0 + q.before + eps { brk = q.y0; moved = true; }
                }
            }
        }
        // A sibling after the exhausted parent can begin in the next
        // column alongside the continuation of its overflowing children.
        var next = 1.0e18;
        var content = 1.0e18;
        for i in um..es.cut_units.len {
            let u = es.cut_units[i];
            if u.y0 >= parallel - eps && u.y0 < brk - eps && !forced {
                next = min(next, u.y0);
                continue;
            }
            // Overflow from a single line or monolithic box does not
            // create empty columns (and column rules) after it.
            if u.y0 < brk - eps && (u.whole && u.y1 - u.y0 > h + eps || u.y1 <= brk + eps) { continue; }
            let pos = if u.y0 >= brk - eps { u.y0 } else { brk };
            next = min(next, pos);
            if !u.collapsed { content = min(content, pos); }
        }
        if next > 1.0e17 || next <= s + eps { break; }
        // A collapsed track belongs to the new column, but takes no
        // space. Discard the leading margin of the next block as usual.
        s = if !forced && content < 1.0e17 { content } else { next };
        var trim = 0.0;
        if es.has_text_trim {
            for i in um..es.cut_units.len {
                let u = es.cut_units[i];
                if u.trim_start != 0.0 && abs_f(u.y0 - s) < eps { trim = u.trim_start as f64; break; }
            }
        }
        s += trim;
        var head = 0.0;
        if band.box >= 0 && next >= table_top + band.before - eps && next < table_end - eps {
            // A forced break between rows closes the footer against the
            // preceding row. A break inside a cell reserves its whole row.
            es.cuts[current].foot = if forced && row_start && band.foot >= 0 {
                max(band.after, h - es.cuts[current].head - (next - es.cuts[current].start))
            } else { band.after };
            head = band.before;
        }
        var clone_head = 0.0;
        if es.cut_clones.len > 0 {
            let before, after = clone_edges(es, um, next);
            clone_head = before;
            es.cuts[current].clone_foot = after;
            es.cuts[current].foot += after;
        }
        es.cuts.push(ColCut { at: next, start: s, trim: trim, head: head + clone_head, clone_head: clone_head, forced: forced });
        if limit_at >= 0 && es.cuts.len >= limit_at { break; }
    }
    return short;
}
fn cut_column(es: const Es&, y: f64) -> i64 {
    var k: i64 = 0;
    for i in 1..es.cut_n { if es.cuts[es.cut_m + i].at <= y + 0.01 { k = i; } }
    return k;
}
// Content in a collapsed track stays at the break. Subsequent
// content starts after the discarded margin, including inline fragments.
fn cut_origin(es: const Es&, k: i64, y: f64) -> f64 {
    let point = es.cuts[es.cut_m + k];
    if y < point.start - point.trim && point.at < point.start - point.trim { return point.at; }
    return point.start;
}
fn column_offset(pitch: f64, k: i64) -> f64 {
    return floor((k as f64) * pitch * 64.0 + 0.5) / 64.0;
}
// In paged media the column progression wraps at the page edge.
fn column_x(es: const Es&, k: i64) -> f64 {
    let i = if es.cut_per_page > 0 { k % es.cut_per_page } else { k };
    return column_offset(es.cut_pitch, i);
}
fn column_y(es: const Es&, k: i64) -> f64 {
    let y = es.cut_top + es.cuts[es.cut_m + k].head;
    if es.cut_per_page <= 0 { return y; }
    let row = k / es.cut_per_page;
    if es.cut_stride < 0.0 { return y + (row as f64) * es.cut_h; }
    return y + (if row == 0 { 0.0 } else { es.cut_lead + ((row - 1) as f64) * es.cut_stride });
}
// How much of the contents column k has room for.
fn column_tall(es: const Es&, k: i64) -> f64 {
    if es.cut_per_page <= 0 || es.cut_stride < 0.0 { return es.cut_h; }
    let row = k / es.cut_per_page;
    return if row == (es.cut_n - 1) / es.cut_per_page { es.cut_last } else if row == 0 { es.cut_first } else { es.cut_h };
}
// Fragmentation changes the block offsets of lines. Export the outermost
// baselines in their final positions, including any column spanners.
fn column_baselines(es: Es&, b: i64) {
    var top = -1.0;
    var bottom = -1.0;
    var c = es.boxes[b].first;
    while c >= 0 {
        let q = es.boxes[c];
        if q.out == 0 && lb_b0(es, q) >= 0.0 {
            let at = q.y + lb_b0(es, q);
            if top < 0.0 || at < top { top = at; }
            bottom = max(bottom, q.y + lb_b1(es, q));
        }
        c = q.next;
    }
    if top >= 0.0 { bx_set_b0(es, b, top); bx_set_b1(es, b, bottom); }
}
// Group a centered or end-aligned item with its row peers.
fn flex_stack_start(es: const Es&, item: const LBox&, aligned: bool) -> f64 {
    if aligned && item.ext >= 0 { return item.y - (es.b_ext[item.ext].flex_offset as f64); }
    return item.y;
}
// The space distributed between successive flex items ends at a
// column break. Keep the container's own height, even when its next
// item now starts earlier. For a stack aligned to the end, carrying
// an indivisible item forward also shifts the following items.
fn cut_flex_stack(es: Es&, b: i64, oy: f64) {
    let box = es.boxes[b];
    let row = flex_is_row(es, b);
    let align = s_kw(es, box.st, if row { X_ALIGN_CONTENT } else { X_JUSTIFY_CONTENT });
    let distributed = align == W_SPACE_BETWEEN || align == W_SPACE_AROUND || align == W_SPACE_EVENLY;
    if !distributed && align != W_FLEX_END && align != W_END { return; }
    // Only ordered stacks have a common displacement. Side-by-side
    // items can share it if their row starts at the same height.
    var bottom = 0.0;
    var c = box.first;
    var last_y = -1.0;
    var whole = true;
    while c >= 0 {
        let item = es.boxes[c];
        if item.out == 0 {
            let start = flex_stack_start(es, item, row && distributed);
            if start < bottom && !(row && distributed && start == last_y) { return; }
            if !column_monolith(es, c) || row && start == last_y { whole = false; }
            bottom = max(bottom, item.y + item.h);
            last_y = start;
        }
        c = item.next;
    }
    if !distributed && !whole { return; }
    var shift = 0.0;
    var previous = oy;
    last_y = -1.0;
    c = box.first;
    while c >= 0 {
        let item = es.boxes[c];
        if item.out == 0 {
            let start = flex_stack_start(es, item, row && distributed);
            let y = oy + start;
            if !row || start != last_y {
                // A distributed gap stops at the column edge. Subsequent
                // lines keep their spacing relative to this line.
                if last_y >= 0.0 && distributed {
                    let col = cut_column(es, previous - 0.03);
                    if col + 1 < es.cut_n && !es.cuts[es.cut_m + col + 1].forced {
                        shift = min(shift, es.cuts[es.cut_m + col + 1].start - y);
                    }
                }
                if whole {
                    let at = cut_column(es, y + shift);
                    let end = es.cuts[es.cut_m + at].start + column_tall(es, at);
                    if at + 1 < es.cut_n && item.h <= es.cut_h && y + shift + item.h > end + 0.01 {
                        shift = es.cuts[es.cut_m + at + 1].start - y;
                    }
                }
                last_y = start;
            }
            es.boxes[c].y += shift;
            previous = max(previous, oy + item.y + shift + item.h);
        }
        c = item.next;
    }
}
fn shift_column_line(es: Es&, l: ColLine, dx: f64, dy: f64) {
    for j in l.f0..l.f1 { es.frags[j].x += dx; es.frags[j].y += dy; es.frags[j].base += dy; }
    for j in l.a0..l.a1 { let a = es.col_atoms[j]; es.boxes[a].x += dx; es.boxes[a].y += dy; }
}
// The contents of b, at (ox, oy) in one column, go to where they are in many;
// b itself is at (nx, ny) now.
recursive fn cut_shift(es: Es&, b: i64, ox: f64, oy: f64, nx: f64, ny: f64) {
    let x = es.boxes[b];
    if x.ifc {
        var top = -1.0;
        var bottom = -1.0;
        // A sliced block can start partway through the column set. Its
        // line indices refer to its own slices, starting at zero.
        let first = if lb_sl_n(es, x) > 0 { cut_column(es, oy) } else { 0 };
        for i in lb_ln(es, x)..lb_ln(es, x) + lb_ln_n(es, x) {
            let l = es.col_lines[i];
            let k = cut_column(es, oy + l.y0);
            es.col_lines[i].column = k as i32;
            es.col_lines[i].slice = (k - first) as i32;
            let dx = ox + column_x(es, k) - nx;
            let dy = oy - cut_origin(es, k, oy + l.y0) + column_y(es, k) - ny;
            es.col_lines[i].placed_y = dy;
            if l.baseline >= 0.0 {
                let at = l.baseline + dy;
                if top < 0.0 || at < top { top = at; }
                bottom = max(bottom, at);
            }
            shift_column_line(es, l, dx, dy);
        }
        if top >= 0.0 { bx_set_b0(es, b, top); bx_set_b1(es, b, bottom); }
    }
    if x.kind == BX_FLEX && column_stack_owner(es, b) && es.flex_stacks[es.stack_base].count > 0 {
        let old_m = es.cut_m;
        let old_n = es.cut_n;
        let old_top = es.cut_top;
        let start_x = ox - nx + column_x(es, cut_column(es, oy));
        es.cut_top = if lb_sl_n(es, x) > 1 { 0.0 } else { -es.cuts[es.flex_stacks[es.stack_base].cut].head };
        let old_base = es.clone_base;
        es.clone_base = es.clone_path.len;
        for i in es.stack_base..es.flex_stacks.len {
            let item = es.flex_stacks[i];
            es.cut_m = item.cut;
            es.cut_n = item.count;
            cut_move(es, item.box, start_x, 0.0, 0.0, 0.0, false, item.forced);
        }
        es.cut_top = old_top;
        es.clone_base = old_base;
        es.cut_m = old_m;
        es.cut_n = old_n;
        var abs = x.first;
        while abs >= 0 {
            if es.boxes[abs].out >= 3 { cut_move(es, abs, ox, oy, nx, ny); }
            abs = es.boxes[abs].next;
        }
        column_baselines(es, b);
        return;
    }
    if x.kind == BX_FLEX && !s_auto(es, x.st, X_HEIGHT) && lb_sl_n(es, x) > 1 {
        cut_flex_stack(es, b, oy);
    }
    var c = x.first;
    while c >= 0 { cut_move(es, c, ox, oy, nx, ny); c = es.boxes[c].next; }
    if !x.ifc && lb_sl_n(es, x) > 0 { column_baselines(es, b); }
}
fn column_clone(es: Es&, st: i64) -> bool {
    if !es.has_deco_clone { return false; }
    let split, _at = style_kept(es, es.cvars[..], es.styles[..], st,
        [atom(es, "box-decoration-break"), atom(es, "-webkit-box-decoration-break")], false, false);
    return split >= 0 && es.cvars[split].val >= 0 && str_eq_ascii(es, es.cvars[split].val, "clone");
}
// A row advances by its longest flow. A child taller than a column
// occupies one column in its own cell, not extra space in the next
// cell. Measure before moving any boxes. Only aligned, uninterrupted
// block stacks share a uniform advance. Other rows keep their breaks.
fn column_row_advance(es: Es&, b: i64, height: f64, start: f64) -> f64 {
    let box = es.boxes[b];
    var row = b;
    if box.kind == BX_TABLE {
        if lb_cap_t(es, box) > 0.0 || lb_cap_b(es, box) > 0.0 || table_rowspacing(es, b) != 0.0 { return 0.0; }
        row = box.last;
        if row >= 0 && es.boxes[row].kind == BX_GROUP { row = es.boxes[row].last; }
        if row < 0 || es.boxes[row].kind != BX_ROW { return 0.0; }
    } else if box.kind != BX_GRID || bx_grid(es, b) < 0 { return 0.0; }
    let track = es.boxes[row];
    if track.first < 0 || track.first == track.last || vertical_context(es, b) ||
            column_monolith(es, b) || clips_content(es, b) { return 0.0; }
    let y = if row != b { box.h - track.h } else { es.boxes[track.last].y };
    let extent = box.h - y;
    if extent <= height || abs_f(start + y - round((start + y) / height) * height) > 0.01 { return 0.0; }
    var longest = 0.0;
    var excess = 0.0;
    var cells: i64 = 0;
    var last_overflow = 0.0;
    for pass in 2 {
        var c = track.first;
        while c >= 0 {
            let item = es.boxes[c];
            if row == b && item.y < y { c = item.next; continue; }
            if pass == 0 && (item.out != 0 || item.kind != BX_BLOCK || item.ifc || column_monolith(es, c) ||
               clips_content(es, c) || (!item.anon && es.styles[item.st].broken) ||
               abs_f(item.h - extent) > 0.01 || item.y != (if row == b { y } else { 0.0 })) { return 0.0; }
            var consumed = 0.0;
            var over = 0.0;
            var d = item.first;
            while d >= 0 {
                let child = es.boxes[d];
                let whole = column_monolith(es, d);
                if pass == 0 && (child.out != 0 || child.kind != BX_BLOCK || child.anon ||
                        abs_f(child.y - consumed - over) > 0.01 || es.styles[child.st].broken ||
                        (!whole && child.first >= 0)) { return 0.0; }
                let size = sv(es, child.st, X_HEIGHT);
                let fills = size.k == CV_LEN && size.a == 0.0 && size.b == 100.0;
                if pass == 0 && fills && (item.first != item.last || whole) { return 0.0; }
                if pass == 1 {
                    es.boxes[d].y = consumed;
                    if fills { es.boxes[d].h = longest; }
                }
                if whole && child.h > height {
                    if pass == 0 && abs_f(consumed - round(consumed / height) * height) > 0.01 { return 0.0; }
                    over += child.h - height;
                    if child.next < 0 { last_overflow = max(last_overflow, consumed + height); }
                }
                consumed = child.y + child.h - over;
                if pass == 0 && !fills { longest = max(longest, consumed); }
                d = child.next;
            }
            if pass == 0 {
                excess = max(excess, over);
                cells += 1;
            } else {
                var end = longest;
                if over > 0.0 && consumed + over >= extent { end = consumed; }
                else if row != b && over > 0.0 {
                    end = min(end, ceil((extent - over) / height) * height);
                }
                es.boxes[c].h = end;
                if last_overflow == longest && over == 0.0 {
                    let ext = bx_ext_at(es, c);
                    es.b_ext[ext].column_tail = true;
                }
            }
            c = item.next;
        }
        if pass == 0 {
            if cells < 2 || excess <= 0.0 { return 0.0; }
            longest = max(longest, extent - excess);
            if longest > extent || longest < height { return 0.0; }
            // An earlier grid track pins the start of this one. Preserve
            // that grid's measured track offsets and outer height.
            if row == b && y > 0.0 { longest = extent; }
            let specified = height_prop(es, b, X_HEIGHT, -1.0);
            if specified > 0.0 { longest = min(extent, max(longest, specified - y)); }
        }
    }
    let row_ext = bx_ext_at(es, row);
    es.b_ext[row_ext].parallel_columns = true;
    // A row that ends in indivisible overflow can leave an empty
    // continuation beside the next sibling in the following column.
    if last_overflow == longest {
        es.b_ext[row_ext].column_tail = true;
        let box_ext = bx_ext_at(es, b);
        es.b_ext[box_ext].column_tail = true;
        if row != b && track.parent != b {
            let parent_ext = bx_ext_at(es, track.parent);
            es.b_ext[parent_ext].column_tail = true;
        }
    }
    let delta = longest - extent;
    es.boxes[b].h += delta;
    if row != b {
        es.boxes[row].h += delta;
        if track.parent != b { es.boxes[track.parent].h += delta; }
    }
    return delta;
}
// Restore the physical height in the owning cell and its row. Other
// cells keep the nominal column height even when the row paints past it.
fn column_row_slices(es: Es&, c: i64, fy: f64, first: i64) {
    let item = es.boxes[c];
    let row = es.boxes[item.parent];
    let last = cut_column(es, fy - item.y) + lb_sl_n(es, row) - 1;
    var d = item.first;
    while d >= 0 {
        let child = es.boxes[d];
        if child.h > es.cut_h && column_monolith(es, d) {
            let at = cut_column(es, fy + child.y);
            var a = c;
            while a >= 0 {
                let box = es.boxes[a];
                // An overflowing cell may finish before the others. The
                // row and its enclosing table finish in the same column.
                let part = if a == c { at - first } else { lb_sl_n(es, box) - 1 - (last - at) };
                if part >= 0 && part < lb_sl_n(es, box) {
                    let j = lb_sl(es, box) + part;
                    es.slices[j].h = max(es.slices[j].h, child.h);
                    es.slices[j].all = max(es.slices[j].all, es.slices[j].off + child.h);
                    es.boxes[a].h = max(es.boxes[a].h, es.slices[j].y + child.h);
                }
                if box.kind == BX_GRID || box.kind == BX_TABLE { break; }
                a = box.parent;
            }
        }
        d = child.next;
    }
}
// A deferred float leaves the tail of the current column available
// to the next independent block. Reserve the float's band within
// its extent, then exclude it from the painted fragments in cut_move.
// Reuse lines only when a line boundary already matches this break.
fn column_float_space(es: Es&, f: i64, py: f64, height: f64) {
    let box = es.boxes[f];
    var candidate = f;
    if box.anon && box.ifc {
        // Text preceding a float shares an anonymous block with it.
        candidate = box.first;
        while candidate >= 0 && es.boxes[candidate].out == 0 { candidate = es.boxes[candidate].next; }
        if candidate < 0 || es.boxes[candidate].out >= 3 || box.h > es.boxes[candidate].y + 0.01 { return; }
    }
    let a = es.boxes[candidate];
    let start = a.y + (if candidate == f { 0.0 } else { box.y });
    if box.next < 0 || a.anon || a.h <= 0.0 || lb_mt(es, a) != 0.0 || lb_mb(es, a) != 0.0 ||
        !column_monolith(es, candidate) && !column_avoid(es, a.st, "break-inside", "-webkit-column-break-inside") { return; }
    let c = box.next;
    let q = es.boxes[c];
    if q.out != 0 || q.anon || q.kind != BX_BLOCK || !is_bfc(es, c) ||
        q.x + q.w <= a.x || q.x >= a.x + a.w ||
        clears(es, c) || !may_cut(es, c) || lb_mt(es, q) != 0.0 || abs_f(q.y - start - a.h) > 0.01 ||
        es.styles[q.st].broken && says_column(es, q.st, "break-before", "-webkit-column-break-before", "break-before") { return; }
    let y = start - py;
    let room = height - (y - floor(y / height) * height);
    if y <= 0.0 || room >= height - 0.01 || room >= a.h - 0.01 || room >= q.h - 0.01 { return; }
    if q.first >= 0 && !q.ifc {
        // When the break falls between stacked blocks, reserve the
        // float's band in the continuation. Static positions following
        // that break must advance with their in-flow siblings.
        if vedge(es, c) > 0.0 || a.h > height || !visible_axis(es, c, X_OVERFLOW_X) { return; }
        var end = 0.0;
        var edge = false;
        var inner = q.first;
        while inner >= 0 {
            let item = es.boxes[inner];
            if item.out == 0 {
                if item.kind != BX_BLOCK || item.anon || item.y != end || es.styles[item.st].broken { return; }
                end += item.h;
                if abs_f(end - room) < 0.01 { edge = true; }
            } else if item.out < 3 { return; }
            inner = item.next;
        }
        if !edge { return; }
        inner = q.first;
        while inner >= 0 {
            let item = es.boxes[inner];
            if item.out == 0 && item.y >= room - 0.01 { es.boxes[inner].y += a.h; }
            if item.out >= 3 && lb_suy(es, item) >= room - 0.01 { bx_set_suy(es, inner, lb_suy(es, item) + a.h); }
            inner = item.next;
        }
    } else if q.first >= 0 {
        if !column_monolith(es, candidate) || lb_ln_n(es, q) == 0 || !s_auto(es, q.st, X_HEIGHT) { return; }
        var edge = false;
        for i in lb_ln(es, q)..lb_ln(es, q) + lb_ln_n(es, q) {
            if abs_f(es.col_lines[i].y0 - room) < 0.01 { edge = true; }
        }
        if !edge { return; }
        // Only independent floats can be moved without rewrapping
        // text. Normal floats still need the original line layout.
        var inner = q.first;
        while inner >= 0 {
            let item = es.boxes[inner];
            if item.out != 0 && (item.out >= 3 || !column_avoid(es, item.st, "break-inside", "-webkit-column-break-inside")) { return; }
            inner = item.next;
        }
        for i in lb_ln(es, q)..lb_ln(es, q) + lb_ln_n(es, q) {
            let line = es.col_lines[i];
            if line.y0 >= room - 0.01 {
                shift_column_line(es, line, 0.0, a.h);
                es.col_lines[i].y0 += a.h;
                es.col_lines[i].y1 += a.h;
                if line.baseline >= 0.0 { es.col_lines[i].baseline += a.h; }
            }
        }
        inner = q.first;
        while inner >= 0 {
            let item = es.boxes[inner];
            if item.out != 0 && item.y + item.h > room + 0.01 {
                es.boxes[inner].y = max(room, item.y) + a.h;
                es.boxes[c].h = max(es.boxes[c].h, max(room, item.y) + item.h);
            }
            inner = item.next;
        }
    }
    es.boxes[candidate].y += room;
    es.boxes[c].y = start;
    es.boxes[c].h += a.h;
    let ext = bx_ext_at(es, c);
    es.b_ext[ext].col_skip = a.h as f32;
}
// A break before an indivisible child uses the remaining space
// in the current column. It counts against a fixed parent height.
// Children past that height overflow alongside the next sibling.
fn column_stack_advance(es: Es&, b: i64, height: f64, start: f64) -> f64 {
    let q = es.boxes[b];
    if q.first < 0 || q.anon || q.ifc || q.h <= height || start < 0.0 ||
        (q.kind != BX_BLOCK && q.kind != BX_FLEX && q.kind != BX_GRID) ||
        s_auto(es, q.st, X_HEIGHT) || !may_cut(es, b) || vedge(es, b) != 0.0 { return 0.0; }
    var filled = start - floor(start / height) * height;
    var end = 0.0;
    var oversize = false;
    var remaining = q.h;
    var child = q.first;
    while child >= 0 {
        let item = es.boxes[child];
        if item.out != 0 || item.anon || !column_monolith(es, child) || abs_f(item.y - end) > 0.01 ||
            es.styles[item.st].broken { return 0.0; }
        if item.h > height { oversize = true; }
        if filled > 0.0 && filled + item.h > height + 0.01 {
            remaining = max(end, remaining - (height - filled));
            filled = 0.0;
        }
        end += item.h;
        filled += item.h;
        if filled >= height - 0.01 { filled = 0.0; }
        child = item.next;
    }
    if !oversize || abs_f(end - q.h) > 0.01 || remaining >= q.h { return 0.0; }
    es.boxes[b].h = remaining;
    return remaining - q.h;
}
// A cell retains its measured row height after a break discards
// a block margin. The spare space belongs at the bottom of the cell.
fn column_cell_margins(es: Es&, b: i64, height: f64, start: f64) {
    let id = bx_tbl(es, b);
    if id < 0 || es.tinfo[id].cells_n != 1 || table_rowspacing(es, b) != 0.0 { return; }
    let cell = es.tcells[es.tinfo[id].cells].box;
    let box = es.boxes[cell];
    if box.ifc || box.first == box.last || box.y != 0.0 || box.h != es.boxes[b].h { return; }
    for pass in 2 {
        var c = es.boxes[cell].first;
        var end = 0.0;
        var filled = start - floor(start / height) * height;
        var shift = 0.0;
        while c >= 0 {
            let item = es.boxes[c];
            let margin = item.y - end;
            if pass == 0 && (item.out != 0 || item.anon || margin < 0.0 || !column_monolith(es, c) ||
                abs_f(margin - lb_mt(es, item)) > 0.01 || es.styles[item.st].broken) { return; }
            let space = height - filled;
            if margin + item.h > space && c != es.boxes[cell].first {
                shift += max(0.0, margin - space);
                filled = 0.0;
            } else { filled += margin; }
            if pass == 1 { es.boxes[c].y -= shift; }
            end = item.y + item.h;
            filled = min(height, filled + item.h);
            c = item.next;
        }
        if shift == 0.0 { return; }
    }
}
// A forced break between blocks inside a definite flex item uses
// the item's existing height. Only its children move to the next
// column. A sibling can flow alongside their overflow.
fn column_item_breaks(es: Es&, b: i64, height: f64, start: f64) -> bool {
    let q = es.boxes[b];
    if q.first == q.last || q.kind != BX_BLOCK || q.ifc || s_auto(es, q.st, X_HEIGHT) || !may_cut(es, b) { return false; }
    var c = q.first;
    var end = 0.0;
    var breaks = false;
    while c >= 0 {
        let x = es.boxes[c];
        if x.anon || x.out != 0 || x.kind != BX_BLOCK || x.y < end { return false; }
        if es.styles[x.st].broken { breaks = true; }
        end = x.y + x.h;
        c = x.next;
    }
    if !breaks { return false; }
    var shift = 0.0;
    var after = false;
    var propagate = false;
    c = q.first;
    while c >= 0 {
        let x = es.boxes[c];
        let broken = es.styles[x.st].broken;
        if after || c != q.first && broken && says_column(es, x.st, "break-before", "-webkit-column-break-before", "break-before") {
            let pos = start + x.y + shift;
            let edge = ceil(pos / height) * height;
            // If the item ends in this fragment, break-after on its
            // last child here also applies to the next flex item.
            if after && pos <= start + q.h && start + q.h < edge { propagate = true; }
            shift += edge - pos;
        }
        after = broken && says_column(es, x.st, "break-after", "-webkit-column-break-after", "break-after");
        es.boxes[c].y += shift;
        c = x.next;
    }
    return propagate;
}
// A break after the final in-flow descendant propagates to the
// row boundary, even when the item has a parallel sibling.
fn forced_item_end(es: Es&, b: i64) -> bool {
    var c = b;
    while es.boxes[c].kind == BX_BLOCK && !es.boxes[c].ifc && es.boxes[c].last >= 0 {
        c = es.boxes[c].last;
        let item = es.boxes[c];
        if item.out != 0 || item.anon { break; }
        if es.styles[item.st].broken && says_column(es, item.st, "break-after", "-webkit-column-break-after", "break-after") { return true; }
    }
    return false;
}
// Reserve the tail of each column skipped by a forced break. An auto
// flex container grows up to its own limit. Items beyond that edge
// still move, but the next sibling follows the capped container.
fn column_flex_breaks(es: Es&, b: i64, height: f64, start: f64) -> f64 {
    let q = es.boxes[b];
    if q.kind != BX_FLEX || q.anon || q.first == q.last || !s_auto(es, q.st, X_HEIGHT) ||
        !may_cut(es, b) { return 0.0; }
    // Only group items whose measured lines are in flow order with a
    // common start. Leave overlapping and reversed runs to cut_box.
    let row = flex_is_row(es, b);
    var c = q.first;
    var end = 0.0;
    var line = 0.0;
    var breaks = false;
    while c >= 0 {
        let item = es.boxes[c];
        let pull = item.ext >= 0 && es.b_ext[item.ext].flex_margin_break;
        let edge = if pull { item.y - lb_mt(es, item) } else { item.y };
        if item.out != 0 || item.anon || c != q.first && edge < end - 0.01 && !(row && edge == line) { return 0.0; }
        line = edge;
        end = max(end, max(edge, item.y + item.h));
        if es.styles[item.st].broken || !row && item.first != item.last || row && forced_item_end(es, c) { breaks = true; }
        c = item.next;
    }
    if !breaks { return 0.0; }
    var shift = 0.0;
    var forced = false;
    var prior = 0.0;
    var last_edge = 0.0;
    c = q.first;
    while c >= 0 {
        let first = c;
        line = es.boxes[c].y;
        var after = false;
        while c >= 0 && (c == first || row && es.boxes[c].y == line &&
                !(es.boxes[c].ext >= 0 && es.b_ext[es.boxes[c].ext].flex_margin_break)) {
            let item = es.boxes[c];
            if row && forced_item_end(es, c) { after = true; }
            if es.styles[item.st].broken {
                if says_column(es, item.st, "break-before", "-webkit-column-break-before", "break-before") { forced = true; }
                if says_column(es, item.st, "break-after", "-webkit-column-break-after", "break-after") { after = true; }
            }
            c = item.next;
        }
        let x = es.boxes[first];
        let pull = x.ext >= 0 && es.b_ext[x.ext].flex_margin_break;
        if first != q.first && forced {
            let pos = start + line + shift - (if pull || !row { lb_mt(es, x) } else { 0.0 });
            // Rows whose margins consume their entire height can
            // still force successive breaks at the same flow offset.
            let edge = max(if pull { prior + height } else { height }, ceil(pos / height) * height);
            shift += edge - pos;
            prior = edge;
            if pull { last_edge = edge - start; }
        } else if pull { es.b_ext[x.ext].flex_margin_break = false; }
        if !row && column_item_breaks(es, first, height, start + line + shift) { after = true; }
        forced = after;
        var i = first;
        while i != c { es.boxes[i].y += shift; i = es.boxes[i].next; }
    }
    // Preserve the empty continuation in getClientRects even if
    // the break is exactly at the end of the last occupied column.
    if last_edge > 0.0 && last_edge >= end + shift {
        let ext = bx_ext_at(es, b);
        es.b_ext[ext].column_tail = true;
    }
    if shift <= 0.0 && last_edge <= q.h { return 0.0; }
    let h = clamp_h(es, b, max(q.h, end + shift + lb_bb(es, q) + lb_pb(es, q)), -1.0);
    es.boxes[b].h = h;
    return h - q.h;
}
// A cloned border and padding consume space in each fragment. Reserve
// the repeated edges before cutting a fixed-height sequential flow, so
// the next sibling starts after the last copy, including partial columns.
fn reserve_column_edges(es: Es&, b: i64, py: f64, height: f64) -> f64 {
    var extra = 0.0;
    var c = es.boxes[b].first;
    while c >= 0 {
        let q = es.boxes[c];
        if (q.out == 1 || q.out == 2 || q.anon && q.ifc) && extra == 0.0 { column_float_space(es, c, py, height); }
        if q.out == 0 {
            es.boxes[c].y += extra;
            if lb_cr_n(es, q) == 1 && es.col_runs[lb_cr(es, q)].nested_flow > 0.0 {
                if q.first != q.last { extra += nested_sibling_height(es, c, height, q.y + extra - py); }
                else { extra += nested_flex_height(es, c, height, q.y + extra - py); }
            }
            if q.kind == BX_FLEX { extra += column_flex_breaks(es, c, height, q.y + extra - py); }
            if q.kind == BX_BLOCK && q.first >= 0 && q.first == q.last && !q.anon && !s_auto(es, q.st, X_HEIGHT) {
                let _unused = column_flex_breaks(es, q.first, height, q.y + extra + es.boxes[q.first].y - py);
            }
            if q.kind == BX_TABLE { column_cell_margins(es, c, height, q.y + extra - py); }
            extra += column_stack_advance(es, c, height, q.y + extra - py);
            if q.kind == BX_GRID || q.kind == BX_TABLE {
                extra += column_row_advance(es, c, height, q.y + extra - py);
            }
            if q.ifc && !q.vertical_stack && lb_cr_n(es, q) == 1 && lb_ln_n(es, q) > 0 &&
                    !column_monolith(es, c) && column_clone(es, q.st) {
                let edge = vedge(es, c);
                if edge > 0.0 && height > edge + 0.01 {
                    let start = max(0.0, q.y + extra - py);
                    let offset = start - floor(start / height) * height;
                    let content = q.h - edge;
                    let copies = floor((content + offset - 0.01) / (height - edge));
                    let growth = min(2000.0, max(0.0, copies)) * edge;
                    es.boxes[c].h += growth;
                    extra += growth;
                }
            }
        }
        c = q.next;
    }
    return extra;
}
// Each full group consumes one outer column. Its first row only
// has the remaining height below earlier siblings.
fn nested_row_extent(es: Es&, b: i64, height: f64, room: f64, flow: f64) -> f64 {
    let q = es.boxes[b];
    let index = lb_cr(es, q);
    let n = es.col_runs[index].n as f64;
    let first = n * room;
    es.col_runs[index].nested_flow = flow;
    es.col_runs[index].h = room;
    var used = min(flow, room);
    if flow > first {
        let later = flow - first;
        let full = floor(later / (n * height));
        used += full * height + min(height, later - full * n * height);
    }
    es.boxes[b].h = used;
    return used - q.h;
}
// Keep consecutive blocks in flow coordinates until the outer
// column set has measured the space above this row.
fn nested_siblings(es: Es&, b: i64) -> bool {
    let q = es.boxes[b];
    if q.first < 0 || q.first == q.last || q.ifc || q.out != 0 ||
        !s_auto(es, q.st, X_HEIGHT) || !s_auto(es, q.st, X_MIN_HEIGHT) ||
        !s_auto(es, q.st, X_MAX_HEIGHT) || vedge(es, b) != 0.0 ||
        vertical_context(es, b) || column_monolith(es, b) || spans_columns(es, b) ||
        column_avoid(es, q.st, "break-inside", "-webkit-column-break-inside") { return false; }
    var c = q.first;
    var at = 0.0;
    while c >= 0 {
        let x = es.boxes[c];
        let floating = x.out == 1 || x.out == 2;
        // Non-contiguous flow, overlapping floats and blocks with their
        // own internal breaks need the general layout pass.
        if x.kind != BX_BLOCK || x.anon || x.first >= 0 && !column_monolith(es, c) ||
            x.out >= 3 || x.h <= 0.0 || x.y != at || lb_mb(es, x) != 0.0 || spans_columns(es, c) || column_clone(es, x.st) ||
            es.styles[x.st].broken && (says_column(es, x.st, "break-before", "-webkit-column-break-before", "break-before") ||
            says_column(es, x.st, "break-after", "-webkit-column-break-after", "break-after")) { return false; }
        if !floating { at += x.h; }
        c = x.next;
    }
    return true;
}
fn nested_sibling_height(es: Es&, b: i64, height: f64, start: f64) -> f64 {
    let q = es.boxes[b];
    let index = lb_cr(es, q);
    let n = es.col_runs[index].n as f64;
    let room = height - (start - floor(start / height) * height);
    let first = n * room;
    var flow = 0.0;
    var depth = 0.0;
    var c = q.first;
    while c >= 0 {
        let x = es.boxes[c];
        let keep = column_monolith(es, c);
        if keep || column_avoid(es, x.st, "break-inside", "-webkit-column-break-inside") {
            if room < height && x.h > room && flow < first { flow = first; }
            let size = if flow < first { room } else { height };
            let pos = if flow < first { flow } else { flow - first };
            let offset = pos - floor(pos / size) * size;
            if offset > 0.0 && x.h > size - offset { flow += size - offset; }
        }
        es.boxes[c].y = flow;
        // A monolith overflows a full column in place. A float can
        // continue through later columns without advancing its siblings.
        let end = flow + (if keep { min(x.h, height) } else { x.h });
        depth = max(depth, end);
        if x.out == 0 { flow = end; }
        c = x.next;
    }
    return nested_row_extent(es, b, height, room, depth);
}
// Project each child's continuous interval onto the outer slices,
// using the column pitch and writing direction of the inner set.
fn place_nested_siblings(es: Es&, b: i64) {
    let q = es.boxes[b];
    let row = es.col_runs[lb_cr(es, q)];
    let first = lb_sl(es, q);
    let stop = first + lb_sl_n(es, q);
    var group = first;
    var offset = 0.0;
    for i in first..stop { es.slices[i].columns = 0; }
    var c = q.first;
    while c >= 0 {
        let x = es.boxes[c];
        // A float can extend beyond the next in-flow child's start.
        while group > first && x.y < offset - 0.0001 {
            group -= 1;
            offset -= es.slices[group].h * (row.n as f64);
        }
        var left = 1.0e18;
        var top = 1.0e18;
        var right = -1.0e18;
        var bottom = -1.0e18;
        let base = es.slices.len;
        let whole = column_monolith(es, c);
        var used = 0.0;
        for turn in 2000 {
            let at = x.y + used;
            while group + 1 < stop && at >= offset + es.slices[group].h * (row.n as f64) - 0.0001 {
                offset += es.slices[group].h * (row.n as f64);
                group += 1;
            }
            let piece = es.slices[group];
            if piece.h <= 0.0 { break; }
            let col = min(2000.0, max(0.0, floor((at - offset) / piece.h)));
            let inset = max(0.0, at - offset - col * piece.h);
            if inset >= piece.h { break; }
            let size = if whole { x.h } else { min(x.h - used, piece.h - inset) };
            let dx = x.x + piece.x + row.x + round(col * row.pitch * 64.0) / 64.0;
            let dy = piece.y + inset;
            es.slices.push(Slice { x: dx, y: dy, w: x.w, h: size, off: used, all: x.h });
            es.slices[group].columns = max(es.slices[group].columns, (col as! i32) + 1);
            left = min(left, dx);
            top = min(top, dy);
            right = max(right, dx + x.w);
            bottom = max(bottom, dy + size);
            used += size;
            if used >= x.h - 0.0001 { break; }
        }
        if es.slices.len > base {
            for i in base..es.slices.len { es.slices[i].x -= left; es.slices[i].y -= top; }
            bx_set_sl(es, c, base);
            bx_set_sl_n(es, c, es.slices.len - base);
            es.boxes[c].x = left;
            es.boxes[c].y = top;
            es.boxes[c].w = right - left;
            es.boxes[c].h = bottom - top;
        }
        c = x.next;
    }
}
// When a sequential inner column set contains a single flexbox, the
// outer column determines the available height for each group. Keep
// its flex items in continuous coordinates until that height is known.
fn nested_flex_flow(es: Es&, b: i64) -> bool {
    let q = es.boxes[b];
    if q.first < 0 || q.first != q.last || !s_auto(es, q.st, X_MIN_HEIGHT) ||
        q.out != 0 || !s_auto(es, q.st, X_HEIGHT) || !s_auto(es, q.st, X_MAX_HEIGHT) ||
        vedge(es, b) != 0.0 || vertical_context(es, b) || column_monolith(es, b) || spans_columns(es, b) ||
        column_avoid(es, q.st, "break-inside", "-webkit-column-break-inside") { return false; }
    let f = es.boxes[q.first];
    if f.kind != BX_FLEX || f.out != 0 || f.anon || f.y != 0.0 || f.h <= 0.0 ||
        !may_cut(es, q.first) || vedge(es, q.first) != 0.0 || lb_mb(es, f) != 0.0 ||
        spans_columns(es, q.first) || column_clone(es, f.st) { return false; }
    var c = f.first;
    while c >= 0 {
        let x = es.boxes[c];
        if x.kind != BX_BLOCK || x.anon || x.first >= 0 || column_monolith(es, c) ||
            x.out != 0 && x.out != 3 { return false; }
        if es.styles[x.st].broken && (says_column(es, x.st, "break-before", "-webkit-column-break-before", "break-before") ||
            says_column(es, x.st, "break-after", "-webkit-column-break-after", "break-after")) { return false; }
        c = x.next;
    }
    return true;
}
// Flow offsets count each inner column separately. The first group
// has only the space remaining below preceding outer siblings.
fn nested_flex_height(es: Es&, b: i64, height: f64, start: f64) -> f64 {
    let q = es.boxes[b];
    let index = lb_cr(es, q);
    let n = es.col_runs[index].n as f64;
    let room = height - (start - floor(start / height) * height);
    let first = n * room;
    let flex = es.boxes[q.first];
    let row = flex_is_row(es, q.first);
    var flow = flex.h;
    var c = flex.first;
    var shift = 0.0;
    while c >= 0 {
        let x = es.boxes[c];
        if x.out != 0 { c = x.next; continue; }
        let begin = c;
        let y = x.y - lb_mt(es, x);
        var end = y;
        var keep_next = false;
        while c >= 0 {
            let item = es.boxes[c];
            if item.out == 0 {
                if c != begin && (!row || item.y - lb_mt(es, item) != y) { break; }
                end = max(end, item.y + item.h + lb_mb(es, item));
                if column_avoid(es, item.st, "break-after", "-webkit-column-break-after") { keep_next = true; }
            }
            c = item.next;
        }
        // Keep the entire row together if a larger outer column
        // can also accommodate the start of the row that follows.
        if keep_next && c >= 0 && room < height && end + shift == first && end - y < height {
            shift += end - y;
        }
        var used = end + shift;
        var i = begin;
        while i != c {
            let item = es.boxes[i];
            if item.out == 0 {
                let pos = item.y + shift;
                let move = pos < first && room < height && item.h > room &&
                    column_avoid(es, item.st, "break-inside", "-webkit-column-break-inside");
                let dest = if move { first } else { pos };
                es.boxes[i].y = dest;
                used = max(used, dest + item.h + lb_mb(es, item));
            }
            i = item.next;
        }
        flow = max(flow, used);
        if row { shift = used - end; }
    }
    if row && s_auto(es, flex.st, X_HEIGHT) { es.boxes[q.first].h = flow; }
    return nested_row_extent(es, b, height, room, flow);
}
// Project the item's interval onto the containing flex fragments.
// A position or a border may extend past the last occupied fragment.
fn nested_flex_item(es: Es&, b: i64, c: i64, x: f64, y: f64) -> f64, f64 {
    let f = es.boxes[b];
    let q = es.boxes[c];
    let first = lb_sl(es, f);
    let stop = first + lb_sl_n(es, f);
    let base = es.slices.len;
    var left = 1.0e18; var top = 1.0e18;
    var right = -1.0e18; var bottom = -1.0e18;
    // A long stack of short items should not rescan all earlier
    // columns for every item. Search the ordered flow offsets.
    var lo = first;
    var hi = stop;
    while lo + 1 < hi {
        let mid = (lo + hi) / 2;
        if es.slices[mid].off <= y { lo = mid; } else { hi = mid; }
    }
    for i in lo..stop {
        let s = es.slices[i];
        if i > lo && s.off >= y + q.h { break; }
        let from = if i == first { y } else { max(y, s.off) };
        let to = if i + 1 == stop { y + q.h } else { min(y + q.h, es.slices[i+1].off) };
        if to <= from && q.h > 0.0 { continue; }
        let dx = x + s.x;
        let dy = from - s.off + s.y;
        es.slices.push(Slice { x: dx, y: dy, w: q.w, h: to - from, off: from - y, all: q.h });
        left = min(left, dx); top = min(top, dy);
        right = max(right, dx + q.w); bottom = max(bottom, dy + to - from);
    }
    if base == es.slices.len { return x, y; }
    if base + 1 == es.slices.len { es.slices.resize(base); return left, top; }
    for i in base..es.slices.len {
        es.slices[i].x -= left;
        es.slices[i].y -= top;
    }
    bx_set_sl(es, c, base);
    bx_set_sl_n(es, c, es.slices.len - base);
    es.boxes[c].w = right - left; es.boxes[c].h = bottom - top;
    return left, top;
}
// A continuous block may already have been split into inner columns.
// Read its original dimensions before distributing it across outer
// fragments. Lines, stacked siblings and monolithic content have
// their own break constraints.
fn column_stream(es: Es&, b: i64) -> f64, f64 {
    let q = es.boxes[b];
    if q.first < 0 || q.first != q.last || q.ifc || q.vertical_stack || lb_cr_n(es, q) != 1 ||
        vedge(es, b) > 0.0 || !es.col_runs[lb_cr(es, q)].final_row { return 0.0, 0.0; }
    let c = q.first;
    let child = es.boxes[c];
    let run = es.col_runs[lb_cr(es, q)];
    if run.nested_flow > 0.0 { return child.w, run.nested_flow; }
    if child.kind != BX_BLOCK || child.first >= 0 || child.out != 0 || child.y != 0.0 ||
        child.anon || column_monolith(es, c) || column_clone(es, child.st) { return 0.0, 0.0; }
    if lb_sl_n(es, child) > 0 {
        let start = es.slices[lb_sl(es, child)];
        return start.w, start.all;
    }
    return child.w, child.h;
}
// Fill each outer fragment in order, then balance the final row within
// the remaining space. Overflow columns belong to the last fragment.
fn nested_block(es: Es&, b: i64) -> bool {
    if es.boxes[b].first != es.boxes[b].last && es.col_runs[lb_cr(es, es.boxes[b])].nested_flow > 0.0 {
        place_nested_siblings(es, b);
        return true;
    }
    let w, h = column_stream(es, b);
    if h <= 0.0 { return false; }
    let q = es.boxes[b];
    let row = es.col_runs[lb_cr(es, q)];
    let first = lb_sl(es, q);
    let count = lb_sl_n(es, q);
    let n, _width = columns_used(es, q.st, es.slices[first].w - hedge(es, b));
    let fill, _f = kept_of(es, q.st, "column-fill", "-webkit-column-fill", "column-fill", false);
    let balance = fill < 0 || !str_eq_ascii(es, fill, "auto");
    // The last outer fragment of a block-axis clip has no next
    // fragmentainer. Its remaining inner flow overflows in place.
    let clipped_end = !balance && q.out == 3 && q.parent >= 0 &&
        visible_axis(es, q.parent, X_OVERFLOW_X) && lb_sl_n(es, es.boxes[q.parent]) == count;
    let child = es.boxes[q.first];
    let keep = !may_cut(es, q.first);
    let x = if lb_sl_n(es, child) > 0 { child.x + es.slices[lb_sl(es, child)].x } else { child.x };
    let base = es.slices.len;
    var at = 0.0;
    var left = 1.0e18;
    var top = 1.0e18;
    var right = -1.0e18;
    var bottom = -1.0e18;
    for i in first..first + count {
        let piece = es.slices[i];
        es.slices[i].columns = 0;
        if at >= h || piece.h <= 0.0 { continue; }
        let last = i + 1 == first + count;
        // Even a fixed-height set can exhaust its content early.
        // Balance the last occupied row, leaving later rows empty.
        let size = if balance && !keep { min(piece.h, (h - at) / (n as f64)) } else { piece.h };
        let limit = if last { 2001 } else { n };
        for j in limit {
            if h - at < 0.0001 || es.slices.len - base >= 2001 { break; }
            let height = if last && clipped_end { h - at } else { min(h - at, size) };
            let advance = (j as f64) * row.pitch;
            let dx = x + piece.x + (if row.nested_flow > 0.0 { row.x + round(advance * 64.0) / 64.0 } else { advance });
            es.slices.push(Slice { x: dx, y: piece.y, w: w, h: height, off: at, all: h, before_clip: piece.before_clip });
            es.slices[i].columns += 1;
            left = min(left, dx);
            right = max(right, dx + w);
            top = min(top, piece.y);
            bottom = max(bottom, piece.y + height);
            at += height;
        }
    }
    // Keep the same work bound as cut_at and fall back to the
    // original flow if we cannot represent every continuation.
    if es.slices.len == base || at < h - 0.0001 {
        es.slices.resize(base);
        for i in first..first + count { es.slices[i].columns = -1; }
        return false;
    }
    for i in base..es.slices.len {
        es.slices[i].x -= left;
        es.slices[i].y -= top;
    }
    bx_set_sl(es, q.first, base);
    bx_set_sl_n(es, q.first, es.slices.len - base);
    es.boxes[q.first].x = left;
    es.boxes[q.first].y = top;
    es.boxes[q.first].w = right - left;
    es.boxes[q.first].h = bottom - top;
    if row.nested_flow > 0.0 {
        // Use the entire flow, including overflow, for item placement.
        // Then limit the flexbox's own decoration to its border box.
        var c = child.first;
        while c >= 0 {
            let item = es.boxes[c];
            if item.out == 0 {
                let xx, yy = nested_flex_item(es, q.first, c, item.x, item.y);
                es.boxes[c].x = xx; es.boxes[c].y = yy;
            }
            c = item.next;
        }
        for i in base..base + lb_sl_n(es, es.boxes[q.first]) {
            es.slices[i].h = min(es.slices[i].h, max(0.0, child.h - es.slices[i].off));
            es.slices[i].all = child.h;
        }
    }
    return true;
}
// The inner flow has already measured and placed its lines. The
// enclosing column breaks determine how many fit in each fragment.
// Fill complete fragments first and balance only the final group.
fn nested_lines(es: Es&, b: i64) {
    let q = es.boxes[b];
    let run = es.col_runs[lb_cr(es, q)];
    let first = lb_sl(es, q);
    let count = lb_sl_n(es, q);
    let cw = es.slices[first].w - hedge(es, b);
    let n, _width = columns_used(es, q.st, cw);
    let fill, _f = kept_of(es, q.st, "column-fill", "-webkit-column-fill", "column-fill", false);
    let balance = fill < 0 || !str_eq_ascii(es, fill, "auto");
    let clone = column_clone(es, q.st);
    let bottom = lb_pb(es, q) + lb_bb(es, q);
    let start = lb_ln(es, q);
    let end = start + lb_ln_n(es, q);
    let until = es.col_lines[end - 1].y1;
    let orphans = column_line_min(es, q.st, "orphans", end - start);
    let cm = es.cuts.len;
    let um = es.cut_units.len;
    let forced = es.cut_next;
    es.cut_next = false;
    cut_inside(es, b, 0.0, true);
    es.cut_next = forced;
    var at = start;
    var top = -1.0;
    var low = -1.0;
    var unit = um;
    var used: i64 = 0;
    // Repeated edges advance the outer fragments but do not increase
    // the specified content height available to the inner columns.
    var remaining = if clone && !s_auto(es, q.st, X_HEIGHT) {
        es.slices[first].all - (count as f64) * vedge(es, b)
    } else { -1.0 };
    for part in count {
        let i = first + part;
        if clone {
            es.slices[i].off = 0.0;
            es.slices[i].all = es.slices[i].h;
        }
        let piece = es.slices[i];
        es.slices[i].columns = 0;
        if at >= end { continue; }
        let leading_edge = if part == 0 || clone { run.y } else { 0.0 };
        let room = piece.h - leading_edge - (if part + 1 == count || clone { bottom } else { 0.0 });
        let limited = remaining > 0.0 && remaining <= room;
        let final_group = limited || part + 1 == count;
        let available_room = if limited { remaining } else { max(0.0, room) };
        remaining -= piece.h;
        if room <= 0.0 && !final_group { continue; }
        let from = es.col_lines[at].y0;
        while unit < es.cut_units.len && es.cut_units[unit].y1 <= from { unit += 1; }
        es.cuts.resize(cm);
        // An inner column shorter than a widow group must still
        // advance by a whole line. Splitting at a fractional line
        // would create extra, empty overflow columns.
        if limited && at + 1 < end && es.col_lines[at + 1].y1 - from > available_room {
            drop_units(es, um);
            unit = um;
            es.cut_next = false;
            for k in at..end {
                let line = es.col_lines[k];
                cut_unit(es, line.y0, line.y1, false);
                es.cut_units[es.cut_units.len - 1].whole = true;
                es.cut_units[es.cut_units.len - 1].monolith = true;
            }
            es.cut_next = forced;
        }
        var h = available_room;
        if balance && unit < es.cut_units.len {
            // Starting inside the first orphan or widow group would
            // split a line when the average height is fractional.
            let last = min(end, at + orphans) - 1;
            let minimum = max(es.cut_units[unit].y1, es.col_lines[last].y1) - from;
            let available = h;
            h = min(available, max(minimum, (until - from) / (n as f64)));
            for turn in 400 {
                if h >= available { break; }
                es.cuts.resize(cm);
                let short = cut_at(es, unit, from, until, h, cm + n + 1);
                if es.cuts.len <= cm + n { break; }
                h = min(available, h + short);
            }
        }
        // Keep overflow columns only in the final fragment.
        if es.cuts.len == cm || es.cuts.len > cm + n {
            es.cuts.resize(cm);
            let stop = if final_group { -1 } else { cm + n + 1 };
            let _short = cut_at(es, unit, from, until, h, stop);
        }
        let cols = if final_group { es.cuts.len - cm } else { min(n, es.cuts.len - cm) };
        es.slices[i].columns = cols as i32;
        for col in cols {
            let origin = es.cuts[cm + col].start;
            let more = cm + col + 1 < es.cuts.len;
            while at < end {
                let line = es.col_lines[at];
                if more && line.y0 >= es.cuts[cm + col + 1].at - 0.01 { break; }
                let dx = piece.x + ((col - line.column) as f64) * run.pitch;
                let offset = piece.y + leading_edge - origin;
                let dy = offset - line.placed_y;
                es.col_lines[at].placed_y = offset;
                es.col_lines[at].column = (used + col) as i32;
                es.col_lines[at].slice = part as i32;
                if line.baseline >= 0.0 {
                    let v = line.baseline + offset;
                    if top < 0.0 || v < top { top = v; }
                    low = max(low, v);
                }
                shift_column_line(es, line, dx, dy);
                at += 1;
            }
        }
        used += cols;
    }
    if top >= 0.0 { bx_set_b0(es, b, top); bx_set_b1(es, b, low); }
    es.cuts.resize(cm);
    drop_units(es, um);
}
// The same section subtree appears at several physical offsets. Share
// one list across its boxes, preserving node identity and relative offsets.
recursive fn mark_column_copies(es: Es&, b: i64, start: i64, count: i64) {
    let ext = bx_ext_at(es, b);
    es.b_ext[ext].copies = start as i32;
    es.b_ext[ext].copies_n = count as i32;
    var c = es.boxes[b].first;
    while c >= 0 {
        // An out-of-flow descendant follows its containing block
        // once that block is known during placement.
        if es.boxes[c].out < 3 { mark_column_copies(es, c, start, count); }
        c = es.boxes[c].next;
    }
}
fn column_sections(es: Es&, b: i64, first: i64, header: i64, footer: i64) {
    let q = es.boxes[b];
    let band = page_band(es, b, es.cut_h, true);
    for side in 2 {
        let g = if side == 0 { band.head } else { band.foot };
        if g < 0 { continue; }
        let base = es.slices.len;
        let origin = if side == 0 { header } else { footer };
        let original = es.slices[lb_sl(es, q) + origin - first];
        let group = es.boxes[g];
        for j in header..footer + 1 {
            let piece = es.slices[lb_sl(es, q) + j - first];
            let point = es.cuts[es.cut_m + j];
            var y = group.y;
            if side == 0 && j > header {
                if point.head <= 0.0 { continue; }
                y = piece.y;
            }
            if side == 1 && j < footer {
                if point.foot <= 0.0 { continue; }
                y = piece.y + piece.h - point.foot;
            }
            es.slices.push(Slice { x: piece.x - original.x, y: y - group.y, w: group.w, h: group.h, off: 0.0, all: group.h });
        }
        if es.slices.len - base > 1 { mark_column_copies(es, g, base, es.slices.len - base); }
    }
}
// Once the outer columns are chosen, place a contiguous stack of
// indivisible children independently of the next flex item. Validate
// the entire stack before moving anything. A continuation past the
// item border contributes a rectangle with zero height.
fn column_item_overflow(es: Es&, c: i64, fy: f64, first: i64, last: i64) -> i64 {
    let box = es.boxes[c];
    if box.first < 0 || box.ifc || clips_content(es, c) || !column_sized_item(es, c) { return last; }
    var child = box.first;
    var at = fy;
    var col = first;
    while child >= 0 {
        let q = es.boxes[child];
        if q.out != 0 || q.anon || !column_monolith(es, child) || es.styles[q.st].broken ||
            q.h > es.cut_h || abs_f(fy + q.y - at) > 0.01 { return last; }
        at += q.h;
        child = q.next;
    }
    child = box.first;
    at = fy;
    while child >= 0 {
        let q = es.boxes[child];
        if child != box.first && col + 1 < es.cut_n && at + q.h > es.cuts[es.cut_m + col].start + es.cut_h + 0.01 {
            col += 1;
            at = es.cuts[es.cut_m + col].start;
        }
        es.boxes[child].y = at - fy;
        at += q.h;
        child = q.next;
    }
    return max(last, col);
}
fn empty_positioning_block(es: const Es&, x: const LBox&) -> bool {
    if x.kind != BX_BLOCK || x.anon || x.first < 0 || s_kw(es, x.st, X_POSITION) != W_RELATIVE { return false; }
    var child = x.first;
    while child >= 0 {
        if es.boxes[child].out == 3 { return true; }
        child = es.boxes[child].next;
    }
    return false;
}
recursive fn cut_move(es: Es&, c: i64, ox: f64, oy: f64, nx: f64, ny: f64, positioned: bool = false, force_margin: bool = false, flow_start: f64 = -1.0, after_row: bool = false) {
    let x = es.boxes[c];
    if x.kind == BX_INLINE {
        var ch = x.first;
        while ch >= 0 { cut_move(es, ch, ox, oy, nx, ny); ch = es.boxes[ch].next; }
        return;
    }
    if x.kind == BX_TEXT || x.kind == BX_BR || x.inl && x.out == 0 { return; }
    if x.out >= 3 && !positioned {
        // The block inset or flex alignment chooses the column in
        // place_abs. Keep the inline static coordinate local until then.
        if x.parent >= 0 && flex_column_root(es, c, x.parent) >= 0 { return; }
        // An explicit block inset on a grandchild chooses the column.
        // Remove the static item's translation before applying it.
        if x.parent >= 0 {
            let item = es.boxes[x.parent];
            // An explicit block inset chooses the column even when the
            // inline position is static. Keep the inline coordinate local.
            if block_column_inset(es, c, x.parent) {
                bx_set_sux(es, c, lb_sux(es, x) + es.slices[lb_sl(es, item)].x);
                return;
            }
            let holder = positioned_holder(es, c);
            if holder >= 0 && holder != x.parent && block_column_inset(es, c, holder) {
                let first = if positioned_between(es, c, holder) >= 0 { 0 } else { column_of(es, holder) };
                bx_set_sux(es, c, ox + lb_sux(es, x) + column_x(es, first) - nx);
                return;
            }
            if item.parent >= 0 && item.kind == BX_BLOCK && es.boxes[item.parent].kind == BX_FLEX &&
                !item.vertical_stack && !column_monolith(es, x.parent) &&
                item.st >= 0 && !item.anon && s_kw(es, item.st, X_POSITION) != W_STATIC &&
                x.first < 0 && x.kind == BX_BLOCK && x.out == 3 && !column_monolith(es, c) &&
                (!s_auto(es, x.st, X_TOP) || !s_auto(es, x.st, X_BOTTOM)) { return; }
            if item.parent >= 0 && item.st >= 0 && !item.anon && s_kw(es, item.st, X_POSITION) == W_STATIC &&
                flex_column_root(es, c, item.parent) >= 0 {
                bx_set_sux(es, c, ox + lb_sux(es, x) - nx);
                return;
            }
        }
        let xsux = lb_sux(es, x);
        let xsuy = lb_suy(es, x);
        let anchor = oy + xsuy;
        var k = cut_column(es, anchor);
        // A static position after a definite-height flexbox follows
        // the border, even when an early internal break pushed its
        // children farther down the column sequence. An exact boundary
        // belongs to the end of the preceding column.
        if flow_start >= 0.0 && es.cut_h > 0.0 && anchor > flow_start {
            let at = cut_column(es, flow_start);
            var border = anchor - cut_origin(es, at, flow_start);
            var pos = at;
            while border > es.cut_h && pos + 1 < es.cut_n {
                border -= es.cut_h;
                pos += 1;
            }
            bx_set_sux(es, c, ox + xsux + column_x(es, pos) - nx);
            bx_set_suy(es, c, border + column_y(es, pos) - ny);
            return;
        }
        // A following in-flow box can move to the next column because
        // it does not fit. Its break does not move an earlier static
        // position that still has room in the previous column.
        if k > 0 && abs_f(anchor - es.cuts[es.cut_m + k].at) < 0.01 &&
            (after_row || anchor < es.cuts[es.cut_m + k - 1].start + column_tall(es, k - 1) - 0.01) { k -= 1; }
        let ext = bx_ext_at(es, c);
        es.b_ext[ext].col_static = k as i32;
        bx_set_sux(es, c, ox + xsux + column_x(es, k) - nx);
        bx_set_suy(es, c, oy + xsuy - cut_origin(es, k, oy + xsuy) + column_y(es, k) - ny);
        return;
    }
    let fx = ox + x.x;
    let fy = oy + x.y;
    let at_margin = force_margin || x.ext >= 0 && es.b_ext[x.ext].flex_margin_break;
    var k = cut_column(es, if at_margin { fy - min(lb_mt(es, x), 0.0) } else { fy });
    // An empty containing block, flex item or monolith fits at the
    // edge. Its overflow can start in a later column.
    if k > 0 && x.h == 0.0 && (column_monolith(es, c) ||
        empty_positioning_block(es, x) && !es.cuts[es.cut_m+k].forced ||
        x.first < 0 && x.parent >= 0 && es.boxes[x.parent].kind == BX_FLEX &&
        !flex_is_row(es, x.parent) && !es.cuts[es.cut_m+k].forced) &&
        abs_f(fy - es.cuts[es.cut_m + k - 1].start - column_tall(es, k - 1)) < 0.01 &&
        !says_column(es, x.st, "break-before", "-webkit-column-break-before", "break-before") {
        k -= 1;
    }
    let parent = x.parent;
    // Negative margins can paint above the cell's first fragment,
    // but cannot put its contents into an earlier column.
    if fy < oy && x.out == 0 && parent >= 0 {
        let row = es.boxes[parent].parent;
        if row >= 0 && es.boxes[row].kind == BX_ROW { k = max(k, cut_column(es, oy)); }
    }
    var moved = false;
    if k + 1 < es.cut_n && parent >= 0 && es.boxes[parent].kind == BX_FLEX &&
        !s_auto(es, es.boxes[parent].st, X_HEIGHT) && column_monolith(es, c) && x.h <= es.cut_h {
        let _width, height = unfragmented_size(es, es.boxes[parent]);
        if x.h <= height && fy + x.h > es.cuts[es.cut_m + k].start + column_tall(es, k) + 0.01 {
            k += 1;
            moved = true;
        }
    }
    if k + 1 < es.cut_n && parent >= 0 &&
        (x.y >= es.boxes[parent].h && column_fixed_item(es, parent) ||
            x.y > 0.0 && column_sized_item(es, parent)) &&
        column_monolith(es, c) && x.h <= es.cut_h && fy + x.h > es.cuts[es.cut_m + k].start + column_tall(es, k) + 0.01 {
        k += 1;
        moved = true;
    }
    if k + 1 < es.cut_n && column_independent_float(es, c) && x.h <= es.cut_h &&
        fy + x.h + lb_mb(es, x) > es.cuts[es.cut_m + k].start + column_tall(es, k) + 0.01 {
        k += 1;
        moved = true;
    }
    // The physical x may include a margin or a relative offset. Record
    // the actual column, including in RTL, before applying those offsets.
    if !positioned && k > 0 && x.kind == BX_BLOCK && !x.anon && (x.first >= 0 && holds_positioned(es, c) || es.has_anchor_names && anchor_named(es, x.st)) {
        let ext = bx_ext_at(es, c);
        es.b_ext[ext].col_first = k as i32;
    }
    var mx = fx + column_x(es, k);
    var my = column_y(es, k) + (if moved { 0.0 } else { fy - cut_origin(es, k, fy) });
    let cut = positioned || may_cut(es, c);
    var z = k;
    // Oversized blocks with break-inside:avoid may still need slices.
    // A size-contained box overflows as a unit even when it is taller
    // than a column. Keep its descendants in its own coordinates.
    if x.h > 0.0 && (cut || (x.kind == BX_BLOCK || x.kind == BX_FLEX || x.kind == BX_GRID) && !column_monolith(es, c)) {
        z = max(k, cut_column(es, fy + x.h - 1.0 / 64.0));
    }
    // A final collapsed track may still carry content into the next
    // column. Include its zero-height fragment in the grid's rectangles.
    if cut && x.kind == BX_GRID && es.ginfo[bx_grid(es, c)].row_pos >= 0 {
        let g = es.ginfo[bx_grid(es, c)];
        let last = g.row_pos + 3 * (g.nr - 1);
        if es.gsz[last + 1] > 0.0 && abs_f(es.gsz[last] - x.h) < 0.01 { z = max(z, cut_column(es, fy + x.h)); }
    }
    // Overflowing descendants create continuation fragments even
    // after their parent's border box has been exhausted.
    // An early row break can exhaust the flex border before its
    // continuous flow offset. Add only the slices with real children
    // past that border, using col_end below.
    if cut && x.kind == BX_FLEX && !s_auto(es, x.st, X_HEIGHT) && flex_is_row(es, c) && es.cut_h > 0.0 &&
            s_kw(es, x.st, X_FLEX_WRAP) != W_NOWRAP && !flex_wraps_back(es, x.st) {
        while z > k && x.h + my - column_y(es, k) <= ((z - k) as f64) * es.cut_h { z -= 1; }
    }
    let last = z;
    if cut && x.kind == BX_COL && z + 1 < es.cut_n {
        var table = parent;
        if table >= 0 && es.boxes[table].kind == BX_COL { table = es.boxes[table].parent; }
        if table >= 0 && es.boxes[table].kind == BX_TABLE {
            z = max(z, cut_column(es, fy + x.h + table_rowspacing(es, table)));
        }
    }
    if x.ext >= 0 && es.b_ext[x.ext].column_tail && (cut ||
        x.kind == BX_BLOCK && x.last >= 0 && es.boxes[x.last].out >= 3) {
        z = max(z, cut_column(es, fy + x.h));
    }
    if cut && x.ext >= 0 && es.b_ext[x.ext].col_end > 0.0 {
        z = max(z, cut_column(es, fy + es.b_ext[x.ext].col_end as f64));
    }
    if cut && parent >= 0 && es.boxes[parent].kind == BX_FLEX && k + 1 < es.cut_n {
        z = column_item_overflow(es, c, fy, k, z);
    }
    if z == k && es.cuts[es.cut_m + k].before_clip >= 0 {
        let ext = bx_ext_at(es, c);
        es.b_ext[ext].before_clip = es.cuts[es.cut_m + k].before_clip;
    }
    if z > k {
        // An outer single column can wrap at sheet boundaries without
        // moving any content. Keep the inner columns of an already split
        // text block in that case. The PDF page clip cuts each slice.
        if es.paginating && es.cut_per_page == 1 && x.kind == BX_BLOCK && x.ifc && !x.vertical_stack &&
            x.out == 0 && !moved && !positioned && parent >= 0 && in_columns(es, parent) &&
            lb_sl_n(es, x) > 1 && es.slices[lb_sl(es, x)].w < x.w &&
            fx == mx && fy == my && ox == nx && oy == ny {
            var unchanged = true;
            for j in k..z + 1 {
                let point = es.cuts[es.cut_m + j];
                if point.before_clip >= 0 || point.forced || point.trim != 0.0 || point.head != 0.0 || point.foot != 0.0 ||
                    point.at != point.start || column_y(es, j) != point.start { unchanged = false; break; }
            }
            if unchanged { return; }
        }
        var x0 = mx;
        var x1 = mx;
        var y0 = my;
        // Repeated borders make the pieces add up to more than the box.
        var grown = 0.0;
        let clone = !x.anon && !x.vertical_stack && !es.paginating && x.kind != BX_TABLE && column_clone(es, x.st);
        for j in k + 1..z + 1 {
            let a = fx + column_x(es, j);
            x0 = min(x0, a);
            x1 = max(x1, a);
            let before, _after = outer_clones(es, es.cuts[es.cut_m + j].at);
            y0 = min(y0, column_y(es, j) - max(0.0, es.cuts[es.cut_m + j].clone_head - before));
        }
        bx_set_sl(es, c, es.slices.len);
        bx_set_sl_n(es, c, z - k + 1);
        var deep = 0.0;
        let skip = if x.ext >= 0 { es.b_ext[x.ext].col_skip as f64 } else { 0.0 };
        var used = 0.0;
        var row = if x.kind == BX_GROUP { x.first } else { -1 };
        for j in k..z + 1 {
            var ya = column_y(es, j);
            var from = min(fy + x.h, es.cuts[es.cut_m + j].start);
            if j == k { ya = my; from = fy; }
            let point = es.cuts[es.cut_m + j];
            var tall = column_y(es, j) + column_tall(es, j) - point.head - point.foot - ya;
            // Boxes inside this one that are broken here repeat their
            // edges in its piece, and so does the box itself.
            var own_head = 0.0;
            var own_foot = 0.0;
            if j > k && point.clone_head > 0.0 {
                let before, _after = outer_clones(es, point.at);
                own_head = max(0.0, point.clone_head - before);
            }
            if j < z && point.clone_foot > 0.0 {
                let _before, after = outer_clones(es, es.cuts[es.cut_m + j + 1].at);
                own_foot = max(0.0, point.clone_foot - after);
            }
            if j > last { tall = 0.0; }
            else if j == last {
                let remaining = fy + x.h - from;
                let spacing = x.kind == BX_TABLE && remaining - tall <= table_rowspacing(es, c) + 0.01;
                tall = if clips_content(es, c) || spacing { min(tall, remaining) } else { remaining };
            }
            if x.kind == BX_FLEX && !clone && !s_auto(es, x.st, X_HEIGHT) && point.whole_end <= from {
                tall = min(tall, x.h + my - column_y(es, k) - ((j - k) as f64) * es.cut_h);
            }
            // A parent paints behind its overflowing child up to the
            // parent's own end. Discarded margins do not add height.
            if j < last && point.whole_end > from && !clips_content(es, c) {
                tall = max(tall, min(point.whole_end, fy + x.h) - from);
            }
            if x.kind == BX_TABLE || clips_content(es, c) {
                if j > k { ya -= point.head - point.clone_head; tall += point.head - point.clone_head; }
                if j < z { tall += point.foot - point.clone_foot; }
            }
            tall = max(tall, 0.0);
            let grown_before = grown;
            if j <= last && (own_head > 0.0 || own_foot > 0.0) {
                let more = own_head + (if j < last { own_foot } else { 0.0 });
                ya -= own_head;
                tall += more;
                grown += more;
            }
            if x.kind == BX_TABLE && j < z {
                let edge = es.cuts[es.cut_m + j + 1].at;
                let natural = edge - from + (if j > k { point.head } else { 0.0 });
                let caption_end = fy + lb_cap_t(es, x);
                let body_start = caption_end + lb_bt(es, x) + lb_pt(es, x) + table_rowspacing(es, c);
                if lb_cap_t(es, x) > 0.0 && edge >= caption_end - 0.01 && edge <= body_start + 0.01 {
                    // The preceding fragment accounts for the border even
                    // when the first row and its border paint together later.
                    tall = body_start - from;
                }
                else if point.head > 0.0 || es.cuts[es.cut_m + j + 1].head > 0.0 ||
                        edge == fy + x.h - lb_cap_b(es, x) - lb_bb(es, x) { tall = max(tall, natural); }
            }
            // A break between rows ends their group at the last row
            // edge. A break inside a cell fills the available space.
            if row >= 0 && j < last {
                let edge = es.cuts[es.cut_m + j + 1].at;
                while row >= 0 && fy + es.boxes[row].y < edge - 0.01 { row = es.boxes[row].next; }
                if row >= 0 && abs_f(fy + es.boxes[row].y - edge) < 0.01 {
                    tall = min(tall, max(0.0, edge - from));
                }
            }
            // Forced breaks can stretch a flex row beyond its measured
            // height. Stop at the last border-box slice, since later
            // slices can contain only overflowing descendants.
            let stretch = x.kind == BX_GRID && j < z || j < last && parent >= 0 && es.boxes[parent].kind == BX_FLEX;
            let extent = if stretch { max(x.h, from - fy + tall + lb_bb(es, x)) } else { x.h };
            if j > k && used < skip {
                // A monolithic float can occupy more than one column's
                // height in a single fragment. Use the actual advance.
                if j < last { tall = max(tall, min(skip - used, es.cuts[es.cut_m + j + 1].start - from)); }
                let excluded = min(tall, skip - used);
                ya += excluded;
                tall -= excluded;
                used += excluded;
                from += excluded;
            }
            es.slices.push(Slice { x: fx + column_x(es, j) - x0, y: ya - y0, w: x.w, h: tall, off: from - fy - used + grown_before, all: extent - skip, before_clip: point.before_clip, whole: clone && j <= last });
            deep = max(deep, ya + tall - y0);
        }
        if grown > 0.0 { for i in es.slices.len - (z - k + 1)..es.slices.len { es.slices[i].all += grown; } }
        mx = x0;
        my = y0;
        es.boxes[c].w = x.w + x1 - x0;
        es.boxes[c].h = deep;
    } else if cut && x.kind == BX_TABLE && lb_cap_b(es, x) == 0.0 && lb_pb(es, x) == 0.0 && lb_bb(es, x) == 0.0 {
        // cut_at discards trailing table spacing at the boundary.
        // Match that extent even when there is no second slice.
        let room = column_y(es, k) + column_tall(es, k) - my;
        if room >= 0.0 && x.h > room && x.h - room <= table_rowspacing(es, c) + 0.01 {
            es.boxes[c].h = room;
        }
    }
    if column_parallel(es, parent) { column_row_slices(es, c, fy, k); }
    es.boxes[c].x = mx - nx;
    es.boxes[c].y = my - ny;
    if z == k && lb_cr_n(es, x) == 1 && es.col_runs[lb_cr(es, x)].nested_flow > 0.0 {
        bx_set_sl(es, c, es.slices.len);
        bx_set_sl_n(es, c, 1);
        es.slices.push(Slice { x: 0.0, y: 0.0, w: x.w, h: x.h, off: 0.0, all: x.h });
        if nested_block(es, c) { return; }
    }
    if z > k && x.ifc && lb_cr_n(es, x) == 1 && lb_ln_n(es, x) > 0 && !x.vertical_stack {
        nested_lines(es, c);
    } else if cut || z > k {
        if z > k && lb_cr_n(es, x) == 1 && nested_block(es, c) { return; }
        let depth = es.clone_path.len;
        if cut && clones_edges(es, c) {
            es.clone_path.push(ColClone { unit: 0, up: -1, y0: fy, y1: fy + x.h,
                before: lb_pt(es, x) + lb_bt(es, x), after: lb_pb(es, x) + lb_bb(es, x) });
        }
        cut_shift(es, c, fx, fy, mx, my);
        es.clone_path.resize(depth);
    }
    if z > k && x.kind == BX_TABLE {
        let header = cut_column(es, fy + lb_cap_t(es, x) + lb_bt(es, x));
        let footer = cut_column(es, fy + x.h - lb_cap_b(es, x) - lb_bb(es, x) - 0.03);
        if k <= header && header < footer && footer <= z { column_sections(es, c, k, header, footer); }
    }
}
// Sizing and placement must use the same set of column fragments.
fn positioned_column_root(es: Es&, cb: i64) -> i64 {
    var b = es.boxes[cb].parent;
    while b >= 0 && bx_cr_n(es, b) == 0 { b = es.boxes[b].parent; }
    if b < 0 { return -1; }
    let p = es.boxes[b];
    // If the column set is itself fragmented, its run is in the
    // unfragmented coordinate space. Keep the enclosing slices.
    if p.vertical_stack || lb_cr_n(es, p) != 1 || lb_sl_n(es, p) > 1 { return -1; }
    // An absolute box placed in something around the column set isn't
    // broken into its columns, and neither is what is placed in that box
    // or in one that can't be broken.
    var at = cb;
    while at != b {
        if column_monolith(es, at) || es.boxes[at].parent == b && spans_columns(es, at) { return -1; }
        let apart = es.boxes[at].out >= 3;
        let holder = if apart { positioned_holder(es, at) } else { es.boxes[at].parent };
        while at != b && at != holder { at = es.boxes[at].parent; }
        if at == b && (apart || holder != b) { return -1; }
    }
    return b;
}

// How far down cb is moved from its place in the columns of root.
// Breaks are at the same content wherever that is painted.
fn moved_in_columns(es: const Es&, cb: i64, root: i64) -> f64 {
    var dy = 0.0;
    var b = cb;
    while b >= 0 && b != root {
        if es.boxes[b].ext >= 0 { dy += es.b_ext[es.boxes[b].ext].moved; }
        b = es.boxes[b].parent;
    }
    return dy;
}
// The box that c, absolute or fixed, is placed in.
fn holds_positioned(es: const Es&, b: i64) -> bool { return positioned(es, b) || holds_fixed(es, b); }
// The outermost column that c starts in, where that isn't the first.
fn column_of(es: const Es&, c: i64) -> i64 { return if es.boxes[c].ext >= 0 { es.b_ext[es.boxes[c].ext].col_first as i64 } else { 0 }; }
// An absolute box that c is in, and that isn't what c is placed in.
fn positioned_between(es: const Es&, c: i64, holder: i64) -> i64 {
    var b = es.boxes[c].parent;
    while b >= 0 && b != holder { if es.boxes[b].out >= 3 { return b; } b = es.boxes[b].parent; }
    return -1;
}
fn positioned_holder(es: const Es&, c: i64) -> i64 {
    let fixed = es.boxes[c].out == 4;
    var b = es.boxes[c].parent;
    while b >= 0 && !(!fixed && positioned(es, b) || holds_fixed(es, b)) { b = es.boxes[b].parent; }
    return b;
}
fn block_column_inset(es: Es&, c: i64, cb: i64) -> bool {
    let holder = es.boxes[cb];
    let x = es.boxes[c];
    return holder.kind == BX_BLOCK && !holder.anon && !holder.vertical_stack && lb_sl_n(es, holder) > 1 &&
        x.out >= 3 && positioned_holder(es, c) == cb &&
        s_auto(es, x.st, X_LEFT) && s_auto(es, x.st, X_RIGHT) &&
        (!s_auto(es, x.st, X_TOP) || !s_auto(es, x.st, X_BOTTOM)) && positioned_column_root(es, cb) >= 0;
}
// Resolve the origin separately from cutting the positioned subtree.
// Even an indivisible box can start in an earlier column. If it would
// start before the first column, leave the excess as negative overflow.
fn earlier_column(es: Es&, cb: i64, y: f64) -> f64, f64, i64 {
    let holder = es.boxes[cb];
    if holder.ext < 0 || es.b_ext[holder.ext].col_first == 0 { return 0.0, 0.0, 0; }
    let root = positioned_column_root(es, cb);
    if root < 0 { return 0.0, 0.0, 0; }
    let p = es.boxes[root];
    let run = es.col_runs[lb_cr(es, p)];
    let before = p.ay + run.y + moved_in_columns(es, cb, root) - y;
    if run.h <= 0.0 || before <= 0.0 { return 0.0, 0.0, 0; }
    let first = es.b_ext[holder.ext].col_first as i64;
    let steps = min(first as f64, ceil(before / run.h)) as! i64;
    let dx = column_offset(run.pitch, first - steps) - column_offset(run.pitch, first);
    return dx, (steps as f64) * run.h, steps;
}
// A positioned subtree has its own breaks. Its first column starts at
// the resolved position, and later columns get the full available height.
recursive fn positioned_columns(es: Es&, c: i64, cb: i64, y: f64, previous: i64) {
    let x = es.boxes[c];
    if x.kind != BX_BLOCK || column_monolith(es, c) || column_monolith(es, cb) { return; }
    let nested = lb_cr_n(es, x) > 0;
    if nested {
        // Only a continuous inner flow can be redistributed by nested_block.
        let _width, flow = column_stream(es, c);
        if flow <= 0.0 { return; }
    }
    let b = positioned_column_root(es, cb);
    if b < 0 { return; }
    let p = es.boxes[b];
    let run = es.col_runs[lb_cr(es, p)];
    var inset = y - p.ay - run.y - moved_in_columns(es, cb, b);
    var dx = 0.0;
    var dy = 0.0;
    let holder = es.boxes[cb];
    // An inset past the column boundary starts in a later column, even if
    // the containing block ended before and has no continuation itself.
    // A box of no height at the boundary stays at the end of its column.
    var skip = 0.0;
    if run.h > 0.0 && inset >= run.h && !visible_axis(es, cb, X_OVERFLOW_X) && (x.h > 0.0 || inset > run.h + 0.01) {
        skip = floor(inset / run.h);
        dx = skip * run.pitch;
        dy = -skip * run.h;
        inset += dy;
    }
    // Boxes that c positions can start in columns before its own.
    let from_static = s_auto(es, x.st, X_TOP) && s_auto(es, x.st, X_BOTTOM);
    let base = if !from_static { column_of(es, cb) } else if x.ext >= 0 { es.b_ext[x.ext].col_static as i64 } else { 0 };
    let column = base - previous + (skip as! i64);
    if column != 0 || x.ext >= 0 { let ext = bx_ext_at(es, c); es.b_ext[ext].col_first = column as i32; }
    // A negative inset into the first column adds to the room
    // available before its first break. cut_at accounts for this head.
    if run.h <= 0.0 || inset >= run.h { return; }
    // A block-axis clip ends fragmentation at the last column of
    // the holder. Overflow stays in that final piece, behind the clip.
    let clipped = visible_axis(es, cb, X_OVERFLOW_X);
    var covered = previous + max(1, lb_sl_n(es, holder));
    if clipped && x.parent == cb && x.ext >= 0 && holder.ext >= 0 &&
        s_auto(es, x.st, X_TOP) && s_auto(es, x.st, X_BOTTOM) {
        let start = es.b_ext[x.ext].col_static - es.b_ext[holder.ext].col_first;
        covered -= max(0, start);
    }
    if previous == 0 && clips_content(es, cb) && !visible_axis(es, cb, X_OVERFLOW_Y) && lb_sl_n(es, holder) == 0 &&
        y + x.h > holder.ay + holder.h && holder.ay + holder.h <= p.ay + run.y + run.h { return; }
    let um = es.cut_units.len;
    let cm = es.cuts.len;
    es.cut_next = false;
    if nested { cut_unit(es, 0.0, x.h, true); }
    else { cut_box(es, c, 0.0, true, true); }
    var end = x.h;
    for i in um..es.cut_units.len { end = max(end, es.cut_units[i].y1); }
    if end > run.h - inset && (!clipped || covered > 1) {
        let _short = cut_at(es, um, 0.0, end, run.h, if clipped { cm + covered } else { -1 }, inset);
        if clipped {
            for i in cm..min(cm + previous, es.cuts.len) { es.cuts[i].before_clip = cb as i32; }
        }
        if es.cuts.len > cm + 1 {
            es.cut_m = cm;
            es.cut_n = es.cuts.len - cm;
            es.cut_pitch = run.pitch;
            es.cut_top = -inset;
            es.cut_h = run.h;
            cut_move(es, c, 0.0, 0.0, 0.0, 0.0, true);
        }
    }
    es.boxes[c].x += dx;
    es.boxes[c].y += dy;
    es.cuts.resize(cm);
    drop_units(es, um);
}
// For one uninterrupted stack of indivisible lane items, give the
// balancer whole runs in place of synthetic grid rows. On success
// the units replace cut_box for this grid. Return its height floor.
fn balance_lane_stack(es: Es&, b: i64, n: i64) -> f64 {
    let q = es.boxes[b];
    if q.kind != BX_GRID || q.anon || q.first < 0 || q.next >= 0 || q.out != 0 ||
        lb_mt(es, q) != 0.0 || lb_mb(es, q) != 0.0 || vedge(es, b) != 0.0 ||
        !s_auto(es, q.st, X_HEIGHT) || !may_cut(es, b) || vertical_context(es, b) ||
        s_kw(es, q.st, X_DISPLAY) != W_GRID_LANES { return -1.0; }
    var end = 0.0;
    var c = q.first;
    while c >= 0 {
        let x = es.boxes[c];
        if x.anon || x.kind != BX_BLOCK || x.out != 0 || x.first >= 0 ||
            abs_f(x.y - end) > 0.01 || !column_avoid(es, x.st, "break-inside", "-webkit-column-break-inside") { return -1.0; }
        end = x.y + x.h;
        c = x.next;
    }
    if abs_f(q.h - end) > 0.01 { return -1.0; }
    var after = false;
    var avoid = false;
    var forced = 0;
    var start = 0.0;
    var longest = 0.0;
    c = q.first;
    while c >= 0 {
        let x = es.boxes[c];
        let split = after || says_column(es, x.st, "break-before", "-webkit-column-break-before", "break-before");
        if c != q.first && split {
            longest = max(longest, x.y - start);
            start = x.y;
            forced += 1;
            es.cut_next = true;
        }
        if c != q.first && !split && (avoid || column_avoid(es, x.st, "break-before", "-webkit-column-break-before")) {
            es.cut_units[es.cut_units.len - 1].y1 = q.y + x.y + x.h;
        } else { cut_unit(es, q.y + x.y, q.y + x.y + x.h, false); }
        after = says_column(es, x.st, "break-after", "-webkit-column-break-after", "break-after");
        avoid = column_avoid(es, x.st, "break-after", "-webkit-column-break-after");
        c = x.next;
    }
    if forced == 0 { return 0.0; }
    // A forced boundary consumes a column in the initial height
    // estimate. Each uninterrupted section must also fit.
    return max(max(longest, end - start), end / (max(1, n - forced) as f64));
}
struct FlexRun { height: f64, columns: f64 = 1.0 }
// Measure a definite-height flexbox whose wrapped columns contain
// uninterrupted, splittable blocks. Forced breaks in parallel lines
// share the height of the tallest run at each ordinal.
fn balance_flex_stacks(es: Es&, b: i64, n: i64) -> f64 {
    let q = es.boxes[b];
    if q.kind != BX_FLEX || q.anon || q.next >= 0 || q.out != 0 || q.y != 0.0 ||
        !column_stack_owner(es, b) || q.h <= 0.0 || s_auto(es, q.st, X_HEIGHT) ||
        es.styles[q.st].broken || lb_mb(es, q) != 0.0 || n > 2000 { return -1.0; }
    var end = 0.0;
    var breaks = false;
    for i in es.stack_base..es.flex_stacks.len {
        let c = es.flex_stacks[i].box;
        let item = es.boxes[c];
        if i == es.stack_base || es.flex_stacks[i - 1].line != es.flex_stacks[i].line { end = 0.0; }
        if item.kind != BX_BLOCK || item.anon || item.y != end || item.h <= 0.0 || !may_cut(es, c) ||
            vedge(es, c) != 0.0 || item.first != item.last || lb_mt(es, item) != 0.0 || lb_mb(es, item) != 0.0 { return -1.0; }
        if es.styles[item.st].broken {
            if item.y == 0.0 || !says_column(es, item.st, "break-before", "-webkit-column-break-before", "break-before") ||
                says_column(es, item.st, "break-after", "-webkit-column-break-after", "break-after") { return -1.0; }
            breaks = true;
        }
        if item.first >= 0 {
            let child = es.boxes[item.first];
            if child.anon || child.kind != BX_BLOCK || child.first >= 0 || child.out != 0 ||
                child.y != 0.0 || es.styles[child.st].broken || !may_cut(es, item.first) { return -1.0; }
        }
        end = item.y + item.h;
    }
    if !breaks { return -1.0; }
    // Give each run one column, even when forced breaks require
    // overflow columns. Divide the longest run once per spare column.
    var runs: FlexRun[>..] = [];
    runs.push(FlexRun { height: q.h });
    var group = 0;
    var start = 0.0;
    for i in es.stack_base..es.flex_stacks.len {
        let item = es.boxes[es.flex_stacks[i].box];
        if item.y == 0.0 { group = 0; start = 0.0; }
        if es.styles[item.st].broken {
            group += 1;
            start = item.y;
            if group == runs.len { runs.push(FlexRun { height: 0.0 }); }
        }
        let extent = if item.first < 0 { item.h } else { max(item.h, es.boxes[item.first].h) };
        runs[group].height = max(runs[group].height, item.y - start + extent);
    }
    var height = 0.0;
    for turn in max(1, n - runs.len + 1) {
        height = 0.0;
        var longest = 0;
        for i in runs.len {
            let h = runs[i].height / runs[i].columns;
            if h > height { height = h; longest = i; }
        }
        runs[longest].columns += 1.0;
    }
    // Align each forced boundary within its own line. Ink from a
    // short item can extend past its border without pushing its peer.
    var total = q.h;
    var shift = 0.0;
    for i in es.stack_base..es.flex_stacks.len {
        let c = es.flex_stacks[i].box;
        let item = es.boxes[c];
        if item.y == 0.0 { shift = 0.0; }
        if es.styles[item.st].broken {
            shift = ceil((shift + item.y) / height - 0.000001) * height - item.y;
        }
        es.boxes[c].y += shift;
        let extent = if item.first < 0 { item.h } else { max(item.h, es.boxes[item.first].h) };
        total = max(total, item.y + shift + extent);
        if extent > item.h {
            let ext = bx_ext_at(es, c);
            es.b_ext[ext].col_end = (extent - 0.03) as f32;
        }
    }
    let box_ext = bx_ext_at(es, b);
    es.b_ext[box_ext].col_end = (total - 0.03) as f32;
    cut_unit(es, 0.0, total, true);
    return height;
}
// A positioned descendant does not move its siblings, but it can
// increase the height needed to fit the content in the requested columns.
fn balance_positioned(es: Es&, c: i64) {
    let q = es.boxes[c];
    if q.kind != BX_BLOCK || q.anon || q.first < 0 || q.out != 0 ||
        s_kw(es, q.st, X_POSITION) != W_RELATIVE || clips_content(es, c) { return; }
    var child = q.first;
    while child >= 0 {
        let x = es.boxes[child];
        if x.kind == BX_BLOCK && x.out == 3 && !x.anon &&
            s_auto(es, x.st, X_TOP) && s_auto(es, x.st, X_BOTTOM) {
            var h = height_prop(es, child, X_HEIGHT, q.h);
            let whole = column_monolith(es, child);
            var keep = whole;
            // An auto-sized box enclosing an indivisible block needs
            // room for the block before it can fragment.
            if h < 0.0 && !whole && x.first >= 0 && x.first == x.last {
                let item = es.boxes[x.first];
                if item.kind == BX_BLOCK && !item.anon && item.out == 0 &&
                    column_avoid(es, item.st, "break-inside", "-webkit-column-break-inside") {
                    h = height_prop(es, x.first, X_HEIGHT, -1.0);
                    if h >= 0.0 { h = clamp_h(es, x.first, h, -1.0) + vedge(es, child); }
                    keep = true;
                }
            }
            if h >= 0.0 { h = clamp_h(es, child, h, q.h); }
            let start = lb_suy(es, x);
            if h > 0.0 && (keep || start + h > q.h) {
                es.cut_units.push(ColUnit { y0: q.y + start, y1: q.y + start + h,
                    forced: false, soft: true, independent: keep, monolith: whole });
            }
        }
        child = x.next;
    }
}
// Each forced break consumes one available column. When none
// remain for a soft break, allow room for the flexbox's definite
// height and every uninterrupted run of content. Count the gap
// before a forced break from the previous row's end.
fn balance_flex_min(es: const Es&, mark: i64, n: i64, x: const LBox&) -> f64 {
    var forced = 0;
    var start = x.y;
    var end = start;
    var longest = 0.0;
    for i in mark..es.cut_units.len {
        let u = es.cut_units[i];
        if u.forced && end > start {
            longest = max(longest, end - start);
            start = end;
            forced += 1;
        }
        end = max(end, u.y1);
    }
    if forced > 0 && forced >= n - 1 { return max(x.h, max(longest, end - start)); }
    return 0.0;
}
// How far y is into the row of columns it is in, and how far it is from there
// to the next.
fn row_part(y: f64, stride: f64) -> f64 { return if stride <= 0.0 { 0.0 } else { max(0.0, y - floor(y / stride + 0.0001) * stride) }; }
fn room_after(y: f64, stride: f64) -> f64 { return stride - row_part(y, stride); }
// Where contents can go on from y, with rows h high.
fn column_row(y: f64, h: f64, stride: f64) -> f64 {
    let into = row_part(y, stride);
    return if into > 0.01 && into >= h - 0.01 { y + stride - into } else { y };
}
// Lays out b's contents in columns, in a box cw wide and ch high inside, less
// than 0 if that's not known. Returns their height.
recursive fn lay_columns(es: Es&, b: i64, cw: f64, own_height: f64, cbh: f64) -> f64 {
    let st = es.boxes[b].st;
    count_columns(es, b, 0);
    let row_said, wrap_said = column_rows(es, st);
    let ch = if row_said >= 0.0 { row_said } else { own_height };
    // The columns go in rows this high, a gap apart.
    let wrap = wrap_said && ch >= 0.0;
    let row_gap = if !wrap { 0.0 } else if s_auto(es, st, X_ROW_GAP) { s_fs(es, st) } else { s_len(es, st, X_ROW_GAP, max(own_height, 0.0)) };
    let stride = ch + row_gap;
    let n, w = columns_used(es, st, cw);
    let gap = columns_gap(es, st, cw);
    let rtl = is_rtl(es, b);
    let fill, _f = kept_of(es, st, "column-fill", "-webkit-column-fill", "column-fill", false);
    let full = fill >= 0 && str_eq_ascii(es, fill, "auto");
    // A maximum caps each column without giving percentage descendants
    // a definite containing block height.
    var limit_h = ch;
    // Nested sets still need their continuous flow for the outer
    // fragmentation pass to place and clip the overflow.
    if ch < 0.0 && es.col_deep == 0 && height_prop(es, b, X_MAX_HEIGHT, cbh) >= 0.0 {
        limit_h = clamp_h(es, b, 1.0e18, cbh) - vedge(es, b);
    }
    // Retain the leading grid or flex container's line assignments
    // and scope their column breaks to this layout pass.
    let saved_base = es.stack_base;
    es.stack_base = es.flex_stacks.len;
    let saved_cuts = es.cuts.len;
    let old_h = es.lane_h;
    let old_root = es.lane_root;
    let old_cap = es.grid_cap;
    es.grid_cap = ch;
    es.lane_h = if full { ch } else { -1.0 };
    // Absolutely positioned children consume no column space.
    es.lane_root = es.boxes[b].first;
    while es.lane_root >= 0 && es.boxes[es.lane_root].out >= 3 {
        es.lane_root = es.boxes[es.lane_root].next;
    }
    // Keep column pitch unrounded. Items use a whole number of
    // layout units, but each offset is rounded from the full pitch.
    let nested = full && ch < 0.0 && old_h > 0.0 && es.col_deep > 0 &&
        es.lane_root >= 0 &&
        es.boxes[b].parent >= 0 && in_columns(es, es.boxes[b].parent);
    let measure = floor(w * 64.0 + 0.0001) / 64.0;
    es.col_deep += 1;
    var tall = 0.0;
    if es.boxes[b].ifc { tall = lay_inline(es, b, w, ch); } else { tall = lay_blocks(es, b, measure, ch, false); }
    es.col_deep -= 1;
    es.grid_cap = old_cap;
    es.lane_h = ch;
    if es.boxes[b].ifc {} else { bx_set_ln_n(es, b, 0); }
    for i in es.fl_mark..es.floats.len { tall = max(tall, es.floats[i].y1); }
    es.floats.resize(es.fl_mark);
    let pitch = if rtl { 0.0 - w - gap } else { w + gap };
    let edge = if rtl { cw - measure } else { 0.0 };
    let py = bx_bt(es, b) + bx_pt(es, b);
    let px = inline_origin(es, b);
    if nested && (nested_flex_flow(es, b) || nested_siblings(es, b)) {
        bx_set_cr(es, b, es.col_runs.len);
        bx_set_cr_n(es, b, 1);
        es.col_runs.push(ColRun { x: px + (if rtl { cw - measure } else { 0.0 }), y: py, w: measure, pitch: pitch, n: n, h: old_h, final_row: true, nested_flow: tall });
        es.cuts.resize(saved_cuts);
        es.flex_stacks.resize(es.stack_base);
        es.stack_base = saved_base;
        es.lane_h = old_h;
        es.lane_root = old_root;
        return tall / (n as f64);
    }
    // If even a fresh outer column cannot fit an avoid-break block,
    // the inner row may use all its columns to split that block.
    if ch > 0.0 && tall > ch && !es.boxes[b].ifc && es.boxes[b].first >= 0 && es.boxes[b].first == es.boxes[b].last {
        let inner = es.boxes[b].first;
        let q = es.boxes[inner];
        if lb_cr_n(es, q) == 1 && q.h > ch && q.out == 0 && q.y == py && q.h == tall &&
            s_auto(es, q.st, X_HEIGHT) && s_auto(es, q.st, X_MIN_HEIGHT) {
            let _w, flow = column_stream(es, inner);
            if flow > ch {
                let lanes, _width = columns_used(es, q.st, q.w - hedge(es, inner));
                let required = flow / (lanes as f64);
                if required > ch && required < tall {
                    tall = required;
                    es.boxes[inner].h = tall;
                }
            }
        }
    }
    if full && ch > 0.0 && !es.boxes[b].ifc { tall += reserve_column_edges(es, b, py, ch); }
    bx_set_cr(es, b, es.col_runs.len);
    bx_set_cr_n(es, b, 0);
    var first_line = -1.0;
    var last_line = -1.0;
    var y = 0.0;       // how far down the columns are
    var s0 = py;       // what is laid out so far of the contents in one
    // With no column height limit, sequential fill has no soft
    // break pressure. Forced breaks still need a common row height.
    var unbounded = full && ch < 0.0 && es.col_deep == 0 &&
        !es.paginating && s_auto(es, st, X_MAX_HEIGHT);
    if unbounded {
        let limit, _kind = kept_of(es, st, "column-height", "column-height", "column-height", false);
        if limit >= 0 && !str_eq_ascii(es, limit, "auto") { unbounded = false; }
    }
    var extra = 0.0;
    var c = es.boxes[b].first;
    loop {
        // up to what goes across all of them
        let um = es.cut_units.len;
        es.cut_next = false;
        es.clone_extra = 0.0;
        es.clone_edge = 0.0;
        es.clone_foot = 0.0;
        let from = c;
        var prev: i64 = -1; // the last box before that
        if from == es.boxes[b].first && es.boxes[b].ifc { cut_inside(es, b, 0.0, full && ch >= 0.0); while c >= 0 { c = es.boxes[c].next; } }
        let minimum = if !full && limit_h < 0.0 && c >= 0 && c == es.boxes[b].first &&
            !spans_columns(es, c) {
            if es.boxes[c].kind == BX_FLEX { balance_flex_stacks(es, c, n) } else { balance_lane_stack(es, c, n) }
        } else { -1.0 };
        var balance_min = 0.0;
        while c >= 0 && !spans_columns(es, c) {
            if minimum < 0.0 {
                let mark = es.cut_units.len;
                if extra > 0.0 { es.boxes[c].y += extra; }
                cut_box(es, c, 0.0, full && ch >= 0.0);
                let x = es.boxes[c];
                // A final auto-sized item in a column flexbox can
                // continue through the rest of its in-flow content.
                // The following sibling starts below the continuation.
                if unbounded && x.kind == BX_FLEX && x.out == 0 && !flex_is_row(es, c) &&
                        !x.anon && s_auto(es, x.st, X_HEIGHT) && x.last >= 0 {
                    let item = es.boxes[x.last];
                    if !item.anon && item.out == 0 && s_auto(es, item.st, X_HEIGHT) &&
                            s_auto(es, item.st, X_FLEX_BASIS) && !s_auto(es, item.st, X_MAX_HEIGHT) &&
                            !clips_content(es, x.last) && es.cut_units.len > mark {
                        let depth = es.cut_units[es.cut_units.len - 1].y1 - x.y;
                        let growth = max(0.0, clamp_h(es, c, depth, -1.0) - x.h);
                        es.boxes[x.last].h += growth;
                        es.boxes[c].h += growth;
                        extra += growth;
                        tall += growth;
                    }
                }
                if ch < 0.0 && x.kind == BX_FLEX && !s_auto(es, x.st, X_HEIGHT) {
                    balance_min = max(balance_min, balance_flex_min(es, mark, n, x));
                }
            }
            if es.boxes[c].out == 0 { prev = c; }
            c = es.boxes[c].next;
        }
        // Keep these constraints together so a trial only needs to
        // revisit positioned boxes after the in-flow content fits.
        let positioned_start = es.cut_units.len;
        if !full && limit_h < 0.0 && minimum < 0.0 {
            var item = from;
            while item != c {
                balance_positioned(es, item);
                item = es.boxes[item].next;
            }
        }
        let positioned_end = es.cut_units.len;
        // Include visible in-flow overflow even without a following
        // spanner. Clipped content was bounded at its clipping ancestor.
        var forced_break = false;
        var s1 = if c >= 0 { s0 } else { py + tall };
        // Spanners separate column rows. Only the outer rows touch
        // the multicol's trimmed edges. Descendant clone requests
        // still repeat independently in every fragment.
        for i in um..es.cut_units.len {
            if from != es.boxes[b].first && es.cut_units[i].column_top { es.cut_units[i].trim_start = 0.0; }
            if c >= 0 && es.cut_units[i].column_bottom { es.cut_units[i].trim_end = 0.0; }
            s1 = max(s1, es.cut_units[i].y1);
            if es.cut_units[i].forced { forced_break = true; }
        }
        if c >= 0 {
            // margins don't join across it
            if prev >= 0 { s1 = max(s1, es.boxes[prev].y + es.boxes[prev].h + bx_mbo(es, prev)); }
        }
        var h = 0.0;
        if s1 > s0 + 0.01 {
            var room = if limit_h >= 0.0 { max(0.0, limit_h - y) } else { -1.0 };
            if wrap {
                y = column_row(y, ch, stride);
                room = max(0.0, ch - row_part(y, stride));
            }
            join_column_runs(es, um, room);
            let cm = es.cuts.len;
            // In rows, only the last can end up less than full.
            var last_m = cm;
            var last_s = s0;
            let first = max(1.0, room);
            let room0 = room;
            if wrap {
                let _s = cut_at(es, um, s0, s1, max(1.0, ch), -1, 0.0, n, first);
                last_m = cm + (es.cuts.len - cm - 1) / n * n;
                last_s = es.cuts[last_m].start;
                h = if last_m == cm { first } else { max(1.0, ch) };
                room = h;
            }
            let balance = !wrap || (!full || c >= 0) && !(last_m > cm && es.cuts[last_m].head > 0.0);
            if !balance {} else if minimum > 0.0 && from >= 0 && es.boxes[from].kind == BX_FLEX {
                // Already balanced. The flow includes space consumed
                // by forced breaks and can exceed n times the height.
                h = minimum;
                let _s = cut_at(es, um, s0, s1, h);
            } else if !wrap && (room == 0.0 || (full && c < 0 && (room > 0.0 || unbounded && !forced_break))) {
                // CSS Break §4: once a spanner exhausts the available height,
                // balanced and sequential columns both need 1px to make progress.
                h = if room == 0.0 { 1.0 } else if ch >= 0.0 { room }
                    else if room > 0.0 { min(room, s1 - s0) } else { s1 - s0 };
                let _s = cut_at(es, um, s0, s1, h);
            }
            else {
                h = max(balance_min, max(minimum, ceil((s1 - last_s) * 64.0 / (n as f64)) / 64.0));
                // Negative margins can put part of a float above this
                // row. Only the part below its start needs room.
                for i in um..es.cut_units.len {
                    let u = es.cut_units[i];
                    // Even overflowing content needs a tall enough
                    // column when it moves independently of its item.
                    if (!u.soft || u.independent) && u.y1 > last_s {
                        // The first in-flow box cannot move to another
                        // column just to discard its leading margin.
                        let first = last_m == cm && i == um && from >= 0 && es.boxes[from].out == 0 &&
                            u.y0 == es.boxes[from].y && u.y0 > s0 && !u.forced;
                        h = max(h, u.y1 - (if first { s0 } else { max(last_s, u.y0) }));
                    }
                }
                for turn in 400 {
                    es.cuts.resize(last_m);
                    var short = cut_at(es, um, last_s, s1, h);
                    if es.cuts.len - last_m <= n {
                        // A size-contained positioned child must fit at its static
                        // position. It cannot push the containing block ahead.
                        var overflow = false;
                        for i in positioned_start..positioned_end {
                            let u = es.cut_units[i];
                            if !u.monolith { continue; }
                            var start = last_s;
                            for j in last_m..es.cuts.len {
                                if es.cuts[j].at <= u.y0 + 0.01 { start = es.cuts[j].start; }
                            }
                            if u.y1 > start + h + 0.01 {
                                overflow = true;
                                short = min(short, u.y1 - start - h);
                            }
                        }
                        if !overflow { break; }
                    }
                    if es.cut_clones.len > 0 && es.cuts.len > last_m + n {
                        // Each column gains the same share of what is left.
                        short = min(short, max(1.0 / 64.0, (s1 - es.cuts[last_m + n].start) / (n as f64)));
                    }
                    if short > 1.0e17 { break; }
                    if room >= 0.0 && h + short > room { break; }
                    h += short;
                }
                if room >= 0.0 && h > room { h = room; es.cuts.resize(last_m); let _s = cut_at(es, um, last_s, s1, h); }
            }
            es.cut_per_page = 0;
            if wrap {
                es.cut_per_page = n;
                es.cut_first = first;
                es.cut_last = h;
                es.cut_lead = room_after(y, stride);
                es.cut_stride = stride;
                h = max(1.0, ch);
            }
            if es.paginating && ch < 0.0 && h > es.vh && es.vh > 0.0 {
                // Even an avoid-break box must split if taller than a page.
                h = es.vh;
                es.cuts.resize(cm);
                let _s = cut_at(es, um, s0, s1, h);
                es.cut_per_page = n;
            }
            es.cut_m = cm;
            es.cut_n = es.cuts.len - cm;
            count_columns(es, b, es.cut_n);
            es.cut_pitch = pitch;
            es.cut_top = py + y;
            es.cut_h = h;
            if wrap {
                for r in (es.cut_n - 1) / n + 1 {
                    let k = r * n;
                    es.col_runs.push(ColRun { x: px + edge, y: column_y(es, k) - es.cuts[cm + k].head, w: w, pitch: pitch, n: min(n, es.cut_n - k), h: if c < 0 && k + n >= es.cut_n { if r == 0 { first } else { ch } } else { column_tall(es, k) }, final_row: false, gap: if r > 0 || y > 0.0 && row_part(y, stride) == 0.0 { row_gap } else { -1.0 } });
                    bx_set_cr_n(es, b, bx_cr_n(es, b) + 1);
                }
            } else {
                es.col_runs.push(ColRun { x: px + edge, y: py + y, w: w, pitch: pitch, n: es.cut_n, h: h, final_row: c < 0 });
                bx_set_cr_n(es, b, bx_cr_n(es, b) + (1));
            }
            if from == es.boxes[b].first && es.boxes[b].ifc { cut_shift(es, b, edge, 0.0, 0.0, 0.0); }
            else {
                var k = from;
                // Collect in flow order within each column. Overflowing
                // text and negative margins can put a later baseline
                // above the column's first line.
                let single_run = from == es.boxes[b].first && c < 0;
                var previous: i64 = -1;
                var bottom = -1.0;
                var flex_start = -1.0;
                var flex_end = -1.0;
                var auto_row = false;
                while k >= 0 && k != c {
                    let before = es.boxes[k].y;
                    let x = es.boxes[k];
                    if !full && es.cut_n == 1 && x.out == 0 && before + x.h > s0 + h &&
                            before + x.h <= s0 + h + column_last_margin(es, x) + 0.01 {
                        es.boxes[k].h = max(0.0, s0 + h - before);
                    }
                    if x.out == 0 {
                        flex_start = if x.kind == BX_FLEX && !s_auto(es, x.st, X_HEIGHT) { before } else { -1.0 };
                        flex_end = before + x.h;
                        auto_row = x.kind == BX_FLEX && flex_start < 0.0 && flex_is_row(es, k);
                    }
                    let anchor = if x.out >= 3 && lb_suy(es, x) == flex_end { flex_start } else { -1.0 };
                    cut_move(es, k, edge, 0.0, 0.0, 0.0, false, false, anchor, auto_row && x.out >= 3 && lb_suy(es, x) == flex_end);
                    let item = es.boxes[k];
                    if single_run && item.out == 0 && lb_b0(es, item) >= 0.0 {
                        let col = cut_column(es, before);
                        if col != previous {
                            let at = item.y + lb_b0(es, item);
                            if first_line < 0.0 || at < first_line { first_line = at; }
                            last_line = max(last_line, bottom);
                            previous = col;
                        }
                        bottom = item.y + lb_b1(es, item);
                    }
                    k = item.next;
                }
                last_line = max(last_line, bottom);
            }
            if wrap {
                let last = (es.cut_n - 1) / n;
                y = column_y(es, last * n) - es.cuts[cm + last * n].head - py + (if c >= 0 { min(es.cut_last, max(ch, 0.0)) } else if last == 0 { room0 } else { ch });
                es.cut_per_page = 0;
                es.cut_stride = -1.0;
            } else if es.cut_per_page > 0 {
                let last = (es.cut_n - 1) / n;
                var depth = 0.0;
                for j in last * n..es.cut_n {
                    let until = if j + 1 == es.cut_n { s1 } else { es.cuts[cm + j + 1].at };
                    depth = max(depth, min(h, until - es.cuts[cm + j].start));
                }
                y += (last as f64) * h + depth;
                es.cut_per_page = 0;
            } else { y += h; }
            es.cuts.resize(cm);
        }
        else if full && ch > 0.0 && from >= 0 && from == es.boxes[b].first && c < 0 {
            // Even an empty in-flow row can contain a positioned subtree.
            es.col_runs.push(ColRun { x: px + edge, y: py, w: w, pitch: pitch, n: 1, h: ch, final_row: true });
            bx_set_cr_n(es, b, 1);
        }
        else if from >= 0 && from != c && (c >= 0 || from != es.boxes[b].first) {
            // An empty row has no cuts. Place its zero-height boxes
            // in the first column at the current block offset.
            var empty = from;
            while empty >= 0 && empty != c {
                es.boxes[empty].x += edge;
                es.boxes[empty].y += py + y - s0;
                empty = es.boxes[empty].next;
            }
        }
        drop_units(es, um);
        if c < 0 { break; }
        // and that itself
        box_edges(es, c, cw);
        y += bx_mt(es, c);
        let bw = block_width(es, c, cw);
        lay(es, c, bw, -1.0, ch);
        // What doesn't fit under the columns of a row starts the next.
        if wrap && (row_part(y, stride) > 0.01 && row_part(y, stride) + es.boxes[c].h > ch + 0.01 || row_part(y, stride) > ch + 0.01) {
            y = (floor(y / stride + 0.0001) + 1.0) * stride;
        }
        es.boxes[c].x = px + bx_ml(es, c) + (if rtl { cw - bw - bx_ml(es, c) - bx_mr(es, c) } else { 0.0 });
        es.boxes[c].y = py + y;
        y += es.boxes[c].h + bx_mb(es, c);
        c = es.boxes[c].next;
        var k = c;
        while k >= 0 && es.boxes[k].out != 0 { k = es.boxes[k].next; }
        if k < 0 { break; }
        s0 = es.boxes[k].y - collapsed_top(es, k, w);
    }
    if !es.boxes[b].ifc {
        if first_line >= 0.0 {
            bx_set_b0(es, b, first_line);
            bx_set_b1(es, b, last_line);
        } else { column_baselines(es, b); }
    }
    es.cuts.resize(saved_cuts);
    es.flex_stacks.resize(es.stack_base);
    es.stack_base = saved_base;
    es.lane_h = old_h;
    es.lane_root = old_root;
    return y;
}
