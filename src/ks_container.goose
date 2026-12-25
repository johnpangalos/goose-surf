// Container queries, and @supports.
import ks_css;
import ks_markers;

// What of its size an element's descendants may ask: 1 its width, 2 its
// height, 3 both.
fn cq_type(es: const Es&, st: i64) -> i64 {
    let k = s_kw(es, st, X_CONTAINER_TYPE);
    if k < 0 || k == W_NORMAL { return 0; }
    if str_starts_ascii(es, k, "inline-size") { return 1; }
    if str_starts_ascii(es, k, "size") { return 3; }
    return 0;
}
// The words of `container-type` in the tokens m..end, in the order they are
// written out in, or an unset value.
fn container_kinds(es: Es&, m: i64, end: i64) -> CVal {
    if end <= m || end > m + 3 { return CVal {}; }
    let words = ["inline-size"[..], "size"[..], "scroll-state"[..], "anchored"[..]];
    var has = [false; 4];
    for i in m..end {
        if es.vt[i].t != VT_IDENT { return CVal {}; }
        var known = false;
        for w, k in words { if str_eq_ascii(es, es.vt[i].s, w) { if has[k] { return CVal {}; } has[k] = true; known = true; } }
        if !known { return CVal {}; }
    }
    if has[0] && has[1] { return CVal {}; }
    let mark = es.units.len;
    for w, k in words {
        if !has[k] { continue; }
        if es.units.len > mark { es.units.push(32); }
        units_ascii(es, w);
    }
    return cv_kw(intern(es, str_from_tail(es, mark)));
}
// Is one of the words in a property's text `w`?
fn s_word(es: const Es&, st: i64, p: i64, w: i64) -> bool {
    let v = sv(es, st, p);
    if v.k == CV_KW && v.s == w { return true; }
    return (v.k == CV_STR || v.k == CV_KW) && has_word(es, v.s, w, false);
}
fn remembered_index(es: const Es&, n: i64) -> i64 {
    if n < 0 || es.nodes[n].ext < 0 { return -1; }
    return es.node_ext[es.nodes[n].ext].remembered;
}
// An offscreen auto box is still relevant while it contains focus or
// overlaps the selection. Focus follows the flat tree through slots.
fn auto_relevant(es: Es&, i: i64) -> bool {
    if es.remembered_sizes[i].selected || es.remembered_sizes[i].anchored { return true; }
    var n = es.focus;
    while n >= 0 {
        if n == es.remembered_sizes[i].node { return true; }
        n = flat_up(es, n);
    }
    return false;
}
fn skips_size_contents(es: Es&, st: i64, n: i64) -> bool {
    let cv = s_kw(es, st, X_CONTENT_VISIBILITY);
    if cv == W_HIDDEN { return true; }
    if cv != W_AUTO { return false; }
    let i = remembered_index(es, n);
    return i >= 0 && es.remembered_sizes[i].offscreen && !auto_relevant(es, i);
}
// What a style contains: its layout, its paint, and its counters and quotes.
const HOLD_LAYOUT: i64 = 4;
const HOLD_PAINT: i64 = 8;
const HOLD_STYLE: i64 = 16;
fn contained(es: const Es&, st: i64) -> i64 {
    var r: i64 = 0;
    let v = sv(es, st, X_CONTAIN);
    if v.k == CV_STR || v.k == CV_KW && v.s != W_NONE {
        if s_word(es, st, X_CONTAIN, W_STRICT) || s_says(es, st, X_CONTAIN, "content") { r = HOLD_LAYOUT | HOLD_PAINT | HOLD_STYLE; }
        else {
            if s_says(es, st, X_CONTAIN, "layout") { r |= HOLD_LAYOUT; }
            if s_says(es, st, X_CONTAIN, "paint") { r |= HOLD_PAINT; }
            if s_says(es, st, X_CONTAIN, "style") { r |= HOLD_STYLE; }
        }
    }
    if s_kw(es, st, X_CONTENT_VISIBILITY) != W_VISIBLE { r = HOLD_LAYOUT | HOLD_PAINT | HOLD_STYLE; }
    if s_kw(es, st, X_CONTAINER_TYPE) != W_NORMAL { r |= HOLD_STYLE; }
    if r & (HOLD_LAYOUT | HOLD_PAINT) == 0 { return r; }
    // The parts of a table other than its cells, and of ruby, have no
    // principal box of the kind that can be contained.
    let d = s_kw(es, st, X_DISPLAY);
    if d == W_TABLE_ROW || d == W_TABLE_ROW_GROUP || d == W_TABLE_HEADER_GROUP || d == W_TABLE_FOOTER_GROUP || d == W_TABLE_COLUMN || d == W_TABLE_COLUMN_GROUP ||
       d == W_RUBY_BASE || d == W_RUBY_BASE_CONTAINER || d == W_RUBY_TEXT || d == W_RUBY_TEXT_CONTAINER || d == W_RUBY || d == W_CONTENTS || d == W_NONE { return r & HOLD_STYLE; }
    return r;
}
// Is what is in this box left out of rendering?
fn skipped_inside(es: Es&, b: i64) -> bool {
    let x = es.boxes[b];
    if x.anon || x.st < 0 || x.node < 0 || x.kind == BX_INLINE || x.kind == BX_TEXT || x.kind == BX_BR || x.kind == BX_ROW || x.kind == BX_GROUP { return false; }
    return s_kw(es, x.st, X_CONTENT_VISIBILITY) != W_VISIBLE && contained(es, x.st) & HOLD_PAINT != 0 && skips_size_contents(es, x.st, x.node);
}
// The outermost element around n that hides its contents, if only for now, or
// -1. What a page may still reach in it by asking counts when `soft`.
fn locked_by(es: Es&, n: i64, soft: bool) -> i64 {
    var found: i64 = -1;
    var p = flat_up(es, n);
    while p >= 0 {
        if hides_inside(es, p, soft) { found = p; }
        p = flat_up(es, p);
    }
    return found;
}
// Does this element hide what is in it? With `soft`, also for being far off.
fn hides_inside(es: Es&, n: i64, soft: bool) -> bool {
    if es.nodes[n].kind != NK_ELEMENT || es.nodes[n].style < 0 { return false; }
    let st = es.nodes[n].style as i64;
    let cv = s_kw(es, st, X_CONTENT_VISIBILITY);
    if cv == W_VISIBLE || cv == W_AUTO && !soft { return false; }
    return skips_size_contents(es, st, n) && contained(es, st) & HOLD_PAINT != 0 && s_kw(es, st, X_DISPLAY) != W_INLINE;
}
// Can the box of `n` be the anchor of the box of `by`? Not when it is hidden
// by something that doesn't hide both.
fn anchor_hidden(es: Es&, n: i64, by: i64) -> bool {
    var p = flat_up(es, n);
    while p >= 0 {
        if hides_inside(es, p, true) {
            var q = by;
            while q >= 0 && q != p { q = flat_up(es, q); }
            if q < 0 { return true; }
        }
        p = flat_up(es, p);
    }
    return false;
}
// What is placed by an anchor keeps the anchor from being skipped.
fn anchor_used(es: Es&, n: i64, by: i64) {
    var p = flat_up(es, n);
    while p >= 0 {
        let i = remembered_index(es, p);
        var q = by;
        while i >= 0 && q >= 0 && q != p { q = flat_up(es, q); }
        if i >= 0 && q < 0 { es.remembered_sizes[i].anchor_tick = es.realms[es.shown].placings; }
        p = flat_up(es, p);
    }
}
// Overflow and backgrounds of the body and the root stay where they are when
// either of them is contained.
fn root_contained(es: const Es&, root: i64, body: i64) -> bool {
    return root >= 0 && (contained(es, root) != 0 || flow_contained(es, root)) || body >= 0 && (contained(es, body) != 0 || flow_contained(es, body));
}
// The directions in which a box's size takes no account of what is in it:
// 1 across, 2 down.
fn sizeless(es: Es&, b: i64) -> i64 {
    let st = es.boxes[b].st;
    let kind = es.boxes[b].kind;
    if es.boxes[b].anon || st < 0 || kind == BX_INLINE || kind == BX_TEXT { return 0; }
    var r = cq_type(es, st);
    let v = sv(es, st, X_CONTAIN);
    if v.k == CV_STR || v.k == CV_KW && v.s != W_NONE {
        if s_word(es, st, X_CONTAIN, W_STRICT) || s_word(es, st, X_CONTAIN, atom(es, "size")) { r = 3; }
        else if s_word(es, st, X_CONTAIN, atom(es, "inline-size")) { r |= 1; }
    }
    if skips_size_contents(es, st, es.boxes[b].node) || es.vt_sized.count > 0 && es.vt_sized.contains(es.boxes[b].node as i64) { r = 3; }
    if r == 0 { return 0; }
    if r == 1 && kind == BX_REPL && s_kw(es, st, X_WRITING_MODE) != W_HORIZONTAL_TB { r = 2; }
    let d = s_kw(es, st, X_DISPLAY);
    // Ruby internals are measured as part of the surrounding ruby
    // column even when layout uses a block box for an annotation.
    if d == W_RUBY_BASE || d == W_RUBY_BASE_CONTAINER || d == W_RUBY_TEXT || d == W_RUBY_TEXT_CONTAINER { return 0; }
    if d == W_TABLE || d == W_INLINE_TABLE || kind == BX_ROW || kind == BX_GROUP || d == W_TABLE_CELL { return 0; }
    return r;
}
// The element whose style another inherits: what it is slotted in, the host of
// the shadow tree it's in, or its parent.
fn flat_up(es: Es&, n: i64) -> i64 {
    let p = style_parent(es, n);
    if p >= 0 && nd_shadow(es, p) >= 0 && es.nodes[n].parent == p { let s = slot_of(es, n); if s >= 0 { return s; } }
    // What a select offers is in its picker.
    if p >= 0 && es.nodes[p].name == A_SELECT && es.nodes[n].ns != NS_PICKER {
        let pick = picker_of(es, p);
        if pick >= 0 && es.nodes[pick].style >= 0 && select_button(es, p) != n { return pick; }
    }
    // And what a details element opens is in its ::details-content.
    if p >= 0 && es.nodes[p].name == A_DETAILS && es.nodes[p].ns == 0 && es.nodes[n].ns > NS_DETAILS {
        let inside = nd_picker(es, p);
        if inside >= 0 && es.nodes[inside].style >= 0 && !(is_el(es, n, A_SUMMARY) && details_summary(es, p) == n) { return inside; }
    }
    return p;
}
fn is_details(es: const Es&, n: i64) -> bool { return es.nodes[n].name == A_DETAILS && es.nodes[n].ns == 0; }
// The summary child that a details element shows, or -1.
fn details_summary(es: const Es&, n: i64) -> i64 {
    var c = es.nodes[n].first as i64;
    while c >= 0 && !is_el(es, c, A_SUMMARY) { c = es.nodes[c].next; }
    return c;
}
// Does it hide all but its summary?
fn details_closed(es: Es&, n: i64) -> bool {
    if es.nodes[n].kind != NK_ELEMENT || !is_details(es, n) { return false; }
    let inside = nd_picker(es, n);
    return inside >= 0 && hides_inside(es, inside, false);
}
fn details_make(es: Es&, n: i64) {
    if nd_picker(es, n) >= 0 { return; }
    es.any_details = true;
    let inside = own_node(es, n, atom(es, "details-content"), NS_DETAILS);
    let label = own_node(es, n, A_SUMMARY, NS_LABEL);
    let x = nd_ext_at(es, inside);
    es.node_ext[x].picker = label as i32;
    let y = nd_ext_at(es, n);
    es.node_ext[y].picker = inside as i32;
}
fn own_node(es: Es&, n: i64, name: i64, ns: i32) -> i64 {
    let made = node_new(es, NK_ELEMENT, name);
    es.nodes[made].ns = ns;
    es.nodes[made].parent = n as i32;
    return made;
}
// Is it the summary that a details element shows by itself that has the
// focus? Pages see the focus on the details element.
fn label_focused(es: const Es&, n: i64) -> bool {
    return n >= 0 && es.focus == n && is_details(es, n) && attr_get(es, n, A_TABINDEX) < 0 && attr_get(es, n, A_EDITABLE) < 0 && details_summary(es, n) < 0;
}
// What is in a closed details element gets no boxes until a page asks where
// it is: most never do. Then all that is closed in this document gets them.
fn details_shut(es: Es&, inside: i64) -> bool { return es.realms[es.shown].details_asked != es.doc && hides_inside(es, inside, false); }
fn peek_inside(es: Es&, n: i64) {
    if n < 0 || es.realms[es.shown].details_asked == es.doc || es.realms[es.shown].layout_off { return; }
    layout_update(es);
    if es.nodes[n].box >= 0 { return; }
    var p = flat_up(es, n);
    while p >= 0 && !(es.nodes[p].ns == NS_DETAILS && hides_inside(es, p, false)) { p = flat_up(es, p); }
    if p < 0 { return; }
    es.realms[es.shown].details_asked = es.doc;
    es.layout_struct_dirty = true;
    es.layout_ver = -1;
}
// The picker of a select that isn't a list, or -1.
fn picker_of(es: const Es&, n: i64) -> i64 {
    let pick = nd_picker(es, n);
    return if pick >= 0 && !is_list(es, n) { pick } else { -1 };
}
fn picker_make(es: Es&, n: i64) -> i64 {
    let had = nd_picker(es, n);
    if had >= 0 { return had; }
    let pick = node_new(es, NK_ELEMENT, atom(es, "picker"));
    es.nodes[pick].ns = NS_PICKER;
    es.nodes[pick].parent = n as i32;
    let x = nd_ext_at(es, n);
    es.node_ext[x].picker = pick as i32;
    es.uses_active = true;
    return pick;
}
// One hundredth of the container's width or height, for units such as cqw.
fn cq_unit(es: Es&, down: bool) -> f64 {
    es.node_dependent = true;
    es.cq_used = true;
    var n = es.cx_node;
    if n >= 0 && !es.cq_self { n = flat_up(es, n); }
    while n >= 0 {
        let st = es.nodes[n].style;
        if st < 0 { break; }
        var need: i64 = 1;
        if down { need = 2; }
        if cq_type(es, st) & need != 0 {
            let at = dict_or(es.cq_at, n, -1);
            if at >= 0 { if down { return es.cq_list[at + 2] / 100.0; } return es.cq_list[at + 1] / 100.0; }
        }
        n = flat_up(es, n);
    }
    if down { return es.vh / 100.0; }
    return es.vw / 100.0;
}
// Note which fallbacks the anchored() containers have now; whether that is
// news.
fn cq_tries(es: Es&) -> bool {
    if es.cq_tried.count == 0 && es.try_pending.len == 0 { return false; }
    let word = atom(es, "anchored");
    var count: i64 = 0;
    var news = false;
    for item in es.try_pending {
        if item.choice == 0 || item.doc != es.doc || item.key >= es.nodes.len { continue; }
        let st = es.nodes[item.key].style;
        if st < 0 || !s_word(es, st, X_CONTAINER_TYPE, word) { continue; }
        count += 1;
        let was = es.cq_tried.get(item.key);
        if was {
            let old: TryResult = was;
            if old.doc != item.doc || old.entry != item.entry || !str_eq(es, old.list, item.list) { news = true; }
        } else { news = true; }
    }
    if !news && count == es.cq_tried.count { return false; }
    es.cq_tried.clear();
    for item in es.try_pending {
        if item.choice == 0 || item.doc != es.doc || item.key >= es.nodes.len { continue; }
        let st = es.nodes[item.key].style;
        if st >= 0 && s_word(es, st, X_CONTAINER_TYPE, word) { es.cq_tried.insert(item.key, item); }
    }
    return true;
}
// Note how large the containers are now; whether that is news.
fn cq_measure(es: Es&) -> bool {
    let tried = cq_tries(es);
    var now: f64[>..] = [];
    for n in es.nodes.len {
        let st = es.nodes[n].style;
        let b = es.nodes[n].box;
        if st < 0 || b < 0 || cq_type(es, st) == 0 { continue; }
        if sizeless(es, b) == 0 { continue; }
        // Measure the content box used by percentage-sized children. The
        // physical gutter edges already account for the writing mode.
        let g = box_gutters(es, es.boxes[b]);
        now.push(n as f64);
        now.push(max(0.0, es.boxes[b].w - hedge(es, b) - (g.l as f64) - (g.r as f64)));
        now.push(max(0.0, es.boxes[b].h - vedge(es, b) - (g.t as f64) - (g.b as f64)));
    }
    var same = now.len == es.cq_list.len;
    if same { for x, i in now { if abs_f(x - es.cq_list[i]) > 0.001 { same = false; break; } } }
    if same { return tried; }
    es.cq_list.clear();
    es.cq_at.clear();
    for x in now { es.cq_list.push(x); }
    var i: i64 = 0;
    while i < now.len { es.cq_at.insert(now[i] as! i64, i); i += 3; }
    return true;
}
// Does container condition c, and those around it, hold for element n (or a
// pseudo-element of its)?
// A pseudo-element `beside` it is not in its size container.
recursive fn cq_holds(es: Es&, n: i64, c: i64, own: bool, beside: bool) -> bool {
    es.cq_used = true;
    let k = es.conts[c];
    if k.up >= 0 && !cq_holds(es, n, k.up, own, beside) { return false; }
    let s = es.strs[k.text];
    var p = s.start;
    let hi = s.start + s.len;
    loop {
        let e = css_scan(es, p, hi, ',', -1, -1);
        if cq_one(es, n, p, e, own, beside) { return true; }
        if e >= hi { return false; }
        p = e + 1;
    }
    return false;
}
fn units_have(es: const Es&, lo: i64, hi: i64, w: const u8[:]) -> bool {
    var i = lo;
    while i + w.len <= hi {
        var k: i64 = 0;
        while k < w.len && (es.units[i + k] as i64 | 32) == w[k] as i64 { k += 1; }
        if k == w.len { return true; }
        i += 1;
    }
    return false;
}
recursive fn cq_one(es: Es&, n: i64, lo: i64, hi: i64, own: bool, beside: bool) -> bool {
    var sp = SelP { pos: lo, end: hi };
    sp_ws(es, sp);
    let save = sp.pos;
    var name = sp_ident(es, sp, false);
    if name >= 0 && (sp_unit(es, sp, 0) == '(' || str_eq_ascii(es, name, "not")) { name = -1; sp.pos = save; }
    sp_ws(es, sp);
    var need_w = false;
    var need_h = false;
    var need_inline = false;
    var need_block = false;
    var need_both = false;
    let style = units_have(es, sp.pos, hi, "style(") || units_have(es, sp.pos, hi, "anchored(");
    let wants_anchored = units_have(es, sp.pos, hi, "anchored(");
    if !style || units_have(es, sp.pos, hi, " and ") {
        if units_have(es, sp.pos, hi, "width") { need_w = true; }
        if units_have(es, sp.pos, hi, "height") { need_h = true; }
        if units_have(es, sp.pos, hi, "inline-size") { need_inline = true; }
        if units_have(es, sp.pos, hi, "block-size") { need_block = true; }
        if units_have(es, sp.pos, hi, "aspect-ratio") || units_have(es, sp.pos, hi, "orientation") { need_both = true; }
    }
    let w_anchored = if wants_anchored { atom(es, "anchored") } else { -1 };
    var p = n;
    if !own { p = flat_up(es, n); }
    loop {
        if p < 0 { return false; }
        let st = es.nodes[p].style;
        if st < 0 { return false; }
        let vert = s_kw(es, st, X_WRITING_MODE) != W_HORIZONTAL_TB;
        var need: i64 = 0;
        if need_both { need = 3; }
        else {
            if need_inline || (!vert && need_w) || (vert && need_h) { need |= 1; }
            if need_block || (!vert && need_h) || (vert && need_w) { need |= 2; }
        }
        let anc_ok = !wants_anchored || s_word(es, st, X_CONTAINER_TYPE, w_anchored);
        if (name < 0 || s_word(es, st, X_CONTAINER_NAME, name)) && cq_type(es, st) & need == need && anc_ok && !(beside && p == n && need != 0 && style_parent(es, n) >= 0) { break; }
        p = flat_up(es, p);
    }
    if sp.pos >= hi { return true; }
    if units_have(es, sp.pos, hi, "var(") {
        let text = css_text(es, sp.pos, hi);
        let vars = es.styles[es.nodes[p].style].vars;
        let full = css_subst(es, text, vars, true);
        if full < 0 { return false; }
        sp = SelP { pos: es.strs[full].start, end: es.strs[full].start + es.strs[full].len };
    }
    let saved = es.sub_node;
    let saved_mq = es.mq_node;
    es.sub_node = p;
    es.mq_node = p;
    let r = css_media_cond(es, sp);
    es.mq_node = saved_mq;
    es.sub_node = saved;
    return r == 1;
}
// What the container asked about has of a feature that is a range.
fn cq_has(es: const Es&, name: const u16[:]) -> f64, bool {
    let at = dict_or(es.cq_at, es.mq_node, -1);
    if at < 0 { return 0.0, false; }
    let st = es.nodes[es.mq_node].style;
    let t = cq_type(es, st);
    let vert = s_kw(es, st, X_WRITING_MODE) != W_HORIZONTAL_TB;
    let w = es.cq_list[at + 1];
    let h = es.cq_list[at + 2];
    if css_is(name, "inline-size") { return if vert { h } else { w }, true; }
    if css_is(name, "width") { if vert && t != 3 { return 0.0, false; } return w, true; }
    if css_is(name, "height") { if !vert && t != 3 { return 0.0, false; } return h, true; }
    if t != 3 { return 0.0, false; }
    if css_is(name, "block-size") { return if vert { w } else { h }, true; }
    if css_is(name, "aspect-ratio") { return w / h, true; }
    return 0.0, false;
}
// A style range compares dimensions, not the serialized values. Bare
// custom property names are operands but don't become variables in calc().
recursive fn cq_value(es: Es&, ctx: CssCond, name: i64) -> i64 {
    let fidx, lidx = css_fn_find_local(es, es.fn_frame, name);
    if lidx >= 0 {
        if es.fn_locals[lidx].state < 3 { css_fn_resolve_local(es, fidx, lidx, ctx.vars, ctx.known); }
        if es.fn_locals[lidx].state != 3 { return -1; }
        es.sub_units |= es.fn_locals[lidx].unit_deps;
        if es.fn_locals[lidx].taint { es.sub_taint = true; }
        if es.fn_locals[lidx].image_taint { es.sub_image = true; }
        return es.fn_locals[lidx].val;
    }
    let slot = css_var_at(es, ctx.vars, name);
    if slot < 0 { return -1; }
    if !ctx.known && es.cvars[slot].how < 3 { css_var_resolve(es, slot, ctx.vars); }
    if es.cvars[slot].how != 3 { return -1; }
    css_unit_deps(es, slot);
    if es.cvars[slot].taint { es.sub_taint = true; }
    return es.cvars[slot].val;
}
const CQ_NUMBER: i64 = 0;
const CQ_LENGTH: i64 = 1;
const CQ_PERCENT: i64 = 2;
const CQ_ANGLE: i64 = 3;
const CQ_TIME: i64 = 4;
const CQ_RES: i64 = 5;

fn cq_resolution(es: const Es&, t: VTok) -> f64 {
    var p = t.hi;
    while p > t.lo && is_css_ident_start(es.units[p - 1] as i64) { p -= 1; }
    let unit = es.units[p..t.hi];
    if css_is(unit, "dppx") || css_is(unit, "x") { return 1.0; }
    if css_is(unit, "dpi") { return 1.0 / 96.0; }
    if css_is(unit, "dpcm") { return 2.54 / 96.0; }
    return 0.0;
}
recursive fn cq_dimension(es: Es&, t: VTok) -> i64 {
    if t.t == VT_NUM { return CQ_NUMBER; }
    if t.t == VT_IDENT {
        if chan_has(es, t.s) || str_eq_ascii(es, t.s, "e") || str_eq_ascii(es, t.s, "pi") || str_eq_ascii(es, t.s, "infinity") || str_eq_ascii(es, t.s, "-infinity") || str_eq_ascii(es, t.s, "nan") { return CQ_NUMBER; }
        if str_eq_ascii(es, t.s, "size") { return CQ_LENGTH; }
        return -1;
    }
    if t.t == VT_DIM {
        if t.s == U_PCT { return CQ_PERCENT; }
        if css_angle(t.s) { return CQ_ANGLE; }
        if t.s == U_S || t.s == U_MS { return CQ_TIME; }
        if t.s >= 0 && t.s != U_FR { return CQ_LENGTH; }
        if cq_resolution(es, t) > 0.0 { return CQ_RES; }
        return -1;
    }
    if t.t != VT_FUNC { return -1; }
    if str_eq_ascii(es, t.s, "anchor") || str_eq_ascii(es, t.s, "anchor-size") { return CQ_LENGTH; }
    let f = css_math_at(es, t.s);
    if f < 0 { return -1; }
    if f == 25 {
        let m = es.vt.len;
        css_tokens(es, t.lo, t.hi);
        let end = es.vt.len;
        var s0: i64[5] = [0; 5];
        var s1: i64[5] = [0; 5];
        var segs: i64 = 0;
        var st_i = m;
        for i in m..end {
            if es.vt[i].t == VT_CHAR && es.vt[i].s == ',' {
                if segs < 5 { s0[segs] = st_i; s1[segs] = i; }
                segs += 1;
                st_i = i + 1;
            }
        }
        if segs < 5 { s0[segs] = st_i; s1[segs] = end; }
        segs += 1;
        var arg0: i64 = 0;
        if segs >= 2 && segs <= 4 && s0[0] < s1[0] && css_random_is_opt_tok(es, es.vt[s0[0]]) {
            if !css_random_opts_valid(es, s0[0], s1[0]) { es.vt.resize(m); return -1; }
            arg0 = 1;
        }
        let nargs = segs - arg0;
        if nargs < 2 || nargs > 3 { es.vt.resize(m); return -1; }
        var dim: i64 = -1;
        for j in arg0..segs {
            if s0[j] >= s1[j] { dim = -1; break; }
            var sd: i64 = -1;
            for k in s0[j]..s1[j] {
                let q = es.vt[k];
                if q.t == VT_CHAR { continue; }
                let d = cq_dimension(es, q);
                if d < 0 || d > 0 && sd > 0 && d != sd { sd = -1; break; }
                sd = max(sd, d);
            }
            if sd < 0 || sd > 0 && dim > 0 && sd != dim { dim = -1; break; }
            dim = max(dim, sd);
        }
        es.vt.resize(m);
        return dim;
    }
    if f == 26 {
        let m = es.vt.len;
        css_tokens(es, t.lo, t.hi);
        var stop = m;
        while stop < es.vt.len && !(es.vt[stop].t == VT_CHAR && es.vt[stop].s == ',') { stop += 1; }
        let limit = css_mix_limit(es, m, stop);
        var dim: i64 = -1;
        for i in m..limit {
            let q = es.vt[i];
            if q.t != VT_CHAR { dim = max(dim, cq_dimension(es, q)); }
        }
        es.vt.resize(m);
        return dim;
    }
    if f >= 11 && f <= 14 { return CQ_ANGLE; }
    if f >= 8 && f <= 10 || f == 15 || f == 16 || f == 18 || f == 19 || f >= 21 { return CQ_NUMBER; }
    let m = es.vt.len;
    css_tokens(es, t.lo, t.hi);
    var dim: i64 = -1;
    for i in m..es.vt.len {
        let q = es.vt[i];
        if q.t == VT_CHAR { continue; }
        let d = cq_dimension(es, q);
        if d < 0 || d > 0 && dim > 0 && d != dim { dim = -1; break; }
        dim = max(dim, d);
    }
    es.vt.resize(m);
    return dim;
}
recursive fn cq_operand(es: Es&, ctx: CssCond, lo: i64, hi: i64) -> f64, i64 {
    var sp = SelP { pos: lo, end: hi };
    sp_ws(es, sp);
    let name = sp_ident(es, sp, false);
    sp_ws(es, sp);
    var value: i64 = -1;
    if name >= 0 && sp.pos == hi && str_starts_ascii(es, name, "--") {
        value = cq_value(es, ctx, name);
    } else {
        let text = css_text(es, lo, hi);
        if !ctx.inline_if && css_has_random_any(es, text) { return 0.0, -1; }
        value = css_subst(es, text, ctx.vars, ctx.known);
    }
    if value < 0 { return 0.0, -1; }
    if !ctx.inline_if && css_has_random_any(es, value) { return 0.0, -1; }
    if ctx.inline_if && css_has_random(es, value) {
        let p = if es.rand_prop >= 0 { es.rand_prop } else { atom(es, "all") };
        let canon, ok = css_random_canon(es, value, p, es.rand_idx);
        if !ok { return 0.0, -1; }
        value = canon;
    }
    let range = es.strs[value];
    let m = es.vt.len;
    css_tokens(es, range.start, range.start + range.len);
    if es.vt.len != m + 1 { es.vt.resize(m); return 0.0, -1; }
    let t = es.vt[m];
    es.vt.resize(m);
    let dim = cq_dimension(es, t);
    if dim < 0 { return 0.0, -1; }
    if t.t == VT_DIM && dim == CQ_TIME {
        if t.s == U_MS { return t.a / 1000.0, dim; }
        return t.a, dim;
    }
    if t.t == VT_DIM && dim == CQ_RES { return t.a * cq_resolution(es, t), dim; }
    var fs = 16.0;
    es.cx_node = es.sub_node;
    es.cx_st = ctx.st;
    es.cx_lh = ctx.st;
    es.cx_zoom = 1.0;
    if ctx.st >= 0 {
        es.cx_node = es.styles[ctx.st].node;
        fs = s_fs(es, ctx.st) / st_zoom(es, ctx.st);
    }
    let v = css_calc_tok(es, t, fs, 100.0);
    return v, dim;
}
recursive fn cq_range(es: Es&, ctx: CssCond, lo: i64, hi: i64, first: i64) -> i64 {
    let start, kind = cq_operand(es, ctx, lo, first);
    var x = start;
    var dx = kind;
    var op = first;
    var matched = true;
    for i in 2 {
        let c = es.units[op] as i64;
        if i > 0 && (c == '=' || c != es.units[first] as i64) { return 2; }
        var p = op + 1;
        let equal = c != '=' && p < hi && es.units[p] as i64 == '=';
        if equal { p += 1; }
        let next = css_scan(es, p, hi, '<', '=', '>');
        let y, dy = cq_operand(es, ctx, p, next);
        // Only a zero without units can be taken as a length.
        if dx < 0 || dy < 0 || dx != dy && !(dx == CQ_NUMBER && x == 0.0 && dy == CQ_LENGTH || dy == CQ_NUMBER && y == 0.0 && dx == CQ_LENGTH) { return 2; }
        if !((equal || c == '=') && x == y || c == '<' && x < y || c == '>' && x > y) { matched = false; }
        if next == hi { return css_yes(matched); }
        x = y;
        dx = dy;
        op = next;
    }
    return 2;
}
// The inside of style(): a condition of further parts, or a custom property.
recursive fn cq_style(es: Es&, lo: i64, hi: i64, ctx: CssCond) -> i64 {
    var sp = SelP { pos: lo, end: hi };
    sp_ws(es, sp);
    let start = sp.pos;
    let op = css_scan(es, start, hi, '<', '=', '>');
    if op < hi && css_scan(es, start, op, ':', -1, -1) == op { return cq_range(es, ctx, start, hi, op); }
    let w = sp_ident(es, sp, false);
    let after = sp_unit(es, sp, 0);
    sp_ws(es, sp);
    if after == '(' || w >= 0 && str_eq_ascii(es, w, "not") && sp_unit(es, sp, 0) == '(' {
        sp.pos = start;
        var inner = ctx;
        inner.style = true;
        let r = css_condition(es, sp, inner);
        if r < 0 { return 2; }
        return r;
    }
    if w < 0 { return 2; }
    let nm = es.strs[w];
    if nm.len < 3 || es.units[nm.start] as i64 != '-' || es.units[nm.start + 1] as i64 != '-' { return 2; }
    let fidx, lidx = css_fn_find_local(es, es.fn_frame, w);
    let have = cq_value(es, ctx, w);
    if lidx >= 0 {
        let loc = es.fn_locals[lidx];
        if sp.pos >= hi { return css_yes(have >= 0); }
        if sp_unit(es, sp, 0) != ':' { return 2; }
        let text = css_text(es, sp.pos + 1, hi);
        if !ctx.inline_if && css_has_random_any(es, text) { return 2; }
        var full = css_subst(es, text, ctx.vars, ctx.known);
        if full < 0 { return 0; }
        if !ctx.inline_if && css_has_random_any(es, full) { return 2; }
        if ctx.inline_if && css_has_random(es, full) {
            let p = if es.rand_prop >= 0 { es.rand_prop } else { atom(es, "all") };
            let canon, ok = css_random_canon(es, full, p, es.rand_idx);
            if !ok { return 0; }
            full = canon;
        }
        var a = intern(es, str_trim(es, full, true, true));
        if css_reverts(a) { return 0; }
        if a == W_INITIAL { a = loc.init_val; }
        else if a == W_UNSET { a = -1; }
        else if a == W_INHERIT { a = css_fn_lookup_parent_var(es, es.fn_frames[fidx].parent_frame, w, ctx.vars, ctx.known); }
        else if loc.syntax >= 0 {
            a = css_type_value(es, ctx.st, a, loc.syntax);
            if a < 0 { return 0; }
        }
        if a < 0 || have < 0 { return css_yes(a == have); }
        let b = str_trim(es, have, true, true);
        return css_yes(str_eq(es, a, b));
    }
    let reg = dict_or(es.reg_at, w, -1);
    var initial: i64 = -1;
    if reg >= 0 && es.regs[reg].slot >= 0 { initial = es.cvars[es.regs[reg].slot].val; }
    if sp.pos >= hi { return css_yes(have >= 0 && (initial < 0 || !str_eq(es, have, initial))); }
    if sp_unit(es, sp, 0) != ':' { return 2; }
    let text = css_text(es, sp.pos + 1, hi);
    if !ctx.inline_if && css_has_random_any(es, text) { return 2; }
    var full = css_subst(es, text, ctx.vars, ctx.known);
    if full < 0 { return 0; }
    if !ctx.inline_if && css_has_random_any(es, full) { return 2; }
    if ctx.inline_if && css_has_random(es, full) {
        let p = if es.rand_prop >= 0 { es.rand_prop } else { atom(es, "all") };
        let canon, ok = css_random_canon(es, full, p, es.rand_idx);
        if !ok { return 0; }
        full = canon;
    }
    var a = intern(es, str_trim(es, full, true, true));
    if css_reverts(a) { return 0; }
    if a == W_INITIAL || a == W_UNSET && reg >= 0 && !es.regs[reg].inherits { a = initial; }
    else if a == W_INHERIT || a == W_UNSET {
        let parent = if ctx.st >= 0 { es.styles[ctx.st].parent as i64 } else { -1 };
        a = if parent >= 0 { css_var_value(es, es.styles[parent].vars, w) } else { initial };
    } else if reg >= 0 {
        a = reg_value(es, ctx.st, a, es.regs[reg].syntax);
        if a < 0 { return 0; }
    }
    if a < 0 || have < 0 { return css_yes(a == have); }
    let b = str_trim(es, have, true, true);
    return css_yes(str_eq(es, a, b));
}
fn cq_try_tactic(es: const Es&, w: i64) -> i64 {
    if str_eq_ascii(es, w, "flip-block") { return 1; }
    if str_eq_ascii(es, w, "flip-inline") { return 2; }
    if str_eq_ascii(es, w, "flip-start") { return 4; }
    if str_eq_ascii(es, w, "flip-x") { return 8; }
    if str_eq_ascii(es, w, "flip-y") { return 16; }
    return 0;
}
fn cq_pos_area_kw(es: const Es&, w: i64) -> bool {
    let all: const u8[:] = " any center span-all left right top bottom x-start x-end y-start y-end self-x-start self-x-end self-y-start self-y-end block-start block-end inline-start inline-end self-block-start self-block-end self-inline-start self-inline-end start end self-start self-end span-left span-right span-top span-bottom span-x-start span-x-end span-y-start span-y-end span-self-x-start span-self-x-end span-self-y-start span-self-y-end span-block-start span-block-end span-inline-start span-inline-end span-self-block-start span-self-block-end span-self-inline-start span-self-inline-end span-start span-end span-self-start span-self-end ";
    var i: i64 = 1;
    while i < all.len {
        var e = i;
        while e < all.len && all[e] != ' ' { e += 1; }
        if str_eq_ascii(es, w, all[i..e]) { return true; }
        i = e + 1;
    }
    return false;
}
// The tokens of the fallback that the container asked about has.
fn cq_option(es: Es&) -> i64, i64 {
    let hit = es.cq_tried.get(es.mq_node);
    if !hit { return 0, 0; }
    let item: TryResult = hit;
    let text = es.strs[item.list];
    var at = es.vt.len;
    css_tokens(es, text.start, text.start + text.len);
    var entry: i64 = 0;
    var i = at;
    while i <= es.vt.len {
        if i == es.vt.len || es.vt[i].t == VT_CHAR && es.vt[i].s == ',' {
            if entry == item.entry { return at, i; }
            entry += 1;
            at = i + 1;
        }
        i += 1;
    }
    return 0, 0;
}
// Is the fallback in use written like the tokens lo..hi?
fn cq_same_option(es: Es&, lo: i64, hi: i64) -> bool {
    let mark = es.vt.len;
    let a, b = cq_option(es);
    var same = b - a == hi - lo;
    if same {
        // The name can stand before or after what turns it.
        var i = a; var j = lo;
        while i < b || j < hi {
            if i < b && str_starts_ascii(es, es.vt[i].s, "--") { i += 1; continue; }
            if j < hi && str_starts_ascii(es, es.vt[j].s, "--") { j += 1; continue; }
            if i >= b || j >= hi || str_lower_ascii(es, es.vt[i].s) != str_lower_ascii(es, es.vt[j].s) { same = false; break; }
            i += 1; j += 1;
        }
        var name: i64 = -1; var asked: i64 = -1;
        for k in a..b { if str_starts_ascii(es, es.vt[k].s, "--") { name = es.vt[k].s; } }
        for k in lo..hi { if str_starts_ascii(es, es.vt[k].s, "--") { asked = es.vt[k].s; } }
        if (name < 0) != (asked < 0) || name >= 0 && !str_eq(es, name, asked) { same = false; }
    }
    es.vt.resize(mark);
    return same;
}
// The sides that one or two words of position-area name for a container.
// `any` counts as `rest`.
fn cq_area(es: Es&, a: i64, b: i64, rest: i64, st: i64, cst: i64) -> AnchorArea {
    let mark = es.units.len;
    units_add(es, if str_eq_ascii(es, a, "any") { rest } else { a });
    if b >= 0 { es.units.push(32); units_add(es, if str_eq_ascii(es, b, "any") { rest } else { b }); }
    let area = anchor_area(es, str_from_tail(es, mark), st, cst);
    return area;
}
// Does the fallback in use name the sides that the tokens lo..hi ask for?
fn cq_same_area(es: Es&, lo: i64, hi: i64) -> bool {
    let st = es.nodes[es.mq_node].style as i64;
    var up = flat_up(es, es.mq_node);
    while up >= 0 && es.nodes[up].style >= 0 && s_kw(es, es.nodes[up].style, X_POSITION) == W_STATIC && flat_up(es, up) >= 0 { up = flat_up(es, up); }
    let cst = if up >= 0 { es.nodes[up].style as i64 } else { -1 };
    let mark = es.vt.len;
    let a, b = cq_option(es);
    var ok = b > a && b <= a + 2 && !str_starts_ascii(es, es.vt[a].s, "--") && cq_try_tactic(es, es.vt[a].s) == 0;
    if ok {
        let all = atom(es, "span-all");
        let now = cq_area(es, es.vt[a].s, if b > a + 1 { es.vt[a + 1].s } else { -1 }, all, st, cst);
        let one = es.vt[lo].s;
        let two = if hi > lo + 1 { es.vt[lo + 1].s } else { -1 };
        let wide = cq_area(es, one, two, all, st, cst);
        let slim = cq_area(es, one, two, W_CENTER, st, cst);
        // What stays the same whatever `any` is, was asked for. A word for one
        // side leaves the other open.
        let axis, _side = area_word(es, str_lower_ascii(es, one), st, cst, 0);
        let ask_x = wide.x == slim.x && !(two < 0 && axis == 2);
        let ask_y = wide.y == slim.y && !(two < 0 && axis == 1);
        ok = now.active && wide.active && (!ask_x || wide.x == now.x) && (!ask_y || wide.y == now.y);
    }
    es.vt.resize(mark);
    return ok;
}
recursive fn cq_anchored(es: Es&, lo: i64, hi: i64, st: i64) -> i64 {
    if !s_word(es, st, X_CONTAINER_TYPE, atom(es, "anchored")) { return 2; }
    return cq_anchored_part(es, lo, hi, CssCond { anchored: true, st: st });
}
recursive fn cq_anchored_part(es: Es&, lo: i64, hi: i64, ctx: CssCond) -> i64 {
    var sp = SelP { pos: lo, end: hi };
    sp_ws(es, sp);
    let start = sp.pos;
    if sp_unit(es, sp, 0) == '(' {
        let r = css_condition(es, sp, ctx);
        if r < 0 { return 2; }
        return r;
    }
    let w = sp_ident(es, sp, true);
    let after = sp_unit(es, sp, 0);
    sp_ws(es, sp);
    if after == '(' || w >= 0 && str_eq_ascii(es, w, "not") && sp_unit(es, sp, 0) == '(' {
        sp.pos = start;
        let r = css_condition(es, sp, ctx);
        if r < 0 { return 2; }
        return r;
    }
    if w < 0 || !str_eq_ascii(es, w, "fallback") { return 2; }
    let tried = es.mq_node >= 0 && es.cq_tried.count > 0 && es.cq_tried.contains(es.mq_node);
    if sp.pos >= hi { return css_yes(tried); }
    if sp_unit(es, sp, 0) != ':' { return 2; }
    let mark = es.vt.len;
    css_tokens(es, sp.pos + 1, hi);
    let n = es.vt.len - mark;
    var r: i64 = 2;
    if n == 1 && es.vt[mark].t == VT_IDENT && es.vt[mark].s == W_NONE {
        r = css_yes(!tried);
    } else if n >= 1 {
        var all_ident = true;
        for i in mark..(mark + n) { if es.vt[i].t != VT_IDENT { all_ident = false; break; } }
        if all_ident {
            // Check <dashed-ident> || <try-tactic>
            var dashed = false;
            var tmask: i64 = 0;
            var ok_try = true;
            for i in mark..(mark + n) {
                let id = es.vt[i].s;
                let t = cq_try_tactic(es, id);
                if t != 0 {
                    if (tmask & t) != 0 { ok_try = false; break; }
                    tmask = tmask | t;
                } else if !dashed && str_starts_ascii(es, id, "--") {
                    dashed = true;
                } else { ok_try = false; break; }
            }
            if ok_try && (dashed || tmask != 0) { r = css_yes(tried && cq_same_option(es, mark, mark + n)); }
            else if n <= 2 {
                var ok_area = true;
                for i in mark..(mark + n) { if !cq_pos_area_kw(es, es.vt[i].s) { ok_area = false; break; } }
                if ok_area { r = css_yes(tried && cq_same_area(es, mark, mark + n)); }
            }
        }
    }
    es.vt.resize(mark);
    return r;
}

// ---------------------------------------------------------------- @supports
// Is the condition one that is met?
recursive fn css_supports(es: Es&, lo: i64, hi: i64) -> bool {
    var sp = SelP { pos: lo, end: hi };
    var r = false;
    var first = true;
    var any = false; // joined by or
    loop {
        sp_ws(es, sp);
        if sp.pos >= hi { break; }
        if !first {
            let j = sp_ident(es, sp, true);
            if j < 0 { return false; }
            any = str_eq_ascii(es, j, "or");
            if !any && !str_eq_ascii(es, j, "and") { return false; }
            sp_ws(es, sp);
        }
        var neg = false;
        var f: i64 = -1;
        if sp_unit(es, sp, 0) != '(' {
            f = sp_ident(es, sp, true);
            if f < 0 { return false; }
            if str_eq_ascii(es, f, "not") && sp_unit(es, sp, 0) != '(' {
                neg = true;
                f = -1;
                sp_ws(es, sp);
                if sp_unit(es, sp, 0) != '(' { f = sp_ident(es, sp, true); if f < 0 { return false; } }
            }
        }
        if sp_unit(es, sp, 0) != '(' { return false; }
        let a = sp.pos + 1;
        let e = css_scan(es, a, hi, ')', -1, -1);
        sp.pos = min(e + 1, hi);
        var ok = false;
        if f >= 0 {
            if str_eq_ascii(es, f, "selector") { ok = css_selects(es, a, e); }
            else if str_eq_ascii(es, f, "font-tech") || str_eq_ascii(es, f, "font-format") { ok = true; }
            else if str_eq_ascii(es, f, "named-feature") {
                var nsp = SelP { pos: a, end: e };
                sp_ws(es, nsp);
                let feat = sp_ident(es, nsp, true);
                sp_ws(es, nsp);
                ok = feat >= 0 && nsp.pos == e && str_eq_ascii(es, feat, "single-axis-scroll-container");
            }
        }
        else { ok = css_supports_part(es, a, e); }
        if neg { ok = !ok; }
        if first { r = ok; } else if any { r = r || ok; } else { r = r && ok; }
        first = false;
    }
    return r;
}
fn css_selects(es: Es&, a: i64, e: i64) -> bool {
    let s = css_text(es, a, e);
    let l = sel_compile(es, s);
    if l < 0 || es.sel[l] != 1 { return false; }
    // a pseudo-element no one knows is one that never matches
    let pe = es.sel[es.sel[l + 1] + 1];
    if pe >= 0 && str_starts_ascii(es, pe, "-webkit-unknown") { return false; }
    for i in a..e { if es.units[i] as i64 == '|' && (i + 1 >= e || es.units[i + 1] as i64 != '|' && es.units[i + 1] as i64 != '=') && i > a && es.units[i - 1] as i64 != '|' && es.units[i - 1] as i64 != '*' && es.sel_ns.len == 0 { return false; } }
    return true;
}
// What is in parentheses: a declaration, or another condition.
recursive fn css_supports_part(es: Es&, a: i64, e: i64) -> bool {
    var sp = SelP { pos: a, end: e };
    sp_ws(es, sp);
    let start = sp.pos;
    let w = sp_ident(es, sp, true);
    let after = sp_unit(es, sp, 0);
    sp_ws(es, sp);
    if sp_unit(es, sp, 0) != ':' {
        if w < 0 || after == '(' || str_eq_ascii(es, w, "not") { return css_supports(es, start, e); }
        return false;
    }
    if w < 0 { return false; }
    let nm = es.strs[w];
    if nm.len > 2 && es.units[nm.start] as i64 == '-' && es.units[nm.start + 1] as i64 == '-' { return true; }
    let a2 = intern(es, w);
    // Validate any namespace prefix inside attr(prefix|name) in @supports.
    var scan = sp.pos + 1;
    while scan + 5 < e {
        if ascii_lower(es.units[scan] as i64) == 'a' && ascii_lower(es.units[scan + 1] as i64) == 't' && ascii_lower(es.units[scan + 2] as i64) == 't' && ascii_lower(es.units[scan + 3] as i64) == 'r' && es.units[scan + 4] as i64 == '(' && (scan == sp.pos + 1 || !is_css_ident(es.units[scan - 1] as i64)) {
            let close = css_scan(es, scan + 5, e, ')', -1, -1);
            var asp = SelP { pos: scan + 5, end: close };
            sp_ws(es, asp);
            let pre = sp_ident(es, asp, false);
            if pre >= 0 && sp_unit(es, asp, 0) == '|' && sp_unit(es, asp, 1) != '=' {
                if sp_prefix(es, pre) < 0 { return false; }
            }
            scan = close + 1;
            continue;
        }
        scan += 1;
    }
    let mark = es.decls.len;
    css_decl(es, a2, sp.pos + 1, e, false);
    let n = es.decls.len - mark;
    es.decls.resize(mark);
    if es.css_ids.contains(a2) || es.css_short.contains(a2) { return n > 0; }
    return es.css_known.contains(a2);
}
