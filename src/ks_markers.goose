// What a scroll container shows of itself: its ::scroll-button()s, its
// ::scroll-marker-group, and in that the ::scroll-marker of what it scrolls to.
// Each is a node of its own, listed by the element it belongs to.
import ks_css;
import ks_sel;
import ks_layout;
import ks_place;

// What a ::scroll-button() is asked for, as pages write it. A button itself
// has one of the four logical directions, in the order they are shown in.
const WAY_UP: i64 = 0;
const WAY_DOWN: i64 = 1;
const WAY_LEFT: i64 = 2;
const WAY_RIGHT: i64 = 3;
const WAY_BLOCK_START: i64 = 4;
const WAY_INLINE_START: i64 = 5;
const WAY_INLINE_END: i64 = 6;
const WAY_BLOCK_END: i64 = 7;
// What is kept about a marker, a link that acts as one, or a button.
const MARK_BEFORE: i64 = 1;
const MARK_CURRENT: i64 = 2;
const MARK_AFTER: i64 = 3;
const MARK_DISABLED: i64 = 4;
// Kept about a body with a group: is its overflow that of the viewport?
const BODY_GIVES: i64 = 5;
const BODY_KEEPS: i64 = 6;

fn is_part(es: const Es&, n: i64) -> bool { return es.nodes[n].ns <= NS_MARKERS && es.nodes[n].ns >= NS_COLUMN; }
fn nd_parts(es: const Es&, n: i64) -> i64 { let x = es.nodes[n].ext; if x < 0 { return -1; } return es.node_ext[x].parts; }
fn nd_side(es: const Es&, n: i64) -> i64 { let x = es.nodes[n].ext; if x < 0 { return 0; } return es.node_ext[x].side; }
fn nd_mark(es: const Es&, n: i64) -> i64 { let x = es.nodes[n].ext; if x < 0 { return 0; } return es.node_ext[x].mark as i64; }
fn part_shown(es: const Es&, part: i64) -> bool { let x = es.nodes[part].ext; return x >= 0 && es.node_ext[x].on; }
// The part of element n of that kind and side, or -1.
fn part_of(es: const Es&, n: i64, ns: i64, side: i64) -> i64 {
    var p = nd_parts(es, n);
    while p >= 0 && !(es.nodes[p].ns == ns && nd_side(es, p) == side) { p = nd_parts(es, p); }
    return p;
}
fn part_name(es: Es&, ns: i64) -> i64 {
    if ns == NS_MARKERS { return atom(es, "scroll-marker-group"); }
    if ns == NS_BUTTON { return atom(es, "scroll-button"); }
    if ns == NS_COLUMN { return atom(es, "column::scroll-marker"); }
    return atom(es, "scroll-marker");
}
// Show or hide a part, which is made the first time.
fn part_set(es: Es&, n: i64, ns: i32, side: i64, on: bool) {
    let part = part_of(es, n, ns, side);
    if part >= 0 { part_show(es, part, on); } else if on { part_add(es, n, ns, side); }
}
fn part_add(es: Es&, n: i64, ns: i32, side: i64) {
    let part = own_node(es, n, part_name(es, ns), ns);
    let x = nd_ext_at(es, part);
    es.node_ext[x].side = side as! i32;
    if ns == NS_BUTTON { es.node_ext[x].mark = MARK_DISABLED as! i8; }
    // The group is the first: the markers for columns are laid out in it.
    var before = n;
    let first = nd_parts(es, n);
    if first >= 0 && es.nodes[first].ns == NS_MARKERS { before = first; }
    let y = nd_ext_at(es, before);
    es.node_ext[x].parts = es.node_ext[y].parts;
    es.node_ext[y].parts = part as i32;
    part_show(es, part, true);
}
fn part_show(es: Es&, part: i64, on: bool) {
    let x = nd_ext_at(es, part);
    if es.node_ext[x].on == on { return; }
    es.node_ext[x].on = on;
    es.layout_struct_dirty = true;
    if !on { es.nodes[part].style = -1; es.nodes[part].box = -1; }
    if es.nodes[part].ns == NS_MARKERS { es.part_list.push(part); }
}
// None of the markers in groups that came or went is current any more.
fn groups_changed(es: Es&) {
    let end = es.part_list.len;
    if end == 0 { return; }
    for i in end { markers_reset(es, es.part_list[i]); }
    es.part_list.resize(0, 0);
}
fn markers_reset(es: Es&, g: i64) {
    let n = es.nodes[g].parent as i64;
    var c = n;
    while c >= 0 {
        let m = part_of(es, c, NS_MARKER, 0);
        if m >= 0 && nd_mark(es, m) != 0 {
            es.node_ext[es.nodes[m].ext].mark = 0;
            if es.nodes[m].style >= 0 { style_element(es, m); }
        }
        c = node_next(es, c, n);
    }
}
// Does a page's rule ask for a part of n?
fn part_asked(es: Es&, n: i64, name: i64, side: i64) -> bool {
    es.mlist.clear(); es.mkeys.clear(); es.mroots.clear(); es.mhosts.clear();
    es.part_owner = n; es.part_side = side; es.part_ask = true;
    css_match_collect(es, n, name);
    es.part_ask = false; es.part_owner = -1; es.part_side = -1;
    var asked = false;
    for m in es.mlist { if es.act[m].origin != 0 { asked = true; } }
    es.mlist.clear(); es.mkeys.clear(); es.mroots.clear(); es.mhosts.clear();
    return asked;
}
// Is n a body whose overflow is that of the viewport?
fn to_viewport(es: const Es&, n: i64) -> bool {
    if es.nodes[n].name != A_BODY || es.nodes[n].ns != 0 { return false; }
    let root = es.nodes[n].parent as i64;
    if root < 0 || es.nodes[root].parent < 0 || es.nodes[es.nodes[root].parent].kind != NK_DOCUMENT || es.nodes[root].style < 0 { return false; }
    var c = es.nodes[root].first as i64;
    while c >= 0 && !(es.nodes[c].name == A_BODY && es.nodes[c].ns == 0) { c = es.nodes[c].next; }
    let st = es.nodes[root].style as i64;
    return c == n && s_kw(es, st, X_OVERFLOW_Y) == W_VISIBLE && s_kw(es, st, X_OVERFLOW_X) == W_VISIBLE && !root_contained(es, st, es.nodes[n].style);
}
// The root and what comes before a body bear on whether the body scrolls. Did
// that change since the body got its style?
fn bodies_moved(es: const Es&) -> bool {
    let root = doc_element(es);
    if root < 0 { return false; }
    var c = es.nodes[root].first as i64;
    while c >= 0 {
        if es.nodes[c].name == A_BODY && es.nodes[c].style >= 0 && nd_mark(es, c) != 0 && (nd_mark(es, c) == BODY_GIVES) != to_viewport(es, c) { return true; }
        c = es.nodes[c].next;
    }
    return false;
}
fn scrolls_itself(es: const Es&, n: i64, st: i64) -> bool {
    let p = es.nodes[n].parent as i64;
    if p >= 0 && es.nodes[p].kind == NK_DOCUMENT { return true; }
    if to_viewport(es, n) { return false; }
    let d = s_kw(es, st, X_DISPLAY);
    if d == W_INLINE || d == W_CONTENTS || d == W_NONE { return false; }
    let x = s_kw(es, st, X_OVERFLOW_X);
    return x != W_VISIBLE && x != W_CLIP;
}
// Decide which parts element n, that just got style st, shows.
fn parts_make(es: Es&, n: i64, st: i64) {
    // An element whose links act as markers is noted in the same place.
    let links, _own = kept_of(es, st, "scroll-target-group", "", "", false);
    let linked = links >= 0 && str_eq_ascii(es, links, "auto");
    if linked || es.nodes[n].ext >= 0 { let x = nd_ext_at(es, n); es.node_ext[x].on = linked; }
    let has = nd_parts(es, n) >= 0;
    var group = false;
    var after = false;
    let said, _which = kept_of(es, st, "scroll-marker-group", "", "", false);
    if said >= 0 && es.nodes[n].name == A_BODY { let x = nd_ext_at(es, n); es.node_ext[x].mark = (if to_viewport(es, n) { BODY_GIVES } else { BODY_KEEPS }) as! i8; }
    if said >= 0 && scrolls_itself(es, n, st) {
        after = str_holds(es, said, "after");
        group = after || str_holds(es, said, "before");
    }
    if group || has { part_set(es, n, NS_MARKERS, 0, group); }
    if group {
        let g = nd_ext_at(es, part_of(es, n, NS_MARKERS, 0));
        let tabs = str_holds(es, said, "tabs");
        if es.node_ext[g].after != after { es.node_ext[g].after = after; es.layout_struct_dirty = true; }
        es.node_ext[g].tabs = tabs;
    }
    let button = atom(es, "scroll-button");
    let marker = atom(es, "scroll-marker");
    let column = atom(es, "column::scroll-marker");
    if dict_or(es.rule_pes, button, 0) != 0 {
        for side in [WAY_BLOCK_START, WAY_INLINE_START, WAY_INLINE_END, WAY_BLOCK_END] {
            let on = part_asked(es, n, button, side);
            if on || has { part_set(es, n, NS_BUTTON, side, on); }
        }
    }
    let on = dict_or(es.rule_pes, marker, 0) != 0 && part_asked(es, n, marker, -1);
    if on || has { part_set(es, n, NS_MARKER, 0, on); }
    let many = if dict_or(es.rule_pes, column, 0) != 0 && (sv(es, st, X_COLUMN_COUNT).k == CV_NUM || es.styles[st].cols) && part_asked(es, n, column, -1) { max(1, nd_columns(es, n)) } else { 0 };
    // The last column is the first of them in the list.
    var made: i64 = 0;
    var p = nd_parts(es, n);
    while p >= 0 {
        if es.nodes[p].ns == NS_COLUMN {
            made = max(made, nd_side(es, p) + 1);
            part_show(es, p, nd_side(es, p) < many);
        }
        p = nd_parts(es, p);
    }
    for i in made..many { part_add(es, n, NS_COLUMN, i); }
}
fn nd_columns(es: const Es&, n: i64) -> i64 { let x = es.nodes[n].ext; if x < 0 { return 0; } return es.node_ext[x].columns; }
// Is a direction that a rule names the logical one of a button of element n?
fn way_fits(es: const Es&, way: i64, side: i64, n: i64) -> bool {
    if way >= WAY_BLOCK_START { return way == side; }
    return side >= 0 && way == way_there(es, side, n);
}
// Where a logical direction of element n points.
fn way_there(es: const Es&, side: i64, n: i64) -> i64 {
    let st = es.nodes[n].style;
    if st < 0 { return -1; }
    let axis = writing_axis(s_kw(es, st, X_WRITING_MODE));
    let rtl = s_kw(es, st, X_DIRECTION) == W_RTL;
    if side == WAY_BLOCK_START || side == WAY_BLOCK_END {
        let start = side == WAY_BLOCK_START;
        if axis == 0 { return if start { WAY_UP } else { WAY_DOWN }; }
        return if start == (axis > 0) { WAY_LEFT } else { WAY_RIGHT };
    }
    let first = (side == WAY_INLINE_START) != rtl;
    if axis == 0 { return if first { WAY_LEFT } else { WAY_RIGHT }; }
    return if first != (axis == 2) { WAY_UP } else { WAY_DOWN };
}
// The group that shows the markers of what is in element n, or -1.
fn group_around(es: Es&, n: i64) -> i64 {
    // What scrolls with a box is what its containing block is in.
    var out = part_outside(es, n);
    var p = flat_up(es, n);
    while p >= 0 {
        let st = es.nodes[p].style as i64;
        if out > 0 && st >= 0 {
            let fl = style_flags(es, st);
            if out == 1 && fl & SF_POS != 0 || fl & (SF_FILTER | SF_XFORM | SF_FIX_BLK) != 0 { out = 0; }
        }
        if out == 0 || es.nodes[p].parent == es.doc {
            let g = part_of(es, p, NS_MARKERS, 0);
            if g >= 0 && part_shown(es, g) { return g; }
        }
        out = max(out, part_outside(es, p));
        p = flat_up(es, p);
    }
    return -1;
}
// 1 for an absolutely positioned element, 2 for a fixed one, else 0.
fn part_outside(es: const Es&, n: i64) -> i64 {
    let st = es.nodes[n].style as i64;
    if st < 0 { return 0; }
    let pos = s_kw(es, st, X_POSITION);
    return if pos == W_FIXED { 2 } else if pos == W_ABSOLUTE { 1 } else { 0 };
}
// The group that a marker is in: that of the element itself for a column.
fn group_of(es: Es&, part: i64) -> i64 {
    let n = es.nodes[part].parent as i64;
    if es.nodes[part].ns == NS_COLUMN {
        let g = part_of(es, n, NS_MARKERS, 0);
        if g >= 0 && part_shown(es, g) { return g; }
    }
    return group_around(es, n);
}
// The style of what a part is laid out in.
fn part_layout_parent(es: Es&, n: i64, up: i64) -> i64 {
    let ns = es.nodes[n].ns;
    if ns == NS_MARKER || ns == NS_COLUMN {
        let g = group_of(es, n);
        return if g >= 0 && es.nodes[g].style >= 0 { es.nodes[g].style as i64 } else { up };
    }
    let p = es.styles[up].parent as i64;
    return if p >= 0 { p } else { up };
}
// The markers in the group of element n, in the order of the tree.
fn markers_in(es: Es&, n: i64, out: i64[>..]&) {
    column_markers(es, n, out);
    markers_under(es, part_of(es, n, NS_MARKERS, 0), n, out);
}
fn column_markers(es: const Es&, n: i64, out: i64[>..]&) {
    let start = out.len;
    var p = nd_parts(es, n);
    while p >= 0 {
        if es.nodes[p].ns == NS_COLUMN && part_shown(es, p) { out.push(p); }
        p = nd_parts(es, p);
    }
    var lo = start;
    var hi = out.len - 1;
    while lo < hi {
        let x = out[lo];
        out[lo] = out[hi];
        out[hi] = x;
        lo += 1;
        hi -= 1;
    }
}
recursive fn markers_under(es: Es&, g: i64, n: i64, out: i64[>..]&) {
    let sh = nd_shadow(es, n);
    if es.nodes[n].name == A_SLOT && es.nodes[n].ns == 0 {
        let host = nd_host(es, node_root(es, n));
        var given = false;
        if host >= 0 {
            var c = es.nodes[host].first as i64;
            while c >= 0 {
                if es.nodes[c].kind == NK_ELEMENT && slot_of(es, c) == n { given = true; marker_at(es, g, c, out); }
                c = es.nodes[c].next;
            }
        }
        if given { return; }
    }
    var c = es.nodes[if sh >= 0 { sh } else { n }].first as i64;
    while c >= 0 {
        if es.nodes[c].kind == NK_ELEMENT { marker_at(es, g, c, out); }
        c = es.nodes[c].next;
    }
}
recursive fn marker_at(es: Es&, g: i64, c: i64, out: i64[>..]&) {
    let st = es.nodes[c].style;
    if st < 0 { return; }
    let d = s_kw(es, st, X_DISPLAY);
    if d == W_NONE { return; }
    if d != W_CONTENTS {
        let m = part_of(es, c, NS_MARKER, 0);
        if m >= 0 && part_shown(es, m) && group_around(es, c) == g { out.push(m); }
    }
    let own = part_of(es, c, NS_MARKERS, 0);
    if own >= 0 && part_shown(es, own) {
        // Only what is placed outside of it can belong here.
        if style_flags(es, st) & (SF_POS | SF_FILTER | SF_XFORM | SF_FIX_BLK) == 0 { markers_under(es, g, c, out); }
        return;
    }
    if es.any_parts && nd_parts(es, c) >= 0 && group_around(es, c) == g { column_markers(es, c, out); }
    markers_under(es, g, c, out);
}
// Boxes for the parts of element n that come before it, or after it.
recursive fn build_parts(es: Es&, n: i64, pb: i64, pst: i64, after: bool) {
    let g = part_of(es, n, NS_MARKERS, 0);
    let group = g >= 0 && part_shown(es, g);
    if !after {
        if group && !es.node_ext[es.nodes[g].ext].after { build_node(es, g, pb, pst); }
        return;
    }
    for side in [WAY_BLOCK_START, WAY_INLINE_START, WAY_INLINE_END, WAY_BLOCK_END] {
        let b = part_of(es, n, NS_BUTTON, side);
        if b >= 0 && part_shown(es, b) { build_node(es, b, pb, pst); }
    }
    if group && es.node_ext[es.nodes[g].ext].after { build_node(es, g, pb, pst); }
}
fn group_list(es: Es&, g: i64) {
    var list: i64[>..] = [];
    markers_in(es, es.nodes[g].parent, list);
    for m in list { es.part_list.push(m); }
}
recursive fn build_group(es: Es&, g: i64, pb: i64, st: i64) {
    let mark = es.part_list.len;
    group_list(es, g);
    let end = es.part_list.len;
    for i in mark..end { build_node(es, es.part_list[i], pb, st); }
    es.part_list.resize(mark, 0);
}
// What is written on a button or a marker.
fn build_label(es: Es&, n: i64, pb: i64, st: i64) {
    if content_is_image(es, st) {
        let img = box_new(es, pb, n, st, BX_REPL);
        es.boxes[img].ctl = CT_GENERATED as u8;
        es.boxes[img].inl = true;
        es.boxes[img].anon = true;
        return;
    }
    let text = css_content(es, st, n);
    if text >= 0 { text_box(es, pb, -1, st, text); }
}
// A button or a marker without content has no box.
fn part_empty(es: const Es&, n: i64) -> bool {
    if es.nodes[n].ns == NS_MARKERS { return false; }
    let c = sv(es, es.nodes[n].style, X_CONTENT);
    return c.k == CV_KW && (c.s == W_NONE || c.s == W_NORMAL);
}
// Note how many columns the elements with a marker for each have. Is that news?
fn columns_measure(es: Es&) -> bool {
    var news = false;
    for n in es.nodes.len {
        if es.nodes[n].style < 0 || is_part(es, n) || part_of(es, n, NS_COLUMN, 0) < 0 { continue; }
        let many = es.node_ext[es.nodes[n].ext].columns_now as i64;
        if many != nd_columns(es, n) {
            let x = nd_ext_at(es, n);
            es.node_ext[x].columns = many as! i32;
            news = true;
        }
    }
    return news;
}
// The style of a part of element n that pe names, -1 for one it doesn't have.
fn part_style(es: Es&, n: i64, st: i64, pe: i64) -> i64 {
    let s = es.strs[pe];
    if pe_starts(es, pe, "scroll-button(") {
        let way = way_named(es, s.start + 14, s.start + s.len - 1);
        for side in [WAY_BLOCK_START, WAY_INLINE_START, WAY_INLINE_END, WAY_BLOCK_END] {
            if !way_fits(es, way, side, n) { continue; }
            let b = part_of(es, n, NS_BUTTON, side);
            if b >= 0 && es.nodes[b].style >= 0 { return es.nodes[b].style; }
            es.part_owner = n; es.part_side = side;
            let bare = style_pseudo(es, st, n, atom(es, "scroll-button"), true);
            es.part_owner = -1; es.part_side = -1;
            return bare;
        }
        return -1;
    }
    let ns: i64 = if str_eq_ascii(es, pe, "scroll-marker-group") { NS_MARKERS } else if str_eq_ascii(es, pe, "scroll-marker") { NS_MARKER } else { NS_COLUMN };
    var p = part_of(es, n, ns, 0);
    if p >= 0 && !part_shown(es, p) { p = -1; }
    // Without a marker of its own, what is in a group still has a style for one.
    if ns != NS_MARKERS && (if p >= 0 { group_of(es, p) < 0 } else { ns == NS_MARKER && group_around(es, n) < 0 }) { return -1; }
    if p >= 0 && es.nodes[p].style >= 0 { return es.nodes[p].style; }
    es.part_owner = n;
    let bare = cached_pseudo_style(es, st, n, part_name(es, ns));
    es.part_owner = -1;
    return bare;
}
fn way_named(es: const Es&, lo: i64, hi: i64) -> i64 {
    let all: const u8[:][8] = ["up", "down", "left", "right", "block-start", "inline-start", "inline-end", "block-end"];
    var a = lo;
    var b = hi;
    while a < b && is_css_space(es.units[a] as i64) { a += 1; }
    while b > a && is_css_space(es.units[b - 1] as i64) { b -= 1; }
    for w, i in all {
        if w.len != b - a { continue; }
        var same = true;
        for c, k in w { if (es.units[a + k] as i64 | 32) != c as i64 && es.units[a + k] as i64 != c as i64 { same = false; } }
        if same { return i; }
    }
    return -1;
}
// Is a pseudo-element shown next to its element and not in it?
fn beside_scroller(es: const Es&, pe: i64) -> bool { return str_eq_ascii(es, pe, "scroll-marker-group") || str_eq_ascii(es, pe, "scroll-button"); }
fn part_named(es: const Es&, pe: i64) -> bool {
    return pe_starts(es, pe, "scroll-button(") || str_eq_ascii(es, pe, "scroll-marker") || str_eq_ascii(es, pe, "scroll-marker-group") || str_eq_ascii(es, pe, "column::scroll-marker");
}
// Is `at` this part, or a marker in this group?
fn part_pointed(es: Es&, n: i64, at: i64) -> bool {
    if at < 0 { return false; }
    return at == n || es.nodes[n].ns == NS_MARKERS && es.nodes[at].ns <= NS_MARKER && group_of(es, at) == n;
}
fn parts_style(es: Es&, n: i64) {
    var part = nd_parts(es, n);
    while part >= 0 {
        if part_shown(es, part) { style_element(es, part); }
        part = nd_parts(es, part);
    }
}
fn count_columns(es: Es&, b: i64, n: i64) {
    let node = es.boxes[b].node as i64;
    if node < 0 || !es.any_column && (!es.any_parts || part_of(es, node, NS_COLUMN, 0) < 0) { return; }
    let x = nd_ext_at(es, node);
    es.node_ext[x].columns_now = (if n == 0 { 0 } else { max(n, es.node_ext[x].columns_now as i64) }) as! i32;
}
fn node_root_shown(es: const Es&, n: i64) -> bool {
    var r = n;
    loop {
        if es.nodes[r].parent >= 0 { r = es.nodes[r].parent; }
        else if nd_host(es, r) >= 0 { r = nd_host(es, r); }
        else { return r == es.doc; }
    }
    return false;
}
