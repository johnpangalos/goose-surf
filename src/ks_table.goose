// Tables: their columns and rows, and the borders their cells share.
import ks_layout;
import ks_grid;

fn table_collapsed(es: const Es&, b: i64) -> bool { return s_kw(es, es.boxes[b].st, X_BORDER_COLLAPSE) == W_COLLAPSE; }
fn table_spacing(es: const Es&, b: i64) -> f64 { if table_collapsed(es, b) { return 0.0; } return s_px(es, es.boxes[b].st, X_BORDER_SPACING); }
fn table_rowspacing(es: const Es&, b: i64) -> f64 { if table_collapsed(es, b) { return 0.0; } return s_px(es, es.boxes[b].st, X_BORDER_SPACING_Y); }
// What a table has in it: es.tinfo's entry for b.
// How the table's axes lie on the page: as they are, or with rows that
// go left (1), go right (2), or go right with their cells upwards (3).
fn table_turn(es: const Es&) -> i64 {
    if es.axis_box < 0 { return 0; }
    if !es.axis_lr { return 1; }
    return if es.axis_sideways { 3 } else { 2 };
}
fn table_info(es: Es&, b: i64) -> i64 {
    let had = bx_tbl(es, b);
    if had >= 0 {
        // The borders cells share follow the sides of the present axes.
        if es.tinfo[had].turn != table_turn(es) {
            es.tinfo[had].turn = table_turn(es);
            if table_collapsed(es, b) { table_edges(es, b, had); }
        }
        return had;
    }
    let id = es.tinfo.len;
    bx_set_tbl(es, b, id);
    var t = TInfo { cells: es.tcells.len, rows: es.trows.len };
    for pass in 3 {
        var c = es.boxes[b].first;
        while c >= 0 {
            let x = es.boxes[c];
            var grp: i64 = 1;
            if x.kind == BX_GROUP && !x.anon { let d = s_kw(es, x.st, X_DISPLAY); if d == W_TABLE_HEADER_GROUP { grp = 0; } else if d == W_TABLE_FOOTER_GROUP { grp = 2; } }
            if grp == pass && x.out < 3 {
                if x.kind == BX_ROW { es.trows.push(c); }
                else if x.kind == BX_GROUP {
                    var r = x.first;
                    while r >= 0 { if es.boxes[r].kind == BX_ROW { es.trows.push(r); } r = es.boxes[r].next; }
                }
            }
            c = x.next;
        }
    }
    t.nr = es.trows.len - t.rows;
    // Later rows only collide with cells spanning into them. Keep those
    // in gi and drop each one as soon as the walk passes its last row.
    let gm = es.gi.len;
    var last: i64 = 0;
    for r in t.nr {
        let row = es.trows[t.rows + r];
        // a cell goes no further down than its group
        if r >= last {
            last = r + 1;
            while last < t.nr && es.boxes[es.trows[t.rows + last]].parent == es.boxes[row].parent { last += 1; }
        }
        var kept = gm;
        for i in gm..es.gi.len {
            let g = es.gi[i];
            if g.r + g.rs > r { es.gi[kept] = g; kept += 1; }
        }
        es.gi.resize(kept);
        var at: i64 = 0;
        var c = es.boxes[row].first;
        while c >= 0 {
            let x = es.boxes[c];
            if x.out < 3 {
                let cs = lb_cspan(es, x);
                var rs = last - r;
                if lb_rspan(es, x) > 0 { rs = min(lb_rspan(es, x), rs); }
                while !grid_free(es, gm, at, r, cs, rs) { at += 1; }
                let g = GItem { box: c, c: at, r: r, cs: cs, rs: rs };
                es.tcells.push(g);
                if rs > 1 { es.gi.push(g); }
                at += cs;
                t.nc = max(t.nc, at);
            }
            c = x.next;
        }
    }
    es.gi.resize(gm);
    t.cells_n = es.tcells.len - t.cells;
    // the columns there are elements for
    t.cols = es.tcols.len;
    var n: i64 = 0;
    var c = es.boxes[b].first;
    while c >= 0 {
        let x = es.boxes[c];
        if x.kind == BX_COL {
            var any = false;
            var k = x.first;
            while k >= 0 { any = true; for i in bx_cspan(es, k) { es.tcols.push(k); es.tcols.push(c); n += 1; } k = es.boxes[k].next; }
            if !any {
                let d = s_kw(es, x.st, X_DISPLAY);
                for i in lb_cspan(es, x) { if d == W_TABLE_COLUMN { es.tcols.push(c); es.tcols.push(-1); } else { es.tcols.push(-1); es.tcols.push(c); } n += 1; }
            }
        }
        c = x.next;
    }
    if s_kw(es, es.boxes[b].st, X_TABLE_LAYOUT) != W_FIXED {
        // Columns at the end that no cell starts in are not there.
        var most = n;
        for i in t.cells..t.cells + t.cells_n { most = max(most, es.tcells[i].c + 1); }
        if most < t.nc {
            t.nc = most;
            for i in t.cells..t.cells + t.cells_n { es.tcells[i].cs = min(es.tcells[i].cs, most - es.tcells[i].c); }
        }
    }
    t.nc = max(t.nc, n);
    for i in n..t.nc { es.tcols.push(-1); es.tcols.push(-1); }
    t.turn = table_turn(es);
    es.tinfo.push(t);
    if table_collapsed(es, b) { table_edges(es, b, id); }
    return id;
}

// ------------------------------------------------------------ shared borders
fn edge_rank(es: const Es&, k: i64) -> i64 {
    if k == W_DOUBLE { return 8; }
    if k == W_SOLID { return 7; }
    if k == W_DASHED { return 6; }
    if k == W_DOTTED { return 5; }
    if k == W_OUTSET { return 3; }
    if k == W_INSET { return 1; }
    if str_eq_ascii(es, k, "ridge") { return 4; }
    return 2;
}
// What style st has on a side vies for the border at `at`.
fn edge_put(es: Es&, at: i64, st: i64, side: i64) {
    let e = es.tedge[at];
    if e.shut || e.kind == W_HIDDEN { return; }
    let k = s_kw(es, st, X_BORDER_TOP_STYLE + side);
    if k == W_NONE { return; }
    if k == W_HIDDEN { es.tedge[at].kind = k; es.tedge[at].w = 0.0; return; }
    let w = s_px(es, st, X_BORDER_TOP_WIDTH + side);
    let rank = edge_rank(es, k);
    if w < e.w || w == e.w && rank <= e.rank { return; }
    let color = s_color(es, st, X_BORDER_TOP_COLOR + side);
    es.tedge[at] = TEdge { w: w, kind: k, color: color, rank: rank };
}
// A rectangle of a table vies for the borders around it.
fn edge_box(es: Es&, t: const TInfo&, st: i64, c0: i64, c1: i64, r0_: i64, r1: i64, rtl: bool) {
    let start = if rtl { 1 } else { 3 };
    for r in r0_..r1 {
        edge_put(es, t.ev + r * (t.nc + 1) + c0, st, start);
        edge_put(es, t.ev + r * (t.nc + 1) + c1, st, 4 - start);
    }
    for c in c0..c1 {
        edge_put(es, t.eh + r0_ * t.nc + c, st, 0);
        edge_put(es, t.eh + r1 * t.nc + c, st, 2);
    }
}
fn table_edges(es: Es&, b: i64, id: i64) {
    var t = es.tinfo[id];
    t.ev = es.tedge.len;
    for i in t.nr * (t.nc + 1) { es.tedge.push(TEdge {}); }
    t.eh = es.tedge.len;
    for i in (t.nr + 1) * t.nc { es.tedge.push(TEdge {}); }
    es.tinfo[id] = t;
    if t.nr == 0 || t.nc == 0 { return; }
    let rtl = is_rtl(es, b);
    for i in t.cells..t.cells + t.cells_n {
        let g = es.tcells[i];
        for r in g.r..g.r + g.rs { for c in g.c + 1..g.c + g.cs { es.tedge[t.ev + r * (t.nc + 1) + c].shut = true; } }
        for r in g.r + 1..g.r + g.rs { for c in g.c..g.c + g.cs { es.tedge[t.eh + r * t.nc + c].shut = true; } }
    }
    for i in t.cells..t.cells + t.cells_n { let g = es.tcells[i]; if !es.boxes[g.box].anon { edge_box(es, t, es.boxes[g.box].st, g.c, g.c + g.cs, g.r, g.r + g.rs, rtl); } }
    for r in t.nr { let row = es.trows[t.rows + r]; if !es.boxes[row].anon { edge_box(es, t, es.boxes[row].st, 0, t.nc, r, r + 1, rtl); } }
    var r: i64 = 0;
    while r < t.nr {
        let up = es.boxes[es.trows[t.rows + r]].parent;
        var e = r + 1;
        while e < t.nr && es.boxes[es.trows[t.rows + e]].parent == up { e += 1; }
        if up != b && !es.boxes[up].anon { edge_box(es, t, es.boxes[up].st, 0, t.nc, r, e, rtl); }
        r = e;
    }
    for k in 2 {
        var c: i64 = 0;
        while c < t.nc {
            let x = es.tcols[t.cols + c * 2 + k];
            var e = c + 1;
            if k == 1 { while e < t.nc && x >= 0 && es.tcols[t.cols + e * 2 + 1] == x { e += 1; } }
            if x >= 0 { edge_box(es, t, es.boxes[x].st, c, e, 0, t.nr, rtl); }
            c = e;
        }
    }
    if !es.boxes[b].anon { edge_box(es, t, es.boxes[b].st, 0, t.nc, 0, t.nr, rtl); }
    var w: f64[4] = [0.0; 4];
    for c in t.nc { w[0] = max(w[0], es.tedge[t.eh + c].w); w[2] = max(w[2], es.tedge[t.eh + t.nr * t.nc + c].w); }
    for i in t.nr { w[3] = max(w[3], es.tedge[t.ev + i * (t.nc + 1)].w); w[1] = max(w[1], es.tedge[t.ev + i * (t.nc + 1) + t.nc].w); }
    t.bt = w[0] / 2.0; t.bb = w[2] / 2.0;
    t.bl = w[3] / 2.0; t.br = w[1] / 2.0;
    if rtl { let x = t.bl; t.bl = t.br; t.br = x; }
    es.tinfo[id] = t;
}
// The borders a table with shared ones has of its own.
fn table_box_edges(es: Es&, b: i64) {
    let had = bx_tbl(es, b);
    let laid = if had >= 0 { es.tinfo[had] } else { TInfo {} };
    let id = table_info(es, b);
    let t = es.tinfo[id];
    // A container with other axes only asks how wide they are. They stay as
    // the table was laid out with them.
    if had >= 0 { es.tinfo[had] = laid; }
    bx_set_bt(es, b, t.bt); bx_set_br(es, b, t.br); bx_set_bb(es, b, t.bb); bx_set_bl(es, b, t.bl);
    bx_set_pt(es, b, 0.0); bx_set_pr(es, b, 0.0); bx_set_pb(es, b, 0.0); bx_set_pl(es, b, 0.0);
    es.boxes[b].bare = true;
}
fn cell_edges(es: Es&, b: i64, t: const TInfo&, g: const GItem&, cw: f64) {
    box_edges(es, g.box, cw);
    if !table_collapsed(es, b) { return; }
    es.boxes[g.box].bare = true;
    var w: f64[4] = [0.0; 4];
    for c in g.c..g.c + g.cs { w[0] = max(w[0], es.tedge[t.eh + g.r * t.nc + c].w); w[2] = max(w[2], es.tedge[t.eh + (g.r + g.rs) * t.nc + c].w); }
    for r in g.r..g.r + g.rs { w[3] = max(w[3], es.tedge[t.ev + r * (t.nc + 1) + g.c].w); w[1] = max(w[1], es.tedge[t.ev + r * (t.nc + 1) + g.c + g.cs].w); }
    if is_rtl(es, b) { let x = w[3]; w[3] = w[1]; w[1] = x; }
    bx_set_bt(es, g.box, w[0] / 2.0); bx_set_br(es, g.box, w[1] / 2.0); bx_set_bb(es, g.box, w[2] / 2.0); bx_set_bl(es, g.box, w[3] / 2.0);
}

// ------------------------------------------------------------------ columns
// Shares what is asked for among columns es.tc[m..e], into their w.
fn share_widths(es: Es&, m: i64, e: i64, target: f64) {
    var all_lo = 0.0; var all_pct = 0.0; var all_fixed = 0.0; var all_hi = 0.0;
    var pct = 0.0; var open = 0.0; var open_n: i64 = 0; var empty_n: i64 = 0; var fixed = 0.0;
    for i in m..e {
        let c = es.tc[i];
        let p = if c.pct > 0.0 { max(c.lo, c.pct * target / 100.0 + c.over) } else { c.lo };
        all_lo += c.lo;
        all_pct += p;
        all_fixed += if c.pct > 0.0 { p } else if c.fixed { c.hi } else { c.lo };
        all_hi += if c.pct > 0.0 { p } else { c.hi };
        if c.pct > 0.0 { pct += c.pct; } else if c.fixed { fixed += c.hi; } else if c.hi > 0.0 { open += c.hi; open_n += 1; } else { empty_n += 1; }
    }
    for i in m..e {
        let c = es.tc[i];
        let p = if c.pct > 0.0 { max(c.lo, c.pct * target / 100.0 + c.over) } else { c.lo };
        var w = c.lo;
        if target <= all_lo {}
        else if target < all_pct { if c.pct > 0.0 && all_pct > all_lo { w += (p - c.lo) * (target - all_lo) / (all_pct - all_lo); } }
        else if target < all_fixed { w = p; if c.pct <= 0.0 && c.fixed && all_fixed > all_pct { w += (c.hi - c.lo) * (target - all_pct) / (all_fixed - all_pct); } }
        else if target < all_hi { w = p; if c.pct <= 0.0 { if c.fixed { w = c.hi; } else if all_hi > all_fixed { w += (c.hi - c.lo) * (target - all_fixed) / (all_hi - all_fixed); } } }
        else {
            let more = target - all_hi;
            w = if c.pct > 0.0 { p } else { c.hi };
            if open_n > 0 { if c.pct <= 0.0 && !c.fixed && c.hi > 0.0 { w += more * c.hi / open; } }
            else if empty_n > 0 { if c.pct <= 0.0 && !c.fixed { w += more / (empty_n as f64); } }
            else if fixed > 0.0 { if c.pct <= 0.0 && c.fixed { w += more * c.hi / fixed; } }
            else if pct > 0.0 { if c.pct > 0.0 { w += more * c.pct / pct; } }
            else { w += more / ((e - m) as f64); }
        }
        es.tc[i].w = w;
    }
}
// The least and the most column widths of b's columns, onto es.tc.
recursive fn table_columns(es: Es&, b: i64, id: i64, sp: f64) {
    let t = es.tinfo[id];
    let m = es.tc.len;
    for i in t.nc {
        var c = TCol {};
        for k in 2 {
            let x = es.tcols[t.cols + i * 2 + 1 - k];
            if x < 0 { continue; }
            let st = es.boxes[x].st;
            let least = width_prop(es, x, X_MIN_WIDTH, -1.0);
            if least > 0.0 { c.lo = max(c.lo, least); c.hi = max(c.hi, least); }
            if s_pct(es, st, X_WIDTH) { c.pct = max(0.0, sv(es, st, X_WIDTH).b); }
            else { let w = width_prop(es, x, X_WIDTH, -1.0); if w >= 0.0 { c.hi = max(c.lo, w); c.lo = if w > 0.0 && false { w } else { c.lo }; c.fixed = true; } }
        }
        es.tc.push(c);
    }
    // a cell at a time, those of fewer columns first
    var span: i64 = 1;
    loop {
        var next: i64 = 100000;
        for i in t.cells..t.cells + t.cells_n {
            let g = es.tcells[i];
            if g.cs != span { if g.cs > span { next = min(next, g.cs); } continue; }
            cell_edges(es, b, t, g, 0.0);
            let anon = es.boxes[g.box].anon;
            let st = es.boxes[g.box].st;
            let e = hedge(es, g.box);
            var a = 0.0;
            var z = 0.0;
            if vertical_context(es, g.box) { z = max(0.0, vertical_size(es, g.box, -1.0, -1.0, -1.0) - e); a = z; }
            else {
                // Pictures take their widths from shares of a cell's height.
                let ih = es.ih;
                es.ih = -1.0;
                if !anon {
                    let h = height_prop(es, g.box, X_HEIGHT, -1.0);
                    if h >= 0.0 { es.ih = max(0.0, h - vedge(es, g.box)); }
                }
                a, z = intrinsic_content(es, g.box);
                es.ih = ih;
            }
            // Keep the measured advances until the columns are positioned.
            // Rounding up each cell independently shifts later glyphs relative
            // to the same text laid out as one continuous run.
            var lo = a + e;
            var hi = z + e;
            var fixed = false;
            var pct = 0.0;
            if !anon {
                if s_pct(es, st, X_WIDTH) { pct = max(0.0, sv(es, st, X_WIDTH).b); }
                else {
                    let w = width_prop(es, g.box, X_WIDTH, -1.0);
                    if w >= 0.0 { hi = r0(w); fixed = true; if es.quirks && attr_has(es, es.boxes[g.box].node, atom(es, "nowrap")) { lo = max(lo, hi); } }
                }
                let least = width_prop(es, g.box, X_MIN_WIDTH, -1.0);
                let most = width_prop(es, g.box, X_MAX_WIDTH, -1.0);
                if most >= 0.0 { hi = min(hi, most); }
                if least >= 0.0 { lo = max(lo, least); }
            }
            hi = max(lo, hi);
            if span == 1 {
                let k = m + g.c;
                es.tc[k].lo = max(es.tc[k].lo, lo);
                es.tc[k].hi = max(es.tc[k].hi, hi);
                if fixed { es.tc[k].fixed = true; }
                es.tc[k].pct = max(es.tc[k].pct, pct);
                continue;
            }
            let c0 = m + g.c;
            let c1 = c0 + g.cs;
            let gaps = sp * ((g.cs - 1) as f64);
            if pct > 0.0 {
                var had = 0.0; var rest = 0.0; var n: i64 = 0;
                for k in c0..c1 { if es.tc[k].pct > 0.0 { had += es.tc[k].pct; } else { rest += es.tc[k].hi; n += 1; } }
                if pct > had && n > 0 { for k in c0..c1 { if es.tc[k].pct <= 0.0 { es.tc[k].pct = if rest > 0.0 { (pct - had) * es.tc[k].hi / rest } else { (pct - had) / (n as f64) }; } } }
            }
            share_widths(es, c0, c1, max(0.0, lo - gaps));
            for k in c0..c1 { let w = es.tc[k].w; es.tc[k].lo = max(es.tc[k].lo, w); es.tc[k].hi = max(es.tc[k].hi, w); }
            // columns all of given widths aren't widened for a cell of none
            var loose = fixed;
            for k in c0..c1 { if !es.tc[k].fixed { loose = true; } }
            if !loose { continue; }
            share_widths(es, c0, c1, max(0.0, hi - gaps));
            for k in c0..c1 { let w = es.tc[k].w; es.tc[k].hi = max(es.tc[k].hi, w); }
        }
        if next > 99999 { break; }
        span = next;
    }
    var total = 0.0;
    for k in m..es.tc.len {
        es.tc[k].hi = max(es.tc[k].hi, es.tc[k].lo);
        // no more than there is in all
        es.tc[k].pct = min(es.tc[k].pct, 100.0 - total);
        total += es.tc[k].pct;
    }
}
fn col_collapsed(es: const Es&, t: const TInfo&, c: i64) -> bool {
    for k in 2 {
        let x = es.tcols[t.cols + c * 2 + k];
        if x >= 0 && s_kw(es, es.boxes[x].st, X_VISIBILITY) == W_COLLAPSE { return true; }
    }
    return false;
}
recursive fn table_fixed_least(es: Es&, b: i64) -> f64 {
    if es.axis_box >= 0 && reverse_block_flow(es, b) {
        let o = own_axes(es, b);
        let lo = table_fixed_least(es, b);
        outer_axes(es, b, o);
        return lo;
    }
    let id = table_info(es, b);
    let t = es.tinfo[id];
    let sp = table_spacing(es, b);
    let m = es.tc.len;
    for i in t.nc {
        var c = TCol {};
        for k in 2 {
            let x = es.tcols[t.cols + i * 2 + 1 - k];
            if x < 0 { continue; }
            if !s_pct(es, es.boxes[x].st, X_WIDTH) {
                let w = width_prop(es, x, X_WIDTH, -1.0);
                if w >= 0.0 { c.lo = w; c.fixed = true; }
            }
        }
        es.tc.push(c);
    }
    for i in t.cells..t.cells + t.cells_n {
        let g = es.tcells[i];
        if g.r != 0 || es.boxes[g.box].anon { continue; }
        cell_edges(es, b, t, g, 0.0);
        let gst = es.boxes[g.box].st;
        if s_pct(es, gst, X_WIDTH) { continue; }
        let w = width_prop(es, g.box, X_WIDTH, -1.0);
        if w < 0.0 { continue; }
        let one = max(0.0, w - sp * ((g.cs - 1) as f64)) / (g.cs as f64);
        for k in m + g.c..m + g.c + g.cs {
            if !es.tc[k].fixed { es.tc[k].lo = one; es.tc[k].fixed = true; }
        }
    }
    var sum = 0.0;
    var vis: i64 = 0;
    for i in t.nc {
        if col_collapsed(es, t, i) { continue; }
        sum += es.tc[m + i].lo;
        vis += 1;
    }
    es.tc.resize(m);
    let e = hedge(es, b);
    var lo = if vis > 0 { sum + sp * ((vis + 1) as f64) } else { 0.0 };
    var c = es.boxes[b].first;
    while c >= 0 { if is_caption(es, c) { box_edges(es, c, 0.0); let a, _z = intrinsic(es, c); lo = max(lo, a + bx_ml(es, c) + bx_mr(es, c) - e); } c = es.boxes[c].next; }
    return lo + e;
}
// The least and the most a table is wide inside of its own borders.
recursive fn table_intrinsic(es: Es&, b: i64) -> f64, f64 {
    if es.axis_box >= 0 && reverse_block_flow(es, b) {
        let o = own_axes(es, b);
        let lo, hi = table_intrinsic(es, b);
        outer_axes(es, b, o);
        return lo, hi;
    }
    let id = table_info(es, b);
    let t = es.tinfo[id];
    let sp = table_spacing(es, b);
    let m = es.tc.len;
    var lo = 0.0;
    var hi = 0.0;
    let e = hedge(es, b);
    if t.nc > 0 {
        table_columns(es, b, id, sp);
        var part = 0.0;  // what those with a percentage ask of the whole
        var rest = 0.0;
        var pct = 0.0;
        var endless = false;
        var vis: i64 = 0;
        for i in t.nc {
            if col_collapsed(es, t, i) { continue; }
            let c = es.tc[m + i];
            vis += 1;
            lo += c.lo;
            hi += c.hi;
            if c.pct > 0.0 { part = max(part, c.hi * 100.0 / c.pct); pct += c.pct; } else { rest += c.hi; }
        }
        if pct > 0.0 { hi = max(hi, part); if rest > 0.0 { if pct < 99.99 { hi = max(hi, rest * 100.0 / (100.0 - pct)); } else { endless = true; } } }
        let gaps = if vis > 0 { sp * ((vis + 1) as f64) } else { 0.0 };
        lo += gaps;
        hi += gaps;
        es.tinfo[id].endless = endless;
        es.tc.resize(m);
    }
    var c = es.boxes[b].first;
    while c >= 0 { if is_caption(es, c) { box_edges(es, c, 0.0); let a, _z = intrinsic(es, c); let w = a + bx_ml(es, c) + bx_mr(es, c) - e; lo = max(lo, w); hi = max(hi, w); } c = es.boxes[c].next; }
    // A fixed table that is a share of its container's width fills whatever it gets.
    if !es.boxes[b].anon && s_kw(es, es.boxes[b].st, X_TABLE_LAYOUT) == W_FIXED && s_pct(es, es.boxes[b].st, X_WIDTH) { hi = 1.0e6; }
    return lo, max(lo, hi);
}
// Whether a table's columns take their widths without looking at its cells.
fn table_fixed(es: const Es&, b: i64) -> bool {
    if es.boxes[b].anon { return false; }
    let st = es.boxes[b].st;
    return s_kw(es, st, X_TABLE_LAYOUT) == W_FIXED && (!s_auto(es, st, X_WIDTH) || fills_up(s_kw(es, st, X_WIDTH)));
}
// How little a table's border box may be.
recursive fn table_least(es: Es&, b: i64) -> f64 {
    let st = es.boxes[b].st;
    if table_fixed(es, b) {
        return table_fixed_least(es, b);
    }
    let lo, _hi = table_intrinsic(es, b);
    return lo + hedge(es, b);
}

// --------------------------------------------------------------------- rows
// Makes rows es.gt[m..e] taller by `more` in all.
fn rows_grow(es: Es&, m: i64, e: i64, more: f64, span: bool) {
    var open = 0.0; var fixed = 0.0; var empty_n: i64 = 0; var empty: i64 = -1;
    for i in m..e {
        let r = es.gt[i];
        if r.mink == 2 { continue; }
        if r.base <= 0.0 && r.mink == 0 { empty_n += 1; empty = i; }
        else if r.mink == 0 { open += r.base; }
        else { fixed += r.base; }
    }
    if open > 0.0 { grow_proportionally(es, m, e, 0, more, open, span); return; }
    if empty_n > 0 && (span || fixed <= 0.0) {
        if span { es.gt[empty].base += more; return; }
        for i in m..e { if es.gt[i].mink == 0 && es.gt[i].base <= 0.0 { es.gt[i].base += more / (empty_n as f64); } }
        return;
    }
    if empty_n > 0 { for i in m..e { if es.gt[i].mink == 0 && es.gt[i].base <= 0.0 { es.gt[i].base += more / (empty_n as f64); } } return; }
    if fixed > 0.0 { grow_proportionally(es, m, e, 1, more, fixed, span); }
}
fn grow_proportionally(es: Es&, m: i64, e: i64, kind: i64, more: f64, total: f64, span: bool) {
    // Allocate whole layout units to rows of a spanning cell. The
    // last contributing row receives the remainder before collapse.
    var last: i64 = -1;
    var left = more;
    for i in m..e {
        if es.gt[i].mink != kind || es.gt[i].base <= 0.0 { continue; }
        var share = more * es.gt[i].base / total;
        if span { share = floor(share * 64.0) / 64.0; }
        es.gt[i].base += share;
        left -= share;
        last = i;
    }
    if span && last >= 0 { es.gt[last].base += left; }
}
fn lay_captions(es: Es&, b: i64, y0: f64, bottom: bool) -> f64 {
    let bw = es.boxes[b].w;
    var y = y0;
    var c = es.boxes[b].first;
    while c >= 0 {
        if is_caption(es, c) && (s_kw(es, es.boxes[c].st, X_CAPTION_SIDE) == W_BOTTOM) == bottom {
            box_edges(es, c, bw);
            let w = block_width(es, c, bw);
            lay(es, c, w, -1.0, -1.0);
            es.boxes[c].x = bx_ml(es, c);
            es.boxes[c].y = y + bx_mt(es, c);
            y += es.boxes[c].h + bx_mt(es, c) + bx_mb(es, c);
        }
        c = es.boxes[c].next;
    }
    return y - y0;
}
// The baseline of a cell's content: with no line of text in it, the bottom of
// what there is, and -1 for nothing at all.
fn cell_baseline(es: Es&, c: i64) -> f64 {
    let q = es.boxes[c];
    if lb_b0(es, q) >= 0.0 { return lb_b0(es, q); }
    return if lb_cont(es, q) > 0.0 { lb_cont(es, q) + lb_bt(es, q) + lb_pt(es, q) } else { -1.0 };
}
// Lays out a table cw wide and ch high inside (less than 0 if that's not
// known). Returns the height of what is in it, captions and all.
recursive fn lay_table(es: Es&, b: i64, cw: f64, ch0: f64) -> f64 {
    let id = table_info(es, b);
    var t = es.tinfo[id];
    let m = es.tc.len;
    let sp = table_spacing(es, b);
    let vs = table_rowspacing(es, b);
    let px = inline_origin(es, b);
    let st = es.boxes[b].st;
    let rtl = is_rtl(es, b);
    // Cells that columns can break don't line up by their baselines, though
    // their row has the room for it.
    let lines_up = !column_broken(es, b);
    let cap_t = lay_captions(es, b, 0.0, false);
    bx_set_cap_t(es, b, cap_t);
    let py = cap_t + bx_bt(es, b) + bx_pt(es, b);
    var ch = ch0;
    // a height it is made to have has room for them too
    if ch >= 0.0 && bx_lh(es, b) >= 0.0 { ch = max(0.0, ch - cap_t - lay_captions(es, b, 0.0, true)); }
    if !es.boxes[b].anon { let least = height_prop(es, b, X_MIN_HEIGHT, -1.0); if least > 0.0 { ch = max(ch, least - vedge(es, b)); } }
    var vis_cols: i64 = 0;
    for i in t.nc { if !col_collapsed(es, t, i) { vis_cols += 1; } }
    let inner = max(0.0, cw - sp * (if vis_cols > 0 { (vis_cols + 1) as f64 } else { 0.0 }));
    if table_fixed(es, b) {
        for i in t.nc {
            var c = TCol {};
            for k in 2 {
                let x = es.tcols[t.cols + i * 2 + 1 - k];
                if x < 0 { continue; }
                if s_pct(es, es.boxes[x].st, X_WIDTH) { c.pct = max(0.0, sv(es, es.boxes[x].st, X_WIDTH).b); c.fixed = false; }
                else { let w = width_prop(es, x, X_WIDTH, -1.0); if w >= 0.0 { c.lo = w; c.hi = w; c.fixed = true; } }
            }
            es.tc.push(c);
        }
        for i in t.cells..t.cells + t.cells_n {
            let g = es.tcells[i];
            if g.r != 0 || es.boxes[g.box].anon { continue; }
            cell_edges(es, b, t, g, cw);
            let gst = es.boxes[g.box].st;
            for k in m + g.c..m + g.c + g.cs {
                if es.tc[k].fixed || es.tc[k].pct > 0.0 { continue; }
                if s_pct(es, gst, X_WIDTH) { es.tc[k].pct = sv(es, gst, X_WIDTH).b / (g.cs as f64); if g.cs == 1 && s_kw(es, gst, X_BOX_SIZING) != W_BORDER_BOX { es.tc[k].over = hedge(es, g.box); } }
                else { let w = width_prop(es, g.box, X_WIDTH, -1.0); if w >= 0.0 { let one = max(0.0, w - sp * ((g.cs - 1) as f64)) / (g.cs as f64); es.tc[k].lo = one; es.tc[k].hi = one; es.tc[k].fixed = true; } }
            }
        }
        share_widths(es, m, es.tc.len, inner);
    } else {
        table_columns(es, b, id, sp);
        if vis_cols < t.nc {
            var full_w = inner;
            for i in t.nc { if col_collapsed(es, t, i) { full_w += es.tc[m + i].hi; } }
            share_widths(es, m, es.tc.len, full_w);
        } else {
            share_widths(es, m, es.tc.len, inner);
        }
    }
    var x = sp;
    for i in t.nc {
        es.tc[m + i].pos = x;
        if !col_collapsed(es, t, i) { x += es.tc[m + i].w + sp; }
    }
    // row heights, on es.gt; mink: 1 one that is given, 2 a row that is not there
    let rt = es.gt.len;
    for r in t.nr {
        var h = 0.0;
        var given: i64 = 0;
        let row = es.trows[t.rows + r];
        var pct = 0.0;
        let rst = es.boxes[row].st;
        if !es.boxes[row].anon {
            if s_pct(es, rst, X_HEIGHT) { pct = sv(es, rst, X_HEIGHT).b; }
            else if !s_auto(es, rst, X_HEIGHT) { h = s_len(es, rst, X_HEIGHT, 0.0); given = 1; }
        }
        es.gt.push(GTrack { mink: given, minv: 0.0, maxk: 0, maxv: 0.0, base: h, limit: pct });
    }
    for i in t.cells..t.cells + t.cells_n {
        let g = es.tcells[i];
        cell_edges(es, b, t, g, cw);
        var w = sp * ((g.cs - 1) as f64);
        for k in m + g.c..m + g.c + g.cs { w += es.tc[k].w; }
        bx_set_lw(es, g.box, -1.0);
        lay(es, g.box, w, -1.0, -1.0);
        bx_set_lw(es, g.box, -1.0);
        let q = es.boxes[g.box];
        let k = rt + g.r;
        var any_vis_col = false;
        for col in g.c..g.c + g.cs { if !col_collapsed(es, t, col) { any_vis_col = true; } }
        if g.rs == 1 && any_vis_col {
            let h = q.h;
            if !q.anon {
                if s_pct(es, q.st, X_HEIGHT) { es.gt[k].limit = max(es.gt[k].limit, sv(es, q.st, X_HEIGHT).b); }
                else if !s_auto(es, q.st, X_HEIGHT) { es.gt[k].mink = 1; }
            }
            es.gt[k].base = max(es.gt[k].base, h);
        }
        // Anonymous cells use the initial vertical-align (baseline). A cell
        // of several rows gives the first its baseline, not its depth.
        if any_vis_col && (q.anon || s_kw(es, q.st, X_VERTICAL_ALIGN) == W_BASELINE) {
            let line = cell_baseline(es, g.box);
            if line >= 0.0 {
                es.gt[k].minv = max(es.gt[k].minv, line);
                if g.rs == 1 { es.gt[k].maxv = max(es.gt[k].maxv, lb_cont(es, q) + vedge(es, g.box) - line); }
            }
        }
    }
    for k in rt..rt + t.nr { es.gt[k].base = max(es.gt[k].base, es.gt[k].minv + es.gt[k].maxv); }
    for i in t.cells..t.cells + t.cells_n {
        let g = es.tcells[i];
        if g.rs < 2 { continue; }
        var sum = -vs;
        for k in rt + g.r..rt + g.r + g.rs { sum += es.gt[k].base + vs; }
        if es.boxes[g.box].h > sum + 0.001 { rows_grow(es, rt + g.r, rt + g.r + g.rs, es.boxes[g.box].h - sum, true); }
    }
    // Resolve row spans before removing collapsed rows. Redistributing
    // their share of a spanning cell would enlarge the visible rows.
    for r in t.nr {
        let row = es.trows[t.rows + r];
        let rpar = es.boxes[row].parent;
        if s_kw(es, es.boxes[row].st, X_VISIBILITY) == W_COLLAPSE || (rpar != b && rpar >= 0 && s_kw(es, es.boxes[rpar].st, X_VISIBILITY) == W_COLLAPSE) {
            es.gt[rt + r].mink = 2;
            es.gt[rt + r].base = 0.0;
        }
    }
    var total = vs;
    var shown: i64 = 0;
    for k in rt..rt + t.nr { if es.gt[k].mink != 2 { total += es.gt[k].base + vs; shown += 1; } }
    if t.nr == 0 { total = 0.0; }
    if ch > total && shown > 0 {
        // to the rows that ask for a part of it, then to those of no given height
        let room = ch - vs * ((shown + 1) as f64);
        var had = 0.0;
        for k in rt..rt + t.nr { had += es.gt[k].base; }
        for k in rt..rt + t.nr {
            if es.gt[k].limit <= 0.0 || es.gt[k].mink == 2 { continue; }
            let want = min(es.gt[k].limit * room / 100.0, es.gt[k].base + room - had);
            if want > es.gt[k].base { had += want - es.gt[k].base; es.gt[k].base = want; }
            if room - had > 0.001 { es.gt[k].mink = 1; }
        }
        if room - had > 0.001 { rows_grow(es, rt, rt + t.nr, room - had, false); }
    }
    var y = vs;
    for k in rt..rt + t.nr { es.gt[k].pos = y; if es.gt[k].mink != 2 { y += es.gt[k].base + vs; } }
    if t.nr == 0 { y = 0.0; }
    total = max(y, ch);
    // place groups, rows and cells
    let rw = max(0.0, cw - 2.0 * sp);
    // Initialize empty row groups at their border-spacing origin before row placement.
    var gc = es.boxes[b].first;
    while gc >= 0 {
        if es.boxes[gc].kind == BX_GROUP {
            es.boxes[gc].x = px + sp;
            es.boxes[gc].y = py + vs;
            es.boxes[gc].w = 0.0;
            es.boxes[gc].h = 0.0;
            es.boxes[gc].hid = s_kw(es, es.boxes[gc].st, X_VISIBILITY) == W_COLLAPSE;
        }
        gc = es.boxes[gc].next;
    }
    var gy = 0.0;
    var grp: i64 = -1;
    for r in t.nr {
        let row = es.trows[t.rows + r];
        let par = es.boxes[row].parent;
        let ry = es.gt[rt + r].pos;
        es.boxes[row].w = rw;
        es.boxes[row].h = es.gt[rt + r].base;
        es.boxes[row].hid = es.gt[rt + r].mink == 2;
        if par == b { es.boxes[row].x = px + sp; es.boxes[row].y = py + ry; }
        else {
            if par != grp { grp = par; gy = ry; es.boxes[par].x = px + sp; es.boxes[par].y = py + ry; es.boxes[par].w = rw; es.boxes[par].h = 0.0; }
            es.boxes[row].x = 0.0;
            es.boxes[row].y = ry - gy;
            if es.gt[rt + r].mink != 2 { es.boxes[par].h = ry - gy + es.gt[rt + r].base; es.boxes[par].hid = false; }
        }
    }
    let known = ch0 >= 0.0;
    for i in t.cells..t.cells + t.cells_n {
        let g = es.tcells[i];
        var h = -vs;
        var vis_rows: i64 = 0;
        for k in rt + g.r..rt + g.r + g.rs { if es.gt[k].mink != 2 { h += es.gt[k].base + vs; vis_rows += 1; } }
        h = max(h, 0.0);
        let k = rt + g.r;
        let q0 = es.boxes[g.box];
        let row = es.trows[t.rows + g.r];
        if q0.pct && (known || !q0.anon && !s_auto(es, q0.st, X_HEIGHT) && !s_pct(es, q0.st, X_HEIGHT) || !es.boxes[row].anon && !s_auto(es, es.boxes[row].st, X_HEIGHT) && !s_pct(es, es.boxes[row].st, X_HEIGHT)) {
            // what is in it may say how much of it to be, now
            let w = es.boxes[g.box].w;
            lay(es, g.box, w, h, -1.0);
            bx_set_lw(es, g.box, -1.0);
        }
        let turned = vertical_context(es, g.box);
        if turned && es.boxes[g.box].h != h {
            let w = es.boxes[g.box].w;
            lay(es, g.box, w, h, -1.0);
            bx_set_lw(es, g.box, -1.0);
        }
        let q = es.boxes[g.box];
        let tall = lb_cont(es, q) + vedge(es, g.box);
        var shift = 0.0;
        if turned { }
        else if q.anon {
            let line = cell_baseline(es, g.box);
            if lines_up && line >= 0.0 { shift = es.gt[k].minv - line; }
        } else {
            let va = s_kw(es, q.st, X_VERTICAL_ALIGN);
            if va == W_MIDDLE { shift = (h - tall) / 2.0; }
            else if va == W_BOTTOM { shift = h - tall; }
            else if va == W_BASELINE {
                let line = cell_baseline(es, g.box);
                if lines_up && line >= 0.0 { shift = es.gt[k].minv - line; }
            }
        }
        shift = max(0.0, shift);
        bx_set_cdy(es, g.box, shift);
        if lb_b0(es, q) >= 0.0 {
            bx_set_b0(es, g.box, lb_b0(es, q) + shift);
        }
        // Both outer baselines come from row baselines, not from the
        // last text line in a cell. In the absence of baseline-aligned
        // cells use the lowest content edge in the row.
        if g.r == 0 || g.r == t.nr - 1 {
            let base = if es.gt[k].minv > 0.0 || es.gt[k].maxv > 0.0 { es.gt[k].minv }
                else if es.gt[k].mink == 2 { 0.0 }
                else { max(0.0, es.gt[k].base - lb_bb(es, q) - lb_pb(es, q)) };
            let line = py + es.gt[k].pos + base;
            if g.r == 0 { bx_set_b0(es, b, max(line, bx_b0(es, b))); }
            if g.r == t.nr - 1 { bx_set_b1(es, b, max(line, bx_b1(es, b))); }
        }
        // Collapse columns intersecting this cell.
        var vis_w = 0.0;
        var vis_c: i64 = 0;
        var lead_hid = 0.0;
        var seen_vis = false;
        var any_hid = false;
        for col in g.c..g.c + g.cs {
            if col_collapsed(es, t, col) {
                any_hid = true;
                if !seen_vis { lead_hid += es.tc[m + col].w; }
            } else {
                seen_vis = true;
                if vis_c > 0 { vis_w += sp; }
                vis_w += es.tc[m + col].w;
                vis_c += 1;
            }
        }
        if any_hid {
            es.boxes[g.box].w = vis_w;
            if lead_hid > 0.0 && vis_c > 0 {
                // Shift laid-out fragments and child boxes past the collapsed leading columns.
                for fi in es.boxes[g.box].f0..es.boxes[g.box].f0 + es.boxes[g.box].fn_ { es.frags[fi].x -= lead_hid; }
                var chb = es.boxes[g.box].first;
                while chb >= 0 { es.boxes[chb].x -= lead_hid; chb = es.boxes[chb].next; }
            }
        }
        es.boxes[g.box].h = h;
        es.boxes[g.box].x = es.tc[m + g.c].pos - sp;
        if rtl { es.boxes[g.box].x = rw - (es.tc[m + g.c].pos - sp) - es.boxes[g.box].w; }
        es.boxes[g.box].y = 0.0;
        es.boxes[g.box].hid = vis_rows == 0 || (any_hid && vis_c == 0);
        if !es.boxes[g.box].hid && (vs + sp > 0.0 || !table_collapsed(es, b)) {
            let s, _w = kept_of(es, q.st, "empty-cells", "empty-cells", "empty-cells", true);
            if s >= 0 && str_eq_ascii(es, s, "hide") && lb_cont(es, q) <= 0.0 && q.fn_ == 0 { es.boxes[g.box].hid = true; }
        }
    }
    // and its columns
    let deep = max(0.0, total - 2.0 * vs);
    for k in 2 {
        var c: i64 = 0;
        while c < t.nc {
            let x = es.tcols[t.cols + c * 2 + 1 - k];
            var e = c + 1;
            while e < t.nc && x >= 0 && es.tcols[t.cols + e * 2 + 1 - k] == x { e += 1; }
            if x >= 0 {
                let a = es.tc[m + c].pos;
                var w = 0.0;
                var vc: i64 = 0;
                for col in c..e {
                    if !col_collapsed(es, t, col) {
                        if vc > 0 { w += sp; }
                        w += es.tc[m + col].w;
                        vc += 1;
                    }
                }
                var left = px + a;
                if rtl { left = px + cw - a - w; }
                let up = es.boxes[x].parent;
                es.boxes[x].x = left; es.boxes[x].y = py + vs; es.boxes[x].w = w; es.boxes[x].h = deep;
                if up != b { es.boxes[x].x -= es.boxes[up].x; es.boxes[x].y -= es.boxes[up].y; }
            }
            c = e;
        }
    }
    if table_collapsed(es, b) {
        t.lines = es.tlines.len;
        for c in t.nc + 1 {
            var at = 0.0;
            if c < t.nc { at = es.tc[m + c].pos; }
            else if t.nc > 0 {
                var lc = t.nc - 1;
                while lc >= 0 && col_collapsed(es, t, lc) { lc -= 1; }
                if lc >= 0 { at = es.tc[m + lc].pos + es.tc[m + lc].w; }
            }
            es.tlines.push(if rtl { px + cw - at } else { px + at });
        }
        for r in t.nr + 1 { es.tlines.push(py + (if r < t.nr { es.gt[rt + r].pos } else { y })); }
        es.tinfo[id] = t;
    }
    es.gt.resize(rt);
    es.tc.resize(m);
    let end = py + total + bx_pb(es, b) + bx_bb(es, b);
    let cap_b = lay_captions(es, b, end, true);
    bx_set_cap_b(es, b, cap_b);
    return cap_t + total + cap_b;
}

// ----------------------------------------------------------------- painting
// The borders the cells of table b share.
fn draw_shared(es: Es&, b: i64) {
    let q = es.boxes[b];
    if lb_tbl(es, q) < 0 { return; }
    let t = es.tinfo[lb_tbl(es, q)];
    if t.nr == 0 || t.nc == 0 || t.lines < 0 { return; }
    set_clip(es, q.clip);
    let ky = t.lines + t.nc + 1;
    let wide = t.nc + 1;
    for turn in 2 {
        for r in t.nr + 1 - turn {
            for c in t.nc + turn {
                let at = if turn == 0 { t.eh + r * t.nc + c } else { t.ev + r * wide + c };
                let e = es.tedge[at];
                if e.w <= 0.0 || e.kind == W_HIDDEN || e.shut { continue; }
                // how wide what it meets at either end is
                var meets: f64[2] = [0.0; 2];
                for k in 2 {
                    var w = 0.0;
                    if turn == 0 {
                        let line = c + k;
                        if r > 0 { w = max(w, es.tedge[t.ev + (r - 1) * wide + line].w); }
                        if r < t.nr { w = max(w, es.tedge[t.ev + r * wide + line].w); }
                    } else {
                        let line = r + k;
                        if c > 0 { w = max(w, es.tedge[t.eh + line * t.nc + c - 1].w); }
                        if c < t.nc { w = max(w, es.tedge[t.eh + line * t.nc + c].w); }
                    }
                    meets[k] = if e.w > w || turn == 0 && e.w == w { w / 2.0 } else { 0.0 - w / 2.0 };
                    if turn == 0 && k == 0 && c > 0 && es.tedge[t.eh + r * t.nc + c - 1].w >= e.w { meets[k] = 0.0 - w / 2.0; }
                }
                var x0 = es.tlines[t.lines + c];
                var y0 = es.tlines[ky + r];
                var x1 = x0;
                var y1 = y0;
                if turn == 0 {
                    x1 = es.tlines[t.lines + c + 1];
                    if x1 < x0 { let z = x0; x0 = x1; x1 = z; let y = meets[0]; meets[0] = meets[1]; meets[1] = y; }
                    x0 -= meets[0]; x1 += meets[1];
                    y0 -= e.w / 2.0; y1 += e.w / 2.0;
                } else {
                    y1 = es.tlines[ky + r + 1];
                    if y1 - y0 < 0.001 { continue; }
                    y0 -= meets[0]; y1 += meets[1];
                    x0 -= e.w / 2.0; x1 += e.w / 2.0;
                }
                let across = (turn == 0) != (t.turn != 0);
                if t.turn != 0 {
                    let left = if t.turn == 1 { q.w - y1 } else { y0 };
                    let top = if t.turn == 3 { q.h - x1 } else { x0 };
                    let w = y1 - y0;
                    y1 = top + x1 - x0; y0 = top;
                    x0 = left; x1 = left + w;
                }
                x0 += q.ax; x1 += q.ax;
                y0 += q.ay; y1 += q.ay;
                let ax = r0(dev_x(es, x0)); let ay = r0(dev_y(es, y0));
                var bx = r0(dev_x(es, x1)); var by = r0(dev_y(es, y1));
                let fat = max(1.0, floor(e.w * es.p_s));
                if across { by = ay + fat; } else { bx = ax + fat; }
                // sunken sides make a ridge, raised ones a groove
                var kind = e.kind;
                if kind == W_INSET { kind = atom(es, "ridge"); } else if kind == W_OUTSET { kind = atom(es, "groove"); }
                if es.record_spans {
                    if es.cm_on || kind != W_SOLID || (e.color & 255) != 255 { es.span_failed = true; return; }
                    if by > (es.cy0 as f64) && ay < (es.cy1 as f64) && bx > (es.cx0 as f64) && ax < (es.cx1 as f64) {
                        span_add(es, InkRect { x: max(es.cx0, floor(ax) as! i64), y: max(es.cy0, floor(ay) as! i64),
                            end: min(es.cx1, ceil_f(bx) as! i64), bottom: min(es.cy1, ceil_f(by) as! i64) }, e.color, -1, 0);
                    }
                    continue;
                }
                draw_side(es, ax, ay, bx, by, kind, e.color, 1.0, across);
            }
        }
    }
}
