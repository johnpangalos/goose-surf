// Allocate page breaks once normal flow has resolved margins, line sizes
// and alignment, but before absolute positions and paint clips are built.
import ks_layout;
import ks_pdf;

// Look up a position in the continuous layout. Only a forced break
// changes a sheet's name. Overflow continues the current name.
fn page_at(es: Es&, y: f64) -> i64 {
    var i = es.page_sheets.len - 1;
    while i > 0 && es.page_sheets[i].top > y { i -= 1; }
    while i < 499 {
        let page = es.page_sheets[i];
        let bottom = page.top + page.h;
        if bottom > y { break; }
        i += 1;
        if i == es.page_sheets.len {
            let next = pdf_sheet(es, page.name, i, bottom);
            es.page_sheets.push(next);
        }
    }
    return i;
}
fn page_break_at(es: Es&, previous: f64, name: i64) -> f64 {
    let i = page_at(es, previous - 0.0001);
    let page = es.page_sheets[i];
    let edge = page.top + page.h;
    if i < 499 && (i + 1 == es.page_sheets.len || es.page_sheets[i + 1].name != name) {
        es.page_sheets.resize(i + 1);
        let next = pdf_sheet(es, name, i + 1, edge);
        es.page_sheets.push(next);
    }
    return edge;
}

// A block propagates its first and last in-flow children's page names.
// An auto page follows its containing block, including through anonymous
// wrappers. Atomic contents and out-of-flow descendants do not set breaks
// between siblings in the outer flow.
recursive fn page_names(es: Es&, b: i64, inherited: i64, key: i64, vertical: bool) {
    let box = es.boxes[b];
    var name = inherited;
    if !box.anon && box.st >= 0 {
        let v = style_kept_value(es, box.st, key);
        if v.k == CV_STR {
            let text = es.strs[v.s];
            var sp = SelP { pos: text.start, end: text.start + text.len };
            let id = sp_ident(es, sp, false);
            if id >= 0 && sp.pos == sp.end && !str_eq_ascii(es, id, "auto") { name = id; }
        }
    }
    while es.page_boxes.len <= b { es.page_boxes.push(PageBox {}); }
    es.page_boxes[b].first_name = name;
    es.page_boxes[b].last_name = name;
    es.page_boxes[b].force_before = force_page(es, box, true);
    es.page_boxes[b].force_after = force_page(es, box, false);
    if box.ifc || box.cut || box.vertical_stack != vertical ||
        (box.kind != BX_BLOCK && box.kind != BX_FLEX && box.kind != BX_GRID) { return; }
    var first = true;
    var last_forced = false;
    var c: i64 = box.first;
    while c >= 0 {
        let x = es.boxes[c];
        if x.out == 0 && !x.inl {
            page_names(es, c, name, key, vertical);
            if box.kind == BX_BLOCK && first {
                es.page_boxes[b].first_name = es.page_boxes[c].first_name;
                if es.page_boxes[c].force_before && (box.anon || propagates_breaks(es, b)) { es.page_boxes[b].force_before = true; }
                first = false;
            }
            if box.kind == BX_BLOCK {
                es.page_boxes[b].last_name = es.page_boxes[c].last_name;
                last_forced = es.page_boxes[c].force_after;
            }
        }
        c = x.next;
    }
    // Only the final in-flow child can pass on its break-after.
    // Preserve any break already requested by the parent itself.
    if last_forced && (box.anon || propagates_breaks(es, b)) { es.page_boxes[b].force_after = true; }
    // Breaks apply to the entire row, even when requested by its last
    // item. Each item in a column forms a separate boundary. Pass the
    // outer edges up so a nested flexbox can break before its own border.
    if box.kind == BX_FLEX || box.kind == BX_GRID {
        c = es.page_boxes[b].first_item;
        while c >= 0 {
            let lead = c;
            let line = es.page_boxes[c].line;
            var before = false;
            var after = false;
            while c >= 0 && es.page_boxes[c].line == line {
                before = before || es.page_boxes[c].force_before;
                after = after || es.page_boxes[c].force_after;
                c = es.page_boxes[c].next_item;
            }
            es.page_boxes[lead].force_before = before;
            es.page_boxes[lead].force_after = after;
            if before && lead == es.page_boxes[b].first_item { es.page_boxes[b].force_before = true; }
            if after && c < 0 { es.page_boxes[b].force_after = true; }
        }
    }
}

fn page_inline_space(es: Es&, c: i64, delta: f64) {
    if c >= es.page_constraints.len && delta == 0.0 { return; }
    while es.page_constraints.len <= c { es.page_constraints.push(PageConstraint {}); }
    if es.page_constraints[c].width_delta == delta { return; }
    es.page_constraints[c].width_delta = delta;
    es.page_settings.changed = true;
}

// Do not slice through a forced break or a change of named paper.
recursive fn continuous_vertical(es: const Es&, b: i64, name: i64) -> bool {
    let box = es.boxes[b];
    if box.ifc || box.cut || !box.vertical_stack || box.kind != BX_BLOCK { return true; }
    var c = box.first;
    while c >= 0 {
        let x = es.boxes[c];
        if x.out == 0 && !x.inl {
            let item = es.page_boxes[c];
            if item.force_before || item.force_after || item.first_name != name || item.last_name != name ||
                !continuous_vertical(es, c, name) { return false; }
        }
        c = x.next;
    }
    return true;
}

// Vertical layout has already transposed the boxes. Keep columns in
// physical coordinates and stack each new sheet below the previous one
// in the display list, just as for horizontal documents.
recursive fn page_vertical(es: Es&, b: i64, left: f64, start: i64, back: bool) -> i64 {
    let box = es.boxes[b];
    if !box.vertical_stack || box.ifc || box.cut || box.kind != BX_BLOCK || in_columns(es, b) { return start; }
    var index = start;
    var sheet = es.page_sheets[start];
    let origin = sheet.top;
    let initial_h = sheet.h;
    var offset = 0.0;
    var previous = false;
    var last_name = -1;
    var forced = false;
    var c = box.first;
    while c >= 0 {
        let x = es.boxes[c];
        if x.out != 0 || x.inl { c = x.next; continue; }
        let edge = left + x.x + offset;
        let overflow = if back { edge < -0.5 } else { edge + x.w > sheet.w + 0.5 };
        let name = es.page_boxes[c].first_name;
        if previous && index < 499 && (forced || force_page(es, x, true) ||
            name != last_name || (overflow && x.w <= sheet.w)) {
            index += 1;
            let next = pdf_sheet(es, name, index, sheet.top + sheet.h);
            es.page_sheets.push(next);
            sheet = next;
            es.page_min_h = max(es.page_min_h, sheet.top + 1.0);
            let margin = if back { lb_mr(es, x) } else { lb_ml(es, x) };
            let pos = if back { sheet.w - x.w - margin } else { margin };
            offset = pos - left - x.x;
        }
        page_inline_space(es, c, sheet.h - initial_h);
        es.boxes[c].x = x.x + offset;
        es.boxes[c].y = x.y + sheet.top - origin;
        // An oversized block cannot fit even on a fresh page. Keep
        // its decoration and descendants in one continuous coordinate
        // space, then paint successive strips from the block-start edge.
        // Auto-sized containers can span many sheets because their
        // children need separate pages or have large collapsed margins.
        // Leave those boundaries to the recursive flow below.
        if x.w > sheet.w && !x.anon && !s_auto(es, x.st, X_WIDTH) && continuous_vertical(es, c, name) {
            var strip = 0.0;
            for k in index { strip += es.page_sheets[k].w; }
            let initial = sheet;
            let pos = left + x.x + offset;
            var remaining = if back { -pos } else { pos + x.w - sheet.w };
            while remaining > 0.5 && index < 499 {
                index += 1;
                let next = pdf_sheet(es, name, index, sheet.top + sheet.h);
                es.page_sheets.push(next);
                offset += if back { next.w } else { -sheet.w };
                sheet = next;
                remaining -= sheet.w;
            }
            es.page_min_h = max(es.page_min_h, sheet.top + 1.0);
            let band = es.page_bands.len;
            es.page_bands.push(PageBand { box: c, clone: false, strip: strip + (if back { initial.w } else { 0.0 }),
                first_top: initial.top, last_top: sheet.top });
            mark_page_band(es, c, band, c);
        } else {
            let end = page_vertical(es, c, left + x.x + offset, index, back);
            if end != index { index = end; sheet = es.page_sheets[index]; }
        }
        previous = true;
        last_name = es.page_boxes[c].last_name;
        forced = force_page(es, x, false);
        c = x.next;
    }
    return index;
}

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
// Viewport-fixed content repeats as one unit, including text and
// positioned descendants. A local fixed containing block scrolls with
// its parent, so placement only calls this for a viewport attachment.
recursive fn page_fixed(es: Es&, b: i64) {
    while es.page_boxes.len <= b { es.page_boxes.push(PageBox {}); }
    if es.page_boxes[b].fixed { return; }
    es.page_boxes[b].fixed = true;
    var c = es.boxes[b].first;
    while c >= 0 {
        page_fixed(es, c);
        c = es.boxes[c].next;
    }
}

// A float's border, contents and nested floats share a fragment origin.
// Positioned descendants have their own placement.
recursive fn page_float_owner(es: Es&, b: i64, owner: i64) {
    while es.page_boxes.len <= b { es.page_boxes.push(PageBox {}); }
    es.page_boxes[b].float_owner = owner;
    var c = es.boxes[b].first;
    while c >= 0 {
        if es.boxes[c].out < 3 { page_float_owner(es, c, owner); }
        c = es.boxes[c].next;
    }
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
// An unbreakable child can paint across a repeated header or footer.
// Reserve space again at the first opportunity to resume normal flow.
recursive fn page_sliced_child(es: Es&, b: i64, band: const PageBand&, offset: f64, room: f64, capacity: f64) -> i64, f64 {
    var c = es.boxes[b].first;
    while c >= 0 {
        let q = es.boxes[c];
        if q.out == 0 && !q.inl && c != band.head && c != band.foot && q.h > capacity {
            let start = offset + q.y;
            if start < room {
                if !q.anon && (sizeless(es, c) & 2) != 0 { return c, start + q.h; }
                if q.kind == BX_ROW || q.kind == BX_GROUP || q.kind == BX_BLOCK && !q.ifc {
                    let child, end = page_sliced_child(es, c, band, start, room, capacity);
                    if child >= 0 { return child, end; }
                }
            }
        }
        c = q.next;
    }
    return -1, 0.0;
}

// The remaining rows and footer fit on one sheet. Start them below the
// repeated header or move them to the next sheet if they overlap the footer.
fn page_resume(es: Es&, band: const PageBand&, child: i64, end: f64, height: f64, tail: f64) -> f64 {
    let room = page_rest(end, height);
    var delta = max(0.0, band.before - (height - room));
    if tail > room - delta { delta = room + band.before; }
    if delta == 0.0 { return 0.0; }
    // Shift following siblings up the ancestor chain, skipping adjacent
    // cells in the same row. The footer may precede the body in DOM order.
    var c = child;
    while c != band.box {
        let parent = es.boxes[c].parent;
        if es.boxes[parent].kind != BX_ROW {
            var next = es.boxes[c].next;
            while next >= 0 {
                if es.boxes[next].out == 0 && next != band.head && next != band.foot { es.boxes[next].y += delta; }
                next = es.boxes[next].next;
            }
        }
        es.boxes[parent].h += delta;
        c = parent;
    }
    if band.foot >= 0 { es.boxes[band.foot].y += delta; }
    return delta;
}

// Move an enclosing block with its first child if the whole block fits
// on the next page and has no independent content before the child.
recursive fn page_first_kept(es: Es&, b: i64, room: f64) -> bool {
    let q = es.boxes[b];
    if q.kind != BX_BLOCK || q.ifc || q.cut || q.vertical_stack || in_columns(es, b) { return false; }
    let c = q.first;
    if c < 0 { return false; }
    let first = es.boxes[c];
    if first.out != 0 || first.inl || first.y < 0.0 || first.y + first.h <= room || first.y + first.h > q.h { return false; }
    return page_keep(es, c) || page_first_kept(es, c, room - first.y);
}

fn page_band(es: Es&, b: i64, height: f64, columns: bool = false) -> PageBand {
    let box = es.boxes[b];
    let split = if box.anon { cv_kw(W_NONE) } else { style_kept_value(es, box.st, atom(es, "box-decoration-break")) };
    let clone = !columns && split.k == CV_STR && str_eq_ascii(es, split.s, "clone");
    var band = PageBand { box: b, clone: clone };
    if clone {
        band.before = lb_bt(es, box) + lb_pt(es, box);
        band.after = lb_bb(es, box) + lb_pb(es, box);
    }
    if box.kind == BX_TABLE {
        if !columns && (lb_cap_t(es, box) > 0.0 || lb_cap_b(es, box) > 0.0) { return PageBand { box: b, clone: false }; }
        let gap = table_rowspacing(es, b);
        var c = box.first;
        while c >= 0 {
            let x = es.boxes[c];
            if x.kind == BX_GROUP && !x.anon && !x.hid && x.h > 0.0 && x.h <= height / 4.0 && (!columns || !may_cut(es, c)) {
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
    return band;
}

fn page_repeat(es: Es&, b: i64, top: f64, height: f64) -> f64 {
    let box = es.boxes[b];
    let room = page_rest(top, height);
    if box.h <= room || (box.kind != BX_TABLE && (box.kind != BX_BLOCK || box.anon)) { return 0.0; }
    var band = page_band(es, b, height);
    let clone = band.clone;
    let reserved = band.before + band.after;
    if reserved <= 0.0 || reserved >= height || reserved >= room { return 0.0; }
    let child, end = page_sliced_child(es, b, band, 0.0, room, height - reserved);
    if child >= 0 {
        // An overflowing atomic child leaves no internal break at which
        // to clone the outer border. Keep its continuous paint coordinates.
        if clone && end >= box.h - band.after { return 0.0; }
        if !clone && box.kind == BX_TABLE && box.h - end <= height - band.before {
            let growth = page_resume(es, band, child, top + end, height, box.h - end);
            let id = es.page_bands.len;
            band.sliced = true;
            es.page_bands.push(band);
            es.page_boxes[b].band = id;
            if band.head >= 0 { mark_page_band(es, band.head, id, band.head); }
            if band.foot >= 0 { mark_page_band(es, band.foot, id, band.foot); }
            return growth;
        }
    }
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
// Forced breaks inside cells advance in the table's source coordinates.
// A repeated header and footer reduce the usable height of each fragment.
// Cells advance independently, and the tallest sets the row's new height.
fn page_cell_breaks(es: Es&, row: i64, y: f64, edge: f64, capacity: f64) -> f64 {
    var growth = 0.0;
    var cell = es.boxes[row].first;
    while cell >= 0 {
        let q = es.boxes[cell];
        if !q.ifc && !q.cut && q.out == 0 {
            var shift = 0.0;
            var forced = false;
            var previous = y;
            var any = false;
            var c = q.first;
            while c >= 0 {
                let x = es.boxes[c];
                if x.out == 0 && !x.inl {
                    if any && (forced || force_page(es, x, true)) {
                        let bottom = edge + max(0.0, ceil((previous - edge) / capacity)) * capacity;
                        shift = bottom - y - x.y + lb_mt(es, x);
                    }
                    es.boxes[c].y += shift;
                    previous = y + x.y + x.h + shift;
                    forced = force_page(es, x, false);
                    any = true;
                }
                c = x.next;
            }
            growth = max(growth, shift);
        }
        cell = q.next;
    }
    if growth > 0.0 {
        es.boxes[row].h += growth;
        cell = es.boxes[row].first;
        while cell >= 0 {
            es.boxes[cell].h += growth;
            cell = es.boxes[cell].next;
        }
    }
    return growth;
}

// Use the visual row order and heights computed after distributing
// rowspan deficits. Keep shifts of a group separate from gaps inside it.
fn page_table_breaks(es: Es&, b: i64, top: f64, height: f64) -> f64 {
    let id = bx_tbl(es, b);
    if id < 0 { return 0.0; }
    let table = es.tinfo[id];
    let band = page_band(es, b, height);
    let room = page_rest(top, height);
    let repeat = band.before + band.after < room;
    let edge = top + room - (if repeat { band.after } else { 0.0 });
    let capacity = if repeat { height - band.before - band.after } else { height };
    var shift = 0.0;
    var previous = top;
    var group_shift = 0.0;
    var forced = false;
    for i in table.nr {
        let c = es.trows[table.rows + i];
        let row = es.boxes[c];
        let parent = row.parent;
        let grouped = parent != b;
        let first = grouped && (i == 0 || es.boxes[es.trows[table.rows + i - 1]].parent != parent);
        let last = grouped && (i + 1 == table.nr || es.boxes[es.trows[table.rows + i + 1]].parent != parent);
        if first || !grouped { group_shift = 0.0; }
        let group_y = if grouped { es.boxes[parent].y - group_shift } else { 0.0 };
        let y = top + group_y + row.y + shift;
        // Repeated headers and footers reserve their own space in
        // page_repeat. Moving a footer here would reserve it twice.
        let keep_group = first && page_keep(es, parent) && s_kw(es, es.boxes[parent].st, X_DISPLAY) == W_TABLE_ROW_GROUP;
        var space = 0.0;
        if i > 0 && (forced || force_page(es, row, true) || first && force_page(es, es.boxes[parent], true)) {
            let index = page_at(es, previous - 0.0001);
            let page = es.page_sheets[index];
            space = page.top + page.h - y;
        } else if keep_group || page_keep(es, c) {
            let index = page_at(es, y);
            let page = es.page_sheets[index];
            let room = page.top + page.h - y;
            let size = if keep_group { es.boxes[parent].h } else { row.h };
            // Even an oversized group gets the full next sheet before
            // relaxing avoidance. Later forced breaks still take priority.
            if size > room && y > page.top { space = room; }
        }
        shift += space;
        if first {
            group_shift = shift;
            es.boxes[parent].y += shift;
        } else {
            es.boxes[c].y += shift - group_shift;
            if grouped { es.boxes[parent].h += space; }
        }
        let growth = if parent == band.head || parent == band.foot { 0.0 }
            else { page_cell_breaks(es, c, y + space, edge, capacity) };
        if grouped { es.boxes[parent].h += growth; }
        shift += growth;
        previous = y + space + row.h + growth;
        forced = force_page(es, row, false) || last && force_page(es, es.boxes[parent], false);
    }
    es.boxes[b].h += shift;
    return shift;
}

// Items on a flex line or grid row can break independently. The next line follows
// the furthest margin edge, without realigning the rest of this line.
recursive fn page_flow(es: Es&, b: i64, top: f64, height: f64, parent_width: f64, positioned: bool) -> f64 {
    let box = es.boxes[b];
    let parallel = box.kind == BX_FLEX || box.kind == BX_GRID;
    if box.vertical_stack || in_columns(es, b) || box.cut { return 0.0; }
    if box.kind == BX_TABLE {
        let growth = page_table_breaks(es, b, top, height);
        return growth + page_repeat(es, b, top, height);
    }
    let repeated = page_repeat(es, b, top, height);
    // A float-only inline context has no lines to rewrap. Keep its
    // continuous layout, but release a previous float's inset when a
    // continuation begins on a sheet clear of the earlier exclusions.
    if box.ifc && box.fn_ == 0 && box.kind == BX_BLOCK && !positioned && repeated == 0.0 {
        var child = box.first;
        while child >= 0 {
            let f = es.boxes[child];
            if f.out == 1 && f.kind == BX_BLOCK && !f.vertical_stack && !f.cut &&
                child < es.page_boxes.len && es.page_boxes[child].left_exclusion_end > 0.0 &&
                es.page_boxes[child].left_exclusion_end < f.h && s_kw(es, f.st, X_POSITION) == W_STATIC {
                page_float_owner(es, child, child);
            }
            child = f.next;
        }
    }
    if repeated > 0.0 || box.ifc { return repeated; }
    if !parallel && box.kind != BX_BLOCK { return 0.0; }
    var shift = 0.0;
    var line: i64 = -1;
    var row_end = -1.0;
    var previous = top;
    var forced = false;
    var has_previous = false;
    var last_name = -1;
    var extra = 0.0;
    var c = if parallel { es.page_boxes[b].first_item } else { box.first };
    while c >= 0 {
        let x = es.boxes[c];
        let next = if parallel { es.page_boxes[c].next_item } else { x.next };
        // Avoidance on a float applies to its margin box. Move it during
        // layout so later floats and lines see the new exclusion area.
        if (x.out == 1 || x.out == 2) && page_keep(es, c) {
            let y = top + shift + x.y - lb_mt(es, x);
            let index = page_at(es, y);
            let sheet = es.page_sheets[index];
            let h = x.h + lb_mt(es, x) + lb_mb(es, x);
            if h <= sheet.h && y + h > sheet.top + sheet.h {
                let floor_y = sheet.top + sheet.h - top - shift - lb_bt(es, box) - lb_pt(es, box);
                while es.page_constraints.len <= c { es.page_constraints.push(PageConstraint {}); }
                if floor_y > es.page_constraints[c].float_floor {
                    es.page_constraints[c].float_floor = floor_y;
                    es.page_settings.changed = true;
                }
            }
        }
        if x.out != 0 || x.inl { c = next; continue; }
        if parallel {
            let row = es.page_boxes[c];
            if row.line != line {
                shift += extra;
                extra = 0.0;
                if line >= 0 {
                    let edge = top + row_end + shift;
                    let index = page_at(es, edge - 0.0001);
                    let sheet = es.page_sheets[index];
                    let bottom = sheet.top + sheet.h;
                    if forced || row.force_before {
                        shift = bottom - top - row.start;
                        es.page_min_h = max(es.page_min_h, bottom + 1.0);
                    } else {
                        // Discard the part of a gap beyond the page boundary.
                        shift -= max(0.0, row.start - row_end - (bottom - edge));
                    }
                }
                line = row.line;
                row_end = row.end;
                forced = row.force_after;
            }
        }
        if !parallel && has_previous && (forced || es.page_boxes[c].force_before ||
            last_name != es.page_boxes[c].first_name) {
            // Break-before and a change of page name cut off preceding
            // floats here. A break-after cuts them off earlier, before
            // any floats between the siblings enter the new fragment.
            if !forced && c < es.page_constraints.len &&
                es.page_constraints[c].has_floats && !es.page_constraints[c].clear_floats {
                es.page_constraints[c].clear_floats = true;
                es.page_settings.changed = true;
            }
            // An absolutely positioned subtree may break internally but
            // cannot change the name selected by normal flow.
            let edge = if positioned {
                let i = page_at(es, previous - 0.0001);
                es.page_sheets[i].top + es.page_sheets[i].h
            } else { page_break_at(es, previous, es.page_boxes[c].first_name) };
            // Keep the new block's own margin, including negative values
            // that paint back into the previous page.
            shift = edge + lb_mt(es, x) - top - x.y;
            es.page_min_h = max(es.page_min_h, edge + 1.0);
        }
        let y = top + x.y + shift;
        let keep = page_keep(es, c);
        var split_keep = false;
        var moved = 0.0;
        let wrapper = !parallel && x.kind == BX_BLOCK && !x.ifc && x.h <= height;
        if keep || wrapper || x.ifc && bx_b0(es, c) > 0.0 {
            let i = page_at(es, y);
            let page = es.page_sheets[i];
            let room = page.top + page.h - y;
            // Do not split off just the padding before the first line.
            if x.h > room && x.h <= page.h && (keep || x.ifc && bx_b0(es, c) > room ||
                wrapper && page_first_kept(es, c, room)) { moved = room; }
            // An oversized block cannot honor its own avoid, but its
            // descendants can still keep together. Break before it once
            // if preceding flow used this sheet, then split it in place.
            if keep && x.h > page.h && !parallel && !positioned && x.kind == BX_BLOCK &&
                x.first >= 0 && !x.ifc && !x.cut && !x.vertical_stack &&
                !in_columns(es, c) && (sizeless(es, c) & 2) == 0 {
                split_keep = true;
                if has_previous && previous > max(top, page.top) && y > page.top && room > 0.0 { moved = room; }
            }
        }
        // The viewport for vw/vh stays on the first page. A normal-flow
        // block that starts on a different sheet has the new inline space
        // for its percentage widths, line wrapping and float placement.
        var width = 0.0;
        if !parallel && parent_width > 0.0 && (box.anon || s_auto(es, box.st, X_WIDTH)) {
            let at = page_at(es, y + moved);
            width = es.page_sheets[at].w;
            page_inline_space(es, c, width - parent_width);
        }
        var growth = 0.0;
        if split_keep || (!keep && moved == 0.0) {
            growth = page_flow(es, c, y + moved, height, width, positioned);
        }
        es.boxes[c].y = x.y + shift + moved;
        if parallel {
            if moved + growth > 0.0 {
                extra = max(extra, x.y + moved + x.h + growth + lb_mb(es, x) - row_end);
            }
        } else {
            shift += moved + growth;
            previous = y + moved + x.h + growth;
            last_name = es.page_boxes[c].last_name;
            forced = es.page_boxes[c].force_after;
            has_previous = true;
        }
        c = next;
    }
    // A trailing collapsed margin alone must not create another sheet.
    // The root formatting context includes that margin in its auto height.
    if b == es.root_box && has_previous && !parallel && previous > top {
        let index = page_at(es, previous - 0.0001);
        let sheet = es.page_sheets[index];
        let tail = box.h + top + shift - previous - lb_pb(es, box) - lb_bb(es, box);
        if tail > 0.0 && previous + tail > sheet.top + sheet.h {
            shift -= min(tail, previous + tail - sheet.top - sheet.h);
        }
    }
    let delta = shift + extra;
    if delta == 0.0 || (!box.anon && !s_auto(es, box.st, X_HEIGHT)) { return 0.0; }
    es.boxes[b].h = max(0.0, box.h + delta);
    return es.boxes[b].h - box.h;
}
