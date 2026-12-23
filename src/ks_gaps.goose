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
const SHOW_NORMAL: i64 = 3;
const MANY_LINES: i64 = 20000;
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
fn flex_gaps(es: Es&, b: i64, mark: i64, end: i64, row: bool, back: bool, up: bool, lanes: i64, cw: f64, ch: f64) {
    let px = inline_origin(es, b);
    let py = bx_bt(es, b) + bx_pt(es, b);
    var g = gap_box(es, b, if row { GAP_ROW } else { GAP_COLUMN }, px, py, cw);
    g.h = ch;
    g.back = back;
    g.up = up;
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
    let from = max(l.head, n - l.tail);
    if i >= from { return vals[l.at + l.head + l.auto + i - from]; }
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
// Which of the two words a kept property has: 3 for some other, 0 if it wasn't given.
fn gap_word(es: Es&, st: i64, name: const u8[:], own: const u8[:], a: const u8[:], b: const u8[:]) -> i64 {
    let v = gap_kept(es, st, [atom(es, name), atom(es, own)]);
    if v < 0 { return 0; }
    let w = es.cvars[v].val;
    return if css_str_holds_ci(es, w, a) { 1 } else if css_str_holds_ci(es, w, b) { 2 } else { 3 };
}
struct GapRules {
    cols: bool, on: bool = false,
    width: GapList, style: GapList, color: GapList,
    stop: i64 = BREAK_NORMAL, show: i64 = SHOW_NORMAL,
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
    let own = if cols { "column-rule-visibility-items" } else { "row-rule-visibility-items" };
    let show = gap_word(es, st, "rule-visibility-items", own, "around", "between");
    r.show = [SHOW_NORMAL, SHOW_AROUND, SHOW_BETWEEN, SHOW_ALL][show];
    // Both words come out as 3 above.
    if show == 3 && gap_word(es, st, "rule-visibility-items", own, "normal", "all") == 1 { r.show = SHOW_NORMAL; }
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
    wall: bool = false,    // it ends at something that spans the gap
    rule: f64 = 0.0,       // how wide that line is
}
fn gap_shown(r: const GapRules&, solid: bool, one: bool, other: bool) -> bool {
    if solid { return r.stop == BREAK_NONE; }
    return r.show == SHOW_ALL || r.show == SHOW_NORMAL || r.show == SHOW_AROUND && (one || other) || one && other;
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
    var firsts: i64[>..] = []; // how many gaps the lines before have
    var total: i64 = 0;
    var at = g.at;
    for l in g.nr {
        starts.push(at);
        firsts.push(total);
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
                if (k < l) != g.up { up = k; } else { down = k; }
            }
            for i in n - 1 {
                let e = s + 3 + i * 2;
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
                lines.push(GapLine { cols: r.cols, a0: if g.back { es.gap_edges[e + 3] } else { es.gap_edges[e + 1] }, a1: if g.back { es.gap_edges[e] } else { es.gap_edges[e + 2] },
                    index: index, count: total, at: from, n: parts.len - from });
                index += 1;
            }
        }
        return;
    }
    for l in g.nr - 1 {
        let one = if g.up { l + 1 } else { l };
        let two = if g.up { l } else { l + 1 };
        // where the gaps on either side meet this one, from its start, and how
        // wide their own lines are
        var cuts: f64[>..] = [];
        for k in [one, two] {
            let e = starts[k] + 3;
            for i in (es.gap_edges[e - 1] as! i64) - 1 {
                let a = if g.back { es.gap_edges[e + i * 2 + 3] } else { es.gap_edges[e + i * 2 + 1] };
                let b = if g.back { es.gap_edges[e + i * 2] } else { es.gap_edges[e + i * 2 + 2] };
                var j = cuts.len;
                cuts.push(a); cuts.push(b); cuts.push(0.0);
                while j > 0 && cuts[j - 3] > a { for n in 3 { cuts[j + n] = cuts[j + n - 3]; } j -= 3; }
                cuts[j] = a; cuts[j + 1] = b;
                cuts[j + 2] = gap_width(o, vals, firsts[k] + i, total, es.p_s);
            }
        }
        // Pieces that reach for each other across a gap on one side make one line.
        let whole = r.insets[2].join && r.insets[3].join;
        let from = parts.len;
        var b0 = 0.0;
        var i: i64 = 0;
        while i < cuts.len {
            let a = cuts[i];
            var b = cuts[i + 1];
            var rule = cuts[i + 2];
            i += 3;
            while i < cuts.len && cuts[i] <= b { b = max(b, cuts[i + 1]); rule = max(rule, cuts[i + 2]); i += 3; }
            parts.push(GapPart { b0: b0, b1: a, shown: true, through: whole, joined: true, rule: rule });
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
            b0 += gap_offset(es, r, st, !p.wall && (p.joined || p.shown), false, if p.wall { 0.0 } else { parts[i].b0 - p.b1 }, p.rule);
        } else { b0 += gap_offset(es, r, st, false, false, 0.0, 0.0); }
        if j + 1 < end { b1 -= gap_offset(es, r, st, !parts[j].wall && (parts[j].joined || parts[j + 1].shown), true, if parts[j].wall { 0.0 } else { parts[j + 1].b0 - parts[j].b1 }, parts[j].rule); }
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
// The lines between the rows and columns of a multi-column container, where
// each row has the same columns, `total` of them.
fn column_lines(rows: const ColRun[:], total: i64, r: const GapRules&, o: const GapRules&, vals: const f64[:], scale: f64, lines: GapLine[>..]&, parts: GapPart[>..]&) {
    let pitch = abs_f(rows[0].pitch);
    let w = rows[0].w;
    var gaps: i64 = 0;
    var many: i64 = 0;
    for x in rows { many = max(many, x.n); if x.gap >= 0.0 { gaps += 1; } }
    // A page may ask for any number of columns. Past some there are no lines
    // next to those that hold nothing.
    many = min(total, max(many, MANY_LINES / rows.len));
    if r.cols {
        for k in 1..many {
            var row: i64 = 0;
            lines.push(GapLine { cols: true, a0: ((k - 1) as f64) * pitch + w, a1: (k as f64) * pitch, index: k - 1, count: total - 1, at: parts.len, n: rows.len });
            for i in rows.len {
                let x = rows[i];
                var p = GapPart { b0: x.y, b1: x.y + x.h, shown: x.h > 0.0 && gap_shown(r, false, k <= x.n, k < x.n) };
                // A line that nothing stops goes on behind what spans the columns.
                if i > 0 && x.gap < 0.0 && r.stop == BREAK_NONE { p.b0 = rows[i - 1].y + rows[i - 1].h; }
                if i + 1 < rows.len {
                    let next = rows[i + 1];
                    p.wall = next.gap < 0.0 || next.y - next.gap > p.b1 + 0.01;
                    if !p.wall {
                        p.joined = gap_shown(o, false, k <= x.n, k <= next.n) || gap_shown(o, false, k < x.n, k < next.n);
                        p.rule = gap_width(o, vals, row, gaps, scale);
                    }
                    if next.gap >= 0.0 { row += 1; }
                }
                parts.push(p);
            }
        }
        return;
    }
    var row: i64 = 0;
    for i in rows.len {
        let x = rows[i];
        if x.gap < 0.0 || i == 0 { continue; }
        lines.push(GapLine { cols: false, a0: x.y - x.gap, a1: x.y, index: row, count: gaps, at: parts.len, n: many });
        row += 1;
        let up = rows[i - 1].n;
        for k in many {
            var p = GapPart { b0: (k as f64) * pitch, b1: (k as f64) * pitch + w, shown: gap_shown(r, false, k < up, k < x.n) };
            if k + 1 < many {
                p.joined = gap_shown(o, false, k < up, k + 1 < up) || gap_shown(o, false, k < x.n, k + 1 < x.n);
                p.rule = gap_width(o, vals, k, total - 1, scale);
            }
            parts.push(p);
        }
    }
}
// Where the contents of b are drawn from, as far as it is scrolled.
fn gap_origin(es: Es&, b: i64) -> f64, f64 {
    let q = es.boxes[b];
    let scrolling = q.node >= 0 && !q.anon && clips_content(es, b);
    return q.ax - (if scrolling { nd_sx(es, q.node) } else { 0.0 }), q.ay - (if scrolling { nd_sy(es, q.node) } else { 0.0 });
}
// The lines between b's columns.
fn draw_rules(es: Es&, b: i64) {
    let q = es.boxes[b];
    if q.anon || !es.has_gap_rules || !es.styles[q.st].has_own_kept { return; }
    var vals: f64[>..] = [];
    var cols = gap_rules(es, q.st, true, vals);
    var rows = gap_rules(es, q.st, false, vals);
    if !cols.on && !rows.on { return; }
    if cols.show == SHOW_NORMAL { cols.show = if cols.stop == BREAK_NONE { SHOW_ALL } else { SHOW_BETWEEN }; }
    if rows.show == SHOW_NORMAL { rows.show = SHOW_BETWEEN; }
    if cols.stop == BREAK_NORMAL { cols.stop = BREAK_CROSSING; }
    if rows.stop == BREAK_NORMAL { rows.stop = BREAK_NONE; }
    let ax, ay = gap_origin(es, b);
    let turn = if q.vertical_stack { writing_axis(s_kw(es, q.st, X_WRITING_MODE)) } else { 0 };
    let depth = if turn == 0 { q.h - lb_pb(es, q) - lb_bb(es, q) } else if turn < 0 { q.w - lb_pl(es, q) - lb_bl(es, q) } else { q.w - lb_pr(es, q) - lb_br(es, q) };
    let across = if turn == 0 { q.w - hedge(es, b) } else { q.h - vedge(es, b) };
    var runs: ColRun[>..] = [];
    for i in lb_cr(es, q)..lb_cr(es, q) + lb_cr_n(es, q) {
        var x = es.col_runs[i];
        if x.final_row && !s_auto(es, q.st, if turn == 0 { X_HEIGHT } else { X_WIDTH }) { x.h = max(x.h, depth - x.y); }
        runs.push(x);
    }
    if runs.len == 0 { return; }
    // The columns there are, with or without contents, when their number was given.
    var total: i64 = 1;
    if columns_counted(es, q.st) { let n, _w = columns_used(es, q.st, across); total = n; }
    for x in runs { total = max(total, x.n); }
    let pieces = lb_sl_n(es, q);
    let nested = pieces > 0 && es.slices[lb_sl(es, q)].columns >= 0;
    if q.iclip != q.clip { set_clip(es, q.iclip); }
    for part in if nested { pieces } else { 1 } {
        var one = [runs[0]];
        var g = GapBox { kind: GAP_GRID, x: runs[0].x, y: 0.0, w: runs[0].w, h: 0.0, turn: turn, rtl: runs[0].pitch < 0.0, at: 0, cells: 0 };
        if nested {
            let piece = es.slices[lb_sl(es, q) + part];
            var x = es.col_runs[lb_cr(es, q)];
            x.n = piece.columns;
            g.x += piece.x;
            let y = piece.y + (if piece.off == 0.0 { x.y } else { 0.0 });
            x.h = piece.h - (y - piece.y);
            x.y = y;
            if piece.off + piece.h >= piece.all - 0.01 { x.h -= lb_pb(es, q) + lb_bb(es, q); }
            one[0] = x;
        }
        draw_all_gaps(es, g, b, cols, rows, vals[..], if nested { one[..] } else { runs[..] }, max(total, one[0].n), ax, ay);
    }
    if q.iclip != q.clip { set_clip(es, q.clip); }
}
// The lines between the items of a grid or flex container.
fn draw_gaps(es: Es&, b: i64, at: i64) {
    let q = es.boxes[b];
    var vals: f64[>..] = [];
    let cols = gap_rules(es, q.st, true, vals);
    let rows = gap_rules(es, q.st, false, vals);
    if !cols.on && !rows.on { return; }
    let ax, ay = gap_origin(es, b);
    if q.iclip != q.clip { set_clip(es, q.iclip); }
    draw_all_gaps(es, es.gap_boxes[at], b, cols, rows, vals[..], [], 0, ax, ay);
    if q.iclip != q.clip { set_clip(es, q.clip); }
}
// Draw the lines of a container one way, then the ones that cross them. `runs`
// are the rows of a multi-column container.
fn draw_all_gaps(es: Es&, g: GapBox, b: i64, cols: const GapRules&, rows: const GapRules&, vals: const f64[:], runs: const ColRun[:], total: i64, ax: f64, ay: f64) {
    let st = es.boxes[b].st;
    let bw = es.boxes[b].w; let bh = es.boxes[b].h;
    let over = gap_word(es, st, "rule-overlap", "rule-overlap", "column-over-row", "row-over-column") == 1;
    for k in 2 {
        let first = (k == 0) != over;
        let r = if first { cols } else { rows };
        let o = if first { rows } else { cols };
        if !r.on { continue; }
        var lines: GapLine[>..] = [];
        var parts: GapPart[>..] = [];
        if runs.len > 0 { column_lines(runs, total, r, o, vals, es.p_s, lines, parts); }
        else if g.kind == GAP_GRID { grid_lines(es, g, r, o, vals, lines, parts); }
        else { flex_lines(es, g, r, o, vals, lines, parts); }
        let q = es.boxes[b];
        let pieces = lb_sl_n(es, q);
        if pieces == 0 || es.slices[lb_sl(es, q)].columns >= 0 || g.turn != 0 {
            for l in lines { draw_gap(es, g, st, r, vals, l, parts[..], ax, ay, bw, bh); }
            continue;
        }
        var some: GapPart[>..] = [];
        for i in pieces {
            let s = es.slices[lb_sl(es, q) + i];
            let end = if i + 1 < pieces { es.slices[lb_sl(es, q) + i + 1].off } else { 1.0e18 };
            var own = g;
            own.x += s.x;
            for l in lines {
                some.clear();
                let line = gap_in_piece(l, parts[..], s.off - g.y, end - g.y, s.y - g.y, if g.kind == GAP_GRID { s.h } else { 0.0 }, some);
                if line.n > 0 { draw_gap(es, own, st, r, vals, line, some[..], ax, ay, bw, bh); }
            }
        }
    }
}
// The part of a line that is in one piece of a box that is cut across, which
// has what lies from lo up to hi in it, starts at y and
// is h high. The columns' lines in a grid go on to its end.
fn gap_in_piece(l: GapLine, parts: const GapPart[:], lo: f64, hi: f64, y: f64, h: f64, some: GapPart[>..]&) -> GapLine {
    var line = l;
    line.at = 0;
    line.n = 0;
    let by = y - lo;
    if !l.cols {
        // A gap at a break goes away.
        if l.a0 < lo - 0.01 || l.a1 > hi - 0.01 && l.a1 > l.a0 || l.a0 >= hi { return line; }
        line.a0 += by;
        line.a1 += by;
        for i in l.at..l.at + l.n { some.push(parts[i]); }
        line.n = l.n;
        return line;
    }
    for i in l.at..l.at + l.n {
        var p = parts[i];
        if p.b1 <= lo + 0.01 || p.b0 >= hi - 0.01 { continue; }
        let to_break = h > 0.0 && p.shown && i + 1 < l.at + l.n && p.b1 < hi - 0.01 && parts[i + 1].b0 >= hi - 0.01;
        p.b0 = max(p.b0, lo) + by;
        p.b1 = if to_break { max(p.b1 + by, y + h) } else { min(p.b1, hi) + by };
        some.push(p);
    }
    line.n = some.len;
    return line;
}
