// Grid and table layout.
import ks_layout;

const GK_PX: i64 = 0; const GK_FR: i64 = 1; const GK_AUTO: i64 = 2; const GK_MIN: i64 = 3; const GK_MAX: i64 = 4;
const GT_INF: f64 = 1.0e9;      // a growth limit yet unknown
const GRID_ANY: i64 = -100000;  // a place yet unknown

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
    if t.t == VT_FUNC && css_is_math(es, t.s) {
        if avail < 0.0 { for i in t.lo..t.hi { if es.units[i] as i64 == '%' { return GK_AUTO, 0.0; } } }
        return GK_PX, max(0.0, css_calc_tok(es, t, fs, max(avail, 0.0)));
    }
    return GK_AUTO, 0.0;
}
fn track_fixed(t: GTrack) -> f64 {
    if t.maxk == GK_PX { return max(t.maxv, t.minv); }
    if t.mink == GK_PX { return t.minv; }
    return 0.0;
}
fn track_new(k: i64, v: f64) -> GTrack {
    var g = GTrack { mink: k, minv: v, maxk: k, maxv: v };
    if k == GK_FR { g.mink = GK_AUTO; g.minv = 0.0; }
    return g;
}
fn track_is_auto_repeat(es: const Es&, t: VTok) -> bool {
    if t.t != VT_FUNC || !str_eq_ascii(es, t.s, "repeat") { return false; }
    var p = t.lo;
    while p < t.hi && is_css_space(es.units[p] as i64) { p += 1; }
    return p < t.hi && (es.units[p] as i64 == 'a' || es.units[p] as i64 == 'A');
}
// Append the tracks in es.units[lo..hi] to es.gt, an automatic repetition
// `autos` times; and, when es.gn_at says where the tracks start, the lines'
// names to es.gn.
recursive fn track_list(es: Es&, lo: i64, hi: i64, fs: f64, avail: f64, autos: i64) {
    let mark = es.vt.len;
    css_tokens(es, lo, hi);
    let end = es.vt.len;
    var i = mark;
    while i < end {
        let t = es.vt[i];
        i += 1;
        if t.t == VT_CHAR {
            // [line names]
            if t.s == '[' {
                while i < end && !(es.vt[i].t == VT_CHAR && es.vt[i].s == ']') {
                    let w = es.vt[i];
                    if es.gn_at >= 0 && w.t == VT_IDENT {
                        let a = atom_units(es, es.units[w.lo..w.hi]);
                        es.gn.push(GName { col: es.gn_col, line: es.gt.len - es.gn_at, name: a });
                    }
                    i += 1;
                }
                i += 1;
            }
            continue;
        }
        if t.t == VT_IDENT && (str_eq_ascii(es, t.s, "subgrid") || str_eq_ascii(es, t.s, "masonry")) { continue; }
        if t.t == VT_FUNC && str_eq_ascii(es, t.s, "repeat") {
            var p = t.lo;
            while p < t.hi && es.units[p] as i64 != ',' { p += 1; }
            let m2 = es.vt.len;
            css_tokens(es, t.lo, p);
            var n: i64 = 1;
            var fit = false;
            if es.vt.len > m2 {
                let c = es.vt[m2];
                if c.t == VT_NUM { n = c.a as! i64; }
                else if c.t == VT_IDENT { n = autos; fit = str_eq_ascii(es, c.s, "auto-fit"); }
            }
            es.vt.resize(m2);
            n = min(max(n, 0), 1000);
            let g0 = es.gt.len;
            for r in n { if es.gt.len - g0 < 3000 { track_list(es, p + 1, t.hi, fs, avail, 0); } }
            if fit { for j in g0..es.gt.len { es.gt[j].afit = true; } }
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
        if t.t == VT_FUNC && str_eq_ascii(es, t.s, "fit-content") {
            let m2 = es.vt.len;
            css_tokens(es, t.lo, t.hi);
            var g = GTrack { mink: GK_AUTO, minv: 0.0, maxk: GK_MAX, maxv: 0.0 };
            if es.vt.len > m2 { let x = es.vt[m2]; let k, v = track_breadth(es, x, fs, avail); if k == GK_PX { g.fit = v; } }
            es.vt.resize(m2);
            es.gt.push(g);
            continue;
        }
        let k, v = track_breadth(es, t, fs, avail);
        es.gt.push(track_new(k, v));
    }
    es.vt.resize(mark);
}
// How many times the automatic repetition in a track list fits in `room`, or
// is needed to fill it.
fn track_autos(es: Es&, lo: i64, hi: i64, fs: f64, avail: f64, gap: f64, room: f64, fill: bool) -> i64 {
    let mark = es.vt.len;
    css_tokens(es, lo, hi);
    var rep = VTok { t: 0 };
    for i in mark..es.vt.len { let t = es.vt[i]; if track_is_auto_repeat(es, t) { rep = t; } }
    es.vt.resize(mark);
    if rep.t == 0 || room < 0.0 { return 1; }
    let at = es.gn_at;
    es.gn_at = -1;
    let g0 = es.gt.len;
    track_list(es, lo, hi, fs, avail, 0);
    var rest = 0.0;
    for i in g0..es.gt.len { rest += track_fixed(es.gt[i]); }
    let nrest = es.gt.len - g0;
    es.gt.resize(g0);
    var p = rep.lo;
    while p < rep.hi && es.units[p] as i64 != ',' { p += 1; }
    track_list(es, p + 1, rep.hi, fs, avail, 0);
    var each = 0.0;
    for i in g0..es.gt.len { each += max(1.0, track_fixed(es.gt[i])); }
    let neach = es.gt.len - g0;
    es.gt.resize(g0);
    es.gn_at = at;
    if neach == 0 { return 1; }
    let q = (room + gap - rest - gap * (nrest as f64)) / (each + gap * (neach as f64));
    var n: i64 = 0;
    if fill { n = -floor(-(q - 0.0001)) as! i64; } else { n = floor(q + 0.0001) as! i64; }
    return min(max(n, 1), 1000);
}
// Tracks of property p of style st; returns how many.
fn track_prop(es: Es&, st: i64, p: i64, avail: f64, autos: i64) -> i64 {
    let v = sv(es, st, p);
    let g0 = es.gt.len;
    if v.k == CV_STR { let s = es.strs[v.s]; track_list(es, s.start, s.start + s.len, fs_for(es, st), avail, autos); }
    else if v.k == CV_KW && v.s != W_NONE && !str_eq_ascii(es, v.s, "subgrid") { var k = GK_AUTO; if v.s == W_MIN_CONTENT { k = GK_MIN; } else if v.s == W_MAX_CONTENT { k = GK_MAX; } es.gt.push(track_new(k, 0.0)); }
    return es.gt.len - g0;
}
// The repetitions of grid b's template along an axis, `size` long or -1.
fn grid_autos(es: Es&, b: i64, rows: bool, size: f64, gap: f64) -> i64 {
    let st = es.boxes[b].st;
    var p = X_GRID_TEMPLATE_COLUMNS;
    if rows { p = X_GRID_TEMPLATE_ROWS; }
    let v = sv(es, st, p);
    if v.k != CV_STR { return 1; }
    let s = es.strs[v.s];
    var has = false;
    for i in s.len { if s.len - i > 6 && es.units[s.start + i] as i64 == 'a' && es.units[s.start + i + 4] as i64 == '-' && es.units[s.start + i + 5] as i64 == 'f' { has = true; } }
    if !has { return 1; }
    var room = size;
    var fill = false;
    if room < 0.0 {
        var mx = -1.0;
        var mn = -1.0;
        var e = 0.0;
        if rows { mx = height_prop(es, b, X_MAX_HEIGHT, -1.0); mn = height_prop(es, b, X_MIN_HEIGHT, -1.0); e = vedge(es, b); }
        else { mx = width_prop(es, b, X_MAX_WIDTH, -1.0); mn = width_prop(es, b, X_MIN_WIDTH, -1.0); e = hedge(es, b); }
        if mx >= 0.0 { room = max(0.0, max(mx, mn) - e); }
        else if mn >= 0.0 { room = max(0.0, mn - e); fill = true; }
    }
    return track_autos(es, s.start, s.start + s.len, fs_for(es, st), size, gap, room, fill);
}
// All the tracks of an axis: `before` implicit ones, the template's, and as
// many after them as it takes to make n.
fn grid_tracks(es: Es&, st: i64, rows: bool, size: f64, autos: i64, before: i64, n: i64) {
    var p = X_GRID_TEMPLATE_COLUMNS;
    var q = X_GRID_AUTO_COLUMNS;
    if rows { p = X_GRID_TEMPLATE_ROWS; q = X_GRID_AUTO_ROWS; }
    let g0 = es.gt.len;
    var m = track_prop(es, st, q, size, 1);
    if m == 0 { es.gt.push(track_new(GK_AUTO, 0.0)); m = 1; }
    // the pattern is kept at the start for now
    for i in before { let g = es.gt[g0 + (m - 1 - (before - 1 - i) % m)]; es.gt.push(g); }
    let _t = track_prop(es, st, p, size, autos);
    var k: i64 = 0;
    while es.gt.len - g0 - m < n { let g = es.gt[g0 + k % m]; es.gt.push(g); k += 1; }
    for i in n { es.gt[g0 + i] = es.gt[g0 + m + i]; }
    es.gt.resize(g0 + n);
}

// ---------------------------------------------------------------- placement
// The template areas: pushes their lines' names to es.gn; returns how many
// columns and rows they take.
fn grid_areas(es: Es&, st: i64) -> i64, i64 {
    var cols: i64 = 0;
    var rows: i64 = 0;
    let v = sv(es, st, X_GRID_TEMPLATE_AREAS);
    if v.k != CV_STR { return 0, 0; }
    let mark = es.vt.len;
    es.gar.clear();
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
            if es.units[row.start + e0] as i64 != '.' {
                let a = atom_units(es, es.units[(row.start + e0)..(row.start + p)]);
                var k: i64 = 0;
                while k < es.gar.len && es.gar[k].name != a { k += 1; }
                if k == es.gar.len { es.gar.push(GArea { name: a, c0: c, c1: c, r0: rows, r1: rows }); }
                es.gar[k].c1 = max(es.gar[k].c1, c + 1);
                es.gar[k].r1 = rows + 1;
            }
            c += 1;
        }
        cols = max(cols, c);
        rows += 1;
    }
    es.vt.resize(mark);
    for k in es.gar.len {
        let a = es.gar[k];
        let s0 = grid_name_side(es, a.name, false);
        let s1 = grid_name_side(es, a.name, true);
        es.gn.push(GName { col: true, line: a.c0, name: s0, area: true });
        es.gn.push(GName { col: true, line: a.c1, name: s1, area: true });
        es.gn.push(GName { col: false, line: a.r0, name: s0, area: true });
        es.gn.push(GName { col: false, line: a.r1, name: s1, area: true });
    }
    return cols, rows;
}
fn grid_name_side(es: Es&, name: i64, end: bool) -> i64 {
    let u0 = es.units.len;
    units_add(es, name);
    if end { units_ascii(es, "-end"); } else { units_ascii(es, "-start"); }
    let s = str_from_tail(es, u0);
    return intern(es, s);
}
fn grid_has_name(es: const Es&, nm: i64, col: bool, name: i64, line: i64) -> bool {
    for i in nm..es.gn.len { let g = es.gn[i]; if g.col == col && g.line == line && g.name == name { return true; } }
    return false;
}
// The k-th line called `name` of the n + 1 there are; all that come after
// them, or before for a negative k, have it too.
fn grid_nth(es: const Es&, nm: i64, col: bool, name: i64, k: i64, n: i64) -> i64 {
    var left = k;
    if k > 0 {
        for l in n + 1 { if grid_has_name(es, nm, col, name, l) { left -= 1; if left == 0 { return l; } } }
        return n + left;
    }
    left = -k;
    var l = n;
    while l >= 0 { if grid_has_name(es, nm, col, name, l) { left -= 1; if left == 0 { return l; } } l -= 1; }
    return -left;
}
// A grid line value: kind 0 auto, 1 line v, 2 a span of v (of lines named).
fn grid_line(es: Es&, st: i64, p: i64, n: i64, nm: i64, col: bool, is_end: bool) -> i64, i64, i64 {
    let v = sv(es, st, p);
    var span = false;
    var num: i64 = 0;
    var name: i64 = -1;
    if v.k == CV_KW { if v.s == W_AUTO { return 0, 0, -1; } if v.s == W_SPAN { span = true; } else { name = v.s; } }
    else if v.k == CV_NUM { num = v.a as! i64; }
    else if v.k == CV_STR {
        let mark = es.vt.len;
        let s = es.strs[v.s];
        css_tokens(es, s.start, s.start + s.len);
        for i in mark..es.vt.len {
            let t = es.vt[i];
            if t.t == VT_IDENT && t.s == W_SPAN { span = true; }
            else if t.t == VT_NUM { num = t.a as! i64; }
            else if t.t == VT_FUNC { let x = css_calc_tok(es, t, 16.0, 0.0); num = floor(x + 0.5) as! i64; }
            else if t.t == VT_IDENT { if t.s == W_AUTO && es.vt.len == mark + 1 { es.vt.resize(mark); return 0, 0, -1; } let a = atom_units(es, es.units[t.lo..t.hi]); name = a; }
        }
        es.vt.resize(mark);
    }
    else { return 0, 0, -1; }
    num = min(max(num, -10000), 10000);
    if span { return 2, max(num, 1), name; }
    if name >= 0 && num == 0 {
        // an area's own line comes first
        let full = grid_name_side(es, name, is_end);
        for l in n + 1 { if grid_has_name(es, nm, col, full, l) { return 1, l, -1; } }
        return 1, grid_nth(es, nm, col, name, 1, n), -1;
    }
    if name >= 0 { return 1, grid_nth(es, nm, col, name, num, n), -1; }
    if num > 0 { return 1, num - 1, -1; }
    if num < 0 { return 1, n + 1 + num, -1; }
    return 0, 0, -1;
}
// Position (or GRID_ANY) and span along one axis.
fn grid_span(es: Es&, st: i64, p0: i64, p1: i64, n: i64, nm: i64, col: bool) -> i64, i64 {
    let k0, v0, n0 = grid_line(es, st, p0, n, nm, col, false);
    let k1, v1, n1 = grid_line(es, st, p1, n, nm, col, true);
    if k0 == 1 && k1 == 1 { if v0 == v1 { return v0, 1; } return min(v0, v1), max(v0, v1) - min(v0, v1); }
    if k0 == 1 {
        if k1 != 2 { return v0, 1; }
        if n1 < 0 { return v0, v1; }
        var l = v0;
        var left = v1;
        while left > 0 && l < v0 + 10000 { l += 1; if l > n || grid_has_name(es, nm, col, n1, l) { left -= 1; } }
        return v0, l - v0;
    }
    if k1 == 1 {
        if k0 != 2 { return v1 - 1, 1; }
        if n0 < 0 { return v1 - v0, v0; }
        var l = v1;
        var left = v0;
        while left > 0 && l > v1 - 10000 { l -= 1; if l < 0 || grid_has_name(es, nm, col, n0, l) { left -= 1; } }
        return l, v1 - l;
    }
    if k0 == 2 { if n0 >= 0 { return GRID_ANY, 1; } return GRID_ANY, v0; }
    if k1 == 2 { if n1 >= 0 { return GRID_ANY, 1; } return GRID_ANY, v1; }
    return GRID_ANY, 1;
}
fn grid_free(es: const Es&, gm: i64, c: i64, r: i64, cs: i64, rs: i64) -> bool {
    for i in gm..es.gi.len {
        let g = es.gi[i];
        if g.c < 0 || g.r < 0 { continue; }
        if g.c < c + cs && c < g.c + g.cs && g.r < r + rs && r < g.r + g.rs { return false; }
    }
    return true;
}
// A grid laid out on es.gt (columns, then rows) and es.gi, with the lines'
// names in es.gn: how many columns and rows, how many of them come before the
// explicit ones and how many those are, and the repetitions in the template.
struct GridS { t0: i64, gm: i64, nm: i64, nc: i64 = 1, nr: i64 = 0, oc: i64 = 0, orw: i64 = 0, ec: i64 = 0, er: i64 = 0, ac: i64 = 1, ar: i64 = 1 }
fn grid_setup(es: Es&, b: i64, cw: f64, ch: f64, cgap: f64, rgap: f64) -> GridS {
    let st = es.boxes[b].st;
    var s = GridS { t0: es.gt.len, gm: es.gi.len, nm: es.gn.len };
    let gm = s.gm;
    s.ac = grid_autos(es, b, false, cw, cgap);
    s.ar = grid_autos(es, b, true, ch, rgap);
    let acols, arows = grid_areas(es, st);
    es.gn_at = s.t0;
    es.gn_col = true;
    let tcols = track_prop(es, st, X_GRID_TEMPLATE_COLUMNS, cw, s.ac);
    es.gt.resize(s.t0);
    es.gn_col = false;
    let trows = track_prop(es, st, X_GRID_TEMPLATE_ROWS, ch, s.ar);
    es.gt.resize(s.t0);
    es.gn_at = -1;
    s.ec = max(tcols, acols);
    s.er = max(trows, arows);
    var dense = false;
    var by_col = false;
    let fv = sv(es, st, X_GRID_AUTO_FLOW);
    if fv.k == CV_KW { by_col = fv.s == W_COLUMN; dense = fv.s == W_DENSE; }
    else if fv.k == CV_STR { dense = true; by_col = es.strs[fv.s].len > 0 && es.units[es.strs[fv.s].start] as i64 == 'c'; }
    var c = es.boxes[b].first;
    while c >= 0 {
        if es.boxes[c].out < 3 {
            var g = GItem { box: c, c: GRID_ANY, r: GRID_ANY, cs: 1, rs: 1 };
            if !es.boxes[c].anon {
                let cst = es.boxes[c].st;
                let a, n = grid_span(es, cst, X_GRID_COLUMN_START, X_GRID_COLUMN_END, s.ec, s.nm, true);
                g.c = a; g.cs = n;
                let a2, n2 = grid_span(es, cst, X_GRID_ROW_START, X_GRID_ROW_END, s.er, s.nm, false);
                g.r = a2; g.rs = n2;
                if g.c != GRID_ANY { s.oc = max(s.oc, -g.c); }
                if g.r != GRID_ANY { s.orw = max(s.orw, -g.r); }
            }
            es.gi.push(g);
        }
        c = es.boxes[c].next;
    }
    var nc = max(s.ec + s.oc, 1);
    var nr = s.er + s.orw;
    for i in gm..es.gi.len {
        if es.gi[i].c != GRID_ANY { es.gi[i].c += s.oc; }
        if es.gi[i].r != GRID_ANY { es.gi[i].r += s.orw; }
        let g = es.gi[i];
        if g.c >= 0 { nc = max(nc, g.c + g.cs); } else if !by_col || g.r < 0 { nc = max(nc, g.cs); }
        if g.r >= 0 { nr = max(nr, g.r + g.rs); } else if by_col { nr = max(nr, g.rs); }
    }
    if by_col { nr = max(nr, 1); }
    // items locked to a major line
    for i in gm..es.gi.len {
        let g = es.gi[i];
        var x: i64 = 0;
        if !by_col && g.r >= 0 && g.c < 0 {
            if !dense { for j in gm..i { let o = es.gi[j]; if o.locked && o.r == g.r { x = max(x, o.c + o.cs); } } }
            while !grid_free(es, gm, x, g.r, g.cs, g.rs) { x += 1; }
            es.gi[i].c = x;
            es.gi[i].locked = true;
            nc = max(nc, x + g.cs);
        }
        if by_col && g.c >= 0 && g.r < 0 {
            if !dense { for j in gm..i { let o = es.gi[j]; if o.locked && o.c == g.c { x = max(x, o.r + o.rs); } } }
            while !grid_free(es, gm, g.c, x, g.cs, g.rs) { x += 1; }
            es.gi[i].r = x;
            es.gi[i].locked = true;
            nr = max(nr, x + g.rs);
        }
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
    s.nc = nc;
    s.nr = nr;
    grid_tracks(es, st, false, cw, s.ac, s.oc, nc);
    grid_tracks(es, st, true, ch, s.ar, s.orw, nr);
    // auto-fit tracks with nothing in them collapse
    for i in nc { if es.gt[s.t0 + i].afit { var used = false; for j in gm..es.gi.len { let g = es.gi[j]; if i >= g.c && i < g.c + g.cs { used = true; } } if !used { track_collapse(es, s.t0 + i); } } }
    for i in nr { if es.gt[s.t0 + nc + i].afit { var used = false; for j in gm..es.gi.len { let g = es.gi[j]; if i >= g.r && i < g.r + g.rs { used = true; } } if !used { track_collapse(es, s.t0 + nc + i); } } }
    return s;
}
fn track_collapse(es: Es&, t: i64) { es.gt[t] = GTrack { mink: GK_PX, minv: 0.0, maxk: GK_PX, maxv: 0.0, gone: true }; }

// ------------------------------------------------------------------- sizing
// What the items contribute along an axis: in min-content (lo), max-content
// (hi) and at least (mn).
recursive fn grid_measure(es: Es&, s: GridS, rows: bool, gap: f64, cross: f64) {
    var t0 = s.t0;
    if rows { t0 += s.nc; }
    for i in s.gm..es.gi.len {
        let g = es.gi[i];
        let b = g.box;
        var at = g.c;
        var sp = g.cs;
        if rows { at = g.r; sp = g.rs; }
        var flexes = false;
        var autos = false;
        var capped = true;
        var cap = gap * ((sp - 1) as f64);
        for k in at..at + sp {
            let t = es.gt[t0 + k];
            if t.maxk == GK_FR { flexes = true; }
            if t.mink == GK_AUTO { autos = true; }
            if t.maxk != GK_PX { capped = false; } else { cap += max(t.maxv, t.minv); }
        }
        if !capped { cap = GT_INF; }
        var lo = 0.0;
        var hi = 0.0;
        if rows { lo = es.boxes[b].h; hi = lo; }
        else {
            let known = grid_known(es, s, g, cross);
            let ih = es.ih;
            es.ih = known;
            let a, z = intrinsic(es, b);
            es.ih = ih;
            lo = a;
            hi = z;
            let w = grid_ratio_width(es, b, known);
            if w >= 0.0 { lo = w; hi = w; }
        }
        let x = es.boxes[b];
        var m = x.ml + x.mr;
        var e = hedge(es, b);
        var pw = X_WIDTH;
        var pn = X_MIN_WIDTH;
        var po = X_OVERFLOW_X;
        if rows { m = x.mt + x.mb + g.shim; e = vedge(es, b); pw = X_HEIGHT; pn = X_MIN_HEIGHT; po = X_OVERFLOW_Y; }
        var mn = lo;
        if !x.anon {
            let v = sv(es, x.st, pw);
            let sized = (v.k == CV_LEN && v.b == 0.0) || v.k == CV_KW && v.s != W_AUTO;
            if !sized {
                var least = -1.0;
                if rows { least = height_prop(es, b, pn, -1.0); } else { least = width_prop(es, b, pn, -1.0); }
                let o = s_kw(es, x.st, po);
                if least >= 0.0 { mn = max(least, e); }
                else if s_kw(es, x.st, pn) != W_AUTO && sv(es, x.st, pn).k == CV_KW { mn = lo; }
                else if (o != W_VISIBLE && o != W_CLIP) || !autos || (sp > 1 && flexes) { mn = e; }
                else { mn = max(e, min(lo, cap - m)); }
                if x.kind == BX_REPL && !rows && v.k == CV_LEN && v.b != 0.0 && least < 0.0 { mn = min(mn, lo); }
            }
        }
        es.gi[i].lo = lo + m;
        es.gi[i].hi = hi + m;
        es.gi[i].mn = min(mn, lo) + m;
        if mn > lo { es.gi[i].mn = mn + m; }
        es.gi[i].cap = cap;
    }
}
// The height of an item's rows when that is fixed, or -1.
fn grid_known(es: const Es&, s: GridS, g: GItem, gap: f64) -> f64 {
    var known = gap * ((g.rs - 1) as f64);
    for k in g.r..g.r + g.rs { let t = es.gt[s.t0 + s.nc + k]; if t.mink != GK_PX || t.maxk != GK_PX { return -1.0; } known += max(t.minv, t.maxv); }
    return known;
}
// The border-box width an item has by its aspect ratio, in rows `known` high.
fn grid_ratio_width(es: Es&, c: i64, known: f64) -> f64 {
    let x = es.boxes[c];
    if x.anon || !s_auto(es, x.st, X_WIDTH) || s_kw(es, x.st, X_WIDTH) != W_AUTO { return -1.0; }
    let r = aspect_of(es, c);
    if r <= 0.0 { return -1.0; }
    var h = height_prop(es, c, X_HEIGHT, known);
    if h < 0.0 && known >= 0.0 && x.parent >= 0 && self_align(es, x.parent, c, X_ALIGN_SELF, X_ALIGN_ITEMS) == W_STRETCH && !margin_auto(es, c, X_MARGIN_TOP) && !margin_auto(es, c, X_MARGIN_BOTTOM) { h = max(0.0, known - x.mt - x.mb); }
    if h < 0.0 { return -1.0; }
    h = clamp_h(es, c, h, known);
    if border_sized(es, c) && x.kind != BX_REPL { return max(h * r, hedge(es, c)); }
    return max(0.0, h - vedge(es, c)) * r + hedge(es, c);
}
// Is this a track whose size (its base in steps 1 to 3, its limit in 4 and 5)
// this step of fitting items over several tracks may raise?
fn track_takes(t: GTrack, step: i64, mode: i64) -> bool {
    match step {
        1 => { return t.mink != GK_PX; },
        2 => { return t.mink == GK_MIN || t.mink == GK_MAX; },
        3 => { return t.mink == GK_MAX || (mode == 2 && t.mink == GK_AUTO); },
        4 => { return t.maxk != GK_PX && t.maxk != GK_FR; },
        _ => { return t.maxk == GK_AUTO || t.maxk == GK_MAX; },
    }
}
// One step of making room for the items of a span (0: any that cross a
// flexible track, which alone grow).
fn track_spread(es: Es&, t0: i64, n: i64, gm: i64, rows: bool, gap: f64, span: i64, step: i64, mode: i64) {
    for k in t0..t0 + n { es.gt[k].plan = -1.0; }
    for i in gm..es.gi.len {
        let g = es.gi[i];
        var at = t0 + g.c;
        var sp = g.cs;
        if rows { at = t0 + g.r; sp = g.rs; }
        var flexes = false;
        for k in at..at + sp { if es.gt[k].maxk == GK_FR { flexes = true; } }
        if span > 0 { if sp != span || flexes { continue; } }
        else if !flexes { continue; }
        var want = g.hi;
        if step == 1 { want = g.mn; if mode != 0 { want = max(g.mn, min(g.lo, g.cap)); } }
        else if step == 2 || step == 4 { want = g.lo; }
        else if step == 3 && mode == 2 { want = max(g.mn, min(g.hi, g.cap)); }
        var space = want - gap * ((sp - 1) as f64);
        var live: i64 = 0;
        var flex = 0.0;
        for k in at..at + sp {
            let t = es.gt[k];
            if step < 4 || t.limit >= GT_INF { space -= t.base; } else { space -= t.limit; }
            es.gt[k].inc = 0.0;
            let on = track_takes(t, step, mode) && (span > 0 || t.maxk == GK_FR);
            es.gt[k].on = on;
            if on { live += 1; es.gt[k].plan = max(t.plan, 0.0); flex += t.maxv; }
        }
        if live == 0 || space <= 0.0 { continue; }
        if span == 0 {
            for k in at..at + sp {
                if !es.gt[k].on { continue; }
                var share = space / (live as f64);
                if flex > 0.0 { share = space * es.gt[k].maxv / flex; }
                es.gt[k].inc = share;
            }
        }
        else if step < 4 {
            // up to the limits, then beyond them
            for round in sp + 1 {
                var open: i64 = 0;
                for k in at..at + sp { let t = es.gt[k]; if t.on && t.base + t.inc < t.limit - 0.0001 { open += 1; } }
                if open == 0 || space <= 0.0001 { break; }
                let each = space / (open as f64);
                for k in at..at + sp {
                    let t = es.gt[k];
                    if !t.on || t.base + t.inc >= t.limit - 0.0001 { continue; }
                    let d = min(each, t.limit - t.base - t.inc);
                    es.gt[k].inc += d;
                    space -= d;
                }
            }
            if space > 0.0001 {
                var over: i64 = 0;
                for k in at..at + sp { let t = es.gt[k]; if t.on && track_beyond(t, step) { over += 1; } }
                let all = over == 0;
                if all { over = live; }
                for k in at..at + sp { let t = es.gt[k]; if t.on && (all || track_beyond(t, step)) { es.gt[k].inc += space / (over as f64); } }
            }
        }
        else {
            for round in sp + 1 {
                var open: i64 = 0;
                for k in at..at + sp { let t = es.gt[k]; if t.on && track_room(t) > t.inc + 0.0001 { open += 1; } }
                if open == 0 || space <= 0.0001 { break; }
                let each = space / (open as f64);
                for k in at..at + sp {
                    let t = es.gt[k];
                    if !t.on || track_room(t) <= t.inc + 0.0001 { continue; }
                    let d = min(each, track_room(t) - t.inc);
                    es.gt[k].inc += d;
                    space -= d;
                }
            }
            if space > 0.0001 {
                var over: i64 = 0;
                for k in at..at + sp { let t = es.gt[k]; if t.on && t.fit < 0.0 { over += 1; } }
                if over > 0 { for k in at..at + sp { let t = es.gt[k]; if t.on && t.fit < 0.0 { es.gt[k].inc += space / (over as f64); } } }
            }
        }
        for k in at..at + sp { let t = es.gt[k]; if t.on { es.gt[k].plan = max(t.plan, t.inc); } }
    }
    for k in t0..t0 + n {
        let t = es.gt[k];
        if t.plan < 0.0 { continue; }
        if step < 4 { es.gt[k].base = t.base + t.plan; if t.limit < t.base + t.plan { es.gt[k].limit = t.base + t.plan; } }
        else if t.limit >= GT_INF { es.gt[k].limit = t.base + t.plan; es.gt[k].grow = step == 4; }
        else { es.gt[k].limit = t.limit + t.plan; }
    }
}
fn track_beyond(t: GTrack, step: i64) -> bool {
    if step == 3 { return t.maxk == GK_MAX || t.maxk == GK_AUTO; }
    return t.maxk != GK_PX && t.maxk != GK_FR;
}
// How much the limit of a track may be raised when there are others.
fn track_room(t: GTrack) -> f64 {
    if t.limit >= GT_INF || t.grow {
        if t.fit < 0.0 { return GT_INF; }
        var at = t.limit;
        if at >= GT_INF { at = t.base; }
        return max(0.0, t.fit - at);
    }
    return 0.0;
}
// Size n tracks from t0. avail: the space, or -1 when indefinite; mode 0: in
// layout, 1: the least they take, 2: the most.
fn track_size(es: Es&, t0: i64, n: i64, gm: i64, rows: bool, avail: f64, gap: f64, stretch: bool, mode: i64) {
    let ge = es.gi.len;
    var seen = false;
    var gaps = 0.0;
    for i in t0..t0 + n {
        let t = es.gt[i];
        var base = 0.0;
        var lim = GT_INF;
        if t.mink == GK_PX { base = t.minv; }
        if t.maxk == GK_PX { lim = max(t.maxv, base); }
        es.gt[i].base = base;
        es.gt[i].limit = lim;
        es.gt[i].grow = false;
        es.gt[i].gb = 0.0;
        if !t.gone { if seen { es.gt[i].gb = gap; gaps += gap; } seen = true; }
    }
    var most: i64 = 1;
    var crosses = false;
    for i in gm..ge {
        let g = es.gi[i];
        var at = g.c;
        var sp = g.cs;
        if rows { at = g.r; sp = g.rs; }
        if sp != 1 { most = max(most, sp); for k in at..at + sp { if es.gt[t0 + k].maxk == GK_FR { crosses = true; } } continue; }
        let t = es.gt[t0 + at];
        if t.mink == GK_AUTO { var w = g.mn; if mode != 0 { w = max(g.mn, min(g.lo, g.cap)); } es.gt[t0 + at].base = max(t.base, w); }
        else if t.mink == GK_MIN { es.gt[t0 + at].base = max(t.base, g.lo); }
        else if t.mink == GK_MAX { es.gt[t0 + at].base = max(t.base, g.hi); }
        if t.maxk == GK_MIN { if t.limit >= GT_INF { es.gt[t0 + at].limit = g.lo; } else { es.gt[t0 + at].limit = max(t.limit, g.lo); } }
        else if t.maxk == GK_AUTO || t.maxk == GK_MAX { if t.limit >= GT_INF { es.gt[t0 + at].limit = g.hi; } else { es.gt[t0 + at].limit = max(t.limit, g.hi); } }
    }
    for i in t0..t0 + n {
        let t = es.gt[i];
        if t.fit >= 0.0 && t.limit < GT_INF { es.gt[i].limit = min(t.limit, t.fit); }
        if es.gt[i].limit < t.base { es.gt[i].limit = t.base; }
    }
    for sp in 2..most + 1 {
        var any = false;
        for i in gm..ge { let g = es.gi[i]; if (rows && g.rs == sp) || (!rows && g.cs == sp) { any = true; } }
        if !any { continue; }
        for step in 1..6 { track_spread(es, t0, n, gm, rows, gap, sp, step, mode); }
        for i in t0..t0 + n { es.gt[i].grow = false; }
    }
    if crosses { for step in 1..4 { track_spread(es, t0, n, gm, rows, gap, 0, step, mode); } }
    for i in t0..t0 + n { let t = es.gt[i]; if t.limit >= GT_INF || t.maxk == GK_FR { es.gt[i].limit = t.base; } }
    // grow to the limits
    if mode == 2 || (mode == 0 && avail < 0.0) { for i in t0..t0 + n { let t = es.gt[i]; es.gt[i].base = max(t.base, t.limit); } }
    else if mode == 0 {
        for round in n + 1 {
            var free = avail - gaps;
            var live: i64 = 0;
            for i in t0..t0 + n { let t = es.gt[i]; free -= t.base; if t.limit > t.base + 0.0001 { live += 1; } }
            if free <= 0.0001 || live == 0 { break; }
            let each = free / (live as f64);
            for i in t0..t0 + n { let t = es.gt[i]; if t.limit > t.base + 0.0001 { es.gt[i].base = min(t.limit, t.base + each); } }
        }
    }
    // flexible tracks
    var flexes = false;
    for i in t0..t0 + n { if es.gt[i].maxk == GK_FR { flexes = true; } }
    if flexes && mode != 1 {
        var fr = 0.0;
        if mode == 0 && avail >= 0.0 { fr = fr_size(es, t0, n, avail - gaps); }
        else {
            for i in t0..t0 + n { let t = es.gt[i]; if t.maxk == GK_FR { fr = max(fr, t.base / max(t.maxv, 1.0)); } }
            for i in gm..ge {
                let g = es.gi[i];
                var at = g.c;
                var sp = g.cs;
                if rows { at = g.r; sp = g.rs; }
                var on = false;
                for k in at..at + sp { if es.gt[t0 + k].maxk == GK_FR { on = true; } }
                if on { fr = max(fr, fr_size(es, t0 + at, sp, g.hi - gap * ((sp - 1) as f64))); }
            }
        }
        for i in t0..t0 + n { let t = es.gt[i]; if t.maxk == GK_FR { es.gt[i].base = max(t.base, fr * t.maxv); } }
    }
    // auto tracks share what is left
    if stretch && mode == 0 && avail >= 0.0 {
        var free = avail - gaps;
        var autos: i64 = 0;
        for i in t0..t0 + n { free -= es.gt[i].base; if es.gt[i].maxk == GK_AUTO { autos += 1; } }
        if free > 0.0 && autos > 0 { for i in t0..t0 + n { if es.gt[i].maxk == GK_AUTO { es.gt[i].base += free / (autos as f64); } } }
    }
}
// The size of a fr that makes n tracks fill the space.
fn fr_size(es: Es&, t0: i64, n: i64, space: f64) -> f64 {
    for i in t0..t0 + n { es.gt[i].on = es.gt[i].maxk == GK_FR; }
    for round in n + 1 {
        var left = space;
        var sum = 0.0;
        for i in t0..t0 + n { let t = es.gt[i]; if t.on { sum += t.maxv; } else { left -= t.base; } }
        let fr = max(0.0, left) / max(sum, 1.0);
        var again = false;
        for i in t0..t0 + n { let t = es.gt[i]; if t.on && t.base > fr * t.maxv + 0.0001 { es.gt[i].on = false; again = true; } }
        if !again { return fr; }
    }
    return 0.0;
}
// Track positions from the sizes; returns the total.
fn track_positions(es: Es&, t0: i64, n: i64, avail: f64, how0: i64, safe: bool) -> f64 {
    var how = how0;
    var sum = 0.0;
    var live: i64 = 0;
    for i in t0..t0 + n { let t = es.gt[i]; sum += t.base + t.gb; if !t.gone { live += 1; } }
    var pos = 0.0;
    var step = 0.0;
    let free = avail - sum;
    if safe && free < 0.0 { how = W_START; }
    if avail >= 0.0 && live > 0 {
        if how == W_CENTER { pos = free / 2.0; }
        else if how == W_END || how == W_FLEX_END { pos = free; }
        else if how == W_SPACE_BETWEEN && live > 1 && free > 0.0 { step = free / ((live - 1) as f64); }
        else if how == W_SPACE_AROUND && free > 0.0 { step = free / (live as f64); pos = step / 2.0; }
        else if how == W_SPACE_EVENLY && free > 0.0 { step = free / ((live + 1) as f64); pos = step; }
    }
    var first = true;
    for i in t0..t0 + n {
        let t = es.gt[i];
        if !t.gone { if !first { pos += t.gb + step; } first = false; }
        es.gt[i].pos = pos;
        pos += t.base;
    }
    return sum;
}
fn grid_stretches(k: i64) -> bool { return k == W_NORMAL || k == W_STRETCH || k < 0; }
recursive fn grid_intrinsic(es: Es&, b: i64) -> f64, f64 {
    let st = es.boxes[b].st;
    let gap = s_len(es, st, X_COLUMN_GAP, 0.0);
    let s = grid_setup(es, b, -1.0, -1.0, gap, 0.0);
    for i in s.gm..es.gi.len { box_edges(es, es.gi[i].box, 0.0); }
    grid_measure(es, s, false, gap, s_len(es, st, X_ROW_GAP, 0.0));
    track_size(es, s.t0, s.nc, s.gm, false, -1.0, gap, false, 1);
    let lo = track_positions(es, s.t0, s.nc, -1.0, W_NORMAL, false);
    track_size(es, s.t0, s.nc, s.gm, false, -1.0, gap, false, 2);
    let hi = track_positions(es, s.t0, s.nc, -1.0, W_NORMAL, false);
    grid_close(es, s);
    return lo, hi;
}
fn grid_close(es: Es&, s: GridS) {
    es.gt.resize(s.t0);
    es.gi.resize(s.gm);
    es.gn.resize(s.nm);
}
// How item c of b is aligned in an axis (normal stays so).
fn self_align(es: const Es&, b: i64, c: i64, own: i64, all: i64) -> i64 {
    var a = W_AUTO;
    if !es.boxes[c].anon { a = s_kw(es, es.boxes[c].st, own); }
    if a == W_AUTO || a < 0 { a = s_kw(es, es.boxes[b].st, all); if own == X_JUSTIFY_SELF && a == W_LEGACY { a = W_NORMAL; } }
    if a < 0 { a = W_NORMAL; }
    return a;
}
fn self_safe(es: const Es&, b: i64, c: i64, own: i64, all: i64) -> bool {
    if !es.boxes[c].anon && s_kw(es, es.boxes[c].st, own) != W_AUTO { return s_safe(es, es.boxes[c].st, own); }
    return s_safe(es, es.boxes[b].st, all);
}
fn is_rtl(es: const Es&, b: i64) -> bool { return s_kw(es, es.boxes[b].st, X_DIRECTION) == W_RTL; }
// Does a box in a grid keep its own size rather than fill its area?
fn grid_keeps(es: Es&, b: i64) -> bool {
    if es.boxes[b].anon { return false; }
    return es.boxes[b].kind == BX_REPL || aspect_of(es, b) > 0.0;
}
// Where a box goes in `room` to spare along an axis: 0 at its start, 1 at its
// end. `back` when that axis goes the other way for the container, and
// `own_back` for the box.
fn align_share(how: i64, back: bool, own_back: bool) -> f64 {
    var x = 0.0;
    if how == W_CENTER { return 0.5; }
    if how == W_LEFT { return 0.0; }
    if how == W_RIGHT { return 1.0; }
    if how == W_SELF_START { if own_back { return 1.0; } return 0.0; }
    if how == W_SELF_END { if own_back { return 0.0; } return 1.0; }
    if how == W_END || how == W_FLEX_END || how == W_LAST_BASELINE { x = 1.0; }
    if back { x = 1.0 - x; }
    return x;
}
// Baseline alignment in rows: how far each item is pushed down (or, for the
// last baseline, up) to share a baseline with the others in its row.
fn grid_shims(es: Es&, b: i64, gm: i64, rt: i64) {
    for i in gm..es.gi.len {
        es.gi[i].shim = 0.0;
        let g = es.gi[i];
        let al = self_align(es, b, g.box, X_ALIGN_SELF, X_ALIGN_ITEMS);
        es.gi[i].mn = -1.0;
        if !es.boxes[g.box].anon && s_pct(es, es.boxes[g.box].st, X_HEIGHT) {
            // whose size hangs on the rows' takes no part
            var hangs = false;
            for k in g.r..g.r + g.rs { let t = es.gt[rt + k]; if t.mink != GK_PX || t.maxk != GK_PX { hangs = true; } }
            if hangs { es.gi[i].mn = -2.0; continue; }
        }
        if (al != W_BASELINE && al != W_LAST_BASELINE) || margin_auto(es, g.box, X_MARGIN_TOP) || margin_auto(es, g.box, X_MARGIN_BOTTOM) { continue; }
        let last = al == W_LAST_BASELINE;
        let own = grid_line_of(es, g.box, last);
        var most = own;
        var row = g.r;
        if last { row = g.r + g.rs - 1; }
        for j in gm..es.gi.len {
            let o = es.gi[j];
            var r = o.r;
            if last { r = o.r + o.rs - 1; }
            if r != row || o.mn == -2.0 || self_align(es, b, o.box, X_ALIGN_SELF, X_ALIGN_ITEMS) != al { continue; }
            if margin_auto(es, o.box, X_MARGIN_TOP) || margin_auto(es, o.box, X_MARGIN_BOTTOM) { continue; }
            most = max(most, grid_line_of(es, o.box, last));
        }
        es.gi[i].shim = most - own;
    }
}
// From the margin edge to the baseline of a box: the top one, or the bottom
// one to the last baseline.
fn grid_line_of(es: const Es&, b: i64, last: bool) -> f64 {
    let x = es.boxes[b];
    if last { if x.b1 >= 0.0 { return x.h - x.b1 + x.mb; } return x.mb; }
    if x.b0 >= 0.0 { return x.b0 + x.mt; }
    return x.h + x.mt;
}
// The border-box width of an item in an area aw wide.
recursive fn grid_item_width(es: Es&, b: i64, c: i64, aw: f64) -> f64 {
    let x = es.boxes[c];
    let js = self_align(es, b, c, X_JUSTIFY_SELF, X_JUSTIFY_ITEMS);
    let autos = margin_auto(es, c, X_MARGIN_LEFT) || margin_auto(es, c, X_MARGIN_RIGHT);
    let avail = aw - x.ml - x.mr;
    let fills = js == W_STRETCH || js == W_NORMAL && !grid_keeps(es, c);
    if fills && !autos && (x.anon || s_kw(es, x.st, X_WIDTH) == W_AUTO || width_prop(es, c, X_WIDTH, aw) < 0.0 && width_keyword(es, c, avail) < 0.0) { return clamp_w(es, c, avail, aw); }
    return fit_width(es, c, aw, avail);
}
// Is an item stretched across its column?
fn grid_fills(es: Es&, b: i64, c: i64) -> bool {
    return self_align(es, b, c, X_JUSTIFY_SELF, X_JUSTIFY_ITEMS) == W_STRETCH && !margin_auto(es, c, X_MARGIN_LEFT) && !margin_auto(es, c, X_MARGIN_RIGHT);
}
recursive fn lay_grid(es: Es&, b: i64, cw: f64, ch: f64) -> f64 {
    let st = es.boxes[b].st;
    let px = es.boxes[b].bl + es.boxes[b].pl;
    let py = es.boxes[b].bt + es.boxes[b].pt;
    let cgap = s_len(es, st, X_COLUMN_GAP, cw);
    var rgap = s_len(es, st, X_ROW_GAP, max(ch, 0.0));
    let s = grid_setup(es, b, cw, ch, cgap, rgap);
    let t0 = s.t0;
    let rt = t0 + s.nc;
    let gm = s.gm;
    let ge = es.gi.len;
    let rtl = is_rtl(es, b);
    for i in gm..ge { box_edges(es, es.gi[i].box, 0.0); }
    var jc = s_kw(es, st, X_JUSTIFY_CONTENT);
    if jc == W_LEFT && rtl || jc == W_RIGHT && !rtl { jc = W_END; }
    let ac = s_kw(es, st, X_ALIGN_CONTENT);
    grid_measure(es, s, false, cgap, rgap);
    track_size(es, t0, s.nc, gm, false, cw, cgap, grid_stretches(jc), 0);
    let _w = track_positions(es, t0, s.nc, cw, jc, s_safe(es, st, X_JUSTIFY_CONTENT));
    // widths, then natural heights
    for i in gm..ge {
        let g = es.gi[i];
        let aw = es.gt[t0 + g.c + g.cs - 1].pos + es.gt[t0 + g.c + g.cs - 1].base - es.gt[t0 + g.c].pos;
        box_edges(es, g.box, aw);
        // rows of a known size are there for percentages
        let known = grid_known(es, s, g, rgap);
        let ih = es.ih;
        es.ih = known;
        var w = grid_item_width(es, b, g.box, aw);
        es.ih = ih;
        if !grid_fills(es, b, g.box) { let by = grid_ratio_width(es, g.box, known); if by >= 0.0 { w = clamp_w(es, g.box, by, aw); } }
        lay(es, g.box, w, -1.0, known);
    }
    grid_shims(es, b, gm, rt);
    grid_measure(es, s, true, rgap, 0.0);
    track_size(es, rt, s.nr, gm, true, ch, rgap, grid_stretches(ac), 0);
    var room = ch;
    if room < 0.0 {
        var total = track_positions(es, rt, s.nr, -1.0, W_NORMAL, false);
        let mh = min_content_height(es, b);
        if mh > total { track_size(es, rt, s.nr, gm, true, mh, rgap, grid_stretches(ac), 0); room = mh; }
        // percentages count from the height there is now
        let again = s_pct(es, st, X_ROW_GAP) || track_relative(es, st, X_GRID_TEMPLATE_ROWS) || track_relative(es, st, X_GRID_AUTO_ROWS);
        if again && ch < 0.0 {
            room = max(total, mh);
            rgap = s_len(es, st, X_ROW_GAP, room);
            es.gt.resize(rt);
            grid_tracks(es, st, true, room, s.ar, s.orw, s.nr);
            track_size(es, rt, s.nr, gm, true, room, rgap, grid_stretches(ac), 0);
            let _t = track_positions(es, rt, s.nr, room, ac, s_safe(es, st, X_ALIGN_CONTENT));
            es.gt_total = total;
        }
        else {
            es.gt_total = track_positions(es, rt, s.nr, room, ac, s_safe(es, st, X_ALIGN_CONTENT));
        }
    }
    else { es.gt_total = track_positions(es, rt, s.nr, room, ac, s_safe(es, st, X_ALIGN_CONTENT)); }
    let total = es.gt_total;
    var hangs = false;
    for i in gm..ge { let g = es.gi[i]; if !es.boxes[g.box].anon && s_pct(es, es.boxes[g.box].st, X_HEIGHT) && grid_known(es, s, g, rgap) < 0.0 { hangs = true; } }
    if hangs {
        // the rows are known now, and with them how wide those items are
        for k in rt..rt + s.nr { let h = es.gt[k].base; es.gt[k].mink = GK_PX; es.gt[k].maxk = GK_PX; es.gt[k].minv = h; es.gt[k].maxv = h; }
        grid_measure(es, s, false, cgap, rgap);
        track_size(es, t0, s.nc, gm, false, cw, cgap, grid_stretches(jc), 0);
        let _w2 = track_positions(es, t0, s.nc, cw, jc, s_safe(es, st, X_JUSTIFY_CONTENT));
        for i in gm..ge {
            let g = es.gi[i];
            let aw = es.gt[t0 + g.c + g.cs - 1].pos + es.gt[t0 + g.c + g.cs - 1].base - es.gt[t0 + g.c].pos;
            box_edges(es, g.box, aw);
            let ih = es.ih;
            es.ih = grid_known(es, s, g, rgap);
            let w = grid_item_width(es, b, g.box, aw);
            es.ih = ih;
            if abs_f(w - es.boxes[g.box].w) > 0.001 { lay(es, g.box, w, -1.0, grid_known(es, s, g, rgap)); }
        }
    }
    for i in gm..ge {
        let g = es.gi[i];
        let ac_ = t0 + g.c + g.cs - 1;
        let ar_ = rt + g.r + g.rs - 1;
        let x0 = es.gt[t0 + g.c].pos;
        let y0 = es.gt[rt + g.r].pos;
        let aw = es.gt[ac_].pos + es.gt[ac_].base - x0;
        let ah = es.gt[ar_].pos + es.gt[ar_].base - y0;
        let x = es.boxes[g.box];
        let ta = margin_auto(es, g.box, X_MARGIN_TOP);
        let ba = margin_auto(es, g.box, X_MARGIN_BOTTOM);
        var al = self_align(es, b, g.box, X_ALIGN_SELF, X_ALIGN_ITEMS);
        var js = self_align(es, b, g.box, X_JUSTIFY_SELF, X_JUSTIFY_ITEMS);
        let keeps = grid_keeps(es, g.box);
        var auto_h = x.anon || s_kw(es, x.st, X_HEIGHT) == W_AUTO;
        if !auto_h { let k = s_kw(es, x.st, X_HEIGHT); auto_h = k != W_MIN_CONTENT && k != W_MAX_CONTENT && k != W_FIT_CONTENT && height_prop(es, g.box, X_HEIGHT, ah) < 0.0; }
        if auto_h && (al == W_STRETCH || al == W_NORMAL && !keeps) && !ta && !ba {
            let want = clamp_h(es, g.box, ah - x.mt - x.mb, ah);
            var w = x.w;
            if keeps && !grid_fills(es, b, g.box) && s_auto(es, x.st, X_WIDTH) {
                let r = aspect_of(es, g.box);
                if r > 0.0 { if border_sized(es, g.box) && x.kind != BX_REPL { w = want * r; } else { w = max(0.0, want - vedge(es, g.box)) * r + hedge(es, g.box); } w = clamp_w(es, g.box, w, aw); }
            }
            if abs_f(want - x.h) > 0.001 || abs_f(w - x.w) > 0.001 || x.pct { lay(es, g.box, w, want, ah); }
            es.boxes[g.box].known = 1;
        } else if !x.anon && (s_pct(es, x.st, X_HEIGHT) || s_pct(es, x.st, X_MIN_HEIGHT) || s_pct(es, x.st, X_MAX_HEIGHT)) {
            var w = x.w;
            if x.kind == BX_REPL && s_auto(es, x.st, X_HEIGHT) && !grid_fills(es, b, g.box) && s_auto(es, x.st, X_WIDTH) {
                let ih = es.ih;
                es.ih = ah;
                w = grid_item_width(es, b, g.box, aw);
                es.ih = ih;
            }
            else if keeps && !grid_fills(es, b, g.box) && s_auto(es, x.st, X_WIDTH) && !s_auto(es, x.st, X_HEIGHT) {
                let h = clamp_h(es, g.box, height_prop(es, g.box, X_HEIGHT, ah), ah);
                let r = aspect_of(es, g.box);
                if r > 0.0 && h >= 0.0 { if border_sized(es, g.box) && x.kind != BX_REPL { w = h * r; } else { w = max(0.0, h - vedge(es, g.box)) * r + hedge(es, g.box); } w = clamp_w(es, g.box, w, aw); }
            }
            lay(es, g.box, w, -1.0, ah);
        }
        let y = es.boxes[g.box];
        var cell = x0;
        if rtl { cell = cw - x0 - aw; }
        var cx = cell + y.ml;
        var cy = y0 + y.mt;
        let rx = aw - y.w - y.ml - y.mr;
        let ry = ah - y.h - y.mt - y.mb;
        if rx < 0.0 && self_safe(es, b, g.box, X_JUSTIFY_SELF, X_JUSTIFY_ITEMS) { js = W_START; }
        if ry < 0.0 && self_safe(es, b, g.box, X_ALIGN_SELF, X_ALIGN_ITEMS) { al = W_START; }
        let la = margin_auto(es, g.box, X_MARGIN_LEFT);
        let ra = margin_auto(es, g.box, X_MARGIN_RIGHT);
        if (la || ra) && rx > 0.0 { if la && ra { cx += rx / 2.0; } else if la { cx += rx; } }
        else if la || ra { if rtl { cx += rx; } }
        else { cx += rx * align_share(js, rtl, !y.anon && is_rtl(es, g.box)); }
        if (ta || ba) && ry > 0.0 { if ta && ba { cy += ry / 2.0; } else if ta { cy += ry; } }
        else if ta || ba { cy += 0.0; }
        else if al == W_BASELINE { cy += g.shim; }
        else { cy += ry * align_share(al, false, false); if al == W_LAST_BASELINE { cy -= g.shim; } }
        es.boxes[g.box].x = px + cx;
        es.boxes[g.box].y = py + cy;
    }
    grid_baseline(es, b, s);
    grid_abs(es, b, s, cw);
    let g0 = es.gsz.len;
    for i in t0..rt + s.nr { es.gsz.push(es.gt[i].base); }
    var shown = s.nc;
    if s.ec == 0 && ge == gm { shown = 0; }
    es.ginfo.push(GInfo { at: g0, rat: g0 + s.nc, nc: shown, nr: s.nr, oc: s.oc, orw: s.orw, ac: s.ac, ar: s.ar });
    es.boxes[b].grid = es.ginfo.len - 1;
    grid_close(es, s);
    return total;
}
// Are there percentages in a track list?
fn track_relative(es: const Es&, st: i64, p: i64) -> bool {
    let v = sv(es, st, p);
    if v.k != CV_STR { return false; }
    let s = es.strs[v.s];
    for i in s.len { if es.units[s.start + i] as i64 == '%' { return true; } }
    return false;
}
// The grid's own baselines: of the items in its first row and its last.
fn grid_baseline(es: Es&, b: i64, s: GridS) {
    for side in 2 {
        var best: i64 = -1;
        for i in s.gm..es.gi.len {
            let g = es.gi[i];
            if best < 0 { best = i; continue; }
            let o = es.gi[best];
            var r = g.r;
            var q = o.r;
            if side == 1 { r = -(g.r + g.rs); q = -(o.r + o.rs); }
            if r > q { continue; }
            if r < q { best = i; continue; }
            var kw = W_BASELINE;
            if side == 1 { kw = W_LAST_BASELINE; }
            let a = self_align(es, b, g.box, X_ALIGN_SELF, X_ALIGN_ITEMS) == kw;
            let z = self_align(es, b, o.box, X_ALIGN_SELF, X_ALIGN_ITEMS) == kw;
            if a && !z { best = i; }
            else if a == z && (side == 0 && g.c < o.c || side == 1 && g.c > o.c) { best = i; }
        }
        if best < 0 { return; }
        let x = es.boxes[es.gi[best].box];
        var l = x.b0;
        if side == 1 { l = x.b1; }
        if l < 0.0 { l = x.h; }
        if side == 0 { es.boxes[b].b0 = x.y + l; } else { es.boxes[b].b1 = x.y + l; }
    }
}
// The static positions and the areas of absolutely positioned children.
fn grid_abs(es: Es&, b: i64, s: GridS, cw: f64) {
    let x = es.boxes[b];
    let rtl = is_rtl(es, b);
    let mark = es.gstack.len;
    es.gstack.push(x.first);
    let holds = !x.anon && (positioned(es, b) || holds_fixed(es, b));
    while es.gstack.len > mark {
        let c = es.gstack[es.gstack.len - 1];
        es.gstack.resize(es.gstack.len - 1);
        if c < 0 { continue; }
        es.gstack.push(es.boxes[c].next);
        // whatever else it is the containing block of is in there too
        if holds && es.boxes[c].kind != BX_TEXT && (es.boxes[c].anon || !positioned(es, c)) { es.gstack.push(es.boxes[c].first); }
        if es.boxes[c].out >= 3 {
            let child = es.boxes[c].parent == b;
            if child {
                es.boxes[c].sux = x.bl + x.pl;
                es.boxes[c].suy = x.bt + x.pt;
            }
            if !es.boxes[c].anon {
                let st = es.boxes[c].st;
                let l, r = grid_abs_axis(es, st, s, true);
                let t, d = grid_abs_axis(es, st, s, false);
                if l > -0.5e9 || r > -0.5e9 || t > -0.5e9 || d > -0.5e9 {
                    // offsets into the padding box; a side left out is its edge
                    var a = GAbs { l: 0.0, r: 0.0, t: 0.0, d: 0.0, col: l > -0.5e9 || r > -0.5e9, row: t > -0.5e9 || d > -0.5e9, box: b };
                    if rtl {
                        if l > -0.5e9 { a.r = x.pr + l; }
                        if r > -0.5e9 { a.l = x.pl + cw - r; }
                    } else {
                        if l > -0.5e9 { a.l = x.pl + l; }
                        if r > -0.5e9 { a.r = x.pr + cw - r; }
                    }
                    if t > -0.5e9 { a.t = x.pt + t; }
                    a.d = -1.0e9;
                    if d > -0.5e9 { a.d = x.pt + d; }
                    es.gabs.push(a);
                    es.boxes[c].garea = es.gabs.len - 1;
                }
            }
        }
    }
}
// Where an absolutely positioned child's area starts and ends along an axis
// of the content box; -1e9 for the padding edge.
fn grid_abs_axis(es: Es&, st: i64, s: GridS, col: bool) -> f64, f64 {
    var p0 = X_GRID_COLUMN_START;
    var p1 = X_GRID_COLUMN_END;
    var n = s.ec;
    var off = s.oc;
    var all = s.nc;
    var t0 = s.t0;
    if !col { p0 = X_GRID_ROW_START; p1 = X_GRID_ROW_END; n = s.er; off = s.orw; all = s.nr; t0 += s.nc; }
    let k0, v0, n0 = grid_line(es, st, p0, n, s.nm, col, false);
    let k1, v1, n1 = grid_line(es, st, p1, n, s.nm, col, true);
    let _n = n0 + n1;
    if k0 != 1 && k1 != 1 { return -1.0e9, -1.0e9; }
    var a = GRID_ANY;
    var z = GRID_ANY;
    if k0 == 1 && k1 == 1 { a = min(v0, v1); z = max(v0, v1); if a == z { z = GRID_ANY; } }
    else {
        let at, len = grid_span(es, st, p0, p1, n, s.nm, col);
        if k0 == 1 { a = v0; if k1 == 2 { z = at + len; } }
        else { z = v1; if k0 == 2 { a = at; } }
    }
    var lo = -1.0e9;
    var hi = -1.0e9;
    if a != GRID_ANY {
        let i = a + off;
        if i == 0 && all == 0 { lo = 0.0; }
        if i >= 0 && i <= all && all > 0 { if i < all { lo = es.gt[t0 + i].pos; } else { lo = es.gt[t0 + all - 1].pos + es.gt[t0 + all - 1].base; } }
    }
    if z != GRID_ANY {
        let i = z + off;
        if i == 0 && all == 0 { hi = 0.0; }
        if i >= 0 && i <= all && all > 0 { if i > 0 { hi = es.gt[t0 + i - 1].pos + es.gt[t0 + i - 1].base; } else { hi = es.gt[t0].pos; } }
    }
    return lo, hi;
}
// What getComputedStyle says of a grid's columns or rows: every track's size,
// with the names of the lines between them.
fn grid_resolved(es: Es&, b: i64, rows: bool) -> i64 {
    let g = es.ginfo[es.boxes[b].grid];
    let st = es.boxes[b].st;
    let nm = es.gn.len;
    let t0 = es.gt.len;
    var n = g.nc;
    var off = g.oc;
    var at = g.at;
    var p = X_GRID_TEMPLATE_COLUMNS;
    var autos = g.ac;
    if rows { n = g.nr; off = g.orw; at = g.rat; p = X_GRID_TEMPLATE_ROWS; autos = g.ar; }
    es.gn_at = t0;
    es.gn_col = !rows;
    let t = track_prop(es, st, p, 0.0, autos);
    es.gn_at = -1;
    es.gt.resize(t0);
    let _t = t;
    if n == 0 { es.gn.resize(nm); return W_NONE; }
    let u0 = es.units.len;
    for i in n + 1 {
        var open = false;
        for j in nm..es.gn.len {
            if es.gn[j].line + off != i { continue; }
            if !open { if es.units.len > u0 { es.units.push(32); } es.units.push('['); } else { es.units.push(32); }
            open = true;
            units_add(es, es.gn[j].name);
        }
        if open { es.units.push(']'); }
        if i == n { break; }
        if es.units.len > u0 { es.units.push(32); }
        units_num(es, es.gsz[at + i] / es.styles[st].zoom);
        units_ascii(es, "px");
    }
    es.gn.resize(nm);
    return str_from_tail(es, u0);
}

// ------------------------------------------------------------------- tables
fn table_spacing(es: const Es&, b: i64) -> f64 {
    let st = es.boxes[b].st;
    if s_kw(es, st, X_BORDER_COLLAPSE) == W_COLLAPSE { return 0.0; }
    return s_px(es, st, X_BORDER_SPACING);
}
fn table_rowspacing(es: const Es&, b: i64) -> f64 {
    let st = es.boxes[b].st;
    if s_kw(es, st, X_BORDER_COLLAPSE) == W_COLLAPSE { return 0.0; }
    return s_px(es, st, X_BORDER_SPACING_Y);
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
    let vs = table_rowspacing(es, b);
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
        var given: i64 = 0;
        let row = es.gocc[rm + r];
        if !es.boxes[row].anon { let st2 = es.boxes[row].st; if !s_auto(es, st2, X_HEIGHT) && !s_pct(es, st2, X_HEIGHT) { h = s_len(es, st2, X_HEIGHT, 0.0); given = 1; } }
        es.gt.push(GTrack { mink: given, minv: 0.0, maxk: 0, maxv: 0.0, base: h });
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
        var sum = vs * ((g.rs - 1) as f64);
        for k in g.r..g.r + g.rs { sum += es.gt[rt + k].base; }
        if es.boxes[g.box].h > sum { es.gt[rt + g.r + g.rs - 1].base += es.boxes[g.box].h - sum; }
    }
    var total = top + vs * ((nr + 1) as f64);
    if nr == 0 { total = top; }
    for r in nr { total += es.gt[rt + r].base; }
    if ch > total && nr > 0 {
        // to the rows of no given height, by how high they are
        for i in gm..ge {
            let g = es.gi[i];
            if g.rs == 1 && height_prop(es, g.box, X_HEIGHT, -1.0) >= 0.0 { es.gt[rt + g.r].mink = 1; }
        }
        var n_open: i64 = 0;
        var sum = 0.0;
        for r in nr { if es.gt[rt + r].mink == 0 { n_open += 1; sum += es.gt[rt + r].base; } }
        if n_open == 0 { for r in nr { es.gt[rt + r].mink = 0; sum += es.gt[rt + r].base; } n_open = nr; }
        for r in nr {
            if es.gt[rt + r].mink != 0 { continue; }
            if sum > 0.0 { es.gt[rt + r].base += (ch - total) * es.gt[rt + r].base / sum; }
            else { es.gt[rt + r].base += (ch - total) / (n_open as f64); }
        }
        total = ch;
    }
    var y = top + vs;
    for r in nr { es.gt[rt + r].pos = y; y += es.gt[rt + r].base + vs; }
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
        var h = vs * ((g.rs - 1) as f64);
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
        if is_rtl(es, b) { es.boxes[g.box].x = max(0.0, cw - 2.0 * sp) - (es.gt[t0 + g.c].pos - sp) - es.boxes[g.box].w; }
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
