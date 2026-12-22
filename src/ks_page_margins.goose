// Build the margin-rule list once from the active sheets after pagination,
// consume before the next style update, and discard with the print job.
// The parent keeps its selector and layer. Repeated rules stay in source order.
import ks_pdf;

// Physical order is clockwise from the upper-left corner. Layout sizes
// each edge's three boxes together and the corners independently.
const PDF_MARGIN_NAMES: const u8[:][16] = [
    "top-left-corner", "top-left", "top-center", "top-right", "top-right-corner",
    "right-top", "right-middle", "right-bottom",
    "bottom-right-corner", "bottom-right", "bottom-center", "bottom-left", "bottom-left-corner",
    "left-bottom", "left-middle", "left-top"
];

struct PdfMarginDecl { d: CssDecl, text: i64 = -1, first: i64 = 0, count: i64 = 0 }
struct PdfMarginBlock { parent: i64, position: i64, first: i64, count: i64 }
struct PdfNamedCounter { name: i64, running: i64 = 0, value: i64 = 0, scoped: bool = false }
root struct PdfMargins {
    counters: PdfNamedCounter[>..] = [],
    sheet: PrintCounterStyle = PrintCounterStyle {},
    used: bool[16] = [false; 16],
    blocks: PdfMarginBlock[>..] = [],
    decls: PdfMarginDecl[>..] = [],
    parts: i64[>..] = [],
    number: i64 = 0, total: i64 = 0,
}

fn pdf_margin_position(es: Es&, start: i64, end: i64) -> i64 {
    if es.units[start] as i64 != '@' { return -1; }
    var sp = SelP { pos: start + 1, end: end };
    let id = sp_ident(es, sp, false);
    if id < 0 || css_skip(es, sp.pos, end) != end { return -1; }
    let key = str_lower_ascii(es, id); // Escapes can produce uppercase ASCII.
    for name, i in PDF_MARGIN_NAMES {
        if str_eq_ascii(es, key, name) { return i; }
    }
    return -1;
}

// CSS Page §6.1. Apply the winning page declarations in reset, increment,
// set order. Only an explicit increment of "page" replaces the implicit +1.
// "pages" is read-only and comes from the final physical sheet count.
fn pdf_page_counter(es: Es&, style: const PdfStyle&) -> bool, i64 {
    if style.priority[X_COUNTER_RESET] == 0 && style.priority[X_COUNTER_INCREMENT] == 0 &&
        style.priority[X_COUNTER_SET] == 0 { return false, 1; }
    let name = atom(es, "page");
    let set, value = cnt_said_value(es, pdf_value(es, style, X_COUNTER_SET), X_COUNTER_SET, name, 0);
    if set { return true, value; }
    let reset, start = cnt_said_value(es, pdf_value(es, style, X_COUNTER_RESET), X_COUNTER_RESET, name, 0);
    let inc, step = cnt_said_value(es, pdf_value(es, style, X_COUNTER_INCREMENT), X_COUNTER_INCREMENT, name, 1);
    let delta = if inc { step } else { 1 };
    return reset, if reset { cnt_increment_value(start, delta) } else { delta };
}

// Resolve one name without touching the document's counter stack. As for
// elements, apply repeated increments separately at the signed endpoints.
fn pdf_counter_apply(es: Es&, ops: const PrintCounterStyle&, name: i64, base: i64) -> bool, bool, i64 {
    let reset, start = cnt_said_value(es, ops.reset, X_COUNTER_RESET, name, 0);
    let set, assigned = cnt_said_value(es, ops.assigned, X_COUNTER_SET, name, 0);
    if set { return reset, true, assigned; }
    var value = if reset { start } else { base };
    var scoped = reset;
    let inc = ops.increment;
    if inc.k == CV_KW && inc.s == name { scoped = true; value = cnt_increment_value(value, 1); }
    if inc.k == CV_STR {
        let s = es.strs[inc.s];
        let mark = es.vt.len;
        css_tokens(es, s.start, s.start + s.len);
        for i in mark..es.vt.len {
            let t = es.vt[i];
            if t.t == VT_IDENT && cnt_name(es, t) == name {
                scoped = true;
                value = cnt_increment_value(value, cnt_int(es, i + 1, 1));
            }
        }
        es.vt.resize(mark);
    }
    return reset, scoped, value;
}

// Document input to the print job. Only the root seed is available today.
// A fragment snapshot must come from layout, never the final DOM counter stack.
fn pdf_counter_seed(es: Es&, name: i64) -> i64 {
    if es.root_st < 0 { return 0; }
    let root_ops = PrintCounterStyle { reset: sv(es, es.root_st, X_COUNTER_RESET),
        increment: sv(es, es.root_st, X_COUNTER_INCREMENT), assigned: sv(es, es.root_st, X_COUNTER_SET) };
    let _reset, _scoped, value = pdf_counter_apply(es, root_ops, name, 0);
    return value;
}

// Advance once per final sheet, including sheets with no generated boxes.
// Speculative pagination and repeated margin measurements cannot advance it.
fn pdf_margin_advance(es: Es&, margins: PdfMargins&, page: const PrintSheet&, pages: i64) {
    margins.sheet = page.counters;
    for i in margins.counters.len {
        let c = margins.counters[i];
        let base = if margins.total == 0 { pdf_counter_seed(es, c.name) } else { c.running };
        let reset, scoped, value = pdf_counter_apply(es, page.counters, c.name, base);
        // A page reset shadows the outer sequence for this sheet alone.
        margins.counters[i].scoped = scoped;
        margins.counters[i].value = value;
        margins.counters[i].running = if reset { base } else { value };
    }
    margins.total = pages;
    margins.number = if page.page_restart { page.page_step } else { cnt_increment_value(margins.number, page.page_step) };
}

// Nonnegative parts are literal string IDs. Negative parts defer substitution
// until the matching declaration has won the cascade for a physical sheet.
const PDF_CURRENT_PAGE: i64 = -2;
const PDF_TOTAL_PAGES: i64 = -3;

const PDF_FIRST_NAMED: i64 = -4;
fn pdf_margin_part(es: Es&, margins: PdfMargins&, t: VTok) -> i64 {
    if t.t == VT_STR { return t.s; }
    if t.t != VT_FUNC { return -1; }
    let plural = str_eq_ascii(es, t.s, "counters");
    if !plural && !str_eq_ascii(es, t.s, "counter") { return -1; }
    var sp = SelP { pos: t.lo, end: t.hi };
    sp_ws(es, sp);
    let name = sp_ident(es, sp, false);
    if name < 0 { return -1; }
    let key = str_lower_ascii(es, name);
    if key == W_NONE || key == W_INITIAL || key == W_INHERIT || key == W_UNSET ||
        css_reverts(key) || str_eq_ascii(es, key, "default") { return -1; }
    sp_ws(es, sp);
    if plural {
        // Page and margin operations obscure outer names. With a single
        // visible value the required separator is parsed but never emitted.
        if sp_unit(es, sp, 0) != ',' { return -1; }
        sp.pos += 1;
        sp_ws(es, sp);
        let q = sp_unit(es, sp, 0);
        if q != 34 && q != 39 { return -1; }
        let _separator = sp_string(es, sp);
        sp_ws(es, sp);
    }
    if sp_unit(es, sp, 0) == ',' {
        sp.pos += 1;
        sp_ws(es, sp);
        if sp_ident(es, sp, true) != W_DECIMAL { return -1; }
        sp_ws(es, sp);
    }
    if sp.pos != sp.end { return -1; }
    if str_eq_ascii(es, name, "page") { return PDF_CURRENT_PAGE; }
    if str_eq_ascii(es, name, "pages") { return PDF_TOTAL_PAGES; }
    for c, i in margins.counters { if c.name == name { return PDF_FIRST_NAMED - i; } }
    margins.counters.push(PdfNamedCounter { name: name });
    return PDF_FIRST_NAMED - (margins.counters.len - 1);
}

fn pdf_margin_text(es: Es&, margins: const PdfMargins&, first: i64, count: i64, ops: PrintCounterStyle) -> i64 {
    let start = es.cnt_buf.len;
    var space = false;
    for i in first..first + count {
        let id = margins.parts[i];
        if id < 0 {
            if space { es.cnt_buf.push(32); space = false; }
            var value = margins.total; // "pages" is immutable at every scope.
            if id != PDF_TOTAL_PAGES {
                let c = if id == PDF_CURRENT_PAGE {
                    PdfNamedCounter { name: atom(es, "page"), value: margins.number, scoped: true }
                } else { margins.counters[PDF_FIRST_NAMED - id] };
                let _reset, scoped, local = pdf_counter_apply(es, ops, c.name, c.value);
                // Unshadowed document values need the actual stack at the
                // fragment boundary. Keep those labels unsupported for now.
                if !scoped && !c.scoped { es.cnt_buf.resize(start); return -1; }
                value = local;
            }
            cnt_decimal(es, value, 0);
            continue;
        }
        let part = es.strs[id];
        for j in part.start..part.start + part.len {
            let c = es.units[j];
            if is_css_space(c as i64) { space = es.cnt_buf.len > start; continue; }
            if space { es.cnt_buf.push(32); space = false; }
            es.cnt_buf.push(c);
        }
    }
    let text = es.units.len;
    es.units.append(es.cnt_buf[start..]);
    es.cnt_buf.resize(start);
    return str_from_tail(es, text);
}

// Compile once. Keep the literal fast path and suppress the entire label
// for unsupported content instead of printing a misleading partial number.
fn pdf_margin_decl(es: Es&, margins: PdfMargins&, d: CssDecl) -> PdfMarginDecl {
    var result = PdfMarginDecl { d: d };
    if d.prop != X_CONTENT || d.v.k != CV_STR { return result; }
    let raw = es.strs[d.v.s];
    let mark = es.vt.len;
    css_tokens(es, raw.start, raw.start + raw.len);
    let first = margins.parts.len;
    var dynamic = false;
    for i in mark..es.vt.len {
        let part = pdf_margin_part(es, margins, es.vt[i]);
        if part == -1 { margins.parts.resize(first); break; }
        if part < 0 { dynamic = true; }
        margins.parts.push(part);
    }
    es.vt.resize(mark);
    let count = margins.parts.len - first;
    if count > 0 {
        if dynamic { result.first = first; result.count = count; }
        else {
            result.text = pdf_margin_text(es, margins, first, count, PrintCounterStyle {});
            margins.parts.resize(first);
        }
    }
    return result;
}

fn pdf_margin_rules(es: Es&, margins: PdfMargins&) {
    margins.used = [false; 16];
    margins.blocks.clear();
    margins.decls.clear();
    margins.parts.clear();
    margins.counters.clear();
    margins.number = 0; margins.total = 0;
    if !es.print { return; }
    for parent, i in es.named_use {
        let rule = es.named_rules[parent];
        if !rule.page || es.named_roots[i] != es.doc { continue; }
        let body = es.strs[rule.body];
        let end = body.start + body.len;
        var p = body.start;
        while p < end {
            p = css_skip(es, p, end);
            if p >= end { break; }
            // A custom property's value may include several blocks.
            if p + 1 < end && es.units[p] as i64 == '-' && es.units[p + 1] as i64 == '-' {
                p = css_scan(es, p, end, ';', -1, -1) + 1;
                continue;
            }
            let open = css_scan(es, p, end, ';', '{', -1);
            if open >= end { break; }
            if es.units[open] as i64 == ';' { p = open + 1; continue; }
            let close = css_scan(es, open + 1, end, '}', -1, -1);
            if close >= end { break; }
            let position = pdf_margin_position(es, p, open);
            p = close + 1;
            if position < 0 { continue; }
            // Parse only direct declarations. The ordinary declaration parser
            // skips further nested blocks. Its scratch range never enters the
            // page's own declaration list or inline cache.
            let mark = es.decls.len;
            let flow = es.css_flow;
            css_decl_list(es, open + 1, close);
            margins.used[position] = true;
            margins.blocks.push(PdfMarginBlock { parent: parent, position: position,
                first: margins.decls.len, count: es.decls.len - mark });
            for i in mark..es.decls.len {
                let decl = pdf_margin_decl(es, margins, es.decls[i]);
                margins.decls.push(decl);
            }
            es.decls.resize(mark);
            es.css_flow = flow;
        }
    }
}

// Counter properties are not inherited by default. Explicit inherit takes
// the winning page declaration, independently of the current counter value.
fn pdf_margin_op(style: const PdfStyle&, prop: i64, parent: CVal) -> CVal {
    if style.priority[prop] == 0 { return CVal {}; }
    let v = style.values[prop];
    return if v.k == CV_KW && v.s == W_INHERIT { parent } else { v };
}

// Declared physical longhands only. Keep unresolved and logical declarations
// on the block for a future computed-style pass with the page as parent.
fn pdf_margin_resolve(es: Es&, margins: const PdfMargins&, position: i64, name: i64, index: i64, style: PdfStyle&) -> i64 {
    style.values = [CVal {}; NX];
    style.priority = [0; NX];
    var winner = -1;
    for entry in margins.blocks {
        if entry.position != position { continue; }
        let parent = es.named_rules[entry.parent];
        let specificity = pdf_selector(es, parent.name, name, index);
        if specificity < 0 { continue; }
        let layer = css_layer_at(es, parent.layer);
        for i in entry.first..entry.first + entry.count {
            let d = margins.decls[i].d;
            if d.prop < 0 || d.prop >= NX || d.flow { continue; }
            let rank = pdf_decl_rank(d, layer, specificity);
            if rank >= style.priority[d.prop] {
                style.priority[d.prop] = rank;
                style.values[d.prop] = d.v;
                if d.prop == X_CONTENT { winner = i; }
            }
        }
    }
    if winner < 0 { return -1; }
    let decl = margins.decls[winner];
    if decl.count == 0 { return decl.text; }
    if margins.total == 0 { return -1; }
    let ops = PrintCounterStyle { reset: pdf_margin_op(style, X_COUNTER_RESET, margins.sheet.reset),
        increment: pdf_margin_op(style, X_COUNTER_INCREMENT, margins.sheet.increment),
        assigned: pdf_margin_op(style, X_COUNTER_SET, margins.sheet.assigned) };
    return pdf_margin_text(es, margins, decl.first, decl.count, ops);
}

// Physical CSS pixels from the upper-left corner of the output paper.
// Sheet fitting applies at paint time. Document zoom and fragment offsets
// never change the size of page furniture.
struct PdfMarginBox {
    text: i64 = -1, ink: i64 = 0, background: i64 = 0,
    x: f64 = 0.0, y: f64 = 0.0, w: f64 = 0.0, h: f64 = 0.0,
    align: i64 = W_CENTER, valign: i64 = W_MIDDLE,
    advance: f64 = 0.0, line: f64 = 0.0, pen: f64 = 0.0, baseline: f64 = 0.0,
}

// CSS Page 3 §5.3.2.2 for a single unbroken line (min = max). A
// non-generating position contributes zero, distinct from an auto size.
fn pdf_margin_share(room: f64, a: f64, c: f64) -> f64 {
    return if a + c > 0.0 { room * a / (a + c) } else { room * 0.5 };
}

fn pdf_margin_edge(boxes: PdfMarginBox[16]&, first: i64, step: i64, vertical: bool, start: f64, room: f64) {
    var size = [0.0; 3];
    var natural = [0.0; 3];
    for i in 3 {
        let b = boxes[first + step * i];
        size[i] = if vertical { b.h } else { b.w };
        natural[i] = if size[i] >= 0.0 { size[i] } else if vertical { b.line } else { b.advance };
    }
    if boxes[first + step].text >= 0 {
        // Resolve B against a virtual AC twice the larger side, then
        // split the remaining space evenly to keep B centred.
        if size[1] < 0.0 {
            let sides = 2.0 * max(natural[0], natural[2]);
            size[1] = if size[0] < 0.0 || size[2] < 0.0 { pdf_margin_share(room, natural[1], sides) }
                else { max(0.0, room - sides) };
        }
        let half = max(0.0, (room - size[1]) * 0.5);
        if size[0] < 0.0 { size[0] = half; }
        if size[2] < 0.0 { size[2] = half; }
    } else {
        if size[0] < 0.0 {
            size[0] = if size[2] < 0.0 { pdf_margin_share(room, natural[0], natural[2]) }
                else { max(0.0, room - size[2]) };
        }
        if size[2] < 0.0 { size[2] = max(0.0, room - size[0]); }
    }
    for i in 3 {
        let j = first + step * i;
        if boxes[j].text < 0 { continue; }
        let offset = start + (room - size[i]) * (i as f64) * 0.5;
        if vertical { boxes[j].y = offset; boxes[j].h = size[i]; }
        else { boxes[j].x = offset; boxes[j].w = size[i]; }
    }
}

// Columns and rows in the physical 3x3 grid formed by the page border
// edges. The four corners have both dimensions fixed. Each non-corner
// edge is resolved as a group in ascending physical coordinate order.
const PDF_MARGIN_COL: i64[16] = [0,1,1,1,2, 2,2,2, 2,1,1,1,0, 0,0,0];
const PDF_MARGIN_ROW: i64[16] = [0,0,0,0,0, 1,1,1, 2,2,2,2,2, 1,1,1];

// Resolve literal single-line horizontal text in the root face,
// physical sizes and alignment, and solid fills without box edges.
// No margin-local font/line overrides, wrapping, min/max or z-index yet.
fn pdf_margin_layout(es: Es&, margins: const PdfMargins&, page: const PrintSheet&, index: i64, boxes: PdfMarginBox[16]&) -> bool {
    boxes = [PdfMarginBox {}; 16];
    if !es.print || es.root_st < 0 || margins.blocks.len == 0 { return false; }
    let st = es.root_st;
    let k = page.k / es.page_settings.scale;
    let f = page.frame;
    let x = [f.inset_x / k, (page.ml - f.padding[3] - f.border[3]) / k,
        (page.ml + page.w * page.k + f.padding[1] + f.border[1]) / k, (page.pw - f.inset_x) / k];
    let y = [f.inset_y / k, (page.mt - f.padding[0] - f.border[0]) / k,
        (page.ph - page.mb + f.padding[2] + f.border[2]) / k, (page.ph - f.inset_y) / k];
    var generated = false;
    var style = PdfStyle { width: 0.0, height: 0.0, values: [CVal {}; NX], priority: [0; NX] };
    for i in 16 {
        if !margins.used[i] { continue; }
        let text = pdf_margin_resolve(es, margins, i, page.name, index, style);
        if text < 0 { continue; }
        generated = true;
        let col = PDF_MARGIN_COL[i];
        let row = PDF_MARGIN_ROW[i];
        let w = max(0.0, x[col + 1] - x[col]);
        let h = max(0.0, y[row + 1] - y[row]);
        style.fs = s_fs(es, st);
        var b = PdfMarginBox { text: text, x: x[col], y: y[row],
            w: pdf_length(es, style, X_WIDTH, w, -1.0), h: pdf_length(es, style, X_HEIGHT, h, -1.0) };
        // §5.3.3 with zero margins. Overconstraint absorbs free space
        // on the outer side, leaving the box against the page border.
        if col != 1 {
            if b.w < 0.0 { b.w = w; }
            if col == 0 { b.x = x[1] - b.w; }
        }
        if row != 1 {
            if b.h < 0.0 { b.h = h; }
            if row == 0 { b.y = y[1] - b.h; }
        }
        b.ink = pdf_ink(es, style, X_COLOR, s_color_own(es, st));
        b.background = pdf_ink(es, style, X_BACKGROUND_COLOR, b.ink);
        let visibility = pdf_value(es, style, X_VISIBILITY).s;
        if visibility == W_HIDDEN || visibility == W_COLLAPSE { b.ink = 0; b.background = 0; }
        if es.strs[text].len > 0 {
            b.advance = text_advance(es, st, text);
            b.line = line_height(es, st);
            let face = style_face(es, st);
            let asc = face_asc(es, face, style.fs);
            let desc = face_desc(es, face, style.fs);
            b.baseline = asc + floor((b.line - asc - desc) * 0.5);
            // §6.2 Table 2, followed by explicit physical alignment.
            if i == 0 || i == 12 || i == 3 || i == 9 { b.align = W_RIGHT; }
            if i == 4 || i == 8 || i == 1 || i == 11 { b.align = W_LEFT; }
            if i == 5 || i == 15 { b.valign = W_TOP; }
            if i == 7 || i == 13 { b.valign = W_BOTTOM; }
            if style.priority[X_TEXT_ALIGN] > 0 { b.align = style.values[X_TEXT_ALIGN].s; }
            if style.priority[X_VERTICAL_ALIGN] > 0 { b.valign = style.values[X_VERTICAL_ALIGN].s; }
        }
        boxes[i] = b;
    }
    if !generated { return false; }
    pdf_margin_edge(boxes, 1, 1, false, x[1], x[2] - x[1]);
    pdf_margin_edge(boxes, 5, 1, true, y[1], y[2] - y[1]);
    pdf_margin_edge(boxes, 11, -1, false, x[1], x[2] - x[1]);
    pdf_margin_edge(boxes, 15, -1, true, y[1], y[2] - y[1]);
    for b, i in boxes {
        if b.text < 0 { continue; }
        let dx = b.w - b.advance; let dy = b.h - b.line;
        boxes[i].pen = b.x + (if b.align == W_RIGHT { dx } else if b.align == W_CENTER { dx * 0.5 } else { 0.0 });
        boxes[i].baseline += b.y + (if b.valign == W_BOTTOM { dy } else if b.valign == W_MIDDLE { dy * 0.5 } else { 0.0 });
    }
    return true;
}

// The PDF surface already applies page-orientation to the entire sheet.
// Use the same base fonts, advances, colour and alpha resources as the body.
fn pdf_margin_paint(es: Es&, o: u8[>..]&, page: const PrintSheet&, boxes: const PdfMarginBox[16]&, bg: bool) {
    let k = page.k / es.page_settings.scale;
    let g = PdfPage { width: page.pw / k, x: 0.0, y: page.ph, top: 0.0, bottom: page.ph / k, k: k };
    for b in boxes {
        if b.text < 0 { continue; }
        if bg { pdf_rect(es, o, g, b.x, b.y, b.x + b.w, b.y + b.h, b.background, 1.0); }
        if es.strs[b.text].len > 0 { pdf_string(es, o, g, es.root_st, b.text, b.pen, b.baseline, b.ink, 1.0); }
    }
}
