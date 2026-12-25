// Scroll snapping: where a scroll container that asks for it comes to rest.
// Layout moves such containers itself, so that a page which reads a scroll
// position after a change sees where it snapped to. The page's side
// (src/web/6-input.js) asks here before it scrolls, and tells of new targets.
import es_core;
import ks_columns;
import ks_css;
import ks_layout;
import ks_markers;
import ks_place;

const SNAP_START: i64 = 1;
const SNAP_END: i64 = 2;
const SNAP_CENTER: i64 = 3;
// How a scroll says where it goes: to a place, by a distance, or a step that way.
const SNAP_TO: i64 = 0;
const SNAP_BY: i64 = 1;
const SNAP_STEP: i64 = 2;
const SNAP_PAGE: i64 = 4; // a page that way, not past what has not been in sight
const SNAP_LAYOUT: i64 = 3; // not a scroll: what there is to snap to has changed

struct SnapHit { area: i64 = -1, at: f64 = 0.0 }
// Does it say no direction?
fn snap_still(ask: SnapAsk) -> bool { return ask.how == SNAP_TO || ask.how == SNAP_LAYOUT; }
struct SnapAsk { how: i64 = SNAP_TO, fx: f64 = 0.0, fy: f64 = 0.0, tx: f64 = 0.0, ty: f64 = 0.0,
    lead: i64 = -1 // the axis that stands where the two don't fit together
}

fn snap_word(es: Es&, st: i64, name: const u8[:]) -> i64 {
    let v, _which = kept_of(es, st, name, "", "", false);
    return if v >= 0 && !str_eq_ascii(es, v, "none") { v } else { -1 };
}
// Across the lines and along them, from words such as `start none`.
fn snap_aligns(es: Es&, text: i64) -> i64, i64 {
    let s = es.strs[text];
    let mark = es.vt.len;
    css_tokens(es, s.start, s.start + s.len);
    var got: i64[2] = [0, 0];
    let n = min(2, es.vt.len - mark);
    for i in n {
        let t = es.vt[mark + i];
        if t.t != VT_IDENT { continue; }
        got[i] = if str_is_nocase(es, t.s, "start") { SNAP_START } else if str_is_nocase(es, t.s, "end") { SNAP_END }
            else if str_is_nocase(es, t.s, "center") { SNAP_CENTER } else { 0 };
    }
    es.vt.resize(mark);
    return got[0], if n == 1 { got[0] } else { got[1] };
}
// The box whose scrolling moves box b, the root's for the viewport, or -1.
fn snap_scroller(es: const Es&, b: i64) -> i64 {
    var p = anchor_box_cb(es, b);
    while p >= 0 {
        if p == es.root_box || snap_scrolls(es, p) { return p; }
        p = anchor_box_cb(es, p);
    }
    return if es.boxes[b].out == 4 { -1 } else { es.root_box };
}
fn snap_scrolls(es: const Es&, b: i64) -> bool {
    if b == es.root_box { return true; }
    let q = es.boxes[b];
    if q.anon || q.node < 0 || q.kind == BX_TEXT || q.kind == BX_INLINE || to_viewport(es, q.node) { return false; }
    return scrolls(es, b, X_OVERFLOW_X) || scrolls(es, b, X_OVERFLOW_Y);
}
// scroll-padding on one side: 0 top, 1 right, 2 bottom, 3 left.
fn snap_padding(es: Es&, st: i64, side: i64, size: f64) -> f64 {
    let axis = writing_axis(s_kw(es, st, X_WRITING_MODE));
    let rtl = s_kw(es, st, X_DIRECTION) == W_RTL;
    // The side that lines, and what is on them, start from.
    let top = if axis == 0 { 0 } else if axis > 0 { 3 } else { 1 };
    let start = if axis == 0 { if rtl { 1 } else { 3 } } else if rtl != (axis == 2) { 2 } else { 0 };
    var names: i64[4] = [-1; 4];
    names[0] = if side == 0 { atom(es, "scroll-padding-top") } else if side == 1 { atom(es, "scroll-padding-right") }
        else if side == 2 { atom(es, "scroll-padding-bottom") } else { atom(es, "scroll-padding-left") };
    let first = side == top || side == start;
    if (side + top) % 2 == 0 {
        names[1] = if first { atom(es, "scroll-padding-block-start") } else { atom(es, "scroll-padding-block-end") };
        names[2] = atom(es, "scroll-padding-block");
    } else {
        names[1] = if first { atom(es, "scroll-padding-inline-start") } else { atom(es, "scroll-padding-inline-end") };
        names[2] = atom(es, "scroll-padding-inline");
    }
    names[3] = atom(es, "scroll-padding");
    let v = kept_place(es, st, names, false);
    if v < 0 || es.cvars[v].val < 0 { return 0.0; }
    let s = es.strs[es.cvars[v].val];
    let mark = es.vt.len;
    css_tokens(es, s.start, s.start + s.len);
    let n = es.vt.len - mark;
    var px = 0.0;
    if n > 0 {
        var i: i64 = 0;
        if es.cvars[v].name == names[2] { i = if first { 0 } else { n - 1 }; }
        else if es.cvars[v].name == names[3] { i = if side < n { side } else if side == 3 && n > 1 { 1 } else { 0 }; }
        let t = es.vt[mark + i];
        es.cx_st = st; es.cx_lh = st; es.cx_node = es.styles[st].node;
        if t.t == VT_DIM || t.t == VT_FUNC { px = css_calc_tok(es, t, fs_for(es, st), size); }
    }
    es.vt.resize(mark);
    return max(0.0, px);
}
fn snap_mix(h: u64, v: f64) -> u64 { return (h ^ ((v * 64.0) as! i64) as u64) * 1099511628211; }

// The room that a container shows things in, and how far it scrolls.
fn snap_measure(es: Es&, p: SnapPort&, b: i64) {
    let q = es.boxes[b];
    let root = b == es.root_box;
    var w = es.icb.w; var h = es.icb.h;
    if root {
        let x0, x1 = scroll_span(es.doc_w - es.icb.w, es.doc_back);
        let y0, y1 = scroll_span(es.doc_h - es.icb.h, es.doc_up);
        p.x.min = x0; p.x.max = x1; p.y.min = y0; p.y.max = y1;
        p.rtl = es.doc_back;
    } else {
        let g = box_gutters(es, q);
        w = max(0.0, q.w - lb_bl(es, q) - lb_br(es, q) - ((g.l + g.r) as f64));
        h = max(0.0, q.h - lb_bt(es, q) - lb_bb(es, q) - ((g.t + g.b) as f64));
        let rx, ry = scroll_room(es, b);
        let x0, x1 = scroll_span(rx, (q.back & 1) != 0);
        let y0, y1 = scroll_span(ry, (q.back & 2) != 0);
        p.x.min = x0; p.x.max = x1; p.y.min = y0; p.y.max = y1;
        p.rtl = is_rtl(es, b);
    }
    p.x.lo = snap_padding(es, q.st, 3, w); p.x.hi = w - snap_padding(es, q.st, 1, w);
    p.y.lo = snap_padding(es, q.st, 0, h); p.y.hi = h - snap_padding(es, q.st, 2, h);
}
// Where box b is in what box `over` scrolls. A ::before or ::after is not the
// whole of its element.
fn snap_rect(es: Es&, b: i64, over: i64, whole: bool) -> Rect {
    let q = es.boxes[b];
    var r = Rect { x: q.ax, y: q.ay, w: q.w, h: q.h };
    if whole {
        r = placed_rect(es, q.node);
        r.x += es.doc_sx; r.y += es.doc_sy;
    }
    // Into the coordinates of what is scrolled.
    if over != es.root_box {
        let c = es.boxes[over];
        var o = placed_rect(es, c.node);
        o.x += es.doc_sx; o.y += es.doc_sy;
        let kx = if c.w > 0.0 && o.w > 0.0 { c.w / o.w } else { 1.0 };
        let ky = if c.h > 0.0 && o.h > 0.0 { c.h / o.h } else { 1.0 };
        let g = box_gutters(es, c);
        if !whole { o.x = c.ax; o.y = c.ay; }
        r.x = (r.x - o.x) * kx - lb_bl(es, c) - (g.l as f64) + nd_sx(es, c.node);
        r.y = (r.y - o.y) * ky - lb_bt(es, c) - (g.t as f64) + nd_sy(es, c.node);
        r.w *= kx; r.h *= ky;
    } else { r.x -= es.icb.x; r.y -= es.icb.y; }
    return r;
}
fn snap_add(es: Es&, at: i64, a: SnapArea) {
    let p = es.snap_ports[at];
    if p.pair && (a.x.mode == 0 || a.y.mode == 0) { return; }
    let k = es.snap_areas.len;
    if p.last >= 0 { es.snap_areas[p.last].next = k; } else { es.snap_ports[at].first = k; }
    es.snap_ports[at].last = k;
    es.snap_areas.push(a);
}
// The columns of box b are areas of their own, where ::column asks for that.
fn snap_columns(es: Es&, b: i64) {
    let q = es.boxes[b];
    let n = q.node as i64;
    let ext = es.nodes[n].ext;
    if ext < 0 || es.node_ext[ext].columns_now <= 0 || es.nodes[n].style != q.st || es.nodes[n].box != b { return; }
    let counted, wide = columns_said(es, q.st);
    if counted <= 0 && wide < 0.0 { return; }
    let over = if snap_scrolls(es, b) { b } else { snap_scroller(es, b) };
    var at: i64 = -1;
    for i in es.snap_ports.len { if es.snap_ports[i].box == over { at = i; break; } }
    if at < 0 { return; }
    let st = cached_pseudo_style(es, q.st, n, atom(es, "column"));
    if st < 0 { return; }
    let word = snap_word(es, st, "scroll-snap-align");
    if word < 0 { return; }
    let across, along = snap_aligns(es, word);
    if across == 0 && along == 0 { return; }
    let p = es.snap_ports[at];
    let g = box_gutters(es, q);
    var r = Rect { x: lb_pl(es, q), y: lb_pt(es, q), w: 0.0, h: 0.0 };
    if over != b {
        let whole = snap_rect(es, b, over, true);
        r.x += whole.x + lb_bl(es, q) + (g.l as f64); r.y += whole.y + lb_bt(es, q) + (g.t as f64);
    }
    r.w = max(0.0, q.w - lb_bl(es, q) - lb_br(es, q) - lb_pl(es, q) - lb_pr(es, q) - ((g.l + g.r) as f64));
    r.h = max(0.0, q.h - lb_bt(es, q) - lb_bb(es, q) - lb_pt(es, q) - lb_pb(es, q) - ((g.t + g.b) as f64));
    let mode = s_kw(es, q.st, X_WRITING_MODE);
    let down = writing_axis(mode) != 0;
    let room = if down { r.h } else { r.w };
    let _many, size = columns_used(es, q.st, room);
    let pitch = size + columns_gap(es, q.st, room);
    let back = is_rtl(es, b) != (mode == W_SIDEWAYS_LR);
    let stop = kept_is(es, st, "scroll-snap-stop", "always");
    for i in es.node_ext[ext].columns_now as i64 {
        var c = r;
        let to = if back { room - size - column_offset(pitch, i) } else { column_offset(pitch, i) };
        if down { c.y += to; c.h = size; } else { c.x += to; c.w = size; }
        var a = SnapArea { node: n, part: 16 + i, stop: stop };
        a.x = snap_edge(es, st, p, c, true, across, along);
        a.y = snap_edge(es, st, p, c, false, across, along);
        snap_add(es, at, a);
    }
}
// Notes the scroll containers of the document that snap, and what they snap to.
fn snap_gather(es: Es&) {
    es.snap_ports.clear();
    es.snap_areas.clear();
    if es.root_box < 0 { return; }
    snap_gather_boxes(es);
    if es.any_column && es.snap_ports.len > 0 {
        for b in es.boxes.len { if es.boxes[b].node >= 0 && !es.boxes[b].anon { snap_columns(es, b); } }
    }
    for i in es.snap_ports.len { es.snap_ports[i].sig = snap_sig(es, es.snap_ports[i]); }
}
fn snap_gather_boxes(es: Es&) {
    let kind = atom(es, "scroll-snap-type");
    let mode = atom(es, "scroll-snap-align");
    var ports: dictionary<i64, i64> = dictionary<i64, i64> {};
    for b in es.boxes.len {
        let q = es.boxes[b];
        if q.anon || q.node < 0 || q.st < 0 || q.kind == BX_TEXT || es.styles[q.st].vars < 0 || !snap_scrolls(es, b) { continue; }
        let v = kept_place(es, q.st, [kind], false);
        if v < 0 || es.cvars[v].val < 0 || str_is_nocase(es, es.cvars[v].val, "none") { continue; }
        let text: i64 = es.cvars[v].val;
        let root = b == es.root_box;
        let axis = if root { document_axis(es, b) } else { writing_axis(s_kw(es, q.st, X_WRITING_MODE)) };
        var p = SnapPort { owner: if root { es.doc } else { q.node as i64 }, box: b, down: axis != 0 };
        let u = es.strs[text];
        let mark = es.vt.len;
        css_tokens(es, u.start, u.start + u.len);
        for m in mark..es.vt.len {
            let t = es.vt[m];
            if t.t != VT_IDENT { continue; }
            if str_is_nocase(es, t.s, "pair") { p.pair = true; p.x.on = true; p.y.on = true; }
            else if str_is_nocase(es, t.s, "both") { p.x.on = true; p.y.on = true; }
            else if str_is_nocase(es, t.s, "x") { p.x.on = true; }
            else if str_is_nocase(es, t.s, "y") { p.y.on = true; }
            else if str_is_nocase(es, t.s, "block") { if p.down { p.x.on = true; } else { p.y.on = true; } }
            else if str_is_nocase(es, t.s, "inline") { if p.down { p.y.on = true; } else { p.x.on = true; } }
            else if str_is_nocase(es, t.s, "mandatory") { p.strict = true; }
        }
        es.vt.resize(mark);
        snap_measure(es, p, b);
        p.x.near = if p.strict { 1.0e30 } else { (p.x.hi - p.x.lo) / 3.0 };
        p.y.near = if p.strict { 1.0e30 } else { (p.y.hi - p.y.lo) / 3.0 };
        p.back = axis < 0;
        ports.insert(b, es.snap_ports.len);
        es.snap_ports.push(p);
    }
    if es.snap_ports.len == 0 { return; }
    for b in es.boxes.len {
        let q = es.boxes[b];
        if q.anon || q.node < 0 || q.st < 0 || q.kind == BX_TEXT || b == es.root_box || es.styles[q.st].vars < 0 { continue; }
        let v = kept_place(es, q.st, [mode], false);
        if v < 0 || es.cvars[v].val < 0 || str_is_nocase(es, es.cvars[v].val, "none") { continue; }
        let across, along = snap_aligns(es, es.cvars[v].val);
        if across == 0 && along == 0 { continue; }
        let whole = es.nodes[q.node].style == q.st;
        if whole && es.nodes[q.node].box != b { continue; }
        let over = snap_scroller(es, b);
        let at = if over >= 0 { dict_or(ports, over, -1) } else { -1 };
        if at < 0 { continue; }
        let p = es.snap_ports[at];
        let r = snap_rect(es, b, over, whole);
        var a = SnapArea { node: q.node, part: if whole { 0 } else if st_before(es, es.nodes[q.node].style) == q.st { 1 } else { 2 } };
        a.stop = kept_is(es, q.st, "scroll-snap-stop", "always");
        a.x = snap_edge(es, q.st, p, r, true, across, along);
        a.y = snap_edge(es, q.st, p, r, false, across, along);
        snap_add(es, at, a);
    }
}
// What the snapping of a container depends on, in one number.
fn snap_sig(es: const Es&, p: SnapPort) -> u64 {
    var h: u64 = 14695981039346656037;
    for v in [p.x.lo, p.x.hi, p.x.min, p.x.max, p.x.near, p.y.lo, p.y.hi, p.y.min, p.y.max, p.y.near] { h = snap_mix(h, min(v, 1.0e9)); }
    h = snap_mix(h, (if p.x.on { 1.0 } else { 0.0 }) + (if p.y.on { 2.0 } else { 0.0 }) + (if p.pair { 4.0 } else { 0.0 }));
    var k = p.first;
    while k >= 0 {
        let a = es.snap_areas[k];
        for v in [a.node as f64, a.part as f64, a.x.lo, a.x.hi, a.x.mode as f64, a.y.lo, a.y.hi, a.y.mode as f64] { h = snap_mix(h, v); }
        k = a.next;
    }
    return h;
}
fn kept_is(es: Es&, st: i64, name: const u8[:], word: const u8[:]) -> bool {
    let v, _which = kept_of(es, st, name, "", "", false);
    return v >= 0 && str_is_nocase(es, v, word);
}
// The area of something at r on one axis, with its scroll-margin.
fn snap_edge(es: Es&, st: i64, p: SnapPort, r: Rect, x: bool, across: i64, along: i64) -> SnapSide {
    var s = SnapSide {};
    if x {
        s.lo = r.x - s_len(es, st, X_SCROLL_MARGIN_LEFT, 0.0); s.hi = r.x + r.w + s_len(es, st, X_SCROLL_MARGIN_RIGHT, 0.0);
        snap_place(s, p.x, if p.down { across } else { along }, if p.down { p.back } else { p.rtl });
    } else {
        s.lo = r.y - s_len(es, st, X_SCROLL_MARGIN_TOP, 0.0); s.hi = r.y + r.h + s_len(es, st, X_SCROLL_MARGIN_BOTTOM, 0.0);
        snap_place(s, p.y, if p.down { along } else { across }, p.down && p.rtl);
    }
    return s;
}
fn snap_place(s: SnapSide&, v: SnapView, mode: i64, back: bool) {
    s.mode = if v.on { mode } else { 0 };
    let end = (mode == SNAP_END) != back;
    let at = if mode == SNAP_CENTER { (s.lo + s.hi - v.lo - v.hi) / 2.0 } else if end { s.hi - v.hi } else { s.lo - v.lo };
    s.raw = at;
    s.at = max(v.min, min(at, v.max));
}

fn snap_side(a: SnapArea, axis: i64) -> SnapSide { return if axis == 0 { a.x } else { a.y }; }
fn snap_view(p: SnapPort, axis: i64) -> SnapView { return if axis == 0 { p.x } else { p.y }; }
// Is area a in sight on an axis while the container is at `at`?
fn snap_seen(s: SnapSide, v: SnapView, at: f64) -> bool {
    return s.lo - v.hi <= at && s.hi - v.lo >= at;
}
// Two places, one on each axis: is what each belongs to in sight at both?
fn snap_agree(es: const Es&, p: SnapPort, axis: i64, one: SnapHit, other: SnapHit) -> bool {
    if other.area >= 0 && !snap_seen(snap_side(es.snap_areas[other.area], axis), snap_view(p, axis), one.at) { return false; }
    return snap_seen(snap_side(es.snap_areas[one.area], 1 - axis), snap_view(p, 1 - axis), other.at);
}
fn snap_covers(s: SnapSide, v: SnapView, at: f64) -> bool { return s.lo - v.lo <= at && s.hi - v.hi >= at; }
// Within an area larger than the container, the place nearest to `at` where
// the area fills it without a part of something else that asks to snap.
fn snap_inside(es: const Es&, p: SnapPort, axis: i64, k: i64, at: f64) -> f64, bool {
    let v = snap_view(p, axis);
    let s = snap_side(es.snap_areas[k], axis);
    let lo = s.lo - v.lo;
    let hi = s.hi - v.hi;
    if lo > hi { return 0.0, false; }
    let base = max(lo, min(at, hi));
    var before = -1.0e30; var after = 1.0e30;
    var from = lo; var till = hi;
    var i = p.first;
    while i >= 0 {
        let a = es.snap_areas[i];
        let t = snap_side(a, axis);
        // What is around it is no part of what stands in it.
        if i != k && t.mode != 0 && !(t.lo <= s.lo && t.hi >= s.hi) {
            if t.raw <= base { before = max(before, t.raw); from = max(from, t.hi - v.lo); }
            else { after = min(after, t.raw); till = min(till, t.lo - v.hi); }
        }
        i = a.next;
    }
    if after - before <= v.hi - v.lo { return 0.0, false; }
    let to = max(from, min(base, till));
    // Asked for as it is: the end of what can be scrolled is as good.
    if base == at && to == base { return max(v.min, min(to, v.max)), true; }
    return to, to >= max(lo, v.min) && to <= min(hi, v.max) && (to == base || base == at);
}
// Offsets are whole numbers, and places needn't be: half a pixel is no way.
fn snap_ahead(from: f64, at: f64, way: f64) -> bool { return if way > 0.0 { at - from > 0.5 } else { from - at > 0.5 }; }
fn snap_nearest(es: const Es&, p: SnapPort, axis: i64, ask: SnapAsk, other: SnapHit, stops: bool) -> SnapHit {
    let from = if axis == 0 { ask.fx } else { ask.fy };
    let to = if axis == 0 { ask.tx } else { ask.ty };
    let step = ask.how == SNAP_STEP || stops;
    let base = if step { from } else { to };
    let v = snap_view(p, axis);
    let way = if snap_still(ask) { 0.0 } else { to - from };
    var best = SnapHit {};
    var least = v.near;
    var k = p.first;
    while k >= 0 {
        let a = es.snap_areas[k];
        let s = snap_side(a, axis);
        if s.mode != 0 && (!stops || a.stop) {
            var hit = SnapHit { area: k, at: s.at };
            var tries = 1;
            if !stops && s.hi - s.lo > v.hi - v.lo {
                let at, ok = snap_inside(es, p, axis, k, to);
                if ok {
                    let there = SnapHit { area: k, at: at };
                    let far = abs(at - to);
                    let ahead = way == 0.0 || snap_ahead(from, at, way);
                    let d = if step { abs(at - base) } else { far };
                    if ahead && d <= least && (best.area < 0 || d < least) && (way != 0.0 && (s.at - from) * way <= 0.0 || d < abs(s.at - base)) && (at == to || snap_agree(es, p, axis, there, other)) { best = there; least = d; }
                }
            }
            let ahead = way == 0.0 || snap_ahead(from, hit.at, way);
            let d = abs(hit.at - base);
            if ahead && (d < least || best.area < 0 && d <= least) && snap_agree(es, p, axis, hit, other) { best = hit; least = d; }
        }
        k = a.next;
    }
    return best;
}
recursive fn snap_closest(es: const Es&, p: SnapPort, axis: i64, ask: SnapAsk, other: SnapHit) -> SnapHit {
    if ask.how == SNAP_PAGE {
        var by = ask;
        by.how = SNAP_BY;
        let v = snap_view(p, axis);
        let hit = snap_closest(es, p, axis, by, other);
        if hit.area >= 0 && abs(hit.at - (if axis == 0 { ask.fx } else { ask.fy })) <= v.hi - v.lo { return hit; }
        by.how = SNAP_STEP;
        return snap_closest(es, p, axis, by, other);
    }
    var hit = snap_nearest(es, p, axis, ask, other, false);
    let from = if axis == 0 { ask.fx } else { ask.fy };
    if ask.how == SNAP_BY && hit.area >= 0 {
        let stop = snap_nearest(es, p, axis, ask, other, true);
        if stop.area >= 0 && abs(stop.at - from) < abs(hit.at - from) { hit = stop; }
    }
    if hit.area < 0 && !snap_still(ask) && p.strict {
        // Nothing lies that way: stay with what is nearest.
        var back = ask;
        back.how = SNAP_TO;
        back.tx = ask.fx; back.ty = ask.fy;
        hit = snap_nearest(es, p, axis, back, other, false);
    }
    return hit;
}
// Both axes snap to the same thing with `pair`.
fn snap_pair(es: const Es&, p: SnapPort, ask: SnapAsk) -> i64 {
    let dx = ask.tx - ask.fx; let dy = ask.ty - ask.fy;
    let long = sqrt(dx * dx + dy * dy);
    var best: i64 = -1; var least = 1.0e30;
    for pass in 2 {
        let aimed = pass == 0 && !snap_still(ask) && long > 0.0;
        if pass == 0 && !aimed { continue; }
        var k = p.first;
        while k >= 0 {
            let a = es.snap_areas[k];
            let x = a.x.at - ask.tx; let y = a.y.at - ask.ty;
            var d = sqrt(x * x + y * y);
            var ok = abs(x) <= p.x.near && abs(y) <= p.y.near;
            if aimed {
                // Off the way that it goes counts more than how far it is.
                let gx = a.x.at - ask.fx; let gy = a.y.at - ask.fy;
                let far = sqrt(gx * gx + gy * gy);
                let along = if far > 0.0 { (gx * dx + gy * dy) / (far * long) } else { 0.0 };
                ok = ok && along > 0.0;
                d = (1.0 - along) * 1.0e6 + d;
            }
            if ok && d < least { best = k; least = d; }
            k = a.next;
        }
        if best >= 0 { break; }
    }
    return best;
}
// Where a container goes that is asked for `ask`, with x and y saying on which
// axes it moves. First what it was snapped to, if anything.
fn snap_find(es: const Es&, p: SnapPort, ask: SnapAsk, on_x: bool, on_y: bool, keep_x: i64, keep_y: i64) -> SnapHit, SnapHit {
    var x = SnapHit { at: ask.tx }; var y = SnapHit { at: ask.ty };
    if p.pair {
        let k = if keep_x >= 0 { keep_x } else { snap_pair(es, p, ask) };
        if k < 0 { return x, y; }
        return SnapHit { area: k, at: es.snap_areas[k].x.at }, SnapHit { area: k, at: es.snap_areas[k].y.at };
    }
    let want_x = on_x && p.x.on; let want_y = on_y && p.y.on;
    let rest_x = SnapHit { at: max(p.x.min, min(ask.tx, p.x.max)) };
    let rest_y = SnapHit { at: max(p.y.min, min(ask.ty, p.y.max)) };
    if want_y { y = if keep_y >= 0 { snap_kept(es, p, 1, keep_y, ask.ty) } else { snap_closest(es, p, 1, ask, rest_x) }; }
    if want_x {
        if keep_x >= 0 { x = snap_kept(es, p, 0, keep_x, ask.tx); }
        else { x = snap_closest(es, p, 0, ask, rest_y); }
    }
    // Something can be in sight only where the other axis goes.
    if want_x && want_y && (x.area < 0) != (y.area < 0) {
        if x.area < 0 { x = snap_closest(es, p, 0, ask, y); } else { y = snap_closest(es, p, 1, ask, x); }
    }
    if want_x && want_y && x.area < 0 && y.area < 0 && snap_still(ask) {
        // Nothing is in sight from here. Go to what asks for both axes.
        var k = p.first;
        var least_x = p.x.near; var least_y = p.y.near;
        while k >= 0 {
            let a = es.snap_areas[k];
            let dx = abs(a.x.at - ask.tx); let dy = abs(a.y.at - ask.ty);
            let nearer = dy < least_y || dy == least_y && dx < least_x;
            if a.x.mode != 0 && a.y.mode != 0 && dx <= p.x.near && dy <= p.y.near && (nearer || x.area < 0) {
                x = SnapHit { area: k, at: a.x.at }; y = SnapHit { area: k, at: a.y.at };
                least_x = dx; least_y = dy;
            }
            k = a.next;
        }
        if x.area >= 0 { return x, y; }
    }
    // One axis finds something: the other doesn't leave for where nothing is.
    let stays = p.strict && !snap_still(ask) && want_x && want_y;
    if x.area < 0 { x.at = if stays && y.area >= 0 { ask.fx } else { ask.tx }; }
    if y.area < 0 { y.at = if stays && x.area >= 0 { ask.fy } else { ask.ty }; }
    if x.area >= 0 && y.area >= 0 && !(snap_agree(es, p, 0, x, y) && snap_agree(es, p, 1, y, x)) {
        // One of the two stands, and the other axis has to find something with it.
        let first_x = if ask.lead >= 0 { ask.lead == 0 } else if (keep_x >= 0) != (keep_y >= 0) { keep_x >= 0 } else if ask.how == SNAP_LAYOUT { p.down && keep_x >= 0 } else { abs(x.at - ask.tx) <= abs(y.at - ask.ty) };
        if first_x { y = snap_closest(es, p, 1, ask, x); if y.area < 0 { y.at = ask.ty; } }
        else { x = snap_closest(es, p, 0, ask, y); if x.area < 0 { x.at = ask.tx; } }
    }
    return x, y;
}
fn snap_kept(es: const Es&, p: SnapPort, axis: i64, k: i64, at: f64) -> SnapHit {
    let s = snap_side(es.snap_areas[k], axis);
    let v = snap_view(p, axis);
    if s.hi - s.lo > v.hi - v.lo {
        let to, ok = snap_inside(es, p, axis, k, at);
        if ok && abs(to - at) <= abs(s.at - at) { return SnapHit { area: k, at: to }; }
    }
    return SnapHit { area: k, at: s.at };
}

// Does the container at `at` go where area k goes, that it was snapped to?
// Not when it could not reach that for the end of the scrolling and it is far,
// nor when something else has come into view within it.
// Of what it rested at before the layout changed, what has the focus or is the
// page's target now. Neither has to be there when it comes to rest.
fn snap_wanted(es: Es&, p: SnapPort, axis: i64) -> i64, i64 {
    let t = dict_or(es.targets, es.shown, -1);
    let target = if t <= -2 { -2 - t } else { -1 };
    var best: i64 = -1; var rank: i64 = 0;
    if es.focus < 0 && target < 0 { return best, rank; }
    for i in es.snap_ties.len {
        let tie = es.snap_ties[i];
        if tie.owner != p.owner || tie.axis != axis { continue; }
        let r = (if es.focus >= 0 && snap_holds(es, tie.node, es.focus) { 2 } else { 0 }) + (if target >= 0 && snap_holds(es, tie.node, target) { 1 } else { 0 });
        if r <= rank { continue; }
        var k = p.first;
        while k >= 0 {
            let a = es.snap_areas[k];
            if a.node == tie.node && a.part == tie.part && snap_side(a, axis).mode != 0 { best = k; rank = r; break; }
            k = a.next;
        }
    }
    return best, rank;
}
fn snap_holds_on(es: const Es&, p: SnapPort, axis: i64, k: i64, at: f64, short: bool) -> bool {
    let to = snap_kept(es, p, axis, k, at).at;
    let v = snap_view(p, axis);
    if short && abs(to - at) > v.near { return false; }
    return abs(to - at) < 1.0 || !snap_covers(snap_side(es.snap_areas[k], axis), v, at);
}
fn snap_state(es: Es&, owner: i64) -> i64 {
    // They are mostly asked for in turn.
    let many = es.snaps.len;
    for k in many {
        let i = (es.snap_last + k) % many;
        if es.snaps[i].owner == owner { es.snap_last = i + 1; return i; }
    }
    es.snaps.push(SnapState { doc: es.doc, owner: owner });
    es.snap_last = 0;
    return es.snaps.len - 1;
}
fn snap_same(a: SnapArea, t: SnapTarget) -> bool { return a.node == t.node && a.part == t.part; }
fn snap_holds(es: Es&, a: i64, n: i64) -> bool {
    var c = n;
    while c >= 0 { if c == a { return true; } c = flat_up(es, c); }
    return false;
}
// Of the areas that the container rests at on an axis, the one that it follows:
// first what has the focus, then the page's target, then what is inside of the
// others, then what it rests at on both axes, then the first of the page.
fn snap_choose(es: Es&, p: SnapPort, axis: i64, x: f64, y: f64) -> i64 {
    let v = snap_view(p, axis);
    let at = if axis == 0 { x } else { y };
    let across = if axis == 0 { y } else { x };
    let t = dict_or(es.targets, es.shown, -1);
    let target = if t <= -2 { -2 - t } else { -1 };
    var best: i64 = -1; var rank: i64 = -1;
    var k = p.first;
    while k >= 0 {
        let a = es.snap_areas[k];
        let s = snap_side(a, axis); let o = snap_side(a, 1 - axis);
        let w = snap_view(p, 1 - axis);
        if s.mode != 0 && snap_rests(s, v, at) && snap_seen(o, w, across) {
            var r: i64 = 0;
            if es.focus >= 0 && snap_holds(es, a.node, es.focus) { r += 8; }
            if target >= 0 && snap_holds(es, a.node, target) { r += 4; }
            if o.mode != 0 && snap_rests(o, w, across) { r += 1; }
            let inner = best >= 0 && a.node != es.snap_areas[best].node && snap_holds(es, es.snap_areas[best].node, a.node);
            if best < 0 || (if inner { r / 4 >= rank / 4 } else { r > rank }) { best = k; rank = r; }
        }
        k = a.next;
    }
    return best;
}
fn snap_rests(s: SnapSide, v: SnapView, at: f64) -> bool {
    return abs(s.at - at) < 1.0 || s.hi - s.lo > v.hi - v.lo && s.lo - v.lo - 1.0 < at && s.hi - v.hi + 1.0 > at;
}
fn snap_offsets(es: const Es&, owner: i64) -> f64, f64 {
    return if owner == es.doc { es.doc_sx } else { nd_sx(es, owner) }, if owner == es.doc { es.doc_sy } else { nd_sy(es, owner) };
}
fn snap_target(es: const Es&, p: SnapPort, axis: i64, k: i64, at: f64) -> SnapTarget {
    if k < 0 { return SnapTarget {}; }
    let a = es.snap_areas[k];
    let s = snap_side(a, axis);
    return SnapTarget { node: a.node, part: a.part, short: abs(s.raw - at) >= 1.0 && !snap_covers(s, snap_view(p, axis), at) };
}
// Notes what a container is snapped to where it is now.
fn snap_settle(es: Es&, p: SnapPort) {
    let i = snap_state(es, p.owner);
    let x, y = snap_offsets(es, p.owner);
    let ax = if p.x.on { snap_choose(es, p, 0, x, y) } else { -1 };
    let ay = if p.y.on { snap_choose(es, p, 1, x, y) } else { -1 };
    es.snaps[i].x = snap_target(es, p, 0, ax, x);
    es.snaps[i].y = snap_target(es, p, 1, ay, y);
    es.snaps[i].down = p.down;
    es.snaps[i].at_x = x; es.snaps[i].at_y = y;
    snap_tie(es, p);
}
// Notes all that it rests at.
fn snap_tie(es: Es&, p: SnapPort) {
    let x, y = snap_offsets(es, p.owner);
    let state = snap_state(es, p.owner);
    var end = 0;
    if es.snaps[state].ties == 0 { end = es.snap_ties.len; }
    else { for at in es.snap_ties.len { let t = es.snap_ties[at]; if t.owner != p.owner { es.snap_ties[end] = t; end += 1; } } }
    es.snap_ties.resize(end);
    for axis in 2 {
        let v = snap_view(p, axis);
        let at = if axis == 0 { x } else { y }; let across = if axis == 0 { y } else { x };
        var k = p.first;
        while k >= 0 {
            let a = es.snap_areas[k];
            let s = snap_side(a, axis);
            if s.mode != 0 && snap_rests(s, v, at) && snap_seen(snap_side(a, 1 - axis), snap_view(p, 1 - axis), across) {
                es.snap_ties.push(SnapTie { owner: p.owner, axis: axis, node: a.node, part: a.part });
            }
            k = a.next;
        }
    }
    es.snaps[state].ties = es.snap_ties.len - end;
}
// Is what it is snapped to only around it, not where it asks to be?
fn snap_loose(es: const Es&, p: SnapPort, axis: i64, i: i64) -> bool {
    let t = if axis == 0 { es.snaps[i].x } else { es.snaps[i].y };
    let x, y = snap_offsets(es, p.owner);
    var k = p.first;
    while k >= 0 {
        if snap_same(es.snap_areas[k], t) { return abs(snap_side(es.snap_areas[k], axis).at - (if axis == 0 { x } else { y })) >= 1.0; }
        k = es.snap_areas[k].next;
    }
    return true;
}
// scroll-initial-target: until something scrolls it, a container shows the
// first of what asks for that.
fn start_adjust(es: Es&) -> bool {
    if es.print || es.root_box < 0 { return false; }
    var moved = false;
    for i in es.starts.len { if es.starts[i].doc == es.doc { es.starts[i].seen = false; } }
    for b in es.boxes.len {
        let q = es.boxes[b];
        if q.anon || q.node < 0 || q.st < 0 || q.kind == BX_TEXT || b == es.root_box || es.styles[q.st].vars < 0 { continue; }
        if es.nodes[q.node].style != q.st || es.nodes[q.node].box != b || !kept_is(es, q.st, "scroll-initial-target", "nearest") { continue; }
        let over = snap_scroller(es, b);
        if over < 0 { continue; }
        let root = over == es.root_box;
        let owner = if root { es.doc } else { es.boxes[over].node as i64 };
        let ext = es.nodes[owner].ext;
        if ext >= 0 && es.node_ext[ext].scrolled { continue; }
        var at: i64 = -1;
        for i in es.starts.len { if es.starts[i].owner == owner { at = i; } }
        if at >= 0 && es.starts[at].seen { continue; }
        let r = snap_rect(es, b, over, true);
        var p = SnapPort { owner: owner, box: over, down: (if root { document_axis(es, over) } else { writing_axis(s_kw(es, es.boxes[over].st, X_WRITING_MODE)) }) != 0 };
        snap_measure(es, p, over);
        p.x.on = true; p.y.on = true;
        p.back = (if root { document_axis(es, over) } else { writing_axis(s_kw(es, es.boxes[over].st, X_WRITING_MODE)) }) < 0;
        let v = snap_word(es, q.st, "scroll-snap-align");
        var across = SNAP_START; var along = SNAP_START;
        if v >= 0 { let a, b = snap_aligns(es, v); if a != 0 { across = a; } if b != 0 { along = b; } }
        let x = snap_edge(es, q.st, p, r, true, across, along); let y = snap_edge(es, q.st, p, r, false, across, along);
        let nx = floor(x.at + 0.5); let ny = floor(y.at + 0.5);
        let start = SnapStart { doc: es.doc, owner: owner, node: q.node, x: nx, y: ny, seen: true };
        if at < 0 { at = es.starts.len; es.starts.push(start); }
        else {
            // It can snap to somewhere else from there.
            let was = es.starts[at];
            es.starts[at] = start;
            es.starts[at].moved = was.moved;
            if was.node == q.node && was.x == nx && was.y == ny { continue; }
        }
        if scroll_offset(es, owner, nx, ny, false) { moved = true; es.starts[at].moved = true; }
    }
    var end = 0;
    for i in es.starts.len { let t = es.starts[i]; if t.doc == es.doc && !t.seen { continue; } es.starts[end] = t; end += 1; }
    es.starts.resize(end);
    return moved;
}
// After layout: containers whose snap areas are not where they were follow
// what they are snapped to, or snap to what is nearest.
fn snap_adjust(es: Es&) -> bool {
    if es.print || !es.has_scroll_snap && es.snaps.len == 0 { return false; }
    snap_gather(es);
    es.snap_ver = es.layout_ver; es.snap_doc = es.doc;
    var moved = false;
    for i in es.snaps.len { if es.snaps[i].doc == es.doc { es.snaps[i].seen = false; } }
    for at in es.snap_ports.len {
        let p = es.snap_ports[at];
        let i = snap_state(es, p.owner);
        es.snaps[i].seen = true;
        if es.snaps[i].held || es.snaps[i].sig == p.sig { continue; }
        es.snaps[i].sig = p.sig;
        es.snaps[i].asked = false;
        let cx, cy = snap_offsets(es, p.owner);
        var keep_x: i64 = -1; var keep_y: i64 = -1;
        var k = p.first;
        while k >= 0 {
            let a = es.snap_areas[k];
            if a.x.mode != 0 && snap_same(a, es.snaps[i].x) && snap_holds_on(es, p, 0, k, cx, es.snaps[i].x.short) { keep_x = k; }
            if a.y.mode != 0 && snap_same(a, es.snaps[i].y) && snap_holds_on(es, p, 1, k, cy, es.snaps[i].y.short) { keep_y = k; }
            k = a.next;
        }
        let wanted_x, rank_x = snap_wanted(es, p, 0); let wanted_y, rank_y = snap_wanted(es, p, 1);
        let lead: i64 = if rank_x == rank_y { -1 } else if rank_x > rank_y { 0 } else { 1 };
        if wanted_x >= 0 { keep_x = wanted_x; }
        if wanted_y >= 0 { keep_y = wanted_y; }
        let x, y = snap_find(es, p, SnapAsk { how: SNAP_LAYOUT, fx: cx, fy: cy, tx: cx, ty: cy, lead: lead }, true, true, keep_x, keep_y);
        let nx = floor(max(p.x.min, min(x.at, p.x.max)) + 0.5); let ny = floor(max(p.y.min, min(y.at, p.y.max)) + 0.5);
        if (abs(x.at - cx) >= 0.5 || abs(y.at - cy) >= 0.5) && (nx != cx || ny != cy) {
            // What it follows it keeps up with. To something new it can take its time.
            if (nx == cx || keep_x < 0) && (ny == cy || keep_y < 0) && str_eq_ascii(es, s_kw(es, es.boxes[p.box].st, X_SCROLL_BEHAVIOR), "smooth") {
                es.snaps[i].asked = true; es.snaps[i].to_x = nx; es.snaps[i].to_y = ny;
                continue;
            }
            // What keeps still when things are added goes by the new place.
            anchor_watch(es, p.owner, nx, ny);
            if !scroll_offset(es, p.owner, nx, ny, false) { continue; }
            moved = true;
            es.snaps[i].moved = true;
        }
        if (keep_x < 0 && p.x.on) || (keep_y < 0 && p.y.on) || nx != es.snaps[i].at_x || ny != es.snaps[i].at_y || wanted_x >= 0 || wanted_y >= 0 {
            snap_settle(es, p);
            // What it came to inside of counts for more than what is just around that.
            if keep_x < 0 && x.area >= 0 && snap_loose(es, p, 0, i) { es.snaps[i].x = snap_target(es, p, 0, x.area, nx); }
            if keep_y < 0 && y.area >= 0 && snap_loose(es, p, 1, i) { es.snaps[i].y = snap_target(es, p, 1, y.area, ny); }
        }
    }
    var end = 0;
    for i in es.snaps.len {
        var s = es.snaps[i];
        if s.doc == es.doc && !s.seen {
            if s.ties > 0 {
                var kept = 0;
                for k in es.snap_ties.len { let t = es.snap_ties[k]; if t.owner != s.owner { es.snap_ties[kept] = t; kept += 1; } }
                es.snap_ties.resize(kept);
                s.ties = 0;
            }
            // It snaps no longer. One without a box is not heard of again.
            if s.owner != es.doc && es.nodes[s.owner].box < 0 { continue; }
            s.x = SnapTarget {}; s.y = SnapTarget {}; s.sig = 0;
            if s.told_x.node < 0 && s.told_y.node < 0 && !s.moved && !s.held { continue; }
        }
        es.snaps[end] = s;
        end += 1;
    }
    es.snaps.resize(end);
    return moved;
}
fn snap_port(es: Es&, n: i64) -> i64 {
    layout_update(es);
    if !es.has_scroll_snap && es.snaps.len == 0 { return -1; }
    if es.snap_ver != es.layout_ver || es.snap_doc != es.doc { snap_gather(es); es.snap_ver = es.layout_ver; es.snap_doc = es.doc; }
    let owner = if n == doc_element(es) || n == scroll_node(es) { es.doc } else { n };
    for i in es.snap_ports.len { if es.snap_ports[i].owner == owner { return i; } }
    return -1;
}
fn snap_after_scroll(es: Es&, n: i64) {
    for i in es.starts.len { if es.starts[i].owner == (if n == scroll_node(es) { es.doc } else { n }) { es.starts[i].moved = false; } }
    if !es.has_scroll_snap { return; }
    let at = snap_port(es, n);
    if at < 0 { return; }
    let p = es.snap_ports[at];
    let i = snap_state(es, p.owner);
    if !es.snaps[i].held { snap_settle(es, p); }
    es.snaps[i].moved = false; // the page hears of this scroll
    es.snaps[i].asked = false;
}
// A page knows the element that a marker is of, not the marker.
fn snap_node(es: Es&, t: SnapTarget) -> Val {
    var n = t.node;
    while n >= 0 && is_part(es, n) { n = es.nodes[n].parent; }
    return if n >= 0 { v_node(es, n) } else { v_null() };
}
fn snap_push_targets(es: Es&, o: i64, down: bool, x: SnapTarget, y: SnapTarget) {
    let across = snap_node(es, if down { x } else { y });
    el_push(es, o, across);
    let along = snap_node(es, if down { y } else { x });
    el_push(es, o, along);
}
// Two of the parts of one element are different things to snap to.
fn snap_key(node: i64, part: i64) -> f64 { return if node >= 0 { (node * 65536 + part) as f64 } else { -1.0 }; }
fn snap_part(es: const Es&, k: i64) -> f64 { return if k >= 0 { snap_key(es.snap_areas[k].node, es.snap_areas[k].part) } else { -1.0 }; }
fn native_snap(es: Es&, id: i64, a0: Val, a1: Val, a2: Val, a3: Val, a4: Val) -> Val {
    if id == 1690 {
        // snapTo(element, x, y, how, axes): where it comes to rest, or null for
        // one that doesn't snap; then what it snaps to across and along the lines,
        // and which part of that
        let n = node_of(es, a0);
        let at = if n >= 0 { snap_port(es, n) } else { -1 };
        if at < 0 { return v_null(); }
        let p = es.snap_ports[at];
        let cx, cy = snap_offsets(es, p.owner);
        let axes = a4.n as! i64;
        let ask = SnapAsk { how: a3.n as! i64, fx: cx, fy: cy, tx: a1.n, ty: a2.n };
        let x, y = snap_find(es, p, ask, (axes & 1) != 0, (axes & 2) != 0, -1, -1);
        let nx = if x.area >= 0 { floor(x.at + 0.5) } else { x.at };
        let ny = if y.area >= 0 { floor(y.at + 0.5) } else { y.at };
        let ax = snap_choose(es, p, 0, max(p.x.min, min(nx, p.x.max)), max(p.y.min, min(ny, p.y.max)));
        let ay = snap_choose(es, p, 1, max(p.x.min, min(nx, p.x.max)), max(p.y.min, min(ny, p.y.max)));
        let o = array_new(es);
        el_push(es, o, v_num(nx)); el_push(es, o, v_num(ny));
        snap_push_targets(es, o, p.down, if ax >= 0 { SnapTarget { node: es.snap_areas[ax].node } } else { SnapTarget {} },
            if ay >= 0 { SnapTarget { node: es.snap_areas[ay].node } } else { SnapTarget {} });
        el_push(es, o, v_num(snap_part(es, if p.down { ax } else { ay }))); el_push(es, o, v_num(snap_part(es, if p.down { ay } else { ax })));
        return v_obj(o);
    }
    if id == 1691 {
        // snapNews(): each container that is snapped to something new, and what
        // to across and along the lines
        layout_update(es);
        var o: i64 = -1;
        for i in es.snaps.len {
            let s = es.snaps[i];
            if s.doc != es.doc || s.held || s.x.node == s.told_x.node && s.x.part == s.told_x.part && s.y.node == s.told_y.node && s.y.part == s.told_y.part { continue; }
            es.snaps[i].told_x = s.x; es.snaps[i].told_y = s.y;
            if o < 0 { o = array_new(es); }
            let owner = v_node(es, s.owner);
            el_push(es, o, owner);
            snap_push_targets(es, o, s.down, s.x, s.y);
            let across = if s.down { s.x } else { s.y }; let along = if s.down { s.y } else { s.x };
            el_push(es, o, v_num(snap_key(across.node, across.part))); el_push(es, o, v_num(snap_key(along.node, along.part)));
        }
        return if o >= 0 { v_obj(o) } else { v_null() };
    }
    if id == 1693 {
        // snapAsks(): each container that is to move somewhere smoothly, and where
        layout_update(es);
        let o = array_new(es);
        for i in es.snaps.len {
            let s = es.snaps[i];
            if s.doc != es.doc || !s.asked { continue; }
            es.snaps[i].asked = false;
            if s.held { continue; }
            let owner = v_node(es, s.owner);
            el_push(es, o, owner); el_push(es, o, v_num(s.to_x)); el_push(es, o, v_num(s.to_y));
        }
        return v_obj(o);
    }
    // snapHold(element, held): a gesture or an animation has it, or lets it go
    let n = node_of(es, a0);
    let at = if n >= 0 { snap_port(es, n) } else { -1 };
    if at < 0 { return v_undef(); }
    let i = snap_state(es, es.snap_ports[at].owner);
    let held = truthy(es, a1);
    let was = es.snaps[i].held;
    es.snaps[i].held = held;
    if was && !held { let p = es.snap_ports[at]; snap_settle(es, p); }
    return v_undef();
}
