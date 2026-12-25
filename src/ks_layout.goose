// Layout: the box tree, then block, inline, flex, grid, table and positioned
// layout. Simple block flows can retain unchanged sibling subtrees.
import os;
import ks_font;
import ks_woff2;
import ks_css;
import ks_web;
import ks_grid;
import ks_place;
import ks_paint;
import ks_draw;
import ks_bidi;
import ks_container;
import ks_markers;
import ks_snap;
import ks_columns;
import ks_pages;
import ks_table;
import ks_ruby;
import ks_letters;
import ks_fallback;
import ks_hyphen;
import ks_break_tables;
import ks_fieldset;
import ks_vertical;
import ks_approx;
import ks_damage;
import ks_gaps;
import ks_math;

const BX_BLOCK: i64 = 1;
const BX_FLEX: i64 = 2;
const BX_GRID: i64 = 3;
const BX_TABLE: i64 = 4;
const BX_GROUP: i64 = 5;    // table row group
const BX_ROW: i64 = 6;
const BX_INLINE: i64 = 7;
const BX_TEXT: i64 = 8;
const BX_BR: i64 = 9;
const BX_REPL: i64 = 10;    // replaced element or form control
const BX_COL: i64 = 11;     // table column or group of them
const BX_MATH: i64 = 12;    // a formula or a part of one, other than text

const CT_IMG: i64 = 1; const CT_TEXT: i64 = 2; const CT_CHECK: i64 = 3; const CT_RADIO: i64 = 4;
const CT_SELECT: i64 = 5; const CT_AREA: i64 = 6; const CT_BUTTON: i64 = 7; const CT_PROGRESS: i64 = 8;
const CT_RANGE: i64 = 9; const CT_OTHER: i64 = 10; const CT_FILE: i64 = 11; const CT_COLOR: i64 = 12; const CT_MARK: i64 = 13;
const CT_PERMISSION: i64 = 14;
const CT_ALT_INLINE: i64 = 15;
const CT_GENERATED: i64 = 16;

const IT_RUBY_CONT: i64 = 10;
const IT_WORD: i64 = 1; const IT_SPACE: i64 = 2; const IT_ATOM: i64 = 3; const IT_OPEN: i64 = 4;
const IT_CLOSE: i64 = 5; const IT_BR: i64 = 6; const IT_FLOAT: i64 = 7; const IT_ABS: i64 = 8; const IT_WBR: i64 = 9;

struct Edges { bl: f64, bt: f64, br: f64, bb: f64, pl: f64, pt: f64, pr: f64, pb: f64, ml: f64, mt: f64, mr: f64, mb: f64 }

var blank_box: LBox = LBox {};
var lay_has_ruby: bool = false;
var il_has_bidi: bool = false;

const LF_ZERO_EDGES: i64 = 1;
const LF_FIXED_EDGES: i64 = 2;
const LF_FIXED_BLOCK_OK: i64 = 4;
const LF_FIXED_ATOM_OK: i64 = 8;
const LF_WORD_BREAK_OK: i64 = 16;
const LF_NO_COUNTERS: i64 = 32;
const LF_PLAIN_TEXT: i64 = 64;
const LF_NO_CLAMP_W: i64 = 128;
const LF_NO_CLAMP_H: i64 = 256;
const LF_NO_ASPECT: i64 = 512;
const LF_NO_ALIGN_CONTENT: i64 = 1024;
const LF_NO_CLEAR: i64 = 2048;
const LF_NON_BFC_STYLE: i64 = 4096;
const LF_IS_TABLE_PART: i64 = 8192;
const LF_IS_CELL: i64 = 16384;
const LF_NO_LINE_CLAMP: i64 = 32768;
const LF_OVF_VISIBLE: i64 = 65536;
const LF_VA_BASELINE: i64 = 131072;
const LF_TA_START: i64 = 262144;

fn layout_flags(es: const Es&, st: i64) -> i64 {
    if st < 0 || style_building { return 0; }
    let v0 = es.styles[st].values;
    if v0 < 0 { return 0; }
    let row = v0 / NX;
    if row < style_row_cache.len && style_row_cache[row].lgen == style_row_gen { return style_row_cache[row].lflags; }
    if row >= style_row_cache.len { style_row_cache.resize(row + 1, StyleRowCache {}); }
    var f: i64 = 0;
    var fixed_edges = true;
    var zero_edges = true;
    for p in X_MARGIN_TOP..X_WIDTH {
        let v = es.cvals[v0 + p];
        if v.k != CV_LEN || v.b != 0.0 { fixed_edges = false; zero_edges = false; break; }
        if v.a != 0.0 { zero_edges = false; }
    }
    if zero_edges {
        if es.cvals[v0 + X_BORDER_TOP_WIDTH].a != 0.0 || es.cvals[v0 + X_BORDER_RIGHT_WIDTH].a != 0.0 ||
            es.cvals[v0 + X_BORDER_BOTTOM_WIDTH].a != 0.0 || es.cvals[v0 + X_BORDER_LEFT_WIDTH].a != 0.0 { zero_edges = false; }
    }
    if zero_edges { f = f | LF_ZERO_EDGES; }
    if fixed_edges { f = f | LF_FIXED_EDGES; }
    let vw = es.cvals[v0 + X_WIDTH];
    let vlo = es.cvals[v0 + X_MIN_WIDTH];
    let vhi = es.cvals[v0 + X_MAX_WIDTH];
    let w_auto = vw.k == CV_KW && vw.s == W_AUTO;
    let lo_auto = vlo.k == CV_KW && vlo.s == W_AUTO;
    let hi_none = vhi.k == CV_KW && vhi.s == W_NONE;
    if lo_auto && hi_none { f = f | LF_NO_CLAMP_W; }
    let hlo = es.cvals[v0 + X_MIN_HEIGHT];
    let hhi = es.cvals[v0 + X_MAX_HEIGHT];
    if hlo.k == CV_KW && hlo.s == W_AUTO && hhi.k == CV_KW && hhi.s == W_NONE { f = f | LF_NO_CLAMP_H; }
    let no_aspect = es.cvals[v0 + X_ASPECT_RATIO].k != CV_STR;
    if no_aspect { f = f | LF_NO_ASPECT; }
    let wm = es.cvals[v0 + X_WRITING_MODE];
    let horiz = wm.k == CV_KW && wm.s == W_HORIZONTAL_TB;
    let ti = es.cvals[v0 + X_TEXT_INDENT];
    if fixed_edges && w_auto && lo_auto && hi_none && horiz && no_aspect && ti.k == CV_LEN && ti.a == 0.0 && ti.b == 0.0 {
        f = f | LF_FIXED_BLOCK_OK;
    }
    if fixed_edges && vw.k == CV_LEN && vw.b == 0.0 &&
        ((vlo.k == CV_LEN || lo_auto) && vlo.b == 0.0) &&
        ((vhi.k == CV_LEN || hi_none) && vhi.b == 0.0) {
        f = f | LF_FIXED_ATOM_OK;
    }
    let wb = es.cvals[v0 + X_WORD_BREAK];
    let ow = es.cvals[v0 + X_OVERFLOW_WRAP];
    let lb = es.cvals[v0 + X_LINE_BREAK];
    let wb_ok = wb.k == CV_KW && wb.s == W_NORMAL && ow.k == CV_KW && ow.s == W_NORMAL &&
        !(lb.k == CV_KW && lb.s == W_ANYWHERE);
    if wb_ok { f = f | LF_WORD_BREAK_OK; }
    let disp = es.cvals[v0 + X_DISPLAY];
    let d = if disp.k == CV_KW { disp.s } else { -1 };
    if d == W_TABLE_CELL { f = f | LF_IS_CELL | LF_IS_TABLE_PART; }
    else if d == W_TABLE_CAPTION { f = f | LF_IS_TABLE_PART; }
    let clamp = es.cvals[v0 + X_CONTINUE].s != W_NORMAL;
    if !clamp && d != W_WEBKIT_BOX && d != W_INLINE_WEBKIT_BOX { f = f | LF_NO_LINE_CLAMP; }
    if !list_display(d) {
        let cr = es.cvals[v0 + X_COUNTER_RESET];
        let ci = es.cvals[v0 + X_COUNTER_INCREMENT];
        let cs = es.cvals[v0 + X_COUNTER_SET];
        if cr.k != CV_STR && !(cr.k == CV_KW && cr.s != W_NONE) &&
            ci.k != CV_STR && !(ci.k == CV_KW && ci.s != W_NONE) &&
            cs.k != CV_STR && !(cs.k == CV_KW && cs.s != W_NONE) {
            f = f | LF_NO_COUNTERS;
        }
    }
    if wb_ok {
        let ws = es.cvals[v0 + X_WHITE_SPACE];
        let tt = es.cvals[v0 + X_TEXT_TRANSFORM];
        let lsp = es.cvals[v0 + X_LETTER_SPACING];
        let wsp = es.cvals[v0 + X_WORD_SPACING];
        if ws.k == CV_KW && ws.s == W_NORMAL && tt.k == CV_KW && tt.s == W_NONE &&
            ((lsp.k != CV_LEN && lsp.k != CV_CALC) || (lsp.k == CV_LEN && lsp.a == 0.0 && lsp.b == 0.0)) &&
            ((wsp.k != CV_LEN && wsp.k != CV_CALC) || (wsp.k == CV_LEN && wsp.a == 0.0 && wsp.b == 0.0)) {
            f = f | LF_PLAIN_TEXT;
        }
    }
    let acv = es.cvals[v0 + X_ALIGN_CONTENT];
    let ac = if acv.k == CV_KW { acv.s } else { -1 };
    if d == W_TABLE_CELL || ac == W_NORMAL || ac == W_STRETCH || ac == W_START || ac == W_FLEX_START || ac == W_BASELINE || ac == W_SPACE_BETWEEN {
        f = f | LF_NO_ALIGN_CONTENT;
    }
    let clv = es.cvals[v0 + X_CLEAR];
    if clv.k == CV_KW && clv.s == W_NONE { f = f | LF_NO_CLEAR; }
    let oyv = es.cvals[v0 + X_OVERFLOW_Y];
    let oy = if oyv.k == CV_KW { oyv.s } else { -1 };
    let oxv = es.cvals[v0 + X_OVERFLOW_X];
    let ox = if oxv.k == CV_KW { oxv.s } else { -1 };
    if ox == W_VISIBLE && oy == W_VISIBLE { f = f | LF_OVF_VISIBLE; }
    let vav = es.cvals[v0 + X_VERTICAL_ALIGN];
    if vav.k == CV_KW && vav.s == W_BASELINE { f = f | LF_VA_BASELINE; }
    let tav = es.cvals[v0 + X_TEXT_ALIGN];
    if tav.k == CV_KW && tav.s == W_START { f = f | LF_TA_START; }
    let ctv = es.cvals[v0 + X_CONTAINER_TYPE];
    let cnv = es.cvals[v0 + X_CONTAIN];
    if horiz && !clamp && (oy == W_VISIBLE || oy == W_CLIP) && (ox == W_VISIBLE || ox == W_CLIP) && ac == W_NORMAL &&
        es.cvals[v0 + X_COLUMN_COUNT].k != CV_NUM &&
        d != W_FLOW_ROOT && d != W_ROOT_LIST && d != W_INLINE_ROOT_LIST && d != W_WEBKIT_BOX && d != W_TABLE_CELL && d != W_TABLE_CAPTION &&
        (ctv.k != CV_KW || ctv.s == W_NORMAL) &&
        s_kw(es, st, X_CONTENT_VISIBILITY) == W_VISIBLE && cnv.k != CV_STR && !(cnv.k == CV_KW && cnv.s != W_NONE) {
        f = f | LF_NON_BFC_STYLE;
    }
    style_row_cache[row].lflags = f;
    style_row_cache[row].lgen = style_row_gen;
    return f;
}

fn row_metrics_idx(es: Es&, st: i64) -> i64 {
    if es.feats_lang || style_building || st < 0 { return -1; }
    let v = es.styles[st].values;
    if v < 0 { return -1; }
    let fo = es.styles[st].feat_owner;
    let row = v / NX;
    if row < style_row_cache.len && style_row_cache[row].mgen == font_cache_gen && style_row_cache[row].mfeat == fo { return row; }
    if row >= style_row_cache.len { style_row_cache.resize(row + 1, StyleRowCache {}); }
    let face = style_face(es, st);
    let fs = s_fs(es, st);
    let asc = face_asc(es, face, fs);
    let desc = face_desc(es, face, fs);
    let lh = line_height(es, st);
    let xh = es.faces[face].xh * fs / es.faces[face].upem;
    let sa = asc + floor((lh - asc - desc) / 2.0);
    style_row_cache[row].mface = face;
    style_row_cache[row].fs = fs;
    style_row_cache[row].lh = lh;
    style_row_cache[row].asc = asc;
    style_row_cache[row].desc = desc;
    style_row_cache[row].xh = xh;
    style_row_cache[row].sa = sa;
    style_row_cache[row].sd = lh - sa;
    ascii_prepare(es, face);
    style_row_cache[row].sp = metric_advance(es, face, 32, font_size(fs));
    style_row_cache[row].mfeat = fo;
    style_row_cache[row].mgen = font_cache_gen;
    return row;
}

var flow_fit_box: i64 = -1;

fn layout_update(es: Es&) { layout_ensure(es, false); }
fn layout_ensure(es: Es&, size_only: bool) {
    style_update(es);
    if es.layout_ver == es.dom_ver {
        if es.placement_pending && !size_only { layout_place(es); }
        return;
    }
    let limit = es.realms[es.shown].layout_limit;
    let start = if limit >= 0.0 && es.sp > 0 { page_ticks(es) } else { -1 };
    let watching = es.realms[es.shown].damage_mark > 0;
    if es.realms[es.shown].layout_off { rough_layout(es); }
    else {
        if es.any_parts && bodies_moved(es) {
            es.style_ver = -1;
            es.cq_again = true;
            style_update(es);
            es.cq_again = false;
        }
        if es.anchors.len != 0 { anchor_check_flow(es); }
        layout_pass(es, size_only && !watching && es.anchors.len == 0 && !es.has_scroll_snap && !es.has_scroll_start);
        if es.has_intrinsic_sizes && initial_offscreen_sizes(es) { layout_pass(es, false); }
        // A marker for each column can move what the columns are in.
        if es.any_parts {
            for _k in 4 {
                if !columns_measure(es) { break; }
                es.style_ver = -1;
                es.cq_again = true;
                style_update(es);
                es.cq_again = false;
                layout_pass(es, false);
            }
        }
        // Containers' sizes bear on styles, and those on sizes.
        if es.cq_used {
            for _k in 8 {
                if !cq_measure(es) { break; }
                es.style_ver = -1;
                es.cq_again = true;
                style_update(es);
                es.cq_again = false;
                layout_pass(es, false);
            }
        }
        var moved = es.anchors.len != 0 && anchor_adjust(es);
        let starts = es.has_scroll_start || es.starts.len > 0;
        let snaps = es.has_scroll_snap || es.snaps.len > 0;
        // Both read where the boxes are now.
        if moved && (starts || snaps) && !reposition_scroll(es, false) { layout_pass(es, false); }
        if starts || snaps { moved = false; }
        if starts && start_adjust(es) {
            moved = true;
            if snaps { if !reposition_scroll(es, false) { layout_pass(es, false); } moved = false; }
        }
        if snaps { moved = snap_adjust(es); }
        if moved && !reposition_scroll(es, false) { layout_pass(es, false); }
    }
    if start >= 0 { violation(es, "longLayout", "", limit, ((page_ticks(es) - start) as f64) / 10.0); }
    if watching { damage_sample(es, false); }
}
// Retain the box tree for a single change of block dimensions. Inherited
// values, generated content and all box-building decisions must be unchanged.
// The style pass checks descendants whose computed style can change.
fn flow_compatible(es: Es&, n: i64, old: i64) -> bool {
    if old < 0 { return false; }
    let a = es.styles[old];
    let nst: i64 = es.nodes[n].style;
    let b = es.styles[nst];
    if st_before(es, old) >= 0 || st_after(es, old) >= 0 || st_before(es, nst) >= 0 || st_after(es, nst) >= 0 ||
        st_zoom(es, old) != st_zoom(es, nst) || a.fabs != b.fabs { return false; }
    // A new cascade can store the same declarations in different slots.
    // Stop at the shared tail, usually the root's custom properties.
    var left = a.vars;
    var right = b.vars;
    while left != right {
        if left < 0 || right < 0 { return false; }
        let x = es.cvars[left];
        let y = es.cvars[right];
        if x.name != y.name || x.how != y.how || x.lev != y.lev || x.taint != y.taint || x.unit_deps != y.unit_deps || x.image_taint != y.image_taint { return false; }
        if x.val != y.val && (x.val < 0 || y.val < 0 || !str_eq(es, x.val, y.val)) { return false; }
        left = x.next;
        right = y.next;
    }
    if a.values == b.values { return true; }
    for p in NX {
        if es.flow_edit == 0 && n == es.flow_node && p >= X_MARGIN_TOP && p <= X_MAX_HEIGHT { continue; }
        let x = es.cvals[a.values + p];
        let y = es.cvals[b.values + p];
        if x.k != y.k || x.a != y.a || x.b != y.b || x.s != y.s { return false; }
    }
    return true;
}
fn flow_plain(es: const Es&) -> bool {
    for b in es.boxes.len {
        let kind = es.boxes[b].kind;
        if kind == BX_TEXT { continue; }
        if es.boxes[b].vertical_stack { return false; }
        let node = es.boxes[b].node;
        if node < 0 || es.boxes[b].anon || es.boxes[b].out != 0 || es.boxes[b].ruby != 0 || es.boxes[b].lettered || bx_marker(es, b) >= 0 ||
            es.nodes[node].ns != 0 || nd_shadow(es, node) >= 0 || es.nodes[node].name == A_FIELDSET { return false; }
        if kind != BX_BLOCK && kind != BX_INLINE { return false; }
        let st = es.boxes[b].st;
        let d = s_kw(es, st, X_DISPLAY);
        if d != W_BLOCK && d != W_INLINE && d != W_INLINE_BLOCK { return false; }
        if s_kw(es, st, X_POSITION) != W_STATIC || in_columns(es, b) { return false; }
    }
    return true;
}
// Exchange a sole text child in place in the box tree. The line builder
// will shape and wrap the complete run again, including its inline siblings.
fn flow_replace(es: Es&, n: i64, b: i64) -> bool {
    if es.sx_auto_dir { return false; }
    if b < 0 || es.boxes[b].node != n || es.boxes[b].first < 0 || es.boxes[b].first != es.boxes[b].last { return false; }
    let t = es.boxes[b].first;
    let tnode = es.boxes[t].node;
    let child = es.nodes[n].first;
    if child < 0 || tnode < 0 || es.boxes[t].kind != BX_TEXT || bx_t0(es, t) != 0 || bx_t1(es, t) >= 0 || bx_part(es, t) >= 0 ||
        es.nodes[tnode].box != t || es.strs[es.nodes[child].data].len == 0 || caps_of(es, es.boxes[t].st) != 0 { return false; }
    var line = b;
    while line >= 0 && es.boxes[line].kind == BX_INLINE { line = es.boxes[line].parent; }
    if line < 0 || !es.boxes[line].ifc || (!es.flow_checked && !flow_plain(es)) { return false; }
    es.flow_checked = true;
    flow_fit_box = -1;
    es.nodes[tnode].box = -1;
    es.nodes[child].box = t;
    es.boxes[t].node = child as i32;
    es.boxes[t].txt = es.nodes[child].data as i32;
    // A changed intrinsic width can size an enclosing inline-block.
    var a = t;
    while a >= 0 {
        bx_set_lw(es, a, -1.0);
        bx_set_line_fit(es, a, -1.0);
        bx_set_imin(es, a, -1.0);
        bx_set_imax(es, a, -1.0);
        bx_set_imh(es, a, -1.0);
        a = es.boxes[a].parent;
    }
    return true;
}
fn flow_prepare(es: Es&) -> bool {
    if es.flow_ver != es.dom_ver || es.flow_edit < 0 || es.flow_base != es.layout_ver || es.layout_ver < 0 ||
        es.cq_used || es.root_box < 0 || es.tops.len > 0 || es.vts.len > 0 || es.vt_caps.count > 0 || es.quirks || es.any_letter { return false; }
    // Fragments in changed branches are appended. Rebuild to reclaim old runs.
    if es.frags.len > es.flow_frags * 2 + 256 || es.ltext.len > es.flow_text * 2 + 4096 { return false; }
    let n = es.flow_node;
    let b = es.nodes[n].box;
    if es.flow_edit > 0 { return flow_replace(es, n, b); }
    if b < 0 || es.boxes[b].kind != BX_BLOCK || es.boxes[b].inl { return false; }
    if content_is_image(es, es.nodes[n].style) || content_is_image(es, es.boxes[b].st) { return false; }
    if !es.flow_checked && !flow_plain(es) { return false; }
    var a = b;
    while a >= 0 {
        if es.boxes[a].inl { return false; }
        a = es.boxes[a].parent;
    }
    es.flow_checked = true;
    es.boxes[b].st = es.nodes[n].style as i32;
    // Invalidate the path to the root, where a box can be as wide as what is in
    // it, and all sizes inside the changed box.
    a = es.boxes[b].parent;
    while a >= 0 {
        bx_set_lw(es, a, -1.0);
        bx_set_imin(es, a, -1.0);
        bx_set_imax(es, a, -1.0);
        bx_set_imh(es, a, -1.0);
        a = es.boxes[a].parent;
    }
    bx_set_line_fit(es, b, -1.0);
    if b != flow_fit_box { flow_fit_box = -1; }
    flow_clear(es, b);
    return true;
}
recursive fn flow_clear(es: Es&, b: i64) {
    bx_set_lw(es, b, -1.0);
    bx_set_imin(es, b, -1.0);
    bx_set_imax(es, b, -1.0);
    bx_set_imh(es, b, -1.0);
    if bx_line_fit(es, b) >= 0.0 || b == flow_fit_box { return; }
    var c = es.boxes[b].first;
    while c >= 0 { flow_clear(es, c); c = es.boxes[c].next; }
}
fn layout_pass(es: Es&, size_only: bool) {
    es.flow_reuse = !es.realms[es.shown].frame_hidden && flow_prepare(es);
    // A compatible flow change cannot add a transform or scroll container.
    // Always place scrollers immediately so layout still clamps their offsets.
    let defer_place = size_only && es.flow_reuse && es.doc_sx == 0.0 && es.doc_sy == 0.0 &&
        (es.placement_pending || (es.clips.len == 1 && es.tforms.len == 0));
    es.placement_pending = false;
    es.layout_ver = es.dom_ver;
    es.layout_seq += 1;
    es.placed_absolute = false;
    es.anchor_frags.clear();
    feats_look(es);
    if !es.flow_reuse {
        es.flow_checked = false;
        lay_has_ruby = false;
        flow_fit_box = -1;
        es.boxes.clear();
        es.b_edges.clear();
        es.b_lay.clear();
        es.b_ext.clear();
        es.frags.clear();
        es.ruby_lines.clear();
        es.ruby_atoms.clear();
        es.overflow_cuts.clear();
        es.ltext.clear();
    }
    if es.top_memos.count > 0 { es.top_memos.clear(); }
    es.turn_memos.clear();
    es.turn_last.clear();
    es.lay_memos.clear();
    es.lay_last.clear();
    es.lay_debt.clear();
    es.lay_depth = 0;
    es.lay_owed = false;
    es.lay_paying = -1;
    es.col_lines.clear();
    es.tinfo.clear();
    es.subs.clear();
    es.sub_at.clear();
    es.tcells.clear();
    es.trows.clear();
    es.tcols.clear();
    es.tedge.clear();
    es.tlines.clear();
    es.tc.clear();
    es.col_atoms.clear();
    es.col_runs.clear();
    es.slices.clear();
    es.items.clear();
    es.floats.clear();
    es.shape_edges.clear();
    es.clips.clear();
    es.tforms.clear();
    es.form3.clear();
    es.ginfo.clear();
    es.gap_boxes.clear();
    es.math_marks.clear();
    es.math_fits.clear();
    es.math_dom = -1;
    es.gap_edges.clear();
    es.gap_cells.clear();
    es.gsz.clear();
    es.gabs.clear();
    es.try_values.clear();
    es.pseudo_boxes.clear();
    es.try_pending.clear();
    es.cur_tf = -1;
    es.fl_mark = 0;
    es.bfc_x = 0.0;
    es.bfc_y = 0.0;
    es.root_box = -1;
    es.cnts.clear();
    es.cnt_mark = 0;
    es.cnt_wall = 0;
    es.quote_at = 0;
    if !es.flow_reuse {
        es.svg_has_foreign = false; es.svg_has_blend = false;
        for i in es.nodes.len {
            es.nodes[i].box = -1;
            if es.nodes[i].ns == 1 && es.nodes[i].kind == NK_ELEMENT {
                if svg_is(es, i, "foreignObject") { es.svg_has_foreign = true; }
                let st = es.nodes[i].style;
                if st >= 0 && st < es.styles.len && s_kw(es, st, X_MIX_BLEND_MODE) != W_NORMAL { es.svg_has_blend = true; }
            }
        }
    }
    let h = doc_element(es);
    es.quirks = es.doc_quirks;
    es.doc_w = es.vw;
    es.doc_h = es.vh;
    es.icb = Rect { x: 0.0, y: 0.0, w: es.vw, h: es.vh };
    es.doc_back = false; es.doc_up = false;
    // A non-rendered frame keeps its document and style, but has no boxes.
    if es.realms[es.shown].frame_hidden || h < 0 || es.nodes[h].style < 0 || s_kw(es, es.nodes[h].style, X_DISPLAY) == W_NONE { return; }
    es.tops_shown.clear();
    if !es.flow_reuse { build_node(es, h, -1, es.nodes[h].style); }
    let r = es.nodes[h].box;
    if r < 0 { return; }
    if es.tops.len > 0 { build_tops(es, r); }
    if es.vts.len > 0 { build_transitions(es); }
    es.root_box = r;
    let axis = document_axis(es, r);
    // The viewport still defines vw and vh. A stable gutter only reduces
    // the initial containing block, including for fixed descendants.
    let root_style = es.boxes[r].st;
    let vx, vy = viewport_tracks(es, root_style);
    let gap, both = stable_gutter(es, root_style);
    let start = if both { gap } else { 0.0 };
    if axis == 0 {
        es.icb = Rect { x: start, y: 0.0, w: max(0.0, es.vw - start - max(gap, vx)), h: max(0.0, es.vh - vy) };
    } else {
        es.icb = Rect { x: 0.0, y: start, w: max(0.0, es.vw - vx), h: max(0.0, es.vh - start - max(gap, vy)) };
    }
    if axis != 0 { lay_vertical_root(es, r, axis < 0); return; }
    box_edges(es, r, es.icb.w);
    // An absolutely positioned root with auto insets shrinks to its contents.
    let rst = es.boxes[r].st;
    let bw = if es.boxes[r].out >= 3 && s_auto(es, rst, X_LEFT) && s_auto(es, rst, X_RIGHT) {
        fit_width(es, r, es.icb.w, es.icb.w - bx_ml(es, r) - bx_mr(es, r))
    } else { block_width(es, r, es.icb.w) };
    lay(es, r, bw, -1.0, es.icb.h);
    let was_reuse = es.flow_reuse;
    if !was_reuse { es.flow_frags = es.frags.len; es.flow_text = es.ltext.len; }
    es.flow_reuse = false;
    if defer_place { es.placement_pending = true; return; }
    layout_place(es);
    es.layout_struct_dirty = false;
    if !was_reuse && es.doc >= 0 && es.doc != es.trimmed_doc && es.boxes.len >= 512 {
        es.trimmed_doc = es.doc;
        if es.hp_stack.len == 0 {
            es.hp_vb.clear(); es.hp_nb.clear(); es.hp_an.clear(); es.hp_av.clear();
        }
        es.items.clear();
        es.opens.clear();
        es.floats.clear();
        es.shape_edges.clear();
        es.zl.clear();
        let _trimmed = trim_memory();
    }
}
// Match the regular and thin desktop scrollbar tracks. Scrollbars
// overlay the page unless the author explicitly reserves a stable gutter.
fn scrollbar_track(es: Es&, st: i64) -> f64 {
    let size, _s = kept_of(es, st, "scrollbar-width", "", "", false);
    if size >= 0 && str_holds(es, size, "none") { return 0.0; }
    return if size >= 0 && str_holds(es, size, "thin") { 10.0 } else { 15.0 };
}
// Unconditional root tracks reduce both the initial containing block and
// viewport units. Media queries still refer to the unadjusted viewport.
fn viewport_tracks(es: Es&, root: i64) -> f64, f64 {
    let y = s_kw(es, root, X_OVERFLOW_Y) == W_SCROLL;
    let x = s_kw(es, root, X_OVERFLOW_X) == W_SCROLL;
    if (!x && !y) || es.root_custom_scrollbar { return 0.0, 0.0; }
    let gap = scrollbar_track(es, root);
    return if y { gap } else { 0.0 }, if x { gap } else { 0.0 };
}
fn stable_gutter(es: Es&, st: i64) -> f64, bool {
    if es.styles[st].vars < 0 { return 0.0, false; }
    let val, _g = kept_of(es, st, "scrollbar-gutter", "", "", false);
    if val < 0 || !str_holds(es, val, "stable") { return 0.0, false; }
    let gap = scrollbar_track(es, st);
    return gap, str_holds(es, val, "both-edges");
}
// Gutters sit between the padding and border. Keep them separate so
// neither the specified border-box size nor the painted borders change.
fn box_gutters(es: const Es&, x: const LBox&) -> Gutters {
    if x.ext < 0 { return Gutters {}; }
    return es.b_ext[x.ext].gutters;
}
fn inline_origin(es: const Es&, b: i64) -> f64 {
    let x = es.boxes[b];
    return lb_bl(es, x) + lb_pl(es, x) + (box_gutters(es, x).l as f64);
}
// Scrolling changes where boxes are painted, not how their text wraps.
// Absolute descendants can run lay() during placement and append fragments.
// Keep the full pass for those trees and for already invalid geometry.
fn reposition_scroll(es: Es&, doc: bool) -> bool {
    if es.placed_absolute || es.root_box < 0 || es.layout_ver != es.dom_ver ||
        es.placement_pending || es.print || es.realms[es.shown].layout_off { return false; }
    if doc && !es.saw_sticky && es.icb.w == es.vw && es.icb.h == es.vh { return true; }
    es.layout_seq += 1;
    es.clips.clear(); es.tforms.clear(); es.form3.clear();
    es.cur_tf = -1;
    layout_place(es);
    return true;
}
fn layout_place(es: Es&) {
    es.realms[es.shown].placings += 1;
    es.escaped_extents.clear();
    es.try_pending.clear();
    es.placement_pending = false;
    let r = es.root_box;
    var b = es.boxes[r];
    let axis = if b.vertical_stack { document_axis(es, r) } else { 0 };
    let view = es.icb;
    // The body’s propagated direction determines both the viewport's
    // scroll origin and which edges of the root margin box meet it.
    let rtl = doc_runs_left(es, r);
    es.doc_back = if axis != 0 { axis < 0 } else { rtl };
    es.doc_up = axis != 0 && (rtl != (axis == 2));
    var mt = if axis == 0 { collapsed_top(es, r, view.w) }
        else if es.doc_up { view.y + view.h - b.h - lb_mb(es, b) } else { view.y + lb_mt(es, b) };
    if es.paginating {
        es.page_sheets.clear();
        es.page_settings.first_left = es.doc_back;
        es.page_min_h = 0.0;
        page_names(es, r, -1, atom(es, "page"), axis != 0);
        let sheet = pdf_sheet(es, es.page_boxes[r].first_name, 0, 0.0);
        es.page_sheets.push(sheet);
    }
    if es.paginating && axis == 0 && view.h > 0.0 {
        mt = min(mt, view.h);
        let _growth = page_flow(es, r, mt, view.h, view.w, false);
        b = es.boxes[r];
    }
    let left = if es.doc_back { view.x + view.w - b.w - lb_mr(es, b) } else { view.x + lb_ml(es, b) };
    if es.paginating && axis != 0 {
        let _last = page_vertical(es, r, left, 0, es.doc_back);
    }
    es.clips.push(Clip {
        x0: if view.x > 0.0 { es.doc_sx + view.x } else { -1.0e9 },
        y0: if view.y > 0.0 { es.doc_sy + view.y } else { -1.0e9 },
        x1: if view.w < es.vw { es.doc_sx + view.x + view.w } else { 1.0e9 },
        y1: if view.h < es.vh { es.doc_sy + view.y + view.h } else { 1.0e9 },
    });
    es.stx = -1;
    es.sty = -1;
    es.fcb = -1;
    es.fclip = 0;
    es.unstuck = 1;
    es.saw_sticky = false;
    es.anchor_uses.clear();
    es.anchor_names_kept = true;
    es.anchor_names_listed = false;
    es.ext_l = view.x; es.ext_t = view.y; es.ext_tf = -1;
    let mr, mb = place(es, r, left, mt, 0, 0, -1, 1.0);
    es.unstuck = 0;
    es.doc_w = max(view.w, if es.doc_back { view.x + view.w - min(es.ext_l, left - lb_ml(es,b)) }
        else { max(mr, left + b.w + lb_mr(es, b)) - view.x });
    es.doc_h = max(view.h, if es.doc_up { view.y + view.h - min(es.ext_t, mt - lb_mt(es,b)) }
        else { max(mb, mt + b.h + (if es.paginating { 0.0 } else { lb_mb(es, b) })) - view.y });
    let x0, x1 = scroll_span(es.doc_w - view.w, es.doc_back);
    let y0, y1 = scroll_span(es.doc_h - view.h, es.doc_up);
    let sx = max(x0, min(es.doc_sx, x1));
    let sy = max(y0, min(es.doc_sy, y1));
    // A larger viewport or shorter document can clamp the scroll offset
    // after viewport-fixed boxes have already used it for placement.
    let clamped = sx != es.doc_sx || sy != es.doc_sy;
    es.doc_sx = sx;
    es.doc_sy = sy;
    var again = es.saw_sticky || clamped && es.placed_absolute || es.anchor_uses.len > 0 && anchors_moved(es);
    // Boxes that follow an anchor which follows another one settle one by one.
    for _pass in 5 {
        if !again { break; }
        es.try_pending.clear();
        es.anchor_uses.clear();
        let _r, _d = place(es, r, left, mt, 0, 0, -1, 1.0);
        again = es.anchor_uses.len > 0 && anchors_moved(es);
    }
    es.anchor_names_kept = false;
    es.anchor_names_listed = false;
    if es.vts.len > 0 { place_transitions(es); }
    if es.svg_has_foreign { svg_layout_foreign(es); }
}

// ---------------------------------------------------------------- box tree
// The top layer's elements, each above a backdrop of its own, under the root.
fn build_tops(es: Es&, r: i64) {
    var again = true;
    while again {
        again = false;
        for i in es.tops.len {
            let n = es.tops[i];
            let st = dict_or(es.tops_shown, n, -1);
            if st < 0 { continue; }
            es.tops_shown.insert(n, -1);
            if locked_by(es, n, false) >= 0 { continue; }
            again = true;
            let s = es.nodes[n].style;
            let bs = cached_pseudo_style(es, s, n, atom(es, "backdrop"));
            if s_kw(es, bs, X_DISPLAY) != W_NONE {
                let b = box_new(es, r, n, bs, BX_BLOCK);
                box_kind(es, b, bs, s_kw(es, bs, X_DISPLAY));
                bx_set_top(es, b, i * 2 + 1);
                if es.boxes[b].out < 3 { es.boxes[b].out = 4; }
            }
            build_box(es, n, r, st);
            let b = es.nodes[n].box;
            if b >= 0 && es.boxes[b].node == n {
                bx_set_top(es, b, i * 2 + 2);
                if es.boxes[b].out < 3 { es.boxes[b].out = 3; }
            }
        }
    }
}
// The pseudo-elements of transitions. Their boxes are apart from those of the
// element they are in, so that nothing of its layout sees them.
fn build_transitions(es: Es&) {
    for i in es.vts.len {
        let v = es.vts[i];
        if v.ghost || v.doc != es.doc || es.nodes[v.root].style < 0 { continue; }
        let up = es.nodes[v.scope].box as i64;
        if up < 0 || es.boxes[up].node != v.scope { continue; }
        build_box(es, v.root, -1, es.nodes[v.scope].style);
        let b = es.nodes[v.root].box as i64;
        if b < 0 { continue; }
        es.boxes[b].parent = up as i32;
        es.boxes[b].out = if v.scope == doc_element(es) { 4 } else { 3 };
        if v.scope == doc_element(es) { bx_set_top(es, b, 1); }
    }
}
fn place_transitions(es: Es&) {
    for i in es.vts.len {
        let v = es.vts[i];
        if v.ghost || v.doc != es.doc { continue; }
        let b = es.nodes[v.root].box as i64;
        let up = es.nodes[v.scope].box as i64;
        if b < 0 || up < 0 || es.boxes[b].node != v.root { continue; }
        let tf = es.cur_tf;
        let stx = es.stx; let sty = es.sty;
        es.cur_tf = -1;
        var clip: i64 = 0;
        if up != es.root_box { es.cur_tf = bx_tf(es, up); clip = es.boxes[up].clip; }
        let q = es.boxes[up];
        let _r, _d = place_abs(es, b, q.ax, q.ay, if up == es.root_box { -1 } else { up }, clip, clip, 1.0);
        es.cur_tf = tf;
        es.stx = stx; es.sty = sty;
    }
}
fn box_new(es: Es&, parent: i64, node: i64, st: i64, kind: i64) -> i64 {
    let id = es.boxes.len;
    es.boxes.push(blank_box);
    es.math_dom = -1;
    es.boxes[id].node = node as i32;
    es.boxes[id].st = st as i32;
    es.boxes[id].kind = kind as u8;
    es.boxes[id].parent = parent as i32;
    if parent >= 0 {
        let l = es.boxes[parent].last;
        if l >= 0 { es.boxes[l].next = id as i32; } else { es.boxes[parent].first = id as i32; }
        es.boxes[parent].last = id as i32;
    }
    return id;
}
fn text_box(es: Es&, parent: i64, node: i64, st: i64, text: i64) {
    if es.strs[text].len == 0 { return; }
    let caps = caps_of(es, st);
    if caps > 0 { caps_boxes(es, parent, node, st, text, caps); return; }
    let b = text_piece(es, parent, node, st, text);
    if node >= 0 { es.nodes[node].box = b as i32; }
}
fn text_piece(es: Es&, parent: i64, node: i64, st: i64, text: i64) -> i64 {
    let b = box_new(es, parent, node, st, BX_TEXT);
    es.boxes[b].txt = text as i32;
    es.boxes[b].inl = true;
    es.boxes[b].anon = true;
    return b;
}
// Children of n in the flat tree.
recursive fn build_children(es: Es&, n: i64, pb: i64, st: i64) {
    if is_part(es, n) {
        if es.nodes[n].ns == NS_MARKERS { build_group(es, n, pb, st); } else { build_label(es, n, pb, st); }
        return;
    }
    // Those of the root are in it.
    let parts = es.any_parts && pb >= 0 && es.boxes[pb].parent < 0 && nd_parts(es, n) >= 0 && n == doc_element(es);
    if parts { build_parts(es, n, pb, st, false); }
    build_inside(es, n, pb, st);
    if parts { build_parts(es, n, pb, st, true); }
}
recursive fn build_inside(es: Es&, n: i64, pb: i64, st: i64) {
    let bef = st_before(es, st);
    // What a control draws comes first in an option and last in a select.
    let glyph = if es.nodes[n].ns == 0 && (es.nodes[n].name == A_OPTION || es.nodes[n].name == A_SELECT) { st_glyph(es, st) } else { -1 };
    if glyph >= 0 && es.nodes[n].name == A_OPTION { build_pseudo(es, n, pb, glyph); }
    if bef >= 0 { build_pseudo(es, n, pb, bef, 1); }
    var root = n;
    let sh = nd_shadow(es, n);
    if sh >= 0 { root = sh; }
    if es.nodes[n].name == A_SLOT && es.nodes[n].ns == 0 {
        if build_slot(es, n, pb) { return; }
    }
    var c: i64 = es.nodes[root].first;
    if pb >= 0 && is_el(es, n, A_DETAILS) && root == n { build_details(es, n, pb, st); c = -1; }
    if es.nodes[n].ns == NS_LABEL { text_box(es, pb, -1, st, atom(es, "Details")); }
    if es.nodes[n].ns == NS_DETAILS {
        let owner = es.nodes[n].parent as i64;
        let sum = details_summary(es, owner);
        if !details_shut(es, n) { c = es.nodes[owner].first; }
        while c >= 0 {
            if c != sum { build_node(es, c, pb, st); }
            c = es.nodes[c].next;
        }
    }
    if is_el(es, n, A_SELECT) || es.nodes[n].ns == NS_PICKER {
        let sel = if es.nodes[n].ns == NS_PICKER { es.nodes[n].parent as i64 } else { n };
        let pick = picker_of(es, sel);
        let button = select_button(es, sel);
        if pick >= 0 && n == sel {
            // The button, its sign and the picker, which goes to the top layer.
            if button >= 0 { build_node(es, button, pb, st); }
            else {
                // Its own box, which takes part in a flex row even when empty.
                let o = select_shown(es, sel);
                let text = if o >= 0 { option_text(es, o) } else { -1 };
                let alone = pb >= 0 && (text < 0 || es.strs[text].len == 0) && (es.boxes[pb].kind == BX_FLEX || es.boxes[pb].kind == BX_GRID);
                if alone {
                    let row = box_new(es, pb, -1, st, BX_BLOCK);
                    es.boxes[row].anon = true;
                    es.boxes[row].ifc = true;
                } else if text >= 0 { text_box(es, pb, -1, st, text); }
            }
            build_node(es, pick, pb, st);
            c = -1;
        } else if n == pick {
            c = es.nodes[sel].first;
            while c >= 0 {
                if c != button { build_node(es, c, pb, st); }
                c = es.nodes[c].next;
            }
        }
    }
    while c >= 0 {
        build_node(es, c, pb, st);
        c = es.nodes[c].next;
    }
    let aft = st_after(es, st);
    if aft >= 0 { build_pseudo(es, n, pb, aft, 2); }
    if glyph >= 0 && es.nodes[n].name == A_SELECT { build_pseudo(es, n, pb, glyph); }
}
recursive fn build_slot(es: Es&, n: i64, pb: i64) -> bool {
    let root = node_root(es, n);
    let host = nd_host(es, root);
    if host < 0 { return false; }
    if nd_slot_manual(es, root) {
        let s0 = nd_slot_start(es, n);
        let sn = nd_slot_len(es, n);
        var any = false;
        for i in sn {
            let c = es.slot_pool[s0 + i];
            if c >= 0 && c < es.nodes.len && es.nodes[c].parent == host && nd_slot_node(es, c) == n {
                any = true;
                build_node(es, c, pb, es.nodes[n].style);
            }
        }
        return any;
    }
    let name = attr_get(es, n, A_NAME_ATTR);
    let named = name >= 0 && es.strs[name].len > 0;
    // the first of a name takes them all
    var other = node_next(es, root, root);
    while other >= 0 && other != n {
        if is_el(es, other, A_SLOT) {
            let o = attr_get(es, other, A_NAME_ATTR);
            if (o >= 0 && es.strs[o].len > 0) == named && (!named || str_eq(es, o, name)) { return false; }
        }
        other = node_next(es, other, root);
    }
    var any = false;
    var c = es.nodes[host].first;
    while c >= 0 {
        var take = false;
        if is_text(es.nodes[c].kind) { take = name < 0 || es.strs[name].len == 0; }
        else if es.nodes[c].kind == NK_ELEMENT {
            let s = attr_get(es, c, A_SLOT);
            if s < 0 || es.strs[s].len == 0 { take = name < 0 || es.strs[name].len == 0; }
            else { take = name >= 0 && str_eq(es, s, name); }
        }
        if take { any = true; build_node(es, c, pb, es.nodes[n].style); }
        c = es.nodes[c].next;
    }
    return any;
}
fn content_is_image(es: Es&, st: i64) -> bool {
    if st < 0 { return false; }
    let v = sv(es, st, X_CONTENT);
    if v.k != CV_STR { return false; }
    let s = es.strs[v.s];
    let mark = es.vt.len;
    css_tokens(es, s.start, s.start + s.len);
    let n = es.vt.len - mark;
    var ok = false;
    if n >= 1 && css_is_image(es, es.vt[mark]) {
        if n == 1 || (n >= 2 && es.vt[mark + 1].t == VT_CHAR && es.vt[mark + 1].s == '/') { ok = true; }
    }
    es.vt.resize(mark);
    return ok;
}
// Only called for styles with an image replacement (possibly with alt text).
fn content_picture(es: Es&, st: i64) -> Pic {
    let cv = sv(es, st, X_CONTENT);
    let s = es.strs[cv.s];
    let mark = es.vt.len;
    css_tokens(es, s.start, s.start + s.len);
    // A layout read can precede decoding. Invalidate the placeholder
    // dimensions and their track contributions once the image arrives.
    let pic = if es.vt.len > mark { pic_of(es, es.vt[mark], true, st, cv.source) } else { Pic { k: 0 } };
    es.vt.resize(mark);
    return pic;
}
fn build_pseudo(es: Es&, n: i64, pb: i64, st: i64, which: i64 = 0) {
    let d = s_kw(es, st, X_DISPLAY);
    if d == W_NONE { return; }
    if d == W_CONTENTS {
        let text = css_content(es, st, n);
        if text >= 0 { text_box(es, pb, -1, st, text); }
        return;
    }
    let mark = es.cnt_mark;
    cnt_enter(es, n, st, true, true);
    es.cnt_mark = es.cnts.len;
    let text = css_content(es, st, n);
    let b = box_new(es, pb, n, st, BX_INLINE);
    box_kind(es, b, st, d);
    es.pseudo_boxes.insert(st, b);
    if list_display(d) { list_marker(es, n, b, st, which); }
    if content_is_image(es, st) {
        // A pseudo-element contains the image as an inline replaced
        // child. Its own box still provides the line and its baseline.
        let img = box_new(es, b, n, st, BX_REPL);
        es.boxes[img].ctl = CT_GENERATED as u8;
        es.boxes[img].inl = true;
        es.boxes[img].anon = true;
    } else if text >= 0 { text_box(es, b, -1, st, text); }
    box_fixup(es, b);
    es.cnts.resize(es.cnt_mark);
    es.cnt_mark = mark;
}
// Logical float sides resolve against the containing block, even for
// a floated child with its own direction. Preserve the computed keyword.
fn float_side(es: const Es&, b: i64, prop: i64) -> i64 {
    let x = es.boxes[b];
    let side = s_kw(es, x.st, prop);
    if side != W_INLINE_START && side != W_INLINE_END { return side; }
    var parent = x.parent;
    while parent >= 0 && es.boxes[parent].kind == BX_INLINE { parent = es.boxes[parent].parent; }
    let rtl = parent >= 0 && s_kw(es, es.boxes[parent].st, X_DIRECTION) == W_RTL;
    return if (side == W_INLINE_START) != rtl { W_LEFT } else { W_RIGHT };
}
fn control_container(es: const Es&, b: i64) -> bool {
    let n = es.boxes[b].node;
    return n >= 0 && es.nodes[n].style == es.boxes[b].st && (is_el(es, n, A_FIELDSET) || is_el(es, n, A_BUTTON));
}
fn box_kind(es: Es&, b: i64, st: i64, d: i64) {
    var k = BX_BLOCK;
    var inl = false;
    if (d == W_RUBY_BASE || d == W_RUBY_BASE_CONTAINER || d == W_RUBY_TEXT || d == W_RUBY_TEXT_CONTAINER) &&
        is_el(es, es.boxes[b].node, A_BUTTON) && control_container(es, b) { k = BX_BLOCK; }
    else if d == W_INLINE || d == W_INLINE_LIST { k = BX_INLINE; inl = true; }
    else if d == W_BLOCK_RUBY { lay_has_ruby = true; }
    else if d == W_RUBY { k = BX_INLINE; inl = true; lay_has_ruby = true; }
    else if d == W_RUBY_TEXT { inl = true; lay_has_ruby = true; if !ruby_in(es, es.boxes[b].parent) && !ruby_rtc(es, es.boxes[b].parent) { k = BX_INLINE; } }
    else if d == W_RUBY_TEXT_CONTAINER { inl = true; lay_has_ruby = true; if !ruby_in(es, es.boxes[b].parent) { k = BX_INLINE; } }
    else if d == W_RUBY_BASE || d == W_RUBY_BASE_CONTAINER { k = BX_INLINE; inl = true; lay_has_ruby = true; }
    else if d == W_INLINE_BLOCK || d == W_INLINE_ROOT_LIST { inl = true; }
    else if d == W_FLEX { k = BX_FLEX; }
    else if d == W_INLINE_FLEX { k = BX_FLEX; inl = true; }
    else if d == W_WEBKIT_BOX || d == W_INLINE_WEBKIT_BOX { if line_clamp(es, st) == 0 { k = BX_FLEX; } inl = d == W_INLINE_WEBKIT_BOX; }
    else if d == W_GRID || d == W_GRID_LANES { k = BX_GRID; }
    else if d == W_INLINE_GRID || d == W_INLINE_GRID_LANES { k = BX_GRID; inl = true; }
    else if d == W_TABLE { k = BX_TABLE; }
    else if d == W_INLINE_TABLE { k = BX_TABLE; inl = true; }
    else if d == W_MATH || d == W_BLOCK_MATH { if !math_holds_text(es, es.boxes[b].node) { k = BX_MATH; } inl = d == W_MATH; }
    else if d == W_TABLE_ROW { k = BX_ROW; }
    else if d == W_TABLE_ROW_GROUP || d == W_TABLE_HEADER_GROUP || d == W_TABLE_FOOTER_GROUP { k = BX_GROUP; }
    // Fieldsets and buttons generate block containers even for table
    // display values. This rule does not apply to their pseudo-elements.
    if k != BX_FLEX && k != BX_GRID && control_container(es, b) { k = BX_BLOCK; }
    es.boxes[b].kind = k as u8;
    es.boxes[b].inl = inl;
    if legend_box(es, b) && es.boxes[b].parent >= 0 && is_el(es, es.boxes[es.boxes[b].parent].node, A_FIELDSET) {
        es.boxes[b].inl = false;
        if k == BX_INLINE || k == BX_ROW || k == BX_GROUP { es.boxes[b].kind = BX_BLOCK as u8; }
    }
    let pos = s_kw(es, st, X_POSITION);
    if pos == W_ABSOLUTE { es.boxes[b].out = 3; }
    else if pos == W_FIXED { es.boxes[b].out = 4; }
    else {
        let f = float_side(es, b, X_FLOAT);
        if f == W_LEFT { es.boxes[b].out = 1; } else if f == W_RIGHT { es.boxes[b].out = 2; }
        let p = es.boxes[b].parent;
        if es.boxes[b].out != 0 && p >= 0 && (es.boxes[p].kind == BX_FLEX || es.boxes[p].kind == BX_GRID || es.boxes[p].kind == BX_MATH) { es.boxes[b].out = 0; }
    }
}
recursive fn build_node(es: Es&, c: i64, pb: i64, pst: i64) {
    let d = es.nodes[c];
    if is_text(d.kind) {
        // List boxes render their options, not the intervening text.
        if pb >= 0 && (!is_el(es, d.parent, A_SELECT) && !(is_el(es, d.parent, A_OPTGROUP) && in_select(es, d.parent)) || base_control(es, c)) {
            text_box(es, pb, c, pst, d.data);
        }
        return;
    }
    if d.kind != NK_ELEMENT || d.style < 0 { return; }
    let disp = s_kw(es, d.style, X_DISPLAY);
    if disp == W_NONE { return; }
    for t in es.tops { if t == c { es.tops_shown.insert(c, pst); return; } }
    if is_part(es, c) && part_empty(es, c) { return; }
    let parts = es.any_parts && pb >= 0 && d.ns == 0 && nd_parts(es, c) >= 0;
    if parts { build_parts(es, c, pb, pst, false); }
    let mark = es.cnt_mark;
    let held = disp != W_CONTENTS;
    let scope = es.cnts.len;
    if held && (layout_flags(es, d.style) & LF_NO_COUNTERS) == 0 { cnt_enter(es, c, d.style, false, true); }
    // Contents without a box share the sibling scope.
    if held { es.cnt_mark = es.cnts.len; }
    // Style containment starts counters of its own, that still read the ones
    // outside, and puts quotes back as they were.
    let alone = held && contained(es, d.style) & HOLD_STYLE != 0;
    let wall = es.cnt_wall;
    let quotes = es.quote_at;
    if alone { es.cnt_wall = es.cnts.len; }
    build_box(es, c, pb, pst);
    if alone { es.cnt_wall = wall; es.quote_at = quotes; }
    if held {
        es.cnts.resize(es.cnt_mark);
        // Only the list-item reset is local to the nested list. Named
        // CSS counters can still affect following siblings.
        if es.cnt_mark > scope && cnt_nested_list(es, c) {
            let item = cnt_find(es, cnt_list_item(es), scope);
            if item >= 0 {
                for i in item + 1..es.cnt_mark { es.cnts[i-1] = es.cnts[i]; }
                es.cnts.resize(es.cnt_mark - 1);
            }
        }
    }
    es.cnt_mark = mark;
    if parts { build_parts(es, c, pb, pst, true); }
}
// A list box reserves a row for each group caption even if its label
// is absent. The caption inherits the group's font but has its own
// line height and padding, like the option rows that follow it.
fn group_caption_style(es: Es&, n: i64, base: i64) -> i64 {
    // A rebuild can reuse unchanged styles. A restyled group receives
    // a new index and a full cascade clears this map with the styles.
    let hit = es.group_caption_styles.get(base);
    if hit { return hit; }
    let st = style_new(es, n, base);
    let at = es.styles[st].values;
    let z = st_zoom(es, st);
    es.cvals[at + X_DISPLAY] = cv_kw(W_BLOCK);
    if base_control(es, n) {
        style_building = true;
        style_set(es, st, X_FONT_WEIGHT, cv_kw(atom(es, "bolder")));
        style_building = false;
        let side = cv_px(0.5 * s_fs(es, st));
        es.cvals[at + X_PADDING_LEFT] = side;
        es.cvals[at + X_PADDING_RIGHT] = side;
        let tall = line_height(es, st);
        es.cvals[at + X_MIN_HEIGHT] = cv_px(tall);
        style_fix(es, st, n);
        es.group_caption_styles.insert(base, st);
        return st;
    }
    es.cvals[at + X_LINE_HEIGHT] = es.css_init[X_LINE_HEIGHT];
    es.cvals[at + X_MIN_HEIGHT] = cv_px(s_fs(es, st) * 1.2);
    es.cvals[at + X_PADDING_LEFT] = cv_px(2.0 * z);
    es.cvals[at + X_PADDING_RIGHT] = cv_px(2.0 * z);
    es.cvals[at + X_PADDING_BOTTOM] = cv_px(z);
    style_fix(es, st, n);
    es.group_caption_styles.insert(base, st);
    return st;
}
fn group_caption(es: Es&, n: i64, parent: i64, base: i64) {
    let st = group_caption_style(es, n, base);
    // In the base look, a legend that comes first is the caption.
    if base_control(es, n) && is_el(es, next_el(es, es.nodes[n].first), A_LEGEND) { return; }
    let row = box_new(es, parent, -1, st, BX_BLOCK);
    let label = attr_get(es, n, A_LABEL);
    if label >= 0 { text_box(es, row, -1, st, label); }
    box_fixup(es, row);
}
recursive fn build_box(es: Es&, c: i64, pb: i64, pst: i64) {
    let d = es.nodes[c];
    let st = d.style;
    let disp = s_kw(es, st, X_DISPLAY);
    let _p = pst;
    if disp == W_NONE { return; }
    if disp == W_INLINE && d.ns == 0 && (d.name == A_SPAN || d.name == A_A) &&
       !lay_has_ruby && es.styles[st].extra < 0 &&
       nd_shadow(es, c) < 0 && s_kw(es, st, X_POSITION) != W_ABSOLUTE && s_kw(es, st, X_POSITION) != W_FIXED &&
       s_kw(es, st, X_FLOAT) == W_NONE && sv(es, st, X_CONTENT).k != CV_STR {
        if es.has_intrinsic_sizes &&
           (es.styles[st].has_intrinsic || s_kw(es, st, X_CONTENT_VISIBILITY) == W_AUTO ||
            (es.remembered_sizes.len > 0 && es.nodes[c].ext >= 0)) { track_intrinsic_sizes(es, c, st); }
        let b = box_new(es, pb, c, st, BX_INLINE);
        es.boxes[b].inl = true;
        es.nodes[c].box = b as i32;
        let ch = d.first;
        if ch >= 0 && es.nodes[ch].next < 0 && is_text(es.nodes[ch].kind) {
            let td = es.nodes[ch].data;
            if es.strs[td].len > 0 && caps_of(es, st) == 0 {
                let tb = box_new(es, b, ch, st, BX_TEXT);
                es.boxes[tb].txt = td as i32;
                es.boxes[tb].inl = true;
                es.boxes[tb].anon = true;
                es.nodes[ch].box = tb as i32;
            }
            return;
        }
        var k = ch;
        while k >= 0 {
            build_node(es, k, b, st);
            k = es.nodes[k].next;
        }
        var all_inl = true;
        var cb = es.boxes[b].first;
        while cb >= 0 {
            if (es.boxes[cb].out == 0 && (!es.boxes[cb].inl || (es.boxes[cb].kind == BX_INLINE && holds_block(es, cb)))) || table_part(es, cb) > 0 {
                all_inl = false;
                break;
            }
            cb = es.boxes[cb].next;
        }
        if !all_inl { box_fixup(es, b); }
        return;
    }
    if es.has_intrinsic_sizes &&
       (es.styles[st].has_intrinsic || s_kw(es, st, X_CONTENT_VISIBILITY) == W_AUTO ||
        (es.remembered_sizes.len > 0 && es.nodes[c].ext >= 0)) { track_intrinsic_sizes(es, c, st); }
    if (disp == W_TABLE_COLUMN || disp == W_TABLE_COLUMN_GROUP) && !is_el(es, c, A_FIELDSET) && !is_el(es, c, A_BUTTON) &&
        !(is_el(es, c, A_LEGEND) && pb >= 0 && is_el(es, es.boxes[pb].node, A_FIELDSET)) {
        if pb < 0 { return; }
        let b = box_new(es, pb, c, st, BX_COL);
        es.nodes[c].box = b as i32;
        bx_set_cspan(es, b, attr_int(es, c, atom(es, "span"), 1));
        if disp == W_TABLE_COLUMN_GROUP {
            var k = d.first;
            while k >= 0 { if es.nodes[k].kind == NK_ELEMENT && es.nodes[k].style >= 0 && s_kw(es, es.nodes[k].style, X_DISPLAY) == W_TABLE_COLUMN { build_box(es, k, b, st); } k = es.nodes[k].next; }
        }
        return;
    }
    if disp == W_CONTENTS && pb >= 0 {
        // nothing is left of what isn't made of boxes
        if d.ns == 0 && (d.name == A_BR || d.name == A_IMG || control_kind(es, c) > 0) { return; }
    }
    let permission = d.ns == 0 && permission_control(d.name);
    if disp == W_CONTENTS && pb >= 0 {
        if is_el(es, c, A_OPTGROUP) && in_select(es, c) { group_caption(es, c, pb, st); }
        if !permission { build_children(es, c, pb, st); }
        return;
    }
    if d.ns == 0 && d.name == A_BR {
        let b = box_new(es, pb, c, st, BX_BR);
        es.boxes[b].inl = true;
        es.nodes[c].box = b as i32;
        return;
    }
    let b = box_new(es, pb, c, st, BX_BLOCK);
    es.nodes[c].box = b as i32;
    box_kind(es, b, st, disp);
    if list_display(disp) && !control_container(es, b) { list_marker(es, c, b, st, 0); }
    // A replaced element never receives an anonymous table wrapper.
    // In a ruby run it still participates as one inline atom.
    let ruby_part = lay_has_ruby && (es.boxes[b].kind == BX_ROW || es.boxes[b].kind == BX_GROUP ||
        disp == W_TABLE_CELL) && es.boxes[b].out == 0 && inside_ruby_flow(es, pb);
    if !is_part(es, c) && content_is_image(es, st) {
        if es.boxes[b].kind == BX_INLINE || ruby_part { es.boxes[b].inl = true; }
        es.boxes[b].kind = BX_REPL as u8;
        es.boxes[b].ctl = CT_OTHER as u8;
        return;
    }
    let ctl = control_kind(es, c);
    if ctl == CT_IMG && d.name == A_IMG {
        // Once loading has failed, nonempty alternative text participates
        // in the line instead of inheriting the image's preferred ratio.
        let hit = es.img_size.get(c);
        if hit {
            let size: ImageSize = hit;
            if size.failed {
                let alt = attr_get(es, c, atom(es, "alt"));
                if alt >= 0 && es.strs[alt].len > 0 {
                    // Inline fallback occupies a line box including its
                    // leading and ignores the replaced dimensions.
                    if es.boxes[b].kind == BX_INLINE {
                        es.boxes[b].kind = BX_BLOCK as u8;
                        es.boxes[b].inl = true;
                        es.boxes[b].ctl = CT_ALT_INLINE as u8;
                    }
                    mark_box(es, b, st, MARK_FALLBACK);
                    text_box(es, b, -1, st, alt);
                    box_fixup(es, b);
                    return;
                }
            }
        }
    }
    if ctl > 0 {
        if es.boxes[b].kind == BX_INLINE || disp == W_TABLE_CELL || ruby_part { es.boxes[b].inl = true; }
        es.boxes[b].kind = BX_REPL as u8;
        es.boxes[b].ctl = ctl as u8;
        return;
    }
    // A space has no boxes in it.
    if es.boxes[b].kind == BX_MATH && math_node(es, c) == MG_SPACE { return; }
    if disp == W_TABLE_CELL {
        bx_set_cspan(es, b, attr_int(es, c, A_COLSPAN, 1));
        bx_set_rspan(es, b, attr_int(es, c, A_ROWSPAN, 1));
        let rs = attr_get(es, c, A_ROWSPAN);
        if rs >= 0 && str_eq_ascii(es, rs, "0") { bx_set_rspan(es, b, 0); }
        if es.nodes[c].ns == 2 { let across = atom(es, "columnspan"); bx_set_cspan(es, b, attr_int(es, c, across, 1)); }
    }
    if is_el(es, c, A_OPTGROUP) && in_select(es, c) {
        group_caption(es, c, b, st);
    } else if is_el(es, c, A_OPTION) && in_select(es, c) {
        let label = attr_get(es, c, A_LABEL);
        if label >= 0 && es.strs[label].len > 0 {
            let sign = st_glyph(es, st);
            if sign >= 0 { build_pseudo(es, c, b, sign); }
            text_box(es, b, -1, st, label);
            box_fixup(es, b);
            return;
        }
    }
    if d.ns == 1 && d.name == A_SVG {
        es.boxes[b].kind = BX_REPL as u8;
        es.boxes[b].ctl = CT_OTHER as u8;
        for i in es.web_fonts.len {
            let font = es.web_fonts[i];
            if font.live && font.face < 0 && font.realm == realm_now(es) {
                svg_text_fonts(es, c);
                break;
            }
        }
        return;
    }
    build_children(es, c, b, st);
    // The rendered legend sits outside the fieldset's anonymous
    // content box. It must not split an inline run in the middle.
    if d.name == A_FIELDSET && d.ns == 0 {
        let caption = legend_of(es, b);
        if caption >= 0 && caption != es.boxes[b].first {
            let _prev = box_unlink(es, b, caption);
            box_relink(es, b, caption, -1);
        }
    }
    box_fixup(es, b);
}
fn attr_int(es: Es&, n: i64, a: i64, d: i64) -> i64 {
    let v = attr_get(es, n, a);
    if v < 0 { return d; }
    let s = es.strs[v];
    let x = units_to_num(es.units[s.start..s.start + s.len]);
    if x >= 1.0 && x < 1000.0 { return x as! i64; }
    return d;
}
// For canvas sizes and frameset borders, zero is a valid dimension. The
// limit used for table spans does not apply to a bitmap's intrinsic size.
fn html_dimension(es: Es&, n: i64, attr: i64, fallback: i64) -> f64 {
    let value = attr_get(es, n, attr);
    if value < 0 { return fallback as f64; }
    let s = es.strs[value];
    var i = s.start;
    let end = s.start + s.len;
    while i < end && is_css_space(es.units[i]) { i += 1; }
    let negative = i < end && es.units[i] == 45;
    if negative || (i < end && es.units[i] == 43) { i += 1; }
    let first = i;
    var size: i64 = 0;
    while i < end && es.units[i] >= 48 && es.units[i] <= 57 {
        size = size * 10 + (es.units[i] as i64) - 48;
        if size > 2147483647 { return fallback as f64; }
        i += 1;
    }
    if i == first || (negative && size != 0) { return fallback as f64; }
    return size as f64;
}
// What kind of control or replaced element is n? 0 for ordinary elements.
fn control_kind(es: Es&, n: i64) -> i64 {
    let d = es.nodes[n];
    if d.ns == NS_VT && es.vt_shot_at.count > 0 && es.vt_shot_at.contains(n) { return CT_OTHER; }
    if d.ns != 0 { return 0; }
    if permission_control(d.name) { return CT_PERMISSION; }
    if d.name == A_IMG { return CT_IMG; }
    if d.name == A_INPUT_TAG {
        if input_type_is(es, n, "checkbox") { return CT_CHECK; }
        if input_type_is(es, n, "radio") { return CT_RADIO; }
        if input_type_is(es, n, "submit") || input_type_is(es, n, "button") || input_type_is(es, n, "reset") { return CT_BUTTON; }
        if input_type_is(es, n, "range") { return CT_RANGE; }
        if input_type_is(es, n, "file") { return CT_FILE; }
        if input_type_is(es, n, "color") { return CT_COLOR; }
        if input_type_is(es, n, "image") { return CT_IMG; }
        return CT_TEXT;
    }
    if d.name == A_TEXTAREA { return CT_AREA; }
    if d.name == A_SELECT { if list_rows(es, n) > 0 || base_control(es, n) { return 0; } return CT_SELECT; }
    if d.name == A_CANVAS || d.name == A_VIDEO || d.name == A_IFRAME || d.name == A_FRAME { return CT_OTHER; }
    if d.name == A_PROGRESS || d.name == A_METER { return CT_PROGRESS; }
    if d.name == A_EMBED { return CT_OTHER; }
    // An object with an active document or image is replaced content.
    // In fallback mode its children participate in ordinary layout.
    if d.name == A_OBJECT {
        if (d.state & 8192) != 0 { return CT_OTHER; }
        if (d.state & 16384) != 0 { return CT_IMG; }
    }
    return 0;
}
// A drawn mark in a line, before what's in box b.
fn mark_box(es: Es&, b: i64, st: i64, kind: i64) {
    let t = box_new(es, b, -1, st, BX_REPL);
    es.boxes[t].ctl = CT_MARK as u8;
    bx_set_mkind(es, t, kind);
    es.boxes[t].inl = true;
    es.boxes[t].anon = true;
}
// What date or time an input is for: 1 date, 2 time, 3 month, 4 week, 5 both; 0 none.
fn date_kind(es: Es&, n: i64) -> i64 {
    if n < 0 || es.nodes[n].name != A_INPUT_TAG { return 0; }
    if input_type_is(es, n, "date") { return 1; }
    if input_type_is(es, n, "time") { return 2; }
    if input_type_is(es, n, "month") { return 3; }
    if input_type_is(es, n, "week") { return 4; }
    if input_type_is(es, n, "datetime-local") { return 5; }
    return 0;
}
// Is something within a select?
fn in_select(es: const Es&, n: i64) -> bool {
    var up = es.nodes[n].parent;
    while up >= 0 && es.nodes[up].kind == NK_ELEMENT {
        if es.nodes[up].ns == 0 && es.nodes[up].name == A_SELECT { return true; }
        up = es.nodes[up].parent;
    }
    return false;
}
// How many rows a select that's shown as a list has; 0 when it isn't.
fn list_rows(es: Es&, n: i64) -> i64 {
    let size = attr_int(es, n, A_SIZE, 0);
    if size > 1 { return size; }
    if !attr_has(es, n, A_MULTIPLE) { return 0; }
    if size == 1 { return 0; }
    return 4;
}
// What a details element shows: its summary, or one made up for it, and what
// it opens.
recursive fn build_details(es: Es&, n: i64, pb: i64, st: i64) {
    let sum = details_summary(es, n);
    let inside = nd_picker(es, n);
    if sum >= 0 { build_node(es, sum, pb, st); }
    else if inside >= 0 { build_node(es, nd_picker(es, inside), pb, st); }
    if inside >= 0 { build_node(es, inside, pb, st); }
}
const MARK_IMAGE: i64 = -1;
const MARK_FALLBACK: i64 = -2;
const MARK_GAP: f64 = 7.0;
// An image marker is baseline-aligned. Use the same intrinsic size in
// the line box, the inside marker advance, and both painters.
fn marker_picture(es: Es&, st: i64, ms: i64) -> Pic, VTok, f64, f64 {
    let v = sv(es, st, X_LIST_STYLE_IMAGE);
    let at = es.vt.len;
    if v.k == CV_STR {
        let s = es.strs[v.s];
        css_tokens(es, s.start, s.start + s.len);
    }
    let tok = if es.vt.len > at { es.vt[at] } else { VTok { t: 0 } };
    let pic = pic_of(es, tok, true, ms, v.source);
    es.vt.resize(at);
    if pic.k == 0 { return pic, tok, 0.0, 0.0; }
    let dot = floor(face_asc(es, style_face(es, ms), s_fs(es, ms)) / 2.0);
    let z = st_zoom(es, st);
    let w = if pic.w > 0.0 { pic.w * z } else { dot };
    let h = if pic.h > 0.0 { pic.h * z } else { dot };
    return pic, tok, w, h;
}
// The mark before list item n: a box of its own when it's inside.
fn list_marker(es: Es&, n: i64, b: i64, st: i64, which: i64 = 0) {
    var ms: i64 = -1;
    if which == 0 { ms = st_marker(es, st); }
    else {
        let pe = if which == 1 { atom(es, "before::marker") } else { atom(es, "after::marker") };
        ms = style_pseudo(es, st, n, pe, false);
    }
    if ms < 0 { ms = st; }
    else { cnt_enter(es, n, ms, true, false); }
    var s = cnt_marker(es, st);
    if ms != st {
        let c = sv(es, ms, X_CONTENT);
        if c.k == CV_KW && c.s == W_NONE { return; }
        if c.k == CV_STR { s = css_content(es, ms, n); es.mark_kind = 0; }
    }
    if (ms == st || sv(es, ms, X_CONTENT).k != CV_STR) && sv(es, st, X_LIST_STYLE_IMAGE).k == CV_STR {
        let pic, _tok, _w, _h = marker_picture(es, st, ms);
        if pic.k != 0 { es.mark_kind = MARK_IMAGE; s = A_EMPTY; }
    }
    if s < 0 { return; }
    // A non-atomic inline has no block edge for an outside marker.
    if es.boxes[b].kind == BX_INLINE || s_kw(es, st, X_LIST_STYLE_POSITION) == W_INSIDE {
        if es.mark_kind != 0 {
            mark_box(es, b, ms, es.mark_kind);
            if es.mark_kind == MARK_IMAGE { bx_set_mst(es, es.boxes[b].last, st); }
            return;
        }
        // The marker is an isolated inline. Keep the suffix in the same
        // run so whitespace and bidi processing cannot absorb item text.
        let m = box_new(es, b, -1, ms, BX_INLINE);
        es.boxes[m].inl = true;
        es.boxes[m].anon = true;
        bx_set_mst(es, m, ms);
        let t = box_new(es, m, -1, ms, BX_TEXT);
        es.boxes[t].txt = s as i32;
        es.boxes[t].inl = true;
        es.boxes[t].anon = true;
        return;
    }
    bx_set_marker(es, b, s);
    bx_set_mkind(es, b, es.mark_kind);
    bx_set_mst(es, b, ms);
}

fn ws_collapses(es: const Es&, st: i64) -> bool { let w = s_kw(es, st, X_WHITE_SPACE); return w == W_NORMAL || w == W_NOWRAP || w == W_PRE_LINE || w == W_BREAKS_NOWRAP; }
// A form feed separates CSS tokens, but in document text or escaped
// generated content it needs its own visible glyph (CSS Text section 4).
fn is_text_space(c: i64) -> bool { return c == 32 || c == 9 || c == 10 || c == 13; }
fn white_text(es: const Es&, b: i64) -> bool {
    if es.boxes[b].kind != BX_TEXT { return false; }
    let s = box_span(es, b);
    for i in s.len { if !is_text_space(es.units[s.start + i] as i64) { return false; } }
    return true;
}
fn blank_text(es: const Es&, b: i64) -> bool {
    return es.boxes[b].kind == BX_TEXT && ws_collapses(es, es.boxes[b].st) && white_text(es, b);
}
// Is this text, and the text after it, nothing but white space?
fn white_run(es: const Es&, b0: i64) -> bool {
    var b = b0;
    while b >= 0 && es.boxes[b].kind == BX_TEXT {
        if !white_text(es, b) { return false; }
        b = es.boxes[b].next;
    }
    return true;
}
// Does an inline box hold a block-level box somewhere?
recursive fn holds_block(es: const Es&, b: i64) -> bool {
    var c = es.boxes[b].first;
    while c >= 0 {
        if es.boxes[c].out == 0 {
            if !es.boxes[c].inl { return true; }
            if es.boxes[c].kind == BX_INLINE && holds_block(es, c) { return true; }
        }
        c = es.boxes[c].next;
    }
    return false;
}
// A block interrupts an inline's line box. Splice it into the parent
// between two continuations, retaining the original node on both. During
// tree construction each parent is still open, so a nested split bubbles
// out naturally as its enclosing inline is finished.
fn split_inline(es: Es&, b: i64) -> bool {
    let q = es.boxes[b];
    let parent = q.parent;
    if q.anon || q.node < 0 || es.boxes[parent].last != b || q.ruby != 0 ||
        s_kw(es, q.st, X_TRANSFORM) != W_NONE { return false; }
    let position = s_kw(es, q.st, X_POSITION);
    if position != W_STATIC && position != W_RELATIVE { return false; }
    var c = q.first;
    var run = b;
    es.boxes[b].first = -1;
    es.boxes[b].last = -1;
    while c >= 0 {
        let next = es.boxes[c].next;
        if es.boxes[c].out == 0 && !es.boxes[c].inl {
            // The anonymous block spans the interrupted line. Its margins
            // still hit the enclosing inline (for example a link).
            let middle = box_new(es, parent, q.node, q.st, BX_BLOCK);
            es.boxes[middle].anon = true;
            box_append(es, middle, c);
            let tail = box_new(es, parent, q.node, q.st, BX_INLINE);
            es.boxes[tail].inl = true;
            bx_set_part(es, run, tail);
            run = tail;
        } else { box_append(es, run, c); }
        c = next;
    }
    return true;
}
// The anonymous block between two inline fragments represents the same
// element. Other anonymous wrappers only borrow a style for layout.
fn split_inline_owner(es: const Es&, b: i64) -> i64 {
    let q = es.boxes[b];
    if !q.anon || q.kind != BX_BLOCK || q.node < 0 { return -1; }
    let first = es.nodes[q.node].box;
    if first < 0 || es.boxes[first].kind != BX_INLINE || bx_part(es, first) < 0 { return -1; }
    return first;
}
fn split_edges(es: const Es&, b: i64) -> bool, bool {
    let q = es.boxes[b];
    if q.anon || q.node < 0 { return false, false; }
    let before = es.nodes[q.node].box != b && es.nodes[q.node].box >= 0 && bx_part(es, es.nodes[q.node].box) >= 0;
    let after = bx_part(es, b) >= 0;
    if (before || after) && is_rtl(es, b) { return after, before; }
    return before, after;
}
// Settle what kind of content a finished box has, wrapping stray children.
fn box_fixup(es: Es&, b: i64) {
    let k = es.boxes[b].kind;
    if es.has_math && k == BX_BLOCK && !es.boxes[b].anon && math_tag(es, b) == MG_CELL && is_cell(es, b) {
        // The contents of a cell are a row of their own.
        let row = box_new(es, -1, -1, es.boxes[b].st, BX_MATH);
        es.boxes[row].anon = true;
        math_children(es, b, row);
        return;
    }
    if lay_has_ruby && (k == BX_BLOCK || k == BX_INLINE) {
        if k == BX_BLOCK && ruby_in(es, b) { ruby_fixup(es, b, false); }
        else if !ruby_in(es, b) && !ruby_rtc(es, b) { ruby_fixup(es, b, true); }
    }
    if k == BX_BLOCK && !es.any_letter && pe_line < 0 {
        var any_tbl = false;
        var blk = false;
        var c = es.boxes[b].first;
        while c >= 0 {
            if !any_tbl && table_part(es, c) > 0 { any_tbl = true; }
            if es.boxes[c].out == 0 && !es.boxes[c].inl { blk = true; }
            c = es.boxes[c].next;
        }
        if any_tbl {
            wrap_parts(es, b);
            box_fixup_block(es, b);
            return;
        }
        if !blk { es.boxes[b].ifc = true; return; }
        wrap_runs(es, b, 0);
        return;
    }
    if k == BX_INLINE {
        var any_tbl = false;
        var has_blk = false;
        var c = es.boxes[b].first;
        while c >= 0 {
            if !any_tbl && table_part(es, c) > 0 { any_tbl = true; }
            if !has_blk && es.boxes[c].out == 0 && (!es.boxes[c].inl || (es.boxes[c].kind == BX_INLINE && holds_block(es, c))) { has_blk = true; }
            c = es.boxes[c].next;
        }
        if any_tbl {
            wrap_parts(es, b);
            has_blk = holds_block(es, b);
        }
        if has_blk && es.boxes[b].parent >= 0 {
            if split_inline(es, b) { return; }
            // Keep a containing block for positioned descendants.
            es.boxes[b].kind = BX_BLOCK as u8;
            es.boxes[b].inl = false;
            box_fixup_block(es, b);
        }
        else if lay_has_ruby && ruby_in(es, b) { ruby_fixup(es, b, false); }
        return;
    }
    if k == BX_BLOCK {
        wrap_parts(es, b);
        if es.any_letter { first_letter(es, b); }
        let fl_pe = atom(es, "first-line");
        if (pe_line >= 0 || dict_or(es.rule_pes, fl_pe, 0) != 0) && !es.boxes[b].anon && es.boxes[b].node >= 0 && es.boxes[b].st >= 0 &&
                es.nodes[es.boxes[b].node].style == es.boxes[b].st && math_token(es, b) == MG_ROW {
            let fst = st_first_line(es, es.boxes[b].st);
            if fst >= 0 {
                let ext = bx_ext_at(es, b);
                es.b_ext[ext].fl_st = fst as i32;
            }
        }
        box_fixup_block(es, b);
        let slot = es.boxes[b].ext;
        if slot >= 0 && es.b_ext[slot].fl_st >= 0 {
            let ps = es.b_ext[slot].fl_st;
            let st = es.boxes[b].st;
            var move_ruby = false;
            if lay_has_ruby {
                let position, _which = kept_of(es, ps, "ruby-position", "-webkit-ruby-position", "", false);
                move_ruby = position >= 0;
            }
            if move_ruby || s_fs(es, ps) != s_fs(es, st) || style_face(es, ps) != style_face(es, st) {
                first_line_children(es, b, ps);
            }
        }
        return;
    }
    if k == BX_MATH { math_children(es, b, b); return; }
    if k == BX_FLEX && !es.boxes[b].anon {
        let d = s_kw(es, es.boxes[b].st, X_DISPLAY);
        if d == W_WEBKIT_BOX || d == W_INLINE_WEBKIT_BOX { wrap_parts(es, b); wrap_runs(es, b, 0); return; }
    }
    if k == BX_FLEX || k == BX_GRID { wrap_runs(es, b, 1); order_children(es, b); return; }
    if k == BX_TABLE || k == BX_GROUP || k == BX_ROW { wrap_table(es, b, k); }
}
// Put the children of a flex or grid container in the order `order` gives.
fn order_children(es: Es&, b: i64) {
    var any = false;
    let mark = es.ktmp.len;
    var c = es.boxes[b].first;
    while c >= 0 { es.ktmp.push(c); if box_order(es, c) != 0.0 { any = true; } c = es.boxes[c].next; }
    if any {
        es.boxes[b].first = -1;
        es.boxes[b].last = -1;
        var from = -1.0e18;
        loop {
            var next = 1.0e18;
            for i in mark..es.ktmp.len { let o = box_order(es, es.ktmp[i]); if o > from && o < next { next = o; } }
            if next >= 1.0e18 { break; }
            for i in mark..es.ktmp.len { let k = es.ktmp[i]; if box_order(es, k) == next { box_append(es, b, k); } }
            from = next;
        }
    }
    es.ktmp.resize(mark);
}
// Only elements are laid out in a formula. Move those of b to `to`, and drop
// the text between them.
fn math_children(es: Es&, b: i64, to: i64) {
    var c = es.boxes[b].first;
    es.boxes[b].first = -1;
    es.boxes[b].last = -1;
    if to != b { box_append(es, b, to); }
    while c >= 0 {
        let next = es.boxes[c].next;
        es.boxes[c].next = -1;
        let n = es.boxes[c].node;
        if c != to && es.boxes[c].kind != BX_TEXT && n >= 0 && n != es.boxes[b].node { box_append(es, to, c); }
        c = next;
    }
}
fn box_order(es: const Es&, b: i64) -> f64 { if es.boxes[b].anon || es.boxes[b].kind == BX_TEXT { return 0.0; } return s_num(es, es.boxes[b].st, X_ORDER, 0.0); }
fn box_fixup_block(es: Es&, b: i64) {
    var blk = false;
    var c = es.boxes[b].first;
    while c >= 0 {
        if es.boxes[c].out == 0 && !es.boxes[c].inl { blk = true; break; }
        c = es.boxes[c].next;
    }
    if !blk { es.boxes[b].ifc = true; return; }
    wrap_runs(es, b, 0);
}
// Rebuild b's child list. mode 0: wrap inline runs of a block container in
// anonymous blocks; 1: wrap text of a flex/grid container.
fn wrap_runs(es: Es&, b: i64, mode: i64) {
    var c = es.boxes[b].first;
    es.boxes[b].first = -1;
    es.boxes[b].last = -1;
    var run: i64 = -1;
    while c >= 0 {
        let nx = es.boxes[c].next;
        es.boxes[c].next = -1;
        let out_ = es.boxes[c].out;
        var wrap = false;
        if mode == 0 { wrap = out_ == 0 && es.boxes[c].inl || out_ != 0 && run >= 0; }
        else { wrap = out_ == 0 && es.boxes[c].kind == BX_TEXT; }
        if !wrap { run = -1; box_append(es, b, c); c = nx; continue; }
        if run < 0 && (blank_text(es, c) || mode == 1 && white_run(es, c) && white_run(es, nx)) { c = nx; continue; }
        if run < 0 {
            run = box_new(es, b, -1, es.boxes[b].st, BX_BLOCK);
            es.boxes[run].anon = true;
        }
        box_append(es, run, c);
        es.boxes[run].ifc = true;
        c = nx;
    }
    if mode == 0 && in_columns(es, b) { split_column_blocks(es, b, b); }
}
// What part of a table a box is: 0 none, 1 cell, 2 row, 3 group, 4 caption, 5 columns.
fn table_part(es: const Es&, b: i64) -> i64 {
    let kind = es.boxes[b].kind;
    if es.boxes[b].out != 0 || es.boxes[b].anon && kind != BX_ROW || kind == BX_TEXT || kind == BX_REPL { return 0; }
    if legend_box(es, b) && es.boxes[b].parent >= 0 && is_el(es, es.boxes[es.boxes[b].parent].node, A_FIELDSET) { return 0; }
    if control_container(es, b) { return 0; }
    if kind == BX_ROW { return 2; }
    if kind == BX_GROUP { return 3; }
    if kind == BX_COL { return 5; }
    let st = es.boxes[b].st;
    let fl = layout_flags(es, st);
    if fl != 0 && (fl & LF_IS_TABLE_PART) == 0 { return 0; }
    let d = s_kw(es, st, X_DISPLAY);
    if d == W_TABLE_CELL { return 1; }
    if d == W_TABLE_CAPTION { return 4; }
    return 0;
}
// Is box c where it should be in a container of kind k (a table, group or row)?
fn table_fits(es: const Es&, c: i64, k: i64) -> bool {
    let p = table_part(es, c);
    if k == BX_ROW { return p == 1; }
    if k == BX_GROUP { return p == 2; }
    return p >= 2;
}
// What's first from c on that isn't white space.
fn past_blank(es: const Es&, c0: i32) -> i32 {
    var c = c0;
    while c >= 0 && white_text(es, c) { c = es.boxes[c].next; }
    return c;
}
// Give a table or a group rows, or a row cells: runs of children that aren't
// get one around them.
recursive fn wrap_table(es: Es&, b: i64, k: i64) {
    var c = es.boxes[b].first;
    es.boxes[b].first = -1;
    es.boxes[b].last = -1;
    var run: i64 = -1;
    while c >= 0 {
        let nx = es.boxes[c].next;
        // Only discard whitespace bounded by proper table children or
        // the container edges. Inline content takes its surrounding
        // whitespace into the anonymous cell, where white-space applies.
        if run < 0 && white_text(es, c) {
            let q = past_blank(es, nx);
            if q < 0 || table_fits(es, q, k) { c = q; continue; }
        }
        es.boxes[c].next = -1;
        if table_fits(es, c, k) {
            if run >= 0 { wrap_end(es, run); }
            run = -1;
            box_append(es, b, c);
        }
        else {
            if run < 0 {
                var kind = BX_ROW;
                if k == BX_ROW { kind = BX_BLOCK; }
                run = box_new(es, b, -1, es.boxes[b].st, kind);
                es.boxes[run].anon = true;
            }
            box_append(es, run, c);
        }
        c = nx;
    }
    if run >= 0 { wrap_end(es, run); }
}
recursive fn wrap_end(es: Es&, run: i64) {
    if es.boxes[run].kind == BX_ROW { wrap_table(es, run, BX_ROW); return; }
    if es.boxes[run].kind == BX_TABLE { wrap_table(es, run, BX_TABLE); return; }
    wrap_parts(es, run);
    box_fixup_block(es, run);
}
// Put a table around the parts of one that are in a block or an inline box.
recursive fn wrap_parts(es: Es&, b: i64) {
    var any = false;
    var c = es.boxes[b].first;
    while c >= 0 { if table_part(es, c) > 0 { any = true; } c = es.boxes[c].next; }
    if !any { return; }
    c = es.boxes[b].first;
    es.boxes[b].first = -1;
    es.boxes[b].last = -1;
    var run: i64 = -1;
    while c >= 0 {
        let nx = es.boxes[c].next;
        if run >= 0 && white_text(es, c) {
            let q = past_blank(es, nx);
            if q >= 0 && table_part(es, q) > 0 { c = q; continue; }
        }
        es.boxes[c].next = -1;
        if table_part(es, c) == 0 {
            if run >= 0 { wrap_end(es, run); }
            run = -1;
            box_append(es, b, c);
        } else {
            if run < 0 {
                run = box_new(es, b, -1, es.boxes[b].st, BX_TABLE);
                es.boxes[run].anon = true;
                // Only the wrapper participates in the inline flow,
                // including inside ruby. Cells still paint as table parts.
                es.boxes[run].inl = es.boxes[b].kind == BX_INLINE;
            }
            box_append(es, run, c);
        }
        c = nx;
    }
    if run >= 0 { wrap_end(es, run); }
}
fn box_append(es: Es&, p: i64, c: i64) {
    es.boxes[c].parent = p as i32;
    es.boxes[c].next = -1;
    let l = es.boxes[p].last;
    if l >= 0 { es.boxes[l].next = c as i32; } else { es.boxes[p].first = c as i32; }
    es.boxes[p].last = c as i32;
}
fn is_cell(es: const Es&, b: i64) -> bool {
    if es.boxes[b].anon || es.boxes[b].kind == BX_TEXT { return false; }
    let st = es.boxes[b].st;
    let fl = layout_flags(es, st);
    if fl != 0 && (fl & LF_IS_CELL) == 0 { return false; }
    return s_kw(es, st, X_DISPLAY) == W_TABLE_CELL && !control_container(es, b) && !is_legend(es, b);
}
fn is_caption(es: const Es&, b: i64) -> bool {
    if es.boxes[b].anon || es.boxes[b].kind == BX_TEXT { return false; }
    let st = es.boxes[b].st;
    let fl = layout_flags(es, st);
    if fl != 0 && (fl & LF_IS_TABLE_PART) == 0 { return false; }
    return s_kw(es, st, X_DISPLAY) == W_TABLE_CAPTION;
}

// ---------------------------------------------------------------- sizing
// Margins, borders and padding of b; percentages are of cbw.
fn box_edges(es: Es&, b: i64, cbw: f64) {
    if es.boxes[b].st < 0 { return; }
    if es.boxes[b].anon {
        if es.boxes[b].kind == BX_TABLE && s_kw(es, es.boxes[b].st, X_BORDER_COLLAPSE) == W_COLLAPSE { table_box_edges(es, b); }
        return;
    }
    let st = es.boxes[b].st;
    let k = es.boxes[b].kind;
    if k == BX_ROW || k == BX_GROUP || k == BX_COL { return; }
    // Base and annotation containers group one level. The individual
    // bases and annotations inside them supply its box edges.
    if lay_has_ruby && (s_kw(es, st, X_DISPLAY) == W_RUBY_BASE_CONTAINER ||
                         s_kw(es, st, X_DISPLAY) == W_RUBY_TEXT_CONTAINER) && !control_container(es, b) && !is_legend(es, b) { return; }
    let fl = layout_flags(es, st);
    if (fl & LF_ZERO_EDGES) != 0 && k != BX_TABLE {
        let leg = bx_leg(es, b);
        if es.boxes[b].edges >= 0 {
            let e = es.boxes[b].edges;
            es.b_edges[e] = BoxEdges { bt: leg };
        } else if leg != 0.0 {
            bx_set_bt(es, b, leg);
        }
        return;
    }
    var mt = s_len(es, st, X_MARGIN_TOP, cbw); var mr = s_len(es, st, X_MARGIN_RIGHT, cbw);
    var mb = s_len(es, st, X_MARGIN_BOTTOM, cbw); var ml = s_len(es, st, X_MARGIN_LEFT, cbw);
    if is_cell(es, b) { mt = 0.0; mr = 0.0; mb = 0.0; ml = 0.0; }
    let pt = max(0.0, s_len(es, st, X_PADDING_TOP, cbw)); let pr = max(0.0, s_len(es, st, X_PADDING_RIGHT, cbw));
    let pb = max(0.0, s_len(es, st, X_PADDING_BOTTOM, cbw)); let pl = max(0.0, s_len(es, st, X_PADDING_LEFT, cbw));
    let leg = bx_leg(es, b);
    let bt = s_px(es, st, X_BORDER_TOP_WIDTH) + leg; let br = s_px(es, st, X_BORDER_RIGHT_WIDTH);
    let bb = s_px(es, st, X_BORDER_BOTTOM_WIDTH); let bl = s_px(es, st, X_BORDER_LEFT_WIDTH);
    let any = mt != 0.0 || mr != 0.0 || mb != 0.0 || ml != 0.0 ||
        pt != 0.0 || pr != 0.0 || pb != 0.0 || pl != 0.0 ||
        bt != 0.0 || br != 0.0 || bb != 0.0 || bl != 0.0;
    if any || es.boxes[b].edges >= 0 {
        let e = bx_edges_at(es, b);
        // Intrinsic widths include padding. A percentage can change
        // once a grid area supplies the final containing block width.
        if pl + pr != es.b_edges[e].pl + es.b_edges[e].pr &&
            (s_pct(es, st, X_PADDING_LEFT) || s_pct(es, st, X_PADDING_RIGHT)) {
            bx_set_imin(es, b, -1.0);
        }
        es.b_edges[e] = BoxEdges { mt: mt, mr: mr, mb: mb, ml: ml, pt: pt, pr: pr, pb: pb, pl: pl, bt: bt, br: br, bb: bb, bl: bl };
        if es.axis_lr && es.axis_box >= 0 && starts_apart(es, b) { flip_inline_edges(es, b); }
        if k == BX_BLOCK && es.boxes[b].ext >= 0 {
            let resume = es.b_ext[es.boxes[b].ext].column_used >= 0.0;
            let more = bx_part(es, b) >= 0;
            if resume { es.b_edges[e].mt = 0.0; }
            if more { es.b_edges[e].mb = 0.0; }
            if (resume || more) && !column_clone(es, st) {
                if resume { es.b_edges[e].pt = 0.0; es.b_edges[e].bt = 0.0; }
                if more { es.b_edges[e].pb = 0.0; es.b_edges[e].bb = 0.0; }
            }
        }
    }
    if k == BX_TABLE && s_kw(es, st, X_BORDER_COLLAPSE) == W_COLLAPSE { table_box_edges(es, b); }
}
fn hedge(es: const Es&, b: i64) -> f64 {
    let e = es.boxes[b].edges;
    if e < 0 { return 0.0; }
    let x = es.b_edges[e];
    return x.pl + x.pr + x.bl + x.br;
}
fn vedge(es: const Es&, b: i64) -> f64 {
    let e = es.boxes[b].edges;
    if e < 0 { return 0.0; }
    let x = es.b_edges[e];
    return x.pt + x.pb + x.bt + x.bb;
}
fn border_sized(es: const Es&, b: i64) -> bool { return s_kw(es, es.boxes[b].st, X_BOX_SIZING) == W_BORDER_BOX; }
// An intrinsic basis comes from layout as a border box. The size keyword
// and the calculation both refer to the sizing box selected by box-sizing.
fn sized_box(es: Es&, b: i64, v: CVal, size: f64, edge: f64, cb: f64) -> f64 {
    let extra = if border_sized(es, b) { 0.0 } else { edge };
    let result = css_size_used(es, es.boxes[b].st, v, max(0.0, size - extra), cb);
    return max(edge, result + extra);
}
fn size_intrinsic(k: i64) -> bool {
    return k == W_MIN_CONTENT || k == W_MAX_CONTENT || k == W_FIT_CONTENT || k == SIZE_CONTENT;
}
recursive fn sized_width(es: Es&, b: i64, p: i64, v: CVal, cbw: f64) -> f64 {
    let k = v.b as i64;
    let x = es.boxes[b];
    let edge = hedge(es, b);
    if k == SIZE_PERCENT && cbw < 0.0 { return -1.0; }
    if k == SIZE_ANY || k == SIZE_LENGTH || k == SIZE_PERCENT { return sized_box(es, b, v, 0.0, edge, cbw); }
    // During intrinsic measurement both contributions are evaluated
    // together once the children's minimum and maximum are known.
    if cbw < 0.0 { return -1.0; }
    let avail = cbw - bx_ml(es, b) - bx_mr(es, b);
    var size = -1.0;
    if k == W_STRETCH { size = max(edge, fill_width(es, b, cbw)); }
    if k == W_AUTO {
        let in_row = x.parent >= 0 && es.boxes[x.parent].kind == BX_FLEX && flex_is_row(es, x.parent);
        let ratio = (layout_flags(es, x.st) & LF_NO_ASPECT) == 0;
        if p == X_MIN_WIDTH {
            size = edge;
            if (in_row || ratio) && !scrolls(es, b, X_OVERFLOW_X) {
                let min_w, _max_w = intrinsic_free(es, b);
                size = min_w;
                let spec = width_prop(es, b, X_WIDTH, cbw);
                if spec >= 0.0 { size = min(size, spec); }
            }
        }
        else if p == X_FLEX_BASIS {
            size = width_prop(es, b, X_WIDTH, cbw);
            if size < 0.0 { size = width_keyword(es, b, avail); }
        } else if x.out >= 3 {
            if !s_auto(es, x.st, X_LEFT) && !s_auto(es, x.st, X_RIGHT) {
                size = max(edge, avail - s_len(es, x.st, X_LEFT, cbw) - s_len(es, x.st, X_RIGHT, cbw));
            }
        } else if x.kind != BX_REPL {
            if ratio { size = ratio_width(es, b, es.ih); }
            if size < 0.0 && !x.inl && x.out == 0 && x.kind != BX_TABLE && !in_row { size = max(edge, avail); }
        }
    }
    if size < 0.0 {
        if x.kind == BX_REPL { size = replaced_least(es, b, es.ih); }
        else {
            let lo, hi = intrinsic_free(es, b);
            if k == W_MIN_CONTENT { size = lo; }
            else if k == W_MAX_CONTENT || k == SIZE_CONTENT ||
                    k == W_AUTO && (p == X_FLEX_BASIS || x.parent >= 0 && es.boxes[x.parent].kind == BX_FLEX && flex_is_row(es, x.parent)) { size = hi; }
            else { size = min(hi, max(lo, avail)); }
        }
    }
    return sized_box(es, b, v, size, edge, cbw);
}
// A width property as a border-box width; -1 when auto.
recursive fn width_prop(es: Es&, b: i64, p: i64, cbw: f64) -> f64 {
    if es.boxes[b].anon || es.boxes[b].ctl == CT_ALT_INLINE { return -1.0; }
    let st = es.boxes[b].st;
    let v = sv(es, st, p);
    if es.boxes[b].ctl == CT_PERMISSION && (p == X_MIN_WIDTH || p == X_MAX_WIDTH) {
        let w = permission_width(es, es.boxes[b].node, st);
        let limit = if v.k == CV_LEN { s_len(es, st, p, cbw) } else if p == X_MIN_WIDTH { w } else { 3.0 * w };
        return hedge(es, b) + min(3.0 * w, max(w, limit));
    }
    if v.k == CV_SIZE { return sized_width(es, b, p, v, cbw); }
    if s_auto(es, st, p) { return -1.0; }
    if s_pct(es, st, p) && cbw < 0.0 { return -1.0; }
    var w = s_len(es, st, p, cbw);
    let e = hedge(es, b);
    if border_sized(es, b) { return max(w, e); }
    return max(w, 0.0) + e;
}
fn fills_up(k: i64) -> bool { return k == W_STRETCH || k == W_FILL_AVAILABLE; }
// Whether the size p of a style, X_WIDTH or X_HEIGHT, or its limits are as
// large as the space there is.
fn fills_axis(es: const Es&, st: i64, p: i64) -> bool {
    for i in 3 {
        let v = sv(es, st, p + i * 2);
        if v.k == CV_SIZE && v.b as i64 == W_STRETCH || v.k == CV_KW && fills_up(v.s) { return true; }
    }
    return false;
}
// The border-box size with which b fills the space it is given. An
// absolutely positioned box fills what its insets leave.
fn fill_width(es: const Es&, b: i64, cbw: f64) -> f64 {
    if es.fill_box == b { return max(es.fill_w, hedge(es, b)); }
    return max(cbw - bx_ml(es, b) - bx_mr(es, b), hedge(es, b));
}
// A margin that may collapse through the containing block's edge takes no
// space inside it, whether or not anything there keeps it from collapsing.
fn fill_height(es: const Es&, b: i64, cbh: f64) -> f64 {
    let e = sizing_vedge(es, b);
    if es.fill_box == b && es.fill_h >= 0.0 { return max(es.fill_h, e); }
    var above = bx_mt(es, b);
    var below = bx_mb(es, b);
    if es.boxes[b].out == 0 && !es.boxes[b].inl {
        var p = es.boxes[b].parent;
        while p >= 0 && es.boxes[p].kind == BX_BLOCK && !es.boxes[p].inl &&
                (es.boxes[p].anon && !is_bfc(es, p, true) || !es.boxes[p].anon && s_kw(es, es.boxes[p].st, X_DISPLAY) == W_INLINE) { p = es.boxes[p].parent; }
        if p >= 0 && !is_bfc(es, p, true) {
            // A box laid out on its own axes can run against its parent.
            let against = es.axis_box >= 0 && es.boxes[p].st >= 0 && (writing_axis(aligned_mode(es, p)) > 0) != es.axis_lr;
            let open_t = bx_bt(es, p) + bx_pt(es, p) == 0.0;
            let open_b = bx_bb(es, p) + bx_pb(es, p) == 0.0;
            if if against { open_b } else { open_t } { above = 0.0; }
            if if against { open_t } else { open_b } { below = 0.0; }
        }
    }
    return max(cbh - above - below, e);
}
// A legend displaces the content origin, but is not part of the
// authored border. Its space comes out of a definite content height.
fn sizing_vedge(es: const Es&, b: i64) -> f64 {
    return vedge(es, b) - bx_leg(es, b);
}
// A list box reserves the tallest visible option's row for every slot.
// Measure each option before multiplying, so fractional pixels do not
// accumulate across rows. The group's own height includes all its rows.
recursive fn list_row_height(es: Es&, b: i64) -> f64 {
    var row = -1.0;
    var c = es.boxes[b].first;
    while c >= 0 {
        let n = es.boxes[c].node;
        if is_el(es, n, A_OPTION) && !es.boxes[c].anon {
            box_edges(es, c, 0.0);
            var h = height_prop(es, c, X_HEIGHT, -1.0);
            if h < 0.0 { h = line_height(es, es.boxes[c].st) + vedge(es, c); }
            row = max(row, clamp_h(es, c, h, -1.0));
        } else if es.boxes[c].first >= 0 && !is_el(es, n, A_SELECT) {
            // Options can be wrapped in ordinary elements as well as optgroups.
            row = max(row, list_row_height(es, c));
        }
        c = es.boxes[c].next;
    }
    return row;
}
recursive fn height_prop(es: Es&, b: i64, p: i64, cbh: f64) -> f64 {
    if es.boxes[b].anon || es.boxes[b].ctl == CT_ALT_INLINE || p == X_MIN_HEIGHT && is_cell(es, b) { return -1.0; }
    let st = es.boxes[b].st;
    let v = sv(es, st, p);
    if v.k == CV_SIZE {
        let k = v.b as i64;
        let e = sizing_vedge(es, b);
        if k == SIZE_PERCENT && cbh < 0.0 { es.pct_miss += 1; return -1.0; }
        var basis = 0.0;
        if k == W_STRETCH {
            if cbh < 0.0 { es.pct_miss += 1; return -1.0; }
            basis = fill_height(es, b, cbh);
        } else if k == W_AUTO || size_intrinsic(k) {
            if es.boxes[b].kind != BX_REPL { return -1.0; }
            let _nw, nh = natural_size(es, b);
            basis = nh + e;
        }
        return sized_box(es, b, v, basis, e, cbh);
    }
    if s_auto(es, st, p) {
        // The size attribute sets a list box's natural height. It is
        // not an authored height overriding a contained content size.
        if p == X_HEIGHT && is_el(es, es.boxes[b].node, A_SELECT) && base_control(es, es.boxes[b].node) && es.nodes[es.boxes[b].node].style == st && list_rows(es, es.boxes[b].node) > 0 {
            // Rows as tall as an option is at least.
            return max(24.0 * st_zoom(es, st), line_height(es, st)) * (list_rows(es, es.boxes[b].node) as f64) + vedge(es, b);
        }
        if p == X_HEIGHT && is_el(es, es.boxes[b].node, A_SELECT) && es.boxes[b].kind != BX_REPL && writing_axis(s_kw(es, st, X_WRITING_MODE)) == 0 {
            let rows = list_rows(es, es.boxes[b].node);
            if rows > 0 && !base_control(es, es.boxes[b].node) {
                let contained = sizeless(es, b) & 2 != 0;
                if contained && contained_length(es, b, true) >= 0.0 { return -1.0; }
                var row = if contained { -1.0 } else { list_row_height(es, b) };
                if row < 0.0 {
                    // With no option contribution, the font's ascent and
                    // descent still reserve one line plus the row separator.
                    let f = style_face(es, st);
                    let fs = s_fs(es, st);
                    row = face_asc(es, f, fs) + face_desc(es, f, fs) + st_zoom(es, st);
                }
                return row * (rows as f64) + vedge(es, b);
            }
        }
        if p >= X_HEIGHT && fills_up(s_kw(es, st, p)) && (p == X_HEIGHT || p == X_MIN_HEIGHT || p == X_MAX_HEIGHT) {
            var pb = es.boxes[b].parent;
            while pb >= 0 && es.boxes[pb].anon { pb = es.boxes[pb].parent; }
            if cbh < 0.0 || pb >= 0 && es.boxes[pb].quirk_h && !quirk_body(es, pb) { es.pct_miss += 1; return -1.0; }
            return fill_height(es, b, cbh);
        }
        return -1.0;
    }
    if s_pct(es, st, p) {
        var pb = es.boxes[b].parent;
        while pb >= 0 && es.boxes[pb].anon { pb = es.boxes[pb].parent; }
        let vp = sv(es, st, p);
        let pure_pct = vp.k == CV_LEN && vp.a == 0.0;
        // Without a height to be a share of, a minimum keeps its fixed part.
        if cbh < 0.0 && p == X_MIN_HEIGHT && vp.k == CV_LEN && vp.a > 0.0 && es.boxes[b].kind != BX_REPL {
            es.pct_miss += 1;
            return if border_sized(es, b) { max(vp.a, sizing_vedge(es, b)) } else { vp.a + sizing_vedge(es, b) };
        }
        if cbh < 0.0 || (es.boxes[b].out == 0 && !pure_pct && pb >= 0 && es.boxes[pb].quirk_h) { es.pct_miss += 1; return -1.0; }
    }
    var h = s_len(es, st, p, cbh);
    let e = sizing_vedge(es, b);
    if border_sized(es, b) { return max(h, e); }
    return max(h, 0.0) + e;
}
// What b's contents make its width, whatever it's given.
recursive fn intrinsic_free(es: Es&, b: i64) -> f64, f64 {
    let was = es.free_box;
    es.free_box = b;
    let lo, hi = intrinsic(es, b);
    es.free_box = was;
    return lo, hi;
}
// What a width of min-content and one of max-content are: with a ratio, both
// come from the height.
recursive fn content_widths(es: Es&, b: i64, ih: f64) -> f64, f64 {
    let by = if es.boxes[b].kind == BX_REPL { -1.0 } else { ratio_width(es, b, ih) };
    if by >= 0.0 { return by, by; }
    let lo, hi = intrinsic_free(es, b);
    return lo, hi;
}
// What an intrinsic keyword makes of min-width or max-width.
recursive fn width_limit(es: Es&, b: i64, k: i64, cbw: f64) -> f64 {
    let lo, hi = intrinsic_free(es, b);
    if k == W_MIN_CONTENT { return lo; }
    if k == W_FIT_CONTENT && cbw >= 0.0 { return min(hi, max(lo, cbw - bx_ml(es, b) - bx_mr(es, b))); }
    return hi;
}
// The same for a picture, or -1 for one that is only a ratio and so has no
// content size to be limited by. Its height goes through the ratio.
recursive fn picture_limit(es: Es&, b: i64, k: i64, cbw: f64) -> f64 {
    let ratio, border = preferred_ratio(es, b);
    if ratio > 0.0 {
        let h = height_prop(es, b, X_HEIGHT, es.ih);
        if h >= 0.0 { return ratio_inline(es, b, h, ratio, border); }
        if ratio_only(es, b) { return -1.0; }
    }
    return width_limit(es, b, k, cbw);
}
recursive fn clamp_w(es: Es&, b: i64, w0: f64, cbw: f64) -> f64 {
    if es.boxes[b].anon || (layout_flags(es, es.boxes[b].st) & LF_NO_CLAMP_W) != 0 { return max(w0, hedge(es, b)); }
    var w = w0;
    let picture = es.boxes[b].kind == BX_REPL;
    let mx = width_prop(es, b, X_MAX_WIDTH, cbw);
    if mx >= 0.0 { w = min(w, mx); }
    else {
        let k = s_kw(es, es.boxes[b].st, X_MAX_WIDTH);
        if fills_up(k) && cbw >= 0.0 { w = min(w, fill_width(es, b, cbw)); }
        if size_intrinsic(k) {
            let by = if picture { picture_limit(es, b, k, cbw) } else { ratio_width(es, b, es.ih) };
            if by >= 0.0 { w = min(w, by); }
            else if !picture { w = min(w, width_limit(es, b, k, cbw)); }
        }
    }
    let mn = width_prop(es, b, X_MIN_WIDTH, cbw);
    if mn >= 0.0 { w = max(w, mn); }
    else {
        let k = s_kw(es, es.boxes[b].st, X_MIN_WIDTH);
        if fills_up(k) && cbw >= 0.0 { w = max(w, fill_width(es, b, cbw)); }
        if size_intrinsic(k) {
            let by = if picture { picture_limit(es, b, k, cbw) } else { ratio_width(es, b, es.ih) };
            if by >= 0.0 { w = max(w, by); }
            else if !picture { w = max(w, width_limit(es, b, k, cbw)); }
        }
    }
    return max(w, hedge(es, b));
}
fn clamp_h(es: Es&, b: i64, h0: f64, cbh: f64, bw: f64 = -1.0) -> f64 {
    var edges = vedge(es, b);
    let leg = bx_leg(es, b);
    if leg > 0.0 && sizeless(es, b) & 2 != 0 { edges -= leg; }
    if es.boxes[b].anon || (layout_flags(es, es.boxes[b].st) & LF_NO_CLAMP_H) != 0 { return max(h0, edges); }
    var h = h0;
    var mx = height_prop(es, b, X_MAX_HEIGHT, cbh);
    var mn = height_prop(es, b, X_MIN_HEIGHT, cbh);
    if es.boxes[b].kind == BX_REPL {
        let st = es.boxes[b].st;
        let intrinsic_max = size_intrinsic(s_kw(es, st, X_MAX_HEIGHT));
        let intrinsic_min = size_intrinsic(s_kw(es, st, X_MIN_HEIGHT));
        if intrinsic_max || intrinsic_min {
            // Intrinsic block constraints depend on the resolved inline
            // size. During intrinsic width measurement use natural width.
            let r, border = preferred_ratio(es, b);
            let nw, nh = natural_size(es, b);
            let width = if bw >= 0.0 { bw } else { nw + hedge(es, b) };
            let limit = if r > 0.0 { ratio_block(es, b, width, r, border) } else { nh + edges };
            if intrinsic_max { mx = limit; }
            if intrinsic_min { mn = limit; }
        }
    }
    if mx >= 0.0 { h = min(h, mx); }
    if mn >= 0.0 { h = max(h, mn); }
    return max(h, edges);
}
// A percentage min/max can set the auto-repeat count even for
// intrinsic widths. Use the full containing block width. Keep measurements
// with that basis out of the ordinary cache and restore any outer grid.
recursive fn intrinsic_for_width(es: Es&, b: i64, cbw: f64) -> f64, f64 {
    let x = es.boxes[b];
    if x.kind != BX_GRID || cbw < 0.0 || (!s_pct(es, x.st, X_MIN_WIDTH) && !s_pct(es, x.st, X_MAX_WIDTH)) {
        return intrinsic(es, b);
    }
    let prev = es.grid_of;
    let basis = es.grid_in;
    bx_set_imin(es, b, -1.0);
    es.grid_of = b; es.grid_in = cbw;
    let lo, hi = intrinsic(es, b);
    es.grid_of = prev; es.grid_in = basis;
    bx_set_imin(es, b, -1.0);
    return lo, hi;
}
// Width by keyword (min-content and friends); -1 when not one.
recursive fn width_keyword(es: Es&, b: i64, avail: f64, cbw: f64 = -1.0) -> f64 {
    if es.boxes[b].anon { return -1.0; }
    let k = s_kw(es, es.boxes[b].st, X_WIDTH);
    if fills_up(k) && avail >= 0.0 { return max(avail, hedge(es, b)); }
    if k != W_MIN_CONTENT && k != W_MAX_CONTENT && k != W_FIT_CONTENT { return -1.0; }
    if avail >= 0.0 && aspect_of(es, b) > 0.0 && ratio_only(es, b) && height_prop(es, b, X_HEIGHT, es.ih) < 0.0 { return -1.0; }
    let lo, hi = intrinsic_for_width(es, b, cbw);
    if k == W_MIN_CONTENT { return lo; }
    if k == W_MAX_CONTENT { return hi; }
    return min(hi, max(lo, avail));
}
// Border-box width of an in-flow block in a containing block cbw wide;
// resolves auto margins.
// A table with more than all of itself to share out is as wide as it can be.
fn endless_table(es: const Es&, b: i64) -> bool { return es.boxes[b].kind == BX_TABLE && bx_tbl(es, b) >= 0 && es.tinfo[bx_tbl(es, b)].endless; }
recursive fn block_width(es: Es&, b: i64, cbw: f64) -> f64 {
    let kind = es.boxes[b].kind;
    if es.boxes[b].anon {
        if kind != BX_TABLE { return cbw; }
        let lo, hi = intrinsic(es, b);
        if endless_table(es, b) { return max(lo, cbw); }
        return min(hi, max(lo, cbw));
    }
    // A frameset takes the viewport width at layout time, without forcing
    // its ancestors (in particular, table columns) to that intrinsic width.
    if kind == BX_BLOCK && node_code(es, es.boxes[b].node) == HT_FRAMESET { return es.vw; }
    let ml = bx_ml(es, b);
    let mr = bx_mr(es, b);
    if kind == BX_BLOCK && (layout_flags(es, es.boxes[b].st) & LF_FIXED_BLOCK_OK) != 0 && !is_el(es, es.boxes[b].node, A_BUTTON) { return fill_width(es, b, cbw); }
    let avail = if es.fill_box == b { es.fill_w } else { cbw - ml - mr };
    var w = width_prop(es, b, X_WIDTH, cbw);
    if w < 0.0 { w = width_keyword(es, b, avail, cbw); }
    if w < 0.0 && kind == BX_REPL { w = replaced_width(es, b, cbw); }
    // Block-level buttons and selects still use fit-content for auto width.
    if w < 0.0 && (is_el(es, es.boxes[b].node, A_SELECT) && !base_control(es, es.boxes[b].node) || is_el(es, es.boxes[b].node, A_BUTTON)) {
        w = fit_width(es, b, cbw, avail);
    }
    if w < 0.0 { w = ratio_width(es, b, es.ih); }
    if w < 0.0 && kind == BX_TABLE { let lo, hi = intrinsic(es, b); w = min(hi, max(lo, avail)); if endless_table(es, b) { w = max(lo, avail); } }
    if w < 0.0 && vertical_context(es, b) { w = vertical_size(es, b, -1.0, -1.0, es.ih); }
    let auto_w = w < 0.0;
    if auto_w {
        w = avail;
        if kind != BX_REPL && (layout_flags(es, es.boxes[b].st) & LF_NO_ASPECT) == 0 {
            let r, border = preferred_ratio(es, b);
            if r > 0.0 { w = ratio_width_limits(es, b, w, es.ih, r, border); }
        }
    }
    w = clamp_w(es, b, w, cbw);
    if kind == BX_TABLE && !vertical_context(es, b) { w = max(w, table_least(es, b)); }
    if auto_w && w >= avail - 0.001 || es.fill_box == b { return w; }
    let st = es.boxes[b].st;
    let la = s_kw(es, st, X_MARGIN_LEFT) == W_AUTO;
    let ra = s_kw(es, st, X_MARGIN_RIGHT) == W_AUTO;
    let room = cbw - w - ml - mr;
    if room > 0.0 {
        let parent = es.boxes[b].parent;
        if la && ra { bx_set_ml(es, b, room / 2.0); bx_set_mr(es, b, room / 2.0); }
        else if la { bx_set_ml(es, b, room); }
        else if ra { bx_set_mr(es, b, room); }
        else if parent >= 0 && es.boxes[parent].st >= 0 {
            let align = s_kw(es, es.boxes[parent].st, X_TEXT_ALIGN);
            if align == W_WEBKIT_CENTER { bx_set_ml(es, b, room / 2.0); }
            else if align == W_WEBKIT_RIGHT { bx_set_ml(es, b, room); }
        }
    }
    return w;
}
// The border-box width that a box's height gives it by its aspect ratio, or -1.
recursive fn ratio_width(es: Es&, b: i64, cbh: f64) -> f64 {
    if es.boxes[b].anon { return -1.0; }
    if es.boxes[b].kind != BX_REPL && (layout_flags(es, es.boxes[b].st) & LF_NO_ASPECT) != 0 { return -1.0; }
    let h0 = height_prop(es, b, X_HEIGHT, cbh);
    if h0 < 0.0 { return -1.0; }
    let r, border = preferred_ratio(es, b);
    if r <= 0.0 { return -1.0; }
    let transferred = ratio_inline(es, b, clamp_h(es, b, h0, cbh), r, border);
    return ratio_min_width(es, b, transferred);
}
recursive fn ratio_min_width(es: Es&, b: i64, w: f64) -> f64 {
    let x = es.boxes[b];
    if x.kind == BX_REPL || s_kw(es, x.st, X_MIN_WIDTH) != W_AUTO || scrolls(es, b, X_OVERFLOW_X) || (sizeless(es, b) & 1) != 0 { return w; }
    let ih = es.ih;
    let least, _most = intrinsic_content(es, b);
    es.ih = ih;
    return max(w, least + hedge(es, b));
}
// Transfer definite block limits before clamping to inline limits.
recursive fn ratio_width_limits(es: Es&, b: i64, w: f64, cbh: f64, r: f64, border: bool) -> f64 {
    let hi = height_prop(es, b, X_MAX_HEIGHT, cbh);
    let lo = height_prop(es, b, X_MIN_HEIGHT, cbh);
    var size = w;
    if hi >= 0.0 { size = min(size, ratio_inline(es, b, hi, r, border)); }
    if lo >= 0.0 { size = max(size, ratio_inline(es, b, lo, r, border)); }
    return size;
}
fn transfer_width(es: Es&, b: i64, h: f64, r: f64) -> f64 {
    if border_sized(es, b) {
        let _r, border = preferred_ratio(es, b);
        return ratio_inline(es, b, h, r, border);
    }
    return ratio_inline(es, b, h, r, false);
}
fn ratio_inline(es: const Es&, b: i64, h: f64, r: f64, border: bool) -> f64 {
    if border { return max(h * r, hedge(es, b)); }
    return max(0.0, h - vedge(es, b)) * r + hedge(es, b);
}
fn ratio_block(es: const Es&, b: i64, w: f64, r: f64, border: bool) -> f64 {
    if border { return max(vedge(es, b), w / r); }
    return max(0.0, w - hedge(es, b)) / r + vedge(es, b);
}
// Border-box width for shrink-to-fit boxes.
recursive fn fit_width(es: Es&, b: i64, cbw: f64, avail: f64) -> f64 {
    var w = width_prop(es, b, X_WIDTH, cbw);
    if w < 0.0 { w = width_keyword(es, b, avail, cbw); }
    if w < 0.0 && es.boxes[b].kind == BX_REPL {
        let box = es.fill_box;
        let was = es.fill_w;
        let old_h = es.fill_h;
        es.fill_box = b;
        es.fill_w = avail;
        es.fill_h = -1.0;
        w = replaced_width(es, b, cbw);
        es.fill_box = box;
        es.fill_w = was;
        es.fill_h = old_h;
    }
    if w < 0.0 { w = ratio_width(es, b, es.ih); }
    if w < 0.0 {
        let lo, hi = intrinsic_for_width(es, b, cbw);
        w = min(hi, max(lo, avail));
        if es.boxes[b].kind == BX_GRID && s_kw(es, es.boxes[b].st, X_WIDTH) == W_AUTO {
            let ratio = aspect_of(es, b);
            if ratio > 0.0 {
                let floor = height_prop(es, b, X_MIN_HEIGHT, es.ih);
                if floor >= 0.0 { w = max(w, transfer_width(es, b, floor, ratio)); }
            }
        }
        if endless_table(es, b) { w = max(lo, avail); }
    }
    w = clamp_w(es, b, w, cbw);
    if es.boxes[b].kind == BX_TABLE && !vertical_context(es, b) { w = max(w, table_least(es, b)); }
    return w;
}

// A size-contained axis takes an author-specified content size in
// place of the contribution of its children. The shorthand is physical,
// even when the box is laid out in a rotated coordinate system.
fn intrinsic_override(es: Es&, st: i64, height: bool, is_block: bool) -> f64, bool {
    let forced = s_kw(es, st, X_CONTENT_VISIBILITY) == W_AUTO;
    let physical = if height { atom(es, "contain-intrinsic-height") } else { atom(es, "contain-intrinsic-width") };
    let logical = if is_block { atom(es, "contain-intrinsic-block-size") } else { atom(es, "contain-intrinsic-inline-size") };
    let shorthand = atom(es, "contain-intrinsic-size");
    let v, _owner = style_kept(es, es.cvars[..], es.styles[..], st, [physical, logical, shorthand], false, false);
    if v < 0 || es.cvars[v].val < 0 { return -1.0, forced; }
    let text = es.strs[es.cvars[v].val];
    let mark = es.vt.len;
    css_tokens(es, text.start, text.start + text.len);
    let end = es.vt.len;
    var at = mark;
    var remember = at < end && es.vt[at].t == VT_IDENT && es.vt[at].s == W_AUTO;
    if remember { at += 1; }
    if es.cvars[v].name == shorthand && height && at + 1 < end {
        at += 1;
        remember = es.vt[at].t == VT_IDENT && es.vt[at].s == W_AUTO;
        if remember { at += 1; }
    }
    var length = -1.0;
    if at < end {
        let t = es.vt[at];
        if (t.t == VT_NUM && t.a == 0.0) || (t.t == VT_DIM && css_len_unit(t.s) && t.a >= 0.0) || (t.t == VT_FUNC && css_is_math(es, t.s)) {
            es.cx_st = st; es.cx_lh = st; es.cx_node = es.styles[st].node;
            length = max(0.0, css_calc_tok(es, t, fs_for(es, st), 0.0));
        }
    }
    es.vt.resize(mark);
    return length, remember || forced;
}
// Keep logical dimensions across writing-mode changes and display:none.
// Removing auto drops the corresponding remembered dimension immediately.
fn track_intrinsic_sizes(es: Es&, n: i64, st: i64) {
    var i = remembered_index(es, n);
    let cv = s_kw(es, st, X_CONTENT_VISIBILITY);
    if i < 0 && cv != W_AUTO && !es.styles[st].has_intrinsic { return; }
    let vertical = writing_axis(s_kw(es, st, X_WRITING_MODE)) != 0;
    let _a, across = intrinsic_override(es, st, vertical, false);
    let _b, down = intrinsic_override(es, st, !vertical, true);
    if i < 0 {
        if !across && !down { return; }
        i = es.remembered_sizes.len;
        es.remembered_sizes.push(RememberedSize { node: n, doc: es.doc, axes: 0 });
        let ext = nd_ext_at(es, n);
        es.node_ext[ext].remembered = i as i32;
    }
    es.remembered_sizes[i].doc = es.doc;
    es.remembered_sizes[i].axes = (if across { 1 } else { 0 }) + (if down { 2 } else { 0 });
    if !across { es.remembered_sizes[i].inline_size = -1.0; }
    if !down { es.remembered_sizes[i].block_size = -1.0; }
}
fn contained_length(es: Es&, b: i64, down: bool) -> f64 {
    let st = es.boxes[b].st;
    let n = es.boxes[b].node;
    let is_block = down != (writing_axis(s_kw(es, st, X_WRITING_MODE)) != 0);
    // What holds a transition stays as big as it was until that has begun.
    if es.vt_sized.count > 0 {
        let was = es.vt_sized.get(n as i64);
        if was { return if is_block { was.down } else { was.across }; }
    }
    let i = remembered_index(es, n);
    if i >= 0 && skips_size_contents(es, st, n) {
        let saved = if is_block { es.remembered_sizes[i].block_size } else { es.remembered_sizes[i].inline_size };
        if saved >= 0.0 { return saved * st_zoom(es, st); }
    }
    let length, _auto = intrinsic_override(es, st, down != (es.axis_box >= 0), is_block);
    return length;
}
// A view box changes intrinsic dimensions before object-fit. Resolve lengths
// in the source coordinate system, independent of page zoom. Empty view
// boxes leave the natural dimensions alone.
fn object_view(es: Es&, st: i64, w: f64, h: f64) -> Rect {
    let source = Rect { x: 0.0, y: 0.0, w: w, h: h };
    let v = sv(es, st, X_OBJECT_VIEW_BOX);
    if v.k != CV_STR || w <= 0.0 || h <= 0.0 { return source; }
    let mark = es.vt.len;
    let s = es.strs[v.s];
    css_tokens(es, s.start, s.start + s.len);
    if es.vt.len != mark + 1 || es.vt[mark].t != VT_FUNC { es.vt.resize(mark); return source; }
    let t = es.vt[mark];
    es.vt.resize(mark);
    css_tokens(es, t.lo, t.hi);
    let saved = es.cx_st; let lh = es.cx_lh; let zoom = es.cx_zoom;
    es.cx_st = st; es.cx_lh = st; es.cx_zoom = 1.0;
    let fs = s_fs(es, st) / st_zoom(es, st);
    let edge, found = basic_contour(es, t, source, fs, mark, es.vt.len);
    es.cx_st = saved; es.cx_lh = lh; es.cx_zoom = zoom;
    es.vt.resize(mark);
    if !found || edge.x1 - edge.x0 < 1.0e-9 || edge.y1 - edge.y0 < 1.0e-9 { return source; }
    return Rect { x: edge.x0, y: edge.y0, w: edge.x1 - edge.x0, h: edge.y1 - edge.y0 };
}
fn natural_image(es: Es&, n: i64, st: i64, size: ImageSize) -> f64, f64 {
    // An SVG with no intrinsic dimensions has no box to crop.
    if size.flags == 0 { return size.w, size.h; }
    var w = size.w; var h = size.h;
    if s_kw(es, st, X_IMAGE_ORIENTATION) == W_NONE {
        let img = es.node_img.get(n);
        if img && es.imgs[img].orientation >= 5 { w = size.h; h = size.w; }
    }
    let view = object_view(es, st, w, h);
    return view.w, view.h;
}
// Natural size of a replaced element or control (content box).
fn natural_size(es: Es&, b: i64) -> f64, f64 {
    let w, h = physical_size(es, b);
    let axes = sizeless(es, b);
    var width = if es.axis_box >= 0 { h } else { w };
    var height = if es.axis_box >= 0 { w } else { h };
    if axes & 1 != 0 {
        let value = contained_length(es, b, false);
        if value >= 0.0 || es.boxes[b].ctl != CT_SELECT { width = max(0.0, value); }
    }
    if axes & 2 != 0 {
        let value = contained_length(es, b, true);
        if value >= 0.0 || es.boxes[b].ctl != CT_SELECT { height = max(0.0, value); }
    }
    return width, height;
}
fn physical_size(es: Es&, b: i64) -> f64, f64 {
    var w, h = natural_own(es, b);
    let z = st_zoom(es, es.boxes[b].st);
    let c = es.boxes[b].ctl;
    // Controls measure their label, rows and columns in logical axes.
    // Recover the physical mode while a vertical parent is laying out.
    if c == CT_TEXT || c == CT_AREA || c == CT_BUTTON || c == CT_SELECT || c == CT_FILE ||
        c == CT_PROGRESS || c == CT_RANGE || c == CT_COLOR {
        let wm = sv(es, es.boxes[b].st, X_WRITING_MODE);
        let mode = if wm.a > 0.0 { es.axis_styles[(wm.a as! i64) - 1].mode.s } else { wm.s };
        if writing_axis(mode) != 0 { let t = w; w = h; h = t; }
    }
    // what is measured by its text is as big as that already
    if z == 1.0 || c == CT_MARK || c == CT_TEXT || c == CT_AREA || c == CT_BUTTON || c == CT_PERMISSION || c == CT_SELECT || c == CT_FILE { return w, h; }
    return w * z, h * z;
}
fn natural_own(es: Es&, b: i64) -> f64, f64 {
    let x = es.boxes[b];
    let n = x.node;
    let fs = s_fs(es, x.st);
    if n >= 0 && es.nodes[n].ns == NS_VT {
        let at = dict_or(es.vt_shot_at, n, -1);
        return if at >= 0 { es.vt_shots[at].w } else { 0.0 }, if at >= 0 { es.vt_shots[at].h } else { 0.0 };
    }
    if x.ctl == CT_GENERATED {
        let pic = content_picture(es, x.st);
        return pic.w, pic.h;
    }
    if x.ctl == CT_MARK {
        if lb_mkind(es, x) == MARK_FALLBACK { let side = 16.0 * st_zoom(es, x.st); return side, side; }
        if lb_mkind(es, x) == MARK_IMAGE {
            let _pic, _tok, w, h = marker_picture(es, lb_mst(es, x), x.st);
            return w + MARK_GAP * st_zoom(es, x.st), h;
        }
        if lb_mkind(es, x) > 3 { return floor(fs * 0.66 * 64.0) / 64.0 + floor(fs * 0.4 * 64.0) / 64.0, 0.0; }
        let asc = face_asc(es, style_face(es, x.st), fs);
        return floor((floor(asc * 2.0 / 3.0) + 1.0) / 2.0) + 1.0 + fs, 0.0;
    }
    if x.ctl == CT_IMG {
        let hit = es.img_size.get(n);
        if hit {
            let size: ImageSize = hit;
            return natural_image(es, n, x.st, size);
        }
        let alt = attr_get(es, n, atom(es, "alt"));
        if es.nodes[n].name == A_INPUT_TAG {
            let face = style_face(es, x.st);
            let lh = face_asc(es, face, fs) + face_desc(es, face, fs) + face_gap(es, face, fs);
            let label = if alt >= 0 && es.strs[alt].len > 0 { alt } else { atom(es, "Submit") };
            return text_advance(es, x.st, label), lh;
        }
        if alt >= 0 && attr_has(es, n, A_SRC) && es.strs[alt].len > 0 { return 16.0, 16.0; }
        return 0.0, 0.0;
    }
    let face = style_face(es, x.st);
    let lh = face_asc(es, face, fs) + face_desc(es, face, fs) + face_gap(es, face, fs);
    if x.ctl == CT_TEXT && date_kind(es, n) > 0 {
        let k = date_kind(es, n);
        let em = fs * 0.6;
        if k == 1 { return 10.0 * em + 39.328, max(fs * 1.5, line_height(es, x.st) + 2.0); }
        if k == 2 { return 8.0 * em + 34.0, max(fs * 1.5, line_height(es, x.st) + 2.0); }
        if k == 3 { return 14.0 * em + 37.328, max(fs * 1.5, line_height(es, x.st) + 2.0); }
        if k == 4 { return 13.0 * em + 37.328, max(fs * 1.5, line_height(es, x.st) + 2.0); }
        return 20.0 * em + 45.328, max(fs * 1.5, line_height(es, x.st) + 2.0);
    }
    if x.ctl == CT_TEXT {
        let size = attr_int(es, n, A_SIZE, 20) as f64;
        let a = average_char(es, face, fs);
        return ceil_f(size * a + max(0.0, r0(es.faces[face].span * fs) - a)), line_height(es, x.st);
    }
    if x.ctl == CT_AREA {
        let cols = attr_int(es, n, A_COLS, 20) as f64;
        let rows = attr_int(es, n, A_ROWS, 2) as f64;
        return ceil_f(cols * average_char(es, face, fs)) + 15.0, rows * line_height(es, x.st);
    }
    if x.ctl == CT_CHECK || x.ctl == CT_RADIO { return 13.0, 13.0; }
    if x.ctl == CT_PERMISSION { return permission_width(es, n, x.st), permission_icon_size(es, x.st); }
    if x.ctl == CT_BUTTON {
        // A themed button uses the native single-line height. Once
        // styled, its label (even an empty one) uses the CSS strut.
        let h = if native_look(es, b) { lh } else { line_height(es, x.st) };
        let width, rows = button_measure(es, x.st, button_label(es, n));
        return width, h * (rows as f64);
    }
    if x.ctl == CT_SELECT {
        let tall = face_asc(es, face, fs) + face_desc(es, face, fs);
        let text = if sizeless(es, b) & 1 != 0 { 0.0 } else { select_width(es, n, x.st) };
        if s_kw(es, x.st, X_APPEARANCE) == W_NONE { let o = line_height(es, x.st); return text, if o == lh { tall } else { o }; }
        return text + 20.0, tall + 2.0;
    }
    if x.ctl == CT_FILE { return 253.0, max(lh + 6.0, line_height(es, x.st)); }
    if x.ctl == CT_PROGRESS { return 160.0, 16.0; }
    if x.ctl == CT_RANGE { return 129.0, 16.0; }
    if x.ctl == CT_COLOR { return 44.0, 23.0; }
    if es.nodes[n].ns == 1 {
        let sw = svg_attr_px(es, b, n, A_WIDTH);
        let sh = svg_attr_px(es, b, n, A_HEIGHT);
        let r = svg_ratio(es, n);
        if sw >= 0.0 && sh >= 0.0 { return sw, sh; }
        if sw >= 0.0 { return sw, if r > 0.0 { sw / r } else { 150.0 }; }
        if sh >= 0.0 { return if r > 0.0 { sh * r } else { 300.0 }, sh; }
        if r > 0.0 { return 300.0, 300.0 / r; }
    }
    if es.nodes[n].ns == 0 && es.nodes[n].name == A_CANVAS {
        let view = object_view(es, x.st, html_dimension(es, n, A_WIDTH, 300), html_dimension(es, n, A_HEIGHT, 150));
        return view.w, view.h;
    }
    if es.nodes[n].ns == 0 && (es.nodes[n].name == A_EMBED || es.nodes[n].name == A_VIDEO) {
        let hit = es.img_size.get(n);
        if hit {
            let size: ImageSize = hit;
            return natural_image(es, n, x.st, size);
        }
    }
    if es.framed_sizes && es.nodes[n].ns == 0 && es.nodes[n].name == A_IFRAME { return framed_natural(es, b); }
    if content_is_image(es, es.boxes[b].st) {
        let pic = content_picture(es, es.boxes[b].st);
        if (pic.k == 1 || pic.k == 2) && pic.w > 0.0 && pic.h > 0.0 { return pic.w, pic.h; }
    }
    return 300.0, 150.0;
}
// The size of a frame that takes one of its axes from the document in it.
fn framed_natural(es: Es&, b: i64) -> f64, f64 {
    let st = es.boxes[b].st;
    let hit = es.img_size.get(es.boxes[b].node);
    if !hit { return 300.0, 150.0; }
    let size: ImageSize = hit;
    let said, _which = kept_of(es, st, "frame-sizing", "frame-sizing", "frame-sizing", false);
    if said < 0 { return 300.0, 150.0; }
    let mode = writing_mode_of(es, st);
    let across = str_eq_ascii(es, said, "content-width") ||
        str_eq_ascii(es, said, if mode { "content-block-size" } else { "content-inline-size" });
    let down = str_eq_ascii(es, said, "content-height") ||
        str_eq_ascii(es, said, if mode { "content-inline-size" } else { "content-block-size" });
    return if across { size.w } else { 300.0 }, if down { size.h } else { 150.0 };
}
// Is a style's own writing mode vertical, also where the axes are turned?
fn writing_mode_of(es: const Es&, st: i64) -> bool {
    let wm = sv(es, st, X_WRITING_MODE);
    let mode = if wm.a > 0.0 { es.axis_styles[(wm.a as! i64) - 1].mode.s } else { wm.s };
    return writing_axis(mode) != 0;
}
// How big the document shown would be in a frame of the initial size. Only
// the axis asked for has that size, the other is as it is now.
fn framed_size(es: Es&, down: bool) -> f64 {
    let vw = es.vw; let vh = es.vh; let sx = es.doc_sx; let sy = es.doc_sy;
    let hidden = es.realms[es.shown].frame_hidden;
    let w = if hidden || !down { 300.0 } else { vw };
    let h = if hidden || down { 150.0 } else { vh };
    let other = hidden || w != vw || h != vh;
    if other {
        es.vw = w; es.vh = h; es.realms[es.shown].frame_hidden = false;
        touch_shown(es);
        es.layout_struct_dirty = true;
    }
    layout_update(es);
    var size = 0.0;
    let r = es.root_box;
    if r >= 0 {
        // What sticks out of the root makes the document bigger too.
        let x = es.boxes[r];
        let right, bottom = content_extent(es, r, false);
        if down { size = max(x.h + bx_mt(es, r) + bx_mb(es, r), bottom); }
        else {
            size = x.w;
            if s_kw(es, x.st, X_WIDTH) == W_AUTO && !writing_mode_of(es, x.st) { let _least, most = intrinsic(es, r); size = most; }
            size = max(size + bx_ml(es, r) + bx_mr(es, r), if writing_mode_of(es, x.st) || s_kw(es, x.st, X_DIRECTION) == W_RTL || s_kw(es, x.st, X_WIDTH) == W_AUTO { 0.0 } else { right });
        }
    }
    if other {
        es.vw = vw; es.vh = vh; es.doc_sx = sx; es.doc_sy = sy; es.realms[es.shown].frame_hidden = hidden;
        touch_shown(es);
        es.layout_struct_dirty = true;
    }
    return max(0.0, size);
}
fn svg_attr_px(es: Es&, b: i64, n: i64, attr: i64) -> f64 {
    let a = attr_get(es, n, attr);
    if a < 0 { return -1.0; }
    let s = es.strs[a];
    let mark = es.vt.len;
    css_tokens(es, s.start, s.start + s.len);
    var res = -1.0;
    if es.vt.len == mark + 1 {
        let t = es.vt[mark];
        let st = es.boxes[b].st;
        if t.t == VT_NUM && t.a >= 0.0 { res = t.a * st_zoom(es, st); }
        else if t.t == VT_DIM && t.s != U_PCT && t.a >= 0.0 {
            es.cx_st = st; es.cx_lh = st; es.cx_zoom = st_zoom(es, st); es.cx_node = n;
            res = css_abs_px(es, t.a, t.s, s_fs(es, st)) * st_zoom(es, st);
        }
    }
    es.vt.resize(mark);
    return res;
}
fn svg_ratio_of(es: Es&, n: i64) -> f64 {
    var v: f64[4] = [0.0; 4];
    let k = svg_four(es, n, "viewBox", v[..]);
    if k < 4 || v[2] <= 0.0 || v[3] <= 0.0 { return 0.0; }
    return v[2] / v[3];
}
// Width over height of an svg element's viewBox, or 0.
fn svg_ratio(es: Es&, n: i64) -> f64 {
    if es.svg_view_node >= 0 {
        let vr = svg_ratio_of(es, es.svg_view_node);
        if vr > 0.0 { return vr; }
    }
    return svg_ratio_of(es, n);
}
// Browser controls render their own label in place of the author's
// children. Keep natural sizing, width limits and paint on the same metrics.
fn permission_label(es: Es&, n: i64) -> i64 {
    let name = es.nodes[n].name;
    if name == A_GEOLOCATION { return atom(es, "Use location"); }
    if name == A_USERMEDIA { return atom(es, "Use microphone and camera"); }
    return atom(es, "Install");
}
fn permission_icon_size(es: const Es&, st: i64) -> f64 {
    return floor(s_fs(es, st) * 1.3 * 64.0) / 64.0;
}
fn permission_width(es: Es&, n: i64, st: i64) -> f64 {
    let text = text_advance(es, st, permission_label(es, n));
    let spaces: f64 = if es.nodes[n].name == A_USERMEDIA { 3.0 } else if es.nodes[n].name == A_GEOLOCATION { 1.0 } else { 0.0 };
    return text + spaces * s_len(es, st, X_WORD_SPACING, 0.0) + permission_icon_size(es, st) + 5.0 * st_zoom(es, st);
}
fn permission_offsets(es: Es&, b: i64, left: f64, available: f64) -> f64, f64 {
    let q = es.boxes[b];
    let size = permission_icon_size(es, q.st);
    let width = permission_width(es, q.node, q.st);
    let x = left + max(0.0, (available - width) / 2.0);
    if is_rtl(es, b) { return x + width - size, x; }
    return x, x + size + 5.0 * st_zoom(es, q.st);
}
fn button_label(es: Es&, n: i64) -> i64 {
    let v = attr_get(es, n, A_VALUE_ATTR);
    if v >= 0 { return v; }
    if input_type_is(es, n, "submit") { return atom(es, "Submit"); }
    if input_type_is(es, n, "reset") { return atom(es, "Reset"); }
    return A_EMPTY;
}
// Native input buttons retain forced line breaks in their value.
fn button_line(es: const Es&, t: i64, start: i64) -> i64, i64 {
    let z = es.strs[t];
    var end = start;
    while end < z.len {
        let c = es.units[z.start + end];
        if c == 13 && end + 1 < z.len && es.units[z.start + end + 1] == 10 { return end, end + 2; }
        if c == 10 || c == 13 { break; }
        end += 1;
    }
    return end, end + 1;
}
fn button_rows(es: const Es&, t: i64) -> i64 {
    var rows: i64 = 0;
    var start: i64 = 0;
    while start < es.strs[t].len {
        let _end, next = button_line(es, t, start);
        rows += 1;
        start = next;
    }
    return max(1, rows);
}
fn button_measure(es: Es&, st: i64, t: i64) -> f64, i64 {
    let z = es.strs[t];
    let lo = control_text(es, st, t, false);
    let face = style_face(es, st);
    let fs = s_fs(es, st);
    let spacing = s_len(es, st, X_LETTER_SPACING, 0.0);
    var width = 0.0;
    var start: i64 = 0;
    var rows: i64 = 0;
    while start < z.len {
        let end, next = button_line(es, t, start);
        width = max(width, text_width(es, face, fs, spacing, lo + start, end - start));
        rows += 1;
        start = next;
    }
    es.ltext.resize(lo);
    return width, max(1, rows);
}
// The option a select shows, or -1.
fn select_shown(es: Es&, n: i64) -> i64 {
    // A script can take the choice away.
    if (es.nodes[n].state & (NS_SELECTED as u16)) != 0 { return -1; }
    var first: i64 = -1;
    var sel: i64 = -1;
    var c = node_next(es, n, n);
    while c >= 0 {
        if is_option_of(es, c, n) {
            if first < 0 && !node_disabled(es, c) { first = c; }
            if (es.nodes[c].state & NS_SELECTED) != 0 { sel = c; }
        }
        c = node_next(es, c, n);
    }
    if sel >= 0 { return sel; }
    return if attr_has(es, n, A_MULTIPLE) { -1 } else { first };
}
fn option_text(es: Es&, o: i64) -> i64 {
    let l = attr_get(es, o, A_LABEL);
    if l >= 0 { return l; }
    let t = text_content(es, o);
    return str_trim(es, t, true, true);
}
// The average width of a character, as fields are sized by.
fn average_char(es: Es&, face: i64, fs: f64) -> f64 {
    var a = es.faces[face].avg * font_size(fs);
    if a <= 0.0 { a = char_adv(es, face, '0') * fs; }
    return max(1.0, max(a, r0(a)));
}
fn select_width(es: Es&, n: i64, st: i64) -> f64 {
    var w = 0.0;
    var c = node_next(es, n, n);
    while c >= 0 {
        if is_option_of(es, c, n) { w = max(w, text_advance(es, st, option_text(es, c), s_kw(es, st, X_TEXT_TRANSFORM))); }
        c = node_next(es, c, n);
    }
    return ceil_f(w);
}
fn ceil_f(x: f64) -> f64 { return -floor(-x); }
// Put the text of a control in es.ltext, as text-transform changes it.
fn push_label(es: Es&, s: i64, transform: i64) -> i64 {
    let x = es.strs[s];
    for i in x.len {
        let u = es.units[x.start + i];
        let upper = transform == W_UPPERCASE || transform == W_CAPITALIZE && (i == 0 || is_text_space(es.units[x.start + i - 1] as i64));
        es.ltext.push(if upper { upper_unit(u as i64) as u16 } else if transform == W_LOWERCASE { lower_unit(u as i64) as u16 } else { u });
    }
    return x.len;
}
// Advance of a whole string in a style's font.
fn text_advance(es: Es&, st: i64, s: i64, transform: i64 = -1) -> f64 {
    let lo = es.ltext.len;
    let len = push_label(es, s, transform);
    let w = text_width(es, style_face(es, st), s_fs(es, st), s_len(es, st, X_LETTER_SPACING, 0.0), lo, len);
    es.ltext.resize(lo);
    return w;
}
fn line_height(es: Es&, st: i64) -> f64 {
    let v = sv(es, st, X_LINE_HEIGHT);
    let fs = s_fs(es, st);
    // Unitless line heights multiply the nearest layout-unit font
    // size. The computed CSS value retains the original precision.
    if v.k == CV_NUM { return floor(v.a * floor(fs * 64.0 + 0.5) + 0.0001) / 64.0; }
    if v.k == CV_LEN { return floor(v.a * 64.0 + 0.0001) / 64.0; }
    let f = style_face(es, st);
    if s_kw(es, st, X_DISPLAY) == W_RUBY_TEXT { return face_asc(es, f, fs) + face_desc(es, f, fs); }
    return face_asc(es, f, fs) + face_desc(es, f, fs) + face_gap(es, f, fs);
}
fn image_size(es: Es&, b: i64) -> ImageSize {
    if es.boxes[b].ctl == CT_IMG {
        let hit = es.img_size.get(es.boxes[b].node);
        if hit { return hit; }
    }
    return ImageSize { w: 0.0, h: 0.0 };
}
fn aspect_of(es: Es&, b: i64) -> f64 {
    let r, _border = preferred_ratio(es, b);
    return r;
}
// Keep the reference box with the ratio as it crosses writing axes.
// A natural ratio describes content even on a border-box element.
fn preferred_ratio(es: Es&, b: i64) -> f64, bool {
    let r, border = physical_ratio(es, b);
    if es.axis_box >= 0 && r > 0.0 { return 1.0 / r, border; }
    return r, border;
}
// Layout transfers sizes through an integer ratio. Use continued fractions
// for non-integral CSS components, keeping the first convergent within
// one millionth at CSS float precision. Never approximate to zero.
fn layout_ratio(a: f64, d: f64) -> f64 {
    let r = a / d;
    if floor(a) == a && floor(d) == d { return r; }
    let target = (r as f32) as f64;
    if target < 0.000001 || target > 1000000.0 { return r; }
    var x = target;
    var pp = 0.0;
    var pq = 1.0;
    var p = 1.0;
    var q = 0.0;
    for _i in 0..24 {
        let n = floor(x);
        let num = n * p + pp;
        let den = n * q + pq;
        if num > 2147483647.0 || den > 2147483647.0 { break; }
        let candidate = num / den;
        if num > 0.0 && abs_f(((candidate as f32) as f64) - target) < 0.000001 { return candidate; }
        if n == x { break; }
        pp = p; pq = q; p = num; q = den;
        x = 1.0 / (x - n);
    }
    return r;
}
fn physical_ratio(es: Es&, b: i64) -> f64, bool {
    let st = es.boxes[b].st;
    if es.boxes[b].ctl == CT_GENERATED || es.boxes[b].ctl == CT_MARK || es.boxes[b].ctl == CT_ALT_INLINE { return 0.0, false; }
    // Internal table cells take their dimensions from their tracks.
    // Form controls keep their own sizing even with table-cell display.
    if is_cell(es, b) && es.boxes[b].kind != BX_REPL && !is_el(es, es.boxes[b].node, A_BUTTON) { return 0.0, false; }
    let v = sv(es, st, X_ASPECT_RATIO);
    if v.k == CV_STR {
        let mark = es.vt.len;
        let s = es.strs[v.s];
        css_tokens(es, s.start, s.start + s.len);
        var a = 0.0;
        var d = 1.0;
        var auto_ratio = false;
        var k: i64 = 0;
        // A ratio component can be any number-valued math expression.
        // Resolve numerator and denominator separately, including functions
        // such as sin() whose arguments contain angles.
        let end = es.vt.len;
        for i in mark..end {
            let t = es.vt[i];
            if t.t == VT_IDENT && t.s == W_AUTO { auto_ratio = true; }
            if t.t != VT_NUM && (t.t != VT_FUNC || !css_is_math(es, t.s)) { continue; }
            let number = if t.t == VT_NUM { t.a } else { css_calc_tok(es, t, s_fs(es, st), 0.0) };
            if k == 0 { a = number; } else if k == 1 { d = number; }
            k += 1;
        }
        es.vt.resize(mark);
        // With auto, a loaded image or drawing supplies its own ratio.
        // Until then use the specified fallback, never the placeholder.
        if auto_ratio && sizeless(es, b) == 0 {
            let natural = natural_ratio(es, b);
            if natural > 0.0 { return natural, false; }
        }
        if a > 0.0 && d > 0.0 { return layout_ratio(a, d), !auto_ratio && border_sized(es, b); }
    }
    return natural_ratio(es, b), false;
}
fn natural_ratio(es: Es&, b: i64) -> f64 {
    let st = es.boxes[b].st;
    if es.boxes[b].kind == BX_REPL && (es.boxes[b].ctl == CT_IMG || es.boxes[b].ctl == CT_OTHER) {
        let n = es.boxes[b].node;
        if sizeless(es, b) != 0 {
            // Size containment removes a natural ratio. A ratio supplied
            // by the HTML width and height attributes still applies.
            if es.boxes[b].ctl == CT_IMG {
                let w = html_dimension(es, n, A_WIDTH, 0);
                let h = html_dimension(es, n, A_HEIGHT, 0);
                if w > 0.0 && h > 0.0 { return w / h; }
            }
            return 0.0;
        }
        if es.boxes[b].ctl == CT_OTHER && content_is_image(es, st) {
            return content_picture(es, st).r;
        }
        if es.boxes[b].ctl == CT_OTHER && es.nodes[n].ns == 1 {
            let sw = svg_attr_px(es, b, n, A_WIDTH);
            let sh = svg_attr_px(es, b, n, A_HEIGHT);
            if sw > 0.0 && sh > 0.0 { return sw / sh; }
            return svg_ratio(es, n);
        }
        if es.boxes[b].ctl == CT_OTHER && es.nodes[n].name != A_CANVAS && es.nodes[n].ns != NS_VT { return 0.0; }
        if es.boxes[b].ctl == CT_IMG && !es.img_size.contains(n) { return 0.0; }
        let img = image_size(es, b);
        if img.flags >= 0 {
            if img.flags > 0 && sv(es, st, X_OBJECT_VIEW_BOX).k == CV_STR {
                let view = object_view(es, st, img.w, img.h);
                if view.h > 0.0 { return view.w / view.h; }
            }
            return img.ratio;
        }
        let w, h = physical_size(es, b);
        if w > 0.0 && h > 0.0 { return w / h; }
    }
    return 0.0;
}
// Transfer the used inline size in layout units. Dividing the floating
// point width first would round the resulting height up at half a unit.
fn ratio_height_units(w: f64, r: f64) -> f64 {
    return floor(r0(w * 64.0) / r + 0.0000001);
}
// A drawing's natural inline size is rounded to a layout unit, then
// the aspect ratio is transferred through its block size. Each transfer
// truncates to a whole layout unit. JS still sees the original dimensions.
fn svg_auto_size(w: f64, r: f64) -> f64, f64 {
    let h = ratio_height_units(w, r);
    return floor(h * r + 0.0000001) / 64.0, h / 64.0;
}
// Border-box width of a replaced box whose width is auto.
fn replaced_width(es: Es&, b: i64, cbw: f64) -> f64 {
    let w = width_prop(es, b, X_WIDTH, cbw);
    if w >= 0.0 { return w; }
    let h = height_prop(es, b, X_HEIGHT, es.ih);
    let r, border = preferred_ratio(es, b);
    if h >= 0.0 && r > 0.0 {
        let w0 = ratio_inline(es, b, clamp_h(es, b, h, es.ih), r, border);
        if es.boxes[b].ctl == CT_SELECT && s_kw(es, es.boxes[b].st, X_MIN_WIDTH) == W_AUTO {
            let nw, _nh = natural_size(es, b);
            return max(w0, nw + hedge(es, b));
        }
        return w0;
    }
    let shape = image_size(es, b).flags;
    if r > 0.0 && ratio_only(es, b) && (cbw >= 0.0 || !s_pct(es, es.boxes[b].st, X_WIDTH)) {
        // It takes the width there is, and asks for none.
        var room = 0.0;
        if es.fill_box == b { room = max(0.0, es.fill_w); }
        else if cbw >= 0.0 { room = max(0.0, cbw - bx_ml(es, b) - bx_mr(es, b)); }
        else { room = hedge(es, b); }
        return if h < 0.0 { ratio_width_limits(es, b, room, es.ih, r, border) } else { room };
    }
    let nw, nh = natural_size(es, b);
    if r > 0.0 && h < 0.0 {
        // CSS Sizing 4: transfer block min/max constraints through the preferred aspect ratio.
        let pref_w = if nw > 0.0 { nw } else if nh > 0.0 { nh * r } else { 0.0 };
        let mxh = height_prop(es, b, X_MAX_HEIGHT, es.ih);
        let mnh = height_prop(es, b, X_MIN_HEIGHT, es.ih);
        if mxh >= 0.0 || mnh >= 0.0 {
            var bw = pref_w + hedge(es, b);
            if mxh >= 0.0 { bw = min(bw, ratio_inline(es, b, mxh, r, border)); }
            if mnh >= 0.0 { bw = max(bw, ratio_inline(es, b, mnh, r, border)); }
            return bw;
        }
    }
    if !border && shape > 0 && r > 0.0 && es.axis_box < 0 && image_size(es, b).ratio == r {
        let fit, _h = svg_auto_size(nw, r);
        return fit + hedge(es, b);
    }
    return nw + hedge(es, b);
}
// Whether a picture has a ratio at most, and no size of its own.
fn ratio_only(es: Es&, b: i64) -> bool {
    if es.boxes[b].kind != BX_REPL { return false; }
    let contained = sizeless(es, b);
    if contained & 1 != 0 && contained_length(es, b, false) >= 0.0 || contained & 2 != 0 && contained_length(es, b, true) >= 0.0 { return false; }
    if image_size(es, b).flags == 0 { return true; }
    let n = es.boxes[b].node;
    return es.boxes[b].ctl == CT_OTHER && es.nodes[n].ns == 1 && svg_attr_px(es, b, n, A_WIDTH) < 0.0 && svg_attr_px(es, b, n, A_HEIGHT) < 0.0;
}
// The width of a replaced box had it none of its own.
fn replaced_free(es: Es&, b: i64, cbh: f64) -> f64 {
    let h = height_prop(es, b, X_HEIGHT, cbh);
    if h < 0.0 {
        if aspect_of(es, b) > 0.0 && ratio_only(es, b) { return hedge(es, b); }
        let w, _h = natural_size(es, b);
        return w + hedge(es, b);
    }
    return replaced_least(es, b, cbh);
}
// What a replaced box's content asks of its width, whatever the width it's given.
fn replaced_least(es: Es&, b: i64, cbh: f64) -> f64 {
    let r, border = preferred_ratio(es, b);
    let h = height_prop(es, b, X_HEIGHT, cbh);
    if r > 0.0 && h >= 0.0 { return ratio_inline(es, b, h, r, border); }
    if r > 0.0 && ratio_only(es, b) { return hedge(es, b); }
    let w, _h = natural_size(es, b);
    return w + hedge(es, b);
}
fn replaced_height(es: Es&, b: i64, bw: f64, cbh: f64, measure: bool = false) -> f64 {
    if !measure {
        let h = height_prop(es, b, X_HEIGHT, cbh);
        if h >= 0.0 { return h; }
    }
    let r, border = preferred_ratio(es, b);
    let nw, nh = natural_size(es, b);
    if !border && r > 0.0 && es.axis_box < 0 && image_size(es, b).ratio == r && s_auto(es, es.boxes[b].st, X_WIDTH) {
        let fit, height = svg_auto_size(nw, r);
        if fit + hedge(es, b) == bw { return height + vedge(es, b); }
    }
    // An explicit ratio can size an image before its natural dimensions
    // arrive. A viewBox can also supply a ratio at zero natural width.
    if r > 0.0 && (nw > 0.0 || image_size(es, b).flags >= 0 || sizeless(es, b) != 0 ||
        sv(es, es.boxes[b].st, X_ASPECT_RATIO).k == CV_STR) {
        return ratio_block(es, b, bw, r, border);
    }
    return nh + vedge(es, b);
}

// The two intrinsic contributions need different 'size' inputs for
// auto, stretch and fit-content. Neither has a percentage reference yet.
fn sized_contributions(es: Es&, b: i64, v: CVal, lo: f64, hi: f64) -> f64, f64 {
    let k = v.b as i64;
    let edge = hedge(es, b);
    let a = if k == W_MAX_CONTENT { hi } else { lo };
    let z = if k == W_MIN_CONTENT { lo } else { hi };
    let mn = sized_box(es, b, v, a, edge, 0.0);
    if a == z { return mn, mn; }
    return mn, sized_box(es, b, v, z, edge, 0.0);
}
// Only a share of the inline size can shrink away, not one of a block size.
fn own_vertical(es: const Es&, b: i64) -> bool { return es.axis_box < 0 && writing_axis(s_kw(es, es.boxes[b].st, X_WRITING_MODE)) != 0; }
// Min-content and max-content border-box widths.
recursive fn intrinsic(es: Es&, b: i64) -> f64, f64 {
    let free = es.free_box == b;
    es.free_box = -1;
    if !free && bx_imin(es, b) >= 0.0 && bx_imh(es, b) == es.ih && b != es.stretch_box { return bx_imin(es, b), bx_imax(es, b); }
    let ih = es.ih;
    if bx_pl(es, b) == 0.0 && bx_pr(es, b) == 0.0 && bx_ml(es, b) == 0.0 && bx_pt(es, b) == 0.0 && bx_pb(es, b) == 0.0 { box_edges(es, b, 0.0); }
    var lo = 0.0;
    var hi = 0.0;
    let e = hedge(es, b);
    var fixed = if free { -1.0 } else { width_prop(es, b, X_WIDTH, -1.0) };
    if !free && fixed < 0.0 && es.boxes[b].kind != BX_REPL && !es.boxes[b].anon &&
        (!s_pct(es, es.boxes[b].st, X_WIDTH) || size_intrinsic(s_kw(es, es.boxes[b].st, X_MIN_WIDTH))) {
        fixed = ratio_width(es, b, ih);
    }
    if fixed >= 0.0 { lo = fixed; hi = fixed; if es.boxes[b].kind == BX_REPL && s_pct(es, es.boxes[b].st, X_MAX_WIDTH) && !own_vertical(es, b) { lo = e; } }
    else if vertical_context(es, b) {
        lo = vertical_size(es, b, -1.0, -1.0, ih);
        hi = lo;
    }
    else if es.boxes[b].kind == BX_REPL {
        let w = if free { replaced_free(es, b, ih) } else { replaced_width(es, b, -1.0) };
        lo = w; hi = w;
        // A control given a share of the width has no least width of its own.
        let control = es.boxes[b].ctl != CT_IMG && es.boxes[b].ctl != CT_OTHER;
        if !es.boxes[b].anon && (s_pct(es, es.boxes[b].st, X_WIDTH) && (!free || control) || !free && s_pct(es, es.boxes[b].st, X_MAX_WIDTH)) && !own_vertical(es, b) { lo = e; }
    }
    else {
        if !es.boxes[b].anon {
            let h = height_prop(es, b, X_HEIGHT, ih);
            if h >= 0.0 { es.ih = max(0.0, clamp_h(es, b, h, ih) - vedge(es, b)); } else if b == es.stretch_box { es.ih = max(0.0, es.stretch_h - vedge(es, b)); } else if !quirk_height(es, b) || es.boxes[b].parent < 0 || !es.boxes[b].inl && es.boxes[es.boxes[b].parent].kind != BX_BLOCK { es.ih = -1.0; }
        }
        var a = 0.0;
        var z = 0.0;
        if sizeless(es, b) & 1 != 0 {
            let fallback = contained_length(es, b, false);
            if fallback >= 0.0 { a = fallback; z = fallback; }
            else if es.boxes[b].kind == BX_GRID {
                let min_w, max_w = empty_grid_size(es, b, false, ih);
                a = min_w; z = max_w;
            }
            else if in_columns(es, b) {
                let min_w, max_w = columns_intrinsic(es, b, 0.0, 0.0);
                a = min_w; z = max_w;
            }
            if scroll_axis(es, es.boxes[b].st, X_OVERFLOW_Y) && clips_content(es, b) {
                let gutter, both = stable_gutter(es, es.boxes[b].st);
                let width = if both { gutter * 2.0 } else { gutter };
                a += width; z += width;
            }
        } else {
            let a1, z1 = intrinsic_content_in(es, b, ih);
            a = a1;
            z = z1;
            if z == 0.0 && (es.boxes[b].ruby == 2 || es.boxes[b].ruby == 3) {
                let gap = ruby_gap_width(es, b);
                if gap > 0.0 { a = gap; z = gap; }
            }
            // text takes whole 64ths of a pixel
            if es.boxes[b].ifc { a = ceil(a * 64.0 - 0.001) / 64.0; z = ceil(z * 64.0 - 0.001) / 64.0; }
        }
        es.ih = ih;
        lo = a + e;
        hi = z + e;
        if !es.boxes[b].anon {
            let k = s_kw(es, es.boxes[b].st, X_WIDTH);
            if k == W_MIN_CONTENT { hi = lo; } else if k == W_MAX_CONTENT { lo = hi; }
        }
    }
    // Apply each calculation to the unconstrained content contribution,
    // before clamping. A min/max basis must ignore the preferred width.
    if !es.boxes[b].anon {
        let st = es.boxes[b].st;
        let width = sv(es, st, X_WIDTH);
        let vmin = sv(es, st, X_MIN_WIDTH);
        let vmax = sv(es, st, X_MAX_WIDTH);
        if fixed < 0.0 && es.boxes[b].kind != BX_REPL && (layout_flags(es, st) & LF_NO_ASPECT) == 0 {
            let r, border = preferred_ratio(es, b);
            if r > 0.0 {
                lo = ratio_width_limits(es, b, lo, ih, r, border);
                hi = ratio_width_limits(es, b, hi, ih, r, border);
            }
        }
        let l0 = lo;
        let h0 = hi;
        if !free && width.k == CV_SIZE && width.b >= 0.0 {
            let l1, h1 = sized_contributions(es, b, width, l0, h0);
            lo = l1; hi = h1;
        }
        // What the contents alone make of a width has no limits.
        let mx = if free { -1.0 } else { width_prop(es, b, X_MAX_WIDTH, -1.0) };
        if mx >= 0.0 { lo = min(lo, mx); hi = min(hi, mx); }
        else if !free && vmax.k == CV_KW && size_intrinsic(vmax.s) {
            let a, z = content_widths(es, b, ih);
            lo = min(lo, if vmax.s == W_MAX_CONTENT { z } else { a });
            hi = min(hi, if vmax.s == W_MIN_CONTENT { a } else { z });
        }
        else if !free && vmax.k == CV_SIZE && vmax.b >= 0.0 {
            let a, z = intrinsic_free(es, b);
            let l1, h1 = sized_contributions(es, b, vmax, a, z);
            lo = min(lo, l1); hi = min(hi, h1);
        }
        // A percentage of a width that isn't known yet counts for nothing.
        let mn = if free { -1.0 } else { width_prop(es, b, X_MIN_WIDTH, if s_pct(es, st, X_MIN_WIDTH) { 0.0 } else { -1.0 }) };
        if mn >= 0.0 { lo = max(lo, mn); hi = max(hi, mn); }
        else if !free && vmin.k == CV_KW && size_intrinsic(vmin.s) {
            let a, z = content_widths(es, b, ih);
            lo = max(lo, if vmin.s == W_MAX_CONTENT { z } else { a });
            hi = max(hi, if vmin.s == W_MIN_CONTENT { a } else { z });
        }
        else if !free && vmin.k == CV_SIZE && vmin.b >= 0.0 {
            let a, z = intrinsic_free(es, b);
            let l1, h1 = sized_contributions(es, b, vmin, a, z);
            lo = max(lo, l1); hi = max(hi, h1);
        }
    }
    if free {
        // A least height goes through the ratio of a picture.
        if es.boxes[b].kind == BX_REPL {
            let ratio, border = preferred_ratio(es, b);
            let least = if ratio > 0.0 { height_prop(es, b, X_MIN_HEIGHT, ih) } else { -1.0 };
            if least >= 0.0 { hi = max(hi, ratio_inline(es, b, least, ratio, border)); lo = max(lo, ratio_inline(es, b, least, ratio, border)); }
        }
        return lo, max(lo, hi);
    }
    bx_set_imh(es, b, ih);
    bx_set_imin(es, b, lo);
    bx_set_imax(es, b, max(lo, hi));
    return lo, max(lo, hi);
}
recursive fn intrinsic_content(es: Es&, b: i64) -> f64, f64 {
    return intrinsic_content_in(es, b, -1.0);
}
// Percentage block constraints on a grid can affect how many columns fit.
// Pass its containing height separately from the height its children see.
recursive fn intrinsic_content_in(es: Es&, b: i64, cbh: f64) -> f64, f64 {
    let legend = legend_of(es, b);
    if legend >= 0 {
        let a, z = intrinsic(es, legend);
        let m = bx_ml(es, legend) + bx_mr(es, legend);
        let at = box_unlink(es, b, legend);
        let lo, hi = intrinsic_inner(es, b, cbh);
        box_relink(es, b, legend, at);
        return max(lo, a + m), max(hi, z + m);
    }
    es.span_lo = 0.0;
    es.span_hi = 0.0;
    let lo, hi = intrinsic_inner(es, b, cbh);
    if in_columns(es, b) {
        // What goes across all columns isn't in any of them.
        let sa = es.span_lo;
        let sz = es.span_hi;
        let a, z = columns_intrinsic(es, b, lo, hi);
        return max(a, sa), max(z, sz);
    }
    return lo, hi;
}
// Distinguish the first line of the block, a forced break and a soft
// wrap. Anonymous runs can resume an existing block after a block child.
fn line_indents(es: Es&, b: i64, width: f64) -> f64, f64, f64 {
    let x = es.boxes[b];
    let indent = s_len(es, x.st, X_TEXT_INDENT, width);
    if indent == 0.0 { return 0.0, 0.0, 0.0; }
    let flags = indent_flags(sv(es, x.st, X_TEXT_INDENT));
    let hanging = (flags & INDENT_HANGING) != 0;
    let each = (flags & INDENT_EACH_LINE) != 0;
    let soft = if hanging { indent } else { 0.0 };
    let hard = if each != hanging { indent } else { 0.0 };
    if x.anon && x.parent >= 0 && es.boxes[x.parent].kind == BX_BLOCK {
        var c = es.boxes[x.parent].first;
        while c >= 0 && c != b {
            if es.boxes[c].out == 0 { return hard, hard, soft; }
            c = es.boxes[c].next;
        }
    }
    return (if hanging { 0.0 } else { indent }), hard, soft;
}
recursive fn intrinsic_inner(es: Es&, b: i64, cbh: f64) -> f64, f64 {
    let k = es.boxes[b].kind;
    var lo = 0.0;
    var hi = 0.0;
    if k == BX_TABLE { return table_intrinsic(es, b); }
    if k == BX_MATH { return math_intrinsic(es, b); }
    if es.has_math && math_operator_box(es, b) { let w = math_op_width(es, b); if w >= 0.0 { return w, w; } }
    if k == BX_BLOCK && es.boxes[b].ifc {
        let mark = es.items.len;
        es.il_ws = true;
        var tabs = RubyCursor { line: b };
        if inl_collect(es, b, -1.0, -1.0, true, mark, tabs) { hyphenate_items(es, mark); }
        if lay_has_ruby { ruby_hangs(es, mark, true); }
        let _joined = join_items(es, b, mark, true);
        kern_items(es, mark);
        // A percentage depends on the eventual containing width. Use
        // only the fixed part for intrinsic sizing. Max-content has no
        // soft wraps, min-content takes every available break.
        var line = 0.0;
        var hard = 0.0;
        var soft = 0.0;
        if es.items.len > mark && (layout_flags(es, es.boxes[b].st) & LF_FIXED_BLOCK_OK) == 0 {
            let start, forced, wrapped = line_indents(es, b, 0.0);
            line = start; hard = forced; soft = wrapped;
        }
        var seg = line;
        var at_start = true;
        var hang = 0.0;     // the spaces each ends with so far
        var tail = 0.0;
        var shut = -1.0;    // what the segment before a break came to, when nothing follows yet
        let qcell = es.quirks && is_cell(es, b) && s_auto(es, es.boxes[b].st, X_WIDTH);
        for i in mark..es.items.len {
            let it = es.items[i];
            if it.k == IT_BR { lo = max(lo, seg - tail); hi = max(hi, line - hang); seg = hard; line = hard; at_start = true; hang = 0.0; tail = 0.0; continue; }
            if it.k == IT_WBR { if it.wrap { lo = max(lo, seg - tail); shut = seg - tail; seg = soft; tail = 0.0; } continue; }
            if it.k == IT_FLOAT { lo = max(lo, it.m); if clears(es, it.box) { hi = max(hi, line - hang); line = 0.0; hang = 0.0; } line += it.w; continue; }
            if it.k == IT_ABS { continue; }
            if it.k == IT_SPACE {
                line += it.w;
                hang += it.w;
                if it.wrap { lo = max(lo, seg - tail); if seg > soft { shut = seg - tail; } seg = soft; tail = 0.0; } else { seg += it.w; tail += it.w; }
                continue;
            }
            if hanging_separator(es, b, it) {
                line += it.w;
                hang += it.w;
                if it.brk && it.wrap { lo = max(lo, seg - tail); seg = soft; tail = 0.0; }
                else { seg += it.w; tail += it.w; }
                continue;
            }
            // An edge that closes after a break stays with what is before it.
            if it.k == IT_CLOSE && shut >= 0.0 {
                shut = up64(shut) + it.w;
                lo = max(lo, shut);
                line = up64(line) + it.w;
                continue;
            }
            shut = -1.0;
            if (it.k == IT_ATOM && follows_text(es, i, mark)) ||
                (it.k == IT_OPEN || it.k == IT_CLOSE) &&
                    (lb_mst(es, es.boxes[it.box]) >= 0 || font_size_boundary(es, it.box) ||
                     text_edge(es, i, mark, es.items.len)) {
                seg = up64(seg);
                line = up64(line);
            }
            if it.k == IT_WORD || it.k == IT_ATOM { hang = 0.0; }
            if it.k == IT_ATOM {
                var stuck = it.stuck;
                if qcell {
                    let an = es.boxes[it.box].node;
                    if an >= 0 && !es.boxes[it.box].anon && es.nodes[an].ns == 0 && es.nodes[an].name == A_IMG { stuck = 3; }
                }
                if !at_start && it.wrap && stuck & 1 == 0 { lo = max(lo, seg - tail); seg = soft; }
                at_start = false;
                tail = 0.0;
                seg += it.m;
                if it.wrap && stuck & 2 == 0 { lo = max(lo, seg); shut = seg; seg = soft; }
                line += it.w; continue; }
            // Breaking after initial preserved whitespace would leave
            // a ruby annotation above an empty first line.
            if at_start && it.k == IT_WORD && it.n == 1 && es.ltext[it.s] == 32 &&
                    es.boxes[b].ruby == 2 && s_kw(es, es.boxes[it.box].st, X_WHITE_SPACE) == W_PRE_WRAP {
                seg += if it.tab > 0.0 { tab_advance(es, it.box, ruby_tab_origin(es, b) + seg, it.tab) } else { it.w };
                line += if it.tab > 0.0 { tab_advance(es, it.box, ruby_tab_origin(es, b) + line, it.tab) } else { it.w };
                continue;
            }
            if it.k == IT_WORD { tail = 0.0; at_start = false; }
            // In pre-wrap the preserved separator hangs at a soft break.
            // It still advances the unwrapped line for max-content.
            if it.k == IT_WORD && it.wrap && it.brk && it.n == 1 && es.ltext[it.s] == 32 &&
                    s_kw(es, es.boxes[it.box].st, X_WHITE_SPACE) == W_PRE_WRAP {
                lo = max(lo, seg);
                seg = soft;
                line += if it.tab > 0.0 { tab_advance(es, it.box, ruby_tab_origin(es, b) + line, it.tab) } else { it.w };
                continue;
            }
            if it.tab > 0.0 {
                seg += tab_advance(es, it.box, ruby_tab_origin(es, b) + seg, it.tab);
                line += tab_advance(es, it.box, ruby_tab_origin(es, b) + line, it.tab);
            } else {
                seg += it.w;
                line += it.w;
            }
            if it.brk && it.wrap { lo = max(lo, seg + it.m); shut = seg + it.m; seg = soft; }
        }
        lo = max(lo, seg - tail);
        hi = max(lo, max(hi, line - hang));
        es.items.resize(mark);
        return lo, hi;
    }
    let row_flex = k == BX_FLEX && flex_is_row(es, b);
    let gap = s_len(es, es.boxes[b].st, X_COLUMN_GAP, 0.0);
    if k == BX_GRID { return grid_intrinsic(es, b, cbh); }
    let wrap = k == BX_FLEX && s_kw(es, es.boxes[b].st, X_FLEX_WRAP) != W_NOWRAP;
    // as many columns as it takes
    var col_h = es.ih;
    if wrap && !row_flex && col_h < 0.0 {
        let most = height_prop(es, b, X_MAX_HEIGHT, cbh);
        if most >= 0.0 { col_h = max(0.0, most - vedge(es, b)); }
    }
    // A balanced container measures its items first, then shares them out.
    var least: i64 = 0;
    if wrap && flex_balances(es, es.boxes[b].st) { least = flex_line_count(es, es.boxes[b].st); }
    let fmark = es.fx.len;
    let cols = wrap && !row_flex && (col_h >= 0.0 || least > 1);
    var align_left: f64[2] = [0.0, 0.0];
    var align_right: f64[2] = [0.0, 0.0];
    let rgap = s_len(es, es.boxes[b].st, X_ROW_GAP, max(es.ih, 0.0));
    var tall = 0.0;
    var wide = 0.0;
    var past = 0.0;
    var n: i64 = 0;
    var fl_lo = 0.0;
    var fl_left = 0.0;
    var fl_right = 0.0;
    let across = in_columns(es, b);
    var span_lo = 0.0;
    var span_hi = 0.0;
    var c = es.boxes[b].first;
    while c >= 0 {
        let out_ = es.boxes[c].out;
        if out_ < 3 {
            box_edges(es, c, 0.0);
            // The definite height of a row stretches its items, and a ratio
            // turns that into width.
            let tall_row = row_flex && es.ih >= 0.0 && !es.boxes[c].anon && !wrap && s_auto(es, es.boxes[c].st, X_HEIGHT) &&
                item_align(es, b, c) == W_STRETCH && !margin_auto(es, c, X_MARGIN_TOP) && !margin_auto(es, c, X_MARGIN_BOTTOM);
            let sb = es.stretch_box;
            let sh = es.stretch_h;
            if tall_row { es.stretch_box = c; es.stretch_h = max(0.0, es.ih - bx_mt(es, c) - bx_mb(es, c)); }
            var a, z = intrinsic(es, c);
            if tall_row {
                if s_auto(es, es.boxes[c].st, X_WIDTH) {
                    let r, border = preferred_ratio(es, c);
                    if r > 0.0 {
                        let w = ratio_inline(es, c, clamp_h(es, c, es.stretch_h, es.ih), r, border);
                        if es.boxes[c].kind == BX_REPL { a = w; z = w; } else { a = ratio_min_width(es, c, w); z = a; }
                    }
                }
                es.stretch_box = sb;
                es.stretch_h = sh;
            }
            let m = bx_ml(es, c) + bx_mr(es, c);
            if row_flex && !es.boxes[c].anon {
                // An item that cannot leave its flex basis contributes that.
                let ist = es.boxes[c].st;
                let base = width_prop(es, c, X_FLEX_BASIS, -1.0);
                if base >= 0.0 {
                    if s_num(es, ist, X_FLEX_GROW, 0.0) == 0.0 { a = min(a, base); z = min(z, base); }
                    if s_num(es, ist, X_FLEX_SHRINK, 1.0) == 0.0 { a = max(a, base); z = max(z, base); }
                    var least = width_prop(es, c, X_MIN_WIDTH, -1.0);
                    let most = width_prop(es, c, X_MAX_WIDTH, -1.0);
                    if s_kw(es, ist, X_MIN_WIDTH) == W_AUTO && !scrolls(es, c, X_OVERFLOW_X) {
                        let own, _own = intrinsic_free(es, c);
                        let spec = width_prop(es, c, X_WIDTH, -1.0);
                        least = if spec >= 0.0 { min(own, spec) } else { own };
                    }
                    if most >= 0.0 { a = min(a, most); z = min(z, most); }
                    if least >= 0.0 { a = max(a, least); z = max(z, least); }
                }
            }
            if row_flex {
                if s_kw(es, es.boxes[c].st, X_VISIBILITY) == W_COLLAPSE { c = es.boxes[c].next; continue; }
                if wrap { lo = max(lo, a + m); } else { lo += a + m; }
                hi += z + m;
                if n > 0 { hi += gap; if !wrap { lo += gap; } }
                n += 1;
                if least > 1 { es.fx.push(FlexI { box: c, base: z, main: 0.0, cross: 0.0, lo: 0.0, hi: 1.0e9, grow: 0.0, shrink: 0.0, frozen: false, mm: m, line: 0, order: 0.0 }); }
            }
            else if wrap {
                if cols {
                    var h = -1.0;
                    if !es.boxes[c].anon && !s_auto(es, es.boxes[c].st, X_FLEX_BASIS) { h = height_prop(es, c, X_FLEX_BASIS, es.ih); }
                    if h < 0.0 { h = height_prop(es, c, X_HEIGHT, es.ih); }
                    if h < 0.0 { let ih = es.ih; lay(es, c, z, -1.0, ih); es.ih = ih; h = es.boxes[c].h; }
                    h += bx_mt(es, c) + bx_mb(es, c);
                    if least > 0 { es.fx.push(FlexI { box: c, base: h, main: 0.0, cross: z + m, lo: 0.0, hi: 1.0e9, grow: 0.0, shrink: 0.0, frozen: false, mm: 0.0, line: 0, order: 0.0 }); }
                    else if n > 0 && tall + rgap + h > col_h + 0.01 {
                        past += wide + gap; wide = 0.0; tall = 0.0; n = 0;
                        align_left = [0.0, 0.0];
                        align_right = [0.0, 0.0];
                    }
                    if n > 0 { tall += rgap; }
                    tall += h;
                }
                // The widest margin box alone can underestimate a
                // column whose items align on a shared baseline.
                let al = item_align(es, b, c);
                if (al == W_BASELINE || al == W_LAST_BASELINE) && !vertical_context(es, c) &&
                        !margin_auto(es, c, X_MARGIN_LEFT) && !margin_auto(es, c, X_MARGIN_RIGHT) {
                    let g: i64 = if (al == W_LAST_BASELINE) != grid_reverse(es, c, false) { 1 } else { 0 };
                    let line = z * grid_baseline_fraction(es, b, false);
                    align_left[g] = max(align_left[g], bx_ml(es, c) + line);
                    align_right[g] = max(align_right[g], bx_mr(es, c) + z - line);
                    wide = max(wide, align_left[g] + align_right[g]);
                }
                wide = max(wide, z + m);
                n += 1;
                lo = max(lo, a + m);
                hi = past + wide;
            }
            else if out_ > 0 { fl_lo = max(fl_lo, a + m); if clears(es, c) { hi = max(hi, fl_left + fl_right); fl_left = 0.0; fl_right = 0.0; } if out_ == 1 { fl_left += max(0.0, z + m); } else { fl_right += max(0.0, z + m); } hi = max(hi, fl_left + fl_right); }
            else if across && spans_columns(es, c) { span_lo = max(span_lo, a + m); span_hi = max(span_hi, z + m); }
            else if (fl_left > 0.0 || fl_right > 0.0) && (is_bfc(es, c) || es.boxes[c].anon && es.boxes[c].ifc && !holds_break(es, c)) {
                // It goes beside the floats.
                lo = max(lo, a + m);
                hi = max(hi, fl_left + fl_right + z + m);
                fl_left = 0.0;
                fl_right = 0.0;
            }
            else { lo = max(lo, a + m); hi = max(hi, z + m); }
        }
        c = es.boxes[c].next;
    }
    if es.fx.len > fmark {
        let end = es.fx.len;
        let lines = balance_flex_lines(es, fmark, end, if row_flex { -1.0 } else { col_h }, if row_flex { gap } else { rgap }, least);
        var total = if row_flex { 0.0 } else { gap * ((lines - 1) as f64) };
        for l in lines {
            var size = 0.0;
            var some = false;
            for k in fmark..end {
                let f = es.fx[k];
                if f.line != l { continue; }
                if row_flex { size += (if some { gap } else { 0.0 }) + f.base + f.mm; } else { size = max(size, f.cross); }
                some = true;
            }
            total = if row_flex { max(total, size) } else { total + size };
        }
        es.fx.resize(fmark);
        hi = max(lo, total);
    }
    es.span_lo = span_lo;
    es.span_hi = span_hi;
    return max(lo, fl_lo), hi;
}

fn holds_break(es: const Es&, b: i64) -> bool {
    var c = es.boxes[b].first;
    while c >= 0 { if es.boxes[c].kind == BX_BR || es.boxes[c].kind == BX_INLINE { return true; } c = es.boxes[c].next; }
    return false;
}

// ------------------------------------------------------------------ layout
fn is_bfc(es: const Es&, b: i64, inside: bool = false) -> bool {
    if es.boxes[b].kind != BX_BLOCK { return true; }
    let parent = es.boxes[b].parent;
    // Anonymous table cells contain their children's margins just
    // like explicit cells, even when the first margin is negative.
    if es.boxes[b].anon {
        return es.boxes[b].inl || es.boxes[b].ruby != 0 || parent >= 0 && es.boxes[parent].kind == BX_ROW;
    }
    if es.axis_box == b || es.horizontal_root == b || es.boxes[b].out != 0 || es.boxes[b].inl || parent < 0 { return true; }
    let node = es.boxes[b].node;
    if node >= 0 && (control_container(es, b) || is_legend(es, b)) { return true; }
    let pk = es.boxes[parent].kind;
    if pk == BX_FLEX || pk == BX_GRID || pk == BX_ROW { return true; }
    // Seen from a box inside it, the axes may be the ones of that box.
    if !inside && es.axis_box >= 0 && reverse_block_flow(es, b) { return true; }
    let st = es.boxes[b].st;
    let fl = layout_flags(es, st);
    if es.vt_types.count > 0 && transition_scope(es, node) { return true; }
    if (fl & LF_NON_BFC_STYLE) != 0 && !es.styles[st].cols { return false; }
    if vertical_context(es, b) || (fl & LF_NO_LINE_CLAMP) == 0 && line_clamp(es, st) != 0 { return true; }
    let body_prop = node >= 0 && es.nodes[node].ns == 0 && es.nodes[node].name == A_BODY && es.boxes[parent].st >= 0 && s_kw(es, es.boxes[parent].st, X_OVERFLOW_Y) == W_VISIBLE && !root_contained(es, es.boxes[parent].st, st);
    if (!body_prop && (scroll_axis(es, st, X_OVERFLOW_Y) || scroll_axis(es, st, X_OVERFLOW_X))) || s_kw(es, st, X_ALIGN_CONTENT) != W_NORMAL { return true; }
    let d = s_kw(es, st, X_DISPLAY);
    if in_columns(es, b) { return true; }
    if d == W_FLOW_ROOT || d == W_WEBKIT_BOX || d == W_TABLE_CELL || d == W_TABLE_CAPTION || cq_type(es, st) != 0 { return true; }
    return contained(es, st) & (HOLD_LAYOUT | HOLD_PAINT) != 0;
}
// Margins adjoining the top of b: positive part and negative part.
fn margin_join(a: f64, b: f64) -> f64 {
    if a >= 0.0 && b >= 0.0 { return max(a, b); }
    if a < 0.0 && b < 0.0 { return min(a, b); }
    return a + b;
}
fn top_collapses(es: const Es&, b: i64) -> bool {
    return es.boxes[b].kind == BX_BLOCK && bx_pt(es, b) == 0.0 && bx_bt(es, b) == 0.0 && !is_bfc(es, b);
}
// In quirks mode percentage heights look past blocks without a height.
fn quirk_height(es: const Es&, b: i64) -> bool {
    return es.quirks && es.boxes[b].kind == BX_BLOCK && es.boxes[b].out < 3 && !is_cell(es, b);
}
fn quirk_body(es: const Es&, b: i64) -> bool {
    let n = es.boxes[b].node;
    return n >= 0 && !es.boxes[b].anon && es.nodes[n].ns == 0 && es.nodes[n].name == A_BODY && es.boxes[b].parent == es.root_box;
}
// A default margin of the kind quirks mode drops at the top of body.
fn quirk_margin(es: Es&, b: i64, m: f64) -> bool {
    let n = es.boxes[b].node;
    if n < 0 || es.boxes[b].anon || m <= 0.0 || es.nodes[n].ns != 0 { return false; }
    let k = es.nodes[n].name;
    var em = 1.0;
    if k == A_H1 { em = 0.67; } else if k == A_H2 { em = 0.83; } else if k == A_H4 { em = 1.33; } else if k == A_H5 { em = 1.67; } else if k == A_H6 { em = 2.33; }
    else if k != A_P && k != A_UL && k != A_OL && k != A_DL && k != A_PRE && k != A_H3 && k != A_BLOCKQUOTE { return false; }
    return abs(m - em * s_fs(es, es.boxes[b].st)) < 0.02;
}
// Only in-flow margins adjoining the container edge are trimmed. Leave
// the specified margins intact for CSSOM and subsequent layout passes.
fn trims_margin(es: const Es&, b: i64, start: bool) -> bool {
    if es.boxes[b].anon || es.boxes[b].kind != BX_BLOCK { return false; }
    let k = s_kw(es, es.boxes[b].st, X_MARGIN_TRIM);
    if k == W_BLOCK { return true; }
    if k < 0 || k == W_NONE { return false; }
    if start { return str_eq_ascii(es, k, "block-start"); }
    return str_eq_ascii(es, k, "block-end");
}
fn trailing_margin(es: const Es&, b: i64, c: i64) -> f64 {
    let m = bx_mb(es, c);
    if m == 0.0 || es.boxes[c].out != 0 || !trims_margin(es, b, false) { return m; }
    var next = es.boxes[c].next;
    while next >= 0 {
        if es.boxes[next].out == 0 { return m; }
        next = es.boxes[next].next;
    }
    return 0.0;
}
// The top margin of b once its first children's margins collapse into it.
// `past` also takes in children that ask for clearance, as if there were none.
// What the answers of the next functions depend on besides the box and the
// room. Every level of nesting asks again, so what is this deep below the box
// that is asked about is kept for one layout.
const TOP_DEEP: i64 = 8;
fn top_key(es: const Es&, past: bool) -> i64 {
    var k = es.axis_box * 16;
    if past { k += 1; }
    if es.quirk_top { k += 2; }
    if es.axis_lr { k += 4; }
    if es.axis_sideways { k += 8; }
    return k;
}
recursive fn collapsed_top(es: Es&, b: i64, cbw: f64, past: bool = false, deep: i64 = 0) -> f64 {
    var m = bx_mt(es, b);
    if es.quirk_top && quirk_margin(es, b, m) { m = 0.0; }
    if es.boxes[b].ifc || !top_collapses(es, b) || trims_margin(es, b, true) { return m; }
    var c = es.boxes[b].first;
    while c >= 0 && es.boxes[c].out != 0 { c = es.boxes[c].next; }
    if c < 0 { return m; }
    if !past && clears(es, c) { return m; }
    let key = top_key(es, past);
    if deep >= TOP_DEEP {
        let hit = es.top_memos.get(b * 2);
        if hit { if hit.key == key && hit.room == cbw { return hit.top; } }
    }
    // Percentages are of the room inside this box.
    var room = cbw;
    if cbw >= 0.0 && !es.boxes[b].anon {
        if (layout_flags(es, es.boxes[b].st) & LF_FIXED_BLOCK_OK) != 0 || !es.boxes[c].anon && s_pct(es, es.boxes[c].st, X_MARGIN_TOP) {
            room = max(0.0, block_width(es, b, cbw) - hedge(es, b));
        }
    }
    // The margins of what has no height join on both sides of it, so that what
    // comes next meets the parent's top edge as well.
    var taken = 0.0;
    while true {
        box_edges(es, c, room);
        // One that has to go below the floats has its margin above it there.
        if taken > 0.0 && is_bfc(es, c) && taken + block_width(es, c, room) > room && sv(es, es.boxes[c].st, X_WIDTH).k == CV_LEN { break; }
        m = margin_join(m, collapsed_top(es, c, room, past, deep + 1));
        if !margins_meet(es, c, room, deep + 1) { break; }
        m = margin_join(m, bx_mb(es, c));
        taken += floats_width(es, c, room);
        c = es.boxes[c].next;
        while c >= 0 && es.boxes[c].out != 0 { taken += floats_width(es, c, room); c = es.boxes[c].next; }
        if c < 0 || !past && clears(es, c) { break; }
    }
    if deep >= TOP_DEEP { es.top_memos.insert(b * 2, TopMemo { key: key, room: cbw, top: m }); }
    return m;
}
// Will this child, with its edges known, have no height for its margins to be
// on either side of? Asked before it is laid out.
recursive fn margins_meet(es: Es&, b: i64, cbw: f64, deep: i64 = 0) -> bool {
    if es.boxes[b].ifc && !no_lines(es, b) { return false; }
    let x = es.boxes[b];
    if x.kind != BX_BLOCK || is_bfc(es, b) || vedge(es, b) != 0.0 || lb_marker(es, x) >= 0 { return false; }
    if !x.anon {
        if height_prop(es, b, X_HEIGHT, -1.0) > 0.0 && height_prop(es, b, X_MAX_HEIGHT, -1.0) != 0.0 || (layout_flags(es, x.st) & LF_NO_ASPECT) == 0 || height_prop(es, b, X_MIN_HEIGHT, -1.0) > 0.0 { return false; }
    }
    return contents_meet(es, b, cbw, deep);
}
recursive fn contents_meet(es: Es&, b: i64, cbw: f64, deep: i64 = 0) -> bool {
    if es.boxes[b].ifc { return no_lines(es, b); }
    var c = es.boxes[b].first;
    if c < 0 { return true; }
    let key = if deep >= TOP_DEEP { top_key(es, false) } else { 0 };
    if deep >= TOP_DEEP {
        let hit = es.top_memos.get(b * 2 + 1);
        if hit { if hit.key == key && hit.room == cbw { return hit.meet; } }
    }
    var meet = true;
    while meet && c >= 0 {
        if es.boxes[c].out == 0 {
            box_edges(es, c, cbw);
            meet = margins_meet(es, c, cbw, deep + 1);
        }
        c = es.boxes[c].next;
    }
    if deep >= TOP_DEEP { es.top_memos.insert(b * 2 + 1, TopMemo { key: key, room: cbw, meet: meet }); }
    return meet;
}
// How wide the floats in this box are for certain, before they are laid out.
recursive fn floats_width(es: Es&, b: i64, cbw: f64) -> f64 {
    let x = es.boxes[b];
    if x.out == 1 || x.out == 2 {
        if x.anon || x.st < 0 { return 0.0; }
        let w = sv(es, x.st, X_WIDTH);
        return if w.k == CV_LEN { max(0.0, w.a + w.b * max(cbw, 0.0)) } else { 0.0 };
    }
    var sum = 0.0;
    if x.out != 0 { return sum; }
    var c = x.first;
    while c >= 0 { sum += floats_width(es, c, cbw); c = es.boxes[c].next; }
    return sum;
}
// Is there nothing in this inline content that makes a line?
recursive fn no_lines(es: Es&, b: i64) -> bool {
    var c = es.boxes[b].first;
    while c >= 0 {
        let x = es.boxes[c];
        if x.out == 0 {
            if x.kind == BX_TEXT { if !ws_collapses(es, x.st) || !white_text(es, c) { return false; } }
            else if x.kind != BX_INLINE || x.st < 0 || (layout_flags(es, x.st) & LF_ZERO_EDGES) == 0 || !no_lines(es, c) { return false; }
        }
        c = es.boxes[c].next;
    }
    return true;
}
// Where the floats end that the first descendants of b are to clear, or -1
// when none of those clears any. Floats that b moves can't be passed.
fn top_clear_end(es: const Es&, b: i64) -> f64 {
    var end = -1.0;
    var own = false;
    var p = b;
    while !es.boxes[p].ifc && top_collapses(es, p) && !trims_margin(es, p, true) {
        var c = es.boxes[p].first;
        while c >= 0 && es.boxes[c].out != 0 { if es.boxes[c].out < 3 { own = true; } c = es.boxes[c].next; }
        if c < 0 { break; }
        if clears(es, c) { end = if own { 1.0e9 } else { max(end, floats_bottom(es, float_side(es, c, X_CLEAR))) }; }
        p = c;
    }
    return end;
}
fn clears(es: const Es&, b: i64) -> bool {
    if es.boxes[b].anon || es.boxes[b].st < 0 { return false; }
    let st = es.boxes[b].st;
    let fl = layout_flags(es, st);
    if (fl & LF_NO_CLEAR) != 0 { return false; }
    return s_kw(es, st, X_CLEAR) != W_NONE;
}

// Is the height of b limited by that of its contents?
fn content_limited(es: const Es&, b: i64) -> bool {
    let x = es.boxes[b];
    if x.anon || (layout_flags(es, x.st) & LF_NO_CLAMP_H) != 0 || is_cell(es, b) { return false; }
    if x.kind != BX_BLOCK && x.kind != BX_FLEX && x.kind != BX_GRID || vertical_context(es, b) { return false; }
    return size_intrinsic(s_kw(es, x.st, X_MAX_HEIGHT)) || size_intrinsic(s_kw(es, x.st, X_MIN_HEIGHT));
}
const NATURAL_TURN: u8 = 128;     // marks a LayMemo that holds only a natural height
// How high the contents make b, which is h high itself. In a block they can
// be shares of h.
recursive fn natural_height(es: Es&, b: i64, bw: f64, h: f64, cbh: f64) -> f64 {
    let x = es.boxes[b];
    let flows = x.kind == BX_BLOCK && !vertical_context(es, b) && content_limited(es, b);
    // Asked again for each layout of the box around it, which would double
    // the work with every level of nesting.
    let keep = flows && x.first >= 0 && es.floats.len == es.fl_mark &&
        !es.paginating && !es.flow_reuse && es.subs.len == 0 && es.pad_shim_box < 0;
    let turn = if es.axis_box < 0 { NATURAL_TURN } else { NATURAL_TURN + (if es.axis_lr { 2 } else { 1 }) + (if es.axis_sideways { 2 } else { 0 }) };
    if keep {
        while es.lay_last.len <= b { es.lay_last.push(-1); es.lay_debt.push(-1); }
        var at = es.lay_last[b] as i64;
        for _i in 16 {
            if at < 0 { break; }
            let m = es.lay_memos[at];
            if m.turn == turn && m.bw == bw && m.bh == h && m.ih == es.ih { return m.h; }
            at = m.prev as i64;
        }
    }
    if flows {
        lay(es, b, bw, h, cbh);
        let natural = lb_cont(es, es.boxes[b]) + vedge(es, b);
        if keep {
            es.lay_memos.push(LayMemo { prev: es.lay_last[b], turn: turn, bw: bw, bh: h, ih: es.ih, h: natural });
            es.lay_last[b] = es.lay_memos.len as i32 - 1;
        }
        return natural;
    }
    lay(es, b, bw, MEASURE_CONTENT, cbh);
    return es.boxes[b].h;
}
// The height h within its limits, for contents that are `natural` high.
fn content_clamp(es: Es&, b: i64, h: f64, natural: f64, cbh: f64) -> f64 {
    let st = es.boxes[b].st;
    var most = height_prop(es, b, X_MAX_HEIGHT, cbh);
    if size_intrinsic(s_kw(es, st, X_MAX_HEIGHT)) { most = natural; }
    var least = height_prop(es, b, X_MIN_HEIGHT, cbh);
    if size_intrinsic(s_kw(es, st, X_MIN_HEIGHT)) { least = natural; }
    var size = h;
    if most >= 0.0 { size = min(size, most); }
    return max(max(size, least), vedge(es, b));
}
// A content-based column flex basis ignores the preferred height.
const MEASURE_CONTENT: f64 = -2.0;
// Lay out b with border-box width bw. bh >= 0 forces the border-box height;
// cbh is the containing block's height, or -1 when indefinite.
recursive fn lay(es: Es&, b: i64, bw: f64, bh: f64, cbh: f64) {
    if bh == -1.0 && content_limited(es, b) {
        let h = height_prop(es, b, X_HEIGHT, cbh);
        if h >= 0.0 {
            let natural = natural_height(es, b, bw, h, cbh);
            lay(es, b, bw, content_clamp(es, b, h, natural, cbh), cbh);
            return;
        }
    }
    let bfc = is_bfc(es, b);
    let li = es.boxes[b].lay;
    if li >= 0 {
        let bl = es.b_lay[li];
        if (bfc || es.flow_reuse) && bl.lw == bw && bl.lh == bh && bl.lc == cbh && b != es.pad_shim_box { if es.boxes[b].pct { es.pct_miss += 1; } return; }
        // A one-line block with a fixed origin only changes its right edge.
        if es.flow_reuse && bl.line_fit >= 0.0 && bw >= bl.line_fit && bl.lh == bh && bl.lc == cbh {
            es.boxes[b].w = bw;
            es.b_lay[li].lw = bw;
            if es.boxes[b].pct { es.pct_miss += 1; }
            return;
        }
    }
    let vc = !es.boxes[b].anon && (layout_flags(es, es.boxes[b].st) & LF_NON_BFC_STYLE) == 0 && vertical_context(es, b);
    let kept = bfc && !vc && lay_kept(es, b);
    var memo = LayMemo {};
    if kept {
        let x = es.boxes[b];
        memo = LayMemo { known: x.known, turn: if es.axis_box < 0 { 0 } else { (if es.axis_lr { 2 } else { 1 }) + (if es.axis_sideways { 2 } else { 0 }) }, bw: bw, bh: bh, cbh: cbh, ih: es.ih, edges: if x.edges >= 0 { es.b_edges[x.edges] } else { BoxEdges {} } };
        if es.lay_paying != b && lay_known(es, b, memo) { return; }
    }
    es.boxes[b].owed = false;
    es.lay_depth += 1;
    let misses = es.pct_miss;
    let cl = es.clamp;
    if bfc { es.clamp = LineClamp {}; }
    if vc { let _w, _f, _l = orthogonal_metrics(es, b, bw, bh, cbh); }
    else if es.axis_box >= 0 && reverse_block_flow(es, b) { lay_reverse_block(es, b, bw, bh, cbh); }
    else {
        lay_new(es, b, bw, bh, cbh, bfc);
        // A box with layout containment has no baseline.
        if bfc && !es.boxes[b].anon && bx_b0(es, b) >= 0.0 && contained(es, es.boxes[b].st) & HOLD_LAYOUT != 0 {
            // A cell then goes by the bottom of its contents.
            let line = if s_kw(es, es.boxes[b].st, X_DISPLAY) == W_TABLE_CELL { es.boxes[b].h - lb_bb(es, es.boxes[b]) - lb_pb(es, es.boxes[b]) } else { -1.0 };
            bx_set_b0(es, b, line);
            bx_set_b1(es, b, line);
        }
        if es.has_math && !es.boxes[b].anon {
            let kind = math_token(es, b);
            if kind != MG_ROW { math_trim(es, b, cbh); }
            if kind == MG_OP { math_shape(es, b, cbh); }
            else if es.boxes[b].kind == BX_TABLE && math_node(es, es.boxes[b].node) == MG_TABLE {
                // The middle of a table is on the math axis.
                let base = es.boxes[b].h / 2.0 + math_measure(es, es.boxes[b].st, MC_AXIS);
                bx_set_b0(es, b, base);
                bx_set_b1(es, b, base);
            }
        }
        // A scroll container exports baselines within its border box,
        // even if the corresponding lines overflow the scrollport.
        if bfc && !es.boxes[b].anon && (layout_flags(es, es.boxes[b].st) & LF_OVF_VISIBLE) == 0 && scrolls(es, b, X_OVERFLOW_Y) {
            let h = es.boxes[b].h;
            let first = bx_b0(es, b);
            let last = bx_b1(es, b);
            if first != -1.0 { bx_set_b0(es, b, min(h, max(0.0, first))); }
            if last != -1.0 { bx_set_b1(es, b, min(h, max(0.0, last))); }
        }
    }
    if bfc { es.clamp = cl; }
    es.boxes[b].pct = es.pct_miss != misses;
    es.lay_depth -= 1;
    if kept && es.lay_paying != b {
        memo.h = es.boxes[b].h; memo.b0 = bx_b0(es, b); memo.b1 = bx_b1(es, b);
        memo.mbo = bx_mbo(es, b); memo.cdy = bx_cdy(es, b); memo.cont = lb_cont(es, es.boxes[b]); memo.pct = es.boxes[b].pct;
        memo.prev = es.lay_last[b];
        es.lay_last[b] = es.lay_memos.len as i32;
        es.lay_memos.push(memo);
    }
    if es.lay_owed && es.lay_depth == 0 && es.axis_box < 0 { es.lay_owed = false; lay_owing(es, b); }
}
// Flexboxes and grids lay their items out at several sizes, and end with one
// they had tried before. Doing it all again would double the work with every
// level of nesting. So a box takes the size that such a layout came to, and
// owes its contents until the outermost box is done.
fn lay_kept(es: Es&, b: i64) -> bool {
    let x = es.boxes[b];
    // A table moves what is in its cells, and columns lay out more than once.
    if x.first < 0 || x.ifc || x.anon || is_cell(es, b) || in_columns(es, b) || x.kind != BX_FLEX && x.kind != BX_GRID && x.kind != BX_BLOCK { return false; }
    if es.paginating || es.flow_reuse || es.col_deep > 0 || es.subs.len > 0 || es.pad_shim_box >= 0 { return false; }
    while es.lay_last.len <= b { es.lay_last.push(-1); es.lay_debt.push(-1); }
    return true;
}
fn lay_known(es: Es&, b: i64, want: const LayMemo&) -> bool {
    var at = es.lay_last[b] as i64;
    var tries: i64 = 0;
    while at >= 0 && tries < 64 {
        let m = es.lay_memos[at];
        if m.bw == want.bw && m.bh == want.bh && m.cbh == want.cbh && m.ih == want.ih && m.known == want.known && m.turn == want.turn && same_edges(m.edges, want.edges) {
            es.boxes[b].w = m.bw; es.boxes[b].h = m.h;
            bx_set_b0(es, b, m.b0); bx_set_b1(es, b, m.b1); bx_set_mbo(es, b, m.mbo); bx_set_cdy(es, b, m.cdy); bx_set_cont(es, b, m.cont);
            bx_set_lw(es, b, m.bw); bx_set_lh(es, b, m.bh); bx_set_lc(es, b, m.cbh);
            es.boxes[b].pct = m.pct;
            if m.pct { es.pct_miss += 1; }
            es.boxes[b].owed = true;
            es.lay_owed = true;
            es.lay_debt[b] = at as i32;
            return true;
        }
        at = m.prev as i64;
        tries += 1;
    }
    return false;
}
// Put in place what b and the boxes in it owe, from the outside in.
recursive fn lay_owing(es: Es&, b: i64) {
    if es.boxes[b].owed {
        let m = es.lay_memos[es.lay_debt[b]];
        // Its container may have given it another size since.
        let as_placed = es.boxes[b];
        let known = as_placed.known;
        // Measuring may have changed its edges.
        let edges = if as_placed.edges >= 0 { es.b_edges[as_placed.edges] } else { BoxEdges {} };
        if as_placed.edges >= 0 { es.b_edges[as_placed.edges] = m.edges; }
        let ih = es.ih;
        let misses = es.pct_miss;
        let paying = es.lay_paying;
        es.boxes[b].known = m.known;
        es.ih = m.ih;
        bx_set_lw(es, b, -1.0); bx_set_lh(es, b, -3.0);
        es.lay_paying = b;
        es.lay_depth += 1;
        lay(es, b, m.bw, m.bh, m.cbh);
        es.lay_depth -= 1;
        es.lay_paying = paying;
        es.pct_miss = misses;
        es.ih = ih;
        es.boxes[b].known = known;
        if as_placed.edges >= 0 { es.b_edges[as_placed.edges] = edges; }
        es.boxes[b].w = as_placed.w;
        es.boxes[b].h = as_placed.h;
    }
    var c = es.boxes[b].first as i64;
    while c >= 0 { lay_owing(es, c); c = es.boxes[c].next; }
}
// A frameset partitions its allocated rectangle, including nested sets.
// Resolve pixels, then percentages of the space between separators, then
// divide the remainder among star tracks. Round cumulative edges to keep
// the last track flush with the containing rectangle.
fn frame_tracks(es: const Es&, value: i64, size: f64, gap: f64, tracks: f64[>..]&) {
    if value < 0 || es.strs[value].len == 0 { tracks.push(size); return; }
    let text = str_units(es, value);
    var kinds: i64[>..] = [];
    var sums: f64[3] = [0.0, 0.0, 0.0];
    var start: i64 = 0;
    for i in text.len + 1 {
        if i < text.len && text[i] != 44 { continue; }
        if i == text.len && i == start { break; }
        var end = i;
        while end > start && is_css_space(text[end - 1]) { end -= 1; }
        var k: i64 = 0;
        if end > start && text[end - 1] == 37 { k = 1; end -= 1; }
        else if end > start && text[end - 1] == 42 { k = 2; end -= 1; }
        var weight = units_to_num(text[start..end]);
        if !(weight > 0.0 && weight < 1.0e12) { weight = if k == 2 { 1.0 } else { 0.0 }; }
        kinds.push(k); tracks.push(weight); sums[k] += weight;
        start = i + 1;
    }
    let span = max(0.0, size - gap * ((tracks.len - 1) as f64));
    let px = min(sums[0], span);
    let pct = min(sums[1] * span / 100.0, span - px);
    var shares: f64[3] = [px, pct, span - px - pct];
    if sums[2] == 0.0 { shares[if sums[1] > 0.0 { 1 } else { 0 }] += shares[2]; }
    var edge = 0.0;
    for i in tracks.len {
        let k = kinds[i];
        let prev = floor(edge);
        if sums[k] > 0.0 { edge += tracks[i] * shares[k] / sums[k]; }
        tracks[i] = if i + 1 == tracks.len { span - prev } else { floor(edge) - prev };
    }
}
fn size_frameset(es: Es&, b: i64, w: f64, h: f64) {
    let n = es.boxes[b].node;
    let border = attr_get(es, n, atom(es, "frameborder"));
    let off = border >= 0 && (str_eq_ascii(es, border, "0") || str_is_nocase(es, border, "no"));
    let gap = if off { 0.0 } else { html_dimension(es, n, atom(es, "border"), 6) };
    var rows: f64[>..] = []; var cols: f64[>..] = [];
    frame_tracks(es, attr_get(es, n, atom(es, "rows")), h, gap, rows);
    frame_tracks(es, attr_get(es, n, atom(es, "cols")), w, gap, cols);
    var x = 0.0; var y = 0.0; var row: i64 = 0; var col: i64 = 0;
    var c = es.boxes[b].first;
    while c >= 0 {
        let tag = node_code(es, es.boxes[c].node);
        if tag == HT_FRAME || tag == HT_FRAMESET {
            box_edges(es, c, w);
            es.boxes[c].x = x; es.boxes[c].y = y;
            if row < rows.len {
                es.boxes[c].w = cols[col]; es.boxes[c].h = rows[row];
                x += cols[col] + gap;
                col += 1;
                if col == cols.len { col = 0; x = 0.0; y += rows[row] + gap; row += 1; }
            } else { es.boxes[c].w = 0.0; es.boxes[c].h = 0.0; }
        }
        c = es.boxes[c].next;
    }
}

recursive fn lay_new(es: Es&, b: i64, bw: f64, bh: f64, cbh: f64, bfc: bool) {
    let kind = es.boxes[b].kind;
    let st = es.boxes[b].st;
    let anon = es.boxes[b].anon;
    let out_ = es.boxes[b].out;
    let inl = es.boxes[b].inl;
    let ifc = es.boxes[b].ifc;
    let node = es.boxes[b].node;
    let parent = es.boxes[b].parent;
    let leg = bx_leg(es, b);
    let li = bx_lay_at(es, b);
    es.b_lay[li].line_fit = -1.0;
    es.b_lay[li].lw = bw;
    es.b_lay[li].lh = bh;
    es.b_lay[li].lc = cbh;
    es.b_lay[li].b0 = -1.0;
    es.b_lay[li].b1 = -1.0;
    es.boxes[b].w = bw;
    es.boxes[b].f0 = es.frags.len as i32;
    es.boxes[b].fn_ = 0;
    if es.boxes[b].ext >= 0 {
        let ex = es.boxes[b].ext;
        es.b_ext[ex].cdy = 0.0;
        es.b_ext[ex].ruby_count = 0;
        es.b_ext[ex].ruby_rise = 0.0;
        es.b_ext[ex].ruby_leading = 0.0;
        es.b_ext[ex].ruby_under = false;
        es.b_ext[ex].mark_before = 0.0;
        es.b_ext[ex].mark_after = 0.0;
        es.b_ext[ex].visible_frags = -1;
        es.b_ext[ex].sl_n = 0;
        es.b_ext[ex].col_skip = 0.0;
        // An absolute box gets its static column before its own layout.
        if out_ < 3 { es.b_ext[ex].col_first = 0; }
        es.b_ext[ex].before_clip = -1;
        es.b_ext[ex].copies_n = 0;
        es.b_ext[ex].parallel_columns = false;
        es.b_ext[ex].column_tail = false;
        es.b_ext[ex].cr_n = 0;
    }
    let legend = legend_of(es, b);
    var legend_at: i64 = -1;
    if legend >= 0 {
        // A percentage on the legend uses the full content height,
        // before the legend displaces the other children.
        var basis = bh;
        if basis < 0.0 && bh != MEASURE_CONTENT { basis = height_prop(es, b, X_HEIGHT, cbh); }
        if basis >= 0.0 { basis = max(0.0, basis - sizing_vedge(es, b)); }
        lay_legend(es, b, legend, bw, basis);
        legend_at = box_unlink(es, b, legend);
    }
    else if leg > 0.0 { bx_set_bt(es, b, bx_bt(es, b) - (leg)); bx_set_leg(es, b, 0.0); bx_set_leg_off(es, b, 0.0); }
    if b == es.pad_shim_box && (es.pad_shim_top != 0.0 || es.pad_shim_bot != 0.0) {
        bx_set_pt(es, b, bx_pt(es, b) + es.pad_shim_top);
        bx_set_pb(es, b, bx_pb(es, b) + es.pad_shim_bot);
    }
    // Replaced boxes return before child layout. Their own bottom
    // margin must still participate in the following sibling's gap.
    bx_set_mbo(es, b, bx_mb(es, b));
    let ve = vedge(es, b);
    var cw = max(0.0, bw - hedge(es, b));
    if kind == BX_REPL {
        var h = bh;
        if h < 0.0 {
            h = replaced_height(es, b, bw, cbh, bh == MEASURE_CONTENT);
            if bh != MEASURE_CONTENT { h = clamp_h(es, b, h, cbh, bw); }
        }
        es.boxes[b].h = h;
        replaced_baseline(es, b);
        return;
    }
    let fl = if anon { 0 } else { layout_flags(es, st) };
    if !anon && (style_flags(es, st) & SF_OVF) != 0 && scroll_axis(es, st, X_OVERFLOW_Y) && clips_content(es, b) {
        let gap, both = stable_gutter(es, st);
        if gap > 0.0 {
            let at_start = if es.axis_box >= 0 { es.axis_lr && es.axis_sideways } else { s_kw(es, st, X_DIRECTION) == W_RTL };
            let ext = bx_ext_at(es, b);
            let one = gap as! u8;
            es.b_ext[ext].gutters = Gutters {
                l: if at_start || both { one } else { 0 },
                r: if !at_start || both { one } else { 0 },
            };
            cw = max(0.0, cw - gap - (if both { gap } else { 0.0 }));
        }
    }
    var h = bh;
    if h < 0.0 && bh != MEASURE_CONTENT { h = height_prop(es, b, X_HEIGHT, cbh); if h >= 0.0 { h = clamp_h(es, b, h, cbh); } }
    var by_ratio = false;
    if h < 0.0 && !anon && ((fl & LF_NO_ASPECT) == 0 || kind == BX_REPL) {
        let ar, border = preferred_ratio(es, b);
        if ar > 0.0 {
            by_ratio = true;
            let measured = if border { bw } else { cw };
            let derived = ratio_height_units(measured, ar) / 64.0;
            h = if border { derived } else { derived + ve };
            if bh != MEASURE_CONTENT { h = clamp_h(es, b, h, cbh); }
        }
        let vh = sv(es, st, X_HEIGHT);
        if by_ratio && bh != MEASURE_CONTENT && vh.k == CV_SIZE && vh.b == W_AUTO as f64 {
            h = clamp_h(es, b, sized_box(es, b, vh, h, ve, cbh), cbh);
        }
    }
    let sz_less = if !anon && ((fl & LF_NON_BFC_STYLE) == 0 || es.vt_sized.count > 0) { sizeless(es, b) } else { 0 };
    let fallback = if sz_less & 2 != 0 { contained_length(es, b, true) } else { -1.0 };
    if h < 0.0 && sz_less & 2 != 0 {
        var size = fallback;
        if fallback < 0.0 && kind == BX_GRID {
            let _lo, hi = empty_grid_size(es, b, true, cbh);
            size = hi;
        }
        if size >= 0.0 { h = clamp_h(es, b, size + sizing_vedge(es, b), cbh); }
    }
    var ch = -1.0;
    es.boxes[b].quirk_h = false;
    if h >= 0.0 && es.boxes[b].known != 2 { ch = max(0.0, h - ve); }
    else if kind == BX_BLOCK && (anon || s_kw(es, st, X_DISPLAY) == W_INLINE) { ch = cbh; }
    else if quirk_height(es, b) {
        // percentage heights look past auto-height blocks, up to the viewport
        es.boxes[b].quirk_h = true;
        if parent < 0 { ch = max(0.0, es.icb.h - bx_mt(es, b) - bx_mb(es, b) - ve); }
        else if es.boxes[parent].kind == BX_BLOCK || inl {
            ch = cbh;
            if quirk_body(es, b) { ch = max(0.0, ch - bx_mt(es, b) - bx_mb(es, b) - ve); }
            else if node >= 0 && !anon && es.nodes[node].ns == 0 && es.nodes[node].name == A_BODY { ch = es.icb.h; }
        }
    }
    // floats of a new formatting context start afresh
    let fm = es.fl_mark;
    let ox = es.bfc_x;
    let oy = es.bfc_y;
    let room = es.ruby_clearance;
    if lay_has_ruby || es.has_emphasis {
        // An annotation can occupy padding, but cannot cross the
        // block's border or escape a new formatting context.
        if bfc || bx_bt(es, b) > 0.0 { es.ruby_clearance = 0.0; }
        es.ruby_clearance += bx_pt(es, b);
    }
    if bfc { es.fl_mark = es.floats.len; es.bfc_x = 0.0; es.bfc_y = 0.0; }
    let ih = es.ih;
    es.ih = ch;
    var content = 0.0;
    es.boxes[b].vertical_stack = false;
    var lines: i64 = 0;
    if kind == BX_BLOCK && !anon && (fl & LF_NO_LINE_CLAMP) == 0 { lines = line_clamp(es, st); }
    // The contents of a fieldset and its legend have independent
    // formatting contexts. A multicol container fragments its lines.
    if lines != 0 && (is_el(es, node, A_FIELDSET) || es.styles[st].cols && in_columns(es, b)) { lines = 0; }
    if lines != 0 {
        var bottom = -1.0;
        if lines < 0 || sv(es, st, X_MAX_LINES).b == 1.0 {
            let limit = if h >= 0.0 { h } else { height_prop(es, b, X_MAX_HEIGHT, cbh) };
            if limit >= 0.0 { bottom = max(0.0, clamp_h(es, b, limit, cbh) - ve); }
        }
        es.clamp = LineClamp { left: lines, root: b, bottom: bottom, dots: block_mark(es, st) };
    }
    if es.boxes[b].ruby == 1 { content = lay_ruby(es, b, cw); }
    else if kind == BX_BLOCK && !anon && node_code(es, node) == HT_FRAMESET {
        content = max(0.0, ch);
        size_frameset(es, b, cw, content);
        var child = es.boxes[b].first;
        while child >= 0 {
            let code = node_code(es, es.boxes[child].node);
            if code == HT_FRAME || code == HT_FRAMESET {
                lay(es, child, es.boxes[child].w, es.boxes[child].h, content);
            }
            child = es.boxes[child].next;
        }
    }
    else if kind == BX_FLEX { content = lay_flex(es, b, cw, ch, cbh); }
    else if kind == BX_GRID { content = lay_grid(es, b, cw, ch); }
    else if kind == BX_MATH { content = lay_math(es, b, cw, ch); }
    else if kind == BX_TABLE { content = lay_table(es, b, cw, ch); }
    else if bfc && !anon && ((fl & LF_NON_BFC_STYLE) == 0 || es.styles[st].cols) && in_columns(es, b) { content = lay_columns(es, b, cw, ch, cbh); }
    else if ifc { content = lay_inline(es, b, cw, ch); }
    else { content = lay_blocks(es, b, cw, ch, h < 0.0); }
    es.ih = ih;
    if legend >= 0 { box_relink(es, b, legend, legend_at); }
    if lines != 0 && es.clamp.over && es.clamp.box >= 0 { clamp_lines(es); }
    if content == 0.0 && !anon && (kind == BX_BLOCK || kind == BX_GRID || kind == BX_FLEX && es.boxes[b].first < 0) &&
        es.boxes[b].node >= 0 && sel_editing_host(es, es.boxes[b].node) { content = line_height(es, st); }
    let laid_out_content = content;
    if sz_less & 2 != 0 { content = max(0.0, fallback); }
    // a marker beside nothing still has its line
    if content == 0.0 && bx_marker(es, b) >= 0 && kind == BX_BLOCK { content = line_height(es, st); }
    if bfc {
        if sz_less & 2 != 0 { es.floats.resize(es.fl_mark); }
        // Floats in a clamped formatting context clip to its block end.
        if lines == 0 { for i in es.fl_mark..es.floats.len { content = max(content, es.floats[i].y1); } }
        es.floats.resize(es.fl_mark);
        es.fl_mark = fm;
        es.bfc_x = ox;
        es.bfc_y = oy;
    }
    es.ruby_clearance = room;
    let cpar = es.boxes[b].parent;
    if cpar >= 0 && es.boxes[cpar].kind == BX_ROW || content_limited(es, b) { bx_set_cont(es, b, content); }
    if !anon && bh < 0.0 && bh != MEASURE_CONTENT {
        let vh = sv(es, st, X_HEIGHT);
        if h < 0.0 && vh.k == CV_SIZE && vh.b >= 0.0 {
            h = clamp_h(es, b, sized_box(es, b, vh, content + ve, ve, cbh), cbh);
        }
        if (fl & LF_NO_CLAMP_H) == 0 {
            let hi = sv(es, st, X_MAX_HEIGHT);
            let lo = sv(es, st, X_MIN_HEIGHT);
            if hi.k == CV_SIZE && size_intrinsic(hi.b as i64) {
                if h < 0.0 { h = content + ve; }
                h = clamp_h(es, b, min(h, sized_box(es, b, hi, content + ve, ve, cbh)), cbh);
            }
            if lo.k == CV_SIZE && (size_intrinsic(lo.b as i64) || lo.b == W_AUTO as f64) {
                if h < 0.0 { h = clamp_h(es, b, content + ve, cbh); }
                let basis = if lo.b == W_AUTO as f64 && (!by_ratio || scrolls(es, b, X_OVERFLOW_Y)) { ve } else { content + ve };
                h = max(h, sized_box(es, b, lo, basis, ve, cbh));
            }
        }
    }
    if h < 0.0 {
        // A size-contained fieldset still lays out its caption and
        // aligns its children, but the caption cannot grow auto height.
        let inset = if legend >= 0 && sz_less & 2 != 0 { bx_leg(es, b) } else { 0.0 };
        h = if bh == MEASURE_CONTENT { max(ve, content + ve - inset) } else { clamp_h(es, b, content + ve - inset, cbh) };
        // A capped box ends before its overflowing last child. Their
        // bottom margins are no longer adjoining.
        if h < content + ve && bx_mbo(es, b) != bx_mb(es, b) {
            bx_set_mbo(es, b, bx_mb(es, b));
        }
        if es.quirks && node >= 0 && !anon && out_ == 0 && kind == BX_BLOCK && !inl && s_kw(es, st, X_HEIGHT) == W_AUTO {
            // html fills the viewport and body fills html in quirks mode.
            let top = doc_element(es);
            let fill = if cbh >= 0.0 { cbh } else { es.icb.h };
            if node == top { h = max(h, fill - bx_mt(es, b) - bx_mb(es, b)); }
            else if es.nodes[node].name == A_BODY && es.nodes[node].parent == top && es.nodes[node].ns == 0 {
                let mt = collapsed_top(es, b, bw + bx_ml(es, b) + bx_mr(es, b));
                h = max(h, fill - mt - bx_mbo(es, b));
            }
        }
    }
    else if kind == BX_TABLE { h = content + ve; }
    // but no less than the content takes
    // The table fixes the physical column width. For an orthogonal
    // cell this is the logical height, so a tall line may overflow it.
    else if !anon && kind == BX_BLOCK && b != es.axis_box && b != es.horizontal_root && is_cell(es, b) { h = max(h, content + ve); }
    else if by_ratio && content + ve > h + 0.001 && s_kw(es, st, X_MIN_HEIGHT) == W_AUTO && !scrolls(es, b, X_OVERFLOW_Y) {
        h = clamp_h(es, b, content + ve, cbh);
        if kind == BX_GRID && h > ch + ve + 0.001 { let _g2 = lay_grid(es, b, cw, max(0.0, h - ve)); }
    }
    // A definite height belongs to the entire interrupted block.
    // Allocate the part used by this run and carry the rest past the
    // spanner. Overflow can still advance the column row independently.
    if kind == BX_BLOCK && es.boxes[b].ext >= 0 && !s_auto(es, st, X_HEIGHT) {
        let used = es.b_ext[es.boxes[b].ext].column_used;
        if used >= 0.0 { h = max(ve, h - used as f64); }
        let next = bx_part(es, b);
        if next >= 0 {
            h = min(h, content + ve);
            let next_ext = bx_ext_at(es, next);
            es.b_ext[next_ext].column_used = (max(0.0, used as f64) + max(0.0, h - ve)) as f32;
        }
    }
    es.boxes[b].h = h;
    // a button centres its content
    if !anon && is_el(es, node, A_BUTTON) && es.nodes[node].style == st && kind == BX_BLOCK {
        // Containment changes the outer size, not the content to center.
        let inner = if sz_less & 2 != 0 { laid_out_content } else { content };
        bx_set_cdy(es, b, max(0.0, (h - ve - inner) / 2.0));
        if bx_b0(es, b) >= 0.0 { bx_set_b0(es, b, bx_b0(es, b) + (bx_cdy(es, b))); bx_set_b1(es, b, bx_b1(es, b) + (bx_cdy(es, b))); }
    }
    else if !anon && kind == BX_BLOCK && (fl & LF_NO_ALIGN_CONTENT) == 0 && s_kw(es, st, X_DISPLAY) != W_TABLE_CELL {
        // align-content in a block
        var ac = s_kw(es, st, X_ALIGN_CONTENT);
        if es.axis_box >= 0 {
            let wm = sv(es, st, X_WRITING_MODE);
            if wm.a >= 1.0 {
                let axis = writing_axis(es.axis_styles[(wm.a as! i64) - 1].mode.s);
                if axis != 0 && (axis > 0) != es.axis_lr {
                    if ac == W_BASELINE { ac = W_LAST_BASELINE; }
                    else if ac == W_LAST_BASELINE { ac = W_BASELINE; }
                }
            }
        }
        if ac == W_NORMAL || ac == W_STRETCH || ac == W_START || ac == W_FLEX_START || ac == W_BASELINE || ac == W_SPACE_BETWEEN { return; }
        let room = h - ve - content;
        // Block content overflows toward the end unless the author
        // explicitly requests unsafe alignment.
        if room < 0.0 && sv(es, st, X_ALIGN_CONTENT).a != 2.0 { return; }
        bx_set_cdy(es, b, room);
        if ac == W_CENTER || ac == W_SPACE_AROUND || ac == W_SPACE_EVENLY { bx_set_cdy(es, b, room / 2.0); }
        if bx_b0(es, b) >= 0.0 { bx_set_b0(es, b, bx_b0(es, b) + (bx_cdy(es, b))); bx_set_b1(es, b, bx_b1(es, b) + (bx_cdy(es, b))); }
    }
}
fn text_control(es: const Es&, b: i64) -> bool {
    let c = es.boxes[b].ctl;
    return c == CT_TEXT || c == CT_BUTTON || c == CT_PERMISSION || c == CT_SELECT || c == CT_FILE;
}
fn replaced_baseline(es: Es&, b: i64) {
    let x = es.boxes[b];
    if x.ctl == CT_CHECK || x.ctl == CT_RADIO { bx_set_b0(es, b, x.h); bx_set_b1(es, b, x.h); return; }
    if x.ctl == CT_RANGE { bx_set_b0(es, b, x.h); bx_set_b1(es, b, x.h); return; }
    if x.ctl == CT_COLOR { bx_set_b0(es, b, x.h - 6.0); bx_set_b1(es, b, x.h - 6.0); return; }
    if text_control(es, b) {
        let f = style_face(es, x.st);
        let fs = s_fs(es, x.st);
        let a = face_asc(es, f, fs);
        let d = face_desc(es, f, fs);
        let inner = x.h - lb_bt(es, x) - lb_bb(es, x) - lb_pt(es, x) - lb_pb(es, x);
        // Vertical lines align the middle of the text, unless it is sideways.
        let up = if es.axis_box < 0 { a } else if central_line(es, x.st) { a - middle_drop(es, a, d) } else if under_first(es) { d } else { a };
        let y = lb_bt(es, x) + lb_pt(es, x) + (inner - a - d) / 2.0 + up;
        if x.ctl == CT_BUTTON {
            // The input's anonymous label contributes its last baseline,
            // including the same leading as an ordinary button line.
            let lh = if native_look(es, b) { a + d + face_gap(es, f, fs) } else { line_height(es, x.st) };
            let rows = button_rows(es, button_label(es, x.node));
            let offset = ((rows - 1) as f64) * lh;
            let first = lb_bt(es, x) + lb_pt(es, x) + max(0.0, (inner - lh - offset) / 2.0) + up + floor((lh - a - d) / 2.0);
            bx_set_b0(es, b, first);
            bx_set_b1(es, b, first + offset);
        } else {
            bx_set_b0(es, b, y);
            bx_set_b1(es, b, y);
        }
    }
}
fn block_baselines(es: Es&, b: i64, c: i64) {
    if bx_b0(es, c) < 0.0 { return; }
    // A block table exports row baselines for alignment, but its cells
    // are not line boxes of an enclosing inline-block. Keep the last
    // preceding line in that case, or the inline-block's margin edge.
    if es.boxes[c].kind == BX_TABLE {
        var parent = b;
        while parent >= 0 && es.boxes[parent].kind == BX_BLOCK {
            if es.boxes[parent].inl { return; }
            parent = es.boxes[parent].parent;
        }
    }
    let y = es.boxes[c].y;
    if bx_b0(es, b) < 0.0 { bx_set_b0(es, b, y + bx_b0(es, c)); }
    bx_set_b1(es, b, y + bx_b1(es, c));
}
// Block children. Returns the content height.
recursive fn lay_blocks(es: Es&, b: i64, cw: f64, ch: f64, auto_h: bool) -> f64 {
    let px = inline_origin(es, b);
    let py = bx_bt(es, b) + bx_pt(es, b);
    var y = 0.0;
    var previous: i64 = -1;
    var pm = 0.0;          // pending bottom margin
    var held = false;      // it includes that of an empty box moved by clearance
    // A block interrupting an inline is a sibling of the line boxes.
    // Its wrapper borrows the inline style for positioning, but the
    // surrounding block determines which side receives unused space.
    let outer = if es.boxes[b].anon && split_inline_owner(es, b) >= 0 {
        flow_cb(es, es.boxes[b].parent)
    } else { -1 };
    let rtl = is_rtl(es, if outer >= 0 { outer } else { b });
    var at_top = top_collapses(es, b) || trims_margin(es, b, true);
    // Unchanged siblings with inline contents cannot collapse a child's
    // top margin. At the same available size only their vertical position
    // and the parent's baselines need updating.
    let reuse_lines = es.flow_reuse && bx_flow_cw(es, b) == cw && es.boxes[b].node != es.flow_node;
    bx_set_flow_cw(es, b, cw);
    var any = false;
    var all_fit = true;
    var break_after = false;
    var child_cnt: i64 = 0;
    var c = es.boxes[b].first;
    while c >= 0 {
        child_cnt += 1;
        let out_ = es.boxes[c].out;
        es.boxes[c].cut = false;
        // A clamped subtree is still present in the box tree. Exclude its
        // flow and paint, but allow positioned descendants to escape it.
        if out_ < 3 && (es.clamp.over || es.clamp.left == 0 && !es.boxes[c].anon) {
            es.boxes[c].cut = true;
            if !blank_text(es, c) { es.clamp.over = true; }
            c = es.boxes[c].next;
            continue;
        }
        if out_ >= 3 {
            all_fit = false;
            let sy = y + max(pm, 0.0);
            var sx = if rtl { cw } else { 0.0 };
            // A blockified inline still has a hypothetical inline position.
            // Place a zero-width item in the line left by preceding floats.
            if es.styles[es.boxes[c].st].was_inline {
                let st = es.boxes[b].st;
                let l, r = float_band(es, sy, line_height(es, st), cw);
                let align = text_alignment(es, st);
                if align == W_CENTER { sx = (l + r) / 2.0; }
                else if align == W_RIGHT || (align == W_END && !rtl) ||
                        (rtl && align != W_LEFT && align != W_END) { sx = r; }
                else { sx = l; }
            }
            bx_set_sux(es, c, px + sx);
            bx_set_suy(es, c, py + sy);
            c = es.boxes[c].next;
            continue;
        }
        // A float in the preceding fragment cannot narrow the lines
        // or displace another float after a forced page break.
        if es.paginating {
            if break_after { es.floats.resize(es.fl_mark); }
            break_after = out_ == 0 && force_page(es, es.boxes[c], false);
            if es.floats.len > es.fl_mark && out_ == 0 {
                while es.page_constraints.len <= c { es.page_constraints.push(PageConstraint {}); }
                es.page_constraints[c].has_floats = true;
                if es.page_constraints[c].clear_floats { es.floats.resize(es.fl_mark); }
            }
        }
        // The same case in a run of auto-width siblings also avoids
        // measuring their fixed edges and collapsing their top margins.
        let stretch = es.flow_reuse && !rtl && bx_line_fit(es, c) >= 0.0 &&
            cw - bx_ml(es, c) - bx_mr(es, c) >= bx_line_fit(es, c);
        if !at_top && (stretch || (reuse_lines && es.boxes[c].ifc && bx_lw(es, c) >= 0.0)) &&
            bx_lc(es, c) == ch && bx_lh(es, c) == -1.0 && es.boxes[c].h > 0.0 {
            if stretch {
                es.boxes[c].x = px + bx_ml(es, c);
                es.boxes[c].w = cw - bx_ml(es, c) - bx_mr(es, c);
                bx_set_lw(es, c, es.boxes[c].w);
            }
            if bx_line_fit(es, c) < 0.0 || es.boxes[c].pct { all_fit = false; }
            let cy = y + margin_join(pm, bx_mt(es, c));
            let ny = py + cy;
            es.boxes[c].y = ny;
            block_baselines(es, b, c);
            if es.boxes[c].pct { es.pct_miss += 1; }
            previous = c;
            y = cy + es.boxes[c].h;
            pm = bx_mbo(es, c);
            held = false;
            any = true;
            c = es.boxes[c].next;
            continue;
        }
        let available = if es.paginating && c < es.page_constraints.len { max(0.0, cw + es.page_constraints[c].width_delta) } else { cw };
        box_edges(es, c, available);
        if out_ > 0 {
            all_fit = false;
            let bw = fit_width(es, c, available, available - bx_ml(es, c) - bx_mr(es, c));
            lay(es, c, bw, -1.0, ch);
            var fy = y + pm;
            if at_top { fy = y; }
            float_place(es, b, c, fy, available);
            c = es.boxes[c].next;
            continue;
        }
        var mt = collapsed_top(es, c, available);
        if es.floats.len > es.fl_mark && !at_top {
            // Descendants that clear floats need no clearance when their
            // margins take the whole box past those floats.
            let end = top_clear_end(es, c);
            if end >= 0.0 {
                let all = collapsed_top(es, c, available, true);
                if y + margin_join(pm, all) >= end { mt = all; }
            }
        }
        var gap = margin_join(pm, mt);
        if at_top { gap = 0.0; }
        var cy = y + gap;
        var cleared = false;
        var clear_y = 0.0;
        let first_margin = at_top;
        if clears(es, c) {
            let fb = floats_bottom(es, float_side(es, c, X_CLEAR));
            if fb > cy { cleared = true; clear_y = fb; cy = fb; at_top = false; }
        }
        var bw = 0.0;
        var cx = 0.0;
        // An independent context sits beside floats, over all its height.
        let banded = es.floats.len > es.fl_mark && is_bfc(es, c);
        var base = 1.0;
        var tall = 1.0;
        if banded {
            let h = height_prop(es, c, X_HEIGHT, ch);
            if h >= 0.0 { base = max(1.0, clamp_h(es, c, h, ch)); }
            bw, cx, cy, tall = float_spot(es, c, cy, base, base, available, rtl);
        } else {
            bw = block_width(es, c, available);
            cx = bx_ml(es, c);
            if rtl && !margin_auto(es, c, X_MARGIN_RIGHT) { cx = available - bw - bx_mr(es, c); }
        }
        let sx = es.bfc_x;
        let sy = es.bfc_y;
        es.bfc_x = sx + cx + bx_bl(es, c) + bx_pl(es, c);
        es.bfc_y = sy + cy + bx_bt(es, c) + bx_pt(es, c);
        // A line that fits must also leave room for the bottom of its
        // containing block. Independent contexts fit or move as a unit.
        let before = es.clamp;
        if before.bottom >= 0.0 {
            // A bounded child that fits contributes its used height,
            // even if its own contents overflow it. Keep collecting the
            // last visible line so a later sibling can trigger the marker.
            var limit = height_prop(es, c, X_HEIGHT, ch);
            if limit < 0.0 && sizeless(es, c) & 2 != 0 { limit = vedge(es, c) + max(0.0, contained_length(es, c, true)); }
            if limit < 0.0 { limit = height_prop(es, c, X_MAX_HEIGHT, ch); }
            // The parent has already reserved its own trailing margin.
            // At an open edge charge only the increase in the collapsed
            // margin if the clamp point lands inside this child.
            let tail = margin_join(before.tail, bx_mb(es, c));
            let end = before.bottom + before.tail - tail;
            let edge = bx_pb(es, c) + bx_bb(es, c);
            es.clamp.tail = if edge == 0.0 && limit < 0.0 && !is_bfc(es, c) { tail } else { 0.0 };
            if limit >= 0.0 && sy + cy + clamp_h(es, c, limit, ch) <= end + 0.01 {
                es.clamp.bottom = 1.0e30;
            } else {
                es.clamp.bottom = max(0.0, end - edge);
            }
        }
        let room = es.ruby_clearance;
        if lay_has_ruby || es.has_emphasis {
            // Use the collapsed gap after a previous line. Empty blocks
            // without a baseline leave the preceding space available.
            var gap = cy - y;
            // Adjacent inline formatting contexts can share the free
            // leading after the last line, just like two sibling lines.
            // A border or formatting context boundary stops that overlap.
            if lay_has_ruby && previous >= 0 && es.boxes[previous].ext >= 0 && bx_bb(es, previous) == 0.0 && !is_bfc(es, previous) {
                gap += es.b_ext[es.boxes[previous].ext].ruby_leading as f64;
            }
            es.ruby_clearance = max(0.0, if bx_b1(es, b) >= 0.0 { gap } else { room + cy });
        }
        let moved = es.top_floats;
        if !first_margin { es.top_floats = es.floats.len; }
        lay(es, c, bw, -1.0, ch);
        es.top_floats = moved;
        es.ruby_clearance = room;
        es.bfc_x = sx;
        es.bfc_y = sy;
        es.clamp.bottom = before.bottom;
        es.clamp.tail = before.tail;
        if banded {
            // Taller than the room beside the first floats, it may have to
            // be narrower or lower, which can change its height again.
            var tries: i64 = 0;
            while es.boxes[c].h > tall + 0.001 && tries < 50 {
                let was = bw;
                bw, cx, cy, tall = float_spot(es, c, cy, es.boxes[c].h, base, available, rtl);
                if bw == was { continue; }
                if es.band_deep >= 6 || before.root >= 0 { bw = was; break; }
                es.band_deep += 1;
                lay(es, c, bw, -1.0, ch);
                es.band_deep -= 1;
                tries += 1;
            }
        }
        // One that is made 0 high still has the lines that are in it.
        let through = es.boxes[c].h == 0.0 && vedge(es, c) == 0.0 && !is_bfc(es, c) &&
            (es.boxes[c].anon || s_kw(es, es.boxes[c].st, X_HEIGHT) == W_AUTO || contents_meet(es, c, available));
        if before.root >= 0 {
            // A fitting empty descendant also establishes a clamp point.
            // It ends the preceding line's eligibility for the marker.
            let empty = es.clamp.f1 == before.f1 && es.clamp.box == before.box;
            let margin = margin_join(before.tail, bx_mbo(es, c));
            let end = if through && !at_top { y + margin_join(gap, margin) } else { cy + es.boxes[c].h + margin };
            let past = before.bottom >= 0.0 && sy + end > before.bottom + before.tail + 0.01;
            if past || es.clamp.over && empty {
                es.boxes[c].cut = true;
                es.clamp = before;
                es.clamp.over = true;
                es.clamp.left = 0;
                c = es.boxes[c].next;
                continue;
            }
            if empty && before.bottom >= 0.0 && !es.boxes[c].anon { es.clamp.box = -1; }
        }
        es.boxes[c].x = px + cx;
        es.boxes[c].y = py + cy;
        block_baselines(es, b, c);
        let mb = bx_mbo(es, c);
        if through {
            // margins collapse through an empty box
            // A margin that takes it past the floats leaves nothing to clear,
            // unless they are in a parent that the margin moves as well.
            if cleared && !(first_margin && floats_bottom(es, float_side(es, c, X_CLEAR), es.top_floats) > y) && y + margin_join(pm, collapsed_top(es, c, available, true)) >= clear_y { cleared = false; }
            if cleared {
                // Clearance moved it: what follows starts from there, with
                // the box's own margins still to join its own.
                y = cy - mt;
                pm = margin_join(mt, mb);
                held = true;
            }
            else if !at_top { pm = margin_join(gap, mb); }
        } else {
            previous = c;
            y = cy + es.boxes[c].h;
            pm = mb;
            at_top = false;
            held = false;
        }
        if bx_line_fit(es, c) < 0.0 || es.boxes[c].pct { all_fit = false; }
        any = true;
        c = es.boxes[c].next;
    }
    if all_fit && child_cnt >= 2 { flow_fit_box = b; }
    else if flow_fit_box == b { flow_fit_box = -1; }
    if trims_margin(es, b, false) { pm = 0.0; }
    // the last bottom margin escapes through an open bottom edge
    if auto_h && es.boxes[b].kind == BX_BLOCK && bx_pb(es, b) == 0.0 && bx_bb(es, b) == 0.0 && !held && !is_bfc(es, b) {
        if any { bx_set_mbo(es, b, margin_join(bx_mb(es, b), pm)); }
        return y;
    }
    return max(0.0, y + pm);
}

// ------------------------------------------------------------------ floats
// Coordinates are relative to the formatting context; es.bfc_x/y is the
// current block's content origin in it.
fn float_band(es: const Es&, y: f64, h: f64, cw: f64) -> f64, f64 {
    var l = 0.0;
    var r = cw;
    for i in es.fl_mark..es.floats.len {
        let f = es.floats[i];
        if f.y1 - es.bfc_y <= y + 0.001 || f.y0 - es.bfc_y >= y + h || f.x1 <= f.x0 { continue; }
        if f.left { l = max(l, f.x1 - es.bfc_x); } else { r = min(r, f.x0 - es.bfc_x); }
    }
    return l, r;
}
fn floats_bottom(es: const Es&, side: i64, from: i64 = 0) -> f64 {
    var y = 0.0;
    for i in max(from, es.fl_mark)..es.floats.len {
        let f = es.floats[i];
        if side == W_BOTH || (side == W_LEFT && f.left) || (side == W_RIGHT && !f.left) { y = max(y, f.y1 - es.bfc_y); }
    }
    return y;
}
// Position float c (already laid out) in block b, no higher than content y.
fn float_place(es: Es&, b: i64, c: i64, y0: f64, cw: f64) {
    es.boxes[c].cut = false;
    let x = es.boxes[c];
    let w = x.w + lb_ml(es, x) + lb_mr(es, x);
    let h = x.h + lb_mt(es, x) + lb_mb(es, x);
    var y = y0;
    if es.paginating && c < es.page_constraints.len && es.page_constraints[c].float_floor >= 0.0 {
        y = max(y, es.page_constraints[c].float_floor);
    }
    // The top margin edge cannot rise above an earlier float in this
    // formatting context, even when only the earlier float had clearance.
    if es.floats.len > es.fl_mark { y = max(y, es.floats[es.floats.len - 1].y0 - es.bfc_y); }
    let cl = float_side(es, c, X_CLEAR);
    if cl != W_NONE { y = max(y, floats_bottom(es, cl)); }
    var guard_n: i64 = 0;
    loop {
        let l, r = float_band(es, y, max(h, 1.0), cw);
        if r - l >= w - 0.01 || guard_n > 200 || (l <= 0.0 && r >= cw) {
            var fx = l;
            if x.out == 2 { fx = r - w; }
            es.boxes[c].x = inline_origin(es, b) + fx + lb_ml(es, x);
            es.boxes[c].y = bx_bt(es, b) + bx_pt(es, b) + y + lb_mt(es, x);
            // Preserve the end of the preceding left exclusions before
            // adding this float. A later sheet may start below all of them.
            if es.paginating && x.out == 1 && x.parent == b && es.axis_box < 0 {
                while es.page_boxes.len <= c { es.page_boxes.push(PageBox {}); }
                es.page_boxes[c].left_exclusion_end = if fx > 0.0 {
                    floats_bottom(es, W_LEFT) - y - lb_mt(es, x)
                } else { 0.0 };
            }
            var f = FloatB { left: x.out == 1, x0: es.bfc_x + fx, x1: es.bfc_x + fx + w, y0: es.bfc_y + y, y1: es.bfc_y + y + h };
            float_shape(es, c, cw, f);
            es.floats.push(f);
            return;
        }
        // try below the next float edge
        var ny = y + 1.0e9;
        for i in es.fl_mark..es.floats.len { let e = es.floats[i].y1 - es.bfc_y; if e > y + 0.001 { ny = min(ny, e); } }
        if ny > y + 1.0e8 { ny = y + 1.0; }
        y = ny;
        guard_n += 1;
    }
}

// ------------------------------------------------------------------ inline
fn is_cjk(c: i64) -> bool { return (c >= 0x2E80 && c <= 0x9FFF) || (c >= 0xAC00 && c <= 0xD7FF) || (c >= 0xF900 && c <= 0xFAFF) || (c >= 0xFF00 && c <= 0xFFEF); }
fn in_list(c: i64, l: const i64[:]) -> bool { for i in l.len { if l[i] == c { return true; } } return false; }
// Is a box's text Chinese or Japanese?
fn cjk_lang(es: Es&, b: i64) -> bool {
    var n: i64 = -1;
    var p = b;
    while p >= 0 && n < 0 { n = es.boxes[p].node; p = es.boxes[p].parent; }
    let nm = atom(es, "lang");
    while n >= 0 {
        if es.nodes[n].kind == NK_ELEMENT {
            let a = attr_get(es, n, nm);
            if a >= 0 {
                let s = es.strs[a];
                if s.len < 2 { return false; }
                let x = ascii_lower(es.units[s.start] as i64);
                let y = ascii_lower(es.units[s.start + 1] as i64);
                return x == 'j' && y == 'a' || x == 'z' && y == 'h';
            }
        }
        n = es.nodes[n].parent;
    }
    return false;
}
const LB_OPEN: i64[16] = [0x28, 0x5B, 0x7B, 0x3008, 0x300A, 0x300C, 0x300E, 0x3010, 0x3014, 0x3016, 0x3018, 0x301A, 0xFF08, 0xFF3B, 0xFF5B, 0xFF62];
const LB_CLOSE: i64[28] = [0x29, 0x5D, 0x7D, 0x2C, 0x2E, 0x21, 0x3F, 0x3A, 0x3B, 0x3001, 0x3002, 0x3009, 0x300B, 0x300D, 0x300F, 0x3011, 0x3015, 0x3017, 0x3019, 0x301B, 0xFF0C, 0xFF0E, 0xFF09, 0xFF3D, 0xFF5D, 0xFF61, 0xFF63, 0xFF64];
const LB_SMALL: i64[34] = [0x3041, 0x3043, 0x3045, 0x3047, 0x3049, 0x3063, 0x3083, 0x3085, 0x3087, 0x308E, 0x3095, 0x3096, 0x30A1, 0x30A3, 0x30A5, 0x30A7, 0x30A9, 0x30C3, 0x30E3, 0x30E5, 0x30E7, 0x30EE, 0x30F5, 0x30F6, 0x30FC, 0xFF67, 0xFF68, 0xFF69, 0xFF6A, 0xFF6B, 0xFF6C, 0xFF6D, 0xFF6E, 0xFF6F];
const LB_MARK: i64[6] = [0x3005, 0x303B, 0x309D, 0x309E, 0x30FD, 0x30FE];
const LB_DOT: i64[10] = [0x30FB, 0xFF1A, 0xFF1B, 0xFF65, 0x203C, 0x2047, 0x2048, 0x2049, 0xFF01, 0xFF1F];
const LB_AFTER: i64[14] = [0xB0, 0x25, 0xA2, 0x2031, 0x2109, 0xFE6A, 0x20A7, 0x2030, 0x2032, 0x2033, 0x2035, 0x2103, 0xFF05, 0xFFE0];
const LB_BEFORE: i64[9] = [0x24, 0x20AC, 0xA3, 0xA5, 0x2116, 0xFF04, 0xFFE1, 0xFFE5, 0x2035];
// Unicode spaces with a break after them (BA) and nonbreaking spaces (GL).
fn space_ba(c: i64) -> bool {
    return c == 0x1680 || (c >= 0x2000 && c <= 0x200A && c != 0x2007) || c == 0x205F || c == 0x3000;
}
fn space_gl(c: i64) -> bool { return c == 0xA0 || c == 0x2007 || c == 0x202F; }
// Figure and narrow no-break spaces hang with the other Unicode
// separators, but never introduce a break of their own.
fn other_separator(c: i64) -> bool { return c >= 0x1680 && (space_ba(c) || c == 0x2007 || c == 0x202F); }
fn physical_alignment(value: i64, rtl: bool) -> i64 {
    if value == W_START { return if rtl { W_RIGHT } else { W_LEFT }; }
    if value == W_END { return if rtl { W_LEFT } else { W_RIGHT }; }
    return value;
}
fn last_alignment(es: const Es&, st: i64) -> i64 {
    let v = s_kw(es, st, X_TEXT_ALIGN_LAST);
    if v == W_AUTO || v < 0 || !str_eq_ascii(es, v, "match-parent") { return v; }
    var pst = es.styles[st].parent;
    while pst >= 0 {
        let pa = s_kw(es, pst, X_TEXT_ALIGN_LAST);
        if pa == W_AUTO {
            let regular = text_alignment(es, pst);
            return physical_alignment(if regular == W_JUSTIFY { W_START } else { regular }, s_kw(es, pst, X_DIRECTION) == W_RTL);
        }
        pst = es.styles[pst].parent;
    }
    return W_START;
}
// A justified last line with no expansion opportunities falls back to
// center. Normal justification falls back to the last-line alignment.
fn justify_fallback(es: const Es&, st: i64, rtl: bool) -> i64 {
    let v = last_alignment(es, st);
    if v == W_JUSTIFY { return W_CENTER; }
    return physical_alignment(if v == W_AUTO { W_START } else { v }, rtl);
}
// Unicode Bidi_Control characters still take part in reordering. For CSS
// whitespace processing they are transparent, including across inlines.
fn only_bidi_controls(es: const Es&, start: i64, n: i64) -> bool {
    for i in start..start + n {
        let c = es.ltext[i] as i64;
        if c != 0x61C && c != 0x200E && c != 0x200F &&
            (c < U_LRE || c > U_RLO) && (c < U_LRI || c > U_PDI) { return false; }
    }
    return n > 0;
}
// Adjust the advance of a space or the gap between adjacent ideographs.
// Inline boundaries do not break a run of ideographs.
fn justify_gaps(es: Es&, start: i64, end: i64, add: f64, ruby: bool) -> i64 {
    var count: i64 = 0;
    var prev: i64 = -1;
    for j in start..end {
        let it = es.items[j];
        if it.k == IT_OPEN || it.k == IT_CLOSE || it.k == IT_ABS { continue; }
        if it.k == IT_WORD && it.w == 0.0 && only_bidi_controls(es, it.s, it.n) { continue; }
        if it.k == IT_WORD && it.n > 0 && (is_cjk(es.ltext[it.s] as i64) || (ruby && other_separator(es.ltext[it.s] as i64))) {
            if prev >= 0 {
                count += 1;
                if add > 0.0 { es.items[prev].w += add; }
            }
            prev = j;
        } else {
            if justify_space(es, it) {
                // In ruby a word space can expand on both sides.
                let weight: i64 = if ruby { 2 } else { 1 };
                count += weight;
                if add > 0.0 { es.items[j].w += add * (weight as f64); }
            }
            prev = -1;
        }
    }
    return count;
}
// Place the floats of a line that it had no room for, now that its bottom
// is known.
fn place_late_floats(es: Es&, b: i64, p: i64, e: i64, y: f64, cw: f64) {
    for j in p..e {
        if es.items[j].k != IT_FLOAT { continue; }
        es.items[j].k = 0;
        float_place(es, b, es.items[j].box, y, cw);
    }
}
fn justify_space(es: const Es&, it: LItem) -> bool {
    if it.k == IT_SPACE { return it.w > 0.0; }
    if it.k != IT_WORD || it.n != 1 || it.tab > 0.0 { return false; }
    let c = es.ltext[it.s];
    return c == 32 || c == 0xA0;
}
// Non-ASCII separators hang even at a forced break under collapsing
// white-space modes. Their advance still contributes inside a line.
fn hanging_separator(es: const Es&, b: i64, it: LItem) -> bool {
    // A separator at the edge of a ruby base occupies space inside
    // the column. Its ink and advance participate in ruby alignment.
    if es.boxes[b].ruby == 2 { return false; }
    if it.k != IT_WORD || it.n != 1 || !other_separator(es.ltext[it.s] as i64) { return false; }
    let ws = s_kw(es, es.boxes[it.box].st, X_WHITE_SPACE);
    return ws == W_NORMAL || ws == W_PRE_LINE || ws == W_NOWRAP;
}
// Shared by the text scanner and inline element boundaries.
// The range that holds a character, or -1.
fn range_at(from: const u32[:], to: const u32[:], c: i64) -> i64 {
    var lo: i64 = 0;
    var hi = from.len;
    while lo < hi {
        let mid = (lo + hi) / 2;
        if (to[mid] as i64) < c { lo = mid + 1; } else { hi = mid; }
    }
    return if lo < from.len && from[lo] as i64 <= c { lo } else { -1 };
}
fn break_class(c: i64) -> i64 {
    let at = range_at(LBC_FROM[..], LBC_TO[..], c);
    return if at >= 0 { LBC_CLASS[at] as i64 } else { 0 };
}
fn may_break(es: Es&, b: i64, st: i64, p: i64, c: i64) -> bool {
    let how = s_kw(es, st, X_LINE_BREAK);
    if how == W_ANYWHERE { return true; }
    if p == 32 { return true; }
    if space_gl(p) || space_gl(c) || break_class(p) == LBC_GLUE || break_class(c) == LBC_GLUE { return false; }
    if s_kw(es, st, X_WORD_BREAK) == W_KEEP_ALL && keep_word_unit(p) && keep_word_unit(c) { return false; }
    if space_ba(c) || (c == 32 && s_kw(es, st, X_WHITE_SPACE) == W_BREAK_SPACES) {
        return space_ba(p) && s_kw(es, st, X_WHITE_SPACE) == W_BREAK_SPACES;
    }
    if in_list(p, LB_OPEN[..]) || in_list(c, LB_CLOSE[..]) { return false; }
    let loose = how == W_LOOSE;
    let small = in_list(c, LB_SMALL[..]) || (c >= 0x31F0 && c <= 0x31FF) || c == 0xFF70;
    if small { return how != W_STRICT; }
    if c == 0x301C || c == 0x30A0 { return how != W_STRICT && cjk_lang(es, b); }
    if c == 0x2010 || c == 0x2013 || in_list(c, LB_MARK[..]) { return loose; }
    if (p == 0x2025 || p == 0x2026) && c == p { return loose; }
    if in_list(c, LB_DOT[..]) || in_list(c, LB_AFTER[..]) || in_list(p, LB_BEFORE[..]) { return loose && cjk_lang(es, b); }
    // Unicode keeps other closing punctuation and characters with a break
    // after them on the line, and opening punctuation with what follows.
    return break_class(p) != LBC_OPEN && break_class(c) == 0 || break_class(c) == LBC_OPEN && break_class(p) != LBC_OPEN;
}
fn trim_boundary(it: LItem) -> bool {
    return it.k == IT_OPEN || it.k == IT_CLOSE || it.k == IT_ABS || it.k == IT_FLOAT;
}
// Remove an adjacent collapsed run, including its soft break. Empty
// inline edges and positioned descendants do not interrupt adjacency.
fn discard_before(es: Es&, mark: i64) {
    var j = es.items.len;
    while j > mark {
        j -= 1;
        let k = es.items[j].k;
        if trim_boundary(es.items[j]) { continue; }
        if k == IT_SPACE {
            while j + 1 < es.items.len { es.items[j] = es.items[j+1]; j += 1; }
            es.items.resize(j);
            es.il_ws = false;
        }
        break;
    }
}
// A preserved segment break comes from a text node. An explicit br
// element counts as content, as do non-breaking spaces.
fn trim_blank(es: const Es&, it: LItem) -> bool {
    if it.k == IT_SPACE { return true; }
    if it.k == IT_BR { return es.boxes[it.box].kind == BX_TEXT; }
    return it.k == IT_WORD && it.n == 1 && es.ltext[it.s] == 32;
}
// Trim the logical run before measuring or wrapping. Keep box edges and
// original DOM offsets. Block containers keep indentation on the content
// side of a segment break. Inline boxes discard even preserved spaces.
fn discard_inner(es: Es&, first: i64, is_block: bool, prior: bool) {
    let end = es.items.len;
    var left = first;
    var i = first;
    while i < end {
        let it = es.items[i];
        if !trim_boundary(it) {
            if !trim_blank(es,it) { break; }
            if !is_block || it.k == IT_BR { left = i + 1; }
        }
        i += 1;
    }
    var right = end;
    var j = end;
    while j > first {
        j -= 1;
        let it = es.items[j];
        if trim_boundary(it) { continue; }
        if !trim_blank(es,it) { break; }
        if !is_block || it.k == IT_BR { right = j; }
    }
    if !is_block {
        if i == end { es.il_ws = prior; }
        else if right < end { es.il_ws = false; }
    }
    if left == first && right == end { return; }
    var out = first;
    for k in first..end {
        if (k < left || k >= right) && !trim_boundary(es.items[k]) { continue; }
        if out != k { es.items[out] = es.items[k]; }
        out += 1;
    }
    es.items.resize(out);
}
fn inline_edges(es: Es&, c: i64, cw: f64) {
    box_edges(es, c, max(cw, 0.0));
    let open_l, open_r = split_edges(es, c);
    if open_l { bx_set_ml(es,c,0.0); bx_set_bl(es,c,0.0); bx_set_pl(es,c,0.0); }
    if open_r { bx_set_mr(es,c,0.0); bx_set_br(es,c,0.0); bx_set_pr(es,c,0.0); }
}

// Flatten the inline content below b into es.items. cw < 0 while measuring.
recursive fn inl_collect(es: Es&, b: i64, cw: f64, ch: f64, measure: bool, mark: i64, tabs: RubyCursor&) -> bool {
    var automatic = false;
    var c = es.boxes[b].first;
    while c >= 0 {
        let k = es.boxes[c].kind;
        var trim: i64 = 0;
        if (k == BX_INLINE || k == BX_BLOCK) && es.boxes[c].out == 0 && es.boxes[c].st >= 0 && !es.boxes[c].anon {
            trim = sv(es,es.boxes[c].st,X_SPACE_TRIM).a as i64;
            if (trim & 1) != 0 { discard_before(es,mark); }
        }
        if k == BX_TEXT {
            inl_text(es, c, cw, mark);
            if s_kw(es, es.boxes[c].st, X_HYPHENS) == W_AUTO { automatic = true; }
        }
        else if k == BX_BR {
            if !inside_ruby_flow(es, es.boxes[c].parent) {
                es.items.push(LItem { k: IT_BR, box: c });
                es.il_ws = true;
            }
        }
        else if es.boxes[c].out >= 3 { es.items.push(LItem { k: IT_ABS, box: c }); }
        else if es.boxes[c].out > 0 {
            box_edges(es, c, max(cw, 0.0));
            let m = bx_ml(es, c) + bx_mr(es, c);
            if measure { let lo, hi = intrinsic(es, c); es.items.push(LItem { k: IT_FLOAT, box: c, w: hi + m, m: lo + m }); }
            else {
                let bw = fit_width(es, c, cw, cw - m);
                lay(es, c, bw, -1.0, ch);
                es.items.push(LItem { k: IT_FLOAT, box: c, w: bw + m });
            }
        }
        else if k == BX_INLINE {
            if !measure { es.boxes[c].cut = false; }
            if !es.boxes[c].anon && es.boxes[c].node >= 0 && node_code(es, es.boxes[c].node) == HT_WBR {
                es.items.push(LItem { k: IT_WBR, box: c, wrap: inl_wraps(es, es.boxes[c].parent) });
                c = es.boxes[c].next;
                continue;
            }
            inline_edges(es, c, cw);
            var lead = bx_ml(es, c) + bx_bl(es, c) + bx_pl(es, c);
            var trail = bx_mr(es, c) + bx_br(es, c) + bx_pr(es, c);
            if is_rtl(es, c) { let t = lead; lead = trail; trail = t; il_has_bidi = true; }
            es.items.push(LItem { k: IT_OPEN, box: c, w: lead });
            let prior = es.il_ws;
            let first = es.items.len;
            if inl_collect(es, c, cw, ch, measure, mark, tabs) { automatic = true; }
            if (trim & 4) != 0 {
                // A descendant may have removed a collapsed space before
                // this opening edge. Find the edge without scanning its content.
                var start = min(first, es.items.len);
                while start > mark && es.items[start-1].box != c { start -= 1; }
                discard_inner(es, start, false, prior && start == first);
            }
            es.items.push(LItem { k: IT_CLOSE, box: c, w: trail });
        }
        else {
            box_edges(es, c, max(cw, 0.0));
            let m = bx_ml(es, c) + bx_mr(es, c);
            if es.boxes[c].ruby == 1 && ruby_tabbed(es, es.boxes[c].first) {
                let pos = ruby_tab_position(es, tabs, mark, cw);
                let _moved = ruby_move_tab_origin(es, c, pos);
            }
            // Do not split a base at an embedded atom. A completed
            // base/annotation column still allows breaks on either side.
            let wraps = inl_wraps(es, es.boxes[c].parent) &&
                !(lay_has_ruby && es.boxes[c].ruby == 0 && inside_ruby_flow(es, es.boxes[c].parent));
            if measure { let lo, hi = intrinsic(es, c); es.items.push(LItem { k: IT_ATOM, box: c, w: hi + m, m: lo + m, wrap: wraps }); }
            else {
                let bw = fit_width(es, c, cw, cw - m);
                if es.boxes[c].ruby == 1 && wraps && es.boxes[tabs.line].ruby == 0 && m == 0.0 && !il_has_bidi {
                    let pos = ruby_tab_position(es, tabs, mark, cw);
                    if ruby_split(es, c, cw, ch, pos) {
                        es.il_ws = false;
                        c = es.boxes[c].next;
                        continue;
                    }
                    if ruby_tabbed(es, es.boxes[c].first) { let _back = ruby_move_tab_origin(es, c, pos); }
                }
                lay(es, c, bw, -1.0, ch);
                es.items.push(LItem { k: IT_ATOM, box: c, w: bw + m, wrap: wraps });
            }
            // A drawn bullet already supplies its trailing space. Image
            // markers are replaced content and keep a following space.
            es.il_ws = es.boxes[c].ctl == CT_MARK && lb_mkind(es, es.boxes[c]) > 0;
            if es.boxes[c].ruby == 1 { ruby_tail_space(es, c, wraps); }
        }
        if (trim & 2) != 0 { es.il_ws = true; }
        c = es.boxes[c].next;
    }
    if es.boxes[b].kind == BX_BLOCK && !es.boxes[b].anon && es.boxes[b].st >= 0 &&
        ((sv(es,es.boxes[b].st,X_SPACE_TRIM).a as i64) & 4) != 0 {
        discard_inner(es, mark, true, true);
    }
    return automatic;
}
fn inl_wraps(es: const Es&, b: i64) -> bool {
    let w = s_kw(es, es.boxes[b].st, X_WHITE_SPACE);
    return w != W_NOWRAP && w != W_PRE && w != W_BREAKS_NOWRAP && w != W_SPACES_NOWRAP &&
        !(lay_has_ruby && ruby_in_base(es, b));
}
// Intrinsic sizing and line layout must advance to the same stop.
fn tab_advance(es: Es&, box: i64, x: f64, step: f64) -> f64 {
    var w = step - (x - floor(x / step) * step);
    // A very near stop is skipped once, regardless of tab-size.
    let st = es.boxes[box].st;
    if w < unit_ch_of(es, st, s_fs(es, st)) * 0.5 { w += step; }
    return w;
}
// How far apart tab stops are.
fn tab_width(es: Es&, st: i64, space: f64) -> f64 {
    let v = sv(es, st, X_TAB_SIZE);
    var w = space * 8.0;
    if v.k == CV_NUM { w = v.a * space; } else if v.k == CV_LEN { w = v.a; }
    return w;
}
// A character that does not separate the text around it: variation
// selectors, soft hyphens and invisible direction marks.
fn ignored_unit(c: i64) -> bool {
    return c == 0xAD || c == 0x200E || c == 0x200F || c == 0x61C || c == 0x2060 || (c >= 0xFE00 && c <= 0xFE0F);
}
fn text_code(es: const Es&, i: i64) -> i64 {
    let u = es.units[i] as i64;
    return if u >= 0xD800 && u < 0xDC00 { ((u - 0xD800) << 10) + es.units[i + 1] as i64 - 0xDC00 + 0x10000 } else { u };
}
fn code_before(es: const Es&, start: i64, end: i64) -> i64 {
    var i = end;
    while i > start {
        i -= 1;
        let u = es.units[i] as i64;
        if i > start && u >= 0xDC00 && u < 0xE000 && es.units[i - 1] >= 0xD800 && es.units[i - 1] < 0xDC00 {
            i -= 1;
            let c = text_code(es, i);
            if c >= 0xE0100 && c <= 0xE01EF { continue; }
            return c;
        }
        if !ignored_unit(u) { return u; }
    }
    return -1;
}
fn code_after(es: const Es&, start: i64, end: i64) -> i64 {
    var i = start;
    while i < end && ignored_unit(es.units[i] as i64) { i += 1; }
    if i >= end { return -1; }
    return if i + 1 < end { text_code(es, i) } else { es.units[i] as i64 };
}
fn column_mark(c: i64) -> bool {
    return c == 0x3000 || c == 0x301C || c == 0x3030 || c == 0x30A0 || c == 0xFF5E ||
        range_at(LETTER_FROM[..], LETTER_TO[..], c) >= 0;
}
// A line break in the source is a space, except next to a zero-width
// space, between East Asian characters, and in Chinese and Japanese text
// next to their punctuation.
fn discard_segment(es: Es&, b: i64, start: i64, n: i64, i: i64, end: i64) -> bool {
    let p = if i > 0 { es.units[start + i - 1] as i64 } else { 0 };
    let q = if end < n { es.units[start + end] as i64 } else { 0 };
    if p < 0x80 && q < 0x80 { return false; }
    var newline = false;
    for k in i..end { if es.units[start+k] == 10 { newline = true; break; } }
    if !newline { return false; }
    if p == 0x200B || q == 0x200B { return true; }
    if i == 0 || end == n { return false; }
    let before = code_before(es, start, start + i);
    let after = code_after(es, start + end, start + n);
    let bw = range_at(COLUMN_FROM[..], COLUMN_TO[..], before) >= 0;
    let aw = range_at(COLUMN_FROM[..], COLUMN_TO[..], after) >= 0;
    if bw && aw { return true; }
    return (bw && column_mark(before) || aw && column_mark(after)) && cjk_lang(es, b);
}
// A space that collapses into one from a nowrap sibling still
// contributes its wrapping opportunity.
fn collapsed_opportunity(es: Es&, mark: i64) {
    var j = es.items.len;
    while j > mark {
        j -= 1;
        let k = es.items[j].k;
        if k == IT_OPEN || k == IT_CLOSE || k == IT_ABS { continue; }
        if k == IT_SPACE { es.items[j].wrap = true; }
        break;
    }
}
// Preserve the same word across transparent inline boundaries. Whitespace,
// a real break, or an in-flow atomic box can still separate words.
fn text_word_head(es: const Es&, b: i64, pos: i64, start: i64, mark: i64) -> bool {
    if pos != bx_t0(es, b) { return true; }
    if pos > 0 { return is_text_space(es.units[start + pos - 1] as i64); }
    if es.il_ws { return true; }
    var j = es.items.len;
    while j > mark {
        j -= 1;
        let prior = es.items[j];
        if trim_boundary(prior) || prior.k == IT_WBR || prior.hyphen { continue; }
        if prior.k != IT_WORD || prior.n <= 0 { return true; }
        let last = es.ltext[prior.s + prior.n - 1] as i64;
        if is_text_space(last) || other_separator(last) { return true; }
        if prior.n > 1 && (last == '-' || last == 0x2010 || last == 0x2013 || last == 0x2014) {
            return !is_digit_unit(es.units[start] as i64);
        }
        return false;
    }
    return true;
}
// Split a text box into words and spaces.
fn inl_text(es: Es&, b: i64, cw: f64, mark: i64) {
    let st = es.boxes[b].st;
    let fl = layout_flags(es, st);
    let rm = row_metrics_idx(es, st);
    var ws = W_NORMAL;
    var collapse = true;
    var keep_nl = false;
    var wrap = true;
    var sp = 0.0;
    var wsp = 0.0;
    var tt = W_NONE;
    var wb = W_NORMAL;
    var anywhere = false;
    var any_break = false;
    var emergency = false;
    if (fl & LF_PLAIN_TEXT) == 0 {
        ws = s_kw(es, st, X_WHITE_SPACE);
        collapse = ws == W_NORMAL || ws == W_NOWRAP || ws == W_PRE_LINE || ws == W_BREAKS_NOWRAP;
        keep_nl = ws == W_PRE || ws == W_PRE_WRAP || ws == W_PRE_LINE || ws == W_BREAK_SPACES || ws == W_BREAKS_NOWRAP || ws == W_SPACES_NOWRAP;
        wrap = ws != W_NOWRAP && ws != W_PRE && ws != W_BREAKS_NOWRAP && ws != W_SPACES_NOWRAP;
        sp = s_len(es, st, X_LETTER_SPACING, 0.0);
        wsp = s_len(es, st, X_WORD_SPACING, 0.0);
        tt = s_kw(es, st, X_TEXT_TRANSFORM);
        wb = s_kw(es, st, X_WORD_BREAK);
        let ow = s_kw(es, st, X_OVERFLOW_WRAP);
        // Unlike overflow-wrap:break-word, anywhere and the legacy
        // word-break:break-word contribute to min-content sizing.
        anywhere = wrap && (s_kw(es, st, X_LINE_BREAK) == W_ANYWHERE ||
            (cw < 0.0 && (wb == W_BREAK_WORD || ow == W_ANYWHERE)));
        emergency = wrap && (wb == W_BREAK_WORD || ow == W_ANYWHERE || ow == W_BREAK_WORD);
        any_break = emergency || wrap && (anywhere || wb == W_BREAK_ALL);
    }
    // A preserved segment break in a ruby run contributes a space.
    // An inter-segment whitespace run still belongs to the outer line.
    if keep_nl && es.styles[st].ruby_flow && !white_text(es, b) { keep_nl = false; }
    if wrap && es.styles[st].ruby_flow && ruby_in_base(es, es.boxes[b].parent) {
        wrap = false; anywhere = false; any_break = false; emergency = false;
    }
    let marker = es.boxes[b].anon && es.boxes[b].parent >= 0 && es.boxes[es.boxes[b].parent].anon && lb_mst(es, es.boxes[es.boxes[b].parent]) >= 0;
    if marker {
        ws = W_PRE; collapse = false; keep_nl = true; wrap = false;
        anywhere = false; any_break = false; tt = W_NONE;
    }
    let face = if rm >= 0 { style_row_cache[rm].mface } else { style_face(es, st) };
    let fs = if rm >= 0 { style_row_cache[rm].fs } else { s_fs(es, st) };
    var s = es.strs[es.boxes[b].txt];
    if bx_t1(es, b) >= 0 { s.len = bx_t1(es, b); }
    let orient = if es.axis_box >= 0 && !es.axis_sideways { text_orientation(es, st) } else { -1 };
    let upright = orient > 0;
    let space = (if upright { upright_space(es, face, fs) } else if rm >= 0 { style_row_cache[rm].sp } else { metric_advance(es, face, 32, font_size(fs)) }) + sp + wsp;
    var i = bx_t0(es, b);
    if !upright && wrap && (fl & LF_PLAIN_TEXT) != 0 && ascii_prepare(es, face) {
        let size = font_size(fs);
        let base = face * 128;
        let lk0 = ascii_faces[face].lk0;
        let lk1 = ascii_faces[face].lk1;
        let nokern = es.faces[face].nokern || (lk0 == 0 && lk1 == 0);
        let kface = if es.faces[face].base >= 0 { es.faces[face].base } else { face };
        let upem = es.faces[face].upem;
        var fell = false;
        while i < s.len {
            let c = es.units[s.start + i] as i64;
            if c <= 32 && is_text_space(c) {
                let st0 = i;
                while i < s.len && is_text_space(es.units[s.start + i] as i64) { i += 1; }
                if es.il_ws {
                    if st0 == 0 { collapsed_opportunity(es, mark); }
                    continue;
                }
                if discard_segment(es, b, s.start,s.len,st0,i) { continue; }
                es.il_ws = true;
                let at = es.ltext.len;
                es.ltext.push(32);
                es.items.push(LItem { k: IT_SPACE, box: b, s: at, n: 1, d0: st0, dn: i - st0, w: space, wrap: true });
                continue;
            }
            let st0 = i;
            let at = es.ltext.len;
            var w = 0.0;
            var kv = 0.0;
            var pc: i64 = -1;
            var ok = true;
            while i < s.len {
                let u = es.units[s.start + i] as i64;
                if u <= 32 && is_text_space(u) { break; }
                if u < 32 || u >= 127 || u == '-' { ok = false; break; }
                es.ltext.push(u as u16);
                w += ascii_chars[base + u].adv * size;
                if !nokern && pc >= 0 {
                    let has_l = if pc < 64 { (lk0 & (1 << pc)) != 0 } else { (lk1 & (1 << (pc - 64))) != 0 };
                    if has_l {
                        let lg = ascii_chars[base + pc].gid;
                        if lg > 0 { kv += (kern_of(es, kface, lg, ascii_chars[base + u].gid) as f64) / upem; }
                    }
                }
                pc = u;
                i += 1;
            }
            if !ok {
                es.ltext.resize(at);
                i = st0;
                fell = true;
                break;
            }
            let n = i - st0;
            es.items.push(LItem { k: IT_WORD, box: b, s: at, n: n, d0: st0, dn: n, w: w + kv * size, brk: false, wrap: true,
                word_head: text_word_head(es, b, st0, s.start, mark) });
            es.il_ws = false;
        }
        if !fell { return; }
    } else if !upright && !wrap && sp == 0.0 && wsp == 0.0 && tt == W_NONE && ascii_prepare(es, face) {
        let size = font_size(fs);
        let base = face * 128;
        let lk0 = ascii_faces[face].lk0;
        let lk1 = ascii_faces[face].lk1;
        let nokern = es.faces[face].nokern || (lk0 == 0 && lk1 == 0);
        let kface = if es.faces[face].base >= 0 { es.faces[face].base } else { face };
        let upem = es.faces[face].upem;
        if ws == W_PRE && !collapse && keep_nl && pe_line < 0 && text_alignment(es, st) != W_JUSTIFY {
            var fell = false;
            while i < s.len {
                let c = es.units[s.start + i] as i64;
                if c == 10 { es.items.push(LItem { k: IT_BR, box: b, d0: i, dn: 1 }); es.il_ws = true; i += 1; continue; }
                if c < 32 || c >= 127 { fell = true; break; }
                let st0 = i;
                let at = es.ltext.len;
                var w = 0.0;
                var kv = 0.0;
                var pc: i64 = -1;
                while i < s.len {
                    let u = es.units[s.start + i] as i64;
                    if u < 32 || u >= 127 { break; }
                    es.ltext.push(u as u16);
                    w += ascii_chars[base + u].adv * size;
                    if !nokern && pc >= 0 {
                        let has_l = if pc < 64 { (lk0 & (1 << pc)) != 0 } else { (lk1 & (1 << (pc - 64))) != 0 };
                        if has_l {
                            let lg = ascii_chars[base + pc].gid;
                            if lg > 0 { kv += (kern_of(es, kface, lg, ascii_chars[base + u].gid) as f64) / upem; }
                        }
                    }
                    pc = u;
                    i += 1;
                }
                let n = i - st0;
                es.items.push(LItem { k: IT_WORD, box: b, s: at, n: n, d0: st0, dn: n, w: w + kv * size, brk: false, wrap: false });
                es.il_ws = false;
            }
            if !fell { return; }
        } else if ws == W_NOWRAP && collapse && !keep_nl {
            var fell = false;
            while i < s.len {
                let c = es.units[s.start + i] as i64;
                if c <= 32 && is_text_space(c) {
                    let st0 = i;
                    while i < s.len && is_text_space(es.units[s.start + i] as i64) { i += 1; }
                    if es.il_ws { continue; }
                    if discard_segment(es, b, s.start, s.len, st0, i) { continue; }
                    es.il_ws = true;
                    let at = es.ltext.len;
                    es.ltext.push(32);
                    es.items.push(LItem { k: IT_SPACE, box: b, s: at, n: 1, d0: st0, dn: i - st0, w: space, wrap: false });
                    continue;
                }
                let st0 = i;
                let at = es.ltext.len;
                var w = 0.0;
                var kv = 0.0;
                var pc: i64 = -1;
                var ok = true;
                while i < s.len {
                    let u = es.units[s.start + i] as i64;
                    if u <= 32 && is_text_space(u) { break; }
                    if u < 32 || u >= 127 || u == '-' { ok = false; break; }
                    es.ltext.push(u as u16);
                    w += ascii_chars[base + u].adv * size;
                    if !nokern && pc >= 0 {
                        let has_l = if pc < 64 { (lk0 & (1 << pc)) != 0 } else { (lk1 & (1 << (pc - 64))) != 0 };
                        if has_l {
                            let lg = ascii_chars[base + pc].gid;
                            if lg > 0 { kv += (kern_of(es, kface, lg, ascii_chars[base + u].gid) as f64) / upem; }
                        }
                    }
                    pc = u;
                    i += 1;
                }
                if !ok {
                    es.ltext.resize(at);
                    i = st0;
                    fell = true;
                    break;
                }
                let n = i - st0;
                es.items.push(LItem { k: IT_WORD, box: b, s: at, n: n, d0: st0, dn: n, w: w + kv * size, brk: false, wrap: false,
                    word_head: text_word_head(es, b, st0, s.start, mark) });
                es.il_ws = false;
            }
            if !fell { return; }
        }
    } else if !upright && sp == 0.0 && wsp == 0.0 && tt == W_NONE &&
              ((wrap && (fl & LF_PLAIN_TEXT) != 0) || (!wrap && ws == W_NOWRAP && collapse && !keep_nl)) {
        // Fast ASCII word splitter for web fonts (where ascii_prepare is false):
        // feeds words directly into text_width's 4096-entry tw_cache.
        var fell = false;
        while i < s.len {
            let c = es.units[s.start + i] as i64;
            if c <= 32 && is_text_space(c) {
                let st0 = i;
                while i < s.len && is_text_space(es.units[s.start + i] as i64) { i += 1; }
                if es.il_ws {
                    if st0 == 0 && wrap { collapsed_opportunity(es, mark); }
                    continue;
                }
                if discard_segment(es, b, s.start, s.len, st0, i) { continue; }
                es.il_ws = true;
                let at = es.ltext.len;
                es.ltext.push(32);
                es.items.push(LItem { k: IT_SPACE, box: b, s: at, n: 1, d0: st0, dn: i - st0, w: space, wrap: wrap });
                continue;
            }
            let st0 = i;
            let at = es.ltext.len;
            var ok = true;
            while i < s.len {
                let u = es.units[s.start + i] as i64;
                if u <= 32 && is_text_space(u) { break; }
                if u < 32 || u >= 127 || u == '-' || (u < 64 && i + 1 < s.len && (es.units[s.start + i + 1] as i64) >= 0xFE00) { ok = false; break; }
                es.ltext.push(u as u16);
                i += 1;
            }
            if !ok {
                es.ltext.resize(at);
                i = st0;
                fell = true;
                break;
            }
            let n = i - st0;
            let ww = text_width(es, face, fs, 0.0, at, n);
            es.items.push(LItem { k: IT_WORD, box: b, s: at, n: n, d0: st0, dn: n, w: ww, brk: false, wrap: wrap,
                word_head: text_word_head(es, b, st0, s.start, mark) });
            es.il_ws = false;
        }
        if !fell { return; }
    }
    if tt == W_MATH_AUTO {
        // A variable of one letter is in italics of its own.
        let k, c = math_letter(es, es.units[s.start..s.start + s.len]);
        if c > 0 && face_gid(es, face_for(es, face, c), c) != 0 {
            let at = es.ltext.len;
            if c >= 0x10000 { es.ltext.push((0xD800 + ((c - 0x10000) >> 10)) as! u16); es.ltext.push((0xDC00 + ((c - 0x10000) & 1023)) as! u16); }
            else { es.ltext.push(c as! u16); }
            let n = es.ltext.len - at;
            es.items.push(LItem { k: IT_WORD, box: b, s: at, n: n, d0: k, dn: 1, w: line_width(es, orient, face, fs, sp, at, n), wrap: wrap });
            es.il_ws = false;
            return;
        }
    }
    let use_dictionary = wrap && wb != W_BREAK_ALL && !anywhere &&
        (wb == W_NORMAL || wb < 0 || !str_eq_ascii(es, wb, "manual"));
    var points: i64[>..] = [];
    var run_start = 0;
    var run_end = 0;
    var next_point = 0;
    while i < s.len {
        let c = es.units[s.start + i] as i64;
        if c == 10 && keep_nl { es.items.push(LItem { k: IT_BR, box: b, d0: i, dn: 1 }); es.il_ws = true; i += 1; continue; }
        if is_text_space(c) {
            let st0 = i;
            if collapse {
                while i < s.len && is_text_space(es.units[s.start + i] as i64) && !(keep_nl && es.units[s.start + i] as i64 == 10) { i += 1; }
                if es.il_ws {
                    if st0 == 0 && wrap { collapsed_opportunity(es, mark); }
                    continue;
                }
                if discard_segment(es, b, s.start,s.len,st0,i) { continue; }
                es.il_ws = true;
                let at = es.ltext.len;
                es.ltext.push(32);
                es.items.push(LItem { k: IT_SPACE, box: b, s: at, n: 1, d0: st0, dn: i - st0, w: space, wrap: wrap });
            } else {
                i += 1;
                // A preserved character separates collapsible runs on its two sides.
                es.il_ws = false;
                var w = space;
                var tab = 0.0;
                if c == 9 {
                    var tspace = space;
                    if sv(es, st, X_TAB_SIZE).k != CV_LEN {
                        var blk = es.boxes[b].parent;
                        while blk >= 0 && (es.boxes[blk].kind == BX_INLINE || es.boxes[blk].kind == BX_TEXT) { blk = es.boxes[blk].parent; }
                        if blk >= 0 && es.boxes[blk].st >= 0 && es.boxes[blk].st != st {
                            let bst = es.boxes[blk].st;
                            let bface = style_face(es, bst);
                            let bfs = s_fs(es, bst);
                            tspace = metric_advance(es, bface, 32, font_size(bfs)) + s_len(es, bst, X_LETTER_SPACING, 0.0) + s_len(es, bst, X_WORD_SPACING, 0.0);
                        }
                    }
                    tab = tab_width(es, st, tspace);
                    w = tab;
                }
                let at = es.ltext.len;
                es.ltext.push(32);
                es.items.push(LItem { k: IT_WORD, box: b, tab: tab, s: at, n: 1, d0: st0, dn: 1, w: w, brk: wrap, wrap: wrap });
            }
            continue;
        }
        // a word: up to a space, after a hyphen, or one CJK character
        let st0 = i;
        let at = es.ltext.len;
        let word_head = text_word_head(es, b, i, s.start, mark);
        var cap = tt == W_CAPITALIZE && word_head;
        var brk = false;
        var any_arab = false;
        var shy = false;
        while i < s.len {
            let u = es.units[s.start + i] as i64;
            if is_text_space(u) { break; }
            if i > st0 && other_separator(u) { break; }
            // A nonbreaking space is an expansion opportunity but does
            // not introduce a soft break. Give it its own advance.
            if i > st0 && (u == 0xA0 || es.units[s.start + i - 1] == 0xA0) && (wsp != 0.0 || text_alignment(es, st) == W_JUSTIFY) { break; }
            if u >= 0xE00 && use_dictionary && dictionary_script(u) {
                if i >= run_end {
                    run_start = i;
                    run_end = i + 1;
                    while run_end < s.len && dictionary_script(es.units[s.start + run_end] as i64) { run_end += 1; }
                    dictionary_breaks(es, s.start + run_start, run_end - run_start, points);
                    next_point = 0;
                }
                if next_point < points.len && i == run_start + points[next_point] {
                    next_point += 1;
                    if i > st0 { brk = true; break; }
                }
            }
            if u == 0xAD { shy = true; }
            if u >= 0x231A || ((u < 0x40 || u == 0xA9 || u == 0xAE) && i + 1 < s.len && (es.units[s.start + i + 1] as i64 == 0xFE0F || es.units[s.start + i + 1] as i64 == 0x20E3)) {
                let ideo = ideo_span(es.units[s.start + i..s.start + s.len], 0);
                if ideo > 0 {
                    if i == st0 { for k in ideo { let x = es.units[s.start + i + k]; if x as i64 >= 0x590 && unit_is_bidi(x as i64) { il_has_bidi = true; } es.ltext.push(x); } i += ideo; brk = true; }
                    break;
                }
            }
            var o = u;
            if tt == W_UPPERCASE { o = upper_unit(u); } else if tt == W_LOWERCASE { o = lower_unit(u); }
            if cap { if u < 0x24D0 || u > 0x24E9 { o = upper_unit(u); } cap = false; }
            if o >= 0x590 {
                if o >= 0x620 && o < 0x6E0 { any_arab = true; }
                if unit_is_bidi(o) { il_has_bidi = true; }
            }
            es.ltext.push(o as u16);
            i += 1;
            if (u == '-' || u == 0x2010 || u == 0x2013 || u == 0x2014) && i < s.len && i - st0 > 1 && !is_digit_unit(es.units[s.start + i] as i64) { brk = true; break; }
            if u == 0x2007 || u == 0x202F { break; }
            // Tibetan tsheg and Ethiopic wordspace stay on the preceding line.
            if u == 0xF0B || u == 0x1361 || u == 0x200B || (u >= 0x1680 && space_ba(u)) { brk = true; break; }
            if u >= 0x58A && u != 0x2010 && u != 0x2013 && i < s.len {
                let high = if i - st0 > 1 { es.units[s.start + i - 2] as i64 } else { 0 };
                let pair = u >= 0xDC00 && u < 0xE000 && high >= 0xD800 && high < 0xDC00;
                let cp = if pair { ((high - 0xD800) << 10) + u - 0xDC00 + 0x10000 } else { u };
                if break_class(cp) == LBC_AFTER && !wrap_mark(es.units[s.start + i] as i64) { brk = true; break; }
            }
        }
        if i < s.len && i > st0 {
            let p = es.units[s.start + i - 1] as i64;
            let q = es.units[s.start + i] as i64;
            if is_text_space(q) {
                if ws == W_BREAK_SPACES { brk = anywhere || space_ba(p); }
            } else {
                let q_ideo = q >= 0x231A || ((q < 0x40 || q == 0xA9 || q == 0xAE) && i + 1 < s.len && (es.units[s.start + i + 1] as i64 == 0xFE0F || es.units[s.start + i + 1] as i64 == 0x20E3));
                if brk || is_cjk(p) || (q_ideo && ideo_span(es.units[s.start + i..s.start + s.len], 0) > 0) { brk = may_break(es, b, st, p, q); }
            }
        }
        let n = es.ltext.len - at;
        if any_arab { arab_join(es, face, at, n); }
        // Join letters across discretionary breaks before splitting the
        // word. Keep one DOM offset for each soft hyphen, even if the
        // string shown at the selected break has a different length.
        var start = 0;
        if shy && wrap && s_kw(es, st, X_HYPHENS) != W_NONE {
            for j in n {
                if es.ltext[at + j] != 0xAD { continue; }
                if j > start {
                    let part = LItem { k: IT_WORD, box: b, s: at + start, n: j - start, d0: st0 + start, dn: j - start,
                        w: line_width(es, orient, face, fs, sp, at + start, j - start), emergency: emergency && cw >= 0.0,
                        word_head: word_head && start == 0 };
                    if any_break && (anywhere || wb == W_BREAK_ALL) { split_word(es, part, false); }
                    else { es.items.push(part); }
                }
                hyphen_item(es, b, at + j, st0 + j, 1);
                start = j + 1;
            }
        }
        if start < n {
            let len = n - start;
            let item = LItem { k: IT_WORD, box: b, s: at + start, n: len, d0: st0 + start, dn: len,
                w: line_width(es, orient, face, fs, sp, at + start, len) + (if len == 1 && es.ltext[at + start] == 0xA0 { wsp } else { 0.0 }),
                brk: anywhere || brk, wrap: wrap, emergency: emergency && cw >= 0.0, word_head: word_head && start == 0 };
            if any_break && (anywhere || wb == W_BREAK_ALL) && len > 1 { split_word(es, item, false); }
            else { es.items.push(item); }
        }
        if es.il_ws && !only_bidi_controls(es, at, n) { es.il_ws = false; }
    }
    // Preserve the marker's own suffix while collapsing whitespace
    // immediately following it in the list item.
    if marker && s.len > 0 && is_text_space(es.units[s.start + s.len - 1] as i64) { es.il_ws = true; }
}
// Break-all adds opportunities between letters. Glue and punctuation
// still constrain both sides of the break, including across inline edges.
fn break_all_pair(es: Es&, b: i64, st: i64, p: i64, q: i64) -> bool {
    if is_alpha_unit(p) && is_alpha_unit(q) { return true; }
    if q == '/' || q == 0x1361 || q == 0xF0B || p == '\\' || p == 0x2060 || q == 0x2060 { return false; }
    return may_break(es, b, st, p, q);
}
fn split_word(es: Es&, it: LItem, fallback: bool) {
    let st = es.boxes[it.box].st;
    let face = style_face(es, st);
    let fs = s_fs(es, st);
    let sp = s_len(es, st, X_LETTER_SPACING, 0.0);
    let orient = if es.axis_box >= 0 && !es.axis_sideways { text_orientation(es, st) } else { -1 };
    let break_all = !fallback && s_kw(es, st, X_WORD_BREAK) == W_BREAK_ALL && s_kw(es, st, X_LINE_BREAK) != W_ANYWHERE;
    let spaces = s_kw(es, st, X_WHITE_SPACE) == W_BREAK_SPACES;
    var k: i64 = 0;
    while k < it.n {
        let m = char_span(es.ltext[it.s..it.s + it.n], k);
        let w = line_width(es, orient, face, fs, sp, it.s + k, m);
        // break-all gives breaks inside words, but not before the first
        // preserved space. An emergency break can still prevent overflow.
        let original = k + m == it.n && it.brk;
        var brk = fallback || original || k + m < it.n || !spaces;
        if break_all && k + m < it.n {
            brk = break_all_pair(es, it.box, st, es.ltext[it.s + k] as i64, es.ltext[it.s + k + m] as i64);
        }
        es.items.push(LItem { k: IT_WORD, box: it.box, s: it.s + k, n: m, d0: it.d0 + k, dn: m, w: w, brk: brk, fallback_break: fallback && (!original || it.fallback_break), word_head: it.word_head && k == 0 });
        k += m;
    }
}
// A word can span several text nodes and inline edges. Split at character
// boundaries only when the entire run between normal breaks is too wide.
// Append the replacement suffix out of the way of the input, then move it
// back once. Lines without an overflow need no temporary storage.
fn emergency_breaks(es: Es&, mark: i64, cw: f64) {
    let end = es.items.len;
    var replace = end;
    var start = mark;
    var width = 0.0;
    var eligible = false;
    for i in mark..end {
        let it = es.items[i];
        if it.k == IT_WORD || it.k == IT_OPEN || it.k == IT_CLOSE {
            width += it.w;
            if it.emergency { eligible = true; }
            // An emergency opportunity at an inline edge must not
            // split the word for the purpose of measuring overflow.
            if !(it.brk && it.wrap && !it.fallback_break) && i + 1 < end { continue; }
        }
        let split = eligible && width > cw + 0.02;
        if split && replace == end { replace = start; }
        if replace < end {
            for j in start..i+1 {
                let part = es.items[j];
                if split && part.emergency { split_word(es, part, true); }
                else { es.items.push(part); }
            }
        }
        start = i + 1;
        width = 0.0;
        eligible = false;
    }
    if replace < end {
        let count = es.items.len - end;
        for i in count { es.items[replace + i] = es.items[end + i]; }
        es.items.resize(replace + count);
    }
}
// Distance from the line's baseline (positive down) of an inline box's own baseline.
fn inl_shift(es: Es&, b: i64) -> f64 {
    if es.axis_box >= 0 { return turned_shift(es, b); }
    return alphabetic_shift(es, b);
}
// How far below the middle of a font its alphabetic baseline is. The half of
// an odd height that is over the middle is the larger one.
fn below_middle(es: Es&, st: i64) -> f64 {
    let face = style_face(es, st);
    let size = s_fs(es, st);
    return middle_drop(es, face_asc(es, face, size), face_desc(es, face, size));
}
fn middle_drop(es: const Es&, asc: f64, desc: f64) -> f64 {
    let half = floor((asc + desc) / 2.0);
    return if under_first(es) { asc - half } else { half - desc };
}
fn inside_marker(es: const Es&, b: i64) -> bool { return es.boxes[b].anon && lb_mst(es, es.boxes[b]) >= 0; }
// Vertical lines with mixed or upright text align the middles of their
// fonts, not their alphabetic baselines.
fn central_line(es: const Es&, st: i64) -> bool {
    return es.axis_box >= 0 && !es.axis_sideways && text_orientation(es, st) >= 0;
}
// Is the under side of the line the one that lines are laid out from?
fn under_first(es: const Es&) -> bool { return es.axis_box >= 0 && es.axis_lr && !es.axis_sideways; }
// Lines are laid out as if their over side came first. In vertical-lr
// it comes last, so the ascent and descent of a font trade places.
fn turned_shift(es: Es&, b: i64) -> f64 {
    let st = es.boxes[b].st;
    let p = es.boxes[b].parent;
    if st < 0 || p < 0 || es.boxes[b].anon && !inside_marker(es, b) { return 0.0; }
    let pst = es.boxes[p].st;
    let central = central_line(es, pst);
    if !central && !under_first(es) { return alphabetic_shift(es, b); }
    let from = if central { below_middle(es, pst) } else { over_under(es, pst) };
    let v = sv(es, st, X_VERTICAL_ALIGN);
    let align = inline_alignment(es, st);
    let edge = if align == W_TEXT_TOP || align == W_TEXT_BOTTOM { align } else if v.k == CV_KW && (v.s == W_TEXT_TOP || v.s == W_TEXT_BOTTOM) { v.s } else { -1 };
    if edge >= 0 && !under_first(es) { return alphabetic_shift(es, b); }
    if edge >= 0 {
        let face = style_face(es, pst);
        let size = s_fs(es, pst);
        let offset = if v.k == CV_LEN { v.a + v.b * line_height(es, st) / 100.0 } else { 0.0 };
        var a = 0.0;
        var d = 0.0;
        if edge == align { let own = style_face(es, st); a = face_asc(es, own, s_fs(es, st)); d = face_desc(es, own, s_fs(es, st)); }
        else { a, d = inl_extent(es, st); }
        return offset + (if edge == W_TEXT_TOP { face_desc(es, face, size) - d } else { a - face_asc(es, face, size) });
    }
    if v.k == CV_KW && v.s == W_MIDDLE {
        if !under_first(es) { return alphabetic_shift(es, b) - from; }
        let face = style_face(es, pst);
        let a, d = inl_extent(es, st);
        return (a - d) / 2.0 + floor(es.faces[face].xh * s_fs(es, pst) / es.faces[face].upem * 32.0) / 64.0 - from;
    }
    let own = if central { below_middle(es, st) } else { over_under(es, st) };
    let up = alphabetic_shift(es, b);
    return own - from + (if under_first(es) { -up } else { up });
}
fn over_under(es: Es&, st: i64) -> f64 {
    let face = style_face(es, st);
    let size = s_fs(es, st);
    return face_asc(es, face, size) - face_desc(es, face, size);
}
fn alphabetic_shift(es: Es&, b: i64) -> f64 {
    let st = es.boxes[b].st;
    if st < 0 || es.boxes[b].anon { return 0.0; }
    let align = inline_alignment(es, st);
    if align < 0 && (layout_flags(es, st) & LF_VA_BASELINE) != 0 { return 0.0; }
    let v = sv(es, st, X_VERTICAL_ALIGN);
    // A length shifts the selected baseline. Align the two fonts'
    // text edges first, independently of half-leading.
    if align == W_TEXT_TOP || align == W_TEXT_BOTTOM {
        let p = es.boxes[b].parent;
        let parent = if p >= 0 { es.boxes[p].st } else { st };
        let face = style_face(es, st);
        let pf = style_face(es, parent);
        let size = s_fs(es, st);
        let ps = s_fs(es, parent);
        let offset = if v.k == CV_LEN { v.a + v.b * line_height(es, st) / 100.0 } else { 0.0 };
        if align == W_TEXT_TOP { return face_asc(es, face, size) - face_asc(es, pf, ps) - offset; }
        return face_desc(es, pf, ps) - face_desc(es, face, size) - offset;
    }
    if v.k == CV_KW && v.s == W_BASELINE { return 0.0; }
    var fs = s_fs(es, st);
    if es.boxes[b].parent >= 0 { fs = s_fs(es, es.boxes[es.boxes[b].parent].st); }
    if v.k == CV_LEN { return -(v.a + v.b * line_height(es, st) / 100.0); }
    if v.k != CV_KW { return 0.0; }
    // Inline text aligns its line-height box against the parent's
    // font. Half-leading can be negative on either side.
    if v.s == W_TEXT_TOP || v.s == W_TEXT_BOTTOM || v.s == W_MIDDLE {
        let p = es.boxes[b].parent;
        let parent = if p >= 0 { es.boxes[p].st } else { st };
        let face = style_face(es, parent);
        let a, d = inl_extent(es, st);
        if v.s == W_TEXT_TOP { return a - face_asc(es, face, fs); }
        if v.s == W_TEXT_BOTTOM { return face_desc(es, face, fs) - d; }
        let xh = es.faces[face].xh * fs / es.faces[face].upem;
        return (a - d) / 2.0 - floor(xh * 32.0) / 64.0;
    }
    if v.s == W_SUB { return floor(fs * 64.0 / 5.0) / 64.0 + 1.0; }
    if v.s == W_SUPER { return -floor(fs * 64.0 / 3.0) / 64.0 - 1.0; }
    return 0.0;
}
// A top or bottom aligned subtree has its own baseline. Measure the
// descendants against that baseline, then contribute only their total
// height to the line. Nested edge-aligned boxes start independent groups.
struct InlineGroup {
    box: i64, parent: i64, bottom: bool,
    outer_a: f64, outer_d: f64, a: f64 = 0.0, d: f64 = 0.0
}
fn inline_line_extent(es: Es&, b: i64, groups: InlineGroup[>..]&, active: i64&, shift: f64&, a: f64&, d: f64&) {
    let st = es.boxes[b].st;
    let ba, bd = inl_extent(es, st);
    if !es.boxes[b].anon && (layout_flags(es, st) & LF_VA_BASELINE) == 0 {
        let v = s_kw(es, st, X_VERTICAL_ALIGN);
        if v == W_TOP || v == W_BOTTOM {
            groups.push(InlineGroup { box: b, parent: active, bottom: v == W_BOTTOM, outer_a: a, outer_d: d });
            active = groups.len - 1;
            shift = 0.0;
            a = ba; d = bd;
            return;
        }
    }
    if ba - shift > a { a = ba - shift; }
    if bd + shift > d { d = bd + shift; }
}
fn finish_inline_group(groups: InlineGroup[>..]&, active: i64&, a: f64&, d: f64&, top: f64&, bottom: f64&) {
    let g = groups[active];
    groups[active].a = a;
    groups[active].d = d;
    if g.bottom {
        if a + d > bottom { bottom = a + d; }
    } else if a + d > top { top = a + d; }
    a = g.outer_a; d = g.outer_d;
    active = g.parent;
}
// Positioning visits the same inline openings in order, including
// continuations. Each line has its own set of measured groups.
fn inl_position(es: Es&, b: i64, parent: f64, a: f64, d: f64, groups: const InlineGroup[:], cursor: i64&) -> f64 {
    let st = es.boxes[b].st;
    if st < 0 { return parent; }
    if es.boxes[b].anon { return if es.axis_box >= 0 && inside_marker(es, b) { parent + inl_shift(es, b) } else { parent }; }
    if (layout_flags(es, st) & LF_VA_BASELINE) != 0 && inline_alignment(es, st) < 0 && es.axis_box < 0 { return parent; }
    if cursor < groups.len && groups[cursor].box == b {
        let g = groups[cursor];
        cursor += 1;
        if g.bottom != under_first(es) { return d - g.d; }
        return g.a - a;
    }
    // A blank line or quirks-mode inline can skip the extent pass.
    let v = s_kw(es, st, X_VERTICAL_ALIGN);
    if v == W_TOP || v == W_BOTTOM {
        let ba, bd = inl_extent(es, st);
        if (v == W_BOTTOM) != under_first(es) { return d - bd; }
        return ba - a;
    }
    return parent + inl_shift(es, b);
}
// Moves what follows a piece of text as the pair of characters there asks.
fn kern_items(es: Es&, mark: i64) {
    if es.items.len - mark <= 1 { return; }
    var last: i64 = -1;
    for j in mark..es.items.len {
        let it = es.items[j];
        if it.k == IT_WORD || it.k == IT_SPACE {
            if last >= 0 && bx_part(es, es.items[last].box) != it.box && it.n > 0 && it.lv == es.items[last].lv {
                let was = es.items[last];
                let st = es.boxes[it.box].st;
                let sw = es.boxes[was.box].st;
                let face = if !es.feats_lang && !es.has_opsz && es.styles[st].feat_owner < 0 { style_face_plain(es, st) } else { style_face(es, st) };
                let a = es.ltext[was.s + was.n - 1] as i64;
                let b2 = es.ltext[it.s] as i64;
                // RTL text has already been mirrored, but the items
                // remain in logical order until the line is broken.
                let rtl = it.lv % 2 != 0;
                var skip = rtl && !(a >= 0x3001 && b2 >= 0x3001 && wide_mark(b2, a));
                if !skip && a < 128 && b2 < 128 && face >= 0 && face < ascii_faces.len && ascii_faces[face].state == 1 {
                    if es.faces[face].nokern { skip = true; }
                    else {
                        let has_l = if a < 64 { (ascii_faces[face].lk0 & (1 << a)) != 0 } else { (ascii_faces[face].lk1 & (1 << (a - 64))) != 0 };
                        if !has_l { skip = true; }
                    }
                }
                if !skip && es.axis_box >= 0 && !es.axis_sideways {
                    let orient = text_orientation(es, st);
                    if orient > 0 || sw != st && text_orientation(es, sw) > 0 ||
                            orient == 0 && (vertical_kind(a) != 0 || vertical_kind(b2) != 0) { skip = true; }
                }
                if !skip && (st == sw || face == style_face(es, sw) && s_fs(es, st) == s_fs(es, sw)) {
                    let size = font_size(s_fs(es, st));
                    let k = if rtl { pair_of(es, face, b2, a, size) } else { pair_of(es, face, a, b2, size) };
                    // with a space the space takes it, which goes at the end of a line
                    var to = last;
                    if it.k == IT_SPACE || rtl { to = j; }
                    // An opening mark loses its leading bearing. Keep
                    // the preceding glyph's full hit and selection area.
                    if !rtl && k < 0.0 && b2 >= 0x3001 && wide_kind(b2) == 1 && wide_mark(a, b2) && es.axis_box < 0 {
                        to = j;
                        es.items[j].trim_start = true;
                    }
                    if k != 0.0 { es.items[to].w += k; }
                }
            }
            last = -1;
            if it.n > 0 && it.tab == 0.0 { last = j; }
        }
        else if (it.k == IT_OPEN || it.k == IT_CLOSE) && it.w == 0.0 {
            // Generated markers shape independently of the adjacent text.
            if es.boxes[it.box].anon && lb_mst(es, es.boxes[it.box]) >= 0 { last = -1; }
        }
        else { last = -1; }
    }
}
recursive fn lay_inline(es: Es&, b: i64, cw: f64, ch: f64) -> f64 {
    let reuse = es.flow_reuse && es.col_deep == 0;
    let old_f0: i64 = es.boxes[b].f0;
    let old_fn: i64 = es.boxes[b].fn_;
    var old_s0: i64 = 1000000000;
    var old_s1: i64 = 0;
    var old_chars: i64 = 0;
    if reuse && old_fn > 0 {
        for i in old_f0..old_f0 + old_fn {
            let f = es.frags[i];
            if f.k == 1 && f.n > 0 {
                if f.s < old_s0 { old_s0 = f.s; }
                if f.s + f.n > old_s1 { old_s1 = f.s + f.n; }
                old_chars += f.n;
            }
        }
    }
    let lt0 = es.ltext.len;
    let mark = es.items.len;
    let prev_bidi = il_has_bidi;
    il_has_bidi = false;
    es.il_ws = true;
    var tabs = RubyCursor { line: b };
    if inl_collect(es, b, cw, ch, false, mark, tabs) { hyphenate_items(es, mark); }
    var has_atom = false;
    if reuse {
        for j in mark..es.items.len { if es.items[j].k == IT_ATOM { has_atom = true; break; } }
    }
    let h = break_lines(es, b, cw, mark);
    il_has_bidi = prev_bidi;
    es.items.resize(mark);
    if reuse && es.clamp.box != b {
        let new_f0: i64 = es.boxes[b].f0;
        let new_fn: i64 = es.boxes[b].fn_;
        if !has_atom && old_s0 < old_s1 && old_s1 <= lt0 && old_s1 - old_s0 == old_chars {
            let new_lt = es.ltext.len - lt0;
            if new_lt > 0 && new_lt <= old_chars {
                for i in new_lt { es.ltext[old_s0 + i] = es.ltext[lt0 + i]; }
                let delta = old_s0 - lt0;
                for i in new_f0..new_f0 + new_fn {
                    if es.frags[i].k == 1 && es.frags[i].n > 0 && es.frags[i].s >= lt0 {
                        es.frags[i].s = (es.frags[i].s + delta) as i32;
                    }
                }
                es.ltext.resize(lt0);
            }
        }
        if old_fn > 0 && new_fn <= old_fn && old_f0 + old_fn <= new_f0 && new_f0 + new_fn == es.frags.len {
            for i in new_fn { es.frags[old_f0 + i] = es.frags[new_f0 + i]; }
            for i in new_fn..old_fn { es.frags[old_f0 + i].k = 0; }
            es.boxes[b].f0 = old_f0 as i32;
            es.boxes[b].fn_ = new_fn as i32;
            es.frags.resize(new_f0);
        }
    }
    return h;
}
fn text_ink_x(es: const Es&, f: Frag, st: i64, x: f64) -> f64 {
    return if f.trim_start { x - 0.5 * font_size(s_fs(es, st)) } else { x };
}
fn push_text_frag(es: Es&, lf: i64, it: LItem, fx: f64, fy: f64, fh: f64, fbase: f64, allow_merge: bool) {
    if allow_merge && es.frags.len > lf && !it.trim_start && it.tab == 0.0 && !it.rev && it.n > 0 && it.n == it.dn {
        let last = es.frags.len - 1;
        let prev = es.frags[last];
        if prev.k == 1 && prev.box == it.box && !prev.trim_start && !prev.rev && prev.n > 0 && prev.n == prev.dn &&
            prev.y == fy && prev.h == fh && prev.base == fbase &&
            prev.s + prev.n == it.s && prev.d0 + prev.dn == it.d0 &&
            abs_f((prev.x + prev.w) - fx) < 1.0e-6 &&
            (es.ltext[prev.s + prev.n - 1] == 32 || es.ltext[it.s] == 32) {
            let bst = es.boxes[it.box].st;
            if (layout_flags(es, bst) & LF_PLAIN_TEXT) != 0 {
                let rm = row_metrics_idx(es, bst);
                let tf = if rm >= 0 { style_row_cache[rm].mface } else { style_face(es, bst) };
                let tfs = if rm >= 0 { style_row_cache[rm].fs } else { s_fs(es, bst) };
                if !es.faces[tf].whole && tfs == font_size(tfs) {
                    es.frags[last].w = prev.w + it.w;
                    es.frags[last].n = (prev.n + it.n) as i32;
                    es.frags[last].dn = (prev.dn + it.dn) as i32;
                    return;
                }
            }
        }
    }
    es.frags.push(Frag { k: 1, box: it.box as i32, x: fx, y: fy, w: it.w, h: fh, base: fbase, s: it.s as i32, n: it.n as i32, d0: it.d0 as i32, dn: it.dn as i32, rev: it.rev, trim_start: it.trim_start });
}
// Does the line stay at the same origin and keep the same contents
// whenever its border box has room for every item? Invoked only for
// simple retained block flows, with unchanged descendant styles.
fn fixed_run(es: Es&, b: i64, first: i64, end: i64) -> bool {
    if es.boxes[b].inl || es.boxes[b].anon { return false; }
    let st = es.boxes[b].st;
    if (layout_flags(es, st) & LF_FIXED_BLOCK_OK) == 0 { return false; }
    if es.boxes[b].kind == BX_REPL && aspect_of(es, b) > 0.0 { return false; }
    for j in first..end {
        let it = es.items[j];
        if it.w < 0.0 || it.tab > 0.0 || it.k < IT_WORD || it.k > IT_CLOSE || it.box < 0 { return false; }
        let s = es.boxes[it.box].st;
        if s < 0 { return false; }
        let sf = layout_flags(es, s);
        if it.k == IT_OPEN { if (sf & LF_FIXED_EDGES) == 0 { return false; } }
        else if it.k == IT_ATOM { if (sf & LF_FIXED_ATOM_OK) == 0 { return false; } }
        else if it.k == IT_WORD { if (sf & LF_WORD_BREAK_OK) == 0 { return false; } }
    }
    return true;
}
fn first_line_style(es: const Es&, b: i64) -> i64 {
    // The internal base and annotation contexts are part of the outer
    // line, even though each is laid out using a block box.
    if es.boxes[b].ruby != 0 { return -1; }
    var cur = b;
    while cur >= 0 {
        let x = es.boxes[cur];
        if x.kind == BX_BLOCK && x.ext >= 0 && es.b_ext[x.ext].fl_st >= 0 { return es.b_ext[x.ext].fl_st as i64; }
        let p = x.parent;
        if p < 0 || x.inl || x.out != 0 || es.boxes[p].kind != BX_BLOCK { break; }
        // Only earlier in-flow siblings consume the parent's first line.
        var child = es.boxes[p].first;
        while child >= 0 && es.boxes[child].out != 0 { child = es.boxes[child].next; }
        if child != cur { break; }
        cur = p;
    }
    return -1;
}
// A spanning inline has two sets of computed lengths. Resolve its
// declarations under the first-line style without replacing its DOM style.
fn swap_line_inline(es: Es&, b: i64) {
    let q = es.boxes[b];
    if q.ext < 0 || q.kind != BX_INLINE || es.b_ext[q.ext].fl_st < 0 { return; }
    es.boxes[b].st = es.b_ext[q.ext].fl_st;
    es.boxes[b].edges = es.b_ext[q.ext].fl_edges;
    es.b_ext[q.ext].fl_st = q.st;
    es.b_ext[q.ext].fl_edges = q.edges;
}
fn swap_line_inlines(es: Es&, start: i64, end: i64) {
    for i in start..end { if es.items[i].k == IT_OPEN { swap_line_inline(es, es.items[i].box); } }
}
recursive fn first_line_children(es: Es&, root: i64, parent: i64) {
    var b = es.boxes[root].first;
    while b >= 0 {
        let q = es.boxes[b];
        let n = q.node;
        if q.out == 0 && q.kind == BX_INLINE && !q.anon && n >= 0 && es.nodes[n].style == q.st {
            es.mlist.clear(); es.mkeys.clear(); es.mroots.clear(); es.mhosts.clear();
            css_match_rules(es, n, -1);
            es.hints.clear();
            style_hints(es, n);
            let attr = attr_find(es, n, A_STYLE);
            var inl: i64 = 0;
            if attr >= 0 {
                let v = es.attrs[attr];
                let text = if v.resolved >= 0 { v.resolved } else { v.val };
                inl = dict_or(es.inline_by_str, css_text_key(es, text), 0);
            }
            let ps = style_new(es, n, parent);
            style_building = true;
            style_apply(es, ps, inl);
            style_building = false;
            style_fix(es, ps, n);
            let ext = bx_ext_at(es, b);
            es.b_ext[ext].fl_st = ps as i32;
            first_line_children(es, b, ps);
        } else if q.out == 0 && q.kind == BX_BLOCK && !q.inl {
            if first_line_style(es, b) == parent { first_line_children(es, b, parent); }
            break;
        }
        b = q.next;
    }
}
fn first_line_edge(es: Es&, it: LItem, cw: f64) -> f64 {
    let b = it.box;
    let slot = es.boxes[b].ext;
    if slot < 0 || es.b_ext[slot].fl_st < 0 { return it.w; }
    if it.k == IT_OPEN {
        swap_line_inline(es, b);
        inline_edges(es, b, cw);
        swap_line_inline(es, b);
    }
    let ix = es.b_ext[slot].fl_edges;
    if ix < 0 { return 0.0; }
    let edge = es.b_edges[ix];
    if (it.k == IT_OPEN) != is_rtl(es, b) { return edge.ml + edge.bl + edge.pl; }
    return edge.mr + edge.br + edge.pr;
}
// Use the first-line font while choosing a break, but leave the
// uncommitted suffix measured in its ordinary font for the next line.
fn first_line_width(es: Es&, it: LItem, st: i64, line: i64) -> f64 {
    if it.tab > 0.0 || it.hyphen || it.n <= 0 { return it.w; }
    let own = es.boxes[it.box].st;
    if own != st && (s_fs(es, own) != s_fs(es, st) || style_face(es, own) != style_face(es, st)) { return it.w; }
    let face = style_face(es, line);
    let fs = s_fs(es, line);
    let ls = s_len(es, line, X_LETTER_SPACING, 0.0);
    if it.k == IT_SPACE {
        let ws = s_len(es, line, X_WORD_SPACING, 0.0);
        let ordinary_face = style_face(es, own);
        if face != ordinary_face && es.axis_box < 0 && fs == s_fs(es, own) &&
            s_kw(es, line, X_TEXT_TRANSFORM) == s_kw(es, own, X_TEXT_TRANSFORM) &&
            ls == s_len(es, own, X_LETTER_SPACING, 0.0) && ws == s_len(es, own, X_WORD_SPACING, 0.0) {
            // Different fallback lists can select the same space. Retain the
            // original inline advance, not a second rounding of that width.
            let before, bg, bn, bc = next_glyph(es, ordinary_face, it.s, it.s + 1, false);
            let after, ag, an, ac = next_glyph(es, face, it.s, it.s + 1, false);
            if before == after && bg == ag && bn == an && bc == ac { return it.w; }
        }
        return metric_advance(es, face, 32, font_size(fs)) + ls + ws;
    }
    return text_width(es, face, fs, ls, it.s, it.n);
}
// Use the original code units so the first line can override an ordinary
// case transform. Items retain their source offsets for caret placement.
// Only accepted items retain the alternative glyphs in the layout buffer.
fn first_line_item(es: Es&, it: LItem, st: i64, line: i64, transform: bool, commit: bool) -> LItem {
    var out = it;
    if transform && it.k == IT_WORD && it.tab == 0.0 && !it.hyphen && it.n > 0 && it.n == it.dn {
        let q = es.boxes[it.box];
        if q.txt >= 0 {
            let text = es.strs[q.txt];
            if it.d0 >= 0 && it.d0 + it.dn <= text.len {
                var sty = line;
                var parent = q.parent;
                while parent >= 0 && es.boxes[parent].kind == BX_INLINE {
                    let ix = es.boxes[parent].ext;
                    if ix >= 0 && es.b_ext[ix].fl_st >= 0 {
                        sty = es.b_ext[ix].fl_st;
                        break;
                    }
                    parent = es.boxes[parent].parent;
                }
                let tt = s_kw(es, sty, X_TEXT_TRANSFORM);
                let old = s_kw(es, q.st, X_TEXT_TRANSFORM);
                if tt != old && (tt == W_UPPERCASE || tt == W_LOWERCASE || tt == W_CAPITALIZE || tt == W_NONE || tt < 0) {
                    let at = es.ltext.len;
                    var changed = false;
                    for k in it.n {
                        let raw = es.units[text.start + it.d0 + k] as i64;
                        let upper = upper_unit(raw);
                        let lower = lower_unit(raw);
                        let prev = es.ltext[it.s + k] as i64;
                        // Preserve prepared non-cased glyphs, such as Arabic joining.
                        var next = prev;
                        if upper != lower {
                            next = if tt == W_UPPERCASE || (tt == W_CAPITALIZE && it.word_head && k == 0) { upper }
                                else if tt == W_LOWERCASE { lower } else { raw };
                        }
                        if next != prev { changed = true; }
                        es.ltext.push(next as u16);
                    }
                    if changed {
                        let f = style_face(es, sty);
                        let fs = s_fs(es, sty);
                        let ls = s_len(es, sty, X_LETTER_SPACING, 0.0);
                        let orient = if es.axis_box >= 0 && !es.axis_sideways { text_orientation(es, sty) } else { -1 };
                        out.w = line_width(es, orient, f, fs, ls, at, it.n);
                        if commit { out.s = at; }
                    }
                    if !changed || !commit { es.ltext.resize(at); }
                    if changed { return out; }
                }
            }
        }
    }
    out.w = first_line_width(es, it, st, line);
    return out;
}
// A block splitting an inline creates continuations on either side.
// An empty continuation with no edges contributes no formatted line.
// An ordinary empty block still stops propagation.
fn trim_skip_sibling(es: const Es&, b: i64) -> bool {
    let q = es.boxes[b];
    if q.out != 0 { return true; }
    if !q.anon || !q.ifc || q.node >= 0 { return false; }
    var c = q.first;
    while c >= 0 {
        let x = es.boxes[c];
        if x.out == 0 && !blank_text(es, c) {
            if x.kind != BX_INLINE || (layout_flags(es, x.st) & LF_ZERO_EDGES) == 0 { return false; }
            let left, right = split_edges(es, c);
            if !left && !right { return false; }
            var child = x.first;
            while child >= 0 {
                if !blank_text(es, child) { return false; }
                child = es.boxes[child].next;
            }
        }
        c = x.next;
    }
    return true;
}
fn trim_sides(es: Es&, st: i64) -> bool, bool {
    if !es.styles[st].broken { return false, false; }
    let how = style_kept_value(es, st, atom(es, "text-box-trim"));
    if how.k != CV_STR { return false, false; }
    let both = str_eq_ascii(es, how.s, "trim-both");
    return both || str_eq_ascii(es, how.s, "trim-start"), both || str_eq_ascii(es, how.s, "trim-end");
}
fn trim_edge_value(es: Es&, st: i64) -> i64 {
    let edge, _owner = style_kept(es, es.cvars[..], es.styles[..], st, [atom(es, "text-box-edge")], true, false);
    return if edge >= 0 { es.cvars[edge].val } else { -1 };
}
// The two keywords select the over and under edges, respectively.
// A single ideographic keyword applies on both sides. Vertical-lr
// advances toward the over edge, so its first line trims under.
fn trim_extent(es: Es&, st: i64, edge: i64, start: bool, natural: f64) -> f64 {
    if edge < 0 { return natural; }
    let x = es.strs[edge];
    var lo = x.start;
    var hi = lo + x.len;
    while lo < hi && is_css_space(es.units[lo] as i64) { lo += 1; }
    while hi > lo && is_css_space(es.units[hi - 1] as i64) { hi -= 1; }
    let over = start != (es.axis_lr && !es.axis_sideways);
    if over {
        var i = lo;
        while i < hi && !is_css_space(es.units[i] as i64) { i += 1; }
        hi = i;
    } else {
        var i = hi;
        while i > lo && !is_css_space(es.units[i - 1] as i64) { i -= 1; }
        lo = i;
    }
    let fs = s_fs(es, st);
    var amount = 0.0;
    if over && units_eq_ci(es, lo, hi, "ex") { amount = unit_tall(es, st, fs, false); }
    else if over && units_eq_ci(es, lo, hi, "cap") { amount = unit_tall(es, st, fs, true); }
    else if !over && units_eq_ci(es, lo, hi, "alphabetic") {
        // The alphabetic baseline in BASE may be above the drawing
        // origin. Fonts without a roman coordinate default to zero.
        let index = style_face(es, st);
        let face = es.faces[index];
        let axis = if es.axis_box >= 0 && !es.axis_sideways { face.vertical } else { face.horizontal };
        amount = -(axis.roman as f64) * fs / face.upem;
    }
    else {
        let ink = units_eq_ci(es, lo, hi, "ideographic-ink");
        if !ink && !units_eq_ci(es, lo, hi, "ideographic") { return natural; }
        let index = style_face(es, st);
        let face = es.faces[index];
        let axis = if es.axis_box >= 0 && !es.axis_sideways { face.vertical } else { face.horizontal };
        let coord = if over { if ink { axis.icft } else { axis.idtp } } else { if ink { axis.icfb } else { axis.ideo } };
        if coord == NO_BASE { return natural; }
        amount = ((coord - axis.roman) as f64) * fs / face.upem;
        if !over { amount = -amount; }
    }
    if start == over { return amount; }
    // Line coordinates still use the original ascent and descent.
    // Apply just the change in extent from the opposite font edge.
    let f = style_face(es, st);
    return natural + amount - (if over { face_asc(es, f, fs) } else { face_desc(es, f, fs) });
}
// A block can request trimming of the first or last formatted line
// independently. Follow in-flow block edges, including anonymous runs.
// Border and padding separate the child's line from the ancestor edge.
fn text_trim(es: Es&, b: i64, st: i64, clipped: bool) -> bool, bool, i64 {
    if !es.has_text_trim { return false, false, -1; }
    var start = false;
    var end = false;
    var first = true;
    var last = true;
    var c = b;
    var in_clamp = clipped;
    while c >= 0 {
        let x = es.boxes[c];
        if x.kind != BX_BLOCK || x.st < 0 { break; }
        if !x.anon && es.styles[x.st].broken {
            let from_start, from_end = trim_sides(es, x.st);
            start = start || first && from_start;
            end = end || last && from_end;
        }
        if c == es.clamp.root { in_clamp = false; }
        let parent = x.parent;
        if parent < 0 || x.out != 0 || x.inl { break; }
        first = first && !start && bx_pt(es, c) == 0.0 && bx_bt(es, c) == 0.0;
        last = last && !end && bx_pb(es, c) == 0.0 && bx_bb(es, c) == 0.0;
        if first {
            var f = es.boxes[parent].first;
            while f >= 0 && f != c && trim_skip_sibling(es, f) { f = es.boxes[f].next; }
            first = f == c;
        }
        if last && !in_clamp {
            var n = x.next;
            while n >= 0 && trim_skip_sibling(es, n) { n = es.boxes[n].next; }
            last = n < 0;
        }
        if !first && !last { break; }
        c = parent;
    }
    if !start && !end { return false, false, -1; }
    // text-box-edge is inherited on the line, even when the trim
    // request originated on a different box.
    return start, end, trim_edge_value(es, st);
}
// A soft break consumes the space after a word, but the space contributes
// to neither line. Keep both positions so every trial uses measured widths.
struct BalancePoint {
    end: i64, ink: f64, next: f64, first_extra: f64,
    mean: f64 = 0.0, cost: f64 = 1.0e30, ink_cost: f64 = 0.0,
    prev: i64[6] = [0,0,0,0,0,0]
}

// The balancing pass considers at most six lines. Keep their ends
// inline so each nested line layout owns its break positions.
struct BalanceCuts { len: i64 = 0, ends: i64[6] = [0; 6] }

// Plan one paragraph without touching its fragments. Keep the line count
// from ordinary wrapping, then minimize variation in unused space.
// Limit work on long paragraphs and keep the normal breaker for tabs,
// discretionary hyphens and other widths that depend on the chosen breaks.
fn balance_paragraph(es: Es&, b: i64, p: i64, end: i64, cw: f64, y: f64, lh: f64,
                     indent: f64, soft: f64, spacing: f64, cuts: BalanceCuts&) {
    cuts.len = 0;
    if cw <= 0.0 || es.clamp.left == 0 || es.clamp.left == 1 { return; }
    var pts: BalancePoint[>..] = [];
    pts.push(BalancePoint { end: p, ink: 0.0, next: 0.0, first_extra: 0.0, cost: 0.0 });
    var x = 0.0;
    var ink = 0.0;
    var extra_spaces = 0.0;
    var first_extra = 0.0;
    var content = false;
    var i = p;
    var floats: i64[>..] = [];
    while i < end {
        let it = es.items[i];
        if it.k == IT_BR { break; }
        if pts.len > 256 || it.tab > 0.0 || it.hyphen || it.fallback_break ||
           (it.k == IT_ATOM && es.boxes[it.box].ruby == 1 && ruby_tabbed(es, es.boxes[it.box].first)) { return; }
        if it.k == IT_FLOAT { floats.push(i); }
        if it.k == IT_WORD && it.n == 1 && es.ltext[it.s] == 32 { return; }
        if it.k == IT_OPEN || it.k == IT_CLOSE {
            if it.w != 0.0 { return; }
        }
        if it.k == IT_ATOM && it.wrap && (it.stuck & 1) == 0 && content {
            var j = i;
            while j > p && es.items[j - 1].k == IT_OPEN { j -= 1; }
            pts.push(BalancePoint { end: j, ink: ink, next: x, first_extra: first_extra });
            content = false;
        }
        if it.k == IT_WORD || it.k == IT_ATOM {
            x += it.w;
            ink = x;
            first_extra = extra_spaces;
            content = true;
        } else if it.k == IT_SPACE && (content || pts.len > 1) { x += it.w; extra_spaces += spacing; }
        i += 1;
        if content && it.wrap && (it.k == IT_SPACE || it.k == IT_WBR || it.k == IT_WORD && it.brk ||
                                   it.k == IT_ATOM && (it.stuck & 2) == 0) {
            pts.push(BalancePoint { end: i, ink: ink, next: x, first_extra: first_extra });
            content = false;
        } else if !content && pts.len > 1 && (it.k == IT_CLOSE || it.k == IT_SPACE) {
            pts[pts.len - 1].end = i;
            pts[pts.len - 1].next = x;
        }
    }
    if content { pts.push(BalancePoint { end: i, ink: ink, next: x, first_extra: first_extra }); }
    if pts.len < 3 { return; }

    // Float placement is provisional. The actual line walk positions
    // them again as it reaches the chosen lines.
    let mark = es.floats.len;
    var widths: f64[6] = [0.0,0.0,0.0,0.0,0.0,0.0];
    var start: i64 = 0;
    var lines: i64 = 0;
    var f: i64 = 0;
    var top = y;
    var clipped = false;
    let last = pts.len - 1;
    while start < last && lines < 6 && (es.clamp.left < 0 || lines < es.clamp.left) {
        let inset = if lines == 0 { indent } else { soft };
        let l, r = line_band(es, top, lh, cw);
        var width = r - l - inset;
        var j = start + 1;
        while j <= last {
            while f < floats.len && floats[f] < pts[j].end {
                let box = es.items[floats[f]].box;
                let fw = es.boxes[box].w + bx_ml(es, box) + bx_mr(es, box);
                let before = pts[j - 1].next - pts[start].next;
                float_place(es, b, box, if before > 0.0 && before + fw > width + 0.01 { top + lh } else { top }, cw);
                let nl, nr = line_band(es, top, lh, cw);
                width = nr - nl - inset;
                f += 1;
            }
            let adjust = if lines == 0 { pts[j].first_extra } else { 0.0 };
            if j > start + 1 && pts[j].ink - pts[start].next + adjust > width + 0.02 { break; }
            j += 1;
        }
        // A height clamp applies to the ordinarily wrapped paragraph.
        // Balancing the hidden suffix can otherwise pull a large font
        // onto a different line and change the number of visible lines.
        var height = lh;
        if es.clamp.bottom >= 0.0 {
            let up, down = inl_extent(es, es.boxes[b].st);
            var above = up;
            var below = down;
            for k in pts[start].end..pts[j - 1].end {
                let t = es.items[k];
                if t.k == IT_WORD {
                    let a, d = inl_extent(es, es.boxes[t.box].st);
                    above = max(above, a);
                    below = max(below, d);
                }
            }
            height = above + below;
            if es.bfc_y + top + height > es.clamp.bottom + 0.01 { clipped = true; break; }
        }
        top += height;
        widths[lines] = width;
        start = j - 1;
        lines += 1;
    }
    es.floats.resize(mark);
    if lines < 2 || start < last && !clipped && es.clamp.left != lines { return; }
    var extra = 0.0;
    if start < last || lines == es.clamp.left && (i < end || clamp_has_more(es, b)) {
        let st = es.boxes[b].st;
        extra = mark_width(es, es.clamp.dots, style_face(es, st), s_fs(es, st));
        // A word that cannot fit on the clamped line leaves only the
        // ellipsis there. The preceding text can spread onto this line.
        if start < last && pts[start].ink - pts[start - 1].next > widths[lines - 1] + 0.02 { start -= 1; }
    }
    if start < lines { return; }
    // Iterate backwards so all predecessor costs still belong to the
    // preceding line. In a tie keep the earlier lines fuller.
    for line in lines {
        var j = start;
        while j > line {
            let room = widths[line] - (if j == start { extra } else { 0.0 });
            var best = 1.0e30;
            var ink_cost = 1.0e30;
            var prev: i64 = -1;
            var k = j - 1;
            while k >= line {
                let used = pts[j].ink - pts[k].next + (if line == 0 { pts[j].first_extra } else { 0.0 });
                let slack = room - used;
                if slack < -0.02 && k != j - 1 { break; }
                // First-line word spacing can change the total width as
                // breaks move. Update the mean and squared deviations,
                // using text widths only to break ties around floats.
                let delta = slack - pts[k].mean;
                let mean = pts[k].mean + delta / ((line + 1) as f64);
                let cost = pts[k].cost + delta * (slack - mean);
                let ink = pts[k].ink_cost + used * used;
                // Floats are rounded to layout units, glyph advances are
                // fractional. Break ties within one unit of slack deviation
                // by balancing the ink instead of the rounding error.
                let tie = if floats.len > 0 { (sqrt(cost) + sqrt(best)) / 64.0 } else { 0.0001 };
                if cost < best - tie || (abs_f(cost - best) <= tie && ink < ink_cost - 0.0001) {
                    best = cost; ink_cost = ink; prev = k; pts[j].mean = mean;
                }
                k -= 1;
            }
            pts[j].cost = best;
            pts[j].ink_cost = ink_cost;
            pts[j].prev[line] = prev;
            j -= 1;
        }
    }
    if pts[start].cost >= 1.0e30 { return; }
    cuts.len = lines;
    var n = lines;
    while n > 0 {
        n -= 1;
        cuts.ends[n] = if start == last { end } else { pts[start].end };
        start = pts[start].prev[n];
    }
}

// Break es.items[mark..] into lines of at most cw, emitting b's fragments.
recursive fn break_lines(es: Es&, b: i64, cw: f64, mark: i64) -> f64 {
    var moved_tabs = false;
    let end0 = es.items.len;
    if end0 == mark {
        bx_set_ln_n(es, b, 0);
        es.boxes[b].f0 = es.frags.len as i32;
        es.boxes[b].fn_ = 0;
        return 0.0;
    }
    if lay_has_ruby { ruby_hangs(es, mark, false); }
    if join_items(es, b, mark, false) { emergency_breaks(es, mark, cw); }
    let bidi = bidi_items(es, b, mark);
    bx_set_ln_n(es, b, 0);
    kern_items(es, mark);
    let end = es.items.len;
    let st = es.boxes[b].st;
    let bfl = layout_flags(es, st);
    let trim_start, trim_end, trim_edge = text_trim(es, b, st, false);
    let x0 = inline_origin(es, b);
    let y0 = bx_bt(es, b) + bx_pt(es, b);
    let rm = row_metrics_idx(es, st);
    var face: i64 = 0; var fs = 0.0; var lh = 0.0; var asc = 0.0; var desc = 0.0; var xh = 0.0; var strut_a = 0.0; var strut_d = 0.0;
    if rm >= 0 {
        face = style_row_cache[rm].mface; fs = style_row_cache[rm].fs; lh = style_row_cache[rm].lh; asc = style_row_cache[rm].asc; desc = style_row_cache[rm].desc; xh = style_row_cache[rm].xh; strut_a = style_row_cache[rm].sa; strut_d = style_row_cache[rm].sd;
    } else {
        face = style_face(es, st);
        fs = s_fs(es, st);
        lh = line_height(es, st);
        asc = face_asc(es, face, fs);
        desc = face_desc(es, face, fs);
        xh = es.faces[face].xh * fs / es.faces[face].upem;
        strut_a = asc + floor((lh - asc - desc) / 2.0);
        strut_d = lh - strut_a;
    }
    // Vertical lines grow in either direction, but the odd pixel of
    // leading stays on the same physical side of the glyphs.
    if es.axis_lr && !es.axis_sideways {
        strut_d = desc + floor((lh - asc - desc) / 2.0);
        strut_a = lh - strut_d;
    }
    // Inline runs separated by block children live in anonymous boxes.
    // The clipping parent supplies their non-inherited text-overflow.
    let parent = es.boxes[b].parent;
    let owner = if es.boxes[b].anon && parent >= 0 && es.boxes[parent].kind == BX_BLOCK { parent } else { b };
    let ost = es.boxes[owner].st;
    let node = es.boxes[owner].node;
    var dots: i64 = -1;
    var offset = 0.0;
    if !es.boxes[owner].anon && node >= 0 && ost >= 0 &&
       ((if owner == b { bfl } else { layout_flags(es, ost) }) & LF_OVF_VISIBLE) == 0 &&
       s_kw(es, ost, if es.axis_box >= 0 { X_OVERFLOW_Y } else { X_OVERFLOW_X }) != W_VISIBLE {
        dots = overflow_mark(es, ost);
        if dots >= 0 && es.focus == node && sel_writable(es, node) { dots = -1; }
        if dots >= 0 {
            offset = if es.axis_box >= 0 { nd_sy(es, node) } else { nd_sx(es, node) };
            if es.axis_lr && es.axis_sideways { offset = 0.0 - offset; }
        }
    }
    es.boxes[b].f0 = es.frags.len as i32;
    let om = es.opens.len;
    var y = 0.0;
    var p = mark;
    var first = true;
    var indent = 0.0;
    var hard_indent = 0.0;
    var soft_indent = 0.0;
    if p < end && (bfl & LF_FIXED_BLOCK_OK) == 0 {
        let start, hard, soft = line_indents(es, b, cw);
        indent = start; hard_indent = hard; soft_indent = soft;
    }
    var hyphen_lines = 0;
    let hyphen_limit = s_num(es, st, X_HYPHENATE_LIMIT_LINES, 1.0e9);
    var lined = false;   // has there been a line, and how far down does what's in it reach, from where the next starts
    var ruled = 0.0;
    var prior_under = -1.0e9;
    let fl_st = first_line_style(es, b);
    var fl_done = fl_st < 0;
    let fl_transform = fl_st >= 0 && s_kw(es, fl_st, X_TEXT_TRANSFORM) != s_kw(es, st, X_TEXT_TRANSFORM);
    let fl_measure = fl_st >= 0 && (fl_transform || style_face(es, fl_st) != face || s_fs(es, fl_st) != fs ||
        s_len(es, fl_st, X_LETTER_SPACING, 0.0) != s_len(es, st, X_LETTER_SPACING, 0.0));
    let st_vals = if st >= 0 { es.styles[st].values } else { -1 };
    let balance = s_kw(es, st, X_WRAP_STYLE) == W_BALANCE;
    var cuts = BalanceCuts {};
    var cut: i64 = 0;
    var paragraph = true;
    var visible_height = -1.0;
    var ruby_tail = 0.0;
    var line_opens: OpenI[32] = [OpenI { box: 0, x: 0.0, shift: 0.0 }; 32];
    var line_opens_n: i64 = 0;
    var line_opens_over = false;
    while p < end {
        let line_top = y;
        let line_st = if fl_done { -1 } else { fl_st };
        let measure = !fl_done && fl_measure;
        let spacing = if fl_done || measure { 0.0 } else { s_len(es, fl_st, X_WORD_SPACING, 0.0) - s_len(es, st, X_WORD_SPACING, 0.0) };
        if balance && paragraph {
            balance_paragraph(es, b, p, end, cw, y, lh, indent, soft_indent, spacing, cuts);
            cut = 0;
        }
        let limit = if cut < cuts.len { cuts.ends[cut] } else { end };
        let lf = es.frags.len;
        // -- find the end of this line
        let rtl = es.items[p].pl == 1;
        var align = if (bfl & LF_TA_START) != 0 { W_START } else { text_alignment(es, st) };
        // A text container aligns its annotation level to the base.
        // Inherited paragraph alignment positions the whole ruby.
        if lay_has_ruby && ruby_centres(es, b) && (align == W_START || ruby_rtc(es, b)) { align = W_CENTER; }
        align = physical_alignment(align, rtl);
        var l = 0.0;
        var r = cw;
        if es.floats.len > es.fl_mark { let fl0, fr0 = line_band(es, y, lh, cw); l = fl0; r = fr0; }
        // A tall box widens the band of the line it is on.
        var tall = lh;
        var before_l = l;
        var before_r = r;
        var x = indent;
        var bp: i64 = -1;
        var fallback_bp: i64 = -1;
        var before_bp: i64 = -1;    // the break before the content that bp follows
        var separator_tail = false;
        var i = p;
        var content = false;     // something visible on the line
        var leading_annotation = false;
        var forced = false;
        var wrapped = false;
        var has_abs = false;
        var has_open = false;
        var has_atom = false;
        var has_float = false;
        var late = false;
        var has_space = false;
        var has_ruby_space = false;
        while i < limit {
            var it = es.items[i];
            if it.k == IT_RUBY_CONT {
                if i > p { wrapped = true; break; }
                has_atom = true;
                content = true;
                x += it.w;
                i += 1;
                continue;
            }
            if it.k == 0 { has_float = true; i += 1; continue; }
            if it.k == IT_WORD && it.n == 1 && es.ltext[it.s] == 0x1680 { has_space = true; }
            if it.k == IT_SPACE {
                has_space = true;
                if es.boxes[it.box].ruby == 1 { has_ruby_space = true; }
                if !content || leading_annotation { es.items[i].w = 0.0; i += 1; continue; }
                it.w += spacing;
            }
            if measure && (it.k == IT_OPEN || it.k == IT_CLOSE) { it.w = first_line_edge(es, it, cw); }
            if measure && (it.k == IT_WORD || it.k == IT_SPACE) { it = first_line_item(es, it, st, fl_st, fl_transform, false); }
            if it.k == IT_FLOAT {
                has_float = true;
                let fw = es.boxes[it.box].w + bx_ml(es, it.box) + bx_mr(es, it.box);
                var fy = y;
                // A leading float starts at the untrimmed line edge.
                // Move both the box and its exclusion with the first line.
                var band_y = y;
                if trim_start && p == mark && !content {
                    let root = if line_st >= 0 { line_st } else { st };
                    let top = if line_st >= 0 { face_asc(es, style_face(es, root), s_fs(es, root)) } else { asc };
                    let before, _after = inl_extent(es, root);
                    band_y += trim_extent(es, root, trim_edge, true, top) - before;
                    fy = band_y;
                }
                // Spaces that would end this line don't take room from it.
                // One without room, and those after it, go below this line.
                if late || content && x + fw - trailing_space(es, p, i) > r - l + 0.01 { late = true; i += 1; continue; }
                float_place(es, b, it.box, fy, cw);
                es.items[i].k = 0;
                let nl, nr = line_band(es, band_y, tall, cw);
                l = nl;
                r = nr;
                i += 1;
                continue;
            }
            if it.k == IT_ABS {
                has_abs = true;
                // Only an inline placeholder participates in the indent.
                // A block starts at the containing block's inline edge,
                // even when a float pushes later text to the next line.
                var at = if rtl { x0 + cw } else { x0 };
                if es.styles[es.boxes[it.box].st].was_inline {
                    at = if rtl { x0 + r - x } else { x0 + l + x };
                }
                bx_set_sux(es, it.box, at);
                bx_set_suy(es, it.box, y0 + y);
                i += 1;
                if bp == i - 1 { bp = i; }
                continue;
            }
            if it.k == IT_BR { i += 1; forced = true; while i < end && es.items[i].k == IT_CLOSE { has_open = true; i += 1; } break; }
            if it.k == IT_WBR { i += 1; if it.wrap && content { bp = i; } continue; }
            if it.k == IT_OPEN || it.k == IT_CLOSE {
                has_open = true;
                x = inline_box_x(es, i, p, end, x);
            }
            if it.k == IT_OPEN && it.w == 0.0 && bp == i {
                var peek = i + 1;
                while peek < end && es.items[peek].k == IT_OPEN && es.items[peek].w == 0.0 { peek += 1; }
                // Empty inlines after a collapsible space stay on its
                // line. The closing edge advances the breakpoint too.
                if peek < end && (es.items[peek].k == IT_ABS ||
                    i > p && es.items[i - 1].k == IT_SPACE &&
                    es.items[peek].k == IT_CLOSE && es.items[peek].w == 0.0) { bp = i + 1; }
            }
            if it.k == IT_ATOM {
                has_atom = true;
                if follows_text(es, i, p) { x = up64(x); }
                before_l = l; before_r = r;
                var high = es.boxes[it.box].h + bx_mt(es, it.box) + bx_mb(es, it.box);
                if es.boxes[it.box].ruby == 1 {
                    var note = es.boxes[it.box].first;
                    while note >= 0 { if es.boxes[note].ruby == 3 { high += es.boxes[note].h; } note = es.boxes[note].next; }
                }
                if high > tall {
                    tall = high;
                    if es.floats.len > es.fl_mark { let nl, nr = line_band(es, y, tall, cw); l = nl; r = nr; }
                }
            }
            if it.k == IT_ATOM && it.wrap && it.stuck & 1 == 0 && content {
                // what opens right before it goes along
                bp = i;
                while bp > p && es.items[bp - 1].k == IT_OPEN { bp -= 1; }
            }
            if it.k == IT_ATOM && es.boxes[it.box].ruby == 1 && bp > p && x > r - l + 0.02 &&
                    ruby_continues_space(es, p, i, x - (r - l)) { bp = -1; }
            if it.k == IT_ATOM && it.rline < 0 && es.boxes[it.box].ruby == 1 && ruby_tabbed(es, es.boxes[it.box].first) {
                // A wrap or a float can change the origin after collection.
                // Measure here so the next item sees the corrected advance.
                let at = ruby_tab_origin(es, b) + (if rtl { cw - r } else { l }) + x;
                if ruby_move_tab_origin(es, it.box, at) {
                    let margins = bx_ml(es, it.box) + bx_mr(es, it.box);
                    it.w = fit_width(es, it.box, cw, cw - margins) + margins;
                    es.items[i].w = it.w;
                    moved_tabs = true;
                }
            }
            if it.tab > 0.0 {
                // Tab stops belong to the block, even on a line shortened by floats.
                let origin = if rtl { cw - r } else { l };
                let w = tab_advance(es, it.box, ruby_tab_origin(es, b) + origin + x, it.tab);
                es.items[i].w = w;
                it.w = w;
            }
            var over = x + it.w > r - l + 0.02;
            // Fit the untrimmed ruby before deciding where the line ends.
            if it.k == IT_ATOM && i + 1 < end && es.items[i + 1].k == IT_SPACE && es.items[i + 1].box == it.box {
                over = x + it.w + es.items[i + 1].w > r - l + 0.02;
            }
            if it.rline >= 0 { over = x + it.w - es.ruby_lines[it.rline].hang > r - l + 0.02; }
            if it.k == IT_SPACE { over = false; }
            // Preserved spaces hang together at the end of the line.
            // If a preceding collapsible space already overflowed, the
            // first ideographic space starts a new run on the next line.
            if it.k == IT_WORD && it.wrap && it.n == 1 {
                let c = es.ltext[it.s] as i64;
                if c == 32 {
                    if over && s_kw(es, es.boxes[it.box].st, X_WHITE_SPACE) == W_PRE_WRAP { over = false; }
                } else {
                    let separator = other_separator(c) && s_kw(es, es.boxes[it.box].st, X_WHITE_SPACE) != W_BREAK_SPACES;
                    if separator && (x <= r - l + 0.02 || separator_tail) { over = false; }
                    separator_tail = separator;
                }
            } else if it.k == IT_WORD || it.k == IT_ATOM { separator_tail = false; }
            if it.k == IT_CLOSE || it.k == IT_OPEN { over = false; }
            // overflow-wrap only divides a word if no regular break
            // could keep this line within the available width.
            if over && (bp > p || fallback_bp > p) {
                // A box that goes to the next line leaves this one as it was.
                if it.k == IT_ATOM { l = before_l; r = before_r; }
                i = if bp > p { bp } else { fallback_bp };
                wrapped = true; break;
            }
            // The first piece of a word may fit beside a float while
            // the hyphen needed to end the line there does not.
            if !over && !content && (l > 0.0 || r < cw) && it.k == IT_WORD && i + 1 < end && es.items[i + 1].hyphen {
                over = x + it.w + es.items[i + 1].m > r - l + 0.02;
            }
            if over && !content && (l > 0.0 || r < cw) && (it.k == IT_WORD && it.wrap || it.k == IT_ATOM) {
                // does not fit beside floats: move the line below them
                var ny = next_float_edge(es, y);
                if ny > y + 1.0 && shape_beside(es, y) { ny = y + 1.0; }
                if ny > y { y = ny; let nl, nr = line_band(es, y, tall, cw); l = nl; r = nr; continue; }
            }
            x += it.w;
            // A leading annotation with an empty base does not turn
            // collapsible leading space into a word boundary.
            if it.k == IT_WORD || it.k == IT_ATOM {
                leading_annotation = !content && it.k == IT_ATOM && es.boxes[it.box].ruby == 1 &&
                    es.boxes[es.boxes[it.box].first].h == 0.0 &&
                    ruby_skip_gap(es, es.boxes[es.boxes[it.box].first].first) < 0;
                content = true;
            }
            i += 1;
            if it.k == IT_SPACE && it.wrap { bp = i; before_bp = -1; }
            // Keep closing edges with the content before a soft break.
            if it.k == IT_CLOSE {
                // Without room for an edge, the word before it goes to the
                // next line. After a space, the edge sticks out instead.
                let back = if bp < i - 1 { bp } else { before_bp };
                if it.w > 0.0 && content && x > r - l + 0.02 && (i >= end || es.items[i].k != IT_CLOSE) &&
                    back > p { i = back; wrapped = true; break; }
                if bp == i - 1 { bp = i; }
                if fallback_bp == i - 1 { fallback_bp = i; }
            }
            if it.k == IT_ATOM && !leading_annotation && it.wrap && it.stuck & 2 == 0 { before_bp = bp; bp = i; }
            // Prefer a previous break if the extra hyphen would overflow.
            if it.k == IT_WORD && it.brk && it.wrap && (!it.hyphen ||
                    (hyphen_lines as f64) < hyphen_limit && (bp <= p || x + it.m <= r - l + 0.02)) {
                if it.fallback_break { fallback_bp = i; } else { before_bp = bp; bp = i; }
            }
        }
        if cut < cuts.len {
            if i == limit && i < end { wrapped = true; }
            if i < limit { cuts.len = 0; }
            cut += 1;
        }
        paragraph = forced;
        var e = i;
        let rewound = e <= p;
        if rewound { e = p + 1; }
        // Forced breaks and the end of a block use text-align-last.
        let last_line = forced || e == end;
        let last_align = if last_line { last_alignment(es, st) } else { W_AUTO };
        if last_align != W_AUTO { align = physical_alignment(last_align, rtl); }
        // Only commit first-line spacing after the final break is known.
        if measure {
            for j in p..e {
                let t = es.items[j];
                if t.k == IT_OPEN || t.k == IT_CLOSE { let width = first_line_edge(es, t, cw); es.items[j].w = width; }
                if t.k == IT_WORD || t.k == IT_SPACE && t.w != 0.0 {
                    let updated = first_line_item(es, t, st, fl_st, fl_transform, true);
                    es.items[j] = updated;
                }
            }
        } else if spacing != 0.0 && has_space {
            var seen = false;
            for j in p..e {
                let k = es.items[j].k;
                if k == IT_WORD || k == IT_ATOM { seen = true; }
                if seen && k == IT_SPACE { es.items[j].w += spacing; }
            }
        }
        if first && fl_done && e == end && !bidi && align == W_LEFT && !rtl && content && !forced &&
            x <= cw && fixed_run(es, b, p, e) { bx_set_line_fit(es, b, x + hedge(es, b) + 1.0); }
        var hyphenated = false;
        if wrapped {
            var j = e - 1;
            while j >= p && (es.items[j].k == IT_CLOSE || es.items[j].k == IT_ABS) { j -= 1; }
            if j >= p {
                let last = es.items[j];
                if last.hyphen {
                    hyphenated = true;
                    choose_hyphen(es, j);
                }
            }
        }
        hyphen_lines = if hyphenated { hyphen_lines + 1 } else { 0 };
        // Remove collapsible spaces and trailing Ogham marks. The latter
        // normally draw visible ink, so suppress the fragment as well.
        var trimmed = false;
        if has_space {
            var q = e - 1;
            while q >= p {
                let k = es.items[q].k;
                if k == IT_SPACE {
                    // A space outside the column belongs to a different
                    // formatting context and already supplied the break.
                    if trimmed && es.boxes[es.items[q].box].ruby == 1 { break; }
                    if es.items[q].w != 0.0 { es.items[q].w = 0.0; trimmed = true; }
                } else if k == IT_WORD && es.items[q].n == 1 && es.ltext[es.items[q].s] == 0x1680 &&
                        hanging_separator(es, b, es.items[q]) {
                    es.items[q].k = IT_SPACE;
                    es.items[q].w = 0.0;
                    trimmed = true;
                } else if k == IT_WORD {
                    let word = es.items[q];
                    if word.w != 0.0 || !only_bidi_controls(es, word.s, word.n) { break; }
                } else if k == IT_ATOM { break; }
                q -= 1;
            }
        }
        if has_ruby_space {
            for j in p+1..e {
                if es.items[j].k == IT_SPACE && es.boxes[es.items[j].box].ruby == 1 &&
                   es.items[j-1].k == IT_ATOM && es.items[j-1].box == es.items[j].box { ruby_commit_space(es, j); }
            }
        }
        var lw = x;
        if rewound || wrapped || forced || trimmed {
            lw = indent;
            for j in p..e {
                let k = es.items[j].k;
                if k == IT_OPEN || k == IT_CLOSE { lw = inline_box_x(es, j, p, e, lw); }
                if k != IT_ABS && k != 0 && k != IT_FLOAT && k != IT_BR { lw += es.items[j].w; }
            }
        }
        var blank = !content && !forced;
        // inline boxes with edges make a line even when empty
        if blank && has_open { for j in p..e { let k = es.items[j].k; if (k == IT_OPEN || k == IT_CLOSE) && es.items[j].w != 0.0 { blank = false; } } }
        // A preserved space at a soft wrap stays selectable outside the
        // aligned content. In an RTL paragraph it hangs on the left.
        var hanging = 0.0;
        var justify_end = e;
        if wrapped || rtl || align != W_LEFT {
            var j = e - 1;
            var unconditional = wrapped;
            while j >= p {
                let t = es.items[j];
                if hanging_separator(es, b, t) { unconditional = true; }
                else if t.k == IT_WORD && t.n == 1 &&
                        (es.ltext[t.s] == 32 || other_separator(es.ltext[t.s] as i64)) &&
                        s_kw(es,es.boxes[t.box].st,X_WHITE_SPACE) == W_PRE_WRAP {
                    // At a forced break only the overflow hangs, unless
                    // an unconditionally hanging separator follows.
                    if !unconditional && lw - hanging - t.w < r - l - 0.02 {
                        hanging += max(0.0,lw - hanging - (r - l));
                        break;
                    }
                } else if t.k == IT_SPACE || t.k == IT_CLOSE || t.k == IT_OPEN || t.k == IT_ABS || t.k == IT_BR {
                    j -= 1; continue;
                } else { break; }
                hanging += t.w;
                justify_end = j;
                j -= 1;
            }
            lw -= hanging;
        }
        // A known final text line can be shortened in logical order.
        // Reorder only the retained prefix, so an opposite-direction
        // run loses its logical end rather than its visual end.
        let next_line = e;
        var reserved = 0.0;
        if es.clamp.left == 1 && es.clamp.dots != NO_MARK && e < end &&
                !blank && !has_atom && !has_abs && !has_float && clamp_text_follows(es, e, end) {
            let mw = mark_width(es, es.clamp.dots, face, fs);
            var keep = lw - indent;
            if lw + mw > r - l + 0.02 {
                let fit, hyphen = clamp_break(es, b, p, e, r - l - indent, mw, (hyphen_lines as f64) < hyphen_limit);
                if hyphen >= 0 { choose_hyphen(es, hyphen); }
                keep = fit;
            }
            if keep < lw - indent - 0.02 || hanging > 0.0 {
                let stop, used = clamp_prefix(es, p, e, keep);
                clamp_discard(es, stop, e);
                e = stop;
                lw = indent + used;
                hanging = 0.0;
                justify_end = e;
            }
            reserved = mw;
        }
        var between = false;
        var around = false;
        if lay_has_ruby && es.boxes[b].ruby >= 2 && r - l > lw + reserved {
            let ra = ruby_alignment(es, b);
            around = if ra < 0 { es.boxes[b].ruby == 3 } else { str_eq_ascii(es, ra, "space-around") };
            between = around || (ra >= 0 && str_eq_ascii(es, ra, "space-between"));
        }
        if between || (align == W_JUSTIFY && (!last_line || last_align == W_JUSTIFY) && r - l > lw + reserved) {
            // Stretching spaces before a preserved tab would move its stop.
            var start = p;
            for j in p..e { if es.items[j].tab > 0.0 { start = min(j + 1, justify_end); } }
            let gaps = justify_gaps(es, start, justify_end, 0.0, between);
            if gaps > 0 {
                // Each word space represents two opportunities, one
                // on each side. Leave half a share at both outer edges.
                let extra = r - l - reserved - lw;
                let edge = if around { extra / ((gaps as f64) + 1.0) } else { 0.0 };
                justify_gaps(es, start, justify_end, (extra - edge) / (gaps as f64), between);
                lw = r - l - reserved - edge;
                if around { align = W_CENTER; }
            } else {
                align = if between { W_CENTER } else { justify_fallback(es, st, rtl) };
            }
        }
        if measure && has_open { swap_line_inlines(es, p, e); }
        // -- vertical extent
        var a = strut_a;
        var d = strut_d;
        if !fl_done && !blank {
            let up, down = inl_extent(es, fl_st);
            a = up;
            d = down;
        }
        if blank { a = 0.0; d = 0.0; }
        // in quirks mode a box only counts for the text it has itself
        let quirky = (es.quirks || es.doc_limited) && !list_display(s_kw(es, st, X_DISPLAY));
        if quirky { a = 0.0; d = 0.0; }
        if first && !blank && lb_mkind(es, es.boxes[b]) == MARK_IMAGE {
            let _pic, _tok, _w, h = marker_picture(es, st, lb_mst(es, es.boxes[b]));
            a = max(a, h);
        }
        var sp_a = 0.0;      // what the spaces so far have it be
        var sp_d = 0.0;
        var lone = true;     // nothing there but a break
        var tall = 0.0;
        var bottom_extent = 0.0;
        var shift = 0.0;
        var groups: InlineGroup[>..] = [];
        var active_group: i64 = -1;
        for j in om..es.opens.len {
            let ob = es.opens[j].box;
            shift += inl_shift(es, ob);
            if !blank && !quirky { inline_line_extent(es, ob, groups, active_group, shift, a, d); }
            es.opens[j].shift = shift;
        }
        if has_open || bidi {
            let cur_n = es.opens.len - om;
            if cur_n <= 32 {
                line_opens_over = false;
                line_opens_n = cur_n;
                for j in cur_n { line_opens[j] = es.opens[om + j]; }
            } else {
                line_opens_over = true;
                line_opens_n = 0;
            }
        }
        // Checkboxes and radios anchor to their border box. Only lines
        // sharing this baseline need to recenter fallback font metrics.
        // Look at the final line range after resolving wrap opportunities.
        var check_baseline = false;
        if has_atom && es.axis_box >= 0 && !es.axis_sideways {
            for j in p..e {
                if es.items[j].k == IT_ATOM && check_inline(es, es.items[j].box) { check_baseline = true; break; }
            }
        }
        var atom_cbox: i64 = -1;
        var atom_cup = 0.0;
        var atom_cfull = 0.0;
        var atom_edge = false;
        if quirky || has_open || has_atom || es.fallen || es.links.len > 0 || es.opens.len > om {
            for j in p..e {
                let it = es.items[j];
                if quirky && !blank {
                    var own = it.k == IT_WORD || it.k == IT_BR && lone || it.k == IT_ATOM && es.boxes[it.box].ctl == CT_MARK;
                    if it.k == IT_WORD || it.k == IT_ATOM { lone = false; }
                    if own || it.k == IT_SPACE && it.w > 0.0 {
                        var ba = strut_a;
                        var bd = strut_d;
                        if es.opens.len > om { let ua, ud = inl_extent(es, es.boxes[es.opens[es.opens.len - 1].box].st); ba = ua - shift; bd = ud + shift; }
                        if own { a = max(a, ba); d = max(d, bd); } else { sp_a = max(sp_a, ba); sp_d = max(sp_d, bd); }
                    }
                    // a space that nothing comes after hangs
                    if it.k == IT_WORD || it.k == IT_ATOM { a = max(a, sp_a); d = max(d, sp_d); }
                }
                if it.k == IT_WORD && (es.fallen || es.links.len > 0) {
                    // the other fonts its characters come from
                    let st = es.boxes[it.box].st;
                    let f = style_face(es, st);
                    if (es.fallen || f >= BUILTIN_FACES && es.faces[f].chain >= 0) && s_kw(es, st, X_LINE_HEIGHT) == W_NORMAL {
                        let size = s_fs(es, st);
                        var was = f;
                        var u = it.s;
                        while u < it.s + it.n {
                            let x, _g, took, _c = next_glyph(es, f, u, it.s + it.n, false);
                            u += took;
                            if x == was { continue; }
                            was = x;
                            let ua = face_asc(es, x, size);
                            let ud = face_desc(es, x, size);
                            let gap = face_gap(es, x, size);
                            var up = ua + floor(gap / 2.0);
                            if check_baseline {
                                if text_orientation(es, st) >= 0 {
                                    up = (ua + ud + gap) / 2.0 + central_offset(es, asc, desc);
                                } else if under_first(es) { up = ua + ud + gap - up + asc - desc; }
                            }
                            a = max(a, up - shift);
                            d = max(d, ua + ud + gap - up + shift);
                        }
                    }
                }
                if it.k == IT_OPEN {
                    let prior = shift;
                    shift += inl_shift(es, it.box);
                    let ob = it.box;
                    if !blank && (!quirky || (forced && es.items[e - 1].k == IT_BR && es.boxes[es.items[e - 1].box].kind == BX_TEXT) || bx_bl(es, ob) != 0.0 || bx_pl(es, ob) != 0.0 || bx_br(es, ob) != 0.0 || bx_pr(es, ob) != 0.0) {
                        inline_line_extent(es, ob, groups, active_group, shift, a, d);
                    }
                    es.opens.push(OpenI { box: ob, x: prior, shift: shift });
                }
                else if it.k == IT_CLOSE {
                    if active_group >= 0 && groups[active_group].box == it.box {
                        finish_inline_group(groups, active_group, a, d, tall, bottom_extent);
                    }
                    if es.opens.len > om { es.opens.resize(es.opens.len - 1); }
                    shift = 0.0;
                    if es.opens.len > om { shift = es.opens[es.opens.len - 1].shift; }
                }
                else if it.k == IT_RUBY_CONT {
                    let line = es.ruby_lines[it.rline];
                    a = max(a, line.a - shift);
                    d = max(d, line.d + shift);
                }
                else if it.k == IT_ATOM {
                    let up, dn, full, edge = atom_extent(es, it.box, xh, asc, desc);
                    atom_cbox = it.box; atom_cup = up; atom_cfull = full; atom_edge = edge;
                    if edge {
                        if s_kw(es, es.boxes[it.box].st, X_VERTICAL_ALIGN) == W_BOTTOM {
                            bottom_extent = max(bottom_extent, full);
                        } else { tall = max(tall, full); }
                    }
                    else {
                        // Only the base contributes to the line strut.
                        // ruby_room measures the stacked annotation once.
                        var rise = up;
                        if es.boxes[it.box].ruby == 1 {
                            let ex = es.boxes[es.boxes[it.box].first].ext;
                            if ex >= 0 { rise -= es.b_ext[ex].ruby_rise as f64; }
                        }
                        a = max(a, rise - shift);
                        d = max(d, dn + shift);
                    }
                }
            }
            while active_group >= 0 { finish_inline_group(groups, active_group, a, d, tall, bottom_extent); }
            // undo the open-box bookkeeping; positioning repeats it
            if has_open {
                if !line_opens_over {
                    es.opens.resize(om);
                    for j in line_opens_n { es.opens.push(line_opens[j]); }
                } else {
                    restore_opens(es, om, mark, p);
                }
            }
        }
        if p == e {
            // The marker is a child of the root inline. A displaced
            // inline cannot enlarge it, even in quirks mode.
            a = strut_a;
            d = strut_d;
        } else if !fl_done && !blank && quirky {
            // The first-line font contributes to the line box, while
            // the generated block ellipsis keeps the block's own font.
            let fa, fd = inl_extent(es, fl_st);
            a = max(a, fa);
            d = max(d, fd);
        }
        // Those at the top of the line grow it downwards, those at its bottom
        // upwards. In vertical-lr its top is where the rows end.
        if under_first(es) {
            if tall > a + d { a = tall - d; }
            if bottom_extent > a + d { d = bottom_extent - a; }
        } else {
            if tall > a + d { d = tall - a; }
            if bottom_extent > a + d { a = bottom_extent - d; }
        }
        // what is written above and under it takes room between it and the lines around
        if lay_has_ruby || es.has_emphasis {
            let room = if lined { 0.0 } else { es.ruby_clearance };
            let over, under0, top_b, bot_b = ruby_room(es, b, p, e, a, d, xh, asc, desc, room, line_st, measure);
            var under = under0;
            var da = 0.0;
            if over < 1.0e8 {
                let bound = if lined { ruled } else { 0.0 };
                if over < bound { da = max(da, floor(bound - over + 0.5)); }
            }
            // Only a preceding annotation below the base can push
            // this base down. Ordinary lines may have negative leading.
            if lined && top_b < prior_under {
                da = max(da, floor(prior_under - top_b + 0.5));
            }
            if es.boxes[b].ruby == 2 && (da > 0.0 || under0 >= 0.0) {
                let ex = bx_ext_at(es, b);
                if da > 0.0 { es.b_ext[ex].ruby_rise = da as f32; }
                if under0 >= 0.0 { es.b_ext[ex].ruby_under = true; }
            }
            if da > 0.0 {
                a += da;
                if under >= 0.0 { under += da; }
            }
            if under >= 0.0 && e == end {
                // Under-ruby on the last line may overflow into the block's bottom padding.
                let pad_allow = bx_pb(es, b);
                d = max(d, floor(under - a - pad_allow + 0.5));
            }
            let base_bot = if bot_b > -1.0e8 { bot_b + da } else { a + fs * (1.0 - es.faces[face].em) };
            prior_under = if under >= 0.0 { under - a - d } else { -1.0e9 };
            ruled = max(under, base_bot) - a - d;
        }
        // Trimming changes the block edges, not the alignment of the
        // children inside the line. A taller child may overflow the
        // trimmed block while keeping its distance from the baseline.
        let line_a = a;
        let line_d = d;
        if !blank && es.has_text_trim {
            let root = if line_st >= 0 { line_st } else { st };
            if trim_start && p == mark {
                let top = if line_st >= 0 { face_asc(es, style_face(es, root), s_fs(es, root)) } else { asc };
                a = trim_extent(es, root, trim_edge, true, top);
            }
            // Only the last visible line can use the reduced descent.
            // If fitting requires the trim, commit to this clamp point.
            let over = es.clamp.bottom >= 0.0 && es.bfc_y + y + a + d > es.clamp.bottom + 0.01;
            var at_end = trim_end && !clamp_text_follows(es, next_line, end);
            var edge = trim_edge;
            if !at_end && (es.clamp.left == 1 || over) {
                let _first, final, clipped_edge = text_trim(es, b, st, true);
                at_end = final;
                edge = clipped_edge;
            }
            if at_end {
                let bottom = if line_st >= 0 { face_desc(es, style_face(es, root), s_fs(es, root)) } else { desc };
                d = trim_extent(es, root, edge, false, bottom);
                if over && es.clamp.left != 0 && es.bfc_y + y + a + d <= es.clamp.bottom + 0.01 { es.clamp.left = 1; }
            }
        }
        // Test each candidate as a final line. Under-ruby needs room at
        // the block edge, but can share leading with a following line.
        let extra = if prior_under > 0.0 { max(0.0, floor(prior_under - bx_pb(es, b) + 0.5)) } else { 0.0 };
        // Measure the line before committing its fragments. A large
        // inline box can push this line past the last usable block edge.
        if !blank && (es.clamp.left == 0 || es.clamp.bottom >= 0.0 &&
                es.bfc_y + y + a + d + extra > es.clamp.bottom + 0.01) {
            es.clamp.left = 0;
            es.clamp.over = true;
            // Keep legacy overflow lines for scrollHeight and text ranges.
            // Only the fragments up to this point go on the display list.
            let legacy = es.clamp.root == b && str_eq_ascii(es, s_kw(es, st, X_CONTINUE), "-webkit-legacy");
            if legacy && visible_height < 0.0 {
                visible_height = y;
                let line_ext = bx_ext_at(es, b);
                es.b_ext[line_ext].visible_frags = (lf - es.boxes[b].f0) as i32;
            }
            if !legacy {
                // Discard any clearance introduced by this rejected line.
                y = line_top + ruby_tail;
                if measure && has_open { swap_line_inlines(es, p, e); }
                clamp_discard(es, p, end);
                break;
            }
        }
        if lay_has_ruby && e == end && ruled < 0.0 && !blank && es.boxes[b].ruby == 0 && es.boxes[b].ifc && s_auto(es, st, X_HEIGHT) {
            let ext = bx_ext_at(es, b);
            es.b_ext[ext].ruby_leading = -ruled as f32;
        }
        ruby_tail = extra;
        lined = !blank;
        // -- position
        var lx = l;
        // An empty line does not spend the indent on line alignment.
        // Its hypothetical inline position is offset after alignment.
        let empty_indent = if blank && has_abs && !has_open { indent } else { 0.0 };
        // For a centered or right-aligned run, reserve its layout width before
        // positioning atomic inlines from the left (including markers).
        let room = r - l - (if rtl || align == W_RIGHT || align == W_CENTER { up64(lw + reserved) - reserved } else { lw }) + empty_indent;
        if room > 0.0 { if align == W_CENTER { lx = l + room / 2.0; } else if align == W_RIGHT || align == W_JUSTIFY && rtl { lx = l + room; } }
        else if rtl { lx = l + room; }
        let base = y + a;
        es.line_blank = blank;
        let ln = LineAt { x0: x0, y0: y0, y: base - line_a, base: base, a: line_a, d: line_d, xh: xh, asc: asc, desc: desc };
        let allow_merge = spacing == 0.0 && !es.feats_used && align != W_JUSTIFY && !between && !es.boxes[b].vertical_stack && !es.axis_lr;
        var cx = lx + indent;
        if bidi {
            if rtl { cx = lx - empty_indent - hanging; }
            es.opens.resize(om);
            bidi_line(es, p, e, cx, ln, groups[..]);
            cx = lx + lw;
            if !line_opens_over {
                es.opens.resize(om);
                for j in line_opens_n { es.opens.push(line_opens[j]); }
                advance_opens(es, om, p, e);
            } else {
                restore_opens(es, om, mark, e);
            }
        } else if !has_open && !has_atom && !forced && !has_abs && !has_float && es.opens.len == om {
            for j in p..e {
                let it = es.items[j];
                if it.w > 0.0 || it.k == IT_WORD || (it.k == IT_SPACE && es.boxes[b].ruby == 2 && j + 1 == end) {
                    var ts: i64 = es.boxes[it.box].st;
                    let tf_ = st_full(es, ts);
                    if tf_ >= 0 { ts = tf_; }
                    var ta = asc;
                    var td = desc;
                    if ts != st && (es.feats_lang || es.styles[ts].feat_owner != es.styles[st].feat_owner || st_vals < 0 || es.styles[ts].values != st_vals) {
                        let trm = row_metrics_idx(es, ts);
                        if trm >= 0 { ta = style_row_cache[trm].asc; td = style_row_cache[trm].desc; }
                        else {
                            let tf = style_face(es, ts);
                            let tfs = s_fs(es, ts);
                            ta = face_asc(es, tf, tfs);
                            td = face_desc(es, tf, tfs);
                        }
                    }
                    push_text_frag(es, lf, it, x0 + cx, y0 + base - ta, ta + td, y0 + base, allow_merge && it.w != 0.0);
                }
                cx += it.w;
            }
        } else {
            shift = 0.0;
            var group_cursor: i64 = 0;
            for j in om..es.opens.len {
                shift = inl_position(es, es.opens[j].box, shift, line_a, line_d, groups[..], group_cursor);
                es.opens[j].shift = shift;
                es.opens[j].x = lx;
                es.opens[j].cont = true;
            }
            // Adjacent inline boxes take whole layout units. Keep the
            // fractional glyph origin across transparent boundaries so
            // splitting the same text into spans does not move its ink.
            var rounding = 0.0;
            for j in p..e {
                let it = es.items[j];
                if it.k == IT_OPEN || it.k == IT_CLOSE {
                    let logical = inline_box_x(es, j, p, e, cx + rounding);
                    cx = inline_edge_x(es, it.box, cx, it.w);
                    rounding = logical - cx;
                }
                if it.k == IT_OPEN {
                    let s2 = inl_position(es, it.box, shift, line_a, line_d, groups[..], group_cursor);
                    es.opens.push(OpenI { box: it.box, x: cx + rounding + bx_ml(es, it.box), shift: s2 });
                    shift = s2;
                    cx += it.w;
                }
                else if it.k == IT_CLOSE {
                    cx += it.w;
                    if es.opens.len > om {
                        let o = es.opens[es.opens.len - 1];
                        es.opens.resize(es.opens.len - 1);
                        inline_frag(es, o.box, x0 + o.x, x0 + cx + rounding - bx_mr(es, it.box), y0 + base + o.shift, o.cont, false);
                        shift = 0.0;
                        if es.opens.len > om { shift = es.opens[es.opens.len - 1].shift; }
                    }
                }
                else if it.k == IT_WORD || it.k == IT_SPACE {
                    if it.w > 0.0 || it.k == IT_WORD || (it.k == IT_SPACE && es.boxes[b].ruby == 2 && j + 1 == end) {
                        var ts: i64 = es.boxes[it.box].st;
                        let tf_ = st_full(es, ts);
                        if tf_ >= 0 { ts = tf_; }
                        var ta = asc;
                        var td = desc;
                        if ts != st && (es.feats_lang || es.styles[ts].feat_owner != es.styles[st].feat_owner || st_vals < 0 || es.styles[ts].values != st_vals) {
                            let trm = row_metrics_idx(es, ts);
                            if trm >= 0 { ta = style_row_cache[trm].asc; td = style_row_cache[trm].desc; }
                            else {
                                let tf = style_face(es, ts);
                                let tfs = s_fs(es, ts);
                                ta = face_asc(es, tf, tfs);
                                td = face_desc(es, tf, tfs);
                            }
                        }
                        push_text_frag(es, lf, it, x0 + cx, y0 + base + shift - ta, ta + td, y0 + base + shift, allow_merge && it.w != 0.0);
                    }
                    cx += it.w;
                }
                else if it.k == IT_ATOM {
                    if follows_text(es, j, p) {
                        cx = up64(cx + rounding);
                        rounding = 0.0;
                    }
                    var up = atom_cup;
                    var full = atom_cfull; var edge = atom_edge;
                    if it.box != atom_cbox { let u2, _d2, f2, e2 = atom_extent(es, it.box, xh, asc, desc); up = u2; full = f2; edge = e2; }
                    var ty = y + a + shift - up;
                    if edge { ty = base - line_a; if (s_kw(es, es.boxes[it.box].st, X_VERTICAL_ALIGN) == W_BOTTOM) != under_first(es) { ty = base + line_d - full; } }
                    es.boxes[it.box].cut = false;
                    es.boxes[it.box].x = up64(x0 + cx + bx_ml(es, it.box));
                    es.boxes[it.box].y = y0 + ty + bx_mt(es, it.box);
                    if it.rline >= 0 { ruby_place_line(es, it, x0 + cx, y0 + base + shift); }
                    cx += it.w;
                }
                else if it.k == IT_RUBY_CONT {
                    ruby_place_line(es, it, x0 + cx, y0 + base + shift);
                    cx += it.w;
                }
                else {
                    place_leaf(es, it, cx, shift, ln);
                }
            }
            for j in om..es.opens.len { let o = es.opens[j]; inline_frag(es, o.box, x0 + o.x, x0 + cx + rounding, y0 + base + o.shift, o.cont, true); }
        }
        // Preserve the fragment width for ranges, inline backgrounds
        // and selection. Only the part beyond the aligned line hangs.
        if wrapped && hanging > 0.0 && es.axis_box < 0 {
            let start_edge = x0 + lx;
            let end_edge = start_edge + lw;
            for k in lf..es.frags.len {
                let f = es.frags[k];
                let excess = if rtl { start_edge - f.x } else { f.x + f.w - end_edge };
                if excess > 0.0 {
                    // Later spaces can lie entirely outside the line.
                    // Their leading edge must not extend scrollWidth either.
                    let trim = min(excess, hanging);
                    es.frags[k].hang = (if rtl { -trim } else { trim }) as f32;
                }
            }
        }
        if visible_height >= 0.0 {
            for j in p..e {
                let item = es.items[j];
                if item.k == IT_ATOM || item.k == 0 { es.boxes[item.box].cut = true; }
            }
            es.line_blank = false;
            y += a + d;
            if late { place_late_floats(es, b, p, e, y, cw); }
            p = e;
            continue;
        }
        var line_baseline = -1.0;
        if !blank {
            if !fl_done {
                let fl_face = style_face(es, fl_st);
                let fl_fs = s_fs(es, fl_st);
                let fl_a = face_asc(es, fl_face, fl_fs);
                let fl_d = face_desc(es, fl_face, fl_fs);
                for fi in lf..es.frags.len {
                    if es.frags[fi].k == 2 && measure {
                        let inline_box = es.boxes[es.frags[fi].box];
                        if inline_box.kind == BX_INLINE && inline_box.ext >= 0 && es.b_ext[inline_box.ext].fl_st >= 0 {
                            es.frags[fi].st = inline_box.st;
                        }
                    }
                    if es.frags[fi].k != 1 { continue; }
                    es.frags[fi].st = fl_st as i32;
                    let own = es.boxes[es.frags[fi].box].st;
                    if measure && (own == st || style_face(es, own) == face && s_fs(es, own) == fs) {
                        es.frags[fi].y = es.frags[fi].base - fl_a;
                        es.frags[fi].h = fl_a + fl_d;
                    }
                }
                // Draw the root inline behind descendant decorations, across
                // the text and any inside marker, excluding outside markers.
                if (s_color(es, fl_st, X_BACKGROUND_COLOR) & 255) != 0 {
                    let start = up64(x0 + lx + indent);
                    let stop = up64(x0 + lx + lw);
                    es.frags.push(Frag { k: 2, box: b as i32, st: fl_st as i32, x: start,
                        y: y0 + base - fl_a, w: max(0.0, stop - start), h: fl_a + fl_d, base: y0 + base });
                }
                fl_done = true;
            }
            let central = es.axis_box >= 0 && !es.axis_sideways && text_orientation(es, st) >= 0;
            // A ruby column aligns to the center of the text beside it,
            // even if font fallback adds unequal leading on its two sides.
            line_baseline =
                // A tall edge- or middle-aligned atom grows the line
                // asymmetrically. Keep the baseline on the font's axis.
                if central { y0 + y + a - middle_drop(es, asc, desc) } else if under_first(es) { y0 + y + (if has_atom || has_open { a - (asc - desc) } else { d }) } else { y0 + base };
            if es.boxes[b].ruby == 2 { ruby_record_line(es, b, p, e, lf, line_baseline, a, d, lw, hanging, wrapped); }
            // Only a vertical-rl item at the axis boundary exports an
            // alphabetic baseline to its horizontal grid. Column trimming
            // and ruby positioning still consume the line's own baseline.
            let grid_rl = central && b == es.axis_box && !es.axis_lr && es.boxes[b].out == 0 &&
                parent >= 0 && es.boxes[parent].kind == BX_GRID;
            let exported = if grid_rl { y0 + base } else { line_baseline };
            if bx_b0(es, b) < 0.0 { bx_set_b0(es, b, exported); }
            bx_set_b1(es, b, exported);
        }
        if measure && has_open { swap_line_inlines(es, p, e); }
        let line_top = y;
        y += a + d;
        if late { place_late_floats(es, b, p, e, y, cw); }
        // A clearing line break moves the next line past the relevant
        // float margin, without changing this line's text baseline.
        if forced && es.floats.len > es.fl_mark && es.items[next_line - 1].k == IT_BR {
            let br = es.items[next_line - 1].box;
            if es.boxes[br].kind == BX_BR {
                let side = float_side(es, br, X_CLEAR);
                if side != W_NONE { y = max(y, floats_bottom(es, side)); }
            }
        }
        // A block placeholder follows this line if content precedes
        // it in visual order from the paragraph's inline-start edge.
        if has_abs {
            var begun = false;
            let count = if bidi { es.bd_v.len } else { e - p };
            for i_abs in count {
                let j = if bidi { es.bd_v[if rtl { count - 1 - i_abs } else { i_abs }] } else { p + i_abs };
                let it = es.items[j];
                if it.k == IT_WORD || it.k == IT_ATOM { begun = true; }
                if it.k != IT_ABS || !begun || es.styles[es.boxes[it.box].st].was_inline { continue; }
                bx_set_suy(es, it.box, y0 + y);
                if rtl { bx_set_sux(es, it.box, x0 + r); } else { bx_set_sux(es, it.box, x0 + l); }
            }
        }
        // A custom overflow string uses the bidi scratch space. Finish
        // positioning placeholders in the original visual order first.
        if dots >= 0 && lw > r - l + 0.02 {
            let ext = bx_ext_at(es, owner);
            es.b_ext[ext].overflow_line = true;
            if lw > r - l + (if rtl { 0.0 - offset } else { offset }) + 0.02 {
                let edge = if rtl { x0 + l } else { x0 + r };
                let f1 = es.frags.len;
                // Text moves with the scrollable content. A marker on the
                // scroller itself is already in viewport coordinates.
                cut_line(es, b, lf, f1, edge + offset, dots, p, e, rtl, y0 + base, line_st, if owner == b { offset } else { 0.0 });
            }
        }
        es.line_blank = false;
        if es.col_deep > 0 {
            let a0 = es.col_atoms.len;
            for j in p..e { if es.items[j].k == IT_ATOM { let at = es.items[j].box; es.col_atoms.push(at); } }
            if bx_ln_n(es, b) == 0 { bx_set_ln(es, b, es.col_lines.len); }
            bx_set_ln_n(es, b, bx_ln_n(es, b) + (1));
            es.col_lines.push(ColLine { baseline: line_baseline, y0: y0 + line_top, y1: y0 + line_top + a + d, f0: lf, f1: es.frags.len, a0: a0, a1: es.col_atoms.len });
        }
        if !blank && (es.clamp.left > 0 || es.clamp.bottom >= 0.0) {
            if es.clamp.left > 0 { es.clamp.left -= 1; }
            if es.clamp.left == 0 || es.clamp.bottom >= 0.0 {
                es.clamp.box = b; es.clamp.f0 = lf; es.clamp.f1 = es.frags.len;
                // Remember the last legal break while the shaped items
                // still exist. Only trim the text if more content follows.
                let width = mark_width(es, es.clamp.dots, face, fs);
                let start = lx + indent;
                var pen = cx;
                if width > 0.0 && cx - start + width > r - l - indent + 0.02 && !rtl {
                    let fit, _hyphen = clamp_break(es, b, p, e, r - l - indent, width, false);
                    pen = start + fit;
                }
                es.clamp.x = x0 + pen;
                es.clamp.rtl = rtl;
                es.clamp.room = max(0.0, r - l - indent);
                es.clamp.overflow = dots;
                let offset = if align == W_RIGHT || align == W_JUSTIFY && rtl { width }
                             else if align == W_CENTER { width / 2.0 } else { 0.0 };
                es.clamp.shift = if rtl { width - offset } else { -offset };
                let edge = if rtl { start - width } else { pen };
                es.frags.push(Frag { k: 1, box: b as i32, x: x0 + edge + es.clamp.shift, y: y0 + base - asc,
                    base: y0 + base, w: 0.0, h: asc + desc });
            }
        }
        first = false;
        if !blank { indent = if forced { hard_indent } else { soft_indent }; }
        if measure && has_open && es.opens.len > om {
            var s = 0.0;
            for j in om..es.opens.len {
                s += inl_shift(es, es.opens[j].box);
                es.opens[j].shift = s;
            }
        }
        if e != next_line { advance_opens(es, om, e, next_line); }
        p = next_line;
    }
    es.opens.resize(om);
    es.boxes[b].fn_ = (es.frags.len - es.boxes[b].f0) as i32;
    // Finish the parent fragment range before emitting child fragments.
    if moved_tabs {
        for j in mark..end {
            let item = es.items[j];
            if item.k == IT_ATOM && item.rline < 0 && es.boxes[item.box].ruby == 1 &&
                    ruby_tabbed(es, es.boxes[item.box].first) && bx_lw(es, item.box) < 0.0 {
                let w = item.w - bx_ml(es, item.box) - bx_mr(es, item.box);
                lay(es, item.box, w, -1.0, -1.0);
            }
        }
    }
    return if visible_height >= 0.0 { visible_height } else { y };
}
// Put a line's item at cx.
fn place_leaf(es: Es&, it: LItem, cx: f64, shift: f64, ln: const LineAt&) {
    if abs_placeholder(es, it) {
        let at = bx_ext_at(es, it.box);
        es.b_ext[at].sux = ln.x0 + cx;
        es.b_ext[at].inline_anchor = (it.lv & 1) as i32;
        return;
    }
    let x0 = ln.x0;
    let y0 = ln.y0;
    if it.k == IT_WORD || it.k == IT_SPACE {
        if it.w <= 0.0 && it.k == IT_SPACE { return; }
        var ts: i64 = es.boxes[it.box].st;
        let tf_ = st_full(es, ts);
        if tf_ >= 0 { ts = tf_; }
        let rm = row_metrics_idx(es, ts);
        var ta = 0.0;
        var td = 0.0;
        if rm >= 0 { ta = style_row_cache[rm].asc; td = style_row_cache[rm].desc; }
        else {
            let tf = style_face(es, ts);
            let tfs = s_fs(es, ts);
            ta = face_asc(es, tf, tfs);
            td = face_desc(es, tf, tfs);
        }
        es.frags.push(Frag { k: 1, box: it.box as i32, x: x0 + cx, y: y0 + ln.base + shift - ta, w: it.w, h: ta + td, base: y0 + ln.base + shift, s: it.s as i32, n: it.n as i32, d0: it.d0 as i32, dn: it.dn as i32, rev: it.rev, trim_start: it.trim_start });
    }
    else if it.k == IT_ATOM {
        let up, _dn, full, edge = atom_extent(es, it.box, ln.xh, ln.asc, ln.desc);
        var ty = ln.y + ln.a + shift - up;
        if edge { ty = ln.y; if (s_kw(es, es.boxes[it.box].st, X_VERTICAL_ALIGN) == W_BOTTOM) != under_first(es) { ty = ln.y + ln.a + ln.d - full; } }
        es.boxes[it.box].cut = false;
        es.boxes[it.box].x = up64(x0 + cx + bx_ml(es, it.box));
        es.boxes[it.box].y = y0 + ty + bx_mt(es, it.box);
    }
    else if it.k == IT_BR && (es.boxes[it.box].kind == BX_BR || es.boxes[it.box].kind == BX_TEXT) {
        es.frags.push(Frag { k: 3, box: it.box as i32, x: x0 + cx, y: y0 + ln.base - ln.asc, w: 0.0, h: ln.asc + ln.desc, base: y0 + ln.base, d0: it.d0 as i32, dn: it.dn as i32 });
    }
}
// The string that text-overflow puts where a line is cut: 0 an ellipsis, -1 nothing.
fn overflow_mark(es: Es&, st: i64) -> i64 {
    // A keyword inherited from another box has already been resolved
    // by the cascade. Keep tokenization for strings and two-value forms.
    let v = sv(es, st, X_TEXT_OVERFLOW);
    if v.k == CV_KW && v.s == W_ELLIPSIS { return 0; }
    let s, _w = kept_of(es, st, "text-overflow", "-o-text-overflow", "text-overflow", false);
    if s < 0 { return -1; }
    let mark = es.vt.len;
    css_tokens(es, es.strs[s].start, es.strs[s].start + es.strs[s].len);
    var out_: i64 = -1;
    if es.vt.len > mark {
        let t = es.vt[es.vt.len - 1];
        if t.t == VT_STR { out_ = if t.s <= 0 || es.strs[t.s].len == 0 { NO_MARK } else { t.s }; }
        else if t.t == VT_IDENT && t.s == W_ELLIPSIS { out_ = 0; }
    }
    es.vt.resize(mark);
    return out_;
}
const NO_MARK: i64 = 1000000000000;
// A segment break between wide East Asian characters disappears.
// Korean syllables and halfwidth forms keep their word separator.
fn mark_wide(u: i64) -> bool {
    return is_cjk(u) && !(u >= 0xAC00 && u <= 0xD7FF) && !(u >= 0xFF61 && u <= 0xFFDC);
}
// Puts it at the end of es.ltext.
fn mark_push(es: Es&, dots: i64) {
    if dots == NO_MARK { return; }
    if dots <= 0 { es.ltext.push(0x2026 as u16); return; }
    let s = es.strs[dots];
    // Collapse each run of segment breaks even in preformatted text.
    let start = es.ltext.len;
    var breaking = false;
    for k in s.len {
        let u = es.units[s.start + k];
        let br = u >= 10 && u <= 13 || u == 0x85 || u == 0x2028 || u == 0x2029;
        if br { breaking = true; continue; }
        if breaking {
            if es.ltext.len == start || !mark_wide(es.ltext[es.ltext.len - 1]) || !mark_wide(u) { es.ltext.push(32 as u16); }
            breaking = false;
        }
        es.ltext.push(u);
    }
    if breaking { es.ltext.push(32 as u16); }
}
// The marker is an isolate in the paragraph's direction. Reorder its
// generated text independently, leaving the original line intact.
fn mark_visual(es: Es&, dots: i64, rtl: bool) {
    let at = es.ltext.len;
    mark_push(es, dots);
    if dots > 0 && dots != NO_MARK { let _r = bidi_text(es, at, es.ltext.len - at, rtl, false); }
}
fn mark_width(es: Es&, dots: i64, face: i64, fs: f64) -> f64 {
    let at = es.ltext.len;
    mark_push(es, dots);
    let n = es.ltext.len - at;
    let w = text_width(es, face, fs, 0.0, at, n);
    es.ltext.resize(at);
    return w;
}
// Truncate from the visual end without separating a base from its
// combining marks, a surrogate pair, or an emoji sequence. A left cut
// walks the same boundaries in reverse. The first cluster stays visible.
fn overflow_fit(es: Es&, face: i64, fs: f64, gap: f64, lo: i64, len: i64, room: f64, left: bool, first: bool) -> i64, f64 {
    let saved = es.bd_p.len;
    if left {
        var i: i64 = 0;
        while i < len {
            let size = char_span(es.ltext[lo..lo + len], i);
            es.bd_p.push(size);
            i += size;
        }
    }
    var n: i64 = 0;
    var w = 0.0;
    while n < len {
        let size = if left { es.bd_p[es.bd_p.len - 1] } else { char_span(es.ltext[lo..lo + len], n) };
        let start = if left { lo + len - n - size } else { lo + n };
        let advance = text_width(es, face, fs, gap, start, size);
        if w + advance > room + 0.02 && !(first && n == 0) { break; }
        w += advance;
        n += size;
        if left { es.bd_p.resize(es.bd_p.len - 1); }
    }
    if left { es.bd_p.resize(saved); }
    return n, w;
}
// Keep the full fragment for scroll bounds, ranges and caret positions.
// Only paint and PDF output need the shortened run.
fn set_text_cut(es: Es&, i: i64, n: i64, w: f64, left: bool) {
    let run = es.frags[i];
    // A logical suffix can extend its selection onto the marker. In a
    // counter-directional run the hidden prefix precedes the visible text.
    let pos = if left != run.rev { -1 } else { run.d0 + n };
    es.frags[i].cut = es.overflow_cuts.len as i32;
    es.overflow_cuts.push(TextCut { n: n as i32, left: left, w: w, node: es.boxes[run.box].node as i32, pos: pos as i32 });
}
fn visible_fragment(es: const Es&, i: i64) -> Frag {
    var f = es.frags[i];
    if f.cut < 0 { return f; }
    let cut = es.overflow_cuts[f.cut];
    let skip = f.n - cut.n;
    if cut.left { f.s += skip; }
    if cut.left != f.rev { f.d0 += skip; }
    f.n = cut.n;
    f.dn = min(f.dn, cut.n);
    let q = es.boxes[f.box];
    if q.vertical_stack {
        if cut.left != (s_kw(es, q.st, X_WRITING_MODE) == W_SIDEWAYS_LR) { f.y += f.h - cut.w; }
        f.h = cut.w;
    } else {
        if cut.left { f.x += f.w - cut.w; }
        f.w = cut.w;
    }
    return f;
}
// Place the marker on the line baseline, independent of shifted child runs.
fn cut_line(es: Es&, b: i64, f0: i64, f1: i64, edge: f64, dots: i64, p0: i64, p1: i64, left: bool, base: f64, line_st: i64, fixed_offset: f64) {
    let bst = es.boxes[b].st;
    let bface = style_face(es, bst);
    let bfs = s_fs(es, bst);
    let ew = mark_width(es, dots, bface, bfs);
    let way = if left { -1.0 } else { 1.0 };
    let lim = way * edge - ew;
    var at = -1.0e9;     // where what still shows ends
    var shown = false;
    var elided: i64 = -1;
    var nearest = 1.0e9;
    var first: i64 = -1; // of the text: what is the nearest to the start
    for i in f0..f1 { let f = es.frags[i]; if f.k != 1 || f.n == 0 { continue; } if first < 0 || way * f.x < way * es.frags[first].x { first = i; } }
    for j in p0..p1 {
        let it = es.items[j];
        if it.k != IT_ATOM { continue; }
        let x = es.boxes[it.box];
        let end = if left { lb_ml(es, x) - x.x } else { x.x + x.w + lb_mr(es, x) };
        if end <= lim + 0.02 { at = max(at, end); shown = true; }
        else if shown || first >= 0 && way * es.frags[first].x < way * x.x { es.boxes[it.box].cut = true; }
        else { at = max(at, end); shown = true; }
    }
    for i in f0..f1 {
        let f = es.frags[i];
        if f.k != 1 { continue; }
        if f.n == 0 { continue; }
        let begin = if left { 0.0 - f.x - f.w } else { f.x };
        let end = begin + f.w;
        if end <= lim + 0.02 { at = max(at, end); shown = true; continue; }
        if begin < nearest { nearest = begin; elided = i; }
        if begin >= lim && (i != first || shown) { set_text_cut(es, i, 0, 0.0, left); continue; }
        let own = es.boxes[f.box].st;
        let root = es.boxes[b].st;
        let ts = if f.st >= 0 && style_face(es, own) == style_face(es, root) && s_fs(es, own) == s_fs(es, root) { f.st } else { own };
        let face = style_face(es, ts);
        let fs = s_fs(es, ts);
        let gap = s_px(es, ts, X_LETTER_SPACING);
        let n, w = overflow_fit(es, face, fs, gap, f.s, f.n, lim - begin, left, i == first && !shown);
        set_text_cut(es, i, n, w, left);
        if n > 0 { at = max(at, begin + w); shown = true; }
    }
    if at < -0.9e9 { return; }
    let s = es.ltext.len;
    mark_visual(es, dots, left);
    let n = es.ltext.len - s;
    if n == 0 { return; }
    let ta = face_asc(es, bface, bfs);
    // A marker belongs to the block, but its selection follows the
    // first hidden character. Link to its cut, independent of fragment order.
    let marker = if elided >= 0 { -2 - es.frags[elided].cut } else { -1 };
    es.frags.push(Frag { k: 1, box: b as i32, st: line_st as i32, x: (if left { 0.0 - at - ew } else { at }) - fixed_offset, y: base - ta, w: ew, h: ta + face_desc(es, bface, bfs), base: base, s: s as i32, n: n as i32, cut: marker as i32 });
}
fn block_mark(es: Es&, st: i64) -> i64 {
    let v = sv(es, st, X_BLOCK_ELLIPSIS);
    if v.k == CV_KW { return if v.s == W_ELLIPSIS { 0 } else { NO_MARK }; }
    if v.k == CV_STR {
        if str_eq_ascii(es, v.s, "ellipsis") { return 0; }
        if str_eq_ascii(es, v.s, "no-ellipsis") { return NO_MARK; }
        let m = es.vt.len;
        let s = es.strs[v.s];
        css_tokens(es, s.start, s.start + s.len);
        let text = if es.vt.len == m + 1 && es.vt[m].t == VT_STR { es.vt[m].s as i64 } else { 0 };
        es.vt.resize(m);
        return if text <= 0 || es.strs[text].len == 0 { NO_MARK } else { text };
    }
    return 0;
}
fn clamp_has_more(es: const Es&, b: i64) -> bool {
    var p = b;
    while p >= 0 && p != es.clamp.root {
        var c = es.boxes[p].next;
        while c >= 0 {
            if es.boxes[c].out == 0 && !blank_text(es, c) { return true; }
            c = es.boxes[c].next;
        }
        p = es.boxes[p].parent;
    }
    return false;
}
// A discretionary hyphen takes no space until the line breaks there.
fn choose_hyphen(es: Es&, j: i64) {
    let last = es.items[j];
    let ts = es.boxes[last.box].st;
    let orient = if es.axis_box >= 0 && !es.axis_sideways { text_orientation(es, ts) } else { -1 };
    let at = es.ltext.len;
    let width = append_hyphen(es, ts, style_face(es, ts), orient, last.rev);
    es.items[j].s = at;
    es.items[j].n = es.ltext.len - at;
    es.items[j].w = width;
}
fn clamp_text_follows(es: const Es&, start: i64, end: i64) -> bool {
    for j in start..end {
        let k = es.items[j].k;
        if k == IT_WORD || k == IT_ATOM || k == IT_BR { return true; }
    }
    return false;
}
// An inline that starts beyond the clamp can no longer anchor a visible
// positioned child. Keep other inline layers for effects such as opacity
// on descendants whose containing block is outside the discarded range.
fn clamp_discard(es: Es&, start: i64, end: i64) {
    for j in start..end {
        let it = es.items[j];
        if it.k == IT_ATOM || it.k == IT_FLOAT || it.k == 0 ||
                it.k == IT_OPEN && (positioned(es, it.box) || holds_fixed(es, it.box)) {
            es.boxes[it.box].cut = true;
        }
    }
}
fn clamp_prefix(es: Es&, start: i64, end: i64, keep: f64) -> i64, f64 {
    var used = 0.0;
    for j in start..end {
        let it = es.items[j];
        if used >= keep - 0.02 && it.k != IT_CLOSE { return j, used; }
        if it.k == IT_BR || it.k == IT_WBR { continue; }
        if used + it.w <= keep + 0.02 { used += it.w; continue; }
        if it.k != IT_WORD { return j, used; }
        let st = es.boxes[it.box].st;
        let n, w = overflow_fit(es, style_face(es, st), s_fs(es, st), s_len(es, st, X_LETTER_SPACING, 0.0),
                                it.s, it.n, keep - used, it.rev, false);
        if n == 0 { return j, used; }
        if it.rev { es.items[j].s += it.n - n; }
        es.items[j].n = n;
        es.items[j].dn = min(it.dn,n);
        es.items[j].w = w;
        return j + 1, used + w;
    }
    return end, used;
}
// Prefer real wrapping opportunities over emergency breaks. Reserve
// the hyphen's advance when the chosen point is discretionary.
fn clamp_break(es: Es&, b: i64, p: i64, end: i64, room: f64, width: f64, hyphens: bool) -> f64, i64 {
    let available = room - width;
    var x = 0.0;
    var best = 0.0;
    var hyphen: i64 = -1;
    for i in p..end {
        let it = es.items[i];
        if it.wrap && (it.k == IT_SPACE || it.k == IT_WBR || it.k == IT_ATOM && (it.stuck & 1) == 0) { best = x; hyphen = -1; }
        if it.k == IT_WORD || it.k == IT_SPACE || it.k == IT_ATOM || it.k == IT_OPEN || it.k == IT_CLOSE {
            if best == 0.0 && x + it.w > available + 0.02 {
                // No whole word fits. Keep as many complete typographic
                // units as possible, including any earlier inline runs.
                // Keep an oversized unbreakable run displaced as a unit.
                if it.k == IT_WORD && it.w <= room + 0.02 {
                    let st = es.boxes[it.box].st;
                    let face = style_face(es, st);
                    let fs = s_fs(es, st);
                    let sp = s_len(es, st, X_LETTER_SPACING, 0.0);
                    let _n, used = overflow_fit(es, face, fs, sp, it.s, it.n, available - x, false, false);
                    x += used;
                }
                return x, -1;
            }
            x += it.w;
            if x > available + 0.02 { break; }
            if it.wrap && (it.k == IT_WORD && it.brk && !it.fallback_break ||
                    it.k == IT_ATOM && (it.stuck & 2) == 0) {
                if it.hyphen && it.w == 0.0 {
                    if hyphens && x + it.m <= available + 0.02 { best = x + it.m; hyphen = i; }
                } else {
                    best = if hanging_separator(es, b, it) { x - it.w } else { x };
                    hyphen = -1;
                }
            }
        }
    }
    return best, hyphen;
}
// The block's marker has its own style and advance, even when the last
// word is in a child with a different font. Leave DOM text offsets intact.
fn clamp_lines(es: Es&) {
    let c = es.clamp.box;
    let st = es.boxes[c].st;
    let mark = es.clamp.f1;
    let dots = es.clamp.dots;
    if dots == NO_MARK { return; }
    let face = style_face(es, st);
    let fs = s_fs(es, st);
    let width = mark_width(es, dots, face, fs);
    let wide = width > es.clamp.room + 0.02;
    let edge = es.clamp.x;
    for i in es.clamp.f0..mark {
        let f = es.frags[i];
        es.frags[i].x += es.clamp.shift;
        // An inline belonging entirely to the displaced tail must not
        // paint its background behind the ellipsis.
        if f.k == 2 && (wide || f.x >= edge - 0.02) {
            es.frags[i].w = 0.0;
            continue;
        }
        if f.k != 1 || f.n == 0 { continue; }
        if wide { es.frags[i].n = 0; es.frags[i].w = 0.0; continue; }
        if f.x + f.w <= edge + 0.02 { continue; }
        let ts = es.boxes[f.box].st;
        let face = style_face(es, ts);
        let fs = s_fs(es, ts);
        let n, w = overflow_fit(es, face, fs, s_len(es, ts, X_LETTER_SPACING, 0.0),
                                f.s, f.n, edge - f.x, false, false);
        es.frags[i].n = n as i32;
        es.frags[i].w = w;
    }
    let rtl = es.clamp.rtl;
    var at = es.ltext.len;
    mark_visual(es, dots, rtl);
    var advance = width;
    // Clamping comes first. If even the marker overflows, text-overflow
    // treats it like a line of regular text in the root inline's style.
    if wide && es.clamp.overflow >= 0 {
        let extra = es.clamp.overflow;
        let ew = mark_width(es, extra, face, fs);
        let len = es.ltext.len - at;
        let n, w = overflow_fit(es, face, fs, 0.0, at, len, es.clamp.room - ew, rtl, true);
        if rtl {
            let from = at + len - n;
            at = es.ltext.len;
            mark_visual(es, extra, true);
            for j in n { let u = es.ltext[from + j]; es.ltext.push(u); }
        } else {
            es.ltext.resize(at + n);
            mark_visual(es, extra, false);
        }
        advance = w + ew;
    }
    if wide { es.frags[mark].x = if rtl { edge - advance } else { edge }; }
    es.frags[mark].s = at as i32;
    es.frags[mark].n = (es.ltext.len - at) as i32;
    es.frags[mark].w = advance;
}
fn next_float_edge(es: const Es&, y: f64) -> f64 {
    var ny = y;
    var found = false;
    for i in es.fl_mark..es.floats.len { let e = es.floats[i].y1 - es.bfc_y; if e > y + 0.001 && (!found || e < ny) { ny = e; found = true; } }
    return ny;
}
fn meets_float(es: const Es&, x0: f64, x1: f64, y: f64, h: f64) -> bool {
    for i in es.fl_mark..es.floats.len {
        let f = es.floats[i];
        if f.y1 - es.bfc_y <= y + 0.001 || f.y0 - es.bfc_y >= y + h { continue; }
        if f.x1 > f.x0 && f.x0 - es.bfc_x < x1 - 0.01 && f.x1 - es.bfc_x > x0 + 0.01 { return true; }
    }
    return false;
}
// Where block-level box c, an independent formatting context, fits beside
// the floats if it is `tall` high, from y down: its width, its place and
// the height that was made sure of. Further down that is `base` again.
// A margin next to a float is only as wide as it sticks out from it.
recursive fn float_spot(es: Es&, c: i64, y0: f64, tall0: f64, base: f64, available: f64, rtl: bool) -> f64, f64, f64, f64 {
    box_edges(es, c, available);
    let ml = bx_ml(es, c);
    let mr = bx_mr(es, c);
    var auto_l = margin_auto(es, c, X_MARGIN_LEFT);
    var auto_r = margin_auto(es, c, X_MARGIN_RIGHT);
    let parent = es.boxes[c].parent;
    if !auto_l && !auto_r && parent >= 0 && es.boxes[parent].st >= 0 {
        let align = s_kw(es, es.boxes[parent].st, X_TEXT_ALIGN);
        if align == W_WEBKIT_CENTER { auto_l = true; auto_r = true; }
        else if align == W_WEBKIT_RIGHT { auto_l = true; }
    }
    var y = y0;
    var tall = tall0;
    while true {
        let l, r = float_band(es, y, tall, available);
        if l <= 0.0 && r >= available {
            // Wider than its container, it can still run into a float.
            bx_set_ml(es, c, ml);
            bx_set_mr(es, c, mr);
            let bw = block_width(es, c, available);
            var x = bx_ml(es, c);
            if rtl && !margin_auto(es, c, X_MARGIN_RIGHT) { x = available - bw - bx_mr(es, c); }
            let next = next_float_edge(es, y);
            if next <= y || x >= 0.0 && x + bw <= available || !meets_float(es, x, x + bw, y, tall) { return bw, x, y, tall; }
            y = next;
            tall = base;
            continue;
        }
        let left = max(l, ml);
        let right = min(r, available - mr);
        let box = es.fill_box;
        let was = es.fill_w;
        let old_h = es.fill_h;
        es.fill_box = c;
        es.fill_w = right - left;
        es.fill_h = -1.0;
        let bw = block_width(es, c, available);
        es.fill_box = box;
        es.fill_w = was;
        es.fill_h = old_h;
        let over = if rtl { l > 0.0 && right - bw < l - 0.01 } else { r < available && left + bw > r + 0.01 };
        if bw <= r - l + 0.01 && !over {
            var x = if rtl { right - bw } else { left };
            if auto_l && auto_r { x = left + max(0.0, right - left - bw) / 2.0; }
            else if auto_l { x = max(left, right - bw); }
            else if auto_r { x = left; }
            return bw, x, y, tall;
        }
        let next = next_float_edge(es, y);
        if next <= y { tall = 1.0e30; break; }
        y = next;
        tall = base;
    }
    let bw = block_width(es, c, available);
    var x = bx_ml(es, c);
    if rtl && !margin_auto(es, c, X_MARGIN_RIGHT) { x = available - bw - bx_mr(es, c); }
    return bw, x, y, tall;
}
// Advance es.opens across items [from, to) without rescanning from mark.
fn advance_opens(es: Es&, om: i64, from: i64, to: i64) {
    var i = from;
    while i < to {
        let it = es.items[i];
        if it.k == IT_OPEN {
            var s = inl_shift(es, it.box);
            if es.opens.len > om { s += es.opens[es.opens.len - 1].shift; }
            es.opens.push(OpenI { box: it.box, x: 0.0, shift: s });
        }
        else if it.k == IT_CLOSE && es.opens.len > om { es.opens.resize(es.opens.len - 1); }
        i += 1;
    }
}
// Put es.opens back to the inline boxes open at item p, after the measuring
// walk over its line.
fn restore_opens(es: Es&, om: i64, mark: i64, p: i64) {
    es.opens.resize(om);
    advance_opens(es, om, mark, p);
}
// The block container whose lines hold inline-level box b.
fn ifc_root(es: const Es&, b: i64) -> i64 {
    var p = es.boxes[b].parent;
    while p >= 0 && es.boxes[p].kind == BX_INLINE { p = es.boxes[p].parent; }
    return p;
}
fn inl_extent(es: Es&, st: i64) -> f64, f64 {
    let rm = row_metrics_idx(es, st);
    if rm >= 0 {
        if es.axis_lr && !es.axis_sideways {
            let q = style_row_cache[rm];
            return q.sd + q.asc - q.desc, q.sa - q.asc + q.desc;
        }
        return style_row_cache[rm].sa, style_row_cache[rm].sd;
    }
    let f = style_face(es, st);
    let fs = s_fs(es, st);
    let a = face_asc(es, f, fs);
    let d = face_desc(es, f, fs);
    let lh = line_height(es, st);
    let leading = floor((lh - a - d) / 2.0);
    if es.axis_lr && !es.axis_sideways { return lh - d - leading, d + leading; }
    return a + leading, lh - a - leading;
}
fn check_inline(es: const Es&, b: i64) -> bool {
    return es.boxes[b].ctl == CT_CHECK || es.boxes[b].ctl == CT_RADIO;
}
fn central_offset(es: const Es&, asc: f64, desc: f64) -> f64 {
    let v = (asc - desc) / 2.0;
    return if es.axis_lr { ceil(v) } else { floor(v) };
}
fn parent_size(es: const Es&, b: i64) -> f64 {
    let p = es.boxes[b].parent;
    return s_fs(es, es.boxes[if p >= 0 { p } else { b }].st);
}
// Extent of an atomic inline above and below the baseline; or its full
// height when it aligns to the line box. A zero-height atom may still
// align to an edge, so its height cannot stand in for the alignment.
fn atom_extent(es: Es&, b: i64, xh: f64, asc: f64, desc: f64) -> f64, f64, f64, bool {
    let mt = bx_mt(es, b);
    let full = es.boxes[b].h + mt + bx_mb(es, b);
    if es.boxes[b].ctl == CT_MARK && lb_mkind(es, es.boxes[b]) == MARK_FALLBACK { return full, 0.0, full, true; }
    let st = es.boxes[b].st;
    let fl = layout_flags(es, st);
    let kind = es.boxes[b].kind;
    // A control keeps the baseline that its own text is drawn on.
    let b1 = if kind == BX_REPL && !es.boxes[b].anon && contained(es, st) & HOLD_LAYOUT != 0 { -1.0 } else { bx_b1(es, b) };
    var up = full;
    // A ruby column borrows its parent's style, not its overflow clip.
    let scrolls = (fl & LF_OVF_VISIBLE) == 0 && es.boxes[b].ctl != CT_ALT_INLINE && es.boxes[b].ruby != 1 && s_kw(es, st, X_OVERFLOW_Y) != W_VISIBLE && s_kw(es, st, X_OVERFLOW_Y) != W_CLIP &&
        kind != BX_FLEX && kind != BX_GRID && kind != BX_TABLE && !(is_el(es, es.boxes[b].node, A_BUTTON) && es.nodes[es.boxes[b].node].style == st);
    if b1 >= 0.0 && (!scrolls || kind == BX_REPL) { up = mt + b1; if kind == BX_FLEX || kind == BX_TABLE || kind == BX_GRID { up = mt + bx_b0(es, b); } }
    if es.axis_box >= 0 {
        // A sideways line uses the alphabetic baseline. Without one,
        // align the atom at its under margin. Upright runs use a central
        // baseline. In vertical-lr a saved baseline starts at the left.
        // An inline block with clipped overflow synthesizes its own
        // baseline, even if its contents established a line baseline.
        // The check mark aligns its border box, excluding asymmetric
        // margins. In vertical-lr its baseline is already measured from
        // the left, so placement must not mirror it a second time.
        if check_inline(es, b) {
            up = mt + es.boxes[b].h;
            if !es.axis_sideways {
                if text_orientation(es, st) >= 0 {
                    up = mt + es.boxes[b].h / 2.0 + central_offset(es, asc, desc);
                } else if under_first(es) { up = mt + asc - desc; }
            }
        }
        else if b1 < 0.0 || scrolls && kind == BX_BLOCK {
            if !es.axis_sideways && text_orientation(es, st) >= 0 { up = full / 2.0 + middle_drop(es, asc, desc); }
            else if under_first(es) { up = asc - desc; }
        }
        else {
            let central = !es.axis_sideways && text_orientation(es, st) >= 0;
            if under_first(es) && kind == BX_REPL && !text_control(es, b) { up = full - up; }
            else if under_first(es) && !central && !scrolls { up += asc - desc; }
            if central && (!scrolls || kind == BX_REPL) { up += middle_drop(es, asc, desc); }
        }
    }
    if (fl & LF_VA_BASELINE) == 0 {
        let v = sv(es, st, X_VERTICAL_ALIGN);
        // The over side of the line comes last in vertical-lr.
        let over = if under_first(es) { -1.0 } else { 1.0 };
        if v.k == CV_LEN { up += over * v.a; if v.b != 0.0 { up += over * v.b * line_height(es, st) / 100.0; } }
        else if v.k == CV_KW {
            if v.s == W_MIDDLE {
                up = full / 2.0 + over * xh / 2.0;
                if es.axis_box >= 0 && !es.axis_sideways && text_orientation(es, st) >= 0 { up += middle_drop(es, asc, desc); }
                else if over < 0.0 { up += asc - desc; }
            }
            else if v.s == W_TOP || v.s == W_BOTTOM { return 0.0, 0.0, full, true; }
            else if v.s == W_TEXT_TOP { up = if over < 0.0 { full - desc } else { asc }; }
            else if v.s == W_TEXT_BOTTOM { up = if over < 0.0 { asc } else { full - desc }; }
            else if v.s == W_SUPER { up += over * (floor(parent_size(es, b) * 64.0 / 3.0) / 64.0 + 1.0); }
            else if v.s == W_SUB { up -= over * (floor(parent_size(es, b) * 64.0 / 5.0) / 64.0 + 1.0); }
        }
    }
    return up, full - up, 0.0, false;
}
// Text takes whole 64ths of a pixel.
fn up64(x: f64) -> f64 { return ceil(x * 64.0 - 0.001) / 64.0; }
// An atomic inline ends a shaping run. Round that run once, at
// the line's actual break, before measuring or placing the box.
fn follows_text(es: const Es&, i: i64, first: i64) -> bool {
    if i <= first { return false; }
    let kind = es.items[i - 1].k;
    return kind == IT_SPACE || kind == IT_WORD;
}
// Only a text run contributes a fractional glyph advance. An
// otherwise empty wrapper around an atomic inline adds no advance.
fn trailing_space(es: const Es&, p: i64, i: i64) -> f64 {
    var j = i - 1;
    var w = 0.0;
    while j >= p {
        let it = es.items[j];
        if it.k == IT_SPACE && it.wrap { w += it.w; }
        else if it.k != 0 && it.k != IT_ABS { break; }
        j -= 1;
    }
    return w;
}
fn text_edge(es: const Es&, i: i64, first: i64, end: i64) -> bool {
    let child = if es.items[i].k == IT_OPEN { i + 1 } else { i - 1 };
    if child < first || child >= end { return false; }
    let kind = es.items[child].k;
    return kind == IT_WORD || kind == IT_SPACE;
}
fn inline_box_x(es: const Es&, i: i64, first: i64, end: i64, x: f64) -> f64 {
    if text_edge(es, i, first, end) { return up64(x); }
    return inline_edge_x(es, es.items[i].box, x, es.items[i].w);
}
fn font_size_boundary(es: const Es&, b: i64) -> bool {
    let x = es.boxes[b];
    return !x.anon && x.parent >= 0 && s_fs(es, x.st) != s_fs(es, es.boxes[x.parent].st);
}
// A nonzero edge or a font size change ends a text run. Start the next one at the same
// layout-unit boundary used for the inline fragment itself. Keep full
// precision through unstyled spans, including those split by bidi.
fn inline_edge_x(es: const Es&, box: i64, x: f64, edge: f64) -> f64 {
    if edge != 0.0 || font_size_boundary(es, box) { return up64(x); }
    // A non-atomic inline list item isolates its marker like an
    // inline-block. A block list's inside marker shares the text origin.
    let marker = es.boxes[box];
    if marker.anon && lb_mst(es, marker) >= 0 && marker.parent >= 0 && es.boxes[marker.parent].kind == BX_INLINE { return up64(x); }
    return x;
}
fn inline_frag(es: Es&, b: i64, xa0: f64, xb0: f64, base: f64, lo: bool, ro: bool) {
    let xa = up64(xa0);
    let xb = up64(xb0);
    let st = es.boxes[b].st;
    var a = 0.0;
    var d = 0.0;
    if !es.line_blank {
        let rm = row_metrics_idx(es, st);
        if rm >= 0 { a = style_row_cache[rm].asc; d = style_row_cache[rm].desc; }
        else {
            let f = style_face(es, st);
            let fs = s_fs(es, st);
            a = face_asc(es, f, fs);
            d = face_desc(es, f, fs);
        }
    }
    // Each inline fragment has its own trimmed border box. Keep the
    // untrimmed font metrics for line spacing and text placement.
    if !es.line_blank && es.has_text_trim && es.styles[st].broken {
        let start, end = trim_sides(es, st);
        if start || end {
            let edge = trim_edge_value(es, st);
            if start { a = trim_extent(es, st, edge, true, a); }
            if end { d = trim_extent(es, st, edge, false, d); }
        }
    }
    let pt = bx_pt(es, b);
    let bt = bx_bt(es, b);
    let open_l, open_r = split_edges(es, b);
    es.frags.push(Frag { k: 2, box: b as i32, x: xa, y: base - a - pt - bt, w: max(0.0, xb - xa), h: a + d + pt + bx_pb(es, b) + bt + bx_bb(es, b), base: base, lo: lo || open_l, ro: ro || open_r });
}

// -------------------------------------------------------------------- flex
fn flex_wraps_back(es: const Es&, st: i64) -> bool { let w = s_kw(es, st, X_FLEX_WRAP); return w == W_WRAP_REVERSE || w == W_REVERSE_BALANCE; }
fn flex_balances(es: const Es&, st: i64) -> bool { let w = s_kw(es, st, X_FLEX_WRAP); return w == W_BALANCE || w == W_REVERSE_BALANCE; }
// The fewest lines that a balanced container asks for.
fn flex_line_count(es: Es&, st: i64) -> i64 {
    let s, _k = kept_of(es, st, "flex-line-count", "flex-line-count", "flex-line-count", false);
    if s < 0 { return 1; }
    let x = es.strs[s];
    let mark = es.vt.len;
    css_tokens(es, x.start, x.start + x.len);
    var n = 1.0;
    for i in mark..es.vt.len {
        let t = es.vt[i];
        if t.t == VT_NUM { n = t.a; } else if t.t == VT_FUNC { n = css_calc_tok(es, t, 1.0, 0.0); }
    }
    es.vt.resize(mark);
    return if n >= 1.0 { min(round(n), 1.0e9) as! i64 } else { 1 };
}
// Give the items from mark their lines so that these are of similar length:
// no more lines than are needed, or `least`, with the smallest sum of the
// squares of their lengths. Of equal choices, earlier lines get more items.
fn balance_flex_lines(es: Es&, mark: i64, end: i64, avail: f64, gap: f64, least: i64) -> i64 {
    let n = end - mark;
    if n <= 0 { return 1; }
    var at: f64[>..] = [0.0]; // where each item starts, had they one line
    var fits: i64[>..] = [];  // the end of the longest line from each item
    for k in mark..end {
        let f = es.fx[k];
        at.push(at[k - mark] + gap + max(0.0, min(max(f.base, f.lo), f.hi) + f.mm));
    }
    var j: i64 = 0;
    for i in n {
        if j < i + 1 { j = i + 1; }
        while j < n && (avail < 0.0 || at[j + 1] - at[i] - gap <= avail + 0.01) { j += 1; }
        fits.push(j);
    }
    var lines: i64 = 0;
    var i: i64 = 0;
    while i < n { i = fits[i]; lines += 1; }
    lines = max(lines, min(least, n));
    // cost[i]: the least sum for the items from i on in the lines left
    var cost: f64[>..] = [];
    var pick: i32[>..] = [];
    let endless = 1.0e300;
    // Too much work for a huge container: its lines are filled in turn.
    var longest: i64 = 0;
    for k in n { longest = max(longest, fits[k] - k); }
    if lines == 1 || lines == n || lines * n * longest > 20000000 {
        i = 0;
        for l in lines {
            let to = if l == lines - 1 { n } else { min(fits[i], n - (lines - 1 - l)) };
            for k in i..to { es.fx[mark + k].line = l; }
            i = to;
        }
        return lines;
    }
    for i in n + 1 { cost.push(if i == n { 0.0 } else { endless }); }
    for left in lines {
        var next: f64[>..] = [];
        for i in n + 1 {
            var best = endless;
            var to: i64 = -1;
            if i < n {
                // From the longest line down. A shorter one costs more once
                // the rest alone costs more than the best so far.
                var e = fits[i];
                while e > i {
                    let rest = cost[e];
                    if rest < endless {
                        if rest >= best { break; }
                        let len = at[e] - at[i] - gap;
                        if len * len + rest < best - 0.0001 { best = len * len + rest; to = e; }
                    }
                    e -= 1;
                }
            }
            next.push(best);
            pick.push(to as i32);
        }
        for i in n + 1 { cost[i] = next[i]; }
    }
    i = 0;
    for l in lines {
        let to = pick[(lines - 1 - l) * (n + 1) + i] as i64;
        for k in i..to { es.fx[mark + k].line = l; }
        i = to;
    }
    return lines;
}
fn flex_is_row(es: const Es&, b: i64) -> bool { let d = s_kw(es, es.boxes[b].st, X_FLEX_DIRECTION); return d == W_ROW || d == W_ROW_REVERSE; }
fn item_align(es: const Es&, b: i64, c: i64) -> i64 {
    var a = W_AUTO;
    if !es.boxes[c].anon { a = s_kw(es, es.boxes[c].st, X_ALIGN_SELF); }
    if a == W_AUTO { a = s_kw(es, es.boxes[b].st, X_ALIGN_ITEMS); }
    if a == W_NORMAL { a = W_STRETCH; }
    if a >= 0 && str_eq_ascii(es, a, "anchor-center") { return W_CENTER; }
    return a;
}
// Is the box a scroll container, going by an overflow property?
fn scrolls(es: const Es&, b: i64, p: i64) -> bool {
    if es.boxes[b].anon { return false; }
    let o = s_kw(es, es.boxes[b].st, p);
    return o != W_VISIBLE && o != W_CLIP;
}
fn margin_auto(es: const Es&, c: i64, p: i64) -> bool { return !es.boxes[c].anon && s_kw(es, es.boxes[c].st, p) == W_AUTO; }
// A ratio can give an auto column item a definite block size through
// an explicit inline size or the stretch width of its single line.
fn flex_ratio_height(es: Es&, b: i64, c: i64) -> bool {
    let x = es.boxes[c];
    if x.anon || (layout_flags(es, x.st) & LF_NO_ASPECT) != 0 { return false; }
    if s_kw(es, x.st, X_HEIGHT) != W_AUTO { return false; }
    let stretched = item_align(es, b, c) == W_STRETCH && s_kw(es, es.boxes[b].st, X_FLEX_WRAP) == W_NOWRAP &&
        !margin_auto(es, c, X_MARGIN_LEFT) && !margin_auto(es, c, X_MARGIN_RIGHT);
    return (stretched || !s_auto(es, x.st, X_WIDTH)) && aspect_of(es, c) > 0.0;
}
recursive fn measure_flex_lines(es: Es&, b: i64, mark: i64, cw: f64, ch: f64, cbh: f64, row: bool, wraps: bool, mgap: f64) -> i64, f64, f64, f64, bool {
    let st = es.boxes[b].st;
    let end = es.fx.len;
    var avail = cw;
    if !row {
        avail = ch;
        if ch < 0.0 && wraps { let mx = height_prop(es, b, X_MAX_HEIGHT, -1.0); if mx >= 0.0 { avail = max(0.0, mx - vedge(es, b)); } }
    }
    // lines
    var line: i64 = 0;
    var used = 0.0;
    var n_on: i64 = 0;
    for k in mark..end {
        let f = es.fx[k];
        let hyp = min(max(f.base, f.lo), f.hi) + f.mm;
        if wraps && n_on > 0 && avail >= 0.0 && used + mgap + hyp > avail + 0.01 { line += 1; used = 0.0; n_on = 0; }
        if n_on > 0 { used += mgap; }
        used += hyp;
        n_on += 1;
        es.fx[k].line = line;
    }
    var lines = line + 1;
    if wraps && flex_balances(es, st) { lines = balance_flex_lines(es, mark, end, avail, mgap, flex_line_count(es, st)); }
    // only the lines are as long as it may get
    if !row && ch < 0.0 && lines == 1 { avail = -1.0; }
    // A column with an intrinsic basis breaks lines while its height is
    // indefinite. Once the natural extent is known, distribute free space
    // using the calculated height, without wrapping those lines again.
    var natural = -1.0;
    if !row && avail < 0.0 && lines == 1 && !es.boxes[b].anon && lb_lh(es, es.boxes[b]) != MEASURE_CONTENT {
        let v = sv(es, st, X_HEIGHT);
        if v.k == CV_SIZE && v.b >= 0.0 {
            let e = vedge(es, b);
            natural = used;
            avail = clamp_h(es, b, sized_box(es, b, v, used + e, e, cbh), cbh) - e;
        }
    }
    var extent = 0.0;
    for l in lines { extent = max(extent, flex_resolve(es, mark, end, l, avail, mgap)); }
    var clamped_main = false;
    if avail < 0.0 { avail = extent; if !row { avail = max(extent, min_content_height(es, b)); if avail > extent + 0.01 { clamped_main = true; for l in lines { extent = max(extent, flex_resolve(es, mark, end, l, avail, mgap)); } } } }
    let def_main = ch >= 0.0 || clamped_main;
    // cross sizes
    for k in mark..end {
        var f = es.fx[k];
        if row { lay(es, f.box, f.main, -1.0, ch); es.fx[k].cross = es.boxes[f.box].h; }
        else {
            let x = es.boxes[f.box];
            if !x.anon && s_kw(es, x.st, X_WIDTH) == W_AUTO &&
                (wraps || item_align(es, b, f.box) != W_STRETCH) {
                let r, border = preferred_ratio(es, f.box);
                if r > 0.0 {
                    f.cross = clamp_w(es, f.box, ratio_inline(es, f.box, f.main, r, border), cw);
                    es.fx[k].cross = f.cross;
                }
            }
            let kn: u8 = if def_main || flex_ratio_height(es, b, f.box) { 1 } else if es.boxes[f.box].anon || (if s_auto(es, es.boxes[f.box].st, X_FLEX_BASIS) { height_prop(es, f.box, X_HEIGHT, ch) } else { height_prop(es, f.box, X_FLEX_BASIS, ch) }) < 0.0 { 2 } else { 0 };
            es.boxes[f.box].known = kn;
            let al = item_align(es, b, f.box);
            let last = al == W_LAST_BASELINE;
            if (al == W_BASELINE || last) && !margin_auto(es, f.box, X_MARGIN_LEFT) && !margin_auto(es, f.box, X_MARGIN_RIGHT) {
                // A perpendicular item's own line positions are available
                // only before its layout is turned back to the parent axes.
                var line = -1.0;
                if vertical_context(es, f.box) {
                    let clamp = es.clamp;
                    es.clamp = LineClamp {};
                    let _w, first, final_line = orthogonal_metrics(es, f.box, f.cross, f.main, ch);
                    es.clamp = clamp;
                    line = if last { final_line } else { first };
                } else { lay(es, f.box, f.cross, f.main, ch); }
                es.fx[k].column_group = true;
                es.fx[k].column_end = last != grid_reverse(es, f.box, false);
                es.fx[k].column_line = if line >= 0.0 { line } else { es.boxes[f.box].w * grid_baseline_fraction(es, b, false) };
            } else { lay(es, f.box, f.cross, f.main, ch); }
        }
    }
    return lines, avail, natural, extent, def_main;
}
recursive fn lay_flex(es: Es&, b: i64, cw: f64, ch: f64, cbh: f64) -> f64 {
    let st = es.boxes[b].st;
    let row = flex_is_row(es, b);
    let dir = s_kw(es, st, X_FLEX_DIRECTION);
    let rev = dir == W_ROW_REVERSE || dir == W_COLUMN_REVERSE;
    let wraps = s_kw(es, st, X_FLEX_WRAP) != W_NOWRAP;
    let cgap = s_len(es, st, X_COLUMN_GAP, cw);
    var rgap = s_len(es, st, X_ROW_GAP, max(ch, 0.0));
    if es.paginating { rgap = floor(rgap * 64.0) / 64.0; }
    var mgap = cgap;
    var xgap = rgap;
    if !row { mgap = rgap; xgap = cgap; }
    let px = inline_origin(es, b);
    let py = bx_bt(es, b) + bx_pt(es, b);
    let mark = es.fx.len;
    var has_collapse = false;
    var lane = -1.0;
    if !row && cw >= 0.0 && wraps && flex_balances(es, st) {
        var items: i64 = 0;
        var o = es.boxes[b].first;
        while o >= 0 { if es.boxes[o].out < 3 { items += 1; } o = es.boxes[o].next; }
        let k = max(1, min(items, flex_line_count(es, st))) as f64;
        lane = max(0.0, (cw - xgap * (k - 1.0)) / k);
    }
    var c = es.boxes[b].first;
    while c >= 0 {
        if es.boxes[c].out >= 3 { bx_set_sux(es, c, px); bx_set_suy(es, c, py); c = es.boxes[c].next; continue; }
        box_edges(es, c, cw);
        es.boxes[c].cut = false;
        if s_kw(es, es.boxes[c].st, X_VISIBILITY) == W_COLLAPSE { has_collapse = true; }
        flex_item(es, b, c, cw, ch, row, lane);
        c = es.boxes[c].next;
    }
    // stable sort by order
    var i = mark + 1;
    while i < es.fx.len {
        let v = es.fx[i];
        var j = i - 1;
        while j >= mark && es.fx[j].order > v.order { es.fx[j + 1] = es.fx[j]; j -= 1; }
        es.fx[j + 1] = v;
        i += 1;
    }
    // A collapsed item contributes the cross size of its original
    // line, but neither a gap nor a baseline in the final layout.
    var first_strut = 0.0;
    if has_collapse {
        let _n, _a, _h, _e, _d = measure_flex_lines(es, b, mark, cw, ch, cbh, row, wraps, mgap);
        var kept = mark;
        var line: i64 = -1;
        var height = 0.0;
        for i in mark..es.fx.len {
            let item = es.fx[i];
            if s_kw(es, es.boxes[item.box].st, X_VISIBILITY) != W_COLLAPSE {
                es.fx[kept] = item;
                kept += 1;
                continue;
            }
            if item.line != line {
                line = item.line;
                height = flex_line_cross(es, b, mark, es.fx.len, line, row).size;
            }
            es.boxes[item.box].cut = true;
            // Zero-width struts follow the preceding item when it
            // wraps. Leading struts always stay on the first line.
            if kept == mark { first_strut = max(first_strut, height); }
            else { es.fx[kept - 1].strut = max(es.fx[kept - 1].strut, height); }
        }
        es.fx.resize(kept);
    }
    let end = es.fx.len;
    let lines, avail, natural, extent, def_main = measure_flex_lines(es, b, mark, cw, ch, cbh, row, wraps, mgap);
    var cross_avail = ch;
    if !row { cross_avail = cw; }
    if row && cross_avail < 0.0 && lines == 1 { let mh = min_content_height(es, b); if mh > 0.0 { cross_avail = -2.0 - mh; } }
    var total_cross = 0.0;
    for l in lines { total_cross += flex_line_cross(es, b, mark, end, l, row, first_strut).size; }
    total_cross += xgap * ((lines - 1) as f64);
    var extra = 0.0;
    var stretch_lines = false;
    var ac = s_kw(es, st, X_ALIGN_CONTENT);
    let wrap_rev = flex_wraps_back(es, st);
    if wrap_rev { if ac == W_START { ac = W_END; } else if ac == W_END { ac = W_START; } }
    var cpos = 0.0;
    var cstep = 0.0;
    var definite = cross_avail;
    // The line of a container with one line is no taller than that may be.
    if row && definite < 0.0 && lines == 1 && !wraps && !es.boxes[b].anon {
        let most = height_prop(es, b, X_MAX_HEIGHT, cbh);
        if most >= 0.0 && total_cross > max(0.0, most - vedge(es, b)) { definite = max(max(0.0, most - vedge(es, b)), -2.0 - definite); }
    }
    if definite < -1.5 { definite = max(total_cross, -2.0 - definite); }
    if definite >= 0.0 && (wraps || true) {
        let room = definite - total_cross;
        if room < 0.0 && s_safe(es, st, X_ALIGN_CONTENT) && (wraps || lines > 1) { if wrap_rev { cpos = room; } }
        else if lines == 1 && !wraps { extra = room; stretch_lines = true; }
        else if ac == W_NORMAL || ac == W_STRETCH { extra = max(0.0, room); stretch_lines = true; }
        else if ac == W_CENTER { cpos = room / 2.0; }
        else if ac == W_END || ac == W_FLEX_END { cpos = room; }
        else if ac == W_SPACE_BETWEEN && lines > 1 && room > 0.0 { cstep = room / ((lines - 1) as f64); }
        else if ac == W_SPACE_AROUND && room > 0.0 { cstep = room / (lines as f64); cpos = cstep / 2.0; }
        else if ac == W_SPACE_EVENLY && room > 0.0 { cstep = room / ((lines + 1) as f64); cpos = cstep; }
    }
    var cross = total_cross;
    if definite >= 0.0 { cross = definite; }
    let rtl = is_rtl(es, b);
    let way = FlexWay { row: row, back: rev != (row && rtl), rev: rev, flip: wrap_rev != (!row && rtl), wrap_rev: wrap_rev, cross: cross, cw: cw, def_main: def_main };
    // Round the cumulative allocation to layout units. Rounding each
    // gap separately can put a later item on the wrong side of a cut.
    let distribute = row && es.col_deep > 0 && lines > 1 && (extra > 0.0 || cstep > 0.0);
    if distribute { cpos = floor(cpos * 64.0) / 64.0; }
    var assigned = 0.0;
    let split = distribute && es.lane_h > 0.0 && !wrap_rev;
    var residue = 0.0;
    let gaps = wants_gaps(es, b);
    let lanes = es.gap_lines.len;
    var ln: i64 = 0;
    while ln < lines {
        let l = ln;
        let metrics = flex_line_cross(es, b, mark, end, l, row, first_strut);
        var lc = metrics.size;
        var step = cstep;
        if distribute {
            let ideal = if stretch_lines { extra / (lines as f64) } else { cstep };
            let through = round(((ln + 1) as f64) * ideal * 64.0) / 64.0;
            if stretch_lines { lc += through - assigned; }
            else { step = through - assigned; }
            assigned = through;
        } else if stretch_lines { if lines == 1 && !wraps { lc = lc + extra; } else { lc += extra / (lines as f64); } }
        flex_position(es, b, mark, end, l, way, avail, mgap, cpos, lc, ch, metrics, split, residue);
        if split { residue = lc - metrics.size + step - floor(cstep * 64.0) / 64.0; }
        if gaps { let at = if way.flip { cross - cpos - lc } else { cpos }; es.gap_lines.push(at); es.gap_lines.push(at + lc); }
        cpos += lc + xgap + step;
        ln += 1;
    }
    if gaps && lines > 0 { flex_gaps(es, b, mark, end, row, rev, wrap_rev, lanes, cw, max(ch, if row { cross } else { extent })); }
    es.gap_lines.resize(lanes);
    // A row shares break-before and break-after across its items.
    // The last item of each parallel column can also force a break
    // after the container. Keep those edges in visual order.
    if es.col_deep > 0 {
        for i in mark..end {
            let item = es.fx[i];
            let x = es.boxes[item.box];
            // Negative margins can put separate rows at the same
            // y. Retain the break's line while it is still known.
            if es.lane_h > 0.0 && !x.anon && lb_mt(es, x) < 0.0 && !wrap_rev &&
                (row || !rev) && s_auto(es, st, X_HEIGHT) && i > mark {
                let prev = es.fx[i - 1];
                let prior = es.boxes[prev.box];
                let forced = (!row || item.line != prev.line) &&
                    (es.styles[x.st].broken && says_column(es, x.st, "break-before", "-webkit-column-break-before", "break-before") ||
                    !prior.anon && es.styles[prior.st].broken && says_column(es, prior.st, "break-after", "-webkit-column-break-after", "break-after"));
                if forced || x.ext >= 0 {
                    let item_ext = bx_ext_at(es, item.box);
                    es.b_ext[item_ext].flex_margin_break = forced;
                }
            }
            if x.anon || !es.styles[x.st].broken { continue; }
            let ext = bx_ext_at(es, item.box);
            es.b_ext[ext].flex_before = row && item.line == (if wrap_rev { lines - 1 } else { 0 });
            es.b_ext[ext].flex_after = if row { item.line == (if wrap_rev { 0 } else { lines - 1 }) }
                else if rev { i == mark || es.fx[i - 1].line != item.line }
                else { i + 1 == end || es.fx[i + 1].line != item.line };
        }
    }
    // Record the final line assignment before discarding the flex
    // measurements. Re-layout replaces an earlier measurement.
    var collect = b == es.lane_root;
    if !collect && column_stack_after_block(es, b) {
        for i in mark..end {
            let item = es.boxes[es.fx[i].box];
            if !item.anon && es.styles[item.st].broken { collect = true; break; }
        }
    }
    if collect { es.flex_stacks.resize(es.stack_base); }
    if collect && es.lane_h != 0.0 && !row && lines > 1 && ch > 0.0 &&
        !has_collapse && !vertical_context(es, b) && vedge(es, b) == 0.0 &&
        bx_mt(es, b) == 0.0 && may_cut(es, b) {
        for i in mark..end {
            let k = if rev { end - 1 - (i - mark) } else { i };
            es.flex_stacks.push(FlexStack { box: es.fx[k].box as i32, line: es.fx[k].line as i32 });
        }
    }
    // Keep the visual block order after the temporary flex items go away.
    // Wrapped columns are parallel flows, not a single stack of items.
    if es.paginating && b < es.page_boxes.len { es.page_boxes[b].first_item = -1; }
    if es.paginating && (row || lines == 1) {
        while es.page_boxes.len <= b { es.page_boxes.push(PageBox {}); }
        var head: i64 = -1;
        let backward = if row { wrap_rev } else { rev };
        for i in mark..end {
            let k = if backward { i } else { end - 1 - (i - mark) };
            let f = es.fx[k];
            let item = f.box;
            while es.page_boxes.len <= item { es.page_boxes.push(PageBox {}); }
            es.page_boxes[item].next_item = head;
            es.page_boxes[item].line = if row { f.line } else { k };
            if !row {
                let x = es.boxes[item];
                es.page_boxes[item].start = x.y - lb_mt(es, x);
                es.page_boxes[item].end = x.y + x.h + lb_mb(es, x);
            }
            head = item;
        }
        es.page_boxes[b].first_item = head;
    }
    // A ratio-derived height still has an automatic content minimum.
    // On a single line, stretch may have reduced the hypothetical
    // heights, while definite item heights still contribute in full.
    var content_cross = max(0.0, cpos - xgap - cstep);
    if row && ch >= 0.0 && !es.boxes[b].anon && (layout_flags(es, st) & LF_NO_ASPECT) == 0 &&
        s_kw(es, st, X_HEIGHT) == W_AUTO {
        content_cross = if !wraps && lines == 1 { flex_line_cross(es, b, mark, end, 0, true, first_strut).size } else { total_cross };
    }
    if row && b == es.lane_root && es.lane_h >= 0.0 && ch < 0.0 && !has_collapse &&
        !wrap_rev && !vertical_context(es, b) && vedge(es, b) == 0.0 && bx_mt(es, b) == 0.0 && may_cut(es, b) {
        let depth = max(1.0, es.lane_h);
        if lines == 1 && content_cross > depth { content_cross += column_oversized_row(es, mark, end, depth, content_cross); }
        content_cross += column_flex_rows(es, b, mark, end, depth);
    }
    es.fx.resize(mark);
    if row { return content_cross; }
    if natural >= 0.0 { return natural; }
    return extent;
}
// min-height of b as a content height, or 0.
fn min_content_height(es: Es&, b: i64, cbh: f64 = -1.0) -> f64 {
    // The fieldset's minimum constrains the outer box. Its anonymous
    // flex container only receives a definite height.
    if control_container(es, b) && is_el(es, es.boxes[b].node, A_FIELDSET) { return 0.0; }
    let h = height_prop(es, b, X_MIN_HEIGHT, cbh);
    if h < 0.0 { return 0.0; }
    return max(0.0, h - vedge(es, b));
}
// `lane` is the width of one of several balanced columns, if that is known.
fn s_pct_part(es: const Es&, x: const LBox&, p: i64) -> bool { return !x.anon && s_pct(es, x.st, p); }
recursive fn flex_item(es: Es&, b: i64, c: i64, cw: f64, ch: f64, row: bool, lane: f64 = -1.0) {
    let x = es.boxes[c];
    let st = x.st;
    var grow = 0.0;
    var shrink = 1.0;
    var order = 0.0;
    var basis_auto = true;
    if !x.anon {
        grow = s_num(es, st, X_FLEX_GROW, 0.0);
        shrink = s_num(es, st, X_FLEX_SHRINK, 1.0);
        let bd = s_kw(es, es.boxes[b].st, X_DISPLAY);
        if bd == W_WEBKIT_BOX || bd == W_INLINE_WEBKIT_BOX { grow = max(0.0, s_num(es, st, X_BOX_FLEX, 0.0)); shrink = grow; }
        order = s_num(es, st, X_ORDER, 0.0);
        basis_auto = s_auto(es, st, X_FLEX_BASIS);
    }
    var f = FlexI { box: c, base: 0.0, main: 0.0, cross: 0.0, lo: 0.0, hi: 1.0e9, grow: grow, shrink: shrink, frozen: false, mm: 0.0, line: 0, order: order };
    if row {
        f.mm = lb_ml(es, x) + lb_mr(es, x);
        // A stretched item has a definite cross size even while measuring
        // a content-based flex basis. Descendants can resolve percentages.
        let sb = es.stretch_box;
        let sh = es.stretch_h;
        es.stretch_box = -1;
        let stretches = ch >= 0.0 && !x.anon && s_auto(es, st, X_HEIGHT) && !size_intrinsic(s_kw(es, st, X_HEIGHT)) && item_align(es, b, c) == W_STRETCH && s_kw(es, es.boxes[b].st, X_FLEX_WRAP) == W_NOWRAP && !margin_auto(es, c, X_MARGIN_TOP) && !margin_auto(es, c, X_MARGIN_BOTTOM);
        if stretches && x.kind != BX_REPL {
            es.stretch_box = c;
            es.stretch_h = ch - lb_mt(es, x) - lb_mb(es, x);
        }
        var base = -1.0;
        if !basis_auto { base = width_prop(es, c, X_FLEX_BASIS, cw); }
        else if !x.anon {
            let k = s_kw(es, st, X_FLEX_BASIS);
            if size_intrinsic(k) || k == W_STRETCH || k >= 0 && str_eq_ascii(es, k, "content") {
                let min_w, max_w = intrinsic_free(es, c);
                base = max_w;
                if k == W_MIN_CONTENT { base = min_w; }
                if k == W_FIT_CONTENT { base = min(max_w, max(min_w, cw - f.mm)); }
                if k == W_STRETCH { base = max(hedge(es, c), cw - f.mm); }
            }
        }
        var spec = width_prop(es, c, X_WIDTH, cw);
        if spec < 0.0 && !x.anon && cw >= 0.0 && fills_up(s_kw(es, st, X_WIDTH)) { spec = fill_width(es, c, cw); }
        if base < 0.0 && basis_auto && (x.anon || s_kw(es, st, X_FLEX_BASIS) == W_AUTO) { base = spec; if base < 0.0 { base = width_keyword(es, c, if cw < 0.0 { cw } else { fill_width(es, c, cw) }); } }
        let lo, hi = intrinsic(es, c);
        // A definite cross size supplies the content flex basis. Keep
        // the intrinsic minimum independent of the preferred width.
        var ratio_min = -1.0;
        if !x.anon && x.kind != BX_REPL && (layout_flags(es, st) & LF_NO_ASPECT) == 0 {
            let r, border = preferred_ratio(es, c);
            if r > 0.0 {
                var h = height_prop(es, c, X_HEIGHT, ch);
                if h < 0.0 && es.stretch_box == c { h = es.stretch_h; }
                let cm, _cx = intrinsic_content(es, c);
                ratio_min = cm + hedge(es, c);
                var transfer = -1.0;
                if h >= 0.0 {
                    transfer = ratio_inline(es, c, clamp_h(es, c, h, ch), r, border);
                    ratio_min = max(ratio_min, transfer);
                }
                let min_h = height_prop(es, c, X_MIN_HEIGHT, ch);
                let max_h = height_prop(es, c, X_MAX_HEIGHT, ch);
                if max_h >= 0.0 { ratio_min = min(ratio_min, ratio_inline(es, c, max_h, r, border)); }
                if min_h >= 0.0 { ratio_min = max(ratio_min, ratio_inline(es, c, min_h, r, border)); }
                if spec >= 0.0 { ratio_min = min(ratio_min, spec); }
                let k = s_kw(es, st, X_FLEX_BASIS);
                let content = k >= 0 && str_eq_ascii(es, k, "content");
                if content || base < 0.0 && basis_auto && k == W_AUTO {
                    if transfer >= 0.0 { base = transfer; }
                    else if max_h >= 0.0 { base = min(if base < 0.0 { hi } else { base }, ratio_inline(es, c, max_h, r, border)); }
                    if min_h >= 0.0 { base = max(if base < 0.0 { hi } else { base }, ratio_inline(es, c, min_h, r, border)); }
                }
            }
        }
        es.stretch_box = sb;
        es.stretch_h = sh;
        // A picture stretched to a definite height takes its width from that.
        var stretch_min = -1.0;
        if stretches && x.kind == BX_REPL && spec < 0.0 && base < 0.0 {
            let r, border = preferred_ratio(es, c);
            if r > 0.0 {
                base = ratio_inline(es, c, clamp_h(es, c, ch - lb_mt(es, x) - lb_mb(es, x), ch), r, border);
                stretch_min = base;
            }
        }
        if base < 0.0 && x.kind == BX_REPL { base = replaced_width(es, c, cw); }
        if base < 0.0 { base = hi; }
        f.base = base;
        var mn = width_prop(es, c, X_MIN_WIDTH, cw);
        if mn < 0.0 && !x.anon { let k = s_kw(es, st, X_MIN_WIDTH); if size_intrinsic(k) && !(x.kind == BX_REPL && ratio_only(es, c)) { mn = width_limit(es, c, k, cw); } else if fills_up(k) { mn = if cw >= 0.0 { fill_width(es, c, cw) } else { hedge(es, c) }; } }
        if mn >= 0.0 { f.lo = mn; }
        else if stretch_min >= 0.0 && !scrolls(es, c, X_OVERFLOW_X) { f.lo = stretch_min; }
        else if ratio_min >= 0.0 && !scrolls(es, c, X_OVERFLOW_X) { f.lo = ratio_min; }
        else if !scrolls(es, c, X_OVERFLOW_X) { f.lo = lo; if spec >= 0.0 { f.lo = spec; if x.kind == BX_REPL { f.lo = min(spec, replaced_least(es, c, ch)); } else { let cm, cx = intrinsic_content(es, c); let _x = cx; f.lo = min(cm + hedge(es, c), spec); } } }
        else { f.lo = hedge(es, c); }
        if mn < 0.0 && s_pct_part(es, x, X_WIDTH) && compressible(es, c) { f.lo = max(hedge(es, c), width_prop(es, c, X_WIDTH, 0.0)); }
        var mx = width_prop(es, c, X_MAX_WIDTH, cw);
        if mx < 0.0 && !x.anon { let k = s_kw(es, st, X_MAX_WIDTH); if size_intrinsic(k) && !(x.kind == BX_REPL && ratio_only(es, c)) { mx = width_limit(es, c, k, cw); } else if fills_up(k) && cw >= 0.0 { mx = fill_width(es, c, cw); } }
        if mx >= 0.0 { f.hi = max(mx, 0.0); if mn < 0.0 { f.lo = min(f.lo, mx); } }
        if x.kind == BX_TABLE && !vertical_context(es, c) { f.lo = max(f.lo, table_least(es, c)); f.hi = max(f.hi, f.lo); }
    } else {
        f.mm = lb_mt(es, x) + lb_mb(es, x);
        let a = item_align(es, b, c);
        let room = if lane >= 0.0 { lane } else { cw };
        var w = width_prop(es, c, X_WIDTH, cw);
        if w < 0.0 { w = width_keyword(es, c, room - lb_ml(es, x) - lb_mr(es, x)); }
        if w < 0.0 && x.kind == BX_REPL && (a != W_STRETCH || ratio_only(es, c) && (margin_auto(es, c, X_MARGIN_LEFT) || margin_auto(es, c, X_MARGIN_RIGHT))) { w = replaced_width(es, c, cw); }
        if w < 0.0 {
            if a == W_STRETCH && s_kw(es, es.boxes[b].st, X_FLEX_WRAP) == W_NOWRAP && !margin_auto(es, c, X_MARGIN_LEFT) && !margin_auto(es, c, X_MARGIN_RIGHT) { w = cw - lb_ml(es, x) - lb_mr(es, x); }
            else if !x.anon && x.kind != BX_REPL && (layout_flags(es, st) & LF_NO_ASPECT) == 0 && s_kw(es, st, X_HEIGHT) == W_AUTO {
                // In the content flex basis calculation the main-axis
                // minimum must not feed back into the fit-content width.
                let lo, hi = intrinsic_content(es, c);
                w = min(hi + hedge(es, c), max(lo + hedge(es, c), room - lb_ml(es, x) - lb_mr(es, x)));
            }
            else { let lo, hi = intrinsic(es, c); w = min(hi, max(lo, room - lb_ml(es, x) - lb_mr(es, x))); }
        }
        w = clamp_w(es, c, w, cw);
        if x.kind == BX_TABLE && !vertical_context(es, c) { w = max(w, table_least(es, c)); }
        f.cross = w;
        var base = -1.0;
        if !basis_auto { base = height_prop(es, c, X_FLEX_BASIS, ch); }
        let spec = height_prop(es, c, X_HEIGHT, ch);
        var measure = false;
        var deferred = false;
        if !x.anon && base < 0.0 {
            let v = sv(es, st, X_FLEX_BASIS);
            let k = s_kw(es, st, X_FLEX_BASIS);
            deferred = v.k == CV_SIZE && (size_intrinsic(v.b as i64) || v.b == W_AUTO as f64);
            measure = deferred && v.b != W_AUTO as f64 || size_intrinsic(k) || k >= 0 && str_eq_ascii(es, k, "content");
        }
        // A percentage of a height that isn't known stands for the content.
        // A calculation from `auto` starts at the height.
        let calculated = deferred && sv(es, st, X_FLEX_BASIS).b == W_AUTO as f64;
        let lost = !basis_auto && base < 0.0 && !calculated;
        let max_content = !x.anon && size_intrinsic(s_kw(es, st, X_MAX_HEIGHT));
        if lost || max_content || base < 0.0 && spec < 0.0 && !x.anon && sv(es, st, X_HEIGHT).k != CV_SIZE { measure = true; }
        if base < 0.0 && !lost && (!measure || spec >= 0.0 && !deferred && s_kw(es, st, X_FLEX_BASIS) == W_AUTO) { base = spec; }
        let auto_min = !x.anon && sv(es, st, X_MIN_HEIGHT).k == CV_SIZE && sv(es, st, X_MIN_HEIGHT).b == W_AUTO as f64;
        let visible = !scrolls(es, c, X_OVERFLOW_Y);
        // The automatic minimum is capped by the specified size, so a
        // definite preferred height cannot stand in for the content.
        // Even an inflexible item needs a content measurement when
        // the specified height exceeds its basis. Do not resolve the
        // minimum against percentage children at the specified height.
        let min_kw = s_kw(es, st, X_MIN_HEIGHT);
        if auto_min || spec >= 0.0 && visible && !x.anon && (shrink > 0.0 || base < spec) &&
            (min_kw == W_AUTO || size_intrinsic(min_kw)) { measure = true; }
        let ratio_item = !x.anon && x.kind != BX_REPL && (layout_flags(es, st) & LF_NO_ASPECT) == 0;
        if ratio_item && base < 0.0 { measure = true; }
        lay(es, c, w, if measure { MEASURE_CONTENT } else { -1.0 }, ch);
        var natural = es.boxes[c].h;
        if ratio_item && (layout_flags(es, st) & LF_NO_CLAMP_W) == 0 {
            let r, border = preferred_ratio(es, c);
            if r > 0.0 {
                let max_w = width_prop(es, c, X_MAX_WIDTH, cw);
                let min_w = width_prop(es, c, X_MIN_WIDTH, cw);
                if max_w >= 0.0 { natural = min(natural, ratio_block(es, c, max_w, r, border)); }
                if min_w >= 0.0 { natural = max(natural, ratio_block(es, c, min_w, r, border)); }
            }
        }
        if base < 0.0 { base = natural; }
        if deferred { base = sized_box(es, c, sv(es, st, X_FLEX_BASIS), base, vedge(es, c), ch); }
        f.base = base;
        let mn = height_prop(es, c, X_MIN_HEIGHT, ch);
        if auto_min {
            var minimum = if visible { natural } else { vedge(es, c) };
            if spec >= 0.0 { minimum = min(minimum, spec); }
            f.lo = sized_box(es, c, sv(es, st, X_MIN_HEIGHT), minimum, vedge(es, c), ch);
        } else if mn >= 0.0 { f.lo = mn; }
        else if !x.anon && (s_pct(es, st, X_MIN_HEIGHT) || fills_up(min_kw)) { f.lo = vedge(es, c); }
        else if visible {
            // The preferred height caps the automatic content minimum
            // independently of whether the flex basis is definite.
            f.lo = if spec >= 0.0 { min(natural, spec) } else if x.kind == BX_REPL && aspect_of(es, c) > 0.0 && ratio_only(es, c) { vedge(es, c) } else { natural };
            // The orthogonal inline size is still measured at its
            // specified height, rather than as an intrinsic block.
            if !basis_auto && spec >= 0.0 && vertical_context(es, c) { f.lo = min(f.lo, base); }
        }
        if !x.anon && size_intrinsic(min_kw) { f.lo = natural; }
        else if mn < 0.0 && s_pct_part(es, x, X_HEIGHT) && compressible(es, c) { f.lo = max(vedge(es, c), height_prop(es, c, X_HEIGHT, 0.0)); }
        var mx = height_prop(es, c, X_MAX_HEIGHT, ch);
        if max_content { mx = natural; }
        if mx >= 0.0 { f.hi = mx; if mn < 0.0 { f.lo = min(f.lo, mx); } }
    }
    // A minimum beats a maximum.
    f.hi = max(f.hi, f.lo);
    es.fx.push(f);
}
// Controls that aren't buttons can shrink below a width or height that is a
// percentage: only its fixed part counts for their automatic minimum.
fn compressible(es: const Es&, b: i64) -> bool {
    if es.boxes[b].anon { return false; }
    let n = es.boxes[b].node;
    if is_el(es, n, A_SELECT) || is_el(es, n, A_TEXTAREA) { return true; }
    return is_el(es, n, A_INPUT_TAG) && !input_type_is(es, n, "button") && !input_type_is(es, n, "submit") && !input_type_is(es, n, "reset") && !input_type_is(es, n, "image");
}
// How a flex container lays its items out: along rows; from the end of the
// main axis; in the reverse direction; with its cross axis, `cross` long,
// turned around, by wrap-reverse or otherwise.
struct FlexWay { row: bool, back: bool, rev: bool, flip: bool, wrap_rev: bool, cross: f64, cw: f64, def_main: bool = false }
// Is a keyword kept from overflowing?
fn s_safe(es: const Es&, st: i64, p: i64) -> bool { let v = sv(es, st, p); return v.k == CV_KW && v.a == 1.0; }
fn item_safe(es: const Es&, b: i64, c: i64) -> bool {
    if !es.boxes[c].anon && s_kw(es, es.boxes[c].st, X_ALIGN_SELF) != W_AUTO { return s_safe(es, es.boxes[c].st, X_ALIGN_SELF); }
    return s_safe(es, es.boxes[b].st, X_ALIGN_ITEMS);
}
// Resolve the main sizes of line l; returns the line's main extent.
fn flex_resolve(es: Es&, mark: i64, end: i64, l: i64, avail: f64, gap: f64) -> f64 {
    var n: i64 = 0;
    var sum = 0.0;
    var fixed = 0.0;
    for k in mark..end {
        if es.fx[k].line != l { continue; }
        n += 1;
        let f = es.fx[k];
        sum += min(max(f.base, f.lo), f.hi) + f.mm;
        fixed += f.mm;
    }
    if n == 0 { return 0.0; }
    let gaps = gap * ((n - 1) as f64);
    let growing = avail >= 0.0 && sum + gaps < avail;
    for k in mark..end {
        if es.fx[k].line != l { continue; }
        let f = es.fx[k];
        let hyp = min(max(f.base, f.lo), f.hi);
        es.fx[k].main = hyp;
        var fr = avail < 0.0;
        if growing && (f.grow == 0.0 || f.base > hyp) { fr = true; }
        if !growing && (f.shrink == 0.0 || f.base < hyp) { fr = true; }
        es.fx[k].frozen = fr;
    }
    var rounds: i64 = 0;
    var first_free = 0.0;
    while avail >= 0.0 && rounds < 50 {
        rounds += 1;
        var free = avail - gaps;
        var factor = 0.0;
        var factors = 0.0;
        var live: i64 = 0;
        for k in mark..end {
            if es.fx[k].line != l { continue; }
            let f = es.fx[k];
            if f.frozen { free -= f.main + f.mm; }
            else { free -= f.base + f.mm; live += 1; if growing { factor += f.grow; factors += f.grow; } else { factor += f.shrink * f.base; factors += f.shrink; } }
        }
        if live == 0 { break; }
        if rounds == 1 { first_free = free; }
        // Factors that add up to less than 1 share out only that much of it.
        if factors < 1.0 && factors > 0.0 && abs_f(first_free * factors) < abs_f(free) { free = first_free * factors; }
        var viol = 0.0;
        for k in mark..end {
            if es.fx[k].line != l || es.fx[k].frozen { continue; }
            let f = es.fx[k];
            var m = f.base;
            if factor > 0.0 {
                if growing && free > 0.0 { m = f.base + free * f.grow / factor; }
                else if !growing && free < 0.0 { m = f.base + free * f.shrink * f.base / factor; }
            }
            let cl = max(min(m, f.hi), f.lo);
            es.fx[k].main = cl;
            viol += cl - m;
        }
        var any = false;
        for k in mark..end {
            if es.fx[k].line != l || es.fx[k].frozen { continue; }
            let f = es.fx[k];
            var m = f.base;
            if factor > 0.0 {
                if growing && free > 0.0 { m = f.base + free * f.grow / factor; }
                else if !growing && free < 0.0 { m = f.base + free * f.shrink * f.base / factor; }
            }
            let diff = f.main - m;
            if abs_f(viol) < 0.0001 || (viol > 0.0 && diff > 0.0) || (viol < 0.0 && diff < 0.0) { es.fx[k].frozen = true; any = true; }
        }
        if !any { break; }
    }
    var total = gaps;
    for k in mark..end {
        if es.fx[k].line != l { continue; }
        // Resolve shrinkage before rounding fragment boundaries. Keep
        // min/max constraints even when the limit is fractional.
        if !growing && avail >= 0.0 && es.col_deep > 0 && es.fx[k].main < es.fx[k].base {
            let item = es.fx[k];
            es.fx[k].main = max(item.lo, min(item.hi, round(item.main * 64.0) / 64.0));
        }
        total += es.fx[k].main + es.fx[k].mm;
    }
    let _x = fixed;
    return total;
}
// A flex item without a line synthesizes a baseline from its border
// box. The container's writing mode decides which edge, or the center.
fn flex_row_baseline(es: const Es&, b: i64, c: i64, last: bool) -> f64 {
    let line = if last { bx_b1(es, c) } else { bx_b0(es, c) };
    if line >= 0.0 && (es.boxes[c].kind != BX_REPL || es.boxes[c].anon || contained(es, es.boxes[c].st) & HOLD_LAYOUT == 0) { return line; }
    return es.boxes[c].h * grid_baseline_fraction(es, b, true);
}
// Baseline groups at each edge need room on both sides of their shared
// line. Use the same distances when sizing the line and placing its items.
struct FlexCross { size: f64, up: f64, dn: f64, up1: f64, dn1: f64 }
fn flex_line_cross(es: const Es&, b: i64, mark: i64, end: i64, l: i64, row: bool, first_strut: f64 = 0.0) -> FlexCross {
    var m = if l == 0 { first_strut } else { 0.0 };
    var has_first = false;
    var has_last = false;
    var up = 0.0;
    var dn = 0.0;
    var up1 = 0.0;
    var dn1 = 0.0;
    for k in mark..end {
        let f = es.fx[k];
        if f.line != l { continue; }
        m = max(m, f.strut);
        let x = es.boxes[f.box];
        if row {
            let al = item_align(es, b, f.box);
            let ca = margin_auto(es, f.box, X_MARGIN_TOP) || margin_auto(es, f.box, X_MARGIN_BOTTOM);
            if !ca && (al == W_BASELINE || al == W_LAST_BASELINE) {
                let last = al == W_LAST_BASELINE;
                let line = flex_row_baseline(es, b, f.box, last);
                let before = lb_mt(es, x) + line;
                let after = x.h - line + lb_mb(es, x);
                // Opposite block flows share the baseline on the other
                // edge. Allow a line outside the item to have a negative
                // descent without growing the size of a single item.
                if last != grid_reverse(es, f.box, true) {
                    if !has_last || before > up1 { up1 = before; }
                    if !has_last || after > dn1 { dn1 = after; }
                    has_last = true;
                } else {
                    if !has_first || before > up { up = before; }
                    if !has_first || after > dn { dn = after; }
                    has_first = true;
                }
            }
            else { m = max(m, x.h + lb_mt(es, x) + lb_mb(es, x)); }
        } else if f.column_group {
            let before = f.column_line + lb_ml(es, x);
            let after = x.w - f.column_line + lb_mr(es, x);
            if f.column_end { up1 = max(up1, before); dn1 = max(dn1, after); }
            else { up = max(up, before); dn = max(dn, after); }
        } else { m = max(m, f.cross + lb_ml(es, x) + lb_mr(es, x)); }
    }
    return FlexCross { size: max(m, max(up + dn, up1 + dn1)), up: up, dn: dn, up1: up1, dn1: dn1 };
}
recursive fn flex_position(es: Es&, b: i64, mark: i64, end: i64, l: i64, way: FlexWay, avail: f64, gap: f64, cpos: f64, lc: f64, ch: f64, metrics: FlexCross, split: bool, residue: f64) {
    let st = es.boxes[b].st;
    let row = way.row;
    var n: i64 = 0;
    var used = 0.0;
    var autos: i64 = 0;
    let up = metrics.up;
    let dn = metrics.dn;
    let end_dn = metrics.dn1;
    for k in mark..end {
        let f = es.fx[k];
        if f.line != l { continue; }
        n += 1;
        used += f.main + f.mm;
        let x = es.boxes[f.box];
        if row {
            if margin_auto(es, f.box, X_MARGIN_LEFT) { autos += 1; }
            if margin_auto(es, f.box, X_MARGIN_RIGHT) { autos += 1; }
        }
        else { if margin_auto(es, f.box, X_MARGIN_TOP) { autos += 1; } if margin_auto(es, f.box, X_MARGIN_BOTTOM) { autos += 1; } }
    }
    if n == 0 { return; }
    used += gap * ((n - 1) as f64);
    var free = avail - used;
    // positions from the start of the main axis
    var pos = 0.0;
    var step = 0.0;
    var each = 0.0;
    if autos > 0 && free > 0.0 { each = free / (autos as f64); free = 0.0; }
    else {
        var jc = s_kw(es, st, X_JUSTIFY_CONTENT);
        if jc == W_LEFT { if row && way.back != way.rev { jc = W_END; } else { jc = W_START; } }
        else if jc == W_RIGHT { if row && way.back == way.rev { jc = W_END; } else { jc = W_START; } }
        if free < 0.0 && s_safe(es, st, X_JUSTIFY_CONTENT) { jc = W_START; }
        if jc == W_CENTER { pos = free / 2.0; }
        else if jc == W_FLEX_END || jc == W_END && !way.rev || jc == W_START && way.rev { pos = free; }
        else if jc == W_SPACE_BETWEEN && n > 1 && free > 0.0 { step = free / ((n - 1) as f64); }
        else if jc == W_SPACE_AROUND && free > 0.0 { step = free / (n as f64); pos = step / 2.0; }
        else if jc == W_SPACE_EVENLY && free > 0.0 { step = free / ((n + 1) as f64); pos = step; }
    }
    let px = inline_origin(es, b);
    let py = bx_bt(es, b) + bx_pt(es, b);
    let distribute = !row && es.col_deep > 0 && step > 0.0;
    if distribute { pos = floor(pos * 64.0) / 64.0; }
    var assigned = 0.0;
    var placed: i64 = 0;
    // Export both edges of a single line. With wrapping, the first and
    // last lines can belong to opposite ends of the placement order.
    let last_line = es.fx[end - 1].line;
    let first = l == (if way.wrap_rev { last_line } else { 0 });
    let last = l == (if way.wrap_rev { 0 } else { last_line });
    var first_item: i64 = -1;
    var last_item: i64 = -1;
    var first_group: i64 = -1;
    var last_group: i64 = -1;
    for k in mark..end {
        let f = es.fx[k];
        if f.line != l { continue; }
        let c = f.box;
        var x = es.boxes[c];
        var al = item_align(es, b, c);
        var m0 = X_MARGIN_LEFT;
        var m1 = X_MARGIN_RIGHT;
        var o0 = X_MARGIN_TOP;
        var o1 = X_MARGIN_BOTTOM;
        if !row { m0 = X_MARGIN_TOP; m1 = X_MARGIN_BOTTOM; o0 = X_MARGIN_LEFT; o1 = X_MARGIN_RIGHT; }
        let ma0 = margin_auto(es, c, m0);
        let ma1 = margin_auto(es, c, m1);
        var ca0 = margin_auto(es, c, o0);
        var ca1 = margin_auto(es, c, o1);
        // along the main axis
        if way.back && ma1 || !way.back && ma0 { pos += each; }
        var mp = 0.0;
        var mb = lb_mr(es, x);
        var mt = lb_ml(es, x);
        if !row { mb = lb_mb(es, x); mt = lb_mt(es, x); }
        if way.back { mp = avail - pos - mb - f.main; } else { mp = pos + mt; }
        pos += f.main + f.mm;
        if way.back && ma0 || !way.back && ma1 { pos += each; }
        // across it, from the side its lines start at
        if row && al == W_STRETCH && !ca0 && !ca1 && (x.anon || s_auto(es, x.st, X_HEIGHT) && !size_intrinsic(s_kw(es, x.st, X_HEIGHT))) {
            var want = clamp_h(es, c, lc - lb_mt(es, x) - lb_mb(es, x), ch);
            if want > x.h && !x.anon && x.kind != BX_REPL && size_intrinsic(s_kw(es, x.st, X_MAX_HEIGHT)) { want = x.h; }
            if abs_f(want - x.h) > 0.001 || x.pct { lay(es, c, f.main, want, ch); x = es.boxes[c]; }
            es.boxes[c].known = 1;
        }
        if !row {
            let kn: u8 = if way.def_main || flex_ratio_height(es, b, c) { 1 } else if height_prop(es, c, X_HEIGHT, ch) < 0.0 && (x.anon || height_prop(es, c, X_FLEX_BASIS, ch) < 0.0) { 2 } else { 0 };
            es.boxes[c].known = kn;
        }
        if !row && al == W_STRETCH && !ca0 && !ca1 && (x.anon || s_kw(es, x.st, X_WIDTH) == W_AUTO) && x.kind != BX_REPL {
            let want = clamp_w(es, c, lc - lb_ml(es, x) - lb_mr(es, x), way.cw);
            if abs_f(want - x.w) > 0.001 { lay(es, c, want, f.main, ch); x = es.boxes[c]; }
        }
        if !x.anon && fills_axis(es, x.st, if row { X_HEIGHT } else { X_WIDTH }) {
            let box = es.fill_box;
            let fw = es.fill_w;
            let fh = es.fill_h;
            es.fill_box = c;
            es.fill_w = if row { x.w } else { lc - lb_ml(es, x) - lb_mr(es, x) };
            es.fill_h = if row { lc - lb_mt(es, x) - lb_mb(es, x) } else { x.h };
            if row {
                var want = height_prop(es, c, X_HEIGHT, max(0.0, ch));
                if want < 0.0 { want = x.h; }
                want = clamp_h(es, c, want, max(0.0, ch));
                if abs_f(want - x.h) > 0.001 { lay(es, c, f.main, want, ch); }
                es.boxes[c].known = 1;
            } else {
                var want = width_prop(es, c, X_WIDTH, way.cw);
                if want < 0.0 { want = width_keyword(es, c, es.fill_w); }
                if want < 0.0 { want = x.w; }
                want = clamp_w(es, c, want, way.cw);
                if abs_f(want - x.w) > 0.001 { lay(es, c, want, f.main, ch); }
            }
            x = es.boxes[c];
            es.fill_box = box;
            es.fill_w = fw;
            es.fill_h = fh;
        }
        var c0 = lb_mt(es, x);
        var c1 = lb_mb(es, x);
        var size = es.boxes[c].h;
        if !row { c0 = lb_ml(es, x); c1 = lb_mr(es, x); size = x.w; }
        if way.flip { let t = c0; c0 = c1; c1 = t; let u = ca0; ca0 = ca1; ca1 = u; }
        let room = lc - size - c0 - c1;
        if !row && (al == W_SELF_START || al == W_SELF_END) && !x.anon && is_rtl(es, c) != is_rtl(es, b) { if al == W_SELF_START { al = W_END; } else { al = W_START; } }
        if room < 0.0 && item_safe(es, b, c) { al = W_START; }
        if way.wrap_rev { if al == W_START || al == W_SELF_START { al = W_END; } else if al == W_END || al == W_SELF_END { al = W_START; } }
        var cp = cpos + c0;
        if ca0 && ca1 { cp += max(0.0, room / 2.0); }
        else if ca0 { cp += max(0.0, room); }
        else if ca1 { cp += 0.0; }
        else if al == W_CENTER { cp += if row && es.col_deep > 0 { floor(room * 32.0) / 64.0 } else { room / 2.0 }; }
        else if al == W_FLEX_END || al == W_END || al == W_SELF_END { cp += room; }
        else if !row && f.column_group && (al == W_BASELINE || al == W_LAST_BASELINE) {
            // Wrapping reverses the group's anchor without reflecting
            // the text itself. Convert the physical offset to line order.
            let left = if f.column_end { metrics.up1 } else { metrics.up };
            let right = if f.column_end { metrics.dn1 } else { metrics.dn };
            let anchor = if f.column_end != way.wrap_rev { lc - right } else { left };
            let offset = anchor - f.column_line;
            cp = cpos + (if way.flip { lc - offset - size } else { offset });
        }
        else if row && (al == W_BASELINE || al == W_LAST_BASELINE) {
            let at_last = (al == W_LAST_BASELINE) != grid_reverse(es, c, true);
            let line = flex_row_baseline(es, b, c, al == W_LAST_BASELINE);
            let above = if at_last { metrics.up1 } else { up };
            let below = if at_last { end_dn } else { dn };
            let anchor = if at_last != way.flip { lc - below } else { above };
            let offset = anchor - line;
            cp = cpos + (if way.flip { lc - offset - size } else { offset });
        }
        if way.flip { cp = way.cross - cp - size; }
        if es.col_deep > 0 && !x.anon && (es.boxes[c].ext >= 0 ||
                split && (cp != cpos || es.styles[x.st].broken)) {
            let ext = bx_ext_at(es, c);
            es.b_ext[ext].flex_offset = if split { (cp - cpos) as f32 } else { 0.0 };
            es.b_ext[ext].flex_carry = 0.0;
            es.b_ext[ext].flex_blank = if split { residue as f32 } else { 0.0 };
        }
        if es.paginating && row {
            while es.page_boxes.len <= c { es.page_boxes.push(PageBox {}); }
            let start = py + (if way.flip { way.cross - cpos - lc } else { cpos });
            es.page_boxes[c].start = start;
            es.page_boxes[c].end = start + lc;
        }
        if row { es.boxes[c].x = px + mp; es.boxes[c].y = py + cp; }
        else { es.boxes[c].x = px + cp; es.boxes[c].y = py + mp; }
        if first || last {
            if first_item < 0 || way.rev { first_item = c; }
            if last_item < 0 || !way.rev { last_item = c; }
            if row && !ca0 && !ca1 {
                if al == W_BASELINE { first_group = c; }
                if al == W_LAST_BASELINE { last_group = c; }
            }
        }
        if distribute {
            placed += 1;
            let through = round((placed as f64) * step * 64.0) / 64.0;
            pos += gap + through - assigned;
            assigned = through;
        } else { pos += gap + step; }
    }
    // A shared baseline takes precedence over an edge item's baseline.
    if first {
        let c = if first_group >= 0 { first_group } else if last_group >= 0 { last_group } else { first_item };
        let line = flex_row_baseline(es, b, c, first_group < 0 && last_group >= 0);
        bx_set_b0(es, b, es.boxes[c].y + line);
    }
    if last {
        let c = if last_group >= 0 { last_group } else if first_group >= 0 { first_group } else { last_item };
        let line = flex_row_baseline(es, b, c, last_group >= 0 || first_group < 0);
        bx_set_b1(es, b, es.boxes[c].y + line);
    }
}
