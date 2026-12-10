// Grid and table layout.
import ks_layout;

const GK_PX: i64 = 0; const GK_FR: i64 = 1; const GK_AUTO: i64 = 2; const GK_MIN: i64 = 3; const GK_MAX: i64 = 4;

// ------------------------------------------------------------------- tracks
// One track breadth token as a kind and value. avail resolves percentages.
fn track_breadth(es: Es&, t: VTok, fs: f64, avail: f64) -> i64, f64 {
    if t.t == VT_IDENT {
        if t.s == W_MIN_CONTENT { return GK_MIN, 0.0; }
        if t.s == W_MAX_CONTENT { return GK_MAX, 0.0; }
        return GK_AUTO, 0.0;
    }
    if t.t == VT_DIM && t.hi - t.lo > 2 && es.units[t.hi - 2] as i64 == 'f' && es.units[t.hi - 1] as i64 == 'r' { return GK_FR, t.a; }
    if t.t == VT_DIM && t.s == U_PCT { if avail < 0.0 { return GK_AUTO, 0.0; } return GK_PX, t.a * avail / 100.0; }
    if t.t == VT_DIM { return GK_PX, css_abs_px(es, t.a, t.s, fs); }
    if t.t == VT_NUM { return GK_PX, t.a; }
    if t.t == VT_FUNC && css_is_math(es, t.s) { return GK_PX, css_calc_tok(es, t, fs, max(avail, 0.0)); }
    return GK_AUTO, 0.0;
}
fn track_fixed(t: GTrack) -> f64 {
    if t.maxk == GK_PX { return max(t.maxv, t.minv); }
    if t.mink == GK_PX { return t.minv; }
    return 0.0;
}
// Append the tracks in es.units[lo..hi] to es.gt.
recursive fn track_list(es: Es&, lo: i64, hi: i64, fs: f64, avail: f64, gap: f64) {
    let mark = es.vt.len;
    css_tokens(es, lo, hi);
    let end = es.vt.len;
    var i = mark;
    while i < end {
        let t = es.vt[i];
        i += 1;
        if t.t == VT_CHAR {
            // [line names]
            if t.s == '[' { while i < end && !(es.vt[i].t == VT_CHAR && es.vt[i].s == ']') { i += 1; } i += 1; }
            continue;
        }
        if t.t == VT_FUNC && str_eq_ascii(es, t.s, "repeat") {
            var p = t.lo;
            while p < t.hi && es.units[p] as i64 != ',' { p += 1; }
            let m2 = es.vt.len;
            css_tokens(es, t.lo, p);
            var n: i64 = 1;
            var auto_n = false;
            if es.vt.len > m2 { let c = es.vt[m2]; if c.t == VT_NUM { n = c.a as! i64; } else { auto_n = true; } }
            es.vt.resize(m2);
            let g0 = es.gt.len;
            track_list(es, p + 1, t.hi, fs, avail, gap);
            let k = es.gt.len - g0;
            if auto_n {
                var sum = 0.0;
                for j in g0..es.gt.len { sum += track_fixed(es.gt[j]); }
                n = 1;
                if avail >= 0.0 && sum > 0.0 { n = max(1, floor((avail + gap) / (sum + gap * (k as f64)) + 0.0001) as! i64); }
            }
            n = min(max(n, 1), 500);
            for r in 1..n { for j in k { let g = es.gt[g0 + j]; es.gt.push(g); } }
            continue;
        }
        if t.t == VT_FUNC && str_eq_ascii(es, t.s, "minmax") {
            let m2 = es.vt.len;
            css_tokens(es, t.lo, t.hi);
            var g = GTrack { mink: GK_AUTO, minv: 0.0, maxk: GK_AUTO, maxv: 0.0 };
            var part: i64 = 0;
            for j in m2..es.vt.len {
                let x = es.vt[j];
                if x.t == VT_CHAR { part = 1; continue; }
                let k, v = track_breadth(es, x, fs, avail);
                if part == 0 { g.mink = k; g.minv = v; if k == GK_FR { g.mink = GK_AUTO; } } else { g.maxk = k; g.maxv = v; }
            }
            es.vt.resize(m2);
            es.gt.push(g);
            continue;
        }
        let k, v = track_breadth(es, t, fs, avail);
        var g = GTrack { mink: k, minv: v, maxk: k, maxv: v };
        if k == GK_FR { g.mink = GK_AUTO; g.minv = 0.0; }
        es.gt.push(g);
    }
    es.vt.resize(mark);
}
// Tracks of property p of style st; returns how many.
fn track_prop(es: Es&, st: i64, p: i64, avail: f64, gap: f64) -> i64 {
    let v = sv(es, st, p);
    let g0 = es.gt.len;
    if v.k == CV_STR { let s = es.strs[v.s]; track_list(es, s.start, s.start + s.len, s_fs(es, st), avail, gap); }
    else if v.k == CV_KW && v.s != W_NONE { var k = GK_AUTO; if v.s == W_MIN_CONTENT { k = GK_MIN; } else if v.s == W_MAX_CONTENT { k = GK_MAX; } es.gt.push(GTrack { mink: k, minv: 0.0, maxk: k, maxv: 0.0 }); }
    return es.gt.len - g0;
}
fn track_implicit(es: Es&, st: i64, p: i64, need: i64, g0: i64, avail: f64) {
    let a0 = es.gt.len;
    if es.gt.len - g0 >= need { return; }
    var n = track_prop(es, st, p, avail, 0.0);
    if n == 0 { es.gt.push(GTrack { mink: GK_AUTO, minv: 0.0, maxk: GK_AUTO, maxv: 0.0 }); n = 1; }
    var k: i64 = 0;
    while es.gt.len - g0 < need { let g = es.gt[a0 + k % n]; es.gt.push(g); k += 1; }
    if es.gt.len - g0 > need { es.gt.resize(g0 + need); }
}

// ---------------------------------------------------------------- placement
// The rows x columns of the template areas, and where `name` lies in it.
struct Area { found: bool = false, c0: i64 = 0, c1: i64 = 0, r0: i64 = 0, r1: i64 = 0, cols: i64 = 0, rows: i64 = 0 }
fn grid_area(es: Es&, st: i64, name: i64) -> Area {
    var a = Area {};
    let v = sv(es, st, X_GRID_TEMPLATE_AREAS);
    if v.k != CV_STR { return a; }
    let mark = es.vt.len;
    let s = es.strs[v.s];
    css_tokens(es, s.start, s.start + s.len);
    for i in mark..es.vt.len {
        let t = es.vt[i];
        if t.t != VT_STR { continue; }
        let row = es.strs[t.s];
        var p: i64 = 0;
        var c: i64 = 0;
        while p < row.len {
            while p < row.len && is_css_space(es.units[row.start + p] as i64) { p += 1; }
            let e0 = p;
            while p < row.len && !is_css_space(es.units[row.start + p] as i64) { p += 1; }
            if p == e0 { break; }
            if name >= 0 && units_same(es, row.start + e0, p - e0, name) {
                if !a.found { a.found = true; a.c0 = c; a.r0 = a.rows; }
                a.c0 = min(a.c0, c);
                a.c1 = max(a.c1, c + 1);
                a.r1 = a.rows + 1;
            }
            c += 1;
        }
        a.cols = max(a.cols, c);
        a.rows += 1;
    }
    es.vt.resize(mark);
    return a;
}
fn units_same(es: const Es&, at: i64, n: i64, s: i64) -> bool {
    let x = es.strs[s];
    if x.len != n { return false; }
    for i in n { if fold_unit(es.units[at + i], true) != fold_unit(es.units[x.start + i], true) { return false; } }
    return true;
}
// A grid line value: kind 0 auto, 1 line index, 2 span.
fn grid_line(es: Es&, st: i64, p: i64, n: i64, gst: i64, is_col: bool, is_end: bool) -> i64, i64 {
    let v = sv(es, st, p);
    if v.k == CV_KW { return grid_named(es, v.s, gst, is_col, is_end); }
    if v.k == CV_NUM { return grid_line_num(v.a as! i64, n); }
    if v.k != CV_STR { return 0, 0; }
    let mark = es.vt.len;
    let s = es.strs[v.s];
    css_tokens(es, s.start, s.start + s.len);
    var span = false;
    var num: i64 = 0;
    var name: i64 = -1;
    for i in mark..es.vt.len { let t = es.vt[i]; if t.t == VT_IDENT && t.s == W_SPAN { span = true; } else if t.t == VT_NUM { num = t.a as! i64; } else if t.t == VT_IDENT { name = t.s; } }
    es.vt.resize(mark);
    if name >= 0 && num == 0 { return grid_named(es, name, gst, is_col, is_end); }
    if span { return 2, max(num, 1); }
    return grid_line_num(num, n);
}
fn grid_named(es: Es&, name: i64, gst: i64, is_col: bool, is_end: bool) -> i64, i64 {
    if name == W_AUTO { return 0, 0; }
    let a = grid_area(es, gst, name);
    if !a.found { return 0, 0; }
    if is_col { if is_end { return 1, a.c1; } return 1, a.c0; }
    if is_end { return 1, a.r1; }
    return 1, a.r0;
}
fn grid_line_num(v: i64, n: i64) -> i64, i64 {
    if v > 0 { return 1, v - 1; }
    if v < 0 { return 1, max(0, n + 1 + v); }
    return 0, 0;
}
// Position (or -1) and span along one axis.
fn grid_span(es: Es&, st: i64, p0: i64, p1: i64, n: i64, gst: i64, is_col: bool) -> i64, i64 {
    let k0, v0 = grid_line(es, st, p0, n, gst, is_col, false);
    let k1, v1 = grid_line(es, st, p1, n, gst, is_col, true);
    if k0 == 1 && k1 == 1 { if v0 == v1 { return v0, 1; } return min(v0, v1), max(v0, v1) - min(v0, v1); }
    if k0 == 1 { if k1 == 2 { return v0, v1; } return v0, 1; }
    if k1 == 1 { if k0 == 2 { return max(0, v1 - v0), v0; } return max(0, v1 - 1), 1; }
    if k0 == 2 { return -1, v0; }
    if k1 == 2 { return -1, v1; }
    return -1, 1;
}
fn grid_free(es: const Es&, gm: i64, c: i64, r: i64, cs: i64, rs: i64) -> bool {
    for i in gm..es.gi.len {
        let g = es.gi[i];
        if g.c < 0 || g.r < 0 { continue; }
        if g.c < c + cs && c < g.c + g.cs && g.r < r + rs && r < g.r + g.rs { return false; }
    }
    return true;
}
// Place b's children on the grid: pushes es.gi and es.gt (columns, then
// rows) and returns the number of columns and rows.
fn grid_setup(es: Es&, b: i64, cw: f64, ch: f64, cgap: f64, rgap: f64) -> i64, i64 {
    let st = es.boxes[b].st;
    let t0 = es.gt.len;
    let gm = es.gi.len;
    let areas = grid_area(es, st, -1);
    let erows = max(track_prop(es, st, X_GRID_TEMPLATE_ROWS, ch, rgap), areas.rows);
    es.gt.resize(t0);
    let tcols = track_prop(es, st, X_GRID_TEMPLATE_COLUMNS, cw, cgap);
    let ecols = max(tcols, areas.cols);
    var dense = false;
    var by_col = false;
    let fv = sv(es, st, X_GRID_AUTO_FLOW);
    if fv.k == CV_KW { by_col = fv.s == W_COLUMN; dense = fv.s == W_DENSE; }
    else if fv.k == CV_STR { dense = true; by_col = es.strs[fv.s].len > 0 && es.units[es.strs[fv.s].start] as i64 == 'c'; }
    var c = es.boxes[b].first;
    while c >= 0 {
        if es.boxes[c].out < 3 {
            var g = GItem { box: c, c: -1, r: -1, cs: 1, rs: 1 };
            if !es.boxes[c].anon {
                let cst = es.boxes[c].st;
                let a, n = grid_span(es, cst, X_GRID_COLUMN_START, X_GRID_COLUMN_END, ecols, st, true);
                g.c = a; g.cs = n;
                let a2, n2 = grid_span(es, cst, X_GRID_ROW_START, X_GRID_ROW_END, erows, st, false);
                g.r = a2; g.rs = n2;
            }
            es.gi.push(g);
            var j = es.gi.len - 1;
            while j > gm && grid_order(es, es.gi[j - 1].box) > grid_order(es, es.gi[j].box) { let x = es.gi[j]; es.gi[j] = es.gi[j - 1]; es.gi[j - 1] = x; j -= 1; }
        }
        c = es.boxes[c].next;
    }
    var nc = max(ecols, 1);
    var nr = max(erows, 0);
    for i in gm..es.gi.len {
        let g = es.gi[i];
        if g.c >= 0 { nc = max(nc, g.c + g.cs); } else { nc = max(nc, g.cs); }
        if g.r >= 0 { nr = max(nr, g.r + g.rs); } else if by_col { nr = max(nr, g.rs); }
    }
    if by_col { nr = max(nr, 1); }
    // items locked to a major line
    for i in gm..es.gi.len {
        let g = es.gi[i];
        if !by_col && g.r >= 0 && g.c < 0 { var x: i64 = 0; while !grid_free(es, gm, x, g.r, g.cs, g.rs) { x += 1; } es.gi[i].c = x; nc = max(nc, x + g.cs); }
        if by_col && g.c >= 0 && g.r < 0 { var y: i64 = 0; while !grid_free(es, gm, g.c, y, g.cs, g.rs) { y += 1; } es.gi[i].r = y; nr = max(nr, y + g.rs); }
    }
    var maj: i64 = 0;
    var mnr: i64 = 0;
    for i in gm..es.gi.len {
        let g = es.gi[i];
        if g.c >= 0 && g.r >= 0 { continue; }
        if dense { maj = 0; mnr = 0; }
        var fixed = g.c;
        var sp = g.cs;
        var lim = nc;
        if by_col { fixed = g.r; sp = g.rs; lim = nr; }
        if fixed >= 0 {
            if fixed < mnr { maj += 1; }
            mnr = fixed;
            loop { if by_col { if grid_free(es, gm, maj, mnr, g.cs, g.rs) { break; } } else { if grid_free(es, gm, mnr, maj, g.cs, g.rs) { break; } } maj += 1; }
        } else {
            loop {
                if mnr + sp > lim { mnr = 0; maj += 1; }
                if by_col { if grid_free(es, gm, maj, mnr, g.cs, g.rs) { break; } } else { if grid_free(es, gm, mnr, maj, g.cs, g.rs) { break; } }
                mnr += 1;
            }
        }
        if by_col { es.gi[i].c = maj; es.gi[i].r = mnr; } else { es.gi[i].c = mnr; es.gi[i].r = maj; }
        mnr += sp;
    }
    for i in gm..es.gi.len { let g = es.gi[i]; nc = max(nc, g.c + g.cs); nr = max(nr, g.r + g.rs); }
    track_implicit(es, st, X_GRID_AUTO_COLUMNS, nc, t0, cw);
    let r0_ = es.gt.len;
    let _n = track_prop(es, st, X_GRID_TEMPLATE_ROWS, ch, rgap);
    track_implicit(es, st, X_GRID_AUTO_ROWS, nr, r0_, ch);
    return nc, nr;
}
fn grid_order(es: const Es&, b: i64) -> f64 { if es.boxes[b].anon { return 0.0; } return s_num(es, es.boxes[b].st, X_ORDER, 0.0); }

// ------------------------------------------------------------------- sizing
// What item g contributes along an axis: minimum and maximum.
recursive fn grid_contrib(es: Es&, g: GItem, rows: bool) -> f64, f64 {
    let x = es.boxes[g.box];
    if rows { return x.h + x.mt + x.mb, x.h + x.mt + x.mb; }
    let lo, hi = intrinsic(es, g.box);
    let m = x.ml + x.mr;
    return lo + m, hi + m;
}
recursive fn track_size(es: Es&, t0: i64, n: i64, gm: i64, ge: i64, rows: bool, avail: f64, gap: f64, stretch: bool) {
    for i in t0..t0 + n {
        let t = es.gt[i];
        var base = 0.0;
        var lim = 1.0e9;
        if t.mink == GK_PX { base = t.minv; }
        if t.maxk == GK_PX { lim = max(t.maxv, base); }
        es.gt[i].base = base;
        es.gt[i].limit = lim;
    }
    // growth limits that follow the content start unknown
    for i in t0..t0 + n { if es.gt[i].maxk >= GK_AUTO { es.gt[i].limit = -1.0; } }
    for i in gm..ge {
        let g = es.gi[i];
        var at = g.c;
        var sp = g.cs;
        if rows { at = g.r; sp = g.rs; }
        if sp != 1 { continue; }
        let t = es.gt[t0 + at];
        if t.mink == GK_PX && t.maxk <= GK_FR { continue; }
        let lo, hi = grid_contrib(es, g, rows);
        var mn = lo;
        if t.mink == GK_MAX { mn = hi; }
        if t.mink == GK_AUTO && !rows && !es.boxes[g.box].anon && s_kw(es, es.boxes[g.box].st, X_OVERFLOW_X) != W_VISIBLE && width_prop(es, g.box, X_WIDTH, -1.0) < 0.0 { mn = hedge(es, g.box); }
        if t.mink != GK_PX { es.gt[t0 + at].base = max(es.gt[t0 + at].base, mn); }
        if t.maxk == GK_MIN { es.gt[t0 + at].limit = max(es.gt[t0 + at].limit, lo); }
        else if t.maxk >= GK_AUTO { es.gt[t0 + at].limit = max(es.gt[t0 + at].limit, hi); }
    }
    for i in t0..t0 + n { if es.gt[i].limit < es.gt[i].base { es.gt[i].limit = es.gt[i].base; } }
    // spanning items
    for i in gm..ge {
        let g = es.gi[i];
        var at = g.c;
        var sp = g.cs;
        if rows { at = g.r; sp = g.rs; }
        if sp < 2 { continue; }
        let lo, hi = grid_contrib(es, g, rows);
        var sum = gap * ((sp - 1) as f64);
        var lims = sum;
        var flex_n: i64 = 0;
        var auto_n: i64 = 0;
        for k in at..at + sp {
            let t = es.gt[t0 + k];
            sum += t.base;
            lims += min(t.limit, 1.0e6);
            if t.maxk == GK_FR { flex_n += 1; }
            if t.mink != GK_PX { auto_n += 1; }
        }
        for k in at..at + sp {
            let t = es.gt[t0 + k];
            if t.mink == GK_PX { continue; }
            if flex_n > 0 { if t.maxk == GK_FR && lo > sum { es.gt[t0 + k].base += (lo - sum) / (flex_n as f64); } continue; }
            if lo > sum { es.gt[t0 + k].base += (lo - sum) / (auto_n as f64); }
            if hi > lims && t.maxk >= GK_AUTO { es.gt[t0 + k].limit += (hi - lims) / (auto_n as f64); }
            es.gt[t0 + k].limit = max(es.gt[t0 + k].limit, es.gt[t0 + k].base);
        }
    }
    let gaps = gap * (max(n - 1, 0) as f64);
    // grow to the limits
    if avail < 0.0 { for i in t0..t0 + n { if es.gt[i].maxk != GK_FR { es.gt[i].base = max(es.gt[i].base, es.gt[i].limit); } } }
    else {
        for round in 20 {
            var free = avail - gaps;
            var live: i64 = 0;
            for i in t0..t0 + n { free -= es.gt[i].base; if es.gt[i].maxk != GK_FR && es.gt[i].limit > es.gt[i].base + 0.001 { live += 1; } }
            if free <= 0.001 || live == 0 { break; }
            let each = free / (live as f64);
            for i in t0..t0 + n { let t = es.gt[i]; if t.maxk != GK_FR && t.limit > t.base + 0.001 { es.gt[i].base = min(t.limit, t.base + each); } }
        }
    }
    // flexible tracks
    var frs = 0.0;
    for i in t0..t0 + n { if es.gt[i].maxk == GK_FR { frs += es.gt[i].maxv; } }
    if frs > 0.0 {
        var fr = 0.0;
        if avail >= 0.0 { fr = fr_size(es, t0, n, avail - gaps); }
        else {
            for i in t0..t0 + n { let t = es.gt[i]; if t.maxk == GK_FR { fr = max(fr, t.base / max(t.maxv, 1.0)); } }
            for i in gm..ge {
                let g = es.gi[i];
                var at = g.c;
                var sp = g.cs;
                if rows { at = g.r; sp = g.rs; }
                var f = 0.0;
                var rest = gap * ((sp - 1) as f64);
                for k in at..at + sp { let t = es.gt[t0 + k]; if t.maxk == GK_FR { f += t.maxv; } else { rest += t.base; } }
                if f > 0.0 { let lo, hi = grid_contrib(es, g, rows); let _l = lo; fr = max(fr, (hi - rest) / max(f, 1.0)); }
            }
        }
        for i in t0..t0 + n { let t = es.gt[i]; if t.maxk == GK_FR { es.gt[i].base = max(t.base, fr * t.maxv); } }
    }
    // auto tracks share what is left
    if stretch && avail >= 0.0 {
        var free = avail - gaps;
        var autos: i64 = 0;
        for i in t0..t0 + n { free -= es.gt[i].base; if es.gt[i].maxk == GK_AUTO { autos += 1; } }
        if free > 0.0 && autos > 0 { for i in t0..t0 + n { if es.gt[i].maxk == GK_AUTO { es.gt[i].base += free / (autos as f64); } } }
    }
}
fn fr_size(es: const Es&, t0: i64, n: i64, space: f64) -> f64 {
    var fr = 1.0e9;
    for round in n + 1 {
        var left = space;
        var sum = 0.0;
        for i in t0..t0 + n {
            let t = es.gt[i];
            if t.maxk == GK_FR && t.base <= fr * t.maxv + 0.0001 { sum += t.maxv; } else { left -= t.base; }
        }
        if sum <= 0.0 { return 0.0; }
        let nf = max(0.0, left) / max(sum, 1.0);
        if nf >= fr - 0.0001 { return fr; }
        fr = nf;
    }
    return fr;
}
// Track positions from the sizes; returns the total.
fn track_positions(es: Es&, t0: i64, n: i64, avail: f64, gap: f64, how: i64) -> f64 {
    var sum = gap * (max(n - 1, 0) as f64);
    for i in t0..t0 + n { sum += es.gt[i].base; }
    var pos = 0.0;
    var step = 0.0;
    let free = avail - sum;
    if avail >= 0.0 {
        if how == W_CENTER { pos = free / 2.0; }
        else if how == W_END || how == W_FLEX_END || how == W_RIGHT { pos = free; }
        else if how == W_SPACE_BETWEEN && n > 1 && free > 0.0 { step = free / ((n - 1) as f64); }
        else if how == W_SPACE_AROUND && free > 0.0 { step = free / (n as f64); pos = step / 2.0; }
        else if how == W_SPACE_EVENLY && free > 0.0 { step = free / ((n + 1) as f64); pos = step; }
    }
    for i in t0..t0 + n { es.gt[i].pos = pos; pos += es.gt[i].base + gap + step; }
    return sum;
}
fn grid_stretches(k: i64) -> bool { return k == W_NORMAL || k == W_STRETCH || k < 0; }
recursive fn grid_intrinsic(es: Es&, b: i64) -> f64, f64 {
    let st = es.boxes[b].st;
    let t0 = es.gt.len;
    let gm = es.gi.len;
    let gap = s_len(es, st, X_COLUMN_GAP, 0.0);
    let nc, nr = grid_setup(es, b, -1.0, -1.0, gap, 0.0);
    let ge = es.gi.len;
    for i in gm..ge { box_edges(es, es.gi[i].box, 0.0); }
    let _r = nr;
    track_size(es, t0, nc, gm, ge, false, 0.0, gap, false);
    let lo = track_positions(es, t0, nc, -1.0, gap, W_NORMAL);
    track_size(es, t0, nc, gm, ge, false, -1.0, gap, false);
    let hi = track_positions(es, t0, nc, -1.0, gap, W_NORMAL);
    es.gt.resize(t0);
    es.gi.resize(gm);
    return lo, hi;
}
fn self_align(es: const Es&, b: i64, c: i64, own: i64, all: i64) -> i64 {
    var a = W_AUTO;
    if !es.boxes[c].anon { a = s_kw(es, es.boxes[c].st, own); }
    if a == W_AUTO || a < 0 { a = s_kw(es, es.boxes[b].st, all); }
    if a == W_NORMAL || a < 0 { a = W_STRETCH; }
    return a;
}
recursive fn lay_grid(es: Es&, b: i64, cw: f64, ch: f64) -> f64 {
    let st = es.boxes[b].st;
    let t0 = es.gt.len;
    let gm = es.gi.len;
    let cgap = s_len(es, st, X_COLUMN_GAP, cw);
    let rgap = s_len(es, st, X_ROW_GAP, max(ch, 0.0));
    let px = es.boxes[b].bl + es.boxes[b].pl;
    let py = es.boxes[b].bt + es.boxes[b].pt;
    let nc, nr = grid_setup(es, b, cw, ch, cgap, rgap);
    let ge = es.gi.len;
    for i in gm..ge { box_edges(es, es.gi[i].box, cw); }
    let jc = s_kw(es, st, X_JUSTIFY_CONTENT);
    let ac = s_kw(es, st, X_ALIGN_CONTENT);
    track_size(es, t0, nc, gm, ge, false, cw, cgap, grid_stretches(jc));
    let _w = track_positions(es, t0, nc, cw, cgap, jc);
    // widths, then natural heights
    for i in gm..ge {
        let g = es.gi[i];
        let aw = es.gt[t0 + g.c + g.cs - 1].pos + es.gt[t0 + g.c + g.cs - 1].base - es.gt[t0 + g.c].pos;
        box_edges(es, g.box, aw);
        let x = es.boxes[g.box];
        let la = margin_auto(es, g.box, X_MARGIN_LEFT);
        let ra = margin_auto(es, g.box, X_MARGIN_RIGHT);
        let js = self_align(es, b, g.box, X_JUSTIFY_SELF, X_JUSTIFY_ITEMS);
        let avail = aw - x.ml - x.mr;
        var w = width_prop(es, g.box, X_WIDTH, aw);
        if w < 0.0 && js == W_STRETCH && !la && !ra && !(x.kind == BX_REPL && x.ctl == CT_IMG) && width_keyword(es, g.box, avail) < 0.0 { w = clamp_w(es, g.box, avail, aw); }
        else { w = fit_width(es, g.box, aw, avail); }
        lay(es, g.box, w, -1.0, -1.0);
    }
    let rt = t0 + nc;
    track_size(es, rt, nr, gm, ge, true, ch, rgap, grid_stretches(ac));
    var room = ch;
    if room < 0.0 { let mh = min_content_height(es, b); if mh > 0.0 { track_size(es, rt, nr, gm, ge, true, -1.0, rgap, false); let natural = track_positions(es, rt, nr, -1.0, rgap, W_NORMAL); if mh > natural { track_size(es, rt, nr, gm, ge, true, mh, rgap, grid_stretches(ac)); room = mh; } } }
    let total = track_positions(es, rt, nr, room, rgap, ac);
    for i in gm..ge {
        let g = es.gi[i];
        let x0 = es.gt[t0 + g.c].pos;
        let y0 = es.gt[rt + g.r].pos;
        let aw = es.gt[t0 + g.c + g.cs - 1].pos + es.gt[t0 + g.c + g.cs - 1].base - x0;
        let ah = es.gt[rt + g.r + g.rs - 1].pos + es.gt[rt + g.r + g.rs - 1].base - y0;
        let x = es.boxes[g.box];
        let ta = margin_auto(es, g.box, X_MARGIN_TOP);
        let ba = margin_auto(es, g.box, X_MARGIN_BOTTOM);
        let al = self_align(es, b, g.box, X_ALIGN_SELF, X_ALIGN_ITEMS);
        let auto_h = x.anon || s_auto(es, x.st, X_HEIGHT);
        if auto_h && al == W_STRETCH && !ta && !ba && !(x.kind == BX_REPL && x.ctl == CT_IMG) {
            let want = clamp_h(es, g.box, ah - x.mt - x.mb, ah);
            if abs_f(want - x.h) > 0.001 { lay(es, g.box, x.w, want, ah); }
        } else if !x.anon && s_pct(es, x.st, X_HEIGHT) { lay(es, g.box, x.w, -1.0, ah); }
        let y = es.boxes[g.box];
        var cx = x0 + y.ml;
        var cy = y0 + y.mt;
        let rx = aw - y.w - y.ml - y.mr;
        let ry = ah - y.h - y.mt - y.mb;
        let la = margin_auto(es, g.box, X_MARGIN_LEFT);
        let ra = margin_auto(es, g.box, X_MARGIN_RIGHT);
        let js = self_align(es, b, g.box, X_JUSTIFY_SELF, X_JUSTIFY_ITEMS);
        if la && ra { cx += max(0.0, rx / 2.0); } else if la { cx += max(0.0, rx); }
        else if ra { cx += 0.0; }
        else if js == W_CENTER { cx += rx / 2.0; }
        else if js == W_END || js == W_FLEX_END || js == W_RIGHT || js == W_SELF_END { cx += rx; }
        if ta && ba { cy += max(0.0, ry / 2.0); } else if ta { cy += max(0.0, ry); }
        else if ba { cy += 0.0; }
        else if al == W_CENTER { cy += ry / 2.0; }
        else if al == W_END || al == W_FLEX_END || al == W_SELF_END { cy += ry; }
        es.boxes[g.box].x = px + cx;
        es.boxes[g.box].y = py + cy;
        if es.boxes[b].b0 < 0.0 && y.b0 >= 0.0 { es.boxes[b].b0 = py + cy + y.b0; es.boxes[b].b1 = es.boxes[b].b0; }
    }
    var c = es.boxes[b].first;
    while c >= 0 { if es.boxes[c].out >= 3 { es.boxes[c].sux = px; es.boxes[c].suy = py; } c = es.boxes[c].next; }
    es.gt.resize(t0);
    es.gi.resize(gm);
    return total;
}

// ------------------------------------------------------------------- tables
fn table_spacing(es: const Es&, b: i64) -> f64 {
    let st = es.boxes[b].st;
    if s_kw(es, st, X_BORDER_COLLAPSE) == W_COLLAPSE { return 0.0; }
    return s_px(es, st, X_BORDER_SPACING);
}
// Push the table's cells (es.gi) and row boxes (es.gocc); returns the number
// of columns.
fn table_setup(es: Es&, b: i64) -> i64 {
    let gm = es.gi.len;
    let rm = es.gocc.len;
    for pass in 3 {
        var c = es.boxes[b].first;
        while c >= 0 {
            let x = es.boxes[c];
            var grp: i64 = 1;
            if x.kind == BX_GROUP && !x.anon { let d = s_kw(es, x.st, X_DISPLAY); if d == W_TABLE_HEADER_GROUP { grp = 0; } else if d == W_TABLE_FOOTER_GROUP { grp = 2; } }
            if grp == pass && x.out < 3 {
                if x.kind == BX_ROW { es.gocc.push(c); }
                else if x.kind == BX_GROUP {
                    var r = x.first;
                    while r >= 0 { if es.boxes[r].kind == BX_ROW { es.gocc.push(r); } r = es.boxes[r].next; }
                }
            }
            c = x.next;
        }
    }
    let nr = es.gocc.len - rm;
    var nc: i64 = 0;
    for r in nr {
        var at: i64 = 0;
        var c = es.boxes[es.gocc[rm + r]].first;
        while c >= 0 {
            let x = es.boxes[c];
            if x.out < 3 {
                var rs = min(x.rspan, nr - r);
                while !grid_free(es, gm, at, r, x.cspan, rs) { at += 1; }
                es.gi.push(GItem { box: c, c: at, r: r, cs: x.cspan, rs: rs });
                at += x.cspan;
                nc = max(nc, at);
            }
            c = x.next;
        }
    }
    return nc;
}
fn cell_edges(es: Es&, b: i64, cell: i64, cw: f64) {
    box_edges(es, cell, cw);
    if s_kw(es, es.boxes[b].st, X_BORDER_COLLAPSE) == W_COLLAPSE {
        es.boxes[cell].bl /= 2.0; es.boxes[cell].br /= 2.0; es.boxes[cell].bt /= 2.0; es.boxes[cell].bb /= 2.0;
    }
}
// Minimum and maximum column widths into es.gt[t0..]: base, limit; mink 1
// marks a column with a given width, minv its percentage.
recursive fn table_columns(es: Es&, b: i64, gm: i64, ge: i64, nc: i64, sp: f64) {
    let t0 = es.gt.len;
    for i in nc { es.gt.push(GTrack { mink: 0, minv: 0.0, maxk: 0, maxv: 0.0 }); }
    for pass in 2 {
        for i in gm..ge {
            let g = es.gi[i];
            if (g.cs > 1) != (pass == 1) { continue; }
            cell_edges(es, b, g.box, 0.0);
            let lo, hi = intrinsic(es, g.box);
            if g.cs == 1 {
                let t = t0 + g.c;
                es.gt[t].base = max(es.gt[t].base, lo);
                if !es.boxes[g.box].anon && s_pct(es, es.boxes[g.box].st, X_WIDTH) { es.gt[t].minv = max(es.gt[t].minv, sv(es, es.boxes[g.box].st, X_WIDTH).b); es.gt[t].limit = max(es.gt[t].limit, hi); }
                else if width_prop(es, g.box, X_WIDTH, -1.0) >= 0.0 { es.gt[t].mink = 1; es.gt[t].limit = max(es.gt[t].limit, max(lo, hi)); }
                else { es.gt[t].limit = max(es.gt[t].limit, hi); }
            } else {
                var a = sp * ((g.cs - 1) as f64);
                var z = a;
                for k in g.c..g.c + g.cs { a += es.gt[t0 + k].base; z += es.gt[t0 + k].limit; }
                for k in g.c..g.c + g.cs {
                    var share = 1.0 / (g.cs as f64);
                    if z > 0.0 && es.gt[t0 + k].limit > 0.0 { share = es.gt[t0 + k].limit / z; }
                    if lo > a { es.gt[t0 + k].base += (lo - a) * share; }
                    if hi > z { es.gt[t0 + k].limit += (hi - z) * share; }
                }
            }
        }
    }
    for i in t0..t0 + nc { es.gt[i].limit = max(es.gt[i].limit, es.gt[i].base); }
}
recursive fn table_intrinsic(es: Es&, b: i64) -> f64, f64 {
    let gm = es.gi.len;
    let rm = es.gocc.len;
    let t0 = es.gt.len;
    let sp = table_spacing(es, b);
    let nc = table_setup(es, b);
    table_columns(es, b, gm, es.gi.len, nc, sp);
    var lo = sp * ((nc + 1) as f64);
    var hi = lo;
    if nc == 0 { lo = 0.0; hi = 0.0; }
    for i in t0..t0 + nc { lo += es.gt[i].base; hi += es.gt[i].limit; }
    var c = es.boxes[b].first;
    while c >= 0 { if is_caption(es, c) { box_edges(es, c, 0.0); let a, z = intrinsic(es, c); let _z = z; lo = max(lo, a); hi = max(hi, a); } c = es.boxes[c].next; }
    es.gi.resize(gm);
    es.gocc.resize(rm);
    es.gt.resize(t0);
    return lo, hi;
}
// Share `avail` among columns es.gt[t0..t0+nc] (final widths in maxv).
fn table_widths(es: Es&, t0: i64, nc: i64, avail: f64) {
    var mins = 0.0;
    var maxs = 0.0;
    var left = avail;
    for i in t0..t0 + nc {
        if es.gt[i].minv > 0.0 {
            let w = max(es.gt[i].base, es.gt[i].minv * avail / 100.0);
            es.gt[i].base = w;
            es.gt[i].limit = w;
            es.gt[i].mink = 1;
        }
        mins += es.gt[i].base;
        maxs += es.gt[i].limit;
    }
    if maxs <= left {
        var flex = 0.0;
        var n_flex: i64 = 0;
        for i in t0..t0 + nc { if es.gt[i].mink == 0 { flex += es.gt[i].limit; n_flex += 1; } }
        let extra = left - maxs;
        for i in t0..t0 + nc {
            let t = es.gt[i];
            var w = t.limit;
            if n_flex > 0 { if t.mink == 0 { if flex > 0.0 { w += extra * t.limit / flex; } else { w += extra / (n_flex as f64); } } }
            else if maxs > 0.0 { w += extra * t.limit / maxs; }
            else { w += extra / (nc as f64); }
            es.gt[i].maxv = w;
        }
        return;
    }
    let k = maxs - mins;
    for i in t0..t0 + nc {
        let t = es.gt[i];
        var w = t.base;
        if left > mins && k > 0.0 { w += (t.limit - t.base) * (left - mins) / k; }
        es.gt[i].maxv = w;
    }
}
recursive fn lay_table(es: Es&, b: i64, cw: f64, ch: f64) -> f64 {
    let gm = es.gi.len;
    let rm = es.gocc.len;
    let t0 = es.gt.len;
    let sp = table_spacing(es, b);
    let px = es.boxes[b].bl + es.boxes[b].pl;
    let py = es.boxes[b].bt + es.boxes[b].pt;
    let st = es.boxes[b].st;
    let nc = table_setup(es, b);
    let ge = es.gi.len;
    let nr = es.gocc.len - rm;
    let inner = max(0.0, cw - sp * ((nc + 1) as f64));
    if s_kw(es, st, X_TABLE_LAYOUT) == W_FIXED && !es.boxes[b].anon && !s_auto(es, st, X_WIDTH) {
        for i in nc { es.gt.push(GTrack { mink: 0, minv: 0.0, maxk: 0, maxv: -1.0 }); }
        var left = inner;
        var open_n = nc;
        for i in gm..ge {
            let g = es.gi[i];
            if g.r != 0 { continue; }
            cell_edges(es, b, g.box, cw);
            let w = width_prop(es, g.box, X_WIDTH, cw);
            if w >= 0.0 { for k in g.c..g.c + g.cs { es.gt[t0 + k].maxv = w / (g.cs as f64); left -= w / (g.cs as f64); open_n -= 1; } }
        }
        for i in t0..t0 + nc { if es.gt[i].maxv < 0.0 { es.gt[i].maxv = max(0.0, left) / (max(open_n, 1) as f64); } }
        if open_n == 0 && left > 0.0 { for i in t0..t0 + nc { es.gt[i].maxv += left / (nc as f64); } }
    } else {
        table_columns(es, b, gm, ge, nc, sp);
        table_widths(es, t0, nc, inner);
    }
    var x = sp;
    for i in t0..t0 + nc { es.gt[i].pos = x; x += es.gt[i].maxv + sp; }
    // captions above
    var top = 0.0;
    var below = false;
    var c = es.boxes[b].first;
    while c >= 0 {
        if is_caption(es, c) {
            box_edges(es, c, cw);
            let w = block_width(es, c, cw);
            lay(es, c, w, -1.0, -1.0);
            if s_kw(es, es.boxes[c].st, X_CAPTION_SIDE) == W_BOTTOM { below = true; }
            else { es.boxes[c].x = px + es.boxes[c].ml; es.boxes[c].y = py + top + es.boxes[c].mt; top += es.boxes[c].h + es.boxes[c].mt + es.boxes[c].mb; }
        }
        c = es.boxes[c].next;
    }
    // row heights: es.gt[rt + r].base
    let rt = es.gt.len;
    for r in nr {
        var h = 0.0;
        let row = es.gocc[rm + r];
        if !es.boxes[row].anon { let st2 = es.boxes[row].st; if !s_auto(es, st2, X_HEIGHT) && !s_pct(es, st2, X_HEIGHT) { h = s_len(es, st2, X_HEIGHT, 0.0); } }
        es.gt.push(GTrack { mink: 0, minv: 0.0, maxk: 0, maxv: 0.0, base: h });
    }
    for i in gm..ge {
        let g = es.gi[i];
        cell_edges(es, b, g.box, cw);
        var w = sp * ((g.cs - 1) as f64);
        for k in g.c..g.c + g.cs { w += es.gt[t0 + k].maxv; }
        es.boxes[g.box].lw = -1.0;
        lay(es, g.box, w, -1.0, -1.0);
        es.boxes[g.box].lw = -1.0;
        if g.rs == 1 {
            let q = es.boxes[g.box];
            let va = s_kw(es, q.st, X_VERTICAL_ALIGN);
            if !q.anon && va == W_BASELINE && q.b0 >= 0.0 { es.gt[rt + g.r].minv = max(es.gt[rt + g.r].minv, q.b0); es.gt[rt + g.r].maxv = max(es.gt[rt + g.r].maxv, q.h - q.b0); }
            es.gt[rt + g.r].base = max(es.gt[rt + g.r].base, q.h);
        }
    }
    for r in nr { es.gt[rt + r].base = max(es.gt[rt + r].base, es.gt[rt + r].minv + es.gt[rt + r].maxv); }
    for i in gm..ge {
        let g = es.gi[i];
        if g.rs < 2 { continue; }
        var sum = sp * ((g.rs - 1) as f64);
        for k in g.r..g.r + g.rs { sum += es.gt[rt + k].base; }
        if es.boxes[g.box].h > sum { es.gt[rt + g.r + g.rs - 1].base += es.boxes[g.box].h - sum; }
    }
    var total = top + sp * ((nr + 1) as f64);
    if nr == 0 { total = top; }
    for r in nr { total += es.gt[rt + r].base; }
    if ch > total && nr > 0 {
        let extra = (ch - total) / (nr as f64);
        for r in nr { es.gt[rt + r].base += extra; }
        total = ch;
    }
    var y = top + sp;
    for r in nr { es.gt[rt + r].pos = y; y += es.gt[rt + r].base + sp; }
    // place groups, rows and cells
    var gy = 0.0;
    var grp: i64 = -1;
    for r in nr {
        let row = es.gocc[rm + r];
        let par = es.boxes[row].parent;
        let rw = max(0.0, cw - 2.0 * sp);
        let ry = es.gt[rt + r].pos;
        es.boxes[row].w = rw;
        es.boxes[row].h = es.gt[rt + r].base;
        if par == b { es.boxes[row].x = px + sp; es.boxes[row].y = py + ry; }
        else {
            if par != grp { grp = par; gy = ry; es.boxes[par].x = px + sp; es.boxes[par].y = py + ry; es.boxes[par].w = rw; }
            es.boxes[row].x = 0.0;
            es.boxes[row].y = ry - gy;
            es.boxes[par].h = ry - gy + es.gt[rt + r].base;
        }
    }
    for i in gm..ge {
        let g = es.gi[i];
        var h = sp * ((g.rs - 1) as f64);
        for k in g.r..g.r + g.rs { h += es.gt[rt + k].base; }
        let q = es.boxes[g.box];
        var shift = 0.0;
        if !q.anon {
            let va = s_kw(es, q.st, X_VERTICAL_ALIGN);
            if va == W_MIDDLE { shift = (h - q.h) / 2.0; }
            else if va == W_BOTTOM { shift = h - q.h; }
            else if va == W_BASELINE && q.b0 >= 0.0 && g.rs == 1 { shift = max(0.0, es.gt[rt + g.r].minv - q.b0); }
        }
        es.boxes[g.box].cdy = max(0.0, shift);
        if q.b0 >= 0.0 {
            es.boxes[g.box].b0 = q.b0 + max(0.0, shift);
            if es.boxes[b].b0 < 0.0 && g.r == 0 { es.boxes[b].b0 = py + es.gt[rt].pos + es.boxes[g.box].b0; es.boxes[b].b1 = es.boxes[b].b0; }
        }
        es.boxes[g.box].h = h;
        es.boxes[g.box].x = es.gt[t0 + g.c].pos - sp;
        es.boxes[g.box].y = 0.0;
    }
    if below {
        c = es.boxes[b].first;
        while c >= 0 {
            if is_caption(es, c) && s_kw(es, es.boxes[c].st, X_CAPTION_SIDE) == W_BOTTOM { es.boxes[c].x = px + es.boxes[c].ml; es.boxes[c].y = py + total + es.boxes[c].mt; total += es.boxes[c].h + es.boxes[c].mt + es.boxes[c].mb; }
            c = es.boxes[c].next;
        }
    }
    es.gi.resize(gm);
    es.gocc.resize(rm);
    es.gt.resize(t0);
    return total;
}
