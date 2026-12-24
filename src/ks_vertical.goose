// Vertical writing contexts run the same inline, block, column and grid
// algorithms in logical coordinates. Exchange the physical properties for
// the duration of layout, then put the resulting rectangles in screen axes.
import ks_layout;

// The sign gives block progression. Sideways-lr additionally rotates
// the horizontal line counterclockwise, so its inline axis points up.
fn writing_axis(mode: i64) -> i64 {
    if mode == W_VERTICAL_RL || mode == W_SIDEWAYS_RL { return -1; }
    if mode == W_VERTICAL_LR { return 1; }
    if mode == W_SIDEWAYS_LR { return 2; }
    return 0;
}
fn document_flow_style(es: const Es&, r: i64) -> i64 {
    let x = es.boxes[r];
    // HTML uses the first body box as the source of the viewport's
    // writing mode, even when the root explicitly specifies another.
    // Containment on either box cuts off that propagation.
    if es.nodes[x.node].name == A_HTML && !flow_contained(es, x.st) {
        var c = x.first;
        while c >= 0 {
            let q = es.boxes[c];
            if q.node >= 0 && es.nodes[q.node].name == A_BODY {
                if !flow_contained(es, q.st) { return q.st; }
                break;
            }
            c = q.next;
        }
    }
    return x.st;
}
fn flow_contained(es: const Es&, st: i64) -> bool {
    let v = sv(es, st, X_CONTAIN);
    return v.k == CV_STR || v.k == CV_KW && v.s != W_NONE;
}
fn document_axis(es: const Es&, r: i64) -> i64 {
    return writing_axis(s_kw(es, document_flow_style(es, r), X_WRITING_MODE));
}
// Unicode 17.0 Vertical_Orientation generated with tools/vertical-orientation.c.
const VERTICAL_ORIENTATION: i64[345] = [
    0xA7, 0xA7, 1, 0xA9, 0xA9, 1, 0xAE, 0xAE, 1,
    0xB1, 0xB1, 1, 0xBC, 0xBE, 1, 0xD7, 0xD7, 1,
    0xF7, 0xF7, 1, 0x2EA, 0x2EB, 1, 0x1100, 0x11FF, 1,
    0x1401, 0x167F, 1, 0x18B0, 0x18FF, 1, 0x2016, 0x2016, 1,
    0x2018, 0x2019, 2, 0x201C, 0x201D, 2, 0x2020, 0x2021, 1,
    0x2030, 0x2031, 1, 0x203B, 0x203C, 1, 0x2042, 0x2042, 1,
    0x2047, 0x2049, 1, 0x2051, 0x2051, 1, 0x2065, 0x2065, 1,
    0x20DD, 0x20E0, 1, 0x20E2, 0x20E4, 1, 0x2100, 0x2101, 1,
    0x2103, 0x2109, 1, 0x210F, 0x210F, 1, 0x2113, 0x2114, 1,
    0x2116, 0x2117, 1, 0x211E, 0x2123, 1, 0x2125, 0x2125, 1,
    0x2127, 0x2127, 1, 0x2129, 0x2129, 1, 0x212E, 0x212E, 1,
    0x2135, 0x213F, 1, 0x2145, 0x214A, 1, 0x214C, 0x214D, 1,
    0x214F, 0x2189, 1, 0x218C, 0x218F, 1, 0x221E, 0x221E, 1,
    0x2234, 0x2235, 1, 0x2300, 0x2307, 1, 0x230C, 0x231F, 1,
    0x2324, 0x2328, 1, 0x2329, 0x232A, 2, 0x232B, 0x232B, 1,
    0x237D, 0x239A, 1, 0x23BE, 0x23CD, 1, 0x23CF, 0x23CF, 1,
    0x23D1, 0x23DB, 1, 0x23E2, 0x2422, 1, 0x2424, 0x24FF, 1,
    0x25A0, 0x2619, 1, 0x2620, 0x2767, 1, 0x2776, 0x2793, 1,
    0x2B12, 0x2B2F, 1, 0x2B50, 0x2B59, 1, 0x2B97, 0x2B97, 1,
    0x2BB8, 0x2BD1, 1, 0x2BD3, 0x2BEB, 1, 0x2BF0, 0x2BFF, 1,
    0x2E50, 0x2E51, 1, 0x2E80, 0x3007, 1, 0x3008, 0x3011, 2,
    0x3012, 0x3013, 1, 0x3014, 0x301F, 2, 0x3020, 0x302F, 1,
    0x3030, 0x3030, 2, 0x3031, 0x309F, 1, 0x30A0, 0x30A0, 2,
    0x30A1, 0x30FB, 1, 0x30FC, 0x30FC, 2, 0x30FD, 0xA4CF, 1,
    0xA960, 0xA97F, 1, 0xAC00, 0xD7FF, 1, 0xE000, 0xFAFF, 1,
    0xFE10, 0xFE1F, 1, 0xFE30, 0xFE48, 1, 0xFE50, 0xFE57, 1,
    0xFE59, 0xFE5E, 2, 0xFE5F, 0xFE62, 1, 0xFE67, 0xFE6F, 1,
    0xFF01, 0xFF07, 1, 0xFF08, 0xFF09, 2, 0xFF0A, 0xFF0C, 1,
    0xFF0E, 0xFF19, 1, 0xFF1A, 0xFF1B, 2, 0xFF1F, 0xFF3A, 1,
    0xFF3B, 0xFF3B, 2, 0xFF3C, 0xFF3C, 1, 0xFF3D, 0xFF3D, 2,
    0xFF3E, 0xFF3E, 1, 0xFF3F, 0xFF3F, 2, 0xFF40, 0xFF5A, 1,
    0xFF5B, 0xFF60, 2, 0xFFE0, 0xFFE2, 1, 0xFFE3, 0xFFE3, 2,
    0xFFE4, 0xFFE7, 1, 0xFFF0, 0xFFF8, 1, 0xFFFC, 0xFFFD, 1,
    0x10980, 0x1099F, 1, 0x11580, 0x115FF, 1, 0x11A00, 0x11ABF, 1,
    0x13000, 0x1467F, 1, 0x16FE0, 0x18DFF, 1, 0x1AFF0, 0x1B2FF, 1,
    0x1CEC0, 0x1CFCF, 1, 0x1D000, 0x1D1FF, 1, 0x1D2E0, 0x1D37F, 1,
    0x1D800, 0x1DAAF, 1, 0x1F000, 0x1F7FF, 1, 0x1F900, 0x1FAFF, 1,
    0x20000, 0x2FFFD, 1, 0x30000, 0x3FFFD, 1, 0xF0000, 0xFFFFD, 1,
    0x100000, 0x10FFFD, 1,
];
// 0 rotates, 1 stays upright, 2 rotates without a vertical alternate.
fn vertical_kind(c: i64) -> i64 {
    var lo: i64 = 0;
    var hi = VERTICAL_ORIENTATION.len / 3;
    while lo < hi {
        let mid = (lo + hi) / 2;
        let i = mid * 3;
        if c < VERTICAL_ORIENTATION[i] { hi = mid; }
        else if c > VERTICAL_ORIENTATION[i + 1] { lo = mid + 1; }
        else { return VERTICAL_ORIENTATION[i + 2]; }
    }
    return 0;
}
fn vertical_glyph(es: const Es&, shown: i64, g: i64, c: i64, orient: i64) -> i64, bool {
    if orient < 0 { return g, false; }
    let f = es.faces[shown];
    let how = if orient > 0 || f.cblc > 0 { 1 } else { vertical_kind(c) };
    if how == 0 { return g, false; }
    if f.vert_n > 0 {
        let alt = glyph_substitute(es, f.vert_at, f.vert_n, g);
        if alt != g { return alt, true; }
    }
    return g, how == 1;
}
// Sideways writing turns the whole line. In vertical writing only, the
// inherited text orientation chooses between rotated and upright glyphs.
fn text_orientation(es: const Es&, st: i64) -> i64 {
    let v = s_kw(es, st, X_TEXT_ORIENTATION);
    if v == W_UPRIGHT { return 1; }
    if v == W_SIDEWAYS { return -1; }
    return 0;
}
fn run_orientation(es: Es&, st: i64) -> i64 {
    let mode = s_kw(es, st, X_WRITING_MODE);
    if mode == W_VERTICAL_RL || mode == W_VERTICAL_LR { return text_orientation(es, st); }
    return -1;
}
fn line_width(es: Es&, orient: i64, face: i64, fs: f64, sp: f64, lo: i64, n: i64) -> f64 {
    if orient > 0 { return upright_width(es, face, fs, sp, lo, n); }
    if orient == 0 { return mixed_width(es, face, fs, sp, lo, n); }
    return text_width(es, face, fs, sp, lo, n);
}
fn line_prefix(es: Es&, orient: i64, face: i64, fs: f64, sp: f64, lo: i64, k: i64, n: i64) -> f64 {
    if orient >= 0 { return line_width(es, orient, face, fs, sp, lo, k); }
    return text_upto(es, face, fs, sp, lo, k, n);
}
// Vertical half metrics use single positioning, after vert substitution.
// The advance shortens the cell. The origin remains relative to the
// original cell, with positive OpenType Y placement pointing upwards.
fn vertical_half(es: const Es&, f: const Face&, glyph: i64, size: f64) -> f64, f64 {
    var advance: i64 = 0;
    var placement: i64 = 0;
    for i in f.vhal_n {
        let look = es.looks[f.vhal_at + i];
        for k in fu16(es, look + 4) {
            let at = sub_table(es, look, k);
            let fmt = fu16(es, at);
            let flags = fu16(es, at + 4);
            if fmt != 1 && fmt != 2 || flags > 255 { continue; }
            let n = coverage(es, at + fu16(es, at + 2), glyph);
            if n < 0 || (fmt == 2 && n >= fu16(es, at + 6)) { continue; }
            let off = if fmt == 1 { at + 6 } else { at + 8 + n * bits_of(flags) * 2 };
            if (flags & 2) != 0 { placement += fi16(es, off + 2 * (flags & 1)); }
            if (flags & 8) != 0 { advance += fi16(es, off + 2 * bits_of(flags & 7)); }
            break;
        }
    }
    let scale = size / f.upem;
    return (advance as f64) * scale, (placement as f64) * scale;
}
// Use the face's vertical advance for each glyph. Without a vmtx table,
// the cell spans the font ascent and descent, including for space.
fn upright_cell(es: const Es&, face: i64, g: i64, fs: f64) -> f64, f64 {
    let f = es.faces[face];
    if f.vmtx > 0 && f.nvm > 0 && f.upem > 0.0 && g >= 0 {
        let advance = (fu16(es, f.vmtx + 4 * min(g, f.nvm - 1)) as f64) * fs / f.upem;
        if f.vhal_n > 0 {
            let delta, shift = vertical_half(es, f, g, fs);
            return max(0.0, advance + delta), -shift - delta * 0.5;
        }
        return advance, 0.0;
    }
    return face_asc(es, face, fs) + face_desc(es, face, fs), 0.0;
}
fn upright_advance(es: const Es&, face: i64, g: i64, fs: f64) -> f64 {
    let w, _offset = upright_cell(es, face, g, fs);
    return w;
}
fn mixed_width(es: Es&, face: i64, fs: f64, sp: f64, lo: i64, n: i64) -> f64 {
    var at = lo;
    var run = lo;
    var w = 0.0;
    while at < lo + n {
        let shown, g, used, c = next_glyph(es, face, at, lo + n, sp == 0.0);
        let id, vertical = vertical_glyph(es, shown, g, c, 0);
        if vertical {
            if at > run { w += text_width(es, face, fs, sp, run, at - run); }
            w += upright_advance(es, shown, id, fs) + letter_gap(es, at, at + used, lo + n, sp);
            run = at + used;
        }
        at += used;
    }
    if run < at { w += text_width(es, face, fs, sp, run, at - run); }
    return w;
}
fn upright_space(es: Es&, face: i64, size: f64) -> f64 {
    let shown = face_for(es, face, 32);
    let g = face_gid(es, shown, 32);
    let id, _standing = vertical_glyph(es, shown, g, 32, 1);
    return upright_advance(es, shown, id, size);
}
fn upright_width(es: Es&, face: i64, fs: f64, sp: f64, lo: i64, n: i64) -> f64 {
    var at = lo;
    var w = 0.0;
    while at < lo + n {
        let shown, g, used, c = next_glyph(es, face, at, lo + n, false);
        let id, _standing = vertical_glyph(es, shown, g, c, 1);
        if !is_unseen(c) { w += upright_advance(es, shown, id, fs) + letter_gap(es, at, at + used, lo + n, sp); }
        at += used;
    }
    return w;
}
fn axis_pair(es: Es&, a: i64, b: i64) {
    let temp = es.cvals[a];
    es.cvals[a] = es.cvals[b];
    es.cvals[b] = temp;
}
fn axis_style(es: Es&, v: i64, back: bool, up: bool, restore: bool) {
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
            if up && restore { axis_pair(es, at + 1, at + 3); }
            axis_pair(es, at, at + 3);
            axis_pair(es, at + 1, at + 2);
            if up && !restore { axis_pair(es, at + 1, at + 3); }
        }
    }
}
// Switch a shared style row once. The numeric payload of a keyword
// records its saved physical row while the parent uses logical axes.
// A horizontal child temporarily restores these rows for its own layout.
fn axis_turn(es: Es&, st: i64, back: bool, up: bool, physical: bool) {
    if st < 0 { return; }
    let v = es.styles[st].values;
    let mode = es.cvals[v + X_WRITING_MODE];
    if physical != (mode.a > 0.0) { return; }
    let mark = es.axis_styles.len;
    if physical {
        let saved = es.axis_styles[(mode.a as! i64) - 1];
        es.axis_styles.push(AxisStyles { at: v, mode: mode, up: saved.up });
        es.cvals[v + X_WRITING_MODE] = saved.mode;
        axis_style(es, v, back, saved.up, true);
    } else {
        let cross = mode.k == CV_KW && mode.s == W_HORIZONTAL_TB;
        let reverse = if cross { up } else { mode.s == W_SIDEWAYS_LR };
        es.axis_styles.push(AxisStyles { at: v, mode: mode, up: reverse });
        var logical = cv_kw(if cross { W_VERTICAL_LR } else { W_HORIZONTAL_TB });
        logical.a = (mark + 1) as f64;
        es.cvals[v + X_WRITING_MODE] = logical;
        axis_style(es, v, back, reverse, false);
    }
    let row = v / NX;
    if row < style_row_cache.len { style_row_cache[row].lgen = style_row_gen - 1; }
}
fn axis_leave(es: Es&, back: bool, mark: i64) {
    for i in mark..es.axis_styles.len {
        let s = es.axis_styles[i];
        es.cvals[s.at + X_WRITING_MODE] = s.mode;
        axis_style(es, s.at, back, s.up, s.mode.a == 0.0);
        let row = s.at / NX;
        if row < style_row_cache.len { style_row_cache[row].lgen = style_row_gen - 1; }
    }
    es.axis_styles.resize(mark);
}
fn axis_start(pos: f64, length: f64, span: f64, back: bool) -> f64 {
    if back { return span - pos - length; }
    return pos;
}
// The writing mode of a box whose lines run the same way as the flow it is
// in, or -1.
fn aligned_mode(es: const Es&, b: i64) -> i64 {
    let x = es.boxes[b];
    if es.axis_box < 0 || x.anon || x.st < 0 { return -1; }
    let wm = sv(es, x.st, X_WRITING_MODE);
    if wm.k != CV_KW || wm.a < 1.0 { return -1; }
    return es.axis_styles[(wm.a as! i64) - 1].mode.s;
}
// Do the lines of b start from the other end than those of its flow?
fn starts_apart(es: const Es&, b: i64) -> bool {
    let axis = writing_axis(aligned_mode(es, b));
    return axis != 0 && (axis == 2) != (es.axis_lr && es.axis_sideways);
}
// A block can stack its lines in the opposite direction to the parent
// while sharing the same inline axis. Its outer position stays in the
// parent's coordinates, but its line boxes and children use its own.
fn own_stack(es: const Es&, b: i64) -> bool {
    let k = es.boxes[b].kind;
    return k == BX_BLOCK || k == BX_TABLE || k == BX_FLEX || k == BX_GRID && bx_sub(es, b) < 0;
}
fn reverse_block_flow(es: const Es&, b: i64) -> bool {
    if !own_stack(es, b) { return false; }
    let mode = aligned_mode(es, b);
    let axis = writing_axis(mode);
    if axis == 0 { return false; }
    return (axis > 0) != es.axis_lr || (mode == W_SIDEWAYS_LR || mode == W_SIDEWAYS_RL) != es.axis_sideways;
}
fn flip_inline_edges(es: Es&, b: i64) {
    let k = es.boxes[b].edges;
    if k < 0 { return; }
    let e = es.b_edges[k];
    es.b_edges[k].ml = e.mr; es.b_edges[k].mr = e.ml;
    es.b_edges[k].pl = e.pr; es.b_edges[k].pr = e.pl;
    es.b_edges[k].bl = e.br; es.b_edges[k].br = e.bl;
}
fn flip_block_edges(es: Es&, b: i64) {
    let k = es.boxes[b].edges;
    if k >= 0 {
        let e = es.b_edges[k];
        es.b_edges[k].mt = e.mb; es.b_edges[k].mb = e.mt;
        es.b_edges[k].pt = e.pb; es.b_edges[k].pb = e.pt;
        es.b_edges[k].bt = e.bb; es.b_edges[k].bb = e.bt;
    }
    if es.pad_shim_box == b {
        let top = es.pad_shim_top;
        es.pad_shim_top = es.pad_shim_bot;
        es.pad_shim_bot = top;
    }
}
// How the axes lay before a box took its own.
struct OuterAxes { mark: i64, own: i64, lr: bool, sideways: bool, turned: bool, apart: bool }
// Switch from the axes of the flow b is in to its own. The lines run the
// same way, so what is known of its inline sizes stays true.
fn own_axes(es: Es&, b: i64) -> OuterAxes {
    let mode = aligned_mode(es, b);
    let lr = writing_axis(mode) > 0;
    var o = OuterAxes { mark: es.axis_styles.len, own: 0, lr: es.axis_lr, sideways: es.axis_sideways, turned: lr != es.axis_lr, apart: starts_apart(es, b) };
    axis_turn_subtree(es, b, !es.axis_lr, es.axis_lr && es.axis_sideways, true);
    o.own = es.axis_styles.len;
    axis_turn_subtree(es, b, !lr, mode == W_SIDEWAYS_LR, false);
    es.axis_lr = lr;
    es.axis_sideways = mode == W_SIDEWAYS_LR || mode == W_SIDEWAYS_RL;
    if o.turned { flip_block_edges(es, b); }
    if o.apart { flip_inline_edges(es, b); }
    // Which borders cells share at the ends depends on where the rows start.
    if es.boxes[b].kind == BX_TABLE && table_collapsed(es, b) { table_box_edges(es, b); }
    return o;
}
fn outer_axes(es: Es&, b: i64, o: OuterAxes) {
    if o.turned { flip_block_edges(es, b); }
    if o.apart { flip_inline_edges(es, b); }
    axis_leave(es, !es.axis_lr, o.own);
    es.axis_lr = o.lr;
    es.axis_sideways = o.sideways;
    axis_leave(es, !o.lr, o.mark);
}
recursive fn axis_turn_subtree(es: Es&, b: i64, back: bool, up: bool, physical: bool) {
    axis_turn(es, es.boxes[b].st, back, up, physical);
    var c = es.boxes[b].first;
    while c >= 0 { axis_turn_subtree(es, c, back, up, physical); c = es.boxes[c].next; }
}
recursive fn forget_sizes(es: Es&, b: i64) {
    bx_set_lw(es, b, -1.0);
    bx_set_imin(es, b, -1.0);
    bx_set_imax(es, b, -1.0);
    var c = es.boxes[b].first;
    while c >= 0 { forget_sizes(es, c); c = es.boxes[c].next; }
}
recursive fn lay_reverse_block(es: Es&, b: i64, bw: f64, bh: f64, cbh: f64) {
    let o = own_axes(es, b);
    forget_sizes(es, b);
    let owed = es.lay_owed;
    es.lay_owed = false;
    lay_new(es, b, bw, bh, cbh, true);
    if es.lay_owed { lay_owing(es, b); }
    es.lay_owed = owed;
    outer_axes(es, b, o);
    bx_set_mbo(es, b, bx_mb(es, b));
    if !o.turned { return; }
    let h = es.boxes[b].h;
    if bx_b0(es, b) >= 0.0 { bx_set_b0(es, b, h - bx_b0(es, b)); }
    if bx_b1(es, b) >= 0.0 { bx_set_b1(es, b, h - bx_b1(es, b)); }
}
fn axis_box(es: Es&, b: i64, span: f64, along: f64, back: bool, up: bool, cross: bool, inner_back: bool, inner_up: bool) {
    let x = es.boxes[b];
    if !cross {
        // Fragments on this line are relative to the line container. Inline
        // descendants have zero size and inherit its origin during placement.
        for i in x.f0..x.f0 + x.fn_ {
            let f = es.frags[i];
            let left = axis_start(f.y, f.h, x.h, inner_back);
            es.frags[i].x = left; es.frags[i].y = axis_start(f.x, f.w, x.w, inner_up);
            es.frags[i].w = f.h; es.frags[i].h = f.w;
            es.frags[i].base = if inner_up { left + f.base - f.y } else { left + f.h - (f.base - f.y) };
        }
        for i in lb_sl(es, x)..lb_sl(es, x) + lb_sl_n(es, x) {
            let s = es.slices[i];
            es.slices[i] = Slice { x: axis_start(s.y, s.h, x.h, back), y: axis_start(s.x, s.w, x.w, up), w: s.h, h: s.w, off: axis_start(s.off, s.h, s.all, back), all: s.all, whole: s.whole };
        }
    }
    let sw = lb_sw(es, x); let sh = lb_sh(es, x);
    let sux = lb_sux(es, x); let suy = lb_suy(es, x);
    let e = if x.edges >= 0 { es.b_edges[x.edges] } else { BoxEdges {} };
    es.boxes[b].vertical_stack = !cross;
    if !cross && x.ext >= 0 {
        let g = es.b_ext[x.ext].gutters;
        es.b_ext[x.ext].gutters = Gutters {
            t: if up { g.r } else { g.l }, b: if up { g.l } else { g.r },
        };
    }
    es.boxes[b].x = axis_start(x.y, x.h, span, back); es.boxes[b].y = axis_start(x.x, x.w, along, up && x.kind != BX_INLINE);
    es.boxes[b].w = x.h; es.boxes[b].h = x.w;
    bx_set_sw(es, b, sh); bx_set_sh(es, b, sw);
    if x.edges >= 0 {
        es.b_edges[x.edges] = BoxEdges {
            mt: if up { e.mr } else { e.ml }, mr: if back { e.mt } else { e.mb }, mb: if up { e.ml } else { e.mr }, ml: if back { e.mb } else { e.mt },
            pt: if up { e.pr } else { e.pl }, pr: if back { e.pt } else { e.pb }, pb: if up { e.pl } else { e.pr }, pl: if back { e.pb } else { e.pt },
            bt: if up { e.br } else { e.bl }, br: if back { e.bt } else { e.bb }, bb: if up { e.bl } else { e.br }, bl: if back { e.bb } else { e.bt },
        };
    }
    bx_set_b0(es, b, x.w / 2.0); bx_set_b1(es, b, x.w / 2.0);
    bx_set_sux(es, b, axis_start(suy, 0.0, span, back));
    bx_set_suy(es, b, axis_start(sux, 0.0, along, up));
    bx_set_cdy(es, b, 0.0);
}
recursive fn lay_vertical_root(es: Es&, r: i64, back: bool) {
    let up = !back && document_axis(es, r) == 2;
    let mark = es.axis_styles.len;
    // Rotate the root's physical properties using the propagated mode.
    // Its computed writing-mode remains observable on the root itself.
    let root = es.styles[es.boxes[r].st].values;
    let mode = es.cvals[root + X_WRITING_MODE];
    let wm = sv(es, document_flow_style(es, r), X_WRITING_MODE);
    es.axis_sideways = wm.s == W_SIDEWAYS_LR || wm.s == W_SIDEWAYS_RL;
    es.cvals[root + X_WRITING_MODE] = wm;
    axis_open_subtree(es, r, back, up, false);
    es.axis_box = r;
    es.axis_lr = !back;
    box_edges(es, r, es.icb.h);
    let bw = block_width(es, r, es.icb.h);
    lay(es, r, bw, -1.0, es.icb.w);
    if es.lay_owed { es.lay_owed = false; lay_owing(es, r); }
    es.axis_box = -1;
    es.axis_lr = false;
    es.axis_sideways = false;
    axis_leave(es, back, mark);
    axis_close_subtree(es, r, es.icb.w, es.icb.h, back, up);
    es.cvals[root + X_WRITING_MODE] = mode;
    // Transforms, scroll offsets and fixed positions use physical axes.
    layout_place(es);
}

// An orthogonal child establishes its own formatting context. Its available
// inline size comes from the parent's block axis, falling back to the initial
// containing block when that size is indefinite.
fn vertical_context(es: const Es&, b: i64) -> bool {
    // The document has already selected its principal flow.
    if b == es.root_box { return false; }
    let kind = es.boxes[b].kind;
    if es.boxes[b].anon || (kind != BX_BLOCK && kind != BX_GRID && kind != BX_FLEX && kind != BX_TABLE) { return false; }
    let mode = s_kw(es, es.boxes[b].st, X_WRITING_MODE);
    if writing_axis(mode) == 0 { return false; }
    return true;
}
recursive fn axis_open_subtree(es: Es&, b: i64, back: bool, up: bool, physical: bool) {
    axis_turn(es, es.boxes[b].st, back, up, physical);
    bx_set_lw(es, b, -1.0);
    bx_set_imin(es, b, -1.0);
    bx_set_imax(es, b, -1.0);
    var c = es.boxes[b].first;
    while c >= 0 {
        if es.boxes[c].out < 3 { axis_open_subtree(es, c, back, up, physical); }
        c = es.boxes[c].next;
    }
}
recursive fn axis_close_subtree(es: Es&, b: i64, span: f64, along: f64, back: bool, up: bool) {
    // What a cell aligns away from its edge moves along the block axis.
    let down = bx_cdy(es, b);
    if down != 0.0 { shift_inside(es, b, down); }
    let p = es.boxes[b];
    // Orthogonal descendants are already in physical coordinates.
    let cross = !p.anon && (p.kind == BX_BLOCK || p.kind == BX_GRID || p.kind == BX_TABLE || p.kind == BX_FLEX)
        && s_kw(es, p.st, X_WRITING_MODE) == W_HORIZONTAL_TB;
    let wm = if !p.anon && own_stack(es, b) { s_kw(es, p.st, X_WRITING_MODE) } else { -1 };
    let axis = writing_axis(wm);
    let inner_back = if axis == 0 { back } else { axis < 0 };
    let inner_up = if axis == 0 { up } else { axis == 2 };
    var c = if cross { -1 } else { p.first };
    while c >= 0 {
        let v = es.boxes[c];
        let inner = if p.kind == BX_INLINE { span } else { p.h };
        let line = if p.kind == BX_INLINE { along } else { p.w };
        if v.out < 3 { axis_close_subtree(es, c, inner, line, inner_back, inner_up); }
        else {
            let vsux = lb_sux(es, v);
            let vsuy = lb_suy(es, v);
            bx_set_sux(es, c, axis_start(vsuy, 0.0, inner, inner_back));
            bx_set_suy(es, c, axis_start(vsux, 0.0, line, inner_up));
            if lb_garea(es, v) >= 0 && es.gabs[lb_garea(es, v)].box >= 0 {
                // Stored grid offsets are relative to the padding box.
                // The end inset in the block direction is a coordinate.
                let a = es.gabs[lb_garea(es, v)];
                let owner = es.boxes[a.box];
                let after = if a.d > -0.5e9 { owner.h - lb_bt(es, owner) - lb_bb(es, owner) - a.d } else { 0.0 };
                es.gabs[lb_garea(es, v)] = GAbs {
                    l: if inner_back { after } else { a.t }, r: if inner_back { a.t } else { after },
                    t: if inner_up { a.r } else { a.l }, d: owner.w - lb_bl(es, owner) - lb_br(es, owner) - (if inner_up { a.l } else { a.r }),
                    col: a.row, row: a.col, box: a.box,
                };
            }
        }
        c = v.next;
    }
    axis_box(es, b, span, along, back, up, cross, inner_back, inner_up);
    bx_set_lw(es, b, -1.0);
    bx_set_imin(es, b, -1.0);
    bx_set_imax(es, b, -1.0);
}
recursive fn vertical_size(es: Es&, b: i64, bw: f64, bh: f64, cbh: f64) -> f64 {
    let natural, _first, _last = orthogonal_metrics(es, b, bw, bh, cbh, true);
    return natural;
}

// Min-content and max-content height (logical inline size) of an orthogonal child.
recursive fn orthogonal_intrinsic_height(es: Es&, b: i64) -> f64, f64 {
    let x = es.boxes[b];
    let axis = writing_axis(s_kw(es, x.st, X_WRITING_MODE));
    let cross = es.axis_box >= 0;
    let back = if cross { !es.axis_lr } else { axis < 0 };
    let up = if cross { es.axis_lr && es.axis_sideways } else { axis == 2 };
    let had_edges = x.edges >= 0;
    let edges = if had_edges { es.b_edges[x.edges] } else { BoxEdges {} };
    let imin = bx_imin(es, b);
    let imax = bx_imax(es, b);
    let imh = bx_imh(es, b);
    let ih = es.ih;
    let outer = es.axis_box;
    let previous_root = es.horizontal_root;
    if cross { es.horizontal_root = b; }
    let was_lr = es.axis_lr;
    let was_sideways = es.axis_sideways;
    es.axis_sideways = !cross && (axis == 2 || s_kw(es, x.st, X_WRITING_MODE) == W_SIDEWAYS_RL);
    es.axis_box = if cross { -1 } else { b };
    es.axis_lr = !cross && !back;
    let mark = es.axis_styles.len;
    axis_open_subtree(es, b, back, up, cross);
    box_edges(es, b, 0.0);
    if shares_borders(es, b) { turn_edges(es, b, edges, back, up, cross); }
    bx_set_imin(es, b, -1.0);
    es.ih = -1.0;
    let lo, hi = intrinsic(es, b);
    es.ih = ih;
    es.axis_box = outer;
    es.horizontal_root = previous_root;
    es.axis_lr = was_lr;
    es.axis_sideways = was_sideways;
    axis_leave(es, back, mark);
    if had_edges && es.boxes[b].edges >= 0 { es.b_edges[es.boxes[b].edges] = edges; }
    bx_set_imin(es, b, imin);
    bx_set_imax(es, b, imax);
    bx_set_imh(es, b, imh);
    return lo, hi;
}

// Is b in a box whose lines run the same way? A grid measures the items of
// its subgrids before it has turned to their axes.
fn same_lines(es: const Es&, b: i64) -> bool {
    var p = es.boxes[b].parent;
    while p >= 0 && es.boxes[p].anon { p = es.boxes[p].parent; }
    return es.axis_box < 0 && p >= 0 && p != es.root_box && vertical_context(es, p);
}
// The inline room of a box whose lines run along its container's block axis,
// when that isn't known: what the container may be at most, or the viewport.
fn orthogonal_room(es: Es&, b: i64) -> f64 {
    let all = if es.axis_box >= 0 { es.vw } else { es.vh };
    var p = es.boxes[b].parent;
    while p >= 0 && es.boxes[p].anon { p = es.boxes[p].parent; }
    if p < 0 || es.boxes[p].kind != BX_BLOCK { return all; }
    var most = height_prop(es, p, X_MAX_HEIGHT, -1.0);
    if most < 0.0 { return all; }
    most = max(most, height_prop(es, p, X_MIN_HEIGHT, -1.0));
    return min(all, max(0.0, most - vedge(es, p)));
}
fn shift_inside(es: Es&, b: i64, dy: f64) {
    let x = es.boxes[b];
    for i in x.f0..x.f0 + x.fn_ { es.frags[i].y += dy; es.frags[i].base += dy; }
    var c = x.first;
    while c >= 0 {
        if es.boxes[c].out < 3 { es.boxes[c].y += dy; } else { bx_set_suy(es, c, lb_suy(es, es.boxes[c]) + dy); }
        c = es.boxes[c].next;
    }
}
fn pct_edges(es: const Es&, st: i64) -> bool {
    return s_pct(es, st, X_PADDING_TOP) || s_pct(es, st, X_PADDING_RIGHT) || s_pct(es, st, X_PADDING_BOTTOM) || s_pct(es, st, X_PADDING_LEFT) ||
        s_pct(es, st, X_MARGIN_TOP) || s_pct(es, st, X_MARGIN_RIGHT) || s_pct(es, st, X_MARGIN_BOTTOM) || s_pct(es, st, X_MARGIN_LEFT);
}
fn shares_borders(es: const Es&, b: i64) -> bool { return is_cell(es, b) && s_kw(es, es.boxes[b].st, X_BORDER_COLLAPSE) == W_COLLAPSE; }
// The container has already resolved the percentages in margins and padding,
// and the borders that cells share. Turn those edges to the axes of b.
fn turn_edges(es: Es&, b: i64, e: BoxEdges, back: bool, up: bool, cross: bool) {
    let k = es.boxes[b].edges;
    if k < 0 || !pct_edges(es, es.boxes[b].st) && !shares_borders(es, b) { return; }
    var t = es.b_edges[k];
    if cross {
        t.pt = if up { e.pr } else { e.pl }; t.pb = if up { e.pl } else { e.pr };
        t.pl = if back { e.pb } else { e.pt }; t.pr = if back { e.pt } else { e.pb };
        t.mt = if up { e.mr } else { e.ml }; t.mb = if up { e.ml } else { e.mr };
        t.ml = if back { e.mb } else { e.mt }; t.mr = if back { e.mt } else { e.mb };
        t.bt = if up { e.br } else { e.bl }; t.bb = if up { e.bl } else { e.br };
        t.bl = if back { e.bb } else { e.bt }; t.br = if back { e.bt } else { e.bb };
    } else {
        t.pt = if back { e.pr } else { e.pl }; t.pb = if back { e.pl } else { e.pr };
        t.pl = if up { e.pb } else { e.pt }; t.pr = if up { e.pt } else { e.pb };
        t.mt = if back { e.mr } else { e.ml }; t.mb = if back { e.ml } else { e.mr };
        t.ml = if up { e.mb } else { e.mt }; t.mr = if up { e.mt } else { e.mb };
        t.bt = if back { e.br } else { e.bl }; t.bb = if back { e.bl } else { e.br };
        t.bl = if up { e.bb } else { e.bt }; t.br = if up { e.bt } else { e.bb };
    }
    es.b_edges[k] = t;
}
// The box's own line baselines are perpendicular to the lines of the
// containing flow. A grid can use them to align items within a column.
// With `size_only` the box itself need not be laid out afterwards.
recursive fn orthogonal_metrics(es: Es&, b: i64, bw: f64, bh: f64, cbh: f64, size_only: bool = false) -> f64, f64, f64 {
    let x = es.boxes[b];
    let xsux = lb_sux(es, x); let xsuy = lb_suy(es, x);
    let xmt = lb_mt(es, x); let xmr = lb_mr(es, x); let xmb = lb_mb(es, x); let xml = lb_ml(es, x);
    let axis = writing_axis(s_kw(es, x.st, X_WRITING_MODE));
    let cross = es.axis_box >= 0;
    let back = if cross { !es.axis_lr } else { axis < 0 };
    let up = if cross { es.axis_lr && es.axis_sideways } else { axis == 2 };
    let edges = if x.edges >= 0 { es.b_edges[x.edges] } else { BoxEdges {} };
    let ih = es.ih;
    var h = bh;
    let avail = if cbh >= 0.0 { cbh } else { orthogonal_room(es, b) };
    let sideways = axis == 2 || s_kw(es, x.st, X_WRITING_MODE) == W_SIDEWAYS_RL;
    var memo = TurnMemo { known: x.known, cross: cross, back: back, up: up, sideways: sideways, bw: bw, bh: bh, cbh: cbh, room: avail, ih: ih, edges: edges };
    if es.stretch_box == b { memo.stretch = es.stretch_h; }
    let kept = turn_kept(es, b);
    if kept {
        var at = es.turn_last[b] as i64;
        let newest = at;
        var tries: i64 = 0;
        while at >= 0 && tries < 32 {
            let m = es.turn_memos[at];
            if same_turn(m, memo) && (size_only || at == newest) {
                if x.pct { es.pct_miss += 1; }
                if !size_only { turn_restore(es, b, m); }
                return m.natural, m.first, m.last;
            }
            at = m.prev as i64;
            tries += 1;
        }
    }
    if h < 0.0 { h = height_prop(es, b, X_HEIGHT, if is_cell(es, b) || same_lines(es, b) { cbh } else { avail }); }
    if h < 0.0 && b == es.stretch_box { h = es.stretch_h; }
    let ratio, border = preferred_ratio(es, b);
    if ratio > 0.0 && bw >= 0.0 && (h < 0.0 || size_intrinsic(s_kw(es, x.st, X_MIN_HEIGHT))) {
        h = max(h, ratio_block(es, b, bw, ratio, border));
    }
    // Between two insets its block size is definite.
    let pinned = x.out >= 3 && bw >= 0.0 && s_auto(es, x.st, X_WIDTH) && !s_auto(es, x.st, X_LEFT) && !s_auto(es, x.st, X_RIGHT);
    let outer = es.axis_box;
    let previous_root = es.horizontal_root;
    if cross { es.horizontal_root = b; }
    let was_lr = es.axis_lr;
    let was_sideways = es.axis_sideways;
    es.axis_sideways = !cross && sideways;
    es.axis_box = if cross { -1 } else { b };
    es.axis_lr = !cross && !back;
    let mark = es.axis_styles.len;
    axis_open_subtree(es, b, back, up, cross);
    box_edges(es, b, avail);
    turn_edges(es, b, edges, back, up, cross);
    es.ih = bw;
    if ratio > 0.0 && bh < 0.0 && h >= 0.0 && s_kw(es, x.st, X_WIDTH) == W_AUTO { h = ratio_min_width(es, b, h); }
    if h < 0.0 {
        let sb = es.stretch_box;
        let sh = es.stretch_h;
        if pinned { es.stretch_box = b; es.stretch_h = bw; }
        h = fit_width(es, b, cbh, avail - bx_mt(es, b) - bx_mb(es, b));
        es.stretch_box = sb;
        es.stretch_h = sh;
    }
    // An inherited axis fills its parent's tracks, even when the item
    // has a more restrictive min or max size in the other writing mode.
    else if bh < 0.0 || bx_sub(es, b) < 0 || es.subs[bx_sub(es, b)].cs == 0 { h = clamp_w(es, b, h, avail); }
    if x.kind == BX_TABLE { h = max(h, table_least(es, b)); }
    // A block size that comes from the content is nothing to take shares of,
    // also when the container lays the box out again at that size.
    let from_content = x.known == 0 && x.out < 3 && x.kind == BX_BLOCK && bw >= 0.0 && s_kw(es, x.st, X_HEIGHT) == W_AUTO &&
        x.parent >= 0 && es.boxes[x.parent].kind == BX_BLOCK;
    if from_content { es.boxes[b].known = 2; }
    // What boxes in b owe is due before its axes are turned back.
    let owed = es.lay_owed;
    es.lay_owed = false;
    lay(es, b, h, bw, -1.0);
    if es.lay_owed { lay_owing(es, b); }
    es.lay_owed = owed;
    if from_content { es.boxes[b].known = 0; }
    es.ih = ih;
    es.axis_box = outer;
    es.horizontal_root = previous_root;
    es.axis_lr = was_lr;
    es.axis_sideways = was_sideways;
    let natural = es.boxes[b].h;
    // A cell that is orthogonal to its table aligns its content along its
    // own block axis.
    if is_cell(es, b) {
        let va = s_kw(es, x.st, X_VERTICAL_ALIGN);
        let room = natural - lb_cont(es, es.boxes[b]) - vedge(es, b);
        if room > 0.0 && (va == W_MIDDLE || va == W_BOTTOM) { shift_inside(es, b, if va == W_MIDDLE { room / 2.0 } else { room }); }
    }
    var first = bx_b0(es, b);
    var last = bx_b1(es, b);
    if (!cross && back) || (cross && up) {
        if first >= 0.0 { first = natural - first; }
        if last >= 0.0 { last = natural - last; }
    }
    axis_leave(es, back, mark);
    if cross {
        // Only the containing box participates in its parent's flow. Leave
        // text, descendant coordinates and scrollbar gutters in screen axes.
        let y = es.boxes[b];
        let sw = lb_sw(es, y); let sh = lb_sh(es, y);
        es.boxes[b].w = y.h; es.boxes[b].h = y.w;
        bx_set_sw(es, b, sh); bx_set_sh(es, b, sw);
        if y.edges >= 0 {
            var oe = edges;
            if b == es.pad_shim_box && (es.pad_shim_top != 0.0 || es.pad_shim_bot != 0.0) {
                if up { oe.pr += es.pad_shim_top; oe.pl += es.pad_shim_bot; }
                else { oe.pl += es.pad_shim_top; oe.pr += es.pad_shim_bot; }
            }
            es.b_edges[y.edges] = oe;
        }
    } else { axis_close_subtree(es, b, 0.0, 0.0, back, up); }
    // Outer dimensions, margins and the inline baseline are physical again.
    es.boxes[b].x = x.x; es.boxes[b].y = x.y;
    bx_set_sux(es, b, xsux); bx_set_suy(es, b, xsuy);
    bx_set_mt(es, b, xmt); bx_set_mr(es, b, xmr); bx_set_mb(es, b, xmb); bx_set_ml(es, b, xml);
    bx_set_mbo(es, b, xmb);
    bx_set_b0(es, b, -1.0); bx_set_b1(es, b, -1.0);
    // fit_width may have cached the child's inline size under the
    // parent's height constraint. The parent measures the other axis.
    bx_set_imin(es, b, -1.0);
    bx_set_lw(es, b, bw); bx_set_lh(es, b, bh); bx_set_lc(es, b, cbh);
    if kept {
        let y = es.boxes[b];
        memo.natural = natural; memo.first = first; memo.last = last;
        memo.w = y.w; memo.h = y.h; memo.sw = lb_sw(es, y); memo.sh = lb_sh(es, y);
        memo.stack = y.vertical_stack;
        if y.ext >= 0 { memo.gutters = es.b_ext[y.ext].gutters; }
        memo.prev = es.turn_last[b];
        es.turn_last[b] = es.turn_memos.len as i32;
        es.turn_memos.push(memo);
    } else if b < es.turn_last.len && es.turn_last[b] >= 0 {
        // What is in b now is of no layout kept, though their sizes still hold.
        let prev = es.turn_last[b];
        es.turn_last[b] = es.turn_memos.len as i32;
        es.turn_memos.push(TurnMemo { prev: prev, known: 255 });
    }
    return natural, first, last;
}
// Can what a layout of b comes to be used again? Not where more than its
// container's lengths have a say in it.
fn turn_kept(es: Es&, b: i64) -> bool {
    if es.paginating || es.flow_reuse || es.col_deep > 0 || es.subs.len > 0 { return false; }
    if es.pad_shim_box >= 0 || es.free_box == b { return false; }
    while es.turn_last.len <= b { es.turn_last.push(-1); }
    return true;
}
fn same_edges(a: BoxEdges, b: BoxEdges) -> bool {
    return a.mt == b.mt && a.mr == b.mr && a.mb == b.mb && a.ml == b.ml && a.pt == b.pt && a.pr == b.pr && a.pb == b.pb && a.pl == b.pl &&
        a.bt == b.bt && a.br == b.br && a.bb == b.bb && a.bl == b.bl;
}
fn same_turn(a: const TurnMemo&, b: const TurnMemo&) -> bool {
    return a.known == b.known && a.cross == b.cross && a.back == b.back && a.up == b.up && a.sideways == b.sideways && a.bw == b.bw && a.bh == b.bh &&
        a.cbh == b.cbh && a.room == b.room && a.ih == b.ih && a.stretch == b.stretch && same_edges(a.edges, b.edges);
}
// The last layout of b still stands, but its container may have turned its
// outer size since.
fn turn_restore(es: Es&, b: i64, m: TurnMemo) {
    es.boxes[b].w = m.w; es.boxes[b].h = m.h;
    es.boxes[b].vertical_stack = m.stack;
    bx_set_sw(es, b, m.sw); bx_set_sh(es, b, m.sh);
    if es.boxes[b].ext >= 0 { es.b_ext[es.boxes[b].ext].gutters = m.gutters; }
    bx_set_mbo(es, b, bx_mb(es, b));
    bx_set_b0(es, b, -1.0); bx_set_b1(es, b, -1.0);
    bx_set_lw(es, b, m.bw); bx_set_lh(es, b, m.bh); bx_set_lc(es, b, m.cbh);
}

// Overflow on a reversed physical axis extends toward decreasing offsets.
// Stop at a descendant clip just as for rightward and downward overflow.
recursive fn reverse_edge(es: const Es&, b: i64, horiz: bool) -> f64 {
    let x = es.boxes[b];
    var edge = if horiz { x.ax + lb_bl(es, x) } else { x.ay + lb_bt(es, x) };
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
