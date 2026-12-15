// Allocate page breaks once normal flow has resolved margins, line sizes
// and alignment, but before absolute positions and paint clips are built.
import ks_layout;

fn page_keep(es: Es&, b: i64) -> bool {
    let x = es.boxes[b];
    if x.kind == BX_REPL || sizeless(es, b) & 2 != 0 { return true; }
    if x.anon || x.st < 0 || !es.styles[x.st].broken { return false; }
    let v, _alias = kept_of(es, x.st, "break-inside", "page-break-inside", "", false);
    return v >= 0 && (str_eq_ascii(es, v, "avoid") || str_eq_ascii(es, v, "avoid-page"));
}
fn force_page(es: Es&, x: const LBox&, before: bool) -> bool {
    if x.anon || x.st < 0 || !es.styles[x.st].broken { return false; }
    let v, _alias = if before { kept_of(es, x.st, "break-before", "page-break-before", "", false) }
        else { kept_of(es, x.st, "break-after", "page-break-after", "", false) };
    return v >= 0 && (str_eq_ascii(es, v, "page") || str_eq_ascii(es, v, "always") || str_eq_ascii(es, v, "all"));
}
fn page_rest(top: f64, height: f64) -> f64 {
    return (floor(top / height) + 1.0) * height - top;
}
// The source layout of a fragmented box stays continuous. Each subsequent
// page consumes less of the source because its repeated edges take space.
recursive fn mark_page_band(es: Es&, b: i64, band: i64, group: i64) {
    while es.page_boxes.len <= b { es.page_boxes.push(PageBox {}); }
    es.page_boxes[b].band = band;
    es.page_boxes[b].group = group;
    var c = es.boxes[b].first;
    while c >= 0 {
        if es.boxes[c].out < 3 { mark_page_band(es, c, band, group); }
        c = es.boxes[c].next;
    }
}
fn page_repeat(es: Es&, b: i64, top: f64, height: f64) -> f64 {
    let box = es.boxes[b];
    let room = page_rest(top, height);
    if box.anon || box.h <= room || (box.kind != BX_TABLE && box.kind != BX_BLOCK) { return 0.0; }
    let split = style_kept_value(es, box.st, atom(es, "box-decoration-break"));
    let clone = split.k == CV_STR && str_eq_ascii(es, split.s, "clone");
    var band = PageBand { box: b, clone: clone };
    if clone {
        band.before = lb_bt(es, box) + lb_pt(es, box);
        band.after = lb_bb(es, box) + lb_pb(es, box);
    }
    if box.kind == BX_TABLE {
        if lb_cap_t(es, box) > 0.0 || lb_cap_b(es, box) > 0.0 { return 0.0; }
        let gap = table_rowspacing(es, b);
        var c = box.first;
        while c >= 0 {
            let x = es.boxes[c];
            if x.kind == BX_GROUP && !x.anon && !x.hid && x.h > 0.0 && x.h <= height / 4.0 {
                let d = s_kw(es, x.st, X_DISPLAY);
                if d == W_TABLE_HEADER_GROUP && band.head < 0 {
                    band.head = c;
                    band.before += x.h + gap;
                }
                if d == W_TABLE_FOOTER_GROUP && band.foot < 0 {
                    band.foot = c;
                    band.after += x.h + gap;
                }
            }
            c = x.next;
        }
    }
    let reserved = band.before + band.after;
    if reserved <= 0.0 || reserved >= height || reserved >= room { return 0.0; }
    let count = ceil((box.h - room) / (height - reserved));
    let delta = count * reserved;
    if count > 500.0 { return 0.0; }
    // Leave room for the original outer spacing and decorations as well.
    if band.head >= 0 && es.boxes[band.head].y + es.boxes[band.head].h > room - band.after { return 0.0; }
    if band.foot >= 0 && es.boxes[band.foot].y + delta < room + (count - 1.0) * height + band.before { return 0.0; }
    let id = es.page_bands.len;
    es.page_bands.push(band);
    while es.page_boxes.len <= b { es.page_boxes.push(PageBox {}); }
    es.page_boxes[b].band = id;
    var c = box.first;
    while c >= 0 {
        if es.boxes[c].out < 3 { mark_page_band(es, c, id, c); }
        c = es.boxes[c].next;
    }
    es.boxes[b].h += delta;
    return delta;
}
// Items on a flex line can break independently. The next line follows
// the furthest margin edge, without realigning the rest of this line.
recursive fn page_flow(es: Es&, b: i64, top: f64, height: f64) -> f64 {
    let box = es.boxes[b];
    let flex = box.kind == BX_FLEX;
    if box.vertical_stack || in_columns(es, b) || box.cut { return 0.0; }
    let repeated = page_repeat(es, b, top, height);
    if repeated > 0.0 || box.ifc { return repeated; }
    if flex {
        if !flex_is_row(es, b) || s_kw(es, box.st, X_FLEX_WRAP) == W_WRAP_REVERSE { return 0.0; }
    } else if box.kind != BX_BLOCK { return 0.0; }
    var shift = 0.0;
    var row_end = -1.0;
    var previous = top;
    var forced = false;
    var has_previous = false;
    var extra = 0.0;
    var c = box.first;
    while c >= 0 {
        let x = es.boxes[c];
        if x.out != 0 || x.inl { c = x.next; continue; }
        if flex {
            if c >= es.page_boxes.len { c = x.next; continue; }
            let row = es.page_boxes[c];
            if row.end != row_end {
                shift += extra;
                extra = 0.0;
                // Discard the part of a row gap beyond the page boundary.
                if row_end >= 0.0 {
                    let edge = top + row_end + shift;
                    let room = ceil(edge / height) * height - edge;
                    shift -= max(0.0, row.start - row_end - room);
                }
                row_end = row.end;
            }
        }
        if !flex && has_previous && (forced || force_page(es, x, true)) {
            let edge = ceil(previous / height) * height;
            // Keep the new block's own margin, including negative values
            // that paint back into the previous page.
            shift = edge + lb_mt(es, x) - top - x.y;
            es.page_min_h = max(es.page_min_h, edge + 1.0);
        }
        let y = top + x.y + shift;
        var moved = 0.0;
        var growth = 0.0;
        if page_keep(es, c) {
            let room = page_rest(y, height);
            if x.h > room && x.h <= height { moved = room; }
        } else {
            growth = page_flow(es, c, y, height);
        }
        es.boxes[c].y = x.y + shift + moved;
        if flex {
            if moved + growth > 0.0 {
                extra = max(extra, x.y + moved + x.h + growth + lb_mb(es, x) - row_end);
            }
        } else {
            shift += moved + growth;
            previous = y + moved + x.h + growth;
            forced = force_page(es, x, false);
            has_previous = true;
        }
        c = x.next;
    }
    let delta = shift + extra;
    if delta == 0.0 || (!box.anon && !s_auto(es, box.st, X_HEIGHT)) { return 0.0; }
    es.boxes[b].h = max(0.0, box.h + delta);
    return es.boxes[b].h - box.h;
}
