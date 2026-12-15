// Page.printToPDF: the display list as vector pages. The Liberation fonts
// share their metrics with the PDF base fonts, so none are embedded.
import ks_paint;

struct PdfPage { x: f64, y: f64, k: f64, top: f64, bottom: f64 }

fn pdf_num(es: Es&, o: u8[>..]&, v: f64) {
    var r = floor(v * 100.0 + 0.5) as! i64;
    if r < 0 { o.push('-'); r = -r; }
    let whole = r / 100;
    let frac = r % 100;
    push_int(o, whole);
    if frac > 0 { o.push('.'); o.push((48 + frac / 10) as! u8); o.push((48 + frac % 10) as! u8); }
    o.push(' ');
    let _e = es.vw;
}
fn push_int(o: u8[>..]&, v: i64) {
    if v >= 10 { push_int_rest(o, v / 10); }
    o.push((48 + v % 10) as! u8);
}
fn push_int_rest(o: u8[>..]&, v: i64) {
    var d: i64 = 1;
    while d * 10 <= v { d *= 10; }
    while d > 0 { o.push((48 + (v / d) % 10) as! u8); d /= 10; }
}
fn pdf_color(es: Es&, o: u8[>..]&, c: i64, alpha: f64) {
    // flattened over white
    let a = ((c & 255) as f64) / 255.0 * alpha;
    for s in 3 { let v = ((c >> (24 - s * 8)) & 255) as f64; pdf_frac(es, o, (255.0 + (v - 255.0) * a) / 255.0); }
    o.append("rg\n");
}
fn pdf_frac(es: Es&, o: u8[>..]&, v: f64) { let r = floor(v * 1000.0 + 0.5) / 1000.0; var t = floor(r * 1000.0) as! i64; if t >= 1000 { o.append("1 "); return; } o.append("0."); o.push((48 + t / 100) as! u8); o.push((48 + t / 10 % 10) as! u8); o.push((48 + t % 10) as! u8); o.push(' '); let _e = es.vw; }
fn pdf_rect(es: Es&, o: u8[>..]&, g: const PdfPage&, x0: f64, y0: f64, x1: f64, y1: f64, c: i64, alpha: f64) {
    if (c & 255) == 0 || x1 <= x0 || y1 <= y0 { return; }
    let a = max(y0, g.top);
    let b = min(y1, g.bottom);
    if b <= a { return; }
    pdf_color(es, o, c, alpha);
    pdf_num(es, o, g.x + x0 * g.k);
    pdf_num(es, o, g.y - (b - g.top) * g.k);
    pdf_num(es, o, (x1 - x0) * g.k);
    pdf_num(es, o, (b - a) * g.k);
    o.append("re f\n");
}
fn win_ansi(c: i64) -> i64 {
    if c < 0x80 || (c >= 0xA0 && c < 0x100) { return c; }
    if c == 0x2018 { return 0x91; } if c == 0x2019 { return 0x92; } if c == 0x201C { return 0x93; } if c == 0x201D { return 0x94; }
    if c == 0x2022 { return 0x95; } if c == 0x2013 { return 0x96; } if c == 0x2014 { return 0x97; } if c == 0x2026 { return 0x85; } if c == 0x20AC { return 0x80; }
    return 63;
}
// Downloaded faces have no entry in the PDF base font dictionary. Reuse
// the screen shaper and draw their contours in page coordinates.
fn pdf_outlines(es: Es&, o: u8[>..]&, g: const PdfPage&, st: i64, face: i64, lo: i64, n: i64, x: f64, y: f64) {
    let fs = s_fs(es, st);
    let spacing = s_len(es, st, X_LETTER_SPACING, 0.0);
    var pen = x;
    var prev: i64 = -1;
    var pf: i64 = -1;
    var i = lo;
    let mark = es.segs.len;
    while i < lo + n {
        let shown, glyph, used, cp = next_glyph(es, face, i, lo + n, spacing == 0.0);
        i += used;
        if pf == shown && prev >= 0 { pen += pair_px(es, shown, prev, glyph, fs); }
        pf = shown; prev = glyph;
        if !is_unseen(cp) {
            let k = fs * g.k / es.faces[shown].upem;
            glyph_outline(es, shown, glyph, k, 0.0, if es.faces[shown].slant { k * 0.25 } else { 0.0 }, k,
                g.x + pen * g.k, g.y - (y - g.top) * g.k, 0);
            var j = mark;
            while j < es.segs.len {
                if j == mark || es.segs[j] != es.segs[j - 2] || es.segs[j + 1] != es.segs[j - 1] {
                    pdf_num(es, o, es.segs[j]); pdf_num(es, o, es.segs[j + 1]); o.append("m\n");
                }
                pdf_num(es, o, es.segs[j + 2]); pdf_num(es, o, es.segs[j + 3]); o.append("l\n");
                j += 4;
            }
            if j > mark { o.append("f\n"); es.segs.resize(mark, 0.0); }
        }
        pen += adv_px(es, shown, glyph, cp, fs) + spacing;
    }
}
fn pdf_text(es: Es&, o: u8[>..]&, g: const PdfPage&, st: i64, lo: i64, n: i64, x: f64, y: f64, c: i64, alpha: f64) {
    if n == 0 || y < g.top || y >= g.bottom || (c & 255) == 0 { return; }
    let face = style_face(es, st);
    pdf_color(es, o, c, alpha);
    if face >= BUILTIN_FACES { pdf_outlines(es, o, g, st, face, lo, n, x, y); return; }
    o.append("BT /F");
    push_int(o, face + 1);
    o.push(' ');
    pdf_num(es, o, s_fs(es, st) * g.k);
    o.append("Tf ");
    pdf_num(es, o, s_len(es, st, X_LETTER_SPACING, 0.0) * g.k);
    o.append("Tc ");
    pdf_num(es, o, g.x + x * g.k);
    pdf_num(es, o, g.y - (y - g.top) * g.k);
    o.append("Td (");
    for i in n {
        let w = win_ansi(es.ltext[lo + i] as i64);
        if w == '(' || w == ')' || w == '\\' { o.push('\\'); }
        o.push(w as! u8);
    }
    o.append(") Tj ET\n");
}
fn pdf_string(es: Es&, o: u8[>..]&, g: const PdfPage&, st: i64, s: i64, x: f64, y: f64, c: i64, alpha: f64) {
    let lo = es.ltext.len;
    let q = es.strs[s];
    for i in q.len { es.ltext.push(es.units[q.start + i]); }
    pdf_text(es, o, g, st, lo, q.len, x, y, c, alpha);
    es.ltext.resize(lo);
}
fn pdf_decor(es: Es&, o: u8[>..]&, g: const PdfPage&, b: i64, x: f64, y: f64, w: f64, h: f64, bg: bool) {
    let q = es.boxes[b];
    if bg && b != es.root_box { let c = s_color(es, q.st, X_BACKGROUND_COLOR); pdf_rect(es, o, g, x, y, x + w, y + h, c, lb_alpha(es, q)); }
    pdf_rect(es, o, g, x, y, x + w, y + lb_bt(es, q), s_color(es, q.st, X_BORDER_TOP_COLOR), lb_alpha(es, q));
    pdf_rect(es, o, g, x, y + h - lb_bb(es, q), x + w, y + h, s_color(es, q.st, X_BORDER_BOTTOM_COLOR), lb_alpha(es, q));
    pdf_rect(es, o, g, x, y, x + lb_bl(es, q), y + h, s_color(es, q.st, X_BORDER_LEFT_COLOR), lb_alpha(es, q));
    pdf_rect(es, o, g, x + w - lb_br(es, q), y, x + w, y + h, s_color(es, q.st, X_BORDER_RIGHT_COLOR), lb_alpha(es, q));
}
fn pdf_item(es: Es&, o: u8[>..]&, g: const PdfPage&, d: DItem, bg: bool) {
    if d.k >= 3 { return; }
    if d.k == 2 {
        let f = es.frags[d.f];
        let q = es.boxes[f.box];
        if is_hidden(es, q.st) { return; }
        if f.k == 2 { pdf_decor(es, o, g, f.box, q.ax + f.x, q.ay + f.y, f.w, f.h, bg); return; }
        pdf_text(es, o, g, q.st, f.s, f.n, text_ink_x(es, f, q.st, q.ax + f.x), q.ay + f.base, s_color_own(es, q.st), lb_alpha(es, q));
        // underlines of links
        if (sv(es, q.st, X_TEXT_DECORATION_LINE).a as! i64) % 2 == 1 { let y = q.ay + f.base + s_fs(es, q.st) * 0.11; pdf_rect(es, o, g, q.ax + f.x, y, q.ax + f.x + f.w, y + 1.0, s_color_own(es, q.st), lb_alpha(es, q)); }
        return;
    }
    let q = es.boxes[d.box];
    if q.kind == BX_REPL && q.ctl == CT_MARK && !is_hidden(es, q.st) {
        let u0 = es.units.len;
        es.units.push(0x2022 as u16);
        pdf_string(es, o, g, q.st, str_from_tail(es, u0), q.ax, q.ay + q.h, s_color_own(es, q.st), lb_alpha(es, q));
        return;
    }
    if q.anon || is_hidden(es, q.st) { return; }
    if lb_sl_n(es, q) > 0 && !q.vertical_stack {
        for j in lb_sl(es, q)..lb_sl(es, q) + lb_sl_n(es, q) {
            let slice = es.slices[j];
            let y = q.ay + slice.y;
            var clip = g;
            clip.top = max(g.top, y);
            clip.bottom = min(g.bottom, y + slice.h);
            if clip.top >= clip.bottom { continue; }
            clip.y -= (clip.top - g.top) * g.k;
            pdf_decor(es, o, clip, d.box, q.ax + slice.x, y - slice.off, slice.w, slice.all, bg);
        }
    } else { pdf_decor(es, o, g, d.box, q.ax, q.ay, q.w, q.h, bg); }
    if q.kind == BX_REPL && q.node >= 0 {
        let x = q.ax + lb_bl(es, q) + lb_pl(es, q);
        var s: i64 = -1;
        if q.ctl == CT_TEXT && !input_type_is(es, q.node, "password") { s = control_value(es, q.node); }
        else if q.ctl == CT_BUTTON { s = button_label(es, q.node); }
        else if q.ctl == CT_SELECT { let op = select_shown(es, q.node); if op >= 0 { s = option_text(es, op); } }
        if s >= 0 { pdf_string(es, o, g, q.st, s, x, q.ay + lb_b0(es, q), s_color_own(es, q.st), lb_alpha(es, q)); }
    }
    if lb_marker(es, q) >= 0 {
        var base = lb_b0(es, q);
        let fs = s_fs(es, q.st);
        let face = style_face(es, q.st);
        if base < 0.0 { base = lb_bt(es, q) + lb_pt(es, q) + face_asc(es, face, fs); }
        var s = lb_marker(es, q);
        if lb_mkind(es, q) > 0 { let u0 = es.units.len; es.units.push(0x2022 as u16); s = str_from_tail(es, u0); }
        let w = text_advance(es, q.st, s);
        var off = 0.0;
        if lb_mkind(es, q) > 0 { off = fs * 0.45; }
        pdf_string(es, o, g, q.st, s, q.ax - w - off, q.ay + base, s_color_own(es, q.st), lb_alpha(es, q));
    }
}
// Map the page clip back to source coordinates. Repeated groups are
// translated independently, so their cells, text and borders move together.
fn pdf_fragment(es: Es&, o: u8[>..]&, page: const PdfPage&, d: DItem, bg: bool) {
    if d.k >= 3 { return; }
    let b = if d.k == 2 { es.frags[d.f].box as i64 } else { d.box as i64 };
    if b < 0 || b >= es.page_boxes.len || es.page_boxes[b].band < 0 { pdf_item(es, o, page, d, bg); return; }
    let info = es.page_boxes[b];
    let band = es.page_bands[info.band];
    let box = es.boxes[band.box];
    if box.ay >= page.bottom || box.ay + box.h <= page.top { return; }
    if b == band.box {
        if band.clone && d.k != 2 && !is_hidden(es, box.st) {
            let top = max(box.ay, page.top);
            pdf_decor(es, o, page, b, box.ax, top, box.w, min(box.ay + box.h, page.bottom) - top, bg);
        } else { pdf_item(es, o, page, d, bg); }
        return;
    }
    let first = box.ay >= page.top;
    let last = box.ay + box.h <= page.bottom;
    var g = page;
    if info.group == band.head && !first {
        let inset = if band.clone { lb_bt(es, box) + lb_pt(es, box) } else { 0.0 };
        g.top = es.boxes[band.head].ay;
        g.bottom = g.top + es.boxes[band.head].h;
        g.y -= inset * g.k;
    } else if info.group == band.foot && !last {
        let inset = if band.clone { lb_bb(es, box) + lb_pb(es, box) } else { 0.0 };
        g.top = es.boxes[band.foot].ay;
        g.bottom = g.top + es.boxes[band.foot].h;
        g.y -= (page.bottom - page.top - inset - es.boxes[band.foot].h) * g.k;
    } else {
        let h = page.bottom - page.top;
        let shift = ceil((page.top - box.ay) / h) * (band.before + band.after);
        g.top -= shift;
        g.bottom -= shift;
        if !first { g.top += band.before; g.y -= band.before * g.k; }
        if !last { g.bottom -= band.after; }
    }
    pdf_item(es, o, g, d, bg);
}
// A transformed box can have a different transform origin on every
// sheet. Descendants outside its last fragment still use that page's
// coordinate system, with a zero-height containing fragment.
fn pdf_origins(es: Es&, g: const PdfPage&) {
    for form in es.form3 {
        if form.tf < 0 { continue; }
        let b = form.box;
        let x = es.boxes[b];
        let t = es.tforms[form.tf];
        if t.g != 0.0 || t.h != 0.0 || t.w != 1.0 || (t.c == 0.0 && t.d == 1.0) { continue; }
        let start = if x.ay < g.bottom { max(x.ay, g.top) } else { g.top };
        let h = if x.ay >= g.bottom { 0.0 } else { max(0.0, min(x.ay + x.h, g.bottom) - start) };
        let _x, full = transform_origin(es, b);
        let _u, part = transform_origin(es, b, h);
        let delta = start + part - x.ay - full;
        es.tforms[form.tf].e = form.m[12] - t.c * delta;
        es.tforms[form.tf].f = form.m[13] + (1.0 - t.d) * delta;
    }
}
// Conjugate the CSS matrix by the CSS-to-PDF change of coordinates.
fn pdf_transformed(es: Es&, o: u8[>..]&, g: const PdfPage&, d: DItem, bg: bool) {
    if d.k >= 3 { return; }
    let b = if d.k == 2 { es.frags[d.f].box as i64 } else { d.box as i64 };
    let i = bx_tf(es, b);
    if i < 0 { pdf_fragment(es, o, g, d, bg); return; }
    let e, f = tf_out(es, i, 0.0, 0.0);
    let xx, xy = tf_out(es, i, 1.0, 0.0);
    let yx, yy = tf_out(es, i, 0.0, 1.0);
    let a = xx - e; let c = yx - e;
    let v = xy - f; let w = yy - f;
    let y = g.y + g.k * g.top;
    let mark = o.len;
    o.append("q ");
    pdf_num(es, o, a); pdf_num(es, o, -v); pdf_num(es, o, -c); pdf_num(es, o, w);
    pdf_num(es, o, (1.0 - a) * g.x + c * y + g.k * e);
    pdf_num(es, o, (1.0 - w) * y + v * g.x - g.k * f);
    o.append("cm\n");
    let start = o.len;
    pdf_fragment(es, o, g, d, bg);
    if o.len > start { o.append("Q\n"); } else { o.resize(mark); }
}
fn pdf_obj(o: u8[>..]&, at: i64[>..]&) { at.push(o.len); push_int(o, at.len); o.append(" 0 obj\n"); }
fn pdf_font(o: u8[>..]&, i: i64) {
    let v = i % 4;
    if i < 4 { if v == 0 { o.append("Helvetica"); } else if v == 1 { o.append("Helvetica-Bold"); } else if v == 2 { o.append("Helvetica-Oblique"); } else { o.append("Helvetica-BoldOblique"); } }
    else if i < 8 { if v == 0 { o.append("Times-Roman"); } else if v == 1 { o.append("Times-Bold"); } else if v == 2 { o.append("Times-Italic"); } else { o.append("Times-BoldItalic"); } }
    else { if v == 0 { o.append("Courier"); } else if v == 1 { o.append("Courier-Bold"); } else if v == 2 { o.append("Courier-Oblique"); } else { o.append("Courier-BoldOblique"); } }
}
recursive fn cdp_pdf(es: Es&, id: i64, p: Val) {
    var pw = param_num(es, p, "paperWidth", 8.5) * 72.0;
    var ph = param_num(es, p, "paperHeight", 11.0) * 72.0;
    let land = param(es, p, "landscape");
    if truthy(es, land) { let t = pw; pw = ph; ph = t; }
    let ml = param_num(es, p, "marginLeft", 0.4) * 72.0;
    let mr = param_num(es, p, "marginRight", 0.4) * 72.0;
    let mt = param_num(es, p, "marginTop", 0.4) * 72.0;
    let mb = param_num(es, p, "marginBottom", 0.4) * 72.0;
    let k = 0.75 * param_num(es, p, "scale", 1.0);
    let bgv = param(es, p, "printBackground");
    let bg = truthy(es, bgv);
    let w = (pw - ml - mr) / k;
    let h = (ph - mt - mb) / k;
    if w < 1.0 || h < 1.0 { reply_error(es, id, "invalid print parameters: content area is empty"); return; }
    let vw = es.vw; let vh = es.vh; let sx = es.doc_sx; let sy = es.doc_sy; let pr = es.print;
    es.vw = w; es.vh = h; es.doc_sx = 0.0; es.doc_sy = 0.0; es.print = true;
    dom_touch(es);
    es.page_min_h = 0.0;
    es.paginating = true;
    display_list(es);
    es.paginating = false;
    let pages = max(1, min(500, ceil_f((max(es.page_min_h, es.doc_h) - 0.5) / h) as! i64));
    var o: u8[>..] = [];
    var at: i64[>..] = [];
    o.append("%PDF-1.4\n");
    pdf_obj(o, at);
    o.append("<</Type/Catalog/Pages 2 0 R>>\nendobj\n");
    pdf_obj(o, at);
    o.append("<</Type/Pages/Count ");
    push_int(o, pages);
    o.append("/Kids[");
    for i in pages { push_int(o, 4 + i * 2); o.append(" 0 R "); }
    o.append("]>>\nendobj\n");
    pdf_obj(o, at);
    o.append("<</Font<<");
    for i in 12 { o.append("/F"); push_int(o, i + 1); o.append("<</Type/Font/Subtype/Type1/Encoding/WinAnsiEncoding/BaseFont/"); pdf_font(o, i); o.append(">>"); }
    o.append(">>>>\nendobj\n");
    for i in pages {
        pdf_obj(o, at);
        o.append("<</Type/Page/Parent 2 0 R/Resources 3 0 R/MediaBox[0 0 ");
        pdf_num(es, o, pw);
        pdf_num(es, o, ph);
        o.append("]/Contents ");
        push_int(o, 5 + i * 2);
        o.append(" 0 R>>\nendobj\n");
        var c: u8[>..] = [];
        let top = (i as f64) * h;
        let g = PdfPage { x: ml, y: ph - mt, k: k, top: top, bottom: top + h };
        if es.tforms.len > 0 {
            pdf_origins(es, g);
            pdf_num(es, c, ml); pdf_num(es, c, mb);
            pdf_num(es, c, w * k); pdf_num(es, c, h * k);
            c.append("re W n\n");
        }
        for item in es.dl {
            if es.tforms.len > 0 { pdf_transformed(es, c, g, item, bg); }
            else { pdf_fragment(es, c, g, item, bg); }
        }
        pdf_obj(o, at);
        o.append("<</Length ");
        push_int(o, c.len);
        o.append(">>\nstream\n");
        o.append(c[..]);
        o.append("\nendstream\nendobj\n");
    }
    es.page_boxes.clear();
    es.page_bands.clear();
    let xref = o.len;
    o.append("xref\n0 ");
    push_int(o, at.len + 1);
    o.append("\n0000000000 65535 f \n");
    for a in at {
        var d: i64 = 1000000000;
        while d > 0 { o.push((48 + (a / d) % 10) as! u8); d /= 10; }
        o.append(" 00000 n \n");
    }
    o.append("trailer\n<</Size ");
    push_int(o, at.len + 1);
    o.append("/Root 1 0 R>>\nstartxref\n");
    push_int(o, xref);
    o.append("\n%%EOF\n");
    es.vw = vw; es.vh = vh; es.doc_sx = sx; es.doc_sy = sy; es.print = pr;
    dom_touch(es);
    reply_open(es, id);
    out(es, "{\"data\":\"");
    out_base64(es, o[..]);
    out(es, "\"}");
    reply_close(es);
}
