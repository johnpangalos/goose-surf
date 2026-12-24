// Grid and table layout.
import ks_layout;
import ks_gaps;

const GK_PX: i64 = 0; const GK_FR: i64 = 1; const GK_AUTO: i64 = 2; const GK_MIN: i64 = 3; const GK_MAX: i64 = 4;
const GT_INF: f64 = 1.0e9;      // a growth limit yet unknown
// Bound an explicitly repeated track list as a whole. Line numbers
// already support the interval from -10000 through 10000.
const GRID_TRACK_LIMIT: i64 = 10000;
const GRID_ANY: i64 = -100000;  // a place yet unknown

// ------------------------------------------------------------------- tracks
// One track breadth token as a kind and value. avail resolves percentages.
fn raw_breadth(es: Es&, t: VTok, fs: f64, avail: f64) -> i64, f64 {
    if t.t == VT_IDENT {
        if t.s == W_MIN_CONTENT { return GK_MIN, 0.0; }
        if t.s == W_MAX_CONTENT { return GK_MAX, 0.0; }
        return GK_AUTO, 0.0;
    }
    if grid_fraction(es, t) { return GK_FR, t.a; }
    if t.t == VT_DIM && t.s == U_PCT { if avail < 0.0 { return GK_AUTO, 0.0; } return GK_PX, t.a * avail / 100.0; }
    if t.t == VT_DIM { return GK_PX, css_abs_px(es, t.a, t.s, fs); }
    if t.t == VT_NUM { return GK_PX, t.a; }
    if t.t == VT_FUNC && css_is_math(es, t.s) {
        if avail < 0.0 { for i in t.lo..t.hi { if es.units[i] as i64 == '%' { return GK_AUTO, 0.0; } } }
        return GK_PX, max(0.0, css_calc_tok(es, t, fs, max(avail, 0.0)));
    }
    return GK_AUTO, 0.0;
}
// Each fixed breadth contributes whole layout units before repetition.
// Transform arguments share the parser but retain full precision.
fn track_breadth(es: Es&, t: VTok, fs: f64, avail: f64) -> i64, f64 {
    let k, v = raw_breadth(es, t, fs, avail);
    if k == GK_PX && !(t.t == VT_DIM && t.s == U_PCT) { return k, floor(v * 64.0) / 64.0; }
    return k, v;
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
// A name repeat in a subgrid fills the available *lines*, including
// the two outside edges. Fixed name lists on either side take priority.
// Each bracket pair counts once even when it contains no names.
fn sub_line_repeats(es: Es&, first: i64, end: i64, lines: i64, fs: f64) -> i64 {
    var rest = lines;
    var step: i64 = 0;
    for i in first..end {
        let t = es.vt[i];
        if t.t == VT_CHAR && t.s == '[' { rest -= 1; }
        if t.t != VT_FUNC || !str_eq_ascii(es, t.s, "repeat") { continue; }
        let mark = es.vt.len;
        css_tokens(es, t.lo, t.hi);
        var count: i64 = 0;
        for j in mark..es.vt.len { if es.vt[j].t == VT_CHAR && es.vt[j].s == '[' { count += 1; } }
        if es.vt.len > mark {
            let item = es.vt[mark];
            if item.t == VT_IDENT { step = count; }
            else {
                let v = if item.t == VT_NUM { item.a } else { css_calc_tok(es, item, fs, 0.0) };
                if v == v { rest -= count * (floor(min(GRID_TRACK_LIMIT as f64, max(1.0, v)) + 0.5) as! i64); }
            }
        }
        es.vt.resize(mark);
    }
    if step <= 0 { return 0; }
    return max(0, rest / step);
}
// Append the tracks in es.units[lo..hi] to es.gt, an automatic repetition
// `autos` times; and, when es.gn_at says where the tracks start, the lines'
// names to es.gn.
recursive fn track_list(es: Es&, lo: i64, hi: i64, fs: f64, avail: f64, autos: i64, stop: i64 = -1) {
    let mark = es.vt.len;
    css_tokens(es, lo, hi);
    let end = es.vt.len;
    let limit = if stop < 0 { es.gt.len + GRID_TRACK_LIMIT } else { stop };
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
                        var line = es.gt.len - es.gn_at;
                        if es.gn_sub >= 0 { line = es.gn_sub; }
                        es.gn.push(GName { col: es.gn_col, line: line, name: a });
                    }
                    i += 1;
                }
                i += 1;
                if es.gn_sub >= 0 { es.gn_sub += 1; }
            }
            continue;
        }
        if t.t == VT_IDENT && (str_eq_ascii(es, t.s, "subgrid") || str_eq_ascii(es, t.s, "masonry")) { es.gn_sub = 0; continue; }
        if es.gt.len >= limit { break; }
        if t.t == VT_FUNC && str_eq_ascii(es, t.s, "repeat") {
            let m2 = es.vt.len;
            css_tokens(es, t.lo, t.hi);
            // Tokenize before looking for the separator. The count can
            // itself contain commas, as in repeat(max(1, 2), 1fr).
            var p = m2;
            while p < es.vt.len && !(es.vt[p].t == VT_CHAR && es.vt[p].s == ',') { p += 1; }
            let start = if p < es.vt.len { es.vt[p].hi } else { t.hi };
            var n: i64 = 1;
            var fit = false;
            if es.vt.len > m2 {
                let c = es.vt[m2];
                if c.t == VT_NUM { n = min(GRID_TRACK_LIMIT as f64, max(0.0, c.a)) as! i64; }
                else if c.t == VT_FUNC && css_is_math(es, c.s) {
                    let count = css_calc_tok(es, c, fs, 0.0);
                    if count == count { n = floor(min(GRID_TRACK_LIMIT as f64, max(1.0, count)) + 0.5) as! i64; }
                }
                else if c.t == VT_IDENT {
                    n = if es.gn_sub >= 0 { sub_line_repeats(es, mark, end, autos, fs) } else { autos };
                    fit = str_eq_ascii(es, c.s, "auto-fit");
                }
            }
            es.vt.resize(m2);
            n = min(max(n, 0), GRID_TRACK_LIMIT);
            if n == 0 { continue; }
            let g0 = es.gt.len;
            let name0 = es.gn.len;
            let line0 = es.gn_sub;
            // Parse the pattern once. Each copy has identical breadths
            // and names translated by the number of intervening tracks.
            track_list(es, start, t.hi, fs, avail, 0, limit);
            let count = es.gt.len - g0;
            let lines = if line0 >= 0 { es.gn_sub - line0 } else { count };
            let name1 = es.gn.len;
            for r in 1..n {
                if es.gt.len >= limit || es.gn_sub >= GRID_TRACK_LIMIT { break; }
                for j in g0..g0 + count {
                    if es.gt.len >= limit { break; }
                    let copy = es.gt[j];
                    es.gt.push(copy);
                }
                for j in name0..name1 {
                    var copy = es.gn[j];
                    copy.line += r * lines;
                    es.gn.push(copy);
                }
                if line0 >= 0 { es.gn_sub += lines; }
            }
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
fn track_autos(es: Es&, lo: i64, hi: i64, fs: f64, avail: f64, gap: f64, room: f64, fill: bool, sizes: LaneSizes) -> i64 {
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
    for i in g0..es.gt.len { rest += lane_breadth(es.gt[i], sizes); }
    let nrest = es.gt.len - g0;
    es.gt.resize(g0);
    var p = rep.lo;
    while p < rep.hi && es.units[p] as i64 != ',' { p += 1; }
    track_list(es, p + 1, rep.hi, fs, avail, 0);
    var each = 0.0;
    for i in g0..es.gt.len {
        let t = es.gt[i];
        let w = lane_breadth(t, sizes);
        each += max(1.0, w);
    }
    let neach = es.gt.len - g0;
    es.gt.resize(g0);
    es.gn_at = at;
    if neach == 0 { return 1; }
    let q = (room + gap - rest - gap * (nrest as f64)) / (each + gap * (neach as f64));
    var n: i64 = 0;
    if fill { n = -floor(-(q - 0.0001)) as! i64; } else { n = floor(q + 0.0001) as! i64; }
    return min(max(n, 1), GRID_TRACK_LIMIT);
}
// Grid track lists keep their tokens until layout. Resolve font-relative
// lengths in the grid's style, even after measuring a descendant.
fn track_font(es: Es&, st: i64) -> f64 {
    es.cx_st = st;
    es.cx_lh = st;
    es.cx_node = es.styles[st].node;
    return fs_for(es, st);
}
// Tracks of property p of style st; returns how many.
fn track_prop(es: Es&, st: i64, p: i64, avail: f64, autos: i64) -> i64 {
    let v = sv(es, st, p);
    let g0 = es.gt.len;
    if v.k == CV_STR { let s = es.strs[v.s]; es.gn_sub = -1; track_list(es, s.start, s.start + s.len, track_font(es, st), avail, autos); es.gn_sub = -1; }
    else if v.k == CV_KW && v.s != W_NONE && !str_eq_ascii(es, v.s, "subgrid") { var k = GK_AUTO; if v.s == W_MIN_CONTENT { k = GK_MIN; } else if v.s == W_MAX_CONTENT { k = GK_MAX; } es.gt.push(track_new(k, 0.0)); }
    return es.gt.len - g0;
}
// Before the lane count is known an auto-placed item can land in
// any lane. Keep both intrinsic sizes so min-content, max-content and
// fit-content tracks can use the same measurement.
struct LaneSizes { lo: f64 = 0.0, hi: f64 = 0.0 }
fn lane_breadth(t: GTrack, sizes: LaneSizes) -> f64 {
    if t.maxk == GK_PX || t.mink == GK_PX || t.maxk == GK_FR { return track_fixed(t); }
    if t.maxk == GK_MIN { return sizes.lo; }
    if t.fit > 0.0 { return max(sizes.lo, min(t.fit, sizes.hi)); }
    return sizes.hi;
}
// A spanning item can start at any offset in the repeating pattern.
// Each possible run pays for its fixed tracks before the intrinsic
// tracks share the rest. Slide a window to cover long spans in one pass.
fn lane_span(es: const Es&, first: i64, count: i64, span: i64, lo: f64, hi: f64) -> LaneSizes {
    var sizes = LaneSizes {};
    var fixed = 0.0;
    var flexible = 0;
    for i in 0..count {
        let t = es.gt[first + i];
        let copies = span / count + (if i < span % count { 1 } else { 0 });
        if t.mink == GK_PX || t.maxk == GK_PX { fixed += track_fixed(t) * (copies as f64); }
        else { flexible += copies; }
    }
    for i in 0..count {
        if flexible > 0 {
            sizes.lo = max(sizes.lo, (lo - fixed) / (flexible as f64));
            sizes.hi = max(sizes.hi, (hi - fixed) / (flexible as f64));
        }
        if span % count == 0 { break; }
        let prev = es.gt[first + i];
        let next = es.gt[first + (i + span) % count];
        if prev.mink == GK_PX || prev.maxk == GK_PX { fixed -= track_fixed(prev); } else { flexible -= 1; }
        if next.mink == GK_PX || next.maxk == GK_PX { fixed += track_fixed(next); } else { flexible += 1; }
    }
    return sizes;
}
recursive fn lane_contribution(es: Es&, b: i64, rows: bool, gap: f64, size: f64) -> LaneSizes {
    var sizes = LaneSizes {};
    let prop = if rows { X_GRID_TEMPLATE_ROWS } else { X_GRID_TEMPLATE_COLUMNS };
    // Estimate a repetition count first. The final track sizes will
    // use each span's contributions at the available positions.
    let v = sv(es, es.boxes[b].st, prop);
    if v.k != CV_STR || !s_says(es, es.boxes[b].st, prop, "repeat(") { return sizes; }
    let first = es.gt.len;
    // A percentage is still a fixed track when the available size is
    // initially indefinite. Do not turn it into a content-sized lane.
    let count = track_prop(es, es.boxes[b].st, prop, max(0.0, size), 1);
    var flexible = 0;
    for i in first..es.gt.len {
        let t = es.gt[i];
        if t.mink != GK_PX && t.maxk != GK_PX && t.maxk != GK_FR { flexible += 1; }
    }
    if flexible == 0 { es.gt.resize(first); return sizes; }
    let start = if rows { X_GRID_ROW_START } else { X_GRID_COLUMN_START };
    let end = if rows { X_GRID_ROW_END } else { X_GRID_COLUMN_END };
    // Estimate over one repetition. Even an item pinned to a later
    // line contributes here. Only the final pass knows its position.
    let gm = es.gi.len;
    var item = es.boxes[b].first;
    while item >= 0 {
        let c = item;
        let box = es.boxes[c];
        item = box.next;
        if box.out >= 3 { continue; }
        var span = 1;
        if !box.anon {
            let _at, n = grid_span(es, box.st, start, end, count, es.gn.len, !rows);
            span = max(1, n);
        }
        es.gi.push(GItem { box: c, c: 0, r: 0, cs: if rows { 1 } else { span }, rs: if rows { span } else { 1 },
            known_h: -1.0, lane_axis: if rows { 2 } else { 1 } });
    }
    // Use the same descendant spans, outer edges and gutter shares as
    // final sizing. A subgrid's own preferred size is not a substitute.
    let nm = es.gn.len;
    let trial = GridS { owner: b, t0: first, gm: gm, nm: nm, fill_x: rows, fill_y: !rows };
    grid_ghosts(es, trial, gm, es.gi.len, nm, gap, gap, gap, gap);
    for i in gm..es.gi.len {
        let g = es.gi[i];
        if ghostly(g, rows) { continue; }
        let c = g.box;
        let span = if rows { g.rs } else { g.cs };
        var lo = 0.0;
        var hi = 0.0;
        // Edge projections have no content. Measure other items with
        // percentages unresolved until their tracks acquire a size.
        if g.ghost & 8 == 0 {
            box_edges(es, c, 0.0);
            if rows {
                var h = height_prop(es, c, X_HEIGHT, -1.0);
                if h < 0.0 {
                    // A percentage image height depends on the eventual
                    // row. The container height would size one full row.
                    let ih = es.ih;
                    es.ih = -1.0;
                    let w = fit_width(es, c, -1.0, GT_INF);
                    es.ih = ih;
                    lay(es, c, w, -1.0, -1.0);
                    h = es.boxes[c].h;
                }
                lo = clamp_h(es, c, h, -1.0) + bx_mt(es, c) + bx_mb(es, c);
                hi = lo;
            } else {
                let a, z = intrinsic(es, c);
                lo = a + bx_ml(es, c) + bx_mr(es, c);
                hi = z + bx_ml(es, c) + bx_mr(es, c);
            }
        }
        let edges = if rows { g.yt + g.yb } else { g.xl + g.xr };
        lo += edges; hi += edges;
        let gaps = gap * ((span - 1) as f64);
        if span > 1 && flexible < count {
            let required = lane_span(es, first, count, span, lo - gaps, hi - gaps);
            sizes.lo = max(sizes.lo, required.lo);
            sizes.hi = max(sizes.hi, required.hi);
        } else {
            sizes.lo = max(sizes.lo, (lo - gaps) / (span as f64));
            sizes.hi = max(sizes.hi, (hi - gaps) / (span as f64));
        }
    }
    grid_close(es, trial);
    return sizes;
}
// The repetitions of grid b's template along an axis, `size` long or -1.
recursive fn grid_autos(es: Es&, b: i64, rows: bool, size: f64, gap: f64, cbh: f64, lanes: bool) -> i64 {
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
        if rows { let of = cbh; mx = height_prop(es, b, X_MAX_HEIGHT, of); mn = height_prop(es, b, X_MIN_HEIGHT, of); e = vedge(es, b); }
        else { let of = if es.grid_of == b { es.grid_in } else { -1.0 }; mx = width_prop(es, b, X_MAX_WIDTH, of); mn = width_prop(es, b, X_MIN_WIDTH, of); e = hedge(es, b); }
        // The transferred minimum is a floor. A definite maximum in this
        // axis still limits it, and an explicit minimum takes precedence.
        if !rows {
            let r = aspect_of(es, b);
            if r > 0.0 {
                let hi = height_prop(es, b, X_MAX_HEIGHT, cbh);
                let lo = height_prop(es, b, X_MIN_HEIGHT, cbh);
                if lo >= 0.0 {
                    var floor = transfer_width(es, b, lo, r);
                    if mx >= 0.0 { floor = min(floor, mx); }
                    mn = max(mn, floor);
                }
                if hi >= 0.0 {
                    let ceiling = transfer_width(es, b, max(hi, lo), r);
                    if mx < 0.0 || ceiling < mx { mx = ceiling; }
                }
            }
        }
        if mx >= 0.0 { room = max(0.0, max(mx, mn) - e); }
        else if mn >= 0.0 { room = max(0.0, mn - e); fill = true; }
    }
    var sizes = LaneSizes {};
    if lanes { sizes = lane_contribution(es, b, rows, gap, size); }
    // Resolve percentage tracks against the minimum used for filling.
    let basis = if lanes && fill { room } else { size };
    return track_autos(es, s.start, s.start + s.len, track_font(es, st), basis, gap, room, fill, sizes);
}
// All the tracks of an axis: `before` implicit ones, the template's, and as
// many after them as it takes to make n.
fn grid_tracks(es: Es&, b: i64, rows: bool, size: f64, autos: i64, before: i64, n: i64) {
    let st = es.boxes[b].st;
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
fn grid_areas(es: Es&, st: i64, sub_c: i64, sub_r: i64) -> i64, i64 {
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
        let c0 = if sub_c > 0 { max(0, min(sub_c, a.c0)) } else { a.c0 };
        let c1 = if sub_c > 0 { max(0, min(sub_c, a.c1)) } else { a.c1 };
        let r0 = if sub_r > 0 { max(0, min(sub_r, a.r0)) } else { a.r0 };
        let r1 = if sub_r > 0 { max(0, min(sub_r, a.r1)) } else { a.r1 };
        es.gn.push(GName { col: true, line: c0, name: s0, area: true });
        es.gn.push(GName { col: true, line: c1, name: s1, area: true });
        es.gn.push(GName { col: false, line: r0, name: s0, area: true });
        es.gn.push(GName { col: false, line: r1, name: s1, area: true });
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
// Save the auto-fit range before discarding the trial tracks.
fn lane_fit(es: const Es&, first: i64, lanes: bool) -> i64, i64 {
    if !lanes { return 0, 0; }
    var start = 0;
    var end = 0;
    for k in first..es.gt.len {
        if es.gt[k].afit {
            if end == 0 { start = k - first; }
            end = k - first + 1;
        }
    }
    return start, end;
}
// Place lane items in document order. Record the next free stack
// level for each lane so that a later span cannot backfill a hole
// underneath a previous span. The normal Grid cursor scans whole rows.
fn grid_place_lanes(es: Es&, gm: i64, rows: bool, count: i64, fit: i64, fit_end: i64, repeats: i64, reverse: bool) -> i64, i64 {
    if count <= 0 { return 0, 0; }
    let mark = es.grid_lines.len;
    for k in count { es.grid_lines.push(0.0); }
    // Before placement auto-fit reserves the sum of automatic spans.
    // Definite positions can also keep a lane open beyond that prefix.
    var budget = 0;
    for i in gm..es.gi.len {
        let g = es.gi[i];
        let pos = if rows { g.r } else { g.c };
        let span = if rows { g.rs } else { g.cs };
        if pos < 0 { budget += span; }
    }
    // With automatic items, the collapse window has one slot per
    // repetition in template order. Track reversal changes the cursor
    // only. Without automatic items, check every repeated track.
    let first = max(fit, budget);
    let end = if budget > 0 { min(fit_end, fit + repeats) } else { fit_end };
    for k in first..end { es.grid_lines[mark + k] = -1.0; }
    for i in gm..es.gi.len {
        let g = es.gi[i];
        let pos = if rows { g.r } else { g.c };
        let span = if rows { g.rs } else { g.cs };
        if pos < 0 { continue; }
        for k in pos..pos + span { es.grid_lines[mark + k] = 0.0; }
    }
    var cursor = 0;
    for i in gm..es.gi.len {
        let g = es.gi[i];
        let pos = if rows { g.r } else { g.c };
        let span = if rows { g.rs } else { g.cs };
        var best = GT_INF;
        var start = 0;
        for offset in (if pos >= 0 { 1 } else { count }) {
            let rank = (cursor + offset) % count;
            let at = if pos >= 0 { pos } else if reverse { count - rank - span } else { rank };
            if at < 0 || at + span > count { continue; }
            var level = 0.0;
            for k in at..at + span {
                let h = es.grid_lines[mark + k];
                if h < 0.0 { level = GT_INF; break; }
                level = max(level, h);
            }
            if level < best { start = at; best = level; }
            if best == 0.0 { break; }
        }
        es.gi[i].locked = pos >= 0;
        if pos < 0 { es.gi[i].lane_axis = if rows { 2 } else { 1 }; }
        if best == GT_INF { continue; }
        if rows { es.gi[i].r = start; es.gi[i].c = best as! i64; }
        else { es.gi[i].c = start; es.gi[i].r = best as! i64; }
        for k in start..start + span { es.grid_lines[mark + k] = best + 1.0; }
        if pos < 0 { cursor = if reverse { count - start } else { start + span }; }
    }
    es.grid_lines.resize(mark);
    return first, end;
}
// A grid laid out on es.gt (columns, then rows) and es.gi, with the lines'
// names in es.gn: how many columns and rows, how many of them come before the
// explicit ones and how many those are, and the repetitions in the template.
struct GridS { owner: i64 = -1, t0: i64, gm: i64, nm: i64, nc: i64 = 1, nr: i64 = 0, oc: i64 = 0, orw: i64 = 0, ec: i64 = 0, er: i64 = 0, ac: i64 = 1, ar: i64 = 1, sub: SubGrid = SubGrid {}, dense: bool = false, fill_x: bool = false, fill_y: bool = false, stack_rows: bool = false, stack_cols: bool = false, reverse_x: bool = false, reverse_y: bool = false, rows_resolved: bool = false }
recursive fn grid_setup(es: Es&, b: i64, cw: f64, ch: f64, cgap: f64, rgap: f64, cbh: f64, empty: bool = false) -> GridS {
    let st = es.boxes[b].st;
    var s = GridS { owner: b, t0: es.gt.len, gm: es.gi.len, nm: es.gn.len };
    let gm = s.gm;
    var sg = SubGrid {};
    if bx_sub(es, b) >= 0 { sg = es.subs[bx_sub(es, b)]; }
    let display = s_kw(es, st, X_DISPLAY);
    let lanes = !empty && (display == W_GRID_LANES || display == W_INLINE_GRID_LANES);
    s.ac = if sg.cs > 0 { sg.cs + 1 } else { grid_autos(es, b, false, cw, cgap, cbh, lanes) };
    s.ar = if sg.rs > 0 { sg.rs + 1 } else { grid_autos(es, b, true, ch, rgap, cbh, lanes) };
    s.sub = sg;
    // the parent's lines have the names it gives them here too
    let gn_end = min(sg.n1, es.gn.len);
    // A direction change reverses explicit line names on both axes.
    // Implicit area lines keep their clipped local indices. Physical
    // track sizes still follow the writing modes in sub_sizes.
    let flip_names = sg.n0 < gn_end && is_rtl(es, b) != is_rtl(es, es.boxes[b].parent);
    var gi_n = sg.n0;
    while gi_n < gn_end {
        let n = es.gn[gi_n];
        let col = n.col != sg.cross;
        let span = if col { sg.cs } else { sg.rs };
        let off_l = if col { sg.c } else { sg.r };
        if n.area && gi_n + 1 < gn_end && es.gn[gi_n + 1].area && es.gn[gi_n + 1].col == n.col {
            let n2 = es.gn[gi_n + 1];
            let l0 = n.line - off_l;
            let l1 = n2.line - off_l;
            if span > 0 && l1 >= 0 && l0 <= span {
                let c0 = max(0, min(span, l0));
                let c1 = max(0, min(span, l1));
                es.gn.push(GName { col: col, line: c0, name: n.name, area: true });
                es.gn.push(GName { col: col, line: c1, name: n2.name, area: true });
            }
            gi_n += 2;
            continue;
        }
        let line = n.line - off_l;
        if span > 0 && line >= 0 && line <= span {
            es.gn.push(GName { col: col, line: if flip_names { span - line } else { line }, name: n.name, area: n.area });
        }
        gi_n += 1;
    }

    let acols, arows = grid_areas(es, st, sg.cs, sg.rs);
    es.gn_at = s.t0;
    es.gn_col = true;
    let tcols = if sg.cs > 0 || !is_subgrid_kw(es, st, X_GRID_TEMPLATE_COLUMNS) { track_prop(es, st, X_GRID_TEMPLATE_COLUMNS, cw, s.ac) } else { 0 };
    let col_fit, col_end = lane_fit(es, s.t0, lanes);
    es.gt.resize(s.t0);
    es.gn_col = false;
    let trows = if sg.rs > 0 || !is_subgrid_kw(es, st, X_GRID_TEMPLATE_ROWS) { track_prop(es, st, X_GRID_TEMPLATE_ROWS, ch, s.ar) } else { 0 };
    let row_fit, row_end = lane_fit(es, s.t0, lanes);
    es.gt.resize(s.t0);
    es.gn_at = -1;
    s.ec = max(tcols, acols);
    s.er = max(trows, arows);
    if sg.cs > 0 { s.ec = sg.cs; }
    if sg.rs > 0 { s.er = sg.rs; }
    var dense = false;
    var by_col = false;
    let fv = sv(es, st, X_GRID_AUTO_FLOW);
    if fv.k == CV_KW { by_col = fv.s == W_COLUMN; dense = fv.s == W_DENSE; }
    else if fv.k == CV_STR { dense = true; by_col = es.strs[fv.s].len > 0 && es.units[es.strs[fv.s].start] as i64 == 'c'; }
    // Grid lanes fill across their track axis. With normal direction a
    // row template alone selects rows, which advance down each column.
    var stack = false;
    var track_reverse = false;
    var fill_reverse = false;
    var natural_stack = true;
    if lanes {
        let direction, _owner = style_kept(es, es.cvars[..], es.styles[..], st,
            [atom(es, "grid-lanes-direction"), atom(es, "grid-lanes")], false, false);
        let dir = if direction >= 0 { es.cvars[direction].val } else { -1 };
        // Areas supply implicit line names and can extend either axis.
        // Only a track list (including inherited tracks) sets direction.
        by_col = if dir >= 0 && has_word(es, dir, W_ROW, false) { true }
            else { !(dir >= 0 && has_word(es, dir, W_COLUMN, false)) &&
                (trows > 0 || sg.rs > 0) && tcols == 0 && sg.cs == 0 };
        if dir >= 0 {
            track_reverse = has_word(es, dir, atom(es, "track-reverse"), false);
            fill_reverse = has_word(es, dir, atom(es, "fill-reverse"), false);
            s.reverse_x = if by_col { fill_reverse } else { track_reverse };
            s.reverse_y = if by_col { track_reverse } else { fill_reverse };
        }
        let pack = style_kept_value(es, st, atom(es, "grid-lanes-pack"));
        dense = true;
        s.dense = pack.k == CV_STR && has_word(es, pack.s, W_DENSE, false);
        // A single parallel row still sizes its stack independently.
        // Orthogonal items inherit the other physical axis. Multiple
        // inherited lanes advance separately under another lane grid.
        let inherited = sg.rs > 0 || sg.cs > 0;
        if !inherited {
            stack = !is_subgrid_kw(es, st, X_GRID_TEMPLATE_COLUMNS) && !is_subgrid_kw(es, st, X_GRID_TEMPLATE_ROWS);
        } else if by_col && sg.rs == 1 && sg.cs == 0 && !sg.cross {
            stack = true;
        } else if (by_col && sg.rs > 1 && sg.cs == 0) || (!by_col && sg.cs > 1 && sg.rs == 0) {
            let outer = s_kw(es, es.boxes[es.boxes[b].parent].st, X_DISPLAY);
            stack = outer == W_GRID_LANES || outer == W_INLINE_GRID_LANES;
        }
        var child = es.boxes[b].first;
        while child >= 0 {
            let item = es.boxes[child];
            if item.out < 3 {
                let p = if by_col { X_WIDTH } else { X_HEIGHT };
                let size = s_kw(es, item.st, p);
                if item.anon || (size != W_AUTO && size != W_MIN_CONTENT && size != W_MAX_CONTENT && size != W_FIT_CONTENT &&
                    (sv(es, item.st, p).k != CV_LEN || s_pct(es, item.st, p))) { natural_stack = false; }
            }
            child = item.next;
        }
        // Subgrids inherit spacing on the track axis only. The fill
        // axis has independent stacks, with no shared tracks to project.
        s.fill_x = by_col && (!inherited || stack);
        s.fill_y = !by_col && (!inherited || stack);
        s.stack_cols = stack && (s.dense || natural_stack) && by_col;
        s.stack_rows = stack && (s.dense || natural_stack) && !by_col;
    }
    var c = if empty { -1 } else { es.boxes[b].first };
    while c >= 0 {
        if es.boxes[c].out < 3 {
            var g = GItem { box: c, c: GRID_ANY, r: GRID_ANY, cs: 1, rs: 1 };
            if !es.boxes[c].anon {
                let cst = es.boxes[c].st;
                let a, n = grid_span(es, cst, X_GRID_COLUMN_START, X_GRID_COLUMN_END, s.ec, s.nm, true);
                g.c = a; g.cs = n;
                let a2, n2 = grid_span(es, cst, X_GRID_ROW_START, X_GRID_ROW_END, s.er, s.nm, false);
                g.r = a2; g.rs = n2;
                if stack {
                    if by_col { g.c = GRID_ANY; g.cs = 1; }
                    else { g.r = GRID_ANY; g.rs = 1; }
                }
                // there is nothing past a subgrid's lines
                if sg.cs > 0 { if g.c == GRID_ANY { g.cs = min(g.cs, sg.cs); } else { let z = max(1, min(sg.cs, g.c + g.cs)); g.c = max(0, min(g.c, sg.cs - 1)); g.cs = max(1, z - g.c); } }
                if sg.rs > 0 { if g.r == GRID_ANY { g.rs = min(g.rs, sg.rs); } else { let z = max(1, min(sg.rs, g.r + g.rs)); g.r = max(0, min(g.r, sg.rs - 1)); g.rs = max(1, z - g.r); } }
                if g.c != GRID_ANY { s.oc = max(s.oc, -g.c); }
                if g.r != GRID_ANY { s.orw = max(s.orw, -g.r); }
            }
            es.gi.push(g);
        }
        c = es.boxes[c].next;
    }
    // Only in-flow items can require implicit tracks. An empty axis
    // still has a grid line, but no track for an abspos child to span.
    var nc = s.ec + s.oc;
    var nr = s.er + s.orw;
    for i in gm..es.gi.len {
        if es.gi[i].c != GRID_ANY { es.gi[i].c += s.oc; }
        if es.gi[i].r != GRID_ANY { es.gi[i].r += s.orw; }
        let g = es.gi[i];
        if g.c >= 0 { nc = max(nc, g.c + g.cs); } else if !by_col || g.r < 0 { nc = max(nc, g.cs); }
        if g.r >= 0 { nr = max(nr, g.r + g.rs); } else if by_col { nr = max(nr, g.rs); }
    }
    if gm < es.gi.len {
        if by_col { nr = max(nr, 1); } else { nc = max(nc, 1); }
    }
    var lane_first = 0;
    var lane_end = 0;
    if stack {
        let before = if by_col { s.orw } else { s.oc };
        let count = if by_col { nr } else { nc };
        let fit = if by_col { row_fit } else { col_fit };
        let fit_end = if by_col { row_end } else { col_end };
        let first, end = grid_place_lanes(es, gm, by_col, count, min(count, before + fit),
            min(count, before + fit_end), if by_col { s.ar } else { s.ac }, track_reverse);
        lane_first = first;
        lane_end = end;
    }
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
    for i in gm..es.gi.len {
        if sg.cs > 0 && es.gi[i].c + es.gi[i].cs > sg.cs { es.gi[i].c = max(0, sg.cs - es.gi[i].cs); }
        if sg.rs > 0 && es.gi[i].r + es.gi[i].rs > sg.rs { es.gi[i].r = max(0, sg.rs - es.gi[i].rs); }
    }
    if sg.cs > 0 { nc = sg.cs; }
    if sg.rs > 0 { nr = sg.rs; }
    for i in gm..es.gi.len { let g = es.gi[i]; nc = max(nc, g.c + g.cs); nr = max(nr, g.r + g.rs); }
    // Reverse the implicit stacking levels after placement, before sizing.
    // Definite positions and line names on the track axis keep their indices.
    if stack && fill_reverse {
        for i in gm..es.gi.len {
            let item = es.gi[i];
            if by_col { es.gi[i].c = nc - item.c - item.cs; }
            else { es.gi[i].r = nr - item.r - item.rs; }
        }
    }
    s.nc = nc;
    s.nr = nr;
    grid_tracks(es, b, false, cw, s.ac, s.oc, nc);
    grid_tracks(es, b, true, ch, s.ar, s.orw, nr);
    // Use the same collapse window after sizing the track list.
    for rows in [false, true] {
        let lanes_axis = stack && rows == by_col;
        let base = s.t0 + (if rows { nc } else { 0 });
        let first = if lanes_axis { lane_first } else { 0 };
        let end = if lanes_axis { lane_end } else if rows { nr } else { nc };
        for i in first..end {
            if !es.gt[base + i].afit { continue; }
            var used = false;
            for j in gm..es.gi.len {
                let g = es.gi[j];
                let pos = if rows { g.r } else { g.c };
                let span = if rows { g.rs } else { g.cs };
                if i >= pos && i < pos + span { used = true; break; }
            }
            if !used { track_collapse(es, base + i); }
        }
    }
    return s;
}
fn is_subgrid_kw(es: const Es&, st: i64, p: i64) -> bool {
    let v = sv(es, st, p);
    if v.k != CV_STR && v.k != CV_KW { return false; }
    let s = es.strs[v.s];
    return s.len >= 7 && es.units[s.start] as i64 == 's' && es.units[s.start + 1] as i64 == 'u' && es.units[s.start + 3] as i64 == 'g';
}
// Does an axis of b have the tracks of the grid it's in?
fn is_subgrid(es: const Es&, b: i64, rows: bool) -> bool {
    let x = es.boxes[b];
    if x.kind != BX_GRID || x.anon || x.out >= 3 || x.parent < 0 || es.boxes[x.parent].kind != BX_GRID { return false; }
    if cq_type(es, x.st) != 0 { return false; }
    let cv = sv(es, x.st, X_CONTAIN);
    if (cv.k == CV_STR || cv.k == CV_KW && cv.s != W_NONE) && (s_word(es, x.st, X_CONTAIN, W_STRICT) || s_says(es, x.st, X_CONTAIN, "layout") || s_says(es, x.st, X_CONTAIN, "paint") || s_says(es, x.st, X_CONTAIN, "content")) { return false; }
    return is_subgrid_kw(es, x.st, if rows { X_GRID_TEMPLATE_ROWS } else { X_GRID_TEMPLATE_COLUMNS });
}
// Effective gap of subgrid b along an axis, inheriting parent_gap when normal.
fn sub_eff_gap(es: Es&, b: i64, rows: bool, parent_gap: f64, size: f64) -> f64 {
    let p = if rows { X_ROW_GAP } else { X_COLUMN_GAP };
    if s_kw(es, es.boxes[b].st, p) == W_NORMAL { return parent_gap; }
    return s_len(es, es.boxes[b].st, p, size);
}
// How much more of a gap than its parent's a subgrid has either side of a line.
fn sub_gap(es: Es&, b: i64, rows: bool, gap: f64, size: f64) -> f64 {
    let p = if rows { X_ROW_GAP } else { X_COLUMN_GAP };
    if s_kw(es, es.boxes[b].st, p) == W_NORMAL { return 0.0; }
    return (s_len(es, es.boxes[b].st, p, size) - gap) / 2.0;
}
// A subgrid inherits tracks along physical axes. Its line names, spans
// and layout use its own logical axes. The parent still measures the
// projected descendant contributions in its original track order.
fn sub_axes(es: const Es&, b: i64, root: i64) -> bool, bool, bool {
    let v = sv(es, es.boxes[b].st, X_WRITING_MODE);
    let cross = writing_axis(v.s) != 0;
    let rtl = is_rtl(es, b);
    let right = is_rtl(es, root);
    if es.axis_box < 0 {
        let axis = writing_axis(v.s);
        if cross { return true, (axis < 0) != right, (axis == 2) != rtl; }
        return false, rtl != right, false;
    }
    let up = es.axis_lr && es.axis_sideways;
    if cross { return true, up != right, rtl != !es.axis_lr; }
    let axis = if v.a > 0.0 { writing_axis(es.axis_styles[(v.a as! i64) - 1].mode.s) } else { 0 };
    return false, (rtl != right) != (up != (axis == 2)), axis != 0 && (axis > 0) != es.axis_lr;
}
// The items of the subgrids among items gm..ge, which what is in a grid's
// tracks takes into account, onto es.gi.
recursive fn grid_ghosts(es: Es&, s: GridS, gm: i64, ge: i64, nm1: i64, root_cgap: f64, root_rgap: f64, cur_cgap: f64, cur_rgap: f64) {
    for i in gm..ge {
        let g = es.gi[i];
        let b = g.box;
        if es.boxes[b].kind != BX_GRID { continue; }
        bx_set_sub(es, b, -1);
        let cross, back_x, back_y = sub_axes(es, b, s.owner);
        let cols = !s.fill_x && g.ghost & 2 == 0 && is_subgrid(es, b, cross);
        let rows = !s.fill_y && g.ghost & 1 == 0 && is_subgrid(es, b, !cross);
        if !cols && !rows { continue; }
        var hull: i64 = 0;
        if cols { hull += 1; }
        if rows { hull += 2; }
        es.gi[i].hull = hull;
        bx_set_sub(es, b, es.subs.len);
        let cs = if cols { g.cs } else { 0 };
        let rs = if rows { g.rs } else { 0 };
        box_edges(es, b, 0.0);
        let x = es.boxes[b];
        let eff_c = sub_eff_gap(es, b, cross, cur_cgap, 0.0);
        let eff_r = sub_eff_gap(es, b, !cross, cur_rgap, 0.0);
        // The ancestor that owns the tracks also forms the baseline
        // groups. Keep its projection when an intervening subgrid
        // lays out the same descendants in the same coordinate system.
        var projected = es.gi.len;
        let ancestor = grid_projection(es, s, i);
        if ancestor >= 0 && !s.sub.cross && !s.sub.back_r &&
            (es.gi[ancestor].hull & hull) == hull && es.gi[ancestor].projected_children >= 0 {
            projected = es.gi[ancestor].projected_children;
        }
        es.gi[i].projected_children = projected;
        es.subs.push(SubGrid {
            projected: projected, cross: cross,
            back_c: if cross { back_y } else { back_x },
            back_r: if cross { back_x } else { back_y },
            cs: if cross { rs } else { cs }, rs: if cross { cs } else { rs },
            c: if cross { g.r - s.orw } else { g.c - s.oc },
            r: if cross { g.c - s.oc } else { g.r - s.orw },
            // An auto-placed lane has no definite parent lines to
            // inherit. The subgrid can still declare local names.
            n0: s.nm, n1: if (s.fill_y || s.fill_x) && g.lane_axis != 0 { s.nm } else { nm1 },
            cgap: if cross { eff_r } else { eff_c },
            rgap: if cross { eff_c } else { eff_r }
        });
        let rtl = is_rtl(es, s.owner);
        let left = lb_ml(es, x) + lb_bl(es, x) + lb_pl(es, x);
        let right = lb_mr(es, x) + lb_br(es, x) + lb_pr(es, x);
        let start = if rtl { right } else { left };
        let finish = if rtl { left } else { right };
        let cg = (eff_c - root_cgap) / 2.0;
        let rg = (eff_r - root_rgap) / 2.0;
        // Standalone definite row tracks on a column-subgrid supply known heights to projected items.
        var sub_ch = -1.0;
        let inherit_standalone_rows = cols && !rows && !cross && g.known_h >= 0.0 && is_subgrid(es, b, true);
        if cols && !rows && !cross {
            let h_own = height_prop(es, b, X_HEIGHT, g.known_h);
            if h_own >= 0.0 { sub_ch = max(0.0, h_own - vedge(es, b)); }
            else if g.known_h >= 0.0 && (inherit_standalone_rows || grid_tall(es, es.boxes[b].parent, b)) {
                sub_ch = max(0.0, g.known_h - lb_mt(es, x) - lb_mb(es, x) - vedge(es, b));
            }
        }
        let m = es.gi.len;
        let q = grid_setup(es, b, -1.0, sub_ch, if cross { eff_r } else { eff_c }, if cross { eff_c } else { eff_r }, g.known_h);
        let e = es.gi.len;
        var has_sub_rows = false;
        if cols && !rows && !cross && !inherit_standalone_rows && q.nr > 0 {
            let qrt = q.t0 + q.nc;
            var any_def = sub_ch >= 0.0;
            if !any_def { for k in qrt..qrt + q.nr { if es.gt[k].mink == GK_PX && es.gt[k].maxk == GK_PX { any_def = true; break; } } }
            if any_def {
                let srgap = s_len(es, x.st, X_ROW_GAP, max(0.0, sub_ch));
                track_size(es, qrt, q.nr, m, true, sub_ch, srgap, grid_stretches(s_kw(es, x.st, X_ALIGN_CONTENT)), 0);
                let _rh = track_positions(es, qrt, q.nr, sub_ch, s_kw(es, x.st, X_ALIGN_CONTENT), false);
                has_sub_rows = true;
            }
        }
        for j in m..e {
            var o = es.gi[j];
            var kh = -1.0;
            if inherit_standalone_rows { kh = sub_ch; }
            else if has_sub_rows {
                let qrt = q.t0 + q.nc;
                var def_span = true;
                for k in o.r..o.r + o.rs {
                    let t = es.gt[qrt + k];
                    if !(sub_ch >= 0.0 && (t.maxk == GK_FR || t.mink == GK_PX || t.maxk == GK_PX) || t.mink == GK_PX && t.maxk == GK_PX) { def_span = false; break; }
                }
                if def_span {
                    kh = es.gt[qrt + o.r + o.rs - 1].pos + es.gt[qrt + o.r + o.rs - 1].base - es.gt[qrt + o.r].pos;
                }
            }
            if cross { o = GItem { lane_axis: if o.lane_axis == 0 { 0 } else { 3 - o.lane_axis }, box: o.box, c: o.r, r: o.c, cs: o.rs, rs: o.cs }; }
            if cols && back_x { o.c = g.cs - o.c - o.cs; }
            if rows && back_y { o.r = g.rs - o.r - o.rs; }
            box_edges(es, o.box, 0.0);
            // Descendants follow the outer item's possible placements,
            // even when a grid line fixes their position within it.
            // An automatic child may reach either edge, even if its
            // subgrid is fixed. Include the inherited edge costs when
            // sizing possible starts independently of the trial position.
            let axis = if o.lane_axis == 1 && cols || o.lane_axis == 2 && rows { o.lane_axis } else { g.lane_axis };
            var n = GItem { lane_axis: axis, box: o.box, known_h: kh, c: g.c, r: g.r, cs: g.cs, rs: g.rs };
            n.ghost = 4 + (if cols { 0 } else { 2 }) + (if rows { 0 } else { 1 });
            // A horizontal island in a vertical flow keeps the boxes of
            // its descendants in screen axes until paint.
            if es.axis_box >= 0 && cross { n.ghost += 16; }
            if cols {
                n.c = g.c + o.c; n.cs = o.cs;
                n.xl = if o.c == 0 || o.lane_axis == 1 { g.xl + start } else { cg };
                n.xr = if o.c + o.cs >= g.cs || o.lane_axis == 1 { g.xr + finish } else { cg };
            }
            if rows {
                n.r = g.r + o.r; n.rs = o.rs;
                n.yt = if o.r == 0 || o.lane_axis == 2 { g.yt + lb_mt(es, x) + lb_bt(es, x) + lb_pt(es, x) } else { rg };
                n.yb = if o.r + o.rs >= g.rs || o.lane_axis == 2 { g.yb + lb_mb(es, x) + lb_bb(es, x) + lb_pb(es, x) } else { rg };
            }
            // An automatic leaf can meet either outside edge, but
            // cannot touch both at once unless it spans the subgrid.
            // A nested subgrid instead passes both insets to its items.
            if o.lane_axis != 0 {
                let turn, _back_c, _back_r = sub_axes(es, o.box, s.owner);
                if cols && o.lane_axis == 1 && o.cs < g.cs && !is_subgrid(es, o.box, turn) {
                    n.xl = max(n.xl, n.xr);
                    n.xr = cg;
                }
                if rows && o.lane_axis == 2 && o.rs < g.rs && !is_subgrid(es, o.box, !turn) {
                    n.yt = max(n.yt, n.yb);
                    n.yb = rg;
                }
            }
            es.gi[j] = n;
        }
        es.gt.resize(q.t0);
        // and the edges of the subgrid
        for k in 2 {
            if k == 0 && cols || k == 1 && rows {
                var n = GItem { lane_axis: g.lane_axis, box: b, c: g.c, r: g.r, cs: g.cs, rs: g.rs };
                n.ghost = 12 + (if k == 0 { 1 } else { 2 });
                var z = n;
                if k == 0 {
                    n.cs = 1; z.c = g.c + g.cs - 1; z.cs = 1;
                    n.xl = g.xl + start; z.xr = g.xr + finish;
                }
                else {
                    n.rs = 1; z.r = g.r + g.rs - 1; z.rs = 1;
                    n.yt = g.yt + lb_mt(es, x) + lb_bt(es, x) + lb_pt(es, x);
                    z.yb = g.yb + lb_mb(es, x) + lb_bb(es, x) + lb_pb(es, x);
                }
                if k == 0 && g.cs == 1 || k == 1 && g.rs == 1 { n.xr = z.xr; n.yb = z.yb; }
                // Even an empty inherited track needs room for its share
                // of a larger inner gutter. All interior tracks have the
                // same contribution, so project just one representative.
                else if g.lane_axis == k + 1 {
                    if k == 0 { n.xr = cg; z.xl = cg; }
                    else { n.yb = rg; z.yt = rg; }
                    if k == 0 && g.cs > 2 || k == 1 && g.rs > 2 {
                        var middle = n;
                        if k == 0 { middle.c += 1; middle.xl = cg; }
                        else { middle.r += 1; middle.yt = rg; }
                        es.gi.push(middle);
                    }
                }
                es.gi.push(n);
                es.gi.push(z);
            }
        }
        let nm2 = es.gn.len;
        grid_ghosts(es, GridS { owner: s.owner, t0: s.t0, gm: m, nm: q.nm, oc: g.c, orw: g.r }, m, e, nm2, root_cgap, root_rgap, eff_c, eff_r);
        es.gn.resize(q.nm);
    }
}
// Tells the subgrid that is item g the sizes of its tracks, the grid's from t0.
fn sub_sizes(es: Es&, g: GItem, t0: i64, rows: bool, gap: f64) {
    let b = g.box;
    let x = es.boxes[b];
    if lb_sub(es, x) < 0 { return; }
    let sg = es.subs[lb_sub(es, x)];
    let child_rows = rows != sg.cross;
    let n = if child_rows { sg.rs } else { sg.cs };
    let back = if child_rows { sg.back_r } else { sg.back_c };
    if n <= 0 { return; }
    let at = t0 + (if rows { g.r } else { g.c });
    let rtl = !rows && is_rtl(es, x.parent);
    let left = lb_ml(es, x) + lb_bl(es, x) + lb_pl(es, x);
    let right = lb_mr(es, x) + lb_br(es, x) + lb_pr(es, x);
    let before = if rows { lb_mt(es, x) + lb_bt(es, x) + lb_pt(es, x) } else if rtl { right } else { left };
    let after = if rows { lb_mb(es, x) + lb_bb(es, x) + lb_pb(es, x) } else if rtl { left } else { right };
    let o = es.gt[at].pos + before;
    let last = es.gt[at + n - 1];
    let end = track_end(last) - after;
    // Percentage gaps use the final content size of the subgrid.
    let d = sub_gap(es, b, child_rows, gap, max(0.0, end - o));
    let k = es.sub_at.len;
    for j in n {
        let i = if back { n - 1 - j } else { j };
        let t = es.gt[at + i];
        var a = t.pos + d;
        var z = track_end(t) - d;
        if i == 0 { a = o; if i < n - 1 { z = max(track_end(t), a) - d; } }
        if i == n - 1 { z = track_end(t) - after; if i > 0 { a = min(t.pos, z) + d; } }
        es.sub_at.push(if back { end - z } else { a - o });
        // Keep both edges. A gap wider than the inherited track can
        // put the end before the start. Only the final span clamps to zero.
        es.sub_at.push(z - a);
    }
    if child_rows { es.subs[lb_sub(es, x)].rt = k; } else { es.subs[lb_sub(es, x)].ct = k; }
    bx_set_lw(es, b, -1.0);
}
// Gives n tracks from t0 the sizes at k in es.sub_at.
fn sub_tracks(es: Es&, t0: i64, n: i64, k: i64) -> f64 {
    var end = 0.0;
    for i in n {
        let p = es.sub_at[k + i * 2];
        let extent = es.sub_at[k + i * 2 + 1];
        let w = max(0.0, extent);
        es.gt[t0 + i].overlap = w - extent;
        es.gt[t0 + i].pos = p; es.gt[t0 + i].base = w; es.gt[t0 + i].limit = w;
        es.gt[t0 + i].mink = GK_PX; es.gt[t0 + i].maxk = GK_PX; es.gt[t0 + i].minv = w; es.gt[t0 + i].maxv = w;
        end = p + extent;
    }
    return max(0.0, end);
}
// Does an item have no say in an axis?
fn ghostly(g: GItem, rows: bool) -> bool { return if rows { g.ghost & 1 != 0 || g.hull & 2 != 0 } else { g.ghost & 2 != 0 || g.hull & 1 != 0 }; }
fn track_collapse(es: Es&, t: i64) { es.gt[t] = GTrack { mink: GK_PX, minv: 0.0, maxk: GK_PX, maxv: 0.0, gone: true }; }

// ------------------------------------------------------------------- sizing
// What the items contribute along an axis: in min-content (lo), max-content
// (hi) and at least (mn).
// Is an item of grid b's as tall as the rows it's in?
fn grid_tall(es: const Es&, b: i64, c: i64) -> bool {
    let x = es.boxes[c];
    if x.anon || x.kind == BX_REPL || !s_auto(es, x.st, X_HEIGHT) || s_kw(es, x.st, X_HEIGHT) != W_AUTO { return false; }
    return item_align(es, b, c) == W_STRETCH && !margin_auto(es, c, X_MARGIN_TOP) && !margin_auto(es, c, X_MARGIN_BOTTOM);
}
// A descendant may use an inherited row to size its own columns
// before layout. Forward the actual line positions through each subgrid,
// including when only the total height was previously known.
fn grid_share_rows(es: Es&, s: GridS, ge: i64, gap: f64) {
    if !s.stack_cols && s.sub.rs == 0 { return; }
    let start = s.t0 + s.nc;
    if !s.rows_resolved && s.sub.rt < 0 {
        for k in start..start + s.nr {
            let t = es.gt[k];
            if t.mink != GK_PX || t.maxk != GK_PX { return; }
        }
        var pos = 0.0;
        for k in start..start + s.nr {
            es.gt[k].pos = pos;
            es.gt[k].base = track_fixed(es.gt[k]);
            pos += es.gt[k].base + gap;
        }
    }
    for i in s.gm..ge {
        let g = es.gi[i];
        if g.hull & 2 != 0 { sub_sizes(es, g, start, true, gap); }
    }
}
fn grid_distributed_rows(es: const Es&, s: GridS) -> bool {
    let ac = s_kw(es, es.boxes[s.owner].st, X_ALIGN_CONTENT);
    return ac == W_SPACE_BETWEEN || ac == W_SPACE_AROUND || ac == W_SPACE_EVENLY;
}
recursive fn grid_measure(es: Es&, s: GridS, rows: bool, gap: f64, cross: f64, ch: f64, intrinsic_pass: bool = false) {
    var t0 = s.t0;
    if rows { t0 += s.nc; }
    for i in s.gm..es.gi.len {
        let g = es.gi[i];
        if ghostly(g, rows) { continue; }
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
        if rows {
            if g.ghost & 16 != 0 { lo = es.boxes[b].w; hi = lo; }
            else if !g.fit_baseline && vertical_context(es, b) && lb_sub(es, es.boxes[b]) < 0 { let a, z = orthogonal_intrinsic_height(es, b); lo = a; hi = z; }
            else { lo = es.boxes[b].h; hi = lo; }
        }
        else {
            var known = if g.known_h >= 0.0 { g.known_h } else { grid_known(es, s, g, cross) };
            // An orthogonal line spans the distributed space between
            // rows as well as their track sizes and declared gaps.
            if s.rows_resolved && g.rs > 1 && g.known_h < 0.0 && !s.fill_x && !s.fill_y &&
                vertical_context(es, b) && grid_distributed_rows(es, s) {
                known = lane_width(es, s.t0 + s.nc, g.r, g.rs);
            }
            // The preliminary lane is not the final placement. Wrapping
            // vertical text to that row can add an extra line of width
            // to the intrinsic size of the whole stack.
            if intrinsic_pass && s.stack_cols && g.known_h < 0.0 && vertical_context(es, b) { known = -1.0; }
            // Before the individual row sizes are copied, the full
            // inherited span is already definite for percentage heights.
            let full_span = s.sub.rs > 0 && g.rs == s.sub.rs;
            // In an ordinary grid, only a span covering every row can
            // use the full container height before the rows are sized.
            if known < 0.0 && ch >= 0.0 && (full_span ||
                (s.fill_x || s.fill_y || s.nr == g.rs) && vertical_context(es, b)) { known = ch; }
            let ih = es.ih;
            es.ih = known;
            let sb = es.stretch_box;
            let sh = es.stretch_h;
            es.stretch_box = -1;
            // Keep each orthogonal child's natural inline size when
            // measuring a stack. Subgrids still need their inherited tracks.
            let natural = s.fill_y && es.boxes[b].parent == s.owner && lb_sub(es, es.boxes[b]) < 0 &&
                vertical_context(es, b) &&
                self_align(es, s.owner, b, X_ALIGN_SELF, X_ALIGN_ITEMS) == W_NORMAL;
            if known >= 0.0 && (g.hull & 2 != 0 || !natural && grid_tall(es, es.boxes[b].parent, b)) {
                es.stretch_box = b;
                es.stretch_h = known - bx_mt(es, b) - bx_mb(es, b);
            }
            // A horizontal island can have measured these items in its
            // own writing mode before the parent revisits its columns.
            if g.ghost & 16 != 0 { bx_set_imin(es, b, -1.0); }
            // Anonymous text normally shares its container's axes.
            // Here it can be projected through an orthogonal subgrid.
            if g.ghost & 4 != 0 && es.boxes[b].anon && writing_axis(s_kw(es, es.boxes[b].st, X_WRITING_MODE)) != 0 {
                lo = vertical_size(es, b, -1.0, -1.0, known);
                hi = lo;
            } else {
                let a, z = intrinsic(es, b);
                lo = a; hi = z;
            }
            es.ih = ih;
            es.stretch_box = sb;
            es.stretch_h = sh;
            // The transferred contribution is subject to the item's
            // own limits. Cyclic percentages act as auto for ordinary
            // boxes. Replaced items keep their intrinsic minimum instead.
            let w = grid_ratio_width(es, b, known, true, s.sub.rs > 0);
            if w >= 0.0 {
                hi = clamp_w(es, b, w, -1.0);
                lo = hi;
                // In a standalone column, a definite minimum can
                // shrink the ratio item below its preferred width.
                let shrink = s.sub.rs > 0 && !s.stack_cols && s_kw(es, es.boxes[b].st, X_HEIGHT) == W_AUTO &&
                    width_prop(es, b, X_MIN_WIDTH, -1.0) >= 0.0;
                if es.boxes[b].kind != BX_REPL && (shrink || scrolls(es, b, X_OVERFLOW_X)) {
                    lo = clamp_w(es, b, hedge(es, b), -1.0);
                }
            }
        }
        let x = es.boxes[b];
        var m = lb_ml(es, x) + lb_mr(es, x);
        var e = hedge(es, b);
        m += if rows { 0.0 } else { g.xl + g.xr };
        var pw = X_WIDTH;
        var pn = X_MIN_WIDTH;
        var po = X_OVERFLOW_X;
        if rows {
            let sides = if g.ghost & 16 != 0 { lb_ml(es, x) + lb_mr(es, x) } else { lb_mt(es, x) + lb_mb(es, x) };
            m = sides + g.shim + g.yt + g.yb;
            e = if g.ghost & 16 != 0 { hedge(es, b) } else { vedge(es, b) };
            pw = X_HEIGHT; pn = X_MIN_HEIGHT; po = X_OVERFLOW_Y;
        }
        var mn = lo;
        if !x.anon {
            let v = sv(es, x.st, pw);
            // Stretch depends on the containing block just like a percentage.
            let sized = (v.k == CV_LEN && v.b == 0.0) || v.k == CV_KW && v.s != W_AUTO && v.s != W_STRETCH;
            if !sized {
                var least = -1.0;
                if rows { least = height_prop(es, b, pn, -1.0); } else { least = width_prop(es, b, pn, -1.0); }
                let o = s_kw(es, x.st, po);
                if least >= 0.0 { mn = max(least, e); }
                else if s_pct(es, x.st, pn) { mn = e; }
                else if s_kw(es, x.st, pn) != W_AUTO && sv(es, x.st, pn).k == CV_KW { mn = lo; }
                else if (o != W_VISIBLE && o != W_CLIP) || !autos || (sp > 1 && flexes) { mn = e; }
                else { mn = max(e, min(lo, cap - m)); }
                if x.kind == BX_REPL && !rows && v.k == CV_LEN && v.b != 0.0 && least < 0.0 { mn = min(mn, lo); }
            }
        }
        if g.ghost & 8 != 0 { m = if rows { g.yt + g.yb } else { g.xl + g.xr }; lo = 0.0; hi = 0.0; mn = 0.0; }
        es.gi[i].lo = lo + m;
        es.gi[i].hi = hi + m;
        es.gi[i].mn = min(mn, lo) + m;
        if mn > lo { es.gi[i].mn = mn + m; }
        es.gi[i].cap = cap;
    }
    if !rows { grid_shims(es, s, false, cross); }
}
// An unresolved percentage height can transfer through an aspect ratio
// into the column contribution. Replaced items use their intrinsic sizes.
fn grid_cyclic_ratio(es: Es&, b: i64) -> bool {
    let x = es.boxes[b];
    return !x.anon && x.kind != BX_REPL && s_pct(es, x.st, X_HEIGHT) && aspect_of(es, b) > 0.0;
}
// The height of an item's rows when fixed or already sized, or -1.
fn grid_known(es: const Es&, s: GridS, g: GItem, gap: f64) -> f64 {
    if s.sub.rt >= 0 { return lane_width(es, s.t0 + s.nc, g.r, g.rs); }
    var known = gap * ((g.rs - 1) as f64);
    for k in g.r..g.r + g.rs {
        let t = es.gt[s.t0 + s.nc + k];
        if s.rows_resolved { known += t.base; }
        else if t.mink != GK_PX || t.maxk != GK_PX { return -1.0; }
        else { known += max(t.minv, t.maxv); }
    }
    return known;
}
// The border-box width an item has by its aspect ratio, in rows `known` high.
fn grid_ratio_width(es: Es&, c: i64, known: f64, intrinsic_pass: bool = false, inherited: bool = false) -> f64 {
    let x = es.boxes[c];
    if x.anon { return -1.0; }
    if (!s_auto(es, x.st, X_WIDTH) || s_kw(es, x.st, X_WIDTH) != W_AUTO) &&
        !(intrinsic_pass && x.kind != BX_REPL && s_pct(es, x.st, X_WIDTH)) { return -1.0; }
    let r = aspect_of(es, c);
    if r <= 0.0 { return -1.0; }
    var h = height_prop(es, c, X_HEIGHT, known);
    if h < 0.0 && known >= 0.0 && x.parent >= 0 && !margin_auto(es, c, X_MARGIN_TOP) && !margin_auto(es, c, X_MARGIN_BOTTOM) {
        let al = self_align(es, x.parent, c, X_ALIGN_SELF, X_ALIGN_ITEMS);
        // The inherited axis supplies a definite size for ratio
        // transfer even before standalone tracks have been sized.
        if al == W_STRETCH || (inherited && al == W_NORMAL) {
            h = max(0.0, known - lb_mt(es, x) - lb_mb(es, x));
        }
    }
    if h < 0.0 { return -1.0; }
    return transfer_width(es, c, clamp_h(es, c, h, known), r);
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
fn track_spread(es: Es&, t0: i64, n: i64, gm: i64, end: i64, rows: bool, gap: f64, span: i64, step: i64, mode: i64) {
    for k in t0..t0 + n { es.gt[k].plan = -1.0; }
    for i in gm..es.gi.len {
        let g = es.gi[i];
        if ghostly(g, rows) { continue; }
        var at = t0 + g.c;
        var sp = g.cs;
        if rows { at = t0 + g.r; sp = g.rs; }
        if span > 0 && sp != span { continue; }
        let last = if i < end { at + 1 } else { t0 + n - sp + 1 };
        for pos in at..last {
            var flexes = false;
            var gone = false;
            for k in pos..pos + sp {
                if es.gt[k].maxk == GK_FR { flexes = true; }
                if es.gt[k].gone { gone = true; }
            }
            if (i >= end && gone) || (span == 0) != flexes { continue; }
            let item = if i < end { g } else { lane_contribution(es, g, pos) };
            track_spread_at(es, item, pos, sp, gap, span, step, mode);
        }
    }
    for k in t0..t0 + n {
        let t = es.gt[k];
        if t.plan < 0.0 { continue; }
        if step < 4 { es.gt[k].base = t.base + t.plan; if t.limit < t.base + t.plan { es.gt[k].limit = t.base + t.plan; } }
        else if t.limit >= GT_INF { es.gt[k].limit = t.base + t.plan; es.gt[k].grow = step == 4; }
        else { es.gt[k].limit = t.limit + t.plan; }
    }
}
fn track_spread_at(es: Es&, g: GItem, at: i64, sp: i64, gap: f64, span: i64, step: i64, mode: i64) {
    var want = g.hi;
    if step == 1 { want = g.mn; if mode != 0 { want = max(g.mn, min(g.lo, g.cap)); } }
    else if step == 2 || step == 4 { want = g.lo; }
    else if step == 3 && mode == 2 { want = max(g.mn, min(g.hi, g.cap)); }
    var space = want - gap * ((sp - 1) as f64);
    var live: i64 = 0;
    var flex = 0.0;
    for k in at..at + sp {
        let t = es.gt[k];
        es.gt[k].inc = 0.0;
        let on = track_takes(t, step, mode) && (span > 0 || t.maxk == GK_FR);
        es.gt[k].on = on;
        if on {
            live += 1;
            es.gt[k].plan = max(t.plan, 0.0);
            flex += t.maxv;
        }
        if span != 0 || !on {
            space -= if step < 4 || t.limit >= GT_INF { t.base } else { t.limit };
        }
    }
    if live == 0 || space <= 0.0 { return; }
    if span == 0 {
        // Flexible tracks share the spanning contribution by factor
        // before each track takes the maximum of its own contributions.
        var remaining = space;
        for k in at..at + sp {
            let t = es.gt[k];
            if !t.on { continue; }
            let factor = if flex > 0.0 { t.maxv } else { 1.0 };
            let weight = if flex > 0.0 { flex } else { live as f64 };
            let share = floor(remaining * factor / weight * 64.0) / 64.0;
            es.gt[k].inc = max(0.0, share - t.base);
            remaining -= share;
            flex -= t.maxv;
            live -= 1;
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
        // A row lane can be placed at several starts. Its minimum
        // must fit at each one, without relying on fixed-minimum
        // neighbours to grow to their provisional limits.
        if space > 0.0001 && g.lane_axis != 2 {
            for round in sp + 1 {
                var open: i64 = 0;
                for k in at..at + sp {
                    let t = es.gt[k];
                    if !t.on && t.mink == GK_PX && t.fit < 0.0 && track_beyond(t, step) && t.base + t.inc < t.limit - 0.0001 { open += 1; }
                }
                if open == 0 || space <= 0.0001 { break; }
                let each = space / (open as f64);
                for k in at..at + sp {
                    let t = es.gt[k];
                    if t.on || t.mink != GK_PX || t.fit >= 0.0 || !track_beyond(t, step) || t.base + t.inc >= t.limit - 0.0001 { continue; }
                    let d = min(each, t.limit - t.base - t.inc);
                    es.gt[k].inc += d;
                    space -= d;
                }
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
    for k in at..at + sp { let t = es.gt[k]; if t.on || t.inc > 0.0 { es.gt[k].plan = max(t.plan, t.inc); } }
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
// A baseline-aligned lane item contributes the part beyond the
// shared baseline, plus the baseline distance at the candidate row.
fn lane_line(es: const Es&, pos: i64, g: GItem) -> f64 {
    if g.from_end { return es.gt[pos + g.rs - 1].last_line; }
    return es.gt[pos].first_line;
}
fn lane_contribution(es: const Es&, g: GItem, pos: i64) -> GItem {
    if g.group < 0 { return g; }
    let line = lane_line(es, pos, g);
    var out = g;
    out.mn += line;
    out.lo += line;
    out.hi += line;
    return out;
}
// Size n tracks from t0. avail: the space, or -1 when indefinite; mode 0: in
// layout, 1: the least they take, 2: the most.
fn track_size(es: Es&, t0: i64, n: i64, gm: i64, rows: bool, avail: f64, gap: f64, stretch: bool, mode: i64) {
    let end = es.gi.len;
    // Automatic lane items can land at any start. Collect the largest
    // contributions for each span once, without cloning every item at
    // every possible position. Explicit placements stay local.
    // Index just the observed combinations of span and baseline
    // direction so a long span doesn't allocate a full item per row.
    let mark = es.grid_lines.len;
    for i in gm..end {
        let g = es.gi[i];
        if n <= 1 || g.lane_axis != (if rows { 2 } else { 1 }) || ghostly(g, rows) { continue; }
        let sp = if rows { g.rs } else { g.cs };
        if sp < 1 || sp >= n { continue; }
        let aligned = rows && g.group >= 0;
        let line = if aligned { lane_line(es, t0 + g.r, g) } else { 0.0 };
        let bucket = if !aligned { 0 } else if g.from_end { 2 } else { 1 };
        let slot = mark + (if rows { 3 * (sp - 1) + bucket } else { sp - 1 });
        while es.grid_lines.len <= slot { es.grid_lines.push(-1.0); }
        if es.grid_lines[slot] < 0.0 {
            es.grid_lines[slot] = es.gi.len as f64;
            let init = if aligned { -GT_INF } else { 0.0 };
            es.gi.push(GItem { box: -1, c: 0, r: 0, cs: sp, rs: sp, lane_axis: g.lane_axis,
                lo: init, hi: init, mn: init, cap: GT_INF,
                group: if aligned { g.group } else { -1 }, from_end: g.from_end });
        }
        let k = es.grid_lines[slot] as! i64;
        es.gi[k].lo = max(es.gi[k].lo, g.lo - line);
        es.gi[k].hi = max(es.gi[k].hi, g.hi - line);
        es.gi[k].mn = max(es.gi[k].mn, g.mn - line);
    }
    es.grid_lines.resize(mark);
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
        let item = es.gi[i];
        if ghostly(item, rows) { continue; }
        var at = item.c;
        var sp = item.cs;
        if rows { at = item.r; sp = item.rs; }
        let last = if i < end { at + 1 } else { n - sp + 1 };
        if sp != 1 {
            most = max(most, sp);
            for k in at..last + sp - 1 { if es.gt[t0 + k].maxk == GK_FR { crosses = true; break; } }
            continue;
        }
        for pos in at..last {
            let g = if i < end { item } else { lane_contribution(es, item, t0 + pos) };
            let t = es.gt[t0 + pos];
            if t.mink == GK_AUTO { var w = g.mn; if mode != 0 { w = max(g.mn, min(g.lo, g.cap)); } es.gt[t0 + pos].base = max(t.base, w); }
            else if t.mink == GK_MIN { es.gt[t0 + pos].base = max(t.base, g.lo); }
            else if t.mink == GK_MAX { es.gt[t0 + pos].base = max(t.base, g.hi); }
            if t.maxk == GK_MIN { if t.limit >= GT_INF { es.gt[t0 + pos].limit = g.lo; } else { es.gt[t0 + pos].limit = max(t.limit, g.lo); } }
            else if t.maxk == GK_AUTO || t.maxk == GK_MAX { if t.limit >= GT_INF { es.gt[t0 + pos].limit = g.hi; } else { es.gt[t0 + pos].limit = max(t.limit, g.hi); } }
        }
    }
    for i in t0..t0 + n {
        let t = es.gt[i];
        if t.fit >= 0.0 && t.limit < GT_INF { es.gt[i].limit = min(t.limit, t.fit); }
        if es.gt[i].limit < t.base { es.gt[i].limit = t.base; }
    }
    for sp in 2..most + 1 {
        var any = false;
        for i in gm..ge { let g = es.gi[i]; if !ghostly(g, rows) && (rows && g.rs == sp || !rows && g.cs == sp) { any = true; } }
        if !any { continue; }
        for step in 1..6 { track_spread(es, t0, n, gm, end, rows, gap, sp, step, mode); }
        for i in t0..t0 + n { es.gt[i].grow = false; }
    }
    if crosses { for step in 1..4 { track_spread(es, t0, n, gm, end, rows, gap, 0, step, mode); } }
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
                if ghostly(g, rows) { continue; }
                var at = g.c;
                var sp = g.cs;
                if rows { at = g.r; sp = g.rs; }
                let last = if i < end { at + 1 } else { n - sp + 1 };
                for pos in at..last {
                    var on = false;
                    var gone = false;
                    for k in pos..pos + sp {
                        if es.gt[t0 + k].maxk == GK_FR { on = true; }
                        if es.gt[t0 + k].gone { gone = true; }
                    }
                    if on && (i < end || !gone) {
                        let item = if i < end { g } else { lane_contribution(es, g, t0 + pos) };
                        fr = max(fr, fr_size(es, t0 + pos, sp, item.hi - gap * ((sp - 1) as f64)));
                    }
                }
            }
        }
        // Carry subpixel remainders across flexible tracks so their
        // rounded breadths still add up to the available space.
        var remainder = 0.0;
        for i in t0..t0 + n {
            let t = es.gt[i];
            if t.maxk != GK_FR || fr * t.maxv <= t.base { continue; }
            let size = fr * t.maxv + remainder;
            let share = floor(size * 64.0 + 0.000001) / 64.0;
            es.gt[i].base = max(t.base, share);
            remainder = size - es.gt[i].base;
        }
    }
    // auto tracks share what is left
    if stretch && mode == 0 && avail >= 0.0 {
        var free = avail - gaps;
        var autos: i64 = 0;
        for i in t0..t0 + n { free -= es.gt[i].base; if es.gt[i].maxk == GK_AUTO { autos += 1; } }
        // Distribute in layout units. Dividing the remaining space
        // puts indivisible units on the last tracks and keeps the total.
        if free > 0.0 && autos > 0 {
            for i in t0..t0 + n {
                if es.gt[i].maxk != GK_AUTO { continue; }
                let extra = if autos == 1 { free } else { floor(free * 64.0 / (autos as f64)) / 64.0 };
                es.gt[i].base += extra;
                free -= extra;
                autos -= 1;
            }
        }
    }
    es.gi.resize(end);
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
fn track_positions(es: Es&, t0: i64, n: i64, avail: f64, how0: i64, safe: bool, reverse_fill: bool = false, shift: bool = false) -> f64 {
    var how = how0;
    var sum = 0.0;
    var live: i64 = 0;
    for i in t0..t0 + n { let t = es.gt[i]; sum += t.base + t.gb; if !t.gone { live += 1; } }
    var pos = 0.0;
    var step = 0.0;
    let free = avail - sum;
    if safe && free < 0.0 { how = if reverse_fill { W_END } else { W_START }; }
    if avail >= 0.0 && live > 0 {
        if how == W_CENTER { pos = free / 2.0; }
        else if how == W_END || how == W_FLEX_END { pos = free; }
        else if how == W_SPACE_BETWEEN && live > 1 && free > 0.0 { step = free / ((live - 1) as f64); }
        else if how == W_SPACE_AROUND && free > 0.0 { step = free / (live as f64); pos = step / 2.0; }
        else if how == W_SPACE_EVENLY && free > 0.0 { step = free / ((live + 1) as f64); pos = step; }
    }
    // In a track-reversed scroller the overflow extends before the
    // first track. Preserve alignment within the translated track list.
    if shift && avail >= 0.0 && free < 0.0 { pos += free; }
    var first = true;
    for i in t0..t0 + n {
        let t = es.gt[i];
        if !t.gone { if !first { pos += t.gb + step; } first = false; }
        es.gt[i].pos = pos;
        pos += t.base;
    }
    return sum;
}
fn lane_fit_tolerance(es: Es&, st: i64, space: f64) -> f64 {
    let v = style_kept_value(es, st, atom(es, "fit-tolerance"));
    let fs = s_fs(es, st);
    if v.k != CV_STR || str_eq_ascii(es, v.s, "normal") || str_eq_ascii(es, v.s, "initial") ||
        str_eq_ascii(es, v.s, "unset") { return fs; }
    if str_eq_ascii(es, v.s, "infinite") { return GT_INF; }
    return max(0.0, css_calc(es, v.s, fs, max(0.0, space)));
}

fn track_end(t: GTrack) -> f64 { return t.pos + t.base - t.overlap; }
fn lane_width(es: const Es&, t0: i64, first: i64, span: i64) -> f64 {
    let last = es.gt[t0 + first + span - 1];
    return max(0.0, track_end(last) - es.gt[t0 + first].pos);
}

// Look for the first intersection of free intervals across a span.
// Whenever a track moves the candidate forward, recheck earlier tracks.
fn lane_opening(slots: const LaneSlot[:], first: i64, span: i64, size: f64, bound: f64) -> f64 {
    var start = 0.0;
    var k = first;
    var bounded = false;
    while k < first + span {
        var index = k;
        while index >= 0 && slots[index].end < start + size { index = slots[index].next; }
        if index < 0 { return GT_INF; }
        if slots[index].start > start {
            start = slots[index].start;
            if start > bound { return GT_INF; }
            bounded = false;
            k = first;
        } else {
            if slots[index].next >= 0 { bounded = true; }
            k += 1;
        }
    }
    // The open tails by themselves are never a dense opening.
    return if bounded { start } else { GT_INF };
}

// For each valid span record its running position. Of those within
// tolerance of the shortest, choose the first from the current cursor.
fn lane_choose(es: const Es&, tracks: i64, pos: i64, span: i64, reverse: bool, cursor: i64, tolerance: f64,
    slots: const LaneSlot[:], lanes: LaneTrack[:]) -> i64, f64 {
    let count = lanes.len;
    if pos >= 0 {
        var top = 0.0;
        for k in pos..pos + span { top = max(top, slots[lanes[k].tail].start); }
        return pos, top;
    }
    var best = GT_INF;
    var chosen = 0;
    for offset in count {
        let rank = (cursor + offset) % count;
        let first = if reverse { count - rank - span } else { rank };
        lanes[offset].candidate = GT_INF;
        if first < 0 || first + span > count { continue; }
        var top = 0.0;
        for k in first..first + span {
            if es.gt[tracks + k].gone { top = GT_INF; break; }
            top = max(top, slots[lanes[k].tail].start);
        }
        lanes[offset].candidate = top;
        if top < best { best = top; chosen = offset; }
        if top == 0.0 { break; }
    }
    for offset in chosen {
        if lanes[offset].candidate < GT_INF && lanes[offset].candidate <= best + tolerance { chosen = offset; break; }
    }
    let rank = (cursor + chosen) % count;
    return (if reverse { count - rank - span } else { rank }), lanes[chosen].candidate;
}

// Unoccupied intervals in one track, measured in the fill direction.
// Every track begins with one open tail. A spanning item can turn
// part of that tail into a bounded gap for a later dense placement.
// Initial track sizing uses implicit levels. Resolve placement again
// with actual margin boxes. Store each item's start and alignment limit
// until the next occupant is known, including items inserted into gaps.
recursive fn lane_stack(es: Es&, s: GridS, ge: i64, gap: f64, space: f64, basis: f64, track_gap: f64, measuring: bool = false) -> f64 {
    let horiz = s.stack_cols;
    let count = if horiz { s.nr } else { s.nc };
    let tracks = if horiz { s.t0 + s.nc } else { s.t0 };
    let reverse = if horiz { s.reverse_x } else { s.reverse_y };
    let back = if horiz { s.reverse_y } else { s.reverse_x };
    // Percentage tolerance resolves against the grid axis, not the fill axis.
    let tolerance = lane_fit_tolerance(es, es.boxes[s.owner].st, basis);
    let mark = es.grid_lines.len;
    let base = es.lane_slots.len;
    let tm = es.lane_tracks.len;
    for k in count {
        es.lane_slots.push(LaneSlot { end: GT_INF });
        es.lane_tracks.push(LaneTrack { tail: base + k });
    }
    var extent = 0.0;
    var cursor = 0;
    for i in s.gm..ge {
        let g = es.gi[i];
        let pos = if horiz { g.r } else { g.c };
        let span = if horiz { g.rs } else { g.cs };
        let next, top = lane_choose(es, tracks, if g.locked { pos } else { -1 }, span,
            back, cursor, tolerance, es.lane_slots[..], es.lane_tracks[tm..]);
        var first = if top >= GT_INF { pos } else { next };
        var start = top;
        if top >= GT_INF {
            start = 0.0;
            for k in pos..pos + span { start = max(start, es.lane_slots[es.lane_tracks[tm + k].tail].start); }
        }
        let breadth = lane_width(es, tracks, first, span);
        if !horiz && first != pos && g.hull & 1 != 0 {
            // Moving a subgrid can change individual columns even when
            // the two spans have the same total width.
            var moved = g;
            moved.c = first;
            box_edges(es, g.box, breadth);
            sub_sizes(es, moved, tracks, false, track_gap);
            lay(es, g.box, max(0.0, breadth - bx_ml(es, g.box) - bx_mr(es, g.box)), -1.0, -1.0);
        } else if !horiz && first != pos && breadth != lane_width(es, tracks, pos, span) {
            box_edges(es, g.box, breadth);
            let width = grid_item_width(es, s.owner, g.box, breadth);
            lay(es, g.box, width, -1.0, -1.0);
        }
        let x = es.boxes[g.box];
        // A negative margin can absorb the following gap, but cannot
        // move the next start backwards. Test openings and align the
        // border box with a nonnegative extent even in a reversed lane.
        let size = max(-gap, if measuring { g.hi }
            else if horiz { x.w + lb_ml(es, x) + lb_mr(es, x) } else { x.h + lb_mt(es, x) + lb_mb(es, x) });
        var packed = false;
        if s.dense && es.lane_slots.len > base + count {
            // Dense placement keeps the ordinary breadth and leaves the
            // cursor alone. Break ties in track order, including for the
            // ordinary placement itself.
            var best = GT_INF;
            let choices = if g.locked { 1 } else { count - span + 1 };
            for rank in choices {
                let k = if g.locked { pos } else if back { count - span - rank } else { rank };
                es.lane_tracks[tm + rank].candidate = GT_INF;
                if lane_width(es, tracks, k, span) != breadth { continue; }
                let y = lane_opening(es.lane_slots[..], base + k, span, max(0.0, size), start);
                if y < start || (y == start && (if back { k > first } else { k < first })) {
                    es.lane_tracks[tm + rank].candidate = y;
                    best = min(best, y);
                }
            }
            for rank in choices {
                if es.lane_tracks[tm + rank].candidate < GT_INF && es.lane_tracks[tm + rank].candidate <= best + tolerance {
                    first = if g.locked { pos } else if back { count - span - rank } else { rank };
                    start = es.lane_tracks[tm + rank].candidate; packed = true;
                    break;
                }
            }
        }
        if !packed && !g.locked { cursor = if back { count - first } else { first + span }; }
        if !measuring {
            if horiz { es.gi[i].r = first; } else { es.gi[i].c = first; }
        }
        let end = start + size;
        extent = max(extent, end);
        let at = es.grid_lines.len;
        es.grid_lines.push(start);
        es.grid_lines.push(GT_INF);
        for k in first..first + span {
            var j = es.lane_tracks[tm + k].tail;
            if packed {
                j = base + k;
                while es.lane_slots[j].next >= 0 && es.lane_slots[j].end < end { j = es.lane_slots[j].next; }
            }
            let old = es.lane_slots[j];
            if old.previous >= 0 {
                es.grid_lines[old.previous + 1] = min(es.grid_lines[old.previous + 1], start - gap);
            }
            es.grid_lines[at + 1] = min(es.grid_lines[at + 1], old.end);
            if s.dense && old.start < start - gap {
                es.lane_slots[j].next = es.lane_slots.len;
                es.lane_slots[j].end = start - gap;
                if es.lane_tracks[tm + k].tail == j { es.lane_tracks[tm + k].tail = es.lane_slots.len; }
                j = es.lane_slots.len;
                es.lane_slots.push(old);
            }
            es.lane_slots[j].start = end + gap;
            es.lane_slots[j].previous = at;
        }
    }
    es.lane_tracks.resize(tm);
    es.lane_slots.resize(base);
    if measuring { es.grid_lines.resize(mark); return extent; }
    let limit = if space >= 0.0 { space } else { extent };
    // Content alignment shifts the packed items as one group. There
    // are no shared rows to stretch or to distribute the gaps across.
    let st = es.boxes[s.owner].st;
    let prop = if horiz { X_JUSTIFY_CONTENT } else { X_ALIGN_CONTENT };
    let how = lane_align(s_kw(es, st, prop), reverse);
    let free = limit - extent;
    var shift = 0.0;
    if how != W_NORMAL && !(free < 0.0 && s_safe(es, st, prop)) {
        if how == W_SPACE_AROUND || how == W_SPACE_EVENLY { shift = free / 2.0; }
        else { shift = free * align_share(how, false, false); }
        if reverse { shift -= free; }
    }
    for i in s.gm..ge {
        let at = mark + 2 * (i - s.gm);
        let start = es.grid_lines[at];
        let bound = es.grid_lines[at + 1];
        let x = es.boxes[es.gi[i].box];
        let size = if horiz { x.w + lb_ml(es, x) + lb_mr(es, x) } else { x.h + lb_mt(es, x) + lb_mb(es, x) };
        let end = max(start + max(0.0, size), if bound == GT_INF { limit } else { bound });
        es.grid_lines[at] = shift + (if reverse { limit - end } else { start });
        es.grid_lines[at + 1] = max(0.0, end - start);
    }
    return extent;
}
// Only flow-relative alignment follows lane reversal. The CSS parser
// normalizes flow-start/end to their flex-start/end aliases.
fn lane_align(how: i64, reversed: bool) -> i64 {
    if reversed {
        if how == W_FLEX_START { return W_END; }
        if how == W_FLEX_END { return W_START; }
    }
    return how;
}
fn grid_stretches(k: i64) -> bool { return k == W_NORMAL || k == W_STRETCH || k < 0; }
fn grid_width_depends_on_rows(es: const Es&, b: i64, s: GridS, ge: i64, gap: f64) -> bool {
    for i in s.gm..ge {
        let g = es.gi[i];
        let x = es.boxes[g.box];
        // Even fixed lengths can change the line count when a range
        // shrinks below its maximum or content distribution moves rows.
        if !x.anon && !s.fill_x && !s.fill_y && vertical_context(es, g.box) {
            if g.rs > 1 && grid_distributed_rows(es, s) { return true; }
            for k in g.r..g.r + g.rs {
                let t = es.gt[s.t0 + s.nc + k];
                if t.mink == GK_PX && t.maxk == GK_PX && t.maxv > t.minv { return true; }
            }
        }
        if !x.anon && (s.stack_cols && g.hull & 2 != 0 || s_pct(es, x.st, X_HEIGHT) || x.pct && grid_tall(es, b, g.box) || vertical_context(es, g.box)) && grid_known(es, s, g, gap) < 0.0 { return true; }
    }
    return false;
}
fn grid_fix_rows(es: Es&, s: GridS) {
    let rt = s.t0 + s.nc;
    for k in rt..rt + s.nr {
        let h = es.gt[k].base;
        es.gt[k].mink = GK_PX; es.gt[k].maxk = GK_PX;
        es.gt[k].minv = h; es.gt[k].maxv = h;
    }
}
// Size containment suppresses item contributions, not the explicit
// tracks and gaps of the container itself. Resolve the empty template
// first so percentage tracks can use the resulting size in real layout.
recursive fn empty_grid_size(es: Es&, b: i64, rows: bool, cbh: f64) -> f64, f64 {
    let st = es.boxes[b].st;
    let cg = s_len(es, st, X_COLUMN_GAP, 0.0);
    let rg = s_len(es, st, X_ROW_GAP, 0.0);
    let s = grid_setup(es, b, -1.0, -1.0, cg, rg, cbh, true);
    let t = if rows { s.t0 + s.nc } else { s.t0 };
    let n = if rows { s.nr } else { s.nc };
    let gap = if rows { rg } else { cg };
    var lo = 0.0;
    if !rows {
        track_size(es, t, n, s.gm, false, -1.0, gap, false, 1);
        lo = track_positions(es, t, n, -1.0, W_NORMAL, false);
    }
    track_size(es, t, n, s.gm, rows, -1.0, gap, false, 2);
    let hi = track_positions(es, t, n, -1.0, W_NORMAL, false);
    grid_close(es, s);
    return lo, hi;
}
recursive fn grid_intrinsic(es: Es&, b: i64, cbh: f64) -> f64, f64 {
    let st = es.boxes[b].st;
    let gap = s_len(es, st, X_COLUMN_GAP, 0.0);
    let ch = es.ih;
    let rgap = s_len(es, st, X_ROW_GAP, max(0.0, ch));
    let s = grid_setup(es, b, -1.0, ch, gap, rgap, cbh);
    for i in s.gm..es.gi.len { box_edges(es, es.gi[i].box, 0.0); }
    let ge = es.gi.len;
    let nm = es.gn.len;
    grid_ghosts(es, s, s.gm, ge, nm, gap, rgap, gap, rgap);
    // Row sizes can already be definite during intrinsic measurement.
    // Orthogonal descendants use them to transfer an aspect ratio.
    if s.sub.rs > 0 && s.sub.rt >= 0 {
        let _height = sub_tracks(es, s.t0 + s.nc, s.nr, s.sub.rt);
    }
    grid_share_rows(es, s, ge, rgap);
    grid_measure(es, s, false, gap, rgap, ch, true);
    // In a definite-height grid the first estimate can miss percentage
    // heights in auto rows. Size those rows using the unconstrained columns
    // and repeat the column measurement once with the row sizes resolved.
    var orthogonal = false;
    if ch < 0.0 && !s.fill_x && !s.fill_y {
        // Even with no definite height, a content-sized row can
        // change how a non-stretched orthogonal item wraps.
        for i in s.gm..ge {
            let item = es.gi[i].box;
            if vertical_context(es, item) && item_align(es, b, item) != W_STRETCH { orthogonal = true; break; }
        }
    }
    if (ch >= 0.0 || s.stack_cols || orthogonal) && s.sub.rs == 0 && grid_width_depends_on_rows(es, b, s, ge, rgap) {
        track_size(es, s.t0, s.nc, s.gm, false, -1.0, gap, false, 2);
        let _w = track_positions(es, s.t0, s.nc, -1.0, W_NORMAL, false);
        grid_natural_heights(es, b, s, ge, gap, rgap);
        grid_measure(es, s, true, rgap, 0.0, ch);
        track_size(es, s.t0 + s.nc, s.nr, s.gm, true, ch, rgap, grid_stretches(s_kw(es, st, X_ALIGN_CONTENT)), 0);
        grid_fix_rows(es, s);
        var resolved = s;
        if !s.fill_x && !s.fill_y && grid_distributed_rows(es, s) {
            let _rows = track_positions(es, s.t0 + s.nc, s.nr, ch, s_kw(es, st, X_ALIGN_CONTENT), false);
            resolved.rows_resolved = true;
        }
        grid_share_rows(es, resolved, ge, rgap);
        grid_measure(es, resolved, false, gap, rgap, ch, true);
    }
    // A row-oriented lane grid grows as wide as its longest stack.
    // Use intrinsic contributions without committing positions. Only
    // dense placement compares row sizes when looking for earlier gaps.
    // Ordinary stacking can measure widths before row heights are known.
    if s.stack_cols && s.nr > 0 && ge > s.gm && s_kw(es, st, X_JUSTIFY_CONTENT) == W_NORMAL {
        let start = s.t0 + s.nc;
        var fixed = true;
        for i in start..start + s.nr {
            let t = es.gt[i];
            if t.mink != GK_PX || t.maxk != GK_PX { fixed = false; break; }
        }
        if fixed || !s.dense {
            var height = 0.0;
            for i in start..start + s.nr {
                if i > start { height += rgap; }
                es.gt[i].pos = height;
                es.gt[i].base = track_fixed(es.gt[i]);
                height += es.gt[i].base;
            }
            let basis = if ch >= 0.0 { ch } else { height };
            // The stacking axis has no shared tracks to shrink. Both
            // intrinsic widths use the extent of the unwrapped stack.
            let high = lane_stack(es, s, ge, gap, -1.0, basis, rgap, true);
            grid_close(es, s);
            return high, high;
        }
    }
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
    if str_eq_ascii(es, a, "anchor-center") { return W_CENTER; }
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
    let x = es.boxes[b];
    return (x.kind == BX_REPL && (x.ctl == CT_IMG || x.ctl == CT_OTHER)) || aspect_of(es, b) > 0.0;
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
// A vertical grid with mixed or upright text aligns to the central
// baseline. Alphabetic baselines use the under edge in logical axes.
fn grid_baseline_fraction(es: const Es&, parent: i64, rows: bool) -> f64 {
    if es.axis_box >= 0 && !es.axis_sideways && text_orientation(es, es.boxes[parent].st) >= 0 { return 0.5; }
    let low = if rows { es.axis_box >= 0 && es.axis_lr && !es.axis_sideways }
        else { es.axis_box < 0 || es.axis_sideways && es.axis_lr };
    return if low { 0.0 } else { 1.0 };
}
// Row baselines follow the block axis. Column baselines use the
// perpendicular writing mode. Opposite block flows align from opposite
// edges, even when their logical styles have been turned for layout.
fn grid_reverse(es: const Es&, c: i64, rows: bool) -> bool {
    let x = es.boxes[c];
    if !rows {
        if es.axis_box >= 0 { return es.axis_lr && es.axis_sideways; }
        if x.anon { return is_rtl(es, x.parent); }
        let axis = writing_axis(s_kw(es, x.st, X_WRITING_MODE));
        return if axis == 0 { is_rtl(es, x.parent) } else { axis < 0 };
    }
    if es.axis_box < 0 || x.anon { return false; }
    let mode = sv(es, x.st, X_WRITING_MODE);
    if mode.a < 1.0 { return false; }
    let axis = writing_axis(es.axis_styles[(mode.a as! i64) - 1].mode.s);
    return axis != 0 && (axis > 0) != es.axis_lr;
}
// Self alignment follows the item's own start edge. A perpendicular
// item has its inline direction along the grid's block axis. Its block
// direction is still used for baseline grouping.
fn grid_self_reverse(es: const Es&, c: i64, rows: bool) -> bool {
    let item = es.boxes[c];
    if item.anon { return false; }
    if vertical_context(es, c) {
        if !rows { return grid_reverse(es, c, false); }
        let backward = if es.axis_box >= 0 { !es.axis_lr } else { s_kw(es, item.st, X_WRITING_MODE) == W_SIDEWAYS_LR };
        return is_rtl(es, c) != backward;
    }
    if rows { return grid_reverse(es, c, true); }
    // Sideways-lr advances up the page. A parallel item and grid can
    // have opposite inline starts even with the same direction.
    let rtl = is_rtl(es, c);
    if es.axis_box >= 0 {
        let mode = sv(es, item.st, X_WRITING_MODE);
        if mode.a >= 1.0 {
            let child_up = es.axis_styles[(mode.a as! i64) - 1].up;
            if child_up != (es.axis_sideways && es.axis_lr) { return !rtl; }
        }
    }
    return rtl;
}
// Baseline content alignment can grow padding only when self alignment
// puts the relevant margin edge against the same edge of the grid area.
// Compare physical edges in the layout axis, including opposite block flows.
fn grid_content_edge(es: const Es&, c: i64, rows: bool, vertical: bool, how: i64, last: bool) -> bool {
    let parent = es.boxes[c].parent;
    let reverse = grid_reverse(es, c, rows);
    let end = last != reverse;
    let before = margin_auto(es, c, if rows { X_MARGIN_TOP } else { X_MARGIN_LEFT });
    let after = margin_auto(es, c, if rows { X_MARGIN_BOTTOM } else { X_MARGIN_RIGHT });
    // Auto margins override self alignment. Only the opposite margin
    // can absorb free space without moving the participating edge.
    if before || after { return if end { !after } else { !before }; }
    if how == W_NORMAL || how == W_STRETCH { return !last; }
    if last {
        let safe = if rows != vertical { self_safe(es, parent, c, X_ALIGN_SELF, X_ALIGN_ITEMS) }
            else { self_safe(es, parent, c, X_JUSTIFY_SELF, X_JUSTIFY_ITEMS) };
        if safe { return false; }
    }
    let share = align_share(how, !rows && is_rtl(es, parent), reverse);
    return share == (if end { 1.0 } else { 0.0 });
}
// The parent keeps the subgrid's projected items in document order
// during sizing. The subgrid can report its measured baselines there
// and use the offsets from the parent's alignment groups at placement.
fn grid_projection(es: const Es&, s: GridS, i: i64) -> i64 {
    if s.sub.projected < 0 { return -1; }
    let j = s.sub.projected + i - s.gm;
    if j >= s.gm || es.gi[j].box != es.gi[i].box || es.gi[j].ghost & 12 != 4 { return -1; }
    return j;
}
// Group items at their first or last spanned track. Measure from the
// relevant margin edge before growing intrinsic tracks by the offset.
// A second linear pass assigns the shifts, independent of tree order.
recursive fn grid_shims(es: Es&, s: GridS, rows: bool, gap: f64, placed: bool = false) {
    let at = es.grid_lines.len;
    let tracks = if rows { s.nr } else { s.nc };
    let t0 = if rows { s.t0 + s.nc } else { s.t0 };
    let ge = es.gi.len;
    for i in s.gm..ge {
        let g = es.gi[i];
        es.gi[i].group = -1;
        if rows { es.gi[i].shim = 0.0; es.gi[i].cbase_row = false; }
        else { es.gi[i].xshim = 0.0; es.gi[i].cbase_col = false; }
        if g.ghost & 8 != 0 || ghostly(g, rows) { continue; }
        let c = g.box;
        let parent = es.boxes[c].parent;
        let vertical = g.ghost != 0 && writing_axis(s_kw(es, es.boxes[parent].st, X_WRITING_MODE)) != 0;
        var al = if rows != vertical { self_align(es, parent, c, X_ALIGN_SELF, X_ALIGN_ITEMS) }
            else { self_align(es, parent, c, X_JUSTIFY_SELF, X_JUSTIFY_ITEMS) };
        var cbase = false;
        let x0_b = es.boxes[c];
        if al != W_BASELINE && al != W_LAST_BASELINE {
            if !x0_b.anon && x0_b.kind == BX_BLOCK && rows != vertical_context(es, c) {
                let cal = s_kw(es, x0_b.st, X_ALIGN_CONTENT);
                if cal == W_BASELINE || cal == W_LAST_BASELINE {
                    if !grid_content_edge(es, c, rows, vertical, al, cal == W_LAST_BASELINE) { continue; }
                    al = cal;
                    cbase = true;
                    if rows { es.gi[i].cbase_row = true; } else { es.gi[i].cbase_col = true; }
                }
            }
            if !cbase { continue; }
        }
        if !cbase && (margin_auto(es, c, if rows { X_MARGIN_TOP } else { X_MARGIN_LEFT })
            || margin_auto(es, c, if rows { X_MARGIN_BOTTOM } else { X_MARGIN_RIGHT })) { continue; }
        let last = al == W_LAST_BASELINE;
        let end = last != grid_reverse(es, c, rows);
        if rows { es.gi[i].from_end = end; } else { es.gi[i].from_right = end; }
        let start = if rows { g.r } else { g.c };
        let span = if rows { g.rs } else { g.cs };
        let x = es.boxes[c];
        var fixed = true;
        for k in start..start + span {
            let t = es.gt[t0 + k];
            if t.mink != GK_PX || t.maxk != GK_PX { fixed = false; break; }
        }
        let cyclic = !fixed && !x.anon && s_pct(es, x.st, if rows { X_HEIGHT } else { X_WIDTH });
        let before = if rows { lb_mt(es, x) } else { lb_ml(es, x) };
        let after = if rows { lb_mb(es, x) } else { lb_mr(es, x) };
        // The column contribution includes inherited margins and gaps.
        // Measure the border box here and add the edge distances once.
        var size = if rows { x.h } else { g.hi - before - after - g.xl - g.xr };
        // The item fits the available space before its baseline is
        // synthesized. Fixed columns already have a definite span here.
        if !rows && fixed && g.ghost == 0 {
            let ih = es.ih;
            es.ih = grid_known(es, s, g, gap);
            size = grid_item_width(es, parent, c, g.cap);
            es.ih = ih;
        }
        var line = -1.0;
        if rows {
            line = if g.projected_line >= 0.0 { g.projected_line }
                else if last { lb_b1(es, x) } else { lb_b0(es, x) };
        }
        else if vertical_context(es, c) {
            let _w, first, final_line = orthogonal_metrics(es, c, size, -1.0, grid_known(es, s, g, gap));
            line = if last { final_line } else { first };
        }
        // A percentage cannot synthesize a baseline from the size of
        // its own intrinsic track. The fallback uses the grid's edge.
        if cyclic && (cbase || line < 0.0) {
            if rows { es.gi[i].from_end = last; } else { es.gi[i].from_right = last; }
            continue;
        }
        if line < 0.0 { line = size * grid_baseline_fraction(es, parent, rows); }
        if g.ghost == 0 && rows != s.sub.cross {
            let j = grid_projection(es, s, i);
            if j >= 0 {
                let reverse = if rows { s.sub.back_r } else { s.sub.back_c };
                es.gi[j].projected_line = if reverse { size - line } else { line };
            }
        }
        let start_edge = if rows { g.yt } else { g.xl };
        let end_edge = if rows { g.yb } else { g.xr };
        let distance = if end { size - line + after + end_edge } else { line + before + start_edge };
        if es.grid_lines.len == at { for j in 0..2 * tracks { es.grid_lines.push(-GT_INF); } }
        let track = if end { start + span - 1 } else { start };
        let group = at + 2 * track + (if end { 1 } else { 0 });
        es.grid_lines[group] = max(es.grid_lines[group], distance);
        if rows && !placed && g.lane_axis == 2 && span < tracks {
            // Each automatic span participates at every eligible start.
            // Record the longest reach first, then propagate it in one
            // walk instead of expanding the item over all the rows.
            if es.grid_lines.len == at + 2 * tracks { for k in 0..2 * tracks { es.grid_lines.push(-GT_INF); } }
            let bound = at + 2 * tracks + (if end { 2 * (span - 1) + 1 } else { 2 * (tracks - span) });
            es.grid_lines[bound] = max(es.grid_lines[bound], distance);
        }
        es.gi[i].group = group as! i32;
        if rows { es.gi[i].shim = distance; } else { es.gi[i].xshim = distance; }
    }
    if es.grid_lines.len == at { return; }
    if rows && es.grid_lines.len > at + 2 * tracks {
        var head = -GT_INF;
        var tail = -GT_INF;
        for k in 0..tracks {
            let r = tracks - k - 1;
            let a = at + 2 * r;
            let z = at + 2 * k + 1;
            head = max(head, es.grid_lines[a + 2 * tracks]);
            tail = max(tail, es.grid_lines[z + 2 * tracks]);
            es.grid_lines[a] = max(es.grid_lines[a], head);
            es.grid_lines[z] = max(es.grid_lines[z], tail);
            es.gt[t0 + r].first_line = es.grid_lines[a];
            es.gt[t0 + k].last_line = es.grid_lines[z];
        }
    }
    for i in s.gm..ge {
        let g = es.gi[i];
        if g.group < 0 { continue; }
        let largest = es.grid_lines[g.group as i64];
        if rows { es.gi[i].shim = largest - g.shim; }
        else {
            let shift = largest - g.xshim;
            es.gi[i].xshim = shift;
            es.gi[i].lo += shift;
            es.gi[i].hi += shift;
            // A definite lane minimum already gives the item's
            // minimum contribution, independently of its alignment.
            if s.fill_y && width_prop(es, g.box, X_MIN_WIDTH, -1.0) >= 0.0 { continue; }
            es.gi[i].mn += shift;
            // Clamp the automatic minimum with the baseline shim
            // inside the available space. Neither padding nor the
            // alignment offset can be compressed to fit the track.
            let x = es.boxes[g.box];
            if shift > 0.0 && g.mn + shift > g.cap && !x.anon &&
                s_kw(es, x.st, X_MIN_WIDTH) == W_AUTO &&
                (s_kw(es, x.st, X_WIDTH) == W_AUTO || s_pct(es, x.st, X_WIDTH)) {
                let edge = hedge(es, g.box) + lb_ml(es, x) + lb_mr(es, x) + g.xl + g.xr;
                es.gi[i].mn = max(g.cap, edge + shift);
            }
        }
    }
    es.grid_lines.resize(at);
}
// The border-box width of an item in an area aw wide.
recursive fn grid_item_width(es: Es&, b: i64, c: i64, aw: f64, stacking: bool = false) -> f64 {
    let x = es.boxes[c];
    let js = self_align(es, b, c, X_JUSTIFY_SELF, X_JUSTIFY_ITEMS);
    let autos = margin_auto(es, c, X_MARGIN_LEFT) || margin_auto(es, c, X_MARGIN_RIGHT);
    let avail = aw - lb_ml(es, x) - lb_mr(es, x);
    // The fill axis of a lane grid has no common column width.
    if stacking && (js == W_NORMAL || js == W_STRETCH) { return fit_width(es, c, aw, avail); }
    // A non-replaced item with an unresolved block size stretches in
    // the inline axis first. Its aspect ratio can then grow an auto row.
    let fills = js == W_STRETCH || js == W_NORMAL && (!grid_keeps(es, c) || x.kind != BX_REPL && height_prop(es, c, X_HEIGHT, es.ih) < 0.0);
    if fills && !autos && (x.anon || s_kw(es, x.st, X_WIDTH) == W_AUTO || width_prop(es, c, X_WIDTH, aw) < 0.0 && width_keyword(es, c, avail) < 0.0) { return clamp_w(es, c, avail, aw); }
    return fit_width(es, c, aw, avail);
}
// Is an item stretched across its column?
fn grid_fills(es: Es&, b: i64, c: i64) -> bool {
    return self_align(es, b, c, X_JUSTIFY_SELF, X_JUSTIFY_ITEMS) == W_STRETCH && !margin_auto(es, c, X_MARGIN_LEFT) && !margin_auto(es, c, X_MARGIN_RIGHT);
}
// Stretch uses the opening in the stack. For intrinsic wrapping
// the whole inline size is available, independent of lane occupancy.
fn grid_item_space(es: const Es&, s: GridS, g: GItem, cw: f64) -> f64 {
    if s.stack_cols && cw >= 0.0 { return cw; }
    return lane_width(es, s.t0, g.c, g.cs);
}
// A vertical subgrid inherits the physical columns. Its other axis
// has to size the stack, so the provisional level cannot constrain it.
fn grid_item_height_basis(es: const Es&, s: GridS, g: GItem, gap: f64) -> f64 {
    if s.stack_rows && g.hull & 1 != 0 && vertical_context(es, g.box) { return -1.0; }
    return grid_known(es, s, g, gap);
}
recursive fn grid_natural_heights(es: Es&, b: i64, s: GridS, ge: i64, cgap: f64, rgap: f64, cw: f64 = -1.0) {
    let gm = s.gm;
    let t0 = s.t0;
    let rt = t0 + s.nc;
    // Row lanes wrap against the full container width. Independent
    // stacks share no column boundary, even during remeasurement.
    for i in gm..ge {
        let g = es.gi[i];
        let aw = grid_item_space(es, s, g, cw);
        box_edges(es, g.box, aw);
        // rows of a known size are there for percentages
        let known = grid_item_height_basis(es, s, g, rgap);
        let ih = es.ih;
        es.ih = known;
        var w = grid_item_width(es, b, g.box, aw, s.stack_cols);
        es.ih = ih;
        if g.cbase_col && g.xshim > 0.0 {
            let js = self_align(es, b, g.box, X_JUSTIFY_SELF, X_JUSTIFY_ITEMS);
            let autos = margin_auto(es, g.box, X_MARGIN_LEFT) || margin_auto(es, g.box, X_MARGIN_RIGHT);
            let fills = js == W_STRETCH || js == W_NORMAL && !grid_keeps(es, g.box);
            if !fills || autos { w = clamp_w(es, g.box, w + g.xshim, aw); }
        }
        if g.hull & 1 != 0 { w = max(0.0, aw - bx_ml(es, g.box) - bx_mr(es, g.box)); sub_sizes(es, g, t0, false, cgap); }
        if !grid_fills(es, b, g.box) {
            let by = grid_ratio_width(es, g.box, known, false, s.stack_cols && s.sub.rs > 0);
            if by >= 0.0 { w = clamp_w(es, g.box, by, aw); }
        }
        // The under edge of an orthogonal item depends on the very
        // row being sized. Measure its minimum contribution first and
        // align again once the row is definite.
        if known < 0.0 && vertical_context(es, g.box) && lb_sub(es, es.boxes[g.box]) < 0 &&
            s_kw(es, es.boxes[g.box].st, X_HEIGHT) == W_AUTO && item_align(es, b, g.box) == W_BASELINE &&
            grid_baseline_fraction(es, b, true) == 1.0 &&
            !margin_auto(es, g.box, X_MARGIN_TOP) && !margin_auto(es, g.box, X_MARGIN_BOTTOM) {
            let lo, _hi = orthogonal_intrinsic_height(es, g.box);
            es.gi[i].fit_baseline = true;
            lay(es, g.box, w, lo, known);
        } else if g.cbase_col && g.xshim > 0.0 {
            let cal = s_kw(es, es.boxes[g.box].st, X_ALIGN_CONTENT);
            let old_pb = es.pad_shim_box; let old_pt = es.pad_shim_top; let old_pbot = es.pad_shim_bot;
            es.pad_shim_box = g.box;
            es.pad_shim_top = if cal == W_BASELINE { g.xshim } else { 0.0 };
            es.pad_shim_bot = if cal == W_LAST_BASELINE { g.xshim } else { 0.0 };
            lay(es, g.box, w, -1.0, known);
            es.pad_shim_box = old_pb; es.pad_shim_top = old_pt; es.pad_shim_bot = old_pbot;
        } else {
            lay(es, g.box, w, -1.0, known);
        }
    }
    grid_shims(es, s, true, rgap);
}
// Per-row flags retained alongside offsets for the later column pass.
const ROW_MONOLITH: i64 = 1;
const ROW_AVOID_BEFORE: i64 = 2;
const ROW_AVOID_AFTER: i64 = 4;
// Plan breaks while the grid still knows the lane range of each item.
// Each lane advances separately until an item spans several of them.
struct LaneBreak { keep: f64 = 0.0, force: bool = false }
// A sole float can carry all the in-flow height of a grid item.
fn lane_content(es: const Es&, b: i64) -> i64 {
    var c = es.boxes[b].first;
    while c >= 0 && blank_text(es, c) { c = es.boxes[c].next; }
    if c >= 0 {
        let q = es.boxes[c];
        if q.out > 0 && q.out < 3 && q.kind == BX_BLOCK && white_run(es, q.next) && q.y == 0.0 && q.h == es.boxes[b].h { return c; }
    }
    return b;
}
// Keep the ordinary column path for text lines, overlapping blocks
// and nested layouts whose child offsets don't describe a simple run.
fn lane_blocks(es: Es&, b: i64) -> bool {
    let q = es.boxes[b];
    var c = q.first;
    var end = 0.0;
    while c >= 0 {
        let x = es.boxes[c];
        if x.out < 3 {
            if x.kind != BX_BLOCK || x.anon || x.out != 0 || x.first >= 0 ||
                x.y < end - 0.01 || lb_mt(es, x) != 0.0 || lb_mb(es, x) != 0.0 ||
                column_avoid(es, x.st, "break-before", "-webkit-column-break-before") || column_avoid(es, x.st, "break-after", "-webkit-column-break-after") { return false; }
            end = x.y + x.h;
        }
        c = x.next;
    }
    return true;
}
// A break inside one lane can move the row end for every item. Measure
// first, since a sibling may require retrying from the next column.
// The first child of a row item propagates its break to the row.
fn lane_breaks(es: Es&, box: i64, top: f64, height: f64, keep: f64, row: bool, apply: bool) -> f64 {
    let q = es.boxes[box];
    var c = q.first;
    var growth = 0.0;
    var after = false;
    while c >= 0 {
        let x = es.boxes[c];
        if x.out >= 3 {
            if apply && growth > 0.0 { bx_set_suy(es, c, lb_suy(es, x) + growth); }
        } else if !row || x.out == 0 && !x.anon && x.kind == BX_BLOCK {
            let start = top + x.y + growth;
            let edge = (floor(start / height) + 1.0) * height;
            let forced = after || es.styles[x.st].broken && says_column(es, x.st, "break-before", "-webkit-column-break-before", "break-before");
            let whole = column_monolith(es, c) || column_avoid(es, x.st, "break-inside", "-webkit-column-break-inside");
            let tail = x.next < 0 && keep > 0.0 && x.h + keep <= height && start + x.h + keep > edge;
            if (!row || c != q.first) && start > edge - height + 0.01 && (forced || tail || whole && x.h <= height && start + x.h > edge) {
                growth += edge - start;
            }
            if apply { es.boxes[c].y += growth; }
            after = es.styles[x.st].broken && says_column(es, x.st, "break-after", "-webkit-column-break-after", "break-after");
        }
        c = x.next;
    }
    return growth;
}
fn lane_expand(es: Es&, b: i64, top: f64, height: f64, keep: f64) -> f64 {
    let box = lane_content(es, b);
    let q = es.boxes[box];
    var growth = 0.0;
    if q.ifc {
        for i in lb_ln(es, q)..lb_ln(es, q) + lb_ln_n(es, q) {
            let line = es.col_lines[i];
            let start = top + line.y0 + growth;
            let edge = (floor(start / height) + 1.0) * height;
            if start + line.y1 - line.y0 > edge + 0.01 && start > edge - height + 0.01 {
                growth += edge - start;
            }
            if growth > 0.0 {
                shift_column_line(es, line, 0.0, growth);
                es.col_lines[i].y0 += growth;
                es.col_lines[i].y1 += growth;
                if line.baseline >= 0.0 { es.col_lines[i].baseline += growth; }
            }
        }
    } else { growth = lane_breaks(es, box, top, height, keep, false, true); }
    es.boxes[box].h += growth;
    if box != b { es.boxes[b].h += growth; }
    return es.boxes[box].h;
}
// Group horizontal stacks by their starting row. Rows linked by
// break avoidance still use the column breaker's track groups.
fn fragment_lane_rows(es: Es&, s: GridS, ge: i64, depth: f64, inset: f64, fixed: bool) -> bool, f64 {
    let rt = s.t0 + s.nc;
    var starts: i64[>..] = [];
    var links: i64[>..] = [];
    var forced: bool[>..] = [];
    starts.resize(s.nr, -1);
    links.resize(ge - s.gm, -1);
    forced.resize(s.nr + 1, false);
    var plan = fixed || s.nr == 1;
    var child = es.boxes[s.owner].first;
    while child >= 0 {
        if es.boxes[child].out >= 3 { plan = true; break; }
        child = es.boxes[child].next;
    }
    for i in s.gm..ge {
        let g = es.gi[i];
        let q = es.boxes[g.box];
        if q.anon || g.r < 0 || g.r + g.rs > s.nr || column_edge_avoid(es, g.box, true) ||
            column_edge_avoid(es, g.box, false) { return false, 0.0; }
        // Ordinary rows, including aligned items shorter than their
        // tracks, can share the grid breaker's treatment of decoration.
        let tall = q.h > depth && inset == 0.0 && (s_auto(es, q.st, X_HEIGHT) ||
            g.rs == 1 && q.h == es.gt[rt + g.r].base);
        if tall || q.first >= 0 || es.styles[q.st].broken || column_monolith(es, g.box) ||
            vertical_context(es, g.box) || lb_mt(es, q) < 0.0 { plan = true; }
        links[i - s.gm] = starts[g.r];
        starts[g.r] = i;
        if es.styles[q.st].broken {
            if says_column(es, q.st, "break-before", "-webkit-column-break-before", "break-before") { forced[g.r] = true; }
            if says_column(es, q.st, "break-after", "-webkit-column-break-after", "break-after") { forced[g.r + g.rs] = true; }
        }
        if q.first >= 0 {
            let first = es.boxes[q.first];
            if !first.anon && first.out == 0 && first.kind == BX_BLOCK && es.styles[first.st].broken &&
                says_column(es, first.st, "break-before", "-webkit-column-break-before", "break-before") { forced[g.r] = true; }
            if forced_item_end(es, g.box) { forced[g.r + g.rs] = true; }
        }
    }
    if !plan { return false, 0.0; }
    // Retain the gap before each row separately from its growth:
    // an item spanning a deferred row may already have finished.
    var gaps: f64[>..] = [];
    var gains: f64[>..] = [];
    var advance = 0.0;
    var expanded = 0.0;
    for r in s.nr {
        let row = es.gt[rt + r];
        var top = inset + row.pos + advance;
        var growth = 0.0;
        var keep = 0.0;
        var stretch = false;
        var whole = false;
        for pass in 2 {
            growth = 0.0;
            var i = starts[r];
            while i >= 0 {
                let g = es.gi[i];
                let item = es.boxes[g.box];
                let atomic = column_monolith(es, g.box) || vertical_context(es, g.box);
                if atomic || column_avoid(es, item.st, "break-inside", "-webkit-column-break-inside") {
                    keep = max(keep, item.h + lb_mt(es, item));
                    if g.rs == 1 && s_auto(es, item.st, X_HEIGHT) { stretch = true; }
                    if atomic && g.rs == 1 && item.h == row.base { whole = true; }
                }
                if !atomic && g.rs == 1 && row.maxk == GK_AUTO && !item.ifc && item.first >= 0 && s_auto(es, item.st, X_HEIGHT) {
                    let extra = lane_breaks(es, g.box, item.y + advance, depth, 0.0, true, false);
                    growth = max(growth, extra + item.y + item.h + lb_mb(es, item) - inset - row.pos - row.base);
                }
                i = links[i - s.gm];
            }
            let edge = ceil(top / depth) * depth;
            let move_row = forced[r] || top + keep > edge || stretch && top + row.base + growth > edge;
            if pass == 1 || r == 0 || edge <= top || !move_row { break; }
            advance += edge - top;
            top = edge;
        }
        // An oversized monolith paints beyond the column. Its overflow
        // consumes no space in the continuation of a parallel item.
        if whole && row.base > depth { growth = depth - row.base; }
        var i = starts[r];
        while i >= 0 {
            let g = es.gi[i];
            let item = es.boxes[g.box];
            es.boxes[g.box].y += advance;
            if lb_mt(es, item) < 0.0 {
                let ext = bx_ext_at(es, g.box);
                es.b_ext[ext].flex_margin_break = true;
            }
            if g.rs == 1 && !item.ifc && item.first >= 0 && !column_monolith(es, g.box) && !vertical_context(es, g.box) {
                lane_breaks(es, g.box, item.y + advance, depth, 0.0, true, true);
                if !clips_content(es, g.box) {
                    var end = item.h;
                    var child = item.first;
                    while child >= 0 {
                        let x = es.boxes[child];
                        if x.out == 0 && !column_monolith(es, child) { end = max(end, x.y + x.h); }
                        child = x.next;
                    }
                    if end > item.h + growth {
                        let ext = bx_ext_at(es, g.box);
                        es.b_ext[ext].col_end = (end - 0.03) as f32;
                    }
                }
            }
            i = links[i - s.gm];
        }
        es.gt[rt + r].pos += expanded;
        es.gt[rt + r].base += growth;
        gaps.push(advance - expanded);
        gains.push(growth);
        advance += growth;
        expanded += growth;
    }
    for i in s.gm..ge {
        let g = es.gi[i];
        let item = es.boxes[g.box];
        if !s_auto(es, item.st, X_HEIGHT) || vertical_context(es, g.box) || column_monolith(es, g.box) { continue; }
        let align = self_align(es, s.owner, g.box, X_ALIGN_SELF, X_ALIGN_ITEMS);
        var extra = 0.0;
        if align == W_STRETCH || align == W_NORMAL {
            extra = gains[g.r];
            for r in g.r + 1..g.r + g.rs {
                if item.y + item.h + extra <= inset + es.gt[rt + r].pos + gaps[r] { break; }
                extra += gaps[r] - gaps[r - 1] + gains[r];
            }
        } else if g.rs == 1 && !item.ifc && item.first >= 0 { extra = gains[g.r]; }
        if extra != 0.0 {
            es.boxes[g.box].h = max(0.0, item.h + extra);
            if extra < 0.0 {
                let ext = bx_ext_at(es, g.box);
                es.b_ext[ext].column_tail = true;
            }
        }
    }
    return true, advance;
}
// Fragment an auto-sized row at line or child boundaries before
// resolving grid areas for positioned descendants. With overlapping
// items, row spans or linked rows the outer breaker needs the tracks.
fn expand_grid_rows(es: Es&, s: GridS, ge: i64, height: f64, inset: f64) -> f64 {
    let rt = s.t0 + s.nc;
    var rows: i64[>..] = [];
    rows.resize(s.nr, -1);
    var grow: bool[>..] = [];
    grow.resize(s.nr, false);
    var inner = false;
    for i in s.gm..ge {
        let g = es.gi[i];
        let q = es.boxes[g.box];
        if g.rs != 1 || g.r < 0 || g.r >= s.nr || rows[g.r] >= 0 || column_edge_avoid(es, g.box, true) ||
            column_edge_avoid(es, g.box, false) || forced_item_end(es, g.box) { return -1.0; }
        let t = es.gt[rt + g.r];
        grow[g.r] = t.maxk == GK_AUTO && q.kind == BX_BLOCK && !q.anon && q.first >= 0 &&
            !column_monolith(es, g.box) && !clips_content(es, g.box) &&
            abs_f(q.h - t.base) < 0.01 && abs_f(q.y - inset - t.pos) < 0.01 &&
            s_auto(es, q.st, X_HEIGHT) && (q.ifc && lb_ln_n(es, q) >= 2 ||
                !q.ifc && es.boxes[q.first].next >= 0 && lane_blocks(es, g.box));
        // A shorter balanced row has no definite break position yet.
        if grow[g.r] && (es.lane_h > 0.0 || t.base > height) { inner = true; }
        rows[g.r] = g.box;
    }
    if !inner { return -1.0; }
    // Moving a whole item advances the flow. Only a break within an
    // item expands its track and changes later grid line positions.
    var added = 0.0;
    var expanded = 0.0;
    for r in s.nr {
        let b = rows[r];
        es.gt[rt + r].pos += expanded;
        if b < 0 { continue; }
        let item = es.boxes[b];
        let anchor = item.y + added;
        let boundary = ceil(anchor / height) * height;
        var keep = 0.0;
        if !item.anon && column_avoid(es, item.st, "break-inside", "-webkit-column-break-inside") { keep = item.h; }
        else if item.ifc && lb_ln_n(es, item) > 0 {
            let at = lb_ln(es, item);
            let take = min(lb_ln_n(es, item), column_line_min(es, item.st, "orphans", lb_ln_n(es, item)));
            keep = es.col_lines[at + take - 1].y1;
            if keep > height { keep = height; }
        } else if item.first >= 0 {
            let child = es.boxes[item.first];
            if !child.anon && child.out == 0 && child.kind == BX_BLOCK && column_avoid(es, child.st, "break-inside", "-webkit-column-break-inside") {
                keep = child.y + child.h;
            }
        }
        if keep > 0.0 && keep <= height && anchor + keep > boundary && boundary > anchor {
            added += boundary - anchor;
        }
        es.boxes[b].y += added;
        let q = es.boxes[b];
        if grow[r] {
            let growth = lane_expand(es, b, q.y, height, 0.0) - q.h;
            es.gt[rt + r].base += growth;
            added += growth;
            expanded += growth;
        }
    }
    return added;
}
fn lane_fragments(es: Es&, s: GridS, ge: i64, height: f64, inset: f64, gap: f64) -> f64 {
    var adjacent: i64[>..] = [];
    var plan: LaneBreak[>..] = [];
    adjacent.resize(s.nc, -1);
    plan.resize(ge - s.gm, LaneBreak {});
    // Dense placement can put a later item above a spanner. Keep
    // paint order intact and sort just the break traversal.
    var order: i64[>..] = [];
    var ends: f64[>..] = [];
    ends.resize(s.nc, inset);
    for rank in ge - s.gm {
        let i = if s.reverse_y { ge - rank - 1 } else { s.gm + rank };
        let g = es.gi[i];
        let q = es.boxes[g.box];
        if q.kind != BX_BLOCK || q.anon || q.out != 0 || lb_mt(es, q) < 0.0 ||
            lb_mb(es, q) != 0.0 || g.c < 0 || g.c + g.cs > s.nc ||
            q.first >= 0 && !(q.ifc && lb_ln_n(es, q) >= 2) && !lane_blocks(es, lane_content(es, g.box)) { return -1.0; }
        var k = order.len;
        order.push(i);
        if s.dense {
            while k > 0 && es.boxes[es.gi[order[k - 1]].box].y > q.y {
                order[k] = order[k - 1];
                k -= 1;
            }
            order[k] = i;
        }
    }
    for i in order {
        let g = es.gi[i];
        let q = es.boxes[g.box];
        var natural = 0.0;
        for j in g.c..g.c + g.cs { natural = max(natural, ends[j]); }
        if abs_f(q.y - natural - lb_mt(es, q)) > 0.01 { return -1.0; }
        for j in g.c..g.c + g.cs { ends[j] = q.y + q.h + gap; }
    }
    // Walk backwards so a chain of avoided boundaries reserves the
    // whole run. Forced breaks take precedence over avoidance.
    for rank in ge - s.gm {
        let i = order[order.len - rank - 1];
        let g = es.gi[i];
        let q = es.boxes[g.box];
        let force_after = es.styles[q.st].broken && says_column(es, q.st, "break-after", "-webkit-column-break-after", "break-after");
        let avoid_after = column_avoid(es, q.st, "break-after", "-webkit-column-break-after");
        var keep = 0.0;
        for j in g.c..g.c + g.cs {
            let k = adjacent[j];
            if k >= 0 {
                let following = es.boxes[es.gi[k].box];
                if force_after { plan[k - s.gm].force = true; }
                if !plan[k - s.gm].force && (avoid_after || column_avoid(es, following.st, "break-before", "-webkit-column-break-before")) {
                    keep = max(keep, gap + lb_mt(es, following) + following.h + plan[k - s.gm].keep);
                }
            }
            adjacent[j] = i;
        }
        plan[i - s.gm].keep = keep;
        plan[i - s.gm].force = es.styles[q.st].broken && says_column(es, q.st, "break-before", "-webkit-column-break-before", "break-before");
    }
    for j in s.nc { ends[j] = inset; }
    var extent = inset;
    for i in order {
        let g = es.gi[i];
        let q = es.boxes[g.box];
        var base = 0.0;
        for j in g.c..g.c + g.cs { base = max(base, ends[j]); }
        let edge = (floor(base / height) + 1.0) * height;
        let item = plan[i - s.gm];
        let run = q.h + item.keep;
        let whole = column_avoid(es, q.st, "break-inside", "-webkit-column-break-inside") || column_monolith(es, g.box);
        var top = base + lb_mt(es, q);
        let expand = q.first >= 0 && !whole && s_auto(es, q.st, X_HEIGHT);
        // Let the first block stay here if an internal break can
        // keep the tail with the next item. Otherwise carry the item
        // across the break, discarding its margin on a soft break.
        var first = if expand { es.boxes[lane_content(es, g.box)].first } else { -1 };
        while first >= 0 && es.boxes[first].out >= 3 { first = es.boxes[first].next; }
        let inside = first >= 0 && es.boxes[first].next >= 0 && top + es.boxes[first].h <= edge;
        let carry = first >= 0 && column_monolith(es, first) && es.boxes[first].h <= height &&
            top + es.boxes[first].h > edge;
        let move = carry || !inside && run <= height && item.keep > 0.0 && top + run > edge ||
            whole && top + q.h > edge;
        if base > edge - height + 0.01 {
            if item.force { top = edge + lb_mt(es, q); }
            else if move { top = edge; }
        }
        es.boxes[g.box].y = top;
        let full = if expand { lane_expand(es, g.box, top, height, item.keep) } else { q.h };
        let size = if full > q.h { max(q.h, clamp_h(es, g.box, full, -1.0)) } else { full };
        es.boxes[g.box].h = size;
        // Overflow has its own continuation. Keep it separate from
        // the advance of later items in these lanes.
        if q.ext >= 0 { es.b_ext[q.ext].col_end = 0.0; }
        if full > size && !clips_content(es, g.box) {
            let ext = bx_ext_at(es, g.box);
            es.b_ext[ext].col_end = (full - 0.03) as f32;
        } else if q.first >= 0 && !expand && !whole && !clips_content(es, g.box) {
            var end = 0.0;
            var c = q.first;
            while c >= 0 {
                let x = es.boxes[c];
                if x.out == 0 && !column_monolith(es, c) { end = max(end, x.y + x.h); }
                c = x.next;
            }
            if end > size {
                let ext = bx_ext_at(es, g.box);
                es.b_ext[ext].col_end = (end - 0.03) as f32;
            }
        }
        // The row gap belongs to this fragment. It cannot indent the
        // first item after a column break or extend the last lane.
        let end = top + size;
        let next = if gap > 0.0 { min(end + gap, ceil(end / height) * height) } else { end };
        for j in g.c..g.c + g.cs { ends[j] = next; }
        extent = max(extent, end);
    }
    return extent - inset;
}
recursive fn lay_grid(es: Es&, b: i64, cw: f64, ch: f64) -> f64 {
    let st = es.boxes[b].st;
    let px = inline_origin(es, b);
    let py = bx_bt(es, b) + bx_pt(es, b);
    var cgap = s_len(es, st, X_COLUMN_GAP, cw);
    var rgap = s_len(es, st, X_ROW_GAP, max(ch, 0.0));
    if bx_sub(es, b) >= 0 {
        let sg0 = es.subs[bx_sub(es, b)];
        if sg0.cs > 0 && s_kw(es, st, X_COLUMN_GAP) == W_NORMAL { cgap = sg0.cgap; }
        if sg0.rs > 0 && s_kw(es, st, X_ROW_GAP) == W_NORMAL { rgap = sg0.rgap; }
    }
    let s = grid_setup(es, b, cw, ch, cgap, rgap, bx_lc(es, b));
    let t0 = s.t0;
    let rt = t0 + s.nc;
    let gm = s.gm;
    let ge = es.gi.len;
    let rtl = is_rtl(es, b);
    for i in gm..ge { box_edges(es, es.gi[i].box, 0.0); }
    let nm = es.gn.len;
    grid_ghosts(es, s, gm, ge, nm, cgap, rgap, cgap, rgap);
    // tracks that are the parent's
    let sc = s.sub.cs > 0 && s.sub.ct >= 0;
    let sr = s.sub.rs > 0 && s.sub.rt >= 0;
    var jc = s_kw(es, st, X_JUSTIFY_CONTENT);
    if jc == W_LEFT && rtl || jc == W_RIGHT && !rtl { jc = W_END; }
    var ac = s_kw(es, st, X_ALIGN_CONTENT);
    // Fixed and intrinsic stack sizes keep their natural spacing. An automatic
    // or percentage item still needs the containing block's size.
    // Keep the alignment space for a single level of items.
    if s.fill_x && jc == W_NORMAL && (s.nc > 1 || s.reverse_x) { jc = W_FLEX_START; }
    if s.fill_y && ac == W_NORMAL && (s.nr > 1 || s.reverse_y) { ac = W_FLEX_START; }
    jc = lane_align(jc, s.reverse_x);
    ac = lane_align(ac, s.reverse_y);
    // A scroll container has a reversed origin even when the track
    // axis itself is clipped and only the other axis can scroll.
    let scroller = (s.reverse_x || s.reverse_y) && (scroll_axis(es, st, X_OVERFLOW_X) || scroll_axis(es, st, X_OVERFLOW_Y));
    let shift_x = s.fill_y && s.reverse_x && scroller;
    let shift_y = s.fill_x && s.reverse_y && scroller;
    if sr { let _e = sub_tracks(es, rt, s.nr, s.sub.rt); }
    if sc { let _e = sub_tracks(es, t0, s.nc, s.sub.ct); }
    else {
        grid_share_rows(es, s, ge, rgap);
        grid_measure(es, s, false, cgap, rgap, ch);
        track_size(es, t0, s.nc, gm, false, cw, cgap, grid_stretches(jc), 0);
        let _w = track_positions(es, t0, s.nc, cw, jc, s_safe(es, st, X_JUSTIFY_CONTENT), s.fill_x && s.reverse_x, shift_x);
    }
    grid_natural_heights(es, b, s, ge, cgap, rgap, cw);
    if !sr {
        grid_measure(es, s, true, rgap, 0.0, ch);
        track_size(es, rt, s.nr, gm, true, ch, rgap, grid_stretches(ac), 0);
    }
    // Resolve percentages against the first row sizes for the second
    // column pass, keeping intrinsic definitions for the final row pass.
    var resolved = s;
    resolved.rows_resolved = true;
    var room = ch;
    if sr { es.gt_total = sub_tracks(es, rt, s.nr, s.sub.rt); }
    else if room < 0.0 {
        var total = track_positions(es, rt, s.nr, -1.0, W_NORMAL, false);
        let mh = min_content_height(es, b, bx_lc(es, b));
        // percentages and fractional flex rows count from the height there is now
        var has_fr = false;
        for k in rt..rt + s.nr { if es.gt[k].maxk == GK_FR { has_fr = true; break; } }
        let again = has_fr || s_pct(es, st, X_ROW_GAP) || track_relative(es, st, X_GRID_TEMPLATE_ROWS) || track_relative(es, st, X_GRID_AUTO_ROWS);
        // Flexible rows grow to the minimum height only after the
        // intrinsic fraction has contributed to column sizing.
        if has_fr && mh > total && !s.fill_x && !s.fill_y {
            for i in gm..ge {
                let g = es.gi[i];
                if g.known_h >= 0.0 || !grid_cyclic_ratio(es, g.box) { continue; }
                for k in g.r..g.r + g.rs {
                    if es.gt[rt + k].maxk == GK_FR {
                        es.gi[i].known_h = grid_known(es, resolved, g, rgap);
                        break;
                    }
                }
            }
        }
        // The second pass resolves percentages and flexible tracks
        // against the used content height, including the maximum.
        let mx = height_prop(es, b, X_MAX_HEIGHT, bx_lc(es, b));
        if again {
            let limited = if mx >= 0.0 { min(total, mx - vedge(es, b)) } else { total };
            room = max(limited, mh);
            rgap = s_len(es, st, X_ROW_GAP, room);
            es.gt.resize(rt);
            grid_tracks(es, b, true, room, s.ar, s.orw, s.nr);
            track_size(es, rt, s.nr, gm, true, room, rgap, grid_stretches(ac), 0);
            let _t = track_positions(es, rt, s.nr, room, ac, s_safe(es, st, X_ALIGN_CONTENT), s.fill_y && s.reverse_y, shift_y);
            es.gt_total = total;
        }
        else {
            if mh > total { track_size(es, rt, s.nr, gm, true, mh, rgap, grid_stretches(ac), 0); room = mh; }
            // lined up in no more than its greatest height
            if room < 0.0 && mx >= 0.0 && mx - vedge(es, b) < total { room = max(0.0, mx - vedge(es, b)); }
            es.gt_total = track_positions(es, rt, s.nr, room, ac, s_safe(es, st, X_ALIGN_CONTENT), s.fill_y && s.reverse_y, shift_y);
        }
    }
    else { es.gt_total = track_positions(es, rt, s.nr, room, ac, s_safe(es, st, X_ALIGN_CONTENT), s.fill_y && s.reverse_y, shift_y); }
    var total = es.gt_total;
    if !sc && grid_width_depends_on_rows(es, b, s, ge, rgap) {
        grid_share_rows(es, resolved, ge, rgap);
        grid_measure(es, resolved, false, cgap, rgap, ch);
        track_size(es, t0, s.nc, gm, false, cw, cgap, grid_stretches(jc), 0);
        let _w2 = track_positions(es, t0, s.nc, cw, jc, s_safe(es, st, X_JUSTIFY_CONTENT), s.fill_x && s.reverse_x, shift_x);
        var realign = false;
        var ratio_changed = false;
        var orthogonal = false;
        for i in gm..ge {
            let g = es.gi[i];
            let aw = grid_item_space(es, s, g, cw);
            box_edges(es, g.box, aw);
            let ih = es.ih;
            let known = grid_item_height_basis(es, resolved, g, rgap);
            es.ih = known;
            var w = grid_item_width(es, b, g.box, aw, s.stack_cols);
            es.ih = ih;
            if g.cbase_col && g.xshim > 0.0 {
                let js = self_align(es, b, g.box, X_JUSTIFY_SELF, X_JUSTIFY_ITEMS);
                let autos = margin_auto(es, g.box, X_MARGIN_LEFT) || margin_auto(es, g.box, X_MARGIN_RIGHT);
                let fills = js == W_STRETCH || js == W_NORMAL && !grid_keeps(es, g.box);
                if !fills || autos { w = clamp_w(es, g.box, w + g.xshim, aw); }
            }
            // A second column pass can change internal lines even
            // if the inherited span still has the same overall width.
            if g.hull & 1 != 0 {
                w = max(0.0, aw - bx_ml(es, g.box) - bx_mr(es, g.box));
                sub_sizes(es, g, t0, false, cgap);
            }
            if g.fit_baseline { realign = true; }
            let changed = abs_f(w - es.boxes[g.box].w) > 0.001;
            if changed && grid_cyclic_ratio(es, g.box) { ratio_changed = true; }
            if vertical_context(es, g.box) && item_align(es, b, g.box) != W_STRETCH { orthogonal = true; }
            if g.fit_baseline || changed || g.hull & 1 != 0 || (g.cbase_col && g.xshim > 0.0) {
                if g.cbase_col && g.xshim > 0.0 {
                    let cal = s_kw(es, es.boxes[g.box].st, X_ALIGN_CONTENT);
                    let old_pb = es.pad_shim_box; let old_pt = es.pad_shim_top; let old_pbot = es.pad_shim_bot;
                    es.pad_shim_box = g.box;
                    es.pad_shim_top = if cal == W_BASELINE { g.xshim } else { 0.0 };
                    es.pad_shim_bot = if cal == W_LAST_BASELINE { g.xshim } else { 0.0 };
                    lay(es, g.box, w, -1.0, known);
                    es.pad_shim_box = old_pb; es.pad_shim_top = old_pt; es.pad_shim_bot = old_pbot;
                } else {
                    lay(es, g.box, w, -1.0, known);
                }
            }
        }
        if (ratio_changed || orthogonal) && !sr && !s.fill_x && !s.fill_y {
            // The first pass establishes the intrinsic height. A change
            // in column width can still resize the tracks inside it.
            grid_natural_heights(es, b, s, ge, cgap, rgap, cw);
            grid_measure(es, s, true, rgap, 0.0, ch);
            track_size(es, rt, s.nr, gm, true, room, rgap, grid_stretches(ac), 0);
            let _height = track_positions(es, rt, s.nr, room, ac, s_safe(es, st, X_ALIGN_CONTENT));
            // Use the final rows for line wrapping. Changing the items
            // here must not feed back into another track sizing pass.
            if orthogonal { grid_natural_heights(es, b, resolved, ge, cgap, rgap, cw); }
        } else if realign { grid_shims(es, s, true, rgap); }
    }
    let stack_mark = es.grid_lines.len;
    let stack_x = s.stack_cols && s.nc > 1;
    let stack_y = s.stack_rows && s.nr > 1;
    if stack_x {
        let _extent = lane_stack(es, s, ge, cgap, cw, if room >= 0.0 { room } else { total }, rgap);
    }
    else if stack_y { total = lane_stack(es, s, ge, rgap, room, cw, cgap); }
    // Only items actually placed in a row share a baseline when
    // positioning. The sizing pass considered all possible starts.
    if s.fill_x && s.nr > 1 { grid_shims(es, s, true, rgap, true); }
    for i in gm..ge {
        let g = es.gi[i];
        let ac_ = t0 + g.c + g.cs - 1;
        let ar_ = rt + g.r + g.rs - 1;
        let lane = stack_mark + 2 * (i - gm);
        let x0 = if stack_x { es.grid_lines[lane] } else { es.gt[t0 + g.c].pos };
        let y0 = if stack_y { es.grid_lines[lane] } else { es.gt[rt + g.r].pos };
        let aw = if stack_x { es.grid_lines[lane + 1] } else { max(0.0, track_end(es.gt[ac_]) - x0) };
        let ah = if stack_y { es.grid_lines[lane + 1] } else { max(0.0, track_end(es.gt[ar_]) - y0) };
        if g.hull & 2 != 0 { sub_sizes(es, g, rt, true, rgap); }
        let ta = margin_auto(es, g.box, X_MARGIN_TOP);
        let ba = margin_auto(es, g.box, X_MARGIN_BOTTOM);
        var al = lane_align(self_align(es, b, g.box, X_ALIGN_SELF, X_ALIGN_ITEMS), s.reverse_y);
        var js = lane_align(self_align(es, b, g.box, X_JUSTIFY_SELF, X_JUSTIFY_ITEMS), s.reverse_x);
        // Normal items keep their natural size in the fill direction.
        // Explicit stretch waits for the final opening, including backfills.
        // Resolve percentages in the fill direction against the
        // container, even when intrinsic content overflows its slot.
        let st_item = es.boxes[g.box].st;
        if s.fill_x && !es.boxes[g.box].anon && (s_pct(es, st_item, X_WIDTH) ||
            s_pct(es, st_item, X_MAX_WIDTH) || s_pct(es, st_item, X_MIN_WIDTH)) {
            let width = grid_item_width(es, b, g.box, cw, s.stack_cols);
            if width != es.boxes[g.box].w { lay(es, g.box, width, -1.0, ah); }
        } else if stack_x && js == W_STRETCH {
            let width = grid_item_width(es, b, g.box, aw);
            if width != es.boxes[g.box].w { lay(es, g.box, width, -1.0, ah); }
        }
        let x = es.boxes[g.box];
        if stack_x && (js == W_NORMAL || js == W_STRETCH) { js = if s.reverse_x { W_END } else { W_START }; }
        if s.stack_rows && al == W_NORMAL { al = if s.reverse_y { W_END } else { W_START }; }
        let keeps = grid_keeps(es, g.box);
        var auto_h = x.anon || s_kw(es, x.st, X_HEIGHT) == W_AUTO;
        if !auto_h { let k = s_kw(es, x.st, X_HEIGHT); auto_h = k != W_MIN_CONTENT && k != W_MAX_CONTENT && k != W_FIT_CONTENT && height_prop(es, g.box, X_HEIGHT, ah) < 0.0; }
        var shim = g.shim;
        var xshim = g.xshim;
        var from_end = g.from_end;
        var from_right = g.from_right;
        let projected = grid_projection(es, s, i);
        if projected >= 0 {
            let other = es.gi[projected];
            if sc {
                xshim = if s.sub.cross { other.shim } else { other.xshim };
                // Right is already a physical edge, even if the child
                // numbers its columns in the opposite direction.
                from_right = if s.sub.cross { other.from_end != s.sub.back_c } else { other.from_right };
            }
            if sr {
                shim = if s.sub.cross { other.xshim } else { other.shim };
                from_end = (if s.sub.cross { other.from_right } else { other.from_end }) != s.sub.back_r;
            }
        }
        let apply_row_cbase = g.cbase_row && shim > 0.0;
        let apply_col_cbase = g.cbase_col && xshim > 0.0;
        let old_pb = es.pad_shim_box; let old_pt = es.pad_shim_top; let old_pbot = es.pad_shim_bot;
        if apply_row_cbase {
            box_edges(es, g.box, aw);
            es.pad_shim_box = g.box;
            es.pad_shim_top = if from_end { 0.0 } else { shim };
            es.pad_shim_bot = if from_end { shim } else { 0.0 };
        } else if apply_col_cbase {
            let cal = s_kw(es, x.st, X_ALIGN_CONTENT);
            es.pad_shim_box = g.box;
            es.pad_shim_top = if cal == W_BASELINE { xshim } else { 0.0 };
            es.pad_shim_bot = if cal == W_LAST_BASELINE { xshim } else { 0.0 };
        }
        if g.hull & 2 != 0 { lay(es, g.box, x.w, max(0.0, ah - lb_mt(es, x) - lb_mb(es, x)), ah); }
        else if auto_h && (al == W_STRETCH || al == W_NORMAL && !keeps) && !ta && !ba {
            let want = clamp_h(es, g.box, ah - lb_mt(es, x) - lb_mb(es, x), ah);
            var w = x.w;
            if keeps && !grid_fills(es, b, g.box) && s_auto(es, x.st, X_WIDTH) {
                let r = aspect_of(es, g.box);
                if r > 0.0 { w = clamp_w(es, g.box, transfer_width(es, g.box, want, r), aw); }
            }
            if apply_row_cbase || abs_f(want - x.h) > 0.001 || abs_f(w - x.w) > 0.001 || x.pct { lay(es, g.box, w, want, ah); }
            es.boxes[g.box].known = 1;
        } else if auto_h && al == W_NORMAL && js != W_STRETCH && js != W_NORMAL && keeps && x.kind != BX_REPL && !ta && !ba && s_auto(es, x.st, X_WIDTH) {
            // With both sizes automatic, a non-stretching inline alignment
            // can take its preferred width from the completed row instead.
            let want = clamp_h(es, g.box, ah - lb_mt(es, x) - lb_mb(es, x), ah);
            let by = transfer_width(es, g.box, want, aspect_of(es, g.box));
            let w = clamp_w(es, g.box, max(by, x.w), aw);
            if apply_row_cbase || abs_f(w - x.w) > 0.001 { lay(es, g.box, w, -1.0, ah); }
        } else if !x.anon && (s_pct(es, x.st, X_HEIGHT) || s_pct(es, x.st, X_MIN_HEIGHT) || s_pct(es, x.st, X_MAX_HEIGHT) || fills_axis(es, x.st, X_HEIGHT)) {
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
                if r > 0.0 && h >= 0.0 { w = clamp_w(es, g.box, transfer_width(es, g.box, h, r), aw); }
            }
            lay(es, g.box, w, -1.0, if s.fill_y && ch >= 0.0 { ch } else { ah });
        } else if apply_row_cbase {
            lay(es, g.box, x.w, -1.0, ah);
        }
        es.pad_shim_box = old_pb; es.pad_shim_top = old_pt; es.pad_shim_bot = old_pbot;
        if stack_y && al == W_STRETCH && s.reverse_y { al = W_END; }
        let y = es.boxes[g.box];
        var cell = x0;
        if rtl { cell = cw - x0 - aw; }
        var cx = cell + lb_ml(es, y);
        var cy = y0 + lb_mt(es, y);
        let rx = aw - y.w - lb_ml(es, y) - lb_mr(es, y);
        let ry = ah - y.h - lb_mt(es, y) - lb_mb(es, y);
        if rx < 0.0 && self_safe(es, b, g.box, X_JUSTIFY_SELF, X_JUSTIFY_ITEMS) { js = W_START; }
        if ry < 0.0 && self_safe(es, b, g.box, X_ALIGN_SELF, X_ALIGN_ITEMS) { al = W_START; }
        let la = margin_auto(es, g.box, X_MARGIN_LEFT);
        let ra = margin_auto(es, g.box, X_MARGIN_RIGHT);
        if (la || ra) && rx > 0.0 { if la && ra { cx += rx / 2.0; } else if la { cx += rx; } }
        else if la || ra { if rtl { cx += rx; } }
        else if js == W_BASELINE || js == W_LAST_BASELINE { cx += if from_right { rx - xshim } else { xshim }; }
        else {
            let own_xback = (js == W_SELF_START || js == W_SELF_END) && grid_self_reverse(es, g.box, false);
            cx += rx * align_share(js, rtl, own_xback);
        }
        if (ta || ba) && ry > 0.0 { if ta && ba { cy += ry / 2.0; } else if ta { cy += ry; } }
        else if ta || ba { cy += 0.0; }
        else if al == W_BASELINE || al == W_LAST_BASELINE { cy += if from_end { ry - shim } else { shim }; }
        else {
            let own_yback = (al == W_SELF_START || al == W_SELF_END) && grid_self_reverse(es, g.box, true);
            cy += ry * align_share(al, false, own_yback);
        }
        // Relative insets use the final grid area, even when the grid
        // itself has an indefinite height. Keep the physical dimensions
        // for the placement pass, after the temporary axes are restored.
        if !x.anon && s_kw(es, x.st, X_POSITION) == W_RELATIVE &&
            (s_pct(es, x.st, X_LEFT) || s_pct(es, x.st, X_RIGHT) ||
             s_pct(es, x.st, X_TOP) || s_pct(es, x.st, X_BOTTOM)) {
            let swap = es.axis_box >= 0;
            es.gabs.push(GAbs { box: b, r: if swap { ah } else { aw }, d: if swap { aw } else { ah } });
            bx_set_garea(es, g.box, es.gabs.len - 1);
        }
        es.boxes[g.box].x = px + cx;
        es.boxes[g.box].y = py + cy;
    }
    if stack_x || stack_y { es.grid_lines.resize(stack_mark); }
    var planned = false;
    if s.fill_x && es.lane_h > 0.0 && b == es.lane_root && bx_mt(es, b) == 0.0 &&
        py < es.lane_h && !vertical_context(es, b) && !column_monolith(es, b) && !clips_content(es, b) && s.nr > 0 {
        let ok, extra = fragment_lane_rows(es, s, ge, es.lane_h, py, ch >= 0.0);
        if ok { planned = true; total += extra; }
    }
    if !planned && !stack_y && !stack_x && ch < 0.0 && es.grid_cap > 0.0 && b == es.lane_root &&
        bx_mt(es, b) == 0.0 && py < es.grid_cap && !vertical_context(es, b) &&
        !column_monolith(es, b) && !clips_content(es, b) && s.nr > 1 {
        let extra = expand_grid_rows(es, s, ge, es.grid_cap, py);
        if extra >= 0.0 { planned = true; total += extra; }
    }
    if stack_y && es.lane_h > 0.0 && b == es.lane_root && bx_mt(es, b) == 0.0 &&
        py < es.lane_h && !vertical_context(es, b) &&
        !column_monolith(es, b) && !clips_content(es, b) {
        let extent = lane_fragments(es, s, ge, es.lane_h, py, rgap);
        if extent >= 0.0 { planned = true; total = extent; }
    }
    if s.fill_y { lane_baselines(es, b, s, ge, py, if room >= 0.0 { room } else { total }); }
    else { grid_baseline(es, b, s); }
    grid_abs(es, b, s, cw);
    if es.paginating {
        // Retain row order, including explicitly placed items, for page
        // breaks. A spanning item cannot be split as independent rows.
        while es.page_boxes.len <= b { es.page_boxes.push(PageBox {}); }
        es.page_boxes[b].first_item = -1;
        var heads: i64[>..] = [];
        heads.resize(s.nr, -1);
        var spans = false;
        for i in gm..ge {
            let g = es.gi[i];
            if g.rs != 1 { spans = true; break; }
            while es.page_boxes.len <= g.box { es.page_boxes.push(PageBox {}); }
            es.page_boxes[g.box].next_item = heads[g.r];
            heads[g.r] = g.box;
        }
        if !spans {
            var head: i64 = -1;
            for i in s.nr {
                let r = s.nr - 1 - i;
                let start = py + es.gt[rt + r].pos;
                var item = heads[r];
                while item >= 0 {
                    let next = es.page_boxes[item].next_item;
                    es.page_boxes[item].line = r;
                    es.page_boxes[item].start = start;
                    es.page_boxes[item].end = start + es.gt[rt + r].base;
                    es.page_boxes[item].next_item = head;
                    head = item;
                    item = next;
                }
            }
            es.page_boxes[b].first_item = head;
        }
    }
    let g0 = es.gsz.len;
    for i in t0..rt + s.nr { es.gsz.push(es.gt[i].base); }
    // Keep the actual offsets (including alignment and gutters) only
    // while a multi-column ancestor can fragment this grid.
    var row_pos: i64 = -1;
    if !planned && es.col_deep > 0 && s.nr > 1 && !vertical_context(es, b) {
        row_pos = es.gsz.len;
        for i in rt..rt + s.nr {
            es.gsz.push(py + es.gt[i].pos);
            es.gsz.push(es.gt[i].base);
            es.gsz.push(0.0); // row break flags
        }
        // A short track can have overflowing lines. Keep their first
        // unbreakable group with the row even when the track is zero.
        for i in gm..ge {
            let item = es.gi[i];
            let box = es.boxes[item.box];
            let at = row_pos + 3 * item.r;
            // Do not grow a short, explicitly sized track for ink that
            // overflows it. The next row still starts at the track edge.
            var flags = es.gsz[at + 2] as! i64;
            if item.rs == 1 && box.h > 0.0 && column_monolith(es, item.box) &&
                abs_f(box.y + box.h - es.gsz[at] - es.gsz[at + 1]) < 0.01 { flags = flags | ROW_MONOLITH; }
            if column_edge_avoid(es, item.box, true) { flags = flags | ROW_AVOID_BEFORE; }
            es.gsz[at + 2] = flags as f64;
            if column_edge_avoid(es, item.box, false) {
                let last = at + 3 * (item.rs - 1) + 2;
                es.gsz[last] = ((es.gsz[last] as! i64) | ROW_AVOID_AFTER) as f64;
            }
            if !box.ifc || lb_ln_n(es, box) == 0 || s_kw(es, box.st, X_OVERFLOW_Y) != W_VISIBLE { continue; }
            let lines = lb_ln_n(es, box);
            let keep = if lines <= 3 { lines } else { 2 };
            let end = box.y + es.col_lines[lb_ln(es, box) + keep - 1].y1;
            es.gsz[at + 1] = max(es.gsz[at + 1], end - es.gsz[at]);
        }
    }
    if wants_gaps(es, b) && !s.fill_x && !s.fill_y { grid_gaps(es, b, s, ge, px, py, cw, max(ch, total)); }
    var shown = s.nc;
    if s.ec == 0 && ge == gm { shown = 0; }
    // The full grid area contributes to scrollable overflow, even if
    // the outermost track is empty or its item is smaller than the track.
    var track_w = 0.0;
    var track_h = 0.0;
    if !s.fill_x && s.nc > 0 {
        let last = es.gt[t0 + s.nc - 1];
        track_w = if shift_x { cw - es.gt[t0].pos } else { track_end(last) };
    }
    if !s.fill_y && s.nr > 0 {
        let last = es.gt[rt + s.nr - 1];
        track_h = if shift_y { room - es.gt[rt].pos } else { track_end(last) };
    }
    es.ginfo.push(GInfo { sub_x: s.sub.cs > 0, sub_y: s.sub.rs > 0, track_w: track_w, track_h: track_h, lane_breaks: planned, fill_x: s.fill_x, fill_y: s.fill_y, reverse_x: s.reverse_x, reverse_y: s.reverse_y, at: g0, rat: g0 + s.nc, row_pos: row_pos, nc: shown, nr: s.nr, oc: s.oc, orw: s.orw, ac: s.ac, ar: s.ar });
    bx_set_grid(es, b, es.ginfo.len - 1);
    grid_close(es, s);
    // Empty row lanes still expose their tracks and scrollable overflow.
    // Without an item they have no intrinsic block-size contribution.
    if s.fill_x && gm == ge && ch < 0.0 && !sr { return 0.0; }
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
// Prefer a sharing group in the edge row, even when the row only has
// a group aligned to the other baseline. Auto margins opt out.
fn grid_base_rank(es: const Es&, b: i64, g: GItem, last: bool) -> i64 {
    let c = g.box;
    let a = self_align(es, b, c, X_ALIGN_SELF, X_ALIGN_ITEMS);
    if a != W_BASELINE && a != W_LAST_BASELINE || margin_auto(es, c, X_MARGIN_TOP) || margin_auto(es, c, X_MARGIN_BOTTOM) { return 0; }
    if (a == W_LAST_BASELINE) == last { return 2; }
    // A spanning item joins the group only in the row at its aligned edge.
    return if g.rs == 1 { 1 } else { 0 };
}
struct LaneBaselines { first: f64 = GT_INF, last: f64 = -GT_INF, top: f64 = GT_INF, bottom: f64 = -GT_INF }
// A column contributes its first and last item with a baseline.
// Dense placement can fill an earlier slot and overflowing text can
// cross the next item's baseline. Order by the margin box's start
// in the fill direction, before reversing the stack.
fn lane_baselines(es: Es&, b: i64, s: GridS, ge: i64, py: f64, height: f64) {
    var lanes: LaneBaselines[>..] = [];
    for i in s.gm..ge {
        let g = es.gi[i];
        let q = es.boxes[g.box];
        let first = lb_b0(es, q);
        let last = lb_b1(es, q);
        if first < 0.0 && last < 0.0 { continue; }
        if lanes.len == 0 { lanes.resize(s.nc, LaneBaselines {}); }
        let start = if s.reverse_y { py + height - (q.y - py) - q.h - lb_mb(es, q) } else { q.y - lb_mt(es, q) };
        let y = start + lb_mt(es, q);
        for k in g.c..g.c + g.cs {
            if first >= 0.0 && start < lanes[k].first {
                lanes[k].first = start;
                lanes[k].top = y + first;
            }
            if last >= 0.0 && start >= lanes[k].last {
                lanes[k].last = start;
                lanes[k].bottom = y + last;
            }
        }
    }
    var top = GT_INF;
    var bottom = -GT_INF;
    for lane in lanes {
        top = min(top, lane.top);
        bottom = max(bottom, lane.bottom);
    }
    if top < GT_INF { bx_set_b0(es, b, top); }
    if bottom > -GT_INF { bx_set_b1(es, b, bottom); }
}
// The grid's own baselines: of the items in its first row and its last.
fn grid_baseline(es: Es&, b: i64, s: GridS) {
    for side in 2 {
        var best: i64 = -1;
        for i in s.gm..es.gi.len {
            let g = es.gi[i];
            if g.ghost != 0 { continue; }
            if best < 0 { best = i; continue; }
            let o = es.gi[best];
            var r = g.r;
            var q = o.r;
            if side == 1 { r = -(g.r + g.rs); q = -(o.r + o.rs); }
            if r > q { continue; }
            if r < q { best = i; continue; }
            let a = grid_base_rank(es, b, g, side == 1);
            let z = grid_base_rank(es, b, o, side == 1);
            if a > z { best = i; }
            else if a == z && (side == 0 && g.c < o.c || side == 1 && g.c > o.c) { best = i; }
        }
        if best < 0 { return; }
        let c = es.gi[best].box;
        let x = es.boxes[c];
        var l = lb_b0(es, x);
        if (side == 1) != (grid_base_rank(es, b, es.gi[best], side == 1) == 1) { l = lb_b1(es, x); }
        if l < 0.0 { l = x.h * grid_baseline_fraction(es, b, true); }
        if side == 0 { bx_set_b0(es, b, x.y + l); } else { bx_set_b1(es, b, x.y + l); }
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
                bx_set_sux(es, c, lb_bl(es, x) + lb_pl(es, x));
                bx_set_suy(es, c, lb_bt(es, x) + lb_pt(es, x));
            }
            if !es.boxes[c].anon {
                let st = es.boxes[c].st;
                let l, r = grid_abs_axis(es, st, s, true);
                let t, d = grid_abs_axis(es, st, s, false);
                if l > -0.5e9 || r > -0.5e9 || t > -0.5e9 || d > -0.5e9 {
                    // offsets into the padding box; a side left out is its edge
                    var a = GAbs { l: 0.0, r: 0.0, t: 0.0, d: 0.0, col: l > -0.5e9 || r > -0.5e9, row: t > -0.5e9 || d > -0.5e9, box: b };
                    if rtl {
                        if l > -0.5e9 { a.r = lb_pr(es, x) + l; }
                        if r > -0.5e9 { a.l = lb_pl(es, x) + cw - r; }
                    } else {
                        if l > -0.5e9 { a.l = lb_pl(es, x) + l; }
                        if r > -0.5e9 { a.r = lb_pr(es, x) + cw - r; }
                    }
                    if t > -0.5e9 { a.t = lb_pt(es, x) + t; }
                    a.d = -1.0e9;
                    if d > -0.5e9 { a.d = lb_pt(es, x) + d; }
                    es.gabs.push(a);
                    bx_set_garea(es, c, es.gabs.len - 1);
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
    if k0 == 1 && k1 == 1 { a = min(v0, v1); z = max(v0, v1); if a == z { z = a + 1; } }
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
        if i >= 0 && i <= all && all > 0 { if i < all { lo = es.gt[t0 + i].pos; } else { lo = track_end(es.gt[t0 + all - 1]); } }
    }
    if z != GRID_ANY {
        let i = z + off;
        if i == 0 && all == 0 { hi = 0.0; }
        if i >= 0 && i <= all && all > 0 { if i > 0 { hi = track_end(es.gt[t0 + i - 1]); } else { hi = es.gt[t0].pos; } }
    }
    return lo, hi;
}
// What getComputedStyle says of a grid's columns or rows: every track's size,
// with the names of the lines between them.
fn grid_resolved(es: Es&, b: i64, rows: bool) -> i64 {
    let g = es.ginfo[bx_grid(es, b)];
    // Stacking levels are internal placement information. Only the
    // track axis exposes a resolved track list on a Grid Lanes box.
    if (rows && g.fill_y) || (!rows && g.fill_x) { return A_EMPTY; }
    let st = es.boxes[b].st;
    let nm = es.gn.len;
    let t0 = es.gt.len;
    var n = g.nc;
    var off = g.oc;
    var at = g.at;
    var p = X_GRID_TEMPLATE_COLUMNS;
    var autos = g.ac;
    if rows { n = g.nr; off = g.orw; at = g.rat; p = X_GRID_TEMPLATE_ROWS; autos = g.ar; }
    let sub = if rows { g.sub_y } else { g.sub_x };
    // A lane stack has no tracks to inherit. Its child can still
    // create implicit tracks for layout, but cannot expose subgrid lines.
    if !sub && is_subgrid(es, b, rows) { return W_NONE; }
    es.gn_at = t0;
    es.gn_col = !rows;
    let t = if sub || !is_subgrid_kw(es, st, p) { track_prop(es, st, p, 0.0, autos) } else { 0 };
    es.gn_at = -1;
    es.gt.resize(t0);
    let _t = t;
    if n == 0 { es.gn.resize(nm); return W_NONE; }
    let u0 = es.units.len;
    // A subgrid exposes one list per inherited line, including empty
    // lists. It reports its own names, not borrowed names or track sizes.
    if sub { units_ascii(es, "subgrid"); }
    for i in n + 1 {
        var open = false;
        for j in nm..es.gn.len {
            if es.gn[j].line + off != i { continue; }
            if !open { if es.units.len > u0 { es.units.push(32); } es.units.push('['); } else { es.units.push(32); }
            open = true;
            units_add(es, es.gn[j].name);
        }
        if open { es.units.push(']'); }
        if sub {
            if !open { units_ascii(es, " []"); }
            continue;
        }
        if i == n { break; }
        if es.units.len > u0 { es.units.push(32); }
        units_num(es, es.gsz[at + i] / st_zoom(es, st));
        units_ascii(es, "px");
    }
    es.gn.resize(nm);
    return str_from_tail(es, u0);
}
