// The lines drawn in the gaps of grid, flex and multi-column containers:
// column-rule, row-rule and what goes with them.
import ks_layout;
import ks_paint;
import ks_border;
import ks_css;

const RULE_WIDTH: i64 = 0;
const RULE_STYLE: i64 = 1;
const RULE_COLOR: i64 = 2;
const BREAK_NONE: i64 = 0;
const BREAK_NORMAL: i64 = 1;
const BREAK_CROSSING: i64 = 2;
const SHOW_ALL: i64 = 0;
const SHOW_AROUND: i64 = 1;
const SHOW_BETWEEN: i64 = 2;
// What a grid's cell holds.
const CELL_USED: u8 = 1;   // an item
const CELL_RIGHT: u8 = 2;  // one that goes on into the next column
const CELL_DOWN: u8 = 4;   // or into the next row

// ------------------------------------------------------------------ layout
// Might the page want lines drawn between the items of a box?
fn wants_gaps(es: const Es&, b: i64) -> bool {
    let st = es.boxes[b].st;
    return es.has_gap_rules && !es.boxes[b].anon && st >= 0 && es.styles[st].has_own_kept;
}
fn gap_box(es: Es&, b: i64, kind: i64, px: f64, py: f64, w: f64) -> GapBox {
    let turn: i64 = if es.axis_box < 0 { 0 } else if !es.axis_lr { -1 } else if es.axis_sideways { 2 } else { 1 };
    return GapBox { kind: kind, x: px, y: py, w: w, h: 0.0, turn: turn, rtl: is_rtl(es, b), at: es.gap_edges.len, cells: es.gap_cells.len };
}
fn keep_gaps(es: Es&, b: i64, g: GapBox) {
    es.gap_boxes.push(g);
    let at = bx_ext_at(es, b);
    es.b_ext[at].gaps = (es.gap_boxes.len - 1) as i32;
}
// Keep where the tracks of a grid are, leaving out the collapsed ones, and
// which of its cells the items in es.gi from s.gm up to ge are in.
fn grid_gaps(es: Es&, b: i64, s: const GridS&, ge: i64, px: f64, py: f64, cw: f64, ch: f64) {
    var g = gap_box(es, b, GAP_GRID, px, py, cw);
    g.h = ch;
    var place: i64[>..] = []; // how many tracks are left before each line
    for axis in 2 {
        let t = if axis == 0 { s.t0 } else { s.t0 + s.nc };
        let n = if axis == 0 { s.nc } else { s.nr };
        var kept: i64 = 0;
        for i in n {
            place.push(kept);
            let k = es.gt[t + i];
            if k.gone { continue; }
            kept += 1;
            es.gap_edges.push(k.pos);
            es.gap_edges.push(track_end(k));
        }
        place.push(kept);
        if axis == 0 { g.nc = kept; } else { g.nr = kept; }
    }
    if g.nc == 0 || g.nr == 0 { return; }
    es.gap_cells.resize(g.cells + g.nc * g.nr, 0);
    for i in s.gm..ge {
        let k = es.gi[i];
        let c0 = place[k.c]; let c1 = place[min(s.nc, k.c + k.cs)];
        let r0_ = place[s.nc + 1 + k.r]; let r1 = place[s.nc + 1 + min(s.nr, k.r + k.rs)];
        for r in r0_..r1 {
            for c in c0..c1 {
                let at = g.cells + r * g.nc + c;
                es.gap_cells[at] = es.gap_cells[at] | CELL_USED | (if c + 1 < c1 { CELL_RIGHT } else { 0 }) | (if r + 1 < r1 { CELL_DOWN } else { 0 });
            }
        }
    }
    keep_gaps(es, b, g);
}
// Keep where the lines of a flex container are, in es.gap_lines from `lanes`,
// and the items on each, in es.fx from mark up to end.
fn flex_gaps(es: Es&, b: i64, mark: i64, end: i64, row: bool, lanes: i64, cw: f64, ch: f64) {
    let px = inline_origin(es, b);
    let py = bx_bt(es, b) + bx_pt(es, b);
    var g = gap_box(es, b, if row { GAP_ROW } else { GAP_COLUMN }, px, py, cw);
    g.h = ch;
    g.nr = (es.gap_lines.len - lanes) / 2;
    var at = mark;
    for l in g.nr {
        let flip = !row && g.rtl;
        let a0 = es.gap_lines[lanes + l * 2]; let a1 = es.gap_lines[lanes + l * 2 + 1];
        es.gap_edges.push(if flip { cw - a1 } else { a0 });
        es.gap_edges.push(if flip { cw - a0 } else { a1 });
        let count_at = es.gap_edges.len;
        es.gap_edges.push(0.0);
        var n: i64 = 0;
        while at < end && es.fx[at].line == l {
            let x = es.boxes[es.fx[at].box];
            var i0 = if row { x.x - px - lb_ml(es, x) } else { x.y - py - lb_mt(es, x) };
            var i1 = if row { x.x + x.w - px + lb_mr(es, x) } else { x.y + x.h - py + lb_mb(es, x) };
            if row && g.rtl { let t = cw - i1; i1 = cw - i0; i0 = t; }
            es.gap_edges.push(i0);
            es.gap_edges.push(i1);
            n += 1;
            at += 1;
        }
        es.gap_edges[count_at] = n as f64;
    }
    keep_gaps(es, b, g);
}

// ------------------------------------------------------------------- style
// A list of values for the gaps of a container: `head` of them, then `auto`
// that repeat for as long as there are gaps, then `tail`.
struct GapList { at: i64, head: i64, auto: i64, tail: i64 }
fn gap_pick(l: const GapList&, vals: const f64[:], i: i64, n: i64) -> f64 {
    if l.auto == 0 { return vals[l.at + i % l.head]; }
    if i < l.head { return vals[l.at + i]; }
    if i >= n - l.tail { return vals[l.at + l.head + l.auto + i - (n - l.tail)]; }
    return vals[l.at + l.head + (i - l.head) % l.auto];
}
fn gap_kept(es: Es&, st: i64, names: const i64[:]) -> i64 {
    let v, _o = style_kept(es, es.cvars[..], es.styles[..], st, names, false, false);
    return if v >= 0 && es.cvars[v].val < 0 { -1 } else { v };
}
// One value of a list, from the tokens lo up to hi.
fn gap_value(es: Es&, st: i64, kind: i64, lo: i64, hi: i64) -> f64 {
    let zoom = st_zoom(es, st);
    var r = if kind == RULE_WIDTH { 3.0 * zoom } else if kind == RULE_STYLE { W_NONE as f64 } else { s_color_own(es, st) as f64 };
    for i in lo..hi {
        let t = es.vt[i];
        let length = t.t == VT_DIM || t.t == VT_NUM || t.t == VT_FUNC && css_is_math(es, t.s);
        let thin = t.t == VT_IDENT && (t.s == W_THIN || t.s == W_THICK || str_eq_ascii(es, t.s, "medium"));
        let line = t.t == VT_IDENT && gap_style(es, t.s) >= 0;
        if length { if kind == RULE_WIDTH { r = max(0.0, css_calc_tok(es, t, fs_for(es, st), 0.0)); } }
        else if thin { if kind == RULE_WIDTH { r = (if t.s == W_THIN { 1.0 } else if t.s == W_THICK { 5.0 } else { 3.0 }) * zoom; } }
        else if line { if kind == RULE_STYLE { r = gap_style(es, t.s) as f64; } }
        else if kind == RULE_COLOR {
            let cv = css_value(es, t, 'c');
            if cv.k == CV_COLOR { r = cv_rgba(cv) as f64; } else if cv.k == CV_STR { let cur = s_color_own(es, st); r = col_text(es, cv.s, cur, st) as f64; }
        }
    }
    return r;
}
// The style a line is drawn in, or -1 if w isn't one. There is nothing
// on either side of it to sink into.
fn gap_style(es: Es&, w: i64) -> i64 {
    if w == W_NONE || w == W_HIDDEN || w == W_SOLID || w == W_DASHED || w == W_DOTTED || w == W_DOUBLE { return w; }
    if w == W_INSET || str_eq_ascii(es, w, "ridge") { return atom(es, "ridge"); }
    if w == W_OUTSET || str_eq_ascii(es, w, "groove") { return atom(es, "groove"); }
    return -1;
}
fn gap_comma(t: VTok) -> bool { return t.t == VT_CHAR && t.s == ','; }
// Add the values between the commas of the tokens lo up to hi.
fn gap_values(es: Es&, st: i64, kind: i64, lo: i64, hi: i64, vals: f64[>..]&) {
    var from = lo;
    for i in lo..hi + 1 {
        if i < hi && !gap_comma(es.vt[i]) { continue; }
        if i > from { let v = gap_value(es, st, kind, from, i); vals.push(v); }
        from = i + 1;
    }
}
// The properties that say something of the lines in columns' gaps, or rows'.
fn gap_names(es: Es&, cols: bool, both: const u8[:], column: const u8[:], row: const u8[:], old: const u8[:]) -> i64[6] {
    if !cols { return [atom(es, "rule"), atom(es, both), atom(es, "row-rule"), atom(es, row), -1, -1]; }
    return [atom(es, "rule"), atom(es, both), atom(es, "column-rule"), atom(es, column), atom(es, "-webkit-column-rule"), atom(es, old)];
}
fn gap_list(es: Es&, st: i64, cols: bool, kind: i64, vals: f64[>..]&) -> GapList {
    let names = if kind == RULE_WIDTH { gap_names(es, cols, "rule-width", "column-rule-width", "row-rule-width", "-webkit-column-rule-width") }
        else if kind == RULE_STYLE { gap_names(es, cols, "rule-style", "column-rule-style", "row-rule-style", "-webkit-column-rule-style") }
        else { gap_names(es, cols, "rule-color", "column-rule-color", "row-rule-color", "-webkit-column-rule-color") };
    var l = GapList { at: vals.len, head: 0, auto: 0, tail: 0 };
    let v = gap_kept(es, st, names[..]);
    let mark = es.vt.len;
    if v >= 0 {
        let s = es.strs[es.cvars[v].val];
        css_tokens(es, s.start, s.start + s.len);
    }
    let end = es.vt.len;
    var from = mark;
    for i in mark..end + 1 {
        if i < end && !gap_comma(es.vt[i]) { continue; }
        if i == from { from = i + 1; continue; }
        let before = vals.len;
        var auto = false;
        let t = es.vt[from];
        if i == from + 1 && t.t == VT_FUNC && str_eq_ascii(es, t.s, "repeat") {
            css_tokens(es, t.lo, t.hi);
            if es.vt.len > end + 2 {
                let count = es.vt[end];
                auto = count.t == VT_IDENT;
                gap_values(es, st, kind, end + 2, es.vt.len, vals);
                let one = vals.len - before;
                let times = if auto { 1 } else { min(10000, max(1, css_calc_tok(es, count, 0.0, 0.0) as! i64)) };
                for k in one * (times - 1) { let x = vals[before + k]; vals.push(x); }
            }
            es.vt.resize(end);
        }
        else { let x = gap_value(es, st, kind, from, i); vals.push(x); }
        let added = vals.len - before;
        if auto { l.auto = added; } else if l.auto > 0 { l.tail += added; } else { l.head += added; }
        from = i + 1;
    }
    if vals.len == l.at { let x = gap_value(es, st, kind, 0, 0); vals.push(x); l.head = 1; }
    es.vt.resize(mark);
    return l;
}
// Those that say how far in from one of its ends a line stops.
fn inset_names(es: Es&, cols: bool, junction: bool, end: bool) -> i64[7] {
    if cols && !junction && !end { return [atom(es, "rule-inset"), atom(es, "rule-inset-cap"), atom(es, "rule-inset-start"),
        atom(es, "column-rule-inset"), atom(es, "column-rule-inset-cap"), atom(es, "column-rule-inset-start"), atom(es, "column-rule-inset-cap-start")]; }
    if cols && !junction && end { return [atom(es, "rule-inset"), atom(es, "rule-inset-cap"), atom(es, "rule-inset-end"),
        atom(es, "column-rule-inset"), atom(es, "column-rule-inset-cap"), atom(es, "column-rule-inset-end"), atom(es, "column-rule-inset-cap-end")]; }
    if cols && junction && !end { return [atom(es, "rule-inset"), atom(es, "rule-inset-junction"), atom(es, "rule-inset-start"),
        atom(es, "column-rule-inset"), atom(es, "column-rule-inset-junction"), atom(es, "column-rule-inset-start"), atom(es, "column-rule-inset-junction-start")]; }
    if cols && junction && end { return [atom(es, "rule-inset"), atom(es, "rule-inset-junction"), atom(es, "rule-inset-end"),
        atom(es, "column-rule-inset"), atom(es, "column-rule-inset-junction"), atom(es, "column-rule-inset-end"), atom(es, "column-rule-inset-junction-end")]; }
    if !junction && !end { return [atom(es, "rule-inset"), atom(es, "rule-inset-cap"), atom(es, "rule-inset-start"),
        atom(es, "row-rule-inset"), atom(es, "row-rule-inset-cap"), atom(es, "row-rule-inset-start"), atom(es, "row-rule-inset-cap-start")]; }
    if !junction && end { return [atom(es, "rule-inset"), atom(es, "rule-inset-cap"), atom(es, "rule-inset-end"),
        atom(es, "row-rule-inset"), atom(es, "row-rule-inset-cap"), atom(es, "row-rule-inset-end"), atom(es, "row-rule-inset-cap-end")]; }
    if junction && !end { return [atom(es, "rule-inset"), atom(es, "rule-inset-junction"), atom(es, "rule-inset-start"),
        atom(es, "row-rule-inset"), atom(es, "row-rule-inset-junction"), atom(es, "row-rule-inset-start"), atom(es, "row-rule-inset-junction-start")]; }
    return [atom(es, "rule-inset"), atom(es, "rule-inset-junction"), atom(es, "rule-inset-end"),
        atom(es, "row-rule-inset"), atom(es, "row-rule-inset-junction"), atom(es, "row-rule-inset-end"), atom(es, "row-rule-inset-junction-end")];
}
// How far in that is, or whether the line joins up with the ones that cross
// it there.
struct GapInset { join: bool = false, tok: VTok = VTok { t: 0 } }
fn gap_inset(es: Es&, st: i64, cols: bool, junction: bool, end: bool) -> GapInset {
    let v = gap_kept(es, st, inset_names(es, cols, junction, end)[..]);
    if v < 0 { return GapInset {}; }
    let mark = es.vt.len;
    let s = es.strs[es.cvars[v].val];
    css_tokens(es, s.start, s.start + s.len);
    var lo = mark;
    var hi = es.vt.len;
    for i in mark..es.vt.len {
        if es.vt[i].t == VT_CHAR && es.vt[i].s == '/' { if junction { lo = i + 1; } else { hi = i; } break; }
    }
    var r = GapInset {};
    if lo < hi {
        let t = es.vt[if end { hi - 1 } else { lo }];
        r.join = t.t == VT_IDENT && str_eq_ascii(es, t.s, "overlap-join");
        if t.t != VT_IDENT { r.tok = t; }
    }
    es.vt.resize(mark);
    return r;
}
// The word a kept property has, among the ones asked for: which it is.
fn gap_word(es: Es&, st: i64, name: const u8[:], own: const u8[:], a: const u8[:], b: const u8[:]) -> i64 {
    let v = gap_kept(es, st, [atom(es, name), atom(es, own)]);
    if v < 0 { return 0; }
    let w = es.cvars[v].val;
    return if css_str_holds_ci(es, w, a) { 1 } else if css_str_holds_ci(es, w, b) { 2 } else { 0 };
}
struct GapRules {
    cols: bool, on: bool = false,
    width: GapList, style: GapList, color: GapList,
    stop: i64 = BREAK_NORMAL, show: i64 = SHOW_ALL,
    insets: GapInset[4] = [GapInset {}, GapInset {}, GapInset {}, GapInset {}], // at caps and junctions, their starts and ends
}
fn gap_rules(es: Es&, st: i64, cols: bool, vals: f64[>..]&) -> GapRules {
    let w = gap_list(es, st, cols, RULE_WIDTH, vals);
    let s = gap_list(es, st, cols, RULE_STYLE, vals);
    let c = gap_list(es, st, cols, RULE_COLOR, vals);
    var r = GapRules { cols: cols, width: w, style: s, color: c };
    for i in s.at..s.at + s.head + s.auto + s.tail { let k = vals[i] as! i64; if k != W_NONE && k != W_HIDDEN { r.on = true; } }
    let stop = gap_word(es, st, "rule-break", if cols { "column-rule-break" } else { "row-rule-break" }, "none", "intersection");
    r.stop = if stop == 1 { BREAK_NONE } else if stop == 2 { BREAK_CROSSING } else { BREAK_NORMAL };
    let show = gap_word(es, st, "rule-visibility-items", if cols { "column-rule-visibility-items" } else { "row-rule-visibility-items" }, "around", "between");
    r.show = if show == 1 { SHOW_AROUND } else if show == 2 { SHOW_BETWEEN } else { SHOW_ALL };
    for i in 4 { r.insets[i] = gap_inset(es, st, cols, i >= 2, i % 2 == 1); }
    return r;
}
// How wide the line in gap i of n is, 0 if there is none.
fn gap_width(r: const GapRules&, vals: const f64[:], i: i64, n: i64, scale: f64) -> f64 {
    let k = gap_pick(r.style, vals, i, n) as! i64;
    let w = gap_pick(r.width, vals, i, n);
    if k == W_NONE || k == W_HIDDEN || w <= 0.0 { return 0.0; }
    return max(1.0, floor(w * scale)) / scale;
}

// ------------------------------------------------------------------- paint
// A gap to draw a line in: where it is across, and its stretches between the
// gaps that cross it.
struct GapLine { cols: bool, a0: f64, a1: f64, index: i64, count: i64, at: i64, n: i64 }
struct GapPart {
    b0: f64, b1: f64,
    shown: bool,
    through: bool = false, // items on both sides hide the gap that crosses at its end
    joined: bool = false,  // a line meets this one at its end
    rule: f64 = 0.0,       // how wide that line is
}
fn gap_shown(r: const GapRules&, solid: bool, one: bool, other: bool) -> bool {
    if solid { return r.stop == BREAK_NONE; }
    return r.show == SHOW_ALL || r.show == SHOW_AROUND && (one || other) || one && other;
}
fn grid_cell(es: const Es&, g: const GapBox&, c: i64, r: i64) -> i64 { return es.gap_cells[g.cells + r * g.nc + c] as i64; }
// Whether the line after column c shows beside row r, or the one after row r under column c.
fn grid_shown(es: const Es&, g: const GapBox&, r: const GapRules&, c: i64, row: i64) -> bool {
    let k = grid_cell(es, g, c, row);
    let k2 = if r.cols { grid_cell(es, g, c + 1, row) } else { grid_cell(es, g, c, row + 1) };
    return gap_shown(r, k & ((if r.cols { CELL_RIGHT } else { CELL_DOWN }) as i64) != 0, k & 1 != 0, k2 & 1 != 0);
}
fn grid_lines(es: const Es&, g: const GapBox&, r: const GapRules&, o: const GapRules&, vals: const f64[:], lines: GapLine[>..]&, parts: GapPart[>..]&) {
    let n = if r.cols { g.nc } else { g.nr };
    let m = if r.cols { g.nr } else { g.nc };
    let at = g.at + (if r.cols { 0 } else { g.nc * 2 });
    let cross = g.at + (if r.cols { g.nc * 2 } else { 0 });
    let hide = (if r.cols { CELL_DOWN } else { CELL_RIGHT }) as i64;
    for i in n - 1 {
        lines.push(GapLine { cols: r.cols, a0: es.gap_edges[at + i * 2 + 1], a1: es.gap_edges[at + i * 2 + 2], index: i, count: n - 1, at: parts.len, n: m });
        for j in m {
            let c = if r.cols { i } else { j };
            let w = if r.cols { j } else { i };
            var p = GapPart { b0: es.gap_edges[cross + j * 2], b1: es.gap_edges[cross + j * 2 + 1], shown: grid_shown(es, g, r, c, w) };
            if j + 1 < m {
                let c2 = if r.cols { c + 1 } else { c };
                let w2 = if r.cols { w } else { w + 1 };
                p.through = grid_cell(es, g, c, w) & hide != 0 && grid_cell(es, g, c2, w2) & hide != 0;
                p.joined = grid_shown(es, g, o, c, w) || grid_shown(es, g, o, c2, w2);
                p.rule = gap_width(o, vals, j, m - 1, es.p_s);
            }
            parts.push(p);
        }
    }
}
// The gaps between the items of each line of a flex container (main), or
// the ones between its lines.
fn flex_lines(es: const Es&, g: const GapBox&, r: const GapRules&, o: const GapRules&, vals: const f64[:], lines: GapLine[>..]&, parts: GapPart[>..]&) {
    let main = r.cols == (g.kind == GAP_ROW);
    let size = if g.kind == GAP_ROW { g.w } else { g.h };
    var starts: i64[>..] = [];
    var total: i64 = 0;
    var at = g.at;
    for l in g.nr {
        starts.push(at);
        let n = es.gap_edges[at + 2] as! i64;
        total += max(0, n - 1);
        at += 3 + n * 2;
    }
    if main {
        var index: i64 = 0;
        for l in g.nr {
            let s = starts[l];
            let n = es.gap_edges[s + 2] as! i64;
            // the lines before and after this one, as they appear
            var up: i64 = -1;
            var down: i64 = -1;
            for k in max(0, l - 1)..min(g.nr, l + 2) {
                if k == l { continue; }
                if es.gap_edges[starts[k]] < es.gap_edges[s] { up = k; } else { down = k; }
            }
            for i in n - 1 {
                let e = s + 3 + i * 2;
                let back = es.gap_edges[e + 2] < es.gap_edges[e];
                let from = parts.len;
                if up >= 0 {
                    let edge = min(es.gap_edges[s], es.gap_edges[starts[up] + 1]);
                    parts.push(GapPart { b0: edge, b1: edge, shown: false, joined: true, rule: gap_width(o, vals, min(l, up), g.nr - 1, es.p_s) });
                }
                parts.push(GapPart { b0: es.gap_edges[s], b1: es.gap_edges[s + 1], shown: true, joined: down >= 0, rule: if down >= 0 { gap_width(o, vals, min(l, down), g.nr - 1, es.p_s) } else { 0.0 } });
                if down >= 0 {
                    let edge = max(es.gap_edges[s + 1], es.gap_edges[starts[down]]);
                    parts.push(GapPart { b0: edge, b1: edge, shown: false });
                }
                lines.push(GapLine { cols: r.cols, a0: if back { es.gap_edges[e + 3] } else { es.gap_edges[e + 1] }, a1: if back { es.gap_edges[e] } else { es.gap_edges[e + 2] },
                    index: index, count: total, at: from, n: parts.len - from });
                index += 1;
            }
        }
        return;
    }
    for l in g.nr - 1 {
        let back = es.gap_edges[starts[l + 1]] < es.gap_edges[starts[l]];
        let one = if back { l + 1 } else { l };
        let two = if back { l } else { l + 1 };
        // where the gaps on either side meet this one, from its start
        var cuts: f64[>..] = [];
        for k in [one, two] {
            let e = starts[k] + 3;
            for i in (es.gap_edges[e - 1] as! i64) - 1 {
                let turn = es.gap_edges[e + i * 2 + 2] < es.gap_edges[e + i * 2];
                let a = if turn { es.gap_edges[e + i * 2 + 3] } else { es.gap_edges[e + i * 2 + 1] };
                let b = if turn { es.gap_edges[e + i * 2] } else { es.gap_edges[e + i * 2 + 2] };
                var j = cuts.len;
                cuts.push(a); cuts.push(b);
                while j > 0 && cuts[j - 2] > a { cuts[j] = cuts[j - 2]; cuts[j + 1] = cuts[j - 1]; j -= 2; }
                cuts[j] = a; cuts[j + 1] = b;
            }
        }
        let rule = gap_width(o, vals, 0, max(1, total), es.p_s);
        let from = parts.len;
        var b0 = 0.0;
        var i: i64 = 0;
        while i < cuts.len {
            let a = cuts[i];
            var b = cuts[i + 1];
            i += 2;
            while i < cuts.len && cuts[i] <= b { b = max(b, cuts[i + 1]); i += 2; }
            parts.push(GapPart { b0: b0, b1: a, shown: true, joined: true, rule: rule });
            b0 = b;
        }
        parts.push(GapPart { b0: b0, b1: max(b0, size), shown: true });
        lines.push(GapLine { cols: r.cols, a0: es.gap_edges[starts[one] + 1], a1: es.gap_edges[starts[two]], index: l, count: g.nr - 1, at: from, n: parts.len - from });
    }
}
fn gap_offset(es: Es&, r: const GapRules&, st: i64, joined: bool, end: bool, size: f64, rule: f64) -> f64 {
    let k = r.insets[(if joined { 2 } else { 0 }) + (if end { 1 } else { 0 })];
    if k.join { return if joined { 0.0 - (size + rule) / 2.0 } else { 0.0 }; }
    if k.tok.t == 0 { return 0.0; }
    return css_calc_tok(es, k.tok, fs_for(es, st), size);
}
// Draw the line in one gap, stopping where its style says to.
fn draw_gap(es: Es&, g: const GapBox&, st: i64, r: const GapRules&, vals: const f64[:], line: GapLine, parts: const GapPart[:], ax: f64, ay: f64, bw: f64, bh: f64) {
    let width = gap_width(r, vals, line.index, line.count, es.p_s);
    if width <= 0.0 { return; }
    let style = gap_pick(r.style, vals, line.index, line.count) as! i64;
    let color = gap_pick(r.color, vals, line.index, line.count) as! i64;
    let a = (line.a0 + line.a1) / 2.0 - width / 2.0;
    var i = line.at;
    let end = line.at + line.n;
    while i < end {
        if !parts[i].shown { i += 1; continue; }
        var j = i;
        while j + 1 < end && parts[j + 1].shown && (r.stop != BREAK_CROSSING || parts[j].through) { j += 1; }
        var b0 = parts[i].b0;
        var b1 = parts[j].b1;
        if i > line.at {
            let p = parts[i - 1];
            b0 += gap_offset(es, r, st, p.joined || p.shown, false, parts[i].b0 - p.b1, p.rule);
        } else { b0 += gap_offset(es, r, st, false, false, 0.0, 0.0); }
        if j + 1 < end { b1 -= gap_offset(es, r, st, parts[j].joined || parts[j + 1].shown, true, parts[j + 1].b0 - parts[j].b1, parts[j].rule); }
        else { b1 -= gap_offset(es, r, st, false, true, 0.0, 0.0); }
        i = j + 1;
        if b1 <= b0 { continue; }
        draw_gap_line(es, g, line.cols, a, width, b0, b1, style, color, ax, ay, bw, bh);
    }
}
// Draw a line given in the container's own directions.
fn draw_gap_line(es: Es&, g: const GapBox&, cols: bool, a: f64, width: f64, b0: f64, b1: f64, style: i64, color: i64, ax: f64, ay: f64, bw: f64, bh: f64) {
    var x0 = if cols { a } else { b0 };
    var x1 = if cols { a + width } else { b1 };
    let y0 = g.y + (if cols { b0 } else { a });
    let y1 = g.y + (if cols { b1 } else { a + width });
    if g.rtl { let t = g.w - x1; x1 = g.w - x0; x0 = t; }
    x0 += g.x; x1 += g.x;
    var r = Rect { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    if g.turn != 0 { r = Rect { x: if g.turn < 0 { bw - y1 } else { y0 }, y: if g.turn == 2 { bh - x1 } else { x0 }, w: y1 - y0, h: x1 - x0 }; }
    let horiz = cols == (g.turn != 0);
    let t = r0(width * es.p_s);
    let dx = r0(dev_x(es, ax + r.x));
    let dy = r0(dev_y(es, ay + r.y));
    if horiz { draw_side(es, dx, dy, r0(dev_x(es, ax + r.x + r.w)), dy + t, style, color, 1.0, true); }
    else { draw_side(es, dx, dy, dx + t, r0(dev_y(es, ay + r.y + r.h)), style, color, 1.0, false); }
}
// The lines between the items of a grid or flex container.
fn draw_gaps(es: Es&, b: i64, at: i64) {
    let q = es.boxes[b];
    let g = es.gap_boxes[at];
    var vals: f64[>..] = [];
    let cols = gap_rules(es, q.st, true, vals);
    let rows = gap_rules(es, q.st, false, vals);
    if !cols.on && !rows.on { return; }
    let scrolling = q.node >= 0 && !q.anon && clips_content(es, b);
    let ax = q.ax - (if scrolling { nd_sx(es, q.node) } else { 0.0 });
    let ay = q.ay - (if scrolling { nd_sy(es, q.node) } else { 0.0 });
    let over = gap_word(es, q.st, "rule-overlap", "rule-overlap", "column-over-row", "row-over-column") == 1;
    if q.iclip != q.clip { set_clip(es, q.iclip); }
    for k in 2 {
        let first = (k == 0) != over;
        let r = if first { cols } else { rows };
        let o = if first { rows } else { cols };
        if !r.on { continue; }
        var lines: GapLine[>..] = [];
        var parts: GapPart[>..] = [];
        if g.kind == GAP_GRID { grid_lines(es, g, r, o, vals[..], lines, parts); }
        else { flex_lines(es, g, r, o, vals[..], lines, parts); }
        for l in lines { draw_gap(es, g, q.st, r, vals[..], l, parts[..], ax, ay, q.w, q.h); }
    }
    if q.iclip != q.clip { set_clip(es, q.clip); }
}
