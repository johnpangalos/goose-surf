// Fieldsets: the legend that is on the border, and what makes way for it.
import ks_columns;

// The legend that goes on the border of b, if b is a fieldset with one: the
// first that is neither afloat nor placed.
fn legend_of(es: const Es&, b: i64) -> i64 {
    let node = es.boxes[b].node;
    if es.boxes[b].anon || node < 0 || !is_el(es, node, A_FIELDSET) { return -1; }
    var c = es.boxes[b].first;
    while c >= 0 {
        if !es.boxes[c].anon && es.boxes[c].kind != BX_TEXT && es.boxes[c].out == 0 && is_el(es, es.boxes[c].node, A_LEGEND) &&
            s_kw(es, es.boxes[c].st, X_FLOAT) == W_NONE { return c; }
        c = es.boxes[c].next;
    }
    return -1;
}
fn is_legend(es: const Es&, b: i64) -> bool {
    let node = es.boxes[b].node;
    let parent = es.boxes[b].parent;
    if es.boxes[b].anon || node < 0 || parent < 0 || !is_el(es, node, A_LEGEND) { return false; }
    return legend_of(es, parent) == b;
}
// Takes child c out of b's list, and tells what came before it.
fn box_unlink(es: Es&, b: i64, c: i64) -> i64 {
    var before: i64 = -1;
    var k = es.boxes[b].first;
    while k >= 0 && k != c { before = k; k = es.boxes[k].next; }
    let after = es.boxes[c].next;
    if before < 0 { es.boxes[b].first = after; } else { es.boxes[before].next = after; }
    if es.boxes[b].last == c { es.boxes[b].last = before as i32; }
    es.boxes[c].next = -1;
    return before;
}
fn box_relink(es: Es&, b: i64, c: i64, before: i64) {
    if before < 0 { es.boxes[c].next = es.boxes[b].first; es.boxes[b].first = c as i32; }
    else { let after = es.boxes[before].next; es.boxes[c].next = after; es.boxes[before].next = c as i32; }
    if es.boxes[b].last == before { es.boxes[b].last = c as i32; }
}
// Lays out the legend of fieldset b, bw wide, and puts it on the border, which
// gets as thick as that takes.
recursive fn lay_legend(es: Es&, b: i64, c: i64, bw: f64, cbh: f64) {
    let room = max(0.0, bw - hedge(es, b));
    box_edges(es, c, room);
    let w = fit_width(es, c, room, max(0.0, room - bx_ml(es, c) - bx_mr(es, c)));
    lay(es, c, w, -1.0, cbh);
    let k = es.boxes[c];
    let own = s_px(es, es.boxes[b].st, X_BORDER_TOP_WIDTH);
    var y = 0.0;
    if k.h < own { y = (own - k.h) / 2.0; }
    let more = max(0.0, y + k.h + bx_mb(es, c) - own);
    bx_set_bt(es, b, own + more);
    bx_set_leg(es, b, more);
    bx_set_leg_off(es, b, max(0.0, (k.h - own) / 2.0));
    let left = bx_bl(es, b) + bx_pl(es, b);
    let spare = max(0.0, room - k.w - bx_ml(es, c) - bx_mr(es, c));
    var x = bx_ml(es, c);
    let la = margin_auto(es, c, X_MARGIN_LEFT);
    let ra = margin_auto(es, c, X_MARGIN_RIGHT);
    let align = s_kw(es, k.st, X_JUSTIFY_SELF);
    if la && ra || !la && !ra && align == W_CENTER { x += spare / 2.0; }
    else if la || !ra && (align == W_RIGHT || align != W_LEFT && is_rtl(es, b)) { x += spare; }
    es.boxes[c].x = left + x;
    es.boxes[c].y = y;
}
